@IsTest
private class WCF_MemberMakeupLinkTest {
    static final String TOKEN = 'abcdefabcdefabcdefabcdefabcdef12';

    static Contact who(String last) { return [SELECT Id FROM Contact WHERE LastName = :last LIMIT 1]; }
    static Attendance__c row(String last) { return [SELECT Id FROM Attendance__c WHERE Enrollment__r.Contact__r.LastName = :last LIMIT 1]; }

    @TestSetup
    static void data() {
        insert new List<Contact>{
            new Contact(FirstName = 'Ava', LastName = 'LinkOpen', Email = 'link.open@example.com'),
            new Contact(FirstName = 'Bo', LastName = 'LinkOther', Email = 'link.other@example.com')
        };
        Date first = WCF_AppApi.todayEt().addDays(-8);
        Cohort__c c = new Cohort__c(Name = 'Make-up Link Test Cohort', Status__c = 'Active', Start_Date__c = first, Capacity__c = 12,
            Session_1_Date__c = first, Session_2_Date__c = first.addDays(7), Session_3_Date__c = first.addDays(14));
        insert c;
        Program_Enrollment__c ava = new Program_Enrollment__c(Contact__c = who('LinkOpen').Id, Cohort__c = c.Id, Status__c = 'Active');
        Program_Enrollment__c bo = new Program_Enrollment__c(Contact__c = who('LinkOther').Id, Cohort__c = c.Id, Status__c = 'Active');
        insert new List<Program_Enrollment__c>{ ava, bo };
        Makeup_Video__c v = new Makeup_Video__c(Cohort__c = c.Id, Week__c = 2, Session_Date__c = c.Session_2_Date__c, Approved__c = true,
            Video_Url__c = 'https://example.com/week2', Duration_Seconds__c = 3600);
        insert v;
        insert new Attendance__c(Enrollment__c = ava.Id, Session_Date__c = c.Session_2_Date__c, Present__c = false, Minutes_Attended__c = 0,
            Makeup_Token__c = TOKEN, Makeup_Due__c = System.now().addDays(3), Makeup_Link_Sent__c = System.now().addDays(-1), Makeup_Video__c = v.Id);
    }

    static Map<String, Object> call(String path, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/makeup-link/' + path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberMakeupLink.doPost();
        String raw = RestContext.response.responseBody.toString();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(raw);
        out.put('_status', RestContext.response.statusCode);
        out.put('_raw', raw);
        return out;
    }
    static Map<String, Object> ask(Id contact, Object week) {
        return call('send', JSON.serialize(new Map<String, Object>{ 'contact' => contact, 'week' => week }));
    }

    @IsTest static void sendsTheirOwnLinkAgainAndNeverShowsIt() {
        Id ava = who('LinkOpen').Id;
        Attendance__c before = [SELECT Makeup_Link_Sent__c, Makeup_Due__c FROM Attendance__c WHERE Id = :row('LinkOpen').Id];
        Test.startTest();
        Map<String, Object> r = ask(ava, 2);
        Test.stopTest();
        System.assertEquals(200, r.get('_status'), String.valueOf(r));
        System.assertEquals(ava, r.get('contactId'));
        System.assertEquals(2, r.get('week'));
        System.assertEquals(true, r.get('sent'));
        System.assertEquals(1, WCF_MemberMakeupLink.testSent.size(), 'one email');
        Messaging.SingleEmailMessage m = WCF_MemberMakeupLink.testSent[0];
        System.assertEquals(ava, m.getTargetObjectId(), 'to them');
        System.assert(m.getHtmlBody().contains(TOKEN), 'with their own link');
        String raw = (String) r.get('_raw');
        System.assert(!raw.contains(TOKEN) && !raw.contains('http') && !raw.contains('@'), 'never the link or the address: ' + raw);
        Attendance__c after = [SELECT Makeup_Link_Sent__c, Makeup_Due__c FROM Attendance__c WHERE Id = :before.Id];
        System.assertEquals(before.Makeup_Link_Sent__c, after.Makeup_Link_Sent__c, 'asking again changes nothing on the make-up');
        System.assertEquals(before.Makeup_Due__c, after.Makeup_Due__c);
    }

    @IsTest static void saysSoWhenTheEmailDoesNotGo() {
        WCF_MemberMakeupLink.testError = 'Single email is not enabled';
        Map<String, Object> r = ask(who('LinkOpen').Id, 2);
        System.assertEquals(500, r.get('_status'));
        System.assertEquals('not_sent', r.get('error'), 'never that it was sent, and never Salesforce\'s own words');
        System.assertEquals(0, WCF_MemberMakeupLink.testSent.size());
    }

    @IsTest static void onlyAnOpenMakeUpOfTheirOwn() {
        Id ava = who('LinkOpen').Id;
        System.assertEquals('no_makeup', ask(who('LinkOther').Id, 2).get('error'), 'someone else in the class has none');
        System.assertEquals(409, ask(ava, 3).get('_status'), 'another week');
        Id a = row('LinkOpen').Id;
        for (Attendance__c change : new List<Attendance__c>{
            new Attendance__c(Id = a, Makeup_Due__c = System.now().addHours(-1)),
            new Attendance__c(Id = a, Makeup_Due__c = System.now().addDays(3), Makeup_Link_Sent__c = null),
            new Attendance__c(Id = a, Makeup_Link_Sent__c = System.now().addDays(-1), Makeup_Completed__c = System.now()),
            new Attendance__c(Id = a, Makeup_Completed__c = null, Makeup_Outcome__c = 'Kept: Keep In Cohort')
        }) {
            update change;
            System.assertEquals('no_makeup', ask(ava, 2).get('error'), String.valueOf(change));
        }
        update new Attendance__c(Id = a, Makeup_Outcome__c = null);
        update new Contact(Id = ava, Email = null);
        System.assertEquals('no_email', ask(ava, 2).get('error'));
        System.assertEquals(0, WCF_MemberMakeupLink.testSent.size(), 'nothing went out');
    }

    @IsTest static void refusesAnythingElse() {
        Id ava = who('LinkOpen').Id;
        System.assertEquals(404, call('other', '{}').get('_status'));
        for (String bad : new List<String>{ '', '[]', 'x', '{}', '{"contact":"' + ava + '"}', '{"contact":"' + ava + '","week":"2"}', '{"contact":"' + ava + '","week":7}',
            '{"contact":"' + ava + '","week":2,"email":"x@example.com"}', '{"contact":"' + row('LinkOpen').Id + '","week":2}' })
            System.assertEquals(400, call('send', bad).get('_status'), bad);
        Contact gone = new Contact(FirstName = 'Gone', LastName = 'LinkGone');
        insert gone;
        delete gone;
        System.assertEquals(404, ask(gone.Id, 2).get('_status'));
        System.assertEquals(0, WCF_MemberMakeupLink.testSent.size());
    }
}
