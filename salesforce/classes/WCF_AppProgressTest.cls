/**
 * WCF_AppProgress: who may see the group averages, that they are worked out right, and that no small group can be read
 * off or worked out from what is given. The sums are tested on made-up rows in memory; one test reads real records.
 */
@IsTest
private class WCF_AppProgressTest {
    static final Date DAY1 = Date.newInstance(2026, 3, 2);
    static final Id SPRING = madeUp(Cohort__c.SObjectType, 1);
    static final Id SUMMER = madeUp(Cohort__c.SObjectType, 2);
    static Integer serial = 0;

    /** An Id of the right kind that belongs to no record. */
    static Id madeUp(SObjectType t, Integer n) { return Id.valueOf(t.getDescribe().getKeyPrefix() + String.valueOf(n).leftPad(12, '0')); }

    static WCF_AppProgress.Averages made(Boolean testPeople) {
        WCF_AppProgress.Averages a = new WCF_AppProgress.Averages(testPeople);
        a.cohortRows.add(new Cohort__c(Id = SUMMER, Name = 'Summer', Status__c = 'Active', Start_Date__c = DAY1.addDays(100)));
        a.cohortRows.add(new Cohort__c(Id = SPRING, Name = 'Spring', Status__c = 'Completed', Start_Date__c = DAY1));
        return a;
    }
    /** One made-up person: a start, and an end-of-course result unless now is null. */
    static Id person(WCF_AppProgress.Averages a, Id cohort, Decimal start, Decimal now) {
        serial++;
        Id cid = madeUp(Contact.SObjectType, serial);
        Date day = cohort == SUMMER ? DAY1.addDays(95) : DAY1.addDays(-5);
        a.resultRows.add(result(cid, 'Baseline', day, start));
        if (now != null) a.resultRows.add(result(cid, 'Course Completion', day.addDays(50), now));
        if (cohort != null) a.enrollmentRows.add(new Program_Enrollment__c(Contact__c = cid, Cohort__c = cohort));
        return cid;
    }
    static Assessment_Result__c result(Id cid, String wave, Date taken, Decimal pcl) {
        return new Assessment_Result__c(Contact__c = cid, Assessment_Wave__c = wave, Administration_Date__c = taken, PCL5_Total__c = pcl, COPE_Balance__c = pcl / 100);
    }
    static Map<String, Map<String, Object>> cells(WCF_AppProgress.Averages a) { return cells(a.report()); }
    static Map<String, Map<String, Object>> cells(Map<String, Object> report) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) report.get('cells')) {
            Map<String, Object> c = (Map<String, Object>) o;
            out.put(c.get('group') + '|' + c.get('area') + '|' + c.get('point'), c);
        }
        return out;
    }
    static void few(Map<String, Object> cell, String why) {
        System.assertEquals(true, cell.get('few'), why);
        for (String k : new List<String>{ 'n', 'start', 'now', 'better' }) System.assert(!cell.containsKey(k), why + ': ' + k);
    }

    @IsTest static void averagesAreOverTheSamePeople() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 5; i++) person(a, SPRING, 50 + i, i == 4 ? 60 : 30);   // four better, one worse
        person(a, SPRING, 80, null);   // no later check-in: not in the averages
        Map<String, Object> report = a.report();
        Map<String, Object> c = cells(report).get(SPRING + '|pcl5|end');
        System.assertEquals(false, c.get('few'));
        System.assertEquals(5, c.get('n'));
        System.assertEquals(52, (Decimal) c.get('start'));
        System.assertEquals(36, (Decimal) c.get('now'));
        System.assertEquals(4, c.get('better'));
        // Coping balance counts the other way, and keeps one decimal.
        Map<String, Object> cope = cells(report).get(SPRING + '|cope|end');
        System.assertEquals(0.5, (Decimal) cope.get('start'));
        System.assertEquals(0.4, (Decimal) cope.get('now'));
        System.assertEquals(1, cope.get('better'));
        System.assertEquals(null, cells(report).get(SPRING + '|who5|end'), 'nobody has that score');
        Map<String, Object> found;
        for (Object o : (List<Object>) report.get('groups')) {
            Map<String, Object> g = (Map<String, Object>) o;
            if (String.valueOf(g.get('id')) == String.valueOf(SPRING)) found = g;
        }
        System.assertEquals(6, found.get('started'));
        System.assertEquals(5, found.get('later'));
        System.assertEquals('2026-03-02', found.get('starts'));
        System.assertEquals(true, found.get('finished'));
        System.assert(!JSON.serialize(report).contains('003000'), 'no person in the answer');
    }

    @IsTest static void theFirstStartAndTheNewestLaterResultCount() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 5; i++) {
            Id cid = person(a, SPRING, 60, 40);
            a.resultRows.add(result(cid, 'Baseline', DAY1.addDays(20), 10));             // a second start: ignored
            a.resultRows.add(result(cid, 'Course Completion', DAY1.addDays(60), 30));    // the newer end of course wins
            a.resultRows.add(result(cid, '30-Day', DAY1.addDays(-30), 0));               // before the start: ignored
            a.resultRows.add(result(cid, '60-Day', DAY1.addDays(110), 20));
        }
        Map<String, Map<String, Object>> c = cells(a);
        System.assertEquals(60, (Decimal) c.get('all|pcl5|end').get('start'));
        System.assertEquals(30, (Decimal) c.get('all|pcl5|end').get('now'));
        System.assertEquals(null, c.get('all|pcl5|d30'));
        System.assertEquals(20, (Decimal) c.get('all|pcl5|d60').get('now'));
        System.assertEquals(20, (Decimal) c.get('all|pcl5|latest').get('now'));
    }

    @IsTest static void fourPeopleAreNeverShown() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 4; i++) person(a, SPRING, 50, 30);
        Map<String, Object> report = a.report();
        for (Map<String, Object> c : cells(report).values()) few(c, 'four people');
        for (Object g : (List<Object>) report.get('groups')) {
            Object started = ((Map<String, Object>) g).get('started');
            System.assert(started == null || started == 0, 'the number of people is left out too');
        }
    }

    @IsTest static void aSmallCohortCannotBeSubtractedOut() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 9; i++) person(a, SPRING, 50, 30);
        for (Integer i = 0; i < 2; i++) person(a, SUMMER, 70, 10);
        Map<String, Map<String, Object>> c = cells(a);
        System.assertEquals(11, c.get('all|pcl5|end').get('n'));
        few(c.get(SUMMER + '|pcl5|end'), 'two people');
        few(c.get(SPRING + '|pcl5|end'), 'everyone less Spring would be the two in Summer');
    }

    @IsTest static void peopleInNoCohortCannotBeSubtractedOutEither() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 9; i++) person(a, SPRING, 50, 30);
        for (Integer i = 0; i < 6; i++) person(a, SUMMER, 50, 30);
        person(a, null, 70, 10);
        Map<String, Map<String, Object>> c = cells(a);
        few(c.get(SUMMER + '|pcl5|end'), 'the smallest cohort is left out with the one person');
        System.assertEquals(9, c.get(SPRING + '|pcl5|end').get('n'));
        for (String k : c.keySet()) System.assert(!k.startsWith('none'), 'people in no cohort are never a group');
    }

    @IsTest static void withADogOnlyWhenBothSidesAreLargeEnough() {
        WCF_AppProgress.Averages a = made(false);
        List<Id> people = new List<Id>();
        for (Integer i = 0; i < 10; i++) people.add(person(a, SPRING, 50, i < 5 ? 20 : 40));
        for (Integer i = 0; i < 4; i++) a.dogRows.add(new Dog__c(Recipient__c = people[i]));
        a.dogRows.add(new Dog__c(Name = 'test-1', Recipient__c = people[4]));   // a tester's made-up dog is no fifth one
        Map<String, Map<String, Object>> c = cells(a);
        few(c.get('dog|pcl5|end'), 'four with a dog');
        few(c.get('nodog|pcl5|end'), 'hidden too, or the four could be worked out');

        WCF_AppProgress.Averages b = made(false);
        b.resultRows = a.resultRows;
        b.enrollmentRows = a.enrollmentRows;
        for (Integer i = 0; i < 5; i++) b.dogRows.add(new Dog__c(Recipient__c = people[i]));
        c = cells(b);
        System.assertEquals(20, (Decimal) c.get('dog|pcl5|end').get('now'));
        System.assertEquals(40, (Decimal) c.get('nodog|pcl5|end').get('now'));
    }

    @IsTest static void aPersonCountsInTheClassTheyHadBegun() {
        WCF_AppProgress.Averages a = made(false);
        for (Integer i = 0; i < 5; i++) {
            Id cid = person(a, SPRING, 50, 30);
            a.enrollmentRows.add(new Program_Enrollment__c(Contact__c = cid, Cohort__c = SUMMER));   // starts after their latest check-in
        }
        Map<String, Map<String, Object>> c = cells(a);
        System.assertEquals(5, c.get(SPRING + '|pcl5|end').get('n'));
        System.assertEquals(null, c.get(SUMMER + '|pcl5|end'));
    }

    @IsTest static void checkInsSentAndDone() {
        WCF_AppProgress.Averages a = made(false);
        for (String s : new List<String>{ 'Completed', 'Completed', 'Lapsed', 'Invited' })
            a.checkinRows.add(new Wave_Schedule__c(Source_Cohort__c = SPRING, Wave__c = '30-Day', Status__c = s));
        a.checkinRows.add(new Wave_Schedule__c(Wave__c = '30-Day', Status__c = 'Completed'));
        Map<String, Object> got = new Map<String, Object>();
        for (Object o : (List<Object>) a.report().get('turnout')) {
            Map<String, Object> t = (Map<String, Object>) o;
            got.put(t.get('group') + '|' + t.get('point'), t.get('done') + ' of ' + t.get('sent'));
        }
        System.assertEquals(new Map<String, Object>{ 'all|d30' => '3 of 5', SPRING + '|d30' => '2 of 4' }, got);
    }

    // ── the REST class, with real records ───────────────────────────────────

    static Map<String, Object> ask(User u, String path, Map<String, String> params) {
        RestContext.request = new RestRequest();
        RestContext.request.requestURI = '/services/apexrest/wcfapp/v1/progress/' + path;
        RestContext.request.httpMethod = 'GET';
        if (params != null) RestContext.request.params.putAll(params);
        RestContext.response = new RestResponse();
        System.runAs(u) { WCF_AppProgress.doGet(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void onlyTheRoleAndTheScoreViewer() {
        User role = WCF_AppTestRoles.staff('prog', new List<String>{ WCF_AppTestRoles.APP, WCF_AppProgress.PERMISSION });
        User viewer = WCF_AppTestRoles.staff('view', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Score_Viewer' });
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Safety_Lead' });
        Test.startTest();
        System.assertEquals(200, ask(role, 'averages', null).get('_status'));
        System.assertEquals(200, ask(viewer, 'averages', null).get('_status'));
        for (User u : new List<User>{ plain, lead }) {
            Map<String, Object> no = ask(u, 'averages', null);
            System.assertEquals(403, no.get('_status'));
            System.assertEquals('not_allowed', no.get('error'));
            System.assert(!no.containsKey('cells'));
        }
        System.assertEquals(404, ask(role, 'people', null).get('_status'));
        System.assertEquals(400, ask(role, 'averages', new Map<String, String>{ 'cohort' => 'x' }).get('_status'));
        // The role shows averages only: it does not open a person's scores.
        System.runAs(role) { WCF_AppSafety.reset(); System.assertEquals(false, WCF_AppSafety.canSeeScores()); }
        Test.stopTest();
    }

    @IsTest static void realRecordsLeaveTestPeopleOutOfProduction() {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < 5; i++) cs.add(new Contact(FirstName = 'Zz', LastName = 'ProgressPerson' + i));
        cs.add(new Contact(FirstName = 'Zz', LastName = 'ZZTEST ProgressTester'));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Contact c : cs) {
            rs.add(new Assessment_Result__c(Contact__c = c.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-90), PCL5_Total__c = 50, WHO5_Standard__c = 40));
            rs.add(new Assessment_Result__c(Contact__c = c.Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = Date.today().addDays(-30), PCL5_Total__c = 30, WHO5_Standard__c = 60));
        }
        insert rs;
        User role = WCF_AppTestRoles.staff('prog', new List<String>{ WCF_AppTestRoles.APP, WCF_AppProgress.PERMISSION });
        Test.startTest();
        WCF_AppProgress.testPeople = false;
        Map<String, Object> live = ask(role, 'averages', null);
        System.assertEquals(200, live.get('_status'));
        System.assertEquals(false, live.get('testPeople'));
        System.assertEquals(5, cells(live).get('all|pcl5|end').get('n'), 'the ZZTEST person is left out');
        System.assertEquals(30, ((Decimal) cells(live).get('all|pcl5|latest').get('now')).intValue());
        System.assertEquals(5, cells(live).get('all|who5|end').get('better'));
        WCF_AppProgress.testPeople = true;
        System.assertEquals(6, cells(ask(role, 'averages', null)).get('all|pcl5|end').get('n'), 'counted in a sandbox');
        Test.stopTest();
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains('ProgressPerson') && !raw.contains(String.valueOf(cs[0].Id).left(15)), 'no names or Ids');
    }
}
