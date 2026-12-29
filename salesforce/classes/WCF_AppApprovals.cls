/**
 * WCF_AppApprovals: the staff Approvals queue in the WCF web app, always as the signed-in staff user
 * ("with sharing" + USER_MODE). A request is private to the person who asked; WCF_Approvals shares it with the
 * people the Decision Authority table names (or with every admin, when the row says any admin may decide), and enforces
 * every rule whichever way a record is changed.
 *
 *   GET  /services/apexrest/wcfapprovals/v1/queue                   the authority table, and every request this user can see
 *   POST /services/apexrest/wcfapprovals/v1/request  {type, title, reason, ..., saveKey}   ask for an approval (the same key again: the same request)
 *   POST /services/apexrest/wcfapprovals/v1/decide   {"id","decision":"approve|decline|board","note"}
 *   POST /services/apexrest/wcfapprovals/v1/withdraw {"id"}         the person who asked takes it back while it waits, or an approved merge that hasn't run
 *   POST /services/apexrest/wcfapprovals/v1/done     {"id","evidence"}   the approved action happened; here is the result
 *
 * Payments are not a request type: all payments are final, and nothing here releases or refunds one.
 * Contract mirrored in the app's worker/approvals.ts.
 */
@RestResource(urlMapping='/wcfapprovals/v1/*')
global with sharing class WCF_AppApprovals {
    static final String FIELDS = 'SELECT Id, Name, OwnerId, Request_Type__c, Status__c, Authority__c, Title__c, Reason__c, Before__c, After__c, Touches__c, '
        + 'Audience__c, Purpose__c, Scope__c, Delivery__c, Clinical_Data__c, Evidence__c, Recovery_Path__c, Amount__c, Requested_By__c, Requested_By__r.Name, '
        + 'Requested_On__c, First_Approved_By__c, First_Approved_By__r.Name, First_Approved_On__c, Second_Approved_By__c, Second_Approved_By__r.Name, '
        + 'Second_Approved_On__c, Decided_By__r.Name, Decided_On__c, Decision_Note__c, Expires_On__c, Done_On__c, Done_By__r.Name, Done_Evidence__c';
    /** The board item a request became is hidden from anyone who can't read board items, and asking for it would refuse them the whole page. */
    static String fields() {
        return FIELDS + (Schema.sObjectType.WCF_Approval_Request__c.fields.Board_Item__c.isAccessible() && Schema.sObjectType.WCF_Board_Item__c.isAccessible() ? ', Board_Item__c' : '')
            + ' FROM WCF_Approval_Request__c ';
    }
    static final List<String> ORDER = new List<String>{ 'message', 'claim', 'k9cost', 'export', 'merge', 'system' };

    @HttpGet
    global static void doGet() {
        try {
            if (route(RestContext.request.requestURI) == 'queue') { send(200, queue()); return; }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppApprovals GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'request' && r != 'decide' && r != 'withdraw' && r != 'done') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'request') { create(body); return; }
            Id rid = toId(body.get('id'));
            if (rid == null) { send(400, err('bad_id')); return; }
            List<WCF_Approval_Request__c> found = Database.query(fields() + 'WHERE Id = :rid LIMIT 1', AccessLevel.USER_MODE);
            if (found.isEmpty()) { send(404, err('not_found')); return; }
            WCF_Approval_Request__c row = new WCF_Approval_Request__c(Id = rid);
            if (r == 'decide') {
                String d = str(body.get('decision'));
                row.Status__c = d == 'approve' ? WCF_Approvals.APPROVED : d == 'decline' ? WCF_Approvals.DECLINED : d == 'board' ? WCF_Approvals.BOARD : null;
                if (row.Status__c == null) { send(400, err('bad_decision')); return; }
                if (d != 'approve') row.Decision_Note__c = str(body.get('note'));
            } else if (r == 'withdraw') {
                row.Status__c = WCF_Approvals.WITHDRAWN;
            } else {
                row.Status__c = WCF_Approvals.DONE;
                row.Done_Evidence__c = str(body.get('evidence'));
            }
            Database.update(row, AccessLevel.USER_MODE);
            send(200, one(rid));
        } catch (System.DmlException e) {
            dmlError(e);
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppApprovals POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== reading ===========================
    @TestVisible static Integer maxRows = 300;

    static Map<String, Object> queue() {
        Id uid = UserInfo.getUserId();
        WCF_Approvals.catchUp();
        Map<Id, WCF_Decision_Authority__c> auth = new Map<Id, WCF_Decision_Authority__c>();
        Map<String, WCF_Decision_Authority__c> byType = new Map<String, WCF_Decision_Authority__c>();
        for (WCF_Decision_Authority__c a : [SELECT Id, Request_Type__c, Active__c, Approver__c, Approver__r.Name, Alternate__c, Alternate__r.Name, Any_Admin__c,
                Second_Review__c, Second_Approver__c, Second_Approver__r.Name, Max_Amount__c, Expires_After_Days__c, Status__c, Basis__c, Requirements__c
                FROM WCF_Decision_Authority__c WITH USER_MODE ORDER BY LastModifiedDate DESC LIMIT 200]) {
            auth.put(a.Id, a);
            if (a.Active__c == true && !byType.containsKey(a.Request_Type__c)) byType.put(a.Request_Type__c, a);
        }
        List<Object> types = new List<Object>();
        for (String k : ORDER) {
            WCF_Decision_Authority__c a = byType.get(WCF_Approvals.TYPES.get(k));
            Map<String, Object> t = new Map<String, Object>{ 'key' => k, 'label' => WCF_Approvals.TYPES.get(k), 'open' => a != null };
            if (a != null) {
                t.put('approver', a.Approver__r == null ? null : a.Approver__r.Name);
                t.put('alternate', a.Alternate__r == null ? null : a.Alternate__r.Name);
                t.put('anyAdmin', a.Any_Admin__c == true);
                t.put('secondReview', a.Second_Review__c);
                t.put('secondApprover', a.Second_Approver__r == null ? null : a.Second_Approver__r.Name);
                t.put('maxAmount', a.Max_Amount__c);
                t.put('days', a.Expires_After_Days__c);
                t.put('status', a.Status__c);
                t.put('basis', a.Basis__c);
                t.put('requirements', a.Requirements__c);
            }
            types.add(t);
        }
        List<Object> rows = new List<Object>();
        // What still waits comes first, the longest wait first, so a full list never drops one of those. The newest of the rest fill it up.
        Integer most = maxRows;
        List<String> waits = new List<String>{ WCF_Approvals.WAITING, WCF_Approvals.BOARD };
        List<String> open = new List<String>{ WCF_Approvals.WAITING, WCF_Approvals.APPROVED, WCF_Approvals.BOARD };
        List<WCF_Approval_Request__c> found = Database.query(fields() + 'WHERE Status__c IN :waits ORDER BY Requested_On__c ASC NULLS LAST LIMIT :most', AccessLevel.USER_MODE);
        Integer room = most - found.size();
        if (room > 0) found.addAll((List<WCF_Approval_Request__c>) Database.query(fields() + 'WHERE Status__c NOT IN :waits AND (Status__c IN :open OR LastModifiedDate = LAST_N_DAYS:60) '
            + 'ORDER BY Requested_On__c DESC NULLS LAST LIMIT :room', AccessLevel.USER_MODE));
        Integer missing = found.size() < most ? 0
            : Database.countQuery('SELECT COUNT() FROM WCF_Approval_Request__c WHERE Status__c IN :open OR LastModifiedDate = LAST_N_DAYS:60', AccessLevel.USER_MODE) - found.size();
        merges = WCF_PersonMerge.forRequests(new Map<Id, WCF_Approval_Request__c>(found).keySet());
        for (WCF_Approval_Request__c r : found) rows.add(shape(r, auth.get(r.Authority__c), uid));
        return new Map<String, Object>{ 'asOf' => System.now(), 'me' => uid, 'types' => types, 'requests' => rows, 'missing' => Math.max(0, missing) };
    }

    static Map<String, Object> one(Id rid) {
        WCF_Approval_Request__c r = Database.query(fields() + 'WHERE Id = :rid LIMIT 1', AccessLevel.USER_MODE);
        List<WCF_Decision_Authority__c> a = [SELECT Id, Request_Type__c, Approver__c, Alternate__c, Any_Admin__c, Second_Review__c, Second_Approver__c, Max_Amount__c,
            Expires_After_Days__c, Active__c FROM WCF_Decision_Authority__c WHERE Id = :r.Authority__c WITH USER_MODE];
        merges = WCF_PersonMerge.forRequests(new Set<Id>{ rid });
        return shape(r, a.isEmpty() ? null : a[0], UserInfo.getUserId());
    }

    /** The merge page behind a "Record merge" request, by request: merging happens there, so it isn't marked done here. */
    static Map<Id, Id> merges = new Map<Id, Id>();

    static Map<String, Object> shape(WCF_Approval_Request__c r, WCF_Decision_Authority__c a, Id uid) {
        String status = r.Status__c;
        if (status == WCF_Approvals.APPROVED && r.Expires_On__c != null && r.Expires_On__c < Date.today()) status = 'Expired';
        List<Object> approvals = new List<Object>();
        if (r.First_Approved_By__c != null) approvals.add(new Map<String, Object>{ 'part' => 'approver', 'by' => r.First_Approved_By__r.Name, 'on' => r.First_Approved_On__c });
        if (r.Second_Approved_By__c != null) approvals.add(new Map<String, Object>{ 'part' => 'second', 'by' => r.Second_Approved_By__r.Name, 'on' => r.Second_Approved_On__c });
        String part = r.Status__c == WCF_Approvals.WAITING ? WCF_Approvals.partFor(a, r, uid) : null;
        Boolean mine = r.Requested_By__c == uid;
        Boolean actor = mine || WCF_Approvals.decides(a, r.Requested_By__c, uid);
        return new Map<String, Object>{
            'id' => r.Id, 'ref' => r.Name, 'type' => WCF_Approvals.keyOf(r.Request_Type__c), 'status' => status,
            'title' => r.Title__c, 'reason' => r.Reason__c, 'before' => r.Before__c, 'after' => r.After__c, 'touches' => r.Touches__c,
            'audience' => r.Audience__c, 'purpose' => r.Purpose__c, 'scope' => r.Scope__c, 'delivery' => r.Delivery__c,
            'clinical' => r.Clinical_Data__c == true, 'evidence' => r.Evidence__c, 'recovery' => r.Recovery_Path__c, 'amount' => r.Amount__c,
            'requestedBy' => r.Requested_By__r == null ? null : r.Requested_By__r.Name, 'requestedOn' => r.Requested_On__c, 'mine' => mine,
            'approvals' => approvals, 'needsSecond' => a != null && WCF_Approvals.needsSecond(a, r),
            'decidedBy' => r.Decided_By__r == null ? null : r.Decided_By__r.Name, 'decidedOn' => r.Decided_On__c, 'note' => r.Decision_Note__c,
            'expiresOn' => r.Expires_On__c, 'doneOn' => r.Done_On__c, 'doneBy' => r.Done_By__r == null ? null : r.Done_By__r.Name,
            'doneEvidence' => r.Done_Evidence__c, 'boardItemId' => r.isSet('Board_Item__c') ? r.Board_Item__c : null,
            'blocked' => r.Status__c == WCF_Approvals.WAITING ? (a == null ? 'type_not_open' : WCF_Approvals.blocked(a, r)) : null,
            'overLimit' => a != null && WCF_Approvals.overLimit(a, r),
            'part' => part, 'canDecide' => part != null, 'canRefer' => part != null && WCF_Approvals.decides(a, r.Requested_By__c, uid), 'needsYes' => WCF_Approvals.needsYes(part, r, uid),
            'canWithdraw' => mine && (r.Status__c == WCF_Approvals.WAITING || (status == WCF_Approvals.APPROVED && merges.containsKey(r.Id))),
            'canMarkDone' => actor && status == WCF_Approvals.APPROVED && !merges.containsKey(r.Id), 'mergeId' => merges.get(r.Id)
        };
    }

    // =========================== writing ===========================
    static void create(Map<String, Object> b) {
        String label = WCF_Approvals.TYPES.get(str(b.get('type')));
        if (label == null) { send(400, err('bad_type')); return; }
        String key = WCF_SaveOnce.key(b.get('saveKey'), UserInfo.getUserId());
        Id had = madeWith(key);
        if (had != null) { send(200, one(had)); return; }
        WCF_Approval_Request__c r = new WCF_Approval_Request__c(
            Request_Type__c = label, Title__c = str(b.get('title')), Reason__c = str(b.get('reason')), Before__c = str(b.get('before')),
            After__c = str(b.get('after')), Audience__c = str(b.get('audience')), Purpose__c = str(b.get('purpose')), Scope__c = str(b.get('scope')),
            Delivery__c = str(b.get('delivery')), Clinical_Data__c = b.get('clinical') == true, Evidence__c = str(b.get('evidence')),
            Recovery_Path__c = str(b.get('recovery')), Touches__c = num(b.get('touches')), Amount__c = num(b.get('amount')));
        // The trigger writes the key: nobody has access to that field.
        WCF_Approvals.saveKey = key;
        try {
            Database.insert(r, AccessLevel.USER_MODE);
        } catch (System.DmlException e) {
            // Two presses at the same moment: the field takes a key once, and the other press made the request.
            had = e.getDmlType(0) == StatusCode.DUPLICATE_VALUE ? madeWith(key) : null;
            if (had == null) throw e;
            send(200, one(had));
            return;
        } finally { WCF_Approvals.saveKey = null; }
        send(200, one(r.Id));
    }

    /** The request this press already made, if there is one. The key starts with this user's own Id. */
    static Id madeWith(String key) {
        if (key == null) return null;
        List<WCF_Approval_Request__c> had = [SELECT Id FROM WCF_Approval_Request__c WHERE Save_Key__c = :key LIMIT 1];
        return had.isEmpty() ? null : had[0].Id;
    }

    // =========================== helpers ===========================
    static void dmlError(System.DmlException e) {
        if (e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY || e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY) {
            send(403, err('forbidden'));
            return;
        }
        String m = e.getDmlMessage(0);
        send(400, err(m != null && Pattern.matches('[a-z_]{2,40}', m) ? m : 'rejected'));
    }
    static String str(Object o) { return o instanceof String && String.isNotBlank((String) o) ? ((String) o).trim() : null; }
    static Decimal num(Object o) {
        if (o instanceof Decimal) return (Decimal) o;
        if (o instanceof Integer) return Decimal.valueOf((Integer) o);
        if (o instanceof Long) return Decimal.valueOf((Long) o);
        return null;
    }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapprovals/v1/').removeEnd('/').toLowerCase();
    }
    static Id toId(Object o) {
        String s = o instanceof String ? (String) o : null;
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == WCF_Approval_Request__c.SObjectType ? i : null;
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
