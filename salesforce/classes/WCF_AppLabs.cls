/**
 * WCF_AppLabs: members' blood work, for the staff chosen for it (Seth, Dec 28 2026: "Named role sees all of it").
 *
 *   GET /services/apexrest/wcfapplabs/v1/people        everyone who saved some: how many papers, the last day, how many results are
 *                                                      outside their own paper's range. No result here.
 *   GET /services/apexrest/wcfapplabs/v1/person?id=    one person's papers with every line
 *
 * Only the WCF_Lab_Viewer custom permission (permission set WCF_Lab_Viewer), and never one's own. View only: no change, no export.
 * Runs as the signed-in staff user "with sharing", so they get only people they may open. Nobody has access to the blood test
 * objects, so the inner class reads them past sharing, only after the check. The app logs each look. Contract mirrored in the
 * app's worker/labs-staff.ts.
 */
@RestResource(urlMapping='/wcfapplabs/v1/*')
global with sharing class WCF_AppLabs {
    public static final String VIEWER = 'WCF_Lab_Viewer';
    static final String BASE = '/wcfapplabs/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!FeatureManagement.checkPermission(VIEWER)) throw WCF_Fitness.stop(403, 'forbidden');
            String r = WCF_Fitness.route(req, BASE);
            if (r == 'people') WCF_Fitness.send(200, people());
            else if (r == 'person') WCF_Fitness.send(200, person(WCF_Fitness.idOf(req.params.get('id'), Contact.SObjectType)));
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppLabs', e); }
    }

    static Map<String, Object> people() {
        Map<Id, AggregateResult> sums = new Records().sums();
        List<Object> out = new List<Object>();
        for (Contact c : [SELECT Id, Name FROM Contact WHERE Id IN :sums.keySet() ORDER BY LastName, FirstName]) {
            if (WCF_AppSafety.isOwn(c.Id)) continue;
            AggregateResult a = sums.get(c.Id);
            out.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'reports' => a.get('n'), 'lastOn' => WCF_Fitness.day((Date) a.get('d')), 'tests' => a.get('t'), 'outside' => a.get('o') });
        }
        return new Map<String, Object>{ 'people' => out };
    }

    static Map<String, Object> person(Id cid) {
        List<Contact> c = [SELECT Id, Name FROM Contact WHERE Id = :cid];
        if (cid == null || c.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(cid)) throw WCF_Fitness.stop(403, 'own_record');
        return new Map<String, Object>{ 'id' => cid, 'name' => c[0].Name, 'reports' => WCF_MemberLabs.reports(cid) };
    }

    /** The blood test objects belong to no profile, so this reads past sharing. */
    without sharing class Records {
        Map<Id, AggregateResult> sums() {
            Map<Id, AggregateResult> out = new Map<Id, AggregateResult>();
            for (AggregateResult a : [SELECT Member__c m, COUNT(Id) n, MAX(Taken_On__c) d, SUM(Tests__c) t, SUM(Outside__c) o FROM WCF_Lab_Report__c WHERE Member__c != null GROUP BY Member__c LIMIT 2000])
                out.put((Id) a.get('m'), a);
            return out;
        }
    }
}
