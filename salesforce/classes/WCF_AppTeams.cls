/**
 * WCF_AppTeams: the Resiliency team builder in the WCF web app (Dec 22 2026). Called AS THE SIGNED-IN STAFF USER, like
 * WCF_AppApi: "with sharing" and USER_MODE, so each person sees and changes only what their own Salesforce access allows.
 *
 *   GET  /services/apexrest/wcfapp/v1/teams/<Cohort Id>
 *        The cohort's three teams (Alpha, Bravo, Charlie) and who isn't on one yet: each person's enrollment, name, status
 *        and where they stand in their team's Google Chat space, and each team's space link.
 *   POST /services/apexrest/wcfapp/v1/teams/<Cohort Id>
 *        {"moves":[{"id":"<Program_Enrollment__c Id>","from":"Alpha"|null,"to":"Bravo"|null}]}
 *        Sets Team on each enrollment (null takes someone off their team). All or nothing. 409 {"error":"changed"} with the
 *        current board when someone's team is no longer "from" (another person, or the Week 1 placement, got there first).
 *   POST /services/apexrest/wcfapp/v1/teams/<Cohort Id>/sync
 *        Runs the Google Chat step (WCF_TeamChat) for this cohort now instead of at the next hourly run: creates any team
 *        space that is missing, then adds, moves and emails people. Only while the WCF Team Chat setting is on.
 *
 * Everything else stays as Salesforce already does it (Oct 2026): WCF_TeamMidpoint places Week 1 attendees on the smallest
 * team, and the hourly WCF_TeamChat run creates each team's space and adds, moves, removes and emails people. Changing a
 * team here is the same as changing Team on the enrollment in Salesforce.
 *
 * Never returned: email addresses, Chat Email, the Chat Status text (it holds the address), scores, notes or flags.
 * A staff member's own enrollment is listed but they can't move it (WCF_AppSafety.isOwn). The shared staff mailboxes' test
 * enrollments are left out, as the automation leaves them out (WCF_Teams.isStaff).
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Access: the WCF_App_User permission set, plus read on
 * cohorts and enrollments and, to change teams, edit on Program_Enrollment__c.Team__c. Contract mirrored in worker/teams.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/teams/*')
global with sharing class WCF_AppTeams {
    public static final Set<String> IN_CLASS = new Set<String>{ 'Enrolled', 'Active' };
    public static final String DONE = 'Completed';
    static final Integer MAX_PEOPLE = 200;
    static final Integer MAX_MOVES = 100;
    @TestVisible static List<Id> queued = new List<Id>();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            List<String> parts = route(req.requestURI);
            Id cid = parts.size() == 1 ? toId(parts[0], Cohort__c.SObjectType) : null;
            if (cid == null || !req.params.isEmpty()) { send(400, err('bad_request')); return; }
            if (!teamReadable()) { send(403, err('no_team_access')); return; }
            Cohort__c c = cohortOf(cid);
            if (c == null) { send(404, err('not_found')); return; }
            send(200, board(c));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTeams GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            List<String> parts = route(req.requestURI);
            Id cid = parts.isEmpty() ? null : toId(parts[0], Cohort__c.SObjectType);
            Boolean sync = parts.size() == 2 && parts[1] == 'sync';
            if (cid == null || !req.params.isEmpty() || (parts.size() != 1 && !sync)) { send(404, err('not_found')); return; }
            if (!teamReadable()) { send(403, err('no_team_access')); return; }
            Cohort__c c = cohortOf(cid);
            if (c == null) { send(404, err('not_found')); return; }
            if (!editable()) { send(403, err('forbidden')); return; }
            if (c.Status__c == DONE) { send(409, err('finished')); return; }
            if (sync) { syncNow(c); return; }

            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            List<Move> moves = parseMoves(body);
            if (moves == null) { send(400, err('bad_request')); return; }
            save(c, moves);
        } catch (System.DmlException e) {
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTeams POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== the board ===========================

    static Cohort__c cohortOf(Id cid) {
        List<Cohort__c> cs = Database.query('SELECT Id, Name, Status__c FROM Cohort__c WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        return cs.isEmpty() ? null : cs[0];
    }

    /** May this user change Team at all? (Record-level edit is checked on each save.) */
    static Boolean editable() { return Schema.SObjectType.Program_Enrollment__c.fields.Team__c.isUpdateable(); }

    /** Without read on Team nothing here can load: say so, so the app can name what's missing (not the app's own permission set). */
    static Boolean teamReadable() { return Schema.SObjectType.Program_Enrollment__c.fields.Team__c.isAccessible(); }

    public static Map<String, Object> board(Cohort__c c) {
        Id cid = c.Id;
        Set<String> inClass = IN_CLASS;
        List<Program_Enrollment__c> rows = Database.query('SELECT Id, Contact__c, Contact__r.Name, Status__c, Team__c FROM Program_Enrollment__c '
            + 'WHERE Cohort__c = :cid AND (Status__c IN :inClass OR Team__c != null) '
            + 'ORDER BY Contact__r.LastName, Contact__r.FirstName LIMIT ' + MAX_PEOPLE, AccessLevel.USER_MODE);
        Set<Id> ids = new Map<Id, Program_Enrollment__c>(rows).keySet();
        Set<Id> mailboxes = mailboxes(ids);
        Set<Id> own = WCF_AppSafety.ownContacts();

        // When Week 1 is, whether its placement has run, and whether the hourly run looks after this cohort. Optional.
        Cohort__c more = null;
        try {
            more = (Cohort__c) Database.query('SELECT Session_1_Date__c, Teams_Midpoint_Done__c, Automation_Enabled__c FROM Cohort__c '
                + 'WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE)[0];
        } catch (Exception e) {
            more = null;
        }

        // Where each person stands in Google Chat: only when this user may read the chat fields and the sync is on.
        Boolean chatOn = WCF_TeamChat.enabled();
        Boolean chatReadable = true;
        Map<Id, Program_Enrollment__c> chat = new Map<Id, Program_Enrollment__c>();
        Cohort__c spaces = null;
        try {
            chat = new Map<Id, Program_Enrollment__c>((List<Program_Enrollment__c>) Database.query('SELECT Id, Team__c, Chat_Team__c, '
                + 'Chat_Status__c, Chat_Membership__c FROM Program_Enrollment__c WHERE Id IN :ids', AccessLevel.USER_MODE));
            spaces = (Cohort__c) Database.query('SELECT Chat_Space_Alpha__c, Chat_Space_Bravo__c, Chat_Space_Charlie__c, Chat_Space_Alpha_URL__c, '
                + 'Chat_Space_Bravo_URL__c, Chat_Space_Charlie_URL__c FROM Cohort__c WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE)[0];
        } catch (Exception e) {
            chatReadable = false;
        }

        Boolean finished = c.Status__c == DONE;
        Boolean canEdit = editable() && !finished;
        List<Object> people = new List<Object>();
        for (Program_Enrollment__c pe : rows) {
            if (mailboxes.contains(pe.Id)) continue;
            Boolean inIt = IN_CLASS.contains(pe.Status__c);
            Boolean mine = own.contains(pe.Contact__c);
            people.add(new Map<String, Object>{
                'id' => pe.Id, 'personId' => pe.Contact__c, 'name' => pe.Contact__r == null ? 'Unknown person' : pe.Contact__r.Name,
                'status' => pe.Status__c, 'team' => team(pe.Team__c), 'inClass' => inIt, 'own' => mine,
                // Someone who has left can only be taken off their team (which takes them out of its space).
                'movable' => canEdit && !mine && (inIt || pe.Team__c != null),
                'chat' => chatOn && chatReadable ? chatState(chat.get(pe.Id)) : null
            });
        }
        List<Object> teams = new List<Object>();
        for (String t : WCF_Teams.TEAMS) {
            String space = spaces == null ? null : (String) spaces.get('Chat_Space_' + t + '__c');
            String url = spaces == null ? null : (String) spaces.get('Chat_Space_' + t + '_URL__c');
            teams.add(new Map<String, Object>{ 'name' => t, 'space' => String.isNotBlank(space), 'url' => String.isBlank(url) ? null : url });
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'available' => true,
            'cohort' => new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'finished' => finished,
                'week1' => more == null || more.Session_1_Date__c == null ? null : String.valueOf(more.Session_1_Date__c),
                'placedAt' => more == null || more.Teams_Midpoint_Done__c == null ? null : more.Teams_Midpoint_Done__c.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''),
                'automation' => more != null && more.Automation_Enabled__c == true
            },
            'canEdit' => canEdit,
            'chat' => new Map<String, Object>{ 'available' => chatReadable, 'on' => chatOn },
            'teams' => teams,
            'people' => people
        };
    }

    /** The staff mailboxes' own test enrollments, found without returning or needing to read anyone's email address. */
    static Set<Id> mailboxes(Set<Id> ids) {
        Set<String> boxes = WCF_Teams.STAFF_EMAILS;
        return new Map<Id, Program_Enrollment__c>([SELECT Id FROM Program_Enrollment__c WHERE Id IN :ids AND Contact__r.Email IN :boxes]).keySet();
    }

    static String team(String t) { return t != null && WCF_Teams.TEAMS.contains(t) ? t : null; }

    /** Short codes for WCF_TeamChat's Chat Status (the same reading as its rosterStatus), never the text itself. */
    @TestVisible static String chatState(Program_Enrollment__c pe) {
        if (pe == null) return null;
        String s = pe.Chat_Status__c == null ? '' : pe.Chat_Status__c;
        if (pe.Team__c == null) return pe.Chat_Membership__c != null ? 'removing' : null;
        if (pe.Chat_Team__c == pe.Team__c) return s.startsWith('Invited') ? 'invited' : 'in';
        if (s.startsWith('Waiting')) return 'waiting';
        if (s.startsWith('Could not')) return 'failed';
        return 'pending';
    }

    // =========================== saving ===========================

    public class Move {
        public Id id;
        public String fromTeam;
        public String toTeam;
    }

    /** Null unless every move is well formed: an enrollment Id, and "from"/"to" each a team or null. No repeats. */
    @TestVisible static List<Move> parseMoves(Map<String, Object> body) {
        if (body == null || body.size() != 1 || !(body.get('moves') instanceof List<Object>)) return null;
        List<Object> raw = (List<Object>) body.get('moves');
        if (raw.isEmpty() || raw.size() > MAX_MOVES) return null;
        Set<String> allowed = new Set<String>{ 'id', 'from', 'to' };
        List<Move> out = new List<Move>();
        Set<Id> seen = new Set<Id>();
        for (Object o : raw) {
            if (!(o instanceof Map<String, Object>)) return null;
            Map<String, Object> m = (Map<String, Object>) o;
            if (!allowed.containsAll(m.keySet()) || !m.containsKey('id') || !m.containsKey('from') || !m.containsKey('to')) return null;
            Move mv = new Move();
            mv.id = m.get('id') instanceof String ? toId((String) m.get('id'), Program_Enrollment__c.SObjectType) : null;
            if (mv.id == null || !seen.add(mv.id)) return null;
            for (String k : new List<String>{ 'from', 'to' }) {
                Object v = m.get(k);
                if (v != null && !(v instanceof String && WCF_Teams.TEAMS.contains((String) v))) return null;
            }
            mv.fromTeam = (String) m.get('from');
            mv.toTeam = (String) m.get('to');
            out.add(mv);
        }
        return out;
    }

    static void save(Cohort__c c, List<Move> moves) {
        Map<Id, Move> byId = new Map<Id, Move>();
        for (Move m : moves) byId.put(m.id, m);
        Set<Id> ids = byId.keySet();
        Id cid = c.Id;
        List<Program_Enrollment__c> rows = Database.query('SELECT Id, Contact__c, Status__c, Team__c FROM Program_Enrollment__c '
            + 'WHERE Id IN :ids AND Cohort__c = :cid', AccessLevel.USER_MODE);
        if (rows.size() != ids.size()) { send(400, err('bad_request')); return; }   // not in this cohort, or not visible
        if (!mailboxes(ids).isEmpty()) { send(400, err('bad_request')); return; }
        Set<Id> own = WCF_AppSafety.ownContacts();
        Boolean changed = false;
        List<Program_Enrollment__c> updates = new List<Program_Enrollment__c>();
        for (Program_Enrollment__c pe : rows) {
            Move m = byId.get(pe.Id);
            if (own.contains(pe.Contact__c)) { send(403, err('own_record')); return; }
            if (!IN_CLASS.contains(pe.Status__c) && m.toTeam != null) { send(400, err('not_in_class')); return; }
            if (team(pe.Team__c) != m.fromTeam || (pe.Team__c != null && team(pe.Team__c) == null)) { changed = true; continue; }
            if (pe.Team__c != m.toTeam) updates.add(new Program_Enrollment__c(Id = pe.Id, Team__c = m.toTeam));
        }
        if (changed) {
            Map<String, Object> b = board(c);
            b.put('error', 'changed');
            send(409, b);
            return;
        }
        if (!updates.isEmpty()) {
            Set<Id> need = new Map<Id, Program_Enrollment__c>(updates).keySet();
            Integer canEdit = 0;
            for (UserRecordAccess a : [SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = :UserInfo.getUserId() AND RecordId IN :need])
                if (a.HasEditAccess) canEdit++;
            if (canEdit != need.size()) { send(403, err('forbidden')); return; }
            Database.update(updates, true, AccessLevel.USER_MODE);
        }
        Map<String, Object> b = board(c);
        b.put('saved', updates.size());
        send(200, b);
    }

    // =========================== Google Chat now ===========================

    /**
     * Queues WCF_TeamChat for this cohort, as this user: it creates the missing team spaces and adds, moves and emails
     * people. The user needs access to the WCF_Google_Chat credential's principal, as whoever runs the hourly job does.
     * What it did reaches staff in the usual "WCF team spaces" email.
     */
    static void syncNow(Cohort__c c) {
        if (!WCF_TeamChat.enabled()) { send(409, err('chat_off')); return; }
        if (Limits.getQueueableJobs() >= Limits.getLimitQueueableJobs()) { send(503, err('busy')); return; }
        // Tests count the request instead: the job itself calls Google, and its own tests cover it.
        if (Test.isRunningTest()) queued.add(c.Id); else System.enqueueJob(new WCF_TeamChat(new Set<Id>{ c.Id }));
        send(202, new Map<String, Object>{ 'queued' => true });
    }

    // =========================== plumbing ===========================

    /** "<Cohort Id>" or "<Cohort Id>/sync", split. */
    @TestVisible static List<String> route(String uri) {
        String rest = uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/teams/').removeEnd('/');
        return String.isBlank(rest) ? new List<String>() : rest.split('/');
    }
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
