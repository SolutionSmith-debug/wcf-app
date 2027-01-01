/** The facts grant forms ask for (WCF_AppGrantAnswers): who may use them, and that a save never changes an earlier version. */
@IsTest
private class WCF_AppGrantAnswersTest {
    static Integer pressed = 0;
    static User fundraiser(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Development' }); }

    static Map<String, Object> call(User u, String method, String path, String key, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/grant-answers/' + path;
        req.httpMethod = method;
        if (key != null) req.params.put('key', key);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppGrantAnswers.doGet(); else WCF_AppGrantAnswers.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(String key, String answer, String seen) {
        return new Map<String, Object>{ 'key' => key, 'part' => 'org', 'question' => 'ZZTEST question', 'answer' => answer, 'short' => null, 'source' => 'ZZTEST paper', 'asOf' => String.valueOf(WCF_AppApi.todayEt()),
            'note' => 'Ask the ZZTEST office', 'check' => true, 'seen' => seen, 'press' => 'zztest-grant-answer-' + String.valueOf(pressed++).leftPad(4, '0') };
    }
    static Map<String, Object> got(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (Map<String, Object>) d.get('answer');
    }
    static List<Object> answers(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (List<Object>) d.get('answers');
    }

    @IsTest static void onlyTheDevelopmentRole() {
        User f = fundraiser('grantyes'), plain = WCF_AppTestRoles.staff('grantno', new List<String>{ WCF_AppTestRoles.APP });
        got(call(f, 'POST', 'save', null, form('ein', 'ZZ-1', null)));
        Test.startTest();
        System.assertEquals(403, call(plain, 'GET', 'list', null, null).get('_status'));
        System.assertEquals(403, call(plain, 'GET', 'earlier', 'ein', null).get('_status'));
        System.assertEquals(403, call(plain, 'GET', 'now', null, null).get('_status'));
        System.assertEquals(200, call(f, 'GET', 'now', null, null).get('_status'));
        System.assertEquals(403, call(plain, 'GET', 'results', null, null).get('_status'));
        System.assertEquals(200, call(f, 'GET', 'results', null, null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'save', null, form('phone', '1', null)).get('_status'));
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Grant_Answer__c]);
    }

    @IsTest static void aSaveAddsAVersion() {
        User f = fundraiser('grantver');
        Map<String, Object> body = form('mission', 'First words', null), first = got(call(f, 'POST', 'save', null, body));
        System.assertEquals('First words', first.get('answer'));
        System.assertEquals('Ask the ZZTEST office', first.get('note'));
        System.assertEquals(true, first.get('check'));
        System.assertEquals(first.get('id'), got(call(f, 'POST', 'save', null, body)).get('id'), 'the same press again gives back the same version');
        System.assertEquals('changed', call(f, 'POST', 'save', null, form('mission', 'Not seen the first', null)).get('error'));
        Map<String, Object> second = got(call(f, 'POST', 'save', null, form('mission', 'Second words', (String) first.get('id'))));
        System.assertEquals('changed', call(f, 'POST', 'save', null, form('mission', 'From an old page', (String) first.get('id'))).get('error'));
        List<Object> now = answers(call(f, 'GET', 'list', null, null)), before = answers(call(f, 'GET', 'earlier', 'mission', null));
        System.assertEquals(1, now.size());
        System.assertEquals(second.get('id'), ((Map<String, Object>) now[0]).get('id'));
        System.assertEquals(1, before.size());
        System.assertEquals('First words', ((Map<String, Object>) before[0]).get('answer'));
        // An answer can go back to a gap that says what is missing.
        Map<String, Object> gap = form('mission', null, (String) second.get('id'));
        gap.put('source', null);
        gap.put('asOf', null);
        System.assertEquals(null, got(call(f, 'POST', 'save', null, gap)).get('answer'));
        System.assertEquals(2, answers(call(f, 'GET', 'earlier', 'mission', null)).size());
    }

    @IsTest static void someoneSaysItIsRight() {
        User f = fundraiser('grantyep');
        Map<String, Object> body = form('phone', '555-0100', null);
        Map<String, Object> first = got(call(f, 'POST', 'save', null, body));
        System.assertEquals(false, first.get('confirmed'));
        Map<String, Object> sure = form('phone', '555-0100', (String) first.get('id'));
        sure.put('confirmed', true);
        System.assertEquals(400, call(f, 'POST', 'save', null, sure).get('_status'), 'not while someone still has to check it');
        sure.put('check', false);
        System.assertEquals(true, got(call(f, 'POST', 'save', null, sure)).get('confirmed'));
        Map<String, Object> gap = form('email', null, null);
        gap.put('check', false);
        gap.put('confirmed', true);
        System.assertEquals(400, call(f, 'POST', 'save', null, gap).get('_status'), 'nothing to be right about');
    }

    @IsTest static void onlyOneNewest() {
        got(call(fundraiser('grantone'), 'POST', 'save', null, form('phone', '555', null)));
        try {
            insert new WCF_Grant_Answer__c(Question_Key__c = 'phone', Current_Key__c = 'phone', Part__c = 'org', Question__c = 'ZZTEST');
            System.assert(false, 'Salesforce keeps one newest version of each answer');
        } catch (DmlException e) { System.assertEquals(StatusCode.DUPLICATE_VALUE, e.getDmlType(0)); }
    }

    @IsTest static void anAddedQuestionComesOff() {
        User f = fundraiser('grantoff');
        String mine = 'own-zztest-question', id = (String) got(call(f, 'POST', 'save', null, form(mine, 'Yes', null))).get('id');
        String standard = (String) got(call(f, 'POST', 'save', null, form('ein', 'ZZ-1', null))).get('id');
        System.assertEquals(400, call(f, 'POST', 'off', null, new Map<String, Object>{ 'key' => 'ein', 'seen' => standard }).get('_status'), 'a question every form asks stays');
        System.assertEquals('changed', call(f, 'POST', 'off', null, new Map<String, Object>{ 'key' => mine, 'seen' => standard }).get('error'));
        System.assertEquals(200, call(f, 'POST', 'off', null, new Map<String, Object>{ 'key' => mine, 'seen' => id }).get('_status'));
        System.assertEquals(1, answers(call(f, 'GET', 'list', null, null)).size());
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Grant_Answer__c], 'nothing is deleted');
    }

    @IsTest static void oddSavesAreRefused() {
        User f = fundraiser('grantodd');
        for (String k : new List<String>{ 'part', 'question', 'press', 'key' }) {
            Map<String, Object> b = form('ein', 'ZZ-1', null);
            b.put(k, null);
            System.assertEquals(400, call(f, 'POST', 'save', null, b).get('_status'), k);
        }
        Map<String, Object> noSource = form('ein', 'ZZ-1', null), late = form('ein', 'ZZ-1', null), odd = form('ein', 'ZZ-1', null), extra = form('ein', 'ZZ-1', null), longer = form('ein', 'x'.repeat(5001), null);
        Map<String, Object> gone = form('ein', 'ZZ-1', null);
        gone.put('part', 'each');
        System.assertEquals(400, call(f, 'POST', 'save', null, gone).get('_status'), 'nothing about one application');
        noSource.put('source', null);
        System.assertEquals('source_needed', call(f, 'POST', 'save', null, noSource).get('error'));
        late.put('asOf', String.valueOf(WCF_AppApi.todayEt().addDays(1)));
        System.assertEquals('bad_date', call(f, 'POST', 'save', null, late).get('error'));
        odd.put('asOf', '2026-02-31');
        System.assertEquals('bad_date', call(f, 'POST', 'save', null, odd).get('error'));
        extra.put('password', 'x');
        System.assertEquals(400, call(f, 'POST', 'save', null, extra).get('_status'));
        System.assertEquals(400, call(f, 'POST', 'save', null, longer).get('_status'));
        System.assertEquals(404, call(f, 'POST', 'delete', null, form('ein', 'ZZ-1', null)).get('_status'));
        System.assertEquals(404, call(f, 'GET', 'all', null, null).get('_status'));
        System.assertEquals(400, call(f, 'GET', 'earlier', 'Not A Key', null).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Grant_Answer__c]);
    }
}
