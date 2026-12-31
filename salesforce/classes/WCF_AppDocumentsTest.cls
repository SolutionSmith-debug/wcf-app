/** Documents for dogs and programs (WCF_AppDocuments): one copy with Salesforce, who may, and nothing lost. */
@IsTest
private class WCF_AppDocumentsTest {
    static final String PDF = '%PDF-1.4 zztest ';
    static Integer pressed = 0;
    static String key() { return 'zztest-document-key-' + String.valueOf(pressed++).leftPad(4, '0'); }

    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Paper Handler');
        insert a;
        Dog__c d = new Dog__c(Name = 'ZZTEST Paper'), other = new Dog__c(Name = 'ZZTEST Other');
        insert new List<Dog__c>{ d, other };
        // What is on the dog without being a document of WCF's: its photo, a receipt and a paper its handler sent.
        WCF_Handler_Upload__c receipt = new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = Date.today(), Stored_In__c = 'Salesforce Files'),
            paper = new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = d.Id, Kind__c = 'Dog document', Category__c = 'Lab result', Taken_On__c = Date.today(), Stored_In__c = 'Salesforce Files');
        insert new List<WCF_Handler_Upload__c>{ receipt, paper };
        onDog(file(WCF_DogPhoto.TITLE, d.Id), null);
        onDog(file('ZZTEST Receipt', receipt.Id), d.Id);
        onDog(file('ZZTEST Lab', paper.Id), d.Id);
    }
    /** A file added in Salesforce, by someone else than whoever uses the app. */
    static Id file(String title, Id home) {
        ContentVersion v = new ContentVersion(Title = title, PathOnClient = title + '.pdf', VersionData = Blob.valueOf(PDF + title), FirstPublishLocationId = home);
        insert v;
        return [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
    }
    static void onDog(Id doc, Id dog) { if (dog != null) insert new ContentDocumentLink(ContentDocumentId = doc, LinkedEntityId = dog, ShareType = 'I'); }
    static Id dogId(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name].Id; }
    static Id docId(String title) { return [SELECT ContentDocumentId FROM ContentVersion WHERE Title = :title AND IsLatest = true LIMIT 1].ContentDocumentId; }

    /** The service dog manager's sign-in as Staff access leaves one: nothing of the runner's admin rights. */
    static User keeper(String tag) { return WCF_AppTestRoles.onTrack(tag, 'WCF_Canine_Track'); }

    static Map<String, Object> call(String method, String route, Map<String, Object> body) {
        send(method, route, body, null);
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static void send(String method, String route, Map<String, Object> body, String file) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappdocs/v1/' + route;
        req.httpMethod = method;
        if (method == 'GET' || file != null) { for (String k : body.keySet()) if (body.get(k) != null) req.params.put(k, String.valueOf(body.get(k))); }
        else req.requestBody = Blob.valueOf(JSON.serialize(body));
        if (file != null) req.requestBody = Blob.valueOf(file);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppDocuments.doGet(); else WCF_AppDocuments.doPost();
    }
    static Map<String, Object> up(String route, Map<String, Object> body, String file) {
        send('POST', route, body, file);
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, Object> adding(String place, String name, String kind) {
        return new Map<String, Object>{ 'place' => place, 'name' => name, 'kind' => kind, 'on' => '2026-12-01', 'until' => '2027-12-01', 'note' => 'ZZTEST note', 'type' => 'pdf', 'key' => key() };
    }
    static Map<String, Object> only(Object rows) {
        System.assertEquals(1, ((List<Object>) rows).size(), JSON.serialize(rows));
        return (Map<String, Object>) ((List<Object>) rows)[0];
    }
    static Map<String, Object> ok(Map<String, Object> m) { System.assertEquals(200, m.get('_status'), JSON.serialize(m)); return m; }
    static Integer onTheDog(Id doc, Id dog) { return [SELECT COUNT() FROM ContentDocumentLink WHERE ContentDocumentId = :doc AND LinkedEntityId = :dog]; }

    // =========================== a dog's ===========================

    @IsTest
    static void whatStaffAddIsOnTheDogInSalesforce() {
        Id dog = dogId('ZZTEST Paper'), doc;
        System.runAs(keeper('docadd')) {
            Map<String, Object> f = adding(dog, 'ZZTEST Rabies', 'Vaccination record');
            Map<String, Object> m = ok(up('add', f, PDF)), x = only(m.get('documents'));
            doc = (Id) x.get('doc');
            System.assertEquals(new List<Object>{ 'ZZTEST Rabies', 'Vaccination record', '2026-12-01', '2027-12-01', 'ZZTEST note', 'pdf', dog, null },
                new List<Object>{ x.get('name'), x.get('kind'), x.get('on'), x.get('until'), x.get('note'), x.get('type'), x.get('dogId'), x.get('under') });
            System.assertEquals(doc, m.get('doc'));
            System.assertEquals(doc, ok(up('add', f, PDF)).get('doc'), 'the same press again is the same document');
        }
        System.assertEquals(1, onTheDog(doc, dog));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Document__c]);
        System.assertEquals('ZZTEST Rabies', [SELECT Title FROM ContentDocument WHERE Id = :doc].Title);
    }

    @IsTest
    static void aFileAddedInSalesforceIsTheSameDocument() {
        Id dog = dogId('ZZTEST Paper'), doc = file('ZZTEST From Salesforce', dog);
        System.runAs(keeper('docsync')) {
            Map<String, Object> m = ok(call('GET', 'dog', new Map<String, Object>{ 'place' => dog })), x = only(m.get('documents'));
            System.assertEquals(new List<Object>{ doc, 'ZZTEST From Salesforce', null }, new List<Object>{ x.get('doc'), x.get('name'), x.get('kind') }, 'not the photo, the receipt or what the handler sent');
            // Someone else added it. Staff may still name it, say what it is, and give it a newer version.
            Map<String, Object> change = new Map<String, Object>{ 'place' => dog, 'doc' => doc, 'seen' => x.get('seen'), 'name' => 'ZZTEST Named', 'kind' => 'Insurance', 'on' => null, 'until' => null, 'note' => null };
            Map<String, Object> after = only(ok(call('POST', 'save', change)).get('documents'));
            System.assertEquals(new List<Object>{ 'ZZTEST Named', 'Insurance' }, new List<Object>{ after.get('name'), after.get('kind') });
            System.assertEquals('changed', call('POST', 'save', change).get('error'), 'never over a change they have not seen');
            Map<String, Object> newer = new Map<String, Object>{ 'place' => dog, 'doc' => doc, 'seen' => after.get('seen'), 'type' => 'pdf' };
            x = only(ok(up('newer', newer, PDF + 'two')).get('documents'));
            System.assertEquals(1, ((List<Object>) x.get('earlier')).size());
            System.assertEquals('ZZTEST Named', x.get('name'), 'a newer version keeps the name');
            ok(up('newer', newer, PDF + 'two'));
        }
        System.assertEquals('ZZTEST Named', [SELECT Title FROM ContentDocument WHERE Id = :doc].Title);
        System.assertEquals(2, [SELECT COUNT() FROM ContentVersion WHERE ContentDocumentId = :doc], 'the same file twice is one version');
    }

    @IsTest
    static void takenOffAndPutBack() {
        Id dog = dogId('ZZTEST Paper'), doc = file('ZZTEST Goes', dog);
        Map<String, Object> which = new Map<String, Object>{ 'place' => dog, 'doc' => doc };
        User u = keeper('docoff');
        System.runAs(u) {
            Map<String, Object> m = ok(call('POST', 'off', which));
            System.assertEquals(0, ((List<Object>) m.get('documents')).size());
            System.assertNotEquals(null, only(m.get('off')).get('offAt'));
            ok(call('POST', 'off', which));
            System.assertEquals('changed', call('POST', 'save', new Map<String, Object>{ 'place' => dog, 'doc' => doc, 'seen' => 'x', 'name' => 'ZZTEST', 'kind' => 'Other' }).get('error'));
        }
        System.assertEquals(0, onTheDog(doc, dog));
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocument WHERE Id = :doc], 'the file itself stays');
        System.runAs(u) {
            only(ok(call('POST', 'back', which)).get('documents'));
            ok(call('POST', 'back', which));
        }
        System.assertEquals(1, onTheDog(doc, dog));
    }

    @IsTest
    static void changedInSalesforceIsChangedInTheApp() {
        Id dog = dogId('ZZTEST Paper'), doc;
        User u = keeper('docback');
        System.runAs(u) { doc = (Id) ok(up('add', adding(dog, 'ZZTEST Both', 'Other'), PDF)).get('doc'); }
        update new ContentDocument(Id = doc, Title = 'ZZTEST Renamed there');
        System.runAs(u) { System.assertEquals('ZZTEST Renamed there', only(call('GET', 'dog', new Map<String, Object>{ 'place' => dog }).get('documents')).get('name')); }
        delete [SELECT Id FROM ContentDocumentLink WHERE ContentDocumentId = :doc AND LinkedEntityId = :dog];
        System.runAs(u) {
            Map<String, Object> m = call('GET', 'dog', new Map<String, Object>{ 'place' => dog });
            System.assertEquals(0, ((List<Object>) m.get('documents')).size());
            System.assertEquals('ZZTEST Renamed there', only(m.get('off')).get('name'), 'taken off there: it can be put back here');
        }
        delete new ContentDocument(Id = doc);
        System.runAs(u) { System.assertEquals(0, ((List<Object>) call('GET', 'dog', new Map<String, Object>{ 'place' => dog }).get('off')).size(), 'deleted there is gone here'); }
    }

    @IsTest
    static void shotsAndVisitsAndTheirFiles() {
        Id dog = dogId('ZZTEST Paper');
        Vaccination_Name__c shot = new Vaccination_Name__c(Dog__c = dog, Date_Given__c = Date.newInstance(2026, 11, 2), Due_Date__c = Date.newInstance(2027, 11, 2));
        insert shot;
        insert new Medical_Visit__c(Dog__c = dog, Visit_Date__c = Date.newInstance(2026, 10, 5), Reason_Chief_Complaint__c = 'ZZTEST checkup');
        Id doc = file('ZZTEST Certificate', shot.Id);
        System.runAs(keeper('docshot')) {
            Map<String, Object> m = ok(call('GET', 'dog', new Map<String, Object>{ 'place' => dog }));
            System.assertEquals(new List<Object>{ '2026-11-02', '2027-11-02' }, new List<Object>{ only(m.get('shots')).get('on'), only(m.get('shots')).get('due') });
            System.assertEquals('ZZTEST checkup', only(m.get('visits')).get('what'));
            System.assertEquals('Vaccination', only(m.get('documents')).get('under'));
            System.assertEquals('elsewhere', call('POST', 'off', new Map<String, Object>{ 'place' => dog, 'doc' => doc }).get('error'), 'a file on a shot is changed on the shot');
        }
    }

    @IsTest
    static void theFileItself() {
        Id dog = dogId('ZZTEST Paper'), other = dogId('ZZTEST Other'), doc = file('ZZTEST Opens', dog), receipt = docId('ZZTEST Receipt'), lab = docId('ZZTEST Lab');
        System.runAs(keeper('docfile')) {
            send('GET', 'file', new Map<String, Object>{ 'place' => dog, 'doc' => doc }, null);
            System.assertEquals(200, RestContext.response.statusCode);
            System.assertEquals(PDF + 'ZZTEST Opens', RestContext.response.responseBody.toString());
            System.assertEquals('pdf', RestContext.response.headers.get('X-WCF-Type'));
            System.assertEquals('ZZTEST+Opens', RestContext.response.headers.get('X-WCF-Name'));
            send('GET', 'file', new Map<String, Object>{ 'place' => dog, 'doc' => lab }, null);
            System.assertEquals(PDF + 'ZZTEST Lab', RestContext.response.responseBody.toString(), 'a paper the handler sent');
            System.assertEquals(404, call('GET', 'file', new Map<String, Object>{ 'place' => dog, 'doc' => receipt }).get('_status'), 'never a receipt');
            System.assertEquals(404, call('GET', 'file', new Map<String, Object>{ 'place' => other, 'doc' => doc }).get('_status'), 'only on its own dog');
            System.assertEquals(404, call('GET', 'file', new Map<String, Object>{ 'place' => 'k9', 'doc' => doc }).get('_status'));
        }
    }

    // =========================== a program's ===========================

    @IsTest
    static void aProgramsDocuments() {
        Id doc;
        System.runAs(WCF_AppTestRoles.onTrack('docres', 'WCF_Resiliency_Track')) {
            Map<String, Object> m = ok(up('add', adding('resiliency', 'ZZTEST Handout', 'Handout or guide'), PDF));
            doc = (Id) m.get('doc');
            System.assertEquals(new List<Object>{ true, null }, new List<Object>{ m.get('mayChange'), only(m.get('documents')).get('dogId') });
            System.assertEquals(400, up('add', adding('resiliency', 'ZZTEST', 'Lab result'), PDF).get('_status'), 'a dog\'s kind');
            for (String p : new List<String>{ 'k9', 'community', 'dogs', dogId('ZZTEST Paper') })
                System.assertEquals(403, call('GET', p.length() > 15 ? 'dog' : 'list', new Map<String, Object>{ 'place' => p }).get('_status'), p);
        }
        // Another manager on the same track, who didn't add it.
        System.runAs(WCF_AppTestRoles.onTrack('docres2', 'WCF_Resiliency_Track')) {
            Map<String, Object> x = only(call('GET', 'list', new Map<String, Object>{ 'place' => 'resiliency' }).get('documents'));
            x = only(ok(call('POST', 'save', new Map<String, Object>{ 'place' => 'resiliency', 'doc' => doc, 'seen' => x.get('seen'), 'name' => 'ZZTEST Guide', 'kind' => 'Handout or guide' })).get('documents'));
            System.assertEquals('ZZTEST Guide', x.get('name'));
            only(ok(up('newer', new Map<String, Object>{ 'place' => 'resiliency', 'doc' => doc, 'seen' => x.get('seen'), 'type' => 'docx' }, 'PK two')).get('documents'));
            only(ok(call('POST', 'off', new Map<String, Object>{ 'place' => 'resiliency', 'doc' => doc })).get('off'));
            only(ok(call('POST', 'back', new Map<String, Object>{ 'place' => 'resiliency', 'doc' => doc })).get('documents'));
        }
    }

    @IsTest
    static void whoMayNot() {
        Id dog = dogId('ZZTEST Paper'), doc = file('ZZTEST Private', dog);
        System.runAs(WCF_AppTestRoles.account('docplain', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call('GET', 'dog', new Map<String, Object>{ 'place' => dog }).get('_status'));
            System.assertEquals(403, call('GET', 'file', new Map<String, Object>{ 'place' => dog, 'doc' => doc }).get('_status'));
            System.assertEquals(403, up('add', adding(dog, 'ZZTEST No', 'Other'), PDF).get('_status'));
            System.assertEquals(403, call('GET', 'list', new Map<String, Object>{ 'place' => 'resiliency' }).get('_status'));
        }
        System.runAs(WCF_AppTestRoles.onTrack('docfac', 'WCF_Facilitator_Track')) {
            for (String p : new List<String>{ 'resiliency', 'k9', 'community', 'dogs' }) System.assertEquals(403, call('GET', 'list', new Map<String, Object>{ 'place' => p }).get('_status'), p);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Document__c]);
    }

    @IsTest
    static void everyDogsListAndBadRequests() {
        Id dog = dogId('ZZTEST Paper'), other = dogId('ZZTEST Other'), doc = file('ZZTEST Litter', dog), receipt = docId('ZZTEST Receipt');
        onDog(doc, other);
        System.runAs(keeper('docall')) {
            Set<Object> names = new Set<Object>();
            for (Object o : (List<Object>) ok(call('GET', 'list', new Map<String, Object>{ 'place' => 'dogs' })).get('documents'))
                if (((Map<String, Object>) o).get('doc') == doc) names.add(((Map<String, Object>) o).get('dogName'));
            System.assertEquals(new Set<Object>{ 'ZZTEST Paper', 'ZZTEST Other' }, names, 'one paper for two dogs');
            System.assertEquals(403, up('add', adding('dogs', 'ZZTEST', 'Other'), PDF).get('_status'), 'a document goes on one dog');
            Map<String, Object> f = adding(dog, WCF_DogPhoto.TITLE, 'Other');
            System.assertEquals('bad_name', up('add', f, PDF).get('error'));
            f = adding(dog, 'ZZTEST', 'Other');
            f.put('on', '2026-02-30');
            System.assertEquals('bad_date', up('add', f, PDF).get('error'));
            f.put('on', null);
            f.put('type', 'exe');
            System.assertEquals('bad_file', up('add', f, PDF).get('error'));
            f.put('type', 'pdf');
            System.assertEquals('no_file', up('add', f, '').get('error'));
            f.put('key', 'short');
            System.assertEquals(400, up('add', f, PDF).get('_status'));
            f.put('contact', 'x');
            System.assertEquals(400, up('add', f, PDF).get('_status'));
            System.assertEquals(400, call('GET', 'list', new Map<String, Object>{ 'place' => 'x' }).get('_status'));
            System.assertEquals(404, call('GET', 'nothing', new Map<String, Object>{ 'place' => dog }).get('_status'));
            System.assertEquals(404, call('POST', 'nothing', new Map<String, Object>{ 'place' => dog }).get('_status'));
            System.assertEquals(404, call('POST', 'off', new Map<String, Object>{ 'place' => dog, 'doc' => receipt }).get('_status'));
        }
    }
}
