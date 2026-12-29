/**
 * WCF_MemberFromWcf: "Messages from WCF" in a person's own app account (Seth, Dec 23 2026). Staff write them on a
 * follow-up (WCF_AppReach); this is how the person reads them.
 *
 *   GET  /services/apexrest/wcfmember/v1/from-wcf?contact=<Contact Id>
 *        Their own messages sent in the app, newest first: { contactId, unread, missing, messages: [{ on, text, seen }] }. missing = how many older ones aren't in it
 *   POST /services/apexrest/wcfmember/v1/from-wcf/read   { "contact": <Contact Id>, "to": "<time of the newest one shown>" }
 *        Marks what they were shown as read. One that arrived since stays new.
 *
 * Never who wrote it, what follow-up it was about, or a record Id, and never a message that went by email.
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), like the other member classes:
 * without sharing on purpose, and only about the Contact the app takes from the member's own session.
 * Contract mirrored in the app's worker/member-from-wcf.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/from-wcf/*')
global without sharing class WCF_MemberFromWcf {
    static final Integer MOST = 50;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1 || path() != '') { fail(400, 'bad_request'); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { fail(404, 'not_found'); return; }
            answer(200, mine(cid));
        } catch (Exception e) { broke('GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (path() != 'read') { fail(404, 'not_found'); return; }
            Object raw;
            try { raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { fail(400, 'bad_request'); return; }
            if (!(raw instanceof Map<String, Object>) || !req.params.isEmpty()) { fail(400, 'bad_request'); return; }
            Map<String, Object> b = (Map<String, Object>) raw;
            Id cid = contactId(b.get('contact'));
            DateTime to = timeOf(b.get('to'));
            if (cid == null || to == null || b.size() != 2) { fail(400, 'bad_request'); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { fail(404, 'not_found'); return; }
            DateTime upTo = to.addSeconds(1);   // the app has whole seconds
            List<WCF_Staff_Message__c> seen = [SELECT Id FROM WCF_Staff_Message__c WHERE Contact__c = :cid AND Way__c = 'App' AND State__c = 'Sent'
                AND Read_On__c = null AND Sent_On__c < :upTo LIMIT 200];
            for (WCF_Staff_Message__c m : seen) m.Read_On__c = System.now();
            update seen;
            answer(200, mine(cid));
        } catch (Exception e) { broke('POST', e); }
    }

    static Map<String, Object> mine(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Staff_Message__c m : [SELECT Body__c, Sent_On__c, Read_On__c FROM WCF_Staff_Message__c WHERE Contact__c = :cid AND Way__c = 'App' AND State__c = 'Sent'
                AND Sent_On__c != null ORDER BY Sent_On__c DESC, Id DESC LIMIT :MOST])
            out.add(new Map<String, Object>{ 'on' => WCF_AppApi.iso(m.Sent_On__c), 'text' => m.Body__c, 'seen' => m.Read_On__c != null });
        Integer unread = [SELECT COUNT() FROM WCF_Staff_Message__c WHERE Contact__c = :cid AND Way__c = 'App' AND State__c = 'Sent' AND Read_On__c = null];
        Integer missing = out.size() < MOST ? 0 : [SELECT COUNT() FROM WCF_Staff_Message__c WHERE Contact__c = :cid AND Way__c = 'App' AND State__c = 'Sent' AND Sent_On__c != null] - out.size();
        return new Map<String, Object>{ 'contactId' => cid, 'unread' => unread, 'missing' => missing, 'messages' => out };
    }

    static DateTime timeOf(Object x) {
        if (!(x instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z', (String) x)) return null;
        try { return DateTime.valueOfGmt(((String) x).replace('T', ' ').removeEnd('Z')); } catch (Exception e) { return null; }
    }
    static Id contactId(Object x) {
        if (!(x instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) x)) return null;
        try {
            Id i = Id.valueOf((String) x);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static String path() { return RestContext.request.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/from-wcf').removeStart('/').removeEnd('/').toLowerCase(); }
    static void broke(String how, Exception e) {
        System.debug(LoggingLevel.ERROR, 'WCF_MemberFromWcf ' + how + ' ' + e.getTypeName() + ': ' + e.getMessage());
        fail(500, 'server_error');
    }
    static void fail(Integer status, String code) { answer(status, new Map<String, Object>{ 'error' => code }); }
    static void answer(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
