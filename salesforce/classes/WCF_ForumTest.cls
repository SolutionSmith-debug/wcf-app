@IsTest
private class WCF_ForumTest {
    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'ForumOne'),
            new Contact(FirstName = 'Bo', LastName = 'ForumTwo'),
            new Contact(FirstName = 'Cy', LastName = 'ForumOtherClass'),
            new Contact(FirstName = 'Di', LastName = 'ForumGrad'),
            new Contact(FirstName = 'Ed', LastName = 'ForumGradToo'),
            new Contact(FirstName = 'Flo', LastName = 'ForumOut', Interest_Status__c = 'Removed'),
            new Contact(FirstName = 'Gus', LastName = 'ForumNoClass')
        };
        insert cs;
        // Inserted Active so no certificate automation starts; a Completed enrollment makes a graduate.
        List<Cohort__c> classes = new List<Cohort__c>{
            new Cohort__c(Name = 'Forum Class A', Status__c = 'Active', Start_Date__c = Date.today().addDays(-14), Capacity__c = 12),
            new Cohort__c(Name = 'Forum Class B', Status__c = 'Active', Start_Date__c = Date.today().addDays(-7), Capacity__c = 12),
            new Cohort__c(Name = 'Forum Class Old', Status__c = 'Active', Start_Date__c = Date.today().addDays(-200), Capacity__c = 12)
        };
        insert classes;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = classes[0].Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = classes[0].Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = classes[1].Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = classes[2].Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[4].Id, Cohort__c = classes[2].Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[5].Id, Cohort__c = classes[0].Id, Status__c = 'Active')
        };
    }

    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Id cohort(String name) { return [SELECT Id FROM Cohort__c WHERE Name = :name LIMIT 1].Id; }

    /** Opens the community with these settings and one synthetic moderator, as that test's starting point. */
    static User open(Boolean reviewFirst, Boolean holdWatched, Integer reportsToHide) {
        User mod = WCF_AppTestRoles.staff('mod', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.PERM });
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = true;
        c.reviewFirst = reviewFirst;
        c.holdWatched = holdWatched;
        c.reportsToHide = reportsToHide;
        c.phrases = new List<String>{ 'zz watch phrase' };
        WCF_Forum.save(c);
        WCF_Forum.reset();
        return mod;
    }

    /** Takes the moderator role off everyone (rolled back after the test). Setup data, so in its own runAs. */
    static void nobodyModerates() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = :WCF_Forum.PERM];
        }
        WCF_Forum.reset();
    }

    /** The most queries any one request in this test used. */
    static Integer worst = 0;

    static Map<String, Object> send(Boolean staff, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + (staff ? 'wcfappforum' : 'wcfmemberforum') + '/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (method == 'POST') req.requestBody = Blob.valueOf(body == null ? '' : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        // Each request is its own transaction in real use: nothing looked up for the last one is kept.
        WCF_Forum.reset();
        Integer before = Limits.getQueries();
        if (staff) { if (method == 'GET') WCF_AppForum.doGet(); else WCF_AppForum.doPost(); }
        else { if (method == 'GET') WCF_MemberForum.doGet(); else WCF_MemberForum.doPost(); }
        worst = Math.max(worst, Limits.getQueries() - before);
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> feed(Id cid) { return send(false, 'GET', 'feed', new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> member(String path, Map<String, Object> body) { return send(false, 'POST', path, null, body); }
    static Map<String, Object> staff(String path, Map<String, Object> body) { return send(true, 'POST', path, null, body); }
    static Map<String, Object> overview() { return send(true, 'GET', 'overview', null, null); }

    static Map<String, Object> say(Id cid, String kind, Id cohortId, String text) {
        return member('post', new Map<String, Object>{ 'contact' => cid, 'kind' => kind, 'cohort' => cohortId, 'text' => text });
    }
    static Id idOf(Map<String, Object> answer) { return (Id) ((Map<String, Object>) answer.get('post')).get('id'); }
    static String stateOf(Map<String, Object> answer) { return (String) ((Map<String, Object>) answer.get('post')).get('state'); }
    static Map<String, Object> space(Map<String, Object> feed, String kind) {
        for (Object o : (List<Object>) feed.get('spaces')) if (((Map<String, Object>) o).get('kind') == kind) return (Map<String, Object>) o;
        return null;
    }
    static List<Object> posts(Map<String, Object> feed, String kind) {
        Map<String, Object> s = space(feed, kind);
        return s == null ? new List<Object>() : (List<Object>) s.get('posts');
    }
    static Map<String, Object> at(List<Object> rows, Integer i) { return (Map<String, Object>) rows[i]; }

    // ── the rules stay the same as the lists members already see ───────────────

    @IsTest static void sameListsAsTheMemberPages() {
        System.assertEquals(WCF_MemberApi.IN_CLASS, WCF_Forum.IN_CLASS, 'in-class statuses must match WCF_MemberApi');
        System.assertEquals(WCF_MemberApi.GONE, WCF_Forum.GONE, 'taken-out statuses must match WCF_MemberApi');
        for (String last : new List<String>{ 'ForumOne', 'ForumGrad', 'ForumOut', 'ForumNoClass' }) {
            Id cid = who(last);
            Program_Enrollment__c a = WCF_MemberApi.current(cid);
            Program_Enrollment__c b = WCF_Forum.currentClass(cid);
            System.assertEquals(a == null ? null : a.Id, b == null ? null : b.Id, last);
        }
        System.assertEquals(WCF_Forum.REPORT_REASONS.size(), Schema.SObjectType.WCF_Community_Report__c.fields.Reason__c.getPicklistValues().size());
        System.assertEquals(WCF_Forum.HIDE_REASONS.size(), Schema.SObjectType.WCF_Community_Post__c.fields.Hidden_Reason__c.getPicklistValues().size());
    }

    @IsTest static void spacesFollowTheClassAndGraduateLists() {
        List<WCF_Forum.Space> one = WCF_Forum.spacesFor(who('ForumOne'));
        System.assertEquals(1, one.size());
        System.assertEquals('class', one[0].kind);
        System.assertEquals(cohort('Forum Class A'), one[0].cohortId);
        List<WCF_Forum.Space> grad = WCF_Forum.spacesFor(who('ForumGrad'));
        System.assertEquals(2, grad.size(), 'a graduate has their class and the graduates space');
        System.assertEquals('graduates', grad[1].kind);
        System.assert(WCF_Forum.spacesFor(who('ForumOut')).isEmpty(), 'taken out of the program: no space');
        System.assert(WCF_Forum.spacesFor(who('ForumNoClass')).isEmpty(), 'not in a class: no space');
        System.assertEquals(null, WCF_Forum.spaceFor(who('ForumOne'), 'class', cohort('Forum Class B')), 'someone else\'s class');
        System.assertEquals(null, WCF_Forum.spaceFor(who('ForumOne'), 'graduates', null), 'not a graduate');
    }

    // ── closed until WCF opens it ──────────────────────────────────────────────

    @IsTest static void closedUntilOpened() {
        Id ann = who('ForumOne');
        WCF_Forum.Config c = WCF_Forum.config();
        System.assertEquals(false, c.open, 'nothing saved = closed');
        System.assertEquals(true, c.reviewFirst);
        System.assertEquals(false, c.saved);
        System.assert(!c.phrases.isEmpty(), 'the starter watch list');
        Map<String, Object> f = feed(ann);
        System.assertEquals(200, f.get('_status'));
        System.assertEquals(false, f.get('open'));
        System.assertEquals(0, ((List<Object>) f.get('spaces')).size());
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Hello class');
        System.assertEquals(409, a.get('_status'));
        System.assertEquals('closed', a.get('error'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Community_Post__c]);
    }

    @IsTest static void noModeratorMeansNoNewPosts() {
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = true;
        WCF_Forum.save(c);
        nobodyModerates();
        Id ann = who('ForumOne');
        System.assertEquals(false, feed(ann).get('posting'));
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Hello class');
        System.assertEquals(409, a.get('_status'));
        System.assertEquals('paused', a.get('error'));
    }

    // ── posting, reading first, replies ────────────────────────────────────────

    @IsTest static void everyPostIsReadFirstByDefault() {
        User mod = open(true, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Id classA = cohort('Forum Class A');
        Map<String, Object> a = say(ann, 'class', classA, '  Hello\r\n\r\n\r\n\r\nclass  ');
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(ann, (Id) a.get('contactId'));
        System.assertEquals('waiting', stateOf(a));
        System.assertEquals(false, a.get('support'));
        WCF_Community_Post__c p = [SELECT Body__c, Status__c, Held_For__c, Shown_On__c, Space__c, Cohort__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)];
        System.assertEquals('Hello\n\nclass', p.Body__c);
        System.assertEquals('Waiting', p.Status__c);
        System.assertEquals('Review first', p.Held_For__c);
        System.assertEquals(null, p.Shown_On__c);

        System.assertEquals(1, posts(feed(ann), 'class').size(), 'the writer sees their own waiting post');
        System.assertEquals(0, posts(feed(bo), 'class').size(), 'nobody else does');

        Test.startTest();
        System.runAs(mod) {
            Map<String, Object> o = overview();
            System.assertEquals(200, o.get('_status'));
            System.assertEquals(1, ((List<Object>) o.get('queue')).size());
            Map<String, Object> row = at((List<Object>) o.get('queue'), 0);
            System.assertEquals('review', row.get('heldFor'));
            System.assertEquals(false, row.get('watch'));
            Map<String, Object> d = staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' });
            System.assertEquals(200, d.get('_status'));
        }
        Map<String, Object> f = feed(bo);
        Test.stopTest();
        List<Object> seen = posts(f, 'class');
        System.assertEquals(1, seen.size());
        Map<String, Object> v = at(seen, 0);
        System.assertEquals('shown', v.get('state'));
        System.assertEquals('Ann', v.get('first'));
        System.assertEquals('F', v.get('initial'));
        System.assertEquals(false, v.get('mine'));
        System.assertEquals(new Set<String>{ 'id', 'state', 'mine', 'wcf', 'first', 'initial', 'photo', 'text', 'at', 'replies' }, v.keySet());
        System.assert(!JSON.serialize(f).contains('ForumOne'), 'never a last name');
    }

    @IsTest static void aReplyWaitsTooThenShowsUnderItsThread() {
        User mod = open(true, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Hello class');
        System.runAs(mod) { staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' }); }
        Test.startTest();
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'text' => 'Welcome' });
        System.assertEquals(200, r.get('_status'));
        System.assertEquals('waiting', stateOf(r));
        System.assertEquals(0, ((List<Object>) at(posts(feed(ann), 'class'), 0).get('replies')).size());
        System.runAs(mod) { staff('decide', new Map<String, Object>{ 'post' => idOf(r), 'action' => 'show' }); }
        System.assertEquals(1, ((List<Object>) at(posts(feed(ann), 'class'), 0).get('replies')).size());
        Test.stopTest();
    }

    @IsTest static void postsShowAtOnceWhenWcfChoosesThat() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Id classA = cohort('Forum Class A');
        Map<String, Object> a = say(ann, 'class', classA, 'Showing straight away');
        System.assertEquals('shown', stateOf(a));
        System.assertEquals(1, posts(feed(bo), 'class').size());
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'text' => 'Good to see' });
        System.assertEquals('shown', stateOf(r));
        Test.startTest();
        // A reply to a reply goes under the same thread.
        Map<String, Object> rr = member('reply', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(r), 'text' => 'Thanks' });
        System.assertEquals(idOf(a), (Id) rr.get('thread'));
        System.assertEquals(2, ((List<Object>) at(posts(feed(bo), 'class'), 0).get('replies')).size());
        Map<String, Object> bad = say(ann, 'class', classA, '   ');
        System.assertEquals(400, bad.get('_status'));
        System.assertEquals('bad_text', bad.get('error'));
        System.assertEquals(400, say(ann, 'class', classA, 'x'.repeat(WCF_Forum.POST_MAX + 1)).get('_status'));
        Test.stopTest();
    }

    // ── a member reaches only their own spaces ─────────────────────────────────

    @IsTest static void nobodyWritesInAnotherSpace() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id cy = who('ForumOtherClass');
        Id di = who('ForumGrad');
        Id classA = cohort('Forum Class A');
        Map<String, Object> a = say(ann, 'class', classA, 'For class A only');
        Map<String, Object> g = say(di, 'graduates', null, 'For graduates only');
        System.assertEquals(200, g.get('_status'));

        Test.startTest();
        System.assertEquals(404, say(cy, 'class', classA, 'Let me in').get('_status'), 'posting into another class');
        System.assertEquals(404, say(ann, 'graduates', null, 'Not finished yet').get('_status'), 'posting to graduates before finishing');
        System.assertEquals(404, member('reply', new Map<String, Object>{ 'contact' => cy, 'post' => idOf(a), 'text' => 'Hi' }).get('_status'));
        System.assertEquals(404, member('report', new Map<String, Object>{ 'contact' => cy, 'post' => idOf(a), 'reason' => 'other' }).get('_status'));
        System.assertEquals(404, member('remove', new Map<String, Object>{ 'contact' => cy, 'post' => idOf(a) }).get('_status'), 'someone else\'s post');
        System.assertEquals(404, member('reply', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(g), 'text' => 'Hi' }).get('_status'));
        System.assertEquals(404, say(who('ForumOut'), 'class', classA, 'Still here').get('_status'), 'taken out of the program');
        Test.stopTest();
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Community_Post__c], 'nothing was written');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Community_Report__c]);
    }

    @IsTest static void nobodyReadsAnotherSpace() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id cy = who('ForumOtherClass');
        Id classA = cohort('Forum Class A');
        Map<String, Object> a = say(ann, 'class', classA, 'For class A only');
        Map<String, Object> g = say(who('ForumGrad'), 'graduates', null, 'For graduates only');
        System.assertEquals(200, g.get('_status'));

        Test.startTest();
        System.assertEquals(404, member('page', new Map<String, Object>{ 'contact' => cy, 'kind' => 'class', 'cohort' => classA,
            'before' => new Map<String, Object>{ 'at' => System.now().getTime(), 'id' => idOf(a) } }).get('_status'));
        String seen = JSON.serialize(feed(cy));
        System.assert(!seen.contains('For class A only') && !seen.contains('For graduates only'));
        System.assert(!JSON.serialize(feed(ann)).contains('For graduates only'));
        System.assertEquals(0, ((List<Object>) feed(who('ForumOut')).get('spaces')).size(), 'taken out of the program');
        System.assertEquals(404, feed('003000000000000AAA').get('_status'), 'no such Contact');
        System.assertEquals(400, send(false, 'GET', 'feed', new Map<String, String>{ 'contact' => ann, 'x' => '1' }, null).get('_status'));
        Test.stopTest();
    }

    @IsTest static void someoneWhoLeavesStopsShowing() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Before leaving');
        member('reply', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'text' => 'Still here' });
        update new Contact(Id = ann, Interest_Status__c = 'Removed');
        List<Object> seen = posts(feed(bo), 'class');
        System.assertEquals(1, seen.size(), 'kept as a stub while a reply under it still shows');
        Map<String, Object> v = at(seen, 0);
        System.assertEquals('gone', v.get('state'));
        System.assertEquals(null, v.get('text'));
        System.assertEquals(null, v.get('first'));
        System.assert(!JSON.serialize(feed(bo)).contains('Before leaving'));
        System.assertEquals(404, member('reply', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'text' => 'Hello?' }).get('_status'));
    }

    // ── watch phrases and reports only bring a person in ───────────────────────

    @IsTest static void aWatchPhraseHoldsThePostForAPerson() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Some days I think ZZ  Watch, phrase!');
        System.assertEquals('waiting', stateOf(a));
        System.assertEquals(true, a.get('support'), 'the crisis lines show to the writer');
        System.assertEquals(new Set<String>{ 'contactId', 'post', 'support', '_status' }, a.keySet());
        WCF_Community_Post__c p = [SELECT Held_For__c, Watch_Match__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)];
        System.assertEquals('Watch phrase', p.Held_For__c);
        System.assertEquals(true, p.Watch_Match__c);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__c = :ann], 'a phrase opens no follow-up by itself');
        System.runAs(mod) {
            Map<String, Object> row = at((List<Object>) overview().get('queue'), 0);
            System.assertEquals('watch', row.get('heldFor'));
            System.assertEquals(true, row.get('watch'));
        }
        System.assert(!WCF_Forum.watched('zzz watch phrases', new List<String>{ 'zz watch phrase' }), 'whole words only');
        System.assert(WCF_Forum.watched('I can\u2019t go on.', WCF_Forum.STARTER_PHRASES));
        System.assert(!WCF_Forum.watched('We went overdosed on coffee jokes', new List<String>()));
    }

    @IsTest static void wcfCanChooseNotToHoldWatchedPosts() {
        open(false, false, 1);
        Map<String, Object> a = say(who('ForumOne'), 'class', cohort('Forum Class A'), 'zz watch phrase');
        System.assertEquals('shown', stateOf(a));
        System.assertEquals(true, [SELECT Watch_Match__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Watch_Match__c, 'still marked for a moderator');
    }

    @IsTest static void aReportSendsThePostBackToAModerator() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Reported words');
        Map<String, Object> mine = member('report', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(a), 'reason' => 'other' });
        System.assertEquals(409, mine.get('_status'));
        System.assertEquals('own_post', mine.get('error'));
        System.assertEquals(400, member('report', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'reason' => 'nope' }).get('_status'));
        Map<String, Object> r = member('report', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'reason' => 'safety' });
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(new Set<String>{ 'contactId', 'ok', '_status' }, r.keySet());
        WCF_Community_Post__c p = [SELECT Status__c, Held_For__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)];
        System.assertEquals('Waiting', p.Status__c);
        System.assertEquals('Reported', p.Held_For__c);
        System.assertEquals(0, posts(feed(bo), 'class').size());
        System.runAs(mod) {
            Map<String, Object> o = overview();
            Map<String, Object> row = at((List<Object>) o.get('queue'), 0);
            System.assertEquals('reported', row.get('heldFor'));
            System.assertEquals('safety', at((List<Object>) row.get('reports'), 0).get('reason'));
            System.assert(!JSON.serialize(o).contains(bo), 'who reported is never sent');
            System.assert(!JSON.serialize(o).contains('ForumTwo'));
            System.assertEquals(200, staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' }).get('_status'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Community_Report__c WHERE Status__c = 'Open']);
        // One report per member per post, ever: the same member can't send it back again.
        System.assertEquals(200, member('report', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'reason' => 'unkind' }).get('_status'));
        System.assertEquals('Shown', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Status__c);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Community_Report__c]);
    }

    @IsTest static void reportsCanBeLeftForAModeratorWithoutHiding() {
        User mod = open(false, true, 0);
        Id ann = who('ForumOne');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Stays up');
        member('report', new Map<String, Object>{ 'contact' => who('ForumTwo'), 'post' => idOf(a), 'reason' => 'private' });
        System.assertEquals('Shown', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Status__c);
        System.runAs(mod) { System.assertEquals(1, ((List<Object>) overview().get('queue')).size(), 'still in front of a moderator'); }
    }

    @IsTest static void hidingNeedsAReasonAndOnlyTheWriterIsTold() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'To be hidden');
        System.runAs(mod) {
            System.assertEquals(400, staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'hide' }).get('_status'), 'a reason every time');
            Map<String, Object> d = staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'hide', 'reason' => 'private' });
            System.assertEquals(200, d.get('_status'));
            Map<String, Object> v = (Map<String, Object>) d.get('post');
            System.assertEquals('hidden', v.get('status'));
            System.assertEquals('private', ((Map<String, Object>) v.get('decided')).get('reason'));
        }
        Test.startTest();
        System.assertEquals(0, posts(feed(bo), 'class').size());
        Map<String, Object> mine = feed(ann);
        Test.stopTest();
        System.assertEquals('hidden', at(posts(mine, 'class'), 0).get('state'), 'the writer is told, not left guessing');
        System.assert(!JSON.serialize(mine).contains('Private details'), 'the reason is staff\'s note, not the member\'s');
    }

    @IsTest static void aMemberTakesBackTheirOwnPost() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> b = say(bo, 'class', cohort('Forum Class A'), 'Mine to take back');
        System.assertEquals(1, posts(feed(ann), 'class').size());
        Test.startTest();
        System.assertEquals(200, member('remove', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(b) }).get('_status'));
        System.assertEquals('Removed', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(b)].Status__c);
        System.assertEquals(0, posts(feed(bo), 'class').size() + posts(feed(ann), 'class').size(), 'gone for everyone, its writer included');
        System.runAs(mod) {
            Map<String, Object> gone = staff('decide', new Map<String, Object>{ 'post' => idOf(b), 'action' => 'show' });
            System.assertEquals(409, gone.get('_status'));
            System.assertEquals('gone', gone.get('error'));
        }
        Test.stopTest();
    }

    // ── staff: who may do what ─────────────────────────────────────────────────

    @IsTest static void onlyModeratorsAndSuperAdmins() {
        User mod = open(true, true, 1);
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP });
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.SUPER_PERM });
        Map<String, Object> asked = new Map<String, Object>{ 'open' => true, 'posting' => false, 'reviewFirst' => false, 'holdWatched' => true,
            'supportNote' => false, 'reportsToHide' => 2, 'watchPhrases' => new List<Object>{ ' One  Phrase! ', 'one phrase', 'x' } };
        Id ann = who('ForumOne');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Waiting words');
        System.runAs(plain) {
            System.assertEquals(403, overview().get('_status'));
            System.assertEquals(403, staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' }).get('_status'));
            System.assertEquals(403, staff('settings', asked).get('_status'));
        }
        System.runAs(mod) {
            Map<String, Object> o = overview();
            System.assertEquals(true, o.get('moderator'));
            System.assertEquals(false, o.get('canSet'));
            System.assertEquals(403, staff('settings', asked).get('_status'), 'moderating is not setting the rules');
        }
        System.runAs(boss) {
            Map<String, Object> o = overview();
            System.assertEquals(200, o.get('_status'));
            System.assertEquals(false, o.get('moderator'));
            System.assertEquals(0, ((List<Object>) o.get('queue')).size(), 'a super admin who is not a moderator reads no posts');
            System.assert(!JSON.serialize(o).contains('Waiting words'));
            System.assertEquals(403, staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' }).get('_status'));
            System.assertEquals(403, staff('space', new Map<String, Object>{ 'kind' => 'graduates' }).get('_status'));
            Map<String, Object> bad = asked.clone();
            bad.put('extra', true);
            System.assertEquals(400, staff('settings', bad).get('_status'));
            Map<String, Object> s = staff('settings', asked);
            System.assertEquals(200, s.get('_status'));
            Map<String, Object> now = (Map<String, Object>) s.get('settings');
            System.assertEquals(false, now.get('reviewFirst'));
            System.assertEquals(2, now.get('reportsToHide'));
            System.assertEquals(new List<Object>{ 'one phrase' }, (List<Object>) now.get('watchPhrases'));
            System.assertEquals(false, s.get('builtIn'));
        }
        WCF_Community_Setting__c saved = [SELECT Changed_By__c, Posting__c FROM WCF_Community_Setting__c WHERE Key__c = 'community'];
        System.assertEquals(boss.Id, saved.Changed_By__c);
        System.assertEquals(false, saved.Posting__c);
        WCF_Forum.reset();
        System.assertEquals(409, say(ann, 'class', cohort('Forum Class A'), 'Paused?').get('_status'), 'posting switched off');
    }

    @IsTest static void cannotOpenWithNobodyModerating() {
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.SUPER_PERM });
        nobodyModerates();
        Map<String, Object> asked = new Map<String, Object>{ 'open' => true, 'posting' => true, 'reviewFirst' => true, 'holdWatched' => true,
            'supportNote' => true, 'reportsToHide' => 1, 'watchPhrases' => new List<Object>() };
        System.runAs(boss) {
            Map<String, Object> s = staff('settings', asked);
            System.assertEquals(409, s.get('_status'));
            System.assertEquals('no_moderator', s.get('error'));
            asked.put('open', false);
            System.assertEquals(200, staff('settings', asked).get('_status'), 'the rules can be set before it opens');
        }
        System.assertEquals(false, [SELECT Open__c FROM WCF_Community_Setting__c WHERE Key__c = 'community'].Open__c);
    }

    @IsTest static void aModeratorNeverDecidesTheirOwnPost() {
        User mod = open(true, true, 1);
        Id ann = who('ForumOne');
        update new Contact(Id = ann, WCF_Staff_User__c = mod.Id);
        WCF_AppSafety.reset();
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'I am staff and a participant');
        System.runAs(mod) {
            Map<String, Object> o = overview();
            System.assertEquals(0, ((List<Object>) o.get('queue')).size());
            System.assertEquals(1, o.get('own'));
            Map<String, Object> d = staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' });
            System.assertEquals(403, d.get('_status'));
            System.assertEquals('own_record', d.get('error'));
        }
        System.assertEquals('Waiting', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Status__c);
    }

    @IsTest static void wcfPostsAndSpaces() {
        User mod = open(true, true, 1);
        Id di = who('ForumGrad');
        Id ed = who('ForumGradToo');
        Id classA = cohort('Forum Class A');
        Id wcfPost;
        System.runAs(mod) {
            Map<String, Object> w = staff('say', new Map<String, Object>{ 'kind' => 'graduates', 'text' => 'Welcome, graduates' });
            System.assertEquals(200, w.get('_status'));
            wcfPost = (Id) ((Map<String, Object>) w.get('post')).get('id');
            System.assertEquals(400, staff('say', new Map<String, Object>{ 'kind' => 'class', 'text' => 'No class named' }).get('_status'));
            System.assertEquals(200, staff('say', new Map<String, Object>{ 'kind' => 'class', 'cohort' => classA, 'text' => 'Welcome, class' }).get('_status'));
        }
        Map<String, Object> seen = feed(di);
        Map<String, Object> v = at(posts(seen, 'graduates'), 0);
        System.assertEquals(true, v.get('wcf'));
        System.assertEquals(null, v.get('first'));
        System.assert(!JSON.serialize(seen).contains('ZZTEST'), 'never the staff member\'s name');
        Map<String, Object> rep = member('report', new Map<String, Object>{ 'contact' => di, 'post' => wcfPost, 'reason' => 'other' });
        System.assertEquals(409, rep.get('_status'));
        System.assertEquals('wcf_post', rep.get('error'));
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => wcfPost, 'text' => 'Glad to be here' });
        System.assertEquals(200, r.get('_status'));
        Test.startTest();
        System.runAs(mod) {
            Map<String, Object> o = overview();
            List<Object> spaces = (List<Object>) o.get('spaces');
            System.assertEquals('graduates', at(spaces, 0).get('kind'));
            System.assertEquals(2, at(spaces, 0).get('posts'));
            Map<String, Object> s = staff('space', new Map<String, Object>{ 'kind' => 'graduates' });
            System.assertEquals(200, s.get('_status'));
            Map<String, Object> t = at((List<Object>) s.get('threads'), 0);
            System.assertEquals(null, t.get('author'));
            System.assert(((String) t.get('postedBy')).contains('ZZTEST'));
            Map<String, Object> under = at((List<Object>) t.get('replies'), 0);
            System.assertEquals('waiting', under.get('status'));
            System.assertEquals(ed, (Id) ((Map<String, Object>) under.get('author')).get('personId'));
            Map<String, Object> thanks = staff('say', new Map<String, Object>{ 'parent' => (Id) under.get('id'), 'text' => 'Thanks, Ed' });
            System.assertEquals(200, thanks.get('_status'));
            System.assertEquals(wcfPost, [SELECT Parent__c FROM WCF_Community_Post__c WHERE Id = :idOf(thanks)].Parent__c, 'a reply to a reply goes under the thread');
            // A well-formed Id (15 characters, so no checksum to get wrong) that names no class.
            String noSuchClass = Cohort__c.SObjectType.getDescribe().getKeyPrefix() + '000000000000';
            System.assertEquals(404, staff('space', new Map<String, Object>{ 'kind' => 'class', 'cohort' => noSuchClass }).get('_status'));
        }
        Test.stopTest();
    }

    @IsTest static void olderThreadsComeInPages() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id classA = cohort('Forum Class A');
        List<WCF_Community_Post__c> many = new List<WCF_Community_Post__c>();
        DateTime t = System.now().addDays(-2);
        for (Integer i = 0; i < WCF_Forum.PAGE + 3; i++)
            many.add(new WCF_Community_Post__c(Author__c = ann, Space__c = 'Class', Cohort__c = classA, Body__c = 'Post ' + i, Status__c = 'Shown',
                Shown_On__c = t, Last_Activity__c = t.addMinutes(i)));
        insert many;
        Map<String, Object> s = space(feed(who('ForumTwo')), 'class');
        System.assertEquals(WCF_Forum.PAGE, ((List<Object>) s.get('posts')).size());
        System.assertEquals('Post ' + (WCF_Forum.PAGE + 2), at((List<Object>) s.get('posts'), 0).get('text'), 'newest activity first');
        Map<String, Object> more = (Map<String, Object>) s.get('more');
        System.assertNotEquals(null, more);
        Map<String, Object> next = member('page', new Map<String, Object>{ 'contact' => who('ForumTwo'), 'kind' => 'class', 'cohort' => classA, 'before' => more });
        System.assertEquals(200, next.get('_status'));
        System.assertEquals(3, ((List<Object>) next.get('posts')).size());
        System.assertEquals(null, next.get('more'));
    }

    @IsTest static void aDayHasALimit() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Id classA = cohort('Forum Class A');
        List<WCF_Community_Post__c> many = new List<WCF_Community_Post__c>();
        for (Integer i = 0; i < WCF_MemberForum.DAILY_MAX; i++)
            many.add(new WCF_Community_Post__c(Author__c = ann, Space__c = 'Class', Cohort__c = classA, Body__c = 'Post ' + i, Status__c = 'Removed'));
        insert many;
        Map<String, Object> a = say(ann, 'class', classA, 'One more');
        System.assertEquals(409, a.get('_status'));
        System.assertEquals('slow_down', a.get('error'));
    }

    /** One request is one transaction with 100 queries to spend: every kind of request stays far inside that. */
    @IsTest static void everyRequestStaysFarInsideTheQueryLimit() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad');
        Id ed = who('ForumGradToo');
        Map<String, Object> a = say(di, 'graduates', null, 'One');
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'text' => 'Two' });
        Test.startTest();
        member('reply', new Map<String, Object>{ 'contact' => di, 'post' => idOf(r), 'text' => 'Three' });
        feed(di);
        member('report', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'reason' => 'other' });
        System.runAs(mod) {
            overview();
            staff('space', new Map<String, Object>{ 'kind' => 'graduates' });
            staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'hide', 'reason' => 'other' });
        }
        member('remove', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(r) });
        Test.stopTest();
        System.assert(worst <= 25, 'one request used ' + worst + ' queries');
    }

    @IsTest static void badRequests() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        System.assertEquals(404, send(false, 'GET', 'nope', new Map<String, String>{ 'contact' => ann }, null).get('_status'));
        System.assertEquals(404, member('nope', new Map<String, Object>{ 'contact' => ann }).get('_status'));
        System.assertEquals(400, member('post', new Map<String, Object>{ 'kind' => 'class' }).get('_status'));
        System.assertEquals(400, member('reply', new Map<String, Object>{ 'contact' => ann, 'post' => 'x', 'text' => 'Hi' }).get('_status'));
        System.assertEquals(400, member('page', new Map<String, Object>{ 'contact' => ann, 'kind' => 'class', 'cohort' => cohort('Forum Class A') }).get('_status'));
        System.assertEquals(400, member('remove', new Map<String, Object>{ 'contact' => ann }).get('_status'));
        System.assertEquals(null, WCF_Forum.clean(5, 10));
        System.assertEquals(new List<String>(), WCF_Forum.phrases(null));
        System.assertEquals(null, WCF_Forum.person(new Contact(LastName = 'Only')));
    }
}
