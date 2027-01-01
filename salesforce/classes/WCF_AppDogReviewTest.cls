/**
 * The application review page: what a reviewer reads, that health answers need their own access and their own call, that
 * nobody opens their own application, and that a reference's status always follows its newest log entry.
 * Access is given here by a permission set made in the test, so these pass whatever the org's own sets hold.
 */
@IsTest
private class WCF_AppDogReviewTest {
    static final String SECRET = 'zz private health answer';
    static final String FORM = '{"sections":['
        + '{"key":"you","title":"About you","items":[{"type":"note","body":[]},{"type":"text","key":"firstName","label":"First name"},{"type":"date","key":"dob","label":"Date of birth"}]},'
        + '{"key":"service","title":"Your service","items":[{"type":"choice","key":"applicantType","label":"Kind"},'
        + '{"type":"text","key":"unit","label":"Unit","when":{"key":"applicantType","is":"Veteran"}},'
        + '{"type":"int","key":"deployments","label":"Veteran deployments","when":{"key":"applicantType","is":"Veteran"}},'
        + '{"type":"int","key":"responderDeployments","label":"Responder deployments","when":{"key":"applicantType","is":"First Responder"}}]},'
        + '{"key":"health","title":"Your health","items":[{"type":"long","key":"disabilityDetail","label":"Disability"}]},'
        + '{"key":"care","title":"Care","items":[{"type":"choice","key":"travelsAbroad","label":"Travel abroad?"},{"type":"text","key":"waiverCode","label":"Waiver code"}]}]}';

    static User reviewer(Boolean health) {
        User u = WCF_AppTestRoles.staff('dogreview' + (health ? 'h' : 'n'), new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSet ps = new PermissionSet(Name = 'ZZ_Dog_Review_' + (health ? 'H' : 'N'), Label = 'ZZ dog review test ' + (health ? 'H' : 'N'));
            insert ps;
            List<SObject> give = new List<SObject>{ obj(ps.Id, 'WCF_Program__c', false), obj(ps.Id, 'Contact', false) };
            insert give;
            give = new List<SObject>{ obj(ps.Id, 'WCF_Reference__c', false) };
            if (health) give.add(obj(ps.Id, 'WCF_Application_Health__c', false));
            insert give;
            insert obj(ps.Id, 'WCF_Reference_Contact__c', true);
            List<String> fields = new List<String>{ 'WCF_Program__c.Service_Unit__c', 'WCF_Program__c.Deployment_Count__c', 'WCF_Program__c.Travels_Outside_CONUS__c',
                'WCF_Program__c.Fee_Waiver_Code_Entered__c', 'WCF_Program__c.Service_Dog_Stage__c', 'WCF_Program__c.Signature_Date__c', 'WCF_Program__c.Application_Submitted_Date__c',
                'WCF_Program__c.Application_Fee_Paid__c', 'WCF_Program__c.Fee_Waived__c', 'WCF_Program__c.Program_Type__c', 'WCF_Program__c.Contact__c', 'Contact.Birthdate', 'Contact.Population__c',
                'WCF_Reference__c.Phone__c', 'WCF_Reference__c.Contact_Status__c', 'WCF_Reference__c.Contact_Status_On__c', 'WCF_Reference_Contact__c.Note__c' };
            if (health) fields.add('WCF_Application_Health__c.Disability_Detail__c');
            List<FieldPermissions> fp = new List<FieldPermissions>();
            for (String f : fields) if (canGive(f)) fp.add(new FieldPermissions(ParentId = ps.Id, SobjectType = f.substringBefore('.'), Field = f, PermissionsRead = true,
                PermissionsEdit = f.startsWith('WCF_Reference_Contact__c')));
            insert fp;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id);
        }
        return u;
    }
    static ObjectPermissions obj(Id ps, String name, Boolean create) {
        return new ObjectPermissions(ParentId = ps, SobjectType = name, PermissionsRead = true, PermissionsCreate = create, PermissionsViewAllRecords = !create && name != 'Contact' && name != 'WCF_Application_Health__c' && name != 'WCF_Reference__c');
    }
    static Boolean canGive(String f) {
        return Schema.getGlobalDescribe().get(f.substringBefore('.')).getDescribe().fields.getMap().get(f.substringAfter('.')).getDescribe().isPermissionable();
    }

    static WCF_Program__c application() {
        Contact c = new Contact(FirstName = 'Zz', LastName = 'ZZTEST Reviewed', Birthdate = Date.newInstance(1985, 4, 12), Population__c = 'Veteran');
        insert c;
        WCF_Program__c p = new WCF_Program__c(Contact__c = c.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE, Service_Dog_Stage__c = 'Registration Started',
            Service_Unit__c = 'ZZ unit', Deployment_Count__c = 2, Fee_Waiver_Code_Entered__c = 'ZZ-CODE');
        insert p;
        insert new WCF_Application_Health__c(WCF_Program__c = p.Id, Disability_Detail__c = SECRET);
        insert new List<WCF_Reference__c>{ new WCF_Reference__c(WCF_Program__c = p.Id, Name = 'Ref One', Phone__c = '555-010-0122'), new WCF_Reference__c(WCF_Program__c = p.Id, Name = 'Ref Two') };
        List<ContentVersion> vs = new List<ContentVersion>();
        for (String title : new List<String>{ 'Reference 1 letter', 'Provider\'s Letter', 'VA Benefits and Service Summary Letter' })
            vs.add(new ContentVersion(Title = title, PathOnClient = 'a.pdf', VersionData = Blob.valueOf('x'), FirstPublishLocationId = p.Id));
        insert vs;
        return p;
    }

    static Map<String, Object> call(String method, String route, Id id, Map<String, Object> body) {
        WCF_MemberApplication.testForm = Blob.valueOf(FORM);
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/dog-review/' + route;
        req.httpMethod = method;
        if (id != null) req.params.put('id', id);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_AppDogReview.doGet(); else WCF_AppDogReview.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        m.put('_text', RestContext.response.responseBody.toString());
        return m;
    }
    static Map<String, Object> entry(Id ref, Date day, String outcome, String note) {
        return new Map<String, Object>{ 'referenceId' => ref, 'on' => String.valueOf(day), 'method' => 'Phone', 'outcome' => outcome, 'note' => note };
    }
    static WCF_Reference__c ref(Id id) { return [SELECT Contact_Status__c, Contact_Status_On__c FROM WCF_Reference__c WHERE Id = :id]; }

    @IsTest
    static void showsTheApplicationWithoutHealthAnswers() {
        WCF_Program__c p = application();
        User u = reviewer(true);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assertEquals(200, r.get('_status'), r);
            String text = (String) r.get('_text');
            System.assert(text.contains('ZZ unit') && text.contains('Veteran deployments') && text.contains('1985-04-12'), text);
            System.assert(!text.contains('Responder deployments'), 'a question this person was not asked');
            System.assert(!text.contains(SECRET) && !text.contains('ZZ-CODE'), text);
            System.assertEquals(true, r.get('healthAvailable'));
            System.assertEquals(true, r.get('canLog'), text);
            System.assertEquals(2, ((List<Object>) r.get('references')).size());
            Map<String, Object> h = call('GET', 'health', p.Id, null);
            System.assertEquals(200, h.get('_status'), h);
            System.assert(((String) h.get('_text')).contains(SECRET));
            System.assert(!((String) h.get('_text')).contains('ZZ unit'), 'health answers only');
        }
        Test.stopTest();
    }

    @IsTest
    static void healthNeedsItsOwnAccess() {
        WCF_Program__c p = application();
        User u = reviewer(false);
        System.runAs(u) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals(false, r.get('healthAvailable'));
            Map<String, Object> h = call('GET', 'health', p.Id, null);
            System.assertEquals(403, h.get('_status'), h);
            System.assertEquals('no_health_access', h.get('error'));
        }
        System.runAs(WCF_AppTestRoles.staff('noreview', new List<String>())) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assert((Integer) r.get('_status') == 200 || (Integer) r.get('_status') >= 403, r);
            System.assert(!((String) r.get('_text')).contains(SECRET));
            System.assertEquals(403, call('GET', 'health', p.Id, null).get('_status'));
        }
    }

    static List<String> titles(Map<String, Object> answer) {
        List<String> out = new List<String>();
        for (Object f : (List<Object>) answer.get('files')) out.add((String) ((Map<String, Object>) f).get('title'));
        out.sort();
        return out;
    }
    static Map<String, Object> openFile(Id pid, Id file) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/dog-review/health-file';
        req.httpMethod = 'GET';
        req.params.putAll(new Map<String, String>{ 'id' => pid, 'file' => file });
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppDogReview.doGet();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        m.put('_status', RestContext.response.statusCode);
        return m;
    }

    @IsTest
    static void theTwoHealthFilesAreWithTheHealthAnswers() {
        WCF_Program__c p = application();
        Id letter, reference;
        for (ContentDocumentLink l : [SELECT ContentDocumentId, ContentDocument.Title FROM ContentDocumentLink WHERE LinkedEntityId = :p.Id]) if (l.ContentDocument.Title.startsWith('Provider')) letter = l.ContentDocumentId; else if (l.ContentDocument.Title.startsWith('Reference')) reference = l.ContentDocumentId;
        User may = reviewer(true), mayNot = reviewer(false);
        System.runAs(mayNot) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assertEquals(new List<String>{ 'Reference 1 letter' }, titles(r));
            System.assertEquals(2, r.get('healthFiles'), 'only that they are there');
            System.assert(!((String) r.get('_text')).contains(letter), 'not even the Id to open one with');
            System.assertEquals(403, openFile(p.Id, letter).get('_status'));
        }
        System.runAs(may) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assertEquals(new List<String>{ 'Reference 1 letter' }, titles(r), 'asked for on purpose, like the answers');
            System.assertEquals(new List<String>{ 'Provider\'s Letter', 'VA Benefits and Service Summary Letter' }, titles(call('GET', 'health', p.Id, null)));
            Map<String, Object> f = openFile(p.Id, letter);
            System.assertEquals(200, f.get('_status'), f);
            System.assertEquals(letter, (Id) f.get('file'));
            System.assertEquals(404, openFile(p.Id, reference).get('_status'), 'that one is with the other files');
        }
    }

    @IsTest
    static void aHealthFileIsKnownByItsTitle() {
        for (String t : new List<String>{ 'Provider\'s Letter', 'Provider\u2019s letter', 'Provider\'s Letter 2', ' VA Benefits and Service Summary Letter.pdf',
            'ZZ Test Person - Provider Letter', 'ZZ Test Person - VA Letter' }) System.assert(WCF_AppDogReview.isHealthFile(t), t);
        for (String t : new List<String>{ 'DD-214 or Proof of Service', 'Reference 1 letter', 'ZZ Nueva Letterman - Essay', 'ZZ Test Person - Reference Letter', 'Essay', '', null }) System.assert(!WCF_AppDogReview.isHealthFile(t), t);
    }

    @IsTest
    static void eachContactIsLoggedAndTheNewestSetsTheStatus() {
        WCF_Program__c p = application();
        Id one = [SELECT Id FROM WCF_Reference__c WHERE WCF_Program__c = :p.Id AND Name = 'Ref One'].Id;
        Date today = WCF_AppApi.todayEt();
        User u = reviewer(false);
        Test.startTest();
        System.runAs(u) {
            Map<String, Object> r = call('POST', 'contact', null, entry(one, today.addDays(-2), 'No answer', null));
            System.assertEquals(200, r.get('_status'), r);
            r = call('POST', 'contact', null, entry(one, today, 'Confirmed', 'Wrote the letter.'));
            System.assertEquals(200, r.get('_status'), r);
            Map<String, Object> first = (Map<String, Object>) ((List<Object>) r.get('references'))[0];
            System.assertEquals('Confirmed', first.get('status'));
            System.assertEquals(2, ((List<Object>) first.get('log')).size());
            // An older day added late doesn't change where things stand.
            System.assertEquals(200, call('POST', 'contact', null, entry(one, today.addDays(-5), 'Waiting to hear back', null)).get('_status'));
        }
        Test.stopTest();
        System.assertEquals('Confirmed', ref(one).Contact_Status__c);
        System.assertEquals(today, ref(one).Contact_Status_On__c);
        delete [SELECT Id FROM WCF_Reference_Contact__c WHERE Outcome__c = 'Confirmed'];
        System.assertEquals('No answer', ref(one).Contact_Status__c, 'back to the newest one left');
        delete [SELECT Id FROM WCF_Reference_Contact__c];
        System.assertEquals(null, ref(one).Contact_Status__c);
    }

    @IsTest
    static void refusesWhatDoesntFit() {
        WCF_Program__c p = application();
        Id one = [SELECT Id FROM WCF_Reference__c WHERE WCF_Program__c = :p.Id AND Name = 'Ref One'].Id;
        Date today = WCF_AppApi.todayEt();
        System.runAs(reviewer(false)) {
            System.assertEquals(400, call('POST', 'contact', null, entry(one, today.addDays(1), 'Confirmed', null)).get('_status'));
            System.assertEquals(400, call('POST', 'contact', null, entry(one, today, 'Something else', null)).get('_status'));
            System.assertEquals(400, call('POST', 'contact', null, entry(p.Id, today, 'Confirmed', null)).get('_status'));
            System.assertEquals('note_needed', call('POST', 'contact', null, entry(one, today, 'Concern to discuss', ' ')).get('error'));
            System.assertEquals(400, call('GET', 'one', one, null).get('_status'));
            System.assertEquals(404, call('GET', 'other', p.Id, null).get('_status'));
            System.assertEquals(404, call('POST', 'other', null, new Map<String, Object>()).get('_status'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Reference_Contact__c]);
        try {
            insert new WCF_Reference_Contact__c(WCF_Reference__c = one, Contacted_On__c = today.addDays(1), Method__c = 'Phone', Outcome__c = 'Confirmed');
            System.assert(false, 'a day after today was saved');
        } catch (DmlException e) { System.assert(e.getMessage().contains('after today'), e.getMessage()); }
    }

    @IsTest
    static void theSubmittedDayIsTheOneOnTheBoardWhateverTheReadersTimeZone() {
        // Half past one in the morning of June 16 in Florida, which is still the evening of June 15 on the west coast.
        DateTime sent = DateTime.newInstanceGmt(2026, 6, 16, 5, 30, 0);
        Contact c = new Contact(FirstName = 'Zz', LastName = 'ZZTEST Late Evening', Population__c = 'Veteran');
        insert c;
        WCF_Program__c p = new WCF_Program__c(Contact__c = c.Id, Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE,
            Service_Dog_Stage__c = 'Application Submitted', Application_Submitted_Date__c = sent);
        insert p;
        User u = reviewer(false);
        System.runAs(new User(Id = UserInfo.getUserId())) { update new User(Id = u.Id, TimeZoneSidKey = 'America/Los_Angeles'); }
        System.runAs(u) {
            Map<String, Object> r = call('GET', 'one', p.Id, null);
            System.assertEquals(200, r.get('_status'), r);
            System.assertEquals('2026-06-16', r.get('submittedOn'), 'the day in Florida, the same one the Service Dog board shows');
        }
    }

    @IsTest
    static void nobodyOpensTheirOwnApplication() {
        WCF_Program__c p = application();
        User u = reviewer(true);
        update new Contact(Id = p.Contact__c, Email = [SELECT Email FROM User WHERE Id = :u.Id].Email);
        WCF_AppSafety.reset();
        System.runAs(u) {
            for (String route : new List<String>{ 'one', 'health' }) {
                Map<String, Object> r = call('GET', route, p.Id, null);
                System.assertEquals(403, r.get('_status'), r);
                System.assertEquals('own_record', r.get('error'));
            }
        }
    }
}
