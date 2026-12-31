/** Who may change access, what can never be changed, and the log. Accounts are made up; real super admins are untouched. */
@IsTest
private class WCF_AppAccessTest {
    static final String WHY = 'ZZTEST: covers event check-in this winter.';
    static final String APP = WCF_AppAccess.APP;
    static final String BOSS = WCF_AppAccess.PERM;

    /** A staff user with these permission sets. plain = a profile with no Salesforce admin powers. */
    static User person(String tag, List<String> permSets, Boolean plain) {
        User u = WCF_AppTestRoles.staff(tag, permSets);
        if (plain) {
            List<Profile> ps = [SELECT Id FROM Profile WHERE PermissionsViewSetup = false AND PermissionsModifyAllData = false
                AND UserLicense.Name = 'Salesforce' LIMIT 1];
            if (ps.isEmpty()) ps = [SELECT Id FROM Profile WHERE PermissionsModifyAllData = false AND UserLicense.Name = 'Salesforce' LIMIT 1];
            System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = u.Id, ProfileId = ps[0].Id); }
        }
        return u;
    }
    static User boss() {
        WCF_AppTestRoles.settleTracks();
        return person('boss', new List<String>{ APP, BOSS }, true);
    }
    static User staffer() { return person('staffer', new List<String>{ APP }, true); }

    static Map<String, Object> call(User asUser, String method, String path, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappaccess/v1/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(asUser) { if (method == 'GET') WCF_AppAccess.doGet(); else WCF_AppAccess.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> ask(User actor, Id forId, String role, Boolean give) {
        return call(actor, 'POST', 'request', new Map<String, Object>{ 'userId' => forId, 'role' => role, 'give' => give, 'reason' => WHY });
    }
    static Map<String, Object> apply(User actor, Object changeId) {
        return call(actor, 'POST', 'apply', new Map<String, Object>{ 'changeId' => changeId });
    }
    static void refused(String code, Map<String, Object> r) {
        System.assertEquals(code, r.get('error'));
        System.assertEquals(409, r.get('_status'));
    }
    static Set<String> roles(Id userId) {
        Set<String> out = new Set<String>();
        for (PermissionSetAssignment a : [SELECT PermissionSet.Name FROM PermissionSetAssignment WHERE AssigneeId = :userId AND PermissionSet.IsOwnedByProfile = false])
            out.add(a.PermissionSet.Name);
        return out;
    }

    @IsTest static void aSuperAdminWithNoSalesforceAdminPowerGivesARole() {
        User b = boss(), s = staffer();
        Test.startTest();
        Map<String, Object> r = ask(b, s.Id, 'WCF_Handler_Uploads', true);
        System.assertEquals(200, r.get('_status'), JSON.serialize(r));
        WCF_Access_Change__c c = [SELECT Status__c, Changed_By__c, For_User__c, Role__c, Action__c, Reason__c FROM WCF_Access_Change__c];
        System.assertEquals('Started', c.Status__c, 'written down before anything changes');
        System.assert(!roles(s.Id).contains('WCF_Handler_Uploads'));
        Map<String, Object> done = apply(b, r.get('changeId'));
        System.assertEquals(200, done.get('_status'), JSON.serialize(done));
        Test.stopTest();
        System.assertEquals(new Set<String>{ APP, 'WCF_Handler_Uploads' }, roles(s.Id));
        c = [SELECT Status__c, Changed_By__c, For_User__c, Role__c, Action__c, Reason__c, Asked_On__c, Finished_On__c FROM WCF_Access_Change__c];
        System.assertEquals('Done', c.Status__c);
        System.assertEquals(b.Id, c.Changed_By__c);
        System.assertEquals(s.Id, c.For_User__c);
        System.assertEquals('WCF_Handler_Uploads', c.Role__c);
        System.assertEquals('Give', c.Action__c);
        System.assertEquals(WHY, c.Reason__c);
        System.assert(c.Asked_On__c != null && c.Finished_On__c != null);
    }

    @IsTest static void takingTheAppAwayTakesEveryRoleWithIt() {
        User b = boss();
        User s = person('leaver', new List<String>{ APP, 'WCF_Score_Viewer', 'WCF_Training_Staff', BOSS }, true);
        Test.startTest();
        Map<String, Object> done = apply(b, ask(b, s.Id, APP, false).get('changeId'));
        System.assertEquals(200, done.get('_status'), JSON.serialize(done));
        System.assertEquals(new List<Object>{ 'WCF_Score_Viewer', BOSS, 'WCF_Training_Staff' }, done.get('also'));
        Test.stopTest();
        System.assertEquals(new Set<String>(), roles(s.Id));
        WCF_Access_Change__c c = [SELECT Status__c, Result__c, Action__c FROM WCF_Access_Change__c];
        System.assertEquals('Done', c.Status__c);
        System.assertEquals('Take away', c.Action__c);
        System.assert(c.Result__c.contains('WCF_Score_Viewer') && c.Result__c.contains('WCF_Training_Staff'));
    }

    @IsTest static void everyoneElseIsRefusedEvenSalesforceAdmins() {
        User admin = person('sfadmin', new List<String>{ APP, 'WCF_Spending_Admin' }, false), s = staffer();
        for (User u : new List<User>{ admin, s }) {
            System.assertEquals(403, call(u, 'GET', 'access', null).get('_status'));
            System.assertEquals(403, ask(u, s.Id, 'WCF_Handler_Uploads', true).get('_status'));
            System.assertEquals(403, ask(u, u.Id, BOSS, true).get('_status'));
            System.assertEquals(403, apply(u, null).get('_status'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Access_Change__c]);
    }

    @IsTest static void nobodyChangesTheirOwnAccess() {
        User b = boss();
        refused('own_access', ask(b, b.Id, 'WCF_Score_Viewer', true));
        refused('own_access', ask(b, b.Id, BOSS, false));
        refused('own_access', ask(b, b.Id, APP, false));
        // Nor by writing the change down some other way and then asking for it to be made.
        Id forged;
        System.runAs(b) { forged = WCF_AppAccess.SYS.start(b.Id, 'WCF_Score_Viewer', true, WHY); }
        refused('own_access', apply(b, forged));
        System.assertEquals('Refused', [SELECT Status__c FROM WCF_Access_Change__c WHERE Id = :forged].Status__c);
        System.assertEquals(new Set<String>{ APP, BOSS }, roles(b.Id));
    }

    @IsTest static void twoSuperAdminsCannotRemoveEachOther() {
        User a = boss(), b = person('boss2', new List<String>{ APP, BOSS }, true);
        Object first = ask(a, b.Id, BOSS, false).get('changeId'), second = ask(b, a.Id, BOSS, false).get('changeId');
        System.assertEquals(200, apply(a, first).get('_status'));
        // b wrote a change down while still a super admin: it isn't made once they no longer are.
        System.assertEquals(403, apply(b, second).get('_status'));
        System.runAs(b) { System.assertEquals(false, WCF_AppAccess.SYS.stillSuper()); }
        System.assert(roles(a.Id).contains(BOSS), 'one super admin is always left');
        System.assert(!roles(b.Id).contains(BOSS));
    }

    @IsTest static void onlyTheAppsOwnRolesAndOnlyWithoutAdminPowers() {
        User b = boss(), s = staffer();
        for (String role : new List<String>{ 'WCF_Member_Service', 'WCF_Alert_Service', 'WCF_Board_Director', 'wcf_score_viewer', 'Made_Up', '' }) {
            Map<String, Object> r = ask(b, s.Id, role, true);
            System.assertEquals('bad_role', r.get('error'), role);
            System.assertEquals(400, r.get('_status'));
        }
        Test.startTest();
        // Someone adds a Salesforce admin power to a role in Setup: the app stops handing it out.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new PermissionSet(Id = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Handler_Uploads'].Id, PermissionsViewRoles = true, PermissionsViewSetup = true);
        }
        refused('role_has_power', ask(b, s.Id, 'WCF_Handler_Uploads', true));
        for (Object o : (List<Object>) call(b, 'GET', 'access', null).get('roles')) {
            Map<String, Object> r = (Map<String, Object>) o;
            if (r.get('name') == 'WCF_Handler_Uploads') System.assertEquals(false, r.get('ready'));
            if (r.get('name') == APP) System.assertEquals(true, r.get('ready'), 'the app role itself carries no admin power');
        }
    }

    @IsTest static void onlyOrdinaryStaffWhoHaveTheApp() {
        User b = boss(), s = staffer();
        User none = person('noapp', new List<String>(), true), robot = person('robot', new List<String>{ 'WCF_Member_Service' }, true);
        User off = person('off', new List<String>{ APP, 'WCF_Training_Staff' }, true);
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = off.Id, IsActive = false); }
        Test.startTest();
        refused('needs_app', ask(b, none.Id, 'WCF_Training_Staff', true));
        System.assertEquals(200, ask(b, none.Id, APP, true).get('_status'));
        refused('bad_person', ask(b, robot.Id, APP, true));
        refused('person_off', ask(b, off.Id, 'WCF_Handler_Uploads', true));
        refused('no_change', ask(b, s.Id, APP, true));
        refused('no_change', ask(b, s.Id, 'WCF_Training_Staff', false));
        // Someone switched off is on no list of staff, whatever roles they still hold.
        Set<Id> listed = new Set<Id>();
        for (Object o : (List<Object>) call(b, 'GET', 'access', null).get('people')) listed.add((Id) (String) ((Map<String, Object>) o).get('userId'));
        System.assert(listed.contains(s.Id));
        System.assert(!listed.contains(off.Id));
        // A page opened before that can still take a leftover role away.
        System.assertEquals(200, apply(b, ask(b, off.Id, 'WCF_Training_Staff', false).get('changeId')).get('_status'));
        System.assertEquals(new Set<String>{ APP }, roles(off.Id));
    }

    @IsTest static void safetyLeadAndDeputyAreOnePersonEachAndNeverTheSame() {
        User b = boss(), s = staffer(), lead = person('lead', new List<String>{ APP, 'WCF_Safety_Lead' }, true);
        refused('one_person', ask(b, s.Id, 'WCF_Safety_Lead', true));
        refused('role_conflict', ask(b, lead.Id, 'WCF_Safety_Deputy', true));
        System.assertEquals(200, apply(b, ask(b, s.Id, 'WCF_Safety_Deputy', true).get('changeId')).get('_status'));
        Test.startTest();
        // Two people asked for in the same minute: the second is refused when it comes to be made.
        System.assertEquals(200, apply(b, ask(b, lead.Id, 'WCF_Safety_Lead', false).get('changeId')).get('_status'));
        User t = person('third', new List<String>{ APP }, true);
        Object one = ask(b, lead.Id, 'WCF_Safety_Lead', true).get('changeId'), two = ask(b, t.Id, 'WCF_Safety_Lead', true).get('changeId');
        System.assertEquals(200, apply(b, one).get('_status'));
        refused('one_person', apply(b, two));
        Test.stopTest();
    }

    @IsTest static void badInputAndBorrowedChangesAreRefused() {
        User a = boss(), b = person('boss2', new List<String>{ APP, BOSS }, true), s = staffer();
        for (Object body : new List<Object>{ 'not json', '[]',
                new Map<String, Object>{ 'userId' => s.Id, 'role' => APP, 'give' => true },
                new Map<String, Object>{ 'userId' => s.Id, 'role' => APP, 'give' => 'true', 'reason' => WHY },
                new Map<String, Object>{ 'userId' => '003000000000000AAA', 'role' => APP, 'give' => true, 'reason' => WHY },
                new Map<String, Object>{ 'userId' => s.Id, 'role' => APP, 'give' => true, 'reason' => WHY, 'by' => s.Id } }) {
            System.assertEquals('bad_request', call(a, 'POST', 'request', body).get('error'), JSON.serialize(body));
        }
        for (String words : new List<String>{ '', '  short  ', 'x'.repeat(501) })
            System.assertEquals('bad_reason', call(a, 'POST', 'request', new Map<String, Object>{ 'userId' => s.Id, 'role' => 'WCF_Handler_Uploads', 'give' => true, 'reason' => words }).get('error'));
        System.assertEquals(404, call(a, 'GET', 'other', null).get('_status'));
        System.assertEquals(404, call(a, 'POST', 'access', new Map<String, Object>()).get('_status'));
        System.assertEquals('bad_request', apply(a, s.Id).get('error'));

        Test.startTest();
        Object mine = ask(a, s.Id, 'WCF_Handler_Uploads', true).get('changeId');
        refused('change_gone', apply(b, mine));   // someone else's change
        System.runAs(a) { update as system new WCF_Access_Change__c(Id = (Id) mine, Asked_On__c = System.now().addMinutes(-6)); }
        refused('change_gone', apply(a, mine));   // too old
        System.assertEquals(new Set<String>{ APP }, roles(s.Id));
    }

    @IsTest static void theListShowsStaffRolesAndTheLogAndNoServiceUsers() {
        User b = boss(), s = person('lister', new List<String>{ APP, 'WCF_Training_Staff' }, true);
        User robot = person('robot', new List<String>{ 'WCF_Member_Service' }, true);
        ask(b, s.Id, 'WCF_Handler_Uploads', true);
        Map<String, Object> d = call(b, 'GET', 'access', null);
        System.assertEquals(200, d.get('_status'));
        System.assertEquals(b.Id, (Id) (String) d.get('me'));
        System.assertEquals(WCF_AppAccess.ROLES.size(), ((List<Object>) d.get('roles')).size());
        Map<String, Object> row;
        for (Object o : (List<Object>) d.get('people')) {
            Map<String, Object> p = (Map<String, Object>) o;
            System.assertNotEquals(robot.Id, (Id) (String) p.get('userId'));
            System.assert(!p.containsKey('email') && !p.containsKey('username'));
            if ((Id) (String) p.get('userId') == s.Id) row = p;
        }
        List<String> names = new List<String>();
        for (Object o : (List<Object>) row.get('roles')) names.add((String) ((Map<String, Object>) o).get('name'));
        System.assertEquals(new List<String>{ APP, 'WCF_Training_Staff' }, names);
        System.assertEquals(false, row.get('sfAdmin'));
        Map<String, Object> c = (Map<String, Object>) ((List<Object>) d.get('changes'))[0];
        System.assertEquals('WCF_Handler_Uploads', c.get('role'));
        System.assertEquals('Started', c.get('status'));
        System.assertEquals(WHY, c.get('reason'));
    }

    // ── tracks ───────────────────────────────────────────────────────────────

    static final String TRACK = 'WCF_Resiliency_Track';
    /** A made-up person on the profile every manager on a track has, with these permission sets. */
    static User minimal(String tag, List<String> permSets) { return WCF_AppTestRoles.account(tag, WCF_AppTestRoles.minimumAccess(), permSets); }
    static Set<String> tracks(Id userId) {
        Set<String> out = new Set<String>();
        for (PermissionSetAssignment a : [SELECT PermissionSetGroup.DeveloperName FROM PermissionSetAssignment WHERE AssigneeId = :userId AND PermissionSetGroupId != null])
            out.add(a.PermissionSetGroup.DeveloperName);
        return out;
    }
    /** Roles held by themselves, not through a track. */
    static Set<String> single(Id userId) {
        Set<String> out = new Set<String>();
        for (PermissionSetAssignment a : [SELECT PermissionSet.Name FROM PermissionSetAssignment
                WHERE AssigneeId = :userId AND PermissionSetGroupId = null AND PermissionSet.IsOwnedByProfile = false]) out.add(a.PermissionSet.Name);
        return out;
    }
    static String onUser(Id userId) { return [SELECT WCF_Track__c FROM User WHERE Id = :userId].WCF_Track__c; }

    @IsTest static void aTrackIsGivenAndTakenAwayInOneStep() {
        User b = boss(), s = minimal('manager', new List<String>());
        Test.startTest();
        // No app sign-in first: the track brings it.
        Map<String, Object> done = apply(b, ask(b, s.Id, TRACK, true).get('changeId'));
        System.assertEquals(200, done.get('_status'), JSON.serialize(done));
        System.assertEquals(new Set<String>{ TRACK }, tracks(s.Id));
        System.assertEquals(new Set<String>(), single(s.Id));
        System.assertEquals('resiliency', onUser(s.Id));
        refused('no_change', ask(b, s.Id, TRACK, true));
        refused('one_track', ask(b, s.Id, 'WCF_Canine_Track', true));
        // What comes with a track goes with the track, not one by one.
        refused('via_track', ask(b, s.Id, 'WCF_Weekly_Checks_Staff', false));
        refused('via_track', ask(b, s.Id, APP, false));
        refused('no_change', ask(b, s.Id, 'WCF_Checkin_Staff', true));
        // One more role on top of the track.
        System.assertEquals(200, apply(b, ask(b, s.Id, 'WCF_Volunteer_Staff', true).get('changeId')).get('_status'));

        done = apply(b, ask(b, s.Id, TRACK, false).get('changeId'));
        System.assertEquals(200, done.get('_status'), JSON.serialize(done));
        System.assertEquals(new List<Object>{ APP, 'WCF_Volunteer_Staff' }, done.get('also'), 'app sign-in went with it, so the extra role did too');
        Test.stopTest();
        System.assertEquals(new Set<String>(), tracks(s.Id));
        System.assertEquals(new Set<String>(), single(s.Id));
        System.assertEquals(null, onUser(s.Id));
    }

    @IsTest static void givingATrackFoldsInTheRolesItIncludes() {
        User b = boss(), s = minimal('fold', new List<String>{ APP, 'WCF_Training_Staff', 'WCF_Volunteer_Staff' });
        System.assertEquals(200, apply(b, ask(b, s.Id, 'WCF_Canine_Track', true).get('changeId')).get('_status'));
        System.assertEquals(new Set<String>{ 'WCF_Volunteer_Staff' }, single(s.Id), 'only what the canine track does not have');
        Map<String, Object> row, d = call(b, 'GET', 'access', null);
        for (Object o : (List<Object>) d.get('people')) if ((Id) (String) ((Map<String, Object>) o).get('userId') == s.Id) row = (Map<String, Object>) o;
        System.assertEquals(new List<Object>{ 'WCF_Canine_Track' }, row.get('tracks'));
        System.assertEquals(true, row.get('trackSettled'));
        System.assertEquals(true, row.get('trackFits'));
        System.assertEquals(4, ((List<Object>) d.get('tracks')).size());
        for (Object o : (List<Object>) d.get('tracks')) {
            Map<String, Object> t = (Map<String, Object>) o;
            System.assertEquals(true, t.get('ready'), JSON.serialize(t));
            System.assert(((List<Object>) t.get('roles')).contains(APP));
        }
        // The value on the user is lost (someone cleared it in Setup): the page says so, and giving the track again mends it.
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = s.Id, WCF_Track__c = null); }
        System.assertEquals(200, apply(b, ask(b, s.Id, 'WCF_Canine_Track', true).get('changeId')).get('_status'));
        System.assertEquals('k9', onUser(s.Id));
        System.assertEquals(new Set<String>{ 'WCF_Canine_Track' }, tracks(s.Id));
    }

    @IsTest static void takingAppSignInTakesATrackToo() {
        User b = boss(), s = minimal('leaver', new List<String>());
        apply(b, ask(b, s.Id, TRACK, true).get('changeId'));
        // App sign-in given again by hand in Setup, next to the track.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = s.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = :APP].Id);
        }
        Map<String, Object> done = apply(b, ask(b, s.Id, APP, false).get('changeId'));
        System.assertEquals(200, done.get('_status'), JSON.serialize(done));
        System.assertEquals(new List<Object>{ TRACK }, done.get('also'));
        System.assertEquals(new Set<String>(), tracks(s.Id));
        System.assertEquals(null, onUser(s.Id));
    }

    @IsTest static void aTrackIsOnlyForAMinimumAccessProfileAndNeverForOneself() {
        User b = boss(), wide = person('wide', new List<String>{ APP }, false);
        refused('track_profile', ask(b, wide.Id, TRACK, true));
        refused('own_access', ask(b, b.Id, TRACK, true));
        System.assertEquals('bad_role', ask(b, wide.Id, 'wcf_resiliency_track', true).get('error'), 'the exact name');
        System.assertEquals('bad_role', ask(b, wide.Id, 'ScaleCenterUsers', true).get('error'), 'another group in this org');
        System.assertEquals(new Set<String>{ APP }, roles(wide.Id));
    }

    static final String DOGS = 'WCF_Service_Dog_Reviewer';

    /** Roles that open a whole program are for people on no track: a track keeps to its own pages. */
    @IsTest static void someoneWithAWholeProgramGetsNoTrackUntilItGoes() {
        User b = boss(), s = minimal('dogs', new List<String>{ APP });
        System.assertEquals(200, apply(b, ask(b, s.Id, DOGS, true).get('changeId')).get('_status'));
        System.assertEquals(new Set<String>{ APP, DOGS }, single(s.Id));
        refused('opens_more', ask(b, s.Id, TRACK, true));
        Test.startTest();
        // It goes with app sign-in, like every other role on the list.
        System.assertEquals(new List<Object>{ DOGS }, apply(b, ask(b, s.Id, APP, false).get('changeId')).get('also'));
        System.assertEquals(null, ask(b, s.Id, TRACK, true).get('error'));
        Test.stopTest();
    }

    @IsTest static void someoneOnATrackGetsNoWholeProgram() {
        User b = boss(), s = minimal('tracked', new List<String>());
        apply(b, ask(b, s.Id, TRACK, true).get('changeId'));
        Set<String> here = new Set<String>();
        for (PermissionSet p : [SELECT Name FROM PermissionSet WHERE Name IN :WCF_AppAccess.NO_TRACK AND NamespacePrefix = null]) here.add(p.Name);
        System.assert(here.contains(DOGS));
        for (String r : here) refused('on_track', ask(b, s.Id, r, true));
        Test.startTest();
        // Both put on in Setup: the track can still be finished here, and the role taken away.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = s.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = :DOGS].Id);
            update new User(Id = s.Id, WCF_Track__c = null);
        }
        System.assertEquals(200, apply(b, ask(b, s.Id, TRACK, true).get('changeId')).get('_status'));
        System.assertEquals('resiliency', onUser(s.Id));
        System.assertEquals(200, apply(b, ask(b, s.Id, DOGS, false).get('changeId')).get('_status'));
        Test.stopTest();
        System.assertEquals(new Set<String>(), single(s.Id));
    }

    @IsTest static void aTrackSomeoneWidenedInSetupIsNotGiven() {
        User b = boss(), s = minimal('widened', new List<String>());
        Id groupId = [SELECT Id FROM PermissionSetGroup WHERE DeveloperName = :TRACK].Id;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetGroupComponent(PermissionSetGroupId = groupId, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Score_Viewer'].Id);
        }
        Test.calculatePermissionSetGroup(groupId);
        refused('track_changed', ask(b, s.Id, TRACK, true));
        System.assertEquals(new Set<String>(), tracks(s.Id));
    }
}
