/**
 * WCF_AppProgress: the Participant progress page of the WCF web app. How assessment scores change after people start:
 * everyone together, each cohort, and with or without a placed service dog, at each check-in point (Seth, Dec 23 2026).
 *
 *   GET .../wcfapp/v1/progress/averages     no parameters
 *
 * Group averages only. Scores of a person are for the score viewer alone (WCF_AppSafety), so this class reads them in
 * system mode, adds them up here and sends group figures: never a name, a person's Id, a date of a person or one
 * person's score. Only staff holding the custom permission WCF_Participant_Progress (permission set of the same name)
 * or the score viewer get an answer; everyone else gets 403 {"error":"not_allowed"}.
 *
 * Small groups:
 *  - Nothing is given for a group under MIN_GROUP people at that area and point (the website's results page uses the
 *    same line): it comes back as { few: true }, without the number of people.
 *  - Everyone's average is given too, so one small cohort could be worked out by subtraction. When the people left out
 *    add up to fewer than MIN_GROUP, the smallest cohort still shown is left out with them. The same goes for people who
 *    are in no cohort. With a dog / without a dog is given only when both reach MIN_GROUP.
 *  - Averages are rounded (whole points on long scales, tenths on short ones), so comparing two figures that differ by
 *    one person doesn't give that person's exact score.
 *
 * Method (as on the results page and in the Program Overview): everyone counts, whatever they said about research
 * (Seth, Dec 14 2026); results with no wave or "Unspecified" are ignored; the start is a person's first Baseline;
 * ZZTEST people are left out, except in a sandbox, where they are the only people there are (testPeople says so).
 * start and now are averages over the same people. "better" means moved the right way by any amount: no clinical
 * cut-off is used (A.J.'s review, Dec 21 2026: cut-offs wait for a clinical reviewer).
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Contract mirrored in the app's src/lib/progress.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/progress/*')
global with sharing class WCF_AppProgress {
    public static final String PERMISSION = 'WCF_Participant_Progress';
    public static final Integer MIN_GROUP = 5;

    /** key, field, higher is better, decimals. Keep in step with AREAS in the app's src/lib/progress.ts. */
    public class Area {
        public String key; public String field; public Boolean up; public Integer digits;
        Area(String key, String field, Boolean up, Integer digits) { this.key = key; this.field = field; this.up = up; this.digits = digits; }
    }
    public static final List<Area> AREAS = new List<Area>{
        new Area('pcl5', 'PCL5_Total__c', false, 0), new Area('who5', 'WHO5_Standard__c', true, 0),
        new Area('cdrisc', 'CDRISC_Total__c', true, 0), new Area('ders', 'DERS_Total__c', false, 0),
        new Area('cope', 'COPE_Balance__c', true, 1), new Area('mspss', 'MSPSS_Total_Average__c', true, 1),
        new Area('gad2', 'GAD2_Total__c', false, 1), new Area('gad7', 'GAD7_Total__c', false, 0)
    };
    static final String BASELINE = 'Baseline';
    static final String LATEST = 'latest';
    /** Assessment Wave to the app's key, in order of time. */
    static final List<String> WAVES = new List<String>{ 'Course Completion', '30-Day', '60-Day', '3-Month', '6-Month', '12-Month', '18-Month', '24-Month' };
    static final List<String> WAVE_KEYS = new List<String>{ 'end', 'd30', 'd60', 'm3', 'm6', 'm12', 'm18', 'm24' };

    static final String ALL_PEOPLE = 'all';
    static final String DOG = 'dog';
    static final String NO_DOG = 'nodog';
    /** People in no cohort: counted in the subtraction rule, never sent. */
    static final String NO_COHORT = 'none';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!allowed()) { send(403, err('not_allowed')); return; }
            if (req.requestURI == null || !req.requestURI.endsWith('/wcfapp/v1/progress/averages')) { send(404, err('not_found')); return; }
            if (req.params != null && !req.params.isEmpty()) { send(400, err('bad_request')); return; }
            send(200, new Averages(countTestPeople()).read().report());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppProgress GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** The page's own permission, or the score viewer, who may see each person's scores already. */
    public static Boolean allowed() { return FeatureManagement.checkPermission(PERMISSION) || WCF_AppSafety.canSeeScores(); }

    /** Tests set this, because a test can't choose which kind of org it runs in. */
    @TestVisible static Boolean testPeople;
    static Boolean countTestPeople() {
        if (testPeople == null) testPeople = [SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox;
        return testPeople;
    }

    // ── adding up (system mode; only group figures leave) ────────────────────

    /** One person's results: the start, each later point and the most recent. Never leaves this class. */
    class Person {
        Assessment_Result__c first;
        Map<String, Assessment_Result__c> at = new Map<String, Assessment_Result__c>();
        List<Assessment_Result__c> rows = new List<Assessment_Result__c>();
    }
    /** The sums of one group, area and point. */
    class Sum { Integer n = 0; Decimal start = 0; Decimal now = 0; Integer better = 0; }

    @TestVisible without sharing class Averages {
        Boolean tests;
        // What is read, so a test can hand in made-up rows instead.
        @TestVisible List<Cohort__c> cohortRows = new List<Cohort__c>();
        @TestVisible List<Program_Enrollment__c> enrollmentRows = new List<Program_Enrollment__c>();
        @TestVisible List<Dog__c> dogRows = new List<Dog__c>();
        @TestVisible List<Assessment_Result__c> resultRows = new List<Assessment_Result__c>();
        @TestVisible List<Wave_Schedule__c> checkinRows = new List<Wave_Schedule__c>();

        Map<String, Sum> sums = new Map<String, Sum>();
        Map<String, Integer> started = new Map<String, Integer>();
        Map<String, Integer> later = new Map<String, Integer>();
        Map<Id, Cohort__c> cohorts = new Map<Id, Cohort__c>();
        Map<Id, List<Cohort__c>> cohortsOf = new Map<Id, List<Cohort__c>>();
        Set<Id> dogPeople = new Set<Id>();

        @TestVisible Averages(Boolean tests) { this.tests = tests; }

        /** Everything the figures need, in system mode whatever API version this class is saved at. */
        Averages read() {
            cohortRows = [SELECT Id, Name, Status__c, Start_Date__c FROM Cohort__c WITH SYSTEM_MODE ORDER BY Start_Date__c DESC NULLS LAST, Name LIMIT 200];
            enrollmentRows = [SELECT Contact__c, Cohort__c, Status__c FROM Program_Enrollment__c
                WHERE Cohort__c != null AND Contact__c != null AND Status__c != 'Withdrawn' WITH SYSTEM_MODE LIMIT 10000];
            dogRows = [SELECT Name, Earlier_Names__c, Recipient__c FROM Dog__c WHERE Status__c = 'Placed' AND Recipient__c != null WITH SYSTEM_MODE LIMIT 5000];
            Set<String> asked = new Set<String>(WAVES);
            Set<String> sent = new Set<String>{ 'Invited', 'Reminded', 'Lapsed', 'Completed' };
            checkinRows = [SELECT Source_Cohort__c, Wave__c, Status__c, Participant__r.Name FROM Wave_Schedule__c
                WHERE Wave__c IN :asked AND Status__c IN :sent WITH SYSTEM_MODE LIMIT 10000];
            asked.add(BASELINE);
            List<String> fields = new List<String>();
            for (Area a : AREAS) fields.add(a.field);
            resultRows = Database.queryWithBinds('SELECT Contact__c, Contact__r.Name, Cohort__r.Name, Assessment_Wave__c, Administration_Date__c, CreatedDate, '
                + String.join(fields, ', ') + ' FROM Assessment_Result__c WHERE Contact__c != null AND Assessment_Wave__c IN :asked '
                + 'ORDER BY CreatedDate DESC LIMIT 20000', new Map<String, Object>{ 'asked' => asked }, AccessLevel.SYSTEM_MODE);
            return this;
        }

        /** ZZTEST people and cohorts, in or out. */
        Boolean skip(String name) { return !tests && WCF_TestRecords.named(name); }

        @TestVisible Map<String, Object> report() {
            sortGroups();
            Map<Id, Person> byContact = new Map<Id, Person>();
            for (Assessment_Result__c r : resultRows) {
                if (skip(r.Contact__r?.Name) || skip(r.Cohort__r?.Name)) continue;
                if (!byContact.containsKey(r.Contact__c)) byContact.put(r.Contact__c, new Person());
                byContact.get(r.Contact__c).rows.add(r);
            }
            for (Id cid : byContact.keySet()) count(cid, byContact.get(cid));

            return new Map<String, Object>{
                'asOf' => WCF_AppApi.nowIso(), 'minGroup' => MIN_GROUP, 'testPeople' => tests, 'groups' => groups(), 'cells' => cells(), 'turnout' => turnout()
            };
        }

        void sortGroups() {
            for (Cohort__c c : cohortRows) if (!skip(c.Name)) cohorts.put(c.Id, c);
            for (Program_Enrollment__c e : enrollmentRows) {
                if (!cohorts.containsKey(e.Cohort__c)) continue;
                if (!cohortsOf.containsKey(e.Contact__c)) cohortsOf.put(e.Contact__c, new List<Cohort__c>());
                cohortsOf.get(e.Contact__c).add(cohorts.get(e.Cohort__c));
            }
            for (Dog__c d : dogRows) if (tests || !WCF_TestRecords.dog(d)) dogPeople.add(d.Recipient__c);
        }

        Date day(Assessment_Result__c r) { return r.Administration_Date__c != null ? r.Administration_Date__c : r.CreatedDate.date(); }

        void count(Id cid, Person p) {
            for (Assessment_Result__c r : p.rows)
                if (r.Assessment_Wave__c == BASELINE && (p.first == null || day(r) < day(p.first))) p.first = r;
            if (p.first == null) return;   // no start to compare with
            Assessment_Result__c last;
            for (Assessment_Result__c r : p.rows) {
                Integer w = WAVES.indexOf(r.Assessment_Wave__c);
                if (w < 0 || day(r) < day(p.first)) continue;
                String key = WAVE_KEYS[w];
                if (!p.at.containsKey(key) || day(r) > day(p.at.get(key))) p.at.put(key, r);
                if (last == null || day(r) > day(last) || (day(r) == day(last) && w > WAVES.indexOf(last.Assessment_Wave__c))) last = r;
            }
            if (last != null) p.at.put(LATEST, last);

            List<String> mine = new List<String>{ ALL_PEOPLE, cohortFor(cid, last == null ? null : day(last)), dogPeople.contains(cid) ? DOG : NO_DOG };
            for (String g : mine) {
                started.put(g, (started.containsKey(g) ? started.get(g) : 0) + 1);
                if (last != null) later.put(g, (later.containsKey(g) ? later.get(g) : 0) + 1);
                for (String point : p.at.keySet()) for (Area a : AREAS) add(g, point, a, (Decimal) p.first.get(a.field), (Decimal) p.at.get(point).get(a.field));
            }
        }

        /** The most recent cohort that had begun by the person's latest check-in (any cohort when they have none yet). */
        String cohortFor(Id cid, Date latestOn) {
            Cohort__c best;
            if (cohortsOf.containsKey(cid)) for (Cohort__c c : cohortsOf.get(cid)) {
                if (latestOn != null && c.Start_Date__c != null && c.Start_Date__c > latestOn) continue;
                if (best == null || (c.Start_Date__c != null && (best.Start_Date__c == null || c.Start_Date__c > best.Start_Date__c))) best = c;
            }
            return best == null ? NO_COHORT : (String) best.Id;
        }

        void add(String g, String point, Area a, Decimal before, Decimal after) {
            if (before == null || after == null) return;
            String k = g + '|' + a.key + '|' + point;
            if (!sums.containsKey(k)) sums.put(k, new Sum());
            Sum s = sums.get(k);
            s.n++;
            s.start += before;
            s.now += after;
            if (a.up ? after > before : after < before) s.better++;
        }

        Integer nOf(String g, String areaKey, String point) {
            Sum s = sums.get(g + '|' + areaKey + '|' + point);
            return s == null ? 0 : s.n;
        }

        List<Object> cells() {
            List<Object> out = new List<Object>();
            List<String> points = new List<String>{ LATEST };
            points.addAll(WAVE_KEYS);
            List<String> cohortIds = new List<String>();
            for (Id c : cohorts.keySet()) cohortIds.add((String) c);
            for (Area a : AREAS) for (String point : points) {
                Set<String> give = shownCohorts(cohortIds, a.key, point);
                if (nOf(ALL_PEOPLE, a.key, point) >= MIN_GROUP) give.add(ALL_PEOPLE);
                if (nOf(DOG, a.key, point) >= MIN_GROUP && nOf(NO_DOG, a.key, point) >= MIN_GROUP) { give.add(DOG); give.add(NO_DOG); }
                List<String> gs = new List<String>{ ALL_PEOPLE, DOG, NO_DOG };
                gs.addAll(cohortIds);
                for (String g : gs) {
                    Sum s = sums.get(g + '|' + a.key + '|' + point);
                    if (s == null) continue;
                    Map<String, Object> cell = new Map<String, Object>{ 'group' => g, 'area' => a.key, 'point' => point, 'few' => !give.contains(g) };
                    if (give.contains(g)) {
                        cell.put('n', s.n);
                        cell.put('start', (s.start / s.n).setScale(a.digits, RoundingMode.HALF_UP));
                        cell.put('now', (s.now / s.n).setScale(a.digits, RoundingMode.HALF_UP));
                        cell.put('better', s.better);
                    }
                    out.add(cell);
                }
            }
            return out;
        }

        /** The cohorts that may be shown for one area and point, so that no one left out can be found by subtraction. */
        Set<String> shownCohorts(List<String> ids, String areaKey, String point) {
            Set<String> give = new Set<String>();
            Integer hidden = nOf(NO_COHORT, areaKey, point);
            for (String c : ids) {
                Integer n = nOf(c, areaKey, point);
                if (n >= MIN_GROUP) give.add(c); else hidden += n;
            }
            while (hidden > 0 && hidden < MIN_GROUP && !give.isEmpty()) {
                String smallest;
                for (String c : give) if (smallest == null || nOf(c, areaKey, point) < nOf(smallest, areaKey, point)) smallest = c;
                give.remove(smallest);
                hidden += nOf(smallest, areaKey, point);
            }
            return give;
        }

        List<Object> groups() {
            List<Object> out = new List<Object>{ groupRow(ALL_PEOPLE, 'all', 'Everyone', null, false) };
            for (Cohort__c c : cohorts.values())
                if (started.containsKey((String) c.Id)) out.add(groupRow((String) c.Id, 'cohort', c.Name, c.Start_Date__c, c.Status__c == 'Completed'));
            out.add(groupRow(DOG, 'dog', 'With a service dog', null, false));
            out.add(groupRow(NO_DOG, 'nodog', 'Resiliency Program only', null, false));
            return out;
        }
        Map<String, Object> groupRow(String id, String kind, String name, Date starts, Boolean finished) {
            return new Map<String, Object>{
                'id' => id, 'kind' => kind, 'name' => name, 'starts' => starts == null ? null : String.valueOf(starts), 'finished' => finished,
                'started' => atLeast(started.get(id)), 'later' => atLeast(later.get(id))
            };
        }
        /** 0, or MIN_GROUP and up; null for the few in between. */
        Integer atLeast(Integer n) {
            if (n == null) return 0;
            return n >= MIN_GROUP ? n : null;
        }

        /** Check-ins sent and done per point: how much of a group each average speaks for. Counts of check-ins, no scores. */
        List<Object> turnout() {
            Map<String, List<Integer>> counts = new Map<String, List<Integer>>();
            for (Wave_Schedule__c w : checkinRows) {
                if (skip(w.Participant__r?.Name)) continue;
                String point = WAVE_KEYS[WAVES.indexOf(w.Wave__c)];
                List<String> mine = new List<String>{ ALL_PEOPLE };
                if (cohorts.containsKey(w.Source_Cohort__c)) mine.add((String) w.Source_Cohort__c);
                for (String g : mine) {
                    String k = g + '|' + point;
                    if (!counts.containsKey(k)) counts.put(k, new List<Integer>{ 0, 0 });
                    List<Integer> c = counts.get(k);
                    c[0] = c[0] + 1;
                    if (w.Status__c == 'Completed') c[1] = c[1] + 1;
                }
            }
            List<Object> out = new List<Object>();
            for (String k : counts.keySet())
                out.add(new Map<String, Object>{ 'group' => k.substringBefore('|'), 'point' => k.substringAfter('|'), 'sent' => counts.get(k)[0], 'done' => counts.get(k)[1] });
            return out;
        }
    }

    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Map<String, Object> body) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
