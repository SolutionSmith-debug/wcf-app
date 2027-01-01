/** Outreach volunteers (WCF_OutreachVolunteers): only someone staff named has the page, they reach only their own, and an inquiry handed over never shows anyone in a program. */
@IsTest
private class WCF_OutreachVolunteersTest {
    static final String V = '2026-01-01', M = '/wcfmemberoutreach/v1/', S = '/wcfapp/v1/outreach-volunteers/', TRACK = 'WCF_Community_Track';
    static Integer pressed = 0;

    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Vee', LastName = 'ZZTEST Vol', Email = 'zz.ov.vol@example.com'), new Contact(FirstName = 'Oz', LastName = 'ZZTEST Other', Email = 'zz.ov.other@example.com'),
            new Contact(FirstName = 'Hal', LastName = 'ZZTEST Helper', Email = 'zz.ov.helper@example.com', MobilePhone = '555-010-3000'), new Contact(FirstName = 'Pat', LastName = 'ZZTEST Program', Email = 'zz.ov.program@example.com', Interest_Status__c = 'Interested') };
        insert new List<Lead>{ new Lead(FirstName = 'Lee', LastName = 'ZZTEST Lead', Company = 'ZZTEST', Email = 'zz.ov.lead@example.com', Phone = '555-010-4000'),
            new Lead(FirstName = 'Pat', LastName = 'ZZTEST Twin', Company = 'ZZTEST', Email = 'ZZ.OV.program@example.com') };
        delete [SELECT Id FROM WCF_Outreach__c WHERE Contact__r.LastName LIKE 'ZZTEST%' OR Lead__r.LastName LIKE 'ZZTEST%'];
        insert new List<WCF_Outreach__c>{
            new WCF_Outreach__c(Lead__c = lead('Lead'), Reason__c = 'Website Inquiry', Status__c = 'Pending Outreach', Opened_On__c = System.now(), Details__c = 'Contact Us form. Message: How can my office help?'),
            new WCF_Outreach__c(Lead__c = lead('Twin'), Reason__c = 'Partnership Inquiry', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = who('Helper'), Reason__c = 'Volunteer Application', Status__c = 'Pending Outreach', Opened_On__c = System.now()),
            new WCF_Outreach__c(Contact__c = who('Program'), Reason__c = 'Volunteer Application', Status__c = 'Pending Outreach', Opened_On__c = System.now()) };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static Id lead(String last) { return [SELECT Id FROM Lead WHERE LastName = :('ZZTEST ' + last)].Id; }
    static Id about(String last) { return [SELECT Id FROM WCF_Outreach__c WHERE Lead__r.LastName = :('ZZTEST ' + last) OR Contact__r.LastName = :('ZZTEST ' + last)].Id; }
    static String logOf(Id oid) { return [SELECT Log__c FROM WCF_Outreach__c WHERE Id = :oid].Log__c; }
    static String key() { return 'zztest-outreach-key-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static String day(Integer n) { return String.valueOf(WCF_Fitness.today().addDays(n)); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean staff = uri.startsWith('/wcfapp/');
        if (verb == 'GET') { if (staff) WCF_AppOutreachVolunteers.doGet(); else WCF_MemberOutreach.doGet(); }
        else { if (staff) WCF_AppOutreachVolunteers.doPost(); else WCF_MemberOutreach.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> mine(Id c, Integer expected) { return call('GET', M + 'mine', new Map<String, String>{ 'contact' => c, 'terms' => V }, null, expected); }
    static Map<String, Object> did(String route, Id c, Map<String, Object> b, Integer expected) {
        Map<String, Object> all = new Map<String, Object>{ 'contact' => c, 'terms' => V };
        all.putAll(b);
        return call('POST', M + route, null, all, expected);
    }
    static Map<String, Object> staff(String route, Map<String, Object> b, Integer expected) { return call('POST', S + route, null, b, expected); }
    static Map<String, Object> look(String route, Id id, Integer expected) { return call('GET', S + route, id == null ? null : new Map<String, String>{ 'id' => id }, null, expected); }
    static Map<String, Object> met(String who) {
        return new Map<String, Object>{ 'day' => day(-1), 'how' => 'call', 'kind' => 'business', 'who' => who, 'people' => 3, 'result' => 'interested', 'notes' => null, 'wants' => false, 'reach' => null, 'saveKey' => key() };
    }
    static Map<String, Object> handing(Id oid, Id to) { return new Map<String, Object>{ 'outreach' => oid, 'id' => to, 'details' => 'Please call this week.', 'due' => day(5), 'key' => key() }; }
    static List<Object> rows(Map<String, Object> r, String k) { return (List<Object>) r.get(k); }
    static Map<String, Object> at(Map<String, Object> r, String k, Integer i) { return (Map<String, Object>) rows(r, k)[i]; }
    /** Named and agreed, without spending queries on the routes that do it. */
    static void ready(Id c) {
        insert new WCF_Outreach_Volunteer__c(Contact__c = c, Active__c = true, Since__c = WCF_Fitness.today());
        insert new WCF_Volunteer_Agreement__c(Contact__c = c, Agreed_On__c = System.now(), Version__c = V, Wording__c = 'I agree.', Source__c = 'WCF app');
    }

    @IsTest static void onlySomeoneStaffNamedHasThePage() {
        Id vol = who('Vol'), other = who('Other');
        mine(vol, 403);
        System.assertEquals('not_named', did('save', vol, met('Dock Cafe'), 403).get('error'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Volunteer_Agreement__c WHERE Contact__c = :vol], 'nothing is agreed to on the way');
        System.runAs(WCF_AppTestRoles.onTrack('ovname', TRACK)) {
            Map<String, Object> r = staff('add', new Map<String, Object>{ 'id' => vol }, 200);
            System.assertEquals(true, ((Map<String, Object>) r.get('named')).get('active'));
            staff('add', new Map<String, Object>{ 'id' => vol }, 200);
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Outreach_Volunteer__c WHERE Contact__c = :vol], 'named once');
        Map<String, Object> first = mine(vol, 200);
        System.assertEquals(new List<Object>{ vol, null, false, false }, new List<Object>{ first.get('contactId'), first.get('agreedVersion'), first.get('agreed'), first.containsKey('tasks') });
        System.assertEquals('agree_first', did('save', vol, met('Dock Cafe'), 409).get('error'));
        System.assertEquals(true, did('agree', vol, new Map<String, Object>{ 'wording' => 'I agree.' }, 200).get('agreed'));
        did('save', vol, met('Dock Cafe'), 200);
        mine(other, 403);
        call('GET', M + 'mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', M + 'all', new Map<String, String>{ 'contact' => vol }, null, 404);
        did('hand', vol, new Map<String, Object>(), 404);
    }

    @IsTest static void whatTheyRecordIsTheirsUntilWcfFollowedUp() {
        Id vol = who('Vol'), other = who('Other');
        ready(vol);
        ready(other);
        Map<String, Object> f = met('Dock Cafe');
        f.putAll(new Map<String, Object>{ 'wants' => true, 'reach' => 'Ask for Sam', 'next' => day(7) });
        Map<String, Object> r = did('save', vol, f, 200);
        System.assertEquals(1, rows(did('save', vol, f, 200), 'entries').size(), 'the same press saves once');
        System.assertEquals('Go back to Dock Cafe', at(r, 'tasks', 0).get('title'));
        System.assertEquals(false, at(r, 'tasks', 0).get('fromWcf'));
        System.assertEquals(1, rows(mine(vol, 200), 'tasks').size());
        System.assertEquals(0, rows(mine(other, 200), 'entries').size());
        Map<String, Object> total = (Map<String, Object>) ((Map<String, Object>) r.get('totals')).get('month');
        System.assertEquals(new List<Object>{ 1, 3 }, new List<Object>{ total.get('records'), total.get('people') });
        Id eid = (Id) at(r, 'entries', 0).get('id');
        Map<String, Object> change = met('The Dock Cafe');
        change.putAll(new Map<String, Object>{ 'id' => eid, 'wants' => true, 'reach' => 'Ask for Sam', 'people' => null });
        change.remove('saveKey');
        did('save', other, change, 404);
        System.assertEquals('The Dock Cafe', at(did('save', vol, change, 200), 'entries', 0).get('who'));

        User cr = WCF_AppTestRoles.onTrack('ovread', TRACK);
        Test.startTest();
        System.runAs(cr) {
            Map<String, Object> w = (Map<String, Object>) WCF_AppOutreachVolunteers.waiting()[0];
            System.assertEquals('Vee ZZTEST Vol', w.get('who'));
            System.assert(!JSON.serialize(w).contains('Dock'), 'never whom they met');
            Map<String, Object> all = look('list', null, 200);
            System.assertEquals('Ask for Sam', at(all, 'asks', 0).get('reach'));
            System.assertEquals(new List<Object>{ 1, 1, day(-1) }, new List<Object>{ named(all, vol).get('open'), named(all, vol).get('records'), named(all, vol).get('last') });
            System.assert(at(staff('handled', new Map<String, Object>{ 'record' => eid }, 200), 'entries', 0).get('handledBy') != null);
            System.assertEquals(0, WCF_AppOutreachVolunteers.waiting().size());
        }
        System.assert(at(mine(vol, 200), 'entries', 0).get('handledOn') != null && !at(mine(vol, 200), 'entries', 0).containsKey('handledBy'), 'that WCF did, never who');
        System.assertEquals('handled', did('save', vol, change, 409).get('error'));
        System.assertEquals('handled', did('remove', vol, new Map<String, Object>{ 'id' => eid }, 409).get('error'));
        Test.stopTest();
    }
    static Map<String, Object> named(Map<String, Object> all, Id c) {
        for (Object o : rows(all, 'people')) if (((Map<String, Object>) o).get('personId') == c) return (Map<String, Object>) o;
        return null;
    }

    @IsTest static void tasksFromWcfAndTheirOwn() {
        Id vol = who('Vol');
        ready(vol);
        System.runAs(WCF_AppTestRoles.onTrack('ovtask', TRACK)) {
            Map<String, Object> t = new Map<String, Object>{ 'id' => vol, 'title' => 'Bring flyers to the library', 'details' => 'Box in the office', 'due' => day(3), 'key' => key() };
            staff('task', t, 200);
            System.assertEquals(1, rows(staff('task', t, 200), 'tasks').size(), 'the same press gives one task');
            t.putAll(new Map<String, Object>{ 'due' => day(-1), 'key' => key() });
            System.assertEquals('bad_day', staff('task', t, 400).get('error'));
            t.putAll(new Map<String, Object>{ 'due' => null, 'id' => who('Other') });
            System.assertEquals('not_named', staff('task', t, 409).get('error'));
        }
        Id tid = (Id) at(mine(vol, 200), 'tasks', 0).get('id');
        System.assertEquals('from_wcf', did('drop', vol, new Map<String, Object>{ 'id' => tid }, 409).get('error'), 'theirs to do, not to take off');
        did('back', vol, new Map<String, Object>{ 'id' => tid, 'note' => null }, 400);
        Map<String, Object> f = met('The library');
        f.putAll(new Map<String, Object>{ 'task' => tid, 'finish' => true });
        Map<String, Object> r = did('save', vol, f, 200);
        System.assertEquals(new List<Object>{ 0, 1, 'Bring flyers to the library' }, new List<Object>{ rows(r, 'tasks').size(), rows(r, 'done').size(), at(r, 'entries', 0).get('task') });
        Test.startTest();
        System.assertEquals(1, rows(did('done', vol, new Map<String, Object>{ 'id' => tid, 'done' => false, 'note' => null }, 200), 'tasks').size(), 'ticked by mistake');
        System.assertEquals('Left ten', at(did('done', vol, new Map<String, Object>{ 'id' => tid, 'done' => true, 'note' => 'Left ten' }, 200), 'done', 0).get('note'));
        did('done', vol, new Map<String, Object>{ 'id' => tid, 'done' => true, 'note' => null }, 409);
        Map<String, Object> own = new Map<String, Object>{ 'title' => 'Call the gym', 'details' => null, 'due' => null, 'saveKey' => key() };
        Id oid = (Id) at(did('task', vol, own, 200), 'tasks', 0).get('id');
        did('drop', vol, new Map<String, Object>{ 'id' => oid }, 200);
        WCF_OutreachVolunteers.openLimit = 0;
        own.put('saveKey', key());
        System.assertEquals('too_many', did('task', vol, own, 409).get('error'));
        Test.stopTest();
    }

    @IsTest static void badFormsAreRefusedAndADayHasALimit() {
        Id vol = who('Vol');
        ready(vol);
        for (Map<String, Object> wrong : new List<Map<String, Object>>{ new Map<String, Object>{ 'day' => day(1) }, new Map<String, Object>{ 'day' => day(-61) }, new Map<String, Object>{ 'how' => 'mail' }, new Map<String, Object>{ 'kind' => null },
                new Map<String, Object>{ 'who' => ' ' }, new Map<String, Object>{ 'people' => 0 }, new Map<String, Object>{ 'result' => 'won' }, new Map<String, Object>{ 'wants' => true }, new Map<String, Object>{ 'reach' => 'Sam' }, new Map<String, Object>{ 'finish' => true } }) {
            Map<String, Object> f = met('Dock Cafe');
            f.putAll(wrong);
            did('save', vol, f, 400);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Volunteer_Outreach__c]);
        delete [SELECT Id FROM WCF_Community_Setting__c];
        WCF_Forum.Config c = WCF_Forum.config();
        WCF_OutreachVolunteers.dayLimit = 1;
        Map<String, Object> f = met('Dock Cafe');
        f.put('notes', 'Well, ' + c.phrases[0] + '.');
        System.assertEquals(true, did('save', vol, f, 200).get('support'), 'the writer sees the crisis lines');
        did('save', vol, f, 200);
        System.assertEquals('enough', did('save', vol, met('Dock Cafe'), 409).get('error'));
    }

    @IsTest static void anInquiryHandedOverStaysStaffWork() {
        Id vol = who('Vol'), other = who('Other'), oid = about('Lead');
        ready(vol);
        ready(other);
        User cr = WCF_AppTestRoles.onTrack('ovhand', TRACK);
        System.runAs(cr) {
            Map<String, Object> h = look('hand', oid, 200);
            System.assertEquals(new List<Object>{ null, false, 2 }, new List<Object>{ h.get('holder'), h.get('stays'), rows(h, 'volunteers').size() });
            System.assertEquals('Contact Us form. Message: How can my office help?', h.get('message'), 'staff read what the volunteer would, before they hand it over');
            Map<String, Object> f = handing(oid, vol);
            staff('hand', f, 200);
            System.assertEquals('Vee ZZTEST Vol', ((Map<String, Object>) staff('hand', f, 200).get('holder')).get('name'));
            System.assertEquals('with_volunteer', staff('hand', handing(oid, other), 409).get('error'));
            System.assertEquals('Vee ZZTEST Vol', WCF_AppApi.item(WCF_AppApi.loadAsUser(oid)).get('withVolunteer'));
        }
        System.assertEquals(1, logOf(oid).countMatches('Handed to Vee ZZTEST Vol, outreach volunteer'));
        Map<String, Object> t = at(mine(vol, 200), 'tasks', 0), q = (Map<String, Object>) t.get('inquiry');
        System.assertEquals(new List<Object>{ 'Lee ZZTEST Lead', '555-010-4000', 'zz.ov.lead@example.com', 'Contact Us form. Message: How can my office help?' }, new List<Object>{ q.get('name'), q.get('phone'), q.get('email'), q.get('message') });
        System.assert(!JSON.serialize(t).contains(oid) && !q.containsKey('log') && !q.containsKey('status'), 'who and what they asked, nothing else');
        System.assertEquals(0, rows(mine(other, 200), 'tasks').size());
        Test.startTest();
        Map<String, Object> f = met('Lee ZZTEST Lead');
        f.putAll(new Map<String, Object>{ 'task' => t.get('id'), 'finish' => true, 'notes' => 'Wants\nten flyers' });
        Map<String, Object> r = did('save', vol, f, 200);
        System.assert(!JSON.serialize(r).contains('555-010-4000'), 'the number goes once it is done');
        WCF_Outreach__c o = [SELECT Status__c, Log__c, Last_Update_By__c FROM WCF_Outreach__c WHERE Id = :oid];
        System.assertEquals('Pending Outreach', o.Status__c, 'only staff finish a follow-up');
        System.assertEquals('Vee ZZTEST Vol (volunteer)', o.Last_Update_By__c);
        System.assert(o.Log__c.contains('Interested. Wants ten flyers They are done with it.'), o.Log__c);
        did('done', vol, new Map<String, Object>{ 'id' => t.get('id'), 'done' => false, 'note' => null }, 409);
        Test.stopTest();
    }

    @IsTest static void aTickForAVeteranStaysWithStaff() {
        String tick = '; Veteran or first responder', rest = '; Also wants to volunteer | Message: I know a veteran; can you help?';
        for (String branch : new List<String>{ '', ' (Army)', ' (Fire/EMS (volunteer))' })
            System.assertEquals('Contact Us form' + rest, WCF_OutreachVolunteers.words(new WCF_Outreach__c(Details__c = 'Contact Us form' + tick + branch + rest)), branch);
        System.assertEquals('Contact Us form | Message: Hi', WCF_OutreachVolunteers.words(new WCF_Outreach__c(Details__c = 'Contact Us form' + tick + ' (Navy) | Message: Hi')));
        System.assertEquals('Contact Us form', WCF_OutreachVolunteers.words(new WCF_Outreach__c(Details__c = 'Contact Us form' + tick)));
        System.assertEquals(null, WCF_OutreachVolunteers.words(new WCF_Outreach__c()));
    }

    @IsTest static void anInquiryGoesBackInEveryWay() {
        Id vol = who('Vol'), oid = about('Helper'), lee = about('Lead');
        ready(vol);
        User cr = WCF_AppTestRoles.onTrack('ovback', TRACK);
        System.runAs(cr) {
            staff('hand', handing(oid, vol), 200);
            staff('hand', handing(lee, vol), 200);
        }
        Map<String, Object> r = mine(vol, 200);
        System.assertEquals('555-010-3000', ((Map<String, Object>) at(r, 'tasks', 0).get('inquiry')).get('phone'));
        System.assertEquals(1, rows(did('back', vol, new Map<String, Object>{ 'id' => at(r, 'tasks', 0).get('id'), 'note' => 'I know them' }, 200), 'tasks').size());
        System.assert(logOf(oid).contains('Vee ZZTEST Vol (volunteer) | Gave it back to WCF: I know them'));
        Test.startTest();
        update new WCF_Outreach__c(Id = lee, Status__c = WCF_Outreach.CONTACTED);
        System.assertEquals(0, rows(mine(vol, 200), 'tasks').size(), 'staff finished it, so it is over for the volunteer too');
        update new WCF_Outreach__c(Id = lee, Status__c = WCF_Outreach.PENDING);
        System.runAs(cr) {
            staff('end', new Map<String, Object>{ 'id' => vol }, 200);
            System.assertEquals(null, look('hand', lee, 200).get('holder'));
        }
        System.assert(logOf(lee).contains('Taken back from Vee ZZTEST Vol'));
        mine(vol, 403);
        Test.stopTest();
        System.assertEquals(false, WCF_OutreachVolunteers.active(vol));
    }

    @IsTest static void nobodyInAProgramIsEverHandedOver() {
        Id vol = who('Vol'), oid = about('Helper');
        ready(vol);
        System.runAs(WCF_AppTestRoles.onTrack('ovprog', TRACK)) {
            Map<String, Object> kept = look('hand', about('Program'), 200);
            System.assertEquals(new List<Object>{ true, null }, new List<Object>{ kept.get('stays'), kept.get('message') });
            System.assertEquals('stays', staff('hand', handing(about('Program'), vol), 409).get('error'));
            System.assertEquals('stays', staff('hand', handing(about('Twin'), vol), 409).get('error'), 'the same email address as someone in a program');
            staff('hand', handing(oid, vol), 200);
        }
        Test.startTest();
        System.assertEquals(1, rows(mine(vol, 200), 'tasks').size());
        update new Contact(Id = who('Helper'), Interest_Status__c = 'Interested');
        System.assertEquals(0, rows(mine(vol, 200), 'tasks').size(), 'someone who joins a program later is hidden from then on');
        System.assertEquals(new Set<Id>{ oid }, WCF_OutreachVolunteers.staysWithStaff(new List<WCF_Outreach__c>{ WCF_OutreachVolunteers.followUp(oid) }));
        update new WCF_Outreach__c(Id = about('Lead'), Reason__c = 'Service Dog Application');
        System.assertEquals(1, WCF_OutreachVolunteers.staysWithStaff(new List<WCF_Outreach__c>{ WCF_OutreachVolunteers.followUp(about('Lead')) }).size(), 'only the three kinds of inquiry');
        Test.stopTest();
    }

    @IsTest static void onlyCommunityRelationsAndSuperAdminsManageThem() {
        Id vol = who('Vol');
        ready(vol);
        for (User u : new List<User>{ WCF_AppTestRoles.onTrack('ovfac', 'WCF_Facilitator_Track'), WCF_AppTestRoles.staff('ovplain', new List<String>{ WCF_AppTestRoles.APP }) }) System.runAs(u) {
            look('list', null, 403);
            look('person', vol, 403);
            staff('end', new Map<String, Object>{ 'id' => vol }, 403);
            System.assertEquals(null, WCF_AppOutreachVolunteers.waiting(), 'nothing says that a list exists');
        }
        User boss = WCF_AppTestRoles.staff('ovboss', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        System.runAs(boss) {
            System.assertEquals('Vee ZZTEST Vol', look('person', vol, 200).get('name'));
            staff('nothing', new Map<String, Object>{ 'id' => vol }, 404);
            staff('add', new Map<String, Object>{ 'id' => 'nope' }, 400);
        }
    }
}
