/**
 * WCF_AppWorkbook: the staff page "Workbook questions" of the WCF web app (Seth and A.J., Dec 24 2026): what members ask and
 * say in the lessons, in one place, with a list of the questions WCF keeps getting.
 *
 *   GET  /services/apexrest/wcfworkbook/v1/tabs         which parts of the page this person gets
 *   GET  /services/apexrest/wcfworkbook/v1/questions    questions, unanswered first, and the common questions with how often each was asked
 *   GET  /services/apexrest/wcfworkbook/v1/said         thoughts, and answers to the prompts WCF asked to hear about
 *   GET  /services/apexrest/wcfworkbook/v1/notes        members' notes, and their answers to every other prompt
 *   GET  /services/apexrest/wcfworkbook/v1/said/<side>/<n>, notes/<side>/<n>   the same for one week or module only
 *   GET  /services/apexrest/wcfworkbook/v1/prompts      every prompt, drafts included, and "lessons": each class week's lessons, for whoever works on the class side
 *   GET  /services/apexrest/wcfworkbook/v1/cues         every service branch cue for the class, drafts included
 *   GET  /services/apexrest/wcfworkbook/v1/reading      everything there is to read in the class workbook, drafts included, and the short lessons that stand in it too
 *   POST /services/apexrest/wcfworkbook/v1/answer       {"id","answer":"..."|null,"change"}   null = answered in person. change = it was answered before
 *   POST /services/apexrest/wcfworkbook/v1/faq/link     {"id","faq"}                          put a question with a common one, or take it off (null)
 *   POST /services/apexrest/wcfworkbook/v1/faq/save     {"id","side","question","answer","link"}   link = the member question it was made from
 *   POST /services/apexrest/wcfworkbook/v1/faq/remove   {"id"}
 *   POST /services/apexrest/wcfworkbook/v1/prompts/save {"id","version","side","n","section","text","help","shared","again","carry","lesson","order"}
 *        lesson: the lesson of that class week it stands under, as "lessons" names it (WCF_Workbook.lessonNames), or null. Any other name is refused.
 *   POST /services/apexrest/wcfworkbook/v1/prompts/show | hide | remove   {"id","version"}
 *   POST /services/apexrest/wcfworkbook/v1/cues/save    {"id","version","branch","week","cue","meaning","use","goesWith","order"}
 *   POST /services/apexrest/wcfworkbook/v1/cues/show | hide   {"branch"}   a whole branch at a time
 *   POST /services/apexrest/wcfworkbook/v1/cues/remove  {"id","version"}
 *   POST /services/apexrest/wcfworkbook/v1/reading/save    {"id","version","week","title","when","body","order"}
 *        A new title on the same week goes to the questions that stand under that part too, so none is left behind.
 *   POST /services/apexrest/wcfworkbook/v1/reading/show | hide   {"parts":[{"id","version"}]}   one, or a whole week at a time
 *   POST /services/apexrest/wcfworkbook/v1/reading/remove  {"id","version"}
 *
 * WHO. The class side: the Class planning role (WCF_Class_Staff) and class facilitators. The dogs side: whoever may mark handlers' quizzes
 * (WCF_Training_Staff). A track sees its own side only. Prompts are read by either, the class's branch cues and reading by its own side, and all of them are changed by any admin (WCF_Admins).
 * The short lessons are shown here and changed nowhere in the app: Seth or A.J. says yes to each one's words first.
 *
 * NOTES (Seth, Dec 24 2026: "The back office should be able to read private notes", meaning "super admins, resiliency, program managers /
 * facilitators, and moderators", and "service dogs staff should absolutely have dog lesson notes"): super admins and community moderators read
 * both sides', everyone else the side they work on. noteSides alone says who, so a change of mind is a change there.
 *
 * WHAT THEY GET. Only what members were told WCF can read: every query here says Shared__c = true (WCF_Workbook), and nothing says
 * that older private ones exist, except that a prompt somebody answered can't be deleted. Nobody sees or answers their own, as a participant.
 * A member never learns who answered, and never sees the list of common questions (A.J. and Seth: for the back office).
 *
 * CUT SHORT. Each list holds only so many. "missing" says how many more there are on each side, their own left out (Seth, Dec 28 2026:
 * every long list says how many are missing).
 *
 * Nobody has access to the workbook objects, so the inner class Records reads and writes them past sharing, only after the
 * checks above. Names come only for people the staff member may open in Salesforce; the rest read "A participant" in the app.
 * Contract mirrored in the app's worker/workbook-staff.ts. Staff members' AI agents never get any of it.
 */
@RestResource(urlMapping='/wcfworkbook/v1/*')
global with sharing class WCF_AppWorkbook {
    static final String BASE = '/wcfworkbook/v1/';
    static final Integer FAQ_MAX = 300, PROMPTS_MAX = 600, CUES_MAX = 400, PARTS_MAX = 200;
    @TestVisible static Integer OPEN_MAX = 500, DONE_MAX = 200, SAID_MAX = 600;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!req.params.isEmpty()) throw WCF_Fitness.stop(400, 'bad_request');
            if (r == 'tabs') WCF_Fitness.send(200, tabs());
            else if (r == 'questions') WCF_Fitness.send(200, questions());
            else if (r == 'said' || r.startsWith('said/')) WCF_Fitness.send(200, said(new Lesson(r)));
            else if (r == 'notes' || r.startsWith('notes/')) WCF_Fitness.send(200, notes(new Lesson(r)));
            else if (r == 'prompts') WCF_Fitness.send(200, prompts());
            else if (r == 'cues') WCF_Fitness.send(200, cues());
            else if (r == 'reading') WCF_Fitness.send(200, reading());
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppWorkbook', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req), out;
            if (r == 'answer') out = answer(b);
            else if (r == 'faq/link') out = link(b);
            else if (r == 'faq/save') out = saveFaq(b);
            else if (r == 'faq/remove') out = removeFaq(b);
            else if (r == 'prompts/save') out = savePrompt(b);
            else if (r == 'prompts/show' || r == 'prompts/hide') out = turn(b, r == 'prompts/show');
            else if (r == 'prompts/remove') out = removePrompt(b);
            else if (r == 'cues/save') out = saveCue(b);
            else if (r == 'cues/show' || r == 'cues/hide') out = turnCues(b, r == 'cues/show');
            else if (r == 'cues/remove') out = removeCue(b);
            else if (r == 'reading/save') out = savePart(b);
            else if (r == 'reading/show' || r == 'reading/hide') out = turnParts(b, r == 'reading/show');
            else if (r == 'reading/remove') out = removePart(b);
            else throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppWorkbook', e);
        }
    }

    // =========================== who ===========================
    /** The sides this person works on, as Salesforce keeps them. */
    public static List<String> sides() {
        List<String> out = new List<String>();
        if (WCF_AppNextClass.runs()) out.add('Class');
        if (Schema.sObjectType.WCF_Quiz_Attempt__c.fields.Written_1_Points__c.isUpdateable() && !WCF_AppTracks.closed(WCF_AppTracks.K9)) out.add('Dogs');
        return out;
    }
    static List<String> mine() {
        List<String> s = sides();
        if (s.isEmpty()) throw WCF_Fitness.stop(403, 'forbidden');
        return s;
    }
    /** The one place that says whose notes this person may read. */
    public static List<String> noteSides() {
        if (FeatureManagement.checkPermission(WCF_Admins.SUPER_PERM) || FeatureManagement.checkPermission(WCF_Forum.PERM)) return new List<String>{ 'Class', 'Dogs' };
        return sides();
    }
    static Map<String, Object> tabs() {
        List<String> s = sides(), n = noteSides();
        Boolean admin = WCF_Admins.me();
        if (s.isEmpty() && n.isEmpty() && !admin) throw WCF_Fitness.stop(403, 'forbidden');
        return new Map<String, Object>{ 'sides' => named(s), 'notes' => named(n), 'admin' => admin };
    }
    static List<String> named(List<String> stored) {
        List<String> out = new List<String>();
        for (String s : stored) out.add(WCF_Workbook.side(s));
        return out;
    }

    /** When each unanswered question on this side came in, for Everything waiting. Null = not theirs to work on. */
    public static List<DateTime> waiting(String side) {
        if (!sides().contains(side)) return null;
        List<DateTime> at = new List<DateTime>();
        for (WCF_Workbook_Entry__c e : REC.open(new List<String>{ side }, 1000)) if (!WCF_AppSafety.isOwn(e.Member__c)) at.add(e.CreatedDate);
        return at;
    }

    // =========================== what members ask and say ===========================
    static Map<String, Object> questions() {
        List<String> s = mine();
        List<WCF_Workbook_Entry__c> waiting = REC.open(s, OPEN_MAX), done = REC.done(s, DONE_MAX), all = new List<WCF_Workbook_Entry__c>(waiting);
        all.addAll(done);
        Map<String, String> titles = WCF_Workbook.titles();
        Map<Id, Contact> people = people(all);
        List<Object> rows = new List<Object>();
        for (WCF_Workbook_Entry__c e : all) if (!WCF_AppSafety.isOwn(e.Member__c)) rows.add(question(e, titles, people));
        return new Map<String, Object>{ 'sides' => named(s), 'questions' => rows, 'faqs' => faqs(s), 'missing' => new Map<String, Object>{
            'open' => missing(s, null, waiting, OPEN_MAX, 'open'), 'done' => missing(s, null, done, DONE_MAX, 'done') } };
    }
    /** How many more there are on each side than the list read, without this person's own. Counted only when the list is full. */
    static Map<String, Object> missing(List<String> s, Integer lesson, List<WCF_Workbook_Entry__c> got, Integer most, String kind) {
        Map<String, Integer> n = new Map<String, Integer>();
        for (String side : s) n.put(side, 0);
        if (got.size() >= most) {
            n.putAll(REC.count(s, lesson, kind, WCF_AppSafety.ownContacts()));
            for (WCF_Workbook_Entry__c e : got) if (!WCF_AppSafety.isOwn(e.Member__c)) n.put(e.Side__c, n.get(e.Side__c) - 1);
        }
        Map<String, Object> out = new Map<String, Object>();
        for (String side : s) out.put(WCF_Workbook.side(side), Math.max(0, n.get(side)));
        return out;
    }

    /** The one week or module a list was asked for: "notes/class/3". Every lesson when it names none. */
    class Lesson {
        String side;
        Integer n;
        Lesson(String route) {
            List<String> at = route.split('/');
            if (at.size() == 1) return;
            if (at.size() != 3 || !Pattern.matches('\\d{1,2}', at[2])) throw WCF_Fitness.stop(400, 'bad_details');
            side = WCF_Workbook.sideIn(at[1]);
            n = WCF_Workbook.lesson(side, Integer.valueOf(at[2]));
        }
        /** This person's sides, or the one asked for if it is theirs. */
        List<String> among(List<String> theirs) {
            if (theirs.isEmpty() || (side != null && !theirs.contains(side))) throw WCF_Fitness.stop(403, 'forbidden');
            return side == null ? theirs : new List<String>{ side };
        }
    }
    static Map<String, Object> said(Lesson l) {
        List<String> s = l.among(sides());
        return written('said', sides(), l.n, REC.said(s, l.n, SAID_MAX), s);
    }
    static Map<String, Object> notes(Lesson l) {
        List<String> s = l.among(noteSides());
        return written('notes', noteSides(), l.n, REC.notes(s, l.n, SAID_MAX), s);
    }
    /** theirs: every side this person reads, for the page's choices. s: the ones this list is about. */
    static Map<String, Object> written(String name, List<String> theirs, Integer lesson, List<WCF_Workbook_Entry__c> all, List<String> s) {
        Map<String, String> titles = WCF_Workbook.titles();
        Map<Id, Contact> people = people(all);
        List<Object> rows = new List<Object>();
        for (WCF_Workbook_Entry__c e : all) {
            if (WCF_AppSafety.isOwn(e.Member__c)) continue;
            Map<String, Object> v = row(e, titles, people);
            v.putAll(new Map<String, Object>{ 'kind' => e.Kind__c, 'topic' => e.Topic__c, 'asked' => e.Prompt_Text__c, 'place' => e.Prompt__r == null ? null : WCF_Workbook.whole(e.Prompt__r.Place__c) });
            rows.add(v);
        }
        return new Map<String, Object>{ 'sides' => named(theirs), name => rows, 'missing' => missing(s, lesson, all, SAID_MAX, name) };
    }

    static Map<Id, Contact> people(List<WCF_Workbook_Entry__c> es) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Workbook_Entry__c e : es) ids.add(e.Member__c);
        return new Map<Id, Contact>([SELECT Id, Name FROM Contact WHERE Id IN :ids]);   // as the signed-in person
    }

    static Map<String, Object> row(WCF_Workbook_Entry__c e, Map<String, String> titles, Map<Id, Contact> people) {
        Contact c = people.get(e.Member__c);
        return new Map<String, Object>{ 'id' => e.Id, 'side' => WCF_Workbook.side(e.Side__c), 'n' => WCF_Workbook.whole(e.Number__c), 'title' => titles.get(WCF_Workbook.key(e.Side__c, e.Number__c)),
            'slide' => e.Slide_Number__c == null ? null : new Map<String, Object>{ 'n' => e.Slide_Number__c.intValue(), 'title' => e.Slide_Title__c },
            'personId' => c == null ? null : c.Id, 'person' => c == null ? null : c.Name, 'text' => e.Body__c, 'on' => WCF_Workbook.day(e.CreatedDate) };
    }
    static Map<String, Object> question(WCF_Workbook_Entry__c e, Map<String, String> titles, Map<Id, Contact> people) {
        Map<String, Object> v = row(e, titles, people);
        v.putAll(new Map<String, Object>{ 'answered' => e.Answered__c, 'answer' => e.Answer__c, 'answeredBy' => e.Answered__c ? e.Answered_By__r.Name : null, 'answeredOn' => WCF_Workbook.day(e.Answered_On__c), 'faq' => e.Faq__c });
        return v;
    }

    /** One question a member asked WCF, held for this change. Their own, another side's and a private one all read as none. */
    static WCF_Workbook_Entry__c hold(Object raw) {
        List<String> s = mine();
        Id eid = WCF_Fitness.idOf(raw, WCF_Workbook_Entry__c.SObjectType);
        WCF_Workbook_Entry__c e = eid == null ? null : REC.one(eid, s);
        if (e == null) throw WCF_Fitness.stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(e.Member__c)) throw WCF_Fitness.stop(403, 'own_record');
        return e;
    }
    static Map<String, Object> now(Id eid) {
        WCF_Workbook_Entry__c e = REC.one(eid, sides());
        return new Map<String, Object>{ 'question' => question(e, WCF_Workbook.titles(), people(new List<WCF_Workbook_Entry__c>{ e })), 'faqs' => faqs(sides()) };
    }

    static Map<String, Object> answer(Map<String, Object> b) {
        WCF_Workbook_Entry__c e = hold(b.get('id'));
        String text = WCF_Fitness.text(b.get('answer'), WCF_Workbook.TEXT_MAX);
        if (e.Answered__c != (b.get('change') == true)) throw WCF_Fitness.stop(409, e.Answered__c ? 'answered' : 'changed');
        REC.save(new WCF_Workbook_Entry__c(Id = e.Id, Answered__c = true, Answer__c = text, Answered_By__c = UserInfo.getUserId(), Answered_On__c = System.now(), Answer_Seen__c = false));
        return now(e.Id);
    }

    // =========================== common questions ===========================
    static List<Object> faqs(List<String> s) {
        List<Object> out = new List<Object>();
        List<WCF_Workbook_Faq__c> all = REC.faqs(s, FAQ_MAX);
        Map<Id, AggregateResult> asked = REC.asked(new Map<Id, WCF_Workbook_Faq__c>(all).keySet());
        for (WCF_Workbook_Faq__c f : all) {
            AggregateResult a = asked.get(f.Id);
            out.add(new Map<String, Object>{ 'id' => f.Id, 'side' => WCF_Workbook.side(f.Side__c), 'question' => f.Question__c, 'answer' => f.Answer__c,
                'asked' => a == null ? 0 : (Integer) a.get('n'), 'lastOn' => a == null ? null : WCF_Workbook.day((DateTime) a.get('latest')) });
        }
        return out;
    }
    static WCF_Workbook_Faq__c faq(Object raw) {
        Id fid = WCF_Fitness.idOf(raw, WCF_Workbook_Faq__c.SObjectType);
        if (fid != null) for (WCF_Workbook_Faq__c f : REC.faqs(mine(), 2000)) if (f.Id == fid) return f;
        throw WCF_Fitness.stop(404, 'not_found');
    }

    static Map<String, Object> link(Map<String, Object> b) {
        WCF_Workbook_Entry__c e = hold(b.get('id'));
        Id fid = null;
        if (b.get('faq') != null) {
            WCF_Workbook_Faq__c f = faq(b.get('faq'));
            if (f.Side__c != null && f.Side__c != e.Side__c) throw WCF_Fitness.stop(400, 'bad_details');
            fid = f.Id;
        }
        REC.save(new WCF_Workbook_Entry__c(Id = e.Id, Faq__c = fid));
        return now(e.Id);
    }

    static Map<String, Object> saveFaq(Map<String, Object> b) {
        List<String> s = mine();
        String side = b.get('side') == null ? null : WCF_Workbook.sideIn(b.get('side')), question = WCF_Fitness.text(b.get('question'), WCF_Workbook.QUESTION_MAX);
        if (question == null || (side != null && !s.contains(side))) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Workbook_Faq__c was = b.get('id') == null ? null : faq(b.get('id'));
        WCF_Workbook_Entry__c made = b.get('link') == null ? null : hold(b.get('link'));
        if (made != null && side != null && side != made.Side__c) throw WCF_Fitness.stop(400, 'bad_details');
        if (was == null && REC.faqs(s, FAQ_MAX).size() >= FAQ_MAX) throw WCF_Fitness.stop(409, 'full');
        WCF_Workbook_Faq__c f = new WCF_Workbook_Faq__c(Id = was == null ? null : was.Id, Side__c = side, Question__c = question, Answer__c = WCF_Fitness.text(b.get('answer'), WCF_Workbook.TEXT_MAX));
        REC.save(f);
        if (made != null) REC.save(new WCF_Workbook_Entry__c(Id = made.Id, Faq__c = f.Id));
        return new Map<String, Object>{ 'id' => f.Id, 'faqs' => faqs(s) };
    }
    static Map<String, Object> removeFaq(Map<String, Object> b) {
        WCF_Workbook_Faq__c f = faq(b.get('id'));
        REC.drop(f);   // the questions stay, no longer put with it
        return new Map<String, Object>{ 'id' => f.Id, 'faqs' => faqs(mine()) };
    }

    // =========================== prompts ===========================
    static Map<String, Object> prompts() {
        List<String> s = sides();
        Boolean admin = WCF_Admins.me();
        if (s.isEmpty() && !admin) throw WCF_Fitness.stop(403, 'forbidden');
        List<Object> out = new List<Object>();
        Map<Id, List<Integer>> n = REC.answers(null);
        for (WCF_Workbook_Prompt__c p : WCF_Workbook.prompts(false)) if (admin || p.Side__c == null || s.contains(p.Side__c)) out.add(view(p, n.get(p.Id)));
        // The lessons a class question can stand under: titles from the class workbook, so only for whoever reads that.
        return new Map<String, Object>{ 'sides' => named(s), 'admin' => admin, 'prompts' => out,
            'lessons' => admin || s.contains('Class') ? WCF_Workbook.lessonNames() : new List<Map<String, Object>>() };
    }
    /** answers: only the ones staff can read are counted. used: somebody answered it, so it can't be deleted. */
    static Map<String, Object> view(WCF_Workbook_Prompt__c p, List<Integer> n) {
        Map<String, Object> v = WCF_Workbook.view(p);
        v.putAll(new Map<String, Object>{ 'version' => version(p), 'side' => WCF_Workbook.side(p.Side__c), 'n' => WCF_Workbook.whole(p.Number__c), 'order' => WCF_Workbook.whole(p.Place__c),
            'shown' => p.Shown__c, 'carry' => p.Carry__c, 'answers' => n == null ? 0 : n[1], 'used' => n != null });
        return v;
    }
    static String version(WCF_Workbook_Prompt__c p) {
        List<Object> parts = new List<Object>{ p.Side__c, p.Number__c, p.Section__c, p.Text__c, p.Help__c, p.Shared__c, p.Again__c, p.Carry__c, p.Lesson__c, p.Place__c, p.Shown__c };
        return version(parts);
    }
    static String version(List<Object> parts) { return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(JSON.serialize(parts)))).left(32); }
    static WCF_Workbook_Prompt__c load(Id pid) {
        if (pid != null) for (WCF_Workbook_Prompt__c p : WCF_Workbook.prompts(false)) if (p.Id == pid) return p;
        throw WCF_Fitness.stop(404, 'not_found');
    }
    static WCF_Workbook_Prompt__c holdPrompt(Map<String, Object> b) {
        Id pid = WCF_Fitness.idOf(b.get('id'), WCF_Workbook_Prompt__c.SObjectType);
        WCF_Workbook_Prompt__c p = load(REC.hold(pid) ? pid : null);
        if (version(p) != b.get('version')) throw WCF_Fitness.stop(409, 'changed');
        return p;
    }
    static void admin() { if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden'); }
    static Map<String, Object> nowPrompt(Id pid) { return view(load(pid), REC.answers(pid).get(pid)); }

    static Map<String, Object> savePrompt(Map<String, Object> b) {
        admin();
        WCF_Workbook_Prompt__c was = b.get('id') == null ? null : holdPrompt(b);
        String side = b.get('side') == null ? null : WCF_Workbook.sideIn(b.get('side'));
        WCF_Workbook_Prompt__c p = new WCF_Workbook_Prompt__c(Id = was == null ? null : was.Id, Side__c = side, Number__c = b.get('n') == null ? null : WCF_Workbook.lesson(side, b.get('n')),
            Section__c = WCF_Fitness.text(b.get('section'), WCF_Workbook.SECTION_MAX), Text__c = WCF_Fitness.text(b.get('text'), WCF_Workbook.PROMPT_MAX),
            Help__c = WCF_Fitness.text(b.get('help'), WCF_Workbook.HELP_MAX), Shared__c = b.get('shared') == true, Again__c = b.get('again') == true, Carry__c = b.get('carry') == true,
            Lesson__c = WCF_Fitness.text(b.get('lesson'), WCF_Workbook.TITLE_MAX), Place__c = WCF_Fitness.whole(b.get('order'), 1, 999));
        if (p.Text__c == null || (side == null && p.Number__c != null) || (p.Carry__c && (side != 'Class' || p.Number__c == null || p.Number__c > 6))) throw WCF_Fitness.stop(400, 'bad_details');
        // Under a lesson: only a question for one class week, and only a lesson that week has, by the name the list gave it. One that was already
        // there stays as it is until someone chooses again, so a question whose lesson has gone can still have its words changed.
        if (p.Lesson__c != null) {
            if (side != 'Class' || p.Number__c == null) throw WCF_Fitness.stop(400, 'bad_details');
            Boolean kept = was != null && p.Lesson__c.equals(was.Lesson__c) && was.Number__c == p.Number__c && was.Side__c == side;
            if (!kept && !WCF_Workbook.isLesson(p.Number__c.intValue(), p.Lesson__c)) throw WCF_Fitness.stop(400, 'bad_details');
        }
        if (was == null && WCF_Workbook.prompts(false).size() >= PROMPTS_MAX) throw WCF_Fitness.stop(409, 'full');
        REC.save(p);
        return nowPrompt(p.Id);
    }
    static Map<String, Object> turn(Map<String, Object> b, Boolean toShown) {
        admin();
        WCF_Workbook_Prompt__c p = holdPrompt(b);
        REC.save(new WCF_Workbook_Prompt__c(Id = p.Id, Shown__c = toShown));
        return nowPrompt(p.Id);
    }
    static Map<String, Object> removePrompt(Map<String, Object> b) {
        admin();
        WCF_Workbook_Prompt__c p = holdPrompt(b);
        if (p.Shown__c) throw WCF_Fitness.stop(409, 'changed');
        if (REC.answers(p.Id).containsKey(p.Id)) throw WCF_Fitness.stop(409, 'used');
        REC.drop(p);
        return new Map<String, Object>{ 'removed' => true };
    }

    // =========================== service branch cues ===========================
    static Map<String, Object> cues() {
        Boolean admin = WCF_Admins.me();
        if (!admin && !sides().contains('Class')) throw WCF_Fitness.stop(403, 'forbidden');
        List<Object> out = new List<Object>();
        for (WCF_Workbook_Cue__c c : WCF_Workbook.cues()) {
            Map<String, Object> v = WCF_Workbook.view(c);
            v.putAll(new Map<String, Object>{ 'version' => version(c), 'order' => WCF_Workbook.whole(c.Place__c), 'shown' => c.Shown__c });
            out.add(v);
        }
        return new Map<String, Object>{ 'admin' => admin, 'cues' => out };
    }
    static String version(WCF_Workbook_Cue__c c) {
        return version(new List<Object>{ c.Branch__c, c.Week__c, c.Cue__c, c.Meaning__c, c.Use__c, c.Goes_With__c, c.Place__c, c.Shown__c });
    }
    static WCF_Workbook_Cue__c holdCue(Map<String, Object> b) {
        Id cid = WCF_Fitness.idOf(b.get('id'), WCF_Workbook_Cue__c.SObjectType);
        if (cid != null && REC.holdCue(cid)) for (WCF_Workbook_Cue__c c : WCF_Workbook.cues()) if (c.Id == cid) {
            if (version(c) != b.get('version')) throw WCF_Fitness.stop(409, 'changed');
            return c;
        }
        throw WCF_Fitness.stop(404, 'not_found');
    }
    static String branch(Object raw) {
        if (!(raw instanceof String) || !WCF_Workbook.BRANCHES.contains((String) raw)) throw WCF_Fitness.stop(400, 'bad_details');
        return (String) raw;
    }
    /** A changed one stays as it was, shown or hidden. A new one is hidden until an admin shows its branch. */
    static Map<String, Object> saveCue(Map<String, Object> b) {
        admin();
        WCF_Workbook_Cue__c was = b.get('id') == null ? null : holdCue(b);
        WCF_Workbook_Cue__c c = new WCF_Workbook_Cue__c(Id = was == null ? null : was.Id, Branch__c = branch(b.get('branch')), Week__c = b.get('week') == null ? null : WCF_Fitness.whole(b.get('week'), 1, 7),
            Cue__c = WCF_Fitness.text(b.get('cue'), 40), Meaning__c = WCF_Fitness.text(b.get('meaning'), 255), Use__c = WCF_Fitness.text(b.get('use'), 255), Goes_With__c = WCF_Fitness.text(b.get('goesWith'), 20),
            Place__c = WCF_Fitness.whole(b.get('order'), 1, 999));
        if (c.Cue__c == null || c.Meaning__c == null) throw WCF_Fitness.stop(400, 'bad_details');
        if (was == null && WCF_Workbook.cues().size() >= CUES_MAX) throw WCF_Fitness.stop(409, 'full');
        REC.save(c);
        return cues();
    }
    static Map<String, Object> turnCues(Map<String, Object> b, Boolean toShown) {
        admin();
        String branch = branch(b.get('branch'));
        List<WCF_Workbook_Cue__c> cs = new List<WCF_Workbook_Cue__c>();
        for (WCF_Workbook_Cue__c c : WCF_Workbook.cues()) if (c.Branch__c == branch && c.Shown__c != toShown) cs.add(new WCF_Workbook_Cue__c(Id = c.Id, Shown__c = toShown));
        REC.saveAll(cs);
        return cues();
    }
    static Map<String, Object> removeCue(Map<String, Object> b) {
        admin();
        REC.drop(holdCue(b));
        return cues();
    }

    // =========================== what there is to read ===========================
    static Map<String, Object> reading() {
        Boolean admin = WCF_Admins.me();
        if (!admin && !sides().contains('Class')) throw WCF_Fitness.stop(403, 'forbidden');
        List<Object> out = new List<Object>();
        for (WCF_Workbook_Part__c p : WCF_Workbook.parts()) {
            Map<String, Object> v = WCF_Workbook.view(p);
            v.putAll(new Map<String, Object>{ 'version' => version(p), 'shown' => p.Shown__c });
            out.add(v);
        }
        return new Map<String, Object>{ 'admin' => admin, 'parts' => out, 'lessons' => WCF_Workbook.lessons() };
    }
    static String version(WCF_Workbook_Part__c p) {
        return version(new List<Object>{ p.Week__c, p.Title__c, p.When__c, p.Body__c, p.Place__c, p.Shown__c });
    }
    /** These parts, locked, each as the page that asks last saw it. */
    static List<WCF_Workbook_Part__c> holdParts(List<Object> asked) {
        Map<Id, Object> want = new Map<Id, Object>();
        for (Object o : asked) {
            Map<String, Object> a = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
            Id pid = WCF_Fitness.idOf(a.get('id'), WCF_Workbook_Part__c.SObjectType);
            if (pid == null) throw WCF_Fitness.stop(404, 'not_found');
            want.put(pid, a.get('version'));
        }
        REC.holdParts(want.keySet());
        List<WCF_Workbook_Part__c> out = new List<WCF_Workbook_Part__c>();
        for (WCF_Workbook_Part__c p : WCF_Workbook.parts()) if (want.containsKey(p.Id)) {
            if (version(p) != want.get(p.Id)) throw WCF_Fitness.stop(409, 'changed');
            out.add(p);
        }
        if (out.isEmpty() || out.size() != want.size()) throw WCF_Fitness.stop(404, 'not_found');
        return out;
    }
    /** A changed one stays as it was, shown or hidden. A new one is hidden until an admin shows it. */
    static Map<String, Object> savePart(Map<String, Object> b) {
        admin();
        WCF_Workbook_Part__c was = b.get('id') == null ? null : holdParts(new List<Object>{ b })[0];
        WCF_Workbook_Part__c p = new WCF_Workbook_Part__c(Id = was == null ? null : was.Id, Week__c = b.get('week') == null ? null : WCF_Fitness.whole(b.get('week'), 1, 7),
            Title__c = WCF_Fitness.text(b.get('title'), WCF_Workbook.TITLE_MAX), When__c = WCF_Fitness.text(b.get('when'), WCF_Workbook.WHEN_MAX), Body__c = WCF_Fitness.text(b.get('body'), WCF_Workbook.BODY_MAX),
            Place__c = WCF_Fitness.whole(b.get('order'), 1, 999));
        if (p.Title__c == null || p.Body__c == null) throw WCF_Fitness.stop(400, 'bad_details');
        if (was == null && WCF_Workbook.parts().size() >= PARTS_MAX) throw WCF_Fitness.stop(409, 'full');
        // A new title on the same week: the questions that stand under this part go with it. Not when another part of that week still has the old
        // title. A part moved to another week leaves its questions in theirs, where the Prompts tab says their lesson isn't there.
        Boolean renamed = was != null && was.Week__c != null && was.Week__c == p.Week__c && !was.Title__c.equals(p.Title__c);   // equals: a capital letter counts
        if (renamed) for (WCF_Workbook_Part__c other : WCF_Workbook.parts()) if (other.Id != was.Id && other.Week__c == was.Week__c && was.Title__c.equals(other.Title__c)) renamed = false;
        REC.save(p);
        if (renamed) REC.rename(was.Week__c, was.Title__c, p.Title__c);
        return reading();
    }
    static Map<String, Object> turnParts(Map<String, Object> b, Boolean toShown) {
        admin();
        if (!(b.get('parts') instanceof List<Object>)) throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Workbook_Part__c> ps = new List<WCF_Workbook_Part__c>();
        for (WCF_Workbook_Part__c p : holdParts((List<Object>) b.get('parts'))) ps.add(new WCF_Workbook_Part__c(Id = p.Id, Shown__c = toShown));
        REC.saveParts(ps);
        return reading();
    }
    static Map<String, Object> removePart(Map<String, Object> b) {
        admin();
        WCF_Workbook_Part__c p = holdParts(new List<Object>{ b })[0];
        if (p.Shown__c) throw WCF_Fitness.stop(409, 'changed');   // hide it first
        REC.drop(p);
        return reading();
    }

    static final Records REC = new Records();
    /** The workbook objects, which nobody has access to of their own. Reached only after the checks above, and never a private entry's words. */
    without sharing class Records {
        /** Unanswered questions, the longest wait first. */
        List<WCF_Workbook_Entry__c> open(List<String> s, Integer most) {
            return [SELECT Id, Member__c, Side__c, Number__c, Slide_Number__c, Slide_Title__c, Body__c, CreatedDate, Answered__c, Answer__c, Answered_On__c, Answered_By__r.Name, Faq__c
                FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND Kind__c = :WCF_Workbook.QUESTION AND Answered__c = false AND Side__c IN :s ORDER BY CreatedDate ASC, Name ASC LIMIT :most];
        }
        List<WCF_Workbook_Entry__c> done(List<String> s, Integer most) {
            return [SELECT Id, Member__c, Side__c, Number__c, Slide_Number__c, Slide_Title__c, Body__c, CreatedDate, Answered__c, Answer__c, Answered_On__c, Answered_By__r.Name, Faq__c
                FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND Kind__c = :WCF_Workbook.QUESTION AND Answered__c = true AND Side__c IN :s ORDER BY Answered_On__c DESC, Name DESC LIMIT :most];
        }
        /** n null = every lesson: the numbers on both sides run from 0 to 19. */
        List<Integer> lessons(Integer n) {
            List<Integer> out = new List<Integer>();
            for (Integer i = 0; i < 20; i++) if (n == null || i == n) out.add(i);
            return out;
        }
        List<WCF_Workbook_Entry__c> said(List<String> s, Integer n, Integer most) {
            return [SELECT Id, Member__c, Side__c, Number__c, Slide_Number__c, Slide_Title__c, Kind__c, Topic__c, Prompt_Text__c, Prompt__r.Place__c, Body__c, CreatedDate
                FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND (Kind__c = :WCF_Workbook.THOUGHT OR (Kind__c = :WCF_Workbook.ANSWER AND Prompt__r.Shared__c = true)) AND Side__c IN :s AND Number__c IN :lessons(n) ORDER BY CreatedDate DESC, Name DESC LIMIT :most];
        }
        List<WCF_Workbook_Entry__c> notes(List<String> s, Integer n, Integer most) {
            return [SELECT Id, Member__c, Side__c, Number__c, Slide_Number__c, Slide_Title__c, Kind__c, Topic__c, Prompt_Text__c, Prompt__r.Place__c, Body__c, CreatedDate
                FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND (Kind__c = :WCF_Workbook.NOTE OR (Kind__c = :WCF_Workbook.ANSWER AND (Prompt__c = null OR Prompt__r.Shared__c = false))) AND Side__c IN :s AND Number__c IN :lessons(n)
                ORDER BY CreatedDate DESC, Name DESC LIMIT :most];
        }
        /** How many there are on each side of what open, done, said and notes read, without these people's: the same rules as those four. */
        Map<String, Integer> count(List<String> s, Integer n, String kind, Set<Id> own) {
            List<AggregateResult> all;
            if (kind == 'open' || kind == 'done') all = [SELECT Side__c s, COUNT(Id) n FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND Kind__c = :WCF_Workbook.QUESTION AND Answered__c = :(kind == 'done') AND Side__c IN :s AND Member__c NOT IN :own GROUP BY Side__c];
            else if (kind == 'said') all = [SELECT Side__c s, COUNT(Id) n FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND (Kind__c = :WCF_Workbook.THOUGHT OR (Kind__c = :WCF_Workbook.ANSWER AND Prompt__r.Shared__c = true)) AND Side__c IN :s AND Number__c IN :lessons(n) AND Member__c NOT IN :own GROUP BY Side__c];
            else all = [SELECT Side__c s, COUNT(Id) n FROM WCF_Workbook_Entry__c WHERE Shared__c = true AND (Kind__c = :WCF_Workbook.NOTE OR (Kind__c = :WCF_Workbook.ANSWER AND (Prompt__c = null OR Prompt__r.Shared__c = false))) AND Side__c IN :s AND Number__c IN :lessons(n) AND Member__c NOT IN :own GROUP BY Side__c];
            Map<String, Integer> out = new Map<String, Integer>();
            for (AggregateResult a : all) out.put((String) a.get('s'), (Integer) a.get('n'));
            return out;
        }
        WCF_Workbook_Entry__c one(Id eid, List<String> s) {
            List<WCF_Workbook_Entry__c> es = [SELECT Id, Member__c, Side__c, Number__c, Slide_Number__c, Slide_Title__c, Body__c, CreatedDate, Answered__c, Answer__c, Answered_On__c, Answered_By__c, Faq__c
                FROM WCF_Workbook_Entry__c WHERE Id = :eid AND Shared__c = true AND Kind__c = :WCF_Workbook.QUESTION AND Side__c IN :s FOR UPDATE];
            if (es.isEmpty()) return null;
            // A locked row can't bring a name with it.
            if (es[0].Answered_By__c != null) es[0].Answered_By__r = [SELECT Id, Name FROM User WHERE Id = :es[0].Answered_By__c];
            return es[0];
        }
        List<WCF_Workbook_Faq__c> faqs(List<String> s, Integer most) {
            return [SELECT Id, Side__c, Question__c, Answer__c FROM WCF_Workbook_Faq__c WHERE Side__c = null OR Side__c IN :s ORDER BY CreatedDate DESC LIMIT :most];
        }
        Map<Id, AggregateResult> asked(Set<Id> ids) {
            Map<Id, AggregateResult> out = new Map<Id, AggregateResult>();
            for (AggregateResult a : [SELECT Faq__c f, COUNT(Id) n, MAX(CreatedDate) latest FROM WCF_Workbook_Entry__c WHERE Faq__c IN :ids AND Shared__c = true GROUP BY Faq__c]) out.put((Id) a.get('f'), a);
            return out;
        }
        /** How many answers each prompt has, and how many of those staff can read. pid null = every prompt. */
        Map<Id, List<Integer>> answers(Id pid) {
            Map<Id, List<Integer>> out = new Map<Id, List<Integer>>();
            for (AggregateResult a : [SELECT Prompt__c p, Shared__c s, COUNT(Id) n FROM WCF_Workbook_Entry__c WHERE Prompt__c != null GROUP BY Prompt__c, Shared__c]) {
                Id p = (Id) a.get('p');
                if (pid != null && p != pid) continue;
                if (!out.containsKey(p)) out.put(p, new List<Integer>{ 0, 0 });
                out.get(p)[0] += (Integer) a.get('n');
                if (a.get('s') == true) out.get(p)[1] += (Integer) a.get('n');
            }
            return out;
        }
        Boolean hold(Id pid) { return ![SELECT Id FROM WCF_Workbook_Prompt__c WHERE Id = :pid FOR UPDATE].isEmpty(); }
        Boolean holdCue(Id cid) { return ![SELECT Id FROM WCF_Workbook_Cue__c WHERE Id = :cid FOR UPDATE].isEmpty(); }
        void saveAll(List<WCF_Workbook_Cue__c> cs) { update cs; }
        void holdParts(Set<Id> ids) { List<WCF_Workbook_Part__c> held = [SELECT Id FROM WCF_Workbook_Part__c WHERE Id IN :ids FOR UPDATE]; }
        void saveParts(List<WCF_Workbook_Part__c> ps) { update ps; }
        /** The questions that stand under a part of one class week, by its title, now under its new one. */
        void rename(Decimal week, String was, String title) {
            List<WCF_Workbook_Prompt__c> ps = new List<WCF_Workbook_Prompt__c>();
            for (WCF_Workbook_Prompt__c p : [SELECT Id, Lesson__c FROM WCF_Workbook_Prompt__c WHERE Side__c = 'Class' AND Number__c = :week AND Lesson__c = :was FOR UPDATE]) if (was.equals(p.Lesson__c)) {
                p.Lesson__c = title;
                ps.add(p);
            }
            update ps;
        }
        void save(SObject r) { if (r.Id == null) insert r; else update r; }
        void drop(SObject r) { delete r; }
    }
}
