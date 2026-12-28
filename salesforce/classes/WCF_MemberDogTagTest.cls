@IsTest
private class WCF_MemberDogTagTest {
    static final String TERMS = '2026-12-25', OLD_TERMS = '2026-12-24';

    @TestSetup
    static void data() {
        Contact a = new Contact(FirstName = 'Alex', LastName = 'ZZTEST Tag A'), b = new Contact(FirstName = 'Blake', LastName = 'ZZTEST Tag B');
        insert new List<Contact>{ a, b };
        Dog__c da = new Dog__c(Name = 'ZZTEST Ranger', Sex__c = 'Male', Date_of_Birth__c = Datetime.newInstanceGmt(2024, 3, 9, 17, 0, 0)), db = new Dog__c(Name = 'ZZTEST Scout');
        insert new List<Dog__c>{ da, db };
        insert new List<Placement__c>{
            new Placement__c(Recipient__c = a.Id, Dog__c = da.Id, Placement_Status__c = 'Active', Placement_Date__c = Date.today().addDays(-90)),
            new Placement__c(Recipient__c = b.Id, Dog__c = db.Id, Placement_Status__c = 'Pending')
        };
    }
    static Contact person(String last) { return [SELECT Id FROM Contact WHERE LastName = :last]; }
    static Id dog(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name].Id; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Map<String, Object> b) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberdogtag/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (b != null) req.requestBody = Blob.valueOf(JSON.serialize(b));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberDogTag.doGet(); else WCF_MemberDogTag.doPost();
        Map<String, Object> m = new Map<String, Object>{ '_status' => RestContext.response.statusCode };
        if (RestContext.response.headers.get('Content-Type') == 'application/json')
            m.putAll((Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString()));
        return m;
    }
    static Map<String, Object> post(String route, Map<String, Object> b) { return call('POST', route, null, b); }
    static Map<String, Object> mine(Id cid, Id dogId) { return new Map<String, Object>{ 'contact' => cid, 'dog' => dogId }; }
    static Map<String, Object> page(Id cid, Id dogId, List<String> shows) {
        Map<String, Object> b = mine(cid, dogId);
        b.putAll(new Map<String, Object>{ 'shows' => shows, 'care' => 'Keep the leash on. Ranger is friendly.', 'health' => 'Allergic to chicken',
            'kinName' => 'Sam Example', 'kinRelation' => 'Brother', 'kinPhone' => '(555) 010-0101', 'vetName' => 'Sample Vet', 'vetPhone' => '555-010-0102',
            'own' => new Map<String, Object>{ 'born' => '1986', 'blood' => 'O positive', 'seizureHelp' => 'Stay with me', 'doctorPhone' => '555-010-0104', 'more' => ' ' } });
        return b;
    }
    static Map<String, Object> first(Map<String, Object> r) { return (Map<String, Object>) ((List<Object>) r.get('pages'))[0]; }
    static String putUp(Id cid, Id dogId, List<String> shows) {
        System.assertEquals(200, post('save', page(cid, dogId, shows)).get('_status'));
        Map<String, Object> b = mine(cid, dogId);
        b.put('terms', TERMS);
        Map<String, Object> r = post('start', b);
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        return (String) first(r).get('code');
    }
    static Map<String, Object> scan(String code) { return post('open', new Map<String, Object>{ 'code' => code }); }

    @IsTest
    static void aStrangerSeesOnlyWhatIsTicked() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        String code = putUp(a, d, new List<String>{ 'care', 'kin' });
        System.assert(Pattern.matches('[2-9a-hj-km-z]{16}', code), code);
        Map<String, Object> r = scan(code);
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('Keep the leash on. Ranger is friendly.', r.get('care'));
        System.assertEquals('(555) 010-0101', r.get('kinPhone'));
        for (String no : new List<String>{ 'dogName', 'health', 'vetName', 'vetPhone', 'person' }) System.assertEquals(null, r.get(no), no);
        System.assertEquals(false, r.get('photo'));
        System.assertEquals(new Set<String>{ '_status', 'code', 'dogName', 'photo', 'care', 'health', 'kinName', 'kinRelation', 'kinPhone', 'vetName', 'vetPhone', 'person', 'own' }, r.keySet());
        System.assertEquals(new Map<String, Object>(), r.get('own'));
        System.assertEquals(404, post('photo', new Map<String, Object>{ 'code' => code }).get('_status'));
        WCF_Dog_Emergency__c x = [SELECT Times_Opened__c, Last_Opened__c FROM WCF_Dog_Emergency__c];
        System.assertEquals(1, x.Times_Opened__c);
        System.assertNotEquals(null, x.Last_Opened__c);

        System.assertEquals(200, post('save', page(a, d, new List<String>{ 'name', 'photo', 'care', 'health', 'kin', 'vet', 'person', 'blood', 'seizure' })).get('_status'));
        r = scan(code);
        System.assertEquals('ZZTEST Ranger', r.get('dogName'));
        System.assertEquals('Alex ZZTEST Tag A', r.get('person'));
        System.assertEquals(new Map<String, Object>{ 'blood' => 'O positive', 'seizureHelp' => 'Stay with me' }, r.get('own'), 'nothing from a part that is not ticked');
        System.assert(!JSON.serialize(r).contains(a) && !JSON.serialize(r).contains(d));
        WCF_DogPhoto.save(d, WCF_MemberDogTagTest.jpeg());
        System.assertEquals(true, scan(code).get('photo'));
        System.assertEquals(200, post('photo', new Map<String, Object>{ 'code' => code }).get('_status'));
        System.assertEquals(code, RestContext.response.headers.get('X-WCF-Contact'), 'the code, never a record Id');
    }
    static Blob jpeg() { return EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='); }

    @IsTest
    static void downLostAndEndedAllReadTheSame() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        String code = putUp(a, d, new List<String>{ 'kin' });
        System.assertEquals(false, first(post('stop', mine(a, d))).get('up'));
        System.assertEquals('not_found', scan(code).get('error'));
        Map<String, Object> again = mine(a, d);
        again.put('terms', TERMS);
        System.assertEquals(code, first(post('start', again)).get('code'), 'the same patch works again');
        System.assertEquals(200, scan(code).get('_status'));

        Map<String, Object> r = first(post('lost', mine(a, d)));
        System.assertEquals(false, r.get('up'));
        System.assertEquals(0, r.get('times'));
        System.assertNotEquals(code, r.get('code'));
        String fresh = (String) first(post('start', again)).get('code');
        System.assertEquals('not_found', scan(code).get('error'), 'a lost patch never works again');
        System.assertEquals(200, scan(fresh).get('_status'));

        update new Placement__c(Id = [SELECT Id FROM Placement__c WHERE Recipient__c = :a].Id, Placement_Status__c = 'Ended');
        System.assertEquals('not_found', scan(fresh).get('error'), 'the page ends with the placement');
        for (String bad : new List<String>{ null, '', 'abc', '2222222222222222', '%\' OR Id != null' }) System.assertEquals('not_found', scan(bad).get('error'));
    }

    @IsTest
    static void aPageHasToSaySomethingUseful() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        Map<String, Object> up = mine(a, d);
        up.put('terms', TERMS);
        System.assertEquals('nothing_shown', post('start', up).get('error'));
        post('save', page(a, d, new List<String>{ 'name', 'person', 'born' }));
        System.assertEquals('nothing_shown', post('start', up).get('error'));
        putUp(a, d, new List<String>{ 'care' });
        System.assertEquals('nothing_shown', post('save', page(a, d, new List<String>{ 'name' })).get('error'), 'not while the page is up');
        Map<String, Object> b = page(a, d, new List<String>{ 'care' });
        b.put('kinPhone', 'call me');
        System.assertEquals('bad_phone', post('save', b).get('error'));
        for (Object bad : new List<Object>{ 'care', new List<Object>{ 'insurance' }, new List<Object>{ 'care', 'care' } }) {
            b = page(a, d, new List<String>());
            b.put('shows', bad);
            System.assertEquals('bad_request', post('save', b).get('error'));
        }
    }

    @IsTest
    static void aNameAndHealthNeedTheNewWords() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        post('save', page(a, d, new List<String>{ 'care' }));
        Map<String, Object> b = mine(a, d);
        b.put('terms', OLD_TERMS);
        String code = (String) first(post('start', b)).get('code');
        System.assertEquals('agree_first', post('save', page(a, d, new List<String>{ 'care', 'blood' })).get('error'));
        System.assertEquals('agree_first', post('save', page(a, d, new List<String>{ 'care', 'person' })).get('error'));
        update new WCF_Dog_Emergency__c(Id = [SELECT Id FROM WCF_Dog_Emergency__c].Id, Shows__c = 'care,person,blood');
        System.assertEquals(null, scan(code).get('person'));
        System.assertEquals(new Map<String, Object>(), scan(code).get('own'));
        b.put('terms', TERMS);
        System.assertEquals('1986', ((Map<String, Object>) first(post('start', b)).get('own')).get('born'), 'theirs to see, ticked or not');
        System.assertEquals('Alex ZZTEST Tag A', scan(code).get('person'));
        System.assertEquals(new Map<String, Object>{ 'blood' => 'O positive' }, scan(code).get('own'));

        System.assertEquals(200, post('save', page(a, d, new List<String>{ 'seizure' })).get('_status'), 'health alone is a page');
        for (Object bad : new List<Object>{ 'x', new Map<String, Object>{ 'ssn' => '1' }, new Map<String, Object>{ 'blood' => 5 }, new Map<String, Object>{ 'born' => '19866' } }) {
            Map<String, Object> x = page(a, d, new List<String>{ 'care' });
            x.put('own', bad);
            System.assertEquals('bad_request', post('save', x).get('error'));
        }
        Map<String, Object> y = page(a, d, new List<String>{ 'care' });
        y.put('own', new Map<String, Object>{ 'doctorPhone' => 'ask' });
        System.assertEquals('bad_phone', post('save', y).get('error'));
    }

    @IsTest
    static void onlyTheirOwnDog() {
        Id a = person('ZZTEST Tag A').Id, b = person('ZZTEST Tag B').Id, d = dog('ZZTEST Ranger');
        putUp(a, d, new List<String>{ 'kin' });
        for (String route : new List<String>{ 'save', 'start', 'stop', 'lost', 'insurance' }) {
            Map<String, Object> x = page(b, d, new List<String>{ 'kin' });
            x.put('terms', TERMS);
            System.assertEquals('not_your_dog', post(route, x).get('error'), route);
        }
        System.assertEquals('not_your_dog', call('GET', 'record', new Map<String, String>{ 'contact' => b, 'dog' => d }, null).get('error'));
        Map<String, Object> r = call('GET', 'me', new Map<String, String>{ 'contact' => b }, null);
        System.assertEquals(0, ((List<Object>) r.get('pages')).size());
        System.assertEquals(true, [SELECT Page_On__c FROM WCF_Dog_Emergency__c].Page_On__c);
        System.assertEquals(404, call('GET', 'nope', new Map<String, String>{ 'contact' => a }, null).get('_status'));
        System.assertEquals(400, post('save', null).get('_status'));
    }

    @IsTest
    static void onlyOnePageIsUpAfterAMerge() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        insert new WCF_Dog_Emergency__c(Handler__c = a, Dog__c = d, Code__c = 'abcdefgh23456789', Page_On__c = true, Shows__c = 'kin', Kin_Phone__c = '555-010-0109');
        System.assertEquals(200, scan('abcdefgh23456789').get('_status'));
        insert new WCF_Dog_Emergency__c(Handler__c = a, Dog__c = d, Code__c = 'abcdefgh23456788', Page_On__c = true, Shows__c = 'kin', Kin_Phone__c = '555-010-0109');
        post('stop', mine(a, d));
        System.assertEquals('not_found', scan('abcdefgh23456789').get('error'));
        System.assertEquals('not_found', scan('abcdefgh23456788').get('error'));
    }

    @IsTest
    static void insuranceIsTheirsAndNeverOnThePage() {
        Id a = person('ZZTEST Tag A').Id, d = dog('ZZTEST Ranger');
        String code = putUp(a, d, new List<String>{ 'name', 'care', 'kin' });
        Map<String, Object> b = mine(a, d);
        b.putAll(new Map<String, Object>{ 'insurer' => 'Sample Mutual', 'policy' => 'UMB-0001', 'phone' => '555-010-0103', 'ends' => '2027-06-30' });
        Map<String, Object> r = first(post('insurance', b));
        System.assertEquals('UMB-0001', r.get('policy'));
        System.assertEquals('2027-06-30', r.get('policyEnds'));
        System.assert(!JSON.serialize(scan(code)).contains('UMB') && !JSON.serialize(scan(code)).contains('Mutual'));
        for (String bad : new List<String>{ '2027-02-30', 'soon', '1999-01-01' }) {
            b.put('ends', bad);
            System.assertEquals('bad_request', post('insurance', b).get('error'), bad);
        }
    }

    @IsTest
    static void theRecordHasWhatWasLoggedAndPassed() {
        Id a = person('ZZTEST Tag A').Id, b = person('ZZTEST Tag B').Id, d = dog('ZZTEST Ranger');
        String skill = WCF_MemberHandler.skillList()[0];
        insert new List<Evaluation__c>{
            new Evaluation__c(Dog__c = d, Evaluation_Type__c = 'Public Access Test', Result__c = 'Pass', Evaluation_Date__c = Date.today().addDays(-100), Summary_Notes__c = 'SECRET NOTE'),
            new Evaluation__c(Dog__c = d, Evaluation_Type__c = 'Temperament', Result__c = 'Conditional Pass', Evaluation_Date__c = Date.today().addDays(-200)),
            new Evaluation__c(Dog__c = d, Evaluation_Type__c = 'Temperament', Result__c = 'Fail', Evaluation_Date__c = Date.today().addDays(-210))
        };
        insert new Training_Record__c(Dog__c = d, Training_Type__c = 'Task Training', Hours__c = 12, Notes__c = 'SECRET NOTE');
        insert new Incident__c(Dog__c = d, Incident_Type__c = 'Other', Description__c = 'SECRET NOTE');
        insert new List<WCF_Practice_Session__c>{
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = d, Practice_Date__c = Date.today().addDays(-400), Minutes__c = 25, Skills__c = skill, Handler_Note__c = 'SECRET NOTE'),
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = d, Practice_Date__c = Date.today(), Minutes__c = 15, Skills__c = skill),
            new WCF_Practice_Session__c(Handler__c = b, Dog__c = d, Practice_Date__c = Date.today(), Minutes__c = 99, Skills__c = skill)
        };
        insert new WCF_Command_Level__c(Handler__c = a, Dog__c = d, Skill__c = skill, Percent__c = 90, Set_On__c = System.now());
        insert new List<WCF_Handler_Upload__c>{
            new WCF_Handler_Upload__c(Handler__c = a, Dog__c = d, Kind__c = 'Dog document', Category__c = 'Vaccination record', Taken_On__c = Date.today(), Due_For__c = 'Rabies'),
            new WCF_Handler_Upload__c(Handler__c = a, Dog__c = d, Kind__c = 'Dog document', Category__c = 'Vet visit', Taken_On__c = Date.today()),
            new WCF_Handler_Upload__c(Handler__c = a, Dog__c = d, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = Date.today(), Amount__c = 5)
        };
        WCF_Training_Module__c m = new WCF_Training_Module__c(Number__c = 19, Title__c = 'ZZTEST module', Active__c = true, Course__c = WCF_Training.COURSE, Pass_Mark__c = 80);
        insert m;
        insert new WCF_Quiz_Attempt__c(Contact__c = a, Module__c = m.Id, Status__c = 'Passed', Submitted_At__c = System.now());
        Map<String, Object> r = call('GET', 'record', new Map<String, String>{ 'contact' => a, 'dog' => d }, null);
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('2024-03-09', r.get('born'));
        System.assertEquals('Alex ZZTEST Tag A', r.get('handler'));
        System.assertEquals(1, ((List<Object>) r.get('passed')).size(), 'only a plain pass');
        System.assertEquals(1, ((List<Object>) r.get('training')).size());
        System.assertEquals(2, ((List<Object>) r.get('sessions')).size(), 'all of theirs, however old, and nobody else\'s');
        System.assertEquals(1, ((List<Object>) r.get('levels')).size());
        System.assertEquals(1, ((List<Object>) r.get('papers')).size(), 'no vet visits or receipts');
        System.assertEquals(1, ((List<Object>) r.get('modules')).size());
        System.assertEquals(false, r.get('more'));
        System.assert(!JSON.serialize(r).contains('SECRET'));
    }

    @IsTest
    static void theTrainingHistoryHasOnlyItsDays() {
        Id a = person('ZZTEST Tag A').Id, b = person('ZZTEST Tag B').Id, d = dog('ZZTEST Ranger');
        String skill = WCF_MemberHandler.skillList()[0], today = String.valueOf(Date.today());
        insert new List<WCF_Practice_Session__c>{
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = d, Practice_Date__c = Date.today().addDays(-40), Minutes__c = 25, Skills__c = skill),
            new WCF_Practice_Session__c(Handler__c = a, Dog__c = d, Practice_Date__c = Date.today(), Minutes__c = 15, Skills__c = skill, Handler_Note__c = 'My own note',
                Place__c = 'Near Sampletown, FL', Start_Time__c = '14:05', Weather_Station__c = 'Sample Airport', Weather_At__c = System.now(), Humidity__c = 64),
            new WCF_Practice_Session__c(Handler__c = b, Dog__c = d, Practice_Date__c = Date.today(), Minutes__c = 99, Skills__c = skill)
        };
        Map<String, String> q = new Map<String, String>{ 'contact' => a, 'dog' => d, 'from' => String.valueOf(Date.today().addDays(-30)), 'to' => today };
        Map<String, Object> r = call('GET', 'record', q, null);
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        List<Object> rows = (List<Object>) r.get('sessions');
        System.assertEquals(1, rows.size());
        Map<String, Object> one = (Map<String, Object>) rows[0];
        System.assertEquals('Near Sampletown, FL', ((Map<String, Object>) one.get('where')).get('place'));
        System.assertNotEquals(null, one.get('loggedAt'));
        System.assert(!JSON.serialize(r).contains('My own note'), 'only when they ask for their notes');
        q.put('notes', '1');
        System.assert(JSON.serialize(call('GET', 'record', q, null)).contains('My own note'));
        for (String k : new List<String>{ 'from', 'to' }) {
            Map<String, String> half = q.clone();
            half.remove(k);
            System.assertEquals(400, call('GET', 'record', half, null).get('_status'), k);
        }
        q.put('from', today);
        q.put('to', String.valueOf(Date.today().addDays(-1)));
        System.assertEquals(400, call('GET', 'record', q, null).get('_status'));
    }
}
