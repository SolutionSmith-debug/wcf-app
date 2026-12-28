/** State registrations in the app's Team Room (WCF_AppRegistrations): who may see them, saving, filings, and when a place needs someone. */
@IsTest
private class WCF_AppRegistrationsTest {
    static Integer pressed = 0;
    static User boss(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }
    static String key() { return 'zztest-registration-key-' + String.valueOf(pressed++).leftPad(4, '0'); }
    static String day(Integer n) { return String.valueOf(WCF_AppApi.todayEt().addDays(n)); }

    static Map<String, Object> call(User u, String method, String path, String id, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/registrations/' + path;
        req.httpMethod = method;
        if (id != null) req.params.put('id', id);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppRegistrations.doGet(); else WCF_AppRegistrations.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(String kind, String place, String standing, String due) {
        return new Map<String, Object>{ 'id' => null, 'kind' => kind, 'place' => place, 'standing' => standing, 'number' => 'ZZ-1', 'due' => due, 'next' => 'Start the form', 'fee' => '$25', 'how' => 'Online',
            'signers' => 'Two officers', 'review' => 'maybe', 'notes' => 'Checked on the state site', 'seen' => null, 'key' => key() };
    }
    static Map<String, Object> got(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (Map<String, Object>) d.get('registration');
    }
    static List<Object> waiting(User u) {
        List<Object> rows;
        System.runAs(u) { rows = WCF_AppRegistrations.waiting(); }
        return rows;
    }

    @IsTest static void onlySuperAdmins() {
        User b = boss('regboss'), plain = WCF_AppTestRoles.staff('regplain', new List<String>{ WCF_AppTestRoles.APP });
        String id = (String) got(call(b, 'POST', 'save', null, form('charity', 'FL', 'good', day(10)))).get('id');
        Test.startTest();
        System.assertEquals(403, call(plain, 'GET', 'list', null, null).get('_status'));
        System.assertEquals(403, call(plain, 'GET', 'one', id, null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'save', null, form('charity', 'GA', 'good', null)).get('_status'));
        System.assertEquals(null, waiting(plain), 'nothing says that the list exists');
        System.assertEquals(1, waiting(b).size());
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_State_Registration__c]);
    }

    @IsTest static void onePlaceIsOneRecord() {
        User b = boss('regone');
        Map<String, Object> f = form('charity', 'FL', 'good', day(100)), g = got(call(b, 'POST', 'save', null, f));
        System.assertEquals('ZZ-1', g.get('number'));
        System.assertEquals('maybe', g.get('review'));
        System.assertEquals(g.get('id'), got(call(b, 'POST', 'save', null, f)).get('id'), 'the same press again gives back the same record');
        System.assertEquals('exists', call(b, 'POST', 'save', null, form('charity', 'FL', 'good', null)).get('error'));
        got(call(b, 'POST', 'save', null, form('corporate', 'FL', 'good', null)));
        System.assertEquals(2, ((List<Object>) call(b, 'GET', 'list', null, null).get('registrations')).size());

        Map<String, Object> change = form('charity', 'FL', 'fix', null);
        change.put('id', g.get('id'));
        change.put('seen', '2020-01-01T00:00:00.000Z');
        System.assertEquals('changed', call(b, 'POST', 'save', null, change).get('error'), 'never over a change they have not seen');
        change.put('seen', g.get('changedOn'));
        Map<String, Object> after = got(call(b, 'POST', 'save', null, change));
        System.assertEquals('fix', after.get('standing'));
        System.assertEquals(null, after.get('due'));
        change.put('place', 'GA');
        change.put('seen', after.get('changedOn'));
        System.assertEquals(400, call(b, 'POST', 'save', null, change).get('_status'), 'the place stays');
    }

    @IsTest static void aFilingMovesTheDateOn() {
        User b = boss('regfiled');
        Id id = (Id) got(call(b, 'POST', 'save', null, form('charity', 'FL', 'good', day(20)))).get('id');
        Map<String, Object> f = new Map<String, Object>{ 'id' => id, 'on' => day(-1), 'confirmation' => 'R-77', 'standing' => 'good', 'due' => null, 'next' => null, 'key' => key() };
        System.assertEquals('next_due', call(b, 'POST', 'filed', null, f).get('error'), 'an accepted filing needs its next date');
        f.put('due', day(385));
        Map<String, Object> g = got(call(b, 'POST', 'filed', null, f));
        System.assertEquals(new List<Object>{ day(-1), 'R-77', day(385), 'good', null, null }, new List<Object>{ g.get('filedOn'), g.get('confirmation'), g.get('due'), g.get('standing'), g.get('next'), g.get('remind') });
        call(b, 'POST', 'filed', null, f);
        List<Object> filings = (List<Object>) call(b, 'GET', 'one', id, null).get('filings');
        System.assertEquals(1, filings.size(), 'pressed twice, filed once');
        System.assertEquals(day(20), ((Map<String, Object>) filings[0]).get('dueWas'));
        f.put('key', key());
        f.put('on', day(1));
        System.assertEquals('bad_date', call(b, 'POST', 'filed', null, f).get('error'), 'not before it happened');

        Map<String, Object> drop = new Map<String, Object>{ 'id' => id, 'filing' => ((Map<String, Object>) filings[0]).get('id') };
        System.assertEquals(null, got(call(b, 'POST', 'unfile', null, drop)).get('filedOn'));
        System.assertEquals(404, call(b, 'POST', 'unfile', null, drop).get('_status'));
    }

    static String reminds(String standing, Integer due, Integer filed, Integer dueWas) {
        WCF_State_Registration__c g = new WCF_State_Registration__c(Standing__c = standing, Due_On__c = due == null ? null : WCF_AppApi.todayEt().addDays(due));
        insert g;
        if (filed != null) insert new WCF_State_Filing__c(Registration__c = g.Id, Filed_On__c = WCF_AppApi.todayEt().addDays(filed), Due_Was__c = dueWas == null ? null : WCF_AppApi.todayEt().addDays(dueWas));
        return WCF_AppRegistrations.remind([SELECT Id, Standing__c, Due_On__c, (SELECT Filed_On__c, Due_Was__c FROM Filings__r) FROM WCF_State_Registration__c WHERE Id = :g.Id]);
    }
    @IsTest static void remindsSixtyDaysBefore() {
        System.assertEquals(null, reminds('good', 61, null, null));
        System.assertEquals('due', reminds('good', 60, null, null));
        System.assertEquals('due', reminds('confirm', -200, null, null), 'late until someone settles it');
        System.assertEquals(null, reminds('off', 5, null, null));
        System.assertEquals(null, reminds('none', null, null, null));
        System.assertEquals('due', reminds('waiting', 10, null, null), 'no filing on record, so the date still counts');
        System.assertEquals(null, reminds('waiting', 10, -5, 10), 'filed for that date');
        System.assertEquals('due', reminds('waiting', 10, -300, -355), 'the next one is near');
        System.assertEquals('answer', reminds('waiting', 10, -60, 10), 'the state has been quiet for 60 days');
        System.assertEquals(null, reminds('good', 300, -60, -5));
    }

    @IsTest static void whatWaitsSaysThePlaceAndTheDayOnly() {
        User b = boss('regwait');
        got(call(b, 'POST', 'save', null, form('corporate', 'FL', 'good', day(30))));
        List<Object> rows = waiting(b);
        Map<String, Object> r = (Map<String, Object>) rows[0];
        System.assertEquals(new Set<String>{ 'id', 'place', 'kind', 'why', 'due', 'since' }, r.keySet());
        System.assertEquals(new List<Object>{ 'FL', 'corporate', 'due', day(30) }, new List<Object>{ r.get('place'), r.get('kind'), r.get('why'), r.get('due') });
    }

    @IsTest static void refusesWhatIsNotTheForms() {
        User b = boss('regodd');
        for (String k : new List<String>{ 'password', 'userName' }) {
            Map<String, Object> f = form('charity', 'FL', 'good', null);
            f.put(k, 'x');
            System.assertEquals(400, call(b, 'POST', 'save', null, f).get('_status'), k);
        }
        for (Map<String, Object> bad : new List<Map<String, Object>>{ form('other', 'FL', 'good', null), form('charity', 'Florida', 'good', null), form('charity', 'FL', 'fine', null), form('charity', 'FL', 'good', '2027-02-30') })
            System.assertEquals(400, call(b, 'POST', 'save', null, bad).get('_status'), JSON.serialize(bad));
        System.assertEquals(404, call(b, 'POST', 'pay', null, new Map<String, Object>()).get('_status'));
        System.assertEquals(400, call(b, 'GET', 'one', 'x', null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_State_Registration__c]);
    }
}
