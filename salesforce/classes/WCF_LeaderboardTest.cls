/** The leaderboard: nothing shows before an admin approves it, every member sees it after that, and each member changes only their own. */
@IsTest
private class WCF_LeaderboardTest {
    static final String KEY = 'proof/01234567-89ab-4cde-8f01-23456789abcd';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two'), new Contact(FirstName = 'Cy', LastName = 'ZZTEST Still'),
            new Contact(FirstName = 'Di', LastName = 'ZZTEST Mate'), new Contact(FirstName = 'Ed', LastName = 'ZZTEST Away'), new Contact(FirstName = 'Flo', LastName = 'ZZTEST None') };
        insert cs;
        // Inserted Active so no certificate automation starts; a Completed enrollment makes a graduate.
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Leaders', Status__c = 'Active', Start_Date__c = Date.today().addDays(-200), Capacity__c = 12);
        Cohort__c now = new Cohort__c(Name = 'ZZTEST Now', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        Cohort__c other = new Cohort__c(Name = 'ZZTEST Other', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10), Capacity__c = 12);
        insert new List<Cohort__c>{ c, now, other };
        insert new List<Program_Enrollment__c>{ new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Completed'), new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = now.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = now.Id, Status__c = 'Active'), new Program_Enrollment__c(Contact__c = cs[4].Id, Cohort__c = other.Id, Status__c = 'Active') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static String day(Integer back) { return String.valueOf(WCF_Fitness.today().addDays(-back)); }
    static User admin() { return WCF_AppTestRoles.staff('leadadmin', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }

    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        Boolean member = uri.startsWith('/wcfmemberleaders');
        if (verb == 'GET') { if (member) WCF_MemberLeaderboard.doGet(); else WCF_AppLeaderboard.doGet(); }
        else { if (member) WCF_MemberLeaderboard.doPost(); else WCF_AppLeaderboard.doPost(); }
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> board(Id c, Integer expected) { return call('GET', '/wcfmemberleaders/v1/board', new Map<String, String>{ 'contact' => c }, null, expected); }
    static Map<String, Object> result(Id c, String event, Integer mark) {
        return new Map<String, Object>{ 'contact' => c, 'event' => event, 'list' => 'Men', 'mark' => mark, 'date' => day(1), 'version' => '1', 'key' => KEY, 'type' => 'video/mp4' };
    }
    static Map<String, Object> post(Map<String, Object> b, Integer expected) { return call('POST', '/wcfmemberleaders/v1/send', null, b, expected); }
    static Map<String, Object> staff(String route, Object rid, String reason, Integer expected) {
        return call('POST', '/wcfleaders/v1/' + route, null, new Map<String, Object>{ 'id' => rid, 'reason' => reason }, expected);
    }
    static Integer size(Map<String, Object> d, String k) { return ((List<Object>) d.get(k)).size(); }
    static WCF_Leader_Result__c only() { return [SELECT Id, State__c, Reason__c, Proof_Key__c, Mark__c, Decided_By__c FROM WCF_Leader_Result__c]; }

    @IsTest static void nothingShowsUntilAnAdminApprovesIt() {
        Id one = who('One'), two = who('Two');
        System.assertEquals(true, post(result(one, 'squat', 225), 200).get('sent'));
        System.assertEquals('waiting', post(result(one, 'squat', 235), 409).get('error'));
        System.assertEquals(0, size(board(two, 200), 'rows'), 'nobody sees a waiting one');
        System.assertEquals('Waiting', ((Map<String, Object>) ((List<Object>) board(one, 200).get('mine'))[0]).get('state'));
        System.runAs(admin()) {
            Map<String, Object> got = call('GET', '/wcfleaders/v1/list', null, null, 200), row = (Map<String, Object>) ((List<Object>) got.get('waiting'))[0];
            System.assertEquals('Ann', row.get('first'));
            System.assertEquals('Z', row.get('initial'));
            System.assertEquals(KEY, call('GET', '/wcfleaders/v1/proof', new Map<String, String>{ 'id' => (String) row.get('id') }, null, 200).get('key'));
            System.assertEquals(KEY, staff('approve', row.get('id'), null, 200).get('key'));
            System.assertEquals('changed', staff('approve', row.get('id'), null, 409).get('error'));
        }
        System.assertEquals(null, only().Proof_Key__c, 'the proof is forgotten once decided');
        Map<String, Object> seen = (Map<String, Object>) ((List<Object>) board(two, 200).get('rows'))[0];
        System.assertEquals(false, seen.get('me'));
        System.assertEquals(225, seen.get('mark'));
        System.assertEquals(null, seen.get('video'), 'a video shows only when its member chose to');
        System.assert(!seen.containsKey('id') && !JSON.serialize(seen).contains('ZZTEST'), JSON.serialize(seen));
        System.assertEquals('not_better', post(result(one, 'squat', 225), 409).get('error'));
    }

    @IsTest static void aBetterOneTakesThePlaceOfTheOld() {
        Id one = who('One');
        insert new WCF_Leader_Result__c(Member__c = one, Event__c = 'run1', List__c = 'Men', Mark__c = 480, Done_On__c = Date.today(), State__c = 'Posted');
        post(result(one, 'run1', 500), 409);
        post(result(one, 'run1', 460), 200);
        System.assertEquals(480, ((Map<String, Object>) ((List<Object>) board(one, 200).get('rows'))[0]).get('mark'));
        System.runAs(admin()) { staff('approve', [SELECT Id FROM WCF_Leader_Result__c WHERE State__c = 'Waiting'].Id, null, 200); }
        System.assertEquals(460, only().Mark__c);
    }

    static Integer plays(Id viewer, Id rid, Integer expected) {
        WCF_Forum.reset();
        return call('GET', '/wcfmemberleaders/v1/video', new Map<String, String>{ 'contact' => viewer, 'result' => rid }, null, expected).get('key') == KEY ? 1 : 0;
    }

    @IsTest static void aVideoShowsOnlyWhenItsMemberChoseTo() {
        Id one = who('One'), two = who('Two');
        Map<String, Object> b = result(one, 'clean', 185);
        b.put('show', true);
        post(b, 200);
        Id rid = only().Id;
        plays(two, rid, 404);
        System.runAs(admin()) {
            System.assertEquals(null, staff('approve', rid, null, 200).get('key'), 'the file stays');
            call('GET', '/wcfleaders/v1/proof', new Map<String, String>{ 'id' => rid }, null, 200);
        }
        System.assertEquals(1, plays(two, rid, 200));
        System.assertEquals(rid, ((Map<String, Object>) ((List<Object>) board(two, 200).get('rows'))[0]).get('video'));
        Map<String, Object> h = new Map<String, Object>{ 'contact' => two, 'result' => rid };
        call('POST', '/wcfmemberleaders/v1/hide', null, h, 404);
        h.put('contact', one);
        System.assertEquals(KEY, call('POST', '/wcfmemberleaders/v1/hide', null, h, 200).get('key'));
        System.assertEquals('Posted', only().State__c, 'the result stays');
        plays(two, rid, 404);
        System.runAs(admin()) { call('GET', '/wcfleaders/v1/proof', new Map<String, String>{ 'id' => rid }, null, 409); }
    }

    @IsTest static void aShownVideoGoesWithItsResult() {
        Id one = who('One'), two = who('Two');
        WCF_Leader_Result__c old = posted(one, 200);
        old.Show_Video__c = true;
        old.Proof_Key__c = KEY.replace('ab', 'cd');
        old.Proof_Type__c = 'video/mp4';
        insert old;
        System.assertEquals(0, plays(two, old.Id, 200), 'a different file');
        post(result(one, 'squat', 225), 200);
        System.runAs(admin()) {
            Map<String, Object> done = staff('approve', [SELECT Id FROM WCF_Leader_Result__c WHERE State__c = 'Waiting'].Id, null, 200);
            System.assertEquals(KEY, done.get('key'));
            System.assertEquals(new List<Object>{ KEY.replace('ab', 'cd') }, done.get('old'));
        }
        Id rid = only().Id;
        update new WCF_Leader_Result__c(Id = rid, Show_Video__c = true, Proof_Key__c = KEY, Proof_Type__c = 'video/mp4');
        System.assertEquals(1, plays(two, rid, 200));
        update new Contact(Id = one, Interest_Status__c = 'Removed');
        plays(two, rid, 404);
        System.assertEquals(KEY, call('POST', '/wcfmemberleaders/v1/hide', null, new Map<String, Object>{ 'contact' => one, 'result' => rid }, 200).get('key'), 'they can still stop it');
    }

    @IsTest static void aPhotoIsNeverShown() {
        Id one = who('One');
        Map<String, Object> b = result(one, 'run1', 480);
        b.put('type', 'image/jpeg');
        b.put('show', true);
        post(b, 200);
        System.assertEquals(false, [SELECT Show_Video__c FROM WCF_Leader_Result__c].Show_Video__c);
    }

    @IsTest static void sentBackSaysWhyAndTakenOffStopsShowing() {
        Id one = who('One');
        post(result(one, 'bench', 185), 200);
        System.runAs(admin()) {
            staff('back', only().Id, 'because', 400);
            staff('down', only().Id, null, 409);
            staff('back', only().Id, 'whole', 200);
        }
        Map<String, Object> mine = (Map<String, Object>) ((List<Object>) board(one, 200).get('mine'))[0];
        System.assertEquals('whole', mine.get('reason'));
        System.assert(!JSON.serialize(mine).containsIgnoreCase('decided'), 'never who');
        post(result(one, 'bench', 185), 200);
        System.assertEquals('Waiting', only().State__c, 'the new one takes the place of the one sent back');
        System.runAs(admin()) {
            staff('approve', only().Id, null, 200);
            staff('down', only().Id, null, 200);
        }
        System.assertEquals('off', only().Reason__c);
        System.assertEquals(0, size(board(one, 200), 'rows'));
    }

    static WCF_Leader_Result__c posted(Id c, Integer mark) { return new WCF_Leader_Result__c(Member__c = c, Event__c = 'squat', List__c = 'Men', Mark__c = mark, Done_On__c = Date.today(), State__c = 'Posted'); }
    /** Whether someone sees the leaderboard, and the results on it. */
    static String sees(Id c) {
        WCF_Forum.reset();   // what a member may see is remembered for one request, and this stands for a new one
        Map<String, Object> d = board(c, 200);
        List<Integer> marks = new List<Integer>();
        for (Object o : (List<Object>) d.get('rows')) marks.add((Integer) ((Map<String, Object>) o).get('mark'));
        marks.sort();
        return d.get('open') + ' ' + String.join(marks, ',');
    }

    @IsTest static void everyMemberSeesTheSameOneInAProgramOrNot() {
        Id none = who('None');
        insert new List<WCF_Leader_Result__c>{ posted(who('One'), 101), posted(who('Still'), 102), posted(who('Away'), 103), posted(none, 104) };
        for (String n : new List<String>{ 'Two', 'Mate', 'Away', 'None' }) System.assertEquals('true 101,102,103,104', sees(who(n)), n);
        String seen = JSON.serialize(board(none, 200));
        for (String k : new List<String>{ 'graduate', 'class', 'cohort', 'ZZTEST' }) System.assert(!seen.containsIgnoreCase(k), 'nothing says who is in a program: ' + seen);
        post(result(none, 'bench', 100), 200);
        System.assertEquals(true, WCF_MemberApi.canSee(none, who('Still')), 'whoever sees the name sees the photo');
        System.assertEquals(false, WCF_MemberApi.canSee(none, who('Mate')), 'and nobody who is not on it');
    }

    @IsTest static void onlyTheirOwn() {
        Id one = who('One'), two = who('Two');
        post(result(one, 'squat', 225), 200);
        Map<String, Object> b = new Map<String, Object>{ 'contact' => two, 'result' => only().Id };
        call('POST', '/wcfmemberleaders/v1/remove', null, b, 404);
        b.put('contact', one);
        System.assertEquals(KEY, call('POST', '/wcfmemberleaders/v1/remove', null, b, 200).get('key'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Leader_Result__c]);
    }

    @IsTest static void someoneTakenOutOfTheProgramStopsShowing() {
        Id one = who('One'), two = who('Two');
        insert new WCF_Leader_Result__c(Member__c = one, Event__c = 'squat', List__c = 'Men', Mark__c = 200, Done_On__c = Date.today(), State__c = 'Posted');
        System.assertEquals(1, size(board(two, 200), 'rows'));
        update new Contact(Id = one, Interest_Status__c = 'Removed');
        WCF_Forum.reset();
        System.assertEquals(0, size(board(two, 200), 'rows'));
        System.assertEquals(false, WCF_MemberApi.canSee(two, one));
        System.assertEquals(false, board(one, 200).get('open'));
        System.assertEquals(1, size(board(one, 200), 'mine'), 'their own stays theirs to take off');
        System.assertEquals('no_board', post(result(one, 'bench', 100), 403).get('error'));
    }

    @IsTest static void whatIsSentIsChecked() {
        Id one = who('One');
        for (Map<String, Object> odd : new List<Map<String, Object>>{ new Map<String, Object>{ 'event' => 'curl' }, new Map<String, Object>{ 'mark' => 0 }, new Map<String, Object>{ 'mark' => 1501 },
                new Map<String, Object>{ 'list' => 'Everyone' }, new Map<String, Object>{ 'date' => day(-1) }, new Map<String, Object>{ 'date' => day(91) }, new Map<String, Object>{ 'key' => 'handler/x' },
                new Map<String, Object>{ 'type' => 'image/jpeg' }, new Map<String, Object>{ 'version' => null } }) {
            Map<String, Object> b = result(one, 'squat', 225);
            b.putAll(odd);
            post(b, 400);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Leader_Result__c]);
        Map<String, String> q = new Map<String, String>{ 'contact' => one, 'event' => 'run1', 'list' => 'Men', 'mark' => '480', 'date' => day(0) };
        System.assertEquals(true, call('GET', '/wcfmemberleaders/v1/room', q, null, 200).get('room'));
        Map<String, Object> photo = result(one, 'run1', 480);
        photo.put('type', 'image/jpeg');
        post(photo, 200);
        call('GET', '/wcfmemberleaders/v1/room', q, null, 409);
        System.assertEquals(new List<Object>{ KEY }, call('GET', '/wcfmemberleaders/v1/proofs', null, null, 200).get('keys'));
    }

    @IsTest static void onlyAnAdminDecidesAndItShowsInMyWork() {
        post(result(who('One'), 'squat', 225), 200);
        Id sent = only().Id;
        System.runAs(WCF_AppTestRoles.account('leadplain', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP })) {
            call('GET', '/wcfleaders/v1/list', null, null, 403);
            staff('approve', sent, null, 403);
        }
        System.runAs(admin()) {
            List<Object> rows = (List<Object>) ((Map<String, Object>) WCF_AppTodo.everything().get('areas')).get('leaderboard');
            System.assertEquals(1, rows.size());
            System.assertEquals('Ann Z.', ((Map<String, Object>) rows[0]).get('who'));
            System.assert(!JSON.serialize(rows).contains('225'), 'never the number');
        }
    }

    @IsTest static void nobodyDecidesOnTheirOwn() {
        User a = admin();
        Id one = who('One');
        post(result(one, 'squat', 225), 200);
        System.runAs(new User(Id = UserInfo.getUserId())) { update new Contact(Id = one, Email = a.Email); }
        WCF_AppSafety.reset();
        System.runAs(a) {
            System.assert(WCF_AppSafety.isOwn(one), 'the test person is the admin');
            Map<String, Object> got = call('GET', '/wcfleaders/v1/list', null, null, 200);
            System.assertEquals(0, size(got, 'waiting'));
            System.assertEquals(1, got.get('own'));
            staff('approve', only().Id, null, 404);
        }
    }
}
