/** WCF_PersonMerge and WCF_AppMerge, with made-up people and real Salesforce merges (rolled back after each test). */
@IsTest
private class WCF_PersonMergeTest {
    static final Date BORN = Date.newInstance(1984, 3, 9);

    @TestSetup
    static void data() {
        User asker = WCF_AppTestRoles.staff('Asker', new List<String>{ WCF_AppTestRoles.APP });
        User decider = WCF_AppTestRoles.staff('Decider', new List<String>{ WCF_AppTestRoles.APP });
        WCF_AppTestRoles.staff('Other', new List<String>{ WCF_AppTestRoles.APP });
        delete [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Record merge'];
        insert new WCF_Decision_Authority__c(Request_Type__c = 'Record merge', Active__c = true, Approver__c = decider.Id, Second_Review__c = 'Never', Expires_After_Days__c = 7, Status__c = 'Recommended');
        Contact keep = new Contact(FirstName = 'Zeke', LastName = 'ZZTEST Pair', Email = 'zeke.one@example.org', MobilePhone = '(555) 010-4411', Description = 'First note', LeadSource = 'Web',
            Interest_Status__c = 'Declined', MailingStreet = '1 Sample Way', MailingCity = 'Jacksonville', MailingState = 'FL', MailingPostalCode = '32202');
        Contact gone = new Contact(FirstName = 'Zeke', LastName = 'ZZTEST Pair', Email = 'zeke.two@example.org', MobilePhone = '555-010-4411', HomePhone = '555-010-7788', Birthdate = BORN,
            Description = 'Second note', LeadSource = 'Phone Inquiry', DoNotCall = true, Study_ID__c = 'ZZTEST-1', Research_Consent__c = 'Declined',
            MailingStreet = '22 Second St', MailingCity = 'Orlando', MailingState = 'FL', MailingPostalCode = '32801');
        Contact kin = new Contact(FirstName = 'Kin', LastName = 'ZZTEST Kin');
        insert new List<Contact>{ keep, gone, kin };
    }

    static Map<String, User> users;
    static User u(String n) {
        if (users == null) { users = new Map<String, User>(); for (User x : [SELECT Id, LastName FROM User WHERE LastName IN ('ZZTEST Asker', 'ZZTEST Decider', 'ZZTEST Other')]) users.put(x.LastName.removeStart('ZZTEST '), x); }
        return users.get(n);
    }
    static Contact keep() { return [SELECT Id, AccountId FROM Contact WHERE LastName = 'ZZTEST Pair' AND LeadSource = 'Web' LIMIT 1]; }
    static Contact gone() { return [SELECT Id, AccountId FROM Contact WHERE LastName = 'ZZTEST Pair' AND LeadSource = 'Phone Inquiry' LIMIT 1]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmerge/v1/' + route;
        req.httpMethod = method;
        if (params != null) for (String k : params.keySet()) req.addParameter(k, params.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppMerge.doGet(); else WCF_AppMerge.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, Object> pair(Id keep, Id gone) { return call('GET', 'pair', new Map<String, String>{ 'keep' => keep, 'gone' => gone }, null); }
    static Map<String, Object> cmp(Map<String, Object> r) { return (Map<String, Object>) r.get('compare'); }

    static Map<String, Object> ask(Id keep, Id gone, Map<String, Object> picks) {
        Map<String, Object> r;
        System.runAs(u('Asker')) {
            r = call('POST', 'ask', null, new Map<String, Object>{ 'keep' => keep, 'gone' => gone, 'picks' => picks, 'reason' => 'Same phone, confirmed on a call today.', 'seen' => cmp(pair(keep, gone)).get('seen') });
        }
        return r;
    }
    static Map<String, Object> approve(Id mid) {
        Id req = [SELECT Request__c FROM WCF_Merge__c WHERE Id = :mid].Request__c;
        System.runAs(u('Decider')) { update new WCF_Approval_Request__c(Id = req, Status__c = 'Approved'); }
        return null;
    }
    static Map<String, Object> post(String who, String route, Map<String, Object> body) {
        Map<String, Object> r;
        System.runAs(u(who)) { r = call('POST', route, null, body); }
        return r;
    }

    /** One of nearly everything that can hang on a person. */
    static Map<String, Id> attach() {
        Contact k = keep(), g = gone();
        Contact kin = [SELECT Id FROM Contact WHERE LastName = 'ZZTEST Kin'];
        Campaign both = new Campaign(Name = 'ZZTEST both', IsActive = true), only = new Campaign(Name = 'ZZTEST only', IsActive = true);
        insert new List<Campaign>{ both, only };
        insert new List<CampaignMember>{ new CampaignMember(ContactId = k.Id, CampaignId = both.Id, Status = 'Sent'),
            new CampaignMember(ContactId = g.Id, CampaignId = both.Id, Status = 'Responded'), new CampaignMember(ContactId = g.Id, CampaignId = only.Id, Status = 'Sent') };
        Task t = new Task(WhoId = g.Id, Subject = 'Called', Status = 'Completed');
        Assessment_Result__c a = new Assessment_Result__c(Contact__c = g.Id, Assessment_Wave__c = '30-Day', Administration_Date__c = Date.today());
        WCF_Program__c p = new WCF_Program__c(Contact__c = g.Id);
        Program_Enrollment__c e = new Program_Enrollment__c(Contact__c = g.Id);
        Opportunity o = new Opportunity(Name = 'ZZTEST gift', StageName = 'Closed Won', Amount = 50, CloseDate = Date.today(), AccountId = g.AccountId, npsp__Primary_Contact__c = g.Id);
        WCF_Time_Entry__c old = new WCF_Time_Entry__c(Contact__c = g.Id, Worked_On__c = Date.today().addDays(-3), Minutes__c = 20, Activity__c = 'Outreach and follow-up', Program__c = 'Resiliency');
        WCF_Volunteer_Agreement__c agreed = new WCF_Volunteer_Agreement__c(Contact__c = g.Id, Agreed_On__c = System.now(), Version__c = '2026-12-23', Wording__c = 'I agree.', Source__c = 'WCF app');
        WCF_Event_Note__c said = new WCF_Event_Note__c(Contact__c = g.Id, Campaign__c = only.Id, Rating__c = 'Good job');
        insert t; insert a; insert p; insert e; insert o; insert old; insert agreed; insert said;
        WCF_Event_Plan__c plan = new WCF_Event_Plan__c(Campaign__c = only.Id);
        insert plan;
        WCF_Event_Guest__c seat = new WCF_Event_Guest__c(Event_Plan__c = plan.Id, Contact__c = g.Id, Sharing__c = 'Share', Bio__c = 'Hello');
        insert seat;
        // Volunteer work outside an event, waiting for WCF.
        WCF_VolunteerHours.log(g.Id, WCF_VolunteerHours.read(new Map<String, Object>{ 'day' => String.valueOf(WCF_AppApi.todayEt()), 'hours' => 2, 'kind' => 'Something else', 'place' => 'In the community', 'details' => 'Helped out' }, 365));
        insert new WCF_Class_Note__c(Contact__c = g.Id, Took_Part__c = 'Took part');
        insert new WCF_Doctor__c(Contact__c = g.Id, Doctor_Name__c = 'Dr. Zz');
        insert new WCF_Doctor_Contact__c(Contact__c = g.Id, Way__c = 'Call', State__c = 'Voicemail');
        insert new WCF_Training_Session__c(Handler__c = g.Id, Status__c = 'Asked', Ask__c = 'Help with heel');
        insert new WCF_Form_Time__c(Contact__c = g.Id, Form__c = 'Baseline', Seconds__c = 300);
        WCF_CohortSeats.systemOffer = true; // a seat offer without a class: the seat rules aren't what is tested here
        insert new WCF_Seat_Offer__c(Contact__c = g.Id, Status__c = 'Declined');
        WCF_CohortSeats.systemOffer = false;
        // The member community: a post, the groups they are in, their own choices, a conversation from either side, a message, and a block.
        WCF_Community_Group__c walkers = new WCF_Community_Group__c(Name = 'ZZTEST walkers', Kind__c = 'Group', Active__c = true);
        insert walkers;
        WCF_Community_Conversation__c talk = new WCF_Community_Conversation__c(Person_A__c = g.Id, Person_B__c = kin.Id), back = new WCF_Community_Conversation__c(Person_A__c = kin.Id, Person_B__c = g.Id);
        insert new List<WCF_Community_Conversation__c>{ talk, back };
        insert new List<SObject>{ new WCF_Community_Post__c(Author__c = g.Id, Space__c = 'Graduates', Body__c = 'Hello', Status__c = 'Shown'),
            new WCF_Community_Post__c(About__c = g.Id, About_Answer__c = 'Yes', Space__c = 'WCF', Body__c = 'A good month', Status__c = 'Shown'),
            new WCF_Community_Membership__c(Group__c = walkers.Id, Member__c = g.Id), new WCF_Community_Member__c(Member__c = g.Id, Messages_On__c = true),
            new WCF_Community_Message__c(Conversation__c = talk.Id, Sender__c = g.Id, Body__c = 'Hello', Status__c = 'Shown') };
        insert new List<WCF_Community_Block__c>{ new WCF_Community_Block__c(Blocker__c = g.Id, Blocked__c = kin.Id), new WCF_Community_Block__c(Blocker__c = kin.Id, Blocked__c = g.Id) };
        // The Fitness page: a workout, a challenge joined, sets from a lifting program, a workout they built, and the choice to share.
        WCF_Fitness_Item__c walk = new WCF_Fitness_Item__c(Kind__c = 'Challenge', Title__c = 'ZZTEST walk');
        insert walk;
        insert new List<SObject>{ new WCF_Workout_Log__c(Member__c = g.Id, Done_On__c = Date.today(), Activity__c = 'Walking', Minutes__c = 20),
            new WCF_Challenge_Entry__c(Member__c = g.Id, Item__c = walk.Id), new WCF_Workbook_Entry__c(Member__c = g.Id, Side__c = 'Class', Number__c = 1, Kind__c = 'Note', Body__c = 'A note'), new WCF_Lift_Log__c(Member__c = g.Id, Week__c = 1, Day__c = 1, Slot__c = 1, Exercise__c = 'Goblet squat', Sets__c = '8x25'),
            new WCF_Member_Workout__c(Member__c = g.Id, Title__c = 'ZZTEST own', Plan__c = 'Plank | 3 | 30 sec |  | '),
            new WCF_Fitness_Choice__c(Member__c = g.Id, Shares__c = true, Shared_From__c = Date.today(), Agreed_Version__c = '1') };
        insert new WCF_Leader_Result__c(Member__c = g.Id, Event__c = 'squat', List__c = 'Men', Mark__c = 225, Done_On__c = Date.today(), State__c = 'Posted');
        insert new WCF_Lab_Report__c(Member__c = g.Id, Taken_On__c = Date.today());
        // A heat they marked for a dog they had.
        Dog__c dog = new Dog__c(Name = 'ZZTEST merge dog');
        insert dog;
        insert new WCF_Dog_Heat__c(Dog__c = dog.Id, Handler__c = g.Id, First_Signs_On__c = Date.today());
        insert new List<SObject>{ new WCF_Feeding_Plan__c(Dog__c = dog.Id, Handler__c = g.Id, Starts_On__c = Date.today()), new WCF_Feeding_Day__c(Dog__c = dog.Id, Handler__c = g.Id, Day__c = Date.today(), Stool__c = 2) };
        insert new WCF_Staff_Message__c(Contact__c = g.Id, Way__c = 'App', State__c = 'Sent', Body__c = 'Hello');
        insert new WCF_Dog_Emergency__c(Handler__c = g.Id, Care__c = 'Call my brother');
        insert new Note(ParentId = g.Id, Title = 'Old note', Body = 'hello');
        insert new Attachment(ParentId = g.Id, Name = 'old.txt', Body = Blob.valueOf('hello'));
        insert new npe4__Relationship__c(npe4__Contact__c = g.Id, npe4__RelatedContact__c = kin.Id, npe4__Type__c = 'Friend', npe4__Status__c = 'Current');
        insert new ContentVersion(Title = 'ZZTEST file', PathOnClient = 'zz.txt', VersionData = Blob.valueOf('x'), FirstPublishLocationId = g.Id);
        return new Map<String, Id>{ 'both' => both.Id, 'only' => only.Id, 'task' => t.Id, 'check' => a.Id, 'program' => p.Id, 'class' => e.Id, 'gift' => o.Id, 'time' => old.Id,
            'agreed' => agreed.Id, 'said' => said.Id, 'seat' => seat.Id, 'kin' => kin.Id };
    }
    static void allOn(Map<String, Id> x, Id person, String stage) {
        // Three queries for everything that hangs on the person (one may name 20 kinds of record at most), so the 100 a test may use go to the merge.
        Contact them = [SELECT (SELECT Id FROM Tasks), (SELECT Id FROM Assessment_Results__r), (SELECT Id FROM WCF_Programs__r), (SELECT Id FROM Program_Enrollments__r),
            (SELECT Id FROM WCF_Time_Entries__r), (SELECT Id FROM WCF_Volunteer_Agreements__r), (SELECT Id FROM WCF_Event_Notes__r), (SELECT Id FROM WCF_Event_Seats__r), (SELECT Id FROM npsp__Opportunities__r),
            (SELECT Id FROM GW_Volunteers__Volunteer_Hours__r WHERE Work_Details__c = 'Helped out'), (SELECT Id FROM Notes), (SELECT Id FROM Attachments), (SELECT Id FROM WCF_Training_Sessions__r), (SELECT Id FROM WCF_Dog_Emergency_Pages__r), (SELECT Id FROM WCF_Dog_Heats__r), (SELECT Id FROM WCF_Workbook_Entries__r), (SELECT Id FROM WCF_Doctors__r), (SELECT Id FROM WCF_Lab_Reports__r),
            (SELECT Id, CampaignId FROM CampaignMembers), (SELECT Id FROM npe4__Relationships__r WHERE npe4__RelatedContact__c = :x.get('kin')) FROM Contact WHERE Id = :person];
        Contact more = [SELECT (SELECT Id FROM WCF_Community_Posts__r), (SELECT Id FROM WCF_Community_Posts_About__r), (SELECT Id FROM WCF_Community_Memberships__r), (SELECT Id FROM WCF_Community_Choices__r), (SELECT Id FROM WCF_Conversations_A__r),
            (SELECT Id FROM WCF_Conversations_B__r), (SELECT Id FROM WCF_Community_Messages__r), (SELECT Id FROM WCF_Community_Blocks__r), (SELECT Id FROM WCF_Community_Blocked__r),
            (SELECT Id FROM WCF_Class_Notes__r), (SELECT Id FROM WCF_Form_Times__r), (SELECT Id FROM Seat_Offers__r),
            (SELECT Id FROM WCF_Workout_Logs__r), (SELECT Id FROM WCF_Challenge_Entries__r), (SELECT Id FROM WCF_Lift_Logs__r), (SELECT Id FROM WCF_Fitness_Choices__r), (SELECT Id FROM WCF_Leader_Results__r), (SELECT Id FROM WCF_Member_Workouts__r), (SELECT Id FROM WCF_Staff_Messages__r), (SELECT Id FROM WCF_Doctor_Contacts__r) FROM Contact WHERE Id = :person];
        Contact fed = [SELECT (SELECT Id FROM WCF_Feeding_Plans__r), (SELECT Id FROM WCF_Feeding_Days__r) FROM Contact WHERE Id = :person];
        for (String what : new List<String>{ 'WCF_Feeding_Plans__r', 'WCF_Feeding_Days__r' }) System.assertEquals(1, kids(fed, what).size(), stage + ' ' + what);
        Map<String, String> same = new Map<String, String>{ 'task' => 'Tasks', 'check' => 'Assessment_Results__r', 'program' => 'WCF_Programs__r', 'class' => 'Program_Enrollments__r',
            'time' => 'WCF_Time_Entries__r', 'agreed' => 'WCF_Volunteer_Agreements__r', 'said' => 'WCF_Event_Notes__r', 'seat' => 'WCF_Event_Seats__r', 'gift' => 'npsp__Opportunities__r' };
        for (String what : same.keySet()) System.assert(new Map<Id, SObject>(kids(them, same.get(what))).containsKey(x.get(what)), stage + ' ' + what);
        for (String what : new List<String>{ 'GW_Volunteers__Volunteer_Hours__r', 'Notes', 'Attachments', 'npe4__Relationships__r', 'WCF_Training_Sessions__r', 'WCF_Dog_Emergency_Pages__r', 'WCF_Dog_Heats__r', 'WCF_Workbook_Entries__r', 'WCF_Doctors__r', 'WCF_Lab_Reports__r' })
            System.assertEquals(1, kids(them, what).size(), stage + ' ' + what);
        for (String what : new List<String>{ 'WCF_Community_Posts__r', 'WCF_Community_Memberships__r', 'WCF_Community_Choices__r', 'WCF_Conversations_A__r',
                'WCF_Conversations_B__r', 'WCF_Community_Messages__r', 'WCF_Community_Blocks__r', 'WCF_Community_Blocked__r',
                'WCF_Class_Notes__r', 'WCF_Form_Times__r', 'Seat_Offers__r',
                'WCF_Workout_Logs__r', 'WCF_Challenge_Entries__r', 'WCF_Lift_Logs__r', 'WCF_Fitness_Choices__r', 'WCF_Leader_Results__r', 'WCF_Member_Workouts__r', 'WCF_Staff_Messages__r', 'WCF_Doctor_Contacts__r' })
            System.assertEquals(1, kids(more, what).size(), stage + ' ' + what);
        for (String which : new List<String>{ 'only', 'both' }) {
            Integer signUps = 0;
            for (SObject cm : kids(them, 'CampaignMembers')) if ((Id) cm.get('CampaignId') == x.get(which)) signUps++;
            System.assertEquals(1, signUps, stage + ' ' + which);
        }
        // Salesforce moves the file links itself, after the transaction, so a test sees them only once the app has put them back.
        if (stage != 'merged') System.assertEquals(1, [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :person], stage);
    }
    static List<SObject> kids(Contact them, String what) { List<SObject> rows = them.getSObjects(what); return rows == null ? new List<SObject>() : rows; }

    @IsTest
    static void nothingMergesWithoutAnApproval() {
        Id k = keep().Id, g = gone().Id;
        Map<String, Object> r = ask(k, g, new Map<String, Object>{ 'email' => 'gone' });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('waiting', r.get('state'));
        Id mid = (Id) r.get('id');
        WCF_Merge__c m = [SELECT Request__c, Request__r.Title__c, Request__r.Before__c, Request__r.After__c FROM WCF_Merge__c WHERE Id = :mid];
        System.assert(m.Request__r.After__c.contains('email'), m.Request__r.After__c);
        for (String s : new List<String>{ m.Request__r.Title__c, m.Request__r.Before__c, m.Request__r.After__c }) System.assert(!s.contains('@') && !s.contains('555'), 'no contact details on the request: ' + s);
        System.assertEquals('not_approved', post('Asker', 'run', new Map<String, Object>{ 'id' => mid }).get('error'));
        // Someone who isn't an admin can't approve their own.
        WCF_Admins.cache = new Set<Id>();
        System.runAs(u('Asker')) {
            try { update new WCF_Approval_Request__c(Id = m.Request__c, Status__c = 'Approved'); System.assert(false, 'approved their own request'); }
            catch (DmlException e) { System.assertEquals('own_request', e.getDmlMessage(0)); }
        }
        WCF_Admins.reset();
        approve(mid);
        Test.startTest();
        // One request at a time about either person.
        System.assertEquals('already_asked', ask(k, g, null).get('error'));
        System.runAs(u('Asker')) { System.assertEquals(mid, cmp(pair(k, g)).get('openId')); }   // so the page can link to it
        System.assertEquals('not_yours', post('Other', 'run', new Map<String, Object>{ 'id' => mid }).get('error'));
        // The approval can't be ticked off without the merge.
        System.runAs(u('Asker')) {
            try { update new WCF_Approval_Request__c(Id = m.Request__c, Status__c = 'Done', Done_Evidence__c = 'I did it in Salesforce'); System.assert(false, 'marked done by hand'); }
            catch (DmlException e) { System.assertEquals('merge_page', e.getDmlMessage(0)); }
        }
        System.assertEquals(2, [SELECT COUNT() FROM Contact WHERE Id IN (:k, :g)]);
    }

    /** Both records were offered the same class. The open offer holds the one key a person has for a class; after an undo each has their own again. */
    @IsTest
    static void seatOffersTakeTheKeyOfWhoeverTheyAreWith() {
        Id k = keep().Id, g = gone().Id;
        Date day = Date.today().addDays(30);
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Merge class', Status__c = 'Planned', Capacity__c = 15, Cohort_Type__c = 'Veteran', MailChimp_Segment_ID__c = 123456,
            MailChimp_Tag__c = 'ZZTEST Merge class', Start_Date__c = day, Session_1_Date__c = day);
        insert c;
        WCF_CohortSeats.systemOffer = true;
        WCF_Seat_Offer__c past = new WCF_Seat_Offer__c(Contact__c = k, Cohort__c = c.Id, Status__c = 'Declined'), open = new WCF_Seat_Offer__c(Contact__c = g, Cohort__c = c.Id, Status__c = 'Offered');
        insert new List<WCF_Seat_Offer__c>{ past, open };
        WCF_CohortSeats.systemOffer = false;
        Id mid = (Id) ask(k, g, null).get('id');
        approve(mid);
        Test.startTest();
        Map<String, Object> r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals('merged', r.get('state'), String.valueOf(r));
        String mine = k + ':' + c.Id;
        System.assertEquals(mine, [SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Id = :open.Id].Offer_Key__c);
        System.assertEquals(mine + '#1', [SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Id = :past.Id].Offer_Key__c);
        r = post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' });
        System.assertEquals('undone', r.get('state'), String.valueOf(r));
        Test.stopTest();
        WCF_Seat_Offer__c back = [SELECT Contact__c, Offer_Key__c FROM WCF_Seat_Offer__c WHERE Id = :open.Id];
        System.assertNotEquals(k, back.Contact__c);
        System.assertEquals(back.Contact__c + ':' + c.Id, back.Offer_Key__c);
        System.assert([SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Id = :past.Id].Offer_Key__c.startsWith(mine));
    }

    /** On its own, so the 100 queries a test may use are there for the whole merge and undo below. */
    @IsTest
    static void aMergeRunsOnceAndOnlyTheOneWhoAskedUndoesIt() {
        Id k = keep().Id, g = gone().Id;
        Id mid = (Id) ask(k, g, new Map<String, Object>{ 'email' => 'gone' }).get('id');
        approve(mid);
        Test.startTest();
        System.assertEquals('merged', post('Asker', 'run', new Map<String, Object>{ 'id' => mid }).get('state'));
        System.assertEquals('already_done', post('Asker', 'run', new Map<String, Object>{ 'id' => mid }).get('error'));
        System.assertEquals('not_yours', post('Other', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' }).get('error'));
        System.assertEquals('reason_required', post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'oops' }).get('error'));
        Test.stopTest();
    }

    @IsTest
    static void mergesThenPutsThePersonBack() {
        Id k = keep().Id, g = gone().Id, home = gone().AccountId;
        Map<String, Id> x = attach();
        Id mid = (Id) ask(k, g, new Map<String, Object>{ 'email' => 'gone' }).get('id');
        approve(mid);
        Test.startTest();
        Map<String, Object> r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('merged', r.get('state'));
        System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE Id = :g]);
        allOn(x, k, 'merged');
        Contact c = [SELECT Email, HomePhone, Birthdate, DoNotCall, Description, Study_ID__c, Research_Consent__c, Interest_Status__c, npe01__AlternateEmail__c, MailingStreet FROM Contact WHERE Id = :k];
        System.assertEquals('zeke.two@example.org', c.Email);
        System.assertEquals('zeke.one@example.org', c.npe01__AlternateEmail__c);
        System.assertEquals('555-010-7788', c.HomePhone);
        System.assertEquals(BORN, c.Birthdate);
        System.assertEquals(true, c.DoNotCall);
        System.assert(c.Description.startsWith('First note') && c.Description.endsWith('Second note'), c.Description);
        System.assertEquals('ZZTEST-1', c.Study_ID__c);
        System.assertEquals('Declined', c.Research_Consent__c);
        System.assertEquals('Declined', c.Interest_Status__c);
        System.assertEquals('1 Sample Way', c.MailingStreet);
        WCF_Merge__c m = [SELECT Copy__c, Rows__c, Request__r.Status__c, Request__r.Done_Evidence__c FROM WCF_Merge__c WHERE Id = :mid];
        System.assert(m.Copy__c.contains('zeke.one@example.org') && m.Copy__c.contains('Second note') && m.Rows__c.contains(x.get('task')), 'a copy from before');
        System.assertEquals('Done', m.Request__r.Status__c);

        // Life goes on, then someone notices they were two people.
        update new Contact(Id = k, HomePhone = '555-010-9999');
        Task later = new Task(WhoId = k, Subject = 'After the merge', Status = 'Completed');
        insert later;
        r = post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' });
        Test.stopTest();
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('undone', r.get('state'));
        Map<String, Object> done = (Map<String, Object>) r.get('undo');
        System.assertEquals(0, ((List<Object>) done.get('left')).size(), 'left behind: ' + [SELECT Result__c FROM WCF_Merge__c WHERE Id = :mid].Result__c.right(900));
        System.assertEquals(false, done.get('remade'));
        allOn(x, g, 'undone');
        Contact b = [SELECT Email, HomePhone, Birthdate, DoNotCall, Description, Study_ID__c, AccountId FROM Contact WHERE Id = :g];
        System.assertEquals('zeke.two@example.org', b.Email);
        System.assertEquals('Second note', b.Description);
        System.assertEquals('ZZTEST-1', b.Study_ID__c);
        System.assertEquals(home, b.AccountId);
        System.assertEquals(home, [SELECT AccountId FROM Opportunity WHERE Id = :x.get('gift')].AccountId);
        System.assertEquals('Responded', [SELECT Status FROM CampaignMember WHERE ContactId = :g AND CampaignId = :x.get('both')].Status);
        // The kept record is as it was, except what someone changed since.
        c = [SELECT Email, HomePhone, Birthdate, DoNotCall, Description, Study_ID__c, Research_Consent__c, npe01__AlternateEmail__c FROM Contact WHERE Id = :k];
        System.assertEquals('zeke.one@example.org', c.Email);
        System.assertEquals('555-010-9999', c.HomePhone);
        System.assertEquals(null, c.Birthdate);
        System.assertEquals(false, c.DoNotCall);
        System.assertEquals('First note', c.Description);
        System.assertEquals(null, c.Study_ID__c);
        System.assertEquals(null, c.npe01__AlternateEmail__c);
        System.assertEquals(k, [SELECT WhoId FROM Task WHERE Id = :later.Id].WhoId, 'what was added since stays');
        System.assertEquals('Sent', [SELECT Status FROM CampaignMember WHERE ContactId = :k].Status, 'their own sign-up, as it was');
        System.assertEquals(0, [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :k]);
        System.assertEquals('not_merged', post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' }).get('error'));
    }

    /** On its own: allOn already holds as many kinds of record as one query may, and that test is near the query limit. */
    @IsTest
    static void whatTheySentAsFeedbackGoesAlongAndComesBack() {
        Id k = keep().Id, g = gone().Id;
        WCF_App_Feedback__c f = new WCF_App_Feedback__c(Member__c = g, From_Member__c = true, Kind__c = 'bug', Body__c = 'The page jumps', State__c = 'new');
        insert f;
        // And a Facebook chat staff had linked to the record that goes.
        WCF_Social_Chat__c s = new WCF_Social_Chat__c(Key__c = 'facebook|111|222', Platform__c = 'facebook', Sender__c = '222', Contact__c = g);
        insert s;
        // And a seat on the board, which nobody but the Secretary may change otherwise.
        WCF_Board_Seat__c seat = new WCF_Board_Seat__c(Name = 'ZZTEST Seat', Seat_Type__c = 'Director', Active__c = true, Verified_Basis__c = 'Annual report 2026', Contact__c = g, App_Open__c = true);
        System.runAs(WCF_AppTestRoles.staff('mergesec', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Secretary' })) { insert seat; }
        // And a volunteer who records outreach: the one record moves, and their tasks and records hang on that.
        WCF_Outreach_Volunteer__c v = new WCF_Outreach_Volunteer__c(Contact__c = g, Active__c = true);
        insert v;
        Id mid = (Id) ask(k, g, new Map<String, Object>()).get('id');
        approve(mid);
        Test.startTest();
        Map<String, Object> r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(new List<Object>{ k, true }, seatNow(seat.Id));
        System.assertEquals(k, [SELECT Member__c FROM WCF_App_Feedback__c WHERE Id = :f.Id].Member__c);
        System.assertEquals(k, [SELECT Contact__c FROM WCF_Social_Chat__c WHERE Id = :s.Id].Contact__c);
        System.assertEquals(k, [SELECT Contact__c FROM WCF_Outreach_Volunteer__c WHERE Id = :v.Id].Contact__c);
        r = post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' });
        Test.stopTest();
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(g, [SELECT Member__c FROM WCF_App_Feedback__c WHERE Id = :f.Id].Member__c);
        System.assertEquals(g, [SELECT Contact__c FROM WCF_Social_Chat__c WHERE Id = :s.Id].Contact__c);
        System.assertEquals(g, [SELECT Contact__c FROM WCF_Outreach_Volunteer__c WHERE Id = :v.Id].Contact__c);
        System.assertEquals(new List<Object>{ g, true }, seatNow(seat.Id));
    }
    static List<Object> seatNow(Id id) {
        WCF_Board_Seat__c s = [SELECT Contact__c, App_Open__c FROM WCF_Board_Seat__c WHERE Id = :id];
        return new List<Object>{ s.Contact__c, s.App_Open__c };
    }

    @IsTest
    static void theirBookingsGoAlongAndComeBack() {
        Id k = keep().Id, g = gone().Id;
        WCF_Booking_Kind__c kind = new WCF_Booking_Kind__c(Name = 'ZZTEST Merge call', Track__c = 'community', Who__c = 'everyone', How__c = 'phone', Minutes__c = 30, Notice_Hours__c = 1, Days_Ahead__c = 14);
        insert kind;
        WCF_Booking__c b = new WCF_Booking__c(Contact__c = g, Kind__c = kind.Id, Starts_At__c = System.now().addDays(2), Minutes__c = 30, Status__c = 'Booked');
        insert b;
        Id mid = (Id) ask(k, g, new Map<String, Object>()).get('id');
        approve(mid);
        Test.startTest();
        Map<String, Object> r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(k, [SELECT Contact__c FROM WCF_Booking__c WHERE Id = :b.Id].Contact__c);
        r = post('Asker', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' });
        Test.stopTest();
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(g, [SELECT Contact__c FROM WCF_Booking__c WHERE Id = :b.Id].Contact__c);
    }

    @IsTest
    static void makesThePersonAgainWhenTheRecycleBinIsEmpty() {
        Id k = keep().Id, g = gone().Id;
        update new Contact(Id = g, Interested_in_Volunteering__c = true);
        Map<String, Id> x = attach();
        Id mid = (Id) ask(k, g, null).get('id');
        approve(mid);
        Test.startTest();
        System.assertEquals('merged', post('Asker', 'run', new Map<String, Object>{ 'id' => mid }).get('state'));
        Database.emptyRecycleBin(new List<Id>{ g });
        Map<String, Object> r = post('Decider', 'undo', new Map<String, Object>{ 'id' => mid, 'reason' => 'They are two people after all' });
        Test.stopTest();
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        Map<String, Object> done = (Map<String, Object>) r.get('undo');
        System.assertEquals(true, done.get('remade'));
        System.assertEquals(1, ((List<Object>) done.get('notFilled')).size(), 'volunteer interest is left for staff, so no follow-up opens');
        Id again = (Id) r.get('goneId');
        System.assertNotEquals(g, again);
        Contact b = [SELECT FirstName, Email, Birthdate, Study_ID__c, Interested_in_Volunteering__c FROM Contact WHERE Id = :again];
        System.assertEquals('zeke.two@example.org', b.Email);
        System.assertEquals('ZZTEST-1', b.Study_ID__c);
        System.assertEquals(false, b.Interested_in_Volunteering__c);
        allOn(x, again, 'made again');
    }

    @IsTest
    static void stopsWhenSomethingChangedOrTheApprovalRanOut() {
        Id k = keep().Id, g = gone().Id;
        Id mid = (Id) ask(k, g, null).get('id');
        approve(mid);
        update new Contact(Id = g, Email = 'someone.else@example.org');
        Test.startTest();
        Map<String, Object> r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals('changed_since', r.get('error'));
        System.runAs(u('Asker')) { System.assertEquals(true, call('GET', 'one', new Map<String, String>{ 'id' => mid }, null).get('changed')); }
        System.assertEquals(2, [SELECT COUNT() FROM Contact WHERE Id IN (:k, :g)]);
        System.assertEquals('Approved', [SELECT Request__r.Status__c FROM WCF_Merge__c WHERE Id = :mid].Request__r.Status__c, 'a merge that stops uses up nothing');
    }

    /** A merge that was approved and can't run no longer shuts the pair until the approval runs out. */
    @IsTest
    static void whoAskedCanWithdrawAnApprovedMergeAndAskAgain() {
        Id k = keep().Id, g = gone().Id;
        Id mid = (Id) ask(k, g, null).get('id');
        approve(mid);
        Id req = [SELECT Request__c FROM WCF_Merge__c WHERE Id = :mid].Request__c;
        update new Contact(Id = g, Email = 'someone.else@example.org');
        Test.startTest();
        System.assertEquals('already_asked', ask(k, g, null).get('error'));
        System.runAs(u('Decider')) {
            try { update new WCF_Approval_Request__c(Id = req, Status__c = 'Withdrawn'); System.assert(false, 'someone else withdrew it'); }
            catch (DmlException e) { System.assertEquals('not_yours', e.getDmlMessage(0)); }
        }
        System.runAs(u('Asker')) { update new WCF_Approval_Request__c(Id = req, Status__c = 'Withdrawn'); }
        System.assertEquals('not_approved', post('Asker', 'run', new Map<String, Object>{ 'id' => mid }).get('error'));
        System.assertEquals('waiting', ask(k, g, null).get('state'));
        Test.stopTest();
    }

    @IsTest
    static void refusesPairsThatShouldNotBeMerged() {
        Id k = keep().Id, g = gone().Id, kin = [SELECT Id FROM Contact WHERE LastName = 'ZZTEST Kin'].Id;
        u('Asker');
        Test.startTest();
        System.runAs(u('Asker')) {
            System.assertEquals(null, cmp(pair(k, g)).get('refusal'));
            System.assertEquals(null, cmp(pair(k, g)).get('openId'));
            // The one further along in the program stays.
            System.assertEquals('keep_other', cmp(pair(g, k)).get('refusal'));
            System.assertEquals('no_match', cmp(pair(k, kin)).get('refusal'));
            System.assertEquals('same_record', pair(k, k).get('error'));
            System.assertEquals('bad_id', pair(k, UserInfo.getUserId()).get('error'));
            System.assertEquals('bad_request', call('GET', 'pair', new Map<String, String>{ 'keep' => k }, null).get('error'));
            Map<String, Object> b = new Map<String, Object>{ 'keep' => k, 'gone' => g, 'reason' => 'Same phone, confirmed on a call.', 'seen' => 'nope' };
            System.assertEquals('changed_since', call('POST', 'ask', null, b).get('error'));
            b.put('picks', new Map<String, Object>{ 'interest' => 'gone' });
            System.assertEquals('bad_request', call('POST', 'ask', null, b).get('error'));
            b.put('picks', null); b.put('reason', 'short');
            System.assertEquals('reason_required', call('POST', 'ask', null, b).get('error'));
            System.assertEquals(404, call('POST', 'bulk', null, b).get('_status'));
        }
    }

    @IsTest
    static void theOneTheAppKnowsStays() {
        Id k = keep().Id, g = gone().Id;
        // Someone in the app: that Contact has to stay.
        update new Contact(Id = k, Interest_Status__c = null);
        insert new WCF_Module_Progress__c(Contact__c = g, Key__c = g + ':1');
        Test.startTest();
        System.runAs(u('Asker')) {
            System.assertEquals('keep_other', cmp(pair(k, g)).get('refusal'));
            System.assertEquals(null, cmp(pair(g, k)).get('refusal'));
        }
        update new Contact(Id = k, Interest_Status__c = 'Declined');
        System.runAs(u('Asker')) { System.assertEquals('both_in_use', cmp(pair(k, g)).get('refusal')); }
    }

    @IsTest
    static void nobodyMergesTheirOwnRecord() {
        Id k = keep().Id, g = gone().Id;
        User me = u('Asker');
        update new Contact(Id = g, WCF_Staff_User__c = me.Id);
        System.runAs(me) {
            Map<String, Object> r = pair(k, g);
            System.assertEquals(403, r.get('_status'));
            System.assertEquals('own_record', r.get('error'));
            System.assertEquals('own_record', call('GET', 'person', new Map<String, String>{ 'id' => g }, null).get('error'));
        }
    }

    @IsTest
    static void importedLookalikesAreCountedNeverListed() {
        Id k = keep().Id, g = gone().Id;
        Contact far = new Contact(FirstName = 'Zeke', LastName = 'ZZTEST Pair', Email = 'far@example.net');
        insert far;
        Test.setCreatedDate(far.Id, Datetime.newInstanceGmt(2026, 10, 24, 15, 0, 0));
        Test.setFixedSearchResults(new List<Id>{ g });
        System.runAs(u('Asker')) {
            Map<String, Object> r = call('GET', 'person', new Map<String, String>{ 'id' => k }, null);
            System.assertEquals(200, r.get('_status'), String.valueOf(r));
            List<Object> rows = (List<Object>) r.get('matches');
            System.assertEquals(1, rows.size());
            System.assertEquals((String) g, ((Map<String, Object>) rows[0]).get('id'));
            System.assertEquals(1, r.get('lookalikes'));
            System.assertEquals('name_only', cmp(pair(k, far.Id)).get('refusal'));
        }
    }

    @IsTest
    static void theApprovalsPagePointsToTheMerge() {
        Id mid = (Id) ask(keep().Id, gone().Id, null).get('id');
        approve(mid);
        System.runAs(u('Asker')) {
            RestRequest req = new RestRequest();
            req.requestURI = '/services/apexrest/wcfapprovals/v1/queue';
            RestContext.request = req;
            RestContext.response = new RestResponse();
            WCF_AppApprovals.doGet();
            Map<String, Object> q = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
            Map<String, Object> row = (Map<String, Object>) ((List<Object>) q.get('requests'))[0];
            System.assertEquals((String) mid, row.get('mergeId'));
            System.assertEquals(false, row.get('canMarkDone'));
        }
    }

    /** An admin does a whole merge alone (Seth, Dec 31 2026), still never of their own participant record. */
    @IsTest
    static void anAdminAsksApprovesAndMergesAlone() {
        Id k = keep().Id, g = gone().Id;
        System.runAs(u('Asker')) { System.assertEquals(true, pair(k, g).get('own')); }
        Map<String, Object> r = ask(k, g, null);
        System.assertEquals(true, r.get('own'), String.valueOf(r));
        Id mid = (Id) r.get('id');
        Id req = [SELECT Request__c FROM WCF_Merge__c WHERE Id = :mid].Request__c;
        update new Contact(Id = g, WCF_Staff_User__c = u('Asker').Id);
        WCF_AppSafety.reset();   // what the page looked up before the record was linked
        System.runAs(u('Asker')) {
            try { update new WCF_Approval_Request__c(Id = req, Status__c = 'Approved'); System.assert(false, 'approved a merge of their own record'); }
            catch (DmlException e) { System.assertEquals('own_record', e.getDmlMessage(0)); }
        }
        update new Contact(Id = g, WCF_Staff_User__c = null);
        WCF_AppSafety.reset();
        Test.startTest();
        System.runAs(u('Asker')) { update new WCF_Approval_Request__c(Id = req, Status__c = 'Approved'); }
        r = post('Asker', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals('merged', r.get('state'), String.valueOf(r));
        Test.stopTest();
    }

    @IsTest
    static void anyAdminCanApproveAndCarryItOut() {
        update new WCF_Decision_Authority__c(Id = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Record merge'].Id, Approver__c = null, Any_Admin__c = true);
        Id k = keep().Id, g = gone().Id;
        System.runAs(u('Asker')) {
            Map<String, Object> p = pair(k, g);
            System.assertEquals(true, p.get('anyAdmin'));
            System.assertEquals(null, p.get('blocked'));
        }
        Id mid = (Id) ask(k, g, null).get('id');
        Id req = [SELECT Request__c FROM WCF_Merge__c WHERE Id = :mid].Request__c;
        // Never about their own participant record.
        update new Contact(Id = g, WCF_Staff_User__c = u('Decider').Id);
        System.runAs(u('Decider')) {
            try { update new WCF_Approval_Request__c(Id = req, Status__c = 'Approved'); System.assert(false, 'approved a merge of their own record'); }
            catch (DmlException e) { System.assertEquals('own_record', e.getDmlMessage(0)); }
        }
        update new Contact(Id = g, WCF_Staff_User__c = null);
        WCF_AppSafety.reset();
        Test.startTest();
        System.runAs(u('Other')) { update new WCF_Approval_Request__c(Id = req, Status__c = 'Approved'); }
        Map<String, Object> r = post('Other', 'run', new Map<String, Object>{ 'id' => mid });
        System.assertEquals('merged', r.get('state'), String.valueOf(r));
        System.assertEquals(true, r.get('canUndo'));
        System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE Id = :g]);
        Test.stopTest();
    }
}
