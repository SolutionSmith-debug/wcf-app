/**
 * WCF_AppTraining: handler training for STAFF in the WCF web app, always as the signed-in staff user
 * ("with sharing" + USER_MODE). Seeing or marking anything needs the WCF_Training_Staff permission set.
 *
 *   GET  /services/apexrest/wcftrain/v1/overview              written answers waiting to be marked, and every handler's modules
 *   GET  /services/apexrest/wcftrain/v1/try?id=<Quiz try Id>   one try, with the written answers and the marking guide
 *   POST /services/apexrest/wcftrain/v1/mark  {"id":"<Quiz try Id>","points":[2,1]}   points for written answers 1 and 2
 *   POST /services/apexrest/wcftrain/v1/open  {"contactId":"<Contact Id>","n":5}       open a module early for one handler
 *
 * Marking only fills the try's Written Points; WCF_QuizAttemptTrigger works out the total and the result, the same
 * as when a trainer marks it in Salesforce itself. Contract mirrored in the app's worker/training-staff.ts.
 *
 * A trainer who is a WCF dog handler too never gets their own tries or modules here (WCF_AppSafety.isOwn): someone else
 * marks their answers and opens a module early for them. Everything waiting leaves them out the same way (WCF_AppTodo.quizzes).
 */
@RestResource(urlMapping='/wcftrain/v1/*')
global with sharing class WCF_AppTraining {
    static final String TRY_FIELDS = 'SELECT Id, Name, Contact__c, Contact__r.Name, Module__c, Module__r.Number__c, Module__r.Title__c, '
        + 'Submitted_At__c, Status__c, Points__c, Points_Possible__c, Points_Needed__c, Auto_Points__c, Answers__c, '
        + 'Written_1_Question__c, Written_1_Answer__c, Written_1_Points__c, Written_1_Max__c, '
        + 'Written_2_Question__c, Written_2_Answer__c, Written_2_Points__c, Written_2_Max__c FROM WCF_Quiz_Attempt__c ';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r == 'overview') { send(200, overview()); return; }
            if (r == 'try') {
                Id tid = toId(req.params.get('id'), WCF_Quiz_Attempt__c.SObjectType);
                if (tid == null) { send(400, err('bad_id')); return; }
                Map<String, Object> t = tryDetail(tid);
                if (t == null) { send(404, err('not_found')); return; }
                send(200, t);
                return;
            }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTraining GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'mark' && r != 'open') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (r == 'mark') mark(body);
            else openEarly(body);
        } catch (System.DmlException e) {
            send(e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY ? 403 : 400, err(e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY ? 'forbidden' : 'rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTraining POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== reading ===========================
    static Map<String, Object> overview() {
        List<Object> toMark = new List<Object>();
        String toMarkStatus = WCF_Training.TO_MARK, course = WCF_Training.COURSE;
        for (WCF_Quiz_Attempt__c t : Database.query(TRY_FIELDS + 'WHERE Status__c = :toMarkStatus AND (Module__r.Course__c = :course OR Module__r.Course__c = null) '
                + 'ORDER BY Submitted_At__c ASC LIMIT 200', AccessLevel.USER_MODE)) if (!WCF_AppSafety.isOwn(t.Contact__c)) toMark.add(tryRow(t));

        // Everyone the lessons are open to (matched with a dog, then approved with no dog yet) and where they stand in each module.
        Map<Id, Placement__c> byPerson = new Map<Id, Placement__c>();
        for (Placement__c pl : [SELECT Id, Recipient__c, Recipient__r.Name, Dog__r.Name, Placement_Status__c FROM Placement__c
                WHERE Recipient__c != null AND Placement_Status__c IN :WCF_Training.MATCHED WITH USER_MODE
                ORDER BY Recipient__r.LastName ASC, Placement_Date__c DESC NULLS LAST LIMIT 500])
            if (!byPerson.containsKey(pl.Recipient__c)) byPerson.put(pl.Recipient__c, pl);
        List<Id> people = new List<Id>(byPerson.keySet());
        Map<Id, String> names = new Map<Id, String>();
        for (Placement__c pl : byPerson.values()) names.put(pl.Recipient__c, pl.Recipient__r.Name);
        for (Contact c : [SELECT Id, Name FROM Contact WHERE Id IN :WCF_Training.approvedWithoutDog() WITH USER_MODE ORDER BY LastName ASC LIMIT 500])
            if (!names.containsKey(c.Id)) { people.add(c.Id); names.put(c.Id, c.Name); }
        List<WCF_Training_Module__c> ms = [SELECT Id, Number__c, Title__c, Pass_Mark__c, Unlock_After__c, Ack_Text__c, Ack_Version__c
            FROM WCF_Training_Module__c WHERE Active__c = true AND (Course__c = :WCF_Training.COURSE OR Course__c = null)
            WITH USER_MODE ORDER BY Number__c ASC LIMIT 20];
        List<WCF_Module_Progress__c> ps = [SELECT Id, Contact__c, Module__c, Opened_By_Trainer__c, Passed_On__c, Ack_At__c, Ack_Version__c
            FROM WCF_Module_Progress__c WHERE Contact__c IN :people WITH USER_MODE LIMIT 5000];
        List<WCF_Quiz_Attempt__c> ts = [SELECT Id, Contact__c, Module__c, Submitted_At__c, Status__c FROM WCF_Quiz_Attempt__c
            WHERE Contact__c IN :people WITH USER_MODE ORDER BY Submitted_At__c DESC LIMIT 5000];

        List<Object> handlers = new List<Object>();
        for (Id cid : people) {
            if (WCF_AppSafety.isOwn(cid)) continue;   // their own modules are someone else's to open
            Placement__c pl = byPerson.get(cid);
            WCF_Training.Person p = new WCF_Training.Person(cid, ms, ps, ts);
            List<Object> mods = new List<Object>();
            Integer done = 0;
            for (WCF_Training_Module__c m : p.modules) {
                String st = p.state(m);
                if (st == 'done') done++;
                WCF_Module_Progress__c pr = p.progress.get(m.Id);
                mods.add(new Map<String, Object>{
                    'number' => m.Number__c.intValue(), 'state' => st, 'tries' => p.tries.get(m.Id).size(),
                    'openedEarly' => pr != null && pr.Opened_By_Trainer__c, 'lockedBy' => p.lockedBy(m),
                    'ackNeeded' => p.ackNeeded(m), 'ackSigned' => p.ackSigned(m)
                });
            }
            handlers.add(new Map<String, Object>{
                'personId' => cid, 'personName' => names.get(cid), 'dogName' => pl == null || pl.Dog__r == null ? null : pl.Dog__r.Name,
                'placement' => pl == null ? 'Approved' : pl.Placement_Status__c, 'done' => done, 'modules' => mods
            });
        }
        List<Object> titles = new List<Object>();
        for (WCF_Training_Module__c m : ms) titles.add(new Map<String, Object>{ 'number' => m.Number__c.intValue(), 'title' => m.Title__c });
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'toMark' => toMark, 'modules' => titles, 'handlers' => handlers };
    }

    static Map<String, Object> tryRow(WCF_Quiz_Attempt__c t) {
        return new Map<String, Object>{
            'id' => t.Id, 'ref' => t.Name, 'personId' => t.Contact__c, 'personName' => t.Contact__r == null ? null : t.Contact__r.Name,
            'module' => t.Module__r == null ? null : t.Module__r.Number__c.intValue(),
            'moduleTitle' => t.Module__r == null ? null : t.Module__r.Title__c,
            'submittedAt' => WCF_AppApi.iso(t.Submitted_At__c), 'status' => t.Status__c,
            'written' => (t.Written_1_Question__c == null ? 0 : 1) + (t.Written_2_Question__c == null ? 0 : 1)
        };
    }

    static Map<String, Object> tryDetail(Id tid) {
        List<WCF_Quiz_Attempt__c> rows = Database.query(TRY_FIELDS + 'WHERE Id = :tid LIMIT 1', AccessLevel.USER_MODE);
        if (rows.isEmpty() || WCF_AppSafety.isOwn(rows[0].Contact__c)) return null;   // never their own try, with its marking guide
        WCF_Quiz_Attempt__c t = rows[0];
        Map<Integer, WCF_Quiz_Question__c> qs = new Map<Integer, WCF_Quiz_Question__c>();
        Id mid = t.Module__c;
        for (WCF_Quiz_Question__c q : [SELECT Number__c, Section__c, Stem__c, Points__c, Rubric__c FROM WCF_Quiz_Question__c
                WHERE Module__c = :mid AND Type__c = :WCF_Training.WRITTEN WITH USER_MODE LIMIT 20]) qs.put(q.Number__c.intValue(), q);
        List<Object> written = new List<Object>();
        addWritten(written, 1, t.Written_1_Question__c, t.Written_1_Answer__c, t.Written_1_Points__c, t.Written_1_Max__c, qs);
        addWritten(written, 2, t.Written_2_Question__c, t.Written_2_Answer__c, t.Written_2_Points__c, t.Written_2_Max__c, qs);
        Map<String, Object> out = tryRow(t);
        out.put('points', t.Points__c == null ? 0 : t.Points__c.intValue());
        out.put('possible', t.Points_Possible__c == null ? 0 : t.Points_Possible__c.intValue());
        out.put('needed', t.Points_Needed__c == null ? 0 : t.Points_Needed__c.intValue());
        out.put('autoPoints', t.Auto_Points__c == null ? 0 : t.Auto_Points__c.intValue());
        out.put('writtenAnswers', written);
        out.put('canMark', Schema.sObjectType.WCF_Quiz_Attempt__c.fields.Written_1_Points__c.isUpdateable() && canEdit(tid));
        return out;
    }

    static void addWritten(List<Object> out, Integer slot, Decimal n, String answer, Decimal got, Decimal max, Map<Integer, WCF_Quiz_Question__c> qs) {
        if (n == null) return;
        WCF_Quiz_Question__c q = qs.get(n.intValue());
        out.add(new Map<String, Object>{
            'slot' => slot, 'n' => n.intValue(), 'section' => q == null ? null : q.Section__c, 'stem' => q == null ? null : q.Stem__c,
            'guide' => q == null ? null : q.Rubric__c, 'answer' => answer,
            'points' => got == null ? null : got.intValue(), 'max' => max == null ? 0 : max.intValue()
        });
    }

    // =========================== writing ===========================
    static void mark(Map<String, Object> body) {
        Id tid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, WCF_Quiz_Attempt__c.SObjectType);
        if (tid == null || !(body.get('points') instanceof List<Object>)) { send(400, err('bad_request')); return; }
        List<Object> pts = (List<Object>) body.get('points');
        List<WCF_Quiz_Attempt__c> rows = Database.query(TRY_FIELDS + 'WHERE Id = :tid LIMIT 1', AccessLevel.USER_MODE);
        if (rows.isEmpty() || WCF_AppSafety.isOwn(rows[0].Contact__c)) { send(404, err('not_found')); return; }   // nobody gives their own answers points
        WCF_Quiz_Attempt__c t = rows[0];
        Integer slots = (t.Written_1_Question__c == null ? 0 : 1) + (t.Written_2_Question__c == null ? 0 : 1);
        if (slots == 0 || pts.size() != slots) { send(400, err('bad_request')); return; }
        List<Decimal> maxes = new List<Decimal>{ t.Written_1_Max__c, t.Written_2_Max__c };
        List<Integer> given = new List<Integer>();
        for (Integer i = 0; i < slots; i++) {
            Object v = pts[i];
            if (!(v instanceof Integer) || (Integer) v < 0 || maxes[i] == null || (Integer) v > maxes[i]) { send(400, err('bad_points')); return; }
            given.add((Integer) v);
        }
        if (!canEdit(tid)) { send(403, err('forbidden')); return; }
        WCF_Quiz_Attempt__c up = new WCF_Quiz_Attempt__c(Id = tid, Written_1_Points__c = given[0]);
        if (slots == 2) up.Written_2_Points__c = given[1];
        Database.update(up, AccessLevel.USER_MODE);
        send(200, tryDetail(tid));
    }

    static void openEarly(Map<String, Object> body) {
        Id cid = toId(body.get('contactId') instanceof String ? (String) body.get('contactId') : null, Contact.SObjectType);
        Integer n = body.get('n') instanceof Integer ? (Integer) body.get('n') : null;
        if (cid == null || n == null || n < 1 || n > 19) { send(400, err('bad_request')); return; }
        List<Placement__c> pls = [SELECT Id FROM Placement__c WHERE Recipient__c = :cid AND Placement_Status__c IN :WCF_Training.MATCHED WITH USER_MODE LIMIT 1];
        Boolean here = !pls.isEmpty() || (WCF_Training.isApproved(cid) && ![SELECT Id FROM Contact WHERE Id = :cid WITH USER_MODE LIMIT 1].isEmpty());
        if (!here || WCF_AppSafety.isOwn(cid)) { send(404, err('not_found')); return; }   // nor opens a module early for themselves
        List<WCF_Training_Module__c> ms = [SELECT Id, Number__c FROM WCF_Training_Module__c WHERE Number__c = :n AND Active__c = true
            AND (Course__c = :WCF_Training.COURSE OR Course__c = null) WITH USER_MODE LIMIT 1];
        if (ms.isEmpty()) { send(404, err('not_found')); return; }
        String key = WCF_Training.progressKey(cid, ms[0].Id);
        List<WCF_Module_Progress__c> have = [SELECT Id, Opened_By_Trainer__c FROM WCF_Module_Progress__c WHERE Key__c = :key WITH USER_MODE LIMIT 1];
        if (have.isEmpty()) Database.insert(new WCF_Module_Progress__c(Key__c = key, Contact__c = cid, Module__c = ms[0].Id, Opened_By_Trainer__c = true), AccessLevel.USER_MODE);
        else if (!have[0].Opened_By_Trainer__c) Database.update(new WCF_Module_Progress__c(Id = have[0].Id, Opened_By_Trainer__c = true), AccessLevel.USER_MODE);
        send(200, new Map<String, Object>{ 'ok' => true });
    }

    // =========================== helpers ===========================
    static Boolean canEdit(Id rid) {
        List<UserRecordAccess> acc = [SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = :UserInfo.getUserId() AND RecordId = :rid];
        return !acc.isEmpty() && acc[0].HasEditAccess;
    }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcftrain/v1/').removeEnd('/').toLowerCase();
    }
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
