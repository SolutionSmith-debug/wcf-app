/** Yearly giving histories (WCF_Giving, WCF_AppGiving, WCF_MemberGiving) and thank-yous (WCF_Thanks). Everyone here is made up. */
@IsTest
private class WCF_GivingTest {
    static final Date TODAY = WCF_AppApi.todayEt();
    static final Integer Y = TODAY.year();
    static Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName();

    @TestSetup
    static void people() {
        insert new List<Contact>{
            new Contact(FirstName = 'Ann', LastName = 'Giver', Email = 'ann.giver@example.org', MailingStreet = '1 Oak St\nApt 2', MailingCity = 'Jupiter', MailingState = 'FL', MailingPostalCode = '33458'),
            new Contact(FirstName = 'Bea', LastName = 'Other', Email = 'bea.other@example.org'),
            new Contact(FirstName = 'Cy', LastName = 'NoEmail'),
            new Contact(FirstName = 'Dot', LastName = 'Gone', Email = 'dot.gone@example.org', npsp__Deceased__c = true),
            new Contact(FirstName = 'Eli', LastName = 'Quiet', Email = 'eli.quiet@example.org', npsp__Do_Not_Contact__c = true),
            new Contact(FirstName = 'Flo', LastName = 'OptOut', Email = 'flo.optout@example.org', HasOptedOutOfEmail = true),
            new Contact(FirstName = 'Gus', LastName = 'Imported', Email = 'gus.imported@example.org')
        };
        Test.setCreatedDate([SELECT Id FROM Contact WHERE LastName = 'Imported'].Id, DateTime.newInstanceGmt(2026, 10, 24, 15, 0, 0));
        Account fund = new Account(Name = 'Helping Company', BillingStreet = '9 Market St', BillingCity = 'Stuart', BillingState = 'FL', BillingPostalCode = '34994');
        fund.RecordTypeId = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('Organization').getRecordTypeId();
        insert fund;
    }

    static Map<String, Contact> byLast;
    static Contact who(String last) {
        if (byLast == null) {
            byLast = new Map<String, Contact>();
            for (Contact c : [SELECT Id, LastName, AccountId FROM Contact]) byLast.put(c.LastName, c);
        }
        return byLast.get(last);
    }
    static Opportunity gift(String last, String name, Decimal amount, Date closeOn) {
        return new Opportunity(Name = name, RecordTypeId = rts.get('Donation').getRecordTypeId(), AccountId = who(last).AccountId, npsp__Primary_Contact__c = who(last).Id,
            StageName = 'Closed Won', Amount = amount, CloseDate = closeOn, npe01__Do_Not_Automatically_Create_Payment__c = true);
    }
    static npe01__OppPayment__c paid(Id opp, Decimal amount, Date onDay, Boolean isPaid) {
        return new npe01__OppPayment__c(npe01__Opportunity__c = opp, npe01__Payment_Amount__c = amount, npe01__Payment_Date__c = isPaid ? onDay : null,
            npe01__Scheduled_Date__c = onDay, npe01__Paid__c = isPaid);
    }
    static Date dayOf(Integer m, Integer d) { return Date.newInstance(Y - 1, m, d); }

    static User devUser, bossUser;
    static User dev() { if (devUser == null) devUser = WCF_AppTestRoles.staff('dev', new List<String>{ 'WCF_Development' }); return devUser; }
    static User boss() { if (bossUser == null) bossUser = WCF_AppTestRoles.staff('boss', new List<String>{ 'WCF_Development', 'WCF_Super_Admin' }); return bossUser; }

    static Map<String, Object> call(User u, String method, String path, Map<String, String> params, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/giving/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppGiving.doGet(); else WCF_AppGiving.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> mine(Map<String, String> params, String path) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfmember/v1/giving/' + path;
        req.httpMethod = 'GET';
        req.params.putAll(params);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_MemberGiving.doGet();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> m(Object x) { return (Map<String, Object>) x; }
    static List<Object> l(Object x) { return (List<Object>) x; }
    static List<Object> pluck(Object rows, String key) {
        List<Object> out = new List<Object>();
        for (Object r : l(rows)) out.add(m(r).get(key));
        return out;
    }
    static List<Decimal> amounts(Object rows) {
        List<Decimal> out = new List<Decimal>();
        for (Object a : pluck(rows, 'amount')) out.add(Decimal.valueOf(String.valueOf(a)).setScale(2));   // 100 and 100.00 don't match in a list
        return out;
    }

    // ── what counts as a gift ───────────────────────────────────────────────

    @IsTest static void onlySureGiftsAreGifts() {
        Id donation = rts.get('Donation').getRecordTypeId();
        Map<String, String> want = new Map<String, String>{
            'Ann Giver Donation 3/1/2026' => 'Gift', 'Ann Giver' => 'check', 'Golf donation foursome' => 'check', 'Ann Giver Gala Ticket' => 'check',
            'Ann Giver Donation, Fairways 2026' => 'check', 'Ann Giver Registration' => 'check'
        };
        for (String n : want.keySet()) System.assertEquals(want.get(n), WCF_Giving.whatIs(new Opportunity(Name = n), false), n);
        System.assertEquals('Gift', WCF_Giving.whatIs(new Opportunity(Name = 'Ann Giver'), true), 'came from a donation form');
        System.assertEquals('Part gift', WCF_Giving.whatIs(new Opportunity(Name = 'Ann', Giving_History__c = 'Part gift', Value_In_Return__c = 40), false));
        System.assertEquals('check', WCF_Giving.whatIs(new Opportunity(Name = 'Ann Donation', Giving_History__c = 'Part gift'), true), 'no value yet');
        System.assertEquals('check', WCF_Giving.whatIs(new Opportunity(Name = 'Ann Donation', npsp__Fair_Market_Value__c = 40), true), 'that field is for in-kind gifts');
        System.assertEquals('Not a gift', WCF_Giving.whatIs(new Opportunity(Name = 'Ann Donation', Giving_History__c = 'Not a gift'), true), 'staff say so');
        System.assertEquals('Gift', WCF_Giving.whatIs(new Opportunity(Name = 'Gala Ticket', Giving_History__c = 'Gift'), false), 'staff say so');
        // The same records sorted for totals.
        Map<String, String> sorted = new Map<String, String>{ 'Ann Giver Donation' => 'gift', 'Ann Giver' => 'unsure', 'Ann Giver Gala Ticket' => 'event', 'Golf donation foursome' => 'event' };
        for (String n : sorted.keySet()) System.assertEquals(sorted.get(n), WCF_Giving.bucketOf(new Opportunity(Name = n), false), n);
        System.assertEquals('part', WCF_Giving.bucketOf(new Opportunity(Name = 'Ann', Giving_History__c = 'Part gift', Value_In_Return__c = 40), false));
        System.assertEquals('event', WCF_Giving.bucketOf(new Opportunity(Name = 'Ann Donation', Giving_History__c = 'Not a gift'), true));
    }

    @IsTest static void countsMoneyReceivedNotPromised() {
        List<Opportunity> os = new List<Opportunity>{
            gift('Giver', 'Ann Giver Donation', 100, dayOf(3, 1)),
            gift('Giver', 'Ann Giver Donation in parts', 300, dayOf(5, 1)),
            gift('Giver', 'Ann Giver Donation unpaid', 70, dayOf(6, 1)),
            gift('Giver', 'Ann Giver Donation blank', null, dayOf(6, 2)),
            gift('Giver', 'Ann Giver Golf Team', 900, dayOf(7, 1)),
            gift('Giver', 'ZZTEST Donation', 5000, dayOf(7, 2)),
            gift('Giver', 'Ann Giver Pledge Donation', 1000, dayOf(12, 1)),
            gift('Other', 'Bea Other Donation', 25, dayOf(3, 2)),
            gift('Giver', 'Things donated', null, dayOf(8, 1))
        };
        os[6].StageName = 'Pledged';
        os[8].RecordTypeId = rts.get('InKindGift').getRecordTypeId();
        os[8].npsp__In_Kind_Description__c = '<p>Two <b>dog crates</b></p>';
        Opportunity company = new Opportunity(Name = 'Helping Company Donation', RecordTypeId = rts.get('Donation').getRecordTypeId(), AccountId = [SELECT Id FROM Account WHERE Name = 'Helping Company'].Id,
            npsp__Primary_Contact__c = who('Giver').Id, StageName = 'Closed Won', Amount = 2000, CloseDate = dayOf(4, 1), npe01__Do_Not_Automatically_Create_Payment__c = true);
        os.add(company);
        os.add(gift('Other', 'Bea Other', 40, Date.newInstance(Y - 3, 2, 1)));
        insert os;
        insert new List<npe01__OppPayment__c>{
            paid(os[1].Id, 100, dayOf(5, 1), true), paid(os[1].Id, 200, Date.newInstance(Y, 1, 1), true),
            paid(os[2].Id, 70, dayOf(6, 1), false),
            paid(os[6].Id, 250, dayOf(12, 5), true), paid(os[6].Id, 750, Date.newInstance(Y + 1, 1, 5), false)
        };

        Test.startTest();
        Map<String, Object> b = mine(new Map<String, String>{ 'contact' => who('Giver').Id }, 'mine');
        System.assertEquals(200, b.get('_status'));
        System.assertEquals((String) who('Giver').Id, b.get('contactId'));
        System.assertEquals('Ann Giver', b.get('name'));
        System.assertEquals(new List<Object>{ '1 Oak St', 'Apt 2', 'Jupiter, FL 33458' }, b.get('address'));
        System.assertEquals(new List<Object>{ String.valueOf(dayOf(3, 1)), String.valueOf(dayOf(5, 1)), String.valueOf(dayOf(8, 1)), String.valueOf(dayOf(12, 5)), String.valueOf(Date.newInstance(Y, 1, 1)) },
            pluck(b.get('gifts'), 'on'));
        System.assertEquals(new List<Decimal>{ 100.00, 100.00, 0.00, 250.00, 200.00 }, amounts(b.get('gifts')));
        Map<String, Object> goods = m(l(b.get('gifts'))[2]);
        System.assertEquals(true, goods.get('goods'));
        System.assertEquals('Two dog crates', goods.get('description'));
        String raw = JSON.serialize(b);
        for (String no : new List<String>{ 'Golf', 'ZZTEST', 'Bea', 'Helping', '2000', os[0].Id, 'campaign' }) System.assert(!raw.contains(no), no);

        System.assertEquals(400, mine(new Map<String, String>{ 'contact' => 'nope' }, 'mine').get('_status'));
        System.assertEquals(400, mine(new Map<String, String>{ 'contact' => who('Giver').Id, 'year' => '2026' }, 'mine').get('_status'));
        System.assertEquals(400, mine(new Map<String, String>{ 'contact' => company.AccountId }, 'mine').get('_status'));
        System.assertEquals(404, mine(new Map<String, String>{ 'contact' => who('Giver').Id }, 'all').get('_status'));

        // The staff side of the same year.
        Map<String, Object> d = call(dev(), 'GET', 'donors', new Map<String, String>{ 'year' => String.valueOf(Y - 1) }, null);
        Test.stopTest();
        System.assertEquals(200, d.get('_status'));
        System.assertEquals(new List<Object>{ 'Helping Company', 'Ann Giver', 'Bea Other' }, pluck(d.get('donors'), 'name'));
        System.assertEquals(450, (Decimal) Decimal.valueOf(String.valueOf(m(l(d.get('donors'))[1]).get('total'))));
        System.assertEquals(2, m(l(d.get('donors'))[1]).get('waiting'), 'the golf team and the blank amount');
        System.assertEquals(new List<Object>{ 'Bea Other', 'Ann Giver Donation blank', 'Ann Giver Golf Team' }, pluck(d.get('toCheck'), 'record'), 'every year, oldest first');
    }

    @IsTest static void takesRefundsOff() {
        List<Opportunity> os = new List<Opportunity>{
            gift('Giver', 'Ann Donation A', 100, dayOf(3, 1)), gift('Giver', 'Ann Donation B', 100, dayOf(3, 2)), gift('Giver', 'Ann Donation C', 100, dayOf(3, 3))
        };
        insert os;
        WCF_Giving.Back all = new WCF_Giving.Back(), some = new WCF_Giving.Back(), fight = new WCF_Giving.Back();
        all.refunded = 100; some.refunded = 40; fight.disputed = true;
        WCF_Giving.testBack = new Map<Id, WCF_Giving.Back>{ os[0].Id => all, os[1].Id => some, os[2].Id => fight };
        List<WCF_Giving.Line> ls = WCF_Giving.ofDonor(who('Giver').Id, AccessLevel.SYSTEM_MODE);
        System.assertEquals('refunded', ls[0].problem);
        System.assertEquals(60, ls[1].amount);
        System.assertEquals(40, ls[1].refunded);
        System.assertEquals('disputed', ls[2].problem);
        List<Object> seen = WCF_Giving.donorLines(ls);
        System.assertEquals(1, seen.size());
        System.assertEquals(60, m(seen[0]).get('amount'));
        WCF_Giving.testBack = null;
        System.assertEquals(3, WCF_Giving.donorLines(WCF_Giving.ofDonor(who('Giver').Id, AccessLevel.SYSTEM_MODE)).size(), 'reads the real tracker where there is one');
    }

    /** The donation form saved it as paid and Stripe hasn't said so (the tracker's Check Stripe): not money in hand yet. */
    @IsTest static void waitsForStripeToConfirm() {
        Opportunity sure = gift('Giver', 'Ann Donation A', 100, dayOf(3, 1)), form = gift('Giver', 'Ann Donation B', 50, dayOf(3, 2));
        sure.Stripe_Payment_Intent_ID__c = 'pi_sure'; sure.Stripe_Charge_ID__c = 'ch_sure';
        form.Stripe_Payment_Intent_ID__c = 'pi_form'; form.Stripe_Charge_ID__c = 'ch_form';
        insert new List<Opportunity>{ sure, form };
        WCF_Donation__c d = new WCF_Donation__c(Gift_Key__c = 'FA-901', Committed_On__c = System.now().addHours(-3), Amount__c = 50, Status__c = 'Check Stripe',
            Receipt_Status__c = 'Waiting', Stripe_Payment_Intent_ID__c = 'pi_form', Stripe_Charge_ID__c = 'ch_form');
        insert d;
        List<WCF_Giving.Line> ls = WCF_Giving.ofDonor(who('Giver').Id, AccessLevel.SYSTEM_MODE);
        System.assertEquals(new List<String>{ null, 'unconfirmed' }, new List<String>{ ls[0].problem, ls[1].problem });
        System.assertEquals(false, ls[1].counts());
        System.assertEquals(1, WCF_Giving.donorLines(ls).size(), 'never on the donor\'s history or yearly PDF');

        // Stripe's word settles it.
        update new WCF_Donation__c(Id = d.Id, Status__c = 'Processed', Processed_On__c = System.now(), Opportunity__c = form.Id);
        System.assertEquals(2, WCF_Giving.donorLines(WCF_Giving.ofDonor(who('Giver').Id, AccessLevel.SYSTEM_MODE)).size());
    }

    // ── staff ───────────────────────────────────────────────────────────────

    @IsTest static void staffSayWhatAPaymentWas() {
        Opportunity o = gift('Giver', 'Ann Giver', 500, dayOf(9, 1));
        insert o;
        Test.startTest();
        Map<String, Object> d = call(dev(), 'GET', 'donor', new Map<String, String>{ 'id' => who('Giver').Id }, null);
        System.assertEquals(0, l(d.get('gifts')).size(), 'waits for staff');
        System.assertEquals(new Map<String, Object>{ 'count' => 1 }, toCheck(dev()));
        System.assertEquals(true, m(l(d.get('records'))[0]).get('asks'));
        System.assertEquals('bad_value', call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Part gift' }).get('error'));
        System.assertEquals('bad_value', call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Gift', 'value' => 5 }).get('error'));
        System.assertEquals('value_too_big', call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Part gift', 'value' => 501 }).get('error'));
        System.assertEquals(400, call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Gift', 'Amount' => 9 }).get('_status'));
        System.assertEquals(400, call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => who('Giver').Id, 'what' => 'Gift' }).get('_status'));
        System.assertEquals(200, call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Part gift', 'value' => 120.5 }).get('_status'));
        System.assertEquals(new Map<String, Object>{ 'count' => 0 }, toCheck(dev()));
        Map<String, Object> line = m(l(call(dev(), 'GET', 'donor', new Map<String, String>{ 'id' => who('Giver').Id }, null).get('gifts'))[0]);
        System.assertEquals(true, line.get('part'));
        System.assertEquals(120.5, (Decimal) Decimal.valueOf(String.valueOf(line.get('value'))));
        call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Not a gift' });
        System.assertEquals(0, l(call(dev(), 'GET', 'donor', new Map<String, String>{ 'id' => who('Giver').Id }, null).get('gifts')).size());
        Test.stopTest();
    }

    static Object toCheck(User u) {
        Object out;
        System.runAs(u) { out = ((Callable) Type.forName('WCF_AppGiving').newInstance()).call('toCheck', null); }
        return out;
    }

    @IsTest static void onlyDevelopmentStaffAndOnlySuperAdminsForRules() {
        User plain = WCF_AppTestRoles.staff('plain', new List<String>{ 'WCF_App_User' });
        System.assertEquals(null, toCheck(plain));
        for (String p : new List<String>{ 'donors', 'donor', 'thanks', 'rules', 'saved' }) System.assertEquals(403, call(plain, 'GET', p, null, null).get('_status'), p);
        for (String p : new List<String>{ 'answer', 'thanks', 'add', 'rule', 'sample', 'saved', 'note' }) System.assertEquals('not_allowed', call(plain, 'POST', p, null, new Map<String, Object>()).get('error'), p);
        System.assertEquals('super_admin_only', call(dev(), 'POST', 'rule', null, new Map<String, Object>()).get('error'));
        System.assertEquals(false, call(dev(), 'GET', 'rules', null, null).get('canChange'));
        for (String y : new List<String>{ '1999', '20266', 'x' }) System.assertEquals(400, call(dev(), 'GET', 'donors', new Map<String, String>{ 'year' => y }, null).get('_status'), y);
        System.assertEquals(404, call(dev(), 'GET', 'everything', null, null).get('_status'));
        System.assertEquals(404, call(dev(), 'POST', 'everything', null, new Map<String, Object>()).get('_status'));
        System.assertEquals(400, call(dev(), 'GET', 'donor', new Map<String, String>{ 'id' => UserInfo.getUserId() }, null).get('_status'));
    }

    @IsTest static void rulesAreCheckedAndStartFromNow() {
        Map<String, Object> r = new Map<String, Object>{ 'name' => 'Coin', 'kind' => 'Gift to mail', 'when' => 'One gift', 'minimum' => 250, 'item' => 'Challenge coin', 'itemCost' => 9.5, 'message' => 'ignored', 'active' => false };
        Map<String, Object> saved = call(boss(), 'POST', 'rule', null, r);
        System.assertEquals(200, saved.get('_status'));
        Map<String, Object> one = m(l(saved.get('rules'))[0]);
        System.assertEquals('Challenge coin', one.get('item'));
        System.assertEquals(null, one.get('message'), 'only an email has a message');
        System.assertEquals(null, one.get('since'));
        r.put('id', one.get('id'));
        r.put('active', true);
        System.assertNotEquals(null, m(l(call(boss(), 'POST', 'rule', null, r).get('rules'))[0]).get('since'));
        Map<String, Map<String, Object>> bad = new Map<String, Map<String, Object>>{
            'name_missing' => new Map<String, Object>{ 'name' => ' ' }, 'item_missing' => new Map<String, Object>{ 'item' => '' }, 'bad_amount' => new Map<String, Object>{ 'minimum' => -1 },
            'message_missing' => new Map<String, Object>{ 'kind' => 'Email', 'message' => '' }, 'minimum_missing' => new Map<String, Object>{ 'when' => 'Year total', 'minimum' => 0 },
            'too_long' => new Map<String, Object>{ 'item' => 'x'.repeat(121) }, 'bad_request' => new Map<String, Object>{ 'kind' => 'Payment' }
        };
        for (String code : bad.keySet()) {
            Map<String, Object> t = r.clone();
            t.putAll(bad.get(code));
            System.assertEquals(code, call(boss(), 'POST', 'rule', null, t).get('error'));
        }
        System.assertEquals(200, call(boss(), 'POST', 'sample', null, new Map<String, Object>{ 'when' => 'One gift', 'message' => 'Hello there.' }).get('_status'));
        System.assertEquals(1, WCF_Thanks.testSent.size());
        System.assertEquals(new List<String>{ boss().Email }, WCF_Thanks.testSent[0].getToAddresses());
        WCF_Thanks.testError = 'refused';
        System.assertEquals(409, call(boss(), 'POST', 'sample', null, new Map<String, Object>{ 'when' => 'Year total', 'message' => 'Hello there.' }).get('_status'));
    }

    @IsTest static void aChangedRuleStartsFromToday() {
        WCF_Thanks_Rule__c live = new WCF_Thanks_Rule__c(Name = 'Coin', Kind__c = 'Gift to mail', When__c = 'One gift', Minimum_Amount__c = 250, Item__c = 'Challenge coin',
            Active__c = true, Active_Since__c = System.now().addDays(-20), Last_Checked__c = System.now());
        insert live;
        insert gift('Giver', 'Ann Giver Donation', 100, TODAY.addDays(-10));
        Map<String, Object> r = new Map<String, Object>{ 'id' => live.Id, 'name' => 'Coins', 'kind' => 'Gift to mail', 'when' => 'One gift', 'minimum' => 250, 'item' => 'New coin', 'itemCost' => null, 'message' => null, 'active' => true };
        System.assertEquals(200, call(boss(), 'POST', 'rule', null, r).get('_status'));
        System.assertEquals(TODAY.addDays(-20), WCF_Thanks.startOf([SELECT Active_Since__c FROM WCF_Thanks_Rule__c]), 'a new name or item changes nothing about which gifts count');
        r.put('minimum', 50);
        System.assertEquals(200, call(boss(), 'POST', 'rule', null, r).get('_status'));
        System.assertEquals(TODAY, WCF_Thanks.startOf([SELECT Active_Since__c FROM WCF_Thanks_Rule__c]), 'a new amount counts from today');
        WCF_Thanks.run();
        System.assertEquals(0, made().size(), 'the gift of ten days ago is not thanked late');
    }

    @IsTest static void onePressIsOneRule() {
        Map<String, Object> r = new Map<String, Object>{ 'name' => 'Coin', 'kind' => 'Gift to mail', 'when' => 'One gift', 'minimum' => 250, 'item' => 'Challenge coin', 'itemCost' => null, 'message' => null, 'active' => true, 'key' => '11111111-2222-4333-8444-555555555555' };
        System.assertEquals(1, l(call(boss(), 'POST', 'rule', null, r).get('rules')).size());
        System.assertEquals(1, l(call(boss(), 'POST', 'rule', null, r).get('rules')).size(), 'the answer was lost, and they pressed again');
        r.put('key', '99999999-2222-4333-8444-555555555555');
        System.assertEquals(2, l(call(boss(), 'POST', 'rule', null, r).get('rules')).size(), 'pressed again on purpose');
        r.put('key', 'short');
        System.assertEquals('bad_request', call(boss(), 'POST', 'rule', null, r).get('error'));
    }

    // ── the daily run ───────────────────────────────────────────────────────

    static WCF_Thanks_Rule__c rule(String kind, String whenIs, Decimal least, String words) {
        return new WCF_Thanks_Rule__c(Name = kind + ' ' + whenIs + ' ' + least, Kind__c = kind, When__c = whenIs, Minimum_Amount__c = least, Item__c = kind == 'Gift to mail' ? words : null,
            Message__c = kind == 'Email' ? words : null, Active__c = true, Active_Since__c = System.now().addDays(-5));
    }
    static List<WCF_Donor_Thanks__c> made() {
        return [SELECT Id, Kind__c, Status__c, Item__c, Reason__c, Problem__c, Contact__r.LastName, Account__r.Name, Opportunity__c, Done_On__c, Tracking__c, Skip_Reason__c, Done_By__c FROM WCF_Donor_Thanks__c ORDER BY Contact__r.LastName, Kind__c];
    }

    @IsTest static void emailsOnlyWhoItShould() {
        insert new List<WCF_Thanks_Rule__c>{ rule('Email', 'One gift', 0, 'You stand with our warriors.\n\nSecond <b>paragraph</b>.'), rule('Email', 'First gift', 0, 'Welcome.') };
        Opportunity web = gift('Other', 'Bea Other Donation', 25, TODAY.addDays(-1));
        web.Stripe_Payment_Intent_ID__c = 'pi_test';
        Opportunity old = gift('Other', 'Bea Other Donation old', 25, TODAY.addDays(-20));
        Opportunity leave = gift('Other', 'Bea Other Donation quiet', 25, TODAY.addDays(-1));
        leave.npsp__Acknowledgment_Status__c = 'Do Not Acknowledge';
        List<Opportunity> os = new List<Opportunity>{
            gift('Giver', 'Ann Giver Donation', 300, TODAY.addDays(-1)), gift('NoEmail', 'Cy Donation', 20, TODAY.addDays(-1)), gift('Gone', 'Dot Donation', 20, TODAY.addDays(-1)),
            gift('Quiet', 'Eli Donation', 20, TODAY.addDays(-1)), gift('OptOut', 'Flo Donation', 20, TODAY.addDays(-1)), gift('Imported', 'Gus Donation', 20, TODAY.addDays(-1)),
            gift('Giver', 'Ann Giver Gala Ticket', 400, TODAY), web, old, leave
        };
        insert os;
        Test.startTest();
        WCF_Thanks.run();
        Integer sent = WCF_Thanks.testSent.size();
        WCF_Thanks.run();
        Test.stopTest();
        System.assertEquals(1, sent, 'only Ann, and only once though two rules fit');
        System.assertEquals(1, WCF_Thanks.testSent.size(), 'a second run sends nothing');
        Messaging.SingleEmailMessage mail = WCF_Thanks.testSent[0];
        System.assertEquals(new List<String>{ 'ann.giver@example.org' }, mail.getToAddresses());
        System.assert(mail.getHtmlBody().contains('Dear Ann,') && mail.getHtmlBody().contains('Welcome.'), 'the first-gift email');
        System.assert(mail.getHtmlBody().contains('$300.00') && mail.getHtmlBody().contains('No goods or services were provided.'));
        System.assert(mail.getPlainTextBody().contains('81-4094917') && mail.getPlainTextBody().contains('CH59368'));
        Map<String, WCF_Donor_Thanks__c> got = new Map<String, WCF_Donor_Thanks__c>();
        for (WCF_Donor_Thanks__c t : made()) got.put(t.Contact__r.LastName, t);
        System.assertEquals(new Set<String>{ 'Giver', 'NoEmail', 'OptOut', 'Imported' }, got.keySet());
        System.assertEquals('Done', got.get('Giver').Status__c);
        for (String x : new List<String>{ 'NoEmail', 'OptOut', 'Imported' }) {
            System.assertEquals('Personal thank-you', got.get(x).Kind__c, x);
            System.assertEquals('To do', got.get(x).Status__c, x);
            System.assertNotEquals(null, got.get(x).Problem__c, x);
        }
        System.assertEquals(TODAY, [SELECT npsp__Acknowledgment_Date__c FROM Opportunity WHERE Id = :os[0].Id].npsp__Acknowledgment_Date__c);
        System.assertEquals(null, [SELECT npsp__Acknowledgment_Date__c FROM Opportunity WHERE Id = :os[1].Id].npsp__Acknowledgment_Date__c);
        for (WCF_Thanks_Rule__c r : [SELECT Last_Checked__c FROM WCF_Thanks_Rule__c]) System.assertNotEquals(null, r.Last_Checked__c);
        System.assert(WCF_Thanks.html('Ann', 'Second <b>paragraph</b>.', null).contains('&lt;b&gt;'), 'staff words are text, never markup');
    }

    @IsTest static void aFailedEmailIsNotCalledDone() {
        insert rule('Email', 'One gift', 0, 'Thank you.');
        insert gift('Giver', 'Ann Giver Donation', 300, TODAY);
        WCF_Thanks.testError = 'mailbox full';
        WCF_Thanks.run();
        WCF_Donor_Thanks__c t = made()[0];
        System.assertEquals('Could not send', t.Status__c);
        System.assertEquals('mailbox full', t.Problem__c);
        System.assertEquals(null, [SELECT npsp__Acknowledgment_Date__c FROM Opportunity LIMIT 1].npsp__Acknowledgment_Date__c);
    }

    @IsTest static void mailsTheRightItemOnce() {
        insert new List<WCF_Thanks_Rule__c>{ rule('Gift to mail', 'Year total', 100, 'Sticker'), rule('Gift to mail', 'Year total', 1000, 'Challenge coin'), rule('Personal thank-you', 'One gift', 500, null) };
        Opportunity company = gift('Giver', 'Helping Company Donation', 600, TODAY);
        company.AccountId = [SELECT Id FROM Account WHERE Name = 'Helping Company'].Id;
        List<Opportunity> os = new List<Opportunity>{ gift('Giver', 'Ann Donation 1', 60, TODAY), gift('Giver', 'Ann Donation 2', 60, TODAY), gift('Other', 'Bea Donation', 40, TODAY), gift('Imported', 'Gus Donation', 150, TODAY), company };
        insert os;
        Test.startTest();
        (new WCF_ThanksScheduler()).execute(null);
        List<WCF_Donor_Thanks__c> ts = made();
        List<String> items = new List<String>();
        for (WCF_Donor_Thanks__c t : ts) items.add(t.Contact__r.LastName + '/' + (t.Account__r == null ? 'self' : t.Account__r.Name) + '/' + (t.Item__c == null ? t.Kind__c : t.Item__c));
        items.sort();
        System.assertEquals(new List<String>{ 'Giver/Helping Company/Personal thank-you', 'Giver/Helping Company/Sticker', 'Giver/self/Sticker', 'Imported/self/Sticker' }, items);
        for (WCF_Donor_Thanks__c t : ts) System.assertEquals(t.Contact__r.LastName == 'Imported', t.Problem__c != null, 'staff are told to check first');

        // Later that year Ann passes the higher amount: the coin goes out too, and the sticker doesn't go twice.
        insert gift('Giver', 'Ann Donation 3', 950, TODAY);
        WCF_Thanks.run();
        Test.stopTest();
        Integer coins = 0, stickers = 0;
        for (WCF_Donor_Thanks__c t : made()) if (t.Account__r == null && t.Contact__r.LastName == 'Giver') { if (t.Item__c == 'Challenge coin') coins++; if (t.Item__c == 'Sticker') stickers++; }
        System.assertEquals(1, coins);
        System.assertEquals(1, stickers);
    }

    @IsTest static void nothingHappensWhileTheRulesAreOff() {
        WCF_Thanks_Rule__c r = rule('Email', 'One gift', 0, 'Thank you.');
        r.Active__c = false;
        insert r;
        insert gift('Giver', 'Ann Giver Donation', 300, TODAY);
        System.assertEquals(0, WCF_Thanks.run());
        System.assertEquals(0, made().size());
        System.assertEquals(0, WCF_Thanks.testSent.size());
    }

    static Map<String, Object> letter(Id donor, Id thanks, String key) {
        return new Map<String, Object>{ 'donor' => donor, 'thanks' => thanks, 'subject' => 'Your crates arrived', 'message' => 'They are <b>perfect</b>.\n\nThank you.', 'key' => key };
    }

    @IsTest static void staffWriteToOneDonor() {
        List<Opportunity> os = new List<Opportunity>();
        for (String last : new List<String>{ 'Giver', 'NoEmail', 'Gone', 'Quiet', 'OptOut', 'Imported' }) os.add(gift(last, last + ' Donation', 50, TODAY));
        os.add(gift('Other', 'Bea Other Gala Ticket', 50, TODAY));
        insert os;
        Test.startTest();
        Map<String, String> want = new Map<String, String>{ 'NoEmail' => 'no_email', 'Gone' => 'do_not_contact', 'Quiet' => 'do_not_contact', 'OptOut' => 'opted_out', 'Imported' => 'imported', 'Other' => 'no_gift' };
        for (String last : want.keySet()) System.assertEquals(want.get(last), call(dev(), 'POST', 'note', null, letter(who(last).Id, null, null)).get('error'), last);
        System.assertEquals('no_contact', call(dev(), 'POST', 'note', null, letter([SELECT Id FROM Account WHERE Name = 'Helping Company'].Id, null, null)).get('error'));
        System.assertEquals(0, WCF_Thanks.testSent.size());
        // It didn't go: nothing says it did, and the same press can be made again.
        String key = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
        WCF_Thanks.testError = 'mailbox full';
        System.assertEquals('not_sent', call(dev(), 'POST', 'note', null, letter(who('Giver').Id, null, key)).get('error'));
        System.assertEquals(0, made().size());
        WCF_Thanks.testError = null;
        Map<String, Object> b = call(dev(), 'POST', 'note', null, letter(who('Giver').Id, null, key));
        System.assertEquals(200, b.get('_status'));
        System.assertEquals('Your crates arrived', m(l(b.get('settled'))[0]).get('subject'));
        System.assertEquals(200, call(dev(), 'POST', 'note', null, letter(who('Giver').Id, null, key)).get('_status'));
        Test.stopTest();
        System.assertEquals(1, WCF_Thanks.testSent.size(), 'the same press never sends twice');
        System.assertEquals(1, made().size());
        Messaging.SingleEmailMessage mail = WCF_Thanks.testSent[0];
        System.assertEquals(new List<String>{ 'ann.giver@example.org' }, mail.getToAddresses());
        System.assertEquals('Your crates arrived', mail.getSubject());
        System.assert(mail.getHtmlBody().contains('Dear Ann,') && mail.getHtmlBody().contains('&lt;b&gt;perfect'), 'their words are text, never markup');
        for (String no : new List<String>{ '81-4094917', '$50.00' }) System.assert(!mail.getHtmlBody().contains(no) && !mail.getPlainTextBody().contains(no), 'never a second receipt: ' + no);
        System.assertEquals('They are <b>perfect</b>.\n\nThank you.', [SELECT Message__c FROM WCF_Donor_Thanks__c].Message__c);
    }

    @IsTest static void writingSettlesTheLineOnTheList() {
        Opportunity o = gift('Giver', 'Ann Giver Donation', 600, TODAY);
        insert o;
        insert rule('Personal thank-you', 'One gift', 500, null);
        WCF_Thanks.run();
        Id tid = made()[0].Id;
        Test.startTest();
        Map<String, Object> row = m(l(call(dev(), 'GET', 'thanks', null, null).get('toDo'))[0]);
        System.assertEquals('Ann', row.get('firstName'));
        System.assertEquals(null, row.get('cantEmail'));
        System.assertEquals('bad_request', call(dev(), 'POST', 'note', null, letter(who('Other').Id, tid, null)).get('error'), 'someone else\'s line');
        System.assertEquals(200, call(dev(), 'POST', 'note', null, letter(who('Giver').Id, tid, null)).get('_status'));
        System.assertEquals('bad_state', call(dev(), 'POST', 'note', null, letter(who('Giver').Id, tid, null)).get('error'), 'already sent');
        System.assertEquals(409, call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'undo' }).get('_status'), 'an email can\'t be taken back');
        Test.stopTest();
        System.assertEquals(1, WCF_Thanks.testSent.size());
        System.assertEquals(1, made().size());
        System.assertEquals(TODAY, [SELECT npsp__Acknowledgment_Date__c FROM Opportunity WHERE Id = :o.Id].npsp__Acknowledgment_Date__c);
    }

    @IsTest static void staffFindADonorAsTheyType() {
        update new Contact(Id = who('Giver').Id, Phone = '(561) 555-0142');
        Id fund = [SELECT Id FROM Account WHERE Name = 'Helping Company'].Id;
        Opportunity company = gift('Quiet', 'Helping Company Donation', 900, dayOf(6, 1));
        company.AccountId = fund;
        insert new List<Opportunity>{ gift('Giver', 'Ann Giver Donation', 100, dayOf(3, 1)), gift('Giver', 'Ann Giver Donation', 250, dayOf(5, 1)),
            gift('Other', 'Bea Other Gala Ticket', 50, dayOf(4, 1)), company };
        Test.startTest();
        Map<String, Object> ann = m(l(found('giv'))[0]);
        System.assertEquals(new List<Object>{ (String) who('Giver').Id, 'Ann Giver', false, 'Jupiter, FL', 'name', null }, some(ann, 'id,name,org,place,by,cantEmail'));
        System.assertEquals(250, Decimal.valueOf(String.valueOf(m(ann.get('last')).get('amount'))), 'the newest');
        System.assertEquals(String.valueOf(dayOf(5, 1)), m(ann.get('last')).get('on'));
        System.assertEquals(new List<Object>{ 'Ann Giver' }, pluck(found('g ann'), 'name'), 'words in any order');
        System.assertEquals(new List<Object>{ 'email' }, pluck(found('ann.g'), 'by'));
        Map<String, Object> bea = m(l(found('b'))[0]);
        System.assertEquals(new List<Object>{ 'Bea Other', null, 1, 'no_gift' }, some(bea, 'name,last,waiting,cantEmail'), 'a ticket nobody has sorted');
        // A company's gift is the company's, never the person's who sent it.
        System.assertEquals(new List<Object>{ 'Helping Company', true, 'Stuart, FL', 'no_contact' }, some(m(l(found('comp'))[0]), 'name,org,place,cantEmail'));
        for (String none : new List<String>{ 'eli', 'iver', 'household', 'dot', 'nobody' }) System.assertEquals(0, l(found(none)).size(), none);
        for (String no : new List<String>{ '', ' .-', '%' }) System.assertEquals('bad_request', call(dev(), 'POST', 'find', null, new Map<String, Object>{ 'q' => no }).get('error'), no);
        Boolean phones;
        System.runAs(dev()) { phones = Schema.SObjectType.Contact.fields.Phone.isAccessible(); }
        for (String n : new List<String>{ '561', '555-01', '0142', '+1 561' }) System.assertEquals(phones ? 1 : 0, l(found(n)).size(), n);
        System.assertEquals(0, l(found('42')).size(), 'never the middle of a number');
        Test.stopTest();
    }
    static Object found(String q) {
        Map<String, Object> b = call(dev(), 'POST', 'find', null, new Map<String, Object>{ 'q' => q });
        System.assertEquals(200, b.get('_status'), q);
        return b.get('people');
    }
    static List<Object> some(Map<String, Object> row, String keys) {
        List<Object> out = new List<Object>();
        for (String k : keys.split(',')) out.add(row.get(k));
        return out;
    }

    @IsTest static void anEmailNamesTheGiftAsSalesforceHasIt() {
        Opportunity dinner = gift('Giver', 'Ann Giver Dinner', 500, dayOf(4, 1)), gone = gift('Giver', 'Ann Giver Donation', 70, dayOf(2, 1)), hers = gift('Other', 'Bea Other Donation', 80, dayOf(2, 1));
        dinner.Giving_History__c = 'Part gift';
        dinner.Value_In_Return__c = 120.5;
        gone.npsp__Acknowledgment_Status__c = 'Do Not Acknowledge';
        insert new List<Opportunity>{ dinner, gift('Giver', 'Ann Giver Donation', 100, dayOf(3, 1)), gone, hers };
        Test.startTest();
        Map<String, String> ann = new Map<String, String>{ 'id' => who('Giver').Id };
        List<Object> gifts = l(call(dev(), 'GET', 'donor', ann, null).get('thankable'));
        System.assertEquals(new List<Decimal>{ 379.50, 100.00 }, amounts(gifts), 'newest first, and never one marked Do Not Acknowledge');
        System.assertEquals('Thank you for your payment of $500.00, which included a gift of $379.50, on April 1, ' + (Y - 1) + '.', m(gifts[0]).get('says'));
        String says = (String) m(gifts[1]).get('says');
        System.assertEquals('Thank you for your gift of $100.00 on March 1, ' + (Y - 1) + '.', says);
        Map<String, Object> w = letter(who('Giver').Id, null, 'aaaaaaaa-bbbb-cccc-dddd-111111111111');
        w.put('gift', m(gifts[1]).get('id'));
        System.assertEquals('bad_request', call(dev(), 'POST', 'note', null, w).get('error'), 'a gift without its sentence');
        w.put('says', says.replace('$100.00', '$900.00'));
        System.assertEquals('gift_changed', call(dev(), 'POST', 'note', null, w).get('error'), 'an amount Salesforce wouldn\'t say');
        Map<String, Object> other = w.clone();
        other.putAll(new Map<String, Object>{ 'gift' => hers.Id, 'says' => 'Thank you for your gift of $80.00 on February 1, ' + (Y - 1) + '.' });
        Map<String, Object> no = call(dev(), 'POST', 'note', null, other);
        System.assertEquals(new List<Object>{ 409, 'gift_changed' }, some(no, '_status,error'), 'someone else\'s gift');
        System.assertEquals(0, made().size());
        w.put('says', says);
        System.assertEquals(200, call(dev(), 'POST', 'note', null, w).get('_status'));
        System.assertEquals(200, call(dev(), 'POST', 'note', null, w).get('_status'));
        System.assertEquals(1, WCF_Thanks.testSent.size(), 'the same press never sends twice');
        // The sample is the same email, to the person asking.
        System.assertEquals(200, call(dev(), 'POST', 'sample', null, new Map<String, Object>{ 'donor' => who('Giver').Id, 'gift' => w.get('gift'), 'says' => says, 'subject' => 'Hi', 'message' => 'Hi.' }).get('_status'));
        gifts = l(call(dev(), 'GET', 'donor', ann, null).get('thankable'));
        Test.stopTest();
        System.assertEquals(new List<Object>{ null, String.valueOf(TODAY) }, pluck(gifts, 'thankedOn'));
        for (Messaging.SingleEmailMessage mail : WCF_Thanks.testSent) for (String body : new List<String>{ mail.getHtmlBody(), mail.getPlainTextBody() }) {
            System.assert(body.contains(says) && body.contains(WCF_Thanks.NOT_A_RECEIPT), body);
            System.assert(!body.contains('81-4094917'), 'never a second receipt');
        }
        System.assertEquals(dev().Email, WCF_Thanks.testSent[1].getToAddresses()[0]);
        WCF_Donor_Thanks__c row = [SELECT Opportunity__c, Reason__c, Message__c FROM WCF_Donor_Thanks__c];
        System.assertEquals((String) w.get('gift'), (String) row.Opportunity__c);
        System.assertEquals('Gift of $100.00, March 1, ' + (Y - 1), row.Reason__c);
        System.assertEquals(w.get('message'), row.Message__c, 'their own words only');
    }

    @IsTest static void anEmailAboutAGiftSettlesTheLineThatWaitsForIt() {
        insert gift('Giver', 'Ann Giver Donation', 600, TODAY);
        insert rule('Personal thank-you', 'One gift', 500, null);
        insert rule('Personal thank-you', 'Year total', 500, null);
        WCF_Thanks.run();
        System.assertEquals(2, made().size());
        Test.startTest();
        Map<String, Object> g = m(l(call(dev(), 'GET', 'donor', new Map<String, String>{ 'id' => who('Giver').Id }, null).get('thankable'))[0]);
        Set<Object> about = new Set<Object>(pluck(call(dev(), 'GET', 'thanks', null, null).get('toDo'), 'giftId'));
        System.assertEquals(new Set<Object>{ null, g.get('id') }, about, 'a year\'s total isn\'t about one gift');
        Map<String, Object> w = letter(who('Giver').Id, null, null);
        w.putAll(new Map<String, Object>{ 'gift' => g.get('id'), 'says' => g.get('says') });
        Map<String, Object> b = call(dev(), 'POST', 'note', null, w);
        Test.stopTest();
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(new List<Object>{ null }, pluck(b.get('toDo'), 'giftId'), 'the year\'s total still waits');
        System.assertEquals(1, l(b.get('settled')).size());
        System.assertEquals(2, made().size(), 'the line is settled, not added to');
    }

    @IsTest static void staffKeepTheirOwnThankYous() {
        Map<String, Object> w = new Map<String, Object>{ 'name' => 'Dog gear', 'subject' => 'Your gift', 'message' => 'It fits.', 'key' => 'aaaaaaaa-bbbb-cccc-dddd-ffffffffffff' };
        Test.startTest();
        call(dev(), 'POST', 'saved', null, w);
        Map<String, Object> b = call(dev(), 'POST', 'saved', null, w);
        System.assertEquals(200, b.get('_status'));
        System.assertEquals(1, l(b.get('saved')).size(), 'one press, one record');
        Object id = m(l(b.get('saved'))[0]).get('id');
        w = new Map<String, Object>{ 'id' => id, 'name' => 'Dog gear', 'subject' => 'Your crates', 'message' => 'They fit.' };
        System.assertEquals(new List<Object>{ 'Your crates' }, pluck(call(dev(), 'POST', 'saved', null, w).get('saved'), 'subject'));
        for (String k : new List<String>{ 'name', 'subject', 'message' }) {
            Map<String, Object> t = w.clone();
            t.put(k, ' ');
            System.assertEquals(k + '_missing', call(dev(), 'POST', 'saved', null, t).get('error'));
        }
        System.assertEquals(0, l(call(dev(), 'POST', 'saved', null, new Map<String, Object>{ 'id' => id, 'removed' => true }).get('saved')).size());
        System.assertEquals(1, l(call(dev(), 'POST', 'saved', null, new Map<String, Object>{ 'id' => id, 'removed' => false }).get('saved')).size());
        // A rule's own subject, and the usual one when it has none.
        insert rule('Email', 'One gift', 0, 'Thank you.');
        update new WCF_Thanks_Rule__c(Id = [SELECT Id FROM WCF_Thanks_Rule__c].Id, Subject__c = 'You did that');
        insert gift('Giver', 'Ann Giver Donation', 20, TODAY);
        WCF_Thanks.run();
        Test.stopTest();
        System.assertEquals('You did that', WCF_Thanks.testSent[0].getSubject());
        System.assertEquals(200, call(dev(), 'POST', 'sample', null, new Map<String, Object>{ 'subject' => '', 'message' => 'Hi.' }).get('_status'));
        System.assertEquals(WCF_Thanks.USUAL_SUBJECT, WCF_Thanks.testSent[1].getSubject());
        System.assertEquals(new List<String>{ dev().Email }, WCF_Thanks.testSent[1].getToAddresses());
    }

    /** A list too long for one answer still says how many there are, and keeps what has waited longest. */
    @IsTest static void longListsSayHowManyThereAre() {
        insert new List<Opportunity>{ gift('Giver', 'Ann Giver', 10, dayOf(3, 1)), gift('Other', 'Bea Other', 20, dayOf(3, 2)), gift('NoEmail', 'Cy NoEmail', 30, dayOf(3, 3)) };
        List<WCF_Donor_Thanks__c> ts = new List<WCF_Donor_Thanks__c>();
        for (Integer i = 0; i < 3; i++) ts.add(new WCF_Donor_Thanks__c(Contact__c = who('Giver').Id, Kind__c = 'Gift to mail', Item__c = 'Item ' + i, Status__c = 'To do'));
        ts.add(new WCF_Donor_Thanks__c(Contact__c = who('Other').Id, Kind__c = 'Personal thank-you', Status__c = 'To do'));
        for (Integer i = 0; i < 3; i++) ts.add(new WCF_Donor_Thanks__c(Contact__c = who('Other').Id, Kind__c = 'Personal thank-you', Status__c = 'Done', Done_On__c = TODAY.addDays(-i)));
        insert ts;
        // The three to mail came first; the settled ones are the newest records.
        for (Integer i = 0; i < 4; i++) Test.setCreatedDate(ts[i].Id, System.now().addDays(-20 + i));
        User u = dev();
        WCF_AppGiving.MAX_ROWS = 2;
        Test.startTest();
        Map<String, Object> d = call(u, 'GET', 'donors', new Map<String, String>{ 'year' => String.valueOf(Y - 1) }, null);
        System.assertEquals(new List<Object>{ 'Ann Giver', 'Bea Other' }, pluck(d.get('toCheck'), 'record'), 'oldest first');
        System.assertEquals(3, d.get('toCheckCount'));
        System.assertEquals(2, l(d.get('donors')).size());
        System.assertEquals(3, d.get('donorCount'));
        System.assertEquals(false, d.get('truncated'), 'Salesforce read everything: only the page is short');
        Map<String, Object> t = call(u, 'GET', 'thanks', null, null);
        System.assertEquals(new List<Object>{ 'Item 1', 'Item 0' }, pluck(t.get('toDo'), 'item'), 'what waited longest, never pushed out by newer or settled ones');
        System.assertEquals(3, t.get('mailCount'));
        System.assertEquals(1, t.get('ownCount'));
        System.assertEquals(new List<Object>{ String.valueOf(TODAY), String.valueOf(TODAY.addDays(-1)) }, pluck(t.get('settled'), 'doneOn'));
        System.assertEquals(3, t.get('settledCount'));
        WCF_AppGiving.MAX_ROWS = 500;
        t = call(u, 'GET', 'thanks', null, null);
        Test.stopTest();
        System.assertEquals(new List<Object>{ 4, 3, 1, 3 }, new List<Object>{ l(t.get('toDo')).size(), t.get('mailCount'), t.get('ownCount'), t.get('settledCount') });
    }

    @IsTest static void onePressIsOneThankYou() {
        Map<String, Object> b = new Map<String, Object>{ 'donor' => who('Giver').Id, 'kind' => 'Gift to mail', 'item' => 'Framed photo', 'key' => '11111111-2222-4333-8444-555555555555' };
        Object first = call(dev(), 'POST', 'add', null, b).get('id');
        System.assertNotEquals(null, first);
        System.assertEquals(first, call(dev(), 'POST', 'add', null, b).get('id'), 'the answer was lost, and they pressed again');
        System.assertEquals(1, made().size());
        System.assertNotEquals(first, call(boss(), 'POST', 'add', null, b).get('id'), 'another person with the same key never meets it');
        b.put('key', '99999999-2222-4333-8444-555555555555');
        System.assertNotEquals(first, call(dev(), 'POST', 'add', null, b).get('id'), 'pressed again on purpose');
        System.assertEquals(3, made().size());
        for (Object x : l(call(dev(), 'GET', 'thanks', null, null).get('toDo'))) System.assertEquals(true, m(x).get('byHand'));
        b.put('key', 'short');
        System.assertEquals('bad_request', call(dev(), 'POST', 'add', null, b).get('error'));
    }

    @IsTest static void undoingDoneTakesTheDateOffTheGift() {
        List<Opportunity> os = new List<Opportunity>{ gift('Giver', 'Ann Giver Donation', 300, TODAY), gift('Other', 'Bea Other Donation', 300, TODAY), gift('NoEmail', 'Cy NoEmail Donation', 300, TODAY), gift('OptOut', 'Flo OptOut Donation', 300, TODAY) };
        os[1].npsp__Acknowledgment_Status__c = 'Acknowledged';
        os[1].npsp__Acknowledgment_Date__c = TODAY.addDays(-3);
        os[3].Stripe_Payment_Intent_ID__c = 'pi_madeup1';
        insert os;
        List<WCF_Donor_Thanks__c> ts = new List<WCF_Donor_Thanks__c>();
        for (Integer i : new List<Integer>{ 0, 1, 2, 2, 3 }) ts.add(new WCF_Donor_Thanks__c(Contact__c = os[i].npsp__Primary_Contact__c, Opportunity__c = os[i].Id, Kind__c = 'Personal thank-you', Status__c = 'To do'));
        insert ts;
        Test.startTest();
        for (WCF_Donor_Thanks__c t : ts) call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => t.Id, 'step' => 'done' });
        for (Integer i : new List<Integer>{ 0, 1, 2, 4 }) System.assertEquals(200, call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => ts[i].Id, 'step' => 'undo' }).get('_status'));
        Test.stopTest();
        Map<Id, Opportunity> now = new Map<Id, Opportunity>([SELECT Id, npsp__Acknowledgment_Status__c, npsp__Acknowledgment_Date__c FROM Opportunity]);
        System.assertEquals(null, now.get(os[0].Id).npsp__Acknowledgment_Date__c, 'nobody has thanked them after all');
        System.assertEquals('To Be Acknowledged', now.get(os[0].Id).npsp__Acknowledgment_Status__c);
        System.assertEquals(TODAY.addDays(-3), now.get(os[1].Id).npsp__Acknowledgment_Date__c, 'thanked before this');
        System.assertEquals(TODAY, now.get(os[2].Id).npsp__Acknowledgment_Date__c, 'another thank-you for it is still done');
        System.assertEquals(TODAY, now.get(os[3].Id).npsp__Acknowledgment_Date__c, 'its website receipt says thank you');
    }

    @IsTest static void staffWorkTheList() {
        Opportunity o = gift('Giver', 'Ann Giver Donation', 300, TODAY);
        insert o;
        insert rule('Gift to mail', 'One gift', 100, 'Challenge coin');
        WCF_Thanks.run();
        Id tid = made()[0].Id;
        Test.startTest();
        Map<String, Object> b = call(dev(), 'GET', 'thanks', null, null);
        Map<String, Object> row = m(l(b.get('toDo'))[0]);
        System.assertEquals(new List<Object>{ '1 Oak St', 'Apt 2', 'Jupiter, FL 33458' }, row.get('address'));
        System.assertEquals(false, row.get('warning'));
        System.assertEquals('bad_reason', call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'skip', 'reason' => 'Because' }).get('error'));
        System.assertEquals(409, call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'undo' }).get('_status'));
        b = call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'done', 'tracking' => '9400 1000' });
        System.assertEquals(200, b.get('_status'));
        System.assertEquals('9400 1000', m(l(b.get('settled'))[0]).get('tracking'));
        System.assertEquals(TODAY, [SELECT npsp__Acknowledgment_Date__c FROM Opportunity WHERE Id = :o.Id].npsp__Acknowledgment_Date__c);
        System.assertEquals(409, call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'done' }).get('_status'), 'already done');
        System.assertEquals(1, l(call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'undo' }).get('toDo')).size());
        System.assertEquals(200, call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'skip', 'reason' => 'No address' }).get('_status'));
        System.assertEquals('item_missing', call(dev(), 'POST', 'add', null, new Map<String, Object>{ 'donor' => who('Other').Id, 'kind' => 'Gift to mail' }).get('error'));
        System.assertEquals(400, call(dev(), 'POST', 'add', null, new Map<String, Object>{ 'donor' => who('Other').Id, 'kind' => 'Email' }).get('_status'), 'staff never send the automatic email by hand');
        System.assertEquals(200, call(dev(), 'POST', 'add', null, new Map<String, Object>{ 'donor' => who('Other').Id, 'kind' => 'Gift to mail', 'item' => 'Framed photo' }).get('_status'));
        // The gift is taken back after its thank-you was made: the list says so.
        call(dev(), 'POST', 'thanks', null, new Map<String, Object>{ 'id' => tid, 'step' => 'undo' });
        call(dev(), 'POST', 'answer', null, new Map<String, Object>{ 'id' => o.Id, 'what' => 'Not a gift' });
        Map<String, Object> warned = new Map<String, Object>();
        for (Object x : l(call(dev(), 'GET', 'thanks', null, null).get('toDo'))) warned.put((String) m(x).get('donor'), m(x).get('warning'));
        Test.stopTest();
        System.assertEquals(new Map<String, Object>{ 'Ann Giver' => true, 'Bea Other' => false }, warned);
    }
}
