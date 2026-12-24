/**
 * WCF_MemberMakeupLink: "Email me my link" on My steps in the WCF web app (Seth, Dec 23 2026).
 *
 *   POST /services/apexrest/wcfmember/v1/makeup-link/send   { "contact": <Contact Id>, "week": 1 to 6 }
 *       Sends that person their own open make-up email again: the same email WCF_Makeup sent the first time, to the
 *       address on their Contact, with leadership copied the same way. Answers { contactId, week, sent }.
 *       409 no_makeup: that week has no make-up open for them. 409 no_email: WCF has no address to send it to.
 *
 * The personal link and its token are never in the answer: the link stays in email. Nothing on the make-up changes, so
 * its due time, reminder and first-sent time stand. A make-up is open here by the rule the emails and the make-up page use: the link
 * went out, it isn't done or closed, its due time hasn't passed, the recording is still approved and they are still in the class.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), like the other member classes:
 * without sharing on purpose, and only about the Contact the app takes from the member's own session. The app limits how
 * often one member can ask. Contract mirrored in the app's worker/member-attendance.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/makeup-link/*')
global without sharing class WCF_MemberMakeupLink {
    /** Weeks 1 to 6 have a make-up (WCF_Makeup.createRows). */
    static final Integer LAST_WEEK = 6;
    /** Tests keep the email here instead of sending it: a sandbox may have email switched off. */
    @TestVisible static List<Messaging.SingleEmailMessage> testSent = new List<Messaging.SingleEmailMessage>();
    @TestVisible static String testError;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/makeup-link/').removeEnd('/').toLowerCase() != 'send') { fail(404, 'not_found'); return; }
            Object raw;
            try { raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { fail(400, 'bad_request'); return; }
            if (!(raw instanceof Map<String, Object>) || !req.params.isEmpty()) { fail(400, 'bad_request'); return; }
            Map<String, Object> b = (Map<String, Object>) raw;
            Id cid = contactId(b.get('contact'));
            Object week = b.get('week');
            if (cid == null || b.size() != 2 || !(week instanceof Integer) || (Integer) week < 1 || (Integer) week > LAST_WEEK) { fail(400, 'bad_request'); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { fail(404, 'not_found'); return; }
            String problem = send(cid, (Integer) week, System.now());
            if (problem == 'not_sent') { fail(500, problem); return; }
            if (problem != null) { fail(409, problem); return; }
            answer(200, new Map<String, Object>{ 'contactId' => cid, 'week' => week, 'sent' => true });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberMakeupLink POST ' + e.getTypeName() + ': ' + e.getMessage());
            fail(500, 'server_error');
        }
    }

    /** null when it was sent, else why not. */
    @TestVisible static String send(Id cid, Integer week, DateTime now) {
        Attendance__c a = openMakeup(cid, week, now);
        if (a == null) return 'no_makeup';
        if (String.isBlank(a.Enrollment__r.Contact__r.Email)) return 'no_email';
        // Someone who missed an earlier class too reads different words about what happens if this one isn't finished.
        Boolean repeat = a.Makeup_Required__c == true && WCF_ResiliencyOps.priorNoShowContacts(new Set<Id>{ cid }, a.Enrollment__r.Cohort__c).contains(cid);
        String problem = deliver(WCF_Makeup.email(a.Makeup_Video__r, a, false, repeat));
        if (problem == null) return null;
        System.debug(LoggingLevel.ERROR, 'WCF_MemberMakeupLink not sent: ' + problem);
        return 'not_sent';
    }

    /** null when Salesforce took it, else why not. */
    static String deliver(Messaging.SingleEmailMessage m) {
        if (Test.isRunningTest()) {
            if (testError == null) testSent.add(m);
            return testError;
        }
        try {
            Messaging.SendEmailResult r = Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ m }, false)[0];
            return r.isSuccess() ? null : r.getErrors()[0].getMessage();
        } catch (Exception e) { return e.getMessage(); }
    }

    static Attendance__c openMakeup(Id cid, Integer week, DateTime now) {
        // The fields WCF_Makeup.email reads (the same as its reminders).
        for (Attendance__c a : [SELECT Id, Makeup_Token__c, Makeup_Required__c, Makeup_Due__c, Minutes_Attended__c, Enrollment__c,
                Enrollment__r.Contact__c, Enrollment__r.Contact__r.FirstName, Enrollment__r.Contact__r.Name, Enrollment__r.Contact__r.Email,
                Enrollment__r.Cohort__c, Makeup_Video__c, Makeup_Video__r.Name, Makeup_Video__r.Week__c, Makeup_Video__r.Session_Date__c,
                Makeup_Video__r.Duration_Seconds__c, Makeup_Video__r.Cohort__r.Name
                FROM Attendance__c WHERE Enrollment__r.Contact__c = :cid AND Enrollment__r.Status__c IN ('Enrolled', 'Active')
                AND Makeup_Token__c != null AND Makeup_Link_Sent__c != null AND Makeup_Completed__c = null AND Makeup_Outcome__c = null
                AND Makeup_Due__c > :now AND Makeup_Video__c != null AND Makeup_Video__r.Approved__c = true
                ORDER BY Makeup_Due__c LIMIT 20]) {
            if (Integer.valueOf(a.Makeup_Video__r.Week__c) == week) return a;
        }
        return null;
    }

    static Id contactId(Object x) {
        if (!(x instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) x)) return null;
        try {
            Id i = Id.valueOf((String) x);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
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
