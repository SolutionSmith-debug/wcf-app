/**
 * WCF_AppWeeklyChecks: the Resiliency weekly checks for STAFF in the WCF web app. Seth, Dec 23 2026: staff "can see the
 * questions, edit them, add new ones or remove, and also see participant scores".
 *
 *   GET  /services/apexrest/wcfweeklychecks/v1/questions                  every week's questions, answers and why
 *   GET  /services/apexrest/wcfweeklychecks/v1/scores[?cohort=<Id>]       the classes, and one class's scores
 *   GET  /services/apexrest/wcfweeklychecks/v1/tries?enrollment=<Id>&week=3   one person's tries at one week
 *   POST /services/apexrest/wcfweeklychecks/v1/save     {"week":3,"id":null,"version":null,"type":"mc","stem":"..",
 *                                                         "choices":["..",".."],"right":"B","why":".."}
 *   POST /services/apexrest/wcfweeklychecks/v1/remove   {"id":"<question>","version":".."}
 *   POST /services/apexrest/wcfweeklychecks/v1/restore  {"id":"<question>","version":".."}
 *   POST /services/apexrest/wcfweeklychecks/v1/approve  {"week":3,"version":".."}   approved, and shown to members
 *   POST /services/apexrest/wcfweeklychecks/v1/hide     {"week":3}                  not offered; holds nobody back
 *
 * Who: staff holding the WCF_Weekly_Checks custom permission (permission set WCF_Weekly_Checks_Staff). Any admin
 * (WCF_Admins) may also read the questions and approve or hide a week (Seth, Dec 23 2026: "Any admin should be able to
 * approve basic things"), and nothing else here: no changes to a question, no scores, no answers. Nobody gets
 * access to the quiz objects themselves, which also hold handler training: Records below reads and writes them in system
 * mode, only for Course "Resiliency", after that check. Classes and enrollments are read as the signed-in user, so
 * sharing still decides whose scores they can reach. Nobody sees their own scores as a participant (WCF_AppSafety).
 *
 * These are course quizzes. Assessment scores stay with the score viewer (WCF_AppSafety) and are never read here.
 *
 * Past tries never change: each one keeps the questions as they were asked (WCF_MemberKnowledge). A removed question is
 * switched off, never deleted, and a question's number is never used again. Every change names the version the staff
 * member was looking at, so two people can't undo each other's work without seeing it.
 * Contract mirrored in the app's worker/weekly-checks.ts.
 */
@RestResource(urlMapping='/wcfweeklychecks/v1/*')
global with sharing class WCF_AppWeeklyChecks {
    public static final String PERMISSION = 'WCF_Weekly_Checks';
    public static final Integer MAX_QUESTIONS = 10;
    static final Integer STEM_MAX = 1000, CHOICE_MAX = 255, WHY_MAX = 2000;
    static final Integer MAX_TRIES = 20, MAX_CLASSES = 50, MAX_PEOPLE = 200;
    /** What an admin without the role may do. */
    static final Set<String> ANY_ADMIN = new Set<String>{ 'questions', 'approve', 'hide' };
    static final List<String> LETTERS = new List<String>{ 'A', 'B', 'C', 'D' };

    /** A refusal with the answer to give: thrown out of any step, so nothing is saved. */
    class StopException extends Exception {
        Integer status;
        String code;
    }
    static StopException stop(Integer status, String code) {
        StopException e = new StopException(code);
        e.status = status;
        e.code = code;
        return e;
    }

    @HttpGet
    global static void doGet() { handle(true); }

    @HttpPost
    global static void doPost() { handle(false); }

    static void handle(Boolean reading) {
        RestRequest req = RestContext.request;
        Savepoint start = reading ? null : Database.setSavepoint();
        try {
            String r = req.requestURI.substringBefore('?').substringAfter('/wcfweeklychecks/v1/').removeEnd('/');
            if (!editor() && !(ANY_ADMIN.contains(r) && WCF_Admins.me())) throw stop(403, 'forbidden');
            send(200, reading ? read(r, req.params) : write(r, body(req)));
        } catch (StopException e) {
            if (start != null) Database.rollback(start);
            send(e.status, new Map<String, Object>{ 'error' => e.code });
        } catch (Exception e) {
            if (start != null) Database.rollback(start);
            System.debug(LoggingLevel.ERROR, 'WCF_AppWeeklyChecks ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
            Boolean noAccess = e instanceof System.QueryException || e instanceof System.NoAccessException;
            send(noAccess ? 403 : 500, new Map<String, Object>{ 'error' => noAccess ? 'forbidden' : 'server_error' });
        }
    }

    /** Holds the role: may change questions and see scores as well. */
    static Boolean editor() { return FeatureManagement.checkPermission(PERMISSION); }

    /** For My work: how many weeks have questions nobody has approved as they read now. Null when it isn't this person's to do. */
    public static Integer toApprove() {
        if (!editor() && !WCF_Admins.me()) return null;
        Integer n = 0;
        for (Object o : SYS.weeks()) {
            Map<String, Object> w = (Map<String, Object>) o;
            // A week that was approved and then hidden was hidden on purpose: nothing waits there.
            Boolean waits = w.get('approvedAt') == null || (w.get('changed') == true && w.get('shown') == true);
            if (waits && !((List<Object>) w.get('questions')).isEmpty()) n++;
        }
        return n;
    }

    static Map<String, Object> read(String r, Map<String, String> params) {
        if (r == 'questions') return new Map<String, Object>{ 'asOf' => WCF_MemberKnowledge.iso(System.now()), 'editor' => editor(), 'weeks' => SYS.weeks() };
        if (r == 'scores') return scores(params.get('cohort'));
        if (r == 'tries') return tries(toId(params.get('enrollment'), Program_Enrollment__c.SObjectType), params.get('week'));
        throw stop(404, 'not_found');
    }

    static Map<String, Object> write(String r, Map<String, Object> b) {
        Integer week;
        if (r == 'save') week = SYS.save(b);
        else if (r == 'remove' || r == 'restore') week = SYS.turn(questionId(b), text(b, 'version'), r == 'restore');
        else if (r == 'approve' || r == 'hide') week = SYS.show(weekIn(b.get('week')), text(b, 'version'), r == 'approve');
        else throw stop(404, 'not_found');
        return new Map<String, Object>{ 'week' => SYS.week(week) };
    }

    // =========================== scores ===========================

    /**
     * The classes, newest first, and one of them with everyone's scores: the one asked for, else the newest class in
     * progress, else the newest finished one.
     */
    static Map<String, Object> scores(String cohort) {
        Id asked = String.isBlank(cohort) ? null : toId(cohort, Cohort__c.SObjectType);
        if (asked == null && String.isNotBlank(cohort)) throw stop(400, 'bad_request');
        List<Object> classes = new List<Object>();
        Cohort__c picked, active, finished;
        Boolean sandbox = [SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox;   // test classes show only there
        for (Cohort__c c : [SELECT Id, Name, Status__c, Start_Date__c FROM Cohort__c WHERE Status__c != 'Cancelled'
                WITH USER_MODE ORDER BY Start_Date__c DESC NULLS LAST, Name ASC LIMIT :MAX_CLASSES]) {
            if (!sandbox && c.Name.startsWith('ZZTEST')) continue;
            classes.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'start' => day(c.Start_Date__c) });
            if (c.Id == asked) picked = c;
            if (active == null && c.Status__c == 'Active') active = c;
            if (finished == null && c.Status__c == 'Completed') finished = c;
        }
        if (asked != null && picked == null) {
            List<Cohort__c> one = [SELECT Id, Name, Status__c, Start_Date__c FROM Cohort__c WHERE Id = :asked WITH USER_MODE];
            if (one.isEmpty()) throw stop(404, 'not_found');
            picked = one[0];
        }
        if (picked == null) picked = active == null ? finished : active;
        return new Map<String, Object>{ 'asOf' => WCF_MemberKnowledge.iso(System.now()), 'classes' => classes,
            'picked' => picked == null ? null : classScores(picked) };
    }

    static Map<String, Object> classScores(Cohort__c c) {
        List<Program_Enrollment__c> pes = [SELECT Id, Contact__c, Contact__r.Name, Status__c FROM Program_Enrollment__c
            WHERE Cohort__c = :c.Id AND Contact__c != null AND Status__c != 'Withdrawn' WITH USER_MODE
            ORDER BY Contact__r.LastName ASC, Contact__r.FirstName ASC LIMIT :MAX_PEOPLE];
        Set<Id> ids = new Set<Id>();
        for (Program_Enrollment__c pe : pes) if (!WCF_AppSafety.isOwn(pe.Contact__c)) ids.add(pe.Id);
        Map<Id, Map<Integer, List<WCF_Quiz_Attempt__c>>> all = SYS.tries(ids);
        List<Object> people = new List<Object>();
        for (Program_Enrollment__c pe : pes) {
            // Their own row says only that it is theirs.
            Boolean own = WCF_AppSafety.isOwn(pe.Contact__c);
            List<Object> marks = new List<Object>();
            Map<Integer, List<WCF_Quiz_Attempt__c>> mine = all.get(pe.Id);
            if (!own && mine != null) for (Integer w = 1; w <= WCF_MemberKnowledge.WEEK_COUNT; w++) {
                List<WCF_Quiz_Attempt__c> ts = mine.get(w);   // newest first
                if (ts == null) continue;
                marks.add(new Map<String, Object>{ 'week' => w, 'tries' => ts.size(),
                    'last' => WCF_MemberKnowledge.count(ts[0]), 'first' => WCF_MemberKnowledge.count(ts[ts.size() - 1]) });
            }
            people.add(new Map<String, Object>{ 'enrollment' => pe.Id, 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name,
                'status' => pe.Status__c, 'own' => own, 'marks' => marks });
        }
        Cohort__c more = SYS.cohort(c.Id);
        List<Object> weeks = new List<Object>();
        for (WCF_Training_Module__c m : SYS.modules()) {
            Integer w = m.Number__c.intValue();
            weeks.add(new Map<String, Object>{ 'week' => w, 'title' => m.Title__c, 'shown' => m.Active__c,
                'opensOn' => day((Date) more.get('Session_' + w + '_Date__c')) });
        }
        return new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'start' => day(c.Start_Date__c),
            'required' => more.Knowledge_Checks_Required__c == true, 'weeks' => weeks, 'people' => people };
    }

    /** One person's tries at one week, newest first, each with the questions as they were asked. */
    static Map<String, Object> tries(Id enrollment, String weekText) {
        Integer w = WCF_MemberKnowledge.weekOf(weekText);
        if (enrollment == null || w == null) throw stop(400, 'bad_request');
        List<Program_Enrollment__c> pes = [SELECT Id, Contact__c, Contact__r.Name FROM Program_Enrollment__c
            WHERE Id = :enrollment AND Contact__c != null AND Status__c != 'Withdrawn' WITH USER_MODE];
        if (pes.isEmpty()) throw stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(pes[0].Contact__c)) throw stop(403, 'own_record');
        return new Map<String, Object>{ 'enrollment' => pes[0].Id, 'personId' => pes[0].Contact__c, 'name' => pes[0].Contact__r.Name,
            'week' => w, 'tries' => SYS.answers(pes[0].Id, w) };
    }

    // =========================== the records ===========================

    static final Records SYS = new Records();

    /** Questions, weeks and tries, in system mode and for the Resiliency course only. handle() has checked the role first. */
    without sharing class Records {
        /** One module per week: the one members are offered when there is one, else the oldest. */
        List<WCF_Training_Module__c> modules() {
            Map<Integer, WCF_Training_Module__c> byWeek = new Map<Integer, WCF_Training_Module__c>();
            for (WCF_Training_Module__c m : [SELECT Id, Number__c, Title__c, Active__c, Approved_At__c, Approved_By__r.Name, Approved_Version__c
                    FROM WCF_Training_Module__c WHERE Course__c = :WCF_MemberKnowledge.COURSE AND Number__c >= 1
                    AND Number__c <= :WCF_MemberKnowledge.WEEK_COUNT ORDER BY Number__c ASC, Active__c DESC, CreatedDate ASC])
                if (!byWeek.containsKey(m.Number__c.intValue())) byWeek.put(m.Number__c.intValue(), m);
            List<WCF_Training_Module__c> out = new List<WCF_Training_Module__c>();
            for (Integer w = 1; w <= WCF_MemberKnowledge.WEEK_COUNT; w++) if (byWeek.containsKey(w)) out.add(byWeek.get(w));
            return out;
        }

        List<Object> weeks() { return weekViews(modules()); }

        Map<String, Object> week(Integer w) {
            for (WCF_Training_Module__c m : modules()) if (m.Number__c == w)
                return (Map<String, Object>) weekViews(new List<WCF_Training_Module__c>{ m })[0];
            throw stop(404, 'not_found');
        }

        List<Object> weekViews(List<WCF_Training_Module__c> ms) {
            Map<Id, List<WCF_Quiz_Question__c>> inUse = new Map<Id, List<WCF_Quiz_Question__c>>(), removed = new Map<Id, List<WCF_Quiz_Question__c>>();
            for (WCF_Training_Module__c m : ms) {
                inUse.put(m.Id, new List<WCF_Quiz_Question__c>());
                removed.put(m.Id, new List<WCF_Quiz_Question__c>());
            }
            for (WCF_Quiz_Question__c q : questions(inUse.keySet())) {
                if (q.Active__c) inUse.get(q.Module__c).add(q); else removed.get(q.Module__c).add(q);
            }
            List<Object> out = new List<Object>();
            for (WCF_Training_Module__c m : ms) {
                String now = WCF_MemberKnowledge.version(inUse.get(m.Id));
                out.add(new Map<String, Object>{
                    'week' => m.Number__c.intValue(), 'title' => m.Title__c, 'shown' => m.Active__c, 'version' => now,
                    'approvedAt' => WCF_MemberKnowledge.iso(m.Approved_At__c), 'approvedBy' => m.Approved_By__r == null ? null : m.Approved_By__r.Name,
                    'changed' => m.Approved_At__c != null && m.Approved_Version__c != now,
                    'questions' => questionViews(inUse.get(m.Id)), 'removed' => questionViews(removed.get(m.Id))
                });
            }
            return out;
        }

        List<Object> questionViews(List<WCF_Quiz_Question__c> qs) {
            List<Object> out = new List<Object>();
            for (WCF_Quiz_Question__c q : qs) {
                Map<String, Object> v = WCF_MemberKnowledge.full(q);
                v.put('id', q.Id);
                v.put('version', one(q));
                v.put('changedAt', WCF_MemberKnowledge.iso(q.LastModifiedDate));
                v.put('changedBy', q.LastModifiedBy.Name);
                out.add(v);
            }
            return out;
        }

        String one(WCF_Quiz_Question__c q) { return WCF_MemberKnowledge.version(new List<WCF_Quiz_Question__c>{ q }); }

        /** The weeks' questions, removed ones included. Written questions have no place in a weekly check and stay out. */
        List<WCF_Quiz_Question__c> questions(Set<Id> moduleIds) {
            return [SELECT Id, Module__c, Module__r.Number__c, Module__r.Active__c, Number__c, Type__c, Stem__c, Choice_A__c, Choice_B__c, Choice_C__c,
                Choice_D__c, Answer__c, Points__c, Explanation__c, Active__c, LastModifiedDate, LastModifiedBy.Name
                FROM WCF_Quiz_Question__c WHERE Module__c IN :moduleIds AND Module__r.Course__c = :WCF_MemberKnowledge.COURSE
                AND Type__c IN :WCF_MemberKnowledge.CHOICE_TYPES ORDER BY Number__c ASC LIMIT 1000];
        }

        /** Holds the week for this change, so two saves at once can't pass each other. */
        WCF_Training_Module__c lockWeek(Integer w) {
            for (WCF_Training_Module__c m : modules()) if (m.Number__c == w)
                return [SELECT Id, Number__c, Active__c FROM WCF_Training_Module__c WHERE Id = :m.Id FOR UPDATE];
            throw stop(404, 'not_found');
        }

        List<WCF_Quiz_Question__c> live(Id moduleId) {
            List<WCF_Quiz_Question__c> out = new List<WCF_Quiz_Question__c>();
            for (WCF_Quiz_Question__c q : questions(new Set<Id>{ moduleId })) if (q.Active__c) out.add(q);
            return out;
        }

        /** The question a change names, with its week held, as long as it still reads as the staff member saw it. */
        WCF_Quiz_Question__c take(Id qid, String version, Boolean active) {
            List<WCF_Quiz_Question__c> found = [SELECT Id, Module__r.Number__c FROM WCF_Quiz_Question__c
                WHERE Id = :qid AND Module__r.Course__c = :WCF_MemberKnowledge.COURSE AND Type__c IN :WCF_MemberKnowledge.CHOICE_TYPES];
            if (found.isEmpty()) throw stop(404, 'not_found');
            WCF_Training_Module__c m = lockWeek(found[0].Module__r.Number__c.intValue());
            for (WCF_Quiz_Question__c q : questions(new Set<Id>{ m.Id })) if (q.Id == qid) {
                if (q.Active__c != active || version == null || version != one(q)) throw stop(409, 'changed');
                return q;
            }
            throw stop(404, 'not_found');
        }

        /** Adds a question, or changes one. Returns its week. */
        Integer save(Map<String, Object> b) {
            Id qid = b.get('id') == null ? null : questionId(b);
            WCF_Quiz_Question__c next = questionIn(b);
            if (qid != null) {
                WCF_Quiz_Question__c q = take(qid, text(b, 'version'), true);
                next.Id = q.Id;
                // Nothing different: leave it, so it doesn't read as changed since it was approved.
                if (!same(q, next)) update next;
                return q.Module__r.Number__c.intValue();
            }
            WCF_Training_Module__c m = lockWeek(weekIn(b.get('week')));
            if (live(m.Id).size() >= MAX_QUESTIONS) throw stop(409, 'full');
            // Numbers are never used twice, removed and written questions included: a past try names its answers by number.
            AggregateResult top = [SELECT MAX(Number__c) n FROM WCF_Quiz_Question__c WHERE Module__c = :m.Id];
            Integer n = top.get('n') == null ? 1 : ((Decimal) top.get('n')).intValue() + 1;
            if (n > 99) throw stop(409, 'full');
            next.Module__c = m.Id;
            next.Number__c = n;
            next.Key__c = 'R' + m.Number__c.intValue() + '-' + n;
            next.Points__c = 1;
            next.Active__c = true;
            insert next;
            return m.Number__c.intValue();
        }

        Boolean same(WCF_Quiz_Question__c a, WCF_Quiz_Question__c b) {
            for (String f : new List<String>{ 'Type__c', 'Stem__c', 'Choice_A__c', 'Choice_B__c', 'Choice_C__c', 'Choice_D__c', 'Answer__c', 'Explanation__c' }) {
                String x = (String) a.get(f), y = (String) b.get(f);
                if (x == null ? y != null : !x.equals(y)) return false;   // equals: == would miss a change of capitals
            }
            return true;
        }

        /** Takes a question out of its week, or puts it back. */
        Integer turn(Id qid, String version, Boolean back) {
            WCF_Quiz_Question__c q = take(qid, version, !back);
            Integer have = live(q.Module__c).size();
            if (back && have >= MAX_QUESTIONS) throw stop(409, 'full');
            // A shown week with no questions would quietly stop being offered. Hiding the week says so plainly instead.
            if (!back && have <= 1 && q.Module__r.Active__c) throw stop(409, 'last_question');
            update new WCF_Quiz_Question__c(Id = q.Id, Active__c = back);
            return q.Module__r.Number__c.intValue();
        }

        /** Approves the week as the staff member read it and shows it to members, or hides it from them. */
        Integer show(Integer w, String version, Boolean approve) {
            WCF_Training_Module__c m = lockWeek(w);
            WCF_Training_Module__c up = new WCF_Training_Module__c(Id = m.Id, Active__c = approve);
            if (approve) {
                List<WCF_Quiz_Question__c> qs = live(m.Id);
                if (qs.isEmpty()) throw stop(409, 'no_questions');
                String now = WCF_MemberKnowledge.version(qs);
                if (version != now) throw stop(409, 'changed');
                up.Approved_By__c = UserInfo.getUserId();
                up.Approved_At__c = System.now();
                up.Approved_Version__c = now;
            }
            update up;
            return w;
        }

        /** What the class page needs beyond what the user was just shown: session dates and the "required" tick. */
        Cohort__c cohort(Id cid) {
            return [SELECT Knowledge_Checks_Required__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c,
                Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Id = :cid];
        }

        /** Finished tries by enrollment and week, newest first. */
        Map<Id, Map<Integer, List<WCF_Quiz_Attempt__c>>> tries(Set<Id> enrollments) {
            Map<Id, Map<Integer, List<WCF_Quiz_Attempt__c>>> out = new Map<Id, Map<Integer, List<WCF_Quiz_Attempt__c>>>();
            for (WCF_Quiz_Attempt__c t : [SELECT Enrollment__c, Module__r.Number__c, Submitted_At__c, Points__c, Points_Possible__c
                    FROM WCF_Quiz_Attempt__c WHERE Enrollment__c IN :enrollments AND Status__c = :WCF_MemberKnowledge.DONE
                    AND Module__r.Course__c = :WCF_MemberKnowledge.COURSE ORDER BY Submitted_At__c DESC, CreatedDate DESC, Id DESC LIMIT 20000]) {
                if (!out.containsKey(t.Enrollment__c)) out.put(t.Enrollment__c, new Map<Integer, List<WCF_Quiz_Attempt__c>>());
                Map<Integer, List<WCF_Quiz_Attempt__c>> byWeek = out.get(t.Enrollment__c);
                Integer w = t.Module__r.Number__c.intValue();
                if (!byWeek.containsKey(w)) byWeek.put(w, new List<WCF_Quiz_Attempt__c>());
                byWeek.get(w).add(t);
            }
            return out;
        }

        List<Object> answers(Id enrollment, Integer w) {
            List<Object> out = new List<Object>();
            Map<Id, List<WCF_Quiz_Question__c>> now = new Map<Id, List<WCF_Quiz_Question__c>>();   // only for tries from before the questions were kept
            for (WCF_Quiz_Attempt__c t : [SELECT Module__c, Submitted_At__c, Points__c, Points_Possible__c, Answers__c, Questions_Asked__c
                    FROM WCF_Quiz_Attempt__c WHERE Enrollment__c = :enrollment AND Status__c = :WCF_MemberKnowledge.DONE
                    AND Module__r.Course__c = :WCF_MemberKnowledge.COURSE AND Module__r.Number__c = :w
                    ORDER BY Submitted_At__c DESC, CreatedDate DESC, Id DESC LIMIT :MAX_TRIES]) {
                if (String.isBlank(t.Questions_Asked__c) && !now.containsKey(t.Module__c)) now.put(t.Module__c, live(t.Module__c));
                out.add(WCF_MemberKnowledge.tryView(t, now.get(t.Module__c)));
            }
            return out;
        }
    }

    // =========================== what a request may say ===========================

    static Map<String, Object> body(RestRequest req) {
        try {
            return (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString());
        } catch (Exception e) { throw stop(400, 'bad_json'); }
    }

    static String text(Map<String, Object> b, String key) { return b.get(key) instanceof String ? ((String) b.get(key)).trim() : null; }

    static Integer weekIn(Object o) {
        if (!(o instanceof Integer) || (Integer) o < 1 || (Integer) o > WCF_MemberKnowledge.WEEK_COUNT) throw stop(400, 'bad_request');
        return (Integer) o;
    }

    static Id questionId(Map<String, Object> b) {
        Id qid = toId(text(b, 'id'), WCF_Quiz_Question__c.SObjectType);
        if (qid == null) throw stop(400, 'bad_request');
        return qid;
    }

    /**
     * A question as sent: 2 to 4 different choices in order, one right letter among them, and why it is right. The page
     * and the Worker check the same rules first (src/lib/weekly-checks.ts), with a message for each.
     */
    static WCF_Quiz_Question__c questionIn(Map<String, Object> b) {
        String type = text(b, 'type'), stem = text(b, 'stem'), right = text(b, 'right'), why = text(b, 'why');
        Boolean ok = (type == 'mc' || type == 'tf') && fits(stem, STEM_MAX) && fits(why, WHY_MAX) && b.get('choices') instanceof List<Object>;
        List<String> choices = new List<String>();
        Set<String> seen = new Set<String>();
        if (ok) for (Object o : (List<Object>) b.get('choices')) {
            String c = o instanceof String ? ((String) o).trim() : null;
            if (!fits(c, CHOICE_MAX) || !seen.add(c.toLowerCase())) { ok = false; break; }
            choices.add(c);
        }
        // True or false questions carry no choices: A is True and B is False.
        Integer count = type == 'tf' ? 2 : choices.size();
        if (!ok || count < 2 || count > 4 || (type == 'tf' && !choices.isEmpty()) || right == null
                || LETTERS.indexOf(right.toUpperCase()) < 0 || LETTERS.indexOf(right.toUpperCase()) >= count) throw stop(400, 'bad_question');
        return new WCF_Quiz_Question__c(Type__c = type == 'tf' ? WCF_Training.TF : WCF_Training.MC, Stem__c = stem, Explanation__c = why,
            Answer__c = right.toUpperCase(), Choice_A__c = at(choices, 0), Choice_B__c = at(choices, 1), Choice_C__c = at(choices, 2), Choice_D__c = at(choices, 3));
    }
    static Boolean fits(String s, Integer max) { return String.isNotBlank(s) && s.length() <= max; }
    static String at(List<String> l, Integer i) { return i < l.size() ? l[i] : null; }

    static Id toId(String s, SObjectType type) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == type ? i : null;
        } catch (Exception e) { return null; }
    }

    static String day(Date d) { return d == null ? null : String.valueOf(d); }

    static void send(Integer status, Object answer) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(answer));
    }
}
