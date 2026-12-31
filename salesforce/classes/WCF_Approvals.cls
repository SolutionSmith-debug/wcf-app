/**
 * WCF_Approvals: the rules for staff approval requests, enforced here in Salesforce whichever way a record is
 * changed (the web app, the Salesforce screens, data loads). Called from WCF_ApprovalRequestTrigger and
 * WCF_DecisionAuthorityTrigger.
 *
 *  - An admin (WCF_Admins) decides their own request alone, of every kind: no other approver, alternate or second person
 *    (Seth, Dec 31 2026: "We should not need a second approver for admin accounts." "It should cover all requests.").
 *    The request still says who asked and who approved. Anyone else can never approve, refuse or refer their own.
 *  - The decider comes from the Decision Authority table (set by WCF leadership): the approver, or the alternate
 *    when the approver is the one asking and isn't an admin. An empty approver means nobody is named yet and the request waits.
 *  - A row can say any admin may decide instead (Seth, Dec 23 2026: "Any admin should be able to approve"). WCF_Admins
 *    says who that is. Then no approver has to be named, and one admin's decision is enough. A personal-data export can't
 *    be opened that way: someone else's waits for the person named.
 *  - A second qualified person approves as well when the table says so (always, or for exports with clinical data).
 *  - What was asked cannot change after it is sent, so the approver approves exactly that.
 *  - Above the table's amount limit no staff member can approve, an admin's own included: the request is sent to the board, which makes a draft
 *    Decision item for the Secretary. Only a verified board disposition brings it back (WCF_Board sets fromBoard). When the
 *    Secretary records the item as Withdrawn or Information only, the request closes as Withdrawn.
 *  - The person who asked can withdraw a request while it waits. A merge the app carries out can be withdrawn after its
 *    approval as well, until it is done: when a record changed since, that approval no longer fits and they ask again.
 *  - An approval expires; the action is recorded as Done with its evidence before then.
 *  - Payments are not a request type: all payments are final and the app never releases or refunds one.
 *  - Nothing is deleted outside a sandbox.
 * Errors are short codes (addError) that the app turns into plain words.
 */
public without sharing class WCF_Approvals {
    public static final Map<String, String> TYPES = new Map<String, String>{
        'message' => 'Group message', 'claim' => 'Program or marketing claim', 'k9cost' => 'K9 operating cost',
        'export' => 'Personal-data export', 'merge' => 'Record merge', 'system' => 'System change'
    };
    public static final String WAITING = 'Waiting', APPROVED = 'Approved', DECLINED = 'Not approved', BOARD = 'Awaiting board',
        WITHDRAWN = 'Withdrawn', DONE = 'Done';

    /** True only while WCF_Board passes a verified board disposition back to the request it came from. */
    public static Boolean fromBoard = false;

    /** What was asked: fixed once sent. */
    /** The key of the press this insert comes from (WCF_AppApprovals), so pressing Send again after a lost answer finds this request. */
    public static String saveKey;
    static final List<String> CONTENT = new List<String>{ 'Save_Key__c',
        'Request_Type__c', 'Title__c', 'Reason__c', 'Before__c', 'After__c', 'Touches__c', 'Audience__c', 'Purpose__c', 'Scope__c',
        'Delivery__c', 'Clinical_Data__c', 'Evidence__c', 'Recovery_Path__c', 'Amount__c', 'Requested_By__c', 'Requested_On__c', 'Authority__c'
    };
    /** Set only here, by the trigger. */
    static final List<String> STAMPS = new List<String>{
        'First_Approved_By__c', 'First_Approved_On__c', 'Second_Approved_By__c', 'Second_Approved_On__c', 'Decided_By__c', 'Decided_On__c',
        'Expires_On__c', 'Done_On__c', 'Done_By__c', 'Board_Item__c'
    };

    public static String keyOf(String label) {
        for (String k : TYPES.keySet()) if (TYPES.get(k) == label) return k;
        return null;
    }

    static Boolean sandbox;
    public static Boolean inSandbox() {
        if (sandbox == null) sandbox = [SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox;
        return sandbox;
    }

    static Map<Id, WCF_Decision_Authority__c> authorities(Set<Id> ids) {
        return new Map<Id, WCF_Decision_Authority__c>([SELECT Id, Request_Type__c, Approver__c, Alternate__c, Any_Admin__c, Second_Review__c, Second_Approver__c,
            Max_Amount__c, Expires_After_Days__c, Active__c FROM WCF_Decision_Authority__c WHERE Id IN :ids]);
    }

    public static Boolean needsSecond(WCF_Decision_Authority__c a, WCF_Approval_Request__c r) {
        if (a.Second_Review__c != 'Always' && !(a.Second_Review__c == 'If clinical data' && r.Clinical_Data__c == true)) return false;
        // One that already has its first yes and still waits for the second (asked before this rule) is finished the way it began.
        if (r.Status__c == WAITING && r.First_Approved_By__c != null) return true;
        return !WCF_Admins.has(r.Requested_By__c);
    }

    /** Who is named for the approver's part: the approver, or the alternate when the approver is the one asking. */
    static Id decider(WCF_Decision_Authority__c a, Id requester) {
        return a.Approver__c != null && a.Approver__c == requester ? a.Alternate__c : a.Approver__c;
    }

    /** May this person give the approver's part: the one named, or any admin when the row says so. The one who asked only as an admin. */
    public static Boolean decides(WCF_Decision_Authority__c a, Id requester, Id uid) {
        if (a == null || uid == null) return false;
        if (uid == requester) return WCF_Admins.has(uid);
        return decider(a, requester) == uid || (a.Any_Admin__c == true && WCF_Admins.has(uid));
    }

    /** Why nobody can finish this request yet, or null. */
    public static String blocked(WCF_Decision_Authority__c a, WCF_Approval_Request__c r) {
        if (a == null) return 'type_not_open';
        if (decider(a, r.Requested_By__c) == null && !WCF_Admins.has(r.Requested_By__c)) {
            if (a.Any_Admin__c == true) { if (!WCF_Admins.besides(r.Requested_By__c)) return 'no_other_admin'; }
            else return a.Approver__c == null ? 'approver_not_named' : 'alternate_not_named';
        }
        if (needsSecond(a, r) && a.Second_Approver__c == null) return 'second_not_named';
        if (needsSecond(a, r) && a.Second_Approver__c == r.Requested_By__c) return 'second_is_requester';
        return null;
    }

    public static Boolean overLimit(WCF_Decision_Authority__c a, WCF_Approval_Request__c r) {
        return a.Max_Amount__c != null && r.Amount__c != null && r.Amount__c > a.Max_Amount__c;
    }

    /** What part this user can take in deciding it right now: 'approver', 'second' or null. */
    public static String partFor(WCF_Decision_Authority__c a, WCF_Approval_Request__c r, Id uid) {
        if (a == null) return null;
        Boolean decides = decides(a, r.Requested_By__c, uid);
        // The named second person's part comes first, even when any admin may give the other one: otherwise their yes could
        // land as the approver's, and nobody would be left to give theirs.
        if (needsSecond(a, r) && a.Second_Approver__c == uid && uid != r.Requested_By__c && r.Second_Approved_By__c == null && r.First_Approved_By__c != uid) return 'second';
        // Someone who already gave their part can still refuse or refer it.
        if (decides) return 'approver';
        return null;
    }

    /** Is this user's own yes still needed? Someone who gave theirs, or whose part another admin gave, can only refuse or refer it. */
    public static Boolean needsYes(String part, WCF_Approval_Request__c r, Id uid) {
        if (part == null || r.First_Approved_By__c == uid || r.Second_Approved_By__c == uid) return false;
        return part == 'second' || r.First_Approved_By__c == null;
    }

    static Boolean blank(Object v) { return v == null || (v instanceof String && String.isBlank((String) v)); }

    /** The fields each kind of request must show before it can be sent. */
    public static String missing(WCF_Approval_Request__c r) {
        String k = keyOf(r.Request_Type__c);
        if (k == null) return 'bad_type';
        if (String.isBlank(r.Title__c) || String.isBlank(r.Reason__c)) return 'missing_fields';
        Map<String, List<String>> need = new Map<String, List<String>>{
            'message' => new List<String>{ 'After__c', 'Audience__c', 'Touches__c' },
            'claim' => new List<String>{ 'After__c', 'Evidence__c', 'Audience__c' },
            'k9cost' => new List<String>{ 'Amount__c' },
            'export' => new List<String>{ 'Purpose__c', 'Scope__c', 'Audience__c', 'Delivery__c', 'Touches__c' },
            'merge' => new List<String>{ 'Before__c', 'After__c', 'Evidence__c', 'Recovery_Path__c', 'Touches__c' },
            'system' => new List<String>{ 'Before__c', 'After__c', 'Recovery_Path__c' }
        };
        for (String f : need.get(k)) if (blank(r.get(f))) return 'missing_fields';
        if (r.Amount__c != null && r.Amount__c <= 0) return 'bad_amount';
        if (r.Touches__c != null && r.Touches__c < 0) return 'bad_count';
        return null;
    }

    // =========================== triggers ===========================
    public static void beforeInsert(List<WCF_Approval_Request__c> rows) {
        Map<String, WCF_Decision_Authority__c> active = new Map<String, WCF_Decision_Authority__c>();
        for (WCF_Decision_Authority__c a : [SELECT Id, Request_Type__c FROM WCF_Decision_Authority__c WHERE Active__c = true]) active.put(a.Request_Type__c, a);
        for (WCF_Approval_Request__c r : rows) {
            String why = missing(r);
            if (why != null) { r.addError(why); continue; }
            WCF_Decision_Authority__c a = active.get(r.Request_Type__c);
            if (a == null) { r.addError('type_not_open'); continue; }
            r.Authority__c = a.Id;
            r.Requested_By__c = UserInfo.getUserId();
            r.Requested_On__c = System.now();
            r.Status__c = WAITING;
            r.Save_Key__c = saveKey;
            for (String f : STAMPS) r.put(f, null);
            r.Decision_Note__c = null;
            r.Done_Evidence__c = null;
        }
    }

    public static void afterInsert(List<WCF_Approval_Request__c> rows) {
        share(rows);
    }

    /** Lets the people who may decide see and act on the request (it is private to the person who asked). */
    public static void share(List<WCF_Approval_Request__c> rows) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Approval_Request__c r : rows) ids.add(r.Authority__c);
        Map<Id, WCF_Decision_Authority__c> auth = authorities(ids);
        List<WCF_Approval_Request__Share> shares = new List<WCF_Approval_Request__Share>();
        for (WCF_Approval_Request__c r : rows) {
            WCF_Decision_Authority__c a = auth.get(r.Authority__c);
            if (a == null) continue;
            Set<Id> who = new Set<Id>{ a.Approver__c, a.Alternate__c, a.Second_Approver__c };
            if (a.Any_Admin__c == true) who.addAll(WCF_Admins.all());
            for (Id u : who) {
                if (u != null && u != r.OwnerId) shares.add(new WCF_Approval_Request__Share(ParentId = r.Id, UserOrGroupId = u, AccessLevel = 'Edit', RowCause = 'Manual'));
            }
        }
        // A user who already has access (or is inactive) is skipped rather than failing the save.
        if (!shares.isEmpty()) Database.insert(shares, false);
    }

    /** Someone who became an admin after a request was sent gets it the next time they look at what is waiting for them. */
    public static void catchUp() {
        Id me = UserInfo.getUserId();
        if (!WCF_Admins.me()) return;
        List<String> open = new List<String>{ WAITING, APPROVED, BOARD };
        Map<Id, WCF_Approval_Request__c> found = new Map<Id, WCF_Approval_Request__c>([SELECT Id FROM WCF_Approval_Request__c
            WHERE Authority__r.Any_Admin__c = true AND Status__c IN :open AND OwnerId != :me ORDER BY Requested_On__c DESC LIMIT 500]);
        if (found.isEmpty()) return;
        Set<Id> missing = found.keySet().clone();
        for (WCF_Approval_Request__Share s : [SELECT ParentId FROM WCF_Approval_Request__Share WHERE ParentId IN :found.keySet() AND UserOrGroupId = :me]) missing.remove(s.ParentId);
        List<WCF_Approval_Request__Share> shares = new List<WCF_Approval_Request__Share>();
        for (Id r : missing) shares.add(new WCF_Approval_Request__Share(ParentId = r, UserOrGroupId = me, AccessLevel = 'Edit', RowCause = 'Manual'));
        if (!shares.isEmpty()) Database.insert(shares, false);
    }

    public static void beforeUpdate(List<WCF_Approval_Request__c> rows, Map<Id, WCF_Approval_Request__c> old) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Approval_Request__c r : rows) ids.add(r.Authority__c);
        Map<Id, WCF_Decision_Authority__c> auth = authorities(ids);
        Id uid = UserInfo.getUserId();
        for (WCF_Approval_Request__c r : rows) {
            WCF_Approval_Request__c o = old.get(r.Id);
            Boolean bad = false;
            for (String f : CONTENT) if (r.get(f) != o.get(f)) bad = true;
            for (String f : STAMPS) if (r.get(f) != o.get(f)) bad = true;
            if (bad) { r.addError('cannot_change'); continue; }
            if (r.Status__c == o.Status__c) {
                if (r.Decision_Note__c != o.Decision_Note__c || r.Done_Evidence__c != o.Done_Evidence__c) r.addError('cannot_change');
                continue;
            }
            WCF_Decision_Authority__c a = auth.get(r.Authority__c);
            String err = change(r, o, a, uid);
            if (err != null) r.addError(err);
        }
    }

    static String change(WCF_Approval_Request__c r, WCF_Approval_Request__c o, WCF_Decision_Authority__c a, Id uid) {
        Boolean requester = uid == o.Requested_By__c;
        if (o.Status__c == WAITING) {
            if (r.Status__c == WITHDRAWN) return requester ? null : 'not_yours';
            if (r.Status__c != APPROVED && r.Status__c != DECLINED && r.Status__c != BOARD) return 'bad_change';
            if (a == null) return 'type_not_open';
            if (requester && !decides(a, o.Requested_By__c, uid)) return 'own_request';
            String part = partFor(a, o, uid);
            if (part == null) return 'not_approver';
            // Nobody decides on their own participant record, admin or not.
            if (keyOf(o.Request_Type__c) == 'merge' && WCF_PersonMerge.isAboutMe(o.Id)) return 'own_record';
            if (r.Status__c == DECLINED || r.Status__c == BOARD) {
                if (String.isBlank(r.Decision_Note__c)) return 'note_required';
                if (r.Status__c == BOARD && !decides(a, o.Requested_By__c, uid)) return 'not_approver';
                if (r.Status__c == BOARD) r.Board_Item__c = WCF_Board.itemFromRequest(o, r.Decision_Note__c);
                stampDecision(r, uid);
                return null;
            }
            // Approved: this user's part, then the request is approved once every part is in.
            String why = blocked(a, o);
            if (why != null) return why;
            if (overLimit(a, o)) return 'over_limit';
            if (part == 'approver') {
                if (o.First_Approved_By__c != null) return 'already_approved';
                if (o.Second_Approved_By__c == uid) return 'same_person';
                r.First_Approved_By__c = uid;
                r.First_Approved_On__c = System.now();
            } else {
                if (o.Second_Approved_By__c != null) return 'already_approved';
                if (o.First_Approved_By__c == uid) return 'same_person';
                r.Second_Approved_By__c = uid;
                r.Second_Approved_On__c = System.now();
            }
            Boolean complete = r.First_Approved_By__c != null && (!needsSecond(a, o) || r.Second_Approved_By__c != null);
            if (!complete) {
                r.Status__c = WAITING;
                return null;
            }
            stampDecision(r, uid);
            Integer days = a.Expires_After_Days__c == null ? 14 : a.Expires_After_Days__c.intValue();
            r.Expires_On__c = Date.today().addDays(days);
            return null;
        }
        if (o.Status__c == BOARD) {
            if (!fromBoard || (r.Status__c != APPROVED && r.Status__c != DECLINED && r.Status__c != WITHDRAWN)) return 'awaiting_board';
            stampDecision(r, uid);
            if (r.Status__c == APPROVED) r.Expires_On__c = Date.today().addDays(a == null || a.Expires_After_Days__c == null ? 14 : a.Expires_After_Days__c.intValue());
            return null;
        }
        // An approved merge that hasn't run: once it has, its request is Done, so this can't take back a merge.
        if (o.Status__c == APPROVED && r.Status__c == WITHDRAWN) {
            if (!requester) return 'not_yours';
            return keyOf(o.Request_Type__c) == 'merge' && WCF_PersonMerge.ownsRequest(o.Id) ? null : 'bad_change';
        }
        if (o.Status__c == APPROVED && r.Status__c == DONE) {
            if (!requester && !decides(a, o.Requested_By__c, uid)) return 'not_yours';
            if (o.Expires_On__c != null && o.Expires_On__c < Date.today()) return 'expired';
            if (String.isBlank(r.Done_Evidence__c)) return 'evidence_required';
            // A merge asked for on the merge page is done by merging (WCF_PersonMerge), never by saying so.
            if (!WCF_PersonMerge.moving && keyOf(o.Request_Type__c) == 'merge' && WCF_PersonMerge.ownsRequest(o.Id)) return 'merge_page';
            r.Done_On__c = System.now();
            r.Done_By__c = uid;
            return null;
        }
        return 'bad_change';
    }

    static void stampDecision(WCF_Approval_Request__c r, Id uid) {
        r.Decided_By__c = uid;
        r.Decided_On__c = System.now();
    }

    public static void beforeDelete(List<WCF_Approval_Request__c> rows) {
        if (inSandbox()) return;
        for (WCF_Approval_Request__c r : rows) r.addError('records_are_kept');
    }

    // ---- Decision Authority ----
    public static void authorityBefore(List<WCF_Decision_Authority__c> rows) {
        for (WCF_Decision_Authority__c a : rows) {
            a.Type_Key__c = a.Active__c == true ? a.Request_Type__c : null;
            if (a.Second_Review__c == null) a.Second_Review__c = 'Never';
            // Data that has left WCF can't be pulled back: only a person named for it decides (Seth, Dec 23 2026).
            if (a.Any_Admin__c == true && keyOf(a.Request_Type__c) == 'export') a.addError('named_only');
            // Two parts need two people: the second person can't also be the approver or the alternate.
            if (a.Second_Review__c != 'Never' && a.Second_Approver__c != null && (a.Second_Approver__c == a.Approver__c || a.Second_Approver__c == a.Alternate__c)) a.addError('second_same_person');
            if (a.Expires_After_Days__c != null && (a.Expires_After_Days__c < 1 || a.Expires_After_Days__c > 365)) a.addError('bad_days');
            if (a.Max_Amount__c != null && a.Max_Amount__c < 0) a.addError('bad_amount');
        }
    }

    /** A newly named approver, alternate or second reviewer gets the requests already waiting. So does every admin when the row is opened to them. */
    public static void authorityAfter(List<WCF_Decision_Authority__c> rows, Map<Id, WCF_Decision_Authority__c> old) {
        Set<Id> changed = new Set<Id>();
        for (WCF_Decision_Authority__c a : rows) {
            WCF_Decision_Authority__c o = old.get(a.Id);
            if (a.Approver__c != o.Approver__c || a.Alternate__c != o.Alternate__c || a.Second_Approver__c != o.Second_Approver__c || a.Any_Admin__c != o.Any_Admin__c) changed.add(a.Id);
        }
        if (changed.isEmpty()) return;
        share([SELECT Id, OwnerId, Authority__c FROM WCF_Approval_Request__c WHERE Authority__c IN :changed AND Status__c = :WAITING LIMIT 2000]);
    }
}
