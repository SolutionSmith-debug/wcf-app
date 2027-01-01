@IsTest
private class WCF_PublicResultsTest {
    static Contact person(String ln) { return new Contact(FirstName = 'Pat', LastName = ln); }
    static Assessment_Result__c result(Id cid, String wave, Integer daysAgo, Decimal pcl, Decimal who) {
        return new Assessment_Result__c(Contact__c = cid, Assessment_Wave__c = wave, Administration_Date__c = Date.today().addDays(-daysAgo),
            PCL5_Total__c = pcl, WHO5_Standard__c = who);
    }
    /** n people with Baseline + Course Completion; the first dogs of them get a placed dog. */
    static void seed(Integer n, Integer dogs, Integer baselineOnly) {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < n + baselineOnly; i++) cs.add(person('Results' + i));
        cs.add(new Contact(FirstName = 'ZZTEST', LastName = 'Results'));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Integer i = 0; i < n; i++) {
            rs.add(result(cs[i].Id, 'Baseline', 90, 50, 30));
            rs.add(result(cs[i].Id, 'Course Completion', 30, 30, 50));
        }
        for (Integer i = n; i < n + baselineOnly; i++) rs.add(result(cs[i].Id, 'Baseline', 10, 40, 40));
        rs.add(result(cs[cs.size() - 1].Id, 'Baseline', 90, 80, 0));
        rs.add(result(cs[cs.size() - 1].Id, 'Course Completion', 30, 0, 100));
        insert rs;
        List<Dog__c> ds = new List<Dog__c>();
        for (Integer i = 0; i < dogs; i++) ds.add(new Dog__c(Name = 'Dog' + i, Status__c = 'Placed', Recipient__c = cs[i].Id));
        insert ds;
    }

    @IsTest static void fullSplit() {
        seed(10, 5, 2);
        Map<String, Object> o = WCF_PublicResults.build(Date.today());
        Map<String, Object> counts = (Map<String, Object>) o.get('counts');
        System.assertEquals(12, counts.get('startedWithIntake'), 'ZZTEST left out');
        System.assertEquals(10, counts.get('withFollowUp'));
        System.assertEquals(5, counts.get('dogsPlaced'));
        Map<String, Object> groups = (Map<String, Object>) o.get('groups');
        Map<String, Object> all = (Map<String, Object>) groups.get('all');
        Map<String, Object> pcl = (Map<String, Object>) ((Map<String, Object>) all.get('measures')).get('ptsd');
        System.assertEquals(-20, (Decimal) pcl.get('change'));
        System.assertEquals(100, (Decimal) pcl.get('improvedPct'));
        System.assertEquals(null, ((Map<String, Object>) all.get('measures')).get('resilience'), 'no data = left out');
        System.assertNotEquals(null, groups.get('withDog'));
        System.assertEquals(5, ((Map<String, Object>) groups.get('resiliencyOnly')).get('n'));
        String body = JSON.serialize(o);
        System.assert(!body.contains('Results0') && !body.contains('003'), 'no names or ids');
    }

    /** Made-up people, classes and dogs stay out, wherever ZZTEST stands in a name and whatever a tester calls their dog. */
    @IsTest static void leavesTestRecordsOut() {
        seed(10, 5, 2);
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Pat', LastName = 'ZZTEST Launch'), person('Tester'), person('OtherTester') };
        insert cs;
        Cohort__c practice = new Cohort__c(Name = 'ZZTEST Practice Results', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        insert practice;
        Assessment_Result__c tried = result(cs[1].Id, 'Baseline', 5, 80, 0);
        tried.Cohort__c = practice.Id;
        insert new List<Assessment_Result__c>{ result(cs[0].Id, 'Baseline', 5, 80, 0), result(cs[0].Id, 'Course Completion', 2, 0, 100), tried };
        insert new List<Dog__c>{
            new Dog__c(Name = 'ZZTEST Dog', Status__c = 'Placed', Recipient__c = cs[0].Id), new Dog__c(Name = 'test-4', Status__c = 'Placed', Recipient__c = cs[1].Id),
            new Dog__c(Name = 'Sample', Earlier_Names__c = '2026-12-31 test-5', Status__c = 'Placed', Recipient__c = cs[2].Id)
        };
        Map<String, Object> counts = (Map<String, Object>) WCF_PublicResults.build(Date.today()).get('counts');
        System.assertEquals(12, counts.get('startedWithIntake'));
        System.assertEquals(10, counts.get('withFollowUp'));
        System.assertEquals(5, counts.get('dogsPlaced'));
        System.assertEquals(0, counts.get('cohorts'));
    }

    @IsTest static void smallDogGroupHidesSplit() {
        seed(9, 4, 0);
        Map<String, Object> groups = (Map<String, Object>) WCF_PublicResults.build(Date.today()).get('groups');
        System.assertNotEquals(null, groups.get('all'));
        System.assertEquals(null, groups.get('withDog'));
        System.assertEquals(null, groups.get('resiliencyOnly'), 'both hidden so the small group cannot be subtracted out');
    }

    @IsTest static void tinyProgramShowsNothing() {
        seed(3, 0, 0);
        Map<String, Object> o = WCF_PublicResults.build(Date.today());
        System.assertEquals(null, ((Map<String, Object>) o.get('groups')).get('all'));
        System.assertEquals(null, ((Map<String, Object>) o.get('counts')).get('startedWithIntake'));
        System.assert(((Map<String, Object>) o.get('start')).isEmpty());
    }

    @IsTest static void endpoint() {
        seed(6, 0, 0);
        RestContext.request = new RestRequest();
        RestContext.response = new RestResponse();
        WCF_PublicResults.show();
        System.assertEquals(200, RestContext.response.statusCode);
        Map<String, Object> o = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        System.assertEquals(5, o.get('minGroup'));
    }
}
