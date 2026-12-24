/** One-on-one training from both sides: WCF_MemberTrainingSessions (the handler) and WCF_AppTrainingSessions (the trainer). */
@IsTest
private class WCF_TrainingSessionsTest {
    static final String LINK = 'https://us06web.zoom.us/j/12345678901?pwd=abc.1';
    static final List<String> ROLE = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Training_Staff' };
    static final String TOPIC = WCF_AppTrainingSessions.topics()[0];

    @TestSetup static void data() {
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Lee', LastName = 'ZZTESTSessionOne', Email = 'zztest.session.one@example.org'),
            new Contact(FirstName = 'Max', LastName = 'ZZTESTSessionTwo', Email = 'zztest.session.two@example.org'), new Contact(FirstName = 'Cy', LastName = 'ZZTESTSessionNone') };
        insert cs;
        List<Dog__c> ds = new List<Dog__c>{ new Dog__c(Name = 'ZZTEST Ranger'), new Dog__c(Name = 'ZZTEST Scout') };
        insert ds;
        insert new List<Placement__c>{ new Placement__c(Dog__c = ds[0].Id, Recipient__c = cs[0].Id, Placement_Status__c = 'Active'),
            new Placement__c(Dog__c = ds[1].Id, Recipient__c = cs[1].Id, Placement_Status__c = 'Active') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last].Id; }
    static Id dog(String name) { return [SELECT Id FROM Dog__c WHERE Name = :name].Id; }

    static Map<String, Object> call(Boolean staff, String verb, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = (staff ? '/services/apexrest/wcfapp/v1/training-sessions/' : '/services/apexrest/wcfmembertrainsession/v1/') + path;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (staff && verb == 'GET') WCF_AppTrainingSessions.doGet();
        else if (staff) WCF_AppTrainingSessions.doPost();
        else if (verb == 'GET') WCF_MemberTrainingSessions.doGet();
        else WCF_MemberTrainingSessions.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> mine(Id person) { return call(false, 'GET', 'mine', new Map<String, String>{ 'contact' => person }, null); }
    static Map<String, Object> member(String path, Id person, Map<String, Object> more) {
        Map<String, Object> b = new Map<String, Object>{ 'contact' => person };
        b.putAll(more);
        return call(false, 'POST', path, null, b);
    }
    static Map<String, Object> ask(Id person, Id dogId) {
        return member('ask', person, new Map<String, Object>{ 'dog' => dogId, 'topics' => new List<String>{ TOPIC }, 'ask' => ' Pulls near other dogs ', 'days' => new List<String>{ 'Wed', 'Mon' }, 'times' => new List<String>{ 'Evening' } });
    }
    static Map<String, Object> first(Map<String, Object> a) { return (Map<String, Object>) ((List<Object>) a.get('sessions'))[0]; }
    static Integer many(Map<String, Object> a) { return ((List<Object>) a.get('sessions')).size(); }
    static Map<String, Object> one(Id sid) { return call(true, 'GET', 'one', new Map<String, String>{ 'id' => sid }, null); }
    static Map<String, Object> plan(Id sid, Object rev, Id trainer, String link, Integer inDays) {
        return call(true, 'POST', 'schedule', null, new Map<String, Object>{ 'id' => sid, 'rev' => rev, 'startsAt' => System.now().addDays(inDays).formatGmt('yyyy-MM-dd\'T\'HH:mm') + ':00Z',
            'minutes' => 30, 'trainer' => trainer, 'link' => link });
    }
    static Map<String, Object> write(Id sid, Object rev, String next, Boolean share) {
        return call(true, 'POST', 'notes', null, new Map<String, Object>{ 'id' => sid, 'rev' => rev, 'rough' => 'staff only words', 'workedOn' => 'Heel past a dog', 'howItWent' => null, 'practiceNext' => next, 'watchFor' => '', 'share' => share });
    }

    @IsTest static void fromAskToSharedNotes() {
        Id lee = who('ZZTESTSessionOne'), ranger = dog('ZZTEST Ranger');
        Map<String, Object> a = mine(lee);
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals(0, many(a));
        a = ask(lee, ranger);
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals('Pulls near other dogs', first(a).get('ask'));
        System.assertEquals(new List<Object>{ 'Mon', 'Wed' }, first(a).get('days'), 'in the order of the week');
        System.assertEquals('already_asked', ask(lee, ranger).get('error'));
        Id sid = (Id) first(a).get('id');
        User t = WCF_AppTestRoles.staff('sess', ROLE), plain = WCF_AppTestRoles.staff('sesspl', new List<String>{ WCF_AppTestRoles.APP });
        Test.startTest();
        System.runAs(t) {
            Map<String, Object> l = call(true, 'GET', 'list', null, null);
            System.assertEquals(1, many(l), JSON.serialize(l));
            System.assertEquals('Lee ZZTESTSessionOne', first(l).get('person'));
            Boolean me = false;
            for (Object o : (List<Object>) l.get('trainers')) if (((Map<String, Object>) o).get('id') == t.Id) me = ((Map<String, Object>) o).get('me') == true;
            System.assert(me, 'the trainer can pick themselves');
            Object rev = one(sid).get('rev');
            System.assertEquals('bad_link', plan(sid, rev, t.Id, 'https://zoom.us.example.org/j/1', 3).get('error'));
            System.assertEquals('bad_link', plan(sid, rev, t.Id, 'https://us06web.zoom.us/s/1?zak=host', 3).get('error'), 'the host link starts the meeting as WCF');
            System.assertEquals('bad_time', plan(sid, rev, t.Id, LINK, -1).get('error'));
            System.assertEquals('bad_trainer', plan(sid, rev, plain.Id, LINK, 3).get('error'));
            System.assertEquals('changed', plan(sid, 'old', t.Id, LINK, 3).get('error'));
            Map<String, Object> s = plan(sid, rev, t.Id, LINK, 3);
            System.assertEquals(200, s.get('_status'), JSON.serialize(s));
            System.assertEquals('Scheduled', s.get('status'));
            System.assertEquals('zztest.session.one@example.org', s.get('email'));
            System.assertEquals('not_yet', write(sid, s.get('rev'), 'Ten steps', true).get('error'));
            s = write(sid, s.get('rev'), 'Ten steps', false);
            System.assertEquals(200, s.get('_status'), JSON.serialize(s));
        }
        a = mine(lee);
        System.assertEquals(LINK, first(a).get('link'));
        System.assertEquals(null, first(a).get('practiceNext'), 'a draft is not shown');
        System.assert(!JSON.serialize(a).contains('staff only') && !JSON.serialize(a).contains(t.LastName), JSON.serialize(a));
        update new WCF_Training_Session__c(Id = sid, Starts_At__c = System.now().addHours(-2));
        System.assertEquals('too_late', member('cancel', lee, new Map<String, Object>{ 'session' => sid }).get('error'));
        System.runAs(t) {
            Object rev = one(sid).get('rev');
            Map<String, Object> s = write(sid, rev, 'Ten steps\nThen twenty', true);
            System.assertEquals('Done', s.get('status'), JSON.serialize(s));
            System.assertEquals('already_shared', write(sid, s.get('rev'), 'x', false).get('error'));
            System.assertEquals('closed', call(true, 'POST', 'cancel', null, new Map<String, Object>{ 'id' => sid, 'rev' => s.get('rev') }).get('error'));
        }
        a = mine(lee);
        System.assertEquals('Ten steps\nThen twenty', first(a).get('practiceNext'));
        System.assertEquals(false, first(a).get('seen'));
        System.assertEquals(null, first(a).get('link'));
        System.assert(!JSON.serialize(a).contains('staff only'), 'rough notes stay with staff');
        System.assertEquals(true, first(member('seen', lee, new Map<String, Object>{ 'session' => sid })).get('seen'));
        System.assertEquals(200, ask(lee, ranger).get('_status'), 'they can ask again once one is done');
        System.runAs(t) {
            Id again = [SELECT Id FROM WCF_Training_Session__c WHERE Status__c = 'Asked'].Id;
            System.assertEquals(1, ((List<Object>) one(again).get('earlier')).size(), 'what was shared before about this dog');
        }
        Test.stopTest();
    }

    @IsTest static void anotherTimeOrCalledOff() {
        Id lee = who('ZZTESTSessionOne');
        ask(lee, dog('ZZTEST Ranger'));
        WCF_Training_Session__c s = [SELECT Id FROM WCF_Training_Session__c];
        System.assertEquals('too_late', member('time', lee, new Map<String, Object>{ 'session' => s.Id }).get('error'), 'nothing is set yet');
        update new WCF_Training_Session__c(Id = s.Id, Status__c = 'Scheduled', Starts_At__c = System.now().addDays(1), Minutes__c = 30, Meeting_Link__c = LINK);
        Map<String, Object> a = member('time', lee, new Map<String, Object>{ 'session' => s.Id, 'days' => new List<String>{ 'Fri' }, 'times' => null });
        System.assertEquals('Asked', first(a).get('status'), JSON.serialize(a));
        System.assertEquals(true, first(a).get('newTime'));
        System.assertEquals(null, first(a).get('link'));
        update new Contact(Id = lee, HasOptedOutOfEmail = true);
        System.runAs(WCF_AppTestRoles.staff('sess', ROLE)) {
            Map<String, Object> off = call(true, 'POST', 'cancel', null, new Map<String, Object>{ 'id' => s.Id, 'rev' => one(s.Id).get('rev') });
            System.assertEquals('Cancelled', off.get('status'), JSON.serialize(off));
            System.assertEquals(null, off.get('email'), 'someone who opted out is not written to');
        }
        System.assertEquals('Cancelled', first(mine(lee)).get('status'), 'the handler sees WCF called it off');
        a = ask(lee, dog('ZZTEST Ranger'));
        Id again = [SELECT Id FROM WCF_Training_Session__c WHERE Status__c = 'Asked'].Id;
        a = member('cancel', lee, new Map<String, Object>{ 'session' => again });
        System.assertEquals(1, many(a), 'one they took back themselves is gone from their page');
    }

    @IsTest static void onlyTheirOwn() {
        Id lee = who('ZZTESTSessionOne'), max = who('ZZTESTSessionTwo'), cy = who('ZZTESTSessionNone');
        ask(lee, dog('ZZTEST Ranger'));
        Id sid = [SELECT Id FROM WCF_Training_Session__c].Id;
        System.assertEquals(0, many(mine(max)));
        for (String path : new List<String>{ 'cancel', 'time', 'seen' }) System.assertEquals(404, member(path, max, new Map<String, Object>{ 'session' => sid }).get('_status'), path);
        System.assertEquals('not_your_dog', ask(max, dog('ZZTEST Ranger')).get('error'));
        System.assertEquals('not_your_dog', ask(cy, dog('ZZTEST Ranger')).get('error'));
        System.assertEquals('empty', member('ask', max, new Map<String, Object>{ 'dog' => dog('ZZTEST Scout'), 'topics' => new List<String>() }).get('error'));
        for (Map<String, Object> bad : new List<Map<String, Object>>{
                new Map<String, Object>{ 'dog' => dog('ZZTEST Scout'), 'topics' => new List<String>{ 'Made up' } },
                new Map<String, Object>{ 'dog' => dog('ZZTEST Scout'), 'topics' => new List<String>{ TOPIC }, 'days' => 'Mon' },
                new Map<String, Object>{ 'dog' => dog('ZZTEST Scout'), 'ask' => 'x'.repeat(1001) },
                new Map<String, Object>{ 'dog' => dog('ZZTEST Scout'), 'ask' => 'x', 'trainer' => UserInfo.getUserId() } })
            System.assertEquals('bad_request', member('ask', max, bad).get('error'), JSON.serialize(bad));
        System.assertEquals(400, mine(sid).get('_status'));
        System.assertEquals(404, call(false, 'GET', 'other', new Map<String, String>{ 'contact' => lee }, null).get('_status'));
        // A dog that isn't matched with them any more takes its sessions off their page.
        update new Placement__c(Id = [SELECT Id FROM Placement__c WHERE Recipient__c = :lee].Id, Placement_Status__c = 'Ended');
        System.assertEquals(0, many(mine(lee)));
        System.assertEquals(404, member('cancel', lee, new Map<String, Object>{ 'session' => sid }).get('_status'));
    }

    @IsTest static void onlyTrainersAndNeverTheirOwn() {
        Id lee = who('ZZTESTSessionOne');
        ask(lee, dog('ZZTEST Ranger'));
        Id sid = [SELECT Id FROM WCF_Training_Session__c].Id;
        System.runAs(WCF_AppTestRoles.account('sessno', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call(true, 'GET', 'list', null, null).get('_status'));
            System.assertEquals(403, call(true, 'POST', 'cancel', null, new Map<String, Object>{ 'id' => sid }).get('_status'));
        }
        User t = WCF_AppTestRoles.staff('sess', ROLE);
        update new Contact(Id = lee, WCF_Staff_User__c = t.Id);
        WCF_AppSafety.reset();
        System.runAs(t) {
            System.assertEquals(0, many(call(true, 'GET', 'list', null, null)));
            System.assertEquals(404, one(sid).get('_status'));
            System.assertEquals(400, one(lee).get('_status'));
            System.assertEquals(404, call(true, 'GET', 'other', null, null).get('_status'));
        }
    }
}
