@IsTest
private class WCF_AppTimeTest {
    // Two app users on the Standard User profile, so sharing and permission sets decide what they see, as in real use:
    // "ZZTEST Time Staff" (WCF App User) and "ZZTEST Time Admin" (WCF App User + WCF Spending Admin).
    @TestSetup
    static void data() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Profile p = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
            String tag = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            User s = person(p.Id, 'ZZTEST Time Staff', 'zztstf', tag);
            User a = person(p.Id, 'ZZTEST Time Admin', 'zztadm', tag);
            insert new List<User>{ s, a };
            Id app = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User'].Id;
            Id spend = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Spending_Admin'].Id;
            insert new List<PermissionSetAssignment>{
                new PermissionSetAssignment(AssigneeId = s.Id, PermissionSetId = app),
                new PermissionSetAssignment(AssigneeId = a.Id, PermissionSetId = app),
                new PermissionSetAssignment(AssigneeId = a.Id, PermissionSetId = spend)
            };
        }
    }

    static User person(Id profileId, String last, String alias, String tag) {
        return new User(ProfileId = profileId, LastName = last, Alias = alias, Email = alias + '.' + tag + '@example.org',
            Username = alias + '.' + tag + '@example.org', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US',
            LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York');
    }
    static User staff() { return [SELECT Id FROM User WHERE LastName = 'ZZTEST Time Staff' LIMIT 1]; }
    static User admin() { return [SELECT Id FROM User WHERE LastName = 'ZZTEST Time Admin' LIMIT 1]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapptime/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppTime.doGet(); else WCF_AppTime.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Map<String, Object> entry(Date d, Integer minutes, String activity, String program) {
        return new Map<String, Object>{ 'workedOn' => String.valueOf(d), 'minutes' => minutes, 'activity' => activity, 'program' => program, 'note' => '  Calls  back ' };
    }
    static Date today() { return WCF_TimeEntries.todayEt(); }
    static Map<String, String> range(Date f, Date t) { return new Map<String, String>{ 'from' => String.valueOf(f), 'to' => String.valueOf(t) }; }

    @IsTest
    static void staffLogAndSeeOnlyTheirOwnTime() {
        System.runAs(admin()) {
            System.assertEquals(200, call('POST', 'save', null, entry(today(), 30, 'Grants', 'General')).get('_status'));
        }
        System.runAs(staff()) {
            Map<String, Object> r = call('POST', 'save', null, entry(today(), 45, 'Outreach and follow-up', 'Resiliency'));
            System.assertEquals(200, r.get('_status'), r);
            Map<String, Object> e = (Map<String, Object>) r.get('entry');
            System.assertEquals(45, e.get('minutes'));
            System.assertEquals('Program services', e.get('function'));
            System.assertEquals('Calls back', e.get('note'));
            System.assertEquals('Entered', e.get('source'));
            System.assertEquals(false, e.get('locked'));

            Map<String, Object> m = call('GET', 'mine', range(today().addDays(-6), today()), null);
            System.assertEquals(200, m.get('_status'), m);
            System.assertEquals(1, ((List<Object>) m.get('entries')).size(), 'only their own');
            System.assertEquals(false, m.get('spendingAdmin'));
            System.assertEquals(14, m.get('lockDays'));
            System.assertEquals(null, m.get('running'));

            // Change it, then delete it.
            Map<String, Object> change = entry(today(), 60, 'Donors and fundraising', 'General');
            change.put('id', e.get('id'));
            Map<String, Object> c = (Map<String, Object>) call('POST', 'save', null, change).get('entry');
            System.assertEquals(60, c.get('minutes'));
            System.assertEquals('Fundraising', c.get('function'));
            System.assertEquals(200, call('POST', 'delete', null, new Map<String, Object>{ 'id' => e.get('id') }).get('_status'));
            Id me = UserInfo.getUserId();
            System.assertEquals(0, [SELECT COUNT() FROM WCF_Time_Entry__c WHERE OwnerId = :me]);
        }
        // Someone else's entry can't be reached.
        Id adminEntry = [SELECT Id FROM WCF_Time_Entry__c LIMIT 1].Id;
        System.runAs(staff()) {
            System.assertEquals(404, call('POST', 'delete', null, new Map<String, Object>{ 'id' => (String) adminEntry }).get('_status'));
            Map<String, Object> change = entry(today(), 5, 'Grants', 'General');
            change.put('id', (String) adminEntry);
            System.assertEquals(404, call('POST', 'save', null, change).get('_status'));
        }
    }

    @IsTest
    static void onePressOfSaveIsOneEntry() {
        Map<String, Object> once = entry(today(), 25, 'Grants', 'General');
        once.put('key', 'press-0000000000000001');
        Id first;
        System.runAs(staff()) {
            first = (Id) ((Map<String, Object>) call('POST', 'save', null, once).get('entry')).get('id');
            Map<String, Object> again = call('POST', 'save', null, once);
            System.assertEquals(200, again.get('_status'), again);
            System.assertEquals(first, ((Map<String, Object>) again.get('entry')).get('id'), 'the answer was lost and it was sent again');
            Id me = UserInfo.getUserId();
            System.assertEquals(1, [SELECT COUNT() FROM WCF_Time_Entry__c WHERE OwnerId = :me]);
            // The same words without a key, or with the next press's, are more time.
            System.assertEquals(200, call('POST', 'save', null, entry(today(), 25, 'Grants', 'General')).get('_status'));
            once.put('key', 'press-0000000000000002');
            System.assertEquals(200, call('POST', 'save', null, once).get('_status'));
            System.assertEquals(3, [SELECT COUNT() FROM WCF_Time_Entry__c WHERE OwnerId = :me]);
        }
        // Someone else's press with the same key is their own entry.
        System.runAs(admin()) {
            once.put('key', 'press-0000000000000001');
            System.assertNotEquals(first, (Id) ((Map<String, Object>) call('POST', 'save', null, once).get('entry')).get('id'));
        }
    }

    @IsTest
    static void refusesBadInput() {
        System.runAs(staff()) {
            System.assertEquals(400, call('POST', 'save', null, entry(today(), 0, 'Grants', 'General')).get('_status'));
            System.assertEquals(400, call('POST', 'save', null, entry(today(), 961, 'Grants', 'General')).get('_status'));
            System.assertEquals(400, call('POST', 'save', null, entry(today(), 30, 'Napping', 'General')).get('_status'));
            System.assertEquals(400, call('POST', 'save', null, entry(today(), 30, 'Grants', 'Elsewhere')).get('_status'));
            Map<String, Object> future = call('POST', 'save', null, entry(today().addDays(1), 30, 'Grants', 'General'));
            System.assertEquals('bad_date', future.get('error'));
            Map<String, Object> tooLong = entry(today(), 30, 'Grants', 'General');
            tooLong.put('note', 'x'.repeat(256));
            System.assertEquals(400, call('POST', 'save', null, tooLong).get('_status'));
            Map<String, Object> half = entry(today(), 30, 'Grants', 'General');
            half.put('minutes', 30.5);
            System.assertEquals(400, call('POST', 'save', null, half).get('_status'));
            System.assertEquals(400, call('POST', 'save', null, '[1]').get('_status'));
            System.assertEquals(400, call('GET', 'mine', range(today(), today().addDays(-1)), null).get('_status'));
            System.assertEquals(400, call('GET', 'mine', range(today().addDays(-63), today()), null).get('_status'));
            System.assertEquals(404, call('GET', 'nope', null, null).get('_status'));
            System.assertEquals(0, [SELECT COUNT() FROM WCF_Time_Entry__c]);
        }
    }

    @IsTest
    static void onlyASuperAdminChangesTimeAfterFourteenDays() {
        Date old = today().addDays(-15);
        System.runAs(staff()) {
            System.assertEquals('locked', call('POST', 'save', null, entry(old, 30, 'Grants', 'General')).get('error'));
            System.assertEquals(200, call('POST', 'save', null, entry(today().addDays(-14), 30, 'Grants', 'General')).get('_status'));
        }
        // A super admin can add old time for someone and fix it; the staff member then can't change or delete it.
        Id s = staff().Id;
        WCF_Time_Entry__c e;
        System.runAs(admin()) {
            System.assertEquals(200, call('POST', 'save', null, entry(old, 30, 'Grants', 'General')).get('_status'));
            e = new WCF_Time_Entry__c(OwnerId = s, Worked_On__c = old, Minutes__c = 20, Activity__c = 'Grants', Program__c = 'General', Source__c = 'Entered');
            insert e;
        }
        System.runAs(staff()) {
            Map<String, Object> m = call('GET', 'mine', range(old, today()), null);
            List<Object> es = (List<Object>) m.get('entries');
            System.assertEquals(2, es.size());
            Boolean sawLocked = false;
            for (Object o : es) if ((String) ((Map<String, Object>) o).get('id') == (String) e.Id) sawLocked = (Boolean) ((Map<String, Object>) o).get('locked');
            System.assertEquals(true, sawLocked);
            Map<String, Object> change = entry(today(), 30, 'Grants', 'General');
            change.put('id', e.Id);
            System.assertEquals('locked', call('POST', 'save', null, change).get('error'), 'moving an old entry to today is still a change to it');
            System.assertEquals('locked', call('POST', 'delete', null, new Map<String, Object>{ 'id' => (String) e.Id }).get('error'));
            // The trigger holds the same line for changes made in Salesforce itself.
            try {
                delete new WCF_Time_Entry__c(Id = e.Id);
                System.assert(false, 'should be locked');
            } catch (DmlException x) {
                System.assertEquals(WCF_TimeEntries.LOCKED_MESSAGE, x.getDmlMessage(0));
            }
        }
    }

    @IsTest
    static void oneTimerAtATimeAndStoppingWorksOutTheMinutes() {
        System.runAs(staff()) {
            Map<String, Object> s = call('POST', 'start', null, new Map<String, Object>{ 'activity' => 'Classes and sessions', 'program' => 'Resiliency' });
            System.assertEquals(200, s.get('_status'), s);
            Map<String, Object> t = (Map<String, Object>) s.get('entry');
            System.assertEquals(null, t.get('minutes'));
            System.assertNotEquals(null, t.get('startedAt'));
            System.assertEquals('running', call('POST', 'start', null, new Map<String, Object>{ 'activity' => 'Grants', 'program' => 'General' }).get('error'));
            Map<String, Object> m = call('GET', 'mine', range(today(), today()), null);
            System.assertNotEquals(null, m.get('running'));
            System.assertEquals(0, ((List<Object>) m.get('entries')).size(), 'a running timer isn\'t counted yet');
            // A running timer can't be edited as if it were done.
            Map<String, Object> change = entry(today(), 30, 'Grants', 'General');
            change.put('id', t.get('id'));
            System.assertEquals('running', call('POST', 'save', null, change).get('error'));

            // Pretend it started 20 hours ago: minutes stop at 16 hours, and the app is told.
            update new WCF_Time_Entry__c(Id = (Id) t.get('id'), Started_At__c = System.now().addHours(-20));
            Map<String, Object> st = call('POST', 'stop', null, new Map<String, Object>{ 'id' => t.get('id') });
            System.assertEquals(200, st.get('_status'), st);
            System.assertEquals(960, ((Map<String, Object>) st.get('entry')).get('minutes'));
            System.assertEquals(true, st.get('capped'));
            System.assertEquals('not_running', call('POST', 'stop', null, new Map<String, Object>{ 'id' => t.get('id') }).get('error'));

            // A short one counts at least a minute.
            Map<String, Object> s2 = (Map<String, Object>) call('POST', 'start', null, new Map<String, Object>{ 'activity' => 'Grants', 'program' => 'General' }).get('entry');
            Map<String, Object> st2 = call('POST', 'stop', null, new Map<String, Object>{ 'id' => s2.get('id') });
            System.assertEquals(1, ((Map<String, Object>) st2.get('entry')).get('minutes'));
            System.assertEquals(false, st2.get('capped'));
        }
        // The trigger refuses a second running timer made in Salesforce itself.
        System.runAs(staff()) {
            insert new WCF_Time_Entry__c(Worked_On__c = today(), Started_At__c = System.now(), Activity__c = 'Grants', Program__c = 'General');
            try {
                insert new WCF_Time_Entry__c(Worked_On__c = today(), Started_At__c = System.now(), Activity__c = 'Grants', Program__c = 'General');
                System.assert(false, 'second timer');
            } catch (DmlException x) {
                System.assertEquals(WCF_TimeEntries.RUNNING_MESSAGE, x.getDmlMessage(0));
            }
        }
    }

    @IsTest
    static void timeAfterOutreachTakesThePersonAndProgramFromTheRecord() {
        // Runs as the test user, who can read outreach records (staff get that from their profile, not from WCF App User),
        // with WCF App User for the Time Entry fields, as staff have it.
        Id me = UserInfo.getUserId();
        if ([SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :me AND PermissionSet.Name = 'WCF_App_User'] == 0) {
            PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User'];
            System.runAs(new User(Id = me)) { insert new PermissionSetAssignment(AssigneeId = me, PermissionSetId = ps.Id); }
        }
        // A role given in this same test only counts once the user is run as again.
        System.runAs(new User(Id = me)) {
            Contact c = new Contact(FirstName = 'ZZTEST', LastName = 'Time Person');
            insert c;
            WCF_Outreach__c o = new WCF_Outreach__c(Contact__c = c.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now());
            insert o;
            Map<String, Object> r = call('POST', 'outreach', null, new Map<String, Object>{ 'outreachId' => (String) o.Id, 'minutes' => 15 });
            System.assertEquals(200, r.get('_status'), r);
            Map<String, Object> e = (Map<String, Object>) r.get('entry');
            System.assertEquals('Resiliency', e.get('program'));
            System.assertEquals('Outreach and follow-up', e.get('activity'));
            System.assertEquals(c.Id, e.get('personId'));
            System.assertEquals('After outreach', e.get('source'));
            Map<String, Object> tap = new Map<String, Object>{ 'outreachId' => (String) o.Id, 'minutes' => 5, 'key' => 'press-0000000000000003' };
            Object once = ((Map<String, Object>) call('POST', 'outreach', null, tap).get('entry')).get('id');
            System.assertEquals(once, ((Map<String, Object>) call('POST', 'outreach', null, tap).get('entry')).get('id'), 'one tap is one entry');
            System.assertEquals(400, call('POST', 'outreach', null, new Map<String, Object>{ 'outreachId' => (String) o.Id, 'minutes' => 481 }).get('_status'));
            System.assertEquals(400, call('POST', 'outreach', null, new Map<String, Object>{ 'outreachId' => (String) c.Id, 'minutes' => 5 }).get('_status'));
        }
    }

    @IsTest
    static void spendingIsForSuperAdminsAndUsesTheRateInEffectEachDay() {
        Id s = staff().Id;
        Id a = admin().Id;
        Date first = today().toStartOfMonth();
        System.runAs(staff()) {
            System.assertEquals(403, call('GET', 'spending', new Map<String, String>{ 'months' => '6' }, null).get('_status'));
            System.assertEquals(403, call('POST', 'rate', null, new Map<String, Object>{ 'userId' => (String) s, 'hourlyCost' => 99, 'effectiveFrom' => String.valueOf(first) }).get('_status'));
            System.assertEquals(0, [SELECT COUNT() FROM WCF_Staff_Cost_Rate__c], 'staff can\'t see hourly costs');
        }
        System.runAs(admin()) {
            Map<String, Object> bad = new Map<String, Object>{ 'userId' => (String) s, 'hourlyCost' => -1, 'effectiveFrom' => String.valueOf(first) };
            System.assertEquals(400, call('POST', 'rate', null, bad).get('_status'));
            bad.put('hourlyCost', 20.555);
            System.assertEquals(400, call('POST', 'rate', null, bad).get('_status'));
            bad.put('hourlyCost', 20);
            bad.put('effectiveFrom', '2019-12-31');
            System.assertEquals('bad_date', call('POST', 'rate', null, bad).get('error'));
            // $30 an hour until today, $60 from today. The same day twice changes it rather than adding another.
            System.assertEquals(200, call('POST', 'rate', null, new Map<String, Object>{ 'userId' => (String) s, 'hourlyCost' => 30, 'effectiveFrom' => String.valueOf(first.addMonths(-2)) }).get('_status'));
            System.assertEquals(200, call('POST', 'rate', null, new Map<String, Object>{ 'userId' => (String) s, 'hourlyCost' => 50, 'effectiveFrom' => String.valueOf(today()) }).get('_status'));
            System.assertEquals(200, call('POST', 'rate', null, new Map<String, Object>{ 'userId' => (String) s, 'hourlyCost' => 60.5, 'effectiveFrom' => String.valueOf(today()) }).get('_status'));
            System.assertEquals(2, [SELECT COUNT() FROM WCF_Staff_Cost_Rate__c WHERE Staff_User__c = :s]);
            insert new List<WCF_Time_Entry__c>{
                new WCF_Time_Entry__c(OwnerId = s, Worked_On__c = today(), Minutes__c = 60, Activity__c = 'Outreach and follow-up', Program__c = 'Resiliency'),
                new WCF_Time_Entry__c(OwnerId = s, Worked_On__c = today().addDays(-20), Minutes__c = 30, Activity__c = 'Grants', Program__c = 'General'),
                new WCF_Time_Entry__c(OwnerId = a, Worked_On__c = today(), Minutes__c = 90, Activity__c = 'Board and governance', Program__c = 'General'),
                new WCF_Time_Entry__c(OwnerId = s, Worked_On__c = today().addMonths(-30), Minutes__c = 600, Activity__c = 'Grants', Program__c = 'General')
            };
            System.assertEquals(400, call('GET', 'spending', new Map<String, String>{ 'months' => '7' }, null).get('_status'));
            Map<String, Object> r = call('GET', 'spending', new Map<String, String>{ 'months' => '18' }, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(false, r.get('truncated'));
            Map<String, Map<String, Object>> people = new Map<String, Map<String, Object>>();
            for (Object o : (List<Object>) r.get('people')) people.put((String) ((Map<String, Object>) o).get('userId'), (Map<String, Object>) o);
            Map<String, Object> sp = people.get((String) s);
            System.assertEquals(90, sp.get('minutes'), 'the entry from 30 months ago is outside 18 months');
            System.assert((Decimal) sp.get('cost') == 75.5, '1 h at $60.50 today + 0.5 h at $30 twenty days ago: ' + sp);
            System.assertEquals(0, sp.get('uncostedMinutes'));
            Map<String, Object> ap = people.get((String) a);
            System.assertEquals(90, ap.get('uncostedMinutes'), 'no hourly cost on file is counted apart, never as free');
            System.assert((Decimal) ap.get('cost') == 0, ap);

            Decimal fundraising = 0;
            for (Object o : (List<Object>) r.get('months')) {
                Map<String, Object> m = (Map<String, Object>) o;
                if (m.get('function') == 'Fundraising') fundraising += (Decimal) m.get('cost');
            }
            System.assert(fundraising == 15, fundraising);
            Boolean sawBoard = false;
            for (Object o : (List<Object>) r.get('groups')) {
                Map<String, Object> g = (Map<String, Object>) o;
                if (g.get('activity') == 'Board and governance') sawBoard = g.get('function') == 'Management and general';
            }
            System.assert(sawBoard);

            Map<String, Object> mine;
            for (Object o : (List<Object>) r.get('rates')) if (((Map<String, Object>) o).get('userId') == (String) s) mine = (Map<String, Object>) o;
            System.assert((Decimal) mine.get('current') == 60.5, mine);
            List<Object> history = (List<Object>) mine.get('history');
            System.assertEquals(2, history.size());
            String newest = (String) ((Map<String, Object>) history[0]).get('id');
            System.assertEquals(200, call('POST', 'rate-delete', null, new Map<String, Object>{ 'id' => newest }).get('_status'));
            System.assertEquals(404, call('POST', 'rate-delete', null, new Map<String, Object>{ 'id' => newest }).get('_status'));
        }
    }

    @IsTest
    static void someoneSwitchedOffHasNoHourlyCostLine() {
        Id s = staff().Id;
        System.runAs(admin()) { insert new WCF_Staff_Cost_Rate__c(Staff_User__c = s, Hourly_Cost__c = 30, Effective_From__c = today().addDays(-60)); }
        System.assert(costLine(s), 'on the list while switched on');
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = s, IsActive = false); }
        System.assert(!costLine(s));
    }
    static Boolean costLine(Id who) {
        WCF_AppStaff.reset();
        Boolean found = false;
        System.runAs(admin()) {
            Map<String, Object> r = call('GET', 'spending', new Map<String, String>{ 'months' => '6' }, null);
            System.assertEquals(200, r.get('_status'), r);
            for (Object o : (List<Object>) r.get('rates')) if (((Map<String, Object>) o).get('userId') == (String) who) found = true;
        }
        return found;
    }

    @IsTest
    static void groupsFollowTheForm990Columns() {
        System.assertEquals('Fundraising', WCF_TimeEntries.functionOf('Grants', 'Service Dog'));
        System.assertEquals('Management and general', WCF_TimeEntries.functionOf('Systems and technology', 'Resiliency'));
        System.assertEquals('Program services', WCF_TimeEntries.functionOf('Staff training and meetings', 'Service Dog'));
        System.assertEquals('Management and general', WCF_TimeEntries.functionOf('Other', 'General'));
        System.assertEquals('Program services', WCF_TimeEntries.functionOf('Dog training and placements', 'General'));
        System.assertEquals(null, WCF_AppTime.rateOn(null, Date.today()));
    }
}
