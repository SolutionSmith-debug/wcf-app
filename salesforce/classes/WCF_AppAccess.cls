/**
 * WCF_AppAccess: super admins give and take away the WCF web app's own roles for other staff, from inside the app
 * (Seth, Dec 22 2026: "the superadmin control permission sets for other back office accounts from inside the web app").
 *
 *   GET  /services/apexrest/wcfappaccess/v1/access    staff and the app roles each one holds, and the last changes
 *   POST /services/apexrest/wcfappaccess/v1/request   {"userId","role","give":true|false,"reason"}  check a change and write
 *                                                     it down (WCF_Access_Change__c, "Started"); answers {"changeId"}
 *   POST /services/apexrest/wcfappaccess/v1/apply     {"changeId"}  check it again, then make it
 *
 * Two steps because Salesforce won't save a record and a permission set assignment in one transaction, and the record
 * comes first: nothing is ever changed without a line that says who, for whom, what, when and why. Salesforce's own
 * Setup Audit Trail lists every assignment too, and nobody can edit that.
 *
 * Who: the custom permission WCF_Super_Admin only (permission set WCF_Super_Admin, which is also the only one that opens
 * this class). It is not a Salesforce admin power: a super admin gets no Setup access from it, and it shows no scores,
 * no high-risk flags and no hourly costs. The rules are kept here, so they hold whatever calls this class:
 *
 *  - Only the permission sets in ROLES. A role is refused if someone has since added a Salesforce admin power to it, so
 *    this page can never hand out more than the app's own roles.
 *  - Nobody changes their own access. So a super admin can't give themselves a role, and the last one can't be removed
 *    here (someone else would have to do it, and they would still be a super admin).
 *  - Only ordinary, switched-on staff users can be given a role. Never the member service user or another integration.
 *  - Safety lead, safety deputy: one person each, and never the same person. Board Secretary and Chair: never the same.
 *  - Every role needs the app itself (WCF_App_User). Taking the app away takes every role on the list with it.
 *
 * Tracks (Seth, Dec 23 2026: "management for tracks" instead of named staff). A track is a permission set group in
 * TRACKS: app sign-in, the track's own permission set and the roles that belong to it, given and taken away in one step
 * by the same two calls ("role" is then the group's name). Its rules:
 *
 *  - One track per person. The restriction rules that keep each track to its own follow-ups compare one value,
 *    WCF_Track__c on the user, which is set and cleared here with the group.
 *  - Only for someone on a Minimum Access profile. A track adds access and can't take any away, so on a wider profile
 *    it would limit nothing.
 *  - The group must be made of TRACK_PARTS only, with no admin power in it. If someone changed it in Setup, it is refused.
 *  - Roles the track already includes are folded into it, so taking the track away takes all of it, app sign-in included.
 *
 * Permission set assignments and the log are read and written in system mode, after the super admin check: that is what
 * lets a super admin who isn't a Salesforce admin do this and nothing more. Contract mirrored in the app's worker/staff-access.ts.
 */
@RestResource(urlMapping='/wcfappaccess/v1/*')
global with sharing class WCF_AppAccess {
    public static final String PERM = 'WCF_Super_Admin';
    public static final String APP = 'WCF_App_User';
    public static final Integer REASON_MIN = 10;
    public static final Integer REASON_MAX = 500;
    /** A change must be made within this many minutes of being written down. */
    static final Integer FRESH_MINUTES = 5;
    static final Integer LOG_ROWS = 50;
    static final Integer USER_CAP = 1000;

    /** The only permission sets this class ever assigns or removes. Never add one that isn't the app's own. */
    public static final List<String> ROLES = new List<String>{
        APP,
        'WCF_Checkin_Staff', 'WCF_Weekly_Checks_Staff', 'WCF_Class_Staff', 'WCF_Resiliency_Zoom', 'WCF_Training_Staff', 'WCF_Handler_Uploads',
        'WCF_Volunteer_Staff', 'WCF_Website_Events', 'WCF_Store_Orders', 'WCF_Shop_Manager', 'WCF_Participant_Progress', 'WCF_Community_Moderator', 'WCF_Fitness_Viewer', 'WCF_Lab_Viewer',
        'WCF_Service_Dog_Reviewer', 'WCF_Service_Dog_Health', 'WCF_Development',
        'WCF_Donor_Pages', 'WCF_Executive_Roadmap', 'WCF_App_Agent',
        'WCF_Safety_Lead', 'WCF_Safety_Deputy', 'WCF_Safety_Responder', 'WCF_Score_Viewer',
        'WCF_Spending_Admin', 'WCF_Alerts_Admin', 'WCF_Form_Errors', 'WCF_Approvals_Admin',
        'WCF_Board_Secretary', 'WCF_Board_Chair', 'WCF_Board_Responder',
        PERM
    };
    /** The tracks: permission set group, and what WCF_Track__c on the user becomes. */
    public static final Map<String, String> TRACKS = new Map<String, String>{
        'WCF_Resiliency_Track' => WCF_AppTracks.RESILIENCY, 'WCF_Facilitator_Track' => WCF_AppTracks.FACILITATOR, 'WCF_Canine_Track' => WCF_AppTracks.K9, 'WCF_Community_Track' => WCF_AppTracks.COMMUNITY
    };
    /** The only permission sets a track may be made of. Never add a safety, score, money, board or super admin role. (The Class facilitator and Resiliency tracks see the scores of people in a class through WCF_AppClassPeople alone: no score field is in their permission sets.) */
    static final Set<String> TRACK_PARTS = new Set<String>{
        APP, 'WCF_Track_Resiliency', 'WCF_Track_Facilitator', 'WCF_Track_K9', 'WCF_Track_Community',
        'WCF_Checkin_Staff', 'WCF_Weekly_Checks_Staff', 'WCF_Class_Staff', 'WCF_Google_Chat', 'WCF_Training_Staff', 'WCF_Handler_Uploads', 'WCF_Service_Dog_Health',
        'WCF_Volunteer_Staff', 'WCF_Website_Events', 'WCF_Store_Orders'
    };
    static final String TRACK_PROFILE = 'Minimum Access';
    /**
     * For people on no track. Each opens a whole program's records, or every form's, and a track already brings its own
     * program's pages: on top of one, these would open what the page says stays closed.
     */
    public static final Set<String> NO_TRACK = new Set<String>{ 'WCF_Service_Dog_Reviewer', 'WCF_Resiliency_Zoom', 'WCF_Form_Errors' };
    /** Held by one person at a time. */
    public static final Set<String> ONE_PERSON = new Set<String>{ 'WCF_Safety_Lead', 'WCF_Safety_Deputy' };
    /** Never both held by the same person: each one is the check on the other. */
    public static final Map<String, String> NOT_WITH = new Map<String, String>{
        'WCF_Safety_Lead' => 'WCF_Safety_Deputy', 'WCF_Safety_Deputy' => 'WCF_Safety_Lead',
        'WCF_Board_Secretary' => 'WCF_Board_Chair', 'WCF_Board_Chair' => 'WCF_Board_Secretary'
    };
    /** Integration users: never listed, never changed here. */
    static final Set<String> SERVICE_SETS = new Set<String>{ 'WCF_Member_Service', 'WCF_Alert_Service' };
    /** Licenses for integrations say so in their name ("Salesforce Integration", "Sales Insights Integration User"). */
    static final String SERVICE_LICENSE = 'Integration';
    /** Salesforce admin powers no app role may carry (User Permissions on the permission set; ones an org doesn't have are skipped). */
    static final List<String> POWERS = new List<String>{
        'PermissionsModifyAllData', 'PermissionsViewAllData', 'PermissionsManageUsers', 'PermissionsViewSetup',
        'PermissionsAssignPermissionSets', 'PermissionsManageProfilesPermissionsets', 'PermissionsAuthorApex',
        'PermissionsCustomizeApplication', 'PermissionsModifyMetadata', 'PermissionsManageInternalUsers', 'PermissionsResetPasswords',
        'PermissionsManageRoles', 'PermissionsManageSharing', 'PermissionsViewAllUsers', 'PermissionsDataExport', 'PermissionsManageAuthProviders'
    };

    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'access') throw fail(404, 'not_found');
            if (!isSuper()) throw fail(403, 'forbidden');
            if (!req.params.isEmpty()) throw fail(400, 'bad_request');
            send(200, overview());
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAccess GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'request' && r != 'apply') throw fail(404, 'not_found');
            if (!isSuper()) throw fail(403, 'forbidden');
            Object o;
            try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw fail(400, 'bad_request'); }
            if (!(o instanceof Map<String, Object>)) throw fail(400, 'bad_request');
            Map<String, Object> b = (Map<String, Object>) o;
            send(200, r == 'request' ? ask(b) : apply(b));
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAccess POST ' + e.getTypeName() + ': ' + e.getMessage());
            // Another super admin is making a change right now: this one can be tried again.
            Boolean busy = e.getMessage() != null && e.getMessage().contains('UNABLE_TO_LOCK_ROW');
            send(busy ? 409 : 500, err(busy ? 'busy' : 'server_error'));
        }
    }

    // ── step 1: check the change and write it down ───────────────────────────

    static Map<String, Object> ask(Map<String, Object> b) {
        only(b, new Set<String>{ 'userId', 'role', 'give', 'reason' });
        Object u = b.get('userId'), r = b.get('role'), g = b.get('give'), w = b.get('reason');
        if (!(u instanceof String) || !(r instanceof String) || !(g instanceof Boolean) || !(w instanceof String)) throw fail(400, 'bad_request');
        Id userId;
        try { userId = Id.valueOf((String) u); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (userId.getSobjectType() != User.SObjectType) throw fail(400, 'bad_request');
        // Contains, not equals: the exact API name on the list, letter for letter.
        if (!new Set<String>(ROLES).contains((String) r) && !TRACKS.containsKey((String) r)) throw fail(400, 'bad_role');
        String reason = ((String) w).trim();
        if (reason.length() < REASON_MIN || reason.length() > REASON_MAX) throw fail(400, 'bad_reason');
        String no = SYS.blocked(userId, (String) r, (Boolean) g);
        if (no != null) throw fail(409, no);
        return new Map<String, Object>{ 'changeId' => SYS.start(userId, (String) r, (Boolean) g, reason) };
    }

    // ── step 2: check it again, then make it ─────────────────────────────────

    static Map<String, Object> apply(Map<String, Object> b) {
        only(b, new Set<String>{ 'changeId' });
        Object c = b.get('changeId');
        Id changeId;
        try { changeId = Id.valueOf((String) c); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (changeId.getSobjectType() != WCF_Access_Change__c.SObjectType) throw fail(400, 'bad_request');

        // One change at a time: every open change is locked first, so two super admins can't remove each other at the
        // same moment, or both fill a one-person role.
        WCF_Access_Change__c ch = SYS.lockOpen(changeId);
        if (ch == null) throw fail(409, 'change_gone');
        Boolean give = ch.Action__c == 'Give';
        String no = SYS.stillSuper() ? SYS.blocked(ch.For_User__c, ch.Role__c, give) : 'forbidden';
        if (no != null) {
            SYS.mark(changeId, 'Refused', no);
            throw fail(no == 'forbidden' ? 403 : 409, no);
        }
        Savepoint sp = Database.setSavepoint();
        try {
            List<String> also = give ? SYS.give(ch.For_User__c, ch.Role__c) : SYS.take(ch.For_User__c, ch.Role__c);
            finish(changeId, 'Done', also.isEmpty() ? null : 'Also taken away: ' + String.join(also, ', '));
            return new Map<String, Object>{ 'ok' => true, 'also' => also };
        } catch (DmlException e) {
            Database.rollback(sp);
            // The assignment was refused by Salesforce (most often: the person's license doesn't allow it).
            finish(changeId, 'Failed', e.getNumDml() > 0 ? e.getDmlMessage(0) : 'Salesforce refused it');
            throw fail(409, 'sf_refused');
        }
    }

    /** The log line's last word, written apart from the assignment (Salesforce won't save both in one transaction). */
    @future
    static void finish(Id changeId, String status, String result) { SYS.mark(changeId, status, result); }

    // ── the page ─────────────────────────────────────────────────────────────

    static Map<String, Object> overview() {
        List<Object> listed = new List<Object>();
        Map<String, PermissionSet> sets = SYS.sets();
        Set<Id> strong = SYS.powerful(sets.values());
        for (String r : ROLES) {
            PermissionSet p = sets.get(r);
            listed.add(new Map<String, Object>{ 'name' => r, 'ready' => p != null && !strong.contains(p.Id) });
        }
        List<Object> bundles = new List<Object>();
        Map<String, PermissionSetGroup> groups = SYS.groups();
        for (String t : TRACKS.keySet()) {
            PermissionSetGroup g = groups.get(t);
            List<String> parts = new List<String>();
            if (g != null) for (String p : SYS.parts(g.Id).keySet()) if (sets.containsKey(p)) parts.add(p);
            parts.sort();
            bundles.add(new Map<String, Object>{ 'name' => t, 'ready' => g != null && SYS.sound(g), 'roles' => parts });
        }
        return new Map<String, Object>{
            'asOf' => SYS.stamp(System.now()), 'me' => UserInfo.getUserId(),
            'roles' => listed, 'tracks' => bundles, 'people' => SYS.people(sets), 'changes' => SYS.changes()
        };
    }

    /** Super admin = the custom permission, through any permission set. Not cached: tests switch users. */
    @TestVisible static Boolean isSuper() { return FeatureManagement.checkPermission(PERM); }

    @TestVisible static final Setup SYS = new Setup();

    /** Setup data and the log, read and written in system mode. Every caller above has checked for a super admin first. */
    @TestVisible without sharing class Setup {

        /** The app's permission sets this org has, by name. */
        Map<String, PermissionSet> sets() {
            Map<String, PermissionSet> out = new Map<String, PermissionSet>();
            for (PermissionSet p : [SELECT Id, Name FROM PermissionSet WHERE Name IN :ROLES AND NamespacePrefix = null AND IsOwnedByProfile = false])
                out.put(p.Name, p);
            return out;
        }

        /** The tracks' permission set groups this org has, by name. */
        Map<String, PermissionSetGroup> groups() {
            Map<String, PermissionSetGroup> out = new Map<String, PermissionSetGroup>();
            for (PermissionSetGroup g : [SELECT Id, DeveloperName, MasterLabel, Status FROM PermissionSetGroup WHERE DeveloperName IN :TRACKS.keySet() AND NamespacePrefix = null])
                out.put(g.DeveloperName, g);
            return out;
        }

        /** The permission sets a group is made of, by name. */
        Map<String, PermissionSet> parts(Id groupId) {
            Map<String, PermissionSet> out = new Map<String, PermissionSet>();
            for (PermissionSet p : [SELECT Id, Name FROM PermissionSet WHERE Id IN (SELECT PermissionSetId FROM PermissionSetGroupComponent WHERE PermissionSetGroupId = :groupId)])
                out.put(p.Name, p);
            return out;
        }

        /** A track is given only while it is what it should be: ready in Salesforce, made of TRACK_PARTS, its own marker in it, no admin power. */
        Boolean sound(PermissionSetGroup g) {
            Map<String, PermissionSet> have = parts(g.Id);
            return g.Status == 'Updated' && TRACK_PARTS.containsAll(have.keySet()) && have.containsKey(APP)
                && have.containsKey(WCF_AppTracks.PERMS.get(TRACKS.get(g.DeveloperName))) && powerful(have.values()).isEmpty();
        }

        /** Who holds which tracks: user Id, then the groups' names. */
        Map<Id, Set<String>> onTracks() {
            Map<Id, Set<String>> out = new Map<Id, Set<String>>();
            for (PermissionSetAssignment a : [SELECT AssigneeId, PermissionSetGroup.DeveloperName FROM PermissionSetAssignment
                    WHERE PermissionSetGroup.DeveloperName IN :TRACKS.keySet() LIMIT 5000]) {
                if (!out.containsKey(a.AssigneeId)) out.put(a.AssigneeId, new Set<String>());
                out.get(a.AssigneeId).add(a.PermissionSetGroup.DeveloperName);
            }
            return out;
        }
        Set<String> tracksOf(Id userId) { Map<Id, Set<String>> all = onTracks(); return all.containsKey(userId) ? all.get(userId) : new Set<String>(); }
        /** The group and the value on the user agree. Without that, the restriction rule shows the person nothing. */
        Boolean settled(Set<String> held, String onUser) { return held.size() == 1 && TRACKS.get(new List<String>(held)[0]) == onUser; }

        /** Which of these permission sets carry a Salesforce admin power. */
        Set<Id> powerful(List<PermissionSet> which) {
            Map<String, Schema.SObjectField> f = Schema.SObjectType.PermissionSet.fields.getMap();
            List<String> tests = new List<String>();
            for (String p : POWERS) if (f.containsKey(p.toLowerCase())) tests.add(p + ' = true');
            Set<Id> ids = new Map<Id, PermissionSet>(which).keySet(), out = new Set<Id>();
            for (PermissionSet p : Database.query('SELECT Id FROM PermissionSet WHERE Id IN :ids AND (' + String.join(tests, ' OR ') + ')')) out.add(p.Id);
            return out;
        }

        /**
         * Who holds which app role: user Id, role name, then how: "direct" (assigned by itself, so it can be taken away
         * here) or the name of the permission set group it comes through (changed in Salesforce Setup only).
         */
        Map<Id, Map<String, String>> held(Map<String, PermissionSet> sets) {
            Map<Id, String> nameOf = new Map<Id, String>();
            for (PermissionSet p : sets.values()) nameOf.put(p.Id, p.Name);
            Map<Id, Map<String, String>> out = new Map<Id, Map<String, String>>();
            Map<Id, Set<Id>> inGroup = new Map<Id, Set<Id>>();
            for (PermissionSetGroupComponent c : [SELECT PermissionSetGroupId, PermissionSetId FROM PermissionSetGroupComponent WHERE PermissionSetId IN :nameOf.keySet()]) {
                if (!inGroup.containsKey(c.PermissionSetGroupId)) inGroup.put(c.PermissionSetGroupId, new Set<Id>());
                inGroup.get(c.PermissionSetGroupId).add(c.PermissionSetId);
            }
            Set<Id> setIds = nameOf.keySet(), groupIds = inGroup.keySet();
            for (PermissionSetAssignment a : [SELECT AssigneeId, PermissionSetId, PermissionSetGroupId, PermissionSetGroup.MasterLabel
                    FROM PermissionSetAssignment WHERE PermissionSetId IN :setIds OR PermissionSetGroupId IN :groupIds LIMIT 10000]) {
                if (!out.containsKey(a.AssigneeId)) out.put(a.AssigneeId, new Map<String, String>());
                Map<String, String> mine = out.get(a.AssigneeId);
                if (a.PermissionSetGroupId == null) mine.put(nameOf.get(a.PermissionSetId), 'direct');
                else for (Id s : inGroup.get(a.PermissionSetGroupId))
                    if (!mine.containsKey(nameOf.get(s))) mine.put(nameOf.get(s), a.PermissionSetGroup.MasterLabel);
            }
            return out;
        }

        /** Integration users, which are never staff. */
        Set<Id> services() {
            Set<Id> out = new Set<Id>();
            for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name IN :SERVICE_SETS]) out.add(a.AssigneeId);
            return out;
        }
        Boolean ordinary(User u, Set<Id> robots) {
            return u.UserType == 'Standard' && !robots.contains(u.Id) && (u.Profile == null || !u.Profile.UserLicense.Name.contains(SERVICE_LICENSE));
        }

        List<Object> people(Map<String, PermissionSet> sets) {
            Map<Id, Map<String, String>> all = held(sets);
            Map<Id, Set<String>> byTrack = onTracks();
            Set<Id> holders = all.keySet(), robots = services();
            List<Object> out = new List<Object>();
            for (User u : [SELECT Id, Name, Title, IsActive, LastLoginDate, UserType, WCF_Track__c, Profile.Name, Profile.UserLicense.Name, Profile.PermissionsModifyAllData
                    FROM User WHERE UserType = 'Standard' AND IsActive = true ORDER BY Name LIMIT :USER_CAP]) {
                if (!ordinary(u, robots)) continue;
                Map<String, String> mine = all.containsKey(u.Id) ? all.get(u.Id) : new Map<String, String>();
                List<Object> rs = new List<Object>();
                for (String r : ROLES) if (mine.containsKey(r))
                    rs.add(new Map<String, Object>{ 'name' => r, 'via' => mine.get(r) == 'direct' ? null : mine.get(r) });
                Set<String> ts = byTrack.containsKey(u.Id) ? byTrack.get(u.Id) : new Set<String>();
                out.add(new Map<String, Object>{
                    'userId' => u.Id, 'name' => u.Name, 'title' => u.Title, 'profile' => u.Profile == null ? null : u.Profile.Name,
                    'active' => u.IsActive == true, 'lastLogin' => stamp(u.LastLoginDate),
                    'sfAdmin' => u.Profile != null && u.Profile.PermissionsModifyAllData == true, 'roles' => rs,
                    'tracks' => new List<String>(ts), 'trackSettled' => ts.isEmpty() || settled(ts, u.WCF_Track__c),
                    'trackFits' => u.Profile != null && u.Profile.Name.startsWith(TRACK_PROFILE)
                });
            }
            return out;
        }

        List<Object> changes() {
            List<Object> out = new List<Object>();
            for (WCF_Access_Change__c c : [SELECT Name, Asked_On__c, Changed_By__r.Name, For_User__c, For_User__r.Name, Role__c, Action__c, Reason__c, Status__c, Result__c
                    FROM WCF_Access_Change__c ORDER BY Asked_On__c DESC NULLS LAST, CreatedDate DESC LIMIT :LOG_ROWS])
                out.add(new Map<String, Object>{
                    'ref' => c.Name, 'on' => stamp(c.Asked_On__c), 'by' => c.Changed_By__r == null ? null : c.Changed_By__r.Name,
                    'userId' => c.For_User__c, 'person' => c.For_User__r == null ? null : c.For_User__r.Name, 'role' => c.Role__c,
                    'give' => c.Action__c == 'Give', 'reason' => c.Reason__c, 'status' => c.Status__c, 'result' => c.Result__c
                });
            return out;
        }

        /** Why this change can't be made, as a short code, or null when it can. */
        String blocked(Id userId, String role, Boolean give) {
            if (userId == UserInfo.getUserId()) return 'own_access';
            List<User> us = [SELECT Id, IsActive, UserType, WCF_Track__c, Profile.Name, Profile.UserLicense.Name FROM User WHERE Id = :userId LIMIT 1];
            if (us.isEmpty() || !ordinary(us[0], services())) return 'bad_person';
            if (TRACKS.containsKey(role)) return trackBlocked(us[0], role, give);
            Map<String, PermissionSet> have = sets();
            PermissionSet p = have.get(role);
            if (p == null) return 'role_missing';
            Map<Id, Map<String, String>> all = held(have);
            Map<String, String> mine = all.containsKey(userId) ? all.get(userId) : new Map<String, String>();
            if (!give) return !mine.containsKey(role) ? 'no_change' : mine.get(role) == 'direct' ? null : throughTrack(userId, role) ? 'via_track' : 'via_group';

            if (mine.containsKey(role)) return 'no_change';
            if (us[0].IsActive != true) return 'person_off';
            if (role != APP && !mine.containsKey(APP)) return 'needs_app';
            if (NO_TRACK.contains(role) && !tracksOf(userId).isEmpty()) return 'on_track';
            if (!powerful(new List<PermissionSet>{ p }).isEmpty()) return 'role_has_power';
            if (NOT_WITH.containsKey(role) && mine.containsKey(NOT_WITH.get(role))) return 'role_conflict';
            if (ONE_PERSON.contains(role)) {
                Set<Id> others = new Set<Id>();
                for (Id u : all.keySet()) if (all.get(u).containsKey(role)) others.add(u);
                if (![SELECT Id FROM User WHERE Id IN :others AND IsActive = true LIMIT 1].isEmpty()) return 'one_person';
            }
            return null;
        }

        /** The same for a track. */
        String trackBlocked(User u, String track, Boolean give) {
            Set<String> mine = tracksOf(u.Id);
            if (!give) return mine.contains(track) ? null : 'no_change';
            if (mine.contains(track) && settled(mine, u.WCF_Track__c)) return 'no_change';
            if (u.IsActive != true) return 'person_off';
            PermissionSetGroup g = groups().get(track);
            if (g == null) return 'role_missing';
            if (!sound(g)) return 'track_changed';
            if (!u.Profile.Name.startsWith(TRACK_PROFILE)) return 'track_profile';
            for (String t : mine) if (t != track) return 'one_track';
            if (!mine.isEmpty()) return null;   // already on it, put there in Setup: finishing it opens nothing new
            Map<String, String> own = held(sets()).get(u.Id);
            if (own != null) for (String r : NO_TRACK) if (own.containsKey(r)) return 'opens_more';
            return null;
        }
        Boolean throughTrack(Id userId, String role) {
            for (String t : tracksOf(userId)) if (parts(groups().get(t).Id).containsKey(role)) return true;
            return false;
        }

        /** Asked again from the assignments themselves, once the lock is held: the permission check may be from before it. */
        @TestVisible Boolean stillSuper() {
            Set<Id> permIds = new Map<Id, CustomPermission>([SELECT Id FROM CustomPermission WHERE DeveloperName = :PERM AND NamespacePrefix = null]).keySet();
            return ![SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :UserInfo.getUserId()
                AND PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId IN :permIds) LIMIT 1].isEmpty();
        }

        @TestVisible Id start(Id userId, String role, Boolean give, String reason) {
            WCF_Access_Change__c c = new WCF_Access_Change__c(Changed_By__c = UserInfo.getUserId(), For_User__c = userId, Role__c = role,
                Action__c = give ? 'Give' : 'Take away', Reason__c = reason, Status__c = 'Started', Asked_On__c = System.now());
            Database.insert(c, AccessLevel.SYSTEM_MODE);
            return c.Id;
        }

        /** Locks every change still open, and gives back this one when it is the signed-in user's own and fresh. */
        WCF_Access_Change__c lockOpen(Id changeId) {
            DateTime since = System.now().addMinutes(-2 * FRESH_MINUTES), fresh = System.now().addMinutes(-FRESH_MINUTES);
            WCF_Access_Change__c mine;
            for (WCF_Access_Change__c c : [SELECT Id, Changed_By__c, For_User__c, Role__c, Action__c, Status__c, Asked_On__c
                    FROM WCF_Access_Change__c WHERE Status__c = 'Started' AND Asked_On__c >= :since LIMIT 200 FOR UPDATE])
                if (c.Id == changeId && c.Changed_By__c == UserInfo.getUserId() && c.Asked_On__c >= fresh) mine = c;
            return mine;
        }

        List<String> give(Id userId, String role) {
            if (!TRACKS.containsKey(role)) {
                insert new PermissionSetAssignment(AssigneeId = userId, PermissionSetId = sets().get(role).Id);
                return new List<String>();
            }
            Id groupId = groups().get(role).Id;
            Set<String> inIt = parts(groupId).keySet();
            if (!tracksOf(userId).contains(role)) insert new PermissionSetAssignment(AssigneeId = userId, PermissionSetGroupId = groupId);
            onUser(userId, TRACKS.get(role));
            // What they held by itself and now have through the track. They keep it: only the second copy goes.
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :userId AND PermissionSetGroupId = null
                AND PermissionSet.Name IN :inIt AND PermissionSet.NamespacePrefix = null];
            return new List<String>();
        }

        /** What the restriction rules compare a follow-up's Track with. */
        void onUser(Id userId, String track) { Database.update(new User(Id = userId, WCF_Track__c = track), AccessLevel.SYSTEM_MODE); }

        /**
         * Takes a role or a track away. Without app sign-in no other role is any use, so when it goes (by itself, or
         * with the track it came through) every other role on the list goes too. Gives back those others' names.
         */
        List<String> take(Id userId, String role) {
            List<String> also = new List<String>();
            Set<String> groupNames = role == APP ? TRACKS.keySet() : new Set<String>{ role };
            List<PermissionSetAssignment> bundles = [SELECT Id, PermissionSetGroup.DeveloperName FROM PermissionSetAssignment
                WHERE AssigneeId = :userId AND PermissionSetGroup.DeveloperName IN :groupNames AND PermissionSetGroup.NamespacePrefix = null];
            if (!bundles.isEmpty()) {
                for (PermissionSetAssignment a : bundles) if (a.PermissionSetGroup.DeveloperName != role) also.add(a.PermissionSetGroup.DeveloperName);
                delete bundles;
                Set<String> left = tracksOf(userId);
                onUser(userId, left.size() == 1 ? TRACKS.get(new List<String>(left)[0]) : null);
            }
            if (TRACKS.containsKey(role)) {
                Map<String, String> still = held(sets()).get(userId);
                if (still != null && still.containsKey(APP)) return also;
                also.add(APP);
            }
            return takeSets(userId, TRACKS.containsKey(role) ? APP : role, also);
        }

        /** Deletes the role's own assignment, and every other listed one when the role is the app. */
        List<String> takeSets(Id userId, String role, List<String> also) {
            Set<String> names = role == APP ? new Set<String>(ROLES) : new Set<String>{ role };
            List<PermissionSetAssignment> rows = [SELECT Id, PermissionSet.Name FROM PermissionSetAssignment WHERE AssigneeId = :userId
                AND PermissionSetGroupId = null AND PermissionSet.Name IN :names AND PermissionSet.NamespacePrefix = null];
            for (PermissionSetAssignment a : rows) if (a.PermissionSet.Name != role) also.add(a.PermissionSet.Name);
            also.sort();
            delete rows;
            return also;
        }

        void mark(Id changeId, String status, String result) {
            Database.update(new WCF_Access_Change__c(Id = changeId, Status__c = status, Result__c = result == null ? null : result.left(255),
                Finished_On__c = System.now()), AccessLevel.SYSTEM_MODE);
        }

        String stamp(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    static void only(Map<String, Object> b, Set<String> keys) { for (String k : b.keySet()) if (!keys.contains(k)) throw fail(400, 'bad_request'); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfappaccess/v1/').removeEnd('/').toLowerCase();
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
