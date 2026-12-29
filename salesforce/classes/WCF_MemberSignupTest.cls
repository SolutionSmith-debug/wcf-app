@IsTest
private class WCF_MemberSignupTest {
    static Map<String, Object> send(String path, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmembersignup/v1/' + path;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(body == null ? '' : body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberSignup.doPost();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> join(String email, String first, String last) {
        return send('account', new Map<String, Object>{ 'email' => email, 'first' => first, 'last' => last });
    }
    static Contact person(String first, String last, String email) {
        Contact c = new Contact(FirstName = first, LastName = last, Email = email);
        insert c;
        return c;
    }

    @IsTest static void anAddressNobodyHasMakesAContact() {
        Map<String, Object> a = join(' ZZ.New.Person@Example.com ', 'Dana', 'O\'Signup-Smith');
        System.assertEquals(200, a.get('_status'), JSON.serialize(a));
        System.assertEquals('new', a.get('result'));
        System.assertEquals(null, a.get('reason'));
        Contact c = [SELECT Id, FirstName, LastName, Email, LeadSource, Interested_in_Volunteering__c FROM Contact WHERE Email = 'zz.new.person@example.com'];
        System.assertEquals(c.Id, a.get('contactId'));
        System.assertEquals('Dana', c.FirstName);
        System.assertEquals('O\'Signup-Smith', c.LastName);
        System.assertEquals('Web', c.LeadSource);
        System.assertEquals(false, c.Interested_in_Volunteering__c, 'an account alone is not an offer to volunteer');
        System.assertEquals(false, WCF_MemberEvents.inProgram(c.Id));
        // Trying again (say the photo did not save) finds the same person.
        System.assertEquals('matched', join('zz.new.person@example.com', 'Dana', 'O\'Signup-Smith').get('result'));
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE Email = 'zz.new.person@example.com']);
    }

    @IsTest static void theAppUserCanDoIt() {
        // The real caller has no object access at all: this has to work in system mode.
        List<PermissionSetAssignment> a = [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = 'WCF_Member_Service' AND Assignee.IsActive = true LIMIT 1];
        if (a.isEmpty()) return;
        System.runAs(new User(Id = a[0].AssigneeId)) {
            Test.startTest();
            Map<String, Object> r = join('zz.service.user@example.com', 'Sam', 'SignupService');
            System.assertEquals('new', r.get('result'), JSON.serialize(r));
            Test.stopTest();
        }
        Contact c = [SELECT AccountId FROM Contact WHERE Email = 'zz.service.user@example.com'];
        System.assertNotEquals(null, c.AccountId, 'the nonprofit package gives everyone a household');
    }

    @IsTest static void oneRightPersonIsMatched() {
        Contact c = person('Robert', 'SignupDonor', 'zz.donor@example.com');
        update new Contact(Id = c.Id, npe01__AlternateEmail__c = 'zz.donor.other@example.com');
        Test.setFixedSearchResults(new List<Id>{ c.Id });
        for (String email : new List<String>{ 'zz.donor@example.com', 'zz.donor.other@example.com' })
            for (String first : new List<String>{ 'Robert', 'rob', 'ROBERT' }) {
                Map<String, Object> a = join(email, first, 'Signupdonor');
                System.assertEquals('matched', a.get('result'), email + ' ' + first);
                System.assertEquals(c.Id, a.get('contactId'));
            }
        System.assertEquals('Robert', [SELECT FirstName FROM Contact WHERE Id = :c.Id].FirstName, 'never changed');
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE LastName = 'SignupDonor']);
    }

    @IsTest static void anAddressInAnyEmailFieldIsFound() {
        // The address is only in the home, work or alternate field: the search brings the record, and it is matched.
        // The nonprofit package copies the preferred address into Email, so the preferred one is always another field here.
        for (SObjectField f : new List<SObjectField>{ Contact.npe01__HomeEmail__c, Contact.npe01__WorkEmail__c, Contact.npe01__AlternateEmail__c }) {
            Boolean home = f == Contact.npe01__HomeEmail__c;
            String email = 'zz.' + String.valueOf(f).toLowerCase().replaceAll('[^a-z]', '') + '@example.com';
            Contact c = person('Robert', 'SignupField', 'zz.main.' + email);
            Contact other = new Contact(Id = c.Id, npe01__Preferred_Email__c = home ? 'Work' : 'Personal');
            other.put(home ? Contact.npe01__WorkEmail__c : Contact.npe01__HomeEmail__c, 'zz.main.' + email);
            other.put(f, email);
            update other;
            System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE Email = :email], 'only in ' + f);
            Test.setFixedSearchResults(new List<Id>{ c.Id });
            Map<String, Object> a = join(email, 'Robert', 'SignupField');
            System.assertEquals('matched', a.get('result'), '' + f);
            System.assertEquals(c.Id, a.get('contactId'), '' + f);
        }
    }

    @IsTest static void onlyTheExactAddressCounts() {
        // The search also finds addresses that only contain this one.
        Contact near = person('Robert', 'SignupNear', 'zz.x.near@example.com');
        Test.setFixedSearchResults(new List<Id>{ near.Id });
        Map<String, Object> a = join('x.near@example.com', 'Robert', 'SignupNear');
        System.assertEquals('new', a.get('result'));
        System.assertNotEquals(near.Id, a.get('contactId'));
        // The search hasn't caught up with that new record yet. A second sign-up still finds it, and makes no one else.
        Test.setFixedSearchResults(new List<Id>());
        Map<String, Object> b = join('x.near@example.com', 'Robert', 'SignupNear');
        System.assertEquals('matched', b.get('result'));
        System.assertEquals(a.get('contactId'), b.get('contactId'));
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE Email = 'x.near@example.com']);
    }

    @IsTest static void twoRecordsFoundInDifferentWaysWaitForStaff() {
        Contact a = person('Robert', 'SignupTwice', 'zz.twice@example.com'), b = person('Robert', 'SignupTwice', 'zz.twice.other@example.com');
        update new Contact(Id = b.Id, npe01__AlternateEmail__c = 'zz.twice@example.com');
        Test.setFixedSearchResults(new List<Id>{ a.Id, b.Id });
        System.assertEquals('same_email', join('zz.twice@example.com', 'Robert', 'SignupTwice').get('reason'));
    }

    @IsTest static void aSearchThatMayHaveLeftSomeOutIsNotTrusted() {
        Contact near = person('Robert', 'SignupFull', 'zz.x.full@example.com'), c = person('Robert', 'SignupFull', 'zz.full.main@example.com');
        update new Contact(Id = c.Id, npe01__AlternateEmail__c = 'x.full@example.com');
        WCF_MemberSignup.FOUND_MAX = 1;
        Test.setFixedSearchResults(new List<Id>{ near.Id });
        Map<String, Object> a = join('x.full@example.com', 'Robert', 'SignupFull');
        System.assertEquals('matched', a.get('result'));
        System.assertEquals(c.Id, a.get('contactId'));
    }

    @IsTest static void anythingUnsureWaitsForStaff() {
        Contact c = person('Robert', 'SignupDonor', 'zz.donor@example.com');
        for (List<String> n : new List<List<String>>{ new List<String>{ 'Maria', 'SignupDonor' }, new List<String>{ 'Robert', 'Other' }, new List<String>{ 'R', 'SignupDonor' } }) {
            Map<String, Object> a = join('zz.donor@example.com', n[0], n[1]);
            System.assertEquals('review', a.get('result'), String.join(n, ' '));
            System.assertEquals('other_name', a.get('reason'));
            System.assertEquals(c.Id, a.get('contactId'));
        }
        update new Contact(Id = c.Id, Interest_Date__c = Date.today());
        System.assertEquals('has_records', join('zz.donor@example.com', 'Robert', 'SignupDonor').get('reason'), 'someone in a program is invited by WCF');
        person('Robert', 'SignupDonor', 'zz.donor@example.com');
        System.assertEquals('same_email', join('zz.donor@example.com', 'Robert', 'SignupDonor').get('reason'));
        System.assertEquals(2, [SELECT COUNT() FROM Contact WHERE Email = 'zz.donor@example.com'], 'nothing was made');
    }

    @IsTest static void anInvitationOpensOnlyForTheInvitedName() {
        Contact c = person('Robert', 'SignupInvited', 'zz.shared@example.com');
        update new Contact(Id = c.Id, Interest_Date__c = Date.today()); // in a program: WCF's invitation is what counts here
        Map<String, Object> body = new Map<String, Object>{ 'email' => 'zz.shared@example.com', 'first' => 'Rob', 'last' => 'SignupInvited', 'invited' => c.Id };
        System.assertEquals('matched', send('account', body).get('result'));
        System.assertEquals(c.Id, send('account', body).get('contactId'));
        body.put('first', 'Maria');
        Map<String, Object> a = send('account', body);
        System.assertEquals('review', a.get('result'), 'someone who shares the address');
        System.assertEquals('other_name', a.get('reason'));
        System.assertEquals(c.Id, a.get('contactId'));
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE Email = 'zz.shared@example.com'], 'nothing was made');
        for (Object bad : new List<Object>{ null, 'x', 7, UserInfo.getUserId() }) {
            body.put('invited', bad);
            System.assertEquals(404, send('account', body).get('_status'), 'refused: ' + bad);
        }
    }

    @IsTest static void aDeceasedPersonIsNeverMatched() {
        Contact c = person('Ann', 'SignupGone', 'zz.gone@example.com');
        update new Contact(Id = c.Id, npsp__Deceased__c = true);
        System.assertEquals('other_name', join('zz.gone@example.com', 'Ann', 'SignupGone').get('reason'));
    }

    @IsTest static void refusesAnythingElse() {
        System.assertEquals('bad_email', join('not an address', 'A', 'B').get('error'));
        for (String bad : new List<String>{ '', '  ', 'http://example.com', '<b>', '7up', 'x'.repeat(41) }) System.assertEquals('bad_name', join('zz.a@example.com', bad, 'B').get('error'), bad);
        System.assertEquals('bad_name', join('zz.a@example.com', 'A', 'x'.repeat(81)).get('error'));
        System.assertEquals(400, send('account', new Map<String, Object>{ 'email' => 'zz.a@example.com', 'first' => 'A', 'last' => 'B', 'contact' => 'x' }).get('_status'));
        System.assertEquals(400, send('account', 'not json').get('_status'));
        System.assertEquals(404, send('people', new Map<String, Object>{ 'email' => 'zz.a@example.com', 'first' => 'A', 'last' => 'B' }).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM Contact WHERE Email = 'zz.a@example.com']);
    }
}
