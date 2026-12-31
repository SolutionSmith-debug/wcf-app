/**
 * Social messages (WCF_Social): a message is saved once and waits for a person unless the menu settles it, words on the watch list go
 * to a safety responder at once, each track sees its own topics, and one press of Send is one answer.
 */
@IsTest
private class WCF_SocialTest {
    static Integer made = 0;
    static final String PAGE = '100200300', ANN = '900800700', BO = '900800701';

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        if (uri.startsWith('/wcfsocial/')) WCF_SocialService.doPost();
        else if (verb == 'GET') WCF_AppSocial.doGet();
        else WCF_AppSocial.doPost();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> hook(String route, Map<String, Object> b, Integer expected) { return call('POST', '/wcfsocial/v1/' + route, null, b, expected); }
    static Map<String, Object> staff(String route, Map<String, Object> b, Integer expected) { return call('POST', '/wcfapp/v1/social/' + route, null, b, expected); }
    static Map<String, Object> theList(String show) { return call('GET', '/wcfapp/v1/social/list', new Map<String, String>{ 'show' => show }, null, 200); }
    static Map<String, Object> chatOf(Object id, Integer expected) { return call('GET', '/wcfapp/v1/social/chat', new Map<String, String>{ 'id' => (String) id }, null, expected); }

    static String mark() { return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf('m' + made++))); }
    static String press() { return 'zztest-social-key-' + String.valueOf(made++).leftPad(4, '0'); }
    static Map<String, Object> says(String sender, String text) {
        return new Map<String, Object>{ 'platform' => 'facebook', 'account' => PAGE, 'sender' => sender, 'key' => mark(), 'at' => System.now().getTime(), 'text' => text, 'files' => 0, 'source' => null };
    }
    static Map<String, Object> menu(Object message, String step, String topic, String needs) {
        return new Map<String, Object>{ 'message' => message, 'step' => step, 'topic' => topic, 'needs' => needs,
            'replies' => new List<Object>{ new Map<String, Object>{ 'key' => mark(), 'kind' => 'menu', 'text' => 'How can we help?', 'ok' => true } } };
    }
    static WCF_Social_Chat__c now(Object id) {
        return [SELECT Step__c, Topic__c, Waits_From__c, Urgent__c, Cleared_On__c, Stopped_On__c, Reach_By__c, Reach_Ok_On__c, Reach_Words__c, Person_Name__c, Closed_On__c, Outcome__c, Contact__c, Source__c
            FROM WCF_Social_Chat__c WHERE Id = :(Id) id];
    }
    static Integer count(Object chat) { return [SELECT COUNT() FROM WCF_Social_Message__c WHERE Chat__c = :(Id) chat]; }
    static String watchWords() {
        delete [SELECT Id FROM WCF_Community_Setting__c];
        return WCF_Forum.config().phrases[0];
    }
    /** Someone who asked about this and waits for a person. */
    static Id asked(String sender, String topic) {
        Map<String, Object> r = hook('in', says(sender, 'Hello there'), 200);
        hook('after', menu(r.get('message'), 'done', topic, 'now'), 200);
        return (Id) r.get('chat');
    }
    static Set<Object> ids(Map<String, Object> got) {
        Set<Object> out = new Set<Object>();
        for (Object o : (List<Object>) got.get('items')) out.add(((Map<String, Object>) o).get('id'));
        return out;
    }

    @IsTest static void aMessageIsSavedOnceAndWaitsUnlessTheMenuSettlesIt() {
        Map<String, Object> b = says(ANN, 'Hi, I would like to help');
        b.put('source', 'Spring ad');
        Map<String, Object> r = hook('in', b, 200);
        Object id = r.get('chat');
        System.assertEquals(new List<Object>{ true, true, false, false, null }, new List<Object>{ r.get('isNew'), r.get('fresh'), r.get('settled'), r.get('watch'), r.get('before') });
        System.assert(now(id).Waits_From__c > System.now(), 'someone gets it if the menu never answers');
        System.assertEquals('Spring ad', now(id).Source__c);
        System.assertEquals(false, r.values().contains('Hi, I would like to help'));

        Map<String, Object> twice = hook('in', b, 200);
        System.assertEquals(new List<Object>{ false, false, r.get('message'), id }, new List<Object>{ twice.get('fresh'), twice.get('settled'), twice.get('message'), twice.get('chat') });
        System.assertEquals(1, count(id), 'Meta sends some things again');

        Map<String, Object> m = menu(r.get('message'), 'offer', 'volunteer', 'no');
        m.put('name', 'Ann Example');
        System.assertEquals(true, hook('after', m, 200).get('saved'));
        System.assertEquals(false, hook('after', m, 200).get('saved'), 'said twice, done once');
        System.assertEquals(2, count(id));
        WCF_Social_Chat__c c = now(id);
        System.assertEquals(new List<Object>{ 'offer', 'volunteer', null, 'Ann Example' }, new List<Object>{ c.Step__c, c.Topic__c, c.Waits_From__c, c.Person_Name__c });
        System.assertEquals(true, hook('in', b, 200).get('settled'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Social_Message__c WHERE Opens__c = true], 'nobody at WCF had to do anything');

        // Someone else on the same Page is someone else.
        System.assertNotEquals(id, hook('in', says(BO, 'Hi'), 200).get('chat'));
        for (String k : new List<String>{ 'platform', 'account', 'sender', 'key', 'at' }) {
            Map<String, Object> bad = says(ANN, 'x');
            bad.put(k, 'linkedin');
            hook('in', bad, 400);
        }
        hook('else', new Map<String, Object>(), 404);
        hook('after', menu(r.get('chat'), 'offer', null, 'no'), 400);
        hook('after', menu(r.get('message'), 'nowhere', null, 'no'), 400);
    }

    @IsTest static void whatTheyAgreeToAndStopping() {
        Object id = asked(ANN, 'partner');
        Map<String, Object> r = hook('in', says(ANN, 'ann@example.com'), 200), m = menu(r.get('message'), 'confirm', null, 'later');
        System.assertEquals(true, r.get('wasWaiting'));
        m.put('reachBy', 'ann@example.com');
        hook('after', m, 200);
        System.assertEquals(null, now(id).Reach_Ok_On__c, 'typing it is not yet a yes');
        m = menu(hook('in', says(ANN, 'Yes'), 200).get('message'), 'done', null, 'now');
        m.putAll(new Map<String, Object>{ 'reachOk' => true, 'words' => '2026-12-31', 'stop' => 'stop' });
        hook('after', m, 200);
        WCF_Social_Chat__c c = now(id);
        System.assert(c.Reach_Ok_On__c != null && c.Stopped_On__c != null && c.Waits_From__c <= System.now());
        System.assertEquals(new List<Object>{ 'ann@example.com', '2026-12-31' }, new List<Object>{ c.Reach_By__c, c.Reach_Words__c });

        // A new question later: that yes was for the one before it.
        r = hook('in', says(ANN, 'Hello again'), 200);
        System.assertEquals(true, r.get('stopped'));
        m = menu(r.get('message'), 'menu', null, 'later');
        m.putAll(new Map<String, Object>{ 'restart' => true, 'stop' => 'start' });
        hook('after', m, 200);
        c = now(id);
        System.assertEquals(new List<Object>{ null, null, null, null }, new List<Object>{ c.Reach_By__c, c.Reach_Ok_On__c, c.Topic__c, c.Stopped_On__c });
    }

    @IsTest static void twoMessagesSecondsApartNeverUndoEachOther() {
        Map<String, Object> hi = hook('in', says(ANN, 'Hi'), 200), need = hook('in', says(ANN, 'I need a hand'), 200);
        Object id = hi.get('chat');
        System.assertEquals(new List<Object>{ false, true }, new List<Object>{ hi.get('pending'), need.get('pending') });
        // The menu finishes the second one first, and then says the first needs nobody.
        hook('after', menu(need.get('message'), 'done', 'general', 'later'), 200);
        hook('after', menu(hi.get('message'), 'menu', null, 'no'), 200);
        System.assertEquals(new List<Object>{ 'done', 'general' }, new List<Object>{ now(id).Step__c, now(id).Topic__c });
        System.assert(now(id).Waits_From__c > System.now(), 'what they asked for still waits');

        // The other way round: nothing waited any more when the second one turned out to need someone.
        hi = hook('in', says(BO, 'Hi'), 200);
        need = hook('in', says(BO, 'I need a hand'), 200);
        id = hi.get('chat');
        Map<String, Object> m = menu(hi.get('message'), 'menu', null, 'no');
        hook('after', m, 200);
        hook('after', menu(need.get('message'), 'done', 'general', 'now'), 200);
        System.assert(now(id).Waits_From__c <= System.now());
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Social_Message__c WHERE Chat__c = :(Id) id AND Opens__c = true]);

        // "No" to being contacted takes away what they gave.
        m = menu(hook('in', says(BO, 'bo@example.com'), 200).get('message'), 'confirm', null, 'later');
        m.put('reachBy', 'bo@example.com');
        hook('after', m, 200);
        m = menu(hook('in', says(BO, 'No'), 200).get('message'), 'offer', null, 'later');
        m.put('reachNo', true);
        hook('after', m, 200);
        System.assertEquals(null, now(id).Reach_By__c);
    }

    @IsTest static void anAnswerFromMetasInboxCountsAndTakenBackWordsGo() {
        Object id = asked(ANN, 'event');
        Map<String, Object> e = says(ANN, 'Yes, come along');
        System.assertEquals(true, hook('echo', e, 200).get('saved'));
        System.assertEquals(false, hook('echo', e, 200).get('saved'));
        System.assertEquals(new List<Object>{ null, 'person' }, new List<Object>{ now(id).Waits_From__c, now(id).Step__c });
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Social_Message__c WHERE Opens__c = true AND Answered_On__c != null]);

        // The echo of one of the menu's own answers can come before the menu says so.
        Map<String, Object> r = hook('in', says(ANN, 'menu'), 200), m = menu(r.get('message'), 'menu', null, 'later'), first = says(ANN, 'How can we help?');
        hook('echo', first, 200);
        ((Map<String, Object>) ((List<Object>) m.get('replies'))[0]).put('key', first.get('key'));
        hook('after', m, 200);
        String full = 'facebook|' + (String) first.get('key');
        System.assertEquals('auto', [SELECT Way__c FROM WCF_Social_Message__c WHERE Key__c = :full].Way__c);
        System.assertEquals('menu', now(id).Step__c);

        Map<String, Object> theirs = says(ANN, 'Something private');
        hook('in', theirs, 200);
        System.assertEquals(true, hook('gone', new Map<String, Object>{ 'platform' => 'facebook', 'key' => theirs.get('key') }, 200).get('saved'));
        full = 'facebook|' + (String) theirs.get('key');
        System.assertEquals(null, [SELECT Body__c FROM WCF_Social_Message__c WHERE Key__c = :full].Body__c);

        System.assertEquals(0, WCF_SocialService.tidy(System.now()).get('cleared'));
        Integer all = [SELECT COUNT() FROM WCF_Social_Message__c WHERE State__c != 'gone'];
        System.assertEquals(all, WCF_SocialService.tidy(System.now().addDays(WCF_Social.KEEP_DAYS + 1)).get('cleared'), 'after a year the words go');
        for (WCF_Social_Message__c x : [SELECT Body__c FROM WCF_Social_Message__c]) System.assertEquals(null, x.Body__c);
    }

    @IsTest static void wordsOnTheWatchListGoToASafetyResponderAlone() {
        String words = 'Honestly, ' + watchWords() + '.';
        User safe = WCF_AppTestRoles.staff('socsafe', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Safety_Responder' }), lead = WCF_AppTestRoles.staff('soclead', new List<String>{ WCF_AppTestRoles.APP }),
            cr = WCF_AppTestRoles.onTrack('soccr', 'WCF_Community_Track');
        Id id = asked(ANN, 'volunteer');
        Map<String, Object> r = hook('in', says(ANN, words), 200);
        System.assertEquals(true, r.get('watch'));
        hook('after', menu(r.get('message'), 'menu', 'donate', 'no'), 200);
        WCF_Social_Chat__c c = now(id);
        System.assertEquals(new List<Object>{ true, null, 'person', 'volunteer' }, new List<Object>{ c.Urgent__c, c.Cleared_On__c, c.Step__c, c.Topic__c }, 'the menu keeps out of it');
        System.assert(c.Waits_From__c <= System.now());
        Test.startTest();
        System.runAs(cr) {
            WCF_AppSafety.reset();
            chatOf(id, 404);
            System.assertEquals(0, WCF_AppSocial.waiting().size());
            staff('clear', new Map<String, Object>{ 'id' => id }, 404);
        }
        System.runAs(lead) {
            WCF_AppSafety.reset();
            chatOf(id, 404);
            Map<String, Object> l = theList('waiting');
            System.assertEquals(new List<Object>{ 0, 1 }, new List<Object>{ ((List<Object>) l.get('items')).size(), l.get('held') }, 'told that there is one, not whose');
        }
        System.runAs(safe) {
            WCF_AppSafety.reset();
            Map<String, Object> w = (Map<String, Object>) WCF_AppSocial.waiting()[0];
            System.assertEquals(new Set<String>{ 'id', 'platform', 'topic', 'urgent', 'since', 'due' }, w.keySet(), 'never a name or a word');
            System.assertEquals(true, w.get('urgent'));
            System.assertEquals('urgent_first', staff('close', new Map<String, Object>{ 'id' => id, 'outcome' => 'answered' }, 409).get('error'));
            Map<String, Object> seen = (Map<String, Object>) staff('clear', new Map<String, Object>{ 'id' => id }, 200).get('chat');
            System.assertEquals(false, seen.get('urgent'));
            staff('clear', new Map<String, Object>{ 'id' => id }, 409);
        }
        System.runAs(cr) {
            WCF_AppSafety.reset();
            System.assertEquals(1, WCF_AppSocial.waiting().size(), 'looked after: the question is still theirs to answer');
            chatOf(id, 200);
        }
        Test.stopTest();
        hook('in', says(ANN, words), 200);
        System.assertEquals(null, now(id).Cleared_On__c, 'said again, looked at again');
    }

    @IsTest static void eachTrackSeesItsOwnTopics() {
        User cr = WCF_AppTestRoles.onTrack('socteam', 'WCF_Community_Track'), lead = WCF_AppTestRoles.staff('socboss', new List<String>{ WCF_AppTestRoles.APP }), teacher = WCF_AppTestRoles.onTrack('socfac', 'WCF_Facilitator_Track');
        Id vol = asked(ANN, 'volunteer'), money = asked(BO, 'donate'), unsorted = asked('900800702', null);
        Contact own = new Contact(LastName = 'ZZTEST Own', Email = cr.Email), other = new Contact(FirstName = 'Ann', LastName = 'ZZTEST Same', Email = 'zz.same@example.com');
        insert new List<Contact>{ own, other };
        update new WCF_Social_Chat__c(Id = vol, Reach_By__c = 'zz.same@example.com');
        Test.startTest();
        System.runAs(teacher) {
            call('GET', '/wcfapp/v1/social/list', new Map<String, String>{ 'show' => 'waiting' }, null, 403);
            System.assertEquals(null, WCF_AppSocial.waiting());
        }
        System.runAs(lead) {
            WCF_AppSafety.reset();
            System.assertEquals(new Set<Object>{ vol, money, unsorted }, ids(theList('waiting')));
            // Sorted by whoever leads: from then on it is that track's.
            staff('topic', new Map<String, Object>{ 'id' => unsorted, 'was' => null, 'topic' => 'event' }, 200);
            System.assertEquals('changed', staff('topic', new Map<String, Object>{ 'id' => unsorted, 'was' => null, 'topic' => 'dog' }, 409).get('error'));
            staff('topic', new Map<String, Object>{ 'id' => unsorted, 'was' => 'event', 'topic' => 'else' }, 400);
        }
        System.runAs(cr) {
            WCF_AppSafety.reset();
            System.assertEquals(new Set<Object>{ vol, unsorted }, ids(theList('waiting')));
            chatOf(money, 404);
            call('GET', '/wcfapp/v1/social/numbers', null, null, 403);
            staff('link', new Map<String, Object>{ 'id' => vol, 'person' => own.Id }, 404);
            Map<String, Object> passed = staff('topic', new Map<String, Object>{ 'id' => unsorted, 'was' => 'event', 'topic' => 'dog' }, 200);
            System.assertEquals(null, passed.get('chat'), 'handed on, and no longer theirs to see');
            Map<String, Object> done = (Map<String, Object>) staff('close', new Map<String, Object>{ 'id' => vol, 'outcome' => 'form' }, 200).get('chat');
            System.assertEquals('form', done.get('outcome'));
            System.assertEquals(new Set<Object>{ vol }, ids(theList('closed')));
            System.assertEquals(0, ids(theList('waiting')).size());
            staff('close', new Map<String, Object>{ 'id' => vol, 'outcome' => 'form' }, 409);
            staff('close', new Map<String, Object>{ 'id' => vol, 'outcome' => 'won' }, 400);
            staff('again', new Map<String, Object>{ 'id' => vol }, 200);
            System.assertEquals(new Set<Object>{ vol }, ids(theList('open')));
        }
        Test.stopTest();
        // They write again after it was closed: it is open again, and nothing about how it ended is left.
        update new WCF_Social_Chat__c(Id = vol, Closed_On__c = System.now(), Outcome__c = 'form');
        System.assertEquals(true, hook('in', says(ANN, 'One more thing'), 200).get('wasClosed'));
        System.assertEquals(new List<Object>{ null, null }, new List<Object>{ now(vol).Closed_On__c, now(vol).Outcome__c });
    }

    @IsTest static void onePressIsOneAnswer() {
        User lead = WCF_AppTestRoles.staff('socsend', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }), other = WCF_AppTestRoles.staff('socsend2', new List<String>{ WCF_AppTestRoles.APP });
        Id id = asked(ANN, 'general');
        Contact p = new Contact(FirstName = 'Ann', LastName = 'ZZTEST Same', Email = 'zz.same@example.com');
        insert p;
        update new WCF_Social_Chat__c(Id = id, Reach_By__c = 'zz.same@example.com');
        Map<String, Object> b = new Map<String, Object>{ 'id' => id, 'text' => 'Thanks for asking. Yes.', 'key' => press() };
        Object mid;
        Test.startTest();
        System.runAs(lead) {
            WCF_AppSafety.reset();
            System.assertEquals(p.Id, ((Map<String, Object>) ((List<Object>) chatOf(id, 200).get('same'))[0]).get('id'), 'a hint, never a link by itself');
            Map<String, Object> r = staff('start', b, 200), twice = staff('start', b, 200);
            mid = r.get('message');
            System.assertEquals(new List<Object>{ true, 'sending', 'facebook', ANN }, new List<Object>{ r.get('fresh'), r.get('state'), r.get('platform'), r.get('sender') });
            System.assertEquals(new List<Object>{ false, mid }, new List<Object>{ twice.get('fresh'), twice.get('message') });
            b.put('text', 'Other words');
            staff('start', b, 400);
        }
        System.runAs(other) {
            WCF_AppSafety.reset();
            staff('done', new Map<String, Object>{ 'message' => mid, 'result' => 'sent' }, 404);
        }
        System.assert(now(id).Waits_From__c != null, 'not answered until it went out');
        String k = mark();
        Map<String, Object> e = says(ANN, 'Thanks for asking. Yes.');
        e.put('key', k);
        hook('echo', e, 200);   // Meta's news of it can come first
        System.runAs(lead) {
            WCF_AppSafety.reset();
            Map<String, Object> c = (Map<String, Object>) staff('done', new Map<String, Object>{ 'message' => mid, 'result' => 'sent', 'key' => k }, 200).get('chat');
            Integer said = 0;
            for (Object o : (List<Object>) c.get('messages')) if (((Map<String, Object>) o).get('text') == 'Thanks for asking. Yes.') said++;
            System.assertEquals(1, said);
            System.assertEquals(null, c.get('since'));
            Map<String, Object> linked = (Map<String, Object>) staff('link', new Map<String, Object>{ 'id' => id, 'person' => p.Id }, 200).get('chat');
            System.assertEquals(new List<Object>{ p.Id, 'Ann ZZTEST Same' }, new List<Object>{ linked.get('personId'), linked.get('person') });
            staff('link', new Map<String, Object>{ 'id' => id, 'person' => null }, 200);
            staff('link', new Map<String, Object>{ 'id' => id, 'person' => id }, 400);
            // One that didn't go out can be sent again with the same press.
            Map<String, Object> next = new Map<String, Object>{ 'id' => id, 'text' => 'And one more', 'key' => press() };
            Object failed = staff('start', next, 200).get('message');
            staff('done', new Map<String, Object>{ 'message' => failed, 'result' => 'failed' }, 200);
            System.assertEquals(new List<Object>{ true, failed }, new List<Object>{ staff('start', next, 200).get('fresh'), staff('start', next, 200).get('message') });
            staff('close', new Map<String, Object>{ 'id' => id, 'outcome' => 'answered' }, 200);
            System.assertEquals('closed', staff('start', new Map<String, Object>{ 'id' => id, 'text' => 'Late', 'key' => press() }, 409).get('error'));
        }
        Test.stopTest();
    }

    @IsTest static void linkedInIsAddedByHand() {
        User lead = WCF_AppTestRoles.staff('soclink', new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(lead) {
            WCF_AppSafety.reset();
            String today = String.valueOf(WCF_Social.etDay(System.now()));
            Map<String, Object> b = new Map<String, Object>{ 'name' => 'Pat Example', 'topic' => 'grants', 'text' => 'Do you take grant proposals?', 'on' => today, 'key' => press() };
            Object id = staff('add', b, 200).get('id');
            System.assertEquals(id, staff('add', b, 200).get('id'), 'the same press gives back the same one');
            System.assertEquals(new Set<Object>{ id }, ids(theList('waiting')));
            System.assertEquals('by_hand', staff('start', new Map<String, Object>{ 'id' => id, 'text' => 'Hi', 'key' => press() }, 409).get('error'));
            staff('log', new Map<String, Object>{ 'id' => id, 'way' => 'staff', 'text' => 'Yes, we do.', 'on' => today, 'key' => press() }, 200);
            System.assertEquals(0, ids(theList('waiting')).size());
            staff('log', new Map<String, Object>{ 'id' => id, 'way' => 'in', 'text' => 'Great.', 'on' => today, 'key' => press() }, 200);
            System.assertEquals(1, ids(theList('waiting')).size());
            staff('log', new Map<String, Object>{ 'id' => id, 'way' => 'meta', 'text' => 'Great.', 'on' => today, 'key' => press() }, 400);
            b.putAll(new Map<String, Object>{ 'on' => String.valueOf(System.today().addDays(5)), 'key' => press() });
            staff('add', b, 400);

            Map<String, Object> n = call('GET', '/wcfapp/v1/social/numbers', null, null, 200), week = (Map<String, Object>) ((List<Object>) n.get('weeks'))[7];
            System.assertEquals(new List<Object>{ 2, 2, 1, 1, 0 }, new List<Object>{ week.get('linkedin'), week.get('needed'), week.get('onTime'), week.get('waiting'), week.get('facebook') });
            System.assertEquals(new Map<String, Object>{ 'grants' => 2 }, (Map<String, Object>) n.get('topics'));
            call('GET', '/wcfapp/v1/social/else', null, null, 404);
            call('GET', '/wcfapp/v1/social/list', new Map<String, String>{ 'show' => 'else' }, null, 400);
            staff('else', new Map<String, Object>(), 404);
        }
    }

    @IsTest static void anAnswerByEmailOrPhoneIsAddedByHand() {
        Id id = asked(ANN, 'partner');
        Datetime wrote = [SELECT Last_In__c FROM WCF_Social_Chat__c WHERE Id = :id].Last_In__c;
        User lead = WCF_AppTestRoles.staff('socmail', new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(lead) {
            WCF_AppSafety.reset();
            String today = String.valueOf(WCF_Social.etDay(System.now()));
            staff('log', new Map<String, Object>{ 'id' => id, 'way' => 'staff', 'text' => 'I called them.', 'on' => today, 'key' => press() }, 200);
            System.assertEquals(0, ids(theList('waiting')).size(), 'a call is an answer too');
            staff('log', new Map<String, Object>{ 'id' => id, 'way' => 'in', 'text' => 'They called back.', 'on' => today, 'key' => press() }, 200);
            System.assertEquals(new Set<Object>{ id }, ids(theList('waiting')));
        }
        System.assertEquals(wrote, [SELECT Last_In__c FROM WCF_Social_Chat__c WHERE Id = :id].Last_In__c, 'Meta counts from what they wrote on Facebook');
    }

    @IsTest static void theNextWorkingDay() {
        for (List<Date> d : new List<List<Date>>{
                new List<Date>{ Date.newInstance(2026, 12, 30), Date.newInstance(2026, 12, 31) }, new List<Date>{ Date.newInstance(2027, 1, 1), Date.newInstance(2027, 1, 4) },
                new List<Date>{ Date.newInstance(2027, 1, 2), Date.newInstance(2027, 1, 4) }, new List<Date>{ Date.newInstance(2027, 1, 3), Date.newInstance(2027, 1, 4) } })
            System.assertEquals(d[1], WCF_Social.dueAfter(Datetime.newInstanceGmt(d[0], Time.newInstance(17, 0, 0, 0))));
        // Late in the evening here is already tomorrow by Greenwich.
        System.assertEquals(Date.newInstance(2026, 12, 31), WCF_Social.dueAfter(Datetime.newInstanceGmt(2026, 12, 31, 3, 30, 0)));
        for (String t : WCF_Social.TOPICS.keySet()) System.assert(WCF_AppTracks.PERMS.containsKey(WCF_Social.trackOf(t)) || WCF_Social.trackOf(t) == WCF_AppTracks.OTHER);
    }
}
