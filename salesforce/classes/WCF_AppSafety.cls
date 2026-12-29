/**
 * WCF_AppSafety: who may see what about a participant's safety and scores in the WCF web app, and where a high-risk
 * follow-up goes. From A.J.'s review of Dec 21 2026 (questions 3, 4 and 6):
 *
 *  - Safety lead and deputy: operational roles only, with no clinical authority. Whoever holds the permission set
 *    WCF_Safety_Lead (custom permission of the same name) is the lead; WCF_Safety_Deputy, the deputy. No names in code.
 *  - Responders (the lead, the deputy and anyone given WCF_Safety_Responder) see the minimal status flag: an open
 *    high-risk follow-up, or a check-in that came back "Reach out". They work it. Never scores or answers.
 *    Staff without a response duty don't see those flags in the app at all.
 *  - Score viewer (custom permission WCF_View_Scores, permission set WCF_Score_Viewer): may VIEW score totals and
 *    categories, one person at a time. Not answers, not editing, not exports. Approved for one person only.
 *    One exception (Seth, Dec 28 2026): for someone in a class that is planned or running, whoever holds the Class facilitator
 *    track sees every check-in's totals, the intake's answers, and where a high-risk follow-up stands, one person at a time
 *    (WCF_AppClassPeople). They don't work the follow-up and get none of its notices.
 *  - Nobody opens their own participant record with a staff account: a Contact whose WCF_Staff_User__c is the user,
 *    or whose email is the user's email, is refused (scores, flags, the person page, work items).
 *  - A new high-risk follow-up is routed to the safety lead (the deputy when there is no lead). If it is still not
 *    contacted 24 hours after it opened, it is handed to the deputy and both are emailed (WCF_SafetyBackstop, hourly).
 *    That is a backstop, never a response promise.
 *
 *   GET /services/apexrest/wcfapp/v1/scores?id=<Contact Id>   (through WCF_AppApi)   one person's scores, for the viewer
 */
public with sharing class WCF_AppSafety implements Callable {
    public static final String PERM_LEAD = 'WCF_Safety_Lead';
    public static final String PERM_DEPUTY = 'WCF_Safety_Deputy';
    public static final String PERM_RESPONDER = 'WCF_Safety_Responder';
    public static final String PERM_SCORES = 'WCF_View_Scores';
    /** Reasons whose very existence says something about a person's scores: shown to responders only. */
    public static final Set<String> FLAG_REASONS = new Set<String>{ WCF_Outreach.REASON_RISK, WCF_BaselineComparison.REASON_FOLLOW_UP };
    public static final Integer BACKSTOP_HOURS = 24;
    /** Written in the follow-up's log when the backstop has acted, so it acts once. */
    public static final String BACKSTOP_MARK = 'Not contacted within 24 hours';
    /** The web app (dev address until the app goes live; change with the app's address). */
    public static final String APP_URL = 'https://wcf-app.warriorschoice.workers.dev';
    static final Integer MAX_SCORE_ROWS = 24;

    /** Thrown inside a page block the user has no role for, so the block reads "not available". */
    public class NotAllowedException extends Exception {}

    // ── what the signed-in user may see ──────────────────────────────────────

    static Map<String, Boolean> perms = new Map<String, Boolean>();
    static Boolean has(String perm) {
        String k = UserInfo.getUserId() + perm;   // keyed by user, so System.runAs in tests gets its own answer
        if (!perms.containsKey(k)) perms.put(k, FeatureManagement.checkPermission(perm));
        return perms.get(k);
    }

    /** The minimal status flag: responders (lead and deputy hold it too) and the score viewer. */
    public static Boolean canSeeFlags() { return has(PERM_RESPONDER) || has(PERM_SCORES); }
    public static Boolean canSeeScores() { return has(PERM_SCORES); }
    public static Boolean isFlag(String reason) { return reason != null && FLAG_REASONS.contains(reason); }

    static Map<Id, Set<Id>> own = new Map<Id, Set<Id>>();
    /** Contacts that are the signed-in user themself. */
    public static Set<Id> ownContacts() {
        Id me = UserInfo.getUserId();
        if (!own.containsKey(me)) own.put(me, SYS.contactsOf(me));   // cached per user (selves)
        return own.get(me);
    }
    public static Boolean isOwn(Id contactId) { return contactId != null && ownContacts().contains(contactId); }

    /** True when a row about this person, for this reason, must be left out for the signed-in user: a flag, another track's work, or themself. */
    public static Boolean hidden(String reason, Id contactId) {
        return (isFlag(reason) && !canSeeFlags()) || !WCF_AppTracks.works(reason) || isOwn(contactId);
    }

    /** For the Home page: who the lead and deputy are, and what this user may see. Names only, no contact details. */
    public static Map<String, Object> roles() {
        User lead = SYS.first(PERM_LEAD), deputy = SYS.first(PERM_DEPUTY);
        return new Map<String, Object>{
            'lead' => lead == null ? null : lead.Name, 'deputy' => deputy == null ? null : deputy.Name,
            'flags' => canSeeFlags(), 'scores' => canSeeScores()
        };
    }

    /** Staff who may be handed a flagged follow-up: they can see the flag. */
    public static Set<Id> responders() { return SYS.responders(); }
    /** 'lead', 'deputy' or null, for the hand-off list. */
    public static String roleOf(Id userId) {
        User lead = SYS.first(PERM_LEAD), deputy = SYS.first(PERM_DEPUTY);
        if (lead != null && lead.Id == userId) return 'lead';
        if (deputy != null && deputy.Id == userId) return 'deputy';
        return null;
    }
    /** True when the Contact is that user themself (never hand someone their own case). */
    public static Boolean isOwnFor(Id userId, Id contactId) { return contactId != null && userId != null && SYS.contactsOf(userId).contains(contactId); }

    /** Tests change assignments mid-transaction: forget what was looked up. */
    @TestVisible static void reset() { perms.clear(); own.clear(); holders.clear(); selves.clear(); WCF_AppTracks.reset(); WCF_AppStaff.reset(); WCF_Admins.reset(); }

    // ── scores, for the score viewer only ────────────────────────────────────

    /** Score fields shown, by key. Totals and the category Salesforce already gives; never the answers (Q fields). */
    public static final List<List<String>> MEASURES = new List<List<String>>{
        new List<String>{ 'pcl5', 'PCL5_Total__c', 'PCL5_Flag__c' },
        new List<String>{ 'who5', 'WHO5_Standard__c', 'WHO5_Classification__c' },
        new List<String>{ 'cdrisc', 'CDRISC_Total__c', 'CDRISC_Category__c' },
        new List<String>{ 'ders', 'DERS_Total__c', 'DERS_Category__c' },
        new List<String>{ 'cope', 'COPE_Balance__c', 'COPE_Pattern__c' },
        new List<String>{ 'mspss', 'MSPSS_Total_Average__c', 'MSPSS_Category__c' },
        new List<String>{ 'gad2', 'GAD2_Total__c', 'GAD2_Screen__c' },
        new List<String>{ 'gad7', 'GAD7_Total__c', 'GAD7_Severity__c' }
    };

    /**
     * One person's scores, newest first. Status and body for WCF_AppApi to send: 403 without the score permission or
     * for the user's own record, 404 when the person can't be read. Read in USER_MODE, so the score fields' own
     * field-level security applies on top of the permission.
     */
    public static Map<String, Object> scores(Id cid) {
        if (!canSeeScores()) return answer(403, 'forbidden');
        if (isOwn(cid)) return answer(403, 'own_record');
        List<Contact> cs = Database.query('SELECT Id, Name FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        if (cs.isEmpty()) return answer(404, 'not_found');
        List<Object> rows = new List<Object>();
        for (Assessment_Result__c r : Database.query('SELECT ' + String.join(scoreFields(), ', ') + ' FROM Assessment_Result__c '
                + 'WHERE Contact__c = :cid ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT ' + MAX_SCORE_ROWS,
                AccessLevel.USER_MODE)) {
            rows.add(scoreRow(r));
        }
        Map<String, Object> body = new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'person' => new Map<String, Object>{ 'id' => cs[0].Id, 'name' => cs[0].Name }, 'rows' => rows
        };
        return new Map<String, Object>{ 'status' => 200, 'body' => body };
    }

    /** What one row of scores is read from: totals and categories, never an answer. */
    public static List<String> scoreFields() {
        List<String> fields = new List<String>{ 'Id', 'Name', 'Assessment_Wave__c', 'Administration_Date__c' };
        for (List<String> m : MEASURES) { fields.add(m[1]); fields.add(m[2]); }
        return fields;
    }
    public static Map<String, Object> scoreRow(Assessment_Result__c r) {
        Map<String, Object> ms = new Map<String, Object>();
        for (List<String> m : MEASURES) {
            Object v = r.get(m[1]), cat = r.get(m[2]);
            if (v == null && cat == null) continue;
            ms.put(m[0], new Map<String, Object>{ 'value' => v, 'category' => cat == null ? null : String.valueOf(cat) });
        }
        return new Map<String, Object>{
            'ref' => r.Name, 'wave' => r.Assessment_Wave__c,
            'on' => r.Administration_Date__c == null ? null : String.valueOf(r.Administration_Date__c), 'measures' => ms
        };
    }

    static Map<String, Object> answer(Integer status, String code) {
        return new Map<String, Object>{ 'status' => status, 'body' => new Map<String, Object>{ 'error' => code } };
    }

    // ── routing (trigger) and the 24-hour backstop (schedule) ────────────────

    /** Before insert: a new, unassigned high-risk follow-up goes to the safety lead, or the deputy when there is no lead. */
    public static void route(List<WCF_Outreach__c> rows) {
        if (Test.isRunningTest() && !routeInTests) return;   // other classes' tests count unassigned work
        List<WCF_Outreach__c> todo = new List<WCF_Outreach__c>();
        for (WCF_Outreach__c o : rows)
            if (o.Reason__c == WCF_Outreach.REASON_RISK && o.Assigned_To__c == null && o.Status__c != WCF_Outreach.COMPLETE && o.Status__c != WCF_Outreach.UNREACHABLE) todo.add(o);
        if (todo.isEmpty()) return;
        User lead = SYS.first(PERM_LEAD), deputy = SYS.first(PERM_DEPUTY);
        User to = lead != null ? lead : deputy;
        if (to == null) return;   // no lead or deputy set up yet: it waits in the high-risk list for any responder
        String line = WCF_Outreach.stamp(System.now()) + ' | WCF app | Routed to the safety ' + (to == lead ? 'lead' : 'deputy') + ', ' + to.Name.left(80);
        for (WCF_Outreach__c o : todo) {
            if (isOwnFor(to.Id, o.Contact__c)) {   // their own case goes to the other one
                User other = to == lead ? deputy : null;
                if (other == null || isOwnFor(other.Id, o.Contact__c)) continue;
                o.Assigned_To__c = other.Id;
                o.Log__c = withLine(o.Log__c, WCF_Outreach.stamp(System.now()) + ' | WCF app | Routed to the safety deputy, ' + other.Name.left(80));
                continue;
            }
            o.Assigned_To__c = to.Id;
            o.Log__c = withLine(o.Log__c, line);
        }
    }

    @TestVisible static Boolean routeInTests = false;

    /** Callable, so the hourly schedule and the routing trigger load this class by name and never block a redeploy of it. */
    public Object call(String action, Map<String, Object> args) {
        if (action == 'backstop') return backstop(System.now());
        if (action == 'route') { route((List<WCF_Outreach__c>) args.get('rows')); return null; }
        throw new IllegalArgumentException('unknown action');
    }

    public static String withLine(String log, String line) {
        String out = String.isBlank(log) ? line : log + '\n' + line;
        return out.length() > 32000 ? out.right(32000) : out;
    }

    /** The 24-hour check (hourly schedule, through call). Returns how many follow-ups it acted on. */
    @TestVisible static Integer backstop(DateTime now) { return SYS.backstop(now); }

    // Caches for the setup reads below (Apex inner classes can't hold statics).
    static Map<String, List<User>> holders = new Map<String, List<User>>();
    static Map<Id, Set<Id>> selves = new Map<Id, Set<Id>>();
    /** The backstop emails built in this transaction (tests read them; nothing is sent in tests). */
    @TestVisible static List<Messaging.SingleEmailMessage> sent;
    static final Setup SYS = new Setup();

    /** Setup data (who holds a permission, who a user is) is read in system context; only Ids and names leave. */
    without sharing class Setup {

        /** Active users holding this custom permission who can also use the app, by name. */
        List<User> holdersOf(String perm) {
            if (WCF_AppSafety.holders.containsKey(perm)) return WCF_AppSafety.holders.get(perm);
            Set<Id> permIds = new Map<Id, CustomPermission>([SELECT Id FROM CustomPermission WHERE DeveloperName = :perm]).keySet();
            Set<Id> users = new Set<Id>();
            if (!permIds.isEmpty()) {
                for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment
                        WHERE PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId IN :permIds) LIMIT 500])
                    users.add(a.AssigneeId);
            }
            users.retainAll(WCF_AppStaff.assigned(WCF_AppStaff.APP_PERMSET));
            List<User> out = [SELECT Id, Name FROM User WHERE Id IN :users AND IsActive = true ORDER BY Name LIMIT 500];
            WCF_AppSafety.holders.put(perm, out);
            return out;
        }
        User first(String perm) { List<User> h = holdersOf(perm); return h.isEmpty() ? null : h[0]; }
        Set<Id> responders() {
            Set<Id> ids = new Set<Id>();
            for (String p : new List<String>{ PERM_RESPONDER, PERM_LEAD, PERM_DEPUTY, PERM_SCORES })
                for (User u : holdersOf(p)) ids.add(u.Id);
            return ids;
        }

        /** The Contacts that are this user: linked by WCF_Staff_User__c, or with the user's own email address. */
        Set<Id> contactsOf(Id userId) {
            Set<Id> ids = new Set<Id>();
            if (userId == null) return ids;
            if (WCF_AppSafety.selves.containsKey(userId)) return WCF_AppSafety.selves.get(userId);
            WCF_AppSafety.selves.put(userId, ids);
            for (Contact c : [SELECT Id FROM Contact WHERE WCF_Staff_User__c = :userId LIMIT 20]) ids.add(c.Id);
            List<User> us = [SELECT Email FROM User WHERE Id = :userId LIMIT 1];
            String email = us.isEmpty() ? null : us[0].Email;
            if (String.isNotBlank(email)) for (Contact c : [SELECT Id FROM Contact WHERE Email = :email LIMIT 20]) ids.add(c.Id);
            return ids;
        }

        /**
         * High-risk follow-ups still "Pending Outreach" 24 hours after they opened: handed to the deputy (or left with
         * whoever has it when there is no deputy), a log line written once, and one email to the lead and the deputy.
         * Returns how many it acted on.
         */
        Integer backstop(DateTime now) {
            DateTime cutoff = now.addHours(-BACKSTOP_HOURS);
            String risk = WCF_Outreach.REASON_RISK, pending = WCF_Outreach.PENDING;
            User lead = first(PERM_LEAD), deputy = first(PERM_DEPUTY);
            List<WCF_Outreach__c> changed = new List<WCF_Outreach__c>();
            for (WCF_Outreach__c o : [SELECT Id, Contact__c, Assigned_To__c, Assigned_To__r.Name, Log__c FROM WCF_Outreach__c
                    WHERE Reason__c = :risk AND Status__c = :pending AND Opened_On__c <= :cutoff ORDER BY Opened_On__c LIMIT 200]) {
                if (o.Log__c != null && o.Log__c.contains(BACKSTOP_MARK)) continue;
                String what;
                Id to = o.Assigned_To__c;
                if (deputy != null && o.Assigned_To__c != deputy.Id && !isOwnFor(deputy.Id, o.Contact__c)) {
                    to = deputy.Id;
                    what = BACKSTOP_MARK + ': handed to the safety deputy, ' + deputy.Name.left(80);
                } else {
                    what = BACKSTOP_MARK + (o.Assigned_To__r == null ? ': not assigned to anyone' : ': still with ' + o.Assigned_To__r.Name.left(80));
                }
                changed.add(new WCF_Outreach__c(Id = o.Id, Assigned_To__c = to,
                    Log__c = withLine(o.Log__c, WCF_Outreach.stamp(now) + ' | WCF app | ' + what)));
            }
            if (changed.isEmpty()) return 0;
            update changed;
            Set<Id> to = new Set<Id>();
            if (lead != null) to.add(lead.Id);
            if (deputy != null) to.add(deputy.Id);
            for (WCF_Outreach__c o : changed) if (o.Assigned_To__c != null) to.add(o.Assigned_To__c);
            try {
                List<Messaging.SingleEmailMessage> mail = new List<Messaging.SingleEmailMessage>();
                for (Id u : to) mail.add(backstopEmail(u, changed.size()));
                WCF_AppSafety.sent = mail;
                if (!Test.isRunningTest()) Messaging.sendEmail(mail, false);
            } catch (Exception e) {
                System.debug(LoggingLevel.ERROR, 'WCF_AppSafety backstop email ' + e.getTypeName() + ': ' + e.getMessage());
            }
            return changed.size();
        }

        /** A short staff email: how many, and a button to the app. No names, no scores, no reasons. */
        Messaging.SingleEmailMessage backstopEmail(Id userId, Integer n) {
            String subject = n == 1 ? 'A high-risk follow-up has not been contacted after 24 hours'
                : n + ' high-risk follow-ups have not been contacted after 24 hours';
            String html = '<p>' + WCF_EmailLayout.esc(subject) + '. It is now with the safety deputy where one is set up. '
                + 'Please check it in the WCF app and record what happened.</p>'
                + WCF_EmailLayout.linkButton(APP_URL + '/work?filter=risk', 'Open high-risk follow-ups');
            Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
            m.setTargetObjectId(userId);
            m.setSaveAsActivity(false);
            m.setSenderDisplayName('Warriors Choice Foundation');
            m.setSubject('[WCF Internal] ' + subject);
            m.setHtmlBody(WCF_EmailLayout.staffShell('HIGH-RISK FOLLOW-UP: 24-HOUR CHECK', html));
            m.setPlainTextBody(subject + '. It is now with the safety deputy where one is set up. Please check it in the WCF app: '
                + APP_URL + '/work?filter=risk');
            return m;
        }
    }
}
