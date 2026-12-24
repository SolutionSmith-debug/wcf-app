/**
 * WCF_Leaderboard: what the member side (WCF_MemberLeaderboard) and the staff side (WCF_AppLeaderboard) of the
 * leaderboard share (Seth, Dec 24 2026: "for the graduates, we should do a 1 rep max and leaderboard for squat, bench,
 * deadlift, and time to run. Valid proof must be submitted to the Warriors Choice team before"). Not a REST class.
 *
 * One leaderboard for everyone with an account, volunteers and donors included (Seth, Dec 24 2026: "our leaderboard are
 * visible to everyone"; before that a class saw only itself). It never says who is in a program. Someone taken out of the
 * program or who has died is on nobody's screen, and someone taken out sees none of it, as on every other list of members.
 *
 * The video (Seth and A.J., Dec 24 2026): a member may choose, for each result, to show it to everyone with an account. Then its
 * file is kept once an admin approves, until the member stops showing it, the result comes off or a better one takes its place.
 *
 * Runs without sharing: nobody has access to WCF_Leader_Result__c, so the two REST classes decide who gets an answer.
 */
public without sharing class WCF_Leaderboard {
    public static final String WAITING = 'Waiting', POSTED = 'Posted', BACK = 'Sent back';
    public static final Set<String> LISTS = new Set<String>{ 'Women', 'Men' };
    public static final Integer BACK_DAYS = 90;
    /** Each lift, run and test: how it is measured, the least and the most. The same as LEADER_EVENTS in src/lib/leaderboard.ts (a test compares them). */
    static final Map<String, List<Object>> EVENTS = new Map<String, List<Object>>{
        'squat' => new List<Object>{ 'pounds', 1, 1500 },
        'bench' => new List<Object>{ 'pounds', 1, 1500 },
        'deadlift' => new List<Object>{ 'pounds', 1, 1500 },
        'clean' => new List<Object>{ 'pounds', 1, 1500 },
        'cleanpress' => new List<Object>{ 'pounds', 1, 1500 },
        'cleanjerk' => new List<Object>{ 'pounds', 1, 1500 },
        'snatch' => new List<Object>{ 'pounds', 1, 1500 },
        'run880' => new List<Object>{ 'time', 100, 1800 },
        'run1' => new List<Object>{ 'time', 220, 3600 },
        'run3' => new List<Object>{ 'time', 720, 7200 },
        'murph' => new List<Object>{ 'time', 1080, 14400 },
        'murphvest' => new List<Object>{ 'time', 1080, 14400 },
        'usmcpft' => new List<Object>{ 'points', 1, 300 },
        'usmccft' => new List<Object>{ 'points', 1, 300 },
        'aft' => new List<Object>{ 'points', 1, 500 },
        'prt' => new List<Object>{ 'points', 1, 100 },
        'pfra' => new List<Object>{ 'points', 1, 100 },
        'hpa' => new List<Object>{ 'points', 1, 80 },
        'uscgpft' => new List<Object>{ 'points', 1, 300 }
    };

    public static Boolean isEvent(String key) { return key != null && EVENTS.containsKey(key); }
    /** The lifts have to be seen: a picture isn't enough. */
    public static Boolean needsVideo(String key) { return EVENTS.get(key)[0] == 'pounds'; }
    public static Integer mark(String key, Object raw) { return WCF_Fitness.whole(raw, (Integer) EVENTS.get(key)[1], (Integer) EVENTS.get(key)[2]); }
    public static Boolean beats(String key, Decimal a, Decimal b) { return EVENTS.get(key)[0] == 'time' ? a < b : a > b; }

    /** Whether this member sees the leaderboard and can send a result: everyone but someone taken out of the program. */
    public static Boolean mayUse(Id cid) { return WCF_Forum.takenOut(cid) == false; }

    /** Whether this person is on the leaderboard today, so a member who sees their name there may see their photo (WCF_MemberApi.canSee). */
    public static Boolean isOn(Id cid) {
        return ![SELECT Id FROM WCF_Leader_Result__c WHERE State__c = :POSTED AND Member__c = :cid AND Member__r.npsp__Deceased__c = false
            AND (Member__r.Interest_Status__c = null OR Member__r.Interest_Status__c NOT IN :WCF_Forum.GONE) LIMIT 1].isEmpty();
    }

    /** What the leaderboard shows: each person's best posted result for each event and list. */
    public static List<WCF_Leader_Result__c> board() {
        Map<String, WCF_Leader_Result__c> best = new Map<String, WCF_Leader_Result__c>();
        for (WCF_Leader_Result__c r : [SELECT Id, Member__c, Member__r.FirstName, Member__r.LastName, Event__c, List__c, Mark__c, Done_On__c, Show_Video__c, Proof_Key__c, Proof_Type__c
                FROM WCF_Leader_Result__c WHERE State__c = :POSTED AND Member__c != null AND Member__r.npsp__Deceased__c = false
                AND (Member__r.Interest_Status__c = null OR Member__r.Interest_Status__c NOT IN :WCF_Forum.GONE) ORDER BY Done_On__c, Id LIMIT 5000]) {
            if (!isEvent(r.Event__c)) continue;
            // Two can stand after two records of one person were merged.
            String k = r.Member__c + r.Event__c + r.List__c;
            if (!best.containsKey(k) || beats(r.Event__c, r.Mark__c, best.get(k).Mark__c)) best.put(k, r);
        }
        return best.values();
    }

    /** Whether everyone may play this one's video: it is posted, its member chose to show it, and it is still stored. */
    public static Boolean playable(WCF_Leader_Result__c r) { return r.Show_Video__c && r.Proof_Key__c != null && isVideo(r.Proof_Type__c); }
    public static Boolean isVideo(String type) { return type == 'video/mp4' || type == 'video/quicktime'; }

    public static Map<String, Object> view(WCF_Leader_Result__c r) {
        return new Map<String, Object>{ 'id' => r.Id, 'event' => r.Event__c, 'list' => r.List__c, 'mark' => r.Mark__c == null ? null : r.Mark__c.intValue(), 'date' => WCF_Fitness.day(r.Done_On__c) };
    }
}
