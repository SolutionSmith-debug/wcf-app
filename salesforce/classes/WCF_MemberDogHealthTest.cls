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

    // =========================== the feeding tracker ===========================
    static Map<String, Object> plan(Id who, Id dog, Integer ago, Decimal kcal) {
        return new Map<String, Object>{ 'contact' => who, 'dog' => dog, 'startsOn' => day(ago), 'details' => new Map<String, Object>{ 'weightLb' => 66, 'food' => 'ZZTEST food' }, 'kcal' => kcal, 'mainG' => 858.14, 'foodKcalKg' => 1532 };
    }
    static List<Object> days(Map<String, Object> r) { return (List<Object>) first(r, 'dogs').get('days'); }

    @IsTest
    static void aHandlerKeepsAFeedingPlanAndADailyLog() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        Map<String, Object> eaten = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(5), 'mainG' => 850.5, 'extraKcal' => 100, 'water' => true, 'stool' => 2, 'appetite' => 'Normal',
            'activityMin' => 60, 'recovery' => 'Normal', 'weightLb' => 66.4, 'body' => 5, 'muscle' => 'Normal', 'note' => ' Good day ' };
        Map<String, Object> r = post('feeding/day', eaten);
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(null, ((Map<String, Object>) days(r)[0]).get('targetKcal'), 'no plan yet');
        System.assertEquals('no_plan', post('feeding/supplies', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'supplies' => new Map<String, Object>() }).get('error'));

        r = post('feeding/plan', plan(a, girl, 10, 1433.43));
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(String.valueOf(a), r.get('contactId'));
        Map<String, Object> dog = first(r, 'dogs');
        System.assertEquals(1, ((List<Object>) dog.get('plans')).size());
        Map<String, Object> d = (Map<String, Object>) days(r)[0];
        System.assertEquals(1433.43, d.get('targetKcal'), 'a day already logged is held against the plan it falls in');
        System.assertEquals('Good day', d.get('note'));
        System.assertEquals(true, d.get('water'));
        System.assertEquals(850.5, d.get('mainG'));

        // The same start day puts it right. A new one keeps the old plan, and the prices move along.
        post('feeding/plan', plan(a, girl, 10, 1400));
        post('feeding/supplies', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'supplies' => new Map<String, Object>{ 'dogs' => 1 } });
        post('feeding/plan', plan(a, girl, 2, 1500));
        eaten.put('day', day(1));
        eaten.put('water', false);
        r = post('feeding/day', eaten);
        dog = first(r, 'dogs');
        System.assertEquals(2, ((List<Object>) dog.get('plans')).size());
        System.assertEquals(1, ((Map<String, Object>) dog.get('supplies')).get('dogs'));
        System.assertEquals(2, days(r).size());
        System.assertEquals(1500, ((Map<String, Object>) days(r)[0]).get('targetKcal'));
        System.assertEquals(1400, ((Map<String, Object>) days(r)[1]).get('targetKcal'));
        // The same day again is the same day.
        eaten.put('stool', 4);
        r = post('feeding/day', eaten);
        System.assertEquals(2, days(r).size());
        System.assertEquals(4, ((Map<String, Object>) days(r)[0]).get('stool'));
        System.assertEquals(1, days(post('feeding/day/remove', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(1) })).size());
        System.assertEquals(1, days(call('GET', 'feeding', a, null)).size());
    }

    @IsTest
    static void aTrackerIsOneHandlersAndOneDogs() {
        Id a = person('Heat A'), b = person('Heat B'), n = person('Heat None'), girl = dogId('ZZTEST Girl');
        System.assertEquals(200, post('feeding/plan', plan(a, girl, 0, 1400)).get('_status'));
        insert new WCF_Feeding_Day__c(Dog__c = girl, Handler__c = n, Day__c = Date.today(), Note__c = 'Earlier handler');
        insert new WCF_Feeding_Day__c(Dog__c = girl, Day__c = Date.today(), Note__c = 'WCF');
        System.assertEquals(0, days(call('GET', 'feeding', a, null)).size(), 'never an earlier handler, or WCF');
        for (Id other : new List<Id>{ b, n }) {
            for (String route : new List<String>{ 'feeding/plan', 'feeding/day', 'feeding/day/remove', 'feeding/entry', 'feeding/entry/remove', 'feeding/done', 'feeding/supplies', 'feeding/ask' })
                System.assertEquals('not_your_dog', post(route, plan(other, girl, 0, 1)).get('error'), route);
        }
        System.assertEquals(0, ((List<Object>) ((Map<String, Object>) first(call('GET', 'feeding', b, null), 'dogs')).get('plans')).size());
        System.assertEquals(0, ((List<Object>) call('GET', 'feeding', n, null).get('dogs')).size());
        System.assertEquals(404, post('feeding/other', plan(a, girl, 0, 1)).get('_status'));
        Map<String, Object> bad = plan(a, girl, -1, 1);
        System.assertEquals('bad_request', post('feeding/plan', bad).get('error'), 'a day to come');
        bad = plan(a, girl, 0, -1);
        System.assertEquals('bad_request', post('feeding/plan', bad).get('error'));
        bad = plan(a, girl, 0, 1);
        bad.put('details', 'text');
        System.assertEquals('bad_request', post('feeding/plan', bad).get('error'));
        for (Map<String, Object> d : new List<Map<String, Object>>{ new Map<String, Object>{ 'appetite' => 'Huge' }, new Map<String, Object>{ 'water' => 'Yes' }, new Map<String, Object>{ 'mainG' => 'x' }, new Map<String, Object>{ 'note' => 'x'.repeat(501) } }) {
            d.putAll(new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(0) });
            System.assertEquals('bad_request', post('feeding/day', d).get('error'), d);
        }
    }

    static Map<String, Object> fed(Id who, Id dog, String key, String at, String kind, Decimal amount) {
        return new Map<String, Object>{ 'contact' => who, 'dog' => dog, 'day' => day(0), 'entry' => new Map<String, Object>{ 'key' => key, 'at' => at, 'kind' => kind, 'name' => kind == 'main' ? null : 'ZZTEST treat',
            'grams' => kind == 'main' ? amount : null, 'kcal' => kind == 'main' ? null : amount, 'left' => null } };
    }

    @IsTest
    static void aDayIsLoggedOneFeedingAtATime() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        post('feeding/plan', plan(a, girl, 3, 1400));
        Map<String, Object> r = post('feeding/entry', fed(a, girl, 'key-evening', '17:30', 'main', 200.5));
        System.assertEquals(200, r.get('_status'), r);
        r = post('feeding/entry', fed(a, girl, 'key-morning', '07:00', 'main', 180));
        Map<String, Object> d = (Map<String, Object>) days(r)[0];
        System.assertEquals('07:00', first(d, 'entries').get('at'), 'soonest first');
        System.assertEquals(380.5, d.get('mainG'));
        System.assertEquals(null, d.get('extraKcal'), 'nobody has said there were no extras');
        System.assertEquals(true, d.get('open'));
        System.assertEquals(1400, d.get('targetKcal'));
        // The same press again adds nothing. The same key with other words is refused.
        System.assertEquals(2, ((List<Object>) ((Map<String, Object>) days(post('feeding/entry', fed(a, girl, 'key-morning', '07:00', 'main', 180)))[0]).get('entries')).size());
        System.assertEquals('bad_request', post('feeding/entry', fed(a, girl, 'key-morning', '07:00', 'main', 181)).get('error'));
        for (Map<String, Object> bad : new List<Map<String, Object>>{ fed(a, girl, 'k1', '24:00', 'main', 1), fed(a, girl, 'k2', '07:00', 'main', null), fed(a, girl, 'k3', '07:00', 'snack', 1), fed(a, girl, null, '07:00', 'main', 1) })
            System.assertEquals('bad_request', post('feeding/entry', bad).get('error'), bad);
    }

    @IsTest
    static void theDayIsOverAndAFeedingIsTakenOff() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        post('feeding/plan', plan(a, girl, 3, 1400));
        post('feeding/entry', fed(a, girl, 'key-evening', '17:30', 'main', 200.5));
        post('feeding/entry', fed(a, girl, 'key-morning', '07:00', 'main', 180));
        Map<String, Object> done = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(0), 'done' => true };
        Map<String, Object> r, d = (Map<String, Object>) days(post('feeding/done', done))[0];
        System.assertEquals(false, d.get('open'));
        System.assertEquals(0, d.get('extraKcal'), 'that was everything, so there were no extras');
        d = (Map<String, Object>) days(post('feeding/entry', fed(a, girl, 'key-treat', '20:00', 'extra', 40)))[0];
        System.assertEquals(40, d.get('extraKcal'));
        // The rest of the day is saved apart, and keeps the feedings' sums.
        d = (Map<String, Object>) days(post('feeding/day', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(0), 'water' => true, 'mainG' => 1, 'extraKcal' => 1 }))[0];
        System.assertEquals(380.5, d.get('mainG'));
        System.assertEquals(true, d.get('water'));

        Test.startTest();
        Map<String, Object> off = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(0), 'key' => 'key-treat' };
        for (String k : new List<String>{ 'key-treat', 'key-morning', 'key-evening' }) { off.put('key', k); r = post('feeding/entry/remove', off); }
        d = (Map<String, Object>) days(r)[0];
        System.assertEquals(null, d.get('mainG'), 'the water is still there, the food is not');
        System.assertEquals('bad_request', post('feeding/done', done).get('error'), 'nothing is logged');
        Test.stopTest();
    }

    @IsTest
    static void aWholeDayTakesNoSingleFeedings() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        post('feeding/day', new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(1), 'mainG' => 300 });
        Map<String, Object> e = fed(a, girl, 'key-late', '18:00', 'main', 100);
        e.put('day', day(1));
        System.assertEquals('whole_day', post('feeding/entry', e).get('error'));
        // A day with nothing else in it goes with its last feeding.
        e.put('day', day(2));
        System.assertEquals(2, days(post('feeding/entry', e)).size());
        Map<String, Object> off = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'day' => day(2), 'key' => 'key-late' };
        System.assertEquals(1, days(post('feeding/entry/remove', off)).size());
    }

    @IsTest
    static void wcfLooksAtAPlanAndTheHandlerIsNeverToldWho() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        Map<String, Object> asked = new Map<String, Object>{ 'contact' => a, 'dog' => girl, 'copy' => null };
        System.assertEquals('no_plan', post('feeding/ask', asked).get('error'));
        Map<String, Object> p = plan(a, girl, 5, 1400);
        p.put('copy', null);
        Map<String, Object> dog = first(post('feeding/plan', p), 'dogs');
        System.assertEquals(day(5) + '/1', dog.get('copy'));
        System.assertEquals('changed', post('feeding/plan', p).get('error'), 'the page that saves has to show the plan as it is');
        asked.put('copy', dog.get('copy'));
        dog = first(post('feeding/ask', asked), 'dogs');
        System.assertNotEquals(null, ((Map<String, Object>) dog.get('review')).get('askedOn'));

        Map<String, Object> said = new Map<String, Object>{ 'copy' => dog.get('copy'), 'decision' => 'Reviewed', 'vet' => 'ZZTEST Vet', 'vetOn' => day(1), 'label' => true };
        for (String k : new List<String>{ 'vet', 'vetOn', 'label' }) {
            Map<String, Object> bad = said.clone();
            bad.remove(k);
            try { WCF_DogFeeding.review(girl, a, bad, 'ZZTEST Staff'); System.assert(false, k); } catch (WCF_DogHealth.NoException n) { System.assertEquals('bad_request', n.code, k); }
        }
        WCF_DogFeeding.review(girl, a, said, 'ZZTEST Staff');
        Map<String, Object> r = call('GET', 'feeding', a, null), review = (Map<String, Object>) first(r, 'dogs').get('review');
        System.assertEquals('Reviewed', review.get('state'));
        System.assertEquals(null, review.get('askedOn'));
        System.assert(!JSON.serialize(r).contains('ZZTEST Staff'), 'never who at WCF');
        System.assertEquals('ZZTEST Vet', first(review, 'steps').get('vet'));

        Test.startTest();
        // A plan changed afterwards isn't the one they looked at. The same plan saved again is.
        p.put('copy', dog.get('copy'));
        System.assertEquals('Reviewed', ((Map<String, Object>) first(post('feeding/plan', p), 'dogs').get('review')).get('state'));
        p.put('kcal', 1500);
        dog = first(post('feeding/plan', p), 'dogs');
        System.assertEquals(day(5) + '/2', dog.get('copy'));
        review = (Map<String, Object>) dog.get('review');
        System.assertEquals(null, review.get('state'));
        System.assertEquals('Changed', first(review, 'steps').get('what'));
        System.assertEquals(1400, first(review, 'steps').get('kcal'), 'what it was before');

        // A hold stays with the dog's next plan, until WCF lifts it.
        try { WCF_DogFeeding.review(girl, a, new Map<String, Object>{ 'copy' => dog.get('copy'), 'decision' => 'On hold' }, 'S'); System.assert(false); } catch (WCF_DogHealth.NoException n) { System.assertEquals('bad_request', n.code, 'they are told why'); }
        WCF_DogFeeding.review(girl, a, new Map<String, Object>{ 'copy' => dog.get('copy'), 'decision' => 'On hold', 'note' => 'ZZTEST call your vet' }, 'S');
        Map<String, Object> next = plan(a, girl, 0, 1450);
        next.put('copy', dog.get('copy'));
        dog = first(post('feeding/plan', next), 'dogs');
        review = (Map<String, Object>) dog.get('review');
        System.assertEquals('On hold', review.get('state'));
        System.assertEquals('ZZTEST call your vet', first(review, 'steps').get('note'));
        try { WCF_DogFeeding.review(girl, a, said, 'S'); System.assert(false); } catch (WCF_DogHealth.NoException n) { System.assertEquals('changed', n.code); }
    }

    @IsTest
    static void aFoodFromTheLibraryIsCopiedAsItWas() {
        Id a = person('Heat A'), girl = dogId('ZZTEST Girl');
        Map<String, Object> label = new Map<String, Object>{ 'product' => 'ZZTEST Food', 'brand' => 'ZZTEST Brand', 'sku' => null, 'kind' => 'Dry', 'claim' => 'Adult dogs', 'kcalKg' => 3500, 'pack' => 15, 'unit' => 'lb wt',
            'storage' => null, 'openDays' => 42, 'source' => 'The bag', 'checkedOn' => day(1) };
        Map<String, Object> b = new Map<String, Object>{ 'ref' => null, 'label' => label, 'status' => 'Not checked' };
        WCF_DogFoods.save(b, 'ZZTEST Staff');
        WCF_Dog_Food__c f = [SELECT Name, Version__c FROM WCF_Dog_Food__c];
        System.assertEquals(0, ((List<Object>) call('GET', 'feeding', a, null).get('foods')).size(), 'not before someone checked the label');
        Map<String, Object> p = plan(a, girl, 0, 1400);
        p.put('details', new Map<String, Object>{ 'weightLb' => 66, 'foodRef' => f.Name + '/1', 'foodKcalKg' => 3500 });
        System.assertEquals('food_changed', post('feeding/plan', p).get('error'));

        b.putAll(new Map<String, Object>{ 'ref' => f.Name, 'version' => 1, 'was' => 'Not checked', 'status' => 'Approved' });
        WCF_DogFoods.save(b, 'ZZTEST Staff');
        Map<String, Object> r = post('feeding/plan', p), food = first(r, 'foods');
        System.assertEquals(200, r.get('_status'), r);
        System.assertEquals(1, food.get('version'), 'approving it is not a new label');
        System.assert(!food.containsKey('steps') && !JSON.serialize(r).contains('ZZTEST Staff'), food);
        ((Map<String, Object>) p.get('details')).put('foodKcalKg', 3400);
        System.assertEquals('food_changed', post('feeding/plan', p).get('error'), 'not with other calories');

        Test.startTest();
        // Another label: the plan keeps what it copied, and a recall still reaches whoever feeds it.
        label.put('kcalKg', 3600);
        b.putAll(new Map<String, Object>{ 'was' => 'Approved', 'status' => 'Recalled' });
        WCF_DogFoods.save(b, 'ZZTEST Staff');
        food = first(call('GET', 'feeding', a, null), 'foods');
        System.assertEquals('Recalled', food.get('status'));
        System.assertEquals(2, food.get('version'));
        ((Map<String, Object>) p.get('details')).put('foodKcalKg', 3500);
        p.put('kcal', 1410);
        r = post('feeding/plan', p);
        System.assertEquals(200, r.get('_status'), 'the plan already had it: ' + r);
        Map<String, Object> said = new Map<String, Object>{ 'copy' => first(r, 'dogs').get('copy'), 'decision' => 'Reviewed', 'vet' => 'V', 'vetOn' => day(0), 'label' => true };
        try { WCF_DogFeeding.review(girl, a, said, 'S'); System.assert(false); } catch (WCF_DogHealth.NoException n) { System.assertEquals('no_amount', n.code, 'nothing to feed from a recalled food'); }
        System.assertEquals(0, ((List<Object>) call('GET', 'feeding', person('Heat B'), null).get('foods')).size(), 'only whoever uses it');
    }
}
