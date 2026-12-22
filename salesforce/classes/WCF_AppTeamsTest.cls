@IsTest
private class WCF_AppTeamsTest {

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'TeamsA'),
            new Contact(FirstName = 'Ben', LastName = 'TeamsB'),
            new Contact(FirstName = 'Cal', LastName = 'TeamsC'),
            new Contact(FirstName = 'Dee', LastName = 'TeamsD'),
            new Contact(FirstName = 'Eve', LastName = 'TeamsE'),
            new Contact(FirstName = 'Info', LastName = 'TeamsMailbox', Email = 'info@warriorschoice.org'),
            new Contact(FirstName = 'Me', LastName = 'TeamsOwn', WCF_Staff_User__c = UserInfo.getUserId()),
            new Contact(FirstName = 'Fay', LastName = 'TeamsOther')
        };
        insert cs;
        Cohort__c c = new Cohort__c(Name = 'Teams Cohort', Status__c = 'Planned', Start_Date__c = Date.today().addDays(10), Capacity__c = 15,
            Session_1_Date__c = Date.today().addDays(10), Chat_Space_Alpha__c = 'spaces/AAA', Chat_Space_Alpha_URL__c = 'https://chat.google.com/room/AAA');
        Cohort__c other = new Cohort__c(Name = 'Teams Other Cohort', Status__c = 'Planned', Start_Date__c = Date.today().addDays(40), Capacity__c = 15);
        Cohort__c done = new Cohort__c(Name = 'Teams Done Cohort', Status__c = 'Completed', Start_Date__c = Date.today().addDays(-90), Capacity__c = 15);
        insert new List<Cohort__c>{ c, other, done };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = c.Id, Status__c = 'Active', Team__c = 'Alpha',
                Chat_Team__c = 'Alpha', Chat_Status__c = 'In the Team Alpha space as ann@example.org, Dec 1 7:00 PM ET', Chat_Membership__c = 'spaces/AAA/members/1'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = c.Id, Status__c = 'Active', Team__c = 'Bravo',
                Chat_Status__c = 'Waiting for a Google account for ben@example.org (Team Bravo), try 3'),
            new Program_Enrollment__c(Contact__c = cs[2].Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[3].Id, Cohort__c = c.Id, Status__c = 'Withdrawn', Team__c = 'Charlie',
                Chat_Team__c = 'Charlie', Chat_Membership__c = 'spaces/CCC/members/4'),
            new Program_Enrollment__c(Contact__c = cs[4].Id, Cohort__c = c.Id, Status__c = 'Withdrawn'),
            new Program_Enrollment__c(Contact__c = cs[5].Id, Cohort__c = c.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[6].Id, Cohort__c = c.Id, Status__c = 'Active', Team__c = 'Charlie'),
            new Program_Enrollment__c(Contact__c = cs[7].Id, Cohort__c = other.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = done.Id, Status__c = 'Completed', Team__c = 'Alpha')
        };
    }

    static Id cohort(String name) { return [SELECT Id FROM Cohort__c WHERE Name = :name].Id; }
    static Id enrollment(String last) {
        return [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = :last AND Cohort__r.Name != 'Teams Done Cohort' LIMIT 1].Id;
    }
    static String teamOf(String last) {
        return [SELECT Team__c FROM Program_Enrollment__c WHERE Contact__r.LastName = :last AND Cohort__r.Name != 'Teams Done Cohort' LIMIT 1].Team__c;
    }

    static Map<String, Object> call(String method, String path, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/teams/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppTeams.doGet(); else WCF_AppTeams.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> move(String last, String fromTeam, String toTeam) {
        return new Map<String, Object>{ 'id' => enrollment(last), 'from' => fromTeam, 'to' => toTeam };
    }
    static Map<String, Object> moves(List<Object> ms) { return new Map<String, Object>{ 'moves' => ms }; }
    /** Names in the order they came back. */
    static List<String> names(Map<String, Object> b) {
        List<String> out = new List<String>();
        for (Object o : (List<Object>) b.get('people')) out.add((String) ((Map<String, Object>) o).get('name'));
        return out;
    }
    static Map<String, Map<String, Object>> people(Map<String, Object> b) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) b.get('people')) { Map<String, Object> p = (Map<String, Object>) o; out.put((String) p.get('name'), p); }
        return out;
    }

    @IsTest static void showsTheTeamsAndWhoIsNotOnOne() {
        Map<String, Object> b = call('GET', cohort('Teams Cohort'), null);
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(new Set<String>{ 'asOf', 'available', 'cohort', 'canEdit', 'chat', 'teams', 'people', '_status' }, b.keySet());
        System.assertEquals(true, b.get('canEdit'));
        Map<String, Object> c = (Map<String, Object>) b.get('cohort');
        System.assertEquals('Teams Cohort', c.get('name'));
        System.assertEquals(false, c.get('finished'));
        System.assertEquals(String.valueOf(Date.today().addDays(10)), c.get('week1'));
        System.assertEquals(null, c.get('placedAt'));

        Map<String, Map<String, Object>> p = people(b);
        System.assertEquals(new List<String>{ 'Ann TeamsA', 'Ben TeamsB', 'Cal TeamsC', 'Dee TeamsD', 'Me TeamsOwn' },
            names(b), 'in class or still on a team, by last name; no mailbox, no one who left without a team, no other cohort');
        System.assertEquals(new Set<String>{ 'id', 'personId', 'name', 'status', 'team', 'inClass', 'own', 'movable', 'chat' }, p.get('Ann TeamsA').keySet());
        System.assertEquals('Alpha', p.get('Ann TeamsA').get('team'));
        System.assertEquals(null, p.get('Cal TeamsC').get('team'));
        System.assertEquals(true, p.get('Cal TeamsC').get('movable'));
        System.assertEquals(false, p.get('Dee TeamsD').get('inClass'));
        System.assertEquals(true, p.get('Dee TeamsD').get('movable'), 'can still be taken off the team');
        System.assertEquals(true, p.get('Me TeamsOwn').get('own'));
        System.assertEquals(false, p.get('Me TeamsOwn').get('movable'), 'nobody moves their own enrollment');
        System.assertEquals(null, p.get('Ann TeamsA').get('chat'), 'Google Chat sync is off');

        List<Object> teams = (List<Object>) b.get('teams');
        System.assertEquals(3, teams.size());
        Map<String, Object> alpha = (Map<String, Object>) teams[0], bravo = (Map<String, Object>) teams[1];
        System.assertEquals('Alpha', alpha.get('name'));
        System.assertEquals(true, alpha.get('space'));
        System.assertEquals('https://chat.google.com/room/AAA', alpha.get('url'));
        System.assertEquals(false, bravo.get('space'));
        System.assertEquals(null, bravo.get('url'));

        String all = JSON.serialize(b);
        System.assert(!all.contains('@'), 'no email addresses, not even inside the chat status');
        System.assert(!all.contains('spaces/'), 'no Google ids');
    }

    @IsTest static void readsWhereEachPersonStandsInGoogleChat() {
        WCF_TeamChat.forceEnabled = true;
        Map<String, Map<String, Object>> p = people(call('GET', cohort('Teams Cohort'), null));
        System.assertEquals('in', p.get('Ann TeamsA').get('chat'));
        System.assertEquals('waiting', p.get('Ben TeamsB').get('chat'));
        System.assertEquals(null, p.get('Cal TeamsC').get('chat'));
        System.assertEquals('in', p.get('Dee TeamsD').get('chat'), 'left the class but still in the space');
        System.assertEquals('pending', p.get('Me TeamsOwn').get('chat'));

        Program_Enrollment__c pe = new Program_Enrollment__c(Team__c = 'Alpha', Chat_Team__c = 'Alpha', Chat_Status__c = 'Invited to the Team Alpha space (must accept)');
        System.assertEquals('invited', WCF_AppTeams.chatState(pe));
        pe = new Program_Enrollment__c(Team__c = 'Bravo', Chat_Team__c = 'Alpha', Chat_Status__c = 'Could not add x to the Team Bravo space (try 1): 403');
        System.assertEquals('failed', WCF_AppTeams.chatState(pe));
        System.assertEquals('removing', WCF_AppTeams.chatState(new Program_Enrollment__c(Chat_Membership__c = 'spaces/A/members/1')));
        System.assertEquals(null, WCF_AppTeams.chatState(null));
    }

    @IsTest static void savesMovesAllOrNothing() {
        Id cid = cohort('Teams Cohort');
        Map<String, Object> b = call('POST', cid, moves(new List<Object>{ move('TeamsC', null, 'Charlie'), move('TeamsA', 'Alpha', 'Bravo') }));
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(2, b.get('saved'));
        System.assertEquals('Charlie', teamOf('TeamsC'));
        System.assertEquals('Bravo', teamOf('TeamsA'));
        System.assertEquals('Bravo', people(b).get('Ann TeamsA').get('team'));

        // Someone (or the Week 1 placement) changed a team since the page was opened: nothing is saved, the board comes back.
        b = call('POST', cid, moves(new List<Object>{ move('TeamsB', 'Bravo', 'Alpha'), move('TeamsA', 'Alpha', 'Charlie') }));
        System.assertEquals(409, b.get('_status'));
        System.assertEquals('changed', b.get('error'));
        System.assertEquals('Bravo', teamOf('TeamsB'), 'all or nothing');
        System.assert(b.containsKey('people'));

        // Someone who left the class can only be taken off their team.
        System.assertEquals('not_in_class', call('POST', cid, moves(new List<Object>{ move('TeamsD', 'Charlie', 'Alpha') })).get('error'));
        System.assertEquals(200, call('POST', cid, moves(new List<Object>{ move('TeamsD', 'Charlie', null) })).get('_status'));
        System.assertEquals(null, teamOf('TeamsD'));

        // Saving what is already there changes nothing.
        System.assertEquals(0, call('POST', cid, moves(new List<Object>{ move('TeamsC', 'Charlie', 'Charlie') })).get('saved'));
    }

    @IsTest static void refusesWhatItShouldNot() {
        Id cid = cohort('Teams Cohort');
        System.assertEquals(403, call('POST', cid, moves(new List<Object>{ move('TeamsOwn', 'Charlie', 'Alpha') })).get('_status'), 'their own enrollment');
        System.assertEquals('Charlie', teamOf('TeamsOwn'));
        Program_Enrollment__c box = [SELECT Id FROM Program_Enrollment__c WHERE Contact__r.LastName = 'TeamsMailbox'];
        System.assertEquals(400, call('POST', cid, moves(new List<Object>{ new Map<String, Object>{ 'id' => box.Id, 'from' => null, 'to' => 'Alpha' } })).get('_status'), 'staff mailbox');
        System.assertEquals(400, call('POST', cid, moves(new List<Object>{ move('TeamsOther', null, 'Alpha') })).get('_status'), 'another cohort');

        Map<String, Object> ok = move('TeamsC', null, 'Alpha');
        List<Object> bad = new List<Object>{
            '', 'not json', new Map<String, Object>(), new Map<String, Object>{ 'moves' => 'x' }, moves(new List<Object>()),
            moves(new List<Object>{ ok, ok }),
            moves(new List<Object>{ new Map<String, Object>{ 'id' => ok.get('id'), 'from' => null, 'to' => 'Delta' } }),
            moves(new List<Object>{ new Map<String, Object>{ 'id' => ok.get('id'), 'to' => 'Alpha' } }),
            moves(new List<Object>{ new Map<String, Object>{ 'id' => ok.get('id'), 'from' => null, 'to' => 'Alpha', 'contact' => 'x' } }),
            moves(new List<Object>{ new Map<String, Object>{ 'id' => cid, 'from' => null, 'to' => 'Alpha' } }),
            new Map<String, Object>{ 'moves' => new List<Object>{ ok }, 'extra' => true }
        };
        for (Object body : bad) System.assertEquals(400, call('POST', cid, body).get('_status'), 'refused: ' + JSON.serialize(body));
        System.assertEquals(null, teamOf('TeamsC'), 'nothing saved');

        System.assertEquals(400, call('GET', 'nope', null).get('_status'));
        System.assertEquals(400, call('GET', enrollment('TeamsA'), null).get('_status'), 'not a cohort id');
        System.assertEquals(404, call('POST', cid + '/other', moves(new List<Object>{ ok })).get('_status'));

        // A finished cohort is shown, but its teams are no longer changed.
        Id done = cohort('Teams Done Cohort');
        Map<String, Object> b = call('GET', done, null);
        System.assertEquals(false, b.get('canEdit'));
        System.assertEquals(new List<String>{ 'Ann TeamsA' }, names(b));
        System.assertEquals(false, people(b).get('Ann TeamsA').get('movable'));
        Id doneEnrollment = [SELECT Id FROM Program_Enrollment__c WHERE Cohort__c = :done LIMIT 1].Id;
        System.assertEquals('finished', call('POST', done, moves(new List<Object>{ new Map<String, Object>{ 'id' => doneEnrollment, 'from' => 'Alpha', 'to' => 'Bravo' } })).get('error'));

        Cohort__c gone = new Cohort__c(Name = 'Teams Gone Cohort', Status__c = 'Planned');
        insert gone;
        delete gone;
        System.assertEquals(404, call('GET', gone.Id, null).get('_status'));
    }

    @IsTest static void startsTheGoogleChatStepOnlyWhenItIsOn() {
        Id cid = cohort('Teams Cohort');
        WCF_TeamChat.forceEnabled = false;
        Map<String, Object> r = call('POST', cid + '/sync', null);
        System.assertEquals(409, r.get('_status'));
        System.assertEquals('chat_off', r.get('error'));
        System.assert(WCF_AppTeams.queued.isEmpty());

        WCF_TeamChat.forceEnabled = true;
        r = call('POST', cid + '/sync', null);
        System.assertEquals(202, r.get('_status'));
        System.assertEquals(new List<Id>{ cid }, WCF_AppTeams.queued);
        System.assertEquals(409, call('POST', cohort('Teams Done Cohort') + '/sync', null).get('_status'), 'not for a finished cohort');
    }

    @IsTest static void saysWhenSalesforceDoesNotShowTeams() {
        Id cid = cohort('Teams Cohort');
        Map<String, Object> one = move('TeamsC', null, 'Alpha');
        User plain = WCF_AppTestRoles.staff('noteam', new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(plain) {
            Map<String, Object> r = call('GET', cid, null);
            if (Schema.SObjectType.Program_Enrollment__c.fields.Team__c.isAccessible()) {
                System.assertNotEquals('no_team_access', r.get('error'), 'this org gives everyone read on Team');
            } else {
                System.assertEquals(403, r.get('_status'));
                System.assertEquals('no_team_access', r.get('error'));
                System.assertEquals('no_team_access', call('POST', cid, moves(new List<Object>{ one })).get('error'));
                System.assertEquals('no_team_access', call('POST', cid + '/sync', null).get('error'));
            }
        }
        System.assertEquals(null, teamOf('TeamsC'), 'nothing saved');
    }
}
