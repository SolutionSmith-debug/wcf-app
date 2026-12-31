/**
 * WCF_AppBoard: board review, committee review, the roster and the governance register in the WCF web app, always as
 * the signed-in user ("with sharing" + USER_MODE). Every rule is enforced by WCF_Board in the triggers; this class
 * reads and writes, and refuses anyone without a board role (WCF_Board_Secretary, _Chair, _Responder, or a director
 * whose seat has verified board-only access).
 *
 * GET  /services/apexrest/wcfboard/v1/me | overview | cycle?id= | packet?id= | roster | register | access?seat=
 * POST /services/apexrest/wcfboard/v1/<op>   cycle, confirm-dates, check, chair-ok, issue, reissue, close, extend, recipient,
 *      item, item-cycle, revision, note, note-status, answer, disclosure, disclosure-disposition, closeout, reopen, complete,
 *      opened, seat, seat-access, seat-revoke, doc, doc-seed, doc-issue, execution
 *
 * There is no approve, vote or sign operation: review is not authorization, and the board votes in WCF_BoardMeetings. Contract mirrored in worker/board.ts.
 */
@RestResource(urlMapping='/wcfboard/v1/*')
global with sharing class WCF_AppBoard {
    static final String CYCLE_FIELDS = 'SELECT Id, Name, Kind__c, Committee__c, Authority_Basis__c, Status__c, Packet_Version__c, Opens_At__c, Questions_Due__c, '
        + 'Answers_Due__c, Closes_At__c, Dates_Confirmed_By__r.Name, Dates_Confirmed_On__c, Chair_Summary__c, Responder__c, Responder__r.Name, Check_Version__c, '
        + 'Check_Title__c, Check_Permissions__c, Check_Links__c, Check_Legible__c, Chair_Release_OK__c, Notice_Channel__c, Packet_Fingerprint__c, Packet_File__c, '
        + 'Issued_At__c, Issued_By__r.Name, Closed_At__c FROM WCF_Board_Cycle__c ';
    static final String ITEM_FIELDS = 'SELECT Id, Cycle__c, Cycle__r.Name, Cycle__r.Kind__c, Item_Code__c, Order__c, Section__c, Lane__c, Topic__c, Sponsor__c, '
        + 'Needed_By__c, Requested_Outcome__c, Authority__c, Committee_Name__c, Recommendation__c, Alternatives__c, Impact__c, Evidence_Url__c, Current_Revision__c, '
        + 'Reopened_Until__c, Pulled_From_Consent__c, Answer__c, Answered_On__c, Continues_Item__c, Continues_Item__r.Item_Code__c, Continues_Item__r.Cycle__r.Name, '
        + 'From_Request__c, From_Committee_Item__c, Action_Path__c, Verified_By_Name__c, Verified_On__c, Verification_Basis__c, Formal_Record_Url__c, '
        + 'Meeting_Summary__c, Effective_At__c, Disposition__c, Disposition_Revision__c, Disposition_By__r.Name, Disposition_On__c, Recusals__c, '
        + 'Owner_If_Approved__c, Owner_If_Approved__r.Name, Due_On__c, Completion_Evidence__c, Completed_On__c, Carry_Forward_On__c, CreatedDate FROM WCF_Board_Item__c ';
    static final String SEAT_FIELDS = 'SELECT Id, Name, Seat_Type__c, Voting__c, Office__c, Committees__c, Term_Start__c, Term_End__c, Active__c, Verified_By__r.Name, '
        + 'Verified_On__c, Verified_Basis__c, Email__c, User__c, User__r.Name, Access_Verified_On__c FROM WCF_Board_Seat__c ';
    static final String DOC_FIELDS = 'SELECT Id, Name, Code__c, Kind__c, Area__c, Frequency__c, Applies_To__c, Revision__c, Status__c, Approving_Authority__c, '
        + 'Adopted_By_Item__c, Adopted_By_Item__r.Item_Code__c, Adopted_By_Item__r.Cycle__r.Name, Adopted_On__c, Effective_On__c, Next_Review_On__c, Owner_Role__c, '
        + 'Evidence_Url__c FROM WCF_Governance_Doc__c ';
    static final String EXEC_FIELDS = 'SELECT Id, Document__c, Seat__c, Revision__c, Issued_On__c, Received_On__c, Reviewed__c, Acknowledged_On__c, Signature__c, '
        + 'Signed_On__c, Exception__c, Pledge_Amount__c, Follow_Up_On__c, Evidence_Location__c, Verified_By__r.Name, Verified_On__c FROM WCF_Governance_Execution__c ';

    // Body key -> field and kind (s text, d date, t datetime, b checkbox, n number, i id, u url).
    static final Map<String, String> CYCLE_MAP = new Map<String, String>{ 'packetId' => 'Name:s', 'kind' => 'Kind__c:s', 'committee' => 'Committee__c:s',
        'authorityBasis' => 'Authority_Basis__c:s', 'opensAt' => 'Opens_At__c:t', 'questionsDue' => 'Questions_Due__c:t', 'answersDue' => 'Answers_Due__c:t',
        'closesAt' => 'Closes_At__c:t', 'chairSummary' => 'Chair_Summary__c:s', 'responderId' => 'Responder__c:i' };
    static final Map<String, String> ITEM_MAP = new Map<String, String>{ 'section' => 'Section__c:s', 'lane' => 'Lane__c:s', 'topic' => 'Topic__c:s',
        'sponsor' => 'Sponsor__c:s', 'neededBy' => 'Needed_By__c:d', 'requestedOutcome' => 'Requested_Outcome__c:s', 'authority' => 'Authority__c:s',
        'committeeName' => 'Committee_Name__c:s', 'recommendation' => 'Recommendation__c:s', 'alternatives' => 'Alternatives__c:s', 'impact' => 'Impact__c:s',
        'evidenceUrl' => 'Evidence_Url__c:u', 'continuesId' => 'Continues_Item__c:i', 'order' => 'Order__c:n' };
    static final Map<String, String> CLOSEOUT_MAP = new Map<String, String>{ 'actionPath' => 'Action_Path__c:s', 'verifiedBy' => 'Verified_By_Name__c:s',
        'verifiedOn' => 'Verified_On__c:d', 'basis' => 'Verification_Basis__c:s', 'recordUrl' => 'Formal_Record_Url__c:u', 'meetingSummary' => 'Meeting_Summary__c:s',
        'effectiveAt' => 'Effective_At__c:t', 'disposition' => 'Disposition__c:s', 'revision' => 'Disposition_Revision__c:n', 'recusals' => 'Recusals__c:s',
        'ownerId' => 'Owner_If_Approved__c:i', 'dueOn' => 'Due_On__c:d', 'carryForwardOn' => 'Carry_Forward_On__c:d' };
    static final Map<String, String> SEAT_MAP = new Map<String, String>{ 'name' => 'Name:s', 'seatType' => 'Seat_Type__c:s', 'office' => 'Office__c:s',
        'committees' => 'Committees__c:s', 'termStart' => 'Term_Start__c:d', 'termEnd' => 'Term_End__c:d', 'active' => 'Active__c:b',
        'verifiedBasis' => 'Verified_Basis__c:s', 'email' => 'Email__c:s', 'userId' => 'User__c:i' };
    static final Map<String, String> DOC_MAP = new Map<String, String>{ 'code' => 'Code__c:s', 'title' => 'Name:s', 'kind' => 'Kind__c:s', 'area' => 'Area__c:s',
        'frequency' => 'Frequency__c:s', 'appliesTo' => 'Applies_To__c:s', 'revision' => 'Revision__c:s', 'status' => 'Status__c:s',
        'approvingAuthority' => 'Approving_Authority__c:s', 'adoptedByItemId' => 'Adopted_By_Item__c:i', 'adoptedOn' => 'Adopted_On__c:d',
        'effectiveOn' => 'Effective_On__c:d', 'nextReviewOn' => 'Next_Review_On__c:d', 'ownerRole' => 'Owner_Role__c:s', 'evidenceUrl' => 'Evidence_Url__c:u' };
    static final Map<String, String> SEED_MAP = new Map<String, String>{ 'code' => 'Code__c:s', 'title' => 'Name:s', 'kind' => 'Kind__c:s', 'area' => 'Area__c:s',
        'frequency' => 'Frequency__c:s', 'appliesTo' => 'Applies_To__c:s', 'ownerRole' => 'Owner_Role__c:s' };
    static final Map<String, String> EXEC_MAP = new Map<String, String>{ 'receivedOn' => 'Received_On__c:d', 'reviewed' => 'Reviewed__c:b',
        'acknowledgedOn' => 'Acknowledged_On__c:d', 'signature' => 'Signature__c:s', 'signedOn' => 'Signed_On__c:d', 'exception' => 'Exception__c:s',
        'pledge' => 'Pledge_Amount__c:n', 'followUpOn' => 'Follow_Up_On__c:d', 'evidenceLocation' => 'Evidence_Location__c:s' };

    public class RefusedException extends Exception {}

    // =========================== entry points ===========================
    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Roles me = new Roles();
            if (r == 'me') { send(200, me.toMap()); return; }
            if (!me.any()) { send(403, err('no_board_role')); return; }
            if (r == 'overview') { send(200, overview(me)); return; }
            if (r == 'cycle' || r == 'packet') {
                Id cid = toId(req.params.get('id'), WCF_Board_Cycle__c.SObjectType);
                if (cid == null) { send(400, err('bad_id')); return; }
                send(200, r == 'cycle' ? cycle(cid, me) : packet(cid));
                return;
            }
            if (r == 'roster') { me.need(me.secretary || me.chair); send(200, roster()); return; }
            if (r == 'register') { me.need(me.secretary || me.chair); send(200, register()); return; }
            if (r == 'access') {
                me.need(me.secretary);
                Id sid = toId(req.params.get('seat'), WCF_Board_Seat__c.SObjectType);
                if (sid == null) { send(400, err('bad_id')); return; }
                assertVisible(sid);
                send(200, WCF_BoardShare.accessCheck(sid));
                return;
            }
            send(404, err('not_found'));
        } catch (RefusedException e) {
            send(403, err('forbidden'));
        } catch (NotFoundException e) {
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppBoard GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String op = route(req.requestURI);
            Map<String, Object> b;
            try {
                b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (b == null) { send(400, err('bad_json')); return; }
            Roles me = new Roles();
            if (!me.any()) { send(403, err('no_board_role')); return; }
            Object out = post(op, b, me);
            if (out == null) { send(404, err('not_found')); return; }
            send(200, out);
        } catch (RefusedException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (NotFoundException e) {
            Database.rollback(sp);
            send(404, err('not_found'));
        } catch (BadInputException e) {
            Database.rollback(sp);
            send(400, err(e.getMessage()));
        } catch (System.DmlException e) {
            Database.rollback(sp);
            StatusCode t = e.getDmlType(0);
            if (t == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY || t == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY) { send(403, err('forbidden')); return; }
            if (t == StatusCode.DUPLICATE_VALUE) { send(400, err('already_exists')); return; }
            String m = e.getDmlMessage(0);
            send(400, err(m != null && Pattern.matches('[a-z_]{2,40}', m) ? m : 'rejected'));
        } catch (System.QueryException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_AppBoard POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    public class BadInputException extends Exception {}
    public class NotFoundException extends Exception {}

    /** A note or a disclosure, once for each press: the same key again adds nothing, and the answer is the same. */
    static void insertOnce(SObject r, Map<String, Object> b) {
        String key = WCF_SaveOnce.key(b.get('saveKey'), UserInfo.getUserId());
        if (WCF_BoardShare.saved(r.getSObjectType(), key)) return;
        WCF_Board.saveKey = key;
        try {
            Database.insert(r, AccessLevel.USER_MODE);
        } catch (System.DmlException e) {
            // Two presses at the same moment: the field takes a key once, and the other press made the record.
            if (e.getDmlType(0) != StatusCode.DUPLICATE_VALUE || !WCF_BoardShare.saved(r.getSObjectType(), key)) throw e;
        } finally { WCF_Board.saveKey = null; }
    }

    static Object post(String op, Map<String, Object> b, Roles me) {
        if (op == 'cycle') {
            me.need(me.secretary);
            Id cid = optId(b.get('id'), WCF_Board_Cycle__c.SObjectType);
            WCF_Board_Cycle__c c = cid == null ? new WCF_Board_Cycle__c() : new WCF_Board_Cycle__c(Id = cid);
            apply(c, b, CYCLE_MAP);
            if (cid == null) Database.insert(c, AccessLevel.USER_MODE); else Database.update(c, AccessLevel.USER_MODE);
            return cycle(c.Id, me);
        }
        if (op == 'confirm-dates' || op == 'check' || op == 'close' || op == 'extend') {
            me.need(me.secretary);
            Id cid = needId(b.get('id'), WCF_Board_Cycle__c.SObjectType);
            WCF_Board_Cycle__c c = new WCF_Board_Cycle__c(Id = cid);
            if (op == 'confirm-dates') c.Dates_Confirmed_On__c = System.now();
            else if (op == 'close') c.Status__c = WCF_Board.CLOSED;
            else if (op == 'extend') c.Closes_At__c = needDatetime(b.get('closesAt'));
            else {
                Map<String, String> checks = new Map<String, String>{ 'version' => 'Check_Version__c', 'title' => 'Check_Title__c', 'permissions' => 'Check_Permissions__c',
                    'links' => 'Check_Links__c', 'legible' => 'Check_Legible__c' };
                String f = checks.get(str(b.get('check')));
                if (f == null) throw new BadInputException('bad_check');
                c.put(f, b.get('done') == true);
            }
            Database.update(c, AccessLevel.USER_MODE);
            return cycle(cid, me);
        }
        if (op == 'chair-ok') {
            me.need(me.chair);
            Id cid = needId(b.get('id'), WCF_Board_Cycle__c.SObjectType);
            assertVisible(cid);
            WCF_BoardShare.chairSignOff(cid);
            return cycle(cid, me);
        }
        if (op == 'issue' || op == 'reissue') {
            me.need(me.secretary);
            return issue(op == 'reissue', b, me);
        }
        if (op == 'recipient') {
            me.need(me.secretary);
            Id rid = needId(b.get('id'), WCF_Board_Recipient__c.SObjectType);
            WCF_Board_Recipient__c r = [SELECT Id, Cycle__c FROM WCF_Board_Recipient__c WHERE Id = :rid WITH USER_MODE];
            WCF_Board_Recipient__c u = new WCF_Board_Recipient__c(Id = rid);
            if (b.get('noticeSent') == true) u.Notice_Sent_At__c = System.now();
            if (b.containsKey('accessIssue')) u.Access_Issue__c = str(b.get('accessIssue'));
            Database.update(u, AccessLevel.USER_MODE);
            if (b.containsKey('channel')) Database.update(new WCF_Board_Cycle__c(Id = r.Cycle__c, Notice_Channel__c = str(b.get('channel'))), AccessLevel.USER_MODE);
            return cycle(r.Cycle__c, me);
        }
        if (op == 'item') {
            me.need(me.secretary);
            Id iid = optId(b.get('id'), WCF_Board_Item__c.SObjectType);
            WCF_Board_Item__c i = iid == null ? new WCF_Board_Item__c(Cycle__c = optId(b.get('cycleId'), WCF_Board_Cycle__c.SObjectType)) : new WCF_Board_Item__c(Id = iid);
            apply(i, b, ITEM_MAP);
            if (iid == null) Database.insert(i, AccessLevel.USER_MODE); else Database.update(i, AccessLevel.USER_MODE);
            return itemCycle(i.Id, me);
        }
        if (op == 'item-cycle') {
            me.need(me.secretary);
            Id iid = needId(b.get('id'), WCF_Board_Item__c.SObjectType);
            Database.update(new WCF_Board_Item__c(Id = iid, Cycle__c = optId(b.get('cycleId'), WCF_Board_Cycle__c.SObjectType)), AccessLevel.USER_MODE);
            return itemCycle(iid, me);
        }
        if (op == 'revision') {
            me.need(me.secretary || me.responder);
            Id iid = needId(b.get('itemId'), WCF_Board_Item__c.SObjectType);
            Database.insert(new WCF_Board_Revision__c(Item__c = iid, Resolution_Text__c = str(b.get('text')), What_Changed__c = str(b.get('whatChanged')),
                Material__c = b.get('material') == true, Notified__c = str(b.get('notified'))), AccessLevel.USER_MODE);
            return itemCycle(iid, me);
        }
        if (op == 'note') {
            Id iid = needId(b.get('itemId'), WCF_Board_Item__c.SObjectType);
            // A restricted picklist would refuse anything else before the trigger could say why.
            if (!WCF_Board.NOTE_TYPES.contains(str(b.get('type')))) throw new BadInputException('bad_note_type');
            WCF_Board_Note__c n = new WCF_Board_Note__c(Item__c = iid, Type__c = str(b.get('type')), Body__c = str(b.get('body')));
            if (me.secretary) n.Seat__c = needId(b.get('seatId'), WCF_Board_Seat__c.SObjectType);
            else me.need(me.seatId != null);
            insertOnce(n, b);
            return itemCycle(iid, me);
        }
        if (op == 'note-status') {
            me.need(me.secretary || me.responder);
            Id nid = needId(b.get('id'), WCF_Board_Note__c.SObjectType);
            String s = str(b.get('status'));
            if (s != 'Open' && s != 'Answered' && s != 'Unresolved' && s != 'Escalated') throw new BadInputException('bad_status');
            // A note belongs to the director who wrote it; the Secretary and responder read every note and mark where it stands.
            WCF_Board_Note__c n = [SELECT Id, Item__c FROM WCF_Board_Note__c WHERE Id = :nid WITH USER_MODE];
            WCF_BoardShare.noteStatus(nid, s);
            return itemCycle(n.Item__c, me);
        }
        if (op == 'answer') {
            me.need(me.secretary || me.responder);
            Id iid = needId(b.get('itemId'), WCF_Board_Item__c.SObjectType);
            Database.update(new WCF_Board_Item__c(Id = iid, Answer__c = str(b.get('text'))), AccessLevel.USER_MODE);
            return itemCycle(iid, me);
        }
        if (op == 'disclosure') {
            Id iid = needId(b.get('itemId'), WCF_Board_Item__c.SObjectType);
            WCF_Board_Disclosure__c d = new WCF_Board_Disclosure__c(Item__c = iid);
            if (me.secretary) d.Seat__c = needId(b.get('seatId'), WCF_Board_Seat__c.SObjectType);
            else me.need(me.seatId != null);
            insertOnce(d, b);
            // A director sees that it was recorded; the disclosure itself stays with the Secretary and Chair.
            return me.secretary || me.chair ? itemCycle(iid, me) : new Map<String, Object>{ 'ok' => true };
        }
        if (op == 'disclosure-disposition') {
            me.need(me.secretary);
            Id did = needId(b.get('id'), WCF_Board_Disclosure__c.SObjectType);
            WCF_Board_Disclosure__c d = [SELECT Id, Item__c FROM WCF_Board_Disclosure__c WHERE Id = :did WITH USER_MODE];
            Database.update(new WCF_Board_Disclosure__c(Id = did, Disposition__c = str(b.get('disposition'))), AccessLevel.USER_MODE);
            return itemCycle(d.Item__c, me);
        }
        if (op == 'closeout' || op == 'reopen' || op == 'complete') {
            Id iid = needId(b.get('itemId'), WCF_Board_Item__c.SObjectType);
            WCF_Board_Item__c i = new WCF_Board_Item__c(Id = iid);
            if (op == 'closeout') { me.need(me.secretary); apply(i, b, CLOSEOUT_MAP); }
            else if (op == 'reopen') { me.need(me.secretary); i.Reopened_Until__c = needDatetime(b.get('until')); }
            else {
                i.Completion_Evidence__c = str(b.get('evidence'));
                i.Completed_On__c = b.get('completedOn') == null ? null : needDate(b.get('completedOn'));
            }
            Database.update(i, AccessLevel.USER_MODE);
            return itemCycle(iid, me);
        }
        if (op == 'opened') {
            me.need(me.seatId != null);
            Id cid = needId(b.get('cycleId'), WCF_Board_Cycle__c.SObjectType);
            assertVisible(cid);
            WCF_BoardShare.opened(cid, me.seatId);
            return new Map<String, Object>{ 'ok' => true };
        }
        if (op == 'seat') {
            me.need(me.secretary);
            Id sid = optId(b.get('id'), WCF_Board_Seat__c.SObjectType);
            WCF_Board_Seat__c s = sid == null ? new WCF_Board_Seat__c() : new WCF_Board_Seat__c(Id = sid);
            apply(s, b, SEAT_MAP);
            if (sid == null) Database.insert(s, AccessLevel.USER_MODE); else Database.update(s, AccessLevel.USER_MODE);
            return roster();
        }
        if (op == 'seat-access' || op == 'seat-revoke') {
            me.need(me.secretary);
            Id sid = needId(b.get('id'), WCF_Board_Seat__c.SObjectType);
            assertVisible(sid);
            if (op == 'seat-revoke') { WCF_BoardShare.revokeAccess(sid); return roster(); }
            Map<String, Object> check = WCF_BoardShare.verifyAccess(sid);
            if (check.get('ok') != true) throw new BadInputException('access_not_board_only');
            return roster();
        }
        if (op == 'doc') {
            me.need(me.secretary);
            Id did = optId(b.get('id'), WCF_Governance_Doc__c.SObjectType);
            WCF_Governance_Doc__c d = did == null ? new WCF_Governance_Doc__c() : new WCF_Governance_Doc__c(Id = did);
            apply(d, b, DOC_MAP);
            if (did == null) Database.insert(d, AccessLevel.USER_MODE); else Database.update(d, AccessLevel.USER_MODE);
            return register();
        }
        if (op == 'doc-seed') {
            // The standard register (D01-D15, S01-S05) as Draft rows; codes already there are left alone.
            me.need(me.secretary);
            Set<String> have = new Set<String>();
            for (WCF_Governance_Doc__c d : [SELECT Code__c FROM WCF_Governance_Doc__c WITH USER_MODE LIMIT 500]) have.add(d.Code__c);
            List<WCF_Governance_Doc__c> rows = new List<WCF_Governance_Doc__c>();
            Object docs = b.get('docs');
            for (Object o : docs instanceof List<Object> ? (List<Object>) docs : new List<Object>()) {
                if (!(o instanceof Map<String, Object>)) throw new BadInputException('bad_docs');
                Map<String, Object> m = (Map<String, Object>) o;
                WCF_Governance_Doc__c d = new WCF_Governance_Doc__c(Status__c = 'Draft');
                apply(d, m, SEED_MAP);
                if (d.Code__c != null && !have.contains(d.Code__c)) { rows.add(d); have.add(d.Code__c); }
            }
            if (rows.size() > 60) throw new BadInputException('bad_docs');
            if (!rows.isEmpty()) Database.insert(rows, AccessLevel.USER_MODE);
            return register();
        }
        if (op == 'doc-issue') {
            me.need(me.secretary);
            Id did = needId(b.get('docId'), WCF_Governance_Doc__c.SObjectType);
            List<WCF_Governance_Execution__c> rows = new List<WCF_Governance_Execution__c>();
            for (Object o : b.get('seatIds') instanceof List<Object> ? (List<Object>) b.get('seatIds') : new List<Object>()) {
                rows.add(new WCF_Governance_Execution__c(Document__c = did, Seat__c = needId(o, WCF_Board_Seat__c.SObjectType)));
            }
            if (rows.isEmpty() || rows.size() > 60) throw new BadInputException('bad_seats');
            Database.insert(rows, AccessLevel.USER_MODE);
            return register();
        }
        if (op == 'execution') {
            me.need(me.secretary);
            Id xid = needId(b.get('id'), WCF_Governance_Execution__c.SObjectType);
            WCF_Governance_Execution__c x = new WCF_Governance_Execution__c(Id = xid);
            apply(x, b, EXEC_MAP);
            if (b.containsKey('verified')) x.Verified_On__c = b.get('verified') == true ? Date.today() : null;
            Database.update(x, AccessLevel.USER_MODE);
            return register();
        }
        return null;
    }

    // =========================== issue ===========================
    /** Freezes the packet: the app built the PDF from exactly these revisions; Salesforce checks they are still current. */
    static Object issue(Boolean again, Map<String, Object> b, Roles me) {
        Id cid = needId(b.get('id'), WCF_Board_Cycle__c.SObjectType);
        WCF_Board_Cycle__c c = [SELECT Id, Name, Kind__c, Committee__c, Status__c, Packet_Version__c FROM WCF_Board_Cycle__c WHERE Id = :cid WITH USER_MODE];
        if (again ? c.Status__c != WCF_Board.ISSUED : c.Status__c != WCF_Board.DRAFT) throw new BadInputException(again ? 'not_issued' : 'cycle_not_draft');
        String fingerprint = str(b.get('fingerprint'));
        String pdf = str(b.get('pdf'));
        if (fingerprint == null || !Pattern.matches('[0-9a-f]{64}', fingerprint) || pdf == null) throw new BadInputException('packet_missing');
        Blob file;
        try { file = EncodingUtil.base64Decode(pdf); } catch (Exception e) { throw new BadInputException('packet_missing'); }
        if (file.size() < 100 || file.size() > 4000000 || EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', file)) != fingerprint) throw new BadInputException('packet_mismatch');
        Map<String, Object> built = b.get('revisions') instanceof Map<String, Object> ? (Map<String, Object>) b.get('revisions') : new Map<String, Object>();
        List<WCF_Board_Item__c> items = [SELECT Id, Current_Revision__c FROM WCF_Board_Item__c WHERE Cycle__c = :cid WITH USER_MODE];
        if (items.size() != built.size()) throw new BadInputException('packet_out_of_date');
        for (WCF_Board_Item__c i : items) {
            Object v = built.get(String.valueOf(i.Id));
            Decimal cur = i.Current_Revision__c == null ? 0 : i.Current_Revision__c;
            if (!(v instanceof Integer) || (Integer) v != cur.intValue()) throw new BadInputException('packet_out_of_date');
        }
        Integer version = again ? c.Packet_Version__c.intValue() + 1 : 1;
        if (!again) {
            List<WCF_Board_Recipient__c> roster = new List<WCF_Board_Recipient__c>();
            if (c.Kind__c == 'Committee') {
                Set<Id> picked = new Set<Id>();
                for (Object o : b.get('seatIds') instanceof List<Object> ? (List<Object>) b.get('seatIds') : new List<Object>()) picked.add(needId(o, WCF_Board_Seat__c.SObjectType));
                for (WCF_Board_Seat__c s : [SELECT Id FROM WCF_Board_Seat__c WHERE Id IN :picked AND Active__c = true AND Verified_On__c != null WITH USER_MODE]) {
                    roster.add(new WCF_Board_Recipient__c(Cycle__c = cid, Seat__c = s.Id));
                }
                if (roster.size() != picked.size()) throw new BadInputException('seat_not_verified');
            } else {
                // The verified roster: every active seat the Secretary has checked against the appointment records.
                for (WCF_Board_Seat__c s : [SELECT Id FROM WCF_Board_Seat__c WHERE Active__c = true AND Verified_On__c != null WITH USER_MODE ORDER BY Name LIMIT 60]) {
                    roster.add(new WCF_Board_Recipient__c(Cycle__c = cid, Seat__c = s.Id));
                }
            }
            if (roster.isEmpty()) throw new BadInputException('no_recipients');
            Database.insert(roster, AccessLevel.USER_MODE);
        }
        ContentVersion cv = new ContentVersion(Title = (c.Name + ' packet v' + version).left(255), PathOnClient = c.Name + '-v' + version + '.pdf',
            VersionData = file, FirstPublishLocationId = cid);
        Database.insert(cv, AccessLevel.USER_MODE);
        WCF_Board_Cycle__c u = new WCF_Board_Cycle__c(Id = cid, Packet_Fingerprint__c = fingerprint, Packet_File__c = cv.Id);
        if (again) u.Packet_Version__c = version; else u.Status__c = WCF_Board.ISSUED;
        Database.update(u, AccessLevel.USER_MODE);
        WCF_BoardShare.shareCycles(new Set<Id>{ cid });
        return cycle(cid, me);
    }

    static Map<String, Object> packet(Id cid) {
        WCF_Board_Cycle__c c = Database.query(CYCLE_FIELDS + 'WHERE Id = :cid', AccessLevel.USER_MODE);
        if (c.Packet_File__c == null) throw new NotFoundException();
        Id fileId = c.Packet_File__c;
        List<ContentVersion> v = [SELECT VersionData FROM ContentVersion WHERE Id = :fileId WITH USER_MODE];
        if (v.isEmpty()) throw new NotFoundException();
        return new Map<String, Object>{ 'packetId' => c.Name, 'version' => c.Packet_Version__c, 'fingerprint' => c.Packet_Fingerprint__c,
            'pdf' => EncodingUtil.base64Encode(v[0].VersionData) };
    }

    // =========================== reading ===========================
    public class Roles {
        public Boolean secretary = WCF_Board.secretary();
        public Boolean chair = WCF_Board.chair();
        public Boolean responder = WCF_Board.responder();
        public Id seatId;
        public String seatName;
        public Roles() {
            WCF_Board_Seat__c s = FeatureManagement.checkPermission('WCF_Board_Director') || chair ? WCF_Board.mySeat() : null;
            seatId = s == null ? null : s.Id;
            seatName = s == null ? null : s.Name;
        }
        public Boolean any() { return secretary || chair || responder || seatId != null; }
        public void need(Boolean ok) { if (ok != true) throw new RefusedException(); }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{ 'secretary' => secretary, 'chair' => chair, 'responder' => responder, 'director' => seatId != null, 'seatId' => seatId,
                'seatName' => seatName, 'userId' => UserInfo.getUserId() };
        }
    }

    static Map<String, Object> overview(Roles me) {
        List<Object> cycles = new List<Object>();
        for (WCF_Board_Cycle__c c : Database.query(CYCLE_FIELDS + 'ORDER BY CreatedDate DESC LIMIT 100', AccessLevel.USER_MODE)) {
            if (c.Status__c == WCF_Board.DRAFT && !me.secretary && !me.chair) continue;
            cycles.add(cycleHead(c));
        }
        List<Object> waiting = new List<Object>(), decisions = new List<Object>();
        if (me.secretary || me.chair) {
            for (WCF_Board_Item__c i : Database.query(ITEM_FIELDS + 'WHERE Cycle__c = null ORDER BY CreatedDate ASC LIMIT 200', AccessLevel.USER_MODE)) {
                waiting.add(new Map<String, Object>{ 'id' => i.Id, 'topic' => i.Topic__c, 'lane' => i.Lane__c, 'authority' => i.Authority__c,
                    'fromRequest' => i.From_Request__c != null, 'fromCommittee' => i.From_Committee_Item__c != null, 'createdAt' => i.CreatedDate,
                    'revision' => i.Current_Revision__c });
            }
        }
        Set<String> formal = WCF_Board.FORMAL;
        for (WCF_Board_Item__c i : Database.query(ITEM_FIELDS + 'WHERE Disposition__c IN :formal ORDER BY Disposition_On__c DESC LIMIT 300', AccessLevel.USER_MODE)) {
            decisions.add(new Map<String, Object>{ 'id' => i.Id, 'cycleId' => i.Cycle__c, 'packetId' => i.Cycle__r == null ? null : i.Cycle__r.Name,
                'kind' => i.Cycle__r == null ? null : i.Cycle__r.Kind__c, 'code' => i.Item_Code__c, 'topic' => i.Topic__c, 'disposition' => i.Disposition__c,
                'actionPath' => i.Action_Path__c, 'verifiedOn' => i.Verified_On__c, 'effectiveAt' => i.Effective_At__c, 'recordUrl' => i.Formal_Record_Url__c,
                'revision' => i.Disposition_Revision__c, 'owner' => i.Owner_If_Approved__r == null ? null : i.Owner_If_Approved__r.Name,
                'ownerIsMe' => i.Owner_If_Approved__c == UserInfo.getUserId(), 'dueOn' => i.Due_On__c, 'completedOn' => i.Completed_On__c,
                'completionEvidence' => i.Completion_Evidence__c });
        }
        return new Map<String, Object>{ 'asOf' => System.now(), 'roles' => me.toMap(), 'cycles' => cycles, 'waiting' => waiting, 'decisions' => decisions };
    }

    static Map<String, Object> cycleHead(WCF_Board_Cycle__c c) {
        return new Map<String, Object>{ 'id' => c.Id, 'packetId' => c.Name, 'kind' => c.Kind__c, 'committee' => c.Committee__c, 'authorityBasis' => c.Authority_Basis__c,
            'status' => c.Status__c, 'version' => c.Packet_Version__c, 'opensAt' => c.Opens_At__c, 'questionsDue' => c.Questions_Due__c, 'answersDue' => c.Answers_Due__c,
            'closesAt' => c.Closes_At__c, 'issuedAt' => c.Issued_At__c, 'closedAt' => c.Closed_At__c };
    }

    static Map<String, Object> itemCycle(Id iid, Roles me) {
        WCF_Board_Item__c i = [SELECT Id, Cycle__c FROM WCF_Board_Item__c WHERE Id = :iid WITH USER_MODE];
        if (i.Cycle__c == null) return overview(me);
        return cycle(i.Cycle__c, me);
    }

    static Map<String, Object> cycle(Id cid, Roles me) {
        List<WCF_Board_Cycle__c> found = Database.query(CYCLE_FIELDS + 'WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        if (found.isEmpty()) throw new NotFoundException();
        WCF_Board_Cycle__c c = found[0];
        if (c.Status__c == WCF_Board.DRAFT && !me.secretary && !me.chair) throw new NotFoundException();
        Boolean privy = me.secretary || me.chair;
        Map<String, Object> out = cycleHead(c);
        out.putAll(new Map<String, Object>{ 'chairSummary' => c.Chair_Summary__c, 'responder' => c.Responder__r == null ? null : c.Responder__r.Name,
            'responderId' => c.Responder__c, 'datesConfirmedBy' => c.Dates_Confirmed_By__r == null ? null : c.Dates_Confirmed_By__r.Name,
            'datesConfirmedOn' => c.Dates_Confirmed_On__c, 'checks' => new Map<String, Object>{ 'version' => c.Check_Version__c, 'title' => c.Check_Title__c,
                'permissions' => c.Check_Permissions__c, 'links' => c.Check_Links__c, 'legible' => c.Check_Legible__c },
            'chairOk' => c.Chair_Release_OK__c, 'noticeChannel' => c.Notice_Channel__c, 'fingerprint' => c.Packet_Fingerprint__c, 'hasPacket' => c.Packet_File__c != null,
            'issuedBy' => c.Issued_By__r == null ? null : c.Issued_By__r.Name, 'roles' => me.toMap() });
        List<Object> recipients = new List<Object>();
        for (WCF_Board_Recipient__c r : [SELECT Id, Seat__c, Seat__r.Name, Seat__r.Office__c, Seat__r.Seat_Type__c, Seat__r.Voting__c, Notice_Sent_At__c, Opened_At__c,
                Access_Issue__c FROM WCF_Board_Recipient__c WHERE Cycle__c = :cid WITH USER_MODE ORDER BY Seat__r.Name LIMIT 60]) {
            // Directors see who is on the roster; who has opened the packet is for the Secretary and Chair (a receipt, never assent).
            Boolean own = r.Seat__c == me.seatId;
            recipients.add(new Map<String, Object>{ 'id' => r.Id, 'seatId' => r.Seat__c, 'name' => r.Seat__r.Name, 'office' => r.Seat__r.Office__c,
                'seatType' => r.Seat__r.Seat_Type__c, 'voting' => r.Seat__r.Voting__c, 'noticeSentAt' => privy || own ? r.Notice_Sent_At__c : null,
                'openedAt' => privy || own ? r.Opened_At__c : null, 'accessIssue' => privy ? r.Access_Issue__c : null, 'mine' => own });
        }
        out.put('recipients', recipients);
        Map<Id, List<Object>> revs = new Map<Id, List<Object>>(), notes = new Map<Id, List<Object>>(), discl = new Map<Id, List<Object>>();
        List<WCF_Board_Item__c> items = Database.query(ITEM_FIELDS + 'WHERE Cycle__c = :cid ORDER BY Order__c ASC NULLS LAST, Item_Code__c ASC LIMIT 100', AccessLevel.USER_MODE);
        for (WCF_Board_Revision__c v : [SELECT Item__c, Version__c, Resolution_Text__c, What_Changed__c, Material__c, Notified__c, Changed_By__r.Name, Changed_At__c
                FROM WCF_Board_Revision__c WHERE Item__c IN :items WITH USER_MODE ORDER BY Version__c DESC LIMIT 1000]) {
            if (!revs.containsKey(v.Item__c)) revs.put(v.Item__c, new List<Object>());
            revs.get(v.Item__c).add(new Map<String, Object>{ 'version' => v.Version__c, 'text' => v.Resolution_Text__c, 'whatChanged' => v.What_Changed__c,
                'material' => v.Material__c, 'notified' => v.Notified__c, 'by' => v.Changed_By__r == null ? null : v.Changed_By__r.Name, 'at' => v.Changed_At__c });
        }
        for (WCF_Board_Note__c n : [SELECT Id, Item__c, Seat__r.Name, Type__c, Body__c, Revision__c, Entered_By_Secretary__c, Status__c, CreatedDate
                FROM WCF_Board_Note__c WHERE Item__c IN :items WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 2000]) {
            if (!notes.containsKey(n.Item__c)) notes.put(n.Item__c, new List<Object>());
            notes.get(n.Item__c).add(new Map<String, Object>{ 'id' => n.Id, 'from' => n.Seat__r == null ? null : n.Seat__r.Name, 'type' => n.Type__c,
                'body' => n.Body__c, 'revision' => n.Revision__c, 'enteredBySecretary' => n.Entered_By_Secretary__c, 'status' => n.Status__c, 'at' => n.CreatedDate });
        }
        if (privy) {
            for (WCF_Board_Disclosure__c d : [SELECT Id, Item__c, Seat__r.Name, Disclosed_On__c, Disposition__c, Entered_By_Secretary__c
                    FROM WCF_Board_Disclosure__c WHERE Item__c IN :items WITH USER_MODE ORDER BY Disclosed_On__c ASC LIMIT 500]) {
                if (!discl.containsKey(d.Item__c)) discl.put(d.Item__c, new List<Object>());
                discl.get(d.Item__c).add(new Map<String, Object>{ 'id' => d.Id, 'from' => d.Seat__r.Name, 'on' => d.Disclosed_On__c, 'disposition' => d.Disposition__c,
                    'enteredBySecretary' => d.Entered_By_Secretary__c });
            }
        }
        List<Object> rows = new List<Object>();
        for (WCF_Board_Item__c i : items) {
            Map<String, Object> m = new Map<String, Object>{ 'id' => i.Id, 'code' => i.Item_Code__c, 'order' => i.Order__c, 'section' => i.Section__c, 'lane' => i.Lane__c,
                'topic' => i.Topic__c, 'sponsor' => i.Sponsor__c, 'neededBy' => i.Needed_By__c, 'requestedOutcome' => i.Requested_Outcome__c, 'authority' => i.Authority__c,
                'committeeName' => i.Committee_Name__c, 'recommendation' => i.Recommendation__c, 'alternatives' => i.Alternatives__c, 'impact' => i.Impact__c,
                'evidenceUrl' => i.Evidence_Url__c, 'revision' => i.Current_Revision__c, 'reopenedUntil' => i.Reopened_Until__c, 'closesAt' => WCF_Board.closesFor(i, c),
                'pulled' => i.Pulled_From_Consent__c, 'answer' => i.Answer__c, 'answeredOn' => i.Answered_On__c, 'continuesId' => i.Continues_Item__c,
                'continues' => i.Continues_Item__r == null ? null : (i.Continues_Item__r.Cycle__r == null ? '' : i.Continues_Item__r.Cycle__r.Name + ' ') + i.Continues_Item__r.Item_Code__c,
                'fromRequest' => i.From_Request__c != null, 'fromCommittee' => i.From_Committee_Item__c != null,
                'actionPath' => i.Action_Path__c, 'verifiedBy' => i.Verified_By_Name__c, 'verifiedOn' => i.Verified_On__c, 'basis' => i.Verification_Basis__c,
                'recordUrl' => i.Formal_Record_Url__c, 'meetingSummary' => i.Meeting_Summary__c, 'effectiveAt' => i.Effective_At__c, 'disposition' => i.Disposition__c,
                'dispositionRevision' => i.Disposition_Revision__c, 'dispositionBy' => i.Disposition_By__r == null ? null : i.Disposition_By__r.Name,
                'dispositionOn' => i.Disposition_On__c, 'recusals' => i.Recusals__c, 'owner' => i.Owner_If_Approved__r == null ? null : i.Owner_If_Approved__r.Name,
                'ownerId' => i.Owner_If_Approved__c, 'dueOn' => i.Due_On__c, 'completionEvidence' => i.Completion_Evidence__c, 'completedOn' => i.Completed_On__c,
                'carryForwardOn' => i.Carry_Forward_On__c,
                'revisions' => revs.containsKey(i.Id) ? revs.get(i.Id) : new List<Object>(),
                'notes' => notes.containsKey(i.Id) ? notes.get(i.Id) : new List<Object>(),
                'disclosures' => privy ? (discl.containsKey(i.Id) ? discl.get(i.Id) : new List<Object>()) : null };
            rows.add(m);
        }
        out.put('items', rows);
        return out;
    }

    static Map<String, Object> roster() {
        List<Object> seats = new List<Object>();
        for (WCF_Board_Seat__c s : Database.query(SEAT_FIELDS + 'ORDER BY Active__c DESC, Name ASC LIMIT 200', AccessLevel.USER_MODE)) seats.add(seat(s));
        return new Map<String, Object>{ 'asOf' => System.now(), 'seats' => seats };
    }

    static Map<String, Object> seat(WCF_Board_Seat__c s) {
        return new Map<String, Object>{ 'id' => s.Id, 'name' => s.Name, 'seatType' => s.Seat_Type__c, 'voting' => s.Voting__c, 'office' => s.Office__c,
            'committees' => s.Committees__c, 'termStart' => s.Term_Start__c, 'termEnd' => s.Term_End__c, 'active' => s.Active__c,
            'verifiedBy' => s.Verified_By__r == null ? null : s.Verified_By__r.Name, 'verifiedOn' => s.Verified_On__c, 'verifiedBasis' => s.Verified_Basis__c,
            'email' => s.Email__c, 'userId' => s.User__c, 'userName' => s.User__r == null ? null : s.User__r.Name, 'accessVerifiedOn' => s.Access_Verified_On__c };
    }

    static Map<String, Object> register() {
        List<Object> docs = new List<Object>(), execs = new List<Object>(), seats = new List<Object>();
        Map<Id, String> revisionOf = new Map<Id, String>();
        for (WCF_Governance_Doc__c d : Database.query(DOC_FIELDS + 'ORDER BY Code__c ASC LIMIT 300', AccessLevel.USER_MODE)) {
            revisionOf.put(d.Id, d.Revision__c);
            docs.add(new Map<String, Object>{ 'id' => d.Id, 'code' => d.Code__c, 'title' => d.Name, 'kind' => d.Kind__c, 'area' => d.Area__c, 'frequency' => d.Frequency__c,
                'appliesTo' => d.Applies_To__c, 'revision' => d.Revision__c, 'status' => d.Status__c, 'approvingAuthority' => d.Approving_Authority__c,
                'adoptedByItemId' => d.Adopted_By_Item__c, 'adoptedBy' => d.Adopted_By_Item__r == null ? null
                    : (d.Adopted_By_Item__r.Cycle__r == null ? '' : d.Adopted_By_Item__r.Cycle__r.Name + ' ') + d.Adopted_By_Item__r.Item_Code__c,
                'adoptedOn' => d.Adopted_On__c, 'effectiveOn' => d.Effective_On__c, 'nextReviewOn' => d.Next_Review_On__c, 'ownerRole' => d.Owner_Role__c,
                'evidenceUrl' => d.Evidence_Url__c });
        }
        for (WCF_Governance_Execution__c x : Database.query(EXEC_FIELDS + 'ORDER BY CreatedDate ASC LIMIT 3000', AccessLevel.USER_MODE)) {
            execs.add(new Map<String, Object>{ 'id' => x.Id, 'docId' => x.Document__c, 'seatId' => x.Seat__c, 'revision' => x.Revision__c,
                'stale' => revisionOf.get(x.Document__c) != x.Revision__c, 'issuedOn' => x.Issued_On__c, 'receivedOn' => x.Received_On__c, 'reviewed' => x.Reviewed__c,
                'acknowledgedOn' => x.Acknowledged_On__c, 'signature' => x.Signature__c, 'signedOn' => x.Signed_On__c, 'exception' => x.Exception__c,
                'pledge' => x.Pledge_Amount__c, 'followUpOn' => x.Follow_Up_On__c, 'evidenceLocation' => x.Evidence_Location__c,
                'verifiedBy' => x.Verified_By__r == null ? null : x.Verified_By__r.Name, 'verifiedOn' => x.Verified_On__c });
        }
        for (WCF_Board_Seat__c s : Database.query(SEAT_FIELDS + 'WHERE Active__c = true ORDER BY Name ASC LIMIT 200', AccessLevel.USER_MODE)) {
            seats.add(new Map<String, Object>{ 'id' => s.Id, 'name' => s.Name, 'seatType' => s.Seat_Type__c, 'office' => s.Office__c, 'voting' => s.Voting__c });
        }
        return new Map<String, Object>{ 'asOf' => System.now(), 'docs' => docs, 'executions' => execs, 'seats' => seats };
    }

    // =========================== helpers ===========================
    static void assertVisible(Id rid) {
        String o = rid.getSObjectType().getDescribe().getName();
        if (Database.query('SELECT Id FROM ' + o + ' WHERE Id = :rid LIMIT 1', AccessLevel.USER_MODE).isEmpty()) throw new NotFoundException();
    }

    /** Copies the body keys that are present onto the record; a null clears the field. */
    static void apply(SObject rec, Map<String, Object> b, Map<String, String> fields) {
        for (String k : fields.keySet()) {
            if (!b.containsKey(k)) continue;
            String f = fields.get(k).substringBefore(':'), kind = fields.get(k).substringAfter(':');
            Object v = b.get(k);
            if (v == null) { rec.put(f, kind == 'b' ? (Object) false : null); continue; }
            if (kind == 's' || kind == 'u') rec.put(f, str(v));
            else if (kind == 'd') rec.put(f, needDate(v));
            else if (kind == 't') rec.put(f, needDatetime(v));
            else if (kind == 'b') rec.put(f, v == true);
            else if (kind == 'n') rec.put(f, num(v));
            else if (kind == 'i') rec.put(f, needAnyId(v));
        }
    }

    static Date needDate(Object v) {
        String s = v instanceof String ? (String) v : '';
        if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', s)) throw new BadInputException('bad_date');
        try { return Date.valueOf(s); } catch (Exception e) { throw new BadInputException('bad_date'); }
    }
    static Datetime needDatetime(Object v) {
        String s = v instanceof String ? (String) v : '';
        if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', s)) throw new BadInputException('bad_time');
        try { return (Datetime) JSON.deserialize('"' + s + '"', Datetime.class); } catch (Exception e) { throw new BadInputException('bad_time'); }
    }
    static Decimal num(Object o) {
        if (o instanceof Decimal) return (Decimal) o;
        if (o instanceof Integer) return Decimal.valueOf((Integer) o);
        if (o instanceof Long) return Decimal.valueOf((Long) o);
        throw new BadInputException('bad_number');
    }
    static String str(Object o) { return o instanceof String && String.isNotBlank((String) o) ? ((String) o).trim() : null; }
    static Id needAnyId(Object o) {
        String s = o instanceof String ? (String) o : '';
        if (!Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) throw new BadInputException('bad_id');
        try { return Id.valueOf(s); } catch (Exception e) { throw new BadInputException('bad_id'); }
    }
    static Id optId(Object o, Schema.SObjectType t) { return o == null ? null : needId(o, t); }
    static Id needId(Object o, Schema.SObjectType t) {
        Id i = needAnyId(o);
        if (i.getSObjectType() != t) throw new BadInputException('bad_id');
        return i;
    }
    static Id toId(String s, Schema.SObjectType t) {
        try { return String.isBlank(s) ? null : needId(s, t); } catch (BadInputException e) { return null; }
    }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfboard/v1/').removeEnd('/').toLowerCase();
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
