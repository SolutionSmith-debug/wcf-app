/**
 * WCF_Feedback: what the two sides of the app's Feedback page share (Seth, Dec 29 2026: "a feedback tab where people can submit a bug
 * report, feedback, or suggestions", "for all users"). Members send it through WCF_MemberFeedback, staff through WCF_AppFeedback, and
 * any admin reads all of it there. Not a REST class.
 *
 * "closed" means only that WCF is finished with it: nobody is told that something was fixed or turned down. Limits mirrored in the
 * app's src/lib/feedback.ts.
 */
public without sharing class WCF_Feedback {
    public static final Set<String> KINDS = new Set<String>{ 'bug', 'feedback', 'suggestion' }, STATES = new Set<String>{ 'new', 'working', 'closed' };
    public static final Integer TEXT_MAX = 2000, ABOUT_MAX = 120, DEVICE_MAX = 60;
    /** How many of their own a person sees, newest first. */
    @TestVisible static Integer mineMax = 100;
    /** How many in 24 hours: one member, and one staff login, which several people may share. */
    @TestVisible static Integer memberDay = 10, staffDay = 50;

    /** The record for what a form sent, not saved yet. Anything a form doesn't send is refused. */
    public static WCF_App_Feedback__c fresh(Map<String, Object> b) {
        String kind = WCF_Fitness.text(b.get('kind'), 12), text = WCF_Fitness.text(b.get('text'), TEXT_MAX), device = WCF_Fitness.text(b.get('device'), DEVICE_MAX);
        if (kind == null || !KINDS.contains(kind) || text == null || (device != null && kind != 'bug')) throw WCF_Fitness.stop(400, 'bad_details');
        return new WCF_App_Feedback__c(Kind__c = kind, Body__c = text, About__c = WCF_Fitness.text(b.get('about'), ABOUT_MAX), Device__c = device, State__c = 'new');
    }
    /** Since when the day's limit counts. */
    public static Datetime dayAgo() { return System.now().addHours(-24); }
    /** One as the person who sent it sees it: never who at WCF is on it. The Worker keeps the Id to itself. */
    public static Map<String, Object> sent(WCF_App_Feedback__c f) {
        return new Map<String, Object>{ 'id' => f.Id, 'kind' => f.Kind__c, 'about' => f.About__c, 'text' => f.Body__c, 'state' => f.State__c, 'on' => iso(f.CreatedDate) };
    }
    public static String iso(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
}
