/** Staff side of the weekly checks: who may, what each change does, and that past tries never move. */
@IsTest
private class WCF_AppWeeklyChecksTest {
    static final String WHY = 'Because it builds with practice.';

    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Lee', LastName = 'StaffOne', Email = 'zz.staffcheck.one@example.com'),
            new Contact(FirstName = 'Mo', LastName = 'StaffTwo', Email = 'zz.staffcheck.two@example.com'),
            new Contact(FirstName = 'Oz', LastName = 'StaffGone', Email = 'zz.staffcheck.gone@example.com')
        };
        Date first = WCF_MemberKnowledge.todayEt().addDays(-8);
        Cohort__c c = new Cohort__c(Name = 'Staff Checks Cohort', Status__c = 'Active', Start_Date__c = first, Capacity__c = 12,
            Session_1_Date__c = first, Session_2_Date__c = first.addDays(7), Knowledge_Checks_Required__c = true);
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = who('StaffOne'), Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('StaffTwo'), Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('StaffGone'), Cohort__c = c.Id, Status__c = 'Withdrawn')
        };
        // The org may already hold the real weeks: set them aside, so these are the only ones.
        List<WCF_Training_Module__c> real = [SELECT Id FROM WCF_Training_Module__c WHERE Course__c = :WCF_MemberKnowledge.COURSE];
        for (WCF_Training_Module__c m : real) { m.Course__c = 'Handler Training'; m.Active__c = false; m.Key__c = null; }
        update real;
        List<WCF_Quiz_Question__c> old = [SELECT Id FROM WCF_Quiz_Question__c WHERE Key__c LIKE 'R%'];
        for (WCF_Quiz_Question__c q : old) q.Key__c = null;
        update old;

        WCF_Training_Module__c one = week(1, true), two = week(2, false);
        WCF_Training_Module__c handler = new WCF_Training_Module__c(Name = 'Module 1', Number__c = 1, Title__c = 'Communication', Pass_Mark__c = 80, Active__c = true);
        insert new List<WCF_Training_Module__c>{ one, two, handler };
        insert new List<WCF_Quiz_Question__c>{ mc(one, 1, 'B'), mc(one, 2, 'C'), mc(handler, 1, 'A') };
    }

    static WCF_Training_Module__c week(Integer n, Boolean active) {
        return new WCF_Training_Module__c(Name = 'Resiliency Week ' + n, Course__c = WCF_MemberKnowledge.COURSE, Number__c = n,
            Title__c = 'Week ' + n, Pass_Mark__c = 0, Active__c = active);
    }
    static WCF_Quiz_Question__c mc(WCF_Training_Module__c m, Integer n, String right) {
        return new WCF_Quiz_Question__c(Module__c = m.Id, Number__c = n, Type__c = WCF_Training.MC, Stem__c = 'Question ' + n,
            Choice_A__c = 'Alpha', Choice_B__c = 'Bravo', Choice_C__c = 'Charlie', Answer__c = right, Points__c = 1,
            Explanation__c = WHY, Active__c = true);
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Id cohort() { return [SELECT Id FROM Cohort__c WHERE Name = 'Staff Checks Cohort' LIMIT 1].Id; }
    static Id enrollment(String last) { return [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = :last LIMIT 1].Id; }
    static User editor() { return WCF_AppTestRoles.staff('checks', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Weekly_Checks_Staff' }); }

    static Map<String, Object> answer(Integer expect) {
        RestResponse res = RestContext.response;
        System.assertEquals(expect, res.statusCode, res.responseBody.toString());
        return m(JSON.deserializeUntyped(res.responseBody.toString()));
    }
    static Map<String, Object> get(String path, Map<String, String> params, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfweeklychecks/v1/' + path;
        req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppWeeklyChecks.doGet();
        return answer(expect);
    }
    static Map<String, Object> post(String path, Map<String, Object> body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfweeklychecks/v1/' + path;
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppWeeklyChecks.doPost();
        return answer(expect);
    }
    static void refused(String path, Map<String, Object> body, Integer status, String code) {
        System.assertEquals(code, post(path, body, status).get('error'), path + ' ' + JSON.serialize(body));
    }
    static Map<String, Object> m(Object o) { return (Map<String, Object>) o; }
    static List<Object> l(Object o) { return (List<Object>) o; }
    static Map<String, Object> weekNow(Integer w) { return m(l(get('questions', new Map<String, String>(), 200).get('weeks'))[w - 1]); }
    static Map<String, Object> question(Integer w, Integer i) { return m(l(weekNow(w).get('questions'))[i]); }
    static Map<String, Object> draft(Integer w, String stem) {
        return new Map<String, Object>{ 'week' => w, 'type' => 'mc', 'stem' => stem, 'choices' => new List<Object>{ 'One', 'Two', 'Three' }, 'right' => 'B', 'why' => WHY };
    }
    static Map<String, Object> change(Map<String, Object> q, Map<String, Object> d) {
        d.put('id', q.get('id'));
        d.put('version', q.get('version'));
        return d;
    }
    /** A try as the member service user sends it: through the member class. */
    static Integer send(String last, Integer w, String version, Map<String, Object> answers) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfknowledge/v1/check';
        req.requestBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{ 'contact' => who(last), 'week' => w, 'version' => version, 'answers' => answers }));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberKnowledge.doPost();
        return RestContext.response.statusCode;
    }
    static Map<String, Object> member(String last, Integer w) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfknowledge/v1/check';
        req.params.putAll(new Map<String, String>{ 'contact' => who(last), 'week' => String.valueOf(w) });
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberKnowledge.doGet();
        return answer(200);
    }

    @IsTest static void staffWithNeitherTheRoleNorAdminGetNothing() {
        User plain = WCF_AppTestRoles.account('nochecks', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Training_Staff' });
        String cid = cohort();
        System.runAs(plain) {
            get('questions', new Map<String, String>(), 403);
            get('scores', new Map<String, String>{ 'cohort' => cid }, 403);
            refused('save', draft(1, 'No'), 403, 'forbidden');
            refused('approve', new Map<String, Object>{ 'week' => 1, 'version' => 'x' }, 403, 'forbidden');
            refused('hide', new Map<String, Object>{ 'week' => 1 }, 403, 'forbidden');
            System.assertEquals(null, WCF_AppWeeklyChecks.toApprove(), 'and My work never mentions it');
        }
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Quiz_Question__c WHERE Module__r.Course__c = :WCF_MemberKnowledge.COURSE]);
    }

    @IsTest static void anyAdminApprovesAWeekButSeesNoScoresAndChangesNoQuestion() {
        User admin = WCF_AppTestRoles.staff('anyadmin', new List<String>{ WCF_AppTestRoles.APP });
        User superAdmin = WCF_AppTestRoles.account('superonly', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        String cid = cohort(), pe = enrollment('StaffOne');
        System.runAs(editor()) { System.assertEquals(true, get('questions', new Map<String, String>(), 200).get('editor')); }
        for (User u : new List<User>{ admin, superAdmin }) System.runAs(u) {
            System.assertEquals(false, get('questions', new Map<String, String>(), 200).get('editor'));
            Map<String, Object> q = question(1, 0), ref = new Map<String, Object>{ 'id' => q.get('id'), 'version' => q.get('version') };
            refused('approve', new Map<String, Object>{ 'week' => 1, 'version' => 'an older reading' }, 409, 'changed');
            Map<String, Object> w = m(post('approve', new Map<String, Object>{ 'week' => 1, 'version' => weekNow(1).get('version') }, 200).get('week'));
            System.assertEquals(u.FirstName + ' ' + u.LastName, w.get('approvedBy'));
            System.assertEquals(false, m(post('hide', new Map<String, Object>{ 'week' => 1 }, 200).get('week')).get('shown'));

            get('scores', new Map<String, String>{ 'cohort' => cid }, 403);
            get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '1' }, 403);
            refused('save', draft(1, 'No'), 403, 'forbidden');
            refused('save', change(q, draft(1, 'No')), 403, 'forbidden');
            refused('remove', ref, 403, 'forbidden');
            refused('restore', ref, 403, 'forbidden');
        }
    }

    @IsTest static void myWorkCountsWeeksNobodyHasApprovedAsTheyRead() {
        System.runAs(editor()) {
            System.assertEquals(1, WCF_AppWeeklyChecks.toApprove(), 'week two has no questions yet, so nothing to approve');
            post('approve', new Map<String, Object>{ 'week' => 1, 'version' => weekNow(1).get('version') }, 200);
            System.assertEquals(0, WCF_AppWeeklyChecks.toApprove());
            post('save', change(question(1, 0), draft(1, 'Reworded')), 200);
            System.assertEquals(1, WCF_AppWeeklyChecks.toApprove(), 'changed since');
            post('hide', new Map<String, Object>{ 'week' => 1 }, 200);
            System.assertEquals(0, WCF_AppWeeklyChecks.toApprove(), 'hidden on purpose');
        }
    }

    @IsTest static void readsAddsChangesRemovesAndPutsBack() {
        System.runAs(editor()) {
            Map<String, Object> w = weekNow(1);
            System.assertEquals(2, l(w.get('questions')).size(), 'handler training never shows');
            System.assertEquals('B', m(l(w.get('questions'))[0]).get('right'));
            System.assertEquals(null, w.get('approvedAt'));

            // Add: the next number, at the end.
            w = m(post('save', draft(1, 'New one'), 200).get('week'));
            Map<String, Object> added = m(l(w.get('questions'))[2]);
            System.assertEquals(3, added.get('n'));
            System.assertEquals('R1-3', [SELECT Key__c FROM WCF_Quiz_Question__c WHERE Id = :(String) added.get('id')].Key__c);

            // Change it into a true or false question: the old choices go.
            Map<String, Object> d = new Map<String, Object>{ 'type' => 'tf', 'stem' => 'True?', 'choices' => new List<Object>(), 'right' => 'a', 'why' => WHY };
            w = m(post('save', change(added, d), 200).get('week'));
            Map<String, Object> changed = m(l(w.get('questions'))[2]);
            System.assertEquals('tf', changed.get('type'));
            System.assertEquals('A', changed.get('right'));
            System.assertEquals('True', m(l(changed.get('choices'))[0]).get('text'));
            // The same form again, from someone still looking at the old words, is refused.
            refused('save', change(added, d), 409, 'changed');

            // Remove, then put back: same number, nothing deleted.
            w = m(post('remove', new Map<String, Object>{ 'id' => changed.get('id'), 'version' => changed.get('version') }, 200).get('week'));
            System.assertEquals(2, l(w.get('questions')).size());
            System.assertEquals(1, l(w.get('removed')).size());
            refused('save', change(changed, d), 409, 'changed');   // a removed question is put back before it is changed
            w = m(post('restore', new Map<String, Object>{ 'id' => changed.get('id'), 'version' => changed.get('version') }, 200).get('week'));
            System.assertEquals(3, m(l(w.get('questions'))[2]).get('n'));

            // A number is never used twice, even when its question is removed.
            post('remove', new Map<String, Object>{ 'id' => changed.get('id'), 'version' => changed.get('version') }, 200);
            w = m(post('save', draft(1, 'After the removed one'), 200).get('week'));
            System.assertEquals(4, m(l(w.get('questions'))[2]).get('n'));
        }
    }

    @IsTest static void refusesAQuestionThatWouldNotWork() {
        String handlerQ = [SELECT Id FROM WCF_Quiz_Question__c WHERE Module__r.Title__c = 'Communication'].Id;
        System.runAs(editor()) {
            for (Map<String, Object> bad : new List<Map<String, Object>>{
                new Map<String, Object>{ 'stem' => ' ' }, new Map<String, Object>{ 'why' => null }, new Map<String, Object>{ 'type' => 'written' },
                new Map<String, Object>{ 'choices' => new List<Object>{ 'One' } }, new Map<String, Object>{ 'choices' => new List<Object>{ 'One', 'one ' } },
                new Map<String, Object>{ 'choices' => new List<Object>{ '1', '2', '3', '4', '5' } }, new Map<String, Object>{ 'choices' => 'One' },
                new Map<String, Object>{ 'choices' => new List<Object>{ 'One', '' } }, new Map<String, Object>{ 'right' => 'D' }, new Map<String, Object>{ 'right' => 'BC' },
                new Map<String, Object>{ 'stem' => 'x'.repeat(1001) }, new Map<String, Object>{ 'type' => 'tf' } }) {
                Map<String, Object> d = draft(1, 'Fine');
                d.putAll(bad);
                refused('save', d, 400, 'bad_question');
            }
            refused('save', draft(8, 'No such week'), 400, 'bad_request');
            refused('save', draft(3, 'Not set up'), 404, 'not_found');
            // Handler training questions can't be reached from here.
            Map<String, Object> d = draft(1, 'Fine');
            d.put('id', handlerQ);
            d.put('version', 'x');
            refused('save', d, 404, 'not_found');
            refused('remove', new Map<String, Object>{ 'id' => handlerQ, 'version' => 'x' }, 404, 'not_found');
            refused('elsewhere', new Map<String, Object>(), 404, 'not_found');
            for (Integer i = 0; i < 8; i++) post('save', draft(1, 'More ' + i), 200);
            refused('save', draft(1, 'One too many'), 409, 'full');
        }
    }

    @IsTest static void approvingShowsTheWeekAndALaterChangeIsFlagged() {
        System.runAs(editor()) {
            refused('approve', new Map<String, Object>{ 'week' => 2, 'version' => weekNow(2).get('version') }, 409, 'no_questions');
            post('save', draft(2, 'First for week two'), 200);
            System.assertEquals(false, weekNow(2).get('shown'), 'adding a question never shows a hidden week');
            String seen = (String) weekNow(2).get('version');
            post('save', draft(2, 'Added by someone else'), 200);
            refused('approve', new Map<String, Object>{ 'week' => 2, 'version' => seen }, 409, 'changed');

            Map<String, Object> w = m(post('approve', new Map<String, Object>{ 'week' => 2, 'version' => weekNow(2).get('version') }, 200).get('week'));
            System.assertEquals(true, w.get('shown'));
            System.assertEquals(false, w.get('changed'));
            System.assertEquals('Zz ZZTEST checks', w.get('approvedBy'));

            // Saving the same words is not a change; new words are.
            Map<String, Object> q = question(2, 0);
            w = m(post('save', change(q, draft(2, 'First for week two')), 200).get('week'));
            System.assertEquals(false, w.get('changed'));
            w = m(post('save', change(q, draft(2, 'FIRST for week two')), 200).get('week'));
            System.assertEquals(true, w.get('changed'));
            System.assertEquals(true, w.get('shown'));

            w = m(post('hide', new Map<String, Object>{ 'week' => 2 }, 200).get('week'));
            System.assertEquals(false, w.get('shown'));

            // A week on show keeps at least one question.
            Map<String, Object> a = question(1, 0), b = question(1, 1);
            post('remove', new Map<String, Object>{ 'id' => a.get('id'), 'version' => a.get('version') }, 200);
            refused('remove', new Map<String, Object>{ 'id' => b.get('id'), 'version' => b.get('version') }, 409, 'last_question');
        }
    }

    @IsTest static void aPastTryKeepsTheQuestionsItWasAsked() {
        String version = (String) member('StaffOne', 1).get('version');
        System.assertEquals(200, send('StaffOne', 1, version, new Map<String, Object>{ '1' => 'B', '2' => 'A' }));
        String cid = cohort(), pe = enrollment('StaffOne');
        System.runAs(editor()) {
            // The right answer to question 1 changes, and question 2 goes.
            Map<String, Object> one = question(1, 0), two = question(1, 1), d = draft(1, 'Reworded');
            d.put('right', 'C');
            post('save', change(one, d), 200);
            post('remove', new Map<String, Object>{ 'id' => two.get('id'), 'version' => two.get('version') }, 200);

            Map<String, Object> t = m(l(get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '1' }, 200).get('tries'))[0]);
            System.assertEquals(1, t.get('right'));
            System.assertEquals(2, t.get('total'));
            System.assertEquals(2, l(t.get('review')).size());
            System.assertEquals('Question 1', m(l(t.get('review'))[0]).get('stem'));
            System.assertEquals(true, m(l(t.get('review'))[0]).get('correct'));

            Map<String, Object> c = m(get('scores', new Map<String, String>{ 'cohort' => cid }, 200).get('picked'));
            System.assertEquals(1, m(m(l(m(l(c.get('people'))[0]).get('marks'))[0]).get('last')).get('right'));
        }
        // The member sees their own past try the same way, and it still counts as done.
        Map<String, Object> w = member('StaffOne', 1);
        System.assertEquals(true, w.get('done'));
        System.assertEquals('Question 2', m(l(m(w.get('last')).get('review'))[1]).get('stem'));
        System.assertEquals(1, l(w.get('quiz')).size());
        // Answers from a page opened before the change are refused, not marked against other words.
        System.assertEquals(409, send('StaffTwo', 1, version, new Map<String, Object>{ '1' => 'B' }));
        System.assertEquals(200, send('StaffTwo', 1, (String) w.get('version'), new Map<String, Object>{ '1' => 'C' }));
    }

    @IsTest static void showsAClassAndEachPersonsScores() {
        send('StaffOne', 1, null, new Map<String, Object>{ '1' => 'A', '2' => 'A' });
        send('StaffOne', 1, null, new Map<String, Object>{ '1' => 'B', '2' => 'C' });
        String cid = cohort(), pe = enrollment('StaffOne'), gone = enrollment('StaffGone');
        System.runAs(editor()) {
            Map<String, Object> a = get('scores', new Map<String, String>{ 'cohort' => cid }, 200);
            System.assertEquals(true, l(a.get('classes')).size() >= 1);
            Map<String, Object> c = m(a.get('picked'));
            System.assertEquals('Staff Checks Cohort', c.get('name'));
            System.assertEquals(true, c.get('required'));
            System.assertEquals(2, l(c.get('weeks')).size());
            System.assertEquals(2, l(c.get('people')).size(), 'a withdrawn person is left out');
            Map<String, Object> one = m(l(c.get('people'))[0]);
            Map<String, Object> mark = m(l(one.get('marks'))[0]);
            System.assertEquals(2, mark.get('tries'));
            System.assertEquals(2, m(mark.get('last')).get('total'));
            System.assertEquals(0, l(m(l(c.get('people'))[1]).get('marks')).size());
            System.assertEquals(2, l(get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '1' }, 200).get('tries')).size());
            System.assertEquals(0, l(get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '2' }, 200).get('tries')).size());
            get('tries', new Map<String, String>{ 'enrollment' => gone, 'week' => '1' }, 404);
            get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '9' }, 400);
            get('tries', new Map<String, String>{ 'enrollment' => cid, 'week' => '1' }, 400);
            get('scores', new Map<String, String>{ 'cohort' => pe }, 400);
            get('elsewhere', new Map<String, String>(), 404);
        }
    }

    @IsTest static void nobodySeesTheirOwnScores() {
        send('StaffOne', 1, null, new Map<String, Object>{ '1' => 'B', '2' => 'C' });
        User u = editor();
        update new Contact(Id = who('StaffOne'), WCF_Staff_User__c = u.Id);
        String cid = cohort(), pe = enrollment('StaffOne');
        System.runAs(u) {
            Map<String, Object> one = m(l(m(get('scores', new Map<String, String>{ 'cohort' => cid }, 200).get('picked')).get('people'))[0]);
            System.assertEquals(true, one.get('own'));
            System.assertEquals(0, l(one.get('marks')).size());
            System.assertEquals('own_record', get('tries', new Map<String, String>{ 'enrollment' => pe, 'week' => '1' }, 403).get('error'));
        }
    }
}
