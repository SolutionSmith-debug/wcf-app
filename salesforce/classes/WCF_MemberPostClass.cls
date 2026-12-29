/**
 * WCF_MemberPostClass: after the course, for the member (participant) side of the WCF web app.
 *
 *   GET  /services/apexrest/wcfmember/v1/postclass/certificate?contact=<Contact Id>
 *        Their Certificate of Recognition once WCF has issued it (Certificate_Sent_On__c set by WCF_CertificateSender),
 *        and where their printed binder stands: address needed, ready to mail, or mailed.
 *   GET  /services/apexrest/wcfmember/v1/postclass/progress?contact=<Contact Id>
 *        Each later check-in compared with the one they gave when they started, worked out by WCF_BaselineComparison
 *        (the same rule and wording as the comparison email): the areas that improved, or a supportive line.
 *        Never a score, never an area that moved the wrong way (Seth, Dec 7 2026).
 *   POST /services/apexrest/wcfmember/v1/postclass/binder-address
 *        {"contact":"<Contact Id>","street":"..","street2":"..","city":"..","region":"FL","postal":"33458"}
 *        Confirms the mailing address for the printed binder. The same save as the emailed page WCF_AddressEndpoint:
 *        the Contact's mailing address, Mailing_Address_Confirmed_On__c, and Address Needed -> Ready to Mail.
 *
 * Called only by the "WCF App Member Service" user, like WCF_MemberApi (permission set WCF_Member_Service grants
 * these two classes and no object). So it runs without sharing on purpose and answers only about the Contact the app
 * names, which the app takes from the member's own session and checks again on the answer. This longer URL mapping
 * wins over WCF_MemberApi's /wcfmember/v1/* (Salesforce picks the longest pattern that matches).
 * Contract mirrored in the app's worker/postclass.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/postclass/*')
global without sharing class WCF_MemberPostClass {
    public static final String NEEDED = 'Address Needed';
    public static final String READY = 'Ready to Mail';
    public static final String MAILED = 'Mailed';
    /** Binder states a member may see. Not Needed (and blank) show nothing. */
    static final Map<String, String> BINDER = new Map<String, String>{ NEEDED => 'needed', READY => 'ready', MAILED => 'mailed' };
    /** The same list as WCF_AddressEndpoint: states, DC, territories and military mail. */
    @TestVisible static final Set<String> STATES = new Set<String>(('AL,AK,AZ,AR,CA,CO,CT,DE,DC,FL,GA,HI,ID,IL,IN,IA,KS,KY,LA,ME,MD,MA,MI,MN,MS,MO,MT,'
        + 'NE,NV,NH,NJ,NM,NY,NC,ND,OH,OK,OR,PA,RI,SC,SD,TN,TX,UT,VT,VA,WA,WV,WI,WY,PR,GU,VI,AS,MP,AA,AE,AP').split(','));
    static final Set<String> ADDRESS_KEYS = new Set<String>{ 'contact', 'street', 'street2', 'city', 'region', 'postal' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'certificate' && r != 'progress') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            send(200, r == 'certificate' ? certificate(cid) : progress(cid));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberPostClass GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'binder-address' || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_request')); return; }
            if (body == null || !ADDRESS_KEYS.containsAll(body.keySet())) { send(400, err('bad_request')); return; }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            if (cid == null) { send(400, err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }

            Addr a = new Addr();
            a.street = clean(body.get('street')); a.street2 = clean(body.get('street2')); a.city = clean(body.get('city'));
            a.region = clean(body.get('region')).toUpperCase(); a.postal = clean(body.get('postal'));
            String problem = validate(a);
            if (problem != null) { send(400, err(problem)); return; }

            Program_Enrollment__c e = issued(cid);
            if (e == null || (e.Binder_Status__c != NEEDED && e.Binder_Status__c != READY)) { send(409, err('no_binder')); return; }
            save(cid, a);
            send(200, certificate(cid));
        } catch (System.DmlException e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberPostClass save ' + e.getMessage());
            send(400, err('rejected'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberPostClass POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== certificate and binder ===========================

    /** The enrollment whose certificate WCF issued most recently. A Withdrawn enrollment never counts. */
    @TestVisible static Program_Enrollment__c issued(Id cid) {
        List<Program_Enrollment__c> rows = [SELECT Id, Certificate_Sent_On__c, Binder_Status__c, Binder_Mailed_On__c, Completion_Date__c,
                Cohort__r.Name, Cohort__r.Completion_Date__c
            FROM Program_Enrollment__c
            WHERE Contact__c = :cid AND Certificate_Sent_On__c != null AND Cohort__c != null AND Status__c != 'Withdrawn'
            ORDER BY Certificate_Sent_On__c DESC LIMIT 1];
        return rows.isEmpty() ? null : rows[0];
    }

    static Map<String, Object> certificate(Id cid) {
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'certificate' => null, 'binder' => null };
        Program_Enrollment__c e = issued(cid);
        if (e == null) return out;
        Contact c = [SELECT Id, FirstName, LastName, MailingStreet, MailingCity, MailingState, MailingPostalCode FROM Contact WHERE Id = :cid];
        out.put('certificate', new Map<String, Object>{
            'name' => ((c.FirstName == null ? '' : c.FirstName) + ' ' + (c.LastName == null ? '' : c.LastName)).trim(),
            'cohort' => e.Cohort__r.Name,
            'completedOn' => day(completedOn(e)),
            'issuedOn' => e.Certificate_Sent_On__c.format('yyyy-MM-dd', 'America/New_York')
        });
        String b = BINDER.get(e.Binder_Status__c);
        if (b != null) {
            Map<String, Object> binder = new Map<String, Object>{ 'status' => b, 'mailedOn' => day(e.Binder_Mailed_On__c) };
            // Their own address, to check or correct. Not once it has been mailed.
            if (b != 'mailed') binder.put('address', address(c));
            out.put('binder', binder);
        }
        return out;
    }

    /** As WCF_CertificateController: the cohort's completion date, else the enrollment's, else the day it was issued. */
    static Date completedOn(Program_Enrollment__c e) {
        if (e.Cohort__r != null && e.Cohort__r.Completion_Date__c != null) return e.Cohort__r.Completion_Date__c;
        if (e.Completion_Date__c != null) return e.Completion_Date__c;
        return Date.valueOf(e.Certificate_Sent_On__c.format('yyyy-MM-dd', 'America/New_York'));
    }

    static Map<String, Object> address(Contact c) {
        List<String> lines = String.isBlank(c.MailingStreet) ? new List<String>() : c.MailingStreet.split('\\r?\\n');
        List<String> rest = new List<String>();
        for (Integer i = 1; i < lines.size(); i++) if (String.isNotBlank(lines[i])) rest.add(lines[i].trim());
        return new Map<String, Object>{
            'street' => lines.isEmpty() ? '' : lines[0].trim(), 'street2' => String.join(rest, ' '),
            'city' => c.MailingCity == null ? '' : c.MailingCity, 'region' => c.MailingState == null ? '' : c.MailingState,
            'postal' => c.MailingPostalCode == null ? '' : c.MailingPostalCode
        };
    }

    @TestVisible class Addr { public String street, street2, city, region, postal; }

    /** What a Contact's city holds. A longer one was refused by the save itself, with nothing to say which line it was. */
    static final Integer CITY_MAX = Contact.MailingCity.getDescribe().getLength();

    /** The checks WCF_AddressEndpoint makes, and the city's length, as codes the app turns into words. */
    @TestVisible static String validate(Addr a) {
        if (String.isBlank(a.street) || String.isBlank(a.city) || String.isBlank(a.region) || String.isBlank(a.postal)) return 'address_missing';
        if (a.city.length() > CITY_MAX) return 'city_long';
        if (!STATES.contains(a.region)) return 'bad_state';
        if (!Pattern.matches('\\d{5}(-\\d{4})?', a.postal)) return 'bad_zip';
        return null;
    }

    @TestVisible static String clean(Object v) {
        if (!(v instanceof String)) return '';
        String s = ((String) v).replaceAll('[\\r\\n\\t]+', ' ').normalizeSpace();
        return s.length() > 120 ? s.left(120) : s;
    }

    static void save(Id cid, Addr a) {
        Contact c = [SELECT MailingCountry FROM Contact WHERE Id = :cid];
        update new Contact(Id = cid,
            MailingStreet = String.isBlank(a.street2) ? a.street : a.street + '\n' + a.street2,
            MailingCity = a.city, MailingState = a.region, MailingPostalCode = a.postal,
            MailingCountry = String.isBlank(c.MailingCountry) ? 'United States' : c.MailingCountry,
            Mailing_Address_Confirmed_On__c = Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York')));
        List<Program_Enrollment__c> toReady = new List<Program_Enrollment__c>();   // (not "ready": Apex names ignore case)
        for (Program_Enrollment__c e : [SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :cid AND Binder_Status__c = :NEEDED])
            toReady.add(new Program_Enrollment__c(Id = e.Id, Binder_Status__c = READY));
        if (!toReady.isEmpty()) update toReady;
    }

    // =========================== progress since they started ===========================

    static Map<String, Object> progress(Id cid) {
        List<String> f = new List<String>{ 'Id', 'Assessment_Wave__c', 'Administration_Date__c', 'CreatedDate' };
        for (WCF_BaselineComparison.Measure m : WCF_BaselineComparison.MEASURES) f.add(m.field);
        String fields = String.join(f, ', ');
        Set<String> baseWaves = WCF_BaselineComparison.BASELINE_WAVES;
        List<Object> items = new List<Object>();
        // Their earliest Baseline (or an intake with no wave), as the comparison email uses.
        List<Assessment_Result__c> base = Database.query('SELECT ' + fields + ' FROM Assessment_Result__c WHERE Contact__c = :cid'
            + ' AND (Assessment_Wave__c = null OR Assessment_Wave__c IN :baseWaves) ORDER BY Administration_Date__c ASC NULLS LAST, CreatedDate ASC LIMIT 1');
        if (!base.isEmpty()) {
            // Only check-ins whose results letter went out, as the email waits for it too.
            for (Assessment_Result__c r : Database.query('SELECT ' + fields + ' FROM Assessment_Result__c WHERE Contact__c = :cid'
                    + ' AND Interpretation_Status__c = \'Success\' AND Assessment_Wave__c != null AND Assessment_Wave__c NOT IN :baseWaves'
                    + ' ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 12')) {
                WCF_BaselineComparison.Outcome o = WCF_BaselineComparison.compare(base[0], r);
                String res = o.result();
                if (res == null) continue;
                Date taken = r.Administration_Date__c != null ? r.Administration_Date__c : Date.valueOf(r.CreatedDate.format('yyyy-MM-dd', 'America/New_York'));
                items.add(new Map<String, Object>{
                    'wave' => r.Assessment_Wave__c, 'on' => day(taken),
                    'result' => res == WCF_BaselineComparison.RES_IMPROVED ? 'improved' : (o.declined.isEmpty() ? 'steady' : 'support'),
                    'improved' => o.improved,
                    // The email adds "Your other areas are holding steady" only when nothing slipped.
                    'othersSteady' => !o.improved.isEmpty() && o.declined.isEmpty() && !o.steady.isEmpty()
                });
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'items' => items };
    }

    // =========================== helpers ===========================
    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmember/v1/postclass/').removeEnd('/').toLowerCase();
    }
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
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
