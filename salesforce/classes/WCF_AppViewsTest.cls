@IsTest
private class WCF_AppViewsTest {
    static User resp;
    /** Calls run as the test runner with a response duty added (WCF_Safety_Responder), so high-risk follow-ups show (WCF_AppSafety). */
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }

    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        Contact invited = new Contact(FirstName = 'Zz', LastName = 'ViewsInvited', Email = 'zz.views1@example.com',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today.addDays(-3));
        Contact member = new Contact(FirstName = 'Zz', LastName = 'ViewsMember', Email = 'zz.views2@example.com');
        Contact dog = new Contact(FirstName = 'Zz', LastName = 'ViewsDog', Email = 'zz.views3@example.com');
        insert new List<Contact>{ invited, member, dog };

        Cohort__c c = new Cohort__c(Name = 'Views Test Cohort', Status__c = 'Active', Start_Date__c = today.addDays(-20), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = member.Id, Cohort__c = c.Id, Status__c = 'Active');
        insert new Wave_Schedule__c(Participant__c = member.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Lapsed',
            Due_Date__c = today.addDays(-2));
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Contact__c = member.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = invited.Id, Reason__c = 'High-Risk Result', Status__c = 'Contacted', Opened_On__c = System.now())
        };
        insert new WCF_Program__c(Contact__c = dog.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
            Service_Dog_Stage__c = 'Application Submitted', Application_Submitted_Date__c = System.now().addDays(-4));
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = path == 'people' ? 'POST' : 'GET';
        if (path == 'people') req.requestBody = Blob.valueOf(JSON.serialize(params == null ? new Map<String, String>() : params));
        else if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(responder()) { if (path == 'people') WCF_AppApi.doPost(); else WCF_AppApi.doGet(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    static List<Object> rows(Map<String, Object> r, String key) {
        Map<String, Object> b = (Map<String, Object>) r.get(key);
        System.assertEquals(true, b.get('available'), key);
        return (List<Object>) b.get('rows');
    }

    @IsTest static void intakeLists() {
        Map<String, Object> r = call('intake', null);
        System.assertEquals(200, r.get('_status'));
        List<Object> inv = rows(r, 'invited');
        Boolean found = false;
        for (Object o : inv) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (m.get('name') == 'Zz ViewsInvited') {
                found = true;
                System.assertEquals(3, m.get('days'));
                System.assertEquals(false, m.get('possibleDuplicate'));
            }
        }
        System.assert(found, 'invited person listed');
        System.assert(!rows(r, 'newInterest').isEmpty(), 'recent interest listed');
        rows(r, 'awaitingCohort');
        rows(r, 'newIntake');
    }

    @IsTest static void resiliencyCohorts() {
        Id cohortId = [SELECT Id FROM Cohort__c WHERE Name = 'Views Test Cohort'].Id;
        String week2 = WCF_MemberApi.weekLabels().get(2);
        insert new List<Session_Feedback__c>{
            new Session_Feedback__c(Cohort__c = cohortId, Week__c = week2, Overall_Rating__c = 4, Rater_Key__c = 'a'.repeat(64)),
            new Session_Feedback__c(Cohort__c = cohortId, Week__c = week2, Overall_Rating__c = 5, Rater_Key__c = 'b'.repeat(64)),
            new Session_Feedback__c(Week__c = week2, Overall_Rating__c = 1)   // Form 18: no class on it, not counted here
        };
        Map<String, Object> r = call('resiliency', null);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(true, r.get('available'));
        Map<String, Object> cohort;
        for (Object o : (List<Object>) r.get('cohorts')) if (((Map<String, Object>) o).get('name') == 'Views Test Cohort') cohort = (Map<String, Object>) o;
        System.assertNotEquals(null, cohort);
        System.assertEquals(1, cohort.get('enrolled'));
        System.assertEquals(12, cohort.get('capacity'));
        System.assertEquals(1, cohort.get('lapsed'));
        System.assertEquals(1, ((List<Object>) cohort.get('risk')).size(), 'open high-risk in the cohort');
        Map<String, Object> ck = (Map<String, Object>) ((List<Object>) cohort.get('checkins'))[0];
        System.assertEquals(true, ck.get('overdue'));
        System.assertEquals(1, ((List<Object>) r.get('riskNoCohort')).size(), 'contacted high-risk outside a cohort is still open');
        System.assertEquals(true, r.get('ratingsAvailable'));
        System.assertEquals(new List<Object>{ new Map<String, Object>{ 'week' => 2, 'average' => 4.5, 'count' => 2 } }, cohort.get('ratings'));
        System.assert(!JSON.serialize(cohort.get('ratings')).contains('aaaa'), 'who rated is never read');
        System.assertEquals(3, WCF_AppViews.weekOf('Week 3 - Values Based Goals'));
        // Nothing score-like leaves the class.
        String body = JSON.serialize(r);
        System.assert(!body.containsIgnoreCase('score') && !body.containsIgnoreCase('Log__c'), body);
    }

    /** Asking about a class isn't a seat in it, and someone in two classes belongs to the latest one. */
    @IsTest static void onlySeatsCountAndTheLatestClassWins() {
        Date today = WCF_AppApi.todayEt();
        Id member = [SELECT Id FROM Contact WHERE LastName = 'ViewsMember'].Id, asked = [SELECT Id FROM Contact WHERE LastName = 'ViewsDog'].Id;
        Id current = [SELECT Id FROM Cohort__c WHERE Name = 'Views Test Cohort'].Id;
        Cohort__c old = new Cohort__c(Name = 'Views Earlier Cohort', Status__c = 'Completed', Start_Date__c = today.addDays(-200));
        insert old;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = member, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = asked, Cohort__c = current, Status__c = 'Interested')
        };
        Map<String, Map<String, Object>> byName = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) call('resiliency', null).get('cohorts')) byName.put((String) ((Map<String, Object>) o).get('name'), (Map<String, Object>) o);
        Map<String, Object> now = byName.get('Views Test Cohort'), before = byName.get('Views Earlier Cohort');
        System.assertEquals(1, now.get('enrolled'), 'Interested is not a seat');
        System.assertEquals(1, ((List<Object>) now.get('people')).size());
        System.assertEquals(1, before.get('enrolled'));
        System.assertEquals(1, ((List<Object>) now.get('risk')).size(), 'under the latest class');
        System.assertEquals(0, ((List<Object>) before.get('risk')).size());
    }

    /** The People list has a place for everyone between the interest form and a class, and nobody at two steps.
     *  The interest automation moves "Interested" on to "Intake Invited" at once, so the step to expect is the one saved. */
    @IsTest static void everyStepBeforeAClassIsListed() {
        Map<String, String> blocks = new Map<String, String>{ 'Interested' => 'interested', 'Intake Invited' => 'invited', 'Assessed' => 'assessed', 'Awaiting Cohort' => 'awaitingCohort' };
        Id person = [SELECT Id FROM Contact WHERE LastName = 'ViewsInvited'].Id;
        for (String status : blocks.keySet()) {
            update new Contact(Id = person, Interest_Status__c = status);
            String saved = [SELECT Interest_Status__c FROM Contact WHERE Id = :person].Interest_Status__c;
            if (status != 'Interested') System.assertEquals(status, saved, 'the step under test');
            Map<String, Object> r = call('intake', null);
            for (String block : blocks.values()) {
                Integer found = 0;
                for (Object o : rows(r, block)) if (((Map<String, Object>) o).get('name') == 'Zz ViewsInvited') found++;
                System.assertEquals(block == blocks.get(saved) ? 1 : 0, found, saved + ' in ' + block);
            }
        }
    }

    /** People leaves out the same people the daily summary does. */
    @IsTest static void peopleTakenOutAreNotNewInterest() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'ViewsInvited'];
        c.Interest_Status__c = 'Removed';
        update c;
        for (Object o : rows(call('intake', null), 'newInterest')) System.assertNotEquals('Zz ViewsInvited', ((Map<String, Object>) o).get('name'));
    }

    @IsTest static void serviceDogStages() {
        Map<String, Object> r = call('k9', null);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(true, r.get('available'));
        Integer submitted = 0;
        for (Object o : (List<Object>) r.get('stages')) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (m.get('stage') == 'Application Submitted') submitted = (Integer) m.get('count');
        }
        System.assertEquals(1, submitted);
        Map<String, Object> app = (Map<String, Object>) ((List<Object>) r.get('open'))[0];
        System.assertEquals('Zz ViewsDog', app.get('name'));
        System.assertEquals(4, app.get('daysWaiting'));
        System.assertEquals(false, app.get('feePaid'));
    }

    @IsTest static void systemsPage() {
        Map<String, Object> r = call('systems', null);
        System.assertEquals(200, r.get('_status'));
        rows(r, 'formErrors');
        if (r.get('admin') == true) { rows(r, 'failedJobs'); rows(r, 'scheduledJobs'); }
    }

    @IsTest static void peopleSearch() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'ViewsMember' LIMIT 1];
        Test.setFixedSearchResults(new List<Id>{ c.Id });
        Map<String, Object> r = call('people', new Map<String, String>{ 'q' => 'ViewsMember' });
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(1, ((List<Object>) r.get('people')).size());
        System.assertEquals(400, call('people', new Map<String, String>{ 'q' => '(*)' }).get('_status'));
        System.assertEquals(400, call('people', new Map<String, String>{ 'q' => ' ' }).get('_status'));
        System.assertEquals(400, call('people', null).get('_status'));
    }

    static List<Object> found(String q) { return (List<Object>) call('people', new Map<String, String>{ 'q' => q }).get('people'); }
    static Object at(List<Object> rows, Integer i, String key) { return ((Map<String, Object>) rows[i]).get(key); }

    @IsTest static void searchAsYouType() {
        insert new List<Contact>{
            new Contact(FirstName = 'Quill', LastName = 'Viewsaaa'),
            new Contact(FirstName = 'Abe', LastName = 'Quillviews'),
            new Contact(FirstName = 'Bea', LastName = 'Viewsqu', MobilePhone = '(954) 555-0151', Email = 'quill.b@example.com')
        };
        Contact bea = [SELECT Id FROM Contact WHERE LastName = 'Viewsqu'];
        Test.setFixedSearchResults(new List<Id>{ bea.Id });

        List<Object> one = found('q');
        System.assertEquals(2, one.size(), 'one letter: names only, never the index');
        System.assertEquals('Quill Viewsaaa', at(one, 0, 'name'), 'names that start with it come first');
        System.assertEquals('Abe Quillviews', at(one, 1, 'name'), 'then last names');

        List<Object> two = found('qu');
        System.assertEquals(3, two.size(), 'nobody twice');
        System.assertEquals('Bea Viewsqu', at(two, 2, 'name'), 'then what the index found');
        System.assertEquals('Quill Viewsaaa', at(found('quill v'), 0, 'name'), 'a first name and the start of a last one');

        List<Object> phone = found('+1 (954) 555-01');
        System.assertEquals(1, phone.size());
        System.assertEquals('phone', at(phone, 0, 'by'));
        System.assertEquals('(954) 555-0151', at(phone, 0, 'phone'));
        System.assertEquals('(954) 555-0151', at(found('1954555'), 0, 'phone'), 'the 1 in front, typed without a plus');
        System.assertEquals(0, found('+1').size(), 'only the country so far');
        update new Contact(Id = bea.Id, npe01__PreferredPhone__c = 'Mobile', MobilePhone = null, Phone = null, HomePhone = '954-555-0152');
        System.assertEquals('954-555-0152', at(found('954555'), 0, 'phone'), 'the number from the intake is a home phone');
        System.assertEquals(0, found('9').size(), 'a phone number needs two');
        // A wildcard is just a character.
        Test.setFixedSearchResults(new List<Id>());
        System.assertEquals(0, found('q%').size());
    }

    @IsTest static void duplicateCheckWithNoMatches() {
        System.assert(WCF_AppViews.possibleDuplicates(new List<Contact>()).isEmpty());
    }
}
