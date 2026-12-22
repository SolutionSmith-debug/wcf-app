@IsTest
private class WCF_AppSiteEventsTest {

    /** An admin, with or without the website events permission set; Marketing User so campaigns can be made. */
    static User staff(Boolean withEvents) {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1];
        String u = 'zz.site.' + (withEvents ? 'events' : 'plain') + '.' + System.currentTimeMillis() + '@example.com';
        User x = new User(Alias = withEvents ? 'zzsev' : 'zzsep', Email = u, Username = u, LastName = 'ZZTEST Site', ProfileId = p.Id,
            UserPermissionsMarketingUser = true, TimeZoneSidKey = 'America/New_York', LocaleSidKey = 'en_US',
            EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert x;
            List<String> sets = new List<String>{ 'WCF_App_User' };
            if (withEvents) sets.add('WCF_Website_Events');
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (PermissionSet ps : [SELECT Id FROM PermissionSet WHERE Name IN :sets])
                a.add(new PermissionSetAssignment(AssigneeId = x.Id, PermissionSetId = ps.Id));
            insert a;
        }
        return x;
    }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfsite/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppSiteEvents.doGet(); else WCF_AppSiteEvents.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }

    static Map<String, Object> newCampaign(String name, String day, Boolean active) {
        return new Map<String, Object>{ 'name' => name, 'startDate' => day, 'description' => day + ', 1PM - 4PM, Sample Hall', 'active' => active };
    }

    @IsTest
    static void staffWithoutThePermissionSetCanDoNothing() {
        System.runAs(staff(false)) {
            Test.startTest();
            System.assertEquals(false, call('GET', 'access', null, null, 200).get('canManage'));
            Map<String, Object> o = call('GET', 'overview', null, null, 200);
            System.assertEquals(false, o.get('canManage'));
            System.assertEquals(false, o.get('available'));
            System.assertEquals(0, ((List<Object>) o.get('campaigns')).size());
            call('POST', 'campaign', null, newCampaign('ZZTEST Pantry - 3/24/27', String.valueOf(Date.today().addDays(30)), true), 403);
            call('GET', 'campaign', new Map<String, String>{ 'id' => '701000000000000AAA' }, null, 403);
            Test.stopTest();
        }
    }

    @IsTest
    static void makeOpenAndCloseASignupCampaign() {
        if (WCF_AppSiteEvents.recordTypeId() == null) return; // the org has no Volunteers Campaign record type: covered below
        System.runAs(staff(true)) {
            Test.startTest();
            System.assertEquals(true, call('GET', 'access', null, null, 200).get('canManage'));
            String day = String.valueOf(Date.today().addDays(30));
            Map<String, Object> made = call('POST', 'campaign', null, newCampaign('ZZTEST   Pantry\n- 3/24/27', day, true), 200);
            System.assertEquals('ZZTEST Pantry - 3/24/27', made.get('name'));
            System.assertEquals(day, made.get('startDate'));
            System.assertEquals(true, made.get('active'));
            Id cid = (Id) made.get('id');
            Campaign c = [SELECT RecordType.DeveloperName, EndDate, Type, Status FROM Campaign WHERE Id = :cid];
            System.assertEquals('Volunteers_Campaign', c.RecordType.DeveloperName);
            System.assertEquals(Date.valueOf(day), c.EndDate);

            Map<String, Object> o = call('GET', 'overview', null, null, 200);
            System.assertEquals(true, o.get('available'));
            Boolean listed = false;
            for (Object r : (List<Object>) o.get('campaigns')) if (((Map<String, Object>) r).get('id') == cid) listed = true;
            System.assertEquals(true, listed);

            System.assertEquals(false, call('POST', 'campaign/active', null, new Map<String, Object>{ 'id' => cid, 'active' => false }, 200).get('active'));
            System.assertEquals(false, [SELECT IsActive FROM Campaign WHERE Id = :cid].IsActive);
            System.assertEquals(false, call('GET', 'campaign', new Map<String, String>{ 'id' => cid }, null, 200).get('active'));
            System.assertEquals(true, call('POST', 'campaign/active', null, new Map<String, Object>{ 'id' => cid, 'active' => true }, 200).get('active'));
            Test.stopTest();
        }
    }

    @IsTest
    static void refusesWhatItShouldNot() {
        System.runAs(staff(true)) {
            Test.startTest();
            String day = String.valueOf(Date.today().addDays(10));
            if (WCF_AppSiteEvents.recordTypeId() == null) {
                call('POST', 'campaign', null, newCampaign('ZZTEST', day, true), 400);
                System.assertEquals(false, call('GET', 'overview', null, null, 200).get('available'));
                return;
            }
            call('POST', 'campaign', null, newCampaign('', day, true), 400);
            call('POST', 'campaign', null, newCampaign('x'.repeat(81), day, true), 400);
            call('POST', 'campaign', null, newCampaign('ZZTEST Pantry', '2027-02-30', true), 400);
            call('POST', 'campaign', null, newCampaign('ZZTEST Pantry', String.valueOf(Date.today().addYears(5)), true), 400);
            Map<String, Object> noActive = newCampaign('ZZTEST Pantry', day, true);
            noActive.put('active', 'yes');
            call('POST', 'campaign', null, noActive, 400);
            call('POST', 'campaign', null, 'not json', 400);
            call('POST', 'campaign/active', null, new Map<String, Object>{ 'id' => 'nope', 'active' => true }, 400);
            // A Contact Id is not a campaign.
            Contact p = new Contact(LastName = 'ZZTEST Site');
            insert p;
            call('GET', 'campaign', new Map<String, String>{ 'id' => p.Id }, null, 400);
            call('POST', 'campaign/active', null, new Map<String, Object>{ 'id' => p.Id, 'active' => true }, 400);
            // A campaign that isn't a volunteer sign-up campaign is not one of these.
            Campaign other = new Campaign(Name = 'ZZTEST Gala', IsActive = true);
            for (Schema.RecordTypeInfo i : Schema.SObjectType.Campaign.getRecordTypeInfos())
                if (i.isAvailable() && !i.isMaster() && i.getDeveloperName() != WCF_AppSiteEvents.RECORD_TYPE) { other.RecordTypeId = i.getRecordTypeId(); break; }
            if (other.RecordTypeId != null) {
                insert other;
                call('GET', 'campaign', new Map<String, String>{ 'id' => other.Id }, null, 404);
                call('POST', 'campaign/active', null, new Map<String, Object>{ 'id' => other.Id, 'active' => false }, 404);
                System.assertEquals(true, [SELECT IsActive FROM Campaign WHERE Id = :other.Id].IsActive);
            }
            call('GET', 'nothing', null, null, 404);
            call('POST', 'nothing', null, new Map<String, Object>(), 404);
            Test.stopTest();
        }
    }
}
