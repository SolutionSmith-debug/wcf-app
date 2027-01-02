/**
 * WCF_GrantFacts: the numbers grant forms ask for, counted from WCF's own records each time someone opens the page (Seth, Dec 31 2026:
 * "stored there and constantly updating"). WCF_AppGrantAnswers calls it, after its role check. Not a REST class, and it saves nothing.
 *
 * Every count goes by the rule that is already there: people served by the Funder report (WCF_AppDevelopment.Outcomes), check-in results by
 * the public results page (WCF_PublicResults), so what goes into a grant is what the website says. A new count is added the same way, and only
 * when WCF needs it.
 *
 * It reads in system mode, so only totals leave: never a name, an Id or one person's answer. How many of them are veterans isn't said for a
 * group under MIN_GROUP people, nor where one could be worked out from the others. A part that can't be counted is null, and never takes the
 * other with it.
 */
public without sharing class WCF_GrantFacts {
    static final Integer MIN_GROUP = 5;
    static final Set<String> MILITARY = new Set<String>{ 'Army', 'Marines', 'Navy', 'Air Force', 'Space Force', 'Coast Guard' };

    /** Everything on "Facts for grants". */
    public static Map<String, Object> now() { return worked(new List<String>{ 'counts', 'results' }); }
    /** "Resiliency results" alone, which doesn't wait for the other counts. */
    public static Map<String, Object> measured() { return worked(new List<String>{ 'results' }); }

    static Map<String, Object> worked(List<String> parts) {
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        for (String part : parts) {
            Object found = null;
            try {
                found = part == 'counts' ? (Object) counts() : (Object) results();
            } catch (Exception e) { System.debug(LoggingLevel.ERROR, 'WCF_GrantFacts ' + part + ' ' + e.getTypeName() + ' line ' + e.getLineNumber()); }
            out.put(part, found);
        }
        return out;
    }

    /** The Funder report's counts for this year so far, last year and all time, each with how many of the people served are veterans. */
    static List<Object> counts() {
        List<Object> out = new List<Object>();
        for (String period : new List<String>{ 'ytd', 'last-year', 'all' }) {
            WCF_AppDevelopment.Outcomes o = new WCF_AppDevelopment.Outcomes();
            Map<String, Object> r = o.report(period);
            Integer n = countVeterans(o.served);
            r.put('veterans', veterans(n, o.served.size()));
            r.put('veteransAtLeast', veteransAtLeast(n, o.served.size()));
            out.add(r);
        }
        return out;
    }

    /** People with a military branch on their record. */
    static Integer countVeterans(Set<Id> who) {
        Integer n = 0;
        for (Contact c : [SELECT Branch_or_Service__c FROM Contact WHERE Id IN :who AND Branch_or_Service__c != null]) if (isVeteran(c.Branch_or_Service__c)) n++;
        return n;
    }
    /**
     * How many of everyone served are veterans. Null when they, or everyone else, are too few to say: next to how many were served, the number
     * would point to someone. Everyone else is first responders and people with no service on their record together.
     */
    @TestVisible static Integer veterans(Integer n, Integer served) { return few(n) || few(served - n) ? null : n; }
    /**
     * When only everyone else is too few: the number there are at least, worked out from how many were served and never from who they are. It
     * says that the others are fewer than MIN_GROUP, which is all that a missing number says too. Null whenever the number itself is said.
     */
    @TestVisible static Integer veteransAtLeast(Integer n, Integer served) {
        Integer least = served - (MIN_GROUP - 1);
        return few(served - n) && !few(n) && least >= MIN_GROUP ? least : null;
    }
    @TestVisible static Boolean isVeteran(String picked) {
        for (String p : picked.split(';')) if (MILITARY.contains(p)) return true;
        return false;
    }
    static Boolean few(Integer n) { return n > 0 && n < MIN_GROUP; }

    /**
     * What changed for the people who answered at intake and again later, as the website's results page has it: for each area how many people, the
     * average at both times and the share who improved. With it, how many answered at intake, how many of the measured people have a service dog
     * (only where the website gives the two groups apart), the months the answers are from and about how long lay between the two.
     */
    static Map<String, Object> results() {
        Map<String, Object> r = WCF_PublicResults.build(WCF_AppApi.todayEt()), groups = (Map<String, Object>) r.get('groups'), counted = (Map<String, Object>) r.get('counts');
        Map<String, Object> everyone = (Map<String, Object>) groups.get('all'), withDog = (Map<String, Object>) groups.get('withDog');
        List<Object> areas = new List<Object>();
        if (everyone != null) {
            Map<String, Object> measures = (Map<String, Object>) everyone.get('measures');
            for (String k : measures.keySet()) {
                Map<String, Object> one = (Map<String, Object>) measures.get(k);
                if (one != null) areas.add(new Map<String, Object>{ 'key' => k, 'n' => one.get('n'), 'improved' => one.get('improvedPct'), 'start' => one.get('start'), 'latest' => one.get('latest') });
            }
        }
        Map<String, Object> out = new Map<String, Object>{ 'people' => counted.get('withFollowUp'), 'started' => counted.get('startedWithIntake'), 'withDog' => withDog == null ? null : withDog.get('n'), 'areas' => areas };
        out.putAll(span());
        return out;
    }

    /**
     * From which month to which, and the weeks between a person's first and latest answers for the middle person. The same rows, in the same
     * order, as WCF_PublicResults reads. Months and whole weeks only, and nothing for fewer than MIN_GROUP people, so no one's day is given away.
     */
    static Map<String, Object> span() {
        Map<Id, Date> first = new Map<Id, Date>(), latest = new Map<Id, Date>();
        Set<Id> seen = new Set<Id>();
        for (Assessment_Result__c a : [SELECT Contact__c, Assessment_Wave__c, Administration_Date__c, CreatedDate FROM Assessment_Result__c
                WHERE Contact__c != null AND Assessment_Wave__c != null AND Assessment_Wave__c != 'Unspecified' AND (NOT Contact__r.Name LIKE '%ZZTEST%')
                AND (Cohort__c = null OR (NOT Cohort__r.Name LIKE '%ZZTEST%')) WITH SYSTEM_MODE ORDER BY Contact__c, Administration_Date__c NULLS LAST, CreatedDate, Id LIMIT 10000]) {
            Date given = a.Administration_Date__c == null ? a.CreatedDate.date() : a.Administration_Date__c;
            if (seen.add(a.Contact__c)) { if (a.Assessment_Wave__c == 'Baseline') first.put(a.Contact__c, given); }
            else if (first.containsKey(a.Contact__c)) latest.put(a.Contact__c, given);
        }
        if (latest.size() < MIN_GROUP) return new Map<String, Object>();
        Date start, last;
        List<Integer> days = new List<Integer>();
        for (Id who : latest.keySet()) {
            if (start == null || first.get(who) < start) start = first.get(who);
            if (last == null || latest.get(who) > last) last = latest.get(who);
            days.add(first.get(who).daysBetween(latest.get(who)));
        }
        days.sort();
        return new Map<String, Object>{ 'start' => String.valueOf(start).left(7), 'end' => String.valueOf(last).left(7), 'weeks' => Math.round(days[days.size() / 2] / 7.0) };
    }
}
