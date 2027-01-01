/**
 * WCF_AppApi: the REST endpoint the WCF web app calls, always AS THE SIGNED-IN STAFF USER
 * (OAuth token from "Log in with Salesforce"). "with sharing" + USER_MODE queries mean each
 * person sees only what their own profile, permission sets and sharing allow.
 *
 *   GET  /services/apexrest/wcfapp/v1/home
 *   GET  /services/apexrest/wcfapp/v1/work?filter=all|overdue|risk|interest|k9|community
 *   GET  /services/apexrest/wcfapp/v1/person?id=<Contact Id>
 *   GET  /services/apexrest/wcfapp/v1/photo?id=<Contact Id>     that person's own profile photo, as the picture itself, for whoever may open the page
 *   GET  /services/apexrest/wcfapp/v1/work?filter=mine|unassigned|calls|unreached   (also)
 *   GET  /services/apexrest/wcfapp/v1/staff                     people who can be assigned (WCF_App_User holders)
 *   GET  /services/apexrest/wcfapp/v1/scores?id=<Contact Id>    one person's score totals: the score viewer only (WCF_AppSafety)
 *   GET  /services/apexrest/wcfapp/v1/intake | resiliency | k9 | systems   section pages (WCF_AppViews)
 *   GET  /services/apexrest/wcfapp/v1/summary?program=resiliency|service-dog|community&days=1|7   daily / weekly summaries (WCF_AppReports)
 *   GET  /services/apexrest/wcfapp/v1/me         {"agents":bool,"track":"resiliency"|"k9"|"community"|null,"roles":[...],"flags":bool}:
 *                                                may this staff member connect their own AI agent (custom permission
 *                                                WCF_App_Agent, from the WCF App Agent permission set), and for laying
 *                                                out their pages: the track they hold (WCF_AppTracks), which of
 *                                                MENU_ROLES they hold, and whether they see flagged follow-ups
 *   POST /services/apexrest/wcfapp/v1/people     {"q":"<1-80 chars>"}   name / email / phone search (read-only)
 *   POST /services/apexrest/wcfapp/v1/outreach   {"id":"<WCF_Outreach__c Id>","status":"Contacted","note":"..."}
 *   POST /services/apexrest/wcfapp/v1/assign     {"id":"<WCF_Outreach__c Id>","userId":"<User Id>"|null}   (claim = own Id)
 *   POST /services/apexrest/wcfapp/v1/followup   {"id":"<WCF_Outreach__c Id>","date":"YYYY-MM-DD"|null}
 *
 * Writes reuse WCF_Outreach.setStatus (same log line, same high-risk escalation mirror as the
 * Participant insight page). Assign / follow-up writes check record edit access and field-level
 * security on Assigned_To__c / Follow_Up_On__c, then add a log line like setStatus does. Access to this class is granted by the WCF_App_User permission set.
 * Safety and scores (WCF_AppSafety): high-risk and check-in follow-ups are shown only to responders; nobody sees or
 * works their own record; a flagged follow-up can be handed only to a responder; scores only to the score viewer.
 * Tracks (WCF_AppTracks): someone who holds a track gets its follow-ups and pages only, and a follow-up can't be handed
 * to someone on another track. The person page shows a program's progress only to someone who may read that program.
 * Contract mirrored in the app's worker/types.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/*')
global with sharing class WCF_AppApi {
    /** Custom permission: may connect a personal AI agent to the web app (checked by the app at approval and every 5 minutes). */
    public static final String PERM_AGENT = 'WCF_App_Agent';
    /** Custom permissions that open a page of their own, so the app's menu can offer it to someone on a track. */
    static final List<String> MENU_ROLES = new List<String>{ 'WCF_Weekly_Checks', 'WCF_Participant_Progress', 'WCF_Store_Orders', 'WCF_Shop_Manager', 'WCF_Website_Events', 'WCF_Community_Moderator', 'WCF_Fitness_Viewer', 'WCF_Lab_Viewer',
        'WCF_Donor_Pages', 'WCF_Executive_Roadmap', 'WCF_Development', 'WCF_Spending_Admin', 'WCF_Board_Secretary', 'WCF_Board_Chair', 'WCF_Board_Responder', 'WCF_Super_Admin' };
    public static final Set<String> COMMUNITY = new Set<String>{ 'Website Inquiry', 'Volunteer Application', 'Partnership Inquiry' };
    /** A member pressed "Ask WCF to call me" in the app (WCF_MemberApi). Not crisis care: the app shows the crisis line beside it. */
    public static final String REASON_CALL = 'Call Request';
    public static final Set<String> FILTERS = new Set<String>{ 'all', 'overdue', 'risk', 'interest', 'k9', 'community', 'mine', 'unassigned', 'calls', 'unreached' };
    public static final Set<String> WRITE_STATUSES = new Set<String>{ WCF_Outreach.CONTACTED, WCF_Outreach.COMPLETE, WCF_Outreach.UNREACHABLE };
    @TestVisible static final String OFIELDS = 'SELECT Id, Name, Reason__c, Status__c, Opened_On__c, Last_Update_On__c, Last_Update_By__c, '
        + 'Log__c, Contact__c, Contact__r.Name, Assigned_To__c, Assigned_To__r.Name, Follow_Up_On__c, Member_Note__c, ' + WCF_OutreachRetry.FIELDS + ' FROM WCF_Outreach__c ';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String route = route(req.requestURI);
            if (route == 'home') { send(200, home()); return; }
            if (route == 'work') {
                String f = req.params.get('filter');
                if (String.isBlank(f)) f = 'all';
                if (!FILTERS.contains(f)) { send(400, err('bad_filter')); return; }
                // The most urgent come first, so what a very long list leaves out is never a high-risk result. The page says how many were left out.
                List<Map<String, Object>> found = items(openOutreach(), f, readRows * 2);
                List<Map<String, Object>> shown = new List<Map<String, Object>>();
                for (Integer k = 0; k < Math.min(WORK_ROWS, found.size()); k++) shown.add(found[k]);
                send(200, new Map<String, Object>{ 'asOf' => nowIso(), 'items' => shown, 'more' => Math.max(found.size() - shown.size(), notAllRead ? 1 : 0) });
                return;
            }
            // Someone on a track opens their own track's pages only, whatever else their Salesforce access would show.
            if ((route == 'intake' || route == 'participants' || route == 'resiliency') && WCF_AppTracks.closed(WCF_AppTracks.RESILIENCY)) { send(403, err('forbidden')); return; }
            if (route == 'k9' && WCF_AppTracks.closed(WCF_AppTracks.K9)) { send(403, err('forbidden')); return; }
            if (route == 'intake') { send(200, WCF_AppViews.intake()); return; }
            if (route == 'participants') { send(200, WCF_Participants.page()); return; }
            if (route == 'resiliency') { send(200, WCF_AppViews.resiliency()); return; }
            if (route == 'k9') { send(200, WCF_AppViews.k9()); return; }
            if (route == 'systems') { send(200, WCF_AppViews.systems()); return; }
            if (route == 'summary') {
                String prog = req.params.get('program'), d = req.params.get('days');
                if (!WCF_AppReports.PROGRAMS.contains(prog) || (d != '1' && d != '7')) { send(400, err('bad_request')); return; }
                if (WCF_AppTracks.closed(prog == 'service-dog' ? WCF_AppTracks.K9 : prog)) { send(403, err('forbidden')); return; }
                send(200, WCF_AppReports.summary(prog, Integer.valueOf(d)));
                return;
            }
            if (route == 'me') { send(200, me()); return; }
            if (route == 'staff') { send(200, new Map<String, Object>{ 'staff' => WCF_AppStaff.everyone() }); return; }
            if (route == 'scores') {
                Id cid = toId(req.params.get('id'), Contact.SObjectType);
                if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                Map<String, Object> a = WCF_AppSafety.scores(cid);
                send((Integer) a.get('status'), a.get('body'));
                return;
            }
            if (route == 'person' || route == 'photo') {
                if (WCF_AppTracks.classesOnly()) { send(403, err('forbidden')); return; }   // a class facilitator sees people in WCF_AppClassPeople
                Id cid = toId(req.params.get('id'), Contact.SObjectType);
                if (cid == null) { send(400, err('bad_id')); return; }
                if (WCF_AppSafety.isOwn(cid)) { send(403, err('own_record')); return; }
                if (route == 'photo') {
                    // WCF_MemberPhoto reads in system mode, so whether this user may see the person is asked first.
                    if (Database.query('SELECT Id FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE).isEmpty()) { send(404, err('not_found')); return; }
                    WCF_MemberPhoto.sendPicture(cid, photoOf(cid));
                    return;
                }
                Map<String, Object> p = person(cid);
                if (p == null) { send(404, err('not_found')); return; }
                send(200, p);
                return;
            }
            send(404, err('not_found'));
        } catch (WCF_MemberPhoto.StopException e) {
            send(e.status, err(e.code));        // no photo, or one the app can't show
        } catch (System.QueryException e) {
            send(403, err('forbidden'));        // USER_MODE: an object or field the user can't read
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppApi GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'outreach' && r != 'assign' && r != 'followup' && r != 'people') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (r == 'people') {   // POST so the search text never sits in a request address or log
                if (WCF_AppTracks.classesOnly()) { send(403, err('forbidden')); return; }
                Map<String, Object> found = WCF_AppViews.search(body.get('q') instanceof String ? (String) body.get('q') : null);
                if (found == null) { send(400, err('bad_query')); return; }
                send(200, found);
                return;
            }
            if (r == 'assign') { assign(body); return; }
            if (r == 'followup') { followUp(body); return; }
            Id oid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, WCF_Outreach__c.SObjectType);
            String status = body.get('status') instanceof String ? (String) body.get('status') : null;
            String note = body.get('note') instanceof String ? (String) body.get('note') : '';
            if (oid == null || !WRITE_STATUSES.contains(status) || note.length() > 1000) { send(400, err('bad_request')); return; }

            if (!canEdit(oid)) { send(403, err('forbidden')); return; }
            // Read check in USER_MODE (object + field access), then load the row setStatus needs.
            List<WCF_Outreach__c> rows = Database.query(OFIELDS + 'WHERE Id = :oid LIMIT 1', AccessLevel.USER_MODE);
            if (rows.isEmpty()) { send(404, err('not_found')); return; }
            WCF_Outreach__c o = [SELECT Id, Name, Reason__c, Status__c, Opened_On__c, Last_Update_On__c, Last_Update_By__c, Log__c,
                Contact__c, Contact__r.Name, Assessment_Result__c, Assigned_To__c, Assigned_To__r.Name, Follow_Up_On__c
                FROM WCF_Outreach__c WHERE Id = :oid LIMIT 1];
            if (refused(o)) return;
            String key = WCF_SaveOnce.key(body.get('key'), UserInfo.getUserId());
            WCF_Outreach__c kept = new WCF_Outreach__c(Id = oid);
            // Locked from here and read again: what the follow-up is now decides, not what it was when this call began.
            WCF_Outreach__c now = [SELECT Last_Try_Key__c, Status__c, Reason__c, Log__c, Retry_State__c FROM WCF_Outreach__c WHERE Id = :oid FOR UPDATE];
            // The same press again, because its answer was lost, is already on the record.
            if (key == null || !WCF_SaveOnce.seen(key, now, kept)) {
                // A page that was open while a colleague closed this one still offers the form. "Couldn't reach them" from
                // it would open the follow-up again and start the emails to someone who was reached. A note that they were
                // reached is still taken: it is worth keeping, and it starts nothing.
                if (status == WCF_Outreach.UNREACHABLE && !isOpen(now)) { send(409, err('closed')); return; }
                o.Status__c = now.Status__c;
                o.Log__c = now.Log__c;   // with a colleague's line from a moment ago, so this one is added after it, not over it
                // One line of history each: a note typed on two lines would put its second line above its first.
                note = note.replaceAll('\\s+', ' ').trim();
                WCF_Outreach__c updated = WCF_Outreach.setStatus(o, status, UserInfo.getName(), note);
                if (updated == null) { send(400, err('bad_request')); return; }
                if (key != null) update kept;
            }
            send(200, new Map<String, Object>{ 'ok' => true, 'item' => item(loadAsUser(oid)) });   // read again: recording Unable to Reach also moves it to its group
        } catch (System.DmlException e) {
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppApi POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // ── assign / follow-up ────────────────────────────────────────────────────

    public static Boolean canEdit(Id oid) {
        List<UserRecordAccess> acc = [SELECT RecordId, HasEditAccess FROM UserRecordAccess
            WHERE UserId = :UserInfo.getUserId() AND RecordId = :oid];
        return !acc.isEmpty() && acc[0].HasEditAccess;
    }

    /** Loads the row as the user (object + field read check). Null if not visible. */
    public static WCF_Outreach__c loadAsUser(Id oid) {
        List<WCF_Outreach__c> rows = Database.query(OFIELDS + 'WHERE Id = :oid LIMIT 1', AccessLevel.USER_MODE);
        return rows.isEmpty() ? null : rows[0];
    }

    /** Still someone's work: waiting, a high-risk result that was reached but not finished, or in the couldn't-reach group. */
    public static Boolean isOpen(WCF_Outreach__c o) {
        return o.Status__c == WCF_Outreach.PENDING || (o.Reason__c == WCF_Outreach.REASON_RISK && o.Status__c == WCF_Outreach.CONTACTED) || WCF_OutreachRetry.inGroup(o);
    }

    public static String withLine(String log, String line) {
        String out = String.isBlank(log) ? line : log + '\n' + line;
        return out.length() > 32000 ? out.right(32000) : out;
    }

    static void assign(Map<String, Object> body) {
        Id oid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, WCF_Outreach__c.SObjectType);
        if (oid == null || !body.containsKey('userId')) { send(400, err('bad_request')); return; }
        Object raw = body.get('userId');
        Id uid = null;
        String name = null;
        if (raw != null) {
            uid = toId(raw instanceof String ? (String) raw : null, User.SObjectType);
            name = uid == null ? null : WCF_AppStaff.nameOf(uid);
            if (name == null) { send(400, err('bad_user')); return; }   // only WCF app users can be assigned
        }
        if (!canEdit(oid)) { send(403, err('forbidden')); return; }
        WCF_Outreach__c o = loadAsUser(oid);
        if (o == null) { send(404, err('not_found')); return; }
        if (refused(o)) return;
        // A flagged follow-up goes only to someone who can see the flag, and never to the person it is about.
        // Nor to someone on another track: Salesforce would hide it from them, and nobody would work it.
        if (uid != null && ((WCF_AppSafety.isFlag(o.Reason__c) ? !WCF_AppSafety.responders().contains(uid) : !WCF_AppStaff.canWork(uid, o.Reason__c))
                || WCF_AppSafety.isOwnFor(uid, o.Contact__c))) { send(400, err('bad_user')); return; }
        if (o.Assigned_To__c == uid) { send(200, new Map<String, Object>{ 'ok' => true, 'item' => item(o) }); return; }
        String what = uid == null ? 'Unassigned' : (uid == UserInfo.getUserId() ? 'Claimed' : 'Assigned to ' + name.left(80));
        String line = WCF_Outreach.stamp(System.now()) + ' | ' + UserInfo.getName().left(80) + ' | ' + what;
        // The user must be able to edit this field (FLS) and this record (checked above); the log line is
        // written by the app the same way setStatus writes it, so staff don't need edit on Log__c.
        if (!Schema.sObjectType.WCF_Outreach__c.fields.Assigned_To__c.isUpdateable()) { send(403, err('forbidden')); return; }
        update new WCF_Outreach__c(Id = oid, Assigned_To__c = uid, Log__c = withLine(o.Log__c, line));
        send(200, new Map<String, Object>{ 'ok' => true, 'item' => item(loadAsUser(oid)) });
    }

    static void followUp(Map<String, Object> body) {
        Id oid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, WCF_Outreach__c.SObjectType);
        if (oid == null || !body.containsKey('date')) { send(400, err('bad_request')); return; }
        Object raw = body.get('date');
        Date d = null;
        if (raw != null) {
            String s = raw instanceof String ? (String) raw : '';
            if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', s)) { send(400, err('bad_date')); return; }
            try { d = Date.valueOf(s); } catch (Exception e) { send(400, err('bad_date')); return; }
            if (String.valueOf(d) != s) { send(400, err('bad_date')); return; }          // e.g. 2026-02-30
            Date today = todayEt();
            if (d < today || d > today.addDays(366)) { send(400, err('bad_date')); return; }
        }
        if (!canEdit(oid)) { send(403, err('forbidden')); return; }
        WCF_Outreach__c o = loadAsUser(oid);
        if (o == null) { send(404, err('not_found')); return; }
        if (refused(o)) return;
        if (o.Follow_Up_On__c == d) { send(200, new Map<String, Object>{ 'ok' => true, 'item' => item(o) }); return; }
        String what = d == null ? 'Follow-up date cleared'
            : 'Follow-up set for ' + DateTime.newInstance(d, Time.newInstance(12, 0, 0, 0)).format('EEE, MMM d, yyyy');
        String line = WCF_Outreach.stamp(System.now()) + ' | ' + UserInfo.getName().left(80) + ' | ' + what;
        if (!Schema.sObjectType.WCF_Outreach__c.fields.Follow_Up_On__c.isUpdateable()) { send(403, err('forbidden')); return; }
        update new WCF_Outreach__c(Id = oid, Follow_Up_On__c = d, Log__c = withLine(o.Log__c, line));
        send(200, new Map<String, Object>{ 'ok' => true, 'item' => item(loadAsUser(oid)) });
    }

    /** Their own record, or a flag they don't hold the role for: answered here, true when refused. */
    public static Boolean refused(WCF_Outreach__c o) {
        if (WCF_AppSafety.isOwn(o.Contact__c)) { send(403, err('own_record')); return true; }
        if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) { send(403, err('forbidden')); return true; }
        return false;
    }

    /** Today in Eastern time (WCF's working day), not the server's UTC date. */
    public static Date todayEt() {
        return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York'));
    }

    // ── data ──────────────────────────────────────────────────────────────────

    /** What the app needs to know about the signed-in person to lay out their pages. Never what decides access. */
    static Map<String, Object> me() {
        List<Object> roles = new List<Object>();
        for (String p : MENU_ROLES) if (FeatureManagement.checkPermission(p)) roles.add(p);
        return new Map<String, Object>{ 'agents' => FeatureManagement.checkPermission(PERM_AGENT), 'track' => WCF_AppTracks.mine(), 'roles' => roles,
            'flags' => WCF_AppSafety.canSeeFlags() };
    }

    /** How many follow-ups one list carries, and how many of each kind are read. A test reads fewer. */
    static final Integer WORK_ROWS = 500;
    @TestVisible static Integer readRows = 1000;
    /** There were more open follow-ups than readRows of a kind, so the list can't be the whole of it. */
    static Boolean notAllRead = false;

    /**
     * Open follow-ups. High-risk results and people who asked for a call are read on their own, so a long line of older inquiries can
     * never push a new one off the list (it did past 500, when one query took the oldest first).
     */
    static List<WCF_Outreach__c> openOutreach() {
        List<String> urgent = new List<String>{ WCF_Outreach.REASON_RISK, REASON_CALL };
        // The list never shows the log, and a thousand of them would be heavy to load.
        String q = OFIELDS.remove('Log__c, ') + 'WHERE ' + WCF_OutreachRetry.WORK_WHERE, last = ' ORDER BY Opened_On__c ASC LIMIT :readRows';
        List<WCF_Outreach__c> out = Database.query(q + ' AND Reason__c IN :urgent' + last, AccessLevel.USER_MODE);
        List<WCF_Outreach__c> rest = Database.query(q + ' AND (Reason__c = null OR Reason__c NOT IN :urgent)' + last, AccessLevel.USER_MODE);
        notAllRead = out.size() == readRows || rest.size() == readRows;
        out.addAll(rest);
        return out;
    }

    static Map<String, Object> home() {
        List<WCF_Outreach__c> open = openOutreach();
        List<Map<String, Object>> all = items(open, 'all', open.size());
        Integer risk = 0, overdue = 0, interest = 0, k9 = 0, community = 0, mine = 0, calls = 0, unreached = 0;
        for (Map<String, Object> i : all) {
            String r = (String) i.get('reason');
            if (r == WCF_Outreach.REASON_RISK) risk++;
            if (r == REASON_CALL) calls++;
            if (r == WCF_Outreach.REASON_INTEREST) interest++;
            if (i.get('track') == 'k9') k9++;
            if (i.get('track') == 'community') community++;
            if (i.get('overdue') == true) overdue++;
            if (i.get('mine') == true) mine++;
            if (i.get('trying') != null) unreached++;
        }
        List<Map<String, Object>> top = new List<Map<String, Object>>();
        for (Integer k = 0; k < Math.min(10, all.size()); k++) top.add(all[k]);
        Boolean flags = WCF_AppSafety.canSeeFlags();
        List<Object> tiles = new List<Object>{ tile('mine', 'Assigned to me', mine, 'Open follow-ups you have claimed or been given', 'mine') };
        // Only staff with a response duty see that high-risk follow-ups exist at all.
        if (flags) tiles.add(tile('risk', 'High-risk follow-ups', risk, 'Open high-risk outreach: not yet contacted, not reached, or contacted and not closed', 'risk'));
        tiles.add(tile('overdue', 'Overdue', overdue, 'Past its follow-up date, or not contacted yet: high-risk after 1 day, everything else after 2 days', 'overdue'));
        tiles.add(tile('unreached', 'Couldn\'t reach', unreached, 'Staff tried and couldn\'t reach them. They stay here until someone does', 'unreached'));
        // Someone on a track gets their own track's tiles; a tile that is always 0 would only mislead.
        if (!WCF_AppTracks.closed(WCF_AppTracks.RESILIENCY)) {
            tiles.add(tile('calls', 'Asked for a call', calls, 'Members who pressed "Ask WCF to call me" in the app', 'calls'));
            tiles.add(tile('interest', 'New Resiliency interest', interest, 'Interest forms waiting for a first contact', 'interest'));
        }
        if (!WCF_AppTracks.closed(WCF_AppTracks.K9)) tiles.add(tile('k9', 'Service dog applicants waiting', k9, 'Applications waiting for outreach', 'k9'));
        if (!WCF_AppTracks.closed(WCF_AppTracks.COMMUNITY))
            tiles.add(tile('community', 'Inquiries and volunteers', community, 'Website, partner and volunteer inquiries waiting for follow-up', 'community'));
        return new Map<String, Object>{ 'asOf' => nowIso(), 'tiles' => tiles, 'work' => top, 'safety' => WCF_AppSafety.roles() };
    }

    static Map<String, Object> tile(String key, String label, Integer n, String why, String filter) {
        return new Map<String, Object>{ 'key' => key, 'label' => label, 'count' => n, 'hint' => why, 'filter' => filter };
    }

    public static String track(String reason) {
        if (reason == WCF_Outreach.REASON_SERVICE_DOG) return 'k9';
        if (reason == WCF_Outreach.REASON_RISK || reason == WCF_Outreach.REASON_INTEREST || reason == REASON_CALL || reason == WCF_BaselineComparison.REASON_FOLLOW_UP) return 'resiliency';
        return 'community';
    }

    public static Integer priority(String reason) {
        if (reason == WCF_Outreach.REASON_RISK) return 1;
        if (reason == WCF_Outreach.REASON_SERVICE_DOG || reason == WCF_Outreach.REASON_INTEREST || reason == REASON_CALL || reason == WCF_BaselineComparison.REASON_FOLLOW_UP) return 2;
        return 3;
    }

    static Integer ageDays(WCF_Outreach__c o) {
        if (o.Opened_On__c == null) return 0;
        return Math.max(0, (Integer) Math.floor((System.now().getTime() - o.Opened_On__c.getTime()) / 86400000.0));
    }

    public static Boolean overdue(WCF_Outreach__c o) {
        Boolean open = o.Status__c == WCF_Outreach.PENDING || (o.Reason__c == WCF_Outreach.REASON_RISK && o.Status__c == WCF_Outreach.CONTACTED);
        open = open || WCF_OutreachRetry.inGroup(o);
        if (o.Follow_Up_On__c != null) return open && o.Follow_Up_On__c < todayEt();   // a set date replaces the age rule
        if (o.Status__c != WCF_Outreach.PENDING) return false;
        return ageDays(o) > (o.Reason__c == WCF_Outreach.REASON_RISK ? 1 : 2);
    }

    static String nextAction(WCF_Outreach__c o) {
        if (WCF_OutreachRetry.inGroup(o)) return o.Retry_State__c == WCF_OutreachRetry.DECIDE ? 'Decide what to do next' : 'Try calling again';
        if (o.Reason__c == WCF_Outreach.REASON_RISK) return o.Status__c == WCF_Outreach.CONTACTED ? 'Finish the follow-up call' : 'Call today';
        if (o.Reason__c == WCF_Outreach.REASON_SERVICE_DOG) return 'Call the applicant about next steps';
        if (o.Reason__c == WCF_Outreach.REASON_INTEREST) return 'Welcome call and intake reminder';
        if (o.Reason__c == REASON_CALL) return String.isBlank(o.Member_Note__c) ? 'Call them back: they asked in the app' : 'Call them back: read their note first';
        if (o.Reason__c == WCF_BaselineComparison.REASON_FOLLOW_UP) return 'Check in by phone after their check-in results';
        return 'Reply to the inquiry';
    }

    public static Map<String, Object> item(WCF_Outreach__c o) {
        return new Map<String, Object>{
            'id' => o.Id, 'ref' => o.Name, 'reason' => o.Reason__c, 'track' => track(o.Reason__c), 'status' => o.Status__c,
            'priority' => priority(o.Reason__c), 'personId' => o.Contact__c,
            'personName' => o.Contact__r == null ? leadName(o.Id) : o.Contact__r.Name,
            'phone' => reach(o.Id).phone, 'email' => reach(o.Id).email,
            'openedOn' => iso(o.Opened_On__c), 'lastUpdateOn' => iso(o.Last_Update_On__c), 'lastUpdateBy' => o.Last_Update_By__c,
            'ageDays' => ageDays(o), 'overdue' => overdue(o), 'nextAction' => nextAction(o),
            'assignedToId' => o.Assigned_To__c, 'assignedToName' => o.Assigned_To__r == null ? null : o.Assigned_To__r.Name,
            'mine' => o.Assigned_To__c != null && o.Assigned_To__c == UserInfo.getUserId(),
            'followUpOn' => o.Follow_Up_On__c == null ? null : String.valueOf(o.Follow_Up_On__c),
            'trying' => WCF_OutreachRetry.trying(o), 'withVolunteer' => holder(o)
        };
    }

    /** Which outreach volunteer has an inquiry now (WCF_OutreachVolunteers), so staff don't answer it as well. Only those three reasons can be handed over. */
    static Map<Id, String> held = new Map<Id, String>();
    static void loadHolders(List<WCF_Outreach__c> rows) {
        Set<Id> ask = new Set<Id>();
        for (WCF_Outreach__c o : rows) if (COMMUNITY.contains(o.Reason__c)) ask.add(o.Id);
        for (Id i : ask) held.put(i, null);
        held.putAll(WCF_OutreachVolunteers.holders(ask));
    }
    static String holder(WCF_Outreach__c o) {
        if (COMMUNITY.contains(o.Reason__c) && !held.containsKey(o.Id)) loadHolders(new List<WCF_Outreach__c>{ o });
        return held.get(o.Id);
    }

    /**
     * Website and partner inquiries belong to a Lead, not a Contact. Their names are read separately, so staff
     * without access to Leads still get the rest of their work list (the name then reads "Unknown person").
     */
    static Map<Id, String> leadNames = new Map<Id, String>();
    static void loadLeadNames(Set<Id> ids) {
        for (Id i : ids) if (!leadNames.containsKey(i)) leadNames.put(i, 'Unknown person');
        try {
            for (WCF_Outreach__c o : [SELECT Id, Lead__r.Name FROM WCF_Outreach__c WHERE Id IN :ids AND Lead__c != null WITH USER_MODE])
                if (o.Lead__r != null) leadNames.put(o.Id, o.Lead__r.Name);
        } catch (Exception e) { System.debug(LoggingLevel.WARN, 'WCF_AppApi lead names ' + e.getTypeName()); }
    }
    static String leadName(Id outreachId) {
        if (!leadNames.containsKey(outreachId)) loadLeadNames(new Set<Id>{ outreachId });
        return leadNames.get(outreachId);
    }

    /**
     * How to reach each person: the number and address on their Contact or Lead (Seth, Dec 23 2026: "we should be able to see
     * their phone number, email"). Read apart from the list and as the signed-in person, so someone whose Salesforce access
     * leaves these fields out still gets their work list, without them.
     */
    public class Reach { public String phone; public String email; }
    /**
     * The number to call: mobile, then Phone, then Home. The intake, on the website and in the app, saves the number someone types as
     * Home Phone, and for many it is the only one. A role that can't read Home Phone still gets the other two.
     */
    public static String homePhone(String via) { return Schema.SObjectType.Contact.fields.HomePhone.isAccessible() ? ', ' + via + 'HomePhone' : ''; }
    public static String phoneOf(Contact c) {
        for (String f : new List<String>{ 'MobilePhone', 'Phone', 'HomePhone' })
            if (c != null && c.isSet(f) && String.isNotBlank((String) c.get(f))) return (String) c.get(f);
        return null;
    }
    static Map<Id, Reach> reaches = new Map<Id, Reach>();
    static void loadReach(Set<Id> ids) {
        for (Id i : ids) if (!reaches.containsKey(i)) reaches.put(i, new Reach());
        try {
            for (WCF_Outreach__c o : Database.query('SELECT Id, Contact__r.Email, Contact__r.MobilePhone, Contact__r.Phone' + homePhone('Contact__r.')
                    + ' FROM WCF_Outreach__c WHERE Id IN :ids AND Contact__c != null', AccessLevel.USER_MODE))
                if (o.Contact__r != null) keep(o.Id, phoneOf(o.Contact__r), null, o.Contact__r.Email);
        } catch (Exception e) { System.debug(LoggingLevel.WARN, 'WCF_AppApi reach ' + e.getTypeName()); }
        Boolean leads = false;
        for (Id i : ids) if (reaches.get(i).phone == null && reaches.get(i).email == null) leads = true;
        if (!leads) return;
        try {
            for (WCF_Outreach__c o : [SELECT Id, Lead__r.Email, Lead__r.MobilePhone, Lead__r.Phone FROM WCF_Outreach__c WHERE Id IN :ids AND Contact__c = null AND Lead__c != null WITH USER_MODE])
                if (o.Lead__r != null) keep(o.Id, o.Lead__r.MobilePhone, o.Lead__r.Phone, o.Lead__r.Email);
        } catch (Exception e) { System.debug(LoggingLevel.WARN, 'WCF_AppApi lead reach ' + e.getTypeName()); }
    }
    static void keep(Id outreachId, String mobile, String phone, String email) {
        Reach r = reaches.get(outreachId);
        r.phone = String.isNotBlank(mobile) ? mobile : (String.isBlank(phone) ? null : phone);
        r.email = String.isBlank(email) ? null : email;
    }
    public static Reach reach(Id outreachId) {
        if (!reaches.containsKey(outreachId)) loadReach(new Set<Id>{ outreachId });
        return reaches.get(outreachId);
    }

    /** Filtered + sorted: priority, then overdue first, then oldest first. */
    static List<Map<String, Object>> items(List<WCF_Outreach__c> rows, String f, Integer max) {
        List<ItemSort> s = new List<ItemSort>();
        Set<Id> noContact = new Set<Id>();
        for (WCF_Outreach__c o : rows) if (o.Contact__c == null) noContact.add(o.Id);
        if (!noContact.isEmpty()) loadLeadNames(noContact);
        Set<Id> shown = new Set<Id>();
        for (WCF_Outreach__c o : rows) if (!WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) shown.add(o.Id);
        if (!shown.isEmpty()) loadReach(shown);
        loadHolders(rows);
        for (WCF_Outreach__c o : rows) {
            if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) continue;   // flags for responders only; never their own case
            String t = track(o.Reason__c);
            Boolean keep = f == 'all'
                || (f == 'overdue' && overdue(o))
                || (f == 'risk' && o.Reason__c == WCF_Outreach.REASON_RISK)
                || (f == 'interest' && o.Reason__c == WCF_Outreach.REASON_INTEREST)
                || (f == 'k9' && t == 'k9')
                || (f == 'community' && t == 'community')
                || (f == 'mine' && o.Assigned_To__c != null && o.Assigned_To__c == UserInfo.getUserId())
                || (f == 'unassigned' && o.Assigned_To__c == null)
                || (f == 'calls' && o.Reason__c == REASON_CALL)
                || (f == 'unreached' && WCF_OutreachRetry.inGroup(o));
            if (keep) s.add(new ItemSort(item(o)));
        }
        s.sort();
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (ItemSort x : s) { if (out.size() >= max) break; out.add(x.m); }
        return out;
    }

    class ItemSort implements Comparable {
        Map<String, Object> m;
        ItemSort(Map<String, Object> m) { this.m = m; }
        public Integer compareTo(Object other) {
            Map<String, Object> b = ((ItemSort) other).m;
            Integer d = (Integer) m.get('priority') - (Integer) b.get('priority');
            if (d != 0) return d;
            Integer ov = (b.get('overdue') == true ? 1 : 0) - (m.get('overdue') == true ? 1 : 0);
            if (ov != 0) return ov;
            return (Integer) b.get('ageDays') - (Integer) m.get('ageDays');
        }
    }

    @TestVisible static Map<String, Object> person(Id cid) {
        List<Contact> cs = Database.query('SELECT Id, Name, Email, MobilePhone, Phone, MailingCity, MailingState' + homePhone('') + ' FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        if (cs.isEmpty()) return null;
        Contact c = cs[0];
        List<Object> tracks = new List<Object>();
        try {
            // WCF_TrackChecklist reads in system mode, so who may see each program is asked here.
            Boolean dogOk = WCF_AppTracks.opens(WCF_AppTracks.K9), resOk = WCF_AppTracks.opens(WCF_AppTracks.RESILIENCY);
            Map<String, List<WCF_TrackChecklist.Step>> st = dogOk || resOk ? WCF_TrackChecklist.steps(cid) : new Map<String, List<WCF_TrackChecklist.Step>>();
            if (dogOk && st.containsKey(WCF_TrackChecklist.TRACK_DOG)) {
                WCF_TrackChecklist.Ctx ctx = WCF_TrackChecklist.dogCtx(cid);
                String stage = ctx.dog == null || String.isBlank(ctx.dog.Service_Dog_Stage__c) ? 'Application on file' : ctx.dog.Service_Dog_Stage__c;
                tracks.add(trackOut('k9', 'Service Dog Program', stage, st.get(WCF_TrackChecklist.TRACK_DOG)));
            }
            if (resOk && st.containsKey(WCF_TrackChecklist.TRACK_RES)) {
                WCF_TrackChecklist.Res r = WCF_TrackChecklist.resiliency(new Set<Id>{ cid }).get(cid);
                tracks.add(trackOut('resiliency', 'Resiliency Program', r == null ? WCF_TrackChecklist.RES_NONE : r.state(), st.get(WCF_TrackChecklist.TRACK_RES)));
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'WCF_AppApi checklist ' + e.getMessage()); // never fail the page on the checklist
        }
        List<Object> outs = new List<Object>();
        List<WCF_Outreach__c> theirs = Database.query(OFIELDS + 'WHERE Contact__c = :cid ORDER BY Opened_On__c DESC LIMIT 50', AccessLevel.USER_MODE);
        loadHolders(theirs);
        for (WCF_Outreach__c o : theirs) {
            if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) continue;
            List<String> log = String.isBlank(o.Log__c) ? new List<String>() : o.Log__c.split('\n');
            List<String> newest = new List<String>();
            for (Integer k = log.size() - 1; k >= 0; k--) if (String.isNotBlank(log[k])) newest.add(log[k]);
            Boolean open = isOpen(o);
            outs.add(new Map<String, Object>{
                'id' => o.Id, 'ref' => o.Name, 'reason' => o.Reason__c, 'status' => o.Status__c,
                'openedOn' => iso(o.Opened_On__c), 'lastUpdateOn' => iso(o.Last_Update_On__c), 'lastUpdateBy' => o.Last_Update_By__c,
                'log' => newest, 'memberNote' => o.Member_Note__c, 'open' => open, 'trying' => WCF_OutreachRetry.trying(o), 'withVolunteer' => holder(o),
                'assignedToId' => o.Assigned_To__c, 'assignedToName' => o.Assigned_To__r == null ? null : o.Assigned_To__r.Name,
                'followUpOn' => o.Follow_Up_On__c == null ? null : String.valueOf(o.Follow_Up_On__c)
            });
        }
        return new Map<String, Object>{
            'asOf' => nowIso(),
            'person' => new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'email' => c.Email,
                'phone' => phoneOf(c),
                'city' => c.MailingCity, 'state' => c.MailingState, 'photo' => photoOf(cid) != null
            },
            'tracks' => tracks,
            'outreach' => outs,
            'canViewScores' => WCF_AppSafety.canSeeScores()
        };
    }

    /** Their current profile photo, or null (WCF_MemberPhoto: the File on the Contact). */
    static Id photoOf(Id cid) { return WCF_MemberPhoto.photosFor(new Set<Id>{ cid }).get(cid); }

    static Map<String, Object> trackOut(String key, String label, String current, List<WCF_TrackChecklist.Step> steps) {
        List<Object> out = new List<Object>();
        for (WCF_TrackChecklist.Step s : steps) {
            out.add(new Map<String, Object>{
                'label' => s.label, 'done' => s.done == true,
                'date' => s.onDate == null ? null : String.valueOf(s.onDate), 'note' => s.note == null ? '' : s.note
            });
        }
        return new Map<String, Object>{ 'key' => key, 'label' => label, 'current' => current, 'steps' => out };
    }

    // ── plumbing ──────────────────────────────────────────────────────────────

    @TestVisible static String route(String uri) {
        if (uri == null) return '';
        String u = uri.substringBefore('?');
        return u.substringAfter('/wcfapp/v1/').removeEnd('/').toLowerCase();
    }

    public static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }

    public static String iso(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    public static String nowIso() { return iso(System.now()); }
    public static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }

    public static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
