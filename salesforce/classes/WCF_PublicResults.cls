/**
 * WCF_PublicResults (Dec 2026): group-level Resiliency Program results for the public website page
 * /resiliency-program-results/. Served by the WCF Engine Hooks site at /hooks/services/apexrest/wcfresults (GET, JSON).
 * Seth, Dec 14 2026: the page updates with the program's data; every participant counts (including people who
 * declined research); group numbers only.
 * Privacy rules built in: no names, ids, dates of individuals or individual scores ever leave this class; any group
 * or measure with fewer than MIN_GROUP people is left out (null); the Resiliency-only / with-a-dog split is only
 * given when BOTH groups reach MIN_GROUP, so a small group cannot be worked out by subtraction.
 * Method (same as the Program Overview): results with wave Unspecified, and made-up people, classes and dogs (WCF_TestRecords),
 * are ignored; a person's starting point is their Baseline result; change = latest later result minus Baseline (two results of
 * one day and one save: in the order they were saved, so the answer is the same each time). Dog group =
 * the person is the Recipient of a Dog in status Placed.
 */
@RestResource(urlMapping='/wcfresults')
global without sharing class WCF_PublicResults {
    public static final Integer MIN_GROUP = 5;
    /** key => field. Keys are what the website reads. */
    public static final Map<String, String> MEASURES = new Map<String, String>{
        'ptsd' => 'PCL5_Total__c', 'wellbeing' => 'WHO5_Standard__c', 'regulation' => 'DERS_Total__c',
        'resilience' => 'CDRISC_Total__c', 'support' => 'MSPSS_Total_Average__c',
        'copingHealthy' => 'COPE_Adaptive__c', 'copingUnhealthy' => 'COPE_Maladaptive__c', 'anxiety' => 'GAD7_Total__c' };
    public static final Set<String> HIGHER_BETTER = new Set<String>{ 'wellbeing', 'resilience', 'support', 'copingHealthy' };

    class Pair { Assessment_Result__c first; Assessment_Result__c latest; Boolean dog; }

    @HttpGet
    global static void show() {
        RestResponse res = RestContext.response;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'application/json; charset=utf-8');
        res.addHeader('Cache-Control', 'public, max-age=3600');
        res.addHeader('Access-Control-Allow-Origin', '*');
        res.responseBody = Blob.valueOf(JSON.serialize(build(Date.today())));
    }

    public static Map<String, Object> build(Date today) {
        Set<Id> dogPeople = new Set<Id>();
        Integer dogsPlaced = 0;
        for (Dog__c d : [SELECT Name, Earlier_Names__c, Recipient__c, Recipient__r.Name FROM Dog__c WHERE Status__c = 'Placed' AND Recipient__c != null]) {
            if (WCF_TestRecords.dog(d) || WCF_TestRecords.named(d.Recipient__r.Name)) continue;
            dogPeople.add(d.Recipient__c); dogsPlaced++;
        }

        Map<Id, List<Assessment_Result__c>> byContact = new Map<Id, List<Assessment_Result__c>>();
        Set<Id> cohorts = new Set<Id>();
        String fields = String.join(MEASURES.values(), ', ');
        for (Assessment_Result__c a : Database.query('SELECT Id, Contact__c, Assessment_Wave__c, Administration_Date__c, CreatedDate, Cohort__c, '
                + fields + ' FROM Assessment_Result__c WHERE Contact__c != null AND Assessment_Wave__c != \'Unspecified\''
                + ' AND Assessment_Wave__c != null AND (NOT Contact__r.Name LIKE \'%ZZTEST%\')'
                + ' AND (Cohort__c = null OR (NOT Cohort__r.Name LIKE \'%ZZTEST%\'))'
                + ' ORDER BY Contact__c, Administration_Date__c NULLS LAST, CreatedDate, Id LIMIT 10000')) {
            if (!byContact.containsKey(a.Contact__c)) byContact.put(a.Contact__c, new List<Assessment_Result__c>());
            byContact.get(a.Contact__c).add(a);
            if (a.Cohort__c != null) cohorts.add(a.Cohort__c);
        }

        List<Assessment_Result__c> baselines = new List<Assessment_Result__c>();
        List<Pair> all = new List<Pair>(), only = new List<Pair>(), dog = new List<Pair>();
        for (Id cid : byContact.keySet()) {
            List<Assessment_Result__c> rs = byContact.get(cid);
            if (rs[0].Assessment_Wave__c != 'Baseline') continue;
            baselines.add(rs[0]);
            if (rs.size() < 2) continue;
            Pair p = new Pair();
            p.first = rs[0]; p.latest = rs[rs.size() - 1]; p.dog = dogPeople.contains(cid);
            all.add(p);
            if (p.dog) dog.add(p); else only.add(p);
        }

        Map<String, Object> out = new Map<String, Object>();
        out.put('asOf', DateTime.newInstance(today.year(), today.month(), today.day()).format('MMMM d, yyyy'));
        out.put('minGroup', MIN_GROUP);
        Map<String, Object> counts = new Map<String, Object>();
        counts.put('startedWithIntake', shown(baselines.size()));
        counts.put('withFollowUp', shown(all.size()));
        counts.put('cohorts', cohorts.size());
        counts.put('dogsPlaced', dogsPlaced);
        out.put('counts', counts);

        // Where participants start: Baseline averages for everyone with an intake result.
        Map<String, Object> start = new Map<String, Object>();
        if (baselines.size() >= MIN_GROUP) {
            for (String k : MEASURES.keySet()) {
                Decimal sum = 0; Integer n = 0;
                for (Assessment_Result__c a : baselines) { Decimal v = val(a, MEASURES.get(k)); if (v != null) { sum += v; n++; } }
                start.put(k, n < MIN_GROUP ? null : (Object) new Map<String, Object>{ 'n' => n, 'avg' => round(sum / n, k) });
            }
        }
        out.put('start', start);

        Boolean split = only.size() >= MIN_GROUP && dog.size() >= MIN_GROUP;
        Map<String, Object> groups = new Map<String, Object>();
        groups.put('all', all.size() >= MIN_GROUP ? (Object) stats(all, null) : null);
        groups.put('resiliencyOnly', split ? (Object) stats(only, dog) : null);
        groups.put('withDog', split ? (Object) stats(dog, only) : null);
        out.put('groups', groups);
        return out;
    }

    /** Group figures per measure. other = the opposite group in a split: a measure is shown only when both sides reach MIN_GROUP. */
    static Map<String, Object> stats(List<Pair> ps, List<Pair> other) {
        Map<String, Object> g = new Map<String, Object>{ 'n' => ps.size() };
        Map<String, Object> ms = new Map<String, Object>();
        for (String k : MEASURES.keySet()) {
            ms.put(k, (other != null && count(other, k) < MIN_GROUP) ? null : one(ps, k));
        }
        g.put('measures', ms);
        return g;
    }

    static Integer count(List<Pair> ps, String k) {
        Integer n = 0; String f = MEASURES.get(k);
        for (Pair p : ps) if (val(p.first, f) != null && val(p.latest, f) != null) n++;
        return n;
    }

    static Object one(List<Pair> ps, String k) {
        String f = MEASURES.get(k);
        Decimal s = 0, l = 0; Integer n = 0, improved = 0;
        for (Pair p : ps) {
            Decimal a = val(p.first, f), b = val(p.latest, f);
            if (a == null || b == null) continue;
            s += a; l += b; n++;
            if (HIGHER_BETTER.contains(k) ? b > a : b < a) improved++;
        }
        if (n < MIN_GROUP) return null;
        Decimal st = round(s / n, k), la = round(l / n, k);
        return new Map<String, Object>{ 'n' => n, 'start' => st, 'latest' => la, 'change' => la - st,
            'improvedPct' => (100.0 * improved / n).setScale(0, RoundingMode.HALF_UP), 'higherIsBetter' => HIGHER_BETTER.contains(k) };
    }

    static Object shown(Integer n) { return n >= MIN_GROUP ? (Object) n : null; }
    static Decimal val(Assessment_Result__c a, String f) { Object o = a.get(f); return o == null ? null : (Decimal) o; }
    static Decimal round(Decimal d, String k) {
        return d.setScale(k == 'support' || k.startsWith('coping') ? 2 : 1, RoundingMode.HALF_UP);
    }
}
