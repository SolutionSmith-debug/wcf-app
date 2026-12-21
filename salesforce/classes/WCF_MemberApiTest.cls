@IsTest
private class WCF_MemberApiTest {
    static final String SECRET = 'staff only text';

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Zoe', LastName = 'MemberApiOne', Email = 'zz.member.one@example.com'),
            new Contact(FirstName = 'Yan', LastName = 'MemberApiTwo', Email = 'zz.member.two@example.com'),
            new Contact(FirstName = 'Twin', LastName = 'MemberApiTwin', Email = 'ZZ.member.TWO@example.com')
        };
        insert cs;
        insert new WCF_Outreach__c(Contact__c = cs[0].Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now(),
            Log__c = SECRET, Details__c = SECRET);
        insert new Assessment_Result__c(Contact__c = cs[1].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-3));
    }

    static Contact who(String last) { return [SELECT Id, FirstName FROM Contact WHERE LastName = :last LIMIT 1]; }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberApi.doGet();
        String raw = RestContext.response.responseBody.toString();
        System.assert(!raw.contains(SECRET), 'staff notes never leave Salesforce');
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> home(Id cid) { return call('home', new Map<String, String>{ 'contact' => cid }); }
    static Map<String, Boolean> doneIn(Map<String, Object> h, String key) {
        for (Object t : (List<Object>) h.get('tracks')) {
            Map<String, Object> m = (Map<String, Object>) t;
            if (m.get('key') != key) continue;
            Map<String, Boolean> out = new Map<String, Boolean>();
            for (Object s : (List<Object>) m.get('steps')) {
                Map<String, Object> x = (Map<String, Object>) s;
                System.assertEquals(new Set<String>{ 'label', 'done', 'date' }, x.keySet(), 'plain steps only');
                out.put((String) x.get('label'), (Boolean) x.get('done'));
            }
            return out;
        }
        return null;
    }

    @IsTest static void eachPersonGetsOnlyTheirOwn() {
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        Map<String, Object> a = home(one.Id), b = home(two.Id);
        System.assertEquals(200, a.get('_status'));
        System.assertEquals(one.Id, a.get('contactId'));
        System.assertEquals('Zoe', a.get('firstName'));
        System.assertEquals(two.Id, b.get('contactId'));
        System.assertEquals('Yan', b.get('firstName'));
        System.assertEquals(false, doneIn(a, 'resiliency').get('Intake check-in completed'), 'the other person did the intake');
        System.assertEquals(true, doneIn(b, 'resiliency').get('Intake check-in completed'));
        System.assertEquals(null, doneIn(a, 'k9'), 'no service dog application, no track');
        System.assertEquals(new Set<String>{ 'contactId', 'firstName', 'tracks', '_status' }, a.keySet());
    }

    @IsTest static void refusesAnythingElse() {
        System.assertEquals(400, call('home', null).get('_status'));
        System.assertEquals(400, call('home', new Map<String, String>{ 'contact' => '%' }).get('_status'));
        System.assertEquals(400, home([SELECT Id FROM WCF_Outreach__c LIMIT 1].Id).get('_status'), 'wrong kind of record');
        System.assertEquals(404, call('person', new Map<String, String>{ 'id' => who('MemberApiOne').Id }).get('_status'));
        System.assertEquals(400, call('interest', new Map<String, String>{ 'since' => 'yesterday' }).get('_status'));
        Contact gone = who('MemberApiTwin');
        delete gone;
        System.assertEquals(404, home(gone.Id).get('_status'));
    }

    static Map<String, Boolean> dogAt(String stage) {
        WCF_TrackChecklist.Ctx c = new WCF_TrackChecklist.Ctx();
        c.dog = new WCF_Program__c(Service_Dog_Stage__c = stage);
        Map<String, Boolean> out = new Map<String, Boolean>();
        for (Object s : WCF_MemberApi.dogSteps(c)) out.put((String) ((Map<String, Object>) s).get('label'), (Boolean) ((Map<String, Object>) s).get('done'));
        return out;
    }

    @IsTest static void dogStagesArePlainAndNeverShowADecline() {
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => false, 'In review' => false, 'Interview' => false, 'Decision' => false }, dogAt('Registration Started'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => false, 'Interview' => false, 'Decision' => false }, dogAt('Application Submitted'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => true, 'Decision' => false }, dogAt('Board Review'));
        System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => true, 'Decision' => true }, dogAt('Approved/Placed'));
        for (String closed : new List<String>{ 'Declined', 'Disqualified' })
            System.assertEquals(new Map<String, Boolean>{ 'Application received' => true, 'In review' => true, 'Interview' => false, 'Decision' => false }, dogAt(closed));
    }

    @IsTest static void interestFormsWithTheExactContact() {
        String since = WCF_AppApi.iso(System.now().addMinutes(-10));
        Contact one = who('MemberApiOne'), two = who('MemberApiTwo');
        insert new WCF_Outreach__c(Contact__c = two.Id, Reason__c = 'New Interest', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        insert new WCF_Outreach__c(Contact__c = two.Id, Reason__c = 'High-Risk Result', Status__c = 'Pending Outreach', Opened_On__c = System.now());
        List<Object> items = (List<Object>) call('interest', new Map<String, String>{ 'since' => since }).get('items');
        System.assertEquals(2, items.size(), 'interest forms only');
        Map<Id, Map<String, Object>> byContact = new Map<Id, Map<String, Object>>();
        for (Object i : items) byContact.put((Id) ((Map<String, Object>) i).get('contactId'), (Map<String, Object>) i);
        System.assertEquals('zz.member.one@example.com', byContact.get(one.Id).get('email'));
        System.assertEquals(1, byContact.get(one.Id).get('sameEmail'));
        System.assertEquals(false, byContact.get(one.Id).get('hasRecords'));
        System.assertEquals(true, byContact.get(one.Id).get('fromForm'));
        System.assertEquals(2, byContact.get(two.Id).get('sameEmail'), 'same address on another Contact, any capitals');
        System.assertEquals(true, byContact.get(two.Id).get('hasRecords'), 'already has assessment results');

        update new Contact(Id = one.Id, Interest_Notes__c = WCF_Outreach.BRIDGE_NOTE + ' 12/01');
        for (Object i : (List<Object>) call('interest', new Map<String, String>{ 'since' => since }).get('items'))
            if (((Map<String, Object>) i).get('contactId') == one.Id) System.assertEquals(false, ((Map<String, Object>) i).get('fromForm'));
        System.assertEquals(0, ((List<Object>) call('interest', new Map<String, String>{ 'since' => WCF_AppApi.iso(System.now().addHours(1)) }).get('items')).size());
    }
}
