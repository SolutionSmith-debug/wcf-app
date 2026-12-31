/**
 * WCF_AppSocial: Social messages in the Team Room (WCF_Social says whose plan it is). Staff read what people wrote to WCF on Facebook
 * and Instagram, answer there, and add LinkedIn ones by hand.
 *
 *   GET  /services/apexrest/wcfapp/v1/social/list?show=waiting|open|closed
 *   GET  /services/apexrest/wcfapp/v1/social/chat?id=
 *   GET  /services/apexrest/wcfapp/v1/social/numbers                       eight weeks of counts, for leadership
 *   POST /services/apexrest/wcfapp/v1/social/start  {id, text, key}        keeps an answer before the app sends it
 *   POST /services/apexrest/wcfapp/v1/social/done   {message, result, key} what became of it
 *   POST /services/apexrest/wcfapp/v1/social/topic  {id, was, topic}       whose work it is
 *   POST /services/apexrest/wcfapp/v1/social/link   {id, person}           says which record this is, or that it isn't one
 *   POST /services/apexrest/wcfapp/v1/social/close  {id, outcome}
 *   POST /services/apexrest/wcfapp/v1/social/again  {id}                   opens a closed one
 *   POST /services/apexrest/wcfapp/v1/social/clear  {id}                   a safety responder has looked after it
 *   POST /services/apexrest/wcfapp/v1/social/add    {name, topic, text, on, key}      a LinkedIn message that came in
 *   POST /services/apexrest/wcfapp/v1/social/log    {id, way, text, on, key}          what was said since: on LinkedIn, or by email or phone
 *
 * Who sees which: someone on a track, their track's topics. Leadership, all of them. A class facilitator, none. One whose words
 * matched the watch list goes to safety responders alone until one of them has looked after it; leadership is told how many those are.
 * Nobody opens one linked to their own record. No permission set opens the two objects, so the inner class reads and writes them in
 * system mode, after those checks. waiting() is what WCF_AppTodo shows: never a name or a word. Never an agent tool.
 * Access: the WCF_App_User permission set. Contract mirrored in the app's worker/social.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/social/*')
global with sharing class WCF_AppSocial {
    static final String BASE = '/wcfapp/v1/social/';
    @TestVisible static Integer listMax = 300;
    static final Integer MESSAGES = 300, CLOSED_DAYS = 90, WEEK_COUNT = 8, ANSWER_MAX = 1000;
    static final Rows SYS = new Rows();
    static final Set<String> POSTS = new Set<String>{ 'start', 'done', 'topic', 'link', 'close', 'again', 'clear', 'add', 'log' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            staff();
            if (r == 'list') WCF_Fitness.send(200, theList(req.params.get('show')));
            else if (r == 'chat') WCF_Fitness.send(200, whole(mine(req.params.get('id'))));
            else if (r == 'numbers') WCF_Fitness.send(200, numbers());
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppSocial', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            staff();
            if (!POSTS.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Fitness.send(200, r == 'start' ? start(b) : r == 'done' ? done(b) : r == 'topic' ? topic(b) : r == 'link' ? link(b) : r == 'close' ? close(b)
                : r == 'again' ? again(b) : r == 'clear' ? clear(b) : r == 'add' ? add(b) : log(b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppSocial', e);
        }
    }

    // =========================== who sees which ===========================

    static void staff() { if (WCF_AppTracks.classesOnly()) throw WCF_Fitness.stop(403, 'forbidden'); }
    static Boolean leads() { return WCF_AppTracks.held().isEmpty(); }
    static Map<Id, Boolean> isSafety = new Map<Id, Boolean>();
    /** Whoever has a safety response duty. While nobody at WCF has one, leadership, so these are never out of everyone's sight. */
    @TestVisible static Boolean safety() {
        Id me = UserInfo.getUserId();
        if (!isSafety.containsKey(me)) isSafety.put(me, FeatureManagement.checkPermission(WCF_AppSafety.PERM_RESPONDER) || (leads() && WCF_AppSafety.responders().isEmpty()));
        return isSafety.get(me);
    }
    static Boolean sees(WCF_Social_Chat__c c) {
        if (WCF_AppSafety.isOwn(c.Contact__c)) return false;
        if (WCF_Social.urgent(c)) return safety();
        return leads() || WCF_AppTracks.held().contains(WCF_Social.trackOf(c.Topic__c));
    }
    /** One this person may see. Anything else is "not found", so its number says nothing. */
    static WCF_Social_Chat__c mine(Object raw) {
        Id id = WCF_Fitness.idOf(raw, WCF_Social_Chat__c.SObjectType);
        if (id == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Chat__c c = SYS.one(id);
        if (c == null || !sees(c)) throw WCF_Fitness.stop(404, 'not_found');
        return c;
    }
    /** The same, held while it is changed. */
    static WCF_Social_Chat__c hold(Object raw) {
        WCF_Social_Chat__c c = mine(raw);
        SYS.hold(c.Id);
        return SYS.one(c.Id);
    }
    static Set<String> topics() {
        Set<String> out = new Set<String>();
        for (String t : WCF_Social.TOPICS.keySet()) if (WCF_AppTracks.held().contains(WCF_Social.TOPICS.get(t))) out.add(t);
        return out;
    }

    // =========================== reading ===========================

    /** What waits on this person, for Home and Everything waiting. Null for someone who only runs classes. */
    public static List<Object> waiting() {
        if (WCF_AppTracks.classesOnly()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Social_Chat__c c : SYS.waiting(leads(), topics(), safety(), listMax)) {
            if (!sees(c)) continue;
            rows.add(new Map<String, Object>{ 'id' => c.Id, 'platform' => c.Platform__c, 'topic' => c.Topic__c, 'urgent' => WCF_Social.urgent(c),
                'since' => String.valueOf(WCF_Social.etDay(since(c))), 'due' => String.valueOf(due(c)) });
        }
        return rows;
    }
    static Datetime since(WCF_Social_Chat__c c) { return WCF_Social.urgent(c) ? c.Urgent_On__c : c.Waits_From__c; }
    /** Something that may need help now is due the day it came. */
    static Date due(WCF_Social_Chat__c c) { return WCF_Social.urgent(c) ? WCF_Social.etDay(c.Urgent_On__c) : WCF_Social.dueAfter(c.Waits_From__c); }

    static Map<String, Object> theList(String show) {
        if (show != 'waiting' && show != 'open' && show != 'closed') throw WCF_Fitness.stop(400, 'bad_request');
        List<WCF_Social_Chat__c> found = show == 'waiting' ? SYS.waiting(leads(), topics(), safety(), listMax + 1)
            : show == 'open' ? SYS.open(leads(), topics(), safety(), listMax + 1) : SYS.closed(leads(), topics(), System.now().addDays(-CLOSED_DAYS), listMax + 1);
        List<Object> rows = new List<Object>();
        for (WCF_Social_Chat__c c : found) if (rows.size() < listMax && sees(c)) rows.add(row(c));
        return new Map<String, Object>{ 'show' => show, 'items' => rows, 'more' => found.size() > listMax, 'leads' => leads(),
            // Told apart from an empty list: these are with the safety responders.
            'held' => leads() && !safety() ? SYS.urgentCount() : 0, 'today' => String.valueOf(WCF_Social.etDay(System.now())) };
    }
    static Map<String, Object> row(WCF_Social_Chat__c c) {
        Boolean urgent = WCF_Social.urgent(c), waits = WCF_Social.waits(c);
        return new Map<String, Object>{ 'id' => c.Id, 'platform' => c.Platform__c, 'name' => c.Person_Name__c, 'topic' => c.Topic__c, 'urgent' => urgent,
            'since' => urgent || waits ? WCF_Social.iso(since(c)) : null, 'due' => urgent || waits ? String.valueOf(due(c)) : null, 'lastIn' => WCF_Social.iso(c.Last_In__c),
            'closedOn' => WCF_Social.iso(c.Closed_On__c), 'outcome' => c.Outcome__c, 'person' => c.Contact__c == null ? null : c.Contact__r.Name, 'personId' => c.Contact__c };
    }
    static Map<String, Object> whole(WCF_Social_Chat__c c) {
        Map<String, Object> out = row(c);
        List<Object> said = new List<Object>();
        List<WCF_Social_Message__c> ms = SYS.messages(c.Id, MESSAGES + 1);
        // Newest first from Salesforce, oldest first on the page.
        for (Integer i = Math.min(ms.size(), MESSAGES) - 1; i >= 0; i--) {
            WCF_Social_Message__c m = ms[i];
            said.add(new Map<String, Object>{ 'id' => m.Id, 'way' => m.Way__c, 'text' => m.Body__c, 'files' => m.Files__c, 'at' => WCF_Social.iso(m.At__c), 'state' => m.State__c,
                'by' => m.Way__c == WCF_Social.STAFF ? m.CreatedBy.Name : null });
        }
        out.putAll(new Map<String, Object>{ 'messages' => said, 'older' => ms.size() > MESSAGES, 'step' => c.Step__c, 'stopped' => c.Stopped_On__c != null, 'source' => c.Source__c,
            'reachBy' => c.Reach_By__c, 'reachOkOn' => WCF_Social.iso(c.Reach_Ok_On__c), 'closedBy' => c.Closed_By__c == null ? null : c.Closed_By__r.Name,
            'clearedOn' => WCF_Social.iso(c.Cleared_On__c), 'clearedBy' => c.Cleared_By__c == null ? null : c.Cleared_By__r.Name, 'safety' => safety(), 'same' => same(c) });
        return out;
    }
    /** Records with the email address they gave, as this person may see them. A hint for whoever links it: the app never links one itself. */
    static List<Object> same(WCF_Social_Chat__c c) {
        List<Object> out = new List<Object>();
        if (c.Contact__c != null || c.Reach_By__c == null || !c.Reach_By__c.contains('@')) return out;
        String email = c.Reach_By__c;
        try {
            for (Contact p : [SELECT Id, Name FROM Contact WHERE Email = :email WITH USER_MODE ORDER BY CreatedDate LIMIT 6])
                if (!WCF_AppSafety.isOwn(p.Id)) out.add(new Map<String, Object>{ 'id' => p.Id, 'name' => p.Name });
        } catch (System.QueryException e) { return new List<Object>(); }   // their role doesn't open people
        return out;
    }

    /** Counts of messages, never whose: this week and the seven before it, Monday to Sunday. */
    static Map<String, Object> numbers() {
        if (!leads()) throw WCF_Fitness.stop(403, 'forbidden');
        Date today = WCF_Social.etDay(System.now());
        Date monday = today.addDays(-Math.mod(Date.newInstance(1900, 1, 1).daysBetween(today), 7)), first = monday.addDays(-7 * (WEEK_COUNT - 1));
        List<Map<String, Integer>> weeks = new List<Map<String, Integer>>();
        for (Integer i = 0; i < WEEK_COUNT; i++) weeks.add(new Map<String, Integer>());
        Map<String, Integer> byTopic = new Map<String, Integer>();
        // An hour early is enough whatever the clock does: the day is worked out again below.
        for (WCF_Social_Message__c m : SYS.since(Datetime.newInstanceGmt(first, Time.newInstance(0, 0, 0, 0)))) {
            Date d = WCF_Social.etDay(m.At__c);
            if (d < first || d > today) continue;
            Map<String, Integer> w = weeks[first.daysBetween(d) / 7];
            if (m.Way__c != WCF_Social.THEIRS) {
                if (m.State__c == WCF_Social.FAILED) plus(w, 'failed');
                continue;
            }
            plus(w, m.Chat__r.Platform__c);
            if (m.Auto_On__c != null) {
                plus(w, 'auto');
                if (m.Auto_On__c.getTime() - m.At__c.getTime() <= 10000) plus(w, 'fast');
            }
            if (!m.Opens__c) continue;
            plus(w, 'needed');
            plus(byTopic, m.Chat__r.Topic__c == null ? 'none' : m.Chat__r.Topic__c);
            if (m.Answered_On__c == null) plus(w, m.Due__c < today ? 'overdue' : 'waiting');
            else plus(w, WCF_Social.etDay(m.Answered_On__c) <= m.Due__c ? 'onTime' : 'late');
        }
        List<Object> rows = new List<Object>();
        for (Integer i = 0; i < WEEK_COUNT; i++) {
            Map<String, Object> r = new Map<String, Object>{ 'week' => String.valueOf(first.addDays(7 * i)) };
            for (String k : new List<String>{ 'facebook', 'instagram', 'linkedin', 'auto', 'fast', 'needed', 'onTime', 'late', 'waiting', 'overdue', 'failed' }) r.put(k, weeks[i].containsKey(k) ? weeks[i].get(k) : 0);
            rows.add(r);
        }
        return new Map<String, Object>{ 'weeks' => rows, 'topics' => byTopic, 'today' => String.valueOf(today) };
    }
    static void plus(Map<String, Integer> m, String k) { m.put(k, m.containsKey(k) ? m.get(k) + 1 : 1); }

    // =========================== answering ===========================

    static Map<String, Object> start(Map<String, Object> b) {
        String text = WCF_Fitness.text(b.get('text'), ANSWER_MAX), key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (text == null || key == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Chat__c c = hold(b.get('id'));
        if (c.Platform__c == 'linkedin') throw WCF_Fitness.stop(409, 'by_hand');
        WCF_Social_Message__c m = SYS.bySendKey(key);
        // One press is one message with these words, and nothing else can be sent with its key.
        if (m != null && (m.Chat__c != c.Id || m.Body__c != text)) throw WCF_Fitness.stop(400, 'bad_details');
        Boolean fresh = m == null || m.State__c == WCF_Social.FAILED;
        if (fresh) {
            if (c.Closed_On__c != null) throw WCF_Fitness.stop(409, 'closed');
            if (m == null) m = new WCF_Social_Message__c(Chat__c = c.Id, Send_Key__c = key, Way__c = WCF_Social.STAFF, Body__c = text);
            m.State__c = WCF_Social.SENDING;
            m.At__c = System.now();
            SYS.save(m);
        }
        return new Map<String, Object>{ 'message' => m.Id, 'state' => m.State__c, 'fresh' => fresh, 'platform' => c.Platform__c, 'sender' => c.Sender__c, 'lastIn' => WCF_Social.iso(c.Last_In__c) };
    }
    static Map<String, Object> done(Map<String, Object> b) {
        Id mid = WCF_Fitness.idOf(b.get('message'), WCF_Social_Message__c.SObjectType);
        String result = WCF_Fitness.text(b.get('result'), 8);
        if (mid == null || (result != WCF_Social.SENT && result != WCF_Social.FAILED)) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Message__c m = SYS.mySend(mid);
        if (m == null) throw WCF_Fitness.stop(404, 'not_found');
        SYS.hold(m.Chat__c);
        WCF_Social_Chat__c c = SYS.one(m.Chat__c);
        if (m.State__c == WCF_Social.SENDING) {
            m.State__c = result;
            if (result == WCF_Social.SENT) {
                String key = WCF_SocialService.keyOf(c.Platform__c, b.get('key'));
                if (key != null) SYS.dropEcho(key, m.Id);
                m.Key__c = key;
                WCF_Social.answered(c);
                SYS.keep(c);
            }
            SYS.save(m);
        }
        return view(c.Id);
    }

    // =========================== sorting and closing ===========================

    /** The chat as it is now, or null when it has just become someone else's. */
    static Map<String, Object> view(Id id) {
        WCF_Social_Chat__c c = SYS.one(id);
        return new Map<String, Object>{ 'id' => id, 'chat' => sees(c) ? whole(c) : null };
    }
    static Map<String, Object> topic(Map<String, Object> b) {
        String was = WCF_Fitness.text(b.get('was'), 20), topic = topicOf(b.get('topic'));
        WCF_Social_Chat__c c = hold(b.get('id'));
        if (c.Topic__c != was) throw WCF_Fitness.stop(409, 'changed');
        c.Topic__c = topic;
        SYS.keep(c);
        return view(c.Id);
    }
    static String topicOf(Object raw) {
        String t = WCF_Fitness.text(raw, 20);
        if (t == null || !WCF_Social.TOPICS.containsKey(t)) throw WCF_Fitness.stop(400, 'bad_details');
        return t;
    }
    static Map<String, Object> link(Map<String, Object> b) {
        Id person = b.get('person') == null ? null : WCF_Fitness.idOf(b.get('person'), Contact.SObjectType);
        if (b.get('person') != null && person == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Chat__c c = hold(b.get('id'));
        // Only someone this person can open themself, and never their own record.
        if (person != null && !opens(person)) throw WCF_Fitness.stop(404, 'no_person');
        c.Contact__c = person;
        SYS.keep(c);
        return view(c.Id);
    }
    static Boolean opens(Id person) {
        if (WCF_AppSafety.isOwn(person)) return false;
        try { return ![SELECT Id FROM Contact WHERE Id = :person WITH USER_MODE LIMIT 1].isEmpty(); } catch (System.QueryException e) { return false; }
    }
    static Map<String, Object> close(Map<String, Object> b) {
        String outcome = WCF_Fitness.text(b.get('outcome'), 20);
        if (outcome == null || !WCF_Social.OUTCOMES.contains(outcome)) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Chat__c c = hold(b.get('id'));
        if (WCF_Social.urgent(c)) throw WCF_Fitness.stop(409, 'urgent_first');
        if (c.Closed_On__c != null) throw WCF_Fitness.stop(409, 'changed');
        WCF_Social.answered(c);
        c.Closed_On__c = System.now();
        c.Closed_By__c = UserInfo.getUserId();
        c.Outcome__c = outcome;
        SYS.keep(c);
        return view(c.Id);
    }
    static Map<String, Object> again(Map<String, Object> b) {
        WCF_Social_Chat__c c = hold(b.get('id'));
        if (c.Closed_On__c == null) throw WCF_Fitness.stop(409, 'changed');
        c.Closed_On__c = null;
        c.Closed_By__c = null;
        c.Outcome__c = null;
        c.Waits_From__c = System.now();
        SYS.keep(c);
        return view(c.Id);
    }
    static Map<String, Object> clear(Map<String, Object> b) {
        WCF_Social_Chat__c c = hold(b.get('id'));
        if (!WCF_Social.urgent(c)) throw WCF_Fitness.stop(409, 'changed');
        if (!safety()) throw WCF_Fitness.stop(403, 'forbidden');
        c.Cleared_On__c = System.now();
        c.Cleared_By__c = UserInfo.getUserId();
        SYS.keep(c);
        return view(c.Id);
    }

    // =========================== by hand: LinkedIn, or an email or a call ===========================

    static Map<String, Object> add(Map<String, Object> b) {
        String name = WCF_Fitness.text(b.get('name'), WCF_Social.NAME_MAX), text = WCF_Fitness.text(b.get('text'), WCF_Social.BODY_MAX), topic = topicOf(b.get('topic')),
            key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        Datetime at = dayTime(b.get('on'));
        if (name == null || text == null || key == null) throw WCF_Fitness.stop(400, 'bad_details');
        // Sent again because the answer was lost: the first one is the answer.
        WCF_Social_Message__c had = SYS.bySendKey(key);
        if (had != null) return view(had.Chat__c);
        WCF_Social_Chat__c c = new WCF_Social_Chat__c(Key__c = 'linkedin|' + key, Platform__c = 'linkedin', Person_Name__c = name, Topic__c = topic, Step__c = WCF_Social.PERSON, Waits_From__c = at, Last_In__c = at);
        SYS.make(c);
        SYS.save(new WCF_Social_Message__c(Chat__c = c.Id, Send_Key__c = key, Way__c = WCF_Social.THEIRS, Body__c = text, At__c = at, State__c = WCF_Social.SENT, Settled__c = true, Opens__c = true, Due__c = WCF_Social.dueAfter(at)));
        return view(c.Id);
    }
    static Map<String, Object> log(Map<String, Object> b) {
        String way = WCF_Fitness.text(b.get('way'), 8), text = WCF_Fitness.text(b.get('text'), WCF_Social.BODY_MAX), key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        Datetime at = dayTime(b.get('on'));
        if ((way != WCF_Social.THEIRS && way != WCF_Social.STAFF) || text == null || key == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Chat__c c = hold(b.get('id'));
        WCF_Social_Message__c had = SYS.bySendKey(key);
        if (had != null) return view(had.Chat__c);
        if (c.Closed_On__c != null && way == WCF_Social.STAFF) throw WCF_Fitness.stop(409, 'closed');
        Boolean theirs = way == WCF_Social.THEIRS;
        WCF_Social_Message__c m = new WCF_Social_Message__c(Chat__c = c.Id, Send_Key__c = key, Way__c = way, Body__c = text, At__c = at, State__c = WCF_Social.SENT, Settled__c = true);
        if (theirs) {
            m.Opens__c = c.Waits_From__c == null;
            m.Due__c = WCF_Social.dueAfter(at);
            c.Closed_On__c = null;
            c.Closed_By__c = null;
            c.Outcome__c = null;
            if (c.Waits_From__c == null) c.Waits_From__c = at;
            // On Facebook and Instagram this is when they last wrote there, because Meta counts the time to answer from it.
            if (c.Platform__c == 'linkedin' && (c.Last_In__c == null || at > c.Last_In__c)) c.Last_In__c = at;
        } else WCF_Social.answered(c);
        SYS.keep(c);
        SYS.save(m);
        return view(c.Id);
    }
    /** The day it was written, now when that is today: the time of day isn't known here. */
    static Datetime dayTime(Object raw) {
        Date d = WCF_Fitness.dayOf(raw), today = WCF_Social.etDay(System.now());
        if (d > today || d < today.addDays(-60)) throw WCF_Fitness.stop(400, 'bad_details');
        return d == today ? System.now() : Datetime.newInstanceGmt(d, Time.newInstance(17, 0, 0, 0));
    }

    /** No permission set opens the two objects. Every caller has passed the check for what it asks. */
    without sharing class Rows {
        WCF_Social_Chat__c one(Id id) {
            List<WCF_Social_Chat__c> cs = [SELECT Id, Platform__c, Sender__c, Person_Name__c, Contact__c, Contact__r.Name, Topic__c, Step__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c,
                Cleared_By__c, Cleared_By__r.Name, Stopped_On__c, Reach_By__c, Reach_Ok_On__c, Closed_On__c, Closed_By__c, Closed_By__r.Name, Outcome__c, Source__c FROM WCF_Social_Chat__c WHERE Id = :id];
            return cs.isEmpty() ? null : cs[0];
        }
        void hold(Id id) { List<WCF_Social_Chat__c> cs = [SELECT Id FROM WCF_Social_Chat__c WHERE Id = :id FOR UPDATE]; }
        void keep(WCF_Social_Chat__c c) { update c; }
        void make(WCF_Social_Chat__c c) { insert c; }
        void save(WCF_Social_Message__c m) { upsert m; }
        /** Something that may need help comes first, then the longest wait. */
        List<WCF_Social_Chat__c> waiting(Boolean all, Set<String> topics, Boolean urgent, Integer most) {
            List<WCF_Social_Chat__c> out = new List<WCF_Social_Chat__c>();
            if (urgent) out.addAll([SELECT Id, Platform__c, Person_Name__c, Contact__c, Contact__r.Name, Topic__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c, Closed_On__c, Outcome__c
                FROM WCF_Social_Chat__c WHERE Urgent__c = true AND Cleared_On__c = null ORDER BY Urgent_On__c LIMIT :most]);
            for (WCF_Social_Chat__c c : [SELECT Id, Platform__c, Person_Name__c, Contact__c, Contact__r.Name, Topic__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c, Closed_On__c, Outcome__c
                FROM WCF_Social_Chat__c WHERE Closed_On__c = null AND Waits_From__c <= :System.now() AND (Urgent__c = false OR Cleared_On__c != null) ORDER BY Waits_From__c LIMIT 1000])
                if (out.size() < most && (all || topics.contains(c.Topic__c))) out.add(c);
            return out;
        }
        List<WCF_Social_Chat__c> open(Boolean all, Set<String> topics, Boolean urgent, Integer most) {
            List<WCF_Social_Chat__c> out = new List<WCF_Social_Chat__c>();
            for (WCF_Social_Chat__c c : [SELECT Id, Platform__c, Person_Name__c, Contact__c, Contact__r.Name, Topic__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c, Closed_On__c, Outcome__c
                FROM WCF_Social_Chat__c WHERE Closed_On__c = null ORDER BY Last_In__c DESC NULLS LAST LIMIT 1000])
                if (out.size() < most && (WCF_Social.urgent(c) ? urgent : (all || topics.contains(c.Topic__c)))) out.add(c);
            return out;
        }
        List<WCF_Social_Chat__c> closed(Boolean all, Set<String> topics, Datetime back, Integer most) {
            List<WCF_Social_Chat__c> out = new List<WCF_Social_Chat__c>();
            for (WCF_Social_Chat__c c : [SELECT Id, Platform__c, Person_Name__c, Contact__c, Contact__r.Name, Topic__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c, Closed_On__c, Outcome__c
                FROM WCF_Social_Chat__c WHERE Closed_On__c >= :back ORDER BY Closed_On__c DESC LIMIT 1000])
                if (out.size() < most && (all || topics.contains(c.Topic__c))) out.add(c);
            return out;
        }
        Integer urgentCount() { return [SELECT COUNT() FROM WCF_Social_Chat__c WHERE Urgent__c = true AND Cleared_On__c = null]; }
        List<WCF_Social_Message__c> messages(Id chat, Integer most) {
            return [SELECT Id, Way__c, Body__c, Files__c, At__c, State__c, CreatedBy.Name FROM WCF_Social_Message__c WHERE Chat__c = :chat ORDER BY At__c DESC NULLS LAST, Name DESC LIMIT :most];
        }
        List<WCF_Social_Message__c> since(Datetime back) {
            return [SELECT At__c, Way__c, State__c, Auto_On__c, Opens__c, Due__c, Answered_On__c, Chat__r.Platform__c, Chat__r.Topic__c FROM WCF_Social_Message__c WHERE At__c >= :back ORDER BY At__c DESC LIMIT 20000];
        }
        WCF_Social_Message__c bySendKey(String key) {
            List<WCF_Social_Message__c> ms = [SELECT Id, Chat__c, State__c, Body__c FROM WCF_Social_Message__c WHERE Send_Key__c = :key];
            return ms.isEmpty() ? null : ms[0];
        }
        /** Only whoever pressed Send says what became of it. */
        WCF_Social_Message__c mySend(Id id) {
            List<WCF_Social_Message__c> ms = [SELECT Id, Chat__c, State__c FROM WCF_Social_Message__c WHERE Id = :id AND Way__c = :WCF_Social.STAFF AND CreatedById = :UserInfo.getUserId()];
            return ms.isEmpty() ? null : ms[0];
        }
        /** Meta tells the app about every message WCF sends. When that news came first, it is this same message. */
        void dropEcho(String key, Id mine) { delete [SELECT Id FROM WCF_Social_Message__c WHERE Key__c = :key AND Id != :mine]; }
    }
}
