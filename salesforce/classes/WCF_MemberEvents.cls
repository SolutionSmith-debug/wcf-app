/**
 * WCF_MemberEvents: WCF's events and volunteering for everyone with an account in the WCF web app: volunteers and
 * donors who have never been in a program, and people in the Resiliency program too (Seth, Dec 23 2026: "a volunteer and
 * donor user experience that isn't necessarily resiliency program focused, but people who are in the resiliency can also
 * still donate and volunteer, so they should have access to those events"). Replaces WCF_MemberCommunity, which did this
 * for Resiliency graduates only.
 *
 *   GET  /services/apexrest/wcfmemberevents/v1/me?contact=<Contact Id>
 *        This person's first name, and whether WCF has them in a program. The app shows program pages only then. And where
 *        they are with a service dog application that isn't sent yet: started, or asked (WCF waits for one from them).
 *   GET  /services/apexrest/wcfmemberevents/v1/events?contact=<Contact Id>
 *        Upcoming events shown in the app, and whether this person is signed up for each.
 *   POST /services/apexrest/wcfmemberevents/v1/events    {"contact","event","going","terms","wording":null|"..."}
 *        One tap: sign up (going true) or cancel (going false) for one of those events.
 *   POST /services/apexrest/wcfmemberevents/v1/about     {"contact","event","heard":null|"...","state":null|"FL"}
 *        After signing up, if they like: how they heard about WCF, and their state. Kept on that sign-up. Asked once.
 *   GET  /services/apexrest/wcfmemberevents/v1/volunteering?contact=<Contact Id>
 *        Whether they have offered to volunteer, the skills they offered, and their own volunteer hours.
 *   POST /services/apexrest/wcfmemberevents/v1/skills    {"contact","skills":[...],"zip":"33458"|null,"terms","wording"}
 *        Offer to volunteer with these skills. zip is optional, and used only while WCF has no address for them at all.
 *
 * Events are Campaigns. An active Volunteers Campaign (the ones the website's event sign-up form, FormAssembly Form 32,
 * offers) shows by itself unless App_Listing__c is Hidden or Private. A campaign of record type Event or Fundraising
 * shows only when staff turned it on (App_Listing__c Show or Featured, on the app's App events page: WCF_AppPromote).
 * Any other record type never shows. Text comes from the App_ fields; the campaign's own Description is used for a
 * volunteer event only, because the website already shows it there.
 *
 * A sign-up is a Campaign Member set to Confirmed, as Form 32 makes it, so for a volunteer event it lands in the
 * community relations daily and weekly (WCF_EventSignups) with every other sign-up. Cancelling sets Canceled. A member
 * WCF already marked Completed or No-Show is never changed here: the event then has no sign-up button for them, a press
 * from an older page is answered closed, and Completed (checked in at the door) still reads as signed up. An event or
 * fundraiser with a link of its own (a ticket page) has no sign-up here.
 *
 * Skills are Form 7's (WCF_VolunteerSkills.SKILL_GROUP), saved to the same field Form 7 uses
 * (GW_Volunteers__Volunteer_Skills__c, whose trigger fills the skill groups), with Interested_in_Volunteering__c ticked,
 * so staff get the same Volunteer Application follow-up and alert (WCF_Inquiry) as for the website form. Skills from
 * older forms that the app doesn't offer are kept.
 *
 * Volunteering means agreeing to WCF's volunteer policies and waiver, once for each version of them, and the agreement is
 * saved on the person's record (Seth, Dec 23 2026: "Yes, we should save it to their record"): a WCF_Volunteer_Agreement__c
 * with the date, the version and the words they agreed to. terms is the version in force (the app always sends it);
 * wording comes only when they ticked the box. Offering to help, or signing up to help at a volunteer event, without an
 * agreement to that version is refused with agree_first and changes nothing.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object),
 * so it runs without sharing on purpose. The app sends the Contact Id of the signed-in person's own session and checks
 * it again on every answer. It never sends who else signed up, how many, a staff name, or any record but the event.
 * Contract mirrored in the app's worker/member-events.ts.
 */
@RestResource(urlMapping='/wcfmemberevents/v1/*')
global without sharing class WCF_MemberEvents {
    /** The record types that can show in the app, and what the app calls each kind. */
    public static final Map<String, String> KINDS = new Map<String, String>{
        'Volunteers_Campaign' => 'volunteer', 'Event' => 'event', 'Fundraising' => 'fundraiser' };
    static final String VOLUNTEER_RT = 'Volunteers_Campaign';
    static final Set<String> OTHER_RTS = new Set<String>{ 'Event', 'Fundraising' };
    /** App_Listing__c values. Blank shows a volunteer event and nothing else. */
    static final Set<String> SHOWN = new Set<String>{ 'Show', 'Featured' }, NOT_SHOWN = new Set<String>{ 'Hidden', 'Private' };
    public static final String CONFIRMED = 'Confirmed';
    public static final String CANCELED = 'Canceled';
    /** They came: what a check-in at the door sets (WCF_AppEvents.DONE). */
    static final String CAME = 'Completed';
    /** Statuses WCF records at or after an event. The app never changes them. */
    static final Set<String> SETTLED = new Set<String>{ CAME, 'No-Show' };
    @TestVisible static final Integer MAX_EVENTS = 20;
    static final Integer DETAILS_MAX = 1000, KNOW_MAX = 500, PAST_MAX = 20, WORDING_MAX = 1000;
    static final String CAMPAIGN_FIELDS = 'SELECT Id, Name, StartDate, EndDate, Description, RecordType.DeveloperName, App_Listing__c, '
        + 'App_Title__c, App_Time__c, App_Place__c, App_Address__c, App_Cost__c, App_Who__c, App_Bring__c, App_Know__c, App_Details__c, App_Link__c, '
        + 'App_Button__c, App_Image__c FROM Campaign WHERE '
        + 'IsActive = true AND StartDate != null AND (StartDate >= :today OR EndDate >= :today) AND ('
        + '(RecordType.DeveloperName = :VOLUNTEER_RT AND (App_Listing__c = null OR App_Listing__c NOT IN :NOT_SHOWN)) '
        + 'OR (RecordType.DeveloperName IN :OTHER_RTS AND App_Listing__c IN :SHOWN)) ';

    /**
     * The skills a person can offer: Form 7's, in the order the app shows them (WCF_VolunteerSkills' groups). Not the
     * volunteer package's older values. The app keeps the same list (src/lib/member-events.ts).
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
            if (r != 'me' && r != 'events' && r != 'volunteering') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_request')); return; }
            Map<String, Object> a = r == 'me' ? me(cid) : r == 'events' ? events(cid) : volunteering(cid);
            if (a == null) { send(404, err('not_found')); return; }
            send(200, a);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberEvents GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if ((r != 'events' && r != 'skills' && r != 'about') || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            if (body == null) { send(400, err('bad_request')); return; }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            if (cid == null) { send(400, err('bad_request')); return; }
            Savepoint sp = Database.setSavepoint();
            try {
                if (r == 'events') signUp(cid, body);
                else if (r == 'about') about(cid, body);
                else offer(cid, body);
            } catch (Exception e) {
                Database.rollback(sp); // never an agreement without the sign-up it came with
                throw e;
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberEvents POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== who they are ===========================
    static Map<String, Object> me(Id cid) {
        Boolean program = inProgram(cid);
        if (program == null) return null;
        Contact c = [SELECT FirstName, Email FROM Contact WHERE Id = :cid];
        return new Map<String, Object>{ 'contactId' => cid, 'firstName' => c.FirstName, 'program' => program, 'outreach' => WCF_OutreachVolunteers.active(cid),
            'application' => application(c, program) };
    }

    /**
     * Their service dog application, while there is one to send: 'started' = a draft is saved in the app. 'asked' = nothing yet, they are in no
     * program, and WCF waits for one from them: staff wrote to them about applying (the people whose application on the old website was lost),
     * or holds an unused fee code made out to their email address. null = neither. It only shapes their Home and menu: anyone may apply.
     */
    @TestVisible static String application(Contact c, Boolean program) {
        if (![SELECT Id FROM WCF_App_Draft__c WHERE Contact__c = :c.Id AND Status__c IN (:WCF_MemberApplication.DRAFT, :WCF_MemberApplication.PAYING) LIMIT 1].isEmpty()) return 'started';
        if (program) return null;
        if (![SELECT Id FROM WCF_Outreach__c WHERE Contact__c = :c.Id AND Reason__c = 'Service Dog Application' LIMIT 1].isEmpty()) return 'asked';
        if (String.isBlank(c.Email)) return null;
        String email = c.Email.toLowerCase(), has = '%' + email.replace('_', '\\_').replace('%', '\\%') + '%';
        for (Fee_Waiver_Code__c w : [SELECT Issued_To__c, Expires_On__c FROM Fee_Waiver_Code__c WHERE Status__c = 'Available' AND Issued_To__c LIKE :has LIMIT 20])
            if ((w.Expires_On__c == null || w.Expires_On__c >= Date.today()) && w.Issued_To__c.toLowerCase().split('[\\s,;:<>()]+').contains(email)) return 'asked';
        return null;
    }

    /**
     * Whether WCF has this person in a program, now or in the past: an interest form, an invitation to the intake, a
     * check-in result, a class, an application, or a dog placed with them. null = no such Contact. Someone with none of
     * these is a volunteer, a donor or a friend of WCF, and the app shows them no program pages. An application they
     * have started and not sent doesn't count: it isn't a program record yet.
     */
    public static Boolean inProgram(Id cid) { return isPerson(cid) ? !inPrograms(new Set<Id>{ cid }).isEmpty() : null; }
    /** The same for several people at once: those of them who are in a program. */
    public static Set<Id> inPrograms(Set<Id> people) {
        Set<Id> yes = new Set<Id>(), ask = people.clone();
        ask.remove(null);
        if (!ask.isEmpty()) for (Contact c : [SELECT Id FROM Contact WHERE Id IN :ask AND (Interest_Status__c != null OR Interest_Date__c != null OR Intake_Invited_On__c != null)]) yes.add(c.Id);
        ask.removeAll(yes);
        if (!ask.isEmpty()) for (Program_Enrollment__c e : [SELECT Contact__c FROM Program_Enrollment__c WHERE Contact__c IN :ask]) yes.add(e.Contact__c);
        ask.removeAll(yes);
        if (!ask.isEmpty()) for (Assessment_Result__c r : [SELECT Contact__c FROM Assessment_Result__c WHERE Contact__c IN :ask]) yes.add(r.Contact__c);
        ask.removeAll(yes);
        if (!ask.isEmpty()) for (WCF_Program__c p : [SELECT Contact__c FROM WCF_Program__c WHERE Contact__c IN :ask]) yes.add(p.Contact__c);
        ask.removeAll(yes);
        if (!ask.isEmpty()) for (Placement__c p : [SELECT Recipient__c FROM Placement__c WHERE Recipient__c IN :ask]) yes.add(p.Recipient__c);
        return yes;
    }

    static Boolean isPerson(Id cid) { return ![SELECT Id FROM Contact WHERE Id = :cid LIMIT 1].isEmpty(); }

    // =========================== events ===========================
    static Map<String, Object> events(Id cid) {
        if (!isPerson(cid)) return null;
        List<Campaign> cs = upcoming(null);
        Map<Id, String> mine = new Map<Id, String>();
        Set<Id> ids = new Map<Id, Campaign>(cs).keySet();
        for (CampaignMember m : [SELECT CampaignId, Status FROM CampaignMember WHERE ContactId = :cid AND CampaignId IN :ids])
            mine.put(m.CampaignId, m.Status);
        List<Object> out = new List<Object>();
        for (Campaign c : cs) out.add(eventOut(c, mine.get(c.Id)));
        WCF_Volunteer_Agreement__c a = agreement(cid);
        Map<String, Object> all = new Map<String, Object>{ 'contactId' => cid, 'events' => out, 'agreedVersion' => a == null ? null : a.Version__c };
        all.putAll(stillToAsk(cid));
        return all;
    }

    /** Which of the two questions this person has never answered. WCF may have their state from somewhere else already. */
    static Map<String, Object> stillToAsk(Id cid) {
        Boolean heard = false, state = String.isNotBlank([SELECT MailingState FROM Contact WHERE Id = :cid].MailingState);
        for (CampaignMember m : [SELECT Heard_About_WCF__c, Home_State__c FROM CampaignMember WHERE ContactId = :cid AND (Heard_About_WCF__c != null OR Home_State__c != null) LIMIT 200]) {
            if (m.Heard_About_WCF__c != null) heard = true;
            if (m.Home_State__c != null) state = true;
        }
        return new Map<String, Object>{ 'askHeard' => !heard, 'askState' => !state };
    }

    /** Kept on the sign-up it came with, so it never changes what WCF already has for them. */
    static void about(Id cid, Map<String, Object> body) {
        Object heard = body.get('heard'), state = body.get('state');
        Id eid = campaignId(body.get('event') instanceof String ? (String) body.get('event') : null);
        if (eid == null || !new Set<String>{ 'contact', 'event', 'heard', 'state' }.containsAll(body.keySet()) || (heard == null && state == null)
            || (heard != null && !(heard instanceof String && WCF_AppEventSignups.choices(CampaignMember.Heard_About_WCF__c).contains((String) heard)))
            || (state != null && !(state instanceof String && Pattern.matches('[A-Z]{2}', (String) state)))) { send(400, err('bad_request')); return; }
        List<CampaignMember> ms = upcoming(eid).isEmpty() ? new List<CampaignMember>()
            : [SELECT Id, Status FROM CampaignMember WHERE ContactId = :cid AND CampaignId = :eid AND Status = :CONFIRMED LIMIT 1];
        if (ms.isEmpty()) { send(409, err('closed')); return; }
        Map<String, Object> ask = stillToAsk(cid);
        CampaignMember m = new CampaignMember(Id = ms[0].Id);
        if (heard != null && ask.get('askHeard') == true) m.Heard_About_WCF__c = (String) heard;
        if (state != null && ask.get('askState') == true) m.Home_State__c = (String) state;
        update m;
        Map<String, Object> left = new Map<String, Object>{ 'contactId' => cid };
        left.putAll(stillToAsk(cid));
        send(200, left);
    }

    /**
     * The events shown in the app that haven't ended (Eastern time), soonest first. An event with no date (like the
     * open-ended volunteer list) is not something to sign up for here. only = just that one, if it qualifies. Public so
     * that anything else offering an event to members (sponsorships) uses this same rule.
     */
    public static List<Campaign> upcoming(Id only) {
        Date today = WCF_AppApi.todayEt();
        return Database.query(CAMPAIGN_FIELDS + (only == null ? '' : 'AND Id = :only ') + 'ORDER BY StartDate ASC, Name ASC LIMIT :MAX_EVENTS');
    }

    /**
     * What a person sees of an event. Never who else is going, or how many. Someone staff checked in at the door reads
     * Completed while the event is still in the list: they are still signed up, with nothing left to press.
     */
    static Map<String, Object> eventOut(Campaign c, String status) {
        String kind = KINDS.get(c.RecordType.DeveloperName);
        String details = text(c.App_Details__c, DETAILS_MAX);
        if (details == null && kind == 'volunteer') details = text(c.Description, DETAILS_MAX);
        return new Map<String, Object>{
            'id' => c.Id, 'kind' => kind, 'name' => nameOf(c), 'start' => day(c.StartDate), 'end' => day(c.EndDate),
            'time' => c.App_Time__c, 'place' => c.App_Place__c, 'address' => c.App_Address__c, 'cost' => c.App_Cost__c, 'who' => c.App_Who__c,
            'bring' => c.App_Bring__c, 'know' => text(c.App_Know__c, KNOW_MAX), 'details' => details,
            'link' => c.App_Link__c, 'button' => c.App_Button__c, 'image' => c.App_Image__c,
            'featured' => c.App_Listing__c == 'Featured', 'signUp' => canSignUp(c) && !SETTLED.contains(status),
            'going' => status == CONFIRMED || status == CAME
        };
    }

    /** The name people see: the one staff wrote for the app, or the campaign's, without the date at its end ("Pantry - 3/24/27"). */
    public static String nameOf(Campaign c) {
        if (!String.isBlank(c.App_Title__c)) return c.App_Title__c;
        String n = c.Name.replaceFirst('\\s*-\\s*\\d{1,2}/\\d{1,2}/\\d{2,4}\\s*$', '').trim();
        return String.isBlank(n) ? c.Name : n;
    }

    /** Volunteers sign up here. So do guests, unless the event has a page of its own for that. */
    static Boolean canSignUp(Campaign c) {
        return c.RecordType.DeveloperName == VOLUNTEER_RT || String.isBlank(c.App_Link__c);
    }

    /** One tap. Signing up twice changes nothing; cancelling something they aren't signed up for changes nothing. */
    static void signUp(Id cid, Map<String, Object> body) {
        Object ev = body.get('event'), g = body.get('going');
        Id eid = campaignId(ev instanceof String ? (String) ev : null);
        if (eid == null || !(g instanceof Boolean) || !termsOk(body)
            || !new Set<String>{ 'contact', 'event', 'going', 'terms', 'wording' }.containsAll(body.keySet())) { send(400, err('bad_request')); return; }
        if (!isPerson(cid)) { send(404, err('not_found')); return; }
        List<Campaign> cs = upcoming(eid);
        if (cs.isEmpty() || !canSignUp(cs[0])) { send(409, err('closed')); return; }
        Boolean going = (Boolean) g;
        List<CampaignMember> ms = [SELECT Id, Status FROM CampaignMember WHERE ContactId = :cid AND CampaignId = :eid LIMIT 1];
        String status = ms.isEmpty() ? null : ms[0].Status;
        // WCF already recorded how it went, which a page opened before the check-in can't know: nothing changes, and it is told so.
        if (SETTLED.contains(status)) { send(409, err('closed')); return; }
        if (going && status != CONFIRMED) {
            if (cs[0].RecordType.DeveloperName == VOLUNTEER_RT && !agreed(cid, body, eid)) { send(409, err('agree_first')); return; }
            haveStatuses(eid);
            if (ms.isEmpty()) insert new CampaignMember(CampaignId = eid, ContactId = cid, Status = CONFIRMED);
            else update new CampaignMember(Id = ms[0].Id, Status = CONFIRMED);
            status = CONFIRMED;
        } else if (!going && status == CONFIRMED) {
            haveStatuses(eid);
            update new CampaignMember(Id = ms[0].Id, Status = CANCELED);
            status = CANCELED;
        }
        send(200, new Map<String, Object>{ 'contactId' => cid, 'event' => eventOut(cs[0], status) });
    }

    /**
     * The campaign has the two statuses a sign-up uses. A campaign made by hand has only Salesforce's own (Sent,
     * Responded), and Salesforce quietly saves an unknown status as the default one, which reports wouldn't count.
     */
    public static void haveStatuses(Id eid) {
        Set<String> have = new Set<String>();
        Integer last = 2; // Salesforce's own two take 1 and 2, even where a query doesn't show them (tests)
        for (CampaignMemberStatus s : [SELECT Label, SortOrder FROM CampaignMemberStatus WHERE CampaignId = :eid]) {
            have.add(s.Label);
            if (s.SortOrder != null && s.SortOrder > last) last = s.SortOrder;
        }
        List<CampaignMemberStatus> add = new List<CampaignMemberStatus>();
        for (String s : new List<String>{ CONFIRMED, CANCELED })
            if (!have.contains(s)) add.add(new CampaignMemberStatus(CampaignId = eid, Label = s, SortOrder = ++last, HasResponded = s == CONFIRMED));
        if (!add.isEmpty()) insert add;
    }

    // =========================== the volunteer policies and waiver ===========================
    /** The last time this person agreed, or null. */
    public static WCF_Volunteer_Agreement__c agreement(Id cid) {
        List<WCF_Volunteer_Agreement__c> xs = [SELECT Agreed_On__c, Version__c FROM WCF_Volunteer_Agreement__c WHERE Contact__c = :cid ORDER BY Agreed_On__c DESC, Name DESC LIMIT 1];
        return xs.isEmpty() ? null : xs[0];
    }
    public static Boolean termsOk(Map<String, Object> body) {
        Object v = body.get('terms'), w = body.get('wording');
        return v instanceof String && Pattern.matches('[A-Za-z0-9.\\-]{1,20}', (String) v)
            && (w == null || (w instanceof String && !String.isBlank((String) w) && ((String) w).length() <= WORDING_MAX));
    }
    /** Whether they have agreed to the version in force: before now, or with this very request, which saves it. */
    public static Boolean agreed(Id cid, Map<String, Object> body, Id event) {
        String version = (String) body.get('terms'), words = (String) body.get('wording');
        WCF_Volunteer_Agreement__c a = agreement(cid);
        if (a != null && a.Version__c == version) return true;
        if (words == null) return false;
        insert new WCF_Volunteer_Agreement__c(Contact__c = cid, Agreed_On__c = System.now(), Version__c = version, Wording__c = words, Source__c = 'WCF app', Campaign__c = event);
        return true;
    }

    // =========================== volunteering ===========================
    @TestVisible static Map<String, Object> volunteering(Id cid) {
        List<Contact> cs = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c, MailingStreet, MailingCity, MailingPostalCode FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        Decimal total = 0, thisYear = 0;
        Integer year = WCF_AppApi.todayEt().year();
        List<Object> past = new List<Object>();
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Hours_Worked__c, GW_Volunteers__Start_Date__c, Work_Kind__c,
                GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Title__c
                FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Contact__c = :cid AND GW_Volunteers__Status__c = 'Completed'
                AND GW_Volunteers__Hours_Worked__c > 0 AND GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Listing__c != 'Private' ORDER BY GW_Volunteers__Start_Date__c DESC NULLS LAST LIMIT 2000]) {
            total += h.GW_Volunteers__Hours_Worked__c;
            if (h.GW_Volunteers__Start_Date__c != null && h.GW_Volunteers__Start_Date__c.year() == year) thisYear += h.GW_Volunteers__Hours_Worked__c;
            if (past.size() >= PAST_MAX) continue;
            Campaign c = h.GW_Volunteers__Volunteer_Job__r == null ? null : h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r;
            past.add(new Map<String, Object>{ 'name' => h.Work_Kind__c != null ? h.Work_Kind__c : c == null ? null : nameOf(c), 'day' => day(h.GW_Volunteers__Start_Date__c), 'hours' => h.GW_Volunteers__Hours_Worked__c });
        }
        WCF_Volunteer_Agreement__c a = agreement(cid);
        return new Map<String, Object>{
            'agreedVersion' => a == null ? null : a.Version__c, 'agreedOn' => a == null ? null : a.Agreed_On__c.format('yyyy-MM-dd', 'America/New_York'),
            'contactId' => cid, 'offered' => cs[0].Interested_in_Volunteering__c == true, 'skills' => offeredSkills(cs[0].GW_Volunteers__Volunteer_Skills__c),
            'hours' => total, 'hoursThisYear' => thisYear, 'past' => past, 'needZip' => noAddress(cs[0])
        };
    }

    /** Nothing at all on file. Staff need to know who is near an event, and not every way in asks for a ZIP code. */
    static Boolean noAddress(Contact c) { return String.isBlank(c.MailingStreet) && String.isBlank(c.MailingCity) && String.isBlank(c.MailingPostalCode); }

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
     * asked here (it opens one only if none is waiting), so staff hear about the change either way. A ZIP code is
     * saved only when WCF has no address for them: it never changes one that is there.
     */
    static void offer(Id cid, Map<String, Object> body) {
        Object raw = body.get('skills');
        if (!(raw instanceof List<Object>) || !termsOk(body) || !new Set<String>{ 'contact', 'skills', 'zip', 'terms', 'wording' }.containsAll(body.keySet())) { send(400, err('bad_request')); return; }
        Object zip = body.get('zip');
        if (zip != null && !(zip instanceof String && Pattern.matches('\\d{5}', (String) zip))) { send(400, err('bad_zip')); return; }
        Set<String> known = new Set<String>(OFFERED), picked = new Set<String>();
        for (Object o : (List<Object>) raw) {
            if (!(o instanceof String) || !known.contains((String) o) || picked.contains((String) o)) { send(400, err('bad_request')); return; }
            picked.add((String) o);
        }
        if (picked.isEmpty()) { send(400, err('bad_request')); return; }
        List<Contact> cs = [SELECT Interested_in_Volunteering__c, GW_Volunteers__Volunteer_Skills__c, MailingStreet, MailingCity, MailingPostalCode FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) { send(404, err('not_found')); return; }
        if (!agreed(cid, body, null)) { send(409, err('agree_first')); return; }
        List<String> value = new List<String>();
        for (String s : WCF_VolunteerSkills.skills(cs[0].GW_Volunteers__Volunteer_Skills__c)) if (!known.contains(s)) value.add(s);
        for (String s : OFFERED) if (picked.contains(s)) value.add(s);
        Boolean wasOn = cs[0].Interested_in_Volunteering__c == true;
        Contact c = new Contact(Id = cid, GW_Volunteers__Volunteer_Skills__c = String.join(value, ';'), Interested_in_Volunteering__c = true);
        if (zip != null && noAddress(cs[0])) c.MailingPostalCode = (String) zip;
        update c;
        if (wasOn && !Test.isRunningTest()) System.enqueueJob(new WCF_Inquiry.Job(null, new List<Id>{ cid }));
        send(200, volunteering(cid));
    }

    // =========================== helpers ===========================
    /** Plain text that keeps its line breaks; null when there's nothing in it. */
    public static String text(String s, Integer max) {
        String t = s == null ? null : s.replaceAll('[\\u0000-\\u0009\\u000B-\\u001F\\u007F]', ' ').trim();
        return String.isBlank(t) ? null : t.abbreviate(max);
    }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmemberevents/v1/').removeEnd('/').toLowerCase();
    }
    public static Id contactId(String s) { return idOf(s, Contact.SObjectType); }
    public static Id campaignId(String s) { return idOf(s, Campaign.SObjectType); }
    public static Id idOf(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    public static String day(Date d) { return d == null ? null : String.valueOf(d); }
    public static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    public static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
