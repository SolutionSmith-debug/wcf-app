/**
 * WCF_MemberTraining: handler training for the member side of the WCF web app (members have no Salesforce login).
 *
 *   GET  /services/apexrest/wcftraining/v1/training?contact=<Contact Id>             every module and where this person stands
 *   GET  /services/apexrest/wcftraining/v1/module?contact=<Contact Id>&n=<0-19>      one module: lesson, files, the quiz (questions only,
 *                                                                                     never the answers), this person's tries
 *   GET  /services/apexrest/wcftraining/v1/file?contact=<Contact Id>&n=<0-19>&f=<0-9> one of the module's files, as the file itself
 *   POST /services/apexrest/wcftraining/v1/quiz  {"contact":"<Id>","n":0,"answers":{"1":"C","24":"written text"}}
 *   POST /services/apexrest/wcftraining/v1/ack   {"contact":"<Id>","n":0,"name":"Full Name","version":"2026-12-21"}
 *
 * Called by the same single Salesforce user as WCF_MemberApi ("WCF App Member Service", permission set
 * WCF_Member_Service, which grants these two classes and no object). So it runs "without sharing" on purpose and
 * these answers are everything that user can reach.
 *
 * The app sends the Contact Id of the signed-in member's own session and checks it again on every answer. Only someone
 * matched with a dog, or whose application WCF approved (WCF_Training.mayTrain), gets anything. Members see their own
 * tries with points and the topics to review; right answers and explanations only once they have passed (Seth, Dec 21 2026). Never the rubric, a trainer's
 * name, other people, or anything about the placement or the application beyond "this is open to you".
 * Contract mirrored in the app's worker/training.ts.
 */
@RestResource(urlMapping='/wcftraining/v1/*')
global without sharing class WCF_MemberTraining {
    /** Seth, Dec 21 2026 (card): "Score now, answers after passing". */
    @TestVisible static final Boolean SHOW_POINTS = true;
    @TestVisible static final Boolean ANSWERS_AFTER_PASS = true;
    static final Integer MAX_FILES = 10;
    /** The file on Module 0 whose name starts like this is offered on the Training page itself. */
    @TestVisible static final String PACKET_TITLE = 'Full training packet';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Id cid = contactId(req.params.get('contact'));
            if (cid == null) { send(400, err('bad_id')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            if (r == 'training') {
                if (req.params.size() != 1) { send(400, err('bad_request')); return; }
                send(200, overview(cid));
                return;
            }
            if (r == 'module') {
                Integer n = small(req.params.get('n'), 19);
                if (n == null || req.params.size() != 2) { send(400, err('bad_request')); return; }
                Map<String, Object> m = moduleView(cid, n);
                if (m == null) { send(404, err('not_found')); return; }
                send(200, m);
                return;
            }
            if (r == 'file') {
                Integer n = small(req.params.get('n'), 19), f = small(req.params.get('f'), MAX_FILES - 1);
                if (n == null || f == null || req.params.size() != 3) { send(400, err('bad_request')); return; }
                sendFile(cid, n, f);
                return;
            }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberTraining GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'quiz' && r != 'ack') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            Integer n = body.get('n') instanceof Integer ? (Integer) body.get('n') : null;
            if (cid == null || n == null || n < 0 || n > 19) { send(400, err('bad_request')); return; }
            if (!WCF_Training.mayTrain(cid)) { send(404, err('not_found')); return; }
            WCF_Training.Person p = WCF_Training.load(cid);
            WCF_Training_Module__c m = p.byNumber.get(n);
            if (m == null) { send(404, err('not_found')); return; }
            if (r == 'quiz') submit(cid, m, body.get('answers'));
            else sign(cid, m, body.get('name'), body.get('version'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberTraining POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== reading ===========================
    static Map<String, Object> overview(Id cid) {
        Boolean handler = WCF_Training.mayTrain(cid);
        List<Object> mods = new List<Object>();
        if (handler) {
            WCF_Training.Person p = WCF_Training.load(cid);
            Map<Id, List<Integer>> counts = counts();
            for (WCF_Training_Module__c m : p.modules) mods.add(card(p, m, counts.get(m.Id)));
        }
        return new Map<String, Object>{ 'contactId' => cid, 'handler' => handler, 'modules' => mods, 'packet' => handler ? packet() : null };
    }

    /** Where the whole training in one PDF sits among Module 0's files. Module 0 is open to everyone here. */
    static Map<String, Object> packet() {
        for (WCF_Training_Module__c m : WCF_Training.modules()) {
            if (m.Number__c != 0) continue;
            List<ContentVersion> rows = fileRows(m.Id);
            for (Integer i = 0; i < rows.size(); i++) {
                if (rows[i].FileType == 'PDF' && rows[i].Title.startsWithIgnoreCase(PACKET_TITLE))
                    return new Map<String, Object>{ 'f' => i, 'name' => rows[i].Title, 'bytes' => rows[i].ContentSize };
            }
        }
        return null;
    }

    /** Questions and points per module, for "25 questions". */
    static Map<Id, List<Integer>> counts() {
        Map<Id, List<Integer>> out = new Map<Id, List<Integer>>();
        for (AggregateResult a : [SELECT Module__c m, COUNT(Id) n, SUM(Points__c) pts FROM WCF_Quiz_Question__c
                WHERE Active__c = true GROUP BY Module__c]) {
            Decimal pts = (Decimal) a.get('pts');
            out.put((Id) a.get('m'), new List<Integer>{ (Integer) a.get('n'), pts == null ? 0 : pts.intValue() });
        }
        return out;
    }

    static Map<String, Object> card(WCF_Training.Person p, WCF_Training_Module__c m, List<Integer> count) {
        WCF_Quiz_Attempt__c last = p.latest(m);
        return new Map<String, Object>{
            'number' => m.Number__c.intValue(), 'title' => m.Title__c, 'summary' => m.Summary__c,
            'state' => p.state(m), 'lockedBy' => p.lockedBy(m),
            'passed' => p.passed(m), 'ackNeeded' => p.ackNeeded(m), 'ackSigned' => p.ackSigned(m),
            'passMark' => m.Pass_Mark__c == null ? 100 : m.Pass_Mark__c.intValue(),
            'minutes' => m.Minutes__c == null ? null : m.Minutes__c.intValue(),
            'questions' => count == null ? 0 : count[0], 'points' => count == null ? 0 : count[1],
            'lastTry' => last == null ? null : tryView(last, null),
            'retakeAt' => WCF_AppApi.iso(p.retakeAt(m))
        };
    }

    static Map<String, Object> moduleView(Id cid, Integer n) {
        if (!WCF_Training.mayTrain(cid)) return null;
        WCF_Training.Person p = WCF_Training.load(cid);
        WCF_Training_Module__c m = p.byNumber.get(n);
        if (m == null) return null;
        List<WCF_Quiz_Question__c> qs = WCF_Training.questions(m.Id);
        Integer pts = 0;
        for (WCF_Quiz_Question__c q : qs) pts += WCF_Training.points(q);
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'module' => card(p, m, new List<Integer>{ qs.size(), pts }) };
        Boolean open = p.open(m) || p.done(m);
        List<Object> tries = new List<Object>();
        for (WCF_Quiz_Attempt__c t : p.tries.get(m.Id)) {
            if (tries.size() == 5) break;
            tries.add(tryView(t, qs));
        }
        out.put('tries', tries);
        // Only asked for here: the text is long, and nothing else needs it.
        out.put('lesson', open ? [SELECT Lesson__c FROM WCF_Training_Module__c WHERE Id = :m.Id].Lesson__c : null);
        out.put('files', open ? files(m.Id) : new List<Object>());
        out.put('ackText', open && p.ackNeeded(m) ? m.Ack_Text__c : null);
        out.put('ackVersion', open && p.ackNeeded(m) ? m.Ack_Version__c : null);
        WCF_Module_Progress__c pr = p.progress.get(m.Id);
        out.put('ackSignedOn', p.ackSigned(m) ? signedDay(pr.Ack_At__c) : null);
        Boolean canTry = p.canTry(m) && !qs.isEmpty();
        out.put('canTry', canTry);
        out.put('quiz', canTry ? quiz(qs) : null);
        WCF_Quiz_Attempt__c won = p.passedTry(m);
        out.put('review', ANSWERS_AFTER_PASS && won != null ? review(won, qs) : null);
        return out;
    }

    /** One try as the member sees it. Points per Seth's choice; no trainer, no rubric. */
    static Map<String, Object> tryView(WCF_Quiz_Attempt__c t, List<WCF_Quiz_Question__c> qs) {
        String st = t.Status__c == WCF_Training.PASSED ? 'passed' : t.Status__c == WCF_Training.TO_MARK ? 'to-mark' : 'not-passed';
        Integer written = (t.Written_1_Question__c == null ? 0 : 1) + (t.Written_2_Question__c == null ? 0 : 1);
        Boolean marked = (t.Written_1_Question__c == null || t.Written_1_Points__c != null) && (t.Written_2_Question__c == null || t.Written_2_Points__c != null);
        Map<String, Object> out = new Map<String, Object>{
            'at' => WCF_AppApi.iso(t.Submitted_At__c), 'status' => st, 'written' => written, 'writtenMarked' => written > 0 && marked
        };
        if (SHOW_POINTS) {
            out.put('points', t.Points__c == null ? 0 : t.Points__c.intValue());
            out.put('possible', t.Points_Possible__c == null ? 0 : t.Points_Possible__c.intValue());
            out.put('needed', t.Points_Needed__c == null ? 0 : t.Points_Needed__c.intValue());
        }
        if (qs != null && st != 'passed') out.put('toReview', WCF_Training.toReview(t, qs));
        return out;
    }

    /** The questions without their answers. */
    static Map<String, Object> quiz(List<WCF_Quiz_Question__c> qs) {
        List<Object> out = new List<Object>();
        for (WCF_Quiz_Question__c q : qs) {
            Map<String, Object> x = new Map<String, Object>{
                'n' => q.Number__c.intValue(), 'type' => typeKey(q), 'section' => q.Section__c, 'stem' => q.Stem__c,
                'points' => WCF_Training.points(q)
            };
            if (!WCF_Training.isWritten(q)) x.put('choices', choices(q));
            out.add(x);
        }
        return new Map<String, Object>{ 'questions' => out };
    }

    /** After a pass: every question with their answer, the right one and why. Written answers show the points given. */
    static List<Object> review(WCF_Quiz_Attempt__c t, List<WCF_Quiz_Question__c> qs) {
        Map<String, String> mine = WCF_Training.choiceAnswers(t);
        List<Object> out = new List<Object>();
        for (WCF_Quiz_Question__c q : qs) {
            Integer n = q.Number__c.intValue();
            Map<String, Object> x = new Map<String, Object>{
                'n' => n, 'type' => typeKey(q), 'stem' => q.Stem__c, 'points' => WCF_Training.points(q)
            };
            if (WCF_Training.isWritten(q)) {
                Boolean one = t.Written_1_Question__c == n, two = t.Written_2_Question__c == n;
                x.put('yours', one ? t.Written_1_Answer__c : two ? t.Written_2_Answer__c : null);
                Decimal got = one ? t.Written_1_Points__c : two ? t.Written_2_Points__c : null;
                x.put('got', got == null ? null : got.intValue());
            } else {
                String a = mine.get(String.valueOf(n));
                x.put('choices', choices(q));
                x.put('yours', a);
                x.put('right', q.Answer__c);
                x.put('correct', a != null && a == q.Answer__c);
                x.put('explanation', q.Explanation__c);
            }
            out.add(x);
        }
        return out;
    }

    static List<Object> choices(WCF_Quiz_Question__c q) {
        List<Object> out = new List<Object>();
        for (String l : WCF_Training.letters(q)) out.add(new Map<String, Object>{ 'key' => l, 'text' => WCF_Training.choiceText(q, l) });
        return out;
    }

    static String typeKey(WCF_Quiz_Question__c q) {
        return q.Type__c == WCF_Training.WRITTEN ? 'written' : q.Type__c == WCF_Training.TF ? 'tf' : 'mc';
    }

    // =========================== files ===========================
    /** The module's files a browser can show, by title. Their place in this list is how the app asks for one. */
    static List<ContentVersion> fileRows(Id moduleId) {
        Set<Id> docs = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :moduleId LIMIT 50]) docs.add(l.ContentDocumentId);
        List<ContentVersion> out = new List<ContentVersion>();
        if (docs.isEmpty()) return out;
        for (ContentVersion v : [SELECT Id, Title, FileType, ContentSize FROM ContentVersion
                WHERE ContentDocumentId IN :docs AND IsLatest = true ORDER BY Title ASC, Id ASC LIMIT 50]) {
            if (!WCF_Training.FILE_TYPES.containsKey(v.FileType) || v.ContentSize > WCF_Training.MAX_FILE_BYTES) continue;
            out.add(v);
            if (out.size() == MAX_FILES) break;
        }
        return out;
    }

    static List<Object> files(Id moduleId) {
        List<Object> out = new List<Object>();
        for (ContentVersion v : fileRows(moduleId))
            out.add(new Map<String, Object>{ 'name' => v.Title, 'kind' => v.FileType == 'JPEG' ? 'JPG' : v.FileType, 'bytes' => v.ContentSize });
        return out;
    }

    static void sendFile(Id cid, Integer n, Integer f) {
        if (!WCF_Training.mayTrain(cid)) { send(404, err('not_found')); return; }
        WCF_Training.Person p = WCF_Training.load(cid);
        WCF_Training_Module__c m = p.byNumber.get(n);
        if (m == null || !(p.open(m) || p.done(m))) { send(404, err('not_found')); return; }
        List<ContentVersion> rows = fileRows(m.Id);
        if (f >= rows.size()) { send(404, err('not_found')); return; }
        ContentVersion v = [SELECT Id, Title, FileType, VersionData FROM ContentVersion WHERE Id = :rows[f].Id LIMIT 1];
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', WCF_Training.FILE_TYPES.get(v.FileType));
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', String.valueOf(cid));
        res.responseBody = v.VersionData;
    }

    // =========================== writing ===========================
    static void submit(Id cid, WCF_Training_Module__c m, Object rawAnswers) {
        if (!(rawAnswers instanceof Map<String, Object>)) { send(400, err('bad_request')); return; }
        // One change at a time per person and module, so two quick sends can't both count.
        WCF_Training.lockProgress(cid, m);
        WCF_Training.Person p = WCF_Training.load(cid);
        if (!p.canTry(m)) {
            send(409, new Map<String, Object>{ 'error' => 'not_open', 'retakeAt' => WCF_AppApi.iso(p.retakeAt(m)) });
            return;
        }
        List<WCF_Quiz_Question__c> qs = WCF_Training.questions(m.Id);
        WCF_Quiz_Attempt__c t;
        try {
            t = WCF_Training.mark(cid, m, qs, (Map<String, Object>) rawAnswers);
        } catch (WCF_Training.BadAnswersException e) {
            send(400, err(e.getMessage() == 'incomplete' ? 'incomplete' : 'bad_answer'));
            return;
        }
        insert t;   // the trigger brings the progress record's Passed On up to date
        send(200, new Map<String, Object>{ 'contactId' => cid, 'try' => tryView(t, qs) });
    }

    static void sign(Id cid, WCF_Training_Module__c m, Object rawName, Object rawVersion) {
        String name = rawName instanceof String ? ((String) rawName).normalizeSpace() : '';
        if (name.length() < 2 || name.length() > 120) { send(400, err('bad_name')); return; }
        WCF_Training.Person p = WCF_Training.load(cid);
        if (!p.ackNeeded(m) || !(p.open(m) || p.done(m))) { send(409, err('not_open')); return; }
        if (!(rawVersion instanceof String) || (String) rawVersion != m.Ack_Version__c) { send(409, err('changed')); return; }
        WCF_Module_Progress__c pr = WCF_Training.lockProgress(cid, m);
        pr.Ack_Name__c = name;
        pr.Ack_At__c = System.now();
        pr.Ack_Version__c = m.Ack_Version__c;
        update pr;
        send(200, new Map<String, Object>{ 'contactId' => cid, 'signedOn' => signedDay(pr.Ack_At__c) });
    }

    // =========================== helpers ===========================
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcftraining/v1/').removeEnd('/').toLowerCase();
    }
    /** The day it was signed, as in Florida: in the evening it is already the next day in UTC. */
    @TestVisible static String signedDay(Datetime t) { return t.format('yyyy-MM-dd', 'America/New_York'); }
    static Integer small(String s, Integer max) {
        if (s == null || !Pattern.matches('\\d{1,2}', s)) return null;
        Integer n = Integer.valueOf(s);
        return n <= max ? n : null;
    }
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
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
