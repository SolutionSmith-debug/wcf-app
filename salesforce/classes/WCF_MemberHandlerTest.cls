@IsTest
private class WCF_MemberHandlerTest {
    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Handler A');
        Contact b = new Contact(FirstName = 'ZZTEST', LastName = 'Handler B');
        Contact n = new Contact(FirstName = 'ZZTEST', LastName = 'Not Handler');
        insert new List<Contact>{ a, b, n };
        Dog__c da = new Dog__c(Name = 'ZZTEST Ranger'), db = new Dog__c(Name = 'ZZTEST Scout'), dn = new Dog__c(Name = 'ZZTEST Old');
        insert new List<Dog__c>{ da, db, dn };
        insert new List<Placement__c>{
            new Placement__c(Recipient__c = a.Id, Dog__c = da.Id, Placement_Status__c = 'Active'),
            new Placement__c(Recipient__c = b.Id, Dog__c = db.Id, Placement_Status__c = 'Pending'),
            new Placement__c(Recipient__c = n.Id, Dog__c = dn.Id, Placement_Status__c = 'Ended')
        };
    }

    static Contact person(String last) { return [SELECT Id FROM Contact WHERE LastName = :last]; }
    static Dog__c dog(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Blob body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberhandler/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        req.requestBody = body;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberHandler.doGet(); else WCF_MemberHandler.doPost();
        Blob out = RestContext.response.responseBody;
        Map<String, Object> m = new Map<String, Object>{ '_status' => RestContext.response.statusCode };
        if (out != null && RestContext.response.headers.get('Content-Type') == 'application/json')
            m.putAll((Map<String, Object>) JSON.deserializeUntyped(out.toString()));
        return m;
    }
    static Map<String, Object> post(String route, Map<String, Object> b) { return call('POST', route, null, Blob.valueOf(JSON.serialize(b))); }

    static Map<String, String> receipt(Id cid, Id dogId) {
        return new Map<String, String>{
            'contact' => cid, 'kind' => 'Receipt', 'dog' => dogId, 'category' => 'Food', 'date' => String.valueOf(Date.today()),
            'amount' => '64.99', 'vendor' => 'Sample Pet Supply', 'note' => 'Big bag', 'name' => 'receipt.jpg', 'type' => 'image/jpeg',
            'autofilled' => '1', 'changed' => '0'
        };
    }
    static Blob jpeg() { return EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='); }

    @IsTest
    static void meSaysWhoIsAHandler() {
        Map<String, Object> a = call('GET', 'me', new Map<String, String>{ 'contact' => person('Handler A').Id }, null);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(true, a.get('handler'));
        System.assertEquals(1, ((List<Object>) a.get('dogs')).size());
        Map<String, Object> n = call('GET', 'me', new Map<String, String>{ 'contact' => person('Not Handler').Id }, null);
        System.assertEquals(false, n.get('handler'), 'an ended placement is not a handler');
        System.assertEquals(false, n.get('approved'));
        insert new WCF_Program__c(Contact__c = person('Not Handler').Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = WCF_Training.APPROVED);
        n = call('GET', 'me', new Map<String, String>{ 'contact' => person('Not Handler').Id }, null);
        System.assertEquals(true, n.get('approved'), 'their application is approved');
        System.assertEquals(false, n.get('handler'), 'and there is no dog yet');
        System.assertEquals(400, call('GET', 'me', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
    }

    @IsTest
    static void aHandlerPutsAPhotoOnTheirOwnDogOnly() {
        Contact a = person('Handler A'), b = person('Handler B'), n = person('Not Handler');
        Id dogId = dog('ZZTEST Ranger').Id;
        Map<String, String> q = new Map<String, String>{ 'contact' => a.Id, 'dog' => dogId };
        System.assertEquals(404, call('GET', 'dog-photo', q, null).get('_status'));
        System.assertEquals('bad_file', call('POST', 'dog-photo', q, Blob.valueOf('not a picture')).get('error'));
        Map<String, Object> r = call('POST', 'dog-photo', q, jpeg());
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a.Id), r.get('contactId'));
        System.assertEquals(200, call('POST', 'dog-photo', q, jpeg()).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :dogId], 'a new one takes the place of the old');
        System.assertEquals(200, call('GET', 'dog-photo', q, null).get('_status'));
        System.assertEquals(String.valueOf(a.Id), RestContext.response.headers.get('X-WCF-Contact'));
        List<Object> dogs = (List<Object>) call('GET', 'me', new Map<String, String>{ 'contact' => a.Id }, null).get('dogs');
        System.assertEquals(true, ((Map<String, Object>) dogs[0]).get('photo'));
        for (Contact other : new List<Contact>{ b, n }) {
            q.put('contact', other.Id);
            System.assertEquals('not_your_dog', call('GET', 'dog-photo', q, null).get('error'));
            System.assertEquals('not_your_dog', call('POST', 'dog-photo', q, jpeg()).get('error'));
        }
    }

    @IsTest
    static void aHandlerRenamesTheirOwnDogOnly() {
        Contact a = person('Handler A'), b = person('Handler B'), n = person('Not Handler');
        Id dogId = dog('ZZTEST Ranger').Id, old = dog('ZZTEST Old').Id;
        Map<String, Object> ask = new Map<String, Object>{ 'contact' => a.Id, 'dog' => dogId, 'name' => ' Zoë-Mae ' };
        Map<String, Object> r = post('dog-name', ask);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a.Id), r.get('contactId'));
        System.assertEquals(String.valueOf(dogId), r.get('dogId'));
        System.assertEquals('Zoë-Mae', r.get('name'));
        System.assertEquals(200, post('dog-name', ask).get('_status'), 'the same name again changes nothing');
        ask.put('name', 'O\'Malley J.R.');
        System.assertEquals(200, post('dog-name', ask).get('_status'));
        Dog__c d = [SELECT Name, Earlier_Names__c FROM Dog__c WHERE Id = :dogId];
        System.assertEquals('O\'Malley J.R.', d.Name);
        String day = System.now().format('yyyy-MM-dd', 'America/New_York');
        System.assertEquals(day + ' Zoë-Mae\n' + day + ' ZZTEST Ranger', d.Earlier_Names__c.replace('\r', ''));
        List<Object> dogs = (List<Object>) call('GET', 'me', new Map<String, String>{ 'contact' => a.Id }, null).get('dogs');
        System.assertEquals('O\'Malley J.R.', ((Map<String, Object>) dogs[0]).get('name'));

        for (Object bad : new List<Object>{ null, '', '  ', '123', 5, 'Rex\nBad', 'evil.com', 'a/b', '<b>Rex</b>', 'x'.repeat(41) }) {
            ask.put('name', bad);
            System.assertEquals('bad_dog_name', post('dog-name', ask).get('error'), 'refused: ' + bad);
        }
        ask.put('name', 'Taken');
        for (Contact other : new List<Contact>{ b, n }) {
            ask.put('contact', other.Id);
            System.assertEquals('not_your_dog', post('dog-name', ask).get('error'));
        }
        ask.put('dog', old);
        System.assertEquals('not_your_dog', post('dog-name', ask).get('error'), 'an ended placement');
        insert new Placement__c(Recipient__c = a.Id, Dog__c = old, Placement_Status__c = 'Active');
        ask.put('contact', a.Id);
        ask.put('name', 'o\'malley j.r.');
        System.assertEquals('same_name', post('dog-name', ask).get('error'));
        System.assertEquals('ZZTEST Old', [SELECT Name FROM Dog__c WHERE Id = :old].Name);
    }

    @IsTest
    static void receiptBecomesARecordAndAFileOnTheContact() {
        Contact a = person('Handler A');
        Id dogId = dog('ZZTEST Ranger').Id;
        Map<String, Object> r = call('POST', 'upload', receipt(a.Id, dogId), jpeg());
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a.Id), r.get('contactId'));
        String upId = (String) ((Map<String, Object>) r.get('upload')).get('id');
        WCF_Handler_Upload__c u = [SELECT Id, Handler__c, Dog__c, Amount__c, Category__c, Autofilled__c, Stored_In__c FROM WCF_Handler_Upload__c WHERE Id = :upId];
        System.assertEquals(a.Id, u.Handler__c);
        System.assertEquals(64.99, u.Amount__c);
        System.assertEquals(true, u.Autofilled__c);
        System.assertEquals('Salesforce Files', u.Stored_In__c);
        Id docId = [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :u.Id LIMIT 1].ContentDocumentId;
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocumentLink WHERE ContentDocumentId = :docId AND LinkedEntityId = :a.Id], 'file shows on the Contact');
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocumentLink WHERE ContentDocumentId = :docId AND LinkedEntityId = :dogId], 'and on the dog');

        Map<String, Object> list1 = call('GET', 'uploads', new Map<String, String>{ 'contact' => a.Id }, null);
        System.assertEquals(1, ((List<Object>) list1.get('uploads')).size());
        System.assertEquals(1, ((List<Object>) list1.get('totals')).size());

        call('GET', 'file', new Map<String, String>{ 'contact' => a.Id, 'upload' => u.Id }, null);
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals(String.valueOf(a.Id), RestContext.response.headers.get('X-WCF-Contact'));
        System.assertEquals(jpeg().size(), RestContext.response.responseBody.size());

        // Staff can attach more files to the record in Salesforce. "Open the file" is still the one the handler sent.
        List<ContentVersion> more = new List<ContentVersion>();
        for (Integer i = 0; i < 3; i++) more.add(new ContentVersion(Title = 'ZZ staff file ' + i, PathOnClient = 'zz' + i + '.txt', VersionData = Blob.valueOf('ZZ for staff only ' + i), FirstPublishLocationId = u.Id));
        insert more;
        System.assertEquals(4, [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :u.Id]);
        call('GET', 'file', new Map<String, String>{ 'contact' => a.Id, 'upload' => u.Id }, null);
        System.assertEquals(EncodingUtil.base64Encode(jpeg()), EncodingUtil.base64Encode(RestContext.response.responseBody), 'the handler\'s own file, not one added later');

        // A list that holds fewer than there are says how many it leaves out.
        System.assertEquals(0, list1.get('missing'));
        insert spent(a.Id, dogId, '2025-01-01', 10);
        WCF_MemberHandler.PAGE = 1;
        list1 = call('GET', 'uploads', new Map<String, String>{ 'contact' => a.Id }, null);
        System.assertEquals(1, ((List<Object>) list1.get('uploads')).size());
        System.assertEquals(1, list1.get('missing'));
    }

    static WCF_Handler_Upload__c spent(Id cid, Id dogId, String dayText, Decimal amount) {
        return new WCF_Handler_Upload__c(Handler__c = cid, Dog__c = dogId, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = Date.valueOf(dayText), Amount__c = amount,
            File_Name__c = 'r.jpg', File_Type__c = 'image/jpeg', Stored_In__c = 'Salesforce Files');
    }

    @IsTest
    static void expensesAreTheirOwnReceiptsInThoseDays() {
        Contact a = person('Handler A'), b = person('Handler B');
        Id da = dog('ZZTEST Ranger').Id, dbId = dog('ZZTEST Scout').Id;
        insert new List<WCF_Handler_Upload__c>{
            spent(a.Id, da, '2025-12-31', 30), spent(a.Id, da, '2025-01-01', 10.5), spent(a.Id, da, '2024-12-31', 99), spent(a.Id, da, '2026-01-01', 98), spent(b.Id, dbId, '2025-06-01', 77)
        };
        Map<String, String> q = new Map<String, String>{ 'contact' => a.Id, 'from' => '2025-01-01', 'to' => '2025-12-31' };
        Map<String, Object> r = call('GET', 'expenses', q, null);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a.Id), r.get('contactId'));
        System.assertEquals('ZZTEST Handler A', r.get('name'));
        System.assertEquals(false, r.get('more'));
        List<Object> items = (List<Object>) r.get('items');
        System.assertEquals(2, items.size(), 'first and last day count; other years and other people do not');
        Map<String, Object> first = (Map<String, Object>) items[0];
        System.assertEquals('2025-01-01', first.get('date'));
        System.assertEquals(10.5, first.get('amount'));
        System.assertEquals('ZZTEST Ranger', first.get('dog'));

        WCF_MemberHandler.EXPENSES_MAX = 1;
        r = call('GET', 'expenses', q, null);
        System.assertEquals(true, r.get('more'));
        System.assertEquals(1, ((List<Object>) r.get('items')).size());

        q.put('to', String.valueOf(Date.today().year()) + '-12-31');
        q.put('from', String.valueOf(Date.today().year()) + '-01-01');
        System.assertEquals(200, call('GET', 'expenses', q, null).get('_status'), 'a year that is not over');
        for (List<String> bad : new List<List<String>>{ new List<String>{ '2025-01-01', '2026-01-01' }, new List<String>{ '2025-02-01', '2025-01-01' }, new List<String>{ 'x', '2025-01-01' } }) {
            q.put('from', bad[0]);
            q.put('to', bad[1]);
            System.assertEquals(400, call('GET', 'expenses', q, null).get('_status'), bad);
        }
    }

    @IsTest
    static void videoRecordKeepsTheStorageKey() {
        Contact a = person('Handler A');
        Map<String, String> p = new Map<String, String>{
            'contact' => a.Id, 'kind' => 'Training video', 'dog' => dog('ZZTEST Ranger').Id, 'date' => String.valueOf(Date.today()),
            'note' => 'Settle', 'name' => 'settle.mp4', 'type' => 'video/mp4', 'size' => '12345678', 'key' => 'handler/00000000-0000-4000-8000-000000000001'
        };
        Map<String, Object> r = call('POST', 'upload', p, Blob.valueOf(''));
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals('handler/00000000-0000-4000-8000-000000000001', ((Map<String, Object>) r.get('upload')).get('storageKey'));
        p.put('key', '../other');
        System.assertEquals(400, call('POST', 'upload', p, Blob.valueOf('')).get('_status'));
        p.put('key', 'handler/00000000-0000-4000-8000-000000000001');
        p.put('type', 'image/jpeg');
        System.assertEquals(400, call('POST', 'upload', p, Blob.valueOf('')).get('_status'), 'a video must be a video');
    }

    @IsTest
    static void onlyTheirOwnDogsAndOnlyHandlers() {
        Contact a = person('Handler A'), n = person('Not Handler');
        Map<String, Object> wrongDog = call('POST', 'upload', receipt(a.Id, dog('ZZTEST Scout').Id), jpeg());
        System.assertEquals('not_your_dog', wrongDog.get('error'));
        Map<String, Object> notHandler = call('POST', 'upload', receipt(n.Id, dog('ZZTEST Old').Id), jpeg());
        System.assertEquals('not_handler', notHandler.get('error'));
        Map<String, String> bad = receipt(a.Id, dog('ZZTEST Ranger').Id);
        bad.put('amount', '-3');
        System.assertEquals(400, call('POST', 'upload', bad, jpeg()).get('_status'));
        bad = receipt(a.Id, dog('ZZTEST Ranger').Id);
        bad.put('date', String.valueOf(Date.today().addDays(30)));
        System.assertEquals(400, call('POST', 'upload', bad, jpeg()).get('_status'), 'no receipts from the future');
        System.assertEquals(400, call('POST', 'upload', receipt(a.Id, dog('ZZTEST Ranger').Id), Blob.valueOf('')).get('_status'), 'a receipt needs its file');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Handler_Upload__c]);
    }

    @IsTest
    static void someoneElsesUploadReadsAsNone() {
        Contact a = person('Handler A'), b = person('Handler B');
        Map<String, Object> r = call('POST', 'upload', receipt(a.Id, dog('ZZTEST Ranger').Id), jpeg());
        String id = (String) ((Map<String, Object>) r.get('upload')).get('id');
        System.assertEquals(404, call('GET', 'file', new Map<String, String>{ 'contact' => b.Id, 'upload' => id }, null).get('_status'));
        System.assertEquals(404, post('amend', new Map<String, Object>{ 'contact' => b.Id, 'upload' => id, 'category' => 'Gear', 'date' => String.valueOf(Date.today()), 'amount' => 1 }).get('_status'));
        System.assertEquals(404, post('remove', new Map<String, Object>{ 'contact' => b.Id, 'upload' => id }).get('_status'));
        System.assertEquals(0, ((List<Object>) call('GET', 'uploads', new Map<String, String>{ 'contact' => b.Id }, null).get('uploads')).size());
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Handler_Upload__c]);
    }

    @IsTest
    static void amendKeepsThatTheReaderWasCorrected() {
        Contact a = person('Handler A');
        Map<String, Object> r = call('POST', 'upload', receipt(a.Id, dog('ZZTEST Ranger').Id), jpeg());
        String id = (String) ((Map<String, Object>) r.get('upload')).get('id');
        Map<String, Object> m = post('amend', new Map<String, Object>{
            'contact' => a.Id, 'upload' => id, 'category' => 'Medicine', 'date' => String.valueOf(Date.today()), 'amount' => 70.25, 'vendor' => 'Clinic', 'note' => null
        });
        System.assertEquals(200, m.get('_status'), m);
        WCF_Handler_Upload__c u = [SELECT Amount__c, Category__c, Changed_After_Autofill__c, Amended_On__c FROM WCF_Handler_Upload__c WHERE Id = :id];
        System.assertEquals(70.25, u.Amount__c);
        System.assertEquals('Medicine', u.Category__c);
        System.assertEquals(true, u.Changed_After_Autofill__c);
        System.assertNotEquals(null, u.Amended_On__c);
    }

    @IsTest
    static void removeIsGoneForGoodUntilStaffSeeIt() {
        Contact a = person('Handler A');
        Id dogId = dog('ZZTEST Ranger').Id;
        String first = (String) ((Map<String, Object>) call('POST', 'upload', receipt(a.Id, dogId), jpeg()).get('upload')).get('id');
        String second = (String) ((Map<String, Object>) call('POST', 'upload', receipt(a.Id, dogId), jpeg()).get('upload')).get('id');
        Map<String, Object> gone = post('remove', new Map<String, Object>{ 'contact' => a.Id, 'upload' => first });
        System.assertEquals(true, gone.get('removed'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Id = :first]);
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocument]);
        update new WCF_Handler_Upload__c(Id = second, Seen_By_Staff__c = true);
        System.assertEquals('already_seen', post('remove', new Map<String, Object>{ 'contact' => a.Id, 'upload' => second }).get('error'));
    }

    // =========================== next due dates on dog records ===========================
    static Map<String, String> record(Id cid, Id dogId, String due, String dueFor) {
        return new Map<String, String>{
            'contact' => cid, 'kind' => 'Dog document', 'dog' => dogId, 'category' => 'Vaccination record', 'date' => String.valueOf(Date.today()),
            'note' => '', 'name' => 'rabies.jpg', 'type' => 'image/jpeg', 'due' => due, 'dueFor' => dueFor
        };
    }

    @IsTest
    static void aDogRecordCarriesWhenTheNextOneIsDue() {
        Contact a = person('Handler A');
        Id dogId = dog('ZZTEST Ranger').Id;
        String inAYear = String.valueOf(Date.today().addYears(1));
        Map<String, Object> r = call('POST', 'upload', record(a.Id, dogId, inAYear, 'Rabies'), jpeg());
        System.assertEquals(200, r.get('_status'), r);
        Map<String, Object> row = (Map<String, Object>) r.get('upload');
        System.assertEquals(inAYear, row.get('dueOn'));
        System.assertEquals('Rabies', row.get('dueFor'));
        String id = (String) row.get('id');

        List<Object> records = (List<Object>) call('GET', 'me', new Map<String, String>{ 'contact' => a.Id }, null).get('records');
        System.assertEquals(1, records.size());
        System.assertEquals(inAYear, ((Map<String, Object>) records[0]).get('dueOn'));

        String inThree = String.valueOf(Date.today().addYears(3));
        Map<String, Object> m = post('amend', new Map<String, Object>{
            'contact' => a.Id, 'upload' => id, 'category' => 'Vaccination record', 'date' => String.valueOf(Date.today()), 'due' => inThree, 'dueFor' => 'Rabies (3 year)'
        });
        System.assertEquals(200, m.get('_status'), m);
        System.assertEquals(Date.today().addYears(3), [SELECT Due_On__c FROM WCF_Handler_Upload__c WHERE Id = :id].Due_On__c);
        post('amend', new Map<String, Object>{ 'contact' => a.Id, 'upload' => id, 'category' => 'Vaccination record', 'date' => String.valueOf(Date.today()) });
        WCF_Handler_Upload__c cleared = [SELECT Due_On__c, Due_For__c FROM WCF_Handler_Upload__c WHERE Id = :id];
        System.assertEquals(null, cleared.Due_On__c, 'a blank date clears it');
        System.assertEquals(null, cleared.Due_For__c);

        System.assertEquals(400, call('POST', 'upload', record(a.Id, dogId, String.valueOf(Date.today().addYears(11)), null), jpeg()).get('_status'), 'not more than 10 years ahead');
        System.assertEquals(400, call('POST', 'upload', record(a.Id, dogId, '2027-02-30', null), jpeg()).get('_status'));
        Map<String, String> rc = receipt(a.Id, dogId);
        rc.put('due', inAYear);
        System.assertEquals(400, call('POST', 'upload', rc, jpeg()).get('_status'), 'receipts have no due date');
    }

    @IsTest
    static void dueListsHandlersWithARecordComingDueOnTheEmailDays() {
        Contact a = person('Handler A'), b = person('Handler B'), n = person('Not Handler');
        a.Email = 'zztest.a@example.org';
        b.Email = 'zztest.b@example.org';
        n.Email = 'zztest.n@example.org';
        update new List<Contact>{ a, b, n };
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = dog('ZZTEST Ranger').Id, Kind__c = 'Dog document', Category__c = 'Vaccination record',
                Taken_On__c = Date.today().addYears(-1), Due_On__c = Date.today().addDays(30), Stored_In__c = 'Salesforce Files'),
            new WCF_Handler_Upload__c(Handler__c = b.Id, Dog__c = dog('ZZTEST Scout').Id, Kind__c = 'Dog document', Category__c = 'Vaccination record',
                Taken_On__c = Date.today().addYears(-1), Due_On__c = Date.today().addDays(10), Stored_In__c = 'Salesforce Files'),
            new WCF_Handler_Upload__c(Handler__c = n.Id, Dog__c = dog('ZZTEST Old').Id, Kind__c = 'Dog document', Category__c = 'Vaccination record',
                Taken_On__c = Date.today().addYears(-1), Due_On__c = Date.today().addDays(7), Stored_In__c = 'Salesforce Files')
        };
        Map<String, Object> r = call('GET', 'due', new Map<String, String>{ 'day' => String.valueOf(Date.today()) }, null);
        System.assertEquals(200, r.get('_status'), r);
        List<Object> people = (List<Object>) r.get('people');
        System.assertEquals(1, people.size(), 'B is not on an email day; the ended placement is not a handler');
        System.assertEquals(String.valueOf(a.Id), ((Map<String, Object>) people[0]).get('contactId'));
        System.assertEquals('zztest.a@example.org', ((Map<String, Object>) people[0]).get('email'));
        System.assertEquals(400, call('GET', 'due', new Map<String, String>{ 'day' => String.valueOf(Date.today().addDays(9)) }, null).get('_status'));
        System.assertEquals(400, call('GET', 'due', new Map<String, String>{ 'day' => 'today' }, null).get('_status'));
    }

    // =========================== practice log ===========================
    static Map<String, Object> session(Id cid, Id dogId, Object minutes, List<Object> skills) {
        return new Map<String, Object>{ 'contact' => cid, 'dog' => dogId, 'date' => String.valueOf(Date.today()), 'minutes' => minutes, 'skills' => skills, 'note' => 'Good focus' };
    }

    @IsTest
    static void practiceIsLoggedListedAndTakenBack() {
        Contact a = person('Handler A'), b = person('Handler B');
        Id dogId = dog('ZZTEST Ranger').Id;
        List<String> skills = WCF_MemberHandler.skillList();
        System.assert(skills.size() >= 2, 'the skills come from the picklist');
        Map<String, Object> r = post('practice', session(a.Id, dogId, 25, new List<Object>{ skills[0], skills[1] }));
        System.assertEquals(200, r.get('_status'), r);
        Map<String, Object> row = (Map<String, Object>) r.get('session');
        System.assertEquals('25', String.valueOf(row.get('minutes')));
        System.assertEquals(2, ((List<Object>) row.get('skills')).size());
        WCF_Practice_Session__c s = [SELECT Handler__c, Dog__c, Placement__c, Minutes__c, Skills__c, Handler_Note__c FROM WCF_Practice_Session__c];
        System.assertEquals(a.Id, s.Handler__c);
        System.assertNotEquals(null, s.Placement__c);
        System.assertEquals('Good focus', s.Handler_Note__c);

        Map<String, Object> list1 = call('GET', 'practice', new Map<String, String>{ 'contact' => a.Id }, null);
        System.assertEquals(1, ((List<Object>) list1.get('sessions')).size());
        System.assertEquals(skills.size(), ((List<Object>) list1.get('skills')).size());
        System.assertEquals(0, ((List<Object>) call('GET', 'practice', new Map<String, String>{ 'contact' => b.Id }, null).get('sessions')).size());

        String id = (String) row.get('id');
        System.assertEquals(404, post('practice/remove', new Map<String, Object>{ 'contact' => b.Id, 'session' => id }).get('_status'), 'not someone else\'s');
        System.assertEquals(true, post('practice/remove', new Map<String, Object>{ 'contact' => a.Id, 'session' => id }).get('removed'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Practice_Session__c]);
    }

    static Map<String, Object> place() {
        return new Map<String, Object>{ 'time' => '14:05', 'zone' => 'America/New_York', 'place' => 'Near Sampletown, FL', 'name' => 'Hardware store', 'lat' => 26.934, 'lng' => -80.1,
            'weather' => new Map<String, Object>{ 'tempF' => 72.3, 'humidity' => 64, 'dewF' => 59.4, 'pressure' => 30.05, 'windMph' => 8, 'windFrom' => 'ESE', 'sky' => 'Partly Cloudy',
                'station' => 'Sample Airport (KSMP)', 'miles' => 3.2, 'at' => '2026-12-28T19:53:00.000Z' } };
    }

    @IsTest
    static void aPracticeKeepsThePlaceAndTheWeather() {
        Contact a = person('Handler A');
        Id dogId = dog('ZZTEST Ranger').Id;
        List<Object> skill = new List<Object>{ WCF_MemberHandler.skillList()[0] };
        Map<String, Object> m = session(a.Id, dogId, 25, skill);
        m.put('where', place());
        Map<String, Object> r = post('practice', m);
        System.assertEquals(200, r.get('_status'), r);
        Map<String, Object> w = (Map<String, Object>) ((Map<String, Object>) r.get('session')).get('where');
        System.assertEquals('Hardware store', w.get('name'));
        System.assertEquals('2026-12-28T19:53:00.000Z', ((Map<String, Object>) w.get('weather')).get('at'));
        WCF_Practice_Session__c s = [SELECT Start_Time__c, Latitude__c, Longitude__c, Humidity__c, Dew_Point_F__c, Pressure_InHg__c, Wind_From__c FROM WCF_Practice_Session__c];
        System.assertEquals('14:05', s.Start_Time__c);
        System.assertEquals(26.934, s.Latitude__c);
        System.assertEquals(64, s.Humidity__c);
        System.assertEquals(59.4, s.Dew_Point_F__c);
        System.assertEquals(30.05, s.Pressure_InHg__c);

        // The place alone is fine: some days have no weather, and a station can miss a value.
        Map<String, Object> dry = place(), gaps = place();
        dry.put('weather', null);
        ((Map<String, Object>) gaps.get('weather')).put('pressure', null);
        for (Map<String, Object> p : new List<Map<String, Object>>{ dry, gaps }) {
            m.put('where', p);
            System.assertEquals(200, post('practice', m).get('_status'));
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Practice_Session__c WHERE Weather_Station__c = null]);
        System.assertEquals(3, ((List<Object>) call('GET', 'practice', new Map<String, String>{ 'contact' => a.Id }, null).get('sessions')).size());

        List<Map<String, Object>> bad = new List<Map<String, Object>>();
        for (String k : new List<String>{ 'time', 'place', 'lat' }) { Map<String, Object> p = place(); p.remove(k); bad.add(p); }
        Map<String, Object> late = place(); late.put('time', '25:00'); bad.add(late);
        Map<String, Object> odd = new Map<String, Object>{ 'tempF' => 900, 'humidity' => 101, 'pressure' => '30', 'windFrom' => 'UP', 'at' => 'today', 'station' => null };
        for (String k : odd.keySet()) { Map<String, Object> p = place(); ((Map<String, Object>) p.get('weather')).put(k, odd.get(k)); bad.add(p); }
        for (Map<String, Object> p : bad) {
            m.put('where', p);
            System.assertEquals(400, post('practice', m).get('_status'), String.valueOf(p));
        }
        m.put('where', 'here');
        System.assertEquals(400, post('practice', m).get('_status'));
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Practice_Session__c]);
    }

    static final String KEY = '00000000-0000-4000-8000-000000000001';

    @IsTest
    static void sendingAgainAfterALostAnswerSavesOnce() {
        Contact a = person('Handler A'), b = person('Handler B');
        Map<String, Object> s = session(a.Id, dog('ZZTEST Ranger').Id, 25, new List<Object>{ WCF_MemberHandler.skillList()[0] });
        s.put('saveKey', KEY);
        Object first = ((Map<String, Object>) post('practice', s).get('session')).get('id');
        System.assertEquals(first, ((Map<String, Object>) post('practice', s).get('session')).get('id'), 'the one saved the first time');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Practice_Session__c]);
        // Someone else's key is their own, even when it reads the same.
        Map<String, Object> other = session(b.Id, dog('ZZTEST Scout').Id, 25, new List<Object>{ WCF_MemberHandler.skillList()[0] });
        other.put('saveKey', KEY);
        System.assertNotEquals(first, ((Map<String, Object>) post('practice', other).get('session')).get('id'));
        s.remove('saveKey');
        post('practice', s);
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Practice_Session__c], 'without a key each one counts, as before');

        Map<String, String> r = receipt(a.Id, dog('ZZTEST Ranger').Id);
        r.put('saveKey', KEY);
        for (Integer i = 0; i < 2; i++) System.assertEquals(200, call('POST', 'upload', r, Blob.valueOf('%PDF-1.7 x')).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Handler_Upload__c]);

        // A video's place in the app's storage is a key of its own.
        Map<String, String> v = new Map<String, String>{
            'contact' => a.Id, 'kind' => 'Training video', 'dog' => dog('ZZTEST Ranger').Id, 'date' => String.valueOf(Date.today()),
            'name' => 'settle.mp4', 'type' => 'video/mp4', 'size' => '100', 'key' => 'handler/' + KEY
        };
        for (Integer i = 0; i < 2; i++) System.assertEquals(200, call('POST', 'upload', v, Blob.valueOf('')).get('_status'));
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Handler_Upload__c]);
        for (String k : new List<String>{ 'handler/' + KEY, 'handler/1' + KEY.substring(1) }) {
            Map<String, Object> said = call('GET', 'stored', new Map<String, String>{ 'key' => k }, null);
            System.assertEquals(k, said.get('key'));
            System.assertEquals(k == 'handler/' + KEY, said.get('named'));
        }
        System.assertEquals(400, call('GET', 'stored', new Map<String, String>{ 'key' => 'x' }, null).get('_status'));
    }

    @IsTest
    static void practiceChecksEverything() {
        Contact a = person('Handler A'), n = person('Not Handler');
        Id dogId = dog('ZZTEST Ranger').Id;
        String skill = WCF_MemberHandler.skillList()[0];
        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            session(a.Id, dogId, 0, new List<Object>{ skill }), session(a.Id, dogId, 301, new List<Object>{ skill }),
            session(a.Id, dogId, 12.5, new List<Object>{ skill }), session(a.Id, dogId, '20', new List<Object>{ skill }),
            session(a.Id, dogId, 20, new List<Object>()), session(a.Id, dogId, 20, new List<Object>{ 'Juggling' }),
            session(a.Id, dogId, 20, new List<Object>{ skill, skill })
        };
        Map<String, Object> old = session(a.Id, dogId, 20, new List<Object>{ skill });
        old.put('date', String.valueOf(Date.today().addDays(-31)));
        bad.add(old);
        Map<String, Object> future = session(a.Id, dogId, 20, new List<Object>{ skill });
        future.put('date', String.valueOf(Date.today().addDays(5)));
        bad.add(future);
        for (Map<String, Object> m : bad) System.assertEquals(400, post('practice', m).get('_status'), m);
        System.assertEquals('not_your_dog', post('practice', session(a.Id, dog('ZZTEST Scout').Id, 20, new List<Object>{ skill })).get('error'));
        System.assertEquals('not_handler', post('practice', session(n.Id, dog('ZZTEST Old').Id, 20, new List<Object>{ skill })).get('error'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Practice_Session__c]);

        insert new WCF_Practice_Session__c(Handler__c = a.Id, Dog__c = dogId, Practice_Date__c = Date.today().addDays(-20), Minutes__c = 15, Skills__c = skill);
        WCF_Practice_Session__c s = [SELECT Id FROM WCF_Practice_Session__c];
        Test.setCreatedDate(s.Id, System.now().addDays(-15));
        System.assertEquals('too_old', post('practice/remove', new Map<String, Object>{ 'contact' => a.Id, 'session' => s.Id }).get('error'));
    }

    @IsTest
    static void commandLevelsAreTheirOwnAndKeepTheNewest() {
        Contact a = person('Handler A'), b = person('Handler B');
        Id dogId = dog('ZZTEST Ranger').Id;
        String skill = WCF_MemberHandler.skillList()[1];
        Map<String, Object> f = new Map<String, Object>{ 'contact' => a.Id, 'dog' => dogId, 'skill' => skill, 'percent' => 60 };
        Map<String, Object> r = post('practice/level', f);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals('60', String.valueOf(((Map<String, Object>) r.get('level')).get('percent')));
        f.put('percent', 100);
        System.assertEquals(200, post('practice/level', f).get('_status'));
        System.assertEquals(100, [SELECT Percent__c FROM WCF_Command_Level__c].Percent__c, 'one record, changed');

        for (Object bad : new List<Object>{ 101, -1, 12.5, '50', null }) {
            f.put('percent', bad);
            System.assertEquals(400, post('practice/level', f).get('_status'), 'percent ' + bad);
        }
        f.put('percent', 10);
        f.put('skill', 'Juggling');
        System.assertEquals('bad_request', post('practice/level', f).get('error'));
        f.put('skill', skill);
        f.put('contact', b.Id);
        System.assertEquals('not_your_dog', post('practice/level', f).get('error'));

        // Two for one command, as a merge can leave: the newest comes first.
        insert new WCF_Command_Level__c(Handler__c = a.Id, Dog__c = dogId, Skill__c = skill, Percent__c = 5, Set_On__c = System.now().addDays(-9));
        List<Object> levels = (List<Object>) call('GET', 'practice', new Map<String, String>{ 'contact' => a.Id }, null).get('levels');
        System.assertEquals(2, levels.size());
        System.assertEquals('100', String.valueOf(((Map<String, Object>) levels[0]).get('percent')));
        System.assertEquals(0, ((List<Object>) call('GET', 'practice', new Map<String, String>{ 'contact' => b.Id }, null).get('levels')).size());
    }

    @IsTest
    static void aCommandLessonShowsOnlyOnceWcfShowsIt() {
        Contact a = person('Handler A'), n = person('Not Handler');
        String skill = WCF_MemberHandler.skillList()[1];
        WCF_Command_Lesson__c x = new WCF_Command_Lesson__c(Name = skill, Lesson__c = '{"v":1,"steps":[]}', Module_Number__c = 4, Module_Part__c = 2,
            About__c = 'What it means.', Video_Id__c = 'abcdefghijk', Video_Title__c = 'A video', Video_By__c = 'A trainer');
        delete [SELECT Id FROM WCF_Command_Lesson__c];
        insert x;
        Map<String, String> q = new Map<String, String>{ 'contact' => a.Id, 'skill' => skill };
        Map<String, Object> hidden = call('GET', 'practice/lesson', q, null);
        System.assertEquals(200, hidden.get('_status'), hidden);
        System.assertEquals(null, hidden.get('lesson'));
        x.Show__c = true;
        update x;
        System.assertEquals('{"v":1,"steps":[]}', call('GET', 'practice/lesson', q, null).get('lesson'));
        Map<String, Object> c = (Map<String, Object>) ((List<Object>) call('GET', 'practice', new Map<String, String>{ 'contact' => a.Id }, null).get('commands'))[0];
        System.assertEquals(true, c.get('lesson'));
        System.assertEquals('4', String.valueOf(c.get('module')));
        System.assertEquals('What it means.', c.get('about'));
        System.assertEquals('abcdefghijk', c.get('videoId'));
        System.assertEquals(false, c.get('approved'), 'the app holds back what nobody approved');
        System.assertEquals(400, call('GET', 'practice/lesson', new Map<String, String>{ 'contact' => a.Id, 'skill' => 'Juggling' }, null).get('_status'));
        System.assertEquals('not_handler', call('GET', 'practice/lesson', new Map<String, String>{ 'contact' => n.Id, 'skill' => skill }, null).get('error'));
    }

    @IsTest
    static void theHandbookIsForHandlers() {
        Contact a = person('Handler A'), n = person('Not Handler');
        Map<String, String> q = new Map<String, String>{ 'contact' => a.Id, 'file' => 'pdf' };
        WCF_DogHandbook.testFiles = new Map<String, Blob>();
        System.assertEquals(false, call('GET', 'me', q, null).get('handbook'), 'no page before WCF has loaded the text');
        Map<String, Object> none = call('GET', 'handbook', q, null);
        System.assertEquals(200, none.get('_status'), none);
        System.assertEquals(null, none.get('handbook'));
        System.assertEquals(404, call('GET', 'handbook/file', q, null).get('_status'));

        WCF_DogHandbook.testFiles = new Map<String, Blob>{ 'WCF_DogHandbook' => Blob.valueOf('{"v":1,"steps":[]}'), 'WCF_DogHandbookPdf' => Blob.valueOf('%PDF-1.4') };
        System.assertEquals(true, call('GET', 'me', q, null).get('handbook'));
        Map<String, Object> r = call('GET', 'handbook', q, null);
        System.assertEquals('{"v":1,"steps":[]}', r.get('handbook'));
        System.assertEquals(new List<Object>{ 'pdf' }, (List<Object>) r.get('files'));
        System.assertEquals(String.valueOf(a.Id), r.get('contactId'));
        System.assertEquals(200, call('GET', 'handbook/file', q, null).get('_status'));
        System.assertEquals('application/pdf', RestContext.response.headers.get('Content-Type'));
        System.assertEquals(String.valueOf(a.Id), RestContext.response.headers.get('X-WCF-Contact'));
        q.put('file', 'xlsx');
        System.assertEquals(404, call('GET', 'handbook/file', q, null).get('_status'));
        q.put('file', 'WCF_DogHandbook');
        System.assertEquals(404, call('GET', 'handbook/file', q, null).get('_status'), 'only the two files, by their short names');

        q.put('contact', n.Id);
        q.put('file', 'pdf');
        System.assertEquals(false, call('GET', 'me', q, null).get('handbook'));
        System.assertEquals('not_handler', call('GET', 'handbook', q, null).get('error'));
        System.assertEquals('not_handler', call('GET', 'handbook/file', q, null).get('error'));
    }

    @IsTest
    static void unknownRoutesAndBadBodies() {
        System.assertEquals(404, call('GET', 'nothing', new Map<String, String>{ 'contact' => person('Handler A').Id }, null).get('_status'));
        System.assertEquals(400, call('POST', 'amend', null, Blob.valueOf('not json')).get('_status'));
    }
}
