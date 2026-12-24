/**
 * WCF_MemberDonorPages: what a signed-in donor reads in the WCF web app about WCF's money and what they can sponsor
 * (Seth, Dec 23 2026). Read only.
 *
 *   GET /services/apexrest/wcfmemberdonor/v1/funds?contact=<Contact Id>                 how WCF used its money (published reports)
 *   GET /services/apexrest/wcfmemberdonor/v1/sponsors?contact=<Contact Id>              what can be sponsored, and what this donor
 *                                                                                      sponsored before; and their monthly gifts
 *   GET /services/apexrest/wcfmemberdonor/v1/photo?contact=<Contact Id>&listing=<Id>    one listing's photo (the JPEG)
 *   GET /services/apexrest/wcfmemberdonor/v1/media?contact=<Contact Id>&media=<Id>      a photo of what its gifts pay for, or a video's still
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object), so
 * it runs without sharing on purpose. The app sends the Contact Id of the signed-in person's own session and checks it
 * again on every answer. A person's own gifts are added up for them alone; for everyone else's there is only the total.
 * Never who gave, how many people gave, who a dog may go to, or why something can't be sponsored any more.
 * The rules are in WCF_DonorPages. Contract mirrored in the app's worker/donor-data.ts.
 */
@RestResource(urlMapping='/wcfmemberdonor/v1/*')
global without sharing class WCF_MemberDonorPages {
    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberdonor/v1/').removeEnd('/');
            Id cid = toId(req.params.get('contact'), Contact.SObjectType);
            if (cid == null || req.params.size() != (r == 'photo' || r == 'media' ? 2 : 1)) { send(400, err('bad_request')); return; }
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
            if (r == 'funds') send(200, funds(cid));
            else if (r == 'sponsors') send(200, sponsors(cid));
            else if (r == 'photo') photo(cid, toId(req.params.get('listing'), WCF_Sponsor_Listing__c.SObjectType));
            else if (r == 'media') media(cid, toId(req.params.get('media'), WCF_Sponsor_Media__c.SObjectType));
            else send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberDonorPages ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    static Map<String, Object> funds(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Fund_Report__c r : WCF_DonorPages.reports(true)) out.add(WCF_DonorPages.reportView(r));
        return new Map<String, Object>{ 'contactId' => cid, 'reports' => out };
    }

    /** The listings this person may see: everything that can be sponsored or has reached its goal, and whatever they gave to themselves. */
    static Map<Id, Map<String, Object>> visible(Id cid) {
        List<WCF_Sponsor_Listing__c> ls = WCF_DonorPages.listings(new Set<String>{ WCF_DonorPages.OPEN, WCF_DonorPages.CLOSED });
        Map<String, WCF_DonorPages.Given> got = WCF_DonorPages.given(ls, cid);
        Map<Id, String> why = WCF_DonorPages.stopped(ls, got);
        Map<Id, Id> photos = WCF_DonorPages.photos(new Map<Id, WCF_Sponsor_Listing__c>(ls).keySet());
        Map<Id, Map<String, Object>> out = new Map<Id, Map<String, Object>>();
        for (WCF_Sponsor_Listing__c l : ls) {
            WCF_DonorPages.Given g = got.get(l.Name);
            Boolean up = l.Status__c == WCF_DonorPages.OPEN;
            Boolean can = up && why.get(l.Id) == null, funded = up && why.get(l.Id) == 'funded';
            if (!can && !funded && g.mine <= 0) continue;
            Map<String, Object> v = WCF_DonorPages.listingView(l, g, photos.containsKey(l.Id));
            // A stage is only news while the dog can be sponsored: afterwards it would hint at what happened.
            if (!can && !funded && v.get('dog') != null) ((Map<String, Object>) v.get('dog')).put('stage', null);
            v.putAll(new Map<String, Object>{ 'id' => l.Id, 'state' => can ? 'open' : funded ? 'funded' : 'closed', 'mine' => g.mine });
            out.put(l.Id, v);
        }
        return out;
    }

    static Map<String, Object> sponsors(Id cid) {
        Map<Id, Map<String, Object>> found = visible(cid);
        Map<Id, List<Object>> shown = WCF_DonorPages.media(found.keySet(), true);
        for (Id l : found.keySet()) found.get(l).put('media', shown.get(l));
        return new Map<String, Object>{ 'contactId' => cid, 'listings' => found.values(), 'monthly' => WCF_DonorPages.monthly(cid) };
    }

    static void photo(Id cid, Id listing) {
        picture(cid, listing, listing);
    }
    static void media(Id cid, Id shown) {
        List<WCF_Sponsor_Media__c> m = [SELECT Id, Listing__c FROM WCF_Sponsor_Media__c WHERE Id = :shown];
        picture(cid, m.isEmpty() ? null : m[0].Listing__c, shown);
    }
    /** The picture on `record`, as long as this person may see the listing it belongs to. */
    static void picture(Id cid, Id listing, Id record) {
        Blob jpeg = listing != null && visible(cid).containsKey(listing) ? WCF_DonorPages.photo(record) : null;
        if (jpeg == null) { send(404, err('not_found')); return; }
        RestResponse res = RestContext.response;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'image/jpeg');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', cid);
        res.responseBody = jpeg;
    }

    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
