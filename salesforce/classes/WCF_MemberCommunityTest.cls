@IsTest
private class WCF_MemberCommunityTest {
    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Gail', LastName = 'CommunityGrad', Email = 'zz.community.grad@example.com',
                GW_Volunteers__Volunteer_Skills__c = 'Landscaping;Grant Writing'),
            new Contact(FirstName = 'Hal', LastName = 'CommunityInClass', Email = 'zz.community.class@example.com'),
            new Contact(FirstName = 'Ida', LastName = 'CommunityOut', Email = 'zz.community.out@example.com', Interest_Status__c = 'Removed')
        };
        insert cs;
        // Inserted Active so no certificate automation starts; the Completed enrollment makes the graduate.
        Cohort__c c = new Cohort__c(Name = 'Community Cohort', Status__c = 'Active', Start_Date__c = Date.today().addDays(-90), Capacity__c = 12);
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = c.Id, Status__c = 'Completed')
        };
    }

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Campaign event(String name, Date d, Boolean active, String rtName) {
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(rtName).getRecordTypeId();
        Campaign c = new Campaign(Name = name, RecordTypeId = rt, IsActive = active, StartDate = d, EndDate = d,
            Description = 'Saturday 10 AM to 2 PM.\nCarlin Park, Jupiter.');
        insert c;
        Set<String> have = new Set<String>();
        for (CampaignMemberStatus s : [SELECT Label FROM CampaignMemberStatus WHERE CampaignId = :c.Id]) have.add(s.Label);
        List<CampaignMemberStatus> add = new List<CampaignMemberStatus>();
        Integer n = 90;
        for (String s : new List<String>{ 'Confirmed', 'Canceled', 'Completed' })
            if (!have.contains(s)) add.add(new CampaignMemberStatus(CampaignId = c.Id, Label = s, SortOrder = n++));
        insert add;
        return c;
    }
    static Campaign event(String name, Date d) { return event(name, d, true, 'Volunteers_Campaign'); }

    static Map<String, Object> send(String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmembercommunity/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (method == 'POST') req.requestBody = Blob.valueOf(body == null ? '' : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberCommunity.doGet(); else WCF_MemberCommunity.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> get(String path, Id cid) { return send('GET', path, new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> post(String path, Map<String, Object> body) { return send('POST', path, null, body); }
    static Map<String, Object> tap(Id cid, Id eventId, Boolean going) {
        return post('events', new Map<String, Object>{ 'contact' => cid, 'event' => eventId, 'going' => going });
    }
    static List<String> names(Map<String, Object> answer) {
        List<String> out = new List<String>();
        for (Object o : (List<Object>) answer.get('events')) out.add((String) ((Map<String, Object>) o).get('name'));
        return out;
    }

    @IsTest static void graduatesSeeUpcomingVolunteerEventsOnly() {
        Contact grad = who('CommunityGrad');
        Date today = WCF_AppApi.todayEt();
        Campaign soon = event('Pantry Day', today.addDays(10));
        event('Meals Day', today.addDays(30));
        event('Pantry Today', today);
        event('Pantry Last Month', today.addDays(-30));
        event('Pantry Closed', today.addDays(12), false, 'Volunteers_Campaign');
        event('Open Ended', null);
        Map<String, Object> a = get('events', grad.Id);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(new Set<String>{ 'contactId', 'graduate', 'events', '_status' }, a.keySet());
        System.assertEquals(grad.Id, a.get('contactId'));
        System.assertEquals(true, a.get('graduate'));
        System.assertEquals(new List<String>{ 'Pantry Today', 'Pantry Day', 'Meals Day' }, names(a), 'active, dated, not over, soonest first');
        Map<String, Object> e = (Map<String, Object>) ((List<Object>) a.get('events'))[1];
        System.assertEquals(new Set<String>{ 'id', 'name', 'start', 'end', 'details', 'going' }, e.keySet(), 'never who else is going');
        System.assertEquals(soon.Id, e.get('id'));
        System.assertEquals(String.valueOf(today.addDays(10)), e.get('start'));
        System.assertEquals('Saturday 10 AM to 2 PM.\nCarlin Park, Jupiter.', e.get('details'));
        System.assertEquals(false, e.get('going'));
    }

    @IsTest static void onlyGraduatesSeeOrSignUp() {
        Campaign c = event('Pantry Day', WCF_AppApi.todayEt().addDays(10));
        for (String last : new List<String>{ 'CommunityInClass', 'CommunityOut' }) {
            Contact p = who(last);
            Map<String, Object> a = get('events', p.Id);
            System.assertEquals(false, a.get('graduate'), last);
            System.assertEquals(new List<Object>(), a.get('events'), last);
            System.assertEquals('not_graduate', tap(p.Id, c.Id, true).get('error'), last);
            Map<String, Object> g = get('giveback', p.Id);
            System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(p.Id), 'graduate' => false, 'offered' => false, 'skills' => new List<Object>(), '_status' => 200 }, g);
            System.assertEquals('not_graduate', post('giveback', new Map<String, Object>{ 'contact' => p.Id, 'skills' => new List<Object>{ 'Grant Writing' } }).get('error'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember]);
    }

    @IsTest static void oneTapSignsUpAndCancelsTheirOwnOnly() {
        Contact grad = who('CommunityGrad');
        Campaign c = event('Pantry Day', WCF_AppApi.todayEt().addDays(10));
        Map<String, Object> a = tap(grad.Id, c.Id, true);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(grad.Id, a.get('contactId'));
        System.assertEquals(true, ((Map<String, Object>) a.get('event')).get('going'));
        CampaignMember m = [SELECT ContactId, Status FROM CampaignMember WHERE CampaignId = :c.Id];
        System.assertEquals(grad.Id, m.ContactId);
        System.assertEquals('Confirmed', m.Status, 'the same as the website sign-up form');
        System.assertEquals(200, tap(grad.Id, c.Id, true).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM CampaignMember], 'twice is still once');
        System.assertEquals(true, ((Map<String, Object>) ((List<Object>) get('events', grad.Id).get('events'))[0]).get('going'));

        System.assertEquals(false, ((Map<String, Object>) tap(grad.Id, c.Id, false).get('event')).get('going'));
        System.assertEquals('Canceled', [SELECT Status FROM CampaignMember WHERE CampaignId = :c.Id].Status);
        System.assertEquals(true, ((Map<String, Object>) tap(grad.Id, c.Id, true).get('event')).get('going'), 'can sign up again');

        // WCF's record after the event is never changed from the app.
        update new CampaignMember(Id = [SELECT Id FROM CampaignMember WHERE CampaignId = :c.Id].Id, Status = 'Completed');
        tap(grad.Id, c.Id, false);
        System.assertEquals('Completed', [SELECT Status FROM CampaignMember WHERE CampaignId = :c.Id].Status);
    }

    @IsTest static void signUpRefusesAnythingElse() {
        Contact grad = who('CommunityGrad');
        Campaign past = event('Pantry Last Month', WCF_AppApi.todayEt().addDays(-30));
        Campaign other = event('Gala', WCF_AppApi.todayEt().addDays(10), true, 'Volunteers_Campaign');
        update new Campaign(Id = other.Id, IsActive = false);
        System.assertEquals('closed', tap(grad.Id, past.Id, true).get('error'));
        System.assertEquals('closed', tap(grad.Id, other.Id, true).get('error'));
        System.assertEquals(400, tap(grad.Id, grad.Id, true).get('_status'), 'a contact is not an event');
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => grad.Id, 'event' => past.Id, 'going' => 'yes' }).get('_status'));
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => grad.Id, 'event' => past.Id, 'going' => true, 'status' => 'Completed' }).get('_status'));
        System.assertEquals(400, post('events', new Map<String, Object>{ 'contact' => past.Id, 'event' => past.Id, 'going' => true }).get('_status'));
        System.assertEquals(400, post('events', null).get('_status'));
        System.assertEquals(404, send('POST', 'events', new Map<String, String>{ 'contact' => grad.Id }, new Map<String, Object>{ 'contact' => grad.Id }).get('_status'));
        System.assertEquals(404, post('people', new Map<String, Object>{ 'contact' => grad.Id }).get('_status'));
        System.assertEquals(400, send('GET', 'events', new Map<String, String>{ 'contact' => grad.Id, 'campaign' => past.Id }, null).get('_status'));
        System.assertEquals(400, send('GET', 'events', null, null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember]);
        Contact gone = new Contact(LastName = 'CommunityGone');
        insert gone;
        delete gone;
        System.assertEquals(404, get('events', gone.Id).get('_status'));
        System.assertEquals(404, tap(gone.Id, past.Id, true).get('_status'));
    }

    @IsTest static void givingBackSavesFormSkillsAndTicksVolunteering() {
        Contact grad = who('CommunityGrad');
        Map<String, Object> before = get('giveback', grad.Id);
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(grad.Id), 'graduate' => true, 'offered' => false,
            'skills' => new List<Object>{ 'Grant Writing' }, '_status' => 200 }, before, 'only skills the app offers');

        Map<String, Object> after = post('giveback', new Map<String, Object>{ 'contact' => grad.Id,
            'skills' => new List<Object>{ 'Mentoring and Peer Support', 'Event Planning' } });
        System.assertEquals(200, after.get('_status'));
        System.assertEquals(true, after.get('offered'));
        System.assertEquals(new List<Object>{ 'Mentoring and Peer Support', 'Event Planning' }, after.get('skills'));
        Contact c = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c, Volunteer_Skill_Groups__c FROM Contact WHERE Id = :grad.Id];
        System.assertEquals(true, c.Interested_in_Volunteering__c);
        System.assertEquals(new Set<String>{ 'Landscaping', 'Mentoring and Peer Support', 'Event Planning' },
            new Set<String>(c.GW_Volunteers__Volunteer_Skills__c.split(';')), 'an older skill the app does not offer stays');
        System.assert(c.Volunteer_Skill_Groups__c.contains('K9 and Peer Support'), 'the skill groups follow: ' + c.Volunteer_Skill_Groups__c);

        // Changing them again (already ticked) still saves.
        System.assertEquals(new List<Object>{ 'Other' }, post('giveback', new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>{ 'Other' } }).get('skills'));
    }

    @IsTest static void givingBackRefusesAnythingElse() {
        Contact grad = who('CommunityGrad');
        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>() },
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>{ 'Landscaping' } },
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>{ 'Grant Writing', 'Grant Writing' } },
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>{ 7 } },
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => 'Grant Writing' },
            new Map<String, Object>{ 'contact' => grad.Id, 'skills' => new List<Object>{ 'Grant Writing' }, 'notes' => 'free text' }
        };
        for (Map<String, Object> b : bad) System.assertEquals(400, post('giveback', b).get('_status'), JSON.serialize(b));
        System.assertEquals(false, [SELECT Interested_in_Volunteering__c FROM Contact WHERE Id = :grad.Id].Interested_in_Volunteering__c);
    }

    @IsTest static void everyOfferedSkillIsAFormSevenSkill() {
        Set<String> seen = new Set<String>();
        for (String s : WCF_MemberCommunity.OFFERED) {
            System.assert(WCF_VolunteerSkills.SKILL_GROUP.containsKey(s), s);
            System.assert(seen.add(s), 'twice: ' + s);
        }
        System.assertEquals(26, seen.size(), 'Form 7 has 26 skill choices');
    }
}
