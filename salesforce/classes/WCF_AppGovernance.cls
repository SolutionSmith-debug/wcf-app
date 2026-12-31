/**
 * WCF_AppGovernance: Systems & Governance extras for Salesforce admins in the WCF web app (Seth, Dec 21 2026:
 * "Salesforce API and storage meters" and a "quarterly access review: who holds which permission set").
 * Called AS THE SIGNED-IN STAFF USER. Every route answers 403 unless that user has "Modify All Data" through their
 * profile or a permission set: the same line the Systems page draws for background jobs and the app's activity log
 * (WCF_AppViews.isAdmin). "View Setup" is not enough: Salesforce gives it to office staff and read-only profiles too.
 *
 *   GET  /services/apexrest/wcfapp/v1/governance/limits
 *        Salesforce's own org limits that WCF's app, forms and automation lean on: API calls (last 24 hours), data
 *        and file storage, background Apex runs (last 24 hours), emails sent from Apex and from flows (today, GMT).
 *        Numbers only: { key, used, max } for a fixed list of limit names.
 *   GET  /services/apexrest/wcfapp/v1/governance/access
 *        The access review: every assigned permission set and permission set group, and each profile that gives admin
 *        powers or a WCF safety, score, spending or approvals permission. For each, who holds it (name, profile,
 *        active, last sign-in) and plain flags (inactive user, no sign-in for 90 days, never signed in). Also this
 *        quarter (Eastern time), whether it has been reviewed, and the last 8 reviews.
 *   POST /services/apexrest/wcfapp/v1/governance/access   {"note":"<up to 1000 characters>","key":"<this press>"} (both optional)
 *        Record that this user reviewed access: a WCF_Access_Review__c with who, when, the quarter, counts and a
 *        plain-text snapshot of the list as it stood. The same key again adds nothing (WCF_SaveOnce): the answer to the
 *        first was lost on the way. Answers with the access review again.
 *
 * Read-only towards access itself: nobody is given or refused anything here. Changes are made in Salesforce Setup
 * (the app links to each user and permission set). The review records are read and written in system mode after
 * the admin check, so admins see each other's reviews whatever their object access; the object is Public Read Only.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/* (Salesforce picks the longest pattern that matches).
 * Access to the class is granted by the WCF_App_User permission set. Contract mirrored in the app's worker/governance.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/governance/*')
global with sharing class WCF_AppGovernance {
    /** Salesforce limit names shown on the Systems page, in this order. */
    public static final List<String> LIMIT_KEYS = new List<String>{
        'DailyApiRequests', 'DataStorageMB', 'FileStorageMB', 'DailyAsyncApexExecutions', 'SingleEmail', 'DailyWorkflowEmails'
    };
    /** Custom permissions that make a permission set sensitive, and the reason shown for each. */
    public static final Map<String, String> SENSITIVE_PERMS = new Map<String, String>{
        'WCF_View_Scores' => 'scores',
        'WCF_Safety_Lead' => 'safety', 'WCF_Safety_Deputy' => 'safety', 'WCF_Safety_Responder' => 'safety',
        'WCF_Spending_Admin' => 'spending', 'WCF_Approvals_Admin' => 'approvals', 'WCF_Super_Admin' => 'access'
    };
    /** No sign-in for this many days is flagged. */
    public static final Integer STALE_DAYS = 90;
    public static final Integer NOTE_MAX = 1000;
    static final Integer SNAPSHOT_MAX = 100000;
    static final String TZ = 'America/New_York';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'limits' && r != 'access') { send(404, err('not_found')); return; }
            if (!isAdmin()) { send(403, err('forbidden')); return; }
            if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
            send(200, r == 'limits' ? limitRows() : access());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppGovernance GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'access') { send(404, err('not_found')); return; }
            if (!isAdmin()) { send(403, err('forbidden')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) body = new Map<String, Object>();
            for (String k : body.keySet()) if (k != 'note' && k != 'key') { send(400, err('bad_request')); return; }
            Object n = body.get('note');
            if (n != null && !(n instanceof String)) { send(400, err('bad_request')); return; }
            String note = n == null ? '' : ((String) n).trim();
            if (note.length() > NOTE_MAX) { send(400, err('note_too_long')); return; }
            record(note, WCF_SaveOnce.key(body.get('key'), UserInfo.getUserId()));
            send(200, access());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppGovernance POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // ── limits ───────────────────────────────────────────────────────────────

    public static Map<String, Object> limitRows() {
        List<Object> rows = new List<Object>();
        Boolean available = true;
        try {
            Map<String, System.OrgLimit> m = OrgLimits.getMap();
            for (String k : LIMIT_KEYS) {
                System.OrgLimit l = m.get(k);
                if (l == null) continue;
                rows.add(new Map<String, Object>{ 'key' => k, 'used' => l.getValue(), 'max' => l.getLimit() });
            }
        } catch (Exception e) { available = false; }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'available' => available, 'rows' => rows };
    }

    // ── access review ────────────────────────────────────────────────────────

    /** One row of the review: a permission set, a permission set group, or a profile with admin powers. */
    class Grant {
        String gid, kind, name, label;
        Boolean wcf = false;
        Set<String> why = new Set<String>();
        Map<Id, User> holders = new Map<Id, User>();
        Map<Id, DateTime> expires = new Map<Id, DateTime>();
        Grant(String gid, String kind, String name, String label) {
            this.gid = gid; this.kind = kind; this.name = name; this.label = label;
            this.wcf = name != null && name.startsWith('WCF_');
        }
        Boolean sensitive() { return !why.isEmpty(); }
        Integer rank() { return sensitive() ? 0 : wcf ? 1 : 2; }
    }

    /** Admin powers a permission set (or a profile's own permission set) can carry. */
    static Set<String> powers(PermissionSet p) {
        Set<String> out = new Set<String>();
        if (p == null) return out;
        if (p.PermissionsModifyAllData == true) out.add('modifyAll');
        if (p.PermissionsViewAllData == true) out.add('viewAll');
        if (p.PermissionsManageUsers == true) out.add('manageUsers');
        if (p.PermissionsViewSetup == true) out.add('viewSetup');
        return out;
    }

    /** Everything assigned, grouped, sensitive first. */
    static List<Grant> grants() {
        List<PermissionSetAssignment> rows = [SELECT AssigneeId, PermissionSetId, PermissionSetGroupId, ExpirationDate,
                PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile, PermissionSet.ProfileId, PermissionSet.Profile.Name,
                PermissionSet.PermissionsModifyAllData, PermissionSet.PermissionsViewAllData, PermissionSet.PermissionsManageUsers,
                PermissionSet.PermissionsViewSetup, PermissionSetGroup.DeveloperName, PermissionSetGroup.MasterLabel
            FROM PermissionSetAssignment LIMIT 5000];

        Set<Id> userIds = new Set<Id>(), setIds = new Set<Id>(), groupIds = new Set<Id>();
        for (PermissionSetAssignment a : rows) {
            userIds.add(a.AssigneeId);
            setIds.add(a.PermissionSetId);
            if (a.PermissionSetGroupId != null) groupIds.add(a.PermissionSetGroupId);
        }
        Map<Id, User> users = new Map<Id, User>([SELECT Id, Name, IsActive, LastLoginDate, UserType, Profile.Name FROM User WHERE Id IN :userIds]);

        // WCF custom permissions each permission set grants (profiles' own sets included).
        Map<Id, String> cpWhy = new Map<Id, String>();
        for (CustomPermission cp : [SELECT Id, DeveloperName FROM CustomPermission WHERE DeveloperName IN :SENSITIVE_PERMS.keySet() AND NamespacePrefix = null])
            cpWhy.put(cp.Id, SENSITIVE_PERMS.get(cp.DeveloperName));
        Map<Id, Set<String>> setWhy = new Map<Id, Set<String>>();
        // A group passes on what its member sets carry.
        Map<Id, Set<Id>> groupSets = new Map<Id, Set<Id>>();
        Map<Id, PermissionSet> memberSets = new Map<Id, PermissionSet>();
        if (!groupIds.isEmpty()) {
            for (PermissionSetGroupComponent c : [SELECT PermissionSetGroupId, PermissionSetId, PermissionSet.PermissionsModifyAllData,
                    PermissionSet.PermissionsViewAllData, PermissionSet.PermissionsManageUsers, PermissionSet.PermissionsViewSetup
                    FROM PermissionSetGroupComponent WHERE PermissionSetGroupId IN :groupIds]) {
                if (!groupSets.containsKey(c.PermissionSetGroupId)) groupSets.put(c.PermissionSetGroupId, new Set<Id>());
                groupSets.get(c.PermissionSetGroupId).add(c.PermissionSetId);
                memberSets.put(c.PermissionSetId, c.PermissionSet);
            }
        }
        if (!cpWhy.isEmpty()) {
            Set<Id> parents = new Set<Id>(setIds);
            parents.addAll(memberSets.keySet());
            for (SetupEntityAccess s : [SELECT ParentId, SetupEntityId FROM SetupEntityAccess WHERE SetupEntityId IN :cpWhy.keySet() AND ParentId IN :parents]) {
                if (!setWhy.containsKey(s.ParentId)) setWhy.put(s.ParentId, new Set<String>());
                setWhy.get(s.ParentId).add(cpWhy.get(s.SetupEntityId));
            }
        }

        Map<String, Grant> byKey = new Map<String, Grant>();
        for (PermissionSetAssignment a : rows) {
            User u = users.get(a.AssigneeId);
            // A switched-off login can't sign in: it is on no list of staff (Seth, Dec 31 2026).
            if (u == null || u.IsActive != true) continue;
            PermissionSet ps = a.PermissionSet;
            Grant g;
            if (a.PermissionSetGroupId != null) {
                String key = 'group:' + a.PermissionSetGroupId;
                g = byKey.get(key);
                if (g == null) {
                    g = new Grant(a.PermissionSetGroupId, 'group', a.PermissionSetGroup.DeveloperName, a.PermissionSetGroup.MasterLabel);
                    g.why.addAll(powers(ps));
                    if (setWhy.containsKey(a.PermissionSetId)) g.why.addAll(setWhy.get(a.PermissionSetId));
                    Set<Id> members = groupSets.get(a.PermissionSetGroupId);
                    if (members != null) for (Id m : members) {
                        g.why.addAll(powers(memberSets.get(m)));
                        if (setWhy.containsKey(m)) g.why.addAll(setWhy.get(m));
                    }
                    byKey.put(key, g);
                }
            } else if (ps != null && ps.IsOwnedByProfile == true) {
                // A profile is listed only when it carries an admin power or a WCF sensitive permission.
                Set<String> why = powers(ps);
                if (setWhy.containsKey(a.PermissionSetId)) why.addAll(setWhy.get(a.PermissionSetId));
                if (why.isEmpty() || ps.ProfileId == null) continue;
                String key = 'profile:' + ps.ProfileId;
                g = byKey.get(key);
                if (g == null) {
                    String pname = ps.Profile == null ? 'Profile' : ps.Profile.Name;
                    g = new Grant(ps.ProfileId, 'profile', pname, pname);
                    g.wcf = false;
                    g.why.addAll(why);
                    byKey.put(key, g);
                }
            } else {
                String key = 'set:' + a.PermissionSetId;
                g = byKey.get(key);
                if (g == null) {
                    g = new Grant(a.PermissionSetId, 'set', ps == null ? null : ps.Name, ps == null ? 'Permission set' : ps.Label);
                    g.why.addAll(powers(ps));
                    if (setWhy.containsKey(a.PermissionSetId)) g.why.addAll(setWhy.get(a.PermissionSetId));
                    byKey.put(key, g);
                }
            }
            g.holders.put(u.Id, u);
            if (a.ExpirationDate != null) g.expires.put(u.Id, a.ExpirationDate);
        }

        List<Grant> out = new List<Grant>();
        for (Integer rank = 0; rank < 3; rank++) {
            Map<String, Grant> byLabel = new Map<String, Grant>();
            for (Grant g : byKey.values()) if (g.rank() == rank) byLabel.put((g.label == null ? '' : g.label.toLowerCase()) + '|' + g.gid, g);
            List<String> keys = new List<String>(byLabel.keySet());
            keys.sort();
            for (String k : keys) out.add(byLabel.get(k));
        }
        return out;
    }

    @TestVisible static List<String> flags(User u, DateTime now) {
        List<String> f = new List<String>();
        if (u.IsActive != true) f.add('inactive');
        else if (u.LastLoginDate == null) f.add('never');
        else if (u.LastLoginDate < now.addDays(-STALE_DAYS)) f.add('stale');
        return f;
    }

    static List<String> sorted(Set<String> s) {
        List<String> l = new List<String>(s);
        l.sort();
        return l;
    }

    static List<User> byName(Map<Id, User> m) {
        Map<String, User> k = new Map<String, User>();
        for (User u : m.values()) k.put((u.Name == null ? '' : u.Name.toLowerCase()) + '|' + u.Id, u);
        List<String> keys = new List<String>(k.keySet());
        keys.sort();
        List<User> out = new List<User>();
        for (String s : keys) out.add(k.get(s));
        return out;
    }

    public static Map<String, Object> access() {
        DateTime now = System.now();
        List<Grant> gs = grants();
        Set<Id> people = new Set<Id>(), flagged = new Set<Id>();
        List<Object> rows = new List<Object>();
        for (Grant g : gs) {
            List<Object> holders = new List<Object>();
            for (User u : byName(g.holders)) {
                List<String> f = flags(u, now);
                if (u.IsActive == true) people.add(u.Id);
                if (!f.isEmpty()) flagged.add(u.Id);
                holders.add(new Map<String, Object>{
                    'userId' => u.Id, 'name' => u.Name, 'profile' => u.Profile == null ? null : u.Profile.Name,
                    'active' => u.IsActive == true, 'lastLogin' => WCF_AppApi.iso(u.LastLoginDate), 'type' => u.UserType,
                    'expires' => WCF_AppApi.iso(g.expires.get(u.Id)), 'flags' => f
                });
            }
            rows.add(new Map<String, Object>{
                'id' => g.gid, 'kind' => g.kind, 'name' => g.name, 'label' => g.label, 'wcf' => g.wcf,
                'sensitive' => sorted(g.why), 'holders' => holders
            });
        }
        String q = quarterOf(now);
        Map<String, Object> done = null;
        List<Object> history = new List<Object>();
        for (WCF_Access_Review__c r : [SELECT Reviewed_On__c, Reviewed_By__r.Name, Quarter__c, People__c, Flagged__c, Note__c
                FROM WCF_Access_Review__c ORDER BY Reviewed_On__c DESC LIMIT 8]) {
            Map<String, Object> row = new Map<String, Object>{
                'on' => WCF_AppApi.iso(r.Reviewed_On__c), 'by' => r.Reviewed_By__r == null ? null : r.Reviewed_By__r.Name,
                'quarter' => r.Quarter__c, 'people' => r.People__c == null ? 0 : r.People__c.intValue(),
                'flagged' => r.Flagged__c == null ? 0 : r.Flagged__c.intValue(), 'note' => r.Note__c
            };
            history.add(row);
            if (done == null && r.Quarter__c == q) done = row;
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'quarter' => q, 'dueBy' => quarterEnd(q), 'staleDays' => STALE_DAYS,
            'people' => people.size(), 'flagged' => flagged.size(), 'grants' => rows, 'done' => done, 'history' => history
        };
    }

    static Boolean kept(String key) {
        return key != null && [SELECT COUNT() FROM WCF_Access_Review__c WHERE Save_Key__c = :key] > 0;
    }

    /** Save a review with a plain-text copy of the list as it stands, unless this press already saved one. */
    static void record(String note, String key) {
        if (kept(key)) return;
        DateTime now = System.now();
        List<Grant> gs = grants();
        Set<Id> people = new Set<Id>(), flagged = new Set<Id>();
        List<String> lines = new List<String>{
            'WCF access review ' + quarterOf(now) + ', by ' + UserInfo.getName() + ', ' + now.format('yyyy-MM-dd HH:mm', TZ) + ' Eastern',
            'Flags: inactive = user switched off; stale = no sign-in for ' + STALE_DAYS + ' days; never = never signed in.', ''
        };
        for (Grant g : gs) {
            String head = (g.kind == 'profile' ? 'Profile: ' : g.kind == 'group' ? 'Group: ' : '') + g.label
                + (g.name != null && g.kind != 'profile' && g.name != g.label ? ' (' + g.name + ')' : '');
            if (g.sensitive()) head += ' [sensitive: ' + String.join(sorted(g.why), ', ') + ']';
            List<String> names = new List<String>();
            for (User u : byName(g.holders)) {
                List<String> f = flags(u, now);
                if (u.IsActive == true) people.add(u.Id);
                if (!f.isEmpty()) flagged.add(u.Id);
                names.add(u.Name + (f.isEmpty() ? '' : ' (' + String.join(f, ', ') + ')'));
            }
            lines.add(head + ': ' + String.join(names, '; '));
        }
        String snap = String.join(lines, '\n');
        if (snap.length() > SNAPSHOT_MAX) snap = snap.left(SNAPSHOT_MAX - 20) + '\n[list cut short]';
        try {
            insert new WCF_Access_Review__c(Reviewed_By__c = UserInfo.getUserId(), Reviewed_On__c = now, Quarter__c = quarterOf(now), Save_Key__c = key,
                People__c = people.size(), Flagged__c = flagged.size(), Snapshot__c = snap, Note__c = String.isBlank(note) ? null : note);
        } catch (DmlException e) {
            // The same press arrived twice at once, and the other one got there first.
            if (!kept(key)) throw e;
        }
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** "2026-Q4" for a moment, in Eastern time. */
    @TestVisible static String quarterOf(DateTime t) {
        String ym = t.format('yyyy-MM', TZ);
        Integer m = Integer.valueOf(ym.right(2));
        return ym.left(4) + '-Q' + String.valueOf((m + 2) / 3);
    }
    /** Last day of a quarter, YYYY-MM-DD. */
    @TestVisible static String quarterEnd(String q) {
        Integer y = Integer.valueOf(q.left(4)), n = Integer.valueOf(q.right(1));
        return String.valueOf(Date.newInstance(y, n * 3, 1).addMonths(1).addDays(-1));
    }

    /** Admin = "Modify All Data" through a profile or permission set. Not cached: tests switch users. */
    @TestVisible static Boolean isAdmin() {
        try {
            return ![SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :UserInfo.getUserId()
                AND PermissionSet.PermissionsModifyAllData = true LIMIT 1].isEmpty();
        } catch (Exception e) { return false; }
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/governance/').removeEnd('/').toLowerCase();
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
