@IsTest
private class WCF_AppClassNotesTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };
    static final String PART = WCF_AppClassNotes.choices()[0];

    @TestSetup static void data() {
        List<Contact> ps = new List<Contact>{ new Contact(FirstName = 'Ava', LastName = 'ZZTESTNoteOne'), new Contact(FirstName = 'Bo', LastName = 'ZZTESTNoteTwo'), new Contact(FirstName = 'Cy', LastName = 'ZZTESTNoteElse') };
        insert ps;
        List<Cohort__c> cs = new List<Cohort__c>{ new Cohort__c(Name = 'ZZTEST Notes', Status__c = 'Active', Start_Date__c = Date.today().addDays(-10)), new Cohort__c(Name = 'ZZTEST Notes Before', Status__c = 'Active', Start_Date__c = Date.today().addDays(-100)) };
        insert cs;
        insert new List<Program_Enrollment__c>{ new Program_Enrollment__c(Contact__c = ps[0].Id, Cohort__c = cs[0].Id, Status__c = 'Active'), new Program_Enrollment__c(Contact__c = ps[1].Id, Cohort__c = cs[0].Id, Status__c = 'Withdrawn') };
        insert new WCF_Class_Note__c(Contact__c = ps[0].Id, Cohort__c = cs[1].Id, Note__c = 'From the class before');
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last].Id; }
    static Id cohort() { return [SELECT Id FROM Cohort__c WHERE Name = 'ZZTEST Notes'].Id; }
    static Map<String, Object> call(String verb, String path, Id cohort, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/class-notes/' + path;
        if (cohort != null) req.params.put('id', cohort);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (verb == 'GET') WCF_AppClassNotes.doGet(); else WCF_AppClassNotes.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> row(Map<String, Object> a, Id person) {
        for (Object o : (List<Object>) a.get('people')) { Map<String, Object> m = (Map<String, Object>) o; if (m.get('personId') == person) return m; }
        return null;
    }
    static Map<String, Object> note(Object part, Object text, Id person) { return new Map<String, Object>{ 'cohort' => cohort(), 'person' => person, 'tookPart' => part, 'text' => text }; }

    @IsTest static void aNoteIsAddedReadAndTakenOff() {
        Id ava = who('ZZTESTNoteOne');
        System.runAs(WCF_AppTestRoles.staff('notes', PERMS)) {
            Map<String, Object> a = call('GET', 'list', cohort(), null);
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(2, ((List<Object>) a.get('people')).size());
            System.assertEquals(true, row(a, who('ZZTESTNoteTwo')).get('left'));
            Map<String, Object> past = (Map<String, Object>) ((List<Object>) row(a, ava).get('notes'))[0];
            System.assertEquals('ZZTEST Notes Before', past.get('cohort'));
            System.assertEquals(false, past.get('here'));
            a = call('POST', 'add', null, note(PART, ' Helped others open up ', ava));
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            List<Object> notes = (List<Object>) row(a, ava).get('notes');
            System.assertEquals(2, notes.size());
            Map<String, Object> n;
            for (Object o : notes) if (((Map<String, Object>) o).get('here') == true) n = (Map<String, Object>) o;
            System.assertEquals('Helped others open up', n.get('text'));
            System.assertEquals(PART, n.get('tookPart'));
            System.assertEquals(true, n.get('mine'));
            a = call('POST', 'remove', null, new Map<String, Object>{ 'cohort' => cohort(), 'note' => n.get('id') });
            System.assertEquals(1, ((List<Object>) row(a, ava).get('notes')).size(), JSON.serialize(a));
            System.assertEquals(404, call('POST', 'remove', null, new Map<String, Object>{ 'cohort' => cohort(), 'note' => n.get('id') }).get('_status'));
        }
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Class_Note__c WHERE Contact__c = :ava], 'Salesforce keeps it');
    }

    @IsTest static void wrongAsksAreRefused() {
        Id ava = who('ZZTESTNoteOne');
        System.runAs(WCF_AppTestRoles.staff('notes', PERMS)) {
            System.assertEquals('empty', call('POST', 'add', null, note(null, '  ', ava)).get('error'));
            System.assertEquals(400, call('POST', 'add', null, note('Made up', null, ava)).get('_status'));
            System.assertEquals(400, call('POST', 'add', null, note(null, 'x'.repeat(1001), ava)).get('_status'));
            System.assertEquals(404, call('POST', 'add', null, note(PART, null, who('ZZTESTNoteElse'))).get('_status'), 'not in this class');
            System.assertEquals(400, call('GET', 'list', ava, null).get('_status'));
            System.assertEquals(404, call('GET', 'other', cohort(), null).get('_status'));
        }
        System.runAs(WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call('GET', 'list', cohort(), null).get('_status'));
            System.assertEquals(403, call('POST', 'add', null, note(PART, null, ava)).get('_status'));
        }
    }

    @IsTest static void nobodyReadsOrWritesTheirOwn() {
        Id ava = who('ZZTESTNoteOne');
        User u = WCF_AppTestRoles.staff('notes', PERMS);
        update new Contact(Id = ava, WCF_Staff_User__c = u.Id);
        WCF_AppSafety.reset();
        Id past = [SELECT Id FROM WCF_Class_Note__c WHERE Contact__c = :ava].Id;
        System.runAs(u) {
            Map<String, Object> a = call('GET', 'list', cohort(), null);
            System.assertEquals(true, row(a, ava).get('own'));
            System.assertEquals(0, ((List<Object>) row(a, ava).get('notes')).size(), 'not even that there is one');
            System.assertEquals('own_record', call('POST', 'add', null, note(PART, null, ava)).get('error'));
            System.assertEquals(404, call('POST', 'remove', null, new Map<String, Object>{ 'cohort' => cohort(), 'note' => past }).get('_status'));
        }
    }
}
