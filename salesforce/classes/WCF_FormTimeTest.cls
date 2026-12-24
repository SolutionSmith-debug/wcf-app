@IsTest
private class WCF_FormTimeTest {
    static final String DOG = WCF_MemberFormTime.DOG_APPLICATION;
    static Contact person(String first) {
        Contact k = new Contact(FirstName = first, LastName = 'ZZTEST Time');
        insert k;
        return k;
    }
    static Integer send(Id cid, String form, Map<String, Object> parts, Object done) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/form-time/add';
        req.requestBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{ 'contact' => cid, 'form' => form, 'parts' => parts, 'done' => done }));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberFormTime.doPost();
        return RestContext.response.statusCode;
    }
    static Map<String, Object> read() {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/form-time/all';
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppFormTime.doGet();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void secondsAddUpUntilItIsHandedIn() {
        Id k = person('Ava').Id;
        System.assertEquals(200, send(k, 'Baseline', new Map<String, Object>{ 'consent' => 40, 'pcl5' => 100 }, false));
        System.assertEquals(200, send(k, 'Baseline', new Map<String, Object>{ 'pcl5' => 50 }, true));
        WCF_Form_Time__c t = [SELECT Seconds__c, Parts__c, Handed_In_On__c FROM WCF_Form_Time__c WHERE Contact__c = :k];
        System.assertEquals(190, t.Seconds__c);
        System.assertEquals(150, WCF_MemberFormTime.readParts(t.Parts__c).get('pcl5'));
        System.assertNotEquals(null, t.Handed_In_On__c);
        System.assertEquals(200, send(k, 'Baseline', new Map<String, Object>{ 'pcl5' => 5 }, false));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Form_Time__c WHERE Contact__c = :k], 'a late send from the same visit is dropped');
        WCF_MemberFormTime.add(k, 'Baseline', new Map<String, Integer>{ 'pcl5' => 5 }, false, System.now().addHours(2));
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Form_Time__c WHERE Contact__c = :k], 'another time through is its own row');
    }

    @IsTest static void onlySecondsAndPartNames() {
        Id k = person('Bo').Id;
        for (Map<String, Object> bad : new List<Map<String, Object>>{ new Map<String, Object>{ 'pcl5' => 0 }, new Map<String, Object>{ 'pcl5' => 3601 }, new Map<String, Object>{ 'pcl5' => 'I feel' }, new Map<String, Object>{ 'an answer!' => 5 } })
            System.assertEquals(400, send(k, 'Baseline', bad, false), JSON.serialize(bad));
        System.assertEquals(400, send(k, 'Something else', new Map<String, Object>{ 'a' => 5 }, false));
        System.assertEquals(400, send(k, DOG, new Map<String, Object>{ 'a' => 5 }, 'yes'));
        System.assertEquals(400, send(UserInfo.getUserId(), DOG, new Map<String, Object>{ 'a' => 5 }, true));
        System.assertEquals(200, send(k, DOG, new Map<String, Object>(), true));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Form_Time__c]);
        System.assertEquals(0, WCF_MemberFormTime.readParts('not json').size());
    }

    /** n people on one form, the first one in a tenth of the time. */
    static List<Contact> rows(String form, Integer n) {
        List<Contact> ks = new List<Contact>();
        for (Integer i = 0; i < n; i++) ks.add(new Contact(FirstName = 'T' + i, LastName = 'ZZTEST Time ' + form.left(4)));
        insert ks;
        List<WCF_Form_Time__c> ts = new List<WCF_Form_Time__c>();
        for (Integer i = 0; i < n; i++) ts.add(new WCF_Form_Time__c(Contact__c = ks[i].Id, Form__c = form, Seconds__c = i == 0 ? 60 : 600 + i,
            Parts__c = JSON.serialize(new Map<String, Integer>{ 'one' => i == 0 ? 60 : 600 + i }), Handed_In_On__c = System.now().addDays(-1)));
        insert ts;
        return ks;
    }
    static Map<String, Object> form(Map<String, Object> a, String f) {
        for (Object o : (List<Object>) a.get('forms')) if (((Map<String, Object>) o).get('form') == f) return (Map<String, Object>) o;
        return null;
    }

    @IsTest static void staffSeeTheUsualTimeAndWhoWasQuick() {
        List<Contact> ks = rows('Baseline', 5);
        rows('30-Day', 4);
        rows(DOG, 5);
        User u = WCF_AppTestRoles.staff('time', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' });
        System.runAs(u) {
            Map<String, Object> a = read();
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            Map<String, Object> f = form(a, 'Baseline');
            System.assertEquals(602, f.get('usual'));
            System.assertEquals(1, ((List<Object>) f.get('parts')).size());
            System.assertEquals(1, ((List<Object>) f.get('quick')).size());
            System.assertEquals(ks[0].Id, ((Map<String, Object>) ((List<Object>) f.get('quick'))[0]).get('personId'));
            System.assertEquals(null, form(a, '30-Day').get('people'), 'fewer than 5');
            System.assertEquals(0, ((List<Object>) form(a, '30-Day').get('quick')).size());
            System.assertNotEquals(null, form(a, DOG));
        }
        update new Contact(Id = ks[0].Id, WCF_Staff_User__c = u.Id);
        WCF_AppSafety.reset();
        System.runAs(u) { System.assertEquals(0, ((List<Object>) form(read(), 'Baseline').get('quick')).size(), 'never their own'); }
        System.runAs(WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP })) { System.assertEquals(403, read().get('_status')); }
    }

    @IsTest static void eachTrackSeesItsOwnForms() {
        rows('Baseline', 5);
        rows(DOG, 5);
        System.runAs(WCF_AppTestRoles.onTrack('timeres', 'WCF_Resiliency_Track')) {
            Map<String, Object> a = read();
            System.assert(form(a, 'Baseline') != null && form(a, DOG) == null, JSON.serialize(a));
        }
        System.runAs(WCF_AppTestRoles.onTrack('timedog', 'WCF_Canine_Track')) {
            Map<String, Object> a = read();
            System.assert(form(a, 'Baseline') == null && form(a, DOG) != null, JSON.serialize(a));
        }
        System.runAs(WCF_AppTestRoles.onTrack('timecr', 'WCF_Community_Track')) { System.assertEquals(403, read().get('_status')); }
        System.assertEquals(4, WCF_AppFormTime.middle(new List<Integer>{ 9, 5, 1, 3 }));
    }
}
