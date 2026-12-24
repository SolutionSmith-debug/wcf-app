/** The "Couldn't reach them" group and its automatic emails (WCF_OutreachRetry). Nothing is ever really sent here. */
@IsTest
private class WCF_OutreachRetryTest {
    static final String NONE = 'Unable to Reach';

    @TestSetup
    static void data() {
        insert new WCF_Retry_Rule__c(SetupOwnerId = UserInfo.getOrganizationId(), On__c = true, Deliver__c = true);
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Zz', LastName = 'RetryOne', Email = 'zz.retryone@example.com'),
            new Contact(FirstName = 'Yy', LastName = 'RetryTwo', Email = 'zz.retrytwo@example.com'), new Contact(FirstName = 'Xx', LastName = 'RetryNoMail') };
        insert cs;
        Lead l = new Lead(FirstName = 'Zz', LastName = 'RetryLead', Company = 'ZZTEST', Email = 'zz.retrylead@example.com');
        insert l;
        delete [SELECT Id FROM WCF_Outreach__c];
        insert new List<WCF_Outreach__c>{ row(cs[0].Id, 'High-Risk Result'), row(cs[0].Id, 'New Interest'), row(cs[1].Id, 'Service Dog Application'), row(cs[2].Id, 'New Interest'),
            new WCF_Outreach__c(Lead__c = l.Id, Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = System.now().addDays(-3)) };
    }
    static WCF_Outreach__c row(Id cid, String reason) { return new WCF_Outreach__c(Contact__c = cid, Reason__c = reason, Status__c = 'Pending Outreach', Opened_On__c = System.now().addDays(-3)); }
    static WCF_Outreach__c get(String lastName, String reason) {
        return Database.query(WCF_AppApi.OFIELDS + 'WHERE Reason__c = :reason AND (Contact__r.LastName = :lastName OR Lead__r.LastName = :lastName)');
    }
    static WCF_Outreach__c one() { return get('RetryOne', 'High-Risk Result'); }
    static void said(WCF_Outreach__c o, String status) {
        WCF_Outreach.setStatus([SELECT Id, Status__c, Log__c, Assessment_Result__c FROM WCF_Outreach__c WHERE Id = :o.Id], status, 'Zz Staff', 'Zz note');
    }
    static void missed(WCF_Outreach__c o) { said(o, NONE); }
    /** As if so many days had gone by since the last run. */
    static Integer morning(Integer days) {
        List<WCF_Outreach__c> rows = [SELECT Id, Retry_Next_On__c, Retry_Last_On__c FROM WCF_Outreach__c WHERE Retry_State__c = 'emailing'];
        for (WCF_Outreach__c o : rows) {
            o.Retry_Next_On__c = o.Retry_Next_On__c.addDays(-days);
            if (o.Retry_Last_On__c != null) o.Retry_Last_On__c = o.Retry_Last_On__c.addDays(-days);
        }
        update rows;
        WCF_OutreachRetry.testSent.clear();
        new WCF_OutreachRetryScheduler().execute(null);
        return WCF_OutreachRetry.testSent.size();
    }

    @IsTest static void joinsTheGroupAndLeavesItWhenReached() {
        WCF_Outreach__c o = one();
        System.assertEquals(null, WCF_OutreachRetry.trying(o));
        missed(o);
        o = one();
        System.assertEquals('emailing', o.Retry_State__c);
        System.assertEquals(WCF_AppApi.todayEt().addDays(1), o.Retry_Next_On__c, 'the morning after, so a wrong press can be put right');
        Map<String, Object> t = WCF_OutreachRetry.trying(o);
        System.assertEquals(0, t.get('sent'));
        System.assertEquals(5, t.get('most'));
        System.assertEquals(0, morning(0), 'nothing the same day');
        said(o, 'Contacted');
        o = one();
        System.assertEquals(null, o.Retry_State__c);
        System.assertEquals(null, o.Retry_Next_On__c);
        System.assertEquals(0, morning(1));
    }

    @IsTest static void everyTwoDaysFiveTimesThenStaffDecide() {
        missed(one());
        Test.startTest();
        System.assertEquals(1, morning(1));
        Messaging.SingleEmailMessage m = WCF_OutreachRetry.testSent[0];
        System.assertEquals('zz.retryone@example.com', m.getToAddresses()[0]);
        System.assertEquals(0, morning(1), 'not the next day');
        System.assertEquals(1, morning(1));
        for (Integer i = 0; i < 3; i++) System.assertEquals(1, morning(2));
        System.assert(WCF_OutreachRetry.testSent[0].getPlainTextBody().contains('last automatic email'), 'the fifth says it is the last');
        WCF_Outreach__c o = one();
        System.assertEquals('emailing', o.Retry_State__c, 'they get two days to answer the last one');
        System.assertEquals(0, morning(2));
        Test.stopTest();
        o = one();
        System.assertEquals('decide', o.Retry_State__c);
        System.assertEquals('max', o.Retry_Why__c);
        System.assertEquals(5, o.Retry_Count__c);
        System.assertEquals(NONE, o.Status__c, 'still listed');
        System.assertEquals('Zz Staff', o.Last_Update_By__c, 'an automatic email is not a staff update');
        System.assert(o.Log__c.contains('Automatic email 5 of 5 sent'), o.Log__c);
    }

    @IsTest static void onePersonGetsOneEmailHoweverManyFollowUps() {
        missed(one());
        missed(get('RetryOne', 'New Interest'));
        System.assertEquals(1, morning(1));
        System.assertEquals(1, get('RetryOne', 'New Interest').Retry_Count__c);
        // A third one joins later and carries on from the count.
        insert row(one().Contact__c, 'Call Request');
        WCF_Outreach__c third = get('RetryOne', 'Call Request');
        missed(third);
        System.assertEquals(1, get('RetryOne', 'Call Request').Retry_Count__c);
    }

    @IsTest static void theEmailSaysNothingAboutWhy() {
        for (Boolean last : new List<Boolean>{ false, true }) for (String body : new List<String>{ WCF_OutreachRetry.html('Zz <b>', last), WCF_OutreachRetry.text('Zz', last) }) {
            for (String word : new List<String>{ 'resilien', 'service dog', 'assessment', 'score', 'risk', 'program', 'check-in', 'application', 'ptsd', UserInfo.getLastName().toLowerCase() })
                System.assert(!body.toLowerCase().contains(word), word);
            System.assert(body.contains('838255') && !body.contains('Zz <b>'), body);
        }
        System.assert(!WCF_OutreachRetry.SUBJECT.toLowerCase().contains('program'));
    }

    @IsTest static void endsWhenTheyGetInTouch() {
        missed(one());
        missed(get('RetryTwo', 'Service Dog Application'));
        insert new WCF_Outreach__c(Contact__c = one().Contact__c, Reason__c = 'Call Request', Status__c = 'Pending Outreach', Opened_On__c = System.now().addMinutes(5));
        System.assertEquals(1, morning(1), 'only the other person');
        System.assertEquals('zz.retrytwo@example.com', WCF_OutreachRetry.testSent[0].getToAddresses()[0]);
        System.assertEquals('decide', one().Retry_State__c);
        System.assertEquals('touch', one().Retry_Why__c);
    }

    @IsTest static void neverWritesToSomeoneItShouldNot() {
        missed(get('RetryNoMail', 'New Interest'));
        missed(get('RetryTwo', 'Service Dog Application'));
        missed(one());
        update new List<Contact>{ new Contact(Id = one().Contact__c, npsp__Do_Not_Contact__c = true),
            new Contact(Id = get('RetryTwo', 'Service Dog Application').Contact__c, HasOptedOutOfEmail = true) };
        System.assertEquals(0, morning(1));
        System.assertEquals('no_email', get('RetryNoMail', 'New Interest').Retry_Why__c);
        System.assertEquals('opted_out', get('RetryTwo', 'Service Dog Application').Retry_Why__c);
        System.assertEquals('do_not_contact', one().Retry_Why__c);
    }

    @IsTest static void anInquiryGetsThemTooAndAFailedOneIsSaid() {
        missed(get('RetryLead', 'Website Inquiry'));
        WCF_OutreachRetry.testError = 'bad address';
        System.assertEquals(0, morning(1));
        WCF_Outreach__c o = get('RetryLead', 'Website Inquiry');
        System.assertEquals('failed', o.Retry_Why__c);
        System.assertEquals(0, o.Retry_Count__c);
        WCF_OutreachRetry.testError = null;
        WCF_OutreachRetry.start(o.Id);
        System.assertEquals(1, morning(1));
    }

    @IsTest static void offSendsNothingAndHeldOnlyLogs() {
        missed(one());
        WCF_Retry_Rule__c s = WCF_Retry_Rule__c.getOrgDefaults();
        s.On__c = false;
        update s;
        WCF_OutreachRetry.ruleCache = null;
        System.assertEquals(0, morning(1));
        System.assertEquals(0, one().Retry_Count__c);
        s.On__c = true; s.Deliver__c = false; s.Days_Apart__c = 3; s.Most__c = 2;
        update s;
        WCF_OutreachRetry.ruleCache = null;
        System.assertEquals(0, morning(0));
        WCF_Outreach__c o = one();
        System.assertEquals(1, o.Retry_Count__c);
        System.assert(o.Log__c.contains('1 of 2 (not delivered'), o.Log__c);
        System.assertEquals(WCF_AppApi.todayEt().addDays(3), o.Retry_Next_On__c);
    }

    @IsTest static void oneClosedBeforeThisWasBuiltStaysClosed() {
        WCF_Outreach__c old = new WCF_Outreach__c(Contact__c = one().Contact__c, Reason__c = 'Volunteer Application', Status__c = NONE, Opened_On__c = System.now().addDays(-90),
            Last_Update_On__c = System.now().addDays(-80));
        insert old;
        update new WCF_Outreach__c(Id = old.Id, Log__c = 'x');
        System.assertEquals(null, get('RetryOne', 'Volunteer Application').Retry_State__c);
        missed(get('RetryOne', 'Volunteer Application'));
        System.assertEquals('emailing', get('RetryOne', 'Volunteer Application').Retry_State__c, 'recorded again, it joins');
    }

    // ── in the app ──────────────────────────────────────────────────────────

    static Map<String, Object> call(User u, String api, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + api + '/v1/' + path;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) {
            if (api == 'wcfappreach') WCF_AppReach.doPost(); else if (body == null) WCF_AppApi.doGet(); else WCF_AppApi.doPost();
        }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void staffSeeTheGroupAndCanStopAndStartTheEmails() {
        User resp = WCF_AppTestRoles.runnerAsResponder();
        Id oid = one().Id;
        Map<String, Object> r = call(resp, 'wcfapp', 'outreach', null, new Map<String, Object>{ 'id' => oid, 'status' => NONE, 'note' => '' });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('emailing', ((Map<String, Object>) ((Map<String, Object>) r.get('item')).get('trying')).get('state'));
        missed(get('RetryOne', 'New Interest'));
        r = call(resp, 'wcfapp', 'work', new Map<String, String>{ 'filter' => 'unreached' }, null);
        System.assertEquals(2, ((List<Object>) r.get('items')).size());
        System.assertEquals('High-Risk Result', ((Map<String, Object>) ((List<Object>) r.get('items'))[0]).get('reason'));
        r = call(resp, 'wcfapp', 'summary', new Map<String, String>{ 'program' => 'resiliency', 'days' => '1' }, null);
        System.assertEquals(2, ((Map<String, Object>) r.get('unreached')).get('count'));

        r = call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'stop' });
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('stopped', one().Retry_State__c);
        System.assertEquals('stopped', get('RetryOne', 'New Interest').Retry_State__c, 'the emails go to the person, so they stop for the person');
        System.assertEquals(0, morning(1));
        r = call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'start' });
        System.assertEquals('emailing', one().Retry_State__c);
        System.assertEquals(400, call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => oid, 'do' => 'send' }).get('_status'));
        System.assertEquals(409, call(resp, 'wcfappreach', 'emails', null, new Map<String, Object>{ 'id' => get('RetryTwo', 'Service Dog Application').Id, 'do' => 'stop' }).get('_status'));
    }
}
