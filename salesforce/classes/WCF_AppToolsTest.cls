@IsTest
private class WCF_AppToolsTest {
    static User resp;
    /** The test runner with the app and a response duty added (WCF_Safety_Responder), so high-risk follow-ups show. */
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }

    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        Contact ann = new Contact(FirstName = 'Zz', LastName = 'ToolsAnn', Email = 'zz.tools1@example.com',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today.addDays(-30),
            MailingStreet = '100 Main St\nApt 4', MailingCity = 'Jupiter', MailingState = 'FL', MailingPostalCode = '33458');
        Contact dan = new Contact(FirstName = 'Zz', LastName = 'ToolsDan', Email = 'zz.tools2@example.com');
        Contact reg = new Contact(FirstName = 'Zz', LastName = 'ToolsReg', Email = 'zz.tools3@example.com');
        insert new List<Contact>{ ann, dan, reg };
        Cohort__c c = new Cohort__c(Name = 'Tools Test Cohort', Status__c = 'Active', Start_Date__c = today.addDays(-20), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = ann.Id, Cohort__c = c.Id, Status__c = 'Completed',
            Certificate_Sent_On__c = System.now().addDays(-2), Binder_Status__c = 'Ready to Mail');
        insert new List<Wave_Schedule__c>{
            new Wave_Schedule__c(Participant__c = ann.Id, Source_Cohort__c = c.Id, Wave__c = '3-Month', Status__c = 'Scheduled', Due_Date__c = today.addDays(10)),
            new Wave_Schedule__c(Participant__c = ann.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Completed', Due_Date__c = today.addDays(2)),
            new Wave_Schedule__c(Participant__c = ann.Id, Source_Cohort__c = c.Id, Wave__c = 'Course Completion', Status__c = 'Completed', Due_Date__c = today.addDays(-5)),
            new Wave_Schedule__c(Participant__c = ann.Id, Source_Cohort__c = c.Id, Wave__c = '6-Month', Status__c = 'Removed', Due_Date__c = today.addDays(90))
        };
        insert new Assessment_Result__c(Contact__c = ann.Id, Assessment_Wave__c = '30-Day', Administration_Date__c = today.addDays(-1), PCL5_Total__c = 61);
        insert new List<WCF_Program__c>{
            new WCF_Program__c(Contact__c = dan.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
                Service_Dog_Stage__c = 'Fee Paid', Application_Submitted_Date__c = System.now().addHours(-3)),
            new WCF_Program__c(Contact__c = reg.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Registration Started')
        };
        Dog__c d = new Dog__c(Name = 'ZZTEST Toolsdog');
        insert d;
        insert new Placement__c(Dog__c = d.Id, Recipient__c = dan.Id, Placement_Status__c = 'Pending');
        // Whatever the triggers opened is replaced by a known set.
        delete [SELECT Id FROM WCF_Outreach__c];
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Contact__c = ann.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now().addHours(-1)),
            new WCF_Outreach__c(Contact__c = dan.Id, Reason__c = 'Service Dog Application', Status__c = 'Contacted', Opened_On__c = System.now().addDays(-3),
                Last_Update_On__c = System.now().addHours(-2), Last_Update_By__c = 'Kim Other',
                Log__c = '2026-12-18 9:00 AM EST | System | Opened: Service Dog Application (Fee paid online)\n'
                    + '2026-12-19 9:05 AM EST | Kim Other | Contacted: left a message')
        };
        insert new List<Task>{
            new Task(WhoId = dan.Id, Subject = 'Email: We received your service dog application', TaskSubtype = 'Email', Status = 'Completed'),
            new Task(WhoId = dan.Id, Subject = 'Email: [WCF Internal] Assessment summary', TaskSubtype = 'Email', Status = 'Completed')
        };
    }

    static Id contactOf(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Id programOf(String last) { return [SELECT Id FROM WCF_Program__c WHERE Contact__r.LastName = :last LIMIT 1].Id; }

    static Map<String, Object> call(User u, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/tools/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppTools.doGet(); else WCF_AppTools.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> call(String method, String path, Map<String, String> params, Map<String, Object> body) {
        return call(responder(), method, path, params, body);
    }
    static Map<String, Map<String, Object>> byKey(Map<String, Object> r) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) r.get('items')) out.put((String) ((Map<String, Object>) o).get('key'), (Map<String, Object>) o);
        return out;
    }
    static Map<String, Object> eventTitled(Map<String, Object> t, String title) {
        for (Object o : (List<Object>) t.get('events')) if (((Map<String, Object>) o).get('title') == title) return (Map<String, Object>) o;
        return null;
    }
    static String iso(DateTime t) { return t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }

    @IsTest static void findsPeopleCohortsAndDogs() {
        Test.setFixedSearchResults(new List<Id>{ contactOf('ToolsAnn') });
        Map<String, Object> r = call('POST', 'find', null, new Map<String, Object>{ 'q' => 'Tools' });
        System.assertEquals(200, r.get('_status'));
        // Everyone whose last name starts with it, once each, though the index answers with one of them too.
        List<Object> people = (List<Object>) r.get('people');
        System.assertEquals([SELECT COUNT() FROM Contact WHERE LastName LIKE 'Tools%'], people.size());
        Set<Object> ids = new Set<Object>();
        for (Object o : people) {
            System.assert(((String) ((Map<String, Object>) o).get('name')).contains(' Tools'), String.valueOf(o));
            ids.add(((Map<String, Object>) o).get('id'));
        }
        System.assertEquals(people.size(), ids.size());
        Map<String, Object> cohort = (Map<String, Object>) ((List<Object>) r.get('cohorts'))[0];
        System.assertEquals('Tools Test Cohort', cohort.get('name'));
        Map<String, Object> dog = (Map<String, Object>) ((List<Object>) r.get('dogs'))[0];
        System.assertEquals('ZZTEST Toolsdog', dog.get('name'));
        System.assertEquals('Zz ToolsDan', dog.get('handlerName'));
        System.assertEquals(contactOf('ToolsDan'), (Id) dog.get('handlerId'));
        // One letter: names that start with it, so not "ZZTEST Toolsdog" for a T.
        Map<String, Object> t = call('POST', 'find', null, new Map<String, Object>{ 'q' => 't' });
        System.assertEquals('Tools Test Cohort', ((Map<String, Object>) ((List<Object>) t.get('cohorts'))[0]).get('name'));
        for (Object o : (List<Object>) t.get('dogs')) System.assertNotEquals('ZZTEST Toolsdog', ((Map<String, Object>) o).get('name'));
        System.assertEquals(400, call('POST', 'find', null, new Map<String, Object>{ 'q' => '%%' }).get('_status'));
        System.assertEquals(400, call('POST', 'find', null, new Map<String, Object>()).get('_status'));
        // A wildcard is taken literally: "%" matches no cohort named "Tools...".
        Test.setFixedSearchResults(new List<Id>());
        Map<String, Object> lit = call('POST', 'find', null, new Map<String, Object>{ 'q' => 'T%ols' });
        System.assertEquals(0, ((List<Object>) lit.get('cohorts')).size());
    }

    @IsTest static void sinceCountsWhatChanged() {
        Map<String, Object> r = call('GET', 'since', new Map<String, String>{ 'at' => iso(System.now().addDays(-1)) }, null);
        System.assertEquals(200, r.get('_status'));
        Map<String, Map<String, Object>> k = byKey(r);
        System.assertEquals(1, k.get('work').get('count'), 'the high-risk follow-up opened an hour ago (responder)');
        System.assertEquals(1, k.get('updated').get('count'), 'updated by someone else');
        Map<String, Object> row = (Map<String, Object>) ((List<Object>) k.get('updated').get('rows'))[0];
        System.assertEquals('Contacted by Kim Other', row.get('note'));
        System.assertEquals(1, k.get('apps').get('count'));
        System.assertEquals(1, k.get('checkins').get('count'));
        System.assertEquals(0, k.get('stages').get('count'));
        System.assert(!JSON.serialize(r).containsIgnoreCase('PCL5'));

        // Staff without a response duty never learn that a high-risk follow-up exists.
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        Map<String, Object> p = call(plain, 'GET', 'since', new Map<String, String>{ 'at' => iso(System.now().addDays(-1)) }, null);
        System.assertEquals(0, byKey(p).get('work').get('count'));

        System.assertEquals(400, call('GET', 'since', new Map<String, String>{ 'at' => 'yesterday' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'since', new Map<String, String>{ 'at' => iso(System.now().addDays(1)) }, null).get('_status'));
        System.assertEquals(400, call('GET', 'since', new Map<String, String>{ 'at' => iso(System.now().addDays(-40)) }, null).get('_status'));
    }

    @IsTest static void timelineForResiliency() {
        Map<String, Object> t = call('GET', 'timeline', new Map<String, String>{ 'id' => contactOf('ToolsAnn') }, null);
        System.assertEquals(200, t.get('_status'));
        System.assertNotEquals(null, eventTitled(t, 'Resiliency interest form'));
        System.assertNotEquals(null, eventTitled(t, '30-Day check-in handed in'));
        Map<String, Object> due = eventTitled(t, '3-Month check-in due');
        System.assertEquals(true, due.get('upcoming'));
        System.assertEquals('Scheduled', due.get('detail'));
        System.assertEquals(null, eventTitled(t, '30-Day check-in due'), 'handed in already says so');
        System.assertEquals(null, eventTitled(t, '6-Month check-in due'), 'called off before it came up');
        System.assertEquals('Completed', eventTitled(t, 'Course Completion check-in due').get('detail'), 'done, with no answers on file');
        System.assertNotEquals(null, eventTitled(t, 'Placed in Tools Test Cohort').get('cohortId'));
        System.assertNotEquals(null, eventTitled(t, 'Certificate sent'));
        System.assertNotEquals(null, eventTitled(t, 'Follow-up opened: High-Risk Result'), 'a responder sees the flag');
        // Newest first, so what is still coming sits at the top.
        List<Object> evs = (List<Object>) t.get('events');
        System.assertEquals(true, ((Map<String, Object>) evs[0]).get('upcoming'));
        String body = JSON.serialize(t);
        System.assert(!body.containsIgnoreCase('PCL5') && !body.containsIgnoreCase('score'), body);

        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        Map<String, Object> p = call(plain, 'GET', 'timeline', new Map<String, String>{ 'id' => contactOf('ToolsAnn') }, null);
        System.assert(!JSON.serialize(p).containsIgnoreCase('High-Risk'), 'no flag without a response duty');

        System.assertEquals(400, call('GET', 'timeline', new Map<String, String>{ 'id' => 'nope' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'timeline', new Map<String, String>{ 'id' => programOf('ToolsDan') }, null).get('_status'));
    }

    @IsTest static void timelineForServiceDog() {
        Map<String, Object> t = call('GET', 'timeline', new Map<String, String>{ 'id' => contactOf('ToolsDan') }, null);
        System.assertEquals(200, t.get('_status'));
        System.assertNotEquals(null, eventTitled(t, 'Email sent: We received your service dog application'));
        System.assert(!JSON.serialize(t).contains('[WCF Internal]'), 'staff emails are not the person\'s');
        Map<String, Object> logLine = eventTitled(t, 'Contacted: left a message');
        System.assertEquals('Kim Other', logLine.get('by'));
        System.assertEquals('2026-12-19T09:05', logLine.get('at'));
        // Opening is one line, with why, though the log says it too.
        System.assert(((String) eventTitled(t, 'Follow-up opened: Service Dog Application').get('detail')).endsWith(': Fee paid online'));
        System.assertEquals(null, eventTitled(t, 'Opened: Service Dog Application (Fee paid online)'));
        Map<String, Object> matched = eventTitled(t, 'Matched with ZZTEST Toolsdog');
        System.assertEquals('dog', matched.get('page'));
        System.assertEquals([SELECT Id FROM Dog__c WHERE Name = 'ZZTEST Toolsdog'].Id, (Id) matched.get('pageId'));
        System.assertEquals(programOf('ToolsDan'), (Id) eventTitled(t, 'Service dog application submitted').get('pageId'));
        Map<String, Object> fact = (Map<String, Object>) ((List<Object>) t.get('current'))[0];
        System.assertEquals('Fee Paid', fact.get('value'));
    }

    /** A one-on-one session shows to whoever runs them, and to nobody else. */
    @IsTest static void timelineShowsOneOnOneSessions() {
        Id cid = contactOf('ToolsDan');
        insert new WCF_Training_Session__c(Handler__c = cid, Dog__c = [SELECT Id FROM Dog__c WHERE Name = 'ZZTEST Toolsdog'].Id,
            Status__c = 'Scheduled', Starts_At__c = System.now().addDays(3), Minutes__c = 30, Ask__c = 'Zz private ask');
        User trainer = WCF_AppTestRoles.staff('trainer', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Track_K9', 'WCF_Training_Staff' });
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        Map<String, Object> t = call(trainer, 'GET', 'timeline', new Map<String, String>{ 'id' => cid }, null);
        Map<String, Object> s = eventTitled(t, 'One-on-one session');
        System.assertNotEquals(null, s, JSON.serialize(t));
        System.assertEquals(true, s.get('upcoming'));
        System.assertEquals('session', s.get('page'));
        System.assert(!JSON.serialize(t).contains('private ask'), 'never the words');
        Map<String, Object> p = call(plain, 'GET', 'timeline', new Map<String, String>{ 'id' => cid }, null);
        System.assertEquals(null, eventTitled(p, 'One-on-one session'));
        System.assert(!JSON.serialize(p.get('hidden')).contains('sessions'));
    }

    /** Quick search finds events for whoever has the sign-ups page, and never a Private one. */
    @IsTest static void findsEvents() {
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Date day = WCF_AppApi.todayEt().addDays(9);
        insert new List<Campaign>{
            new Campaign(Name = 'ZZTEST Findme open', RecordTypeId = rt, StartDate = day, IsActive = true),
            new Campaign(Name = 'ZZTEST Findme quiet', RecordTypeId = rt, StartDate = day, IsActive = true, App_Listing__c = 'Private') };
        User crew = WCF_AppTestRoles.staff('crew', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' });
        // Someone on a track without event sign-ups, whose access is the same in every org. An admin's profile differs from org to org.
        User plain = WCF_AppTestRoles.onTrack('toolk9', 'WCF_Canine_Track');
        Map<String, Object> ask = new Map<String, Object>{ 'q' => 'Findme' };
        List<Object> found = (List<Object>) call(crew, 'POST', 'find', null, ask).get('events');
        System.assertEquals(1, found.size(), JSON.serialize(found));
        System.assertEquals('ZZTEST Findme open', ((Map<String, Object>) found[0]).get('name'));
        System.assertEquals(0, ((List<Object>) call(plain, 'POST', 'find', null, ask).get('events')).size());
    }

    @IsTest static void timelineForAVolunteerWhoGives() {
        Date today = WCF_AppApi.todayEt();
        Id cid = contactOf('ToolsReg');
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Campaign soon = new Campaign(Name = 'ZZTEST Pantry', RecordTypeId = rt, StartDate = today.addDays(9), EndDate = today.addDays(9), IsActive = true);
        Campaign mailing = new Campaign(Name = 'ZZTEST Newsletter', IsActive = true);
        Campaign invited = new Campaign(Name = 'ZZTEST Quiet evening', RecordTypeId = rt, StartDate = today.addDays(12), EndDate = today.addDays(12), IsActive = true, App_Listing__c = 'Private');
        Campaign asked = new Campaign(Name = 'ZZTEST Cleanup', RecordTypeId = rt, StartDate = today.addDays(15), EndDate = today.addDays(15), IsActive = true);
        insert new List<Campaign>{ soon, mailing, invited, asked };
        insert new List<CampaignMember>{ new CampaignMember(CampaignId = soon.Id, ContactId = cid, Status = 'Responded'), new CampaignMember(CampaignId = mailing.Id, ContactId = cid),
            new CampaignMember(CampaignId = invited.Id, ContactId = cid, Status = 'Responded'), new CampaignMember(CampaignId = asked.Id, ContactId = cid, Status = 'Sent') };
        GW_Volunteers__Volunteer_Job__c job = new GW_Volunteers__Volunteer_Job__c(Name = 'Setup', GW_Volunteers__Campaign__c = soon.Id);
        GW_Volunteers__Volunteer_Job__c quiet = new GW_Volunteers__Volunteer_Job__c(Name = 'ZZTEST Quiet setup', GW_Volunteers__Campaign__c = invited.Id);
        insert new List<GW_Volunteers__Volunteer_Job__c>{ job, quiet };
        insert new List<GW_Volunteers__Volunteer_Hours__c>{
            new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = cid, GW_Volunteers__Volunteer_Job__c = job.Id, GW_Volunteers__Status__c = 'Completed',
                GW_Volunteers__Start_Date__c = today.addDays(-5), GW_Volunteers__Hours_Worked__c = 2.5, GW_Volunteers__Number_of_Volunteers__c = 1),
            new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = cid, GW_Volunteers__Volunteer_Job__c = quiet.Id, GW_Volunteers__Status__c = 'Completed',
                GW_Volunteers__Start_Date__c = today.addDays(-4), GW_Volunteers__Hours_Worked__c = 4, GW_Volunteers__Number_of_Volunteers__c = 1)
        };
        Id donation = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Donation').getRecordTypeId();
        Id home = [SELECT AccountId FROM Contact WHERE Id = :cid].AccountId;
        insert new List<Opportunity>{
            new Opportunity(Name = 'Zz ToolsReg Donation', RecordTypeId = donation, AccountId = home, npsp__Primary_Contact__c = cid, StageName = 'Closed Won', Amount = 1250,
                CloseDate = today.addDays(-20), npe01__Do_Not_Automatically_Create_Payment__c = true),
            new Opportunity(Name = 'Zz ToolsReg golf foursome', RecordTypeId = donation, AccountId = home, npsp__Primary_Contact__c = cid, StageName = 'Closed Won', Amount = 400,
                CloseDate = today.addDays(-10), npe01__Do_Not_Automatically_Create_Payment__c = true)
        };
        User dev = WCF_AppTestRoles.staff('dev', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff', 'WCF_Development' });
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' });
        Test.startTest();
        Map<String, Object> t = call(dev, 'GET', 'timeline', new Map<String, String>{ 'id' => cid }, null);
        System.assertEquals(200, t.get('_status'));
        System.assertNotEquals(null, eventTitled(t, 'Signed up for ZZTEST Pantry'), JSON.serialize(t));
        System.assertEquals(true, eventTitled(t, 'ZZTEST Pantry').get('upcoming'));
        System.assertEquals(soon.Id, (Id) eventTitled(t, 'ZZTEST Pantry').get('pageId'));
        System.assertEquals('ZZTEST Pantry', eventTitled(t, 'Volunteered 2.5 hours').get('detail'));
        System.assertNotEquals(null, eventTitled(t, 'Gave $1,250'), JSON.serialize(t));
        // A payment nobody has sorted yet is never called a gift, and never added to what they gave.
        System.assertNotEquals(null, eventTitled(t, 'Paid $400, not sorted yet'), JSON.serialize(t));
        System.assert(JSON.serialize(t.get('current')).contains('$1,250 in 1 gift'), JSON.serialize(t.get('current')));
        System.assert(!JSON.serialize(t).contains('Newsletter'), 'mailing lists are not events');
        // Being invited is not signing up.
        System.assertNotEquals(null, eventTitled(t, 'Invited to ZZTEST Cleanup'), JSON.serialize(t));
        System.assertEquals(null, eventTitled(t, 'ZZTEST Cleanup'), 'not something they said yes to');
        // An event marked Private is not on the timeline at all, for staff who can read the mark and staff who can't.
        System.assert(!JSON.serialize(t).contains('Quiet') && !JSON.serialize(t).contains('4 hours'), JSON.serialize(t));
        // Other staff lists ask WCF_PersonActivity the same question (Summaries): only the Private one comes back, and a missing id is no trouble.
        System.assertEquals(new Set<Id>{ invited.Id }, WCF_PersonActivity.privateAmong(new Set<Id>{ soon.Id, invited.Id, asked.Id, null }));
        System.assert(JSON.serialize(t.get('current')).contains('2.5 hours in all'), JSON.serialize(t.get('current')));
        // Gifts are for WCF_Development only, and nobody else is told there is something to see.
        Map<String, Object> p = call(plain, 'GET', 'timeline', new Map<String, String>{ 'id' => cid }, null);
        System.assertNotEquals(null, eventTitled(p, 'Volunteered 2.5 hours'));
        System.assert(!JSON.serialize(p).contains('Quiet') && !JSON.serialize(p.get('hidden')).contains('events'), JSON.serialize(p));
        System.assert(!JSON.serialize(p).contains('$') && !JSON.serialize(p).contains('gift'), JSON.serialize(p));
    }

    @IsTest static void ownRecordIsRefused() {
        User plain = WCF_AppTestRoles.staff('self', new List<String>{ WCF_AppTestRoles.APP });
        update new Contact(Id = contactOf('ToolsDan'), WCF_Staff_User__c = plain.Id);
        WCF_AppSafety.reset();
        Map<String, Object> r = call(plain, 'GET', 'timeline', new Map<String, String>{ 'id' => contactOf('ToolsDan') }, null);
        System.assertEquals(403, r.get('_status'));
        System.assertEquals('own_record', r.get('error'));
        Map<String, Object> m = call(plain, 'POST', 'stage', null,
            new Map<String, Object>{ 'id' => programOf('ToolsDan'), 'stage' => 'Interview', 'reason' => 'Moving my own' });
        System.assertEquals(403, m.get('_status'));
    }

    @IsTest static void movesAStageWithAReason() {
        Map<String, Object> rules = call('GET', 'stage', null, null);
        System.assertEquals(true, rules.get('canMove'));
        System.assertEquals(new List<Object>{ 'Registration Started', 'Application Submitted', 'Fee Paid', 'Interview', 'Board Review', 'Approved/Placed', 'Withdrawn' }, rules.get('to'));

        Id pid = programOf('ToolsDan');
        Map<String, Object> r = call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => '  Fee in;\n set the interview ' });
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(true, r.get('available'), 'answers with the Service Dog page');
        System.assertEquals('Interview', [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :pid].Service_Dog_Stage__c);
        Task t = [SELECT Subject, Description, WhoId, Status FROM Task WHERE Subject LIKE 'Service dog stage moved%' LIMIT 1];
        System.assert(t.Subject.startsWith('Service dog stage moved: Fee Paid to Interview (PROG-'), t.Subject);
        System.assertEquals('Fee in; set the interview', t.Description);
        System.assertEquals(contactOf('ToolsDan'), t.WhoId);
        System.assertEquals('Completed', t.Status);

        // It shows on the timeline with who and why, and in "since" (made by this user, so not "by someone else").
        Map<String, Object> tl = call('GET', 'timeline', new Map<String, String>{ 'id' => contactOf('ToolsDan') }, null);
        Boolean seen = false;
        for (Object o : (List<Object>) tl.get('events')) {
            Map<String, Object> e = (Map<String, Object>) o;
            if (((String) e.get('title')).startsWith('Service dog stage moved: Fee Paid to Interview')) {
                seen = true;
                System.assertEquals('Fee in; set the interview', e.get('detail'));
            }
        }
        System.assert(seen);
        System.assertEquals(0, byKey(call('GET', 'since', new Map<String, String>{ 'at' => iso(System.now().addHours(-1)) }, null)).get('stages').get('count'));

        // Same stage again: nothing new written.
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => 'Again' }).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE Subject LIKE 'Service dog stage moved%']);

        // Only the app's stages, a real reason, and only a step that fits.
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Declined', 'reason' => 'Declined' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Withdrawn', 'reason' => 'No why' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Board Review', 'why' => 'resolved', 'reason' => 'Not a close' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Board Review', 'reason' => 'ok' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Board Review', 'reason' => 'x'.repeat(501) }).get('_status'));
        System.assertEquals(409, call('POST', 'stage', null,
            new Map<String, Object>{ 'id' => programOf('ToolsReg'), 'stage' => 'Interview', 'reason' => 'Not sent yet' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, new Map<String, Object>{ 'id' => contactOf('ToolsDan'), 'stage' => 'Interview', 'reason' => 'Wrong id' }).get('_status'));
        System.assertEquals(400, call('POST', 'stage', null, null).get('_status'));

        Test.startTest();   // its own share of queries
        // Approving is what opens the dog pages for them (WCF_Training.mayTrain), and moving back closes them again.
        System.assertEquals(false, WCF_Training.isApproved(contactOf('ToolsDan')));
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => WCF_Training.APPROVED, 'reason' => 'The board said yes' }).get('_status'));
        System.assertEquals(true, WCF_Training.isApproved(contactOf('ToolsDan')));
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE Subject LIKE 'Service dog stage moved: Interview to Approved/Placed%' AND WhoId = :contactOf('ToolsDan')]);
        System.assertEquals(409, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Withdrawn', 'why' => 'resolved', 'reason' => 'Not from here' }).get('_status'));
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => 'Back again' }).get('_status'));
        System.assertEquals(false, WCF_Training.isApproved(contactOf('ToolsDan')));
        Test.stopTest();
    }

    /** Seth, Jan 2 2027: back as well as forward, and nobody is emailed. Entering "Fee Paid" any other way opens a follow-up and emails them. */
    @IsTest static void movesBackWithoutTellingAnyone() {
        Id pid = programOf('ToolsDan'), cid = contactOf('ToolsDan');
        update new Contact(Id = cid, Interest_Status__c = null);
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => 'On it goes' }).get('_status'));
        Integer before = [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :cid];
        WCF_ServiceDogPipeline.runJobInTests = true;
        Test.startTest();
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Fee Paid', 'reason' => 'Too soon' }).get('_status'));
        System.assertEquals(0, Limits.getQueueableJobs(), 'nothing waits to email them');
        System.assertEquals(false, WCF_ProgramRemoval.applying, 'quiet for this move only');
        // Someone who never started Resiliency would get its email at this one stage, so it is refused.
        Map<String, Object> no = call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Application Submitted', 'reason' => 'Further back' });
        System.assertEquals(409, no.get('_status'));
        System.assertEquals('would_email', no.get('error'));
        Test.stopTest();
        System.assertEquals(before, [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :cid]);
        System.assertEquals('Fee Paid', [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :pid].Service_Dog_Stage__c);
        update new Contact(Id = cid, Interest_Status__c = 'Awaiting Cohort');
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Application Submitted', 'reason' => 'Further back' }).get('_status'));
    }

    /** Closing keeps the record, ends the service dog follow-up (and with it the "We tried to reach you" emails), and can be undone. */
    @IsTest static void closesAnOldOneAndPutsItBack() {
        Id pid = programOf('ToolsDan'), cid = contactOf('ToolsDan');
        Id fu = [SELECT Id FROM WCF_Outreach__c WHERE Contact__c = :cid AND Reason__c = 'Service Dog Application' LIMIT 1].Id;
        update new WCF_Outreach__c(Id = fu, Status__c = 'Unable to Reach', Last_Update_On__c = System.now());
        System.assertEquals('emailing', [SELECT Retry_State__c FROM WCF_Outreach__c WHERE Id = :fu].Retry_State__c);
        WCF_Outreach__c risk = new WCF_Outreach__c(Contact__c = cid, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        insert risk;

        Map<String, Object> r = call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Withdrawn', 'why' => 'unreached', 'reason' => 'Called in May and June' });
        System.assertEquals(200, r.get('_status'));
        Map<String, Object> row;
        for (Object o : (List<Object>) r.get('closed')) if ((Id) ((Map<String, Object>) o).get('id') == pid) row = (Map<String, Object>) o;
        System.assertEquals('unreached', row.get('why'));
        for (Object o : (List<Object>) r.get('open')) System.assertNotEquals(pid, (Id) ((Map<String, Object>) o).get('id'));
        Task t = [SELECT Subject, Description FROM Task WHERE WhoId = :cid AND Subject LIKE 'Service dog stage moved: Fee Paid to Withdrawn%'];
        System.assertEquals('Couldn\u2019t reach them: Called in May and June', t.Description);
        WCF_Outreach__c o = [SELECT Status__c, Retry_State__c, Log__c FROM WCF_Outreach__c WHERE Id = :fu];
        System.assertEquals('Closed - Removed', o.Status__c);
        System.assertEquals(null, o.Retry_State__c);
        System.assert(!o.Log__c.contains('May and June'), 'the note is kept once, on the move');
        System.assertEquals('Pending Outreach', [SELECT Status__c FROM WCF_Outreach__c WHERE Id = :risk.Id].Status__c, 'a high-risk follow-up is still owed');
        Test.startTest();
        // They can apply again: nothing holds a new application back.
        WCF_Program__c again = new WCF_Program__c(Contact__c = cid, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Registration Started');
        insert again;
        System.assertEquals('Registration Started', [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :again.Id].Service_Dog_Stage__c);

        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => 'They called back' }).get('_status'));
        System.assertEquals('Interview', [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :pid].Service_Dog_Stage__c);
        // One that was never sent can be closed too.
        System.assertEquals(200, call('POST', 'stage', null, new Map<String, Object>{ 'id' => programOf('ToolsReg'), 'stage' => 'Withdrawn', 'why' => 'deleted', 'reason' => 'A duplicate' }).get('_status'));
        Test.stopTest();
    }

    @IsTest static void leavesARemovalMadeInSalesforceAlone() {
        Id pid = programOf('ToolsDan');
        insert new WCF_Program_Removal__c(Contact__c = contactOf('ToolsDan'), WCF_Program__c = pid, Program__c = WCF_ProgramRemoval.DOG, Outcome__c = 'Withdrew',
            Reason__c = 'Asked to leave the program', Note__c = 'Test removal');
        Map<String, Object> r = call('POST', 'stage', null, new Map<String, Object>{ 'id' => pid, 'stage' => 'Interview', 'reason' => 'Back in' });
        System.assertEquals(409, r.get('_status'));
        System.assertEquals('removed', r.get('error'));
    }

    @IsTest static void binderAddressForTheCheck() {
        Id eid = [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = 'ToolsAnn' LIMIT 1].Id;
        Map<String, Object> a = call('GET', 'address', new Map<String, String>{ 'id' => eid }, null);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals('100 Main St', a.get('street'));
        System.assertEquals('Apt 4', a.get('street2'));
        System.assertEquals('Jupiter', a.get('city'));
        System.assertEquals('FL', a.get('state'));
        System.assertEquals('33458', a.get('postal'));
        update new Program_Enrollment__c(Id = eid, Binder_Status__c = 'Address Needed');
        System.assertEquals(409, call('GET', 'address', new Map<String, String>{ 'id' => eid }, null).get('_status'));
        System.assertEquals(400, call('GET', 'address', new Map<String, String>{ 'id' => contactOf('ToolsAnn') }, null).get('_status'));
    }

    @IsTest static void plumbing() {
        System.assertEquals(404, call('GET', 'nothing', null, null).get('_status'));
        System.assertEquals(404, call('POST', 'since', null, new Map<String, Object>()).get('_status'));
        System.assertEquals(400, call('GET', 'stage', new Map<String, String>{ 'x' => '1' }, null).get('_status'));
        System.assertEquals('2026-12-21T00:30', WCF_AppTools.logEvent('2026-12-21 12:30 AM EST | A | Claimed', null).at);
        System.assertEquals('2026-12-21T12:05', WCF_AppTools.logEvent('2026-12-21 12:05 PM EST | A | Claimed', null).at);
        System.assertEquals('2026-12-21T15:04', WCF_AppTools.logEvent('2026-12-21 3:04 PM EDT | A | Contacted: x | y', null).at);
        System.assertEquals('Contacted: x | y', WCF_AppTools.logEvent('2026-12-21 3:04 PM EDT | A | Contacted: x | y', null).title);
        System.assertEquals(null, WCF_AppTools.logEvent('just a note', null));
        System.assertEquals(null, WCF_AppTools.parseIso('2026-12-21'));
        System.assertNotEquals(null, WCF_AppTools.parseIso('2026-12-21T14:00:00Z'));
    }
}
