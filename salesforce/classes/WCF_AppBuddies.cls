/**
 * WCF_AppBuddies: battle buddies in a Resiliency class, for staff in the WCF web app (Seth and A.J., Dec 24 2026).
 * Called AS THE SIGNED-IN STAFF USER ("with sharing", USER_MODE), with the WCF_Class_Staff custom permission.
 *
 *   GET  /services/apexrest/wcfapp/v1/buddies/class?id=<Cohort__c Id>
 *        Everyone in the class, who is with whom, and in which of the last weeks each group said it talked.
 *   POST /services/apexrest/wcfapp/v1/buddies/pair    {"cohort","groups":[["<Program_Enrollment__c Id>", ...2 or 3], ...]}
 *        All or nothing. 409 "changed" when someone already has a buddy or has left the class.
 *   POST /services/apexrest/wcfapp/v1/buddies/split   {"cohort","group"}
 *
 * Staff see whether a group talked: never who pressed the button, what was said, or a number someone shared.
 * A staff member's own enrollment is listed but they can't pair or split it, and the shared staff mailboxes' test enrollments
 * are left out, as on the team page (WCF_AppTeams). Contract mirrored in the app's worker/buddies.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/buddies/*')
global with sharing class WCF_AppBuddies {
    static final Integer PEOPLE_MAX = 200;
    static final String BASE = '/wcfapp/v1/buddies/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppNextClass.runs()) throw WCF_AppNextClass.stop(403, 'forbidden');
            if (WCF_Fitness.route(req, BASE) != 'class') throw WCF_AppNextClass.stop(404, 'not_found');
            WCF_AppNextClass.send(200, board(cohort(req.params.get('id'))));
        } catch (Exception e) { WCF_AppNextClass.failed('buddies GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!WCF_AppNextClass.runs()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'pair' && r != 'split') throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            Cohort__c c = cohort(b.get('cohort'));
            if (c.Status__c == 'Completed') throw WCF_AppNextClass.stop(409, 'class_over');
            if (r == 'pair') pair(c, b.get('groups')); else split(c, b.get('group'));
            WCF_AppNextClass.send(200, board(c));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('buddies POST', e);
        }
    }

    static Cohort__c cohort(Object raw) {
        Id cid = WCF_AppNextClass.toId(raw, Cohort__c.SObjectType);
        if (cid == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        List<Cohort__c> cs = [SELECT Id, Name, Status__c, Session_1_Date__c FROM Cohort__c WHERE Id = :cid WITH USER_MODE];
        if (cs.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
        return cs[0];
    }
    /** Everyone with a place in the class, without the staff mailboxes' test enrollments. */
    public static List<Program_Enrollment__c> people(Id cid) {
        Set<String> boxes = WCF_Teams.STAFF_EMAILS;
        Set<Id> tests = new Map<Id, Program_Enrollment__c>([SELECT Id FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Contact__r.Email IN :boxes]).keySet();
        return [SELECT Id, Contact__c, Contact__r.Name, Cohort__c, Team__c, Buddy_Group__c FROM Program_Enrollment__c
            WHERE Cohort__c = :cid AND Status__c IN :WCF_Buddies.IN_CLASS AND Id NOT IN :tests WITH USER_MODE ORDER BY Contact__r.LastName, Contact__r.FirstName, Id LIMIT :PEOPLE_MAX];
    }
    /** The groups that still have two people or more. Someone whose buddy left the class needs a new one. */
    public static Map<String, List<Program_Enrollment__c>> groups(List<Program_Enrollment__c> all) {
        Map<String, List<Program_Enrollment__c>> out = new Map<String, List<Program_Enrollment__c>>();
        for (Program_Enrollment__c pe : all) {
            String g = WCF_Buddies.groupIn(pe);
            if (g == null) continue;
            if (!out.containsKey(g)) out.put(g, new List<Program_Enrollment__c>());
            out.get(g).add(pe);
        }
        for (String g : new List<String>(out.keySet())) if (out.get(g).size() < WCF_Buddies.LEAST) out.remove(g);
        return out;
    }

    static Map<String, Object> board(Cohort__c c) {
        List<Program_Enrollment__c> all = people(c.Id);
        Map<String, List<Program_Enrollment__c>> byGroup = groups(all);
        Map<String, List<String>> talked = WCF_Buddies.talked(byGroup.keySet());
        Set<Id> own = WCF_AppSafety.ownContacts();
        List<Object> persons = new List<Object>(), gs = new List<Object>();
        for (Program_Enrollment__c pe : all) {
            String g = WCF_Buddies.groupIn(pe);
            persons.add(new Map<String, Object>{ 'id' => pe.Id, 'name' => pe.Contact__r.Name, 'team' => pe.Team__c, 'own' => own.contains(pe.Contact__c), 'group' => byGroup.containsKey(g) ? g : null });
        }
        for (String g : byGroup.keySet()) gs.add(new Map<String, Object>{ 'id' => g, 'since' => WCF_Fitness.day(WCF_Buddies.madeOn(g)), 'talked' => talked.get(g) });
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'week' => WCF_Fitness.day(WCF_Buddies.weekOf(WCF_Fitness.today())),
            'cohort' => new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'finished' => c.Status__c == 'Completed', 'starts' => WCF_Fitness.day(c.Session_1_Date__c) },
            'people' => persons, 'groups' => gs };
    }

    static void pair(Cohort__c c, Object raw) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).isEmpty() || ((List<Object>) raw).size() > PEOPLE_MAX / 2) throw WCF_AppNextClass.stop(400, 'bad_request');
        // One change at a time for a class, so two people pairing at once can't put someone in two groups.
        List<Cohort__c> hold = [SELECT Id FROM Cohort__c WHERE Id = :c.Id FOR UPDATE];
        List<Program_Enrollment__c> all = people(c.Id);
        Map<Id, Program_Enrollment__c> byId = new Map<Id, Program_Enrollment__c>(all);
        Map<String, List<Program_Enrollment__c>> now = groups(all);
        Set<Id> own = WCF_AppSafety.ownContacts();
        Map<Id, String> next = new Map<Id, String>();
        for (Object o : (List<Object>) raw) {
            if (!(o instanceof List<Object>) || ((List<Object>) o).size() < WCF_Buddies.LEAST || ((List<Object>) o).size() > WCF_Buddies.MOST) throw WCF_AppNextClass.stop(400, 'bad_request');
            String g = WCF_Buddies.fresh(c.Id);
            for (Object x : (List<Object>) o) {
                Id e = WCF_AppNextClass.toId(x, Program_Enrollment__c.SObjectType);
                if (e == null || next.containsKey(e)) throw WCF_AppNextClass.stop(400, 'bad_request');
                Program_Enrollment__c pe = byId.get(e);
                if (pe == null || now.containsKey(WCF_Buddies.groupIn(pe))) throw WCF_AppNextClass.stop(409, 'changed');
                if (own.contains(pe.Contact__c)) throw WCF_AppNextClass.stop(409, 'own_record');
                next.put(e, g);
            }
        }
        WCF_Buddies.put(next);
    }

    static void split(Cohort__c c, Object raw) {
        List<Cohort__c> hold = [SELECT Id FROM Cohort__c WHERE Id = :c.Id FOR UPDATE];
        List<Program_Enrollment__c> them = raw instanceof String ? groups(people(c.Id)).get((String) raw) : null;
        if (them == null) throw WCF_AppNextClass.stop(409, 'changed');
        Set<Id> own = WCF_AppSafety.ownContacts();
        Map<Id, String> next = new Map<Id, String>();
        for (Program_Enrollment__c pe : them) {
            if (own.contains(pe.Contact__c)) throw WCF_AppNextClass.stop(409, 'own_record');
            next.put(pe.Id, null);
        }
        WCF_Buddies.put(next);
    }
}
