/**
 * WCF_AppStaff: who can be assigned work in the WCF web app = active users holding the
 * WCF_App_User permission set. Permission set assignments are setup data, so this reads them in
 * system context ("without sharing"); only each user's Id and name leave this class, with whether they may take a
 * flagged follow-up (a safety responder) and their safety role, if any.
 */
public without sharing class WCF_AppStaff {
    public static final String APP_PERMSET = 'WCF_App_User';
    static List<User> cache;

    public static List<Object> everyone() {
        List<Object> out = new List<Object>();
        Set<Id> responders = WCF_AppSafety.responders();
        for (User u : users()) out.add(new Map<String, Object>{ 'id' => u.Id, 'name' => u.Name, 'me' => u.Id == UserInfo.getUserId(),
            'responder' => responders.contains(u.Id), 'role' => WCF_AppSafety.roleOf(u.Id) });
        return out;
    }

    /** The user's name if they can be assigned, otherwise null. */
    public static String nameOf(Id uid) {
        for (User u : users()) if (u.Id == uid) return u.Name;
        return null;
    }

    static List<User> users() {
        if (cache != null) return cache;
        Set<Id> ids = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment
                WHERE PermissionSet.Name = :APP_PERMSET AND Assignee.IsActive = true LIMIT 500]) ids.add(a.AssigneeId);
        cache = [SELECT Id, Name FROM User WHERE Id IN :ids AND IsActive = true ORDER BY Name LIMIT 500];
        return cache;
    }
}
