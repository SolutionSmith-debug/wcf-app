/** The numbers on Development > Grants (WCF_GrantFacts): what counts, that small groups stay out, and that no person leaves with them. */
@IsTest
private class WCF_GrantFactsTest {
    static Map<String, Object> m(Object o) { return (Map<String, Object>) o; }
    static List<Object> l(Object o) { return (List<Object>) o; }

    /** One person for each service, with a first check-in today, and a later one for the first six. */
    static void served(List<String> services) {
        Date today = WCF_AppApi.todayEt();
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < services.size(); i++) cs.add(new Contact(FirstName = 'Pat', LastName = 'Grantfact' + i, Branch_or_Service__c = services[i]));
        cs.add(new Contact(FirstName = 'Zed', LastName = 'ZZTEST Grantfact', Branch_or_Service__c = 'Navy'));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Integer i = 0; i < cs.size(); i++) {
            rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = today, PCL5_Total__c = 40));
            if (i < 6) rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = today, PCL5_Total__c = i < 3 ? 30 : 45));
        }
        insert rs;
    }
    static Map<String, Object> counted() {
        Test.startTest();
        Map<String, Object> d = WCF_GrantFacts.now();
        Test.stopTest();
        return d;
    }

    @IsTest static void countsPeopleWithoutNamingAnyone() {
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Marines;First Responder', 'Army;Navy', null, null });
        Map<String, Object> d = counted();
        List<Object> counts = l(d.get('counts'));
        System.assertEquals(3, counts.size());
        System.assertEquals('ytd', m(counts[0]).get('period'));
        System.assertEquals(8, m(m(counts[0]).get('people')).get('served'), 'the ZZTEST person is left out');
        System.assertEquals(6, m(counts[0]).get('veterans'));
        System.assertEquals(0, m(counts[1]).get('veterans'), 'nobody last year');
        Map<String, Object> results = m(d.get('results'));
        System.assertEquals(6, results.get('people'));
        System.assertEquals('ptsd', m(l(results.get('areas'))[0]).get('key'));
        System.assertEquals(50, ((Decimal) m(l(results.get('areas'))[0]).get('improved')).intValue());
        String text = JSON.serialize(d);
        for (String secret : new List<String>{ 'Pat', 'Grantfact', '003', 'Army' }) System.assert(!text.contains('"' + secret), secret);
    }

    @IsTest static void neverGivesAwayASmallGroup() {
        // One person has only another service: the number of veterans would say who that is.
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Army', 'Navy', 'First Responder' });
        Map<String, Object> year = m(l(counted().get('counts'))[0]);
        System.assertEquals(7, m(year.get('people')).get('served'));
        System.assertEquals(null, year.get('veterans'));
    }

    @IsTest static void whoIsAVeteran() {
        System.assertEquals(true, WCF_GrantFacts.isVeteran('Army'));
        System.assertEquals(true, WCF_GrantFacts.isVeteran('First Responder;Coast Guard'));
        System.assertEquals(false, WCF_GrantFacts.isVeteran('First Responder'));
    }
}
