@IsTest
private class WCF_AppNextClassTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };

    static Cohort__c planned(String name, Integer cap) {
        Date d = WCF_AppApi.todayEt().addDays(30);
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Planned', Capacity__c = cap, Cohort_Type__c = 'Veteran', Start_Date__c = d, Session_1_Date__c = d,
            Session_Day_Time__c = 'Tuesdays, 7 PM', Seat_Assignment__c = WCF_CohortSeats.MODE_OFFER, MailChimp_Segment_ID__c = 123456, MailChimp_Tag__c = name);
        insert c;
        return c;
    }
    static List<Contact> waiting(Integer n) {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < n; i++) cs.add(new Contact(FirstName = 'Q' + i, LastName = 'ZZTEST Next', Email = 'zz.next' + i + '@example.invalid',
            Interest_Status__c = 'Awaiting Cohort', Cohort_Wait_Since__c = WCF_AppApi.todayEt().addDays(-90 + i)));
        insert cs;
        return cs;
    }
    static Map<String, Object> call(String verb, String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/next-class/' + path.substringBefore('?');
        if (path.contains('?id=')) req.params.put('id', path.substringAfter('?id='));
        req.httpMethod = verb;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (verb == 'GET') WCF_AppNextClass.doGet(); else WCF_AppNextClass.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> row(Map<String, Object> a, String lst, Id person) {
        for (Object o : (List<Object>) a.get(lst)) { Map<String, Object> m = (Map<String, Object>) o; if (m.get('personId') == person) return m; }
        return null;
    }
    static void says(Integer status, String code, Map<String, Object> a) { System.assertEquals(status + ' ' + code, a.get('_status') + ' ' + a.get('error'), JSON.serialize(a)); }

    @IsTest static void staffSwapSomeoneOutAndMoveSomeoneUp() {
        List<Contact> ps = waiting(3);
        Cohort__c c = planned('ZZTEST Next A', 1);
        User u = WCF_AppTestRoles.staff('next', PERMS);
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> a = call('GET', 'list?id=' + c.Id, null);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            Map<String, Object> first = row(a, 'expected', ps[0].Id);
            System.assertEquals('held', first.get('state'));
            System.assertEquals(null, row(a, 'expected', ps[1].Id));
            System.assertNotEquals(null, row(a, 'waiting', ps[2].Id));
            Map<String, Object> swap = new Map<String, Object>{ 'cohort' => c.Id, 'out' => first.get('ref'), 'person' => ps[2].Id, 'reason' => null };
            says(409, 'needs_reason', call('POST', 'change', swap));
            System.assertEquals('Offered', [SELECT Status__c FROM WCF_Seat_Offer__c WHERE Id = :(Id) first.get('ref')].Status__c, 'refused whole: the first person still has the seat');
            swap.put('reason', 'Said yes on the phone');
            a = call('POST', 'change', swap);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertNotEquals(null, row(a, 'expected', ps[2].Id));
            System.assertEquals(true, row(a, 'waiting', ps[0].Id).get('before'));
            says(409, 'full', call('POST', 'change', new Map<String, Object>{ 'cohort' => c.Id, 'out' => null, 'person' => ps[1].Id, 'reason' => 'x' }));
        }
        Test.stopTest();
    }

    @IsTest static void confirmingEnrollsAndTakingThemOutPutsThemBackInLine() {
        List<Contact> ps = waiting(1);
        Cohort__c c = planned('ZZTEST Next B', 1);
        Id offer = [SELECT Id FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id].Id;
        User u = WCF_AppTestRoles.staff('next', PERMS);
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> a = call('POST', 'confirm', new Map<String, Object>{ 'offer' => offer });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            Map<String, Object> r = row(a, 'expected', ps[0].Id);
            System.assertEquals('enrolled', r.get('state'));
            says(409, 'changed', call('POST', 'confirm', new Map<String, Object>{ 'offer' => offer }));
            a = call('POST', 'change', new Map<String, Object>{ 'cohort' => c.Id, 'out' => r.get('ref'), 'person' => null, 'reason' => null });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(null, row(a, 'expected', ps[0].Id));
            System.assertNotEquals(null, row(a, 'waiting', ps[0].Id));
        }
        Test.stopTest();
        System.assertEquals('Awaiting Cohort', [SELECT Interest_Status__c FROM Contact WHERE Id = :ps[0].Id].Interest_Status__c);
    }

    @IsTest static void missedSessionsAreListedKeptAndMoved() {
        Date d = WCF_AppApi.todayEt().addDays(-15);
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Next Now', Status__c = 'Active', Start_Date__c = d, Session_1_Date__c = d, Session_2_Date__c = d.addDays(7), Session_3_Date__c = d.addDays(21));
        insert c;
        List<Contact> ps = new List<Contact>{ new Contact(FirstName = 'Ava', LastName = 'ZZTEST Missed'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST There') };
        insert ps;
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>{ new Program_Enrollment__c(Contact__c = ps[0].Id, Cohort__c = c.Id, Status__c = 'Active'), new Program_Enrollment__c(Contact__c = ps[1].Id, Cohort__c = c.Id, Status__c = 'Active') };
        insert pes;
        for (Program_Enrollment__c pe : pes) Test.setCreatedDate(pe.Id, System.now().addDays(-30));
        insert new List<Attendance__c>{ new Attendance__c(Enrollment__c = pes[1].Id, Session_Date__c = d, Present__c = true), new Attendance__c(Enrollment__c = pes[1].Id, Session_Date__c = d.addDays(7), Present__c = true) };
        User u = WCF_AppTestRoles.staff('next', PERMS);
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> m = row(call('GET', 'list', null), 'missed', ps[0].Id);
            System.assertEquals(new List<Object>{ 1, 2 }, m.get('weeks'));
            System.assertEquals(true, m.get('atLimit'));
            System.assertEquals(true, m.get('flagged'));
            List<Object> todo = (List<Object>) ((Map<String, Object>) WCF_AppTodo.everything().get('areas')).get('missedSessions');
            System.assertEquals(1, todo.size(), JSON.serialize(todo));
            System.assertEquals(String.valueOf(d.addDays(7)), ((Map<String, Object>) todo[0]).get('since'));
            Map<String, Object> a = call('POST', 'keep', new Map<String, Object>{ 'enrollment' => pes[0].Id, 'keep' => true });
            System.assertEquals(true, row(a, 'missed', ps[0].Id).get('keep'), JSON.serialize(a));
            System.assertEquals(false, row(a, 'missed', ps[0].Id).get('flagged'));
            System.assertEquals(0, WCF_AppNextClass.toReview().size(), 'reviewed');
            says(409, 'changed', call('POST', 'roll', new Map<String, Object>{ 'enrollment' => pes[1].Id }));
            a = call('POST', 'roll', new Map<String, Object>{ 'enrollment' => pes[0].Id });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(null, row(a, 'missed', ps[0].Id));
            says(403, 'super_only', call('POST', 'rule', new Map<String, Object>{ 'misses' => 2, 'inARow' => false }));
        }
        Test.stopTest();
        System.assertEquals('Withdrawn', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :pes[0].Id].Status__c);
    }

    /** Seth, Dec 29 2026: flagged "for review. By AJ and the resiliency facilitator". They review, and get nothing about seats. */
    @IsTest static void theFacilitatorReviewsAndGetsNothingElse() {
        Date d = WCF_AppApi.todayEt().addDays(-15);
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Next Fac', Status__c = 'Active', Start_Date__c = d, Session_1_Date__c = d, Session_2_Date__c = d.addDays(7), Session_3_Date__c = d.addDays(21));
        insert c;
        List<Contact> ps = new List<Contact>();
        for (String n : new List<String>{ 'Ava', 'Bo', 'Cy', 'Own' }) ps.add(new Contact(FirstName = n, LastName = 'ZZTEST Fac'));
        insert ps;
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        for (Contact k : ps) pes.add(new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = c.Id, Status__c = 'Active'));
        insert pes;
        for (Program_Enrollment__c pe : pes) Test.setCreatedDate(pe.Id, System.now().addDays(-30));
        insert new List<Attendance__c>{ new Attendance__c(Enrollment__c = pes[1].Id, Session_Date__c = d, Present__c = true), new Attendance__c(Enrollment__c = pes[1].Id, Session_Date__c = d.addDays(7), Present__c = true) };
        User u = WCF_AppTestRoles.onTrack('fac', 'WCF_Facilitator_Track');
        update new Contact(Id = ps[3].Id, WCF_Staff_User__c = u.Id);
        WCF_AppSafety.reset();
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> a = call('GET', 'missed', null);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(true, row(a, 'missed', ps[0].Id).get('flagged'));
            System.assertEquals(null, row(a, 'missed', ps[3].Id), 'never their own');
            System.assert(!a.containsKey('waiting') && !a.containsKey('expected') && a.get('canSetRule') == false);
            a = call('POST', 'keep', new Map<String, Object>{ 'enrollment' => pes[2].Id, 'keep' => true });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(false, row(a, 'missed', ps[2].Id).get('flagged'));
            a = call('POST', 'roll', new Map<String, Object>{ 'enrollment' => pes[0].Id });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(null, row(a, 'missed', ps[0].Id));
            says(403, 'own_record', call('POST', 'roll', new Map<String, Object>{ 'enrollment' => pes[3].Id }));
            says(403, 'forbidden', call('GET', 'list', null));
            says(403, 'forbidden', call('POST', 'change', new Map<String, Object>{ 'cohort' => c.Id, 'out' => pes[1].Id, 'person' => null, 'reason' => null }));
            says(403, 'forbidden', call('POST', 'rule', new Map<String, Object>{ 'misses' => 2, 'inARow' => false }));
            System.assertEquals(null, WCF_AppNextClass.toReview());
        }
        Test.stopTest();
        System.assertEquals('Withdrawn', [SELECT Status__c FROM Program_Enrollment__c WHERE Id = :pes[0].Id].Status__c);
        System.assertEquals('Awaiting Cohort', [SELECT Interest_Status__c FROM Contact WHERE Id = :ps[0].Id].Interest_Status__c);
        System.assertEquals(true, [SELECT Keep_In_Cohort__c FROM Program_Enrollment__c WHERE Id = :pes[2].Id].Keep_In_Cohort__c);
    }

    @IsTest static void theRuleIsASuperAdmins() {
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff', 'WCF_Super_Admin' });
        System.runAs(boss) {
            Map<String, Object> a = call('POST', 'rule', new Map<String, Object>{ 'misses' => 3, 'inARow' => true });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            Map<String, Object> r = (Map<String, Object>) a.get('rule');
            System.assertEquals(3, r.get('misses'));
            System.assertEquals(true, a.get('canSetRule'));
            says(400, 'bad_request', call('POST', 'rule', new Map<String, Object>{ 'misses' => 0, 'inARow' => true }));
        }
    }

    @IsTest static void theRoleIsNeededAndNobodyChangesTheirOwnPlace() {
        List<Contact> ps = waiting(1);
        Cohort__c c = planned('ZZTEST Next C', 1);
        Id offer = [SELECT Id FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id].Id;
        System.runAs(WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP })) {
            says(403, 'forbidden', call('GET', 'list', null));
            says(403, 'forbidden', call('GET', 'missed', null));
            says(403, 'forbidden', call('POST', 'confirm', new Map<String, Object>{ 'offer' => offer }));
        }
        User u = WCF_AppTestRoles.staff('next', PERMS);
        update new Contact(Id = ps[0].Id, Email = u.Email); // the staff member is the participant
        WCF_AppSafety.reset();
        System.runAs(u) {
            says(403, 'own_record', call('POST', 'confirm', new Map<String, Object>{ 'offer' => offer }));
            says(404, 'not_found', call('GET', 'elsewhere', null));
            says(400, 'bad_id', call('GET', 'list?id=' + ps[0].Id, null));
            says(400, 'bad_request', call('POST', 'change', new Map<String, Object>{ 'cohort' => c.Id, 'out' => null, 'person' => null }));
        }
        System.assertEquals('not_available', WCF_AppNextClass.codeOf('This person is already in a running cohort'));
        System.assertEquals('not_offering', WCF_AppNextClass.codeOf('This cohort is not taking seat offers.'));
        System.assertEquals('rejected', WCF_AppNextClass.codeOf(null));
    }
}
