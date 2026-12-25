@IsTest
private class WCF_BuddiesTest {
    static final List<String> PERMS = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' };

    @TestSetup static void data() {
        Test.setMock(HttpCalloutMock.class, new WCF_AppTestRoles.QuietZoom());
        Date first = WCF_Fitness.today().addDays(-7);
        List<Cohort__c> cs = new List<Cohort__c>();
        for (String n : new List<String>{ 'ZZTEST Buddies', 'ZZTEST Buddies Other' }) cs.add(new Cohort__c(Name = n, Status__c = 'Active', Start_Date__c = first, Session_1_Date__c = first,
            Session_2_Date__c = first.addDays(7), Session_3_Date__c = first.addDays(14), Session_4_Date__c = first.addDays(21), Session_5_Date__c = first.addDays(28), Session_6_Date__c = first.addDays(35), Session_7_Date__c = first.addDays(42)));
        insert cs;
        List<Contact> ks = new List<Contact>();
        for (String n : new List<String>{ 'Ava', 'Ben', 'Cal', 'Dee', 'Eli' }) ks.add(new Contact(FirstName = n, LastName = 'ZZTESTBuddy', Phone = '3525550100'));
        insert ks;
        List<Program_Enrollment__c> es = new List<Program_Enrollment__c>();
        for (Integer i = 0; i < 5; i++) es.add(new Program_Enrollment__c(Contact__c = ks[i].Id, Cohort__c = cs[i == 4 ? 1 : 0].Id, Status__c = 'Active'));
        insert es;
    }
    static Id cohort() { return [SELECT Id FROM Cohort__c WHERE Name = 'ZZTEST Buddies'].Id; }
    static Map<String, Id> contacts;
    static Id contact(String first) {
        if (contacts == null) {
            contacts = new Map<String, Id>();
            for (Contact k : [SELECT Id, FirstName FROM Contact WHERE LastName = 'ZZTESTBuddy']) contacts.put(k.FirstName, k.Id);
        }
        return contacts.get(first);
    }
    static Program_Enrollment__c seat(String first) {
        return [SELECT Id, Buddy_Group__c, Buddy_Phone__c, Buddy_Phone_Group__c FROM Program_Enrollment__c WHERE Contact__r.FirstName = :first AND Contact__r.LastName = 'ZZTESTBuddy'];
    }
    static Map<String, Object> call(Boolean staff, String verb, String path, Map<String, String> q, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest' + (staff ? '/wcfapp/v1/buddies/' : '/wcfmemberbuddies/v1/') + path;
        if (q != null) req.params.putAll(q);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (staff) { if (verb == 'GET') WCF_AppBuddies.doGet(); else WCF_AppBuddies.doPost(); }
        else { if (verb == 'GET') WCF_MemberBuddies.doGet(); else WCF_MemberBuddies.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> pair(List<List<String>> names) {
        List<Object> gs = new List<Object>();
        for (List<String> g : names) { List<Object> ids = new List<Object>(); for (String n : g) ids.add(seat(n).Id); gs.add(ids); }
        return call(true, 'POST', 'pair', null, new Map<String, Object>{ 'cohort' => cohort(), 'groups' => gs });
    }
    static Map<String, Object> mine(String first) {
        Map<String, Object> a = call(false, 'GET', 'mine', new Map<String, String>{ 'contact' => contact(first) }, null);
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals(contact(first), a.get('contactId'));
        return (Map<String, Object>) a.get('buddy');
    }
    static Map<String, Object> tap(String path, String first) { return call(false, 'POST', path, null, new Map<String, Object>{ 'contact' => contact(first) }); }
    static Map<String, Object> phone(String first, Object p) { return call(false, 'POST', 'phone', null, new Map<String, Object>{ 'contact' => contact(first), 'phone' => p }); }

    @IsTest static void weeksBeginOnMonday() {
        System.assertEquals(Date.newInstance(2026, 12, 21), WCF_Buddies.weekOf(Date.newInstance(2026, 12, 24)));
        System.assertEquals(Date.newInstance(2026, 12, 21), WCF_Buddies.weekOf(Date.newInstance(2026, 12, 21)));
        System.assertEquals(Date.newInstance(2026, 12, 21), WCF_Buddies.weekOf(Date.newInstance(2026, 12, 27)));
        System.assertEquals(WCF_Fitness.today(), WCF_Buddies.madeOn(WCF_Buddies.fresh(cohort())));
    }

    @IsTest static void staffPairAndSplit() {
        System.runAs(WCF_AppTestRoles.staff('buddy', PERMS)) {
            Map<String, Object> a = pair(new List<List<String>>{ new List<String>{ 'Ava', 'Ben' } });
            System.assertEquals(200, a.get('_status'), JSON.serialize(a));
            System.assertEquals(4, ((List<Object>) a.get('people')).size());
            System.assertEquals(1, ((List<Object>) a.get('groups')).size());
            System.assertEquals(false, JSON.serialize(a).contains('3525550100'), 'no phone number');
            Test.startTest();
            System.assertEquals('changed', pair(new List<List<String>>{ new List<String>{ 'Ava', 'Cal' } }).get('error'), 'Ava already has a buddy');
            System.assertEquals('changed', pair(new List<List<String>>{ new List<String>{ 'Cal', 'Eli' } }).get('error'), 'Eli is in another class');
            System.assertEquals(400, pair(new List<List<String>>{ new List<String>{ 'Cal' } }).get('_status'));
            System.assertEquals(400, pair(new List<List<String>>{ new List<String>{ 'Cal', 'Cal' } }).get('_status'));
            Map<String, Object> g = (Map<String, Object>) ((List<Object>) a.get('groups'))[0];
            a = call(true, 'POST', 'split', null, new Map<String, Object>{ 'cohort' => cohort(), 'group' => g.get('id') });
            System.assertEquals(0, ((List<Object>) a.get('groups')).size(), JSON.serialize(a));
            System.assertEquals('changed', call(true, 'POST', 'split', null, new Map<String, Object>{ 'cohort' => cohort(), 'group' => g.get('id') }).get('error'));
        }
    }

    @IsTest static void onlyClassPlanningAndNotAFinishedClass() {
        System.runAs(WCF_AppTestRoles.staff('nobud', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call(true, 'GET', 'class', new Map<String, String>{ 'id' => cohort() }, null).get('_status'));
        }
        update new Cohort__c(Id = cohort(), Status__c = 'Completed');
        System.runAs(WCF_AppTestRoles.staff('buddy', PERMS)) {
            System.assertEquals('class_over', pair(new List<List<String>>{ new List<String>{ 'Ava', 'Ben' } }).get('error'));
            System.assertEquals(400, call(true, 'GET', 'class', new Map<String, String>{ 'id' => 'nope' }, null).get('_status'));
        }
    }

    @IsTest static void aGroupOfOneIsNobodysBuddy() {
        WCF_Buddies.put(new Map<Id, String>{ seat('Ava').Id => WCF_Buddies.fresh(cohort()) });
        System.assertEquals(null, mine('Ava'), 'a group of one is nobody\'s buddy');
        System.assertEquals('changed', tap('talked', 'Ava').get('error'));
    }

    @IsTest static void aGroupTalksOnceAWeek() {
        String g = WCF_Buddies.fresh(cohort());
        WCF_Buddies.put(new Map<Id, String>{ seat('Ava').Id => g, seat('Ben').Id => g, seat('Cal').Id => g });
        Test.startTest();
        Map<String, Object> b = mine('Ava');
        System.assertEquals(2, ((List<Object>) b.get('people')).size());
        System.assertEquals(true, b.get('due'));
        System.assertEquals(2, b.get('lesson'));
        System.assertEquals(null, mine('Dee'));
        System.assertEquals('changed', tap('talked', 'Dee').get('error'), 'no buddy, nothing to say');

        System.assertEquals(200, tap('talked', 'Ava').get('_status'));
        System.assertEquals(200, tap('talked', 'Ben').get('_status'));
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Buddy_Call__c WHERE Group__c = :g]);
        System.assertEquals(true, mine('Ava').get('byMe'));
        System.assertEquals(true, mine('Cal').get('talked'));
        System.assertEquals(false, mine('Cal').get('byMe'));
        System.assertEquals('changed', tap('undo', 'Ben').get('error'), 'only whoever pressed it');
        System.assertEquals(200, tap('undo', 'Ava').get('_status'));
        System.assertEquals(false, mine('Ben').get('talked'));
        Test.stopTest();
    }

    @IsTest static void aNumberShowsOnlyToTheGroupItWasSharedWith() {
        String g = WCF_Buddies.fresh(cohort());
        WCF_Buddies.put(new Map<Id, String>{ seat('Ava').Id => g, seat('Ben').Id => g });
        System.assertEquals(false, JSON.serialize(mine('Ben')).contains('3525550100'), 'never the number on their record');
        System.assertEquals('bad_details', phone('Ava', '12345').get('error'));
        System.assertEquals(200, phone('Ava', '3525550111').get('_status'));
        System.assert(JSON.serialize(mine('Ben').get('people')).contains('3525550111'));
        System.assertEquals('3525550111', mine('Ava').get('phone'));
        Test.startTest();
        // Changed by hand in Salesforce: the number was shared with the old group, so the new one never sees it.
        String other = WCF_Buddies.fresh(cohort());
        update new List<Program_Enrollment__c>{ new Program_Enrollment__c(Id = seat('Ava').Id, Buddy_Group__c = other), new Program_Enrollment__c(Id = seat('Dee').Id, Buddy_Group__c = other) };
        System.assertEquals(false, JSON.serialize(mine('Dee')).contains('3525550111'));
        System.assertEquals(null, mine('Ben'));
        WCF_Buddies.put(new Map<Id, String>{ seat('Ava').Id => g });
        System.assertEquals(null, seat('Ava').Buddy_Phone__c, 'a new pairing forgets it');
        phone('Ava', '3525550111');
        System.assertEquals(200, phone('Ava', null).get('_status'));
        System.assertEquals(null, seat('Ava').Buddy_Phone__c);
    }

    @IsTest static void aGroupEndsWithTheClassItWasMadeFor() {
        Id otherClass = [SELECT Id FROM Cohort__c WHERE Name = 'ZZTEST Buddies Other'].Id;
        String g = WCF_Buddies.fresh(otherClass);
        update new List<Program_Enrollment__c>{ new Program_Enrollment__c(Id = seat('Ava').Id, Buddy_Group__c = g), new Program_Enrollment__c(Id = seat('Ben').Id, Buddy_Group__c = g) };
        System.assertEquals(null, mine('Ava'), 'a group from another class');
        System.assertEquals(400, call(false, 'GET', 'mine', new Map<String, String>{ 'contact' => 'nope' }, null).get('_status'));
        System.assertEquals(404, call(false, 'GET', 'other', null, null).get('_status'));
    }
}
