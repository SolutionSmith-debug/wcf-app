/** WCF_MemberHours and the rules in WCF_VolunteerHours, with made-up people. */
@IsTest
private class WCF_MemberHoursTest {
    static final String TERMS = '2026-12-23', WORDING = 'I agree to the volunteer policies. (https://example.org/policies)';

    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Vera', LastName = 'ZZTEST HoursOne', Email = 'zz.hours.one@example.org'), new Contact(FirstName = 'Hal', LastName = 'ZZTEST HoursTwo') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Map<String, Object> send(String method, String path, Map<String, String> params, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberhours/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (method == 'POST') req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberHours.doGet(); else WCF_MemberHours.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> mine(Id p) { return send('GET', 'mine', new Map<String, String>{ 'contact' => p }, null); }
    static Map<String, Object> entry(Id p, String details) {
        return new Map<String, Object>{ 'contact' => p, 'day' => String.valueOf(WCF_AppApi.todayEt().addDays(-3)), 'hours' => 2.5, 'kind' => 'Marketing and social media',
            'place' => 'Home or online', 'details' => details, 'terms' => TERMS, 'wording' => WORDING };
    }
    static Integer n(Map<String, Object> a, String k) { return ((List<Object>) a.get(k)).size(); }
    static Map<String, Object> first(Map<String, Object> a, String k) { return (Map<String, Object>) ((List<Object>) a.get(k))[0]; }

    @IsTest static void hoursWaitAndCountNowhere() {
        Id p = who('ZZTEST HoursOne');
        Map<String, Object> no = entry(p, 'Wrote posts');
        no.put('wording', null);
        System.assertEquals('agree_first', send('POST', 'log', null, no).get('error'));
        System.assertEquals(0, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :p]);

        Map<String, Object> a = send('POST', 'log', null, entry(p, 'Wrote posts'));
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals(new Set<String>{ 'contactId', 'name', 'firstName', 'agreedVersion', 'waiting', 'approved', 'declined', 'more', '_status' }, a.keySet());
        System.assertEquals(1, n(a, 'waiting'));
        System.assertEquals(0, n(a, 'approved'));
        System.assertEquals(TERMS, a.get('agreedVersion'));
        System.assertEquals('Wrote posts', first(a, 'waiting').get('details'));

        GW_Volunteers__Volunteer_Hours__c h = [SELECT GW_Volunteers__Status__c, Hours_Sent__c, Submitted_At__c, Check_In_Method__c, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c
            FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :p];
        System.assertEquals(WCF_VolunteerHours.WAITING, h.GW_Volunteers__Status__c);
        System.assertEquals(2.5, h.Hours_Sent__c);
        System.assertEquals('Logged', h.Check_In_Method__c);
        Decimal counted = [SELECT GW_Volunteers__Volunteer_Hours__c FROM Contact WHERE Id = :p].GW_Volunteers__Volunteer_Hours__c;
        System.assert(counted == null || counted == 0, 'waiting hours are in no total: ' + counted);
        Campaign c = [SELECT IsActive, StartDate, App_Listing__c FROM Campaign WHERE Id = :h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c];
        System.assertEquals(false, c.IsActive);
        System.assertEquals(null, c.StartDate);
        System.assertEquals('Hidden', c.App_Listing__c);
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember WHERE CampaignId = :c.Id], 'never an event sign-up');
        System.assertEquals('duplicate', send('POST', 'log', null, entry(p, 'Wrote posts')).get('error'));
    }

    @IsTest static void onlyTheirOwnAndOnlyWhileWaiting() {
        Id p = who('ZZTEST HoursOne'), other = who('ZZTEST HoursTwo');
        String id = (String) first(send('POST', 'log', null, entry(p, 'Designed a flyer')), 'waiting').get('id');
        System.assertEquals('gone', send('POST', 'undo', null, new Map<String, Object>{ 'contact' => other, 'id' => id }).get('error'));
        System.assertEquals(0, n(mine(other), 'waiting'), 'never someone else\'s');
        WCF_VolunteerHours.leaveOut(id);
        System.assertEquals('gone', send('POST', 'undo', null, new Map<String, Object>{ 'contact' => p, 'id' => id }).get('error'));
        Map<String, Object> a = mine(p);
        System.assertEquals(1, n(a, 'declined'));
        System.assertEquals(new Set<String>{ 'day', 'hours', 'kind', 'place', 'details' }, first(a, 'declined').keySet(), 'never who decided, or why');
        String again = (String) first(send('POST', 'log', null, entry(p, 'Designed a poster')), 'waiting').get('id');
        System.assertEquals(0, n(send('POST', 'undo', null, new Map<String, Object>{ 'contact' => p, 'id' => again }), 'waiting'));
        System.assertEquals(0, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE Id = :again]);
    }

    @IsTest static void approvedHoursAreForTheCertificate() {
        Id p = who('ZZTEST HoursOne');
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        List<Campaign> cs = new List<Campaign>{ new Campaign(Name = 'ZZTEST Pantry - 3/24/27', RecordTypeId = rt, IsActive = true),
            new Campaign(Name = 'ZZTEST Invite only', RecordTypeId = rt, IsActive = true, App_Listing__c = 'Private') };
        insert cs;
        List<GW_Volunteers__Volunteer_Job__c> js = new List<GW_Volunteers__Volunteer_Job__c>();
        for (Campaign c : cs) js.add(new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = c.Id));
        insert js;
        List<GW_Volunteers__Volunteer_Hours__c> hs = new List<GW_Volunteers__Volunteer_Hours__c>();
        for (GW_Volunteers__Volunteer_Job__c j : js) hs.add(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = p, GW_Volunteers__Volunteer_Job__c = j.Id,
            GW_Volunteers__Status__c = 'Completed', GW_Volunteers__Start_Date__c = WCF_AppApi.todayEt().addDays(-20), GW_Volunteers__Hours_Worked__c = 3));
        insert hs;
        String id = (String) first(send('POST', 'log', null, entry(p, 'Ran the newsletter')), 'waiting').get('id');
        WCF_VolunteerHours.approve(id, WCF_VolunteerHours.read(entry(p, 'Ran the newsletter'), 365), 'Robin Sample');
        Map<String, Object> a = mine(p);
        System.assertEquals(2, n(a, 'approved'), 'a Private event\'s hours are never listed: ' + JSON.serialize(a));
        System.assertEquals('Marketing and social media', first(a, 'approved').get('kind'));
        System.assertEquals(null, first(a, 'approved').get('event'));
        System.assertEquals('ZZTEST Pantry', ((Map<String, Object>) ((List<Object>) a.get('approved'))[1]).get('event'));
        System.assert(!JSON.serialize(a).contains('Invite only'));
        Map<String, Object> v = WCF_MemberEvents.volunteering(p);
        System.assertEquals(5.5, v.get('hours'), 'the same hours as on the certificate');
        System.assert(JSON.serialize(v).contains('Marketing and social media') && !JSON.serialize(v).contains(WCF_VolunteerHours.STANDING));
    }

    @IsTest static void badRequestsSaveNothing() {
        Id p = who('ZZTEST HoursOne');
        Map<String, Map<String, Object>> bad = new Map<String, Map<String, Object>>{
            'bad_day' => new Map<String, Object>{ 'day' => String.valueOf(WCF_AppApi.todayEt().addDays(1)) }, 'bad_hours' => new Map<String, Object>{ 'hours' => 2.3 },
            'bad_kind' => new Map<String, Object>{ 'kind' => 'Anything' }, 'bad_place' => new Map<String, Object>{ 'place' => null }, 'bad_details' => new Map<String, Object>{ 'details' => ' ' },
            'bad_request' => new Map<String, Object>{ 'status' => 'Completed' } };
        for (String k : bad.keySet()) {
            Map<String, Object> e = entry(p, 'Something');
            e.putAll(bad.get(k));
            Map<String, Object> a = send('POST', 'log', null, e);
            System.assertEquals(k, a.get('error'));
            System.assertEquals(400, a.get('_status'));
        }
        System.assertEquals(400, send('GET', 'mine', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
        System.assertEquals(404, send('GET', 'other', new Map<String, String>{ 'contact' => p }, null).get('_status'));
        System.assertEquals(404, send('POST', 'approve', null, entry(p, 'Something')).get('_status'));
        System.assertEquals(400, send('POST', 'undo', null, new Map<String, Object>{ 'contact' => p, 'id' => p }).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :p]);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Volunteer_Agreement__c WHERE Contact__c = :p]);
    }
}
