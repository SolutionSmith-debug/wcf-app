/**
 * WCF_MemberKnowledge: the weekly Resiliency knowledge checks, for the member side of the WCF web app.
 *
 *   GET  /services/apexrest/wcfknowledge/v1/checks?contact=<Contact Id>            every week and where this person stands
 *   GET  /services/apexrest/wcfknowledge/v1/check?contact=<Contact Id>&week=<1-7>  one week: its questions as `quiz` (never
 *                                                                                    the answers) and this person's latest
 *                                                                                    try, with the right answers and why
 *   POST /services/apexrest/wcfknowledge/v1/check  {"contact":"<Id>","week":3,"version":"<from the check>","answers":{"1":"B","2":"A"}}
 *
 * Seth, Dec 21 2026 (card): the checks are "Required to finish the course", and members see their count ("3 of 4
 * right") with each right answer and why. Done means every question of the week answered once, with any score;
 * a member may try again whenever they like. The requirement holds only for cohorts with Knowledge Checks Required
 * ticked, so classes still run by website and email are never held up. held() tells the certificate sender whom to
 * wait for.
 *
 * A week is a WCF_Training_Module__c with Course "Resiliency" and Number = week (keys R-1 to R-7); its questions are
 * WCF_Quiz_Question__c records, multiple choice or true or false only, marked by WCF_Training.mark. A week whose
 * module is inactive (questions not yet approved by WCF) or has no questions isn't offered and holds nobody back.
 * A week opens on its session's date, Eastern time, and stays open. Tries belong to the enrollment, so a person who
 * takes the course again starts fresh.
 *
 * Staff change the questions in the app (WCF_AppWeeklyChecks). So each try keeps the questions as they read when it was
 * answered (Questions_Asked__c), and the check carries a version: answers to questions that changed while the page was
 * open are refused as "changed" and never marked against words the person didn't see.
 *
 * Called by the same single Salesforce user as WCF_MemberApi ("WCF App Member Service", permission set
 * WCF_Member_Service, which grants the member classes and no object). So it runs "without sharing" on purpose, and
 * these answers are everything that user can reach. The app sends the Contact Id of the signed-in member's own
 * session and checks it again on every answer. Never classmates, staff names, notes or assessment scores.
 * Contract mirrored in the app's worker/knowledge.ts.
 */
@RestResource(urlMapping='/wcfknowledge/v1/*')
global without sharing class WCF_MemberKnowledge {
    public static final String COURSE = 'Resiliency';
    public static final String DONE = 'Done';
    public static final Integer WEEK_COUNT = 7;
    /** Every weekly check is marked by the app: no written answers. Each question is worth 1, so points = questions right. */
    public static final Set<String> CHOICE_TYPES = new Set<String>{ WCF_Training.MC, WCF_Training.TF };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Id cid = contactId(req.params.get('contact'));
            if (cid == null) { send(400, err('bad_id')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            if (r == 'checks') {
                if (req.params.size() != 1) { send(400, err('bad_request')); return; }
                send(200, overview(cid, todayEt()));
                return;
            }
            if (r == 'check') {
                Integer week = weekOf(req.params.get('week'));
                if (week == null || req.params.size() != 2) { send(400, err('bad_request')); return; }
                Map<String, Object> w = weekView(cid, week, todayEt());
                if (w == null) { send(404, err('not_found')); return; }
                send(200, w);
                return;
            }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberKnowledge GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'check') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            Integer week = body.get('week') instanceof Integer ? (Integer) body.get('week') : null;
            if (cid == null || week == null || week < 1 || week > WEEK_COUNT || !(body.get('answers') instanceof Map<String, Object>)
                    || (body.get('version') != null && !(body.get('version') instanceof String))) {
                send(400, err('bad_request'));
                return;
            }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            submit(cid, week, (String) body.get('version'), (Map<String, Object>) body.get('answers'), todayEt());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberKnowledge POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== where a person stands ===========================

    /** One person's class and checks, enough to answer any question about them. */
    public class Standing {
        public Program_Enrollment__c enrollment;
        public Map<Integer, WCF_Training_Module__c> weeks = new Map<Integer, WCF_Training_Module__c>();
        public Map<Integer, List<WCF_Quiz_Question__c>> questions = new Map<Integer, List<WCF_Quiz_Question__c>>();
        public Map<Integer, List<WCF_Quiz_Attempt__c>> tries = new Map<Integer, List<WCF_Quiz_Attempt__c>>();   // newest first

        public Boolean inClass() { return enrollment != null; }
        public Boolean finished() {
            return enrollment != null && (enrollment.Status__c == 'Completed' || enrollment.Cohort__r.Status__c == 'Completed');
        }
        public Boolean required() { return enrollment != null && enrollment.Cohort__r.Knowledge_Checks_Required__c == true; }
        /** Weeks with an active module and at least one question, in order. */
        public List<Integer> offered() {
            List<Integer> out = new List<Integer>();
            for (Integer w = 1; w <= WEEK_COUNT; w++) if (weeks.containsKey(w) && !questions.get(w).isEmpty()) out.add(w);
            return out;
        }
        public Date opensOn(Integer week) { return enrollment == null ? null : sessionDate(enrollment.Cohort__r, week); }
        public Boolean open(Integer week, Date today) {
            if (enrollment == null || !weeks.containsKey(week) || questions.get(week).isEmpty()) return false;
            Date d = opensOn(week);
            return finished() || (d != null && d <= today);
        }
        public WCF_Quiz_Attempt__c latest(Integer week) {
            List<WCF_Quiz_Attempt__c> l = tries.get(week);
            return l == null || l.isEmpty() ? null : l[0];
        }
        public Boolean done(Integer week) {
            for (WCF_Quiz_Attempt__c t : tries.containsKey(week) ? tries.get(week) : new List<WCF_Quiz_Attempt__c>())
                if (t.Status__c == DONE) return true;
            return false;
        }
        public Integer doneCount() {
            Integer n = 0;
            for (Integer w : offered()) if (done(w)) n++;
            return n;
        }
    }

    public static Standing load(Id cid) {
        Standing s = new Standing();
        s.enrollment = current(cid);
        Map<Id, Integer> weekOfModule = new Map<Id, Integer>();
        for (WCF_Training_Module__c m : [SELECT Id, Number__c, Title__c, Pass_Mark__c FROM WCF_Training_Module__c
                WHERE Course__c = :COURSE AND Active__c = true AND Number__c >= 1 AND Number__c <= :WEEK_COUNT ORDER BY Number__c ASC]) {
            Integer w = m.Number__c.intValue();
            if (s.weeks.containsKey(w)) continue;   // two active modules for one week: the first one counts
            s.weeks.put(w, m);
            weekOfModule.put(m.Id, w);
            s.questions.put(w, new List<WCF_Quiz_Question__c>());
            s.tries.put(w, new List<WCF_Quiz_Attempt__c>());
        }
        if (weekOfModule.isEmpty()) return s;
        for (WCF_Quiz_Question__c q : [SELECT Id, Module__c, Number__c, Type__c, Stem__c, Choice_A__c, Choice_B__c, Choice_C__c,
                Choice_D__c, Answer__c, Points__c, Explanation__c FROM WCF_Quiz_Question__c
                WHERE Module__c IN :weekOfModule.keySet() AND Active__c = true AND Type__c IN :CHOICE_TYPES
                ORDER BY Number__c ASC LIMIT 200])
            s.questions.get(weekOfModule.get(q.Module__c)).add(q);
        if (s.enrollment == null) return s;
        for (WCF_Quiz_Attempt__c t : [SELECT Id, Module__c, Status__c, Submitted_At__c, Points__c, Points_Possible__c, Answers__c, Questions_Asked__c
                FROM WCF_Quiz_Attempt__c WHERE Contact__c = :cid AND Enrollment__c = :s.enrollment.Id AND Module__c IN :weekOfModule.keySet()
                ORDER BY Submitted_At__c DESC, CreatedDate DESC, Id DESC LIMIT 200])   // Id breaks a same-second tie
            s.tries.get(weekOfModule.get(t.Module__c)).add(t);
        return s;
    }

    /**
     * The class whose checks to show: the same rule as WCF_MemberApi.current (an open class before a finished one,
     * then the latest; never a Withdrawn enrollment, because a removal reads like a decline).
     */
    @TestVisible static Program_Enrollment__c current(Id cid) {
        Program_Enrollment__c best;
        for (Program_Enrollment__c pe : [SELECT Id, Status__c, Cohort__c, Knowledge_Checks_Done__c, Cohort__r.Status__c,
                Cohort__r.Knowledge_Checks_Required__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_2_Date__c,
                Cohort__r.Session_3_Date__c, Cohort__r.Session_4_Date__c, Cohort__r.Session_5_Date__c,
                Cohort__r.Session_6_Date__c, Cohort__r.Session_7_Date__c
                FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c != 'Withdrawn'
                ORDER BY Cohort__r.Start_Date__c DESC NULLS FIRST, CreatedDate DESC LIMIT 10]) {
            if (best == null) best = pe;
            if (pe.Status__c != 'Completed' && pe.Cohort__r.Status__c != 'Completed') return pe;
        }
        return best;
    }

    static Date sessionDate(Cohort__c c, Integer week) {
        if (week == 1) return c.Session_1_Date__c;
        if (week == 2) return c.Session_2_Date__c;
        if (week == 3) return c.Session_3_Date__c;
        if (week == 4) return c.Session_4_Date__c;
        if (week == 5) return c.Session_5_Date__c;
        if (week == 6) return c.Session_6_Date__c;
        if (week == 7) return c.Session_7_Date__c;
        return null;
    }

    // =========================== for the certificate sender ===========================

    /**
     * The enrollments whose certificate waits for weekly checks: their cohort requires the checks and they haven't
     * done every week on offer. Everyone else, including every cohort without the box ticked, is never held.
     */
    public static Set<Id> held(Set<Id> enrollmentIds) {
        Set<Id> out = new Set<Id>();
        if (enrollmentIds == null || enrollmentIds.isEmpty()) return out;
        Set<Id> offered = new Set<Id>();
        for (AggregateResult a : [SELECT Module__c m FROM WCF_Quiz_Question__c WHERE Active__c = true
                AND Module__r.Course__c = :COURSE AND Module__r.Active__c = true AND Module__r.Number__c >= 1 AND Module__r.Number__c <= :WEEK_COUNT
                AND Type__c IN :CHOICE_TYPES GROUP BY Module__c])
            offered.add((Id) a.get('m'));
        if (offered.isEmpty()) return out;
        Map<Id, Set<Id>> doneBy = new Map<Id, Set<Id>>();
        List<Program_Enrollment__c> pes = [SELECT Id FROM Program_Enrollment__c WHERE Id IN :enrollmentIds AND Cohort__r.Knowledge_Checks_Required__c = true];
        if (pes.isEmpty()) return out;
        for (Program_Enrollment__c pe : pes) doneBy.put(pe.Id, new Set<Id>());
        for (WCF_Quiz_Attempt__c t : [SELECT Enrollment__c, Module__c FROM WCF_Quiz_Attempt__c
                WHERE Enrollment__c IN :doneBy.keySet() AND Module__c IN :offered AND Status__c = :DONE])
            doneBy.get(t.Enrollment__c).add(t.Module__c);
        for (Id pe : doneBy.keySet()) if (!doneBy.get(pe).containsAll(offered)) out.add(pe);
        return out;
    }

    // =========================== reading ===========================

    static Map<String, Object> overview(Id cid, Date today) {
        Standing s = load(cid);
        List<Object> weeks = new List<Object>();
        if (s.inClass()) for (Integer w : s.offered()) weeks.add(card(s, w, today));
        return new Map<String, Object>{
            'contactId' => cid, 'inClass' => s.inClass(), 'finished' => s.finished(), 'required' => s.required(),
            'done' => s.inClass() ? s.doneCount() : 0, 'total' => s.inClass() ? s.offered().size() : 0, 'weeks' => weeks
        };
    }

    static Map<String, Object> card(Standing s, Integer w, Date today) {
        WCF_Quiz_Attempt__c last = s.latest(w);
        return new Map<String, Object>{
            'week' => w, 'title' => title(s, w), 'opensOn' => day(s.opensOn(w)), 'open' => s.open(w, today),
            'done' => s.done(w), 'questions' => s.questions.get(w).size(),
            'last' => last == null ? null : count(last)
        };
    }

    /** One week. Questions only while it is open; the latest try with every right answer and why. Null when the week isn't offered to them. */
    static Map<String, Object> weekView(Id cid, Integer w, Date today) {
        Standing s = load(cid);
        if (!s.inClass() || !s.offered().contains(w)) return null;
        Map<String, Object> out = card(s, w, today);
        out.put('contactId', cid);
        out.put('required', s.required());
        Boolean open = s.open(w, today);
        out.put('quiz', open ? questionList(s.questions.get(w)) : new List<Object>());
        out.put('version', open ? version(s.questions.get(w)) : null);
        WCF_Quiz_Attempt__c last = s.latest(w);
        out.put('last', last == null ? null : tryView(last, s.questions.get(w)));
        return out;
    }

    /** A short fingerprint of these questions, exactly as they read. Any change to the set or its words gives another one. */
    public static String version(List<WCF_Quiz_Question__c> qs) {
        List<Object> parts = new List<Object>();
        for (WCF_Quiz_Question__c q : qs) parts.add(new List<Object>{ q.Id, q.Number__c.intValue(), q.Type__c, q.Stem__c, q.Choice_A__c,
            q.Choice_B__c, q.Choice_C__c, q.Choice_D__c, q.Answer__c, q.Explanation__c });
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(JSON.serialize(parts)))).left(16);
    }

    static List<Object> questionList(List<WCF_Quiz_Question__c> qs) {
        List<Object> out = new List<Object>();
        for (WCF_Quiz_Question__c q : qs)
            out.add(new Map<String, Object>{ 'n' => q.Number__c.intValue(), 'type' => typeKey(q), 'stem' => q.Stem__c, 'choices' => choices(q) });
        return out;
    }

    public static Map<String, Object> count(WCF_Quiz_Attempt__c t) {
        return new Map<String, Object>{
            'at' => iso(t.Submitted_At__c),
            'right' => t.Points__c == null ? 0 : t.Points__c.intValue(),
            'total' => t.Points_Possible__c == null ? 0 : t.Points_Possible__c.intValue()
        };
    }

    /** A question with its right answer and why: what a try keeps, and what staff read (WCF_AppWeeklyChecks). */
    public static Map<String, Object> full(WCF_Quiz_Question__c q) {
        return new Map<String, Object>{
            'n' => q.Number__c.intValue(), 'type' => typeKey(q), 'stem' => q.Stem__c, 'choices' => choices(q),
            'right' => q.Answer__c, 'why' => q.Explanation__c
        };
    }

    /** The questions as this try was asked them; for a try from before they were kept, the questions as they are now. */
    static List<Object> asked(WCF_Quiz_Attempt__c t, List<WCF_Quiz_Question__c> qs) {
        if (String.isNotBlank(t.Questions_Asked__c)) return (List<Object>) JSON.deserializeUntyped(t.Questions_Asked__c);
        List<Object> now = new List<Object>();
        for (WCF_Quiz_Question__c q : qs) now.add(full(q));
        return now;
    }

    /** A try as the member sees it: how many were right, and for each question their answer, the right one and why. */
    public static Map<String, Object> tryView(WCF_Quiz_Attempt__c t, List<WCF_Quiz_Question__c> qs) {
        Map<String, Object> out = count(t);
        Map<String, String> mine = WCF_Training.choiceAnswers(t);
        List<Object> review = new List<Object>();
        for (Object o : asked(t, qs)) {
            Map<String, Object> q = ((Map<String, Object>) o).clone();
            String yours = mine.get(String.valueOf(q.get('n')));
            q.put('yours', yours);
            q.put('correct', yours != null && yours == (String) q.get('right'));
            review.add(q);
        }
        out.put('review', review);
        return out;
    }

    static List<Object> choices(WCF_Quiz_Question__c q) {
        List<Object> out = new List<Object>();
        for (String l : WCF_Training.letters(q)) out.add(new Map<String, Object>{ 'key' => l, 'text' => WCF_Training.choiceText(q, l) });
        return out;
    }

    /** Same format as WCF_AppApi.iso, kept here so this class compiles on its own. */
    public static String iso(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }

    static String typeKey(WCF_Quiz_Question__c q) { return q.Type__c == WCF_Training.TF ? 'tf' : 'mc'; }

    /** The week's title is the module's Title__c (load it to match WCF_SessionReminderJob.WEEK_TITLES). Not read from
     *  that class: it sends email, and a class that depends on it won't compile where email is switched off. */
    static String title(Standing s, Integer w) { return s.weeks.get(w).Title__c; }

    // =========================== a finished check ===========================

    static void submit(Id cid, Integer w, String version, Map<String, Object> answers, Date today) {
        Standing s = load(cid);
        if (!s.inClass() || !s.offered().contains(w)) { send(404, err('not_found')); return; }
        if (!s.open(w, today)) { send(409, err('not_open')); return; }
        List<WCF_Quiz_Question__c> qs = s.questions.get(w);
        if (version != null && version != version(qs)) { send(409, err('changed')); return; }
        WCF_Quiz_Attempt__c t;
        try {
            t = WCF_Training.mark(cid, s.weeks.get(w), qs, answers);
        } catch (WCF_Training.BadAnswersException e) {
            // A question answered that isn't in the check any more (staff changed it while the page was open) reads as "changed".
            Set<String> asked = new Set<String>();
            for (WCF_Quiz_Question__c q : qs) asked.add(String.valueOf(q.Number__c.intValue()));
            if (!asked.containsAll(answers.keySet())) { send(409, err('changed')); return; }
            send(400, err(e.getMessage() == 'incomplete' ? 'incomplete' : 'bad_answer'));
            return;
        }
        // Any score counts as done (Seth, Dec 21 2026: required to finish; done = every question answered once).
        t.Status__c = DONE;
        t.Points_Needed__c = 0;
        t.Enrollment__c = s.enrollment.Id;
        List<Object> keep = new List<Object>();
        for (WCF_Quiz_Question__c q : qs) keep.add(full(q));
        t.Questions_Asked__c = JSON.serialize(keep);
        insert t;
        List<WCF_Quiz_Attempt__c> mine = s.tries.get(w);   // newest first; Apex can't add at index 0 of an empty list
        if (mine.isEmpty()) mine.add(t); else mine.add(0, t);
        Integer doneNow = s.doneCount();
        if (s.enrollment.Knowledge_Checks_Done__c != doneNow) update new Program_Enrollment__c(Id = s.enrollment.Id, Knowledge_Checks_Done__c = doneNow);
        send(200, new Map<String, Object>{
            'contactId' => cid, 'week' => w, 'try' => tryView(t, qs),
            'done' => doneNow, 'total' => s.offered().size(), 'required' => s.required()
        });
    }

    // =========================== helpers ===========================
    /** Today in Eastern time, the day WCF and the class schedule run on. */
    @TestVisible static Date todayEt() { return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York')); }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfknowledge/v1/').removeEnd('/').toLowerCase();
    }
    public static Integer weekOf(String s) {
        if (s == null || !Pattern.matches('[1-9]', s)) return null;
        Integer w = Integer.valueOf(s);
        return w <= WEEK_COUNT ? w : null;
    }
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
