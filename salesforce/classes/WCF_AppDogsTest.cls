@IsTest
private class WCF_AppDogsTest {
    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'ZZTEST', LastName = 'Dog Handler');
        insert a;
        Dog__c gran = new Dog__c(Name = 'ZZTEST Gran', Sex__c = 'Female'), sire = new Dog__c(Name = 'ZZTEST Sire', Sex__c = 'Male'), dam = new Dog__c(Name = 'ZZTEST Dam', Sex__c = 'Female'),
            dam2 = new Dog__c(Name = 'ZZTEST Dam Two', Sex__c = 'Female');
        insert new List<Dog__c>{ gran, sire, dam, dam2 };
        Litter__c one = new Litter__c(Name = 'ZZTEST One', Sire__c = sire.Id, Dam__c = dam.Id), two = new Litter__c(Name = 'ZZTEST Two', Sire__c = sire.Id, Dam__c = dam2.Id),
            old = new Litter__c(Name = 'ZZTEST Old', Dam__c = gran.Id);
        insert new List<Litter__c>{ one, two, old };
        update new Dog__c(Id = dam.Id, Litter__c = old.Id);
        Dog__c girl = new Dog__c(Name = 'ZZTEST Girl', Sex__c = 'Female', Litter__c = one.Id), brother = new Dog__c(Name = 'ZZTEST Brother', Sex__c = 'Male', Litter__c = one.Id),
            half = new Dog__c(Name = 'ZZTEST Half', Sex__c = 'Male', Litter__c = two.Id), loner = new Dog__c(Name = 'ZZTEST Loner', Sex__c = 'Female');
        insert new List<Dog__c>{ girl, brother, half, loner };
        insert new Placement__c(Recipient__c = a.Id, Dog__c = girl.Id, Placement_Status__c = 'Active');
        insert new WCF_Dog_Heat__c(Dog__c = girl.Id, Handler__c = a.Id, First_Signs_On__c = Date.today().addDays(-2), Signs__c = 'Bleeding', Note__c = 'Restless');
        WCF_Handler_Upload__c lab = new WCF_Handler_Upload__c(Handler__c = a.Id, Dog__c = girl.Id, Kind__c = 'Dog document', Category__c = 'Lab result', Taken_On__c = Date.today(),
            Stored_In__c = 'Salesforce Files', File_Type__c = 'application/pdf', File_Name__c = 'lab.pdf');
        insert lab;
        insert new WCF_Dog_Test__c(Upload__c = lab.Id, Tested_For__c = 'Heartworm', Result__c = '2.5', Unit__c = 'g/dL', Low__c = 1, High__c = 3.25, Line__c = 1);
    }
    static User staff() { return WCF_AppTestRoles.staff('dogs', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Handler_Uploads' }); }
    static Id dogId(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name].Id; }

    static Map<String, Object> call(String method, String route, String id, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappdogs/v1/' + route;
        req.httpMethod = method;
        if (id != null) req.params.put('id', id);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppDogs.doGet(); else WCF_AppDogs.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, String> kinds(Object rows) {
        Map<String, String> out = new Map<String, String>();
        for (Object o : (List<Object>) rows) out.put((String) ((Map<String, Object>) o).get('name'), (String) ((Map<String, Object>) o).get('kin'));
        return out;
    }

    @IsTest
    static void theListAndOneDog() {
        Id girl = dogId('ZZTEST Girl');
        update new Dog__c(Id = girl, Earlier_Names__c = '2026-01-02 ZZTEST Before');
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'dogs', null, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(true, r.get('mayChange'));
            Map<String, Object> row;
            for (Object o : (List<Object>) r.get('dogs')) if (((Map<String, Object>) o).get('id') == girl) row = (Map<String, Object>) o;
            System.assertEquals('ZZTEST Dog Handler', row.get('handlerName'));
            System.assertEquals('ZZTEST One', row.get('litter'));
            System.assertNotEquals(null, row.get('litterId'));
            System.assertEquals(dogId('ZZTEST Sire'), row.get('sireId'));
            System.assertEquals(dogId('ZZTEST Dam'), row.get('damId'));
            System.assertEquals(1, ((List<Object>) row.get('heats')).size());

            r = call('GET', 'dog', girl, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals('2026-01-02 ZZTEST Before', r.get('earlierNames'));
            Map<String, Object> heat = (Map<String, Object>) ((List<Object>) r.get('heats'))[0];
            System.assertEquals('Restless', heat.get('note'));
            System.assertEquals('ZZTEST Dog Handler', heat.get('byHandler'));
            Map<String, Object> paper = (Map<String, Object>) ((List<Object>) r.get('papers'))[0];
            System.assertEquals('Heartworm', ((Map<String, Object>) ((List<Object>) paper.get('tests'))[0]).get('test'));
            Map<String, Object> family = (Map<String, Object>) r.get('family');
            Map<String, Object> dam = (Map<String, Object>) family.get('dam');
            System.assertEquals('ZZTEST Dam', dam.get('name'));
            System.assertEquals('ZZTEST Gran', ((Map<String, Object>) dam.get('dam')).get('name'));
            System.assertEquals(new Map<String, String>{ 'ZZTEST Brother' => 'littermate', 'ZZTEST Half' => 'half' }, kinds(family.get('siblings')));

            family = (Map<String, Object>) call('GET', 'dog', dogId('ZZTEST Sire'), null).get('family');
            System.assertEquals(3, ((List<Object>) family.get('puppies')).size());
            family = (Map<String, Object>) call('GET', 'dog', dogId('ZZTEST Gran'), null).get('family');
            System.assertEquals(2, ((List<Object>) family.get('grandpuppies')).size());
            System.assertEquals(400, call('GET', 'dog', 'nope', null).get('_status'));
            System.assertEquals(404, call('GET', 'other', null, null).get('_status'));
        }
    }

    @IsTest
    static void heatsAreSeenAddedAndTakenBack() {
        Id girl = dogId('ZZTEST Girl'), loner = dogId('ZZTEST Loner');
        Id theirs = [SELECT Id FROM WCF_Dog_Heat__c LIMIT 1].Id;
        User u = staff();
        System.runAs(u) {
            Map<String, Object> r = call('POST', 'heat/seen', null, new Map<String, Object>{ 'heat' => theirs });
            System.assertEquals(true, ((Map<String, Object>) ((List<Object>) r.get('heats'))[0]).get('seen'), r);
            r = call('POST', 'heat', null, new Map<String, Object>{ 'dog' => loner, 'on' => String.valueOf(WCF_DogHealth.todayEt()), 'signs' => new List<String>{ 'Swelling' } });
            Map<String, Object> mine = (Map<String, Object>) ((List<Object>) r.get('heats'))[0];
            System.assertEquals(true, mine.get('byStaff'));
            System.assertEquals(true, mine.get('seen'));
            System.assertEquals(0, ((List<Object>) call('POST', 'heat/remove', null, new Map<String, Object>{ 'heat' => mine.get('id') }).get('heats')).size());
            System.assertEquals('male_dog', call('POST', 'heat', null, new Map<String, Object>{ 'dog' => dogId('ZZTEST Sire'), 'on' => String.valueOf(WCF_DogHealth.todayEt()) }).get('error'));
            System.assertEquals(404, call('POST', 'heat/seen', null, new Map<String, Object>{ 'heat' => mine.get('id') }).get('_status'));
        }
        System.assertEquals(u.Id, [SELECT Seen_By__c FROM WCF_Dog_Heat__c WHERE Id = :theirs].Seen_By__c);
        System.runAs(u) {
            Map<String, Object> r = call('POST', 'heat/remove', null, new Map<String, Object>{ 'heat' => theirs });
            System.assertEquals(200, r.get('_status'), 'staff take off one a handler marked by mistake, seen or not');
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Dog_Heat__c WHERE Id = :theirs]);
    }

    @IsTest
    static void parentsAreForTheWholeLitterAndNeverALoop() {
        Id girl = dogId('ZZTEST Girl'), sire = dogId('ZZTEST Sire'), dam = dogId('ZZTEST Dam'), loner = dogId('ZZTEST Loner');
        System.runAs(staff()) {
            Map<String, Object> r = call('POST', 'parents', null, new Map<String, Object>{ 'dog' => loner, 'sire' => sire, 'dam' => dam });
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(new Map<String, String>{ 'ZZTEST Girl' => 'full', 'ZZTEST Brother' => 'full', 'ZZTEST Half' => 'half' }, kinds(((Map<String, Object>) r.get('family')).get('siblings')));
            r = call('POST', 'parents', null, new Map<String, Object>{ 'dog' => girl, 'sire' => sire, 'dam' => null });
            System.assertEquals(null, ((Map<String, Object>) r.get('family')).get('dam'));
            System.assertEquals('own_family', call('POST', 'parents', null, new Map<String, Object>{ 'dog' => girl, 'dam' => girl }).get('error'));
            System.assertEquals('own_family', call('POST', 'parents', null, new Map<String, Object>{ 'dog' => sire, 'dam' => girl }).get('error'), 'a daughter');
            System.assertEquals('wrong_sex', call('POST', 'parents', null, new Map<String, Object>{ 'dog' => girl, 'sire' => dam }).get('error'));
            System.assertEquals('same_dog', call('POST', 'parents', null, new Map<String, Object>{ 'dog' => girl, 'sire' => sire, 'dam' => sire }).get('error'));
            System.assertEquals(400, call('POST', 'parents', null, 'not json').get('_status'));
            System.assertEquals(404, call('POST', 'other', null, new Map<String, Object>()).get('_status'));
        }
        System.assertEquals(null, [SELECT Litter__r.Dam__c FROM Dog__c WHERE Name = 'ZZTEST Brother'].Litter__r.Dam__c, 'the whole litter');
    }

    @IsTest
    static void labPapersAndDnaOnTheTree() {
        Id girl = dogId('ZZTEST Girl'), sire = dogId('ZZTEST Sire'), brother = dogId('ZZTEST Brother');
        Map<String, Object> b = new Map<String, Object>{ 'dog' => sire, 'testedOn' => '2026-01-05', 'lab' => 'ZZ Lab', 'reportNumber' => 'ZZ-1', 'inbreeding' => 4.25, 'father' => 'Not tested', 'mother' => 'Not tested',
            'breeds' => new List<Object>{ new Map<String, Object>{ 'name' => 'ZZ breed', 'percent' => 99.5 } }, 'markers' => new List<Object>{ new Map<String, Object>{ 'name' => 'ZZ marker', 'result' => 'Carrier' } } };
        System.runAs(staff()) {
            Map<String, Object> row;
            for (Object o : (List<Object>) call('GET', 'labs', null, null).get('rows')) if (((Map<String, Object>) o).get('dogId') == girl) row = (Map<String, Object>) o;
            Map<String, Object> line = (Map<String, Object>) ((List<Object>) row.get('tests'))[0];
            System.assertEquals('g/dL', line.get('unit'));
            System.assertEquals(3.25, (Decimal) line.get('high'));

            Map<String, Object> r = call('POST', 'dna', null, b);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals('ZZ-1', ((Map<String, Object>) r.get('dna')).get('reportNumber'));
            b.put('dog', brother);
            System.assertEquals(200, call('POST', 'dna', null, b).get('_status'));
            b.put('father', 'Confirmed');
            System.assertEquals('Confirmed', ((Map<String, Object>) call('POST', 'dna', null, b).get('dna')).get('father'), 'one for each dog, replaced');
            r = call('GET', 'dog', girl, null);
            System.assertEquals(null, r.get('dna'));
            Map<String, Object> kin = (Map<String, Object>) r.get('familyDna');
            System.assertEquals('Carrier', ((Map<String, Object>) ((List<Object>) kin.get('sire'))[0]).get('result'));
            System.assertEquals(null, kin.get('dam'));
            System.assertEquals(2, ((List<Object>) kin.get('onFile')).size());
            for (String k : new List<String>{ 'father', 'markers', 'breeds', 'testedOn', 'inbreeding', 'lab' }) {
                Map<String, Object> bad = b.clone();
                bad.put(k, k == 'inbreeding' ? (Object) 101 : k == 'lab' ? (Object) 5 : (Object) 'maybe');
                System.assertEquals('bad_request', call('POST', 'dna', null, bad).get('error'), k);
            }
            b.put('markers', new List<Object>{ new Map<String, Object>{ 'name' => 'a | b', 'result' => 'Clear' } });
            System.assertEquals('bad_request', call('POST', 'dna', null, b).get('error'), 'a bar would split the name');
            System.assertEquals(null, call('POST', 'dna/remove', null, new Map<String, Object>{ 'dog' => brother }).get('dna'));
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Dog_DNA__c]);
    }

    static Map<String, Object> first(Object rows) { return (Map<String, Object>) ((List<Object>) rows)[0]; }

    @IsTest
    static void theTrainingRecordOfOneDog() {
        Id girl = dogId('ZZTEST Girl'), loner = dogId('ZZTEST Loner'), a = [SELECT Id FROM Contact WHERE LastName = 'Dog Handler' LIMIT 1].Id;
        String skill = WCF_Practice_Session__c.Skills__c.getDescribe().getPicklistValues()[0].getValue();
        insert new List<Evaluation__c>{
            new Evaluation__c(Dog__c = girl, Evaluation_Type__c = 'Public Access Test', Result__c = 'Conditional Pass', Restrictions_Conditions__c = 'Again in a store', Evaluation_Date__c = Date.today(),
                Score__c = '51', Summary_Notes__c = 'SECRET NOTE'),
            new Evaluation__c(Dog__c = girl, Evaluation_Type__c = 'Temperament', Result__c = 'Fail', Evaluation_Date__c = Date.today().addDays(-200)),
            new Evaluation__c(Dog__c = loner, Evaluation_Type__c = 'Other', Result__c = 'Pass')
        };
        insert new Training_Record__c(Dog__c = girl, Training_Type__c = 'Task Training', Hours__c = 12.5, Notes__c = 'SECRET NOTE');
        insert new List<WCF_Practice_Session__c>{
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = girl, Practice_Date__c = Date.today(), Minutes__c = 20, Skills__c = skill, Handler_Note__c = 'Calm'),
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = girl, Practice_Date__c = Date.today().addDays(-300), Minutes__c = 30, Skills__c = skill)
        };
        insert new List<WCF_Command_Level__c>{
            new WCF_Command_Level__c(Handler__c = a, Dog__c = girl, Skill__c = skill, Percent__c = 40, Set_On__c = System.now().addDays(-9)),
            new WCF_Command_Level__c(Handler__c = a, Dog__c = girl, Skill__c = skill, Percent__c = 70, Set_On__c = System.now())
        };
        WCF_Training_Module__c m = new WCF_Training_Module__c(Number__c = 19, Title__c = 'ZZTEST module', Active__c = true, Course__c = WCF_Training.COURSE, Pass_Mark__c = 80);
        insert m;
        insert new WCF_Quiz_Attempt__c(Contact__c = a, Module__c = m.Id, Status__c = 'Passed', Submitted_At__c = System.now());
        WCF_AppDogs.SESSIONS_MAX = 1;

        // A trainer on the least profile: the two roles alone open every part.
        User trainer = WCF_AppTestRoles.account('dogstr', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Track_K9', 'WCF_Handler_Uploads', 'WCF_Training_Staff' });
        System.runAs(trainer) {
            Map<String, Object> r = call('GET', 'training', girl, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(girl, r.get('dogId'));
            System.assertEquals(2, ((List<Object>) r.get('evaluations')).size(), 'every result, and only this dog');
            System.assertEquals('Again in a store', first(r.get('evaluations')).get('conditions'));
            System.assertEquals(12.5, (Decimal) first(r.get('courses')).get('hours'));
            System.assertEquals(1, ((List<Object>) r.get('levels')).size(), 'the newest answer only');
            System.assertEquals(70, (Decimal) first(r.get('levels')).get('percent'));
            System.assertEquals(1, ((List<Object>) r.get('sessions')).size());
            System.assertEquals('Calm', first(r.get('sessions')).get('note'));
            Map<String, Object> logged = (Map<String, Object>) r.get('logged');
            System.assertEquals(2, (Decimal) logged.get('sessions'), 'the totals count every session');
            System.assertEquals(50, (Decimal) logged.get('minutes'));
            System.assertEquals('ZZTEST module', first(first(r.get('handlers')).get('modules')).get('title'));
            System.assert(!JSON.serialize(r).contains('SECRET'), 'staff notes stay in Salesforce');

            r = call('GET', 'training', loner, null);
            System.assertEquals(0, (Decimal) ((Map<String, Object>) r.get('logged')).get('sessions'));
            System.assertEquals(null, ((Map<String, Object>) r.get('logged')).get('last'));
            System.assertEquals(400, call('GET', 'training', 'nope', null).get('_status'));
        }
        User uploadsOnly = WCF_AppTestRoles.account('dogsup', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Track_K9', 'WCF_Handler_Uploads' });
        System.runAs(uploadsOnly) {
            Map<String, Object> r = call('GET', 'training', girl, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(null, r.get('handlers'), 'modules are for the Handler training role');
        }
    }

    static Integer handbookFile(String f) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappdogs/v1/handbook/file';
        req.httpMethod = 'GET';
        req.params.put('file', f);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppDogs.doGet();
        return RestContext.response.statusCode;
    }

    @IsTest
    static void theHandbookIsForWhoeverSeesTheDogs() {
        WCF_DogHandbook.testFiles = new Map<String, Blob>{ 'WCF_DogHandbook' => Blob.valueOf('{"v":1,"steps":[]}'), 'WCF_DogFeedingWorkbook' => Blob.valueOf('PK') };
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'handbook', null, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals('{"v":1,"steps":[]}', r.get('handbook'));
            System.assertEquals(new List<Object>{ 'xlsx' }, (List<Object>) r.get('files'));
            System.assertEquals(200, handbookFile('xlsx'));
            System.assertEquals(404, handbookFile('pdf'));
        }
    }

    @IsTest
    static void withoutTheRoleNothing() {
        User u = WCF_AppTestRoles.account('dogsno', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP });
        Id girl = dogId('ZZTEST Girl');
        System.runAs(u) {
            System.assertEquals(403, call('GET', 'dogs', null, null).get('_status'));
            System.assertEquals(403, call('GET', 'dog', girl, null).get('_status'));
            System.assertEquals(403, call('GET', 'labs', null, null).get('_status'));
            System.assertEquals(403, call('GET', 'handbook', null, null).get('_status'));
            System.assertEquals(403, handbookFile('pdf'));
            System.assertEquals(403, call('GET', 'training', girl, null).get('_status'));
            System.assertEquals(403, call('GET', 'feeding', girl, null).get('_status'));
            System.assertEquals(403, call('GET', 'feedings', null, null).get('_status'));
            System.assertEquals(403, call('GET', 'foods', null, null).get('_status'));
            System.assertEquals(403, call('POST', 'foods', null, new Map<String, Object>()).get('_status'));
            System.assertEquals(403, call('POST', 'feeding/review', null, new Map<String, Object>{ 'dog' => girl }).get('_status'));
            System.assertEquals(403, call('POST', 'feeding/plan', null, new Map<String, Object>{ 'dog' => girl }).get('_status'));
            System.assertEquals(403, call('POST', 'dna', null, new Map<String, Object>{ 'dog' => girl }).get('_status'));
            System.assertEquals(403, call('POST', 'heat', null, new Map<String, Object>{ 'dog' => girl }).get('_status'));
        }
    }

    @IsTest
    static void aFeedingTrackerIsWcfsOwnOrAHandlersToRead() {
        Id girl = dogId('ZZTEST Girl'), a = [SELECT Id FROM Contact WHERE LastName = 'Dog Handler'].Id;
        String today = String.valueOf(WCF_DogHealth.todayEt());
        Map<String, Object> plan = new Map<String, Object>{ 'dog' => girl, 'startsOn' => today, 'details' => new Map<String, Object>{ 'weightLb' => 60 }, 'kcal' => 1300, 'mainG' => 800, 'foodKcalKg' => 1600 };
        WCF_DogFeeding.savePlan(girl, a, plan);
        WCF_DogFeeding.saveSupplies(girl, a, new Map<String, Object>{ 'supplies' => new Map<String, Object>{ 'dogs' => 1 } });
        WCF_DogFeeding.saveDay(girl, a, new Map<String, Object>{ 'day' => today, 'mainG' => 790, 'stool' => 2 });
        System.runAs(staff()) {
            Map<String, Object> r = call('GET', 'feeding', girl, null), theirs = (Map<String, Object>) ((List<Object>) r.get('handlers'))[0];
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(girl, r.get('id'));
            System.assertEquals('ZZTEST Dog Handler', theirs.get('name'));
            System.assertEquals(true, theirs.get('now'));
            System.assertEquals(1, ((List<Object>) theirs.get('days')).size());
            System.assert(!theirs.containsKey('supplies'), 'what a handler pays is theirs');
            System.assertEquals(0, ((List<Object>) ((Map<String, Object>) r.get('wcf')).get('plans')).size());

            r = call('POST', 'feeding/plan', null, plan);
            System.assertEquals(200, r.get('_status'), r);
            r = call('POST', 'feeding/supplies', null, new Map<String, Object>{ 'dog' => girl, 'supplies' => new Map<String, Object>{ 'dogs' => 4 } });
            r = call('POST', 'feeding/day', null, new Map<String, Object>{ 'dog' => girl, 'day' => today, 'water' => false });
            Map<String, Object> ours = (Map<String, Object>) r.get('wcf');
            System.assertEquals(1, ((List<Object>) ours.get('days')).size());
            System.assertEquals(1300, ((Map<String, Object>) ((List<Object>) ours.get('days'))[0]).get('targetKcal'));
            System.assertEquals(4, ((Map<String, Object>) ours.get('supplies')).get('dogs'));
            r = call('POST', 'feeding/day/remove', null, new Map<String, Object>{ 'dog' => girl, 'day' => today });
            System.assertEquals(0, ((List<Object>) ((Map<String, Object>) r.get('wcf')).get('days')).size());
            System.assertEquals(1, ((List<Object>) ((Map<String, Object>) ((List<Object>) r.get('handlers'))[0]).get('days')).size(), 'a handler\'s day is never touched');
            System.assertEquals(404, call('POST', 'feeding/other', null, plan).get('_status'));
        }
    }

    static Map<String, Object> byDog(Object rows, Id dog) {
        for (Object o : (List<Object>) rows) if (((Map<String, Object>) o).get('dogId') == dog) return (Map<String, Object>) o;
        return null;
    }

    @IsTest
    static void whereEachPlanStandsAndWhatStaffSay() {
        Id girl = dogId('ZZTEST Girl'), loner = dogId('ZZTEST Loner'), a = [SELECT Id FROM Contact WHERE LastName = 'Dog Handler'].Id;
        String today = String.valueOf(WCF_DogHealth.todayEt());
        System.runAs(staff()) {
            Map<String, Object> row = byDog(call('GET', 'feedings', null, null).get('rows'), girl);
            System.assertEquals('ZZTEST Dog Handler', row.get('handler'));
            System.assertEquals(null, row.get('startsOn'), 'no plan yet');
        }
        Map<String, Object> plan = new Map<String, Object>{ 'dog' => girl, 'copy' => null, 'startsOn' => today, 'details' => new Map<String, Object>{ 'weightLb' => 60 }, 'kcal' => 1300, 'mainG' => 800, 'foodKcalKg' => 1600 };
        WCF_DogFeeding.savePlan(girl, a, plan);
        WCF_DogFeeding.saveDay(girl, a, new Map<String, Object>{ 'day' => today, 'weightLb' => 60 });
        WCF_DogFeeding.ask(girl, a, new Map<String, Object>{ 'copy' => today + '/1' });
        System.runAs(staff()) {
            plan.put('dog', loner);
            System.assertEquals(200, call('POST', 'feeding/plan', null, plan).get('_status'));
            Map<String, Object> r = call('GET', 'feedings', null, null), row = byDog(r.get('rows'), girl);
            System.assertEquals(true, row.get('amount'), r);
            System.assertNotEquals(null, row.get('askedOn'));
            System.assertEquals(today, row.get('loggedOn'));
            System.assertEquals(today, row.get('weighedOn'));
            System.assertEquals(null, byDog(r.get('rows'), loner).get('handler'), 'WCF\'s own plan, for a dog nobody has');

            Map<String, Object> said = new Map<String, Object>{ 'dog' => girl, 'handler' => a, 'copy' => today + '/1', 'decision' => 'Changes needed', 'note' => 'ZZTEST weigh her again' };
            r = call('POST', 'feeding/review', null, said);
            System.assertEquals(200, r.get('_status'), r);
            Map<String, Object> review = (Map<String, Object>) first(r.get('handlers')).get('review'), step = first(review.get('steps'));
            System.assertEquals('Changes needed', review.get('state'));
            System.assertEquals(UserInfo.getName(), step.get('by'), 'staff see who');
            said.put('copy', today + '/9');
            System.assertEquals('changed', call('POST', 'feeding/review', null, said).get('error'));
            said.put('handler', 'x');
            System.assertEquals('bad_request', call('POST', 'feeding/review', null, said).get('error'));

            Test.startTest();
            // WCF's own, one feeding at a time.
            Map<String, Object> e = new Map<String, Object>{ 'dog' => loner, 'day' => today, 'entry' => new Map<String, Object>{ 'key' => 'zztest-1', 'at' => '07:00', 'kind' => 'main', 'grams' => 400 } };
            r = call('POST', 'feeding/entry', null, e);
            System.assertEquals(400, first(((Map<String, Object>) r.get('wcf')).get('days')).get('mainG'), r);
            System.assertEquals(200, call('POST', 'feeding/done', null, new Map<String, Object>{ 'dog' => loner, 'day' => today, 'done' => true }).get('_status'));
            System.assertEquals(200, call('POST', 'feeding/entry/remove', null, new Map<String, Object>{ 'dog' => loner, 'day' => today, 'key' => 'zztest-1' }).get('_status'));
        }
    }

    @IsTest
    static void theLibraryOfFoods() {
        String today = String.valueOf(WCF_DogHealth.todayEt());
        Map<String, Object> label = new Map<String, Object>{ 'product' => 'ZZTEST Food', 'brand' => 'ZZTEST', 'kind' => 'Raw', 'claim' => 'Adult dogs', 'kcalKg' => 1500.5, 'source' => 'The bag', 'checkedOn' => today };
        Map<String, Object> b = new Map<String, Object>{ 'ref' => null, 'label' => label, 'status' => 'Approved' };
        System.runAs(staff()) {
            System.assertEquals('food_not_ready', call('POST', 'foods', null, b).get('error'), 'never raw food');
            label.put('kind', 'Dry');
            label.put('source', null);
            System.assertEquals('food_not_ready', call('POST', 'foods', null, b).get('error'));
            label.put('source', 'The bag');
            Map<String, Object> r = call('POST', 'foods', null, b);
            System.assertEquals(200, r.get('_status'), r);
            Map<String, Object> f = first(r.get('foods'));
            System.assertEquals(true, r.get('mayChange'));
            System.assertEquals(1, f.get('version'));
            System.assertEquals('food_twice', call('POST', 'foods', null, b).get('error'));
            label.put('kind', 'Something');
            System.assertEquals('bad_request', call('POST', 'foods', null, b).get('error'));
            label.put('kind', 'Dry');

            b.putAll(new Map<String, Object>{ 'ref' => f.get('ref'), 'version' => 1, 'was' => 'Approved' });
            System.assertEquals(1, ((List<Object>) first(call('POST', 'foods', null, b).get('foods')).get('steps')).size(), 'nothing changed');
            label.put('kcalKg', 1600);
            r = call('POST', 'foods', null, b);
            System.assertEquals(2, first(r.get('foods')).get('version'), r);
            System.assertEquals('food_edited', call('POST', 'foods', null, b).get('error'), 'that page showed version 1');
            b.putAll(new Map<String, Object>{ 'version' => 2, 'status' => 'On hold' });
            f = first(call('POST', 'foods', null, b).get('foods'));
            System.assertEquals('On hold', f.get('status'));
            System.assertEquals(3, ((List<Object>) f.get('steps')).size());
            System.assertEquals(UserInfo.getName(), first(f.get('steps')).get('by'));

            // A plan that uses it says so on the list.
            WCF_DogFeeding.savePlan(dogId('ZZTEST Girl'), null, new Map<String, Object>{ 'startsOn' => today, 'details' => new Map<String, Object>{ 'weightLb' => 60 } });
        }
        Id girl = dogId('ZZTEST Girl'), a = [SELECT Id FROM Contact WHERE LastName = 'Dog Handler'].Id;
        insert new WCF_Feeding_Plan__c(Dog__c = girl, Handler__c = a, Starts_On__c = Date.today(), Details__c = '{"foodRef":"' + [SELECT Name FROM WCF_Dog_Food__c].Name + '/2"}');
        System.runAs(staff()) { System.assertEquals('On hold', byDog(call('GET', 'feedings', null, null).get('rows'), girl).get('food')); }
    }
}
