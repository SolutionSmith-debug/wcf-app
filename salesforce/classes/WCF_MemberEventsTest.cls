@IsTest
private class WCF_MemberEventsTest {
    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Vera', LastName = 'EventsVolunteer', Email = 'zz.events.volunteer@example.com',
                GW_Volunteers__Volunteer_Skills__c = 'Landscaping;Grant Writing'),
            new Contact(FirstName = 'Hal', LastName = 'EventsInClass', Email = 'zz.events.class@example.com'),
            new Contact(FirstName = 'Ida', LastName = 'EventsAsked', Email = 'zz.events.asked@example.com', Interest_Date__c = Date.today())
        };
        insert cs;
        Cohort__c c = new Cohort__c(Name = 'Events Cohort', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Active');
    }

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Campaign event(String name, Date d, String rtName, String listing) {
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(rtName).getRecordTypeId();
        Campaign c = new Campaign(Name = name, RecordTypeId = rt, IsActive = true, StartDate = d, EndDate = d, App_Listing__c = listing,
            Description = 'Saturday 10 AM to 2 PM.\nCarlin Park, Jupiter.');
        insert c;
        return c;
    }
    static Campaign event(String name, Date d) { return event(name, d, 'Volunteers_Campaign', null); }

    static Map<String, Object> send(String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberevents/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (method == 'POST') req.requestBody = Blob.valueOf(body == null ? '' : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberEvents.doGet(); else WCF_MemberEvents.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> get(String path, Id cid) { return send('GET', path, new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> post(String path, Map<String, Object> body) { return send('POST', path, null, body); }
    static final String TERMS = '2026-12-23', WORDING = 'I agree to the volunteer policies. (https://example.org/policies)';
    static Map<String, Object> tap(Id cid, Id eventId, Boolean going) {
        return post('events', new Map<String, Object>{ 'contact' => cid, 'event' => eventId, 'going' => going, 'terms' => TERMS });
    }
    static Map<String, Object> offer(Id cid, Object skills) {
        return post('skills', new Map<String, Object>{ 'contact' => cid, 'skills' => skills, 'zip' => null, 'terms' => TERMS, 'wording' => WORDING });
    }
    static List<String> names(Map<String, Object> answer) {
        List<String> out = new List<String>();
        for (Object o : (List<Object>) answer.get('events')) out.add((String) ((Map<String, Object>) o).get('name'));
        return out;
    }

    @IsTest static void programPagesAreForPeopleInAProgram() {
        Contact v = who('EventsVolunteer');
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(v.Id), 'firstName' => 'Vera', 'program' => false, 'outreach' => false, 'application' => null, '_status' => 200 }, get('me', v.Id));
        System.assertEquals(true, get('me', who('EventsInClass').Id).get('program'));
        System.assertEquals(true, get('me', who('EventsAsked').Id).get('program'));
        insert new Assessment_Result__c(Contact__c = v.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today());
        System.assertEquals(true, WCF_MemberEvents.inProgram(v.Id), 'a check-in result is a program record');
    }

    @IsTest static void saysWhenWcfWaitsForTheirServiceDogApplication() {
        Contact v = who('EventsVolunteer'), inClass = who('EventsInClass');
        // A code made out to someone whose address only ends the same way, and one that is spent, are not theirs.
        insert new List<Fee_Waiver_Code__c>{
            new Fee_Waiver_Code__c(Code__c = 'ZZ-ME-OTHER', Status__c = 'Available', Issued_To__c = 'Al Other, al.zz.events.volunteer@example.com'),
            new Fee_Waiver_Code__c(Code__c = 'ZZ-ME-SPENT', Status__c = 'Used', Issued_To__c = 'Vera EventsVolunteer, zz.events.volunteer@example.com'),
            new Fee_Waiver_Code__c(Code__c = 'ZZ-ME-OVER', Status__c = 'Available', Expires_On__c = Date.today().addDays(-1), Issued_To__c = 'zz.events.volunteer@example.com')
        };
        System.assertEquals(null, get('me', v.Id).get('application'));
        Fee_Waiver_Code__c hers = new Fee_Waiver_Code__c(Code__c = 'ZZ-ME-HERS', Status__c = 'Available', Issued_To__c = 'Vera EventsVolunteer (ZZ.Events.Volunteer@example.com)');
        insert hers;
        System.assertEquals('asked', get('me', v.Id).get('application'));
        delete hers;
        insert new WCF_Outreach__c(Contact__c = v.Id, Reason__c = 'Service Dog Application', Status__c = 'Contacted');
        System.assertEquals('asked', get('me', v.Id).get('application'));
        System.assertEquals(false, get('me', v.Id).get('program'), 'being asked to apply is not being in a program');
        System.assertEquals(null, get('me', inClass.Id).get('application'), 'their menu has the line already');
        insert new List<WCF_App_Draft__c>{
            new WCF_App_Draft__c(Contact__c = v.Id, Key__c = 'zzme:1', Status__c = 'Draft'),
            new WCF_App_Draft__c(Contact__c = inClass.Id, Key__c = 'zzme:2', Status__c = 'Submitted')
        };
        System.assertEquals('started', get('me', v.Id).get('application'));
        System.assertEquals(null, get('me', inClass.Id).get('application'), 'a sent one is done');
    }

    @IsTest static void everyAccountSeesTheSameUpcomingEvents() {
        Date today = WCF_AppApi.todayEt();
        Campaign soon = event('Pantry Day - ' + today.addDays(10).month() + '/' + today.addDays(10).day() + '/27', today.addDays(10));
        event('Pantry Today', today);
        event('Pantry Last Month', today.addDays(-30));
        event('Open Ended', null);
        event('Not in the app', today.addDays(11), 'Volunteers_Campaign', 'Hidden');
        event('Invite only', today.addDays(12), 'Event', 'Private');
        event('Staff have not chosen', today.addDays(13), 'Event', null);
        event('A mailing', today.addDays(13), 'Marketing', 'Show');
        Campaign closed = event('Closed', today.addDays(14));
        update new Campaign(Id = closed.Id, IsActive = false);
        Campaign gala = event('Annual gala', today.addDays(20), 'Fundraising', 'Featured');
        update new Campaign(Id = gala.Id, App_Title__c = 'An Evening for Warriors', App_Time__c = '6 to 9 PM', App_Place__c = 'Sample Hall, Jupiter',
            App_Address__c = '1 Sample Way, Jupiter, FL 33458', App_Cost__c = '$75 a seat', App_Who__c = 'Anyone 21 or older', App_Bring__c = 'Cocktail attire', App_Know__c = 'Park behind the hall.',
            App_Link__c = 'https://example.com/tickets', App_Button__c = 'Get tickets', App_Image__c = 'https://example.com/a.jpg');
        for (String last : new List<String>{ 'EventsVolunteer', 'EventsInClass' }) {
            Map<String, Object> a = get('events', who(last).Id);
            System.assertEquals(200, a.get('_status'));
            System.assertEquals(new List<String>{ 'Pantry Today', 'Pantry Day', 'An Evening for Warriors' }, names(a), last);
            List<Object> es = (List<Object>) a.get('events');
            Map<String, Object> e = (Map<String, Object>) es[1];
            System.assertEquals(new Set<String>{ 'id', 'kind', 'name', 'start', 'end', 'time', 'place', 'address', 'cost', 'who', 'bring', 'know', 'details', 'link', 'button',
                'image', 'featured', 'signUp', 'going' },
                e.keySet(), 'never who else is going, or how many');
            System.assertEquals(soon.Id, e.get('id'));
            System.assertEquals('volunteer', e.get('kind'));
            System.assertEquals('Saturday 10 AM to 2 PM.\nCarlin Park, Jupiter.', e.get('details'));
            System.assertEquals(true, e.get('signUp'));
            Map<String, Object> g = (Map<String, Object>) es[2];
            System.assertEquals('fundraiser', g.get('kind'));
            System.assertEquals(null, g.get('details'), 'a fundraiser\'s own Description is not public wording');
            System.assertEquals('Get tickets', g.get('button'));
            System.assertEquals(new List<Object>{ '1 Sample Way, Jupiter, FL 33458', '$75 a seat', 'Anyone 21 or older', 'Cocktail attire', 'Park behind the hall.' },
                new List<Object>{ g.get('address'), g.get('cost'), g.get('who'), g.get('bring'), g.get('know') });
            System.assertEquals(null, e.get('cost'), 'nobody said, so the app does not either');
            System.assertEquals(true, g.get('featured'));
            System.assertEquals(false, g.get('signUp'), 'it has a ticket page of its own');
        }
        System.assertEquals('closed', tap(who('EventsVolunteer').Id, gala.Id, true).get('error'));
    }

    @IsTest static void oneTapSignsUpAndCancelsTheirOwnOnly() {
        Contact v = who('EventsVolunteer'), other = who('EventsInClass');
        Campaign c = event('Cookout', WCF_AppApi.todayEt().addDays(10), 'Event', 'Show');
        delete [SELECT Id FROM CampaignMemberStatus WHERE CampaignId = :c.Id AND Label IN ('Confirmed', 'Canceled') AND IsDefault = false];
        Map<String, Object> a = tap(v.Id, c.Id, true);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(v.Id, a.get('contactId'));
        System.assertEquals(true, ((Map<String, Object>) a.get('event')).get('going'));
        CampaignMember m = [SELECT ContactId, Status FROM CampaignMember WHERE CampaignId = :c.Id];
        System.assertEquals(v.Id, m.ContactId);
        System.assertEquals('Confirmed', m.Status, 'even on a campaign that did not have the status');
        System.assertEquals(200, tap(v.Id, c.Id, true).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM CampaignMember], 'twice is still once');
        System.assertEquals(false, ((Map<String, Object>) ((List<Object>) get('events', other.Id).get('events'))[0]).get('going'), 'someone else is not signed up');

        System.assertEquals(false, ((Map<String, Object>) tap(v.Id, c.Id, false).get('event')).get('going'));
        System.assertEquals('Canceled', [SELECT Status FROM CampaignMember WHERE CampaignId = :c.Id].Status);
        System.assertEquals(true, ((Map<String, Object>) tap(v.Id, c.Id, true).get('event')).get('going'), 'can sign up again');

        // WCF's record after the event is never changed from the app.
        insert new CampaignMemberStatus(CampaignId = c.Id, Label = 'Completed', SortOrder = 95);
        update new CampaignMember(Id = [SELECT Id FROM CampaignMember WHERE CampaignId = :c.Id].Id, Status = 'Completed');
        tap(v.Id, c.Id, false);
        System.assertEquals('Completed', [SELECT Status FROM CampaignMember WHERE CampaignId = :c.Id].Status);
        // Checked in at the door, the event is still in their list: it says they're signed up and offers nothing to press.
        Map<String, Object> came = (Map<String, Object>) ((List<Object>) get('events', v.Id).get('events'))[0];
        System.assertEquals(true, came.get('going'), 'someone WCF checked in is still signed up');
        System.assertEquals(false, came.get('signUp'), 'no button that could only fail');
        // A press from a page opened before the check-in is told the sign-up closed, never given an answer that doesn't match.
        for (Boolean going : new List<Boolean>{ true, false }) {
            Map<String, Object> no = tap(v.Id, c.Id, going);
            System.assertEquals(409, no.get('_status'), 'going ' + going);
            System.assertEquals('closed', no.get('error'), 'going ' + going);
        }
        System.assertEquals('Completed', [SELECT Status FROM CampaignMember WHERE CampaignId = :c.Id].Status);
    }

    @IsTest static void refusesAnythingElse() {
        Contact v = who('EventsVolunteer');
        Date today = WCF_AppApi.todayEt();
        Campaign past = event('Pantry Last Month', today.addDays(-30)), secret = event('Invite only', today.addDays(9), 'Event', 'Private');
        System.assertEquals('closed', tap(v.Id, past.Id, true).get('error'));
        System.assertEquals('closed', tap(v.Id, secret.Id, true).get('error'));
        System.assertEquals(400, tap(v.Id, v.Id, true).get('_status'), 'a contact is not an event');
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => v.Id, 'event' => past.Id, 'going' => 'yes', 'terms' => TERMS }).get('_status'));
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => v.Id, 'event' => past.Id, 'going' => true, 'terms' => TERMS, 'status' => 'Completed' }).get('_status'));
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => past.Id, 'event' => past.Id, 'going' => true, 'terms' => TERMS }).get('_status'));
        for (Object bad : new List<Object>{ null, 7, '', 'a version that is far too long', '<b>' })
            System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => v.Id, 'event' => past.Id, 'going' => true, 'terms' => bad }).get('_status'), 'terms: ' + bad);
        System.assertEquals(400, post('events', null).get('_status'));
        System.assertEquals(404, send('POST', 'events', new Map<String, String>{ 'contact' => v.Id }, new Map<String, Object>{ 'contact' => v.Id }).get('_status'));
        System.assertEquals(404, post('people', new Map<String, Object>{ 'contact' => v.Id }).get('_status'));
        System.assertEquals(404, get('people', v.Id).get('_status'));
        System.assertEquals(400, send('GET', 'events', new Map<String, String>{ 'contact' => v.Id, 'campaign' => past.Id }, null).get('_status'));
        System.assertEquals(400, send('GET', 'me', null, null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember]);
        Contact gone = new Contact(LastName = 'EventsGone');
        insert gone;
        delete gone;
        for (String p : new List<String>{ 'me', 'events', 'volunteering' }) System.assertEquals(404, get(p, gone.Id).get('_status'), p);
        System.assertEquals(404, tap(gone.Id, past.Id, true).get('_status'));
        System.assertEquals(404, offer(gone.Id, new List<Object>{ 'Other' }).get('_status'));
    }

    @IsTest static void theirOwnHoursAddUp() {
        Contact v = who('EventsVolunteer'), other = who('EventsInClass');
        Date today = WCF_AppApi.todayEt();
        Campaign c = event('Pantry Day - 3/24/26', today);
        GW_Volunteers__Volunteer_Job__c j = new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = c.Id);
        insert j;
        insert new List<GW_Volunteers__Volunteer_Hours__c>{
            hours(v, j, today, 3, 'Completed'), hours(v, j, today.addYears(-1), 2.5, 'Completed'), hours(v, j, today, 0, 'Confirmed'), hours(other, j, today, 8, 'Completed')
        };
        Map<String, Object> a = get('volunteering', v.Id);
        System.assertEquals(new Set<String>{ 'contactId', 'offered', 'skills', 'hours', 'hoursThisYear', 'past', 'needZip', 'agreedVersion', 'agreedOn', '_status' }, a.keySet());
        System.assertEquals(5.5, (Decimal) a.get('hours'));
        System.assertEquals(3, (Decimal) a.get('hoursThisYear'));
        List<Object> past = (List<Object>) a.get('past');
        System.assertEquals(2, past.size());
        System.assertEquals('Pantry Day', ((Map<String, Object>) past[0]).get('name'));
        System.assertEquals(String.valueOf(today), ((Map<String, Object>) past[0]).get('day'));
    }
    static GW_Volunteers__Volunteer_Hours__c hours(Contact c, GW_Volunteers__Volunteer_Job__c j, Date d, Decimal h, String status) {
        return new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = c.Id, GW_Volunteers__Volunteer_Job__c = j.Id, GW_Volunteers__Start_Date__c = d,
            GW_Volunteers__End_Date__c = d, GW_Volunteers__Status__c = status, GW_Volunteers__Number_of_Volunteers__c = 1, GW_Volunteers__Hours_Worked__c = h);
    }

    @IsTest static void offeringSavesFormSkillsAndTicksVolunteering() {
        Contact v = who('EventsVolunteer');
        Map<String, Object> before = get('volunteering', v.Id);
        System.assertEquals(false, before.get('offered'));
        System.assertEquals(new List<Object>{ 'Grant Writing' }, before.get('skills'), 'only skills the app offers');
        Map<String, Object> after = offer(v.Id, new List<Object>{ 'Mentoring and Peer Support', 'Event Planning' });
        System.assertEquals(200, after.get('_status'));
        System.assertEquals(true, after.get('offered'));
        System.assertEquals(new List<Object>{ 'Mentoring and Peer Support', 'Event Planning' }, after.get('skills'));
        Contact c = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c, Volunteer_Skill_Groups__c FROM Contact WHERE Id = :v.Id];
        System.assertEquals(true, c.Interested_in_Volunteering__c);
        System.assertEquals(new Set<String>{ 'Landscaping', 'Mentoring and Peer Support', 'Event Planning' },
            new Set<String>(c.GW_Volunteers__Volunteer_Skills__c.split(';')), 'an older skill the app does not offer stays');
        System.assert(c.Volunteer_Skill_Groups__c.contains('K9 and Peer Support'), 'the skill groups follow: ' + c.Volunteer_Skill_Groups__c);
        System.assertEquals(new List<Object>{ 'Other' }, offer(v.Id, new List<Object>{ 'Other' }).get('skills'));

        for (Object bad : new List<Object>{ new List<Object>(), new List<Object>{ 'Landscaping' }, new List<Object>{ 'Other', 'Other' }, new List<Object>{ 7 }, 'Other' })
            System.assertEquals(400, offer(v.Id, bad).get('_status'), JSON.serialize(bad));
        System.assertEquals(400, post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => new List<Object>{ 'Other' }, 'terms' => TERMS, 'notes' => 'free text' }).get('_status'));
    }

    @IsTest static void volunteeringMeansAgreeingToThePoliciesOnce() {
        Contact v = who('EventsVolunteer');
        Date d = WCF_AppApi.todayEt().addDays(10);
        Campaign pantry = event('Pantry Day', d), cookout = event('Cookout', d, 'Event', 'Show');
        System.assertEquals(null, get('events', v.Id).get('agreedVersion'));
        System.assertEquals(200, tap(v.Id, cookout.Id, true).get('_status'), 'a guest agrees to nothing');
        Map<String, Object> no = tap(v.Id, pantry.Id, true);
        System.assertEquals(409, no.get('_status'));
        System.assertEquals('agree_first', no.get('error'));
        System.assertEquals(200, tap(v.Id, pantry.Id, false).get('_status'), 'cancelling never needs it');
        System.assertEquals('agree_first', post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => new List<Object>{ 'Other' }, 'terms' => TERMS }).get('error'));
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember WHERE CampaignId = :pantry.Id]);
        System.assertEquals(false, [SELECT Interested_in_Volunteering__c FROM Contact WHERE Id = :v.Id].Interested_in_Volunteering__c, 'nothing changed');

        System.assertEquals(200, post('events', new Map<String, Object>{ 'contact' => v.Id, 'event' => pantry.Id, 'going' => true, 'terms' => TERMS, 'wording' => WORDING }).get('_status'));
        WCF_Volunteer_Agreement__c a = [SELECT Id, Contact__c, Campaign__c, Agreed_On__c, Version__c, Wording__c, Source__c FROM WCF_Volunteer_Agreement__c];
        System.assertEquals(v.Id, a.Contact__c);
        System.assertEquals(pantry.Id, a.Campaign__c);
        System.assertEquals(TERMS, a.Version__c);
        System.assertEquals(WORDING, a.Wording__c);
        System.assertEquals('WCF app', a.Source__c);
        System.assertEquals(TERMS, get('events', v.Id).get('agreedVersion'));
        Map<String, Object> mine = get('volunteering', v.Id);
        System.assertEquals(TERMS, mine.get('agreedVersion'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), mine.get('agreedOn'));
        System.assertEquals(200, offer(v.Id, new List<Object>{ 'Other' }).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Volunteer_Agreement__c], 'once is enough for a version');
        System.assertEquals('agree_first', post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => new List<Object>{ 'Other' }, 'terms' => '2027-02-01' }).get('error'),
            'a new version is asked for again');
        System.assertEquals(null, get('volunteering', who('EventsInClass').Id).get('agreedVersion'), 'someone else has not agreed');
        try {
            update new WCF_Volunteer_Agreement__c(Id = a.Id, Version__c = '2027-02-01');
            System.assert(false, 'an agreement is never edited');
        } catch (DmlException e) { System.assert(e.getMessage().contains('can\'t be changed'), e.getMessage()); }
    }

    @IsTest static void aZipCodeFillsAnEmptyAddressOnly() {
        Contact v = who('EventsVolunteer');
        List<Object> one = new List<Object>{ 'Other' };
        System.assertEquals(true, get('volunteering', v.Id).get('needZip'));
        for (Object bad : new List<Object>{ '3345', '33458-1234', 'Jupit', 33458 })
            System.assertEquals('bad_zip', post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => one, 'terms' => TERMS, 'wording' => WORDING, 'zip' => bad }).get('error'), String.valueOf(bad));
        System.assertEquals(200, post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => one, 'terms' => TERMS, 'wording' => WORDING, 'zip' => null }).get('_status'));
        System.assertEquals(true, get('volunteering', v.Id).get('needZip'), 'it is optional');
        System.assertEquals(false, post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => one, 'terms' => TERMS, 'zip' => '33458' }).get('needZip'));
        System.assertEquals('33458', [SELECT MailingPostalCode FROM Contact WHERE Id = :v.Id].MailingPostalCode);
        post('skills', new Map<String, Object>{ 'contact' => v.Id, 'skills' => one, 'terms' => TERMS, 'zip' => '10001' });
        System.assertEquals('33458', [SELECT MailingPostalCode FROM Contact WHERE Id = :v.Id].MailingPostalCode, 'an address that is there is never changed');
    }

    @IsTest static void everyOfferedSkillIsAFormSevenSkill() {
        Set<String> seen = new Set<String>();
        for (String s : WCF_MemberEvents.OFFERED) {
            System.assert(WCF_VolunteerSkills.SKILL_GROUP.containsKey(s), s);
            System.assert(seen.add(s), 'twice: ' + s);
        }
        System.assertEquals(26, seen.size(), 'Form 7 has 26 skill choices');
    }
}
