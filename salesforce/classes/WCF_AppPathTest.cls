/**
 * WCF_AppPath: that people are counted at the right step, that waiting and stopped are told apart, that days come only
 * from real dates, and that nothing is worked out for fewer than five people. The sums are tested on made-up rows in
 * memory; one test reads real records.
 */
@IsTest
private class WCF_AppPathTest {
    static final Date TODAY = Date.newInstance(2026, 12, 23);
    static final Id SPRING = madeUp(Cohort__c.SObjectType, 1);
    static final Id WINTER = madeUp(Cohort__c.SObjectType, 2);
    static Integer serial = 0;

    /** An Id of the right kind that belongs to no record. */
    static Id madeUp(SObjectType t, Integer n) { return Id.valueOf(t.getDescribe().getKeyPrefix() + String.valueOf(n).leftPad(12, '0')); }

    static WCF_AppPath.Counts made() {
        WCF_AppPath.Counts c = new WCF_AppPath.Counts(false, TODAY);
        c.cohortRows.add(new Cohort__c(Id = WINTER, Name = 'Winter', Status__c = 'Planned', Start_Date__c = TODAY.addDays(20), Capacity__c = 12));
        c.cohortRows.add(new Cohort__c(Id = SPRING, Name = 'Spring', Status__c = 'Completed', Start_Date__c = TODAY.addDays(-200), Capacity__c = 10));
        return c;
    }
    static Id person(WCF_AppPath.Counts c, Integer askedAgo, String status) {
        Id cid = madeUp(Contact.SObjectType, ++serial);
        c.contactRows.add(new Contact(Id = cid, FirstName = 'Made', LastName = 'Up', Interest_Date__c = askedAgo == null ? null : TODAY.addDays(-askedAgo), Interest_Status__c = status));
        return cid;
    }
    static void intake(WCF_AppPath.Counts c, Id cid, Integer ago) {
        c.intakeRows.add(new Assessment_Result__c(Contact__c = cid, Administration_Date__c = TODAY.addDays(-ago)));
    }
    static void place(WCF_AppPath.Counts c, Id cid, Id cohort, String status, Integer finishedAgo) {
        c.enrollmentRows.add(new Program_Enrollment__c(Contact__c = cid, Cohort__c = cohort, Status__c = status,
            Completion_Date__c = finishedAgo == null ? null : TODAY.addDays(-finishedAgo)));
    }
    static Map<String, Object> part(Map<String, Object> report, String name) { return (Map<String, Object>) report.get(name); }
    /** One time span of a part. */
    static Map<String, Object> span(Map<String, Object> report, String name, String window) {
        for (Object o : (List<Object>) part(report, name).get('windows')) if (((Map<String, Object>) o).get('window') == window) return (Map<String, Object>) o;
        return null;
    }
    static Map<String, Object> row(Object rows, String field, String value) {
        for (Object o : (List<Object>) rows) if (((Map<String, Object>) o).get(field) == value) return (Map<String, Object>) o;
        return null;
    }
    static void step(Map<String, Object> w, String key, Integer reached, Integer waiting, Integer stopped) {
        Map<String, Object> s = row(w.get('steps'), 'key', key);
        System.assertEquals(reached + ' reached, ' + waiting + ' waiting, ' + stopped + ' stopped',
            s.get('reached') + ' reached, ' + s.get('waiting') + ' waiting, ' + s.get('stopped') + ' stopped', key);
    }

    @IsTest static void everyoneIsCountedAtTheFurthestStep() {
        WCF_AppPath.Counts c = made();
        person(c, 10, 'Interested');                                             // asked, not invited yet
        person(c, 40, 'Intake Invited');
        person(c, 50, 'Unresponsive');                                           // invited, no reply
        Id waits = person(c, 60, 'Awaiting Cohort');
        intake(c, waits, 50);
        Id done = person(c, 300, 'Completed');                                   // nothing on file for the intake: still past it
        place(c, done, SPRING, 'Active', null);                                  // in a class that has finished
        Id left = person(c, 300, 'Enrolled');
        intake(c, left, 280);
        place(c, left, SPRING, 'Withdrawn', null);
        Id moved = person(c, 300, 'Enrolled');
        intake(c, moved, 290);
        place(c, moved, SPRING, 'Withdrawn', null);                              // moved to the winter class
        place(c, moved, WINTER, 'Enrolled', null);
        person(c, 20, 'Declined');
        c.contactRows.add(new Contact(Id = madeUp(Contact.SObjectType, ++serial), LastName = 'Gone', Interest_Date__c = TODAY, Participation_Status__c = 'Deceased'));
        c.contactRows.add((Contact) JSON.deserialize('{"attributes":{"type":"Contact"},"Id":"' + madeUp(Contact.SObjectType, ++serial) + '","Name":"ZZTEST Person","Interest_Date__c":"2026-12-20"}', Contact.class));

        Map<String, Object> all = span(c.report(), 'path', 'all');
        System.assertEquals(8, all.get('total'), 'not the test person, nor someone who died');
        step(all, 'interest', 8, 1, 1);
        step(all, 'invited', 6, 1, 1);
        step(all, 'intake', 4, 1, 0);
        step(all, 'class', 3, 1, 1);
        step(all, 'finished', 1, 0, 0);
    }

    @IsTest static void daysComeOnlyFromRealDates() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 5; i++) {
            Id cid = person(c, 260, 'Completed');
            intake(c, cid, 250 - i * 10);                                        // 10, 20, 30, 40, 50 days after asking
            place(c, cid, SPRING, 'Completed', 150);                             // 50 days after the class began
        }
        Id early = person(c, 260, 'Awaiting Cohort');
        intake(c, early, 400);                                                   // an intake from before they asked: no length of time
        Map<String, Object> all = span(c.report(), 'path', 'all');
        Map<String, Object> l = row(all.get('legs'), 'key', 'intake');
        System.assertEquals('5: 20, 30, 40', l.get('n') + ': ' + l.get('low') + ', ' + l.get('median') + ', ' + l.get('high'));
        System.assertEquals(30, row(all.get('legs'), 'key', 'class').get('median'), '50, 40, 30, 20 and 10 days from intake to class');
        System.assertEquals(50, row(all.get('legs'), 'key', 'finished').get('median'));
        System.assertEquals(60, row(all.get('legs'), 'key', 'whole').get('median'));
        System.assertEquals(0, row(all.get('legs'), 'key', 'invited').get('n'), 'no invitation date on file');
    }

    @IsTest static void howLongPeopleHaveWaited() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 1; i <= 5; i++) intake(c, person(c, 100, 'Awaiting Cohort'), i * 10);
        person(c, 100, 'Intake Invited');
        Map<String, Object> all = span(c.report(), 'path', 'all');
        Map<String, Object> s = row(all.get('steps'), 'key', 'intake');
        System.assertEquals(5, s.get('waiting'));
        System.assertEquals(30, s.get('waitDays'));
        System.assertEquals(2, s.get('overMonth'));
        System.assertEquals(null, row(all.get('steps'), 'key', 'invited').get('waitDays'), 'one person: not said');
        System.assertEquals(5, part(c.report(), 'seats').get('waiting'));
    }

    @IsTest static void nothingIsWorkedOutForFourPeople() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 4; i++) person(c, 5, 'Interested');
        for (Integer i = 0; i < 5; i++) person(c, 400, 'Interested');
        for (Integer i = 0; i < 4; i++) c.checkinRows.add(new Wave_Schedule__c(Wave__c = '30-Day', Status__c = 'Completed'));
        for (Integer i = 0; i < 4; i++) c.addRequest(request('Call Request', 'Pending Outreach', null));
        for (Integer i = 0; i < 4; i++) place(c, madeUp(Contact.SObjectType, 900 + i), WINTER, 'Enrolled', null);
        Map<String, Object> r = c.report();
        Map<String, Object> recent = span(r, 'path', 'd90');
        System.assertEquals(null, recent.get('total'));
        System.assert(!recent.containsKey('steps') && !recent.containsKey('legs'));
        System.assertEquals(9, span(r, 'path', 'all').get('total'));
        Map<String, Object> quarter = (Map<String, Object>) ((List<Object>) part(r, 'path').get('quarters'))[0];
        System.assertEquals('2026-10-01', quarter.get('starts'));
        System.assert(quarter.get('n') == null && !quarter.containsKey('reached'));
        Map<String, Object> d30 = row(span(r, 'checkIns', 'all').get('points'), 'point', 'd30');
        System.assert(d30.get('asked') == null && !d30.containsKey('done'));
        Map<String, Object> calls = row(span(r, 'followUps', 'all').get('kinds'), 'kind', 'Call Request');
        System.assert(calls.get('n') == null && !calls.containsKey('buckets'));
        Map<String, Object> winter = row(part(r, 'seats').get('classes'), 'name', 'Winter');
        System.assert(winter.get('filled') == null && !winter.containsKey('left'));
        System.assertEquals(null, part(r, 'seats').get('openSeats'), 'or the four could be worked out');
        System.assertEquals(null, part(r, 'path').get('noForm'));
    }

    // ── follow-ups ───────────────────────────────────────────────────────────

    static WCF_Outreach__c request(String kind, String status, String log) {
        return new WCF_Outreach__c(Reason__c = kind, Status__c = status, Log__c = log,
            Opened_On__c = DateTime.newInstanceGmt(2026, 12, 9, 20, 5, 0), Last_Update_On__c = DateTime.newInstanceGmt(2026, 12, 19, 20, 5, 0));
    }

    @IsTest static void theFirstTryCounts() {
        String opened = '2026-12-09 3:05 PM EST | System | Opened: New Interest\n';
        WCF_AppPath.Counts c = made();
        c.addRequest(request('New Interest', 'Follow-up Complete', opened + '2026-12-09 5:05 PM EST | Sam | Claimed\n2026-12-10 9:05 AM EST | Sam | Contacted: left a message\n'
            + '2026-12-20 9:05 AM EST | Sam | Follow-up Complete'));                                                      // 18 hours
        c.addRequest(request('New Interest', 'Contacted', opened + '2026-12-11 3:05 PM EST | Sam | Contacted'));           // 2 days
        c.addRequest(request('New Interest', 'Unable to Reach', opened + '2026-12-14 3:05 PM EST | Sam | Unable to Reach: no answer'));   // 5 days
        c.addRequest(request('New Interest', 'Contacted', null));                                                          // no log: the last update, 10 days
        c.addRequest(request('New Interest', 'Pending Outreach', opened + '2026-12-10 9:05 AM EST | Sam | Contacted people at the VA'));   // a note, not a status
        c.addRequest(request('New Interest', 'Closed - Removed', opened));                                                 // nobody needed to reply
        c.addRequest(request('High-Risk Result', 'Contacted', opened));                                                    // never on this page
        Map<String, Object> r = c.report();
        List<Object> kinds = (List<Object>) span(r, 'followUps', 'all').get('kinds');
        System.assertEquals(1, kinds.size());
        Map<String, Object> k = (Map<String, Object>) kinds[0];
        System.assertEquals(5, k.get('n'));
        System.assertEquals(new List<Integer>{ 1, 1, 1, 1, 1 }, (List<Integer>) k.get('buckets'));
        System.assertEquals(120, k.get('halfHours'), 'the third of five');
        System.assert(!JSON.serialize(r).contains('Sam'), 'no staff names');
    }

    @IsTest static void halfHaveNotBeenTriedYet() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 4; i++) c.addRequest(request('Call Request', 'Pending Outreach', null));
        c.addRequest(request('Call Request', 'Contacted', null));
        Map<String, Object> k = row(span(c.report(), 'followUps', 'all').get('kinds'), 'kind', 'Call Request');
        System.assertEquals(null, k.get('halfHours'));
        System.assertEquals(4, ((List<Integer>) k.get('buckets'))[4]);
    }

    @IsTest static void logTimesAreEastern() {
        System.assertEquals(DateTime.newInstanceGmt(2026, 7, 1, 4, 30, 0), WCF_AppPath.firstTry('2026-07-01 12:30 AM EDT | Sam | Contacted'));
        System.assertEquals(DateTime.newInstanceGmt(2026, 12, 9, 17, 30, 0), WCF_AppPath.firstTry('2026-12-09 12:30 PM EST | Sam | Contacted'));
        System.assertEquals(null, WCF_AppPath.firstTry('soon | Sam | Contacted'));
        System.assertEquals(null, WCF_AppPath.firstTry(null));
    }

    @IsTest static void theInvitationGoesOutWhenTheFollowUpOpens() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 5; i++) {
            Id cid = person(c, 16, 'Interested');
            WCF_Outreach__c o = request('New Interest', 'Pending Outreach', null);
            o.Contact__c = cid;
            c.addRequest(o);
        }
        Map<String, Object> all = span(c.report(), 'path', 'all');
        step(all, 'invited', 5, 5, 0);
        System.assertEquals(2, row(all.get('legs'), 'key', 'invited').get('median'));
    }

    // ── check-ins, seats, dogs ───────────────────────────────────────────────

    @IsTest static void checkInsThatCameBack() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 6; i++) c.checkinRows.add(new Wave_Schedule__c(Wave__c = '30-Day', Status__c = 'Completed',
            Invited_On__c = DateTime.newInstanceGmt(2026, 12, 1, 15, 0, 0), Result__r = new Assessment_Result__c(Administration_Date__c = Date.newInstance(2026, 12, 1 + i))));
        for (String s : new List<String>{ 'Lapsed', 'Invited' }) c.checkinRows.add(new Wave_Schedule__c(Wave__c = '30-Day', Status__c = s, Due_Date__c = TODAY.addDays(-300)));
        Map<String, Object> r = c.report();
        Map<String, Object> p = row(span(r, 'checkIns', 'all').get('points'), 'point', 'd30');
        System.assertEquals('8 asked, 6 done, 1 lapsed, 3 days', p.get('asked') + ' asked, ' + p.get('done') + ' done, ' + p.get('lapsed') + ' lapsed, ' + p.get('days') + ' days');
        System.assertEquals(6, row(span(r, 'checkIns', 'd90').get('points'), 'point', 'd30').get('asked'));
    }

    @IsTest static void seatsInEachClass() {
        WCF_AppPath.Counts c = made();
        for (Integer i = 0; i < 8; i++) place(c, madeUp(Contact.SObjectType, 100 + i), SPRING, i < 7 ? 'Completed' : 'Withdrawn', null);
        Id moved = madeUp(Contact.SObjectType, 200);
        place(c, moved, SPRING, 'Withdrawn', null);
        for (Integer i = 0; i < 5; i++) place(c, i == 0 ? moved : madeUp(Contact.SObjectType, 200 + i), WINTER, 'Enrolled', null);
        Map<String, Object> s = part(c.report(), 'seats');
        Map<String, Object> spring = row(s.get('classes'), 'name', 'Spring');
        System.assertEquals('finished 7 of 10, 7 finished, 1 left', spring.get('state') + ' ' + spring.get('filled') + ' of ' + spring.get('capacity') + ', '
            + spring.get('finished') + ' finished, ' + spring.get('left') + ' left');
        System.assertEquals('planned', row(s.get('classes'), 'name', 'Winter').get('state'));
        System.assertEquals(7, s.get('openSeats'), 'only classes that have not begun');
        System.assertEquals(13, part(c.report(), 'path').get('noForm'), 'in a class, no interest form on file');
    }

    static WCF_Program__c application(Integer n, String stage, Integer submittedAgo) {
        WCF_Program__c p = (WCF_Program__c) JSON.deserialize('{"attributes":{"type":"WCF_Program__c"},"Id":"' + madeUp(WCF_Program__c.SObjectType, n) + '","Name":"PROG-' + n
            + '","CreatedDate":"' + String.valueOf(TODAY.addDays(-100)) + 'T17:00:00.000+0000"}', WCF_Program__c.class);
        p.Contact__c = madeUp(Contact.SObjectType, 500 + n);
        p.Service_Dog_Stage__c = stage;
        if (submittedAgo != null) p.Application_Submitted_Date__c = DateTime.newInstance(TODAY.addDays(-submittedAgo), Time.newInstance(12, 0, 0, 0));
        return p;
    }

    @IsTest static void howFarDogApplicationsGet() {
        WCF_AppPath.Counts c = made();
        c.dogRows.add(application(1, 'Registration Started', null));
        c.dogRows.add(application(2, 'Fee Paid', 90));
        c.dogRows.add(application(3, 'Board Review', 90));
        c.dogRows.add(application(4, 'Approved/Placed', 90));
        c.dogRows.add(application(5, 'Declined', 90));       // the app moved it here from the interview
        c.dogRows.add(application(6, 'Withdrawn', 90));      // removed while at board review
        c.dogRows.add(application(7, 'Disqualified', 90));   // nothing says how far it got
        c.moveRows.add(new Task(Subject = 'Service dog stage moved: Interview to Declined (PROG-5)'));
        c.removalRows.add(new WCF_Program_Removal__c(WCF_Program__c = c.dogRows[5].Id, Prior_Status__c = 'Stage: Board Review'));
        c.placementRows.add(new Placement__c(Recipient__c = c.dogRows[3].Contact__c, Placement_Date__c = TODAY.addDays(-5)));
        Map<String, Object> r = c.report();
        Map<String, Object> all = span(r, 'dogs', 'all');
        step(all, 'started', 7, 1, 0);
        step(all, 'submitted', 6, 1, 1);
        step(all, 'interview', 4, 0, 1);
        step(all, 'board', 3, 1, 1);
        step(all, 'placed', 1, 0, 0);
        System.assertEquals(10, row(all.get('legs'), 'key', 'submitted').get('median'));
        System.assertEquals(null, row(all.get('legs'), 'key', 'placed').get('n'), 'one placement: not said');
        System.assertEquals(null, part(r, 'dogs').get('unknownStage'));
    }

    // ── the REST class, with real records ───────────────────────────────────

    static Map<String, Object> ask(String path, Map<String, String> params) {
        RestContext.request = new RestRequest();
        RestContext.request.requestURI = '/services/apexrest/wcfapp/v1/path/' + path;
        RestContext.request.httpMethod = 'GET';
        if (params != null) RestContext.request.params.putAll(params);
        RestContext.response = new RestResponse();
        WCF_AppPath.doGet();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void realRecordsLeaveTestPeopleOutOfProduction() {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < 5; i++) cs.add(new Contact(FirstName = 'Zz', LastName = 'PathPerson' + i, Interest_Date__c = Date.today().addDays(-60)));
        cs.add(new Contact(FirstName = 'ZZTEST', LastName = 'PathTester', Interest_Date__c = Date.today().addDays(-60)));
        insert cs;
        List<Assessment_Result__c> rs = new List<Assessment_Result__c>();
        for (Contact c : cs) rs.add(new Assessment_Result__c(Contact__c = c.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-50)));
        insert rs;
        Test.startTest();
        WCF_AppPath.testPeople = false;
        Map<String, Object> live = ask('steps', null);
        System.assertEquals(200, live.get('_status'));
        for (String p : new List<String>{ 'path', 'followUps', 'checkIns', 'seats', 'dogs' }) System.assertEquals(true, part(live, p).get('available'), p);
        System.assertEquals(5, span(live, 'path', 'all').get('total'), 'the ZZTEST person is left out');
        System.assertEquals(5, row(span(live, 'path', 'all').get('steps'), 'key', 'intake').get('reached'));
        System.assertEquals(10, row(span(live, 'path', 'all').get('legs'), 'key', 'intake').get('median'));
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains('PathPerson') && !raw.contains(String.valueOf(cs[0].Id).left(15)), 'no names or Ids');
        WCF_AppPath.testPeople = true;
        System.assertEquals(6, span(ask('steps', null), 'path', 'all').get('total'), 'counted in a sandbox');
        System.assertEquals(404, ask('people', null).get('_status'));
        System.assertEquals(400, ask('steps', new Map<String, String>{ 'since' => 'x' }).get('_status'));
        Test.stopTest();
    }

    @IsTest static void anyoneWithTheStaffAppMayAsk() {
        User plain = WCF_AppTestRoles.staff('path', new List<String>{ WCF_AppTestRoles.APP });
        Test.startTest();
        System.runAs(plain) { System.assertEquals(200, ask('steps', null).get('_status')); }
        Test.stopTest();
    }
}
