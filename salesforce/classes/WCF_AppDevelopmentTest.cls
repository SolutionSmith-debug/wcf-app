@IsTest
private class WCF_AppDevelopmentTest {
    static final Date TODAY = WCF_AppApi.todayEt();

    @TestSetup
    static void data() {
        List<Contact> cs = new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'Donor', MailingState = 'FL', MailingPostalCode = '33458', MailingCountry = 'United States'),
            new Contact(FirstName = 'Bea', LastName = 'Lapsed', MailingState = 'New York', MailingPostalCode = '10001'),
            new Contact(FirstName = 'Cy', LastName = 'Imported', MailingState = 'GA'),
            new Contact(FirstName = 'Dot', LastName = 'Gone', MailingState = 'OH', npsp__Deceased__c = true),
            new Contact(FirstName = 'Pat', LastName = 'Served', MailingState = 'Florida'),
            new Contact(FirstName = 'Quinn', LastName = 'Later', MailingState = 'TX'),
            new Contact(FirstName = 'Zed', LastName = 'ZZTEST Person', MailingState = 'CA')
        };
        insert cs;
        Test.setCreatedDate(cs[2].Id, DateTime.newInstanceGmt(2026, 10, 24, 15, 0, 0)); // the October 2026 import
        Map<Id, Contact> byId = new Map<Id, Contact>([SELECT Id, AccountId FROM Contact WHERE Id IN :cs]);

        Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName();
        Id donation = rts.get('Donation').getRecordTypeId();
        Id grant = rts.get('Grant').getRecordTypeId();
        Map<String, Schema.RecordTypeInfo> accRts = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName();
        Account fund = new Account(Name = 'Helping Fund', BillingState = 'Texas', BillingPostalCode = '78701');
        if (accRts.containsKey('Organization')) fund.RecordTypeId = accRts.get('Organization').getRecordTypeId();
        insert fund;

        List<Opportunity> opps = new List<Opportunity>{
            gift('Ann Donor Donation recent', donation, byId.get(cs[0].Id), 100, TODAY.addDays(-3)),
            gift('Ann Donor Donation last year', donation, byId.get(cs[0].Id), 50, TODAY.addDays(-400)),
            gift('Bea Lapsed Donation', donation, byId.get(cs[1].Id), 500, TODAY.addMonths(-18)),
            gift('Cy Imported Donation', donation, byId.get(cs[2].Id), 900, TODAY.addMonths(-15)),
            gift('Dot Gone Donation', donation, byId.get(cs[3].Id), 200, TODAY.addMonths(-16)),
            gift('ZZTEST Donation', donation, byId.get(cs[0].Id), 1000, TODAY.addDays(-2)),
            gift('Ann Donor Golf Foursome', donation, byId.get(cs[0].Id), 600, TODAY.addDays(-4)),
            gift('Ann Donor', donation, byId.get(cs[0].Id), 75, TODAY.addDays(-5)),
            new Opportunity(Name = 'Dev Grant Ask', RecordTypeId = grant, AccountId = fund.Id, StageName = 'Application Submitted',
                CloseDate = TODAY.addDays(40), npsp__Requested_Amount__c = 25000),
            new Opportunity(Name = 'Dev Grant Won', RecordTypeId = grant, AccountId = fund.Id, StageName = 'Closed Won', Amount = 10000,
                CloseDate = TODAY.addDays(-45), npsp__Grant_Period_End_Date__c = TODAY.addDays(60))
        };
        if (rts.containsKey('Service_Dog_Application_Fee'))
            opps.add(gift('Fee', rts.get('Service_Dog_Application_Fee').getRecordTypeId(), byId.get(cs[0].Id), 35, TODAY.addDays(-1)));
        insert opps;
        insert new npsp__Grant_Deadline__c(Name = 'Interim report', npsp__Opportunity__c = opps[8].Id, npsp__Type__c = 'Interim Report',
            npsp__Grant_Deadline_Due_Date__c = TODAY.addDays(10), npsp__Grant_Deliverable_Requirements__c = 'Private requirement text');

        insert new List<npe03__Recurring_Donation__c>{
            recurring(cs[0].Id, 25, 'Active'),
            recurring(cs[1].Id, 10, 'Lapsed')
        };

        // Program records for the funder report.
        insert new List<Assessment_Result__c>{
            new Assessment_Result__c(Contact__c = cs[4].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = TODAY.addDays(-5)),
            new Assessment_Result__c(Contact__c = cs[5].Id, Assessment_Wave__c = '30-Day', Administration_Date__c = TODAY.addDays(-2)),
            new Assessment_Result__c(Contact__c = cs[6].Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = TODAY.addDays(-2))
        };
        Cohort__c c = new Cohort__c(Name = 'Development Test Cohort', Status__c = 'Active', Start_Date__c = TODAY.addDays(-10), Capacity__c = 12);
        insert c;
        insert new Program_Enrollment__c(Contact__c = cs[5].Id, Cohort__c = c.Id, Status__c = 'Active');
    }

    static Opportunity gift(String name, Id rt, Contact c, Decimal amount, Date closeOn) {
        return new Opportunity(Name = name, RecordTypeId = rt, AccountId = c.AccountId, npsp__Primary_Contact__c = c.Id,
            StageName = 'Closed Won', Amount = amount, CloseDate = closeOn);
    }
    static npe03__Recurring_Donation__c recurring(Id contactId, Decimal amount, String status) {
        return new npe03__Recurring_Donation__c(npe03__Contact__c = contactId, npe03__Amount__c = amount, npsp__Status__c = status,
            npsp__RecurringType__c = 'Open', npe03__Installment_Period__c = 'Monthly', npsp__InstallmentFrequency__c = 1,
            npsp__Day_of_Month__c = '15', npe03__Date_Established__c = TODAY, npsp__StartDate__c = TODAY);
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/development/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppDevelopment.doGet();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    /** A staff user holding only WCF_Development: a permission added to the runner mid-test is not seen by checkPermission. */
    static User dev() { return WCF_AppTestRoles.staff('dev', new List<String>{ WCF_AppDevelopment.PERMISSION }); }

    static Map<String, Object> m(Object x) { return (Map<String, Object>) x; }
    static List<Object> l(Object x) { return (List<Object>) x; }
    static List<Object> pluck(Object rows, String key) {
        List<Object> out = new List<Object>();
        for (Object r : l(rows)) out.add(m(r).get(key));
        return out;
    }

    @IsTest static void refusesStaffWithoutTheDevelopmentRole() {
        User u = WCF_AppTestRoles.staff('nodev', new List<String>{ WCF_AppTestRoles.APP });
        System.runAs(u) {
            for (String path : new List<String>{ 'access', 'overview', 'grants', 'signups' }) {
                Map<String, Object> b = call(path, null);
                System.assertEquals(403, b.get('_status'), path);
                System.assertEquals('not_allowed', b.get('error'), path);
            }
            System.assertEquals(403, call('outcomes', new Map<String, String>{ 'period' => '12m' }).get('_status'));
            System.assertEquals(403, call('geography', new Map<String, String>{ 'months' => '12' }).get('_status'));
        }
    }

    @IsTest static void answersAccessAndRefusesUnknownRequests() {
        System.runAs(dev()) {
            System.assertEquals(true, call('access', null).get('allowed'));
            System.assertEquals(404, call('nothing', null).get('_status'));
            System.assertEquals(404, call('overview', new Map<String, String>{ 'x' => '1' }).get('_status'));
            System.assertEquals(400, call('geography', new Map<String, String>{ 'months' => '6' }).get('_status'));
            System.assertEquals(400, call('outcomes', new Map<String, String>{ 'period' => 'forever' }).get('_status'));
            System.assertEquals('overview', WCF_AppDevelopment.route('/services/apexrest/wcfapp/v1/development/Overview/'));
        }
    }

    @IsTest static void countsGiftsButNotFeesOrTestRecords() {
        System.runAs(dev()) {
            Map<String, Object> b = call('overview', null);
            System.assertEquals(200, b.get('_status'));
            Map<String, Object> g = m(b.get('gifts'));
            System.assertEquals(true, g.get('available'));
            Map<String, Object> recent = m(g.get('recent'));
            System.assertEquals(1, recent.get('gifts'), 'only Ann\'s donation in the last 30 days: no fee, no golf, nothing unsorted, no ZZTEST');
            System.assertEquals(100, ((Decimal) recent.get('amount')).intValue());
            System.assertEquals(new List<Object>{ 'Ann Donor' }, pluck(g.get('recentGifts'), 'donor'));
            System.assertEquals(12, l(g.get('months')).size());
            System.assertEquals(0, g.get('thanksToDo'), 'the thank-you list, not every gift nobody marked thanked');
            Map<String, Object> waiting = m(g.get('unsorted'));
            System.assertEquals(2, waiting.get('count'), 'the golf team and the record that doesn\'t say wait for staff');
            System.assertEquals(675, ((Decimal) waiting.get('amount')).intValue());
            System.assert(!JSON.serialize(b).contains('ZZTEST'));
        }
    }

    @IsTest static void showsWhoGaveInTheLast12Months() {
        System.runAs(dev()) {
            Map<String, Object> d = m(call('overview', null).get('donors'));
            System.assertEquals(true, d.get('available'));
            System.assertEquals(2, d.get('donors'), 'Ann, and Helping Fund for its grant');
            System.assertEquals(2, d.get('gifts'));
            System.assertEquals(10100, ((Decimal) d.get('amount')).intValue());
            System.assertEquals(1, d.get('fresh'), 'Ann gave more than a year ago, so only the fund is new');
            System.assertEquals(0, d.get('again'));
            System.assertEquals(5050, ((Decimal) d.get('typical')).intValue(), 'the middle of two gifts');
            System.assertEquals(new List<Object>{ 'Helping Fund', 'Ann Donor' }, pluck(d.get('top'), 'donor'), 'largest first');
            System.assertEquals(12, l(d.get('months')).size());
            Integer newHere = 0, back = 0;
            for (Object x : l(d.get('months'))) { newHere += (Integer) m(x).get('fresh'); back += (Integer) m(x).get('back'); }
            System.assertEquals(1, newHere);
            System.assertEquals(1, back);
            Map<Object, Object> sizes = new Map<Object, Object>();
            for (Object x : l(d.get('sizes'))) sizes.put(m(x).get('least'), m(x).get('gifts'));
            System.assertEquals(1, sizes.get('100'));
            System.assertEquals(1, sizes.get('5000'));
            System.assertEquals(0, sizes.get('0'));
        }
    }

    @IsTest static void listsLapsedDonorsButNeverTheImportOrDeceased() {
        System.runAs(dev()) {
            Map<String, Object> lapsed = m(call('overview', null).get('lapsed'));
            System.assertEquals(true, lapsed.get('available'));
            System.assertEquals(3, lapsed.get('count'), 'Bea, Cy and Dot gave 13-24 months ago and not since');
            System.assertEquals(2, lapsed.get('leftOff'), 'Cy came in with the October 2026 import; Dot is deceased');
            System.assertEquals(new List<Object>{ 'Bea Lapsed' }, pluck(lapsed.get('rows'), 'donor'));
            System.assertEquals(1, lapsed.get('retained'), 'Ann gave in both years');
        }
    }

    /** A payment still under Payments to sort may be a gift: nobody is said to have stopped giving until staff answer. */
    @IsTest static void aPaymentToSortKeepsADonorOffTheLapsedList() {
        Contact bea = [SELECT Id, AccountId FROM Contact WHERE LastName = 'Lapsed'], cy = [SELECT Id, AccountId FROM Contact WHERE LastName = 'Imported'];
        Id donation = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Donation').getRecordTypeId();
        Opportunity recent = gift('Bea Lapsed', donation, bea, 60, TODAY.addDays(-20));
        insert new List<Opportunity>{ recent, gift('Cy Imported', donation, cy, 60, TODAY.addMonths(-14)) };
        User u = dev();
        System.runAs(u) {
            Map<String, Object> lapsed = m(call('overview', null).get('lapsed'));
            System.assertEquals(0, l(lapsed.get('rows')).size(), 'Bea may have given 20 days ago');
            System.assertEquals(1, lapsed.get('waiting'));
            System.assertEquals(2, lapsed.get('count'), 'Dot, and Cy, whose payment to sort is more than a year old');
            System.assertEquals(1, lapsed.get('retained'), 'nobody has said Bea gave again');
        }
        update new Opportunity(Id = recent.Id, Giving_History__c = 'Not a gift');
        System.runAs(u) {
            Map<String, Object> lapsed = m(call('overview', null).get('lapsed'));
            System.assertEquals(new List<Object>{ 'Bea Lapsed' }, pluck(lapsed.get('rows'), 'donor'), 'sorted, and it was no gift');
            System.assertEquals(0, lapsed.get('waiting'));
        }
    }

    @IsTest static void summarizesRecurringDonations() {
        System.runAs(dev()) {
            Map<String, Object> r = m(call('overview', null).get('recurring'));
            System.assertEquals(true, r.get('available'));
            System.assertEquals(1, r.get('active'));
            System.assertEquals(25, ((Decimal) r.get('monthlyValue')).intValue());
            System.assert(pluck(r.get('attention'), 'status').contains('Lapsed'));
        }
    }

    @IsTest static void mapsDonorsByStateAndZipOnly() {
        System.runAs(dev()) {
            Map<String, Object> b = call('geography', new Map<String, String>{ 'months' => '12' });
            System.assertEquals(true, b.get('available'));
            Map<Object, Object> donors = new Map<Object, Object>();
            for (Object r : l(b.get('states'))) donors.put(m(r).get('state'), m(r).get('donors'));
            System.assertEquals(1, donors.get('FL'));
            System.assertEquals(1, donors.get('TX'));
            System.assert(!donors.containsKey('NY'), 'Bea last gave 18 months ago');
            System.assert(pluck(b.get('zips'), 'zip').contains('33458'));
            String text = JSON.serialize(b);
            System.assert(!text.contains('Ann') && !text.contains('Helping Fund'), 'no names on the map');
        }
    }

    /** An address abroad often has no state: its country alone says "outside the U.S.", not "no usable address". */
    @IsTest static void mapsADonorAbroadWhoseAddressHasNoState() {
        Contact far = new Contact(FirstName = 'Uma', LastName = 'Abroad', MailingCity = 'Leeds', MailingCountry = 'United Kingdom');
        insert far;
        far = [SELECT Id, AccountId FROM Contact WHERE Id = :far.Id];
        Id donation = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Donation').getRecordTypeId();
        insert gift('Uma Abroad Donation', donation, far, 40, TODAY.addDays(-6));
        System.runAs(dev()) {
            Map<String, Object> b = call('geography', new Map<String, String>{ 'months' => '12' });
            System.assertEquals(1, b.get('abroad'), 'the country is enough to know they live outside the U.S.');
            System.assertEquals(0, b.get('unknown'), 'so the address is not called unusable');
            System.assert(!JSON.serialize(b).contains('Uma'), 'no names on the map');
        }
    }

    @IsTest static void showsTheGrantPipeline() {
        System.runAs(dev()) {
            Map<String, Object> b = call('grants', null);
            System.assertEquals(true, b.get('available'));
            Map<String, Object> ask = m(l(b.get('open'))[0]);
            System.assertEquals('Dev Grant Ask', ask.get('name'));
            System.assertEquals('Helping Fund', ask.get('funder'));
            System.assertEquals(25000, ((Decimal) ask.get('requested')).intValue());
            System.assertEquals(new List<Object>{ 'Dev Grant Won' }, pluck(b.get('awarded'), 'name'));
            System.assertEquals(new List<Object>{ 'Dev Grant Won' }, pluck(b.get('ending'), 'name'));
            Map<String, Object> due = m(b.get('deliverables'));
            System.assertEquals(new List<Object>{ 'Interim Report' }, pluck(due.get('rows'), 'type'));
            System.assert(!JSON.serialize(b).contains('Private requirement text'));
        }
    }

    @IsTest static void funderReportIsCountsOnly() {
        System.runAs(dev()) {
            Map<String, Object> b = call('outcomes', new Map<String, String>{ 'period' => '12m' });
            System.assertEquals(200, b.get('_status'));
            Map<String, Object> res = m(b.get('resiliency'));
            System.assertEquals(1, res.get('intakes'), 'Pat; the ZZTEST person is left out');
            System.assertEquals(1, res.get('checkins'));
            System.assertEquals(1, res.get('classesStarted'));
            System.assertEquals(1, res.get('enrolled'));
            Map<String, Object> people = m(b.get('people'));
            System.assertEquals(2, people.get('served'));
            System.assertEquals(2, people.get('states'));
            String text = JSON.serialize(b);
            for (String name : new List<String>{ 'Pat', 'Quinn', 'Served', 'Later' }) System.assert(!text.contains(name), name);
            System.assertEquals(200, call('outcomes', new Map<String, String>{ 'period' => 'all' }).get('_status'));
        }
    }

    /** A dog lent to a tester is no placement, and the tester isn't served by it. */
    @IsTest static void funderReportLeavesTestDogsOut() {
        Contact ann = [SELECT Id FROM Contact WHERE LastName = 'Donor'], bea = [SELECT Id FROM Contact WHERE LastName = 'Lapsed'], cy = [SELECT Id FROM Contact WHERE LastName = 'Imported'];
        List<Dog__c> dogs = new List<Dog__c>{ new Dog__c(Name = 'Example'), new Dog__c(Name = 'test-9'), new Dog__c(Name = 'Sample', Earlier_Names__c = '2026-12-31 test-8') };
        insert dogs;
        List<Placement__c> placed = new List<Placement__c>();
        List<Id> who = new List<Id>{ ann.Id, bea.Id, cy.Id };
        for (Integer i = 0; i < 3; i++) placed.add(new Placement__c(Dog__c = dogs[i].Id, Recipient__c = who[i], Placement_Date__c = TODAY.addDays(-5), Placement_Status__c = 'Active'));
        insert placed;
        System.runAs(dev()) {
            Map<String, Object> b = call('outcomes', new Map<String, String>{ 'period' => '12m' }), dog = m(b.get('serviceDog'));
            System.assertEquals(1, dog.get('placements'));
            System.assertEquals(1, dog.get('handlers'));
            System.assertEquals(1, dog.get('activePlacementsNow'));
            System.assertEquals(3, m(b.get('people')).get('served'), 'the two people of the setup, and Ann');
        }
    }

    /** A seat counts, asking about a class doesn't; signing up counts, canceling or only being invited doesn't. */
    @IsTest static void funderReportCountsSeatsAndRealSignups() {
        Contact ann = [SELECT Id FROM Contact WHERE LastName = 'Donor'], bea = [SELECT Id FROM Contact WHERE LastName = 'Lapsed'], cy = [SELECT Id FROM Contact WHERE LastName = 'Imported'];
        insert new Program_Enrollment__c(Contact__c = ann.Id, Cohort__c = [SELECT Id FROM Cohort__c WHERE Name = 'Development Test Cohort'].Id, Status__c = 'Interested');
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Campaign day = new Campaign(Name = 'Dev Pantry Day', RecordTypeId = rt, IsActive = true, StartDate = TODAY, EndDate = TODAY);
        insert day;
        Set<String> have = new Set<String>();
        for (CampaignMemberStatus s : [SELECT Label FROM CampaignMemberStatus WHERE CampaignId = :day.Id]) have.add(s.Label);
        List<CampaignMemberStatus> missing = new List<CampaignMemberStatus>();
        Integer n = 50;
        for (String label : new List<String>{ 'Confirmed', 'Canceled' })   // every campaign starts with Sent
            if (!have.contains(label)) missing.add(new CampaignMemberStatus(CampaignId = day.Id, Label = label, SortOrder = n++));
        insert missing;
        insert new List<CampaignMember>{
            new CampaignMember(CampaignId = day.Id, ContactId = ann.Id, Status = 'Confirmed'),
            new CampaignMember(CampaignId = day.Id, ContactId = bea.Id, Status = 'Canceled'),
            new CampaignMember(CampaignId = day.Id, ContactId = cy.Id, Status = 'Sent')
        };
        System.runAs(dev()) {
            Map<String, Object> b = call('outcomes', new Map<String, String>{ 'period' => '12m' });
            System.assertEquals(1, m(b.get('resiliency')).get('enrolled'), 'Interested is not a seat');
            System.assertEquals(1, m(b.get('community')).get('signups'), 'not canceled, not only invited');
            System.assertEquals(1, m(b.get('community')).get('people'));
        }
    }

    /** The year ends at midnight Eastern: a sign-up made at 11:30 PM on December 31 belongs to the year that was ending. */
    @IsTest static void funderReportYearEndsAtMidnightEastern() {
        Contact ann = [SELECT Id FROM Contact WHERE LastName = 'Donor'];
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Campaign shift = new Campaign(Name = 'Dev New Year Shift', RecordTypeId = rt, IsActive = true, StartDate = TODAY, EndDate = TODAY);
        insert shift;
        Set<String> have = new Set<String>();
        for (CampaignMemberStatus s : [SELECT Label FROM CampaignMemberStatus WHERE CampaignId = :shift.Id]) have.add(s.Label);
        if (!have.contains('Confirmed')) insert new CampaignMemberStatus(CampaignId = shift.Id, Label = 'Confirmed', SortOrder = 50);
        CampaignMember late = new CampaignMember(CampaignId = shift.Id, ContactId = ann.Id, Status = 'Confirmed');
        insert late;
        // 4:30 AM GMT on January 1 is 11:30 PM Eastern on December 31.
        Test.setCreatedDate(late.Id, DateTime.newInstanceGmt(TODAY.year(), 1, 1, 4, 30, 0));
        System.runAs(dev()) {
            Map<String, Object> lastYear = call('outcomes', new Map<String, String>{ 'period' => 'last-year' });
            System.assertEquals(1, m(lastYear.get('community')).get('signups'), 'the last hour of December 31 is still last year');
            Map<String, Object> thisYear = call('outcomes', new Map<String, String>{ 'period' => 'ytd' });
            System.assertEquals(0, m(thisYear.get('community')).get('signups'), 'and it is not counted again this year');
        }
    }

    class Mailchimp implements HttpCalloutMock {
        Integer status;
        Mailchimp(Integer status) { this.status = status; }
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(status);
            String month = DateTime.now().format('yyyy-MM', 'America/New_York');
            String url = req.getEndpoint();
            System.assertEquals('GET', req.getMethod());
            System.assert(!url.contains('/members'), 'counts only: no member records are read');
            if (url.contains('/activity')) {
                res.setBody('{"activity":['
                    + '{"day":"' + month + '-02","subs":2,"other_adds":1,"unsubs":1},'
                    + '{"day":"' + month + '-01","subs":0,"other_adds":0,"unsubs":0},'
                    + '{"day":"2001-01-01","subs":9,"other_adds":9,"unsubs":9}]}');
            } else {
                res.setBody('{"stats":{"member_count":1234,"unsubscribe_count":56,"cleaned_count":7}}');
            }
            return res;
        }
    }

    @IsTest static void countsNewsletterSignupsWithoutAddresses() {
        User u = dev(); // made before startTest: a callout cannot follow uncommitted DML
        Test.startTest();
        System.runAs(u) {
            Test.setMock(HttpCalloutMock.class, new Mailchimp(200));
            Map<String, Object> b = call('signups', null);
            System.assertEquals(true, b.get('available'));
            System.assertEquals(1234, b.get('subscribed'));
            System.assertEquals(2, b.get('signups'));
            System.assertEquals(1, b.get('added'), 'imports are counted apart');
            System.assertEquals(1, b.get('unsubscribes'), 'days older than 12 months are left out');
            System.assertEquals(12, l(b.get('months')).size());
            System.assert(!JSON.serialize(b).contains('@'), 'no email addresses');
        }
        Test.stopTest();
    }

    @IsTest static void signupsSayUnavailableWhenMailchimpFails() {
        User u = dev(); // made before startTest: a callout cannot follow uncommitted DML
        Test.startTest();
        System.runAs(u) {
            Test.setMock(HttpCalloutMock.class, new Mailchimp(500));
            Map<String, Object> b = call('signups', null);
            System.assertEquals(200, b.get('_status'));
            System.assertEquals(false, b.get('available'));
        }
        Test.stopTest();
    }

    @IsTest static void helpers() {
        System.assertEquals('FL', WCF_AppDevelopment.stateCode(' fl '));
        System.assertEquals('FL', WCF_AppDevelopment.stateCode('Florida'));
        System.assertEquals('DC', WCF_AppDevelopment.stateCode('District of Columbia'));
        System.assertEquals('AE', WCF_AppDevelopment.stateCode('AE'));
        System.assertEquals(null, WCF_AppDevelopment.stateCode('Ontario'));
        System.assertEquals('33458', WCF_AppDevelopment.zip5('33458-1234'));
        System.assertEquals(null, WCF_AppDevelopment.zip5('3345'));
        System.assertEquals(null, WCF_AppDevelopment.zip5('K1A 0B1'));
        System.assertEquals(true, WCF_AppDevelopment.isUs(null));
        System.assertEquals(true, WCF_AppDevelopment.isUs('USA'));
        System.assertEquals(false, WCF_AppDevelopment.isUs('Canada'));
        System.assertEquals(10, WCF_AppDevelopment.perMonth(120, 'Yearly', 1).intValue());
        System.assertEquals(50, WCF_AppDevelopment.perMonth(25, '1st and 15th', 1).intValue());
        System.assertEquals(true, WCF_AppDevelopment.fromOctoberImport(DateTime.newInstanceGmt(2026, 10, 27, 20, 0, 0), null));
        System.assertEquals(false, WCF_AppDevelopment.fromOctoberImport(DateTime.newInstanceGmt(2026, 10, 27, 20, 0, 0), 'Website'));
        System.assertEquals(false, WCF_AppDevelopment.fromOctoberImport(DateTime.newInstanceGmt(2026, 11, 2, 20, 0, 0), null));
    }
}
