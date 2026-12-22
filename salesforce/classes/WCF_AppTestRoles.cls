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

    public static User staff(String tag, List<String> permSets) {
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            // Start from a known state: real holders of the safety roles in this org are taken off for the test (rolled back after).
            if (!clean) {
                delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name IN ('WCF_Safety_Lead', 'WCF_Safety_Deputy',
                    'WCF_Safety_Responder', 'WCF_Score_Viewer') AND Assignee.LastName != null AND (NOT Assignee.LastName LIKE 'ZZTEST%')];
                clean = true;
            }
            String uniq = tag + String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            u = new User(ProfileId = UserInfo.getProfileId(), FirstName = 'Zz', LastName = 'ZZTEST ' + tag, Alias = ('zz' + tag).left(8),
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
