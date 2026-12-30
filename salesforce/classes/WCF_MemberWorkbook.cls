/**
 * WCF_MemberWorkbook: the workbook in the lessons, on the member side of the WCF web app (Seth and A.J., Dec 24 2026).
 *
 *   GET  /services/apexrest/wcfmemberworkbook/v1/all?contact=<Contact Id>
 *        Where this member has written, and answers from WCF they haven't opened. Counts only.
 *   GET  /services/apexrest/wcfmemberworkbook/v1/lesson?contact=<Contact Id>&side=class|dogs&n=<number>
 *        One week's or module's prompts, and everything this member wrote in it. A class prompt says which lesson of its week it stands under
 *        ("lesson", WCF_Workbook.lessonNames). A class week also has its service branch cues with
 *        each branch's full list, the branches on this member's own record, and "reading": what that week teaches. Week 7 has "carried": what they
 *        wrote in Weeks 1 to 6 to carry forward.
 *   GET  /services/apexrest/wcfmemberworkbook/v1/book?contact=<Contact Id>
 *        The whole class workbook to look back at: every week's title, everything there is to read, what they carried forward, and what they
 *        wrote in every week, each answer with the lesson its question stands under. For whoever the class side is open to, so people who finished keep it.
 *   POST /services/apexrest/wcfmemberworkbook/v1/save   {"contact","side","n","kind","topic","prompt","entry","slide":{"n","title"},"text","shared"}
 *   POST /services/apexrest/wcfmemberworkbook/v1/remove {"contact","entry"}      gone for good; their own only
 *   POST /services/apexrest/wcfmemberworkbook/v1/seen   {"contact","side","n"}   the answers in this lesson are on their screen
 *
 * WHO. The class side: someone in a Resiliency class, or who finished one (WCF_MemberKnowledge.current). The dogs side:
 * a dog handler, in a module that is open to them (WCF_Training). Anyone else gets "not found".
 *
 * WHO READS IT. WCF staff can read everything written here, and the page says so at the top (Seth, Dec 24 2026). The app sends
 * "shared": true with each save to say its page did. A save from an older page, which promised that notes are private, is
 * refused, so WCF never reads something the member was told it wouldn't (WCF_Workbook).
 *
 * A watch phrase (WCF_Forum's list) only tells the app to show the writer the crisis lines. Nothing is kept about it and
 * nobody is told. Members never get a staff name, or whether anyone else asked the same thing.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by
 * itself, so it runs without sharing on purpose. The app takes the Contact from the signed-in member's own session and
 * checks it on every answer. Contract mirrored in the app's worker/workbook.ts.
 */
@RestResource(urlMapping='/wcfmemberworkbook/v1/*')
global without sharing class WCF_MemberWorkbook {
    static final String BASE = '/wcfmemberworkbook/v1/';
    /** Far more than anyone needs; it only stops a runaway. */
    @TestVisible static Integer entriesMax = 1500;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'all' && r != 'lesson' && r != 'book') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(req.params.get('contact'));
            if (r == 'all') { WCF_Fitness.send(200, all(cid)); return; }
            if (r == 'book') { WCF_Fitness.send(200, book(cid)); return; }
            String n = req.params.get('n');
            if (n == null || !Pattern.matches('\\d{1,2}', n)) throw WCF_Fitness.stop(400, 'bad_details');
            String side = WCF_Workbook.sideIn(req.params.get('side'));
            WCF_Fitness.send(200, lesson(cid, side, WCF_Workbook.lesson(side, Integer.valueOf(n))));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberWorkbook', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = who(b.get('contact'));
            Map<String, Object> out;
            if (r == 'save') out = save(cid, b);
            else if (r == 'remove') out = remove(cid, b);
            else if (r == 'seen') out = seen(cid, b);
            else throw WCF_Fitness.stop(404, 'not_found');
            out.put('contactId', cid);
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberWorkbook', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }

    /** This lesson is open to them, or "not found". */
    static void open(Id cid, String side, Integer n) {
        if (side == 'Class') {
            if (WCF_MemberKnowledge.current(cid) != null) return;
        } else if (WCF_Training.isHandler(cid)) {
            WCF_Training.Person p = WCF_Training.load(cid);
            WCF_Training_Module__c m = p.byNumber.get(n);
            if (m != null && p.state(m) != 'locked') return;
        }
        throw WCF_Fitness.stop(404, 'not_found');
    }

    static Map<String, Object> all(Id cid) {
        Map<String, Map<String, Object>> places = new Map<String, Map<String, Object>>();
        for (WCF_Workbook_Entry__c e : [SELECT Side__c, Number__c, Answered__c, Answer_Seen__c FROM WCF_Workbook_Entry__c WHERE Member__c = :cid ORDER BY Side__c, Number__c LIMIT 2000]) {
            String k = WCF_Workbook.key(e.Side__c, e.Number__c);
            if (!places.containsKey(k)) places.put(k, new Map<String, Object>{ 'side' => WCF_Workbook.side(e.Side__c), 'n' => WCF_Workbook.whole(e.Number__c), 'written' => 0, 'news' => 0 });
            Map<String, Object> p = places.get(k);
            p.put('written', (Integer) p.get('written') + 1);
            if (e.Answered__c && !e.Answer_Seen__c) p.put('news', (Integer) p.get('news') + 1);
        }
        return new Map<String, Object>{ 'contactId' => cid, 'places' => places.values() };
    }

    static Map<String, Object> lesson(Id cid, String side, Integer n) {
        open(cid, side, n);
        List<Object> prompts = new List<Object>(), entries = new List<Object>();
        for (WCF_Workbook_Prompt__c p : WCF_Workbook.prompts(true)) if (WCF_Workbook.fits(p, side, n)) prompts.add(WCF_Workbook.view(p));
        for (WCF_Workbook_Entry__c e : [SELECT Id, Slide_Number__c, Slide_Title__c, Kind__c, Topic__c, Prompt__c, Prompt_Text__c, Body__c, Shared__c, Answered__c, Answer__c, Answer_Seen__c, CreatedDate
                FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = :side AND Number__c = :n ORDER BY CreatedDate DESC, Name DESC LIMIT 500]) entries.add(row(e));
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'side' => WCF_Workbook.side(side), 'n' => n, 'title' => WCF_Workbook.titles().get(WCF_Workbook.key(side, n)),
            'prompts' => prompts, 'entries' => entries };
        if (side != 'Class') return out;
        List<Object> cues = new List<Object>();
        for (WCF_Workbook_Cue__c c : WCF_Workbook.cues()) if (c.Shown__c && (c.Week__c == null || c.Week__c == n)) cues.add(WCF_Workbook.view(c));
        String own = [SELECT Branch_or_Service__c FROM Contact WHERE Id = :cid].Branch_or_Service__c;
        out.put('cues', cues);
        out.put('branches', own == null ? new List<String>() : own.split(';'));
        out.put('reading', WCF_Workbook.reading(n));
        if (n == 7) out.put('carried', carried(cid));
        return out;
    }

    /** The newest entries when there are more than bookMax: "missing" says how many older ones aren't here. */
    @TestVisible static Integer bookMax = 600;
    static Map<String, Object> book(Id cid) {
        open(cid, 'Class', 1);
        Map<String, String> titles = WCF_Workbook.titles();
        List<Object> weeks = new List<Object>(), entries = new List<Object>();
        for (Integer n = 1; n <= 7; n++) weeks.add(new Map<String, Object>{ 'n' => n, 'title' => titles.get(WCF_Workbook.key('Class', n)) });
        for (WCF_Workbook_Entry__c e : [SELECT Id, Number__c, Slide_Number__c, Slide_Title__c, Kind__c, Topic__c, Prompt__c, Prompt__r.Place__c, Prompt__r.Lesson__c, Prompt__r.Number__c, Prompt__r.Shown__c, Prompt_Text__c, Body__c, Shared__c, Answered__c, Answer__c, Answer_Seen__c, CreatedDate
                FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = 'Class' ORDER BY CreatedDate DESC, Name DESC LIMIT :bookMax]) {
            Map<String, Object> r = row(e);
            r.put('n', WCF_Workbook.whole(e.Number__c));
            r.put('place', e.Prompt__c == null ? null : WCF_Workbook.whole(e.Prompt__r.Place__c));
            // The lesson its question stands under, as on that week's own page: while WCF shows the question, and only in its own week.
            r.put('lesson', e.Prompt__c != null && e.Prompt__r.Shown__c && e.Prompt__r.Number__c == e.Number__c ? e.Prompt__r.Lesson__c : null);
            entries.add(r);
        }
        Integer missing = entries.size() < bookMax ? 0 : [SELECT COUNT() FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = 'Class'] - bookMax;
        return new Map<String, Object>{ 'contactId' => cid, 'weeks' => weeks, 'reading' => WCF_Workbook.reading(null), 'carried' => carried(cid), 'entries' => entries, 'missing' => missing };
    }

    /** What they wrote to carry forward, week by week, in their own words. A week without an answer yet is there too. The newest, where one can be written more than once. */
    static List<Object> carried(Id cid) {
        Map<Id, WCF_Workbook_Entry__c> wrote = new Map<Id, WCF_Workbook_Entry__c>();
        for (WCF_Workbook_Entry__c e : [SELECT Prompt__c, Body__c FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = 'Class' AND Prompt__r.Carry__c = true ORDER BY CreatedDate ASC, Name ASC LIMIT 500]) wrote.put(e.Prompt__c, e);
        Map<Integer, List<Object>> weeks = new Map<Integer, List<Object>>();
        for (WCF_Workbook_Prompt__c p : WCF_Workbook.prompts(false)) {
            // One WCF took down stays only for someone who answered it.
            if (!p.Carry__c || p.Side__c != 'Class' || p.Number__c == null || p.Number__c > 6 || !(p.Shown__c || wrote.containsKey(p.Id))) continue;
            Integer w = p.Number__c.intValue();
            if (!weeks.containsKey(w)) weeks.put(w, new List<Object>());
            weeks.get(w).add(new Map<String, Object>{ 'n' => w, 'asked' => p.Text__c, 'text' => wrote.containsKey(p.Id) ? wrote.get(p.Id).Body__c : null });
        }
        List<Object> out = new List<Object>();
        for (Integer w = 1; w <= 6; w++) if (weeks.containsKey(w)) out.addAll(weeks.get(w));
        return out;
    }

    static Map<String, Object> row(WCF_Workbook_Entry__c e) {
        return new Map<String, Object>{ 'id' => e.Id, 'kind' => e.Kind__c, 'topic' => e.Topic__c, 'prompt' => e.Prompt__c, 'asked' => e.Prompt_Text__c,
            'slide' => e.Slide_Number__c == null ? null : new Map<String, Object>{ 'n' => e.Slide_Number__c.intValue(), 'title' => e.Slide_Title__c },
            'text' => e.Body__c, 'shared' => e.Shared__c, 'on' => WCF_Workbook.day(e.CreatedDate), 'answered' => e.Answered__c, 'answer' => e.Answer__c,
            'fresh' => e.Answered__c && !e.Answer_Seen__c };
    }

    // =========================== writing ===========================
    static Map<String, Object> save(Id cid, Map<String, Object> b) {
        String side = WCF_Workbook.sideIn(b.get('side'));
        Integer n = WCF_Workbook.lesson(side, b.get('n'));
        open(cid, side, n);
        String kind = WCF_Fitness.text(b.get('kind'), 20), text = WCF_Fitness.text(b.get('text'), WCF_Workbook.TEXT_MAX), topic = WCF_Fitness.text(b.get('topic'), 40);
        Boolean thought = kind == WCF_Workbook.THOUGHT, answer = kind == WCF_Workbook.ANSWER;
        // A new answer names its prompt, and nothing else names one. A changed answer may come without: once WCF hides a prompt the page has none to name.
        Boolean promptFits = answer ? (b.get('prompt') != null || b.get('entry') != null) : b.get('prompt') == null;
        if (text == null || !(b.get('shared') instanceof Boolean) || !(thought || answer || kind == WCF_Workbook.NOTE || kind == WCF_Workbook.QUESTION)
            || (thought ? !WCF_Workbook.TOPICS.contains(topic) : topic != null) || !promptFits) throw WCF_Fitness.stop(400, 'bad_details');
        // One save at a time for one person, so a double press can't answer a prompt twice.
        List<Contact> hold = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        WCF_Workbook_Entry__c was = b.get('entry') == null ? null : own(cid, b.get('entry'));
        if (was != null) return change(was, side, n, kind, topic, text, b);

        // Sent again because the answer was lost: the entry saved the first time is the answer.
        String saveKey = WCF_SaveOnce.key(b.get('saveKey'), cid);
        if (saveKey != null) for (WCF_Workbook_Entry__c had : [SELECT Id FROM WCF_Workbook_Entry__c WHERE Save_Key__c = :saveKey AND Member__c = :cid]) return saved(had.Id, text);
        WCF_Workbook_Entry__c e = new WCF_Workbook_Entry__c(Member__c = cid, Side__c = side, Number__c = n, Kind__c = kind, Topic__c = topic, Body__c = text, Shared__c = true, Save_Key__c = saveKey);
        if (answer) {
            WCF_Workbook_Prompt__c p = prompt(b.get('prompt'), side, n);
            e.Prompt__c = p.Id;
            e.Prompt_Text__c = p.Text__c;
            if (!p.Again__c && [SELECT COUNT() FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = :side AND Number__c = :n AND Prompt__c = :p.Id] > 0) throw WCF_Fitness.stop(409, 'changed');
        }
        if (b.get('shared') != true) throw WCF_Fitness.stop(409, 'changed');   // their page still says that notes are private
        if (b.get('slide') instanceof Map<String, Object>) {
            Map<String, Object> s = (Map<String, Object>) b.get('slide');
            e.Slide_Number__c = WCF_Fitness.whole(s.get('n'), 1, 200);
            e.Slide_Title__c = WCF_Fitness.text(s.get('title'), WCF_Workbook.SLIDE_MAX);
        }
        if ([SELECT COUNT() FROM WCF_Workbook_Entry__c WHERE Member__c = :cid] >= entriesMax) throw WCF_Fitness.stop(409, 'full');
        insert e;
        return saved(e.Id, text);
    }

    /** New words in something they wrote. Who reads it stays as it was, and so does where it was written. */
    static Map<String, Object> change(WCF_Workbook_Entry__c was, String side, Integer n, String kind, String topic, String text, Map<String, Object> b) {
        if (was.Kind__c != kind || was.Side__c != side || was.Number__c != n || was.Shared__c != b.get('shared')) throw WCF_Fitness.stop(400, 'bad_details');
        if (was.Answered__c) throw WCF_Fitness.stop(409, 'answered');   // the answer belongs to the words staff read
        update new WCF_Workbook_Entry__c(Id = was.Id, Topic__c = topic, Body__c = text);
        return saved(was.Id, text);
    }

    static Map<String, Object> saved(Id eid, String text) {
        WCF_Workbook_Entry__c e = [SELECT Id, Slide_Number__c, Slide_Title__c, Kind__c, Topic__c, Prompt__c, Prompt_Text__c, Body__c, Shared__c, Answered__c, Answer__c, Answer_Seen__c, CreatedDate
            FROM WCF_Workbook_Entry__c WHERE Id = :eid];
        WCF_Forum.Config cfg = WCF_Forum.config();
        return new Map<String, Object>{ 'entry' => row(e), 'support' => cfg.supportNote && WCF_Forum.watched(text, cfg.phrases) };
    }

    static WCF_Workbook_Prompt__c prompt(Object raw, String side, Integer n) {
        Id pid = WCF_Fitness.idOf(raw, WCF_Workbook_Prompt__c.SObjectType);
        if (pid != null) for (WCF_Workbook_Prompt__c p : WCF_Workbook.prompts(true)) if (p.Id == pid && WCF_Workbook.fits(p, side, n)) return p;
        throw WCF_Fitness.stop(404, 'not_found');
    }

    /** One of their own. Someone else's reads the same as none at all. */
    static WCF_Workbook_Entry__c own(Id cid, Object raw) {
        Id eid = WCF_Fitness.idOf(raw, WCF_Workbook_Entry__c.SObjectType);
        List<WCF_Workbook_Entry__c> es = [SELECT Id, Side__c, Number__c, Kind__c, Shared__c, Answered__c FROM WCF_Workbook_Entry__c WHERE Id = :eid AND Member__c = :cid];
        if (eid == null || es.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        return es[0];
    }

    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        WCF_Workbook_Entry__c e = own(cid, b.get('entry'));
        delete e;
        Database.emptyRecycleBin(e);
        return new Map<String, Object>{ 'removed' => true };
    }

    static Map<String, Object> seen(Id cid, Map<String, Object> b) {
        String side = WCF_Workbook.sideIn(b.get('side'));
        Integer n = WCF_Workbook.lesson(side, b.get('n'));
        List<WCF_Workbook_Entry__c> es = [SELECT Id FROM WCF_Workbook_Entry__c WHERE Member__c = :cid AND Side__c = :side AND Number__c = :n AND Answered__c = true AND Answer_Seen__c = false LIMIT 500];
        for (WCF_Workbook_Entry__c e : es) e.Answer_Seen__c = true;
        update es;
        return new Map<String, Object>{ 'seen' => es.size() };
    }
}
