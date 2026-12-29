/** Team chat in the app's Team Room (WCF_AppTeamChat): who sees which message, asks, answers, taking words back, and what is new. */
@IsTest
private class WCF_AppTeamChatTest {
    static final String APP = WCF_AppTestRoles.APP;
    static Integer pressed = 0;

    static Map<String, Object> call(User u, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/team-chat/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppTeamChat.doGet(); else WCF_AppTeamChat.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> listed(User u, String show) { return call(u, 'GET', 'list', new Map<String, String>{ 'show' => show, 'n' => '50' }, null); }
    /** The words of the messages someone sees, in order. */
    static List<String> words(User u, String show) {
        Map<String, Object> d = listed(u, show);
        System.assertEquals(200, d.get('_status'), String.valueOf(d));
        List<String> out = new List<String>();
        if (show != 'all' && show != 'board') {
            // The things to do, in order, each found in the talk it is in.
            Map<Object, String> text = new Map<Object, String>();
            for (Object o : (List<Object>) d.get('threads')) for (Object k : (List<Object>) ((Map<String, Object>) o).get('tasks')) text.put(((Map<String, Object>) k).get('id'), (String) ((Map<String, Object>) k).get('text'));
            for (Object id : (List<Object>) d.get('tasks')) out.add(text.get(id));
            System.assertEquals(out.size(), d.get('total'));
            return out;
        }
        for (Object o : (List<Object>) d.get('threads')) out.add((String) ((Map<String, Object>) o).get('text'));
        return out;
    }
    static Map<String, Object> write(User u, String to, Id person, String text, Boolean todo, Date due) {
        return call(u, 'POST', 'post', null, new Map<String, Object>{ 'to' => to, 'person' => person, 'text' => text, 'todo' => todo, 'due' => due == null ? null : String.valueOf(due), 'key' => key() });
    }
    static String key() { return 'zztest-team-chat-key-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static Map<String, Object> thread(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), String.valueOf(d));
        return (Map<String, Object>) d.get('thread');
    }
    static Map<String, Object> answer(User u, Object id, String text) { return call(u, 'POST', 'reply', null, new Map<String, Object>{ 'id' => id, 'text' => text, 'key' => key() }); }
    static Map<String, Object> task(Map<String, Object> t, Integer i) { return (Map<String, Object>) ((List<Object>) t.get('tasks'))[i]; }
    static Map<String, Object> add(User u, Object id, String text, Date due) { return call(u, 'POST', 'task', null, new Map<String, Object>{ 'id' => id, 'text' => text, 'due' => due == null ? null : String.valueOf(due), 'key' => key() }); }
    static Map<String, Object> check(User u, Object id, Boolean done) { return call(u, 'POST', 'done', null, new Map<String, Object>{ 'id' => id, 'done' => done }); }
    static Object news(User u) { return call(u, 'GET', 'news', null, null).get('news'); }

    @IsTest static void whoSeesWhat() {
        User lead = WCF_AppTestRoles.staff('chatlead', new List<String>{ APP }), other = WCF_AppTestRoles.staff('chatother', new List<String>{ APP });
        User res = WCF_AppTestRoles.onTrack('chatres', 'WCF_Resiliency_Track'), dog = WCF_AppTestRoles.onTrack('chatdog', 'WCF_Canine_Track');
        write(lead, 'everyone', null, 'For all', false, null);
        write(dog, 'resiliency', null, 'Dog to Resiliency', false, null);
        write(lead, 'person', res.Id, 'Only us two', false, null);
        write(res, 'leadership', null, 'Res to leadership', false, null);
        Test.startTest();
        System.assertEquals(new Set<String>{ 'Dog to Resiliency', 'Only us two', 'Res to leadership' }, new Set<String>(words(lead, 'all')));
        System.assertEquals(new Set<String>{ 'Dog to Resiliency', 'Res to leadership' }, new Set<String>(words(other, 'all')), 'a message to one person is theirs alone');
        System.assertEquals(new Set<String>{ 'Dog to Resiliency', 'Only us two', 'Res to leadership' }, new Set<String>(words(res, 'all')));
        System.assertEquals(new Set<String>{ 'Dog to Resiliency' }, new Set<String>(words(dog, 'all')), 'their own');
        Test.stopTest();
        for (User u : new List<User>{ lead, other, res, dog }) System.assertEquals(new List<String>{ 'For all' }, words(u, 'board'), 'the board is everyone\'s');
    }

    @IsTest static void someoneElsesMessageLooksLikeNone() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP }), c = WCF_AppTestRoles.staff('chatc', new List<String>{ APP });
        Object id = thread(write(a, 'person', b.Id, 'Between us', true, null)).get('id');
        Test.startTest();
        System.assertEquals(404, answer(c, id, 'Hello').get('_status'));
        System.assertEquals(404, call(c, 'POST', 'done', null, new Map<String, Object>{ 'id' => id, 'done' => true }).get('_status'));
        System.assertEquals(404, call(c, 'POST', 'remove', null, new Map<String, Object>{ 'id' => id }).get('_status'));
        System.assertEquals(404, call(b, 'POST', 'remove', null, new Map<String, Object>{ 'id' => id }).get('_status'), 'only the writer takes words back');
        System.assertEquals(0, news(c));
        Test.stopTest();
        System.assertEquals('Between us', [SELECT Body__c FROM WCF_Team_Post__c WHERE Id = :(Id) id].Body__c);
    }

    @IsTest static void anAskWaitsUntilItIsDone() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Date due = WCF_AppApi.todayEt().addDays(3);
        Map<String, Object> made = write(a, 'person', b.Id, 'Please print the list', true, due), t = thread(made);
        System.assertEquals(new List<Object>{ b.Email }, made.get('tell'));
        System.assertEquals(String.valueOf(due), task(t, 0).get('due'));
        Test.startTest();
        System.assertEquals(new List<String>{ 'Please print the list' }, words(b, 'me'));
        System.assertEquals(new List<String>(), words(a, 'me'));
        System.assertEquals(new List<String>{ 'Please print the list' }, words(a, 'asked'));
        List<Object> rows;
        System.runAs(b) { rows = WCF_AppTeamChat.waiting(); }
        System.assertEquals(1, rows.size());
        System.assertEquals(false, JSON.serialize(rows).contains('print'), 'never the words');
        t = thread(call(b, 'POST', 'done', null, new Map<String, Object>{ 'id' => t.get('id'), 'done' => true }));
        System.assertEquals('Zz ZZTEST chatb', task(t, 0).get('doneBy'));
        t = thread(call(a, 'POST', 'done', null, new Map<String, Object>{ 'id' => t.get('id'), 'done' => true }));
        System.assertEquals('Zz ZZTEST chatb', task(t, 0).get('doneBy'), 'the first name stays');
        System.assertEquals(new List<String>(), words(b, 'me'));
        System.assertEquals(new List<String>{ 'Please print the list' }, words(a, 'done'));
        Test.stopTest();
        t = thread(call(a, 'POST', 'done', null, new Map<String, Object>{ 'id' => t.get('id'), 'done' => false }));
        System.assertEquals(null, task(t, 0).get('doneOn'));
        List<Object> steps = (List<Object>) task(t, 0).get('steps');
        System.assertEquals(2, steps.size(), 'the second press on a done one is no step');
        System.assertEquals('Zz ZZTEST chatb', ((Map<String, Object>) steps[0]).get('who'), 'opening it again keeps who had checked it off');
        System.assertEquals('Zz ZZTEST chata', ((Map<String, Object>) steps[1]).get('who'));
        System.assertEquals(false, ((Map<String, Object>) steps[1]).get('done'));
    }

    @IsTest static void severalThingsToDoInOneTalk() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP }), c = WCF_AppTestRoles.staff('chatc', new List<String>{ APP });
        Object id = thread(write(a, 'person', b.Id, 'About Saturday', false, null)).get('id');
        Map<String, Object> first = add(a, id, 'Order coffee', null), second = add(a, id, 'Bring the banner', WCF_AppApi.todayEt());
        System.assertEquals(new List<Object>{ b.Email }, first.get('tell'));
        System.assertEquals(null, second.get('tell'), 'one email for several');
        Test.startTest();
        System.assertEquals(new List<Object>{ a.Email }, add(b, id, 'Send me the address', null).get('tell'), 'it waits on the one who didn\'t ask');
        System.assertEquals(new List<String>{ 'Bring the banner', 'Order coffee' }, words(b, 'me'), 'by the day it is needed');
        System.assertEquals(new List<String>{ 'Send me the address' }, words(a, 'me'));
        System.assertEquals(new List<String>{ 'Send me the address' }, words(b, 'asked'));
        System.assertEquals(new List<String>(), words(c, 'me'));
        Object coffee = task(thread(first), 0).get('id');
        System.assertEquals(404, check(c, coffee, true).get('_status'));
        System.assertEquals(404, add(c, id, 'Hello', null).get('_status'));
        Map<String, Object> t = thread(check(b, coffee, true));
        System.assertEquals(id, t.get('id'), 'the whole talk comes back');
        System.assertEquals(3, ((List<Object>) t.get('tasks')).size());
        System.assertEquals(0, t.get('answered'), 'a thing to do is no reply');
        Test.stopTest();
        System.assertEquals(new List<String>{ 'Order coffee' }, words(a, 'done'));
        System.assertEquals(200, call(a, 'POST', 'remove', null, new Map<String, Object>{ 'id' => coffee }).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Team_Step__c], 'its history goes with it');
    }

    @IsTest static void whereNothingCanBeAdded() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), dog = WCF_AppTestRoles.onTrack('chatdog', 'WCF_Canine_Track');
        Object all = thread(write(a, 'everyone', null, 'For all', false, null)).get('id');
        System.assertEquals(400, add(a, all, 'All of you', null).get('_status'), 'an ask needs someone');
        Object id = thread(write(a, 'k9', null, 'The trailer', false, null)).get('id');
        System.assertEquals(400, add(a, id, ' ', null).get('_status'));
        System.assertEquals(400, add(a, id, 'x', WCF_AppApi.todayEt().addDays(-1)).get('_status'));
        System.assertEquals(409, check(a, id, true).get('_status'), 'nothing to do in it');
        Test.startTest();
        Map<String, Object> body = new Map<String, Object>{ 'id' => id, 'text' => 'Fix the tire', 'due' => null, 'key' => key() };
        call(a, 'POST', 'task', null, body);
        Map<String, Object> again = call(a, 'POST', 'task', null, body);
        System.assertEquals(1, ((List<Object>) thread(again).get('tasks')).size(), 'one press is one line');
        System.assertEquals(null, again.get('tell'));
        System.assertEquals(new List<String>{ 'Fix the tire' }, words(dog, 'me'));
        System.assertEquals(200, call(a, 'POST', 'remove', null, new Map<String, Object>{ 'id' => id }).get('_status'));
        System.assertEquals(409, add(dog, id, 'One more', null).get('_status'), 'the message was taken back');
        System.assertEquals(new List<String>{ 'Fix the tire' }, words(dog, 'me'), 'what was added still waits');
        Test.stopTest();
    }

    @IsTest static void aResponsibilityNobodyHoldsFallsToLeadership() {
        // Real holders of the track, if the org has any, are off it for this test.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSetGroup.DeveloperName = 'WCF_Canine_Track'];
            delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'WCF_Track_K9' AND PermissionSetGroupId = null];
        }
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Map<String, Object> made = write(a, 'k9', null, 'Dog food is low', true, null);
        System.assert(((List<Object>) made.get('tell')).contains(b.Email), String.valueOf(made));
        System.assertEquals(false, ((List<Object>) made.get('tell')).contains(a.Email), 'never the writer');
        Test.startTest();
        System.assertEquals(new List<String>{ 'Dog food is low' }, words(b, 'me'));
        User dog = WCF_AppTestRoles.onTrack('chatdog', 'WCF_Canine_Track');
        WCF_AppStaff.reset();
        System.assertEquals(new List<String>{ 'Dog food is low' }, words(dog, 'me'));
        System.assertEquals(new List<String>(), words(b, 'me'), 'someone looks after it now');
        Test.stopTest();
    }

    @IsTest static void answersAndWordsTakenBack() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Object id = thread(write(a, 'everyone', null, 'Who has the keys?', false, null)).get('id');
        Map<String, Object> t = thread(answer(b, id, 'I do'));
        System.assertEquals(1, t.get('answered'));
        Object mine = ((Map<String, Object>) ((List<Object>) t.get('answers'))[0]).get('id');
        Test.startTest();
        System.assertEquals(200, call(a, 'POST', 'remove', null, new Map<String, Object>{ 'id' => id }).get('_status'));
        t = (Map<String, Object>) ((List<Object>) listed(b, 'board').get('threads'))[0];
        System.assertEquals(true, t.get('removed'));
        System.assertEquals(null, t.get('text'));
        System.assertEquals(409, answer(b, id, 'Hello?').get('_status'));
        System.assertEquals(200, call(b, 'POST', 'remove', null, new Map<String, Object>{ 'id' => mine }).get('_status'));
        Test.stopTest();
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Team_Post__c], 'nothing is left once the last answer goes');
    }

    @IsTest static void whatIsNew() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Object id = thread(write(a, 'everyone', null, 'Hello', false, null)).get('id');
        Test.startTest();
        System.assertEquals(1, news(b));
        System.assertEquals(0, news(a), 'one\'s own words are never new');
        String at = DateTime.now().addMinutes(1).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
        System.assertEquals(0, call(b, 'POST', 'read', null, new Map<String, Object>{ 'at' => at, 'board' => true }).get('news'));
        System.assertEquals(0, call(b, 'POST', 'read', null, new Map<String, Object>{ 'at' => '2026-01-01T00:00:00.000Z', 'board' => true }).get('news'), 'never moves back');
        System.assertEquals(400, call(b, 'POST', 'read', null, new Map<String, Object>{ 'at' => 'x' }).get('_status'));
        answer(b, id, 'Hi');
        System.assertEquals(1, news(a), 'an answer is new too');
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Team_Read__c WHERE User__c = :b.Id]);
    }

    @IsTest static void theBoardIsReadByItself() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Object id = thread(write(a, 'everyone', null, 'Hello all', false, null)).get('id');
        write(a, 'person', b.Id, 'Just you', false, null);
        String at = DateTime.now().addMinutes(1).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
        Map<String, Object> d = listed(b, 'all'), board = (Map<String, Object>) d.get('board');
        System.assertEquals(2, d.get('news'));
        System.assertEquals(1, board.get('news'));
        System.assertEquals(1, board.get('total'));
        System.assertEquals('Zz ZZTEST chata', board.get('who'));
        System.assertEquals(false, JSON.serialize(board).contains('Hello'), 'never the words');
        Test.startTest();
        System.assertEquals(1, call(b, 'POST', 'read', null, new Map<String, Object>{ 'at' => at }).get('news'), 'the board is still new');
        System.assertEquals(0, call(b, 'POST', 'read', null, new Map<String, Object>{ 'at' => at, 'board' => true }).get('news'));
        answer(b, id, 'Hi');
        board = (Map<String, Object>) listed(a, 'board').get('board');
        System.assertEquals(1, board.get('news'));
        System.assertEquals('Zz ZZTEST chatb', board.get('who'), 'a reply counts as the last word');
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Team_Read__c WHERE User__c = :b.Id]);
    }

    @IsTest static void onePressIsOneMessage() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), b = WCF_AppTestRoles.staff('chatb', new List<String>{ APP });
        Map<String, Object> body = new Map<String, Object>{ 'to' => 'person', 'person' => b.Id, 'text' => 'Once', 'todo' => true, 'due' => null, 'key' => key() };
        Map<String, Object> first = call(a, 'POST', 'post', null, body), again = call(a, 'POST', 'post', null, body);
        System.assertEquals(thread(first).get('id'), thread(again).get('id'));
        System.assertEquals(null, again.get('tell'), 'and one email');
        Test.startTest();
        Map<String, Object> said = new Map<String, Object>{ 'id' => thread(first).get('id'), 'text' => 'Yes', 'key' => key() };
        call(b, 'POST', 'reply', null, said);
        System.assertEquals(1, thread(call(b, 'POST', 'reply', null, said)).get('answered'));
        Test.stopTest();
    }

    @IsTest static void refusals() {
        User a = WCF_AppTestRoles.staff('chata', new List<String>{ APP }), out = WCF_AppTestRoles.staff('chatout', new List<String>());
        Date today = WCF_AppApi.todayEt();
        System.assertEquals(409, write(a, 'person', a.Id, 'Me', false, null).get('_status'));
        System.assertEquals(409, write(a, 'person', out.Id, 'No app', false, null).get('_status'));
        System.assertEquals(400, write(a, 'everyone', null, 'All of you', true, null).get('_status'), 'an ask needs someone');
        System.assertEquals(400, write(a, 'nobody', null, 'x', false, null).get('_status'));
        System.assertEquals(400, write(a, 'k9', null, '  ', false, null).get('_status'));
        System.assertEquals(400, write(a, 'k9', null, 'x'.repeat(2001), false, null).get('_status'));
        System.assertEquals(400, write(a, 'k9', null, 'x', true, today.addDays(-1)).get('_status'));
        System.assertEquals(400, write(a, 'k9', null, 'x', false, today).get('_status'), 'a day only on an ask');
        System.assertEquals(400, call(a, 'GET', 'list', new Map<String, String>{ 'show' => 'theirs', 'n' => '50' }, null).get('_status'));
        System.assertEquals(400, call(a, 'GET', 'list', new Map<String, String>{ 'show' => 'all', 'n' => '999' }, null).get('_status'));
        System.assertEquals(404, call(a, 'GET', 'other', null, null).get('_status'));
        System.assertEquals(404, call(a, 'POST', 'other', null, new Map<String, Object>()).get('_status'));
        System.assertEquals(400, call(a, 'POST', 'remove', null, new Map<String, Object>{ 'id' => a.Id }).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Team_Post__c]);
    }
}
