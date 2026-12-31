/**
 * WCF_Social: what the two sides of Social messages share (A.J.'s plan "Social Messaging and Salesforce Workflow", approved; Seth,
 * Dec 30 2026: "Connect Meta straight to our app"). Messages to WCF's Facebook Page and Instagram account come in through
 * WCF_SocialService, staff answer them through WCF_AppSocial, and LinkedIn ones are added there by hand. Not a REST class.
 *
 * One WCF_Social_Chat__c is one person on one platform, and it is the inquiry too: what they asked about, whose work it is, and
 * since when they wait. It is never matched to a Contact by itself. Lists mirrored in the app's src/lib/social.ts.
 */
public without sharing class WCF_Social {
    public static final Set<String> PLATFORMS = new Set<String>{ 'facebook', 'instagram', 'linkedin' };
    /** What someone can ask about, and whose work it is. OTHER is leadership's, like anything nobody has sorted yet. */
    public static final Map<String, String> TOPICS = new Map<String, String>{
        'resiliency' => WCF_AppTracks.RESILIENCY, 'health' => WCF_AppTracks.RESILIENCY, 'dog' => WCF_AppTracks.K9,
        'partner' => WCF_AppTracks.COMMUNITY, 'event' => WCF_AppTracks.COMMUNITY, 'volunteer' => WCF_AppTracks.COMMUNITY,
        'donate' => WCF_AppTracks.OTHER, 'grants' => WCF_AppTracks.OTHER, 'general' => WCF_AppTracks.OTHER
    };
    public static final Set<String> OUTCOMES = new Set<String>{ 'answered', 'form', 'passed', 'quiet', 'spam' };
    /** Where the automatic menu can be. PERSON: it is done, and people answer. */
    public static final String PERSON = 'person';
    public static final Set<String> STEPS = new Set<String>{ 'menu', 'giving', 'helping', 'offer', 'contact', 'confirm', 'done', PERSON };
    /** Whose message it is: theirs, the menu's, a staff member's from the app, or WCF's from Meta's own inbox. */
    public static final String THEIRS = 'in', AUTO = 'auto', STAFF = 'staff', META = 'meta';
    public static final String SENT = 'sent', SENDING = 'sending', FAILED = 'failed', GONE = 'gone';
    public static final Integer BODY_MAX = 4000, NAME_MAX = 120, REACH_MAX = 120, SOURCE_MAX = 120;
    /** The words of a message are kept this long. */
    public static final Integer KEEP_DAYS = 365;
    /** When the menu hasn't settled a message by then, someone at WCF gets it. */
    public static final Integer MENU_MINUTES = 60;
    static final String TZ = 'America/New_York';

    public static String trackOf(String topic) { return topic != null && TOPICS.containsKey(topic) ? TOPICS.get(topic) : WCF_AppTracks.OTHER; }
    public static Date etDay(Datetime t) { return t == null ? null : Date.valueOf(t.format('yyyy-MM-dd', TZ) + ' 00:00:00'); }
    /** The next weekday after it: when an answer is due. Holidays aren't known here. */
    public static Date dueAfter(Datetime t) {
        if (t == null) return null;
        Date d = etDay(t).addDays(1);
        // Jan 1 1900 was a Monday.
        while (Math.mod(Date.newInstance(1900, 1, 1).daysBetween(d), 7) > 4) d = d.addDays(1);
        return d;
    }
    /** Needs a safety responder: something they wrote matched the watch list, and none of them has looked after it yet. */
    public static Boolean urgent(WCF_Social_Chat__c c) { return c.Urgent__c && c.Cleared_On__c == null; }
    public static Boolean waits(WCF_Social_Chat__c c) { return c.Closed_On__c == null && c.Waits_From__c != null && c.Waits_From__c <= System.now(); }

    /** A person at WCF has answered: whatever waited in this chat is answered now, and the menu keeps out of it. */
    public static void answered(WCF_Social_Chat__c c) {
        c.Waits_From__c = null;
        c.Step__c = PERSON;
        List<WCF_Social_Message__c> ms = [SELECT Id FROM WCF_Social_Message__c WHERE Chat__c = :c.Id AND Opens__c = true AND Answered_On__c = null];
        for (WCF_Social_Message__c m : ms) m.Answered_On__c = System.now();
        update ms;
    }
    public static String iso(Datetime t) { return WCF_Feedback.iso(t); }
}
