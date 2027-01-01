/**
 * WCF_Board: the rules of WCF's asynchronous board review and governance register, enforced here in Salesforce
 * whichever way a record is changed. Called from the WCF_Board* and WCF_Governance* triggers.
 *
 * From the WCF Asynchronous Board Review template and WCF leadership's Dec 21 2026 review:
 *  - Review is not authorization. Nothing here approves, votes or signs. Closing a window only stops new notes.
 *  - Notes and read receipts are never votes. No response is not consent: deadlines never change an item.
 *  - A disposition (Approved, Not approved, ...) is entered only by the Secretary, only after the cycle is closed,
 *    only with a verified action path (formal meeting or verified written action), who verified it, the basis and
 *    the formal record, and only against the item's current revision. Until then the item is Pending verification.
 *  - A formal disposition is final: a correction is a new item that continues it.
 *  - The Chair's release sign-off covers the packet as it stands: a change to a draft cycle's items needs it again.
 *  - A saved revision is never edited or deleted; a material revision reopens the item and the roster is told.
 *  - Any one director can pull a consent item; nobody can put it back.
 *  - Conflicts: only that one exists and its disposition, never details. Only the Secretary and Chair read them.
 *  - Committee reviews are a separate workflow naming their authority. A committee never records a board approval;
 *    "Recommended to the board" makes a draft board item for the Secretary.
 *  - Governance documents are issued to seats only once adopted by a verified board (or committee) disposition.
 *  - Nothing is deleted once it leaves Draft, outside a sandbox.
 * Errors are short codes (addError) that the app turns into plain words.
 */
public without sharing class WCF_Board {
    public static final String DRAFT = 'Draft', ISSUED = 'Issued', CLOSED = 'Closed';
    public static final Set<String> BOARD_DISP = new Set<String>{ 'Pending formal action', 'Information only', 'Approved', 'Not approved', 'Deferred', 'Withdrawn' };
    public static final Set<String> COMMITTEE_DISP = new Set<String>{ 'Pending formal action', 'Information only', 'Recommended to the board', 'Not recommended',
        'Approved within committee authority', 'Deferred', 'Withdrawn' };
    /** Dispositions that record a formal action and need the verified path. */
    public static final Set<String> FORMAL = new Set<String>{ 'Approved', 'Not approved', 'Recommended to the board', 'Not recommended', 'Approved within committee authority' };
    public static final Set<String> OPEN_ENDED = new Set<String>{ 'Information only', 'Deferred', 'Withdrawn', 'Pending formal action' };
    public static final Set<String> NOTE_TYPES = new Set<String>{ 'Question', 'Clarification', 'Proposed amendment', 'Pull from consent' };

    // Internal paths. Each is switched on only around one change made by this class or WCF_BoardShare.
    public static Boolean internal = false;
    public static Boolean accessChecked = false;
    /** On while WCF_BoardMeetings records what the board decided in a meeting or by written consent: that needs no review cycle first. */
    public static Boolean fromMeeting = false;
    /** The key of the press that is being saved (WCF_SaveOnce). The triggers write it: nobody has access to that field. */
    public static String saveKey;

    /** On while WCF_BoardMeetings saves one thing for the Secretary on their own board pages, where no permission set says who they are: it has read their seat. */
    public static Boolean ownSecretary = false;

    public static Boolean secretary() { return ownSecretary || FeatureManagement.checkPermission('WCF_Board_Secretary'); }
    public static Boolean chair() { return FeatureManagement.checkPermission('WCF_Board_Chair'); }
    public static Boolean responder() { return FeatureManagement.checkPermission('WCF_Board_Responder'); }

    static Boolean changed(SObject n, SObject o, List<String> fields) {
        for (String f : fields) if (n.get(f) != o.get(f)) return true;
        return false;
    }
    static Boolean blank(Object v) { return v == null || (v instanceof String && String.isBlank((String) v)); }

    /** When notes stop for an item: the cycle's close, or later if a material revision reopened it. */
    public static Datetime closesFor(WCF_Board_Item__c i, WCF_Board_Cycle__c c) {
        Datetime t = c == null ? null : c.Closes_At__c;
        if (i.Reopened_Until__c != null && (t == null || i.Reopened_Until__c > t)) t = i.Reopened_Until__c;
        return t;
    }

    // =========================== cycles ===========================
    static final List<String> CYCLE_BRIEF = new List<String>{ 'Name', 'Kind__c', 'Committee__c', 'Authority_Basis__c', 'Chair_Summary__c', 'Responder__c',
        'Check_Version__c', 'Check_Title__c', 'Check_Permissions__c', 'Check_Links__c', 'Check_Legible__c' };
    static final List<String> CYCLE_DATES = new List<String>{ 'Opens_At__c', 'Questions_Due__c', 'Answers_Due__c', 'Closes_At__c' };

    public static void cycleBefore(List<WCF_Board_Cycle__c> rows, Map<Id, WCF_Board_Cycle__c> old) {
        Boolean sec = secretary(), ch = chair();
        Map<Id, Integer> items = new Map<Id, Integer>(), unready = new Map<Id, Integer>(), recipients = new Map<Id, Integer>();
        if (old != null) {
            Set<Id> issuing = new Set<Id>();
            for (WCF_Board_Cycle__c c : rows) if (c.Status__c == ISSUED && old.get(c.Id).Status__c == DRAFT) issuing.add(c.Id);
            if (!issuing.isEmpty()) {
                for (AggregateResult a : [SELECT Cycle__c c, COUNT(Id) n FROM WCF_Board_Item__c WHERE Cycle__c IN :issuing GROUP BY Cycle__c]) items.put((Id) a.get('c'), (Integer) a.get('n'));
                for (AggregateResult a : [SELECT Cycle__c c, COUNT(Id) n FROM WCF_Board_Item__c WHERE Cycle__c IN :issuing
                        AND (Authority__c = 'Verify' OR ((Lane__c = 'Decision' OR Lane__c = 'Proposed consent') AND (Current_Revision__c = null OR Current_Revision__c < 1)))
                        GROUP BY Cycle__c]) unready.put((Id) a.get('c'), (Integer) a.get('n'));
                for (AggregateResult a : [SELECT Cycle__c c, COUNT(Id) n FROM WCF_Board_Recipient__c WHERE Cycle__c IN :issuing GROUP BY Cycle__c]) recipients.put((Id) a.get('c'), (Integer) a.get('n'));
            }
        }
        // Other reviews with the packet ID a new or renamed one asks for.
        Set<String> asked = new Set<String>();
        for (WCF_Board_Cycle__c c : rows) if (c.Name != null && (old == null || old.get(c.Id).Name != c.Name)) asked.add(c.Name);
        List<WCF_Board_Cycle__c> sameName = asked.isEmpty() ? new List<WCF_Board_Cycle__c>() : [SELECT Id, Name FROM WCF_Board_Cycle__c WHERE Name IN :asked LIMIT 200];
        for (WCF_Board_Cycle__c c : rows) {
            WCF_Board_Cycle__c o = old == null ? null : old.get(c.Id);
            if (o == null) {
                if (!sec) { c.addError('secretary_only'); continue; }
                c.Status__c = DRAFT;
                c.Packet_Version__c = 1;
                if (c.Kind__c == null) c.Kind__c = 'Board';
                for (String f : new List<String>{ 'Chair_Release_OK__c', 'Check_Version__c', 'Check_Title__c', 'Check_Permissions__c', 'Check_Links__c', 'Check_Legible__c' }) c.put(f, false);
                for (String f : new List<String>{ 'Packet_Fingerprint__c', 'Packet_File__c', 'Issued_At__c', 'Issued_By__c', 'Closed_At__c', 'Dates_Confirmed_By__c', 'Dates_Confirmed_On__c' }) c.put(f, null);
                String e = cycleShape(c);
                if (e == null && taken(c, sameName)) e = 'packet_id_used';
                if (e != null) c.addError(e);
                continue;
            }
            // The Chair's sign-off is the one change the Chair makes; nobody else can tick it.
            if (c.Chair_Release_OK__c != o.Chair_Release_OK__c) {
                Boolean reset = internal && c.Chair_Release_OK__c != true;
                if (!reset && (!ch || o.Status__c != DRAFT || c.Chair_Release_OK__c != true)) { c.addError('chair_only'); continue; }
            }
            Boolean other = false;
            for (Schema.SObjectField f : Schema.SObjectType.WCF_Board_Cycle__c.fields.getMap().values()) {
                String n = f.getDescribe().getName();
                if (n != 'Chair_Release_OK__c' && n != 'LastModifiedDate' && n != 'LastModifiedById' && n != 'SystemModstamp' && c.get(n) != o.get(n)) other = true;
            }
            if (!other) continue;
            if (!sec) { c.addError('secretary_only'); continue; }
            String e = cycleChange(c, o, items.get(c.Id), unready.get(c.Id), recipients.get(c.Id));
            if (e == null && c.Name != o.Name && taken(c, sameName)) e = 'packet_id_used';
            if (e != null) c.addError(e);
        }
    }

    /** A packet ID names one review: the register and the packets are found by it. */
    static Boolean taken(WCF_Board_Cycle__c c, List<WCF_Board_Cycle__c> others) {
        for (WCF_Board_Cycle__c x : others) if (x.Name == c.Name && x.Id != c.Id) return true;
        return false;
    }

    static String cycleShape(WCF_Board_Cycle__c c) {
        if (String.isBlank(c.Name) || !Pattern.matches('\\d{4}-Q[1-4]-[A-Z]{2}\\d{2}', c.Name)) return 'bad_packet_id';
        if (c.Kind__c == 'Committee' && (String.isBlank(c.Committee__c) || String.isBlank(c.Authority_Basis__c))) return 'committee_authority_required';
        if (c.Kind__c == 'Board') { c.Committee__c = null; c.Authority_Basis__c = null; }
        Datetime prev = null;
        for (String f : CYCLE_DATES) {
            Datetime t = (Datetime) c.get(f);
            if (t == null) continue;
            if (prev != null && t < prev) return 'dates_out_of_order';
            prev = t;
        }
        return null;
    }

    static String cycleChange(WCF_Board_Cycle__c c, WCF_Board_Cycle__c o, Integer items, Integer unready, Integer recipients) {
        Id uid = UserInfo.getUserId();
        if (o.Status__c == DRAFT) {
            if (c.Status__c == CLOSED) return 'bad_change';
            String e = cycleShape(c);
            if (e != null) return e;
            if (changed(c, o, CYCLE_DATES) && c.Dates_Confirmed_On__c == o.Dates_Confirmed_On__c) { c.Dates_Confirmed_On__c = null; c.Dates_Confirmed_By__c = null; }
            else if (c.Dates_Confirmed_On__c != o.Dates_Confirmed_On__c) {
                if (c.Dates_Confirmed_On__c != null) { c.Dates_Confirmed_On__c = System.now(); c.Dates_Confirmed_By__c = uid; } else c.Dates_Confirmed_By__c = null;
            } else if (c.Dates_Confirmed_By__c != o.Dates_Confirmed_By__c) return 'cannot_change';
            // A changed brief needs the release check again.
            if (changed(c, o, new List<String>{ 'Name', 'Kind__c', 'Committee__c', 'Authority_Basis__c', 'Chair_Summary__c' }) || changed(c, o, CYCLE_DATES)) c.Chair_Release_OK__c = false;
            if (c.Status__c == ISSUED) {
                if (c.Check_Version__c != true || c.Check_Title__c != true || c.Check_Permissions__c != true || c.Check_Links__c != true || c.Check_Legible__c != true) return 'release_check_incomplete';
                if (c.Chair_Release_OK__c != true) return 'chair_sign_off_needed';
                if (c.Dates_Confirmed_On__c == null) return 'dates_not_confirmed';
                for (String f : CYCLE_DATES) if (c.get(f) == null) return 'dates_missing';
                if (c.Closes_At__c <= System.now()) return 'closes_in_past';
                if (items == null || items == 0) return 'no_items';
                if (unready != null && unready > 0) return 'items_not_ready';
                if (recipients == null || recipients == 0) return 'no_recipients';
                if (c.Packet_Fingerprint__c == null || !Pattern.matches('[0-9a-f]{64}', c.Packet_Fingerprint__c) || String.isBlank(c.Packet_File__c)) return 'packet_missing';
                c.Issued_At__c = System.now();
                c.Issued_By__c = uid;
            } else if (c.Packet_Fingerprint__c != o.Packet_Fingerprint__c || c.Packet_File__c != o.Packet_File__c) return 'cannot_change';
            if (c.Packet_Version__c != o.Packet_Version__c || c.Issued_At__c != o.Issued_At__c && c.Status__c != ISSUED || c.Closed_At__c != o.Closed_At__c) return 'cannot_change';
            return null;
        }
        if (o.Status__c == ISSUED) {
            if (c.Status__c == DRAFT) return 'bad_change';
            if (changed(c, o, CYCLE_BRIEF) || changed(c, o, new List<String>{ 'Opens_At__c', 'Questions_Due__c', 'Answers_Due__c', 'Dates_Confirmed_On__c',
                    'Dates_Confirmed_By__c', 'Issued_At__c', 'Issued_By__c' })) return 'issued_locked';
            if (c.Closes_At__c != o.Closes_At__c && (c.Closes_At__c == null || c.Closes_At__c < o.Closes_At__c)) return 'close_only_later';
            // A new packet version: a new frozen PDF, never a changed one.
            if (c.Packet_Fingerprint__c != o.Packet_Fingerprint__c || c.Packet_File__c != o.Packet_File__c || c.Packet_Version__c != o.Packet_Version__c) {
                if (c.Packet_Version__c != o.Packet_Version__c + 1 || c.Packet_Fingerprint__c == null || !Pattern.matches('[0-9a-f]{64}', c.Packet_Fingerprint__c)
                        || c.Packet_Fingerprint__c == o.Packet_Fingerprint__c || String.isBlank(c.Packet_File__c) || c.Status__c != ISSUED) return 'cannot_change';
            }
            if (c.Status__c == CLOSED) c.Closed_At__c = System.now();
            else if (c.Closed_At__c != o.Closed_At__c) return 'cannot_change';
            return null;
        }
        // Closed: the record of what was issued stays as it was.
        if (changed(c, o, CYCLE_BRIEF) || changed(c, o, CYCLE_DATES) || c.Status__c != CLOSED
                || changed(c, o, new List<String>{ 'Packet_Fingerprint__c', 'Packet_File__c', 'Packet_Version__c', 'Issued_At__c', 'Issued_By__c', 'Closed_At__c',
                    'Dates_Confirmed_On__c', 'Dates_Confirmed_By__c' })) return 'closed_locked';
        return null;
    }

    public static void cycleDelete(List<WCF_Board_Cycle__c> rows) {
        if (WCF_Approvals.inSandbox()) return;
        for (WCF_Board_Cycle__c c : rows) if (c.Status__c != DRAFT || !secretary()) c.addError('records_are_kept');
    }

    // =========================== items ===========================
    static final List<String> ITEM_BRIEF = new List<String>{ 'Section__c', 'Topic__c', 'Sponsor__c', 'Needed_By__c', 'Requested_Outcome__c', 'Authority__c',
        'Committee_Name__c', 'Recommendation__c', 'Alternatives__c', 'Impact__c', 'Evidence_Url__c', 'Continues_Item__c', 'Order__c', 'Item_Code__c',
        'From_Request__c', 'From_Committee_Item__c' };
    static final List<String> CLOSEOUT = new List<String>{ 'Action_Path__c', 'Verified_By_Name__c', 'Verified_On__c', 'Verification_Basis__c', 'Formal_Record_Url__c',
        'Meeting_Summary__c', 'Effective_At__c', 'Disposition__c', 'Disposition_Revision__c', 'Recusals__c', 'Owner_If_Approved__c', 'Due_On__c', 'Carry_Forward_On__c' };
    /** Once a formal disposition is saved these never change; owner, due date and carry-forward can still be kept up to date. */
    static final List<String> CLOSEOUT_FINAL = new List<String>{ 'Action_Path__c', 'Verified_By_Name__c', 'Verified_On__c', 'Verification_Basis__c',
        'Formal_Record_Url__c', 'Meeting_Summary__c', 'Effective_At__c', 'Disposition__c', 'Disposition_Revision__c', 'Recusals__c' };

    static Map<Id, WCF_Board_Cycle__c> cyclesOf(List<WCF_Board_Item__c> rows, Map<Id, WCF_Board_Item__c> old) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Item__c i : rows) { ids.add(i.Cycle__c); if (old != null) ids.add(old.get(i.Id).Cycle__c); }
        ids.remove(null);
        return new Map<Id, WCF_Board_Cycle__c>([SELECT Id, Name, Kind__c, Status__c, Closes_At__c, Authority_Basis__c, Committee__c, Responder__c
            FROM WCF_Board_Cycle__c WHERE Id IN :ids]);
    }

    public static void itemBefore(List<WCF_Board_Item__c> rows, Map<Id, WCF_Board_Item__c> old) {
        Boolean sec = secretary(), resp = responder();
        Id uid = UserInfo.getUserId();
        Map<Id, WCF_Board_Cycle__c> cycles = cyclesOf(rows, old);
        Map<Id, Integer> nextCode = new Map<Id, Integer>();
        for (WCF_Board_Item__c i : rows) {
            WCF_Board_Item__c o = old == null ? null : old.get(i.Id);
            WCF_Board_Cycle__c c = cycles.get(i.Cycle__c);
            if (o == null) {
                if (!sec && !internal) { i.addError('secretary_only'); continue; }
                if (c != null && c.Status__c != DRAFT) { i.addError('cycle_not_draft'); continue; }
                i.Current_Revision__c = 0;
                i.Pulled_From_Consent__c = false;
                for (String f : CLOSEOUT) i.put(f, null);
                for (String f : new List<String>{ 'Disposition_By__c', 'Disposition_On__c', 'Answer__c', 'Answered_On__c', 'Reopened_Until__c', 'Completion_Evidence__c', 'Completed_On__c' }) i.put(f, null);
                if (i.Lane__c == null) i.Lane__c = 'Decision';
                if (i.Section__c == null) i.Section__c = 'New business';
                if (i.Authority__c == null) i.Authority__c = 'Verify';
                if (i.Authority__c == 'Committee' && String.isBlank(i.Committee_Name__c)) { i.addError('committee_name_required'); continue; }
                if (String.isBlank(i.Topic__c)) { i.addError('topic_required'); continue; }
                if (c != null && String.isBlank(i.Item_Code__c)) i.Item_Code__c = code(c, nextCode);
                continue;
            }
            String e = itemChange(i, o, c, cycles.get(o.Cycle__c), sec, resp, uid, nextCode);
            if (e != null) i.addError(e);
        }
    }

    /** BR-01, BR-02 ... (CR- for committee reviews), the next free number in the cycle. */
    static String code(WCF_Board_Cycle__c c, Map<Id, Integer> nextCode) {
        if (!nextCode.containsKey(c.Id)) {
            Integer most = 0;
            for (WCF_Board_Item__c x : [SELECT Item_Code__c FROM WCF_Board_Item__c WHERE Cycle__c = :c.Id AND Item_Code__c != null]) {
                String d = x.Item_Code__c.substringAfter('-');
                if (d.isNumeric()) most = Math.max(most, Integer.valueOf(d));
            }
            nextCode.put(c.Id, most);
        }
        Integer n = nextCode.get(c.Id) + 1;
        nextCode.put(c.Id, n);
        return (c.Kind__c == 'Committee' ? 'CR-' : 'BR-') + String.valueOf(n).leftPad(2, '0');
    }

    static String itemChange(WCF_Board_Item__c i, WCF_Board_Item__c o, WCF_Board_Cycle__c c, WCF_Board_Cycle__c oc, Boolean sec, Boolean resp, Id uid, Map<Id, Integer> nextCode) {
        // Fields only this class keeps.
        if (!internal && (i.Current_Revision__c != o.Current_Revision__c || i.Disposition_By__c != o.Disposition_By__c || i.Disposition_On__c != o.Disposition_On__c
                || i.Answered_On__c != o.Answered_On__c)) return 'cannot_change';
        if (o.Pulled_From_Consent__c == true && i.Pulled_From_Consent__c != true) return 'pull_is_final';
        if (i.Pulled_From_Consent__c != o.Pulled_From_Consent__c && !internal) return 'cannot_change';
        Boolean lanePull = internal && i.Pulled_From_Consent__c == true && o.Pulled_From_Consent__c != true;

        // Which cycle it sits in: only while both the old and the new cycle are drafts (or none).
        if (i.Cycle__c != o.Cycle__c) {
            if (!sec) return 'secretary_only';
            if ((oc != null && oc.Status__c != DRAFT) || (c != null && c.Status__c != DRAFT)) return 'cycle_not_draft';
            if (c != null) i.Item_Code__c = code(c, nextCode); else i.Item_Code__c = null;
        }
        Boolean isDraft = c == null || c.Status__c == DRAFT;
        if (changed(i, o, ITEM_BRIEF) || (i.Lane__c != o.Lane__c && !lanePull)) {
            if (!sec) return 'secretary_only';
            if (!isDraft && !(i.Cycle__c != o.Cycle__c)) return 'issued_locked';
            if (i.Authority__c == 'Committee' && String.isBlank(i.Committee_Name__c)) return 'committee_name_required';
            if (String.isBlank(i.Topic__c)) return 'topic_required';
        }
        if (i.Answer__c != o.Answer__c) {
            if (!sec && !resp) return 'responder_only';
            if (c == null || c.Status__c == DRAFT) return 'not_issued';
            i.Answered_On__c = String.isBlank(i.Answer__c) ? null : System.now();
        }
        if (i.Reopened_Until__c != o.Reopened_Until__c && !internal) {
            if (!sec) return 'secretary_only';
            if (c == null || c.Status__c == DRAFT || i.Reopened_Until__c == null || i.Reopened_Until__c <= System.now()
                    || (o.Reopened_Until__c != null && i.Reopened_Until__c < o.Reopened_Until__c)) return 'bad_reopen';
        }
        if (changed(i, o, CLOSEOUT)) {
            if (!sec) return 'secretary_only';
            if (fromMeeting ? c != null && c.Status__c == ISSUED : c == null || c.Status__c != CLOSED) return 'cycle_not_closed';
            if (FORMAL.contains(o.Disposition__c) && changed(i, o, CLOSEOUT_FINAL)) return 'decision_is_final';
            String e = closeout(i, c);
            if (e != null) return e;
            if (i.Disposition__c != o.Disposition__c) { i.Disposition_By__c = uid; i.Disposition_On__c = System.now(); }
        }
        if (i.Completion_Evidence__c != o.Completion_Evidence__c || i.Completed_On__c != o.Completed_On__c) {
            if (!sec && i.Owner_If_Approved__c != uid) return 'owner_only';
            if (i.Disposition__c != 'Approved' && i.Disposition__c != 'Approved within committee authority') return 'not_approved';
            if (i.Completed_On__c != null && String.isBlank(i.Completion_Evidence__c)) return 'evidence_required';
        }
        return null;
    }

    /** The Secretary's closeout: what each disposition needs before it can be saved. */
    public static String closeout(WCF_Board_Item__c i, WCF_Board_Cycle__c c) {
        String d = i.Disposition__c;
        if (d == null) return null;
        Boolean committee = c != null && c.Kind__c == 'Committee';
        if (!(committee ? COMMITTEE_DISP : BOARD_DISP).contains(d)) return committee ? 'not_a_committee_disposition' : 'not_a_board_disposition';
        if ((i.Lane__c == 'Information' || i.Lane__c == 'Discussion') && !OPEN_ENDED.contains(d)) return 'lane_cannot_decide';
        if (FORMAL.contains(d)) {
            if (i.Action_Path__c != 'Formal meeting' && i.Action_Path__c != 'Verified written action') return 'action_path_required';
            if (blank(i.Verified_By_Name__c) || i.Verified_On__c == null || blank(i.Verification_Basis__c) || blank(i.Formal_Record_Url__c)) return 'verification_required';
            if (i.Action_Path__c == 'Formal meeting' && blank(i.Meeting_Summary__c)) return 'meeting_summary_required';
            if (i.Action_Path__c == 'Verified written action' && i.Effective_At__c == null) return 'effective_time_required';
            if (i.Current_Revision__c == null || i.Current_Revision__c < 1 || i.Disposition_Revision__c != i.Current_Revision__c) return 'not_current_revision';
            if (committee && String.isBlank(c.Authority_Basis__c)) return 'committee_authority_required';
        }
        if ((d == 'Approved' || d == 'Approved within committee authority') && (i.Owner_If_Approved__c == null || i.Due_On__c == null)) return 'owner_and_due_required';
        if (d == 'Deferred' && i.Carry_Forward_On__c == null) return 'carry_forward_required';
        return null;
    }

    /** The Chair's release sign-off is for the packet as it stands: any change to a draft cycle's items needs it again. */
    static void chairAgain(Set<Id> cycleIds) {
        cycleIds.remove(null);
        if (cycleIds.isEmpty()) return;
        List<WCF_Board_Cycle__c> up = new List<WCF_Board_Cycle__c>();
        for (WCF_Board_Cycle__c c : [SELECT Id FROM WCF_Board_Cycle__c WHERE Id IN :cycleIds AND Status__c = :DRAFT AND Chair_Release_OK__c = true]) {
            up.add(new WCF_Board_Cycle__c(Id = c.Id, Chair_Release_OK__c = false));
        }
        if (up.isEmpty()) return;
        Boolean was = internal;
        internal = true;
        try { update up; } finally { internal = was; }
    }

    public static void itemAfter(List<WCF_Board_Item__c> rows, Map<Id, WCF_Board_Item__c> old) {
        Set<Id> again = new Set<Id>();
        for (WCF_Board_Item__c i : rows) {
            WCF_Board_Item__c o = old == null ? null : old.get(i.Id);
            if (o == null) again.add(i.Cycle__c);
            else if (i.Cycle__c != o.Cycle__c) { again.add(i.Cycle__c); again.add(o.Cycle__c); }
            else if (changed(i, o, ITEM_BRIEF) || i.Lane__c != o.Lane__c) again.add(i.Cycle__c);
        }
        chairAgain(again);
        if (old == null) return;
        Map<Id, WCF_Board_Cycle__c> cycles = cyclesOf(rows, null);
        Map<Id, String> back = new Map<Id, String>();
        List<WCF_Board_Item__c> recommended = new List<WCF_Board_Item__c>();
        for (WCF_Board_Item__c i : rows) {
            WCF_Board_Item__c o = old.get(i.Id);
            if (i.Disposition__c == o.Disposition__c) continue;
            // No decision is coming, so the staff request behind it closes too and can be asked again. Left open, it waited for good.
            if (i.From_Request__c != null && (i.Disposition__c == 'Withdrawn' || i.Disposition__c == 'Information only')) back.put(i.From_Request__c, WCF_Approvals.WITHDRAWN);
            if (!FORMAL.contains(i.Disposition__c)) continue;
            WCF_Board_Cycle__c c = cycles.get(i.Cycle__c);
            // No cycle: a meeting of the board decided it.
            if ((c == null || c.Kind__c == 'Board') && i.From_Request__c != null && (i.Disposition__c == 'Approved' || i.Disposition__c == 'Not approved')) {
                back.put(i.From_Request__c, i.Disposition__c == 'Approved' ? WCF_Approvals.APPROVED : WCF_Approvals.DECLINED);
            }
            if (c != null && c.Kind__c == 'Committee' && i.Disposition__c == 'Recommended to the board') recommended.add(i);
        }
        if (!back.isEmpty()) {
            // Only a request still waiting for the board takes the board's answer.
            List<WCF_Approval_Request__c> reqs = new List<WCF_Approval_Request__c>();
            for (WCF_Approval_Request__c r : [SELECT Id FROM WCF_Approval_Request__c WHERE Id IN :back.keySet() AND Status__c = :WCF_Approvals.BOARD]) {
                reqs.add(new WCF_Approval_Request__c(Id = r.Id, Status__c = back.get(r.Id)));
            }
            Boolean was = WCF_Approvals.fromBoard;
            WCF_Approvals.fromBoard = true;
            try { update reqs; } finally { WCF_Approvals.fromBoard = was; }
        }
        if (!recommended.isEmpty()) toBoard(recommended, cycles);
    }

    /** A committee recommendation becomes a draft board Decision item, with the same exact wording as revision 1. */
    static void toBoard(List<WCF_Board_Item__c> rows, Map<Id, WCF_Board_Cycle__c> cycles) {
        Map<Id, WCF_Board_Revision__c> current = new Map<Id, WCF_Board_Revision__c>();
        for (WCF_Board_Revision__c v : [SELECT Item__c, Version__c, Resolution_Text__c FROM WCF_Board_Revision__c WHERE Item__c IN :rows ORDER BY Version__c ASC]) current.put(v.Item__c, v);
        List<WCF_Board_Item__c> made = new List<WCF_Board_Item__c>();
        for (WCF_Board_Item__c i : rows) {
            WCF_Board_Cycle__c c = cycles.get(i.Cycle__c);
            made.add(new WCF_Board_Item__c(Topic__c = i.Topic__c, Sponsor__c = (c.Committee__c + ' (committee)').left(120), Lane__c = 'Decision', Section__c = 'New business',
                Authority__c = 'Board', Requested_Outcome__c = i.Requested_Outcome__c, Recommendation__c = ('Recommended by the ' + c.Committee__c + ' (' + c.Name + ' '
                + i.Item_Code__c + '). ' + (i.Recommendation__c == null ? '' : i.Recommendation__c)).left(4000), Alternatives__c = i.Alternatives__c, Impact__c = i.Impact__c,
                Evidence_Url__c = i.Evidence_Url__c, From_Committee_Item__c = i.Id, From_Request__c = i.From_Request__c));
        }
        Boolean was = internal;
        internal = true;
        try {
            insert made;
            List<WCF_Board_Revision__c> revs = new List<WCF_Board_Revision__c>();
            for (WCF_Board_Item__c m : made) {
                WCF_Board_Revision__c v = current.get(m.From_Committee_Item__c);
                if (v != null) revs.add(new WCF_Board_Revision__c(Item__c = m.Id, Resolution_Text__c = v.Resolution_Text__c, What_Changed__c = 'Wording as recommended by the committee'));
            }
            if (!revs.isEmpty()) insert revs;
        } finally { internal = was; }
    }

    /** A staff request sent to the board: a draft Decision item waiting for the Secretary's next cycle. Called from WCF_Approvals. */
    public static Id itemFromRequest(WCF_Approval_Request__c r, String note) {
        WCF_Board_Item__c i = new WCF_Board_Item__c(Topic__c = ('Staff request: ' + r.Title__c).left(255), Sponsor__c = 'Staff approvals', Lane__c = 'Decision',
            Section__c = 'New business', Authority__c = 'Board', From_Request__c = r.Id,
            Requested_Outcome__c = (r.Request_Type__c + ': ' + r.Title__c).left(2000),
            Recommendation__c = ('Sent to the board by the approver: ' + note).left(4000), Impact__c = r.Reason__c == null ? null : r.Reason__c.left(4000));
        Boolean was = internal;
        internal = true;
        try { insert i; } finally { internal = was; }
        return i.Id;
    }

    public static void itemDelete(List<WCF_Board_Item__c> rows) {
        if (WCF_Approvals.inSandbox()) return;
        Map<Id, WCF_Board_Cycle__c> cycles = cyclesOf(rows, null);
        for (WCF_Board_Item__c i : rows) {
            WCF_Board_Cycle__c c = cycles.get(i.Cycle__c);
            if (!secretary() || (c != null && c.Status__c != DRAFT) || i.From_Request__c != null || i.From_Committee_Item__c != null) i.addError('records_are_kept');
        }
        Set<Id> again = new Set<Id>();
        for (WCF_Board_Item__c i : rows) again.add(i.Cycle__c);
        chairAgain(again);
    }

    // =========================== revisions ===========================
    public static void revisionBefore(List<WCF_Board_Revision__c> rows) {
        Boolean may = secretary() || responder() || internal;
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Revision__c v : rows) ids.add(v.Item__c);
        Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Current_Revision__c, Disposition__c, Cycle__c, Cycle__r.Status__c
            FROM WCF_Board_Item__c WHERE Id IN :ids]);
        Map<Id, Decimal> nextVersion = new Map<Id, Decimal>();
        for (WCF_Board_Revision__c v : rows) {
            WCF_Board_Item__c i = items.get(v.Item__c);
            if (!may) { v.addError('secretary_only'); continue; }
            if (i == null) { v.addError('not_found'); continue; }
            if (FORMAL.contains(i.Disposition__c)) { v.addError('decision_is_final'); continue; }
            if (String.isBlank(v.Resolution_Text__c)) { v.addError('wording_required'); continue; }
            Boolean wasIssued = i.Cycle__c != null && i.Cycle__r.Status__c != DRAFT;
            if (wasIssued && String.isBlank(v.What_Changed__c)) { v.addError('what_changed_required'); continue; }
            if (wasIssued && v.Material__c == true && String.isBlank(v.Notified__c)) { v.addError('notice_required'); continue; }
            Decimal n = nextVersion.containsKey(i.Id) ? nextVersion.get(i.Id) : (i.Current_Revision__c == null ? 0 : i.Current_Revision__c);
            v.Version__c = n + 1;
            nextVersion.put(i.Id, v.Version__c);
            v.Changed_By__c = UserInfo.getUserId();
            v.Changed_At__c = System.now();
        }
    }

    public static void revisionAfter(List<WCF_Board_Revision__c> rows) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Revision__c v : rows) ids.add(v.Item__c);
        Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Cycle__c, Current_Revision__c, Reopened_Until__c, Cycle__r.Status__c,
            Cycle__r.Closes_At__c FROM WCF_Board_Item__c WHERE Id IN :ids]);
        Map<Id, WCF_Board_Item__c> up = new Map<Id, WCF_Board_Item__c>();
        Set<Id> again = new Set<Id>();
        for (WCF_Board_Revision__c v : rows) {
            WCF_Board_Item__c i = items.get(v.Item__c);
            WCF_Board_Item__c u = up.containsKey(i.Id) ? up.get(i.Id) : new WCF_Board_Item__c(Id = i.Id);
            u.Current_Revision__c = v.Version__c;
            // A material change after issue reopens the item for three days (the Secretary can give longer).
            if (v.Material__c == true && i.Cycle__r != null && i.Cycle__r.Status__c != DRAFT) {
                Datetime until = System.now().addDays(3);
                if (i.Reopened_Until__c == null || i.Reopened_Until__c < until) u.Reopened_Until__c = until;
            }
            up.put(i.Id, u);
            again.add(i.Cycle__c);
        }
        Boolean was = internal;
        internal = true;
        try { update up.values(); } finally { internal = was; }
        chairAgain(again);
    }

    public static void revisionLocked(List<WCF_Board_Revision__c> rows, Boolean deleting) {
        if (deleting && WCF_Approvals.inSandbox()) return;
        if (deleting) {
            Set<Id> ids = new Set<Id>();
            for (WCF_Board_Revision__c v : rows) ids.add(v.Item__c);
            Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Cycle__c, Cycle__r.Status__c FROM WCF_Board_Item__c WHERE Id IN :ids]);
            for (WCF_Board_Revision__c v : rows) {
                WCF_Board_Item__c i = items.get(v.Item__c);
                if (i == null || (i.Cycle__c != null && i.Cycle__r.Status__c == DRAFT && secretary())) continue;
                v.addError('revisions_are_kept');
            }
            return;
        }
        for (WCF_Board_Revision__c v : rows) v.addError('revisions_are_kept');
    }

    // =========================== notes and disclosures ===========================
    /** The signed-in director's own seat on the roster, if board-only access has been verified for it. */
    public static WCF_Board_Seat__c mySeat() {
        List<WCF_Board_Seat__c> s = [SELECT Id, Name, Office__c, Seat_Type__c FROM WCF_Board_Seat__c WHERE User__c = :UserInfo.getUserId() AND Active__c = true
            AND Access_Verified_On__c != null LIMIT 1];
        return s.isEmpty() ? null : s[0];
    }

    static Set<String> recipientKeys(Set<Id> cycleIds) {
        Set<String> keys = new Set<String>();
        for (WCF_Board_Recipient__c r : [SELECT Cycle__c, Seat__c FROM WCF_Board_Recipient__c WHERE Cycle__c IN :cycleIds]) keys.add(r.Cycle__c + ':' + r.Seat__c);
        return keys;
    }

    public static void noteBefore(List<WCF_Board_Note__c> rows, Map<Id, WCF_Board_Note__c> old) {
        Boolean sec = secretary(), resp = responder();
        if (old != null) {
            for (WCF_Board_Note__c n : rows) {
                WCF_Board_Note__c o = old.get(n.Id);
                if (changed(n, o, new List<String>{ 'Item__c', 'Seat__c', 'Type__c', 'Body__c', 'Revision__c', 'Entered_By_Secretary__c', 'Save_Key__c' })) { n.addError('notes_are_kept'); continue; }
                if (n.Status__c != o.Status__c && !sec && !resp) n.addError('responder_only');
                if (n.Status__c == null) n.addError('bad_status');
            }
            return;
        }
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Note__c n : rows) ids.add(n.Item__c);
        Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Lane__c, Current_Revision__c, Reopened_Until__c, Pulled_From_Consent__c, Cycle__c,
            Cycle__r.Status__c, Cycle__r.Closes_At__c, Cycle__r.Opens_At__c FROM WCF_Board_Item__c WHERE Id IN :ids]);
        Set<Id> cycleIds = new Set<Id>();
        for (WCF_Board_Item__c i : items.values()) cycleIds.add(i.Cycle__c);
        Set<String> roster = recipientKeys(cycleIds);
        WCF_Board_Seat__c mine = sec ? null : mySeat();
        for (WCF_Board_Note__c n : rows) {
            WCF_Board_Item__c i = items.get(n.Item__c);
            String e = noteOpen(i);
            if (e == null && !NOTE_TYPES.contains(n.Type__c)) e = 'bad_note_type';
            if (e == null && String.isBlank(n.Body__c)) e = 'note_required';
            if (e == null && n.Type__c == 'Pull from consent' && i.Lane__c != 'Proposed consent' && i.Pulled_From_Consent__c != true) e = 'not_consent';
            if (e == null) {
                if (sec && n.Seat__c != null) n.Entered_By_Secretary__c = true;
                else if (mine != null) { n.Seat__c = mine.Id; n.Entered_By_Secretary__c = false; }
                else e = 'not_on_roster';
            }
            if (e == null && !roster.contains(i.Cycle__c + ':' + n.Seat__c)) e = 'not_on_roster';
            if (e != null) { n.addError(e); continue; }
            n.Revision__c = i.Current_Revision__c;
            n.Status__c = 'Open';
            n.Save_Key__c = saveKey;
        }
    }

    /** Notes are taken while the review window is open for that item. */
    static String noteOpen(WCF_Board_Item__c i) {
        if (i == null || i.Cycle__c == null || i.Cycle__r.Status__c == DRAFT) return 'not_issued';
        Datetime at = System.now();
        if (i.Cycle__r.Opens_At__c != null && at < i.Cycle__r.Opens_At__c) return 'not_open_yet';
        Boolean reopened = i.Reopened_Until__c != null && at <= i.Reopened_Until__c;
        if (i.Cycle__r.Status__c == CLOSED && !reopened) return 'review_closed';
        if (i.Cycle__r.Closes_At__c != null && at > i.Cycle__r.Closes_At__c && !reopened) return 'review_closed';
        return null;
    }

    public static void noteAfter(List<WCF_Board_Note__c> rows) {
        Map<Id, WCF_Board_Item__c> pulls = new Map<Id, WCF_Board_Item__c>();
        for (WCF_Board_Note__c n : rows) if (n.Type__c == 'Pull from consent') pulls.put(n.Item__c, new WCF_Board_Item__c(Id = n.Item__c, Pulled_From_Consent__c = true, Lane__c = 'Decision'));
        if (pulls.isEmpty()) return;
        Boolean was = internal;
        internal = true;
        try { update pulls.values(); } finally { internal = was; }
    }

    public static void disclosureBefore(List<WCF_Board_Disclosure__c> rows, Map<Id, WCF_Board_Disclosure__c> old) {
        Boolean sec = secretary();
        if (old != null) {
            for (WCF_Board_Disclosure__c d : rows) {
                WCF_Board_Disclosure__c o = old.get(d.Id);
                if (changed(d, o, new List<String>{ 'Item__c', 'Seat__c', 'Disclosed_On__c', 'Entered_By_Secretary__c', 'Save_Key__c' })) d.addError('cannot_change');
                else if (d.Disposition__c != o.Disposition__c && !sec) d.addError('secretary_only');
            }
            return;
        }
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Disclosure__c d : rows) ids.add(d.Item__c);
        Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Cycle__c, Cycle__r.Status__c FROM WCF_Board_Item__c WHERE Id IN :ids]);
        Set<Id> cycleIds = new Set<Id>();
        for (WCF_Board_Item__c i : items.values()) cycleIds.add(i.Cycle__c);
        Set<String> roster = recipientKeys(cycleIds);
        WCF_Board_Seat__c mine = sec ? null : mySeat();
        for (WCF_Board_Disclosure__c d : rows) {
            WCF_Board_Item__c i = items.get(d.Item__c);
            if (i == null || i.Cycle__c == null || i.Cycle__r.Status__c == DRAFT) { d.addError('not_issued'); continue; }
            if (sec && d.Seat__c != null) d.Entered_By_Secretary__c = true;
            else if (mine != null) { d.Seat__c = mine.Id; d.Entered_By_Secretary__c = false; }
            else { d.addError('not_on_roster'); continue; }
            if (!roster.contains(i.Cycle__c + ':' + d.Seat__c)) { d.addError('not_on_roster'); continue; }
            d.Disclosed_On__c = System.now();
            d.Save_Key__c = saveKey;
            if (!sec || d.Disposition__c == null) d.Disposition__c = 'Pending';
        }
    }

    // =========================== roster and recipients ===========================
    static final List<String> ROSTER = new List<String>{ 'Name', 'Seat_Type__c', 'Office__c', 'Committees__c', 'Term_Start__c', 'Term_End__c', 'Active__c', 'Verified_Basis__c', 'Email__c', 'User__c', 'Verified_By__c', 'Verified_On__c', 'Voting__c' };
    public static void seatBefore(List<WCF_Board_Seat__c> rows, Map<Id, WCF_Board_Seat__c> old) {
        Boolean sec = secretary();
        for (WCF_Board_Seat__c s : rows) {
            WCF_Board_Seat__c o = old == null ? null : old.get(s.Id);
            // How far a board member has read the chat, or a seat that follows its person's record through a merge. Nothing on the roster itself.
            if (o != null && (internal || WCF_PersonMerge.moving) && !changed(s, o, ROSTER)) continue;
            Boolean accessOnly = o != null && !changed(s, o, ROSTER) && !changed(s, o, new List<String>{ 'Contact__c', 'App_Open__c' });
            if (!sec && !(accessOnly && accessChecked)) { s.addError('secretary_only'); continue; }
            if (s.Seat_Type__c == null) s.Seat_Type__c = 'Director';
            if (s.Office__c == null) s.Office__c = 'None';
            s.Voting__c = s.Seat_Type__c == 'Director';
            if (s.Term_Start__c != null && s.Term_End__c != null && s.Term_End__c < s.Term_Start__c) { s.addError('dates_out_of_order'); continue; }
            if (o == null || s.Verified_Basis__c != o.Verified_Basis__c) {
                s.Verified_By__c = String.isBlank(s.Verified_Basis__c) ? null : UserInfo.getUserId();
                s.Verified_On__c = String.isBlank(s.Verified_Basis__c) ? null : Date.today();
            } else if (s.Verified_By__c != o.Verified_By__c || s.Verified_On__c != o.Verified_On__c) { s.addError('cannot_change'); continue; }
            // Board-only access is checked again whenever the sign-in user changes.
            Boolean accessTouched = o == null ? (s.Access_Verified_On__c != null || s.Access_Verified_By__c != null)
                : (s.Access_Verified_On__c != o.Access_Verified_On__c || s.Access_Verified_By__c != o.Access_Verified_By__c);
            if (accessTouched && !accessChecked) { s.addError('access_check_required'); continue; }
            if (o != null && s.User__c != o.User__c && !accessChecked) { s.Access_Verified_On__c = null; s.Access_Verified_By__c = null; }
            if (s.Active__c != true) { s.Access_Verified_On__c = null; s.Access_Verified_By__c = null; }
            // The board's pages in the app close with the seat, or when it is no longer verified.
            if (s.Active__c != true || s.Verified_On__c == null) s.App_Open__c = false;
        }
    }

    /** A seat that lost its verified access, or went to another sign-in user, takes the old user's shares with it. */
    public static void seatAfter(List<WCF_Board_Seat__c> rows, Map<Id, WCF_Board_Seat__c> old) {
        Set<Id> users = new Set<Id>();
        for (WCF_Board_Seat__c s : rows) {
            WCF_Board_Seat__c o = old.get(s.Id);
            if (o.User__c != null && o.Access_Verified_On__c != null && (s.Access_Verified_On__c == null || s.User__c != o.User__c)) users.add(o.User__c);
        }
        if (!users.isEmpty()) WCF_BoardShare.unshare(users);
    }

    public static void recipientBefore(List<WCF_Board_Recipient__c> rows, Map<Id, WCF_Board_Recipient__c> old) {
        Boolean sec = secretary();
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Recipient__c r : rows) ids.add(r.Cycle__c);
        Map<Id, WCF_Board_Cycle__c> cycles = new Map<Id, WCF_Board_Cycle__c>([SELECT Id, Status__c FROM WCF_Board_Cycle__c WHERE Id IN :ids]);
        for (WCF_Board_Recipient__c r : rows) {
            WCF_Board_Recipient__c o = old == null ? null : old.get(r.Id);
            if (o == null) {
                if (!sec) r.addError('secretary_only');
                else if (cycles.get(r.Cycle__c).Status__c != DRAFT) r.addError('cycle_not_draft');
                continue;
            }
            if (r.Seat__c != o.Seat__c) { r.addError('cannot_change'); continue; }
            Boolean openedOnly = !changed(r, o, new List<String>{ 'Notice_Sent_At__c', 'Access_Issue__c' });
            if (!sec && !(internal && openedOnly)) r.addError('secretary_only');
        }
    }

    public static void keepUnlessDraft(List<SObject> rows) {
        if (WCF_Approvals.inSandbox()) return;
        for (SObject r : rows) r.addError('records_are_kept');
    }

    public static void recipientDelete(List<WCF_Board_Recipient__c> rows) {
        if (WCF_Approvals.inSandbox()) return;
        Set<Id> ids = new Set<Id>();
        for (WCF_Board_Recipient__c r : rows) ids.add(r.Cycle__c);
        Map<Id, WCF_Board_Cycle__c> cycles = new Map<Id, WCF_Board_Cycle__c>([SELECT Id, Status__c FROM WCF_Board_Cycle__c WHERE Id IN :ids]);
        for (WCF_Board_Recipient__c r : rows) if (cycles.get(r.Cycle__c).Status__c != DRAFT || !secretary()) r.addError('records_are_kept');
    }

    // =========================== governance register ===========================
    public static void docBefore(List<WCF_Governance_Doc__c> rows, Map<Id, WCF_Governance_Doc__c> old) {
        if (!secretary()) { for (WCF_Governance_Doc__c d : rows) d.addError('secretary_only'); return; }
        Set<Id> items = new Set<Id>();
        for (WCF_Governance_Doc__c d : rows) if (d.Adopted_By_Item__c != null) items.add(d.Adopted_By_Item__c);
        Map<Id, WCF_Board_Item__c> adopted = new Map<Id, WCF_Board_Item__c>([SELECT Id, Disposition__c, Disposition_Revision__c, Current_Revision__c, Verified_On__c,
            Cycle__r.Kind__c FROM WCF_Board_Item__c WHERE Id IN :items]);
        for (WCF_Governance_Doc__c d : rows) {
            WCF_Governance_Doc__c o = old == null ? null : old.get(d.Id);
            if (String.isBlank(d.Code__c) || !Pattern.matches('(D\\d{2}|S\\d{2}|P-\\d{1,3})', d.Code__c)) { d.addError('bad_code'); continue; }
            if (d.Status__c == null) d.Status__c = 'Draft';
            // A new revision is a new text: it goes back to Draft and needs adopting again.
            if (o != null && d.Revision__c != o.Revision__c && o.Status__c == 'Approved') {
                d.Status__c = 'Draft';
                d.Adopted_By_Item__c = null;
                d.Adopted_On__c = null;
                d.Effective_On__c = null;
            }
            if (d.Status__c == 'Approved') {
                WCF_Board_Item__c i = adopted.get(d.Adopted_By_Item__c);
                Boolean ok = i != null && i.Verified_On__c != null && i.Disposition_Revision__c == i.Current_Revision__c
                    && (i.Disposition__c == 'Approved' || (i.Disposition__c == 'Approved within committee authority' && i.Cycle__r.Kind__c == 'Committee'));
                if (!ok) { d.addError('adoption_not_verified'); continue; }
                if (d.Adopted_On__c == null || d.Effective_On__c == null || String.isBlank(d.Revision__c)) { d.addError('adoption_dates_required'); continue; }
            }
        }
    }

    public static void executionBefore(List<WCF_Governance_Execution__c> rows, Map<Id, WCF_Governance_Execution__c> old) {
        if (!secretary()) { for (WCF_Governance_Execution__c x : rows) x.addError('secretary_only'); return; }
        Set<Id> ids = new Set<Id>();
        for (WCF_Governance_Execution__c x : rows) ids.add(x.Document__c);
        Map<Id, WCF_Governance_Doc__c> docs = new Map<Id, WCF_Governance_Doc__c>([SELECT Id, Code__c, Revision__c, Status__c, Applies_To__c FROM WCF_Governance_Doc__c WHERE Id IN :ids]);
        for (WCF_Governance_Execution__c x : rows) {
            WCF_Governance_Execution__c o = old == null ? null : old.get(x.Id);
            WCF_Governance_Doc__c d = docs.get(x.Document__c);
            if (o == null) {
                if (d.Status__c != 'Approved') { x.addError('not_adopted'); continue; }
                if (d.Applies_To__c == 'Not signed by seats') { x.addError('not_signed_by_seats'); continue; }
                if (x.Seat__c == null) { x.addError('seat_required'); continue; }
                x.Revision__c = d.Revision__c;
                x.Key__c = (String.valueOf(d.Id) + ':' + String.valueOf(x.Seat__c) + ':' + d.Revision__c).left(80);
                if (x.Issued_On__c == null) x.Issued_On__c = Date.today();
                if (x.Signature__c == null) x.Signature__c = 'Not signed';
                x.Verified_By__c = null;
                x.Verified_On__c = null;
            } else if (changed(x, o, new List<String>{ 'Document__c', 'Seat__c', 'Revision__c', 'Key__c' })) { x.addError('cannot_change'); continue; }
            if (x.Signature__c == 'Signed' && x.Signed_On__c == null) { x.addError('signed_date_required'); continue; }
            if (d.Code__c == 'S01' && x.Signature__c == 'Signed' && (x.Pledge_Amount__c == null || x.Pledge_Amount__c < 100000)) { x.addError('pledge_minimum'); continue; }
            if (x.Pledge_Amount__c != null && d.Code__c != 'S01') { x.addError('pledge_s01_only'); continue; }
            if (o != null && x.Verified_On__c != o.Verified_On__c) {
                if (x.Verified_On__c != null) {
                    if (x.Signature__c != 'Signed' && String.isBlank(x.Exception__c)) { x.addError('nothing_to_verify'); continue; }
                    if (String.isBlank(x.Evidence_Location__c)) { x.addError('evidence_required'); continue; }
                    x.Verified_By__c = UserInfo.getUserId();
                } else x.Verified_By__c = null;
            } else if (o != null && x.Verified_By__c != o.Verified_By__c) { x.addError('cannot_change'); continue; }
        }
    }
}
