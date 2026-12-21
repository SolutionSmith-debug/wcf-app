@IsTest
private class WCF_AppHandlerTest {
    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Handler A');
        insert a;
        Dog__c d = new Dog__c(Name = 'ZZTEST Ranger');
        insert d;
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = Date.today(),
                Amount__c = 20.50, Stored_In__c = 'Salesforce Files', File_Type__c = 'image/jpeg', File_Name__c = 'r.jpg'),
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Training video', Taken_On__c = Date.today(),
                Stored_In__c = 'App storage', Storage_Key__c = 'handler/0f8fad5b-d9cb-469f-a165-70867728950e', File_Type__c = 'video/mp4', File_Name__c = 'v.mp4')
        };
    }

    static Map<String, Object> call(String method, String route, Map<String, String> params, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapphandler/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppHandler.doGet(); else WCF_AppHandler.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }

    @IsTest
    static void listsNewUploadsAndTotalsPerDog() {
        Map<String, Object> r = call('GET', 'uploads', new Map<String, String>{ 'show' => 'new' }, null);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(2, ((List<Object>) r.get('items')).size());
        List<Object> totals = (List<Object>) r.get('totals');
        System.assertEquals(1, totals.size());
        System.assertEquals(20.50, (Decimal) ((Map<String, Object>) totals[0]).get('total'));
        System.assertEquals(400, call('GET', 'uploads', new Map<String, String>{ 'show' => 'some' }, null).get('_status'));
    }

    @IsTest
    static void seenTakesItOffTheNewList() {
        Id rid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Receipt'].Id;
        System.assertEquals(200, call('POST', 'seen', null, JSON.serialize(new Map<String, Object>{ 'id' => rid })).get('_status'));
        WCF_Handler_Upload__c u = [SELECT Seen_By_Staff__c, Seen_By__c FROM WCF_Handler_Upload__c WHERE Id = :rid];
        System.assertEquals(true, u.Seen_By_Staff__c);
        System.assertEquals(UserInfo.getUserId(), u.Seen_By__c);
        System.assertEquals(1, ((List<Object>) call('GET', 'uploads', new Map<String, String>{ 'show' => 'new' }, null).get('items')).size());
        System.assertEquals(400, call('POST', 'seen', null, '{"id":"bad"}').get('_status'));
    }

    @IsTest
    static void mediaGivesTheStorageKeyForPhotosAndVideosOnly() {
        Id vid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Training video'].Id;
        Id rid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Receipt'].Id;
        Map<String, Object> m = call('GET', 'media', new Map<String, String>{ 'id' => vid }, null);
        System.assertEquals('handler/0f8fad5b-d9cb-469f-a165-70867728950e', m.get('storageKey'));
        System.assertEquals(404, call('GET', 'media', new Map<String, String>{ 'id' => rid }, null).get('_status'));
        System.assertEquals(404, call('GET', 'nothing', null, null).get('_status'));
    }
}
