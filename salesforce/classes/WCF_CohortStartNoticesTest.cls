@IsTest
private class WCF_CohortStartNoticesTest {

    /** A running cohort starts other automation (Zoom, team chat) that calls out; answer those with an empty OK. */
    private class Ok implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse r = new HttpResponse();
            r.setStatusCode(200);
            r.setBody('{}');
            return r;
        }
    }

    static Cohort__c cohort(String name, Date first, Boolean automation) {
        // A running cohort needs a facilitator (activation rule) and a Zoom id (so no Zoom series is created).
        // A cohort that is not running gets no Zoom id, so a date change makes no Zoom call.
        Contact fac = null;
        if (automation) { fac = new Contact(LastName = 'ZZTEST Facilitator ' + name); insert fac; }
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Planned', Capacity__c = 15, Cohort_Type__c = 'Veteran',
            Automation_Enabled__c = automation, MailChimp_Segment_ID__c = 123456, MailChimp_Tag__c = name,
            Zoom_Meeting_ID__c = automation ? '777' : null, Facilitator__c = fac == null ? null : fac.Id,
            Start_Date__c = first, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90);
        for (Integer w = 0; w < 7; w++) c.put('Session_' + (w + 1) + '_Date__c', first.addDays(7 * w));
        insert c;
        return c;
    }

    static Program_Enrollment__c enroll(Cohort__c c, String first, String email, DateTime createdOn) {
        Contact k = new Contact(FirstName = first, LastName = 'ZZTEST Notice', Email = email);
        insert k;
        Program_Enrollment__c pe = new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = c.Id, Status__c = 'Enrolled');
        insert pe;
        if (createdOn != null) Test.setCreatedDate(pe.Id, createdOn);
        return pe;
    }

    static Program_Enrollment__c marks(Id peId) {
        return [SELECT Start_Notice_7_For__c, Start_Notice_Day_For__c FROM Program_Enrollment__c WHERE Id = :peId];
    }

    @IsTest
    static void scheduledRunSendsThe7DayNoticeOnceToEnrolledPeopleWithEmail() {
        Test.setMock(HttpCalloutMock.class, new Ok());
        Date today = WCF_CohortStartNotices.todayET();
        Date first = today.addDays(7);
        Cohort__c c = cohort('ZZTEST Notices Run', first, true);
        Cohort__c off = cohort('ZZTEST Notices Off', first, false); // not running: no notices
        // One insert per object keeps the setup inside the query limit (each Contact insert runs NPSP).
        List<Contact> ks = new List<Contact>{
            new Contact(FirstName = 'Dana', LastName = 'ZZTEST Notice', Email = 'zz.notice.a@example.invalid'),
            new Contact(FirstName = 'Nomail', LastName = 'ZZTEST Notice'),
            new Contact(FirstName = 'Dnc', LastName = 'ZZTEST Notice', Email = 'zz.notice.dnc@example.invalid', npsp__Do_Not_Contact__c = true),
            new Contact(FirstName = 'Gone', LastName = 'ZZTEST Notice', Email = 'zz.notice.gone@example.invalid'),
            new Contact(FirstName = 'Offc', LastName = 'ZZTEST Notice', Email = 'zz.notice.off@example.invalid')
        };
        insert ks;
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        for (Integer i = 0; i < ks.size(); i++) pes.add(new Program_Enrollment__c(Contact__c = ks[i].Id, Cohort__c = i == 4 ? off.Id : c.Id, Status__c = i == 3 ? 'Withdrawn' : 'Enrolled'));
        insert pes;
        DateTime early = DateTime.now().addDays(-20);
        for (Program_Enrollment__c pe : pes) Test.setCreatedDate(pe.Id, early);
        Program_Enrollment__c a = pes[0];

        WCF_CohortStartNotices.run();
        System.assertEquals(1, WCF_CohortStartNotices.lastMessages.size());
        WCF_CohortStartNotices.Notice n = WCF_CohortStartNotices.lastMessages[0];
        System.assertEquals(WCF_CohortStartNotices.KIND_7, n.kind);
        System.assertEquals(a.Id, n.enrollmentId);
        System.assertEquals('One week until your first Resiliency Program class', n.subject);
        System.assert(n.html.contains('Hi Dana,'));
        System.assert(n.html.contains('One week to go'));
        System.assert(n.html.contains('7:00 to 8:30 PM ET'));
        System.assert(n.html.contains('Open your workbook') && n.html.contains(WCF_AppSafety.APP_URL + '/member/class/workbook'), 'the workbook in the app');
        System.assert(!n.html.contains('.pdf'), 'never the old workbook file');
        System.assert(n.html.contains('988'));
        System.assert(!n.html.containsIgnoreCase('#C8102E') && !n.html.containsIgnoreCase('#DB0000'), 'red only as a picture');
        System.assertEquals(first, marks(a.Id).Start_Notice_7_For__c);

        WCF_CohortStartNotices.run();
        System.assertEquals(0, WCF_CohortStartNotices.lastMessages.size(), 'no repeat on a re-run');
    }

    @IsTest
    static void sevenDayAndMorningOfNotices() {
        Date first = Date.newInstance(2027, 1, 11);
        Cohort__c c = cohort('ZZTEST Notices Week', first, false);
        Program_Enrollment__c a = enroll(c, 'Lee', 'zz.notice.lee@example.invalid', DateTime.newInstance(2026, 12, 1, 12, 0, 0));
        Set<Id> ids = new Set<Id>{ c.Id };

        for (Integer early : new List<Integer>{ 15, 10, 8 }) System.assertEquals(0, WCF_CohortStartNotices.runFor(ids, first.addDays(-early)).sent, 'nobody hears anything ' + early + ' days before');
        WCF_CohortStartNotices.Result r = WCF_CohortStartNotices.runFor(ids, first.addDays(-7));
        System.assertEquals(1, r.sent);
        System.assertEquals(WCF_CohortStartNotices.KIND_7, r.notices[0].kind);
        System.assertEquals('One week until your first Resiliency Program class', r.notices[0].subject);
        System.assert(r.notices[0].html.contains('One week to go'));
        // Nobody loses a seat by itself (Seth, Dec 29 2026), so no email says so.
        System.assert(r.notices[0].html.contains('please plan to be there') && !r.notices[0].html.contains('your seat'));
        System.assertEquals(first, marks(a.Id).Start_Notice_7_For__c);
        System.assertEquals(0, WCF_CohortStartNotices.runFor(ids, first.addDays(-3)).sent, '7-day notice already sent for this date');

        r = WCF_CohortStartNotices.runFor(ids, first);
        System.assertEquals(1, r.sent);
        System.assertEquals(WCF_CohortStartNotices.KIND_DAY, r.notices[0].kind);
        System.assertEquals('Tonight: your first Resiliency Program class', r.notices[0].subject);
        System.assert(r.notices[0].html.contains('Your first class is tonight'));
        System.assert(r.notices[0].html.contains('<strong>7:00 to 8:30 PM ET</strong>'));
        System.assert(r.notices[0].html.contains('at 5 PM on every class day'));
        System.assert(r.notices[0].html.contains('If you can&rsquo;t make it, reply to this email') && !r.notices[0].html.contains('your seat'));
        System.assertEquals(first, marks(a.Id).Start_Notice_Day_For__c);
        System.assertEquals(0, WCF_CohortStartNotices.runFor(ids, first).sent, 'morning-of only once');
        System.assertEquals(0, WCF_CohortStartNotices.runFor(ids, first.addDays(1)).sent, 'nothing after the first class');
    }

    @IsTest
    static void missedRunCatchUp_lateJoinersSkipPassedNotices() {
        Date today = WCF_CohortStartNotices.todayET();
        Date first = today.addDays(5);
        Cohort__c c = cohort('ZZTEST Notices CatchUp', first, false);
        Program_Enrollment__c early = enroll(c, 'Early', 'zz.notice.early@example.invalid', DateTime.now().addDays(-20));
        Program_Enrollment__c late = enroll(c, 'Late', 'zz.notice.late@example.invalid', DateTime.now().addDays(-1)); // joined after the 7-day point
        Program_Enrollment__c sameDay = enroll(c, 'Same', 'zz.notice.same@example.invalid', DateTime.now().addDays(-2)); // invited 7 days before: the welcome email said it
        Set<Id> ids = new Set<Id>{ c.Id };

        WCF_CohortStartNotices.Result r = WCF_CohortStartNotices.runFor(ids, today); // 5 days out: the 7-day run was missed
        System.assertEquals(1, r.sent);
        System.assertEquals(early.Id, r.notices[0].enrollmentId);
        System.assert(r.notices[0].html.contains('Your class starts in 5 days'));
        System.assertEquals('Your Resiliency Program class starts ' + WCF_ParticipantEmail.longDate(first), r.notices[0].subject);
        System.assertEquals(null, marks(late.Id).Start_Notice_7_For__c);
        System.assertEquals(null, marks(sameDay.Id).Start_Notice_7_For__c);

        System.assertEquals(3, WCF_CohortStartNotices.runFor(ids, first).sent, 'everyone hears on the morning of the first class');
    }

    @IsTest
    static void rescheduledCohortGetsFreshNoticesForTheNewDate() {
        Date first = Date.newInstance(2027, 1, 11);
        Cohort__c c = cohort('ZZTEST Notices Move', first, false);
        Program_Enrollment__c a = enroll(c, 'Moe', 'zz.notice.moe@example.invalid', DateTime.newInstance(2026, 12, 1, 12, 0, 0));
        Set<Id> ids = new Set<Id>{ c.Id };
        System.assertEquals(1, WCF_CohortStartNotices.runFor(ids, first.addDays(-7)).sent);

        Date moved = Date.newInstance(2027, 1, 25);
        Cohort__c upd = new Cohort__c(Id = c.Id, Start_Date__c = moved);
        for (Integer w = 0; w < 7; w++) upd.put('Session_' + (w + 1) + '_Date__c', moved.addDays(7 * w));
        update upd;

        // Old 7-day point: nothing goes out with the old date.
        System.assertEquals(0, WCF_CohortStartNotices.runFor(ids, first.addDays(-7)).sent);
        WCF_CohortStartNotices.Result r = WCF_CohortStartNotices.runFor(ids, moved.addDays(-7));
        System.assertEquals(1, r.sent, 'the 7-day notice goes again for the new date');
        System.assert(r.notices[0].html.contains(WCF_ParticipantEmail.longDate(moved)));
        System.assertEquals(moved, marks(a.Id).Start_Notice_7_For__c);
    }

    @IsTest
    static void rehearsalAndSchedule() {
        Date first = Date.newInstance(2027, 2, 2);
        Cohort__c c = cohort('ZZTEST Notices Rehearse', first, false);
        enroll(c, null, 'zz.notice.noname@example.invalid', DateTime.newInstance(2026, 12, 1, 12, 0, 0));
        WCF_CohortStartNotices.Result r = WCF_CohortStartNotices.rehearse(new Set<Id>{ c.Id }, first.addDays(-7));
        System.assertEquals(1, r.sent);
        System.assert(r.notices[0].html.contains('Hello,'), 'no first name: plain greeting');
        System.assertEquals(null, WCF_CohortStartNotices.dueKind(new Program_Enrollment__c(), first, first.addDays(1)));
        System.assertEquals(null, WCF_CohortStartNotices.dueKind(new Program_Enrollment__c(), null, first));
        String jobId = WCF_CohortStartNotices.schedule('ZZTEST Cohort Start Notices ' + System.now().getTime());
        System.assertNotEquals(null, jobId);
        System.abortJob(jobId);
    }
}
