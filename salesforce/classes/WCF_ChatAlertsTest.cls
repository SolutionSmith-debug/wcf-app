/**
 * WCF_ChatAlerts: the new urgent follow-ups the app announces in Google Chat (kind, time, safety role and space only,
 * never a name), the Chat space rules, and the watchdog's feeds.
 */
@IsTest
private class WCF_ChatAlertsTest {
    static final String APP = WCF_AppTestRoles.APP;

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfchatalerts/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_ChatAlerts.doGet();
        String raw = RestContext.response.responseBody.toString();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        out.put('_raw', raw);
        return out;
    }

    static Contact person(String last) {
        Contact c = new Contact(FirstName = 'Zz', LastName = last, Email = 'zz.' + last.toLowerCase() + '@example.com', Phone = '555-0100');
        insert c;
        return c;
    }

    static WCF_Outreach__c outreach(Id cid, String reason, String status, Id assignedTo) {
        return new WCF_Outreach__c(Contact__c = cid, Reason__c = reason, Status__c = status, Opened_On__c = System.now(),
            Assigned_To__c = assignedTo, Log__c = 'private detail ' + reason);
    }

    static Map<String, Object> feedOf(Map<String, Object> body, String key) {
        for (Object o : (List<Object>) body.get('feeds')) {
            Map<String, Object> f = (Map<String, Object>) o;
            if (f.get('key') == key) return f;
        }
        return null;
    }

    @IsTest
    static void urgentListsOpenHighRiskAndCallRequestsWithTheRoleNotThePerson() {
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        Contact p = person('ChatAlertPerson');
        List<WCF_Outreach__c> rows = new List<WCF_Outreach__c>{
            outreach(p.Id, WCF_Outreach.REASON_RISK, WCF_Outreach.PENDING, lead.Id),
            outreach(p.Id, WCF_AppApi.REASON_CALL, WCF_Outreach.PENDING, null),
            outreach(p.Id, WCF_Outreach.REASON_INTEREST, WCF_Outreach.PENDING, null),     // not urgent
            outreach(p.Id, WCF_Outreach.REASON_RISK, WCF_Outreach.COMPLETE, null)          // already worked
        };
        insert rows;
        WCF_Outreach__c old = outreach(p.Id, WCF_AppApi.REASON_CALL, WCF_Outreach.PENDING, null);
        insert old;
        Test.setCreatedDate(old.Id, System.now().addDays(-10));   // older than the 8-day look-back

        Map<String, Object> b = call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now().addDays(-30)) });
        System.assertEquals(200, b.get('_status'));
        List<Object> items = (List<Object>) b.get('items');
        System.assertEquals(2, items.size(), String.valueOf(items));
        Map<String, Object> risk = (Map<String, Object>) items[0], callReq = (Map<String, Object>) items[1];
        if (risk.get('kind') != 'high_risk') { Map<String, Object> t = risk; risk = callReq; callReq = t; }
        System.assertEquals('high_risk', risk.get('kind'));
        System.assertEquals(String.valueOf(rows[0].Id), risk.get('key'));
        System.assertEquals('lead', risk.get('routed'));
        System.assertEquals('urgent', risk.get('space'));
        System.assertNotEquals(null, risk.get('openedOn'));
        System.assertEquals('call_request', callReq.get('kind'));
        System.assertEquals(null, callReq.get('routed'));
        System.assertEquals('urgent', callReq.get('space'));
        for (Object o : items) System.assertEquals(new Set<String>{ 'key', 'kind', 'openedOn', 'routed', 'space' }, ((Map<String, Object>) o).keySet());

        String raw = (String) b.get('_raw');
        for (String leak : new List<String>{ 'ChatAlertPerson', 'zz.chatalertperson@example.com', '555-0100', 'private detail', 'ZZTEST', String.valueOf(lead.Id), String.valueOf(p.Id) })
            System.assert(!raw.contains(leak), 'leaked ' + leak);

        // Since a later time: nothing new.
        Map<String, Object> later = call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now().addMinutes(5)) });
        System.assertEquals(0, ((List<Object>) later.get('items')).size());
    }

    static Map<String, String> communityKinds() {
        Map<String, String> out = new Map<String, String>();
        for (Object o : (List<Object>) call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now()) }).get('community')) {
            Map<String, Object> i = (Map<String, Object>) o;
            System.assertEquals(new Set<String>{ 'key', 'kind', 'openedOn', 'space' }, i.keySet());
            System.assertEquals('urgent', i.get('space'));
            out.put((String) i.get('key'), (String) i.get('kind'));
        }
        return out;
    }

    /** Posts and private messages a moderator still has to read: what kind and when, never the words or who. */
    @IsTest
    static void communityListsWhatAModeratorHasToRead() {
        Map<String, String> before = communityKinds();   // an org can have its own waiting
        Contact a = person('ChatPostWriter'), b = person('ChatPostReader');
        List<WCF_Community_Post__c> ps = new List<WCF_Community_Post__c>();
        for (String s : new List<String>{ WCF_Forum.SHOWN, WCF_Forum.WAITING, WCF_Forum.REMOVED, WCF_Forum.SHOWN, WCF_Forum.SHOWN, WCF_Forum.WAITING })
            ps.add(new WCF_Community_Post__c(Author__c = a.Id, Space__c = 'Graduates', Body__c = 'private words', Status__c = s, Watch_Match__c = true));
        ps[3].Decision__c = 'Shown';                     // a moderator read it
        ps[4].Watch_Match__c = false;                    // reported below
        ps[5].Held_For__c = WCF_Forum.HELD_YES;          // waits for the person it is about, not for staff
        insert ps;
        WCF_Community_Conversation__c talk = new WCF_Community_Conversation__c(Person_A__c = a.Id, Person_B__c = b.Id);
        insert talk;
        WCF_Community_Message__c m = new WCF_Community_Message__c(Conversation__c = talk.Id, Sender__c = a.Id, Body__c = 'private words', Status__c = 'Shown');
        insert m;
        List<WCF_Community_Report__c> rs = new List<WCF_Community_Report__c>{
            new WCF_Community_Report__c(Post__c = ps[4].Id, Reporter__c = b.Id, Reason__c = 'Safety', Status__c = WCF_Forum.REPORT_OPEN),
            new WCF_Community_Report__c(Post__c = ps[4].Id, Reporter__c = b.Id, Reason__c = 'Other', Status__c = WCF_Forum.REPORT_OPEN),
            new WCF_Community_Report__c(Message__c = m.Id, Reporter__c = b.Id, Reason__c = 'Safety', Status__c = WCF_Forum.REPORT_OPEN),
            new WCF_Community_Report__c(Post__c = ps[3].Id, Reporter__c = b.Id, Reason__c = 'Safety', Status__c = WCF_Forum.REPORT_CLOSED) };
        insert rs;
        Test.setCreatedDate(rs[0].Id, System.now().addHours(-1));

        Map<String, String> got = communityKinds();
        for (String k : before.keySet()) got.remove(k);
        System.assertEquals(new Map<String, String>{ ps[0].Id => 'post_flagged', ps[1].Id => 'post_flagged', rs[0].Id => 'post_reported', rs[2].Id => 'message_reported' }, got);
        String raw = (String) call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now()) }).get('_raw');
        for (String leak : new List<String>{ 'private words', 'ChatPost', 'Safety', 'Graduates', a.Id, b.Id, talk.Id }) System.assert(!raw.contains(leak), 'leaked ' + leak);

        // The older report of the same post counts for both; past the look-back neither is said again.
        Test.setCreatedDate(rs[0].Id, System.now().addDays(-9));
        System.assert(!communityKinds().containsKey(rs[1].Id));

        // One that can't be read never holds up the follow-ups.
        insert outreach(a.Id, WCF_AppApi.REASON_CALL, WCF_Outreach.PENDING, null);
        WCF_ChatAlerts.breakCommunity = true;
        Map<String, Object> still = call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now().addMinutes(-5)) });
        System.assertEquals(200, still.get('_status'));
        System.assert(!((List<Object>) still.get('items')).isEmpty());
        System.assertEquals(0, ((List<Object>) still.get('community')).size());
    }

    /** A Facebook or Instagram message that may need help: that there is one, once for each time, never who or what. */
    @IsTest
    static void aSocialMessageThatMayNeedHelpIsAnnounced() {
        Datetime first = System.now().addMinutes(-3);
        WCF_Social_Chat__c c = new WCF_Social_Chat__c(Key__c = 'instagram|111|222', Platform__c = 'instagram', Sender__c = '222', Person_Name__c = 'ZZTEST Writer', Urgent__c = true, Urgent_On__c = first);
        insert new List<WCF_Social_Chat__c>{ c, new WCF_Social_Chat__c(Key__c = 'facebook|111|333', Platform__c = 'facebook', Sender__c = '333'),
            new WCF_Social_Chat__c(Key__c = 'facebook|111|444', Platform__c = 'facebook', Sender__c = '444', Urgent__c = true, Urgent_On__c = first, Cleared_On__c = System.now()) };
        List<Object> got = WCF_ChatAlerts.social(System.now());
        System.assertEquals(1, got.size(), 'an ordinary one and one that was looked after are left out');
        Map<String, Object> i = (Map<String, Object>) got[0];
        System.assertEquals(new Set<String>{ 'key', 'kind', 'openedOn', 'space' }, i.keySet());
        System.assertEquals(new List<Object>{ 'social_urgent', 'urgent' }, new List<Object>{ i.get('kind'), i.get('space') });
        String raw = (String) call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now()) }).get('_raw');
        System.assert(raw.contains((String) i.get('key')));
        for (String leak : new List<String>{ 'ZZTEST', 'instagram', '222' }) System.assert(!raw.contains('"' + leak), 'leaked ' + leak);

        update new WCF_Social_Chat__c(Id = c.Id, Urgent_On__c = System.now());
        System.assertNotEquals(i.get('key'), ((Map<String, Object>) WCF_ChatAlerts.social(System.now())[0]).get('key'), 'the next time is said again');
        WCF_ChatAlerts.breakCommunity = true;
        System.assertEquals(0, WCF_ChatAlerts.social(System.now()).size());
    }

    /** An import can open more follow-ups in one second than fit a page: the next page starts after the last one read. */
    @IsTest
    static void carriesOnAfterTheLastOneRead() {
        Contact p = person('ChatAlertPerson');
        List<WCF_Outreach__c> rows = new List<WCF_Outreach__c>();
        for (Integer i = 0; i < 4; i++) rows.add(outreach(p.Id, WCF_AppApi.REASON_CALL, WCF_Outreach.PENDING, null));
        insert rows;
        DateTime same = DateTime.newInstanceGmt(System.today().addDays(-1), Time.newInstance(12, 0, 0, 0));
        for (WCF_Outreach__c o : rows) Test.setCreatedDate(o.Id, same);
        Test.setCreatedDate(rows[0].Id, same.addSeconds(1));   // a later one still comes, whatever its Id
        Map<String, String> q = new Map<String, String>{ 'since' => WCF_AppApi.iso(same), 'after' => rows[2].Id };
        List<String> keys = new List<String>();
        for (Object o : (List<Object>) call('urgent', q).get('items')) keys.add((String) ((Map<String, Object>) o).get('key'));
        System.assertEquals(new List<String>{ rows[3].Id, rows[0].Id }, keys);
        System.assertEquals(4, ((List<Object>) call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(same) }).get('items')).size());
        for (String bad : new List<String>{ '', 'x', String.valueOf(p.Id) })
            System.assertEquals('bad_after', call('urgent', new Map<String, String>{ 'since' => WCF_AppApi.iso(same), 'after' => bad }).get('error'), bad);
    }

    @IsTest
    static void refusesABadTimeAndUnknownPaths() {
        System.assertEquals(400, call('urgent', null).get('_status'));
        System.assertEquals(400, call('urgent', new Map<String, String>{ 'since' => 'yesterday' }).get('_status'));
        System.assertEquals(404, call('everything', null).get('_status'));
    }

    @IsTest
    static void chatSpacesDefaultAndHighRiskNeverGoesToTheSystemsSpace() {
        System.assertEquals('urgent', WCF_ChatAlerts.chatSpace(WCF_ChatAlerts.KIND_RISK));
        System.assertEquals('urgent', WCF_ChatAlerts.chatSpace(WCF_ChatAlerts.KIND_CALL));
        System.assertEquals('systems', WCF_ChatAlerts.chatSpace(WCF_ChatAlerts.KIND_WATCH));
        System.assertEquals('urgent', WCF_ChatAlerts.chatSpace(WCF_ChatAlerts.KIND_POST));
        System.assertEquals(null, WCF_ChatAlerts.chatSpace('made_up'));
    }

    @IsTest
    static void feedsAnswerEachOnItsOwn() {
        Map<String, Object> b = call('feeds', null);
        System.assertEquals(200, b.get('_status'));
        List<Object> feeds = (List<Object>) b.get('feeds');
        System.assertEquals(WCF_ChatAlerts.FEEDS.size(), feeds.size());
        Set<String> states = new Set<String>{ 'ok', 'quiet', 'problem', 'idle', 'unknown' };
        for (Integer i = 0; i < feeds.size(); i++) {
            Map<String, Object> f = (Map<String, Object>) feeds[i];
            System.assertEquals(WCF_ChatAlerts.FEEDS[i], f.get('key'));
            System.assert(states.contains((String) f.get('state')), String.valueOf(f));
        }
        System.assertNotEquals(null, b.get('jobs'), 'scheduled jobs are readable here');
        System.assertEquals('systems', b.get('space'));
        // Nothing in this test org yet: no interest form, no check-in due, no class met.
        System.assertEquals('quiet', feedOf(b, 'interest').get('state'));
        System.assertEquals('idle', feedOf(b, 'checkins').get('state'));
        System.assertEquals('idle', feedOf(b, 'zoom').get('state'));
        System.assertEquals('ok', feedOf(b, 'form_errors').get('state'));
    }

    @IsTest
    static void feedsNoticeNewRecordsAndAClassWithoutZoom() {
        Contact p = person('ChatFeedPerson');
        insert outreach(p.Id, WCF_Outreach.REASON_INTEREST, WCF_Outreach.PENDING, null);
        insert new Assessment_Result__c(Contact__c = p.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today());
        insert new WCF_Form_Error__c(Form__c = 'Test form', Source__c = 'Test', Status__c = 'Open', Received_On__c = System.now(), Subject__c = 'Test', Error__c = 'Test');
        Date met = WCF_ChatAlerts.etDate(System.now()).addDays(-2);
        insert new Cohort__c(Name = 'ZZTEST Chat Watch Cohort', Status__c = 'Active', Start_Date__c = met, Capacity__c = 12,
            Session_1_Date__c = met, Zoom_Meeting_ID__c = '00000000000');

        Map<String, Object> b = call('feeds', null);
        System.assertEquals('ok', feedOf(b, 'interest').get('state'));
        System.assertEquals('ok', feedOf(b, 'checkins').get('state'));
        Map<String, Object> fe = feedOf(b, 'form_errors');
        System.assertEquals('problem', fe.get('state'));
        System.assertEquals(1, fe.get('count'));
        Map<String, Object> z = feedOf(b, 'zoom');
        System.assertEquals('quiet', z.get('state'), 'a class met two days ago and Zoom sent nothing: ' + z);
        System.assertEquals(String.valueOf(met), z.get('date'));
        System.assert(!((String) b.get('_raw')).contains('ChatFeedPerson'));
    }

    @IsTest
    static void feedsCountCheckInsHandedInAndNotSaved() {
        System.assertEquals('ok', feedOf(call('feeds', null), 'checkins_waiting').get('state'));
        Contact p = person('ChatWaitingPerson');
        DateTime at = System.now().addMinutes(-40);
        insert new List<WCF_Checkin_Draft__c>{
            new WCF_Checkin_Draft__c(Key__c = p.Id + ':3-Month', Contact__c = p.Id, Wave__c = '3-Month', Status__c = 'Submitted', Submitted_On__c = at, Data__c = '{"answers":{}}'),
            new WCF_Checkin_Draft__c(Key__c = p.Id + ':6-Month', Contact__c = p.Id, Wave__c = '6-Month', Status__c = 'Submitted', Submitted_On__c = System.now()),
            new WCF_Checkin_Draft__c(Key__c = p.Id + ':Baseline', Contact__c = p.Id, Wave__c = 'Baseline', Status__c = 'Draft')
        };
        Map<String, Object> b = call('feeds', null);
        Map<String, Object> f = feedOf(b, 'checkins_waiting');
        System.assertEquals('problem', f.get('state'));
        System.assertEquals(1, f.get('count'), 'not one just handed in, nor one still being filled in');
        System.assertEquals(WCF_AppApi.iso(at), f.get('last'));
        System.assert(!((String) b.get('_raw')).contains('ChatWaitingPerson') && !((String) b.get('_raw')).contains(p.Id));

        RestContext.request = new RestRequest();
        RestContext.request.requestURI = '/services/apexrest/wcfchatalerts/v1/checkins-again';
        RestContext.request.httpMethod = 'POST';
        RestContext.response = new RestResponse();
        WCF_ChatAlerts.doPost();
        System.assertEquals(200, RestContext.response.statusCode);
        Map<String, Object> done = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        System.assertEquals(1, done.get('again'));
        System.assertEquals(new Set<String>{ 'asOf', 'again' }, done.keySet());
        RestContext.request.requestURI = '/services/apexrest/wcfchatalerts/v1/anything';
        WCF_ChatAlerts.doPost();
        System.assertEquals(404, RestContext.response.statusCode);
    }

    @IsTest
    static void zoomStateRules() {
        Date met = Date.newInstance(2026, 12, 15);
        DateTime classDay = WCF_ChatAlerts.etMidnight(met);
        System.assertEquals('idle', WCF_ChatAlerts.zoomState(null, null, 0));
        System.assertEquals('quiet', WCF_ChatAlerts.zoomState(met, null, 0));
        System.assertEquals('quiet', WCF_ChatAlerts.zoomState(met, classDay.addMinutes(-1), 0));
        System.assertEquals('ok', WCF_ChatAlerts.zoomState(met, classDay.addHours(20), 0));
        System.assertEquals('problem', WCF_ChatAlerts.zoomState(met, classDay.addHours(20), 3));
        System.assertEquals('problem', WCF_ChatAlerts.zoomState(null, null, 1));
    }

    @IsTest
    static void midnightIsEasternWhateverTheUser() {
        System.assertEquals(DateTime.newInstanceGmt(2026, 1, 15, 5, 0, 0), WCF_ChatAlerts.etMidnight(Date.newInstance(2026, 1, 15)));
        System.assertEquals(DateTime.newInstanceGmt(2026, 7, 15, 4, 0, 0), WCF_ChatAlerts.etMidnight(Date.newInstance(2026, 7, 15)));
    }
}
