@IsTest
private class WCF_AppRunClassTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };
    static final String LINK = 'https://zoom.us/s/91234567890?zak=ZZTEST';

    /** Zoom in a test: one answer to everything. */
    class Zoom implements HttpCalloutMock {
        Integer status; String body;
        Zoom(Integer status, String body) { this.status = status; this.body = body; }
        public HttpResponse respond(HttpRequest req) {
            System.assertEquals('GET', req.getMethod(), 'starting a class changes nothing in Zoom');
            HttpResponse r = new HttpResponse();
            r.setStatusCode(status);
            r.setBody(body);
            return r;
        }
    }
    static Cohort__c make(String name, Date first, Time t) {
        return new Cohort__c(Name = name, Status__c = 'Active', Start_Date__c = first, Session_Start_Time__c = t, Session_Length_Minutes__c = 90, Session_1_Date__c = first, Session_2_Date__c = first.addDays(7),
            Session_3_Date__c = first.addDays(14), Session_4_Date__c = first.addDays(21), Session_5_Date__c = first.addDays(28), Session_6_Date__c = first.addDays(35), Session_7_Date__c = first.addDays(42));
    }
    @TestSetup static void data() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        // Starts right now in Eastern time, whatever time the test runs.
        Datetime now = System.now();
        Cohort__c tonight = make('ZZTEST Run Now', Date.valueOf(now.format('yyyy-MM-dd', 'America/New_York')), Time.newInstance(Integer.valueOf(now.format('H', 'America/New_York')), Integer.valueOf(now.format('m', 'America/New_York')), 0, 0));
        tonight.Zoom_Meeting_ID__c = '91234567890';
        Cohort__c later = make('ZZTEST Run Later', Date.today().addDays(40), Time.newInstance(19, 0, 0, 0));
        later.Status__c = 'Planned';
        // The time and length are blanked on purpose: a new class gets the usual ones by itself.
        Cohort__c bare = new Cohort__c(Name = 'ZZTEST Run Bare', Session_Start_Time__c = null, Session_Length_Minutes__c = null, Status__c = 'Planned', Start_Date__c = Date.today().addDays(90), Session_1_Date__c = Date.today().addDays(90), Session_2_Date__c = Date.today().addDays(98));
        insert new List<Cohort__c>{ tonight, later, bare };
        Contact p = new Contact(FirstName = 'Ava', LastName = 'ZZTESTRun');
        insert p;
        insert new Program_Enrollment__c(Contact__c = p.Id, Cohort__c = tonight.Id, Status__c = 'Active');
    }
    static Id cohort(String name) { return [SELECT Id FROM Cohort__c WHERE Name = :name].Id; }
    static RestResponse raw(String verb, String path, Map<String, String> q, Blob body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/run-class/' + path;
        if (q != null) req.params.putAll(q);
        req.requestBody = body;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (verb == 'GET') WCF_AppRunClass.doGet(); else WCF_AppRunClass.doPost();
        return RestContext.response;
    }
    static Map<String, Object> call(String verb, String path, Map<String, String> q, Map<String, Object> body) {
        RestResponse r = raw(verb, path, q, body == null ? null : Blob.valueOf(JSON.serialize(body)));
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(r.responseBody.toString());
        out.put('_status', r.statusCode);
        return out;
    }
    static Map<String, Object> slides(Integer week, Object base, String title, Integer n) {
        List<Object> all = new List<Object>();
        for (Integer i = 0; i < n; i++) all.add(new Map<String, Object>{ 'title' => 'ZZTEST ' + i, 'text' => '', 'notes' => '', 'picture' => null, 'hidden' => false });
        return new Map<String, Object>{ 'week' => week, 'base' => base, 'title' => title, 'count' => n, 'slides' => JSON.serialize(all) };
    }

    @IsTest static void aClassShowsItsNightsAndWhereZoomStands() {
        System.runAs(WCF_AppTestRoles.staff('run', PERMS)) {
            Map<String, Object> a = call('GET', 'class', new Map<String, String>{ 'id' => cohort('ZZTEST Run Now') }, null);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(7, ((List<Object>) a.get('nights')).size());
            Map<String, Object> z = (Map<String, Object>) a.get('zoom');
            System.assertEquals('91234567890', z.get('meeting'));
            System.assertEquals(1, z.get('people'));
            System.assertEquals(new List<Object>(), z.get('needs'));
            a = call('GET', 'class', new Map<String, String>{ 'id' => cohort('ZZTEST Run Bare') }, null);
            System.assertEquals(new List<Object>{ 'dates', 'weekday', 'time', 'length' }, ((Map<String, Object>) a.get('zoom')).get('needs'));
            System.assertEquals(200, call('GET', 'class', null, null).get('_status'), 'without one named, the class that meets next');
            System.assertEquals(400, call('GET', 'class', new Map<String, String>{ 'id' => 'nope' }, null).get('_status'));
        }
    }

    @IsTest static void startingGivesTheHostLinkOnlyOnTheNight() {
        Id tonight = cohort('ZZTEST Run Now'), later = cohort('ZZTEST Run Later');
        User u = WCF_AppTestRoles.staff('run', PERMS);
        Test.startTest();
        System.runAs(u) {
            Test.setMock(HttpCalloutMock.class, new Zoom(200, '{"id":91234567890,"password":"445566","start_url":"' + LINK + '"}'));
            Map<String, Object> a = call('POST', 'start', null, new Map<String, Object>{ 'cohort' => tonight });
            System.assertEquals(LINK, a.get('url'), JSON.serialize(a));
            System.assertEquals('445566', a.get('pass'), 'the host link leaves the passcode out');
            System.assertEquals('not_tonight', call('POST', 'start', null, new Map<String, Object>{ 'cohort' => later }).get('error'));
            Test.setMock(HttpCalloutMock.class, new Zoom(404, '{}'));
            System.assertEquals('zoom_missing', call('POST', 'start', null, new Map<String, Object>{ 'cohort' => tonight }).get('error'));
            Test.setMock(HttpCalloutMock.class, new Zoom(500, ''));
            System.assertEquals('zoom_down', call('POST', 'start', null, new Map<String, Object>{ 'cohort' => tonight }).get('error'));
        }
        Test.stopTest();
    }

    @IsTest static void zoomIsSetUpOnlyWhenTheClassIsReady() {
        Id tonight = cohort('ZZTEST Run Now'), later = cohort('ZZTEST Run Later'), bare = cohort('ZZTEST Run Bare');
        update new Cohort__c(Id = later, Zoom_Meeting_ID__c = '91234567891');
        System.runAs(WCF_AppTestRoles.staff('run', PERMS)) {
            System.assertEquals('not_ready', call('POST', 'zoom', null, new Map<String, Object>{ 'cohort' => bare }).get('error'));
            System.assertEquals('already', call('POST', 'zoom', null, new Map<String, Object>{ 'cohort' => later }).get('error'), 'a meeting, and nobody without a link');
            Integer jobs = Limits.getQueueableJobs();
            Map<String, Object> a = call('POST', 'zoom', null, new Map<String, Object>{ 'cohort' => tonight });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(jobs + 1, Limits.getQueueableJobs());
            // Pressed again before that run has finished: a second run would make a second meeting and a second round of Zoom's emails.
            Map<String, Object> again = call('POST', 'zoom', null, new Map<String, Object>{ 'cohort' => tonight });
            System.assertEquals(new List<Object>{ 409, 'busy' }, new List<Object>{ again.get('_status'), again.get('error') });
            System.assertEquals(jobs + 1, Limits.getQueueableJobs());
        }
        // Someone else, for another class, in the same minute: the same answer, because a run is everyone's.
        update new Cohort__c(Id = later, Zoom_Meeting_ID__c = null);
        System.runAs(WCF_AppTestRoles.staff('run2', PERMS)) {
            Integer jobs = Limits.getQueueableJobs();
            System.assertEquals('busy', call('POST', 'zoom', null, new Map<String, Object>{ 'cohort' => later }).get('error'));
            System.assertEquals(jobs, Limits.getQueueableJobs());
        }
    }

    @IsTest static void savingKeepsEveryVersionAndNeverOverSomeoneElse() {
        System.runAs(WCF_AppTestRoles.staff('run', PERMS)) {
            System.assertEquals(0, ((List<Object>) call('GET', 'slides', new Map<String, String>{ 'week' => '2' }, null).get('earlier')).size());
            Map<String, Object> a = call('POST', 'slides', null, slides(2, null, 'ZZTEST one', 2));
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            Object one = a.get('version');
            System.assertEquals('changed', call('POST', 'slides', null, slides(2, null, 'ZZTEST late', 1)).get('error'));
            a = call('POST', 'slides', null, slides(2, one, 'ZZTEST two', 3));
            System.assertEquals('ZZTEST two', a.get('title'), JSON.serialize(a));
            System.assertEquals(1, ((List<Object>) a.get('earlier')).size());
            a = call('GET', 'slides', new Map<String, String>{ 'week' => '2', 'version' => (String) one }, null);
            System.assertEquals('ZZTEST one', a.get('title'));
            System.assertNotEquals(one, a.get('version'), 'still says which is the newest');
            System.assertEquals(404, call('GET', 'slides', new Map<String, String>{ 'week' => '3', 'version' => (String) one }, null).get('_status'), 'another week');
            Map<String, Object> bad = slides(2, one, 'x', 1);
            bad.put('count', 2);
            System.assertEquals(400, call('POST', 'slides', null, bad).get('_status'));
            System.assertEquals(400, call('GET', 'slides', new Map<String, String>{ 'week' => '8' }, null).get('_status'));
        }
    }

    @IsTest static void aPictureIsReadBackAndNoOtherFileIs() {
        Blob jpeg = EncodingUtil.convertFromHex('ffd8ffe0' + '00'.repeat(200));
        System.runAs(WCF_AppTestRoles.staff('run', PERMS)) {
            RestResponse r = raw('POST', 'picture', new Map<String, String>{ 'week' => '1' }, jpeg);
            System.assertEquals(200, r.statusCode, r.responseBody.toString());
            String id = (String) ((Map<String, Object>) JSON.deserializeUntyped(r.responseBody.toString())).get('id');
            r = raw('GET', 'picture', new Map<String, String>{ 'id' => id }, null);
            System.assertEquals(200, r.statusCode);
            System.assertEquals(EncodingUtil.convertToHex(jpeg), EncodingUtil.convertToHex(r.responseBody));
            System.assertEquals(400, raw('POST', 'picture', new Map<String, String>{ 'week' => '1' }, Blob.valueOf('x'.repeat(300))).statusCode);
            ContentVersion other = new ContentVersion(Title = 'ZZTEST other', PathOnClient = 'o.jpg', VersionData = jpeg);
            insert other;
            System.assertEquals(404, raw('GET', 'picture', new Map<String, String>{ 'id' => other.Id }, null).statusCode);
        }
    }

    @IsTest static void staffWithoutTheRoleGetNothing() {
        Id tonight = cohort('ZZTEST Run Now');
        System.runAs(WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call('GET', 'class', null, null).get('_status'));
            System.assertEquals(403, call('GET', 'slides', new Map<String, String>{ 'week' => '1' }, null).get('_status'));
            for (String s : new List<String>{ 'start', 'zoom' }) System.assertEquals(403, call('POST', s, null, new Map<String, Object>{ 'cohort' => tonight }).get('_status'));
            System.assertEquals(403, call('POST', 'slides', null, slides(1, null, 'x', 1)).get('_status'));
        }
    }
}
