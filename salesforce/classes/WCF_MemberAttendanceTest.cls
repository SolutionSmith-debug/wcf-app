@IsTest
private class WCF_MemberAttendanceTest {
    static final String SECRET = 'MY PRIVATE WORKSHEET ANSWER';
    static final String TOKEN = 'abcdefabcdefabcdefabcdefabcdef12';

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }
    static Id enrollmentOf(String last) { return [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = :last LIMIT 1].Id; }

    /** Inserted Active (never Completed) so no certificate automation starts in the test. */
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
            new Contact(FirstName = 'Ava', LastName = 'MyAttAlways'), new Contact(FirstName = 'Bo', LastName = 'MyAttMadeUp'),
            new Contact(FirstName = 'Cy', LastName = 'MyAttMissed'), new Contact(FirstName = 'Di', LastName = 'MyAttMoved'),
            new Contact(FirstName = 'Ed', LastName = 'MyAttQuiet'), new Contact(FirstName = 'Flo', LastName = 'MyAttOneNight'),
            new Contact(FirstName = 'Gus', LastName = 'MyAttSilent'), new Contact(FirstName = 'Hal', LastName = 'MyAttFinished'),
            new Contact(FirstName = 'Ida', LastName = 'MyAttNoClass')
        };
        // Week 1 two weeks ago, Week 2 last week, Week 3 tonight.
        Cohort__c c = cohort('My Attendance Test Cohort', etToday().addDays(-14));
        // Zoom sent something for Week 1 only.
        Cohort__c quiet = cohort('My Attendance Quiet Cohort', etToday().addDays(-14));
        // Nothing ever arrived.
        Cohort__c silent = cohort('My Attendance Silent Cohort', etToday().addDays(-14));
        // All seven weeks are over (its one enrollment is marked Completed).
        Cohort__c old = cohort('My Attendance Old Cohort', etToday().addDays(-49));
        insert new List<Cohort__c>{ c, quiet, silent, old };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = who('MyAttAlways').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttMadeUp').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttMissed').Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttMoved').Id, Cohort__c = c.Id, Status__c = 'Withdrawn'),
            new Program_Enrollment__c(Contact__c = who('MyAttQuiet').Id, Cohort__c = quiet.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttOneNight').Id, Cohort__c = quiet.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttSilent').Id, Cohort__c = silent.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('MyAttFinished').Id, Cohort__c = old.Id, Status__c = 'Completed')
        };
        Date w1 = c.Session_1_Date__c, w2 = c.Session_2_Date__c, w3 = c.Session_3_Date__c;
        DateTime nextWeek = System.now().addDays(6);
        insert new List<Attendance__c>{
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttAlways'), Session_Date__c = w1, Present__c = true, Minutes_Attended__c = 88, Source__c = 'Zoom'),
            // The same night twice: a Zoom row under the line and a roll-call row. Counts once, as there.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttAlways'), Session_Date__c = w2, Present__c = false, Minutes_Attended__c = 12, Source__c = 'Zoom'),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttAlways'), Session_Date__c = w2, Present__c = true, Source__c = 'Roll-call'),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttAlways'), Session_Date__c = w3, Present__c = true, Minutes_Attended__c = 50, Source__c = 'Zoom'),
            // An unscheduled night: not one of the seven sessions, so never listed.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttAlways'), Session_Date__c = w1.addDays(3), Present__c = true, Minutes_Attended__c = 80, Source__c = 'Zoom'),
            // Missed Week 1, made it up; joined 20 minutes of Week 2, make-up open (link sent, half watched).
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttMadeUp'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12),
                Makeup_Watched_Pct__c = 95, Makeup_Completed__c = System.now().addDays(-8), Makeup_Outcome__c = 'Completed',
                Makeup_Token__c = TOKEN, Makeup_Worksheet__c = SECRET),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttMadeUp'), Session_Date__c = w2, Present__c = false, Minutes_Attended__c = 20, Source__c = 'Zoom',
                Makeup_Due__c = nextWeek, Makeup_Link_Sent__c = System.now().addDays(-1), Makeup_Watched_Pct__c = 50,
                Makeup_Token__c = 'fedcbafedcbafedcbafedcbafedcba98'),
            // Missed both: staff kept them in the class after the Week 1 deadline; Week 2's recording isn't out yet.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttMissed'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12),
                Makeup_Outcome__c = 'Kept: Keep In Cohort'),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttMissed'), Session_Date__c = w2, Present__c = false, Minutes_Attended__c = 0, Makeup_Due__c = nextWeek),
            // Moved to the next cohort after the Week 1 deadline.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttMoved'), Session_Date__c = w1, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Required__c = true, Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12),
                Makeup_Outcome__c = 'Moved to next cohort'),
            // The quiet class: one person was there in Week 1, and nothing arrived for Week 2.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttOneNight'), Session_Date__c = quiet.Session_1_Date__c, Present__c = true, Minutes_Attended__c = 90, Source__c = 'Zoom'),
            // The finished class: there for Week 1; a Week 6 make-up that was never done; a stray make-up on Week 7.
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttFinished'), Session_Date__c = old.Session_1_Date__c, Present__c = true, Minutes_Attended__c = 90, Source__c = 'Zoom'),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttFinished'), Session_Date__c = old.Session_6_Date__c, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Due__c = System.now().addDays(-7), Makeup_Link_Sent__c = System.now().addDays(-12)),
            new Attendance__c(Enrollment__c = enrollmentOf('MyAttFinished'), Session_Date__c = old.Session_7_Date__c, Present__c = false, Minutes_Attended__c = 0,
                Makeup_Due__c = nextWeek, Makeup_Link_Sent__c = System.now().addDays(-1))
        };
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/attendance/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberAttendance.doGet();
        String body = RestContext.response.responseBody.toString();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(body);
        out.put('_status', RestContext.response.statusCode);
        out.put('_raw', body);
        return out;
    }
    static Map<String, Object> forPerson(String last) {
        return call('mine', new Map<String, String>{ 'contact' => who(last).Id });
    }
    static List<Object> sessions(Map<String, Object> b) { return (List<Object>) b.get('sessions'); }
    static Map<String, Object> week(Map<String, Object> b, Integer n) {
        for (Object o : sessions(b)) {
            Map<String, Object> s = (Map<String, Object>) o;
            if (s.get('week') == n) return s;
        }
        return null;
    }
    static Map<String, Object> makeup(Map<String, Object> b, Integer n) { return (Map<String, Object>) week(b, n).get('makeup'); }

    @IsTest static void showsTheirOwnNightsAndMakeUps() {
        Map<String, Object> ava = forPerson('MyAttAlways');
        System.assertEquals(200, ava.get('_status'));
        System.assertEquals(who('MyAttAlways').Id, ava.get('contactId'));
        System.assertEquals(true, ava.get('inClass'));
        System.assertEquals(3, sessions(ava).size(), 'the three sessions so far, and not the unscheduled night');
        System.assertEquals('present', week(ava, 1).get('state'));
        System.assertEquals(String.valueOf(etToday().addDays(-14)), week(ava, 1).get('date'));
        System.assertEquals('present', week(ava, 2).get('state'), 'two rows for one night count once, as there');
        System.assertEquals('present', week(ava, 3).get('state'), 'tonight, already there');
        System.assertEquals(null, week(ava, 1).get('makeup'));
        System.assertEquals(null, week(ava, 4), 'a session still to come is never listed');

        Map<String, Object> bo = forPerson('MyAttMadeUp');
        System.assertEquals(2, sessions(bo).size(), 'tonight is left out until they are there: not there yet is not "missed"');
        System.assertEquals('absent', week(bo, 1).get('state'));
        System.assertEquals('done', makeup(bo, 1).get('state'));
        System.assertEquals(System.now().addDays(-8).format('yyyy-MM-dd', 'America/New_York'), makeup(bo, 1).get('completedOn'));
        System.assertEquals(null, makeup(bo, 1).get('due'), 'a finished make-up has no due time to show');
        System.assertEquals(false, makeup(bo, 1).get('required'));
        System.assertEquals('partial', week(bo, 2).get('state'));
        Map<String, Object> open = makeup(bo, 2);
        System.assertEquals('open', open.get('state'));
        System.assertEquals(50, open.get('watched'));
        System.assertEquals(90, open.get('needed'));
        System.assertEquals(false, open.get('required'));
        System.assert(Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z', (String) open.get('due')), 'due as a time: ' + open.get('due'));

        Map<String, Object> cy = forPerson('MyAttMissed');
        System.assertEquals('absent', week(cy, 1).get('state'));
        System.assertEquals('closed', makeup(cy, 1).get('state'), 'whatever staff decided reads "closed"');
        System.assertEquals(false, makeup(cy, 1).get('required'));
        System.assertEquals('coming', makeup(cy, 2).get('state'), 'the recording is not out yet');
        System.assert(makeup(cy, 2).get('due') != null);
    }

    @IsTest static void neverSendsAnyoneElseOrTheDetailBehindIt() {
        for (String last : new List<String>{ 'MyAttAlways', 'MyAttMadeUp', 'MyAttMissed' }) {
            String raw = (String) forPerson(last).get('_raw');
            System.assert(!raw.contains(SECRET), 'worksheet answers never leave Salesforce');
            System.assert(!raw.contains(TOKEN) && !raw.contains('fedcba'), 'nor the personal make-up link');
            System.assert(!raw.containsIgnoreCase('outcome') && !raw.contains('Kept') && !raw.contains('Keep In Cohort'), 'nor what was decided: ' + raw);
            System.assert(!raw.containsIgnoreCase('minutes'), 'nor minutes: ' + raw);
            for (Contact other : [SELECT Id, FirstName, LastName FROM Contact WHERE LastName LIKE 'MyAtt%' AND LastName != :last]) {
                System.assert(!raw.contains(other.Id) && !raw.contains(String.valueOf(other.Id).left(15)), 'no one else by Id');
                System.assert(!raw.contains(other.LastName), 'no one else by name');
            }
            for (Program_Enrollment__c pe : [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName LIKE 'MyAtt%'])
                System.assert(!raw.contains(String.valueOf(pe.Id).left(15)), 'no enrollment Id');
            for (Cohort__c c : [SELECT Id FROM Cohort__c WHERE Name LIKE 'My Attendance%'])
                System.assert(!raw.contains(String.valueOf(c.Id).left(15)), 'no cohort Id');
        }
    }

    @IsTest static void aNightWithNoRecordIsNeverMissed() {
        // Zoom sent something for Week 1 (someone else was there) and nothing for Week 2.
        Map<String, Object> ed = forPerson('MyAttQuiet');
        System.assertEquals(2, sessions(ed).size());
        System.assertEquals('absent', week(ed, 1).get('state'), 'the class has a record for that night, and they are not on it');
        System.assertEquals(null, week(ed, 1).get('makeup'), 'no make-up row yet');
        System.assertEquals('no_data', week(ed, 2).get('state'), 'nothing arrived for anyone: not "missed"');

        Map<String, Object> gus = forPerson('MyAttSilent');
        System.assertEquals(2, sessions(gus).size());
        for (Object o : sessions(gus)) System.assertEquals('no_data', ((Map<String, Object>) o).get('state'));
        System.assert(!((String) gus.get('_raw')).contains('absent'));
    }

    @IsTest static void aFinishedClassAndWeekSeven() {
        Map<String, Object> hal = forPerson('MyAttFinished');
        System.assertEquals(7, sessions(hal).size());
        System.assertEquals('present', week(hal, 1).get('state'));
        System.assertEquals('no_data', week(hal, 2).get('state'));
        System.assertEquals('absent', week(hal, 6).get('state'));
        System.assertEquals('closed', makeup(hal, 6).get('state'));
        System.assertEquals('absent', week(hal, 7).get('state'));
        System.assertEquals(null, week(hal, 7).get('makeup'), 'Week 7 has no make-up');
    }

    @IsTest static void noClassShowsNothing() {
        // A withdrawn enrollment is never shown, so neither is what happened in it.
        Map<String, Object> di = forPerson('MyAttMoved');
        System.assertEquals(200, di.get('_status'));
        System.assertEquals(false, di.get('inClass'));
        System.assertEquals(0, sessions(di).size());
        System.assert(!((String) di.get('_raw')).contains('Moved'));
        Map<String, Object> ida = forPerson('MyAttNoClass');
        System.assertEquals(false, ida.get('inClass'));
        System.assertEquals(0, sessions(ida).size());
    }

    @IsTest static void anOpenClassComesBeforeAFinishedOne() {
        // The rule of WCF_MemberApi.current: someone who finished an earlier class and is in a new one sees the new one.
        Id old = [SELECT Id FROM Cohort__c WHERE Name = 'My Attendance Old Cohort'].Id;
        insert new Program_Enrollment__c(Contact__c = who('MyAttAlways').Id, Cohort__c = old, Status__c = 'Completed');
        System.assertEquals(3, sessions(forPerson('MyAttAlways')).size());
        System.assertEquals(enrollmentOf('MyAttFinished'), WCF_MemberAttendance.current(who('MyAttFinished').Id).Id);
        System.assertEquals(null, WCF_MemberAttendance.current(who('MyAttMoved').Id));
    }

    @IsTest static void refusesAnythingElse() {
        Id ava = who('MyAttAlways').Id;
        System.assertEquals(404, call('everyone', new Map<String, String>{ 'contact' => ava }).get('_status'));
        System.assertEquals(404, call('cohort', new Map<String, String>{ 'contact' => ava }).get('_status'));
        System.assertEquals(400, call('mine', null).get('_status'));
        System.assertEquals(400, call('mine', new Map<String, String>{ 'contact' => 'not-an-id' }).get('_status'));
        System.assertEquals(400, call('mine', new Map<String, String>{ 'contact' => enrollmentOf('MyAttAlways') }).get('_status'), 'an enrollment Id is not a Contact');
        System.assertEquals(400, call('mine', new Map<String, String>{ 'contact' => ava, 'cohort' => 'x' }).get('_status'));
        System.assertEquals(400, call('mine', new Map<String, String>{ 'contact' => ava, 'other' => who('MyAttMadeUp').Id }).get('_status'));
        Contact gone = new Contact(FirstName = 'Gone', LastName = 'MyAttGone');
        insert gone;
        delete gone;
        System.assertEquals(404, call('mine', new Map<String, String>{ 'contact' => gone.Id }).get('_status'));
        System.assertEquals('mine', WCF_MemberAttendance.route('/services/apexrest/wcfmember/v1/attendance/Mine/?x=1'));
        System.assertEquals('', WCF_MemberAttendance.route(null));
    }

    @IsTest static void makeUpStates() {
        DateTime now = System.now();
        Attendance__c a = new Attendance__c(Makeup_Due__c = now.addDays(1), Makeup_Required__c = true);
        Map<String, Object> m = WCF_MemberAttendance.makeupOf(a, true, now);
        System.assertEquals('coming', m.get('state'));
        System.assertEquals(true, m.get('required'));
        System.assertEquals(null, m.get('watched'));
        a.Makeup_Link_Sent__c = now.addHours(-1);
        a.Makeup_Watched_Pct__c = 140;
        m = WCF_MemberAttendance.makeupOf(a, true, now);
        System.assertEquals('open', m.get('state'));
        System.assertEquals(100, m.get('watched'));
        System.assertEquals(WCF_AppApi.iso(a.Makeup_Due__c), m.get('due'));
        // The make-up page opens only for someone still seated in the class.
        System.assertEquals('closed', WCF_MemberAttendance.makeupOf(a, false, now).get('state'));
        for (String outcome : new List<String>{ 'Kept: Keep In Cohort', 'Not penalized: link sent less than 48 hours before due',
                'Dropped: second missed cohort', 'Moved to next cohort', 'Something new' }) {
            a.Makeup_Outcome__c = outcome;
            m = WCF_MemberAttendance.makeupOf(a, true, now);
            System.assertEquals('closed', m.get('state'), outcome);
            System.assertEquals(false, m.get('required'));
            System.assertEquals(null, m.get('due'));
            System.assertEquals(null, m.get('watched'));
        }
        a.Makeup_Outcome__c = null;
        a.Makeup_Due__c = now.addMinutes(-1);
        System.assertEquals('closed', WCF_MemberAttendance.makeupOf(a, true, now).get('state'), 'past due');
        a.Makeup_Completed__c = now.addDays(-2);
        a.Makeup_Outcome__c = 'Completed';
        m = WCF_MemberAttendance.makeupOf(a, true, now);
        System.assertEquals('done', m.get('state'));
        System.assertEquals(now.addDays(-2).format('yyyy-MM-dd', 'America/New_York'), m.get('completedOn'));
    }
}
