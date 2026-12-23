/**
 * WCF_MemberCommunity: how a Resiliency graduate stays connected in the WCF web app (Seth, Dec 21 2026: "All free
 * items we should add", research doc rows "Upcoming WCF events with one-tap sign-up" and "Give back").
 *
 *   GET  /services/apexrest/wcfmembercommunity/v1/events?contact=<Contact Id>
 *        Upcoming volunteer events, and whether this person is signed up for each.
 *   POST /services/apexrest/wcfmembercommunity/v1/events    {"contact","event","going"}
 *        One tap: sign up (going true) or cancel (going false) for one upcoming event.
 *   GET  /services/apexrest/wcfmembercommunity/v1/giveback?contact=<Contact Id>
 *        Whether this person has offered to volunteer, and the skills they offered.
 *   POST /services/apexrest/wcfmembercommunity/v1/giveback  {"contact","skills":[...]}
 *        Offer to volunteer with these skills.
 *
 * Only for someone who has finished the course and is still in the program (WCF_MemberApi.graduate, the Graduates
 * list's rule). Anyone else gets graduate:false and nothing more, and their writes are refused.
 *
 * Events are the same records the website's all-events sign-up form (FormAssembly Form 32) uses: active Volunteers
 * Campaigns that haven't ended. A sign-up is a Campaign Member set to Confirmed, as Form 32 makes it, so it lands in
 * the community relations daily and weekly (WCF_EventSignups) with every other sign-up. Cancelling sets Canceled. A
 * member WCF already marked Completed or No-Show is never changed here.
 *
 * Skills are Form 7's (WCF_VolunteerSkills.SKILL_GROUP), saved to the same field Form 7 uses
 * (GW_Volunteers__Volunteer_Skills__c, whose trigger fills the skill groups), with Interested_in_Volunteering__c
 * ticked, so staff get the same Volunteer Application follow-up and alert (WCF_Inquiry) as for the website form.
 * Skills from older forms that the app doesn't offer are kept.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object),
 * so it runs without sharing on purpose. The app sends the Contact Id of the signed-in member's own session and checks
 * it again on every answer. It never sends who else signed up, a staff name, or any record but the event itself.
 * Contract mirrored in the app's worker/community.ts.
 */
@RestResource(urlMapping='/wcfmembercommunity/v1/*')
global without sharing class WCF_MemberCommunity {
    /** The record type of the Campaigns Form 32 signs people up to (WCF_EventSignups.RT). */
    static final String RT = 'Volunteers_Campaign';
    public static final String CONFIRMED = 'Confirmed';
    public static final String CANCELED = 'Canceled';
    /** Statuses WCF records after an event. The app never changes them. */
    static final Set<String> SETTLED = new Set<String>{ 'Completed', 'No-Show' };
    @TestVisible static final Integer MAX_EVENTS = 20;
    static final Integer DETAILS_MAX = 600;

    /**
     * The skills a member can offer: Form 7's, in the order the app shows them (WCF_VolunteerSkills' groups). Not the
     * volunteer package's older values. The app keeps the same list (src/lib/community.ts).
     */
    @TestVisible static final List<String> OFFERED = new List<String>{
        'K9 Training & Support', 'Mentoring and Peer Support', 'Career Coaching', 'Group Facilitation',
        'Event Planning', 'Event Support and Logistics', 'Driving and Transport', 'Auctions and In-Kind Donations',
        'Donor Outreach and Stewardship', 'Sponsorship and Corporate Outreach', 'Grant Writing',
        'Marketing', 'Social Media and Outreach', 'Writing and Editing', 'Graphic Design, Photo, and Video',
        'Salesforce', 'MailChimp', 'Technology and Websites', 'Technology and Data', 'Operations and Systems',
        'Admin and Data Entry', 'Project Management',
        'Business Consulting', 'Strategy and Planning', 'Licensed Professional Services',
        'Other'
    };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'events' && r != 'giveback') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            Boolean grad = WCF_MemberApi.graduate(cid);
            if (grad == null) { send(404, err('not_found')); return; }
            send(200, r == 'events' ? events(cid, grad) : giveBack(cid, grad));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberCommunity GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if ((r != 'events' && r != 'giveback') || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            if (body == null) { send(400, err('bad_request')); return; }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            if (cid == null) { send(400, err('bad_request')); return; }
            if (r == 'events') signUp(cid, body);
            else offer(cid, body);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberCommunity POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== events ===========================
    static Map<String, Object> events(Id cid, Boolean grad) {
        List<Object> out = new List<Object>();
        if (grad) {
            List<Campaign> cs = upcoming(null);
            Map<Id, String> mine = new Map<Id, String>();
            Set<Id> ids = new Map<Id, Campaign>(cs).keySet();
            for (CampaignMember m : [SELECT CampaignId, Status FROM CampaignMember WHERE ContactId = :cid AND CampaignId IN :ids])
                mine.put(m.CampaignId, m.Status);
            for (Campaign c : cs) out.add(eventOut(c, mine.get(c.Id)));
        }
        return new Map<String, Object>{ 'contactId' => cid, 'graduate' => grad, 'events' => out };
    }

    /**
     * Active Volunteers Campaigns with a date that haven't ended (Eastern time), soonest first. An event with no date
     * (like the open-ended volunteer list) is not something to sign up for here. only = just that one, if it qualifies.
     * WCF_DonorPages offers only these events for sponsorship.
     */
    public static List<Campaign> upcoming(Id only) {
        Id rt = rtId();
        if (rt == null) return new List<Campaign>();
        Date today = WCF_AppApi.todayEt();
        if (only != null)
            return [SELECT Id, Name, StartDate, EndDate, Description FROM Campaign WHERE Id = :only AND RecordTypeId = :rt
                    AND IsActive = true AND StartDate != null AND (StartDate >= :today OR EndDate >= :today) LIMIT 1];
        return [SELECT Id, Name, StartDate, EndDate, Description FROM Campaign WHERE RecordTypeId = :rt AND IsActive = true
                AND StartDate != null AND (StartDate >= :today OR EndDate >= :today) ORDER BY StartDate ASC, Name ASC LIMIT :MAX_EVENTS];
    }

    static Id rtId() {
        Schema.RecordTypeInfo i = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(RT);
        return i == null ? null : i.getRecordTypeId();
    }

    /** What a member sees of an event: what the website card shows. Never who else is going. */
    static Map<String, Object> eventOut(Campaign c, String status) {
        String details = c.Description == null ? null : c.Description.replaceAll('[\\u0000-\\u0009\\u000B-\\u001F\\u007F]', ' ').trim();
        return new Map<String, Object>{
            'id' => c.Id, 'name' => c.Name, 'start' => day(c.StartDate), 'end' => day(c.EndDate),
            'details' => String.isBlank(details) ? null : details.abbreviate(DETAILS_MAX),
            'going' => status == CONFIRMED
        };
    }

    /** One tap. Signing up twice changes nothing; cancelling something they aren't signed up for changes nothing. */
    static void signUp(Id cid, Map<String, Object> body) {
        Object ev = body.get('event'), g = body.get('going');
        Id eid = campaignId(ev instanceof String ? (String) ev : null);
        if (eid == null || !(g instanceof Boolean) || body.size() != 3) { send(400, err('bad_request')); return; }
        Boolean grad = WCF_MemberApi.graduate(cid);
        if (grad == null) { send(404, err('not_found')); return; }
        if (!grad) { send(409, err('not_graduate')); return; }
        List<Campaign> cs = upcoming(eid);
        if (cs.isEmpty()) { send(409, err('closed')); return; }
        Boolean going = (Boolean) g;
        List<CampaignMember> ms = [SELECT Id, Status FROM CampaignMember WHERE ContactId = :cid AND CampaignId = :eid LIMIT 1];
        String status = ms.isEmpty() ? null : ms[0].Status;
        if (going && ms.isEmpty()) {
            insert new CampaignMember(CampaignId = eid, ContactId = cid, Status = CONFIRMED);
            status = CONFIRMED;
        } else if (going && status != CONFIRMED && !SETTLED.contains(status)) {
            update new CampaignMember(Id = ms[0].Id, Status = CONFIRMED);
            status = CONFIRMED;
        } else if (!going && status == CONFIRMED) {
            update new CampaignMember(Id = ms[0].Id, Status = CANCELED);
            status = CANCELED;
        }
        send(200, new Map<String, Object>{ 'contactId' => cid, 'event' => eventOut(cs[0], status) });
    }

    // =========================== give back ===========================
    static Map<String, Object> giveBack(Id cid, Boolean grad) {
        Contact c = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c FROM Contact WHERE Id = :cid];
        return new Map<String, Object>{
            'contactId' => cid, 'graduate' => grad,
            'offered' => grad && c.Interested_in_Volunteering__c == true,
            'skills' => grad ? offeredSkills(c.GW_Volunteers__Volunteer_Skills__c) : new List<String>()
        };
    }

    /** Their skills that the app offers, in the app's order. */
    static List<String> offeredSkills(String multi) {
        Set<String> have = new Set<String>(WCF_VolunteerSkills.skills(multi));
        List<String> out = new List<String>();
        for (String s : OFFERED) if (have.contains(s)) out.add(s);
        return out;
    }

    /**
     * Saves the skills they picked (at least one) and ticks "interested in volunteering". Their picks replace the
     * offered skills they had; any older skill the app doesn't offer stays. The Contact trigger opens the Volunteer
     * Application follow-up when the box goes from unticked to ticked; when it was ticked already, WCF_Inquiry is
     * asked here (it opens one only if none is waiting), so staff hear about the change either way.
     */
    static void offer(Id cid, Map<String, Object> body) {
        Object raw = body.get('skills');
        if (!(raw instanceof List<Object>) || body.size() != 2) { send(400, err('bad_request')); return; }
        Set<String> known = new Set<String>(OFFERED), picked = new Set<String>();
        for (Object o : (List<Object>) raw) {
            if (!(o instanceof String) || !known.contains((String) o) || picked.contains((String) o)) { send(400, err('bad_request')); return; }
            picked.add((String) o);
        }
        if (picked.isEmpty()) { send(400, err('bad_request')); return; }
        Boolean grad = WCF_MemberApi.graduate(cid);
        if (grad == null) { send(404, err('not_found')); return; }
        if (!grad) { send(409, err('not_graduate')); return; }
        Contact c = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c FROM Contact WHERE Id = :cid];
        List<String> value = new List<String>();
        for (String s : WCF_VolunteerSkills.skills(c.GW_Volunteers__Volunteer_Skills__c)) if (!known.contains(s)) value.add(s);
        for (String s : OFFERED) if (picked.contains(s)) value.add(s);
        Boolean wasOn = c.Interested_in_Volunteering__c == true;
        update new Contact(Id = cid, GW_Volunteers__Volunteer_Skills__c = String.join(value, ';'), Interested_in_Volunteering__c = true);
        if (wasOn && !Test.isRunningTest()) System.enqueueJob(new WCF_Inquiry.Job(null, new List<Id>{ cid }));
        send(200, giveBack(cid, true));
    }

    // =========================== helpers ===========================
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmembercommunity/v1/').removeEnd('/').toLowerCase();
    }
    static Id contactId(String s) { return idOf(s, Contact.SObjectType); }
    static Id campaignId(String s) { return idOf(s, Campaign.SObjectType); }
    static Id idOf(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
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
