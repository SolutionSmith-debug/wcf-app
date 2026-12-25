/**
 * WCF_Buddies: what both sides of battle buddies share (Seth and A.J., Dec 24 2026). Two people in one Resiliency class, or
 * three when the number is odd, call each other for about five minutes once a week, in every week of the class.
 *
 * A group is a value on the enrollment (Buddy_Group__c): the class's Id, the day it was made and something random. It counts
 * only while it starts with the class the enrollment is in now, so someone moved to another class is never matched with
 * strangers, and only among people still in that class. A group is never changed: a new pairing is a new value.
 *
 * Runs without sharing on purpose: callers check who is asking first (WCF_AppBuddies, WCF_MemberBuddies).
 */
public without sharing class WCF_Buddies {
    public static final Set<String> IN_CLASS = new Set<String>{ 'Enrolled', 'Active' };
    public static final Integer LEAST = 2, MOST = 3;
    /** How many weeks back staff and members see, this one not counted. */
    public static final Integer WEEKS_BACK = 4;
    static final String SHAPE = '[a-zA-Z0-9]{18}-\\d{8}-[0-9a-f]{12}';

    /** The Monday that day's week began. (Jan 1 1900 was a Monday.) */
    public static Date weekOf(Date d) { return d.addDays(-Math.mod(Date.newInstance(1900, 1, 1).daysBetween(d), 7)); }

    public static String fresh(Id cohort) {
        String day = WCF_Fitness.day(WCF_Fitness.today()).remove('-');
        return String.valueOf(cohort) + '-' + day + '-' + EncodingUtil.convertToHex(Crypto.generateAesKey(128)).left(12);
    }
    /** The group, or null when it isn't one of this class. */
    public static String groupIn(Program_Enrollment__c pe) {
        String g = pe.Buddy_Group__c;
        return g != null && pe.Cohort__c != null && Pattern.matches(SHAPE, g) && g.startsWith(String.valueOf(pe.Cohort__c)) ? g : null;
    }
    /** The day a group was made. */
    public static Date madeOn(String g) {
        String d = g.split('-')[1];
        return Date.newInstance(Integer.valueOf(d.left(4)), Integer.valueOf(d.mid(4, 2)), Integer.valueOf(d.right(2)));
    }

    /** The weeks each group said it talked: this week and the four before it, as Mondays. */
    public static Map<String, List<String>> talked(Set<String> groups) {
        Map<String, List<String>> out = new Map<String, List<String>>();
        for (String g : groups) out.put(g, new List<String>());
        Date since = weekOf(WCF_Fitness.today()).addDays(-7 * WEEKS_BACK);
        if (!groups.isEmpty()) for (WCF_Buddy_Call__c c : [SELECT Group__c, Week_Of__c FROM WCF_Buddy_Call__c WHERE Group__c IN :groups AND Week_Of__c >= :since ORDER BY Week_Of__c])
            if (out.containsKey(c.Group__c)) out.get(c.Group__c).add(WCF_Fitness.day(c.Week_Of__c));
        return out;
    }

    /** Puts people in a group, or in none, and forgets any number they showed the last one. */
    public static void put(Map<Id, String> groupOf) {
        List<Program_Enrollment__c> rows = new List<Program_Enrollment__c>();
        for (Id e : groupOf.keySet()) rows.add(new Program_Enrollment__c(Id = e, Buddy_Group__c = groupOf.get(e), Buddy_Phone__c = null, Buddy_Phone_Group__c = null));
        if (!rows.isEmpty()) update rows;
    }
}
