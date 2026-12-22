@IsTest
private class WCF_MemberPhotoTest {
    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'ZZPhotoOne'),
            new Contact(FirstName = 'Bo', LastName = 'ZZPhotoTwo'),
            new Contact(FirstName = 'Cy', LastName = 'ZZPhotoApart')
        };
    }

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last]; }

    static Map<String, Object> call(String method, String route, Map<String, String> params, Blob body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmemberphoto/v1/' + route;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        req.requestBody = body;
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (method == 'GET') WCF_MemberPhoto.doGet(); else WCF_MemberPhoto.doPost();
        Map<String, Object> m = new Map<String, Object>{ '_status' => RestContext.response.statusCode };
        Blob out = RestContext.response.responseBody;
        if (out != null && RestContext.response.headers.get('Content-Type') == 'application/json')
            m.putAll((Map<String, Object>) JSON.deserializeUntyped(out.toString()));
        return m;
    }
    static Map<String, String> asking(Id cid) { return new Map<String, String>{ 'contact' => cid }; }
    /** A 1 x 1 JPEG. */
    static Blob jpeg() { return EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='); }
    static Integer files(Id cid) {
        return [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :cid AND ContentDocument.Title = :WCF_MemberPhoto.TITLE];
    }

    static Cohort__c cohort(String name, String status, Date first) {
        Cohort__c c = new Cohort__c(Name = name, Status__c = status, Start_Date__c = first, Capacity__c = 12,
            Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90);
        c.Session_1_Date__c = first; c.Session_2_Date__c = first.addDays(7); c.Session_3_Date__c = first.addDays(14);
        c.Session_4_Date__c = first.addDays(21); c.Session_5_Date__c = first.addDays(28); c.Session_6_Date__c = first.addDays(35);
        c.Session_7_Date__c = first.addDays(42);
        return c;
    }

    @IsTest
    static void aPhotoIsAFileOnTheContactThatTheMemberCanSeeChangeAndRemove() {
        Contact a = who('ZZPhotoOne');
        System.assertEquals(false, call('GET', 'me', asking(a.Id), null).get('photo'));
        System.assertEquals(404, call('GET', 'photo', asking(a.Id), null).get('_status'), 'nothing yet');

        Map<String, Object> saved = call('POST', 'photo', asking(a.Id), jpeg());
        System.assertEquals(200, saved.get('_status'), saved);
        System.assertEquals(String.valueOf(a.Id), saved.get('contactId'));
        System.assertEquals(true, saved.get('photo'));
        System.assertEquals(1, files(a.Id), 'one File on the Contact');
        System.assertEquals(true, call('GET', 'me', asking(a.Id), null).get('photo'));

        call('GET', 'photo', asking(a.Id), null);
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals('image/jpeg', RestContext.response.headers.get('Content-Type'));
        System.assertEquals(String.valueOf(a.Id), RestContext.response.headers.get('X-WCF-Contact'));
        System.assertEquals(EncodingUtil.base64Encode(jpeg()), EncodingUtil.base64Encode(RestContext.response.responseBody));

        // A new photo takes the old one's place: still one File.
        System.assertEquals(200, call('POST', 'photo', asking(a.Id), jpeg()).get('_status'));
        System.assertEquals(1, files(a.Id));
        System.assertEquals(1, [SELECT COUNT() FROM ContentDocument WHERE Title = :WCF_MemberPhoto.TITLE], 'the old File is deleted');

        Map<String, Object> gone = call('POST', 'remove', asking(a.Id), Blob.valueOf(''));
        System.assertEquals(200, gone.get('_status'), gone);
        System.assertEquals(false, gone.get('photo'));
        System.assertEquals(0, files(a.Id));
        System.assertEquals(0, [SELECT COUNT() FROM ContentDocument WHERE Title = :WCF_MemberPhoto.TITLE]);
        System.assertEquals(false, call('GET', 'me', asking(a.Id), null).get('photo'));
    }

    @IsTest
    static void onlyAJpegOfASensibleSize() {
        Contact a = who('ZZPhotoOne');
        System.assertEquals('bad_file', call('POST', 'photo', asking(a.Id), Blob.valueOf('<svg onload=alert(1)>')).get('error'));
        System.assertEquals('no_file', call('POST', 'photo', asking(a.Id), null).get('error'));
        System.assertEquals(0, files(a.Id));
    }

    @IsTest
    static void refusesAnythingElse() {
        Contact a = who('ZZPhotoOne');
        System.assertEquals(400, call('GET', 'me', null, null).get('_status'));
        System.assertEquals(400, call('GET', 'me', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
        System.assertEquals(400, call('GET', 'photo', new Map<String, String>{ 'contact' => a.Id, 'other' => a.Id }, null).get('_status'), 'one parameter only');
        Account acct = new Account(Name = 'ZZPhoto Household');
        insert acct;
        System.assertEquals(400, call('GET', 'me', asking(acct.Id), null).get('_status'), 'not a Contact');
        System.assertEquals(404, call('GET', 'nope', asking(a.Id), null).get('_status'));
        System.assertEquals(404, call('POST', 'nope', asking(a.Id), jpeg()).get('_status'));
        System.assertEquals(404, call('GET', 'peer', new Map<String, String>{ 'contact' => a.Id, 'photo' => a.Id }, null).get('_status'), 'not a File Id');
    }

    @IsTest
    static void aPhotoTakenOffTheRecordByStaffIsGone() {
        Contact a = who('ZZPhotoOne');
        call('POST', 'photo', asking(a.Id), jpeg());
        delete [SELECT Id FROM ContentDocumentLink WHERE LinkedEntityId = :a.Id];
        System.assertEquals(false, call('GET', 'me', asking(a.Id), null).get('photo'));
        System.assertEquals(404, call('GET', 'photo', asking(a.Id), null).get('_status'));
    }

    @IsTest
    static void classmatesSeeEachOthersPhotoAndNoOneElseDoes() {
        Contact a = who('ZZPhotoOne'), b = who('ZZPhotoTwo'), c = who('ZZPhotoApart');
        Cohort__c mine = cohort('ZZ Photo Class', 'Active', Date.today().addDays(-7));
        Cohort__c other = cohort('ZZ Photo Other', 'Planned', Date.today().addDays(30));
        insert new List<Cohort__c>{ mine, other };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = a.Id, Cohort__c = mine.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = b.Id, Cohort__c = mine.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = c.Id, Cohort__c = other.Id, Status__c = 'Active')
        };
        call('POST', 'photo', asking(a.Id), jpeg());
        Id photo = WCF_MemberPhoto.photosFor(new Set<Id>{ a.Id }).get(a.Id);
        System.assertNotEquals(null, photo);

        // The class list carries the photo's File Id, and the classmate can open it.
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/classmates';
        req.httpMethod = 'GET';
        req.params.put('contact', b.Id);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberApi.doGet();
        List<Object> mates = (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString())).get('classmates');
        System.assertEquals(1, mates.size());
        System.assertEquals(String.valueOf(photo), ((Map<String, Object>) mates[0]).get('photo'));

        call('GET', 'peer', new Map<String, String>{ 'contact' => b.Id, 'photo' => photo }, null);
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals(String.valueOf(b.Id), RestContext.response.headers.get('X-WCF-Contact'), 'sent for the one who asked');

        System.assertEquals(404, call('GET', 'peer', new Map<String, String>{ 'contact' => c.Id, 'photo' => photo }, null).get('_status'), 'another class');
        System.assertEquals(404, call('GET', 'peer', new Map<String, String>{ 'contact' => a.Id, 'photo' => photo }, null).get('_status'), 'own photo comes by /photo');

        // Leaving the class ends it.
        update new Program_Enrollment__c(Id = [SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :b.Id].Id, Status__c = 'Withdrawn');
        System.assertEquals(404, call('GET', 'peer', new Map<String, String>{ 'contact' => b.Id, 'photo' => photo }, null).get('_status'), 'left the class');
    }

    @IsTest
    static void graduatesSeeEachOthersPhotoOnceBothHaveFinished() {
        Contact a = who('ZZPhotoOne'), b = who('ZZPhotoTwo');
        Contact out = new Contact(FirstName = 'Quinn', LastName = 'ZZPhotoOut', Interest_Status__c = 'Removed');
        insert out;
        // Inserted Active and Planned so no certificate automation starts; Completed enrollments make the graduates.
        Cohort__c old = cohort('ZZ Photo Old', 'Active', Date.newInstance(2026, 3, 2));
        Cohort__c now = cohort('ZZ Photo Now', 'Planned', Date.today().addDays(-14));
        insert new List<Cohort__c>{ old, now };
        Program_Enrollment__c mine = new Program_Enrollment__c(Contact__c = b.Id, Cohort__c = now.Id, Status__c = 'Active');
        insert new List<Program_Enrollment__c>{ mine,
            new Program_Enrollment__c(Contact__c = a.Id, Cohort__c = old.Id, Status__c = 'Completed'),
            new Program_Enrollment__c(Contact__c = out.Id, Cohort__c = old.Id, Status__c = 'Completed')
        };
        call('POST', 'photo', asking(a.Id), jpeg());
        call('POST', 'photo', new Map<String, String>{ 'contact' => out.Id }, jpeg());
        Id photo = WCF_MemberPhoto.photosFor(new Set<Id>{ a.Id }).get(a.Id);
        Id outPhoto = WCF_MemberPhoto.photosFor(new Set<Id>{ out.Id }).get(out.Id);
        Map<String, String> q = new Map<String, String>{ 'contact' => b.Id, 'photo' => photo };
        System.assertEquals(404, call('GET', 'peer', q, null).get('_status'), 'not until they finish too');
        mine.Status__c = 'Completed';
        update mine;
        call('GET', 'peer', q, null);
        System.assertEquals(200, RestContext.response.statusCode);

        System.assertEquals(404, call('GET', 'peer', new Map<String, String>{ 'contact' => b.Id, 'photo' => outPhoto }, null).get('_status'),
            'someone taken out is never shown');
    }
}
