/**
 * WCF_ChatAlerts: what the WCF web app needs for its Google Chat notices and its hourly Systems watchdog.
 *
 *   GET /services/apexrest/wcfchatalerts/v1/urgent?since=<ISO time>[&after=<key>]
 *       Open High-Risk Result and Call Request follow-ups opened since then (at most 8 days back), oldest first, 50 a page:
 *       { items: [{ key, kind: high_risk | call_request, openedOn, routed: lead | deputy | null, space: urgent | systems | null }] }
 *       and with them community: [{ key, kind: post_flagged | post_reported | message_reported, openedOn, space }], every community
 *       post or private message from the last 8 days that a moderator still has to read, whatever since says (Seth, Dec 29 2026).
 *       Never the words, the phrase, the reason, the space it is in or who. One that can't be read never holds up the follow-ups.
 *       and social: [{ key, kind: social_urgent, openedOn, space }], every Facebook or Instagram message from the last 8 days whose words
 *       matched the watch list and that no safety responder has looked after (WCF_Social). They go where high-risk notices go. The
 *       platform isn't said.
 *       after: the next page, what follows the last item of a full one (its key, and its openedOn as since).
 *   GET /services/apexrest/wcfchatalerts/v1/feeds
 *       Whether each feed into Salesforce still arrives: { feeds: [{ key, state, last, date, count, names }], jobs, space }
 *       state: ok; quiet (something expected didn't come); problem (failed, stuck or late); idle (nothing was expected);
 *       unknown (couldn't be read here).
 *   POST /services/apexrest/wcfchatalerts/v1/checkins-again
 *       Hands in again the check-ins that were handed in and never saved (WCF_CheckinProcessor.again): { again: how many }
 *       It takes no input and says nothing about whose they are.
 *
 * Called by the member service user ("WCF App Member Service"), with the permission set WCF_Alert_Service, which grants this
 * class and nothing else. So it runs without sharing and in system mode on purpose, and it answers with kinds, times,
 * safety roles, counts and job names only: never a person's name, contact details, a reason note, an answer or a score.
 * The record Id in "key" lets the app announce each item once; the app keeps only a one-way hash of it.
 *
 * Seth, Dec 21 2026: high-risk and call-request notices go to a small safety-only Chat space (lead, deputy, responders).
 * Which space each alert kind uses is a super admin setting (WCF_AlertSettings, loaded by name so this class deploys with or
 * without it). A high-risk notice only ever goes to the safety space, or nowhere.
 * Contract mirrored in the app's worker/chat.ts and worker/watch.ts.
 */
@RestResource(urlMapping='/wcfchatalerts/v1/*')
global without sharing class WCF_ChatAlerts {
    public static final String KIND_RISK = 'high_risk';
    public static final String KIND_CALL = 'call_request';
    /** The community's own setting. What each one is: FLAGGED, REPORTED or MESSAGE. */
    public static final String KIND_POST = 'community_post';
    static final String FLAGGED = 'post_flagged', REPORTED = 'post_reported', MESSAGE = 'message_reported', SOCIAL = 'social_urgent';
    public static final String KIND_WATCH = 'system_watch';
    public static final String URGENT = 'urgent';
    public static final String SYSTEMS = 'systems';

    /** One page of new follow-ups. When a page is full, the app asks for what follows its last one. */
    @TestVisible static final Integer PAGE = 50;
    /** Comes before every record's Id. */
    static final Id FIRST = '000000000000000AAA';
    static final Integer MAX_BACK_DAYS = 8;
    static final String TZ = 'America/New_York';

    // When a feed counts as quiet. WCF's own judgment: change the numbers here.
    /** No new Resiliency interest form for this many days. */
    public static final Integer INTEREST_QUIET_DAYS = 14;
    /** Check-ins were due in the last this-many days, but none came in. */
    public static final Integer CHECKIN_QUIET_DAYS = 14;
    /** No new service dog application for this many days. */
    public static final Integer DOG_APP_QUIET_DAYS = 30;
    /** A class met in the last this-many days (and at least a day ago), so Zoom should have sent something since. */
    public static final Integer ZOOM_LOOKBACK_DAYS = 8;
    /** A Zoom event still not processed after this many hours is stuck. */
    public static final Integer ZOOM_STUCK_HOURS = 2;
    /** A scheduled job whose next run is this many hours in the past is late. */
    public static final Integer JOB_LATE_HOURS = 2;

    @TestVisible static final List<String> FEEDS = new List<String>{ 'zoom', 'interest', 'checkins', 'checkins_waiting', 'dog_apps', 'form_errors', 'jobs', 'failed_jobs' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfchatalerts/v1/').removeEnd('/').toLowerCase();
            if (r == 'urgent') {
                DateTime since = toTime(req.params.get('since'));
                if (since == null) { send(400, err('bad_since')); return; }
                Id after = req.params.containsKey('after') ? outreachId(req.params.get('after')) : FIRST;
                if (after == null) { send(400, err('bad_after')); return; }
                send(200, new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'items' => urgent(since, after, System.now()),
                    'community' => community(System.now()), 'social' => social(System.now()) });
                return;
            }
            if (r == 'feeds') { send(200, feeds(System.now())); return; }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_ChatAlerts ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfchatalerts/v1/').removeEnd('/').toLowerCase();
            if (r != 'checkins-again') { send(404, err('not_found')); return; }
            send(200, new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'again' => WCF_CheckinProcessor.again(System.now()) });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_ChatAlerts ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== urgent follow-ups ===========================

    /**
     * Open high-risk and call-request follow-ups opened since a time. Kind, time, safety role and space only. after: leave
     * out that second's follow-ups up to and including this one, because an import can open more than a page in one second.
     */
    @TestVisible static List<Object> urgent(DateTime since, Id after, DateTime now) {
        DateTime floor = now.addDays(-MAX_BACK_DAYS);
        if (since < floor) since = floor;
        String risk = WCF_Outreach.REASON_RISK, pending = WCF_Outreach.PENDING;
        Set<String> reasons = new Set<String>{ risk, WCF_AppApi.REASON_CALL };
        Map<String, String> spaces = new Map<String, String>{ KIND_RISK => chatSpace(KIND_RISK), KIND_CALL => chatSpace(KIND_CALL) };
        List<Object> items = new List<Object>();
        for (WCF_Outreach__c o : [SELECT Id, Reason__c, CreatedDate, Assigned_To__c FROM WCF_Outreach__c
                WHERE Reason__c IN :reasons AND Status__c = :pending
                AND (CreatedDate > :since OR (CreatedDate = :since AND Id > :after))
                ORDER BY CreatedDate ASC, Id ASC LIMIT :PAGE]) {
            String kind = o.Reason__c == risk ? KIND_RISK : KIND_CALL;
            items.add(new Map<String, Object>{
                'key' => o.Id, 'kind' => kind, 'openedOn' => WCF_AppApi.iso(o.CreatedDate),
                // Which safety role WCF_AppSafety routed it to: the role, never the person.
                'routed' => kind == KIND_RISK && o.Assigned_To__c != null ? WCF_AppSafety.roleOf(o.Assigned_To__c) : null,
                'space' => spaces.get(kind)
            });
        }
        return items;
    }

    /** At most this many flagged posts, and this many reported things, in one answer: the newest first. */
    static final Integer COMMUNITY_EACH = 100;
    /** Tests: what happens to the follow-ups when the community can't be read. */
    @TestVisible static Boolean breakCommunity = false;

    /**
     * What a moderator still has to read: posts that matched a watch phrase and nobody decided on, and posts and private
     * messages with an open report (WCF_AppTodo counts the same). A report's key is the first open one on that post, so more
     * reports of it aren't announced again, and a report after a moderator's decision is.
     */
    @TestVisible static List<Object> community(DateTime now) {
        List<Object> items = new List<Object>();
        try {
            if (breakCommunity) throw new WCF_Forum.StopException('test');
            DateTime floor = now.addDays(-MAX_BACK_DAYS);
            String space = chatSpace(KIND_POST);
            Set<String> up = new Set<String>{ WCF_Forum.SHOWN, WCF_Forum.WAITING };
            for (WCF_Community_Post__c p : [SELECT Id, CreatedDate FROM WCF_Community_Post__c WHERE Watch_Match__c = true AND Decision__c = null
                    AND Status__c IN :up AND (Held_For__c = null OR Held_For__c != :WCF_Forum.HELD_YES) AND CreatedDate >= :floor
                    ORDER BY CreatedDate DESC LIMIT :COMMUNITY_EACH]) items.add(toRead(p.Id, FLAGGED, p.CreatedDate, space));
            Map<Id, WCF_Community_Report__c> first = new Map<Id, WCF_Community_Report__c>();
            for (WCF_Community_Report__c r : [SELECT Id, Post__c, Message__c, CreatedDate FROM WCF_Community_Report__c
                    WHERE Status__c = :WCF_Forum.REPORT_OPEN AND (Post__c != null OR Message__c != null) ORDER BY CreatedDate DESC, Id DESC LIMIT 1000])
                first.put(r.Post__c == null ? r.Message__c : r.Post__c, r);   // newest first, so the oldest stays
            Integer n = 0;
            for (WCF_Community_Report__c r : first.values()) {
                if (r.CreatedDate < floor || n == COMMUNITY_EACH) continue;
                items.add(toRead(r.Id, r.Post__c == null ? MESSAGE : REPORTED, r.CreatedDate, space));
                n++;
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_ChatAlerts community ' + e.getTypeName() + ': ' + e.getMessage());
        }
        return items;
    }
    /** One key for each time a chat needs a safety responder: a new message after it was looked after is said again. */
    @TestVisible static List<Object> social(DateTime now) {
        List<Object> items = new List<Object>();
        try {
            if (breakCommunity) throw new WCF_Forum.StopException('test');
            DateTime floor = now.addDays(-MAX_BACK_DAYS);
            String space = chatSpace(KIND_RISK);
            for (WCF_Social_Chat__c c : [SELECT Id, Urgent_On__c FROM WCF_Social_Chat__c WHERE Urgent__c = true AND Cleared_On__c = null AND Urgent_On__c >= :floor
                    ORDER BY Urgent_On__c DESC LIMIT :COMMUNITY_EACH]) {
                Map<String, Object> row = toRead(c.Id, SOCIAL, c.Urgent_On__c, space);
                row.put('key', c.Id + '-' + c.Urgent_On__c.getTime());
                items.add(row);
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_ChatAlerts social ' + e.getTypeName() + ': ' + e.getMessage());
        }
        return items;
    }
    static Map<String, Object> toRead(Id key, String kind, DateTime at, String space) {
        return new Map<String, Object>{ 'key' => key, 'kind' => kind, 'openedOn' => WCF_AppApi.iso(at), 'space' => space };
    }

    /**
     * The Chat space for an alert kind: 'urgent' (the safety space), 'systems', or null (no Chat notice). The super admin
     * setting decides when it is in the org; otherwise high-risk, call requests and community posts go to the safety space and the watchdog
     * to the systems space. High-risk never goes to the systems space, whatever is saved.
     */
    public static String chatSpace(String kind) {
        String chosen = kind == KIND_WATCH ? SYSTEMS : (kind == KIND_RISK || kind == KIND_CALL || kind == KIND_POST ? URGENT : null);
        try {
            Type t = Type.forName('WCF_AlertSettings');
            Object settings = t == null ? null : t.newInstance();
            if (settings instanceof Callable) {
                Object v = ((Callable) settings).call('chatSpace', new Map<String, Object>{ 'kind' => kind });
                chosen = v == null ? null : String.valueOf(v);
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'WCF_ChatAlerts settings unreadable, defaults used: ' + e.getTypeName());
        }
        if (chosen != URGENT && chosen != SYSTEMS) return null;
        if (kind == KIND_RISK && chosen != URGENT) return null;
        return chosen;
    }

    // =========================== the watchdog ===========================

    /** Every feed, each read on its own so one that can't be read here reads "unknown" and the rest still answer. */
    public static Map<String, Object> feeds(DateTime now) {
        List<Object> out = new List<Object>();
        List<String> jobs;
        for (String k : FEEDS) {
            Map<String, Object> f;
            try {
                if (k == 'jobs') {
                    List<String> all = new List<String>();
                    f = scheduledJobs(now, all);
                    jobs = all;
                } else {
                    f = feed(k, now);
                }
            } catch (Exception e) {
                f = row(k, 'unknown');
            }
            out.add(f);
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.iso(now), 'feeds' => out, 'jobs' => jobs, 'space' => chatSpace(KIND_WATCH) };
    }

    static Map<String, Object> feed(String k, DateTime now) {
        if (k == 'zoom') return zoom(now);
        if (k == 'interest') return interest(now);
        if (k == 'checkins') return checkins(now);
        if (k == 'checkins_waiting') return checkinsWaiting(now);
        if (k == 'dog_apps') return dogApps(now);
        if (k == 'form_errors') return formErrors(now);
        if (k == 'failed_jobs') return failedJobs(now);
        return row(k, 'unknown');
    }

    /**
     * Zoom attendance: if a class with a Zoom meeting met in the last week (and at least a day ago), Zoom should have sent
     * something since that day began. Also problem when events wait too long to be processed. Zoom_Event__c is read by
     * name, so this class deploys in an org without the Zoom feed (it then reads "unknown").
     */
    static Map<String, Object> zoom(DateTime now) {
        Date etDay = etDate(now);
        Date sinceDay = etDay.addDays(-ZOOM_LOOKBACK_DAYS), untilDay = etDay.addDays(-1);
        List<String> fields = new List<String>();
        List<String> conds = new List<String>();
        for (Integer i = 1; i <= 7; i++) {
            String f = 'Session_' + i + '_Date__c';
            fields.add(f);
            conds.add('(' + f + ' >= :sinceDay AND ' + f + ' <= :untilDay)');
        }
        Date met;
        for (SObject c : Database.query('SELECT ' + String.join(fields, ', ') + ' FROM Cohort__c WHERE Zoom_Meeting_ID__c != null AND ('
                + String.join(conds, ' OR ') + ') LIMIT 50')) {
            for (String f : fields) {
                Date d = (Date) c.get(f);
                if (d != null && d >= sinceDay && d <= untilDay && (met == null || d > met)) met = d;
            }
        }
        List<SObject> newest = Database.query('SELECT Received_At__c FROM Zoom_Event__c WHERE Received_At__c != null ORDER BY Received_At__c DESC LIMIT 1');
        DateTime lastSeen = newest.isEmpty() ? null : (DateTime) newest[0].get('Received_At__c');
        DateTime stuckBefore = now.addHours(-ZOOM_STUCK_HOURS);
        Integer stuck = Database.countQuery('SELECT COUNT() FROM Zoom_Event__c WHERE Processed__c = false AND Received_At__c < :stuckBefore');
        Map<String, Object> r = row('zoom', zoomState(met, lastSeen, stuck));
        r.put('last', WCF_AppApi.iso(lastSeen));
        r.put('date', met == null ? null : String.valueOf(met));
        r.put('count', stuck);
        return r;
    }

    @TestVisible static String zoomState(Date met, DateTime lastSeen, Integer stuck) {
        if (stuck != null && stuck > 0) return 'problem';
        if (met == null) return 'idle';
        return lastSeen != null && lastSeen >= etMidnight(met) ? 'ok' : 'quiet';
    }

    /** Resiliency interest form: a "New Interest" follow-up opens for every form. */
    static Map<String, Object> interest(DateTime now) {
        String reason = WCF_Outreach.REASON_INTEREST;
        List<WCF_Outreach__c> l = [SELECT CreatedDate FROM WCF_Outreach__c WHERE Reason__c = :reason ORDER BY CreatedDate DESC LIMIT 1];
        DateTime lastSeen = l.isEmpty() ? null : l[0].CreatedDate;
        Map<String, Object> r = row('interest', lastSeen != null && lastSeen >= now.addDays(-INTEREST_QUIET_DAYS) ? 'ok' : 'quiet');
        r.put('last', WCF_AppApi.iso(lastSeen));
        return r;
    }

    /** Check-ins (website Forms 13 and 33, and the app): quiet when some were due lately but none came in. */
    static Map<String, Object> checkins(DateTime now) {
        Date etDay = etDate(now), sinceDay = etDay.addDays(-CHECKIN_QUIET_DAYS);
        Integer due = [SELECT COUNT() FROM Wave_Schedule__c WHERE Due_Date__c >= :sinceDay AND Due_Date__c <= :etDay];
        List<Assessment_Result__c> l = [SELECT CreatedDate FROM Assessment_Result__c ORDER BY CreatedDate DESC LIMIT 1];
        DateTime lastSeen = l.isEmpty() ? null : l[0].CreatedDate;
        Boolean recent = lastSeen != null && lastSeen >= now.addDays(-CHECKIN_QUIET_DAYS);
        Map<String, Object> r = row('checkins', recent ? 'ok' : (due > 0 ? 'quiet' : 'idle'));
        r.put('last', WCF_AppApi.iso(lastSeen));
        r.put('count', due);
        return r;
    }

    /**
     * Check-ins handed in on the app and still not saved as a result, so no high-risk alert could come from them. A count and
     * the oldest one's time. One Salesforce refused isn't here: it is Failed, with a form error of its own.
     */
    static Map<String, Object> checkinsWaiting(DateTime now) {
        DateTime before = WCF_CheckinProcessor.waitingSince(now);
        Integer n = [SELECT COUNT() FROM WCF_Checkin_Draft__c WHERE Status__c = 'Submitted' AND Submitted_On__c < :before];
        List<WCF_Checkin_Draft__c> l = [SELECT Submitted_On__c FROM WCF_Checkin_Draft__c WHERE Status__c = 'Submitted' AND Submitted_On__c < :before
                                        ORDER BY Submitted_On__c LIMIT 1];
        Map<String, Object> r = row('checkins_waiting', n > 0 ? 'problem' : 'ok');
        r.put('count', n);
        r.put('last', l.isEmpty() ? null : WCF_AppApi.iso(l[0].Submitted_On__c));
        return r;
    }

    /** Service dog applications (Form 35, later the app). */
    static Map<String, Object> dogApps(DateTime now) {
        String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
        List<WCF_Program__c> l = [SELECT CreatedDate FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) ORDER BY CreatedDate DESC LIMIT 1];
        DateTime lastSeen = l.isEmpty() ? null : l[0].CreatedDate;
        Map<String, Object> r = row('dog_apps', lastSeen != null && lastSeen >= now.addDays(-DOG_APP_QUIET_DAYS) ? 'ok' : 'quiet');
        r.put('last', WCF_AppApi.iso(lastSeen));
        return r;
    }

    /** FormAssembly connector errors captured in the last day (the list itself is on Systems & Governance). */
    static Map<String, Object> formErrors(DateTime now) {
        DateTime since = now.addHours(-24);
        Integer n = [SELECT COUNT() FROM WCF_Form_Error__c WHERE Status__c = 'Open' AND Received_On__c >= :since];
        List<WCF_Form_Error__c> l = [SELECT Received_On__c FROM WCF_Form_Error__c WHERE Received_On__c != null ORDER BY Received_On__c DESC LIMIT 1];
        Map<String, Object> r = row('form_errors', n > 0 ? 'problem' : 'ok');
        r.put('count', n);
        r.put('last', l.isEmpty() ? null : WCF_AppApi.iso(l[0].Received_On__c));
        return r;
    }

    /** Scheduled Apex and scheduled flows: problem when one is in error, paused or blocked, or its next run is long past. */
    static Map<String, Object> scheduledJobs(DateTime now, List<String> all) {
        DateTime late = now.addHours(-JOB_LATE_HOURS);
        Set<String> broken = new Set<String>{ 'ERROR', 'BLOCKED', 'PAUSED', 'PAUSED_BLOCKED' };
        List<String> bad = new List<String>();
        // JobType 7 = Scheduled Apex, 6 = scheduled flow (its name carries a "-N" version suffix).
        for (CronTrigger t : [SELECT CronJobDetail.Name, CronJobDetail.JobType, State, NextFireTime FROM CronTrigger
                WHERE CronJobDetail.JobType IN ('6', '7') ORDER BY CronJobDetail.Name LIMIT 200]) {
            String name = t.CronJobDetail.Name;
            if (name == null) continue;
            if (t.CronJobDetail.JobType == '6') name = name.replaceFirst('-\\d+$', '');
            name = name.left(80);
            all.add(name);
            if (broken.contains(t.State) || (t.NextFireTime != null && t.NextFireTime < late)) bad.add(name);
        }
        Map<String, Object> r = row('jobs', bad.isEmpty() ? 'ok' : 'problem');
        r.put('names', bad);
        r.put('count', all.size());
        return r;
    }

    /** Background Apex jobs that failed in the last day. */
    static Map<String, Object> failedJobs(DateTime now) {
        DateTime since = now.addHours(-24);
        Set<String> names = new Set<String>();
        Integer n = 0;
        for (AsyncApexJob j : [SELECT JobType, ApexClass.Name FROM AsyncApexJob WHERE Status = 'Failed' AND CreatedDate >= :since LIMIT 200]) {
            n++;
            names.add((j.ApexClass == null ? j.JobType : j.ApexClass.Name).left(80));
        }
        Map<String, Object> r = row('failed_jobs', n > 0 ? 'problem' : 'ok');
        r.put('count', n);
        r.put('names', new List<String>(names));
        return r;
    }

    // =========================== helpers ===========================

    static Map<String, Object> row(String k, String state) {
        return new Map<String, Object>{ 'key' => k, 'state' => state, 'last' => null, 'date' => null, 'count' => null, 'names' => null };
    }
    @TestVisible static Date etDate(DateTime t) { return Date.valueOf(t.format('yyyy-MM-dd', TZ)); }
    /** Midnight at the start of a day, Eastern time, whatever the running user's own time zone. */
    @TestVisible static DateTime etMidnight(Date d) {
        DateTime utcMidnight = DateTime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0));
        Integer offsetMs = TimeZone.getTimeZone(TZ).getOffset(utcMidnight);
        return utcMidnight.addSeconds(-offsetMs / 1000);
    }
    static Id outreachId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == WCF_Outreach__c.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static DateTime toTime(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', s)) return null;
        try { return (DateTime) JSON.deserialize('"' + s + '"', DateTime.class); } catch (Exception e) { return null; }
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
