/**
 * WCF_AppStaff: who can be assigned work in the WCF web app = active users holding the WCF_App_User permission set,
 * by itself or through a track (a permission set group, see WCF_AppTracks). Permission set assignments are setup data,
 * so this reads them in system context ("without sharing"); only each user's Id and name leave this class, with whether
 * they may take a flagged follow-up (a safety responder), their safety role and their track, if any.
 */
public without sharing class WCF_AppStaff {
    public static final String APP_PERMSET = 'WCF_App_User';
    static List<User> cache;
    static Map<Id, Set<String>> tracks;

    public static List<Object> everyone() {
        List<Object> out = new List<Object>();
        Set<Id> responders = WCF_AppSafety.responders();
        for (User u : users()) {
            Set<String> t = tracksOf(u.Id);
            out.add(new Map<String, Object>{ 'id' => u.Id, 'name' => u.Name, 'me' => u.Id == UserInfo.getUserId(),
                'responder' => responders.contains(u.Id), 'role' => WCF_AppSafety.roleOf(u.Id),
                'track' => t.isEmpty() ? null : new List<String>(t)[0] });
        }
        return out;
    }

    /** The user's name if they can be assigned, otherwise null. */
    public static String nameOf(Id uid) {
        for (User u : users()) if (u.Id == uid) return u.Name;
        return null;
    }

    /** May this person be handed a follow-up with this reason? Someone on a track: their own track's only. */
    public static Boolean canWork(Id uid, String reason) {
        Set<String> t = tracksOf(uid);
        return t.isEmpty() || t.contains(WCF_AppTracks.ofReason(reason));
    }

    /** Someone with the app who works with this track's people: on that track, or on none. Leadership's are for whoever is on no track. */
    public static Boolean mayTake(Id uid, String track) {
        if (nameOf(uid) == null) return false;
        Set<String> t = tracksOf(uid);
        return t.isEmpty() || t.contains(track);
    }

    /** Everyone assigned this permission set, by itself or through a permission set group. User Ids. */
    public static Set<Id> assigned(String permSet) {
        Set<Id> groups = new Set<Id>(), out = new Set<Id>();
        for (PermissionSetGroupComponent c : [SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSet.Name = :permSet])
            groups.add(c.PermissionSetGroupId);
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment
                WHERE (PermissionSet.Name = :permSet OR PermissionSetGroupId IN :groups) AND Assignee.IsActive = true LIMIT 5000]) out.add(a.AssigneeId);
        return out;
    }

    /** Which tracks this person holds (WCF_AppTracks keys): the same answer their own custom permissions give them. */
    static Set<String> tracksOf(Id uid) {
        if (tracks == null) {
            tracks = new Map<Id, Set<String>>();
            for (String t : WCF_AppTracks.PERMS.keySet())
                for (Id u : assigned(WCF_AppTracks.PERMS.get(t))) {   // each track's permission set is named like its custom permission
                    if (!tracks.containsKey(u)) tracks.put(u, new Set<String>());
                    tracks.get(u).add(t);
                }
        }
        return tracks.containsKey(uid) ? tracks.get(uid) : new Set<String>();
    }

    public static List<User> users() {
        if (cache != null) return cache;
        Set<Id> ids = assigned(APP_PERMSET);
        cache = [SELECT Id, Name FROM User WHERE Id IN :ids AND IsActive = true ORDER BY Name LIMIT 500];
        return cache;
    }

    /** Tests change assignments mid-transaction: forget what was looked up. */
    public static void reset() { cache = null; tracks = null; }
}
