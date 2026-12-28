/** WCF_AppEventChecklist: the checklist on a large event. The list, the people and the event are made up. */
@IsTest
private class WCF_AppEventChecklistTest {
    static final List<String> PLANNER = new List<String>{ WCF_AppTestRoles.APP, 'WCF_Volunteer_Staff' };
    static final String SMALL = '{"version":"test","functions":[{"id":"run","name":"Running it"},{"id":"care","name":"Safety"}],"stops":["care"],"gates":[{"id":"A","from":-90,"to":-30},{"id":"B","from":-30,"to":0}],'
        + '"measures":[{"id":"net","name":"Left over"}],"sections":[{"id":"p1","gate":"A","tasks":[{"id":"p1-1","lead":"run","days":-60},{"id":"p1-2","lead":"run","also":"care","days":-60}]},'
        + '{"id":"p2","gate":"A","optional":true,"tasks":[{"id":"p2-1","lead":"run","days":-9},{"id":"p2-2","lead":"run","gate":"B","days":0}]}]}';

    static Id weekend(String name) {
        WCF_Event_Plan__c g = new WCF_Event_Plan__c(Title__c = name, First_Day__c = WCF_AppApi.todayEt().addDays(40), Last_Day__c = WCF_AppApi.todayEt().addDays(41));
        insert g;
        return g.Id;
    }
    static Map<String, Object> run(String method, String cls, String path, Map<String, String> params, Object body, Integer expect) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/' + cls + '/v1/' + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (body != null) req.requestBody = Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (cls == 'wcflargeevent') WCF_AppLargeEvent.doPost();
        else if (method == 'GET') WCF_AppEventChecklist.doGet();
        else WCF_AppEventChecklist.doPost();
        String said = RestContext.response.responseBody.toString();
        System.assertEquals(expect, RestContext.response.statusCode, path + ' ' + said);
        return (Map<String, Object>) JSON.deserializeUntyped(said);
    }
    static Map<String, Object> open(Id g, Integer expect) { return run('GET', 'wcfeventchecklist', 'one', new Map<String, String>{ 'large' => g }, null, expect); }
    static Map<String, Object> save(Id g, String what, String key, Map<String, Object> b, Integer expect) {
        Map<String, Object> all = b.clone();
        all.putAll(new Map<String, Object>{ 'large' => g, 'what' => what, 'key' => key });
        return run('POST', 'wcfeventchecklist', 'save', null, all, expect);
    }
    static void refused(Id g, String what, String key, Map<String, Object> b, Integer status, String code) { System.assertEquals(code, save(g, what, key, b, status).get('error')); }
    static Map<String, Object> row(Map<String, Object> a, String kind, String key) {
        for (Object o : (List<Object>) a.get('rows')) if (((Map<String, Object>) o).get('kind') == kind && ((Map<String, Object>) o).get('key') == key) return (Map<String, Object>) o;
        return null;
    }
    static Map<String, Object> state(String s) { return new Map<String, Object>{ 'status' => s }; }
    static Map<String, Object> state(String s, String words) { return new Map<String, Object>{ 'status' => s, 'words' => words }; }
    static Map<String, Object> decided(String s, String words) { return new Map<String, Object>{ 'status' => s, 'person' => 'Sample Sponsor', 'on' => String.valueOf(WCF_AppApi.todayEt()), 'words' => words }; }

    @IsTest static void onlyEventStaffAndOnlyLargeEvents() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend');
        System.runAs(WCF_AppTestRoles.onTrack('nocheck', 'WCF_Canine_Track')) {
            open(g, 403);
            save(g, 'about', 'about', new Map<String, Object>{ 'words' => 'x' }, 403);
        }
        System.runAs(WCF_AppTestRoles.staff('check', PLANNER)) {
            Map<String, Object> a = open(g, 200);
            System.assertEquals(String.valueOf(g), a.get('large'));
            System.assertEquals('test', ((Map<String, Object>) a.get('list')).get('version'));
            System.assertEquals(0, ((List<Object>) a.get('rows')).size());
            open(null, 404);
            run('GET', 'wcfeventchecklist', 'other', null, null, 404);
            run('POST', 'wcfeventchecklist', 'other', null, '{}', 404);
            run('POST', 'wcfeventchecklist', 'save', null, 'not json', 400);
        }
    }

    @IsTest static void anItemNeedsProof() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend');
        String due = String.valueOf(WCF_AppApi.todayEt().addDays(5));
        System.runAs(WCF_AppTestRoles.staff('proof', PLANNER)) {
            refused(g, 'task', 'p1-1', state('Verified'), 400, 'needs_words');
            refused(g, 'task', 'p1-1', state('Not applicable', '  '), 400, 'needs_words');
            refused(g, 'task', 'p1-1', state('Go'), 400, 'bad_status');
            refused(g, 'task', 'p9-9', state('Blocked'), 404, 'not_found');
            refused(g, 'task', 'p1-1', new Map<String, Object>{ 'status' => 'Blocked', 'due' => '2001-01-01' }, 400, 'bad_due');
            refused(g, 'task', 'p1-1', new Map<String, Object>{ 'status' => 'Blocked', 'backup' => 'x' }, 400, 'bad_request');
            refused(g, 'nothing', 'p1-1', state('Blocked'), 400, 'bad_request');
            refused(g, 'task', 'p1-1', state('Blocked', 'x'.repeat(1001)), 400, 'bad_words');
            Map<String, Object> b = state('Verified', 'Folder, page 2');
            b.put('person', 'Pat Sample');
            b.put('due', due);
            Map<String, Object> r = row(save(g, 'task', 'p1-1', b, 200), 'task', 'p1-1');
            System.assertEquals(due, r.get('due'));
            System.assertEquals(UserInfo.getName(), r.get('by'));
            System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), r.get('doneOn'));
            r = row(save(g, 'task', 'p1-1', state('At risk'), 200), 'task', 'p1-1');
            System.assertEquals(null, r.get('doneOn'), 'no longer done');
            System.assertEquals(null, r.get('person'), 'a save holds every field');
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Event_Check__c], 'one row for one item');
    }

    /** Saving the same thing again keeps the first day and account; new words are a new mark. */
    @IsTest static void theMarkStaysWithItsWords() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend');
        insert new WCF_Event_Check__c(Event_Plan__c = g, Kind__c = 'task', Key__c = 'p1-1', Unique_Key__c = g + ':task:p1-1', Status__c = 'Verified', Words__c = 'Page 1', Done_On__c = WCF_AppApi.todayEt().addDays(-9), Done_By__c = 'Sample Before');
        System.runAs(WCF_AppTestRoles.staff('mark', PLANNER)) {
            System.assertEquals('Sample Before', row(save(g, 'task', 'p1-1', state('Verified', 'Page 1'), 200), 'task', 'p1-1').get('by'));
            System.assertEquals(UserInfo.getName(), row(save(g, 'task', 'p1-1', state('Verified', 'Page 2'), 200), 'task', 'p1-1').get('by'));
        }
    }

    @IsTest static void noGoOverSomethingBlocked() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend');
        System.runAs(WCF_AppTestRoles.staff('gate', PLANNER)) {
            refused(g, 'gate', 'A', state('Go'), 400, 'needs_person');
            Map<String, Object> later = decided('Go', null);
            later.put('on', String.valueOf(WCF_AppApi.todayEt().addDays(1)));
            refused(g, 'gate', 'A', later, 400, 'bad_day');
            refused(g, 'gate', 'A', decided('Hold', null), 400, 'needs_note');
            save(g, 'task', 'p1-1', state('Blocked'), 200);
            refused(g, 'gate', 'A', decided('Go', null), 409, 'item_blocked');
            refused(g, 'gate', 'final', decided('Closed', null), 409, 'item_blocked');
            save(g, 'gate', 'B', decided('Go', null), 200);
            save(g, 'gate', 'A', decided('Conditional', 'Only once the hotel signs'), 200);
            save(g, 'task', 'p1-2', state('Blocked'), 200);
            refused(g, 'gate', 'A', decided('Conditional', 'Go anyway'), 409, 'item_blocked');
            Map<String, Object> r = row(save(g, 'gate', 'A', decided('Hold', 'No first aid yet'), 200), 'gate', 'A');
            System.assertEquals('Hold', r.get('status'));
            System.assertEquals(UserInfo.getName(), r.get('by'));
            for (String k : new List<String>{ 'p1-1', 'p1-2' }) save(g, 'task', k, state('Verified', 'Done'), 200);
            save(g, 'gate', 'A', decided('Go', null), 200);
            System.assertEquals(null, row(save(g, 'gate', 'A', state('Open'), 200), 'gate', 'A').get('by'));
        }
    }

    /** A part that isn't used holds nothing up. */
    @IsTest static void anOptionalPartCountsOnlyWhenUsed() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend');
        System.runAs(WCF_AppTestRoles.staff('option', PLANNER)) {
            save(g, 'task', 'p2-2', state('Blocked'), 200);
            save(g, 'gate', 'B', decided('Go', null), 200);
            save(g, 'section', 'p2', state('Used'), 200);
            refused(g, 'gate', 'B', decided('Go', 'Again'), 409, 'item_blocked');
            save(g, 'gate', 'A', decided('Go', null), 200);
            save(g, 'section', 'p2', state('Not used', 'No games this year'), 200);
            save(g, 'gate', 'final', decided('Go', null), 200);
        }
    }

    @IsTest static void leadsScoresAndQuestions() {
        WCF_AppEventChecklist.testList = SMALL;
        Id g = weekend('Sample Weekend'), other = weekend('Sample Other');
        System.runAs(WCF_AppTestRoles.staff('rest', PLANNER)) {
            System.assertEquals('Bo Sample', row(save(g, 'lead', 'run', new Map<String, Object>{ 'person' => 'Pat Sample', 'backup' => 'Bo Sample' }, 200), 'lead', 'run').get('backup'));
            System.assertEquals('60', row(save(g, 'measure', 'net', new Map<String, Object>{ 'target' => '60', 'current' => null, 'on' => null }, 200), 'measure', 'net').get('target'));
            refused(g, 'decision', 'q1', state('Open'), 400, 'bad_words');
            save(g, 'decision', 'q1', state('Open', 'Rent a tent?'), 200);
            refused(g, 'decision', 'q1', state('Settled', 'Rent a tent?'), 400, 'needs_note');
            run('POST', 'wcfeventchecklist', 'remove', null, new Map<String, Object>{ 'large' => other, 'what' => 'decision', 'key' => 'q1' }, 404);
            run('POST', 'wcfeventchecklist', 'remove', null, new Map<String, Object>{ 'large' => g, 'what' => 'lead', 'key' => 'run' }, 400);
            Map<String, Object> a = run('POST', 'wcfeventchecklist', 'remove', null, new Map<String, Object>{ 'large' => g, 'what' => 'decision', 'key' => 'q1' }, 200);
            System.assertEquals(null, row(a, 'decision', 'q1'));
            System.assertEquals(0, ((List<Object>) open(other, 200).get('rows')).size(), 'each large event has its own');
        }
    }

    @IsTest static void whatWasDoneKeepsTheEvent() {
        WCF_AppEventChecklist.testList = SMALL;
        Id kept = weekend('Sample Kept'), mistake = weekend('Sample Mistake');
        System.runAs(WCF_AppTestRoles.staff('drop', PLANNER)) {
            save(kept, 'task', 'p1-1', state('Verified', 'Page 1'), 200);
            save(mistake, 'lead', 'run', new Map<String, Object>{ 'person' => 'Pat Sample', 'backup' => null }, 200);
            run('POST', 'wcflargeevent', 'remove', null, new Map<String, Object>{ 'large' => kept, 'what' => 'large' }, 409);
            run('POST', 'wcflargeevent', 'remove', null, new Map<String, Object>{ 'large' => mistake, 'what' => 'large' }, 200);
        }
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Event_Plan__c]);
    }

    @IsTest static void withoutTheListItSaysSo() {
        if (![SELECT Id FROM StaticResource WHERE Name = :WCF_AppEventChecklist.FORM AND NamespacePrefix = null].isEmpty()) return;
        Id g = weekend('Sample Weekend');
        System.runAs(WCF_AppTestRoles.staff('nolist', PLANNER)) { System.assertEquals('no_checklist', open(g, 404).get('error')); }
    }
}
