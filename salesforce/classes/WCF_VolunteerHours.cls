/**
 * WCF_VolunteerHours: the rules for volunteer work outside an event (Seth and A.J., Dec 23 2026: people doing marketing,
 * or helping from their own office, "need to just log their time and submit that to their office", and WCF approves it).
 * Shared by WCF_MemberHours (the volunteer's side) and WCF_AppHours (staff), which check who is asking before they call it.
 *
 * Built on Volunteers for Salesforce (V4S), so approved work counts wherever volunteer hours already count. An entry is a
 * Volunteer Hours record with Work_Kind__c filled in, on one standing campaign that is not an event:
 *   Prospect  = waiting for WCF. Counts nowhere: every total reads Completed (or a check-in) only
 *   Completed = approved
 *   Canceled  = WCF didn't count it
 * V4S puts everyone with hours on the campaign's member list. That is taken off again here, so nobody's work shows as
 * an event sign-up in the community relations reports, on Event sign-ups or on their record.
 *
 * Without sharing, because the standing campaign belongs to nobody in particular. It never decides who may do what.
 */
public without sharing class WCF_VolunteerHours {
    public static final String STANDING = 'Volunteer work outside events';
    public static final String WAITING = 'Prospect', APPROVED = 'Completed', NOT_COUNTED = 'Canceled';
    /** Check_In_Method__c: Logged by the volunteer, or Entered by staff. */
    public static final String LOGGED = 'Logged', ENTERED = 'Entered';
    /** How far back a day can be: a year for the volunteer, and longer for staff, who may get to an entry weeks later. */
    public static final Integer BACK_DAYS = 365, STAFF_BACK_DAYS = 455;
    public static final Integer MAX_APPROVED = 1000;

    public class Entry {
        public Date onDay;
        public Decimal hours;
        public String kind, place, details;
    }
    /** Why an entry can't be used: a code the app has words for. */
    public class BadEntryException extends Exception {}

    /** The entry in a request, every part checked. */
    public static Entry read(Map<String, Object> body, Integer backDays) {
        Date today = WCF_AppApi.todayEt();
        Entry e = new Entry();
        e.onDay = WCF_AppEvents.toDay(body.get('day'));
        if (e.onDay == null || e.onDay > today || e.onDay < today.addDays(-backDays)) throw new BadEntryException('bad_day');
        e.hours = WCF_AppEvents.toHours(body.get('hours'));
        if (e.hours == null) throw new BadEntryException('bad_hours');
        e.kind = choice(GW_Volunteers__Volunteer_Hours__c.Work_Kind__c, body.get('kind'));
        if (e.kind == null) throw new BadEntryException('bad_kind');
        e.place = choice(GW_Volunteers__Volunteer_Hours__c.Work_Place__c, body.get('place'));
        if (e.place == null) throw new BadEntryException('bad_place');
        e.details = WCF_AppEvents.clean(body.get('details'), 255);
        if (e.details == null || e.details.length() < 3) throw new BadEntryException('bad_details');
        return e;
    }
    static String choice(Schema.SObjectField f, Object value) {
        for (Schema.PicklistEntry p : f.getDescribe().getPicklistValues()) if (p.isActive() && value instanceof String && p.getValue().equals((String) value)) return p.getValue();
        return null;
    }

    /** The same work already on their record: waiting or approved. exceptId = the entry being decided. */
    public static Boolean isDuplicate(Id person, Entry e, Id exceptId) {
        return ![SELECT Id FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :person AND Id != :exceptId
            AND GW_Volunteers__Status__c IN (:WAITING, :APPROVED) AND GW_Volunteers__Start_Date__c = :e.onDay AND GW_Volunteers__Hours_Worked__c = :e.hours
            AND Work_Kind__c = :e.kind AND Work_Details__c = :e.details LIMIT 1].isEmpty();
    }

    /** What the volunteer sent. It waits. */
    public static void log(Id person, Entry e) {
        GW_Volunteers__Volunteer_Hours__c h = fill(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = person, GW_Volunteers__Volunteer_Job__c = jobId(),
            GW_Volunteers__Number_of_Volunteers__c = 1, Check_In_Method__c = LOGGED, Submitted_At__c = System.now(), Hours_Sent__c = e.hours), e, WAITING);
        insert h;
        tidy();
    }
    /** Hours staff enter themselves: approved and signed for from the start. */
    public static void add(Id person, Entry e, String signature) {
        GW_Volunteers__Volunteer_Hours__c h = fill(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = person, GW_Volunteers__Volunteer_Job__c = jobId(),
            GW_Volunteers__Number_of_Volunteers__c = 1, Check_In_Method__c = ENTERED, Reviewed_At__c = System.now(), Reviewed_By__c = UserInfo.getUserId()), e, APPROVED);
        insert signed(h, signature);
        tidy();
    }
    /** Approves and signs for a waiting entry as it is now written. Hours_Sent__c keeps the hours the volunteer sent. */
    public static void approve(Id entryId, Entry e, String signature) {
        update signed(fill(new GW_Volunteers__Volunteer_Hours__c(Id = entryId, Reviewed_At__c = System.now(), Reviewed_By__c = UserInfo.getUserId()), e, APPROVED), signature);
        tidy();
    }
    public static void leaveOut(Id entryId) {
        update new GW_Volunteers__Volunteer_Hours__c(Id = entryId, GW_Volunteers__Status__c = NOT_COUNTED, Reviewed_At__c = System.now(), Reviewed_By__c = UserInfo.getUserId());
        tidy();
    }
    /** The volunteer took it back before anyone looked. */
    public static void takeBack(Id entryId) {
        delete new GW_Volunteers__Volunteer_Hours__c(Id = entryId);
        tidy();
    }
    /** Signs for everything approved that nobody has signed for: hours from an event, and any from before signatures. Says how many. */
    public static Integer signFor(Id person, String signature) {
        List<GW_Volunteers__Volunteer_Hours__c> found = [SELECT Id FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :person AND GW_Volunteers__Status__c = :APPROVED
            AND GW_Volunteers__Hours_Worked__c > 0 AND Signed_By__c = null AND GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Listing__c != 'Private'
            ORDER BY GW_Volunteers__Start_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT :MAX_APPROVED];
        // Locked and looked at again: two people signing at once never replace each other's name (a locking query can't sort).
        List<GW_Volunteers__Volunteer_Hours__c> hs = [SELECT Id FROM GW_Volunteers__Volunteer_Hours__c WHERE Id IN :found AND GW_Volunteers__Status__c = :APPROVED AND Signed_By__c = null FOR UPDATE];
        for (GW_Volunteers__Volunteer_Hours__c h : hs) signed(h, signature);
        if (!hs.isEmpty()) { update hs; tidy(); }
        return hs.size();
    }
    static GW_Volunteers__Volunteer_Hours__c signed(GW_Volunteers__Volunteer_Hours__c h, String signature) {
        h.Signed_By__c = signature;
        h.Signed_On__c = WCF_AppApi.todayEt();
        h.Signed_Account__c = UserInfo.getUserId();
        return h;
    }
    /** The name typed to sign. Letters are needed: a tick or a dash is not a name. */
    public static String signature(Object raw) {
        String s = WCF_AppEvents.clean(raw, 80);
        if (s == null || !Pattern.matches('.*\\p{L}.*\\p{L}.*', s)) throw new BadEntryException('bad_signature');
        return s;
    }

    static GW_Volunteers__Volunteer_Hours__c fill(GW_Volunteers__Volunteer_Hours__c h, Entry e, String status) {
        h.GW_Volunteers__Status__c = status;
        h.GW_Volunteers__Start_Date__c = e.onDay;
        h.GW_Volunteers__Hours_Worked__c = e.hours;
        h.Work_Kind__c = e.kind;
        h.Work_Place__c = e.place;
        h.Work_Details__c = e.details;
        return h;
    }

    /** An entry still waiting, locked so that two people can't decide on it at once. null when it isn't waiting. */
    public static GW_Volunteers__Volunteer_Hours__c waitingEntry(Id entryId) {
        List<GW_Volunteers__Volunteer_Hours__c> hs = [SELECT Id, GW_Volunteers__Contact__c FROM GW_Volunteers__Volunteer_Hours__c
            WHERE Id = :entryId AND Work_Kind__c != null AND GW_Volunteers__Status__c = :WAITING FOR UPDATE];
        return hs.isEmpty() ? null : hs[0];
    }

    /**
     * One person's approved hours, newest first, for their page and certificate: events and work outside them. Hours at a
     * Private event are left out without saying so. The caller has checked who is asking.
     */
    public static Map<String, Object> approvedFor(Id person) {
        List<Object> rows = new List<Object>();
        Boolean more = false;
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Hours_Worked__c, GW_Volunteers__Start_Date__c, Work_Kind__c, Work_Place__c, Work_Details__c, Signed_By__c, Signed_On__c,
                GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Title__c
                FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :person AND GW_Volunteers__Status__c = :APPROVED AND GW_Volunteers__Hours_Worked__c > 0
                AND GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Listing__c != 'Private'
                ORDER BY GW_Volunteers__Start_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT :MAX_APPROVED + 1]) {
            if (rows.size() == MAX_APPROVED) { more = true; break; }
            Campaign c = h.GW_Volunteers__Volunteer_Job__r?.GW_Volunteers__Campaign__r;
            Map<String, Object> row = toMap(h);
            row.put('event', h.Work_Kind__c != null || c == null ? null : WCF_MemberEvents.nameOf(c));
            row.put('signedBy', h.Signed_By__c);
            row.put('signedOn', h.Signed_On__c == null ? null : String.valueOf(h.Signed_On__c));
            rows.add(row);
        }
        return new Map<String, Object>{ 'approved' => rows, 'more' => more };
    }
    public static Map<String, Object> toMap(GW_Volunteers__Volunteer_Hours__c h) {
        return new Map<String, Object>{ 'day' => h.GW_Volunteers__Start_Date__c == null ? null : String.valueOf(h.GW_Volunteers__Start_Date__c),
            'hours' => h.GW_Volunteers__Hours_Worked__c, 'kind' => h.Work_Kind__c, 'place' => h.Work_Place__c, 'details' => h.Work_Details__c };
    }

    // =========================== the standing campaign ===========================

    static List<Campaign> standingCampaigns() {
        return [SELECT Id FROM Campaign WHERE Name = :STANDING AND RecordType.DeveloperName = :WCF_AppEvents.RT ORDER BY CreatedDate ASC LIMIT 5];
    }
    /** The job entries go on. Made the first time it's needed: never dated, never active, hidden in the app. */
    static Id jobId() {
        List<Campaign> cs = standingCampaigns();
        if (cs.isEmpty()) {
            Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(WCF_AppEvents.RT).getRecordTypeId();
            cs.add(new Campaign(Name = STANDING, RecordTypeId = rt, IsActive = false, App_Listing__c = 'Hidden',
                Description = 'Not an event. Holds volunteer hours for work outside events, logged and approved in the WCF web app. Keep the name as it is.'));
            insert cs;
        }
        List<GW_Volunteers__Volunteer_Job__c> js = [SELECT Id FROM GW_Volunteers__Volunteer_Job__c WHERE GW_Volunteers__Campaign__c = :cs[0].Id ORDER BY CreatedDate ASC LIMIT 1];
        if (js.isEmpty()) {
            js.add(new GW_Volunteers__Volunteer_Job__c(Name = STANDING, GW_Volunteers__Campaign__c = cs[0].Id));
            insert js;
        }
        return js[0].Id;
    }
    /** Nobody signs up for the standing campaign, so nobody belongs on its member list. Clears any left by another change too. */
    static void tidy() {
        List<CampaignMember> ms = [SELECT Id FROM CampaignMember WHERE CampaignId IN :standingCampaigns() LIMIT 200];
        if (!ms.isEmpty()) delete ms;
    }
}
