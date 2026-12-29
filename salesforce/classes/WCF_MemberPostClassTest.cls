@IsTest
private class WCF_MemberPostClassTest {

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Zoe', LastName = 'PostClassOne', Email = 'zz.postclass.one@example.com',
                MailingStreet = '100 Test Ln\nApt 4', MailingCity = 'Jupiter', MailingState = 'FL', MailingPostalCode = '33458'),
            new Contact(FirstName = 'Yan', LastName = 'PostClassTwo', Email = 'zz.postclass.two@example.com',
                MailingStreet = '9 Other Rd', MailingCity = 'Tampa', MailingState = 'FL', MailingPostalCode = '33601'),
            new Contact(FirstName = 'Xia', LastName = 'PostClassThree', Email = 'zz.postclass.three@example.com')
        };
        insert cs;
        Cohort__c c = new Cohort__c(Name = 'Post Class Cohort', Status__c = 'Completed', Start_Date__c = Date.today().addDays(-60),
            Session_7_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Completed',
                Certificate_Sent_On__c = System.now().addDays(-9), Binder_Status__c = 'Address Needed'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Completed',
                Certificate_Sent_On__c = System.now().addDays(-9), Binder_Status__c = 'Mailed', Binder_Mailed_On__c = Date.today().addDays(-2)),
            // Removed from the class: never a certificate, even if one was stamped.
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = c.Id, Status__c = 'Withdrawn',
                Certificate_Sent_On__c = System.now().addDays(-9), Binder_Status__c = 'Address Needed')
        };
        // Zoe: PTSD symptoms down 15 (improved), well-being up 4 (steady), resilience down 5 (moved the wrong way).
        insert new List<Assessment_Result__c>{
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-70),
                PCL5_Total__c = 50, WHO5_Standard__c = 40, CDRISC_Total__c = 20),
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = '30-Day', Administration_Date__c = Date.today().addDays(-1),
                Interpretation_Status__c = 'Success', PCL5_Total__c = 35, WHO5_Standard__c = 44, CDRISC_Total__c = 15),
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = Date.today().addDays(-10),
                Interpretation_Status__c = 'Success', PCL5_Total__c = 48, WHO5_Standard__c = 41, CDRISC_Total__c = 21),
            // No letter yet: not compared.
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = '60-Day', Administration_Date__c = Date.today(),
                PCL5_Total__c = 10, WHO5_Standard__c = 90, CDRISC_Total__c = 40)
        };
    }

    static Contact who(String last) { return [SELECT Id, FirstName FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Map<String, Object> answer(Integer status) {
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', status);
        return out;
    }
    static Map<String, Object> get(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/postclass/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberPostClass.doGet();
        return answer(RestContext.response.statusCode);
    }
    static Map<String, Object> post(String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/postclass/' + path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberPostClass.doPost();
        return answer(RestContext.response.statusCode);
    }
    static Map<String, Object> certificate(Id cid) { return get('certificate', new Map<String, String>{ 'contact' => cid }); }
    static Map<String, Object> address(Id cid) {
        return new Map<String, Object>{ 'contact' => cid, 'street' => '200 New St', 'street2' => 'Unit 9', 'city' => 'Stuart', 'region' => 'fl', 'postal' => '34994' };
    }

    @IsTest static void eachPersonGetsOnlyTheirOwnCertificate() {
        Contact one = who('PostClassOne'), two = who('PostClassTwo'), three = who('PostClassThree');
        Map<String, Object> a = certificate(one.Id);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(one.Id, a.get('contactId'));
        Map<String, Object> cert = (Map<String, Object>) a.get('certificate');
        System.assertEquals('Zoe PostClassOne', cert.get('name'));
        System.assertEquals('Post Class Cohort', cert.get('cohort'));
        System.assertEquals(String.valueOf(Date.today().addDays(-10)), cert.get('completedOn'), 'the cohort finished that day');
        Map<String, Object> binder = (Map<String, Object>) a.get('binder');
        System.assertEquals('needed', binder.get('status'));
        Map<String, Object> addr = (Map<String, Object>) binder.get('address');
        System.assertEquals('100 Test Ln', addr.get('street'));
        System.assertEquals('Apt 4', addr.get('street2'));
        System.assertEquals('33458', addr.get('postal'));

        Map<String, Object> b = certificate(two.Id);
        System.assertEquals(two.Id, b.get('contactId'));
        System.assertEquals('Yan PostClassTwo', ((Map<String, Object>) b.get('certificate')).get('name'));
        Map<String, Object> mailed = (Map<String, Object>) b.get('binder');
        System.assertEquals('mailed', mailed.get('status'));
        System.assertEquals(String.valueOf(Date.today().addDays(-2)), mailed.get('mailedOn'));
        System.assert(!mailed.containsKey('address'), 'no address once it has been mailed');
        System.assert(!JSON.serialize(b).contains('Other Rd'));

        Map<String, Object> c = certificate(three.Id);
        System.assertEquals(null, c.get('certificate'), 'a withdrawn enrollment never shows a certificate');
        System.assertEquals(null, c.get('binder'));
    }

    @IsTest static void savesTheBinderAddressForTheirOwnRecordOnly() {
        Contact one = who('PostClassOne'), two = who('PostClassTwo');
        Map<String, Object> saved = post('binder-address', address(one.Id));
        System.assertEquals(200, saved.get('_status'));
        System.assertEquals(one.Id, saved.get('contactId'));
        Map<String, Object> binder = (Map<String, Object>) saved.get('binder');
        System.assertEquals('ready', binder.get('status'));
        Contact after = [SELECT MailingStreet, MailingCity, MailingState, MailingPostalCode, MailingCountry, Mailing_Address_Confirmed_On__c FROM Contact WHERE Id = :one.Id];
        System.assertEquals('200 New St\nUnit 9', after.MailingStreet.replace('\r', ''));
        System.assertEquals('Stuart', after.MailingCity);
        System.assertEquals('FL', after.MailingState);
        System.assertEquals('34994', after.MailingPostalCode);
        System.assertEquals('United States', after.MailingCountry);
        System.assertNotEquals(null, after.Mailing_Address_Confirmed_On__c);
        System.assertEquals('Ready to Mail', [SELECT Binder_Status__c FROM Program_Enrollment__c WHERE Contact__c = :one.Id].Binder_Status__c);

        // Changing it again before it is mailed is fine.
        System.assertEquals(200, post('binder-address', address(one.Id)).get('_status'));
        // Already mailed: nothing to change.
        System.assertEquals(409, post('binder-address', address(two.Id)).get('_status'));
        System.assertEquals('9 Other Rd', [SELECT MailingStreet FROM Contact WHERE Id = :two.Id].MailingStreet);
    }

    @IsTest static void checksTheAddress() {
        Id one = who('PostClassOne').Id;
        Map<String, Object> a = address(one);
        a.put('street', '  ');
        System.assertEquals('address_missing', post('binder-address', a).get('error'));
        a = address(one);
        a.put('region', 'ZZ');
        System.assertEquals('bad_state', post('binder-address', a).get('error'));
        a = address(one);
        a.put('postal', '3499');
        System.assertEquals('bad_zip', post('binder-address', a).get('error'));
        a = address(one);
        a.put('city', 'Stuart, the yellow house behind the marina');
        System.assertEquals('city_long', post('binder-address', a).get('error'), 'more than a Contact holds');
        a = address(one);
        a.put('id', 'a1PWK0000000ZZZZZZ');
        System.assertEquals(400, post('binder-address', a).get('_status'), 'nothing but the address fields');
        a = address(one);
        a.put('street', 42);
        System.assertEquals('address_missing', post('binder-address', a).get('error'), 'a number is not a street');
        a = address(one);
        a.put('contact', [SELECT Id FROM Program_Enrollment__c LIMIT 1].Id);
        System.assertEquals(400, post('binder-address', a).get('_status'), 'wrong kind of record');
        System.assertEquals(404, post('certificate', address(one)).get('_status'));
        System.assertEquals('Address Needed', [SELECT Binder_Status__c FROM Program_Enrollment__c WHERE Contact__c = :one].Binder_Status__c);
        System.assertEquals('100 Test Ln\nApt 4', [SELECT MailingStreet FROM Contact WHERE Id = :one].MailingStreet.replace('\r', ''));
    }

    @IsTest static void progressNamesOnlyWhatImproved() {
        Contact one = who('PostClassOne');
        Map<String, Object> p = get('progress', new Map<String, String>{ 'contact' => one.Id });
        System.assertEquals(200, p.get('_status'));
        System.assertEquals(one.Id, p.get('contactId'));
        List<Object> items = (List<Object>) p.get('items');
        System.assertEquals(2, items.size(), 'only check-ins whose letter went out');
        Map<String, Object> latest = (Map<String, Object>) items[0];
        System.assertEquals('30-Day', latest.get('wave'));
        System.assertEquals('improved', latest.get('result'));
        System.assertEquals(new List<Object>{ 'PTSD Symptoms' }, latest.get('improved'));
        System.assertEquals(false, latest.get('othersSteady'), 'something slipped, so we do not say the rest held steady');
        Map<String, Object> first = (Map<String, Object>) items[1];
        System.assertEquals('Course Completion', first.get('wave'));
        System.assertEquals('steady', first.get('result'));
        String raw = JSON.serialize(p);
        System.assert(!raw.contains('Resilience') && !raw.contains('Well-Being'), 'areas that held or slipped are never named');
        System.assertEquals(new Set<String>{ 'wave', 'on', 'result', 'improved', 'othersSteady' }, latest.keySet(), 'no scores');

        Map<String, Object> none = get('progress', new Map<String, String>{ 'contact' => who('PostClassTwo').Id });
        System.assertEquals(0, ((List<Object>) none.get('items')).size(), 'no Baseline, nothing to compare');
    }

    @IsTest static void refusesAnythingElse() {
        Id one = who('PostClassOne').Id;
        System.assertEquals(400, get('certificate', null).get('_status'));
        System.assertEquals(400, get('certificate', new Map<String, String>{ 'contact' => one, 'id' => one }).get('_status'));
        System.assertEquals(400, get('progress', new Map<String, String>{ 'contact' => '%' }).get('_status'));
        System.assertEquals(404, get('binders', new Map<String, String>{ 'contact' => one }).get('_status'));
        Contact gone = who('PostClassThree');
        delete gone;
        System.assertEquals(404, certificate(gone.Id).get('_status'));
        System.assertEquals('certificate', WCF_MemberPostClass.route('/services/apexrest/wcfmember/v1/postclass/Certificate/?x=1'));
    }
}
