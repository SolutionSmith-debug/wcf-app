/** Booking a time with WCF: a person asks with general times, the Team Room sets one, only a person's own requests, and each track its own. */
@IsTest
private class WCF_BookingsTest {
    static Integer pressed = 0;
    static final String KEY1 = 'a'.repeat(32), KEY2 = 'b'.repeat(32);
    static final String MEET = 'https://us06web.zoom.us/j/12345678901?pwd=abc.1';

    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One', Email = 'zz.bk.one@example.com', MobilePhone = '(555) 010-0111'),
            new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two', Email = 'zz.bk.two@example.com', Phone = '555-010-0122', Interest_Date__c = Date.today()), new Contact(FirstName = 'Cy', LastName = 'ZZTEST None') };
        insert new List<WCF_Booking_Kind__c>{ kindOf('ZZTEST Resiliency call', 'resiliency', 'program', 'phone'), kindOf('ZZTEST Volunteer call', 'community', 'everyone', 'phone'),
            kindOf('ZZTEST Dog talk', 'k9', 'everyone', 'zoom'), kindOf('ZZTEST Leadership talk', 'leadership', 'everyone', 'zoom') };
    }
    static WCF_Booking_Kind__c kindOf(String name, String track, String who, String how) {
        return new WCF_Booking_Kind__c(Name = name, Track__c = track, Who__c = who, How__c = how, Minutes__c = 30, On__c = true);
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static Id kind(String name) { return [SELECT Id FROM WCF_Booking_Kind__c WHERE Name = :('ZZTEST ' + name)].Id; }
    static User boss(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean staff = uri.startsWith('/wcfapp/');
        if (verb == 'GET') { if (staff) WCF_AppBookings.doGet(); else WCF_MemberBookings.doGet(); }
        else { if (staff) WCF_AppBookings.doPost(); else WCF_MemberBookings.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> mine(Id c) { return call('GET', '/wcfmemberbookings/v1/mine', new Map<String, String>{ 'contact' => c }, null, 200); }
    static Map<String, Object> want(Id c, Id k, List<String> good) {
        return new Map<String, Object>{ 'contact' => c, 'kind' => k, 'good' => good, 'note' => null, 'saveKey' => 'zztest-booking-key-' + String.valueOf(pressed++).leftPad(4, '0') };
    }
    static final List<String> MORNINGS = new List<String>{ 'Tue AM', 'Thu AM' };
    static Map<String, Object> ask(Map<String, Object> b, Integer expected) { return call('POST', '/wcfmemberbookings/v1/ask', null, b, expected); }
    /** One that is already there, without the page's steps. With no time it is only asked for. */
    static Id booked(Id cid, String name, Datetime at) {
        WCF_Booking__c b = new WCF_Booking__c(Contact__c = cid, Kind__c = kind(name), Starts_At__c = at, Good_Times__c = 'Tue AM', Minutes__c = 30, Status__c = at == null ? 'Asked' : 'Booked', Set_On__c = at == null ? null : System.now().addDays(-3),
            Host_Key__c = at == null ? null : KEY1, Host_Login__c = at == null ? null : UserInfo.getUserId());
        insert b;
        return b.Id;
    }
    static Map<String, Object> cancel(Id c, Object id, Integer expected) { return call('POST', '/wcfmemberbookings/v1/cancel', null, new Map<String, Object>{ 'contact' => c, 'id' => id }, expected); }
    static Map<String, Object> again(Id c, Object id, Object was, List<String> good, Integer expected) {
        return call('POST', '/wcfmemberbookings/v1/again', null, new Map<String, Object>{ 'contact' => c, 'id' => id, 'was' => was, 'good' => good, 'note' => null }, expected);
    }
    /** What the page sends to set a time. */
    static Map<String, Object> setting(Object id, Object rev, String at, String host, Id login) { return new Map<String, Object>{ 'id' => id, 'rev' => rev, 'startsAt' => at, 'host' => host, 'login' => login, 'link' => null }; }
    static Map<String, Object> listed(Object id) {
        for (Object o : rows(look('list', 200), 'bookings')) if (((Map<String, Object>) o).get('id') == id) return (Map<String, Object>) o;
        return null;
    }
    static String soon(Integer days, Integer hour) { return WCF_Bookings.iso(WCF_Bookings.et(WCF_Fitness.today().addDays(days), hour * 60)); }
    static Map<String, Object> staff(String step, Map<String, Object> b, Integer expected) { return call('POST', '/wcfapp/v1/bookings/' + step, null, b, expected); }
    static Map<String, Object> look(String what, Integer expected) {
        String today = WCF_Fitness.day(WCF_Fitness.today()), later = WCF_Fitness.day(WCF_Fitness.today().addDays(20));
        return call('GET', '/wcfapp/v1/bookings/' + what, what == 'calendar' ? new Map<String, String>{ 'from' => today, 'to' => later } : null, null, expected);
    }
    static List<Object> rows(Map<String, Object> r, String name) { return (List<Object>) r.get(name); }
    static Map<String, Object> at(List<Object> rows, Integer i) { return (Map<String, Object>) rows[i]; }
    static Set<Object> all(List<Object> rows, String key) {
        Set<Object> out = new Set<Object>();
        for (Object o : rows) out.add(((Map<String, Object>) o).get(key));
        return out;
    }

    @IsTest static void theHoursAreEasternWhateverTheClocksDo() {
        // Clocks went back on November 1 2026 and go forward on March 14 2027.
        System.assertEquals('2026-10-31T13:00:00Z', WCF_Bookings.iso(WCF_Bookings.et(Date.newInstance(2026, 10, 31), 540)));
        System.assertEquals('2026-11-01T14:00:00Z', WCF_Bookings.iso(WCF_Bookings.et(Date.newInstance(2026, 11, 1), 540)));
        System.assertEquals('2027-03-14T13:00:00Z', WCF_Bookings.iso(WCF_Bookings.et(Date.newInstance(2027, 3, 14), 540)));
        System.assertEquals('2027-03-14T05:00:00Z', WCF_Bookings.iso(WCF_Bookings.et(Date.newInstance(2027, 3, 14), 0)));
        System.assertEquals(Date.newInstance(2027, 1, 4), WCF_Bookings.dayEt(WCF_Bookings.moment('2027-01-05T04:59:00Z')));
        System.assertEquals('Mon 09:00-12:00; Mon 13:00-16:00; Wed 09:00-10:00', WCF_Bookings.hoursText(new List<Object>{ new Map<String, Object>{ 'day' => 3, 'from' => '09:00', 'to' => '10:00' },
            new Map<String, Object>{ 'day' => 1, 'from' => '13:00', 'to' => '16:00' }, new Map<String, Object>{ 'day' => 1, 'from' => '09:00', 'to' => '12:00' } }, 30));
        System.assertEquals(3, WCF_Bookings.windows('Mon 09:00-12:00; Mon 13:00-16:00; Wed 09:00-10:00').size());
        System.assert(WCF_Bookings.joins(MEET) && !WCF_Bookings.joins('https://us06web.zoom.us/s/12345678901') && !WCF_Bookings.joins(MEET + '&zak=1') && !WCF_Bookings.joins('https://zoom.us.example.com/j/123'));
    }

    @IsTest static void theyAskWithGeneralTimes() {
        Id one = who('One'), two = who('Two'), volunteer = kind('Volunteer call');
        insert new WCF_Staff_Schedule__c(Key__c = KEY1, Login__c = UserInfo.getUserId(), Book_Hours__c = 'Tue 09:00-12:00', Takes__c = 'community');
        Test.startTest();
        Map<String, Object> m = mine(one);
        System.assertEquals(one, m.get('contactId'));
        System.assertEquals(new Set<Object>{ 'ZZTEST Volunteer call', 'ZZTEST Dog talk', 'ZZTEST Leadership talk' }, all(rows(m, 'kinds'), 'name'), 'nothing about the program for someone who is not in it');
        System.assertEquals(4, rows(mine(two), 'kinds').size());
        System.assertEquals(new List<Object>{ 'community' }, at(rows(m, 'hosts'), 0).get('takes'));
        Map<String, Object> press = want(one, volunteer, new List<String>{ 'Thu Eve', 'Tue AM' });
        press.put('note', 'After I park, please.');
        WCF_Bookings.programs.clear();   // as a real request starts
        Integer before = Limits.getQueries();
        Map<String, Object> r = ask(press, 200), b = at(rows(r, 'bookings'), 0);
        Integer used = Limits.getQueries() - before;
        System.assert(used <= 30, 'one request is far from the limit of 100 queries: ' + used);
        System.assertEquals(b.get('id'), r.get('saved'));
        System.assertEquals(false, r.get('support'));
        System.assertEquals(new List<Object>{ 'Asked', null, new List<Object>{ 'Tue AM', 'Thu Eve' }, 'After I park, please.' }, new List<Object>{ b.get('status'), b.get('startsAt'), b.get('good'), b.get('note') });
        System.assert(!b.containsKey('host') && !r.containsKey('email'), 'nobody yet, and no email for their own step');
        System.assertEquals(1, rows(ask(press, 200), 'bookings').size(), 'the same press asks once');
        Test.stopTest();
    }

    @IsTest static void onlyWhatFitsIsTaken() {
        Id one = who('One'), none = who('None'), volunteer = kind('Volunteer call'), dog = kind('Dog talk');
        booked(one, 'Volunteer call', null);
        Test.startTest();
        System.assertEquals('already', ask(want(one, volunteer, MORNINGS), 409).get('error'));
        System.assertEquals('no_phone', ask(want(none, volunteer, MORNINGS), 409).get('error'));
        System.assertEquals('closed', ask(want(one, kind('Resiliency call'), MORNINGS), 409).get('error'));
        ask(want(one, dog, new List<String>()), 400);
        ask(want(one, dog, new List<String>{ 'Tue AM', 'Tue AM' }), 400);
        ask(want(one, dog, new List<String>{ 'Tuesday at 9' }), 400);
        Map<String, Object> bad = want(one, dog, MORNINGS);
        bad.put('saveKey', null);
        ask(bad, 400);
        bad = want(one, dog, MORNINGS);
        bad.put('note', 'x'.repeat(501));
        ask(bad, 400);
        ask(want(null, dog, MORNINGS), 400);
        WCF_Bookings.openMax = 1;
        System.assertEquals('enough', ask(want(one, dog, MORNINGS), 409).get('error'));
        call('GET', '/wcfmemberbookings/v1/mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberbookings/v1/other', new Map<String, String>{ 'contact' => one }, null, 404);
        call('POST', '/wcfmemberbookings/v1/other', null, new Map<String, Object>(), 404);
        Test.stopTest();
    }

    @IsTest static void someoneElsesLooksLikeOneThatIsNotThere() {
        Id one = who('One'), two = who('Two'), id = booked(one, 'Volunteer call', null);
        Test.startTest();
        again(two, id, null, MORNINGS, 404);
        cancel(two, id, 404);
        System.assertEquals(0, rows(mine(two), 'bookings').size());
        Test.stopTest();
        WCF_Booking__c b = [SELECT Contact__c, Good_Times__c, Status__c FROM WCF_Booking__c];
        System.assertEquals(new List<Object>{ one, 'Tue AM', 'Asked' }, new List<Object>{ b.Contact__c, b.Good_Times__c, b.Status__c });
    }

    @IsTest static void theyChangeTheirTimesOrCallItOff() {
        Id one = who('One'), id = booked(one, 'Volunteer call', null), dogs = booked(one, 'Dog talk', System.now().addDays(3));
        Test.startTest();
        again(one, id, null, MORNINGS, 200);
        again(one, id, null, MORNINGS, 200);
        System.assertEquals('Tue AM; Thu AM', [SELECT Good_Times__c FROM WCF_Booking__c WHERE Id = :id].Good_Times__c);
        // One that is set waits for WCF again, once they have seen the time they are giving up.
        String was = WCF_Bookings.iso([SELECT Starts_At__c FROM WCF_Booking__c WHERE Id = :dogs].Starts_At__c);
        System.assertEquals('changed', again(one, dogs, null, MORNINGS, 409).get('error'));
        again(one, dogs, was, MORNINGS, 200);
        WCF_Booking__c b = [SELECT Status__c, Starts_At__c, Host_Key__c FROM WCF_Booking__c WHERE Id = :dogs];
        System.assertEquals(new List<Object>{ 'Asked', null, KEY1 }, new List<Object>{ b.Status__c, b.Starts_At__c, b.Host_Key__c });
        System.assertEquals(1, rows(cancel(one, id, 200), 'bookings').size());
        cancel(one, id, 200);
        System.assertEquals('changed', again(one, id, null, MORNINGS, 409).get('error'));
        Test.stopTest();
    }

    /** A kind that WCF switched off can't be asked for, but what was asked for stays and can be called off. */
    @IsTest static void aKindSwitchedOffKeepsWhatWasAskedFor() {
        Id one = who('One'), dog = kind('Dog talk'), id = booked(one, 'Dog talk', null);
        update new WCF_Booking_Kind__c(Id = dog, On__c = false);
        Test.startTest();
        System.assertEquals(1, rows(mine(one), 'bookings').size());
        cancel(one, id, 200);
        System.assertEquals('closed', ask(want(one, dog, MORNINGS), 409).get('error'));
        Test.stopTest();
    }

    @IsTest static void aWatchPhraseOnlyShowsTheWriterTheCrisisLines() {
        Id one = who('One'), dog = kind('Dog talk');
        Map<String, Object> worry = want(one, dog, MORNINGS);
        worry.put('note', 'Well, ' + WCF_Forum.config().phrases[0] + '.');
        Test.startTest();
        System.assertEquals(true, ask(worry, 200).get('support'), 'the writer sees the crisis lines');
        Test.stopTest();
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :one], 'and nothing else comes of it');
    }

    @IsTest static void eachTrackWorksItsOwn() {
        Id one = who('One'), two = who('Two'), res = booked(two, 'Resiliency call', null), vol = booked(one, 'Volunteer call', System.now().addDays(3)), lead = booked(two, 'Leadership talk', null);
        User community = WCF_AppTestRoles.onTrack('bkcom', 'WCF_Community_Track'), teacher = WCF_AppTestRoles.onTrack('bkfac', 'WCF_Facilitator_Track'), top = boss('bktop');
        Test.startTest();
        System.runAs(community) {
            System.assertEquals(new Set<Object>{ vol }, all(rows(look('list', 200), 'bookings'), 'id'));
            Map<String, Object> b = listed(vol);
            System.assertEquals(new List<Object>{ 'Ann ZZTEST One', '(555) 010-0111', 'community', 'Booked', KEY1 }, new List<Object>{ b.get('person'), b.get('phone'), b.get('track'), b.get('status'), b.get('host') });
            Map<String, Object> cal = look('calendar', 200);
            System.assertEquals(new Set<Object>{ 'booking' }, all(rows(cal, 'items'), 'source'));
            System.assertEquals(false, cal.get('admin'));
            staff('cancel', new Map<String, Object>{ 'id' => res, 'rev' => 'x' }, 404);
            System.assertEquals('changed', staff('cancel', new Map<String, Object>{ 'id' => vol, 'rev' => 'x' }, 409).get('error'));
            Map<String, Object> gone = staff('cancel', new Map<String, Object>{ 'id' => vol, 'rev' => b.get('rev') }, 200);
            System.assertEquals(new List<Object>{ 'cancelled', 'zz.bk.one@example.com' }, new List<Object>{ gone.get('tell'), gone.get('email') });
            System.assertEquals(null, staff('cancel', new Map<String, Object>{ 'id' => vol, 'rev' => b.get('rev') }, 200).get('email'), 'told once');
            System.assertEquals(new List<Object>{ 'community' }, rows(look('setup', 200), 'tracks'));
            staff('kind', kindForm('ZZTEST New call'), 403);
        }
        // They see that WCF called it off until its time has gone by.
        System.assertEquals('Cancelled', at(rows(mine(one), 'bookings'), 0).get('status'));
        System.runAs(teacher) {
            look('list', 403);
            look('calendar', 403);
            System.assertEquals(null, WCF_AppBookings.waiting());
        }
        System.runAs(top) {
            System.assert(all(rows(look('list', 200), 'bookings'), 'id').contains(lead), 'leadership has its own');
            call('GET', '/wcfapp/v1/bookings/calendar', new Map<String, String>{ 'from' => '2027-01-01', 'to' => '2027-06-01' }, null, 400);
            look('other', 404);
        }
        Test.stopTest();
    }

    /** One or several teams, and one or several kinds of people (Seth, Dec 31 2026: "Should be a checkbox selection so you can select multiple"). */
    @IsTest static void aCallForTwoTeams() {
        Id one = who('One'), two = who('Two'), shared = kind('Volunteer call');
        update new WCF_Booking_Kind__c(Id = shared, Track__c = 'resiliency;community', Who__c = 'handlers;supporters');
        Id id = booked(one, 'Volunteer call', null), dogs = booked(one, 'Dog talk', null);
        User res = WCF_AppTestRoles.onTrack('bktwo1', 'WCF_Resiliency_Track'), community = WCF_AppTestRoles.onTrack('bktwo2', 'WCF_Community_Track');
        WCF_AppStaff.reset();
        Test.startTest();
        System.assert(all(rows(mine(one), 'kinds'), 'name').contains('ZZTEST Volunteer call'), 'in no program');
        System.assert(!all(rows(mine(two), 'kinds'), 'name').contains('ZZTEST Volunteer call'), 'in a program, and without a dog');
        System.runAs(community) { System.assertEquals(new Set<Object>{ id }, all(rows(look('list', 200), 'bookings'), 'id')); }
        System.runAs(res) {
            System.assertEquals(new Set<Object>{ id }, all(rows(look('list', 200), 'bookings'), 'id'));
            System.assertEquals('resiliency;community', listed(id).get('track'));
            System.assertEquals(1, WCF_AppBookings.waiting().size());
            staff('set', setting(id, listed(id).get('rev'), soon(3, 10), KEY1, community.Id), 200);
            staff('cancel', new Map<String, Object>{ 'id' => dogs, 'rev' => 'x' }, 404);
        }
        Test.stopTest();
    }

    @IsTest static void staffSetTheTimeAndThePersonSeesWho() {
        Id one = who('One'), two = who('Two'), a = booked(one, 'Volunteer call', null), z = booked(two, 'Volunteer call', null);
        User community = WCF_AppTestRoles.onTrack('bkset1', 'WCF_Community_Track'), teacher = WCF_AppTestRoles.onTrack('bkset2', 'WCF_Facilitator_Track');
        WCF_AppStaff.reset();
        String morning = soon(3, 10), evening = soon(4, 19);
        Test.startTest();
        System.runAs(community) {
            Map<String, Object> w = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(WCF_AppBookings.waiting()[0]));
            System.assertEquals(new Set<String>{ 'id', 'contactId', 'who', 'kind', 'asked', 'startsAt', 'over', 'host', 'since' }, w.keySet(), 'never their note');
            System.assertEquals(new List<Object>{ true, false }, new List<Object>{ w.get('asked'), w.get('over') });
            Object rev = listed(a).get('rev');
            staff('set', setting(a, rev, '2020-01-06T14:00:00Z', KEY1, community.Id), 400);
            staff('set', setting(a, rev, morning, 'not a key', community.Id), 400);
            System.assertEquals('not_theirs', staff('set', setting(a, rev, morning, KEY1, teacher.Id), 409).get('error'), 'whoever only runs classes takes no calls');
            System.assertEquals('changed', staff('set', setting(a, 'old', morning, KEY1, community.Id), 409).get('error'));
            Map<String, Object> r = staff('set', setting(a, rev, morning, KEY1, community.Id), 200), b = (Map<String, Object>) r.get('booking');
            System.assertEquals(new List<Object>{ 'set', 'zz.bk.one@example.com', morning, 'Booked', KEY1 }, new List<Object>{ r.get('tell'), r.get('email'), b.get('startsAt'), b.get('status'), b.get('host') });
            System.assertEquals(null, staff('set', setting(a, rev, morning, KEY1, community.Id), 200).get('tell'), 'the same press again tells nobody twice');
            Object other = listed(z).get('rev');
            System.assertEquals('taken', staff('set', setting(z, other, morning, KEY1, community.Id), 409).get('error'), 'one call at a time for one person');
            staff('set', setting(z, other, morning, KEY2, community.Id), 200);
            r = staff('set', setting(a, b.get('rev'), evening, KEY1, community.Id), 200);
            System.assertEquals('moved', r.get('tell'));
            r = staff('set', setting(a, ((Map<String, Object>) r.get('booking')).get('rev'), evening, KEY2, community.Id), 200);
            System.assertEquals(null, r.get('tell'), 'someone else takes it at the same time: nothing for them to do');
            System.assertEquals(0, WCF_AppBookings.waiting().size(), 'nothing today');
            System.assertEquals('not_yet', staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Done' }, 409).get('error'));
        }
        Map<String, Object> seen = at(rows(mine(one), 'bookings'), 0);
        System.assertEquals(new List<Object>{ 'Booked', evening, KEY2, community.Id }, new List<Object>{ seen.get('status'), seen.get('startsAt'), seen.get('host'), seen.get('hostLogin') });
        Test.stopTest();
    }

    @IsTest static void aZoomCallNeedsALinkThatJoins() {
        Id id = booked(who('One'), 'Leadership talk', null);
        User top = boss('bkzoom');
        WCF_AppStaff.reset();
        Test.startTest();
        System.runAs(top) {
            Map<String, Object> f = setting(id, listed(id).get('rev'), soon(2, 9), KEY1, top.Id);
            System.assertEquals('bad_link', staff('set', f, 400).get('error'));
            f.put('link', 'https://us06web.zoom.us/s/12345678901');
            System.assertEquals('bad_link', staff('set', f, 400).get('error'), 'never one that starts it as the host');
            f.put('link', MEET);
            staff('set', f, 200);
        }
        System.assertEquals(MEET, at(rows(mine(who('One')), 'bookings'), 0).get('link'));
        Test.stopTest();
    }

    @IsTest static void staffSayHowItWent() {
        Id one = who('One'), a = booked(one, 'Volunteer call', System.now().addHours(-30)), talked = booked(who('Two'), 'Volunteer call', null);
        User community = WCF_AppTestRoles.onTrack('bksettle', 'WCF_Community_Track');
        Test.startTest();
        System.runAs(community) {
            System.assertEquals(2, WCF_AppBookings.waiting().size());
            staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Cancelled' }, 400);
            Map<String, Object> r = staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Missed' }, 200);
            System.assertEquals(null, r.get('email'), 'nobody is told how it was marked');
            System.assertEquals('changed', staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Done' }, 409).get('error'));
            staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Missed', 'status' => 'Done' }, 200);
            // They reached each other before a time was set.
            staff('settle', new Map<String, Object>{ 'id' => talked, 'was' => 'Asked', 'status' => 'Missed' }, 400);
            staff('settle', new Map<String, Object>{ 'id' => talked, 'was' => 'Asked', 'status' => 'Done' }, 200);
            System.assertEquals(0, WCF_AppBookings.waiting().size());
        }
        Test.stopTest();
        System.assertEquals(0, rows(mine(who('Two')), 'bookings').size());
    }

    @IsTest static void noTimeWorksAndTheyAskAgain() {
        Id one = who('One'), id = booked(one, 'Volunteer call', null);
        User community = WCF_AppTestRoles.onTrack('bknone', 'WCF_Community_Track');
        Test.startTest();
        System.runAs(community) {
            Map<String, Object> r = staff('cancel', new Map<String, Object>{ 'id' => id, 'rev' => listed(id).get('rev') }, 200);
            System.assertEquals('none', r.get('tell'));
        }
        Map<String, Object> b = at(rows(mine(one), 'bookings'), 0);
        System.assertEquals(new List<Object>{ 'Cancelled', null }, new List<Object>{ b.get('status'), b.get('startsAt') });
        System.assertEquals(new Set<Object>{ 'Asked' }, all(rows(ask(want(one, kind('Volunteer call'), MORNINGS), 200), 'bookings'), 'status'), 'the old answer is gone once they ask again');
        Test.stopTest();
    }

    @IsTest static void nobodyHasTheirOwn() {
        Id one = who('One'), two = who('Two'), theirs = booked(two, 'Volunteer call', null), others = booked(one, 'Volunteer call', null);
        User community = WCF_AppTestRoles.onTrack('bkown', 'WCF_Community_Track');
        update new Contact(Id = two, Email = community.Email);
        WCF_AppSafety.reset();
        Test.startTest();
        System.runAs(community) {
            Set<Object> seen = all(rows(look('list', 200), 'bookings'), 'id');
            System.assert(seen.contains(others) && !seen.contains(theirs), 'their own is not theirs to work');
            System.assertEquals(1, WCF_AppBookings.waiting().size());
            staff('cancel', new Map<String, Object>{ 'id' => theirs, 'rev' => 'x' }, 404);
        }
        Test.stopTest();
    }

    static Map<String, Object> kindForm(String name) {
        return new Map<String, Object>{ 'id' => null, 'rev' => null, 'name' => name, 'about' => 'A short talk.', 'track' => 'community', 'who' => 'everyone', 'how' => 'zoom', 'minutes' => 30, 'on' => true };
    }
    static Map<String, Object> named(Map<String, Object> setup, String name) {
        for (Object o : rows(setup, 'kinds')) if (((Map<String, Object>) o).get('name') == name) return (Map<String, Object>) o;
        return null;
    }

    @IsTest static void anAdminSetsWhatCanBeBooked() {
        User top = boss('bkset');
        Test.startTest();
        System.runAs(top) {
            Map<String, Object> f = kindForm('ZZTEST New call'), k = named(staff('kind', f, 200), 'ZZTEST New call');
            System.assertEquals(new List<Object>{ 'community', 'zoom', 30, true }, new List<Object>{ k.get('track'), k.get('how'), k.get('minutes'), k.get('on') });
            System.assertEquals('same_name', staff('kind', f, 409).get('error'));
            f.put('id', k.get('id'));
            f.put('rev', 'old');
            staff('kind', f, 200);   // the same again: saved already
            f.put('about', 'A longer talk.');
            System.assertEquals('changed', staff('kind', f, 409).get('error'));
            f.put('rev', k.get('rev'));
            System.assertEquals('A longer talk.', named(staff('kind', f, 200), 'ZZTEST New call').get('about'));
            f = kindForm('ZZTEST Odd');
            f.put('minutes', 25);
            staff('kind', f, 400);
        }
        Test.stopTest();
    }

    /** One or several of each, every one once. A team can join at any time, and leaves only when nobody waits and no time is set. */
    @IsTest static void itsTeamsAreOneOrSeveral() {
        User top = boss('bkteam');
        Test.startTest();
        System.runAs(top) {
            Map<String, Object> f = kindForm('ZZTEST New call');
            f.put('track', 'community;k9');
            f.put('who', 'supporters;handlers');
            Map<String, Object> k = named(staff('kind', f, 200), 'ZZTEST New call');
            System.assertEquals(new List<Object>{ 'k9;community', 'handlers;supporters' }, new List<Object>{ k.get('track'), k.get('who') });
            f.put('id', k.get('id'));
            f.put('rev', k.get('rev'));
            for (String bad : new List<String>{ 'k9;k9', 'k9;money', ';', '' }) { f.put('track', bad); staff('kind', f, 400); }
            f.put('track', 'k9');
            k = named(staff('kind', f, 200), 'ZZTEST New call');
            f.put('rev', k.get('rev'));
            booked(who('One'), 'New call', null);
            f.put('track', 'community');
            System.assertEquals('in_use', staff('kind', f, 409).get('error'));
            f.put('track', 'k9;leadership');
            staff('kind', f, 200);
        }
        Test.stopTest();
    }

    @IsTest static void staffCloseAStretchForTheirOwnTeam() {
        String from0 = soon(3, 9), to0 = soon(4, 9);
        booked(who('One'), 'Volunteer call', WCF_Bookings.moment(from0));
        Map<String, Object> c = new Map<String, Object>{ 'startsAt' => from0, 'endsAt' => to0, 'track' => 'community', 'reason' => 'Away' };
        User community = WCF_AppTestRoles.onTrack('bkclose', 'WCF_Community_Track');
        Test.startTest();
        System.runAs(community) {
            System.assertEquals(1, staff('close', c, 200).get('booked'), 'what was booked stays, and staff are told');
            List<Object> closed = rows(staff('close', c, 200), 'closed');
            System.assertEquals(1, closed.size(), 'the same stretch once');
            c.put('track', null);
            staff('close', c, 403);
            c.put('track', 'k9');
            staff('close', c, 403);
            c.put('track', 'community');
            c.put('endsAt', from0);
            staff('close', c, 400);
            System.assert(all(rows(look('calendar', 200), 'items'), 'source').contains('closed'));
            Map<String, Object> one = new Map<String, Object>{ 'id' => at(closed, 0).get('id') };
            System.assertEquals(0, rows(staff('reopen', one, 200), 'closed').size());
            staff('reopen', one, 200);
        }
        Test.stopTest();
    }

    static WCF_Staff_Meeting__c meeting(String title, Date day, Boolean all) {
        return new WCF_Staff_Meeting__c(Title__c = title, First_Day__c = day, Start_Minute__c = 600, Minutes__c = 30, Repeats__c = 'week', Everyone__c = all, Notes__c = 'Bring a pen', Link__c = MEET, Host_Key__c = KEY1, Host_Login__c = UserInfo.getUserId(), People__c = KEY2 + ' ' + UserInfo.getUserId() + ' -');
    }
    @IsTest static void googleGetsWhatAndWhenNeverWho() {
        Id one = who('One');
        Date day = WCF_Fitness.today().addDays(5);
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Event').getRecordTypeId();
        insert new List<Campaign>{ new Campaign(Name = 'Zz Shown Picnic', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Show'),
            new Campaign(Name = 'Zz Quiet Evening', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Private'),
            new Campaign(Name = 'Zz Unsorted Evening', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day) };
        insert new Cohort__c(Name = 'ZZTEST Calendar Class', Status__c = 'Planned', Start_Date__c = day, Session_1_Date__c = day, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Capacity__c = 12);
        insert new WCF_Training_Session__c(Handler__c = one, Status__c = WCF_AppTrainingSessions.SCHEDULED, Starts_At__c = WCF_Bookings.et(day, 600), Minutes__c = 30);
        update new WCF_Booking__c(Id = booked(one, 'Dog talk', WCF_Bookings.et(day, 540)), Note__c = 'Something of mine', Link__c = MEET);
        booked(who('Two'), 'Volunteer call', null);
        insert new List<WCF_Staff_Meeting__c>{ meeting('ZZTEST Whole team', day, true), meeting('ZZTEST Two of us', day, false) };
        insert new WCF_Booking_Closed__c(Starts_At__c = WCF_Bookings.et(day.addDays(1), 0), Ends_At__c = WCF_Bookings.et(day.addDays(2), 0), Reason__c = 'A reason');
        User top = boss('bkcal');
        Test.startTest();
        Map<String, Object> g = call('GET', '/wcfmemberbookings/v1/google', null, null, 200);
        System.assertEquals(new Set<Object>{ 'Booked: ZZTEST Dog talk', 'One-on-one training session', 'No bookings', 'Class: ZZTEST Calendar Class, week 1', 'Zz Shown Picnic' }, all(rows(g, 'items'), 'title'));
        System.assertEquals(new Set<Object>{ 'ZZTEST Whole team' }, all(rows(g, 'meetings'), 'title'), 'only meetings of everyone');
        String said = JSON.serialize(g);
        for (String no : new List<String>{ 'ZZTEST One', 'Something of mine', 'A reason', 'zoom.us', 'example.com', 'Quiet', 'Bring a pen', KEY1, one }) System.assert(!said.contains(no), 'never ' + no);
        for (Object o : rows(g, 'items')) if (((Map<String, Object>) o).get('source') == 'class') System.assertEquals(WCF_Bookings.iso(WCF_Bookings.et(day, 1140)), ((Map<String, Object>) o).get('startsAt'));
        System.runAs(top) {
            Set<Object> sources = all(rows(look('calendar', 200), 'items'), 'source');
            System.assert(sources.containsAll(new Set<Object>{ 'booking', 'closed', 'class', 'event' }), String.valueOf(sources));
            System.assert(!JSON.serialize(look('calendar', 200)).contains('Quiet'));
        }
        Test.stopTest();
    }

    @IsTest static void aReminderGoesOutOnce() {
        Id one = who('One'), due1 = booked(one, 'Volunteer call', System.now().addHours(20)), fresh = booked(who('Two'), 'Volunteer call', System.now().addHours(20));
        booked(one, 'Dog talk', System.now().addHours(50));
        booked(one, 'Leadership talk', null);
        update new WCF_Booking__c(Id = fresh, Set_On__c = System.now().addHours(-1));
        Map<String, Object> none = new Map<String, Object>();
        List<Object> due = rows(call('POST', '/wcfmemberbookings/v1/remind', null, none, 200), 'reminders');
        System.assertEquals(1, due.size(), 'not one that was set an hour ago, and not one that is days away');
        System.assertEquals(new Set<String>{ 'email', 'startsAt', 'how' }, at(due, 0).keySet());
        System.assertEquals('zz.bk.one@example.com', at(due, 0).get('email'));
        System.assertEquals(0, rows(call('POST', '/wcfmemberbookings/v1/remind', null, none, 200), 'reminders').size());
        update new Contact(Id = one, HasOptedOutOfEmail = true);
        System.assertEquals(null, WCF_Bookings.mailbox(one));
    }
}
