/**
 * WCF_MemberLabs: "Blood work" on the member side of the WCF web app (Seth and A.J., Dec 28 2026).
 *
 *   GET  /services/apexrest/wcfmemberlabs/v1/mine?contact=<Contact Id>     their own blood tests with every line, newest first
 *   POST /services/apexrest/wcfmemberlabs/v1/save    {contact, saveKey, date, lab, lines: [{test, result, unit, low, high}]}
 *   POST /services/apexrest/wcfmemberlabs/v1/remove  {contact, report}     gone for good, with its lines; their own only
 *
 * The paper is read on the member's own device and never sent. Only the lines they checked come here.
 * WHO READS THEM (Seth, Dec 28 2026): staff with the WCF Lab Viewer role see all of it (WCF_AppLabs). Members are told so on the
 * page and in the privacy notice before they add anything. Other members never do.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so it
 * runs without sharing on purpose. The app takes the Contact from the signed-in member's own session and checks it on every
 * answer. Contract mirrored in the app's worker/labs.ts.
 */
@RestResource(urlMapping='/wcfmemberlabs/v1/*')
global without sharing class WCF_MemberLabs {
    /** The same limits as src/lib/labs.ts. */
    static final Integer REPORTS_MAX = 60, LAB_MAX = 80, BACK_YEARS = 20;
    static final String BASE = '/wcfmemberlabs/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(who(req.params.get('contact'))));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberLabs', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = who(b.get('contact'));
            if (r == 'save') save(cid, b);
            else if (r == 'remove') remove(cid, b);
            else throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(cid));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberLabs', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }

    static Map<String, Object> mine(Id cid) { return new Map<String, Object>{ 'contactId' => cid, 'reports' => reports(cid) }; }

    /** One person's blood tests. The caller has checked that they may be read. */
    public static List<Object> reports(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Lab_Report__c r : [SELECT Id, Taken_On__c, Lab__c, (SELECT Tested_For__c, Result__c, Unit__c, Low__c, High__c FROM WCF_Lab_Lines__r ORDER BY Line__c) FROM WCF_Lab_Report__c
                WHERE Member__c = :cid ORDER BY Taken_On__c DESC, CreatedDate DESC LIMIT 200])
            out.add(new Map<String, Object>{ 'id' => r.Id, 'date' => WCF_Fitness.day(r.Taken_On__c), 'lab' => r.Lab__c, 'lines' => WCF_Labs.views(r.WCF_Lab_Lines__r) });
        return out;
    }

    static void save(Id cid, Map<String, Object> b) {
        Date d = WCF_Fitness.dayOf(b.get('date')), today = WCF_Fitness.today();
        if (d > today || d < today.addYears(-BACK_YEARS) || !(b.get('lines') instanceof List<Object>)) throw WCF_Fitness.stop(400, 'bad_details');
        List<Object> raw = (List<Object>) b.get('lines');
        if (raw.isEmpty() || raw.size() > WCF_Labs.LINES_MAX) throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Lab_Line__c> lines = new List<WCF_Lab_Line__c>();
        Integer outside = 0;
        for (Object o : raw) {
            WCF_Lab_Line__c l = new WCF_Lab_Line__c();
            if (!WCF_Labs.fill(l, o, lines.size() + 1)) throw WCF_Fitness.stop(400, 'bad_details');
            if (WCF_Labs.outside(l)) outside++;
            lines.add(l);
        }
        // Sent again because the answer was lost: the one saved the first time is the answer.
        String key = WCF_SaveOnce.key(b.get('saveKey'), cid);
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        if (key != null && [SELECT COUNT() FROM WCF_Lab_Report__c WHERE Save_Key__c = :key AND Member__c = :cid] > 0) return;
        if ([SELECT COUNT() FROM WCF_Lab_Report__c WHERE Member__c = :cid] >= REPORTS_MAX) throw WCF_Fitness.stop(409, 'full');
        WCF_Lab_Report__c r = new WCF_Lab_Report__c(Member__c = cid, Taken_On__c = d, Lab__c = WCF_Fitness.text(b.get('lab'), LAB_MAX), Tests__c = lines.size(), Outside__c = outside, Save_Key__c = key);
        insert r;
        for (WCF_Lab_Line__c l : lines) l.Report__c = r.Id;
        insert lines;
    }

    static void remove(Id cid, Map<String, Object> b) {
        Id rid = WCF_Fitness.idOf(b.get('report'), WCF_Lab_Report__c.SObjectType);
        List<WCF_Lab_Report__c> theirs = [SELECT Id FROM WCF_Lab_Report__c WHERE Id = :rid AND Member__c = :cid];
        if (rid == null || theirs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        delete theirs;
        Database.emptyRecycleBin(theirs);
    }
}
