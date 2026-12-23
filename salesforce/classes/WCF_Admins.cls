/**
 * WCF_Admins: who counts as an admin of the WCF web app (Seth, Dec 23 2026: "Any admin should be able to approve basic
 * things. The only powers reserved for super admin currently are what we have already described."). The one place that
 * decides it, so every page means the same people.
 *
 * An admin: an active user with the app sign-in, on no track, who is either a Salesforce administrator ("Modify All
 * Data", by profile or permission set) or holds the app's Super admin role. "View Setup" is not the sign of one: Salesforce
 * gives it to ordinary profiles too (Standard User, Read Only). Someone on a track is never an admin, whatever else they
 * hold: a track is one program's work.
 *
 * Being an admin gives no access by itself, and it opens nothing kept for super admins, the safety roles, the score
 * viewer or the board. Permission set assignments are setup data, read in system context; only user Ids leave this class.
 */
public without sharing class WCF_Admins {
    public static final String SUPER_PERM = 'WCF_Super_Admin';
    @TestVisible static Set<Id> cache;

    /** Every admin's user Id. */
    public static Set<Id> all() {
        if (cache != null) return cache.clone();
        Set<Id> app = new Set<Id>(), onTrack = new Set<Id>();
        // Each track's permission set is named like its custom permission (WCF_AppTracks.PERMS).
        Set<String> trackSets = new Set<String>(WCF_AppTracks.PERMS.values()), names = new Set<String>(trackSets);
        names.add(WCF_AppStaff.APP_PERMSET);
        Map<Id, Set<String>> inGroup = new Map<Id, Set<String>>();
        for (PermissionSetGroupComponent c : [SELECT PermissionSetGroupId, PermissionSet.Name FROM PermissionSetGroupComponent WHERE PermissionSet.Name IN :names]) {
            if (!inGroup.containsKey(c.PermissionSetGroupId)) inGroup.put(c.PermissionSetGroupId, new Set<String>());
            inGroup.get(c.PermissionSetGroupId).add(c.PermissionSet.Name);
        }
        for (PermissionSetAssignment a : [SELECT AssigneeId, PermissionSet.Name, PermissionSetGroupId FROM PermissionSetAssignment
                WHERE (PermissionSet.Name IN :names OR PermissionSetGroupId IN :inGroup.keySet()) AND Assignee.IsActive = true LIMIT 5000]) {
            Set<String> held = inGroup.containsKey(a.PermissionSetGroupId) ? inGroup.get(a.PermissionSetGroupId) : new Set<String>{ a.PermissionSet.Name };
            for (String n : held) if (trackSets.contains(n)) onTrack.add(a.AssigneeId); else app.add(a.AssigneeId);
        }
        app.removeAll(onTrack);
        cache = new Set<Id>();
        if (app.isEmpty()) return new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE AssigneeId IN :app AND PermissionSet.PermissionsModifyAllData = true LIMIT 5000])
            cache.add(a.AssigneeId);
        Set<Id> permIds = new Map<Id, CustomPermission>([SELECT Id FROM CustomPermission WHERE DeveloperName = :SUPER_PERM AND NamespacePrefix = null]).keySet();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE AssigneeId IN :app
                AND PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId IN :permIds) LIMIT 5000]) cache.add(a.AssigneeId);
        return cache.clone();
    }

    public static Boolean has(Id userId) {
        if (cache == null) all();
        return userId != null && cache.contains(userId);
    }

    /** Is the signed-in person an admin? */
    public static Boolean me() { return has(UserInfo.getUserId()); }

    /** Is there an admin besides this person? */
    public static Boolean besides(Id userId) {
        Set<Id> others = all();
        others.remove(userId);
        return !others.isEmpty();
    }

    /** Tests change assignments mid-transaction: forget what was looked up. */
    public static void reset() { cache = null; }
}
