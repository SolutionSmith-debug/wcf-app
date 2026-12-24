/**
 * WCF_AppEventPlan: one WCF event in the WCF web app (Seth and A.J., Dec 23 2026: "an event planning tab", who is
 * in charge of what, who to call, tables and seats, a bio and photo for the people at a table, the person's photo at
 * check-in, and "what is our cost" beside what came in, with every receipt and picture kept with the event). Always as the
 * signed-in staff member ("with sharing", USER_MODE). Needs the WCF_Volunteer_Staff permission set.
 *
 *   GET  /services/apexrest/wcfeventplan/v1/plan?event=<Campaign Id>                  everything about one event's plan
 *   GET  /services/apexrest/wcfeventplan/v1/photos?event=<Campaign Id>                who on its list has a profile photo
 *   GET  /services/apexrest/wcfeventplan/v1/photo?event=<Id>&person=<Contact Id>      that person's photo (a JPEG)
 *   GET  /services/apexrest/wcfeventplan/v1/file?event=<Id>&file=<File Id>            a receipt or an event picture
 *   POST /services/apexrest/wcfeventplan/v1/file?event=<Id>&cost=<Cost Id>&name=...   body = a receipt; without cost, a picture
 *   POST /services/apexrest/wcfeventplan/v1/save    {"event","what":"notes|shown|table|role|cost|income|seat|card|here", ...}
 *   POST /services/apexrest/wcfeventplan/v1/remove  {"event","what":"table|role|cost|income|guest|file","id"}
 * Every save and remove answers with the whole plan again.
 *
 * Every event keeps its costs, receipts, pictures and door list here. The plan itself (tables, guest cards, who does what,
 * who to call, notes) is only for an event that is part of a large event, such as a gala weekend (Seth, Dec 23 2026): the
 * large event is WCF_AppLargeEvent.
 *
 * Events are the ones WCF_AppEventSignups shows: one marked Private is never here. Who came is counted the same way too.
 *
 * A guest's card (headline, bio, photo) shows to the others at their table only when that person said so, in the app or to
 * a staff member who records it. Staff changing the words puts the question back to the person, and staff can't say yes for
 * someone who said no in the app. What guests see is WCF_MemberTable.
 *
 * Money in: only for the Development or Spending role, as totals by kind (WCF_Giving), never whose. What staff type in by
 * hand is kept apart (WCF_Event_Income__c). A removed cost or amount stays in Salesforce, marked Removed. Nothing here
 * goes to QuickBooks. Contract mirrored in the app's worker/event-plan.ts.
 */
@RestResource(urlMapping='/wcfeventplan/v1/*')
global with sharing class WCF_AppEventPlan {
    public static final Integer MAX_ROWS = 1000, MAX_FILE = 4600000;
    static final Set<String> FILE_TYPES = new Set<String>{ 'pdf', 'jpg', 'png', 'heic' };
    static final String ASKED = 'Not answered', SHARE = 'Share', NO_SHARE = 'Keep private', IN_APP = 'App', BY_STAFF = 'Told staff', DONE = 'Completed';

    public class StopException extends Exception { public Integer status; }
    public static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'plan' && r != 'photos' && r != 'photo' && r != 'file') throw fail(404, 'not_found');
            Campaign c = eventOf(req.params.get('event'));
            if (r == 'plan') send(200, plan(c));
            else if (r == 'photos') send(200, new Map<String, Object>{ 'eventId' => c.Id, 'people' => new List<Id>(WCF_MemberPhoto.photosFor(onEvent(c.Id)).keySet()) });
            else if (r == 'photo') {
                Id p = toId(req.params.get('person'), Contact.SObjectType);
                if (p == null || !onEvent(c.Id).contains(p)) throw fail(404, 'not_found');
                sendFile(WCF_MemberPhoto.photosFor(new Set<Id>{ p }).get(p), p);
            } else {
                Id f = toId(req.params.get('file'), ContentDocument.SObjectType);
                if (f == null || !fileIds(planOf(c.Id)).contains(f)) throw fail(404, 'not_found');
                sendFile(f, f);
            }
        } catch (Exception e) { trouble(e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req.requestURI);
            if (r == 'file') {
                Campaign onList = eventOf(req.params.get('event'));
                addFile(planFor(onList), req, 'event');
                send(200, plan(onList));
                return;
            }
            if ((r != 'save' && r != 'remove') || !req.params.isEmpty()) throw fail(404, 'not_found');
            Map<String, Object> b;
            try {
                b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString());
            } catch (Exception e) { throw fail(400, 'bad_json'); }
            Campaign c = eventOf(b.get('event'));
            if (r == 'save') save(c, planFor(c), b);
            else remove(planOf(c.Id), b);
            send(200, plan(c));
        } catch (Exception e) {
            Database.rollback(sp);
            trouble(e);
        }
    }

    public static void trouble(Exception e) {
        if (e instanceof StopException) { send(((StopException) e).status, err(e.getMessage())); return; }
        System.debug(LoggingLevel.ERROR, 'WCF_AppEventPlan ' + e.getTypeName() + ': ' + e.getMessage());
        if (e instanceof System.QueryException || e instanceof System.NoAccessException) { send(403, err('forbidden')); return; }
        if (e instanceof System.DmlException) {
            StatusCode s = ((System.DmlException) e).getDmlType(0);
            Boolean denied = s == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY || s == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY;
            send(denied ? 403 : 400, err(denied ? 'forbidden' : 'rejected'));
            return;
        }
        send(500, err('server_error'));
    }

    // =========================== which event ===========================
    static Campaign eventOf(Object raw) {
        if (!Schema.SObjectType.WCF_Event_Guest__c.isAccessible()) throw fail(403, 'forbidden');
        Campaign c = WCF_AppEventSignups.find(toId(raw, Campaign.SObjectType));
        if (c == null) throw fail(404, 'not_found');
        return c;
    }
    public static WCF_Event_Plan__c planOf(Id cid) {
        List<WCF_Event_Plan__c> ps = [SELECT Id, Notes__c, Tables_Shown__c, Title__c, Part_Of__c, Part_Of__r.Title__c FROM WCF_Event_Plan__c WHERE Campaign__c = :cid WITH USER_MODE ORDER BY CreatedDate LIMIT 1];
        return ps.isEmpty() ? null : ps[0];
    }
    /** The plan to change, made the first time something is saved. */
    public static WCF_Event_Plan__c planFor(Campaign c) {
        WCF_Event_Plan__c p = planOf(c.Id);
        if (p != null) return p;
        p = new WCF_Event_Plan__c(Campaign__c = c.Id, Event_Key__c = String.valueOf(c.Id), Tables_Shown__c = false);
        Database.insert(p, AccessLevel.USER_MODE);
        return p;
    }
    static Boolean isVolunteer(Campaign c) { return WCF_MemberEvents.KINDS.get(c.RecordType.DeveloperName) == 'volunteer'; }
    /** Everyone on the event's list, or with a place at it. */
    static Set<Id> onEvent(Id cid) {
        Set<Id> out = new Set<Id>();
        for (CampaignMember m : [SELECT ContactId FROM CampaignMember WHERE CampaignId = :cid AND ContactId != null WITH USER_MODE LIMIT :MAX_ROWS]) out.add(m.ContactId);
        for (WCF_Event_Guest__c g : [SELECT Contact__c FROM WCF_Event_Guest__c WHERE Event_Plan__r.Campaign__c = :cid AND Contact__c != null WITH USER_MODE LIMIT :MAX_ROWS]) out.add(g.Contact__c);
        return out;
    }
    /** The totals of what came in are for the people who see Finances. */
    public static Boolean canMoney() { return WCF_AppDevelopment.allowed() || FeatureManagement.checkPermission('WCF_Spending_Admin'); }

    // =========================== the whole plan ===========================
    static Map<String, Object> plan(Campaign c) {
        WCF_Event_Plan__c p = planOf(c.Id);
        Id pid = p == null ? null : p.Id;
        Map<Id, Decimal> here = WCF_AppEventSignups.hoursOn(new Set<Id>{ c.Id }, null).get(c.Id);
        if (here == null) here = new Map<Id, Decimal>();
        Map<Id, String> state = new Map<Id, String>(), names = new Map<Id, String>();
        Map<String, Integer> n = new Map<String, Integer>{ 'signed_up' => 0, 'came' => 0, 'no_show' => 0, 'canceled' => 0, 'invited' => 0 };
        Map<String, Integer> heard = new Map<String, Integer>();
        for (CampaignMember m : [SELECT ContactId, Contact.Name, Status, Heard_About_WCF__c FROM CampaignMember WHERE CampaignId = :c.Id AND ContactId != null
                WITH USER_MODE ORDER BY Contact.LastName, Contact.FirstName LIMIT :MAX_ROWS]) {
            String s = WCF_AppEventSignups.stateOf(m.Status, here.containsKey(m.ContactId));
            n.put(s, n.get(s) + 1);
            state.put(m.ContactId, s);
            names.put(m.ContactId, m.Contact.Name);
            if (s != 'canceled' && s != 'invited' && m.Heard_About_WCF__c != null) add(heard, m.Heard_About_WCF__c);
        }
        List<Object> tables = new List<Object>(), guests = new List<Object>(), people = new List<Object>(), roles = new List<Object>(), costs = new List<Object>();
        for (WCF_Event_Table__c t : [SELECT Id, Name, Seats__c FROM WCF_Event_Table__c WHERE Event_Plan__c = :pid WITH USER_MODE ORDER BY CreatedDate, Name LIMIT 200])
            tables.add(new Map<String, Object>{ 'id' => t.Id, 'name' => t.Name, 'seats' => t.Seats__c });
        Integer unnamedHere = 0;
        Set<Id> seated = new Set<Id>();
        for (WCF_Event_Guest__c g : [SELECT Id, Contact__c, Contact__r.Name, Guest_Name__c, Table__c, Seat__c, Headline__c, Bio__c, Sharing__c, Share_Photo__c, Answered_On__c, Answered_In__c, Arrived_At__c
                FROM WCF_Event_Guest__c WHERE Event_Plan__c = :pid WITH USER_MODE ORDER BY CreatedDate LIMIT :MAX_ROWS]) {
            if (g.Contact__c != null) seated.add(g.Contact__c);
            else if (g.Arrived_At__c != null) unnamedHere++;
            String s = g.Contact__c == null ? (g.Arrived_At__c == null ? 'signed_up' : 'came') : state.get(g.Contact__c);
            guests.add(new Map<String, Object>{ 'id' => g.Id, 'personId' => g.Contact__c, 'name' => g.Contact__c == null ? g.Guest_Name__c : g.Contact__r.Name, 'tableId' => g.Table__c, 'seat' => g.Seat__c,
                'headline' => g.Headline__c, 'bio' => g.Bio__c, 'sharing' => g.Sharing__c, 'sharePhoto' => g.Share_Photo__c, 'answeredOn' => WCF_AppEventSignups.dayEt(g.Answered_On__c),
                'answeredIn' => g.Answered_In__c, 'state' => s == null ? 'signed_up' : s });
        }
        // People on the event's list who have no place yet.
        for (Id who : names.keySet()) if (!seated.contains(who) && state.get(who) != 'canceled' && state.get(who) != 'invited')
            people.add(new Map<String, Object>{ 'personId' => who, 'name' => names.get(who), 'state' => state.get(who) });
        for (WCF_Event_Role__c r : [SELECT Id, Kind__c, Job__c, Person__c, Phone__c, Note__c FROM WCF_Event_Role__c WHERE Event_Plan__c = :pid WITH USER_MODE ORDER BY CreatedDate, Name LIMIT 200])
            roles.add(new Map<String, Object>{ 'id' => r.Id, 'kind' => r.Kind__c, 'job' => r.Job__c, 'name' => r.Person__c, 'phone' => r.Phone__c, 'note' => r.Note__c });
        List<WCF_Event_Cost__c> cs = [SELECT Id, Category__c, What__c, Vendor__c, Amount__c, Spent_On__c, CreatedBy.Name FROM WCF_Event_Cost__c WHERE Event_Plan__c = :pid AND Removed__c = false
            WITH USER_MODE ORDER BY Spent_On__c, CreatedDate LIMIT 500];
        Set<Id> holders = new Map<Id, WCF_Event_Cost__c>(cs).keySet().clone();
        if (pid != null) holders.add(pid);
        Map<Id, List<Object>> files = filesOn(holders);
        for (WCF_Event_Cost__c x : cs) costs.add(new Map<String, Object>{ 'id' => x.Id, 'category' => x.Category__c, 'what' => x.What__c, 'vendor' => x.Vendor__c, 'amount' => x.Amount__c,
            'on' => WCF_AppEventSignups.day(x.Spent_On__c), 'by' => x.CreatedBy.Name, 'files' => files.containsKey(x.Id) ? files.get(x.Id) : new List<Object>() });
        Decimal hours = 0;
        for (Decimal h : here.values()) hours += h;
        return new Map<String, Object>{
            'today' => WCF_AppEventSignups.day(WCF_AppApi.todayEt()), 'event' => WCF_AppEventSignups.eventOut(c), 'notes' => p == null ? null : p.Notes__c, 'shown' => p != null && p.Tables_Shown__c,
            'large' => p == null || p.Part_Of__c == null ? null : new Map<String, Object>{ 'id' => p.Part_Of__c, 'name' => p.Part_Of__r.Title__c },
            'tables' => tables, 'guests' => guests, 'people' => people, 'roles' => roles, 'costs' => costs, 'pictures' => files.containsKey(pid) ? files.get(pid) : new List<Object>(),
            'categories' => WCF_AppEventSignups.choices(WCF_Event_Cost__c.Category__c),
            'counts' => new Map<String, Object>{ 'signedUp' => n.get('signed_up') + n.get('came') + n.get('no_show'), 'came' => n.get('came') + unnamedHere, 'noShow' => n.get('no_show'), 'canceled' => n.get('canceled'), 'hours' => hours },
            'heard' => counted(heard), 'states' => counted(more.states(c.Id)), 'money' => canMoney() ? money(c.Id, pid) : null
        };
    }
    public static void add(Map<String, Integer> m, String k) { m.put(k, (m.containsKey(k) ? m.get(k) : 0) + 1); }
    static List<Object> counted(Map<String, Integer> m) {
        List<Object> out = new List<Object>();
        for (String k : m.keySet()) out.add(new Map<String, Object>{ 'name' => k, 'people' => m.get(k) });
        return out;
    }

    /** What came in: payments in Salesforce saved against this event, added up by kind, and the totals staff typed. */
    static Map<String, Object> money(Id cid, Id pid) {
        Map<String, Decimal> got = new Map<String, Decimal>{ WCF_Giving.EVENTS => 0, WCF_Giving.GIFTS => 0, WCF_Giving.PARTS => 0, WCF_Giving.GRANTS => 0, WCF_Giving.UNSORTED => 0 };
        for (WCF_Giving.Line l : WCF_Giving.ofCampaigns(new Set<Id>{ cid }, AccessLevel.SYSTEM_MODE)) if (l.problem == null && !l.inKind && l.amount > 0) got.put(l.bucket, got.get(l.bucket) + l.amount);
        List<Object> typed = new List<Object>();
        for (WCF_Event_Income__c x : [SELECT Id, What__c, Amount__c, Received_On__c FROM WCF_Event_Income__c WHERE Event_Plan__c = :pid AND Removed__c = false WITH USER_MODE ORDER BY Received_On__c, CreatedDate LIMIT 200])
            typed.add(new Map<String, Object>{ 'id' => x.Id, 'what' => x.What__c, 'amount' => x.Amount__c, 'on' => WCF_AppEventSignups.day(x.Received_On__c) });
        return new Map<String, Object>{ 'received' => got, 'typed' => typed, 'more' => WCF_Giving.truncated };
    }

    // =========================== saving ===========================
    /** The parts only a large event, or an event in one, has. */
    static final Set<String> LARGE_ONLY = new Set<String>{ 'notes', 'role', 'shown', 'table', 'card' };
    /** The parts a large event has of its own: the rest belong to one event in it. */
    static final Set<String> WHOLE = new Set<String>{ 'notes', 'role', 'cost', 'income' };

    /** c = null when p is a large event itself. */
    public static void save(Campaign c, WCF_Event_Plan__c p, Map<String, Object> b) {
        String what = (String) (b.get('what') instanceof String ? b.get('what') : null);
        if (c == null ? !WHOLE.contains(what) : LARGE_ONLY.contains(what) && p.Part_Of__c == null) throw c == null ? fail(400, 'bad_request') : fail(409, 'not_large');
        if (what == 'notes') {
            only(b, new Set<String>{ 'notes' });
            Database.update(new WCF_Event_Plan__c(Id = p.Id, Notes__c = words(b, 'notes', 4000)), AccessLevel.USER_MODE);
        } else if (what == 'shown') {
            only(b, new Set<String>{ 'shown' });
            Database.update(new WCF_Event_Plan__c(Id = p.Id, Tables_Shown__c = yes(b, 'shown')), AccessLevel.USER_MODE);
        } else if (what == 'table') {
            only(b, new Set<String>{ 'id', 'name', 'seats' });
            WCF_Event_Table__c t = new WCF_Event_Table__c(Name = need(b, 'name', 80), Seats__c = whole(b, 'seats', 1, 100));
            Id old = child(b, p, WCF_Event_Table__c.SObjectType);
            if (old != null && t.Seats__c != null && [SELECT COUNT() FROM WCF_Event_Guest__c WHERE Table__c = :old WITH USER_MODE] > t.Seats__c) throw fail(409, 'table_full');
            put(t, old, p);
        } else if (what == 'role') {
            only(b, new Set<String>{ 'id', 'kind', 'job', 'name', 'phone', 'note' });
            WCF_Event_Role__c r = new WCF_Event_Role__c(Kind__c = choice(b, 'kind', WCF_Event_Role__c.Kind__c), Job__c = need(b, 'job', 80), Person__c = line(b, 'name', 80), Phone__c = line(b, 'phone', 40), Note__c = line(b, 'note', 255));
            if (r.Phone__c != null && !Pattern.matches('[0-9+().x \\-]{3,40}', r.Phone__c)) throw fail(400, 'bad_phone');
            if (r.Kind__c != 'In charge' && r.Phone__c == null) throw fail(400, 'bad_phone');
            put(r, child(b, p, WCF_Event_Role__c.SObjectType), p);
        } else if (what == 'cost') {
            only(b, new Set<String>{ 'id', 'category', 'item', 'vendor', 'amount', 'on' });
            put(new WCF_Event_Cost__c(Category__c = choice(b, 'category', WCF_Event_Cost__c.Category__c), What__c = need(b, 'item', 120), Vendor__c = line(b, 'vendor', 80), Amount__c = money(b), Spent_On__c = past(b)),
                child(b, p, WCF_Event_Cost__c.SObjectType), p);
        } else if (what == 'income') {
            if (!canMoney()) throw fail(403, 'forbidden');
            only(b, new Set<String>{ 'id', 'item', 'amount', 'on' });
            put(new WCF_Event_Income__c(What__c = need(b, 'item', 120), Amount__c = money(b), Received_On__c = past(b)), child(b, p, WCF_Event_Income__c.SObjectType), p);
        } else if (what == 'seat') seat(c, p, b);
        else if (what == 'card') card(c, p, b);
        else if (what == 'here') arrive(c, p, b);
        else throw fail(400, 'bad_request');
    }

    /** Update the row the form named, or add one to this plan. */
    public static void put(SObject o, Id old, WCF_Event_Plan__c p) {
        if (old == null) { o.put('Event_Plan__c', p.Id); Database.insert(o, AccessLevel.USER_MODE); }
        else { o.Id = old; Database.update(o, AccessLevel.USER_MODE); }
    }
    /** The row "id" names, only when it belongs to this event. null = a new one. */
    public static Id child(Map<String, Object> b, WCF_Event_Plan__c p, Schema.SObjectType t) {
        if (b.get('id') == null) return null;
        Id i = toId(b.get('id'), t), pid = p == null ? null : p.Id;
        String type = String.valueOf(t);
        Boolean kept = t == WCF_Event_Cost__c.SObjectType || t == WCF_Event_Income__c.SObjectType;
        if (i == null || pid == null || Database.query('SELECT Id FROM ' + type + ' WHERE Id = :i AND Event_Plan__c = :pid' + (kept ? ' AND Removed__c = false' : ''), AccessLevel.USER_MODE).isEmpty()) throw fail(404, 'not_found');
        return i;
    }

    // =========================== guests ===========================
    static final String GUEST = 'SELECT Id, Contact__c, Table__c, Seat__c, Headline__c, Bio__c, Sharing__c, Share_Photo__c, Answered_In__c FROM WCF_Event_Guest__c WHERE Event_Plan__c = :pid AND ';

    /** The guest the form named: by their place, by who they are (put on the event's list too), or a new name. */
    static WCF_Event_Guest__c guest(Campaign c, WCF_Event_Plan__c p, Map<String, Object> b) {
        Id pid = p.Id, gid = child(b, p, WCF_Event_Guest__c.SObjectType), who = toId(b.get('personId'), Contact.SObjectType);
        if (gid != null) return (WCF_Event_Guest__c) Database.query(GUEST + 'Id = :gid', AccessLevel.USER_MODE)[0];
        if (b.get('personId') != null) {
            if (who == null || [SELECT Id FROM Contact WHERE Id = :who WITH USER_MODE LIMIT 1].isEmpty()) throw fail(404, 'not_found');
            List<WCF_Event_Guest__c> had = Database.query(GUEST + 'Contact__c = :who LIMIT 1', AccessLevel.USER_MODE);
            if (!had.isEmpty()) return had[0];
            more.onList(c.Id, who);
            // The words from their last event, for staff to start from. They still have to say yes to them here.
            List<WCF_Event_Guest__c> last = [SELECT Headline__c, Bio__c FROM WCF_Event_Guest__c WHERE Contact__c = :who AND (Headline__c != null OR Sharing__c = :SHARE)
                AND (Event_Plan__r.Campaign__r.App_Listing__c = null OR Event_Plan__r.Campaign__r.App_Listing__c != 'Private') WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 1];
            return new WCF_Event_Guest__c(Event_Plan__c = p.Id, Contact__c = who, Sharing__c = ASKED, Headline__c = last.isEmpty() ? null : last[0].Headline__c, Bio__c = last.isEmpty() ? null : last[0].Bio__c);
        }
        return new WCF_Event_Guest__c(Event_Plan__c = p.Id, Guest_Name__c = need(b, 'name', 80), Sharing__c = ASKED);
    }

    static void seat(Campaign c, WCF_Event_Plan__c p, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'personId', 'name', 'tableId', 'seat' });
        WCF_Event_Guest__c g = guest(c, p, b);
        Id tid;
        if (b.get('tableId') != null) {
            tid = child(new Map<String, Object>{ 'id' => b.get('tableId') }, p, WCF_Event_Table__c.SObjectType);
            // Two people seating the same table at once: one waits for the other here.
            WCF_Event_Table__c t = [SELECT Seats__c FROM WCF_Event_Table__c WHERE Id = :tid WITH USER_MODE FOR UPDATE];
            Integer n = whole(b, 'seat', 1, 100);
            if (n != null && t.Seats__c != null && n > t.Seats__c) throw fail(400, 'bad_seat');
            Integer others = 0;
            for (WCF_Event_Guest__c x : [SELECT Id, Seat__c FROM WCF_Event_Guest__c WHERE Table__c = :tid AND Id != :g.Id WITH USER_MODE]) {
                others++;
                if (n != null && x.Seat__c == n) throw fail(409, 'seat_taken');
            }
            if (t.Seats__c != null && others >= t.Seats__c) throw fail(409, 'table_full');
            g.Seat__c = n;
        } else {
            if (b.get('seat') != null) throw fail(400, 'bad_seat');
            g.Seat__c = null;
        }
        g.Table__c = tid;
        store(g);
    }

    /** The words on a guest's card. told = the person said they are happy for these words (and their photo, when photo) to show. */
    static void card(Campaign c, WCF_Event_Plan__c p, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'personId', 'headline', 'bio', 'told', 'photo' });
        WCF_Event_Guest__c g = guest(c, p, b);
        if (g.Contact__c == null) throw fail(400, 'no_card'); // a name WCF only heard: nothing about them is ever shown
        String headline = line(b, 'headline', 80), bio = words(b, 'bio', 600);
        Boolean told = yes(b, 'told'), photo = yes(b, 'photo'), changed = !same(headline, g.Headline__c) || !same(bio, g.Bio__c);
        if (told && g.Sharing__c == NO_SHARE && g.Answered_In__c == IN_APP) throw fail(409, 'they_said_no');
        g.Headline__c = headline;
        g.Bio__c = bio;
        if (told) answer(g, SHARE, photo, BY_STAFF);
        else if (g.Sharing__c == SHARE && (changed || g.Answered_In__c == BY_STAFF)) {
            g.Sharing__c = ASKED;
            g.Share_Photo__c = false;
            g.Answered_On__c = null;
            g.Answered_In__c = null;
        }
        store(g);
    }
    /** Letter for letter: Apex's == ignores capitals. */
    static Boolean same(String a, String b) { return a == null ? b == null : a.equals(b); }
    public static void answer(WCF_Event_Guest__c g, String sharing, Boolean photo, String how) {
        g.Sharing__c = sharing;
        g.Share_Photo__c = sharing == SHARE && photo;
        g.Answered_On__c = System.now();
        g.Answered_In__c = how;
    }

    /** At the door of a dinner or other event. A volunteer event has its own check-in, with hours. */
    static void arrive(Campaign c, WCF_Event_Plan__c p, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'personId', 'here' });
        Boolean here = yes(b, 'here');
        Date d = WCF_AppApi.todayEt(), last = c.EndDate == null || c.EndDate < c.StartDate ? c.StartDate : c.EndDate;
        if (isVolunteer(c)) throw fail(409, 'use_checkin');
        if (d < c.StartDate.addDays(-1) || d > last.addDays(1)) throw fail(409, 'not_open');
        Id who = toId(b.get('personId'), Contact.SObjectType);
        if (b.get('id') != null) {
            WCF_Event_Guest__c g = guest(c, p, new Map<String, Object>{ 'id' => b.get('id') });
            who = g.Contact__c;
            g.Arrived_At__c = here ? System.now() : null;
            store(g);
            if (who == null) return;
        }
        if (who == null || !onEvent(c.Id).contains(who)) throw fail(404, 'not_found');
        more.mark(c.Id, who, here);
    }
    /** Changing a guest never resends who they are: that is set once. */
    static void store(WCF_Event_Guest__c g) {
        if (g.Id == null) Database.insert(g, AccessLevel.USER_MODE);
        else Database.update(g, AccessLevel.USER_MODE);
    }

    // =========================== removing ===========================
    public static void remove(WCF_Event_Plan__c p, Map<String, Object> b) {
        String what = (String) (b.get('what') instanceof String ? b.get('what') : null);
        only(b, new Set<String>{ 'id' });
        if (b.get('id') == null) throw fail(400, 'bad_request');
        if (what == 'file') {
            Id f = toId(b.get('id'), ContentDocument.SObjectType);
            if (f == null || !fileIds(p).contains(f)) throw fail(404, 'not_found');
            more.dropFile(f);
        } else if (what == 'table') {
            Id t = child(b, p, WCF_Event_Table__c.SObjectType);
            List<WCF_Event_Guest__c> gs = [SELECT Id FROM WCF_Event_Guest__c WHERE Table__c = :t WITH USER_MODE];
            for (WCF_Event_Guest__c g : gs) { g.Table__c = null; g.Seat__c = null; }
            Database.update(gs, AccessLevel.USER_MODE);
            Database.delete(new WCF_Event_Table__c(Id = t), AccessLevel.USER_MODE);
        } else if (what == 'role') Database.delete(new WCF_Event_Role__c(Id = child(b, p, WCF_Event_Role__c.SObjectType)), AccessLevel.USER_MODE);
        else if (what == 'guest') Database.delete(new WCF_Event_Guest__c(Id = child(b, p, WCF_Event_Guest__c.SObjectType)), AccessLevel.USER_MODE);
        else if (what == 'cost') Database.update(new WCF_Event_Cost__c(Id = child(b, p, WCF_Event_Cost__c.SObjectType), Removed__c = true), AccessLevel.USER_MODE);
        else if (what == 'income') {
            if (!canMoney()) throw fail(403, 'forbidden');
            Database.update(new WCF_Event_Income__c(Id = child(b, p, WCF_Event_Income__c.SObjectType), Removed__c = true), AccessLevel.USER_MODE);
        } else throw fail(400, 'bad_request');
    }

    // =========================== receipts and pictures ===========================
    /** holderParam = the parameter that already said which event this is. */
    public static void addFile(WCF_Event_Plan__c p, RestRequest req, String holderParam) {
        Set<String> known = new Set<String>{ holderParam, 'cost', 'name', 'type' };
        if (!known.containsAll(req.params.keySet())) throw fail(400, 'bad_request');
        String type = req.params.get('type'), name = WCF_AppEventSignups.clean(req.params.get('name'), 120);
        if (!FILE_TYPES.contains(type) || name == null) throw fail(400, 'bad_file');
        if (req.requestBody == null || req.requestBody.size() == 0) throw fail(400, 'no_file');
        if (req.requestBody.size() > MAX_FILE) throw fail(400, 'too_big');
        Id holder = p.Id;
        if (req.params.get('cost') != null) holder = child(new Map<String, Object>{ 'id' => req.params.get('cost') }, p, WCF_Event_Cost__c.SObjectType);
        else if (type != 'jpg') throw fail(400, 'bad_file');
        insert new ContentVersion(Title = name, PathOnClient = 'event-file.' + type, VersionData = req.requestBody, FirstPublishLocationId = holder,
            Description = 'Added on the event plan in the WCF web app.');
    }
    /** record -> its files, oldest first. */
    public static Map<Id, List<Object>> filesOn(Set<Id> holders) {
        Map<Id, List<Object>> out = new Map<Id, List<Object>>();
        if (holders.isEmpty()) return out;
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.CreatedDate
                FROM ContentDocumentLink WHERE LinkedEntityId IN :holders ORDER BY ContentDocument.CreatedDate, ContentDocumentId]) {
            String type = l.ContentDocument.FileExtension == null ? '' : l.ContentDocument.FileExtension.toLowerCase();
            if (type == 'jpeg') type = 'jpg';
            if (!FILE_TYPES.contains(type)) continue;
            if (!out.containsKey(l.LinkedEntityId)) out.put(l.LinkedEntityId, new List<Object>());
            out.get(l.LinkedEntityId).add(new Map<String, Object>{ 'id' => l.ContentDocumentId, 'name' => l.ContentDocument.Title, 'type' => type });
        }
        return out;
    }
    public static Set<Id> fileIds(WCF_Event_Plan__c p) {
        Set<Id> holders = new Set<Id>(), out = new Set<Id>();
        if (p == null) return out;
        holders.add(p.Id);
        for (WCF_Event_Cost__c x : [SELECT Id FROM WCF_Event_Cost__c WHERE Event_Plan__c = :p.Id AND Removed__c = false WITH USER_MODE LIMIT 500]) holders.add(x.Id);
        for (List<Object> fs : filesOn(holders).values()) for (Object f : fs) out.add((Id) ((Map<String, Object>) f).get('id'));
        return out;
    }
    /** A file the caller has already been checked for. subject goes back in a header, so the app knows whose or which it is. */
    public static void sendFile(Id doc, Id subject) {
        Blob data = doc == null ? null : more.read(doc);
        if (data == null) throw fail(404, 'not_found');
        RestResponse res = RestContext.response;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'application/octet-stream');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', subject);
        res.responseBody = data;
    }

    /**
     * The few things that need more than the staff member's own access, each only after the checks above: a profile photo
     * (the member's own File), the state people live in as counts, and the person's line on the event's list, which
     * Salesforce otherwise lets only marketing users change.
     */
    without sharing class More {
        Blob read(Id doc) {
            List<ContentVersion> vs = [SELECT Id, ContentSize FROM ContentVersion WHERE ContentDocumentId = :doc AND IsLatest = true LIMIT 1];
            if (vs.isEmpty() || vs[0].ContentSize == null || vs[0].ContentSize > MAX_FILE) return null;
            return [SELECT VersionData FROM ContentVersion WHERE Id = :vs[0].Id].VersionData;
        }
        void dropFile(Id doc) { delete new ContentDocument(Id = doc); }
        Map<String, Integer> states(Id cid) {
            Map<String, Integer> out = new Map<String, Integer>();
            for (CampaignMember m : [SELECT Status, Home_State__c, Contact.MailingState FROM CampaignMember WHERE CampaignId = :cid AND ContactId != null LIMIT :MAX_ROWS]) {
                if (m.Status == WCF_MemberEvents.CANCELED || WCF_AppEvents.INVITED.contains(m.Status)) continue;
                String s = String.isNotBlank(m.Contact.MailingState) ? m.Contact.MailingState : m.Home_State__c;
                add(out, String.isBlank(s) ? '' : s.trim().left(40));
            }
            return out;
        }
        /** Someone given a place is on the event's list, so every page counts the same people. */
        void onList(Id cid, Id who) {
            List<CampaignMember> ms = [SELECT Id, Status FROM CampaignMember WHERE CampaignId = :cid AND ContactId = :who LIMIT 1];
            if (!ms.isEmpty() && ms[0].Status != WCF_MemberEvents.CANCELED && !WCF_AppEvents.INVITED.contains(ms[0].Status)) return;
            WCF_MemberEvents.haveStatuses(cid);
            if (ms.isEmpty()) insert new CampaignMember(CampaignId = cid, ContactId = who, Status = WCF_MemberEvents.CONFIRMED);
            else update new CampaignMember(Id = ms[0].Id, Status = WCF_MemberEvents.CONFIRMED);
        }
        void mark(Id cid, Id who, Boolean here) {
            onList(cid, who);
            Boolean have = false;
            Integer last = 2;
            for (CampaignMemberStatus s : [SELECT Label, SortOrder FROM CampaignMemberStatus WHERE CampaignId = :cid]) {
                if (s.Label == DONE) have = true;
                if (s.SortOrder != null && s.SortOrder > last) last = s.SortOrder;
            }
            if (!have) insert new CampaignMemberStatus(CampaignId = cid, Label = DONE, SortOrder = last + 1, HasResponded = true);
            CampaignMember m = [SELECT Id FROM CampaignMember WHERE CampaignId = :cid AND ContactId = :who LIMIT 1];
            update new CampaignMember(Id = m.Id, Status = here ? DONE : WCF_MemberEvents.CONFIRMED);
        }
    }
    static final More more = new More();

    // =========================== checking what the form sent ===========================
    public static void only(Map<String, Object> b, Set<String> keys) {
        for (String k : b.keySet()) if (k != 'event' && k != 'large' && k != 'what' && !keys.contains(k)) throw fail(400, 'bad_request');
    }
    public static Boolean yes(Map<String, Object> b, String k) {
        if (!(b.get(k) instanceof Boolean)) throw fail(400, 'bad_request');
        return (Boolean) b.get(k);
    }
    /** One line, or null when blank. Too long is refused, never cut. */
    public static String line(Map<String, Object> b, String k, Integer max) {
        Object o = b.get(k);
        if (o == null) return null;
        if (!(o instanceof String) || ((String) o).trim().length() > max) throw fail(400, 'bad_' + k);
        return WCF_AppEventSignups.clean((String) o, max);
    }
    public static String need(Map<String, Object> b, String k, Integer max) {
        String s = line(b, k, max);
        if (s == null) throw fail(400, 'bad_' + k);
        return s;
    }
    static String words(Map<String, Object> b, String k, Integer max) {
        Object o = b.get(k);
        if (o == null) return null;
        if (!(o instanceof String) || ((String) o).length() > max) throw fail(400, 'bad_' + k);
        return WCF_MemberEvents.text((String) o, max);
    }
    static String choice(Map<String, Object> b, String k, Schema.SObjectField f) {
        Object o = b.get(k);
        if (!(o instanceof String) || !WCF_AppEventSignups.choices(f).contains((String) o)) throw fail(400, 'bad_' + k);
        return (String) o;
    }
    static Decimal number(Map<String, Object> b, String k) {
        Object o = b.get(k);
        if (o == null) return null;
        if (!(o instanceof Integer || o instanceof Long || o instanceof Decimal || o instanceof Double)) throw fail(400, 'bad_' + k);
        return Decimal.valueOf(String.valueOf(o));
    }
    static Integer whole(Map<String, Object> b, String k, Integer min, Integer max) {
        Decimal d = number(b, k);
        if (d != null && (d != d.setScale(0, RoundingMode.DOWN) || d < min || d > max)) throw fail(400, 'bad_' + k);
        return d == null ? null : d.intValue();
    }
    static Decimal money(Map<String, Object> b) {
        Decimal d = number(b, 'amount');
        if (d == null || d <= 0 || d > 1000000 || d != d.setScale(2, RoundingMode.DOWN)) throw fail(400, 'bad_amount');
        return d;
    }
    /** The day money moved: within five years, never ahead. */
    static Date past(Map<String, Object> b) {
        Date d, today = WCF_AppApi.todayEt();
        try { d = Date.valueOf((String) b.get('on')); } catch (Exception e) { d = null; }
        if (d == null || d > today || d < today.addYears(-5)) throw fail(400, 'bad_on');
        return d;
    }

    // =========================== helpers ===========================
    static String route(String uri) { return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfeventplan/v1/').removeEnd('/').toLowerCase(); }
    public static Id toId(Object raw, Schema.SObjectType t) { return WCF_AppEventSignups.toId(raw, t); }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) { WCF_AppEventSignups.send(status, body); }
}
