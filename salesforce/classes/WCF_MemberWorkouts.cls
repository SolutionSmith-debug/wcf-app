/**
 * WCF_MemberWorkouts: workouts a member builds for themselves in the WCF web app (Seth, Dec 23 2026: "a workout builder for
 * each person where they can share it with other users or in posts").
 *
 *   GET  /services/apexrest/wcfmemberworkouts/v1/list?contact=<Contact Id>   their own workouts, and the sets they logged for them
 *   POST /services/apexrest/wcfmemberworkouts/v1/save    {"contact","workout","title","plan"}   workout null = a new one
 *   POST /services/apexrest/wcfmemberworkouts/v1/remove  {"contact","workout"}                  what they logged stays in their history
 *   POST /services/apexrest/wcfmemberworkouts/v1/lift    {"contact","workout","slot","exercise","date","sets"}   null sets takes them back
 *
 * A plan is one exercise a line: exercise | sets | reps | rest | note.
 *
 * SHARING. A workout is the member's alone. WCF_MemberForum and WCF_MemberMessages ask `snapshot` for a copy to put on one
 * post or one message, and only for the writer's own workout. The copy is the plan, never what they lifted, and later
 * changes don't reach it. Who can read it, and what a report does, are the rules of that post or message. Somebody who
 * keeps a copy saves it here as a new workout of their own.
 *
 * Staff have no way to these workouts, or to the sets, in the app: a moderator sees only the copy on a post or a reported message.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), so it runs without sharing on
 * purpose: see WCF_MemberFitness. Contract mirrored in the app's worker/workouts.ts.
 */
@RestResource(urlMapping='/wcfmemberworkouts/v1/*')
global without sharing class WCF_MemberWorkouts {
    /** The same limits as src/lib/member-workouts.ts. */
    @TestVisible static final Integer SAVED_MAX = 30;
    static final Integer ROWS_MAX = 15, TITLE_MAX = 60, PLAN_MAX = 9000, BACK_DAYS = 30, LIFTS_LIST = 2000;
    static final String BASE = '/wcfmemberworkouts/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'list') throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(who(req.params.get('contact'))));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberWorkouts', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = who(b.get('contact'));
            // The person's own record is held, so two saves at once can't leave two of the same.
            List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
            Map<String, Object> out;
            if (r == 'save') out = save(held[0].Id, b);
            else if (r == 'remove') out = remove(held[0].Id, b);
            else if (r == 'lift') out = lift(held[0].Id, b);
            else throw WCF_Fitness.stop(404, 'not_found');
            out.put('contactId', cid);
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberWorkouts', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }

    /** One of this member's own workouts, or null. Someone else's reads the same as none at all. */
    static WCF_Member_Workout__c own(Id cid, Object raw) {
        Id wid = WCF_Fitness.idOf(raw, WCF_Member_Workout__c.SObjectType);
        if (wid == null) return null;
        List<WCF_Member_Workout__c> ws = [SELECT Id, Title__c, Plan__c FROM WCF_Member_Workout__c WHERE Id = :wid AND Member__c = :cid];
        return ws.isEmpty() ? null : ws[0];
    }
    static WCF_Member_Workout__c found(Id cid, Object raw) {
        WCF_Member_Workout__c w = own(cid, raw);
        if (w == null) throw WCF_Fitness.stop(404, 'not_found');
        return w;
    }

    /** The copy that goes on a post or a message: the name, then the plan. Null when it isn't theirs. */
    public static String snapshot(Id cid, Object raw) {
        WCF_Member_Workout__c w = own(cid, raw);
        return w == null ? null : w.Title__c + '\n' + w.Plan__c;
    }

    static Map<String, Object> view(WCF_Member_Workout__c w) { return new Map<String, Object>{ 'id' => w.Id, 'title' => w.Title__c, 'plan' => w.Plan__c }; }

    static Map<String, Object> mine(Id cid) {
        List<Object> workouts = new List<Object>(), lifts = new List<Object>();
        for (WCF_Member_Workout__c w : [SELECT Id, Title__c, Plan__c FROM WCF_Member_Workout__c WHERE Member__c = :cid ORDER BY CreatedDate DESC, Id DESC LIMIT 100]) workouts.add(view(w));
        for (WCF_Lift_Log__c l : [SELECT Workout__c, Slot__c, Exercise__c, Done_On__c, Sets__c FROM WCF_Lift_Log__c
                WHERE Member__c = :cid AND Workout__c != null ORDER BY Done_On__c DESC, CreatedDate DESC LIMIT :LIFTS_LIST])
            lifts.add(new Map<String, Object>{ 'workout' => l.Workout__c, 'slot' => l.Slot__c, 'exercise' => l.Exercise__c, 'date' => WCF_Fitness.day(l.Done_On__c), 'sets' => l.Sets__c });
        return new Map<String, Object>{ 'contactId' => cid, 'workouts' => workouts, 'lifts' => lifts };
    }

    /** Names that would share an address in the app count as the same name. */
    static String key(String title) { return title.toLowerCase().replaceAll('[\'\\u2019]', '').replaceAll('[^\\p{L}\\p{N}]+', ' ').trim(); }

    static Map<String, Object> save(Id cid, Map<String, Object> b) {
        WCF_Member_Workout__c w = b.get('workout') == null ? new WCF_Member_Workout__c(Member__c = cid) : found(cid, b.get('workout'));
        String title = WCF_Fitness.text(b.get('title'), TITLE_MAX), plan = WCF_Fitness.text(b.get('plan'), PLAN_MAX);
        if (title == null || key(title) == '' || plan == null) throw WCF_Fitness.stop(400, 'bad_details');
        List<String> lines = plan.split('\n');
        if (lines.size() > ROWS_MAX) throw WCF_Fitness.stop(400, 'bad_details');
        for (String l : lines) if (!Pattern.matches('[^|]*[^| ][^|]*\\| ?([1-9]|10) ?\\|[^|]*[^| ][^|]*\\|[^|]*\\|[^|]*', l)) throw WCF_Fitness.stop(400, 'bad_details');
        Integer others = 0;
        for (WCF_Member_Workout__c o : [SELECT Id, Title__c FROM WCF_Member_Workout__c WHERE Member__c = :cid AND Id != :w.Id]) {
            others++;
            if (key(o.Title__c) == key(title)) throw WCF_Fitness.stop(409, 'same_name');
        }
        if (w.Id == null && others >= SAVED_MAX) throw WCF_Fitness.stop(409, 'full');
        w.Title__c = title;
        w.Plan__c = plan;
        upsert w;
        return new Map<String, Object>{ 'workout' => view(w) };
    }

    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        WCF_Member_Workout__c w = found(cid, b.get('workout'));
        // Their sets stay as history: "past", like those of a program started over.
        List<WCF_Lift_Log__c> had = [SELECT Id FROM WCF_Lift_Log__c WHERE Workout__c = :w.Id];
        for (WCF_Lift_Log__c l : had) {
            l.Past__c = true;
            l.Workout__c = null;
        }
        update had;
        delete w;
        Database.emptyRecycleBin(w);
        return new Map<String, Object>{ 'removed' => true };
    }

    /** One exercise of one workout on one day: saving it again puts the new sets in place of the old ones. */
    static Map<String, Object> lift(Id cid, Map<String, Object> b) {
        WCF_Member_Workout__c w = found(cid, b.get('workout'));
        Integer slot = WCF_Fitness.whole(b.get('slot'), 1, ROWS_MAX);
        String exercise = WCF_Fitness.text(b.get('exercise'), 80), sets = WCF_Fitness.text(b.get('sets'), 255);
        Date d = WCF_Fitness.dayOf(b.get('date')), today = WCF_Fitness.today();
        if (exercise == null || !w.Plan__c.containsIgnoreCase(exercise) || d > today || d < today.addDays(-BACK_DAYS) || (sets != null && !Pattern.matches(WCF_Fitness.SETS, sets)))
            throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Lift_Log__c> had = [SELECT Id FROM WCF_Lift_Log__c WHERE Member__c = :cid AND Workout__c = :w.Id AND Slot__c = :slot AND Exercise__c = :exercise AND Done_On__c = :d];
        if (sets != null)
            upsert new WCF_Lift_Log__c(Id = had.isEmpty() ? null : had.remove(0).Id, Member__c = cid, Workout__c = w.Id, Week__c = 1, Day__c = 1, Slot__c = slot, Exercise__c = exercise, Done_On__c = d, Sets__c = sets);
        if (!had.isEmpty()) {
            delete had;
            Database.emptyRecycleBin(had);
        }
        return new Map<String, Object>{ 'saved' => sets != null };
    }
}
