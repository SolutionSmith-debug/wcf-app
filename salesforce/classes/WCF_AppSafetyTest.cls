/**
 * WCF_AppSafety with synthetic accounts, one per role (A.J.'s review, Dec 21 2026, questions 3 and 6): the safety lead,
 * the deputy, a responder, the score viewer, plain staff, and a staff member who is also a participant.
 * A synthetic high-risk follow-up is routed, handed off, worked and logged without any score reaching other staff.
 */
@IsTest
private class WCF_AppSafetyTest {
    static final String APP = WCF_AppTestRoles.APP;

    @TestSetup
    static void data() {
        Contact p = new Contact(FirstName = 'Zz', LastName = 'SafetyPerson', Email = 'zz.safety.person@example.com');
        insert p;
        insert new Assessment_Result__c(Contact__c = p.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-3),
            PCL5_Total__c = 21, WHO5_Standard__c = 60, CDRISC_Total__c = 30, DERS_Total__c = 50);
    }

    static Contact person() { return [SELECT Id FROM Contact WHERE LastName = 'SafetyPerson' LIMIT 1]; }

    static WCF_Outreach__c risk(Id contactId, DateTime opened) {
        WCF_AppSafety.routeInTests = true;
        WCF_Outreach__c o = new WCF_Outreach__c(Contact__c = contactId, Reason__c = WCF_Outreach.REASON_RISK, Status__c = WCF_Outreach.PENDING,
            Opened_On__c = opened, Log__c = 'opened');
        insert o;
        return [SELECT Id, Assigned_To__c, Log__c FROM WCF_Outreach__c WHERE Id = :o.Id];
    }

    static Map<String, Object> call(String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (path.startsWith('postclass/')) WCF_AppPostClass.doGet();
        else if (method == 'GET') WCF_AppApi.doGet(); else WCF_AppApi.doPost();
        String raw = RestContext.response.responseBody.toString();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        out.put('_raw', raw);
        return out;
    }

    static Set<Id> workIds(String filter) {
        Set<Id> ids = new Set<Id>();
        for (Object i : (List<Object>) call('GET', 'work', new Map<String, String>{ 'filter' => filter }, null).get('items'))
            ids.add((Id) ((Map<String, Object>) i).get('id'));
        return ids;
    }

    @IsTest static void newHighRiskGoesToTheLeadOtherWorkIsNotRouted() {
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        WCF_AppTestRoles.staff('dep', new List<String>{ APP, 'WCF_Safety_Deputy' });
        Test.startTest();
        WCF_Outreach__c o = risk(person().Id, System.now());
        WCF_Outreach__c other = new WCF_Outreach__c(Contact__c = person().Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        insert other;
        Test.stopTest();
        System.assertEquals(lead.Id, o.Assigned_To__c, 'routed to the safety lead');
        System.assert(o.Log__c.contains('Routed to the safety lead, Zz ZZTEST lead'), o.Log__c);
        System.assertEquals(null, [SELECT Assigned_To__c FROM WCF_Outreach__c WHERE Id = :other.Id].Assigned_To__c, 'only high-risk is routed');
    }

    @IsTest static void noLeadMeansTheDeputyAndTheLeadsOwnCaseGoesToTheDeputy() {
        User dep = WCF_AppTestRoles.staff('dep', new List<String>{ APP, 'WCF_Safety_Deputy' });
        WCF_Outreach__c a = risk(person().Id, System.now());
        System.assertEquals(dep.Id, a.Assigned_To__c, 'no lead set up: the deputy');

        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        Contact self = new Contact(FirstName = 'Zz', LastName = 'LeadAsParticipant', WCF_Staff_User__c = lead.Id);
        insert self;
        WCF_AppSafety.reset();
        WCF_Outreach__c b = risk(self.Id, System.now());
        System.assertEquals(dep.Id, b.Assigned_To__c, 'the lead is never routed their own case');
    }

    @IsTest static void notContactedIn24HoursGoesToTheDeputyOnceAndEmailsBoth() {
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        User dep = WCF_AppTestRoles.staff('dep', new List<String>{ APP, 'WCF_Safety_Deputy' });
        WCF_Outreach__c late = risk(person().Id, System.now().addHours(-30));
        WCF_Outreach__c fresh = risk(person().Id, System.now().addHours(-2));
        System.assertEquals(lead.Id, late.Assigned_To__c);

        Test.startTest();
        Integer n = (Integer) new WCF_AppSafety().call('backstop', null);
        Test.stopTest();
        System.assertEquals(1, n, 'only the one past 24 hours');
        WCF_Outreach__c after = [SELECT Assigned_To__c, Log__c FROM WCF_Outreach__c WHERE Id = :late.Id];
        System.assertEquals(dep.Id, after.Assigned_To__c, 'handed to the deputy');
        System.assert(after.Log__c.contains(WCF_AppSafety.BACKSTOP_MARK + ': handed to the safety deputy'), after.Log__c);
        System.assertEquals(lead.Id, [SELECT Assigned_To__c FROM WCF_Outreach__c WHERE Id = :fresh.Id].Assigned_To__c);
        System.assertEquals(2, WCF_AppSafety.sent.size(), 'one email each to the lead and the deputy');
        Messaging.SingleEmailMessage m = WCF_AppSafety.sent[0];
        System.assert(!m.getHtmlBody().contains('SafetyPerson') && !m.getPlainTextBody().contains('SafetyPerson'), 'no participant name');
        System.assertEquals(0, WCF_AppSafety.backstop(System.now()), 'acts once');
    }

    /** Q3: a synthetic alert can be claimed, handed off and audited without showing scores to other staff. */
    @IsTest static void theHourlyScheduleRunsTheBackstop() {
        User dep = WCF_AppTestRoles.staff('dep', new List<String>{ APP, 'WCF_Safety_Deputy' });
        WCF_Outreach__c o = risk(person().Id, System.now().addHours(-30));
        Test.startTest();
        System.schedule('ZZTEST WCF Safety Backstop', '0 5 * * * ?', new WCF_SafetyBackstop());
        new WCF_SafetyBackstop().execute(null);
        Test.stopTest();
        WCF_Outreach__c after = [SELECT Assigned_To__c, Log__c FROM WCF_Outreach__c WHERE Id = :o.Id];
        System.assertEquals(dep.Id, after.Assigned_To__c, 'handed to the deputy by the scheduled check');
        System.assertEquals(1, after.Log__c.countMatches(WCF_AppSafety.BACKSTOP_MARK), 'once, however often it runs');
    }

    @IsTest static void claimHandOffAndLogWithoutScoresReachingOtherStaff() {
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        User dep = WCF_AppTestRoles.staff('dep', new List<String>{ APP, 'WCF_Safety_Deputy' });
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ APP });
        WCF_Outreach__c o = risk(person().Id, System.now());
        Id cid = person().Id;

        System.runAs(plain) {
            WCF_AppSafety.reset();
            System.assert(!workIds('all').contains(o.Id), 'plain staff never see a high-risk follow-up');
            Map<String, Object> home = call('GET', 'home', null, null);
            for (Object t : (List<Object>) home.get('tiles')) System.assertNotEquals('risk', ((Map<String, Object>) t).get('key'));
            System.assertEquals(false, ((Map<String, Object>) home.get('safety')).get('flags'));
            Map<String, Object> p = call('GET', 'person', new Map<String, String>{ 'id' => cid }, null);
            System.assertEquals(0, ((List<Object>) p.get('outreach')).size(), 'not on the person page either');
            System.assertEquals(false, p.get('canViewScores'));
            System.assertEquals(403, call('POST', 'outreach', null, new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted' }).get('_status'));
            System.assertEquals(403, call('GET', 'scores', new Map<String, String>{ 'id' => cid }, null).get('_status'));
            System.assertEquals(false, WCF_AppViews.resiliency().get('riskAvailable'), 'Resiliency page: no high-risk list');
        }
        Test.startTest();   // the lead and deputy steps get their own query allowance
        System.runAs(lead) {
            WCF_AppSafety.reset();
            System.assert(workIds('mine').contains(o.Id), 'routed to the lead');
            System.assertEquals(400, call('POST', 'assign', null, new Map<String, Object>{ 'id' => o.Id, 'userId' => plain.Id }).get('_status'),
                'cannot be handed to someone without the role');
            Map<String, Object> handed = call('POST', 'assign', null, new Map<String, Object>{ 'id' => o.Id, 'userId' => dep.Id });
            System.assertEquals(200, handed.get('_status'), handed.get('_raw'));
            System.assertEquals(403, call('GET', 'scores', new Map<String, String>{ 'id' => cid }, null).get('_status'), 'the lead has no score access');
        }
        System.runAs(dep) {
            WCF_AppSafety.reset();
            Map<String, Object> claimed = call('POST', 'assign', null, new Map<String, Object>{ 'id' => o.Id, 'userId' => dep.Id });
            System.assertEquals(200, claimed.get('_status'));
            Map<String, Object> done = call('POST', 'outreach', null, new Map<String, Object>{ 'id' => o.Id, 'status' => 'Contacted', 'note' => 'Reached them.' });
            System.assertEquals(200, done.get('_status'), done.get('_raw'));
            System.assert(!String.valueOf(done.get('_raw')).containsIgnoreCase('PCL5'), 'no score in the answer');
        }
        Test.stopTest();
        String log = [SELECT Log__c FROM WCF_Outreach__c WHERE Id = :o.Id].Log__c;
        System.assert(log.contains('Routed to the safety lead'), log);
        System.assert(log.contains('Assigned to Zz ZZTEST dep'), log);
        System.assert(log.contains('Contacted'), log);
        System.assert(!log.containsIgnoreCase('PCL') && !log.containsIgnoreCase('score'), 'no score in the log: ' + log);
    }

    @IsTest static void onlyTheScoreViewerSeesScoresNeverAnswers() {
        User viewer = WCF_AppTestRoles.staff('view', new List<String>{ APP, 'WCF_Score_Viewer' });
        User resp = WCF_AppTestRoles.responder();
        Id cid = person().Id;
        System.runAs(viewer) {
            WCF_AppSafety.reset();
            Map<String, Object> r = call('GET', 'scores', new Map<String, String>{ 'id' => cid }, null);
            System.assertEquals(200, r.get('_status'), r.get('_raw'));
            List<Object> rows = (List<Object>) r.get('rows');
            System.assertEquals(1, rows.size());
            Map<String, Object> ms = (Map<String, Object>) ((Map<String, Object>) rows[0]).get('measures');
            System.assertEquals(21, ((Map<String, Object>) ms.get('pcl5')).get('value'));
            String raw = (String) r.get('_raw');
            System.assert(!raw.contains('_Q') && !raw.contains('Interpretation') && !raw.contains('Email'), 'totals only: ' + raw);
            System.assertEquals(400, call('GET', 'scores', new Map<String, String>{ 'id' => cid, 'format' => 'csv' }, null).get('_status'), 'no export form');
            System.assertEquals(true, call('GET', 'person', new Map<String, String>{ 'id' => cid }, null).get('canViewScores'));
        }
        System.runAs(resp) {
            WCF_AppSafety.reset();
            Map<String, Object> r = call('GET', 'scores', new Map<String, String>{ 'id' => cid }, null);
            System.assertEquals(403, r.get('_status'));
            System.assert(!String.valueOf(r.get('_raw')).contains('21'));
        }
    }

    @IsTest static void aStaffMemberWhoIsAlsoAParticipantNeverReachesTheirOwnRecord() {
        User both = WCF_AppTestRoles.staff('both', new List<String>{ APP, 'WCF_Score_Viewer', 'WCF_Safety_Responder' });
        Contact self = new Contact(FirstName = 'Zz', LastName = 'StaffParticipant', WCF_Staff_User__c = both.Id);
        Contact sameEmail = new Contact(FirstName = 'Zz', LastName = 'SameEmail', Email = 'zztest.both@example.org');
        insert new List<Contact>{ self, sameEmail };
        insert new Assessment_Result__c(Contact__c = self.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today(), PCL5_Total__c = 44);
        WCF_Outreach__c own = risk(self.Id, System.now());
        WCF_Outreach__c theirs = risk(person().Id, System.now());
        System.runAs(both) {
            WCF_AppSafety.reset();
            System.assertEquals('own_record', call('GET', 'person', new Map<String, String>{ 'id' => self.Id }, null).get('error'));
            System.assertEquals('own_record', call('GET', 'person', new Map<String, String>{ 'id' => sameEmail.Id }, null).get('error'), 'matched by email too');
            Map<String, Object> s = call('GET', 'scores', new Map<String, String>{ 'id' => self.Id }, null);
            System.assertEquals(403, s.get('_status'));
            System.assert(!String.valueOf(s.get('_raw')).contains('44'));
            Set<Id> work = workIds('all');
            System.assert(!work.contains(own.Id) && work.contains(theirs.Id), 'their own case is left out, others are not');
            System.assertEquals(403, call('POST', 'outreach', null, new Map<String, Object>{ 'id' => own.Id, 'status' => 'Contacted' }).get('_status'));
            System.assertEquals('own_record', call('GET', 'postclass/person', new Map<String, String>{ 'id' => self.Id }, null).get('error'));
            System.assertEquals(200, call('GET', 'scores', new Map<String, String>{ 'id' => person().Id }, null).get('_status'), 'other people: allowed');
        }
        // And nobody can hand them their own case.
        User resp = WCF_AppTestRoles.responder();
        System.runAs(resp) {
            WCF_AppSafety.reset();
            System.assertEquals(400, call('POST', 'assign', null, new Map<String, Object>{ 'id' => own.Id, 'userId' => both.Id }).get('_status'));
        }
    }

    @IsTest static void staffListSaysWhoCanTakeAFlag() {
        User lead = WCF_AppTestRoles.staff('lead', new List<String>{ APP, 'WCF_Safety_Lead' });
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ APP });
        Map<Id, Map<String, Object>> byId = new Map<Id, Map<String, Object>>();
        for (Object o : WCF_AppStaff.everyone()) byId.put((Id) ((Map<String, Object>) o).get('id'), (Map<String, Object>) o);
        System.assertEquals(true, byId.get(lead.Id).get('responder'));
        System.assertEquals('lead', byId.get(lead.Id).get('role'));
        System.assertEquals(false, byId.get(plain.Id).get('responder'));
        System.assertEquals(null, byId.get(plain.Id).get('role'));
        Map<String, Object> roles = WCF_AppSafety.roles();
        System.assertEquals('Zz ZZTEST lead', roles.get('lead'));
        System.assertEquals(null, roles.get('deputy'));
    }
}
