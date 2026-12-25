@IsTest
private class WCF_AppReportsTest {
    static User resp;
    /** Calls run as the test runner with a response duty added (WCF_Safety_Responder), so high-risk follow-ups show (WCF_AppSafety). */
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }

    static final Set<String> NEVER = new Set<String>{ 'ZZ-NOTE-TEXT', 'score', 'Log__c', 'Concern_Flags__c' };

    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        Contact fresh = new Contact(FirstName = 'Zz', LastName = 'ReportsNew', Email = 'zz.rep1@example.com', MobilePhone = '555-0101',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today);
        Contact old = new Contact(FirstName = 'Zz', LastName = 'ReportsOld', Email = 'zz.rep2@example.com',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today.addDays(-12));
        Contact member = new Contact(FirstName = 'Zz', LastName = 'ReportsMember', Email = 'zz.rep3@example.com');
        Contact dog = new Contact(FirstName = 'Zz', LastName = 'ReportsDog', Email = 'zz.rep4@example.com', HomePhone = '555-0104');
        Contact dogOld = new Contact(FirstName = 'Zz', LastName = 'ReportsDogOld', Email = 'zz.rep5@example.com');
        Contact vol = new Contact(FirstName = 'Zz', LastName = 'ReportsVolunteer', Email = 'zz.rep6@example.com');
        insert new List<Contact>{ fresh, old, member, dog, dogOld, vol };

        Cohort__c c = new Cohort__c(Name = 'Reports Test Cohort', Status__c = 'Active', Start_Date__c = today.addDays(-20), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = member.Id, Cohort__c = c.Id, Status__c = 'Active');
        insert new Wave_Schedule__c(Participant__c = member.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Lapsed',
            Due_Date__c = today.addDays(-2), Lapsed_On__c = today);
        insert new List<WCF_Program__c>{
            new WCF_Program__c(Contact__c = dog.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
                Service_Dog_Stage__c = 'Application Submitted', Application_Submitted_Date__c = System.now()),
            new WCF_Program__c(Contact__c = dogOld.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
                Service_Dog_Stage__c = 'Interview', Application_Submitted_Date__c = System.now().addDays(-40), Fee_Waived__c = true)
        };
        // Whatever the triggers opened is replaced by a known set.
        delete [SELECT Id FROM WCF_Outreach__c];
        DateTime now = System.now();
        insert new List<WCF_Outreach__c>{
            out(member.Id, 'High-Risk Result', 'Contacted', now.addDays(-4), now.addDays(-3)),
            out(old.Id, 'High-Risk Result', 'Pending Outreach', now.addDays(-2), null),
            out(fresh.Id, 'New Interest', 'Pending Outreach', now, null),
            out(old.Id, 'New Interest', 'Contacted', now.addDays(-12), now),
            out(dog.Id, 'Service Dog Application', 'Pending Outreach', now, null),
            out(dogOld.Id, 'Service Dog Application', 'Follow-up Complete', now.addDays(-40), now.addDays(-20)),
            out(vol.Id, 'Volunteer Application', 'Contacted', now.addDays(-3), now.addDays(-1))
        };
        Lead l = new Lead(FirstName = 'Zz', LastName = 'ReportsInquiry', Company = 'N/A', Email = 'zz.rep7@example.com', Phone = '555-0107',
            LeadSource = 'Website - Contact Us', Inquiry__c = 'How do I help?');
        insert l;
        delete [SELECT Id FROM WCF_Outreach__c WHERE Lead__c = :l.Id];
        insert new WCF_Outreach__c(Lead__c = l.Id, Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = now,
            Details__c = 'How do I help?');
    }

    static WCF_Outreach__c out(Id cid, String reason, String status, DateTime opened, DateTime updated) {
        return new WCF_Outreach__c(Contact__c = cid, Reason__c = reason, Status__c = status, Opened_On__c = opened,
            Last_Update_On__c = updated, Last_Update_By__c = updated == null ? null : 'Zz Staff', Log__c = 'x | Zz Staff | ZZ-NOTE-TEXT');
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(responder()) { WCF_AppApi.doGet(); }
        String raw = RestContext.response.responseBody.toString();
        for (String bad : NEVER) System.assert(!raw.containsIgnoreCase(bad), bad + ' must never be returned');
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(raw);
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, Object> summary(String program, String days) {
        Map<String, Object> r = call('summary', new Map<String, String>{ 'program' => program, 'days' => days });
        System.assertEquals(200, r.get('_status'));
        return r;
    }
    static List<Object> rows(Map<String, Object> r, String key) {
        Map<String, Object> b = (Map<String, Object>) r.get(key);
        System.assertEquals(true, b.get('available'), key + ' should be readable');
        return (List<Object>) b.get('rows');
    }
    /** The row for this test person, or null. */
    static Map<String, Object> row(Map<String, Object> r, String key, String name) {
        for (Object o : rows(r, key)) if (((Map<String, Object>) o).get('name') == name) return (Map<String, Object>) o;
        return null;
    }

    @IsTest static void resiliencyDaily() {
        Map<String, Object> r = summary('resiliency', '1');
        Map<String, Object> risk = row(r, 'risk', 'Zz ReportsMember');
        System.assertEquals('Reports Test Cohort', risk.get('label'), 'high-risk shows the cohort');
        System.assertEquals(true, risk.get('open'), 'contacted high-risk is still open');
        System.assertEquals(null, row(r, 'risk', 'Zz ReportsOld').get('label'), 'not in a cohort yet');
        Map<String, Object> waiting = row(r, 'notContacted', 'Zz ReportsNew');
        System.assertEquals('555-0101', waiting.get('phone'));
        System.assertEquals('Intake Invited', waiting.get('label'));
        System.assertNotEquals(null, waiting.get('outreachId'));
        System.assertNotEquals(null, row(r, 'newInterest', 'Zz ReportsNew'));
        System.assertEquals(null, row(r, 'newInterest', 'Zz ReportsOld'), 'older than the period');
        Map<String, Object> inv = row(r, 'invited', 'Zz ReportsOld');
        System.assertEquals(true, inv.get('remindersDone'));
        System.assertEquals(false, inv.get('possibleDuplicate'));
        System.assertEquals('Contacted', inv.get('outreachStatus'));
        System.assertEquals('Zz Staff', inv.get('outreachBy'));
        System.assertEquals(false, row(r, 'invited', 'Zz ReportsNew').get('remindersDone'));
        Map<String, Object> cohort = row(r, 'current', 'Reports Test Cohort');
        System.assertEquals(1, cohort.get('enrolled'));
        System.assertEquals(1, cohort.get('openRisk'));
        System.assertEquals(1, cohort.get('checkins'));
        System.assertEquals('Reports Test Cohort', row(r, 'checkins', 'Zz ReportsMember').get('cohort'));
        System.assertEquals(1, r.get('newlyLapsed'));
        System.assertNotEquals(null, row(r, 'updated', 'Zz ReportsOld'));
        System.assertEquals(null, row(r, 'updated', 'Zz ReportsMember'), 'recorded before the period');
        System.assertNotEquals(null, row(r, 'earlier', 'Zz ReportsMember'));
        System.assertEquals(null, row(r, 'earlier', 'Zz ReportsDogOld'), 'service dog outreach is on its own summary');
        for (String k : new List<String>{ 'awaiting', 'newIntake', 'past', 'changes', 'formErrors' }) rows(r, k);
    }

    /** Someone in two classes is under the latest, the same one the Resiliency page puts them under. */
    @IsTest static void highRiskShowsTheLatestClass() {
        Date today = WCF_AppApi.todayEt();
        Cohort__c old = new Cohort__c(Name = 'Reports Earlier Cohort', Status__c = 'Completed', Start_Date__c = today.addDays(-200));
        insert old;
        insert new Program_Enrollment__c(Contact__c = [SELECT Id FROM Contact WHERE LastName = 'ReportsMember'].Id, Cohort__c = old.Id, Status__c = 'Completed');
        Map<String, Object> r = summary('resiliency', '1');
        System.assertEquals('Reports Test Cohort', row(r, 'risk', 'Zz ReportsMember').get('label'));
        System.assertEquals(1, row(r, 'current', 'Reports Test Cohort').get('openRisk'));
        System.assertEquals(0, row(r, 'past', 'Reports Earlier Cohort').get('openRisk'));
    }

    @IsTest static void resiliencyWeeklyMovesTheLine() {
        Map<String, Object> r = summary('resiliency', '7');
        System.assertNotEquals(null, row(r, 'updated', 'Zz ReportsMember'));
        System.assertEquals(null, row(r, 'earlier', 'Zz ReportsMember'), 'nobody is listed twice');
    }

    @IsTest static void serviceDog() {
        Map<String, Object> r = summary('service-dog', '1');
        Map<String, Object> app = row(r, 'newApps', 'Zz ReportsDog');
        System.assertEquals('Not recorded', app.get('fee'));
        System.assertEquals(0, app.get('days'));
        System.assertEquals(null, row(r, 'newApps', 'Zz ReportsDogOld'));
        Map<String, Object> old = row(r, 'open', 'Zz ReportsDogOld');
        System.assertEquals('Waived', old.get('fee'));
        System.assertEquals(40, old.get('days'));
        System.assertEquals(false, old.get('resiliencyDone'));
        System.assertEquals('Follow-up Complete', old.get('outreachStatus'));
        System.assertEquals('555-0104', row(r, 'waiting', 'Zz ReportsDog').get('phone'), 'home phone when there is no other');
        System.assertNotEquals(null, row(r, 'earlier', 'Zz ReportsDogOld'));
        Integer interviews = 0;
        for (Object o : (List<Object>) r.get('stages')) if (((Map<String, Object>) o).get('stage') == 'Interview') interviews = (Integer) ((Map<String, Object>) o).get('count');
        System.assertEquals(1, interviews);
        for (String k : new List<String>{ 'dogDone', 'dogWaiting', 'dogOverdue', 'dogNotSent', 'dogUpcoming', 'updated' }) rows(r, k);
    }

    @IsTest static void dogCheckins() {
        Date today = WCF_AppApi.todayEt();
        // Check-ins are only scheduled once the form and key are set up (as in WCF_DogFollowUpReportTest).
        WCF_DogFollowUp.todayOverride = today;
        WCF_DogFollowUp.keyOverride = 'test-key';
        WCF_DogFollowUp.formOverride = 'https://example.tfaforms.net/99';
        Contact h = [SELECT Id FROM Contact WHERE LastName = 'ReportsDogOld' LIMIT 1];
        Litter__c l = new Litter__c(Name = new List<String>(WCF_DogFollowUp.COVERED_LITTERS)[0]); // check-ins cover named litters only
        insert l;
        Dog__c d = new Dog__c(Name = 'Zz Rex', Litter__c = l.Id);
        insert d;
        Placement__c p = new Placement__c(Dog__c = d.Id, Recipient__c = h.Id, Placement_Date__c = today.addDays(-8), Placement_Status__c = 'Active');
        insert p;
        List<Dog_Follow_Up__c> fs = [SELECT Id FROM Dog_Follow_Up__c WHERE Placement__c = :p.Id ORDER BY Due_Date__c LIMIT 4];
        System.assertEquals(4, fs.size(), 'a placement schedules its check-ins');
        update new List<Dog_Follow_Up__c>{
            new Dog_Follow_Up__c(Id = fs[0].Id, Status__c = 'Reminded', Due_Date__c = today.addDays(-2), Invited_On__c = today.addDays(-2), Reminder_Count__c = 2),
            new Dog_Follow_Up__c(Id = fs[1].Id, Status__c = 'Overdue', Due_Date__c = today.addDays(-12), Overdue_On__c = today.addDays(-4)),
            new Dog_Follow_Up__c(Id = fs[2].Id, Status__c = 'Scheduled', Due_Date__c = today.addDays(-1)),
            new Dog_Follow_Up__c(Id = fs[3].Id, Status__c = 'Scheduled', Due_Date__c = today.addDays(3))
        };
        insert new Dog_Behavior_Assessment__c(Dog__c = d.Id, Placement__c = p.Id, Handler__c = h.Id, Check_In__c = 'Month 1', Completed_On__c = System.now());
        Map<String, Object> r = summary('service-dog', '7');
        System.assertEquals('Zz Rex', ((Map<String, Object>) rows(r, 'dogDone')[0]).get('dog'));
        System.assertEquals(2, ((Map<String, Object>) rows(r, 'dogWaiting')[0]).get('reminders'));
        System.assertEquals(1, rows(r, 'dogOverdue').size());
        System.assertEquals(1, rows(r, 'dogNotSent').size());
        System.assertEquals(1, rows(r, 'dogUpcoming').size());
        System.assertEquals(WCF_DogFollowUp.REMINDER_DAYS, r.get('dogReminderMax'));
    }

    @IsTest static void community() {
        Map<String, Object> r = summary('community', '1');
        Map<String, Object> inq = row(r, 'waiting', 'Zz ReportsInquiry');
        System.assertEquals('How do I help?', inq.get('details'));
        System.assertEquals('555-0107', inq.get('phone'));
        System.assertEquals(null, inq.get('personId'), 'a Lead has no person page');
        System.assertNotEquals(null, inq.get('leadId'));
        System.assertNotEquals(null, row(r, 'received', 'Zz ReportsInquiry'));
        System.assertNotEquals(null, row(r, 'updated', 'Zz ReportsVolunteer'));
        System.assertEquals(null, r.get('skills'), 'weekly only');
        System.assertEquals(true, ((Map<String, Object>) summary('community', '7').get('skills')).get('available'));
        // The work list shows the Lead's name too.
        Boolean named = false;
        for (Object o : (List<Object>) call('work', new Map<String, String>{ 'filter' => 'community' }).get('items'))
            if (((Map<String, Object>) o).get('personName') == 'Zz ReportsInquiry') named = true;
        System.assert(named, 'lead name in the work list');
    }

    @IsTest static void communityEvents() {
        Contact v = [SELECT Id FROM Contact WHERE LastName = 'ReportsVolunteer' LIMIT 1];
        Date day = WCF_AppApi.todayEt().addDays(10);
        Campaign c = new Campaign(Name = 'Zz Pantry Day', RecordTypeId = WCF_EventSignups.rtId(), IsActive = true, StartDate = day, EndDate = day);
        insert c;
        if ([SELECT COUNT() FROM CampaignMemberStatus WHERE CampaignId = :c.Id AND Label = 'Confirmed'] == 0)
            insert new CampaignMemberStatus(CampaignId = c.Id, Label = 'Confirmed', SortOrder = 50);
        Contact asked = new Contact(FirstName = 'Zz', LastName = 'ReportsAsked');
        insert asked;
        insert new List<CampaignMember>{ new CampaignMember(CampaignId = c.Id, ContactId = v.Id, Status = 'Confirmed'),
            new CampaignMember(CampaignId = c.Id, ContactId = asked.Id, Status = 'Sent') };
        Map<String, Object> r = summary('community', '1');
        System.assertEquals(null, row(r, 'signups', 'Zz ReportsAsked'), 'only invited');
        System.assertEquals('Zz Pantry Day', row(r, 'signups', 'Zz ReportsVolunteer').get('event'));
        Map<String, Object> ev = row(r, 'events', 'Zz Pantry Day');
        System.assertEquals(1, ev.get('confirmed'));
        System.assertEquals(1, ev.get('total'));
        System.assertEquals(false, ev.get('past'));
    }

    /** An event marked Private, such as an invite-only one, is never on a summary: not the event, not who signed up for it. */
    @IsTest static void privateEventsNeverShow() {
        Contact v = [SELECT Id FROM Contact WHERE LastName = 'ReportsVolunteer' LIMIT 1];
        Date day = WCF_AppApi.todayEt().addDays(10);
        Campaign pantry = new Campaign(Name = 'Zz Pantry Day', RecordTypeId = WCF_EventSignups.rtId(), IsActive = true, StartDate = day, EndDate = day);
        Campaign quiet = new Campaign(Name = 'Zz Quiet Evening', RecordTypeId = WCF_EventSignups.rtId(), IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Private');
        insert new List<Campaign>{ pantry, quiet };
        if ([SELECT COUNT() FROM CampaignMemberStatus WHERE CampaignId = :quiet.Id AND Label = 'Confirmed'] == 0)
            insert new CampaignMemberStatus(CampaignId = quiet.Id, Label = 'Confirmed', SortOrder = 50);
        insert new CampaignMember(CampaignId = quiet.Id, ContactId = v.Id, Status = 'Confirmed');
        Map<String, Object> r = summary('community', '1');
        System.assertEquals(null, row(r, 'signups', 'Zz ReportsVolunteer'), 'a sign-up for a Private event');
        System.assertEquals(null, row(r, 'events', 'Zz Quiet Evening'), 'a Private event');
        System.assertNotEquals(null, row(r, 'events', 'Zz Pantry Day'), 'other events still show');
    }

    @IsTest static void rejectsOtherInput() {
        for (Map<String, String> p : new List<Map<String, String>>{
            new Map<String, String>(), new Map<String, String>{ 'program' => 'finance', 'days' => '1' },
            new Map<String, String>{ 'program' => 'community', 'days' => '30' }, new Map<String, String>{ 'program' => 'community' } })
            System.assertEquals(400, call('summary', p).get('_status'));
    }

    @IsTest static void midnightIsEastern() {
        System.assertEquals(DateTime.newInstanceGmt(2026, 12, 21, 5, 0, 0), WCF_AppReports.midnightEt(Date.newInstance(2026, 12, 21)));
        System.assertEquals(DateTime.newInstanceGmt(2026, 7, 4, 4, 0, 0), WCF_AppReports.midnightEt(Date.newInstance(2026, 7, 4)));
    }

    /** Someone with no access to the records gets a page of "not available" lists, not an error. */
    @IsTest static void noAccessIsNotAnError() {
        Profile p = [SELECT Id FROM Profile WHERE Name IN ('Minimum Access - Salesforce', 'Standard User') ORDER BY Name LIMIT 1];
        User u = new User(ProfileId = p.Id, LastName = 'ZzReports', Email = 'zz.reports.user@example.com', Alias = 'zzrep',
            Username = 'zz.reports.' + System.now().getTime() + '@example.com', TimeZoneSidKey = 'America/New_York',
            LocaleSidKey = 'en_US', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
        System.runAs(u) {
            for (String program : WCF_AppReports.PROGRAMS) {
                Map<String, Object> r = WCF_AppReports.summary(program, 7);
                System.assertEquals(false, ((Map<String, Object>) r.get('updated')).get('available'), program);
            }
        }
    }
}
