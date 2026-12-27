/**
 * WCF_AppEventSignups: who signed up for which WCF events, and staff notes on how it went (Seth, Dec 23 2026: "a back
 * office tracker for who signed up for which events. And we should be able to add notes to their accounts from those
 * events"). The WCF web app's "Event sign-ups" page. Always as the signed-in staff member ("with sharing", USER_MODE).
 * Needs the WCF_Volunteer_Staff permission set: nothing else gives access to the notes or the agreements.
 *
 *   GET  /services/apexrest/wcfeventsignups/v1/events                  every event from the last year on, with its counts
 *   GET  /services/apexrest/wcfeventsignups/v1/event?id=<Campaign Id>  one event and everyone on its list
 *   GET  /services/apexrest/wcfeventsignups/v1/person?id=<Contact Id>  one person's events, agreement and notes
 *   POST /services/apexrest/wcfeventsignups/v1/people  {"q":null|"...","type":null|"..."}  people who signed up in the last two years, by
 *                                                      name and by the kind of event to ask them for first (a POST keeps names out of URLs).
 *                                                      The app now asks WCF_AppEvents' people instead; this can go once no live site uses it
 *   POST /services/apexrest/wcfeventsignups/v1/note    {"contactId","eventId":null|Id,"rating":null|"...","types":[...],"text":null|"..."}
 *   POST /services/apexrest/wcfeventsignups/v1/remove  {"noteId"}      takes a note off the app; Salesforce keeps it, marked Removed
 *
 * Events are the campaigns the app calls events (WCF_MemberEvents.KINDS) that have a date, in the app or not. One marked
 * Private (App_Listing__c), such as an invite-only event, is never here: not in a list, a count or a person's history.
 *
 * Nobody sees or writes notes about themselves (WCF_AppSafety.isOwn). The person never sees a note in the app. No email,
 * phone, program or health detail leaves this class. Contract mirrored in the app's worker/event-signups.ts.
 */
@RestResource(urlMapping='/wcfeventsignups/v1/*')
global with sharing class WCF_AppEventSignups {
    static final String PRIVATE_EVENT = 'Private';
    static final Integer PAST_DAYS = 365, PEOPLE_DAYS = 730, MAX_EVENTS = 200, MAX_ON_EVENT = 1000, MAX_PEOPLE = 200, MAX_NOTES = 100, TEXT_MAX = 1000;
    /** Campaign Member statuses that mean they came. Checking someone in sets Completed (WCF_AppEvents). */
    static final Set<String> CAME = new Set<String>{ 'Completed', 'Attended' };
    public static final String LISTED_EVENT = 'RecordType.DeveloperName IN :types AND StartDate != null AND (App_Listing__c = null OR App_Listing__c != :PRIVATE_EVENT) ';
    static final String ON_LISTED_EVENT = 'Campaign.RecordType.DeveloperName IN :types AND Campaign.StartDate != null '
        + 'AND (Campaign.App_Listing__c = null OR Campaign.App_Listing__c != :PRIVATE_EVENT) ';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Map<String, Object> a;
            if (r == 'events') a = events();
            else if (r == 'event') a = event(toId(req.params.get('id'), Campaign.SObjectType));
            else if (r == 'person') {
                Id cid = toId(req.params.get('id'), Contact.SObjectType);
                if (cid != null && WCF_AppSafety.isOwn(cid)) { send(403, err('own_record')); return; }
                a = person(cid);
            }
            if (a == null) send(404, err('not_found'));
            else send(200, a);
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppEventSignups GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if ((r != 'people' && r != 'note' && r != 'remove') || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'people') {
                if (!new Set<String>{ 'q', 'type' }.containsAll(body.keySet())) { send(400, err('bad_request')); return; }
                Object q = body.get('q'), t = body.get('type');
                send(200, people(q instanceof String ? clean((String) q, 60) : null, t instanceof String ? clean((String) t, 80) : null));
            } else if (r == 'note') addNote(body);
            else removeNote(body);
        } catch (System.DmlException e) {
            Boolean denied = e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY || e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY;
            System.debug(LoggingLevel.ERROR, 'WCF_AppEventSignups DML ' + e.getDmlType(0) + ': ' + e.getMessage());
            send(denied ? 403 : 400, err(denied ? 'forbidden' : 'rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppEventSignups POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== by event ===========================
    /** What someone's place on an event's list means: they came, they signed up, or neither. Hours or a check-in count as coming. */
    public static String stateOf(String status, Boolean here) {
        if (here || CAME.contains(status)) return 'came';
        if (status == WCF_MemberEvents.CANCELED) return 'canceled';
        if (status == 'No-Show') return 'no_show';
        return WCF_AppEvents.INVITED.contains(status) ? 'invited' : 'signed_up';
    }

    static Map<String, Object> events() {
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        Date today = WCF_AppApi.todayEt(), since = today.addDays(-PAST_DAYS);
        List<Campaign> cs = Database.query('SELECT Id, Name, StartDate, EndDate, RecordType.DeveloperName, App_Title__c FROM Campaign WHERE ' + LISTED_EVENT
            + 'AND StartDate >= :since ORDER BY StartDate DESC, Name LIMIT :MAX_EVENTS', AccessLevel.USER_MODE);
        Set<Id> ids = new Map<Id, Campaign>(cs).keySet();
        Map<Id, Map<Id, Decimal>> here = hoursOn(ids, null);
        Map<Id, Map<String, Integer>> n = new Map<Id, Map<String, Integer>>();
        for (Id i : ids) n.put(i, new Map<String, Integer>{ 'signed_up' => 0, 'came' => 0, 'no_show' => 0, 'canceled' => 0, 'invited' => 0 });
        for (CampaignMember m : [SELECT CampaignId, ContactId, Status FROM CampaignMember WHERE CampaignId IN :ids AND ContactId != null WITH USER_MODE LIMIT 20000]) {
            String s = stateOf(m.Status, here.containsKey(m.CampaignId) && here.get(m.CampaignId).containsKey(m.ContactId));
            n.get(m.CampaignId).put(s, n.get(m.CampaignId).get(s) + 1);
        }
        List<Object> out = new List<Object>();
        for (Campaign c : cs) {
            Map<String, Object> e = eventOut(c);
            Decimal hours = 0;
            if (here.containsKey(c.Id)) for (Decimal h : here.get(c.Id).values()) hours += h;
            // Everyone who said yes, whether or not they have come yet.
            e.put('signedUp', n.get(c.Id).get('signed_up') + n.get(c.Id).get('came') + n.get(c.Id).get('no_show'));
            e.put('came', n.get(c.Id).get('came'));
            e.put('noShow', n.get(c.Id).get('no_show'));
            e.put('canceled', n.get(c.Id).get('canceled'));
            e.put('hours', hours);
            out.add(e);
        }
        return new Map<String, Object>{ 'today' => day(today), 'events' => out };
    }

    public static Map<String, Object> eventOut(Campaign c) {
        return new Map<String, Object>{ 'id' => c.Id, 'kind' => WCF_MemberEvents.KINDS.get(c.RecordType.DeveloperName), 'name' => WCF_MemberEvents.nameOf(c),
            'start' => day(c.StartDate), 'end' => c.EndDate == null || c.EndDate <= c.StartDate ? null : day(c.EndDate) };
    }

    /** An event these pages may show, or null. Never a private one. */
    public static Campaign find(Id cid) {
        if (cid == null) return null;
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        List<Campaign> cs = Database.query('SELECT Id, Name, StartDate, EndDate, RecordType.DeveloperName, App_Title__c FROM Campaign WHERE ' + LISTED_EVENT
            + 'AND Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        return cs.isEmpty() ? null : cs[0];
    }
    /** The same, for several at once: the first day first, with the time and place the app shows. */
    public static List<Campaign> findAll(Set<Id> campaigns) {
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        return Database.query('SELECT Id, Name, StartDate, EndDate, RecordType.DeveloperName, App_Title__c, App_Time__c, App_Place__c FROM Campaign WHERE ' + LISTED_EVENT
            + 'AND Id IN :campaigns ORDER BY StartDate, Name LIMIT 500', AccessLevel.USER_MODE);
    }

    /** campaign -> person -> hours there (0 when checked in with no hours yet). only = just that person. */
    public static Map<Id, Map<Id, Decimal>> hoursOn(Set<Id> campaigns, Id only) {
        String q = 'SELECT GW_Volunteers__Contact__c, GW_Volunteers__Hours_Worked__c, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c '
            + 'FROM GW_Volunteers__Volunteer_Hours__c WHERE GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c IN :campaigns '
            + 'AND (GW_Volunteers__Status__c = \'Completed\' OR Checked_In_At__c != null) AND GW_Volunteers__Status__c != \'Canceled\' '
            + (only == null ? '' : 'AND GW_Volunteers__Contact__c = :only ') + 'LIMIT 20000';
        Map<Id, Map<Id, Decimal>> out = new Map<Id, Map<Id, Decimal>>();
        for (GW_Volunteers__Volunteer_Hours__c h : (List<GW_Volunteers__Volunteer_Hours__c>) Database.query(q, AccessLevel.USER_MODE)) {
            Id cid = h.GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__c, p = h.GW_Volunteers__Contact__c;
            if (!out.containsKey(cid)) out.put(cid, new Map<Id, Decimal>());
            Decimal had = out.get(cid).get(p);
            out.get(cid).put(p, (had == null ? 0 : had) + (h.GW_Volunteers__Hours_Worked__c == null ? 0 : h.GW_Volunteers__Hours_Worked__c));
        }
        return out;
    }

    static Map<String, Object> event(Id cid) {
        Campaign c = find(cid);
        if (c == null) return null;
        Map<Id, Decimal> here = hoursOn(new Set<Id>{ c.Id }, null).get(c.Id);
        if (here == null) here = new Map<Id, Decimal>();
        List<CampaignMember> ms = [SELECT ContactId, Contact.Name, Status, CreatedDate FROM CampaignMember WHERE CampaignId = :c.Id AND ContactId != null
            WITH USER_MODE ORDER BY Contact.LastName, Contact.FirstName LIMIT :MAX_ON_EVENT];
        Set<Id> who = new Set<Id>();
        for (CampaignMember m : ms) who.add(m.ContactId);
        Map<Id, Facts> facts = factsFor(who);
        Map<Id, WCF_Volunteer_Agreement__c> agreed = agreements(who);
        List<Object> rows = new List<Object>();
        for (CampaignMember m : ms) {
            Boolean own = WCF_AppSafety.isOwn(m.ContactId);
            Map<String, Object> row = noteFacts(own ? null : facts.get(m.ContactId));
            row.putAll(new Map<String, Object>{ 'personId' => m.ContactId, 'name' => m.Contact.Name, 'state' => stateOf(m.Status, here.containsKey(m.ContactId)),
                'since' => dayEt(m.CreatedDate), 'hours' => here.get(m.ContactId), 'agreedOn' => agreed.containsKey(m.ContactId) ? dayEt(agreed.get(m.ContactId).Agreed_On__c) : null, 'own' => own });
            rows.add(row);
        }
        return new Map<String, Object>{ 'today' => day(WCF_AppApi.todayEt()), 'event' => eventOut(c), 'people' => rows, 'more' => ms.size() == MAX_ON_EVENT,
            'ratings' => choices(WCF_Event_Note__c.Rating__c), 'types' => choices(WCF_Event_Note__c.Prioritize_For__c) };
    }

    // =========================== by person ===========================
    /** One person's place in the list of people. WCF_AppEvents joins the same facts to the Volunteers page's list. */
    public class Volunteer implements Comparable {
        public Id person;
        public String name, last;
        public Date lastDay;
        public Integer events = 0, came = 0;
        public Decimal hours = 0;
        public Facts notes;
        /** People asked for by kind of event come best first: great jobs, then hours. Then whoever signed up last. */
        public Integer compareTo(Object o) {
            Volunteer v = (Volunteer) o;
            Integer a = notes == null ? 0 : notes.great, b = v.notes == null ? 0 : v.notes.great;
            if (a != b) return a > b ? -1 : 1;
            if (lastDay != v.lastDay) return v.lastDay == null || (lastDay != null && lastDay > v.lastDay) ? -1 : 1;
            return hours == v.hours ? 0 : hours > v.hours ? -1 : 1;
        }
    }

    /** The choices for "ask first for", and the one asked for when it is one of them. */
    public static List<String> kinds() { return choices(WCF_Event_Note__c.Prioritize_For__c); }

    /** Everyone whose notes say to ask them first for this kind of event. */
    public static Set<Id> askedFor(String type) {
        Set<Id> asked = new Set<Id>();
        for (WCF_Event_Note__c n : [SELECT Contact__c FROM WCF_Event_Note__c WHERE Removed__c = false AND Prioritize_For__c INCLUDES (:type) WITH USER_MODE LIMIT 5000]) asked.add(n.Contact__c);
        return asked;
    }

    /** The names a search means, for LIKE. One letter finds first and last names that start with it; more find any part of a name. */
    public static String named(String q) { return q == null ? null : (q.length() == 1 ? '' : '%') + WCF_AppViews.startsWith(q); }

    /** Everyone who signed up for an event in the last two years, never only invited. named: LIKE text; asked: only these people. */
    public static Map<Id, Volunteer> onEvents(String named, Set<Id> asked) {
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        Date since = WCF_AppApi.todayEt().addDays(-PEOPLE_DAYS);
        Map<Id, Volunteer> found = new Map<Id, Volunteer>();
        List<CampaignMember> ms = Database.query('SELECT ContactId, Contact.Name, Contact.GW_Volunteers__Volunteer_Hours__c, Status, CampaignId, Campaign.Name, '
                + 'Campaign.App_Title__c, Campaign.StartDate FROM CampaignMember WHERE ContactId != null AND ' + ON_LISTED_EVENT + 'AND Campaign.StartDate >= :since '
                + (named == null ? '' : 'AND (Contact.Name LIKE :named OR Contact.LastName LIKE :named) ') + (asked == null ? '' : 'AND ContactId IN :asked ')
                + 'ORDER BY Campaign.StartDate DESC LIMIT 10000', AccessLevel.USER_MODE);
        Set<Id> ids = new Set<Id>();
        for (CampaignMember m : ms) ids.add(m.CampaignId);
        Map<Id, Map<Id, Decimal>> here = hoursOn(ids, null);
        for (CampaignMember m : ms) {
            String s = stateOf(m.Status, here.containsKey(m.CampaignId) && here.get(m.CampaignId).containsKey(m.ContactId));
            if (s == 'invited') continue;
            Volunteer v = found.get(m.ContactId);
            if (v == null) {
                v = new Volunteer();
                v.person = m.ContactId;
                v.name = m.Contact.Name;
                v.hours = m.Contact.GW_Volunteers__Volunteer_Hours__c == null ? 0 : m.Contact.GW_Volunteers__Volunteer_Hours__c;
                found.put(m.ContactId, v);
            }
            if (s == 'canceled') continue;
            v.events++;
            if (s == 'came') v.came++;
            if (v.lastDay == null) { v.lastDay = m.Campaign.StartDate; v.last = WCF_MemberEvents.nameOf(m.Campaign); }
        }
        return found;
    }

    static Map<String, Object> people(String q, String type) {
        List<String> all = kinds();
        if (type != null && !all.contains(type)) type = null;
        String named = named(q);
        Set<Id> asked = type == null ? null : askedFor(type);
        Map<Id, Volunteer> found = onEvents(named, asked);
        // Someone with a note who hasn't signed up for anything lately is still someone to ask.
        if (type != null) for (Contact c : (List<Contact>) Database.query('SELECT Id, Name, GW_Volunteers__Volunteer_Hours__c FROM Contact WHERE Id IN :asked '
                + (named == null ? '' : 'AND (Name LIKE :named OR LastName LIKE :named) ') + 'LIMIT 1000', AccessLevel.USER_MODE)) {
            if (found.containsKey(c.Id)) continue;
            Volunteer v = new Volunteer();
            v.person = c.Id;
            v.name = c.Name;
            v.hours = c.GW_Volunteers__Volunteer_Hours__c == null ? 0 : c.GW_Volunteers__Volunteer_Hours__c;
            found.put(c.Id, v);
        }
        List<Volunteer> vs = found.values();
        if (type != null) {
            Map<Id, Facts> f = factsFor(found.keySet());
            for (Volunteer v : vs) if (!WCF_AppSafety.isOwn(v.person)) v.notes = f.get(v.person);
        }
        vs.sort();
        List<Volunteer> top = new List<Volunteer>();
        Set<Id> shown = new Set<Id>();
        for (Volunteer v : vs) if (top.size() < MAX_PEOPLE) { top.add(v); shown.add(v.person); }
        Map<Id, Facts> facts = factsFor(shown);
        List<Object> out = new List<Object>();
        for (Volunteer v : top) {
            Boolean own = WCF_AppSafety.isOwn(v.person);
            if (own && type != null) continue; // it would say there is a note about them
            Map<String, Object> row = noteFacts(own ? null : facts.get(v.person));
            row.putAll(new Map<String, Object>{ 'personId' => v.person, 'name' => v.name, 'events' => v.events, 'came' => v.came, 'hours' => v.hours,
                'last' => v.last, 'lastDay' => day(v.lastDay), 'own' => own });
            out.add(row);
        }
        return new Map<String, Object>{ 'people' => out, 'more' => vs.size() > MAX_PEOPLE, 'types' => all };
    }

    static Map<String, Object> person(Id cid) {
        if (cid == null) return null;
        List<Contact> cs = [SELECT Id, Name, GW_Volunteers__Volunteer_Hours__c FROM Contact WHERE Id = :cid WITH USER_MODE LIMIT 1];
        if (cs.isEmpty()) return null;
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        List<CampaignMember> ms = Database.query('SELECT CampaignId, Status, CreatedDate, Campaign.Name, Campaign.App_Title__c, Campaign.StartDate, Campaign.EndDate, '
            + 'Campaign.RecordType.DeveloperName FROM CampaignMember WHERE ContactId = :cid AND ' + ON_LISTED_EVENT + 'ORDER BY Campaign.StartDate DESC LIMIT 200', AccessLevel.USER_MODE);
        Set<Id> ids = new Set<Id>();
        for (CampaignMember m : ms) ids.add(m.CampaignId);
        Map<Id, Map<Id, Decimal>> here = hoursOn(ids, cid);
        List<Object> evs = new List<Object>();
        for (CampaignMember m : ms) {
            Map<Id, Decimal> h = here.get(m.CampaignId);
            evs.add(new Map<String, Object>{ 'id' => m.CampaignId, 'kind' => WCF_MemberEvents.KINDS.get(m.Campaign.RecordType.DeveloperName), 'name' => WCF_MemberEvents.nameOf(m.Campaign),
                'start' => day(m.Campaign.StartDate), 'state' => stateOf(m.Status, h != null), 'since' => dayEt(m.CreatedDate), 'hours' => h == null ? null : h.get(cid) });
        }
        List<Object> notes = new List<Object>();
        for (WCF_Event_Note__c n : [SELECT Id, Campaign__c, Rating__c, Prioritize_For__c, Note__c, CreatedDate, CreatedById, CreatedBy.Name FROM WCF_Event_Note__c
                WHERE Contact__c = :cid AND Removed__c = false WITH USER_MODE ORDER BY CreatedDate DESC, Name DESC LIMIT :MAX_NOTES])
            notes.add(new Map<String, Object>{ 'id' => n.Id, 'eventId' => ids.contains(n.Campaign__c) ? n.Campaign__c : null, 'rating' => n.Rating__c, 'types' => multi(n.Prioritize_For__c),
                'text' => n.Note__c, 'on' => dayEt(n.CreatedDate), 'by' => n.CreatedBy.Name });
        WCF_Volunteer_Agreement__c agreed = agreements(new Set<Id>{ cid }).get(cid);
        return new Map<String, Object>{
            'today' => day(WCF_AppApi.todayEt()), 'personId' => cid, 'name' => cs[0].Name, 'hours' => cs[0].GW_Volunteers__Volunteer_Hours__c == null ? 0 : cs[0].GW_Volunteers__Volunteer_Hours__c,
            'agreedOn' => agreed == null ? null : dayEt(agreed.Agreed_On__c), 'agreedVersion' => agreed == null ? null : agreed.Version__c,
            'events' => evs, 'notes' => notes, 'ratings' => choices(WCF_Event_Note__c.Rating__c), 'types' => choices(WCF_Event_Note__c.Prioritize_For__c)
        };
    }

    // =========================== notes and agreements ===========================
    /** What the notes about one person add up to. */
    public class Facts {
        public Integer count = 0, great = 0, problems = 0;
        public Set<String> types = new Set<String>();
    }

    public static Map<Id, Facts> factsFor(Set<Id> who) {
        Map<Id, Facts> out = new Map<Id, Facts>();
        for (WCF_Event_Note__c n : [SELECT Contact__c, Rating__c, Prioritize_For__c FROM WCF_Event_Note__c WHERE Contact__c IN :who AND Removed__c = false WITH USER_MODE LIMIT 10000]) {
            Facts f = out.get(n.Contact__c);
            if (f == null) { f = new Facts(); out.put(n.Contact__c, f); }
            f.count++;
            if (n.Rating__c == 'Great job') f.great++;
            if (n.Rating__c == 'Had problems') f.problems++;
            f.types.addAll(multi(n.Prioritize_For__c));
        }
        return out;
    }
    public static Map<String, Object> noteFacts(Facts f) {
        List<String> types = new List<String>();
        if (f != null) for (String t : choices(WCF_Event_Note__c.Prioritize_For__c)) if (f.types.contains(t)) types.add(t);
        return new Map<String, Object>{ 'notes' => f == null ? 0 : f.count, 'great' => f == null ? 0 : f.great, 'problems' => f == null ? 0 : f.problems, 'types' => types };
    }

    /** The last time each person agreed to the volunteer policies and waiver. */
    public static Map<Id, WCF_Volunteer_Agreement__c> agreements(Set<Id> who) {
        Map<Id, WCF_Volunteer_Agreement__c> out = new Map<Id, WCF_Volunteer_Agreement__c>();
        for (WCF_Volunteer_Agreement__c a : [SELECT Contact__c, Agreed_On__c, Version__c FROM WCF_Volunteer_Agreement__c WHERE Contact__c IN :who
            WITH USER_MODE ORDER BY Agreed_On__c ASC, Name ASC LIMIT 5000]) out.put(a.Contact__c, a);
        return out;
    }

    static void addNote(Map<String, Object> body) {
        if (!new Set<String>{ 'contactId', 'eventId', 'rating', 'types', 'text' }.containsAll(body.keySet())) { send(400, err('bad_request')); return; }
        Id cid = toId(body.get('contactId'), Contact.SObjectType);
        if (cid == null) { send(400, err('bad_request')); return; }
        if (WCF_AppSafety.isOwn(cid)) { send(403, err('own_record')); return; }
        if ([SELECT Id FROM Contact WHERE Id = :cid WITH USER_MODE LIMIT 1].isEmpty()) { send(404, err('not_found')); return; }
        Id eid;
        if (body.get('eventId') != null) {
            Campaign c = find(toId(body.get('eventId'), Campaign.SObjectType));
            if (c == null) { send(404, err('not_found')); return; }
            if ([SELECT Id FROM CampaignMember WHERE CampaignId = :c.Id AND ContactId = :cid WITH USER_MODE LIMIT 1].isEmpty()) { send(400, err('not_on_event')); return; }
            eid = c.Id;
        }
        Object rating = body.get('rating'), types = body.get('types'), text = body.get('text');
        if (rating != null && !(rating instanceof String && choices(WCF_Event_Note__c.Rating__c).contains((String) rating))) { send(400, err('bad_rating')); return; }
        List<String> forTypes = new List<String>();
        if (types != null) {
            if (!(types instanceof List<Object>)) { send(400, err('bad_type')); return; }
            List<String> all = choices(WCF_Event_Note__c.Prioritize_For__c);
            for (Object t : (List<Object>) types) {
                if (!(t instanceof String) || !all.contains((String) t) || forTypes.contains((String) t)) { send(400, err('bad_type')); return; }
                forTypes.add((String) t);
            }
        }
        if (text != null && (!(text instanceof String) || ((String) text).length() > TEXT_MAX)) { send(400, err('bad_text')); return; }
        String words = WCF_MemberEvents.text((String) text, TEXT_MAX);
        if (rating == null && forTypes.isEmpty() && words == null) { send(400, err('empty')); return; }
        WCF_Event_Note__c n = new WCF_Event_Note__c(Contact__c = cid, Campaign__c = eid, Rating__c = (String) rating,
            Prioritize_For__c = forTypes.isEmpty() ? null : String.join(forTypes, ';'), Note__c = words);
        Database.insert(n, AccessLevel.USER_MODE);
        send(200, person(cid));
    }

    static void removeNote(Map<String, Object> body) {
        Id nid = toId(body.get('noteId'), WCF_Event_Note__c.SObjectType);
        if (nid == null || body.size() != 1) { send(400, err('bad_request')); return; }
        List<WCF_Event_Note__c> ns = [SELECT Id, Contact__c FROM WCF_Event_Note__c WHERE Id = :nid AND Removed__c = false WITH USER_MODE LIMIT 1];
        // One about the person asking looks the same as one that isn't there.
        if (ns.isEmpty() || WCF_AppSafety.isOwn(ns[0].Contact__c)) { send(404, err('not_found')); return; }
        Database.update(new WCF_Event_Note__c(Id = nid, Removed__c = true), AccessLevel.USER_MODE);
        send(200, person(ns[0].Contact__c));
    }

    // =========================== helpers ===========================
    public static List<String> choices(Schema.SObjectField f) {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry p : f.getDescribe().getPicklistValues()) if (p.isActive()) out.add(p.getValue());
        return out;
    }
    static List<String> multi(String s) { return String.isBlank(s) ? new List<String>() : s.split(';'); }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfeventsignups/v1/').removeEnd('/').toLowerCase();
    }
    public static Id toId(Object raw, Schema.SObjectType t) {
        String s = raw instanceof String ? (String) raw : null;
        if (s == null || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    public static String clean(String s, Integer max) {
        String t = s == null ? null : s.replaceAll('[\\u0000-\\u001F\\u007F]', ' ').trim();
        return String.isBlank(t) ? null : t.left(max);
    }
    public static String day(Date d) { return d == null ? null : String.valueOf(d); }
    public static String dayEt(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    public static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
