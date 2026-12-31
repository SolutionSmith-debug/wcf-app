/**
 * WCF_SocialService: the way in for messages to WCF's Facebook Page and Instagram account, for the WCF web app (WCF_Social says whose
 * plan it is). The app checks Meta's signature, saves the message here, and only then answers it from its menu.
 *
 *   POST /services/apexrest/wcfsocial/v1/in     {platform, account, sender, key, at, text, files, source}
 *        A message from someone. Saved once, whatever Meta sends again. Answers where the chat stands, and whether these words
 *        matched the watch list (WCF_Forum's): then a safety responder has it from this moment, whatever happens next.
 *   POST /services/apexrest/wcfsocial/v1/after  {message, step, topic, needs, restart, stop, reachBy, reachOk, reachNo, words, name, replies}
 *        What the menu did with it. needs: "now" (a person has to answer), "later" (only if the menu doesn't get there), "no".
 *        Two messages can come seconds apart: the menu's word on the older one never undoes what the newer one asked for.
 *   POST /services/apexrest/wcfsocial/v1/echo   {platform, account, sender, key, at, text, files}
 *        Something WCF wrote in Meta's own inbox: kept here too, and it counts as the answer.
 *   POST /services/apexrest/wcfsocial/v1/gone   {platform, key}       The person took a message back: its words go.
 *   POST /services/apexrest/wcfsocial/v1/tidy   {}                    Words older than a year go. Run daily.
 *
 * A message that is saved and never settled is not lost: it waits for a person after an hour. "key" is a one-way mark of Meta's own id.
 * Files are counted, never kept. Nobody is matched to a record here.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so it runs
 * without sharing on purpose. No answer has a person's words in it, only the address they gave, which the menu reads back to them. Contract mirrored in the app's worker/social-hook.ts.
 */
@RestResource(urlMapping='/wcfsocial/v1/*')
global without sharing class WCF_SocialService {
    static final String BASE = '/wcfsocial/v1/';
    static final Integer TIDY_EACH = 2000;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!new Set<String>{ 'in', 'after', 'echo', 'gone', 'tidy' }.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Fitness.send(200, r == 'in' ? arrived(b) : r == 'after' ? after(b) : r == 'echo' ? echo(b) : r == 'gone' ? gone(b) : tidy(System.now()));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_SocialService', e);
        }
    }

    // =========================== a message comes in ===========================

    static Map<String, Object> arrived(Map<String, Object> b) {
        WCF_Social_Message__c m = message(b);
        WCF_Social_Chat__c c = chat(b);
        Boolean isNew = c.Last_In__c == null, wasClosed = c.Closed_On__c != null, wasWaiting = WCF_Social.waits(c), pending = c.Waits_From__c != null;
        Map<String, Object> out = new Map<String, Object>{ 'chat' => c.Id, 'isNew' => isNew, 'wasClosed' => wasClosed, 'wasWaiting' => wasWaiting, 'pending' => pending, 'before' => WCF_Social.iso(c.Last_In__c),
            'step' => c.Step__c, 'topic' => c.Topic__c, 'stopped' => c.Stopped_On__c != null, 'reachBy' => c.Reach_By__c, 'named' => c.Person_Name__c != null };
        List<WCF_Social_Message__c> had = [SELECT Id, Settled__c, Body__c FROM WCF_Social_Message__c WHERE Key__c = :m.Key__c];
        Boolean watch = watched(m.Body__c);
        if (!had.isEmpty()) {
            // Meta sent it again. What the menu didn't finish the first time it may finish now.
            out.putAll(new Map<String, Object>{ 'message' => had[0].Id, 'fresh' => false, 'settled' => had[0].Settled__c, 'watch' => watch });
            return out;
        }
        if (c.Last_In__c == null || m.At__c > c.Last_In__c) c.Last_In__c = m.At__c;
        if (c.Source__c == null) c.Source__c = WCF_Fitness.text(b.get('source'), WCF_Social.SOURCE_MAX);
        if (wasClosed) {
            c.Closed_On__c = null;
            c.Closed_By__c = null;
            c.Outcome__c = null;
        }
        m.Opens__c = c.Waits_From__c == null;
        m.Due__c = WCF_Social.dueAfter(m.At__c);
        if (watch) {
            if (!WCF_Social.urgent(c)) c.Urgent_On__c = System.now();
            c.Urgent__c = true;
            c.Cleared_On__c = null;
            c.Cleared_By__c = null;
            c.Step__c = WCF_Social.PERSON;
            if (c.Waits_From__c == null || c.Waits_From__c > System.now()) c.Waits_From__c = System.now();
        } else if (c.Waits_From__c == null) c.Waits_From__c = System.now().addMinutes(WCF_Social.MENU_MINUTES);
        m.Chat__c = c.Id;
        m.Way__c = WCF_Social.THEIRS;
        update c;
        insert m;
        out.putAll(new Map<String, Object>{ 'message' => m.Id, 'fresh' => true, 'settled' => false, 'watch' => watch });
        return out;
    }

    /** What the menu did. Safe to say twice: a settled message changes nothing. */
    static Map<String, Object> after(Map<String, Object> b) {
        Id mid = WCF_Fitness.idOf(b.get('message'), WCF_Social_Message__c.SObjectType);
        String step = WCF_Fitness.text(b.get('step'), 12), topic = WCF_Fitness.text(b.get('topic'), 20), needs = WCF_Fitness.text(b.get('needs'), 5), stop = WCF_Fitness.text(b.get('stop'), 5);
        if (mid == null || (step != null && !WCF_Social.STEPS.contains(step)) || (topic != null && !WCF_Social.TOPICS.containsKey(topic)) || !new Set<String>{ 'now', 'later', 'no' }.contains(needs)
            || (stop != null && stop != 'stop' && stop != 'start') || !(b.get('replies') instanceof List<Object>)) throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Social_Message__c> ms = [SELECT Id, Chat__c, Settled__c, Chat__r.Platform__c FROM WCF_Social_Message__c WHERE Id = :mid];
        if (ms.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        WCF_Social_Chat__c c = held(new Set<Id>{ ms[0].Chat__c })[0];
        if (ms[0].Settled__c) return new Map<String, Object>{ 'saved' => false };
        if (b.get('restart') == true) {
            c.Topic__c = null;
            // What they agreed to was for the question before this one.
            c.Reach_By__c = null;
            c.Reach_Ok_On__c = null;
            c.Reach_Words__c = null;
        }
        Boolean newer = false, behind = false, opens = false;
        for (WCF_Social_Message__c n : [SELECT Settled__c FROM WCF_Social_Message__c WHERE Chat__c = :c.Id AND Way__c = :WCF_Social.THEIRS AND Id > :mid LIMIT 50]) {
            newer = true;
            behind = behind || n.Settled__c;
        }
        // Something that needs help now stays with people, whatever the menu thought.
        if (!WCF_Social.urgent(c)) {
            if (step != null && !behind) c.Step__c = step;
            if (topic != null && !behind) c.Topic__c = topic;
            if (needs != 'no') {
                if (c.Waits_From__c == null) opens = true;
                if (needs == 'now' && (c.Waits_From__c == null || c.Waits_From__c > System.now())) c.Waits_From__c = System.now();
                if (c.Waits_From__c == null) c.Waits_From__c = System.now().addMinutes(WCF_Social.MENU_MINUTES);
            } else if (!newer && c.Waits_From__c > System.now()) {
                c.Waits_From__c = null;
                List<WCF_Social_Message__c> opened = [SELECT Id FROM WCF_Social_Message__c WHERE Chat__c = :c.Id AND Opens__c = true AND Answered_On__c = null];
                for (WCF_Social_Message__c o : opened) o.Opens__c = false;
                update opened;
            }
        }
        if (stop == 'stop') c.Stopped_On__c = System.now();
        if (stop == 'start') c.Stopped_On__c = null;
        String reachBy = WCF_Fitness.text(b.get('reachBy'), WCF_Social.REACH_MAX), name = WCF_Fitness.text(b.get('name'), WCF_Social.NAME_MAX);
        if (reachBy != null) {
            c.Reach_By__c = reachBy;
            c.Reach_Ok_On__c = null;
        }
        if (b.get('reachNo') == true) {
            c.Reach_By__c = null;
            c.Reach_Ok_On__c = null;
        }
        if (b.get('reachOk') == true && c.Reach_By__c != null) {
            c.Reach_Ok_On__c = System.now();
            c.Reach_Words__c = WCF_Fitness.text(b.get('words'), 20);
        }
        if (name != null && c.Person_Name__c == null) c.Person_Name__c = name;
        update c;
        Boolean said = false;
        List<WCF_Social_Message__c> rows = new List<WCF_Social_Message__c>();
        for (Object o : (List<Object>) b.get('replies')) {
            if (!(o instanceof Map<String, Object>)) throw WCF_Fitness.stop(400, 'bad_details');
            Map<String, Object> r = (Map<String, Object>) o;
            Boolean ok = r.get('ok') == true;
            said = said || ok;
            // The echo of the same message can get here first: this is what it was.
            String key = ok ? keyOf(ms[0].Chat__r.Platform__c, r.get('key')) : null;
            WCF_Social_Message__c row = key == null ? null : byKey(key);
            if (row == null) row = new WCF_Social_Message__c(Chat__c = c.Id, Key__c = key);
            row.Way__c = WCF_Social.AUTO;
            row.Kind__c = WCF_Fitness.text(r.get('kind'), 20);
            row.Body__c = WCF_Fitness.text(r.get('text'), WCF_Social.BODY_MAX);
            row.At__c = System.now();
            row.State__c = ok ? WCF_Social.SENT : WCF_Social.FAILED;
            rows.add(row);
        }
        upsert rows;
        WCF_Social_Message__c m = new WCF_Social_Message__c(Id = mid, Settled__c = true, Auto_On__c = said ? System.now() : null);
        if (opens) m.Opens__c = true;
        update m;
        return new Map<String, Object>{ 'saved' => true };
    }

    static Map<String, Object> echo(Map<String, Object> b) {
        WCF_Social_Message__c m = message(b);
        WCF_Social_Chat__c c = chat(b);
        if (byKey(m.Key__c) != null) return new Map<String, Object>{ 'saved' => false };
        m.Chat__c = c.Id;
        m.Way__c = WCF_Social.META;
        insert m;
        WCF_Social.answered(c);
        update c;
        return new Map<String, Object>{ 'saved' => true };
    }

    static Map<String, Object> gone(Map<String, Object> b) {
        String key = keyOf(WCF_Fitness.text(b.get('platform'), 12), b.get('key'));
        if (key == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Social_Message__c m = byKey(key);
        if (m != null) update new WCF_Social_Message__c(Id = m.Id, Body__c = null, Files__c = 0, State__c = WCF_Social.GONE);
        return new Map<String, Object>{ 'saved' => m != null };
    }

    @TestVisible static Map<String, Object> tidy(Datetime now) {
        Datetime before = now.addDays(-WCF_Social.KEEP_DAYS);
        List<WCF_Social_Message__c> ms = [SELECT Id FROM WCF_Social_Message__c WHERE At__c < :before AND State__c != :WCF_Social.GONE ORDER BY At__c LIMIT :TIDY_EACH];
        for (WCF_Social_Message__c m : ms) {
            m.Body__c = null;
            m.State__c = WCF_Social.GONE;
        }
        update ms;
        List<WCF_Social_Chat__c> cs = [SELECT Id FROM WCF_Social_Chat__c WHERE Last_In__c < :before AND Reach_By__c != null LIMIT :TIDY_EACH];
        for (WCF_Social_Chat__c c : cs) c.Reach_By__c = null;
        update cs;
        return new Map<String, Object>{ 'cleared' => ms.size(), 'more' => ms.size() == TIDY_EACH };
    }

    // =========================== shared ===========================

    static Boolean watched(String text) { return text != null && WCF_Forum.watched(text, WCF_Forum.config().phrases); }
    /** 64 hex digits: the app's one-way mark of Meta's own id. */
    public static String keyOf(String platform, Object raw) {
        return (platform == 'facebook' || platform == 'instagram') && raw instanceof String && Pattern.matches('[0-9a-f]{64}', (String) raw) ? platform + '|' + (String) raw : null;
    }
    static WCF_Social_Message__c byKey(String key) {
        List<WCF_Social_Message__c> ms = [SELECT Id, Chat__c, Way__c FROM WCF_Social_Message__c WHERE Key__c = :key];
        return ms.isEmpty() ? null : ms[0];
    }
    static WCF_Social_Message__c message(Map<String, Object> b) {
        String key = keyOf(WCF_Fitness.text(b.get('platform'), 12), b.get('key'));
        Object at = b.get('at');
        if (key == null || !(at instanceof Long)) throw WCF_Fitness.stop(400, 'bad_details');
        // Their clock, unless it is ahead of ours.
        Datetime stamp = Datetime.newInstance((Long) at);
        if (stamp > System.now()) stamp = System.now();
        return new WCF_Social_Message__c(Key__c = key, Body__c = WCF_Fitness.text(b.get('text'), WCF_Social.BODY_MAX), Files__c = WCF_Fitness.whole(b.get('files'), 0, 100), At__c = stamp, State__c = WCF_Social.SENT);
    }
    static List<WCF_Social_Chat__c> held(Set<Id> ids) {
        return [SELECT Id, Platform__c, Step__c, Topic__c, Waits_From__c, Last_In__c, Urgent__c, Urgent_On__c, Cleared_On__c, Stopped_On__c, Reach_By__c, Reach_Ok_On__c, Person_Name__c, Closed_On__c, Source__c
            FROM WCF_Social_Chat__c WHERE Id IN :ids FOR UPDATE];
    }
    /** This person's one chat on this platform, made the first time, and held: messages from one person are taken in turns. */
    static WCF_Social_Chat__c chat(Map<String, Object> b) {
        String platform = WCF_Fitness.text(b.get('platform'), 12), account = WCF_Fitness.text(b.get('account'), 40), sender = WCF_Fitness.text(b.get('sender'), 40);
        if (account == null || sender == null || !Pattern.matches('\\d{3,40}', account) || !Pattern.matches('\\d{3,40}', sender) || account == sender) throw WCF_Fitness.stop(400, 'bad_details');
        String key = platform + '|' + account + '|' + sender;
        Map<Id, WCF_Social_Chat__c> found = new Map<Id, WCF_Social_Chat__c>([SELECT Id FROM WCF_Social_Chat__c WHERE Key__c = :key]);
        if (found.isEmpty()) {
            // Two first messages at the same moment: the one that comes second finds what the first one made.
            Database.insert(new WCF_Social_Chat__c(Key__c = key, Platform__c = platform, Sender__c = sender), false);
            found = new Map<Id, WCF_Social_Chat__c>([SELECT Id FROM WCF_Social_Chat__c WHERE Key__c = :key]);
        }
        if (found.isEmpty()) throw WCF_Fitness.stop(503, 'busy');
        return held(found.keySet())[0];
    }
}
