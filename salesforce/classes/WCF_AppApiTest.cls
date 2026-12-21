@IsTest
private class WCF_AppApiTest {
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
        if (method == 'GET') WCF_AppApi.doGet(); else WCF_AppApi.doPost();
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

    @IsTest static void personPage() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'AppApiTest' LIMIT 1];
        Map<String, Object> r = call('GET', 'person', new Map<String, String>{ 'id' => c.Id }, null);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(4, ((List<Object>) r.get('outreach')).size());
        System.assertEquals(400, call('GET', 'person', new Map<String, String>{ 'id' => 'bad' }, null).get('_status'));
        Id outId = [SELECT Id FROM WCF_Outreach__c LIMIT 1].Id;
        System.assertEquals(400, call('GET', 'person', new Map<String, String>{ 'id' => outId }, null).get('_status'), 'wrong object type');
    }

    @IsTest static void recordOutreach() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'High-Risk Result' LIMIT 1];
        Map<String, Object> r = call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'Spoke by phone' }));
        System.assertEquals(200, r.get('_status'));
        WCF_Outreach__c after = [SELECT Status__c, Log__c, Last_Update_By__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assertEquals('Contacted', after.Status__c);
        System.assert(after.Log__c.contains('Spoke by phone'));
        System.assertEquals(UserInfo.getName().left(80), after.Last_Update_By__c);
    }

    @IsTest static void rejectsBadWrites() {
        WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c LIMIT 1];
        System.assertEquals(400, call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Pending Outreach' })).get('_status'));
        System.assertEquals(400, call('POST', 'outreach', null, JSON.serialize(new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'x'.repeat(1001) })).get('_status'));
        System.assertEquals(400, call('POST', 'outreach', null, '{not json').get('_status'));
        System.assertEquals(404, call('POST', 'elsewhere', null, '{}').get('_status'));
    }

    @IsTest static void helpers() {
        System.assertEquals('home', WCF_AppApi.route('/services/apexrest/wcfapp/v1/home/?x=1'));
        System.assertEquals(null, WCF_AppApi.toId('003\'; DROP', Contact.SObjectType));
        System.assertEquals('k9', WCF_AppApi.track('Service Dog Application'));
        System.assertEquals(3, WCF_AppApi.priority('Volunteer Application'));
    }
}
