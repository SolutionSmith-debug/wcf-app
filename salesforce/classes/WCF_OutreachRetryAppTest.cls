/** The "Couldn't reach them" group in the web app: the lists, the counts, and stopping and starting the emails. */
@IsTest
private class WCF_OutreachRetryAppTest {
    @TestSetup
    static void data() { WCF_OutreachRetryTest.make(); }

    static Map<String, Object> call(User u, String api, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + api + '/v1/' + path;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) {
            if (api == 'wcfappreach') WCF_AppReach.doPost(); else if (body == null) WCF_AppApi.doGet(); else WCF_AppApi.doPost();
        }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void staffSeeTheGroupAndCanStopAndStartTheEmails() {
        User resp = WCF_AppTestRoles.runnerAsResponder();
        Id oid = WCF_OutreachRetryTest.one().Id;
        Map<String, Object> r = call(resp, 'wcfapp', 'outreach', null, new Map<String, Object>{ 'id' => oid, 'status' => 'Unable to Reach', 'note' => '' });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('emailing', ((Map<String, Object>) ((Map<String, Object>) r.get('item')).get('trying')).get('state'));
        WCF_OutreachRetryTest.missed(WCF_OutreachRetryTest.get('RetryOne', 'New Interest'));
        r = call(resp, 'wcfapp', 'work', new Map<String, String>{ 'filter' => 'unreached' }, null);
        System.assertEquals(2, ((List<Object>) r.get('items')).size());
        System.assertEquals('High-Risk Result', ((Map<String, Object>) ((List<Object>) r.get('items'))[0]).get('reason'));
        r = call(resp, 'wcfapp', 'summary', new Map<String, String>{ 'program' => 'resiliency', 'days' => '1' }, null);
        System.assertEquals(2, ((Map<String, Object>) r.get('unreached')).get('count'));

        r = call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'stop' });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('stopped', WCF_OutreachRetryTest.one().Retry_State__c);
        System.assertEquals('stopped', WCF_OutreachRetryTest.get('RetryOne', 'New Interest').Retry_State__c, 'the emails go to the person, so they stop for the person');
        System.assertEquals(0, WCF_OutreachRetryTest.morning(1));
        r = call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'start' });
        System.assertEquals('emailing', WCF_OutreachRetryTest.one().Retry_State__c);
        System.assertEquals(400, call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'send' }).get('_status'));
        System.assertEquals(409, call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => WCF_OutreachRetryTest.get('RetryTwo', 'Service Dog Application').Id, 'do' => 'stop' }).get('_status'));
    }
}
