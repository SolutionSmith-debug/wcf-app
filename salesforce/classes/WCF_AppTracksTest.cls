/**
 * Staff access by track: a made-up manager on each track, on a Minimum Access profile with nothing but the track's
 * permission set group, signed in to the same endpoints the app calls. What opens, and what is refused.
 */
@IsTest
private class WCF_AppTracksTest {
    static final String RES = 'WCF_Resiliency_Track', DOG = 'WCF_Canine_Track', CR = 'WCF_Community_Track';

    @TestSetup
    static void data() {
        Contact c = new Contact(FirstName = 'Zz', LastName = 'TrackTest', Email = 'zz.track@example.org', MobilePhone = '555-0100', Interest_Status__c = 'Awaiting Cohort', Interest_Date__c = Date.today());
        insert c;
        List<WCF_Outreach__c> all = new List<WCF_Outreach__c>();
        for (String r : new List<String>{ 'New Interest', 'Call Request', 'Service Dog Application', 'Website Inquiry', 'Volunteer Application', 'Partnership Inquiry', 'High-Risk Result', 'Check-in Follow-up' })
            all.add(new WCF_Outreach__c(Contact__c = c.Id, Reason__c = r, Status__c = 'Pending Outreach', Opened_On__c = System.now()));
        insert all;
        Cohort__c k = new Cohort__c(Name = 'Track Test Cohort', Status__c = 'Active', Start_Date__c = Date.today());
        insert k;
        insert new Program_Enrollment__c(Contact__c = c.Id, Cohort__c = k.Id, Status__c = 'Active');
        insert new List<WCF_Program__c>{
            new WCF_Program__c(Contact__c = c.Id, Program_Type__c = 'WCF Service Dog Program', Service_Dog_Stage__c = 'Application Submitted'),
            new WCF_Program__c(Contact__c = c.Id, Program_Type__c = 'WCF Resiliency Program')
        };
    }
    static Id person() { return [SELECT Id FROM Contact WHERE LastName = 'TrackTest'].Id; }

    static Map<String, Object> call(User u, String method, String path, Map<String, String> params, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppApi.doGet(); else WCF_AppApi.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Set<String> reasons(Map<String, Object> work) {
        Set<String> out = new Set<String>();
        for (Object o : (List<Object>) work.get('items')) out.add((String) ((Map<String, Object>) o).get('reason'));
        return out;
    }
    static Set<String> keys(Object rows) {
        Set<String> out = new Set<String>();
        for (Object o : (List<Object>) rows) out.add((String) ((Map<String, Object>) o).get('key'));
        return out;
    }

    @IsTest static void everyFollowUpGetsItsTrackFromItsReason() {
        Map<String, String> want = new Map<String, String>{
            'New Interest' => 'resiliency', 'Call Request' => 'resiliency', 'Service Dog Application' => 'k9', 'Website Inquiry' => 'community',
            'Volunteer Application' => 'community', 'Partnership Inquiry' => 'community', 'High-Risk Result' => 'safety', 'Check-in Follow-up' => 'safety' };
        for (WCF_Outreach__c o : [SELECT Reason__c, Track__c FROM WCF_Outreach__c]) System.assertEquals(want.get(o.Reason__c), o.Track__c, o.Reason__c);
        System.assertEquals('other', WCF_AppTracks.ofReason('Something new'), 'a reason nobody has sorted is not shown to any track');
        System.assertEquals('other', WCF_AppTracks.ofReason(null));
        // Every reason staff can pick in Salesforce has been sorted.
        for (Schema.PicklistEntry e : WCF_Outreach__c.Reason__c.getDescribe().getPicklistValues())
            if (e.isActive()) System.assertNotEquals('other', WCF_AppTracks.ofReason(e.getValue()), e.getValue());
        // Someone changes the reason, or types a track by hand: the trigger puts it right.
        WCF_Outreach__c one = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'Website Inquiry'];
        update new WCF_Outreach__c(Id = one.Id, Reason__c = 'Service Dog Application', Track__c = 'community');
        System.assertEquals('k9', [SELECT Track__c FROM WCF_Outreach__c WHERE Id = :one.Id].Track__c);
    }

    @IsTest static void aTrackHasOnlyItsOwnFollowUps() {
        Map<String, Set<String>> want = new Map<String, Set<String>>{
            RES => new Set<String>{ 'New Interest', 'Call Request' }, DOG => new Set<String>{ 'Service Dog Application' },
            CR => new Set<String>{ 'Website Inquiry', 'Volunteer Application', 'Partnership Inquiry' } };
        Map<String, Set<String>> tiles = new Map<String, Set<String>>{
            RES => new Set<String>{ 'mine', 'overdue', 'unreached', 'calls', 'interest' }, DOG => new Set<String>{ 'mine', 'overdue', 'unreached', 'k9' }, CR => new Set<String>{ 'mine', 'overdue', 'unreached', 'community' } };
        for (String g : want.keySet()) {
            User u = WCF_AppTestRoles.onTrack('only', g);
            Map<String, Object> work = call(u, 'GET', 'work', null, null);
            System.assertEquals(200, work.get('_status'), g + ' ' + JSON.serialize(work));
            System.assertEquals(want.get(g), reasons(work), g);
            Map<String, Object> home = call(u, 'GET', 'home', null, null);
            System.assertEquals(200, home.get('_status'), g);
            System.assertEquals(tiles.get(g), keys(home.get('tiles')), g);
            // Salesforce itself hides the rest: any read as this person, not only the app's.
            System.runAs(u) {
                Set<String> direct = new Set<String>();
                for (WCF_Outreach__c o : [SELECT Reason__c FROM WCF_Outreach__c WHERE Contact__r.LastName = 'TrackTest' WITH USER_MODE]) direct.add(o.Reason__c);
                System.assertEquals(want.get(g), direct, g);
            }
        }
    }

    @IsTest static void theyWorkTheirOwnAndCannotTouchTheRest() {
        User u = WCF_AppTestRoles.onTrack('works', CR);
        Id own = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'Website Inquiry'].Id, other = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'New Interest'].Id;
        System.assertEquals(200, call(u, 'POST', 'outreach', null, new Map<String, Object>{ 'id' => own, 'status' => 'Contacted', 'note' => 'ZZTEST' }).get('_status'));
        System.assertEquals('Contacted', [SELECT Status__c FROM WCF_Outreach__c WHERE Id = :own].Status__c);
        System.assertEquals(200, call(u, 'POST', 'assign', null, new Map<String, Object>{ 'id' => own, 'userId' => u.Id }).get('_status'));
        System.assertEquals(200, call(u, 'POST', 'followup', null, new Map<String, Object>{ 'id' => own, 'date' => String.valueOf(WCF_AppApi.todayEt().addDays(2)) }).get('_status'));
        System.assertEquals(404, call(u, 'POST', 'outreach', null, new Map<String, Object>{ 'id' => other, 'status' => 'Contacted', 'note' => 'ZZTEST' }).get('_status'));
        System.assertEquals(404, call(u, 'POST', 'assign', null, new Map<String, Object>{ 'id' => other, 'userId' => u.Id }).get('_status'));
        System.assertEquals(404, call(u, 'POST', 'followup', null, new Map<String, Object>{ 'id' => other, 'date' => null }).get('_status'));
        System.assertEquals('Pending Outreach', [SELECT Status__c FROM WCF_Outreach__c WHERE Id = :other].Status__c);
    }

    @IsTest static void nobodyHandsAFollowUpToAnotherTrack() {
        User res = WCF_AppTestRoles.onTrack('res', RES), dog = WCF_AppTestRoles.onTrack('dog', DOG);
        User lead = WCF_AppTestRoles.runnerAsResponder();
        Id interest = [SELECT Id FROM WCF_Outreach__c WHERE Reason__c = 'New Interest'].Id;
        System.assertEquals('bad_user', call(lead, 'POST', 'assign', null, new Map<String, Object>{ 'id' => interest, 'userId' => dog.Id }).get('error'));
        System.assertEquals(200, call(lead, 'POST', 'assign', null, new Map<String, Object>{ 'id' => interest, 'userId' => res.Id }).get('_status'));
        // The hand-off list says who is on which track, and leadership is on none.
        Map<Id, Object> tracks = new Map<Id, Object>();
        for (Object o : (List<Object>) call(lead, 'GET', 'staff', null, null).get('staff')) tracks.put((Id) (String) ((Map<String, Object>) o).get('id'), ((Map<String, Object>) o).get('track'));
        System.assertEquals('resiliency', tracks.get(res.Id));
        System.assertEquals('k9', tracks.get(dog.Id));
        System.assert(tracks.containsKey(lead.Id) && tracks.get(lead.Id) == null);
    }

    @IsTest static void aTrackOpensItsOwnPagesOnly() {
        Map<String, Set<String>> want = new Map<String, Set<String>>{
            RES => new Set<String>{ 'intake', 'participants', 'resiliency', 'resiliency summary' }, DOG => new Set<String>{ 'k9', 'service-dog summary' }, CR => new Set<String>{ 'community summary' } };
        for (String g : want.keySet()) {
            User u = WCF_AppTestRoles.onTrack('pages', g);
            Set<String> open = new Set<String>();
            for (String p : new List<String>{ 'intake', 'participants', 'resiliency', 'k9' }) if (call(u, 'GET', p, null, null).get('_status') == 200) open.add(p);
            for (String p : WCF_AppReports.PROGRAMS)
                if (call(u, 'GET', 'summary', new Map<String, String>{ 'program' => p, 'days' => '7' }, null).get('_status') == 200) open.add(p + ' summary');
            System.assertEquals(want.get(g), open, g);
            System.assertEquals(403, call(u, 'GET', 'scores', new Map<String, String>{ 'id' => person() }, null).get('_status'), 'no track shows scores');
        }
    }

    @IsTest static void theirPagesHaveTheListsInThem() {
        User res = WCF_AppTestRoles.onTrack('reslists', RES), dog = WCF_AppTestRoles.onTrack('doglists', DOG), cr = WCF_AppTestRoles.onTrack('crlists', CR);
        // A block the person can't read says "available": false. On a track's own pages only the parts that need a safety role do.
        Map<String, Object> r = call(res, 'GET', 'resiliency', null, null);
        System.assertEquals(true, r.get('available'));
        System.assert(JSON.serialize(r).contains('Track Test Cohort') && JSON.serialize(r).contains('Zz TrackTest'));
        System.assertEquals(new Set<String>(), shut(call(res, 'GET', 'intake', null, null)));
        System.assertEquals(new Set<String>{ 'risk' }, shut(call(res, 'GET', 'summary', new Map<String, String>{ 'program' => 'resiliency', 'days' => '7' }, null)));
        System.assertEquals(new Set<String>(), shut(call(dog, 'GET', 'k9', null, null)));
        System.assertEquals(new Set<String>(), shut(call(dog, 'GET', 'summary', new Map<String, String>{ 'program' => 'service-dog', 'days' => '7' }, null)));
        System.assertEquals(new Set<String>(), shut(call(cr, 'GET', 'summary', new Map<String, String>{ 'program' => 'community', 'days' => '7' }, null)));
    }
    @IsTest static void whereTheyDropOffIsTheirOwnProgram() {
        // What each track's part of that page is worked out from. Not being able to read Leads must not close the follow-ups.
        Map<String, Set<String>> needs = new Map<String, Set<String>>{
            RES => new Set<String>{ 'path', 'invited', 'seats', 'followUps', 'checkIns' }, DOG => new Set<String>{ 'followUps', 'dogs', 'moves', 'removals', 'placements' } };
        Map<String, Set<String>> closed = new Map<String, Set<String>>{ RES => new Set<String>{ 'dogs' }, DOG => new Set<String>{ 'path', 'seats', 'checkIns' } };
        for (String g : needs.keySet()) {
            System.runAs(WCF_AppTestRoles.onTrack('path', g)) {
                Set<String> hidden = new WCF_AppPath.Counts(false, Date.today()).read().hidden;
                for (String p : needs.get(g)) System.assert(!hidden.contains(p), g + ' reads ' + p + ', but these are closed: ' + hidden);
                System.assert(hidden.containsAll(closed.get(g)), g + ': ' + hidden);
            }
        }
    }
    @IsTest static void theirWorkListIsTheirOwn() {
        Map<String, Set<String>> want = new Map<String, Set<String>>{
            RES => new Set<String>{ 'binders', 'missedSessions', 'recordings', 'weeklyChecks', 'classQuestions', 'classRecords' }, DOG => new Set<String>{ 'quizzes', 'uploads', 'heats', 'dogQuestions', 'sessions', 'dogReviews', 'paidApps' }, CR => new Set<String>{ 'volunteerHours', 'hoursToApprove', 'volunteerOutreach' } };
        Map<String, String> track = new Map<String, String>{ RES => 'resiliency', DOG => 'k9', CR => 'community' };
        for (String g : want.keySet()) {
            System.runAs(WCF_AppTestRoles.onTrack('todo', g)) {
                Map<String, Object> waiting = WCF_AppTodo.everything();
                Set<String> areas = ((Map<String, Object>) waiting.get('areas')).keySet().clone();
                System.assert(areas.contains('social'), g + ' answers the messages about its own topics');
                System.assert(areas.contains('bookings'), g + ' has its own bookings');
                System.assert(areas.contains('meetings'), g + ' has its own meetings');
                areas.removeAll(new Set<String>{ 'asks', 'approvals', 'approved', 'social', 'bookings', 'meetings' });   // every track has these
                System.assertEquals(want.get(g), areas, g);
                System.assertEquals(new List<String>{ track.get(g) }, (List<String>) waiting.get('tracks'), g);
                System.assertEquals(new List<String>(), (List<String>) waiting.get('failed'), g);
                System.assertEquals(g == CR, waiting.get('store'), g);
            }
        }
    }
    /** Community relations puts an event in the app, sees who signed up and keeps notes. The other tracks get none of it. */
    @IsTest static void onlyCommunityRelationsRunsTheEvents() {
        User u = WCF_AppTestRoles.onTrack('events', CR);
        // Making a campaign takes Salesforce's own Marketing User box as well: see the README.
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = u.Id, UserPermissionsMarketingUser = true); }
        Id who = person(), made;
        String day = String.valueOf(WCF_AppApi.todayEt().addDays(20));
        Map<String, Object> form = new Map<String, Object>{ 'id' => null, 'kind' => 'event', 'title' => 'ZZTEST Track cookout', 'date' => day, 'endDate' => null,
            'time' => null, 'place' => null, 'details' => null, 'link' => null, 'button' => null, 'image' => null, 'listing' => 'Show' };
        System.runAs(u) { made = (Id) ((Map<String, Object>) events('promote', 'POST', 'event', null, form, 200).get('event')).get('id'); }
        WCF_MemberEvents.haveStatuses(made);
        insert new CampaignMember(CampaignId = made, ContactId = who, Status = WCF_MemberEvents.CONFIRMED);
        Map<String, String> one = new Map<String, String>{ 'id' => who }, it = new Map<String, String>{ 'id' => made };
        Map<String, Object> note = new Map<String, Object>{ 'contactId' => who, 'eventId' => made, 'rating' => null, 'types' => null, 'text' => 'Ran the grill.' };
        System.runAs(u) {
            System.assert(JSON.serialize(events('eventsignups', 'GET', 'events', null, null, 200)).contains('ZZTEST Track cookout'));
            System.assert(JSON.serialize(events('eventsignups', 'GET', 'event', it, null, 200)).contains('TrackTest'));
            System.assert(JSON.serialize(events('eventsignups', 'POST', 'note', null, note, 200)).contains('Ran the grill.'));
            System.assert(JSON.serialize(events('eventsignups', 'GET', 'person', one, null, 200)).contains('Ran the grill.'));
        }
        for (String g : new List<String>{ RES, DOG }) System.runAs(WCF_AppTestRoles.onTrack('noevents', g)) {
            events('eventsignups', 'GET', 'events', null, null, 403);
            events('eventsignups', 'GET', 'person', one, null, 403);
            events('promote', 'POST', 'event', null, form, 403);
        }
    }
    static Map<String, Object> events(String api, String method, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcf' + api + '/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (api == 'promote') { if (method == 'GET') WCF_AppPromote.doGet(); else WCF_AppPromote.doPost(); }
        else if (method == 'GET') WCF_AppEventSignups.doGet();
        else WCF_AppEventSignups.doPost();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, api + ' ' + path + ': ' + raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }

    static Set<String> shut(Map<String, Object> page) {
        System.assertEquals(200, page.get('_status'), JSON.serialize(page));
        Set<String> out = new Set<String>();
        for (String k : page.keySet()) {
            Object v = page.get(k);
            if (k == 'available' && v == false) out.add(k);
            // Form errors need the WCF Form Errors access, which stays with whoever fixes the forms.
            if (k != 'formErrors' && v instanceof Map<String, Object> && ((Map<String, Object>) v).get('available') == false) out.add(k);
        }
        return out;
    }

    @IsTest static void thePersonPageShowsOnlyTheirProgram() {
        Map<String, Set<String>> want = new Map<String, Set<String>>{ RES => new Set<String>{ 'resiliency' }, DOG => new Set<String>{ 'k9' }, CR => new Set<String>() };
        for (String g : want.keySet()) {
            User u = WCF_AppTestRoles.onTrack('person', g);
            Map<String, Object> p = call(u, 'GET', 'person', new Map<String, String>{ 'id' => person() }, null);
            System.assertEquals(200, p.get('_status'), g + ' ' + JSON.serialize(p));
            System.assertEquals(want.get(g), keys(p.get('tracks')), g);
            Map<String, Object> found = call(u, 'POST', 'people', null, new Map<String, Object>{ 'q' => 'TrackTest' });
            System.assertEquals(200, found.get('_status'), g + ' can search for a person');
        }
        // App sign-in alone, with no track and nothing else, shows neither.
        User plain = WCF_AppTestRoles.account('plain', WCF_AppTestRoles.minimumAccess(), new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(plain) { System.assert(!WCF_AppTracks.opens('resiliency') && !WCF_AppTracks.opens('k9')); }
        // Leadership, on no track, sees both.
        System.assertEquals(new Set<String>{ 'resiliency', 'k9' }, keys(call(WCF_AppTestRoles.runnerAsResponder(), 'GET', 'person', new Map<String, String>{ 'id' => person() }, null).get('tracks')));
    }

    /** The person page also looks for a second record of the same person. It opens on every track, with only what that track may read. */
    @IsTest static void aPossibleDuplicateShowsNoProgramOfAnotherTrack() {
        Contact twin = new Contact(FirstName = 'Zz', LastName = 'TrackTest', Email = 'zz.track@example.org', LeadSource = 'Web', Interest_Status__c = 'Interested');
        insert twin;
        Test.setFixedSearchResults(new List<Id>{ twin.Id });
        Id first = [SELECT Id FROM Contact WHERE LastName = 'TrackTest' AND Id != :twin.Id].Id;
        Map<Id, Contact> now = new Map<Id, Contact>([SELECT Interest_Status__c FROM Contact WHERE Id IN (:first, :twin.Id) AND Interest_Status__c != null]);
        System.assertEquals(2, now.size(), 'both have a program status to hide');
        Map<String, Set<String>> want = new Map<String, Set<String>>{
            RES => new Set<String>{ 'classes' }, DOG => new Set<String>{ 'applications' }, CR => new Set<String>() };
        for (String g : want.keySet()) System.runAs(WCF_AppTestRoles.onTrack('twin', g)) {
            Map<String, Object> page = mergePage('person', new Map<String, String>{ 'id' => first });
            Map<String, Object> m = (Map<String, Object>) ((List<Object>) page.get('matches'))[0];
            System.assertEquals(twin.Id, m.get('id'), g);
            System.assertEquals('zz.track@example.org', m.get('email'), g);
            System.assertEquals(g == RES ? now.get(twin.Id).Interest_Status__c : null, m.get('status'), g);
            Map<String, Object> pair = (Map<String, Object>) mergePage('pair', new Map<String, String>{ 'keep' => first, 'gone' => twin.Id }).get('compare');
            Map<String, Object> side = (Map<String, Object>) pair.get('keep');
            System.assertEquals(g == RES ? now.get(first).Interest_Status__c : null, side.get('status'), g);
            Map<String, Object> counts = (Map<String, Object>) side.get('counts');
            System.assertEquals(want.get(g), counts.keySet(), g);
            if (g == DOG) System.assertEquals(1, counts.get('applications'), 'the Resiliency program record is not counted');
        }
    }
    static Map<String, Object> mergePage(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmerge/v1/' + path;
        req.httpMethod = 'GET';
        req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppMerge.doGet();
        String raw = RestContext.response.responseBody.toString();
        System.assertEquals(200, RestContext.response.statusCode, path + ': ' + raw);
        return (Map<String, Object>) JSON.deserializeUntyped(raw);
    }

    @IsTest static void theirAlertsAndTheirNewsAreTheirOwn() {
        Map<String, Set<String>> want = new Map<String, Set<String>>{
            RES => new Set<String>{ 'interest', 'call_request' }, DOG => new Set<String>{ 'dog_app' }, CR => new Set<String>{ 'inquiry', 'partner', 'volunteer' } };
        for (String g : want.keySet()) {
            User u = WCF_AppTestRoles.onTrack('alerts', g);
            Set<String> kinds = new Set<String>();
            Map<String, Integer> news = new Map<String, Integer>();
            System.runAs(u) {
                RestRequest req = new RestRequest();
                req.requestURI = '/services/apexrest/wcfalerts/v1/feed';
                RestContext.request = req;
                RestContext.response = new RestResponse();
                WCF_AppAlerts.doGet();
                Map<String, Object> feed = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
                for (Object o : (List<Object>) feed.get('items')) kinds.add((String) ((Map<String, Object>) o).get('kind'));
                for (Object o : (List<Object>) WCF_AppTools.since(System.now().addHours(-1)).get('items')) {
                    Map<String, Object> i = (Map<String, Object>) o;
                    news.put((String) i.get('key'), (Integer) i.get('count'));
                }
            }
            System.assertEquals(want.get(g), kinds, g);
            System.assert(news.get('work') == (g == RES ? 2 : g == DOG ? 1 : 3), g + ' ' + news);
            System.assertEquals(g == RES, news.containsKey('interest'), g + ' ' + news);
            System.assertEquals(g == RES, news.containsKey('checkins'), g + ' ' + news);
            System.assertEquals(g == DOG, news.containsKey('apps'), g + ' ' + news);
            System.assert(!news.containsKey('formErrors'), g + ' ' + news);
        }
    }

    @IsTest static void onlyCanineOperationsReviewsAnApplication() {
        WCF_Program__c p = [SELECT Id FROM WCF_Program__c WHERE Program_Type__c = 'WCF Service Dog Program' AND Contact__c = :person()];
        WCF_Reference__c ref = new WCF_Reference__c(WCF_Program__c = p.Id, Name = 'Zz Reference');
        insert ref;
        User dog = WCF_AppTestRoles.onTrack('review', DOG);
        Map<String, Object> one = review(dog, 'GET', 'one', p.Id, null);
        System.assertEquals(200, one.get('_status'), JSON.serialize(one));
        for (String k : new List<String>{ 'healthAvailable', 'referencesAvailable', 'logAvailable', 'canLog' }) System.assertEquals(true, one.get(k), k);
        System.assertEquals(200, review(dog, 'GET', 'health', p.Id, null).get('_status'));
        Map<String, Object> entry = new Map<String, Object>{ 'referenceId' => ref.Id, 'on' => String.valueOf(WCF_AppApi.todayEt()), 'method' => 'Phone', 'outcome' => 'No answer', 'note' => 'zz' };
        System.assertEquals(200, review(dog, 'POST', 'contact', null, entry).get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Reference_Contact__c WHERE WCF_Reference__c = :ref.Id]);
        for (User u : new List<User>{ WCF_AppTestRoles.onTrack('noreview', RES), WCF_AppTestRoles.onTrack('noreview2', CR) }) {
            System.assertEquals(403, review(u, 'GET', 'one', p.Id, null).get('_status'));
            System.assertEquals(403, review(u, 'POST', 'contact', null, entry).get('_status'));
        }
    }
    static Map<String, Object> review(User u, String method, String path, Id id, Map<String, Object> body) {
        WCF_MemberApplication.testForm = Blob.valueOf('{"sections":[]}');
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/dog-review/' + path;
        if (id != null) req.params.put('id', id);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppDogReview.doGet(); else WCF_AppDogReview.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }

    @IsTest static void whatStaysClosedIsClosedInSalesforceItself() {
        User res = WCF_AppTestRoles.onTrack('resfls', RES), dog = WCF_AppTestRoles.onTrack('dogfls', DOG), cr = WCF_AppTestRoles.onTrack('crfls', CR);
        for (User u : new List<User>{ res, dog, cr }) {
            System.runAs(u) {
                Map<String, Schema.SObjectField> a = Schema.SObjectType.Assessment_Result__c.fields.getMap(), p = Schema.SObjectType.WCF_Program__c.fields.getMap();
                for (List<String> m : WCF_AppSafety.MEASURES) for (String f : new List<String>{ m[1], m[2] })
                    System.assert(!a.get(f).getDescribe().isAccessible(), 'assessment score ' + f);
                for (String f : p.keySet()) if (Pattern.matches('(baseline|latest|change)_.*|assessment_count__c', f))
                    System.assert(!p.get(f).getDescribe().isAccessible(), 'score on the program record ' + f);
                System.assert(!Schema.SObjectType.Opportunity.isAccessible(), 'gifts');
                System.assert(!Schema.SObjectType.WCF_Staff_Cost_Rate__c.isAccessible(), 'pay');
                System.assert(!WCF_AppSafety.canSeeFlags() && !WCF_AppSafety.canSeeScores());
            }
        }
        System.runAs(res) {
            System.assert(!Schema.SObjectType.WCF_Program__c.isAccessible() && !Schema.SObjectType.WCF_Application_Health__c.isAccessible(), 'service dog applications');
        }
        System.runAs(dog) {
            System.assert(Schema.SObjectType.WCF_Application_Health__c.isAccessible());
            System.assert(!Schema.SObjectType.Program_Enrollment__c.isAccessible() && !Schema.SObjectType.Cohort__c.isAccessible(), 'Resiliency classes');
            System.assertEquals(1, [SELECT COUNT() FROM WCF_Program__c WHERE Contact__r.LastName = 'TrackTest' WITH USER_MODE], 'the service dog record, not the Resiliency one');
        }
        System.runAs(cr) {
            System.assert(!Schema.SObjectType.Program_Enrollment__c.isAccessible() && !Schema.SObjectType.WCF_Program__c.isAccessible() && !Schema.SObjectType.Assessment_Result__c.isAccessible());
        }
    }

    @IsTest static void aResponderOnATrackAlsoGetsTheFlagsAndNothingMore() {
        User u = WCF_AppTestRoles.onTrack('resp', RES);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'WCF_Safety_Responder'].Id);
        }
        WCF_AppSafety.reset();
        System.assertEquals(new Set<String>{ 'New Interest', 'Call Request', 'High-Risk Result', 'Check-in Follow-up' }, reasons(call(u, 'GET', 'work', null, null)));
    }

    @IsTest static void theAppIsToldTheTrackForItsMenu() {
        Map<String, Object> m = call(WCF_AppTestRoles.onTrack('menu', CR), 'GET', 'me', null, null);
        System.assertEquals('community', m.get('track'));
        System.assertEquals(false, m.get('agents'));
        System.assertEquals(false, m.get('flags'));
        System.assertEquals(new List<Object>{ 'WCF_Store_Orders', 'WCF_Website_Events' }, m.get('roles'));
        System.assertEquals(null, call(WCF_AppTestRoles.staff('nomenu', new List<String>{ WCF_AppTestRoles.APP }), 'GET', 'me', null, null).get('track'));
    }

    /** Someone with only the service dog reviewer role: the restriction rules, not the app, keep everything else away. */
    @IsTest static void aServiceDogReviewerSeesOnlyServiceDogRecords() {
        User u = WCF_AppTestRoles.account('dogrev', WCF_AppTestRoles.minimumAccess(), new List<String>{ 'WCF_Service_Dog_Reviewer' });
        System.runAs(u) {
            Set<String> seen = new Set<String>();
            for (WCF_Outreach__c o : [SELECT Reason__c FROM WCF_Outreach__c WHERE Contact__r.LastName = 'TrackTest']) seen.add(o.Reason__c);
            System.assertEquals(new Set<String>{ 'Service Dog Application' }, seen);
            List<WCF_Program__c> ps = [SELECT Program_Type__c FROM WCF_Program__c WHERE Contact__r.LastName = 'TrackTest'];
            System.assertEquals(1, ps.size());
            System.assertEquals('WCF Service Dog Program', ps[0].Program_Type__c);
        }
    }
}
