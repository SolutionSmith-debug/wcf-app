@IsTest
private class WCF_AppTrainingTest {
    static final String GUIDE = 'Model answer: eats, drinks, urinates, defecates.';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Lee', LastName = 'StaffTrainOne'),
            new Contact(FirstName = 'Max', LastName = 'StaffTrainNone')
        };
        insert cs;
        Dog__c d = new Dog__c(Name = 'ZZ Staff Test Dog');
        insert d;
        insert new Placement__c(Dog__c = d.Id, Recipient__c = cs[0].Id, Placement_Status__c = 'Active');
        WCF_Training_Module__c m0 = new WCF_Training_Module__c(Name = 'Module 0', Number__c = 0, Title__c = 'Safety', Pass_Mark__c = 100, Active__c = true);
        WCF_Training_Module__c m5 = new WCF_Training_Module__c(Name = 'Module 5', Number__c = 5, Title__c = 'Patterns', Pass_Mark__c = 80, Unlock_After__c = 4, Active__c = true);
        insert new List<WCF_Training_Module__c>{ m0, m5 };
        insert new List<WCF_Quiz_Question__c>{
            new WCF_Quiz_Question__c(Module__c = m0.Id, Number__c = 1, Type__c = WCF_Training.MC, Stem__c = 'Q1', Choice_A__c = 'a', Choice_B__c = 'b',
                Answer__c = 'A', Points__c = 1, Active__c = true),
            new WCF_Quiz_Question__c(Module__c = m0.Id, Number__c = 2, Type__c = WCF_Training.WRITTEN, Section__c = 'Four Signs', Stem__c = 'Name the Four Signs.',
                Points__c = 2, Rubric__c = GUIDE, Active__c = true),
            new WCF_Quiz_Question__c(Module__c = m0.Id, Number__c = 3, Type__c = WCF_Training.WRITTEN, Stem__c = 'Why log them?', Points__c = 2, Active__c = true)
        };
        insert new WCF_Quiz_Attempt__c(Contact__c = cs[0].Id, Module__c = m0.Id, Submitted_At__c = System.now(), Status__c = WCF_Training.TO_MARK,
            Points__c = 1, Auto_Points__c = 1, Points_Possible__c = 5, Points_Needed__c = 5, Answers__c = '{"1":"A"}',
            Written_1_Question__c = 2, Written_1_Answer__c = 'Food, water, pee, poop', Written_1_Max__c = 2,
            Written_2_Question__c = 3, Written_2_Answer__c = 'To see changes early', Written_2_Max__c = 2);
    }

    /** An admin with the training permission set, the way a trainer would be set up. */
    static User trainer(Boolean withTraining) {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1];
        String u = 'zz.train.' + (withTraining ? 'staff' : 'plain') + '.' + System.currentTimeMillis() + '@example.com';
        User x = new User(Alias = withTraining ? 'zztrs' : 'zztrp', Email = u, Username = u, LastName = 'Trainer', ProfileId = p.Id,
            TimeZoneSidKey = 'America/New_York', LocaleSidKey = 'en_US', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
        insert x;
        if (withTraining) {
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (PermissionSet ps : [SELECT Id FROM PermissionSet WHERE Name IN ('WCF_Training_Staff', 'WCF_App_User')])
                a.add(new PermissionSetAssignment(AssigneeId = x.Id, PermissionSetId = ps.Id));
            insert a;
        }
        return x;
    }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcftrain/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppTraining.doGet(); else WCF_AppTraining.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static Id tryId() { return [SELECT Id FROM WCF_Quiz_Attempt__c LIMIT 1].Id; }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }

    @IsTest static void trainersSeeWhatToMarkAndEveryHandler() {
        System.runAs(trainer(true)) {
            Map<String, Object> o = call('GET', 'overview', null, null, 200);
            List<Object> toMark = (List<Object>) o.get('toMark');
            System.assertEquals(1, toMark.size());
            Map<String, Object> row = (Map<String, Object>) toMark[0];
            System.assertEquals('Lee StaffTrainOne', row.get('personName'));
            System.assertEquals(0, row.get('module'));
            System.assertEquals(2, row.get('written'));
            List<Object> hs = (List<Object>) o.get('handlers');
            System.assertEquals(1, hs.size(), 'only people matched with a dog');
            Map<String, Object> h = (Map<String, Object>) hs[0];
            System.assertEquals('ZZ Staff Test Dog', h.get('dogName'));
            List<Object> mods = (List<Object>) h.get('modules');
            System.assertEquals('waiting', ((Map<String, Object>) mods[0]).get('state'));
            System.assertEquals('locked', ((Map<String, Object>) mods[1]).get('state'));
            System.assertEquals(2, ((List<Object>) o.get('modules')).size());
        }
    }

    @IsTest static void markingWorksOutTheResult() {
        System.runAs(trainer(true)) {
            Map<String, Object> d = call('GET', 'try', new Map<String, String>{ 'id' => tryId() }, null, 200);
            List<Object> w = (List<Object>) d.get('writtenAnswers');
            System.assertEquals(2, w.size());
            System.assertEquals(GUIDE, ((Map<String, Object>) w[0]).get('guide'));
            System.assertEquals('Food, water, pee, poop', ((Map<String, Object>) w[0]).get('answer'));
            System.assertEquals(true, d.get('canMark'));

            System.assertEquals('bad_points', call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ 3, 2 } }, 400).get('error'));
            System.assertEquals('bad_points', call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ -1, 2 } }, 400).get('error'));
            System.assertEquals('bad_points', call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ '2', 2 } }, 400).get('error'));
            call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ 2 } }, 400);
            call('POST', 'mark', null, new Map<String, Object>{ 'id' => 'bad', 'points' => new List<Object>{ 2, 2 } }, 400);
            Map<String, Object> m = call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ 2, 2 } }, 200);
            System.assertEquals(WCF_Training.PASSED, m.get('status'));
            System.assertEquals(5, m.get('points'));
            System.assertEquals(0, ((List<Object>) call('GET', 'overview', null, null, 200).get('toMark')).size());
            // Changing a mark later works the result out again.
            m = call('POST', 'mark', null, new Map<String, Object>{ 'id' => tryId(), 'points' => new List<Object>{ 2, 1 } }, 200);
            System.assertEquals(WCF_Training.NOT_PASSED, m.get('status'));
        }
        System.assertEquals(null, [SELECT Passed_On__c FROM WCF_Module_Progress__c LIMIT 1].Passed_On__c, 'a pass taken back is taken back');
    }

    @IsTest static void markingInSalesforceChecksThePoints() {
        WCF_Quiz_Attempt__c t = new WCF_Quiz_Attempt__c(Id = tryId(), Written_1_Points__c = 5);
        try {
            update t;
            System.assert(false, 'more than the question is worth');
        } catch (DmlException e) {
            System.assert(e.getMessage().contains('Written answer points'), e.getMessage());
        }
        update new WCF_Quiz_Attempt__c(Id = tryId(), Written_1_Points__c = 2);
        WCF_Quiz_Attempt__c half = [SELECT Status__c, Points__c FROM WCF_Quiz_Attempt__c WHERE Id = :tryId()];
        System.assertEquals(WCF_Training.TO_MARK, half.Status__c, 'one written answer still to mark');
        System.assertEquals(3, half.Points__c);
    }

    @IsTest static void openingAModuleEarly() {
        Id lee = who('StaffTrainOne');
        System.runAs(trainer(true)) {
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => lee, 'n' => 5 }, 200);
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => lee, 'n' => 5 }, 200);
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => who('StaffTrainNone'), 'n' => 5 }, 404);
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => lee, 'n' => 7 }, 404);
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => lee, 'n' => 0 }, 400);
            call('POST', 'open', null, 'not json', 400);
            call('POST', 'elsewhere', null, new Map<String, Object>(), 404);
            Map<String, Object> h = (Map<String, Object>) ((List<Object>) call('GET', 'overview', null, null, 200).get('handlers'))[0];
            System.assertEquals(true, ((Map<String, Object>) ((List<Object>) h.get('modules'))[1]).get('openedEarly'));
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Module_Progress__c WHERE Contact__c = :lee AND Opened_By_Trainer__c = true]);
    }

    /** Seth, Dec 31 2026: once an application is approved the lessons open, so trainers see that person too, before any dog. */
    @IsTest static void anApprovedApplicantWithNoDogIsOnTheListToo() {
        Id max = who('StaffTrainNone');
        insert new WCF_Program__c(Contact__c = max, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = WCF_Training.APPROVED);
        System.runAs(trainer(true)) {
            List<Object> hs = (List<Object>) call('GET', 'overview', null, null, 200).get('handlers');
            System.assertEquals(2, hs.size());
            Map<String, Object> h = (Map<String, Object>) hs[1];
            System.assertEquals('Max StaffTrainNone', h.get('personName'));
            System.assertEquals('Approved', h.get('placement'));
            System.assertEquals(null, h.get('dogName'));
            call('POST', 'open', null, new Map<String, Object>{ 'contactId' => max, 'n' => 5 }, 200);
        }
        // Turned down later, or a newer application that is still waiting: off the list again.
        WCF_Program__c later = new WCF_Program__c(Contact__c = max, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Application Submitted');
        insert later;
        Test.setCreatedDate(later.Id, System.now().addDays(1));
        System.assertEquals(false, WCF_Training.approvedWithoutDog().contains(max));
    }

    /** A trainer who is a WCF dog handler too: their own answers are someone else's to mark, the same as on Everything waiting. */
    @IsTest static void aTrainerNeverMarksOrOpensTheirOwn() {
        Id lee = who('StaffTrainOne'), tid = tryId();
        User t = WCF_AppTestRoles.staff('trainown', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Training_Staff' });
        update new Contact(Id = lee, WCF_Staff_User__c = t.Id);
        WCF_AppSafety.reset();
        System.runAs(t) {
            Map<String, Object> o = call('GET', 'overview', null, null, 200);
            System.assertEquals(0, ((List<Object>) o.get('toMark')).size(), 'their own answers are not theirs to mark');
            System.assertEquals(0, ((List<Object>) o.get('handlers')).size(), 'nor are their own modules theirs to open');
            System.assertEquals('not_found', call('GET', 'try', new Map<String, String>{ 'id' => tid }, null, 404).get('error'), 'not the marking guide for their own answers');
            System.assertEquals('not_found', call('POST', 'mark', null, new Map<String, Object>{ 'id' => tid, 'points' => new List<Object>{ 2, 2 } }, 404).get('error'));
            System.assertEquals('not_found', call('POST', 'open', null, new Map<String, Object>{ 'contactId' => lee, 'n' => 5 }, 404).get('error'));
        }
        System.assertEquals(WCF_Training.TO_MARK, [SELECT Status__c FROM WCF_Quiz_Attempt__c WHERE Id = :tid].Status__c, 'still waiting for another trainer');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Module_Progress__c WHERE Contact__c = :lee AND Opened_By_Trainer__c = true]);
    }

    @IsTest static void staffWithoutTheTrainingPermissionSeeNothing() {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        String u = 'zz.train.std.' + System.currentTimeMillis() + '@example.com';
        User x = new User(Alias = 'zztrq', Email = u, Username = u, LastName = 'NoTraining', ProfileId = p.Id,
            TimeZoneSidKey = 'America/New_York', LocaleSidKey = 'en_US', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
        insert x;
        System.runAs(x) {
            call('GET', 'overview', null, null, 403);
            Map<String, Object> d = call('GET', 'try', new Map<String, String>{ 'id' => tryId() }, null, 403);
            System.assertEquals('forbidden', d.get('error'));
        }
    }

    @IsTest static void badStaffRequests() {
        System.runAs(trainer(true)) {
            call('GET', 'try', new Map<String, String>{ 'id' => who('StaffTrainOne') }, null, 400);
            call('GET', 'nothing', null, null, 404);
        }
    }
}
