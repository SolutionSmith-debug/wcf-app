@IsTest
private class WCF_AppApprovalsTest {
    @TestSetup
    static void data() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            String tag = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            List<User> us = new List<User>();
            for (String n : new List<String>{ 'Requester', 'Approver', 'Alternate', 'Second' }) {
                us.add(new User(ProfileId = UserInfo.getProfileId(), LastName = 'ZZTEST ' + n, Alias = ('zz' + n).left(8), Email = 'zztest.' + n.toLowerCase() + '@example.org',
                    Username = 'zztest.' + n.toLowerCase() + '.' + tag + '@example.org', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US',
                    LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York'));
            }
            insert us;
            Id ps = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_App_User'].Id;
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (User u : us) a.add(new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps));
            insert a;
        }
        insert new List<WCF_Decision_Authority__c>{
            new WCF_Decision_Authority__c(Request_Type__c = 'Group message', Active__c = true, Approver__c = u('Approver').Id, Alternate__c = u('Alternate').Id,
                Second_Review__c = 'Never', Expires_After_Days__c = 7, Status__c = 'Recommended'),
            new WCF_Decision_Authority__c(Request_Type__c = 'Personal-data export', Active__c = true, Approver__c = u('Approver').Id, Second_Review__c = 'If clinical data',
                Second_Approver__c = u('Second').Id, Status__c = 'Recommended'),
            new WCF_Decision_Authority__c(Request_Type__c = 'K9 operating cost', Active__c = true, Approver__c = u('Approver').Id, Max_Amount__c = 500, Status__c = 'Recommended'),
            // Nobody named yet: requests wait.
            new WCF_Decision_Authority__c(Request_Type__c = 'Record merge', Active__c = true, Status__c = 'Recommended')
        };
    }

    /** Everyone here is a Salesforce admin, who decides their own requests alone. This makes only these people admins, for the rules about everyone else. */
    static void onlyAdmins(List<String> names) {
        WCF_Admins.cache = new Set<Id>();
        for (String n : names) WCF_Admins.cache.add(u(n).Id);
    }

    static User u(String n) { return [SELECT Id FROM User WHERE LastName = :('ZZTEST ' + n) LIMIT 1]; }

    static Map<String, Object> call(String method, String route, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapprovals/v1/' + route;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppApprovals.doGet(); else WCF_AppApprovals.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }

    static Map<String, Object> message() {
        return new Map<String, Object>{ 'type' => 'message', 'title' => 'January class reminder', 'reason' => 'Class starts soon',
            'after' => 'Your class starts Monday at 7 PM ET.', 'audience' => 'January class', 'touches' => 14 };
    }

    static String ask(String who, Map<String, Object> body) {
        Map<String, Object> r;
        System.runAs(u(who)) { r = call('POST', 'request', body); }
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        return (String) r.get('id');
    }

    static Map<String, Object> decide(String who, String id, String decision, String note) {
        Map<String, Object> r;
        System.runAs(u(who)) { r = call('POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => decision, 'note' => note }); }
        return r;
    }

    @IsTest
    static void theAskerCannotApproveAndTheApproverCan() {
        onlyAdmins(new List<String>());
        String id = ask('Requester', message());
        System.assertEquals('own_request', decide('Requester', id, 'approve', null).get('error'));
        // The alternate can see it but only decides when the approver is the one asking.
        System.assertEquals('not_approver', decide('Alternate', id, 'approve', null).get('error'));
        Map<String, Object> r = decide('Approver', id, 'approve', null);
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals('Approved', r.get('status'));
        WCF_Approval_Request__c row = [SELECT Requested_By__c, Decided_By__c, First_Approved_By__c, Expires_On__c FROM WCF_Approval_Request__c WHERE Id = :id];
        System.assertEquals(u('Requester').Id, row.Requested_By__c);
        System.assertEquals(u('Approver').Id, row.Decided_By__c);
        System.assertEquals(Date.today().addDays(7), row.Expires_On__c);
        System.runAs(u('Requester')) {
            // Only a merge that hasn't run can be withdrawn after its approval (WCF_PersonMergeTest).
            System.assertEquals('bad_change', call('POST', 'withdraw', new Map<String, Object>{ 'id' => id }).get('error'));
            System.assertEquals('evidence_required', call('POST', 'done', new Map<String, Object>{ 'id' => id }).get('error'));
            Map<String, Object> d = call('POST', 'done', new Map<String, Object>{ 'id' => id, 'evidence' => 'Sent from Mailchimp, campaign 123' });
            System.assertEquals('Done', d.get('status'), String.valueOf(d));
        }
    }

    @IsTest
    static void theAlternateDecidesWhenTheApproverAsks() {
        onlyAdmins(new List<String>());
        String id = ask('Approver', message());
        System.assertEquals('own_request', decide('Approver', id, 'approve', null).get('error'));
        System.assertEquals('Approved', decide('Alternate', id, 'approve', null).get('status'));
    }

    @IsTest
    static void clinicalExportsNeedASecondPerson() {
        onlyAdmins(new List<String>());
        Map<String, Object> b = new Map<String, Object>{ 'type' => 'export', 'title' => 'Outcomes for the clinic', 'reason' => 'Partner report',
            'purpose' => 'Program evaluation', 'scope' => 'Scores only, no names', 'audience' => 'Partner clinic', 'delivery' => 'Encrypted share link',
            'touches' => 40, 'clinical' => true };
        String id = ask('Requester', b);
        Map<String, Object> first = decide('Approver', id, 'approve', null);
        System.assertEquals('Waiting', first.get('status'), String.valueOf(first));
        System.assertEquals(1, ((List<Object>) first.get('approvals')).size());
        System.assertEquals('already_approved', decide('Approver', id, 'approve', null).get('error'));
        System.assertEquals('Approved', decide('Second', id, 'approve', null).get('status'));
        // Without clinical data no second person is needed.
        b.put('clinical', false);
        String id2 = ask('Requester', b);
        System.assertEquals('Approved', decide('Approver', id2, 'approve', null).get('status'));
    }

    static Map<String, Object> clinicalExport() {
        return new Map<String, Object>{ 'type' => 'export', 'title' => 'Outcomes for the clinic', 'reason' => 'Partner report', 'purpose' => 'Program evaluation',
            'scope' => 'Scores only, no names', 'audience' => 'Partner clinic', 'delivery' => 'Encrypted share link', 'touches' => 40, 'clinical' => true };
    }

    /** The named second person may be an admin too: their yes is always the second part, whichever comes first. */
    @IsTest
    static void theNamedSecondPersonAlwaysGivesTheSecondPart() {
        onlyAdmins(new List<String>{ 'Approver', 'Second' });
        update new WCF_Decision_Authority__c(Id = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'K9 operating cost'].Id, Approver__c = null, Any_Admin__c = true,
            Second_Review__c = 'Always', Second_Approver__c = u('Second').Id);
        String id = ask('Requester', new Map<String, Object>{ 'type' => 'k9cost', 'title' => 'Vet visit', 'reason' => 'Annual check', 'amount' => 400 });
        Test.startTest();
        Map<String, Object> r = decide('Second', id, 'approve', null);
        System.assertEquals('Waiting', r.get('status'), String.valueOf(r));
        System.assertEquals('second', ((Map<String, Object>) ((List<Object>) r.get('approvals'))[0]).get('part'));
        // They gave theirs: nothing more is asked of them, and they can't give the other part as well.
        System.assertEquals(false, r.get('needsYes'));
        System.assertEquals(true, r.get('canRefer'));
        System.assertEquals('same_person', decide('Second', id, 'approve', null).get('error'));
        System.assertEquals('Approved', decide('Approver', id, 'approve', null).get('status'));
        Test.stopTest();
    }

    @IsTest
    static void theSecondPersonIsNeverTheApproverOrTheAlternate() {
        onlyAdmins(new List<String>());
        Id row = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Personal-data export'].Id;
        for (WCF_Decision_Authority__c a : new List<WCF_Decision_Authority__c>{ new WCF_Decision_Authority__c(Id = row, Approver__c = u('Second').Id),
                new WCF_Decision_Authority__c(Id = row, Alternate__c = u('Second').Id) }) {
            try { update a; System.assert(false, 'should refuse'); }
            catch (DmlException e) { System.assert(e.getMessage().contains('second_same_person'), e.getMessage()); }
        }
        // Someone who gave the approver's part isn't asked again while the second one is missing.
        String id = ask('Requester', clinicalExport());
        System.assertEquals(false, decide('Approver', id, 'approve', null).get('needsYes'));
        System.assertEquals('not_approver', decide('Second', id, 'board', 'Too big for staff').get('error'));
    }

    /** A full list keeps what still waits, and says how many it left out. */
    @IsTest
    static void aFullListSaysHowManyAreMissing() {
        String waits = ask('Requester', message());
        for (Integer k = 0; k < 2; k++) decide('Approver', ask('Requester', message()), 'approve', null);
        System.runAs(u('Requester')) {
            System.assertEquals(0, call('GET', 'queue', null).get('missing'));
            WCF_AppApprovals.maxRows = 2;
            Map<String, Object> q = call('GET', 'queue', null);
            List<Object> rows = (List<Object>) q.get('requests');
            System.assertEquals(2, rows.size());
            System.assertEquals(waits, ((Map<String, Object>) rows[0]).get('id'));
            System.assertEquals(1, q.get('missing'));
        }
    }

    /** Pressing Send again after the answer was lost gives back the request the first press made. */
    @IsTest
    static void onePressIsOneRequest() {
        Map<String, Object> b = message();
        b.put('saveKey', 'press-0000000000000001');
        String id = ask('Requester', b);
        System.assertEquals(id, ask('Requester', b));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Approval_Request__c]);
        System.assertNotEquals(id, ask('Alternate', b), 'the key is only ever this person\'s own');
        b.put('saveKey', 'press-0000000000000002');
        System.assertNotEquals(id, ask('Requester', b));
        System.assertNotEquals(ask('Requester', message()), ask('Requester', message()), 'a save without a key goes on as before');
        // The field takes a key once, whatever finds nothing first.
        System.runAs(u('Requester')) {
            WCF_Approvals.saveKey = u('Requester').Id + ':press-0000000000000001';
            try {
                insert new WCF_Approval_Request__c(Request_Type__c = 'K9 operating cost', Title__c = 'Vet', Reason__c = 'Care', Amount__c = 5);
                System.assert(false, 'should refuse');
            } catch (DmlException e) { System.assertEquals(StatusCode.DUPLICATE_VALUE, e.getDmlType(0)); }
            WCF_Approvals.saveKey = null;
        }
    }

    @IsTest
    static void aRequestWaitsWhileNobodyIsNamed() {
        onlyAdmins(new List<String>());
        String id = ask('Requester', new Map<String, Object>{ 'type' => 'merge', 'title' => 'Merge two records', 'reason' => 'Same person',
            'before' => 'Two Contacts', 'after' => 'One Contact', 'evidence' => 'Same email and phone', 'recovery' => 'Recycle bin, 15 days', 'touches' => 2 });
        System.runAs(u('Requester')) {
            Map<String, Object> q = call('GET', 'queue', null);
            Map<String, Object> mine;
            for (Object o : (List<Object>) q.get('requests')) if (((Map<String, Object>) o).get('id') == id) mine = (Map<String, Object>) o;
            System.assertEquals('approver_not_named', mine.get('blocked'));
            System.assertEquals(true, mine.get('mine'));
            System.assertEquals(6, ((List<Object>) q.get('types')).size());
        }
        // Not shared with anyone yet; a user who can see every record still cannot decide it.
        String e = (String) decide('Approver', id, 'approve', null).get('error');
        System.assert(e == 'not_approver' || e == 'not_found', e);
    }

    @IsTest
    static void refusesWhatCannotBeSent() {
        System.runAs(u('Requester')) {
            System.assertEquals('bad_type', call('POST', 'request', new Map<String, Object>{ 'type' => 'payment', 'title' => 'Refund', 'reason' => 'x' }).get('error'));
            System.assertEquals('missing_fields', call('POST', 'request', new Map<String, Object>{ 'type' => 'message', 'title' => 'x', 'reason' => 'y' }).get('error'));
            Map<String, Object> claim = new Map<String, Object>{ 'type' => 'claim', 'title' => 'x', 'reason' => 'y', 'after' => 'z', 'evidence' => 'e', 'audience' => 'web' };
            System.assertEquals('type_not_open', call('POST', 'request', claim).get('error'));
            System.assertEquals(404, call('POST', 'nothing', new Map<String, Object>()).get('_status'));
        }
    }

    @IsTest
    static void overTheLimitGoesToTheBoard() {
        String id = ask('Requester', new Map<String, Object>{ 'type' => 'k9cost', 'title' => 'Vet surgery', 'reason' => 'Urgent care', 'amount' => 1200 });
        System.assertEquals('over_limit', decide('Approver', id, 'approve', null).get('error'));
        System.assertEquals('note_required', decide('Approver', id, 'board', null).get('error'));
        Map<String, Object> r = decide('Approver', id, 'board', 'Above the staff limit');
        System.assertEquals('Awaiting board', r.get('status'), String.valueOf(r));
        WCF_Approval_Request__c row = [SELECT Board_Item__c FROM WCF_Approval_Request__c WHERE Id = :id];
        WCF_Board_Item__c item = [SELECT From_Request__c, Cycle__c, Lane__c, Authority__c FROM WCF_Board_Item__c WHERE Id = :row.Board_Item__c];
        System.assertEquals(id, item.From_Request__c);
        System.assertEquals(null, item.Cycle__c);
        System.assertEquals('Decision', item.Lane__c);
        // Only a verified board disposition brings it back.
        System.runAs(u('Approver')) {
            try {
                update new WCF_Approval_Request__c(Id = id, Status__c = 'Approved');
                System.assert(false, 'should refuse');
            } catch (DmlException e) { System.assertEquals('awaiting_board', e.getDmlMessage(0)); }
        }
    }

    @IsTest
    static void whatWasAskedCannotChange() {
        String id = ask('Requester', message());
        System.runAs(u('Requester')) {
            try {
                update new WCF_Approval_Request__c(Id = id, After__c = 'Different words');
                System.assert(false, 'should refuse');
            } catch (DmlException e) { System.assertEquals('cannot_change', e.getDmlMessage(0)); }
            System.assertEquals('Withdrawn', call('POST', 'withdraw', new Map<String, Object>{ 'id' => id }).get('status'));
        }
        System.assertEquals('bad_change', decide('Approver', id, 'approve', null).get('error'));
    }

    @IsTest
    static void aNewlyNamedApproverGetsWaitingRequests() {
        String id = ask('Requester', new Map<String, Object>{ 'type' => 'merge', 'title' => 'Merge', 'reason' => 'Same person', 'before' => 'Two',
            'after' => 'One', 'evidence' => 'Same email', 'recovery' => 'Recycle bin', 'touches' => 2 });
        WCF_Decision_Authority__c a = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Record merge'];
        a.Approver__c = u('Second').Id;
        update a;
        System.assertEquals('Approved', decide('Second', id, 'approve', null).get('status'));
        // One active row per type.
        try {
            insert new WCF_Decision_Authority__c(Request_Type__c = 'Record merge', Active__c = true);
            System.assert(false, 'should refuse');
        } catch (DmlException e) { System.assertEquals(StatusCode.DUPLICATE_VALUE, e.getDmlType(0)); }
    }

    // ── any admin decides (Seth, Dec 23 2026) ───────────────────────────────

    static Map<String, Object> aMerge() {
        return new Map<String, Object>{ 'type' => 'merge', 'title' => 'Merge', 'reason' => 'Same person', 'before' => 'Two', 'after' => 'One', 'evidence' => 'Same email',
            'recovery' => 'Recycle bin', 'touches' => 2 };
    }
    static void openToAdmins() {
        update new WCF_Decision_Authority__c(Id = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Record merge'].Id, Any_Admin__c = true);
    }
    static User plain(String tag) { return WCF_AppTestRoles.account(tag, WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP }); }
    static User superAdmin(String tag) { return WCF_AppTestRoles.account(tag, WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }
    static Map<String, Object> asUser(User who, String method, String route, Map<String, Object> body) {
        Map<String, Object> r;
        System.runAs(who) { r = call(method, route, body); }
        return r;
    }
    static Map<String, Object> inQueue(User who, String id) {
        for (Object o : (List<Object>) asUser(who, 'GET', 'queue', null).get('requests')) if (((Map<String, Object>) o).get('id') == id) return (Map<String, Object>) o;
        return null;
    }

    @IsTest
    static void whoCountsAsAnAdmin() {
        // An ordinary Salesforce profile can look at Setup, and that makes nobody an admin.
        User office = WCF_AppTestRoles.account('padmo', [SELECT Id FROM Profile WHERE Name = 'Standard User'].Id, new List<String>{ WCF_AppTestRoles.APP });
        User staff = plain('padm'), sup = superAdmin('padms'), noApp = WCF_AppTestRoles.staff('padmn', new List<String>()), onTrack = WCF_AppTestRoles.onTrack('padmt', 'WCF_Canine_Track');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = onTrack.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Super_Admin'].Id);
        }
        WCF_Admins.reset();
        Set<Id> all = WCF_Admins.all();
        System.assert(all.contains(u('Approver').Id), 'a Salesforce admin with the app');
        System.assert(all.contains(sup.Id), 'a super admin with no Salesforce admin power');
        System.assert(!all.contains(staff.Id), 'ordinary staff');
        System.assert(!all.contains(office.Id), 'staff on an ordinary Salesforce profile');
        System.assert(!all.contains(noApp.Id), 'a Salesforce admin who is not in the app');
        System.assert(!all.contains(onTrack.Id), 'someone on a track, whatever else they hold');
        System.runAs(sup) { System.assertEquals(true, WCF_Admins.me()); }
        System.runAs(staff) { System.assertEquals(false, WCF_Admins.me()); }
    }

    @IsTest
    static void anyAdminDecidesAndTheirOwnToo() {
        openToAdmins();
        User staff = plain('pany'), other = plain('panyo'), sup = superAdmin('panys');
        Test.startTest();
        Map<String, Object> r = asUser(staff, 'POST', 'request', aMerge());
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(null, r.get('blocked'), 'nobody has to be named');
        String id = (String) r.get('id');
        System.assertEquals('own_request', asUser(staff, 'POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => 'approve' }).get('error'));
        System.assertEquals(null, inQueue(other, id), 'other staff never see it');
        System.assertEquals(404, asUser(other, 'POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => 'approve' }).get('_status'));
        System.assertEquals(true, inQueue(sup, id).get('canDecide'));
        r = asUser(sup, 'POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => 'approve' });
        System.assertEquals('Approved', r.get('status'), String.valueOf(r));
        System.assertEquals(sup.Id, [SELECT Decided_By__c FROM WCF_Approval_Request__c WHERE Id = :id].Decided_By__c);
        // An admin who asks can approve it alone, and the record says it was them.
        r = asUser(sup, 'POST', 'request', aMerge());
        System.assertEquals(new List<Object>{ true, true, true }, new List<Object>{ r.get('mine'), r.get('canDecide'), r.get('needsYes') }, String.valueOf(r));
        id = (String) r.get('id');
        System.assertEquals('Approved', asUser(sup, 'POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => 'approve' }).get('status'));
        WCF_Approval_Request__c row = [SELECT Requested_By__c, Decided_By__c FROM WCF_Approval_Request__c WHERE Id = :id];
        System.assertEquals(new List<Id>{ sup.Id, sup.Id }, new List<Id>{ row.Requested_By__c, row.Decided_By__c });
        // Another admin can still decide it.
        id = (String) asUser(sup, 'POST', 'request', aMerge()).get('id');
        System.assertEquals('Not approved', decide('Alternate', id, 'decline', 'Two different people.').get('status'));
        Test.stopTest();
    }

    /** Seth, Dec 31 2026: "It should cover all requests." The named approver, the alternate and the second person are for everyone else's. */
    @IsTest
    static void anAdminNeedsNobodyElseForAnyKind() {
        onlyAdmins(new List<String>{ 'Requester' });
        String id = ask('Requester', clinicalExport());
        Map<String, Object> r = decide('Requester', id, 'approve', null);
        System.assertEquals('Approved', r.get('status'), String.valueOf(r));
        System.assertEquals(false, r.get('needsSecond'));
        // A kind with a named approver, and one where nobody is named.
        System.assertEquals('Approved', decide('Requester', ask('Requester', message()), 'approve', null).get('status'));
        System.assertEquals('Approved', decide('Requester', ask('Requester', aMerge()), 'approve', null).get('status'));
        // Being an admin opens nobody else's export.
        System.assertNotEquals('Approved', decide('Requester', ask('Alternate', clinicalExport()), 'approve', null).get('status'));
        // A cost over the limit is still the board's.
        id = ask('Requester', new Map<String, Object>{ 'type' => 'k9cost', 'title' => 'Vet surgery', 'reason' => 'Urgent care', 'amount' => 1200 });
        System.assertEquals('over_limit', decide('Requester', id, 'approve', null).get('error'));
    }

    /** One that had its first yes before its asker could decide alone still ends with the second person's. */
    @IsTest
    static void oneHalfwayThroughIsFinishedTheWayItBegan() {
        onlyAdmins(new List<String>());
        String id = ask('Requester', clinicalExport());
        decide('Approver', id, 'approve', null);
        onlyAdmins(new List<String>{ 'Requester' });
        System.assertEquals('already_approved', decide('Requester', id, 'approve', null).get('error'));
        System.assertEquals('Approved', decide('Second', id, 'approve', null).get('status'));
    }

    @IsTest
    static void onlyTheKindsOpenedToAdmins() {
        openToAdmins();
        String id = ask('Requester', message());
        System.assertEquals('not_approver', decide('Second', id, 'approve', null).get('error'), 'a group message still has its named approver');
        for (Object o : (List<Object>) asUser(u('Requester'), 'GET', 'queue', null).get('types')) {
            Map<String, Object> t = (Map<String, Object>) o;
            if (t.get('open') == true) System.assertEquals(t.get('key') == 'merge', t.get('anyAdmin'), String.valueOf(t.get('key')));
        }
    }

    @IsTest
    static void someoneMadeAnAdminLaterGetsWhatIsWaiting() {
        openToAdmins();
        String id = ask('Requester', aMerge());
        User late = superAdmin('plate');
        WCF_Admins.reset();
        System.assertEquals(true, inQueue(late, id).get('canDecide'));
        System.assertEquals('Approved', asUser(late, 'POST', 'decide', new Map<String, Object>{ 'id' => id, 'decision' => 'approve' }).get('status'));
    }

    @IsTest
    static void saysWhenThereIsNoAdmin() {
        openToAdmins();
        onlyAdmins(new List<String>());
        System.assertEquals('no_other_admin', asUser(u('Requester'), 'POST', 'request', aMerge()).get('blocked'));
        onlyAdmins(new List<String>{ 'Requester' });
        System.assertEquals(null, asUser(u('Requester'), 'POST', 'request', aMerge()).get('blocked'), 'the only admin decides their own');
        System.assertEquals(null, asUser(u('Second'), 'POST', 'request', aMerge()).get('blocked'));
    }

    @IsTest
    static void aDataExportOnlyEverHasANamedApprover() {
        WCF_Decision_Authority__c a = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'Personal-data export'];
        try {
            update new WCF_Decision_Authority__c(Id = a.Id, Any_Admin__c = true);
            System.assert(false, 'should refuse');
        } catch (DmlException e) { System.assert(e.getMessage().contains('named_only'), e.getMessage()); }
        // With nobody named it waits, however many admins there are.
        update new WCF_Decision_Authority__c(Id = a.Id, Approver__c = null);
        User sup = superAdmin('pexp');
        WCF_Admins.cache = new Set<Id>{ sup.Id };
        Map<String, Object> r = asUser(u('Requester'), 'POST', 'request', new Map<String, Object>{ 'type' => 'export', 'title' => 'Counts', 'reason' => 'Report', 'purpose' => 'Report',
            'scope' => 'Counts only', 'audience' => 'Partner', 'delivery' => 'Encrypted link', 'touches' => 3 });
        System.assertEquals('approver_not_named', r.get('blocked'), String.valueOf(r));
        System.assertNotEquals('Approved', asUser(sup, 'POST', 'decide', new Map<String, Object>{ 'id' => r.get('id'), 'decision' => 'approve' }).get('status'));
    }

    @IsTest
    static void anAdminStillCannotGoOverTheLimit() {
        update new WCF_Decision_Authority__c(Id = [SELECT Id FROM WCF_Decision_Authority__c WHERE Request_Type__c = 'K9 operating cost'].Id, Approver__c = null, Any_Admin__c = true);
        Map<String, Object> cost = new Map<String, Object>{ 'type' => 'k9cost', 'title' => 'Vet visit', 'reason' => 'Annual check', 'amount' => 400 };
        String id = ask('Requester', cost);
        System.assertEquals('Approved', decide('Second', id, 'approve', null).get('status'));
        cost.put('amount', 900);
        id = ask('Requester', cost);
        System.assertEquals('over_limit', decide('Second', id, 'approve', null).get('error'));
    }
}
