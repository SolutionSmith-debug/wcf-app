/**
 * WCF_Workbook: what the member side (WCF_MemberWorkbook) and the staff side (WCF_AppWorkbook) of the workbook in the
 * lessons share (Seth and A.J., Dec 24 2026): notes, questions and thoughts members write in the Resiliency class and in
 * the dog handlers' training. Not a REST class.
 *
 * WHO READS IT. Shared__c on an entry says the member's page told them WCF staff can read it. Everything written since Dec 24 2026
 * has it on. Off = written while the page promised that only they could see it: WCF_AppWorkbook never selects those rows, and
 * nothing turns it on later. Shared__c on a prompt only sorts its answers: on = "What they said", off = "Notes".
 *
 * BRANCH CUES (A.J.'s participant workbook, Dec 29 2026). WCF_Workbook_Cue__c is a familiar term from one service branch and what WCF
 * uses it for: one or two for each class week, and each branch's full list (Week__c blank). WCF's own meanings, never the military's.
 *
 * Runs without sharing: nobody has access to these objects, so the two REST classes decide who gets an answer.
 */
public without sharing class WCF_Workbook {
    /** As the app names them, and as Salesforce keeps them. */
    public static final String CLASS_SIDE = 'class', DOGS = 'dogs';
    public static final Map<String, String> STORED = new Map<String, String>{ CLASS_SIDE => 'Class', DOGS => 'Dogs' };
    public static final String NOTE = 'Note', QUESTION = 'Question', THOUGHT = 'Thought', ANSWER = 'Answer';
    /** The same lists and limits as src/lib/workbook.ts. */
    public static final Set<String> TOPICS = new Set<String>{ 'What stood out', 'What was unclear', 'How I\'ll use this', 'What I\'d change', 'Something else' };
    public static final Integer TEXT_MAX = 2000, SLIDE_MAX = 200, PROMPT_MAX = 400, HELP_MAX = 600, SECTION_MAX = 80, QUESTION_MAX = 300;
    /** As a person's record names them (Contact.Branch_or_Service__c). */
    public static final Set<String> BRANCHES = new Set<String>{ 'Army', 'Marines', 'Navy', 'Air Force', 'Space Force', 'Coast Guard' };

    public static String side(String stored) { return stored == null ? null : stored.toLowerCase(); }
    /** A side the app sent, as Salesforce keeps it. */
    public static String sideIn(Object raw) {
        String s = raw instanceof String ? STORED.get((String) raw) : null;
        if (s == null) throw WCF_Fitness.stop(400, 'bad_details');
        return s;
    }
    /** Weeks 1 to 7, modules 0 to 19. */
    public static Integer lesson(String storedSide, Object raw) {
        return storedSide == 'Class' ? WCF_Fitness.whole(raw, 1, 7) : WCF_Fitness.whole(raw, 0, 19);
    }

    /** The names of every week and module, by side and number: "Class-3". */
    public static Map<String, String> titles() {
        Map<String, String> out = new Map<String, String>();
        for (WCF_Training_Module__c m : [SELECT Number__c, Title__c, Course__c FROM WCF_Training_Module__c WHERE Active__c = true AND Number__c != null
                AND (Course__c = null OR Course__c IN (:WCF_Training.COURSE, :WCF_MemberKnowledge.COURSE)) LIMIT 60])
            out.put(key(m.Course__c == WCF_MemberKnowledge.COURSE ? 'Class' : 'Dogs', m.Number__c), m.Title__c);
        return out;
    }
    public static String key(String storedSide, Decimal n) { return storedSide + '-' + (n == null ? '' : String.valueOf(n.intValue())); }

    public static List<WCF_Workbook_Prompt__c> prompts(Boolean shownOnly) {
        List<WCF_Workbook_Prompt__c> out = new List<WCF_Workbook_Prompt__c>();
        for (WCF_Workbook_Prompt__c p : [SELECT Id, Side__c, Number__c, Section__c, Text__c, Help__c, Shared__c, Again__c, Carry__c, Place__c, Shown__c FROM WCF_Workbook_Prompt__c
                ORDER BY Place__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 1000]) if (!shownOnly || p.Shown__c) out.add(p);
        return out;
    }
    /** Whether a prompt belongs in this lesson: its side and number, or blank for every one. */
    public static Boolean fits(WCF_Workbook_Prompt__c p, String storedSide, Integer n) {
        return (p.Side__c == null || p.Side__c == storedSide) && (p.Number__c == null || p.Number__c == n);
    }
    public static Map<String, Object> view(WCF_Workbook_Prompt__c p) {
        return new Map<String, Object>{ 'id' => p.Id, 'section' => p.Section__c, 'text' => p.Text__c, 'help' => p.Help__c, 'shared' => p.Shared__c, 'again' => p.Again__c,
            'every' => p.Number__c == null };
    }

    public static List<WCF_Workbook_Cue__c> cues() {
        return [SELECT Id, Branch__c, Week__c, Cue__c, Meaning__c, Use__c, Goes_With__c, Place__c, Shown__c FROM WCF_Workbook_Cue__c ORDER BY Place__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 1000];
    }
    public static Map<String, Object> view(WCF_Workbook_Cue__c c) {
        return new Map<String, Object>{ 'id' => c.Id, 'branch' => c.Branch__c, 'week' => whole(c.Week__c), 'cue' => c.Cue__c, 'meaning' => c.Meaning__c, 'use' => c.Use__c, 'goesWith' => c.Goes_With__c };
    }

    public static Object whole(Decimal d) { return d == null ? null : (Object) d.intValue(); }
    /** The Eastern day. */
    public static String day(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
}
