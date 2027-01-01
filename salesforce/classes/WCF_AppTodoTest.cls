@IsTest
private class WCF_AppTodoTest {
    /** Everything My work can show, for someone who may work in all of it. */
    static final List<String> ALL_ROLES = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Development', 'WCF_Community_Moderator', 'WCF_Board_Responder',
        'WCF_Volunteer_Staff', 'WCF_Handler_Uploads', 'WCF_Training_Staff', 'WCF_Form_Errors' };

    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'TodoReady', MailingStreet = '9 Secret St', Mailing_Address_Confirmed_On__c = today.addDays(-3)),
            new Contact(FirstName = 'Ben', LastName = 'TodoNeeded'),
            new Contact(FirstName = 'Cal', LastName = 'TodoHandler'),
            new Contact(FirstName = 'Dee', LastName = 'TodoDonor')
        };
        insert cs;
        Cohort__c running = new Cohort__c(Name = 'Todo Cohort', Status__c = 'Active', Start_Date__c = today.addDays(-10), Capacity__c = 12);
        Cohort__c over = new Cohort__c(Name = 'Todo Old Cohort', Status__c = 'Completed', Start_Date__c = today.addDays(-90), Capacity__c = 12);
        insert new List<Cohort__c>{ running, over };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = over.Id, Status__c = 'Completed', Certificate_Sent_On__c = System.now().addDays(-9), Binder_Status__c = 'Ready to Mail'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = over.Id, Status__c = 'Completed', Certificate_Sent_On__c = System.now().addDays(-9), Binder_Status__c = 'Address Needed')
        };
        insert new List<Makeup_Video__c>{
            new Makeup_Video__c(Name = 'Week 1', Cohort__c = running.Id, Week__c = 1, Session_Date__c = today.addDays(-10), Video_Url__c = 'https://example.org/secret1.mp4'),
            new Makeup_Video__c(Name = 'Week 2', Cohort__c = running.Id, Week__c = 2, Session_Date__c = today.addDays(-3)),   // no recording yet
            new Makeup_Video__c(Name = 'Week 7', Cohort__c = over.Id, Week__c = 7, Session_Date__c = today.addDays(-40), Video_Url__c = 'https://example.org/secret7.mp4')
        };
        Dog__c dog = new Dog__c(Name = 'ZZTEST Todo Dog');
        insert dog;
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = cs[2].Id, Dog__c = dog.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = today, Amount__c = 4321.09,
                Stored_In__c = 'Salesforce Files', File_Type__c = 'image/jpeg', File_Name__c = 'r.jpg'),
            new WCF_Handler_Upload__c(Handler__c = cs[2].Id, Dog__c = dog.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = today, Amount__c = 1,
                Stored_In__c = 'Salesforce Files', File_Type__c = 'image/jpeg', File_Name__c = 'seen.jpg', Seen_By_Staff__c = true)
        };
        insert new List<WCF_Training_Session__c>{
            new WCF_Training_Session__c(Handler__c = cs[2].Id, Dog__c = dog.Id, Status__c = 'Asked', Ask__c = 'secret ask'),
            new WCF_Training_Session__c(Handler__c = cs[2].Id, Dog__c = dog.Id, Status__c = 'Scheduled', Starts_At__c = System.now().addDays(2), Minutes__c = 30),   // still to come
            new WCF_Training_Session__c(Handler__c = cs[2].Id, Dog__c = dog.Id, Status__c = 'Done', Shared_On__c = System.now())
        };
        insert new List<WCF_Dog_Heat__c>{
            new WCF_Dog_Heat__c(Dog__c = dog.Id, Handler__c = cs[2].Id, First_Signs_On__c = today.addDays(-2), Note__c = 'A private heat note'),
            new WCF_Dog_Heat__c(Dog__c = dog.Id, Handler__c = cs[2].Id, First_Signs_On__c = today.addDays(-200), Seen_By_Staff__c = true)
        };
        WCF_Training_Module__c m = new WCF_Training_Module__c(Name = 'Module 5', Number__c = 5, Title__c = 'Patterns', Pass_Mark__c = 80, Active__c = true);
        WCF_Training_Module__c week = new WCF_Training_Module__c(Name = 'Resiliency Week 1', Course__c = WCF_MemberKnowledge.COURSE, Number__c = 1, Title__c = 'Week 1',
            Pass_Mark__c = 0, Active__c = false);
        insert new List<WCF_Training_Module__c>{ m, week };
        insert new WCF_Quiz_Question__c(Module__c = week.Id, Number__c = 1, Type__c = WCF_Training.TF, Stem__c = 'A private question', Answer__c = 'A', Points__c = 1,
            Explanation__c = 'Why', Active__c = true);
        insert new WCF_Quiz_Attempt__c(Contact__c = cs[2].Id, Module__c = m.Id, Submitted_At__c = System.now(), Status__c = WCF_Training.TO_MARK, Points__c = 1,
            Auto_Points__c = 1, Points_Possible__c = 3, Points_Needed__c = 3, Answers__c = '{"1":"A"}', Written_1_Question__c = 2,
            Written_1_Answer__c = 'A private written answer', Written_1_Max__c = 2);
        insert new List<WCF_Community_Post__c>{
            new WCF_Community_Post__c(Author__c = cs[0].Id, Space__c = 'Class', Cohort__c = running.Id, Body__c = 'A private post', Status__c = 'Waiting'),
            new WCF_Community_Post__c(Author__c = cs[1].Id, Space__c = 'Class', Cohort__c = running.Id, Body__c = 'A shown post', Status__c = 'Shown', Shown_On__c = System.now())
        };
        insert new WCF_Form_Error__c(Form__c = 'Test form', Source__c = 'Test', Status__c = 'Open', Received_On__c = System.now().addDays(-2), Subject__c = 'Private subject', Error__c = 'Private error');
    }

    /** The answer as one user gets it, read back from JSON. */
    static Map<String, Object> listFor(User u) {
        Map<String, Object> out;
        System.runAs(u) { out = call('list', null, 200); }
        return out;
    }
    static Map<String, Object> call(String path, Map<String, String> params, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/todo/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppTodo.doGet();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static List<Object> rows(Map<String, Object> d, String area) { return (List<Object>) ((Map<String, Object>) d.get('areas')).get(area); }
    static Map<String, Object> only(Map<String, Object> d, String area) {
        List<Object> r = rows(d, area);
        System.assertNotEquals(null, r, area + ' is missing: ' + JSON.serialize(d));
        System.assertEquals(1, r.size(), area + ': ' + JSON.serialize(r));
        return (Map<String, Object>) r[0];
    }
    /** A staff account with the app and no other access: the Standard User profile, not the test runner's. */
    static User plain(String tag) {
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Profile p = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
            String uniq = tag + String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            u = new User(ProfileId = p.Id, LastName = 'ZZTEST ' + tag, Alias = ('zz' + tag).left(8), Email = 'zztest.' + tag.toLowerCase() + '@example.org',
                Username = 'zztest.' + uniq.toLowerCase() + '@example.org', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
                TimeZoneSidKey = 'America/New_York');
            insert u;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User'].Id);
        }
        return u;
    }

    @IsTest static void showsWhatEachAreaIsWaitingFor() {
        Map<String, Object> d = listFor(WCF_AppTestRoles.staff('todo', ALL_ROLES));
        System.assertEquals(new List<Object>(), d.get('failed'), JSON.serialize(d));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), d.get('today'));

        Map<String, Object> binder = only(d, 'binders');
        System.assertEquals('Ann TodoReady', binder.get('who'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-3)), binder.get('since'), 'waiting since the address was confirmed');
        Map<String, Object> rec = only(d, 'recordings');
        System.assertEquals('Todo Cohort', rec.get('cohort'), 'a finished class and a week with no recording are left out');
        System.assertEquals(1, rec.get('week'));
        System.assertEquals('Patterns', only(d, 'quizzes').get('module'));
        System.assertEquals(1, only(d, 'uploads').get('n'));
        System.assertEquals('time', only(d, 'sessions').get('todo'));
        System.assertEquals('ZZTEST Todo Dog', only(d, 'sessions').get('dog'));
        System.assertEquals('ZZTEST Todo Dog', only(d, 'heats').get('dog'), 'one staff have marked seen is not waiting');
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-2)), only(d, 'heats').get('since'));
        System.assertEquals(false, only(d, 'heats').get('changed'));
        System.assertEquals(1, only(d, 'weeklyChecks').get('n'), 'any admin may approve a week, with or without the Weekly checks role');
        System.assertEquals(1, only(d, 'posts').get('n'), 'a post that is showing and not reported is not waiting');
        System.assertEquals(1, only(d, 'formErrors').get('n'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-2)), only(d, 'formErrors').get('since'));
        for (String k : new List<String>{ 'approvals', 'approved', 'boardNotes', 'volunteerHours', 'grants', 'recurring' })
            System.assertEquals(0, rows(d, k).size(), k + ' has nothing waiting');

        // Names, kinds, dates and counts only.
        String raw = JSON.serialize(d);
        for (String secret : new List<String>{ '9 Secret St', 'secret1.mp4', '4321.09', 'private written answer', 'private question', 'private post', 'private heat note', 'Private subject', 'Private error', '@' })
            System.assert(!raw.containsIgnoreCase(secret), secret + ' must not be in the list');
    }

    @IsTest static void aPaidApplicationThatWontSaveIsListed() {
        Map<String, Contact> people = new Map<String, Contact>();
        for (Contact c : [SELECT Id, LastName FROM Contact WHERE LastName IN ('TodoReady', 'TodoNeeded', 'TodoHandler')]) people.put(c.LastName, c);
        insert new List<WCF_App_Draft__c>{
            new WCF_App_Draft__c(Contact__c = people.get('TodoReady').Id, Key__c = 'todo:1', Status__c = 'Paying', Payment_Ref__c = 'cs_test_secret', Answers__c = '{"why":"A private answer"}',
                Stuck_Since__c = System.now().addDays(-1), Stuck_Why__c = 'Invalid email address: Vet Email'),
            new WCF_App_Draft__c(Contact__c = people.get('TodoNeeded').Id, Key__c = 'todo:2', Status__c = 'Paying', Payment_Ref__c = 'cs_test_two'),   // on the card page now
            new WCF_App_Draft__c(Contact__c = people.get('TodoHandler').Id, Key__c = 'todo:3', Status__c = 'Submitted')
        };
        Map<String, Object> d = listFor(WCF_AppTestRoles.staff('todopaid', new List<String>{ WCF_AppTestRoles.APP })), row = only(d, 'paidApps');
        System.assertEquals('Ann TodoReady', row.get('who'));
        System.assertEquals(true, row.get('paid'));
        System.assertEquals('Invalid email address: Vet Email', row.get('why'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-1)), row.get('since'));
        System.assert(!JSON.serialize(d).contains('private answer') && !JSON.serialize(d).contains('cs_test'), 'never an answer or the payment');
    }

    /** Seth, Dec 31 2026: no email for a new application. "They will just need to be reviewed in the team room." */
    @IsTest static void anApplicationNobodyHasReviewedIsListedUntilItIsMoved() {
        Map<String, Contact> people = new Map<String, Contact>();
        for (Contact c : [SELECT Id, LastName FROM Contact WHERE LastName IN ('TodoReady', 'TodoNeeded', 'TodoHandler')]) people.put(c.LastName, c);
        String dog = WCF_ServiceDogPipeline.DOG_TYPE;
        WCF_Program__c sent = new WCF_Program__c(Contact__c = people.get('TodoReady').Id, Program_Type__c = dog, Service_Dog_Stage__c = 'Application Submitted', Signature_Date__c = System.now().addDays(-3));
        insert new List<WCF_Program__c>{ sent,
            new WCF_Program__c(Contact__c = people.get('TodoNeeded').Id, Program_Type__c = dog, Service_Dog_Stage__c = 'Application Submitted'),   // an old one nobody signed: done again first
            new WCF_Program__c(Contact__c = people.get('TodoHandler').Id, Program_Type__c = dog, Service_Dog_Stage__c = 'Registration Started')     // not sent yet
        };
        User staff = WCF_AppTestRoles.onTrack('tododogs', 'WCF_Canine_Track');
        Map<String, Object> row = only(listFor(staff), 'dogReviews');
        System.assertEquals(sent.Id, row.get('id'));
        System.assertEquals('Ann TodoReady', row.get('who'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-3)), row.get('since'));
        System.assertEquals(3, row.size(), 'who and since when, never an answer: ' + row);
        sent.Service_Dog_Stage__c = 'Interview';
        update sent;
        System.assertEquals(0, rows(listFor(staff), 'dogReviews').size(), 'someone has taken it on');
    }

    @IsTest static void anApplicationThatCantBeSentIsListedToo() {
        Contact c = [SELECT Id FROM Contact WHERE LastName = 'TodoReady' LIMIT 1], other = [SELECT Id FROM Contact WHERE LastName = 'TodoNeeded' LIMIT 1];
        insert new List<WCF_App_Draft__c>{
            new WCF_App_Draft__c(Contact__c = c.Id, Key__c = 'todo:4', Status__c = 'Draft', Answers__c = '{"why":"A private answer"}', Stuck_Since__c = System.now(), Stuck_Why__c = 'Cannot insert update activate entity'),
            new WCF_App_Draft__c(Contact__c = other.Id, Key__c = 'todo:5', Status__c = 'Draft')   // still filling it in
        };
        Map<String, Object> d = listFor(WCF_AppTestRoles.staff('todorefused', new List<String>{ WCF_AppTestRoles.APP })), row = only(d, 'paidApps');
        System.assertEquals('Ann TodoReady', row.get('who'));
        System.assertEquals(false, row.get('paid'), 'no fee was taken');
        System.assertEquals('Cannot insert update activate entity', row.get('why'));
        System.assert(!JSON.serialize(d).contains('private answer'));
    }

    @IsTest static void aReportedPostWaitsAgain() {
        WCF_Community_Post__c shown = [SELECT Id FROM WCF_Community_Post__c WHERE Status__c = 'Shown' LIMIT 1];
        insert new WCF_Community_Report__c(Post__c = shown.Id, Reason__c = 'Other', Status__c = 'Open');
        System.assertEquals(2, only(listFor(WCF_AppTestRoles.staff('todomod', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Community_Moderator' })), 'posts').get('n'));
    }

    @IsTest static void aShownPostWithAWatchPhraseWaitsUntilSomeoneDecides() {
        WCF_Community_Post__c shown = [SELECT Id FROM WCF_Community_Post__c WHERE Status__c = 'Shown' LIMIT 1];
        shown.Watch_Match__c = true;
        update shown;
        User mod = WCF_AppTestRoles.staff('todoflag', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Community_Moderator' });
        System.assertEquals(2, only(listFor(mod), 'posts').get('n'));
        shown.Decision__c = 'Shown';
        update shown;
        System.assertEquals(1, only(listFor(mod), 'posts').get('n'), 'a moderator has read it');
    }

    @IsTest static void staffWithoutARoleNeverLearnItExists() {
        Map<String, Object> d = listFor(plain('todoplain'));
        Map<String, Object> areas = (Map<String, Object>) d.get('areas');
        System.assertEquals(new List<Object>(), d.get('failed'), JSON.serialize(d));
        for (String k : new List<String>{ 'boardNotes', 'boardMeetings', 'binders', 'missedSessions', 'recordings', 'weeklyChecks', 'classQuestions', 'classRecords', 'quizzes', 'dogQuestions', 'uploads', 'sessions', 'heats', 'dogReviews', 'paidApps', 'posts', 'volunteerHours', 'hoursToApprove', 'leaderboard', 'grants', 'recurring', 'thanks', 'giftCheck', 'formErrors', 'registrations', 'cards', 'invoices', 'feedback', 'volunteerOutreach' })
            System.assert(!areas.containsKey(k), k + ' should be left out: ' + JSON.serialize(d));
        System.assertEquals(0, rows(d, 'approvals').size());
    }

    @IsTest static void oneBrokenAreaLeavesTheRest() {
        User u = WCF_AppTestRoles.staff('todobrk', ALL_ROLES);
        WCF_AppTodo.breakArea = 'binders';
        Map<String, Object> d = listFor(u);
        System.assertEquals(new List<Object>{ 'binders' }, d.get('failed'));
        System.assert(!((Map<String, Object>) d.get('areas')).containsKey('binders'));
        System.assertEquals('Todo Cohort', only(d, 'recordings').get('cohort'));
    }

    /** A request one person asks for and two others decide. */
    static WCF_Approval_Request__c exportAskedBy(User asker, User approver, User second) {
        insert new WCF_Decision_Authority__c(Request_Type__c = 'Personal-data export', Active__c = true, Approver__c = approver.Id, Second_Review__c = 'Always',
            Second_Approver__c = second.Id, Expires_After_Days__c = 7, Status__c = 'Recommended');
        WCF_Approval_Request__c r = new WCF_Approval_Request__c(Request_Type__c = 'Personal-data export', Title__c = 'A private title', Reason__c = 'A private reason',
            Purpose__c = 'Report', Scope__c = 'Names', Audience__c = 'Funder', Delivery__c = 'Encrypted', Touches__c = 3);
        System.runAs(asker) { insert r; }
        return r;
    }

    // Each list reads every area, so a few lists are all one query allowance takes: hence two tests, each in two halves.
    @IsTest static void requestsWaitOnWhoeverDecidesThem() {
        List<String> app = new List<String>{ WCF_AppTestRoles.APP };
        User asker = WCF_AppTestRoles.account('todoask', WCF_AppTestRoles.minimumAccess(), app), approver = WCF_AppTestRoles.staff('todoapp', app), second = WCF_AppTestRoles.staff('todosec', app),
            other = WCF_AppTestRoles.staff('todooth', app);
        exportAskedBy(asker, approver, second);

        Map<String, Object> d = listFor(approver);
        System.assertEquals('export', only(d, 'approvals').get('kind'));
        System.assertEquals('Zz ZZTEST todoask', only(d, 'approvals').get('who'));
        System.assert(!JSON.serialize(d).contains('private'), 'never the request\'s wording');
        System.assertEquals('export', only(listFor(second), 'approvals').get('kind'));
        Test.startTest();
        System.assertEquals(0, rows(listFor(asker), 'approvals').size(), 'someone who isn\'t an admin never decides their own');
        System.assertEquals(0, rows(listFor(other), 'approvals').size());
        Test.stopTest();
    }

    @IsTest static void aRequestMovesOnAsEachPartIsGiven() {
        List<String> app = new List<String>{ WCF_AppTestRoles.APP };
        User asker = WCF_AppTestRoles.account('todoask', WCF_AppTestRoles.minimumAccess(), app), approver = WCF_AppTestRoles.staff('todoapp', app), second = WCF_AppTestRoles.staff('todosec', app);
        WCF_Approval_Request__c r = exportAskedBy(asker, approver, second);
        System.runAs(approver) { update new WCF_Approval_Request__c(Id = r.Id, Status__c = 'Approved'); }
        System.assertEquals(0, rows(listFor(approver), 'approvals').size(), 'their part is given');
        System.assertEquals(1, rows(listFor(second), 'approvals').size());
        Test.startTest();
        System.runAs(second) { update new WCF_Approval_Request__c(Id = r.Id, Status__c = 'Approved'); }
        System.assertEquals(0, rows(listFor(second), 'approvals').size());
        Map<String, Object> todo = only(listFor(asker), 'approved');
        System.assertEquals(String.valueOf([SELECT Expires_On__c FROM WCF_Approval_Request__c WHERE Id = :r.Id].Expires_On__c), todo.get('due'));
        System.assertEquals(0, rows(listFor(approver), 'approved').size(), 'the person who asked carries it out');
        Test.stopTest();
    }

    @IsTest static void whatAnyAdminDecidesIsOnEveryOtherAdminsList() {
        List<String> app = new List<String>{ WCF_AppTestRoles.APP };
        User asker = WCF_AppTestRoles.staff('todoadma', app), admin = WCF_AppTestRoles.staff('todoadmb', app), plain = WCF_AppTestRoles.account('todoadmc', WCF_AppTestRoles.minimumAccess(), app);
        delete [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'System change'];
        insert new WCF_Decision_Authority__c(Request_Type__c = 'System change', Active__c = true, Any_Admin__c = true, Status__c = 'Recommended');
        WCF_Approval_Request__c r = new WCF_Approval_Request__c(Request_Type__c = 'System change', Title__c = 'A private title', Reason__c = 'A private reason',
            Before__c = 'Before', After__c = 'After', Recovery_Path__c = 'Undo');
        System.runAs(asker) { insert r; }
        System.assertEquals('system', only(listFor(admin), 'approvals').get('kind'));
        System.assertEquals(1, rows(listFor(asker), 'approvals').size(), 'an admin decides their own too');
        Test.startTest();   // four whole lists are close to one query allowance
        System.assertEquals(0, rows(listFor(plain), 'approvals').size(), 'ordinary staff decide nothing');
        System.runAs(admin) { update new WCF_Approval_Request__c(Id = r.Id, Status__c = 'Approved'); }
        System.assertEquals(0, rows(listFor(admin), 'approvals').size());
        Test.stopTest();
    }

    @IsTest static void fundraisingNeedsTheDevelopmentRole() {
        Contact donor = [SELECT Id, AccountId FROM Contact WHERE LastName = 'TodoDonor'];
        Date today = WCF_AppApi.todayEt();
        Account funder = new Account(Name = 'Todo Foundation');
        insert funder;
        Opportunity grant = new Opportunity(Name = 'Todo Grant', AccountId = funder.Id, StageName = 'Closed Won', CloseDate = today, Amount = 98765);
        insert grant;
        insert new List<npsp__Grant_Deadline__c>{
            new npsp__Grant_Deadline__c(Name = 'Late report', npsp__Opportunity__c = grant.Id, npsp__Type__c = 'Interim Report', npsp__Grant_Deadline_Due_Date__c = today.addDays(-4),
                npsp__Grant_Deliverable_Requirements__c = 'Private requirement'),
            new npsp__Grant_Deadline__c(Name = 'Far report', npsp__Opportunity__c = grant.Id, npsp__Type__c = 'Final Report', npsp__Grant_Deadline_Due_Date__c = today.addDays(90))
        };
        insert new npe03__Recurring_Donation__c(npe03__Contact__c = donor.Id, npe03__Amount__c = 98765, npsp__Status__c = 'Lapsed', npsp__RecurringType__c = 'Open',
            npe03__Installment_Period__c = 'Monthly', npsp__InstallmentFrequency__c = 1, npsp__Day_of_Month__c = '15', npe03__Date_Established__c = today, npsp__StartDate__c = today);

        Map<String, Object> d = listFor(WCF_AppTestRoles.staff('tododev', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Development' }));
        System.assertEquals(new List<Object>(), d.get('failed'), JSON.serialize(d));
        System.assertEquals('Todo Foundation', only(d, 'grants').get('who'));
        System.assertEquals(String.valueOf(today.addDays(-4)), only(d, 'grants').get('due'));
        System.assertEquals('Dee TodoDonor', only(d, 'recurring').get('who'));
        System.assertEquals('lapsed', only(d, 'recurring').get('kind'));
        System.assert(!JSON.serialize(d).contains('98765') && !JSON.serialize(d).contains('Private requirement'), 'never an amount');
        Test.startTest();   // two whole lists are too many queries for one allowance
        Map<String, Object> none = (Map<String, Object>) listFor(WCF_AppTestRoles.staff('todonodv', new List<String>{ WCF_AppTestRoles.APP })).get('areas');
        Test.stopTest();
        for (String k : new List<String>{ 'grants', 'recurring', 'thanks', 'giftCheck' }) System.assert(!none.containsKey(k), k);
        // Board items and volunteer check-ins belong to roles this person doesn't hold: left out, not broken.
        for (String k : new List<String>{ 'boardActions', 'boardNotes', 'boardMeetings', 'volunteerHours', 'hoursToApprove' }) System.assert(!none.containsKey(k), k);
    }

    @IsTest static void volunteersWithoutHoursWaitAfterTheEvent() {
        Id rt = [SELECT Id FROM RecordType WHERE SobjectType = 'Campaign' AND DeveloperName = :WCF_AppEvents.RT LIMIT 1].Id;
        Date today = WCF_AppApi.todayEt();
        Campaign e = new Campaign(Name = 'ZZTEST Todo Pantry', RecordTypeId = rt, StartDate = today.addDays(-2), EndDate = today.addDays(-2), IsActive = true);
        insert e;
        GW_Volunteers__Volunteer_Job__c job = new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = e.Id);
        insert job;
        List<GW_Volunteers__Volunteer_Hours__c> hs = new List<GW_Volunteers__Volunteer_Hours__c>();
        for (Contact c : [SELECT Id FROM Contact WHERE LastName IN ('TodoReady', 'TodoNeeded')])
            hs.add(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = c.Id, GW_Volunteers__Volunteer_Job__c = job.Id, GW_Volunteers__Status__c = WCF_AppEvents.SIGNED,
                GW_Volunteers__Start_Date__c = today.addDays(-2), Checked_In_At__c = System.now().addDays(-2)));
        insert hs;
        Map<String, Object> row = only(listFor(WCF_AppTestRoles.staff('todovol', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' })), 'volunteerHours');
        System.assertEquals('ZZTEST Todo Pantry', row.get('event'));
        System.assertEquals(2, row.get('n'));
    }

    /** An event marked Private, such as an invite-only one, isn't in the app, so its hours never wait here. */
    @IsTest static void aPrivateEventNeverWaitsForHours() {
        Id rt = [SELECT Id FROM RecordType WHERE SobjectType = 'Campaign' AND DeveloperName = :WCF_AppEvents.RT LIMIT 1].Id;
        Id who = [SELECT Id FROM Contact WHERE LastName = 'TodoReady'].Id;
        Date day = WCF_AppApi.todayEt().addDays(-2);
        List<Campaign> es = new List<Campaign>{
            new Campaign(Name = 'ZZTEST Quiet evening', RecordTypeId = rt, StartDate = day, EndDate = day, IsActive = true, App_Listing__c = 'Private'),
            new Campaign(Name = 'ZZTEST Todo Pantry', RecordTypeId = rt, StartDate = day, EndDate = day, IsActive = true) };
        insert es;
        List<GW_Volunteers__Volunteer_Job__c> jobs = new List<GW_Volunteers__Volunteer_Job__c>();
        for (Campaign e : es) jobs.add(new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = e.Id));
        insert jobs;
        List<GW_Volunteers__Volunteer_Hours__c> hs = new List<GW_Volunteers__Volunteer_Hours__c>();
        for (GW_Volunteers__Volunteer_Job__c j : jobs)
            hs.add(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = who, GW_Volunteers__Volunteer_Job__c = j.Id, GW_Volunteers__Status__c = WCF_AppEvents.SIGNED,
                GW_Volunteers__Start_Date__c = day, Checked_In_At__c = System.now().addDays(-2)));
        insert hs;
        Map<String, Object> d = listFor(WCF_AppTestRoles.staff('todoquiet', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' }));
        System.assertEquals('ZZTEST Todo Pantry', only(d, 'volunteerHours').get('event'), 'only the event that isn\'t Private');
        System.assert(!JSON.serialize(d).contains('ZZTEST Quiet evening'), 'nowhere on the page');
    }

    @IsTest static void nobodyGetsTheirOwnRecord() {
        User u = WCF_AppTestRoles.staff('todoself', ALL_ROLES);
        update new List<Contact>{
            new Contact(Id = [SELECT Id FROM Contact WHERE LastName = 'TodoReady'].Id, Email = 'zztest.todoself@example.org'),
            new Contact(Id = [SELECT Id FROM Contact WHERE LastName = 'TodoHandler'].Id, Email = 'zztest.todoself@example.org')
        };
        Map<String, Object> d = listFor(u);
        for (String k : new List<String>{ 'binders', 'quizzes', 'uploads', 'sessions', 'posts' }) System.assertEquals(0, rows(d, k).size(), k + ': ' + JSON.serialize(rows(d, k)));
    }

    @IsTest static void saysWhichTracksThePersonManages() {
        User u = WCF_AppTestRoles.staff('todotrk', new List<String>{ WCF_AppTestRoles.APP });
        System.assertEquals(new List<Object>(), listFor(u).get('tracks'), 'nobody has to hold one');
        WCF_AppTodo.testTracks = new Set<String>{ 'k9' };
        System.assertEquals(new List<Object>{ 'k9' }, listFor(u).get('tracks'));
    }

    @IsTest static void refusesAnythingElse() {
        System.runAs(WCF_AppTestRoles.staff('todobad', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals('not_found', call('approvals', null, 404).get('error'));
            System.assertEquals('bad_request', call('list', new Map<String, String>{ 'userId' => '005' }, 400).get('error'));
        }
    }
}
