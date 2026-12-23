@IsTest
private class WCF_AppPromoteTest {
    /** An admin, with or without the website events permission set; Marketing User so campaigns can be made. */
    static User staff(Boolean withEvents) {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1];
        String u = 'zz.promote.' + (withEvents ? 'events' : 'plain') + '.' + System.currentTimeMillis() + '@example.com';
        User x = new User(Alias = withEvents ? 'zzprev' : 'zzprep', Email = u, Username = u, LastName = 'ZZTEST Promote', ProfileId = p.Id,
            UserPermissionsMarketingUser = true, TimeZoneSidKey = 'America/New_York', LocaleSidKey = 'en_US',
            EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert x;
            List<String> sets = new List<String>{ 'WCF_App_User' };
            if (withEvents) sets.add('WCF_Website_Events');
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (PermissionSet ps : [SELECT Id FROM PermissionSet WHERE Name IN :sets]) a.add(new PermissionSetAssignment(AssigneeId = x.Id, PermissionSetId = ps.Id));
            insert a;
        }
        return x;
    }
    static Map<String, Object> call(String method, String path, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfpromote/v1/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppPromote.doGet(); else WCF_AppPromote.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static Map<String, Object> form(String kind, String title) {
        return new Map<String, Object>{ 'id' => null, 'kind' => kind, 'title' => title, 'date' => String.valueOf(WCF_AppApi.todayEt().addDays(30)), 'endDate' => null,
            'time' => '6 to 9 PM', 'place' => 'Sample Hall, Jupiter', 'address' => '1 Sample Way, Jupiter, FL 33458', 'cost' => '$75 a seat', 'who' => 'Anyone 21 or older',
            'bring' => 'Cocktail attire', 'know' => 'Park behind the hall.\nCheck in at the front.', 'details' => 'Dinner and an auction.\nEveryone is welcome.', 'link' => 'https://example.com/tickets?a=1',
            'button' => 'Get tickets', 'image' => 'https://example.com/wp-content/uploads/a.jpg', 'listing' => 'Featured' };
    }

    @IsTest static void onlyPeopleWhoManageEvents() {
        System.runAs(staff(false)) {
            System.assertEquals(new Map<String, Object>{ 'canManage' => false, 'events' => new List<Object>() }, call('GET', 'events', null, 200));
            call('POST', 'event', form('event', 'ZZTEST Dinner'), 403);
        }
        System.assertEquals(0, [SELECT COUNT() FROM Campaign WHERE Name LIKE 'ZZTEST%']);
    }

    @IsTest static void addChangeAndTakeOutOfTheApp() {
        System.runAs(staff(true)) {
            Map<String, Object> e = (Map<String, Object>) call('POST', 'event', form('fundraiser', 'ZZTEST An Evening for Warriors'), 200).get('event');
            Id cid = (Id) e.get('id');
            Campaign c = [SELECT Name, RecordType.DeveloperName, IsActive, StartDate, EndDate, App_Listing__c, App_Title__c FROM Campaign WHERE Id = :cid];
            Date d = WCF_AppApi.todayEt().addDays(30);
            System.assertEquals('ZZTEST An Evening for Warriors - ' + d.month() + '/' + d.day() + '/' + String.valueOf(d.year()).right(2), c.Name);
            System.assertEquals('Fundraising', c.RecordType.DeveloperName);
            System.assertEquals(true, c.IsActive);
            System.assertEquals('ZZTEST An Evening for Warriors', e.get('title'));
            System.assertEquals('Featured', e.get('listing'));
            System.assertEquals(0, e.get('signUps'));
            System.assertEquals(null, e.get('endDate'), 'one day');
            System.assertEquals(1, WCF_MemberEvents.upcoming(cid).size(), 'people see it');
            Map<String, Object> sent = form('fundraiser', '');
            for (String k : new List<String>{ 'time', 'place', 'address', 'cost', 'who', 'bring', 'know', 'details' }) System.assertEquals(sent.get(k), e.get(k), k);

            Map<String, Object> f = form('volunteer', 'ZZTEST A Dinner');
            f.put('id', cid);
            f.put('listing', 'Hidden');
            f.put('link', null);
            f.put('button', null);
            f.put('time', null);
            f.put('cost', null);
            f.remove('address');
            e = (Map<String, Object>) call('POST', 'event', f, 200).get('event');
            System.assertEquals('fundraiser', e.get('kind'), 'the kind of an event does not change');
            System.assertEquals('ZZTEST A Dinner', e.get('title'));
            System.assertEquals(null, e.get('link'));
            System.assertEquals(null, e.get('cost'), 'taken off');
            System.assertEquals('1 Sample Way, Jupiter, FL 33458', e.get('address'), 'not sent, so not touched');
            System.assertEquals(c.Name, [SELECT Name FROM Campaign WHERE Id = :cid].Name, 'reports know it by its name');
            System.assertEquals(0, WCF_MemberEvents.upcoming(cid).size(), 'out of the app');
            Boolean listed = false;
            for (Object o : (List<Object>) call('GET', 'events', null, 200).get('events')) if (((Map<String, Object>) o).get('id') == cid) listed = true;
            System.assertEquals(true, listed, 'staff can still put it back');
        }
    }

    @IsTest static void volunteerEventsAreAlreadyInTheAppAndPrivateOnesNeverListed() {
        Contact p = new Contact(FirstName = 'Pat', LastName = 'PromoteVolunteer'), said = new Contact(FirstName = 'Rae', LastName = 'PromoteResponded'),
            asked = new Contact(FirstName = 'Ira', LastName = 'PromoteInvited'), left = new Contact(FirstName = 'Cam', LastName = 'PromoteCanceled');
        insert new List<Contact>{ p, said, asked, left };
        Id vol = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Id ev = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Event').getRecordTypeId();
        Date d = WCF_AppApi.todayEt().addDays(5);
        Campaign a = new Campaign(Name = 'ZZTEST Pantry - 3/24/27', RecordTypeId = vol, IsActive = true, StartDate = d, EndDate = d, Description = '1 to 4 PM, Sample Hall');
        Campaign b = new Campaign(Name = 'ZZTEST Invite only', RecordTypeId = ev, IsActive = true, StartDate = d, EndDate = d, App_Listing__c = 'Private');
        Campaign c = new Campaign(Name = 'ZZTEST Cookout', RecordTypeId = ev, IsActive = true, StartDate = d, EndDate = d);
        insert new List<Campaign>{ a, b, c };
        WCF_MemberEvents.haveStatuses(a.Id);
        insert new List<CampaignMember>{ new CampaignMember(CampaignId = a.Id, ContactId = p.Id, Status = 'Confirmed'), new CampaignMember(CampaignId = a.Id, ContactId = said.Id, Status = 'Responded'),
            new CampaignMember(CampaignId = a.Id, ContactId = asked.Id, Status = 'Sent'), new CampaignMember(CampaignId = a.Id, ContactId = left.Id, Status = 'Canceled') };
        System.runAs(staff(true)) {
            Map<Id, Map<String, Object>> rows = new Map<Id, Map<String, Object>>();
            for (Object o : (List<Object>) call('GET', 'events', null, 200).get('events')) rows.put((Id) ((Map<String, Object>) o).get('id'), (Map<String, Object>) o);
            System.assertEquals('Show', rows.get(a.Id).get('listing'));
            System.assertEquals('ZZTEST Pantry', rows.get(a.Id).get('title'));
            System.assertEquals('1 to 4 PM, Sample Hall', rows.get(a.Id).get('details'));
            System.assertEquals(2, rows.get(a.Id).get('signUps'), 'not the one only invited, or the one who canceled');
            System.assertEquals('Hidden', rows.get(c.Id).get('listing'));
            System.assertEquals(false, rows.containsKey(b.Id), 'a private event is not listed');
            Map<String, Object> f = form('event', 'ZZTEST Now public');
            f.put('id', b.Id);
            call('POST', 'event', f, 404);
        }
        System.assertEquals('Private', [SELECT App_Listing__c FROM Campaign WHERE Id = :b.Id].App_Listing__c);
    }

    @IsTest static void refusesAnythingElse() {
        System.runAs(staff(true)) {
            Map<String, Object> bad = new Map<String, Object>{ 'kind' => 'mailing', 'title' => '', 'date' => '2020-01-01', 'endDate' => '2020-01-01', 'time' => 'x'.repeat(61),
                'place' => 7, 'address' => 'x'.repeat(161), 'cost' => 'x'.repeat(61), 'who' => ' ', 'bring' => 'x'.repeat(256), 'know' => 'x'.repeat(501), 'details' => 'x'.repeat(1001), 'link' => 'http://example.com', 'image' => 'javascript:alert(1)', 'button' => 'Click me', 'listing' => 'Private' };
            for (String k : bad.keySet()) {
                Map<String, Object> f = form('event', 'ZZTEST Refused');
                f.put(k, bad.get(k));
                call('POST', 'event', f, 400);
            }
            Map<String, Object> f = form('event', 'ZZTEST Refused');
            f.put('button', null);
            System.assertEquals('bad_button', call('POST', 'event', f, 400).get('error'), 'a link needs its words');
            f = form('event', 'ZZTEST Refused');
            f.put('id', UserInfo.getUserId());
            call('POST', 'event', f, 404);
            f = form('event', 'ZZTEST Refused');
            f.put('ownerId', UserInfo.getUserId());
            call('POST', 'event', f, 400);
            call('POST', 'event', '[]', 400);
            call('POST', 'events', form('event', 'ZZTEST Refused'), 404);
            call('GET', 'event', null, 404);
        }
        System.assertEquals(0, [SELECT COUNT() FROM Campaign WHERE Name LIKE 'ZZTEST%']);
        System.assertEquals(80, WCF_AppPromote.nameFor('x'.repeat(80), Date.newInstance(2027, 3, 24)).length());
    }
}
