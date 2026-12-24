@IsTest
private class WCF_AppEventSignupsTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' };
    static final String TYPE_A = first(WCF_Event_Note__c.Prioritize_For__c, 0), TYPE_B = first(WCF_Event_Note__c.Prioritize_For__c, 1);

    static String first(Schema.SObjectField f, Integer n) { return f.getDescribe().getPicklistValues()[n].getValue(); }

    @TestSetup
    static void data() {
        Date d0 = WCF_AppApi.todayEt();
        List<Campaign> cs = new List<Campaign>{
            campaign('ZZTEST Pantry - 3/24/27', 'Volunteers_Campaign', d0.addDays(-3), null),
            campaign('ZZTEST Cookout', 'Event', d0.addDays(20), 'Show'),
            campaign('ZZTEST Invite only', 'Event', d0.addDays(30), 'Private'),
            campaign('ZZTEST Long ago', 'Event', d0.addDays(-500), 'Show'),
            campaign('ZZTEST A mailing', 'Marketing', d0, 'Show')
        };
        insert cs;
        List<CampaignMemberStatus> ss = new List<CampaignMemberStatus>();
        for (Campaign c : cs) {
            WCF_MemberEvents.haveStatuses(c.Id);
            ss.add(new CampaignMemberStatus(CampaignId = c.Id, Label = 'No-Show', SortOrder = 90, HasResponded = false));
        }
        Database.insert(ss, false); // a volunteer campaign may have it already
        List<Contact> ps = new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'ZZTESTSignOne', Email = 'ava.zztestsign@example.org'),
            new Contact(FirstName = 'Ben', LastName = 'ZZTESTSignTwo'),
            new Contact(FirstName = 'Cal', LastName = 'ZZTESTSignThree')
        };
        insert ps;
        List<CampaignMember> ms = new List<CampaignMember>();
        for (Campaign c : cs) ms.add(new CampaignMember(CampaignId = c.Id, ContactId = ps[0].Id, Status = 'Confirmed'));
        ms.add(new CampaignMember(CampaignId = cs[0].Id, ContactId = ps[1].Id, Status = 'No-Show'));
        ms.add(new CampaignMember(CampaignId = cs[1].Id, ContactId = ps[1].Id, Status = 'Canceled'));
        ms.add(new CampaignMember(CampaignId = cs[1].Id, ContactId = ps[2].Id, Status = 'Sent'));
        insert ms;
        GW_Volunteers__Volunteer_Job__c j = new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = cs[0].Id);
        insert j;
        insert new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = ps[0].Id, GW_Volunteers__Volunteer_Job__c = j.Id, GW_Volunteers__Start_Date__c = d0.addDays(-3),
            GW_Volunteers__End_Date__c = d0.addDays(-3), GW_Volunteers__Status__c = 'Completed', GW_Volunteers__Number_of_Volunteers__c = 1, GW_Volunteers__Hours_Worked__c = 3.5);
        insert new WCF_Volunteer_Agreement__c(Contact__c = ps[0].Id, Agreed_On__c = System.now(), Version__c = '2026-12-23', Wording__c = 'I agree.', Source__c = 'WCF app');
    }

    static Campaign campaign(String name, String rt, Date d, String listing) {
        return new Campaign(Name = name, RecordTypeId = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(rt).getRecordTypeId(),
            StartDate = d, EndDate = d, IsActive = true, App_Listing__c = listing);
    }
    static Id ev(String name) { return [SELECT Id FROM Campaign WHERE Name = :name LIMIT 1].Id; }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Decimal num(Object o) { return o == null ? null : Decimal.valueOf(String.valueOf(o)); }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfeventsignups/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppEventSignups.doGet(); else WCF_AppEventSignups.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static Map<String, Object> get(String path, Map<String, String> params, Integer expect) { return call('GET', path, params, null, expect); }
    static Map<String, Object> row(Map<String, Object> answer, String part, String key, String value) {
        for (Object o : (List<Object>) answer.get(part)) if (((Map<String, Object>) o).get(key) == value) return (Map<String, Object>) o;
        return null;
    }
    static Map<String, Object> note(Id cid, Id eid, String rating, List<String> types, String text) {
        return new Map<String, Object>{ 'contactId' => cid, 'eventId' => eid, 'rating' => rating, 'types' => types, 'text' => text };
    }

    @IsTest static void eventsAndWhoIsOnThem() {
        Id pantry = ev('ZZTEST Pantry - 3/24/27'), cookout = ev('ZZTEST Cookout'), secret = ev('ZZTEST Invite only');
        Id ava = who('ZZTESTSignOne'), ben = who('ZZTESTSignTwo');
        System.runAs(WCF_AppTestRoles.staff('sign', PERMS)) {
            Map<String, Object> a = get('events', null, 200);
            Map<String, Object> p = row(a, 'events', 'id', pantry), c = row(a, 'events', 'id', cookout);
            System.assertEquals('ZZTEST Pantry', p.get('name'));
            System.assertEquals('volunteer', p.get('kind'));
            System.assertEquals(2, num(p.get('signedUp')), 'the one who came and the one who did not');
            System.assertEquals(1, num(p.get('came')), 'hours count as coming');
            System.assertEquals(1, num(p.get('noShow')));
            System.assertEquals(3.5, num(p.get('hours')));
            System.assertEquals(1, num(c.get('signedUp')), 'someone only invited is not signed up');
            System.assertEquals(1, num(c.get('canceled')));
            for (String gone : new List<String>{ 'ZZTEST Invite only', 'ZZTEST Long ago', 'ZZTEST A mailing' }) System.assertEquals(null, row(a, 'events', 'name', gone), gone);
            Map<String, Object> e = get('event', new Map<String, String>{ 'id' => pantry }, 200);
            Map<String, Object> r = row(e, 'people', 'personId', ava);
            System.assertEquals(new Set<String>{ 'personId', 'name', 'state', 'since', 'hours', 'agreedOn', 'own', 'notes', 'great', 'problems', 'types' }, r.keySet(), 'no email or phone');
            System.assertEquals('came', r.get('state'));
            System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), r.get('agreedOn'));
            System.assertEquals('no_show', row(e, 'people', 'personId', ben).get('state'));
            System.assertEquals(null, row(e, 'people', 'personId', ben).get('agreedOn'));
            get('event', new Map<String, String>{ 'id' => secret }, 404);
            get('event', new Map<String, String>{ 'id' => ava }, 404);
            get('event', null, 404);
            get('anything', null, 404);
        }
    }

    @IsTest static void notesAreAddedCountedAndTakenOff() {
        Id pantry = ev('ZZTEST Pantry - 3/24/27'), cookout = ev('ZZTEST Cookout'), secret = ev('ZZTEST Invite only');
        Id ava = who('ZZTESTSignOne'), ben = who('ZZTESTSignTwo'), cal = who('ZZTESTSignThree');
        System.runAs(WCF_AppTestRoles.staff('note', PERMS)) {
            Map<String, Object> p = get('person', new Map<String, String>{ 'id' => ava }, 200);
            System.assertEquals(3, ((List<Object>) p.get('events')).size(), 'every event but the private one: ' + p.get('events'));
            System.assertEquals('2026-12-23', p.get('agreedVersion'));
            System.assertEquals(0, ((List<Object>) p.get('notes')).size());

            p = call('POST', 'note', null, note(ava, pantry, 'Great job', new List<String>{ TYPE_B, TYPE_A }, ' Ran the line alone. '), 200);
            Map<String, Object> n = (Map<String, Object>) ((List<Object>) p.get('notes'))[0];
            System.assertEquals('Ran the line alone.', n.get('text'));
            System.assertEquals(pantry, n.get('eventId'));
            System.assertEquals('Zz ZZTEST note', n.get('by'));
            System.assertEquals(new Set<Object>{ TYPE_A, TYPE_B }, new Set<Object>((List<Object>) n.get('types')));
            call('POST', 'note', null, note(ben, null, 'Had problems', new List<String>(), null), 200);
            call('POST', 'note', null, note(cal, null, null, new List<String>{ TYPE_A }, null), 200);

            Map<String, Object> r = row(get('event', new Map<String, String>{ 'id' => pantry }, 200), 'people', 'personId', ava);
            System.assertEquals(1, num(r.get('great')));
            System.assertEquals(new List<Object>{ TYPE_A, TYPE_B }, r.get('types'), 'in the list\'s order');
            Map<String, Object> asked = call('POST', 'people', null, new Map<String, Object>{ 'type' => TYPE_A }, 200);
            System.assertEquals(ava, ((Map<String, Object>) ((List<Object>) asked.get('people'))[0]).get('personId'), 'great jobs first');
            System.assertNotEquals(null, row(asked, 'people', 'personId', cal), 'someone to ask who has not signed up for anything');
            System.assertEquals(null, row(asked, 'people', 'personId', ben));
            Map<String, Object> named = call('POST', 'people', null, new Map<String, Object>{ 'q' => 'ZZTESTSign' }, 200);
            System.assertEquals(1, num(row(named, 'people', 'personId', ava).get('came')));
            System.assertEquals(3, num(row(named, 'people', 'personId', ava).get('events')), 'the last two years, never a private one or a mailing');
            System.assertEquals(1, num(row(named, 'people', 'personId', ben).get('problems')));
            System.assertEquals(null, row(named, 'people', 'personId', cal), 'only invited');
            System.assertNotEquals(null, row(call('POST', 'people', null, new Map<String, Object>{ 'q' => 'z' }, 200), 'people', 'personId', ava), 'one letter: the start of a last name');
            System.assertEquals(null, row(call('POST', 'people', null, new Map<String, Object>{ 'q' => 's' }, 200), 'people', 'personId', ava), 'one letter: not the middle of a name');
            System.assertEquals(0, ((List<Object>) call('POST', 'people', null, new Map<String, Object>{ 'q' => '%' }, 200).get('people')).size(), 'a wildcard is just a character');

            for (Map<String, Object> bad : new List<Map<String, Object>>{
                note(ava, pantry, 'Terrible', null, null), note(ava, pantry, null, new List<String>{ 'Anything' }, null), note(ava, pantry, null, new List<String>{ TYPE_A, TYPE_A }, null),
                note(ava, pantry, null, null, null), note(ava, pantry, null, null, '   '), note(ava, pantry, null, null, 'x'.repeat(1001)), note(cal, pantry, 'Good job', null, null),
                note(pantry, pantry, 'Good job', null, null), new Map<String, Object>{ 'contactId' => ava, 'rating' => 'Good job', 'by' => 'someone' }
            }) call('POST', 'note', null, bad, 400);
            call('POST', 'note', null, note(ava, secret, 'Good job', null, null), 404);
            call('POST', 'note', null, 'not json', 400);
            call('POST', 'event', null, note(ava, cookout, 'Good job', null, null), 404);

            p = call('POST', 'remove', null, new Map<String, Object>{ 'noteId' => n.get('id') }, 200);
            System.assertEquals(0, ((List<Object>) p.get('notes')).size());
            call('POST', 'remove', null, new Map<String, Object>{ 'noteId' => n.get('id') }, 404);
            call('POST', 'remove', null, new Map<String, Object>{ 'noteId' => ava }, 400);
        }
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Event_Note__c], 'Salesforce keeps a removed note');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Event_Note__c WHERE Removed__c = true]);
    }

    @IsTest static void nobodySeesOrWritesNotesAboutThemselves() {
        User u = WCF_AppTestRoles.staff('self', PERMS);
        Id pantry = ev('ZZTEST Pantry - 3/24/27'), ava = who('ZZTESTSignOne');
        update new Contact(Id = ava, WCF_Staff_User__c = u.Id);
        WCF_Event_Note__c n = new WCF_Event_Note__c(Contact__c = ava, Campaign__c = pantry, Rating__c = 'Had problems', Prioritize_For__c = TYPE_A);
        insert n;
        WCF_AppSafety.reset();
        System.runAs(u) {
            System.assertEquals('own_record', get('person', new Map<String, String>{ 'id' => ava }, 403).get('error'));
            System.assertEquals('own_record', call('POST', 'note', null, note(ava, pantry, 'Great job', null, null), 403).get('error'));
            call('POST', 'remove', null, new Map<String, Object>{ 'noteId' => n.Id }, 404);
            Map<String, Object> r = row(get('event', new Map<String, String>{ 'id' => pantry }, 200), 'people', 'personId', ava);
            System.assertEquals(true, r.get('own'));
            System.assertEquals(0, num(r.get('notes')), 'not even that there is one');
            System.assertEquals(null, row(call('POST', 'people', null, new Map<String, Object>{ 'type' => TYPE_A }, 200), 'people', 'personId', ava));
        }
    }

    @IsTest static void onlyTheEventRoleOpensNotesAndAgreements() {
        Set<String> sets = new Set<String>();
        // A group (a track, for example) opens them only by holding the role itself, so groups are not counted.
        for (ObjectPermissions o : [SELECT Parent.Name FROM ObjectPermissions WHERE Parent.IsOwnedByProfile = false AND Parent.PermissionSetGroupId = null AND Parent.Name LIKE 'WCF%'
            AND SobjectType IN ('WCF_Event_Note__c', 'WCF_Volunteer_Agreement__c')]) sets.add(o.Parent.Name);
        System.assertEquals(new Set<String>{ 'WCF_Volunteer_Staff' }, sets);
    }
}
