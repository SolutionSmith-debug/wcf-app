/**
 * WCF_AppPostClass: after the course, for staff in the WCF web app. Called AS THE SIGNED-IN STAFF USER, like
 * WCF_AppApi: "with sharing" and USER_MODE, so each person sees and changes only what their own Salesforce access
 * allows. Each block comes back { "available": false } when the user can't read it.
 *
 *   GET  /services/apexrest/wcfapp/v1/postclass/binders
 *        Printed certificate binders: address needed, ready to mail (with the confirmed address), mailed in 30 days.
 *   GET  /services/apexrest/wcfapp/v1/postclass/person?id=<Contact Id>
 *        One person's certificate and binder, and how each later check-in compared with their Baseline (the
 *        category only: Improved, Holding steady or Reach out; no scores, no areas).
 *   POST /services/apexrest/wcfapp/v1/postclass/binder   {"id":"<Program_Enrollment__c Id>","status":"Mailed"|"Ready to Mail"}
 *        Mark a binder mailed (from Ready to Mail; Binder_Mailed_On__c = today, Eastern), or undo that.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/* (Salesforce picks the longest pattern that matches).
 * Access is granted by the WCF_App_User permission set. Contract mirrored in the app's worker/postclass.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/postclass/*')
global with sharing class WCF_AppPostClass {
    public static final String NEEDED = 'Address Needed';
    public static final String READY = 'Ready to Mail';
    public static final String MAILED = 'Mailed';
    /** Mailed binders stay on the list this long, so a mistake can be undone. */
    public static final Integer MAILED_DAYS = 30;
    static final Integer MAX_ROWS = 500;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r == 'binders') {
                if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
                send(200, binders());
                return;
            }
            if (r == 'person') {
                Id cid = toId(req.params.get('id'), Contact.SObjectType);
                if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                if (WCF_AppSafety.isOwn(cid)) { send(403, err('own_record')); return; }   // never their own record
                List<Contact> cs = Database.query('SELECT Id FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
                if (cs.isEmpty()) { send(404, err('not_found')); return; }
                send(200, person(cid));
                return;
            }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppPostClass GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'binder') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            Id eid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, Program_Enrollment__c.SObjectType);
            String status = body.get('status') instanceof String ? (String) body.get('status') : null;
            if (eid == null || (status != MAILED && status != READY)) { send(400, err('bad_request')); return; }

            List<UserRecordAccess> acc = [SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = :UserInfo.getUserId() AND RecordId = :eid];
            if (acc.isEmpty() || !acc[0].HasEditAccess) { send(403, err('forbidden')); return; }
            List<Program_Enrollment__c> rows = Database.query('SELECT Id, Binder_Status__c FROM Program_Enrollment__c WHERE Id = :eid LIMIT 1', AccessLevel.USER_MODE);
            if (rows.isEmpty()) { send(404, err('not_found')); return; }
            String current = rows[0].Binder_Status__c;
            if (current != status) {
                // Mailed only from Ready to Mail (the address is confirmed); Ready to Mail again only as an undo of Mailed.
                if ((status == MAILED && current != READY) || (status == READY && current != MAILED)) { send(409, err('bad_state')); return; }
                Database.update(new Program_Enrollment__c(Id = eid, Binder_Status__c = status,
                    Binder_Mailed_On__c = status == MAILED ? WCF_AppApi.todayEt() : null), AccessLevel.USER_MODE);
            }
            send(200, binders());
        } catch (System.DmlException e) {
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppPostClass POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== binders ===========================

    public static Map<String, Object> binders() {
        Date today = WCF_AppApi.todayEt();
        Date since = today.addDays(-MAILED_DAYS);
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'mailedDays' => MAILED_DAYS };
        Set<String> waiting = new Set<String>{ NEEDED, READY };
        String sent = MAILED;
        List<Program_Enrollment__c> rows;
        try {
            rows = Database.query('SELECT Id, Contact__c, Contact__r.Name, Contact__r.MailingStreet, Contact__r.MailingCity, '
                + 'Contact__r.MailingState, Contact__r.MailingPostalCode, Contact__r.Mailing_Address_Confirmed_On__c, Cohort__r.Name, '
                + 'Certificate_Sent_On__c, Binder_Status__c, Binder_Mailed_On__c FROM Program_Enrollment__c '
                + 'WHERE Binder_Status__c IN :waiting OR (Binder_Status__c = :sent AND Binder_Mailed_On__c >= :since) '
                + 'ORDER BY Certificate_Sent_On__c ASC NULLS LAST, Contact__r.LastName LIMIT ' + MAX_ROWS, AccessLevel.USER_MODE);
        } catch (Exception e) {
            out.put('available', false);
            for (String k : new List<String>{ 'needed', 'ready', 'mailed' }) out.put(k, new List<Object>());
            return out;
        }
        // (Apex names ignore case, so these can't be called needed/ready/mailed beside the constants.)
        List<Object> needList = new List<Object>(), readyList = new List<Object>(), mailedList = new List<Object>();
        for (Program_Enrollment__c e : rows) {
            Date issued = e.Certificate_Sent_On__c == null ? null : Date.valueOf(e.Certificate_Sent_On__c.format('yyyy-MM-dd', 'America/New_York'));
            Map<String, Object> m = new Map<String, Object>{
                'enrollmentId' => e.Id, 'personId' => e.Contact__c, 'name' => e.Contact__r == null ? 'Unknown person' : e.Contact__r.Name,
                'cohort' => e.Cohort__r == null ? null : e.Cohort__r.Name, 'certificateOn' => day(issued)
            };
            if (e.Binder_Status__c == NEEDED) {
                m.put('days', issued == null ? null : (Object) issued.daysBetween(today));
                needList.add(m);
            } else if (e.Binder_Status__c == READY) {
                m.put('address', addressLines(e.Contact__r));
                m.put('confirmedOn', e.Contact__r == null ? null : day(e.Contact__r.Mailing_Address_Confirmed_On__c));
                readyList.add(m);
            } else {
                m.put('mailedOn', day(e.Binder_Mailed_On__c));
                mailedList.add(m);
            }
        }
        out.put('available', true);
        out.put('needed', needList);
        out.put('ready', readyList);
        out.put('mailed', mailedList);
        return out;
    }

    /** "100 Main St", "Apt 4", "Jupiter, FL 33458": what goes on the envelope. */
    static List<String> addressLines(Contact c) {
        List<String> out = new List<String>();
        if (c == null) return out;
        if (String.isNotBlank(c.MailingStreet)) for (String l : c.MailingStreet.split('\\r?\\n')) if (String.isNotBlank(l)) out.add(l.trim());
        String town = String.isBlank(c.MailingCity) ? '' : c.MailingCity.trim();
        String tail = ((String.isBlank(c.MailingState) ? '' : c.MailingState.trim()) + ' ' + (String.isBlank(c.MailingPostalCode) ? '' : c.MailingPostalCode.trim())).trim();
        String last = String.isBlank(town) ? tail : (String.isBlank(tail) ? town : town + ', ' + tail);
        if (String.isNotBlank(last)) out.add(last);
        return out;
    }

    // =========================== one person ===========================

    public static Map<String, Object> person(Id cid) {
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        try {
            List<Program_Enrollment__c> es = Database.query('SELECT Id, Cohort__r.Name, Certificate_Sent_On__c, Binder_Status__c, Binder_Mailed_On__c '
                + 'FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c != \'Withdrawn\' '
                + 'ORDER BY Certificate_Sent_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 1', AccessLevel.USER_MODE);
            Map<String, Object> cert = null;
            if (!es.isEmpty()) {
                Program_Enrollment__c e = es[0];
                cert = new Map<String, Object>{
                    'enrollmentId' => e.Id, 'cohort' => e.Cohort__r == null ? null : e.Cohort__r.Name,
                    'certificateOn' => e.Certificate_Sent_On__c == null ? null : e.Certificate_Sent_On__c.format('yyyy-MM-dd', 'America/New_York'),
                    'binder' => e.Binder_Status__c, 'mailedOn' => day(e.Binder_Mailed_On__c)
                };
            }
            out.put('certificate', new Map<String, Object>{ 'available' => true, 'value' => cert });
        } catch (Exception e) {
            out.put('certificate', new Map<String, Object>{ 'available' => false, 'value' => null });
        }
        try {
            // The result category ("Reach out") is a status flag: staff with a response duty only (WCF_AppSafety).
            if (!WCF_AppSafety.canSeeFlags()) throw new WCF_AppSafety.NotAllowedException();
            List<Object> rows = new List<Object>();
            for (Assessment_Result__c r : Database.query('SELECT Assessment_Wave__c, Administration_Date__c, Baseline_Comparison_Result__c, '
                    + 'Baseline_Comparison_Sent_On__c FROM Assessment_Result__c WHERE Contact__c = :cid AND Baseline_Comparison_Result__c != null '
                    + 'ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 12', AccessLevel.USER_MODE)) {
                rows.add(new Map<String, Object>{
                    'wave' => r.Assessment_Wave__c, 'on' => day(r.Administration_Date__c),
                    'result' => r.Baseline_Comparison_Result__c, 'emailedOn' => dayEt(r.Baseline_Comparison_Sent_On__c)
                });
            }
            out.put('comparisons', new Map<String, Object>{ 'available' => true, 'count' => rows.size(), 'rows' => rows });
        } catch (Exception e) {
            out.put('comparisons', new Map<String, Object>{ 'available' => false, 'count' => 0, 'rows' => new List<Object>() });
        }
        return out;
    }

    // =========================== plumbing ===========================
    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/postclass/').removeEnd('/').toLowerCase();
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String dayEt(Datetime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
    /** A record Id of the given object, or null. (Like WCF_AppApi's, which is private to it.) */
    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
