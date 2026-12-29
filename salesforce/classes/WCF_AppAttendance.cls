/**
 * WCF_AppAttendance: class attendance and make-ups for staff in the WCF web app (the Resiliency page).
 * Called AS THE SIGNED-IN STAFF USER, like WCF_AppApi: "with sharing" and USER_MODE, so each person sees only what
 * their own Salesforce access allows. Each block comes back { "available": false } when the user can't read it.
 *
 *   GET /services/apexrest/wcfapp/v1/attendance/cohort?id=<Cohort__c Id>
 *       One cohort: its seven sessions, who was at each (from Zoom), who joined only part of it, who missed it,
 *       and where each make-up stands (recording approved and link sent, how much watched, done, or past due).
 *   POST /services/apexrest/wcfapp/v1/attendance/recording   {"id":"<Makeup_Video__c Id>","approved":true|false}
 *       Approve that week's make-up recording, or take the approval back while no links have gone out. Only for staff
 *       who may edit Approved on Make-up Videos (the Resiliency track). WCF_Makeup emails the links within the hour.
 *
 * Where the data comes from (the approval above is the only thing written here):
 *  - Attendance__c rows are made by ZoomEventProcessor from Zoom's join/leave events (Present = at least the
 *    Zoom_Config__c threshold, 45 minutes when blank). The 10 AM ET job (WCF_ResiliencyOps.followUp) adds a row with
 *    a make-up for everyone absent or only partly there in Weeks 1 to 6, but only when Zoom sent something for that
 *    session. So a past session with no rows at all is "no data" here, never "missed": that is what a silent Zoom
 *    feed looks like, and nobody should be marked absent because of it.
 *  - Make-ups (WCF_Makeup): a personal link to a facilitator-only recording plus that week's worksheet; credit = 90%
 *    watched and the worksheet handed in; due when the next session starts. Links go out only after a staff member
 *    approves that week's Makeup_Video__c.
 *
 * Never read or returned: the worksheet answers (Makeup_Worksheet__c), the personal make-up link token, the watched
 * segments, Zoom participant ids, or anything from Zoom_Event__c (its payloads hold emails). The recording's address
 * goes only to someone who may approve it, for the recordings still waiting on them: they watch it before they approve.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/* (Salesforce picks the longest pattern that matches).
 * WCF_App_User opens this class; the attendance and recordings themselves come with the Resiliency track
 * (WCF_Track_Resiliency). Contract mirrored in the app's worker/attendance.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/attendance/*')
global with sharing class WCF_AppAttendance {
    public static final Integer DEFAULT_THRESHOLD = 45;
    public static final Integer WEEKS = 7;
    static final Integer MAX_ROWS = 3000;
    static final String TZ = 'America/New_York';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'cohort') { send(404, err('not_found')); return; }
            Id cid = toId(req.params.get('id'), Cohort__c.SObjectType);
            if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
            Map<String, Object> out = cohort(cid, System.now());
            if (out == null) { send(404, err('not_found')); return; }
            send(200, out);
        } catch (System.QueryException e) {
            send(403, err('forbidden'));        // USER_MODE: the cohort or a field on it the user can't read
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAttendance GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'recording') { send(404, err('not_found')); return; }
            Object o;
            try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { send(400, err('bad_request')); return; }
            Map<String, Object> b = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
            Id vid = b.get('id') instanceof String ? toId((String) b.get('id'), Makeup_Video__c.SObjectType) : null;
            if (vid == null || b.size() != 2 || !(b.get('approved') instanceof Boolean)) { send(400, err('bad_request')); return; }
            if (!mayApprove()) { send(403, err('forbidden')); return; }
            List<Makeup_Video__c> vs = [SELECT Id, Approved__c, Links_Sent__c, Video_Url__c FROM Makeup_Video__c
                WHERE Id = :vid AND Cohort__c != null WITH USER_MODE LIMIT 1];
            if (vs.isEmpty()) { send(404, err('not_found')); return; }
            if (vs[0].Links_Sent__c != null) { send(409, err('links_sent')); return; }
            if (String.isBlank(vs[0].Video_Url__c)) { send(409, err('no_recording')); return; }
            Boolean yes = (Boolean) b.get('approved');
            if (vs[0].Approved__c != yes)
                Database.update(new Makeup_Video__c(Id = vid, Approved__c = yes, Approved_At__c = yes ? System.now() : null), AccessLevel.USER_MODE);
            send(200, new Map<String, Object>{ 'ok' => true, 'approved' => yes });
        } catch (System.DmlException e) {
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAttendance POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** Whoever may tick Approved on a Make-up Video in Salesforce may do it here, and nobody else. */
    static Boolean mayApprove() {
        return Schema.SObjectType.Makeup_Video__c.isUpdateable() && Schema.SObjectType.Makeup_Video__c.fields.Approved__c.isUpdateable()
            && Schema.SObjectType.Makeup_Video__c.fields.Approved_At__c.isUpdateable();
    }

    /** One merged row per person per session date (a roll-call row and a Zoom row for the same night count once). */
    class Night {
        Boolean present = false;
        Decimal minutes = 0;
        Attendance__c makeup;
        void add(Attendance__c a) {
            if (a.Present__c == true) present = true;
            if (a.Minutes_Attended__c != null && a.Minutes_Attended__c > minutes) minutes = a.Minutes_Attended__c;
            if (a.Makeup_Due__c != null && (makeup == null || a.Makeup_Completed__c != null)) makeup = a;
        }
    }

    public static Map<String, Object> cohort(Id cohortId, DateTime now) {
        List<Cohort__c> cs = [SELECT Id, Name, Status__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c,
                Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Id = :cohortId WITH USER_MODE LIMIT 1];
        if (cs.isEmpty()) return null;
        Cohort__c c = cs[0];
        Date today = Date.valueOf(now.format('yyyy-MM-dd', TZ));
        List<Date> dates = new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
            c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };

        Map<String, Object> out = new Map<String, Object>{
            'asOf' => WCF_AppApi.iso(now), 'thresholdMinutes' => threshold(),
            'cohort' => new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c }
        };

        // Who is (or was) in the class. Withdrawn people stay listed, last, so a make-up that ended in a move is visible.
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        Boolean peopleOk = true;
        try {
            pes = [SELECT Id, Contact__c, Contact__r.Name, Status__c FROM Program_Enrollment__c WHERE Cohort__c = :cohortId
                AND Status__c IN ('Enrolled', 'Active', 'Completed', 'Withdrawn') WITH USER_MODE
                ORDER BY Contact__r.LastName, Contact__r.FirstName LIMIT 300];
        } catch (Exception e) { peopleOk = false; }

        // Attendance: present / minutes / make-up progress only.
        Map<String, Night> nights = new Map<String, Night>();
        Map<Date, Integer> rowsOn = new Map<Date, Integer>();
        Date lastZoom = null;
        Boolean attendanceOk = true;
        try {
            for (Attendance__c a : [SELECT Enrollment__c, Session_Date__c, Present__c, Minutes_Attended__c, Source__c,
                    Makeup_Required__c, Makeup_Due__c, Makeup_Link_Sent__c, Makeup_Watched_Pct__c, Makeup_Completed__c, Makeup_Outcome__c
                    FROM Attendance__c WHERE Enrollment__r.Cohort__c = :cohortId AND Session_Date__c != null
                    WITH USER_MODE ORDER BY Session_Date__c LIMIT :MAX_ROWS]) {
                String k = a.Enrollment__c + '|' + String.valueOf(a.Session_Date__c);
                if (!nights.containsKey(k)) nights.put(k, new Night());
                nights.get(k).add(a);
                rowsOn.put(a.Session_Date__c, (rowsOn.containsKey(a.Session_Date__c) ? rowsOn.get(a.Session_Date__c) : 0) + 1);
                if ((a.Source__c == 'Zoom' || a.Source__c == 'Both') && (lastZoom == null || a.Session_Date__c > lastZoom)) lastZoom = a.Session_Date__c;
            }
        } catch (Exception e) { attendanceOk = false; }
        out.put('attendance', new Map<String, Object>{ 'available' => attendanceOk, 'lastZoomOn' => day(lastZoom) });

        // The make-up recording for each week: none yet, waiting for a staff member to approve it, approved, links sent.
        Map<Integer, String> recording = new Map<Integer, String>();
        Map<Integer, Makeup_Video__c> toApprove = new Map<Integer, Makeup_Video__c>();
        Boolean recordingsOk = true, canApprove = mayApprove();
        try {
            for (Makeup_Video__c v : [SELECT Id, Week__c, Approved__c, Links_Sent__c, Video_Url__c FROM Makeup_Video__c
                    WHERE Cohort__c = :cohortId AND Week__c != null WITH USER_MODE ORDER BY CreatedDate LIMIT 50]) {
                Integer wk = v.Week__c.intValue();
                if (wk < 1 || wk > WEEKS) continue;
                String st = String.isBlank(v.Video_Url__c) ? 'none' : v.Links_Sent__c != null ? 'sent' : v.Approved__c == true ? 'approved' : 'waiting';
                if (recording.containsKey(wk) && rank(st) <= rank(recording.get(wk))) continue;
                recording.put(wk, st);
                if (canApprove && (st == 'waiting' || st == 'approved')) toApprove.put(wk, v); else toApprove.remove(wk);
            }
        } catch (Exception e) { recordingsOk = false; }
        out.put('recordings', new Map<String, Object>{ 'available' => recordingsOk, 'canApprove' => canApprove && recordingsOk });

        // The seven sessions. "recorded" = anything at all arrived for that night.
        List<Object> sessions = new List<Object>();
        Set<Date> scheduled = new Set<Date>();
        List<Integer> present = new List<Integer>(), partial = new List<Integer>(), absent = new List<Integer>();
        for (Integer i = 0; i < WEEKS; i++) { present.add(0); partial.add(0); absent.add(0); }

        List<Object> people = new List<Object>();
        for (Program_Enrollment__c pe : pes) {
            List<Object> cells = new List<Object>();
            Integer attended = 0, madeUp = 0, missed = 0, unknown = 0;
            for (Integer i = 0; i < WEEKS; i++) {
                Date d = dates[i];
                String timing = whenOf(d, today);
                Night s = d == null ? null : nights.get(pe.Id + '|' + String.valueOf(d));
                Boolean recorded = d != null && rowsOn.containsKey(d);
                String state;
                if (timing == 'upcoming' || timing == 'unscheduled') state = timing;
                else if (s != null && s.present) state = 'present';
                else if (timing == 'today') state = 'today';
                else if (s != null && s.minutes > 0) state = 'partial';
                else if (recorded) state = 'absent';
                else state = 'no_data';

                Map<String, Object> makeup = s == null || s.makeup == null ? null : makeupOf(s.makeup, now);
                if (state == 'present') attended++;
                else if (state == 'partial' || state == 'absent') {
                    if (makeup != null && makeup.get('state') == 'done') madeUp++; else missed++;
                } else if (state == 'no_data') unknown++;
                if (pe.Status__c != 'Withdrawn') {
                    if (state == 'present') present[i]++;
                    else if (state == 'partial') partial[i]++;
                    else if (state == 'absent') absent[i]++;
                }
                cells.add(new Map<String, Object>{
                    'week' => i + 1, 'state' => state, 'makeup' => makeup,
                    'minutes' => s == null || state == 'absent' ? null : (Object) s.minutes.intValue()
                });
            }
            people.add(new Map<String, Object>{
                'personId' => pe.Contact__c, 'name' => pe.Contact__r == null ? 'Unknown person' : pe.Contact__r.Name, 'status' => pe.Status__c,
                'cells' => cells, 'attended' => attended, 'madeUp' => madeUp, 'missed' => missed, 'unknown' => unknown
            });
        }
        for (Integer i = 0; i < WEEKS; i++) {
            Date d = dates[i];
            if (d != null) scheduled.add(d);
            sessions.add(new Map<String, Object>{
                'week' => i + 1, 'date' => day(d), 'when' => whenOf(d, today),
                'recorded' => d != null && rowsOn.containsKey(d),
                'present' => present[i], 'partial' => partial[i], 'absent' => absent[i],
                // Week 7 has no make-up.
                'recording' => i + 1 < WEEKS && recordingsOk ? (recording.containsKey(i + 1) ? recording.get(i + 1) : 'none') : null,
                // For someone who may approve it, until the links are out: which record, and where to watch it.
                'video' => toApprove.containsKey(i + 1)
                    ? new Map<String, Object>{ 'id' => toApprove.get(i + 1).Id, 'url' => toApprove.get(i + 1).Video_Url__c } : null
            });
        }
        out.put('sessions', sessions);
        out.put('people', new Map<String, Object>{ 'available' => peopleOk && attendanceOk, 'rows' => peopleOk && attendanceOk ? people : new List<Object>() });

        // Zoom attendance on nights that are not on the schedule (Cohort 3 met on an unscheduled Monday, Nov 9 2026).
        List<Object> offSchedule = new List<Object>();
        if (attendanceOk) {
            List<Date> extra = new List<Date>();
            for (Date d : rowsOn.keySet()) if (!scheduled.contains(d)) extra.add(d);
            extra.sort();
            for (Date d : extra) {
                Integer n = 0;
                for (Program_Enrollment__c pe : pes) {
                    Night s = nights.get(pe.Id + '|' + String.valueOf(d));
                    if (s != null && s.present) n++;
                }
                offSchedule.add(new Map<String, Object>{ 'date' => day(d), 'present' => n });
                if (offSchedule.size() == 10) break;
            }
        }
        out.put('offSchedule', offSchedule);
        return out;
    }

    /** Where one make-up stands. Never the worksheet, the link or the watched segments. */
    @TestVisible static Map<String, Object> makeupOf(Attendance__c a, DateTime now) {
        String state;
        // "Not finished ..." is only the mark that staff were told about it (WCF_Makeup): the make-up is past due.
        String outcome = a.Makeup_Outcome__c == null || a.Makeup_Outcome__c.startsWith('Not finished') ? '' : a.Makeup_Outcome__c;
        if (a.Makeup_Completed__c != null) state = 'done';
        else if (outcome.startsWith('Moved')) state = 'moved';
        else if (outcome.startsWith('Dropped')) state = 'dropped';
        else if (outcome.startsWith('Kept')) state = 'kept';
        else if (outcome.startsWith('Not penalized')) state = 'excused';
        else if (String.isNotBlank(outcome) && outcome != 'Completed') state = 'closed';
        else if (a.Makeup_Due__c != null && a.Makeup_Due__c <= now) state = 'overdue';
        else if (a.Makeup_Link_Sent__c == null) state = 'waiting';
        else state = 'open';
        return new Map<String, Object>{
            'state' => state, 'required' => a.Makeup_Required__c == true, 'due' => WCF_AppApi.iso(a.Makeup_Due__c),
            'linkSent' => a.Makeup_Link_Sent__c != null,
            'watched' => a.Makeup_Watched_Pct__c == null ? null : (Object) Math.min(100, Math.max(0, a.Makeup_Watched_Pct__c.intValue())),
            'completedOn' => a.Makeup_Completed__c == null ? null : a.Makeup_Completed__c.format('yyyy-MM-dd', TZ)
        };
    }

    static String whenOf(Date d, Date today) {
        if (d == null) return 'unscheduled';
        return d > today ? 'upcoming' : d == today ? 'today' : 'past';
    }
    static Integer rank(String recordingState) {
        return recordingState == 'sent' ? 3 : recordingState == 'approved' ? 2 : recordingState == 'waiting' ? 1 : 0;
    }
    /** The present/absent line in minutes (Zoom_Config__c), as ZoomEventProcessor uses it. */
    static Integer threshold() {
        Zoom_Config__c cfg = Zoom_Config__c.getOrgDefaults();
        return cfg != null && cfg.Attendance_Minutes_Threshold__c != null ? cfg.Attendance_Minutes_Threshold__c.intValue() : DEFAULT_THRESHOLD;
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/attendance/').removeEnd('/').toLowerCase();
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    /** A record Id of the given object, or null. (Like WCF_AppApi's, which is private to it.) */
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
