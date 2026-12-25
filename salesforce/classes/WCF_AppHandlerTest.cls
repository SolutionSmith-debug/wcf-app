@IsTest
private class WCF_AppHandlerTest {
    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Handler A');
        insert a;
        Dog__c d = new Dog__c(Name = 'ZZTEST Ranger');
        insert d;
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = Date.today(),
                Amount__c = 20.50, Stored_In__c = 'Salesforce Files', File_Type__c = 'image/jpeg', File_Name__c = 'r.jpg'),
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Training video', Taken_On__c = Date.today(),
                Stored_In__c = 'App storage', Storage_Key__c = 'handler/0f8fad5b-d9cb-469f-a165-70867728950e', File_Type__c = 'video/mp4', File_Name__c = 'v.mp4')
        };
        // A staff user who has the WCF Handler Uploads permission set, as the app's users will.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            String tag = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            User s = new User(ProfileId = UserInfo.getProfileId(), LastName = 'ZZTEST Staff', Alias = 'zzstaff', Email = 'zztest.staff@example.org',
                Username = 'zztest.staff.' + tag + '@example.org', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US',
                LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York');
            insert s;
            insert new PermissionSetAssignment(AssigneeId = s.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Handler_Uploads'].Id);
        }
    }

    static User staff() { return [SELECT Id FROM User WHERE LastName = 'ZZTEST Staff' LIMIT 1]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapphandler/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppHandler.doGet(); else WCF_AppHandler.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }

    @IsTest
    static void listsNewUploadsAndTotalsPerDog() {
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'uploads', new Map<String, String>{ 'show' => 'new' }, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(2, ((List<Object>) r.get('items')).size());
            System.assertEquals(0, r.get('missing'));
            List<Object> totals = (List<Object>) r.get('totals');
            System.assertEquals(1, totals.size());
            System.assertEquals(20.50, (Decimal) ((Map<String, Object>) totals[0]).get('total'));
            System.assertEquals(400, call('GET', 'uploads', new Map<String, String>{ 'show' => 'some' }, null).get('_status'));
            // A list that holds fewer than there are says how many it leaves out.
            WCF_AppHandler.LIST_MAX = 1;
            r = call('GET', 'uploads', new Map<String, String>{ 'show' => 'new' }, null);
            System.assertEquals(1, ((List<Object>) r.get('items')).size());
            System.assertEquals(1, r.get('missing'));
            r = call('GET', 'uploads', new Map<String, String>{ 'show' => 'all' }, null);
            System.assertEquals(1, r.get('missing'));
        }
    }

    @IsTest
    static void staffAddADogsPhoto() {
        Id dogId = [SELECT Id FROM Dog__c WHERE Name = 'ZZTEST Ranger'].Id;
        Map<String, String> q = new Map<String, String>{ 'dog' => dogId };
        System.runAs(staff()) {
            System.assertEquals(404, call('GET', 'dog-photo', q, null).get('_status'));
            System.assertEquals('bad_file', call('POST', 'dog-photo', q, 'not a picture').get('error'));
            System.assertEquals(400, call('GET', 'dog-photo', new Map<String, String>{ 'dog' => UserInfo.getUserId() }, null).get('_status'));
            RestContext.request.requestBody = EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==');
            RestContext.request.requestURI = '/services/apexrest/wcfapphandler/v1/dog-photo';
            RestContext.request.httpMethod = 'POST';
            RestContext.request.params.put('dog', dogId);
            RestContext.response = new RestResponse();
            WCF_AppHandler.doPost();
            System.assertEquals(200, RestContext.response.statusCode, RestContext.response.responseBody?.toString());
        }
        System.assertNotEquals(null, WCF_DogPhoto.photoOf(dogId));
    }

    @IsTest
    static void seenTakesItOffTheNewList() {
        System.runAs(staff()) {
            Id rid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Receipt'].Id;
            System.assertEquals(200, call('POST', 'seen', null, JSON.serialize(new Map<String, Object>{ 'id' => rid })).get('_status'));
            WCF_Handler_Upload__c u = [SELECT Seen_By_Staff__c, Seen_By__c FROM WCF_Handler_Upload__c WHERE Id = :rid];
            System.assertEquals(true, u.Seen_By_Staff__c);
            System.assertEquals(UserInfo.getUserId(), u.Seen_By__c);
            System.assertEquals(1, ((List<Object>) call('GET', 'uploads', new Map<String, String>{ 'show' => 'new' }, null).get('items')).size());
            System.assertEquals(400, call('POST', 'seen', null, '{"id":"bad"}').get('_status'));
        }
    }

    @IsTest
    static void staffDeleteAPhotoOrVideoButNeverAReceipt() {
        Id vid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Training video'].Id;
        Id rid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Receipt'].Id;
        System.runAs(staff()) {
            List<Object> media = (List<Object>) call('GET', 'uploads', new Map<String, String>{ 'show' => 'media' }, null).get('items');
            System.assertEquals(1, media.size(), 'photos and videos only');
            System.assertEquals(404, call('POST', 'remove', null, JSON.serialize(new Map<String, Object>{ 'id' => rid })).get('_status'));
            System.assertEquals(200, call('POST', 'seen', null, JSON.serialize(new Map<String, Object>{ 'id' => vid })).get('_status'));
            Map<String, Object> r = call('POST', 'remove', null, JSON.serialize(new Map<String, Object>{ 'id' => vid }));
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals('handler/0f8fad5b-d9cb-469f-a165-70867728950e', r.get('storageKey'));
            System.assertEquals(404, call('POST', 'remove', null, JSON.serialize(new Map<String, Object>{ 'id' => vid })).get('_status'), 'gone');
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Id = :vid]);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Id = :rid]);
    }

    @IsTest
    static void someoneWithoutTheRoleDeletesNothing() {
        Id vid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Training video'].Id;
        User u = staff();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :u.Id AND PermissionSet.Name = 'WCF_Handler_Uploads'];
            u.ProfileId = [SELECT Id FROM Profile WHERE Name = 'Minimum Access - Salesforce'].Id;
            update u;
        }
        System.runAs(u) {
            Object status = call('POST', 'remove', null, JSON.serialize(new Map<String, Object>{ 'id' => vid })).get('_status');
            System.assert(status == 403 || status == 404, status);
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Id = :vid]);
    }

    @IsTest
    static void mediaGivesTheStorageKeyForPhotosAndVideosOnly() {
        System.runAs(staff()) {
            Id vid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Training video'].Id;
            Id rid = [SELECT Id FROM WCF_Handler_Upload__c WHERE Kind__c = 'Receipt'].Id;
            Map<String, Object> m = call('GET', 'media', new Map<String, String>{ 'id' => vid }, null);
            System.assertEquals('handler/0f8fad5b-d9cb-469f-a165-70867728950e', m.get('storageKey'));
            System.assertEquals(404, call('GET', 'media', new Map<String, String>{ 'id' => rid }, null).get('_status'));
            System.assertEquals(404, call('GET', 'nothing', null, null).get('_status'));
        }
    }

    @IsTest
    static void dueGivesDogRecordsOfOpenPlacementsOnly() {
        Contact a = [SELECT Id FROM Contact WHERE LastName = 'Handler A'];
        Dog__c d = [SELECT Id FROM Dog__c WHERE Name = 'ZZTEST Ranger'];
        Contact gone = new Contact(FirstName = 'ZZTEST', LastName = 'Ended');
        insert gone;
        insert new List<Placement__c>{
            new Placement__c(Recipient__c = a.Id, Dog__c = d.Id, Placement_Status__c = 'Active'),
            new Placement__c(Recipient__c = gone.Id, Dog__c = d.Id, Placement_Status__c = 'Ended')
        };
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Dog document', Category__c = 'Vaccination record', Taken_On__c = Date.today(),
                Due_On__c = Date.today().addDays(20), Due_For__c = 'Rabies', Stored_In__c = 'Salesforce Files', File_Type__c = 'application/pdf', File_Name__c = 'r.pdf'),
            new WCF_Handler_Upload__c(Handler__c = gone.Id, Dog__c = d.Id, Kind__c = 'Dog document', Category__c = 'License or registration', Taken_On__c = Date.today(),
                Due_On__c = Date.today().addDays(5), Stored_In__c = 'Salesforce Files', File_Type__c = 'application/pdf', File_Name__c = 'l.pdf')
        };
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'due', null, null);
            System.assertEquals(200, r.get('_status'), r);
            List<Object> records = (List<Object>) r.get('records');
            System.assertEquals(1, records.size(), 'the ended placement is left out');
            Map<String, Object> x = (Map<String, Object>) records[0];
            System.assertEquals('Rabies', x.get('dueFor'));
            System.assertEquals(String.valueOf(Date.today().addDays(20)), x.get('dueOn'));
        }
    }

    @IsTest
    static void practiceGivesEveryOpenPlacementAndTheWeeksSessions() {
        Contact a = [SELECT Id FROM Contact WHERE LastName = 'Handler A'];
        Dog__c d = [SELECT Id FROM Dog__c WHERE Name = 'ZZTEST Ranger'];
        insert new Placement__c(Recipient__c = a.Id, Dog__c = d.Id, Placement_Status__c = 'Pending');
        String skill = WCF_MemberHandler.skillList()[0];
        insert new List<WCF_Practice_Session__c>{
            new WCF_Practice_Session__c(Handler__c = a.Id, Dog__c = d.Id, Practice_Date__c = Date.today(), Minutes__c = 20, Skills__c = skill, Handler_Note__c = 'Calm'),
            new WCF_Practice_Session__c(Handler__c = a.Id, Dog__c = d.Id, Practice_Date__c = Date.today().addDays(-200), Minutes__c = 30, Skills__c = skill)
        };
        insert new WCF_Command_Level__c(Handler__c = a.Id, Dog__c = d.Id, Skill__c = skill, Percent__c = 70, Set_On__c = System.now());
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'practice', new Map<String, String>{ 'weeks' => '8' }, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(1, ((List<Object>) r.get('handlers')).size());
            List<Object> sessions = (List<Object>) r.get('sessions');
            System.assertEquals(1, sessions.size(), 'only the weeks asked for');
            System.assertEquals('Calm', ((Map<String, Object>) sessions[0]).get('note'));
            System.assertEquals('70', String.valueOf(((Map<String, Object>) ((List<Object>) r.get('levels'))[0]).get('percent')));
            System.assertEquals(400, call('GET', 'practice', new Map<String, String>{ 'weeks' => '0' }, null).get('_status'));
            System.assertEquals(400, call('GET', 'practice', new Map<String, String>{ 'weeks' => '27' }, null).get('_status'));
            System.assertEquals(400, call('GET', 'practice', null, null).get('_status'));
        }
    }
}
