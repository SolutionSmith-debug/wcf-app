/** Class records (WCF_AppClassRecords): who files and who checks, the IDs, what is refused, corrections and what waits. */
@IsTest
private class WCF_AppClassRecordsTest {
    static final List<String> STAFF = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };
    static Integer pressed = 0;

    static Cohort__c make(String name, String status, Date first) {
        return new Cohort__c(Name = name, Status__c = status, Start_Date__c = first, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90, Session_1_Date__c = first, Session_2_Date__c = first.addDays(7),
            Session_3_Date__c = first.addDays(14), Session_4_Date__c = first.addDays(21), Session_5_Date__c = first.addDays(28), Session_6_Date__c = first.addDays(35), Session_7_Date__c = first.addDays(42));
    }
    @TestSetup static void data() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Date today = WCF_AppApi.todayEt();
        // Week 1 was 10 days ago and Week 2 three days ago.
        insert new List<Cohort__c>{ make('ZZTEST Records', 'Active', today.addDays(-10)), make('ZZTEST Records Later', 'Planned', today.addDays(300)) };
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Ava', LastName = 'ZZTESTRec'), new Contact(FirstName = 'Bo', LastName = 'ZZTESTRec'), new Contact(FirstName = 'Cy', LastName = 'ZZTESTRec') };
        insert cs;
        Id c = cohort();
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        for (Contact k : cs) pes.add(new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = c, Status__c = 'Active'));
        insert pes;
        for (Program_Enrollment__c pe : pes) Test.setCreatedDate(pe.Id, System.now().addDays(-60));
        Datetime at = Datetime.newInstanceGmt(today.addDays(-10), Time.newInstance(23, 50, 0, 0));
        insert new List<Attendance__c>{
            new Attendance__c(Enrollment__c = pes[0].Id, Session_Date__c = today.addDays(-10), Present__c = true, Minutes_Attended__c = 85, Source__c = 'Zoom', Joined_At__c = at, Left_At__c = at.addMinutes(95)),
            new Attendance__c(Enrollment__c = pes[1].Id, Session_Date__c = today.addDays(-10), Present__c = false, Minutes_Attended__c = 12, Source__c = 'Zoom', Joined_At__c = at.addMinutes(9), Left_At__c = at.addMinutes(21)) };
    }
    static Id cohort() { return [SELECT Id FROM Cohort__c WHERE Name = 'ZZTEST Records'].Id; }
    static String day(Integer n) { return String.valueOf(WCF_AppApi.todayEt().addDays(n)); }
    static User staff(String tag) { return WCF_AppTestRoles.staff(tag, STAFF); }

    static Map<String, Object> call(User u, String verb, String path, Map<String, String> q, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/class-records/' + path;
        if (q != null) req.params.putAll(q);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (verb == 'GET') WCF_AppClassRecords.doGet(); else WCF_AppClassRecords.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(String happened) {
        Boolean none = happened == 'cancelled';
        return new Map<String, Object>{ 'happened' => happened, 'heldOn' => none ? null : day(-10), 'start' => none ? null : '19:02', 'end' => none ? null : '20:31', 'minutes' => none ? null : (Object) 80, 'way' => none ? null : 'zoom',
            'expected' => none ? null : (Object) 3, 'present' => none ? null : (Object) 2, 'covered' => none ? null : 'The whole of week 1', 'slides' => false, 'materials' => null, 'assignment' => null, 'feel' => none ? null : 'good',
            'went' => none ? null : 'Good talk at the end', 'off' => happened == 'held' ? null : 'The power went out', 'handoff' => false, 'taught' => 'Sam Sample' };
    }
    static Map<String, Object> filing(String happened, Integer week, Integer again) {
        Map<String, Object> f = form(happened);
        f.putAll(new Map<String, Object>{ 'cohort' => cohort(), 'week' => week, 'again' => again, 'key' => 'zztest-class-record-' + String.valueOf(pressed++).leftPad(4, '0') });
        return f;
    }
    static Map<String, Object> got(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (Map<String, Object>) d.get('record');
    }
    static Map<String, Object> look(User u, Integer week, Integer again) {
        return call(u, 'GET', 'one', new Map<String, String>{ 'id' => cohort(), 'week' => String.valueOf(week), 'again' => String.valueOf(again) }, null);
    }
    static Map<String, Object> checking(Map<String, Object> r, String step, String note) {
        return new Map<String, Object>{ 'id' => r.get('id'), 'seen' => r.get('seen'), 'step' => step, 'name' => 'Pat Sample', 'note' => note };
    }
    static Map<String, Object> changing(Map<String, Object> r, Map<String, Object> f, String why) {
        f.putAll(new Map<String, Object>{ 'id' => r.get('id'), 'seen' => r.get('seen'), 'why' => why });
        return f;
    }
    static Map<String, Object> line(User u, Integer week, Integer again) {
        for (Object o : (List<Object>) call(u, 'GET', 'list', new Map<String, String>{ 'id' => cohort() }, null).get('nights')) {
            Map<String, Object> n = (Map<String, Object>) o;
            if (n.get('week') == week && n.get('again') == again) return n;
        }
        return null;
    }
    static List<Object> waiting(User u) {
        List<Object> rows;
        System.runAs(u) { rows = WCF_AppClassRecords.waiting(); }
        return rows;
    }

    @IsTest static void twoOthersCheckWhatOneFiled() {
        User teaches = staff('rectea'), counts = staff('reccnt'), reads = staff('recred');
        Map<String, Object> f = filing('held', 1, 0), r = got(call(teaches, 'POST', 'file', null, f));
        String code = WCF_AppApi.todayEt().addDays(-10).year() + '-Q' + ((WCF_AppApi.todayEt().addDays(-10).month() - 1) / 3 + 1) + '-C';
        Map<String, Object> n = line(teaches, 1, 0);
        System.assert(((String) n.get('sessionId')).startsWith(code) && ((String) n.get('sessionId')).endsWith('-W01'), JSON.serialize(n));
        System.assertEquals('filed', n.get('stage'));
        System.assertEquals(r.get('id'), got(call(teaches, 'POST', 'file', null, f)).get('id'), 'the same press again gives back the same record');
        System.assertEquals('exists', call(counts, 'POST', 'file', null, filing('held', 1, 0)).get('error'));

        System.assertEquals('yours', call(teaches, 'POST', 'check', null, checking(r, 'count', 'x')).get('error'), 'never by the sign-in that filed it');
        System.assertEquals('not_now', call(reads, 'POST', 'check', null, checking(r, 'review', null)).get('error'), 'attendance first');
        System.assertEquals(1, waiting(counts).size());
        System.assertEquals(0, waiting(teaches).size(), 'nothing they could do about it');
        r = got(call(counts, 'POST', 'check', null, checking(r, 'count', null)));
        System.assertEquals('Pat Sample', ((Map<String, Object>) r.get('counted')).get('name'));
        System.assertEquals('same_person', call(counts, 'POST', 'check', null, checking(r, 'review', null)).get('error'));
        got(call(reads, 'POST', 'check', null, checking(r, 'review', null)));
        System.assertEquals('done', line(teaches, 1, 0).get('stage'));
        System.assertEquals(0, waiting(counts).size());
    }

    @IsTest static void theAppSaysWhoWasThere() {
        User u = staff('recapp');
        Map<String, Object> d = look(u, 1, 0), app = (Map<String, Object>) d.get('app');
        System.assertEquals(new Map<String, Object>{ 'present' => 1, 'part' => 1, 'absent' => 1 }, (Map<String, Object>) app.get('people'));
        System.assertEquals(3, app.get('expected'));
        System.assertNotEquals(null, app.get('start'));
        System.assertEquals('19:00', ((Map<String, Object>) d.get('planned')).get('at'));
        System.assertEquals(true, ((Map<String, Object>) d.get('can')).get('file'));
        System.assertEquals(null, ((Map<String, Object>) look(u, 2, 0).get('app')).get('people'), 'nothing recorded is never nobody came');
        System.assertEquals(false, ((Map<String, Object>) look(u, 3, 0).get('can')).get('file'), 'not before the day');
    }

    @IsTest static void anotherNumberThanTheAppNeedsAReason() {
        User teaches = staff('recnum'), counts = staff('recnu2');
        Map<String, Object> f = filing('held', 1, 0);
        f.put('present', 3);
        Map<String, Object> r = got(call(teaches, 'POST', 'file', null, f));
        System.assertEquals('note_needed', call(counts, 'POST', 'check', null, checking(r, 'count', null)).get('error'));
        r = got(call(counts, 'POST', 'check', null, checking(r, 'count', 'Zoom export: one person called in by phone')));
        System.assertEquals(3, r.get('present'));
        System.assertEquals(2, [SELECT COUNT() FROM Attendance__c WHERE Enrollment__r.Cohort__c = :cohort()], 'attendance itself is never written');
    }

    @IsTest static void aCorrectionKeepsWhatItSaidAndTakesTheChecksOff() {
        User teaches = staff('recfix'), counts = staff('recfi2'), reads = staff('recfi3');
        Map<String, Object> r = got(call(teaches, 'POST', 'file', null, filing('held', 1, 0)));
        r = got(call(counts, 'POST', 'check', null, checking(r, 'count', null)));
        String old = (String) r.get('seen');
        System.assertEquals('no_change', call(teaches, 'POST', 'change', null, changing(r, form('held'), 'Nothing really')).get('error'));
        Map<String, Object> f = form('held');
        f.put('end', '20:25');
        Map<String, Object> d = call(teaches, 'POST', 'change', null, changing(r, f, 'Read the clock wrong'));
        r = got(d);
        System.assertEquals(null, r.get('counted'));
        System.assertEquals('filed', ((Map<String, Object>) d.get('night')).get('stage'));
        Map<String, Map<String, Object>> kept = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) d.get('changes')) kept.put((String) ((Map<String, Object>) o).get('what'), (Map<String, Object>) o);
        System.assertEquals(new Set<String>{ 'end', 'checks' }, kept.keySet());
        System.assertEquals(new List<Object>{ '20:31', '20:25', 'Read the clock wrong' }, new List<Object>{ kept.get('end').get('was'), kept.get('end').get('now'), kept.get('end').get('why') });
        r.put('seen', old == r.get('seen') ? '2020-01-01T00:00:00.000Z' : old);
        System.assertEquals('changed', call(counts, 'POST', 'check', null, checking(r, 'count', null)).get('error'), 'never a check of something they have not seen');
    }

    @IsTest static void sentBackAndFixed() {
        User teaches = staff('recbak'), reads = staff('recba2');
        Map<String, Object> r = got(call(teaches, 'POST', 'file', null, filing('held', 1, 0)));
        Map<String, Object> back = new Map<String, Object>{ 'id' => r.get('id'), 'seen' => r.get('seen'), 'name' => 'Pat Sample', 'fix' => 'Say what was covered after the break' };
        System.assertEquals('yours', call(teaches, 'POST', 'back', null, back).get('error'));
        r = got(call(reads, 'POST', 'back', null, back));
        System.assertEquals('Say what was covered after the break', ((Map<String, Object>) r.get('back')).get('note'));
        System.assertEquals('back', ((Map<String, Object>) waiting(teaches)[0]).get('why'));
        System.assertEquals(0, waiting(reads).size());
        Map<String, Object> d = call(teaches, 'POST', 'change', null, changing(r, form('held'), 'It is all there'));
        got(d);
        System.assertEquals('filed', ((Map<String, Object>) d.get('night')).get('stage'), 'filed again as it was, with the reason');
    }

    @IsTest static void aMissedClassCanBeHeldAgain() {
        User u = staff('recaga'), reads = staff('recag2');
        System.assertEquals('not_needed', call(u, 'POST', 'file', null, filing('held', 1, 1)).get('error'));
        Map<String, Object> off = got(call(u, 'POST', 'file', null, filing('cancelled', 1, 0)));
        System.assertEquals('counted', line(u, 1, 0).get('stage'), 'a cancelled class has no attendance to check');
        System.assertEquals('makeup', line(u, 1, 1).get('stage'));
        Map<String, Object> f = filing('held', 1, 1);
        f.put('heldOn', day(-1));
        got(call(u, 'POST', 'file', null, f));
        Map<String, Object> n = line(u, 1, 1);
        System.assert(((String) n.get('sessionId')).endsWith('-W01-M01'));
        System.assertEquals(null, line(u, 1, 2), 'held, so nothing is owed');
        WCF_Class_Record__c made = [SELECT In_Place_Of__c, Class_Code__c, Code_Key__c FROM WCF_Class_Record__c WHERE Again__c = 1];
        System.assertEquals(off.get('id'), made.In_Place_Of__c);
        System.assertEquals(null, made.Code_Key__c, 'the code is kept once');
        System.assertEquals('held_again', call(u, 'POST', 'change', null, changing(off, form('held'), 'It was held after all')).get('error'));
        got(call(reads, 'POST', 'check', null, checking(off, 'review', null)));
        System.assertEquals('done', line(u, 1, 0).get('stage'));
        List<Object> nights = (List<Object>) call(u, 'GET', 'summary', new Map<String, String>{ 'id' => cohort() }, null).get('nights');
        System.assertEquals('Good talk at the end', ((Map<String, Object>) nights[1]).get('went'));
    }

    @IsTest static void neverAPersonInAClass() {
        User u = staff('recnam');
        for (String k : new List<String>{ 'went', 'covered', 'assignment', 'off', 'materials' }) {
            Map<String, Object> f = filing('held', 1, 0);
            f.put(k, 'A long talk with ava  zztestrec, after class');
            System.assertEquals('names_someone', call(u, 'POST', 'file', null, f).get('error'), k);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Class_Record__c]);
        String all = JSON.serialize(look(u, 1, 0)) + JSON.serialize(call(u, 'GET', 'list', new Map<String, String>(), null));
        System.assert(!all.contains('ZZTESTRec'));
    }

    @IsTest static void refusesWhatDoesNotAddUp() {
        User u = staff('recodd');
        Map<String, List<Object>> bad = new Map<String, List<Object>>{
            'bad_date' => new List<Object>{ 'heldOn', day(1) }, 'bad_times' => new List<Object>{ 'end', '18:00' }, 'bad_count' => new List<Object>{ 'present', 4 }, 'say_why' => new List<Object>{ 'heldOn', day(-9) }, 'no_name' => new List<Object>{ 'taught', '7' } };
        for (String code : bad.keySet()) {
            Map<String, Object> f = filing('held', 1, 0);
            f.put((String) bad.get(code)[0], bad.get(code)[1]);
            System.assertEquals(code, call(u, 'POST', 'file', null, f).get('error'), code);
        }
        System.assertEquals('not_yet', call(u, 'POST', 'file', null, filing('cancelled', 3, 0)).get('error'));
        System.assertEquals('no_slides', call(u, 'POST', 'file', null, withSlides()).get('error'));
    }

    @IsTest static void refusesHalfAForm() {
        User u = staff('rechlf');
        for (String k : new List<String>{ 'covered', 'went', 'feel', 'way', 'start', 'minutes' }) {
            Map<String, Object> f = filing('held', 1, 0);
            f.put(k, null);
            System.assertEquals(400, call(u, 'POST', 'file', null, f).get('_status'), k);
        }
        Map<String, Object> odd = filing('held', 1, 0);
        odd.put('participant', 'x');
        System.assertEquals(400, call(u, 'POST', 'file', null, odd).get('_status'));
        odd = filing('cancelled', 1, 0);
        odd.put('went', 'x');
        System.assertEquals(400, call(u, 'POST', 'file', null, odd).get('_status'));
        System.assertEquals(400, call(u, 'GET', 'one', new Map<String, String>{ 'id' => cohort(), 'week' => '9', 'again' => '0' }, null).get('_status'));
        System.assertEquals(404, call(u, 'POST', 'pay', null, new Map<String, Object>()).get('_status'));
    }
    static Map<String, Object> withSlides() { Map<String, Object> f = filing('held', 1, 0); f.put('slides', true); return f; }

    @IsTest static void lateOnlyOnceRecordsStarted() {
        User u = staff('reclat');
        WCF_AppClassRecords.starts = WCF_AppApi.todayEt().addDays(1);
        System.assertEquals('old', line(u, 1, 0).get('stage'));
        System.assertEquals(0, waiting(u).size());
        WCF_AppClassRecords.starts = WCF_AppApi.todayEt().addDays(-30);
        System.assertEquals('late', line(u, 1, 0).get('stage'));
        System.assertEquals('later', line(u, 3, 0).get('stage'));
        Map<String, Object> row = (Map<String, Object>) waiting(u)[0];
        System.assertEquals('late', row.get('why'));
        System.assertEquals(new Set<String>{ 'id', 'cohortId', 'cohort', 'why', 'week', 'again', 'n', 'due', 'since' }, row.keySet());
        System.assertEquals(Date.newInstance(2027, 1, 12), WCF_AppClassRecords.nextWeekday(Date.newInstance(2027, 1, 11)), 'Monday to Tuesday');
        for (Integer d : new List<Integer>{ 15, 16, 17 }) System.assertEquals(Date.newInstance(2027, 1, 18), WCF_AppClassRecords.nextWeekday(Date.newInstance(2027, 1, d)), 'over a weekend');
    }

    @IsTest static void aFacilitatorFilesAndNeverChecks() {
        User f = WCF_AppTestRoles.onTrack('recfac', 'WCF_Facilitator_Track'), other = staff('recfa2'), plain = WCF_AppTestRoles.staff('recpla', new List<String>{ WCF_AppTestRoles.APP });
        Map<String, Object> d = call(f, 'POST', 'file', null, filing('held', 1, 0)), r = got(d);
        System.assertEquals('role', ((Map<String, Object>) d.get('can')).get('why'));
        System.assertEquals(403, call(f, 'POST', 'check', null, checking(r, 'count', null)).get('_status'));
        System.assertEquals(null, waiting(f));
        r = got(call(other, 'POST', 'file', null, filing('cancelled', 2, 0)));
        System.assertEquals(403, call(f, 'POST', 'check', null, checking(r, 'review', null)).get('_status'), 'nor somebody else\'s');
        System.assertEquals(403, call(plain, 'GET', 'list', null, null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'file', null, filing('held', 2, 0)).get('_status'));
        System.assertEquals(null, waiting(plain));
    }
}
