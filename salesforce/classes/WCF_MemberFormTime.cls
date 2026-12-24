/**
 * WCF_MemberFormTime: keeps how long a member spent on a check-in or the service dog application in the WCF app
 * (Seth and A.J., Dec 23 2026: "What is the time spent on doing the resiliency application questions? Are we finding
 * people just blowing through?"). The member privacy notice says WCF records it.
 *
 *   POST /services/apexrest/wcfmember/v1/form-time/add  {"contact","form","parts":{"<part>":<seconds>},"done":true|false}
 *        Seconds spent since the last send, by part. Added to the row for the form they are part way through.
 *
 * The app counts only while the page is open in front of them and in use. Seconds and part names only: never an answer.
 * A row is one time through one form. After they hand it in, the next send for that form starts a new row, unless it
 * comes within the hour (a late send from the same visit, which is dropped).
 *
 * Called only by the "WCF App Member Service" user (WCF_Member_Service); the Contact comes from the member's own session.
 * Contract mirrored in the app's worker/form-time.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/form-time/*')
global without sharing class WCF_MemberFormTime {
    public static final String DOG_APPLICATION = 'Service dog application';
    static final Integer MAX_PARTS = 30, MAX_SEND = 3600, MAX_TOTAL = 86400;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/form-time/').removeEnd('/').toLowerCase();
            if (r != 'add' || !req.params.isEmpty()) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Map<String, Object> b = WCF_Forum.body(req);
            Id cid = b == null ? null : WCF_Forum.contactId(b.get('contact'));
            Map<String, Integer> parts = b == null ? null : partsOf(b.get('parts'));
            if (cid == null || b.size() != 4 || parts == null || !(b.get('done') instanceof Boolean) || !isForm(b.get('form'))) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            add(cid, (String) b.get('form'), parts, (Boolean) b.get('done'), System.now());
            WCF_Forum.send(200, new Map<String, Object>{ 'contactId' => cid, 'ok' => true });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberFormTime ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    static Boolean isForm(Object f) {
        if (!(f instanceof String)) return false;
        if (DOG_APPLICATION.equals((String) f)) return true;
        for (Schema.PicklistEntry p : Assessment_Result__c.Assessment_Wave__c.getDescribe().getPicklistValues()) if (p.getValue().equals((String) f)) return true;
        return false;
    }
    /** Part name to seconds, or null when anything is off. */
    static Map<String, Integer> partsOf(Object raw) {
        if (!(raw instanceof Map<String, Object>)) return null;
        Map<String, Object> m = (Map<String, Object>) raw;
        if (m.size() > MAX_PARTS) return null;
        Map<String, Integer> out = new Map<String, Integer>();
        for (String k : m.keySet()) {
            Object v = m.get(k);
            if (!Pattern.matches('[A-Za-z0-9_-]{1,40}', k) || !(v instanceof Integer) || (Integer) v < 1 || (Integer) v > MAX_SEND) return null;
            out.put(k, (Integer) v);
        }
        return out;
    }

    @TestVisible static void add(Id cid, String form, Map<String, Integer> parts, Boolean done, DateTime now) {
        // Locked, so two sends at once can't lose each other's seconds.
        WCF_Form_Time__c t;
        for (WCF_Form_Time__c x : [SELECT Id, Name, Seconds__c, Parts__c, Handed_In_On__c FROM WCF_Form_Time__c WHERE Contact__c = :cid AND Form__c = :form LIMIT 200 FOR UPDATE])
            if (t == null || x.Name > t.Name) t = x; // the newest: the number only goes up
        if (t != null && t.Handed_In_On__c != null) {
            if (t.Handed_In_On__c > now.addHours(-1)) return;
            t = null;
        }
        if (t == null) {
            if (parts.isEmpty()) return; // nothing to keep
            t = new WCF_Form_Time__c(Contact__c = cid, Form__c = form, Seconds__c = 0);
        }
        Map<String, Integer> all = readParts(t.Parts__c);
        for (String k : parts.keySet()) if (all.containsKey(k) || all.size() < MAX_PARTS) all.put(k, Math.min(MAX_TOTAL, (all.containsKey(k) ? all.get(k) : 0) + parts.get(k)));
        Integer total = 0;
        for (Integer n : all.values()) total += n;
        t.Seconds__c = Math.min(MAX_TOTAL, total);
        t.Parts__c = JSON.serialize(all);
        if (done) t.Handed_In_On__c = now;
        upsert t;
    }
    /** What a row holds. A row somebody edited by hand into something else reads as nothing. */
    public static Map<String, Integer> readParts(String s) {
        try {
            Map<String, Integer> m = String.isBlank(s) ? null : (Map<String, Integer>) JSON.deserialize(s, Map<String, Integer>.class);
            return m == null ? new Map<String, Integer>() : m;
        } catch (Exception e) { return new Map<String, Integer>(); }
    }
}
