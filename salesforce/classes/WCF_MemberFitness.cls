/**
 * WCF_MemberFitness: the Fitness page of the member side of the WCF web app (Seth and A.J., Dec 23 2026).
 *
 *   GET  /services/apexrest/wcfmemberfitness/v1/mine?contact=<Contact Id>
 *        Their own workouts (last 91 days), the workouts, challenges and recipes WCF shows, the challenges they joined, and their sharing choice.
 *   POST /services/apexrest/wcfmemberfitness/v1/log        {"contact","date","activity","minutes","effort","note","workout"}
 *   POST /services/apexrest/wcfmemberfitness/v1/log/remove {"contact","entry"}              gone for good; their own only
 *   POST /services/apexrest/wcfmemberfitness/v1/challenge  {"contact","challenge","join"}
 *   POST /services/apexrest/wcfmemberfitness/v1/share      {"contact","on","version"}
 *   GET  /services/apexrest/wcfmemberfitness/v1/programs?contact=<Contact Id>
 *        The lifting programs and exercise pages WCF shows, and the sets this member logged.
 *   POST /services/apexrest/wcfmemberfitness/v1/lift       {"contact","program","week","day","slot","exercise","date","sets"}   sets "8x95,8x95,12x"; "" takes them back
 *   POST /services/apexrest/wcfmemberfitness/v1/lift/restart {"contact","program"}          the tables start empty, their history stays
 *   POST /services/apexrest/wcfmemberfitness/v1/plan       {"contact","item","days"}       a WCF workout or program among their own workouts, on
 *        those weekdays ("135" = Monday, Wednesday, Friday); null takes it off, and what they logged stays
 *
 * LIFTS (Seth, Dec 23 2026: "record the data for the workout, such as reps and weight"). Reps and weight are the member's
 * own. Staff never get them, shared log or not: nothing on the staff side reads them.
 *
 * SHARING (Seth, Dec 23 2026: "The member can choose to share"). Off until the member turns it on. Then the staff WCF
 * chose see days and minutes a week, from that day on, and nothing else (WCF_AppFitness). Off takes it away at once; on
 * again starts from the new day.
 *
 * A challenge shows a member only how they are doing. Nobody sees who else joined, or how many. How far they are is
 * worked out in the app from their own log, never stored.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by
 * itself, so it runs without sharing on purpose. The app takes the Contact from the signed-in member's own session and
 * checks it on every answer. Contract mirrored in the app's worker/fitness.ts.
 */
@RestResource(urlMapping='/wcfmemberfitness/v1/*')
global without sharing class WCF_MemberFitness {
    /** The same limits as src/lib/fitness.ts. */
    static final Integer MINUTES_MAX = 300, BACK_DAYS = 30, LIST_DAYS = 91, NOTE_MAX = 500, DAY_MAX = 5, LIFTS_LIST = 2000;
    static final Set<String> EFFORTS = new Set<String>{ 'Easy', 'Medium', 'Hard' };
    static final String BASE = '/wcfmemberfitness/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'mine' && r != 'programs') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(req.params.get('contact'));
            WCF_Fitness.send(200, r == 'mine' ? mine(cid) : programs(cid));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberFitness', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = who(b.get('contact'));
            Map<String, Object> out;
            if (r == 'log') out = add(cid, b);
            else if (r == 'log/remove') out = remove(cid, b);
            else if (r == 'challenge') out = challenge(cid, b);
            else if (r == 'lift') out = lift(cid, b);
            else if (r == 'lift/restart') out = restart(cid, b);
            else if (r == 'plan') out = plan(cid, b);
            else if (r == 'share') out = share(cid, b);
            else throw WCF_Fitness.stop(404, 'not_found');
            out.put('contactId', cid);
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberFitness', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }

    static Map<String, Object> mine(Id cid) {
        Date since = WCF_Fitness.today().addDays(-LIST_DAYS);
        List<Object> workouts = new List<Object>(), items = new List<Object>();
        for (WCF_Workout_Log__c w : [SELECT Id, Done_On__c, Activity__c, Minutes__c, Effort__c, Member_Note__c, Item__r.Title__c, CreatedDate FROM WCF_Workout_Log__c
                WHERE Member__c = :cid AND Done_On__c >= :since ORDER BY Done_On__c DESC, CreatedDate DESC LIMIT 500]) workouts.add(row(w));
        Map<Id, String> joined = entries(cid);
        for (WCF_Fitness_Item__c i : WCF_Fitness.items(true, WCF_Fitness.CARDS)) {
            Map<String, Object> v = WCF_Fitness.view(i);
            v.put('joined', joined.containsKey(i.Id));
            v.put('days', joined.get(i.Id));
            items.add(v);
        }
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'activities' => WCF_Fitness.activities(), 'log' => workouts, 'items' => items };
        out.putAll(sharing(choices(cid)));
        return out;
    }

    /** The challenges they joined, and the workouts and programs among their own, each with its weekdays. */
    static Map<Id, String> entries(Id cid) {
        Map<Id, String> out = new Map<Id, String>();
        for (WCF_Challenge_Entry__c e : [SELECT Item__c, Week_Days__c FROM WCF_Challenge_Entry__c WHERE Member__c = :cid AND Item__c != null ORDER BY CreatedDate DESC, Id DESC LIMIT 500])
            if (!out.containsKey(e.Item__c)) out.put(e.Item__c, e.Week_Days__c);
        return out;
    }

    static Map<String, Object> row(WCF_Workout_Log__c w) {
        return new Map<String, Object>{ 'id' => w.Id, 'date' => WCF_Fitness.day(w.Done_On__c), 'activity' => w.Activity__c, 'minutes' => w.Minutes__c,
            'effort' => w.Effort__c, 'note' => w.Member_Note__c, 'workout' => w.Item__r.Title__c };
    }

    // =========================== the log ===========================
    static Map<String, Object> add(Id cid, Map<String, Object> b) {
        Date d = WCF_Fitness.dayOf(b.get('date')), today = WCF_Fitness.today();
        String activity = WCF_Fitness.text(b.get('activity'), 60), effort = WCF_Fitness.text(b.get('effort'), 10);
        if (d > today || d < today.addDays(-BACK_DAYS) || !WCF_Fitness.activities().contains(activity) || (effort != null && !EFFORTS.contains(effort)))
            throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Workout_Log__c w = new WCF_Workout_Log__c(Member__c = cid, Done_On__c = d, Activity__c = activity, Minutes__c = WCF_Fitness.whole(b.get('minutes'), 1, MINUTES_MAX),
            Effort__c = effort, Member_Note__c = WCF_Fitness.text(b.get('note'), NOTE_MAX));
        if (b.get('workout') != null) w.Item__c = shown(b.get('workout'), new Set<String>{ WCF_Fitness.WORKOUT, WCF_Fitness.PROGRAM }).Id;
        // Sent again because the answer was lost: the one saved the first time is the answer, even when it filled the day.
        w.Save_Key__c = WCF_SaveOnce.key(b.get('saveKey'), cid);
        WCF_SaveOnce.hold(w.Save_Key__c, cid);
        String saveKey = w.Save_Key__c;
        if (saveKey != null) for (WCF_Workout_Log__c had : [SELECT Id FROM WCF_Workout_Log__c WHERE Save_Key__c = :saveKey AND Member__c = :cid]) return logged(had.Id);
        if ([SELECT COUNT() FROM WCF_Workout_Log__c WHERE Member__c = :cid AND Done_On__c = :d] >= DAY_MAX) throw WCF_Fitness.stop(409, 'day_full');
        insert w;
        return logged(w.Id);
    }
    static Map<String, Object> logged(Id wid) {
        return new Map<String, Object>{ 'entry' => row([SELECT Id, Done_On__c, Activity__c, Minutes__c, Effort__c, Member_Note__c, Item__r.Title__c FROM WCF_Workout_Log__c WHERE Id = :wid]) };
    }

    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        Id entry = WCF_Fitness.idOf(b.get('entry'), WCF_Workout_Log__c.SObjectType);
        List<WCF_Workout_Log__c> ws = [SELECT Id FROM WCF_Workout_Log__c WHERE Id = :entry AND Member__c = :cid];
        if (entry == null || ws.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');   // someone else's reads the same as none at all
        delete ws;
        Database.emptyRecycleBin(ws);
        return new Map<String, Object>{ 'removed' => true };
    }

    // =========================== challenges ===========================
    /** One item members can see now, or "not found". */
    static WCF_Fitness_Item__c shown(Object raw, Set<String> kinds) {
        Id iid = WCF_Fitness.idOf(raw, WCF_Fitness_Item__c.SObjectType);
        if (iid != null) for (WCF_Fitness_Item__c i : WCF_Fitness.items(true, kinds)) if (i.Id == iid) return i;
        throw WCF_Fitness.stop(404, 'not_found');
    }

    static Map<String, Object> challenge(Id cid, Map<String, Object> b) {
        if (!(b.get('join') instanceof Boolean)) throw WCF_Fitness.stop(400, 'bad_request');
        Boolean joining = (Boolean) b.get('join');
        WCF_Fitness_Item__c i = shown(b.get('challenge'), new Set<String>{ WCF_Fitness.CHALLENGE });
        List<WCF_Challenge_Entry__c> had = [SELECT Id FROM WCF_Challenge_Entry__c WHERE Member__c = :cid AND Item__c = :i.Id];
        if (joining && had.isEmpty()) {
            if (i.Ends_On__c < WCF_Fitness.today()) throw WCF_Fitness.stop(409, 'over');
            insert new WCF_Challenge_Entry__c(Member__c = cid, Item__c = i.Id);
        } else if (!joining && !had.isEmpty()) {
            delete had;
            Database.emptyRecycleBin(had);
        }
        return new Map<String, Object>{ 'joined' => joining };
    }

    // =========================== lifting programs ===========================
    static Map<String, Object> programs(Id cid) {
        List<Object> items = new List<Object>(), lifts = new List<Object>();
        Map<Id, String> own = entries(cid);
        for (WCF_Fitness_Item__c i : WCF_Fitness.items(true, WCF_Fitness.LIFTING)) {
            Map<String, Object> v = WCF_Fitness.view(i);
            v.put('days', own.get(i.Id));
            items.add(v);
        }
        for (WCF_Lift_Log__c l : [SELECT Item__c, Past__c, Week__c, Day__c, Slot__c, Exercise__c, Done_On__c, Sets__c FROM WCF_Lift_Log__c
                WHERE Member__c = :cid ORDER BY Done_On__c DESC, CreatedDate DESC LIMIT :LIFTS_LIST]) lifts.add(row(l));
        return new Map<String, Object>{ 'contactId' => cid, 'items' => items, 'lifts' => lifts };
    }
    static Map<String, Object> row(WCF_Lift_Log__c l) {
        return new Map<String, Object>{ 'program' => l.Item__c, 'past' => l.Past__c, 'week' => l.Week__c, 'day' => l.Day__c, 'slot' => l.Slot__c, 'exercise' => l.Exercise__c,
            'date' => WCF_Fitness.day(l.Done_On__c), 'sets' => l.Sets__c };
    }

    /** One line of a program's table: saving it again puts the new sets in place of the old ones. */
    static Map<String, Object> lift(Id cid, Map<String, Object> b) {
        WCF_Fitness_Item__c p = shown(b.get('program'), new Set<String>{ WCF_Fitness.PROGRAM });
        Integer week = WCF_Fitness.whole(b.get('week'), 1, 16), day = WCF_Fitness.whole(b.get('day'), 1, 7), slot = WCF_Fitness.whole(b.get('slot'), 1, 15);
        String exercise = WCF_Fitness.text(b.get('exercise'), 80), sets = WCF_Fitness.text(b.get('sets'), 255);
        Date d = WCF_Fitness.dayOf(b.get('date')), today = WCF_Fitness.today();
        if (exercise == null || p.Plan__c == null || !p.Plan__c.containsIgnoreCase(exercise) || d > today || d < today.addDays(-BACK_DAYS)
            || (sets != null && !Pattern.matches(WCF_Fitness.SETS, sets))) throw WCF_Fitness.stop(400, 'bad_details');
        // The person's own record is held, so two saves at once can't leave two lines.
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        List<WCF_Lift_Log__c> had = [SELECT Id FROM WCF_Lift_Log__c WHERE Member__c = :cid AND Item__c = :p.Id AND Past__c = false AND Week__c = :week AND Day__c = :day
            AND Slot__c = :slot AND Exercise__c = :exercise];
        if (sets != null) {
            WCF_Lift_Log__c l = new WCF_Lift_Log__c(Id = had.isEmpty() ? null : had.remove(0).Id, Member__c = held[0].Id, Item__c = p.Id, Week__c = week, Day__c = day, Slot__c = slot,
                Exercise__c = exercise, Done_On__c = d, Sets__c = sets);
            upsert l;
        }
        if (!had.isEmpty()) {
            delete had;
            Database.emptyRecycleBin(had);
        }
        return new Map<String, Object>{ 'saved' => sets != null };
    }

    static Map<String, Object> restart(Id cid, Map<String, Object> b) {
        WCF_Fitness_Item__c p = shown(b.get('program'), new Set<String>{ WCF_Fitness.PROGRAM });
        List<WCF_Lift_Log__c> had = [SELECT Id FROM WCF_Lift_Log__c WHERE Member__c = :cid AND Item__c = :p.Id AND Past__c = false];
        for (WCF_Lift_Log__c l : had) l.Past__c = true;
        update had;
        return new Map<String, Object>{ 'restarted' => true };
    }

    // =========================== among their own workouts ===========================
    static Map<String, Object> plan(Id cid, Map<String, Object> b) {
        WCF_Fitness_Item__c i = shown(b.get('item'), new Set<String>{ WCF_Fitness.WORKOUT, WCF_Fitness.PROGRAM });
        String days = WCF_Fitness.text(b.get('days'), 7);
        if (days != null && !Pattern.matches('1?2?3?4?5?6?7?', days)) throw WCF_Fitness.stop(400, 'bad_details');
        // The person's own record is held, so two presses at once can't leave two.
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        List<WCF_Challenge_Entry__c> had = [SELECT Id FROM WCF_Challenge_Entry__c WHERE Member__c = :cid AND Item__c = :i.Id];
        if (days != null) {
            WCF_Challenge_Entry__c e = had.isEmpty() ? new WCF_Challenge_Entry__c(Member__c = held[0].Id, Item__c = i.Id) : had.remove(0);
            e.Week_Days__c = days;
            upsert e;
        }
        if (!had.isEmpty()) {
            delete had;
            Database.emptyRecycleBin(had);
        }
        return new Map<String, Object>{ 'days' => days };
    }

    // =========================== sharing ===========================
    static List<WCF_Fitness_Choice__c> choices(Id cid) {
        return [SELECT Id, Shares__c, Shared_From__c, Agreed_Version__c FROM WCF_Fitness_Choice__c WHERE Member__c = :cid ORDER BY CreatedDate];
    }

    /** Two records merged into one person can leave two choices: they share only if both say so, from the later day. */
    public static Map<String, Object> sharing(List<WCF_Fitness_Choice__c> cs) {
        Boolean shares = !cs.isEmpty();
        Date since;
        String version;
        for (WCF_Fitness_Choice__c c : cs) {
            if (!c.Shares__c || c.Shared_From__c == null || (version != null && version != c.Agreed_Version__c)) shares = false;
            version = c.Agreed_Version__c;
            if (since == null || c.Shared_From__c > since) since = c.Shared_From__c;
        }
        return new Map<String, Object>{ 'shares' => shares, 'since' => shares ? WCF_Fitness.day(since) : null, 'version' => shares ? version : null };
    }

    static Map<String, Object> share(Id cid, Map<String, Object> b) {
        Boolean turnOn = b.get('on') instanceof Boolean ? (Boolean) b.get('on') : null;
        String version = WCF_Fitness.text(b.get('version'), 20);
        if (turnOn == null || (turnOn && version == null)) throw WCF_Fitness.stop(400, 'bad_request');
        List<WCF_Fitness_Choice__c> cs = choices(cid);
        Map<String, Object> now = sharing(cs);
        // Already on with the same words: the day it started stays.
        if (turnOn && now.get('shares') == true && now.get('version') == version) return now;
        if (cs.isEmpty()) cs.add(new WCF_Fitness_Choice__c(Member__c = cid));
        for (WCF_Fitness_Choice__c c : cs) {
            c.Shares__c = turnOn;
            c.Shared_From__c = turnOn ? WCF_Fitness.today() : null;
            if (turnOn) c.Agreed_Version__c = version;
            c.Changed_On__c = System.now();
        }
        upsert cs;
        return sharing(cs);
    }
}
