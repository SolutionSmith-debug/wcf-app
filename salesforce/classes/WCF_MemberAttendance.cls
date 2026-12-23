/**
 * WCF_MemberAttendance: a member's own class attendance and make-ups, for the member side of the WCF web app (My class).
 *
 *   GET /services/apexrest/wcfmember/v1/attendance/mine?contact=<Contact Id>
 *       The sessions of that person's class that have happened: there, joined part of it, missed, or nothing recorded
 *       that night. For a session they missed or only partly joined (Weeks 1 to 6), where their make-up stands: done,
 *       open, on its way, or closed.
 *
 * Where it comes from (nothing here writes): Attendance__c rows are made by ZoomEventProcessor from Zoom's join and
 * leave events, and the 10 AM ET job adds a make-up row for anyone absent or only partly there, but only when Zoom
 * sent something for that session. So a past session with no row for anyone in the class is "no_data" here, never
 * "absent": that is what a silent Zoom feed looks like, and nobody is told they missed a night because of it
 * (the same rule as the staff page, WCF_AppAttendance).
 *
 * The class is the one My class shows (the rule of WCF_MemberApi.current). Tonight's session is left out until the
 * member is marked present, because it isn't over. A session still to come is never listed.
 *
 * Never read or returned: minutes, join and leave times, the worksheet answers, the personal make-up link or its
 * token, the watched segments, Zoom ids, a make-up's outcome wording (kept, moved, dropped, excused: all of those
 * read "closed"), or anything about anyone else. The one thing asked about the rest of the class is which nights have
 * any record at all.
 *
 * Called only by the "WCF App Member Service" user, like WCF_MemberApi (permission set WCF_Member_Service grants the
 * member classes and no object). So it runs without sharing on purpose and answers only about the Contact the app
 * names, which the app takes from the member's own session and checks again on the answer. This longer URL mapping
 * wins over WCF_MemberApi's /wcfmember/v1/* (Salesforce picks the longest pattern that matches).
 * Contract mirrored in the app's worker/member-attendance.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/attendance/*')
global without sharing class WCF_MemberAttendance {
    public static final Integer WEEKS = 7;
    static final String TZ = 'America/New_York';
    /** Enrollment states the make-up page still opens for (WCF_MakeupEndpoint.state). */
    static final Set<String> SEATED_STATUSES = new Set<String>{ 'Enrolled', 'Active' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'mine') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            send(200, mine(cid, System.now()));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberAttendance GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** One night for this person: a roll-call row and a Zoom row for the same night count once. */
    class Night {
        Boolean present = false;
        Decimal minutes = 0;
        Attendance__c makeup;
        void add(Attendance__c a) {
            if (a.Present__c == true) present = true;
            if (a.Minutes_Attended__c != null && a.Minutes_Attended__c > minutes) minutes = a.Minutes_Attended__c;
            if ((a.Makeup_Due__c != null || a.Makeup_Completed__c != null) && (makeup == null || a.Makeup_Completed__c != null)) makeup = a;
        }
    }

    @TestVisible static Map<String, Object> mine(Id cid, DateTime now) {
        List<Object> sessions = new List<Object>();
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'inClass' => false, 'sessions' => sessions };
        Program_Enrollment__c pe = current(cid);
        if (pe == null) return out;
        out.put('inClass', true);
        Cohort__c c = pe.Cohort__r;
        List<Date> dates = new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
            c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
        Date today = Date.valueOf(now.format('yyyy-MM-dd', TZ));

        // This person's own rows, and only theirs.
        Map<Date, Night> nights = new Map<Date, Night>();
        for (Attendance__c a : [SELECT Session_Date__c, Present__c, Minutes_Attended__c, Makeup_Required__c, Makeup_Due__c,
                Makeup_Link_Sent__c, Makeup_Watched_Pct__c, Makeup_Completed__c, Makeup_Outcome__c
                FROM Attendance__c WHERE Enrollment__c = :pe.Id AND Session_Date__c != null ORDER BY CreatedDate LIMIT 200]) {
            if (!nights.containsKey(a.Session_Date__c)) nights.put(a.Session_Date__c, new Night());
            nights.get(a.Session_Date__c).add(a);
        }

        // Which of the class's nights have any record at all. Nothing about who.
        Set<Date> recorded = new Set<Date>();
        for (AggregateResult r : [SELECT Session_Date__c d FROM Attendance__c WHERE Enrollment__r.Cohort__c = :pe.Cohort__c
                AND Session_Date__c != null AND Session_Date__c IN :dates GROUP BY Session_Date__c]) recorded.add((Date) r.get('d'));

        Boolean seated = SEATED_STATUSES.contains(pe.Status__c);
        for (Integer i = 0; i < WEEKS; i++) {
            Date d = dates[i];
            if (d == null || d > today) continue;
            Night n = nights.get(d);
            String state;
            if (n != null && n.present) state = 'present';
            else if (d == today) continue;
            else if (n != null && n.minutes > 0) state = 'partial';
            else if (recorded.contains(d)) state = 'absent';
            else state = 'no_data';
            // Week 7 has no make-up (WCF_Makeup.createRows).
            Boolean gap = state == 'partial' || state == 'absent';
            sessions.add(new Map<String, Object>{
                'week' => i + 1, 'date' => String.valueOf(d), 'state' => state,
                'makeup' => gap && i + 1 < WEEKS && n != null && n.makeup != null ? makeupOf(n.makeup, seated, now) : null
            });
        }
        return out;
    }

    /**
     * Where one make-up stands, in the four states a member may see. Whatever closed it (the due time, or what the
     * Week 1 rule or a staff member decided) reads "closed": the reason is never sent. seated = the enrollment is one
     * the make-up page still opens for.
     */
    @TestVisible static Map<String, Object> makeupOf(Attendance__c a, Boolean seated, DateTime now) {
        String state;
        if (a.Makeup_Completed__c != null) state = 'done';
        else if (String.isNotBlank(a.Makeup_Outcome__c) && a.Makeup_Outcome__c != 'Completed') state = 'closed';
        else if (!seated || (a.Makeup_Due__c != null && a.Makeup_Due__c <= now)) state = 'closed';
        else if (a.Makeup_Link_Sent__c == null) state = 'coming';
        else state = 'open';
        Boolean live = state == 'open' || state == 'coming';
        return new Map<String, Object>{
            'state' => state,
            'due' => live ? WCF_AppApi.iso(a.Makeup_Due__c) : null,
            'required' => live && a.Makeup_Required__c == true,
            'watched' => state == 'open' && a.Makeup_Watched_Pct__c != null
                ? (Object) Math.min(100, Math.max(0, a.Makeup_Watched_Pct__c.intValue())) : null,
            'needed' => WCF_Makeup.WATCH_THRESHOLD,
            'completedOn' => state == 'done' ? a.Makeup_Completed__c.format('yyyy-MM-dd', TZ) : null
        };
    }

    /**
     * The class My class shows: the same rule as WCF_MemberApi.current (an open class before a finished one, then the
     * latest; a Withdrawn enrollment is never shown, because a removal reads like a decline).
     */
    @TestVisible static Program_Enrollment__c current(Id cid) {
        Program_Enrollment__c best;
        for (Program_Enrollment__c pe : [SELECT Id, Status__c, Cohort__c, Cohort__r.Status__c, Cohort__r.Session_1_Date__c,
                Cohort__r.Session_2_Date__c, Cohort__r.Session_3_Date__c, Cohort__r.Session_4_Date__c, Cohort__r.Session_5_Date__c,
                Cohort__r.Session_6_Date__c, Cohort__r.Session_7_Date__c
                FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c != 'Withdrawn'
                ORDER BY Cohort__r.Start_Date__c DESC NULLS FIRST, CreatedDate DESC LIMIT 10]) {
            if (best == null) best = pe;
            if (pe.Status__c != 'Completed' && pe.Cohort__r.Status__c != 'Completed') return pe;
        }
        return best;
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmember/v1/attendance/').removeEnd('/').toLowerCase();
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
