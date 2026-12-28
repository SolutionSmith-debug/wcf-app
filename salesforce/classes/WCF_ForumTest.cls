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
        c.reviewPhotos = true;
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
        return member('post', new Map<String, Object>{ 'contact' => cid, 'kind' => kind, 'cohort' => cohortId, 'title' => 'A subject', 'text' => text });
    }
    static Map<String, Object> reply(Id cid, Id postId, String text) { return member('reply', new Map<String, Object>{ 'contact' => cid, 'post' => postId, 'text' => text }); }
    /** One post, opened. */
    static Map<String, Object> thread(Id cid, Id postId) { return member('thread', new Map<String, Object>{ 'contact' => cid, 'post' => postId }); }
    /** The replies an opened post came with: what each says (or "gone") and what it answers. */
    static List<String> under(Map<String, Object> thread) {
        List<String> out = new List<String>();
        for (Object o : (List<Object>) ((Map<String, Object>) thread.get('post')).get('replies')) {
            Map<String, Object> v = (Map<String, Object>) o;
            out.add(v.get('state') == 'gone' ? 'gone' : (String) v.get('text'));
        }
        return out;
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

    static List<String> kinds(List<WCF_Forum.Space> spaces) {
        List<String> out = new List<String>();
        for (WCF_Forum.Space s : spaces) out.add(s.kind);
        return out;
    }
    @IsTest static void spacesFollowTheClassAndGraduateLists() {
        List<WCF_Forum.Space> one = WCF_Forum.spacesFor(who('ForumOne'));
        System.assertEquals(new List<String>{ 'class', 'wcf', 'standard' }, kinds(one), 'their class, and the two WCF writes in');
        System.assertEquals(cohort('Forum Class A'), one[0].key);
        List<WCF_Forum.Space> grad = WCF_Forum.spacesFor(who('ForumGrad'));
        System.assertEquals(new List<String>{ 'class', 'graduates', 'wcf', 'standard' }, kinds(grad), 'a graduate has the graduates space too');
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
        System.assertEquals(new List<Boolean>{ false, false, false }, new List<Boolean>{ c.reviewFirst, c.holdWatched, c.reviewPhotos }, 'once open, posts just go up');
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

    @IsTest static void everyPostCanBeReadFirst() {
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
        System.assertEquals(new Set<String>{ 'id', 'state', 'mine', 'wcf', 'first', 'initial', 'photo', 'text', 'at', 'to', 'count', 'newest', 'person', 'topic', 'picture', 'alt', 'workout', 'shownOn', 'nameless',
            'title', 'feature', 'month', 'about', 'aboutMe', 'aboutPhoto', 'dog', 'gift', 'video' }, v.keySet());
        for (String k : new List<String>{ 'feature', 'month', 'about', 'aboutPhoto', 'dog', 'gift' }) System.assertEquals(null, v.get(k), 'only a post from WCF carries ' + k);
        System.assertEquals('A subject', v.get('title'));
        System.assertNotEquals(null, v.get('person'), 'for the app only: Message and Block');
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
        System.assertEquals(0, at(posts(feed(ann), 'class'), 0).get('count'));
        System.runAs(mod) { staff('decide', new Map<String, Object>{ 'post' => idOf(r), 'action' => 'show' }); }
        Map<String, Object> row = at(posts(feed(ann), 'class'), 0);
        System.assertEquals(1, row.get('count'));
        System.assertNotEquals(null, row.get('newest'));
        System.assert(!JSON.serialize(row).contains('Welcome'), 'a list never carries the words of a reply');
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
        System.assertEquals(2, at(posts(feed(bo), 'class'), 0).get('count'));
        Map<String, Object> bad = say(ann, 'class', classA, '   ');
        System.assertEquals(400, bad.get('_status'));
        System.assertEquals('bad_text', bad.get('error'));
        System.assertEquals(400, say(ann, 'class', classA, 'x'.repeat(WCF_Forum.POST_MAX + 1)).get('_status'));
        Test.stopTest();
    }

    // ── one post, opened ───────────────────────────────────────────────────────

    /** Replies can answer replies, to any depth, and each says which. One that goes keeps its place, with nothing in it. */
    @IsTest static void anOpenPostHasEveryReplyAndWhatItAnswers() {
        open(false, true, 1);
        Id ann = who('ForumOne'), bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Which boots?');
        Map<String, Object> one = reply(bo, idOf(a), 'The brown ones');
        Map<String, Object> two = reply(ann, idOf(one), 'Why those?');
        Map<String, Object> three = reply(bo, idOf(two), 'They dry fast');
        System.assertEquals(idOf(a), (Id) three.get('thread'));
        System.assertEquals(idOf(two), (Id) ((Map<String, Object>) three.get('post')).get('to'));
        Test.startTest();
        Map<String, Object> t = thread(ann, idOf(a)), p = (Map<String, Object>) t.get('post');
        System.assertEquals(200, t.get('_status'), String.valueOf(t));
        System.assertEquals('class', t.get('kind'));
        System.assertEquals(0, t.get('missing'));
        System.assertEquals('A subject', p.get('title'));
        System.assertEquals(new List<String>{ 'The brown ones', 'Why those?', 'They dry fast' }, under(t));
        List<Object> replies = (List<Object>) p.get('replies');
        System.assertEquals(null, at(replies, 0).get('to'), 'this one answers the post');
        System.assertEquals(idOf(one), (Id) at(replies, 1).get('to'));
        System.assertEquals(idOf(two), (Id) at(replies, 2).get('to'));
        // Bo takes back the first. The answers to it stay, and nothing of Bo's words does.
        System.assertEquals(200, member('remove', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(one) }).get('_status'));
        t = thread(ann, idOf(a));
        System.assertEquals(new List<String>{ 'gone', 'Why those?', 'They dry fast' }, under(t));
        System.assert(!JSON.serialize(t).contains('brown'));
        System.assertEquals(2, at(posts(feed(ann), 'class'), 0).get('count'), 'one that is gone is not counted');
        // An answer deep in a thread can be reported even when the one above it is gone.
        System.assertEquals(200, member('report', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(three), 'reason' => 'other' }).get('_status'));
        System.assertEquals(new List<String>{ 'gone', 'Why those?', 'gone' }, under(thread(ann, idOf(a))));
        Test.stopTest();
    }

    @IsTest static void aPostOpensOnlyForPeopleInItsSpace() {
        open(false, true, 1);
        Id ann = who('ForumOne'), bo = who('ForumTwo'), cy = who('ForumOtherClass');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'For class A only');
        Map<String, Object> one = reply(bo, idOf(a), 'An answer');
        Test.startTest();
        for (Id cid : new List<Id>{ cy, who('ForumGrad'), who('ForumOut') }) System.assertEquals(404, thread(cid, idOf(a)).get('_status'));
        System.assertEquals(404, thread(ann, idOf(one)).get('_status'), 'a reply is not a post');
        // Taken back by its writer, it opens only while someone's reply under it shows, and then without its words.
        member('remove', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(a) });
        Map<String, Object> t = thread(bo, idOf(a));
        System.assertEquals('gone', ((Map<String, Object>) t.get('post')).get('state'));
        System.assert(!JSON.serialize(t).contains('For class A only') && !JSON.serialize(t).contains('A subject'));
        member('remove', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(one) });
        System.assertEquals(404, thread(bo, idOf(a)).get('_status'));
        Test.stopTest();
    }

    @IsTest static void aSubjectIsOneLineAndIsReadForWatchPhrases() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        Map<String, Object> b = new Map<String, Object>{ 'contact' => ann, 'kind' => 'class', 'cohort' => cohort('Forum Class A'), 'title' => ' Boots\n and socks ', 'text' => 'Which ones?' };
        Map<String, Object> a = member('post', b);
        System.assertEquals('Boots and socks', [SELECT Title__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Title__c);
        b.put('title', 'About a ZZ watch phrase');
        a = member('post', b);
        System.assertEquals('waiting', stateOf(a), 'the words are fine; the subject is held');
        System.assertEquals(true, [SELECT Watch_Match__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Watch_Match__c);
        for (String bad : new List<String>{ '   ', 'x'.repeat(WCF_ForumFeatures.TITLE_MAX + 1) }) {
            b.put('title', bad);
            System.assertEquals('bad_text', member('post', b).get('error'));
        }
        b.remove('title');
        System.assertEquals(200, member('post', b).get('_status'), 'the app before subjects sent none');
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

    /** Seth, Dec 28 2026: posts go up without waiting for a moderator, and a watch phrase flags one that is already up. */
    @IsTest static void aFlaggedPostShowsAndStaysOnTheListUntilAModeratorDecides() {
        User mod = open(false, false, 1);
        Id ann = who('ForumOne'), bo = who('ForumTwo'), classA = cohort('Forum Class A');
        Map<String, Object> a = say(ann, 'class', classA, 'zz watch phrase');
        System.assertEquals('shown', stateOf(a));
        System.assertEquals(true, a.get('support'), 'its writer still sees the crisis lines');
        System.assertEquals('shown', stateOf(say(ann, 'class', classA, 'Plain words')));
        System.assertEquals(2, posts(feed(bo), 'class').size(), 'both are up for everyone in the space');
        Test.startTest();
        System.runAs(mod) {
            List<Object> queue = (List<Object>) overview().get('queue');
            System.assertEquals(1, queue.size(), 'only the flagged one');
            Map<String, Object> row = at(queue, 0);
            System.assertEquals(idOf(a), (Id) row.get('id'));
            System.assertEquals('shown', row.get('status'));
            System.assertEquals(null, row.get('heldFor'));
            System.assertEquals(true, row.get('watch'));
            System.assertEquals(200, staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' }).get('_status'));
            System.assertEquals(0, ((List<Object>) overview().get('queue')).size(), 'read once, it is off the list');
        }
        Test.stopTest();
        System.assertEquals('Shown', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Status__c);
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

    /** A reply keeps showing under a post that no longer does (here its writer took it back), so it can still be reported. */
    @IsTest static void aReplyUnderAPostThatWentAwayCanStillBeReported() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        Id bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'class', cohort('Forum Class A'), 'Mine to take back');
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'text' => 'Unkind words' });
        System.assertEquals(200, member('remove', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(a) }).get('_status'));
        Test.startTest();
        Map<String, Object> stub = at(posts(feed(ann), 'class'), 0);
        System.assertEquals('gone', stub.get('state'));
        System.assertEquals(1, stub.get('count'), 'the reply still counts under it');
        System.assertEquals(new List<String>{ 'Unkind words' }, under(thread(ann, idOf(a))), 'and still shows when the post is opened');
        System.assertEquals(200, member('report', new Map<String, Object>{ 'contact' => ann, 'post' => idOf(r), 'reason' => 'unkind' }).get('_status'));
        System.assertEquals('Waiting', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(r)].Status__c);
        System.runAs(mod) {
            Map<String, Object> row = at((List<Object>) overview().get('queue'), 0);
            System.assertEquals(idOf(r), (Id) row.get('id'), 'in front of a moderator');
            System.assertEquals('reported', row.get('heldFor'));
        }
        Test.stopTest();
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
            'supportNote' => false, 'messages' => true, 'photos' => true, 'reviewPhotos' => false, 'emailNotices' => true, 'board' => true, 'reportsToHide' => 2, 'watchPhrases' => new List<Object>{ ' One  Phrase! ', 'one phrase', 'x' } };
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
            for (String k : new List<String>{ 'messages', 'photos', 'emailNotices', 'board' }) System.assertEquals(true, now.get(k), k);
            System.assertEquals(false, now.get('reviewPhotos'));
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
            'supportNote' => true, 'messages' => false, 'photos' => false, 'reviewPhotos' => true, 'emailNotices' => false, 'board' => false, 'reportsToHide' => 1, 'watchPhrases' => new List<Object>() };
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
            System.assertEquals('wcf', at(spaces, 0).get('kind'));
            System.assertEquals('standard', at(spaces, 1).get('kind'));
            System.assertEquals('graduates', at(spaces, 2).get('kind'));
            System.assertEquals(2, at(spaces, 2).get('posts'));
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
            Map<String, Object> said = (Map<String, Object>) thanks.get('post');
            System.assertEquals((Id) under.get('id'), (Id) said.get('replyTo'), 'and says which reply it answers');
            System.assertEquals('Glad to be here', said.get('replyToText'));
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
        thread(di, idOf(a));
        member('report', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'reason' => 'other' });
        System.runAs(mod) {
            overview();
            staff('space', new Map<String, Object>{ 'kind' => 'graduates' });
            staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'hide', 'reason' => 'other' });
        }
        member('remove', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(r) });
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    @IsTest static void badRequests() {
        open(false, true, 1);
        Id ann = who('ForumOne');
        System.assertEquals(404, send(false, 'GET', 'nope', new Map<String, String>{ 'contact' => ann }, null).get('_status'));
        System.assertEquals(404, member('nope', new Map<String, Object>{ 'contact' => ann }).get('_status'));
        System.assertEquals(400, member('post', new Map<String, Object>{ 'kind' => 'class' }).get('_status'));
        System.assertEquals(400, member('reply', new Map<String, Object>{ 'contact' => ann, 'post' => 'x', 'text' => 'Hi' }).get('_status'));
        System.assertEquals(400, member('page', new Map<String, Object>{ 'contact' => ann, 'kind' => 'class', 'cohort' => cohort('Forum Class A'), 'before' => 'x' }).get('_status'));
        System.assertEquals(400, member('page', new Map<String, Object>{ 'contact' => ann, 'kind' => 'class' }).get('_status'));
        System.assertEquals(400, member('group', new Map<String, Object>{ 'contact' => ann, 'group' => 'x', 'in' => true }).get('_status'));
        System.assertEquals(400, member('remove', new Map<String, Object>{ 'contact' => ann }).get('_status'));
        System.assertEquals(400, thread(ann, null).get('_status'));
        System.assertEquals(null, WCF_Forum.clean(5, 10));
        System.assertEquals(new List<String>(), WCF_Forum.phrases(null));
        System.assertEquals(null, WCF_Forum.person(new Contact(LastName = 'Only')));
    }

    // ── topics and groups ──────────────────────────────────────────────────────

    static Id made(User mod, String kind, String name) {
        Id out;
        System.runAs(mod) {
            Map<String, Object> a = staff('group', new Map<String, Object>{ 'kind' => kind, 'name' => name, 'about' => 'About ' + name, 'active' => true });
            System.assertEquals(200, a.get('_status'), String.valueOf(a));
        }
        return [SELECT Id FROM WCF_Community_Group__c WHERE Name = :name AND Kind__c = :(kind == 'group' ? 'Group' : 'Topic')].Id;
    }
    static Map<String, Object> page(Id cid, Map<String, Object> b) { b.put('contact', cid); return member('page', b); }
    static Integer n(Map<String, Object> answer, String k) { return ((List<Object>) answer.get(k)).size(); }

    @IsTest static void topicsLabelGraduatePosts() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo'), ann = who('ForumOne');
        Id sleep = made(mod, 'topic', 'Sleep'), work = made(mod, 'topic', 'Work');
        Map<String, Object> f = feed(di);
        System.assertEquals(2, n(f, 'topics'));
        System.assertEquals('Sleep', at((List<Object>) f.get('topics'), 0).get('name'));
        System.assertEquals(0, n(feed(ann), 'topics'), 'someone still in class has no topics');
        Map<String, Object> a = member('post', new Map<String, Object>{ 'contact' => di, 'kind' => 'graduates', 'topic' => sleep, 'text' => 'About sleep' });
        System.assertEquals('Sleep', ((Map<String, Object>) a.get('post')).get('topic'));
        Test.startTest();
        say(di, 'graduates', null, 'About nothing in particular');
        System.assertEquals(2, n(page(ed, new Map<String, Object>{ 'kind' => 'graduates' }), 'posts'));
        System.assertEquals(1, n(page(ed, new Map<String, Object>{ 'kind' => 'graduates', 'topic' => sleep }), 'posts'));
        System.assertEquals(0, n(page(ed, new Map<String, Object>{ 'kind' => 'graduates', 'topic' => work }), 'posts'));
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    @IsTest static void aTopicStaysATopicAndCanBeClosed() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo'), ann = who('ForumOne');
        Id sleep = made(mod, 'topic', 'Sleep'), work = made(mod, 'topic', 'Work'), walkers = made(mod, 'group', 'Walkers');
        System.assertEquals('no_topic', member('post', new Map<String, Object>{ 'contact' => di, 'kind' => 'graduates', 'topic' => walkers, 'text' => 'A group is not a topic' }).get('error'));
        System.assertEquals(400, member('post', new Map<String, Object>{ 'contact' => ann, 'kind' => 'class', 'cohort' => cohort('Forum Class A'), 'topic' => sleep, 'text' => 'No topics in class' }).get('_status'));
        Test.startTest();
        System.runAs(mod) {
            System.assertEquals('same_name', staff('group', new Map<String, Object>{ 'kind' => 'topic', 'name' => 'sleep', 'about' => null, 'active' => true }).get('error'));
            System.assertEquals(404, staff('group', new Map<String, Object>{ 'id' => sleep, 'kind' => 'group', 'name' => 'Sleep', 'about' => null, 'active' => true }).get('_status'), 'a topic never becomes a group');
            System.assertEquals(200, staff('group', new Map<String, Object>{ 'id' => sleep, 'kind' => 'topic', 'name' => 'Rest', 'about' => null, 'active' => false }).get('_status'));
            System.assertEquals(200, staff('say', new Map<String, Object>{ 'kind' => 'graduates', 'topic' => work, 'text' => 'From WCF about work' }).get('_status'));
        }
        System.assertEquals('no_topic', member('post', new Map<String, Object>{ 'contact' => di, 'kind' => 'graduates', 'topic' => sleep, 'text' => 'Closed topic' }).get('error'));
        System.assertEquals(1, n(page(ed, new Map<String, Object>{ 'kind' => 'graduates', 'topic' => work }), 'posts'));
        Test.stopTest();
    }

    @IsTest static void aGroupShowsOnlyToTheGraduatesInIt() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo'), ann = who('ForumOne');
        Id g = made(mod, 'group', 'Walkers');
        Map<String, Object> space = new Map<String, Object>{ 'kind' => 'group', 'group' => g };
        System.assertEquals(404, page(di, space.clone()).get('_status'), 'not joined yet');
        System.assertEquals(404, member('group', new Map<String, Object>{ 'contact' => ann, 'group' => g, 'in' => true }).get('_status'), 'graduates only');
        System.assertEquals(1, member('group', new Map<String, Object>{ 'contact' => di, 'group' => g, 'in' => true }).get('members'));
        System.assertEquals(1, member('group', new Map<String, Object>{ 'contact' => di, 'group' => g, 'in' => true }).get('members'), 'joining twice counts once');
        System.assertEquals(2, member('group', new Map<String, Object>{ 'contact' => ed, 'group' => g, 'in' => true }).get('members'));
        Test.startTest();
        Map<String, Object> f = feed(di);
        System.assertEquals(true, at((List<Object>) f.get('groups'), 0).get('joined'));
        System.assertEquals(2, n(f, 'spaces'), 'a group\'s posts come when it is opened');
        Map<String, Object> mine = space.clone();
        mine.put('contact', di); mine.put('text', 'Six in the morning?');
        Map<String, Object> a = member('post', mine);
        System.assertEquals(200, a.get('_status'), String.valueOf(a));
        System.assertEquals(1, n(page(ed, space.clone()), 'posts'));
        System.assertEquals(0, posts(feed(ed), 'graduates').size(), 'not in the graduates\' space');
        System.runAs(mod) {
            System.assertEquals(1, n(staff('space', space.clone()), 'threads'));
            Map<String, Object> o = overview();
            System.assertEquals(2, at((List<Object>) o.get('groups'), 0).get('members'));
        }
        Test.stopTest();
        System.assert(worst <= 30, 'one request used ' + worst + ' queries');
    }

    /** Leaving takes what they wrote with them, and closes the space to them. */
    @IsTest static void leavingAGroupTakesYourPostsWithYou() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        Id g = made(mod, 'group', 'Walkers');
        Map<String, Object> space = new Map<String, Object>{ 'kind' => 'group', 'group' => g };
        for (Id cid : new List<Id>{ di, ed }) member('group', new Map<String, Object>{ 'contact' => cid, 'group' => g, 'in' => true });
        Map<String, Object> mine = space.clone();
        mine.put('contact', di); mine.put('text', 'Six in the morning?');
        Map<String, Object> a = member('post', mine);
        System.assertEquals(200, member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'text' => 'I am in' }).get('_status'));
        Test.startTest();
        System.assertEquals(1, member('group', new Map<String, Object>{ 'contact' => di, 'group' => g, 'in' => false }).get('members'));
        System.assertEquals(404, page(di, space.clone()).get('_status'));
        System.assertEquals(404, member('reply', new Map<String, Object>{ 'contact' => di, 'post' => idOf(a), 'text' => 'Still here?' }).get('_status'));
        Map<String, Object> left = at((List<Object>) page(ed, space.clone()).get('posts'), 0);
        System.assertEquals('gone', left.get('state'), 'kept only because the reply under it still shows');
        System.runAs(mod) { staff('group', new Map<String, Object>{ 'id' => g, 'kind' => 'group', 'name' => 'Walkers', 'about' => null, 'active' => false }); }
        System.assertEquals(404, page(ed, space.clone()).get('_status'), 'a closed group shows to nobody');
        Test.stopTest();
    }

    @IsTest static void aGroupSaysWhenItHasSomethingNew() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        Id g = made(mod, 'group', 'Walkers');
        for (Id cid : new List<Id>{ di, ed }) member('group', new Map<String, Object>{ 'contact' => cid, 'group' => g, 'in' => true });
        member('seen', new Map<String, Object>{ 'contact' => di });
        WCF_Community_Member__c row = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c = :di];
        row.Seen_On__c = System.now().addHours(-1);
        update row;
        System.assertEquals(false, at((List<Object>) feed(di).get('groups'), 0).get('fresh'));
        // Four whole feeds are more than one request may read: these are separate requests in the app.
        Test.startTest();
        member('post', new Map<String, Object>{ 'contact' => ed, 'kind' => 'group', 'group' => g, 'text' => 'Saturday walk' });
        System.assertEquals(true, at((List<Object>) feed(di).get('groups'), 0).get('fresh'));
        System.assertEquals(false, at((List<Object>) feed(ed).get('groups'), 0).get('fresh'), 'their own post is not news');
        insert new WCF_Community_Block__c(Blocker__c = di, Blocked__c = ed);
        System.assertEquals(false, at((List<Object>) feed(di).get('groups'), 0).get('fresh'), 'nor is one from someone they blocked');
        Test.stopTest();
    }

    // ── photos ─────────────────────────────────────────────────────────────────

    /** The first bytes of a JPEG: all this class looks at. The app takes the whole file apart before it gets here. */
    static final Blob JPEG = EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==');
    static Map<String, Object> upload(Id cid, Blob body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberforum/v1/photo';
        req.httpMethod = 'POST';
        req.addParameter('contact', cid);
        req.requestBody = body;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_Forum.reset();
        WCF_MemberForum.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }
    static Integer picture(Boolean staff, Id cid, Id post) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + (staff ? 'wcfappforum' : 'wcfmemberforum') + '/v1/photo';
        req.httpMethod = 'GET';
        if (!staff) req.addParameter('contact', cid);
        req.addParameter('post', post);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_Forum.reset();
        if (staff) WCF_AppForum.doGet(); else WCF_MemberForum.doGet();
        return RestContext.response.statusCode;
    }
    static void turnOn(Boolean messages, Boolean photos, Boolean reviewPhotos, Boolean emails) {
        WCF_Forum.Config c = WCF_Forum.config();
        c.messages = messages; c.photos = photos; c.reviewPhotos = reviewPhotos; c.emailNotices = emails;
        WCF_Forum.save(c);
        WCF_Forum.reset();
    }

    @IsTest static void aPhotoIsSeenOnlyWithItsPost() {
        User mod = open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo'), ann = who('ForumOne');
        System.assertEquals('no_photos', upload(di, JPEG).get('error'), 'off until switched on');
        turnOn(false, true, true, false);
        System.assertEquals('bad_file', upload(di, Blob.valueOf('not a picture')).get('error'));
        Map<String, Object> up = upload(di, JPEG);
        System.assertEquals(200, up.get('_status'), String.valueOf(up));
        Map<String, Object> asked = new Map<String, Object>{ 'contact' => di, 'kind' => 'graduates', 'text' => 'My garden', 'photo' => up.get('photo'), 'alt' => 'Tomatoes on a table' };
        Map<String, Object> a = member('post', asked);
        System.assertEquals('waiting', stateOf(a), 'photo posts wait even though others show at once');
        System.assertEquals('Photo', [SELECT Held_For__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Held_For__c);
        System.assertEquals(404, member('post', asked).get('_status'), 'a photo already on a post can\'t be used again');
        System.assertEquals(200, picture(false, di, idOf(a)), 'their own, while it waits');
        System.assertEquals(404, picture(false, ed, idOf(a)), 'not showing to anyone else yet');
        Test.startTest();
        System.runAs(mod) {
            System.assertEquals(200, picture(true, null, idOf(a)));
            staff('decide', new Map<String, Object>{ 'post' => idOf(a), 'action' => 'show' });
        }
        System.assertEquals(200, picture(false, ed, idOf(a)));
        System.assertEquals(404, picture(false, ann, idOf(a)), 'not a graduate');
        Map<String, Object> seen = at(posts(feed(ed), 'graduates'), 0);
        System.assertEquals(true, seen.get('picture'));
        System.assertEquals('Tomatoes on a table', seen.get('alt'));
        // Any other File Id is refused.
        ContentVersion v = new ContentVersion(Title = 'Someone\'s DD-214', PathOnClient = 'x.pdf', VersionData = Blob.valueOf('x'));
        insert v;
        asked.put('photo', [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId);
        System.assertEquals(404, member('post', asked).get('_status'));
        Test.stopTest();
    }

    @IsTest static void aPhotoNoPostUsedIsClearedAway() {
        open(false, true, 1);
        turnOn(false, true, true, false);
        Id di = who('ForumGrad');
        Id used = (Id) upload(di, JPEG).get('photo'), left = (Id) upload(di, JPEG).get('photo');
        member('post', new Map<String, Object>{ 'contact' => di, 'kind' => 'graduates', 'text' => 'My garden', 'photo' => used });
        dueNow();
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocument WHERE Id = :left], 'its post may still be on the way');
        Test.startTest();
        WCF_ForumFeatures.SWEEP_AFTER = -1;
        dueNow();
        System.assertEquals(0, [SELECT COUNT() FROM ContentDocument WHERE Id = :left], 'the hourly run clears it, with no other photo added');
        System.assertEquals(WCF_Forum.PHOTO_TITLE, [SELECT Title FROM ContentDocument WHERE Id = :used].Title, 'the one on a post stays');
        Test.stopTest();
    }

    // ── what is new, and the email about it ────────────────────────────────────

    static Integer newReplies(Id cid) { return (Integer) send(false, 'GET', 'new', new Map<String, String>{ 'contact' => cid }, null).get('replies'); }
    static Set<String> dueNow() {
        Set<String> out = new Set<String>();
        for (Object o : (List<Object>) send(false, 'GET', 'due', null, null).get('people')) out.add((String) ((Map<String, Object>) o).get('contactId'));
        return out;
    }
    static void lastHereYesterday(Id cid) {
        update new WCF_Community_Member__c(Id = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c = :cid].Id, Seen_On__c = System.now().addDays(-1), Visited_On__c = System.now().addDays(-1));
    }

    @IsTest static void repliesAreNewsToTheThread() {
        open(false, true, 1);
        turnOn(false, false, true, true);
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        update new Contact(Id = di, Email = 'di@example.org');
        for (Id i : new List<Id>{ di, ed }) member('seen', new Map<String, Object>{ 'contact' => i });
        lastHereYesterday(di);
        lastHereYesterday(ed);
        Map<String, Object> a = say(di, 'graduates', null, 'A question');
        System.assertEquals(0, newReplies(di));
        System.assert(dueNow().isEmpty(), 'a new post is not news to everyone');
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'text' => 'An answer' });
        System.assertEquals(1, newReplies(di));
        System.assertEquals(0, newReplies(ed), 'not their own');
        Test.startTest();
        System.assertEquals(new Set<String>{ di }, dueNow());
        System.assertEquals(200, member('noticed', new Map<String, Object>{ 'contacts' => new List<Object>{ di } }).get('_status'));
        System.assert(dueNow().isEmpty(), 'one email until they have been back');
        System.assertEquals(false, member('notices', new Map<String, Object>{ 'contact' => di, 'on' => false }).get('on'));
        member('seen', new Map<String, Object>{ 'contact' => di });
        System.assertEquals(0, newReplies(di), 'looked at');
        lastHereYesterday(di);
        System.assertEquals(1, newReplies(di));
        System.assert(dueNow().isEmpty(), 'switched off');
        Test.stopTest();
    }

    /** Blocking the writer takes their reply out of the news and off the page. */
    @IsTest static void aBlockTakesTheirWordsOffYourPage() {
        open(false, true, 1);
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        member('seen', new Map<String, Object>{ 'contact' => di });
        lastHereYesterday(di);
        Map<String, Object> a = say(di, 'graduates', null, 'A question');
        Map<String, Object> r = member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'text' => 'An answer' });
        System.assertEquals(1, newReplies(di));
        Test.startTest();
        insert new WCF_Community_Block__c(Blocker__c = di, Blocked__c = ed);
        System.assertEquals(0, newReplies(di));
        System.assertEquals(0, at(posts(feed(di), 'graduates'), 0).get('count'));
        System.assertEquals(new List<String>{ 'gone' }, under(thread(di, idOf(a))), 'only its place, which the app drops');
        System.assertEquals(404, member('report', new Map<String, Object>{ 'contact' => di, 'post' => idOf(r), 'reason' => 'other' }).get('_status'));
        System.assertEquals(1, posts(feed(ed), 'graduates').size(), 'the person blocked sees no difference');
        Test.stopTest();
    }

    // ── the board: posts without a name ────────────────────────────────────────

    static void boardOn() {
        WCF_Forum.Config c = WCF_Forum.config();
        c.board = true;
        WCF_Forum.save(c);
        WCF_Forum.reset();
    }

    @IsTest static void theBoardIsForAnyoneInAClassOrFinishedOnceSwitchedOn() {
        open(false, true, 1);
        System.assertEquals(null, WCF_Forum.spaceFor(who('ForumOne'), 'board', null), 'off until switched on');
        System.assertEquals(404, say(who('ForumOne'), 'board', null, 'Too soon').get('_status'));
        boardOn();
        for (String last : new List<String>{ 'ForumOne', 'ForumOtherClass', 'ForumGrad' }) System.assertNotEquals(null, WCF_Forum.spaceFor(who(last), 'board', null), last);
        for (String last : new List<String>{ 'ForumOut', 'ForumNoClass' }) {
            System.assertEquals(null, WCF_Forum.spaceFor(who(last), 'board', null), last);
            System.assertEquals(404, say(who(last), 'board', null, 'Not on a list').get('_status'), last);
        }
        System.assertEquals(400, say(who('ForumOne'), 'board', cohort('Forum Class A'), 'With a class').get('_status'));
        System.assertEquals(new Set<Id>{ who('ForumOne'), who('ForumGrad') },
            WCF_Forum.listed('board', null, new Set<Id>{ who('ForumOne'), who('ForumGrad'), who('ForumOut'), who('ForumNoClass') }));
    }

    @IsTest static void nothingOnTheBoardSaysWhoWroteIt() {
        open(false, true, 1);
        boardOn();
        Id ann = who('ForumOne'), di = who('ForumGrad');
        Map<String, Object> a = say(di, 'board', null, 'A hard week');
        System.assertEquals(200, a.get('_status'), String.valueOf(a));
        Test.setCreatedDate(idOf(a), DateTime.newInstanceGmt(2026, 1, 11, 3, 31, 7));
        member('reply', new Map<String, Object>{ 'contact' => di, 'post' => idOf(a), 'text' => 'Still here' });
        Test.startTest();
        Map<String, Object> seen = at(posts(feed(ann), 'board'), 0);
        System.assertEquals('A hard week', seen.get('text'));
        System.assertEquals('2026-01-10T12:00:00Z', seen.get('at'), 'the day in Florida, never the time');
        System.assertEquals(1, seen.get('count'));
        System.assertEquals(null, seen.get('newest'), 'never when');
        Map<String, Object> open = (Map<String, Object>) thread(ann, idOf(a)).get('post');
        for (Map<String, Object> x : new List<Map<String, Object>>{ seen, open, at((List<Object>) open.get('replies'), 0) }) {
            System.assertEquals(true, x.get('nameless'));
            for (String k : new List<String>{ 'first', 'initial', 'photo', 'person', 'shownOn' }) System.assertEquals(null, x.get(k), k);
            System.assertEquals(false, x.get('wcf'));
            System.assertEquals(false, x.get('mine'));
        }
        String raw = JSON.serialize(new List<Object>{ space(feed(ann), 'board'), open });
        System.assert(!raw.contains(String.valueOf(di).left(15)) && !raw.contains('"Di"'), raw);
        System.assertEquals(true, at(posts(feed(di), 'board'), 0).get('mine'), 'the writer knows their own');
        // Words only: a photo or a workout could say who it is.
        Map<String, Object> extra = new Map<String, Object>{ 'contact' => di, 'kind' => 'board', 'text' => 'Look', 'workout' => 'My day\nPlank | 3 | 30 sec |  | ' };
        System.assertEquals(400, member('post', extra).get('_status'));
        Test.stopTest();
    }

    /** A post that went away, or a count that came out one short, would say whose it was. */
    @IsTest static void blockingOrLeavingChangesNothingOnTheBoard() {
        open(false, true, 1);
        boardOn();
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        member('seen', new Map<String, Object>{ 'contact' => di });
        lastHereYesterday(di);
        Map<String, Object> a = say(di, 'board', null, 'A question');
        member('reply', new Map<String, Object>{ 'contact' => ed, 'post' => idOf(a), 'text' => 'An answer' });
        System.assertEquals(1, newReplies(di));
        Test.startTest();
        insert new WCF_Community_Block__c(Blocker__c = di, Blocked__c = ed);
        update new Contact(Id = ed, Interest_Status__c = 'Removed');
        System.assertEquals(1, newReplies(di));
        Map<String, Object> row = at(posts(feed(di), 'board'), 0);
        System.assertEquals(1, row.get('count'));
        System.assertEquals(true, row.get('newReply'));
        System.assertEquals(new List<String>{ 'An answer' }, under(thread(di, idOf(a))));
        System.assertEquals(null, space(feed(ed), 'board'), 'someone who left can no longer read it');
        Test.stopTest();
    }

    @IsTest static void aWatchPhraseOrAReportStillHoldsABoardPost() {
        open(false, true, 1);
        boardOn();
        Id ann = who('ForumOne'), di = who('ForumGrad');
        Map<String, Object> w = say(ann, 'board', null, 'zz watch phrase');
        System.assertEquals('waiting', stateOf(w));
        System.assertEquals(true, w.get('support'), 'the crisis lines still show');
        Map<String, Object> a = say(ann, 'board', null, 'Unkind words');
        System.assertEquals('shown', stateOf(a));
        Test.startTest();
        System.assertEquals(200, member('report', new Map<String, Object>{ 'contact' => di, 'post' => idOf(a), 'reason' => 'unkind' }).get('_status'));
        System.assertEquals('Waiting', [SELECT Status__c FROM WCF_Community_Post__c WHERE Id = :idOf(a)].Status__c);
        System.assertEquals(0, posts(feed(di), 'board').size());
        Test.stopTest();
    }

    @IsTest static void onlyAModeratorWhoAsksGetsTheName() {
        User mod = open(true, true, 1);
        User boss = WCF_AppTestRoles.staff('boss', new List<String>{ WCF_AppTestRoles.APP, WCF_Forum.SUPER_PERM });
        boardOn();
        Id ann = who('ForumOne'), di = who('ForumGrad');
        Map<String, Object> a = say(di, 'board', null, 'A hard week'), named = say(ann, 'class', cohort('Forum Class A'), 'In class');
        Test.startTest();
        System.runAs(boss) { System.assertEquals(403, staff('writer', new Map<String, Object>{ 'post' => idOf(a) }).get('_status'), 'a super admin who is not a moderator'); }
        System.runAs(mod) {
            for (Object o : (List<Object>) overview().get('queue')) {
                Map<String, Object> row = (Map<String, Object>) o;
                System.assertEquals(row.get('kind') == 'board', row.get('nameless'));
                System.assertEquals(row.get('kind') == 'board', row.get('author') == null);
            }
            System.assert(!JSON.serialize(staff('space', new Map<String, Object>{ 'kind' => 'board' })).contains('ForumGrad'));
            Map<String, Object> w = staff('writer', new Map<String, Object>{ 'post' => idOf(a) });
            System.assertEquals(200, w.get('_status'));
            System.assertEquals(di, (Id) ((Map<String, Object>) w.get('author')).get('personId'));
            System.assertEquals(404, staff('writer', new Map<String, Object>{ 'post' => idOf(named) }).get('_status'));
            System.assertEquals(400, staff('writer', new Map<String, Object>{ 'post' => idOf(a), 'contact' => di }).get('_status'));
        }
        Test.stopTest();
    }

    @IsTest static void aModeratorsOwnBoardPostIsNotTheirsToOpen() {
        User mod = open(true, true, 1);
        boardOn();
        Id ann = who('ForumOne');
        update new Contact(Id = ann, WCF_Staff_User__c = mod.Id);
        WCF_AppSafety.reset();
        Map<String, Object> a = say(ann, 'board', null, 'Mine');
        System.runAs(mod) {
            Map<String, Object> w = staff('writer', new Map<String, Object>{ 'post' => idOf(a) });
            System.assertEquals(403, w.get('_status'));
            System.assertEquals('own_record', w.get('error'));
        }
    }

    /** What Salesforce does to a member's posts when their record is deleted: the writer goes blank. */
    static void writerDeleted(Id postId) { update new WCF_Community_Post__c(Id = postId, Author__c = null); }

    @IsTest static void aPostWhoseWriterWasDeletedNeverReadsAsWcfs() {
        for (String space : new List<String>{ WCF_Forum.BOARD, WCF_Forum.GRADUATES, WCF_Forum.GROUP_SPACE }) {
            System.assertEquals(false, WCF_Forum.byWcf(new WCF_Community_Post__c(Space__c = space)), space);
            System.assertEquals(true, WCF_Forum.byWcf(new WCF_Community_Post__c(Space__c = space, Staff_Author__c = UserInfo.getUserId())), space);
        }
    }

    @IsTest static void aPostWhoseWriterWasDeletedStopsShowing() {
        open(false, true, 1);
        turnOn(false, false, true, true);
        Id di = who('ForumGrad'), ed = who('ForumGradToo');
        for (Id i : new List<Id>{ di, ed }) member('seen', new Map<String, Object>{ 'contact' => i });
        lastHereYesterday(di);
        Map<String, Object> alone = say(ed, 'graduates', null, 'Alone'), mine = say(di, 'graduates', null, 'A question');
        Map<String, Object> answer = reply(ed, idOf(mine), 'An answer');
        System.assertEquals(1, newReplies(di));
        writerDeleted(idOf(alone));
        writerDeleted(idOf(answer));
        Test.startTest();
        List<Object> seen = posts(feed(di), 'graduates');
        System.assertEquals(1, seen.size(), 'theirs is gone, and leaves nothing behind');
        System.assertEquals('A question', at(seen, 0).get('text'));
        System.assertEquals(0, at(seen, 0).get('count'), 'a reply that went is not counted');
        System.assertEquals(new List<String>{ 'gone' }, under(thread(di, idOf(mine))));
        System.assertEquals(404, thread(di, idOf(alone)).get('_status'));
        System.assertEquals(404, reply(di, idOf(alone), 'Hello?').get('_status'));
        System.assertEquals(404, member('report', new Map<String, Object>{ 'contact' => di, 'post' => idOf(alone), 'reason' => 'other' }).get('_status'));
        System.assertEquals(0, newReplies(di), 'nor is it news');
        Test.stopTest();
    }

    @IsTest static void aBoardPostWhoseWriterWasDeletedStays() {
        open(false, true, 1);
        boardOn();
        Id ann = who('ForumOne'), bo = who('ForumTwo');
        Map<String, Object> a = say(ann, 'board', null, 'Nobody can tell');
        writerDeleted(idOf(a));
        Map<String, Object> v = at(posts(feed(bo), 'board'), 0);
        // One that went away would say whose it was. It never reads as WCF's.
        System.assertEquals(new List<Object>{ 'shown', false, true, 'Nobody can tell' }, new List<Object>{ v.get('state'), v.get('wcf'), v.get('nameless'), v.get('text') });
        System.assertEquals(200, member('report', new Map<String, Object>{ 'contact' => bo, 'post' => idOf(a), 'reason' => 'other' }).get('_status'), 'and it can be reported');
    }

    // =========================== posts from WCF ===========================

    static Map<String, Object> staffPhoto() {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfappforum/v1/photo';
        req.httpMethod = 'POST';
        req.requestBody = JPEG;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_Forum.reset();
        WCF_AppForum.doPost();
        return (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
    }
    static Map<String, Object> spotlight(Id about) {
        return new Map<String, Object>{ 'kind' => 'wcf', 'text' => 'A good month', 'title' => 'Spotlight', 'feature' => 'spotlight', 'month' => '2026-12', 'about' => about, 'dog' => 'Juniper' };
    }
    static Id profilePhoto(Id contact) {
        ContentVersion v = new ContentVersion(Title = WCF_MemberPhoto.TITLE, PathOnClient = 'p.jpg', VersionData = JPEG);
        insert v;
        Id doc = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
        insert new ContentDocumentLink(ContentDocumentId = doc, LinkedEntityId = contact, ShareType = 'I');
        return doc;
    }
    static Integer asks(Id cid) { return (Integer) send(false, 'GET', 'new', new Map<String, String>{ 'contact' => cid }, null).get('asks'); }

    @IsTest static void onlyWcfWritesInItsOwnSpaces() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne'), di = who('ForumGrad'), none = who('ForumNoClass');
        System.assertEquals(null, space(feed(ann), 'wcf'), 'nothing there yet, so it is not listed');
        Id news;
        System.runAs(mod) {
            Map<String, Object> w = staff('say', new Map<String, Object>{ 'kind' => 'standard', 'text' => 'How a dog should do it', 'title' => 'Heel' });
            System.assertEquals(200, w.get('_status'), String.valueOf(w));
            news = idOf(w);
            System.assertEquals(200, staff('say', new Map<String, Object>{ 'parent' => news, 'text' => 'One more thing' }).get('_status'));
        }
        Test.startTest();
        for (Id reader : new List<Id>{ ann, di }) {
            Map<String, Object> p = at(posts(feed(reader), 'standard'), 0);
            System.assertEquals('Heel', p.get('title'));
            System.assertEquals(true, p.get('wcf'));
            System.assertEquals(1, p.get('count'));
        }
        System.assertEquals(null, space(feed(none), 'standard'), 'not in a class, and not finished');
        System.assertEquals(404, say(ann, 'standard', null, 'Me too').get('_status'));
        System.assertEquals(404, say(ann, 'wcf', null, 'Me too').get('_status'));
        System.assertEquals(404, member('reply', new Map<String, Object>{ 'contact' => ann, 'post' => news, 'text' => 'Me too' }).get('_status'));
        System.assertEquals(404, page(none, new Map<String, Object>{ 'kind' => 'standard' }).get('_status'));
        Test.stopTest();
    }

    @IsTest static void aPostAboutSomeoneNeedsTheirOwnYes() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne'), di = who('ForumGrad'), gone = who('ForumOut');
        Id post;
        System.runAs(mod) {
            System.assertEquals('not_member', staff('say', spotlight(gone)).get('error'));
            Map<String, Object> w = staff('say', spotlight(ann));
            System.assertEquals(200, w.get('_status'), String.valueOf(w));
            post = idOf(w);
            System.assertEquals('needs_yes', staff('decide', new Map<String, Object>{ 'post' => post, 'action' => 'show' }).get('error'));
            System.assertEquals(404, staff('say', new Map<String, Object>{ 'parent' => post, 'text' => 'More' }).get('_status'), 'nothing goes under it that they never saw');
            System.assertEquals(0, ((List<Object>) overview().get('queue')).size(), 'it waits for them, not for a moderator');
        }
        System.assertEquals(1, asks(ann));
        System.assertEquals(0, asks(di));
        Test.startTest();
        Map<String, Object> mine = feed(ann);
        Map<String, Object> ask = at((List<Object>) mine.get('asks'), 0);
        System.assertEquals('A good month', ask.get('text'));
        System.assertEquals(true, ask.get('aboutMe'));
        System.assertEquals(null, space(mine, 'wcf'));
        System.assertEquals(null, space(feed(di), 'wcf'));
        System.assertEquals(404, member('about', new Map<String, Object>{ 'contact' => di, 'post' => post, 'yes' => true }).get('_status'), 'nobody else can say yes');
        System.assertEquals(200, member('about', new Map<String, Object>{ 'contact' => ann, 'post' => post, 'yes' => true }).get('_status'));
        Map<String, Object> seen = at(posts(feed(di), 'wcf'), 0);
        System.assertEquals('F', ((Map<String, Object>) seen.get('about')).get('initial'));
        System.assertEquals('2026-12', seen.get('month'));
        System.assert(!JSON.serialize(seen).contains(ann) && !JSON.serialize(seen).contains('ForumOne'), 'never an Id or a last name');
        // The yes can be taken back, and that is the end of it.
        System.assertEquals(200, member('about', new Map<String, Object>{ 'contact' => ann, 'post' => post, 'yes' => false }).get('_status'));
        System.assertEquals(null, space(feed(di), 'wcf'));
        System.assertEquals(404, member('about', new Map<String, Object>{ 'contact' => ann, 'post' => post, 'yes' => true }).get('_status'));
        System.runAs(mod) { System.assertEquals('needs_yes', staff('decide', new Map<String, Object>{ 'post' => post, 'action' => 'show' }).get('error')); }
        Test.stopTest();
    }

    @IsTest static void whoeverReadsThePostAboutThemSeesTheirPhoto() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne'), di = who('ForumGrad'), none = who('ForumNoClass'), doc = profilePhoto(ann);
        WCF_Community_Post__c p = new WCF_Community_Post__c(Staff_Author__c = mod.Id, Space__c = 'WCF', Body__c = 'A good month', Title__c = 'Spotlight', Feature__c = 'Spotlight',
            Feature_Month__c = Date.newInstance(2026, 12, 1), About__c = ann, About_Answer__c = 'Asked', Status__c = 'Waiting', Held_For__c = WCF_Forum.HELD_YES);
        insert p;
        System.assertEquals(false, WCF_MemberApi.canSee(di, ann), 'not before their yes');
        System.assertEquals(200, member('about', new Map<String, Object>{ 'contact' => ann, 'post' => p.Id, 'yes' => true }).get('_status'));
        Test.startTest();
        System.assertEquals(String.valueOf(doc), String.valueOf(at(posts(feed(di), 'wcf'), 0).get('aboutPhoto')));
        System.assertEquals(null, at(posts(feed(ann), 'wcf'), 0).get('aboutPhoto'), 'their own is already on their screen');
        System.assertEquals(true, WCF_MemberApi.canSee(di, ann), 'whoever sees the name sees the photo');
        System.assertEquals(false, WCF_MemberApi.canSee(none, ann), 'someone in no class reads none of it');
        update new WCF_Community_Post__c(Id = p.Id, Status__c = 'Hidden');
        System.assertEquals(false, WCF_MemberApi.canSee(di, ann));
        Test.stopTest();
    }

    @IsTest static void aSpotlightEndsWithABlockOrLeavingTheProgram() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne'), bo = who('ForumTwo'), di = who('ForumGrad');
        WCF_Community_Post__c p = new WCF_Community_Post__c(Staff_Author__c = mod.Id, Space__c = 'WCF', Body__c = 'A good month', Title__c = 'Spotlight', Feature__c = 'Spotlight',
            Feature_Month__c = Date.newInstance(2026, 12, 1), About__c = ann, About_Answer__c = 'Yes', Status__c = 'Shown', Shown_On__c = System.now(), Last_Activity__c = System.now());
        insert p;
        System.assertEquals(1, posts(feed(di), 'wcf').size());
        insert new WCF_Community_Block__c(Blocker__c = di, Blocked__c = ann);
        System.assertEquals(null, space(feed(di), 'wcf'));
        System.assertEquals(1, posts(feed(bo), 'wcf').size());
        Test.startTest();
        update new Contact(Id = ann, Interest_Status__c = 'Removed');
        System.assertEquals(null, space(feed(bo), 'wcf'));
        Test.stopTest();
    }

    @IsTest static void aRewardWithAVideo() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne'), di = who('ForumGrad');
        String key = 'community/12345678-1234-1234-1234-123456789012';
        Id post;
        System.runAs(mod) {
            Map<String, Object> b = new Map<String, Object>{ 'kind' => 'wcf', 'text' => 'Every day for a month', 'title' => 'Earned it', 'feature' => 'reward', 'about' => ann, 'gift' => 'A dinner',
                'photo' => staffPhoto().get('photo'), 'alt' => 'A barbell', 'video' => key, 'videoType' => 'video/mp4', 'videoBytes' => 1000 };
            Map<String, Object> w = staff('say', b);
            System.assertEquals(200, w.get('_status'), String.valueOf(w));
            post = idOf(w);
            b.put('video', 'sponsor/12345678-1234-1234-1234-123456789012');
            System.assertNotEquals(200, staff('say', b).get('_status'), 'only a video the app kept for this');
        }
        Test.startTest();
        Map<String, String> asDi = new Map<String, String>{ 'contact' => di, 'post' => post }, asAnn = new Map<String, String>{ 'contact' => ann, 'post' => post };
        System.assertEquals(404, send(false, 'GET', 'video', asDi, null).get('_status'), 'not before the yes');
        System.assertEquals(key, send(false, 'GET', 'video', asAnn, null).get('key'), 'they see all of it first');
        System.assertEquals(200, picture(false, ann, post));
        member('about', new Map<String, Object>{ 'contact' => ann, 'post' => post, 'yes' => true });
        System.assertEquals(key, send(false, 'GET', 'video', asDi, null).get('key'));
        System.assertEquals('A dinner', at(posts(feed(di), 'wcf'), 0).get('gift'));
        System.runAs(mod) { System.assertEquals(key, staff('unvideo', new Map<String, Object>{ 'post' => post }).get('key')); }
        System.assertEquals(404, send(false, 'GET', 'video', asDi, null).get('_status'));
        Test.stopTest();
    }

    @IsTest static void whatAFeatureNeeds() {
        User mod = open(false, true, 1);
        Id ann = who('ForumOne');
        System.runAs(mod) {
            for (String without : new List<String>{ 'month', 'title' }) {
                Map<String, Object> b = spotlight(ann);
                b.remove(without);
                System.assertEquals(400, staff('say', b).get('_status'), without);
            }
            Map<String, Object> elsewhere = spotlight(ann);
            elsewhere.put('kind', 'graduates');
            System.assertEquals(400, staff('say', elsewhere).get('_status'));
            Map<String, Object> dog = spotlight(null);
            dog.remove('about');
            Map<String, Object> w = staff('say', dog);
            System.assertEquals(200, w.get('_status'), 'a dog on its own needs nobody\'s yes');
            System.assertEquals('shown', ((Map<String, Object>) w.get('post')).get('status'));
            System.assertEquals(400, staff('say', new Map<String, Object>{ 'kind' => 'wcf', 'text' => 'x', 'title' => 'x', 'feature' => 'reward', 'about' => ann }).get('_status'), 'what WCF sent');
        }
    }
}
