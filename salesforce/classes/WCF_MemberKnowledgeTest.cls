@IsTest
private class WCF_MemberKnowledgeTest {
    static final String WHY = 'because the workbook says so';

    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Lee', LastName = 'CheckOne', Email = 'zz.check.one@example.com'),
            new Contact(FirstName = 'Mo', LastName = 'CheckTwo', Email = 'zz.check.two@example.com'),
            new Contact(FirstName = 'Ned', LastName = 'CheckNone', Email = 'zz.check.none@example.com'),
            new Contact(FirstName = 'Oz', LastName = 'CheckGone', Email = 'zz.check.gone@example.com')
        };
        // Week 1 and 2 have met, week 3 is next week.
        Cohort__c c = cohort('Checks Test Cohort', 'Active', WCF_MemberKnowledge.todayEt().addDays(-8));
        insert c;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = who('CheckOne'), Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('CheckTwo'), Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who('CheckGone'), Cohort__c = c.Id, Status__c = 'Withdrawn')
        };
        List<WCF_Training_Module__c> ms = new List<WCF_Training_Module__c>{
            week(1, true), week(2, true), week(3, true), week(4, false), week(5, true),
            // A handler training module with the same number must never be mistaken for a week.
            new WCF_Training_Module__c(Name = 'Module 1', Number__c = 1, Title__c = 'Communication', Pass_Mark__c = 80, Active__c = true)
        };
        insert ms;
        List<WCF_Quiz_Question__c> qs = new List<WCF_Quiz_Question__c>{
            mc(ms[0], 1, 'B'), mc(ms[0], 2, 'C'),
            new WCF_Quiz_Question__c(Module__c = ms[0].Id, Number__c = 3, Type__c = WCF_Training.TF, Stem__c = 'True or false?',
                Choice_A__c = 'True', Choice_B__c = 'False', Answer__c = 'A', Points__c = 1, Explanation__c = WHY, Active__c = true),
            mc(ms[1], 1, 'A'), mc(ms[2], 1, 'D'), mc(ms[3], 1, 'A'),
            // Retired and written questions are never part of a weekly check.
            new WCF_Quiz_Question__c(Module__c = ms[0].Id, Number__c = 4, Type__c = WCF_Training.MC, Stem__c = 'Retired', Choice_A__c = 'x',
                Choice_B__c = 'y', Answer__c = 'A', Points__c = 1, Active__c = false),
            new WCF_Quiz_Question__c(Module__c = ms[1].Id, Number__c = 2, Type__c = WCF_Training.WRITTEN, Stem__c = 'Explain.', Points__c = 2, Active__c = true),
            mc(ms[5], 1, 'A')
            // Week 5 has no questions, so it isn't offered.
        };
        insert qs;
    }

    static Cohort__c cohort(String name, String status, Date first) {
        Cohort__c c = new Cohort__c(Name = name, Status__c = status, Start_Date__c = first, Capacity__c = 12);
        c.Session_1_Date__c = first; c.Session_2_Date__c = first.addDays(7); c.Session_3_Date__c = first.addDays(14);
        c.Session_4_Date__c = first.addDays(21); c.Session_5_Date__c = first.addDays(28); c.Session_6_Date__c = first.addDays(35);
        c.Session_7_Date__c = first.addDays(42);
        return c;
    }
    static WCF_Training_Module__c week(Integer n, Boolean active) {
        return new WCF_Training_Module__c(Name = 'Resiliency Week ' + n, Course__c = WCF_MemberKnowledge.COURSE, Number__c = n,
            Title__c = 'Week ' + n, Pass_Mark__c = 0, Active__c = active);
    }
    static WCF_Quiz_Question__c mc(WCF_Training_Module__c m, Integer n, String right) {
        return new WCF_Quiz_Question__c(Module__c = m.Id, Number__c = n, Type__c = WCF_Training.MC, Stem__c = 'Question ' + n,
            Choice_A__c = 'Alpha', Choice_B__c = 'Bravo', Choice_C__c = 'Charlie', Choice_D__c = 'Delta', Answer__c = right, Points__c = 1,
            Explanation__c = WHY, Active__c = true);
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static Program_Enrollment__c enrollment(String last) {
        return [SELECT Id, Knowledge_Checks_Done__c, Cohort__c FROM Program_Enrollment__c WHERE Contact__r.LastName = :last LIMIT 1];
    }

    static Map<String, Object> answer(Integer expect) {
        RestResponse res = RestContext.response;
        System.assertEquals(expect, res.statusCode, res.responseBody == null ? '' : res.responseBody.toString());
        return (Map<String, Object>) JSON.deserializeUntyped(res.responseBody.toString());
    }
    static Map<String, Object> get(String path, Map<String, String> params, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfknowledge/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberKnowledge.doGet();
        return answer(expect);
    }
    static Map<String, Object> post(Map<String, Object> body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfknowledge/v1/check';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberKnowledge.doPost();
        return answer(expect);
    }
    static Map<String, Object> checks(Id cid) { return get('checks', new Map<String, String>{ 'contact' => cid }, 200); }
    static Map<String, Object> weekOf(Id cid, Integer w, Integer expect) {
        return get('check', new Map<String, String>{ 'contact' => cid, 'week' => String.valueOf(w) }, expect);
    }
    static Map<String, Object> send(Id cid, Integer w, Map<String, Object> answers, Integer expect) {
        return post(new Map<String, Object>{ 'contact' => cid, 'week' => w, 'answers' => answers }, expect);
    }
    static Map<String, Object> m(Object o) { return (Map<String, Object>) o; }
    static List<Object> l(Object o) { return (List<Object>) o; }

    @IsTest static void listsTheWeeksOnOfferAndWhichAreOpen() {
        Map<String, Object> a = checks(who('CheckOne'));
        System.assertEquals(who('CheckOne'), a.get('contactId'));
        System.assertEquals(true, a.get('inClass'));
        System.assertEquals(false, a.get('required'));
        System.assertEquals(false, a.get('finished'));
        System.assertEquals(0, a.get('done'));
        System.assertEquals(3, a.get('total'), 'week 4 is inactive and week 5 has no questions');
        List<Object> ws = l(a.get('weeks'));
        System.assertEquals(3, ws.size());
        System.assertEquals(1, m(ws[0]).get('week'));
        System.assertEquals(true, m(ws[0]).get('open'));
        System.assertEquals(3, m(ws[0]).get('questions'), 'retired and written questions are left out');
        System.assertEquals(true, m(ws[1]).get('open'));
        System.assertEquals(false, m(ws[2]).get('open'), 'week 3 meets next week');
        System.assertEquals(String.valueOf(WCF_MemberKnowledge.todayEt().addDays(6)), m(ws[2]).get('opensOn'));
        System.assertEquals(null, m(ws[0]).get('last'));
    }

    @IsTest static void noClassNoChecks() {
        for (String last : new List<String>{ 'CheckNone', 'CheckGone' }) {
            Map<String, Object> a = checks(who(last));
            System.assertEquals(false, a.get('inClass'), last);
            System.assertEquals(0, l(a.get('weeks')).size(), last);
            weekOf(who(last), 1, 404);
            send(who(last), 1, new Map<String, Object>{ '1' => 'B', '2' => 'C', '3' => 'A' }, 404);
        }
    }

    @IsTest static void aWeekShowsQuestionsButNeverTheAnswersBeforeATry() {
        Map<String, Object> a = weekOf(who('CheckOne'), 1, 200);
        System.assertEquals(3, a.get('questions'));
        List<Object> qs = l(a.get('quiz'));
        System.assertEquals(3, qs.size());
        System.assertEquals('mc', m(qs[0]).get('type'));
        System.assertEquals(4, l(m(qs[0]).get('choices')).size());
        System.assertEquals('tf', m(qs[2]).get('type'));
        System.assertEquals(2, l(m(qs[2]).get('choices')).size());
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains(WHY), 'no explanation before a try');
        System.assert(!raw.contains('"right"'), 'no right answer before a try');
        // Not open yet: the week shows, without its questions. Not offered: not found.
        System.assertEquals(0, l(weekOf(who('CheckOne'), 3, 200).get('quiz')).size());
        weekOf(who('CheckOne'), 4, 404);
        weekOf(who('CheckOne'), 5, 404);
    }

    @IsTest static void anyScoreCountsAsDoneAndShowsEveryAnswerAndWhy() {
        Id one = who('CheckOne');
        Map<String, Object> a = send(one, 1, new Map<String, Object>{ '1' => 'B', '2' => 'A', '3' => 'a' }, 200);
        Map<String, Object> t = m(a.get('try'));
        System.assertEquals(2, t.get('right'));
        System.assertEquals(3, t.get('total'));
        List<Object> review = l(t.get('review'));
        System.assertEquals(true, m(review[0]).get('correct'));
        System.assertEquals(false, m(review[1]).get('correct'));
        System.assertEquals('A', m(review[1]).get('yours'));
        System.assertEquals('C', m(review[1]).get('right'));
        System.assertEquals(WHY, m(review[1]).get('why'));
        System.assertEquals(1, a.get('done'));
        System.assertEquals(3, a.get('total'));

        WCF_Quiz_Attempt__c saved = [SELECT Status__c, Enrollment__c, Points_Needed__c, Contact__c FROM WCF_Quiz_Attempt__c];
        System.assertEquals(WCF_MemberKnowledge.DONE, saved.Status__c);
        System.assertEquals(enrollment('CheckOne').Id, saved.Enrollment__c);
        System.assertEquals(0, saved.Points_Needed__c);
        System.assertEquals(1, enrollment('CheckOne').Knowledge_Checks_Done__c);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Module_Progress__c], 'weekly checks never touch handler training progress');

        // Another go is fine, and is the one they see; done stays one week.
        a = send(one, 1, new Map<String, Object>{ '1' => 'B', '2' => 'C', '3' => 'A' }, 200);
        System.assertEquals(3, m(a.get('try')).get('right'));
        System.assertEquals(1, a.get('done'));
        Map<String, Object> w = weekOf(one, 1, 200);
        System.assertEquals(3, m(w.get('last')).get('right'));
        System.assertEquals(true, w.get('done'));
        System.assertEquals(1, checks(one).get('done'));
    }

    @IsTest static void eachPersonSeesOnlyTheirOwnTries() {
        send(who('CheckOne'), 1, new Map<String, Object>{ '1' => 'B', '2' => 'C', '3' => 'A' }, 200);
        Map<String, Object> two = checks(who('CheckTwo'));
        System.assertEquals(0, two.get('done'));
        System.assertEquals(null, m(l(two.get('weeks'))[0]).get('last'));
        System.assertEquals(null, weekOf(who('CheckTwo'), 1, 200).get('last'));
    }

    @IsTest static void refusesWhatItCannotTake() {
        Id one = who('CheckOne');
        send(one, 3, new Map<String, Object>{ '1' => 'D' }, 409);                                     // not open yet
        System.assertEquals('incomplete', send(one, 1, new Map<String, Object>{ '1' => 'B' }, 400).get('error'));
        System.assertEquals('bad_answer', send(one, 1, new Map<String, Object>{ '1' => 'E', '2' => 'C', '3' => 'A' }, 400).get('error'));
        System.assertEquals('bad_answer', send(one, 1, new Map<String, Object>{ '1' => 'C', '2' => 'C', '3' => 'C' }, 400).get('error'), 'true or false offers A and B only');
        System.assertEquals('changed', send(one, 1, new Map<String, Object>{ '1' => 'B', '2' => 'C', '3' => 'A', '4' => 'A' }, 409).get('error'));
        send(one, 0, new Map<String, Object>{ '1' => 'A' }, 400);
        send(one, 8, new Map<String, Object>{ '1' => 'A' }, 400);
        post(new Map<String, Object>{ 'contact' => one, 'week' => '1', 'answers' => new Map<String, Object>() }, 400);
        post(new Map<String, Object>{ 'contact' => 'nope', 'week' => 1, 'answers' => new Map<String, Object>() }, 400);
        get('checks', new Map<String, String>{ 'contact' => one, 'week' => '1' }, 400);
        get('check', new Map<String, String>{ 'contact' => one, 'week' => '12' }, 400);
        get('check', new Map<String, String>{ 'contact' => one }, 400);
        get('checks', new Map<String, String>{ 'contact' => [SELECT Id FROM Cohort__c LIMIT 1].Id }, 400);
        get('elsewhere', new Map<String, String>{ 'contact' => one }, 404);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Quiz_Attempt__c]);
    }

    @IsTest static void aFinishedClassHasEveryWeekOpen() {
        Cohort__c c = [SELECT Id FROM Cohort__c LIMIT 1];
        c.Status__c = 'Completed';
        update c;
        for (Object w : l(checks(who('CheckOne')).get('weeks'))) System.assertEquals(true, m(w).get('open'));
        send(who('CheckOne'), 3, new Map<String, Object>{ '1' => 'D' }, 200);
    }

    @IsTest static void certificatesWaitOnlyWhereTheClassRequiresTheChecks() {
        Program_Enrollment__c one = enrollment('CheckOne'), two = enrollment('CheckTwo');
        Set<Id> both = new Set<Id>{ one.Id, two.Id };
        System.assertEquals(0, WCF_MemberKnowledge.held(both).size(), 'a class without the box ticked holds nobody');

        Cohort__c c = [SELECT Id FROM Cohort__c LIMIT 1];
        c.Knowledge_Checks_Required__c = true;
        c.Status__c = 'Completed';
        update c;
        System.assertEquals(true, checks(who('CheckOne')).get('required'));
        System.assertEquals(both, WCF_MemberKnowledge.held(both));

        Id cid = who('CheckOne');
        send(cid, 1, new Map<String, Object>{ '1' => 'A', '2' => 'A', '3' => 'B' }, 200);   // every answer wrong still counts
        send(cid, 2, new Map<String, Object>{ '1' => 'B' }, 200);
        System.assertEquals(both, WCF_MemberKnowledge.held(both), 'two of three is not done');
        Map<String, Object> last = send(cid, 3, new Map<String, Object>{ '1' => 'D' }, 200);
        System.assertEquals(3, last.get('done'));
        System.assertEquals(true, last.get('required'));
        System.assertEquals(new Set<Id>{ two.Id }, WCF_MemberKnowledge.held(both));
        System.assertEquals(3, enrollment('CheckOne').Knowledge_Checks_Done__c);
        System.assertEquals(0, WCF_MemberKnowledge.held(new Set<Id>()).size());
        System.assertEquals(0, WCF_MemberKnowledge.held(null).size());
    }
}
