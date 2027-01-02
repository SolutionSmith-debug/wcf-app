/** The numbers on Development > Grants (WCF_GrantFacts): what counts, that small groups stay out, and that no person leaves with them. */
@IsTest
private class WCF_GrantFactsTest {
    static Map<String, Object> m(Object o) { return (Map<String, Object>) o; }
    static List<Object> l(Object o) { return (List<Object>) o; }

    /** One person for each service, with a first check-in today, and a later one for the first six. */
    static void served(List<String> services) { served(services, WCF_AppApi.todayEt(), WCF_AppApi.todayEt()); }
    static void served(List<String> services, Date intake, Date later) {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < services.size(); i++) cs.add(new Contact(FirstName = 'Pat', LastName = 'Grantfact' + i, Branch_or_Service__c = services[i]));
        cs.add(new Contact(FirstName = 'Pat', LastName = 'ZZTEST Grantfact', Branch_or_Service__c = 'Navy'));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Integer i = 0; i < cs.size(); i++) {
            rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = intake, PCL5_Total__c = 40));
            if (i < 6) rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = later, PCL5_Total__c = i < 3 ? 30 : 45));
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
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Marines;First Responder', 'Army;Navy', null, null, null, null, null });
        Map<String, Object> d = counted();
        List<Object> counts = l(d.get('counts'));
        System.assertEquals(3, counts.size());
        System.assertEquals('ytd', m(counts[0]).get('period'));
        System.assertEquals(11, m(m(counts[0]).get('people')).get('served'), 'the ZZTEST person is left out');
        System.assertEquals(6, m(counts[0]).get('veterans'));
        System.assertEquals(0, m(counts[1]).get('veterans'), 'nobody last year');
        Map<String, Object> results = m(d.get('results'));
        System.assertEquals(6, results.get('people'));
        System.assertEquals('ptsd', m(l(results.get('areas'))[0]).get('key'));
        System.assertEquals(50, ((Decimal) m(l(results.get('areas'))[0]).get('improved')).intValue());
        String text = JSON.serialize(d);
        for (String secret : new List<String>{ 'Pat', 'Grantfact', '003', 'Army' }) System.assert(!text.contains('"' + secret), secret);
    }

    /** The page of its own: what changed, for how many, from which month to which, and no one's own day or score. */
    @IsTest static void saysWhatChangedAndWhen() {
        Date today = WCF_AppApi.todayEt(), intake = today.addDays(-60), later = today.addDays(-4);
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Army', 'Army', 'Navy' }, intake, later);
        Test.startTest();
        Map<String, Object> d = WCF_GrantFacts.measured();
        Test.stopTest();
        System.assertEquals(false, d.containsKey('counts'), 'only the results are worked out');
        Map<String, Object> r = m(d.get('results')), ptsd = m(l(r.get('areas'))[0]);
        System.assertEquals(6, r.get('people'));
        System.assertEquals(7, r.get('started'));
        System.assertEquals(null, r.get('withDog'), 'nobody has a dog, so nothing is said about one');
        System.assertEquals(1, l(r.get('areas')).size(), 'the areas nobody answered are left out');
        System.assertEquals(40, ((Decimal) ptsd.get('start')).intValue());
        System.assertEquals(37.5, (Decimal) ptsd.get('latest'));
        System.assertEquals(String.valueOf(intake).left(7), r.get('start'));
        System.assertEquals(String.valueOf(later).left(7), r.get('end'));
        System.assertEquals(8, r.get('weeks'));
        System.assert(!JSON.serialize(r).contains(String.valueOf(intake)), 'months only');
    }

    @IsTest static void saysNothingWhenTooFewAnsweredTwice() {
        Date today = WCF_AppApi.todayEt();
        Contact c = new Contact(FirstName = 'Pat', LastName = 'Grantfact');
        insert c;
        insert new List<Assessment_Result__c>{ new Assessment_Result__c(Contact__c = c.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = today.addDays(-60), PCL5_Total__c = 40),
            new Assessment_Result__c(Contact__c = c.Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = today, PCL5_Total__c = 30) };
        Map<String, Object> r = m(WCF_GrantFacts.measured().get('results'));
        for (String k : new List<String>{ 'people', 'started', 'withDog', 'start', 'end', 'weeks' }) System.assertEquals(null, r.get(k), k);
        System.assertEquals(0, l(r.get('areas')).size());
    }

    @IsTest static void neverGivesAwayASmallGroup() {
        // One person isn't a veteran: the number of veterans, next to how many were served, would say that there is one.
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Army', 'Navy', 'First Responder' });
        Map<String, Object> year = m(l(counted().get('counts'))[0]);
        System.assertEquals(7, m(year.get('people')).get('served'));
        System.assertEquals(null, year.get('veterans'));
        System.assertEquals(null, year.get('veteransAtLeast'), 'at least 3 would be a small group again');
    }

    @IsTest static void saysHowManyAtLeastWhenOnlyTheOthersAreFew() {
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Army', 'Navy', 'Navy', 'Marines', 'First Responder', null });
        Map<String, Object> year = m(l(counted().get('counts'))[0]);
        System.assertEquals(10, m(year.get('people')).get('served'));
        System.assertEquals(null, year.get('veterans'));
        System.assertEquals(6, year.get('veteransAtLeast'), '10 served, and the others are 4 at most');
    }

    /** For every mix up to 30 people: never both numbers, never more than there are, and the same words for 1, 2, 3 or 4 others. */
    @IsTest static void whatIsSaidNeverTellsOneMixFromAnother() {
        for (Integer all = 0; all <= 30; all++) {
            for (Integer n = 0; n <= all; n++) {
                Integer said = WCF_GrantFacts.veterans(n, all), least = WCF_GrantFacts.veteransAtLeast(n, all), others = all - n;
                String mix = n + ' of ' + all;
                System.assert(said == null || (said == n && !(n > 0 && n < 5) && !(others > 0 && others < 5)), mix);
                System.assert(least == null || (said == null && least <= n && least == all - 4 && least >= 5), mix);
                if (others > 0 && others < 5) System.assertEquals(WCF_GrantFacts.veteransAtLeast(all - 4, all), least, mix);
            }
        }
    }

    @IsTest static void aFewFirstRespondersDontHideTheVeterans() {
        // One first responder among five who aren't known to be veterans: nobody can tell them apart, so the number is said.
        served(new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Navy', 'First Responder', null, null, null, null });
        Map<String, Object> year = m(l(counted().get('counts'))[0]);
        System.assertEquals(10, m(year.get('people')).get('served'));
        System.assertEquals(5, year.get('veterans'));
    }

    @IsTest static void whoIsAVeteran() {
        System.assertEquals(true, WCF_GrantFacts.isVeteran('Army'));
        System.assertEquals(true, WCF_GrantFacts.isVeteran('First Responder;Coast Guard'));
        System.assertEquals(false, WCF_GrantFacts.isVeteran('First Responder'));
    }
}
