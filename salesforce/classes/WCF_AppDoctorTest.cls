/** A participant's primary care doctor (WCF_AppDoctor). Nothing is ever emailed here: the app sends. */
@IsTest
private class WCF_AppDoctorTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP };
    static final String KEY = 'aaaaaaaa-aaaa-aaaa', OTHER_KEY = 'bbbbbbbb-bbbb-bbbb';

    @TestSetup static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ava', LastName = 'ZZTESTDocOne'), new Contact(FirstName = 'Bo', LastName = 'ZZTESTDocTwo') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last].Id; }
    static Map<String, Object> call(String verb, String path, Id person, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/doctor/' + path;
        if (person != null && verb == 'GET') req.params.put('id', person);
        if (body != null) { if (person != null) body.put('person', person); req.requestBody = Blob.valueOf(JSON.serialize(body)); }
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (verb == 'GET') WCF_AppDoctor.doGet(); else WCF_AppDoctor.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> doc(String name, String email, Boolean permission) {
        return new Map<String, Object>{ 'name' => name, 'clinic' => 'ZZ Clinic', 'phone' => '(555) 010-0100', 'email' => email, 'permission' => permission };
    }
    static Map<String, Object> mail(String text, String key) { return new Map<String, Object>{ 'text' => text, 'key' => key }; }
    static Map<String, Object> about(Map<String, Object> a) { return (Map<String, Object>) a.get('doctor'); }
    static Map<String, Object> first(Map<String, Object> a) { return (Map<String, Object>) ((List<Object>) a.get('history'))[0]; }

    @IsTest static void detailsAreKeptChangedAndRemoved() {
        Id ava = who('ZZTESTDocOne');
        System.runAs(WCF_AppTestRoles.staff('doc', PERMS)) {
            Map<String, Object> a = call('GET', 'of', ava, null);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(null, a.get('doctor'));
            a = call('POST', 'save', ava, doc(' Dr. Zz ', 'zz.doc@example.com', false));
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals('Dr. Zz', about(a).get('name'));
            System.assertEquals(null, about(a).get('permissionOn'));
            a = call('POST', 'save', ava, doc('Dr. Yy', 'zz.doc@example.com', true));
            System.assertEquals('Dr. Yy', about(a).get('name'));
            System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), about(a).get('permissionOn'));
            System.assertEquals(200, call('POST', 'call', ava, new Map<String, Object>{ 'result' => 'reached', 'note' => 'Spoke to the office', 'key' => KEY }).get('_status'));
            a = call('POST', 'remove', ava, new Map<String, Object>());
            System.assertEquals(null, a.get('doctor'), JSON.serialize(a));
            System.assertEquals('Dr. Yy', first(a).get('doctor'), 'the history stays');
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Doctor__c WHERE Contact__c = :ava]);
    }

    @IsTest static void anEmailIsKeptOnceAndSaysWhatBecameOfIt() {
        Id ava = who('ZZTESTDocOne');
        System.runAs(WCF_AppTestRoles.staff('doc', PERMS)) {
            System.assertEquals('no_email', call('POST', 'start', ava, mail('Hello', KEY)).get('error'));
            call('POST', 'save', ava, doc('Dr. Zz', 'zz.doc@example.com', false));
            Map<String, Object> s = call('POST', 'start', ava, mail('Please call us.', KEY));
            System.assertEquals(200, s.get('_status'), JSON.serialize(s));
            System.assertEquals(true, s.get('fresh'));
            System.assertEquals('zz.doc@example.com', s.get('email'));
            Map<String, Object> again = call('POST', 'start', ava, mail('Please call us.', KEY));
            System.assertEquals(s.get('message'), again.get('message'));
            System.assertEquals(false, again.get('fresh'));
            System.assertEquals(400, call('POST', 'start', ava, mail('Other words', KEY)).get('_status'));
            System.assertEquals(400, call('POST', 'start', who('ZZTESTDocTwo'), mail('Please call us.', KEY)).get('_status'));
            Map<String, Object> d = call('POST', 'done', null, new Map<String, Object>{ 'message' => s.get('message'), 'result' => 'sent' });
            System.assertEquals(200, d.get('_status'), JSON.serialize(d));
            System.assertEquals('Sent', first(d).get('state'));
            Map<String, Object> f = call('POST', 'start', ava, mail('Second', OTHER_KEY));
            d = call('POST', 'done', null, new Map<String, Object>{ 'message' => f.get('message'), 'result' => 'failed' });
            System.assertEquals(1, ((List<Object>) d.get('history')).size(), 'one that never went is not history');
            System.assertEquals(true, call('POST', 'start', ava, mail('Second', OTHER_KEY)).get('fresh'));
        }
    }

    @IsTest static void emailsStopAtTheDayLimitAndForDoNotContact() {
        Id ava = who('ZZTESTDocOne'), bo = who('ZZTESTDocTwo');
        insert new List<WCF_Doctor__c>{ new WCF_Doctor__c(Contact__c = ava, Doctor_Name__c = 'Dr. Zz', Email__c = 'zz.doc@example.com'), new WCF_Doctor__c(Contact__c = bo, Doctor_Name__c = 'Dr. Zz', Email__c = 'zz.doc@example.com') };
        List<WCF_Doctor_Contact__c> sent = new List<WCF_Doctor_Contact__c>();
        for (Integer i = 0; i < WCF_AppDoctor.DAY_LIMIT; i++) sent.add(new WCF_Doctor_Contact__c(Contact__c = ava, Way__c = 'Email', State__c = 'Sent'));
        insert sent;
        update new Contact(Id = bo, npsp__Do_Not_Contact__c = true);
        System.runAs(WCF_AppTestRoles.staff('doc', PERMS)) {
            System.assertEquals('too_many', call('POST', 'start', ava, mail('Hello', KEY)).get('error'));
            System.assertEquals('do_not_contact', call('POST', 'start', bo, mail('Hello', KEY)).get('error'));
            System.assertEquals(true, call('GET', 'of', bo, null).get('stop'));
        }
    }

    @IsTest static void aCallIsLoggedOnceAndWrongAsksAreRefused() {
        Id ava = who('ZZTESTDocOne');
        System.runAs(WCF_AppTestRoles.staff('doc', PERMS)) {
            Map<String, Object> c = new Map<String, Object>{ 'result' => 'voicemail', 'note' => null, 'key' => KEY };
            System.assertEquals('no_doctor', call('POST', 'call', ava, c.clone()).get('error'));
            call('POST', 'save', ava, doc('Dr. Zz', null, false));
            call('POST', 'call', ava, c.clone());
            System.assertEquals(1, ((List<Object>) call('POST', 'call', ava, c.clone()).get('history')).size());
            c.put('result', 'spoke');
            System.assertEquals(400, call('POST', 'call', ava, c.clone()).get('_status'));
            Map<String, Object> bare = doc(null, 'zz.doc@example.com', false);
            bare.put('clinic', ' ');
            System.assertEquals(400, call('POST', 'save', ava, bare).get('_status'), 'nobody named');
            System.assertEquals(400, call('POST', 'save', ava, doc('x'.repeat(81), null, false)).get('_status'));
            System.assertEquals(404, call('GET', 'other', ava, null).get('_status'));
        }
    }

    @IsTest static void onlyTheResiliencySideAndNeverTheirOwn() {
        Id ava = who('ZZTESTDocOne');
        User own = WCF_AppTestRoles.staff('own', PERMS), res = WCF_AppTestRoles.onTrack('res', 'WCF_Resiliency_Track'), k9 = WCF_AppTestRoles.onTrack('k9', 'WCF_Canine_Track');
        update new Contact(Id = ava, WCF_Staff_User__c = own.Id);
        WCF_AppSafety.reset();
        System.runAs(own) { System.assertEquals('own_record', call('GET', 'of', ava, null).get('error')); }
        System.runAs(res) {
            Map<String, Object> a = call('POST', 'save', ava, doc('Dr. Zz', null, true));
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        }
        System.runAs(k9) {
            System.assertEquals(403, call('GET', 'of', ava, null).get('_status'));
            System.assertEquals(403, call('POST', 'remove', ava, new Map<String, Object>()).get('_status'));
        }
    }
}
