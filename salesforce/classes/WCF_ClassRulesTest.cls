@IsTest
private class WCF_ClassRulesTest {
    static Date today() { return WCF_AppApi.todayEt(); }

    /** A class whose first session was five weeks ago: Weeks 1 to 5 are over. */
    static Cohort__c running(String name) {
        Date d = today().addDays(-35);
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Active', Start_Date__c = d, Capacity__c = 12, Session_1_Date__c = d, Session_2_Date__c = d.addDays(7),
            Session_3_Date__c = d.addDays(14), Session_4_Date__c = d.addDays(21), Session_5_Date__c = d.addDays(28), Session_6_Date__c = d.addDays(42), Session_7_Date__c = d.addDays(49));
        insert c;
        return c;
    }
    static Program_Enrollment__c inClass(Cohort__c c, String first) {
        Contact k = new Contact(FirstName = first, LastName = 'ZZTEST Rules', Email = 'zz.rules.' + first.toLowerCase() + '@example.invalid', Interest_Status__c = 'Enrolled',
            Cohort_Wait_Since__c = today().addDays(-90), Class_Start_From__c = today().addDays(-40), Class_Start_To__c = today().addDays(-30));
        insert k;
        Program_Enrollment__c pe = new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = c.Id, Status__c = 'Active');
        insert pe;
        Test.setCreatedDate(pe.Id, System.now().addDays(-60));
        return pe;
    }
    static Attendance__c night(Program_Enrollment__c pe, Cohort__c c, Integer week, Boolean there) {
        return new Attendance__c(Enrollment__c = pe.Id, Session_Date__c = c.Session_1_Date__c.addDays(7 * (week - 1)), Present__c = there, Minutes_Attended__c = there ? 90 : 0, Source__c = 'Zoom');
    }

    @IsTest static void onlyANightReallyMissedCounts() {
        Cohort__c c = running('ZZTEST Rules A');
        Program_Enrollment__c ava = inClass(c, 'Ava'), bo = inClass(c, 'Bo'), cy = inClass(c, 'Cy');
        Test.setCreatedDate(cy.Id, System.now().addDays(-25)); // joined after Week 2, 28 days ago
        DateTime now = System.now();
        Attendance__c madeUp = night(bo, c, 2, false), open = night(bo, c, 3, false), late = night(bo, c, 5, false), part = night(cy, c, 5, false);
        madeUp.Makeup_Due__c = now.addDays(-20); madeUp.Makeup_Completed__c = now.addDays(-21);
        open.Makeup_Due__c = now.addDays(2); open.Makeup_Link_Sent__c = now.addDays(-2);
        late.Makeup_Due__c = now.addDays(-1); late.Makeup_Link_Sent__c = now.addDays(-2); // under 48 hours to do it
        part.Minutes_Attended__c = 20;
        // Weeks 1, 2, 3 and 5 have a record. Week 4 has none for anyone.
        insert new List<Attendance__c>{ night(ava, c, 1, true), night(ava, c, 2, true), night(ava, c, 3, true), night(ava, c, 5, true), night(bo, c, 1, false), madeUp, open, late, part };

        Map<Id, WCF_ClassRules.Standing> all = WCF_ClassRules.standings(new Set<Id>{ ava.Id, bo.Id, cy.Id }, now);
        System.assertEquals(new List<Integer>(), all.get(ava.Id).weeks);
        System.assertEquals(new List<Integer>{ 1 }, all.get(bo.Id).weeks, 'made up, still open and sent too late do not count');
        System.assertEquals(new List<Integer>{ 3 }, all.get(bo.Id).open);
        System.assertEquals(new List<Integer>{ 3 }, all.get(cy.Id).weeks, 'not the nights before they joined, and joining part of one is not a miss');
        System.assert(all.get(cy.Id).canMove);
    }

    @IsTest static void anyTwoOrTwoInARow() {
        Cohort__c c = running('ZZTEST Rules B');
        Program_Enrollment__c ava = inClass(c, 'Ava'), bo = inClass(c, 'Bo');
        insert new List<Attendance__c>{ night(ava, c, 1, false), night(ava, c, 2, true), night(ava, c, 3, false), night(bo, c, 1, true), night(bo, c, 2, false), night(bo, c, 5, false), night(bo, c, 3, true) };
        Map<Id, WCF_ClassRules.Standing> all = WCF_ClassRules.standings(new Set<Id>{ ava.Id, bo.Id }, System.now());
        WCF_ClassRules.Rule r = WCF_ClassRules.rule();
        System.assertEquals(false, r.running, 'off until a super admin turns it on');
        System.assertEquals(2, r.misses);
        System.assertEquals(new List<Integer>{ 1, 3, 5 }, all.get(ava.Id).weeks);
        System.assertEquals(2, all.get(ava.Id).longest, 'Week 4 has no record for anyone, so it is passed over');
        System.assert(all.get(ava.Id).atLimit(r) && all.get(bo.Id).atLimit(r));
        r.inARow = true;
        System.assert(all.get(ava.Id).atLimit(r) && !all.get(bo.Id).atLimit(r));
        r.misses = 3;
        System.assert(!all.get(ava.Id).atLimit(r));
        r.inARow = false;
        System.assert(all.get(ava.Id).atLimit(r));
    }

    @IsTest static void theMorningRunMovesPeopleOnlyWhileTheRuleIsOn() {
        Cohort__c c = running('ZZTEST Rules C');
        Program_Enrollment__c ava = inClass(c, 'Ava'), bo = inClass(c, 'Bo'), kept = inClass(c, 'Kay');
        update new Program_Enrollment__c(Id = kept.Id, Keep_In_Cohort__c = true);
        insert new List<Attendance__c>{ night(bo, c, 1, true), night(bo, c, 2, true) };
        Wave_Schedule__c w = new Wave_Schedule__c(Participant__c = ava.Contact__c, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Scheduled', Due_Date__c = today().addDays(40));
        insert w;
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        WCF_ClassRules.dailyRun(System.now());
        System.assertEquals('Active', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :ava.Id].Status__c, 'the rule is off');
        WCF_ClassRules.save(true, 2, false);
        new WCF_ClassRules().execute(null);
        Test.stopTest();
        System.assertEquals('Withdrawn', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :ava.Id].Status__c);
        System.assertEquals('Active', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :bo.Id].Status__c);
        System.assertEquals('Active', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :kept.Id].Status__c, 'Keep In Cohort');
        Contact k = [SELECT Interest_Status__c, Cohort_Wait_Since__c, Class_Start_From__c, Class_Start_To__c FROM Contact WHERE Id = :ava.Contact__c];
        System.assertEquals(WCF_CohortSeats.AWAITING, k.Interest_Status__c);
        System.assertEquals(today().addDays(-90), k.Cohort_Wait_Since__c, 'keeps their place in line');
        System.assertEquals(null, k.Class_Start_To__c, 'the very next class can take them');
        System.assertEquals('Superseded', [SELECT Status__c FROM Wave_Schedule__c WHERE Id = :w.Id].Status__c);
        System.assertEquals('Withdrawn', [SELECT Status__c FROM WCF_Seat_Offer__c WHERE Contact__c = :k.Id AND Cohort__c = :c.Id].Status__c, 'never offered the same class again on its own');
    }

    @IsTest static void tooManyAtOnceMovesNobody() {
        Cohort__c c = running('ZZTEST Rules D');
        List<Contact> ks = new List<Contact>();
        for (Integer i = 0; i <= WCF_ClassRules.MAX_A_DAY; i++) ks.add(new Contact(FirstName = 'P' + i, LastName = 'ZZTEST Rules Many'));
        insert ks;
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        for (Contact k : ks) pes.add(new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = c.Id, Status__c = 'Active'));
        insert pes;
        for (Program_Enrollment__c pe : pes) Test.setCreatedDate(pe.Id, System.now().addDays(-60));
        Program_Enrollment__c there = inClass(c, 'Ava');
        insert new List<Attendance__c>{ night(there, c, 1, true), night(there, c, 2, true) };
        WCF_ClassRules.save(true, 2, false);
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        WCF_ClassRules.dailyRun(System.now());
        Test.stopTest();
        System.assertEquals(0, [SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :c.Id AND Status__c = 'Withdrawn']);
    }

    @IsTest static void theEmailNeverReadsLikeADecline() {
        String h = WCF_ClassRules.html('Ava');
        System.assert(h.contains('Ava') && h.contains('next class') && h.contains('keep your place in line'), h);
        for (String no : new List<String>{ 'dropped', 'removed', 'declin', 'Resiliency' }) System.assert(!h.containsIgnoreCase(no), no);
        System.assert(!WCF_ClassRules.SUBJECT.containsIgnoreCase('Resiliency'));
    }
}
