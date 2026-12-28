/**
 * WCF_AppTracks: staff access by track (Seth, Dec 23 2026: "management for tracks" instead of named staff).
 *
 * A track is one permission set group (WCF_Resiliency_Track, WCF_Facilitator_Track, WCF_Canine_Track, WCF_Community_Track) that a super admin
 * gives or takes away in one step (WCF_AppAccess). It carries app sign-in, the track's own permission set and the app
 * roles that belong to it. Leadership holds no track and sees what their Salesforce profile allows, as before.
 *
 * The Class facilitator track (Seth and A.J., Dec 28 2026) is for whoever runs a Resiliency class and does none of the work before
 * it: running the class, slides, buddies, class notes, workbook questions and WCF_AppClassPeople, which is the one place it sees
 * intake scores. No follow-ups, and no page about a person outside a class.
 *
 * What keeps a track to its own work, outermost first:
 *  - Object and field permissions: a track's permission set simply doesn't include the other programs' records.
 *  - Restriction rules (metadata in restrictionRules/): follow-ups are in one object for every track, so Salesforce
 *    itself hides the other tracks' ones, comparing WCF_Outreach__c.Track__c with WCF_Track__c on the user.
 *  - This class, for the places where the app reads in system mode, and for what a page offers.
 *
 * Nothing here gives access. No other app class is used, so any of them can call this one.
 */
public with sharing class WCF_AppTracks {
    public static final String RESILIENCY = 'resiliency';
    public static final String FACILITATOR = 'facilitator';
    public static final String K9 = 'k9';
    public static final String COMMUNITY = 'community';
    /** High-risk and check-in follow-ups: no track's work. Only someone with a response duty sees them (WCF_AppSafety). */
    public static final String SAFETY = 'safety';
    /** A follow-up reason nobody has sorted yet: leadership only, until it is added below. */
    public static final String OTHER = 'other';

    /** The custom permission that marks each track. */
    public static final Map<String, String> PERMS = new Map<String, String>{
        RESILIENCY => 'WCF_Track_Resiliency', FACILITATOR => 'WCF_Track_Facilitator', K9 => 'WCF_Track_K9', COMMUNITY => 'WCF_Track_Community'
    };
    /** Which track each follow-up reason belongs to (WCF_Outreach__c.Reason__c). */
    static final Map<String, String> REASONS = new Map<String, String>{
        'New Interest' => RESILIENCY, 'Call Request' => RESILIENCY,
        'Service Dog Application' => K9,
        'Website Inquiry' => COMMUNITY, 'Volunteer Application' => COMMUNITY, 'Partnership Inquiry' => COMMUNITY,
        'High-Risk Result' => SAFETY, 'Check-in Follow-up' => SAFETY
    };

    public static String ofReason(String reason) {
        return reason != null && REASONS.containsKey(reason) ? REASONS.get(reason) : OTHER;
    }

    /** Before insert and update (WCF_OutreachTrackTrigger): the track follows the reason, whoever saves the record. */
    public static void stamp(List<WCF_Outreach__c> rows) {
        for (WCF_Outreach__c o : rows) o.Track__c = ofReason(o.Reason__c);
    }

    // Keyed by user, so System.runAs in tests gets its own answer.
    static Map<Id, Set<String>> cache = new Map<Id, Set<String>>();
    public static void reset() { cache.clear(); }

    /** The signed-in person's tracks. Empty for leadership. One at most when given through the app. */
    public static Set<String> held() {
        Id me = UserInfo.getUserId();
        if (!cache.containsKey(me)) {
            Set<String> mine = new Set<String>();
            for (String t : PERMS.keySet()) if (FeatureManagement.checkPermission(PERMS.get(t))) mine.add(t);
            cache.put(me, mine);
        }
        return cache.get(me);
    }

    /** The signed-in person's track, or null when they hold none. */
    public static String mine() { return held().isEmpty() ? null : new List<String>(held())[0]; }

    /** On the Class facilitator track and no other: people are theirs to see through a class only, never by search or on the person page. */
    public static Boolean classesOnly() { return held().size() == 1 && held().contains(FACILITATOR); }

    /** The signed-in person is on a track, and it isn't this one: this track's pages are not theirs. */
    public static Boolean closed(String track) { return !held().isEmpty() && !held().contains(track); }

    /**
     * May the signed-in person look at this track's program? A track holder: their own only. Anyone else: when
     * Salesforce lets them read that program's records. Asked before anything read in system mode is shown.
     */
    public static Boolean opens(String track) {
        if (!held().isEmpty()) return held().contains(track);
        if (track == RESILIENCY) return Schema.SObjectType.Program_Enrollment__c.isAccessible();
        if (track == K9) return Schema.SObjectType.WCF_Program__c.isAccessible();
        return track == COMMUNITY;
    }

    /** Does a follow-up with this reason belong in the signed-in person's lists? Safety ones are WCF_AppSafety's to decide. */
    public static Boolean works(String reason) {
        if (held().isEmpty()) return true;
        String t = ofReason(reason);
        return t == SAFETY || held().contains(t);
    }
}
