@IsTest
private class WCF_AppPostClassTest {
    static User resp;
    /** Calls run as the test runner with a response duty added (WCF_Safety_Responder), so high-risk follow-ups show (WCF_AppSafety). */
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }


    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'BinderNeeded', MailingStreet = '1 Old Rd', MailingCity = 'Jupiter', MailingState = 'FL', MailingPostalCode = '33458'),
            new Contact(FirstName = 'Ben', LastName = 'BinderReady', MailingStreet = '2 Main St\nApt 4', MailingCity = 'Stuart', MailingState = 'FL',
                MailingPostalCode = '34994', Mailing_Address_Confirmed_On__c = Date.today().addDays(-1)),
            new Contact(FirstName = 'Cal', LastName = 'BinderMailed'),
            new Contact(FirstName = 'Dee', LastName = 'BinderLongAgo')
        };
        insert cs;
        Cohort__c c = new Cohort__c(Name = 'Binder Cohort', Status__c = 'Completed', Start_Date__c = Date.today().addDays(-80),
            Session_7_Date__c = Date.today().addDays(-30), Capacity__c = 12);
        insert c;
        DateTime sent = System.now().addDays(-20);
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Completed', Certificate_Sent_On__c = sent, Binder_Status__c = 'Address Needed'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Completed', Certificate_Sent_On__c = sent, Binder_Status__c = 'Ready to Mail'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = c.Id, Status__c = 'Completed', Certificate_Sent_On__c = sent,
                Binder_Status__c = 'Mailed', Binder_Mailed_On__c = Date.today().addDays(-3)),
            new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = c.Id, Status__c = 'Completed', Certificate_Sent_On__c = sent,
                Binder_Status__c = 'Mailed', Binder_Mailed_On__c = Date.today().addDays(-90))
        };
        insert new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = '30-Day', Administration_Date__c = Date.today().addDays(-2),
            Baseline_Comparison_Result__c = 'Reach out', PCL5_Total__c = 61);
    }

    static Id enrollmentOf(String last) { return [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = :last LIMIT 1].Id; }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/postclass/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(responder()) { if (method == 'GET') WCF_AppPostClass.doGet(); else WCF_AppPostClass.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static List<Object> names(Map<String, Object> b, String key) {
        List<Object> out = new List<Object>();
        for (Object r : (List<Object>) b.get(key)) out.add(((Map<String, Object>) r).get('name'));
        return out;
    }

    @IsTest static void listsBindersByWhereTheyStand() {
        Map<String, Object> b = call('GET', 'binders', null, null);
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(true, b.get('available'));
        System.assertEquals(new List<Object>{ 'Ann BinderNeeded' }, names(b, 'needed'));
        System.assertEquals(new List<Object>{ 'Ben BinderReady' }, names(b, 'ready'));
        System.assertEquals(new List<Object>{ 'Cal BinderMailed' }, names(b, 'mailed'), 'mailed long ago drops off');
        Map<String, Object> waiting = (Map<String, Object>) ((List<Object>) b.get('needed'))[0];
        System.assertEquals(20, waiting.get('days'));
        Map<String, Object> ready = (Map<String, Object>) ((List<Object>) b.get('ready'))[0];
        System.assertEquals(new List<Object>{ '2 Main St', 'Apt 4', 'Stuart, FL 34994' }, ready.get('address'));
        System.assertEquals(String.valueOf(Date.today().addDays(-1)), ready.get('confirmedOn'));
        System.assert(!JSON.serialize(b).contains('1 Old Rd'), 'an unconfirmed address is not offered for mailing');
    }

    @IsTest static void marksMailedAndUndoes() {
        Id ready = enrollmentOf('BinderReady'), needed = enrollmentOf('BinderNeeded');
        Map<String, Object> b = call('POST', 'binder', null, new Map<String, Object>{ 'id' => ready, 'status' => 'Mailed' });
        System.assertEquals(200, b.get('_status'));
        System.assert(names(b, 'mailed').contains('Ben BinderReady'));
        Program_Enrollment__c e = [SELECT Binder_Status__c, Binder_Mailed_On__c FROM Program_Enrollment__c WHERE Id = :ready];
        System.assertEquals('Mailed', e.Binder_Status__c);
        System.assertEquals(WCF_AppApi.todayEt(), e.Binder_Mailed_On__c);
        System.assertEquals(200, call('POST', 'binder', null, new Map<String, Object>{ 'id' => ready, 'status' => 'Mailed' }).get('_status'), 'twice is fine');

        System.assertEquals(200, call('POST', 'binder', null, new Map<String, Object>{ 'id' => ready, 'status' => 'Ready to Mail' }).get('_status'));
        e = [SELECT Binder_Status__c, Binder_Mailed_On__c FROM Program_Enrollment__c WHERE Id = :ready];
        System.assertEquals('Ready to Mail', e.Binder_Status__c);
        System.assertEquals(null, e.Binder_Mailed_On__c);

        System.assertEquals(409, call('POST', 'binder', null, new Map<String, Object>{ 'id' => needed, 'status' => 'Mailed' }).get('_status'),
            'no confirmed address yet');
        System.assertEquals(409, call('POST', 'binder', null, new Map<String, Object>{ 'id' => needed, 'status' => 'Ready to Mail' }).get('_status'),
            'staff do not skip the member confirming');
        System.assertEquals(400, call('POST', 'binder', null, new Map<String, Object>{ 'id' => needed, 'status' => 'Not Needed' }).get('_status'));
        System.assertEquals(400, call('POST', 'binder', null, new Map<String, Object>{ 'id' => [SELECT Id FROM Contact LIMIT 1].Id, 'status' => 'Mailed' }).get('_status'));
        System.assertEquals(404, call('POST', 'outreach', null, new Map<String, Object>{ 'id' => ready, 'status' => 'Mailed' }).get('_status'));
    }

    @IsTest static void personShowsCertificateAndComparisonCategoryOnly() {
        Id cid = [SELECT Id FROM Contact WHERE LastName = 'BinderNeeded'].Id;
        Map<String, Object> p = call('GET', 'person', new Map<String, String>{ 'id' => cid }, null);
        System.assertEquals(200, p.get('_status'));
        Map<String, Object> cert = (Map<String, Object>) ((Map<String, Object>) p.get('certificate')).get('value');
        System.assertEquals('Binder Cohort', cert.get('cohort'));
        System.assertEquals('Address Needed', cert.get('binder'));
        Map<String, Object> comps = (Map<String, Object>) p.get('comparisons');
        System.assertEquals(1, comps.get('count'));
        System.assertEquals('Reach out', ((Map<String, Object>) ((List<Object>) comps.get('rows'))[0]).get('result'));
        System.assertEquals(new Set<String>{ 'wave', 'on', 'result', 'emailedOn' },
            ((Map<String, Object>) ((List<Object>) comps.get('rows'))[0]).keySet(), 'the category only, no scores');
        System.assertEquals(400, call('GET', 'person', new Map<String, String>{ 'id' => 'nope' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'binders', new Map<String, String>{ 'x' => '1' }, null).get('_status'));
        System.assertEquals(404, call('GET', 'home', null, null).get('_status'));
    }

    @IsTest static void checkInFollowUpsAreResiliencyWork() {
        System.assertEquals('resiliency', WCF_AppApi.track(WCF_BaselineComparison.REASON_FOLLOW_UP));
        System.assertEquals(2, WCF_AppApi.priority(WCF_BaselineComparison.REASON_FOLLOW_UP));
    }
}
