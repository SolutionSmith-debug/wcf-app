/** Board meetings (WCF_BoardMeetings, WCF_AppBoardMeetings, WCF_MemberBoard): who may do what, what makes a vote count, and what nobody can change. */
@IsTest
private class WCF_BoardMeetingsTest {
    static final String WORDS = 'RESOLVED, that the club buys two maps.';
    static Integer pressed = 0;
    static User sec, chair, reader, service;

    /** Three voting directors and an advisor, each with an account but the third, and a member who is on no board. */
    @TestSetup static void data() {
        List<Contact> cs = new List<Contact>();
        for (String n : new List<String>{ 'One', 'Two', 'Three', 'Advisor', 'Nobody' }) cs.add(new Contact(FirstName = 'Zz', LastName = 'ZZTEST Bm ' + n, Email = 'zz.bm.' + n.toLowerCase() + '@example.com'));
        insert cs;
        System.runAs(WCF_AppTestRoles.staff('bmsetup', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Secretary' })) {
            List<WCF_Board_Seat__c> seats = new List<WCF_Board_Seat__c>();
            for (Integer i = 0; i < 4; i++) seats.add(new WCF_Board_Seat__c(Name = cs[i].LastName, Seat_Type__c = i == 3 ? 'Strategic advisor' : 'Director', Office__c = 'None', Active__c = true, Verified_Basis__c = 'Annual report 2026', Contact__c = cs[i].Id, App_Open__c = i != 2));
            insert seats;
        }
    }
    static User secretary() { if (sec == null) sec = WCF_AppTestRoles.staff('bmsec', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Secretary' }); return sec; }
    static User theChair() { if (chair == null) chair = WCF_AppTestRoles.staff('bmchair', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Chair' }); return chair; }
    static User responder() { if (reader == null) reader = WCF_AppTestRoles.staff('bmread', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Board_Responder' }); return reader; }
    static User app() { if (service == null) service = WCF_AppTestRoles.staff('bmapp', new List<String>{ 'WCF_Member_Service' }); return service; }
    // Looked up once: one test may ask Salesforce 100 things.
    static Map<String, Id> people, seated;
    static Id person(String n) {
        if (people == null) { people = new Map<String, Id>(); for (Contact c : [SELECT Id, LastName FROM Contact WHERE LastName LIKE 'ZZTEST Bm %']) people.put(c.LastName.removeStart('ZZTEST Bm '), c.Id); }
        return people.get(n);
    }
    static Id seat(String n) {
        if (seated == null) { seated = new Map<String, Id>(); for (WCF_Board_Seat__c c : [SELECT Id, Name FROM WCF_Board_Seat__c]) seated.put(c.Name.removeStart('ZZTEST Bm '), c.Id); }
        return seated.get(n);
    }

    static Map<String, Object> call(User u, Boolean member, String verb, String route, Map<String, Object> body, Integer expected) {
        String said; Integer status;
        System.runAs(u) {
            RestRequest req = new RestRequest();
            req.httpMethod = verb;
            req.requestURI = '/services/apexrest' + (member ? '/wcfmemberboard/v1/' : '/wcfapp/v1/board-meetings/') + route.substringBefore('?');
            if (route.contains('?')) for (String kv : route.substringAfter('?').split('&')) req.addParameter(kv.substringBefore('='), kv.substringAfter('='));
            if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
            RestContext.request = req;
            RestContext.response = new RestResponse();
            if (member) { if (verb == 'GET') WCF_MemberBoard.doGet(); else WCF_MemberBoard.doPost(); }
            else if (verb == 'GET') WCF_AppBoardMeetings.doGet(); else WCF_AppBoardMeetings.doPost();
            said = RestContext.response.responseBody.toString();
            status = RestContext.response.statusCode;
        }
        System.assertEquals(expected, status, route + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> look(User u, String route, Integer expected) { return call(u, false, 'GET', route, null, expected); }
    static Map<String, Object> post(User u, String what, Map<String, Object> b, Integer expected) { return call(u, false, 'POST', what, b, expected); }
    static void refused(User u, String what, Map<String, Object> b, Integer status, String code) { System.assertEquals(code, post(u, what, b, status).get('error'), what); }
    static Map<String, Object> own(String who, String route) { return call(app(), true, 'GET', route + (route.contains('?') ? '&' : '?') + 'contact=' + person(who), null, 200); }
    static Map<String, Object> mine(String who, String what, Map<String, Object> b, Integer expected) { b.put('contact', person(who)); return call(app(), true, 'POST', what, b, expected); }
    static void notMine(String who, String what, Map<String, Object> b, Integer status, String code) { System.assertEquals(code, mine(who, what, b, status).get('error'), who + ' ' + what); }
    static Map<String, Object> o(String k, Object v) { return new Map<String, Object>{ k => v }; }
    static Map<String, Object> o(String k, Object v, String k2, Object v2) { return new Map<String, Object>{ k => v, k2 => v2 }; }
    static Map<String, Object> o(String k, Object v, String k2, Object v2, String k3, Object v3) { return new Map<String, Object>{ k => v, k2 => v2, k3 => v3 }; }
    static String iso(Datetime t) { return t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    static String key() { return 'zztest-board-key-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static Object of_x(Object row, String k) { return ((Map<String, Object>) row).get(k); }
    static Map<String, Object> first(Map<String, Object> d, String list_x) { return (Map<String, Object>) ((List<Object>) d.get(list_x))[0]; }
    static List<Object> rows(Map<String, Object> d, String list_x) { return (List<Object>) d.get(list_x); }

    static Id planned(String title, Datetime at) {
        Id m = (Id) post(secretary(), 'meeting', new Map<String, Object>{ 'title' => title, 'kind' => 'Quarterly', 'startsAt' => iso(at), 'minutes' => 60, 'saveKey' => key() }, 200).get('id');
        post(secretary(), 'status', o('id', m, 'to', 'Planned'), 200);
        return m;
    }
    /** Called to order with these people present. */
    static Id sitting(List<String> there) {
        Id m = planned('First quarter', System.now().addMinutes(10));
        post(secretary(), 'status', o('id', m, 'to', 'In session'), 200);
        for (String n : there) post(secretary(), 'attend', new Map<String, Object>{ 'id' => m, 'seatId' => seat(n), 'state' => 'Present', 'how' => 'Zoom' }, 200);
        return m;
    }
    static Map<String, Object> moved(Id meeting) { return new Map<String, Object>{ 'way' => 'Meeting', 'meetingId' => meeting, 'wording' => WORDS, 'movedById' => seat('One'), 'secondedById' => seat('Two'), 'saveKey' => key() }; }
    static Id item() { return (Id) post(secretary(), 'item', new Map<String, Object>{ 'topic' => 'Maps', 'wording' => WORDS, 'requestedOutcome' => 'Buy them', 'saveKey' => key() }, 200).get('id'); }

    @IsTest static void onlyTheBoardsOwnPeopleGetIn() {
        User plain = WCF_AppTestRoles.staff('bmplain', new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(plain) {
            try { WCF_BoardMeetings.staff(); System.assert(false, 'no board role, no board'); } catch (WCF_Fitness.StopException e) { System.assertEquals('no_board_role', e.code); }
            System.assertEquals(null, WCF_BoardMeetings.staffWaiting());
        }
        Id m = (Id) post(theChair(), 'meeting', new Map<String, Object>{ 'title' => 'Planning', 'kind' => 'Special' }, 200).get('id');
        System.assertEquals(1, rows(look(secretary(), '', 200), 'meetings').size());
        System.assert(!look(responder(), '', 200).containsKey('chat'), 'a responder answers questions, and does not read the board\'s chat');
        look(responder(), 'chat', 403);
        refused(responder(), 'meeting', new Map<String, Object>{ 'title' => 'X', 'kind' => 'Special' }, 403, 'forbidden');
        // Who is on the board, whose pages are open and minutes approved elsewhere are the Secretary's.
        refused(theChair(), 'account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 403, 'forbidden');

        Test.startTest();   // a fresh count: one part of a test may ask Salesforce 100 things
        System.assertEquals(false, own('Nobody', 'me').get('onBoard'));
        System.assertEquals('not_on_board', call(app(), true, 'GET', 'home?contact=' + person('Nobody'), null, 403).get('error'));
        System.assertEquals('not_on_board', call(app(), true, 'GET', 'home?contact=' + person('Three'), null, 403).get('error'), 'on the board, but the pages are not open yet');
        notMine('Nobody', 'say', o('text', 'Hello'), 403, 'not_on_board');
        call(app(), true, 'GET', 'me?contact=nope', null, 400);
        System.assertEquals(true, own('One', 'me').get('onBoard'));
        System.assertEquals(0, rows(own('One', 'home'), 'meetings').size(), 'a meeting still being planned is not shared');
        call(app(), true, 'GET', 'meeting?contact=' + person('One') + '&id=' + m, null, 404);

        // The Secretary opens a seat's pages for a person, and they close with the seat.
        refused(secretary(), 'account', o('id', seat('Three'), 'contactId', person('One'), 'open', true), 409, 'person_has_seat');
        refused(secretary(), 'account', o('id', seat('Three'), 'contactId', null, 'open', true), 400, 'person_required');
        post(secretary(), 'account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 200);
        System.assertEquals(true, own('Three', 'me').get('onBoard'));
        System.runAs(secretary()) { update new WCF_Board_Seat__c(Id = seat('Three'), Active__c = false); }
        System.assertEquals(false, own('Three', 'me').get('onBoard'));
        System.assertEquals(false, [SELECT App_Open__c FROM WCF_Board_Seat__c WHERE Id = :seat('Three')].App_Open__c);
        Test.stopTest();
    }

    @IsTest static void aMeetingIsPlannedSharedAndAnswered() {
        String k = key();
        Map<String, Object> f = new Map<String, Object>{ 'title' => 'First quarter', 'kind' => 'Quarterly', 'saveKey' => k };
        Id m = (Id) post(secretary(), 'meeting', f, 200).get('id');
        System.assertEquals(m, post(secretary(), 'meeting', f, 200).get('id'), 'one press, one meeting');
        refused(secretary(), 'status', o('id', m, 'to', 'Planned'), 400, 'time_required');
        Map<String, Object> d = look(secretary(), 'meeting/' + m, 200);
        refused(secretary(), 'meeting', o('id', m, 'seen', '2026-01-01T00:00:00.000Z', 'title', 'Other'), 409, 'changed');
        refused(secretary(), 'meeting', new Map<String, Object>{ 'id' => m, 'seen' => d.get('seen'), 'quorumNeeded' => 3 }, 400, 'quorum_basis_required');
        refused(secretary(), 'meeting', new Map<String, Object>{ 'id' => m, 'seen' => d.get('seen'), 'noticeRecord' => 'http://example.com' }, 400, 'bad_link');
        post(secretary(), 'meeting', new Map<String, Object>{ 'id' => m, 'seen' => d.get('seen'), 'startsAt' => iso(System.now().addDays(9)), 'agenda' => new List<Object>{ o('key', 'call', 'title', 'Call to order', 'notes', 'Only for staff yet') } }, 200);
        post(secretary(), 'status', o('id', m, 'to', 'Planned'), 200);
        refused(secretary(), 'status', o('id', m, 'to', 'In session'), 409, 'not_the_day');
        refused(secretary(), 'status', o('id', m, 'to', 'Ended'), 409, 'bad_change');

        Test.startTest();
        System.assertEquals('plan', first(own('One', 'me'), 'mine').get('kind'));
        d = own('One', 'meeting?id=' + m);
        System.assertEquals(null, of_x(rows(d, 'agenda')[0], 'notes'), 'what is written down waits until the minutes go out');
        System.assert(!((Map<String, Object>) rows(d, 'seats')[0]).containsKey('personId'));
        System.assertEquals(new List<Object>{ 3, 2 }, new List<Object>{ d.get('inOffice'), d.get('quorumNeeded') }, 'a majority of the three directors in office');
        mine('One', 'plan', o('id', m, 'plan', 'Coming'), 200);
        System.assertEquals(0, rows(own('One', 'me'), 'mine').size());
        notMine('One', 'plan', o('id', m, 'plan', 'Perhaps'), 400, 'bad_details');
        notMine('One', 'here', o('id', m), 409, 'not_in_session');
        System.assertEquals('Coming', first(look(secretary(), 'meeting/' + m, 200), 'attendance').get('plan'));
        Test.stopTest();
    }
    @IsTest static void anItemGoesOnAnAgendaAndComesBackWhenTheMeetingIsCancelled() {
        Id m = planned('First quarter', System.now().addDays(9)), i = item();
        System.assertEquals(0, rows(own('One', 'home'), 'items').size(), 'nobody has shared it');
        post(theChair(), 'agenda', o('id', i, 'meetingId', m), 200);
        System.assertEquals('Maps', first(own('One', 'meeting?id=' + m), 'items').get('topic'));
        System.assertEquals(WORDS, own('One', 'item?id=' + i).get('wording'));
        post(secretary(), 'status', o('id', m, 'to', 'Cancelled'), 200);
        System.assertEquals(null, [SELECT Meeting__c FROM WCF_Board_Item__c WHERE Id = :i].Meeting__c);
        refused(secretary(), 'status', o('id', m, 'to', 'Planned'), 409, 'bad_change');
    }

    @IsTest static void aVoteNeedsAQuorumAndEveryonesAnswer() {
        Id m = sitting(new List<String>{ 'One' });
        Id x = (Id) post(secretary(), 'motion', moved(m), 200).get('id');
        refused(secretary(), 'open', o('id', x), 409, 'no_quorum');
        post(secretary(), 'attend', new Map<String, Object>{ 'id' => m, 'seatId' => seat('Advisor'), 'state' => 'Present' }, 200);
        refused(secretary(), 'open', o('id', x), 409, 'no_quorum');
        for (String n : new List<String>{ 'Two', 'Three' }) post(secretary(), 'attend', new Map<String, Object>{ 'id' => m, 'seatId' => seat(n), 'state' => 'Present' }, 200);
        notMine('One', 'vote', o('id', x, 'vote', 'For'), 409, 'vote_closed');
        post(theChair(), 'open', o('id', x), 200);
        Test.startTest();
        Map<String, Object> again = moved(m);
        again.put('id', x);
        refused(secretary(), 'motion', again, 409, 'motion_locked');
        mine('One', 'vote', o('id', x, 'vote', 'Against'), 200);
        mine('One', 'vote', o('id', x, 'vote', 'For'), 200);
        notMine('Advisor', 'vote', o('id', x, 'vote', 'For'), 403, 'not_a_voter');
        notMine('Two', 'vote', o('id', x, 'vote', 'Yes'), 400, 'bad_details');
        // Nobody else sees how someone voted while it is open.
        Map<String, Object> seen = first(own('Two', 'meeting?id=' + m), 'motions');
        System.assertEquals(1, rows(seen, 'answered').size());
        System.assertEquals(0, rows(seen, 'votes').size());
        System.assertEquals(0, rows(first(look(secretary(), 'meeting/' + m, 200), 'motions'), 'votes').size());
        refused(secretary(), 'close', o('id', x), 409, 'votes_missing');
        refused(secretary(), 'vote', o('id', x, 'seatId', seat('One'), 'vote', 'Against'), 409, 'voted_already');
        refused(theChair(), 'vote', o('id', x, 'seatId', seat('Three'), 'vote', 'For'), 403, 'forbidden');
        mine('Two', 'vote', o('id', x, 'vote', 'Abstain'), 200);
        post(secretary(), 'vote', o('id', x, 'seatId', seat('Three'), 'vote', 'Against'), 200);
        refused(secretary(), 'status', o('id', m, 'to', 'Ended'), 409, 'vote_open');
        post(secretary(), 'close', o('id', x), 200);
        WCF_Board_Motion__c r = [SELECT Result__c, Needed__c, Present__c, For__c, Against__c, Abstained__c, (SELECT Vote__c, Earlier__c, By_Secretary__c FROM Votes__r WHERE Seat__c = :seat('One')) FROM WCF_Board_Motion__c WHERE Id = :x];
        System.assertEquals(new List<Object>{ 'Not carried', 2, 3, 1, 1, 1 }, new List<Object>{ r.Result__c, r.Needed__c.intValue(), r.Present__c.intValue(), r.For__c.intValue(), r.Against__c.intValue(), r.Abstained__c.intValue() }, 'one of three present is no majority, though more were for it than against it');
        System.assert(r.Votes__r[0].Earlier__c.contains('Against'), 'a changed answer keeps the one before');
        System.assertEquals(3, rows(first(own('Advisor', 'meeting?id=' + m), 'motions'), 'votes').size(), 'the result shows who voted how');
        notMine('Two', 'vote', o('id', x, 'vote', 'For'), 409, 'vote_closed');
        Test.stopTest();
    }

    @IsTest static void nothingChangesFromOutsideTheApp() {
        Id m = sitting(new List<String>{ 'One', 'Two' }), x = (Id) post(secretary(), 'motion', moved(m), 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        mine('One', 'vote', o('id', x, 'vote', 'For'), 200);
        WCF_Board_Vote__c v = [SELECT Id FROM WCF_Board_Vote__c WHERE Motion__c = :x];
        for (SObject s : new List<SObject>{ new WCF_Board_Vote__c(Id = v.Id, Vote__c = 'Against'), new WCF_Board_Motion__c(Id = x, Result__c = 'Carried'), new WCF_Board_Meeting__c(Id = m, Minutes_Status__c = 'Approved') }) {
            Database.SaveResult r = Database.update(s, false);
            System.assert(!r.isSuccess() && r.getErrors()[0].getMessage().contains('app_only'), String.valueOf(s));
        }
        System.assert(!Database.insert(new WCF_Board_Vote__c(Motion__c = x, Seat__c = seat('Two'), Vote__c = 'For', Key__c = 'zz'), false).isSuccess());
        refused(secretary(), 'withdraw', o('id', m), 400, 'bad_id');
        refused(secretary(), 'nothing', o('id', m), 404, 'not_found');
        look(secretary(), 'nothing', 404);
    }

    @IsTest static void aWrittenConsentNeedsEveryDirector() {
        Id i = item();
        Map<String, Object> f = new Map<String, Object>{ 'way' => 'Written', 'itemId' => i, 'dueOn' => String.valueOf(Date.today().addDays(5)), 'saveKey' => key() };
        Id x = (Id) post(secretary(), 'motion', f, 200).get('id');
        System.assertEquals(WORDS, [SELECT Wording__c FROM WCF_Board_Motion__c WHERE Id = :x].Wording__c, 'an item\'s own wording');
        System.assertEquals(0, rows(own('One', 'home'), 'written').size());
        refused(secretary(), 'open', o('id', x), 409, 'director_without_account');
        post(secretary(), 'account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 200);
        post(secretary(), 'open', o('id', x), 200);
        System.assertEquals('sign', first(own('Two', 'me'), 'mine').get('kind'));
        refused(secretary(), 'item', o('id', i, 'wording', 'RESOLVED, that the club buys nine maps.'), 409, 'wording_voted');
        Test.startTest();
        notMine('One', 'sign', o('id', x, 'yes', true, 'words', 'I consent.'), 400, 'bad_details');
        mine('One', 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => 'Zz One', 'words' => 'I consent.' }, 200);
        notMine('One', 'vote', o('id', x, 'vote', 'For'), 409, 'vote_closed');
        notMine('Advisor', 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => 'Zz A', 'words' => 'I consent.' }, 403, 'not_a_voter');
        refused(secretary(), 'vote', o('id', x, 'seatId', seat('Two'), 'vote', 'For'), 409, 'vote_closed');
        mine('Two', 'sign', o('id', x, 'yes', false), 200);
        mine('Three', 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => 'Zz Three', 'words' => 'I consent.' }, 200);
        System.assertEquals('Open', [SELECT State__c FROM WCF_Board_Motion__c WHERE Id = :x].State__c, 'two of three is not the board');
        mine('Two', 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => 'Zz Two', 'words' => 'I consent.' }, 200);
        WCF_Board_Motion__c r = [SELECT State__c, Result__c, For__c, Needed__c FROM WCF_Board_Motion__c WHERE Id = :x];
        System.assertEquals(new List<Object>{ 'Closed', 'Carried', 3, 3 }, new List<Object>{ r.State__c, r.Result__c, r.For__c.intValue(), r.Needed__c.intValue() });
        // The answer goes on the item once the signed record is filed, with no review cycle.
        Map<String, Object> done = o('id', x, 'ownerId', secretary().Id, 'dueOn', String.valueOf(Date.today().addDays(30)));
        refused(secretary(), 'outcome', done, 409, 'record_not_filed');
        post(secretary(), 'consent', o('id', x, 'url', 'https://example.com/consent.pdf'), 200);
        post(secretary(), 'outcome', done, 200);
        WCF_Board_Item__c now = [SELECT Disposition__c, Action_Path__c, Formal_Record_Url__c FROM WCF_Board_Item__c WHERE Id = :i];
        System.assertEquals(new List<Object>{ 'Approved', 'Verified written action', 'https://example.com/consent.pdf' }, new List<Object>{ now.Disposition__c, now.Action_Path__c, now.Formal_Record_Url__c });
        Test.stopTest();
    }

    @IsTest static void aWrittenConsentNotEveryoneSignedDoesNotPass() {
        post(secretary(), 'account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 200);
        Id x = (Id) post(secretary(), 'motion', o('way', 'Written', 'wording', WORDS), 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        for (String n : new List<String>{ 'One', 'Two' }) mine(n, 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => n, 'words' => 'I consent.' }, 200);
        post(theChair(), 'close', o('id', x), 200);
        System.assertEquals('Not carried', [SELECT Result__c FROM WCF_Board_Motion__c WHERE Id = :x].Result__c, 'no answer is not consent');
        Id y = (Id) post(secretary(), 'motion', o('way', 'Written', 'wording', WORDS), 200).get('id');
        post(secretary(), 'withdraw', o('id', y), 200);
        refused(secretary(), 'open', o('id', y), 409, 'motion_locked');
    }

    @IsTest static void minutesAreReadApprovedAndFiled() {
        Id m = sitting(new List<String>{ 'One', 'Two', 'Three' });
        refused(secretary(), 'minutes', o('id', m, 'out', true), 409, 'not_ended');
        Id t = (Id) post(secretary(), 'task', new Map<String, Object>{ 'meetingId' => m, 'what' => 'Buy the maps', 'seatId' => seat('Two'), 'saveKey' => key() }, 200).get('id');
        post(secretary(), 'status', o('id', m, 'to', 'Ended'), 200);
        System.runAs(secretary()) { System.assertEquals('minutes', of_x(WCF_BoardMeetings.staffWaiting()[0], 'what')); }
        post(secretary(), 'minutes', o('id', m, 'out', true), 200);
        System.assertEquals('minutes', first(own('One', 'me'), 'mine').get('kind'));
        notMine('One', 'reply', o('id', m, 'version', 2, 'answer', 'Looks right'), 409, 'minutes_changed');
        notMine('One', 'reply', o('id', m, 'version', 1, 'answer', 'Correction'), 400, 'bad_details');
        mine('One', 'reply', new Map<String, Object>{ 'id' => m, 'version' => 1, 'answer' => 'Correction', 'note' => 'It was three maps' }, 200);
        mine('Two', 'reply', o('id', m, 'version', 1, 'answer', 'Looks right'), 200);
        System.assertEquals(1, rows(own('Two', 'meeting?id=' + m), 'replies').size(), 'their own answer, nobody else\'s');
        Test.startTest();
        Map<String, Object> d = look(secretary(), 'meeting/' + m, 200);
        System.assertEquals(2, rows(d, 'replies').size());
        System.runAs(theChair()) { System.assertEquals('corrections', of_x(WCF_BoardMeetings.staffWaiting()[0], 'what')); }
        for (Object r : rows(d, 'replies')) if (of_x(r, 'answer') == 'Correction') post(secretary(), 'settle', o('id', of_x(r, 'id'), 'settled', true), 200);
        post(secretary(), 'minutes', o('id', m, 'out', true), 200);
        // Approved by a motion: while the vote is open, and after it, the minutes can't change.
        post(secretary(), 'account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 200);
        Id x = (Id) post(secretary(), 'motion', o('way', 'Written', 'wording', 'RESOLVED, that the minutes are approved.', 'minutesOfId', m), 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        refused(secretary(), 'minutes', o('id', m, 'out', false), 409, 'minutes_being_voted');
        for (String n : new List<String>{ 'One', 'Two', 'Three' }) mine(n, 'sign', new Map<String, Object>{ 'id' => x, 'yes' => true, 'name' => n, 'words' => 'I consent.' }, 200);
        WCF_Board_Meeting__c now = [SELECT Minutes_Status__c, Minutes_Basis__c, Minutes_Version__c FROM WCF_Board_Meeting__c WHERE Id = :m];
        System.assertEquals('Approved', now.Minutes_Status__c);
        System.assertEquals(2, now.Minutes_Version__c);
        refused(secretary(), 'meeting', new Map<String, Object>{ 'id' => m, 'seen' => look(secretary(), 'meeting/' + m, 200).get('seen'), 'guests' => 'Someone' }, 409, 'minutes_locked');
        refused(theChair(), 'file', o('id', m, 'url', 'https://example.com/minutes.pdf'), 403, 'forbidden');
        post(secretary(), 'file', o('id', m, 'url', 'https://example.com/minutes.pdf'), 200);
        System.assertEquals('Filed', [SELECT Minutes_Status__c FROM WCF_Board_Meeting__c WHERE Id = :m].Minutes_Status__c);
        mine('Two', 'done', o('id', t, 'done', true), 200);
        notMine('One', 'done', o('id', t, 'done', false), 404, 'not_found');
        Test.stopTest();
    }

    @IsTest static void anItemIsAssignedVotedOnAndRecorded() {
        Id i = item();
        post(theChair(), 'assign', o('id', i, 'seatIds', new List<Object>{ seat('One'), seat('Advisor') }, 'dueOn', String.valueOf(Date.today().addDays(3))), 200);
        post(theChair(), 'assign', o('id', i, 'seatIds', new List<Object>{ seat('One') }), 200);
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Board_Task__c WHERE Item__c = :i], 'each once');
        Map<String, Object> d = own('One', 'item?id=' + i);
        Id t;
        for (Object r : rows(d, 'tasks')) if (of_x(r, 'mine') == true) t = (Id) of_x(r, 'id');
        mine('One', 'done', o('id', t, 'done', true, 'answer', 'Two maps are enough.'), 200);
        refused(secretary(), 'drop', o('id', t), 409, 'done_already');
        post(secretary(), 'drop', o('id', [SELECT Id FROM WCF_Board_Task__c WHERE Item__c = :i AND Seat__c = :seat('Advisor')].Id), 200);
        Test.startTest();
        Id m = sitting(new List<String>{ 'One', 'Two' });
        post(secretary(), 'agenda', o('id', i, 'meetingId', m), 200);
        Map<String, Object> f = moved(m);
        f.put('itemId', i);
        Id x = (Id) post(secretary(), 'motion', f, 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        mine('One', 'vote', o('id', x, 'vote', 'For'), 200);
        mine('Two', 'vote', o('id', x, 'vote', 'For'), 200);
        post(secretary(), 'close', o('id', x), 200);
        post(secretary(), 'status', o('id', m, 'to', 'Ended'), 200);
        post(secretary(), 'approved', o('id', m, 'on', String.valueOf(WCF_Fitness.today()), 'basis', 'The next meeting, on paper'), 200);
        post(secretary(), 'file', o('id', m, 'url', 'https://example.com/minutes.pdf'), 200);
        System.runAs(secretary()) { System.assertEquals('outcomes', of_x(WCF_BoardMeetings.staffWaiting()[0], 'what')); }
        post(secretary(), 'outcome', o('id', x, 'ownerId', secretary().Id, 'dueOn', String.valueOf(Date.today().addDays(30))), 200);
        WCF_Board_Item__c now = [SELECT Disposition__c, Action_Path__c, Meeting_Summary__c FROM WCF_Board_Item__c WHERE Id = :i];
        System.assertEquals(new List<Object>{ 'Approved', 'Formal meeting' }, new List<Object>{ now.Disposition__c, now.Action_Path__c });
        System.assert(now.Meeting_Summary__c.contains('2 for, 0 against'), now.Meeting_Summary__c);
        System.runAs(secretary()) { System.assertEquals(0, WCF_BoardMeetings.staffWaiting().size()); }
        Test.stopTest();
    }

    @IsTest static void theChatIsOneTalkForTheBoard() {
        Id i = item();
        Map<String, Object> f = o('text', 'Who has read the maps item?', 'itemId', i, 'saveKey', key());
        Id a = (Id) post(theChair(), 'say', f, 200).get('id');
        System.assertEquals(a, post(theChair(), 'say', f, 200).get('id'), 'one press, one message');
        System.assertEquals(1, of_x(own('One', 'home').get('chat'), 'news'));
        notMine('One', 'say', o('text', 'I have', 'itemId', i), 404, 'not_found');   // nobody has shared the item with the board
        mine('One', 'say', o('text', 'I have', 'saveKey', key()), 200);
        List<Object> said = rows(own('One', 'chat'), 'messages');
        System.assertEquals(new List<Object>{ 2, 'Chair', true }, new List<Object>{ said.size(), of_x(said[0], 'role'), of_x(said[1], 'mine') });
        mine('One', 'seen', o('at', of_x(said[1], 'at')), 200);
        System.assertEquals(0, of_x(own('One', 'home').get('chat'), 'news'));
        System.assertEquals(1, rows(look(secretary(), 'chat?item=' + i, 200), 'messages').size());
        look(secretary(), 'chat?n=0', 400);
    }

    // =========================== the Chair and the Secretary, from their own pages ===========================
    static void office(String who, String what) { System.runAs(secretary()) { update new WCF_Board_Seat__c(Id = seat(who), Office__c = what); } }
    static Set<String> waits(String who) {
        Set<String> out = new Set<String>();
        for (Object r : rows(own(who, 'me'), 'mine')) out.add((String) of_x(r, 'kind'));
        return out;
    }
    @IsTest static void theirOfficeSaysWhatTheyMayRun() {
        office('One', 'Chair');
        office('Two', 'Secretary');
        Map<String, Object> f = new Map<String, Object>{ 'title' => 'Second quarter', 'kind' => 'Quarterly', 'startsAt' => iso(System.now().addMinutes(10)), 'saveKey' => key() };
        notMine('Advisor', 'run/meeting', f, 403, 'forbidden');
        notMine('Nobody', 'run/meeting', f, 403, 'not_on_board');
        Id m = (Id) mine('One', 'run/meeting', f, 200).get('id');
        System.assertEquals(m, mine('One', 'run/meeting', f, 200).get('id'), 'one press, one meeting');
        // Still being planned: theirs to see, and nobody else's on the board.
        System.assertEquals('Planning', own('Two', 'meeting?id=' + m).get('status'));
        call(app(), true, 'GET', 'meeting?contact=' + person('Advisor') + '&id=' + m, null, 404);
        Map<String, Object> roles = (Map<String, Object>) own('One', 'home').get('roles');
        System.assertEquals(new List<Object>{ true, false, seat('One') }, new List<Object>{ roles.get('chair'), roles.get('secretary'), roles.get('seatId') });
        System.assert(!JSON.serialize(own('Two', 'home').get('seats')).contains('personId'), 'whose record a seat is stays with staff');

        Test.startTest();
        // Whose account opens is for staff, whatever office someone holds. So is nothing else that has a door of its own.
        notMine('Two', 'run/account', o('id', seat('Three'), 'contactId', person('Three'), 'open', true), 404, 'not_found');
        notMine('Two', 'run/say', o('text', 'Hello'), 404, 'not_found');
        notMine('Two', 'run/nothing', o('id', m), 404, 'not_found');
        System.assertEquals(false, [SELECT App_Open__c FROM WCF_Board_Seat__c WHERE Id = :seat('Three')].App_Open__c);
        WCF_BoardMeetings.Who own = WCF_BoardMeetings.member(person('Two'));
        try { WCF_BoardMeetings.seatAccount(own, seat('Three'), person('Three'), true); System.assert(false, 'staff only'); } catch (WCF_Fitness.StopException e) { System.assertEquals('forbidden', e.code); }
        // The list of who at WCF can be given a job is the Secretary's alone.
        System.assert(!rows(own('Two', 'owners'), 'owners').isEmpty());
        call(app(), true, 'GET', 'owners?contact=' + person('One'), null, 403);
        call(app(), true, 'GET', 'owners?contact=' + person('Advisor'), null, 403);
        // Any other office runs nothing, and an office that ends takes the tools with it.
        office('One', 'Vice Chair');
        notMine('One', 'run/status', o('id', m, 'to', 'Planned'), 403, 'forbidden');
        call(app(), true, 'GET', 'meeting?contact=' + person('One') + '&id=' + m, null, 404);
        office('Two', 'Treasurer');
        notMine('Two', 'run/status', o('id', m, 'to', 'Planned'), 403, 'forbidden');
        Test.stopTest();
    }

    @IsTest static void theyRunAMeetingFromTheirOwnPages() {
        office('One', 'Chair');
        office('Two', 'Secretary');
        Id i = (Id) mine('One', 'run/item', new Map<String, Object>{ 'topic' => 'Maps', 'wording' => WORDS, 'saveKey' => key() }, 200).get('id');
        call(app(), true, 'GET', 'item?contact=' + person('Advisor') + '&id=' + i, null, 404);
        notMine('One', 'run/item', o('id', i, 'topic', 'Charts'), 403, 'forbidden');   // the Chair adds one; changing it is the Secretary's
        mine('Two', 'run/item', new Map<String, Object>{ 'id' => i, 'topic' => 'Two maps', 'wording' => WORDS + ' This month.' }, 200);
        System.assertEquals('Two maps', [SELECT Topic__c FROM WCF_Board_Item__c WHERE Id = :i].Topic__c);
        System.assertEquals(false, WCF_Board.ownSecretary, 'on for one save only');
        Id m = planned('First quarter', System.now().addMinutes(10));
        mine('One', 'run/status', o('id', m, 'to', 'In session'), 200);

        Test.startTest();
        for (String n : new List<String>{ 'One', 'Two' }) mine('One', 'run/attend', new Map<String, Object>{ 'id' => m, 'seatId' => seat(n), 'state' => 'Present', 'how' => 'Zoom' }, 200);
        mine('One', 'run/agenda', o('id', i, 'meetingId', m), 200);
        Map<String, Object> f = moved(m);
        f.put('itemId', i);
        Id x = (Id) mine('Two', 'run/motion', f, 200).get('id');
        notMine('Advisor', 'run/open', o('id', x), 403, 'forbidden');
        mine('One', 'run/open', o('id', x), 200);
        // Nobody votes for the Secretary but the Secretary, and the Chair types in nobody's.
        notMine('Two', 'run/vote', o('id', x, 'seatId', seat('Two'), 'vote', 'For'), 409, 'own_vote');
        notMine('One', 'run/vote', o('id', x, 'seatId', seat('Two'), 'vote', 'For'), 403, 'forbidden');
        mine('Two', 'run/vote', o('id', x, 'seatId', seat('One'), 'vote', 'For'), 200);
        notMine('One', 'run/close', o('id', x), 409, 'votes_missing');
        mine('Two', 'vote', o('id', x, 'vote', 'For'), 200);
        mine('One', 'run/close', o('id', x), 200);
        mine('One', 'run/status', o('id', m, 'to', 'Ended'), 200);
        WCF_Board_Motion__c done = [SELECT Result__c, For__c FROM WCF_Board_Motion__c WHERE Id = :x];
        System.assertEquals(new List<Object>{ 'Carried', 2 }, new List<Object>{ done.Result__c, done.For__c.intValue() });
        Test.stopTest();
    }

    /** A carried motion on an item, both offices held, and the vote ready to close. In two tests, because Salesforce lets one ask it only 100 things. */
    static Map<String, Id> voted() {
        office('One', 'Chair');
        office('Two', 'Secretary');
        Id i = item(), m = sitting(new List<String>{ 'One', 'Two' });
        Map<String, Object> f = moved(m);
        f.put('itemId', i);
        Id x = (Id) post(secretary(), 'motion', f, 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        for (String n : new List<String>{ 'One', 'Two' }) mine(n, 'vote', o('id', x, 'vote', 'For'), 200);
        return new Map<String, Id>{ 'item' => i, 'meeting' => m, 'motion' => x };
    }
    static Map<String, Object> approvedNow(Id m) { return new Map<String, Object>{ 'id' => m, 'on' => String.valueOf(WCF_Fitness.today()), 'basis' => 'The next meeting, on paper' }; }

    @IsTest static void filingIsTheSecretarysOwn() {
        Map<String, Id> at = voted();
        Id m = at.get('meeting');

        Test.startTest();
        post(secretary(), 'close', o('id', at.get('motion')), 200);
        post(secretary(), 'status', o('id', m, 'to', 'Ended'), 200);
        System.assertEquals(new List<Boolean>{ true, false }, new List<Boolean>{ waits('One').contains('write'), waits('Advisor').contains('write') });
        mine('One', 'run/minutes', o('id', m, 'out', true), 200);
        mine('Advisor', 'reply', new Map<String, Object>{ 'id' => m, 'version' => 1, 'answer' => 'Correction', 'note' => 'It was three maps.' }, 200);
        System.assertEquals(new List<Boolean>{ true, false }, new List<Boolean>{ waits('One').contains('correct'), waits('Advisor').contains('correct') });
        System.assertEquals(1, rows(own('One', 'meeting?id=' + m), 'replies').size(), 'whoever keeps the minutes reads what should be corrected');
        mine('One', 'run/settle', o('id', [SELECT Id FROM WCF_Board_Minutes_Reply__c LIMIT 1].Id, 'settled', true), 200);
        notMine('One', 'run/approved', approvedNow(m), 403, 'forbidden');
        mine('Two', 'run/approved', approvedNow(m), 200);
        notMine('One', 'run/file', o('id', m, 'url', 'https://example.com/minutes.pdf'), 403, 'forbidden');
        Test.stopTest();
    }
    @IsTest static void outcomesAreTheSecretarysOwn() {
        Map<String, Id> at = voted();
        Id m = at.get('meeting');

        Test.startTest();
        post(secretary(), 'close', o('id', at.get('motion')), 200);
        post(secretary(), 'status', o('id', m, 'to', 'Ended'), 200);
        mine('One', 'run/minutes', o('id', m, 'out', true), 200);
        mine('Two', 'run/approved', approvedNow(m), 200);
        System.assertEquals(new List<Boolean>{ false, true }, new List<Boolean>{ waits('One').contains('file'), waits('Two').contains('file') });
        mine('Two', 'run/file', o('id', m, 'url', 'https://example.com/minutes.pdf'), 200);
        System.assertEquals(new List<Boolean>{ false, true }, new List<Boolean>{ waits('One').contains('record'), waits('Two').contains('record') });
        Map<String, Object> given = o('id', at.get('motion'), 'ownerId', of_x(rows(own('Two', 'owners'), 'owners')[0], 'id'), 'dueOn', String.valueOf(Date.today().addDays(30)));
        notMine('One', 'run/outcome', given, 403, 'forbidden');
        mine('Two', 'run/outcome', given, 200);
        WCF_Board_Item__c now = [SELECT Disposition__c, Verified_By_Name__c FROM WCF_Board_Item__c WHERE Id = :at.get('item')];
        System.assertEquals(new List<Object>{ 'Approved', 'ZZTEST Bm Two' }, new List<Object>{ now.Disposition__c, now.Verified_By_Name__c }, 'the person, not the app\'s own login');
        System.assertEquals(false, WCF_Board.ownSecretary);
        Test.stopTest();
    }

    /** Seth, Dec 31 2026: "We should make each of the board members' accounts personalized." */
    @IsTest static void theirPagesArePersonal() {
        // The Secretary writes what the board reads about someone. Staff without that office, and a member about somebody else, don't.
        post(secretary(), 'about', o('id', seat('One'), 'title', 'President and walker', 'bio', 'Walks every day.'), 200);
        refused(responder(), 'about', o('id', seat('One'), 'title', 'x', 'bio', null), 403, 'forbidden');
        notMine('Two', 'run/about', o('id', seat('One'), 'title', 'x', 'bio', null), 403, 'forbidden');
        Map<String, Object> me = (Map<String, Object>) own('One', 'home').get('me');
        System.assertEquals('President and walker', me.get('title'));
        System.assertEquals(true, me.get('mine'));
        System.assertEquals(null, look(secretary(), '', 200).get('me'));
        Test.startTest();
        // Everyone on the board reads everyone's, and nothing that reaches them outside it.
        Map<String, Object> all = own('Advisor', 'people');
        System.assertEquals(4, rows(all, 'people').size());
        String said = JSON.serialize(all);
        System.assert(said.contains('Walks every day.') && !said.contains('@example.com') && !said.contains(person('One')));
        System.assertEquals(4, rows(look(responder(), 'people', 200), 'people').size());
        call(app(), true, 'GET', 'people?contact=' + person('Nobody'), null, 403);
        // Their own bio, and only that: the title and the seat stay as they were.
        mine('One', 'bio', o('bio', 'Walks most days.'), 200);
        WCF_Board_Seat__c s = [SELECT Title__c, Bio__c, Office__c, Verified_On__c, App_Open__c FROM WCF_Board_Seat__c WHERE Id = :seat('One')];
        System.assertEquals('Walks most days.', s.Bio__c);
        System.assertEquals('President and walker', s.Title__c);
        System.assert(s.Verified_On__c != null && s.App_Open__c);
        Test.stopTest();
    }

    @IsTest static void theirOwnRecordIsTheirs() {
        Id m = sitting(new List<String>{ 'One', 'Two' });
        Id x = (Id) post(secretary(), 'motion', moved(m), 200).get('id');
        post(secretary(), 'open', o('id', x), 200);
        mine('One', 'vote', o('id', x, 'vote', 'For'), 200);
        mine('Two', 'vote', o('id', x, 'vote', 'Against'), 200);
        Test.startTest();
        Map<String, Object> one = own('One', 'yours'), two = own('Two', 'yours');
        System.assertEquals('For', first(one, 'votes').get('vote'));
        System.assertEquals('Against', first(two, 'votes').get('vote'));
        System.assertEquals(1, rows(one, 'votes').size());
        System.assertEquals(0, rows(one, 'meetings').size(), 'not over yet');
        System.assertEquals(0, rows(own('Advisor', 'yours'), 'votes').size());
        call(app(), true, 'GET', 'yours?contact=' + person('Nobody'), null, 403);
        Test.stopTest();
    }

    @IsTest static void theBoardSeesEachOthersPhotos() {
        System.assert(WCF_MemberApi.canSee(person('One'), person('Advisor')));
        System.assert(!WCF_MemberApi.canSee(person('Nobody'), person('One')), 'not on the board');
        System.assert(!WCF_MemberApi.canSee(person('One'), person('Nobody')));
        System.assert(!WCF_MemberApi.canSee(person('Three'), person('One')), 'their pages are not open');
    }

    /** The app's service user can't reach Zoom, so the Chair asks and staff do it. */
    @IsTest static void theChairAsksStaffForZoom() {
        office('One', 'Chair');
        Id m = planned('First quarter', System.now().addHours(1));
        notMine('Two', 'run/zoom', o('id', m), 403, 'forbidden');
        notMine('One', 'run/host', o('id', m), 404, 'not_found');
        mine('One', 'run/zoom', o('id', m), 200);
        Map<String, Object> was = own('One', 'meeting?id=' + m);
        System.assertEquals(new List<Object>{ true, false }, new List<Object>{ was.get('zoomAsked'), was.get('zoom') });
        System.runAs(secretary()) { Object row = WCF_BoardMeetings.staffWaiting()[0]; System.assertEquals(new List<Object>{ 'zoom', m }, new List<Object>{ of_x(row, 'what'), of_x(row, 'id') }); }
        Test.startTest();
        Test.setMock(HttpCalloutMock.class, new Zoom('POST', 201, '{"id":91234567890,"join_url":"https://us02web.zoom.us/j/91234567890?pwd=x","password":"445566"}'));
        post(secretary(), 'zoom', o('id', m), 200);
        Test.stopTest();
        System.runAs(secretary()) { System.assertEquals(0, WCF_BoardMeetings.staffWaiting().size()); }
        Map<String, Object> d = own('One', 'meeting?id=' + m);
        System.assertEquals(new List<Object>{ false, true }, new List<Object>{ d.get('zoomAsked'), d.get('zoom') });
        notMine('One', 'run/zoom', o('id', m), 409, 'bad_change');   // Zoom has its time already
    }

    class Zoom implements HttpCalloutMock {
        Integer status; String body; String want;
        Zoom(String want, Integer status, String body) { this.want = want; this.status = status; this.body = body; }
        public HttpResponse respond(HttpRequest req) {
            System.assertEquals(want, req.getMethod());
            if (want == 'POST') System.assert(!req.getBody().contains('registrants_email'), req.getBody());
            HttpResponse r = new HttpResponse();
            r.setStatusCode(status);
            r.setBody(body);
            return r;
        }
    }
    @IsTest static void zoomIsMadeOnceAndMoved() {
        User u = secretary();
        Id m = planned('First quarter', System.now().addHours(1));
        Test.startTest();   // Zoom can't be called after a save in the same step
        Test.setMock(HttpCalloutMock.class, new Zoom('POST', 500, '{}'));
        refused(u, 'zoom', o('id', m), 409, 'zoom_down');
        refused(u, 'host', o('id', m), 409, 'no_meeting');
        Test.setMock(HttpCalloutMock.class, new Zoom('POST', 201, '{"id":91234567890,"join_url":"https://us02web.zoom.us/j/91234567890?pwd=x","password":"445566"}'));
        post(u, 'zoom', o('id', m), 200);
        Map<String, Object> d = look(u, 'meeting/' + m, 200);
        System.assertEquals(new List<Object>{ '445566', false }, new List<Object>{ d.get('zoomPass'), d.get('zoomOld') });
        Test.stopTest();
    }
    @IsTest static void theHostLinkIsForTheDayOnly() {
        User u = secretary();
        Id soon = planned('Soon', System.now().addHours(1)), later = planned('Later', System.now().addDays(5));
        WCF_BoardMeetings.linkForTest(soon, '91234567890');
        WCF_BoardMeetings.linkForTest(later, '91234567891');
        Test.startTest();
        Test.setMock(HttpCalloutMock.class, new Zoom('GET', 200, '{"password":"445566","start_url":"https://us02web.zoom.us/s/91234567890?zak=x"}'));
        refused(u, 'host', o('id', later), 409, 'not_the_day');
        System.assertEquals('445566', post(u, 'host', o('id', soon), 200).get('pass'));
        Test.setMock(HttpCalloutMock.class, new Zoom('GET', 404, '{}'));
        refused(u, 'host', o('id', soon), 409, 'zoom_missing');
        Test.setMock(HttpCalloutMock.class, new Zoom('PATCH', 204, ''));
        post(u, 'zoom', o('id', later), 200);
        Test.stopTest();
        Map<String, Object> d = look(u, 'meeting/' + later, 200);
        System.assertEquals(false, d.get('zoomOld'));
    }
}
