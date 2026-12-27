@IsTest
private class WCF_AppApiTest {
    static User resp;
    /** Calls run as the test runner with a response duty added (WCF_Safety_Responder), so high-risk follow-ups show (WCF_AppSafety). */
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }

    @TestSetup
    static void data() {
        Contact c = new Contact(FirstName = 'Zz', LastName = 'AppApiTest', Email = 'zz.appapi@example.com');
        insert c;
        DateTime old = System.now().addDays(-5);
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = old, Log__c = 'opened'),
            new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = old),
            new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'New Interest', Status__c = 'Follow-up Complete', Opened_On__c = old)
        };
    }

    static Map<String, Object> call(String method, String path, Map<String, String> params, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(responder()) { if (method == 'GET') WCF_AppApi.doGet(); else WCF_AppApi.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void homeCountsAndOrder() {
        Map<String, Object> r = call('GET', 'home', null, null);
        System.assertEquals(200, r.get('_status'));
        Map<String, Integer> counts = new Map<String, Integer>();
        for (Object t : (List<Object>) r.get('tiles')) {
            Map<String, Object> m = (Map<String, Object>) t;
            counts.put((String) m.get('key'), (Integer) m.get('count'));
        }
        System.assertEquals(1, counts.get('risk'));
        System.assertEquals(1, counts.get('interest'));
        System.assertEquals(1, counts.get('community'));
        System.assertEquals(2, counts.get('overdue'), 'risk >1 day and inquiry >2 days');
        List<Object> work = (List<Object>) r.get('work');
        System.assertEquals(3, work.size(), 'closed outreach is not open work');
        System.assertEquals('High-Risk Result', ((Map<String, Object>) work[0]).get('reason'));
    }

    @IsTest static void workFilters() {
        System.assertEquals(1, ((List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => 'community' }, null).get('items')).size());
        System.assertEquals(0, ((List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => 'k9' }, null).get('items')).size());
        System.assertEquals(400, call('GET', 'work', new Map<String, String>{ 'filter' => 'nope' }, null).get('_status'));
        System.assertEquals(404, call('GET', 'nothing', null, null).get('_status'));
    }

    @IsTest static void olderInquiriesNeverPushAHighRiskResultOff() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'AppApiTest'];
        // Newer than every inquiry: taking the oldest first left it out.
        insert new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        List<WCF_Outreach__c> many = new List<WCF_Outreach__c>();
        for (Integer i = 0; i < 5; i++) many.add(new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = System.now().addDays(-30)));
        insert many;
        Map<String, Object> whole = call('GET', 'work', null, null);
        System.assertEquals(9, ((List<Object>) whole.get('items')).size());
        System.assertEquals(0, whole.get('more'));

        WCF_AppApi.readRows = 3;
        Map<String, Object> r = call('GET', 'work', null, null);
        Integer risk = 0;
        for (Object o : (List<Object>) r.get('items')) if (((Map<String, Object>) o).get('reason') == 'High-Risk Result') risk++;
        System.assertEquals(2, risk, 'both high-risk results, the new one included');
        System.assertEquals(1, r.get('more'), 'and the page is told there are others');
    }

    @IsTest static void personPage() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'AppApiTest' LIMIT 1];
        Map<String, Object> r = call('GET', 'person', new Map<String, String>{ 'id' => c.Id }, null);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(4, ((List<Object>) r.get('outreach')).size());
        System.assertEquals(400, call('GET', 'person', new Map<String, String>{ 'id' => 'bad' }, null).get('_status'));
        Id outId = [SELECT Id FROM WCF_Outreach__c LIMIT 1].Id;
        System.assertEquals(400, call('GET', 'person', new Map<String, String>{ 'id' => outId }, null).get('_status'), 'wrong object type');
    }

    @IsTest static void theirPhotoOnThePersonPage() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'AppApiTest' LIMIT 1];
        Map<String, String> q = new Map<String, String>{ 'id' => c.Id };
        System.assertEquals(false, ((Map<String, Object>) call('GET', 'person', q, null).get('person')).get('photo'));
        System.assertEquals(404, call('GET', 'photo', q, null).get('_status'), 'none yet');
        System.assertEquals(400, call('GET', 'photo', new Map<String, String>{ 'id' => 'bad' }, null).get('_status'));
        Blob jpeg = EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==');
        ContentVersion v = new ContentVersion(Title = WCF_MemberPhoto.TITLE, PathOnClient = 'photo.jpg', VersionData = jpeg);
        insert v;
        insert new ContentDocumentLink(LinkedEntityId = c.Id, ShareType = 'V', ContentDocumentId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId);
        System.assertEquals(true, ((Map<String, Object>) call('GET', 'person', q, null).get('person')).get('photo'));
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/photo';
        req.params.putAll(q);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(responder()) { WCF_AppApi.doGet(); }
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals(EncodingUtil.base64Encode(jpeg), EncodingUtil.base64Encode(RestContext.response.responseBody));
        System.assertEquals(String.valueOf(c.Id), RestContext.response.headers.get('X-WCF-Contact'));
        User plain = WCF_AppTestRoles.account('noapp', WCF_AppTestRoles.minimumAccess(), new List<String>());
        RestContext.response = new RestResponse();
        System.runAs(plain) { WCF_AppApi.doGet(); }
        System.assert(RestContext.response.statusCode == 403 || RestContext.response.statusCode == 404, 'someone who may not see the person gets no picture');
    }

    @IsTest static void recordOutreach() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        Map<String, Object> r = call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'Spoke by phone' }));
        System.assertEquals(200, r.get('_status'));
        WCF_Outreach__c after = [SELECT Status__c, Log__c, Last_Update_By__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assertEquals('Contacted', after.Status__c);
        System.assert(after.Log__c.contains('Spoke by phone'));
        System.assertEquals(UserInfo.getName().left(80), after.Last_Update_By__c, 'written as the signed-in staff user');
    }

    @IsTest static void theSamePressSentAgainIsRecordedOnce() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        String b = JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'ZZ once', 'key' => '00000000-0000-4000-8000-000000000001' });
        for (Integer i = 0; i < 2; i++) System.assertEquals(200, call('POST', 'outreach', null, b).get('_status'));
        System.assertEquals(1, [SELECT Log__c FROM WCF_Outreach__c WHERE Id = :o.Id].Log__c.countMatches('ZZ once'));
    }

    @IsTest static void couldntReachIsRefusedOnceAColleagueReachedThem() {
        // A page that was open while a colleague saved still offers the form.
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'New Interest' AND Status__c = 'Pending Outreach' LIMIT 1];
        String reached = body(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'ZZ reached', 'key' => '00000000-0000-4000-8000-00000000000a' });
        System.assertEquals(200, call('POST', 'outreach', null, reached).get('_status'));
        Map<String, Object> late = call('POST', 'outreach', null, body(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Unable to Reach', 'note' => 'ZZ late', 'key' => '00000000-0000-4000-8000-00000000000b' }));
        System.assertEquals(new List<Object>{ 409, 'closed' }, new List<Object>{ late.get('_status'), late.get('error') }, 'someone already reached them');
        WCF_Outreach__c after = [SELECT Status__c, Log__c, Retry_State__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assertEquals('Contacted', after.Status__c, 'it stays as the colleague left it');
        System.assertEquals(null, after.Retry_State__c, 'so no emails start');
        System.assert(!after.Log__c.contains('ZZ late'), after.Log__c);
        System.assertEquals(200, call('POST', 'outreach', null, reached).get('_status'), 'the press that closed it, sent again, is still answered');
        // A second note that they were reached is kept, and starts nothing.
        System.assertEquals(200, call('POST', 'outreach', null, body(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'ZZ also spoke' })).get('_status'));
        after = [SELECT Status__c, Log__c, Retry_State__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assert(after.Log__c.contains('ZZ reached') && after.Log__c.contains('ZZ also spoke'), after.Log__c);
        System.assertEquals(null, after.Retry_State__c);
        // Someone staff couldn't reach is still open work, so the next try is taken, and so is reaching them.
        WCF_Outreach__c risk = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        for (String s : new List<String>{ 'Unable to Reach', 'Unable to Reach', 'Contacted', 'Unable to Reach', 'Follow-up Complete' })
            System.assertEquals(200, call('POST', 'outreach', null, body(new Map<String, Object>{ 'id' => risk.Id, 'status' => s })).get('_status'), s);
        System.assertEquals(409, call('POST', 'outreach', null, body(new Map<String, Object>{ 'id' => risk.Id, 'status' => 'Unable to Reach' })).get('_status'), 'finished');
    }

    @IsTest static void aNoteTypedOnTwoLinesIsOneLineOfHistory() {
        WCF_Outreach__c o = [SELECT Id, Contact__c FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        System.assertEquals(200, call('POST', 'outreach', null, body(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'ZZ first line\nZZ second line' })).get('_status'));
        List<Object> log;
        for (Object x : (List<Object>) call('GET', 'person', new Map<String, String>{ 'id' => o.Contact__c }, null).get('outreach')) {
            Map<String, Object> m = (Map<String, Object>) x;
            if (m.get('id') == o.Id) log = (List<Object>) m.get('log');
        }
        System.assert(((String) log[0]).endsWith('Contacted: ZZ first line ZZ second line'), 'newest first, the whole note: ' + log[0]);
        System.assertEquals(2, log.size(), 'this line and the one it had');
    }

    @IsTest static void rejectsBadWrites() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c LIMIT 1];
        System.assertEquals(400, call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Pending Outreach' })).get('_status'));
        System.assertEquals(400, call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'x'.repeat(1001) })).get('_status'));
        System.assertEquals(400, call('POST', 'outreach', null, '{not json').get('_status'));
        System.assertEquals(404, call('POST', 'elsewhere', null, '{}').get('_status'));
    }


    /** The running user must hold WCF_App_User to be assignable (setup DML runs in its own context). */
    static void ensureAppUser() {
        Id me = UserInfo.getUserId();
        if ([SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :me AND PermissionSet.Name = 'WCF_App_User'] > 0) return;
        PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User' LIMIT 1];
        System.runAs(new User(Id = me)) { insert new PermissionSetAssignment(AssigneeId = me, PermissionSetId = ps.Id); }
    }

    static String body(Map<String, Object> m) { return JSON.serialize(m); }

    @IsTest static void claimAssignAndViews() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        Id me = responder().Id;   // the signed-in staff user in call()

        Map<String, Object> staff = call('GET', 'staff', null, null);
        Boolean found = false;
        for (Object x : (List<Object>) staff.get('staff')) if (((Map<String, Object>) x).get('id') == me) found = true;
        System.assert(found, 'app users are listed');

        Map<String, Object> r = call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id, 'userId' => me }));
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(true, ((Map<String, Object>) r.get('item')).get('mine'));
        WCF_Outreach__c after = [SELECT Assigned_To__c, Log__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assertEquals(me, after.Assigned_To__c);
        System.assert(after.Log__c.endsWith('| Claimed'), after.Log__c);
        System.assertEquals(1, ((List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => 'mine' }, null).get('items')).size());
        System.assertEquals(2, ((List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => 'unassigned' }, null).get('items')).size());
        Integer mineTile;
        for (Object t : (List<Object>) call('GET', 'home', null, null).get('tiles')) {
            Map<String, Object> m = (Map<String, Object>) t;
            if (m.get('key') == 'mine') mineTile = (Integer) m.get('count');
        }
        System.assertEquals(1, mineTile);

        // Same value again: no new log line.
        call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id, 'userId' => me }));
        System.assertEquals(after.Log__c, [SELECT Log__c FROM WCF_Outreach__c WHERE Id = :o.Id].Log__c);

        // Unassign.
        System.assertEquals(200, call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id, 'userId' => null })).get('_status'));
        System.assertEquals(null, [SELECT Assigned_To__c FROM WCF_Outreach__c WHERE Id = :o.Id].Assigned_To__c);
    }

    @IsTest static void assignRejects() {
        ensureAppUser();
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c LIMIT 1];
        // A real user who is not a WCF app user (the automated process user exists in every org).
        List<User> other = [SELECT Id FROM User WHERE IsActive = true AND Id NOT IN (SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = 'WCF_App_User') LIMIT 1];
        if (!other.isEmpty()) {
            System.assertEquals('bad_user', call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id, 'userId' => other[0].Id })).get('error'));
        }
        System.assertEquals(400, call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id })).get('_status'), 'userId must be present');
        System.assertEquals(400, call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => o.Id, 'userId' => 'nope' })).get('_status'));
        Id cid = [SELECT Id FROM Contact LIMIT 1].Id;
        System.assertEquals(400, call('POST', 'assign', null, body(new Map<String, Object>{ 'id' => cid, 'userId' => null })).get('_status'), 'wrong object');
    }

    @IsTest static void followUpDates() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        Date today = WCF_AppApi.todayEt();
        String tomorrow = String.valueOf(today.addDays(1));
        Map<String, Object> r = call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => tomorrow }));
        System.assertEquals(200, r.get('_status'));
        Map<String, Object> item = (Map<String, Object>) r.get('item');
        System.assertEquals(tomorrow, item.get('followUpOn'));
        System.assertEquals(false, item.get('overdue'), 'a future follow-up date replaces the age rule');
        System.assert([SELECT Log__c FROM WCF_Outreach__c WHERE Id = :o.Id].Log__c.contains('Follow-up set for'));

        System.assertEquals('bad_date', call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => String.valueOf(today.addDays(-1)) })).get('error'));
        System.assertEquals('bad_date', call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => '2027-02-30' })).get('error'));
        System.assertEquals('bad_date', call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => String.valueOf(today.addDays(400)) })).get('error'));
        System.assertEquals('bad_date', call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => 'tomorrow' })).get('error'));

        // A date in the past (set directly) makes open work overdue, even after first contact.
        update new WCF_Outreach__c(Id = o.Id, Follow_Up_On__c = today.addDays(-2), Status__c = 'Contacted');
        Boolean seen = false;
        for (Object x : (List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => 'overdue' }, null).get('items'))
            if (((Map<String, Object>) x).get('id') == o.Id) seen = true;
        System.assert(seen, 'past follow-up date is overdue');

        System.assertEquals(200, call('POST', 'followup', null, body(new Map<String, Object>{ 'id' => o.Id, 'date' => null })).get('_status'));
        System.assertEquals(null, [SELECT Follow_Up_On__c FROM WCF_Outreach__c WHERE Id = :o.Id].Follow_Up_On__c);
    }

    @IsTest static void meSaysWhetherAgentsMayConnect() {
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        User agent = WCF_AppTestRoles.staff('agent', new List<String>{ WCF_AppTestRoles.APP, 'WCF_App_Agent' });
        System.assertEquals(false, getAs(plain, 'me').get('agents'));
        Map<String, Object> yes = getAs(agent, 'me');
        System.assertEquals(200, yes.get('_status'));
        System.assertEquals(true, yes.get('agents'));
        System.assertEquals(new Set<String>{ 'agents', 'track', 'roles', 'flags', '_status' }, yes.keySet(), 'only the answers, nothing about the person');
    }

    static Map<String, Object> getAs(User u, String path) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = 'GET';
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { WCF_AppApi.doGet(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void helpers() {
        System.assertEquals('home', WCF_AppApi.route('/services/apexrest/wcfapp/v1/home/?x=1'));
        System.assertEquals(null, WCF_AppApi.toId('003\'; DROP', Contact.SObjectType));
        System.assertEquals('k9', WCF_AppApi.track('Service Dog Application'));
        System.assertEquals(3, WCF_AppApi.priority('Volunteer Application'));
        System.assertEquals('resiliency', WCF_AppApi.track(WCF_AppApi.REASON_CALL));
        System.assertEquals(2, WCF_AppApi.priority(WCF_AppApi.REASON_CALL));
    }
}
