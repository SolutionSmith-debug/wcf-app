@IsTest
private class WCF_AppAttendanceTest {
    static final String SECRET = 'MY PRIVATE WORKSHEET ANSWER';
    static final String TOKEN = 'abcdefabcdefabcdefabcdefabcdef12';

    // Runs as a staff member with app sign-in and the Resiliency track's own permission set, which carries attendance.
    static User staffUser;
    static User staff() { if (staffUser == null) staffUser = WCF_AppTestRoles.staff('att', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Track_Resiliency' }); return staffUser; }

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }
    static Id enrollmentOf(String last) { return [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = :last LIMIT 1].Id; }

    static Cohort__c cohort(String name, Date first) {
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Active', Start_Date__c = first, Capacity__c = 12,
            Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90);
        c.Session_1_Date__c = first; c.Session_2_Date__c = first.addDays(7); c.Session_3_Date__c = first.addDays(14);
        c.Session_4_Date__c = first.addDays(21); c.Session_5_Date__c = first.addDays(28); c.Session_6_Date__c = first.addDays(35);
        c.Session_7_Date__c = first.addDays(42);
        return c;
    }

    static Date etToday() { return WCF_AppApi.todayEt(); }

    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'AttAlways'), new Contact(FirstName = 'Bo', LastName = 'AttMadeUp'),
            new Contact(FirstName = 'Cy', LastName = 'AttMissed'), new Contact(FirstName = 'Di', LastName = 'AttMoved'),
            new Contact(FirstName = 'Ed', LastName = 'AttQuiet')
        };
        // Week 1 two weeks ago, Week 2 last week, Week 3 tonight.
        Cohort__c c = cohort('Attendance Test Cohort', etToday().addDays(-14));
        Cohort__c quiet = cohort('Attendance Quiet Cohort', etToday().addDays(-14));
        insert new List<Cohort__c>{ c, quiet };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = who('AttAlways').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('AttMadeUp').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('AttMissed').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('AttMoved').Id, Cohort__c = c.Id, Status__c = 'Withdrawn'),
            new Program_Enrollment__c(Contact__c = who('AttQuiet').Id, Cohort__c = quiet.Id, Status__c = 'Active')
        };
        Date w1 = c.Session_1_Date__c, w2 = c.Session_2_Date__c, w3 = c.Session_3_Date__c;
        DateTime nextWeek = System.now().addDays(6);
        insert new List<Attendance__c>{
            new Attendance__c(Enrollment__c = enrollmentOf('AttAlways'), Session_Date__c = w1, Present__c = true, Minutes_Attended__c = 88, Source__c = 'Zoom'),
            new Attendance__c(Enrollment__c = enrollmentOf('AttAlways'), Session_Date__c = w2, Present__c = true, Minutes_Attended__c = 90, Source__c = 'Zoom'),
            new Attendance__c(Enrollment__c = enrollmentOf('AttAlways'), Session_Date__c = w3, Present__c = true, Minutes_Attended__c = 50, Source__c = 'Zoom'),
            // An unscheduled night (the class met on a Monday the schedule skips).
            new Attendance__c(Enrollment__c = enrollmentOf('AttAlways'), Session_Date__c = w1.addDays(3), Present__c = true, Minutes_Attended__c = 80, Source__c = 'Zoom'),
            // Missed Week 1, made it up; joined 20 minutes of Week 2, make-up open (link sent, half watched).
            new Attendance__c(Enrollment__c = enrollmentOf('AttMadeUp'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12),
                Makeup_Watched_Pct__c = 95, Makeup_Completed__c = System.now().addDays(-8), Makeup_Outcome__c = 'Completed',
                Makeup_Token__c = TOKEN, Makeup_Worksheet__c = SECRET),
            new Attendance__c(Enrollment__c = enrollmentOf('AttMadeUp'), Session_Date__c = w2, Present__c = false, Minutes_Attended__c = 20, Source__c = 'Zoom',
                Makeup_Due__c = nextWeek, Makeup_Link_Sent__c = System.now().addDays(-1), Makeup_Watched_Pct__c = 50),
            // Missed both; Week 1 make-up past due, Week 2 still waiting for the recording.
            new Attendance__c(Enrollment__c = enrollmentOf('AttMissed'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12)),
            new Attendance__c(Enrollment__c = enrollmentOf('AttMissed'), Session_Date__c = w2, Present__c = false, Minutes_Attended__c = 0, Makeup_Due__c = nextWeek),
            // Moved to the next cohort after the Week 1 deadline.
            new Attendance__c(Enrollment__c = enrollmentOf('AttMoved'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12),
                Makeup_Outcome__c = 'Moved to next cohort')
        };
        insert new List<Makeup_Video__c>{
            new Makeup_Video__c(Name = 'Week 1', Cohort__c = c.Id, Week__c = 1, Session_Date__c = w1, Video_Url__c = 'https://example.org/week1.mp4',
                Approved__c = true, Links_Sent__c = System.now().addDays(-12)),
            new Makeup_Video__c(Name = 'Week 2', Cohort__c = c.Id, Week__c = 2, Session_Date__c = w2, Video_Url__c = 'https://example.org/week2.mp4')
        };
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/attendance/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(staff()) { WCF_AppAttendance.doGet(); }
        String body = RestContext.response.responseBody.toString();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(body);
        out.put('_status', RestContext.response.statusCode);
        out.put('_raw', body);
        return out;
    }
    static Map<String, Object> forCohort(String name) {
        return call('cohort', new Map<String, String>{ 'id' => [SELECT Id FROM Cohort__c WHERE Name = :name].Id });
    }
    static Map<String, Object> person(Map<String, Object> b, String name) {
        for (Object o : (List<Object>) ((Map<String, Object>) b.get('people')).get('rows')) {
            Map<String, Object> r = (Map<String, Object>) o;
            if (r.get('name') == name) return r;
        }
        return null;
    }
    static Map<String, Object> cell(Map<String, Object> p, Integer week) { return (Map<String, Object>) ((List<Object>) p.get('cells'))[week - 1]; }
    static Map<String, Object> session(Map<String, Object> b, Integer week) { return (Map<String, Object>) ((List<Object>) b.get('sessions'))[week - 1]; }
    static Object makeupState(Map<String, Object> p, Integer week) { return ((Map<String, Object>) cell(p, week).get('makeup')).get('state'); }

    @IsTest static void showsEachNightAndEachMakeUp() {
        Map<String, Object> b = forCohort('Attendance Test Cohort');
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(45, b.get('thresholdMinutes'));
        System.assertEquals(String.valueOf(etToday()), ((Map<String, Object>) b.get('attendance')).get('lastZoomOn'));

        Map<String, Object> ava = person(b, 'Ava AttAlways');
        System.assertEquals('present', cell(ava, 1).get('state'));
        System.assertEquals(88, cell(ava, 1).get('minutes'));
        System.assertEquals('present', cell(ava, 3).get('state'), 'tonight, already there');
        System.assertEquals('upcoming', cell(ava, 4).get('state'));
        System.assertEquals(3, ava.get('attended'));
        System.assertEquals(0, ava.get('missed'));

        Map<String, Object> bo = person(b, 'Bo AttMadeUp');
        System.assertEquals('absent', cell(bo, 1).get('state'));
        System.assertEquals('done', makeupState(bo, 1));
        System.assertEquals('partial', cell(bo, 2).get('state'));
        System.assertEquals(20, cell(bo, 2).get('minutes'));
        Map<String, Object> open = (Map<String, Object>) cell(bo, 2).get('makeup');
        System.assertEquals('open', open.get('state'));
        System.assertEquals(50, open.get('watched'));
        System.assertEquals(true, open.get('linkSent'));
        System.assertEquals('today', cell(bo, 3).get('state'), 'not there yet tonight is not "missed"');
        System.assertEquals(1, bo.get('madeUp'));
        System.assertEquals(1, bo.get('missed'));

        Map<String, Object> cy = person(b, 'Cy AttMissed');
        System.assertEquals('overdue', makeupState(cy, 1));
        System.assertEquals(true, ((Map<String, Object>) cell(cy, 1).get('makeup')).get('required'));
        System.assertEquals('waiting', makeupState(cy, 2));
        System.assertEquals(2, cy.get('missed'));

        Map<String, Object> di = person(b, 'Di AttMoved');
        System.assertEquals('Withdrawn', di.get('status'));
        System.assertEquals('moved', makeupState(di, 1));
        System.assertEquals('absent', cell(di, 2).get('state'), 'Week 2 had attendance, and nothing for this person');

        Map<String, Object> s1 = session(b, 1), s2 = session(b, 2);
        System.assertEquals('past', s1.get('when'));
        System.assertEquals(1, s1.get('present'));
        System.assertEquals(2, s1.get('absent'), 'withdrawn people are not counted');
        System.assertEquals(1, s2.get('partial'));
        System.assertEquals('sent', s1.get('recording'));
        System.assertEquals('waiting', s2.get('recording'));
        System.assertEquals('none', session(b, 3).get('recording'));
        System.assertEquals(null, session(b, 7).get('recording'), 'Week 7 has no make-up');

        List<Object> extra = (List<Object>) b.get('offSchedule');
        System.assertEquals(1, extra.size());
        System.assertEquals(1, ((Map<String, Object>) extra[0]).get('present'));
    }

    @IsTest static void neverSendsAnswersLinksOrRecordings() {
        String raw = (String) forCohort('Attendance Test Cohort').get('_raw');
        System.assert(!raw.contains(SECRET), 'worksheet answers never leave Salesforce');
        System.assert(!raw.contains(TOKEN), 'the personal make-up link never leaves Salesforce');
        System.assert(!raw.contains('week1.mp4'), 'nor the address of a recording whose links are out');
        System.assert(raw.contains('week2.mp4'), 'only the one still waiting on this person, who may approve it');
        System.assert(!raw.containsIgnoreCase('outcome'), 'outcome wording is mapped to a fixed state');
    }

    @IsTest static void aSilentFeedIsNoDataNotMissed() {
        Map<String, Object> b = forCohort('Attendance Quiet Cohort');
        Map<String, Object> ed = person(b, 'Ed AttQuiet');
        System.assertEquals('no_data', cell(ed, 1).get('state'));
        System.assertEquals('no_data', cell(ed, 2).get('state'));
        System.assertEquals(0, ed.get('missed'));
        System.assertEquals(2, ed.get('unknown'));
        System.assertEquals(false, session(b, 1).get('recorded'));
        System.assertEquals(null, ((Map<String, Object>) b.get('attendance')).get('lastZoomOn'));
    }

    @IsTest static void refusesAnythingElse() {
        Id cid = [SELECT Id FROM Cohort__c WHERE Name = 'Attendance Test Cohort'].Id;
        System.assertEquals(404, call('everyone', new Map<String, String>{ 'id' => cid }).get('_status'));
        System.assertEquals(400, call('cohort', null).get('_status'));
        System.assertEquals(400, call('cohort', new Map<String, String>{ 'id' => 'not-an-id' }).get('_status'));
        System.assertEquals(400, call('cohort', new Map<String, String>{ 'id' => who('AttAlways').Id }).get('_status'), 'a Contact Id is not a cohort');
        System.assertEquals(400, call('cohort', new Map<String, String>{ 'id' => cid, 'contact' => who('AttAlways').Id }).get('_status'));
        Cohort__c gone = cohort('Attendance Gone Cohort', etToday());
        insert gone;
        delete gone;
        System.assertEquals(404, call('cohort', new Map<String, String>{ 'id' => gone.Id }).get('_status'));
    }

    static Map<String, Object> post(User u, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/attendance/recording';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { WCF_AppAttendance.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Makeup_Video__c video(String name) { return [SELECT Id, Approved__c, Approved_At__c FROM Makeup_Video__c WHERE Name = :name]; }

    @IsTest static void theResiliencyTrackApprovesARecording() {
        User u = WCF_AppTestRoles.onTrack('resmgr', 'WCF_Resiliency_Track');
        Id week2 = video('Week 2').Id;
        System.assertEquals(200, post(u, new Map<String, Object>{ 'id' => week2, 'approved' => true }).get('_status'));
        System.assert(video('Week 2').Approved__c && video('Week 2').Approved_At__c != null);
        System.assertEquals(200, post(u, new Map<String, Object>{ 'id' => week2, 'approved' => false }).get('_status'), 'taken back before any link went out');
        System.assert(!video('Week 2').Approved__c);
        // Week 1's links are out: too late to take back.
        System.assertEquals('links_sent', post(u, new Map<String, Object>{ 'id' => video('Week 1').Id, 'approved' => false }).get('error'));
        for (Object bad : new List<Object>{ new Map<String, Object>{ 'id' => week2 }, new Map<String, Object>{ 'id' => week2, 'approved' => 'true' },
                new Map<String, Object>{ 'id' => who('AttAlways').Id, 'approved' => true }, new Map<String, Object>{ 'id' => week2, 'approved' => true, 'url' => 'x' }, 'x' })
            System.assertEquals(400, post(u, bad).get('_status'), JSON.serialize(bad));
    }

    @IsTest static void appSignInAloneOpensNeitherAttendanceNorRecordings() {
        User plain = WCF_AppTestRoles.account('onlyapp', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP });
        User k9 = WCF_AppTestRoles.onTrack('k9mgr', 'WCF_Canine_Track'), people = WCF_AppTestRoles.onTrack('crmgr', 'WCF_Community_Track');
        for (User u : new List<User>{ plain, k9, people }) {
            staffUser = u;
            System.assertEquals(403, call('cohort', new Map<String, String>{ 'id' => [SELECT Id FROM Cohort__c WHERE Name = 'Attendance Test Cohort'].Id }).get('_status'));
            System.assertEquals(403, post(u, new Map<String, Object>{ 'id' => video('Week 2').Id, 'approved' => true }).get('_status'));
            System.runAs(u) {
                System.assert(!Schema.SObjectType.Attendance__c.isAccessible(), 'who came to class');
                System.assert(!Schema.SObjectType.Makeup_Video__c.isAccessible(), 'class recordings');
            }
        }
        System.assert(!video('Week 2').Approved__c);
    }

    @IsTest static void makeUpStates() {
        DateTime now = System.now();
        Attendance__c a = new Attendance__c(Makeup_Due__c = now.addDays(1));
        System.assertEquals('waiting', WCF_AppAttendance.makeupOf(a, now).get('state'));
        a.Makeup_Link_Sent__c = now.addHours(-1);
        System.assertEquals('open', WCF_AppAttendance.makeupOf(a, now).get('state'));
        a.Makeup_Outcome__c = 'Kept: Keep In Cohort';
        System.assertEquals('kept', WCF_AppAttendance.makeupOf(a, now).get('state'));
        a.Makeup_Outcome__c = 'Not penalized: link sent less than 48 hours before due';
        System.assertEquals('excused', WCF_AppAttendance.makeupOf(a, now).get('state'));
        a.Makeup_Outcome__c = 'Dropped: second missed cohort';
        System.assertEquals('dropped', WCF_AppAttendance.makeupOf(a, now).get('state'));
        a.Makeup_Outcome__c = null;
        a.Makeup_Watched_Pct__c = 140;
        System.assertEquals(100, WCF_AppAttendance.makeupOf(a, now).get('watched'));
        System.assertEquals('cohort', WCF_AppAttendance.route('/services/apexrest/wcfapp/v1/attendance/cohort/?id=x'));
    }
}
