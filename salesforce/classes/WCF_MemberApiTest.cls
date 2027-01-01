@IsTest
private class WCF_MemberApiTest {
    static final String SECRET = 'staff only text';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Zoe', LastName = 'MemberApiOne', Email = 'zz.member.one@example.com'),
            new Contact(FirstName = 'Yan', LastName = 'MemberApiTwo', Email = 'zz.member.two@example.com'),
            new Contact(FirstName = 'Twin', LastName = 'MemberApiTwin', Email = 'ZZ.member.TWO@example.com')
        };
        insert cs;
        insert new WCF_Outreach__c(Contact__c = cs[0].Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now(), App_Invite_On__c = System.now(),
            Log__c = SECRET, Details__c = SECRET);
        insert new Assessment_Result__c(Contact__c = cs[1].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-3));
    }

    static Contact who(String last) { return [SELECT Id, FirstName, Email FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberApi.doGet();
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains(SECRET), 'staff notes never leave Salesforce');
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> home(Id cid) { return call('home', new Map<String, String>{ 'contact' => cid }); }
    static Map<String, Boolean> doneIn(Map<String, Object> h, String key) {
        for (Object t : (List<Object>) h.get('tracks')) {
            Map<String, Object> m = (Map<String, Object>) t;
            if (m.get('key') != key) continue;
            Map<String, Boolean> out = new Map<String, Boolean>();
            for (Object s : (List<Object>) m.get('steps')) {
                Map<String, Object> x = (Map<String, Object>) s;
                System.assertEquals(new Set<String>{ 'label', 'done', 'date' }, x.keySet(), 'plain steps only');
                out.put((String) x.get('label'), (Boolean) x.get('done'));
            }
            return out;
        }
        return null;
    }

    @IsTest static void eachPersonGetsOnlyTheirOwn() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        Map<String, Object> a = home(one.Id), b = home(two.Id);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(one.Id, a.get('contactId'));
        System.assertEquals('Zoe', a.get('firstName'));
        System.assertEquals(two.Id, b.get('contactId'));
        System.assertEquals('Yan', b.get('firstName'));
        System.assertEquals(false, doneIn(a, 'resiliency').get('Intake check-in completed'), 'the other person did the intake');
        System.assertEquals(true, doneIn(b, 'resiliency').get('Intake check-in completed'));
        System.assertEquals(null, doneIn(a, 'k9'), 'no service dog application, no track');
        System.assertEquals(new Set<String>{ 'contactId', 'firstName', 'tracks', '_status' }, a.keySet());
        Map<String, Object> res = track(b, 'resiliency');
        System.assertEquals(new Set<String>{ 'key', 'steps', 'stage', 'followUps', 'intakeOpen' }, res.keySet(), 'the journey bar and To do need only these');
        System.assertEquals('waiting', res.get('stage'), 'intake done, no class yet');
        System.assertEquals(new List<Object>(), res.get('followUps'));
    }

    static Object intakeOpen(Id cid) { return track(home(cid), 'resiliency').get('intakeOpen'); }

    @IsTest static void anOpenIntakeWaitsForSomeoneComingInWhoHasNotHandedItIn() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        System.assertEquals(false, intakeOpen(one.Id), 'no interest in Resiliency on their record');
        // The website's interest form came in and they made their account: nobody has to send the intake as well.
        update new Contact(Id = one.Id, Interest_Status__c = 'Interested', Interest_Date__c = Date.today());
        System.assertEquals(true, intakeOpen(one.Id));
        System.assertEquals('interest', track(home(one.Id), 'resiliency').get('stage'));
        update new List<Contact>{
            new Contact(Id = one.Id, Interest_Status__c = 'Intake Invited', Intake_Invited_On__c = Date.today()),
            new Contact(Id = two.Id, Interest_Status__c = 'Intake Invited', Intake_Invited_On__c = Date.today())
        };
        System.assertEquals(true, intakeOpen(one.Id));
        System.assertEquals('invited', track(home(one.Id), 'resiliency').get('stage'), 'the bar says the same');
        System.assertEquals(false, intakeOpen(two.Id), 'their intake is in');

        // Answers kept so far leave it open; handing it in takes it off, before the result is even saved.
        WCF_Checkin_Draft__c d = new WCF_Checkin_Draft__c(Contact__c = one.Id, Wave__c = 'Baseline', Status__c = 'Draft', Key__c = one.Id + ':Baseline');
        insert d;
        System.assertEquals(true, intakeOpen(one.Id));
        update new WCF_Checkin_Draft__c(Id = d.Id, Status__c = 'Submitted');
        System.assertEquals(false, intakeOpen(one.Id));
        delete d;
        update new Contact(Id = one.Id, Participation_Status__c = 'Withdrawn');
        System.assertEquals(false, intakeOpen(one.Id), 'never for someone withdrawn');
    }

    static Map<String, Object> track(Map<String, Object> h, String key) {
        for (Object t : (List<Object>) h.get('tracks')) if (((Map<String, Object>) t).get('key') == key) return (Map<String, Object>) t;
        return null;
    }

    @IsTest static void theJourneyFollowsTheClassAndTheLaterCheckins() {
        Contact one = who('MemberApiOne');
        Cohort__c c = cohort('Member Api Journey', 'Active', Date.today().addDays(-60));
        insert c;
        Program_Enrollment__c pe = new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = c.Id, Status__c = 'Active');
        insert pe;
        System.assertEquals('class', track(home(one.Id), 'resiliency').get('stage'));
        pe.Status__c = 'Completed';
        update pe;
        insert new List<Wave_Schedule__c>{
            new Wave_Schedule__c(Participant__c = one.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Completed', Due_Date__c = Date.today().addDays(-5)),
            new Wave_Schedule__c(Participant__c = one.Id, Source_Cohort__c = c.Id, Wave__c = '60-Day', Status__c = 'Scheduled', Due_Date__c = Date.today().addDays(25)),
            new Wave_Schedule__c(Participant__c = one.Id, Source_Cohort__c = c.Id, Wave__c = '3-Month', Status__c = 'Scheduled', Due_Date__c = Date.today().addDays(55))
        };
        Map<String, Object> res = track(home(one.Id), 'resiliency');
        System.assertEquals('finished', res.get('stage'));
        System.assertEquals(new List<Object>{
            new Map<String, Object>{ 'wave' => '30-Day', 'state' => 'done' }, new Map<String, Object>{ 'wave' => '60-Day', 'state' => 'later' }
        }, res.get('followUps'), 'only the 30-day and 60-day check-ins');
    }

    @IsTest static void refusesAnythingElse() {
        System.assertEquals(400, call('home', null).get('_status'));
        System.assertEquals(400, call('home', new Map<String, String>{ 'contact' => '%' }).get('_status'));
        System.assertEquals(400, home([SELECT Id FROM WCF_Outreach__c LIMIT 1].Id).get('_status'), 'wrong kind of record');
        System.assertEquals(404, call('person', new Map<String, String>{ 'id' => who('MemberApiOne').Id }).get('_status'));
        System.assertEquals(400, call('interest', new Map<String, String>{ 'since' => 'yesterday' }).get('_status'));
        System.assertEquals(400, call('class', null).get('_status'));
        System.assertEquals(400, myClass([SELECT Id FROM WCF_Outreach__c LIMIT 1].Id).get('_status'), 'wrong kind of record');
        System.assertEquals(400, call('course', new Map<String, String>{ 'contact' => who('MemberApiOne').Id }).get('_status'), 'the course takes nothing');
        System.assertEquals(400, call('classmates', null).get('_status'));
        System.assertEquals(400, call('graduates', new Map<String, String>{ 'contact' => who('MemberApiOne').Id, 'cohort' => 'x' }).get('_status'),
            'nothing but the contact');
        System.assertEquals(400, others('graduates', [SELECT Id FROM WCF_Outreach__c LIMIT 1].Id).get('_status'), 'wrong kind of record');
        Contact gone = who('MemberApiTwin');
        delete gone;
        System.assertEquals(404, home(gone.Id).get('_status'));
        System.assertEquals(404, myClass(gone.Id).get('_status'));
        System.assertEquals(404, others('classmates', gone.Id).get('_status'));
        System.assertEquals(404, others('graduates', gone.Id).get('_status'));
    }

    static Map<String, Object> myClass(Id cid) { return call('class', new Map<String, String>{ 'contact' => cid }); }

    static Cohort__c cohort(String name, String status, Date first) {
        Cohort__c c = new Cohort__c(Name = name, Status__c = status, Start_Date__c = first, Capacity__c = 12,
            Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90,
            Chat_Space_Alpha_URL__c = 'https://chat.google.com/room/ALPHA', Chat_Space_Bravo_URL__c = 'https://chat.google.com/room/BRAVO');
        List<Date> ds = new List<Date>();
        for (Integer i = 0; i < 7; i++) ds.add(first.addDays(7 * i));
        c.Session_1_Date__c = ds[0]; c.Session_2_Date__c = ds[1]; c.Session_3_Date__c = ds[2]; c.Session_4_Date__c = ds[3];
        c.Session_5_Date__c = ds[4]; c.Session_6_Date__c = ds[5]; c.Session_7_Date__c = ds[6];
        return c;
    }

    @IsTest static void eachPersonGetsOnlyTheirOwnClass() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo'), twin = who('MemberApiTwin');
        Date first = Date.today().addDays(-15);
        Cohort__c c = cohort('Member Api Cohort', 'Active', first);
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = c.Id, Status__c = 'Active', Team__c = 'Bravo', Zoom_Join_URL__c = 'https://us06web.zoom.us/w/1?tk=ONE'),
            new Program_Enrollment__c(Contact__c = two.Id, Cohort__c = c.Id, Status__c = 'Active', Team__c = 'Alpha', Zoom_Join_URL__c = 'https://us06web.zoom.us/w/1?tk=TWO'),
            new Program_Enrollment__c(Contact__c = twin.Id, Cohort__c = c.Id, Status__c = 'Withdrawn', Zoom_Join_URL__c = 'https://us06web.zoom.us/w/1?tk=TWIN')
        };
        insert new List<Wave_Schedule__c>{
            new Wave_Schedule__c(Participant__c = one.Id, Source_Cohort__c = c.Id, Wave__c = 'Course Completion', Status__c = 'Scheduled', Due_Date__c = first.addDays(43)),
            new Wave_Schedule__c(Participant__c = one.Id, Source_Cohort__c = c.Id, Wave__c = '3-Month', Status__c = 'Superseded', Due_Date__c = first.addDays(120)),
            new Wave_Schedule__c(Participant__c = two.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Invited', Due_Date__c = first.addDays(72))
        };

        Map<String, Object> a = myClass(one.Id);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(one.Id, a.get('contactId'));
        System.assertEquals(new Set<String>{ 'contactId', 'cohort', 'checkins', 'course', 'ratings', '_status' }, a.keySet());
        Map<String, Object> ca = (Map<String, Object>) a.get('cohort');
        System.assertEquals(new Set<String>{ 'name', 'status', 'finished', 'startDate', 'endDate', 'startTime', 'minutes', 'sessions', 'joinUrl', 'team', 'teamChatUrl', 'zoomTestedOn', 'zoomName', 'zoomEmail' }, ca.keySet(),
            'no facilitator, classmates or attendance');
        System.assertEquals('Member Api Cohort', ca.get('name'));
        System.assertEquals(false, ca.get('finished'));
        System.assertEquals('19:00', ca.get('startTime'));
        System.assertEquals(90, ca.get('minutes'));
        System.assertEquals(7, ((List<Object>) ca.get('sessions')).size());
        System.assertEquals(String.valueOf(first), ((Map<String, Object>) ((List<Object>) ca.get('sessions'))[0]).get('date'));
        System.assertEquals('https://us06web.zoom.us/w/1?tk=ONE', ca.get('joinUrl'));
        System.assertNotEquals(null, one.Email);
        System.assertEquals(one.Email, ca.get('zoomEmail'), 'their own address only');
        System.assertEquals('M.', ((String) ca.get('zoomName')).right(2), 'last initial, never the whole last name');
        System.assertEquals('Bravo', ca.get('team'));
        System.assertEquals('https://chat.google.com/room/BRAVO', ca.get('teamChatUrl'), 'their own team chat only');
        List<Object> ka = (List<Object>) a.get('checkins');
        System.assertEquals(1, ka.size(), 'superseded check-ins are not theirs to do, and the other person\'s are never shown');
        System.assertEquals(new Map<String, Object>{ 'wave' => 'Course Completion', 'due' => String.valueOf(first.addDays(43)), 'state' => 'later' }, ka[0]);
        String raw = JSON.serialize(a);
        System.assert(!raw.contains('tk=TWO') && !raw.contains('ALPHA') && !raw.contains('MemberApiTwo'), 'nothing about anyone else');

        Map<String, Object> b = myClass(two.Id);
        System.assertEquals('https://us06web.zoom.us/w/1?tk=TWO', ((Map<String, Object>) b.get('cohort')).get('joinUrl'));
        System.assertEquals('open', ((Map<String, Object>) ((List<Object>) b.get('checkins'))[0]).get('state'));

        System.assertEquals(null, myClass(twin.Id).get('cohort'), 'a withdrawn enrollment is never shown');
    }

    @IsTest static void anOpenClassComesBeforeAFinishedOne() {
        Contact one = who('MemberApiOne');
        // Cohorts are inserted Active (not Completed) so no certificate automation starts in the test.
        Cohort__c done = cohort('Member Api Finished', 'Active', Date.today().addDays(-90));
        Cohort__c next = cohort('Member Api Next', 'Planned', Date.today().addDays(-200));
        insert new List<Cohort__c>{ done, next };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = done.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = next.Id, Status__c = 'Active')
        };
        System.assertEquals('Member Api Next', ((Map<String, Object>) myClass(one.Id).get('cohort')).get('name'));
        update new Program_Enrollment__c(Id = [SELECT Id FROM Program_Enrollment__c WHERE Cohort__c = :next.Id].Id, Status__c = 'Withdrawn');
        Map<String, Object> c = (Map<String, Object>) myClass(one.Id).get('cohort');
        System.assertEquals('Member Api Finished', c.get('name'));
        System.assertEquals(true, c.get('finished'));
        System.assertEquals(null, c.get('team'));
        System.assertEquals(null, c.get('teamChatUrl'));
        System.assertEquals(null, myClass(who('MemberApiTwo').Id).get('cohort'), 'no class yet');
    }

    // =========================== other members ===========================
    static Map<String, Object> others(String path, Id cid) { return call(path, new Map<String, String>{ 'contact' => cid }); }
    /** The people listed, as "First I." (+ team or class month), after checking nothing else about them came back. */
    static List<String> listed(Map<String, Object> answer, String key, String extra) {
        System.assertEquals(200, answer.get('_status'));
        String raw = JSON.serialize(answer);
        System.assert(!raw.contains('MemberApi'), 'never a last name: ' + raw);
        List<String> out = new List<String>();
        for (Object o : (List<Object>) answer.get(key)) {
            Map<String, Object> p = (Map<String, Object>) o;
            System.assertEquals(new Set<String>{ 'first', 'initial', extra, 'photo' }, p.keySet(), 'name, ' + extra + ' and photo only');
            System.assertEquals(null, p.get('photo'), 'nobody here has added a photo');
            out.add(p.get('first') + ' ' + p.get('initial') + '. ' + p.get(extra));
        }
        return out;
    }

    @IsTest static void classmatesSeeEachOtherAndNoOneElse() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo'), twin = who('MemberApiTwin');
        Contact out = new Contact(FirstName = 'Quinn', LastName = 'MemberApiOut', Interest_Status__c = 'Removed');
        Contact later = new Contact(FirstName = 'Ray', LastName = 'MemberApiLater');
        Contact apart = new Contact(FirstName = 'Sam', LastName = 'MemberApiApart');
        insert new List<Contact>{ out, later, apart };
        Cohort__c a = cohort('Member Api Class A', 'Active', Date.today().addDays(-14));
        Cohort__c b = cohort('Member Api Class B', 'Planned', Date.today().addDays(30));
        insert new List<Cohort__c>{ a, b };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = a.Id, Status__c = 'Active', Team__c = 'Bravo'),
            new Program_Enrollment__c(Contact__c = two.Id, Cohort__c = a.Id, Status__c = 'Active', Team__c = 'Alpha'),
            new Program_Enrollment__c(Contact__c = twin.Id, Cohort__c = a.Id, Status__c = 'Withdrawn', Team__c = 'Alpha'),
            new Program_Enrollment__c(Contact__c = out.Id, Cohort__c = a.Id, Status__c = 'Active', Team__c = 'Alpha'),
            new Program_Enrollment__c(Contact__c = later.Id, Cohort__c = a.Id, Status__c = 'Interested'),
            new Program_Enrollment__c(Contact__c = apart.Id, Cohort__c = b.Id, Status__c = 'Active')
        };
        Map<String, Object> mine = others('classmates', one.Id);
        System.assertEquals(new Set<String>{ 'contactId', 'classmates', '_status' }, mine.keySet());
        System.assertEquals(one.Id, mine.get('contactId'));
        System.assertEquals(new List<String>{ 'Yan M. Alpha' }, listed(mine, 'classmates', 'team'), 'not the withdrawn, removed or interested');
        System.assertEquals(new List<String>{ 'Zoe M. Bravo' }, listed(others('classmates', two.Id), 'classmates', 'team'));
        System.assertEquals(new List<String>(), listed(others('classmates', twin.Id), 'classmates', 'team'), 'left the class');
        System.assertEquals(new List<String>(), listed(others('classmates', out.Id), 'classmates', 'team'), 'taken out');
        System.assertEquals(new List<String>(), listed(others('classmates', later.Id), 'classmates', 'team'), 'no seat yet');
        System.assertEquals(new List<String>(), listed(others('classmates', apart.Id), 'classmates', 'team'), 'another class');
    }

    @IsTest static void graduatesOnlyOnceYouHaveFinished() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo'), twin = who('MemberApiTwin');
        Contact out = new Contact(FirstName = 'Quinn', LastName = 'MemberApiOut', Interest_Status__c = 'Removed');
        insert out;
        // Inserted Active and Planned so no certificate automation starts; Completed enrollments make the graduates.
        Cohort__c old = cohort('Member Api Old', 'Active', Date.newInstance(2026, 3, 2));
        Cohort__c now = cohort('Member Api Now', 'Planned', Date.today().addDays(-14));
        insert new List<Cohort__c>{ old, now };
        Program_Enrollment__c mine = new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = now.Id, Status__c = 'Active');
        insert new List<Program_Enrollment__c>{ mine,
            new Program_Enrollment__c(Contact__c = two.Id, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = twin.Id, Cohort__c = old.Id, Status__c = 'Withdrawn'),
            new Program_Enrollment__c(Contact__c = out.Id, Cohort__c = old.Id, Status__c = 'Completed')
        };
        Map<String, Object> before = others('graduates', one.Id);
        System.assertEquals(new Set<String>{ 'contactId', 'graduate', 'graduates', '_status' }, before.keySet());
        System.assertEquals(false, before.get('graduate'));
        System.assertEquals(new List<String>(), listed(before, 'graduates', 'classOf'), 'nobody until you finish');
        Map<String, Object> theirs = others('graduates', two.Id);
        System.assertEquals(true, theirs.get('graduate'));
        System.assertEquals(new List<String>(), listed(theirs, 'graduates', 'classOf'), 'Zoe has not finished yet');

        mine.Status__c = 'Completed';
        update mine;
        Map<String, Object> after = others('graduates', one.Id);
        System.assertEquals(true, after.get('graduate'));
        System.assertEquals(new List<String>{ 'Yan M. 2026-03' }, listed(after, 'graduates', 'classOf'), 'not the withdrawn or removed');
        System.assertEquals(new List<String>{ 'Zoe M. ' + String.valueOf(now.Start_Date__c).left(7) },
            listed(others('graduates', two.Id), 'graduates', 'classOf'));
        System.assertEquals(false, others('graduates', out.Id).get('graduate'), 'taken out sees no one');
    }

    @IsTest static void aPersonIsFirstNameAndInitialOnly() {
        System.assertEquals(null, WCF_MemberApi.person(new Contact(LastName = 'MemberApiNoFirst')), 'no first name, not listed');
        Map<String, Object> p = WCF_MemberApi.person(new Contact(FirstName = '  Ana  Maria ', LastName = 'de la Cruz'));
        System.assertEquals('Ana Maria', p.get('first'));
        System.assertEquals('D', p.get('initial'));
    }

    @IsTest static void theCourseIsTheSameForEveryone() {
        Map<String, Object> c = call('course', null);
        System.assertEquals(200, c.get('_status'));
        List<Object> weeks = (List<Object>) c.get('weeks');
        System.assertEquals(7, weeks.size());
        System.assertEquals(WCF_SessionReminderJob.WEEK_TITLES[0], ((Map<String, Object>) weeks[0]).get('title'));
        System.assert(((String) c.get('workbookUrl')).startsWith('https://'));
    }

    static Map<String, Boolean> dogAt(String stage) {
        WCF_TrackChecklist.Ctx c = new WCF_TrackChecklist.Ctx();
        c.dog = new WCF_Program__c(Service_Dog_Stage__c = stage, Signature_Date__c = stage == 'Registration Started' ? null : System.now());
        Map<String, Boolean> out = new Map<String, Boolean>();
        for (Object s : WCF_MemberApi.dogSteps(c)) out.put((String) ((Map<String, Object>) s).get('label'), (Boolean) ((Map<String, Object>) s).get('done'));
        return out;
    }

    @IsTest static void dogStagesArePlainAndNeverShowADecline() {
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => false, 'In review' => false, 'Interview' => false, 'Decision' => false }, dogAt('Registration Started'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => false, 'Interview' => false, 'Decision' => false }, dogAt('Application Submitted'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => true, 'Decision' => false }, dogAt('Board Review'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => true, 'Decision' => true }, dogAt('Approved/Placed'));
        for (String closed : new List<String>{ 'Declined', 'Disqualified' })
            System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => false, 'Decision' => false }, dogAt(closed));
    }

    static String dogStageAt(String stage) {
        WCF_TrackChecklist.Ctx c = new WCF_TrackChecklist.Ctx();
        c.dog = new WCF_Program__c(Service_Dog_Stage__c = stage, Signature_Date__c = stage == 'Registration Started' ? null : System.now());
        return WCF_MemberApi.dogStage(WCF_MemberApi.dogSteps(c));
    }

    @IsTest static void theDogJourneyNeverSaysAnInterviewIsComingAfterADecline() {
        System.assertEquals('applying', dogStageAt('Registration Started'));
        System.assertEquals('review', dogStageAt('Application Submitted'));
        System.assertEquals('interview', dogStageAt('Board Review'));
        System.assertEquals('decision', dogStageAt('Approved/Placed'));
        System.assertEquals('review', dogStageAt('Declined'), 'reads like an application still in review');
        System.assertEquals('review', dogStageAt('Disqualified'));
    }

    @IsTest static void anOldFormWcfNeedsAgainIsNotInReview() {
        for (String stage : new List<String>{ 'Application Submitted', 'Fee Paid' }) {
            WCF_TrackChecklist.Ctx c = new WCF_TrackChecklist.Ctx();
            c.dog = new WCF_Program__c(Service_Dog_Stage__c = stage, Application_Submitted_Date__c = System.now().addDays(-90));
            c.dogOut = new WCF_Outreach__c(Status__c = 'Contacted');
            List<Object> steps = WCF_MemberApi.dogSteps(c);
            System.assertEquals('applying', WCF_MemberApi.dogStage(steps), stage);
            System.assertEquals(null, ((Map<String, Object>) steps[0]).get('date'), 'no day beside a step that is still to do');
        }
    }

    // =========================== "Test your Zoom" ===========================
    @IsTest static void testingZoomIsStampedOnTheirOwnClassOnce() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        Cohort__c c = cohort('Member Api Zoom', 'Planned', Date.today().addDays(10));
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = c.Id, Status__c = 'Enrolled'),
            new Program_Enrollment__c(Contact__c = two.Id, Cohort__c = c.Id, Status__c = 'Enrolled')
        };
        System.assertEquals(null, ((Map<String, Object>) myClass(one.Id).get('cohort')).get('zoomTestedOn'));
        String today = String.valueOf(WCF_AppApi.todayEt());
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(one.Id), 'zoomTestedOn' => today, '_status' => 200 },
            post('zoom-tested', new Map<String, Object>{ 'contact' => one.Id }));
        System.assertEquals(today, ((Map<String, Object>) myClass(one.Id).get('cohort')).get('zoomTestedOn'));
        System.assertEquals(null, ((Map<String, Object>) myClass(two.Id).get('cohort')).get('zoomTestedOn'), 'only their own enrollment');
        Program_Enrollment__c pe = [SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :one.Id];
        update new Program_Enrollment__c(Id = pe.Id, Zoom_Tested_On__c = Date.today().addDays(-2));
        System.assertEquals(String.valueOf(Date.today().addDays(-2)), post('zoom-tested', new Map<String, Object>{ 'contact' => one.Id }).get('zoomTestedOn'),
            'the first day counts');

        System.assertEquals(400, post('zoom-tested', new Map<String, Object>{ 'contact' => one.Id, 'on' => today }).get('_status'), 'nothing but the contact');
        System.assertEquals(400, post('zoom-tested', new Map<String, Object>{ 'contact' => pe.Id }).get('_status'), 'wrong kind of record');
        System.assertEquals('no_class', post('zoom-tested', new Map<String, Object>{ 'contact' => who('MemberApiTwin').Id }).get('error'));
        update new Program_Enrollment__c(Id = pe.Id, Status__c = 'Completed');
        System.assertEquals('no_class', post('zoom-tested', new Map<String, Object>{ 'contact' => one.Id }).get('error'), 'not once the class is over');
    }

    @IsTest static void interestFormsCarryOnAfterTheLastOneRead() {
        // An import can mark more than a page in one second.
        Contact one = who('MemberApiOne');
        List<WCF_Outreach__c> rows = new List<WCF_Outreach__c>();
        DateTime same = DateTime.newInstanceGmt(System.today().addDays(-1), Time.newInstance(12, 0, 0, 0));
        for (Integer i = 0; i < 4; i++) rows.add(new WCF_Outreach__c(Contact__c = one.Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now(),
            App_Invite_On__c = i == 0 ? same.addSeconds(1) : same));   // a later one still comes, whatever its Id
        insert rows;
        // The one every test here starts with was marked just now, so it comes last.
        List<Object> rest = (List<Object>) call('interest', new Map<String, String>{ 'since' => WCF_AppApi.iso(same), 'after' => rows[2].Id }).get('items');
        System.assertEquals(3, rest.size());
        System.assertEquals(String.valueOf(rows[3].Id), ((Map<String, Object>) rest[0]).get('outreachId'));
        System.assertEquals(String.valueOf(rows[0].Id), ((Map<String, Object>) rest[1]).get('outreachId'));
        System.assertEquals(5, ((List<Object>) call('interest', new Map<String, String>{ 'since' => WCF_AppApi.iso(same) }).get('items')).size());
        for (String bad : new List<String>{ '', 'x', String.valueOf(one.Id) })
            System.assertEquals(400, call('interest', new Map<String, String>{ 'since' => WCF_AppApi.iso(same), 'after' => bad }).get('_status'), bad);
    }

    @IsTest static void interestFormsWithTheExactContact() {
        String since = WCF_AppApi.iso(System.now().addMinutes(-10));
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        insert new WCF_Outreach__c(Contact__c = two.Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now(), App_Invite_On__c = System.now());
        insert new WCF_Outreach__c(Contact__c = two.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now(), App_Invite_On__c = System.now());
        // Salesforce emailed this one the questionnaire itself, so the app must never see it.
        insert new WCF_Outreach__c(Contact__c = who('MemberApiTwin').Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        Map<String, Object> answer = call('interest', new Map<String, String>{ 'since' => since });
        List<Object> items = (List<Object>) answer.get('items');
        System.assertEquals(new Set<String>{ 'followUps', 'asOf', 'ptsd', 'regulation', 'wellbeing' }, ((Map<String, Object>) answer.get('program')).keySet(), 'group figures only');
        System.assertEquals(2, items.size(), 'interest forms only');
        Map<Id, Map<String, Object>> byContact = new Map<Id, Map<String, Object>>();
        for (Object i : items) byContact.put((Id) ((Map<String, Object>) i).get('contactId'), (Map<String, Object>) i);
        System.assertEquals('zz.member.one@example.com', byContact.get(one.Id).get('email'));
        System.assertEquals(1, byContact.get(one.Id).get('sameEmail'));
        System.assertEquals(false, byContact.get(one.Id).get('hasRecords'));
        System.assertEquals(true, byContact.get(one.Id).get('fromForm'));
        System.assertEquals(2, byContact.get(two.Id).get('sameEmail'), 'same address on another Contact, any capitals');
        System.assertEquals(true, byContact.get(two.Id).get('hasRecords'), 'already has assessment results');

        update new Contact(Id = one.Id, Interest_Notes__c = WCF_Outreach.BRIDGE_NOTE + ' 12/01');
        for (Object i : (List<Object>) call('interest', new Map<String, String>{ 'since' => since }).get('items'))
            if (((Map<String, Object>) i).get('contactId') == one.Id) System.assertEquals(false, ((Map<String, Object>) i).get('fromForm'));
        Map<String, Object> none = call('interest', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now().addHours(1)) });
        System.assertEquals(0, ((List<Object>) none.get('items')).size());
        System.assertEquals(false, none.containsKey('program'), 'not worked out when nobody is waiting');
    }

    @IsTest static void remindsOnlyWhoseFirstQuestionsAreOpen() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        update new List<Contact>{
            new Contact(Id = one.Id, Interest_Date__c = Date.today().addDays(-4), Intake_Invited_On__c = Date.today().addDays(-4)),
            new Contact(Id = two.Id, Interest_Date__c = Date.today().addDays(-4), Intake_Invited_On__c = Date.today().addDays(-4)) };
        Map<String, Object> a = call('intake', new Map<String, String>{ 'contact' => one.Id });
        System.assertEquals(new Set<String>{ 'contactId', 'remind', 'email', '_status' }, a.keySet());
        System.assertEquals(one.Id, a.get('contactId'));
        System.assertEquals(true, a.get('remind'));
        System.assertEquals('zz.member.one@example.com', a.get('email'));
        Map<String, Object> b = call('intake', new Map<String, String>{ 'contact' => two.Id });
        System.assertEquals(false, b.get('remind'), 'answered already');
        System.assertEquals(null, b.get('email'), 'no address without a reason');

        update new Contact(Id = one.Id, Interest_Notes__c = WCF_Outreach.BRIDGE_NOTE + ' 12/01');
        System.assertEquals(true, call('intake', new Map<String, String>{ 'contact' => one.Id }).get('remind'), 'a service dog applicant answers it in the app too');
        for (Contact stop : new List<Contact>{ new Contact(Id = one.Id, HasOptedOutOfEmail = true), new Contact(Id = one.Id, HasOptedOutOfEmail = false, npsp__Do_Not_Contact__c = true) }) {
            update stop;
            System.assertEquals(false, call('intake', new Map<String, String>{ 'contact' => one.Id }).get('remind'), String.valueOf(stop));
        }
        System.assertEquals(400, call('intake', new Map<String, String>{ 'contact' => 'x' }).get('_status'));
        System.assertEquals(400, call('intake', new Map<String, String>{ 'contact' => one.Id, 'more' => '1' }).get('_status'));
    }

    @IsTest static void knowsWhoHasAnAppAccount() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        String day = String.valueOf(Date.today().addDays(-20));
        List<Object> both = new List<Object>{ new Map<String, Object>{ 'contact' => one.Id, 'on' => day }, new Map<String, Object>{ 'contact' => two.Id, 'on' => day } };
        Map<String, Object> said = post('accounts', new Map<String, Object>{ 'accounts' => both });
        System.assertEquals(new List<Object>{ 200, 2, 0 }, new List<Object>{ said.get('_status'), said.get('marked'), said.get('left') });
        System.assertEquals(Date.today().addDays(-20), [SELECT App_Account_On__c FROM Contact WHERE Id = :one.Id].App_Account_On__c);
        both.add(new Map<String, Object>{ 'contact' => who('MemberApiTwin').Id, 'on' => day });
        System.assertEquals(1, post('accounts', new Map<String, Object>{ 'accounts' => both }).get('marked'), 'the same ones again change nothing');
        for (Map<String, Object> bad : new List<Map<String, Object>>{ new Map<String, Object>(), new Map<String, Object>{ 'accounts' => new List<Object>() },
                new Map<String, Object>{ 'accounts' => new List<Object>{ one.Id } }, new Map<String, Object>{ 'accounts' => new List<Object>{ new Map<String, Object>{ 'contact' => one.Id, 'on' => 'soon' } } },
                new Map<String, Object>{ 'accounts' => new List<Object>{ new Map<String, Object>{ 'contact' => 'x', 'on' => day } } }, new Map<String, Object>{ 'accounts' => both, 'more' => 1 } })
            System.assertEquals(400, post('accounts', bad).get('_status'), String.valueOf(bad));

        // Who came into Resiliency lately, among people with an account.
        update new List<Contact>{ new Contact(Id = one.Id, Interest_Date__c = Date.today().addDays(-3)), new Contact(Id = two.Id, Interest_Date__c = Date.today().addDays(-30)) };
        insert new Contact(FirstName = 'Zz', LastName = 'MemberApiNoAccount', Interest_Date__c = Date.today());
        Map<String, Object> lately = call('newcomers', new Map<String, String>{ 'since' => String.valueOf(Date.today().addDays(-9)) });
        System.assertEquals(new List<Object>{ new Map<String, Object>{ 'contactId' => String.valueOf(one.Id), 'on' => String.valueOf(Date.today().addDays(-3)) } }, (List<Object>) lately.get('people'));
        System.assertEquals(400, call('newcomers', new Map<String, String>{ 'since' => 'x' }).get('_status'));
        System.assertEquals(400, call('newcomers', new Map<String, String>{ 'since' => day, 'more' => '1' }).get('_status'));
    }

    // =========================== "Ask WCF to call me" ===========================
    static Map<String, Object> post(String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/' + path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(body == null ? '' : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberApi.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains(SECRET), 'staff notes never leave Salesforce');
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> ask(Id cid, String about, String whenText) {
        return post('call', new Map<String, Object>{ 'contact' => cid, 'about' => about, 'when' => whenText });
    }

    @IsTest static void theLastFourDigitsLeaveOutAnExtension() {
        Id one = who('MemberApiOne').Id;
        for (String typed : new List<String>{ '555-010-4321 x12', '(555) 010-4321 ext. 7', '5550104321 Extension 1204', '555.010.4321 #9', '+1 555 010 4321', '555-010-4321 (work)', 'x 555-010-4321' }) {
            update new Contact(Id = one, MobilePhone = null, HomePhone = null, Phone = typed);
            System.assertEquals('4321', call('call', new Map<String, String>{ 'contact' => one }).get('phoneEnding'), typed);
        }
    }

    @IsTest static void askForACallOpensOneOutreachForStaff() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        update new Contact(Id = one.Id, MobilePhone = '(555) 010-4321');
        Map<String, Object> before = call('call', new Map<String, String>{ 'contact' => one.Id });
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(one.Id), 'waiting' => false, 'askedOn' => null, 'phoneEnding' => '4321', '_status' => 200 }, before);

        Map<String, Object> a = ask(one.Id, 'class', 'evening');
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(true, a.get('created'));
        System.assertEquals(true, a.get('waiting'));
        System.assertEquals(System.now().format('yyyy-MM-dd', 'America/New_York'), a.get('askedOn'));
        WCF_Outreach__c o = [SELECT Reason__c, Status__c, Details__c, Log__c, Token__c, Opened_On__c FROM WCF_Outreach__c
            WHERE Contact__c = :one.Id AND Reason__c = :WCF_AppApi.REASON_CALL];
        System.assertEquals(WCF_Outreach.PENDING, o.Status__c);
        System.assert(o.Details__c.contains('About: My class') && o.Details__c.contains('Best time: Evening'), o.Details__c);
        System.assert(o.Log__c.contains('Member, in the WCF app'), o.Log__c);
        System.assertNotEquals(null, o.Token__c, 'staff status links work for it too');

        Map<String, Object> again = ask(one.Id, 'other', 'any');
        System.assertEquals(false, again.get('created'), 'one waiting at a time');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :one.Id AND Reason__c = :WCF_AppApi.REASON_CALL]);
        System.assertEquals(false, call('call', new Map<String, String>{ 'contact' => two.Id }).get('waiting'), 'nobody else\'s request');
        System.assertEquals(null, call('call', new Map<String, String>{ 'contact' => two.Id }).get('phoneEnding'), 'no number on file');

        // Once staff record the call, the member can ask again.
        update new WCF_Outreach__c(Id = [SELECT Id FROM WCF_Outreach__c WHERE Contact__c = :one.Id AND Reason__c = :WCF_AppApi.REASON_CALL].Id, Status__c = WCF_Outreach.CONTACTED);
        System.assertEquals(true, ask(one.Id, 'dog', 'morning').get('created'));

        // It shows in staff work under its own filter.
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/work';
        req.httpMethod = 'GET';
        req.params.put('filter', 'calls');
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(WCF_AppTestRoles.staff('calls', new List<String>{ WCF_AppTestRoles.APP })) { WCF_AppApi.doGet(); }
        List<Object> items = (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString())).get('items');
        System.assertEquals(1, items.size());
        System.assertEquals('resiliency', ((Map<String, Object>) items[0]).get('track'));
        System.assertEquals('Call them back: they asked in the app', ((Map<String, Object>) items[0]).get('nextAction'));
    }

    @IsTest static void askForACallRefusesAnythingElse() {
        Contact one = who('MemberApiOne');
        System.assertEquals(400, ask(one.Id, 'crisis', 'evening').get('_status'), 'fixed choices only');
        System.assertEquals(400, ask(one.Id, 'class', 'midnight').get('_status'));
        for (Map<String, Object> extra : new List<Map<String, Object>>{ new Map<String, Object>{ 'details' => 'x' }, new Map<String, Object>{ 'note' => 5 },
            new Map<String, Object>{ 'note' => 'x'.repeat(WCF_MemberApi.NOTE_MAX + 1) }, new Map<String, Object>{ 'phone' => '555-0100' }, new Map<String, Object>{ 'phone' => 5 } }) {
            Map<String, Object> body = new Map<String, Object>{ 'contact' => one.Id, 'about' => 'class', 'when' => 'any' };
            body.putAll(extra);
            System.assertEquals(400, post('call', body).get('_status'), JSON.serialize(extra).left(60));
        }
        System.assertEquals(400, post('call', null).get('_status'));
        System.assertEquals(400, ask([SELECT Id FROM WCF_Outreach__c LIMIT 1].Id, 'class', 'any').get('_status'), 'wrong kind of record');
        System.assertEquals(404, post('person', new Map<String, Object>{ 'contact' => one.Id }).get('_status'));
        System.assertEquals(400, call('call', null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Outreach__c WHERE Reason__c = :WCF_AppApi.REASON_CALL]);
        Contact gone = who('MemberApiTwin');
        delete gone;
        System.assertEquals(404, ask(gone.Id, 'class', 'any').get('_status'));
        System.assertEquals(404, call('call', new Map<String, String>{ 'contact' => gone.Id }).get('_status'));
    }

    static Map<String, Object> askWith(Id cid, Map<String, Object> more) {
        Map<String, Object> body = new Map<String, Object>{ 'contact' => cid, 'about' => 'class', 'when' => 'any' };
        body.putAll(more);
        return post('call', body);
    }
    static WCF_Outreach__c request(Id cid) {
        return [SELECT Details__c, Log__c, Member_Note__c FROM WCF_Outreach__c WHERE Contact__c = :cid AND Reason__c = :WCF_AppApi.REASON_CALL];
    }

    @IsTest static void theNoteIsKeptApartAndStaffReadItOnThePersonsPage() {
        Contact one = who('MemberApiOne');
        String phrase = 'Well, ' + WCF_Forum.config().phrases[0] + '.';
        Map<String, Object> a = askWith(one.Id, new Map<String, Object>{ 'note' => ' A question about week 3.\nAfter 3 is best. ' });
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(false, a.get('support'));
        System.assert(!JSON.serialize(a).contains('week 3'), 'the note is not sent back');
        WCF_Outreach__c o = request(one.Id);
        System.assertEquals('A question about week 3.\nAfter 3 is best.', o.Member_Note__c);
        System.assert(o.Log__c.contains('Left a note'), o.Log__c);
        System.assert(!(o.Details__c + o.Log__c).contains('week 3'), 'emails, reports and agents read these');

        // A second window: its note is added, the same one sent again is not, and a full box says so.
        System.assertEquals(true, askWith(one.Id, new Map<String, Object>{ 'note' => phrase }).get('support'), 'the writer sees the crisis lines');
        System.assertEquals(false, askWith(one.Id, new Map<String, Object>{ 'note' => 'After 3 is best.' }).get('created'));
        System.assertEquals('A question about week 3.\nAfter 3 is best.\n\n' + phrase, request(one.Id).Member_Note__c);
        update new WCF_Outreach__c(Id = o.Id, Member_Note__c = 'y'.repeat(WCF_MemberApi.NOTES_MAX - 5));
        System.assertEquals('note_full', askWith(one.Id, new Map<String, Object>{ 'note' => 'One more' }).get('error'));
        update new WCF_Outreach__c(Id = o.Id, Member_Note__c = 'A question');

        User staff = WCF_AppTestRoles.staff('callnote', new List<String>{ WCF_AppTestRoles.APP });
        String work, person;
        System.runAs(staff) {
            work = staffGet('work', new Map<String, String>{ 'filter' => 'calls' });
            person = staffGet('person', new Map<String, String>{ 'id' => one.Id });
        }
        System.assert(work.contains('Call them back: read their note first') && !work.contains('A question'), 'a list says there is one, never what it says');
        System.assert(person.contains('"memberNote":"A question"'), person.left(500));
    }
    static String staffGet(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = 'GET';
        for (String k : params.keySet()) req.params.put(k, params.get(k));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppApi.doGet();
        return RestContext.response.responseBody.toString();
    }

    @IsTest static void aMemberAddsAndChangesTheirOwnPhoneNumber() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        update new Contact(Id = one.Id, MobilePhone = null, HomePhone = null, Phone = null, OtherPhone = null);
        // Added while asking for a call.
        System.assertEquals('0143', askWith(one.Id, new Map<String, Object>{ 'phone' => '(352) 555-0143' }).get('phoneEnding'));
        System.assertEquals('(352) 555-0143', [SELECT MobilePhone FROM Contact WHERE Id = :one.Id].MobilePhone);
        System.assert(request(one.Id).Log__c.contains('Updated their phone number'));
        System.assert(!request(one.Id).Log__c.contains('0143'), 'the number stays on the record only');

        // Changed by itself: the old one is kept, and a yes to texts was for that one.
        update new Contact(Id = one.Id, SMS_Consent__c = true, SMS_Consent_Date__c = System.today());
        Map<String, Object> r = post('phone', new Map<String, Object>{ 'contact' => one.Id, 'phone' => '+442079460958' });
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(one.Id), 'waiting' => true, 'askedOn' => r.get('askedOn'), 'phoneEnding' => '0958', '_status' => 200 }, r);
        Contact c = [SELECT MobilePhone, OtherPhone, SMS_Consent__c, SMS_Consent_Date__c FROM Contact WHERE Id = :one.Id];
        System.assertEquals('+442079460958', c.MobilePhone);
        System.assertEquals('(352) 555-0143', c.OtherPhone);
        System.assertEquals(false, c.SMS_Consent__c);
        System.assertEquals(null, c.SMS_Consent_Date__c);

        // The same number written another way changes nothing.
        update new Contact(Id = one.Id, MobilePhone = '352.555.0143', OtherPhone = null, SMS_Consent__c = true);
        System.assertEquals(200, post('phone', new Map<String, Object>{ 'contact' => one.Id, 'phone' => '(352) 555-0143' }).get('_status'));
        c = [SELECT MobilePhone, OtherPhone, SMS_Consent__c FROM Contact WHERE Id = :one.Id];
        System.assertEquals('352.555.0143', c.MobilePhone);
        System.assertEquals(null, c.OtherPhone);
        System.assertEquals(true, c.SMS_Consent__c);

        for (Object bad : new List<Object>{ null, '', '3525550143', '(152) 555-0143', '+1 352 555 0143', 'call me', 5 })
            System.assertEquals(400, post('phone', new Map<String, Object>{ 'contact' => one.Id, 'phone' => bad }).get('_status'), 'refused: ' + bad);
        System.assertEquals(400, post('phone', new Map<String, Object>{ 'contact' => one.Id, 'phone' => '(352) 555-0143', 'id' => two.Id }).get('_status'));
        System.assertEquals(null, [SELECT MobilePhone FROM Contact WHERE Id = :two.Id].MobilePhone, 'nobody else\'s record');
        Contact gone = new Contact(FirstName = 'Zed', LastName = 'MemberApiGone', Email = 'zz.member.gone@example.com');
        insert gone;
        delete gone;
        System.assertEquals(404, post('phone', new Map<String, Object>{ 'contact' => gone.Id, 'phone' => '(352) 555-0143' }).get('_status'));
    }

    // =========================== session ratings ===========================
    static final String RATER_ONE = 'a'.repeat(64), RATER_TWO = 'b'.repeat(64);
    static Map<String, Object> rate(Id cid, String rater, Integer week, Integer rating) {
        return post('rate', new Map<String, Object>{ 'contact' => cid, 'rater' => rater, 'week' => week, 'rating' => rating });
    }

    @IsTest static void ratingsAreAnonymousOncePerSessionAndOnlyAfterIt() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        Cohort__c c = cohort('Member Api Ratings', 'Active', WCF_AppApi.todayEt().addDays(-3));
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = two.Id, Cohort__c = c.Id, Status__c = 'Active')
        };
        Map<String, Object> r = rate(one.Id, RATER_ONE, 1, 4);
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(one.Id), 'week' => 1, 'rating' => 4, '_status' => 200 }, r);
        System.assertEquals(200, rate(one.Id, RATER_ONE, 1, 5).get('_status'), 'tapping again changes it');
        System.assertEquals(200, rate(two.Id, RATER_TWO, 1, 2).get('_status'));
        List<Session_Feedback__c> fs = [SELECT Week__c, Overall_Rating__c, Cohort__c, Rater_Key__c, Submission_Date__c FROM Session_Feedback__c ORDER BY Overall_Rating__c];
        System.assertEquals(2, fs.size(), 'one per session per member');
        System.assertEquals(2, fs[0].Overall_Rating__c);
        System.assertEquals(5, fs[1].Overall_Rating__c);
        System.assertEquals(c.Id, fs[1].Cohort__c);
        System.assertEquals(1, WCF_MemberApi.weekNumber(fs[1].Week__c), 'the same week labels as the feedback form');
        System.assertNotEquals(null, fs[1].Submission_Date__c);
        System.assert(!JSON.serialize(fs).contains(one.Id) && !JSON.serialize(fs).contains(two.Id), 'never says who');

        List<Object> mine = (List<Object>) call('class', new Map<String, String>{ 'contact' => one.Id, 'rater' => RATER_ONE }).get('ratings');
        System.assertEquals(new List<Object>{ new Map<String, Object>{ 'week' => 1, 'rating' => 5 } }, mine);
        System.assertEquals(0, ((List<Object>) call('class', new Map<String, String>{ 'contact' => one.Id }).get('ratings')).size(), 'no key, no ratings');
        System.assertEquals(400, call('class', new Map<String, String>{ 'contact' => one.Id, 'rater' => 'nope' }).get('_status'));

        System.assertEquals('not_yet', rate(one.Id, RATER_ONE, 2, 3).get('error'), 'week 2 is still to come');
        System.assertEquals(400, rate(one.Id, RATER_ONE, 1, 6).get('_status'));
        System.assertEquals(400, rate(one.Id, RATER_ONE, 0, 3).get('_status'));
        System.assertEquals(400, rate(one.Id, 'short', 1, 3).get('_status'));
        System.assertEquals(400, post('rate', new Map<String, Object>{ 'contact' => one.Id, 'rater' => RATER_ONE, 'week' => '1', 'rating' => 3 }).get('_status'));
        System.assertEquals('no_class', rate(who('MemberApiTwin').Id, RATER_TWO, 1, 3).get('error'));
    }

    @IsTest static void ratingsCloseAWeekAfterTheSession() {
        Contact one = who('MemberApiOne');
        Cohort__c c = cohort('Member Api Old Ratings', 'Active', WCF_AppApi.todayEt().addDays(-30));
        insert c;
        insert new Program_Enrollment__c(Contact__c = one.Id, Cohort__c = c.Id, Status__c = 'Active');
        System.assertEquals('too_late', rate(one.Id, RATER_ONE, 1, 4).get('error'));
        System.assertEquals('too_late', rate(one.Id, RATER_ONE, 4, 4).get('error'), 'nine days ago');
        System.assertEquals(200, rate(one.Id, RATER_ONE, 5, 4).get('_status'), 'two days ago');
    }

    @IsTest static void weekLabels() {
        System.assertEquals(3, WCF_MemberApi.weekNumber('Week 3 - Values Based Goals'));
        System.assertEquals(null, WCF_MemberApi.weekNumber('Weekly'));
        System.assertEquals(null, WCF_MemberApi.weekNumber(null));
        System.assertEquals(7, WCF_MemberApi.weekLabels().size(), 'Form 18 has seven weeks');
    }
}
