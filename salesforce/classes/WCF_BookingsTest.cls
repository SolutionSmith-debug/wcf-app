/** Booking a time with WCF: only open times, one person to a time, only a person's own bookings, and each track its own in the Team Room. */
@IsTest
private class WCF_BookingsTest {
    static Integer pressed = 0;
    static final String MEET = 'https://us06web.zoom.us/j/12345678901?pwd=abc.1';

    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One', Email = 'zz.bk.one@example.com', MobilePhone = '(555) 010-0111'),
            new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two', Email = 'zz.bk.two@example.com', Phone = '555-010-0122', Interest_Date__c = Date.today()), new Contact(FirstName = 'Cy', LastName = 'ZZTEST None') };
        insert new List<WCF_Booking_Kind__c>{ kindOf('ZZTEST Resiliency call', 'resiliency', 'program', 'phone'), kindOf('ZZTEST Volunteer call', 'community', 'everyone', 'phone'),
            kindOf('ZZTEST Dog talk', 'k9', 'everyone', 'zoom'), kindOf('ZZTEST Leadership talk', 'leadership', 'everyone', 'zoom') };
    }
    static WCF_Booking_Kind__c kindOf(String name, String track, String who, String how) {
        return new WCF_Booking_Kind__c(Name = name, Track__c = track, Who__c = who, How__c = how, Link__c = how == 'zoom' ? MEET : null, Minutes__c = 30, Notice_Hours__c = 24, Days_Ahead__c = 14, On__c = true,
            Hours__c = 'Mon 09:00-12:00; Tue 09:00-12:00; Wed 09:00-12:00; Thu 09:00-12:00; Fri 09:00-12:00; Sat 09:00-12:00; Sun 09:00-12:00');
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
    static List<Object> times(Id c, Id k, String moving) {
        Map<String, String> q = new Map<String, String>{ 'contact' => c, 'kind' => k };
        if (moving != null) q.put('moving', moving);
        return (List<Object>) call('GET', '/wcfmemberbookings/v1/times', q, null, 200).get('times');
    }
    static Map<String, Object> want(Id c, Id k, Object at) {
        return new Map<String, Object>{ 'contact' => c, 'kind' => k, 'startsAt' => at, 'note' => null, 'saveKey' => 'zztest-booking-key-' + String.valueOf(pressed++).leftPad(4, '0') };
    }
    static Map<String, Object> book(Map<String, Object> b, Integer expected) { return call('POST', '/wcfmemberbookings/v1/book', null, b, expected); }
    /** One that is already there, without the page's steps: a test holds about four bookings made the whole way before Salesforce's limit. */
    static Id booked(Id cid, String name, Datetime at) {
        WCF_Booking__c b = new WCF_Booking__c(Contact__c = cid, Kind__c = kind(name), Starts_At__c = at, Minutes__c = 30, Status__c = 'Booked');
        insert b;
        return b.Id;
    }
    static Map<String, Object> member(String step, Id c, Object id, Object at, Integer expected) {
        Map<String, Object> b = new Map<String, Object>{ 'contact' => c, 'id' => id };
        if (at != null) b.put('startsAt', at);
        return call('POST', '/wcfmemberbookings/v1/' + step, null, b, expected);
    }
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

    @IsTest static void everyoneSeesWhatTheyCanBook() {
        Id one = who('One'), two = who('Two'), volunteer = kind('Volunteer call'), res = kind('Resiliency call');
        Test.startTest();
        Map<String, Object> m = mine(one);
        System.assertEquals(one, m.get('contactId'));
        System.assertEquals(new Set<Object>{ 'ZZTEST Volunteer call', 'ZZTEST Dog talk', 'ZZTEST Leadership talk' }, all(rows(m, 'kinds'), 'name'), 'nothing about the program for someone who is not in it');
        System.assertEquals(4, rows(mine(two), 'kinds').size());
        call('GET', '/wcfmemberbookings/v1/times', new Map<String, String>{ 'contact' => one, 'kind' => res }, null, 409);
        List<Object> open = times(one, volunteer, null);
        System.assert(open.size() >= 70 && open.size() <= 90, 'about two weeks of mornings, six a day: ' + open.size());
        Test.stopTest();
    }

    @IsTest static void aMemberBooksAnOpenTime() {
        Id one = who('One'), volunteer = kind('Volunteer call');
        List<Object> open = times(one, volunteer, null);
        Map<String, Object> press = want(one, volunteer, open[0]);
        press.put('note', 'After I park, please.');
        Test.startTest();
        WCF_Bookings.programs.clear();   // as a real request starts
        Integer before = Limits.getQueries();
        Map<String, Object> r = book(press, 200), b = at(rows(r, 'bookings'), 0);
        Integer used = Limits.getQueries() - before;
        System.assert(used <= 30, 'one booking is far from the limit of 100 queries: ' + used);
        System.assertEquals(b.get('id'), r.get('saved'));
        System.assertEquals('zz.bk.one@example.com', r.get('email'));
        System.assertEquals(false, r.get('support'));
        System.assertEquals(new List<Object>{ open[0], 30, 'phone', false, 'After I park, please.', null }, new List<Object>{ b.get('startsAt'), b.get('minutes'), b.get('how'), b.get('off'), b.get('note'), b.get('link') });
        System.assertEquals(1, rows(book(press, 200), 'bookings').size(), 'the same press books once');
        Test.stopTest();
    }

    @IsTest static void onlyAnOpenTimeIsBooked() {
        Id one = who('One'), two = who('Two'), none = who('None'), volunteer = kind('Volunteer call');
        List<Object> open = times(one, volunteer, null);
        book(want(one, volunteer, open[0]), 200);
        Test.startTest();
        System.assertEquals('taken', book(want(two, volunteer, open[0]), 409).get('error'));
        System.assertEquals('already', book(want(one, volunteer, open[1]), 409).get('error'));
        System.assertEquals('taken', book(want(two, volunteer, '2020-01-06T14:00:00Z'), 409).get('error'), 'only a time that is open');
        System.assertEquals('no_phone', book(want(none, volunteer, open[2]), 409).get('error'));
        Test.stopTest();
    }

    @IsTest static void aBookedTimeIsTakenForItsTeamOnly() {
        Id one = who('One'), two = who('Two'), volunteer = kind('Volunteer call'), dog = kind('Dog talk');
        List<Object> open = times(one, volunteer, null);
        Object id = book(want(one, volunteer, open[0]), 200).get('saved');
        Test.startTest();
        System.assert(!new Set<Object>(times(two, volunteer, null)).contains(open[0]));
        System.assert(new Set<Object>(times(two, dog, null)).contains(open[0]), 'another team can take it');
        System.assert(new Set<Object>(times(one, volunteer, (String) id)).contains(open[0]), 'its own time does not stand in its way');
        Test.stopTest();
    }

    @IsTest static void someoneElsesLooksLikeOneThatIsNotThere() {
        Id one = who('One'), two = who('Two'), volunteer = kind('Volunteer call');
        List<Object> open = times(one, volunteer, null);
        Object id = book(want(one, volunteer, open[0]), 200).get('saved');
        Test.startTest();
        call('GET', '/wcfmemberbookings/v1/times', new Map<String, String>{ 'contact' => two, 'kind' => volunteer, 'moving' => (String) id }, null, 404);
        member('move', two, id, open[3], 404);
        member('cancel', two, id, null, 404);
        System.assertEquals(0, rows(mine(two), 'bookings').size());
        Test.stopTest();
        WCF_Booking__c b = [SELECT Contact__c, Starts_At__c, Status__c FROM WCF_Booking__c];
        System.assertEquals(new List<Object>{ one, open[0], 'Booked' }, new List<Object>{ b.Contact__c, WCF_Bookings.iso(b.Starts_At__c), b.Status__c });
    }

    @IsTest static void theirOwnIsMovedAndCalledOff() {
        Id one = who('One'), two = who('Two'), volunteer = kind('Volunteer call');
        List<Object> open = times(one, volunteer, null);
        Object id = book(want(one, volunteer, open[0]), 200).get('saved');
        Test.startTest();
        System.assertEquals(open[3], at(rows(member('move', one, id, open[3], 200), 'bookings'), 0).get('startsAt'));
        member('move', one, id, open[3], 200);
        System.assertEquals('ZZTEST One', [SELECT Contact__r.LastName FROM WCF_Booking__c].Contact__r.LastName);
        System.assertEquals(0, rows(member('cancel', one, id, null, 200), 'bookings').size());
        member('cancel', one, id, null, 200);
        System.assertEquals('changed', member('move', one, id, open[4], 409).get('error'));
        System.assert(new Set<Object>(times(two, volunteer, null)).contains(open[3]), 'open again');
        Test.stopTest();
    }

    @IsTest static void threeAtOnceAndNothingOddIsTaken() {
        Id one = who('One'), dog = kind('Dog talk'), volunteer = kind('Volunteer call');
        WCF_Bookings.openMax = 1;
        List<Object> open = times(one, dog, null);
        System.assertEquals(MEET, at(rows(book(want(one, dog, open[0]), 200), 'bookings'), 0).get('link'));
        Test.startTest();
        System.assertEquals('enough', book(want(one, volunteer, open[0]), 409).get('error'));
        Map<String, Object> bad = want(one, dog, 'tomorrow');
        book(bad, 400);
        bad = want(one, dog, open[1]);
        bad.put('saveKey', null);
        book(bad, 400);
        bad = want(one, dog, open[1]);
        bad.put('note', 'x'.repeat(501));
        book(bad, 400);
        book(want(null, dog, open[1]), 400);
        call('GET', '/wcfmemberbookings/v1/mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberbookings/v1/other', new Map<String, String>{ 'contact' => one }, null, 404);
        call('POST', '/wcfmemberbookings/v1/other', null, new Map<String, Object>(), 404);
        Test.stopTest();
    }

    /** A kind that WCF switched off can't be booked or moved into, but what was booked stays and can be called off. */
    @IsTest static void aKindSwitchedOffKeepsWhatWasBooked() {
        Id one = who('One'), dog = kind('Dog talk');
        List<Object> open = times(one, dog, null);
        Object id = book(want(one, dog, open[0]), 200).get('saved');
        update new WCF_Booking_Kind__c(Id = dog, On__c = false);
        Test.startTest();
        System.assertEquals('closed', member('move', one, id, open[1], 409).get('error'));
        System.assertEquals(1, rows(mine(one), 'bookings').size());
        member('cancel', one, id, null, 200);
        System.assertEquals('closed', book(want(one, dog, open[1]), 409).get('error'));
        Test.stopTest();
    }

    @IsTest static void aWatchPhraseOnlyShowsTheWriterTheCrisisLines() {
        Id one = who('One'), dog = kind('Dog talk');
        List<Object> open = times(one, dog, null);
        WCF_Forum.Config c = WCF_Forum.config();
        Map<String, Object> worry = want(one, dog, open[2]);
        worry.put('note', 'Well, ' + c.phrases[0] + '.');
        Test.startTest();
        System.assertEquals(true, book(worry, 200).get('support'), 'the writer sees the crisis lines');
        Test.stopTest();
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :one], 'and nothing else comes of it');
    }

    @IsTest static void eachTrackWorksItsOwn() {
        Id one = who('One'), two = who('Two');
        List<Object> open = times(two, kind('Resiliency call'), null);
        Object res = book(want(two, kind('Resiliency call'), open[1]), 200).get('saved'), vol = booked(one, 'Volunteer call', WCF_Bookings.moment(open[0])), lead = booked(two, 'Leadership talk', WCF_Bookings.moment(open[2]));
        User community = WCF_AppTestRoles.onTrack('bkcom', 'WCF_Community_Track'), teacher = WCF_AppTestRoles.onTrack('bkfac', 'WCF_Facilitator_Track'), top = boss('bktop');
        Test.startTest();
        System.runAs(community) {
            System.assertEquals(new Set<Object>{ vol }, all(rows(look('list', 200), 'bookings'), 'id'));
            Map<String, Object> b = at(rows(look('list', 200), 'bookings'), 0);
            System.assertEquals(new List<Object>{ 'Ann ZZTEST One', '(555) 010-0111', 'community', 'Booked' }, new List<Object>{ b.get('person'), b.get('phone'), b.get('track'), b.get('status') });
            Map<String, Object> cal = look('calendar', 200);
            System.assertEquals(new Set<Object>{ 'booking' }, all(rows(cal, 'items'), 'source'));
            System.assertEquals(false, cal.get('admin'));
            staff('cancel', new Map<String, Object>{ 'id' => res }, 404);
            Map<String, Object> gone = staff('cancel', new Map<String, Object>{ 'id' => vol }, 200);
            System.assertEquals('zz.bk.one@example.com', gone.get('email'));
            System.assertEquals(null, staff('cancel', new Map<String, Object>{ 'id' => vol }, 200).get('email'), 'told once');
            System.assertEquals(new List<Object>{ 'community' }, rows(look('setup', 200), 'tracks'));
            staff('kind', kindForm('ZZTEST New call'), 403);
        }
        // They see that WCF called it off until its time has gone by.
        System.assertEquals(true, at(rows(mine(one), 'bookings'), 0).get('off'));
        System.runAs(teacher) {
            look('list', 403);
            look('calendar', 403);
            System.assertEquals(null, WCF_AppBookings.waiting());
        }
        System.runAs(top) {
            Set<Object> seen = all(rows(look('list', 200), 'bookings'), 'id');
            System.assert(seen.contains(lead), 'leadership has its own');
            call('GET', '/wcfapp/v1/bookings/calendar', new Map<String, String>{ 'from' => '2027-01-01', 'to' => '2027-06-01' }, null, 400);
            look('other', 404);
        }
        Test.stopTest();
    }

    @IsTest static void staffMoveABooking() {
        Id one = who('One'), two = who('Two'), vol = kind('Volunteer call');
        List<Object> open = times(one, vol, null);
        Object a = book(want(one, vol, open[0]), 200).get('saved');
        book(want(two, vol, open[1]), 200);
        User community = WCF_AppTestRoles.onTrack('bkmove', 'WCF_Community_Track');
        String evening = WCF_Bookings.iso(WCF_Bookings.et(WCF_Fitness.today().addDays(3), 19 * 60));
        Test.startTest();
        System.runAs(community) {
            System.assertEquals('taken', staff('move', new Map<String, Object>{ 'id' => a, 'was' => open[0], 'startsAt' => open[1] }, 409).get('error'));
            System.assertEquals('changed', staff('move', new Map<String, Object>{ 'id' => a, 'was' => open[4], 'startsAt' => evening }, 409).get('error'));
            staff('move', new Map<String, Object>{ 'id' => a, 'was' => open[0], 'startsAt' => '2020-01-06T14:00:00Z' }, 400);
            Map<String, Object> r = staff('move', new Map<String, Object>{ 'id' => a, 'was' => open[0], 'startsAt' => evening }, 200);
            System.assertEquals(evening, ((Map<String, Object>) r.get('booking')).get('startsAt'), 'staff may go outside the open hours');
            System.assertEquals('zz.bk.one@example.com', r.get('email'));
            System.assertEquals(0, WCF_AppBookings.waiting().size(), 'nothing today');
            System.assertEquals('not_yet', staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Done' }, 409).get('error'));
        }
        System.assertEquals(evening, at(rows(mine(one), 'bookings'), 0).get('startsAt'));
        Test.stopTest();
    }

    @IsTest static void staffSayHowItWent() {
        Id a = booked(who('One'), 'Volunteer call', System.now().addHours(-30));
        User community = WCF_AppTestRoles.onTrack('bksettle', 'WCF_Community_Track');
        Test.startTest();
        System.runAs(community) {
            Map<String, Object> w = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(WCF_AppBookings.waiting()[0]));
            System.assertEquals(new Set<String>{ 'id', 'contactId', 'who', 'kind', 'startsAt', 'over' }, w.keySet(), 'never their note');
            System.assertEquals(true, w.get('over'));
            staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Cancelled' }, 400);
            Map<String, Object> r = staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Missed' }, 200);
            System.assertEquals(null, r.get('email'), 'nobody is told how it was marked');
            System.assertEquals('changed', staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Booked', 'status' => 'Done' }, 409).get('error'));
            staff('settle', new Map<String, Object>{ 'id' => a, 'was' => 'Missed', 'status' => 'Done' }, 200);
            System.assertEquals(0, WCF_AppBookings.waiting().size());
        }
        Test.stopTest();
    }

    @IsTest static void nobodyHasTheirOwn() {
        Id one = who('One'), two = who('Two'), theirs = booked(two, 'Volunteer call', System.now().addDays(2)), others = booked(one, 'Volunteer call', System.now().addDays(3));
        User community = WCF_AppTestRoles.onTrack('bkown', 'WCF_Community_Track');
        update new Contact(Id = two, Email = community.Email);
        WCF_AppSafety.reset();
        Test.startTest();
        System.runAs(community) {
            Set<Object> seen = all(rows(look('list', 200), 'bookings'), 'id');
            System.assert(seen.contains(others) && !seen.contains(theirs), 'their own booking is not theirs to work');
            staff('cancel', new Map<String, Object>{ 'id' => theirs }, 404);
        }
        Test.stopTest();
    }

    static Map<String, Object> kindForm(String name) {
        return new Map<String, Object>{ 'id' => null, 'rev' => null, 'name' => name, 'about' => 'A short talk.', 'track' => 'community', 'who' => 'everyone', 'how' => 'zoom', 'link' => MEET, 'minutes' => 30,
            'hours' => new List<Object>{ new Map<String, Object>{ 'day' => 2, 'from' => '10:00', 'to' => '12:00' } }, 'notice' => 24, 'ahead' => 14, 'on' => true };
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
            System.assertEquals(new List<Object>{ 'community', 'zoom', 30, 24, 14, true }, new List<Object>{ k.get('track'), k.get('how'), k.get('minutes'), k.get('notice'), k.get('ahead'), k.get('on') });
            System.assertEquals('10:00', at((List<Object>) k.get('hours'), 0).get('from'));
            System.assertEquals('same_name', staff('kind', f, 409).get('error'));
            f.put('id', k.get('id'));
            f.put('rev', 'old');
            staff('kind', f, 200);   // the same again: saved already
            f.put('about', 'A longer talk.');
            System.assertEquals('changed', staff('kind', f, 409).get('error'));
            f.put('rev', k.get('rev'));
            System.assertEquals('A longer talk.', named(staff('kind', f, 200), 'ZZTEST New call').get('about'));
            f.put('rev', named(look('setup', 200), 'ZZTEST New call').get('rev'));
            f.put('track', 'k9');
            staff('kind', f, 400);
            f = kindForm('ZZTEST Odd');
            f.put('link', 'https://example.com/j/1');
            System.assertEquals('bad_link', staff('kind', f, 400).get('error'));
            f = kindForm('ZZTEST Odd');
            f.put('hours', new List<Object>{ new Map<String, Object>{ 'day' => 2, 'from' => '10:00', 'to' => '12:00' }, new Map<String, Object>{ 'day' => 2, 'from' => '11:00', 'to' => '13:00' } });
            System.assertEquals('bad_hours', staff('kind', f, 400).get('error'));
            f.put('hours', new List<Object>());
            System.assertEquals('bad_hours', staff('kind', f, 400).get('error'), 'one that is on needs hours');
        }
        Test.stopTest();
    }

    @IsTest static void staffCloseAStretchForTheirOwnTeam() {
        Id one = who('One'), vol = kind('Volunteer call');
        List<Object> open = times(one, vol, null);
        Datetime a = WCF_Bookings.moment(open[0]);
        booked(one, 'Volunteer call', a);
        Map<String, Object> c = new Map<String, Object>{ 'startsAt' => open[0], 'endsAt' => WCF_Bookings.iso(a.addDays(1)), 'track' => 'community', 'reason' => 'Away' };
        User community = WCF_AppTestRoles.onTrack('bkclose', 'WCF_Community_Track');
        Test.startTest();
        System.runAs(community) {
            System.assertEquals(1, staff('close', c, 200).get('booked'), 'what was booked stays, and staff are told');
            System.assertEquals(1, rows(staff('close', c, 200), 'closed').size(), 'the same stretch once');
            c.put('track', null);
            staff('close', c, 403);
            c.put('track', 'k9');
            staff('close', c, 403);
            c.put('track', 'community');
            c.put('endsAt', open[0]);
            staff('close', c, 400);
            System.assert(all(rows(look('calendar', 200), 'items'), 'source').contains('closed'));
        }
        Test.stopTest();
    }

    @IsTest static void aClosedTimeTakesTimesAway() {
        Id one = who('One'), vol = kind('Volunteer call'), dog = kind('Dog talk');
        List<Object> open = times(one, vol, null);
        Datetime a = WCF_Bookings.moment(open[0]);
        booked(one, 'Volunteer call', a);
        WCF_Booking_Closed__c c = new WCF_Booking_Closed__c(Starts_At__c = a, Ends_At__c = a.addDays(1), Track__c = 'community', Reason__c = 'Away');
        insert c;
        User community = WCF_AppTestRoles.onTrack('bkopen', 'WCF_Community_Track');
        Test.startTest();
        System.assert(!new Set<Object>(times(one, vol, null)).contains(open[1]));
        System.assert(new Set<Object>(times(one, dog, null)).contains(open[1]), 'the other teams are open');
        System.assertEquals(1, rows(mine(one), 'bookings').size());
        System.runAs(community) {
            System.assertEquals(0, rows(staff('reopen', new Map<String, Object>{ 'id' => c.Id }, 200), 'closed').size());
            staff('reopen', new Map<String, Object>{ 'id' => c.Id }, 200);
        }
        System.assert(new Set<Object>(times(one, vol, null)).contains(open[1]));
        Test.stopTest();
    }

    @IsTest static void googleGetsWhatAndWhenNeverWho() {
        Id one = who('One'), dog = kind('Dog talk');
        Date day = WCF_Fitness.today().addDays(5);
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Event').getRecordTypeId();
        insert new List<Campaign>{ new Campaign(Name = 'Zz Shown Picnic', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Show'),
            new Campaign(Name = 'Zz Quiet Evening', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Private'),
            new Campaign(Name = 'Zz Unsorted Evening', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day) };
        insert new Cohort__c(Name = 'ZZTEST Calendar Class', Status__c = 'Planned', Start_Date__c = day, Session_1_Date__c = day, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Capacity__c = 12);
        insert new WCF_Training_Session__c(Handler__c = one, Status__c = WCF_AppTrainingSessions.SCHEDULED, Starts_At__c = WCF_Bookings.et(day, 600), Minutes__c = 30);
        List<Object> open = times(one, dog, null);
        for (Object t : open) System.assertNotEquals(WCF_Bookings.iso(WCF_Bookings.et(day, 600)), t, 'a training session takes the service dog team');
        Map<String, Object> press = want(one, dog, open[0]);
        press.put('note', 'Something of mine');
        book(press, 200);
        insert new WCF_Booking_Closed__c(Starts_At__c = WCF_Bookings.et(day.addDays(1), 0), Ends_At__c = WCF_Bookings.et(day.addDays(2), 0), Reason__c = 'A reason');
        User top = boss('bkcal');
        Test.startTest();
        Map<String, Object> g = call('GET', '/wcfmemberbookings/v1/google', null, null, 200);
        System.assertEquals(new Set<Object>{ 'Booked: ZZTEST Dog talk', 'One-on-one training session', 'No bookings', 'Class: ZZTEST Calendar Class, week 1', 'Zz Shown Picnic' }, all(rows(g, 'items'), 'title'));
        String said = JSON.serialize(g);
        for (String no : new List<String>{ 'ZZTEST One', 'Something of mine', 'A reason', 'zoom.us', 'example.com', 'Quiet', one }) System.assert(!said.contains(no), 'never ' + no);
        for (Object o : rows(g, 'items')) if (((Map<String, Object>) o).get('source') == 'class') System.assertEquals(WCF_Bookings.iso(WCF_Bookings.et(day, 1140)), ((Map<String, Object>) o).get('startsAt'));
        System.runAs(top) {
            Set<Object> sources = all(rows(look('calendar', 200), 'items'), 'source');
            System.assert(sources.containsAll(new Set<Object>{ 'booking', 'closed', 'class', 'event' }), String.valueOf(sources));
            System.assert(!JSON.serialize(look('calendar', 200)).contains('Quiet'));
        }
        Test.stopTest();
    }

    @IsTest static void aReminderGoesOutOnce() {
        Id one = who('One'), two = who('Two'), vol = kind('Volunteer call');
        List<WCF_Booking__c> bs = new List<WCF_Booking__c>();
        for (Id c : new List<Id>{ one, two }) bs.add(new WCF_Booking__c(Contact__c = c, Kind__c = vol, Starts_At__c = System.now().addHours(20), Minutes__c = 30, Status__c = 'Booked'));
        bs.add(new WCF_Booking__c(Contact__c = one, Kind__c = vol, Starts_At__c = System.now().addHours(50), Minutes__c = 30, Status__c = 'Booked'));
        insert bs;
        Test.setCreatedDate(bs[0].Id, System.now().addDays(-3));
        Map<String, Object> none = new Map<String, Object>();
        List<Object> due = rows(call('POST', '/wcfmemberbookings/v1/remind', null, none, 200), 'reminders');
        System.assertEquals(1, due.size(), 'not one booked only today, and not one that is days away');
        System.assertEquals(new Set<String>{ 'email', 'startsAt', 'how' }, at(due, 0).keySet());
        System.assertEquals('zz.bk.one@example.com', at(due, 0).get('email'));
        System.assertEquals(0, rows(call('POST', '/wcfmemberbookings/v1/remind', null, none, 200), 'reminders').size());
        update new Contact(Id = one, HasOptedOutOfEmail = true);
        System.assertEquals(null, WCF_Bookings.mailbox(one));
    }
}
