/**
 * WCF_MemberBuddies: a member's battle buddy, on the member side of the WCF web app (Seth and A.J., Dec 24 2026).
 *
 *   GET  /services/apexrest/wcfmemberbuddies/v1/mine?contact=<Contact Id>
 *        Who their buddy is (or two, in a group of three), and whether they have talked this week. "buddy": null without one.
 *   POST /services/apexrest/wcfmemberbuddies/v1/talked   {"contact"}            this week, once for the whole group
 *   POST /services/apexrest/wcfmemberbuddies/v1/undo     {"contact"}            takes back this week's, only by whoever pressed it
 *   POST /services/apexrest/wcfmemberbuddies/v1/phone    {"contact","phone"}    show the buddy this number; null = stop
 *
 * A buddy shows as classmates do everywhere: first name, last initial and photo. A phone number shows only when its owner
 * typed it here for this group, and stops the moment they take it back or the group changes. Never an email address or a
 * number from their record.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by
 * itself, so it runs without sharing on purpose. The app takes the Contact from the signed-in member's own session and
 * checks it on every answer. Contract mirrored in the app's worker/member-buddies.ts.
 */
@RestResource(urlMapping='/wcfmemberbuddies/v1/*')
global without sharing class WCF_MemberBuddies {
    static final String BASE = '/wcfmemberbuddies/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, view(who(req.params.get('contact'))));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberBuddies', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req);
            if (r != 'talked' && r != 'undo' && r != 'phone') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(b.get('contact'));
            Program_Enrollment__c me = mine(cid);
            if (me == null || others(cid, me).isEmpty()) throw WCF_Fitness.stop(409, 'changed');
            if (r == 'talked') talked(me); else if (r == 'undo') undo(me); else phone(me, b);
            WCF_Fitness.send(200, view(cid));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberBuddies', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }

    /** Their place in a class that is still going, when it has a group. */
    static Program_Enrollment__c mine(Id cid) {
        Program_Enrollment__c now = WCF_MemberKnowledge.current(cid);
        if (now == null) return null;
        Program_Enrollment__c me = [SELECT Id, Status__c, Contact__r.Interest_Status__c, Buddy_Group__c, Buddy_Phone__c, Buddy_Phone_Group__c, Cohort__c, Cohort__r.Status__c, Cohort__r.Session_1_Date__c,
            Cohort__r.Session_2_Date__c, Cohort__r.Session_3_Date__c, Cohort__r.Session_4_Date__c, Cohort__r.Session_5_Date__c, Cohort__r.Session_6_Date__c, Cohort__r.Session_7_Date__c
            FROM Program_Enrollment__c WHERE Id = :now.Id];
        if (WCF_Forum.GONE.contains(me.Contact__r.Interest_Status__c)) return null;
        return WCF_Buddies.IN_CLASS.contains(me.Status__c) && me.Cohort__r.Status__c != 'Completed' && WCF_Buddies.groupIn(me) != null ? me : null;
    }
    /** The rest of the group, by the same rule as the list of classmates (WCF_MemberApi.canSee): in the class, and not taken out of the program. */
    static List<Program_Enrollment__c> others(Id cid, Program_Enrollment__c me) {
        return [SELECT Id, Contact__c, Contact__r.FirstName, Contact__r.LastName, Buddy_Group__c, Buddy_Phone__c, Buddy_Phone_Group__c FROM Program_Enrollment__c
                WHERE Cohort__c = :me.Cohort__c AND Buddy_Group__c = :me.Buddy_Group__c AND Status__c IN :WCF_Buddies.IN_CLASS AND Contact__c != :cid
                AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :WCF_Forum.GONE) AND Contact__r.npsp__Deceased__c = false
                ORDER BY Contact__r.FirstName, Id LIMIT 5];
    }
    static String shown(Program_Enrollment__c pe) { return pe.Buddy_Phone_Group__c != null && pe.Buddy_Phone_Group__c == pe.Buddy_Group__c ? pe.Buddy_Phone__c : null; }

    static Map<String, Object> view(Id cid) {
        Program_Enrollment__c me = mine(cid);
        List<Program_Enrollment__c> them = me == null ? new List<Program_Enrollment__c>() : others(cid, me);
        List<Object> people = new List<Object>();
        Set<Id> ids = new Set<Id>();
        for (Program_Enrollment__c pe : them) ids.add(pe.Contact__c);
        Map<Id, Id> photos = WCF_MemberPhoto.photosFor(ids);
        for (Program_Enrollment__c pe : them) {
            Map<String, Object> p = WCF_Forum.person(pe.Contact__r);
            if (p == null) continue;
            p.put('photo', photos.get(pe.Contact__c));
            p.put('phone', shown(pe));
            people.add(p);
        }
        if (people.isEmpty()) return new Map<String, Object>{ 'contactId' => cid, 'buddy' => null };
        Date today = WCF_Fitness.today(), week = WCF_Buddies.weekOf(today), first = me.Cohort__r.Session_1_Date__c, last = me.Cohort__r.Session_7_Date__c;
        List<WCF_Buddy_Call__c> now = calls(me);
        return new Map<String, Object>{ 'contactId' => cid, 'buddy' => new Map<String, Object>{
            'people' => people, 'week' => WCF_Fitness.day(week), 'talked' => !now.isEmpty(), 'byMe' => !now.isEmpty() && now[0].Enrollment__c == me.Id,
            // The reminder is for the weeks the class runs: from the week of the first night to the week of the last.
            'due' => first != null && week >= WCF_Buddies.weekOf(first) && (last == null || week <= WCF_Buddies.weekOf(last)),
            'lesson' => lesson(me.Cohort__r, today), 'phone' => shown(me)
        } };
    }
    /** The class week they are in: the latest night that has come, or the first one. */
    static Integer lesson(Cohort__c c, Date today) {
        Integer w = 1;
        for (Integer i = 2; i <= 7; i++) {
            Date d = (Date) c.get('Session_' + i + '_Date__c');
            if (d != null && d <= today) w = i;
        }
        return w;
    }
    static String key(Program_Enrollment__c me) { return me.Buddy_Group__c + ':' + WCF_Fitness.day(WCF_Buddies.weekOf(WCF_Fitness.today())); }
    static List<WCF_Buddy_Call__c> calls(Program_Enrollment__c me) {
        String k = key(me);
        return [SELECT Id, Enrollment__c FROM WCF_Buddy_Call__c WHERE Key__c = :k];
    }

    // =========================== writing ===========================
    static void talked(Program_Enrollment__c me) {
        if (!calls(me).isEmpty()) return;   // their buddy pressed it first
        Database.SaveResult r = Database.insert(new WCF_Buddy_Call__c(Enrollment__c = me.Id, Group__c = me.Buddy_Group__c, Week_Of__c = WCF_Buddies.weekOf(WCF_Fitness.today()), Key__c = key(me)), false);
        // Both at the same moment: one is kept, and that is what they both meant.
        if (!r.isSuccess() && r.getErrors()[0].getStatusCode() != StatusCode.DUPLICATE_VALUE) throw WCF_Fitness.stop(500, 'server_error');
    }
    static void undo(Program_Enrollment__c me) {
        List<WCF_Buddy_Call__c> now = calls(me);
        if (now.isEmpty()) return;
        if (now[0].Enrollment__c != me.Id) throw WCF_Fitness.stop(409, 'changed');
        delete now;
    }
    static void phone(Program_Enrollment__c me, Map<String, Object> b) {
        Object p = b.get('phone');
        if (!b.containsKey('phone') || (p != null && !(p instanceof String && Pattern.matches('[2-9]\\d{2}[2-9]\\d{6}', (String) p)))) throw WCF_Fitness.stop(400, 'bad_details');
        update new Program_Enrollment__c(Id = me.Id, Buddy_Phone__c = (String) p, Buddy_Phone_Group__c = p == null ? null : me.Buddy_Group__c);
    }
}
