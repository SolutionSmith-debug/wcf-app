/**
 * WCF_MemberGiving: "My giving" on the member side of the WCF web app: the signed-in person's own gifts.
 *
 *   GET /services/apexrest/wcfmember/v1/giving/mine?contact=<Contact Id>
 *       { contactId, name, address: [lines], gifts: [{ on, kind, amount, refunded, part, value, goods, description }] }
 *
 * Only gifts they made themselves (they are the primary contact and it is not an organization's gift), only money
 * received, and only what WCF is sure is a gift: a payment that still waits for staff to say is left out (WCF_Giving).
 * Never a record Id, a campaign, staff notes or anyone else's gift.
 *
 * Called only by the "WCF App Member Service" user, like WCF_MemberApi (permission set WCF_Member_Service grants this
 * class and no object). So it runs without sharing on purpose and answers only about the Contact the app names, which
 * the app takes from the member's own session and checks again on the answer. This longer URL mapping wins over
 * WCF_MemberApi's /wcfmember/v1/*. Contract mirrored in the app's worker/giving.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/giving/*')
global without sharing class WCF_MemberGiving {
    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'mine') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            List<Contact> cs = [SELECT Id, FirstName, LastName, MailingStreet, MailingCity, MailingState, MailingPostalCode FROM Contact WHERE Id = :cid];
            if (cs.isEmpty()) { send(404, err('not_found')); return; }
            Contact c = cs[0];
            send(200, new Map<String, Object>{
                'contactId' => cid,
                'name' => ((c.FirstName == null ? '' : c.FirstName) + ' ' + (c.LastName == null ? '' : c.LastName)).trim(),
                'address' => WCF_Giving.addressLines(c.MailingStreet, c.MailingCity, c.MailingState, c.MailingPostalCode),
                'gifts' => WCF_Giving.donorLines(WCF_Giving.ofDonor(cid, AccessLevel.SYSTEM_MODE))
            });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberGiving GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmember/v1/giving/').removeEnd('/').toLowerCase();
    }
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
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
