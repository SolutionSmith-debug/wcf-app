/**
 * Staff access by track, the other half of WCF_AppTracksTest: every button on a track's own pages saves for a made-up
 * manager on that track (Minimum Access profile, the track's group and nothing else), and is refused to the other tracks.
 * A role made for an administrator can miss a field it writes, and only this kind of login shows it.
 */
@IsTest
private class WCF_AppTracksWorkTest {
    static final String RES = 'WCF_Resiliency_Track', DOG = 'WCF_Canine_Track', CR = 'WCF_Community_Track';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Zz', LastName = 'TrackWork', Email = 'zz.trackwork@example.org', MailingStreet = '1 Test St', MailingCity = 'Stuart',
                MailingState = 'FL', MailingPostalCode = '34994', Mailing_Address_Confirmed_On__c = Date.today()),
            new Contact(FirstName = 'Zz', LastName = 'TrackWalker', Email = 'zz.trackwalker@example.org')
        };
        insert cs;
        Date today = Date.today();
        List<Cohort__c> ks = new List<Cohort__c>{
            new Cohort__c(Name = 'Track Work Now', Status__c = 'Active', Start_Date__c = today.addDays(-10), Session_1_Date__c = today.addDays(-10), Capacity__c = 12),
            new Cohort__c(Name = 'Track Work Over', Status__c = 'Completed', Start_Date__c = today.addDays(-80), Session_7_Date__c = today.addDays(-30), Capacity__c = 12)
        };
        insert ks;
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = cs[0].Id, Cohort__c = ks[0].Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = cs[1].Id, Cohort__c = ks[1].Id, Status__c = 'Completed', Certificate_Sent_On__c = System.now().addDays(-20), Binder_Status__c = 'Ready to Mail')
        };
        insert new Makeup_Video__c(Name = 'Week 1', Cohort__c = ks[0].Id, Week__c = 1, Session_Date__c = today.addDays(-10), Video_Url__c = 'https://example.org/week1.mp4');
        insert new WCF_Program__c(Contact__c = cs[0].Id, Program_Type__c = 'WCF Service Dog Program', Service_Dog_Stage__c = 'Application Submitted');
        Dog__c d = new Dog__c(Name = 'ZZTEST Track Dog');
        insert d;
        insert new Placement__c(Dog__c = d.Id, Recipient__c = cs[0].Id, Placement_Status__c = 'Active');
        insert new WCF_Handler_Upload__c(Handler__c = cs[0].Id, Dog__c = d.Id, Kind__c = 'Receipt', Category__c = 'Food', Taken_On__c = today, Amount__c = 5,
            Stored_In__c = 'Salesforce Files', File_Type__c = 'image/jpeg', File_Name__c = 'r.jpg');
        WCF_Training_Module__c m = new WCF_Training_Module__c(Name = 'Module 5', Number__c = 5, Title__c = 'Patterns', Pass_Mark__c = 80, Unlock_After__c = 4, Active__c = true);
        insert m;
        insert new WCF_Quiz_Attempt__c(Contact__c = cs[0].Id, Module__c = m.Id, Submitted_At__c = System.now(), Status__c = WCF_Training.TO_MARK, Points__c = 0,
            Auto_Points__c = 0, Points_Possible__c = 2, Points_Needed__c = 1, Answers__c = '{}', Written_1_Question__c = 2, Written_1_Answer__c = 'zz', Written_1_Max__c = 2);
        Campaign c = new Campaign(Name = 'ZZTEST Track pantry', RecordTypeId = WCF_AppSiteEvents.recordTypeId(), StartDate = WCF_AppEvents.todayEt(), EndDate = WCF_AppEvents.todayEt(), IsActive = true);
        insert c;
        WCF_MemberEvents.haveStatuses(c.Id);
        insert new CampaignMember(CampaignId = c.Id, ContactId = cs[0].Id, Status = WCF_AppEvents.SIGNED);
        insert new Task(WhoId = cs[0].Id, TaskSubtype = 'Email', Status = 'Completed', Subject = 'Email: ZZTEST your class starts Monday');
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last].Id; }

    /** One button: the endpoint it calls and what it sends. */
    class Press {
        String api; String path; Map<String, Object> body;
        Press(String api, String path, Map<String, Object> body) { this.api = api; this.path = path; this.body = body; }
    }
    static Integer send(Press p) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + p.api + '/v1/' + p.path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(p.body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (p.api == 'wcfapp') {
            if (p.path.startsWith('attendance/')) WCF_AppAttendance.doPost();
            else if (p.path.startsWith('postclass/')) WCF_AppPostClass.doPost();
            else if (p.path.startsWith('teams/')) WCF_AppTeams.doPost();
            else if (p.path.startsWith('next-class/')) WCF_AppNextClass.doPost();
            else if (p.path.startsWith('run-class/')) WCF_AppRunClass.doPost();
            else if (p.path.startsWith('class-notes/')) WCF_AppClassNotes.doPost();
            else WCF_AppTools.doPost();
        }
        else if (p.api == 'wcftrain') WCF_AppTraining.doPost();
        else if (p.api == 'wcfapphandler') WCF_AppHandler.doPost();
        else if (p.api == 'wcfevents') WCF_AppEvents.doPost();
        else if (p.api == 'wcfsite') WCF_AppSiteEvents.doPost();
        else if (p.api == 'wcfapptime') WCF_AppTime.doPost();
        else if (p.api == 'wcfapprovals') WCF_AppApprovals.doPost();
        else if (p.api == 'wcfalerts') WCF_AppAlerts.doPost();
        else if (p.api == 'wcfappreach') WCF_AppReach.doPost();
        return RestContext.response.statusCode;
    }
    static String said() { return RestContext.response.responseBody.toString(); }

    /** Refused to the other two tracks first, while there is still something to save; then every one saves for its own. */
    static void onlyFor(String track, User own, List<Press> all) {
        for (String g : new List<String>{ RES, DOG, CR }) if (g != track) {
            User u = WCF_AppTestRoles.onTrack('other', g);
            for (Press p : all) System.runAs(u) {
                Integer s = send(p);
                System.assert(s == 403 || s == 404, g + ' must not save ' + p.path + ': ' + s + ' ' + said());
            }
        }
        List<String> wrong = new List<String>();
        Test.startTest();
        for (Press p : all) System.runAs(own) { if (send(p) != 200) wrong.add(p.path + ': ' + RestContext.response.statusCode + ' ' + said()); }
        System.assertEquals(new List<String>(), wrong, track);
    }

    @IsTest static void resiliencySavesItsOwnWork() {
        Id seat = [SELECT Id FROM Program_Enrollment__c WHERE Cohort__r.Name = 'Track Work Now'].Id, binder = [SELECT Id FROM Program_Enrollment__c WHERE Cohort__r.Name = 'Track Work Over'].Id;
        onlyFor(RES, WCF_AppTestRoles.onTrack('reswork', RES), new List<Press>{
            new Press('wcfapp', 'attendance/recording', new Map<String, Object>{ 'id' => [SELECT Id FROM Makeup_Video__c WHERE Cohort__r.Name = 'Track Work Now'].Id, 'approved' => true }),
            new Press('wcfapp', 'postclass/binder', new Map<String, Object>{ 'id' => binder, 'status' => 'Mailed' }),
            new Press('wcfapp', 'teams/' + [SELECT Id FROM Cohort__c WHERE Name = 'Track Work Now'].Id, new Map<String, Object>{
                'moves' => new List<Object>{ new Map<String, Object>{ 'id' => seat, 'from' => null, 'to' => 'Alpha' } } })
        });
        System.assertEquals('Alpha', [SELECT Team__c FROM Program_Enrollment__c WHERE Id = :seat].Team__c);
        System.assertEquals('Mailed', [SELECT Binder_Status__c FROM Program_Enrollment__c WHERE Id = :binder].Binder_Status__c);
    }

    @IsTest static void resiliencyPlansItsClassesAndKeepsNotes() {
        Id now = [SELECT Id FROM Cohort__c WHERE Name = 'Track Work Now'].Id, seat = [SELECT Id FROM Program_Enrollment__c WHERE Cohort__c = :now].Id;
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < 3; i++) cs.add(new Contact(FirstName = 'Zz' + i, LastName = 'TrackWait', Email = 'zz.trackwait' + i + '@example.org', Interest_Status__c = 'Awaiting Cohort',
            Cohort_Wait_Since__c = Date.today().addDays(-30 + i)));
        insert cs;
        Date d = Date.today().addDays(30);
        Cohort__c next = new Cohort__c(Name = 'Track Work Next', Status__c = 'Planned', Cohort_Type__c = 'Veteran', Start_Date__c = d, Session_1_Date__c = d, Capacity__c = 2, Seat_Assignment__c = 'Offer seats');
        insert next;
        Map<Id, Id> held = new Map<Id, Id>();
        for (WCF_Seat_Offer__c o : [SELECT Id, Contact__c FROM WCF_Seat_Offer__c WHERE Cohort__c = :next.Id]) held.put(o.Contact__c, o.Id);
        onlyFor(RES, WCF_AppTestRoles.onTrack('resclass', RES), new List<Press>{
            new Press('wcfapp', 'class-notes/add', new Map<String, Object>{ 'cohort' => now, 'person' => who('TrackWork'), 'tookPart' => null, 'text' => 'Asked good questions' }),
            new Press('wcfapp', 'run-class/slides', new Map<String, Object>{ 'week' => 1, 'base' => null, 'title' => 'ZZTEST', 'count' => 0, 'slides' => '[]' }),
            new Press('wcfapp', 'next-class/keep', new Map<String, Object>{ 'enrollment' => seat, 'keep' => true }),
            new Press('wcfapp', 'next-class/change', new Map<String, Object>{ 'cohort' => next.Id, 'out' => held.get(cs[0].Id), 'person' => cs[2].Id, 'reason' => 'Said yes by phone' }),
            new Press('wcfapp', 'next-class/confirm', new Map<String, Object>{ 'offer' => held.get(cs[1].Id) })
        });
        System.assertEquals('Enrolled', [SELECT Status__c FROM Program_Enrollment__c WHERE Cohort__c = :next.Id AND Contact__c = :cs[1].Id].Status__c);
    }

    @IsTest static void canineOperationsSavesItsOwnWork() {
        Id prog = [SELECT Id FROM WCF_Program__c WHERE Contact__c = :who('TrackWork')].Id;
        onlyFor(DOG, WCF_AppTestRoles.onTrack('dogwork', DOG), new List<Press>{
            new Press('wcftrain', 'open', new Map<String, Object>{ 'contactId' => who('TrackWork'), 'n' => 5 }),
            new Press('wcftrain', 'mark', new Map<String, Object>{ 'id' => [SELECT Id FROM WCF_Quiz_Attempt__c WHERE Contact__c = :who('TrackWork')].Id, 'points' => new List<Object>{ 1 } }),
            new Press('wcfapphandler', 'seen', new Map<String, Object>{ 'id' => [SELECT Id FROM WCF_Handler_Upload__c WHERE Handler__c = :who('TrackWork')].Id }),
            new Press('wcfapp', 'tools/stage', new Map<String, Object>{ 'id' => prog, 'stage' => 'Interview', 'reason' => 'References are in' })
        });
        System.assertEquals('Interview', [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :prog].Service_Dog_Stage__c);
        WCF_Handler_Upload__c up = [SELECT Seen_By_Staff__c, Seen_By__r.LastName FROM WCF_Handler_Upload__c WHERE Handler__c = :who('TrackWork')];
        System.assert(up.Seen_By_Staff__c && up.Seen_By__r.LastName.contains('dogwork'));
    }

    /** The person's timeline: canine operations reads its own stage moves. An email's subject can name another program, so no track reads those. */
    @IsTest static void aTimelineShowsTheMovesAndNoTracksEmails() {
        Id p = who('TrackWork'), prog = [SELECT Id FROM WCF_Program__c WHERE Contact__c = :who('TrackWork')].Id;
        User dog = WCF_AppTestRoles.onTrack('dogline', DOG);
        System.runAs(dog) {
            System.assertEquals(200, send(new Press('wcfapp', 'tools/stage', new Map<String, Object>{ 'id' => prog, 'stage' => 'Interview', 'reason' => 'References are in' })), said());
            WCF_AppSafety.reset();
            Map<String, Object> t = WCF_AppTools.timeline(p);
            String all = JSON.serialize(t);
            System.assert(all.contains('References are in'), all);
            System.assert(!all.contains('class starts Monday'), all);
            System.assert(JSON.serialize(t.get('hidden')).contains('"emails"'));
        }
        for (String g : new List<String>{ RES, CR }) System.runAs(WCF_AppTestRoles.onTrack('line', g)) {
            String all = JSON.serialize(WCF_AppTools.timeline(p));
            System.assert(!all.contains('References are in') && !all.contains('class starts Monday'), g + ' ' + all);
        }
    }

    @IsTest static void communityRelationsChecksPeopleIn() {
        Id ev = [SELECT Id FROM Campaign WHERE Name = 'ZZTEST Track pantry'].Id, p = who('TrackWork');
        onlyFor(CR, WCF_AppTestRoles.onTrack('crwork', CR), new List<Press>{
            new Press('wcfevents', 'checkin', new Map<String, Object>{ 'eventId' => ev, 'contactId' => p, 'method' => 'Tap' }),
            new Press('wcfevents', 'undo', new Map<String, Object>{ 'eventId' => ev, 'contactId' => p }),
            new Press('wcfevents', 'checkin', new Map<String, Object>{ 'eventId' => ev, 'contactId' => p, 'method' => 'Scan' }),
            new Press('wcfevents', 'hours', new Map<String, Object>{ 'eventId' => ev, 'contactId' => p, 'hours' => 2 })
        });
    }

    @IsTest static void communityRelationsAddsPeopleAndHours() {
        Id ev = [SELECT Id FROM Campaign WHERE Name = 'ZZTEST Track pantry'].Id;
        onlyFor(CR, WCF_AppTestRoles.onTrack('crhours', CR), new List<Press>{
            new Press('wcfevents', 'walkin', new Map<String, Object>{ 'eventId' => ev, 'firstName' => 'Zz', 'lastName' => 'TrackNew', 'email' => 'zz.tracknew@example.org', 'phone' => null }),
            new Press('wcfevents', 'hoursall', new Map<String, Object>{ 'eventId' => ev, 'hours' => 3 }),
            new Press('wcfevents', 'log', new Map<String, Object>{ 'eventId' => ev, 'contactId' => who('TrackWalker'), 'day' => String.valueOf(WCF_AppEvents.todayEt()), 'hours' => 1 })
        });
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE Email = 'zz.tracknew@example.org']);
    }

    @IsTest static void communityRelationsOpensAndClosesSignUps() {
        User u = WCF_AppTestRoles.onTrack('crsite', CR);
        // Making a campaign takes Salesforce's own Marketing User box as well: see the README.
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = u.Id, UserPermissionsMarketingUser = true); }
        Id ev = [SELECT Id FROM Campaign WHERE Name = 'ZZTEST Track pantry'].Id;
        onlyFor(CR, u, new List<Press>{
            new Press('wcfsite', 'campaign', new Map<String, Object>{ 'name' => 'ZZTEST Track next', 'startDate' => String.valueOf(WCF_AppEvents.todayEt()), 'description' => 'zz', 'active' => true }),
            new Press('wcfsite', 'campaign/active', new Map<String, Object>{ 'id' => ev, 'active' => false })
        });
        System.assertEquals(false, [SELECT IsActive FROM Campaign WHERE Id = :ev].IsActive);
    }

    @IsTest static void everyTrackLogsTimeAndClearsAlerts() {
        Map<String, String> reason = new Map<String, String>{ RES => 'Call Request', DOG => 'Service Dog Application', CR => 'Website Inquiry' };
        for (String g : reason.keySet()) {
            WCF_Outreach__c o = new WCF_Outreach__c(Contact__c = who('TrackWork'), Reason__c = reason.get(g), Status__c = 'Pending Outreach', Opened_On__c = System.now());
            insert o;
            reason.put(g, o.Id);
        }
        Test.startTest();
        for (String g : reason.keySet()) System.runAs(WCF_AppTestRoles.onTrack('any', g)) {
            System.assertEquals(200, send(new Press('wcfapptime', 'save', new Map<String, Object>{ 'id' => null, 'workedOn' => String.valueOf(WCF_AppApi.todayEt()), 'minutes' => 30,
                'activity' => 'Staff training and meetings', 'program' => 'Resiliency', 'note' => 'zz' })), g + ' ' + said());
            System.assertEquals(200, send(new Press('wcfapptime', 'start', new Map<String, Object>{ 'activity' => 'Other', 'program' => 'Community', 'note' => null })), g + ' ' + said());
            Id timer = [SELECT Id FROM WCF_Time_Entry__c WHERE OwnerId = :UserInfo.getUserId() AND Minutes__c = null].Id;
            for (String step : new List<String>{ 'stop', 'delete' })
                System.assertEquals(200, send(new Press('wcfapptime', step, new Map<String, Object>{ 'id' => timer })), g + ' ' + step + ' ' + said());
            System.assertEquals(200, send(new Press('wcfapptime', 'outreach', new Map<String, Object>{ 'outreachId' => reason.get(g), 'minutes' => 10 })), g + ' ' + said());
            RestContext.request = new RestRequest();
            RestContext.request.requestURI = '/services/apexrest/wcfalerts/v1/feed';
            RestContext.response = new RestResponse();
            WCF_AppAlerts.doGet();
            String alert = (String) ((Map<String, Object>) ((List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(said())).get('items'))[0]).get('key');
            System.assertEquals(200, send(new Press('wcfalerts', 'done', new Map<String, Object>{ 'keys' => new List<Object>{ alert } })), g + ' ' + said());
        }
    }

    /** Messaging someone from a follow-up, and logging a call that didn't get through: each track on its own follow-ups only. */
    @IsTest static void everyTrackReachesItsOwnPeople() {
        Map<String, String> reason = new Map<String, String>{ RES => 'Call Request', DOG => 'Service Dog Application', CR => 'Website Inquiry' };
        Map<String, Id> own = new Map<String, Id>();
        for (String g : reason.keySet()) {
            WCF_Outreach__c o = new WCF_Outreach__c(Contact__c = who('TrackWork'), Reason__c = reason.get(g), Status__c = 'Pending Outreach', Opened_On__c = System.now());
            insert o;
            own.put(g, o.Id);
        }
        Test.startTest();
        for (String g : own.keySet()) System.runAs(WCF_AppTestRoles.onTrack('reach', g)) {
            for (String x : own.keySet()) {
                Integer got = send(new Press('wcfappreach', 'call', new Map<String, Object>{ 'id' => own.get(x), 'result' => 'no_answer', 'note' => 'zz' }));
                if (x == g) System.assertEquals(200, got, g + ' ' + said()); else System.assert(got == 403 || got == 404, g + ' must not log a call for ' + x);
            }
            System.assertEquals(200, send(new Press('wcfappreach', 'start', new Map<String, Object>{ 'id' => own.get(g), 'way' => 'email', 'text' => 'zz hello', 'key' => 'zzzzzzzz-zzzz-zzzz' })), g + ' ' + said());
            Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(said());
            System.assertEquals('zz.trackwork@example.org', m.get('email'));
            System.assertEquals(200, send(new Press('wcfappreach', 'done', new Map<String, Object>{ 'message' => m.get('message'), 'result' => 'sent' })), g + ' ' + said());
        }
        for (WCF_Outreach__c o : [SELECT Status__c, Log__c FROM WCF_Outreach__c WHERE Id IN :own.values()])
            System.assert(o.Status__c == 'Pending Outreach' && o.Log__c.contains('Sent an email: zz hello') && o.Log__c.contains('Called, no answer: zz'), o.Log__c);
    }

    /** The Approvals page opens for every track, with their own request only and nothing for them to decide. */
    @IsTest static void everyTrackAsksForApprovalsAndDecidesNothing() {
        insert new WCF_Decision_Authority__c(Request_Type__c = 'System change', Active__c = true, Any_Admin__c = true);
        List<User> us = new List<User>();
        for (String g : new List<String>{ RES, DOG, CR }) us.add(WCF_AppTestRoles.onTrack('asks', g));
        Test.startTest();
        for (User one : us) System.runAs(one) {
            System.assertEquals(200, send(new Press('wcfapprovals', 'request', new Map<String, Object>{ 'type' => 'system', 'title' => 'ZZTEST change', 'reason' => 'zz', 'before' => 'a', 'after' => 'b',
                'evidence' => 'zz', 'recovery' => 'zz' })), said());
            String page = read('wcfapprovals/v1/queue', null);
            System.assert(page.startsWith('200'), page);
            List<Object> asked = (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(said())).get('requests');
            System.assertEquals(1, asked.size(), page);
            Map<String, Object> mine = (Map<String, Object>) asked[0];
            System.assertEquals(new List<Object>{ true, false }, new List<Object>{ mine.get('mine'), mine.get('canDecide') }, page);
            System.assertNotEquals(200, send(new Press('wcfapprovals', 'decide', new Map<String, Object>{ 'id' => mine.get('id'), 'decision' => 'approve' })));
        }
    }

    // ── The lists on those pages ────────────────────────────────────────────

    /** What an endpoint answers this person: its status, then its words. */
    static String read(String uri, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + uri;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (uri.startsWith('wcfapp/v1/attendance/')) WCF_AppAttendance.doGet();
        else if (uri.startsWith('wcfapp/v1/postclass/')) WCF_AppPostClass.doGet();
        else if (uri.startsWith('wcfapp/v1/teams/')) WCF_AppTeams.doGet();
        else if (uri.startsWith('wcfapp/v1/tools/')) WCF_AppTools.doGet();
        else if (uri.startsWith('wcftrain/')) WCF_AppTraining.doGet();
        else if (uri.startsWith('wcfapphandler/')) WCF_AppHandler.doGet();
        else if (uri.startsWith('wcfevents/')) WCF_AppEvents.doGet();
        else if (uri.startsWith('wcfsite/')) WCF_AppSiteEvents.doGet();
        else if (uri.startsWith('wcfweeklychecks/')) WCF_AppWeeklyChecks.doGet();
        else if (uri.startsWith('wcfapprovals/')) WCF_AppApprovals.doGet();
        return RestContext.response.statusCode + ' ' + said();
    }

    /** Each address opens for its own track with the made-up records in it, and tells the other two tracks nothing. */
    static void opensOnlyFor(String track, Map<String, Map<String, String>> addresses, Map<String, String> shows) {
        for (String g : new List<String>{ RES, DOG, CR }) if (g != track) {
            User u = WCF_AppTestRoles.onTrack('reads', g);
            for (String a : addresses.keySet()) System.runAs(u) {
                String got = read(a, addresses.get(a));
                System.assert(!got.startsWith('200') || (!got.contains('TrackW') && !got.contains('Track pantry')), g + ' must not read ' + a + ': ' + got);
            }
        }
        User own = WCF_AppTestRoles.onTrack('reader', track);
        List<String> wrong = new List<String>();
        Test.startTest();
        for (String a : addresses.keySet()) System.runAs(own) {
            String got = read(a, addresses.get(a));
            if (!got.startsWith('200') || !got.contains(shows.get(a)) || got.contains('"available":false')) wrong.add(a + ': ' + got.left(400));
        }
        System.assertEquals(new List<String>(), wrong, track);
    }

    @IsTest static void resiliencyReadsItsOwnLists() {
        Id now = [SELECT Id FROM Cohort__c WHERE Name = 'Track Work Now'].Id;
        opensOnlyFor(RES, new Map<String, Map<String, String>>{
            'wcfapp/v1/attendance/cohort' => new Map<String, String>{ 'id' => now }, 'wcfapp/v1/postclass/binders' => null, 'wcfapp/v1/teams/' + now => null,
            'wcfapp/v1/tools/address' => new Map<String, String>{ 'id' => [SELECT Id FROM Program_Enrollment__c WHERE Cohort__r.Name = 'Track Work Over'].Id },
            'wcfweeklychecks/v1/questions' => null, 'wcfweeklychecks/v1/scores' => new Map<String, String>{ 'cohort' => now }
        }, new Map<String, String>{
            'wcfapp/v1/attendance/cohort' => 'TrackWork', 'wcfapp/v1/postclass/binders' => 'TrackWalker', 'wcfapp/v1/teams/' + now => 'TrackWork',
            'wcfapp/v1/tools/address' => '{', 'wcfweeklychecks/v1/questions' => '{', 'wcfweeklychecks/v1/scores' => 'TrackWork'
        });
    }

    @IsTest static void canineOperationsReadsItsOwnLists() {
        Map<String, String> tryIt = new Map<String, String>{ 'id' => [SELECT Id FROM WCF_Quiz_Attempt__c WHERE Contact__c = :who('TrackWork')].Id };
        opensOnlyFor(DOG, new Map<String, Map<String, String>>{
            'wcftrain/v1/overview' => null, 'wcftrain/v1/try' => tryIt, 'wcfapphandler/v1/uploads' => new Map<String, String>{ 'show' => 'new' },
            'wcfapphandler/v1/due' => null, 'wcfapphandler/v1/practice' => new Map<String, String>{ 'weeks' => '8' }
        }, new Map<String, String>{
            'wcftrain/v1/overview' => 'TrackWork', 'wcftrain/v1/try' => 'TrackWork', 'wcfapphandler/v1/uploads' => 'TrackWork', 'wcfapphandler/v1/due' => '{',
            'wcfapphandler/v1/practice' => 'TrackWork'
        });
    }

    @IsTest static void communityRelationsReadsItsOwnLists() {
        Map<String, String> ev = new Map<String, String>{ 'id' => [SELECT Id FROM Campaign WHERE Name = 'ZZTEST Track pantry'].Id };
        opensOnlyFor(CR, new Map<String, Map<String, String>>{
            'wcfevents/v1/events' => null, 'wcfevents/v1/event' => ev, 'wcfevents/v1/log' => null, 'wcfevents/v1/map' => null,
            'wcfsite/v1/overview' => null, 'wcfsite/v1/campaign' => ev
        }, new Map<String, String>{
            'wcfevents/v1/events' => 'Track pantry', 'wcfevents/v1/event' => 'TrackWork', 'wcfevents/v1/log' => '{', 'wcfevents/v1/map' => '{',
            'wcfsite/v1/overview' => 'Track pantry', 'wcfsite/v1/campaign' => 'Track pantry'
        });
    }

    /** Names, skills and hours on the People list are read as people, not as event records: the track itself has to say no. */
    @IsTest static void onlyCommunityRelationsGetsTheVolunteerList() {
        Map<String, User> us = new Map<String, User>();
        for (String g : new List<String>{ RES, DOG, CR }) us.put(g, WCF_AppTestRoles.onTrack('vols', g));
        Test.startTest();
        for (String g : us.keySet()) System.runAs(us.get(g)) {
            Integer want = g == CR ? 200 : 403;
            System.assertEquals(want, send(new Press('wcfevents', 'people', new Map<String, Object>())), g + ' ' + said());
            System.assert(read('wcfevents/v1/volunteers', null).startsWith(String.valueOf(want)), g + ' ' + said());
        }
    }
}
