/**
 * WCF_MemberApi: what the WCF web app may read for members (participants), who have no Salesforce login.
 *
 *   GET /services/apexrest/wcfmember/v1/home?contact=<Contact Id>   that person's own program steps
 *   GET /services/apexrest/wcfmember/v1/interest?since=<ISO time>   new Resiliency interest forms, to send account invitations
 *
 * It is called by one Salesforce user, "WCF App Member Service", whose permission set (WCF_Member_Service) grants
 * this class and no object at all. So the class runs "without sharing" and in system mode on purpose, and these two
 * answers are everything that user can reach: its key opens no record, list, report or search by itself.
 *
 * The app sends the Contact Id of the signed-in member's own session and checks it again on the answer.
 * Members see plain steps. Never notes, scores, flags, staff names, or a decision not yet given by phone.
 * Read only. Contract mirrored in the app's worker/member-data.ts and worker/interest.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/*')
global without sharing class WCF_MemberApi {
    /** One page of interest forms. The app asks again from the last one when a page is full. */
    @TestVisible static final Integer PAGE = 50;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/').removeEnd('/').toLowerCase();
            if (r == 'home') {
                Id cid = contactId(req.params.get('contact'));
                if (cid == null) { send(400, err('bad_id')); return; }
                Map<String, Object> h = home(cid);
                if (h == null) { send(404, err('not_found')); return; }
                send(200, h);
                return;
            }
            if (r == 'interest') {
                DateTime since = toTime(req.params.get('since'));
                if (since == null) { send(400, err('bad_time')); return; }
                send(200, new Map<String, Object>{ 'items' => interest(since) });
                return;
            }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApi ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== a member's own steps ===========================
    static Map<String, Object> home(Id cid) {
        List<Contact> cs = [SELECT Id, FirstName FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        WCF_TrackChecklist.Res r = WCF_TrackChecklist.resiliency(new Set<Id>{ cid }).get(cid);
        WCF_TrackChecklist.Ctx dog = WCF_TrackChecklist.dogCtx(cid);
        List<Object> tracks = new List<Object>();
        if (r != null) {
            List<Object> steps = new List<Object>();
            for (WCF_TrackChecklist.Step s : WCF_TrackChecklist.resSteps(r)) steps.add(step(s.label, s.done, s.onDate)); // never s.note
            tracks.add(new Map<String, Object>{ 'key' => 'resiliency', 'steps' => steps });
        }
        if (dog.dog != null && dog.dog.Service_Dog_Stage__c != 'Withdrawn')
            tracks.add(new Map<String, Object>{ 'key' => 'k9', 'steps' => dogSteps(dog) });
        return new Map<String, Object>{ 'contactId' => cs[0].Id, 'firstName' => cs[0].FirstName, 'tracks' => tracks };
    }

    /**
     * Four plain stages (Seth, Dec 20 2026: Received, In review, Interview, Decision). A decline is given by phone
     * first, so Declined and Disqualified read the same as an application still in review.
     */
    @TestVisible static List<Object> dogSteps(WCF_TrackChecklist.Ctx c) {
        String st = c.dog.Service_Dog_Stage__c;
        Boolean closed = WCF_TrackChecklist.DOG_CLOSED.contains(st);
        DateTime sub = c.dog.Application_Submitted_Date__c != null ? c.dog.Application_Submitted_Date__c : c.dog.Signature_Date__c;
        Boolean placed = c.placed != null || st == 'Approved/Placed';
        Boolean interview = placed || st == 'Interview' || st == 'Board Review';
        Boolean contacted = c.dogOut != null && c.dogOut.Status__c != WCF_Outreach.PENDING;
        Boolean review = interview || contacted || closed;
        Boolean received = review || sub != null || st == 'Application Submitted' || st == 'Fee Paid';
        return new List<Object>{
            step('Application received', received, WCF_TrackChecklist.et(sub)),
            step('In review', review, null),
            step('Interview', interview, null),
            step('Decision', placed, null)
        };
    }

    static Map<String, Object> step(String label, Boolean done, Date onDate) {
        return new Map<String, Object>{ 'label' => label, 'done' => done == true, 'date' => onDate == null ? null : String.valueOf(onDate) };
    }

    // =========================== new interest forms ===========================
    /**
     * New Interest records opened since a time, oldest first, each with the exact Contact the form wrote.
     * fromForm = false for people added by the service dog bridge, who did not fill the interest form.
     * sameEmail = Contacts with that address, this one included. hasRecords = the person was already in a program or
     * has assessment results. The app sends either kind to staff instead of emailing, so an account is never tied to
     * the wrong person's history.
     */
    static List<Object> interest(DateTime since) {
        List<WCF_Outreach__c> outs = [SELECT Id, CreatedDate, Contact__c, Contact__r.Email, Contact__r.Interest_Notes__c
            FROM WCF_Outreach__c WHERE Reason__c = :WCF_Outreach.REASON_INTEREST AND Contact__c != null AND CreatedDate >= :since
            ORDER BY CreatedDate ASC, Id ASC LIMIT :PAGE];
        Set<Id> cids = new Set<Id>();
        Set<String> emails = new Set<String>();
        for (WCF_Outreach__c o : outs) {
            cids.add(o.Contact__c);
            if (o.Contact__r.Email != null) emails.add(o.Contact__r.Email.toLowerCase());
        }
        Map<String, Integer> sameEmail = new Map<String, Integer>();
        if (!emails.isEmpty())
            for (Contact c : [SELECT Email FROM Contact WHERE Email IN :emails LIMIT 5000]) {
                String k = c.Email.toLowerCase();
                sameEmail.put(k, (sameEmail.containsKey(k) ? sameEmail.get(k) : 0) + 1);
            }
        Set<Id> known = new Set<Id>();
        for (Assessment_Result__c a : [SELECT Contact__c FROM Assessment_Result__c WHERE Contact__c IN :cids]) known.add(a.Contact__c);
        for (Program_Enrollment__c e : [SELECT Contact__c FROM Program_Enrollment__c WHERE Contact__c IN :cids]) known.add(e.Contact__c);
        for (WCF_Program__c p : [SELECT Contact__c FROM WCF_Program__c WHERE Contact__c IN :cids]) known.add(p.Contact__c);

        List<Object> items = new List<Object>();
        for (WCF_Outreach__c o : outs) {
            String notes = o.Contact__r.Interest_Notes__c, email = o.Contact__r.Email;
            items.add(new Map<String, Object>{
                'outreachId' => o.Id, 'contactId' => o.Contact__c, 'email' => email,
                'openedOn' => WCF_AppApi.iso(o.CreatedDate),
                'fromForm' => notes == null || !notes.startsWith(WCF_Outreach.BRIDGE_NOTE),
                'sameEmail' => email == null ? 0 : sameEmail.get(email.toLowerCase()),
                'hasRecords' => known.contains(o.Contact__c)
            });
        }
        return items;
    }

    // =========================== helpers ===========================
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static DateTime toTime(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', s)) return null;
        try { return (DateTime) JSON.deserialize('"' + s + '"', DateTime.class); } catch (Exception e) { return null; }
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
