/** The Fitness page: a member reaches only their own log, staff see only what a member shares, and only admins write what WCF shows. */
@IsTest
private class WCF_FitnessTest {
    static final String V = '2026-12-23';

    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One', Email = 'zz.fit.one@example.com'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two', Email = 'zz.fit.two@example.com') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static String day(Integer back) { return String.valueOf(WCF_Fitness.today().addDays(-back)); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean member = uri.startsWith('/wcfmemberfitness');
        if (verb == 'GET') { if (member) WCF_MemberFitness.doGet(); else WCF_AppFitness.doGet(); }
        else { if (member) WCF_MemberFitness.doPost(); else WCF_AppFitness.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> mine(Id c) { return call('GET', '/wcfmemberfitness/v1/mine', new Map<String, String>{ 'contact' => c }, null, 200); }
    static Map<String, Object> member(String route, Id c, Map<String, Object> b, Integer expected) {
        Map<String, Object> all = new Map<String, Object>(b);
        all.put('contact', c);
        return call('POST', '/wcfmemberfitness/v1/' + route, null, all, expected);
    }
    static Map<String, Object> workout(Integer back, Object minutes) {
        return new Map<String, Object>{ 'date' => day(back), 'activity' => 'Walking', 'minutes' => minutes, 'effort' => 'Easy', 'note' => 'my own words', 'workout' => null };
    }
    static Map<String, Object> staff(String route, Map<String, Object> b, Integer expected) { return call('POST', '/wcffitness/v1/' + route, null, b, expected); }
    static Map<String, Object> challengeInput() {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'kind' => 'Challenge', 'title' => 'ZZ challenge', 'about' => 'Move.', 'activity' => null,
            'goalType' => 'Minutes', 'goal' => 100, 'starts' => day(3), 'ends' => day(-10) };
    }
    static Map<String, Object> workoutInput() {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'kind' => 'Workout', 'title' => 'ZZ workout', 'about' => 'Move.', 'activity' => 'Strength',
            'minutes' => 20, 'level' => 'Easy', 'needs' => new List<String>(), 'steps' => new List<String>{ 'Warm up', 'Work' } };
    }
    static Map<String, Object> which(Map<String, Object> i) { return new Map<String, Object>{ 'id' => i.get('id'), 'version' => i.get('version') }; }
    static User admin() { return WCF_AppTestRoles.staff('fitadmin', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }

    @IsTest static void aMemberReachesOnlyTheirOwnLog() {
        Id one = who('One'), two = who('Two');
        Map<String, Object> entry = (Map<String, Object>) member('log', one, workout(1, 30), 200).get('entry');
        System.assertEquals('my own words', entry.get('note'));
        System.assertEquals(1, ((List<Object>) mine(one).get('log')).size());
        Map<String, Object> theirs = mine(two);
        System.assertEquals(two, theirs.get('contactId'));
        System.assertEquals(0, ((List<Object>) theirs.get('log')).size());
        System.assertEquals(false, theirs.get('shares'));
        member('log/remove', two, new Map<String, Object>{ 'entry' => entry.get('id') }, 404);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Workout_Log__c]);
        member('log/remove', one, new Map<String, Object>{ 'entry' => entry.get('id') }, 200);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Workout_Log__c]);
        call('GET', '/wcfmemberfitness/v1/mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberfitness/v1/else', new Map<String, String>{ 'contact' => one }, null, 404);
    }

    @IsTest static void sendingAgainAfterALostAnswerSavesOnce() {
        Id one = who('One');
        Map<String, Object> w = workout(1, 30);
        w.put('saveKey', '00000000-0000-4000-8000-000000000001');
        Object first = ((Map<String, Object>) member('log', one, w, 200).get('entry')).get('id');
        for (Integer i = 0; i < 4; i++) member('log', one, workout(1, 10), 200);
        System.assertEquals(first, ((Map<String, Object>) member('log', one, w, 200).get('entry')).get('id'), 'even once the day is full');
        System.assertEquals(5, [SELECT COUNT() FROM WCF_Workout_Log__c]);
    }

    @IsTest static void aWorkoutIsChecked() {
        Id one = who('One');
        member('log', one, workout(31, 30), 400);
        member('log', one, workout(-1, 30), 400);
        for (Object bad : new List<Object>{ 0, 301, '30', 1.5 }) member('log', one, workout(0, bad), 400);
        Map<String, Object> odd = workout(0, 30);
        odd.put('activity', 'Napping');
        member('log', one, odd, 400);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Workout_Log__c]);
        List<WCF_Workout_Log__c> five = new List<WCF_Workout_Log__c>();
        for (Integer i = 0; i < 5; i++) five.add(new WCF_Workout_Log__c(Member__c = one, Done_On__c = WCF_Fitness.today(), Activity__c = 'Walking', Minutes__c = 5));
        insert five;
        System.assertEquals('day_full', member('log', one, workout(0, 30), 409).get('error'));
    }

    @IsTest static void onlyAnAdminWritesAndMembersSeeOnlyWhatIsShown() {
        User plain = WCF_AppTestRoles.account('fitplain', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(plain) {
            call('GET', '/wcffitness/v1/items', null, null, 403);
            staff('save', workoutInput(), 403);
            call('GET', '/wcffitness/v1/shared', new Map<String, String>{ 'version' => V }, null, 403);
        }
        Id one = who('One');
        System.runAs(admin()) {
            Map<String, Object> w = staff('save', workoutInput(), 200);
            System.assertEquals(false, w.get('shown'));
            System.assertEquals(0, ((List<Object>) mine(one).get('items')).size(), 'a draft never reaches a member');
            Map<String, Object> bad = workoutInput();
            bad.put('steps', new List<String>());
            staff('save', bad, 400);
            Map<String, Object> up = staff('show', which(w), 200);
            System.assertEquals(true, up.get('shown'));
            System.assertEquals('changed', staff('hide', which(w), 409).get('error'), 'an old copy changes nothing');
            System.assertEquals(1, ((List<Object>) mine(one).get('items')).size());
            Map<String, Object> done = workout(0, 20);
            done.put('workout', up.get('id'));
            System.assertEquals('ZZ workout', ((Map<String, Object>) member('log', one, done, 200).get('entry')).get('workout'));
            System.assertEquals('joined', staff('remove', which(staff('hide', which(up), 200)), 409).get('error'));
        }
    }

    @IsTest static void aChallengeKeepsItsRulesOnceSomeoneJoins() {
        Id one = who('One'), two = who('Two');
        System.runAs(admin()) {
            Map<String, Object> c = staff('show', which(staff('save', challengeInput(), 200)), 200);
            member('challenge', one, new Map<String, Object>{ 'challenge' => c.get('id'), 'join' => true }, 200);
            member('challenge', one, new Map<String, Object>{ 'challenge' => c.get('id'), 'join' => true }, 200);
            System.assertEquals(1, [SELECT COUNT() FROM WCF_Challenge_Entry__c]);
            Map<String, Object> seen = (Map<String, Object>) ((List<Object>) mine(two).get('items'))[0];
            System.assertEquals(false, seen.get('joined'));
            System.assert(!seen.containsKey('used'), 'members never learn whether anyone else joined');
            Map<String, Object> harder = challengeInput();
            harder.putAll(which(c));
            harder.put('goal', 500);
            System.assertEquals('joined', staff('save', harder, 409).get('error'));
            harder.put('goal', 100);
            harder.put('title', 'ZZ new name');
            System.assertEquals('ZZ new name', staff('save', harder, 200).get('title'));
            member('challenge', one, new Map<String, Object>{ 'challenge' => c.get('id'), 'join' => false }, 200);
            System.assertEquals(0, [SELECT COUNT() FROM WCF_Challenge_Entry__c]);
        }
    }

    @IsTest static void staffSeeOnlyWhatAMemberSharesAndOnlyDaysAndMinutes() {
        Id one = who('One'), two = who('Two');
        insert new List<WCF_Workout_Log__c>{ new WCF_Workout_Log__c(Member__c = one, Done_On__c = WCF_Fitness.today().addDays(-2), Activity__c = 'Running', Minutes__c = 40, Member_Note__c = 'secret'),
            new WCF_Workout_Log__c(Member__c = one, Done_On__c = WCF_Fitness.today(), Activity__c = 'Running', Minutes__c = 25, Member_Note__c = 'secret'),
            new WCF_Workout_Log__c(Member__c = two, Done_On__c = WCF_Fitness.today(), Activity__c = 'Running', Minutes__c = 99) };
        member('share', one, new Map<String, Object>{ 'on' => true, 'version' => null }, 400);
        System.assertEquals(true, member('share', one, new Map<String, Object>{ 'on' => true, 'version' => V }, 200).get('shares'));
        User viewer = WCF_AppTestRoles.staff('fitview', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Fitness_Viewer' });
        Map<String, String> q = new Map<String, String>{ 'version' => V };
        System.runAs(viewer) {
            Map<String, Object> r = call('GET', '/wcffitness/v1/shared', q, null, 200);
            List<Object> people = (List<Object>) r.get('people');
            System.assertEquals(1, people.size());
            Map<String, Object> p = (Map<String, Object>) people[0];
            System.assertEquals(one, p.get('id'));
            System.assertEquals(1, ((List<Object>) p.get('days')).size(), 'nothing from before sharing was turned on');
            String all = JSON.serialize(r);
            System.assert(!all.contains('secret') && !all.contains('Running'), all);
            System.assertEquals(0, ((List<Object>) call('GET', '/wcffitness/v1/shared', new Map<String, String>{ 'version' => 'newer' }, null, 200).get('people')).size(), 'new words have to be read first');
        }
        // A second choice left by a merge: both have to say yes.
        WCF_Fitness_Choice__c other = new WCF_Fitness_Choice__c(Member__c = one, Shares__c = false);
        insert other;
        System.runAs(viewer) { System.assertEquals(0, ((List<Object>) call('GET', '/wcffitness/v1/shared', q, null, 200).get('people')).size()); }
        delete other;
        System.assertEquals(false, member('share', one, new Map<String, Object>{ 'on' => false }, 200).get('shares'));
        System.runAs(viewer) { System.assertEquals(0, ((List<Object>) call('GET', '/wcffitness/v1/shared', q, null, 200).get('people')).size(), 'off takes it away at once'); }
    }

    @IsTest static void nobodySeesTheirOwnLogAsStaff() {
        User viewer = WCF_AppTestRoles.staff('fitown', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Fitness_Viewer' });
        Contact me = new Contact(FirstName = 'Me', LastName = 'ZZTEST Me', Email = [SELECT Email FROM User WHERE Id = :viewer.Id].Email);
        insert me;
        member('share', me.Id, new Map<String, Object>{ 'on' => true, 'version' => V }, 200);
        System.runAs(viewer) {
            System.assert(WCF_AppSafety.isOwn(me.Id));
            System.assertEquals(0, ((List<Object>) call('GET', '/wcffitness/v1/shared', new Map<String, String>{ 'version' => V }, null, 200).get('people')).size());
        }
    }

    // =========================== lifting programs ===========================
    static Map<String, Object> programInput() {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'kind' => 'Program', 'title' => 'ZZ program', 'about' => 'Lift.', 'activity' => 'Strength', 'minutes' => 45, 'level' => 'Medium',
            'needs' => new List<String>(), 'steps' => new List<String>{ 'Warm up first' }, 'plan' => 'Week 1\nDay 1: Full body\nGoblet squat | 3 | 8-10' };
    }
    static Map<String, Object> lift(Object program, String sets) {
        return new Map<String, Object>{ 'program' => program, 'week' => 1, 'day' => 1, 'slot' => 1, 'exercise' => 'Goblet squat', 'date' => day(0), 'sets' => sets };
    }
    static Map<String, Object> programs(Id c) { return call('GET', '/wcfmemberfitness/v1/programs', new Map<String, String>{ 'contact' => c }, null, 200); }
    static List<Object> lifts(Id c) { return (List<Object>) programs(c).get('lifts'); }

    @IsTest static void aMemberLogsTheirOwnSetsAndNobodyElseGetsThem() {
        Id one = who('One'), two = who('Two');
        System.runAs(admin()) {
            Map<String, Object> draft = staff('save', programInput(), 200);
            System.assertEquals(0, ((List<Object>) programs(one).get('items')).size());
            member('lift', one, lift(draft.get('id'), '8x25'), 404);
            Map<String, Object> p = staff('show', which(draft), 200);
            System.assertEquals(0, ((List<Object>) mine(one).get('items')).size(), 'programs come on their own');
            System.assertEquals(true, member('lift', one, lift(p.get('id'), '8x25,8x27.5,12x'), 200).get('saved'));
            member('lift', one, lift(p.get('id'), '10x30'), 200);
            System.assertEquals(1, lifts(one).size(), 'saving a line again puts the new sets in place of the old');
            System.assertEquals('10x30', ((Map<String, Object>) lifts(one)[0]).get('sets'));
            System.assertEquals(0, lifts(two).size());
            member('lift', two, lift(p.get('id'), null), 200);
            System.assertEquals(1, lifts(one).size(), 'someone else taking theirs back changes nothing here');
        }
    }
    @IsTest static void setsThatDoNotFitThePlanAreRefused() {
        Id one = who('One');
        System.runAs(admin()) {
            Map<String, Object> p = staff('show', which(staff('save', programInput(), 200)), 200);
            for (String bad : new List<String>{ '0x10', '8', '8x10;', '8x10.25', 'x10' }) member('lift', one, lift(p.get('id'), bad), 400);
            for (String k : new List<String>{ 'week', 'day', 'slot' }) {
                Map<String, Object> odd = lift(p.get('id'), '8x25');
                odd.put(k, 17);
                member('lift', one, odd, 400);
            }
            Map<String, Object> other = lift(p.get('id'), '8x25');
            other.put('exercise', 'Not in the plan');
            member('lift', one, other, 400);
            System.assertEquals(0, lifts(one).size());
        }
    }
    @IsTest static void startingOverKeepsTheFirstTimeAndALoggedProgramStays() {
        Id one = who('One');
        System.runAs(admin()) {
            Map<String, Object> p = staff('show', which(staff('save', programInput(), 200)), 200);
            member('lift', one, lift(p.get('id'), '10x30'), 200);
            member('lift/restart', one, new Map<String, Object>{ 'program' => p.get('id') }, 200);
            System.assertEquals(true, ((Map<String, Object>) lifts(one)[0]).get('past'));
            member('lift', one, lift(p.get('id'), '5x'), 200);
            System.assertEquals(2, lifts(one).size(), 'the first time through stays in their history');
            member('lift', one, lift(p.get('id'), null), 200);
            System.assertEquals(1, lifts(one).size());
            Map<String, Object> done = workout(0, 45);
            done.put('workout', p.get('id'));
            System.assertEquals('ZZ program', ((Map<String, Object>) member('log', one, done, 200).get('entry')).get('workout'));
            delete [SELECT Id FROM WCF_Workout_Log__c];
            System.assertEquals('joined', staff('remove', which(staff('hide', which(p), 200)), 409).get('error'), 'a program somebody logged stays');
        }
    }

    @IsTest static void aWorkoutOrProgramGoesAmongTheirOwnOnTheirDays() {
        Id one = who('One'), two = who('Two');
        System.runAs(admin()) {
            Map<String, Object> draft = staff('save', programInput(), 200);
            member('plan', one, planned(draft.get('id'), '135'), 404);
            Map<String, Object> p = staff('show', which(draft), 200), w = staff('show', which(staff('save', workoutInput(), 200)), 200);
            System.assertEquals('135', member('plan', one, planned(p.get('id'), '135'), 200).get('days'));
            member('plan', one, planned(p.get('id'), '26'), 200);
            member('plan', one, planned(w.get('id'), '7'), 200);
            System.assertEquals(2, [SELECT COUNT() FROM WCF_Challenge_Entry__c], 'new days take the place of the old ones');
            System.assertEquals('26', daysOf(programs(one), p.get('id')));
            System.assertEquals('7', daysOf(mine(one), w.get('id')));
            System.assertEquals(null, daysOf(programs(two), p.get('id')), 'nobody else has it');
        }
    }
    @IsTest static void onlyAWorkoutOrProgramOnRealDaysAndTakingItOffKeepsTheSets() {
        Id one = who('One'), two = who('Two');
        System.runAs(admin()) {
            Map<String, Object> p = staff('show', which(staff('save', programInput(), 200)), 200), c = staff('show', which(staff('save', challengeInput(), 200)), 200);
            member('plan', one, planned(c.get('id'), '1'), 404);
            for (Object bad : new List<Object>{ '31', '11', '8', 'Mon', 135 }) member('plan', one, planned(p.get('id'), bad), 400);
            member('plan', one, planned(p.get('id'), '26'), 200);
            member('lift', one, lift(p.get('id'), '10x30'), 200);
            member('plan', two, planned(p.get('id'), null), 200);
            System.assertEquals('26', daysOf(programs(one), p.get('id')), 'someone else taking theirs off changes nothing here');
            member('plan', one, planned(p.get('id'), null), 200);
            System.assertEquals(null, daysOf(programs(one), p.get('id')));
            System.assertEquals(1, lifts(one).size(), 'what they logged stays');
        }
    }
    static Map<String, Object> planned(Object item, Object days) { return new Map<String, Object>{ 'item' => item, 'days' => days }; }
    static Object daysOf(Map<String, Object> page, Object item) {
        for (Object o : (List<Object>) page.get('items')) if (((Map<String, Object>) o).get('id') == item) return ((Map<String, Object>) o).get('days');
        System.assert(false, 'the item is not on the page');
        return null;
    }

    @IsTest static void anExercisePageKeepsOnlyWhatBelongsToIt() {
        System.runAs(admin()) {
            Map<String, Object> e = new Map<String, Object>{ 'id' => null, 'version' => null, 'kind' => 'Exercise', 'title' => 'ZZ squat', 'about' => 'Sit and stand.', 'minutes' => 5, 'plan' => 'x',
                'needs' => new List<String>(), 'steps' => new List<String>{ 'Sit', 'Stand' }, 'watch' => new List<String>{ 'Heels down' }, 'swap' => 'Use a chair', 'video' => 'abcdefghij_', 'also' => new List<String>{ 'ZZ other' } };
            Map<String, Object> saved = staff('save', e, 200);
            System.assertEquals(new List<Object>{ 'ZZ other' }, saved.get('also'));
            System.assertEquals(null, saved.get('minutes'));
            System.assert(!saved.containsKey('plan'));
            e.put('activity', 'Strength');
            staff('save', e, 400);
            e.put('activity', 'Bands');
            e.put('id', saved.get('id'));
            e.put('version', saved.get('version'));
            System.assertEquals('Bands', staff('save', e, 200).get('activity'));
            e.put('id', null);
            e.put('version', null);
            e.put('video', 'https://x');
            staff('save', e, 400);
            Map<String, Object> bare = programInput();
            bare.put('plan', '');
            staff('save', bare, 400);
        }
    }
}
