/**
 * WCF_MemberHours: a volunteer's own hours, for the WCF web app: work they log outside an event, what WCF approved, and
 * what goes on their service-hours certificate. The rules are in WCF_VolunteerHours.
 *
 *   GET  /services/apexrest/wcfmemberhours/v1/mine?contact=<Contact Id>
 *   POST /services/apexrest/wcfmemberhours/v1/log   {"contact","day","hours","kind","place","details","terms","wording":null|"..."}
 *        Sends hours to WCF. They wait. terms and wording work as in WCF_MemberEvents: agree_first until they have agreed.
 *   POST /services/apexrest/wcfmemberhours/v1/undo  {"contact","id"}     takes back their own entry while it waits
 *   All three answer with the person's hours as they now stand.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object), so
 * it runs without sharing on purpose. The app sends the Contact Id of the signed-in person's session, or of the sealed link
 * staff sent them, and checks it again on every answer. Never says who decided, or why hours weren't counted. Contract
 * mirrored in the app's worker/hours.ts.
 */
@RestResource(urlMapping='/wcfmemberhours/v1/*')
global without sharing class WCF_MemberHours {
    static final Integer MAX_WAITING = 20, DECLINED_DAYS = 60;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'mine') { send(404, err('not_found')); return; }
            Id cid = WCF_MemberEvents.contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            Map<String, Object> a = mine(cid);
            send(a == null ? 404 : 200, a == null ? err('not_found') : a);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberHours GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req.requestURI);
            if ((r != 'log' && r != 'undo') || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { body = null; }
            Id cid = body == null || !(body.get('contact') instanceof String) ? null : WCF_MemberEvents.contactId((String) body.get('contact'));
            if (cid == null) { send(400, err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            String no = r == 'log' ? log(cid, body) : undo(cid, body);
            if (no == null) { send(200, mine(cid)); return; }
            Database.rollback(sp);   // never an agreement without the hours it came with
            send(no == 'bad_request' ? 400 : 409, err(no));
        } catch (WCF_VolunteerHours.BadEntryException e) {
            Database.rollback(sp);
            send(400, err(e.getMessage()));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberHours POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** null when saved, or why not. */
    static String log(Id cid, Map<String, Object> body) {
        if (!WCF_MemberEvents.termsOk(body) || !new Set<String>{ 'contact', 'day', 'hours', 'kind', 'place', 'details', 'terms', 'wording' }.containsAll(body.keySet())) return 'bad_request';
        WCF_VolunteerHours.Entry e = WCF_VolunteerHours.read(body, WCF_VolunteerHours.BACK_DAYS);
        // One at a time for each person, so that two taps can't both pass the checks below.
        List<Contact> locked = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        if (WCF_VolunteerHours.isDuplicate(cid, e, null)) return 'duplicate';
        if (waiting(cid).size() >= MAX_WAITING) return 'too_many';
        if (!WCF_MemberEvents.agreed(cid, body, null)) return 'agree_first';
        WCF_VolunteerHours.log(cid, e);
        return null;
    }
    static String undo(Id cid, Map<String, Object> body) {
        Object raw = body.get('id');
        Id entry = raw instanceof String ? WCF_MemberEvents.idOf((String) raw, GW_Volunteers__Volunteer_Hours__c.SObjectType) : null;
        if (entry == null || body.size() != 2) return 'bad_request';
        GW_Volunteers__Volunteer_Hours__c h = WCF_VolunteerHours.waitingEntry(entry);
        if (h == null || h.GW_Volunteers__Contact__c != cid) return 'gone';
        WCF_VolunteerHours.takeBack(entry);
        return null;
    }

    static List<Object> waiting(Id cid) {
        List<Object> rows = new List<Object>();
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT Id, GW_Volunteers__Start_Date__c, GW_Volunteers__Hours_Worked__c, Work_Kind__c, Work_Place__c, Work_Details__c
                FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :cid AND Work_Kind__c != null AND GW_Volunteers__Status__c = :WCF_VolunteerHours.WAITING
                ORDER BY Submitted_At__c DESC, Id DESC LIMIT 50]) {
            Map<String, Object> row = WCF_VolunteerHours.toMap(h);
            row.put('id', h.Id);
            rows.add(row);
        }
        return rows;
    }

    static Map<String, Object> mine(Id cid) {
        List<Contact> cs = [SELECT Name, FirstName FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        List<Object> declined = new List<Object>();
        DateTime since = System.now().addDays(-DECLINED_DAYS);
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Start_Date__c, GW_Volunteers__Hours_Worked__c, Work_Kind__c, Work_Place__c, Work_Details__c
                FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :cid AND Work_Kind__c != null AND GW_Volunteers__Status__c = :WCF_VolunteerHours.NOT_COUNTED
                AND Reviewed_At__c >= :since ORDER BY Reviewed_At__c DESC LIMIT 20]) declined.add(WCF_VolunteerHours.toMap(h));
        WCF_Volunteer_Agreement__c a = WCF_MemberEvents.agreement(cid);
        Map<String, Object> out = WCF_VolunteerHours.approvedFor(cid);
        out.putAll(new Map<String, Object>{ 'contactId' => cid, 'name' => cs[0].Name, 'firstName' => cs[0].FirstName, 'agreedVersion' => a == null ? null : a.Version__c,
            'waiting' => waiting(cid), 'declined' => declined });
        return out;
    }

    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmemberhours/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return WCF_MemberEvents.err(code); }
    static void send(Integer status, Object body) { WCF_MemberEvents.send(status, body); }
}
