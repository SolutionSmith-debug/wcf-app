/** Reaching someone from a follow-up (WCF_AppReach) and reading it in the app (WCF_MemberFromWcf). Nothing is ever emailed here: the app sends. */
@IsTest
private class WCF_AppReachTest {
    static User resp;
    static User responder() { if (resp == null) resp = WCF_AppTestRoles.runnerAsResponder(); return resp; }

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Zz', LastName = 'ReachOne', Email = 'zz.reachone@example.com', MobilePhone = '555-010-1000'),
            new Contact(FirstName = 'Yy', LastName = 'ReachTwo', Email = 'zz.reachtwo@example.com')
        };
        insert cs;
        Lead l = new Lead(FirstName = 'Zz', LastName = 'ReachLead', Company = 'ZZTEST', Email = 'zz.reachlead@example.com', Phone = '555-010-2000');
        insert l;
        delete [SELECT Id FROM WCF_Outreach__c WHERE Contact__c IN :cs OR Lead__c = :l.Id];
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Contact__c = cs[0].Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = cs[1].Id, Reason__c = 'New Interest', Status__c = 'Follow-up Complete', Opened_On__c = System.now()),
            new WCF_Outreach__c(Lead__c = l.Id, Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = System.now())
        };
    }
    static WCF_Outreach__c risk() { return [SELECT Id, Status__c, Log__c, Last_Update_By__c, Contact__c FROM WCF_Outreach__c WHERE Contact__r.LastName = 'ReachOne' AND Reason__c = 'High-Risk Result']; }

    static Map<String, Object> call(User u, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappreach/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppReach.doGet(); else WCF_AppReach.doPost(); }
        return said();
    }
    static Map<String, Object> said() {
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> ways(Id oid) { return call(responder(), 'GET', 'ways', new Map<String, String>{ 'id' => oid }, null); }
    static Map<String, Object> start(Id oid, String way, String text, String key) {
        return call(responder(), 'POST', 'start', null, new Map<String, Object>{ 'id' => oid, 'way' => way, 'text' => text, 'key' => key });
    }
    static Map<String, Object> done(Object message, String result) { return call(responder(), 'POST', 'done', null, new Map<String, Object>{ 'message' => message, 'result' => result }); }
    static Map<String, Object> member(String method, String path, Id contact, String to) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/from-wcf' + path;
        req.httpMethod = method;
        if (method == 'GET') req.params.put('contact', contact);
        else req.requestBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{ 'contact' => contact, 'to' => to }));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberFromWcf.doGet(); else WCF_MemberFromWcf.doPost();
        return said();
    }

    /** The intake saves the number someone types as Home Phone, and it may be the only one (found in the intake rehearsal, Dec 31 2026). */
    @IsTest static void theNumberFromTheIntakeIsTheOneToCall() {
        WCF_Outreach__c o = risk();
        update new Contact(Id = o.Contact__c, npe01__PreferredPhone__c = 'Mobile', MobilePhone = null, Phone = null, HomePhone = '555-010-3000');
        System.assertEquals('555-010-3000', ways(o.Id).get('phone'));
        System.runAs(responder()) { System.assertEquals('555-010-3000', ((Map<String, Object>) WCF_AppApi.person(o.Contact__c).get('person')).get('phone')); }
        System.assertEquals('555-010-1000', WCF_AppApi.phoneOf(new Contact(MobilePhone = '555-010-1000', HomePhone = '555-010-3000')), 'a mobile number still comes first');
        System.assertEquals(null, WCF_AppApi.phoneOf(null));
    }

    @IsTest static void anEmailIsLoggedAsATryAndTheFollowUpStaysOpen() {
        WCF_Outreach__c o = risk();
        Map<String, Object> w = ways(o.Id);
        System.assertEquals(200, w.get('_status'), String.valueOf(w));
        System.assertEquals('zz.reachone@example.com', w.get('email'));
        System.assertEquals('555-010-1000', w.get('phone'));
        System.assertEquals(true, w.get('sensitive'));
        System.assertEquals(WCF_AppTracks.SAFETY, w.get('track'), 'no program address for a flagged follow-up');
        Test.startTest();
        Map<String, Object> s = start(o.Id, 'email', 'Hi Zz,\nPlease call us.', 'aaaaaaaa-aaaa-aaaa');
        System.assertEquals(200, s.get('_status'), String.valueOf(s));
        System.assertEquals(true, s.get('fresh'));
        System.assertEquals('Sending', s.get('state'));
        String before = risk().Log__c;
        System.assert(before == null || !before.contains('Please call us'), 'nothing is logged before it went');
        Map<String, Object> d = done(s.get('message'), 'sent');
        System.assertEquals(200, d.get('_status'), String.valueOf(d));
        Map<String, Object> again = start(o.Id, 'email', 'Hi Zz,\nPlease call us.', 'aaaaaaaa-aaaa-aaaa');
        done(s.get('message'), 'sent');
        Test.stopTest();
        System.assertEquals(s.get('message'), again.get('message'), 'the same press is the same message');
        System.assertEquals(false, again.get('fresh'));
        System.assertEquals('Sent', again.get('state'));
        System.assertEquals(400, start(o.Id, 'email', 'Other words', 'aaaaaaaa-aaaa-aaaa').get('_status'), 'a key never stands for other words');
        o = risk();
        System.assertEquals('Pending Outreach', o.Status__c, 'a message never closes a follow-up');
        System.assertEquals(1, o.Log__c.countMatches('Sent an email: Hi Zz, Please call us.'), o.Log__c);
        System.assertEquals(UserInfo.getName(), o.Last_Update_By__c);
    }

    @IsTest static void theListSaysHowManyOlderMessagesItLeavesOut() {
        Id cid = risk().Contact__c;
        List<WCF_Staff_Message__c> all = new List<WCF_Staff_Message__c>();
        for (Integer i = 0; i < 53; i++) all.add(new WCF_Staff_Message__c(Contact__c = cid, Way__c = 'App', State__c = 'Sent', Body__c = 'Words ' + i, Sent_On__c = System.now().addDays(-i - 1), Read_On__c = System.now()));
        // One that went by email isn't on their page, so it isn't missing from it.
        all.add(new WCF_Staff_Message__c(Contact__c = cid, Way__c = 'Email', State__c = 'Sent', Body__c = 'By email', Sent_On__c = System.now().addDays(-90)));
        insert all;
        Map<String, Object> d = member('GET', '', cid, null);
        System.assertEquals(200, d.get('_status'), String.valueOf(d));
        System.assertEquals(50, ((List<Object>) d.get('messages')).size());
        System.assertEquals(3, d.get('missing'));
        delete new List<WCF_Staff_Message__c>{ all[0], all[1], all[2] };
        System.assertEquals(0, member('GET', '', cid, null).get('missing'), 'all 50 that are left are listed');
    }

    @IsTest static void heldAndFailedSayWhatHappened() {
        Id oid = risk().Id;
        Map<String, Object> held = start(oid, 'email', 'Held one', 'bbbbbbbb-bbbb-bbbb'), failed = start(oid, 'email', 'Failed one', 'cccccccc-cccc-cccc');
        done(held.get('message'), 'held');
        done(failed.get('message'), 'failed');
        String log = risk().Log__c;
        System.assert(log.contains('not delivered') && log.contains('Held one'), log);
        System.assert(!log.contains('Failed one'), 'a message that did not go is not logged as a try');
        Map<String, Object> again = start(oid, 'email', 'Failed one', 'cccccccc-cccc-cccc');
        System.assertEquals(true, again.get('fresh'), 'a failed one can be sent again');
    }

    @IsTest static void aCallThatDidNotGetThroughStaysOpen() {
        Id oid = risk().Id;
        System.assertEquals(200, call(responder(), 'POST', 'call', null, new Map<String, Object>{ 'id' => oid, 'result' => 'voicemail', 'note' => 'Asked them to ring back' }).get('_status'));
        System.assertEquals(200, call(responder(), 'POST', 'call', null, new Map<String, Object>{ 'id' => oid, 'result' => 'no_answer', 'note' => null }).get('_status'));
        WCF_Outreach__c o = risk();
        System.assert(o.Log__c.contains('Called, left a voicemail: Asked them to ring back') && o.Log__c.contains('Called, no answer'), o.Log__c);
        System.assertEquals('Pending Outreach', o.Status__c);
        System.assertEquals(400, call(responder(), 'POST', 'call', null, new Map<String, Object>{ 'id' => oid, 'result' => 'spoke' }).get('_status'));
    }

    @IsTest static void theSameCallSentAgainIsLoggedOnce() {
        Id oid = risk().Id;
        Map<String, Object> b = new Map<String, Object>{ 'id' => oid, 'result' => 'voicemail', 'note' => 'ZZ once', 'key' => '00000000-0000-4000-8000-000000000001' };
        for (Integer i = 0; i < 2; i++) System.assertEquals(200, call(responder(), 'POST', 'call', null, b).get('_status'));
        System.assertEquals(1, risk().Log__c.countMatches('ZZ once'));
        b.put('key', '00000000-0000-4000-8000-000000000002');
        call(responder(), 'POST', 'call', null, b);
        System.assertEquals(2, risk().Log__c.countMatches('ZZ once'), 'another call is another line');
    }

    @IsTest static void inTheAppOnlyTheyReadItAndNeverWhoWrote() {
        WCF_Outreach__c o = risk();
        Id other = [SELECT Id FROM Contact WHERE LastName = 'ReachTwo'].Id;
        Map<String, Object> s = start(o.Id, 'app', 'Please call us.', 'dddddddd-dddd-dddd');
        System.assertEquals(0, ((List<Object>) member('GET', '', o.Contact__c, null).get('messages')).size(), 'not before it is sent');
        done(s.get('message'), 'sent');
        done(start(o.Id, 'email', 'By email only', 'eeeeeeee-eeee-eeee').get('message'), 'sent');
        Map<String, Object> r = member('GET', '', o.Contact__c, null);
        System.assertEquals(1, r.get('unread'));
        Map<String, Object> m = (Map<String, Object>) ((List<Object>) r.get('messages'))[0];
        System.assertEquals(new Set<String>{ 'on', 'text', 'seen' }, m.keySet());
        System.assertEquals('Please call us.', m.get('text'));
        System.assert(!JSON.serialize(r).contains(UserInfo.getName()) && !JSON.serialize(r).contains('By email only'));
        System.assertEquals(0, member('GET', '', other, null).get('unread'), 'nobody else has it');
        member('POST', '/read', other, (String) m.get('on'));
        System.assertEquals(1, member('GET', '', o.Contact__c, null).get('unread'));
        System.assertEquals(0, member('POST', '/read', o.Contact__c, (String) m.get('on')).get('unread'));
        System.assertEquals(400, member('POST', '/read', o.Contact__c, 'yesterday').get('_status'));
        System.assertEquals(400, member('GET', '', o.Id, null).get('_status'), 'a Contact only');
        System.assertEquals(404, member('POST', '/other', o.Contact__c, null).get('_status'));
    }

    @IsTest static void refusesWhoAskedNotToBeContacted() {
        WCF_Outreach__c o = risk();
        update new Contact(Id = o.Contact__c, HasOptedOutOfEmail = true, DoNotCall = true);
        Map<String, Object> w = ways(o.Id);
        System.assertEquals('email_opt_out', w.get('emailStop'));
        System.assertEquals(true, w.get('doNotCall'));
        System.assertEquals('email_opt_out', start(o.Id, 'email', 'Hello', 'ffffffff-ffff-ffff').get('error'));
        System.assertEquals(200, start(o.Id, 'app', 'Hello', 'ffffffff-ffff-fff1').get('_status'));
        update new Contact(Id = o.Contact__c, npsp__Do_Not_Contact__c = true);
        System.assertEquals('do_not_contact', start(o.Id, 'app', 'Hello', 'ffffffff-ffff-fff2').get('error'));
        update new Contact(Id = o.Contact__c, npsp__Do_Not_Contact__c = false, HasOptedOutOfEmail = false, Email = null);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Staff_Message__c]);
    }

    @IsTest static void aWebsiteInquiryCanBeAnsweredToo() {
        Id oid = [SELECT Id FROM WCF_Outreach__c WHERE Lead__r.LastName = 'ReachLead'].Id;
        Map<String, Object> w = ways(oid);
        System.assertEquals('zz.reachlead@example.com', w.get('email'), String.valueOf(w));
        System.assertEquals(null, w.get('personId'));
        System.assertEquals(false, w.get('sensitive'));
        System.assertEquals('no_account', start(oid, 'app', 'Hello', 'gggggggg-gggg-gggg').get('error'));
        Map<String, Object> s = start(oid, 'email', 'Hello', 'gggggggg-gggg-ggg1');
        System.assertEquals(200, s.get('_status'), String.valueOf(s));
        System.assertEquals(200, done(s.get('message'), 'sent').get('_status'));
    }

    @IsTest static void onlyWhoMayWorkIt() {
        Id oid = risk().Id, shut = [SELECT Id FROM WCF_Outreach__c WHERE Contact__r.LastName = 'ReachTwo'].Id;
        System.assertEquals('closed', start(shut, 'email', 'Hello', 'hhhhhhhh-hhhh-hhhh').get('error'));
        Object message = start(oid, 'email', 'Mine', 'hhhhhhhh-hhhh-hhh1').get('message');
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        System.assertEquals(403, call(plain, 'GET', 'ways', new Map<String, String>{ 'id' => oid }, null).get('_status'), 'a flagged follow-up is for responders');
        System.assertEquals(403, call(plain, 'POST', 'start', null, new Map<String, Object>{ 'id' => oid, 'way' => 'email', 'text' => 'x', 'key' => 'hhhhhhhh-hhhh-hhh2' }).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'call', null, new Map<String, Object>{ 'id' => oid, 'result' => 'no_answer' }).get('_status'));
        System.assertEquals(404, call(plain, 'POST', 'done', null, new Map<String, Object>{ 'message' => message, 'result' => 'sent' }).get('_status'), 'someone else\'s message');
    }

    @IsTest static void refusesAnythingElseAndTooMany() {
        Id oid = risk().Id;
        System.assertEquals(400, start(oid, 'text', 'Hello', 'iiiiiiii-iiii-iiii').get('_status'));
        System.assertEquals(400, start(oid, 'email', ' ', 'iiiiiiii-iiii-iiii').get('_status'));
        System.assertEquals(400, start(oid, 'email', 'x'.repeat(1001), 'iiiiiiii-iiii-iiii').get('_status'));
        System.assertEquals(400, start(oid, 'email', 'Hello', 'short').get('_status'));
        System.assertEquals(400, ways(risk().Contact__c).get('_status'));
        System.assertEquals(404, call(responder(), 'POST', 'other', null, new Map<String, Object>()).get('_status'));
        List<WCF_Staff_Message__c> many = new List<WCF_Staff_Message__c>();
        for (Integer i = 0; i < WCF_AppReach.DAY_LIMIT; i++) many.add(new WCF_Staff_Message__c(Contact__c = risk().Contact__c, Outreach__c = oid, Way__c = 'Email', State__c = 'Sent', Body__c = 'x', Send_Key__c = 'zz' + i));
        insert many;
        System.assertEquals('too_many', start(oid, 'email', 'Hello', 'iiiiiiii-iiii-iiii').get('error'));
    }

    @IsTest static void theWorkListShowsHowToReachThem() {
        WCF_AppApi.Reach r;
        System.runAs(responder()) { r = WCF_AppApi.reach(risk().Id); }
        System.assertEquals('zz.reachone@example.com', r.email);
        System.assertEquals('555-010-1000', r.phone);
    }
}
