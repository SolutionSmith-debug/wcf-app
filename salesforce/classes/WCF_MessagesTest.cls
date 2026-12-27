/** WCF_MemberMessages and the reported messages in WCF_AppForum, with made-up people. */
@IsTest
private class WCF_MessagesTest {
    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>();
        for (String n : new List<String>{ 'Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus' }) cs.add(new Contact(FirstName = n, LastName = 'Talk' + n, Email = n.toLowerCase() + '@example.org'));
        insert cs;
        Cohort__c old = new Cohort__c(Name = 'Talk Class Old', Status__c = 'Active', Start_Date__c = Date.today().addDays(-200), Capacity__c = 12);
        Cohort__c now = new Cohort__c(Name = 'Talk Class Now', Status__c = 'Active', Start_Date__c = Date.today().addDays(-7), Capacity__c = 12);
        Cohort__c other = new Cohort__c(Name = 'Talk Class Other', Status__c = 'Active', Start_Date__c = Date.today().addDays(-7), Capacity__c = 12);
        insert new List<Cohort__c>{ old, now, other };
        // Di and Ed are in class together, Flo is in another one, and Gus is in no program.
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = now.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[4].Id, Cohort__c = now.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[5].Id, Cohort__c = other.Id, Status__c = 'Active')
        };
    }

    static Map<String, Id> ids;
    static Id who(String n) {
        if (ids == null) { ids = new Map<String, Id>(); for (Contact c : [SELECT Id, FirstName FROM Contact WHERE LastName LIKE 'Talk%']) ids.put(c.FirstName, c.Id); }
        return ids.get(n);
    }
    static User ready(Boolean messages) {
        User mod = WCF_AppTestRoles.staff('talkmod', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.PERM });
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = true; c.reviewFirst = false; c.messages = messages; c.emailNotices = true;
        c.phrases = new List<String>{ 'zz watch phrase' };
        WCF_Forum.save(c);
        WCF_Forum.reset();
        return mod;
    }

    static Integer worst = 0;
    static Map<String, Object> send(String cls, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + cls + '/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_Forum.reset();
        Integer before = Limits.getQueries();
        if (cls == 'wcfappforum') { if (method == 'GET') WCF_AppForum.doGet(); else WCF_AppForum.doPost(); }
        else if (cls == 'wcfmemberforum') WCF_MemberForum.doGet();
        else if (method == 'GET') WCF_MemberMessages.doGet(); else WCF_MemberMessages.doPost();
        worst = Math.max(worst, Limits.getQueries() - before);
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> lists(String n) { return send('wcfmembermessages', 'GET', 'list', new Map<String, String>{ 'contact' => who(n) }, null); }
    static Map<String, Object> call(String n, String path, Map<String, Object> b) {
        b.put('contact', who(n));
        if ((path == 'open' || path == 'send') && !b.containsKey('version')) b.put('version', '2026-12-23');
        return send('wcfmembermessages', 'POST', path, null, b);
    }
    static Map<String, Object> turn(String n, Boolean yes) { return call(n, 'turn', new Map<String, Object>{ 'on' => yes, 'version' => '2026-12-23' }); }
    static Map<String, Object> write(String n, String to, String text) { return call(n, 'send', new Map<String, Object>{ 'person' => who(to), 'text' => text }); }
    static Map<String, Object> read(String n, String other) { return call(n, 'open', new Map<String, Object>{ 'person' => who(other) }); }
    static Map<String, Object> staff(String path, Map<String, Object> b) { return send('wcfappforum', 'POST', path, null, b); }
    static Map<String, Object> overview() { return send('wcfappforum', 'GET', 'overview', null, null); }
    static List<Object> rows(Map<String, Object> m, String k) { return (List<Object>) m.get(k); }
    static Map<String, Object> at(List<Object> l, Integer i) { return (Map<String, Object>) l[i]; }
    static Id messageOf(Map<String, Object> sent) { return (Id) ((Map<String, Object>) sent.get('message')).get('id'); }
    static Integer unread(String n) { return (Integer) send('wcfmemberforum', 'GET', 'new', new Map<String, String>{ 'contact' => who(n) }, null).get('messages'); }

    @IsTest static void offUntilWcfAndBothPeopleSwitchThemOn() {
        ready(false);
        System.assertEquals(false, lists('Ann').get('on'));
        System.assertEquals('closed', turn('Ann', true).get('error'));
        WCF_Forum.Config c = WCF_Forum.config();
        c.messages = true;
        WCF_Forum.save(c);
        Map<String, Object> l = lists('Ann');
        System.assertEquals(true, l.get('on'));
        System.assertEquals(false, l.get('takes'));
        System.assertEquals('off', write('Ann', 'Bo', 'Hello').get('error'), 'they haven\'t read how it works');
        System.assertEquals(200, turn('Ann', true).get('_status'));
        Test.startTest();
        System.assertEquals('not_taking', write('Ann', 'Bo', 'Hello').get('error'), 'Bo hasn\'t switched them on');
        System.assertEquals(0, rows(lists('Ann'), 'people').size());
        turn('Bo', true);
        l = lists('Ann');
        System.assertEquals('2026-12-23', l.get('version'));
        System.assertEquals(1, rows(l, 'people').size());
        Map<String, Object> bo = at(rows(l, 'people'), 0);
        System.assertEquals('Bo', bo.get('first'));
        System.assertEquals('T', bo.get('initial'));
        System.assert(!JSON.serialize(l).contains('TalkBo') && !JSON.serialize(l).contains('@'), 'never a last name or an address');
        System.assertEquals(200, write('Ann', 'Bo', 'Hello').get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Community_Member__c WHERE Member__c = :who('Ann')]);
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    static List<String> names(String n) {
        List<String> out = new List<String>();
        for (Object o : rows(lists(n), 'people')) out.add((String) ((Map<String, Object>) o).get('first'));
        return out;
    }

    @IsTest static void someoneInClassWritesToTheirClassOnly() {
        ready(true);
        for (String n : new List<String>{ 'Ann', 'Di', 'Ed', 'Flo' }) System.assertEquals(200, turn(n, true).get('_status'), n);
        Map<String, Object> l = lists('Di');
        System.assertEquals(true, l.get('member'));
        System.assertEquals(false, l.get('graduate'));
        System.assertEquals(1, rows(l, 'people').size());
        System.assertEquals('Ed', at(rows(l, 'people'), 0).get('first'));
        Test.startTest();
        System.assertEquals(new List<String>(), names('Ann'), 'no graduate reaches someone still in class');
        for (String to : new List<String>{ 'Ann', 'Flo', 'Gus' }) System.assertEquals(404, write('Di', to, 'Hello').get('_status'), to);
        System.assertEquals(404, write('Ann', 'Di', 'Hello').get('_status'));
        Test.stopTest();
    }

    @IsTest static void twoInOneClassWriteUntilOneLeavesIt() {
        ready(true);
        turn('Di', true); turn('Ed', true);
        System.assertEquals(200, write('Di', 'Ed', 'Hello').get('_status'));
        System.assertEquals(1, unread('Ed'));
        System.assertEquals('Hello', at(rows(lists('Ed'), 'talks'), 0).get('last'));
        System.assertEquals(200, write('Ed', 'Di', 'Hi Di').get('_status'));
        Test.startTest();
        // Leaving the class takes the conversation away from both.
        update new Program_Enrollment__c(Id = [SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :who('Ed')].Id, Status__c = 'Withdrawn');
        System.assertEquals(0, rows(lists('Di'), 'talks').size());
        System.assertEquals(0, unread('Di'));
        System.assertEquals(404, write('Di', 'Ed', 'Still there?').get('_status'));
        System.assertEquals(404, call('Ed', 'open', new Map<String, Object>{ 'person' => who('Di') }).get('_status'));
        Test.stopTest();
    }

    @IsTest static void someoneInNoProgramHasNoneOfIt() {
        ready(true);
        turn('Ann', true);
        System.assertEquals(false, lists('Gus').get('member'));
        System.assertEquals(false, lists('Gus').get('on'));
        System.assertEquals(404, turn('Gus', true).get('_status'));
        System.assertEquals(404, write('Gus', 'Ann', 'Hello').get('_status'));
        System.assertEquals(404, write('Ann', 'Gus', 'Hello').get('_status'));
        System.assertEquals(404, call('Ann', 'block', new Map<String, Object>{ 'person' => who('Gus'), 'on' => true }).get('_status'));
    }

    @IsTest static void oneMessageUntilTheyAnswer() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> a = write('Ann', 'Bo', 'Hello Bo');
        System.assertEquals('wait', a.get('state'));
        System.assertEquals('wait_reply', write('Ann', 'Bo', 'Are you there?').get('error'));
        Test.startTest();
        // The words changed since Bo agreed to them: Bo reads the new ones first.
        System.assertEquals('off', call('Bo', 'open', new Map<String, Object>{ 'person' => who('Ann'), 'version' => '2027-01-01' }).get('error'));
        System.assertEquals('off', call('Bo', 'send', new Map<String, Object>{ 'person' => who('Ann'), 'text' => 'Hi', 'version' => '2027-01-01' }).get('error'));
        System.assertEquals(1, unread('Bo'));
        System.assertEquals(0, unread('Ann'));
        Map<String, Object> l = at(rows(lists('Bo'), 'talks'), 0);
        System.assertEquals(true, l.get('unread'));
        System.assertEquals('Hello Bo', l.get('last'));
        Test.stopTest();
    }

    @IsTest static void theyTalkOnceBothHaveWritten() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        write('Ann', 'Bo', 'Hello Bo');
        Test.startTest();
        Map<String, Object> o = read('Bo', 'Ann');
        System.assertEquals(1, rows(o, 'messages').size());
        System.assertEquals('ok', o.get('state'));
        System.assertEquals(0, unread('Bo'), 'opened');
        write('Bo', 'Ann', 'Hi Ann');
        System.assertEquals(200, write('Ann', 'Bo', 'Good to hear from you').get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Community_Conversation__c], 'one conversation for the two');
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    @IsTest static void aBusyConversationNeverCrowdsOutAQuietOne() {
        ready(true);
        turn('Ann', true); turn('Bo', true); turn('Cy', true);
        write('Cy', 'Ann', 'A quiet hello');
        Test.startTest();
        Id busy = (Id) write('Ann', 'Bo', 'Hello Bo').get('talk');
        List<WCF_Community_Message__c> many = new List<WCF_Community_Message__c>();
        for (Integer i = 0; i < 2000; i++) many.add(new WCF_Community_Message__c(Conversation__c = busy, Sender__c = who('Ann'), Body__c = 'Again', Status__c = WCF_Forum.SHOWN));
        insert many;
        List<Object> talks = rows(lists('Ann'), 'talks');
        System.assertEquals(2, talks.size());
        for (Integer i = 0; i < 2; i++) {
            Boolean quiet = at(talks, i).get('first') == 'Cy';
            System.assertEquals(quiet ? 'A quiet hello' : 'Again', at(talks, i).get('last'));
            System.assertEquals(quiet, at(talks, i).get('unread'));
        }
        System.assertEquals(1, unread('Ann'));
        Test.stopTest();
    }

    @IsTest static void nobodyElseGetsIntoAConversation() {
        ready(true);
        turn('Ann', true); turn('Bo', true); turn('Cy', true);
        Map<String, Object> a = write('Ann', 'Bo', 'Hello Bo');
        Test.startTest();
        // The conversation can be named as well as the person; someone else's reads as not found.
        System.assertEquals(200, call('Ann', 'open', new Map<String, Object>{ 'talk' => a.get('talk') }).get('_status'));
        System.assertEquals(404, call('Cy', 'open', new Map<String, Object>{ 'talk' => a.get('talk') }).get('_status'));
        System.assertEquals(404, call('Cy', 'send', new Map<String, Object>{ 'talk' => a.get('talk'), 'text' => 'Hi' }).get('_status'));
        System.assertEquals(404, call('Cy', 'report', new Map<String, Object>{ 'message' => messageOf(a), 'reason' => 'other' }).get('_status'));
        System.assertEquals(404, call('Bo', 'remove', new Map<String, Object>{ 'message' => messageOf(a) }).get('_status'), 'only the writer takes it back');
        System.assertEquals(200, call('Ann', 'remove', new Map<String, Object>{ 'message' => messageOf(a) }).get('_status'));
        System.assertEquals(0, rows(read('Bo', 'Ann'), 'messages').size());
        Test.stopTest();
    }

    @IsTest static void theyAreEmailedOnceUntilTheyComeBack() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        update new WCF_Community_Member__c(Id = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c = :who('Bo')].Id, Visited_On__c = System.now().addDays(-1));
        System.assertEquals(0, rows(WCF_ForumNews.due(), 'people').size());
        write('Ann', 'Bo', 'Hello Bo');
        List<Object> due = rows(WCF_ForumNews.due(), 'people');
        System.assertEquals(1, due.size());
        System.assertEquals('bo@example.org', at(due, 0).get('email'));
        WCF_ForumNews.noticed(new Map<String, Object>{ 'contacts' => new List<Object>{ who('Bo') } });
        System.assertEquals(0, rows(WCF_ForumNews.due(), 'people').size());
    }

    /** Someone who hasn't opened the community for over a month is still told, once, that a message came in. */
    @IsTest static void someoneAwayForOverAMonthIsStillEmailed() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        update new WCF_Community_Member__c(Id = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c = :who('Bo')].Id, Visited_On__c = System.now().addDays(-45));
        System.assertEquals(0, rows(WCF_ForumNews.due(), 'people').size(), 'nothing new yet');
        write('Ann', 'Bo', 'Hello Bo');
        List<Object> due = rows(WCF_ForumNews.due(), 'people');
        System.assertEquals(1, due.size(), 'a last visit 45 days ago is no reason to say nothing');
        System.assertEquals('bo@example.org', at(due, 0).get('email'));
        WCF_ForumNews.noticed(new Map<String, Object>{ 'contacts' => new List<Object>{ who('Bo') } });
        System.assertEquals(0, rows(WCF_ForumNews.due(), 'people').size(), 'one email until they have been back');
    }

    @IsTest static void aBlockIsQuietAndWorksBothWays() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> a = write('Ann', 'Bo', 'Hello');
        Test.startTest();
        System.assertEquals(200, call('Bo', 'block', new Map<String, Object>{ 'person' => who('Ann'), 'on' => true }).get('_status'));
        System.assertEquals('not_taking', write('Ann', 'Bo', 'Again').get('error'), 'the same words as for someone who switched messages off');
        Map<String, Object> l = lists('Ann');
        System.assertEquals(0, rows(l, 'people').size());
        System.assertEquals(1, rows(l, 'talks').size(), 'what was said stays');
        System.assertEquals('off', read('Ann', 'Bo').get('state'));
        System.assert(!JSON.serialize(l).toLowerCase().contains('"blocked":[{'), 'never told');
        Test.stopTest();
    }

    @IsTest static void aBlockCanBeTakenOffAgain() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> a = write('Ann', 'Bo', 'Hello');
        ContentVersion v = new ContentVersion(Title = WCF_MemberPhoto.TITLE, PathOnClient = 'p.jpg', VersionData = EncodingUtil.base64Decode('/9j/4AAQSkZJRg=='));
        insert v;
        Id doc = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
        insert new ContentDocumentLink(ContentDocumentId = doc, LinkedEntityId = who('Ann'), ShareType = 'I');
        call('Bo', 'block', new Map<String, Object>{ 'person' => who('Ann'), 'on' => true });
        Test.startTest();
        Map<String, Object> l = lists('Bo');
        System.assertEquals(0, rows(l, 'talks').size());
        System.assertEquals(1, rows(l, 'blocked').size());
        System.assertEquals(String.valueOf(doc), String.valueOf(at(rows(l, 'blocked'), 0).get('photo')), 'their photo goes with their name');
        System.assertEquals(0, unread('Bo'));
        System.assertEquals(404, call('Bo', 'open', new Map<String, Object>{ 'talk' => a.get('talk') }).get('_status'));
        System.assertEquals(200, call('Bo', 'block', new Map<String, Object>{ 'person' => who('Ann'), 'on' => false }).get('_status'));
        System.assertEquals(1, rows(lists('Bo'), 'talks').size());
        Test.stopTest();
    }

    @IsTest static void switchingThemOffStopsNewOnes() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        write('Ann', 'Bo', 'Hello');
        turn('Bo', false);
        System.assertEquals('not_taking', write('Ann', 'Bo', 'Again').get('error'));
        System.assertEquals('off', call('Bo', 'open', new Map<String, Object>{ 'person' => who('Ann') }).get('error'));
    }

    @IsTest static void aModeratorSeesNothingUntilItIsReported() {
        User mod = ready(true);
        turn('Ann', true); turn('Bo', true);
        Id message = messageOf(write('Ann', 'Bo', 'Hello'));
        System.runAs(mod) {
            System.assertEquals(0, rows(overview(), 'messages').size(), 'nothing reported, nothing seen');
            System.assertEquals(404, staff('message', new Map<String, Object>{ 'message' => message, 'action' => 'hide', 'reason' => 'unkind' }).get('_status'), 'not reported');
        }
    }

    @IsTest static void aModeratorSeesOnlyWhatWasReported() {
        User mod = ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> first = write('Ann', 'Bo', 'line 0');
        Id talk = (Id) first.get('talk');
        // Seven more, a minute apart, then the one that gets reported and one after it.
        List<WCF_Community_Message__c> ms = new List<WCF_Community_Message__c>();
        for (Integer i = 1; i < 10; i++) ms.add(new WCF_Community_Message__c(Conversation__c = talk, Sender__c = Math.mod(i, 2) == 0 ? who('Ann') : who('Bo'), Body__c = 'line ' + i, Status__c = 'Shown'));
        insert ms;
        Test.setCreatedDate(messageOf(first), System.now().addMinutes(-60));
        for (Integer i = 0; i < ms.size(); i++) Test.setCreatedDate(ms[i].Id, System.now().addMinutes(i - 59));
        Test.startTest();
        System.assertEquals('own_post', call('Ann', 'report', new Map<String, Object>{ 'message' => ms[7].Id, 'reason' => 'unkind' }).get('error'));
        System.assertEquals(200, call('Bo', 'report', new Map<String, Object>{ 'message' => ms[7].Id, 'reason' => 'unkind' }).get('_status'));
        System.assertEquals(200, call('Bo', 'report', new Map<String, Object>{ 'message' => ms[7].Id, 'reason' => 'unkind' }).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Community_Report__c], 'one report a message');
        System.runAs(mod) {
            Map<String, Object> o = overview();
            Map<String, Object> m = at(rows(o, 'messages'), 0);
            System.assertEquals('line 8', m.get('text'));
            System.assertEquals(WCF_AppForum.CONTEXT, rows(m, 'before').size());
            System.assertEquals('line 3', at(rows(m, 'before'), 0).get('text'));
            String all = JSON.serialize(o);
            System.assert(!all.contains('line 0') && !all.contains('line 9'), 'only the few before it');
            System.assertEquals(200, staff('message', new Map<String, Object>{ 'message' => ms[7].Id, 'action' => 'hide', 'reason' => 'unkind' }).get('_status'));
            System.assertEquals(0, rows(overview(), 'messages').size());
        }
        Test.stopTest();
        System.assert(!JSON.serialize(read('Bo', 'Ann')).contains('line 8'));
        Map<String, Object> mine = at(rows(read('Ann', 'Bo'), 'messages'), 8);
        System.assertEquals(true, mine.get('hidden'), 'its writer is told only that it was taken down');
    }

    @IsTest static void aModeratorNeverReadsTheirOwnConversation() {
        User mod = ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> a = write('Ann', 'Bo', 'Hello');
        call('Bo', 'report', new Map<String, Object>{ 'message' => messageOf(a), 'reason' => 'other' });
        update new Contact(Id = who('Bo'), WCF_Staff_User__c = mod.Id);
        WCF_AppSafety.reset();
        System.runAs(mod) {
            Map<String, Object> o = overview();
            System.assertEquals(0, rows(o, 'messages').size());
            System.assertEquals(1, o.get('own'));
            System.assertEquals('own_record', staff('message', new Map<String, Object>{ 'message' => messageOf(a), 'action' => 'leave' }).get('error'));
        }
    }

    @IsTest static void theSupportNoteIsForTheWriterAlone() {
        User mod = ready(true);
        turn('Ann', true); turn('Bo', true);
        Map<String, Object> a = write('Ann', 'Bo', 'A zz watch phrase here');
        System.assertEquals(true, a.get('support'));
        System.assert(!JSON.serialize(read('Bo', 'Ann')).contains('support'));
        System.runAs(mod) { System.assertEquals(0, rows(overview(), 'messages').size(), 'a watch phrase sends a private message to nobody'); }
    }

    @IsTest static void badRequests() {
        ready(true);
        turn('Ann', true); turn('Bo', true);
        System.assertEquals(400, call('Ann', 'turn', new Map<String, Object>{ 'on' => true }).get('_status'));
        System.assertEquals(400, call('Ann', 'send', new Map<String, Object>{ 'text' => 'To nobody' }).get('_status'));
        System.assertEquals(400, call('Ann', 'send', new Map<String, Object>{ 'person' => who('Ann'), 'text' => 'To myself' }).get('_status'));
        System.assertEquals(400, write('Ann', 'Bo', '   ').get('_status'));
        System.assertEquals(400, write('Ann', 'Bo', 'x'.repeat(WCF_MemberMessages.TEXT_MAX + 1)).get('_status'));
        System.assertEquals(400, call('Ann', 'block', new Map<String, Object>{ 'person' => 'x', 'on' => true }).get('_status'));
        System.assertEquals(404, call('Ann', 'nope', new Map<String, Object>()).get('_status'));
        System.assertEquals(404, send('wcfmembermessages', 'GET', 'nope', null, null).get('_status'));
        System.assertEquals(400, send('wcfmembermessages', 'GET', 'list', new Map<String, String>{ 'contact' => 'x' }, null).get('_status'));
    }

    // =========================== open to being contacted ===========================

    static Map<String, Object> contacts(String n) { return send('wcfmembermessages', 'GET', 'contacts', new Map<String, String>{ 'contact' => who(n) }, null); }
    static Map<String, Object> listed(String n, Boolean yes) { return call(n, 'listed', new Map<String, Object>{ 'on' => yes, 'help' => new List<Object>{ 'dogs' }, 'version' => '2026-12-23' }); }

    /** On the list without a request, for the tests about what comes after. */
    static void onList(String n) {
        WCF_Community_Member__c m = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c = :who(n)];
        m.Open_To_Contact__c = true;
        update m;
    }

    @IsTest static void alumniChooseToBeOnTheList() {
        ready(true);
        turn('Ann', true); turn('Di', true);
        System.assertEquals('off', listed('Bo', true).get('error'), 'messages come first');
        System.assertEquals(404, listed('Di', true).get('_status'), 'still in class, and no coach');
        System.assertEquals(404, listed('Gus', true).get('_status'));
        System.assertEquals(200, listed('Ann', true).get('_status'));
        Test.startTest();
        Map<String, Object> l = contacts('Di');
        Map<String, Object> ann = at(rows(l, 'people'), 0);
        System.assertEquals('Ann', ann.get('first'));
        System.assertEquals(new List<Object>{ 'dogs' }, ann.get('help'));
        System.assert(!JSON.serialize(l).contains('TalkAnn') && !JSON.serialize(l).contains('@'));
        System.assertEquals(false, contacts('Gus').get('member'));
        // Coming off always works.
        System.assertEquals(200, listed('Ann', false).get('_status'));
        System.assertEquals(0, rows(contacts('Di'), 'people').size());
        Test.stopTest();
    }

    @IsTest static void alumniWhoSaidYesCanBeWrittenTo() {
        ready(true);
        turn('Ann', true); turn('Di', true);
        System.assertEquals(404, write('Di', 'Ann', 'Hello').get('_status'), 'not on the list yet');
        onList('Ann');
        Test.startTest();
        System.assertEquals(new List<String>(), names('Ann'), 'being open does not show who is in class');
        System.assertEquals(200, write('Di', 'Ann', 'Hello Ann').get('_status'));
        System.assertEquals(1, unread('Ann'));
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    /** Coming off the list stops new people, not the conversation they have. */
    @IsTest static void comingOffTheListKeepsTheirConversations() {
        ready(true);
        for (String n : new List<String>{ 'Ann', 'Di', 'Flo' }) turn(n, true);
        onList('Ann');
        System.assertEquals(200, write('Di', 'Ann', 'Hello Ann').get('_status'));
        Test.startTest();
        System.assertEquals(200, write('Ann', 'Di', 'Hello Di').get('_status'));
        System.assertEquals(200, listed('Ann', false).get('_status'));
        System.assertEquals(404, write('Flo', 'Ann', 'Hello').get('_status'));
        System.assertEquals(200, write('Di', 'Ann', 'Still here').get('_status'));
        System.assertEquals(200, call('Ann', 'block', new Map<String, Object>{ 'person' => who('Di'), 'on' => true }).get('_status'));
        System.assertEquals('not_taking', write('Di', 'Ann', 'Hello?').get('error'));
        Test.stopTest();
    }

    @IsTest static void aCoachIsNamedByStaffAndListedByThemself() {
        User mod = ready(true);
        turn('Ed', true); turn('Ann', true);
        System.runAs(mod) {
            System.assertEquals('not_member', staff('coach', new Map<String, Object>{ 'person' => who('Gus'), 'on' => true }).get('error'));
            System.assertEquals(false, at(rows(staff('coach', new Map<String, Object>{ 'person' => who('Ed'), 'on' => true }), 'coaches'), 0).get('listed'));
        }
        System.assertEquals(0, rows(contacts('Ann'), 'people').size(), 'only they can put themself on the list');
        Test.startTest();
        System.assertEquals(200, listed('Ed', true).get('_status'));
        System.assertEquals(true, at(rows(contacts('Ann'), 'people'), 0).get('coach'));
        System.assertEquals(true, WCF_ForumContacts.seen(who('Ann'), who('Ed')), 'whoever sees the name sees the photo');
        System.assertEquals(false, WCF_ForumContacts.seen(who('Gus'), who('Ed')));
        System.runAs(mod) { staff('coach', new Map<String, Object>{ 'person' => who('Ed'), 'on' => false }); }
        System.assertEquals(0, rows(contacts('Ann'), 'people').size(), 'in class, and no longer a coach');
        Test.stopTest();
    }
}
