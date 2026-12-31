/** The numbers on Development > Grants (WCF_GrantFacts): what counts, that small groups stay out, and that no person leaves with them. */
@IsTest
private class WCF_GrantFactsTest {
    static Map<String, Object> m(Object o) { return (Map<String, Object>) o; }
    static List<Object> l(Object o) { return (List<Object>) o; }

    /** Twelve people with a first check-in, and a later one for six of them. */
    static List<Contact> served() {
        Date today = WCF_AppApi.todayEt();
        List<String> services = new List<String>{ 'Army', 'Army', 'Army', 'Army', 'Army', 'Army', 'Marines;First Responder', 'Navy', 'Army;Navy', 'First Responder', null, null };
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < services.size(); i++)
            cs.add(new Contact(FirstName = 'Pat', LastName = 'Grantfact' + i, Branch_or_Service__c = services[i], Birthdate = i < 6 ? today.addYears(-40) : i < 8 ? today.addYears(-70) : null, Gender__c = i < 7 ? 'Male' : 'Female'));
        cs.add(new Contact(FirstName = 'Zed', LastName = 'ZZTEST Grantfact', Branch_or_Service__c = 'Navy'));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Integer i = 0; i < cs.size(); i++) {
            rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = today, PCL5_Total__c = 40));
            if (i < 6) rs.add(new Assessment_Result__c(Contact__c = cs[i].Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = today, PCL5_Total__c = i < 3 ? 30 : 45));
        }
        insert rs;
        return cs;
    }

    @IsTest static void countsPeopleWithoutNamingAnyone() {
        served();
        Test.startTest();
        Map<String, Object> d = WCF_GrantFacts.now(), p = m(d.get('people'));
        Test.stopTest();
        System.assertEquals(12, p.get('served'), 'the ZZTEST person is left out');
        List<Object> counts = l(p.get('counts'));
        System.assertEquals(3, counts.size());
        System.assertEquals('ytd', m(counts[0]).get('period'));
        System.assertEquals(12, m(m(counts[0]).get('people')).get('served'));
        System.assertEquals(null, m(counts[0]).get('veterans'), 'one person has only another service: the rest would give that away');
        System.assertEquals(0, m(counts[1]).get('veterans'), 'nobody last year');
        // Six in the Army, and the four in smaller groups can't stand alone: the Army would join them, so nothing is said.
        System.assertEquals(null, p.get('branch'));
        Map<String, Object> gender = m(p.get('gender'));
        System.assertEquals(12, gender.get('known'));
        System.assertEquals('Male', m(l(gender.get('groups'))[0]).get('name'));
        System.assertEquals(7, m(l(gender.get('groups'))[0]).get('n'));
        Map<String, Object> results = m(d.get('results'));
        System.assertEquals(6, results.get('people'));
        System.assertEquals('ptsd', m(l(results.get('areas'))[0]).get('key'));
        System.assertEquals(50, ((Decimal) m(l(results.get('areas'))[0]).get('improved')).intValue());
        String text = JSON.serialize(d);
        for (String secret : new List<String>{ 'Pat', 'Grantfact', '003' }) System.assert(!text.contains('"' + secret), secret);
        System.assert(!text.contains(String.valueOf(WCF_AppApi.todayEt().addYears(-40))), 'never a birth date');
    }

    @IsTest static void smallGroupsJoinUntilTheyAreLargeEnough() {
        System.assertEquals(null, WCF_GrantFacts.split(new Map<String, Integer>()));
        System.assertEquals(null, WCF_GrantFacts.split(new Map<String, Integer>{ 'Army' => 4 }));
        Map<String, Object> s = WCF_GrantFacts.split(new Map<String, Integer>{ 'Army' => 20, 'Navy' => 6, 'Marines' => 9, 'Air Force' => 2, 'Coast Guard' => 1 });
        System.assertEquals(38, s.get('known'));
        List<Object> g = l(s.get('groups'));
        System.assertEquals(3, g.size(), 'three people alone would show, so the Navy joins them');
        System.assertEquals('Army', m(g[0]).get('name'));
        System.assertEquals('Marines', m(g[1]).get('name'));
        System.assertEquals('Others', m(g[2]).get('name'));
        System.assertEquals(9, m(g[2]).get('n'));
        System.assertEquals(2, l(WCF_GrantFacts.split(new Map<String, Integer>{ 'Army' => 20, 'Navy' => 6 }).get('groups')).size());
    }

    @IsTest static void onePlaceForEachPerson() {
        System.assertEquals('Army', WCF_GrantFacts.serviceOf('Army'));
        System.assertEquals('Army', WCF_GrantFacts.serviceOf('First Responder;Army'));
        System.assertEquals('More than one branch', WCF_GrantFacts.serviceOf('Army;Navy;Marines'));
        System.assertEquals('First Responder', WCF_GrantFacts.serviceOf('First Responder'));
        System.assertEquals(null, WCF_GrantFacts.serviceOf(null));
        Date d = Date.newInstance(2026, 6, 15);
        System.assertEquals('Under 18', WCF_GrantFacts.ageOf(Date.newInstance(2008, 6, 16), d));
        System.assertEquals('18 to 34', WCF_GrantFacts.ageOf(Date.newInstance(2008, 6, 15), d));
        System.assertEquals('65 and over', WCF_GrantFacts.ageOf(Date.newInstance(1961, 6, 15), d));
    }

    @IsTest static void volunteersByTheirDayAndDirectorsInOffice() {
        Date today = WCF_AppApi.todayEt();
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Vic', LastName = 'Grantfact'), new Contact(FirstName = 'Vi', LastName = 'Grantfact') };
        insert cs;
        Campaign c = new Campaign(Name = 'Grant Fact Day', RecordTypeId = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId(), IsActive = true);
        insert c;
        GW_Volunteers__Volunteer_Job__c j = new GW_Volunteers__Volunteer_Job__c(Name = 'Helpers', GW_Volunteers__Campaign__c = c.Id);
        insert j;
        List<GW_Volunteers__Volunteer_Hours__c> hs = new List<GW_Volunteers__Volunteer_Hours__c>();
        for (Integer i = 0; i < 4; i++) {
            Date d = i == 2 ? Date.newInstance(today.year() - 1, 7, 1) : today;
            hs.add(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = cs[i == 1 ? 1 : 0].Id, GW_Volunteers__Volunteer_Job__c = j.Id, GW_Volunteers__Start_Date__c = d, GW_Volunteers__End_Date__c = d,
                GW_Volunteers__Status__c = i == 3 ? 'Confirmed' : 'Completed', GW_Volunteers__Number_of_Volunteers__c = 1, GW_Volunteers__Hours_Worked__c = 2.5));
        }
        insert hs;
        System.runAs(WCF_AppTestRoles.staff('grantsec', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Secretary' })) {
            insert new List<WCF_Board_Seat__c>{
                new WCF_Board_Seat__c(Name = 'Sam Grantfact', Seat_Type__c = 'Director', Office__c = 'Treasurer', Active__c = true),
                new WCF_Board_Seat__c(Name = 'Tia Grantfact', Seat_Type__c = 'Strategic advisor', Active__c = true),
                new WCF_Board_Seat__c(Name = 'Una Grantfact', Seat_Type__c = 'Director', Active__c = false)
            };
        }
        Map<String, Object> d = WCF_GrantFacts.now();
        List<Object> years = l(d.get('volunteers')), seats = l(d.get('board'));
        System.assertEquals(2, m(years[0]).get('people'), 'signed up is not done');
        System.assertEquals(5.0, m(years[0]).get('hours'));
        System.assertEquals(1, m(years[1]).get('people'));
        System.assertEquals(1, seats.size(), 'an advisor and someone who left are not directors in office');
        System.assertEquals('Sam Grantfact', m(seats[0]).get('name'));
        System.assertEquals('Treasurer', m(seats[0]).get('office'));
    }
}
