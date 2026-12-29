/** Feedback (WCF_Feedback): a member reaches only their own, a press saves once, a day has a limit, and only an admin reads what everyone sent. */
@IsTest
private class WCF_FeedbackTest {
    static Integer pressed = 0;
    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One', Email = 'zz.fb.one@example.com'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two', Email = 'zz.fb.two@example.com') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static String key() { return 'zztest-feedback-key-' + String.valueOf(pressed++).leftPad(4, '0'); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean staff = uri.startsWith('/wcfapp/');
        if (verb == 'GET') { if (staff) WCF_AppFeedback.doGet(); else WCF_MemberFeedback.doGet(); }
        else { if (staff) WCF_AppFeedback.doPost(); else WCF_MemberFeedback.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> form(String kind, String text) {
        String k = key();
        return new Map<String, Object>{ 'kind' => kind, 'about' => 'Fitness', 'text' => text, 'device' => kind == 'bug' ? 'Safari on iPhone' : null, 'key' => k, 'saveKey' => k };
    }
    static Map<String, Object> sentBy(Id c, Map<String, Object> f) { f.put('contact', c); return f; }
    static Map<String, Object> memberSend(Map<String, Object> f, Integer expected) { return call('POST', '/wcfmemberfeedback/v1/send', null, f, expected); }
    static Map<String, Object> memberMine(Id c) { return call('GET', '/wcfmemberfeedback/v1/mine', new Map<String, String>{ 'contact' => c }, null, 200); }
    static Map<String, Object> staffSend(Map<String, Object> f, Integer expected) { return call('POST', '/wcfapp/v1/feedback/send', null, f, expected); }
    static Map<String, Object> all(String show, Integer expected) { return call('GET', '/wcfapp/v1/feedback/all', new Map<String, String>{ 'show' => show }, null, expected); }
    static Map<String, Object> move(Object id, String was, String state, Integer expected) {
        return call('POST', '/wcfapp/v1/feedback/state', null, new Map<String, Object>{ 'id' => id, 'was' => was, 'state' => state }, expected);
    }
    static List<Object> mine(Map<String, Object> r) { return (List<Object>) r.get('mine'); }
    static Map<String, Object> at(List<Object> rows, Integer i) { return (Map<String, Object>) rows[i]; }

    @IsTest static void aMemberReachesOnlyTheirOwn() {
        Id one = who('One'), two = who('Two');
        Map<String, Object> f = sentBy(one, form('bug', 'The page went back to the top.\n\nTwice.')), r = memberSend(f, 200);
        System.assertEquals(one, r.get('contactId'));
        System.assertEquals(false, r.get('support'));
        Map<String, Object> sent = at(mine(r), 0);
        System.assertEquals(new List<Object>{ 'bug', 'Fitness', 'The page went back to the top.\n\nTwice.', 'new' }, new List<Object>{ sent.get('kind'), sent.get('about'), sent.get('text'), sent.get('state') });
        System.assert(!sent.containsKey('by') && !sent.containsKey('changedBy') && !sent.containsKey('device'), 'only what they wrote and where it stands');
        System.assertEquals(1, mine(memberSend(f, 200)).size(), 'the same press saves once');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_App_Feedback__c WHERE Member__c = :one AND From_Member__c = true AND Device__c = 'Safari on iPhone']);

        System.assertEquals(0, mine(memberMine(two)).size());
        f.put('contact', two);
        System.assertEquals(1, mine(memberSend(f, 200)).size(), 'someone else with the same key gets a record of their own');
        System.assertEquals(1, mine(memberMine(one)).size());
        WCF_Feedback.mineMax = 1;
        System.assertEquals(1, memberSend(sentBy(one, form('feedback', 'It helps.')), 200).get('more'), 'a list that is cut short says so');

        call('GET', '/wcfmemberfeedback/v1/mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberfeedback/v1/all', new Map<String, String>{ 'contact' => one }, null, 404);
        call('POST', '/wcfmemberfeedback/v1/state', null, new Map<String, Object>{ 'contact' => one }, 404);
        memberSend(form('bug', 'Nobody'), 400);
    }

    @IsTest static void badFormsAreRefusedAndADayHasALimit() {
        Id one = who('One');
        List<Map<String, Object>> bad = new List<Map<String, Object>>{ form('praise', 'x'), form('feedback', '  '), form('feedback', null), form('feedback', 'x'.repeat(2001)) };
        Map<String, Object> longAbout = form('feedback', 'x'), device = form('feedback', 'x');
        longAbout.put('about', 'x'.repeat(121));
        device.put('device', 'Safari on iPhone');   // kept for a bug report only
        bad.add(longAbout);
        bad.add(device);
        for (Map<String, Object> f : bad) memberSend(sentBy(one, f), 400);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_App_Feedback__c]);

        WCF_Feedback.memberDay = 2;
        memberSend(sentBy(one, form('feedback', 'One')), 200);
        Map<String, Object> second = sentBy(one, form('feedback', 'Two'));
        memberSend(second, 200);
        System.assertEquals('enough', memberSend(sentBy(one, form('feedback', 'Three')), 409).get('error'));
        memberSend(second, 200);   // the answer was lost: still theirs, limit or not
        memberSend(sentBy(who('Two'), form('feedback', 'One')), 200);
        System.assertEquals(3, [SELECT COUNT() FROM WCF_App_Feedback__c]);
    }

    @IsTest static void aWatchPhraseOnlyShowsTheWriterTheCrisisLines() {
        delete [SELECT Id FROM WCF_Community_Setting__c];
        WCF_Forum.Config c = WCF_Forum.config();
        System.assert(!c.phrases.isEmpty() && c.supportNote);
        System.assertEquals(true, memberSend(sentBy(who('One'), form('feedback', 'Well, ' + c.phrases[0] + '.')), 200).get('support'));
        System.assertEquals('new', [SELECT State__c FROM WCF_App_Feedback__c].State__c, 'like any other');
    }

    @IsTest static void onlyAdminsReadWhatEveryoneSent() {
        User boss = WCF_AppTestRoles.staff('fbboss', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }), other = WCF_AppTestRoles.onTrack('fbtrack', 'WCF_Facilitator_Track');
        Id one = who('One');
        memberSend(sentBy(one, form('suggestion', 'Show the drive.')), 200);
        Object id;
        Test.startTest();
        System.runAs(other) {
            WCF_Admins.reset();
            Map<String, Object> f = form('bug', 'The list jumps.'), r = staffSend(f, 200);
            id = r.get('id');
            System.assertEquals(false, r.get('admin'));
            System.assertEquals(id, staffSend(f, 200).get('id'), 'the same press gives back the same record');
            System.assertEquals(1, mine(call('GET', '/wcfapp/v1/feedback/mine', null, null, 200)).size(), 'theirs only, never a member\'s');
            all('open', 403);
            move(id, 'new', 'closed', 403);
            System.assertEquals(null, WCF_AppFeedback.waiting(), 'nothing says that a list exists');
            f.remove('key');
            staffSend(f, 400);
            WCF_Feedback.staffDay = 1;
            System.assertEquals('enough', staffSend(form('bug', 'Again'), 409).get('error'));
        }
        System.runAs(boss) {
            WCF_Admins.reset();
            Map<String, Object> w = at(WCF_AppFeedback.waiting(), 0);
            System.assertEquals(new List<Object>{ 2, 1 }, new List<Object>{ w.get('n'), w.get('bugs') });
            System.assertEquals(true, call('GET', '/wcfapp/v1/feedback/mine', null, null, 200).get('admin'));
            Map<String, Map<String, Object>> rows = new Map<String, Map<String, Object>>();
            for (Object o : (List<Object>) all('open', 200).get('items')) rows.put((String) ((Map<String, Object>) o).get('kind'), (Map<String, Object>) o);
            System.assertEquals(new List<Object>{ true, one, 'Ann ZZTEST One', null }, new List<Object>{ rows.get('suggestion').get('member'), rows.get('suggestion').get('personId'), rows.get('suggestion').get('person'), rows.get('suggestion').get('by') });
            System.assertEquals(new List<Object>{ false, null, 'Safari on iPhone' }, new List<Object>{ rows.get('bug').get('member'), rows.get('bug').get('personId'), rows.get('bug').get('device') });
            System.assert(rows.get('bug').get('by') != null);
        }
        Test.stopTest();
    }

    @IsTest static void whereOneStands() {
        User boss = WCF_AppTestRoles.staff('fbmove', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        Id one = who('One');
        memberSend(sentBy(one, form('bug', 'It jumps.')), 200);
        Id id = [SELECT Id FROM WCF_App_Feedback__c].Id;
        Test.startTest();
        System.runAs(boss) {
            WCF_Admins.reset();
            Map<String, Object> now = (Map<String, Object>) move(id, 'new', 'working', 200).get('item');
            System.assertEquals('working', now.get('state'));
            System.assert(now.get('changedBy') != null && now.get('changedOn') != null);
            System.assertEquals('changed', move(id, 'new', 'closed', 409).get('error'), 'never over a change they have not seen');
            System.assertEquals(0, WCF_AppFeedback.waiting().size(), 'someone is on it');
            move(id, 'working', 'closed', 200);
            System.assertEquals(0, ((List<Object>) all('open', 200).get('items')).size());
            System.assertEquals(1, ((List<Object>) all('closed', 200).get('items')).size());
            WCF_AppFeedback.allMax = 1;
            move(id, 'closed', 'closed', 400);
            move(id, 'closed', 'gone', 400);
            move(one, 'closed', 'new', 400);
            all('else', 400);
            call('GET', '/wcfapp/v1/feedback/else', null, null, 404);
            call('POST', '/wcfapp/v1/feedback/else', null, new Map<String, Object>(), 404);
        }
        Test.stopTest();
        System.assertEquals('closed', at(mine(memberMine(one)), 0).get('state'));
        // Their record goes: what they sent stays, without them.
        delete new Contact(Id = one);
        WCF_App_Feedback__c f = [SELECT Member__c, From_Member__c FROM WCF_App_Feedback__c WHERE Id = :id];
        System.assertEquals(new List<Object>{ null, true }, new List<Object>{ f.Member__c, f.From_Member__c });
    }
}
