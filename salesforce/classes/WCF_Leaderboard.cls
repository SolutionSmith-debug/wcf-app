/**
 * WCF_Leaderboard: what the member side (WCF_MemberLeaderboard) and the staff side (WCF_AppLeaderboard) of the classes'
 * and graduates' leaderboards share (Seth, Dec 24 2026: "for the graduates, we should do a 1 rep max and leaderboard for squat, bench,
 * deadlift, and time to run. Valid proof must be submitted to the Warriors Choice team before"). Not a REST class.
 *
 * Two kinds of leaderboard (Seth, Dec 24 2026: "available to the cohorts just inside of the cohorts, and then after they
 * graduate, they join the graduate network"). Someone in a class sees and is seen by that class only; a graduate, by graduates.
 * Nothing about which is stored: it is worked out each time, so a result moves by itself when its member finishes.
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

    /** The leaderboard this member is on today: the graduates' once they have finished, before that their class's. Null = neither, or taken out of the program. */
    public static WCF_Forum.Space placeOf(Id cid) {
        WCF_Forum.Space mine;
        for (WCF_Forum.Space s : WCF_Forum.spacesFor(cid)) {
            if (s.kind == 'graduates') return s;
            if (s.kind == 'class') mine = s;
        }
        return mine;
    }

    /**
     * What one leaderboard shows: each person's best posted result for each event and list. Someone who is no longer on
     * that class's or the Graduates list stops showing (WCF_Forum.listed is those lists' own rule).
     */
    public static List<WCF_Leader_Result__c> board(WCF_Forum.Space place) {
        if (place == null) return new List<WCF_Leader_Result__c>();
        Map<String, WCF_Leader_Result__c> best = new Map<String, WCF_Leader_Result__c>();
        Set<Id> people = new Set<Id>();
        for (WCF_Leader_Result__c r : [SELECT Id, Member__c, Member__r.FirstName, Member__r.LastName, Event__c, List__c, Mark__c, Done_On__c
                FROM WCF_Leader_Result__c WHERE State__c = :POSTED AND Member__c != null ORDER BY Done_On__c, Id LIMIT 5000]) {
            if (!isEvent(r.Event__c)) continue;
            // Two can stand after two records of one person were merged.
            String k = r.Member__c + r.Event__c + r.List__c;
            if (!best.containsKey(k) || beats(r.Event__c, r.Mark__c, best.get(k).Mark__c)) best.put(k, r);
            people.add(r.Member__c);
        }
        Set<Id> listed = WCF_Forum.listed(place.kind, place.key, people);
        List<WCF_Leader_Result__c> out = new List<WCF_Leader_Result__c>();
        for (WCF_Leader_Result__c r : best.values()) if (listed.contains(r.Member__c)) out.add(r);
        return out;
    }

    public static Map<String, Object> view(WCF_Leader_Result__c r) {
        return new Map<String, Object>{ 'id' => r.Id, 'event' => r.Event__c, 'list' => r.List__c, 'mark' => r.Mark__c == null ? null : r.Mark__c.intValue(), 'date' => WCF_Fitness.day(r.Done_On__c) };
    }
}
