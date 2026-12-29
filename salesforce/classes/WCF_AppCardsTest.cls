/** Card statements in the app's Finances (WCF_AppCards): who may see them, saving, paying, and when a card needs someone. All made up. */
@IsTest
private class WCF_AppCardsTest {
    static Integer pressed = 0;
    static User holder(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Spending_Admin' }); }
    static String key() { return 'zztest-card-statement-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static String day(Integer n) { return String.valueOf(WCF_AppApi.todayEt().addDays(n)); }

    static Map<String, Object> call(User u, String method, String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/cards/' + path;
        req.httpMethod = method;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppCards.doGet(); else WCF_AppCards.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(String cardEnd, Integer closed, Decimal balance, Integer due) {
        return new Map<String, Object>{ 'id' => null, 'card' => 'ZZ Card', 'end' => cardEnd, 'closing' => day(closed), 'previous' => 100, 'credits' => 100, 'charges' => 40.25, 'fees' => 0, 'interest' => 1.5, 'balance' => balance,
            'minimum' => 35, 'due' => due == null ? null : day(due), 'last' => false, 'seen' => null, 'key' => key() };
    }
    static List<Object> rows(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (List<Object>) d.get('statements');
    }
    static Map<String, Object> first(Map<String, Object> d) { return (Map<String, Object>) rows(d)[0]; }
    static List<Object> waiting(User u) {
        List<Object> out;
        System.runAs(u) { out = WCF_AppCards.waiting(); }
        return out;
    }

    @IsTest static void onlyTheSpendingRole() {
        User h = holder('cardhold'), plain = WCF_AppTestRoles.staff('cardplain', new List<String>{ WCF_AppTestRoles.APP });
        first(call(h, 'POST', 'save', form('0001', -5, 41.75, 9)));
        Test.startTest();
        System.assertEquals(403, call(plain, 'GET', 'list', null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'save', form('0002', -5, 41.75, 9)).get('_status'));
        System.assertEquals(null, waiting(plain), 'nothing says that the list exists');
        System.assertEquals(1, waiting(h).size());
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Card_Statement__c]);
    }

    @IsTest static void aStatementIsOneRecord() {
        User h = holder('cardone');
        Map<String, Object> f = form('0001', -5, 41.75, 20), s = first(call(h, 'POST', 'save', f));
        System.assertEquals(new List<Object>{ 'ZZ Card', '0001', day(-5), 41.75, day(20), null }, new List<Object>{ s.get('card'), s.get('end'), s.get('closing'), s.get('balance'), s.get('due'), s.get('remind') });
        System.assertEquals(1, rows(call(h, 'POST', 'save', f)).size(), 'the same press again adds nothing');
        System.assertEquals('exists', call(h, 'POST', 'save', form('0001', -5, 50, 20)).get('error'));
        System.assertEquals(2, rows(call(h, 'POST', 'save', form('0002', -5, 50, 20))).size(), 'another card may close the same day');

        Map<String, Object> change = form('0001', -5, 60.10, 21);
        change.put('id', s.get('id'));
        change.put('seen', '2020-01-01T00:00:00.000Z');
        System.assertEquals('changed', call(h, 'POST', 'save', change).get('error'), 'never over a change they have not seen');
        change.put('seen', s.get('changedOn'));
        System.assertEquals(200, call(h, 'POST', 'save', change).get('_status'));
        System.assertEquals(60.10, [SELECT New_Balance__c FROM WCF_Card_Statement__c WHERE Id = :(Id) s.get('id')].New_Balance__c);
        change.put('end', '0002');
        change.put('seen', first(call(h, 'GET', 'list', null)).get('changedOn'));
        System.assertEquals('exists', call(h, 'POST', 'save', change).get('error'), 'nor onto another statement');
    }

    @IsTest static void payingIsRecordedAndTakenBack() {
        User h = holder('cardpay');
        Map<String, Object> s = first(call(h, 'POST', 'save', form('0001', -20, 41.75, 5)));
        System.assertEquals('pay', s.get('remind'));
        Map<String, Object> p = new Map<String, Object>{ 'id' => s.get('id'), 'on' => day(1), 'amount' => 41.75, 'seen' => s.get('changedOn') };
        System.assertEquals('bad_date', call(h, 'POST', 'paid', p).get('error'), 'not before it happened');
        p.put('on', day(-1));
        s = first(call(h, 'POST', 'paid', p));
        System.assertEquals(new List<Object>{ day(-1), 41.75, null }, new List<Object>{ s.get('paidOn'), s.get('paid'), s.get('remind') });
        s = first(call(h, 'POST', 'paid', new Map<String, Object>{ 'id' => s.get('id'), 'on' => null, 'amount' => null, 'seen' => s.get('changedOn') }));
        System.assertEquals('pay', s.get('remind'));
        System.assertEquals(400, call(h, 'POST', 'paid', new Map<String, Object>{ 'id' => s.get('id'), 'on' => day(-1), 'amount' => null, 'seen' => s.get('changedOn') }).get('_status'));
        System.assertEquals(0, rows(call(h, 'POST', 'remove', new Map<String, Object>{ 'id' => s.get('id'), 'seen' => s.get('changedOn') })).size());
    }

    static String reminds(Integer closed, Decimal balance, Integer due, Integer paid, Boolean last) {
        Date today = WCF_AppApi.todayEt();
        return WCF_AppCards.remind(new WCF_Card_Statement__c(Closing_Date__c = today.addDays(closed), New_Balance__c = balance, Due_On__c = due == null ? null : today.addDays(due),
            Paid_On__c = paid == null ? null : today.addDays(paid), Last_One__c = last));
    }
    @IsTest static void remindsToPayAndToAddTheNextOne() {
        System.assertEquals(null, reminds(-5, 10, 11, null, false));
        System.assertEquals('pay', reminds(-5, 10, 10, null, false));
        System.assertEquals('pay', reminds(-60, 10, -35, null, false), 'late until someone settles it');
        System.assertEquals(null, reminds(-20, 10, 5, -1, false));
        System.assertEquals(null, reminds(-20, 0, null, null, false), 'nothing is owed');
        System.assertEquals('add', reminds(-35, 10, -10, -12, false), 'the next one should be there');
        System.assertEquals('add', reminds(-35, -3, null, null, false));
        System.assertEquals(null, reminds(-28, 10, -3, -4, false));
        System.assertEquals(null, reminds(-90, 10, -65, -66, true), 'the card is closed');
    }

    @IsTest static void onlyTheNewestStatementOfACardWaits() {
        User h = holder('cardwait');
        call(h, 'POST', 'save', form('0001', -40, 41.75, -15));
        call(h, 'POST', 'save', form('0001', -10, 41.75, 8));
        call(h, 'POST', 'save', form('0002', -10, 41.75, 30));
        List<Object> all = waiting(h);
        System.assertEquals(1, all.size());
        Map<String, Object> r = (Map<String, Object>) all[0];
        System.assertEquals(new Set<String>{ 'id', 'card', 'end', 'why', 'due', 'since' }, r.keySet(), 'never an amount');
        System.assertEquals(new List<Object>{ '0001', 'pay', day(8) }, new List<Object>{ r.get('end'), r.get('why'), r.get('due') });
    }

    @IsTest static void refusesWhatIsNotTheForms() {
        User h = holder('cardodd');
        List<List<Object>> bad = new List<List<Object>>{
            new List<Object>{ 'number', '378200000000000', 'bad_request' }, new List<Object>{ 'end', '10001', 'bad_request' }, new List<Object>{ 'card', ' ', 'bad_request' }, new List<Object>{ 'balance', null, 'bad_request' },
            new List<Object>{ 'balance', '41.75', 'bad_amount' }, new List<Object>{ 'fees', -1, 'bad_amount' }, new List<Object>{ 'interest', 1.005, 'bad_amount' }, new List<Object>{ 'closing', day(1), 'bad_date' },
            new List<Object>{ 'closing', '2026-02-30', 'bad_date' }, new List<Object>{ 'due', day(-6), 'bad_due' }, new List<Object>{ 'due', day(80), 'bad_due' }, new List<Object>{ 'due', null, 'no_due' } };
        for (List<Object> b : bad) {
            Map<String, Object> f = form('0001', -5, 41.75, 20);
            f.put((String) b[0], b[1]);
            System.assertEquals(b[2], call(h, 'POST', 'save', f).get('error'), JSON.serialize(b));
        }
        System.assertEquals(404, call(h, 'POST', 'pay', new Map<String, Object>()).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Card_Statement__c]);
    }
}
