@IsTest
private class WCF_MemberApplicationTest {
    static final String HEALTH = 'zz private health answer';

    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Zoe', LastName = 'MemberAppOne', Email = 'zz.apply.one@example.com', Department = 'Keep me'),
            new Contact(FirstName = 'Yan', LastName = 'MemberAppTwo', Email = 'zz.apply.two@example.com')
        };
        insert new List<Fee_Waiver_Code__c>{
            new Fee_Waiver_Code__c(Code__c = 'ZZ-TEST-GOOD', Status__c = 'Available'),
            new Fee_Waiver_Code__c(Code__c = 'ZZ-TEST-USED', Status__c = 'Used')
        };
    }
    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }

    // ── calling it the way the app does ──
    static Map<String, Object> send(String method, String path, Map<String, String> params, Blob data) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberapply/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        req.requestBody = data;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberApplication.doGet(); else WCF_MemberApplication.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> state(Id cid) { return send('GET', 'state', new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> post(String op, Id cid, Map<String, Object> body) {
        Map<String, Object> b = body == null ? new Map<String, Object>() : body.clone();
        b.put('contact', cid);
        return send('POST', op, null, Blob.valueOf(JSON.serialize(b)));
    }
    static Map<String, Object> upload(Id cid, String slot, String type, String content) {
        return send('POST', 'file', new Map<String, String>{ 'contact' => cid, 'slot' => slot, 'type' => type }, Blob.valueOf(content));
    }
    static void ok(Map<String, Object> r) { System.assertEquals(200, r.get('_status'), JSON.serialize(r)); }
    static void refused(Integer status, String code, Map<String, Object> r) {
        System.assertEquals(status, r.get('_status'), JSON.serialize(r));
        System.assertEquals(code, r.get('error'));
    }

    static Map<String, Object> answers() {
        Map<String, Object> a = new Map<String, Object>{
            'firstName' => 'Zoe', 'lastName' => 'MemberAppOne', 'phone' => '(555) 010-0100', 'dob' => '1985-04-12', 'preferredContact' => 'Text',
            'emergencyName' => 'Sam Kin', 'emergencyRelationship' => 'Brother', 'emergencyPhone' => '555-010-0111', 'relativeSame' => 'Yes',
            'relativeEmail' => 'zz.kin@example.com', 'applicantType' => 'Veteran', 'branch' => 'Army', 'combat' => 'Yes', 'weight' => '180',
            'deployments' => '3', 'combatBadges' => new List<String>{ 'CIB' }, 'ownedDogs' => 'Yes', 'otherPets' => 'None',
            'disabilityDetail' => HEALTH, 'medicalReason' => HEALTH, 'limitations' => new List<String>{ 'Balance', 'Vision' }, 'speechRating' => '7',
            'dogs' => new List<Object>{ new Map<String, Object>{ 'name' => 'Rex', 'breed' => 'Lab', 'weight' => '60' } },
            'ref1Name' => 'Ref One', 'ref1Phone' => '555-010-0122', 'ref1Last' => 'Last week', 'ref2Name' => 'Ref Two', 'ref3Name' => 'Ref Three',
            'signedName' => 'Zoe MemberAppOne'
        };
        for (String k : WCF_MemberApplication.MUST_AGREE) a.put(k, true);
        return a;
    }
    static Map<String, Object> signed(Map<String, Object> a, List<String> files) {
        return new Map<String, Object>{ 'answers' => a, 'files' => files, 'ip' => '203.0.113.7' };
    }
    static WCF_Program__c programOf(Id cid) {
        List<WCF_Program__c> ps = [SELECT Id, Service_Dog_Stage__c, Signature_IP__c, Signed_Name__c, Application_Fee_Paid__c, Stripe_Charge_Id__c, Fee_Waived__c,
            Prior_Dog_Owner__c, Provider_Letter_Provided__c, Certified_True__c, Deployment_Count__c, Combat_Badges__c, Closest_Relative_Name__c,
            Closest_Relative_Email__c, Fee_Waiver_Code_Entered__c FROM WCF_Program__c WHERE Contact__c = :cid];
        System.assertEquals(1, ps.size(), 'one application');
        return ps[0];
    }

    @IsTest static void savesAndReadsOnlyThatPersonsDraft() {
        Contact one = who('MemberAppOne'), two = who('MemberAppTwo');
        System.assertEquals('none', state(one.Id).get('status'));
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => new Map<String, Object>{ 'firstName' => 'Zed' } }));
        Map<String, Object> a = state(one.Id), b = state(two.Id);
        System.assertEquals('draft', a.get('status'));
        System.assertEquals(one.Id, a.get('contactId'));
        System.assertEquals('Zed', ((Map<String, Object>) a.get('answers')).get('firstName'));
        System.assertEquals('none', b.get('status'), 'the other person has nothing');
        System.assertEquals(two.Id, b.get('contactId'));
        System.assertEquals(0, ((Map<String, Object>) b.get('answers')).size());
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Program__c WHERE Contact__c = :one.Id], 'staff see nothing before it is sent');
    }

    @IsTest static void badRequestsChangeNothing() {
        Contact one = who('MemberAppOne');
        refused(400, 'bad_id', state(null));
        refused(400, 'bad_id', state(UserInfo.getUserId()));
        refused(400, 'bad_request', post('save', one.Id, new Map<String, Object>{ 'answers' => 'text' }));
        refused(404, 'not_found', post('everything', one.Id, null));
        refused(404, 'not_found', send('GET', 'other', null, null));
        refused(400, 'bad_request', upload(one.Id, 'notASlot', 'pdf', 'x'));
        refused(400, 'bad_request', upload(one.Id, 'dd214', 'exe', 'x'));
        refused(400, 'bad_request', send('POST', 'save', null, Blob.valueOf('not json')));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_App_Draft__c]);
    }

    @IsTest static void aNewFileReplacesTheOldOne() {
        Contact one = who('MemberAppOne');
        ok(upload(one.Id, 'dd214', 'pdf', 'first'));
        Map<String, Object> r = upload(one.Id, 'dd214', 'jpg', 'second');
        ok(r);
        System.assertEquals(1, ((List<Object>) r.get('files')).size());
        System.assertEquals('jpg', ((Map<String, Object>) ((List<Object>) r.get('files'))[0]).get('type'));
        ok(post('remove', one.Id, new Map<String, Object>{ 'slot' => 'dd214' }));
        System.assertEquals(0, ((List<Object>) state(one.Id).get('files')).size());
    }

    @IsTest static void discardRemovesTheDraftAndItsFiles() {
        Contact one = who('MemberAppOne'), two = who('MemberAppTwo');
        ok(upload(one.Id, 'photo', 'jpg', 'mine'));
        ok(upload(two.Id, 'photo', 'jpg', 'theirs'));
        ok(post('discard', one.Id, null));
        System.assertEquals('none', state(one.Id).get('status'));
        System.assertEquals(1, ((List<Object>) state(two.Id).get('files')).size(), 'the other person keeps theirs');
    }

    @IsTest static void theNewestWindowWinsAndAnOlderOneSavesNothing() {
        Contact one = who('MemberAppOne');
        String a = '11111111-aaaa-4aaa-8aaa-111111111111', b = '22222222-bbbb-4bbb-8bbb-222222222222';
        ok(inWindow('save', one.Id, a, null, 'First'));
        String first = (String) state(one.Id).get('rev');
        System.assert(first.startsWith(a + '.'), first);
        // b opened before anything was saved, so it is the older one.
        refused(409, 'changed', inWindow('save', one.Id, b, null, 'Old'));
        refused(409, 'changed', inWindow('discard', one.Id, b, null, null));
        refused(409, 'changed', send('POST', 'file', new Map<String, String>{ 'contact' => one.Id, 'slot' => 'dd214', 'type' => 'pdf', 'tab' => b }, Blob.valueOf('x')));
        System.assertEquals('First', ((Map<String, Object>) state(one.Id).get('answers')).get('firstName'));
        ok(inWindow('save', one.Id, a, null, 'Second')); // its last answer was lost: the copy there is its own
        refused(409, 'changed', inWindow('save', one.Id, b, first, 'Old'));
        ok(inWindow('save', one.Id, b, (String) state(one.Id).get('rev'), 'Third')); // loaded again
        refused(409, 'changed', inWindow('save', one.Id, a, first, 'Late'));
        ok(inWindow('discard', one.Id, b, null, null));
        refused(409, 'changed', inWindow('save', one.Id, a, first, 'Back again'));
        System.assertEquals('none', state(one.Id).get('status'), 'what was deleted stays deleted');
    }
    static Map<String, Object> inWindow(String op, Id cid, String tab, String seen, String name) {
        return post(op, cid, new Map<String, Object>{ 'tab' => tab, 'seen' => seen, 'answers' => new Map<String, Object>{ 'firstName' => name } });
    }

    @IsTest static void signingNeedsTheCopyThatWasChecked() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> b = signed(answers(), new List<String>());
        b.put('ref', 'cs_test_one');
        b.put('rev', 'page.1');
        refused(409, 'changed', post('pay', one.Id, b));
        String now = (String) state(one.Id).get('rev');
        b.put('rev', now);
        ok(post('pay', one.Id, b));
        ok(post('unpay', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_one' }));
        System.assertNotEquals(now, state(one.Id).get('rev'), 'a window left open since before the card page is an older one');
    }

    @IsTest static void aWaiverCodeSendsItWithoutPaying() {
        Contact one = who('MemberAppOne');
        ok(upload(one.Id, 'dd214', 'pdf', 'service'));
        ok(upload(one.Id, 'providerForm', 'pdf', 'letter'));
        ok(upload(one.Id, 'certificationsFile', 'pdf', 'question no longer shown'));
        Map<String, Object> a = answers();
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        Test.startTest();
        Map<String, Object> r = post('submit', one.Id, signed(a, new List<String>{ 'dd214', 'providerForm' }));
        Test.stopTest();
        ok(r);
        System.assertEquals('submitted', r.get('status'));
        WCF_Program__c p = programOf(one.Id);
        System.assertEquals('Application Submitted', p.Service_Dog_Stage__c);
        System.assertEquals('203.0.113.7', p.Signature_IP__c);
        System.assertEquals(true, p.Fee_Waived__c);
        System.assertEquals(null, p.Application_Fee_Paid__c);
        System.assertEquals(true, p.Prior_Dog_Owner__c);
        System.assertEquals(true, p.Provider_Letter_Provided__c);
        System.assertEquals(true, p.Certified_True__c);
        System.assertEquals(3, p.Deployment_Count__c);
        System.assertEquals('Sam Kin', p.Closest_Relative_Name__c, 'same person as the emergency contact');
        System.assertEquals('zz.kin@example.com', p.Closest_Relative_Email__c);
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Reference__c WHERE WCF_Program__c = :p.Id]);
        System.assertEquals('Rex', [SELECT Name FROM WCF_Applicant_Dog__c WHERE WCF_Program__c = :p.Id].Name);

        Contact k = [SELECT MobilePhone, Birthdate, Branch_or_Service__c, Population__c, Preferred_Method_of_Contact__c, Department, Email FROM Contact WHERE Id = :one.Id];
        System.assertEquals('Army', k.Branch_or_Service__c);
        System.assertEquals('Veteran', k.Population__c);
        System.assertEquals('Mobile Phone', k.Preferred_Method_of_Contact__c);
        System.assertEquals(Date.newInstance(1985, 4, 12), k.Birthdate);
        System.assertEquals('Keep me', k.Department, 'nothing else on the person changes');
        System.assertEquals('zz.apply.one@example.com', k.Email);

        Set<String> titles = new Set<String>();
        for (ContentDocumentLink l : [SELECT ContentDocument.Title FROM ContentDocumentLink WHERE LinkedEntityId = :p.Id]) titles.add(l.ContentDocument.Title);
        System.assert(titles.contains('DD-214 or Proof of Service') && titles.contains('Provider\'s Letter'), String.valueOf(titles));
        System.assert(!titles.contains('Working dog certifications'), 'a file for a hidden question is not sent');
        WCF_App_Draft__c d = [SELECT Status__c, Answers__c, Program__c FROM WCF_App_Draft__c WHERE Contact__c = :one.Id];
        System.assertEquals(null, d.Answers__c, 'the answers are not kept twice');
        System.assertEquals(p.Id, d.Program__c);

        // Sent twice is sent once.
        ok(post('submit', one.Id, signed(a, new List<String>())));
        programOf(one.Id);
        refused(409, 'already', post('save', one.Id, new Map<String, Object>{ 'answers' => a }));
    }

    /** As the app itself: a user with permission set WCF_Member_Service and nothing else. Everything a send sets off has to work for it (Dec 31 2026). */
    @IsTest static void theAppsOwnUserSendsOneWithAWaiverCode() {
        Contact one = who('MemberAppOne');
        Map<String, Object> a = answers(), r;
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        User app = WCF_AppTestRoles.account('applyapp', WCF_AppTestRoles.minimumAccess(), new List<String>{ 'WCF_Member_Service' });
        Test.startTest();
        System.runAs(app) {
            ok(upload(one.Id, 'dd214', 'pdf', 'service'));
            ok(post('save', one.Id, new Map<String, Object>{ 'answers' => a }));
            System.assertEquals('valid', post('waiver', one.Id, new Map<String, Object>{ 'code' => 'ZZ-TEST-GOOD' }).get('waiver'));
            r = post('submit', one.Id, signed(a, new List<String>{ 'dd214' }));
        }
        Test.stopTest();
        ok(r);
        System.assertEquals('submitted', r.get('status'));
        WCF_Program__c p = programOf(one.Id);
        System.assertEquals(true, p.Fee_Waived__c);
        Fee_Waiver_Code__c w = [SELECT Status__c, Used_By__c, Application__c FROM Fee_Waiver_Code__c WHERE Code__c = 'ZZ-TEST-GOOD'];
        System.assertEquals('Used', w.Status__c);
        System.assertEquals(one.Id, w.Used_By__c);
        System.assertEquals(p.Id, w.Application__c);
    }

    @IsTest static void healthAnswersStayInTheirOwnRecord() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> a = answers();
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        ok(post('submit', one.Id, signed(a, new List<String>())));
        WCF_Program__c p = programOf(one.Id);
        WCF_Application_Health__c h = [SELECT Disability_Detail__c, Medical_Separation_Reason__c, Limitations__c, Speech_Rating__c
            FROM WCF_Application_Health__c WHERE WCF_Program__c = :p.Id];
        System.assertEquals(HEALTH, h.Disability_Detail__c);
        System.assertEquals(HEALTH, h.Medical_Separation_Reason__c);
        System.assertEquals('Balance;Vision', h.Limitations__c);
        System.assertEquals(7, h.Speech_Rating__c);
        // No other field on the application or the person carries them.
        for (Schema.SObjectType t : new List<Schema.SObjectType>{ WCF_Program__c.SObjectType, Contact.SObjectType }) {
            Id rid = t == Contact.SObjectType ? one.Id : p.Id;
            String all = String.join(new List<String>(t.getDescribe().fields.getMap().keySet()), ',');
            System.assert(!JSON.serialize(Database.query('SELECT ' + all + ' FROM ' + t + ' WHERE Id = :rid')).contains(HEALTH), String.valueOf(t));
        }
        Messaging.SingleEmailMessage m = WCF_MemberApplication.noticeFor(p.Id, 'zz.staff@example.com');
        String mail = m.getSubject() + m.getHtmlBody() + m.getPlainTextBody();
        System.assert(!mail.contains(HEALTH) && !mail.contains('Zoe') && !mail.contains('MemberAppOne'), 'the staff notice names no one');
    }

    @IsTest static void aBadWaiverCodeSendsNothing() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        for (String code : new List<String>{ 'ZZ-TEST-USED', 'ZZ-NOT-THERE' }) {
            Map<String, Object> a = answers();
            a.put('waiverCode', code);
            refused(409, 'waiver_refused', post('submit', one.Id, signed(a, new List<String>())));
        }
        refused(409, 'fee_due', post('submit', one.Id, signed(answers(), new List<String>())));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Program__c WHERE Contact__c = :one.Id]);
        System.assertEquals('draft', state(one.Id).get('status'), 'the draft is still there to fix');
        System.assertEquals('valid', post('waiver', one.Id, new Map<String, Object>{ 'code' => 'zz-test-good' }).get('waiver'));
        System.assertEquals('used', post('waiver', one.Id, new Map<String, Object>{ 'code' => 'ZZ-TEST-USED' }).get('waiver'));
    }

    @IsTest static void nothingGoesInUnsigned() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        for (String k : new List<String>{ 'certify', 'liabilityRelease', 'signedName' }) {
            Map<String, Object> a = answers();
            a.put('waiverCode', 'ZZ-TEST-GOOD');
            a.remove(k);
            refused(400, 'incomplete', post('submit', one.Id, signed(a, new List<String>())));
        }
    }

    @IsTest static void payingHoldsTheAnswersThatWereSigned() {
        Contact one = who('MemberAppOne'), two = who('MemberAppTwo');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> b = signed(answers(), new List<String>());
        b.put('ref', 'cs_test_zz1');
        ok(post('pay', one.Id, b));
        Map<String, Object> s = state(one.Id);
        System.assertEquals('paying', s.get('status'));
        System.assertEquals('cs_test_zz1', s.get('paymentRef'));
        refused(409, 'paying', post('save', one.Id, new Map<String, Object>{ 'answers' => new Map<String, Object>() }));
        refused(409, 'paying', post('discard', one.Id, null));
        refused(409, 'changed', post('pay', one.Id, b));

        Map<String, Object> paid = new Map<String, Object>{ 'ref' => 'cs_test_other', 'cents' => 36079, 'charge' => 'ch_zz' };
        refused(409, 'payment_mismatch', post('submit', one.Id, new Map<String, Object>{ 'payment' => paid }));
        refused(409, 'no_draft', post('submit', two.Id, new Map<String, Object>{ 'payment' => paid }));
        paid.put('ref', 'cs_test_zz1');
        Test.startTest();
        ok(post('submit', one.Id, new Map<String, Object>{ 'payment' => paid }));
        ok(post('submit', one.Id, new Map<String, Object>{ 'payment' => paid }));
        Test.stopTest();
        WCF_Program__c p = programOf(one.Id);
        System.assertEquals(360.79, p.Application_Fee_Paid__c);
        System.assertEquals('ch_zz', p.Stripe_Charge_Id__c);
        System.assertEquals('Zoe MemberAppOne', p.Signed_Name__c);
        System.assertEquals('submitted', state(one.Id).get('status'));
    }

    @IsTest static void givingUpOnPayingOpensTheDraftAgain() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> b = signed(answers(), new List<String>());
        b.put('ref', 'cs_test_zz1');
        ok(post('pay', one.Id, b));
        ok(post('unpay', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_someone_else' }));
        System.assertEquals('paying', state(one.Id).get('status'));
        System.assertEquals(0, ((List<Object>) send('GET', 'paying', null, null).get('items')).size(), 'not ten minutes old yet');
        ok(post('unpay', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_zz1' }));
        System.assertEquals('draft', state(one.Id).get('status'));
    }

    // ── trying it before the fee is paid ──
    @IsTest static void tryingItLeavesNothingBehind() {
        Contact one = who('MemberAppOne');
        ok(upload(one.Id, 'dd214', 'pdf', 'service'));
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Test.startTest();
        Map<String, Object> r = post('try', one.Id, signed(answers(), new List<String>{ 'dd214' }));
        ok(r);
        System.assertEquals(0, Limits.getEmailInvocations(), 'no email starts from a trial');
        Test.stopTest();
        System.assertEquals('draft', r.get('status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Program__c WHERE Contact__c = :one.Id]);
        System.assertEquals(null, [SELECT Birthdate FROM Contact WHERE Id = :one.Id].Birthdate, 'the person is as they were');
        System.assertEquals(1, ((List<Object>) state(one.Id).get('files')).size());
        refused(409, 'no_draft', post('try', who('MemberAppTwo').Id, signed(answers(), new List<String>())));
    }

    @IsTest static void aRefusalNamesTheQuestionBeforeAnyMoneyMoves() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        // One in each kind of record: the application, a reference and a dog.
        for (List<String> bad : new List<List<String>>{ new List<String>{ 'relativeEmail', 'zz.not an address' }, new List<String>{ 'ref2Email', 'zz.not an address' } }) {
            Map<String, Object> a = answers();
            a.put(bad[0], bad[1]);
            Map<String, Object> r = post('try', one.Id, signed(a, new List<String>()));
            refused(409, 'cant_save', r);
            System.assertEquals(new List<Object>{ bad[0] }, (List<Object>) r.get('questions'), JSON.serialize(r));
            System.assert(((String) r.get('why')).startsWith('Invalid email address: ') && !JSON.serialize(r).contains(bad[1]), 'the kind of problem, never the answer: ' + JSON.serialize(r));
        }
        Map<String, Object> a = answers();
        a.put('dogs', new List<Object>{ new Map<String, Object>{ 'name' => 'Rex' }, new Map<String, Object>{ 'name' => 'Max', 'weight' => '99999999999999' } });
        System.assertEquals(new List<Object>{ 'dogs.1.weight' }, (List<Object>) post('try', one.Id, signed(a, new List<String>())).get('questions'));
        a = answers();
        a.put('speechRating', '99999999999999');
        Map<String, Object> h = post('try', one.Id, signed(a, new List<String>()));
        System.assertEquals(new List<Object>{ 'speechRating' }, (List<Object>) h.get('questions'));
        System.assert(((String) h.get('why')).endsWith(': a health question'), 'staff are never told which: ' + h.get('why'));
        System.assertEquals('draft', state(one.Id).get('status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Program__c WHERE Contact__c = :one.Id]);
    }

    @IsTest static void aPaidOneThatWontSaveIsMarkedUntilItDoes() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> b = signed(answers(), new List<String>());
        b.put('ref', 'cs_test_zz1');
        ok(post('pay', one.Id, b));
        ok(post('stuck', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_other', 'why' => 'x' }));
        System.assertEquals(null, state(one.Id).get('stuckSince'), 'another payment is not this one');
        ok(post('stuck', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_zz1', 'why' => 'First reason' }));
        WCF_App_Draft__c d = [SELECT Id, Stuck_Since__c, Stuck_Why__c FROM WCF_App_Draft__c WHERE Contact__c = :one.Id];
        System.assertEquals('First reason', d.Stuck_Why__c);
        DateTime first = System.now().addHours(-2);
        update new WCF_App_Draft__c(Id = d.Id, Stuck_Since__c = first);
        ok(post('stuck', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_zz1', 'why' => 'Another reason' }));
        d = [SELECT Stuck_Since__c, Stuck_Why__c FROM WCF_App_Draft__c WHERE Contact__c = :one.Id];
        System.assertEquals('Another reason', d.Stuck_Why__c);
        System.assertEquals(first.getTime() / 1000, d.Stuck_Since__c.getTime() / 1000, 'the first time counts');
        Map<String, Object> waiting = send('GET', 'paying', null, null);
        System.assertEquals(1, ((List<Object>) waiting.get('items')).size(), 'tried again every time');
        System.assertEquals(1, ((List<Object>) waiting.get('stuck')).size());

        Test.startTest();
        ok(post('submit', one.Id, new Map<String, Object>{ 'payment' => new Map<String, Object>{ 'ref' => 'cs_test_zz1', 'cents' => 35000, 'charge' => 'ch_zz' } }));
        Test.stopTest();
        d = [SELECT Status__c, Stuck_Since__c, Stuck_Why__c FROM WCF_App_Draft__c WHERE Contact__c = :one.Id];
        System.assertEquals(null, d.Stuck_Since__c);
        System.assertEquals(null, d.Stuck_Why__c);
        ok(post('stuck', one.Id, new Map<String, Object>{ 'ref' => 'cs_test_zz1', 'why' => 'Late' }));
        System.assertEquals('submitted', state(one.Id).get('status'));
        System.assertEquals(0, ((List<Object>) send('GET', 'paying', null, null).get('stuck')).size());
    }

    @IsTest static void oneThatCantBeSentIsMarkedForStaffUntilItIs() {
        Contact one = who('MemberAppOne');
        Map<String, Object> why = new Map<String, Object>{ 'why' => 'Cannot insert update activate entity' };
        ok(post('refused', one.Id, why));
        System.assertEquals('none', state(one.Id).get('status'), 'nothing to mark before there is a draft');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        ok(post('refused', one.Id, why));
        WCF_App_Draft__c d = [SELECT Id, Status__c, Stuck_Since__c, Stuck_Why__c FROM WCF_App_Draft__c WHERE Contact__c = :one.Id];
        System.assertEquals(WCF_MemberApplication.DRAFT, d.Status__c, 'still theirs to change and send');
        System.assertNotEquals(null, d.Stuck_Since__c);
        System.assertEquals('Cannot insert update activate entity', d.Stuck_Why__c);
        Map<String, Object> waiting = send('GET', 'paying', null, null);
        System.assertEquals(1, ((List<Object>) waiting.get('refused')).size());
        System.assertEquals(0, ((List<Object>) waiting.get('stuck')).size(), 'nobody paid');
        // The card page opens after all: it isn't refused any more.
        Map<String, Object> b = signed(answers(), new List<String>());
        b.put('ref', 'cs_test_zz2');
        ok(post('pay', one.Id, b));
        System.assertEquals(null, state(one.Id).get('stuckSince'));
        ok(post('refused', one.Id, why));
        System.assertEquals(null, state(one.Id).get('stuckSince'), 'one waiting on a payment has its own mark');
        System.assertEquals(0, ((List<Object>) send('GET', 'paying', null, null).get('refused')).size());
    }

    @IsTest static void finishesAnApplicationTheOldFormStarted() {
        Contact one = who('MemberAppOne');
        WCF_Program__c started = new WCF_Program__c(Contact__c = one.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Registration Started');
        insert started;
        System.assertEquals('none', state(one.Id).get('status'));
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> a = answers();
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        ok(post('submit', one.Id, signed(a, new List<String>())));
        System.assertEquals(started.Id, programOf(one.Id).Id);
    }

    @IsTest static void anOldUnsignedApplicationIsDoneAgainOnTheSameRecord() {
        Contact one = who('MemberAppOne');
        WCF_Program__c old = new WCF_Program__c(Contact__c = one.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Application Submitted',
            Application_Submitted_Date__c = System.now().addDays(-150), Last_Application_Report_Sent__c = System.now().addDays(-150));
        insert old;
        Map<String, Object> s = state(one.Id);
        System.assertEquals('none', s.get('status'));
        System.assertEquals(true, s.get('again'));
        System.assertEquals(null, s.get('sentOn'));
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        System.assertEquals(true, state(one.Id).get('again'));
        Map<String, Object> a = answers();
        ok(post('try', one.Id, signed(a, new List<String>())));
        System.assertEquals('Application Submitted', programOf(one.Id).Service_Dog_Stage__c, 'trying it changes nothing');
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        ok(post('submit', one.Id, signed(a, new List<String>())));
        WCF_Program__c p = programOf(one.Id);
        System.assertEquals(old.Id, p.Id);
        System.assertEquals(true, p.Fee_Waived__c);
        System.assertEquals(null, [SELECT Last_Application_Report_Sent__c FROM WCF_Program__c WHERE Id = :old.Id].Last_Application_Report_Sent__c, 'staff get the new one');
        s = state(one.Id);
        System.assertEquals('submitted', s.get('status'));
        System.assertEquals(false, s.get('again'));
        // It is signed now, so a second one is refused.
        refused(409, 'already', post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
    }

    @IsTest static void anOldApplicationThatMovedOnStands() {
        Contact one = who('MemberAppOne');
        WCF_Program__c p = new WCF_Program__c(Contact__c = one.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Interview');
        insert p;
        for (String stage : new List<String>{ 'Interview', 'Board Review', 'Approved/Placed', 'Declined' }) {
            p.Service_Dog_Stage__c = stage;
            update p;
            Map<String, Object> s = state(one.Id);
            System.assertEquals('submitted', s.get('status'), stage);
            System.assertEquals(false, s.get('again'), stage);
        }
    }

    @IsTest static void servesTheQuestions() {
        WCF_MemberApplication.testForm = Blob.valueOf('{"version":"test"}');
        System.assertEquals('test', send('GET', 'form', null, null).get('version'));
    }

    @IsTest static void reportsAreHandedOverOnce() {
        Contact one = who('MemberAppOne');
        ok(post('save', one.Id, new Map<String, Object>{ 'answers' => answers() }));
        Map<String, Object> a = answers();
        a.put('waiverCode', 'ZZ-TEST-GOOD');
        ok(post('submit', one.Id, signed(a, new List<String>())));
        WCF_Program__c p = programOf(one.Id);
        System.assertEquals(new List<Id>{ p.Id }, WCF_MemberApplicationReports.run());
        p.Last_Application_Report_Sent__c = System.now();
        update p;
        System.assertEquals(0, WCF_MemberApplicationReports.run().size());
    }

    @IsTest static void theReportJobRunsEveryQuarterHour() {
        new WCF_ApplicationReportSchedule().execute(null);
        WCF_ApplicationReportSchedule.start();
        System.assertEquals(4, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name LIKE 'WCF app: application reports :% (test)']);
    }
}
