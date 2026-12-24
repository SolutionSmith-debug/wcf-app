/**
 * Test helper: synthetic staff accounts with exactly the permission sets a test names, so each role in
 * WCF_AppSafety (lead, deputy, responder, score viewer, plain staff, staff who is also a participant) is tested as
 * its own user. Same profile as the running user, so object access matches; custom permissions come only from the
 * permission sets given here.
 */
@IsTest
public class WCF_AppTestRoles {
    public static final String APP = 'WCF_App_User';

    static Boolean clean = false;

    public static User staff(String tag, List<String> permSets) { return account(tag, UserInfo.getProfileId(), permSets); }

    /** A made-up manager on a track, as WCF_AppAccess leaves one: Minimum Access profile, the track's group, the track on their user. */
    public static User onTrack(String tag, String groupName) {
        User u = account(tag, minimumAccess(), new List<String>());
        PermissionSetGroup g = [SELECT Id, Status FROM PermissionSetGroup WHERE DeveloperName = :groupName];
        if (g.Status != 'Updated') Test.calculatePermissionSetGroup(g.Id);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetGroupId = g.Id);
            update new User(Id = u.Id, WCF_Track__c = WCF_AppAccess.TRACKS.get(groupName));
        }
        WCF_AppSafety.reset();
        return u;
    }

    /** Salesforce works a track's group out again in the background after a deploy changes one of its parts: finish that first. */
    public static void settleTracks() {
        for (PermissionSetGroup g : [SELECT Id FROM PermissionSetGroup WHERE DeveloperName IN :WCF_AppAccess.TRACKS.keySet() AND Status != 'Updated']) Test.calculatePermissionSetGroup(g.Id);
    }

    /** Enrolling or withdrawing someone also tells Zoom, in the background. In a test, Zoom says yes. */
    public class QuietZoom implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse r = new HttpResponse();
            r.setStatusCode(200);
            r.setBody('{}');
            return r;
        }
    }

    /** The Salesforce profile every manager on a track has: nothing beyond what permission sets add. */
    public static Id minimumAccess() { return [SELECT Id FROM Profile WHERE Name = 'Minimum Access - Salesforce'].Id; }

    public static User account(String tag, Id profileId, List<String> permSets) {
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            // Start from a known state: real holders of the safety roles in this org are taken off for the test (rolled back after).
            if (!clean) {
                delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name IN ('WCF_Safety_Lead', 'WCF_Safety_Deputy',
                    'WCF_Safety_Responder', 'WCF_Score_Viewer') AND Assignee.LastName != null AND (NOT Assignee.LastName LIKE 'ZZTEST%')];
                clean = true;
            }
            String uniq = tag + String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            u = new User(ProfileId = profileId, FirstName = 'Zz', LastName = 'ZZTEST ' + tag, Alias = ('zz' + tag).left(8),
                Email = 'zztest.' + tag.toLowerCase() + '@example.org', Username = 'zztest.' + uniq.toLowerCase() + '@example.org',
                EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York');
            insert u;
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (PermissionSet ps : [SELECT Id FROM PermissionSet WHERE Name IN :permSets])
                a.add(new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id));
            insert a;
        }
        WCF_AppSafety.reset();
        return u;
    }

    /**
     * The running user, with the app and a response duty added where missing: for tests of pages that also need the
     * runner's other permission sets (form errors, service dog applications). No score access is added.
     */
    public static User runnerAsResponder() {
        Id me = UserInfo.getUserId();
        Set<String> wanted = new Set<String>{ APP, 'WCF_Safety_Responder' };
        System.runAs(new User(Id = me)) {
            Set<String> has = new Set<String>();
            for (PermissionSetAssignment a : [SELECT PermissionSet.Name FROM PermissionSetAssignment
                    WHERE AssigneeId = :me AND PermissionSet.Name IN :wanted]) has.add(a.PermissionSet.Name);
            List<PermissionSetAssignment> add = new List<PermissionSetAssignment>();
            for (PermissionSet ps : [SELECT Id, Name FROM PermissionSet WHERE Name IN :wanted])
                if (!has.contains(ps.Name)) add.add(new PermissionSetAssignment(AssigneeId = me, PermissionSetId = ps.Id));
            if (!add.isEmpty()) insert add;
        }
        WCF_AppSafety.reset();
        return new User(Id = me);
    }

    /** A staff user who works high-risk follow-ups (the minimal status flag, no scores). */
    public static User responder() { return staff('resp', new List<String>{ APP, 'WCF_Safety_Responder' }); }
}
