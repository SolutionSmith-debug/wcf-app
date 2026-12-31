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
 * WHAT THERE IS TO READ (Seth, Dec 29 2026: the workbook "should serve as a reference guide for resiliency program completers who can go
 * back and review"). WCF_Workbook_Part__c is one thing a week teaches, or something for the whole program (Week__c blank). The short lessons
 * of the Check-in page (WCF_Form_Text__c, lesson.<name>.title, .week and .body) stand in their week too, so nothing is written twice. Such a
 * lesson can also have .when (when to reach for it) and .place (1 to 999; 500 without one), which only the workbook uses.
 *
 * A WEEK'S LESSONS (Seth, Dec 30 2026: "rework the workbook so it has the lessons from the week and guided reflections and notes"). What a class week has
 * to read is that week's lessons. Lesson__c on a prompt names the one it stands under: a part by its title, a short lesson by "lesson." and its name
 * (lessonNames). The same in every org, so nobody types it: staff choose it from that week's list, and WCF_AppWorkbook refuses any other. Blank, or a name
 * nothing shown in that week has, and members find the question with the week's guided reflections. A note under a lesson is an entry that carries the
 * lesson's place and title where a dog module's carries its slide (Slide_Number__c, Slide_Title__c): no field of its own.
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
    public static final Integer TEXT_MAX = 2000, SLIDE_MAX = 200, PROMPT_MAX = 400, HELP_MAX = 600, SECTION_MAX = 80, QUESTION_MAX = 300,
        TITLE_MAX = 100, WHEN_MAX = 160, BODY_MAX = 8000;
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
        for (WCF_Workbook_Prompt__c p : [SELECT Id, Side__c, Number__c, Section__c, Text__c, Help__c, Shared__c, Again__c, Carry__c, Lesson__c, Place__c, Shown__c FROM WCF_Workbook_Prompt__c
                ORDER BY Place__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 1000]) if (!shownOnly || p.Shown__c) out.add(p);
        return out;
    }
    /** Whether a prompt belongs in this lesson: its side and number, or blank for every one. */
    public static Boolean fits(WCF_Workbook_Prompt__c p, String storedSide, Integer n) {
        return (p.Side__c == null || p.Side__c == storedSide) && (p.Number__c == null || p.Number__c == n);
    }
    /** lesson: the lesson of its week it stands under, as lessonNames names it. Only a question for one class week has one. */
    public static Map<String, Object> view(WCF_Workbook_Prompt__c p) {
        return new Map<String, Object>{ 'id' => p.Id, 'section' => p.Section__c, 'text' => p.Text__c, 'help' => p.Help__c, 'shared' => p.Shared__c, 'again' => p.Again__c,
            'every' => p.Number__c == null, 'lesson' => p.Side__c == 'Class' && p.Number__c != null ? p.Lesson__c : null };
    }
    /** What a short lesson from the Check-in page is called in Lesson__c. A part of the reading goes by its own title. */
    public static String lessonName(String name) { return 'lesson.' + name; }
    /**
     * Every lesson of every class week that a question can stand under, in the workbook's order: week, value (what Lesson__c keeps), title, and
     * shown (false = a part members don't see yet). For the staff page's list and for the check when a prompt is saved.
     */
    public static List<Map<String, Object>> lessonNames() {
        List<Map<String, Object>> all = new List<Map<String, Object>>();
        for (WCF_Workbook_Part__c p : parts()) if (p.Week__c != null) all.add(new Map<String, Object>{ 'week' => p.Week__c.intValue(), 'value' => p.Title__c, 'title' => p.Title__c, 'shown' => p.Shown__c,
            'order' => p.Place__c == null ? 999 : p.Place__c.intValue() });
        for (Map<String, Object> l : lessons()) all.add(new Map<String, Object>{ 'week' => l.get('week'), 'value' => lessonName((String) l.get('lesson')), 'title' => l.get('title'), 'shown' => true, 'order' => l.get('order') });
        Map<String, Map<String, Object>> sorted = new Map<String, Map<String, Object>>();
        List<String> keys = new List<String>();
        for (Integer i = 0; i < all.size(); i++) {
            String k = String.valueOf(all[i].get('week')) + '-' + String.valueOf(all[i].remove('order')).leftPad(3, '0') + '-' + String.valueOf(i).leftPad(4, '0');
            keys.add(k);
            sorted.put(k, all[i]);
        }
        keys.sort();
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (String k : keys) out.add(sorted.get(k));
        return out;
    }
    /** Whether a class week has a lesson by that name, shown or not. */
    public static Boolean isLesson(Integer week, String value) {
        for (Map<String, Object> l : lessonNames()) if (l.get('week') == week && value != null && value.equals((String) l.get('value'))) return true;   // equals: a capital letter counts
        return false;
    }

    public static List<WCF_Workbook_Cue__c> cues() {
        return [SELECT Id, Branch__c, Week__c, Cue__c, Meaning__c, Use__c, Goes_With__c, Place__c, Shown__c FROM WCF_Workbook_Cue__c ORDER BY Place__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 1000];
    }
    public static Map<String, Object> view(WCF_Workbook_Cue__c c) {
        return new Map<String, Object>{ 'id' => c.Id, 'branch' => c.Branch__c, 'week' => whole(c.Week__c), 'cue' => c.Cue__c, 'meaning' => c.Meaning__c, 'use' => c.Use__c, 'goesWith' => c.Goes_With__c };
    }

    public static List<WCF_Workbook_Part__c> parts() {
        return [SELECT Id, Week__c, Title__c, When__c, Body__c, Place__c, Shown__c FROM WCF_Workbook_Part__c ORDER BY Week__c ASC NULLS LAST, Place__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 1000];
    }
    /** The Check-in page's short lessons, by name. One without a title, a week or words is left out. */
    public static List<Map<String, Object>> lessons() {
        Map<String, Map<String, String>> all = new Map<String, Map<String, String>>();
        for (WCF_Form_Text__c t : [SELECT Key__c, Text__c FROM WCF_Form_Text__c WHERE Key__c LIKE 'lesson.%' ORDER BY Key__c LIMIT 600]) {
            List<String> k = t.Key__c.split('\\.');
            if (k.size() != 3 || String.isBlank(t.Text__c)) continue;
            if (!all.containsKey(k[1])) all.put(k[1], new Map<String, String>());
            all.get(k[1]).put(k[2], t.Text__c.trim());
        }
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (String name : all.keySet()) {
            Map<String, String> t = all.get(name);
            String week = t.get('week'), place = t.get('place');
            if (t.get('title') == null || t.get('body') == null || week == null || !Pattern.matches('[1-7]', week)) continue;
            out.add(new Map<String, Object>{ 'lesson' => name, 'week' => Integer.valueOf(week), 'title' => t.get('title'), 'when' => t.get('when'), 'body' => t.get('body'),
                'order' => place != null && Pattern.matches('[1-9]\\d{0,2}', place) ? Integer.valueOf(place) : 500 });
        }
        return out;
    }
    /** Everything a member can read, in order: the parts WCF shows and the short lessons. n = one week only; null = every week, and then what is for the whole program. */
    public static List<Object> reading(Integer n) {
        List<Map<String, Object>> all = new List<Map<String, Object>>();
        for (WCF_Workbook_Part__c p : parts()) if (p.Shown__c) all.add(view(p));
        all.addAll(lessons());
        Map<String, Object> sorted = new Map<String, Object>();
        List<String> keys = new List<String>();
        for (Integer i = 0; i < all.size(); i++) {
            Integer w = (Integer) all[i].get('week');
            if (n != null && w != n) continue;
            String k = String.valueOf(w == null ? 8 : w) + '-' + String.valueOf(all[i].get('order')).leftPad(3, '0') + '-' + String.valueOf(i).leftPad(4, '0');
            keys.add(k);
            sorted.put(k, all[i]);
        }
        keys.sort();
        List<Object> out = new List<Object>();
        for (String k : keys) out.add(sorted.get(k));
        return out;
    }
    public static Map<String, Object> view(WCF_Workbook_Part__c p) {
        return new Map<String, Object>{ 'id' => p.Id, 'week' => whole(p.Week__c), 'title' => p.Title__c, 'when' => p.When__c, 'body' => p.Body__c, 'order' => p.Place__c == null ? 999 : p.Place__c.intValue() };
    }

    public static Object whole(Decimal d) { return d == null ? null : (Object) d.intValue(); }
    /** The Eastern day. */
    public static String day(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
}
