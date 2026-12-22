@IsTest
private class WCF_AppStoreTest {
    static Integer ask(User u, String path) {
        RestContext.request = new RestRequest();
        RestContext.request.requestURI = '/services/apexrest/wcfapp/v1/store/' + path;
        RestContext.request.httpMethod = 'GET';
        RestContext.response = new RestResponse();
        System.runAs(u) { WCF_AppStore.doGet(); }
        return RestContext.response.statusCode;
    }

    @IsTest
    static void onlyStoreStaffAreAllowed() {
        User store = WCF_AppTestRoles.staff('store', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Store_Orders' });
        User other = WCF_AppTestRoles.staff('nostore', new List<String>{ WCF_AppTestRoles.APP });
        Test.startTest();
        System.assertEquals(200, ask(store, 'access'));
        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        System.assertEquals(new Map<String, Object>{ 'allowed' => true }, body);
        System.assertEquals(404, ask(store, 'orders'));
        System.assertEquals(403, ask(other, 'access'));
        System.assertEquals(403, ask(other, 'orders'));
        Test.stopTest();
    }
}
