/** WCF_AppInvites: what is asked before app invitations go out together, and before the daily reminder. */
@IsTest
private class WCF_AppInvitesTest {
    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'ZZTEST In', Email = 'zz.inv.in@example.com', Interest_Date__c = Date.today()),
            new Contact(FirstName = 'Bo', LastName = 'ZZTEST Friend', Email = 'zz.inv.friend@example.com'),
            new Contact(FirstName = 'Cy', LastName = 'ZZTEST Twin', Email = 'ZZ.inv.IN@example.com'),
            new Contact(FirstName = 'Di', LastName = 'ZZTEST Stop', Email = 'zz.inv.stop@example.com', npsp__Do_Not_Contact__c = true, Interest_Date__c = Date.today()),
            new Contact(FirstName = 'Ed', LastName = 'ZZTEST Quiet', Email = 'zz.inv.quiet@example.com', HasOptedOutOfEmail = true, Interest_Date__c = Date.today()),
            new Contact(FirstName = 'Flo', LastName = 'ZZTEST Blank', Interest_Date__c = Date.today())
        };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }

    static Map<String, Object> call(String uri, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = 'POST';
        req.requestURI = '/services/apexrest' + uri;
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        if (uri.startsWith('/wcfapp/')) WCF_AppInvites.doPost(); else WCF_MemberApi.doPost();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> check(Object ids, Integer expected) { return call('/wcfapp/v1/invites/check', new Map<String, Object>{ 'ids' => ids }, expected); }
    static Map<String, Object> reach(Object ids, Integer expected) { return call('/wcfmember/v1/invited', new Map<String, Object>{ 'contacts' => ids }, expected); }
    static Map<Object, Map<String, Object>> byId(Map<String, Object> r, String key) {
        Map<Object, Map<String, Object>> out = new Map<Object, Map<String, Object>>();
        for (Object o : (List<Object>) r.get('people')) out.put(((Map<String, Object>) o).get(key), (Map<String, Object>) o);
        return out;
    }

    @IsTest static void saysWhoMayBeEmailed() {
        Id inn = who('In'), friend = who('Friend'), stop = who('Stop'), quiet = who('Quiet'), blank = who('Blank');
        User boss = WCF_AppTestRoles.staff('invboss', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        Test.startTest();
        System.runAs(boss) {
            WCF_AppSafety.reset();
            Map<Object, Map<String, Object>> p = byId(check(new List<Id>{ inn, friend, stop, quiet, blank }, 200), 'id');
            System.assertEquals(5, p.size());
            System.assertEquals(new Map<String, Object>{ 'id' => String.valueOf(inn), 'own' => false, 'name' => 'Ann ZZTEST In', 'email' => 'zz.inv.in@example.com', 'stop' => null, 'participant' => true, 'sameEmail' => 2 }, p.get(inn));
            System.assertEquals(new List<Object>{ false, 1 }, new List<Object>{ p.get(friend).get('participant'), p.get(friend).get('sameEmail') }, 'a friend of WCF is not a participant');
            System.assertEquals('do_not_contact', p.get(stop).get('stop'));
            System.assertEquals('email_opt_out', p.get(quiet).get('stop'));
            System.assertEquals(new List<Object>{ null, 0 }, new List<Object>{ p.get(blank).get('email'), p.get(blank).get('sameEmail') });
        }
        Test.stopTest();
    }

    @IsTest static void onlyAdminsAndTheResiliencyTrack() {
        Id inn = who('In');
        User plain = WCF_AppTestRoles.staff('invplain', new List<String>{ WCF_AppTestRoles.APP }), other = WCF_AppTestRoles.onTrack('invother', 'WCF_Facilitator_Track'),
            resiliency = WCF_AppTestRoles.onTrack('invres', 'WCF_Resiliency_Track');
        Test.startTest();
        System.runAs(other) { WCF_AppSafety.reset(); check(new List<Id>{ inn }, 403); }
        System.runAs(resiliency) { WCF_AppSafety.reset(); System.assertEquals(1, byId(check(new List<Id>{ inn }, 200), 'id').size()); }
        // Someone with the app and no more is an admin only where their profile makes them one (WCF_Admins).
        System.runAs(plain) { WCF_AppSafety.reset(); check(new List<Id>{ inn }, WCF_Admins.me() ? 200 : 403); }
        Test.stopTest();
    }

    @IsTest static void whoToCallHasANameAndANumber() {
        Id inn = who('In'), friend = who('Friend'), stop = who('Stop');
        // Salesforce's nonprofit package keeps Phone the same as the preferred kind of phone, so the two only differ when that is another kind.
        update new List<Contact>{ new Contact(Id = inn, npe01__PreferredPhone__c = 'Home', HomePhone = '555-010-0001', MobilePhone = '555-010-0002'), new Contact(Id = friend, npe01__PreferredPhone__c = 'Mobile', HomePhone = '555-010-0003'), new Contact(Id = stop, Phone = '555-010-0004') };
        User boss = WCF_AppTestRoles.staff('invcall', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }), other = WCF_AppTestRoles.onTrack('invcallno', 'WCF_Facilitator_Track');
        Test.startTest();
        System.runAs(boss) {
            WCF_AppSafety.reset();
            Map<Object, Map<String, Object>> p = byId(call('/wcfapp/v1/invites/who', new Map<String, Object>{ 'ids' => new List<Id>{ inn, friend, stop } }, 200), 'id');
            System.assertEquals(new Map<String, Object>{ 'id' => String.valueOf(inn), 'name' => 'Ann ZZTEST In', 'phone' => '555-010-0002', 'stop' => false }, p.get(inn));
            System.assertEquals('555-010-0003', p.get(friend).get('phone'));
            System.assertEquals(new List<Object>{ null, true }, new List<Object>{ p.get(stop).get('phone'), p.get(stop).get('stop') }, 'nobody is told to call someone who must not be contacted');
        }
        System.runAs(other) { WCF_AppSafety.reset(); call('/wcfapp/v1/invites/who', new Map<String, Object>{ 'ids' => new List<Id>{ inn } }, 403); }
        Test.stopTest();
    }

    @IsTest static void nobodysOwnRecord() {
        User me = WCF_AppTestRoles.staff('invown', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        Contact c = new Contact(FirstName = 'Own', LastName = 'ZZTEST Own', Email = me.Email, Interest_Date__c = Date.today());
        insert c;
        System.runAs(me) {
            WCF_AppSafety.reset();
            System.assertEquals(new Map<String, Object>{ 'id' => String.valueOf(c.Id), 'own' => true }, byId(check(new List<Id>{ c.Id }, 200), 'id').get(c.Id), 'said, with nothing from the record');
            System.assertEquals(0, byId(call('/wcfapp/v1/invites/who', new Map<String, Object>{ 'ids' => new List<Id>{ c.Id } }, 200), 'id').size());
        }
    }

    @IsTest static void badQuestionsAreRefused() {
        Id inn = who('In');
        List<Id> many = new List<Id>(new Map<Id, Contact>([SELECT Id FROM Contact WHERE LastName LIKE 'ZZTEST%']).keySet());
        System.assert(many.size() > WCF_AppInvites.MAX_CHECK);
        for (Object bad : new List<Object>{ null, 'x', new List<Object>(), new List<Object>{ 'nope' }, new List<Object>{ inn, inn }, new List<Object>{ UserInfo.getUserId() }, many }) check(bad, 400);
        call('/wcfapp/v1/invites/send', new Map<String, Object>{ 'ids' => new List<Id>{ inn } }, 404);
    }

    @IsTest static void theReminderGetsAnAddressOrNone() {
        Id inn = who('In'), stop = who('Stop'), quiet = who('Quiet'), gone = who('Twin');
        delete new Contact(Id = gone);
        Map<Object, Map<String, Object>> p = byId(reach(new List<Id>{ inn, stop, quiet, gone }, 200), 'contactId');
        System.assertEquals(3, p.size(), 'someone who isn\'t here any more is left out');
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(inn), 'email' => 'zz.inv.in@example.com', 'stop' => null }, p.get(inn), 'never a name');
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(stop), 'email' => null, 'stop' => 'do_not_contact' }, p.get(stop));
        System.assertEquals(new Map<String, Object>{ 'contactId' => String.valueOf(quiet), 'email' => null, 'stop' => 'email_opt_out' }, p.get(quiet));
        for (Object bad : new List<Object>{ null, new List<Object>(), new List<Object>{ 'nope' } }) reach(bad, 400);
    }
}
