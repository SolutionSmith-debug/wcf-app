/**
 * WCF_AppClassPeople and the Class facilitator track: a made-up facilitator on a Minimum Access profile with nothing but the
 * track's group. What the class dashboard shows, who gets intake scores, and everything the track keeps closed.
 */
@IsTest
private class WCF_AppClassPeopleTest {
    static final String FAC = 'WCF_Facilitator_Track', RES = 'WCF_Resiliency_Track';

    @TestSetup static void data() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Date first = Date.today().addDays(-10);
        Cohort__c now = new Cohort__c(Name = 'ZZTEST People Now', Status__c = 'Active', Start_Date__c = first, Session_1_Date__c = first, Session_2_Date__c = first.addDays(7), Session_3_Date__c = first.addDays(14), Capacity__c = 12),
            over = new Cohort__c(Name = 'ZZTEST People Over', Status__c = 'Completed', Start_Date__c = first.addDays(-80), Session_1_Date__c = first.addDays(-80), Capacity__c = 12);
        insert new List<Cohort__c>{ now, over };
        List<Contact> cs = new List<Contact>();
        for (String n : new List<String>{ 'Ann', 'Bo', 'Old' }) cs.add(new Contact(FirstName = n, LastName = 'ZZTESTPeople', Email = 'zz.people.' + n.toLowerCase() + '@example.org', MobilePhone = '555-0100'));
        insert cs;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = now.Id, Status__c = 'Active', Team__c = 'Alpha'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = now.Id, Status__c = 'Enrolled'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = over.Id, Status__c = 'Completed') };
        insert new List<Assessment_Result__c>{
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = first.addDays(-300), PCL5_Total__c = 60),
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = first.addDays(-9), PCL5_Total__c = 21, WHO5_Standard__c = 60, PCL5_Q1__c = 3),
            new Assessment_Result__c(Contact__c = cs[0].Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = first.addDays(5), PCL5_Total__c = 11) };
        insert new List<WCF_Workbook_Entry__c>{
            new WCF_Workbook_Entry__c(Member__c = cs[0].Id, Side__c = 'Class', Number__c = 1, Kind__c = 'Question', Body__c = 'ZZTEST question', Shared__c = true),
            new WCF_Workbook_Entry__c(Member__c = cs[0].Id, Side__c = 'Class', Number__c = 1, Kind__c = 'Note', Body__c = 'ZZTEST note', Shared__c = true),
            new WCF_Workbook_Entry__c(Member__c = cs[0].Id, Side__c = 'Class', Number__c = 1, Kind__c = 'Note', Body__c = 'ZZTEST private then', Shared__c = false),
            new WCF_Workbook_Entry__c(Member__c = cs[0].Id, Side__c = 'Dogs', Number__c = 1, Kind__c = 'Note', Body__c = 'ZZTEST dog note', Shared__c = true) };
        insert new WCF_Class_Note__c(Contact__c = cs[0].Id, Cohort__c = now.Id, Note__c = 'ZZTEST staff note');
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Contact__c = cs[0].Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = cs[0].Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now(), Log__c = 'ZZTEST what was said'),
            new WCF_Outreach__c(Contact__c = cs[1].Id, Reason__c = 'High-Risk Result', Status__c = 'Follow-up Complete', Opened_On__c = System.now().addDays(-30)) };
        insert new List<WCF_Form_Text__c>{ new WCF_Form_Text__c(Key__c = 'checkin.pcl5.q1', Text__c = 'ZZTEST statement'), new WCF_Form_Text__c(Key__c = 'checkin.pcl5.c3', Text__c = 'ZZTEST choice') };
    }
    static Contact who(String first) { return [SELECT Id, Name FROM Contact WHERE FirstName = :first AND LastName = 'ZZTESTPeople']; }
    static Id seat(String first) { return [SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :who(first).Id].Id; }
    static Id cohort(String name) { return [SELECT Id FROM Cohort__c WHERE Name = :name].Id; }

    static void ask(String path, Map<String, String> q, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + path;
        if (q != null) req.params.putAll(q);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
    }
    static Map<String, Object> said() {
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> get(String path, Id i) {
        ask('wcfapp/v1/class-people/' + path, i == null ? null : new Map<String, String>{ 'id' => i }, null);
        WCF_AppClassPeople.doGet();
        return said();
    }

    @IsTest static void aFacilitatorSeesEveryoneInTheClass() {
        Id ann = seat('Ann'), k = cohort('ZZTEST People Now'), over = cohort('ZZTEST People Over'), old = seat('Old');
        System.runAs(WCF_AppTestRoles.onTrack('fac', FAC)) {
            Map<String, Object> d = get('class', k);
            System.assertEquals(200, d.get('_status'), JSON.serialize(d));
            System.assertEquals(true, d.get('scores'));
            System.assertEquals(true, d.get('attendance'));
            List<Object> people = (List<Object>) d.get('people');
            System.assertEquals(2, people.size());
            Map<String, Object> a = (Map<String, Object>) people[0];
            if (a.get('id') != ann) a = (Map<String, Object>) people[1];
            System.assertEquals('Alpha', a.get('team'));
            System.assertEquals(1, a.get('asked'));
            System.assertEquals(1, a.get('waiting'));
            System.assertEquals(1, a.get('wrote'), 'not the closed one, not the dog one');
            System.assertEquals(1, a.get('notes'));
            System.assertEquals(true, a.get('highRisk'));
            System.assertEquals(false, ((Map<String, Object>) people[a === people[0] ? 1 : 0]).get('highRisk'), 'a finished one is not open');
            System.assertEquals(String.valueOf(Date.today().addDays(-19)), a.get('intakeOn'));
            System.assert(!JSON.serialize(d).contains('example.org') && !JSON.serialize(d).contains('555-0100'));
            System.assertEquals(200, get('class', null).get('_status'));
            System.assertEquals(404, get('class', over).get('_status'));

            Map<String, Object> p = get('person', ann);
            System.assertEquals(200, p.get('_status'), JSON.serialize(p));
            String all = JSON.serialize(p);
            System.assert(all.contains('ZZTEST question') && all.contains('ZZTEST note') && all.contains('ZZTEST staff note'), all);
            System.assert(!all.contains('private then') && !all.contains('dog note') && !all.contains('what was said'), all);
            Map<String, Object> c = (Map<String, Object>) p.get('contact');
            System.assertEquals('555-0100', c.get('phone'));
            System.assertEquals('zz.people.ann@example.org', c.get('email'));
            List<Object> risks = (List<Object>) p.get('followUps');
            System.assertEquals(1, risks.size(), 'high-risk ones only');
            System.assertEquals(true, ((Map<String, Object>) risks[0]).get('open'));
            System.assertEquals(404, get('person', old).get('_status'));
            System.assertEquals(400, get('person', k).get('_status'));
            System.assertEquals(404, get('else', null).get('_status'));
        }
    }

    @IsTest static void intakeScoresAreTheNewestIntakeOnly() {
        Id ann = seat('Ann'), bo = seat('Bo'), old = seat('Old');
        System.runAs(WCF_AppTestRoles.onTrack('facscore', FAC)) {
            Map<String, Object> d = get('intake', ann);
            System.assertEquals(200, d.get('_status'), JSON.serialize(d));
            List<Object> rows = (List<Object>) d.get('rows');
            System.assertEquals(1, rows.size());
            Map<String, Object> r = (Map<String, Object>) rows[0], m = (Map<String, Object>) r.get('measures');
            System.assertEquals('Baseline', r.get('wave'));
            System.assertEquals(21, ((Map<String, Object>) m.get('pcl5')).get('value'));
            System.assertEquals(new List<Object>(), get('intake', bo).get('rows'));
            System.assertEquals(404, get('intake', old).get('_status'), 'only while their class is planned or running');
            List<Object> every = (List<Object>) get('checkins', ann).get('rows');
            System.assertEquals(3, every.size());
            System.assertEquals('Course Completion', ((Map<String, Object>) every[0]).get('wave'));
            Map<String, Object> said = get('answers', ann);
            System.assertEquals(200, said.get('_status'), JSON.serialize(said));
            List<Object> parts = (List<Object>) said.get('parts');
            System.assertEquals(WCF_CheckinScoring.SCALES.size(), parts.size());
            Map<String, Object> one = (Map<String, Object>) ((List<Object>) ((Map<String, Object>) parts[0]).get('items'))[0];
            System.assertEquals('ZZTEST statement', one.get('text'));
            System.assertEquals('ZZTEST choice', one.get('label'));
            System.assertEquals(new List<Object>(), get('answers', bo).get('parts'));
            for (String p : new List<String>{ 'checkins', 'answers' }) System.assertEquals(404, get(p, old).get('_status'), p);
            // No other way to a score: not the scores page, not a read of their own.
            ask('wcfapp/v1/scores', new Map<String, String>{ 'id' => who('Ann').Id }, null);
            WCF_AppApi.doGet();
            System.assertEquals(403, RestContext.response.statusCode);
            try { System.assertEquals(0, [SELECT PCL5_Total__c FROM Assessment_Result__c WITH USER_MODE].size()); } catch (QueryException e) { System.assertNotEquals(null, e); }
        }
    }

    @IsTest static void theResiliencyTrackSeesTheSameInAClassOnly() {
        Id ann = seat('Ann'), old = seat('Old'), bo = seat('Bo');
        User u = WCF_AppTestRoles.onTrack('res', RES);
        update new Contact(Id = who('Bo').Id, WCF_Staff_User__c = u.Id);
        System.runAs(u) {
            WCF_AppSafety.reset();
            System.assert(JSON.serialize(get('class', null)).contains('"highRisk":true'));
            Map<String, Object> d = get('person', ann);
            System.assertEquals(200, d.get('_status'), JSON.serialize(d));
            System.assertEquals(true, d.get('scores'));
            System.assertEquals(true, d.get('answers'));
            System.assertEquals('555-0100', ((Map<String, Object>) d.get('contact')).get('phone'));
            System.assertEquals(1, ((List<Object>) d.get('followUps')).size(), 'high-risk ones only');
            System.assert(!JSON.serialize(d).contains('what was said'));
            for (String p : new List<String>{ 'intake', 'checkins', 'answers' }) System.assertEquals(200, get(p, ann).get('_status'), p);
            Test.startTest();
            for (String p : new List<String>{ 'person', 'intake', 'checkins', 'answers' }) {
                System.assertEquals(404, get(p, old).get('_status'), 'a class that is over: ' + p);
                System.assertEquals('own_record', get(p, bo).get('error'), p);
            }
            // No other way to a score: not the scores page, not a read of their own.
            ask('wcfapp/v1/scores', new Map<String, String>{ 'id' => who('Ann').Id }, null);
            WCF_AppApi.doGet();
            System.assertEquals(403, RestContext.response.statusCode);
            try { System.assertEquals(0, [SELECT PCL5_Total__c FROM Assessment_Result__c WITH USER_MODE].size()); } catch (QueryException e) { System.assertNotEquals(null, e); }
        }
    }

    @IsTest static void classPlanningAloneAndOtherTracksGetNoScores() {
        Id ann = seat('Ann');
        System.runAs(WCF_AppTestRoles.staff('plan', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' })) {
            WCF_AppSafety.reset();
            Map<String, Object> d = get('person', ann);
            System.assertEquals(200, d.get('_status'), JSON.serialize(d));
            System.assertEquals(false, d.get('scores'));
            for (String p : new List<String>{ 'intake', 'checkins', 'answers' }) System.assertEquals(403, get(p, ann).get('_status'), p);
            System.assertEquals(null, d.get('contact'));
            System.assertEquals(null, d.get('followUps'));
            System.assert(!JSON.serialize(get('class', null)).contains('"highRisk":true'));
        }
        System.runAs(WCF_AppTestRoles.onTrack('dog', 'WCF_Canine_Track')) {
            WCF_AppSafety.reset();
            for (String p : new List<String>{ 'class', 'person', 'intake', 'checkins', 'answers' }) try { System.assertEquals(403, get(p, p == 'class' ? null : ann).get('_status'), p); } catch (NoAccessException e) { System.assertNotEquals(null, e); }
        }
    }

    @IsTest static void nobodyOpensTheirOwn() {
        Id ann = seat('Ann'), k = cohort('ZZTEST People Now');
        User u = WCF_AppTestRoles.onTrack('own', FAC);
        update new Contact(Id = who('Ann').Id, WCF_Staff_User__c = u.Id);
        WCF_AppSafety.reset();
        System.runAs(u) {
            for (String p : new List<String>{ 'person', 'intake', 'checkins', 'answers' }) {
                Map<String, Object> d = get(p, ann);
                System.assertEquals(403, d.get('_status'));
                System.assertEquals('own_record', d.get('error'));
            }
            for (Object o : (List<Object>) get('class', k).get('people')) {
                Map<String, Object> p = (Map<String, Object>) o;
                if (p.get('id') == ann) System.assertEquals(new Set<String>{ 'id', 'name', 'own' }, p.keySet());
            }
        }
    }

    @IsTest static void theyRunTheClassAndNothingBeforeIt() {
        Id k = cohort('ZZTEST People Now'), ann = who('Ann').Id;
        Id question = [SELECT Id FROM WCF_Workbook_Entry__c WHERE Kind__c = 'Question' AND Member__c = :ann].Id;
        System.runAs(WCF_AppTestRoles.onTrack('works', FAC)) {
            ask('wcfapp/v1/run-class/slides', null, new Map<String, Object>{ 'week' => 1, 'base' => null, 'title' => 'ZZTEST', 'count' => 0, 'slides' => '[]' });
            WCF_AppRunClass.doPost();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            ask('wcfapp/v1/run-class/class', new Map<String, String>{ 'id' => k }, null);
            WCF_AppRunClass.doGet();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            ask('wcfapp/v1/class-notes/add', null, new Map<String, Object>{ 'cohort' => k, 'person' => ann, 'tookPart' => null, 'text' => 'Asked good questions' });
            WCF_AppClassNotes.doPost();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            ask('wcfapp/v1/buddies/class', new Map<String, String>{ 'id' => k }, null);
            WCF_AppBuddies.doGet();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            ask('wcfworkbook/v1/questions', null, null);
            WCF_AppWorkbook.doGet();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            System.assert(RestContext.response.responseBody.toString().contains(question));

            // Salesforce refuses them the follow-ups, nobody can be looked up, and no page about a person opens.
            ask('wcfapp/v1/work', null, null);
            WCF_AppApi.doGet();
            System.assertEquals(403, RestContext.response.statusCode, RestContext.response.responseBody.toString());
            for (String p : new List<String>{ 'person', 'photo', 'intake', 'resiliency', 'k9' }) {
                ask('wcfapp/v1/' + p, p == 'person' || p == 'photo' ? new Map<String, String>{ 'id' => ann } : null, null);
                WCF_AppApi.doGet();
                System.assertEquals(403, RestContext.response.statusCode, p);
            }
            ask('wcfapp/v1/people', null, new Map<String, Object>{ 'q' => 'ZZTESTPeople' });
            WCF_AppApi.doPost();
            System.assertEquals(403, RestContext.response.statusCode);
            ask('wcfapp/v1/tools/find', null, new Map<String, Object>{ 'q' => 'ZZTESTPeople' });
            WCF_AppTools.doPost();
            System.assertEquals(403, RestContext.response.statusCode);
            ask('wcfapp/v1/tools/timeline', new Map<String, String>{ 'id' => ann }, null);
            WCF_AppTools.doGet();
            System.assertEquals(403, RestContext.response.statusCode);
            ask('wcfalerts/v1/feed', null, null);
            WCF_AppAlerts.doGet();
            System.assertEquals(new List<Object>(), said().get('items'));
            System.assertEquals(false, WCF_AppNextClass.allowed(), 'seats and dates stay with class planning');
        }
    }
}
