/**
 * WCF_BoardShare: the few board steps that reach past the signed-in user's own record access, each after its own check.
 *  - shareCycles: at issue (and when a director's access is verified later), each roster director whose board-only
 *    access is verified reads that cycle and its items; the staff responder can post answers. Nobody else.
 *  - chairSignOff: the Chair ticks the release check (the trigger allows only the Chair, only on a draft).
 *  - opened: a director's own "packet opened" receipt. A receipt, never assent.
 *  - saved: whether a press already made its note or disclosure. A director can't read the disclosure they made.
 *  - noteStatus: a note belongs to the director who wrote it; the Secretary or responder marks it answered.
 *  - accessCheck / verifyAccess: proves a seat's Salesforce user can open board records only (no staff sections,
 *    no participant or donor data, no admin rights) before the board area is opened to them.
 *  - revokeAccess / unshare: a seat that loses that access, goes to someone else or is no longer active takes its
 *    user's shares with it (WCF_Board.seatAfter).
 */
public without sharing class WCF_BoardShare {
    /** Permission sets a board-only user may hold. */
    static final Set<String> BOARD_SETS = new Set<String>{ 'WCF_Board_Director', 'WCF_Board_Chair', 'WCF_Board_Secretary' };
    /**
     * Records a board-only user must not be able to open: every kind with someone's details, health, money, community words or
     * staff work in it. Those not in this org are skipped. A new kind of record goes here, or on the short list of kinds with
     * nothing private in test/board-access.test.ts, which fails until it is on one of them.
     */
    static final List<String> SENSITIVE = new List<String>{
        // People, programs and what staff write about them.
        'Contact', 'Account', 'Lead', 'Case', 'Campaign', 'Program_Enrollment__c', 'Placement__c', 'Attendance__c', 'Wave_Schedule__c',
        'Zoom_Event__c', 'Makeup_Video__c', 'WCF_Outreach__c', 'Cohort__c', 'WCF_Seat_Offer__c', 'WCF_Program_Removal__c', 'WCF_Class_Note__c',
        'WCF_Class_Record__c', 'WCF_Class_Record_Change__c',
        'WCF_Buddy_Call__c', 'Session_Feedback__c', 'Evaluation__c', 'Incident__c', 'npe4__Relationship__c', 'WCF_Merge__c', 'WCF_Staff_Message__c',
        'WCF_Doctor__c', 'WCF_Doctor_Contact__c', 'WCF_Form_Error__c',
        'WCF_Booking__c', 'WCF_Booking_Kind__c', 'WCF_Booking_Closed__c', 'WCF_Staff_Schedule__c', 'WCF_Staff_Away__c', 'WCF_Staff_Meeting__c',
        // Scores, health and answers.
        'Assessment_Result__c', 'WCF_Assessment__c', 'WCF_Checkin_Draft__c', 'WCF_App_Draft__c', 'WCF_Application_Health__c', 'WCF_Lab_Report__c',
        'WCF_Lab_Line__c', 'WCF_Quiz_Attempt__c', 'WCF_Module_Progress__c', 'WCF_Workbook_Entry__c', 'WCF_Workbook_Faq__c', 'WCF_Form_Time__c',
        // Dogs and the people they go to.
        'Dog__c', 'Litter__c', 'Dog_Follow_Up__c', 'Dog_Behavior_Assessment__c', 'Training_Record__c', 'WCF_Applicant_Dog__c', 'WCF_Reference__c',
        'WCF_Reference_Contact__c', 'WCF_Dog_Heat__c', 'WCF_Feeding_Plan__c', 'WCF_Feeding_Day__c', 'WCF_Dog_Food__c', 'WCF_Dog_Test__c', 'WCF_Dog_DNA__c', 'WCF_Dog_Emergency__c', 'WCF_Handler_Upload__c', 'WCF_Document__c', 'Vaccination_Name__c', 'Medical_Visit__c',
        'WCF_Practice_Session__c', 'WCF_Command_Level__c', 'WCF_Training_Session__c',
        // Community and fitness.
        'WCF_Community_Post__c', 'WCF_Community_Message__c', 'WCF_Community_Conversation__c', 'WCF_Community_Member__c',
        'WCF_Community_Membership__c', 'WCF_Community_Block__c', 'WCF_Community_Report__c', 'WCF_Community_Setting__c', 'WCF_Workout_Log__c',
        'WCF_Lift_Log__c', 'WCF_Member_Workout__c', 'WCF_Challenge_Entry__c', 'WCF_Fitness_Choice__c', 'WCF_Leader_Result__c',
        // Money, donors and volunteers.
        'Opportunity', 'npe01__OppPayment__c', 'npe03__Recurring_Donation__c', 'npsp__Grant_Deadline__c', 'WCF_Donation__c',
        'WCF_Donation_Config__c', 'WCF_Stripe_Event__c', 'WCF_Donor_Thanks__c', 'WCF_Saved_Thanks__c', 'Fee_Waiver_Code__c', 'GW_Volunteers__Volunteer_Hours__c',
        'GW_Volunteers__Volunteer_Job__c', 'GW_Volunteers__Volunteer_Shift__c', 'WCF_Volunteer_Agreement__c', 'WCF_Event_Plan__c',
        'WCF_Event_Guest__c', 'WCF_Event_Table__c', 'WCF_Event_Role__c', 'WCF_Event_Note__c', 'WCF_Event_Check__c', 'WCF_Event_Cost__c',
        'WCF_Event_Income__c', 'WCF_Outreach_Volunteer__c', 'WCF_Volunteer_Task__c', 'WCF_Volunteer_Outreach__c',
        // Staff.
        'WCF_Approval_Request__c', 'WCF_Team_Post__c', 'WCF_Team_Step__c', 'WCF_Team_Read__c', 'WCF_Time_Entry__c', 'WCF_Staff_Cost_Rate__c',
        'WCF_Access_Change__c', 'WCF_Access_Review__c', 'WCF_Alert_Inbox__c', 'WCF_Alert_Recipient__c', 'WCF_Alert_Setting__c',
        'WCF_State_Registration__c', 'WCF_State_Filing__c', 'WCF_Card_Statement__c', 'WCF_Grant_Answer__c',
        'WCF_Class_Invoice__c', 'WCF_Class_Invoice_Line__c', 'WCF_Class_Rate__c', 'WCF_App_Feedback__c',
        'WCF_Roadmap_Item__c', 'WCF_Roadmap_Change__c', 'WCF_Social_Chat__c', 'WCF_Social_Message__c'
    };

    public static void shareCycles(Set<Id> cycleIds) {
        List<WCF_Board_Cycle__c> cycles = [SELECT Id, Responder__c, (SELECT Seat__r.User__c, Seat__r.Active__c, Seat__r.Access_Verified_On__c FROM Recipients__r)
            FROM WCF_Board_Cycle__c WHERE Id IN :cycleIds AND Status__c != 'Draft'];
        Map<Id, List<Id>> items = new Map<Id, List<Id>>();
        for (WCF_Board_Item__c i : [SELECT Id, Cycle__c FROM WCF_Board_Item__c WHERE Cycle__c IN :cycleIds]) {
            if (!items.containsKey(i.Cycle__c)) items.put(i.Cycle__c, new List<Id>());
            items.get(i.Cycle__c).add(i.Id);
        }
        List<SObject> shares = new List<SObject>();
        for (WCF_Board_Cycle__c c : cycles) {
            Map<Id, String> who = new Map<Id, String>();
            for (WCF_Board_Recipient__c r : c.Recipients__r) {
                if (r.Seat__r.User__c != null && r.Seat__r.Active__c == true && r.Seat__r.Access_Verified_On__c != null) who.put(r.Seat__r.User__c, 'Read');
            }
            if (c.Responder__c != null) who.put(c.Responder__c, 'Edit');
            for (Id u : who.keySet()) {
                shares.add(new WCF_Board_Cycle__Share(ParentId = c.Id, UserOrGroupId = u, AccessLevel = 'Read', RowCause = 'Manual'));
                for (Id i : items.containsKey(c.Id) ? items.get(c.Id) : new List<Id>()) {
                    shares.add(new WCF_Board_Item__Share(ParentId = i, UserOrGroupId = u, AccessLevel = who.get(u), RowCause = 'Manual'));
                }
            }
        }
        // Someone who already has access (owner, View All) or is inactive is skipped rather than failing the issue.
        if (!shares.isEmpty()) Database.insert(shares, false);
    }

    public static void chairSignOff(Id cycleId) {
        update new WCF_Board_Cycle__c(Id = cycleId, Chair_Release_OK__c = true);
    }

    public static void opened(Id cycleId, Id seatId) {
        List<WCF_Board_Recipient__c> r = [SELECT Id, Opened_At__c FROM WCF_Board_Recipient__c WHERE Cycle__c = :cycleId AND Seat__c = :seatId LIMIT 1];
        if (r.isEmpty() || r[0].Opened_At__c != null) return;
        Boolean was = WCF_Board.internal;
        WCF_Board.internal = true;
        try { update new WCF_Board_Recipient__c(Id = r[0].Id, Opened_At__c = System.now()); } finally { WCF_Board.internal = was; }
    }

    /** True when this press already made its record. The key starts with the signed-in person's own Id. */
    public static Boolean saved(SObjectType kind, String key) {
        if (key == null) return false;
        return kind == WCF_Board_Note__c.SObjectType ? [SELECT COUNT() FROM WCF_Board_Note__c WHERE Save_Key__c = :key] > 0
            : [SELECT COUNT() FROM WCF_Board_Disclosure__c WHERE Save_Key__c = :key] > 0;
    }

    /** The Secretary or staff responder marks where a director's note stands (the trigger checks the role). */
    public static void noteStatus(Id noteId, String status) {
        update new WCF_Board_Note__c(Id = noteId, Status__c = status);
    }

    /** What stands between this seat's user and board-only access. ok = nothing. */
    public static Map<String, Object> accessCheck(Id seatId) {
        WCF_Board_Seat__c s = [SELECT Id, Active__c, User__c, User__r.Name, User__r.IsActive, User__r.ProfileId, User__r.Profile.Name,
            User__r.Profile.UserLicense.Name FROM WCF_Board_Seat__c WHERE Id = :seatId];
        List<String> problems = new List<String>();
        if (s.Active__c != true) problems.add('The seat is not active.');
        if (s.User__c == null) {
            problems.add('No Salesforce sign-in user is set for this seat.');
            return new Map<String, Object>{ 'ok' => false, 'problems' => problems, 'user' => null, 'license' => null, 'profile' => null };
        }
        if (s.User__r.IsActive != true) problems.add('The Salesforce user is not active.');
        Set<Id> sets = new Set<Id>();
        Boolean director = false;
        for (PermissionSetAssignment a : [SELECT PermissionSetId, PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile
                FROM PermissionSetAssignment WHERE AssigneeId = :s.User__c]) {
            sets.add(a.PermissionSetId);
            if (a.PermissionSet.IsOwnedByProfile) continue;
            if (a.PermissionSet.Name == 'WCF_Board_Director') director = true;
            if (!BOARD_SETS.contains(a.PermissionSet.Name)) problems.add('Also has the permission set "' + a.PermissionSet.Label + '".');
        }
        for (PermissionSet p : [SELECT Id FROM PermissionSet WHERE ProfileId = :s.User__r.ProfileId]) sets.add(p.Id);
        if (!director) problems.add('Does not have the WCF Board Director permission set.');
        for (PermissionSet p : [SELECT Label, IsOwnedByProfile FROM PermissionSet WHERE Id IN :sets AND (PermissionsViewAllData = true OR PermissionsModifyAllData = true)]) {
            problems.add((p.IsOwnedByProfile ? 'The profile' : '"' + p.Label + '"') + ' can see all data.');
        }
        Map<String, Schema.SObjectType> types = Schema.getGlobalDescribe();
        List<String> present = new List<String>();
        for (String o : SENSITIVE) if (types.containsKey(o.toLowerCase())) present.add(o);
        Set<String> readable = new Set<String>();
        for (ObjectPermissions op : [SELECT SobjectType FROM ObjectPermissions WHERE ParentId IN :sets AND PermissionsRead = true AND SobjectType IN :present]) readable.add(op.SobjectType);
        List<String> named = new List<String>(readable);
        named.sort();
        for (String o : named) problems.add('Can open ' + types.get(o.toLowerCase()).getDescribe().getLabelPlural() + '.');
        return new Map<String, Object>{ 'ok' => problems.isEmpty(), 'problems' => problems, 'user' => s.User__r.Name,
            'license' => s.User__r.Profile.UserLicense.Name, 'profile' => s.User__r.Profile.Name };
    }

    /** Records the check passed, then shares the issued cycles this seat is on. Returns the check. */
    public static Map<String, Object> verifyAccess(Id seatId) {
        Map<String, Object> check = accessCheck(seatId);
        if (check.get('ok') != true) return check;
        Boolean was = WCF_Board.accessChecked;
        WCF_Board.accessChecked = true;
        try {
            update new WCF_Board_Seat__c(Id = seatId, Access_Verified_On__c = System.now(), Access_Verified_By__c = UserInfo.getUserId());
        } finally { WCF_Board.accessChecked = was; }
        Set<Id> cycles = new Set<Id>();
        for (WCF_Board_Recipient__c r : [SELECT Cycle__c FROM WCF_Board_Recipient__c WHERE Seat__c = :seatId]) cycles.add(r.Cycle__c);
        shareCycles(cycles);
        return check;
    }

    /** Takes a seat's verified access away (for example when the person leaves). The seat's trigger then takes their shares (unshare). */
    public static void revokeAccess(Id seatId) {
        Boolean was = WCF_Board.accessChecked;
        WCF_Board.accessChecked = true;
        try {
            update new WCF_Board_Seat__c(Id = seatId, Access_Verified_On__c = null, Access_Verified_By__c = null);
        } finally { WCF_Board.accessChecked = was; }
    }

    /**
     * Takes away what shareCycles gave these users, once a seat of theirs has lost its verified access or gone to someone
     * else: the app already keeps them out, and without this Salesforce itself would go on showing them every past review.
     * A review they may still read stays shared: through another seat of theirs that is active and verified, or as its responder.
     */
    public static void unshare(Set<Id> users) {
        users = users.clone();
        users.remove(null);
        if (users.isEmpty()) return;
        Set<String> still = new Set<String>();
        for (WCF_Board_Recipient__c r : [SELECT Cycle__c, Seat__r.User__c FROM WCF_Board_Recipient__c
                WHERE Seat__r.User__c IN :users AND Seat__r.Active__c = true AND Seat__r.Access_Verified_On__c != null]) still.add(r.Seat__r.User__c + ':' + r.Cycle__c);
        for (WCF_Board_Cycle__c c : [SELECT Id, Responder__c FROM WCF_Board_Cycle__c WHERE Responder__c IN :users]) still.add(c.Responder__c + ':' + c.Id);
        List<SObject> gone = new List<SObject>();
        for (WCF_Board_Cycle__Share s : [SELECT Id, ParentId, UserOrGroupId FROM WCF_Board_Cycle__Share WHERE UserOrGroupId IN :users AND RowCause = 'Manual']) {
            if (!still.contains(s.UserOrGroupId + ':' + s.ParentId)) gone.add(s);
        }
        List<WCF_Board_Item__Share> onItems = [SELECT Id, ParentId, UserOrGroupId FROM WCF_Board_Item__Share WHERE UserOrGroupId IN :users AND RowCause = 'Manual'];
        Set<Id> itemIds = new Set<Id>();
        for (WCF_Board_Item__Share s : onItems) itemIds.add(s.ParentId);
        Map<Id, WCF_Board_Item__c> items = new Map<Id, WCF_Board_Item__c>([SELECT Id, Cycle__c FROM WCF_Board_Item__c WHERE Id IN :itemIds]);
        for (WCF_Board_Item__Share s : onItems) {
            WCF_Board_Item__c i = items.get(s.ParentId);
            if (i == null || !still.contains(s.UserOrGroupId + ':' + i.Cycle__c)) gone.add(s);
        }
        if (!gone.isEmpty()) Database.delete(gone, false);
    }
}
