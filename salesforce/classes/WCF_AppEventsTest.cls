@IsTest
private class WCF_AppEventsTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' };

    @TestSetup
    static void data() {
        Id rt = [SELECT Id FROM RecordType WHERE SobjectType = 'Campaign' AND DeveloperName = :WCF_AppEvents.RT LIMIT 1].Id;
        Date d0 = WCF_AppEvents.todayEt();
        Campaign now = new Campaign(Name = 'ZZTEST Pantry Today', RecordTypeId = rt, StartDate = d0, EndDate = d0, IsActive = true);
        Campaign later = new Campaign(Name = 'ZZTEST Pantry Later', RecordTypeId = rt, StartDate = d0.addDays(10), EndDate = d0.addDays(10), IsActive = true);
        Campaign other = new Campaign(Name = 'ZZTEST Not Volunteers', StartDate = d0, IsActive = true);
        insert new List<Campaign>{ now, later, other };
        statuses(new List<Campaign>{ now, later });
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'ZZTESTVolOne', Email = 'ava.zztestvol@example.org',
                GW_Volunteers__Volunteer_Skills__c = 'Event Planning;Grant Writing', GW_Volunteers__Volunteer_Availability__c = 'Weekends'),
            new Contact(FirstName = 'Ben', LastName = 'ZZTESTVolTwo', GW_Volunteers__Volunteer_Skills__c = 'Event Planning',
                GW_Volunteers__Volunteer_Availability__c = 'Weekdays'),
            new Contact(FirstName = 'Cal', LastName = 'ZZTESTVolThree', GW_Volunteers__Volunteer_Status__c = 'Inactive',
                GW_Volunteers__Volunteer_Skills__c = 'Event Planning')
        };
        insert cs;
        insert new List<CampaignMember>{
            new CampaignMember(CampaignId = now.Id, ContactId = cs[0].Id, Status = WCF_AppEvents.SIGNED),
            new CampaignMember(CampaignId = now.Id, ContactId = cs[1].Id, Status = WCF_AppEvents.SIGNED),
            new CampaignMember(CampaignId = later.Id, ContactId = cs[0].Id, Status = WCF_AppEvents.SIGNED)
        };
    }

    /** V4S normally adds these member statuses itself; make sure the test campaigns have them either way. */
    static void statuses(List<Campaign> cs) {
        Set<String> have = new Set<String>();
        for (CampaignMemberStatus s : [SELECT CampaignId, Label FROM CampaignMemberStatus WHERE CampaignId IN :cs]) have.add(s.CampaignId + s.Label);
        List<CampaignMemberStatus> add = new List<CampaignMemberStatus>();
        Integer n = 60;
        for (Campaign c : cs) for (String l : new List<String>{ WCF_AppEvents.SIGNED, WCF_AppEvents.DONE })
            if (!have.contains(c.Id + l)) add.add(new CampaignMemberStatus(CampaignId = c.Id, Label = l, SortOrder = n++, HasResponded = true));
        if (!add.isEmpty()) insert add;
    }

    /** JSON numbers come back as Integer or Decimal: compare them as Decimals. */
    static Decimal num(Object o) { return o == null ? null : Decimal.valueOf(String.valueOf(o)); }

    static User staff() { return WCF_AppTestRoles.staff('Vol', PERMS); }
    static Id ev(String name) { return [SELECT Id FROM Campaign WHERE Name = :name LIMIT 1].Id; }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfevents/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppEvents.doGet(); else WCF_AppEvents.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }

    static Map<String, Object> person(Map<String, Object> detail, Id contactId) {
        for (Object o : (List<Object>) detail.get('people')) {
            Map<String, Object> r = (Map<String, Object>) o;
            if (r.get('contactId') == String.valueOf(contactId)) return r;
        }
        return null;
    }

    @IsTest static void listsVolunteerEventsWithTheirCounts() {
        System.runAs(staff()) {
            Map<String, Object> o = call('GET', 'events', null, null, 200);
            Map<String, Map<String, Object>> byName = new Map<String, Map<String, Object>>();
            for (Object e : (List<Object>) o.get('events')) byName.put((String) ((Map<String, Object>) e).get('name'), (Map<String, Object>) e);
            System.assert(!byName.containsKey('ZZTEST Not Volunteers'), 'only volunteer events');
            Map<String, Object> t = byName.get('ZZTEST Pantry Today');
            System.assertEquals(2, t.get('signedUp'));
            System.assertEquals(0, t.get('checkedIn'));
            System.assertEquals(true, t.get('open'));
            System.assertEquals(false, byName.get('ZZTEST Pantry Later').get('open'));

            Map<String, Object> d = call('GET', 'event', new Map<String, String>{ 'id' => ev('ZZTEST Pantry Today') }, null, 200);
            List<Object> people = (List<Object>) d.get('people');
            System.assertEquals(2, people.size());
            Map<String, Object> first = (Map<String, Object>) people[0];
            System.assertEquals('Ava ZZTESTVolOne', first.get('name'), 'sorted by last name');
            System.assertEquals(WCF_AppEvents.SIGNED, first.get('signup'));
            System.assertEquals(false, first.get('came'));
            System.assert(!JSON.serialize(d).contains('example.org'), 'no email leaves the class');

            call('GET', 'event', new Map<String, String>{ 'id' => ev('ZZTEST Not Volunteers') }, null, 404);
            call('GET', 'event', new Map<String, String>{ 'id' => 'nope' }, null, 404);
            call('GET', 'nothing', null, null, 404);
        }
    }

    @IsTest static void invitedOrCanceledIsNotSignedUp() {
        Id e = ev('ZZTEST Pantry Today'), cal = who('ZZTESTVolThree'), ben = who('ZZTESTVolTwo');
        if ([SELECT COUNT() FROM CampaignMemberStatus WHERE CampaignId = :e AND Label = :WCF_AppEvents.CANCELED] == 0)
            insert new CampaignMemberStatus(CampaignId = e, Label = WCF_AppEvents.CANCELED, SortOrder = 95, HasResponded = false);
        insert new CampaignMember(CampaignId = e, ContactId = cal, Status = 'Sent');
        update new CampaignMember(Id = [SELECT Id FROM CampaignMember WHERE CampaignId = :e AND ContactId = :ben].Id, Status = WCF_AppEvents.CANCELED);
        System.runAs(staff()) {
            for (Object o : (List<Object>) call('GET', 'events', null, null, 200).get('events'))
                if (((Map<String, Object>) o).get('name') == 'ZZTEST Pantry Today') System.assertEquals(1, ((Map<String, Object>) o).get('signedUp'));
            Map<String, Object> d = call('GET', 'event', new Map<String, String>{ 'id' => e }, null, 200);
            System.assertEquals(1, ((Map<String, Object>) d.get('event')).get('signedUp'), 'the same count on both screens');
            System.assertEquals('Sent', person(d, cal).get('signup'), 'still on the list, so they can be checked in');
        }
        System.assert(WCF_AppEvents.NOT_GOING.containsAll(WCF_AppEvents.INVITED));
    }

    @IsTest static void saysWhoHasNoAgreementYetAndStillChecksThemIn() {
        Id e = ev('ZZTEST Pantry Today'), ava = who('ZZTESTVolOne'), ben = who('ZZTESTVolTwo');
        insert new WCF_Volunteer_Agreement__c(Contact__c = ava, Agreed_On__c = System.now().addDays(-400), Version__c = '2025-01-01', Wording__c = 'I agree.', Source__c = 'WCF app');
        System.runAs(staff()) {
            Map<String, Object> d = call('GET', 'event', new Map<String, String>{ 'id' => e }, null, 200);
            System.assertEquals(true, person(d, ava).get('agreed'), 'any version counts');
            System.assertEquals(false, person(d, ben).get('agreed'));
            d = call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'method' => 'Tap' }, 200);
            Map<String, Object> last = (Map<String, Object>) d.get('last');
            System.assertEquals(new List<Object>{ true, false }, new List<Object>{ last.get('came'), last.get('agreed') }, 'checked in all the same');
        }
    }

    @IsTest static void checkInCheckOutAndUndo() {
        Id e = ev('ZZTEST Pantry Today'), ava = who('ZZTESTVolOne'), ben = who('ZZTESTVolTwo');
        System.runAs(staff()) {
            Map<String, Object> d = call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'method' => 'Tap' }, 200);
            Map<String, Object> last = (Map<String, Object>) d.get('last');
            System.assertEquals(true, last.get('came'));
            System.assertEquals('Tap', last.get('method'));
            System.assertNotEquals(null, last.get('checkedInAt'));
            System.assertEquals(null, last.get('hours'));
            // Twice is the same as once.
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'method' => 'Scan' }, 200);
            System.assertEquals(1, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :ava]);
            System.assertEquals(WCF_AppEvents.DONE, [SELECT Status FROM CampaignMember WHERE CampaignId = :e AND ContactId = :ava].Status);
            System.assertEquals(WCF_AppEvents.DEFAULT_JOB, [SELECT Name FROM GW_Volunteers__Volunteer_Job__c WHERE GW_Volunteers__Campaign__c = :e].Name);

            d = call('POST', 'checkout', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava }, 200);
            last = (Map<String, Object>) d.get('last');
            System.assert(num(last.get('hours')) == 0.25, 'at least a quarter hour: ' + last.get('hours'));
            System.assertNotEquals(null, last.get('checkedOutAt'));

            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'method' => 'Tap' }, 200);
            d = call('POST', 'undo', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben }, 200);
            System.assertEquals(false, person(d, ben).get('came'));
            System.assertEquals(0, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :ben]);
            System.assertEquals(WCF_AppEvents.SIGNED, [SELECT Status FROM CampaignMember WHERE CampaignId = :e AND ContactId = :ben].Status);
            call('POST', 'undo', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben }, 400);
            call('POST', 'checkout', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben }, 400);

            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'method' => 'Shout' }, 400);
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => ev('ZZTEST Pantry Later'), 'contactId' => ava, 'method' => 'Tap' }, 400);
            call('POST', 'checkin', null, '{not json', 400);
            Map<String, Object> o = call('GET', 'events', null, null, 200);
            for (Object x : (List<Object>) o.get('events')) {
                Map<String, Object> r = (Map<String, Object>) x;
                if (r.get('id') == String.valueOf(e)) { System.assertEquals(1, r.get('checkedIn')); System.assert(num(r.get('hours')) == 0.25, String.valueOf(num(r.get('hours')))); }
            }
        }
    }

    @IsTest static void hoursForOneAndForEveryone() {
        Id e = ev('ZZTEST Pantry Today'), ava = who('ZZTESTVolOne'), ben = who('ZZTESTVolTwo');
        System.runAs(staff()) {
            call('POST', 'hours', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'hours' => 2 }, 400);   // not checked in yet
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'method' => 'Tap' }, 200);
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'method' => 'Tap' }, 200);
            call('POST', 'hours', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'hours' => 0.3 }, 400);
            call('POST', 'hours', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'hours' => 25 }, 400);
            call('POST', 'hours', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'hours' => '2' }, 400);
            Map<String, Object> d = call('POST', 'hours', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'hours' => 2.5 }, 200);
            System.assert(num(person(d, ava).get('hours')) == 2.5, String.valueOf(num(person(d, ava).get('hours'))));
            d = call('POST', 'hoursall', null, new Map<String, Object>{ 'eventId' => e, 'hours' => 3 }, 200);
            System.assertEquals(1, d.get('updated'), 'only the one without hours');
            System.assert(num(person(d, ben).get('hours')) == 3, String.valueOf(num(person(d, ben).get('hours'))));
            System.assert(num(person(d, ava).get('hours')) == 2.5, String.valueOf(num(person(d, ava).get('hours'))));
            System.assert(num(((Map<String, Object>) d.get('event')).get('hours')) == 5.5, String.valueOf(num(((Map<String, Object>) d.get('event')).get('hours'))));
        }
        Decimal total = [SELECT GW_Volunteers__Volunteer_Hours__c FROM Contact WHERE Id = :ava].GW_Volunteers__Volunteer_Hours__c;
        System.assert(total == 2.5, 'V4S totals it: ' + total);
    }

    @IsTest static void walkInsMatchOnlyWhenEmailAndLastNameAgree() {
        Id e = ev('ZZTEST Pantry Today');
        System.runAs(staff()) {
            // Same email and last name: the existing person.
            Map<String, Object> d = call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Ava',
                'lastName' => 'zztestvolone', 'email' => 'AVA.zztestvol@example.org' }, 200);
            System.assertEquals(String.valueOf(who('ZZTESTVolOne')), ((Map<String, Object>) d.get('last')).get('contactId'));
            // Same email, another last name: staff search instead.
            call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Zed', 'lastName' => 'Other',
                'email' => 'ava.zztestvol@example.org' }, 400);
            // Nobody matches: a new Contact, signed up and checked in as a walk-in.
            d = call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Dee', 'lastName' => 'ZZTESTWalkin',
                'phone' => '5615550199' }, 200);
            Map<String, Object> last = (Map<String, Object>) d.get('last');
            System.assertEquals('Walk-in', last.get('method'));
            System.assertEquals(true, last.get('came'));
            call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'No', 'lastName' => 'Contact' }, 400);
            call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Bad', 'lastName' => 'Mail', 'email' => 'nope' }, 400);
            call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Bad', 'lastName' => 'Phone', 'phone' => '12' }, 400);
        }
        Contact n = [SELECT Id, MobilePhone FROM Contact WHERE LastName = 'ZZTESTWalkin'];
        System.assertEquals(WCF_AppEvents.DONE, [SELECT Status FROM CampaignMember WHERE CampaignId = :e AND ContactId = :n.Id].Status);
        System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE LastName = 'Other']);
    }

    @IsTest static void aWalkInIsFoundByMobileHoweverItWasTyped() {
        Id e = ev('ZZTEST Pantry Today'), ava = who('ZZTESTVolOne'), ben = who('ZZTESTVolTwo');
        // Salesforce keeps a number as someone typed it; the page sends its digits.
        update new List<Contact>{ new Contact(Id = ava, MobilePhone = '(561) 555-0142'), new Contact(Id = ben, HomePhone = '561-555-0143') };
        Test.setFixedSearchResults(new List<Id>{ ava, ben });   // what the search index would find for either number
        System.runAs(staff()) {
            Map<String, Object> d = call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Ava',
                'lastName' => 'ZZTESTVolOne', 'phone' => '5615550142' }, 200);
            System.assertEquals(String.valueOf(ava), ((Map<String, Object>) d.get('last')).get('contactId'), 'the person WCF already has, not a second record');
            // The same mobile with another last name: staff search instead.
            call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Zed', 'lastName' => 'Other', 'phone' => '5615550142' }, 400);
            // A number that is only someone's home phone is nobody's mobile: a new Contact.
            d = call('POST', 'walkin', null, new Map<String, Object>{ 'eventId' => e, 'firstName' => 'Fay', 'lastName' => 'ZZTESTWalkin',
                'phone' => '5615550143' }, 200);
            System.assertNotEquals(String.valueOf(ben), ((Map<String, Object>) d.get('last')).get('contactId'));
        }
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE LastName = 'ZZTESTVolOne'], 'no second Ava');
        System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE LastName = 'Other']);
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE LastName = 'ZZTESTWalkin']);
        System.assert(WCF_AppEvents.sameNumber('+1 (561) 555-0142', '5615550142'));
        System.assert(WCF_AppEvents.sameNumber('561.555.0142', '5615550142'));
        System.assert(!WCF_AppEvents.sameNumber('561-555-0143', '5615550142'));
        System.assert(!WCF_AppEvents.sameNumber(null, '5615550142'));
    }

    static Map<String, Object> adding(String first, String last, String email, String phone, Boolean volunteer, List<Object> seen) {
        return new Map<String, Object>{ 'firstName' => first, 'lastName' => last, 'email' => email, 'phone' => phone, 'volunteer' => volunteer, 'not' => seen };
    }

    @IsTest static void addsAVolunteerOrDonorOnlyOnce() {
        Id ava = who('ZZTESTVolOne');
        update new Contact(Id = who('ZZTESTVolTwo'), npe01__WorkEmail__c = 'ben.work@example.org', npe01__Preferred_Email__c = 'Work');
        Test.setFixedSearchResults(new List<Id>{ who('ZZTESTVolTwo') });
        System.runAs(staff()) {
            // Someone WCF has, by email or by full name: shown, and nobody is added.
            List<Object> same = (List<Object>) call('POST', 'addperson', null, adding('Zed', 'ZZTESTNew', 'AVA.zztestvol@example.org', null, false, new List<Object>()), 200).get('same');
            System.assertEquals(ava + ' email', ((Map<String, Object>) same[0]).get('id') + ' ' + ((Map<String, Object>) same[0]).get('by'));
            System.assertEquals('Ava ZZTESTVolOne', ((Map<String, Object>) same[0]).get('name'));
            same = (List<Object>) call('POST', 'addperson', null, adding('Ava', 'ZZTESTVolOne', 'other.ava@example.org', null, false, new List<Object>()), 200).get('same');
            System.assertEquals('name', ((Map<String, Object>) same[0]).get('by'));
            same = (List<Object>) call('POST', 'addperson', null, adding('Zed', 'ZZTESTNew', 'ben.work@example.org', null, false, new List<Object>()), 200).get('same');
            System.assertEquals('email', ((Map<String, Object>) same[0]).get('by'), 'a work email counts too');
            // Looked at, and someone else: added. Pressed again after a lost answer: the record just made, not a second one.
            Map<String, Object> wife = adding('Zed', 'ZZTESTNew', 'ava.zztestvol@example.org', null, true, new List<Object>{ ava });
            Object made = call('POST', 'addperson', null, wife, 200).get('added');
            System.assertNotEquals(null, made);
            same = (List<Object>) call('POST', 'addperson', null, wife, 200).get('same');
            System.assertEquals(made, ((Map<String, Object>) same[0]).get('id'));
            // A donor, with a mobile number only.
            System.assertNotEquals(null, call('POST', 'addperson', null, adding('Dot', 'ZZTESTDonor', null, '5615550177', false, new List<Object>()), 200).get('added'));
            for (Map<String, Object> bad : new List<Map<String, Object>>{
                adding(null, 'X', 'x@example.org', null, false, new List<Object>()), adding('X', 'X', 'nope', null, false, new List<Object>()),
                adding('X', 'X', null, '12', false, new List<Object>()), adding('X', 'X', null, null, false, new List<Object>()),
                adding('X', 'X', 'x@example.org', null, false, null), adding('X', 'X', 'x@example.org', null, false, new List<Object>{ 'x' })
            }) call('POST', 'addperson', null, bad, 400);
        }
        System.assertEquals('Active', [SELECT GW_Volunteers__Volunteer_Status__c FROM Contact WHERE LastName = 'ZZTESTNew'].GW_Volunteers__Volunteer_Status__c);
        System.assertNotEquals('Active', [SELECT GW_Volunteers__Volunteer_Status__c FROM Contact WHERE LastName = 'ZZTESTDonor'].GW_Volunteers__Volunteer_Status__c);
    }

    @IsTest static void onlyCommunityRelationsAndAdminsAddSomeone() {
        User cr = WCF_AppTestRoles.onTrack('crAdd', 'WCF_Community_Track'), dog = WCF_AppTestRoles.onTrack('dogAdd', 'WCF_Canine_Track');
        // The event role alone, on a profile that is no admin's.
        User door = WCF_AppTestRoles.account('doorAdd', WCF_AppTestRoles.minimumAccess(), PERMS);
        Map<String, Object> one = adding('Tia', 'ZZTESTTrack', 'tia.zztest@example.org', null, true, new List<Object>());
        System.runAs(dog) { call('POST', 'addperson', null, one, 403); }
        System.runAs(door) { call('POST', 'addperson', null, one, 403); }
        System.runAs(cr) { System.assertNotEquals(null, call('POST', 'addperson', null, one, 200).get('added')); }
        System.assertEquals('Active', [SELECT GW_Volunteers__Volunteer_Status__c FROM Contact WHERE LastName = 'ZZTESTTrack'].GW_Volunteers__Volunteer_Status__c);
    }

    @IsTest static void nobodyChecksThemselvesIn() {
        User u = staff();
        Id ava = who('ZZTESTVolOne'), e = ev('ZZTEST Pantry Today');
        update new Contact(Id = ava, WCF_Staff_User__c = u.Id);
        WCF_AppSafety.reset();
        System.runAs(u) {
            Map<String, Object> d = call('GET', 'event', new Map<String, String>{ 'id' => e }, null, 200);
            System.assertEquals(true, person(d, ava).get('own'));
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'method' => 'Tap' }, 403);
            call('POST', 'log', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ava, 'day' => String.valueOf(WCF_AppEvents.todayEt()), 'hours' => 2 }, 403);
        }
        System.assertEquals(0, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c]);
    }

    @IsTest static void hoursAddedAfterwardsAndTheLog() {
        Id e = ev('ZZTEST Pantry Today'), ben = who('ZZTESTVolTwo');
        Date d0 = WCF_AppEvents.todayEt();
        System.runAs(staff()) {
            Map<String, Object> o = call('POST', 'log', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben,
                'day' => String.valueOf(d0.addDays(-1)), 'hours' => 4 }, 200);
            Map<String, Object> totals = (Map<String, Object>) o.get('totals');
            System.assert(num(totals.get('hoursYear')) == 4, String.valueOf(num(totals.get('hoursYear'))));
            System.assert(num(totals.get('hoursMonth')) == 4, String.valueOf(num(totals.get('hoursMonth'))));
            System.assertEquals(1, totals.get('volunteersYear'));
            List<Object> rows = (List<Object>) o.get('rows');
            System.assertEquals(1, rows.size());
            System.assertEquals('Entered', ((Map<String, Object>) rows[0]).get('method'));
            System.assertEquals('ZZTEST Pantry Today', ((Map<String, Object>) rows[0]).get('event'));
            System.assertEquals('Ben ZZTESTVolTwo', ((Map<String, Object>) ((List<Object>) o.get('top'))[0]).get('name'));
            System.assert(((List<Object>) o.get('events')).size() >= 1);
            call('POST', 'log', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'day' => String.valueOf(d0.addDays(1)), 'hours' => 4 }, 400);
            call('POST', 'log', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'day' => '2026-02-30', 'hours' => 4 }, 400);
            call('POST', 'log', null, new Map<String, Object>{ 'eventId' => e, 'contactId' => ben, 'day' => String.valueOf(d0), 'hours' => 0 }, 400);
            System.assertEquals(1, ((List<Object>) call('GET', 'log', null, null, 200).get('rows')).size());
        }
    }

    @IsTest static void anInviteOnlyEventIsNeverOnCheckInOrInTheHoursLog() {
        Id ben = who('ZZTESTVolTwo');
        Date d0 = WCF_AppEvents.todayEt();
        Id rt = [SELECT Id FROM RecordType WHERE SobjectType = 'Campaign' AND DeveloperName = :WCF_AppEvents.RT LIMIT 1].Id;
        Campaign secret = new Campaign(Name = 'ZZTEST Invite only', RecordTypeId = rt, StartDate = d0, EndDate = d0, IsActive = true, App_Listing__c = 'Private');
        insert secret;
        statuses(new List<Campaign>{ secret });
        insert new CampaignMember(CampaignId = secret.Id, ContactId = ben, Status = WCF_AppEvents.SIGNED);
        // Two hours someone gave there, kept the way this class keeps hours added afterwards.
        GW_Volunteers__Volunteer_Job__c job = new GW_Volunteers__Volunteer_Job__c(Name = WCF_AppEvents.DEFAULT_JOB, GW_Volunteers__Campaign__c = secret.Id);
        insert job;
        insert new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = ben, GW_Volunteers__Volunteer_Job__c = job.Id, GW_Volunteers__Start_Date__c = d0,
            GW_Volunteers__Status__c = WCF_AppEvents.DONE, GW_Volunteers__Number_of_Volunteers__c = 1, GW_Volunteers__Hours_Worked__c = 2,
            Check_In_Method__c = WCF_AppEvents.ENTERED);
        System.runAs(staff()) {
            Map<String, Object> o = call('GET', 'events', null, null, 200);
            System.assert(!((List<Object>) o.get('events')).isEmpty(), 'the other events still show');
            System.assert(!JSON.serialize(o).contains('Invite only'), 'not on the check-in page');
            call('GET', 'event', new Map<String, String>{ 'id' => secret.Id }, null, 404);
            call('POST', 'checkin', null, new Map<String, Object>{ 'eventId' => secret.Id, 'contactId' => ben, 'method' => 'Tap' }, 404);
            call('POST', 'log', null, new Map<String, Object>{ 'eventId' => secret.Id, 'contactId' => ben, 'day' => String.valueOf(d0), 'hours' => 1 }, 404);
            o = call('GET', 'log', null, null, 200);
            System.assert(!JSON.serialize(o).contains('Invite only'), 'not in the hours log, nor among the events hours can be added to');
            System.assertEquals(0, ((List<Object>) o.get('rows')).size(), 'its hours are in no list');
            System.assert(!((List<Object>) o.get('events')).isEmpty(), 'the other events can still get hours');
        }
        System.assertEquals(1, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :ben], 'nothing was added');
    }

    @IsTest static void findsVolunteersBySkillGroupAndAvailability() {
        System.runAs(staff()) {
            Map<String, Object> o = call('GET', 'volunteers', new Map<String, String>{ 'skills' => 'Grant Writing;Event Planning' }, null, 200);
            List<Object> people = (List<Object>) o.get('people');
            System.assertEquals(2, people.size(), 'the inactive volunteer is left out');
            Map<String, Object> top = (Map<String, Object>) people[0];
            System.assertEquals('Ava ZZTESTVolOne', top.get('name'), 'two skills matched beats one');
            System.assertEquals(2, top.get('matched'));
            System.assert(!JSON.serialize(o).contains('example.org'), 'no email leaves the class');
            Map<String, Object> opts = (Map<String, Object>) o.get('options');
            System.assert(!((List<Object>) opts.get('skills')).isEmpty());
            System.assert(!((List<Object>) opts.get('groups')).isEmpty());

            o = call('GET', 'volunteers', new Map<String, String>{ 'skills' => 'Event Planning', 'availability' => 'Weekdays' }, null, 200);
            people = (List<Object>) o.get('people');
            System.assertEquals(1, people.size());
            System.assertEquals('Ben ZZTESTVolTwo', ((Map<String, Object>) people[0]).get('name'));

            o = call('GET', 'volunteers', new Map<String, String>{ 'groups' => WCF_VolunteerSkills.groupOf('Grant Writing') }, null, 200);
            Boolean ava = false;
            for (Object p : (List<Object>) o.get('people')) if (((Map<String, Object>) p).get('name') == 'Ava ZZTESTVolOne') ava = true;
            System.assert(ava, 'found by skill group');
            System.assertEquals(2, ((List<Object>) call('GET', 'volunteers', null, null, 200).get('people')).size(), 'no filter: every active volunteer');
        }
    }

    @IsTest static void onePeopleListWithEventsAndWhatNotesSay() {
        String kind = WCF_Event_Note__c.Prioritize_For__c.getDescribe().getPicklistValues()[0].getValue();
        Id ava = who('ZZTESTVolOne'), ben = who('ZZTESTVolTwo');
        // Someone who only signed up for an event, someone only a note names, and someone marked Inactive.
        List<Contact> more = new List<Contact>{ new Contact(FirstName = 'Eve', LastName = 'ZZTESTVolEvent', HomePhone = '(561) 555-0142'), new Contact(FirstName = 'Nia', LastName = 'ZZTESTVolNote'),
            new Contact(FirstName = 'Ida', LastName = 'ZZTESTVolGone', GW_Volunteers__Volunteer_Status__c = 'Inactive', GW_Volunteers__Volunteer_Skills__c = 'Event Planning') };
        insert more;
        Campaign c = new Campaign(Name = 'ZZTEST People Day', RecordTypeId = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId(),
            StartDate = WCF_AppEvents.todayEt().addDays(-4), IsActive = true);
        Campaign secret = new Campaign(Name = 'ZZTEST Invite only', RecordTypeId = c.RecordTypeId, StartDate = c.StartDate, IsActive = true, App_Listing__c = 'Private');
        insert new List<Campaign>{ c, secret };
        WCF_MemberEvents.haveStatuses(c.Id);
        WCF_MemberEvents.haveStatuses(secret.Id);
        insert new List<CampaignMember>{ new CampaignMember(CampaignId = c.Id, ContactId = more[0].Id, Status = 'Completed'),
            new CampaignMember(CampaignId = secret.Id, ContactId = ben, Status = 'Completed') };
        insert new List<WCF_Event_Note__c>{ new WCF_Event_Note__c(Contact__c = ben, Rating__c = 'Great job', Prioritize_For__c = kind, Note__c = 'ZZTEST private words'),
            new WCF_Event_Note__c(Contact__c = more[1].Id, Prioritize_For__c = kind), new WCF_Event_Note__c(Contact__c = ava, Rating__c = 'Had problems') };
        System.runAs(staff()) {
            Map<Id, Map<String, Object>> all = byId(call('POST', 'people', null, new Map<String, Object>(), 200));
            System.assert(all.keySet().containsAll(new Set<Id>{ ava, ben, more[0].Id }), 'volunteers and people who came to an event');
            System.assert(!all.containsKey(more[2].Id), 'inactive only by name');
            System.assertEquals(1, num(all.get(more[0].Id).get('came')));
            System.assertEquals('ZZTEST People Day', all.get(more[0].Id).get('lastEvent'));
            System.assertEquals(new Map<String, Object>{ 'ac' => '561' }, (Map<String, Object>) all.get(more[0].Id).get('place'));
            System.assertEquals(1, num(all.get(ben).get('events')), 'a private event is never counted');
            System.assertEquals(0, num(all.get(ben).get('came')));
            System.assertEquals(1, num(all.get(ava).get('problems')));

            Map<String, Object> o = call('POST', 'people', null, new Map<String, Object>{ 'type' => kind }, 200);
            System.assertEquals(new Set<Id>{ ben, more[1].Id }, byId(o).keySet(), 'only who the notes say to ask first');
            System.assertEquals(ben, (Id) ((Map<String, Object>) ((List<Object>) o.get('people'))[0]).get('id'), 'great jobs first');
            System.assert(!JSON.serialize(o).contains('private words') && !JSON.serialize(o).contains('0142'), 'no note text and no phone number');

            System.assertEquals(new Set<Id>{ more[2].Id }, byId(call('POST', 'people', null, new Map<String, Object>{ 'q' => 'ZZTESTVolGone' }, 200)).keySet());
            System.assertEquals(new Set<Id>{ ava }, byId(call('POST', 'people', null, new Map<String, Object>{ 'q' => 'ZZTESTVolOne', 'skills' => new List<String>{ 'Grant Writing' } }, 200)).keySet());
            System.assertEquals(0, byId(call('POST', 'people', null, new Map<String, Object>{ 'q' => 'ZZTESTVolEvent', 'skills' => new List<String>{ 'Grant Writing' } }, 200)).size());
            System.assertEquals(0, byId(call('POST', 'people', null, new Map<String, Object>{ 'q' => '%' }, 200)).size(), 'a wildcard is just a character');
        }
    }

    @IsTest static void peopleListSaysNothingAboutYourOwnNotes() {
        User u = staff();
        Id ava = who('ZZTESTVolOne');
        String kind = WCF_Event_Note__c.Prioritize_For__c.getDescribe().getPicklistValues()[0].getValue();
        update new Contact(Id = ava, WCF_Staff_User__c = u.Id);
        insert new WCF_Event_Note__c(Contact__c = ava, Rating__c = 'Had problems', Prioritize_For__c = kind);
        WCF_AppSafety.reset();
        System.runAs(u) {
            Map<String, Object> row = byId(call('POST', 'people', null, new Map<String, Object>(), 200)).get(ava);
            System.assertEquals(true, row.get('own'));
            System.assertEquals(0, num(row.get('notes')), 'not even that there is one');
            System.assertEquals(0, byId(call('POST', 'people', null, new Map<String, Object>{ 'type' => kind }, 200)).size());
        }
    }
    static Map<Id, Map<String, Object>> byId(Map<String, Object> answer) {
        Map<Id, Map<String, Object>> out = new Map<Id, Map<String, Object>>();
        for (Object x : (List<Object>) answer.get('people')) out.put((Id) ((Map<String, Object>) x).get('id'), (Map<String, Object>) x);
        return out;
    }

    @IsTest static void mapsSkillsByRoughPlaceWithoutNamesOrAddresses() {
        update new List<Contact>{
            new Contact(Id = who('ZZTESTVolOne'), MailingStreet = '1 ZZTEST Secret Street', MailingCity = 'Jupiter', MailingState = 'FL',
                MailingPostalCode = '33458-1234', HomePhone = '(561) 555-0142'),
            new Contact(Id = who('ZZTESTVolTwo'), HomePhone = '1-772-555-0143')
        };
        System.runAs(staff()) {
            Map<String, Object> o = call('GET', 'map', null, null, 200);
            List<Object> rows = (List<Object>) o.get('rows');
            System.assertEquals(2, rows.size(), 'the inactive volunteer is left out');
            Map<String, Object> ava, ben;
            for (Object x : rows) {
                Map<String, Object> r = (Map<String, Object>) x;
                System.assertEquals(new Set<String>{ 'skills', 'groups', 'place' }, r.keySet(), 'no name and no Id');
                if (((List<Object>) r.get('skills')).contains('Grant Writing')) ava = r; else ben = r;
            }
            System.assertEquals(new Map<String, Object>{ 'zip' => '33458', 'state' => 'FL', 'ac' => '561' }, (Map<String, Object>) ava.get('place'));
            System.assertEquals(new Map<String, Object>{ 'ac' => '772' }, (Map<String, Object>) ben.get('place'), 'no address: the area code only');
            System.assert(((List<Object>) ava.get('groups')).contains(WCF_VolunteerSkills.groupOf('Grant Writing')));
            String all = JSON.serialize(rows);
            for (String secret : new List<String>{ 'ZZTEST', 'Street', 'Jupiter', '1234', '555', '0142', '0143', who('ZZTESTVolOne') })
                System.assert(!all.contains(secret), secret + ' must not leave the class');

            // The list says where each person is only when asked, and then no more than that.
            o = call('GET', 'volunteers', null, null, 200);
            System.assert(!((Map<String, Object>) ((List<Object>) o.get('people'))[0]).containsKey('place'));
            o = call('GET', 'volunteers', new Map<String, String>{ 'place' => '1', 'skills' => 'Grant Writing' }, null, 200);
            Map<String, Object> p = (Map<String, Object>) ((List<Object>) o.get('people'))[0];
            System.assertEquals(new Map<String, Object>{ 'zip' => '33458', 'state' => 'FL', 'ac' => '561' }, (Map<String, Object>) p.get('place'));
            all = JSON.serialize(o);
            for (String secret : new List<String>{ 'Street', 'Jupiter', '555-0142' }) System.assert(!all.contains(secret), secret + ' must not leave the class');
        }
    }

    @IsTest static void roughPlaces() {
        System.assertEquals(new Map<String, Object>{ 'abroad' => true }, WCF_AppEvents.placeOf(new Contact(MailingCountry = 'Canada', MailingPostalCode = 'K1A 0B1', HomePhone = '6135550100')));
        System.assertEquals(new Map<String, Object>{ 'state' => 'Alabama', 'zip' => '35242' },
            WCF_AppEvents.placeOf(new Contact(MailingCountry = 'United States', MailingState = ' Alabama ', MailingPostalCode = ' 35242 ')));
        System.assertEquals(new Map<String, Object>(), WCF_AppEvents.placeOf(new Contact(MailingPostalCode = '3345')), 'half a ZIP code places nobody');
        System.assertEquals('561', WCF_AppEvents.areaCode('+1 (561) 555-0142'));
        System.assertEquals('561', WCF_AppEvents.areaCode('561.555.0142'));
        for (String bad : new List<String>{ null, '', '555-0142', '161-555-0142', '561-155-0142', '+44 20 7946 0958 1' })
            System.assertEquals(null, WCF_AppEvents.areaCode(bad), 'not a U.S. number: ' + bad);
    }

    @IsTest static void quarterHoursAndHourChecks() {
        DateTime a = DateTime.newInstanceGmt(2027, 3, 24, 16, 0, 0);
        System.assert(WCF_AppEvents.quarterHours(a, a.addMinutes(3)) == 0.25);
        System.assert(WCF_AppEvents.quarterHours(a, a.addMinutes(163)) == 2.75);
        System.assert(WCF_AppEvents.quarterHours(a, a.addHours(30)) == 16);
        System.assert(WCF_AppEvents.toHours(1.5) == 1.5);
        System.assert(WCF_AppEvents.toHours(3) == 3);
        System.assertEquals(null, WCF_AppEvents.toHours(0.1));
        System.assertEquals(null, WCF_AppEvents.toHours(1.6));
        System.assertEquals(null, WCF_AppEvents.toHours('2'));
        System.assertEquals(null, WCF_AppEvents.toHours(null));
        Campaign c = new Campaign(StartDate = Date.newInstance(2027, 3, 24));
        System.assert(WCF_AppEvents.openNow(c, Date.newInstance(2027, 3, 23)));
        System.assert(WCF_AppEvents.openNow(c, Date.newInstance(2027, 3, 25)));
        System.assert(!WCF_AppEvents.openNow(c, Date.newInstance(2027, 3, 26)));
        System.assert(WCF_AppEvents.openNow(new Campaign(), Date.newInstance(2027, 3, 26)), 'no date: always open');
    }
}
