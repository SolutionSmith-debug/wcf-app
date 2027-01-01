/**
 * WCF_AppMerge: one person, one record. The web app's door to WCF_PersonMerge, called AS THE SIGNED-IN STAFF USER: both
 * people have to be records this user can already see, and never their own.
 *
 *   GET  /services/apexrest/wcfmerge/v1/person?id=<Contact Id>          records that may be the same person, and merges this one was in
 *   GET  /services/apexrest/wcfmerge/v1/pair?keep=<Id>&gone=<Id>        two records side by side, and whether they may be merged
 *   GET  /services/apexrest/wcfmerge/v1/one?id=<WCF_Merge__c Id>        one request: where it stands, and what it did
 *   POST /services/apexrest/wcfmerge/v1/ask   {"keep","gone","picks":{"email":"gone"},"reason","seen"}   sends the approval request
 *   POST /services/apexrest/wcfmerge/v1/run   {"id"}                    carries out an approved merge
 *   POST /services/apexrest/wcfmerge/v1/undo  {"id","reason"}           brings the other person back
 *
 * Never scores or answers, and never how many safety follow-ups a person has. Access: the WCF_App_User permission set;
 * who may approve, merge and undo is decided per request in WCF_PersonMerge. Contract mirrored in the app's worker/merge.ts.
 */
@RestResource(urlMapping='/wcfmerge/v1/*')
global with sharing class WCF_AppMerge {
    static final Integer MAX_MATCHES = 10;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Map<String, String> q = req.params;
            if (r == 'person') { only(q, 1); send(200, person(contactId(q.get('id')))); return; }
            if (r == 'pair') { only(q, 2); send(200, pair(contactId(q.get('keep')), contactId(q.get('gone')))); return; }
            if (r == 'one') { only(q, 1); send(200, one(mergeId(q.get('id')))); return; }
            send(404, err('not_found'));
        } catch (Exception e) { failed(e, 'GET'); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req.requestURI);
            if (r != 'ask' && r != 'run' && r != 'undo') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'ask') {
                Id keep = contactId(body.get('keep')), gone = contactId(body.get('gone'));
                visible(new Set<Id>{ keep, gone });
                send(200, one(WCF_PersonMerge.ask(keep, gone, WCF_PersonMerge.cleanPicks(body.get('picks')), reason(body.get('reason'), 2000), text(body.get('seen'), 64))));
                return;
            }
            Id mid = mergeId(body.get('id'));
            WCF_Merge__c m = seen(mid);
            if (r == 'run') WCF_PersonMerge.run(mid);
            else WCF_PersonMerge.undo(mid, reason(body.get('reason'), 500));
            send(200, one(mid));
        } catch (Exception e) {
            Database.rollback(sp);   // all of it or none of it
            failed(e, 'POST');
        }
    }

    // ── reading ─────────────────────────────────────────────────────────────

    static Map<String, Object> person(Id cid) {
        Contact me = visible(new Set<Id>{ cid }).get(cid);
        Map<String, Object> found = WCF_PersonMerge.matches(cid);
        Map<Id, List<String>> why = new Map<Id, List<String>>();
        Map<Id, Contact> full = new Map<Id, Contact>();
        for (Object o : (List<Object>) found.get('rows')) {
            Map<String, Object> m = (Map<String, Object>) o;
            Contact c = (Contact) m.get('record');
            why.put(c.Id, (List<String>) m.get('why'));
            full.put(c.Id, c);
        }
        List<Contact> others = new List<Contact>();
        Set<Id> ids = why.keySet();
        // Where they came from and their program status are not everyone's to read (staff on a track): see fact() below.
        for (Contact c : Database.query('SELECT Id, Name, CreatedDate, Email, MobilePhone, HomePhone, Phone, MailingCity, MailingState FROM Contact WHERE Id IN :ids ORDER BY CreatedDate',
                AccessLevel.USER_MODE)) if (!WCF_AppSafety.isOwn(c.Id)) others.add(c);
        // The strongest matches first.
        List<Object> rows = new List<Object>();
        for (Integer n = 5; n > 0; n--) for (Contact c : others) {
            if (why.get(c.Id).size() != n || rows.size() >= MAX_MATCHES) continue;
            rows.add(new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'added' => day(c.CreatedDate), 'source' => WCF_PersonMerge.fact(full.get(c.Id), 'LeadSource'), 'imported' => WCF_PersonMerge.imported(full.get(c.Id)), 'why' => why.get(c.Id),
                'email' => c.Email, 'phone' => c.MobilePhone != null ? c.MobilePhone : c.HomePhone != null ? c.HomePhone : c.Phone,
                'city' => c.MailingCity == null ? null : c.MailingCity + (c.MailingState == null ? '' : ', ' + c.MailingState), 'status' => WCF_PersonMerge.fact(full.get(c.Id), 'Interest_Status__c')
            });
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'person' => new Map<String, Object>{ 'id' => me.Id, 'name' => me.Name }, 'matches' => rows, 'more' => Math.max(0, others.size() - rows.size()),
            'lookalikes' => found.get('lookalikes'), 'merges' => mergesOf(cid)
        };
    }

    static List<Object> mergesOf(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Merge__c m : WCF_PersonMerge.about(cid)) {
            String state = WCF_PersonMerge.stateOf(m);
            if (state == 'declined' || state == 'withdrawn' || state == 'expired') continue;
            Boolean kept = m.Keep_Id__c == cid;
            out.add(new Map<String, Object>{
                'id' => m.Id, 'ref' => m.Name, 'state' => state, 'kept' => kept, 'otherName' => kept ? m.Gone_Name__c : m.Keep_Name__c,
                'on' => WCF_AppApi.iso(state == 'merged' ? m.Merged_On__c : state == 'undone' ? m.Undone_On__c : m.CreatedDate)
            });
        }
        return out;
    }

    static Map<String, Object> pair(Id keep, Id gone) {
        if (keep == gone) throw stop(400, 'same_record');
        visible(new Set<Id>{ keep, gone });
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'state' => 'new', 'compare' => WCF_PersonMerge.compare(keep, gone, null, null) };
        out.putAll(rule(UserInfo.getUserId()));
        return out;
    }

    /** Who decides merges this person asks for, from the Decision Authority table. Not open until leadership turns the row on. */
    static Map<String, Object> rule(Id asker) {
        String label = WCF_Approvals.TYPES.get('merge');
        List<WCF_Decision_Authority__c> a = [SELECT Approver__c, Approver__r.Name, Alternate__c, Alternate__r.Name, Any_Admin__c, Second_Review__c, Second_Approver__c FROM WCF_Decision_Authority__c
            WHERE Active__c = true AND Request_Type__c = :label WITH USER_MODE LIMIT 1];
        Boolean mine = !a.isEmpty() && a[0].Approver__c == asker, me = asker == UserInfo.getUserId();
        return new Map<String, Object>{
            'open' => !a.isEmpty(),
            'anyAdmin' => !a.isEmpty() && a[0].Any_Admin__c == true,
            // The one asking is looking at it and may approve it alone: an admin.
            'own' => me && !a.isEmpty() && WCF_Approvals.decides(a[0], asker, asker),
            'blocked' => a.isEmpty() ? 'type_not_open' : WCF_Approvals.blocked(a[0], new WCF_Approval_Request__c(Requested_By__c = asker)),
            'decider' => a.isEmpty() ? null : mine ? (a[0].Alternate__r == null ? null : a[0].Alternate__r.Name) : (a[0].Approver__r == null ? null : a[0].Approver__r.Name)
        };
    }

    static Map<String, Object> one(Id mid) {
        WCF_Merge__c m = seen(mid);
        String state = WCF_PersonMerge.stateOf(m);
        Map<String, Object> out = new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'id' => m.Id, 'ref' => m.Name, 'state' => state, 'keepName' => m.Keep_Name__c, 'goneName' => m.Gone_Name__c,
            'keepId' => m.Keep_Id__c, 'goneId' => state == 'merged' ? null : m.Gone_Id__c, 'askedBy' => m.CreatedBy.Name, 'askedOn' => WCF_AppApi.iso(m.CreatedDate),
            'canMerge' => WCF_PersonMerge.canMerge(m), 'canUndo' => WCF_PersonMerge.canUndo(m)
        };
        out.putAll(rule(m.Request__r == null ? null : m.Request__r.Requested_By__c));
        // The words of the request, for the people it was shared with: the one who asked and the ones who decide.
        for (WCF_Approval_Request__c r : [SELECT Id, Name, Reason__c, Decision_Note__c, Decided_By__r.Name, Decided_On__c, Expires_On__c FROM WCF_Approval_Request__c WHERE Id = :m.Request__c WITH USER_MODE])
            out.put('request', new Map<String, Object>{ 'id' => r.Id, 'ref' => r.Name, 'reason' => r.Reason__c, 'note' => r.Decision_Note__c, 'decidedBy' => r.Decided_By__r == null ? null : r.Decided_By__r.Name,
                'decidedOn' => WCF_AppApi.iso(r.Decided_On__c), 'expiresOn' => r.Expires_On__c });
        if (state == 'merged' || state == 'undone') {
            List<Contact> was = WCF_PersonMerge.copied(m);
            Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(m.Result__c);
            out.put('rows', WCF_PersonMerge.compared(was[0], was[1], WCF_PersonMerge.picksOf(m)));
            out.put('moved', result.get('moved'));
            out.put('notesFull', !((List<Object>) result.get('full')).isEmpty());
            out.put('mergedOn', WCF_AppApi.iso(m.Merged_On__c));
            out.put('mergedBy', m.Merged_By__r == null ? null : m.Merged_By__r.Name);
            if (state == 'undone') {
                Map<String, Object> u = (Map<String, Object>) result.get('undo');
                out.put('undo', new Map<String, Object>{ 'on' => WCF_AppApi.iso(m.Undone_On__c), 'by' => m.Undone_By__r == null ? null : m.Undone_By__r.Name, 'reason' => m.Undo_Reason__c, 'moved' => u.get('moved'),
                    'remade' => u.get('remade'), 'left' => leftover((Map<String, Object>) u.get('left')), 'kept' => labels((List<Object>) u.get('kept')), 'notFilled' => labels((List<Object>) u.get('notFilled')) });
            }
        } else if (state == 'waiting' || state == 'approved' || state == 'board') {
            Map<String, Object> c = WCF_PersonMerge.compare(m.Keep_Id__c, m.Gone_Id__c, WCF_PersonMerge.picksOf(m), m.Id);
            out.put('compare', c);
            out.put('changed', c.get('seen') != m.Seen__c);
        }
        return out;
    }

    /** Records that couldn't be put back, by what people call that kind of record. */
    static List<Object> leftover(Map<String, Object> left) {
        List<Object> out = new List<Object>();
        for (String k : left.keySet()) {
            Schema.SObjectType t = Schema.getGlobalDescribe().get(k.substringBefore('.').toLowerCase());
            out.add(new Map<String, Object>{ 'what' => t == null ? k.substringBefore('.') : t.getDescribe().getLabelPlural(), 'count' => left.get(k) });
        }
        return out;
    }
    static List<String> labels(List<Object> fields) {
        List<String> out = new List<String>();
        for (Object f : fields) out.add(WCF_PersonMerge.label((String) f));
        return out;
    }

    // ── who may look ────────────────────────────────────────────────────────

    /** The merge, for someone who can see the people in it. */
    static WCF_Merge__c seen(Id mid) {
        WCF_Merge__c m = WCF_PersonMerge.load(mid, false);
        if (m == null) throw stop(404, 'not_found');
        visible(m.Status__c == WCF_PersonMerge.MERGED ? new Set<Id>{ (Id) m.Keep_Id__c } : new Set<Id>{ (Id) m.Keep_Id__c, (Id) m.Gone_Id__c });
        return m;
    }

    static Map<Id, Contact> visible(Set<Id> ids) {
        for (Id i : ids) if (WCF_AppSafety.isOwn(i)) throw stop(403, 'own_record');
        Map<Id, Contact> found = new Map<Id, Contact>((List<Contact>) Database.query('SELECT Id, Name FROM Contact WHERE Id IN :ids', AccessLevel.USER_MODE));
        if (found.size() < ids.size()) throw stop(404, 'not_found');
        return found;
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    class HttpException extends Exception { Integer status; }
    static HttpException stop(Integer status, String code) { HttpException e = new HttpException(); e.setMessage(code); e.status = status; return e; }

    static void failed(Exception e, String verb) {
        if (e instanceof HttpException) { send(((HttpException) e).status, err(e.getMessage())); return; }
        if (e instanceof WCF_PersonMerge.RefusedException) {
            String c = e.getMessage();
            send(c == 'not_found' ? 404 : c == 'own_record' || c == 'not_yours' ? 403 : 400, err(c));
            return;
        }
        if (e instanceof System.NoAccessException) { send(403, err('forbidden')); return; }
        if (e instanceof System.QueryException) {
            // Someone else has one of the two people open for saving.
            send(e.getMessage().contains('UNABLE_TO_LOCK_ROW') || e.getMessage().contains('Record Currently Unavailable') ? 400 : 403,
                err(e.getMessage().contains('Unavailable') || e.getMessage().contains('UNABLE_TO_LOCK_ROW') ? 'busy' : 'forbidden'));
            return;
        }
        if (e instanceof System.DmlException) {
            String m = ((System.DmlException) e).getDmlMessage(0);
            System.debug(LoggingLevel.ERROR, 'WCF_AppMerge ' + verb + ': ' + e.getMessage());
            send(400, err(m != null && Pattern.matches('[a-z_]{2,40}', m) ? m : 'rejected'));
            return;
        }
        System.debug(LoggingLevel.ERROR, 'WCF_AppMerge ' + verb + ' ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
        send(500, err('server_error'));
    }

    static void only(Map<String, String> q, Integer n) { if (q.size() != n) throw stop(400, 'bad_request'); }
    static Id contactId(Object o) { return anId(o, Contact.SObjectType); }
    static Id mergeId(Object o) { return anId(o, WCF_Merge__c.SObjectType); }
    static Id anId(Object o, Schema.SObjectType t) {
        String s = o instanceof String ? (String) o : '';
        if (Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) {
            try { Id i = Id.valueOf(s); if (i.getSObjectType() == t) return i; } catch (Exception e) { throw stop(400, 'bad_id'); }
        }
        throw stop(400, 'bad_id');
    }
    static String text(Object o, Integer max) {
        String s = o instanceof String ? ((String) o).trim() : '';
        if (s == '' || s.length() > max) throw stop(400, 'bad_request');
        return s;
    }
    static String reason(Object o, Integer max) {
        String s = o instanceof String ? ((String) o).replaceAll('[\\x00-\\x1F\\x7F]', ' ').normalizeSpace() : '';
        if (s.length() < 10 || s.length() > max) throw stop(400, 'reason_required');
        return s;
    }
    static String day(Datetime t) { return t.format('yyyy-MM-dd', 'America/New_York'); }
    static String route(String uri) { return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmerge/v1/').removeEnd('/').toLowerCase(); }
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
