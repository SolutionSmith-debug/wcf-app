/**
 * WCF_GrantFacts: the numbers grant forms ask for most, counted from WCF's own records each time someone opens the page (Seth, Dec 31
 * 2026: "stored there and constantly updating"). WCF_AppGrantAnswers calls it, after its role check. Not a REST class, and it saves nothing.
 *
 * Every count goes by the rule that is already there: people served by the Funder report (WCF_AppDevelopment.Outcomes), check-in results
 * by the public results page (WCF_PublicResults), volunteer hours by the Volunteers page (WCF_AppEvents), directors by the Board page.
 *
 * It reads in system mode, so only totals leave: never a name, an Id, a birth date or one person's answer. The one exception is the
 * directors, by name and office. Nothing is given for a group under MIN_GROUP people, nor where one could be worked out from the others.
 * A part that can't be counted is null, and never takes the others with it.
 */
public without sharing class WCF_GrantFacts {
    static final Integer MIN_GROUP = 5;
    static final String OTHERS = 'Others', SEVERAL = 'More than one branch', FIRST = 'First Responder';
    static final Set<String> MILITARY = new Set<String>{ 'Army', 'Marines', 'Navy', 'Air Force', 'Space Force', 'Coast Guard' };

    public static Map<String, Object> now() {
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        for (String part : new List<String>{ 'people', 'volunteers', 'board', 'results' }) {
            Object found = null;
            try {
                found = part == 'people' ? (Object) people() : part == 'volunteers' ? (Object) volunteers() : part == 'board' ? (Object) board() : (Object) results();
            } catch (Exception e) { System.debug(LoggingLevel.ERROR, 'WCF_GrantFacts ' + part + ' ' + e.getTypeName() + ' line ' + e.getLineNumber()); }
            out.put(part, found);
        }
        return out;
    }

    // ── people served ────────────────────────────────────────────────────────

    static Map<String, Object> people() {
        List<Object> counts = new List<Object>();
        Map<String, Set<Id>> served = new Map<String, Set<Id>>();
        Map<String, Map<String, Object>> reports = new Map<String, Map<String, Object>>();
        // "all" is last, and holds everyone the other two do.
        for (String period : new List<String>{ 'ytd', 'last-year', 'all' }) {
            WCF_AppDevelopment.Outcomes o = new WCF_AppDevelopment.Outcomes();
            reports.put(period, o.report(period));
            served.put(period, o.served);
        }
        Set<Id> everyone = served.get('all');
        Map<Id, String> service = new Map<Id, String>();
        Map<String, Integer> branch = new Map<String, Integer>(), gender = new Map<String, Integer>(), age = new Map<String, Integer>();
        Date today = WCF_AppApi.todayEt();
        for (Contact c : [SELECT Id, Branch_or_Service__c, Gender__c, Birthdate FROM Contact WHERE Id IN :everyone]) {
            String s = serviceOf(c.Branch_or_Service__c);
            if (s != null) { service.put(c.Id, s); add(branch, s); }
            if (c.Gender__c != null && c.Gender__c != 'Prefer Not To Say') add(gender, c.Gender__c);
            if (c.Birthdate != null) add(age, ageOf(c.Birthdate, today));
        }
        for (String period : reports.keySet()) {
            Map<String, Object> r = reports.get(period);
            r.put('veterans', veterans(served.get(period), service));
            counts.add(r);
        }
        return new Map<String, Object>{ 'counts' => counts, 'served' => everyone.size(), 'branch' => split(branch), 'gender' => split(gender), 'age' => split(age) };
    }

    /** One place for each person, so the groups add up: a branch, more than one, or a first responder with no military branch. */
    @TestVisible static String serviceOf(String picked) {
        if (String.isBlank(picked)) return null;
        String one = null;
        Boolean first = false;
        for (String p : picked.split(';')) {
            if (MILITARY.contains(p)) one = one == null ? p : SEVERAL;
            else if (p == FIRST) first = true;
        }
        return one != null ? one : first ? FIRST : null;
    }
    @TestVisible static String ageOf(Date born, Date today) {
        Integer years = today.year() - born.year() - (today.month() < born.month() || (today.month() == born.month() && today.day() < born.day()) ? 1 : 0);
        return years < 18 ? 'Under 18' : years < 35 ? '18 to 34' : years < 45 ? '35 to 44' : years < 55 ? '45 to 54' : years < 65 ? '55 to 64' : '65 and over';
    }
    /** People with a military branch on their record. Null when they, or those with only another service, are too few to say. */
    static Integer veterans(Set<Id> who, Map<Id, String> service) {
        Integer n = 0, others = 0;
        for (Id p : who) if (service.containsKey(p)) { if (service.get(p) == FIRST) others++; else n++; }
        return few(n) || few(others) ? null : n;
    }
    static Boolean few(Integer n) { return n > 0 && n < MIN_GROUP; }
    static void add(Map<String, Integer> m, String k) { m.put(k, (m.containsKey(k) ? m.get(k) : 0) + 1); }

    /** Groups of MIN_GROUP or more, largest first. Smaller ones are one number together, and the next smallest joins them until that number is large enough too. */
    @TestVisible static Map<String, Object> split(Map<String, Integer> counts) {
        Integer known = 0, others = 0;
        List<Slice> big = new List<Slice>();
        for (String k : counts.keySet()) {
            Integer n = counts.get(k);
            known += n;
            if (n >= MIN_GROUP) big.add(new Slice(k, n)); else others += n;
        }
        big.sort();
        while (few(others) && !big.isEmpty()) others += big.remove(big.size() - 1).n;
        if (big.isEmpty()) return null;
        List<Object> groups = new List<Object>();
        for (Slice s : big) groups.add(new Map<String, Object>{ 'name' => s.name, 'n' => s.n });
        if (others > 0) groups.add(new Map<String, Object>{ 'name' => OTHERS, 'n' => others });
        return new Map<String, Object>{ 'known' => known, 'groups' => groups };
    }
    class Slice implements Comparable {
        String name;
        Integer n;
        Slice(String name, Integer n) { this.name = name; this.n = n; }
        public Integer compareTo(Object other) {
            Slice o = (Slice) other;
            return n != o.n ? o.n - n : name.compareTo(o.name);
        }
    }

    // ── volunteers, directors, results ───────────────────────────────────────

    /** Hours that count, by the day they were given: this year up to today, and last year. */
    static List<Object> volunteers() {
        Date today = WCF_AppApi.todayEt(), start = Date.newInstance(today.year() - 1, 1, 1);
        Map<Integer, Set<Id>> who = new Map<Integer, Set<Id>>{ today.year() => new Set<Id>(), today.year() - 1 => new Set<Id>() };
        Map<Integer, Decimal> hours = new Map<Integer, Decimal>{ today.year() => 0, today.year() - 1 => 0 };
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Contact__c, GW_Volunteers__Hours_Worked__c, GW_Volunteers__Start_Date__c FROM GW_Volunteers__Volunteer_Hours__c
                WHERE (GW_Volunteers__Status__c = :WCF_AppEvents.DONE OR Checked_In_At__c != null) AND GW_Volunteers__Start_Date__c >= :start AND GW_Volunteers__Start_Date__c <= :today
                AND GW_Volunteers__Contact__c != null AND (NOT GW_Volunteers__Contact__r.Name LIKE '%ZZTEST%') LIMIT 20000]) {
            Integer y = h.GW_Volunteers__Start_Date__c.year();
            who.get(y).add(h.GW_Volunteers__Contact__c);
            if (h.GW_Volunteers__Hours_Worked__c != null) hours.put(y, hours.get(y) + h.GW_Volunteers__Hours_Worked__c);
        }
        List<Object> out = new List<Object>();
        for (Integer y : new List<Integer>{ today.year(), today.year() - 1 }) out.add(new Map<String, Object>{ 'year' => y, 'people' => who.get(y).size(), 'hours' => hours.get(y) });
        return out;
    }

    /** The voting directors in office. */
    static List<Object> board() {
        List<Object> out = new List<Object>();
        for (WCF_Board_Seat__c s : [SELECT Name, Office__c FROM WCF_Board_Seat__c WHERE Active__c = true AND Voting__c = true AND (NOT Name LIKE '%ZZTEST%') ORDER BY Name LIMIT 60])
            out.add(new Map<String, Object>{ 'name' => s.Name, 'office' => s.Office__c == 'None' ? null : s.Office__c });
        return out;
    }

    /** How many people have a check-in after their first one, and the share who improved in each area: what the website's results page shows. */
    static Map<String, Object> results() {
        Map<String, Object> r = WCF_PublicResults.build(WCF_AppApi.todayEt());
        Map<String, Object> everyone = (Map<String, Object>) ((Map<String, Object>) r.get('groups')).get('all');
        List<Object> areas = new List<Object>();
        if (everyone != null) {
            Map<String, Object> measures = (Map<String, Object>) everyone.get('measures');
            for (String k : measures.keySet()) {
                Map<String, Object> one = (Map<String, Object>) measures.get(k);
                if (one != null) areas.add(new Map<String, Object>{ 'key' => k, 'n' => one.get('n'), 'improved' => one.get('improvedPct') });
            }
        }
        return new Map<String, Object>{ 'people' => ((Map<String, Object>) r.get('counts')).get('withFollowUp'), 'areas' => areas };
    }
}
