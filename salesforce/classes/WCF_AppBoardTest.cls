@IsTest
private class WCF_AppBoardTest {
    @TestSetup
    static void data() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            String tag = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
            Map<String, String> sets = new Map<String, String>{ 'Secretary' => 'WCF_Board_Secretary', 'Chair' => 'WCF_Board_Chair', 'Director' => 'WCF_Board_Director',
                'Outsider' => 'WCF_App_User', 'Requester' => 'WCF_App_User', 'Approver' => 'WCF_App_User' };
            List<User> us = new List<User>();
            for (String n : sets.keySet()) {
                us.add(new User(ProfileId = UserInfo.getProfileId(), LastName = 'ZZTEST Board ' + n, Alias = ('zb' + n).left(8), Email = 'zztest.board.' + n.toLowerCase() + '@example.org',
                    Username = 'zztest.board.' + n.toLowerCase() + '.' + tag + '@example.org', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US',
                    LocaleSidKey = 'en_US', TimeZoneSidKey = 'America/New_York'));
            }
            insert us;
            Map<String, Id> ps = new Map<String, Id>();
            for (PermissionSet p : [SELECT Id, Name FROM PermissionSet WHERE Name IN :sets.values()]) ps.put(p.Name, p.Id);
            List<PermissionSetAssignment> a = new List<PermissionSetAssignment>();
            for (User x : us) a.add(new PermissionSetAssignment(AssigneeId = x.Id, PermissionSetId = ps.get(sets.get(x.LastName.substringAfter('ZZTEST Board ')))));
            insert a;
        }
    }

    static User u(String n) { return [SELECT Id FROM User WHERE LastName = :('ZZTEST Board ' + n) LIMIT 1]; }

    static Map<String, Object> call(String who, String method, String route, Map<String, Object> body) {
        Map<String, Object> m;
        System.runAs(u(who)) {
            RestRequest req = new RestRequest();
            req.requestURI = '/services/apexrest/wcfboard/v1/' + route.substringBefore('?');
            if (route.contains('?')) for (String kv : route.substringAfter('?').split('&')) req.addParameter(kv.substringBefore('='), kv.substringAfter('='));
            req.httpMethod = method;
            if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
            RestContext.request = req;
            RestContext.response = new RestResponse();
            if (method == 'GET') WCF_AppBoard.doGet(); else WCF_AppBoard.doPost();
            m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
            m.put('_status', RestContext.response.statusCode);
        }
        return m;
    }

    static String iso(Datetime t) { return t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }

    static Map<String, Object> itemIn(Map<String, Object> cycle, Id itemId) {
        for (Object o : (List<Object>) cycle.get('items')) if (((Map<String, Object>) o).get('id') == String.valueOf(itemId)) return (Map<String, Object>) o;
        return null;
    }

    /** A board (or committee) cycle as the Secretary leaves it ready to issue: two verified seats, three items, wording on two. */
    static Map<String, Id> ready(String kind) {
        Map<String, Id> ids = new Map<String, Id>();
        Boolean committee = kind == 'Committee';
        System.runAs(u('Secretary')) {
            WCF_Board_Seat__c one = new WCF_Board_Seat__c(Name = 'ZZTEST Seat One', Seat_Type__c = 'Director', Active__c = true,
                Verified_Basis__c = 'Annual report 2026', User__c = u('Director').Id);
            WCF_Board_Seat__c two = new WCF_Board_Seat__c(Name = 'ZZTEST Seat Two', Seat_Type__c = 'Director', Active__c = true, Verified_Basis__c = 'Annual report 2026');
            insert new List<WCF_Board_Seat__c>{ one, two };
            ids.put('seatOne', one.Id);
            ids.put('seatTwo', two.Id);
            WCF_Board_Cycle__c c = new WCF_Board_Cycle__c(Name = committee ? '2027-Q1-FC01' : '2027-Q1-BR01', Kind__c = kind,
                Committee__c = committee ? 'Finance Committee' : null, Authority_Basis__c = committee ? 'Bylaws, committee article' : null,
                Opens_At__c = System.now().addHours(-1), Questions_Due__c = System.now().addDays(3), Answers_Due__c = System.now().addDays(4),
                Closes_At__c = System.now().addDays(6));
            insert c;
            ids.put('cycle', c.Id);
            String auth = committee ? 'Committee' : 'Board';
            String cname = committee ? 'Finance Committee' : null;
            WCF_Board_Item__c consent = new WCF_Board_Item__c(Cycle__c = c.Id, Topic__c = 'Minutes of the last meeting', Lane__c = 'Proposed consent',
                Section__c = 'Proposed consent', Authority__c = auth, Committee_Name__c = cname, Order__c = 1);
            WCF_Board_Item__c decision = new WCF_Board_Item__c(Cycle__c = c.Id, Topic__c = 'Adopt the event fundraising commitment', Lane__c = 'Decision',
                Section__c = 'New business', Authority__c = auth, Committee_Name__c = cname, Order__c = 2);
            WCF_Board_Item__c info = new WCF_Board_Item__c(Cycle__c = c.Id, Topic__c = 'Program report', Lane__c = 'Information', Section__c = 'Reports',
                Authority__c = auth, Committee_Name__c = cname, Order__c = 3);
            insert new List<WCF_Board_Item__c>{ consent, decision, info };
            ids.put('consent', consent.Id);
            ids.put('decision', decision.Id);
            ids.put('info', info.Id);
            insert new List<WCF_Board_Revision__c>{
                new WCF_Board_Revision__c(Item__c = consent.Id, Resolution_Text__c = 'RESOLVED, that the minutes are approved as presented.'),
                new WCF_Board_Revision__c(Item__c = decision.Id, Resolution_Text__c = 'RESOLVED, that the commitment form is adopted.') };
            update new WCF_Board_Cycle__c(Id = c.Id, Dates_Confirmed_On__c = System.now(), Check_Version__c = true, Check_Title__c = true,
                Check_Permissions__c = true, Check_Links__c = true, Check_Legible__c = true);
        }
        System.runAs(u('Chair')) { update new WCF_Board_Cycle__c(Id = ids.get('cycle'), Chair_Release_OK__c = true); }
        // Stands in for the board-only access check, which no test user can pass (every test user here can see all data).
        WCF_Board.accessChecked = true;
        update new WCF_Board_Seat__c(Id = ids.get('seatOne'), Access_Verified_On__c = System.now(), Access_Verified_By__c = UserInfo.getUserId());
        WCF_Board.accessChecked = false;
        return ids;
    }

    /** What the app sends to issue: the frozen PDF, its fingerprint, and the revision of each item it was built from. */
    static Map<String, Object> packet(Id cid) {
        Blob pdf = Blob.valueOf('%PDF-1.4\n' + 'x'.repeat(200) + '\n%%EOF');
        Map<String, Object> revs = new Map<String, Object>();
        for (WCF_Board_Item__c i : [SELECT Id, Current_Revision__c FROM WCF_Board_Item__c WHERE Cycle__c = :cid]) revs.put(i.Id, i.Current_Revision__c.intValue());
        return new Map<String, Object>{ 'id' => cid, 'pdf' => EncodingUtil.base64Encode(pdf),
            'fingerprint' => EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', pdf)), 'revisions' => revs };
    }

    static Map<String, Object> issue(Id cid, List<Id> seats) {
        Map<String, Object> b = packet(cid);
        if (seats != null) b.put('seatIds', seats);
        Map<String, Object> r = call('Secretary', 'POST', 'issue', b);
        System.assertEquals('Issued', r.get('status'), String.valueOf(r));
        return r;
    }

    static Map<String, Object> closeout(Id itemId, String disposition, Integer revision) {
        return new Map<String, Object>{ 'itemId' => itemId, 'actionPath' => 'Verified written action', 'verifiedBy' => 'ZZTEST Secretary',
            'verifiedOn' => String.valueOf(Date.today()), 'basis' => 'Unanimous written consent filed with the minutes', 'recordUrl' => 'https://example.org/records/1',
            'effectiveAt' => iso(System.now()), 'disposition' => disposition, 'revision' => revision, 'ownerId' => String.valueOf(u('Approver').Id),
            'dueOn' => String.valueOf(Date.today().addDays(30)) };
    }

    @IsTest
    static void aPacketIsIssuedOnlyWhenEveryCheckIsDone() {
        Map<String, Id> ids = ready('Board');
        Id cid = ids.get('cycle');
        System.runAs(u('Secretary')) { update new WCF_Board_Cycle__c(Id = cid, Check_Legible__c = false); }
        Test.startTest();
        System.assertEquals('no_board_role', call('Outsider', 'GET', 'overview', null).get('error'));
        System.assertEquals(403, call('Chair', 'POST', 'cycle', new Map<String, Object>{ 'packetId' => '2027-Q1-BR02' }).get('_status'));
        System.assertEquals('bad_packet_id', call('Secretary', 'POST', 'cycle', new Map<String, Object>{ 'packetId' => 'January packet' }).get('error'));
        System.assertEquals('packet_id_used', call('Secretary', 'POST', 'cycle', new Map<String, Object>{ 'packetId' => '2027-Q1-BR01' }).get('error'));
        System.assertEquals('release_check_incomplete', call('Secretary', 'POST', 'issue', packet(cid)).get('error'));
        call('Secretary', 'POST', 'check', new Map<String, Object>{ 'id' => cid, 'check' => 'legible', 'done' => true });
        Map<String, Object> stale = packet(cid);
        ((Map<String, Object>) stale.get('revisions')).put(ids.get('consent'), 0);
        System.assertEquals('packet_out_of_date', call('Secretary', 'POST', 'issue', stale).get('error'));
        Map<String, Object> wrong = packet(cid);
        wrong.put('fingerprint', '0'.repeat(64));
        System.assertEquals('packet_mismatch', call('Secretary', 'POST', 'issue', wrong).get('error'));
        Map<String, Object> issued = issue(cid, null);
        System.assertEquals(2, ((List<Object>) issued.get('recipients')).size());
        System.assertEquals('BR-01', itemIn(issued, ids.get('consent')).get('code'));
        // The issued brief is frozen.
        System.assertEquals('issued_locked', call('Secretary', 'POST', 'item', new Map<String, Object>{ 'id' => ids.get('info'), 'topic' => 'Changed' }).get('error'));
        Map<String, Object> pdf = call('Director', 'GET', 'packet?id=' + cid, null);
        Test.stopTest();
        System.assertEquals(issued.get('fingerprint'), pdf.get('fingerprint'), String.valueOf(pdf));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Board_Recipient__c WHERE Cycle__c = :cid AND Seat__c = :ids.get('seatTwo')]);
    }

    @IsTest
    static void directorsNoteButNeverVote() {
        Map<String, Id> ids = ready('Board');
        Id cid = ids.get('cycle');
        issue(cid, null);
        Test.startTest();
        System.assertEquals(true, call('Director', 'POST', 'opened', new Map<String, Object>{ 'cycleId' => cid }).get('ok'));
        System.assertEquals('bad_note_type', call('Director', 'POST', 'note', new Map<String, Object>{ 'itemId' => ids.get('decision'), 'type' => 'Vote', 'body' => 'Yes' }).get('error'));
        System.assertEquals('not_consent', call('Director', 'POST', 'note',
            new Map<String, Object>{ 'itemId' => ids.get('info'), 'type' => 'Pull from consent', 'body' => 'Discuss' }).get('error'));
        Map<String, Object> pulled = call('Director', 'POST', 'note', new Map<String, Object>{ 'itemId' => ids.get('consent'), 'type' => 'Pull from consent',
            'body' => 'I would like to discuss these minutes.' });
        System.assertEquals('Decision', itemIn(pulled, ids.get('consent')).get('lane'), String.valueOf(pulled));
        System.assertEquals(true, itemIn(pulled, ids.get('consent')).get('pulled'));
        System.assertEquals(null, itemIn(pulled, ids.get('consent')).get('disclosures'));
        call('Director', 'POST', 'note', new Map<String, Object>{ 'itemId' => ids.get('decision'), 'type' => 'Question', 'body' => 'Who keeps the signed forms?' });
        System.assertEquals(true, call('Director', 'POST', 'disclosure', new Map<String, Object>{ 'itemId' => ids.get('decision') }).get('ok'));
        Map<String, Object> answered = call('Secretary', 'POST', 'answer', new Map<String, Object>{ 'itemId' => ids.get('decision'), 'text' => 'The Secretary keeps them.' });
        // Nobody can put a pulled item back on consent.
        String back = (String) call('Secretary', 'POST', 'item', new Map<String, Object>{ 'id' => ids.get('consent'), 'lane' => 'Proposed consent' }).get('error');
        Test.stopTest();
        Map<String, Object> d = itemIn(answered, ids.get('decision'));
        System.assertEquals('The Secretary keeps them.', d.get('answer'));
        System.assertEquals(1, ((List<Object>) d.get('notes')).size());
        Map<String, Object> disclosure = (Map<String, Object>) ((List<Object>) d.get('disclosures'))[0];
        System.assertEquals('Pending', disclosure.get('disposition'));
        System.assertEquals('ZZTEST Seat One', disclosure.get('from'));
        System.assertEquals('issued_locked', back);
        System.assertNotEquals(null, [SELECT Opened_At__c FROM WCF_Board_Recipient__c WHERE Cycle__c = :cid AND Seat__c = :ids.get('seatOne')].Opened_At__c);
        WCF_Board_Note__c n = [SELECT Revision__c, Status__c, Entered_By_Secretary__c FROM WCF_Board_Note__c WHERE Item__c = :ids.get('decision')];
        System.assertEquals(1, n.Revision__c.intValue());
        System.assertEquals('Open', n.Status__c);
    }

    @IsTest
    static void onePressIsOneNoteAndOneDisclosure() {
        Map<String, Id> ids = ready('Board');
        issue(ids.get('cycle'), null);
        Id item = ids.get('decision');
        Map<String, Object> note = new Map<String, Object>{ 'itemId' => item, 'type' => 'Question', 'body' => 'Who keeps the forms?', 'saveKey' => 'press-0000000000000001' };
        Map<String, Object> conflict = new Map<String, Object>{ 'itemId' => item, 'saveKey' => 'press-0000000000000001' };
        Test.startTest();
        for (Integer i = 0; i < 2; i++) {
            System.assertEquals(1, ((List<Object>) itemIn(call('Director', 'POST', 'note', note), item).get('notes')).size());
            System.assertEquals(true, call('Director', 'POST', 'disclosure', conflict).get('ok'));
        }
        // The key is only ever this person's own: the Secretary's press with the same one is another record.
        note.put('seatId', ids.get('seatTwo'));
        conflict.put('seatId', ids.get('seatTwo'));
        System.assertEquals(200, call('Secretary', 'POST', 'note', note).get('_status'));
        Map<String, Object> seen = itemIn(call('Secretary', 'POST', 'disclosure', conflict), item);
        Test.stopTest();
        System.assertEquals(2, ((List<Object>) seen.get('notes')).size());
        System.assertEquals(2, ((List<Object>) seen.get('disclosures')).size());
        // The fields take a key once, whatever finds nothing first.
        System.runAs(u('Secretary')) {
            WCF_Board.saveKey = u('Secretary').Id + ':press-0000000000000001';
            for (SObject r : new List<SObject>{ new WCF_Board_Note__c(Item__c = item, Seat__c = ids.get('seatTwo'), Type__c = 'Question', Body__c = 'Again'),
                    new WCF_Board_Disclosure__c(Item__c = item, Seat__c = ids.get('seatTwo')) }) {
                try {
                    insert r;
                    System.assert(false, 'should refuse');
                } catch (DmlException e) { System.assertEquals(StatusCode.DUPLICATE_VALUE, e.getDmlType(0)); }
            }
            WCF_Board.saveKey = null;
        }
    }

    @IsTest
    static void onlyAVerifiedFormalActionDecides() {
        insert new WCF_Decision_Authority__c(Request_Type__c = 'K9 operating cost', Active__c = true, Approver__c = u('Approver').Id, Max_Amount__c = 500);
        Id reqId;
        System.runAs(u('Requester')) {
            WCF_Approval_Request__c r = new WCF_Approval_Request__c(Request_Type__c = 'K9 operating cost', Title__c = 'Vet surgery', Reason__c = 'Urgent care', Amount__c = 1200);
            insert r;
            reqId = r.Id;
        }
        System.runAs(u('Approver')) { update new WCF_Approval_Request__c(Id = reqId, Status__c = 'Awaiting board', Decision_Note__c = 'Above the staff limit'); }
        Id fromReq = [SELECT Board_Item__c FROM WCF_Approval_Request__c WHERE Id = :reqId].Board_Item__c;
        Map<String, Id> ids = ready('Board');
        Id cid = ids.get('cycle');
        System.runAs(u('Secretary')) {
            update new WCF_Board_Item__c(Id = fromReq, Cycle__c = cid);
            insert new WCF_Board_Revision__c(Item__c = fromReq, Resolution_Text__c = 'RESOLVED, that the board approves the vet surgery cost of $1,200.');
        }
        // A new item in the draft needs the Chair's sign-off again.
        System.assertEquals(false, [SELECT Chair_Release_OK__c FROM WCF_Board_Cycle__c WHERE Id = :cid].Chair_Release_OK__c);
        System.runAs(u('Chair')) { update new WCF_Board_Cycle__c(Id = cid, Chair_Release_OK__c = true); }
        issue(cid, null);
        Test.startTest();
        System.assertEquals('cycle_not_closed', call('Secretary', 'POST', 'closeout', closeout(fromReq, 'Approved', 1)).get('error'));
        System.assertEquals('notice_required', call('Secretary', 'POST', 'revision', new Map<String, Object>{ 'itemId' => fromReq,
            'text' => 'RESOLVED, up to $1,300.', 'whatChanged' => 'Higher estimate', 'material' => true }).get('error'));
        Map<String, Object> revised = call('Secretary', 'POST', 'revision', new Map<String, Object>{ 'itemId' => fromReq, 'text' => 'RESOLVED, up to $1,300.',
            'whatChanged' => 'Higher estimate', 'material' => true, 'notified' => 'Email to the roster' });
        System.assertEquals(2, itemIn(revised, fromReq).get('revision'), String.valueOf(revised));
        System.assertNotEquals(null, itemIn(revised, fromReq).get('reopenedUntil'));
        System.assertEquals('Closed', call('Secretary', 'POST', 'close', new Map<String, Object>{ 'id' => cid }).get('status'));
        System.assertEquals('not_current_revision', call('Secretary', 'POST', 'closeout', closeout(fromReq, 'Approved', 1)).get('error'));
        Map<String, Object> noBasis = closeout(fromReq, 'Approved', 2);
        noBasis.remove('basis');
        System.assertEquals('verification_required', call('Secretary', 'POST', 'closeout', noBasis).get('error'));
        Map<String, Object> done = call('Secretary', 'POST', 'closeout', closeout(fromReq, 'Approved', 2));
        System.assertEquals('Approved', itemIn(done, fromReq).get('disposition'), String.valueOf(done));
        System.assertEquals('decision_is_final', call('Secretary', 'POST', 'closeout', closeout(fromReq, 'Not approved', 2)).get('error'));
        // Who follows through, and by when, can still change. The outcome can't.
        Map<String, Object> moved = itemIn(call('Secretary', 'POST', 'closeout', new Map<String, Object>{ 'itemId' => fromReq, 'ownerId' => String.valueOf(u('Chair').Id),
            'dueOn' => String.valueOf(Date.today().addDays(45)) }), fromReq);
        System.assertEquals(String.valueOf(Date.today().addDays(45)), moved.get('dueOn'));
        System.assertEquals('Approved', moved.get('disposition'));
        System.assertEquals('lane_cannot_decide', call('Secretary', 'POST', 'closeout', closeout(ids.get('info'), 'Approved', 0)).get('error'));
        System.assertEquals('evidence_required', call('Secretary', 'POST', 'complete', new Map<String, Object>{ 'itemId' => fromReq,
            'completedOn' => String.valueOf(Date.today()) }).get('error'));
        Map<String, Object> complete = call('Secretary', 'POST', 'complete', new Map<String, Object>{ 'itemId' => fromReq,
            'completedOn' => String.valueOf(Date.today()), 'evidence' => 'Paid by Finance, invoice on file' });
        Test.stopTest();
        System.assertEquals(String.valueOf(Date.today()), itemIn(complete, fromReq).get('completedOn'));
        // The verified board answer goes back to the staff request.
        WCF_Approval_Request__c req = [SELECT Status__c, Expires_On__c FROM WCF_Approval_Request__c WHERE Id = :reqId];
        System.assertEquals('Approved', req.Status__c);
        System.assertNotEquals(null, req.Expires_On__c);
    }

    @IsTest
    static void anItemTheBoardWillNotDecideClosesItsRequest() {
        insert new WCF_Decision_Authority__c(Request_Type__c = 'K9 operating cost', Active__c = true, Approver__c = u('Approver').Id, Max_Amount__c = 500);
        List<WCF_Approval_Request__c> asked = new List<WCF_Approval_Request__c>();
        System.runAs(u('Requester')) {
            for (String t : new List<String>{ 'Vet surgery', 'Kennel fence', 'Van repair' })
                asked.add(new WCF_Approval_Request__c(Request_Type__c = 'K9 operating cost', Title__c = t, Reason__c = 'Needed', Amount__c = 1200));
            insert asked;
        }
        System.runAs(u('Approver')) {
            for (WCF_Approval_Request__c r : asked) update new WCF_Approval_Request__c(Id = r.Id, Status__c = 'Awaiting board', Decision_Note__c = 'Above the staff limit');
        }
        List<WCF_Board_Item__c> items = new List<WCF_Board_Item__c>();
        for (WCF_Approval_Request__c r : asked) items.add(new WCF_Board_Item__c(Id = [SELECT Board_Item__c FROM WCF_Approval_Request__c WHERE Id = :r.Id].Board_Item__c));
        Id cid = ready('Board').get('cycle');
        System.runAs(u('Secretary')) {
            List<WCF_Board_Revision__c> words = new List<WCF_Board_Revision__c>();
            for (WCF_Board_Item__c i : items) {
                i.Cycle__c = cid;
                words.add(new WCF_Board_Revision__c(Item__c = i.Id, Resolution_Text__c = 'RESOLVED, that the board approves the cost of $1,200.'));
            }
            update items;
            insert words;
        }
        System.runAs(u('Chair')) { update new WCF_Board_Cycle__c(Id = cid, Chair_Release_OK__c = true); }
        issue(cid, null);
        Test.startTest();
        System.assertEquals('Closed', call('Secretary', 'POST', 'close', new Map<String, Object>{ 'id' => cid }).get('status'));
        List<String> outcomes = new List<String>{ 'Withdrawn', 'Information only', 'Deferred' };
        for (Integer k = 0; k < 3; k++) {
            Map<String, Object> b = new Map<String, Object>{ 'itemId' => items[k].Id, 'disposition' => outcomes[k] };
            if (outcomes[k] == 'Deferred') b.put('carryForwardOn', String.valueOf(Date.today().addDays(30)));
            Map<String, Object> r = call('Secretary', 'POST', 'closeout', b);
            System.assertEquals(200, r.get('_status'), String.valueOf(r));
        }
        Test.stopTest();
        List<String> now = new List<String>();
        for (WCF_Approval_Request__c r : asked) now.add([SELECT Status__c FROM WCF_Approval_Request__c WHERE Id = :r.Id].Status__c);
        System.assertEquals(new List<String>{ 'Withdrawn', 'Withdrawn', 'Awaiting board' }, now, 'a deferred item is still to be decided');
    }

    @IsTest
    static void committeesNameTheirAuthorityAndOnlyRecommend() {
        System.assertEquals('committee_authority_required', call('Secretary', 'POST', 'cycle', new Map<String, Object>{ 'packetId' => '2027-Q1-FC02',
            'kind' => 'Committee', 'committee' => 'Finance Committee' }).get('error'));
        Map<String, Id> ids = ready('Committee');
        Id cid = ids.get('cycle');
        Map<String, Object> issued = issue(cid, new List<Id>{ ids.get('seatOne') });
        System.assertEquals(1, ((List<Object>) issued.get('recipients')).size());
        System.assertEquals('CR-02', itemIn(issued, ids.get('decision')).get('code'));
        Test.startTest();
        call('Secretary', 'POST', 'close', new Map<String, Object>{ 'id' => cid });
        System.assertEquals('not_a_committee_disposition', call('Secretary', 'POST', 'closeout', closeout(ids.get('decision'), 'Approved', 1)).get('error'));
        Map<String, Object> r = call('Secretary', 'POST', 'closeout', closeout(ids.get('decision'), 'Recommended to the board', 1));
        Test.stopTest();
        System.assertEquals('Recommended to the board', itemIn(r, ids.get('decision')).get('disposition'), String.valueOf(r));
        WCF_Board_Item__c made = [SELECT Cycle__c, Authority__c, Lane__c, Current_Revision__c FROM WCF_Board_Item__c WHERE From_Committee_Item__c = :ids.get('decision')];
        System.assertEquals(null, made.Cycle__c);
        System.assertEquals('Board', made.Authority__c);
        System.assertEquals(1, made.Current_Revision__c.intValue());
    }

    @IsTest
    static void theRegisterTracksAdoptionAndSignatures() {
        Map<String, Id> ids = ready('Board');
        Id cid = ids.get('cycle');
        issue(cid, null);
        System.runAs(u('Secretary')) {
            update new WCF_Board_Cycle__c(Id = cid, Status__c = 'Closed');
            update new WCF_Board_Item__c(Id = ids.get('decision'), Action_Path__c = 'Formal meeting', Verified_By_Name__c = 'ZZTEST Secretary', Verified_On__c = Date.today(),
                Verification_Basis__c = 'Signed minutes', Formal_Record_Url__c = 'https://example.org/minutes/1', Meeting_Summary__c = 'Adopted at the meeting.',
                Disposition__c = 'Approved', Disposition_Revision__c = 1, Owner_If_Approved__c = u('Secretary').Id, Due_On__c = Date.today().addDays(30));
        }
        Test.startTest();
        System.assertEquals('bad_code', call('Secretary', 'POST', 'doc', new Map<String, Object>{ 'code' => 'X1', 'title' => 'Wrong' }).get('error'));
        Map<String, Object> seeded = call('Secretary', 'POST', 'doc-seed', new Map<String, Object>{ 'docs' => new List<Object>{
            new Map<String, Object>{ 'code' => 'D01', 'title' => 'Service acceptance', 'kind' => 'Director form', 'appliesTo' => 'All seats' } } });
        System.assertEquals('Draft', ((Map<String, Object>) ((List<Object>) seeded.get('docs'))[0]).get('status'));
        Map<String, Object> doc = new Map<String, Object>{ 'code' => 'S01', 'title' => 'Event fundraising commitment', 'kind' => 'Supplementary form',
            'appliesTo' => 'Event fundraising', 'revision' => '2027-1', 'status' => 'Approved' };
        System.assertEquals('adoption_not_verified', call('Secretary', 'POST', 'doc', doc).get('error'));
        doc.putAll(new Map<String, Object>{ 'adoptedByItemId' => String.valueOf(ids.get('decision')), 'adoptedOn' => String.valueOf(Date.today()),
            'effectiveOn' => String.valueOf(Date.today()) });
        Map<String, Object> reg = call('Secretary', 'POST', 'doc', doc);
        Id docId = (Id) (String) ((Map<String, Object>) ((List<Object>) reg.get('docs'))[1]).get('id');
        reg = call('Secretary', 'POST', 'doc-issue', new Map<String, Object>{ 'docId' => docId, 'seatIds' => new List<Id>{ ids.get('seatOne') } });
        Id xid = (Id) (String) ((Map<String, Object>) ((List<Object>) reg.get('executions'))[0]).get('id');
        System.assertEquals('pledge_minimum', call('Secretary', 'POST', 'execution', new Map<String, Object>{ 'id' => xid, 'signature' => 'Signed',
            'signedOn' => String.valueOf(Date.today()), 'pledge' => 5000 }).get('error'));
        call('Secretary', 'POST', 'execution', new Map<String, Object>{ 'id' => xid, 'signature' => 'Signed', 'signedOn' => String.valueOf(Date.today()), 'pledge' => 100000 });
        System.assertEquals('evidence_required', call('Secretary', 'POST', 'execution', new Map<String, Object>{ 'id' => xid, 'verified' => true }).get('error'));
        call('Secretary', 'POST', 'execution', new Map<String, Object>{ 'id' => xid, 'verified' => true, 'evidenceLocation' => 'Board records folder' });
        // A new revision of the text needs adopting again, and the signature on the old one shows as out of date.
        reg = call('Secretary', 'POST', 'doc', new Map<String, Object>{ 'id' => String.valueOf(docId), 'revision' => '2027-2' });
        Integer director = (Integer) call('Director', 'GET', 'register', null).get('_status');
        Test.stopTest();
        Map<String, Object> d = (Map<String, Object>) ((List<Object>) reg.get('docs'))[1];
        Map<String, Object> x = (Map<String, Object>) ((List<Object>) reg.get('executions'))[0];
        System.assertEquals('Draft', d.get('status'));
        System.assertEquals(true, x.get('stale'));
        System.assertEquals('Signed', x.get('signature'));
        System.assertNotEquals(null, x.get('verifiedOn'));
        System.assertEquals(403, director);
    }

    /** How many of a review's own records Salesforce itself shares with this user: the cycle, then its items. */
    static List<Integer> shared(Id cid, Id user) {
        Set<Id> items = new Map<Id, WCF_Board_Item__c>([SELECT Id FROM WCF_Board_Item__c WHERE Cycle__c = :cid]).keySet();
        return new List<Integer>{ [SELECT COUNT() FROM WCF_Board_Cycle__Share WHERE ParentId = :cid AND UserOrGroupId = :user AND RowCause = 'Manual'],
            [SELECT COUNT() FROM WCF_Board_Item__Share WHERE ParentId IN :items AND UserOrGroupId = :user AND RowCause = 'Manual'] };
    }

    @IsTest
    static void takingADirectorsAccessAwayTakesTheirSharesToo() {
        Map<String, Id> ids = ready('Board');
        Id cid = ids.get('cycle'), one = ids.get('seatOne'), two = ids.get('seatTwo'), director = u('Director').Id;
        // The same person holds a second seat, checked the same way.
        System.runAs(u('Secretary')) { update new WCF_Board_Seat__c(Id = two, User__c = director); }
        WCF_Board.accessChecked = true;
        update new WCF_Board_Seat__c(Id = two, Access_Verified_On__c = System.now());
        WCF_Board.accessChecked = false;
        Test.startTest();
        issue(cid, null);
        // Issued: Salesforce itself lets the verified director read the review and its three items.
        System.assertEquals(new List<Integer>{ 1, 3 }, shared(cid, director));
        // One seat's access taken away: the other still stands, so nothing is taken.
        call('Secretary', 'POST', 'seat-revoke', new Map<String, Object>{ 'id' => String.valueOf(one) });
        System.assertEquals(new List<Integer>{ 1, 3 }, shared(cid, director));
        // Both taken away. The app kept them out before; Salesforce went on showing them every past review.
        call('Secretary', 'POST', 'seat-revoke', new Map<String, Object>{ 'id' => String.valueOf(two) });
        System.assertEquals(new List<Integer>{ 0, 0 }, shared(cid, director));
        // Checked again (the stand-in for the access check, then what WCF_BoardShare.verifyAccess does next), it comes back.
        WCF_Board.accessChecked = true;
        update new WCF_Board_Seat__c(Id = one, Access_Verified_On__c = System.now());
        WCF_Board.accessChecked = false;
        WCF_BoardShare.shareCycles(new Set<Id>{ cid });
        System.assertEquals(new List<Integer>{ 1, 3 }, shared(cid, director));
        // A seat that goes to someone else loses its check, and its old user their shares.
        System.runAs(u('Secretary')) { update new WCF_Board_Seat__c(Id = one, User__c = u('Outsider').Id); }
        System.assertEquals(null, [SELECT Access_Verified_On__c FROM WCF_Board_Seat__c WHERE Id = :one].Access_Verified_On__c);
        System.assertEquals(new List<Integer>{ 0, 0 }, shared(cid, director));
        Test.stopTest();
    }

    @IsTest
    static void aDirectorSignsInOnlyAfterTheAccessCheck() {
        Test.startTest();
        Map<String, Object> roster = call('Secretary', 'POST', 'seat', new Map<String, Object>{ 'name' => 'ZZTEST Seat Three', 'seatType' => 'Director', 'active' => true,
            'verifiedBasis' => 'Annual report 2026', 'userId' => String.valueOf(u('Director').Id) });
        Map<String, Object> s = (Map<String, Object>) ((List<Object>) roster.get('seats'))[0];
        Id sid = (Id) (String) s.get('id');
        System.assertNotEquals(null, s.get('verifiedOn'));
        System.assertEquals(true, s.get('voting'));
        System.assertEquals(403, call('Chair', 'POST', 'seat', new Map<String, Object>{ 'name' => 'ZZTEST Seat Four' }).get('_status'));
        System.assertEquals(false, call('Director', 'GET', 'me', null).get('director'));
        System.assertEquals('no_board_role', call('Director', 'GET', 'overview', null).get('error'));
        Map<String, Object> check = call('Secretary', 'GET', 'access?seat=' + sid, null);
        System.assertEquals(false, check.get('ok'));
        System.assert(!((List<Object>) check.get('problems')).isEmpty());
        System.assertEquals('access_not_board_only', call('Secretary', 'POST', 'seat-access', new Map<String, Object>{ 'id' => String.valueOf(sid) }).get('error'));
        WCF_Board.accessChecked = true;
        update new WCF_Board_Seat__c(Id = sid, Access_Verified_On__c = System.now());
        WCF_Board.accessChecked = false;
        Boolean signedIn = (Boolean) call('Director', 'GET', 'me', null).get('director');
        call('Secretary', 'POST', 'seat-revoke', new Map<String, Object>{ 'id' => String.valueOf(sid) });
        Boolean afterRevoke = (Boolean) call('Director', 'GET', 'me', null).get('director');
        Test.stopTest();
        System.assertEquals(true, signedIn);
        System.assertEquals(false, afterRevoke);
        // Access fields are set only through the check.
        System.runAs(u('Secretary')) {
            try {
                update new WCF_Board_Seat__c(Id = sid, Access_Verified_On__c = System.now());
                System.assert(false, 'should refuse');
            } catch (DmlException e) { System.assertEquals('access_check_required', e.getDmlMessage(0)); }
        }
    }

    /** The wording's history: nobody edits a version, the Secretary included; a draft's can still be taken off. */
    @IsTest static void aVersionOfTheWordingIsNeverEdited() {
        Map<String, Id> ids = ready('Board');
        System.runAs(u('Secretary')) {
            WCF_Board_Revision__c v = [SELECT Id, Resolution_Text__c FROM WCF_Board_Revision__c WHERE Item__r.Cycle__c = :ids.get('cycle') LIMIT 1];
            v.Resolution_Text__c = 'RESOLVED, something else.';
            Database.SaveResult r = Database.update(v, false);
            System.assertEquals(false, r.isSuccess());
            System.assert(r.getErrors()[0].getMessage().contains('revisions_are_kept'), r.getErrors()[0].getMessage());
            System.assertEquals(true, Database.delete(v.Id, false).isSuccess());
        }
    }
}
