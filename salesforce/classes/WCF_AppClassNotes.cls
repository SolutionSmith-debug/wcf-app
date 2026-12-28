/**
 * WCF_AppClassNotes: facilitators' notes on how each person did in a Resiliency class (Seth, Dec 23 2026: whoever runs a
 * class "will be able to do notes at the end ... on different people"). The WCF web app's Class notes page. Always as the
 * signed-in staff member ("with sharing", USER_MODE), with the WCF_Class_Staff custom permission or on the Class facilitator track.
 *
 *   GET  /services/apexrest/wcfapp/v1/class-notes/list?id=<Cohort__c Id>   the class, everyone in it or who left it, and
 *        their notes, from this class and any earlier one
 *   POST /services/apexrest/wcfapp/v1/class-notes/add     {"cohort","person","tookPart":null|"...","text":null|"..."}
 *   POST /services/apexrest/wcfapp/v1/class-notes/remove  {"cohort","note"}   off the app; Salesforce keeps it, marked Removed
 *
 * Every POST answers with the class as it is now. Nobody sees or writes notes about themselves (WCF_AppSafety.isOwn), and a
 * participant never sees one in the app. Not for safety concerns, scores or health details: the page says so, and none of
 * those leave this class. Contract mirrored in the app's worker/class-notes.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/class-notes/*')
global with sharing class WCF_AppClassNotes {
    static final Integer TEXT_MAX = 1000, MAX_PEOPLE = 200, MAX_NOTES = 2000;
    static final Set<String> LEFT_CLASS = new Set<String>{ 'Withdrawn' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'list') throw WCF_AppNextClass.stop(404, 'not_found');
            if (!WCF_AppNextClass.runs()) throw WCF_AppNextClass.stop(403, 'forbidden');
            Id cid = WCF_AppNextClass.toId(req.params.get('id'), Cohort__c.SObjectType);
            if (cid == null || req.params.size() != 1) throw WCF_AppNextClass.stop(400, 'bad_id');
            WCF_AppNextClass.send(200, classOf(cid));
        } catch (Exception e) { WCF_AppNextClass.failed('class-notes GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if ((r != 'add' && r != 'remove') || !req.params.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            if (!WCF_AppNextClass.runs()) throw WCF_AppNextClass.stop(403, 'forbidden');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            Id cid = WCF_AppNextClass.toId(b.get('cohort'), Cohort__c.SObjectType);
            if (cid == null) throw WCF_AppNextClass.stop(400, 'bad_request');
            if (r == 'add') add(cid, b);
            else remove(b);
            WCF_AppNextClass.send(200, classOf(cid));
        } catch (Exception e) { WCF_AppNextClass.failed('class-notes POST', e); }
    }

    static Map<String, Object> classOf(Id cid) {
        List<Cohort__c> cs = [SELECT Id, Name, Status__c, Start_Date__c, Session_1_Date__c FROM Cohort__c WHERE Id = :cid WITH USER_MODE LIMIT 1];
        if (cs.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
        // One row a person: someone who left and came back is in the class.
        Map<Id, Map<String, Object>> rows = new Map<Id, Map<String, Object>>();
        Set<Id> own = WCF_AppSafety.ownContacts();
        for (Program_Enrollment__c pe : [SELECT Contact__c, Contact__r.Name, Status__c FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Contact__c != null
                WITH USER_MODE ORDER BY Contact__r.LastName, Contact__r.FirstName LIMIT :MAX_PEOPLE]) {
            Boolean gone = LEFT_CLASS.contains(pe.Status__c);
            if (rows.containsKey(pe.Contact__c)) { if (!gone) rows.get(pe.Contact__c).put('left', false); continue; }
            rows.put(pe.Contact__c, new Map<String, Object>{ 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name, 'left' => gone,
                'own' => own.contains(pe.Contact__c), 'notes' => new List<Object>() });
        }
        Set<Id> others = new Set<Id>(rows.keySet());
        others.removeAll(own);
        Id me = UserInfo.getUserId();
        for (WCF_Class_Note__c n : [SELECT Id, Contact__c, Cohort__c, Cohort__r.Name, Took_Part__c, Note__c, CreatedDate, CreatedById, CreatedBy.Name FROM WCF_Class_Note__c
                WHERE Contact__c IN :others AND Removed__c = false WITH USER_MODE ORDER BY CreatedDate DESC, Name DESC LIMIT :MAX_NOTES])
            ((List<Object>) rows.get(n.Contact__c).get('notes')).add(new Map<String, Object>{ 'id' => n.Id, 'tookPart' => n.Took_Part__c, 'text' => n.Note__c,
                'here' => n.Cohort__c == cid, 'cohort' => n.Cohort__r.Name, 'on' => n.CreatedDate.format('yyyy-MM-dd', 'America/New_York'), 'by' => n.CreatedBy.Name, 'mine' => n.CreatedById == me });
        Date start = WCF_CohortSeats.startOf(cs[0]);
        return new Map<String, Object>{ 'cohort' => new Map<String, Object>{ 'id' => cid, 'name' => cs[0].Name, 'status' => cs[0].Status__c, 'start' => start == null ? null : String.valueOf(start) },
            'people' => rows.values(), 'choices' => choices() };
    }

    @TestVisible static List<String> choices() {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry p : WCF_Class_Note__c.Took_Part__c.getDescribe().getPicklistValues()) if (p.isActive()) out.add(p.getValue());
        return out;
    }

    static void add(Id cid, Map<String, Object> b) {
        Id pid = WCF_AppNextClass.toId(b.get('person'), Contact.SObjectType);
        Object part = b.get('tookPart'), text = b.get('text');
        if (pid == null || !new Set<String>{ 'cohort', 'person', 'tookPart', 'text' }.containsAll(b.keySet())
            || (part != null && !(part instanceof String && choices().contains((String) part)))
            || (text != null && (!(text instanceof String) || ((String) text).length() > TEXT_MAX))) throw WCF_AppNextClass.stop(400, 'bad_request');
        String words = WCF_MemberEvents.text((String) text, TEXT_MAX);
        if (part == null && words == null) throw WCF_AppNextClass.stop(400, 'empty');
        if (WCF_AppSafety.isOwn(pid)) throw WCF_AppNextClass.stop(403, 'own_record');
        if ([SELECT Id FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Contact__c = :pid WITH USER_MODE LIMIT 1].isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
        Database.insert(new WCF_Class_Note__c(Contact__c = pid, Cohort__c = cid, Took_Part__c = (String) part, Note__c = words), AccessLevel.USER_MODE);
    }

    static void remove(Map<String, Object> b) {
        Id nid = WCF_AppNextClass.toId(b.get('note'), WCF_Class_Note__c.SObjectType);
        if (nid == null || b.size() != 2) throw WCF_AppNextClass.stop(400, 'bad_request');
        List<WCF_Class_Note__c> ns = [SELECT Id, Contact__c FROM WCF_Class_Note__c WHERE Id = :nid AND Removed__c = false WITH USER_MODE LIMIT 1];
        // One about the person asking looks the same as one that isn't there.
        if (ns.isEmpty() || WCF_AppSafety.isOwn(ns[0].Contact__c)) throw WCF_AppNextClass.stop(404, 'not_found');
        Database.update(new WCF_Class_Note__c(Id = nid, Removed__c = true), AccessLevel.USER_MODE);
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/class-notes/').removeEnd('/').toLowerCase();
    }
}
