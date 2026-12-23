/**
 * WCF_AppFormTime: how long people take on the check-ins and the service dog application, for staff in the WCF web app
 * (Seth and A.J., Dec 23 2026: "Are we finding people just blowing through?"). The Time on forms page.
 *
 *   GET /services/apexrest/wcfapp/v1/form-time/all
 *       Each form handed in over the last 12 months: how many people, the usual time (the middle one) on the whole form and
 *       on each part, and who went through it in under a third of the usual time.
 *
 * Nothing is worked out for a form fewer than 5 people have handed in. A quick time is a reason to ask how it went, not a
 * finding about anyone: it never changes a score, a status or a follow-up. Never returned: an answer, a score or a flag.
 *
 * Always as the signed-in staff member ("with sharing", USER_MODE). The Resiliency track sees check-ins, canine operations
 * the application, and staff on no track with the Class staff role see both. Nobody sees their own time in the list.
 * Contract mirrored in the app's worker/form-time.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/form-time/*')
global with sharing class WCF_AppFormTime {
    static final Integer MIN_GROUP = 5, DAYS = 365, MAX_ROWS = 5000, MAX_QUICK = 50;

    static Boolean checkins() { return WCF_AppNextClass.allowed(); }
    static Boolean dogs() { return WCF_AppTracks.mine() == WCF_AppTracks.K9 || (WCF_AppTracks.mine() == null && FeatureManagement.checkPermission(WCF_AppNextClass.PERM)); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/form-time/').removeEnd('/').toLowerCase();
            if (r != 'all' || !req.params.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            if (!checkins() && !dogs()) throw WCF_AppNextClass.stop(403, 'forbidden');
            WCF_AppNextClass.send(200, all());
        } catch (Exception e) { WCF_AppNextClass.failed('form-time GET', e); }
    }

    static Map<String, Object> all() {
        DateTime since = System.now().addDays(-DAYS);
        String dog = WCF_MemberFormTime.DOG_APPLICATION;
        Map<String, List<WCF_Form_Time__c>> byForm = new Map<String, List<WCF_Form_Time__c>>();
        for (WCF_Form_Time__c t : [SELECT Contact__c, Contact__r.Name, Form__c, Seconds__c, Parts__c, Handed_In_On__c FROM WCF_Form_Time__c
                WHERE Handed_In_On__c >= :since AND Seconds__c > 0 WITH USER_MODE ORDER BY Handed_In_On__c DESC LIMIT :MAX_ROWS]) {
            if (t.Form__c == dog ? !dogs() : !checkins()) continue;
            if (!byForm.containsKey(t.Form__c)) byForm.put(t.Form__c, new List<WCF_Form_Time__c>());
            byForm.get(t.Form__c).add(t);
        }
        Set<Id> own = WCF_AppSafety.ownContacts();
        List<Object> forms = new List<Object>();
        for (String f : byForm.keySet()) {
            List<WCF_Form_Time__c> ts = byForm.get(f);
            Map<String, Object> row = new Map<String, Object>{ 'form' => f, 'people' => ts.size(), 'usual' => null, 'parts' => new List<Object>(), 'quick' => new List<Object>() };
            forms.add(row);
            if (ts.size() < MIN_GROUP) { row.put('people', null); continue; }
            List<Integer> totals = new List<Integer>();
            Map<String, List<Integer>> parts = new Map<String, List<Integer>>();
            for (WCF_Form_Time__c t : ts) {
                totals.add(t.Seconds__c.intValue());
                Map<String, Integer> m = WCF_MemberFormTime.readParts(t.Parts__c);
                for (String k : m.keySet()) {
                    if (!parts.containsKey(k)) parts.put(k, new List<Integer>());
                    parts.get(k).add(m.get(k));
                }
            }
            Integer usual = middle(totals);
            row.put('usual', usual);
            for (String k : parts.keySet()) if (parts.get(k).size() >= MIN_GROUP) ((List<Object>) row.get('parts')).add(new Map<String, Object>{ 'key' => k, 'usual' => middle(parts.get(k)) });
            List<Object> quick = (List<Object>) row.get('quick');
            for (WCF_Form_Time__c t : ts) if (t.Seconds__c * 3 < usual && !own.contains(t.Contact__c) && quick.size() < MAX_QUICK)
                quick.add(new Map<String, Object>{ 'personId' => t.Contact__c, 'name' => t.Contact__r.Name, 'seconds' => t.Seconds__c.intValue(),
                    'on' => t.Handed_In_On__c.format('yyyy-MM-dd', 'America/New_York') });
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'forms' => forms };
    }
    @TestVisible static Integer middle(List<Integer> xs) {
        xs.sort();
        Integer n = xs.size();
        return Math.mod(n, 2) == 1 ? xs[n / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
    }
}
