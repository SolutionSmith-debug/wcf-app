/** WCF_AppHours: who may approve volunteer hours, and what happens when they do. Made-up people. */
@IsTest
private class WCF_AppHoursTest {
    static final String COMMUNITY = 'WCF_Community_Track';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Vera', LastName = 'ZZTEST StaffHours', Email = 'zz.staff.hours@example.org'), new Contact(FirstName = 'Self', LastName = 'ZZTEST OwnHours') };
        insert cs;
        for (Contact c : cs) WCF_VolunteerHours.log(c.Id, WCF_VolunteerHours.read(work('Answered phones'), 365));
    }
    @IsTest static void whoeverMayNotBeEmailedComesWithoutAnAddressAndSaysWhy() {
        Id p = who('ZZTEST StaffHours');
        User cr = WCF_AppTestRoles.onTrack('hrsmail', COMMUNITY);
        for (Contact c : new List<Contact>{ new Contact(HasOptedOutOfEmail = true), new Contact(npsp__Do_Not_Contact__c = true), new Contact(npsp__Deceased__c = true), new Contact() }) {
            String why = c.npsp__Deceased__c == true ? 'record' : c.HasOptedOutOfEmail == true || c.npsp__Do_Not_Contact__c == true ? 'asked' : null;
            update new Contact(Id = p, HasOptedOutOfEmail = c.HasOptedOutOfEmail == true, npsp__Do_Not_Contact__c = c.npsp__Do_Not_Contact__c == true, npsp__Deceased__c = c.npsp__Deceased__c == true);
            System.runAs(cr) {
                Map<String, Object> one = call('GET', 'person', new Map<String, String>{ 'id' => p }, null, 200);
                System.assertEquals(why, one.get('noMail'));
                System.assertEquals(why == null ? 'zz.staff.hours@example.org' : null, one.get('email'), String.valueOf(why));
            }
        }
    }

    static Map<String, Object> work(String details) {
        return new Map<String, Object>{ 'day' => String.valueOf(WCF_AppApi.todayEt().addDays(-2)), 'hours' => 4, 'kind' => 'Office and admin work', 'place' => 'My workplace', 'details' => details, 'signature' => 'Robin Sample' };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Id entryOf(Id p) { return [SELECT Id FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :p AND GW_Volunteers__Status__c = :WCF_VolunteerHours.WAITING LIMIT 1].Id; }
    static Map<String, Object> call(String method, String path, Map<String, String> params, Map<String, Object> body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfhours/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppHours.doGet(); else WCF_AppHours.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, path + ' ' + raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static Map<String, Object> yes(Id entry, String details) {
        Map<String, Object> b = work(details);
        b.put('id', entry);
        return b;
    }

    @IsTest static void communityRelationsApprovesAsChanged() {
        Id p = who('ZZTEST StaffHours'), entry = entryOf(p);
        User cr = WCF_AppTestRoles.onTrack('hrs', COMMUNITY);
        System.runAs(cr) {
            Map<String, Object> w = call('GET', 'waiting', null, null, 200);
            System.assertEquals(2, ((List<Object>) w.get('waiting')).size(), JSON.serialize(w));
            System.assertEquals(null, w.get('signer'), 'a shared sign-in types the name');
            Map<String, Object> unsigned = yes(entry, 'Answered phones');
            for (Object bad : new List<Object>{ null, ' ', '-', 'x', 7 }) {
                unsigned.put('signature', bad);
                System.assertEquals('bad_signature', call('POST', 'approve', null, unsigned, 400).get('error'));
            }
            Map<String, Object> b = yes(entry, 'Answered phones, two mornings');
            b.put('hours', 3.5);
            System.assertEquals(String.valueOf(p), call('POST', 'approve', null, b, 200).get('personId'));
            System.assertEquals('not_waiting', call('POST', 'approve', null, b, 400).get('error'));
        }
        GW_Volunteers__Volunteer_Hours__c h = [SELECT GW_Volunteers__Status__c, GW_Volunteers__Hours_Worked__c, Hours_Sent__c, Work_Details__c, Reviewed_By__c, Signed_By__c, Signed_On__c, Signed_Account__c FROM GW_Volunteers__Volunteer_Hours__c WHERE Id = :entry];
        System.assertEquals('Completed', h.GW_Volunteers__Status__c);
        System.assertEquals(3.5, h.GW_Volunteers__Hours_Worked__c);
        System.assertEquals(4, h.Hours_Sent__c, 'what the volunteer sent is kept');
        System.assertEquals(cr.Id, h.Reviewed_By__c);
        System.assertEquals('Robin Sample', h.Signed_By__c);
        System.assertEquals(WCF_AppApi.todayEt(), h.Signed_On__c);
        System.assertEquals(cr.Id, h.Signed_Account__c);
        System.assertEquals(3.5, [SELECT GW_Volunteers__Volunteer_Hours__c FROM Contact WHERE Id = :p].GW_Volunteers__Volunteer_Hours__c);
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember WHERE ContactId = :p], 'never an event sign-up');
    }

    @IsTest static void staffAddHoursAndLeaveSomeOut() {
        Id p = who('ZZTEST StaffHours'), entry = entryOf(p);
        System.runAs(WCF_AppTestRoles.onTrack('hrsadd', COMMUNITY)) {
            call('POST', 'decline', null, new Map<String, Object>{ 'id' => entry }, 200);
            Map<String, Object> b = work('Packed boxes');
            b.put('contactId', p);
            call('POST', 'add', null, b, 200);
            System.assertEquals('duplicate', call('POST', 'add', null, b, 400).get('error'));
            b.put('hours', 30);
            System.assertEquals('bad_hours', call('POST', 'add', null, b, 400).get('error'));
            Map<String, Object> one = call('GET', 'person', new Map<String, String>{ 'id' => p }, null, 200);
            System.assertEquals(1, ((List<Object>) one.get('approved')).size(), 'approved only');
            System.assertEquals('zz.staff.hours@example.org', one.get('email'));
            // The Volunteers page lists it by the kind of work, not as an event.
            Map<String, Object> row = (Map<String, Object>) ((List<Object>) WCF_AppEvents.hoursLog().get('rows'))[0];
            System.assertEquals('Office and admin work', row.get('event'));
            System.assertEquals(null, row.get('eventId'));
            call('GET', 'person', new Map<String, String>{ 'id' => 'nope' }, null, 404);
            call('GET', 'nothing', null, null, 404);
            call('POST', 'nothing', null, b, 404);
        }
        System.assertEquals('Canceled', [SELECT GW_Volunteers__Status__c FROM GW_Volunteers__Volunteer_Hours__c WHERE Id = :entry].GW_Volunteers__Status__c);
    }

    @IsTest static void signsForWhatNobodySigned() {
        Id p = who('ZZTEST StaffHours'), entry = entryOf(p);
        // Approved before hours were signed for.
        update new GW_Volunteers__Volunteer_Hours__c(Id = entry, GW_Volunteers__Status__c = WCF_VolunteerHours.APPROVED);
        User sa = WCF_AppTestRoles.staff('hrssign', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff', 'WCF_Super_Admin' });
        System.runAs(sa) {
            System.assertEquals(UserInfo.getName(), call('GET', 'waiting', null, null, 200).get('signer'), 'their own name is filled in');
            Map<String, Object> b = new Map<String, Object>{ 'contactId' => p, 'signature' => '' };
            System.assertEquals('bad_signature', call('POST', 'sign', null, b, 400).get('error'));
            b.put('signature', ' Jo   Sample ');
            System.assertEquals(1, call('POST', 'sign', null, b, 200).get('signed'));
            b.put('signature', 'Someone Else');
            System.assertEquals(0, call('POST', 'sign', null, b, 200).get('signed'), 'a signature is never replaced');
            Map<String, Object> row = (Map<String, Object>) ((List<Object>) call('GET', 'person', new Map<String, String>{ 'id' => p }, null, 200).get('approved'))[0];
            System.assertEquals('Jo Sample', row.get('signedBy'));
            System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), row.get('signedOn'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM CampaignMember WHERE ContactId = :p], 'never an event sign-up');
    }

    @IsTest static void nobodyDecidesOnTheirOwn() {
        Id p = who('ZZTEST OwnHours'), entry = entryOf(p);
        User sa = WCF_AppTestRoles.staff('hrsown', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff', 'WCF_Super_Admin' });
        update new Contact(Id = p, Email = sa.Email);
        WCF_AppSafety.reset();
        System.runAs(sa) {
            Map<String, Object> b = work('Mine');
            b.put('contactId', p);
            System.assertEquals('own_record', call('POST', 'approve', null, yes(entry, 'Mine'), 403).get('error'));
            System.assertEquals('own_record', call('POST', 'decline', null, new Map<String, Object>{ 'id' => entry }, 403).get('error'));
            System.assertEquals('own_record', call('POST', 'add', null, b, 403).get('error'));
            System.assertEquals('own_record', call('POST', 'sign', null, b, 403).get('error'));
            System.assertEquals('own_record', call('GET', 'person', new Map<String, String>{ 'id' => p }, null, 403).get('error'));
            Integer mine = 0;
            for (Object o : (List<Object>) call('GET', 'waiting', null, null, 200).get('waiting')) if (((Map<String, Object>) o).get('own') == true) mine++;
            System.assertEquals(1, mine);
            // My work: the other person's entry only.
            List<Object> rows = (List<Object>) ((Map<String, Object>) WCF_AppTodo.everything().get('areas')).get('hoursToApprove');
            System.assertEquals(1, rows.size());
            System.assertEquals(new Set<String>{ 'id', 'who', 'since' }, ((Map<String, Object>) rows[0]).keySet(), 'never the hours or what was done');
        }
    }

    @IsTest static void otherStaffAreRefused() {
        Id p = who('ZZTEST StaffHours'), entry = entryOf(p);
        for (User u : new List<User>{ WCF_AppTestRoles.staff('hrsvol', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' }), WCF_AppTestRoles.onTrack('hrsres', 'WCF_Resiliency_Track') }) {
            System.runAs(u) {
                call('GET', 'waiting', null, null, 403);
                call('GET', 'person', new Map<String, String>{ 'id' => p }, null, 403);
                call('POST', 'approve', null, yes(entry, 'Answered phones'), 403);
                call('POST', 'sign', null, new Map<String, Object>{ 'contactId' => p, 'signature' => 'Robin Sample' }, 403);
                System.assert(!((Map<String, Object>) WCF_AppTodo.everything().get('areas')).containsKey('hoursToApprove'));
            }
        }
        System.assertEquals(WCF_VolunteerHours.WAITING, [SELECT GW_Volunteers__Status__c FROM GW_Volunteers__Volunteer_Hours__c WHERE Id = :entry].GW_Volunteers__Status__c);
    }
}
