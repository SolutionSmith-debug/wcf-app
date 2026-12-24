/**
 * WCF_AppFitness: the staff page "Member fitness" of the WCF web app (Seth and A.J., Dec 23 2026).
 *
 *   GET  /services/apexrest/wcffitness/v1/items            every workout, challenge, recipe, lifting program and exercise, drafts included
 *   POST /services/apexrest/wcffitness/v1/save             {"id","version", ...}   a new one (id null), or a change
 *   POST /services/apexrest/wcffitness/v1/show | hide      {"id","version"}        members see it, or stop seeing it
 *   POST /services/apexrest/wcffitness/v1/remove           {"id","version"}        only a hidden one nobody joined or logged
 *   GET  /services/apexrest/wcffitness/v1/shared?version=  members who share: the day and minutes of each workout
 *
 * WHO. Workouts, challenges, recipes, programs and exercises: any admin (WCF_Admins; Seth, Dec 23 2026: "Any admin should be able to approve
 * basic things"). Shared logs: only holders of the WCF_Fitness_Viewer custom permission (permission set
 * WCF_Fitness_Viewer), whether or not they are an admin.
 *
 * WHAT A VIEWER GETS (Seth, Dec 23 2026: "chosen staff see days and minutes, never the member's notes"). Only members
 * who turned sharing on and agreed to the words the app shows today, only workouts from the day they turned it on, and
 * only the day and the minutes. The kind of workout, how hard it felt and the note are never read here. The sets they log in a
 * lifting program are never read here at all, only whether a program has any. Nobody sees
 * their own log as a participant (WCF_AppSafety).
 *
 * Nobody has access to the fitness objects, so the inner class Records reads and writes them past sharing, only after the
 * check above. Whose names a viewer gets is still decided by which people they may open in Salesforce.
 *
 * What a challenge counts, its goal and its dates are locked once a member has joined. Every change names the version
 * the staff member was looking at. Contract mirrored in the app's worker/fitness-staff.ts.
 */
@RestResource(urlMapping='/wcffitness/v1/*')
global with sharing class WCF_AppFitness {
    public static final String VIEWER = 'WCF_Fitness_Viewer';
    /** Weeks of shared workouts a viewer sees, this week included. The same as SHARED_WEEKS in src/lib/fitness.ts. */
    static final Integer WEEKS = 8;
    static final Integer ITEMS_MAX = 380, PROGRAMS_MAX = 20, PLAN_MAX = 120000;
    static final Set<String> KINDS = new Set<String>{ WCF_Fitness.WORKOUT, WCF_Fitness.CHALLENGE, WCF_Fitness.RECIPE, WCF_Fitness.PROGRAM, WCF_Fitness.EXERCISE };
    static final Set<String> LEVELS = new Set<String>{ 'Easy', 'Medium', 'Hard' }, GOALS = new Set<String>{ 'Workouts', 'Minutes', 'Days' };
    /** Where Stretch and bands lists an exercise. The same as EXERCISE_AREAS in src/lib/fitness.ts (a test compares them). */
    static final Set<String> AREAS = new Set<String>{ 'Stretching', 'Range of motion', 'Bands' };
    static final String BASE = '/wcffitness/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r == 'items') { admin(); WCF_Fitness.send(200, items()); }
            else if (r == 'shared') WCF_Fitness.send(200, shared(req.params.get('version')));
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppFitness', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!new Set<String>{ 'save', 'show', 'hide', 'remove' }.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            admin();
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Fitness.send(200, r == 'save' ? save(b) : r == 'remove' ? remove(b) : turn(b, r == 'show'));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppFitness', e);
        }
    }

    static void admin() { if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden'); }

    // =========================== workouts, challenges and recipes ===========================
    static Map<String, Object> items() {
        List<WCF_Fitness_Item__c> all = WCF_Fitness.items(false, KINDS);
        Set<Id> used = used(new Map<Id, WCF_Fitness_Item__c>(all).keySet());
        List<Object> out = new List<Object>();
        for (WCF_Fitness_Item__c i : all) out.add(view(i, used.contains(i.Id)));
        return new Map<String, Object>{ 'activities' => WCF_Fitness.activities(), 'items' => out };
    }

    static Map<String, Object> view(WCF_Fitness_Item__c i, Boolean inUse) {
        Map<String, Object> v = WCF_Fitness.view(i);
        v.putAll(new Map<String, Object>{ 'version' => version(i), 'shown' => i.Shown__c, 'shownBy' => i.Shown_By__r.Name, 'used' => inUse,
            'shownOn' => i.Shown_On__c == null ? null : i.Shown_On__c.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'') });
        return v;
    }
    /** Changes when anything staff can see or change does. */
    static String version(WCF_Fitness_Item__c i) {
        Map<String, Object> v = WCF_Fitness.view(i);
        v.put('shown', i.Shown__c);
        List<String> parts = new List<String>(), keys = new List<String>(v.keySet());
        keys.sort();
        for (String k : keys) parts.add(k + '=' + JSON.serialize(v.get(k)));
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(String.join(parts, '\n')))).left(32);
    }

    static final Records REC = new Records();
    static Set<Id> used(Set<Id> ids) { return REC.used(ids); }

    static WCF_Fitness_Item__c load(Id iid) {
        if (iid != null) for (WCF_Fitness_Item__c i : WCF_Fitness.items(false, KINDS)) if (i.Id == iid) return i;
        throw WCF_Fitness.stop(404, 'not_found');
    }
    /** The one named, held for this change, as long as nobody has changed it since. */
    static WCF_Fitness_Item__c hold(Map<String, Object> b) {
        Id iid = WCF_Fitness.idOf(b.get('id'), WCF_Fitness_Item__c.SObjectType);
        WCF_Fitness_Item__c i = load(REC.hold(iid) ? iid : null);
        if (version(i) != b.get('version')) throw WCF_Fitness.stop(409, 'changed');
        return i;
    }
    static Map<String, Object> now(Id iid) { return view(load(iid), !used(new Set<Id>{ iid }).isEmpty()); }

    static Map<String, Object> save(Map<String, Object> b) {
        WCF_Fitness_Item__c was = b.get('id') == null ? null : hold(b);
        String kind = WCF_Fitness.text(b.get('kind'), 20);
        if (!KINDS.contains(kind) || (was != null && was.Kind__c != kind)) throw WCF_Fitness.stop(400, 'bad_details');
        if (was == null && (REC.count(KINDS) >= ITEMS_MAX || (kind == WCF_Fitness.PROGRAM && REC.count(new Set<String>{ kind }) >= PROGRAMS_MAX))) throw WCF_Fitness.stop(409, 'full');
        Boolean w = kind == WCF_Fitness.WORKOUT, p = kind == WCF_Fitness.PROGRAM, x = kind == WCF_Fitness.EXERCISE, c = kind == WCF_Fitness.CHALLENGE, r = kind == WCF_Fitness.RECIPE;
        WCF_Fitness_Item__c i = new WCF_Fitness_Item__c(Id = was == null ? null : was.Id, Kind__c = kind, Title__c = WCF_Fitness.text(b.get('title'), 80),
            About__c = WCF_Fitness.text(b.get('about'), 300), Activity__c = r ? null : WCF_Fitness.text(b.get('activity'), 60),
            Minutes__c = c || x ? null : WCF_Fitness.whole(b.get('minutes'), 1, 300), Level__c = w || p ? WCF_Fitness.text(b.get('level'), 10) : null,
            Needs__c = c ? null : joined(b.get('needs'), 120), Steps__c = c ? null : joined(b.get('steps'), 400), Serves__c = r ? WCF_Fitness.whole(b.get('serves'), 1, 50) : null,
            Goal_Type__c = c ? WCF_Fitness.text(b.get('goalType'), 20) : null, Goal__c = c ? WCF_Fitness.whole(b.get('goal'), 1, 10000) : null,
            Starts_On__c = c ? WCF_Fitness.dayOf(b.get('starts')) : null, Ends_On__c = c ? WCF_Fitness.dayOf(b.get('ends')) : null,
            Plan__c = p ? WCF_Fitness.text(b.get('plan'), PLAN_MAX) : null, Watch__c = x ? joined(b.get('watch'), 400) : null, Swap__c = x ? WCF_Fitness.text(b.get('swap'), 250) : null,
            Video__c = x ? WCF_Fitness.text(b.get('video'), 11) : null, Also_Called__c = x ? joined(b.get('also'), 70) : null);
        Boolean ok = i.Title__c != null && i.About__c != null && (w || p ? LEVELS.contains(i.Level__c) && i.Activity__c != null : true) && (!p || i.Plan__c != null)
            && (i.Video__c == null || Pattern.matches('[A-Za-z0-9_-]{11}', i.Video__c)) && (c || i.Steps__c != null) && (!r || i.Needs__c != null)
            && (!c || (GOALS.contains(i.Goal_Type__c) && i.Starts_On__c <= i.Ends_On__c && i.Starts_On__c.daysBetween(i.Ends_On__c) < 62));
        // An activity WCF has since switched off stays on what already has it.
        if (!ok || (x && i.Activity__c != null && !AREAS.contains(i.Activity__c))) throw WCF_Fitness.stop(400, 'bad_details');
        if (!x && (i.Activity__c != null && !WCF_Fitness.activities().contains(i.Activity__c) && (was == null || was.Activity__c != i.Activity__c))) throw WCF_Fitness.stop(400, 'bad_details');
        Boolean rules = was != null && c && (was.Goal_Type__c != i.Goal_Type__c || was.Goal__c != i.Goal__c || was.Activity__c != i.Activity__c || was.Starts_On__c != i.Starts_On__c || was.Ends_On__c != i.Ends_On__c);
        if (rules && !used(new Set<Id>{ was.Id }).isEmpty()) throw WCF_Fitness.stop(409, 'joined');
        REC.save(i);
        return now(i.Id);
    }
    static String joined(Object raw, Integer max) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > 25) throw WCF_Fitness.stop(400, 'bad_details');
        List<String> out = new List<String>();
        for (Object o : (List<Object>) raw) {
            String s = WCF_Fitness.text(o, max);
            if (s != null) out.add(s.normalizeSpace());
        }
        return out.isEmpty() ? null : String.join(out, '\n');
    }

    static Map<String, Object> turn(Map<String, Object> b, Boolean toShown) {
        WCF_Fitness_Item__c i = hold(b);
        if (toShown && i.Kind__c == WCF_Fitness.CHALLENGE && i.Ends_On__c < WCF_Fitness.today()) throw WCF_Fitness.stop(409, 'over');
        WCF_Fitness_Item__c c = new WCF_Fitness_Item__c(Id = i.Id, Shown__c = toShown);
        if (toShown) { c.Shown_On__c = System.now(); c.Shown_By__c = UserInfo.getUserId(); }
        REC.save(c);
        return now(i.Id);
    }

    static Map<String, Object> remove(Map<String, Object> b) {
        WCF_Fitness_Item__c i = hold(b);
        if (i.Shown__c) throw WCF_Fitness.stop(409, 'changed');
        if (!used(new Set<Id>{ i.Id }).isEmpty()) throw WCF_Fitness.stop(409, 'joined');
        REC.drop(i.Id);
        return new Map<String, Object>{ 'removed' => true };
    }

    // =========================== shared logs ===========================
    static Map<String, Object> shared(String version) {
        if (!FeatureManagement.checkPermission(VIEWER)) throw WCF_Fitness.stop(403, 'forbidden');
        if (String.isBlank(version)) throw WCF_Fitness.stop(400, 'bad_request');
        Map<Id, List<WCF_Fitness_Choice__c>> theirs = new Map<Id, List<WCF_Fitness_Choice__c>>();
        for (WCF_Fitness_Choice__c c : REC.choices()) {
            if (!theirs.containsKey(c.Member__c)) theirs.put(c.Member__c, new List<WCF_Fitness_Choice__c>());
            theirs.get(c.Member__c).add(c);
        }
        Map<Id, Date> since = new Map<Id, Date>();
        for (Id m : theirs.keySet()) {
            Map<String, Object> s = WCF_MemberFitness.sharing(theirs.get(m));
            if (s.get('shares') == true && s.get('version') == version && !WCF_AppSafety.isOwn(m)) since.put(m, Date.valueOf((String) s.get('since') + ' 00:00:00'));
        }
        Date today = WCF_Fitness.today(), first = today.toStartOfWeek().addDays(-7 * WEEKS);
        Map<Id, List<Object>> days = new Map<Id, List<Object>>();
        for (Id m : since.keySet()) days.put(m, new List<Object>());
        for (WCF_Workout_Log__c w : REC.logs(since.keySet(), first, today))
            if (w.Done_On__c >= since.get(w.Member__c)) days.get(w.Member__c).add(new Map<String, Object>{ 'date' => WCF_Fitness.day(w.Done_On__c), 'minutes' => w.Minutes__c });
        List<Object> people = new List<Object>();
        for (Contact c : [SELECT Id, Name FROM Contact WHERE Id IN :since.keySet() ORDER BY LastName, FirstName])
            people.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'since' => WCF_Fitness.day(since.get(c.Id)), 'days' => days.get(c.Id) });
        return new Map<String, Object>{ 'today' => WCF_Fitness.day(today), 'people' => people };
    }

    /** The fitness objects, which nobody has access to of their own. Reached only after the checks above. */
    without sharing class Records {
        /** Challenges somebody joined, and workouts and programs somebody logged. */
        Set<Id> used(Set<Id> ids) {
            Set<Id> out = new Set<Id>();
            for (AggregateResult a : [SELECT Item__c i FROM WCF_Challenge_Entry__c WHERE Item__c IN :ids GROUP BY Item__c]) out.add((Id) a.get('i'));
            for (AggregateResult a : [SELECT Item__c i FROM WCF_Workout_Log__c WHERE Item__c IN :ids GROUP BY Item__c]) out.add((Id) a.get('i'));
            for (AggregateResult a : [SELECT Item__c i FROM WCF_Lift_Log__c WHERE Item__c IN :ids GROUP BY Item__c]) out.add((Id) a.get('i'));
            return out;
        }
        Boolean hold(Id iid) { return ![SELECT Id FROM WCF_Fitness_Item__c WHERE Id = :iid FOR UPDATE].isEmpty(); }
        Integer count(Set<String> kinds) { return [SELECT COUNT() FROM WCF_Fitness_Item__c WHERE Kind__c IN :kinds]; }
        void save(WCF_Fitness_Item__c i) { upsert i; }
        void drop(Id iid) { delete new WCF_Fitness_Item__c(Id = iid); }
        List<WCF_Fitness_Choice__c> choices() {
            return [SELECT Member__c, Shares__c, Shared_From__c, Agreed_Version__c FROM WCF_Fitness_Choice__c WHERE Member__c != null ORDER BY CreatedDate LIMIT 5000];
        }
        /** The day and the minutes only: never the note, the kind of workout or how hard it felt. */
        List<WCF_Workout_Log__c> logs(Set<Id> members, Date first, Date last) {
            return [SELECT Member__c, Done_On__c, Minutes__c FROM WCF_Workout_Log__c
                WHERE Member__c IN :members AND Done_On__c >= :first AND Done_On__c <= :last ORDER BY Done_On__c DESC LIMIT 40000];
        }
    }
}
