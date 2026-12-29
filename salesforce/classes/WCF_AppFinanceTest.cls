/** Money received, for the Finances page (WCF_AppFinance). Everyone here is made up. */
@IsTest
private class WCF_AppFinanceTest {
    static final Date TODAY = WCF_AppApi.todayEt();
    static final Date LAST_JAN = Date.newInstance(TODAY.year() - 1, 1, 10);
    static Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName();

    @TestSetup
    static void data() {
        Contact ann = new Contact(FirstName = 'Ann', LastName = 'Giver');
        insert ann;
        ann = [SELECT Id, AccountId FROM Contact WHERE Id = :ann.Id];
        Campaign fair = new Campaign(Name = 'Example Golf Day', IsActive = true);
        insert fair;
        List<Opportunity> os = new List<Opportunity>{
            won('Donation', 'Ann Giver Donation', ann, 100, TODAY),
            won('Donation', 'Ann Giver Donation early', ann, 40, LAST_JAN),
            won('Donation', 'Ann Giver Golf Foursome', ann, 600, TODAY),
            won('Donation', 'Ann Giver', ann, 75, TODAY),
            won('Donation', 'Ann Giver Dinner Seat', ann, 250, TODAY),
            won('Grant', 'Example Fund Grant', ann, 5000, TODAY),
            won('Donation', 'Ann Giver Donation blank', ann, null, TODAY),
            won('Donation', 'Ann Giver Donation unpaid', ann, 70, TODAY),
            won('Donation', 'ZZTEST Donation', ann, 9999, TODAY),
            won('Donation', 'Ann Giver Donation long ago', ann, 9999, LAST_JAN.addYears(-1))
        };
        os[2].CampaignId = fair.Id;
        os[4].Giving_History__c = 'Part gift';
        os[4].Value_In_Return__c = 90;
        if (rts.containsKey('Service_Dog_Application_Fee')) os.add(won('Service_Dog_Application_Fee', 'Fee', ann, 35, TODAY));
        insert os;
        insert new npe01__OppPayment__c(npe01__Opportunity__c = os[7].Id, npe01__Payment_Amount__c = 70, npe01__Scheduled_Date__c = TODAY, npe01__Paid__c = false);
    }
    static Opportunity won(String type, String name, Contact c, Decimal amount, Date day) {
        return new Opportunity(Name = name, RecordTypeId = rts.get(type).getRecordTypeId(), AccountId = c.AccountId, npsp__Primary_Contact__c = c.Id,
            StageName = 'Closed Won', Amount = amount, CloseDate = day, npe01__Do_Not_Automatically_Create_Payment__c = true);
    }

    static Map<String, Object> call(String path, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/finance/' + path;
        req.httpMethod = 'GET';
        if (params != null) req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_AppFinance.doGet();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    /** name => whole dollars this month. */
    static Map<String, Integer> now(Object rows) {
        Map<String, Integer> out = new Map<String, Integer>();
        for (Object x : (List<Object>) rows) {
            Map<String, Object> r = (Map<String, Object>) x;
            if (r.get('month') == String.valueOf(TODAY).left(7)) out.put((String) r.get('name'), ((Decimal) r.get('amount')).intValue());
        }
        return out;
    }

    static void checks(Map<String, Object> b) {
        System.assertEquals(200, b.get('_status'));
        Map<String, Integer> got = now(b.get('rows'));
        System.assertEquals(260, got.get('gifts'), 'the donation, and the given part of the dinner seat');
        System.assertEquals(690, got.get('events'), 'the golf team, and what the dinner seat was worth');
        System.assertEquals(75, got.get('unsorted'), 'nobody has said what this was');
        System.assertEquals(5000, got.get('grants'));
        if (rts.containsKey('Service_Dog_Application_Fee')) System.assertEquals(35, got.get('fees'));
        System.assertEquals(new Map<String, Integer>{ 'Example Golf Day' => 600 }, now(b.get('campaigns')));
        Map<String, Integer> left = now(b.get('notCounted'));
        System.assertEquals(new Set<String>{ 'no_amount', 'not_paid' }, left.keySet(), 'why records brought in nothing');
        System.assertEquals(40, ((Decimal) ((Map<String, Object>) b.get('lastYearToDate')).get('gifts')).intValue());
        String text = JSON.serialize(b);
        for (String never : new List<String>{ 'Ann', 'Giver', '9999', 'ZZTEST' }) System.assert(!text.contains(never), never + ': totals only');
    }

    @IsTest static void totalsForDevelopmentStaff() {
        System.runAs(WCF_AppTestRoles.staff('dev', new List<String>{ 'WCF_Development' })) {
            Map<String, Object> b = call('received', null);
            checks(b);
            System.assertEquals(true, b.get('development'));
        }
    }

    @IsTest static void theSameTotalsForTheSpendingRole() {
        System.runAs(WCF_AppTestRoles.staff('spend', new List<String>{ WCF_AppFinance.SPENDING })) {
            Map<String, Object> b = call('received', null);
            checks(b);
            System.assertEquals(false, b.get('development'), 'no access to gift records, so no link to sort them');
        }
    }

    @IsTest static void takesRefundsOff() {
        Map<String, Id> ids = new Map<String, Id>();
        for (Opportunity o : [SELECT Id, Name FROM Opportunity]) ids.put(o.Name, o.Id);
        WCF_Giving.Back all = new WCF_Giving.Back(), part = new WCF_Giving.Back();
        all.refunded = 600;
        part.refunded = 25;
        WCF_Giving.testBack = new Map<Id, WCF_Giving.Back>{ ids.get('Ann Giver Golf Foursome') => all, ids.get('Ann Giver Donation') => part };
        System.runAs(WCF_AppTestRoles.staff('dev', new List<String>{ 'WCF_Development' })) {
            Map<String, Object> b = call('received', null);
            System.assertEquals(90, now(b.get('rows')).get('events'), 'the golf team was refunded in full');
            System.assertEquals(235, now(b.get('rows')).get('gifts'));
            System.assertEquals(625, now(b.get('notCounted')).get('refunded'));
        }
    }

    @IsTest static void takesFeesGivenBackOff() {
        if (!rts.containsKey('Service_Dog_Application_Fee')) return;
        Contact ann = [SELECT Id, AccountId FROM Contact WHERE LastName = 'Giver'];
        List<Opportunity> os = new List<Opportunity>{ won('Service_Dog_Application_Fee', 'Fee part', ann, 300, TODAY), won('Service_Dog_Application_Fee', 'Fee all', ann, 50, TODAY), won('Service_Dog_Application_Fee', 'Fee unpaid', ann, 80, TODAY) };
        insert os;
        insert new List<npe01__OppPayment__c>{ payment(os[0], 300, true), payment(os[0], -100, true), payment(os[1], 50, true), payment(os[1], -50, true), payment(os[2], 80, false) };
        System.runAs(WCF_AppTestRoles.staff('dev', new List<String>{ 'WCF_Development' })) {
            Map<String, Object> b = call('received', null);
            System.assertEquals(235, now(b.get('rows')).get('fees'), 'the first fee, and what was kept of the second');
            System.assertEquals(150, now(b.get('notCounted')).get('refunded'));
            System.assertEquals(260, now(b.get('rows')).get('gifts'), 'gifts are as before');
        }
    }
    static npe01__OppPayment__c payment(Opportunity o, Decimal amount, Boolean paid) {
        return new npe01__OppPayment__c(npe01__Opportunity__c = o.Id, npe01__Payment_Amount__c = amount, npe01__Payment_Date__c = paid ? TODAY : null, npe01__Scheduled_Date__c = TODAY, npe01__Paid__c = paid);
    }

    @IsTest static void refusesEveryoneElse() {
        System.runAs(WCF_AppTestRoles.staff('none', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, call('received', null).get('_status'));
        }
        System.runAs(WCF_AppTestRoles.staff('dev', new List<String>{ 'WCF_Development' })) {
            System.assertEquals(404, call('spending', null).get('_status'));
            System.assertEquals(404, call('received', new Map<String, String>{ 'x' => '1' }).get('_status'));
        }
    }
}
