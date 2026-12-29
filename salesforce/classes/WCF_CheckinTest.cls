@IsTest
private class WCF_CheckinTest {
    // Made-up wording: the real wording is licensed and lives only in the org's WCF_Form_Text__c records.
    @TestSetup
    static void data() {
        List<WCF_Form_Text__c> ts = new List<WCF_Form_Text__c>();
        for (WCF_CheckinScoring.Scale s : WCF_CheckinScoring.SCALES) {
            String p = 'checkin.' + s.key;
            ts.add(new WCF_Form_Text__c(Key__c = p + '.title', Text__c = 'Title ' + s.key));
            ts.add(new WCF_Form_Text__c(Key__c = p + '.ask', Text__c = 'How often ' + s.key));
            for (Integer v = s.low; v <= s.high; v++) ts.add(new WCF_Form_Text__c(Key__c = p + '.c' + v, Text__c = 'Choice ' + v));
            for (Integer i = 1; i <= s.items; i++) ts.add(new WCF_Form_Text__c(Key__c = p + '.q' + i, Text__c = 'Statement ' + i));
        }
        for (String k : new List<String>{ 'consent.title', 'consent.p1', 'consent.p2', 'consent.agree', 'research.title', 'research.p1',
                                          'research.yes', 'research.no', 'intake.veteran', 'intake.branch', 'intake.phone' })
            ts.add(new WCF_Form_Text__c(Key__c = 'checkin.' + k, Text__c = 'Text ' + k));
        insert ts;

        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ina', LastName = 'CheckinIntake', Email = 'zz.checkin.intake@example.com', Interest_Status__c = 'Intake Invited'),
            new Contact(FirstName = 'Fay', LastName = 'CheckinFollow', Email = 'zz.checkin.follow@example.com', Phone = '555-010-0100'),
            new Contact(FirstName = 'Wes', LastName = 'CheckinWithdrawn', Email = 'zz.checkin.gone@example.com', Participation_Status__c = 'Withdrawn')
        };
        insert cs;
        insert new Assessment_Result__c(Contact__c = cs[1].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-90));
        insert new List<Wave_Schedule__c>{
            new Wave_Schedule__c(Participant__c = cs[1].Id, Wave__c = 'Course Completion', Status__c = 'Completed', Due_Date__c = Date.today().addDays(-60)),
            new Wave_Schedule__c(Participant__c = cs[1].Id, Wave__c = '3-Month', Status__c = 'Invited', Due_Date__c = Date.today().addDays(-2)),
            new Wave_Schedule__c(Participant__c = cs[1].Id, Wave__c = '6-Month', Status__c = 'Scheduled', Due_Date__c = Date.today().addDays(90))
        };
    }

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmembercheckin/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberCheckin.doGet(); else WCF_MemberCheckin.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(Id cid) { return call('GET', 'form', new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> post(String route, Id cid, String wave, Object answers, Object intake) {
        return call('POST', route, null, new Map<String, Object>{ 'contact' => cid, 'wave' => wave, 'step' => 3, 'answers' => answers, 'intake' => intake });
    }

    /** Every question answered with the same value. */
    static Map<String, Object> all(Map<String, Integer> v) {
        Map<String, Object> out = new Map<String, Object>();
        for (WCF_CheckinScoring.Scale s : WCF_CheckinScoring.SCALES) {
            List<Object> xs = new List<Object>();
            for (Integer i = 0; i < s.items; i++) xs.add(v.containsKey(s.key) ? v.get(s.key) : s.low);
            out.put(s.key, xs);
        }
        return out;
    }

    /** A number as Salesforce keeps it in that field (rounded to the field's decimal places). */
    static Decimal kept(String field, Decimal v) {
        return v.setScale(Schema.SObjectType.Assessment_Result__c.fields.getMap().get(field).getDescribe().getScale(), RoundingMode.HALF_UP);
    }

    static Assessment_Result__c reread(Id rid) {
        return [SELECT Id, Contact__c, Assessment_Wave__c, Interpretation_Status__c, Administration_Date__c, PCL5_Q1__c, PCL5_Q20__c, PCL5_Total__c,
                       PCL5_Flag__c, PCL5_Fast_Screen__c, WHO5_Raw__c, WHO5_Standard__c, WHO5_Classification__c, CDRISC_Total__c, CDRISC_Average__c,
                       CDRISC_Category__c, COPE_Adaptive__c, COPE_Maladaptive__c, COPE_Balance__c, COPE_Pattern__c, DERS_Q1__c, DERS_Total__c,
                       DERS_Average__c, DERS_Category__c, MSPSS_Total_Sum__c, MSPSS_Total_Average__c, MSPSS_Category__c, GAD7_Q1__c, GAD2_Total__c,
                       GAD7_Total__c, Escalation_Status__c
                FROM Assessment_Result__c WHERE Id = :rid];
    }

    // ---------------- scoring, the way the website forms score ----------------
    @IsTest static void scoresMatchTheWebsiteForms() {
        Map<String, List<Integer>> a = WCF_CheckinScoring.answers(all(new Map<String, Integer>{
            'pcl5' => 2, 'who5' => 3, 'cdrisc' => 2, 'cope' => 3, 'ders' => 1, 'mspss' => 4, 'gad7' => 1 }));
        // Brief COPE: adaptive pairs (2,7) and (14,25) answered 4, maladaptive pair (1,19) answered 1.
        List<Integer> k = a.get('cope');
        k[1] = 4; k[6] = 4; k[13] = 4; k[24] = 4; k[0] = 1; k[18] = 1;
        Assessment_Result__c r = new Assessment_Result__c(Contact__c = who('CheckinFollow').Id, Assessment_Wave__c = '6-Month');
        WCF_CheckinScoring.apply(r, a);
        insert r;
        r = reread(r.Id);
        System.assertEquals(2, r.PCL5_Q1__c);
        System.assertEquals(40, r.PCL5_Total__c);
        System.assertEquals('MeetsPTSDCriteria', r.PCL5_Flag__c);
        System.assertEquals('PositiveScreen', r.PCL5_Fast_Screen__c);
        System.assertEquals(15, r.WHO5_Raw__c);
        System.assertEquals(60, r.WHO5_Standard__c);
        System.assertEquals('Moderate High Well-Being', r.WHO5_Classification__c);
        System.assertEquals(20, r.CDRISC_Total__c);
        System.assertEquals(2, r.CDRISC_Average__c);
        System.assertEquals('Low', r.CDRISC_Category__c);
        // Adaptive: two subscales at 4, six at 3 -> 26/8 = 3.25. Maladaptive: one at 1, five at 3 -> 16/6 = 2.666...
        System.assertEquals(kept('COPE_Adaptive__c', 3.25), r.COPE_Adaptive__c);
        System.assertEquals(kept('COPE_Maladaptive__c', 16.0 / 6), r.COPE_Maladaptive__c);
        System.assertEquals('Adaptive Dominant', r.COPE_Pattern__c, 'balance 0.58 is over 0.5');
        // DERS: all "Almost Never" (1) stored as 1; questions 1, 4, 6 count as 5 -> 15 + 15 = 30.
        System.assertEquals(1, r.DERS_Q1__c, 'answers are stored as given, not reversed');
        System.assertEquals(30, r.DERS_Total__c);
        System.assertEquals('Low difficulty', r.DERS_Category__c);
        System.assertEquals(48, r.MSPSS_Total_Sum__c);
        System.assertEquals(4, r.MSPSS_Total_Average__c);
        System.assertEquals('Moderate Support', r.MSPSS_Category__c);
        System.assertEquals(1, r.GAD7_Q1__c);
        System.assertEquals(7, r.GAD7_Total__c, 'GAD totals are the formula fields');
    }

    @IsTest static void cutOffsAndBlanks() {
        Map<String, List<Integer>> a = WCF_CheckinScoring.answers(new Map<String, Object>{
            'pcl5' => new List<Object>{ 4, 4, 4, 4, 4, 4, 4, 1 }, 'who5' => new List<Object>{ 2, 2, 2, 2, 4 }, 'ders' => new List<Object>{ null, 5, 5, 5, 5, 5, 5, 5, 5, 5 },
            'mspss' => new List<Object>{ 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 1 }, 'cdrisc' => new List<Object>{ 4, 4, 4, 4, 4, 4, 4, 4, 4, 0 } });
        Assessment_Result__c r = new Assessment_Result__c();
        WCF_CheckinScoring.apply(r, a);
        System.assertEquals(29, r.PCL5_Total__c, 'blanks count 0');
        System.assertEquals(null, r.PCL5_Q20__c, 'a blank stays empty');
        System.assertEquals('DoesNotMeetCriteria', r.PCL5_Flag__c, 'nothing in clusters D and E');
        System.assertEquals('NegativeScreen', r.PCL5_Fast_Screen__c);
        System.assertEquals('Low Well-Being', r.WHO5_Classification__c, '12 x 4 = 48 is 50 or less');
        // DERS: Q1 blank (0, not reversed), Q4 and Q6 answered 5 count 1 each, the other seven answered count 5.
        System.assertEquals(37, r.DERS_Total__c);
        System.assertEquals('Low difficulty', r.DERS_Category__c);
        System.assertEquals('High Support', r.MSPSS_Category__c, '78 / 12 = 6.5');
        System.assertEquals('Very High', r.CDRISC_Category__c, '36 is over 34');
        System.assertEquals('Balanced', r.COPE_Pattern__c, 'nothing answered');
        for (Object bad : new List<Object>{ new Map<String, Object>{ 'pcl5' => new List<Object>{ 5 } }, new Map<String, Object>{ 'cope' => new List<Object>{ 0 } },
                                            new Map<String, Object>{ 'nope' => new List<Object>{ 1 } }, new Map<String, Object>{ 'who5' => new List<Object>{ 1, 1, 1, 1, 1, 1 } },
                                            new Map<String, Object>{ 'gad7' => new List<Object>{ '1' } }, 'text' }) {
            try { WCF_CheckinScoring.answers(bad); System.assert(false, 'refused: ' + bad); } catch (WCF_CheckinScoring.BadInputException e) {}
        }
    }

    @IsTest static void highRiskAnswersTripTheSameAlertRule() {
        Id cid = who('CheckinIntake').Id;
        Assessment_Result__c high = new Assessment_Result__c(Contact__c = cid, Assessment_Wave__c = 'Baseline');
        WCF_CheckinScoring.apply(high, WCF_CheckinScoring.answers(all(new Map<String, Integer>{ 'pcl5' => 3, 'who5' => 1, 'gad7' => 2 })));
        Assessment_Result__c low = new Assessment_Result__c(Contact__c = who('CheckinFollow').Id, Assessment_Wave__c = '6-Month');
        WCF_CheckinScoring.apply(low, WCF_CheckinScoring.answers(all(new Map<String, Integer>{ 'pcl5' => 0, 'who5' => 4, 'gad7' => 0, 'ders' => 1 })));
        insert new List<Assessment_Result__c>{ high, low };
        System.assertEquals(true, AssessmentInterpretationService.checkHighRiskProfile(reread(high.Id), null));
        System.assertEquals(false, AssessmentInterpretationService.checkHighRiskProfile(reread(low.Id), null));
    }

    // ---------------- the member's intake ----------------
    @IsTest static void intakeFromDraftToAssessmentResult() {
        Id cid = who('CheckinIntake').Id;
        Map<String, Object> f = form(cid);
        System.assertEquals(200, f.get('_status'), f);
        System.assertEquals(String.valueOf(cid), f.get('contactId'));
        System.assertEquals('open', f.get('state'));
        System.assertEquals('Baseline', f.get('wave'));
        System.assertEquals(true, f.get('intake'));
        List<Object> sections = (List<Object>) f.get('sections');
        System.assertEquals(7, sections.size());
        Map<String, Object> pcl = (Map<String, Object>) sections[0];
        System.assertEquals('pcl5', pcl.get('key'));
        System.assertEquals(20, ((List<Object>) pcl.get('items')).size());
        System.assertEquals(5, ((List<Object>) pcl.get('choices')).size());
        Map<String, Object> consent = (Map<String, Object>) f.get('consent');
        System.assertEquals(2, ((List<Object>) consent.get('paragraphs')).size());
        System.assertEquals(true, consent.get('needPhone'));
        System.assert(((List<Object>) consent.get('branches')).size() > 0);
        System.assertEquals(null, f.get('draft'));

        // Keep some answers, come back to them.
        Map<String, Object> some = new Map<String, Object>{ 'pcl5' => new List<Object>{ 1, 2, null, 3 } };
        System.assertEquals(200, post('draft', cid, 'Baseline', some, new Map<String, Object>{ 'agree' => true, 'veteran' => 'yes' }).get('_status'));
        Map<String, Object> d = (Map<String, Object>) form(cid).get('draft');
        System.assertEquals(3, d.get('step'));
        System.assertEquals(2, ((List<Object>) ((Map<String, Object>) d.get('answers')).get('pcl5'))[1]);
        System.assertEquals('yes', ((Map<String, Object>) d.get('intake')).get('veteran'));

        // Handing in needs the consent questions answered (and a phone number, as there is none on file).
        String branch = WCF_MemberCheckin.branches()[0];
        Map<String, Object> intake = new Map<String, Object>{ 'agree' => true, 'research' => 'yes', 'veteran' => 'yes', 'branches' => new List<Object>{ branch } };
        System.assertEquals(400, post('submit', cid, 'Baseline', all(new Map<String, Integer>()), intake).get('_status'), 'no phone');
        intake.put('phone', '(555) 010-0199');
        Map<String, Object> wrong = intake.clone();
        wrong.put('branches', new List<Object>{ 'Starfleet' });
        System.assertEquals(400, post('submit', cid, 'Baseline', all(new Map<String, Integer>()), wrong).get('_status'), 'not a branch');
        System.assertEquals(409, post('submit', cid, '3-Month', all(new Map<String, Integer>()), intake).get('_status'), 'not their open check-in');
        System.assertEquals(409, post('submit', cid, 'baseline', all(new Map<String, Integer>()), intake).get('_status'), 'wave must match exactly');
        Map<String, Object> ok = post('submit', cid, 'Baseline', all(new Map<String, Integer>{ 'pcl5' => 1 }), intake);
        System.assertEquals(200, ok.get('_status'), ok);
        System.assertEquals('received', ok.get('state'));
        System.assertEquals('received', form(cid).get('state'));
        String kept = [SELECT Data__c FROM WCF_Checkin_Draft__c WHERE Contact__c = :cid].Data__c;
        Map<String, Object> again = post('submit', cid, 'Baseline', all(new Map<String, Integer>()), intake);
        System.assertEquals('received', again.get('state'), 'pressed again: it is in');
        System.assertEquals(kept, [SELECT Data__c FROM WCF_Checkin_Draft__c WHERE Contact__c = :cid].Data__c, 'and nothing changes');
        System.assertEquals(409, post('draft', cid, 'Baseline', all(new Map<String, Integer>()), intake).get('_status'), 'only once');

        Test.getEventBus().deliver();

        WCF_Checkin_Draft__c done = [SELECT Status__c, Data__c, Result__c, Error__c FROM WCF_Checkin_Draft__c WHERE Contact__c = :cid];
        System.assertEquals('Processed', done.Status__c, 'error: ' + done.Error__c);
        System.assertEquals(null, done.Data__c, 'answers live on the result only');
        Assessment_Result__c r = reread(done.Result__c);
        System.assertEquals(cid, r.Contact__c);
        System.assertEquals('Baseline', r.Assessment_Wave__c);
        System.assertEquals('Pending', r.Interpretation_Status__c);
        System.assertEquals(WCF_CheckinProcessor.todayEt(), r.Administration_Date__c);
        System.assertEquals(20, r.PCL5_Total__c);
        Contact c = [SELECT Veteran_or_First_Responder__c, Branch_or_Service__c, Research_Consent__c, Research_Consent_Date__c, HomePhone FROM Contact WHERE Id = :cid];
        System.assertEquals(true, c.Veteran_or_First_Responder__c);
        System.assertEquals(branch, c.Branch_or_Service__c);
        System.assertEquals('Consented', c.Research_Consent__c);
        System.assertEquals(WCF_CheckinProcessor.todayEt(), c.Research_Consent_Date__c);
        System.assertEquals('5550100199', c.HomePhone);
        WCF_Program__c p = [SELECT Is_Active_Enrollment__c, Start_Date__c FROM WCF_Program__c WHERE Contact__c = :cid AND Program_Type__c = :WCF_CheckinProcessor.PROGRAM_TYPE];
        System.assertEquals(true, p.Is_Active_Enrollment__c);
        System.assertEquals(WCF_CheckinProcessor.todayEt(), p.Start_Date__c);
        System.assertEquals('none', form(cid).get('state'), 'nothing open once the intake is in');
    }

    // ---------------- a follow-up ----------------
    @IsTest static void followUpIsTheOpenWaveOnly() {
        Id cid = who('CheckinFollow').Id;
        Map<String, Object> f = form(cid);
        System.assertEquals('open', f.get('state'));
        System.assertEquals('3-Month', f.get('wave'));
        System.assertEquals(false, f.get('intake'));
        System.assertEquals(null, f.get('consent'), 'the consent statement is for the intake only');
        System.assertEquals(400, post('draft', cid, '3-Month', all(new Map<String, Integer>()), new Map<String, Object>{ 'agree' => true }).get('_status'), 'no intake questions on a follow-up');
        System.assertEquals(409, post('submit', cid, '6-Month', all(new Map<String, Integer>()), null).get('_status'), 'not open yet');
        System.assertEquals(200, post('submit', cid, '3-Month', all(new Map<String, Integer>{ 'who5' => 5 }), null).get('_status'));
        Test.getEventBus().deliver();
        WCF_Checkin_Draft__c done = [SELECT Status__c, Result__c, Error__c FROM WCF_Checkin_Draft__c WHERE Contact__c = :cid];
        System.assertEquals('Processed', done.Status__c, 'error: ' + done.Error__c);
        Assessment_Result__c r = reread(done.Result__c);
        System.assertEquals('3-Month', r.Assessment_Wave__c);
        System.assertEquals(100, r.WHO5_Standard__c);
        Contact c = [SELECT Research_Consent__c, Phone FROM Contact WHERE Id = :cid];
        System.assertEquals(null, c.Research_Consent__c, 'a follow-up changes nothing on the Contact');
    }

    // ---------------- the words after worrying answers ----------------
    /** Healthy answers with one part changed. */
    static WCF_Checkin_Draft__c handed(Id cid, Map<String, Integer> change) {
        Map<String, Integer> v = new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 };
        v.putAll(change);
        return new WCF_Checkin_Draft__c(Contact__c = cid, Wave__c = '3-Month', Data__c = JSON.serialize(new Map<String, Object>{ 'answers' => all(v) }));
    }

    @IsTest static void supportFollowsTheHighRiskRule() {
        Id cid = who('CheckinFollow').Id;
        List<Map<String, Integer>> tries = new List<Map<String, Integer>>{
            new Map<String, Integer>(), new Map<String, Integer>{ 'pcl5' => 1 }, new Map<String, Integer>{ 'gad7' => 1 },
            new Map<String, Integer>{ 'pcl5' => 3 }, new Map<String, Integer>{ 'who5' => 1 }, new Map<String, Integer>{ 'ders' => 4 }, new Map<String, Integer>{ 'gad7' => 2 }
        };
        for (Integer i = 0; i < tries.size(); i++) System.assertEquals(i >= 3, WCF_MemberCheckin.support(handed(cid, tries[i])), 'try ' + i + ' ' + tries[i]);
        // The first two worry questions alone: 3 of 6, while the whole part is under 10.
        Map<String, Object> two = all(new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 });
        two.put('gad7', new List<Object>{ 2, 1 });
        System.assertEquals(true, WCF_MemberCheckin.support(new WCF_Checkin_Draft__c(Contact__c = cid, Wave__c = '3-Month', Data__c = JSON.serialize(new Map<String, Object>{ 'answers' => two }))));
        System.assertEquals(false, WCF_MemberCheckin.support(new WCF_Checkin_Draft__c(Contact__c = cid, Wave__c = '3-Month', Data__c = 'broken')), 'trouble never stops a check-in');
    }

    @IsTest static void supportComparesWithTheResultBefore() {
        Id cid = who('CheckinFollow').Id;
        // Newly meets the criteria with a low total: only a change since last time makes this one high-risk.
        Map<String, Object> a = all(new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 });
        a.put('pcl5', new List<Object>{ 2, 0, 0, 0, 0, 2, 0, 2, 2, 0, 0, 0, 0, 0, 2, 2 });
        WCF_Checkin_Draft__c d = new WCF_Checkin_Draft__c(Contact__c = cid, Wave__c = '3-Month', Data__c = JSON.serialize(new Map<String, Object>{ 'answers' => a }));
        System.assertEquals(false, WCF_MemberCheckin.support(d));
        Assessment_Result__c before = [SELECT Id FROM Assessment_Result__c WHERE Contact__c = :cid];
        update new Assessment_Result__c(Id = before.Id, PCL5_Flag__c = 'DoesNotMeetCriteria', Interpretation_Status__c = 'Success');
        System.assertEquals(true, WCF_MemberCheckin.support(d));
    }

    @IsTest static void handingInSaysSoAndSaysItAgain() {
        Id cid = who('CheckinFollow').Id;
        Map<String, Object> hard = all(new Map<String, Integer>{ 'who5' => 0, 'ders' => 1 }), fine = all(new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 });
        Map<String, Object> ok = post('submit', cid, '3-Month', hard, null);
        System.assertEquals(200, ok.get('_status'), ok);
        System.assertEquals(true, ok.get('support'));
        System.assertEquals(true, form(cid).get('support'));
        Test.getEventBus().deliver();
        // The answer was lost and they press again, by now with the result saved: what they handed in counts, not what is sent now.
        Map<String, Object> again = post('submit', cid, '3-Month', fine, null);
        System.assertEquals(200, again.get('_status'), again);
        System.assertEquals(true, again.get('support'));
        System.assertEquals(1, [SELECT COUNT() FROM Assessment_Result__c WHERE Contact__c = :cid AND Assessment_Wave__c = '3-Month'], 'one result');
        update new WCF_Checkin_Draft__c(Id = [SELECT Id FROM WCF_Checkin_Draft__c WHERE Contact__c = :cid].Id, Submitted_On__c = System.now().addHours(-2));
        System.assertEquals(409, post('submit', cid, '3-Month', fine, null).get('_status'), 'within the hour only');
    }

    @IsTest static void healthyAnswersGetTheUsualThanks() {
        System.assertEquals(false, post('submit', who('CheckinFollow').Id, '3-Month', all(new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 }), null).get('support'));
    }

    // ---------------- refusals ----------------
    @IsTest static void refusesAnythingElse() {
        Id cid = who('CheckinFollow').Id;
        System.assertEquals(400, call('GET', 'form', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'form', new Map<String, String>{ 'contact' => cid, 'wave' => 'Baseline' }, null).get('_status'), 'nothing more may be asked');
        System.assertEquals(400, call('GET', 'form', new Map<String, String>{ 'contact' => UserInfo.getUserId() }, null).get('_status'), 'a Contact only');
        System.assertEquals(404, call('GET', 'other', new Map<String, String>{ 'contact' => cid }, null).get('_status'));
        System.assertEquals(400, call('POST', 'draft', null, '[1]').get('_status'));
        System.assertEquals(400, call('POST', 'draft', null, new Map<String, Object>{ 'contact' => cid, 'wave' => '3-Month', 'extra' => 1 }).get('_status'));
        System.assertEquals(400, post('draft', cid, '3-Month', new Map<String, Object>{ 'pcl5' => new List<Object>{ 9 } }, null).get('_status'));
        System.assertEquals('none', form(who('CheckinWithdrawn').Id).get('state'), 'never for someone withdrawn');
        System.assertEquals(409, post('draft', who('CheckinWithdrawn').Id, 'Baseline', null, null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Checkin_Draft__c]);
    }

    @IsTest static void missingWordingOffersNothing() {
        delete [SELECT Id FROM WCF_Form_Text__c WHERE Key__c = 'checkin.mspss.q7'];
        Map<String, Object> f = form(who('CheckinFollow').Id);
        System.assertEquals('unavailable', f.get('state'));
        System.assertEquals(null, f.get('sections'));
    }

    // ---------------- when saving fails ----------------
    @IsTest static void aFailureIsKeptAndShownToStaff() {
        Id cid = who('CheckinFollow').Id;
        WCF_Checkin_Draft__c d = new WCF_Checkin_Draft__c(Key__c = cid + ':3-Month', Contact__c = cid, Wave__c = '3-Month', Status__c = 'Submitted',
                                                          Data__c = '{"answers":{"pcl5":[7]}}');
        insert d;
        EventBus.publish(new WCF_Checkin_Submitted__e(Draft_Id__c = d.Id));
        EventBus.publish(new WCF_Checkin_Submitted__e(Draft_Id__c = 'garbage'));
        Test.getEventBus().deliver();
        d = [SELECT Status__c, Error__c, Data__c, Name FROM WCF_Checkin_Draft__c WHERE Id = :d.Id];
        System.assertEquals('Failed', d.Status__c);
        System.assertNotEquals(null, d.Data__c, 'answers kept for staff');
        WCF_Form_Error__c fe = [SELECT Form__c, Status__c, Error__c FROM WCF_Form_Error__c LIMIT 1];
        System.assertEquals('Open', fe.Status__c);
        System.assert(fe.Error__c.contains(d.Name));
        System.assertEquals(0, [SELECT COUNT() FROM Assessment_Result__c WHERE Contact__c = :cid AND Assessment_Wave__c = '3-Month'], 'nothing half saved');
        System.assertEquals('received', form(cid).get('state'), 'the member handed it in; staff take it from here');

        update new WCF_Checkin_Draft__c(Id = d.Id, Data__c = '{"answers":{"pcl5":[4]}}');
        WCF_CheckinProcessor.retry(d.Id);
        Test.getEventBus().deliver();
        System.assertEquals('Processed', [SELECT Status__c FROM WCF_Checkin_Draft__c WHERE Id = :d.Id].Status__c);
    }

    // ---------------- a rush of them ----------------
    /** This many people, each with an intake handed in at that time and nothing published yet. An intake saves the most. */
    static List<WCF_Checkin_Draft__c> handedIn(Integer n, DateTime at) {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < n; i++) cs.add(new Contact(FirstName = 'Rush', LastName = 'CheckinRush' + i, Email = 'zz.checkin.rush' + i + '@example.com'));
        insert cs;
        // Answers at the healthy end, so no high-risk follow-up comes from them.
        String data = JSON.serialize(new Map<String, Object>{ 'answers' => all(new Map<String, Integer>{ 'who5' => 5, 'ders' => 1 }),
            'intake' => new Map<String, Object>{ 'agree' => true, 'research' => 'yes', 'veteran' => 'yes', 'branches' => new List<Object>(), 'phone' => null } });
        List<WCF_Checkin_Draft__c> ds = new List<WCF_Checkin_Draft__c>();
        for (Contact c : cs) ds.add(new WCF_Checkin_Draft__c(Key__c = c.Id + ':Baseline', Contact__c = c.Id, Wave__c = 'Baseline', Status__c = 'Submitted',
                                                             Submitted_On__c = at, Data__c = data));
        insert ds;
        return ds;
    }
    static Integer waiting() { return [SELECT COUNT() FROM WCF_Checkin_Draft__c WHERE Status__c = 'Submitted']; }

    /** 30 fit in one batch when it was measured on Dec 25 2026, and 31 lost all of them. */
    @IsTest static void aRushLosesNoCheckIn() {
        List<WCF_Checkin_Submitted__e> events = new List<WCF_Checkin_Submitted__e>();
        for (WCF_Checkin_Draft__c d : handedIn(40, System.now())) events.add(new WCF_Checkin_Submitted__e(Draft_Id__c = d.Id));
        Test.startTest();
        WCF_CheckinProcessor.handle(events);
        Integer left = waiting();
        System.assert(left > 0 && left < 40, 'stopped before a limit, with some saved: ' + left + ' left');
        for (Integer i = 0; i < 10 && waiting() > 0; i++) Test.getEventBus().deliver();
        Test.stopTest();
        System.assertEquals(0, waiting(), 'the rest went in by themselves');
        System.assertEquals(40, [SELECT COUNT() FROM WCF_Checkin_Draft__c WHERE Status__c = 'Processed']);
        System.assertEquals(40, [SELECT COUNT() FROM Assessment_Result__c WHERE Contact__r.LastName LIKE 'CheckinRush%'], 'one result each, none twice');
    }

    @IsTest static void stopsAtSixTenthsOfALimit() {
        System.assertEquals(false, WCF_CheckinProcessor.over(6, 10));
        System.assertEquals(true, WCF_CheckinProcessor.over(7, 10));
        System.assertEquals(true, WCF_CheckinProcessor.over(1, 1), 'a limit of one is one at a time');
    }

    @IsTest static void oneThatNeverGotThroughIsHandedInAgain() {
        WCF_Checkin_Draft__c old = handedIn(1, System.now().addMinutes(-20))[0];
        Id cid = who('CheckinFollow').Id;
        WCF_Checkin_Draft__c fresh = new WCF_Checkin_Draft__c(Key__c = cid + ':3-Month', Contact__c = cid, Wave__c = '3-Month', Status__c = 'Submitted',
                                                              Submitted_On__c = System.now(), Data__c = '{"answers":{}}');
        insert fresh;
        System.assertEquals(1, WCF_CheckinProcessor.again(System.now()), 'only the one that has waited');
        WCF_CheckinProcessor.again(System.now()); // twice does no harm
        Test.getEventBus().deliver();
        System.assertEquals('Processed', [SELECT Status__c FROM WCF_Checkin_Draft__c WHERE Id = :old.Id].Status__c);
        System.assertEquals('Submitted', [SELECT Status__c FROM WCF_Checkin_Draft__c WHERE Id = :fresh.Id].Status__c);
        System.assertEquals(1, [SELECT COUNT() FROM Assessment_Result__c WHERE Contact__c = :old.Contact__c]);
        System.assertEquals(0, WCF_CheckinProcessor.again(System.now()));
    }

    // ---------------- past check-ins ----------------
    static Map<String, Object> past(Id cid) { return call('GET', 'past', new Map<String, String>{ 'contact' => cid }, null); }

    @IsTest static void pastShowsTheirOwnLettersAndNothingElse() {
        Contact fay = who('CheckinFollow'), ina = who('CheckinIntake');
        insert new List<Assessment_Result__c>{
            new Assessment_Result__c(Contact__c = fay.Id, Assessment_Wave__c = '30-Day', Administration_Date__c = Date.today().addDays(-20),
                Interpretation_Status__c = 'Success', Participant_Interpretation__c = 'Letter for Fay', PCL5_Total__c = 77),
            new Assessment_Result__c(Contact__c = fay.Id, Assessment_Wave__c = 'Course Completion', Administration_Date__c = Date.today().addDays(-50),
                Interpretation_Status__c = 'Manual_Review', Participant_Interpretation__c = 'Not sent yet'),
            new Assessment_Result__c(Contact__c = ina.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today(),
                Interpretation_Status__c = 'Success', Participant_Interpretation__c = 'Letter for Ina')
        };
        Map<String, Object> f = past(fay.Id);
        System.assertEquals(200, f.get('_status'));
        System.assertEquals((String) fay.Id, f.get('contactId'));
        List<Object> ls = (List<Object>) f.get('letters');
        System.assertEquals(3, ls.size());
        List<String> seen = new List<String>();
        for (Object o : ls) {
            Map<String, Object> l = (Map<String, Object>) o;
            System.assertEquals(new Set<String>{ 'wave', 'on', 'text' }, l.keySet());
            seen.add(l.get('wave') + '=' + l.get('text'));
        }
        System.assertEquals(new List<String>{ '30-Day=Letter for Fay', 'Course Completion=null', 'Baseline=null' }, seen, 'newest first, and only a letter that was sent');
        System.assertEquals(String.valueOf(Date.today().addDays(-20)), ((Map<String, Object>) ls[0]).get('on'));
        String all = JSON.serialize(f);
        System.assert(!all.contains('Ina') && !all.contains('Not sent yet'), all);
        System.assertEquals(0, ((List<Object>) past(who('CheckinWithdrawn').Id).get('letters')).size());
    }

    @IsTest static void pastBringsWholeLessonsOnly() {
        insert new List<WCF_Form_Text__c>{
            new WCF_Form_Text__c(Key__c = 'lesson.hike.title', Text__c = 'Pack light'), new WCF_Form_Text__c(Key__c = 'lesson.hike.week', Text__c = '2'),
            new WCF_Form_Text__c(Key__c = 'lesson.hike.areas', Text__c = 'Resilience'), new WCF_Form_Text__c(Key__c = 'lesson.hike.body', Text__c = 'Made-up words.'),
            new WCF_Form_Text__c(Key__c = 'lesson.half.title', Text__c = 'No body yet'), new WCF_Form_Text__c(Key__c = 'lesson.hike.note', Text__c = 'not a part')
        };
        System.assertEquals(new List<Object>{ new Map<String, Object>{ 'key' => 'hike', 'title' => 'Pack light', 'week' => '2', 'areas' => 'Resilience', 'body' => 'Made-up words.' } },
            past(who('CheckinFollow').Id).get('lessons'));
        System.assertEquals('open', form(who('CheckinFollow').Id).get('state'), 'the form reads only its own wording');
    }

    @IsTest static void pastRefusesAnythingElse() {
        Id cid = who('CheckinFollow').Id;
        System.assertEquals(400, call('GET', 'past', new Map<String, String>{ 'contact' => 'x' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'past', new Map<String, String>{ 'contact' => cid, 'wave' => '30-Day' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'past', null, null).get('_status'));
        System.assertEquals(404, call('POST', 'past', null, new Map<String, Object>{ 'contact' => cid }).get('_status'));
        Contact gone = new Contact(LastName = 'CheckinGone');
        insert gone;
        Id was = gone.Id;
        delete gone;
        System.assertEquals(404, past(was).get('_status'));
    }
}
