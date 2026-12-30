/** The workbook in the lessons: staff read what members were told they can, each member sees only their own, and staff answer only their own side. */
@IsTest
private class WCF_WorkbookTest {
    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST Class'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST Dogs'),
            new Contact(FirstName = 'Cy', LastName = 'ZZTEST None'), new Contact(FirstName = 'Di', LastName = 'ZZTEST Mate') };
        insert cs;
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Workbook', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        insert c;
        insert new List<Program_Enrollment__c>{ new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Active'), new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = c.Id, Status__c = 'Active') };
        Dog__c d = new Dog__c(Name = 'ZZTEST Dog');
        insert d;
        insert new Placement__c(Dog__c = d.Id, Recipient__c = cs[1].Id, Placement_Status__c = 'Active');
        // Module 0 is open from the start, module 1 waits for it. Any that this org already has step aside for the test.
        List<WCF_Training_Module__c> old = [SELECT Id FROM WCF_Training_Module__c WHERE Active__c = true];
        for (WCF_Training_Module__c m : old) m.Active__c = false;
        update old;
        insert new List<WCF_Training_Module__c>{ new WCF_Training_Module__c(Number__c = 0, Title__c = 'Safety', Course__c = 'Handler Training', Active__c = true, Pass_Mark__c = 100),
            new WCF_Training_Module__c(Number__c = 1, Title__c = 'Bonding', Course__c = 'Handler Training', Active__c = true, Pass_Mark__c = 80, Unlock_After__c = 0),
            new WCF_Training_Module__c(Number__c = 3, Title__c = 'The third week', Course__c = 'Resiliency', Active__c = true, Pass_Mark__c = 80) };
        insert new List<WCF_Workbook_Prompt__c>{ new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 3, Text__c = 'A worksheet', Shown__c = true, Place__c = 1),
            new WCF_Workbook_Prompt__c(Text__c = 'Read by WCF', Shared__c = true, Again__c = true, Shown__c = true, Place__c = 2), new WCF_Workbook_Prompt__c(Text__c = 'A draft', Place__c = 3) };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static Id prompt(String text) { for (WCF_Workbook_Prompt__c p : [SELECT Id, Text__c FROM WCF_Workbook_Prompt__c]) if (p.Text__c == text) return p.Id; return null; }
    static User classStaff() { return WCF_AppTestRoles.account('wbclass', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' }); }
    static User trainer() { return WCF_AppTestRoles.account('wbdogs', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Training_Staff' }); }
    static User admin() { return WCF_AppTestRoles.staff('wbadmin', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean member = uri.startsWith('/wcfmemberworkbook');
        if (verb == 'GET') { if (member) WCF_MemberWorkbook.doGet(); else WCF_AppWorkbook.doGet(); }
        else { if (member) WCF_MemberWorkbook.doPost(); else WCF_AppWorkbook.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> lesson(Id c, String side, Integer n, Integer expected) {
        return call('GET', '/wcfmemberworkbook/v1/lesson', new Map<String, String>{ 'contact' => c, 'side' => side, 'n' => String.valueOf(n) }, null, expected);
    }
    static Map<String, Object> entry(Id c, String side, Integer n, String kind, String text, Boolean shared) {
        return new Map<String, Object>{ 'contact' => c, 'side' => side, 'n' => n, 'kind' => kind, 'topic' => kind == 'Thought' ? 'What stood out' : null, 'prompt' => null, 'entry' => null,
            'slide' => new Map<String, Object>{ 'n' => 2, 'title' => 'A slide' }, 'text' => text, 'shared' => shared };
    }
    static Map<String, Object> save(Map<String, Object> b, Integer expected) { return call('POST', '/wcfmemberworkbook/v1/save', null, b, expected); }
    static Object saved(Map<String, Object> b) { return ((Map<String, Object>) save(b, 200).get('entry')).get('id'); }
    static Map<String, Object> staff(String route, Map<String, Object> b, Integer expected) { return call('POST', '/wcfworkbook/v1/' + route, null, b, expected); }
    static Map<String, Object> look(String route, Integer expected) { return call('GET', '/wcfworkbook/v1/' + route, null, null, expected); }
    static List<Object> rows(Map<String, Object> d, String k) { return (List<Object>) d.get(k); }
    static Map<String, Object> first(Map<String, Object> d, String k) { return (Map<String, Object>) rows(d, k)[0]; }

    @IsTest static void staffReadNotesButNeverOnesWrittenAsPrivate() {
        Id ann = who('Class');
        saved(entry(ann, 'class', 3, 'Note', 'a note', true));
        saved(entry(ann, 'class', 3, 'Question', 'a question for WCF', true));
        saved(entry(ann, 'class', 3, 'Thought', 'a thought for WCF', true));
        Map<String, Object> sheet = entry(ann, 'class', 3, 'Answer', 'a worksheet answer', true), told = entry(ann, 'class', 3, 'Answer', 'an answer for WCF', true);
        sheet.put('prompt', prompt('A worksheet'));
        told.put('prompt', prompt('Read by WCF'));
        saved(sheet);
        saved(told);
        // A page that still promises privacy can't save, and what was written under that promise stays closed.
        for (String kind : new List<String>{ 'Note', 'Question' }) save(entry(ann, 'class', 3, kind, 'x', false), 409);
        insert new WCF_Workbook_Entry__c(Member__c = ann, Side__c = 'Class', Number__c = 3, Kind__c = 'Note', Body__c = 'my old private words', Shared__c = false);
        Test.startTest();
        System.runAs(classStaff()) {
            Map<String, Object> q = look('questions', 200), s = look('said', 200), n = look('notes', 200);
            System.assertEquals(1, rows(q, 'questions').size());
            System.assertEquals('a question for WCF', first(q, 'questions').get('text'));
            System.assertEquals('The third week', first(q, 'questions').get('title'));
            System.assertEquals(new Set<Object>{ 'a thought for WCF', 'an answer for WCF' }, texts(s, 'said'));
            System.assertEquals(new Set<Object>{ 'a note', 'a worksheet answer' }, texts(n, 'notes'));
            for (Map<String, Object> d : new List<Map<String, Object>>{ q, s, n, look('prompts', 200) }) System.assert(!JSON.serialize(d).contains('old private'));
        }
        Test.stopTest();
    }
    /** Seth, Dec 24 2026: super admins, Resiliency managers and facilitators, and moderators; service dog staff for the dog lessons. */
    @IsTest static void onlyThoseSethNamedReadNotes() {
        saved(entry(who('Class'), 'class', 3, 'Note', 'class note', true));
        saved(entry(who('Dogs'), 'dogs', 0, 'Note', 'dog note', true));
        User mod = WCF_AppTestRoles.account('wbmod', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Community_Moderator' });
        Test.startTest();
        System.runAs(classStaff()) { System.assertEquals(new Set<Object>{ 'class note' }, texts(look('notes', 200), 'notes')); }
        System.runAs(trainer()) {
            System.assertEquals(new Set<Object>{ 'dog note' }, texts(look('notes', 200), 'notes'));
            System.assertEquals(new List<Object>{ 'dogs' }, look('tabs', 200).get('notes'));
        }
        System.runAs(mod) {
            System.assertEquals(new Set<Object>{ 'class note', 'dog note' }, texts(look('notes', 200), 'notes'));
            System.assertEquals(new List<Object>(), look('tabs', 200).get('sides'));
            look('questions', 403);
        }
        System.runAs(admin()) { System.assertEquals(new Set<Object>{ 'class note', 'dog note' }, texts(look('notes', 200), 'notes')); }
        Test.stopTest();
    }
    @IsTest static void aListCutShortSaysHowManyAreMissing() {
        Id ann = who('Class'), bo = who('Dogs');
        List<WCF_Workbook_Entry__c> es = new List<WCF_Workbook_Entry__c>();
        for (Integer i = 0; i < 4; i++) {
            for (String kind : new List<String>{ 'Question', 'Thought', 'Note' }) es.add(new WCF_Workbook_Entry__c(Member__c = ann, Side__c = 'Class', Number__c = 3, Kind__c = kind, Topic__c = kind == 'Thought' ? 'What stood out' : null, Body__c = 'x' + i, Shared__c = true));
            es.add(new WCF_Workbook_Entry__c(Member__c = ann, Side__c = 'Class', Number__c = 3, Kind__c = 'Question', Body__c = 'done' + i, Shared__c = true, Answered__c = true, Answered_On__c = System.now()));
        }
        // Another side's isn't counted, and neither is one written as private.
        es.add(new WCF_Workbook_Entry__c(Member__c = bo, Side__c = 'Dogs', Number__c = 0, Kind__c = 'Note', Body__c = 'a dog note', Shared__c = true));
        es.add(new WCF_Workbook_Entry__c(Member__c = ann, Side__c = 'Class', Number__c = 3, Kind__c = 'Note', Body__c = 'old private words', Shared__c = false));
        insert es;
        Test.startTest();
        System.runAs(classStaff()) {
            System.assertEquals(new Map<String, Object>{ 'class' => 0 }, look('notes', 200).get('missing'), 'nothing is left out');
            WCF_AppWorkbook.OPEN_MAX = 1;
            WCF_AppWorkbook.DONE_MAX = 2;
            WCF_AppWorkbook.SAID_MAX = 3;
            Map<String, Object> q = (Map<String, Object>) look('questions', 200).get('missing');
            System.assertEquals(new Map<String, Object>{ 'class' => 3 }, q.get('open'));
            System.assertEquals(new Map<String, Object>{ 'class' => 2 }, q.get('done'));
            System.assertEquals(new Map<String, Object>{ 'class' => 1 }, look('said', 200).get('missing'));
            System.assertEquals(new Map<String, Object>{ 'class' => 1 }, look('notes', 200).get('missing'));
        }
        System.runAs(admin()) {
            Map<String, Object> m = (Map<String, Object>) look('notes', 200).get('missing');
            System.assertEquals(2, (Integer) m.get('class') + (Integer) m.get('dogs'), 'five notes, three shown');
        }
        Test.stopTest();
    }
    static Set<Object> texts(Map<String, Object> d, String k) {
        Set<Object> out = new Set<Object>();
        for (Object o : rows(d, k)) out.add(((Map<String, Object>) o).get('text'));
        return out;
    }

    @IsTest static void aMemberReachesOnlyTheirOwnAndOnlyOpenLessons() {
        Id ann = who('Class'), bo = who('Dogs'), none = who('None'), mate = who('Mate');
        Object note = saved(entry(ann, 'class', 3, 'Note', 'mine', true));
        System.assertEquals(1, rows(lesson(ann, 'class', 3, 200), 'entries').size());
        System.assertEquals(2, rows(lesson(ann, 'class', 3, 200), 'prompts').size(), 'a draft never shows');
        System.assertEquals(1, rows(lesson(ann, 'class', 4, 200), 'prompts').size());
        System.assertEquals(0, rows(lesson(mate, 'class', 3, 200), 'entries').size());
        call('POST', '/wcfmemberworkbook/v1/remove', null, new Map<String, Object>{ 'contact' => mate, 'entry' => note }, 404);
        Map<String, Object> theirs = entry(mate, 'class', 3, 'Note', 'changed', true);
        theirs.put('entry', note);
        save(theirs, 404);
        lesson(none, 'class', 3, 404);
        lesson(none, 'dogs', 0, 404);
        lesson(ann, 'dogs', 0, 404);
        lesson(bo, 'class', 1, 404);
        System.assertEquals('Safety', lesson(bo, 'dogs', 0, 200).get('title'));
        lesson(bo, 'dogs', 1, 404);   // locked until module 0 is done
        save(entry(bo, 'dogs', 1, 'Note', 'x', true), 404);
        lesson(ann, 'class', 8, 400);
        lesson(ann, 'other', 1, 400);
        save(entry(ann, 'class', 3, 'Rant', 'x', true), 400);
        save(entry(ann, 'class', 3, 'Note', '  ', true), 400);
        call('GET', '/wcfmemberworkbook/v1/all', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberworkbook/v1/other', new Map<String, String>{ 'contact' => ann }, null, 404);

        Map<String, Object> again = entry(ann, 'class', 3, 'Note', 'new words', true);
        again.put('entry', note);
        System.assertEquals('new words', ((Map<String, Object>) save(again, 200).get('entry')).get('text'));
        call('POST', '/wcfmemberworkbook/v1/remove', null, new Map<String, Object>{ 'contact' => ann, 'entry' => note }, 200);
        // In a test the emptied row still counts under ALL ROWS, so this asks whether it could be brought back.
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Workbook_Entry__c]);
        System.assert(!Database.undelete((Id) note, false).isSuccess(), 'gone for good');
    }

    @IsTest static void sendingAgainAfterALostAnswerSavesOnce() {
        Id ann = who('Class');
        Map<String, Object> once = entry(ann, 'class', 3, 'Answer', 'one', true);
        once.put('prompt', prompt('A worksheet'));
        once.put('saveKey', '00000000-0000-4000-8000-000000000001');
        Object first = saved(once);
        System.assertEquals(first, saved(once), 'the same press, not a second answer to the prompt');
        once.put('saveKey', '00000000-0000-4000-8000-000000000002');
        save(once, 409);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Workbook_Entry__c]);
    }

    @IsTest static void anAnswerCanBeChangedWhileItsPromptShowsAndAfterItIsHidden() {
        Id ann = who('Class');
        Map<String, Object> first = entry(ann, 'class', 3, 'Answer', 'one', true);
        first.put('prompt', prompt('A worksheet'));
        Object answered = saved(first);
        // The page names the prompt with a changed answer while WCF still shows the prompt.
        Map<String, Object> again = entry(ann, 'class', 3, 'Answer', 'two', true);
        again.put('prompt', prompt('A worksheet'));
        again.put('entry', answered);
        System.assertEquals('two', ((Map<String, Object>) save(again, 200).get('entry')).get('text'));
        // Once the prompt is hidden the page has none to name, and the answer can still be changed.
        update new WCF_Workbook_Prompt__c(Id = prompt('A worksheet'), Shown__c = false);
        again.put('prompt', null);
        again.put('text', 'three');
        Map<String, Object> now = (Map<String, Object>) save(again, 200).get('entry');
        System.assertEquals('three', now.get('text'));
        System.assertEquals(String.valueOf(prompt('A worksheet')), String.valueOf(now.get('prompt')), 'it stays with the prompt it was written for');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Workbook_Entry__c]);
        // A new answer still has to name its prompt, and a note never names one.
        save(entry(ann, 'class', 3, 'Answer', 'x', true), 400);
        Map<String, Object> note = entry(ann, 'class', 3, 'Note', 'x', true);
        note.put('prompt', prompt('Read by WCF'));
        save(note, 400);
    }

    @IsTest static void onePromptOneAnswerUnlessItRepeats() {
        Id ann = who('Class');
        Map<String, Object> once = entry(ann, 'class', 3, 'Answer', 'one', true), often = entry(ann, 'class', 3, 'Answer', 'one', true), draft = entry(ann, 'class', 3, 'Answer', 'one', true);
        once.put('prompt', prompt('A worksheet'));
        often.put('prompt', prompt('Read by WCF'));
        draft.put('prompt', prompt('A draft'));
        saved(once);
        save(once, 409);
        saved(often);
        saved(often);
        save(draft, 404);
        once.put('n', 4);
        save(once, 404);   // it belongs to week 3
        WCF_MemberWorkbook.entriesMax = 3;
        System.assertEquals('full', save(entry(ann, 'class', 3, 'Note', 'x', true), 409).get('error'));
    }

    @IsTest static void anAnswerGoesBackWithoutAName() {
        Id ann = who('Class');
        Object q = saved(entry(ann, 'class', 3, 'Question', 'how often?', true));
        System.runAs(classStaff()) {
            Map<String, Object> done = staff('answer', new Map<String, Object>{ 'id' => q, 'answer' => 'Once a day.', 'change' => false }, 200);
            System.assertEquals('Zz ZZTEST wbclass', ((Map<String, Object>) done.get('question')).get('answeredBy'));
            staff('answer', new Map<String, Object>{ 'id' => q, 'answer' => 'Twice.', 'change' => false }, 409);
            staff('answer', new Map<String, Object>{ 'id' => q, 'answer' => 'Twice a day.', 'change' => true }, 200);
        }
        Map<String, Object> all = call('GET', '/wcfmemberworkbook/v1/all', new Map<String, String>{ 'contact' => ann }, null, 200);
        System.assertEquals(1, first(all, 'places').get('news'));
        Map<String, Object> d = lesson(ann, 'class', 3, 200);
        System.assertEquals('Twice a day.', first(d, 'entries').get('answer'));
        System.assert(!JSON.serialize(d).contains('wbclass'), 'never who answered');
        Map<String, Object> more = entry(ann, 'class', 3, 'Question', 'other words', true);
        more.put('entry', q);
        System.assertEquals('answered', save(more, 409).get('error'));
        System.assertEquals(1, call('POST', '/wcfmemberworkbook/v1/seen', null, new Map<String, Object>{ 'contact' => ann, 'side' => 'class', 'n' => 3 }, 200).get('seen'));
        System.assertEquals(0, first(call('GET', '/wcfmemberworkbook/v1/all', new Map<String, String>{ 'contact' => ann }, null, 200), 'places').get('news'));
    }

    @IsTest static void eachSideAnswersItsOwn() {
        Object classQ = saved(entry(who('Class'), 'class', 3, 'Question', 'class one', true)), dogQ = saved(entry(who('Dogs'), 'dogs', 0, 'Question', 'dog one', true));
        Object note = saved(entry(who('Dogs'), 'dogs', 0, 'Note', 'private', true));
        Test.startTest();
        System.runAs(trainer()) {
            Map<String, Object> d = look('questions', 200);
            System.assertEquals(new List<Object>{ 'dogs' }, d.get('sides'));
            System.assertEquals('dog one', first(d, 'questions').get('text'));
            System.assertEquals(1, WCF_AppWorkbook.waiting('Dogs').size());
            System.assertEquals(null, WCF_AppWorkbook.waiting('Class'));
            staff('answer', new Map<String, Object>{ 'id' => classQ, 'answer' => 'x', 'change' => false }, 404);
            staff('answer', new Map<String, Object>{ 'id' => note, 'answer' => 'x', 'change' => false }, 404);
            staff('faq/save', new Map<String, Object>{ 'id' => null, 'side' => 'class', 'question' => 'x', 'answer' => null, 'link' => null }, 400);
            staff('answer', new Map<String, Object>{ 'id' => dogQ, 'answer' => null, 'change' => false }, 200);
            staff('prompts/save', new Map<String, Object>{ 'id' => null, 'text' => 'x', 'order' => 1 }, 403);
        }
        System.runAs(WCF_AppTestRoles.account('wbplain', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP })) {
            look('questions', 403);
            look('said', 403);
            look('notes', 403);
            look('tabs', 403);
        }
        Test.stopTest();
    }

    @IsTest static void commonQuestionsAreCounted() {
        Object a = saved(entry(who('Class'), 'class', 3, 'Question', 'how long?', true)), b = saved(entry(who('Mate'), 'class', 3, 'Question', 'how many minutes?', true));
        System.runAs(classStaff()) {
            Map<String, Object> d = staff('faq/save', new Map<String, Object>{ 'id' => null, 'side' => 'class', 'question' => 'How long does it take?', 'answer' => 'Ten minutes.', 'link' => a }, 200);
            Object f = d.get('id');
            System.assertEquals(1, first(d, 'faqs').get('asked'));
            System.assertEquals(2, first(staff('faq/link', new Map<String, Object>{ 'id' => b, 'faq' => f }, 200), 'faqs').get('asked'));
            System.assertEquals(1, first(staff('faq/link', new Map<String, Object>{ 'id' => b, 'faq' => null }, 200), 'faqs').get('asked'));
            System.assertEquals('Reworded', first(staff('faq/save', new Map<String, Object>{ 'id' => f, 'side' => null, 'question' => 'Reworded', 'answer' => null, 'link' => null }, 200), 'faqs').get('question'));
            System.assertEquals(0, rows(staff('faq/remove', new Map<String, Object>{ 'id' => f }, 200), 'faqs').size());
            System.assertEquals(2, rows(look('questions', 200), 'questions').size(), 'the questions stay');
        }
    }

    @IsTest static void adminsKeepThePrompts() {
        System.runAs(admin()) {
            Map<String, Object> p = staff('prompts/save', new Map<String, Object>{ 'id' => null, 'side' => 'dogs', 'n' => 0, 'section' => 'Plan', 'text' => 'What next?', 'help' => null, 'shared' => false, 'again' => false, 'order' => 5 }, 200);
            System.assertEquals(false, p.get('shown'), 'nothing shows until someone shows it');
            staff('prompts/show', new Map<String, Object>{ 'id' => p.get('id'), 'version' => 'old' }, 409);
            Map<String, Object> shown = staff('prompts/show', new Map<String, Object>{ 'id' => p.get('id'), 'version' => p.get('version') }, 200);
            staff('prompts/remove', new Map<String, Object>{ 'id' => p.get('id'), 'version' => shown.get('version') }, 409);
            Map<String, Object> hidden = staff('prompts/hide', new Map<String, Object>{ 'id' => p.get('id'), 'version' => shown.get('version') }, 200);
            staff('prompts/remove', new Map<String, Object>{ 'id' => p.get('id'), 'version' => hidden.get('version') }, 200);
            staff('prompts/save', new Map<String, Object>{ 'id' => null, 'side' => null, 'n' => 3, 'text' => 'x', 'order' => 1 }, 400);
            staff('other', new Map<String, Object>(), 404);
            look('other', 404);
        }
    }

    @IsTest static void aPromptSomebodyAnsweredStays() {
        Id ann = who('Class'), pid = prompt('A worksheet');
        Map<String, Object> a = entry(ann, 'class', 3, 'Answer', 'one', true);
        a.put('prompt', pid);
        saved(a);
        update new WCF_Workbook_Prompt__c(Id = pid, Shown__c = false);
        System.runAs(admin()) {
            for (Object o : rows(look('prompts', 200), 'prompts')) {
                Map<String, Object> p = (Map<String, Object>) o;
                if (p.get('id') != pid) continue;
                System.assertEquals(true, p.get('used'));
                System.assertEquals(1, p.get('answers'));
                staff('prompts/remove', new Map<String, Object>{ 'id' => pid, 'version' => p.get('version') }, 409);
            }
        }
    }

    static Map<String, Object> cue(String branch, Integer week, String name) {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'branch' => branch, 'week' => week, 'cue' => name, 'meaning' => 'What ' + name + ' means here', 'use' => null, 'goesWith' => week == null ? '3/4' : null, 'order' => 1 };
    }
    static Map<String, Object> find(List<Object> all, String key, Object value) {
        for (Object o : all) if (((Map<String, Object>) o).get(key) == value) return (Map<String, Object>) o;
        return null;
    }
    static Set<Object> values(List<Object> all, String key) {
        Set<Object> out = new Set<Object>();
        for (Object o : all) out.add(((Map<String, Object>) o).get(key));
        return out;
    }

    @IsTest static void branchCuesShowOnceAnAdminShowsTheirBranch() {
        Id ann = who('Class'), bo = who('Dogs');
        update new Contact(Id = ann, Branch_or_Service__c = 'Army;First Responder');
        System.runAs(admin()) {
            staff('cues/save', cue('Army', 3, 'ZZ THREE'), 200);
            staff('cues/save', cue('Army', 4, 'ZZ FOUR'), 200);
            staff('cues/save', cue('Army', null, 'ZZ LIST'), 200);
            Map<String, Object> d = staff('cues/save', cue('Navy', 3, 'ZZ SEA'), 200);
            System.assertEquals(new Set<Object>{ false }, values(rows(d, 'cues'), 'shown'), 'hidden until someone shows the branch');
            for (Map<String, Object> bad : new List<Map<String, Object>>{ cue('First Responder', 3, 'x'), cue(null, 3, 'x'), cue('Army', 8, 'x'), cue('Army', 3, ' ') }) staff('cues/save', bad, 400);
        }
        System.assertEquals(0, rows(lesson(ann, 'class', 3, 200), 'cues').size());
        System.runAs(admin()) { staff('cues/show', new Map<String, Object>{ 'branch' => 'Army' }, 200); }
        Map<String, Object> three = lesson(ann, 'class', 3, 200);
        System.assertEquals(new Set<Object>{ 'ZZ THREE', 'ZZ LIST' }, values(rows(three, 'cues'), 'cue'), 'this week and the full list, and nothing hidden');
        System.assertEquals(new List<Object>{ 'Army', 'First Responder' }, three.get('branches'));
        System.assertEquals(new Set<Object>{ 'ZZ FOUR', 'ZZ LIST' }, values(rows(lesson(ann, 'class', 4, 200), 'cues'), 'cue'));
        System.assertEquals(new List<Object>(), lesson(who('Mate'), 'class', 3, 200).get('branches'), 'only what is on their own record');
        System.assert(!lesson(bo, 'dogs', 0, 200).containsKey('cues'), 'the class only');
        Test.startTest();
        System.runAs(admin()) {
            Map<String, Object> c = find(rows(look('cues', 200), 'cues'), 'cue', 'ZZ THREE'), was = cue('Army', 3, 'ZZ NEW');
            was.put('id', c.get('id'));
            was.put('version', 'old');
            staff('cues/save', was, 409);
            was.put('version', c.get('version'));
            c = find(rows(staff('cues/save', was, 200), 'cues'), 'cue', 'ZZ NEW');
            System.assertEquals(true, c.get('shown'), 'a changed one stays shown');
            staff('cues/remove', new Map<String, Object>{ 'id' => c.get('id'), 'version' => c.get('version') }, 200);
            staff('cues/hide', new Map<String, Object>{ 'branch' => 'Army' }, 200);
            staff('cues/hide', new Map<String, Object>{ 'branch' => 'Everyone' }, 400);
        }
        System.assertEquals(0, rows(lesson(ann, 'class', 3, 200), 'cues').size());
        Test.stopTest();
    }
    @IsTest static void onlyAdminsChangeCuesAndTheClassSideReadsThem() {
        System.runAs(classStaff()) {
            System.assertEquals(false, look('cues', 200).get('admin'));
            for (String route : new List<String>{ 'cues/save', 'cues/remove', 'cues/show', 'cues/hide' }) staff(route, cue('Army', 3, 'x'), 403);
        }
        System.runAs(trainer()) { look('cues', 403); }
    }

    static Map<String, Object> part(Integer week, String title, Integer place) {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'week' => week, 'title' => title, 'when' => null, 'body' => 'What ' + title + ' says', 'order' => place };
    }
    /** Two of the Check-in page's short lessons, one of them not finished. */
    static void ourLessons() {
        insert new List<WCF_Form_Text__c>{ new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.title', Text__c = 'ZZ boots'), new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.week', Text__c = '3'),
            new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.areas', Text__c = ''), new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.body', Text__c = 'Dry them.'),
            new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.when', Text__c = 'wet feet'), new WCF_Form_Text__c(Key__c = 'lesson.zz-boots.place', Text__c = '15'),
            new WCF_Form_Text__c(Key__c = 'lesson.zz-half.title', Text__c = 'ZZ half written'), new WCF_Form_Text__c(Key__c = 'lesson.zz-half.week', Text__c = '3') };
    }
    static List<Object> titles(Map<String, Object> d) {
        List<Object> out = new List<Object>();
        for (Object o : rows(d, 'reading')) out.add(((Map<String, Object>) o).get('title'));
        return out;
    }
    static Map<String, Object> book(Id c, Integer expected) { return call('GET', '/wcfmemberworkbook/v1/book', new Map<String, String>{ 'contact' => c }, null, expected); }
    static Map<String, Object> only(Map<String, Object> p) { return new Map<String, Object>{ 'id' => p.get('id'), 'version' => p.get('version') }; }

    @IsTest static void whatAWeekTeachesShowsOnceAnAdminShowsIt() {
        Id ann = who('Class');
        ourLessons();
        System.runAs(admin()) {
            staff('reading/save', part(3, 'ZZ first', 10), 200);
            staff('reading/save', part(3, 'ZZ last', 20), 200);
            staff('reading/save', part(4, 'ZZ fourth', 10), 200);
            Map<String, Object> d = staff('reading/save', part(null, 'ZZ for good', 10), 200);
            System.assertEquals(new Set<Object>{ false }, values(rows(d, 'parts'), 'shown'), 'hidden until someone shows it');
            System.assertEquals(new Set<Object>{ 'zz-boots' }, values(rows(d, 'lessons'), 'lesson'), 'a half-written lesson is in no list');
            for (Map<String, Object> bad : new List<Map<String, Object>>{ part(8, 'x', 1), part(3, ' ', 1), part(3, 'x', 0) }) staff('reading/save', bad, 400);
        }
        System.assertEquals(new List<Object>{ 'ZZ boots' }, titles(lesson(ann, 'class', 3, 200)), 'the approved lesson is there without anyone showing a part');
        Test.startTest();
        System.runAs(admin()) {
            List<Object> ps = rows(look('reading', 200), 'parts');
            Map<String, Object> first = find(ps, 'title', 'ZZ first'), last = find(ps, 'title', 'ZZ last'), good = find(ps, 'title', 'ZZ for good');
            staff('reading/show', new Map<String, Object>{ 'parts' => new List<Object>{ only(first), new Map<String, Object>{ 'id' => last.get('id'), 'version' => 'old' } } }, 409);
            staff('reading/show', new Map<String, Object>{ 'parts' => new List<Object>() }, 404);
            staff('reading/show', new Map<String, Object>{ 'parts' => 'all' }, 400);
            ps = rows(staff('reading/show', new Map<String, Object>{ 'parts' => new List<Object>{ only(first), only(last), only(good) } }, 200), 'parts');
            System.assertEquals(false, find(ps, 'title', 'ZZ fourth').get('shown'));
            // A shown one is hidden before it is deleted, and a changed one stays shown.
            first = find(ps, 'title', 'ZZ first');
            staff('reading/remove', only(first), 409);
            Map<String, Object> words = part(3, 'ZZ first', 10);
            words.putAll(only(first));
            words.put('when', 'setting out');
            ps = rows(staff('reading/save', words, 200), 'parts');
            System.assertEquals(true, find(ps, 'title', 'ZZ first').get('shown'));
            staff('reading/save', words, 409);
        }
        Test.stopTest();
        Map<String, Object> three = lesson(ann, 'class', 3, 200);
        System.assertEquals(new List<Object>{ 'ZZ first', 'ZZ boots', 'ZZ last' }, titles(three), 'in WCF\'s order, with the lesson at its place');
        System.assertEquals('setting out', find(rows(three, 'reading'), 'title', 'ZZ first').get('when'));
        System.assertEquals('wet feet', find(rows(three, 'reading'), 'title', 'ZZ boots').get('when'));
        System.assertEquals(new List<Object>(), titles(lesson(ann, 'class', 4, 200)));
        System.assert(!lesson(who('Dogs'), 'dogs', 0, 200).containsKey('reading'), 'the class only');
        System.assertEquals(new List<Object>{ 'ZZ first', 'ZZ boots', 'ZZ last', 'ZZ for good' }, titles(book(ann, 200)), 'the whole program comes last');
        System.runAs(admin()) {
            Map<String, Object> p = find(rows(look('reading', 200), 'parts'), 'title', 'ZZ for good');
            p = find(rows(staff('reading/hide', new Map<String, Object>{ 'parts' => new List<Object>{ only(p) } }, 200), 'parts'), 'title', 'ZZ for good');
            System.assertEquals(null, find(rows(staff('reading/remove', only(p), 200), 'parts'), 'title', 'ZZ for good'));
        }
    }
    @IsTest static void onlyAdminsChangeTheReadingAndTheClassSideReadsIt() {
        System.runAs(classStaff()) {
            System.assertEquals(false, look('reading', 200).get('admin'));
            for (String route : new List<String>{ 'reading/save', 'reading/show', 'reading/hide', 'reading/remove' }) staff(route, part(3, 'x', 1), 403);
        }
        System.runAs(trainer()) { look('reading', 403); }
    }
    /** Seth, Dec 29 2026: "a reference guide for resiliency program completers who can go back and review". */
    @IsTest static void someoneWhoFinishedKeepsTheWholeBookAndTheirOwnWords() {
        Id cy = who('None'), mate = who('Mate');
        book(cy, 404);
        Date began = Date.today().addDays(-80);
        Cohort__c over = new Cohort__c(Name = 'ZZTEST Workbook Over', Status__c = 'Completed', Start_Date__c = began, Session_1_Date__c = began, Capacity__c = 12);
        insert over;
        insert new Program_Enrollment__c(Contact__c = cy, Cohort__c = over.Id, Status__c = 'Completed');
        saved(entry(cy, 'class', 3, 'Note', 'my note', true));
        Map<String, Object> sheet = entry(cy, 'class', 3, 'Answer', 'my answer', true);
        sheet.put('prompt', prompt('A worksheet'));
        saved(sheet);
        saved(entry(mate, 'class', 3, 'Note', 'their note', true));
        Test.startTest();
        Map<String, Object> d = book(cy, 200);
        System.assertEquals(7, rows(d, 'weeks').size());
        System.assertEquals('The third week', ((Map<String, Object>) rows(d, 'weeks')[2]).get('title'));
        System.assertEquals(new Set<Object>{ 'my note', 'my answer' }, values(rows(d, 'entries'), 'text'));
        System.assertEquals(1, find(rows(d, 'entries'), 'text', 'my answer').get('place'));
        System.assertEquals(3, find(rows(d, 'entries'), 'text', 'my note').get('n'));
        System.assertEquals(0, d.get('missing'));
        System.assert(!JSON.serialize(d).contains('their note'));
        WCF_MemberWorkbook.bookMax = 1;
        d = book(cy, 200);
        System.assertEquals(1, rows(d, 'entries').size());
        System.assertEquals(1, d.get('missing'));
        book(who('Dogs'), 404);
        Test.stopTest();
    }

    @IsTest static void weekSevenShowsWhatTheyCarriedForward() {
        Id ann = who('Class'), mate = who('Mate');
        List<WCF_Workbook_Prompt__c> ps = new List<WCF_Workbook_Prompt__c>{ new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 5, Text__c = 'Carry five', Carry__c = true, Shown__c = true, Place__c = 1),
            new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 2, Text__c = 'Carry two', Carry__c = true, Shown__c = true, Place__c = 9), new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 4, Text__c = 'Carry draft', Carry__c = true, Place__c = 1) };
        insert ps;
        Map<String, Object> two = entry(ann, 'class', 2, 'Answer', 'my own words', true);
        two.put('prompt', ps[1].Id);
        saved(two);
        System.assert(!lesson(ann, 'class', 2, 200).containsKey('carried'), 'Week 7 only');
        List<Object> mine = rows(lesson(ann, 'class', 7, 200), 'carried');
        System.assertEquals(2, mine.size(), 'a draft never shows');
        System.assertEquals('Carry two', ((Map<String, Object>) mine[0]).get('asked'), 'in week order');
        System.assertEquals('my own words', ((Map<String, Object>) mine[0]).get('text'));
        System.assertEquals(null, ((Map<String, Object>) mine[1]).get('text'), 'a week without an answer yet is there too');
        // Taken down later: it stays for whoever answered it, and nobody sees anyone else's.
        update new WCF_Workbook_Prompt__c(Id = ps[1].Id, Shown__c = false);
        System.assertEquals(2, rows(lesson(ann, 'class', 7, 200), 'carried').size());
        List<Object> theirs = rows(lesson(mate, 'class', 7, 200), 'carried');
        System.assertEquals(new Set<Object>{ 'Carry five' }, values(theirs, 'asked'));
        System.assert(!JSON.serialize(theirs).contains('my own words'));
        System.runAs(admin()) {
            Map<String, Object> p = new Map<String, Object>{ 'id' => null, 'side' => 'class', 'n' => 6, 'text' => 'x', 'carry' => true, 'order' => 1 };
            System.assertEquals(true, staff('prompts/save', p, 200).get('carry'));
            for (Integer n : new List<Integer>{ 7, null }) { p.put('n', n); staff('prompts/save', p, 400); }
            p.put('side', 'dogs');
            p.put('n', 0);
            staff('prompts/save', p, 400);
        }
    }

    /** Seth, Dec 30 2026: "rework the workbook so it has the lessons from the week and guided reflections and notes". */
    static void twoWeeksOfLessons() {
        ourLessons();
        insert new List<WCF_Workbook_Part__c>{ new WCF_Workbook_Part__c(Week__c = 3, Title__c = 'ZZ first', Body__c = 'Words', Place__c = 10, Shown__c = true),
            new WCF_Workbook_Part__c(Week__c = 3, Title__c = 'ZZ draft', Body__c = 'Words', Place__c = 20), new WCF_Workbook_Part__c(Week__c = 4, Title__c = 'ZZ fourth', Body__c = 'Words', Place__c = 10, Shown__c = true),
            new WCF_Workbook_Part__c(Title__c = 'ZZ for good', Body__c = 'Words', Place__c = 10, Shown__c = true) };
    }
    static Map<String, Object> under(Object lesson) {
        return new Map<String, Object>{ 'id' => null, 'side' => 'class', 'n' => 3, 'section' => 'Plan', 'text' => 'Under a lesson', 'help' => null, 'shared' => true, 'again' => false, 'carry' => false, 'lesson' => lesson, 'order' => 4 };
    }
    @IsTest static void aQuestionStandsUnderALessonOfItsOwnWeek() {
        Id ann = who('Class');
        twoWeeksOfLessons();
        Object pid;
        System.runAs(admin()) {
            List<Object> names = rows(look('prompts', 200), 'lessons');
            System.assertEquals(new List<Object>{ 'ZZ first', 'lesson.zz-boots', 'ZZ draft', 'ZZ fourth' }, new List<Object>{ ((Map<String, Object>) names[0]).get('value'), ((Map<String, Object>) names[1]).get('value'),
                ((Map<String, Object>) names[2]).get('value'), ((Map<String, Object>) names[3]).get('value') }, 'each week in the workbook\'s order, drafts too');
            System.assertEquals(4, names.size(), 'never a half-written lesson, or what is for the whole program');
            System.assertEquals(false, find(names, 'value', 'ZZ draft').get('shown'));
            System.assertEquals('ZZ boots', find(names, 'value', 'lesson.zz-boots').get('title'));
            System.assertEquals(3, find(names, 'value', 'lesson.zz-boots').get('week'));
            Map<String, Object> p = staff('prompts/save', under('ZZ first'), 200);
            pid = p.get('id');
            System.assertEquals('ZZ first', p.get('lesson'));
            staff('prompts/show', new Map<String, Object>{ 'id' => pid, 'version' => p.get('version') }, 200);
            Map<String, Object> boots = under('lesson.zz-boots');
            boots.put('text', 'Under the boots');
            System.assertEquals('lesson.zz-boots', staff('prompts/save', boots, 200).get('lesson'));
        }
        Test.startTest();
        System.runAs(admin()) {
            // Only a lesson that week has, by the name the list gave it, and only a question for one class week.
            for (Object bad : new List<Object>{ 'ZZ fourth', 'zz first', 'ZZ for good', 'lesson.zz-half', 'zz-boots', 7 }) staff('prompts/save', under(bad), 400);
            Map<String, Object> q = under('ZZ first');
            q.put('n', null);
            staff('prompts/save', q, 400);
            q.put('side', null);
            staff('prompts/save', q, 400);
            q.put('side', 'dogs');
            q.put('n', 0);
            staff('prompts/save', q, 400);
        }
        System.runAs(classStaff()) { System.assertEquals(4, rows(look('prompts', 200), 'lessons').size()); }
        System.runAs(trainer()) { System.assertEquals(0, rows(look('prompts', 200), 'lessons').size(), 'the class workbook\'s titles stay with the class side'); }
        Test.stopTest();
        // The member's week says which lesson, and a note under a lesson carries it where a dog module's carries its slide.
        Map<String, Object> answer = entry(ann, 'class', 3, 'Answer', 'my answer', true), note = entry(ann, 'class', 3, 'Note', 'my note there', true);
        answer.put('prompt', pid);
        answer.put('slide', null);
        note.put('slide', new Map<String, Object>{ 'n' => 1, 'title' => 'ZZ first' });
        saved(answer);
        saved(note);
        Map<String, Object> three = lesson(ann, 'class', 3, 200);
        System.assertEquals('ZZ first', find(rows(three, 'prompts'), 'id', pid).get('lesson'));
        System.assertEquals(null, find(rows(three, 'prompts'), 'text', 'A worksheet').get('lesson'), 'the rest stay with the week');
        System.assertEquals(null, find(rows(three, 'prompts'), 'text', 'Read by WCF').get('lesson'));
        Map<String, Object> mine = find(rows(three, 'entries'), 'text', 'my note there');
        System.assertEquals('ZZ first', ((Map<String, Object>) mine.get('slide')).get('title'));
        System.assertEquals(1, ((Map<String, Object>) mine.get('slide')).get('n'));
        List<Object> whole = rows(book(ann, 200), 'entries');
        System.assertEquals('ZZ first', find(whole, 'text', 'my answer').get('lesson'));
        System.assertEquals(null, find(whole, 'text', 'my note there').get('lesson'), 'a note goes by what it carries');
        // Taken down later: the answer stays theirs, with the week's other words.
        update new WCF_Workbook_Prompt__c(Id = prompt('Under a lesson'), Shown__c = false);
        System.assertEquals(null, find(rows(book(ann, 200), 'entries'), 'text', 'my answer').get('lesson'));
    }
    @IsTest static void aNewTitleTakesItsQuestionsAlong() {
        twoWeeksOfLessons();
        insert new List<WCF_Workbook_Prompt__c>{ new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 3, Text__c = 'Under the first', Lesson__c = 'ZZ first', Place__c = 5),
            new WCF_Workbook_Prompt__c(Side__c = 'Class', Number__c = 4, Text__c = 'Another week', Lesson__c = 'ZZ first', Place__c = 6) };
        Test.startTest();
        System.runAs(admin()) {
            List<Object> ps = rows(look('reading', 200), 'parts');
            Map<String, Object> words = part(3, 'ZZ renamed', 10);
            words.putAll(only(find(ps, 'title', 'ZZ first')));
            ps = rows(staff('reading/save', words, 200), 'parts');
            List<Object> qs = rows(look('prompts', 200), 'prompts');
            Map<String, Object> q = find(qs, 'text', 'Under the first');
            System.assertEquals('ZZ renamed', q.get('lesson'));
            System.assertEquals('ZZ first', find(qs, 'text', 'Another week').get('lesson'), 'that week only');
            // The part moves to another week: its questions stay in theirs, and the Prompts tab says the lesson isn't there.
            words = part(4, 'ZZ renamed', 30);
            words.putAll(only(find(ps, 'title', 'ZZ renamed')));
            staff('reading/save', words, 200);
            Map<String, Object> d = look('prompts', 200);
            q = find(rows(d, 'prompts'), 'text', 'Under the first');
            System.assertEquals('ZZ renamed', q.get('lesson'));
            System.assertEquals(4, find(rows(d, 'lessons'), 'value', 'ZZ renamed').get('week'));
            // Its words can still change as it is. Another lesson has to be one of that week's, and blank takes it out from under any.
            Map<String, Object> b = under('ZZ renamed');
            b.putAll(new Map<String, Object>{ 'id' => q.get('id'), 'version' => q.get('version'), 'text' => 'New words' });
            q = staff('prompts/save', b, 200);
            System.assertEquals('ZZ renamed', q.get('lesson'));
            b.putAll(new Map<String, Object>{ 'version' => q.get('version'), 'lesson' => 'ZZ gone' });
            staff('prompts/save', b, 400);
            b.put('lesson', null);
            System.assertEquals(null, staff('prompts/save', b, 200).get('lesson'));
        }
        Test.stopTest();
    }

    @IsTest static void oneWeekCanBeReadAlone() {
        Id ann = who('Class');
        saved(entry(ann, 'class', 3, 'Note', 'third', true));
        saved(entry(ann, 'class', 4, 'Note', 'fourth', true));
        saved(entry(ann, 'class', 4, 'Thought', 'a thought', true));
        saved(entry(who('Dogs'), 'dogs', 0, 'Note', 'dog note', true));
        Test.startTest();
        System.runAs(classStaff()) {
            System.assertEquals(new Set<Object>{ 'fourth' }, texts(look('notes/class/4', 200), 'notes'));
            System.assertEquals(new Set<Object>{ 'a thought' }, texts(look('said/class/4', 200), 'said'));
            System.assertEquals(0, rows(look('said/class/3', 200), 'said').size());
            for (String other : new List<String>{ 'notes/dogs/0', 'said/dogs/0' }) look(other, 403);
            for (String bad : new List<String>{ 'notes/class', 'notes/class/8', 'notes/class/x', 'notes/cats/1', 'notes/class/3/4' }) look(bad, 400);
        }
        System.runAs(admin()) {
            Map<String, Object> d = look('notes/dogs/0', 200);
            System.assertEquals(new Set<Object>{ 'dog note' }, texts(d, 'notes'));
            System.assertEquals(2, rows(d, 'sides').size(), 'the page still offers both sides');
            WCF_AppWorkbook.SAID_MAX = 1;
            saved(entry(ann, 'class', 3, 'Note', 'third again', true));
            System.assertEquals(new Map<String, Object>{ 'class' => 1 }, look('notes/class/3', 200).get('missing'), 'counts that week only');
        }
        Test.stopTest();
    }
}
