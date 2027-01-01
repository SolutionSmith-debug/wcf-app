@IsTest
private class WCF_MemberTrainingTest {
    static final String KEY_SECRET = 'marking guide for trainers only';
    static final String WHY = 'because the module says so';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Hana', LastName = 'TrainOne', Email = 'zz.train.one@example.com'),
            new Contact(FirstName = 'Ivo', LastName = 'TrainTwo', Email = 'zz.train.two@example.com'),
            new Contact(FirstName = 'Jo', LastName = 'TrainNone', Email = 'zz.train.none@example.com'),
            new Contact(FirstName = 'Kit', LastName = 'TrainEnded', Email = 'zz.train.ended@example.com')
        };
        insert cs;
        Dog__c d = new Dog__c(Name = 'ZZ Test Dog');
        insert d;
        insert new List<Placement__c>{
            new Placement__c(Dog__c = d.Id, Recipient__c = cs[0].Id, Placement_Status__c = 'Active'),
            new Placement__c(Dog__c = d.Id, Recipient__c = cs[1].Id, Placement_Status__c = 'Pending'),
            new Placement__c(Dog__c = d.Id, Recipient__c = cs[3].Id, Placement_Status__c = 'Ended')
        };
        List<WCF_Training_Module__c> ms = new List<WCF_Training_Module__c>{
            new WCF_Training_Module__c(Name = 'Module 0', Number__c = 0, Title__c = 'Safety', Summary__c = 'Safety first.', Pass_Mark__c = 100,
                Minutes__c = 30, Active__c = true, Ack_Text__c = 'I will keep my dog and others safe.', Ack_Version__c = 'v1'),
            new WCF_Training_Module__c(Name = 'Module 1', Number__c = 1, Title__c = 'Communication', Pass_Mark__c = 80, Unlock_After__c = 0, Active__c = true),
            new WCF_Training_Module__c(Name = 'Module 2', Number__c = 2, Title__c = 'Development', Pass_Mark__c = 80, Unlock_After__c = 1, Active__c = true),
            new WCF_Training_Module__c(Name = 'Module 5', Number__c = 5, Title__c = 'Patterns', Pass_Mark__c = 80, Unlock_After__c = 2, Active__c = true),
            new WCF_Training_Module__c(Name = 'Module 9', Number__c = 9, Title__c = 'Not yet', Pass_Mark__c = 80, Unlock_After__c = 0, Active__c = false)
        };
        insert ms;
        List<WCF_Quiz_Question__c> qs = new List<WCF_Quiz_Question__c>();
        // Module 0: 5 points, all needed.
        qs.add(mc(ms[0], 1, 'Heat', 'A'));
        qs.add(mc(ms[0], 2, 'Bleeding', 'D'));
        qs.add(new WCF_Quiz_Question__c(Module__c = ms[0].Id, Number__c = 3, Type__c = WCF_Training.TF, Section__c = 'Smoke', Stem__c = 'True?',
            Choice_A__c = 'True', Choice_B__c = 'False', Answer__c = 'A', Points__c = 1, Explanation__c = WHY, Rubric__c = KEY_SECRET, Active__c = true));
        qs.add(new WCF_Quiz_Question__c(Module__c = ms[0].Id, Number__c = 4, Type__c = WCF_Training.WRITTEN, Section__c = 'Four Signs', Stem__c = 'Name them.',
            Points__c = 2, Rubric__c = KEY_SECRET, Active__c = true));
        qs.add(new WCF_Quiz_Question__c(Module__c = ms[0].Id, Number__c = 5, Type__c = WCF_Training.MC, Stem__c = 'Retired', Choice_A__c = 'x',
            Choice_B__c = 'y', Answer__c = 'A', Points__c = 1, Active__c = false));
        // Module 1: 5 choice points, 80% = 4.
        for (Integer i = 1; i <= 5; i++) qs.add(mc(ms[1], i, 'Topic ' + Math.mod(i, 2), 'B'));
        qs.add(mc(ms[2], 1, 'Periods', 'C'));
        qs.add(mc(ms[3], 1, 'Drives', 'A'));
        insert qs;
    }

    static WCF_Quiz_Question__c mc(WCF_Training_Module__c m, Integer n, String section, String right) {
        return new WCF_Quiz_Question__c(Module__c = m.Id, Number__c = n, Type__c = WCF_Training.MC, Section__c = section, Stem__c = 'Question ' + n,
            Choice_A__c = 'Alpha', Choice_B__c = 'Bravo', Choice_C__c = 'Charlie', Choice_D__c = 'Delta', Answer__c = right, Points__c = 1,
            Explanation__c = WHY, Rubric__c = KEY_SECRET, Active__c = true);
    }

    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1].Id; }
    static WCF_Training_Module__c mod(Integer n) { return [SELECT Id, Number__c FROM WCF_Training_Module__c WHERE Number__c = :n AND Course__c != 'Resiliency' LIMIT 1]; }

    static Map<String, Object> answer(Integer expect) {
        RestResponse res = RestContext.response;
        System.assertEquals(expect, res.statusCode, res.responseBody == null ? '' : res.responseBody.toString());
        String raw = res.responseBody.toString();
        System.assert(!raw.contains(KEY_SECRET), 'the marking guide never leaves Salesforce');
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }
    static Map<String, Object> get(String path, Map<String, String> params, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcftraining/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberTraining.doGet();
        return answer(expect);
    }
    static Map<String, Object> post(String path, Map<String, Object> body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcftraining/v1/' + path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberTraining.doPost();
        return answer(expect);
    }
    static Map<String, Object> overview(Id cid) { return get('training', new Map<String, String>{ 'contact' => cid }, 200); }
    static Map<String, Object> view(Id cid, Integer n) { return get('module', new Map<String, String>{ 'contact' => cid, 'n' => String.valueOf(n) }, 200); }
    static Map<String, Object> card(Map<String, Object> o, Integer n) {
        for (Object x : (List<Object>) o.get('modules')) if (((Map<String, Object>) x).get('number') == n) return (Map<String, Object>) x;
        return null;
    }
    static Map<String, Object> submit(Id cid, Integer n, Map<String, Object> answers, Integer expect) {
        return post('quiz', new Map<String, Object>{ 'contact' => cid, 'n' => n, 'answers' => answers }, expect);
    }
    static Map<String, Object> m0Right() {
        return new Map<String, Object>{ '1' => 'A', '2' => 'd', '3' => 'A', '4' => 'Eats, drinks, urinates, defecates.' };
    }
    static void markWritten(Id cid, Integer points) {
        WCF_Quiz_Attempt__c t = [SELECT Id FROM WCF_Quiz_Attempt__c WHERE Contact__c = :cid AND Status__c = :WCF_Training.TO_MARK LIMIT 1];
        t.Written_1_Points__c = points;
        update t;
    }

    @IsTest static void passMarksRoundUp() {
        System.assertEquals(27, WCF_Training.needed(100, 27), 'Module 0 needs every point');
        System.assertEquals(18, WCF_Training.needed(80, 22));
        System.assertEquals(11, WCF_Training.needed(80, 13));
        System.assertEquals(14, WCF_Training.needed(80, 17));
        System.assertEquals(9, WCF_Training.needed(80, 11));
        System.assertEquals(5, WCF_Training.needed(null, 5), 'no pass mark means every point');
    }

    @IsTest static void onlyPeopleMatchedWithADogGetTraining() {
        System.assert(WCF_Training.isHandler(who('TrainOne')), 'Active placement');
        System.assert(WCF_Training.isHandler(who('TrainTwo')), 'Pending placement');
        System.assert(!WCF_Training.isHandler(who('TrainNone')), 'no placement');
        System.assert(!WCF_Training.isHandler(who('TrainEnded')), 'ended placement');
        Map<String, Object> none = overview(who('TrainNone'));
        System.assertEquals(false, none.get('handler'));
        System.assertEquals(0, ((List<Object>) none.get('modules')).size());
        get('module', new Map<String, String>{ 'contact' => who('TrainEnded'), 'n' => '0' }, 404);
        post('ack', new Map<String, Object>{ 'contact' => who('TrainNone'), 'n' => 0, 'name' => 'Jo None', 'version' => 'v1' }, 404);
        submit(who('TrainNone'), 0, m0Right(), 404);
    }

    /** Seth, Dec 31 2026: "Until they submit the application and get it approved, then the rest of the dog dropdown unlocks." */
    @IsTest static void anApprovedApplicationOpensTheLessons() {
        Id n = who('TrainNone');
        WCF_Program__c p = new WCF_Program__c(Contact__c = n, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Application Submitted');
        insert p;
        for (String stage : new List<String>{ 'Application Submitted', 'Interview', 'Board Review', 'Declined' }) {
            p.Service_Dog_Stage__c = stage;
            update p;
            System.assertEquals(false, overview(n).get('handler'), stage);
        }
        p.Service_Dog_Stage__c = WCF_Training.APPROVED;
        update p;
        Map<String, Object> o = overview(n);
        System.assertEquals(true, o.get('handler'));
        System.assertEquals('open', card(o, 0).get('state'));
        submit(n, 0, m0Right(), 200);
        System.assert(!WCF_Training.isHandler(n), 'what is about one dog still waits for the match');
        // Applying again later closes them until that one is approved.
        WCF_Program__c later = new WCF_Program__c(Contact__c = n, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Application Submitted');
        insert later;
        Test.setCreatedDate(later.Id, System.now().addDays(1));
        System.assertEquals(false, overview(n).get('handler'));
    }

    @IsTest static void modulesOpenInOrderAfterSafety() {
        Id a = who('TrainOne');
        Map<String, Object> o = overview(a);
        System.assertEquals(true, o.get('handler'));
        System.assertEquals(a, (Id) o.get('contactId'));
        System.assertEquals(4, ((List<Object>) o.get('modules')).size(), 'inactive modules are not offered');
        Map<String, Object> m0 = card(o, 0), m1 = card(o, 1);
        System.assertEquals('open', m0.get('state'));
        System.assertEquals(4, m0.get('questions'), 'retired questions are not counted');
        System.assertEquals(5, m0.get('points'));
        System.assertEquals(100, m0.get('passMark'));
        System.assertEquals(true, m0.get('ackNeeded'));
        System.assertEquals('locked', m1.get('state'));
        System.assertEquals(0, m1.get('lockedBy'));
        // A locked module shows what it covers, but no files, quiz or acknowledgment.
        Map<String, Object> v1 = view(a, 1);
        System.assertEquals(null, v1.get('quiz'));
        System.assertEquals(false, v1.get('canTry'));
        submit(a, 1, new Map<String, Object>{ '1' => 'B' }, 409);
        get('module', new Map<String, String>{ 'contact' => a, 'n' => '9' }, 404);
    }

    @IsTest static void lessonShowsOnlyOnceTheModuleIsOpen() {
        Id a = who('TrainOne');
        update new List<WCF_Training_Module__c>{
            new WCF_Training_Module__c(Id = mod(0).Id, Lesson__c = '{"v":1,"steps":[{"slide":1,"title":"Safety slide"}]}'),
            new WCF_Training_Module__c(Id = mod(1).Id, Lesson__c = '{"v":1,"steps":[{"slide":1,"title":"Later slide"}]}')
        };
        System.assert(((String) view(a, 0).get('lesson')).contains('Safety slide'));
        System.assertEquals(null, view(a, 1).get('lesson'), 'locked');
        System.assert(!JSON.serialize(overview(a)).contains('slide'), 'the list never carries the lessons');
        passSafety(a);
        System.assert(((String) view(a, 1).get('lesson')).contains('Later slide'));
        get('module', new Map<String, String>{ 'contact' => who('TrainNone'), 'n' => '0' }, 404);
    }

    @IsTest static void thePacketIsOfferedOnTheList() {
        Id a = who('TrainOne');
        System.assertEquals(null, overview(a).get('packet'));
        List<ContentVersion> vs = new List<ContentVersion>{
            new ContentVersion(Title = 'A chapter', PathOnClient = 'a.pdf', VersionData = Blob.valueOf('%PDF-1.4 a')),
            new ContentVersion(Title = 'Full training packet, all modules', PathOnClient = 'b.pdf', VersionData = Blob.valueOf('%PDF-1.4 b'))
        };
        insert vs;
        List<ContentDocumentLink> links = new List<ContentDocumentLink>();
        for (ContentVersion v : [SELECT ContentDocumentId FROM ContentVersion WHERE Id IN :vs])
            links.add(new ContentDocumentLink(ContentDocumentId = v.ContentDocumentId, LinkedEntityId = mod(0).Id));
        insert links;
        Map<String, Object> p = (Map<String, Object>) overview(a).get('packet');
        System.assertEquals(1, p.get('f'), 'its place in the file list');
        System.assertEquals('Full training packet, all modules', p.get('name'));
        System.assertEquals(null, overview(who('TrainNone')).get('packet'), 'handlers only');
    }

    @IsTest static void quizNeverCarriesTheAnswers() {
        Map<String, Object> v = view(who('TrainOne'), 0);
        System.assertEquals(true, v.get('canTry'));
        List<Object> qs = (List<Object>) ((Map<String, Object>) v.get('quiz')).get('questions');
        System.assertEquals(4, qs.size());
        for (Object x : qs) {
            Map<String, Object> q = (Map<String, Object>) x;
            System.assertEquals(null, q.get('answer'));
            System.assertEquals(null, q.get('right'));
            System.assertEquals(null, q.get('explanation'));
        }
        System.assertEquals('written', ((Map<String, Object>) qs[3]).get('type'));
        System.assertEquals(null, ((Map<String, Object>) qs[3]).get('choices'));
        System.assertEquals(2, ((List<Object>) ((Map<String, Object>) qs[2]).get('choices')).size(), 'true or false');
        System.assert(!JSON.serialize(v).contains(WHY), 'no explanations before passing');
        System.assertEquals('I will keep my dog and others safe.', v.get('ackText'));
        System.assertEquals(null, v.get('review'));
    }

    @IsTest static void answersAreChecked() {
        Id a = who('TrainOne');
        Map<String, Object> missing = m0Right();
        missing.remove('4');
        System.assertEquals('incomplete', submit(a, 0, missing, 400).get('error'));
        Map<String, Object> blank = m0Right();
        blank.put('4', '   ');
        System.assertEquals('incomplete', submit(a, 0, blank, 400).get('error'));
        Map<String, Object> bad = m0Right();
        bad.put('1', 'E');
        System.assertEquals('bad_answer', submit(a, 0, bad, 400).get('error'));
        Map<String, Object> tfC = m0Right();
        tfC.put('3', 'C');
        System.assertEquals('bad_answer', submit(a, 0, tfC, 400).get('error'));
        Map<String, Object> extra = m0Right();
        extra.put('5', 'A');
        System.assertEquals('bad_answer', submit(a, 0, extra, 400).get('error'), 'a retired question is not asked');
        Map<String, Object> long1 = m0Right();
        long1.put('4', 'x'.repeat(4001));
        System.assertEquals('bad_answer', submit(a, 0, long1, 400).get('error'));
        post('quiz', new Map<String, Object>{ 'contact' => a, 'n' => 0, 'answers' => 'A' }, 400);
        post('quiz', new Map<String, Object>{ 'contact' => a, 'n' => '0', 'answers' => m0Right() }, 400);
        post('quiz', new Map<String, Object>{ 'contact' => 'nope', 'n' => 0, 'answers' => m0Right() }, 400);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Quiz_Attempt__c]);
    }

    @IsTest static void safetyNeedsEveryPointAndTheSignature() {
        Id a = who('TrainOne');
        Map<String, Object> r = submit(a, 0, m0Right(), 200);
        System.assertEquals(a, (Id) r.get('contactId'));
        Map<String, Object> t = (Map<String, Object>) r.get('try');
        System.assertEquals('to-mark', t.get('status'), 'the written answer decides it');
        System.assertEquals(3, t.get('points'));
        System.assertEquals(5, t.get('possible'));
        System.assertEquals(5, t.get('needed'));
        System.assertEquals(1, t.get('written'));
        System.assertEquals('waiting', card(overview(a), 0).get('state'));
        System.assertEquals('not_open', submit(a, 0, m0Right(), 409).get('error'), 'no second try while one waits');

        markWritten(a, 2);
        WCF_Quiz_Attempt__c done = [SELECT Status__c, Points__c, Marked_At__c, Submitted_At__c, Marked_By__c FROM WCF_Quiz_Attempt__c WHERE Contact__c = :a];
        System.assertEquals(WCF_Training.PASSED, done.Status__c);
        System.assertEquals(5, done.Points__c);
        System.assertNotEquals(null, done.Marked_At__c);
        WCF_Module_Progress__c pr = [SELECT Passed_On__c, Key__c FROM WCF_Module_Progress__c WHERE Contact__c = :a];
        System.assertEquals(Date.valueOf(WCF_MemberTraining.signedDay(done.Submitted_At__c)), pr.Passed_On__c, 'the day in Florida');
        System.assertEquals(WCF_Training.progressKey(a, mod(0).Id), pr.Key__c);

        Test.startTest();   // a second allowance of queries: this test makes many requests
        // Passed, but not done until the acknowledgment is signed.
        Map<String, Object> o = overview(a);
        System.assertEquals('open', card(o, 0).get('state'));
        System.assertEquals(true, card(o, 0).get('passed'));
        System.assertEquals('locked', card(o, 1).get('state'));
        System.assertEquals(false, view(a, 0).get('canTry'), 'no retake after a pass');

        System.assertEquals('bad_name', post('ack', new Map<String, Object>{ 'contact' => a, 'n' => 0, 'name' => ' x ', 'version' => 'v1' }, 400).get('error'));
        System.assertEquals('changed', post('ack', new Map<String, Object>{ 'contact' => a, 'n' => 0, 'name' => 'Hana Train', 'version' => 'v0' }, 409).get('error'));
        System.assertEquals('not_open', post('ack', new Map<String, Object>{ 'contact' => a, 'n' => 1, 'name' => 'Hana Train', 'version' => 'v1' }, 409).get('error'));
        Map<String, Object> s = post('ack', new Map<String, Object>{ 'contact' => a, 'n' => 0, 'name' => '  Hana   Train ', 'version' => 'v1' }, 200);
        System.assertEquals(WCF_MemberTraining.signedDay(System.now()), s.get('signedOn'));
        System.assertEquals('2026-12-23', WCF_MemberTraining.signedDay(Datetime.newInstanceGmt(2026, 12, 24, 1, 0, 0)), 'the day in Florida, also in the evening');
        System.assertEquals('Hana Train', [SELECT Ack_Name__c FROM WCF_Module_Progress__c WHERE Contact__c = :a].Ack_Name__c);

        o = overview(a);
        System.assertEquals('done', card(o, 0).get('state'));
        System.assertEquals('open', card(o, 1).get('state'));
        System.assertEquals('locked', card(o, 2).get('state'));

        // After passing: the right answers and why, and their own written answer with its points.
        List<Object> review = (List<Object>) view(a, 0).get('review');
        System.assertEquals(4, review.size());
        Map<String, Object> q2 = (Map<String, Object>) review[1], q4 = (Map<String, Object>) review[3];
        System.assertEquals('D', q2.get('yours'));
        System.assertEquals('D', q2.get('right'));
        System.assertEquals(true, q2.get('correct'));
        System.assertEquals(WHY, q2.get('explanation'));
        System.assertEquals('Eats, drinks, urinates, defecates.', q4.get('yours'));
        System.assertEquals(2, q4.get('got'));
        Test.stopTest();
    }

    @IsTest static void aWrongWrittenMarkMeansNotPassedAndTheTopicsToReview() {
        Id a = who('TrainOne');
        Map<String, Object> ans = m0Right();
        ans.put('2', 'A');                                     // wrong: Bleeding
        Map<String, Object> t = (Map<String, Object>) submit(a, 0, ans, 200).get('try');
        System.assertEquals('not-passed', t.get('status'), '2 + 2 written can never reach 5');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Quiz_Attempt__c WHERE Status__c = :WCF_Training.TO_MARK], 'nothing to mark');
        Map<String, Object> v = view(a, 0);
        System.assertEquals(false, v.get('canTry'));
        System.assertNotEquals(null, card(overview(a), 0).get('retakeAt'));
        Map<String, Object> last = (Map<String, Object>) ((List<Object>) v.get('tries'))[0];
        System.assertEquals(new List<Object>{ 'Bleeding' }, last.get('toReview'));
        System.assertEquals(null, v.get('review'), 'no answers before passing');

        // A day later they can try again.
        WCF_Quiz_Attempt__c old = [SELECT Id FROM WCF_Quiz_Attempt__c WHERE Contact__c = :a];
        old.Submitted_At__c = System.now().addHours(-25);
        update old;
        System.assertEquals(true, view(a, 0).get('canTry'));
        submit(a, 0, m0Right(), 200);
        markWritten(a, 1);
        System.assertEquals(WCF_Training.NOT_PASSED, [SELECT Status__c FROM WCF_Quiz_Attempt__c WHERE Contact__c = :a AND Written_1_Points__c = 1].Status__c,
            'Module 0 needs every point, written ones too');
    }

    @IsTest static void choiceOnlyQuizIsDecidedAtOnce() {
        Id a = who('TrainOne');
        passSafety(a);
        Map<String, Object> t = (Map<String, Object>) submit(a, 1, new Map<String, Object>{ '1' => 'B', '2' => 'B', '3' => 'B', '4' => 'B', '5' => 'A' }, 200).get('try');
        System.assertEquals('passed', t.get('status'), '4 of 5 is 80%');
        System.assertEquals(4, t.get('points'));
        System.assertEquals(4, t.get('needed'));
        Map<String, Object> o = overview(a);
        System.assertEquals('done', card(o, 1).get('state'));
        System.assertEquals('open', card(o, 2).get('state'));
        System.assertEquals('locked', card(o, 5).get('state'));
        System.assertEquals(2, card(o, 5).get('lockedBy'));
        Map<String, Object> wrong = (Map<String, Object>) ((List<Object>) view(a, 1).get('review'))[4];
        System.assertEquals(false, wrong.get('correct'));
        System.assertEquals('A', wrong.get('yours'));
        System.assertEquals('B', wrong.get('right'));
    }

    @IsTest static void anEveningPassKeepsItsDayInFlorida() {
        Id a = who('TrainOne');
        // Eight in the evening of December 23 in Florida is already December 24 in UTC.
        insert new WCF_Quiz_Attempt__c(Contact__c = a, Module__c = mod(1).Id, Submitted_At__c = Datetime.newInstanceGmt(2026, 12, 24, 1, 0, 0),
            Status__c = WCF_Training.PASSED, Points__c = 5, Points_Possible__c = 5, Points_Needed__c = 4, Auto_Points__c = 5, Answers__c = '{"1":"B"}');
        System.assertEquals(Date.newInstance(2026, 12, 23), [SELECT Passed_On__c FROM WCF_Module_Progress__c WHERE Contact__c = :a].Passed_On__c,
            'the same day the handler saw, not the next one');
    }

    @IsTest static void otherCoursesStayOut() {
        Id a = who('TrainOne');
        WCF_Training_Module__c r = new WCF_Training_Module__c(Name = 'Week 1', Number__c = 0, Title__c = 'Resiliency week', Pass_Mark__c = 80,
            Course__c = 'Resiliency', Key__c = 'R-1', Active__c = true);
        insert r;
        insert mc(r, 1, 'Week topic', 'A');
        List<Object> mods = (List<Object>) overview(a).get('modules');
        System.assertEquals(4, mods.size(), 'the four active handler modules only');
        for (Object x : mods) System.assertNotEquals('Resiliency week', ((Map<String, Object>) x).get('title'));
        // A passed try in another course leaves handler progress alone.
        insert new WCF_Quiz_Attempt__c(Contact__c = a, Module__c = r.Id, Submitted_At__c = System.now(), Status__c = WCF_Training.PASSED,
            Points__c = 1, Points_Possible__c = 1, Points_Needed__c = 1, Auto_Points__c = 1, Answers__c = '{"1":"A"}');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Module_Progress__c WHERE Contact__c = :a]);
        System.assertEquals('open', card(overview(a), 0).get('state'));
    }

    @IsTest static void aTrainerCanOpenAModuleEarlyButNeverBeforeSafety() {
        Id a = who('TrainOne');
        WCF_Training_Module__c m5 = mod(5);
        insert new WCF_Module_Progress__c(Key__c = WCF_Training.progressKey(a, m5.Id), Contact__c = a, Module__c = m5.Id, Opened_By_Trainer__c = true);
        System.assertEquals('locked', card(overview(a), 5).get('state'), 'Module 0 comes first, always');
        passSafety(a);
        System.assertEquals('open', card(overview(a), 5).get('state'));
        System.assertEquals('locked', card(overview(a), 2).get('state'));
    }

    @IsTest static void filesOnlyForOpenModules() {
        Id a = who('TrainOne'), b = who('TrainTwo');
        WCF_Training_Module__c m0 = mod(0), m1 = mod(1);
        insert new List<ContentVersion>{
            new ContentVersion(Title = 'B Slides', PathOnClient = 'slides.pdf', VersionData = Blob.valueOf('%PDF-1.4 slides'), FirstPublishLocationId = m0.Id),
            new ContentVersion(Title = 'A Handbook', PathOnClient = 'book.pdf', VersionData = Blob.valueOf('%PDF-1.4 book'), FirstPublishLocationId = m0.Id),
            new ContentVersion(Title = 'C Notes', PathOnClient = 'notes.txt', VersionData = Blob.valueOf('plain'), FirstPublishLocationId = m0.Id),
            new ContentVersion(Title = 'Locked', PathOnClient = 'm1.pdf', VersionData = Blob.valueOf('%PDF-1.4 m1'), FirstPublishLocationId = m1.Id)
        };
        List<Object> files = (List<Object>) view(a, 0).get('files');
        System.assertEquals(2, files.size(), 'only kinds a browser shows');
        System.assertEquals('A Handbook', ((Map<String, Object>) files[0]).get('name'));
        System.assertEquals('PDF', ((Map<String, Object>) files[0]).get('kind'));
        System.assertEquals(0, ((List<Object>) view(a, 1).get('files')).size(), 'locked module');

        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcftraining/v1/file';
        req.httpMethod = 'GET';
        req.params.putAll(new Map<String, String>{ 'contact' => b, 'n' => '0', 'f' => '1' });
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberTraining.doGet();
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals('%PDF-1.4 slides', RestContext.response.responseBody.toString());
        System.assertEquals('application/pdf', RestContext.response.headers.get('Content-Type'));
        System.assertEquals(String.valueOf(b), RestContext.response.headers.get('X-WCF-Contact'));

        get('file', new Map<String, String>{ 'contact' => a, 'n' => '0', 'f' => '2' }, 404);
        get('file', new Map<String, String>{ 'contact' => a, 'n' => '1', 'f' => '0' }, 404);
        get('file', new Map<String, String>{ 'contact' => who('TrainNone'), 'n' => '0', 'f' => '0' }, 404);
        get('file', new Map<String, String>{ 'contact' => a, 'n' => '0', 'f' => '10' }, 400);
    }

    @IsTest static void eachPersonSeesOnlyTheirOwn() {
        Id a = who('TrainOne'), b = who('TrainTwo');
        submit(a, 0, m0Right(), 200);
        Map<String, Object> vb = view(b, 0);
        System.assertEquals(b, (Id) vb.get('contactId'));
        System.assertEquals(0, ((List<Object>) vb.get('tries')).size());
        System.assertEquals('open', card(overview(b), 0).get('state'));
        System.assertEquals(1, ((List<Object>) view(a, 0).get('tries')).size());
    }

    @IsTest static void badRequests() {
        Id a = who('TrainOne');
        get('training', null, 400);
        get('training', new Map<String, String>{ 'contact' => '001000000000000AAA' }, 400);
        get('training', new Map<String, String>{ 'contact' => a, 'id' => a }, 400);
        get('module', new Map<String, String>{ 'contact' => a }, 400);
        get('module', new Map<String, String>{ 'contact' => a, 'n' => '-1' }, 400);
        get('module', new Map<String, String>{ 'contact' => a, 'n' => '20' }, 400);
        get('module', new Map<String, String>{ 'contact' => a, 'n' => '0', 'x' => '1' }, 400);
        get('nothing', new Map<String, String>{ 'contact' => a }, 404);
        Contact gone = new Contact(LastName = 'TrainGone');
        insert gone;
        Id gid = gone.Id;
        delete gone;
        get('training', new Map<String, String>{ 'contact' => gid }, 404);
        post('other', new Map<String, Object>{ 'contact' => a }, 404);
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcftraining/v1/quiz';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf('not json');
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberTraining.doPost();
        System.assertEquals(400, RestContext.response.statusCode);
    }

    static void passSafety(Id cid) {
        submit(cid, 0, m0Right(), 200);
        markWritten(cid, 2);
        post('ack', new Map<String, Object>{ 'contact' => cid, 'n' => 0, 'name' => 'Test Handler', 'version' => 'v1' }, 200);
    }
}
