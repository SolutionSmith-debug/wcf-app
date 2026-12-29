/** Instructor invoices (WCF_AppInvoices): who may see them, what doesn't agree with the class records and the rates, and what is refused. All made up. */
@IsTest
private class WCF_AppInvoicesTest {
    static Integer pressed = 0;
    static User holder(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Spending_Admin' }); }
    static String key() { return 'zztest-class-invoice-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static String day(Integer n) { return String.valueOf(WCF_AppApi.todayEt().addDays(n)); }

    /** Week 1 was 31 days ago and was held, Week 2 was cut short, Week 3 was cancelled, and Week 4 has a record nobody has checked. Week 5 has none. */
    @TestSetup static void data() {
        Date first = WCF_AppApi.todayEt().addDays(-31);
        Cohort__c c = new Cohort__c(Name = 'ZZTEST Invoices', Status__c = 'Active', Start_Date__c = first, Session_Start_Time__c = Time.newInstance(19, 0, 0, 0), Session_Length_Minutes__c = 90, Session_1_Date__c = first, Session_2_Date__c = first.addDays(7),
            Session_3_Date__c = first.addDays(14), Session_4_Date__c = first.addDays(21), Session_5_Date__c = first.addDays(28), Session_6_Date__c = first.addDays(35), Session_7_Date__c = first.addDays(42));
        insert c;
        List<WCF_Class_Record__c> rs = new List<WCF_Class_Record__c>();
        for (Integer w = 1; w <= 4; w++) rs.add(new WCF_Class_Record__c(Cohort__c = c.Id, Week__c = w, Again__c = 0, Class_Code__c = 'ZZ', Code_Key__c = w == 1 ? 'ZZ' : null, Session_Id__c = 'ZZ-W0' + w, Planned_On__c = first.addDays(7 * w - 7),
            Happened__c = w == 2 ? 'part' : w == 3 ? 'cancelled' : 'held', Held_On__c = w == 3 ? null : first.addDays(7 * w - 7), Taught_By__c = 'Sam Sample', Filed_At__c = System.now(), Counted_At__c = w == 4 ? null : System.now(),
            Reviewed_At__c = w == 4 ? null : System.now(), Save_Key__c = 'zz' + w));
        insert rs;
        insert new WCF_Class_Rate__c(Vendor__c = 'Sam Sample', Rate__c = 12.5, Starts_On__c = first, Source__c = 'A made-up agreement');
    }
    static Id cohort() { return [SELECT Id FROM Cohort__c WHERE Name = 'ZZTEST Invoices'].Id; }

    static Map<String, Object> call(User u, String method, String path, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/invoices/' + path;
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppInvoices.doGet(); else WCF_AppInvoices.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> bill(Integer week) { return new Map<String, Object>{ 'week' => week, 'again' => 0, 'day' => day(-31 + 7 * (week - 1)), 'units' => 1, 'rate' => 12.5, 'amount' => 12.5 }; }
    static Map<String, Object> form(String num, List<Object> lines, Decimal total) {
        return new Map<String, Object>{ 'id' => null, 'vendor' => 'Sam Sample', 'number' => num, 'issued' => day(-2), 'cohort' => cohort(), 'total' => total, 'adjustment' => 0, 'adjustWhy' => null, 'lines' => lines, 'why' => null, 'seen' => null, 'key' => key() };
    }
    static List<Object> rows(Map<String, Object> d, String what) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (List<Object>) d.get(what);
    }
    /** The invoice an answer is about. */
    static Map<String, Object> got(Map<String, Object> d) {
        for (Object i : rows(d, 'invoices')) if (((Map<String, Object>) i).get('id') == d.get('id')) return (Map<String, Object>) i;
        System.assert(false, JSON.serialize(d));
        return null;
    }
    static Object flags(Map<String, Object> invoice, Integer line) { return ((Map<String, Object>) ((List<Object>) invoice.get('lines'))[line]).get('flags'); }
    static Map<String, Object> judge(Map<String, Object> i, String outcome, String note) {
        return new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn'), 'outcome' => outcome, 'name' => 'Pat Sample', 'note' => note };
    }
    static List<Object> waiting(User u) {
        List<Object> out;
        System.runAs(u) { out = WCF_AppInvoices.waiting(); }
        return out;
    }
    static Object whyOf(User u) { List<Object> w = waiting(u); return w.isEmpty() ? null : ((Map<String, Object>) w[0]).get('why'); }

    @IsTest static void onlyTheSpendingRole() {
        User h = holder('invhold'), plain = WCF_AppTestRoles.staff('invplain', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Class_Staff' });
        got(call(h, 'POST', 'save', form('A-1', new List<Object>{ bill(1) }, 12.5)));
        Test.startTest();
        System.assertEquals(403, call(plain, 'GET', 'list', null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'save', form('A-2', new List<Object>{ bill(1) }, 12.5)).get('_status'));
        System.assertEquals(null, waiting(plain), 'nothing says that the list exists');
        Map<String, Object> d = call(h, 'GET', 'list', null);
        System.assertEquals(1, rows(d, 'invoices').size());
        System.assertEquals('A made-up agreement', ((Map<String, Object>) rows(d, 'rates')[0]).get('source'));
        Map<String, Object> night = (Map<String, Object>) ((List<Object>) ((Map<String, Object>) rows(d, 'classes')[0]).get('nights'))[0];
        System.assertEquals(new Set<String>{ 'week', 'again', 'date', 'stage', 'sessionId', 'happened', 'heldOn', 'taught' }, night.keySet(), 'where a class stands, never what was written about it');
        Test.stopTest();
    }

    @IsTest static void oneThatAgreesIsCheckedThenPaid() {
        User h = holder('invgood');
        Map<String, Object> f = form('A-1', new List<Object>{ bill(1) }, 12.5), i = got(call(h, 'POST', 'save', f));
        System.assertEquals(new List<Object>(), flags(i, 0));
        System.assertEquals('ZZ-W01', ((Map<String, Object>) ((List<Object>) i.get('lines'))[0]).get('sessionId'));
        System.assertEquals('check', whyOf(h));
        System.assertEquals(1, rows(call(h, 'POST', 'save', f), 'invoices').size(), 'the same press again adds nothing');
        Test.startTest();
        i = got(call(h, 'POST', 'check', judge(i, 'agrees', null)));
        System.assertEquals(new List<Object>{ 'agrees', 'Pat Sample', null }, new List<Object>{ i.get('outcome'), i.get('checkedBy'), i.get('paidOn') });
        System.assertEquals('pay', whyOf(h));
        Map<String, Object> p = new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn'), 'day' => day(1) };
        System.assertEquals('bad_date', call(h, 'POST', 'paid', p).get('error'), 'not before it happened');
        p.put('day', day(0));
        i = got(call(h, 'POST', 'paid', p));
        System.assertEquals(day(0), i.get('paidOn'));
        System.assertEquals(null, whyOf(h), 'nothing left to do');
        System.assertEquals('not_now', call(h, 'POST', 'reopen', new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn'), 'name' => 'Pat Sample', 'note' => 'Wrong class' }).get('error'), 'paid is paid');
        i = got(call(h, 'POST', 'paid', new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn'), 'day' => null }));
        List<String> steps = new List<String>();
        for (Object s : (List<Object>) i.get('history')) steps.add((String) ((Map<String, Object>) s).get('step'));
        System.assertEquals(new List<String>{ 'added', 'agrees', 'paid', 'unpaid' }, steps);
        Test.stopTest();
    }

    @IsTest static void whatDoesNotAgreeIsNamed() {
        User h = holder('invbad');
        Map<String, Object> otherDay = bill(1), wrongSum = bill(5);
        otherDay.putAll(new Map<String, Object>{ 'day' => day(-30), 'rate' => 13, 'amount' => 13 });
        wrongSum.put('amount', 20);
        Map<String, Object> i = got(call(h, 'POST', 'save', form('A-1', new List<Object>{ otherDay, bill(3), bill(4), wrongSum, bill(4) }, 90)));
        System.assertEquals(new List<Object>{ 'date', 'rate' }, flags(i, 0));
        System.assertEquals(new List<Object>{ 'cancelled' }, flags(i, 1), 'a class that was cancelled was not taught');
        System.assertEquals(new List<Object>{ 'open' }, flags(i, 2), 'nobody has checked that record yet');
        System.assertEquals(new List<Object>{ 'none', 'sum' }, flags(i, 3));
        System.assertEquals(new List<Object>{ 'open', 'twice' }, flags(i, 4), 'twice on the same invoice');
        System.assertEquals(new List<Object>{ 'total' }, i.get('flags'));
        Test.startTest();
        System.assertEquals('not_right', call(h, 'POST', 'check', judge(i, 'agrees', 'Looks fine to me')).get('error'), 'a note never settles it');
        System.assertEquals('note_needed', call(h, 'POST', 'check', judge(i, 'hold', null)).get('error'));
        i = got(call(h, 'POST', 'check', judge(i, 'hold', 'Asked for a corrected one')));
        System.assertEquals('hold', i.get('outcome'));
        System.assertEquals('hold', whyOf(h));
        Test.stopTest();
    }

    @IsTest static void aClassIsBilledOnce() {
        User h = holder('invtwo');
        Map<String, Object> a = got(call(h, 'POST', 'save', form('A-1', new List<Object>{ bill(1) }, 12.5))), again = form('A-2', new List<Object>{ bill(1) }, 12.5), b = got(call(h, 'POST', 'save', again));
        System.assertEquals(new List<Object>{ 'twice' }, flags(b, 0));
        System.assertEquals('A-1', ((Map<String, Object>) ((List<Object>) b.get('lines'))[0]).get('also'));
        Map<String, Object> same = form('a-1', new List<Object>{ bill(2) }, 12.5);
        same.put('vendor', 'sam sample');
        System.assertEquals('exists', call(h, 'POST', 'save', same).get('error'), 'one invoice is on the list once');
        Test.startTest();
        a = got(call(h, 'POST', 'check', judge(a, 'returned', 'Wrong number')));
        System.assertEquals('not_now', call(h, 'POST', 'check', judge(a, 'agrees', null)).get('error'), 'one that went back is done with');
        for (Object x : rows(call(h, 'GET', 'list', null), 'invoices')) if (((Map<String, Object>) x).get('id') == b.get('id')) b = (Map<String, Object>) x;
        System.assertEquals(new List<Object>(), flags(b, 0), 'and no longer bills for the class');
        System.assertEquals(200, call(h, 'POST', 'save', form('A-1', new List<Object>{ bill(2) }, 12.5)).get('_status'), 'the corrected one may carry its number');
        System.assertEquals('exists', call(h, 'POST', 'reopen', new Map<String, Object>{ 'id' => a.get('id'), 'seen' => a.get('changedOn'), 'name' => 'Pat Sample', 'note' => 'It was right' }).get('error'));
        Test.stopTest();
    }

    @IsTest static void whatIsWorthALookNeedsANote() {
        User h = holder('invlook');
        Map<String, Object> f = form('A-1', new List<Object>{ bill(2) }, 10);
        f.put('adjustment', -2.5);
        System.assertEquals('adjust_why', call(h, 'POST', 'save', f).get('error'));
        f.put('adjustWhy', 'Half an hour less');
        Map<String, Object> i = got(call(h, 'POST', 'save', f));
        System.assertEquals(new List<Object>{ 'short' }, flags(i, 0));
        System.assertEquals(new List<Object>{ 'adjusted' }, i.get('flags'));
        Test.startTest();
        System.assertEquals('note_needed', call(h, 'POST', 'check', judge(i, 'agrees', null)).get('error'));
        System.assertEquals('agrees', got(call(h, 'POST', 'check', judge(i, 'agrees', 'The message about it is on file'))).get('outcome'));
        Test.stopTest();
    }

    @IsTest static void whoeverFiledAClassLeavesItToSomeoneElse() {
        User h = holder('invmine'), other = holder('invother');
        update new WCF_Class_Record__c(Id = [SELECT Id FROM WCF_Class_Record__c WHERE Week__c = 1].Id, Filed_By__c = h.Id);
        Map<String, Object> i = got(call(h, 'POST', 'save', form('A-1', new List<Object>{ bill(1) }, 12.5)));
        System.assertEquals(true, i.get('mine'));
        System.assertEquals(0, waiting(h).size());
        System.assertEquals(1, waiting(other).size());
        Test.startTest();
        System.assertEquals('yours', call(h, 'POST', 'check', judge(i, 'agrees', null)).get('error'));
        i = got(call(other, 'POST', 'check', judge(i, 'agrees', null)));
        // Then the record is sent back: what agreed doesn't any more.
        update new WCF_Class_Record__c(Id = [SELECT Id FROM WCF_Class_Record__c WHERE Week__c = 1].Id, Reviewed_At__c = null, Back_At__c = System.now());
        System.assertEquals('again', whyOf(other));
        System.assertEquals(null, got(call(other, 'POST', 'reopen', new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn'), 'name' => 'Pat Sample', 'note' => 'The record went back' })).get('outcome'));
        Test.stopTest();
    }

    @IsTest static void aChangeKeepsWhatItReplaced() {
        User h = holder('invedit');
        Map<String, Object> f = form('A-1', new List<Object>{ bill(1), bill(5) }, 25), i = got(call(h, 'POST', 'save', f));
        i = got(call(h, 'POST', 'check', judge(i, 'hold', 'Week 5 has no record')));
        f.put('id', i.get('id'));
        f.put('seen', '2020-01-01T00:00:00.000Z');
        f.put('why', 'Read it wrong');
        System.assertEquals('changed', call(h, 'POST', 'save', f).get('error'), 'never over a change they have not seen');
        Test.startTest();
        f.put('seen', i.get('changedOn'));
        System.assertEquals('no_change', call(h, 'POST', 'save', f).get('error'));
        f.putAll(new Map<String, Object>{ 'lines' => new List<Object>{ bill(1) }, 'total' => 12.5, 'number' => 'a-1' });
        i = got(call(h, 'POST', 'save', f));
        System.assertEquals(null, i.get('outcome'), 'the hold came off with the change');
        System.assertEquals(1, ((List<Object>) i.get('lines')).size());
        List<Object> steps = (List<Object>) i.get('history'), changes = (List<Object>) ((Map<String, Object>) steps[2]).get('changes');
        System.assertEquals(3, changes.size(), 'the number, the total and the line: ' + JSON.serialize(changes));
        System.assertEquals('25.00', ((Map<String, Object>) changes[1]).get('was'));
        System.assertEquals('was_checked', call(h, 'POST', 'remove', new Map<String, Object>{ 'id' => i.get('id'), 'seen' => i.get('changedOn') }).get('error'), 'once somebody checked it, it stays');
        Map<String, Object> slip = got(call(h, 'POST', 'save', form('A-9', new List<Object>{ bill(1) }, 12.5)));
        System.assertEquals(1, rows(call(h, 'POST', 'remove', new Map<String, Object>{ 'id' => slip.get('id'), 'seen' => slip.get('changedOn') }), 'invoices').size());
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Class_Invoice_Line__c], 'its lines went with it');
    }

    @IsTest static void oneRateADay() {
        User h = holder('invrate');
        Map<String, Object> r = new Map<String, Object>{ 'vendor' => 'Sam Sample', 'rate' => 15, 'starts' => day(-10), 'ends' => null, 'source' => 'Another made-up agreement', 'key' => key() };
        System.assertEquals('rate_overlap', call(h, 'POST', 'rate', r).get('error'));
        Map<String, Object> first = (Map<String, Object>) rows(call(h, 'GET', 'list', null), 'rates')[0];
        System.assertEquals(200, call(h, 'POST', 'rate-end', new Map<String, Object>{ 'id' => first.get('id'), 'seen' => first.get('changedOn'), 'ends' => day(-11) }).get('_status'));
        System.assertEquals(2, rows(call(h, 'POST', 'rate', r), 'rates').size());
        System.assertEquals(2, rows(call(h, 'POST', 'rate', r), 'rates').size(), 'the same press again adds nothing');
        Test.startTest();
        // Week 4 was 10 days ago: the new rate counts from that day.
        Map<String, Object> i = got(call(h, 'POST', 'save', form('A-1', new List<Object>{ bill(1), bill(4) }, 25)));
        System.assertEquals(new List<Object>(), flags(i, 0));
        System.assertEquals(new List<Object>{ 'open', 'rate' }, flags(i, 1));
        for (Object x : rows(call(h, 'GET', 'list', null), 'rates')) if (((Map<String, Object>) x).get('ends') != null) first = (Map<String, Object>) x;
        i = (Map<String, Object>) rows(call(h, 'POST', 'rate-remove', new Map<String, Object>{ 'id' => first.get('id'), 'seen' => first.get('changedOn') }), 'invoices')[0];
        System.assertEquals(new List<Object>{ 'no_rate' }, flags(i, 0));
        Test.stopTest();
    }

    @IsTest static void whatIsRefused() {
        User h = holder('invno');
        Map<String, Object> badLine = bill(1), later = bill(5), f = form('A-1', new List<Object>{ bill(1) }, 12.5);
        badLine.put('amount', 12.555);
        later.put('day', day(1));
        Map<String, Map<String, Object>> tries = new Map<String, Map<String, Object>>{
            'bad_amount' => form('A-1', new List<Object>{ badLine }, 12.5), 'bad_date' => form('A-1', new List<Object>{ later }, 12.5), 'bad_request' => form('A-1', new List<Object>(), 0) };
        for (String code : tries.keySet()) System.assertEquals(code, call(h, 'POST', 'save', tries.get(code)).get('error'));
        f.put('vendor', 'Sam 123-45-6789');
        System.assertEquals('long_number', call(h, 'POST', 'save', f).get('error'), 'never a tax or account number');
        f.putAll(new Map<String, Object>{ 'vendor' => 'Sam Sample', 'bank' => '1' });
        System.assertEquals('bad_request', call(h, 'POST', 'save', f).get('error'));
        f.remove('bank');
        f.put('cohort', '001000000000001');
        System.assertEquals('bad_request', call(h, 'POST', 'save', f).get('error'));
        System.assertEquals(404, call(h, 'POST', 'approve', new Map<String, Object>()).get('_status'), 'nothing here approves anything');
        System.assertEquals(404, call(h, 'GET', 'pay', null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Class_Invoice__c]);
    }
}
