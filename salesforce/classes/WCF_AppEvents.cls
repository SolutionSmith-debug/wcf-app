/**
 * WCF_AppEvents: event check-in, volunteer hours and finding volunteers by skill, for STAFF in the WCF web app,
 * always as the signed-in staff user ("with sharing" + USER_MODE). Built on Volunteers for Salesforce (V4S): an event
 * is a Volunteers Campaign, a sign-up is a Campaign Member, and time given is a Volunteer Hours record on a Volunteer
 * Job of that campaign. Seeing or writing anything needs the WCF_Volunteer_Staff permission set (or the same access).
 *
 *   GET  /services/apexrest/wcfevents/v1/events                        volunteer events, 14 days back to 60 days ahead
 *   GET  /services/apexrest/wcfevents/v1/event?id=<Campaign Id>        one event and everyone signed up or checked in
 *   POST /services/apexrest/wcfevents/v1/checkin  {"eventId","contactId","method":"Scan|Tap|Walk-in"}
 *   POST /services/apexrest/wcfevents/v1/undo     {"eventId","contactId"}      a check-in made by mistake
 *   POST /services/apexrest/wcfevents/v1/checkout {"eventId","contactId"}      hours = time since check-in, to the quarter hour
 *   POST /services/apexrest/wcfevents/v1/hours    {"eventId","contactId","hours":2.5}
 *   POST /services/apexrest/wcfevents/v1/hoursall {"eventId","hours":3}        everyone checked in with no hours yet
 *   POST /services/apexrest/wcfevents/v1/walkin   {"eventId","firstName","lastName","email","phone"}
 *   GET  /services/apexrest/wcfevents/v1/volunteers?skills=a;b&groups=g&availability=x[&place=1]
 *   POST /services/apexrest/wcfevents/v1/people   {"q":null|"...","type":null|"...","skills":[],"groups":[],"availability":[]}
 *        the Volunteers page's one list: active volunteers and everyone who signed up for an event in the last two years, with
 *        skills, rough place, events and what staff notes add up to (never the notes). A POST keeps names out of web addresses.
 *   GET  /services/apexrest/wcfevents/v1/map                           every active volunteer's skills and rough place, no names
 *   GET  /services/apexrest/wcfevents/v1/log                           hours given in the last 90 days, totals, top volunteers
 *   POST /services/apexrest/wcfevents/v1/log      {"contactId","eventId","day":"2027-03-24","hours":3}   hours added afterwards
 *
 * Check-in works from the day before an event to the day after it; later hours are added on the Volunteers page.
 * An event marked Private (invite-only) is never here: not listed, not opened, no check-in, and its hours are in no list.
 * Nobody checks themselves in or adds their own hours (WCF_AppSafety.isOwn). Only names, sign-up status, times and
 * hours leave this class: no email, phone, notes or program. For the skills map a volunteer's rough place also goes to
 * the app's server (never to a browser): a 5-digit ZIP code and state, or else a phone's 3-digit area code.
 * Contract mirrored in the app's worker/events-staff.ts and worker/volunteer-map.ts.
 */
@RestResource(urlMapping='/wcfevents/v1/*')
global with sharing class WCF_AppEvents {
    public static final String TZ = 'America/New_York';
    public static final String RT = 'Volunteers_Campaign';
    public static final String DONE = 'Completed';
    public static final String SIGNED = 'Confirmed';
    public static final String CANCELED = 'Canceled';
    /**
     * WCF put them on the event's list and they haven't answered: Sent is Salesforce's own first status, Prospect the one
     * Volunteers for Salesforce gives. The website form and the app both save a sign-up as Confirmed.
     */
    public static final Set<String> INVITED = new Set<String>{ 'Sent', 'Prospect' };
    /** Never counted as a sign-up, on any page. */
    public static final Set<String> NOT_GOING = new Set<String>{ 'Sent', 'Prospect', CANCELED };
    /**
     * An invite-only event (App_Listing__c). It is never in the app, for staff either: not on check-in, not among the events
     * hours can be added to, and its hours are not in the hours log. WCF_AppEventSignups keeps the same rule for the People list.
     */
    static final String PRIVATE_EVENT = 'Private';
    public static final String DEFAULT_JOB = 'Event volunteers';
    public static final Set<String> METHODS = new Set<String>{ 'Scan', 'Tap', 'Walk-in' };
    public static final String ENTERED = 'Entered';
    static final Integer PAST_DAYS = 14, AHEAD_DAYS = 60, LOG_DAYS = 90, LOG_BACK_DAYS = 365, MAX_PEOPLE = 1000;
    static final Integer MAX_ROSTER = 2000, MAX_SHOWN = 200;
    static final Decimal MAX_SHIFT = 16, MAX_HOURS = 24;
    static final String HOUR_FIELDS = 'SELECT Id, CreatedDate, GW_Volunteers__Contact__c, GW_Volunteers__Contact__r.Name, '
        + 'GW_Volunteers__Contact__r.LastName, GW_Volunteers__Contact__r.FirstName, GW_Volunteers__Status__c, '
        + 'GW_Volunteers__Hours_Worked__c, GW_Volunteers__Start_Date__c, Checked_In_At__c, Checked_Out_At__c, Check_In_Method__c, Work_Kind__c, '
        + 'GW_Volunteers__Volunteer_Job__c, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c, '
        + 'GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name FROM GW_Volunteers__Volunteer_Hours__c ';

    /** Volunteers and their events are community relations' work: another program's track gets none of it, names included. */
    static Boolean notTheirs() { return WCF_AppTracks.closed(WCF_AppTracks.COMMUNITY); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (notTheirs()) { send(403, err('forbidden')); return; }
            String r = route(req.requestURI);
            if (r == 'events') { send(200, eventList()); return; }
            if (r == 'event') {
                Campaign c = findEvent(req.params.get('id'));
                if (c == null) { send(404, err('not_found')); return; }
                send(200, detail(c, null));
                return;
            }
            if (r == 'volunteers') {
                send(200, volunteers(param(req, 'skills'), param(req, 'groups'), param(req, 'availability'), req.params.get('place') == '1'));
                return;
            }
            if (r == 'map') { send(200, skillMap()); return; }
            if (r == 'log') { send(200, hoursLog()); return; }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppEvents GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (notTheirs()) { send(403, err('forbidden')); return; }
            String r = route(req.requestURI);
            if (!new Set<String>{ 'checkin', 'undo', 'checkout', 'hours', 'hoursall', 'walkin', 'log', 'people', 'addperson' }.contains(r)) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'people') { send(200, people(body)); return; }
            Answer a = r == 'log' ? logHours(body) : r == 'addperson' ? addPerson(body) : write(r, body);
            if (a.status >= 400) Database.rollback(sp);
            send(a.status, a.body);
        } catch (System.DmlException e) {
            Database.rollback(sp);
            Boolean noAccess = e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY
                || e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY;
            System.debug(LoggingLevel.ERROR, 'WCF_AppEvents DML ' + e.getDmlType(0) + ': ' + e.getMessage());
            send(noAccess ? 403 : 400, err(noAccess ? 'forbidden' : 'rejected'));
        } catch (System.QueryException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_AppEvents POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    public class Answer {
        public Integer status;
        public Object body;
        public Answer(Integer s, Object b) { status = s; body = b; }
    }
    static Answer fail(Integer s, String code) { return new Answer(s, err(code)); }

    // =========================== events ===========================

    static Id rtId() {
        List<RecordType> rts = [SELECT Id FROM RecordType WHERE SobjectType = 'Campaign' AND DeveloperName = :RT LIMIT 1];
        return rts.isEmpty() ? null : rts[0].Id;
    }

    /** A Volunteers Campaign this user can read, or null. Never one marked Private: every step here starts by finding its event. */
    static Campaign findEvent(Object raw) {
        Id cid = toId(raw, Campaign.SObjectType);
        Id rt = rtId();
        if (cid == null || rt == null) return null;
        List<Campaign> cs = [SELECT Id, Name, StartDate, EndDate, IsActive, Description FROM Campaign
            WHERE Id = :cid AND RecordTypeId = :rt AND (App_Listing__c = null OR App_Listing__c != :PRIVATE_EVENT) WITH USER_MODE LIMIT 1];
        return cs.isEmpty() ? null : cs[0];
    }

    /** Check-in is open from the day before the event to the day after it (or any day, for an event with no date). */
    @TestVisible static Boolean openNow(Campaign c, Date d0) {
        if (c.StartDate == null) return true;
        Date last = c.EndDate != null && c.EndDate > c.StartDate ? c.EndDate : c.StartDate;
        return d0 >= c.StartDate.addDays(-1) && d0 <= last.addDays(1);
    }

    static Map<String, Object> eventList() {
        Date d0 = todayEt();
        Id rt = rtId();
        List<Object> rows = new List<Object>();
        if (rt != null) {
            // StartDate, not IsActive: an event taken off the website early on its own day still needs its check-in.
            Date fromDay = d0.addDays(-PAST_DAYS), toDay = d0.addDays(AHEAD_DAYS);
            List<Campaign> cs = [SELECT Id, Name, StartDate, EndDate, IsActive FROM Campaign WHERE RecordTypeId = :rt
                AND ((StartDate >= :fromDay AND StartDate <= :toDay) OR (StartDate = null AND IsActive = true))
                AND (App_Listing__c = null OR App_Listing__c != :PRIVATE_EVENT)
                WITH USER_MODE ORDER BY StartDate NULLS LAST, Name LIMIT 60];
            Set<Id> ids = new Map<Id, Campaign>(cs).keySet();
            Map<Id, Integer> signed = new Map<Id, Integer>();
            for (CampaignMember m : [SELECT CampaignId FROM CampaignMember WHERE CampaignId IN :ids AND ContactId != null
                    AND Status NOT IN :NOT_GOING WITH USER_MODE LIMIT 10000])
                signed.put(m.CampaignId, (signed.containsKey(m.CampaignId) ? signed.get(m.CampaignId) : 0) + 1);
            Map<Id, Set<Id>> came = new Map<Id, Set<Id>>();
            Map<Id, Decimal> given = new Map<Id, Decimal>();
            Map<Id, Integer> toFill = new Map<Id, Integer>();
            for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Contact__c, GW_Volunteers__Hours_Worked__c,
                    GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c FROM GW_Volunteers__Volunteer_Hours__c
                    WHERE GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c IN :ids
                    AND (GW_Volunteers__Status__c = :DONE OR Checked_In_At__c != null) WITH USER_MODE LIMIT 10000]) {
                Id cid = h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c;
                if (!came.containsKey(cid)) came.put(cid, new Set<Id>());
                came.get(cid).add(h.GW_Volunteers__Contact__c);
                if (h.GW_Volunteers__Hours_Worked__c == null) toFill.put(cid, (toFill.containsKey(cid) ? toFill.get(cid) : 0) + 1);
                else given.put(cid, (given.containsKey(cid) ? given.get(cid) : 0.0) + h.GW_Volunteers__Hours_Worked__c);
            }
            for (Campaign c : cs) rows.add(new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'start' => ymd(c.StartDate), 'end' => ymd(c.EndDate), 'active' => c.IsActive,
                'open' => openNow(c, d0),
                'signedUp' => signed.containsKey(c.Id) ? signed.get(c.Id) : 0,
                'checkedIn' => came.containsKey(c.Id) ? came.get(c.Id).size() : 0,
                'hours' => given.containsKey(c.Id) ? given.get(c.Id) : 0.0,
                'hoursToFill' => toFill.containsKey(c.Id) ? toFill.get(c.Id) : 0
            });
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(d0), 'events' => rows };
    }

    /** Hours for this event: the latest record per person that isn't canceled, a check-in first. */
    static Map<Id, GW_Volunteers__Volunteer_Hours__c> hoursOn(Id campaignId, Set<Id> only) {
        Map<Id, GW_Volunteers__Volunteer_Hours__c> out = new Map<Id, GW_Volunteers__Volunteer_Hours__c>();
        String q = HOUR_FIELDS + 'WHERE GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c = :campaignId '
            + 'AND GW_Volunteers__Status__c != :CANCELED' + (only == null ? '' : ' AND GW_Volunteers__Contact__c IN :only')
            + ' ORDER BY CreatedDate DESC LIMIT 5000';
        Map<String, Object> binds = new Map<String, Object>{ 'campaignId' => campaignId, 'CANCELED' => CANCELED };
        if (only != null) binds.put('only', only);
        for (GW_Volunteers__Volunteer_Hours__c h : (List<GW_Volunteers__Volunteer_Hours__c>) Database.queryWithBinds(q, binds, AccessLevel.USER_MODE)) {
            Id p = h.GW_Volunteers__Contact__c;
            GW_Volunteers__Volunteer_Hours__c have = out.get(p);
            if (have == null || (!isHere(have) && isHere(h))) out.put(p, h);
        }
        return out;
    }

    /** The event and its people. `last`: the person just written, shown again on its own for the scanner. */
    static Map<String, Object> detail(Campaign c, Id last) {
        Date d0 = todayEt();
        Map<Id, CampaignMember> members = new Map<Id, CampaignMember>();
        Map<Id, String> names = new Map<Id, String>(), sortKey = new Map<Id, String>();
        Integer signed = 0;
        // Everyone on the event's list, so someone who was only invited can still be checked in at the door.
        for (CampaignMember m : [SELECT Id, ContactId, Contact.Name, Contact.FirstName, Contact.LastName, Status FROM CampaignMember
                WHERE CampaignId = :c.Id AND ContactId != null WITH USER_MODE ORDER BY Contact.LastName, Contact.FirstName LIMIT :MAX_PEOPLE]) {
            members.put(m.ContactId, m);
            if (!NOT_GOING.contains(m.Status)) signed++;
            names.put(m.ContactId, m.Contact.Name);
            sortKey.put(m.ContactId, (nz(m.Contact.LastName) + ' ' + nz(m.Contact.FirstName)).toLowerCase());
        }
        Map<Id, GW_Volunteers__Volunteer_Hours__c> hs = hoursOn(c.Id, null);
        for (GW_Volunteers__Volunteer_Hours__c h : hs.values()) {
            Id p = h.GW_Volunteers__Contact__c;
            if (names.containsKey(p) || h.GW_Volunteers__Contact__r == null) continue;
            names.put(p, h.GW_Volunteers__Contact__r.Name);
            sortKey.put(p, (nz(h.GW_Volunteers__Contact__r.LastName) + ' ' + nz(h.GW_Volunteers__Contact__r.FirstName)).toLowerCase());
        }
        List<String> order = new List<String>();
        Map<String, Id> byKey = new Map<String, Id>();
        for (Id p : names.keySet()) {
            String k = sortKey.get(p) + ' ' + p;
            order.add(k);
            byKey.put(k, p);
        }
        order.sort();
        Set<Id> agreed = agreedOf(names.keySet());
        List<Object> people = new List<Object>();
        Integer came = 0, toFill = 0;
        Decimal given = 0;
        Map<String, Object> lastRow;
        for (String k : order) {
            Id p = byKey.get(k);
            GW_Volunteers__Volunteer_Hours__c h = hs.get(p);
            Map<String, Object> row = row(p, names.get(p), members.get(p), h);
            row.put('agreed', agreed == null ? null : agreed.contains(p));
            people.add(row);
            if (isHere(h)) {
                came++;
                if (h.GW_Volunteers__Hours_Worked__c == null) toFill++;
                else given += h.GW_Volunteers__Hours_Worked__c;
            }
            if (p == last) lastRow = row;
        }
        GW_Volunteers__Volunteer_Job__c job = jobFor(c, false);
        GW_Volunteers__Volunteer_Shift__c shift = job == null ? null : shiftOn(job.Id, d0);
        Map<String, Object> ev = new Map<String, Object>{
            'id' => c.Id, 'name' => c.Name, 'start' => ymd(c.StartDate), 'end' => ymd(c.EndDate), 'active' => c.IsActive,
            'open' => openNow(c, d0), 'about' => c.Description == null ? null : c.Description.left(500),
            'skills' => job == null ? new List<String>() : split(job.GW_Volunteers__Skills_Needed__c),
            'shiftHours' => shift == null ? null : shift.GW_Volunteers__Duration__c,
            'signedUp' => signed, 'checkedIn' => came, 'hours' => given, 'hoursToFill' => toFill
        };
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(d0), 'event' => ev, 'people' => people, 'last' => lastRow };
    }

    /** At the event: checked in (Confirmed with a check-in time, until hours are given) or Completed. */
    static Boolean isHere(GW_Volunteers__Volunteer_Hours__c h) {
        return h != null && (h.GW_Volunteers__Status__c == DONE || h.Checked_In_At__c != null);
    }

    /**
     * Who has an agreement to WCF's volunteer policies and waiver saved, whichever version. Null when this user may not read
     * them: the page then says nothing about agreements, and check-in works as before.
     */
    static Set<Id> agreedOf(Set<Id> who) {
        return Schema.sObjectType.WCF_Volunteer_Agreement__c.isAccessible() ? WCF_AppEventSignups.agreements(who).keySet() : null;
    }

    static Map<String, Object> row(Id p, String name, CampaignMember m, GW_Volunteers__Volunteer_Hours__c h) {
        Boolean done = isHere(h);
        return new Map<String, Object>{
            'contactId' => p, 'name' => name, 'signup' => m == null ? null : m.Status,
            'came' => done, 'checkedInAt' => done ? WCF_AppApi.iso(h.Checked_In_At__c) : null,
            'checkedOutAt' => done ? WCF_AppApi.iso(h.Checked_Out_At__c) : null,
            'hours' => done ? h.GW_Volunteers__Hours_Worked__c : null,
            'method' => done ? h.Check_In_Method__c : null, 'own' => WCF_AppSafety.isOwn(p)
        };
    }

    // =========================== writing at the event ===========================

    static Answer write(String r, Map<String, Object> body) {
        Campaign c = findEvent(body.get('eventId'));
        if (c == null) return fail(404, 'not_found');
        Date d0 = todayEt();
        if (r == 'hoursall') {
            Decimal each = toHours(body.get('hours'));
            if (each == null || each > MAX_SHIFT) return fail(400, 'bad_hours');
            List<GW_Volunteers__Volunteer_Hours__c> up = new List<GW_Volunteers__Volunteer_Hours__c>();
            for (GW_Volunteers__Volunteer_Hours__c x : hoursOn(c.Id, null).values())
                if (isHere(x) && x.GW_Volunteers__Hours_Worked__c == null && !WCF_AppSafety.isOwn(x.GW_Volunteers__Contact__c))
                    up.add(new GW_Volunteers__Volunteer_Hours__c(Id = x.Id, GW_Volunteers__Hours_Worked__c = each, GW_Volunteers__Status__c = DONE));
            if (!up.isEmpty()) Database.update(up, AccessLevel.USER_MODE);
            Map<String, Object> out = detail(c, null);
            out.put('updated', up.size());
            return new Answer(200, out);
        }
        if (r == 'walkin') return walkIn(c, d0, body);

        Contact who = findContact(body.get('contactId'));
        if (who == null) return fail(404, 'not_found');
        if (WCF_AppSafety.isOwn(who.Id)) return fail(403, 'own_record');
        GW_Volunteers__Volunteer_Hours__c h = hoursOn(c.Id, new Set<Id>{ who.Id }).get(who.Id);
        Boolean came = isHere(h);

        if (r == 'checkin') {
            String method = body.get('method') instanceof String ? (String) body.get('method') : null;
            if (method == null || !METHODS.contains(method)) return fail(400, 'bad_method');
            if (!openNow(c, d0)) return fail(400, 'not_open');
            if (!came) checkIn(c, who.Id, h, method, d0);
        } else if (r == 'undo') {
            if (!came || h.Checked_In_At__c == null || h.Checked_In_At__c < System.now().addHours(-12)) return fail(400, 'cannot_undo');
            // Made by the check-in: take it away. A sign-up V4S already had: put it back as it was.
            if (h.CreatedDate >= h.Checked_In_At__c.addMinutes(-1)) Database.delete(h, AccessLevel.USER_MODE);
            else Database.update(new GW_Volunteers__Volunteer_Hours__c(Id = h.Id, GW_Volunteers__Status__c = SIGNED,
                Checked_In_At__c = null, Checked_Out_At__c = null, Check_In_Method__c = null, GW_Volunteers__Hours_Worked__c = null), AccessLevel.USER_MODE);
            setMember(c.Id, who.Id, SIGNED, false);
        } else if (r == 'checkout') {
            if (!came || h.Checked_In_At__c == null) return fail(400, 'not_checked_in');
            if (h.Checked_Out_At__c == null) {
                DateTime t = System.now();
                Database.update(new GW_Volunteers__Volunteer_Hours__c(Id = h.Id, Checked_Out_At__c = t, GW_Volunteers__Status__c = DONE,
                    GW_Volunteers__Hours_Worked__c = h.GW_Volunteers__Hours_Worked__c != null ? h.GW_Volunteers__Hours_Worked__c : quarterHours(h.Checked_In_At__c, t)),
                    AccessLevel.USER_MODE);
            }
        } else if (r == 'hours') {
            Decimal x = toHours(body.get('hours'));
            if (x == null) return fail(400, 'bad_hours');
            if (!came) return fail(400, 'not_checked_in');
            Database.update(new GW_Volunteers__Volunteer_Hours__c(Id = h.Id, GW_Volunteers__Hours_Worked__c = x, GW_Volunteers__Status__c = DONE), AccessLevel.USER_MODE);
        }
        return new Answer(200, detail(c, who.Id));
    }

    static void checkIn(Campaign c, Id p, GW_Volunteers__Volunteer_Hours__c have, String method, Date d0) {
        DateTime t = System.now();
        if (have != null) {
            // A V4S sign-up (Confirmed, Web Sign Up, Prospect): that record becomes the check-in. It turns Completed once it has
            // hours (V4S refuses Completed without them), so until then a check-in is Confirmed with Checked_In_At__c set.
            Database.update(new GW_Volunteers__Volunteer_Hours__c(Id = have.Id, GW_Volunteers__Status__c = SIGNED, Checked_In_At__c = t,
                Check_In_Method__c = method, GW_Volunteers__Start_Date__c = d0), AccessLevel.USER_MODE);
        } else {
            GW_Volunteers__Volunteer_Job__c job = jobFor(c, true);
            GW_Volunteers__Volunteer_Shift__c shift = shiftOn(job.Id, d0);
            Database.insert(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = p, GW_Volunteers__Volunteer_Job__c = job.Id,
                GW_Volunteers__Volunteer_Shift__c = shift == null ? null : shift.Id, GW_Volunteers__Start_Date__c = d0,
                GW_Volunteers__Status__c = SIGNED, GW_Volunteers__Number_of_Volunteers__c = 1,
                Checked_In_At__c = t, Check_In_Method__c = method), AccessLevel.USER_MODE);
        }
        setMember(c.Id, p, DONE, true);
    }

    /** The person's sign-up on the event: its status set, or (for a walk-in) added. Leaves it if the campaign has no such status. */
    static void setMember(Id campaignId, Id p, String status, Boolean add) {
        List<CampaignMemberStatus> sts = [SELECT Label FROM CampaignMemberStatus WHERE CampaignId = :campaignId AND Label = :status WITH USER_MODE LIMIT 1];
        List<CampaignMember> ms = [SELECT Id, Status FROM CampaignMember WHERE CampaignId = :campaignId AND ContactId = :p WITH USER_MODE LIMIT 1];
        if (!ms.isEmpty()) {
            if (!sts.isEmpty() && ms[0].Status != status) Database.update(new CampaignMember(Id = ms[0].Id, Status = status), AccessLevel.USER_MODE);
        } else if (add) {
            CampaignMember m = new CampaignMember(CampaignId = campaignId, ContactId = p);
            if (!sts.isEmpty()) m.Status = status;
            Database.insert(m, AccessLevel.USER_MODE);
        }
    }

    /**
     * Whose mobile this number is. Salesforce keeps a number the way it was typed, "(561) 555-0199" or "561-555-0199", and the
     * page sends its digits: so the search index looks for it as well, and the digits are compared here. A home or work
     * number never counts. Without this, someone WCF already has got a second record when they gave only their mobile.
     */
    static List<Contact> withMobile(String phone) {
        Map<Id, Contact> out = new Map<Id, Contact>([SELECT Id, LastName FROM Contact WHERE MobilePhone = :phone WITH USER_MODE LIMIT 5]);
        List<List<SObject>> hits;
        try {
            hits = [FIND :phone IN PHONE FIELDS RETURNING Contact(Id ORDER BY LastName, FirstName LIMIT 50) WITH USER_MODE];
        } catch (System.SearchException e) { return out.values(); }
        Set<Id> ids = new Set<Id>();
        for (SObject h : hits[0]) ids.add(h.Id);
        if (!ids.isEmpty()) for (Contact x : [SELECT Id, LastName, MobilePhone FROM Contact WHERE Id IN :ids WITH USER_MODE LIMIT 50])
            if (sameNumber(x.MobilePhone, phone)) out.put(x.Id, x);
        return out.values();
    }

    /** A number as Salesforce keeps it against the digits the page sent: the country's 1 before a 10-digit number is left off. */
    @TestVisible static Boolean sameNumber(String kept, String digits) {
        if (kept == null) return false;
        String d = kept.replaceAll('[^0-9]', '');
        if (d.length() == 11 && d.startsWith('1')) d = d.substring(1);
        return d == digits;
    }

    /** Someone who didn't sign up. An existing Contact is used only when the email (or mobile) AND last name match exactly one. */
    static Answer walkIn(Campaign c, Date d0, Map<String, Object> body) {
        if (!openNow(c, d0)) return fail(400, 'not_open');
        String first = clean(body.get('firstName'), 40), last = clean(body.get('lastName'), 80);
        String email = clean(body.get('email'), 80), phone = clean(body.get('phone'), 20);
        if (first == null || last == null) return fail(400, 'bad_name');
        if (email != null) {
            email = email.toLowerCase();
            if (!Pattern.matches('[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}', email)) return fail(400, 'bad_email');
        }
        if (phone != null && !Pattern.matches('[0-9]{10,15}', phone)) return fail(400, 'bad_phone');
        if (email == null && phone == null) return fail(400, 'need_contact');

        List<Contact> same = email != null
            ? [SELECT Id, LastName FROM Contact WHERE Email = :email WITH USER_MODE LIMIT 5]
            : withMobile(phone);
        List<Contact> named = new List<Contact>();
        for (Contact x : same) if (x.LastName != null && x.LastName.equalsIgnoreCase(last)) named.add(x);
        Id p;
        if (named.size() == 1) p = named[0].Id;
        else if (!same.isEmpty()) return fail(400, 'ambiguous');   // someone else uses that address: staff search instead
        else {
            Contact n = new Contact(FirstName = first, LastName = last, Email = email, MobilePhone = phone);
            Database.insert(n, AccessLevel.USER_MODE);
            p = n.Id;
        }
        if (WCF_AppSafety.isOwn(p)) return fail(403, 'own_record');
        GW_Volunteers__Volunteer_Hours__c h = hoursOn(c.Id, new Set<Id>{ p }).get(p);
        if (!isHere(h)) checkIn(c, p, h, 'Walk-in', d0);
        return new Answer(200, detail(c, p));
    }

    // =========================== adding someone, outside an event ===========================

    /** Who may add a volunteer or donor: the community relations track and admins (Seth, Jan 2 2027). */
    static Boolean adds() { return WCF_AppTracks.held().contains(WCF_AppTracks.COMMUNITY) || WCF_Admins.me(); }

    static final Integer MAX_SEEN = 60, MAX_NAMED = 5;

    /**
     * A new Contact for a volunteer or donor. Anyone WCF may already have (the email in any of the four email fields, the mobile, or the same
     * full name) comes back instead, and nobody is added. "not" holds the ones staff looked at and said are someone else. So when an answer is
     * lost after the save, pressing again shows the record just made, never a second one.
     */
    static Answer addPerson(Map<String, Object> body) {
        if (!adds()) return fail(403, 'forbidden');
        String first = clean(body.get('firstName'), 40), last = clean(body.get('lastName'), 80), phone = clean(body.get('phone'), 20);
        String email = WCF_MemberSignup.emailOf(body.get('email'));
        if (first == null || last == null) return fail(400, 'bad_name');
        if (body.get('email') != null && email == null) return fail(400, 'bad_email');
        if (body.get('phone') != null && (phone == null || !Pattern.matches('[0-9]{10,15}', phone))) return fail(400, 'bad_phone');
        if (email == null && phone == null) return fail(400, 'need_contact');
        Object raw = body.get('not');
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > MAX_SEEN) return fail(400, 'bad_request');
        Set<Id> seen = new Set<Id>();
        for (Object o : (List<Object>) raw) {
            Id i = toId(o, Contact.SObjectType);
            if (i == null) return fail(400, 'bad_request');
            seen.add(i);
        }

        Map<Id, String> why = new Map<Id, String>();
        if (email != null) for (Contact x : WCF_MemberSignup.withAddress(email)) why.put(x.Id, 'email');
        if (phone != null) for (Contact x : withMobile(phone)) if (!why.containsKey(x.Id)) why.put(x.Id, 'phone');
        // A name is only a hint, so it is asked about once.
        if (seen.isEmpty()) for (Contact x : [SELECT Id FROM Contact WHERE FirstName = :first AND LastName = :last WITH USER_MODE ORDER BY LastModifiedDate DESC LIMIT :MAX_NAMED])
            if (!why.containsKey(x.Id)) why.put(x.Id, 'name');
        why.keySet().removeAll(seen);
        if (!why.isEmpty()) {
            Set<Id> ids = why.keySet();
            Map<Id, Contact> open = new Map<Id, Contact>([SELECT Id, Name FROM Contact WHERE Id IN :ids WITH USER_MODE]);
            List<Object> same = new List<Object>();
            // Without a name when this person's own Salesforce access doesn't reach the record.
            for (Id i : ids) same.add(new Map<String, Object>{ 'id' => i, 'name' => open.containsKey(i) ? open.get(i).Name : null, 'by' => why.get(i) });
            return new Answer(200, new Map<String, Object>{ 'same' => same });
        }

        Contact n = new Contact(FirstName = first, LastName = last, Email = email, MobilePhone = phone);
        if (body.get('volunteer') == true) n.GW_Volunteers__Volunteer_Status__c = 'Active';
        Database.DMLOptions o = new Database.DMLOptions();
        o.DuplicateRuleHeader.allowSave = true;   // the look-alikes were shown above
        o.optAllOrNone = true;
        Database.insert(n, o, AccessLevel.USER_MODE);
        return new Answer(200, new Map<String, Object>{ 'added' => n.Id });
    }

    // =========================== hours added afterwards ===========================

    static Answer logHours(Map<String, Object> body) {
        Campaign c = findEvent(body.get('eventId'));
        if (c == null) return fail(404, 'not_found');
        Contact who = findContact(body.get('contactId'));
        if (who == null) return fail(404, 'not_found');
        if (WCF_AppSafety.isOwn(who.Id)) return fail(403, 'own_record');
        Decimal h = toHours(body.get('hours'));
        if (h == null) return fail(400, 'bad_hours');
        Date d0 = todayEt(), onDay = toDay(body.get('day'));
        if (onDay == null || onDay > d0 || onDay < d0.addDays(-LOG_BACK_DAYS)) return fail(400, 'bad_day');
        GW_Volunteers__Volunteer_Job__c job = jobFor(c, true);
        GW_Volunteers__Volunteer_Shift__c shift = shiftOn(job.Id, onDay);
        Database.insert(new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = who.Id, GW_Volunteers__Volunteer_Job__c = job.Id,
            GW_Volunteers__Volunteer_Shift__c = shift == null ? null : shift.Id, GW_Volunteers__Start_Date__c = onDay,
            GW_Volunteers__Status__c = DONE, GW_Volunteers__Number_of_Volunteers__c = 1, GW_Volunteers__Hours_Worked__c = h,
            Check_In_Method__c = ENTERED), AccessLevel.USER_MODE);
        setMember(c.Id, who.Id, DONE, true);
        return new Answer(200, hoursLog());
    }

    @TestVisible static Map<String, Object> hoursLog() {
        Date d0 = todayEt(), since = d0.addDays(-LOG_DAYS), yearAgo = d0.addDays(-365), monthAgo = d0.addDays(-30);
        List<Object> rows = new List<Object>();
        // Hours at an invite-only event are in no list in the app. The totals below still count them: they name no event.
        for (GW_Volunteers__Volunteer_Hours__c h : (List<GW_Volunteers__Volunteer_Hours__c>) Database.queryWithBinds(HOUR_FIELDS
                + 'WHERE (GW_Volunteers__Status__c = :DONE OR Checked_In_At__c != null) AND GW_Volunteers__Start_Date__c >= :since '
                + 'AND (GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Listing__c = null '
                + 'OR GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.App_Listing__c != :secret) '
                + 'ORDER BY GW_Volunteers__Start_Date__c DESC, CreatedDate DESC LIMIT 500',
                new Map<String, Object>{ 'DONE' => DONE, 'since' => since, 'secret' => PRIVATE_EVENT }, AccessLevel.USER_MODE)) {
            rows.add(new Map<String, Object>{
                'id' => h.Id, 'personId' => h.GW_Volunteers__Contact__c,
                'name' => h.GW_Volunteers__Contact__r == null ? null : h.GW_Volunteers__Contact__r.Name,
                // Work outside an event is on no event: it goes by the kind of work.
                'eventId' => h.Work_Kind__c != null || h.GW_Volunteers__Volunteer_Job__r == null ? null : h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c,
                'event' => h.Work_Kind__c != null ? h.Work_Kind__c : h.GW_Volunteers__Volunteer_Job__r == null || h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r == null
                    ? null : h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name,
                'day' => ymd(h.GW_Volunteers__Start_Date__c), 'hours' => h.GW_Volunteers__Hours_Worked__c, 'method' => h.Check_In_Method__c
            });
        }
        Decimal year = 0, month = 0;
        Integer toFill = 0;
        Map<Id, Decimal> byPerson = new Map<Id, Decimal>();
        Map<Id, String> names = new Map<Id, String>();
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Contact__c, GW_Volunteers__Contact__r.Name, GW_Volunteers__Start_Date__c,
                GW_Volunteers__Hours_Worked__c FROM GW_Volunteers__Volunteer_Hours__c
                WHERE (GW_Volunteers__Status__c = :DONE OR Checked_In_At__c != null) AND GW_Volunteers__Start_Date__c >= :yearAgo AND GW_Volunteers__Start_Date__c <= :d0 WITH USER_MODE LIMIT 20000]) {
            Id p = h.GW_Volunteers__Contact__c;
            Decimal x = h.GW_Volunteers__Hours_Worked__c;
            if (!byPerson.containsKey(p)) byPerson.put(p, 0.0);
            if (h.GW_Volunteers__Contact__r != null) names.put(p, h.GW_Volunteers__Contact__r.Name);
            if (x == null) { toFill++; continue; }
            year += x;
            if (h.GW_Volunteers__Start_Date__c >= monthAgo) month += x;
            byPerson.put(p, byPerson.get(p) + x);
        }
        List<TopRow> tops = new List<TopRow>();
        for (Id p : byPerson.keySet()) if (byPerson.get(p) > 0) tops.add(new TopRow(p, names.get(p), byPerson.get(p)));
        tops.sort();
        List<Object> top = new List<Object>();
        for (Integer i = 0; i < tops.size() && i < 10; i++)
            top.add(new Map<String, Object>{ 'personId' => tops[i].p, 'name' => tops[i].name, 'hours' => tops[i].hours });

        // Events hours can be added to: any volunteer event from the last year, and open-ended ones (no date).
        Id rt = rtId();
        List<Object> evs = new List<Object>();
        if (rt != null) {
            for (Campaign c : [SELECT Id, Name, StartDate FROM Campaign WHERE RecordTypeId = :rt
                    AND ((StartDate >= :yearAgo AND StartDate <= :d0) OR (StartDate = null AND IsActive = true))
                    AND (App_Listing__c = null OR App_Listing__c != :PRIVATE_EVENT)
                    WITH USER_MODE ORDER BY StartDate DESC NULLS FIRST, Name LIMIT 100])
                evs.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'start' => ymd(c.StartDate) });
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(d0),
            'totals' => new Map<String, Object>{ 'hoursYear' => year, 'hoursMonth' => month, 'volunteersYear' => byPerson.size(), 'hoursToFill' => toFill },
            'top' => top, 'rows' => rows, 'events' => evs
        };
    }

    public class TopRow implements Comparable {
        public Id p;
        public String name;
        public Decimal hours;
        public TopRow(Id p, String name, Decimal hours) { this.p = p; this.name = name; this.hours = hours; }
        public Integer compareTo(Object o) {
            TopRow t = (TopRow) o;
            if (hours != t.hours) return hours > t.hours ? -1 : 1;
            return nz(name).compareTo(nz(t.name));
        }
    }

    // =========================== finding volunteers by skill ===========================

    static final String INACTIVE = 'Inactive';
    static final String VOLUNTEER = 'SELECT Id, Name, FirstName, LastName, GW_Volunteers__Volunteer_Skills__c, Volunteer_Skill_Groups__c, '
        + 'GW_Volunteers__Volunteer_Availability__c, GW_Volunteers__Volunteer_Status__c, GW_Volunteers__Volunteer_Hours__c, '
        + 'GW_Volunteers__Last_Volunteer_Date__c FROM Contact ';

    /** Active volunteers this user can see: skills or interests on file, marked Active, or with hours given. */
    static List<Contact> roster() {
        return Database.query(VOLUNTEER + 'WHERE (GW_Volunteers__Volunteer_Skills__c != null OR Volunteer_Area_of_Interest__c != null '
            + 'OR GW_Volunteers__Volunteer_Status__c = \'Active\' OR GW_Volunteers__Volunteer_Hours__c > 0) '
            + 'AND GW_Volunteers__Volunteer_Status__c != :INACTIVE ORDER BY LastName, FirstName LIMIT :MAX_ROSTER', AccessLevel.USER_MODE);
    }

    /**
     * Volunteers with the skills or groups asked for, best match first. `place`: also say roughly where each one is, and
     * send everyone found (the app's server turns the place into a wide area, filters by it and then cuts the list).
     */
    static Map<String, Object> volunteers(List<String> skills, List<String> groups, List<String> avail, Boolean place) {
        List<Contact> everyone = roster();
        List<Match> found = matches(everyone, skills, groups, avail);
        Map<Id, Map<String, Object>> at = place ? placesOf(everyone) : null;
        List<Object> people = new List<Object>();
        for (Integer i = 0; i < found.size() && (place || i < MAX_SHOWN); i++) {
            Map<String, Object> row = found[i].toMap();
            if (place) row.put('place', at.get(found[i].c.Id));
            people.add(row);
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'total' => everyone.size(), 'shown' => people.size(),
            'more' => found.size() > people.size(), 'people' => people, 'options' => options() };
    }

    /** Those with any of the skills or groups asked for (or everyone), who are free then or haven't said. Best match first. */
    static List<Match> matches(List<Contact> cs, List<String> skills, List<String> groups, List<String> avail) {
        Set<String> wantS = new Set<String>(skills), wantG = new Set<String>(groups), wantA = new Set<String>(avail);
        Boolean filtered = !wantS.isEmpty() || !wantG.isEmpty();
        List<Match> found = new List<Match>();
        for (Contact c : cs) {
            List<String> s = split(c.GW_Volunteers__Volunteer_Skills__c), g = split(c.Volunteer_Skill_Groups__c), a = split(c.GW_Volunteers__Volunteer_Availability__c);
            Integer hitS = 0, hitG = 0;
            for (String x : s) if (wantS.contains(x)) hitS++;
            for (String x : g) if (wantG.contains(x)) hitG++;
            if (filtered && hitS + hitG == 0) continue;
            if (!wantA.isEmpty() && !a.isEmpty()) {
                Boolean free = false;
                for (String x : a) if (wantA.contains(x)) free = true;
                if (!free) continue;
            }
            found.add(new Match(c, s, g, a, hitS, hitG));
        }
        found.sort();
        return found;
    }

    /**
     * Who should I ask? Active volunteers and everyone who signed up for an event in the last two years (WCF_AppEventSignups),
     * in one list. Someone marked Inactive is found by name only. Nobody sees whether there is a note about themselves.
     */
    static Map<String, Object> people(Map<String, Object> body) {
        String q = clean(body.get('q'), 60), type = clean(body.get('type'), 80);
        if (type != null && !WCF_AppEventSignups.kinds().contains(type)) type = null;
        String named = WCF_AppEventSignups.named(q);
        Set<Id> asked = type == null ? null : WCF_AppEventSignups.askedFor(type);
        Map<Id, WCF_AppEventSignups.Volunteer> events = WCF_AppEventSignups.onEvents(named, asked);

        List<Contact> all = roster();
        Boolean more = all.size() >= MAX_ROSTER;
        Set<Id> fits = null;
        if (named != null) {
            // Asked of Salesforce, so a name is matched the same way here as on every other search.
            Set<Id> ids = new Map<Id, Contact>(all).keySet();
            fits = new Map<Id, Contact>([SELECT Id FROM Contact WHERE Id IN :ids AND (Name LIKE :named OR LastName LIKE :named) WITH USER_MODE]).keySet();
        }
        List<Contact> cs = new List<Contact>();
        Set<Id> listed = new Set<Id>();
        for (Contact c : all) {
            listed.add(c.Id);
            if ((fits == null || fits.contains(c.Id)) && (asked == null || asked.contains(c.Id))) cs.add(c);
        }
        // On an event's list or in a note, but not a volunteer Salesforce knows by skills or hours; and, by name, the inactive.
        Set<Id> others = new Set<Id>(events.keySet());
        if (asked != null) others.addAll(asked);
        others.removeAll(listed);
        for (Contact c : (List<Contact>) Database.query(VOLUNTEER + 'WHERE '
                + (named == null ? 'Id IN :others AND GW_Volunteers__Volunteer_Status__c != :INACTIVE '
                    : '(Id IN :others OR GW_Volunteers__Volunteer_Status__c = :INACTIVE) AND (Name LIKE :named OR LastName LIKE :named) ')
                + 'ORDER BY LastName, FirstName LIMIT :MAX_ROSTER', AccessLevel.USER_MODE))
            if (asked == null || asked.contains(c.Id)) cs.add(c);

        List<Match> found = matches(cs, strings(body.get('skills')), strings(body.get('groups')), strings(body.get('availability')));
        Map<Id, WCF_AppEventSignups.Facts> notes = WCF_AppEventSignups.factsFor(new Map<Id, Contact>(cs).keySet());
        Map<Id, Map<String, Object>> at = placesOf(cs);
        List<Object> great = new List<Object>(), rest = new List<Object>();
        for (Match m : found) {
            Boolean own = WCF_AppSafety.isOwn(m.c.Id);
            if (own && type != null) continue; // it would say there is a note about them
            Map<String, Object> row = m.toMap();
            WCF_AppEventSignups.Facts f = own ? null : notes.get(m.c.Id);
            WCF_AppEventSignups.Volunteer v = events.get(m.c.Id);
            row.putAll(WCF_AppEventSignups.noteFacts(f));
            row.putAll(new Map<String, Object>{ 'own' => own, 'place' => at.get(m.c.Id), 'events' => v == null ? 0 : v.events,
                'came' => v == null ? 0 : v.came, 'lastEvent' => v == null ? null : v.last, 'lastEventDay' => v == null ? null : ymd(v.lastDay) });
            // Asked for by kind of event: the ones with a great job come first, each part in the usual order.
            if (type != null && f != null && f.great > 0) great.add(row); else rest.add(row);
        }
        great.addAll(rest);
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'total' => cs.size(), 'shown' => great.size(), 'more' => more,
            'people' => great, 'options' => options(), 'types' => WCF_AppEventSignups.kinds() };
    }

    static List<String> strings(Object raw) {
        List<String> out = new List<String>();
        if (raw instanceof List<Object>) for (Object x : (List<Object>) raw) if (x instanceof String && out.size() < 40) out.add((String) x);
        return out;
    }

    /** For the skills map: one row per active volunteer, with skills and rough place only. No name and no Id. */
    static Map<String, Object> skillMap() {
        List<Contact> everyone = roster();
        Map<Id, Map<String, Object>> at = placesOf(everyone);
        List<Object> rows = new List<Object>();
        for (Contact c : everyone) rows.add(new Map<String, Object>{
            'skills' => split(c.GW_Volunteers__Volunteer_Skills__c), 'groups' => split(c.Volunteer_Skill_Groups__c), 'place' => at.get(c.Id)
        });
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'rows' => rows, 'more' => everyone.size() >= MAX_ROSTER, 'options' => options() };
    }

    static final Set<String> US = new Set<String>{ 'US', 'USA', 'U.S.', 'U.S.A.', 'UNITED STATES', 'UNITED STATES OF AMERICA' };

    /**
     * Roughly where each of these volunteers is: {zip, state} from a mailing address, else {ac} from a phone number, else
     * empty. Volunteer staff needn't have access to address fields for this, so they are read in system mode, but only for
     * Contacts the user can already see ("with sharing", and `cs` came from a USER_MODE query), and they are cut down
     * here: no street, city or phone number leaves this method.
     */
    static Map<Id, Map<String, Object>> placesOf(List<Contact> cs) {
        Set<Id> ids = new Map<Id, Contact>(cs).keySet();
        Map<Id, Map<String, Object>> out = new Map<Id, Map<String, Object>>();
        for (Contact c : [SELECT Id, MailingState, MailingPostalCode, MailingCountry, MobilePhone, HomePhone, Phone
                FROM Contact WHERE Id IN :ids WITH SYSTEM_MODE])
            out.put(c.Id, placeOf(c));
        return out;
    }

    @TestVisible static Map<String, Object> placeOf(Contact c) {
        String country = c.MailingCountry == null ? '' : c.MailingCountry.trim().toUpperCase();
        if (country != '' && !US.contains(country)) return new Map<String, Object>{ 'abroad' => true };
        Map<String, Object> out = new Map<String, Object>();
        Matcher zip = Pattern.compile('^\\s*(\\d{5})(-?\\d{4})?\\s*$').matcher(c.MailingPostalCode == null ? '' : c.MailingPostalCode);
        if (zip.matches()) out.put('zip', zip.group(1));
        if (String.isNotBlank(c.MailingState)) out.put('state', c.MailingState.trim().left(40));
        for (String p : new List<String>{ c.MobilePhone, c.HomePhone, c.Phone }) {
            String ac = areaCode(p);
            if (ac != null) { out.put('ac', ac); break; }
        }
        return out;
    }

    /** The 3-digit area code of a U.S. phone number, however it is typed; null for anything else. */
    @TestVisible static String areaCode(String phone) {
        if (phone == null) return null;
        String d = phone.replaceAll('[^0-9]', '');
        if (d.length() == 11 && d.startsWith('1')) d = d.substring(1);
        return Pattern.matches('[2-9]\\d{2}[2-9]\\d{6}', d) ? d.left(3) : null;
    }

    public class Match implements Comparable {
        public Contact c;
        public List<String> s, g, a;
        public Integer hitS, hitG;
        public Match(Contact c, List<String> s, List<String> g, List<String> a, Integer hitS, Integer hitG) {
            this.c = c; this.s = s; this.g = g; this.a = a; this.hitS = hitS; this.hitG = hitG;
        }
        public Decimal hrs() { return c.GW_Volunteers__Volunteer_Hours__c == null ? 0.0 : c.GW_Volunteers__Volunteer_Hours__c; }
        public Integer compareTo(Object o) {
            Match m = (Match) o;
            if (hitS != m.hitS) return hitS > m.hitS ? -1 : 1;
            if (hitG != m.hitG) return hitG > m.hitG ? -1 : 1;
            if (hrs() != m.hrs()) return hrs() > m.hrs() ? -1 : 1;
            Integer byName = (nz(c.LastName) + ' ' + nz(c.FirstName)).toLowerCase().compareTo((nz(m.c.LastName) + ' ' + nz(m.c.FirstName)).toLowerCase());
            return byName != 0 ? byName : String.valueOf(c.Id).compareTo(String.valueOf(m.c.Id));
        }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'skills' => s, 'groups' => g, 'availability' => a,
                'status' => c.GW_Volunteers__Volunteer_Status__c, 'hours' => hrs(),
                'lastDay' => ymd(c.GW_Volunteers__Last_Volunteer_Date__c), 'matched' => hitS, 'matchedGroups' => hitG
            };
        }
    }

    /** What can be asked for: every active skill (with its group), the groups, and the availability choices. */
    static Map<String, Object> options() {
        List<Object> skills = new List<Object>();
        for (Schema.PicklistEntry e : Schema.SObjectType.Contact.fields.GW_Volunteers__Volunteer_Skills__c.getPicklistValues())
            if (e.isActive()) skills.add(new Map<String, Object>{ 'skill' => e.getValue(), 'group' => WCF_VolunteerSkills.groupOf(e.getValue()) });
        List<String> avail = new List<String>();
        for (Schema.PicklistEntry e : Schema.SObjectType.Contact.fields.GW_Volunteers__Volunteer_Availability__c.getPicklistValues())
            if (e.isActive()) avail.add(e.getValue());
        return new Map<String, Object>{ 'skills' => skills, 'groups' => WCF_VolunteerSkills.GROUPS, 'availability' => avail };
    }

    // =========================== V4S plumbing ===========================

    /** The event's Volunteer Job: the oldest active one, or a new "Event volunteers" job when asked to make one. */
    static GW_Volunteers__Volunteer_Job__c jobFor(Campaign c, Boolean create) {
        List<GW_Volunteers__Volunteer_Job__c> js = [SELECT Id, GW_Volunteers__Skills_Needed__c FROM GW_Volunteers__Volunteer_Job__c
            WHERE GW_Volunteers__Campaign__c = :c.Id AND GW_Volunteers__Inactive__c = false WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 1];
        if (!js.isEmpty()) return js[0];
        if (!create) return null;
        GW_Volunteers__Volunteer_Job__c j = new GW_Volunteers__Volunteer_Job__c(Name = DEFAULT_JOB, GW_Volunteers__Campaign__c = c.Id);
        Database.insert(j, AccessLevel.USER_MODE);
        return j;
    }

    /** The job's first shift that starts on this day (Eastern), if it has one. */
    static GW_Volunteers__Volunteer_Shift__c shiftOn(Id jobId, Date d) {
        DateTime a = DateTime.newInstanceGmt(d.year(), d.month(), d.day()).addHours(-14), b = a.addHours(48);
        for (GW_Volunteers__Volunteer_Shift__c s : [SELECT Id, GW_Volunteers__Duration__c, GW_Volunteers__Start_Date_Time__c
                FROM GW_Volunteers__Volunteer_Shift__c WHERE GW_Volunteers__Volunteer_Job__c = :jobId
                AND GW_Volunteers__Start_Date_Time__c >= :a AND GW_Volunteers__Start_Date_Time__c < :b
                WITH USER_MODE ORDER BY GW_Volunteers__Start_Date_Time__c ASC LIMIT 20])
            if (Date.valueOf(s.GW_Volunteers__Start_Date_Time__c.format('yyyy-MM-dd', TZ)) == d) return s;
        return null;
    }

    static Contact findContact(Object raw) {
        Id p = toId(raw, Contact.SObjectType);
        if (p == null) return null;
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :p WITH USER_MODE LIMIT 1];
        return cs.isEmpty() ? null : cs[0];
    }

    /** Time between check-in and check-out, to the nearest quarter hour: at least 0.25, at most 16. */
    @TestVisible static Decimal quarterHours(DateTime a, DateTime b) {
        Long mins = (b.getTime() - a.getTime()) / 60000;
        Integer quarters = Math.max(1, Math.round(mins / 15.0));
        Decimal h = quarters * 0.25;
        return h > MAX_SHIFT ? MAX_SHIFT : h;
    }

    /** Hours as staff enter them: 0.25 to 24, in quarter hours. */
    public static Decimal toHours(Object o) {
        if (!(o instanceof Decimal) && !(o instanceof Integer) && !(o instanceof Long) && !(o instanceof Double)) return null;
        Decimal h;
        try { h = Decimal.valueOf(String.valueOf(o)); } catch (Exception e) { return null; }
        if (h < 0.25 || h > MAX_HOURS) return null;
        Decimal q = h * 4;
        if (q.setScale(0, RoundingMode.DOWN) != q) return null;
        return h.setScale(2);
    }

    public static Date toDay(Object o) {
        if (!(o instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) o)) return null;
        try {
            Date d = Date.valueOf((String) o);
            return String.valueOf(d) == (String) o ? d : null;
        } catch (Exception e) { return null; }
    }

    public static String clean(Object o, Integer max) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).replaceAll('[\\x00-\\x1F\\x7F]', ' ').normalizeSpace();
        return String.isBlank(s) || s.length() > max ? null : s;
    }

    static List<String> param(RestRequest req, String name) {
        String v = req.params.get(name);
        List<String> out = new List<String>();
        if (String.isBlank(v)) return out;
        for (String x : v.split(';')) if (String.isNotBlank(x) && x.length() <= 80 && out.size() < 40) out.add(x.trim());
        return out;
    }

    static List<String> split(String multi) {
        List<String> out = new List<String>();
        if (String.isBlank(multi)) return out;
        for (String x : multi.split(';')) if (String.isNotBlank(x)) out.add(x.trim());
        return out;
    }

    static String nz(String s) { return s == null ? '' : s; }
    public static Date todayEt() { return Date.valueOf(System.now().format('yyyy-MM-dd', TZ)); }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }

    static String route(String uri) {
        if (uri == null) return '';
        return uri.substringBefore('?').substringAfter('/wcfevents/v1/').removeEnd('/').toLowerCase();
    }

    static Id toId(Object o, Schema.SObjectType t) {
        if (!(o instanceof String)) return null;
        String s = (String) o;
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
