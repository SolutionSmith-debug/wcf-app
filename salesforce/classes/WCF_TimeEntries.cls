/**
 * WCF_TimeEntries: the rules for Time Entries (WCF_Time_Entry__c), however they are saved (the web app's My time page,
 * or Salesforce itself). Called by the WCF_TimeEntryTrigger trigger; WCF_AppTime checks the same rules first so the app
 * can say plainly what was wrong.
 *
 *  - Function is the Form 990 Part IX group (Program services, Management and general, Fundraising). It follows
 *    Activity and Program and is never typed.
 *  - Minutes: a whole number from 1 to 960 (16 hours), except while a timer is still running (Started At, no Minutes).
 *  - One running timer per person.
 *  - No day after today (Eastern time).
 *  - Staff add, change or delete their own entries for LOCK_DAYS days after the day worked. After that only a super admin
 *    (custom permission WCF_Spending_Admin, from the WCF Spending Admin permission set) can. Stopping or deleting a
 *    timer that was left running is always allowed.
 *
 * Keep ACTIVITIES, PROGRAMS and functionOf in step with the app (src/lib/time.ts) and the Activity__c and Program__c
 * picklists.
 */
public with sharing class WCF_TimeEntries {
    public static final Integer LOCK_DAYS = 14;
    public static final Integer MAX_MINUTES = 960;
    public static final String ADMIN_PERMISSION = 'WCF_Spending_Admin';

    public static final String FN_PROGRAM = 'Program services';
    public static final String FN_MANAGEMENT = 'Management and general';
    public static final String FN_FUNDRAISING = 'Fundraising';

    public static final String OUTREACH = 'Outreach and follow-up';
    public static final List<String> ACTIVITIES = new List<String>{
        OUTREACH, 'Intake and applications', 'Classes and sessions', 'Dog training and placements', 'Community and events',
        'Donors and fundraising', 'Grants', 'Administration and finance', 'Board and governance', 'Systems and technology',
        'Staff training and meetings', 'Other'
    };
    public static final String GENERAL = 'General';
    public static final List<String> PROGRAMS = new List<String>{ 'Resiliency', 'Service Dog', 'Community', GENERAL };

    public static final String LOCKED_MESSAGE = 'Time Entries older than ' + LOCK_DAYS + ' days can only be changed by a super admin.';
    public static final String RUNNING_MESSAGE = 'A timer is already running for this person. Stop it first.';

    static final Set<String> FUNDRAISING = new Set<String>{ 'Donors and fundraising', 'Grants' };
    static final Set<String> MANAGEMENT = new Set<String>{ 'Administration and finance', 'Board and governance', 'Systems and technology' };
    /** Activities whose group depends on the program: for one program they are program work, for all of WCF they are management. */
    static final Set<String> FOLLOWS_PROGRAM = new Set<String>{ 'Staff training and meetings', 'Other' };

    public static String functionOf(String activity, String program) {
        if (FUNDRAISING.contains(activity)) return FN_FUNDRAISING;
        if (MANAGEMENT.contains(activity)) return FN_MANAGEMENT;
        if (FOLLOWS_PROGRAM.contains(activity)) return String.isBlank(program) || program == GENERAL ? FN_MANAGEMENT : FN_PROGRAM;
        return FN_PROGRAM;
    }

    /** Today in Eastern time (WCF's working day), not the server's UTC date. */
    public static Date todayEt() {
        return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York'));
    }

    static Id adminFor;
    static Boolean adminCache;
    /** Whether the running user is a super admin for spending. Remembered per user for the transaction. */
    public static Boolean isAdmin() {
        if (adminFor != UserInfo.getUserId()) {
            adminFor = UserInfo.getUserId();
            adminCache = FeatureManagement.checkPermission(ADMIN_PERMISSION);
        }
        return adminCache;
    }

    /** True when only a super admin may change an entry for this day. */
    public static Boolean locked(Date workedOn) {
        return workedOn != null && workedOn < todayEt().addDays(-LOCK_DAYS);
    }

    public static Boolean running(WCF_Time_Entry__c t) {
        return t.Started_At__c != null && t.Minutes__c == null;
    }

    /** The press of Save the app is adding time for (WCF_SaveOnce.key). Put on the new record here, because staff have no access to the field. */
    public static String pressKey;

    public static void beforeSave(List<WCF_Time_Entry__c> rows, Map<Id, WCF_Time_Entry__c> old) {
        if (WCF_PersonMerge.moving) return;   // two records of one person merged or taken apart again: only who it is about changes
        if (old == null && pressKey != null && rows.size() == 1) rows[0].Save_Key__c = pressKey;
        Date today = todayEt();
        Set<Id> startingFor = new Set<Id>();
        for (WCF_Time_Entry__c t : rows) {
            WCF_Time_Entry__c was = old == null ? null : old.get(t.Id);
            // Stopping a timer left running, on the day it started, is always allowed.
            Boolean wasRunning = was != null && running(was) && was.Worked_On__c == t.Worked_On__c;
            if (t.Worked_On__c == null) { t.Worked_On__c.addError('Pick the day the work was done.'); continue; }
            if (t.Worked_On__c > today) t.Worked_On__c.addError('The day worked can\'t be after today.');
            if (!wasRunning && !isAdmin() && (locked(t.Worked_On__c) || (was != null && locked(was.Worked_On__c)))) t.addError(LOCKED_MESSAGE);
            if (!running(t) && (t.Minutes__c == null || t.Minutes__c < 1 || t.Minutes__c > MAX_MINUTES)) {
                t.Minutes__c.addError('Minutes must be from 1 to ' + MAX_MINUTES + '.');
            }
            if (!ACTIVITIES.contains(t.Activity__c) || !PROGRAMS.contains(t.Program__c)) t.addError('Pick an activity and a program.');
            t.Function__c = functionOf(t.Activity__c, t.Program__c);
            if (running(t) && !wasRunning) startingFor.add(t.OwnerId);
        }
        if (startingFor.isEmpty()) return;
        Set<Id> busy = new Set<Id>();
        Set<Id> mine = new Set<Id>();
        for (WCF_Time_Entry__c t : rows) if (t.Id != null) mine.add(t.Id);
        for (WCF_Time_Entry__c t : [SELECT OwnerId FROM WCF_Time_Entry__c WHERE OwnerId IN :startingFor AND Minutes__c = null
                                    AND Started_At__c != null AND Id NOT IN :mine]) busy.add(t.OwnerId);
        Set<Id> seen = new Set<Id>();
        for (WCF_Time_Entry__c t : rows) {
            if (!running(t)) continue;
            if (busy.contains(t.OwnerId) || seen.contains(t.OwnerId)) t.addError(RUNNING_MESSAGE);
            seen.add(t.OwnerId);
        }
    }

    public static void beforeDelete(List<WCF_Time_Entry__c> rows) {
        if (isAdmin()) return;
        for (WCF_Time_Entry__c t : rows) if (!running(t) && locked(t.Worked_On__c)) t.addError(LOCKED_MESSAGE);
    }
}
