@IsTest
private class WCF_MemberClassDatesTest {
    static Date today() { return WCF_AppApi.todayEt(); }
    static Cohort__c planned(String name, Integer inDays, Integer cap) {
        Date d = today().addDays(inDays);
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Planned', Capacity__c = cap, Cohort_Type__c = 'Veteran', Start_Date__c = d, Session_1_Date__c = d,
            Seat_Assignment__c = WCF_CohortSeats.MODE_OFFER, MailChimp_Segment_ID__c = 123456, MailChimp_Tag__c = name);
        insert c;
        return c;
    }
    static Contact person(String first, String status) {
        Contact k = new Contact(FirstName = first, LastName = 'ZZTEST Dates', Email = 'zz.dates.' + first.toLowerCase() + '@example.invalid', Interest_Status__c = status);
        insert k;
        return k;
    }
    static Map<String, Object> call(String path, Map<String, Object> body, Id contact) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/class-dates/' + path;
        if (body == null) req.params.put('contact', contact);
        else { body.put('contact', contact); req.requestBody = Blob.valueOf(JSON.serialize(body)); }
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (body == null) WCF_MemberClassDates.doGet(); else WCF_MemberClassDates.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> pick(Object a, Object z) { return new Map<String, Object>{ 'from' => a, 'to' => z }; }

    @IsTest static void theyPickDatesAndAClassThatFitsHoldsAPlace() {
        Contact k = person('Ava', 'Awaiting Cohort');
        update new Contact(Id = k.Id, Class_Start_From__c = today().addDays(60), Class_Start_To__c = today().addDays(90));
        Cohort__c c = planned('ZZTEST Dates A', 30, 5);
        Map<String, Object> a = call('mine', null, k.Id);
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals('waiting', a.get('state'), 'the class starts outside their dates');
        System.assertEquals(1, ((List<Object>) a.get('classes')).size());
        System.assertEquals(null, a.get('rule'), 'off');
        a = call('pick', pick(String.valueOf(today().addDays(20)), String.valueOf(today().addDays(40))), k.Id);
        System.assertEquals('offered', a.get('state'), JSON.serialize(a));
        System.assertEquals(String.valueOf(c.Start_Date__c), a.get('start'));
        System.assert(!JSON.serialize(a).contains('ZZTEST'), 'never the class name');
        a = call('pick', pick(null, null), k.Id);
        System.assertEquals(null, a.get('from'));
        System.assertEquals('offered', a.get('state'), 'a held place stays theirs to answer for');
    }

    @IsTest static void yesEnrollsAndLeavingPutsThemBackInLine() {
        Contact k = person('Bo', 'Awaiting Cohort');
        Cohort__c c = planned('ZZTEST Dates B', 30, 1);
        String start = String.valueOf(c.Start_Date__c);
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        System.assertEquals('changed', call('answer', new Map<String, Object>{ 'start' => String.valueOf(today().addDays(31)), 'yes' => true }, k.Id).get('error'));
        Map<String, Object> a = call('answer', new Map<String, Object>{ 'start' => start, 'yes' => true }, k.Id);
        System.assertEquals('booked', a.get('state'), JSON.serialize(a));
        System.assertEquals(1, [SELECT COUNT() FROM Program_Enrollment__c WHERE Contact__c = :k.Id AND Status__c = 'Enrolled']);
        System.assertEquals('changed', call('pick', pick(null, null), k.Id).get('error'));
        a = call('leave', new Map<String, Object>{ 'start' => start }, k.Id);
        System.assertEquals('waiting', a.get('state'), JSON.serialize(a));
        Test.stopTest();
    }

    @IsTest static void noPassesThePlaceToTheNextPerson() {
        Contact k = person('Cy', 'Awaiting Cohort');
        update new Contact(Id = k.Id, Cohort_Wait_Since__c = today().addDays(-50));
        Contact next = person('Di', 'Awaiting Cohort');
        Cohort__c c = planned('ZZTEST Dates C', 30, 1);
        Map<String, Object> a = call('answer', new Map<String, Object>{ 'start' => String.valueOf(c.Start_Date__c), 'yes' => false }, k.Id);
        System.assertEquals('waiting', a.get('state'), JSON.serialize(a));
        System.assertEquals('offered', call('mine', null, next.Id).get('state'));
        System.assertEquals(today().addDays(-50), [SELECT Cohort_Wait_Since__c FROM Contact WHERE Id = :k.Id].Cohort_Wait_Since__c);
    }

    @IsTest static void whoCanPick() {
        System.assertEquals('early', call('mine', null, person('Ed', 'Interested').Id).get('state'));
        for (String s : new List<String>{ 'Removed', 'Declined', 'Disqualified' }) {
            Map<String, Object> a = call('mine', null, person('Out' + s, s).Id);
            System.assertEquals('none', a.get('state'), s);
            System.assert(!JSON.serialize(a).contains(s));
        }
    }

    @IsTest static void doNotContactAndOldDates() {
        Contact quiet = person('Flo', 'Awaiting Cohort');
        update new Contact(Id = quiet.Id, npsp__Do_Not_Contact__c = true);
        System.assertEquals('none', call('mine', null, quiet.Id).get('state'));
        System.assertEquals('changed', call('pick', pick(null, null), quiet.Id).get('error'));
        // Dates that have passed no longer count, so they aren't shown.
        Contact old = person('Gus', 'Awaiting Cohort');
        update new Contact(Id = old.Id, Class_Start_From__c = today().addDays(-60), Class_Start_To__c = today().addDays(-1));
        System.assertEquals(null, call('mine', null, old.Id).get('to'));
    }

    @IsTest static void someoneInAClassNow() {
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Dates Now', Status__c = 'Active', Start_Date__c = today().addDays(-3), Session_1_Date__c = today().addDays(-3));
        insert c;
        Contact seated = person('Hal', 'Enrolled');
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Test.startTest();
        insert new Program_Enrollment__c(Contact__c = seated.Id, Cohort__c = c.Id, Status__c = 'Active');
        WCF_ClassRules.save(true, 2, false);
        Map<String, Object> a = call('mine', null, seated.Id);
        System.assertEquals('running', a.get('state'));
        System.assertEquals(null, a.get('start'));
        System.assertEquals(2, ((Map<String, Object>) a.get('rule')).get('misses'));
        Test.stopTest();
    }

    @IsTest static void datesOutOfBoundsAreRefused() {
        Id k = person('Ida', 'Awaiting Cohort').Id;
        String t = String.valueOf(today());
        for (Map<String, Object> bad : new List<Map<String, Object>>{ pick(t, null), pick(null, t), pick(String.valueOf(today().addDays(-1)), t), pick(String.valueOf(today().addDays(5)), t),
                pick(t, String.valueOf(today().addMonths(19))), pick('2027-02-30', '2027-03-30'), pick('soon', 'later') })
            System.assertEquals('bad_dates', call('pick', bad, k).get('error'), JSON.serialize(bad));
        System.assertEquals(400, call('pick', new Map<String, Object>{ 'from' => null, 'to' => null, 'cohort' => 'x' }, k).get('_status'));
        System.assertEquals(400, call('answer', new Map<String, Object>{ 'yes' => true }, k).get('_status'));
        System.assertEquals(404, call('other', new Map<String, Object>(), k).get('_status'));
        System.assertEquals(404, call('other', null, k).get('_status'));
        System.assertEquals(400, call('mine', null, UserInfo.getUserId()).get('_status'));
    }
}
