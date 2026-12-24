@IsTest
private class WCF_MemberDogHealthTest {
    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Heat A'), b = new Contact(FirstName = 'ZZTEST', LastName = 'Heat B'), n = new Contact(FirstName = 'ZZTEST', LastName = 'Heat None');
        insert new List<Contact>{ a, b, n };
        Dog__c girl = new Dog__c(Name = 'ZZTEST Girl', Sex__c = 'Female'), boy = new Dog__c(Name = 'ZZTEST Boy', Sex__c = 'Male');
        insert new List<Dog__c>{ girl, boy };
        insert new List<Placement__c>{
            new Placement__c(Recipient__c = a.Id, Dog__c = girl.Id, Placement_Status__c = 'Active'),
            new Placement__c(Recipient__c = b.Id, Dog__c = boy.Id, Placement_Status__c = 'Active'),
            new Placement__c(Recipient__c = n.Id, Dog__c = girl.Id, Placement_Status__c = 'Ended')
        };
        insert new List<WCF_Handler_Upload__c>{ paper(a.Id, girl.Id, 'Lab result', null), paper(a.Id, girl.Id, 'Vaccination record', 'Rabies'), paper(b.Id, boy.Id, 'Lab result', null) };
    }
    static WCF_Handler_Upload__c paper(Id who, Id dogId, String category, String dueFor) {
        return new WCF_Handler_Upload__c(Handler__c = who, Dog__c = dogId, Kind__c = 'Dog document', Category__c = category, Taken_On__c = Date.today().addDays(-30),
            Due_On__c = dueFor == null ? null : Date.today().addDays(300), Due_For__c = dueFor, Stored_In__c = 'Salesforce Files', File_Type__c = 'application/pdf', File_Name__c = 'p.pdf');
    }

    static Id person(String last) { return [SELECT Id FROM Contact WHERE LastName = :last].Id; }
    static Id dogId(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name].Id; }
    static String day(Integer ago) { return String.valueOf(WCF_DogHealth.todayEt().addDays(-ago)); }

    static Map<String, Object> call(String method, String route, String contact, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberdoghealth/v1/' + route;
        req.httpMethod = method;
        if (contact != null) req.params.put('contact', contact);
        if (body != null) req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberDogHealth.doGet(); else WCF_MemberDogHealth.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, Object> post(String route, Map<String, Object> b) { return call('POST', route, null, JSON.serialize(b)); }
    static Map<String, Object> first(Map<String, Object> r, String k) { return (Map<String, Object>) ((List<Object>) r.get(k))[0]; }

    @IsTest
    static void aHandlerMarksAHeatOnceAndTakesItBack() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        Map<String, Object> mark = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'on' => day(3), 'signs' => new List<String>{ 'Bleeding', 'Swelling' }, 'note' => ' Restless ' };
        Map<String, Object> r = post('heat', mark);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a), r.get('contactId'));
        Map<String, Object> h = first(r, 'heats');
        System.assertEquals(day(3), h.get('on'));
        System.assertEquals('Restless', h.get('note'));
        System.assertEquals(2, ((List<Object>) h.get('signs')).size());
        System.assertEquals(false, h.get('seen'));
        System.assertEquals('already_marked', post('heat', mark).get('error'));
        mark.put('on', day(200));
        System.assertEquals(200, post('heat', mark).get('_status'), 'an earlier heat can be added');
        for (Object bad : new List<Object>{ day(-1), '2026-02-30', 'yesterday', null }) {
            mark.put('on', bad);
            System.assertEquals('bad_request', post('heat', mark).get('error'), String.valueOf(bad));
        }
        mark.put('on', day(400));
        mark.put('signs', new List<String>{ 'Something else' });
        System.assertEquals('bad_request', post('heat', mark).get('error'));
        mark.put('signs', 'Bleeding');
        System.assertEquals('bad_request', post('heat', mark).get('error'));
        mark.put('signs', null);
        mark.put('note', 'x'.repeat(501));
        System.assertEquals('bad_request', post('heat', mark).get('error'));

        Map<String, Object> away = new Map<String, Object>{ 'contact' => a, 'heat' => h.get('id') };
        System.assertEquals(1, ((List<Object>) post('heat/remove', away).get('heats')).size());
        System.assertEquals(404, post('heat/remove', away).get('_status'));
        WCF_Dog_Heat__c left = [SELECT Id FROM WCF_Dog_Heat__c LIMIT 1];
        WCF_DogHealth.seen(left.Id);
        System.assertEquals('already_seen', post('heat/remove', new Map<String, Object>{ 'contact' => a, 'heat' => left.Id }).get('error'));
    }

    @IsTest
    static void onlyTheirOwnDogAndTheirOwnRecords() {
        Id a = person('Heat A'), b = person('Heat B'), n = person('Heat None'), girl = dogId('ZZTEST Girl'), boy = dogId('ZZTEST Boy');
        Map<String, Object> mark = new Map<String, Object>{ 'contact' => b, 'dog' => girl, 'on' => day(3) };
        System.assertEquals('not_your_dog', post('heat', mark).get('error'));
        mark.put('contact', n);
        System.assertEquals('not_your_dog', post('heat', mark).get('error'), 'an ended placement');
        mark.put('contact', b);
        mark.put('dog', boy);
        System.assertEquals('male_dog', post('heat', mark).get('error'));
        mark.put('contact', a);
        mark.put('dog', girl);
        Map<String, Object> h = first(post('heat', mark), 'heats');
        System.assertEquals(404, post('heat/remove', new Map<String, Object>{ 'contact' => b, 'heat' => h.get('id') }).get('_status'));
        Id lab = [SELECT Id FROM WCF_Handler_Upload__c WHERE Handler__c = :a AND Category__c = 'Lab result'].Id;
        System.assertEquals(404, post('tests', new Map<String, Object>{ 'contact' => b, 'upload' => lab, 'tests' => new List<Object>() }).get('_status'));
        Map<String, Object> theirs = call('GET', 'health', b, null);
        System.assertEquals(0, ((List<Object>) theirs.get('heats')).size());
        System.assertEquals(1, ((List<Object>) theirs.get('papers')).size());
        Map<String, Object> none = call('GET', 'health', n, null);
        System.assertEquals(false, none.get('handler'));
        System.assertEquals(0, ((List<Object>) none.get('dogs')).size());
        System.assertEquals(404, call('GET', 'other', a, null).get('_status'));
        System.assertEquals(404, post('other', new Map<String, Object>{ 'contact' => a }).get('_status'));
        System.assertEquals(400, call('POST', 'heat', null, 'not json').get('_status'));

        // A heat someone else marked for the dog they have now: the day, not who or what.
        insert new WCF_Dog_Heat__c(Dog__c = girl, Handler__c = n, First_Signs_On__c = Date.today().addDays(-300), Note__c = 'Theirs', Signs__c = 'Bleeding');
        List<Object> hs = (List<Object>) call('GET', 'health', a, null).get('heats');
        Map<String, Object> old = (Map<String, Object>) hs[1];
        System.assertEquals(false, old.get('mine'));
        System.assertEquals(null, old.get('note'));
        System.assertEquals(0, ((List<Object>) old.get('signs')).size());
    }

    @IsTest
    static void whatALabResultWasTestedFor() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        Id lab = [SELECT Id FROM WCF_Handler_Upload__c WHERE Handler__c = :a AND Category__c = 'Lab result'].Id;
        Id shot = [SELECT Id FROM WCF_Handler_Upload__c WHERE Handler__c = :a AND Category__c = 'Vaccination record'].Id;
        List<Object> rows = new List<Object>{ new Map<String, Object>{ 'test' => ' Heartworm ', 'result' => 'Negative' }, new Map<String, Object>{ 'test' => 'Giardia', 'result' => '' } };
        Map<String, Object> b = new Map<String, Object>{ 'contact' => a, 'upload' => lab, 'tests' => rows };
        System.assertEquals(200, post('tests', b).get('_status'));
        System.assertEquals(200, post('tests', b).get('_status'));
        List<WCF_Dog_Test__c> kept = [SELECT Tested_For__c, Result__c FROM WCF_Dog_Test__c WHERE Upload__c = :lab ORDER BY Line__c];
        System.assertEquals(2, kept.size(), 'the list is replaced');
        System.assertEquals('Heartworm', kept[0].Tested_For__c);
        System.assertEquals(null, kept[1].Result__c);
        b.put('tests', new List<Object>{ new Map<String, Object>{ 'test' => '' } });
        System.assertEquals('bad_request', post('tests', b).get('error'));
        b.put('tests', 'Heartworm');
        System.assertEquals('bad_request', post('tests', b).get('error'));
        b.put('tests', rows);
        b.put('upload', shot);
        System.assertEquals('bad_request', post('tests', b).get('error'), 'only on a lab result');
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Dog_Test__c]);

        // Shots: the newest record of each, and never a lab result.
        insert paper(a, girl, 'Vaccination record', 'rabies');
        insert paper(a, girl, 'Vaccination record', null);
        List<Map<String, Object>> shots = WCF_DogHealth.shots(girl, a);
        System.assertEquals(2, shots.size(), shots);
        System.assertEquals(0, WCF_DogHealth.shots(girl, person('Heat B')).size());
        System.assertEquals(0, WCF_DogHealth.shots(null, a).size());
    }
}
