/** WCF_AppEventPlan (staff), WCF_AppLargeEvent (a weekend of events) and WCF_MemberTable (guests). Everyone and every event here is made up. */
@IsTest
private class WCF_AppEventPlanTest {
    static final List<String> PLANNER = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' };
    static final Blob JPEG = EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==');

    @TestSetup
    static void data() {
        Date d0 = WCF_AppApi.todayEt();
        insert new List<Campaign>{ campaign('ZZTEST Dinner', 'Fundraising', d0, 'Show'), campaign('ZZTEST Invite only', 'Event', d0, 'Private'), campaign('ZZTEST Pantry', 'Volunteers_Campaign', d0, null),
            campaign('ZZTEST Last dinner', 'Event', d0.addDays(-90), 'Hidden'), campaign('ZZTEST Later', 'Event', d0.addDays(30), 'Show') };
        insert new List<Contact>{ new Contact(FirstName = 'Ava', LastName = 'ZZPlanOne', MailingState = 'FL'), new Contact(FirstName = 'Ben', LastName = 'ZZPlanTwo'), new Contact(FirstName = 'Cal', LastName = 'ZZPlanThree') };
        for (Campaign c : [SELECT Id FROM Campaign WHERE Name IN ('ZZTEST Dinner', 'ZZTEST Later')]) WCF_MemberEvents.haveStatuses(c.Id);
        insert new List<CampaignMember>{ new CampaignMember(CampaignId = ev('Dinner'), ContactId = who('One'), Status = 'Confirmed', Heard_About_WCF__c = 'Radio'),
            new CampaignMember(CampaignId = ev('Dinner'), ContactId = who('Two'), Status = 'Confirmed', Home_State__c = 'GA') };
    }
    static Campaign campaign(String name, String rt, Date d, String listing) {
        return new Campaign(Name = name, RecordTypeId = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(rt).getRecordTypeId(), StartDate = d, EndDate = d, IsActive = true, App_Listing__c = listing);
    }
    static Map<String, Id> ids = new Map<String, Id>();
    static Id ev(String name) { if (!ids.containsKey(name)) ids.put(name, [SELECT Id FROM Campaign WHERE Name = :('ZZTEST ' + name)].Id); return ids.get(name); }
    static Id who(String last) { if (!ids.containsKey(last)) ids.put(last, [SELECT Id FROM Contact WHERE LastName = :('ZZPlan' + last)].Id); return ids.get(last); }

    /** A large event with these events in it, without going through the page. */
    static Id gala(List<Id> events) {
        WCF_Event_Plan__c g = new WCF_Event_Plan__c(Title__c = 'Sample Gala Weekend', First_Day__c = WCF_AppApi.todayEt(), Last_Day__c = WCF_AppApi.todayEt().addDays(2));
        insert g;
        List<WCF_Event_Plan__c> ps = new List<WCF_Event_Plan__c>();
        for (Id e : events) ps.add(new WCF_Event_Plan__c(Campaign__c = e, Event_Key__c = String.valueOf(e), Part_Of__c = g.Id));
        insert ps;
        return g.Id;
    }

    static Object run(String method, String cls, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + cls + '/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = body instanceof Blob ? (Blob) body : Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (cls == 'wcflargeevent') { if (method == 'GET') WCF_AppLargeEvent.doGet(); else WCF_AppLargeEvent.doPost(); }
        else if (cls == 'wcfeventplan') { if (method == 'GET') WCF_AppEventPlan.doGet(); else WCF_AppEventPlan.doPost(); }
        else if (cls == 'wcfmembertable') { if (method == 'GET') WCF_MemberTable.doGet(); else WCF_MemberTable.doPost(); }
        else { if (method == 'GET') WCF_MemberEvents.doGet(); else WCF_MemberEvents.doPost(); }
        Boolean file = RestContext.response.headers.get('Content-Type') != 'application/json';
        System.assertEquals(expect, RestContext.response.statusCode, path + ' ' + (file ? 'a file' : RestContext.response.responseBody.toString()));
        if (file) return RestContext.response.responseBody;
        return JSON.deserializeUntyped(RestContext.response.responseBody.toString());
    }
    static Map<String, Object> plan(Id event, Integer expect) { return (Map<String, Object>) run('GET', 'wcfeventplan', 'plan', new Map<String, String>{ 'event' => event }, null, expect); }
    static Map<String, Object> save(Id event, String what, Map<String, Object> b, Integer expect) { return post('save', event, what, b, expect); }
    static Map<String, Object> drop(Id event, String what, Object id, Integer expect) { return post('remove', event, what, new Map<String, Object>{ 'id' => id }, expect); }
    static Map<String, Object> post(String path, Id event, String what, Map<String, Object> b, Integer expect) {
        Map<String, Object> all = b.clone();
        all.put('event', event);
        all.put('what', what);
        return (Map<String, Object>) run('POST', 'wcfeventplan', path, null, all, expect);
    }
    static Map<String, Object> mine(Id contact) { return (Map<String, Object>) run('GET', 'wcfmembertable', 'tables', new Map<String, String>{ 'contact' => contact }, null, 200); }
    static List<Object> rows(Map<String, Object> a, String part) { return (List<Object>) a.get(part); }
    static Map<String, Object> row(Map<String, Object> a, String part, String key, Object value) {
        for (Object o : rows(a, part)) if (((Map<String, Object>) o).get(key) == value) return (Map<String, Object>) o;
        return null;
    }
    static void photo(Id contact) {
        ContentVersion v = new ContentVersion(Title = WCF_MemberPhoto.TITLE, PathOnClient = 'p.jpg', VersionData = JPEG);
        insert v;
        insert new ContentDocumentLink(ContentDocumentId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId, LinkedEntityId = contact, ShareType = 'I');
    }

    @IsTest static void onlyPlannersAndNeverAPrivateEvent() {
        Id dinner = ev('Dinner'), secret = ev('Invite only');
        System.runAs(WCF_AppTestRoles.onTrack('noplan', 'WCF_Canine_Track')) {
            plan(dinner, 403);
            save(dinner, 'notes', new Map<String, Object>{ 'notes' => 'x' }, 403);
        }
        System.runAs(WCF_AppTestRoles.staff('plan', PLANNER)) {
            plan(secret, 404);
            save(secret, 'notes', new Map<String, Object>{ 'notes' => 'x' }, 404);
            run('GET', 'wcfeventplan', 'photos', new Map<String, String>{ 'event' => secret }, null, 404);
            Map<String, Object> p = plan(dinner, 200);
            System.assertEquals(2, rows(p, 'people').size());
            System.assertEquals(null, p.get('money'), 'money in is for the people who see Finances');
            System.assertEquals(null, p.get('notes'));
            save(dinner, 'income', new Map<String, Object>{ 'item' => 'Tickets', 'amount' => 10, 'on' => String.valueOf(WCF_AppApi.todayEt()) }, 403);
            run('POST', 'wcfeventplan', 'save', null, 'nope', 400);
            save(dinner, 'anything', new Map<String, Object>(), 400);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Event_Plan__c], 'looking, or a refusal, leaves nothing behind');
    }

    /** A shown plan with one table and these people at it, without going through the page. */
    static Id seated(Id event, List<Id> people, Boolean shown) {
        gala(new List<Id>{ event });
        WCF_Event_Plan__c p = [SELECT Id FROM WCF_Event_Plan__c WHERE Campaign__c = :event];
        p.Tables_Shown__c = shown;
        update p;
        WCF_Event_Table__c t = new WCF_Event_Table__c(Event_Plan__c = p.Id, Name = 'Table 1', Seats__c = 8);
        insert t;
        List<WCF_Event_Guest__c> gs = new List<WCF_Event_Guest__c>();
        for (Id c : people) gs.add(new WCF_Event_Guest__c(Event_Plan__c = p.Id, Table__c = t.Id, Contact__c = c, Sharing__c = 'Not answered'));
        insert gs;
        return t.Id;
    }
    static List<Object> mates(Id contact) { return rows((Map<String, Object>) rows(mine(contact), 'tables')[0], 'people'); }

    @IsTest static void notesAndRoles() {
        Id dinner = ev('Dinner'), later = ev('Later');
        gala(new List<Id>{ dinner, later });
        System.runAs(WCF_AppTestRoles.staff('role', PLANNER)) {
            Map<String, Object> p = save(dinner, 'notes', new Map<String, Object>{ 'notes' => 'Doors at 6.\nDinner at 7.' }, 200);
            System.assertEquals('Doors at 6.\nDinner at 7.', p.get('notes'));
            p = save(dinner, 'role', new Map<String, Object>{ 'kind' => 'Emergency', 'job' => 'Nearest hospital', 'phone' => '(555) 010-0199' }, 200);
            Object r = ((Map<String, Object>) rows(p, 'roles')[0]).get('id');
            save(dinner, 'role', new Map<String, Object>{ 'kind' => 'Emergency', 'job' => 'No number' }, 400);
            save(dinner, 'role', new Map<String, Object>{ 'kind' => 'Boss', 'job' => 'x' }, 400);
            Test.startTest();
            p = save(dinner, 'role', new Map<String, Object>{ 'id' => r, 'kind' => 'In charge', 'job' => 'Check-in table', 'name' => 'Sample Person' }, 200);
            System.assertEquals('Check-in table', ((Map<String, Object>) rows(p, 'roles')[0]).get('job'));
            save(later, 'role', new Map<String, Object>{ 'id' => r, 'kind' => 'In charge', 'job' => 'x' }, 404);
            drop(later, 'role', r, 404);
            System.assertEquals(0, rows(drop(dinner, 'role', r, 200), 'roles').size());
        }
    }

    @IsTest static void tablesAndSeats() {
        Id dinner = ev('Dinner');
        gala(new List<Id>{ dinner });
        System.runAs(WCF_AppTestRoles.staff('seat', PLANNER)) {
            Map<String, Object> p = save(dinner, 'table', new Map<String, Object>{ 'name' => 'Table 1', 'seats' => 2 }, 200);
            Object t = ((Map<String, Object>) rows(p, 'tables')[0]).get('id');
            save(dinner, 'table', new Map<String, Object>{ 'name' => '', 'seats' => 2 }, 400);
            p = save(dinner, 'seat', new Map<String, Object>{ 'personId' => who('One'), 'tableId' => t, 'seat' => 1 }, 200);
            System.assertEquals(1, rows(p, 'people').size(), 'one still without a place');
            save(dinner, 'seat', new Map<String, Object>{ 'personId' => who('Two'), 'tableId' => t, 'seat' => 1 }, 409);
            save(dinner, 'seat', new Map<String, Object>{ 'personId' => who('Two'), 'tableId' => t, 'seat' => 3 }, 400);
            Test.startTest();
            save(dinner, 'seat', new Map<String, Object>{ 'name' => 'Guest of Ava', 'tableId' => t }, 200);
            save(dinner, 'seat', new Map<String, Object>{ 'personId' => who('Two'), 'tableId' => t }, 409);
            save(dinner, 'table', new Map<String, Object>{ 'id' => t, 'name' => 'Table 1', 'seats' => 1 }, 409);
            // Someone added by hand joins the event's own list.
            p = save(dinner, 'seat', new Map<String, Object>{ 'personId' => who('Three') }, 200);
            System.assertEquals(3, ((Map<String, Object>) p.get('counts')).get('signedUp'));
            p = drop(dinner, 'table', t, 200);
            System.assertEquals(3, rows(p, 'guests').size(), 'guests stay, without a table');
            System.assertEquals(null, row(p, 'guests', 'personId', who('One')).get('tableId'));
        }
    }

    @IsTest static void aCardShowsOnlyWhenThePersonSaysSo() {
        Id dinner = ev('Dinner'), one = who('One'), two = who('Two');
        photo(two);
        seated(dinner, new List<Id>{ one, two }, false);
        User u = WCF_AppTestRoles.staff('card', PLANNER);
        System.runAs(u) { save(dinner, 'card', new Map<String, Object>{ 'personId' => two, 'headline' => 'Owner, Sample Knives', 'bio' => 'Makes knives.', 'told' => false }, 200); }
        System.assertEquals(0, rows(mine(one), 'tables').size(), 'staff have not opened it to guests');
        System.runAs(u) { save(dinner, 'shown', new Map<String, Object>{ 'shown' => true }, 200); }
        Map<String, Object> t = (Map<String, Object>) rows(mine(one), 'tables')[0];
        System.assertEquals('Table 1', t.get('table'));
        System.assertEquals('asked', t.get('sharing'));
        System.assertEquals(0, rows(t, 'people').size(), 'the other person has not said yes');
        Test.startTest();
        run('POST', 'wcfmembertable', 'card', null, new Map<String, Object>{ 'contact' => two, 'event' => dinner, 'headline' => 'Owner, Sample Knives', 'bio' => 'I make knives.', 'share' => true }, 200);
        Map<String, Object> seen = (Map<String, Object>) mates(one)[0];
        System.assertEquals(new Set<String>{ 'name', 'headline', 'bio', 'photo' }, seen.keySet());
        System.assertEquals('Ben Z.', seen.get('name'));
        System.assertEquals('I make knives.', seen.get('bio'));
        String doc = (String) seen.get('photo');
        System.assertNotEquals(null, doc, 'the photo is part of the card');
        run('POST', 'wcfmembertable', 'card', null, new Map<String, Object>{ 'contact' => two, 'event' => dinner, 'headline' => 'x', 'bio' => null, 'share' => true, 'photo' => false }, 400);
        run('GET', 'wcfmembertable', 'photo', new Map<String, String>{ 'contact' => one, 'event' => dinner, 'photo' => doc }, null, 200);
        System.assertEquals(String.valueOf(one), RestContext.response.headers.get('X-WCF-Contact'));
        run('GET', 'wcfmembertable', 'photo', new Map<String, String>{ 'contact' => who('Three'), 'event' => dinner, 'photo' => doc }, null, 404);
        System.assertEquals(0, rows(mine(who('Three')), 'tables').size());
    }

    @IsTest static void newWordsNeedANewYesAndANoStands() {
        Id dinner = ev('Dinner'), one = who('One'), two = who('Two');
        photo(two);
        seated(dinner, new List<Id>{ one, two }, true);
        User u = WCF_AppTestRoles.staff('word', PLANNER);
        Map<String, Object> card = new Map<String, Object>{ 'contact' => two, 'event' => dinner, 'headline' => 'Owner', 'bio' => 'I make knives.', 'share' => true };
        run('POST', 'wcfmembertable', 'card', null, card, 200);
        String doc = (String) ((Map<String, Object>) mates(one)[0]).get('photo');
        System.assertNotEquals(null, doc);
        System.runAs(u) { System.assertEquals('Not answered', row(save(dinner, 'card', new Map<String, Object>{ 'personId' => two, 'headline' => 'Maker', 'bio' => null, 'told' => false }, 200), 'guests', 'personId', two).get('sharing')); }
        System.assertEquals(0, mates(one).size());
        Test.startTest();
        card.put('share', false);
        run('POST', 'wcfmembertable', 'card', null, card, 200);
        System.runAs(u) { save(dinner, 'card', new Map<String, Object>{ 'personId' => two, 'headline' => 'Owner', 'bio' => null, 'told' => true }, 409); }
        System.assertEquals(0, mates(one).size());
        run('GET', 'wcfmembertable', 'photo', new Map<String, String>{ 'contact' => one, 'event' => dinner, 'photo' => doc }, null, 404);
    }

    @IsTest static void toldStaffLastBioAndPrivacy() {
        Id dinner = ev('Dinner'), old = ev('Last dinner'), one = who('One'), two = who('Two');
        photo(two);
        gala(new List<Id>{ dinner, old });
        System.runAs(WCF_AppTestRoles.staff('told', PLANNER)) {
            save(old, 'card', new Map<String, Object>{ 'personId' => two, 'headline' => 'Coach', 'bio' => 'Runs a gym.', 'told' => true }, 200);
            Object t = ((Map<String, Object>) rows(save(dinner, 'table', new Map<String, Object>{ 'name' => 'Head table' }, 200), 'tables')[0]).get('id');
            Map<String, Object> p = save(dinner, 'seat', new Map<String, Object>{ 'personId' => two, 'tableId' => t }, 200);
            System.assertEquals('Coach', row(p, 'guests', 'personId', two).get('headline'), 'their words from last time');
            System.assertEquals('Not answered', row(p, 'guests', 'personId', two).get('sharing'), 'a yes is for one event');
            p = save(dinner, 'card', new Map<String, Object>{ 'personId' => two, 'headline' => 'Coach', 'bio' => 'Runs a gym.', 'told' => true }, 200);
            System.assertEquals('Told staff', row(p, 'guests', 'personId', two).get('answeredIn'));
            Test.startTest();
            p = save(dinner, 'seat', new Map<String, Object>{ 'name' => 'Guest of Ben', 'tableId' => t }, 200);
            save(dinner, 'card', new Map<String, Object>{ 'id' => row(p, 'guests', 'name', 'Guest of Ben').get('id'), 'headline' => 'x', 'told' => true }, 400);
            save(dinner, 'seat', new Map<String, Object>{ 'personId' => one, 'tableId' => t }, 200);
            save(dinner, 'shown', new Map<String, Object>{ 'shown' => true }, 200);
        }
        List<Object> people = rows((Map<String, Object>) rows(mine(one), 'tables')[0], 'people');
        System.assertEquals(1, people.size(), 'never a guest WCF only has a name for');
        System.assertNotEquals(null, ((Map<String, Object>) people[0]).get('photo'), 'a yes told to staff shows the card with its photo');
    }

    @IsTest static void cancelledOrPrivateIsGone() {
        Id dinner = ev('Dinner'), one = who('One'), two = who('Two');
        seated(dinner, new List<Id>{ one, two }, true);
        update new WCF_Event_Guest__c(Id = [SELECT Id FROM WCF_Event_Guest__c WHERE Contact__c = :two].Id, Sharing__c = 'Share', Headline__c = 'Coach', Answered_In__c = 'App', Answered_On__c = System.now());
        System.assertEquals(1, mates(one).size());
        update new CampaignMember(Id = [SELECT Id FROM CampaignMember WHERE CampaignId = :dinner AND ContactId = :two].Id, Status = 'Canceled');
        System.assertEquals(0, mates(one).size(), 'someone who cancelled is gone');
        System.assertEquals(0, rows(mine(two), 'tables').size());
        update new Campaign(Id = dinner, App_Listing__c = 'Private');
        System.assertEquals(0, rows(mine(one), 'tables').size());
    }

    @IsTest static void theDoorAndTheirPhoto() {
        Id dinner = ev('Dinner'), one = who('One');
        photo(one);
        System.runAs(WCF_AppTestRoles.staff('door', PLANNER)) {
            Map<String, Object> ph = (Map<String, Object>) run('GET', 'wcfeventplan', 'photos', new Map<String, String>{ 'event' => dinner }, null, 200);
            System.assertEquals(new List<Object>{ String.valueOf(one) }, rows(ph, 'people'));
            System.assertEquals(EncodingUtil.base64Encode(JPEG), EncodingUtil.base64Encode((Blob) run('GET', 'wcfeventplan', 'photo', new Map<String, String>{ 'event' => dinner, 'person' => one }, null, 200)));
            run('GET', 'wcfeventplan', 'photo', new Map<String, String>{ 'event' => ev('Later'), 'person' => one }, null, 404);
            Map<String, Object> p = save(dinner, 'here', new Map<String, Object>{ 'personId' => one, 'here' => true }, 200);
            System.assertEquals(1, ((Map<String, Object>) p.get('counts')).get('came'));
            p = save(dinner, 'seat', new Map<String, Object>{ 'name' => 'Guest of Ava' }, 200);
            Test.startTest();
            p = save(dinner, 'here', new Map<String, Object>{ 'id' => row(p, 'guests', 'name', 'Guest of Ava').get('id'), 'here' => true }, 200);
            System.assertEquals(2, ((Map<String, Object>) p.get('counts')).get('came'));
            p = save(dinner, 'here', new Map<String, Object>{ 'personId' => one, 'here' => false }, 200);
            System.assertEquals(1, ((Map<String, Object>) p.get('counts')).get('came'));
            save(ev('Later'), 'here', new Map<String, Object>{ 'personId' => one, 'here' => true }, 409);
            save(ev('Pantry'), 'here', new Map<String, Object>{ 'personId' => one, 'here' => true }, 409);
            save(dinner, 'here', new Map<String, Object>{ 'personId' => who('Three'), 'here' => true }, 404);
        }
    }

    @IsTest static void costsReceiptsAndPictures() {
        Id dinner = ev('Dinner');
        String today = String.valueOf(WCF_AppApi.todayEt());
        System.runAs(WCF_AppTestRoles.staff('cost', PLANNER)) {
            Map<String, Object> p = save(dinner, 'cost', new Map<String, Object>{ 'category' => 'Venue', 'item' => 'Room', 'vendor' => 'Sample Hall', 'amount' => 1200.5, 'on' => today }, 200);
            Object x = ((Map<String, Object>) rows(p, 'costs')[0]).get('id');
            for (Map<String, Object> bad : new List<Map<String, Object>>{ new Map<String, Object>{ 'amount' => -1 }, new Map<String, Object>{ 'amount' => 1.234 }, new Map<String, Object>{ 'on' => '2090-01-01' }, new Map<String, Object>{ 'category' => 'Yachts' }, new Map<String, Object>{ 'item' => ' ' } }) {
                Map<String, Object> b = new Map<String, Object>{ 'category' => 'Venue', 'item' => 'Room', 'amount' => 10, 'on' => today };
                b.putAll(bad);
                save(dinner, 'cost', b, 400);
            }
            p = (Map<String, Object>) run('POST', 'wcfeventplan', 'file', new Map<String, String>{ 'event' => dinner, 'cost' => (String) x, 'name' => 'Hall receipt', 'type' => 'pdf' }, Blob.valueOf('%PDF-1.4 sample'), 200);
            Map<String, Object> f = (Map<String, Object>) rows((Map<String, Object>) rows(p, 'costs')[0], 'files')[0];
            System.assertEquals('Hall receipt', f.get('name'));
            System.assertEquals('pdf', f.get('type'));
            Map<String, String> ask = new Map<String, String>{ 'event' => dinner, 'file' => (String) f.get('id') };
            System.assertEquals('%PDF-1.4 sample', ((Blob) run('GET', 'wcfeventplan', 'file', ask, null, 200)).toString());
            ask.put('event', ev('Later'));
            run('GET', 'wcfeventplan', 'file', ask, null, 404);
            run('POST', 'wcfeventplan', 'file', new Map<String, String>{ 'event' => dinner, 'name' => 'x', 'type' => 'pdf' }, Blob.valueOf('%PDF-'), 400);
            p = (Map<String, Object>) run('POST', 'wcfeventplan', 'file', new Map<String, String>{ 'event' => dinner, 'name' => 'The room', 'type' => 'jpg' }, JPEG, 200);
            System.assertEquals(1, rows(p, 'pictures').size());
            p = drop(dinner, 'file', ((Map<String, Object>) rows(p, 'pictures')[0]).get('id'), 200);
            System.assertEquals(0, rows(p, 'pictures').size());
            System.assertEquals(0, rows(drop(dinner, 'cost', x, 200), 'costs').size());
            drop(dinner, 'cost', x, 404);
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Event_Cost__c WHERE Removed__c = true], 'Salesforce keeps a removed cost');
    }

    @IsTest static void whatCameInIsTotalsOnly() {
        Id dinner = ev('Dinner');
        Date d = WCF_AppApi.todayEt();
        Opportunity o = new Opportunity(Name = 'Planned dinner ticket', RecordTypeId = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Donation').getRecordTypeId(), StageName = 'Closed Won',
            Amount = 300, CloseDate = d, CampaignId = dinner, npe01__Do_Not_Automatically_Create_Payment__c = true, npsp__Primary_Contact__c = who('One'));
        insert o;
        System.runAs(WCF_AppTestRoles.staff('money', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff', 'WCF_Development' })) {
            Map<String, Object> p = save(dinner, 'income', new Map<String, Object>{ 'item' => 'Raffle', 'amount' => 80, 'on' => String.valueOf(d) }, 200);
            Map<String, Object> m = (Map<String, Object>) p.get('money');
            System.assertEquals(300, Decimal.valueOf(String.valueOf(((Map<String, Object>) m.get('received')).get('event'))));
            System.assertEquals(1, rows(m, 'typed').size());
            System.assert(!JSON.serialize(p).contains('dinner ticket'), 'never one payment');
            p = drop(dinner, 'income', ((Map<String, Object>) rows(m, 'typed')[0]).get('id'), 200);
            System.assertEquals(0, rows((Map<String, Object>) p.get('money'), 'typed').size());
            System.assertEquals(2, rows(p, 'states').size());
            System.assertEquals('Radio', ((Map<String, Object>) rows(p, 'heard')[0]).get('name'));
        }
    }

    @IsTest static void theTwoQuestionsAreAskedOnce() {
        Id dinner = ev('Dinner'), later = ev('Later'), two = who('Two'), three = who('Three');
        insert new CampaignMember(CampaignId = later, ContactId = three, Status = 'Confirmed');
        Map<String, Object> e = (Map<String, Object>) run('GET', 'wcfmemberevents', 'events', new Map<String, String>{ 'contact' => three }, null, 200);
        System.assertEquals(true, e.get('askHeard'));
        System.assertEquals(true, e.get('askState'));
        Map<String, Object> b = new Map<String, Object>{ 'contact' => three, 'event' => later, 'heard' => 'Radio', 'state' => 'FL' };
        Map<String, Object> r = (Map<String, Object>) run('POST', 'wcfmemberevents', 'about', null, b, 200);
        System.assertEquals(false, r.get('askHeard'));
        System.assertEquals(false, r.get('askState'));
        b.put('heard', 'TV');
        run('POST', 'wcfmemberevents', 'about', null, b, 200);
        System.assertEquals('Radio', [SELECT Heard_About_WCF__c FROM CampaignMember WHERE ContactId = :three].Heard_About_WCF__c, 'the first answer stands');
        b.put('heard', 'Carrier pigeon');
        run('POST', 'wcfmemberevents', 'about', null, b, 400);
        b.putAll(new Map<String, Object>{ 'contact' => two, 'heard' => 'TV' });
        run('POST', 'wcfmemberevents', 'about', null, b, 409);
        r = (Map<String, Object>) run('GET', 'wcfmemberevents', 'events', new Map<String, String>{ 'contact' => two }, null, 200);
        System.assertEquals(false, r.get('askState'), 'given with an earlier sign-up');
    }

    // =========================== a large event ===========================
    static Map<String, Object> large(String path, Map<String, Object> b, Integer expect) { return (Map<String, Object>) run('POST', 'wcflargeevent', path, null, b, expect); }
    static Map<String, Object> weekend(Id g) { return (Map<String, Object>) run('GET', 'wcflargeevent', 'one', new Map<String, String>{ 'large' => g }, null, 200); }

    @IsTest static void anEverydayEventHasNoPlanOrTables() {
        Id dinner = ev('Dinner');
        System.runAs(WCF_AppTestRoles.staff('plain', PLANNER)) {
            save(dinner, 'notes', new Map<String, Object>{ 'notes' => 'x' }, 409);
            save(dinner, 'table', new Map<String, Object>{ 'name' => 'Table 1' }, 409);
            save(dinner, 'role', new Map<String, Object>{ 'kind' => 'In charge', 'job' => 'x' }, 409);
            Map<String, Object> p = save(dinner, 'cost', new Map<String, Object>{ 'category' => 'Venue', 'item' => 'Room', 'amount' => 10, 'on' => String.valueOf(WCF_AppApi.todayEt()) }, 200);
            System.assertEquals(1, rows(p, 'costs').size(), 'its costs are its own');
            System.assertEquals(null, p.get('large'));
        }
    }

    @IsTest static void aWeekendHoldsSeveralEvents() {
        Id dinner = ev('Dinner'), later = ev('Later'), secret = ev('Invite only');
        String today = String.valueOf(WCF_AppApi.todayEt()), end2 = String.valueOf(WCF_AppApi.todayEt().addDays(2));
        System.runAs(WCF_AppTestRoles.staff('big', PLANNER)) {
            Map<String, Object> w = new Map<String, Object>{ 'what' => 'large', 'name' => 'Sample Gala Weekend', 'start' => today, 'end' => end2, 'place' => 'Sample Resort' };
            Map<String, Object> p = large('save', w, 200);
            Id g = (Id) ((Map<String, Object>) p.get('large')).get('id');
            w.put('end', String.valueOf(WCF_AppApi.todayEt().addDays(-1)));
            large('save', w, 400);
            large('save', new Map<String, Object>{ 'large' => g, 'what' => 'event', 'eventId' => dinner, 'add' => true }, 200);
            large('save', new Map<String, Object>{ 'large' => g, 'what' => 'event', 'eventId' => secret, 'add' => true }, 404);
            large('save', new Map<String, Object>{ 'large' => g, 'what' => 'table', 'name' => 'Table 1' }, 400);
            p = save(dinner, 'table', new Map<String, Object>{ 'name' => 'Table 1' }, 200);
            System.assertEquals(String.valueOf(g), ((Map<String, Object>) p.get('large')).get('id'));
            Test.startTest();
            save(dinner, 'cost', new Map<String, Object>{ 'category' => 'Venue', 'item' => 'Ballroom', 'amount' => 100, 'on' => today }, 200);
            large('save', new Map<String, Object>{ 'large' => g, 'what' => 'role', 'kind' => 'Emergency', 'job' => 'Medic', 'phone' => '(555) 010-0100' }, 200);
            p = large('save', new Map<String, Object>{ 'large' => g, 'what' => 'cost', 'category' => 'Printing and signs', 'item' => 'Signs', 'amount' => 25, 'on' => today }, 200);
            System.assertEquals(2, rows(p, 'costs').size());
            System.assertEquals(String.valueOf(dinner), row(p, 'costs', 'what', 'Ballroom').get('eventId'));
            System.assertEquals(null, row(p, 'costs', 'what', 'Signs').get('eventId'));
            System.assertEquals(null, p.get('money'));
            Map<String, Object> e = (Map<String, Object>) rows(p, 'events')[0];
            System.assertEquals(2, e.get('signedUp'));
            System.assertEquals(1, e.get('tables'));
            large('remove', new Map<String, Object>{ 'large' => g, 'what' => 'large' }, 409);
        }
    }

    @IsTest static void oneWeekendEachAndTakenOutHidesTables() {
        Id dinner = ev('Dinner');
        seated(dinner, new List<Id>{ who('One'), who('Two') }, true);
        Id g = [SELECT Part_Of__c FROM WCF_Event_Plan__c WHERE Campaign__c = :dinner].Part_Of__c, other = gala(new List<Id>());
        System.runAs(WCF_AppTestRoles.staff('bigout', PLANNER)) {
            Map<String, Object> list1 = (Map<String, Object>) run('GET', 'wcflargeevent', 'list', null, null, 200);
            System.assertEquals(2, rows(list1, 'items').size());
            System.assertEquals(1, rows(list1, 'inOne').size());
            large('save', new Map<String, Object>{ 'large' => other, 'what' => 'event', 'eventId' => dinner, 'add' => true }, 409);
            Map<String, Object> p = large('save', new Map<String, Object>{ 'large' => g, 'what' => 'event', 'eventId' => dinner, 'add' => false }, 200);
            System.assertEquals(0, rows(p, 'events').size());
            System.assertEquals(1, rows(large('remove', new Map<String, Object>{ 'large' => g, 'what' => 'large' }, 200), 'items').size());
        }
        System.assertEquals(0, rows(mine(who('One')), 'tables').size(), 'guests stop seeing it');
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Event_Table__c], 'the seating is kept');
    }

    @IsTest static void weekendReceiptsMoneyAndPrivacy() {
        Id dinner = ev('Dinner'), g = gala(new List<Id>{ dinner });
        insert new Opportunity(Name = 'Planned dinner ticket', RecordTypeId = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Donation').getRecordTypeId(), StageName = 'Closed Won',
            Amount = 300, CloseDate = WCF_AppApi.todayEt(), CampaignId = dinner, npe01__Do_Not_Automatically_Create_Payment__c = true, npsp__Primary_Contact__c = who('One'));
        System.runAs(WCF_AppTestRoles.staff('bigmoney', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff', 'WCF_Development' })) {
            Map<String, Object> p = (Map<String, Object>) run('POST', 'wcflargeevent', 'file', new Map<String, String>{ 'large' => g, 'name' => 'The ballroom', 'type' => 'jpg' }, JPEG, 200);
            String f = (String) ((Map<String, Object>) rows(p, 'pictures')[0]).get('id');
            run('GET', 'wcflargeevent', 'file', new Map<String, String>{ 'large' => g, 'file' => f }, null, 200);
            run('GET', 'wcfeventplan', 'file', new Map<String, String>{ 'event' => dinner, 'file' => f }, null, 404);
            p = large('save', new Map<String, Object>{ 'large' => g, 'what' => 'income', 'item' => 'Raffle', 'amount' => 80, 'on' => String.valueOf(WCF_AppApi.todayEt()) }, 200);
            Map<String, Object> m = (Map<String, Object>) p.get('money'), got = (Map<String, Object>) rows(m, 'events')[0];
            System.assertEquals(String.valueOf(dinner), got.get('eventId'));
            System.assertEquals(300, Decimal.valueOf(String.valueOf(((Map<String, Object>) got.get('received')).get('event'))));
            System.assertEquals(1, rows(m, 'typed').size());
        }
        update new Campaign(Id = dinner, App_Listing__c = 'Private');
        System.runAs(WCF_AppTestRoles.onTrack('nobig', 'WCF_Canine_Track')) { run('GET', 'wcflargeevent', 'list', null, null, 403); }
        System.runAs(WCF_AppTestRoles.staff('bigpriv', PLANNER)) { System.assertEquals(0, rows(weekend(g), 'events').size(), 'a private event never shows'); }
    }
}
