/**
 * WCF_Training: the handler training rules, shared by the member side (WCF_MemberTraining), the staff side
 * (WCF_AppTraining) and the quiz try trigger (WCF_QuizAttemptTrigger).
 *
 * Who: anyone matched with a dog, a Contact named as Recipient on a Pending or Active Placement (Seth, Dec 21 2026), and
 * anyone whose service dog application WCF approved (Seth, Dec 31 2026).
 * Order (WCF Lesson Plan and Core Progression): Module 0 first. Module 1 and every later module need Module 0
 * done (quiz passed AND the safety acknowledgment signed). Beyond that a module opens when the module named in its
 * Unlock After field is done, or when a trainer opens it early for that person (Modules 5 to 8 are interleaved at
 * the trainer's discretion).
 * Pass marks live on each module (Seth, Dec 21 2026: Module 0 100%, the rest 80%).
 * Written answers are marked by a trainer. A retake is allowed RETAKE_HOURS after the last try, never while a try
 * waits for marking, and never after a pass.
 *
 * The answer key, rubric and explanations never leave Salesforce except as WCF_MemberTraining allows: explanations
 * and right answers only after the person has passed (Seth, Dec 21 2026).
 */
public without sharing class WCF_Training {
    public static final Integer SAFETY = 0;
    public static final Integer RETAKE_HOURS = 24;
    public static final Integer MAX_WRITTEN = 2;
    public static final Integer MAX_WRITTEN_LENGTH = 4000;
    public static final String TO_MARK = 'To mark', PASSED = 'Passed', NOT_PASSED = 'Not passed';
    public static final String MC = 'Multiple choice', TF = 'True or false', WRITTEN = 'Written answer';
    public static final Set<String> MATCHED = new Set<String>{ 'Pending', 'Active' };
    /** Files a handler can open from a module: small enough to send in one answer, and of a kind a browser shows. */
    public static final Map<String, String> FILE_TYPES = new Map<String, String>{
        'PDF' => 'application/pdf', 'PNG' => 'image/png', 'JPG' => 'image/jpeg', 'JPEG' => 'image/jpeg'
    };
    public static final Integer MAX_FILE_BYTES = 4000000;

    // =========================== who ===========================
    /** Seth, Dec 21 2026: "Anyone matched with a dog". */
    public static Boolean isHandler(Id cid) {
        return cid != null && [SELECT COUNT() FROM Placement__c WHERE Recipient__c = :cid AND Placement_Status__c IN :MATCHED] > 0;
    }

    /** The one stage that says yes to a service dog application. */
    public static final String APPROVED = 'Approved/Placed';
    /**
     * Seth, Dec 31 2026: "Until they submit the application and get it approved, then the rest of the dog dropdown unlocks."
     * It goes by their newest application, as My steps does (WCF_TrackChecklist.dogCtx).
     */
    public static Boolean isApproved(Id cid) {
        if (cid == null) return false;
        for (WCF_Program__c p : [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Contact__c = :cid AND Is_Service_Dog_Program__c = true ORDER BY CreatedDate DESC LIMIT 1])
            return p.Service_Dog_Stage__c == APPROVED;
        return false;
    }
    /** Everyone approved who has no dog, for the staff list. Ids only: the caller reads the names as the person looking. */
    public static Set<Id> approvedWithoutDog() {
        Set<Id> out = new Set<Id>();
        for (WCF_Program__c p : [SELECT Contact__c FROM WCF_Program__c WHERE Is_Service_Dog_Program__c = true AND Service_Dog_Stage__c = :APPROVED AND Contact__c != null LIMIT 500]) out.add(p.Contact__c);
        for (Placement__c p : [SELECT Recipient__c FROM Placement__c WHERE Recipient__c IN :out AND Placement_Status__c IN :MATCHED]) out.remove(p.Recipient__c);
        // A newer application that isn't approved yet closes it again, as in isApproved.
        Set<Id> seen = new Set<Id>();
        for (WCF_Program__c p : [SELECT Contact__c, Service_Dog_Stage__c FROM WCF_Program__c WHERE Contact__c IN :out AND Is_Service_Dog_Program__c = true ORDER BY CreatedDate DESC LIMIT 2000])
            if (seen.add(p.Contact__c) && p.Service_Dog_Stage__c != APPROVED) out.remove(p.Contact__c);
        return out;
    }
    /** The lessons need no dog, so they open once the application is approved. What is about one dog waits for the match (isHandler). */
    public static Boolean mayTrain(Id cid) { return isHandler(cid) || isApproved(cid); }

    // =========================== records ===========================
    /** Handler training's modules. The same objects also hold the Resiliency knowledge checks (Course__c = Resiliency), which stay out. */
    public static final String COURSE = 'Handler Training';
    public static List<WCF_Training_Module__c> modules() {
        return [SELECT Id, Number__c, Title__c, Summary__c, Pass_Mark__c, Unlock_After__c, Minutes__c, Ack_Text__c, Ack_Version__c
                FROM WCF_Training_Module__c WHERE Active__c = true AND (Course__c = :COURSE OR Course__c = null) ORDER BY Number__c ASC LIMIT 20];
    }

    public static List<WCF_Quiz_Question__c> questions(Id moduleId) {
        return [SELECT Id, Number__c, Type__c, Section__c, Stem__c, Choice_A__c, Choice_B__c, Choice_C__c, Choice_D__c,
                Answer__c, Points__c, Explanation__c FROM WCF_Quiz_Question__c
                WHERE Module__c = :moduleId AND Active__c = true ORDER BY Number__c ASC LIMIT 100];
    }

    /** One progress record per person and module: 18-character Contact Id, a dash, 18-character module Id. */
    public static String progressKey(Id cid, Id moduleId) {
        return String.valueOf(cid).left(18) + '-' + String.valueOf(moduleId).left(18);
    }

    /** One person's training records, enough to work out where they stand in every module. */
    public class Person {
        public Id contactId;
        public List<WCF_Training_Module__c> modules = new List<WCF_Training_Module__c>();
        public Map<Integer, WCF_Training_Module__c> byNumber = new Map<Integer, WCF_Training_Module__c>();
        public Map<Id, WCF_Module_Progress__c> progress = new Map<Id, WCF_Module_Progress__c>();   // by module Id
        public Map<Id, List<WCF_Quiz_Attempt__c>> tries = new Map<Id, List<WCF_Quiz_Attempt__c>>(); // newest first

        public Person(Id cid, List<WCF_Training_Module__c> ms, List<WCF_Module_Progress__c> ps, List<WCF_Quiz_Attempt__c> ts) {
            contactId = cid;
            for (WCF_Training_Module__c m : ms) {
                modules.add(m);
                byNumber.put(m.Number__c.intValue(), m);
                tries.put(m.Id, new List<WCF_Quiz_Attempt__c>());
            }
            for (WCF_Module_Progress__c p : ps) if (p.Contact__c == cid && p.Module__c != null) progress.put(p.Module__c, p);
            for (WCF_Quiz_Attempt__c t : ts) if (t.Contact__c == cid && tries.containsKey(t.Module__c)) tries.get(t.Module__c).add(t);
        }

        public WCF_Quiz_Attempt__c latest(WCF_Training_Module__c m) {
            List<WCF_Quiz_Attempt__c> l = tries.get(m.Id);
            return l == null || l.isEmpty() ? null : l[0];
        }
        public Boolean passed(WCF_Training_Module__c m) {
            for (WCF_Quiz_Attempt__c t : tries.get(m.Id)) if (t.Status__c == PASSED) return true;
            return false;
        }
        public WCF_Quiz_Attempt__c passedTry(WCF_Training_Module__c m) {
            for (WCF_Quiz_Attempt__c t : tries.get(m.Id)) if (t.Status__c == PASSED) return t;
            return null;
        }
        public Boolean waiting(WCF_Training_Module__c m) {
            for (WCF_Quiz_Attempt__c t : tries.get(m.Id)) if (t.Status__c == TO_MARK) return true;
            return false;
        }
        public Boolean ackNeeded(WCF_Training_Module__c m) { return String.isNotBlank(m.Ack_Text__c); }
        public Boolean ackSigned(WCF_Training_Module__c m) {
            WCF_Module_Progress__c p = progress.get(m.Id);
            return p != null && p.Ack_At__c != null && p.Ack_Version__c == m.Ack_Version__c;
        }
        public Boolean done(WCF_Training_Module__c m) { return passed(m) && (!ackNeeded(m) || ackSigned(m)); }
        Boolean doneNumber(Decimal n) {
            if (n == null) return true;
            WCF_Training_Module__c m = byNumber.get(n.intValue());
            return m == null || done(m);   // a module that isn't offered (inactive or missing) holds nobody back
        }
        /** The module to finish first, or null when it is open. */
        public Integer lockedBy(WCF_Training_Module__c m) {
            Integer n = m.Number__c.intValue();
            if (n != SAFETY && !doneNumber(SAFETY)) return SAFETY;
            if (m.Unlock_After__c == null || doneNumber(m.Unlock_After__c)) return null;
            WCF_Module_Progress__c p = progress.get(m.Id);
            if (p != null && p.Opened_By_Trainer__c) return null;
            return m.Unlock_After__c.intValue();
        }
        public Boolean open(WCF_Training_Module__c m) { return lockedBy(m) == null; }
        /** locked | open | waiting | done */
        public String state(WCF_Training_Module__c m) {
            if (done(m)) return 'done';
            if (!open(m)) return 'locked';
            if (waiting(m)) return 'waiting';
            return 'open';
        }
        /** When the quiz can be taken again; null when it can be taken now or never again. */
        public DateTime retakeAt(WCF_Training_Module__c m) {
            WCF_Quiz_Attempt__c t = latest(m);
            if (t == null || t.Submitted_At__c == null || passed(m) || waiting(m)) return null;
            DateTime at = t.Submitted_At__c.addHours(RETAKE_HOURS);
            return at > System.now() ? at : null;
        }
        public Boolean canTry(WCF_Training_Module__c m) {
            return open(m) && !passed(m) && !waiting(m) && retakeAt(m) == null;
        }
    }

    public static Person load(Id cid) {
        List<WCF_Training_Module__c> ms = modules();
        return new Person(cid, ms,
            [SELECT Id, Contact__c, Module__c, Opened_By_Trainer__c, Passed_On__c, Ack_Name__c, Ack_At__c, Ack_Version__c
             FROM WCF_Module_Progress__c WHERE Contact__c = :cid AND Module__c IN :ms LIMIT 50],
            [SELECT Id, Contact__c, Module__c, Submitted_At__c, Status__c, Points__c, Points_Possible__c, Points_Needed__c,
             Auto_Points__c, Answers__c, Written_1_Question__c, Written_1_Answer__c, Written_1_Points__c, Written_1_Max__c,
             Written_2_Question__c, Written_2_Answer__c, Written_2_Points__c, Written_2_Max__c
             FROM WCF_Quiz_Attempt__c WHERE Contact__c = :cid AND Module__c IN :ms ORDER BY Submitted_At__c DESC, CreatedDate DESC LIMIT 200]);
    }

    // =========================== marking ===========================
    /** Points needed to pass: the pass mark of the points on offer, rounded up (80% of 22 is 17.6, so 18). */
    public static Integer needed(Decimal passMark, Integer possible) {
        Decimal pm = passMark == null ? 100 : passMark;
        return ((pm * possible) / 100).round(System.RoundingMode.CEILING).intValue();
    }

    public static Boolean isWritten(WCF_Quiz_Question__c q) { return q.Type__c == WRITTEN; }
    public static Integer points(WCF_Quiz_Question__c q) { return q.Points__c == null ? 1 : q.Points__c.intValue(); }
    /** The choice letters a question offers. True or false questions are A (true) and B (false). */
    public static List<String> letters(WCF_Quiz_Question__c q) {
        if (q.Type__c == TF) return new List<String>{ 'A', 'B' };
        List<String> out = new List<String>();
        if (String.isNotBlank(q.Choice_A__c)) out.add('A');
        if (String.isNotBlank(q.Choice_B__c)) out.add('B');
        if (String.isNotBlank(q.Choice_C__c)) out.add('C');
        if (String.isNotBlank(q.Choice_D__c)) out.add('D');
        return out;
    }
    public static String choiceText(WCF_Quiz_Question__c q, String letter) {
        if (q.Type__c == TF && String.isBlank(q.Choice_A__c) && String.isBlank(q.Choice_B__c)) return letter == 'A' ? 'True' : letter == 'B' ? 'False' : null;
        if (letter == 'A') return q.Choice_A__c;
        if (letter == 'B') return q.Choice_B__c;
        if (letter == 'C') return q.Choice_C__c;
        if (letter == 'D') return q.Choice_D__c;
        return null;
    }

    public class BadAnswersException extends Exception {}

    /**
     * Marks a set of answers (question number as text => choice letter, or the written text) and returns the new try,
     * not yet inserted. Every question must be answered, with a letter it offers or a written answer of 1 to
     * MAX_WRITTEN_LENGTH characters. Throws BadAnswersException('incomplete' | 'bad_answer' | 'too_many_written').
     */
    public static WCF_Quiz_Attempt__c mark(Id cid, WCF_Training_Module__c m, List<WCF_Quiz_Question__c> qs, Map<String, Object> answers) {
        if (qs.isEmpty()) throw new BadAnswersException('no_questions');
        Set<String> asked = new Set<String>();
        for (WCF_Quiz_Question__c q : qs) asked.add(String.valueOf(q.Number__c.intValue()));
        for (String k : answers.keySet()) if (!asked.contains(k)) throw new BadAnswersException('bad_answer');

        Integer possible = 0, auto = 0, writtenMax = 0, slot = 0;
        Map<String, String> choices = new Map<String, String>();
        WCF_Quiz_Attempt__c t = new WCF_Quiz_Attempt__c(Contact__c = cid, Module__c = m.Id, Submitted_At__c = System.now());
        for (WCF_Quiz_Question__c q : qs) {
            String k = String.valueOf(q.Number__c.intValue());
            Object raw = answers.get(k);
            if (!(raw instanceof String) || String.isBlank((String) raw)) throw new BadAnswersException('incomplete');
            String a = ((String) raw).trim();
            Integer p = points(q);
            possible += p;
            if (isWritten(q)) {
                if (a.length() > MAX_WRITTEN_LENGTH) throw new BadAnswersException('bad_answer');
                slot++;
                if (slot > MAX_WRITTEN) throw new BadAnswersException('too_many_written');
                writtenMax += p;
                if (slot == 1) { t.Written_1_Question__c = q.Number__c; t.Written_1_Answer__c = a; t.Written_1_Max__c = p; }
                else { t.Written_2_Question__c = q.Number__c; t.Written_2_Answer__c = a; t.Written_2_Max__c = p; }
            } else {
                a = a.toUpperCase();
                if (!letters(q).contains(a)) throw new BadAnswersException('bad_answer');
                choices.put(k, a);
                if (a == q.Answer__c) auto += p;
            }
        }
        Integer need = needed(m.Pass_Mark__c, possible);
        t.Points_Possible__c = possible;
        t.Points_Needed__c = need;
        t.Auto_Points__c = auto;
        t.Points__c = auto;
        t.Answers__c = JSON.serialize(choices);
        // Decided now when the written answers can't change the result; otherwise a trainer marks them.
        if (writtenMax == 0 || auto >= need) t.Status__c = auto >= need ? PASSED : NOT_PASSED;
        else if (auto + writtenMax < need) t.Status__c = NOT_PASSED;
        else t.Status__c = TO_MARK;
        return t;
    }

    /** The choice answers of a try, by question number. */
    public static Map<String, String> choiceAnswers(WCF_Quiz_Attempt__c t) {
        Map<String, String> out = new Map<String, String>();
        if (String.isBlank(t.Answers__c)) return out;
        try {
            Map<String, Object> raw = (Map<String, Object>) JSON.deserializeUntyped(t.Answers__c);
            for (String k : raw.keySet()) if (raw.get(k) instanceof String) out.put(k, (String) raw.get(k));
        } catch (Exception e) { return out; }
        return out;
    }

    /** The topics (sections) of the choice questions a try got wrong, in quiz order, each once. */
    public static List<String> toReview(WCF_Quiz_Attempt__c t, List<WCF_Quiz_Question__c> qs) {
        Map<String, String> a = choiceAnswers(t);
        List<String> out = new List<String>();
        for (WCF_Quiz_Question__c q : qs) {
            if (isWritten(q)) continue;
            String mine = a.get(String.valueOf(q.Number__c.intValue()));
            if (mine == null || mine == q.Answer__c) continue;
            String s = String.isBlank(q.Section__c) ? 'Question ' + q.Number__c.intValue() : q.Section__c;
            if (!out.contains(s)) out.add(s);
        }
        return out;
    }

    // =========================== the try trigger ===========================
    /**
     * A trainer marks written answers by filling Written 1 / Written 2 Points. Once every written answer of a try is
     * marked, its total and result are worked out here, so marking in Salesforce or in the app gives the same result.
     */
    public static void beforeUpdate(List<WCF_Quiz_Attempt__c> rows, Map<Id, WCF_Quiz_Attempt__c> old) {
        for (WCF_Quiz_Attempt__c t : rows) {
            WCF_Quiz_Attempt__c o = old.get(t.Id);
            Boolean changed = t.Written_1_Points__c != o.Written_1_Points__c || t.Written_2_Points__c != o.Written_2_Points__c;
            if (!changed) continue;
            if (!inRange(t.Written_1_Points__c, t.Written_1_Max__c) || !inRange(t.Written_2_Points__c, t.Written_2_Max__c)) {
                t.addError('Written answer points must be a whole number from 0 to the points the question is worth.');
                continue;
            }
            if ((t.Written_1_Question__c == null && t.Written_1_Points__c != null) || (t.Written_2_Question__c == null && t.Written_2_Points__c != null)) {
                t.addError('This try has no written answer in that place.');
                continue;
            }
            Boolean all = (t.Written_1_Question__c == null || t.Written_1_Points__c != null)
                       && (t.Written_2_Question__c == null || t.Written_2_Points__c != null);
            Integer total = (t.Auto_Points__c == null ? 0 : t.Auto_Points__c.intValue())
                + (t.Written_1_Points__c == null ? 0 : t.Written_1_Points__c.intValue())
                + (t.Written_2_Points__c == null ? 0 : t.Written_2_Points__c.intValue());
            t.Points__c = total;
            if (all) {
                t.Status__c = total >= (t.Points_Needed__c == null ? 0 : t.Points_Needed__c.intValue()) ? PASSED : NOT_PASSED;
                t.Marked_At__c = System.now();
                t.Marked_By__c = UserInfo.getUserId();
            } else {
                t.Status__c = TO_MARK;
            }
        }
    }
    static Boolean inRange(Decimal p, Decimal max) {
        if (p == null) return true;
        return p >= 0 && p == Decimal.valueOf(p.round(System.RoundingMode.DOWN)) && max != null && p <= max;
    }

    /** Keeps each person's progress record in step with their tries: Passed On is the day of their first pass. */
    public static void afterChange(List<WCF_Quiz_Attempt__c> rows) {
        Set<Id> people = new Set<Id>(), mods = new Set<Id>();
        for (WCF_Quiz_Attempt__c t : rows) if (t.Contact__c != null && t.Module__c != null) { people.add(t.Contact__c); mods.add(t.Module__c); }
        if (people.isEmpty()) return;
        syncPassed(people, mods);
    }

    public static void syncPassed(Set<Id> people, Set<Id> mods) {
        Map<String, Date> firstPass = new Map<String, Date>();
        for (WCF_Quiz_Attempt__c t : [SELECT Contact__c, Module__c, Submitted_At__c FROM WCF_Quiz_Attempt__c
                WHERE Contact__c IN :people AND Module__c IN :mods AND Status__c = :PASSED ORDER BY Submitted_At__c ASC]) {
            String k = t.Contact__c + '|' + t.Module__c;
            // The day in Florida, like the day it was signed: in the evening there it is already the next day in UTC,
            // and the training record prints this day next to the signing day.
            if (!firstPass.containsKey(k)) firstPass.put(k, t.Submitted_At__c == null ? WCF_AppApi.todayEt()
                : Date.valueOf(t.Submitted_At__c.format('yyyy-MM-dd', 'America/New_York')));
        }
        Map<Id, WCF_Training_Module__c> ms = new Map<Id, WCF_Training_Module__c>([SELECT Id, Number__c FROM WCF_Training_Module__c
            WHERE Id IN :mods AND (Course__c = :COURSE OR Course__c = null)]);
        Map<String, WCF_Module_Progress__c> have = new Map<String, WCF_Module_Progress__c>();
        for (WCF_Module_Progress__c p : [SELECT Id, Key__c, Contact__c, Module__c, Passed_On__c FROM WCF_Module_Progress__c
                WHERE Contact__c IN :people AND Module__c IN :mods]) have.put(p.Contact__c + '|' + p.Module__c, p);
        List<WCF_Module_Progress__c> up = new List<WCF_Module_Progress__c>();
        for (Id c : people) for (Id m : mods) {
            if (!ms.containsKey(m)) continue;
            String k = c + '|' + m;
            Date d = firstPass.get(k);
            WCF_Module_Progress__c p = have.get(k);
            if (p == null && d == null) continue;
            if (p == null) up.add(new WCF_Module_Progress__c(Key__c = progressKey(c, m), Contact__c = c, Module__c = m, Passed_On__c = d));
            else if (p.Passed_On__c != d) up.add(new WCF_Module_Progress__c(Id = p.Id, Passed_On__c = d));
        }
        if (!up.isEmpty()) upsert up;
    }

    /** The person's progress record for a module, made if it isn't there yet, and locked for this change. */
    public static WCF_Module_Progress__c lockProgress(Id cid, WCF_Training_Module__c m) {
        String key = progressKey(cid, m.Id);
        List<WCF_Module_Progress__c> ps = [SELECT Id FROM WCF_Module_Progress__c WHERE Key__c = :key LIMIT 1];
        if (ps.isEmpty()) {
            try {
                insert new WCF_Module_Progress__c(Key__c = key, Contact__c = cid, Module__c = m.Id);
            } catch (DmlException e) {
                if (e.getDmlType(0) != StatusCode.DUPLICATE_VALUE) throw e;   // made at the same moment by another request
            }
        }
        return [SELECT Id, Contact__c, Module__c, Opened_By_Trainer__c, Passed_On__c, Ack_Name__c, Ack_At__c, Ack_Version__c
                FROM WCF_Module_Progress__c WHERE Key__c = :key LIMIT 1 FOR UPDATE];
    }
}
