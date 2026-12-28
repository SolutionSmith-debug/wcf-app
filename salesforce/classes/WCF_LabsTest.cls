/** Blood work: a member reaches only their own, a press saves once, and only the Blood work role reads it, never their own. */
@IsTest
private class WCF_LabsTest {
    @TestSetup
    static void data() {
        insert new List<Contact>{ new Contact(FirstName = 'Ann', LastName = 'ZZTEST One', Email = 'zz.lab.one@example.com'), new Contact(FirstName = 'Bo', LastName = 'ZZTEST Two', Email = 'zz.lab.two@example.com') };
    }
    static Id who(String last) { return [SELECT Id FROM Contact WHERE LastName = :('ZZTEST ' + last)].Id; }
    static String day(Integer back) { return String.valueOf(WCF_Fitness.today().addDays(-back)); }
    static Map<String, Object> call(String verb, String uri, Map<String, String> q, Object body, Integer expected) {
        RestRequest req = new RestRequest();
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.httpMethod = verb;
        req.requestURI = '/services/apexrest' + uri;
        if (q != null) for (String k : q.keySet()) req.addParameter(k, q.get(k));
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        if (uri.startsWith('/wcfapplabs')) WCF_AppLabs.doGet();
        else if (verb == 'GET') WCF_MemberLabs.doGet();
        else WCF_MemberLabs.doPost();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expected, RestContext.response.statusCode, uri + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> line(String test, Object result, Object low, Object high) {
        return new Map<String, Object>{ 'test' => test, 'result' => result, 'unit' => 'mg/dL', 'low' => low, 'high' => high };
    }
    static Map<String, Object> paper(Id c, Integer back) {
        return new Map<String, Object>{ 'contact' => c, 'date' => day(back), 'lab' => 'ZZ Lab', 'saveKey' => '00000000-0000-4000-8000-00000000000' + back,
            'lines' => new List<Object>{ line('ZZ glucose', '120', 70, 99), line('ZZ sodium', '1,140', 135.5, null), line('ZZ other', 'Negative', null, null) } };
    }
    static Map<String, Object> save(Map<String, Object> b, Integer expected) { return call('POST', '/wcfmemberlabs/v1/save', null, b, expected); }
    static List<Object> reports(Map<String, Object> r) { return (List<Object>) r.get('reports'); }

    @IsTest static void aMemberReachesOnlyTheirOwn() {
        Id one = who('One'), two = who('Two');
        Map<String, Object> r = save(paper(one, 1), 200);
        System.assertEquals(one, r.get('contactId'));
        Map<String, Object> mine = (Map<String, Object>) reports(r)[0], first = (Map<String, Object>) ((List<Object>) mine.get('lines'))[0];
        System.assertEquals('ZZ glucose', first.get('test'));
        System.assertEquals(99, Integer.valueOf(first.get('high')));
        WCF_Lab_Report__c kept = [SELECT Tests__c, Outside__c FROM WCF_Lab_Report__c];
        System.assertEquals(3, kept.Tests__c);
        System.assertEquals(1, kept.Outside__c, 'glucose only: 1,140 is over a range with no top number');
        save(paper(one, 1), 200);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Lab_Report__c], 'the same press saves once');
        System.assertEquals(2, reports(save(paper(one, 2), 200)).size());

        System.assertEquals(0, reports(call('GET', '/wcfmemberlabs/v1/mine', new Map<String, String>{ 'contact' => two }, null, 200)).size());
        call('POST', '/wcfmemberlabs/v1/remove', null, new Map<String, Object>{ 'contact' => two, 'report' => mine.get('id') }, 404);
        System.assertEquals(1, reports(call('POST', '/wcfmemberlabs/v1/remove', null, new Map<String, Object>{ 'contact' => one, 'report' => mine.get('id') }, 200)).size());
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Lab_Line__c], 'its lines went with it');
        call('GET', '/wcfmemberlabs/v1/mine', new Map<String, String>{ 'contact' => 'nope' }, null, 400);
        call('GET', '/wcfmemberlabs/v1/else', new Map<String, String>{ 'contact' => one }, null, 404);
        call('POST', '/wcfmemberlabs/v1/else', null, new Map<String, Object>{ 'contact' => one }, 404);
    }

    @IsTest static void aBadPaperIsRefusedWhole() {
        Id one = who('One');
        List<Object> bad = new List<Object>{ line('', '1', null, null), line('x'.repeat(81), '1', null, null), line('ZZ', '9'.repeat(81), null, null), line('ZZ', 5, null, null), line('ZZ', '5', 9, 1), line('ZZ', '5', 'low', null), 'ZZ' };
        for (Object l : bad) {
            Map<String, Object> b = paper(one, 1);
            b.put('lines', new List<Object>{ line('ZZ fine', '1', null, null), l });
            save(b, 400);
        }
        Map<String, Object> b = paper(one, 1);
        for (Object d : new List<Object>{ day(-1), day(365 * 21), '2026-02-30', null }) {
            b.put('date', d);
            save(b, 400);
        }
        b = paper(one, 1);
        for (Object l : new List<Object>{ new List<Object>(), 'ZZ', null }) {
            b.put('lines', l);
            save(b, 400);
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Lab_Report__c]);
    }

    @IsTest static void onlyTheRoleReadsAndNeverTheirOwn() {
        User viewer = WCF_AppTestRoles.staff('labview', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Lab_Viewer' }), other = WCF_AppTestRoles.staff('labno', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' });
        Contact me = new Contact(FirstName = 'ZZ', LastName = 'ZZTEST Me', Email = [SELECT Email FROM User WHERE Id = :viewer.Id].Email);
        insert me;
        Id one = who('One');
        save(paper(one, 1), 200);
        save(paper(me.Id, 1), 200);
        System.runAs(other) {
            call('GET', '/wcfapplabs/v1/people', null, null, 403);
            call('GET', '/wcfapplabs/v1/person', new Map<String, String>{ 'id' => one }, null, 403);
        }
        System.runAs(viewer) {
            WCF_AppSafety.reset();
            Map<String, Object> theirs;
            for (Object o : (List<Object>) call('GET', '/wcfapplabs/v1/people', null, null, 200).get('people')) {
                Map<String, Object> p = (Map<String, Object>) o;
                System.assertNotEquals((Object) String.valueOf(me.Id), p.get('id'));
                if (p.get('id') == String.valueOf(one)) theirs = p;
            }
            System.assertEquals(1, Integer.valueOf(theirs.get('outside')));
            System.assertEquals(3, Integer.valueOf(theirs.get('tests')));
            System.assertEquals(day(1), theirs.get('lastOn'));
            System.assertEquals(1, reports(call('GET', '/wcfapplabs/v1/person', new Map<String, String>{ 'id' => one }, null, 200)).size());
            System.assertEquals('own_record', call('GET', '/wcfapplabs/v1/person', new Map<String, String>{ 'id' => me.Id }, null, 403).get('error'));
            call('GET', '/wcfapplabs/v1/person', null, null, 404);
            call('GET', '/wcfapplabs/v1/else', null, null, 404);
        }
    }
}
