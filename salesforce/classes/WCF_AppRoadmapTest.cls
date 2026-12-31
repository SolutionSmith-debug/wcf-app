/** The executive roadmap in the app's Team Room (WCF_AppRoadmap): who may see what, saving, history, and bringing in a newer workbook. Every line here is made up. */
@IsTest
private class WCF_AppRoadmapTest {
    static Integer pressed = 0;
    static User boss(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' }); }
    static User lead(String tag) { return WCF_AppTestRoles.staff(tag, new List<String>{ WCF_AppTestRoles.APP, 'WCF_Executive_Roadmap' }); }
    static String key() { return 'zztest-roadmap-key-' + String.valueOf(pressed++).leftPad(4, '0'); }

    static Map<String, Object> call(User u, String method, String path, String id, Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/roadmap/' + path;
        req.httpMethod = method;
        if (id != null) req.params.put('id', id);
        if (body != null) req.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { if (method == 'GET') WCF_AppRoadmap.doGet(); else WCF_AppRoadmap.doPost(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> form(String kind, String code, Map<String, Object> values) {
        return new Map<String, Object>{ 'id' => null, 'kind' => kind, 'code' => code, 'values' => values, 'note' => null, 'seen' => null, 'key' => key() };
    }
    static Map<String, Object> change(Map<String, Object> item, Map<String, Object> values, String note) {
        return new Map<String, Object>{ 'id' => item.get('id'), 'kind' => item.get('kind'), 'code' => null, 'values' => values, 'note' => note, 'seen' => item.get('seen'), 'key' => key() };
    }
    static Map<String, Object> got(Map<String, Object> d) {
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        return (Map<String, Object>) d.get('item');
    }
    static Map<String, Object> valuesOf(Map<String, Object> item) { return (Map<String, Object>) item.get('values'); }
    static List<Object> history(User u, Object id) { return (List<Object>) call(u, 'GET', 'one', (String) id, null).get('history'); }
    static Integer seen(User u) { return ((List<Object>) call(u, 'GET', 'list', null, null).get('items')).size(); }

    @IsTest static void relationshipsAreForLeadershipAlone() {
        User b = boss('roadboss'), l = lead('roadlead'), plain = WCF_AppTestRoles.staff('roadplain', new List<String>{ WCF_AppTestRoles.APP });
        Map<String, Object> m = got(call(b, 'POST', 'save', null, form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'Print the trail map' })));
        Map<String, Object> r = got(call(b, 'POST', 'save', null, form('relationship', 'example-outfitters', new Map<String, Object>{ 'title' => 'Example Outfitters' })));
        Test.startTest();
        for (String path : new List<String>{ 'list', 'lines' }) System.assertEquals(403, call(plain, 'GET', path, null, null).get('_status'), path);
        System.assertEquals(403, call(plain, 'GET', 'one', (String) m.get('id'), null).get('_status'));
        System.assertEquals(403, call(plain, 'POST', 'save', null, form('milestone', 'M-02', new Map<String, Object>{ 'title' => 'No' })).get('_status'));

        System.assertEquals(2, seen(b));
        System.assertEquals(1, seen(l), 'a lead sees no relationship');
        System.assertEquals(false, call(l, 'GET', 'list', null, null).get('leadership'));
        System.assertEquals(404, call(l, 'GET', 'one', (String) r.get('id'), null).get('_status'), 'nothing says it is there');
        for (String kind : WCF_AppRoadmap.LEADERSHIP) System.assertEquals(400, call(l, 'POST', 'save', null, form(kind, 'x', new Map<String, Object>{ 'title' => 'No' })).get('_status'), kind);
        Map<String, Object> sly = change(r, new Map<String, Object>{ 'title' => 'No' }, null);
        sly.put('kind', 'milestone');
        System.assertEquals(404, call(l, 'POST', 'save', null, sly).get('_status'));
        System.assertEquals(404, call(l, 'POST', 'off', null, new Map<String, Object>{ 'id' => r.get('id'), 'off' => true, 'seen' => r.get('seen'), 'key' => key() }).get('_status'));
        System.assertEquals(403, call(l, 'GET', 'lines', null, null).get('_status'));
        System.assertEquals(403, call(l, 'POST', 'workbook', null, new Map<String, Object>{ 'rows' => new List<Object>() }).get('_status'));
        System.assertEquals('Sam', valuesOf(got(call(l, 'POST', 'save', null, change(m, new Map<String, Object>{ 'lead' => 'Sam' }, null)))).get('lead'), 'a lead may update the plan');
        Test.stopTest();
    }

    @IsTest static void everyChangeIsKept() {
        User b = boss('roadkept');
        Map<String, Object> f = form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'Print the trail map', 'lead' => 'Sam', 'due' => '2027-03-05', 'status' => 'Not started', 'accept' => 'Fifty maps on the shelf' });
        Map<String, Object> m = got(call(b, 'POST', 'save', null, f));
        System.assertEquals(m.get('id'), got(call(b, 'POST', 'save', null, f)).get('id'), 'the same press again gives back the same line');
        System.assertEquals('exists', call(b, 'POST', 'save', null, form('milestone', 'm-01', new Map<String, Object>{ 'title' => 'Another' })).get('error'), 'one line for one ID');
        System.assertEquals(new Map<String, Object>{ 'title' => 'Print the trail map', 'lead' => 'Sam', 'due' => '2027-03-05', 'status' => 'Not started', 'accept' => 'Fifty maps on the shelf' }, valuesOf(m));

        Map<String, Object> late = change(m, new Map<String, Object>{ 'status' => 'Blocked' }, null);
        late.put('seen', '2020-01-01T00:00:00.000Z');
        System.assertEquals('changed', call(b, 'POST', 'save', null, late).get('error'), 'never over a change they have not seen');
        System.assertEquals('nothing', call(b, 'POST', 'save', null, change(m, new Map<String, Object>{ 'lead' => 'Sam' }, null)).get('error'));

        Map<String, Object> c = change(m, new Map<String, Object>{ 'lead' => 'SAM', 'due' => null, 'accept' => null, 'next' => 'Call the printer' }, 'The printer closed for the winter.');
        Map<String, Object> after = got(call(b, 'POST', 'save', null, c));
        System.assertEquals(new Map<String, Object>{ 'title' => 'Print the trail map', 'lead' => 'SAM', 'status' => 'Not started', 'next' => 'Call the printer' }, valuesOf(after), 'only what was sent changes');
        got(call(b, 'POST', 'save', null, c));
        List<Object> all = history(b, m.get('id'));
        System.assertEquals(2, all.size(), 'pressed twice, changed once');
        Map<String, Object> changed;
        for (Object h : all) if (((Map<String, Object>) h).get('what') == 'change') changed = (Map<String, Object>) h;
        System.assertEquals('The printer closed for the winter.', changed.get('note'));
        System.assertEquals(4, ((List<Object>) changed.get('fields')).size());
        for (Object x : (List<Object>) changed.get('fields')) {
            Map<String, Object> p = (Map<String, Object>) x;
            if (p.get('key') == 'due') { System.assertEquals('2027-03-05', p.get('was')); System.assertEquals(null, p.get('now')); }
        }
        got(call(b, 'POST', 'save', null, change(after, new Map<String, Object>(), 'Still waiting.')));
        System.assertEquals(3, history(b, m.get('id')).size(), 'a note alone is kept too');
    }

    @IsTest static void offAndBack() {
        User b = boss('roadoff');
        Map<String, Object> m = got(call(b, 'POST', 'save', null, form('project', 'P-01', new Map<String, Object>{ 'title' => 'Trail map' })));
        Map<String, Object> off = got(call(b, 'POST', 'off', null, new Map<String, Object>{ 'id' => m.get('id'), 'off' => true, 'seen' => m.get('seen'), 'key' => key() }));
        System.assertEquals(true, off.get('off'));
        System.assertEquals('off', call(b, 'POST', 'save', null, change(off, new Map<String, Object>{ 'lead' => 'Kim' }, null)).get('error'));
        Map<String, Object> back = got(call(b, 'POST', 'off', null, new Map<String, Object>{ 'id' => m.get('id'), 'off' => false, 'seen' => off.get('seen'), 'key' => key() }));
        System.assertEquals(false, back.get('off'));
        System.assertEquals(3, history(b, m.get('id')).size());
    }

    static Map<String, Object> row(Object id, Object seen, String code, Map<String, Object> values, Map<String, Object> sheet) {
        return new Map<String, Object>{ 'id' => id, 'kind' => 'milestone', 'code' => code, 'values' => values, 'sheet' => sheet, 'seen' => seen };
    }
    static Map<String, String> bring(User u, List<Object> rows) {
        Map<String, Object> d = call(u, 'POST', 'workbook', null, new Map<String, Object>{ 'rows' => rows });
        System.assertEquals(200, d.get('_status'), JSON.serialize(d));
        Map<String, String> how = new Map<String, String>();
        for (Object x : (List<Object>) d.get('done')) how.put((String) ((Map<String, Object>) x).get('code'), (String) ((Map<String, Object>) x).get('how'));
        return how;
    }
    static Map<String, Object> line(User u, String code) {
        for (Object x : (List<Object>) call(u, 'GET', 'lines', null, null).get('lines')) if (((Map<String, Object>) x).get('code') == code) return (Map<String, Object>) x;
        return null;
    }

    @IsTest static void aNewerWorkbook() {
        User b = boss('roadbook');
        Map<String, Object> one = new Map<String, Object>{ 'title' => 'Print the trail map', 'lead' => 'Sam' }, two = new Map<String, Object>{ 'title' => 'Mark the trail' };
        List<Object> first = new List<Object>{ row(null, null, 'M-01', one, one), row(null, null, 'M-02', two, two) };
        System.assertEquals(new Map<String, String>{ 'M-01' => 'added', 'M-02' => 'added' }, bring(b, first));
        System.assertEquals(new Map<String, String>{ 'M-01' => 'stale', 'M-02' => 'stale' }, bring(b, first), 'the same rows again add nothing');
        System.assertEquals(2, seen(b));
        Map<String, Object> l1 = line(b, 'M-01'), l2 = line(b, 'M-02');
        System.assertEquals('Sam', ((Map<String, Object>) l1.get('sheet')).get('lead'));

        // One changed there and ticked, one changed there and left alone: what the workbook says is kept for both.
        Map<String, Object> oneNow = new Map<String, Object>{ 'title' => 'Print the trail map', 'lead' => 'Kim' }, twoNow = new Map<String, Object>{ 'title' => 'Mark the trail', 'lead' => 'Pat' };
        System.assertEquals(new Map<String, String>{ 'M-01' => 'changed', 'M-02' => 'noted' }, bring(b, new List<Object>{
            row(l1.get('id'), l1.get('seen'), 'M-01', new Map<String, Object>{ 'lead' => 'Kim' }, oneNow), row(l2.get('id'), l2.get('seen'), 'M-02', new Map<String, Object>(), twoNow) }));
        l2 = line(b, 'M-02');
        System.assertEquals(null, ((Map<String, Object>) l2.get('values')).get('lead'), 'not ticked, so not changed');
        System.assertEquals('Pat', ((Map<String, Object>) l2.get('sheet')).get('lead'));
        System.assertEquals(2, history(b, l1.get('id')).size());
        System.assertEquals(1, history(b, l2.get('id')).size(), 'nothing on the line changed');
        System.assertEquals('stale', bring(b, new List<Object>{ row(l1.get('id'), '2020-01-01T00:00:00.000Z', 'M-01', new Map<String, Object>{ 'lead' => 'Lee' }, oneNow) }).get('M-01'), 'never over a change they have not seen');
        System.assertNotEquals(null, call(b, 'GET', 'lines', null, null).get('last'));
    }

    @IsTest static void refusesWhatIsNotTheForms() {
        User b = boss('roadodd');
        Map<String, Object> good = new Map<String, Object>{ 'title' => 'Trail map' };
        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            form('secret', 'M-01', good), form('milestone', 'M 01', good), form('milestone', null, good), form('milestone', 'M-01', new Map<String, Object>()), form('milestone', 'M-01', new Map<String, Object>{ 'title' => ' ' }),
            form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'x', 'due' => '2027-02-30' }), form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'x', 'Next Step' => 'y' }), form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'x'.repeat(256) }), form('milestone', 'M-01', new Map<String, Object>{ 'title' => 'x', 'next' => 7 }) };
        for (Map<String, Object> f : bad) System.assertEquals(400, call(b, 'POST', 'save', null, f).get('_status'), JSON.serialize(f));
        Map<String, Object> f = form('milestone', 'M-01', good);
        f.put('password', 'x');
        System.assertEquals(400, call(b, 'POST', 'save', null, f).get('_status'));
        f = form('milestone', 'M-01', good);
        f.remove('key');
        System.assertEquals(400, call(b, 'POST', 'save', null, f).get('_status'), 'every save has its key');
        System.assertEquals(404, call(b, 'POST', 'delete', null, new Map<String, Object>()).get('_status'));
        System.assertEquals(404, call(b, 'GET', 'secrets', null, null).get('_status'));
        System.assertEquals(400, call(b, 'GET', 'one', UserInfo.getUserId(), null).get('_status'));
        Map<String, Object> twice = row(null, null, 'M-01', good, good);
        System.assertEquals(400, call(b, 'POST', 'workbook', null, new Map<String, Object>{ 'rows' => new List<Object>{ twice, twice } }).get('_status'));
        System.assertEquals(400, call(b, 'POST', 'workbook', null, new Map<String, Object>{ 'rows' => new List<Object>() }).get('_status'));
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Roadmap_Item__c]);
    }
}
