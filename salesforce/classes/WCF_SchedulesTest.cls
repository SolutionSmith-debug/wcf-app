/** Each person's hours, time away and meetings in the Team Room: one's own only, meetings changed by whoever set them up, and nothing for members. */
@IsTest
private class WCF_SchedulesTest {
    static final String A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32), MEET = 'https://us06web.zoom.us/j/12345678901?pwd=abc.1';
    static Integer pressed = 0;

    static Map<String, Object> look(Integer days, Integer expected) {
        return call('GET', 'all', new Map<String, String>{ 'from' => WCF_Fitness.day(WCF_Fitness.today()), 'to' => WCF_Fitness.day(WCF_Fitness.today().addDays(days)) }, null, expected);
    }
    static Map<String, Object> post(String step, Map<String, Object> b, Integer expected) { return call('POST', step, null, b, expected); }
    static Map<String, Object> call(String verb, String step, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest/wcfapp/v1/schedules/' + step;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        if (verb == 'GET') WCF_AppSchedules.doGet(); else WCF_AppSchedules.doPost();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, step + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> at(Object rows, Integer i) { return (Map<String, Object>) ((List<Object>) rows)[i]; }
    static Integer count(Object rows) { return ((List<Object>) rows).size(); }
    static Map<String, Object> window(Integer day, String from0, String to0) { return new Map<String, Object>{ 'day' => day, 'from' => from0, 'to' => to0 }; }
    static Map<String, Object> week(String key) {
        return new Map<String, Object>{ 'key' => key, 'work' => new List<Object>{ window(1, '09:00', '17:00') }, 'book' => new List<Object>{ window(2, '10:00', '12:00') }, 'takes' => new List<Object>{ 'community' }, 'link' => MEET };
    }
    static User person(String tag, String track) { return WCF_AppTestRoles.onTrack(tag, track); }

    @IsTest static void eachKeepsTheirOwnWeek() {
        User one = person('scone', 'WCF_Community_Track'), two = person('sctwo', 'WCF_Facilitator_Track');
        Test.startTest();
        System.runAs(one) {
            Map<String, Object> w = week(A);
            post('hours', w, 200);
            w.put('link', null);
            post('hours', w, 200);
            Map<String, Object> all = look(6, 200), s = at(all.get('schedules'), 0);
            System.assertEquals(1, count(all.get('schedules')), 'one for each person');
            System.assertEquals(new List<Object>{ A, one.Id, null, new List<Object>{ 'community' } }, new List<Object>{ s.get('key'), s.get('login'), s.get('link'), s.get('takes') });
            System.assertEquals('17:00', at(s.get('work'), 0).get('to'));
            w.put('takes', new List<Object>{ 'k9' });
            post('hours', w, 403);
            w.put('takes', new List<Object>());
            System.assertEquals('bad_takes', post('hours', w, 400).get('error'), 'hours for calls need whose calls');
            w = week(A);
            w.put('link', 'https://example.com/j/1');
            System.assertEquals('bad_link', post('hours', w, 400).get('error'));
            w = week('A name');
            post('hours', w, 400);
        }
        System.runAs(two) {
            post('hours', week(A), 403);
            Map<String, Object> w = week(C);
            w.put('book', new List<Object>());
            w.put('takes', new List<Object>());
            post('hours', w, 200);   // whoever only runs classes has working hours, and takes no calls
            System.assertEquals(2, count(look(6, 200).get('schedules')), 'staff see everyone');
        }
        Test.stopTest();
        System.assertEquals(1, WCF_Schedules.hosts().size());
    }

    @IsTest static void theirOwnTimeAway() {
        User one = person('scaway', 'WCF_Community_Track'), two = person('scaway2', 'WCF_Canine_Track');
        Map<String, Object> away = new Map<String, Object>{ 'key' => A, 'startsAt' => WCF_Bookings.iso(WCF_Bookings.et(WCF_Fitness.today().addDays(2), 0)), 'endsAt' => WCF_Bookings.iso(WCF_Bookings.et(WCF_Fitness.today().addDays(3), 0)), 'note' => 'Out of town' };
        Test.startTest();
        System.runAs(one) {
            post('away', away, 200);
            post('away', away, 200);
            Object rows = look(6, 200).get('away');
            System.assertEquals(1, count(rows), 'the same stretch once');
            Map<String, Object> bad = away.clone();
            bad.put('endsAt', away.get('startsAt'));
            System.assertEquals('bad_time', post('away', bad, 400).get('error'));
        }
        Id id = [SELECT Id FROM WCF_Staff_Away__c].Id;
        System.runAs(two) {
            System.assertEquals('Out of town', at(look(6, 200).get('away'), 0).get('note'));
            post('back', new Map<String, Object>{ 'key' => A, 'id' => id }, 200);
            System.assertEquals(1, count(look(6, 200).get('away')), 'not theirs to take off');
        }
        System.runAs(one) {
            post('back', new Map<String, Object>{ 'key' => A, 'id' => id }, 200);
            System.assertEquals(0, count(look(6, 200).get('away')));
        }
        Test.stopTest();
    }

    static Map<String, Object> meeting(String key, String repeats, List<Object> people) {
        return new Map<String, Object>{ 'key' => key, 'id' => null, 'rev' => null, 'title' => 'ZZTEST Plan the week', 'day' => WCF_Fitness.day(WCF_Fitness.today().addDays(1)), 'start' => '14:00', 'minutes' => 30, 'repeats' => repeats, 'until' => null,
            'place' => 'Zoom', 'link' => MEET, 'notes' => 'Bring the list.', 'everyone' => people == null, 'people' => people == null ? new List<Object>() : people, 'saveKey' => 'zztest-meeting-key-' + String.valueOf(pressed++).leftPad(4, '0') };
    }
    static Map<String, Object> someone(String key, User u) { return new Map<String, Object>{ 'key' => key, 'login' => u.Id }; }
    static Map<String, Object> only() { return at(look(20, 200).get('meetings'), 0); }

    @IsTest static void aRepeatingMeetingFromStartToEnd() {
        User one = person('scm1', 'WCF_Community_Track'), two = person('scm2', 'WCF_Canine_Track');
        WCF_AppStaff.reset();
        Map<String, Object> f = meeting(A, 'week', new List<Object>{ someone(B, two), someone(A, one) });
        String next = WCF_Fitness.day(WCF_Fitness.today().addDays(8));
        Test.startTest();
        System.runAs(one) {
            Object id = post('meeting', f, 200).get('id');
            System.assertEquals(id, post('meeting', f, 200).get('id'), 'the same press makes one');
            Map<String, Object> m = only();
            System.assertEquals(new List<Object>{ '14:00', 'week', null, false, A }, new List<Object>{ m.get('start'), m.get('repeats'), m.get('until'), m.get('everyone'), m.get('host') });
            System.assertEquals(1, count(m.get('people')), 'whoever set it up is not asked');
            System.assertEquals(0, WCF_Schedules.waiting().size());
        }
        System.runAs(two) {
            Map<String, Object> m = only(), w = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(WCF_Schedules.waiting()[0]));
            System.assertEquals(new Set<String>{ 'id', 'title', 'day', 'start', 'minutes', 'repeats', 'until', 'place', 'skips', 'key' }, w.keySet());
            post('answer', new Map<String, Object>{ 'key' => C, 'id' => m.get('id'), 'says' => 'yes' }, 404);
            post('answer', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'says' => 'yes' }, 200);
            System.assertEquals(0, WCF_Schedules.waiting().size());
            post('drop', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'rev' => m.get('rev') }, 403);
            post('skip', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'rev' => m.get('rev'), 'day' => next }, 403);
        }
        System.runAs(one) {
            Map<String, Object> m = only();
            System.assertEquals('yes', at(m.get('people'), 0).get('says'));
            f.put('id', m.get('id'));
            f.put('rev', 'old');
            post('meeting', f, 200);   // the same again: saved already
            f.put('title', 'ZZTEST Plan the month');
            System.assertEquals('changed', post('meeting', f, 409).get('error'));
            f.put('rev', m.get('rev'));
            post('meeting', f, 200);
            System.assertEquals('yes', at(only().get('people'), 0).get('says'), 'a new name keeps the answers');
            // One day of it at another time.
            Map<String, Object> day = meeting(A, 'none', new List<Object>{ someone(B, two) });
            day.put('day', WCF_Fitness.day(WCF_Fitness.today().addDays(9)));
            day.put('instead', new Map<String, Object>{ 'id' => m.get('id'), 'rev' => only().get('rev'), 'day' => next });
            post('meeting', day, 200);
            post('meeting', day, 200);
            System.assertEquals(2, count(look(20, 200).get('meetings')));
        }
        Test.stopTest();
        WCF_Staff_Meeting__c series = [SELECT Id, Skips__c FROM WCF_Staff_Meeting__c WHERE Repeats__c = 'week'];
        System.assertEquals(next, series.Skips__c);
    }

    @IsTest static void aNewTimeAsksAgainAndDroppingKeepsTheRecord() {
        User one = person('scn1', 'WCF_Community_Track'), two = person('scn2', 'WCF_Canine_Track');
        WCF_AppStaff.reset();
        Map<String, Object> f = meeting(A, 'two_weeks', new List<Object>{ someone(B, two) });
        Test.startTest();
        System.runAs(one) { post('meeting', f, 200); }
        System.runAs(two) { post('answer', new Map<String, Object>{ 'key' => B, 'id' => only().get('id'), 'says' => 'no' }, 200); }
        System.runAs(one) {
            Map<String, Object> m = only();
            f.putAll(new Map<String, Object>{ 'id' => m.get('id'), 'rev' => m.get('rev'), 'start' => '15:00' });
            post('meeting', f, 200);
            m = only();
            System.assertEquals('-', at(m.get('people'), 0).get('says'));
            f.put('start', '25:00');
            post('meeting', f, 400);
            f.put('start', '15:00');
            f.put('people', new List<Object>());
            post('meeting', f, 400);
            f.put('people', new List<Object>{ new Map<String, Object>{ 'key' => B, 'login' => UserInfo.getProfileId() } });
            post('meeting', f, 400);
            System.assertEquals('changed', post('drop', new Map<String, Object>{ 'key' => A, 'id' => m.get('id'), 'rev' => 'old' }, 409).get('error'));
            post('drop', new Map<String, Object>{ 'key' => A, 'id' => m.get('id'), 'rev' => m.get('rev') }, 200);
            post('drop', new Map<String, Object>{ 'key' => A, 'id' => m.get('id'), 'rev' => m.get('rev') }, 200);
            System.assertEquals(0, count(look(20, 200).get('meetings')));
        }
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Staff_Meeting__c WHERE Off__c = true]);
    }

    @IsTest static void aMeetingOfEveryoneAndWhoIsBusy() {
        User one = person('sce1', 'WCF_Community_Track'), top = WCF_AppTestRoles.staff('sce2', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        WCF_AppStaff.reset();
        WCF_Booking_Kind__c kind = new WCF_Booking_Kind__c(Name = 'ZZTEST Busy call', Track__c = 'community', Who__c = 'everyone', How__c = 'phone', Minutes__c = 30, On__c = true);
        insert kind;
        insert new WCF_Booking__c(Kind__c = kind.Id, Status__c = 'Booked', Starts_At__c = WCF_Bookings.et(WCF_Fitness.today().addDays(2), 600), Minutes__c = 30, Host_Key__c = A, Host_Login__c = one.Id, Note__c = 'Private words');
        Test.startTest();
        System.runAs(one) { post('meeting', meeting(A, 'month', null), 200); }
        System.runAs(top) {
            Map<String, Object> all = look(6, 200), m = at(all.get('meetings'), 0), busy = at(all.get('busy'), 0);
            System.assertEquals(new Set<String>{ 'key', 'startsAt', 'endsAt' }, busy.keySet(), 'only that they are busy');
            System.assertEquals(0, WCF_Schedules.waiting().size(), 'a meeting of everyone waits for nobody');
            post('answer', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'says' => 'no' }, 200);
            post('answer', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'says' => 'yes' }, 200);
            System.assertEquals('yes', at(only().get('people'), 0).get('says'));
            post('answer', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'says' => 'may' }, 400);
            post('drop', new Map<String, Object>{ 'key' => B, 'id' => m.get('id'), 'rev' => only().get('rev') }, 200);   // an admin may
            look(400, 400);
            call('GET', 'other', new Map<String, String>(), null, 404);
            post('other', new Map<String, Object>(), 404);
        }
        Test.stopTest();
    }
}
