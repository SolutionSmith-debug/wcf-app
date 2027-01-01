/**
 * WCF_AppTodo: what is waiting on the signed-in staff member, for My work in the WCF web app (Seth, Dec 23 2026:
 * "My work shows everything waiting on each person"). Reads only: the work itself is done on each area's own page.
 *
 *   GET /services/apexrest/wcfapp/v1/todo/list
 *       { asOf, today, tracks, areas: { <area>: [rows] }, failed: [<area>], store }
 *
 * Which areas a person gets follows each area's own rule, checked again here: an area they may not work in is left out
 * altogether, and nothing says that it exists. "May work in" means they can do the thing that takes a row off the list
 * (mark a binder mailed, mark a quiz, close a form problem), not only read it. An area that breaks is named in "failed",
 * so the app can say so, and never takes the rest of the list with it.
 *
 * Tracks (Seth, Dec 23 2026: "make management for tracks"): whoever holds a track's custom permission manages it, and
 * My work opens on their track. Nobody has to hold one: without any, every area they may work in is theirs. A track
 * permission opens nothing by itself. checkPermission answers false for a permission the org doesn't have yet.
 *
 * Follow-ups come from WCF_AppApi (/work), dog records from WCF_AppHandler (/due) and shop orders from the website: the
 * app joins them. Rows carry names, kinds, dates and counts. Never scores, high-risk flags, notes, answers, a request's or
 * a board item's wording, a post's words, or a gift's amount. Nobody gets a row about their own participant record.
 *
 * Staff members' AI agents never get this list (worker/agent-tools.ts reads follow-ups only). This longer URL mapping
 * wins over WCF_AppApi's /wcfapp/v1/*. Access: the WCF_App_User permission set. Contract mirrored in worker/todo.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/todo/*')
global with sharing class WCF_AppTodo {
    /** Every area this class can answer for, in no special order: the app sorts them. */
    public static final List<String> AREAS = new List<String>{
        'asks', 'approvals', 'approved', 'boardActions', 'boardNotes', 'boardMeetings', 'formErrors', 'binders', 'missedSessions', 'recordings', 'weeklyChecks', 'classQuestions', 'classRecords', 'quizzes', 'dogQuestions', 'uploads', 'sessions', 'heats', 'dogReviews', 'paidApps',
        'posts', 'volunteerHours', 'hoursToApprove', 'leaderboard', 'grants', 'recurring', 'thanks', 'giftCheck', 'registrations', 'cards', 'invoices', 'feedback', 'social', 'bookings', 'meetings', 'volunteerOutreach'
    };
    /** The app's name for a track, and the custom permission of whoever manages it. */
    public static final Map<String, String> TRACK_PERMS = new Map<String, String>{
        'resiliency' => 'WCF_Track_Resiliency', 'k9' => 'WCF_Track_K9', 'community' => 'WCF_Track_Community', 'fundraising' => 'WCF_Track_Fundraising'
    };
    static final Integer MAX_ROWS = 200;
    /** Grant reports show from this many days before they are due. */
    public static final Integer GRANT_DAYS = 30;
    /** Volunteers checked in without hours: events this many days back. */
    static final Integer HOURS_BACK_DAYS = 60;

    class BrokenException extends Exception {}
    /** Tests name an area here to see what happens when it breaks. */
    @TestVisible static String breakArea;
    /** Tests stand in for a track permission, which the org may not have yet. */
    @TestVisible static Set<String> testTracks;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/todo/').removeEnd('/') != 'list') { send(404, err('not_found')); return; }
            if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
            send(200, everything());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTodo ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    public static Map<String, Object> everything() {
        Map<String, Object> areaRows = new Map<String, Object>();
        List<String> failed = new List<String>();
        for (String k : AREAS) {
            try {
                if (breakArea == k) throw new BrokenException('made to break');
                List<Object> rows = rowsFor(k);
                if (rows != null) areaRows.put(k, rows);   // null: not theirs to work in
            } catch (Exception e) {
                System.debug(LoggingLevel.ERROR, 'WCF_AppTodo ' + k + ' ' + e.getTypeName() + ': ' + e.getMessage());
                failed.add(k);
            }
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(WCF_AppApi.todayEt()), 'tracks' => tracks(), 'areas' => areaRows, 'failed' => failed,
            'store' => FeatureManagement.checkPermission(WCF_AppStore.PERMISSION)   // shop orders: the app asks the website for them
        };
    }

    static List<String> tracks() {
        List<String> held = new List<String>();
        for (String k : TRACK_PERMS.keySet())
            if (testTracks == null ? FeatureManagement.checkPermission(TRACK_PERMS.get(k)) : testTracks.contains(k)) held.add(k);
        return held;
    }

    /** One area's rows, or null when this person may not work in it. */
    static List<Object> rowsFor(String k) {
        if (k == 'asks') return WCF_AppTeamChat.waiting();
        if (k == 'approvals') return approvals();
        if (k == 'approved') return approved();
        if (k == 'boardActions') return boardActions();
        if (k == 'boardNotes') return boardNotes();
        if (k == 'boardMeetings') return WCF_BoardMeetings.staffWaiting();
        if (k == 'formErrors') return formErrors();
        if (k == 'binders') return binders();
        if (k == 'missedSessions') return WCF_AppNextClass.toReview();
        if (k == 'recordings') return recordings();
        if (k == 'weeklyChecks') return weeklyChecks();
        if (k == 'quizzes') return quizzes();
        if (k == 'uploads') return uploads();
        if (k == 'sessions') return sessions();
        if (k == 'heats') return heats();
        if (k == 'dogReviews') return dogReviews();
        if (k == 'paidApps') return WCF_AppTracks.opens(WCF_AppTracks.K9) ? SYS.paidApps() : null;
        if (k == 'posts') return FeatureManagement.checkPermission(WCF_Forum.PERM) ? SYS.posts() : null;
        if (k == 'volunteerHours') return volunteerHours();
        if (k == 'hoursToApprove') return hoursToApprove();
        if (k == 'leaderboard') return leaderboard();
        if (k == 'classQuestions') return questions('Class');
        if (k == 'classRecords') return WCF_AppClassRecords.waiting();
        if (k == 'dogQuestions') return questions('Dogs');
        if (k == 'grants') return grants();
        if (k == 'recurring') return recurring();
        if (k == 'thanks') return thanks();
        if (k == 'registrations') return WCF_AppRegistrations.waiting();
        if (k == 'cards') return WCF_AppCards.waiting();
        if (k == 'feedback') return WCF_AppFeedback.waiting();
        if (k == 'social') return WCF_AppSocial.waiting();
        if (k == 'bookings') return WCF_AppBookings.waiting();
        if (k == 'meetings') return WCF_Schedules.waiting();
        if (k == 'volunteerOutreach') return WCF_AppOutreachVolunteers.waiting();
        if (k == 'invoices') return WCF_AppInvoices.waiting();
        return giftCheck();
    }

    // =========================== leadership ===========================

    /** Requests this person decides (WCF_Approvals.partFor) and hasn't given their part to yet. The kind and number, never the wording. */
    static List<Object> approvals() {
        if (!Schema.sObjectType.WCF_Approval_Request__c.isAccessible()) return null;
        Id uid = UserInfo.getUserId();
        WCF_Approvals.catchUp();
        List<Object> rows = new List<Object>();
        List<WCF_Approval_Request__c> asked = [SELECT Id, Name, Request_Type__c, Authority__c, Status__c, Clinical_Data__c, Requested_By__c, Requested_By__r.Name,
                Requested_On__c, First_Approved_By__c, Second_Approved_By__c FROM WCF_Approval_Request__c
                WHERE Status__c = :WCF_Approvals.WAITING WITH USER_MODE ORDER BY Requested_On__c ASC NULLS LAST LIMIT 500];
        if (asked.isEmpty()) return rows;
        Set<Id> authIds = new Set<Id>();
        for (WCF_Approval_Request__c r : asked) authIds.add(r.Authority__c);
        Map<Id, WCF_Decision_Authority__c> auth = new Map<Id, WCF_Decision_Authority__c>([SELECT Id, Approver__c, Alternate__c, Any_Admin__c, Second_Review__c, Second_Approver__c
                FROM WCF_Decision_Authority__c WHERE Id IN :authIds WITH USER_MODE]);
        for (WCF_Approval_Request__c r : asked) {
            if (!WCF_Approvals.needsYes(WCF_Approvals.partFor(auth.get(r.Authority__c), r, uid), r, uid)) continue;
            rows.add(new Map<String, Object>{ 'id' => r.Id, 'ref' => r.Name, 'kind' => WCF_Approvals.keyOf(r.Request_Type__c),
                'who' => r.Requested_By__r == null ? null : r.Requested_By__r.Name, 'since' => day(r.Requested_On__c) });
            if (rows.size() >= MAX_ROWS) break;
        }
        return rows;
    }

    /** This person's own requests that were approved: do it, then mark it done before the approval runs out. */
    static List<Object> approved() {
        if (!Schema.sObjectType.WCF_Approval_Request__c.isAccessible()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Approval_Request__c r : [SELECT Id, Name, Request_Type__c, Decided_On__c, Expires_On__c FROM WCF_Approval_Request__c
                WHERE Status__c = :WCF_Approvals.APPROVED AND Requested_By__c = :UserInfo.getUserId() AND (Expires_On__c = null OR Expires_On__c >= TODAY)
                WITH USER_MODE ORDER BY Expires_On__c ASC NULLS LAST LIMIT :MAX_ROWS])
            rows.add(new Map<String, Object>{ 'id' => r.Id, 'ref' => r.Name, 'kind' => WCF_Approvals.keyOf(r.Request_Type__c),
                'since' => day(r.Decided_On__c), 'due' => ymd(r.Expires_On__c) });
        return rows;
    }

    /** Formal board actions this person owns and that aren't recorded as completed. The review and item number, never the topic. */
    static List<Object> boardActions() {
        if (!Schema.sObjectType.WCF_Board_Item__c.fields.Owner_If_Approved__c.isAccessible()) return null;   // the board permission sets
        List<Object> rows = new List<Object>();
        for (WCF_Board_Item__c i : [SELECT Id, Cycle__c, Cycle__r.Name, Item_Code__c, Due_On__c, Disposition_On__c FROM WCF_Board_Item__c
                WHERE Owner_If_Approved__c = :UserInfo.getUserId() AND Completed_On__c = null
                AND Disposition__c IN ('Approved', 'Approved within committee authority')
                WITH USER_MODE ORDER BY Due_On__c ASC NULLS LAST LIMIT :MAX_ROWS])
            rows.add(new Map<String, Object>{ 'id' => i.Id, 'cycleId' => i.Cycle__c, 'packet' => i.Cycle__r == null ? null : i.Cycle__r.Name,
                'ref' => i.Item_Code__c, 'since' => day(i.Disposition_On__c), 'due' => ymd(i.Due_On__c) });
        return rows;
    }

    /** Directors' questions still open, one row per review: the board responder only. How many, never who asked or what. */
    static List<Object> boardNotes() {
        if (!WCF_Board.responder()) return null;
        List<Object> rows = new List<Object>();
        Map<Id, Map<String, Object>> byCycle = new Map<Id, Map<String, Object>>();
        for (WCF_Board_Note__c n : [SELECT Id, CreatedDate, Item__r.Cycle__c, Item__r.Cycle__r.Name, Item__r.Cycle__r.Answers_Due__c FROM WCF_Board_Note__c
                WHERE Status__c = 'Open' AND Type__c != 'Pull from consent' AND Item__r.Cycle__c != null AND Item__r.Cycle__r.Status__c != :WCF_Board.DRAFT
                WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 1000]) {
            Id c = n.Item__r.Cycle__c;
            if (!byCycle.containsKey(c)) {
                byCycle.put(c, new Map<String, Object>{ 'id' => c, 'packet' => n.Item__r.Cycle__r.Name, 'n' => 0,
                    'since' => day(n.CreatedDate), 'due' => day(n.Item__r.Cycle__r.Answers_Due__c) });
                rows.add(byCycle.get(c));
            }
            byCycle.get(c).put('n', (Integer) byCycle.get(c).get('n') + 1);
        }
        return rows;
    }

    /** Website form answers Salesforce couldn't take, for staff who can close them. How many, never what was in them. */
    static List<Object> formErrors() {
        if (!Schema.sObjectType.WCF_Form_Error__c.fields.Status__c.isUpdateable()) return null;
        List<DateTime> at = new List<DateTime>();
        for (WCF_Form_Error__c f : [SELECT Received_On__c, CreatedDate FROM WCF_Form_Error__c WHERE Status__c = 'Open'
                WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 1000]) at.add(f.Received_On__c == null ? f.CreatedDate : f.Received_On__c);
        return tally(at);
    }

    // =========================== Resiliency ===========================

    /** Certificate binders with a confirmed address, for staff who can mark one mailed. */
    static List<Object> binders() {
        if (!Schema.sObjectType.Program_Enrollment__c.fields.Binder_Status__c.isUpdateable()) return null;
        List<Object> rows = new List<Object>();
        for (Program_Enrollment__c e : [SELECT Id, Contact__c, Contact__r.Name, Contact__r.Mailing_Address_Confirmed_On__c, Cohort__r.Name, Certificate_Sent_On__c
                FROM Program_Enrollment__c WHERE Binder_Status__c = :WCF_AppPostClass.READY
                WITH USER_MODE ORDER BY Certificate_Sent_On__c ASC NULLS LAST LIMIT :MAX_ROWS]) {
            if (WCF_AppSafety.isOwn(e.Contact__c)) continue;
            Date confirmed = e.Contact__r == null ? null : e.Contact__r.Mailing_Address_Confirmed_On__c;
            rows.add(new Map<String, Object>{ 'id' => e.Id, 'personId' => e.Contact__c, 'who' => e.Contact__r == null ? null : e.Contact__r.Name,
                'cohort' => e.Cohort__r == null ? null : e.Cohort__r.Name, 'since' => confirmed == null ? day(e.Certificate_Sent_On__c) : ymd(confirmed) });
        }
        return rows;
    }

    /** Make-up recordings that are in and not approved, so nobody has their link yet. For staff who can approve one. */
    static List<Object> recordings() {
        if (!Schema.sObjectType.Makeup_Video__c.fields.Approved__c.isUpdateable()) return null;
        List<Object> rows = new List<Object>();
        for (Makeup_Video__c v : [SELECT Id, Week__c, Cohort__c, Cohort__r.Name, Video_Url__c, CreatedDate FROM Makeup_Video__c
                WHERE Approved__c = false AND Links_Sent__c = null AND Cohort__c != null AND Cohort__r.Status__c NOT IN ('Completed', 'Cancelled')
                WITH USER_MODE ORDER BY CreatedDate ASC LIMIT :MAX_ROWS]) {
            if (String.isBlank(v.Video_Url__c)) continue;   // no recording yet
            rows.add(new Map<String, Object>{ 'id' => v.Id, 'cohortId' => v.Cohort__c, 'cohort' => v.Cohort__r == null ? null : v.Cohort__r.Name,
                'week' => v.Week__c == null ? null : (Object) v.Week__c.intValue(), 'since' => day(v.CreatedDate) });
        }
        return rows;
    }

    /** Weeks whose check questions nobody has approved as they read now. For the Weekly checks role and any admin. */
    static List<Object> weeklyChecks() {
        Integer n = WCF_AppWeeklyChecks.toApprove();
        if (n == null) return null;
        return n == 0 ? new List<Object>() : new List<Object>{ new Map<String, Object>{ 'n' => n } };
    }

    // =========================== service dog ===========================

    /** Written quiz answers a handler is waiting on, for staff who can give the points. Never the answers. */
    static List<Object> quizzes() {
        if (!Schema.sObjectType.WCF_Quiz_Attempt__c.fields.Written_1_Points__c.isUpdateable()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Quiz_Attempt__c t : [SELECT Id, Contact__c, Contact__r.Name, Module__r.Number__c, Module__r.Title__c, Submitted_At__c FROM WCF_Quiz_Attempt__c
                WHERE Status__c = :WCF_Training.TO_MARK AND (Module__r.Course__c = :WCF_Training.COURSE OR Module__r.Course__c = null)
                WITH USER_MODE ORDER BY Submitted_At__c ASC NULLS LAST LIMIT :MAX_ROWS]) {
            if (WCF_AppSafety.isOwn(t.Contact__c)) continue;
            rows.add(new Map<String, Object>{ 'id' => t.Id, 'personId' => t.Contact__c, 'who' => t.Contact__r == null ? null : t.Contact__r.Name,
                'module' => t.Module__r == null ? null : t.Module__r.Title__c, 'since' => day(t.Submitted_At__c) });
        }
        return rows;
    }

    /** Photos, videos, receipts and dog records from handlers that no one on staff has marked seen. */
    static List<Object> uploads() {
        if (!Schema.sObjectType.WCF_Handler_Upload__c.fields.Seen_By_Staff__c.isUpdateable()) return null;
        List<DateTime> at = new List<DateTime>();
        for (WCF_Handler_Upload__c u : [SELECT Handler__c, CreatedDate FROM WCF_Handler_Upload__c WHERE Seen_By_Staff__c = false
                WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 1000]) if (!WCF_AppSafety.isOwn(u.Handler__c)) at.add(u.CreatedDate);
        return tally(at);
    }

    /** One-on-one training: asks waiting for a time, and sessions that have happened without notes for the handler yet. */
    static List<Object> sessions() {
        if (!WCF_AppTrainingSessions.allowed()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Training_Session__c s : [SELECT Id, Handler__c, Handler__r.Name, Dog__r.Name, Status__c, Starts_At__c, Minutes__c, CreatedDate FROM WCF_Training_Session__c
                WHERE Handler__c != null AND (Status__c = :WCF_AppTrainingSessions.ASKED OR (Status__c = :WCF_AppTrainingSessions.SCHEDULED AND Starts_At__c < :System.now()))
                WITH USER_MODE ORDER BY CreatedDate ASC LIMIT :MAX_ROWS]) {
            Boolean asked = s.Status__c == WCF_AppTrainingSessions.ASKED;
            if (WCF_AppSafety.isOwn(s.Handler__c) || (!asked && !WCF_AppTrainingSessions.over(s))) continue;
            rows.add(new Map<String, Object>{ 'id' => s.Id, 'personId' => s.Handler__c, 'who' => s.Handler__r.Name, 'dog' => s.Dog__r == null ? null : s.Dog__r.Name,
                'todo' => asked ? 'time' : 'notes', 'since' => day(asked ? s.CreatedDate : s.Starts_At__c) });
        }
        return rows;
    }

    /** Dogs whose handler marked or changed a heat that no one on staff has marked seen since. The dog and the day, never the note. */
    static List<Object> heats() {
        if (!WCF_AppDogs.mayChange()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Dog_Heat__c h : [SELECT Id, Dog__c, Dog__r.Name, Handler__c, Handler__r.Name, First_Signs_On__c, Seen_On__c FROM WCF_Dog_Heat__c WHERE Seen_By_Staff__c = false AND Dog__c != null
                WITH USER_MODE ORDER BY First_Signs_On__c ASC LIMIT :MAX_ROWS]) {
            if (WCF_AppSafety.isOwn(h.Handler__c)) continue;
            rows.add(new Map<String, Object>{ 'id' => h.Id, 'dogId' => h.Dog__c, 'dog' => h.Dog__r.Name, 'who' => h.Handler__r == null ? null : h.Handler__r.Name, 'changed' => h.Seen_On__c != null,
                'since' => ymd(h.First_Signs_On__c) });
        }
        return rows;
    }

    /**
     * Applications sent and signed that nobody has moved along yet: one to a row, oldest first, until someone reads it in the app and moves its stage. Nobody
     * is emailed about a new one (Seth, Dec 31 2026), so this list is how staff know. An older one without a signature is done again first, so it isn't here.
     */
    static List<Object> dogReviews() {
        if (!WCF_AppTracks.opens(WCF_AppTracks.K9) || !Schema.sObjectType.WCF_Program__c.fields.Service_Dog_Stage__c.isAccessible()
            || !Schema.sObjectType.WCF_Program__c.fields.Signature_Date__c.isAccessible()) return null;
        String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
        List<Object> rows = new List<Object>();
        for (WCF_Program__c p : [SELECT Id, Contact__c, Contact__r.Name, Signature_Date__c FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) AND Contact__c != null
                AND Service_Dog_Stage__c IN :WCF_ServiceDogPipeline.SUBMITTED_STAGES AND Signature_Date__c != null WITH USER_MODE ORDER BY Signature_Date__c ASC LIMIT :MAX_ROWS]) {
            if (WCF_AppSafety.isOwn(p.Contact__c)) continue;
            rows.add(new Map<String, Object>{ 'id' => p.Id, 'who' => p.Contact__r.Name, 'since' => day(p.Signature_Date__c) });
        }
        return rows;
    }

    // =========================== community relations ===========================

    /** Events that are over, with volunteers checked in and no hours given. One row per event, and none for an event marked Private. */
    static List<Object> volunteerHours() {
        if (!Schema.sObjectType.GW_Volunteers__Volunteer_Hours__c.fields.GW_Volunteers__Hours_Worked__c.isUpdateable()
            || !Schema.sObjectType.GW_Volunteers__Volunteer_Hours__c.fields.Checked_In_At__c.isAccessible()) return null;   // WCF_Volunteer_Staff
        Date today = WCF_AppApi.todayEt(), since = today.addDays(-HOURS_BACK_DAYS);
        List<Object> rows = new List<Object>();
        Map<Id, Map<String, Object>> byEvent = new Map<Id, Map<String, Object>>();
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Contact__c, GW_Volunteers__Start_Date__c, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c,
                GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name FROM GW_Volunteers__Volunteer_Hours__c
                WHERE Checked_In_At__c != null AND GW_Volunteers__Hours_Worked__c = null AND GW_Volunteers__Status__c != :WCF_AppEvents.CANCELED
                AND GW_Volunteers__Start_Date__c >= :since AND GW_Volunteers__Start_Date__c < :today AND GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c != null
                WITH USER_MODE ORDER BY GW_Volunteers__Start_Date__c ASC LIMIT 2000]) {
            if (WCF_AppSafety.isOwn(h.GW_Volunteers__Contact__c)) continue;   // nobody gives their own hours
            Id c = h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c;
            if (!byEvent.containsKey(c)) {
                byEvent.put(c, new Map<String, Object>{ 'id' => c, 'event' => h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name,
                    'n' => 0, 'since' => ymd(h.GW_Volunteers__Start_Date__c) });
                rows.add(byEvent.get(c));
            }
            byEvent.get(c).put('n', (Integer) byEvent.get(c).get('n') + 1);
        }
        Set<Id> hidden = WCF_PersonActivity.privateAmong(byEvent.keySet().clone());
        for (Integer i = rows.size() - 1; i >= 0; i--) if (hidden.contains((Id) ((Map<String, Object>) rows[i]).get('id'))) rows.remove(i);
        return rows;
    }

    /** Hours volunteers logged for work outside an event (WCF_AppHours). Who and since when, never the hours or what they did. */
    static List<Object> hoursToApprove() {
        if (!WCF_AppHours.allowed()) return null;
        List<Object> rows = new List<Object>();
        for (Object o : WCF_AppHours.waiting(MAX_ROWS)) {
            Map<String, Object> h = (Map<String, Object>) o;
            if (h.get('own') != true) rows.add(new Map<String, Object>{ 'id' => h.get('id'), 'who' => h.get('name'), 'since' => h.get('sentOn') });
        }
        return rows;
    }

    /** Results members sent for the leaderboard (WCF_AppLeaderboard). Who and since when, never the number. For any admin. */
    static List<Object> leaderboard() {
        if (!WCF_AppLeaderboard.allowed()) return null;
        List<Object> rows = new List<Object>();
        for (Object o : WCF_AppLeaderboard.waiting(MAX_ROWS)) {
            Map<String, Object> r = (Map<String, Object>) o;
            String initial = (String) r.get('initial');
            rows.add(new Map<String, Object>{ 'id' => r.get('id'), 'who' => r.get('first') + (initial == null ? '' : ' ' + initial + '.'), 'event' => r.get('event'), 'since' => r.get('sentOn') });
        }
        return rows;
    }

    /** Questions members asked in a lesson's workbook that nobody has answered (WCF_AppWorkbook). How many and since when, never the words. */
    static List<Object> questions(String side) {
        List<DateTime> at = WCF_AppWorkbook.waiting(side);
        return at == null ? null : tally(at);
    }

    // =========================== fundraising (WCF Development permission set only) ===========================

    /** Grant reports and forms past due or due soon: the same ones the Grants page lists. */
    static List<Object> grants() {
        if (!WCF_AppDevelopment.allowed()) return null;
        Date soon = WCF_AppApi.todayEt().addDays(GRANT_DAYS);
        List<Object> rows = new List<Object>();
        for (npsp__Grant_Deadline__c g : [SELECT Id, Name, npsp__Type__c, npsp__Grant_Deadline_Due_Date__c, npsp__Opportunity__r.Name, npsp__Opportunity__r.Account.Name
                FROM npsp__Grant_Deadline__c WHERE npsp__Grant_Deliverable_Close_Date__c = null AND npsp__Grant_Deadline_Due_Date__c <= :soon
                AND (NOT npsp__Opportunity__r.Name LIKE '%ZZTEST%') WITH USER_MODE ORDER BY npsp__Grant_Deadline_Due_Date__c ASC NULLS LAST LIMIT :MAX_ROWS]) {
            String funder = g.npsp__Opportunity__r == null ? null : g.npsp__Opportunity__r.Account == null ? g.npsp__Opportunity__r.Name : g.npsp__Opportunity__r.Account.Name;
            rows.add(new Map<String, Object>{ 'id' => g.Id, 'who' => funder, 'what' => g.Name, 'kind' => g.npsp__Type__c, 'due' => ymd(g.npsp__Grant_Deadline_Due_Date__c) });
        }
        return rows;
    }

    /** Recurring gifts the Development page says need attention: a failed payment, lapsed or paused. Never the amount. */
    static List<Object> recurring() {
        if (!WCF_AppDevelopment.allowed()) return null;
        List<Object> rows = new List<Object>();
        for (npe03__Recurring_Donation__c r : [SELECT Id, npe03__Contact__r.Name, npe03__Organization__r.Name, npsp__Status__c, Stripe_Failed_Payment_Count__c
                FROM npe03__Recurring_Donation__c WHERE ((npsp__Status__c = 'Active' AND Stripe_Failed_Payment_Count__c > 0) OR npsp__Status__c IN ('Lapsed', 'Paused'))
                AND (NOT Name LIKE '%ZZTEST%') WITH USER_MODE ORDER BY npe03__Date_Established__c DESC NULLS LAST LIMIT :MAX_ROWS])
            rows.add(new Map<String, Object>{ 'id' => r.Id, 'who' => r.npe03__Contact__r != null ? r.npe03__Contact__r.Name
                : (r.npe03__Organization__r == null ? null : r.npe03__Organization__r.Name), 'kind' => r.npsp__Status__c == 'Active' ? 'failed' : r.npsp__Status__c.toLowerCase(),
                'n' => r.Stripe_Failed_Payment_Count__c == null ? 0 : r.Stripe_Failed_Payment_Count__c.intValue() });
        return rows;
    }

    /**
     * Donor thank-yous still to do or that couldn't be sent. Read by name, so this class doesn't need the object to be in
     * the org. The rule's reason holds an amount, so it is never read.
     */
    static List<Object> thanks() {
        if (!WCF_AppDevelopment.allowed() || Schema.getGlobalDescribe().get('WCF_Donor_Thanks__c') == null) return null;
        List<Object> rows = new List<Object>();
        for (SObject t : Database.query('SELECT Id, Kind__c, Status__c, Account__c, Account__r.Name, Contact__r.Name, CreatedDate FROM WCF_Donor_Thanks__c '
                + 'WHERE Status__c IN (\'To do\', \'Could not send\') ORDER BY CreatedDate ASC LIMIT ' + MAX_ROWS, AccessLevel.USER_MODE)) {
            SObject giver = t.getSObject(t.get('Account__c') == null ? 'Contact__r' : 'Account__r');
            rows.add(new Map<String, Object>{ 'id' => t.Id, 'who' => giver == null ? null : giver.get('Name'), 'kind' => t.get('Kind__c'),
                'failed' => t.get('Status__c') == 'Could not send', 'since' => day((DateTime) t.get('CreatedDate')) });
        }
        return rows;
    }

    /** Payments nobody has said are gifts or not. WCF_AppGiving decides what counts; loaded by name until it is in every org. */
    static List<Object> giftCheck() {
        Type giving = WCF_AppDevelopment.allowed() ? Type.forName('WCF_AppGiving') : null;
        Object o = giving == null ? null : giving.newInstance();
        if (!(o instanceof Callable)) return null;
        Object got = ((Callable) o).call('toCheck', null);
        if (!(got instanceof Map<String, Object>)) return null;
        Map<String, Object> m = (Map<String, Object>) got;
        Object n = m.get('count');
        if (!(n instanceof Integer) || (Integer) n < 1) return new List<Object>();
        return new List<Object>{ new Map<String, Object>{ 'id' => 'giftCheck', 'n' => n } };
    }

    // =========================== helpers ===========================

    static final Records SYS = new Records();
    /** Community posts and unsent applications are private records: read in system mode, only after the check in rowsFor. */
    without sharing class Records {
        /** Service dog applications that wouldn't save (WCF_MemberApplication): the fee paid, or not sent at all. Who, since when and what Salesforce refused, never an answer. */
        List<Object> paidApps() {
            List<Object> rows = new List<Object>();
            for (WCF_App_Draft__c d : [SELECT Id, Contact__c, Contact__r.Name, Status__c, Stuck_Since__c, Stuck_Why__c FROM WCF_App_Draft__c
                    WHERE Status__c IN (:WCF_MemberApplication.PAYING, :WCF_MemberApplication.DRAFT) AND Stuck_Since__c != null ORDER BY Stuck_Since__c LIMIT :MAX_ROWS]) {
                if (WCF_AppSafety.isOwn(d.Contact__c)) continue;
                rows.add(new Map<String, Object>{ 'id' => d.Id, 'personId' => d.Contact__c, 'who' => d.Contact__r.Name, 'why' => d.Stuck_Why__c, 'since' => day(d.Stuck_Since__c),
                    'paid' => d.Status__c == WCF_MemberApplication.PAYING });
            }
            return rows;
        }
        /** Posts waiting to be read (one waiting for the yes of the person it is about isn't staff's to do), shown ones a member reported or that matched a watch phrase and nobody has decided on, and reported private messages. A moderator's own, as a participant, are left out. */
        List<Object> posts() {
            Map<Id, DateTime> at = new Map<Id, DateTime>();
            for (WCF_Community_Post__c p : [SELECT Id, Author__c, CreatedDate FROM WCF_Community_Post__c WHERE Status__c = :WCF_Forum.WAITING
                    AND (Held_For__c = null OR Held_For__c != :WCF_Forum.HELD_YES) ORDER BY CreatedDate ASC LIMIT 1000]) if (!WCF_AppSafety.isOwn(p.Author__c)) at.put(p.Id, p.CreatedDate);
            for (WCF_Community_Report__c r : [SELECT Post__c, Post__r.Author__c, CreatedDate FROM WCF_Community_Report__c
                    WHERE Status__c = :WCF_Forum.REPORT_OPEN AND Post__r.Status__c = :WCF_Forum.SHOWN ORDER BY CreatedDate ASC LIMIT 1000])
                if (!at.containsKey(r.Post__c) && !WCF_AppSafety.isOwn(r.Post__r.Author__c)) at.put(r.Post__c, r.CreatedDate);
            for (WCF_Community_Post__c p : [SELECT Id, Author__c, CreatedDate FROM WCF_Community_Post__c WHERE Status__c = :WCF_Forum.SHOWN AND Watch_Match__c = true
                    AND Decision__c = null ORDER BY CreatedDate ASC LIMIT 1000]) if (!at.containsKey(p.Id) && !WCF_AppSafety.isOwn(p.Author__c)) at.put(p.Id, p.CreatedDate);
            // A private message one of its two people reported. Never one this moderator is part of.
            for (WCF_Community_Report__c r : [SELECT Message__c, Message__r.Conversation__r.Person_A__c, Message__r.Conversation__r.Person_B__c, CreatedDate FROM WCF_Community_Report__c
                    WHERE Status__c = :WCF_Forum.REPORT_OPEN AND Message__c != null ORDER BY CreatedDate ASC LIMIT 200])
                if (!at.containsKey(r.Message__c) && !WCF_AppSafety.isOwn(r.Message__r.Conversation__r.Person_A__c) && !WCF_AppSafety.isOwn(r.Message__r.Conversation__r.Person_B__c)) at.put(r.Message__c, r.CreatedDate);
            return tally(at.values());
        }
    }

    /** Things listed as one row: how many, and since when the oldest has waited. No row when there are none. */
    static List<Object> tally(List<DateTime> at) {
        if (at.isEmpty()) return new List<Object>();
        DateTime oldest = at[0];
        for (DateTime d : at) if (d < oldest) oldest = d;
        return new List<Object>{ new Map<String, Object>{ 'n' => at.size(), 'since' => day(oldest) } };
    }

    static String day(DateTime d) { return d == null ? null : d.format('yyyy-MM-dd', 'America/New_York'); }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Map<String, Object> body) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
