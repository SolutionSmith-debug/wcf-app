@IsTest
private class WCF_AppClassSetupTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };
    static final Date TODAY_ET = WCF_AppApi.todayEt();

    static Map<String, Object> call(String verb, String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/class-setup/' + path.substringBefore('?');
        if (path.contains('?id=')) req.params.put('id', path.substringAfter('?id='));
        req.httpMethod = verb;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (verb == 'GET') WCF_AppClassSetup.doGet(); else WCF_AppClassSetup.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static void says(Integer status, String code, Map<String, Object> a) { System.assertEquals(status + ' ' + code, a.get('_status') + ' ' + a.get('error'), JSON.serialize(a)); }
    static Map<String, Object> good(Map<String, Object> a) {
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        return (Map<String, Object>) a.get('cohort');
    }
    static List<Object> weekly(Date first) {
        List<Object> out = new List<Object>();
        for (Integer i = 0; i < 7; i++) out.add(String.valueOf(first.addDays(7 * i)));
        return out;
    }
    static Map<String, Object> fresh(String name, Date first) {
        return new Map<String, Object>{ 'name' => name, 'type' => 'Veteran', 'capacity' => 2, 'teacher' => null, 'dates' => weekly(first), 'time' => '19:00', 'minutes' => 90 };
    }
    static Map<String, Object> but(Map<String, Object> b, String key, Object v) { Map<String, Object> out = b.clone(); out.put(key, v); return out; }
    static Map<String, Object> step(Map<String, Object> k, Map<String, Object> more) {
        Map<String, Object> out = new Map<String, Object>{ 'cohort' => k.get('id'), 'stamp' => k.get('stamp') };
        out.putAll(more);
        return out;
    }
    static Cohort__c existing(String name, String status, Date first) {
        Cohort__c c = new Cohort__c(Name = name, Status__c = status, Capacity__c = 3, Cohort_Type__c = 'Veteran', Start_Date__c = first, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90,
            Session_1_Date__c = first, Session_2_Date__c = first.addDays(7), Session_3_Date__c = first.addDays(14), Session_4_Date__c = first.addDays(21), Session_5_Date__c = first.addDays(28),
            Session_6_Date__c = first.addDays(35), Session_7_Date__c = first.addDays(42), MailChimp_Segment_ID__c = 990198);
        insert c;
        return c;
    }
    static Map<String, Object> shown(Id cid) { return good(call('GET', 'board?id=' + cid, null)); }

    @IsTest static void aNewClassStartsClosedAndQuietThenOffersSeats() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        insert new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'ZZTEST Setup', Email = 'zz.setup1@example.invalid', Interest_Status__c = 'Awaiting Cohort', Cohort_Wait_Since__c = Date.newInstance(2020, 1, 1)),
            new Contact(FirstName = 'Bo', LastName = 'ZZTEST Setup', Email = 'zz.setup2@example.invalid', Interest_Status__c = 'Awaiting Cohort', Cohort_Wait_Since__c = Date.newInstance(2020, 1, 2)) };
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> b = fresh('ZZTEST Setup A', TODAY_ET.addDays(7)), k = good(call('POST', 'create', b));
            System.assertEquals('closed Planned false', k.get('seats') + ' ' + k.get('status') + ' ' + k.get('emails'));
            System.assertEquals(b.get('dates'), k.get('dates'));
            System.assertEquals('19:00', k.get('time'));
            System.assertNotEquals(null, k.get('dayTime'));
            System.assertEquals(true, (Integer) k.get('waiting') >= 2, 'both would be offered a seat');
            System.assertEquals(k.get('id'), good(call('POST', 'create', b)).get('id'), 'the same press again makes nothing new');
            says(409, 'name_taken', call('POST', 'create', but(b, 'time', '18:00')));
            k = good(call('POST', 'seats', step(k, new Map<String, Object>{ 'offer' => true })));
            System.assertEquals('offer', k.get('seats'));
            System.assertEquals(2, k.get('held'));
            System.assertEquals(false, k.get('canRemove'), 'someone was offered a seat in it');
            says(409, 'in_use', call('POST', 'remove', step(k, new Map<String, Object>())));
            says(409, 'seats_taken', call('POST', 'details', step(k, new Map<String, Object>{ 'name' => 'ZZTEST Setup A', 'type' => 'Veteran', 'capacity' => 1, 'teacher' => null })));
            k = good(call('POST', 'seats', step(k, new Map<String, Object>{ 'offer' => false })));
            System.assertEquals('closed 2', k.get('seats') + ' ' + k.get('held'), 'places already held stay held');
        }
        Test.stopTest();
        Cohort__c c = [SELECT Start_Date__c, Automation_Enabled__c, MailChimp_Segment_ID__c FROM Cohort__c WHERE Name = 'ZZTEST Setup A'];
        System.assertEquals(TODAY_ET.addDays(7), c.Start_Date__c);
        System.assertEquals(false, c.Automation_Enabled__c);
        if (WCF_AppClassSetup.sandbox()) System.assertEquals(WCF_AppClassSetup.TEST_LIST, c.MailChimp_Segment_ID__c, 'a class made in a sandbox never makes a list in the real Mailchimp');
    }

    static List<Contact> twoWaiting() {
        List<Contact> two = new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'ZZTEST Place', Email = 'zz.place1@example.invalid', Interest_Status__c = 'Awaiting Cohort', Cohort_Wait_Since__c = Date.newInstance(2015, 1, 1)),
            new Contact(FirstName = 'Bo', LastName = 'ZZTEST Place', Email = 'zz.place2@example.invalid', Interest_Status__c = 'Awaiting Cohort', Cohort_Wait_Since__c = Date.newInstance(2015, 1, 2)) };
        insert two;
        return two;
    }

    @IsTest static void nobodyIsPlacedOrOfferedASeatEarlierThanSevenDaysBefore() {
        Contact ava = twoWaiting()[0];
        Cohort__c later = existing('ZZTEST Setup K', 'Planned', TODAY_ET.addDays(8));
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> k = shown(later.Id);
            says(409, 'too_early', call('POST', 'place', step(k, new Map<String, Object>{ 'person' => ava.Id })));
            says(409, 'too_early', call('POST', 'seats', step(k, new Map<String, Object>{ 'offer' => true })));
        }
        Test.stopTest();
        System.assertEquals(0, [SELECT COUNT() FROM Program_Enrollment__c WHERE Contact__c = :ava.Id]);
    }

    @IsTest static void everyoneWaitingGoesInFromSevenDaysBefore() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        List<Contact> two = twoWaiting();
        insert new Contact(FirstName = 'Cy', LastName = 'ZZTEST Place', Interest_Status__c = 'Awaiting Cohort');
        Cohort__c soon = existing('ZZTEST Setup J', 'Planned', TODAY_ET.addDays(7));
        update new Cohort__c(Id = soon.Id, Capacity__c = 1);
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        System.runAs(u) {
            Map<String, Object> w = call('GET', 'waiting?id=' + soon.Id, null), k = shown(soon.Id), one = new Map<String, Object>{ 'person' => two[0].Id };
            System.assertEquals(1, ((List<Object>) w.get('people')).size(), 'one seat');
            System.assertEquals('Ava ZZTEST Place', ((Map<String, Object>) ((List<Object>) w.get('people'))[0]).get('name'));
            System.assertEquals(true, (Integer) w.get('others') >= 1);
            System.assertEquals(true, (Integer) w.get('noEmail') >= 1, 'nobody without an email address is left out quietly');
            says(409, 'not_waiting', call('POST', 'place', step(k, new Map<String, Object>{ 'person' => two[1].Id })));
            says(400, 'bad_request', call('POST', 'place', step(k, new Map<String, Object>{ 'person' => soon.Id })));
            Test.startTest();
            System.assertEquals(two[0].Id, call('POST', 'place', step(k, one)).get('placed'));
            Integer used = Limits.getQueries();
            System.assert(used <= 60, 'one person takes ' + used + ' of the 100 queries a call may make');
            System.assertEquals(two[0].Id, call('POST', 'place', step(k, one)).get('placed'), 'the class as shown is still the same, and nobody goes in twice');
            System.assertEquals(1, shown(soon.Id).get('people'));
            Test.stopTest();
        }
        System.assertEquals(1, [SELECT COUNT() FROM Program_Enrollment__c WHERE Contact__c = :two[0].Id]);
    }

    @IsTest static void whatDoesNotFitIsRefused() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Date first = TODAY_ET.addDays(30);
        Map<String, Object> b = fresh('ZZTEST Setup B', first);
        List<Object> odd = weekly(first), back = weekly(first), far = weekly(first);
        odd[3] = String.valueOf(first.addDays(22));
        back[3] = back[2];
        far[6] = String.valueOf(first.addDays(196));
        System.runAs(u) {
            says(400, 'weekday', call('POST', 'create', but(b, 'dates', odd)));
            says(400, 'date_order', call('POST', 'create', but(b, 'dates', back)));
            says(400, 'too_long', call('POST', 'create', but(b, 'dates', far)));
            says(400, 'past_date', call('POST', 'create', but(b, 'dates', weekly(TODAY_ET.addDays(-1)))));
            says(400, 'bad_length', call('POST', 'create', but(but(b, 'time', '22:30'), 'minutes', 120)));
            says(400, 'bad_name', call('POST', 'create', but(b, 'name', '<b>Class</b>')));
            for (Map<String, Object> bad : new List<Map<String, Object>>{ but(b, 'dates', new List<Object>{ '2027-02-31' }), but(b, 'time', '7 PM'), but(b, 'capacity', 0), but(b, 'type', 'Anyone'),
                but(b, 'teacher', 'x'), but(b, 'Automation_Enabled__c', true) }) says(400, 'bad_request', call('POST', 'create', bad));
            says(404, 'not_found', call('POST', 'nope', b));
            says(400, 'bad_id', call('GET', 'board?id=nope', null));
        }
        System.runAs(WCF_AppTestRoles.staff('setno', new List<String>{ WCF_AppTestRoles.APP })) {
            says(403, 'forbidden', call('GET', 'board', null));
            says(403, 'forbidden', call('POST', 'create', b));
        }
        System.assertEquals(0, [SELECT COUNT() FROM Cohort__c WHERE Name LIKE 'ZZTEST Setup B%']);
    }

    @IsTest static void newDatesTellThePeopleInTheClass() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Cohort__c c = existing('ZZTEST Setup C', 'Planned', TODAY_ET.addDays(20));
        Contact p = new Contact(FirstName = 'Cy', LastName = 'ZZTEST Setup');
        insert p;
        insert new Program_Enrollment__c(Contact__c = p.Id, Cohort__c = c.Id, Status__c = 'Enrolled');
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Map<String, Object> k, move = new Map<String, Object>{ 'dates' => weekly(TODAY_ET.addDays(27)), 'time' => '18:30', 'minutes' => 90, 'tell' => false };
        Test.startTest();
        System.runAs(u) {
            k = shown(c.Id);
            System.assertEquals(1, k.get('people'));
            says(409, 'tell_people', call('POST', 'schedule', step(k, move)));
            says(409, 'no_notice', call('POST', 'quiet', new Map<String, Object>{ 'cohort' => c.Id }));
            good(call('POST', 'schedule', step(k, but(move, 'tell', true))));
            says(409, 'changed', call('POST', 'schedule', step(k, but(move, 'tell', true))));
        }
        Test.stopTest();
        c = [SELECT Start_Date__c, Session_1_Date__c, Session_7_Date__c, Session_Start_Time__c FROM Cohort__c WHERE Id = :c.Id];
        System.assertEquals(TODAY_ET.addDays(27), c.Start_Date__c);
        System.assertEquals(TODAY_ET.addDays(69), c.Session_7_Date__c);
        System.assertEquals(Time.newInstance(18, 30, 0, 0), c.Session_Start_Time__c);
        update new Cohort__c(Id = c.Id, Schedule_Notice_Due__c = System.now().addMinutes(30));
        System.runAs(u) { System.assertEquals(null, good(call('POST', 'quiet', new Map<String, Object>{ 'cohort' => c.Id })).get('notice')); }
        System.assertEquals(null, [SELECT Schedule_Notice_Due__c FROM Cohort__c WHERE Id = :c.Id].Schedule_Notice_Due__c);
    }

    @IsTest static void nightsThatAreOverStayAndTheRestCanMove() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Cohort__c c = existing('ZZTEST Setup D', 'Active', TODAY_ET.addDays(-8));
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> k = shown(c.Id);
            List<Object> ds = weekly(TODAY_ET.addDays(-8)), early = ds.clone();
            early[0] = String.valueOf(TODAY_ET.addDays(-15));
            Map<String, Object> b = new Map<String, Object>{ 'dates' => early, 'time' => '19:00', 'minutes' => 90, 'tell' => false };
            says(409, 'begun', call('POST', 'schedule', step(k, b)));
            says(409, 'begun', call('POST', 'schedule', step(k, but(but(b, 'dates', ds), 'time', '18:00'))));
            ds[6] = String.valueOf(TODAY_ET.addDays(41));
            k = good(call('POST', 'schedule', step(k, but(b, 'dates', ds))));
            System.assertEquals(ds, k.get('dates'));
            says(409, 'started', call('POST', 'seats', step(k, new Map<String, Object>{ 'offer' => true })));
            says(409, 'started', call('POST', 'start', step(k, new Map<String, Object>())));
        }
        Test.stopTest();
    }

    @IsTest static void emailsNeedATeacherAndAClassStartsOnItsFirstDay() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Cohort__c soon = existing('ZZTEST Setup E', 'Planned', TODAY_ET.addDays(9)), tonight = existing('ZZTEST Setup F', 'Planned', TODAY_ET), ended = existing('ZZTEST Setup G', 'Completed', TODAY_ET.addDays(-60));
        Contact t = new Contact(FirstName = 'Dee', LastName = 'ZZTEST Teacher');
        insert t;
        // With its meeting already there, turning the emails on has nothing to ask Zoom.
        update new Cohort__c(Id = soon.Id, Zoom_Meeting_ID__c = '90000000001');
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> k = shown(soon.Id), yes = new Map<String, Object>{ 'on' => true };
            says(409, 'needs_teacher', call('POST', 'emails', step(k, yes)));
            says(409, 'not_yet', call('POST', 'start', step(k, new Map<String, Object>())));
            Map<String, Object> d = new Map<String, Object>{ 'name' => 'ZZTEST Setup E', 'type' => 'Mixed', 'capacity' => 12, 'teacher' => t.Id };
            says(409, 'name_taken', call('POST', 'details', step(k, but(d, 'name', 'ZZTEST Setup F'))));
            k = good(call('POST', 'details', step(k, d)));
            System.assertEquals('Dee ZZTEST Teacher', ((Map<String, Object>) k.get('teacher')).get('name'));
            System.assertEquals(12, k.get('capacity'));
            k = good(call('POST', 'emails', step(k, yes)));
            System.assertEquals(true, k.get('emails'));
            says(409, 'needs_teacher', call('POST', 'details', step(k, but(d, 'teacher', null))));
            System.assertEquals(false, good(call('POST', 'emails', step(k, new Map<String, Object>{ 'on' => false }))).get('emails'));
            System.assertEquals('Active', good(call('POST', 'start', step(shown(tonight.Id), new Map<String, Object>()))).get('status'));
            says(409, 'class_over', call('POST', 'emails', step(shown(ended.Id), yes)));
        }
        Test.stopTest();
    }

    public class Nothing implements Schedulable { public void execute(SchedulableContext sc) {} }

    @IsTest static void theNoticesBeforeAFirstClassCountOnlyWhileTheirJobRuns() {
        String job = WCF_AppClassSetup.FIRST_NOTICES_JOB;
        Boolean runs = [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = :job] > 0;
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        System.runAs(u) { if (!runs) System.assertEquals(false, call('GET', 'board', null).get('firstNotices'), 'nothing sends them'); }
        if (!runs) System.schedule(job, '0 0 8 * * ?', new Nothing());
        System.runAs(u) { System.assertEquals(true, call('GET', 'board', null).get('firstNotices')); }
    }

    @IsTest static void onlyWhoeverMadeAClassTakesItAway() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Cohort__c theirs = existing('ZZTEST Setup H', 'Planned', TODAY_ET.addDays(40));
        User u = WCF_AppTestRoles.staff('setup', PERMS);
        System.runAs(u) {
            says(409, 'in_use', call('POST', 'remove', step(shown(theirs.Id), new Map<String, Object>())));
            Map<String, Object> k = good(call('POST', 'create', fresh('ZZTEST Setup I', TODAY_ET.addDays(40))));
            System.assertEquals(true, k.get('canRemove'));
            System.assertEquals(200, call('POST', 'remove', step(k, new Map<String, Object>())).get('_status'));
            says(404, 'not_found', call('GET', 'board?id=' + k.get('id'), null));
        }
        System.assertEquals(1, [SELECT COUNT() FROM Cohort__c WHERE Id = :theirs.Id]);
    }
}
