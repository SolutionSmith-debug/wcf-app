/**
 * WCF_AppDogReview: staff in the WCF web app read one service dog application and record each contact with its references.
 *
 *   GET  .../wcfapp/v1/dog-review/one?id=<WCF_Program__c Id>       the answers (never health), references, contact log, files
 *                                                                  (healthFiles = how many more are with the health answers)
 *   GET  .../wcfapp/v1/dog-review/health?id=<WCF_Program__c Id>    the health and disability answers and the two health files, asked for on purpose
 *   GET  .../wcfapp/v1/dog-review/health-file?id=<..>&file=<ContentDocument Id>   may this person open that one, before the app sends them to it
 *   POST .../wcfapp/v1/dog-review/contact                          {referenceId, on, method, outcome, note}: adds one entry to
 *                                                                  that reference's log, then answers like "one"
 *
 * Runs as the signed-in staff user: "with sharing", every record query in user mode and every field checked first, so their
 * permission sets decide what comes back. Health answers need read access to WCF_Application_Health__c. Nobody opens their
 * own application here. Questions and their order come from the application form itself (WCF_DogApplicationForm).
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Contract mirrored in the app's worker/dog-review.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/dog-review/*')
global with sharing class WCF_AppDogReview {
    static final Integer NOTE_MAX = 1000;
    static final String CONCERN = 'Concern to discuss';
    /** Shown with the health answers, although they are kept on the application or the person. */
    static final Set<String> ALSO_HEALTH = new Set<String>{ 'conditions', 'conditionsOther', 'tasks', 'tasksOther', 'providerCare', 'vaRating', 'height', 'weight' };
    /** The files that are health information too, by the title the form gives them (Seth, Dec 27 2026). */
    static final Set<String> HEALTH_FILES = new Set<String>{ WCF_MemberApplication.SLOTS.get('providerForm').toLowerCase(), WCF_MemberApplication.SLOTS.get('vaLetter').toLowerCase() };
    /** Never shown here: the waiver code itself, and whether they added the card fee. */
    static final Set<String> SKIP = new Set<String>{ 'waiverCode', 'coverFee' };
    static final Map<String, String> MORE_CONTACT = new Map<String, String>{
        'email' => 'Email', 'preferredContact' => 'Preferred_Method_of_Contact__c', 'branch' => 'Branch_or_Service__c'
    };

    public class StopException extends Exception { public Integer status; }
    static StopException stop(Integer status, String code) { StopException s = new StopException(code); s.status = status; return s; }

    @HttpGet
    global static void doGet() {
        try {
            String r = route();
            WCF_Program__c p = r == 'one' || r == 'health' || r == 'health-file' ? application(RestContext.request.params.get('id')) : null;
            if (p == null) throw stop(404, 'not_found');
            send(200, r == 'one' ? one(p) : r == 'health' ? health(p) : healthFile(p, RestContext.request.params.get('file')));
        } catch (Exception e) { fail(e); }
    }

    @HttpPost
    global static void doPost() {
        try {
            if (route() != 'contact') throw stop(404, 'not_found');
            Object o;
            try { o = JSON.deserializeUntyped(RestContext.request.requestBody.toString()); } catch (Exception e) { throw stop(400, 'bad_request'); }
            if (!(o instanceof Map<String, Object>)) throw stop(400, 'bad_request');
            send(200, one(contact((Map<String, Object>) o)));
        } catch (Exception e) { fail(e); }
    }

    // =========================== one application ===========================

    static WCF_Program__c application(String raw) {
        Id pid = toId(raw, WCF_Program__c.SObjectType);
        if (pid == null) throw stop(400, 'bad_request');
        List<WCF_Program__c> ps = [SELECT Id, Name, CreatedDate, Contact__c, Contact__r.Name, Program_Type__c, Service_Dog_Stage__c, Signature_Date__c,
            Application_Submitted_Date__c, Application_Fee_Paid__c, Fee_Waived__c FROM WCF_Program__c WHERE Id = :pid WITH USER_MODE];
        if (ps.isEmpty() || !WCF_ServiceDogPipeline.isDog(ps[0])) throw stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(ps[0].Contact__c)) throw stop(403, 'own_record');
        return ps[0];
    }

    // Administrators can open every kind of record, so a permission set is recognised by the fields it opens.
    static Boolean canSeeHealth() {
        return Schema.sObjectType.WCF_Application_Health__c.isAccessible() && Schema.sObjectType.WCF_Application_Health__c.fields.Disability_Detail__c.isAccessible();
    }
    static Boolean canSeeLog() {
        return Schema.sObjectType.WCF_Reference_Contact__c.isAccessible() && Schema.sObjectType.WCF_Reference__c.fields.Contact_Status__c.isAccessible();
    }
    static Boolean canLog() {
        return canSeeLog() && Schema.sObjectType.WCF_Reference_Contact__c.isCreateable() && Schema.sObjectType.WCF_Reference_Contact__c.fields.Note__c.isCreateable();
    }

    static Map<String, Object> one(WCF_Program__c p) {
        DateTime sub = WCF_ServiceDogReport.submitted(p);
        Boolean logAccess = canSeeLog();
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'id' => p.Id, 'ref' => p.Name, 'personId' => p.Contact__c,
            'name' => p.Contact__r == null ? 'Unknown person' : p.Contact__r.Name,
            'stage' => String.isBlank(p.Service_Dog_Stage__c) ? '(no stage)' : p.Service_Dog_Stage__c,
            // The day in Florida, as on the Service Dog board: sub.date() would be the day in the reader's own time zone.
            'submittedOn' => sub == null ? null : ymd(WCF_AppReports.dayEt(sub)),
            'feePaid' => p.Application_Fee_Paid__c != null && p.Application_Fee_Paid__c > 0, 'feeWaived' => p.Fee_Waived__c == true,
            'sections' => sections(p, false), 'dogs' => dogs(p.Id),
            'healthAvailable' => canSeeHealth(),
            'referencesAvailable' => Schema.sObjectType.WCF_Reference__c.isAccessible(),
            'references' => references(p.Id, logAccess), 'logAvailable' => logAccess,
            'canLog' => canLog(),
            'files' => files(p.Id, false), 'healthFiles' => files(p.Id, true).size()
        };
    }

    static Map<String, Object> health(WCF_Program__c p) {
        if (!canSeeHealth()) throw stop(403, 'no_health_access');
        return new Map<String, Object>{ 'id' => p.Id, 'sections' => sections(p, true), 'files' => files(p.Id, true) };
    }
    static Map<String, Object> healthFile(WCF_Program__c p, String file) {
        if (!canSeeHealth()) throw stop(403, 'no_health_access');
        Id fid = toId(file, ContentDocument.SObjectType);
        for (Object o : files(p.Id, true)) if (fid != null && ((Map<String, Object>) o).get('id') == fid) return new Map<String, Object>{ 'id' => p.Id, 'file' => fid };
        throw stop(404, 'not_found');
    }

    /** The form's questions, in its order and words, with this person's answers. Blank answers are left out. */
    static List<Object> sections(WCF_Program__c p, Boolean healthOnly) {
        Map<String, String> contactKeys = WCF_MemberApplication.CONTACT_FIELDS.clone();
        contactKeys.putAll(MORE_CONTACT);
        Map<String, Object> values = new Map<String, Object>();
        read(values, WCF_Program__c.SObjectType, WCF_MemberApplication.PROGRAM_FIELDS, 'Id', p.Id);
        read(values, Contact.SObjectType, contactKeys, 'Id', p.Contact__c);
        if (healthOnly) read(values, WCF_Application_Health__c.SObjectType, WCF_MemberApplication.HEALTH_FIELDS, 'WCF_Program__c', p.Id);
        String kind = p.Contact__c == null ? null : population(p.Contact__c);
        if (kind == 'Veteran' || kind == 'First Responder') values.put('applicantType', kind);

        Map<String, Object> form = (Map<String, Object>) JSON.deserializeUntyped(WCF_MemberApplication.formBody().toString());
        Map<String, Map<String, Object>> asked = new Map<String, Map<String, Object>>();
        for (Object s : (List<Object>) form.get('sections')) for (Object i : (List<Object>) ((Map<String, Object>) s).get('items')) {
            Map<String, Object> q = (Map<String, Object>) i;
            if (q.get('key') != null) asked.put((String) q.get('key'), q);
        }
        List<Object> out = new List<Object>();
        for (Object s : (List<Object>) form.get('sections')) {
            Map<String, Object> sec = (Map<String, Object>) s;
            List<Object> rows = new List<Object>();
            for (Object i : (List<Object>) sec.get('items')) {
                Map<String, Object> q = (Map<String, Object>) i;
                String key = (String) q.get('key');
                if (key == null || SKIP.contains(key) || !values.containsKey(key)) continue;
                Boolean isHealth = ALSO_HEALTH.contains(key) || WCF_MemberApplication.HEALTH_FIELDS.containsKey(key);
                if (isHealth != healthOnly || !shows(q, asked, values, 0)) continue;
                rows.add(new Map<String, Object>{ 'label' => q.get('label'), 'type' => q.get('type'), 'value' => values.get(key) });
            }
            if (!rows.isEmpty()) out.add(new Map<String, Object>{ 'title' => sec.get('title'), 'rows' => rows });
        }
        return out;
    }

    /** False only when the answer a question hangs on is known and rules it out: a checkbox nobody was asked would read "No". */
    static Boolean shows(Map<String, Object> q, Map<String, Map<String, Object>> asked, Map<String, Object> values, Integer depth) {
        if (!(q.get('when') instanceof Map<String, Object>) || depth > 5) return true;
        Map<String, Object> w = (Map<String, Object>) q.get('when');
        String key = (String) w.get('key');
        if (values.containsKey(key)) {
            Set<String> given = new Set<String>(String.valueOf(values.get(key)).split('; '));
            Boolean hit = false;
            for (Object x : w.get('is') instanceof List<Object> ? (List<Object>) w.get('is') : new List<Object>{ w.get('is') }) if (given.contains(String.valueOf(x))) hit = true;
            if (!hit) return false;
        }
        return !asked.containsKey(key) || shows(asked.get(key), asked, values, depth + 1);
    }

    /** Reads the fields this user may see and keeps the ones with an answer, by the form's question key. */
    static void read(Map<String, Object> found, Schema.SObjectType t, Map<String, String> fields, String idField, Id recordId) {
        Schema.DescribeSObjectResult d = t.getDescribe();
        if (recordId == null || !d.isAccessible()) return;
        Map<String, Schema.SObjectField> all = d.fields.getMap();
        Set<String> names = new Set<String>();
        for (String f : fields.values()) if (all.containsKey(f) && all.get(f).getDescribe().isAccessible()) names.add(f);
        if (names.isEmpty()) return;
        List<SObject> rows = Database.query('SELECT ' + String.join(new List<String>(names), ', ') + ' FROM ' + d.getName() + ' WHERE ' + idField + ' = :recordId ORDER BY CreatedDate DESC LIMIT 1',
            AccessLevel.USER_MODE);
        if (rows.isEmpty()) return;
        for (String key : fields.keySet()) {
            String f = fields.get(key);
            Object v = names.contains(f) ? rows[0].get(f) : null;
            if (v == null || (v instanceof String && String.isBlank((String) v))) continue;
            Schema.DisplayType ft = all.get(f).getDescribe().getType();
            if (v instanceof Boolean) v = v == true ? 'Yes' : 'No';
            else if (ft == Schema.DisplayType.DATE) v = ymd((Date) v);
            else if (v instanceof Decimal) v = ((Decimal) v).stripTrailingZeros().toPlainString();
            else if (ft == Schema.DisplayType.MULTIPICKLIST) v = ((String) v).replace(';', '; ');
            found.put(key, String.valueOf(v));
        }
    }

    static String population(Id cid) {
        if (!Schema.sObjectType.Contact.fields.Population__c.isAccessible()) return null;
        List<Contact> cs = [SELECT Population__c FROM Contact WHERE Id = :cid WITH USER_MODE];
        return cs.isEmpty() ? null : cs[0].Population__c;
    }

    static List<Object> dogs(Id pid) {
        List<Object> out = new List<Object>();
        try {
            for (WCF_Applicant_Dog__c g : [SELECT Name, Breed__c, Age__c, Weight_lbs__c, Temperament__c FROM WCF_Applicant_Dog__c
                    WHERE WCF_Program__c = :pid WITH USER_MODE ORDER BY CreatedDate, Id LIMIT 20])
                out.add(new Map<String, Object>{ 'name' => g.Name, 'breed' => g.Breed__c, 'age' => text(g.Age__c), 'weight' => text(g.Weight_lbs__c), 'temperament' => g.Temperament__c });
        } catch (QueryException e) { return out; } // no access to these: the page simply doesn't list them
        return out;
    }
    static String text(Object v) { return v == null ? null : v instanceof Decimal ? ((Decimal) v).stripTrailingZeros().toPlainString() : String.valueOf(v); }

    // =========================== references ===========================

    static List<Object> references(Id pid, Boolean logAccess) {
        List<Object> out = new List<Object>();
        if (!Schema.sObjectType.WCF_Reference__c.isAccessible()) return out;
        Map<String, Schema.SObjectField> all = Schema.sObjectType.WCF_Reference__c.fields.getMap();
        List<String> fields = new List<String>{ 'Id', 'Name' };
        for (String f : new List<String>{ 'Relationship__c', 'Phone__c', 'Email__c', 'Years_Known__c', 'Last_Contact__c', 'Contact_Status__c', 'Contact_Status_On__c' })
            if (all.get(f).getDescribe().isAccessible()) fields.add(f);
        List<WCF_Reference__c> refs = Database.query('SELECT ' + String.join(fields, ', ') + ' FROM WCF_Reference__c WHERE WCF_Program__c = :pid ORDER BY CreatedDate, Id LIMIT 20',
            AccessLevel.USER_MODE);

        Map<Id, List<Object>> log = new Map<Id, List<Object>>();
        if (logAccess) {
            Boolean notes = Schema.sObjectType.WCF_Reference_Contact__c.fields.Note__c.isAccessible();
            for (WCF_Reference_Contact__c c : Database.query('SELECT Id, WCF_Reference__c, Contacted_On__c, Method__c, Outcome__c, CreatedBy.Name' + (notes ? ', Note__c' : '')
                    + ' FROM WCF_Reference_Contact__c WHERE WCF_Reference__r.WCF_Program__c = :pid ORDER BY Contacted_On__c DESC, CreatedDate DESC, Name DESC LIMIT 300', AccessLevel.USER_MODE)) {
                if (!log.containsKey(c.WCF_Reference__c)) log.put(c.WCF_Reference__c, new List<Object>());
                log.get(c.WCF_Reference__c).add(new Map<String, Object>{ 'id' => c.Id, 'on' => ymd(c.Contacted_On__c), 'method' => c.Method__c, 'outcome' => c.Outcome__c,
                    'note' => notes ? c.Note__c : null, 'by' => c.CreatedBy == null ? null : c.CreatedBy.Name });
            }
        }
        for (WCF_Reference__c r : refs) {
            Map<String, Object> f = r.getPopulatedFieldsAsMap();
            out.add(new Map<String, Object>{
                'id' => r.Id, 'name' => r.Name, 'relationship' => f.get('Relationship__c'), 'phone' => f.get('Phone__c'), 'email' => f.get('Email__c'),
                'years' => text(f.get('Years_Known__c')), 'last' => f.get('Last_Contact__c'), 'status' => logAccess ? f.get('Contact_Status__c') : null,
                'log' => log.containsKey(r.Id) ? log.get(r.Id) : new List<Object>()
            });
        }
        return out;
    }

    /** Adds one entry and answers with the application it belongs to. */
    static WCF_Program__c contact(Map<String, Object> b) {
        Id rid = toId(b.get('referenceId') instanceof String ? (String) b.get('referenceId') : null, WCF_Reference__c.SObjectType);
        String method = b.get('method') instanceof String ? (String) b.get('method') : null, outcome = b.get('outcome') instanceof String ? (String) b.get('outcome') : null;
        String note = b.get('note') instanceof String ? ((String) b.get('note')).trim() : '';
        Date day;
        try { day = Date.valueOf((String) b.get('on')); } catch (Exception e) { throw stop(400, 'bad_request'); }
        if (rid == null || day == null || day > WCF_AppApi.todayEt() || day < WCF_AppApi.todayEt().addYears(-2) || note.length() > NOTE_MAX
            || !isValue(WCF_Reference_Contact__c.Method__c, method) || !isValue(WCF_Reference_Contact__c.Outcome__c, outcome)) throw stop(400, 'bad_request');
        if (outcome == CONCERN && note == '') throw stop(400, 'note_needed');
        List<WCF_Reference__c> rs = [SELECT WCF_Program__c FROM WCF_Reference__c WHERE Id = :rid WITH USER_MODE];
        if (rs.isEmpty()) throw stop(404, 'not_found');
        WCF_Program__c p = application(rs[0].WCF_Program__c); // refuses one's own application
        if (!canLog()) throw stop(403, 'forbidden');
        Database.insert(new WCF_Reference_Contact__c(WCF_Reference__c = rid, Contacted_On__c = day, Method__c = method, Outcome__c = outcome, Note__c = note == '' ? null : note),
            AccessLevel.USER_MODE);
        return p;
    }
    static Boolean isValue(Schema.SObjectField f, String v) {
        for (Schema.PicklistEntry e : f.getDescribe().getPicklistValues()) if (e.isActive() && e.getValue().equals(v)) return true;
        return false;
    }

    // =========================== files ===========================

    /** The files on an application: the health ones, or all the others. */
    static List<Object> files(Id pid, Boolean health) {
        List<Object> out = new List<Object>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.ContentSize
                FROM ContentDocumentLink WHERE LinkedEntityId = :pid ORDER BY ContentDocument.CreatedDate, ContentDocumentId LIMIT 100])
            if (isHealthFile(l.ContentDocument.Title) == health)
                out.add(new Map<String, Object>{ 'id' => l.ContentDocumentId, 'title' => l.ContentDocument.Title, 'type' => l.ContentDocument.FileExtension, 'size' => l.ContentDocument.ContentSize });
        return out;
    }
    /**
     * A copy with something after the title ("Provider's Letter 2"), or a curly apostrophe, is still that letter. So is one from the website form, which
     * puts the person's name first ("... - Provider Letter", "... - VA Letter").
     */
    static final Pattern HEALTH_TITLE = Pattern.compile('.*\\b(provider(\'?s)? (letter|form)|va (letter|benefits)).*');
    @TestVisible static Boolean isHealthFile(String title) {
        String t = title == null ? '' : title.replace('\u2019', '\'').normalizeSpace().toLowerCase();
        for (String h : HEALTH_FILES) if (t.startsWith(h)) return true;
        return HEALTH_TITLE.matcher(t).matches();
    }

    // =========================== helpers ===========================

    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static String route() {
        String u = RestContext.request.requestURI;
        return u == null ? '' : u.substringBefore('?').substringAfter('/dog-review/').removeEnd('/');
    }
    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static void fail(Exception e) {
        if (e instanceof StopException) { send(((StopException) e).status, new Map<String, Object>{ 'error' => e.getMessage() }); return; }
        System.debug(LoggingLevel.ERROR, 'WCF_AppDogReview ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
        Boolean access = e instanceof QueryException || e instanceof SecurityException || e instanceof NoAccessException;
        send(access ? 403 : 500, new Map<String, Object>{ 'error' => access ? 'forbidden' : 'server_error' });
    }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
