/** Workouts members build: each reaches only their own, and a copy goes only on the post or message they put it on. */
@IsTest
private class WCF_MemberWorkoutsTest {
    static final String PLAN = 'Goblet squat | 3 | 10 | 1 min | Slow down\nPlank | 3 | 30 sec |  |';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'BuildOne'), new Contact(FirstName = 'Bo', LastName = 'BuildTwo') };
        insert cs;
        Cohort__c old = new Cohort__c(Name = 'Build Class Old', Status__c = 'Active', Start_Date__c = Date.today().addDays(-200), Capacity__c = 12);
        insert old;
        List<Program_Enrollment__c> es = new List<Program_Enrollment__c>();
        for (Contact c : cs) es.add(new Program_Enrollment__c(Contact__c = c.Id, Cohort__c = old.Id, Status__c = 'Completed'));
        insert es;
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('Build' + last)].Id; }
    static String day(Integer back) { return String.valueOf(WCF_Fitness.today().addDays(-back)); }

    static Map<String, Object> send(String base, String verb, String route, Id contact, Map<String, Object> b, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_Forum.reset();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest/' + base + '/v1/' + route;
        if (verb == 'GET') { if (contact != null) req.addParameter('contact', contact); }
        else {
            Map<String, Object> all = new Map<String, Object>(b);
            if (contact != null) all.put('contact', contact);
            req.requestBody = Blob.valueOf(JSON.serialize(all));
        }
        if (base == 'wcfmemberworkouts') { if (verb == 'GET') WCF_MemberWorkouts.doGet(); else WCF_MemberWorkouts.doPost(); }
        else if (base == 'wcfmemberforum') { if (verb == 'GET') WCF_MemberForum.doGet(); else WCF_MemberForum.doPost(); }
        else if (base == 'wcfmembermessages') { if (verb == 'GET') WCF_MemberMessages.doGet(); else WCF_MemberMessages.doPost(); }
        else WCF_AppForum.doGet();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, route + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> mine(Id c) { return send('wcfmemberworkouts', 'GET', 'list', c, null, 200); }
    static List<Object> rows(Map<String, Object> m, String k) { return (List<Object>) m.get(k); }
    static Map<String, Object> save(Id c, Object id, String title, String plan, Integer expected) {
        return send('wcfmemberworkouts', 'POST', 'save', c, new Map<String, Object>{ 'workout' => id, 'title' => title, 'plan' => plan }, expected);
    }
    static Id made(Id c, String title) { return (Id) ((Map<String, Object>) save(c, null, title, PLAN, 200).get('workout')).get('id'); }
    static Map<String, Object> lift(Id c, Object id, String exercise, Integer back, String sets, Integer expected) {
        return send('wcfmemberworkouts', 'POST', 'lift', c, new Map<String, Object>{ 'workout' => id, 'slot' => 1, 'exercise' => exercise, 'date' => day(back), 'sets' => sets }, expected);
    }

    @IsTest static void aMemberReachesOnlyTheirOwn() {
        Id one = who('One'), two = who('Two'), w = made(one, 'Garage day');
        System.assertEquals(1, rows(mine(one), 'workouts').size());
        System.assertEquals(0, rows(mine(two), 'workouts').size());
        save(two, w, 'Mine now', PLAN, 404);
        send('wcfmemberworkouts', 'POST', 'remove', two, new Map<String, Object>{ 'workout' => w }, 404);
        lift(two, w, 'Goblet squat', 0, '10x40', 404);
        System.assertEquals(null, WCF_MemberWorkouts.snapshot(two, w));
        System.assertEquals('Garage day\n' + PLAN, WCF_MemberWorkouts.snapshot(one, w));
        save(one, w, 'Garage day 2', 'Plank | 3 | 30 sec |  | ', 200);
        System.assertEquals('Garage day 2', [SELECT Title__c FROM WCF_Member_Workout__c].Title__c);
        send('wcfmemberworkouts', 'GET', 'list', null, null, 400);
        send('wcfmemberworkouts', 'GET', 'else', one, null, 404);
        send('wcfmemberworkouts', 'POST', 'else', one, new Map<String, Object>(), 404);
    }

    @IsTest static void aWorkoutIsChecked() {
        Id one = who('One');
        made(one, 'Garage day');
        System.assertEquals('same_name', save(one, null, ' garage  DAY! ', PLAN, 409).get('error'));
        made(who('Two'), 'Garage day');
        for (String bad : new List<String>{ '', 'Plank', 'Plank | 0 | 10 |  | ', 'Plank | 11 | 10 |  | ', ' | 3 | 10 |  | ', 'Plank | 3 |  |  | ', 'Plank | 3 | 10 |  |  | x', PLAN + '\n' + 'Row | 3 | 10 |  | \n'.repeat(14).removeEnd('\n') })
            save(one, null, 'Other', bad, 400);
        save(one, null, '!!!', PLAN, 400);
        List<WCF_Member_Workout__c> many = new List<WCF_Member_Workout__c>();
        for (Integer i = 1; i < WCF_MemberWorkouts.SAVED_MAX; i++) many.add(new WCF_Member_Workout__c(Member__c = one, Title__c = 'W' + i, Plan__c = PLAN));
        insert many;
        System.assertEquals('full', save(one, null, 'One more', PLAN, 409).get('error'));
        save(one, many[0].Id, 'One more', PLAN, 200);
    }

    @IsTest static void setsAreKeptByDayAndStayAsHistory() {
        Id one = who('One'), w = made(one, 'Garage day');
        lift(one, w, 'Goblet squat', 0, '10x40,8x45', 200);
        lift(one, w, 'Goblet squat', 0, '10x45', 200);
        lift(one, w, 'Goblet squat', 7, '10x35', 200);
        List<Object> ls = rows(mine(one), 'lifts');
        System.assertEquals(2, ls.size(), 'one line a day');
        System.assertEquals('10x45', ((Map<String, Object>) ls[0]).get('sets'));
        lift(one, w, 'Not in it', 0, '10x40', 400);
        lift(one, w, 'Goblet squat', 31, '10x40', 400);
        lift(one, w, 'Goblet squat', -1, '10x40', 400);
        lift(one, w, 'Goblet squat', 0, 'lots', 400);
        System.assertEquals(false, lift(one, w, 'Goblet squat', 0, null, 200).get('saved'));
        System.assertEquals(1, rows(mine(one), 'lifts').size());
        send('wcfmemberworkouts', 'POST', 'remove', one, new Map<String, Object>{ 'workout' => w }, 200);
        System.assertEquals(0, rows(mine(one), 'lifts').size());
        System.assertEquals(true, [SELECT Past__c FROM WCF_Lift_Log__c WHERE Member__c = :one].Past__c, 'what they lifted stays in their history');
    }

    // =========================== sharing ===========================
    static User open() {
        User mod = WCF_AppTestRoles.staff('buildmod', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.PERM });
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = true; c.reviewFirst = false; c.messages = true;
        c.phrases = new List<String>{ 'zz watch phrase' };
        WCF_Forum.save(c);
        WCF_Forum.reset();
        return mod;
    }
    static Map<String, Object> post(Id c, Object w, Integer expected) {
        return send('wcfmemberforum', 'POST', 'post', c, new Map<String, Object>{ 'kind' => 'graduates', 'text' => 'Try this', 'workout' => w }, expected);
    }

    @IsTest static void aPostKeepsACopyOfTheWritersOwnWorkout() {
        User mod = open();
        Id one = who('One'), two = who('Two'), w = made(one, 'Garage day');
        lift(one, w, 'Goblet squat', 0, '10x777', 200);
        post(two, w, 404);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Community_Post__c], 'nobody shares a workout that is not theirs');
        post(one, w, 200);
        save(one, w, 'Changed later', PLAN, 200);
        Test.startTest();
        String seen = JSON.serialize(send('wcfmemberforum', 'GET', 'feed', two, null, 200));
        System.assert(seen.contains('Garage day') && seen.contains('Goblet squat') && !seen.contains('Changed later'), seen);
        System.assert(!seen.contains('777'), 'never what they lifted');
        // Its name and notes are the writer's words: a watch phrase there holds the post for a person to read.
        Id odd = (Id) ((Map<String, Object>) save(one, null, 'zz watch phrase', PLAN, 200).get('workout')).get('id');
        System.assertEquals('waiting', ((Map<String, Object>) post(one, odd, 200).get('post')).get('state'));
        System.runAs(mod) {
            String queue = JSON.serialize(send('wcfappforum', 'GET', 'overview', null, null, 200));
            System.assert(queue.contains('Goblet squat'), 'the moderator reads the workout too');
        }
        Test.stopTest();
    }

    @IsTest static void aPrivateMessageCarriesOneToo() {
        User mod = open();
        Id one = who('One'), two = who('Two'), w = made(one, 'Garage day');
        insert new List<WCF_Community_Member__c>{ new WCF_Community_Member__c(Member__c = one, Messages_On__c = true, Agreed_Version__c = 'v1'), new WCF_Community_Member__c(Member__c = two, Messages_On__c = true, Agreed_Version__c = 'v1') };
        Map<String, Object> m = new Map<String, Object>{ 'version' => 'v1', 'person' => one, 'text' => 'Try this', 'workout' => w };
        send('wcfmembermessages', 'POST', 'send', two, m, 404);
        m.put('person', two);
        Test.startTest();
        send('wcfmembermessages', 'POST', 'send', one, m, 200);
        Map<String, Object> read = (Map<String, Object>) rows(send('wcfmembermessages', 'POST', 'open', two, new Map<String, Object>{ 'version' => 'v1', 'person' => one }, 200), 'messages')[0];
        System.assertEquals('Garage day\n' + PLAN, read.get('workout'));
        System.runAs(mod) { System.assert(!JSON.serialize(send('wcfappforum', 'GET', 'overview', null, null, 200)).contains('Garage day'), 'nobody at WCF reads it unless it is reported'); }
        send('wcfmembermessages', 'POST', 'report', two, new Map<String, Object>{ 'message' => read.get('id'), 'reason' => 'other' }, 200);
        System.runAs(mod) { System.assert(JSON.serialize(send('wcfappforum', 'GET', 'overview', null, null, 200)).contains('Garage day')); }
        Test.stopTest();
    }
}
