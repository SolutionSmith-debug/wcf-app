@IsTest
private class WCF_AppGovernanceTest {
    static final String SET_NAME = 'ZZTEST_Gov_Review';

    /** A permission set held by one new user who has never signed in (setup records made apart from the rest, as Salesforce requires). */
    static User holder() {
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSet ps = new PermissionSet(Name = SET_NAME, Label = 'ZZTEST Gov Review');
            insert ps;
            String uniq = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            u = new User(ProfileId = UserInfo.getProfileId(), FirstName = 'Zz', LastName = 'ZZTEST Governance', Alias = 'zzgov',
                Email = 'zztest.gov@example.org', Username = 'zztest.gov' + uniq + '@example.org',
                EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York');
            insert u;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id);
        }
        return u;
    }

    /** An office login: its profile can look at Setup, as most Salesforce profiles can, but isn't an admin. Null when the org has none. */
    static User notAdmin() {
        List<Profile> ps = [SELECT Id FROM Profile WHERE PermissionsViewSetup = true AND PermissionsModifyAllData = false AND UserLicense.Name = 'Salesforce' LIMIT 1];
        if (ps.isEmpty()) return null;
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            String uniq = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            u = new User(ProfileId = ps[0].Id, FirstName = 'Zz', LastName = 'ZZTEST NotAdmin', Alias = 'zznadm',
                Email = 'zztest.notadmin@example.org', Username = 'zztest.notadmin' + uniq + '@example.org',
                EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York');
            insert u;
            List<PermissionSet> app = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User' LIMIT 1];
            if (!app.isEmpty()) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = app[0].Id);
        }
        return u;
    }

    static Map<String, Object> call(String method, String path, Object body, User asUser) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/governance/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(asUser == null ? new User(Id = UserInfo.getUserId()) : asUser) {
            if (method == 'GET') WCF_AppGovernance.doGet(); else WCF_AppGovernance.doPost();
        }
        Object parsed = JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        Map<String, Object> out = parsed instanceof Map<String, Object> ? (Map<String, Object>) parsed : new Map<String, Object>();
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    static Map<String, Object> grant(Map<String, Object> access, String name) {
        for (Object o : (List<Object>) access.get('grants')) {
            Map<String, Object> g = (Map<String, Object>) o;
            if (g.get('name') == name) return g;
        }
        return null;
    }

    @IsTest static void showsSalesforceLimitsAsNumbersOnly() {
        Map<String, Object> r = call('GET', 'limits', null, null);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(true, r.get('available'));
        Set<String> keys = new Set<String>();
        for (Object o : (List<Object>) r.get('rows')) {
            Map<String, Object> row = (Map<String, Object>) o;
            keys.add((String) row.get('key'));
            System.assertEquals(new Set<String>{ 'key', 'used', 'max' }, row.keySet());
            System.assert(WCF_AppGovernance.LIMIT_KEYS.contains((String) row.get('key')));
        }
        System.assert(keys.contains('DailyApiRequests'), 'API calls are always listed');
        System.assert(keys.contains('DataStorageMB'), 'data storage is always listed');
    }

    @IsTest static void listsWhoHoldsEachPermissionSetWithFlags() {
        User u = holder();
        Map<String, Object> r = call('GET', 'access', null, null);
        System.assertEquals(200, r.get('_status'));
        System.assert(((String) r.get('quarter')).contains('-Q'));
        System.assertEquals(WCF_AppGovernance.STALE_DAYS, r.get('staleDays'));
        System.assertEquals(null, r.get('done'));
        Map<String, Object> g = grant(r, SET_NAME);
        System.assertNotEquals(null, g, 'the new permission set is listed');
        System.assertEquals('set', g.get('kind'));
        System.assertEquals(false, g.get('wcf'));
        System.assertEquals(new List<Object>(), g.get('sensitive'));
        List<Object> holders = (List<Object>) g.get('holders');
        System.assertEquals(1, holders.size());
        Map<String, Object> h = (Map<String, Object>) holders[0];
        System.assertEquals(u.Id, (Id) h.get('userId'));
        System.assertEquals(new List<Object>{ 'never' }, h.get('flags'));
        // The runner's profile gives admin powers, so it is listed as a sensitive profile.
        Boolean adminProfile = false;
        for (Object o : (List<Object>) r.get('grants')) {
            Map<String, Object> x = (Map<String, Object>) o;
            if (x.get('kind') == 'profile') {
                System.assert(!((List<Object>) x.get('sensitive')).isEmpty(), 'profiles are listed only for admin or WCF powers');
                adminProfile = true;
            }
        }
        System.assert(adminProfile);
        // Sensitive rows come first.
        Boolean seenPlain = false;
        for (Object o : (List<Object>) r.get('grants')) {
            Boolean sens = !((List<Object>) ((Map<String, Object>) o).get('sensitive')).isEmpty();
            if (!sens) seenPlain = true;
            System.assert(!(sens && seenPlain), 'sensitive rows are listed first');
        }
    }

    @IsTest static void aSwitchedOffLoginIsOnNoList() {
        User u = holder();
        System.assertNotEquals(null, grant(call('GET', 'access', null, null), SET_NAME));
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = u.Id, IsActive = false); }
        Test.startTest();
        System.assertEquals(1, [SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :u.Id AND PermissionSet.Name = :SET_NAME], 'Salesforce still has the leftover role');
        Map<String, Object> r = call('GET', 'access', null, null);
        System.assertEquals(null, grant(r, SET_NAME));
        for (Object o : (List<Object>) r.get('grants')) for (Object h : (List<Object>) ((Map<String, Object>) o).get('holders'))
            System.assertEquals(true, ((Map<String, Object>) h).get('active'));
        System.assertEquals(200, call('POST', 'access', new Map<String, Object>(), null).get('_status'));
        System.assert(![SELECT Snapshot__c FROM WCF_Access_Review__c].Snapshot__c.contains('ZZTEST Governance'));
        Test.stopTest();
    }

    @IsTest static void recordsAReviewWithASnapshot() {
        holder();
        Map<String, Object> r = call('POST', 'access', new Map<String, Object>{ 'note' => 'Took ZZTEST off the score viewer.' }, null);
        System.assertEquals(200, r.get('_status'));
        WCF_Access_Review__c rec = [SELECT Reviewed_By__c, Quarter__c, People__c, Flagged__c, Snapshot__c, Note__c FROM WCF_Access_Review__c];
        System.assertEquals(UserInfo.getUserId(), rec.Reviewed_By__c);
        System.assertEquals(r.get('quarter'), rec.Quarter__c);
        System.assert(rec.People__c >= 1);
        System.assert(rec.Flagged__c >= 1, 'the never-signed-in holder is flagged');
        System.assert(rec.Snapshot__c.contains('ZZTEST Gov Review (' + SET_NAME + '): Zz ZZTEST Governance (never)'), rec.Snapshot__c);
        System.assertEquals('Took ZZTEST off the score viewer.', rec.Note__c);
        Map<String, Object> done = (Map<String, Object>) r.get('done');
        System.assertNotEquals(null, done);
        System.assertEquals(UserInfo.getName(), done.get('by'));
        System.assertEquals(1, ((List<Object>) r.get('history')).size());
        // No note is fine too; a second review simply adds.
        System.assertEquals(200, call('POST', 'access', new Map<String, Object>(), null).get('_status'));
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Access_Review__c]);
    }

    @IsTest static void onePressIsOneReview() {
        Map<String, Object> press = new Map<String, Object>{ 'note' => 'ZZTEST once', 'key' => 'press-0000000000000001' };
        System.assertEquals(200, call('POST', 'access', press, null).get('_status'));
        // Its answer was lost, so it is sent again: the review made the first time, and no second one.
        Map<String, Object> again = call('POST', 'access', press, null);
        System.assertEquals(200, again.get('_status'));
        System.assertEquals('ZZTEST once', ((Map<String, Object>) again.get('done')).get('note'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Access_Review__c]);
        // Another press is another review.
        press.put('key', 'press-0000000000000002');
        System.assertEquals(200, call('POST', 'access', press, null).get('_status'));
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Access_Review__c]);
    }

    @IsTest static void refusesBadInput() {
        String longNote = 'x'.repeat(WCF_AppGovernance.NOTE_MAX + 1);
        System.assertEquals(400, call('POST', 'access', new Map<String, Object>{ 'note' => longNote }, null).get('_status'));
        System.assertEquals(400, call('POST', 'access', new Map<String, Object>{ 'note' => 5 }, null).get('_status'));
        System.assertEquals(400, call('POST', 'access', new Map<String, Object>{ 'userId' => UserInfo.getUserId() }, null).get('_status'));
        System.assertEquals(400, call('POST', 'access', 'not json', null).get('_status'));
        System.assertEquals(404, call('POST', 'limits', new Map<String, Object>(), null).get('_status'));
        System.assertEquals(404, call('GET', 'nothing', null, null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Access_Review__c]);
    }

    @IsTest static void onlyAdminsGetAnything() {
        User u = notAdmin();
        if (u == null) return;   // every Salesforce-license profile in this org can view setup
        System.assertEquals(403, call('GET', 'limits', null, u).get('_status'));
        System.assertEquals(403, call('GET', 'access', null, u).get('_status'));
        System.assertEquals(403, call('POST', 'access', new Map<String, Object>(), u).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Access_Review__c]);
    }

    @IsTest static void quartersAreEasternCalendarQuarters() {
        // 03:00 UTC on Jan 1 is still Dec 31 in Eastern time.
        System.assertEquals('2026-Q4', WCF_AppGovernance.quarterOf(DateTime.newInstanceGmt(2027, 1, 1, 3, 0, 0)));
        System.assertEquals('2027-Q1', WCF_AppGovernance.quarterOf(DateTime.newInstanceGmt(2027, 1, 1, 6, 0, 0)));
        System.assertEquals('2027-Q2', WCF_AppGovernance.quarterOf(DateTime.newInstanceGmt(2027, 6, 30, 12, 0, 0)));
        System.assertEquals('2026-12-31', WCF_AppGovernance.quarterEnd('2026-Q4'));
        System.assertEquals('2027-03-31', WCF_AppGovernance.quarterEnd('2027-Q1'));
        System.assertEquals('2027-06-30', WCF_AppGovernance.quarterEnd('2027-Q2'));
        DateTime now = System.now();
        System.assertEquals(new List<String>{ 'never' }, WCF_AppGovernance.flags(new User(IsActive = true), now));
        System.assertEquals(new List<String>{ 'inactive' }, WCF_AppGovernance.flags(new User(IsActive = false), now));
        // LastLoginDate can't be set directly, so read users the way Salesforce would hand them over.
        User lapsed = (User) JSON.deserialize('{"IsActive":true,"LastLoginDate":"' + now.addDays(-91).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'') + '"}', User.class);
        User fresh = (User) JSON.deserialize('{"IsActive":true,"LastLoginDate":"' + now.addDays(-10).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'') + '"}', User.class);
        System.assertEquals(new List<String>{ 'stale' }, WCF_AppGovernance.flags(lapsed, now));
        System.assertEquals(new List<String>(), WCF_AppGovernance.flags(fresh, now));
        System.assertEquals('governance-x', 'governance-' + WCF_AppGovernance.route('/services/apexrest/wcfapp/v1/governance/X/?a=1'));
    }
}
