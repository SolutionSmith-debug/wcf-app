@IsTest
private class WCF_AppAlertsTest {
    static final String APP = 'WCF_App_User', ALERTS_ADMIN = 'WCF_Alerts_Admin';

    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        Contact fresh = new Contact(FirstName = 'Zz', LastName = 'AlertsNew', Email = 'zz.alert1@example.com',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today);
        Contact old = new Contact(FirstName = 'Zz', LastName = 'AlertsOld', Email = 'zz.alert2@example.com',
            Interest_Status__c = 'Intake Invited', Interest_Date__c = today.addDays(-40));
        Contact member = new Contact(FirstName = 'Zz', LastName = 'AlertsMember', Email = 'zz.alert3@example.com');
        Contact dog = new Contact(FirstName = 'Zz', LastName = 'AlertsDog', Email = 'zz.alert4@example.com');
        Contact vol = new Contact(FirstName = 'Zz', LastName = 'AlertsVolunteer', Email = 'zz.alert5@example.com');
        insert new List<Contact>{ fresh, old, member, dog, vol };

        Cohort__c c = new Cohort__c(Name = 'Alerts Test Cohort', Status__c = 'Active', Start_Date__c = today.addDays(-20), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = member.Id, Cohort__c = c.Id, Status__c = 'Active');
        insert new Wave_Schedule__c(Participant__c = member.Id, Source_Cohort__c = c.Id, Wave__c = '30-Day', Status__c = 'Lapsed',
            Due_Date__c = today.addDays(-2), Lapsed_On__c = today);
        insert new WCF_Program__c(Contact__c = dog.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
            Service_Dog_Stage__c = 'Application Submitted', Application_Submitted_Date__c = System.now());

        delete [SELECT Id FROM WCF_Outreach__c];
        DateTime now = System.now();
        insert new List<WCF_Outreach__c>{
            out(member.Id, WCF_Outreach.REASON_RISK, now.addHours(-3)),
            out(member.Id, WCF_AppApi.REASON_CALL, now.addHours(-2)),
            out(vol.Id, WCF_Inquiry.REASON_VOLUNTEER, now.addDays(-1)),
            out(old.Id, WCF_Inquiry.REASON_VOLUNTEER, now.addDays(-30))      // too old to be an alert
        };
        Lead l = new Lead(FirstName = 'Zz', LastName = 'AlertsInquiry', Company = 'N/A', Email = 'zz.alert6@example.com',
            LeadSource = 'Website - Contact Us', Inquiry__c = 'ZZ-MESSAGE-TEXT');
        insert l;
        delete [SELECT Id FROM WCF_Outreach__c WHERE Lead__c = :l.Id];
        insert new WCF_Outreach__c(Lead__c = l.Id, Reason__c = WCF_Inquiry.REASON_INQUIRY, Status__c = WCF_Outreach.PENDING,
            Opened_On__c = now, Details__c = 'ZZ-MESSAGE-TEXT');
    }

    static WCF_Outreach__c out(Id cid, String reason, DateTime opened) {
        return new WCF_Outreach__c(Contact__c = cid, Reason__c = reason, Status__c = WCF_Outreach.PENDING, Opened_On__c = opened,
            Details__c = 'ZZ-REASON-TEXT', Log__c = 'x | System | ZZ-NOTE-TEXT');
    }

    static Map<String, Object> rest(String method, String path, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfalerts/v1/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppAlerts.doGet(); else WCF_AppAlerts.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    static Set<String> kindsIn(Map<String, Object> feed) {
        Set<String> s = new Set<String>();
        for (Object o : (List<Object>) feed.get('items')) s.add((String) ((Map<String, Object>) o).get('kind'));
        return s;
    }
    static Set<String> keysIn(Map<String, Object> feed) {
        Set<String> s = new Set<String>();
        for (Object o : (List<Object>) feed.get('items')) s.add((String) ((Map<String, Object>) o).get('key'));
        return s;
    }
    static Map<String, Object> first(Map<String, Object> feed, String kind) {
        for (Object o : (List<Object>) feed.get('items')) if (((Map<String, Object>) o).get('kind') == kind) return (Map<String, Object>) o;
        return null;
    }

    @IsTest
    static void dailyItemsBecomeAlertsWithoutNotesOrReasons() {
        User u = WCF_AppTestRoles.runnerAsResponder();
        System.runAs(u) {
            Test.startTest();
            Map<String, Object> f = rest('GET', 'feed', null);
            Test.stopTest();
            System.assertEquals(200, f.get('_status'));
            Set<String> kinds = kindsIn(f);
            for (String k : new List<String>{ 'interest', 'lapsed', 'dog_app', 'high_risk', 'call_request', 'inquiry', 'volunteer' })
                System.assert(kinds.contains(k), 'expected a ' + k + ' alert: ' + kinds);
            String body = JSON.serialize(f);
            for (String never : new List<String>{ 'ZZ-NOTE-TEXT', 'ZZ-REASON-TEXT', 'ZZ-MESSAGE-TEXT', 'AlertsOld' })
                System.assert(!body.contains(never), never + ' must never be in an alert');
            Map<String, Object> lapsed = first(f, 'lapsed');
            System.assertEquals('30-Day check-in', lapsed.get('detail'));
            System.assert(((String) lapsed.get('link')).startsWith('/person/003'));
            System.assertEquals('/summary/community', first(f, 'inquiry').get('link'));
            System.assertEquals('Zz AlertsInquiry', first(f, 'inquiry').get('name'));
            // Newest first.
            List<Object> items = (List<Object>) f.get('items');
            System.assert(items.size() >= 7);
        }
    }

    /** An event marked Private, such as an invite-only one, is never in an alert: not its name, not who signed up. */
    @IsTest
    static void aPrivateEventIsNeverAnAlert() {
        Date day = WCF_AppApi.todayEt().addDays(20);
        Id rt = WCF_EventSignups.rtId();
        Campaign pantry = new Campaign(Name = 'Zz Open Pantry', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day);
        Campaign quiet = new Campaign(Name = 'Zz Quiet Evening', RecordTypeId = rt, IsActive = true, StartDate = day, EndDate = day, App_Listing__c = 'Private');
        insert new List<Campaign>{ pantry, quiet };
        Id vol = [SELECT Id FROM Contact WHERE LastName = 'AlertsVolunteer'].Id, other = [SELECT Id FROM Contact WHERE LastName = 'AlertsOld'].Id;
        CampaignMember older = new CampaignMember(CampaignId = pantry.Id, ContactId = vol, Status = WCF_AppEvents.SIGNED);
        CampaignMember newer = new CampaignMember(CampaignId = quiet.Id, ContactId = other, Status = WCF_AppEvents.SIGNED);
        insert new List<CampaignMember>{ older, newer };
        Test.setCreatedDate(older.Id, System.now().addHours(-5));
        Test.setCreatedDate(newer.Id, System.now().addHours(-1));
        System.runAs(WCF_AppTestRoles.staff('alertquiet', new List<String>{ APP })) {
            Test.startTest();
            Map<String, Object> f = WCF_AppAlerts.feed();
            Date today = WCF_AppApi.todayEt(), since = today.addDays(-WCF_AppAlerts.DAYS);
            List<WCF_AppAlerts.Item> one = WCF_AppAlerts.read('event_signup', WCF_AppAlerts.midnightEt(since), since, today, 1);
            Test.stopTest();
            System.assertEquals('Zz Open Pantry', first(f, 'event_signup').get('detail'), 'any other event still is one');
            System.assert(!JSON.serialize(f).contains('Zz Quiet Evening'), 'the event\'s name');
            for (String k : keysIn(f)) System.assert(!k.startsWith('event_signup:' + newer.Id), 'the sign-up itself');
            System.assertEquals(1, one.size(), 'a Private sign-up never takes the place of one that shows');
            System.assertEquals(older.Id, one[0].recordId);
        }
    }

    @IsTest
    static void highRiskReachesRespondersOnly() {
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ APP });
        System.runAs(plain) {
            Map<String, Object> f = WCF_AppAlerts.feed();
            System.assert(!kindsIn(f).contains('high_risk'), 'staff without a response duty never get high-risk alerts');
            System.assert(kindsIn(f).contains('interest'));
            System.assertEquals(false, f.get('superAdmin'));
        }
    }

    @IsTest
    static void markDoneHidesAnAlertAndUndoBringsItBack() {
        User u = WCF_AppTestRoles.runnerAsResponder();
        System.runAs(u) {
            Map<String, Object> f = WCF_AppAlerts.feed();
            String key = (String) first(f, 'interest').get('key');
            Integer waiting = (Integer) f.get('count');
            Map<String, Object> r = rest('POST', 'done', new Map<String, Object>{ 'keys' => new List<String>{ key } });
            System.assertEquals(200, r.get('_status'));
            Map<String, Object> later = WCF_AppAlerts.feed();
            System.assertEquals(waiting - 1, later.get('count'));
            System.assertEquals(1, later.get('done'));
            System.assert(!keysIn(later).contains(key), 'a done alert is hidden');
            rest('POST', 'undone', new Map<String, Object>{ 'keys' => new List<String>{ key } });
            System.assert(keysIn(WCF_AppAlerts.feed()).contains(key), 'undo brings it back');
            System.assertEquals(1, [SELECT COUNT() FROM WCF_Alert_Inbox__c WHERE OwnerId = :u.Id]);

            // Only well-formed keys of known kinds, a list of them, nothing else in the body.
            for (Object bad : new List<Object>{ 'x', new List<String>(), new List<String>{ 'nope:' + u.Id + ':2026-12-01' },
                    new List<String>{ 'interest:not-an-id:2026-12-01' }, new List<String>{ 'interest:' + u.Id + ':2026-13-45' } })
                System.assertEquals(400, rest('POST', 'done', new Map<String, Object>{ 'keys' => bad }).get('_status'));
            System.assertEquals(400, rest('POST', 'done', new Map<String, Object>{ 'keys' => new List<String>{ key }, 'userId' => u.Id }).get('_status'));
            System.assertEquals(404, rest('GET', 'nothing', null).get('_status'));
        }
    }

    @IsTest
    static void aFullListOfDoneMarksDropsTheOldestInsteadOfRefusing() {
        User u = WCF_AppTestRoles.runnerAsResponder();
        System.runAs(u) {
            // More marks in a month than the field has room for: 200 from three weeks ago, then 800 from today.
            Date today = WCF_AppApi.todayEt();
            String oldest, newest;
            for (Integer batch = 0; batch < 5; batch++) {
                String day = String.valueOf(batch == 0 ? today.addDays(-20) : today);
                List<String> keys = new List<String>();
                for (Integer i = 0; i < 200; i++) keys.add('event_signup:' + String.valueOf(batch * 200 + i).leftPad(18, '0') + ':' + day);
                if (batch == 0) oldest = keys[0];
                newest = keys[199];
                System.assertEquals(200, rest('POST', 'done', new Map<String, Object>{ 'keys' => keys }).get('_status'),
                    'marking done still saves when the list is full');
            }
            String kept = [SELECT Done_Keys__c FROM WCF_Alert_Inbox__c WHERE OwnerId = :u.Id].Done_Keys__c;
            System.assert(kept.length() <= WCF_Alert_Inbox__c.Done_Keys__c.getDescribe().getLength(), 'what is kept fits the field');
            System.assert(kept.contains(newest), 'the newest marks are kept');
            System.assert(!kept.contains(oldest), 'the oldest give way');
        }
    }

    @IsTest
    static void olderAlertsOfABusyKindShowOnceTheNewestAreDone() {
        // 60 more volunteer applications in the last hour, with the one in the test data: more of one kind than a look holds.
        Contact vol = [SELECT Id FROM Contact WHERE LastName = 'AlertsVolunteer'];
        DateTime now = System.now();
        List<WCF_Outreach__c> busy = new List<WCF_Outreach__c>();
        for (Integer i = 0; i < 60; i++) busy.add(out(vol.Id, WCF_Inquiry.REASON_VOLUNTEER, now.addMinutes(-i)));
        insert busy;
        User u = WCF_AppTestRoles.runnerAsResponder();
        System.runAs(u) {
            List<String> newest = keysOf(WCF_AppAlerts.feed(), 'volunteer');
            System.assertEquals(WCF_AppAlerts.PER_KIND, newest.size(), 'a look holds the newest of a kind');
            System.assertEquals(200, rest('POST', 'done', new Map<String, Object>{ 'keys' => newest }).get('_status'));
            List<String> older = keysOf(WCF_AppAlerts.feed(), 'volunteer');
            System.assertEquals(61 - WCF_AppAlerts.PER_KIND, older.size(), 'the older ones show once the newest are marked done');
            for (String k : older) System.assert(!newest.contains(k), 'a done alert stays hidden');
        }
    }
    static List<String> keysOf(Map<String, Object> feed, String kind) {
        List<String> out = new List<String>();
        for (Object o : (List<Object>) feed.get('items')) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (m.get('kind') == kind) out.add((String) m.get('key'));
        }
        return out;
    }

    @IsTest
    static void ownParticipantRecordNeverAlerts() {
        User u = WCF_AppTestRoles.staff('self', new List<String>{ APP });
        Contact me = [SELECT Id FROM Contact WHERE LastName = 'AlertsNew'];
        me.WCF_Staff_User__c = u.Id;
        update me;
        WCF_AppSafety.reset();
        System.runAs(u) {
            for (Object o : (List<Object>) WCF_AppAlerts.feed().get('items'))
                System.assertNotEquals(me.Id, ((Map<String, Object>) o).get('personId'));
        }
    }

    @IsTest
    static void settingsAreForSuperAdminsOnly() {
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ APP });
        System.runAs(plain) {
            System.assertEquals(403, rest('GET', 'settings', null).get('_status'));
            System.assertEquals(403, rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => false,
                'audience' => 'everyone' }).get('_status'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Alert_Setting__c]);
    }

    static Integer chosenFor(String key, User asUser) {
        WCF_AlertSettings.forget();
        System.runAs(asUser) {
            for (Object o : (List<Object>) rest('GET', 'settings', null).get('alerts')) {
                Map<String, Object> a = (Map<String, Object>) o;
                if (a.get('key') == key) return ((List<Object>) a.get('people')).size();
            }
        }
        return -1;
    }

    @IsTest
    static void chosenPeopleNarrowAnAlert() {
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ APP, ALERTS_ADMIN });
        User chosen = WCF_AppTestRoles.staff('chosen', new List<String>{ APP });
        User other = WCF_AppTestRoles.staff('other', new List<String>{ APP });
        User noApp = WCF_AppTestRoles.staff('noapp', new List<String>());
        System.runAs(boss) {
            Map<String, Object> screen = rest('GET', 'settings', null);
            System.assertEquals(200, screen.get('_status'));
            System.assertEquals(WCF_AlertSettings.KINDS.size(), ((List<Object>) screen.get('alerts')).size());
            Map<String, Object> r = rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => true,
                'audience' => 'chosen', 'people' => new List<String>{ chosen.Id } });
            System.assertEquals(200, r.get('_status'));
            System.assertEquals(400, rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => true,
                'audience' => 'chosen', 'people' => new List<String>() }).get('_status'));
            // Someone without the app can't be chosen.
            Map<String, Object> bad = rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => true,
                'audience' => 'chosen', 'people' => new List<String>{ noApp.Id } });
            System.assertEquals('not_app_user', bad.get('error'));
        }
        WCF_AlertSettings.forget();
        System.runAs(chosen) { System.assert(kindsIn(WCF_AppAlerts.feed()).contains('interest')); }
        WCF_AlertSettings.forget();
        System.runAs(other) { System.assert(!kindsIn(WCF_AppAlerts.feed()).contains('interest')); }

        System.runAs(boss) {
            rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'volunteer', 'active' => false, 'audience' => 'everyone' });
        }
        WCF_AlertSettings.forget();
        System.runAs(chosen) { System.assert(!kindsIn(WCF_AppAlerts.feed()).contains('volunteer'), 'an alert turned off shows to nobody'); }
    }

    /** On its own, because each look at the settings and each new login uses up queries. */
    @IsTest
    static void aSwitchedOffLoginIsNoLongerAmongTheChosen() {
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ APP, ALERTS_ADMIN });
        User chosen = WCF_AppTestRoles.staff('chosen', new List<String>{ APP });
        System.runAs(boss) {
            System.assertEquals(200, rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => true,
                'audience' => 'chosen', 'people' => new List<String>{ chosen.Id } }).get('_status'));
        }
        System.assertEquals(1, chosenFor('interest', boss));
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = chosen.Id, IsActive = false); }
        Test.startTest();
        System.assertEquals(0, chosenFor('interest', boss));
        Test.stopTest();
    }

    @IsTest
    static void lockedRulesCannotBeBroken() {
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ APP, ALERTS_ADMIN });
        System.runAs(boss) {
            Map<String, Object> off = new Map<String, Object>{ 'kind' => 'alert', 'key' => 'high_risk', 'active' => false, 'audience' => 'everyone' };
            System.assertEquals('locked', rest('POST', 'settings', off).get('error'));
            Map<String, Object> chat = new Map<String, Object>{ 'kind' => 'alert', 'key' => 'high_risk', 'active' => true, 'audience' => 'everyone', 'chat' => 'systems' };
            System.assertEquals('safety_space_only', rest('POST', 'settings', chat).get('error'));
            Map<String, Object> noAdmin = new Map<String, Object>{ 'kind' => 'report', 'key' => 'res.daily', 'active' => true,
                'recipients' => new List<String>{ 'info' } };
            System.assertEquals('locked', rest('POST', 'settings', noAdmin).get('error'));
            Map<String, Object> noInfo = new Map<String, Object>{ 'kind' => 'report', 'key' => 'dog.daily', 'active' => true,
                'recipients' => new List<String>{ 'admin' } };
            System.assertEquals('locked', rest('POST', 'settings', noInfo).get('error'));
            Map<String, Object> stranger = new Map<String, Object>{ 'kind' => 'report', 'key' => 'cr.alert', 'active' => true,
                'recipients' => new List<String>{ 'zz-nobody' } };
            System.assertEquals('not_in_address_book', rest('POST', 'settings', stranger).get('error'));
            Map<String, Object> section = new Map<String, Object>{ 'kind' => 'report', 'key' => 'res.weekly', 'active' => true,
                'recipients' => new List<String>{ 'admin' }, 'hidden' => new List<String>{ 'nope' } };
            System.assertEquals('bad_request', rest('POST', 'settings', section).get('error'));
            System.assertEquals('bad_request', rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'report', 'key' => 'nope', 'active' => true }).get('error'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Alert_Setting__c]);
    }

    @IsTest
    static void emailsAndChatReadTheSettingsByName() {
        Callable c = (Callable) Type.forName('WCF_AlertSettings').newInstance();
        List<String> defaults = WCF_ProgramReport.DAILY_KEYS;
        // Nothing saved: the emails keep what they do today.
        System.assertEquals(true, c.call('active', new Map<String, Object>{ 'report' => 'res.daily' }));
        System.assertEquals(defaults, c.call('recipients', new Map<String, Object>{ 'report' => 'res.daily', 'defaults' => defaults }));
        System.assertEquals(true, c.call('shows', new Map<String, Object>{ 'report' => 'res.daily', 'section' => 'history' }));
        System.assertEquals('urgent', c.call('chatSpace', new Map<String, Object>{ 'kind' => 'high_risk' }));
        System.assertEquals('systems', c.call('chatSpace', new Map<String, Object>{ 'kind' => 'system_watch' }));
        System.assertEquals(null, c.call('chatSpace', new Map<String, Object>{ 'kind' => 'interest' }));

        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ APP, ALERTS_ADMIN });
        System.runAs(boss) {
            Map<String, Object> r = rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'report', 'key' => 'res.daily', 'active' => false,
                'recipients' => new List<String>{ 'info', 'admin' }, 'hidden' => new List<String>{ 'history', 'past' } });
            System.assertEquals(200, r.get('_status'));
            rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'interest', 'active' => true, 'audience' => 'everyone', 'chat' => 'systems' });
            rest('POST', 'settings', new Map<String, Object>{ 'kind' => 'alert', 'key' => 'call_request', 'active' => true, 'audience' => 'everyone', 'chat' => 'off' });
        }
        WCF_AlertSettings.forget();
        System.assertEquals(false, c.call('active', new Map<String, Object>{ 'report' => 'res.daily' }));
        System.assertEquals(new List<String>{ 'info', 'admin' }, c.call('recipients', new Map<String, Object>{ 'report' => 'res.daily', 'defaults' => defaults }));
        System.assertEquals(false, c.call('shows', new Map<String, Object>{ 'report' => 'res.daily', 'section' => 'history' }));
        System.assertEquals(true, c.call('shows', new Map<String, Object>{ 'report' => 'res.daily', 'section' => 'intake' }));
        System.assertEquals('systems', c.call('chatSpace', new Map<String, Object>{ 'kind' => 'interest' }));
        System.assertEquals(null, c.call('chatSpace', new Map<String, Object>{ 'kind' => 'call_request' }));
        System.assertEquals(true, c.call('active', new Map<String, Object>{ 'report' => 'dog.daily' }), 'other emails are untouched');
    }

    @IsTest
    static void anEmailStillGoesOutOnceEveryoneChosenHasLeft() {
        List<String> defaults = WCF_Inquiry.ALERT_KEYS;
        WCF_Alert_Setting__c s = new WCF_Alert_Setting__c(Name = 'ZZTEST', Key__c = 'report.cr.alert', Kind__c = WCF_AlertSettings.KIND_REPORT, Active__c = true);
        insert s;
        insert new WCF_Alert_Recipient__c(Setting__c = s.Id, Staff_Key__c = 'zz-left');
        WCF_AlertSettings.forget();
        System.assert(!defaults.isEmpty());
        System.assertEquals(defaults, WCF_AlertSettings.recipients('cr.alert', defaults), 'nobody chosen is left, so it goes where it went before anyone was chosen');
        // Someone chosen is still here: it stays with them.
        insert new WCF_Alert_Recipient__c(Setting__c = s.Id, Staff_Key__c = 'admin');
        WCF_AlertSettings.forget();
        System.assertEquals(new List<String>{ 'admin' }, WCF_AlertSettings.recipients('cr.alert', defaults));
    }

    @IsTest
    static void routesAndKeys() {
        System.assertEquals('feed', WCF_AppAlerts.route('/services/apexrest/wcfalerts/v1/feed/?x=1'));
        System.assertEquals(null, WCF_AppAlerts.keysFrom(new List<Object>{ 1 }));
        System.assertEquals(null, WCF_AppAlerts.keysFrom(null));
        Id someone = UserInfo.getUserId();
        System.assertEquals(1, WCF_AppAlerts.keysFrom(new List<Object>{ 'job_failed:' + someone + ':2026-12-21' }).size());
    }
}
