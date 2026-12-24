/**
 * WCF_MemberFitness: the Fitness page of the member side of the WCF web app (Seth and A.J., Dec 23 2026).
 *
 *   GET  /services/apexrest/wcfmemberfitness/v1/mine?contact=<Contact Id>
 *        Their own workouts (last 91 days), the workouts, challenges and recipes WCF shows, the challenges they joined, and their sharing choice.
 *   POST /services/apexrest/wcfmemberfitness/v1/log        {"contact","date","activity","minutes","effort","note","workout"}
 *   POST /services/apexrest/wcfmemberfitness/v1/log/remove {"contact","entry"}              gone for good; their own only
 *   POST /services/apexrest/wcfmemberfitness/v1/challenge  {"contact","challenge","join"}
 *   POST /services/apexrest/wcfmemberfitness/v1/share      {"contact","on","version"}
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
    static final Integer MINUTES_MAX = 300, BACK_DAYS = 30, LIST_DAYS = 91, NOTE_MAX = 500, DAY_MAX = 5;
    static final Set<String> EFFORTS = new Set<String>{ 'Easy', 'Medium', 'Hard' };
    static final String BASE = '/wcfmemberfitness/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(who(req.params.get('contact'))));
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
        Set<Id> joined = new Set<Id>();
        for (WCF_Challenge_Entry__c e : [SELECT Item__c FROM WCF_Challenge_Entry__c WHERE Member__c = :cid LIMIT 500]) joined.add(e.Item__c);
        for (WCF_Fitness_Item__c i : WCF_Fitness.items(true)) {
            Map<String, Object> v = WCF_Fitness.view(i);
            v.put('joined', joined.contains(i.Id));
            items.add(v);
        }
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'activities' => WCF_Fitness.activities(), 'log' => workouts, 'items' => items };
        out.putAll(sharing(choices(cid)));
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
        if (b.get('workout') != null) w.Item__c = shown(b.get('workout'), WCF_Fitness.WORKOUT).Id;
        if ([SELECT COUNT() FROM WCF_Workout_Log__c WHERE Member__c = :cid AND Done_On__c = :d] >= DAY_MAX) throw WCF_Fitness.stop(409, 'day_full');
        insert w;
        return new Map<String, Object>{ 'entry' => row([SELECT Id, Done_On__c, Activity__c, Minutes__c, Effort__c, Member_Note__c, Item__r.Title__c FROM WCF_Workout_Log__c WHERE Id = :w.Id]) };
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
    static WCF_Fitness_Item__c shown(Object raw, String kind) {
        Id iid = WCF_Fitness.idOf(raw, WCF_Fitness_Item__c.SObjectType);
        if (iid != null) for (WCF_Fitness_Item__c i : WCF_Fitness.items(true)) if (i.Id == iid && i.Kind__c == kind) return i;
        throw WCF_Fitness.stop(404, 'not_found');
    }

    static Map<String, Object> challenge(Id cid, Map<String, Object> b) {
        if (!(b.get('join') instanceof Boolean)) throw WCF_Fitness.stop(400, 'bad_request');
        Boolean joining = (Boolean) b.get('join');
        WCF_Fitness_Item__c i = shown(b.get('challenge'), WCF_Fitness.CHALLENGE);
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
