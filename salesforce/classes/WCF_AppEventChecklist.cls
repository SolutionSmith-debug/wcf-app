/**
 * WCF_AppEventChecklist: the checklist on a large event (A.J. and Seth, Dec 28 2026): who owns each item, the day it's due, what
 * shows it's done, and the go or no-go decision at each gate. Always as the signed-in staff member ("with sharing", USER_MODE).
 * Needs WCF_Volunteer_Staff.
 *
 *   GET  /services/apexrest/wcfeventchecklist/v1/one?large=<Plan Id>   the list, and everything written on it
 *   POST /services/apexrest/wcfeventchecklist/v1/save    {"large", "what", "key", ...}: every field that kind has
 *   POST /services/apexrest/wcfeventchecklist/v1/remove  {"large", "what":"decision", "key"}
 * A save or remove answers with the rows again.
 *
 * The items, parts, gates and leads are WCF's internal working template. They are in the static resource WCF_EventChecklist
 * (JSON), never in the repository. A row (WCF_Event_Check__c) holds only what staff wrote about one of them.
 *
 * The rules: an item is Verified only with words that show it, and Not applicable only with a reason. A gate is a Go or Closed
 * only while nothing in it is blocked; over a blocked safety or legal item ("stops" in the list) only a Hold can be recorded.
 * It records a decision a person made: nothing here approves anything. Who saved it, and the day, come from Salesforce.
 * Contract mirrored in the app's worker/event-checklist.ts.
 */
@RestResource(urlMapping='/wcfeventchecklist/v1/*')
global with sharing class WCF_AppEventChecklist {
    public static final String FORM = 'WCF_EventChecklist', FINAL_KEY = 'final';
    static final Integer MAX_QUESTIONS = 100;
    /** What each kind holds, as in src/lib/event-checklist.ts (a test compares them). */
    static final Map<String, List<String>> FIELDS = new Map<String, List<String>>{
        'task' => new List<String>{ 'status', 'person', 'due', 'words' },
        'lead' => new List<String>{ 'person', 'backup' },
        'gate' => new List<String>{ 'status', 'person', 'on', 'words' },
        'measure' => new List<String>{ 'target', 'current', 'on' },
        'decision' => new List<String>{ 'status', 'words', 'person', 'due', 'note' },
        'section' => new List<String>{ 'status', 'words' },
        'about' => new List<String>{ 'words', 'note' }
    };
    static final Map<String, List<String>> STATES = new Map<String, List<String>>{
        'task' => new List<String>{ 'Not started', 'At risk', 'Blocked', 'Verified', 'Not applicable' },
        'gate' => new List<String>{ 'Open', 'Go', 'Conditional', 'Hold', 'Closed' },
        'decision' => new List<String>{ 'Open', 'Settled' },
        'section' => new List<String>{ 'Used', 'Not used' }
    };
    static final Map<String, String> FIELD_OF = new Map<String, String>{ 'status' => 'Status__c', 'person' => 'Person__c', 'backup' => 'Backup__c', 'due' => 'Due__c', 'words' => 'Words__c',
        'note' => 'Note__c', 'target' => 'Target__c', 'current' => 'Current__c', 'on' => 'On__c' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            allowed();
            if (route(req.requestURI) != 'one') throw WCF_AppEventPlan.fail(404, 'not_found');
            WCF_Event_Plan__c p = WCF_AppLargeEvent.largeOf(req.params.get('large'));
            Map<String, Object> o = answer(p);
            o.put('today', WCF_AppEventSignups.day(WCF_AppApi.todayEt()));
            o.put('list', theList());
            WCF_AppEventSignups.send(200, o);
        } catch (Exception e) { WCF_AppEventPlan.trouble(e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            allowed();
            String r = route(req.requestURI);
            if ((r != 'save' && r != 'remove') || !req.params.isEmpty()) throw WCF_AppEventPlan.fail(404, 'not_found');
            Map<String, Object> b;
            try {
                b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString());
            } catch (Exception e) { throw WCF_AppEventPlan.fail(400, 'bad_json'); }
            WCF_Event_Plan__c p = WCF_AppLargeEvent.largeOf(b.get('large'));
            if (r == 'save') save(p, b); else remove(p, b);
            WCF_AppEventSignups.send(200, answer(p));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppEventPlan.trouble(e);
        }
    }

    static void allowed() { if (!Schema.SObjectType.WCF_Event_Check__c.isAccessible()) throw WCF_AppEventPlan.fail(403, 'forbidden'); }
    static String route(String uri) { return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfeventchecklist/v1/').removeEnd('/').toLowerCase(); }

    // =========================== reading ===========================
    @TestVisible static String testList;
    static Map<String, Object> listNow;
    static Map<String, Object> theList() {
        if (listNow != null) return listNow;
        String body = testList;
        if (body == null) {
            List<StaticResource> rs = [SELECT Body FROM StaticResource WHERE Name = :FORM AND NamespacePrefix = null LIMIT 1];
            if (rs.isEmpty()) throw WCF_AppEventPlan.fail(404, 'no_checklist');
            body = rs[0].Body.toString();
        }
        listNow = (Map<String, Object>) JSON.deserializeUntyped(body);
        return listNow;
    }
    static List<Map<String, Object>> part(Map<String, Object> o, String k) {
        List<Map<String, Object>> l = new List<Map<String, Object>>();
        if (o.get(k) instanceof List<Object>) for (Object x : (List<Object>) o.get(k)) l.add((Map<String, Object>) x);
        return l;
    }

    static List<WCF_Event_Check__c> rowsOf(Id plan) {
        return [SELECT Id, Kind__c, Key__c, Status__c, Person__c, Backup__c, Due__c, Words__c, Note__c, Target__c, Current__c, On__c, Done_On__c, Done_By__c
            FROM WCF_Event_Check__c WHERE Event_Plan__c = :plan WITH USER_MODE ORDER BY CreatedDate, Name LIMIT 1000];
    }
    static Map<String, Object> answer(WCF_Event_Plan__c p) {
        List<Object> rows = new List<Object>();
        for (WCF_Event_Check__c r : rowsOf(p.Id)) rows.add(new Map<String, Object>{ 'kind' => r.Kind__c, 'key' => r.Key__c, 'status' => r.Status__c, 'person' => r.Person__c, 'backup' => r.Backup__c,
            'due' => WCF_AppEventSignups.day(r.Due__c), 'words' => r.Words__c, 'note' => r.Note__c, 'target' => r.Target__c, 'current' => r.Current__c, 'on' => WCF_AppEventSignups.day(r.On__c),
            'by' => r.Done_By__c, 'doneOn' => WCF_AppEventSignups.day(r.Done_On__c) });
        return new Map<String, Object>{ 'large' => p.Id, 'rows' => rows };
    }

    // =========================== changing it ===========================
    static void save(WCF_Event_Plan__c p, Map<String, Object> b) {
        String what = b.get('what') instanceof String ? (String) b.get('what') : null, key = b.get('key') instanceof String ? (String) b.get('key') : null;
        if (what == null || !FIELDS.containsKey(what) || key == null || !Pattern.matches('[A-Za-z0-9-]{1,20}', key)) throw WCF_AppEventPlan.fail(400, 'bad_request');
        Set<String> mine = new Set<String>(FIELDS.get(what));
        mine.add('key');
        WCF_AppEventPlan.only(b, mine);
        if (what != 'decision' && !keysOf(what).contains(key)) throw WCF_AppEventPlan.fail(404, 'not_found');

        WCF_Event_Check__c x = new WCF_Event_Check__c(), old;
        for (WCF_Event_Check__c r : rowsOf(p.Id)) if (r.Kind__c == what && r.Key__c.equals(key)) old = r;
        for (String f : FIELDS.get(what)) {
            Object v;
            if (f == 'status') v = stateOf(what, b.get(f));
            else if (f == 'due' || f == 'on') v = dayOf(b, f, p);
            else if (f == 'words') v = words(b);
            else v = WCF_AppEventPlan.line(b, f, f == 'note' ? 255 : 80);
            x.put(FIELD_OF.get(f), v);
        }
        Boolean done = what == 'task' ? x.Status__c == 'Verified' || x.Status__c == 'Not applicable' : what == 'decision' ? x.Status__c == 'Settled' : what == 'gate' && x.Status__c != 'Open';
        if (what == 'task' && done && x.Words__c == null) throw WCF_AppEventPlan.fail(400, 'needs_words');
        if (what == 'decision') {
            if (x.Words__c == null) throw WCF_AppEventPlan.fail(400, 'bad_words');
            if (done && x.Note__c == null) throw WCF_AppEventPlan.fail(400, 'needs_note');
            if (old == null && [SELECT COUNT() FROM WCF_Event_Check__c WHERE Event_Plan__c = :p.Id AND Kind__c = 'decision' WITH USER_MODE] >= MAX_QUESTIONS) throw WCF_AppEventPlan.fail(409, 'too_many');
        }
        if (what == 'gate' && done) decided(p, key, x);

        // The day and the account stay with what they were saved for: a changed word or status is a new mark.
        Boolean same = old != null;
        if (same) for (String f : FIELDS.get(what)) if (old.get(FIELD_OF.get(f)) != x.get(FIELD_OF.get(f))) same = false;
        x.Done_On__c = !done ? null : same ? old.Done_On__c : WCF_AppApi.todayEt();
        x.Done_By__c = !done ? null : same ? old.Done_By__c : UserInfo.getName().left(80);
        if (old != null) { x.Id = old.Id; Database.update(x, AccessLevel.USER_MODE); return; }
        x.Event_Plan__c = p.Id;
        x.Kind__c = what;
        x.Key__c = key;
        x.Unique_Key__c = p.Id + ':' + what + ':' + key;
        Database.insert(x, AccessLevel.USER_MODE);
    }

    /** Who decided and the day; and no Go over something blocked. */
    static void decided(WCF_Event_Plan__c p, String gate, WCF_Event_Check__c x) {
        if (x.Person__c == null || x.On__c == null) throw WCF_AppEventPlan.fail(400, 'needs_person');
        if (x.On__c > WCF_AppApi.todayEt()) throw WCF_AppEventPlan.fail(400, 'bad_day');
        if ((x.Status__c == 'Conditional' || x.Status__c == 'Hold') && x.Words__c == null) throw WCF_AppEventPlan.fail(400, 'needs_note');
        if (x.Status__c == 'Hold') return;
        Map<String, String> now = new Map<String, String>(), parts = new Map<String, String>();
        // Two people at once: the one who comes second reads what the first one saved.
        for (WCF_Event_Check__c r : [SELECT Kind__c, Key__c, Status__c FROM WCF_Event_Check__c WHERE Event_Plan__c = :p.Id AND Kind__c IN ('task', 'section') WITH USER_MODE LIMIT 1000]) (r.Kind__c == 'task' ? now : parts).put(r.Key__c, r.Status__c);
        Set<Object> stops = theList().get('stops') instanceof List<Object> ? new Set<Object>((List<Object>) theList().get('stops')) : new Set<Object>();
        for (Map<String, Object> s : part(theList(), 'sections')) {
            String own = parts.get((String) s.get('id'));
            if (own == null ? s.get('optional') == true : own == 'Not used') continue;
            for (Map<String, Object> t : part(s, 'tasks')) {
                if (now.get((String) t.get('id')) != 'Blocked' || (gate != FINAL_KEY && gate != (t.get('gate') == null ? s.get('gate') : t.get('gate')))) continue;
                if (x.Status__c != 'Conditional' || stops.contains(t.get('lead')) || stops.contains(t.get('also'))) throw WCF_AppEventPlan.fail(409, 'item_blocked');
            }
        }
    }

    static Set<String> keysOf(String what) {
        Set<String> ks = new Set<String>();
        if (what == 'about') ks.add('about');
        else if (what == 'task') { for (Map<String, Object> s : part(theList(), 'sections')) for (Map<String, Object> t : part(s, 'tasks')) ks.add((String) t.get('id')); }
        else for (Map<String, Object> o : part(theList(), what == 'lead' ? 'functions' : what == 'gate' ? 'gates' : what == 'measure' ? 'measures' : 'sections')) ks.add((String) o.get('id'));
        if (what == 'gate') ks.add(FINAL_KEY);
        return ks;
    }

    /** Only an open question can be taken off. Everything else is changed back. */
    static void remove(WCF_Event_Plan__c p, Map<String, Object> b) {
        WCF_AppEventPlan.only(b, new Set<String>{ 'key' });
        String key = b.get('key') instanceof String ? (String) b.get('key') : null;
        if (b.get('what') != 'decision' || key == null) throw WCF_AppEventPlan.fail(400, 'bad_request');
        List<WCF_Event_Check__c> xs = [SELECT Id FROM WCF_Event_Check__c WHERE Event_Plan__c = :p.Id AND Kind__c = 'decision' AND Key__c = :key WITH USER_MODE];
        if (xs.isEmpty()) throw WCF_AppEventPlan.fail(404, 'not_found');
        Database.delete(xs, AccessLevel.USER_MODE);
    }

    static String stateOf(String what, Object raw) {
        for (String s : STATES.get(what)) if (s.equals(raw)) return s;
        throw WCF_AppEventPlan.fail(400, 'bad_status');
    }
    static String words(Map<String, Object> b) {
        Object o = b.get('words');
        if (o == null) return null;
        if (!(o instanceof String) || ((String) o).length() > 1000) throw WCF_AppEventPlan.fail(400, 'bad_words');
        String s = WCF_MemberEvents.text((String) o, 1000);
        return String.isBlank(s) ? null : s;
    }
    /** Within three years of the event: a slip in the year is caught. */
    static Date dayOf(Map<String, Object> b, String k, WCF_Event_Plan__c p) {
        if (b.get(k) == null) return null;
        Date d;
        try { d = Date.valueOf((String) b.get(k)); } catch (Exception e) { d = null; }
        if (d == null || d < p.First_Day__c.addYears(-3) || d > p.First_Day__c.addYears(3)) throw WCF_AppEventPlan.fail(400, k == 'on' ? 'bad_day' : 'bad_' + k);
        return d;
    }

    /** Before a large event is deleted: whether anything was ever marked done or decided on its checklist. */
    public static Boolean marked(Id plan) { return [SELECT COUNT() FROM WCF_Event_Check__c WHERE Event_Plan__c = :plan AND Done_On__c != null] > 0; }
    public static void clear(Id plan) { Database.delete([SELECT Id FROM WCF_Event_Check__c WHERE Event_Plan__c = :plan WITH USER_MODE], AccessLevel.USER_MODE); }
}
