/**
 * WCF_GrantFacts: the numbers grant forms ask for, counted from WCF's own records each time someone opens the page (Seth, Dec 31 2026:
 * "stored there and constantly updating"). WCF_AppGrantAnswers calls it, after its role check. Not a REST class, and it saves nothing.
 *
 * Every count goes by the rule that is already there: people served by the Funder report (WCF_AppDevelopment.Outcomes), check-in results by
 * the public results page (WCF_PublicResults). A new count is added the same way, and only when WCF needs it.
 *
 * It reads in system mode, so only totals leave: never a name, an Id or one person's answer. How many of them are veterans isn't said for a
 * group under MIN_GROUP people, nor where one could be worked out from the others. A part that can't be counted is null, and never takes the
 * other with it.
 */
public without sharing class WCF_GrantFacts {
    static final Integer MIN_GROUP = 5;
    static final Set<String> MILITARY = new Set<String>{ 'Army', 'Marines', 'Navy', 'Air Force', 'Space Force', 'Coast Guard' };

    public static Map<String, Object> now() {
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        for (String part : new List<String>{ 'counts', 'results' }) {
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
            r.put('veterans', veterans(o.served));
            out.add(r);
        }
        return out;
    }

    /** People with a military branch on their record. Null when they, or those with only another service, are too few to say. */
    static Integer veterans(Set<Id> who) {
        Integer n = 0, others = 0;
        for (Contact c : [SELECT Branch_or_Service__c FROM Contact WHERE Id IN :who AND Branch_or_Service__c != null])
            if (isVeteran(c.Branch_or_Service__c)) n++; else others++;
        return few(n) || few(others) ? null : n;
    }
    @TestVisible static Boolean isVeteran(String picked) {
        for (String p : picked.split(';')) if (MILITARY.contains(p)) return true;
        return false;
    }
    static Boolean few(Integer n) { return n > 0 && n < MIN_GROUP; }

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
