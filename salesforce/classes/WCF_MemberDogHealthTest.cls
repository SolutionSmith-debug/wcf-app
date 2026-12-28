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
        System.assertEquals('already_marked', post('heat', mark).get('error'));
        mark.put('on', day(200));
        System.assertEquals(200, post('heat', mark).get('_status'), 'an earlier heat can be added');
        for (Object bad : new List<Object>{ day(-1), '2026-02-30', 'yesterday', null }) {
            mark.put('on', bad);
            System.assertEquals('bad_request', post('heat', mark).get('error'), 'day: ' + bad);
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
        System.assertEquals(200, post('heat/remove', new Map<String, Object>{ 'contact' => a, 'heat' => left.Id }).get('_status'), 'also once staff have seen it');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Dog_Heat__c]);
    }

    @IsTest
    static void aHandlerPutsAHeatRight() {
        Id a = person('Heat A'), b = person('Heat B'), girl = dogId('ZZTEST Girl');
        post('heat', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'on' => day(200) });
        Id hid = (Id) first(post('heat', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'on' => day(3), 'signs' => new List<String>{ 'Bleeding' }, 'note' => 'One' }), 'heats').get('id');
        WCF_DogHealth.seen(hid);

        // Saved as it was: nothing for staff to look at again.
        Map<String, Object> fix = new Map<String, Object>{ 'contact' => a, 'heat' => hid, 'on' => day(3), 'signs' => new List<String>{ 'Bleeding' }, 'note' => 'One' };
        System.assertEquals(200, post('heat/change', fix).get('_status'));
        System.assertEquals(true, [SELECT Seen_By_Staff__c FROM WCF_Dog_Heat__c WHERE Id = :hid].Seen_By_Staff__c);

        // Only the capitals of the note changed: that is saved too, and staff look again.
        fix.put('note', 'ONE');
        System.assertEquals(200, post('heat/change', fix).get('_status'));
        WCF_Dog_Heat__c caps = [SELECT Note__c, Seen_By_Staff__c FROM WCF_Dog_Heat__c WHERE Id = :hid];
        System.assert('ONE'.equals(caps.Note__c), 'the note as it was typed: ' + caps.Note__c);
        System.assertEquals(false, caps.Seen_By_Staff__c, 'staff look at it again');
        WCF_DogHealth.seen(hid);

        fix.put('on', day(10));
        fix.put('signs', new List<String>{ 'Swelling' });
        fix.put('note', '');
        Map<String, Object> r = post('heat/change', fix);
        System.assertEquals(200, r.get('_status'), 'a week from its own old day is not another heat: ' + r);
        System.assertEquals(day(10), first(r, 'heats').get('on'));
        WCF_Dog_Heat__c h = [SELECT Handler__c, Signs__c, Note__c, Seen_By_Staff__c, Seen_On__c FROM WCF_Dog_Heat__c WHERE Id = :hid];
        System.assertEquals(a, h.Handler__c);
        System.assertEquals('Swelling', h.Signs__c);
        System.assertEquals(null, h.Note__c);
        System.assertEquals(false, h.Seen_By_Staff__c, 'staff look at it again');
        System.assertNotEquals(null, h.Seen_On__c, 'when they last did stays');

        fix.put('on', day(190));
        System.assertEquals('already_marked', post('heat/change', fix).get('error'));
        fix.put('on', day(-1));
        System.assertEquals('bad_request', post('heat/change', fix).get('error'));
        fix.put('on', day(5));
        fix.put('contact', b);
        System.assertEquals(404, post('heat/change', fix).get('_status'), 'only whoever marked it');

        // Once the dog is no longer with them, what they marked stays as it is.
        fix.put('contact', a);
        update new Placement__c(Id = [SELECT Id FROM Placement__c WHERE Recipient__c = :a].Id, Placement_Status__c = 'Ended');
        System.assertEquals('not_your_dog', post('heat/change', fix).get('error'));
        System.assertEquals('not_your_dog', post('heat/remove', new Map<String, Object>{ 'contact' => a, 'heat' => hid }).get('error'));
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
        List<Object> rows = new List<Object>{ new Map<String, Object>{ 'test' => ' Heartworm ', 'result' => '1.5', 'unit' => 'ng/mL', 'low' => 0, 'high' => 2.75 }, new Map<String, Object>{ 'test' => 'Giardia', 'result' => '' } };
        Map<String, Object> b = new Map<String, Object>{ 'contact' => a, 'upload' => lab, 'tests' => rows };
        System.assertEquals(200, post('tests', b).get('_status'));
        System.assertEquals(200, post('tests', b).get('_status'));
        List<WCF_Dog_Test__c> kept = [SELECT Tested_For__c, Result__c, Unit__c, High__c FROM WCF_Dog_Test__c WHERE Upload__c = :lab ORDER BY Line__c];
        System.assertEquals(2, kept.size(), 'the list is replaced');
        System.assertEquals('Heartworm', kept[0].Tested_For__c);
        System.assertEquals('ng/mL', kept[0].Unit__c);
        System.assertEquals(2.75, kept[0].High__c);
        System.assertEquals(null, kept[1].Result__c);
        // What a DNA report says, never its number or what it says about the parents.
        insert new WCF_Dog_DNA__c(Dog__c = girl, Report_Number__c = 'ZZ-9', Markers__c = 'ZZ marker | Clear', Father_Match__c = 'Does not match');
        Map<String, Object> dna = (Map<String, Object>) first(call('GET', 'health', a, null), 'dogs').get('dna');
        System.assertEquals('Clear', first(dna, 'markers').get('result'));
        System.assert(!dna.containsKey('reportNumber') && !dna.containsKey('father'), dna);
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
