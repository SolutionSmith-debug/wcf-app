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
        System.assertEquals(400, call('GET', 'me', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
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
    }

    @IsTest
    static void videoRecordKeepsTheStorageKey() {
        Contact a = person('Handler A');
        Map<String, String> p = new Map<String, String>{
            'contact' => a.Id, 'kind' => 'Training video', 'dog' => dog('ZZTEST Ranger').Id, 'date' => String.valueOf(Date.today()),
            'note' => 'Settle', 'name' => 'settle.mp4', 'type' => 'video/mp4', 'size' => '12345678', 'key' => 'handler/0f8fad5b-d9cb-469f-a165-70867728950e'
        };
        Map<String, Object> r = call('POST', 'upload', p, Blob.valueOf(''));
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals('handler/0f8fad5b-d9cb-469f-a165-70867728950e', ((Map<String, Object>) r.get('upload')).get('storageKey'));
        p.put('key', '../other');
        System.assertEquals(400, call('POST', 'upload', p, Blob.valueOf('')).get('_status'));
        p.put('key', 'handler/0f8fad5b-d9cb-469f-a165-70867728950e');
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

    @IsTest
    static void unknownRoutesAndBadBodies() {
        System.assertEquals(404, call('GET', 'nothing', new Map<String, String>{ 'contact' => person('Handler A').Id }, null).get('_status'));
        System.assertEquals(400, call('POST', 'amend', null, Blob.valueOf('not json')).get('_status'));
    }
}
