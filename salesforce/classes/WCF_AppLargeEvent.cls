/**
 * WCF_AppLargeEvent: planning a large WCF event, such as the annual gala, that runs as a full weekend of several events (Seth,
 * Dec 23 2026). Always as the signed-in staff member ("with sharing", USER_MODE). Needs WCF_Volunteer_Staff.
 *
 *   GET  /services/apexrest/wcflargeevent/v1/list                      every large event, and which events are in one
 *   GET  /services/apexrest/wcflargeevent/v1/one?large=<Plan Id>       everything about one
 *   GET  /services/apexrest/wcflargeevent/v1/file?large=<Id>&file=<Id> a receipt or a picture of the whole event
 *   POST /services/apexrest/wcflargeevent/v1/file?large=<Id>&cost=&name=&type=   body = the file
 *   POST /services/apexrest/wcflargeevent/v1/save    {"large", "what":"large|event|notes|role|cost|income", ...}; no "large" = a new one
 *   POST /services/apexrest/wcflargeevent/v1/remove  {"large", "what":"large|role|cost|income|file","id"}
 * Every save and remove answers with the whole large event again (removing the large event itself answers with the list).
 *
 * It is a WCF_Event_Plan__c with a Title__c and no campaign. The events in it are ordinary campaigns whose own plans point to
 * it (Part_Of__c), and each keeps its own sign-ups, tables, guests, door list, costs and receipts (WCF_AppEventPlan). What is
 * for the whole weekend hangs on the large event. An event marked Private never shows here, nor do its numbers.
 * Money in: only for the Development or Spending role, totals only. Nothing goes to QuickBooks.
 * Contract mirrored in the app's worker/large-event.ts.
 */
@RestResource(urlMapping='/wcflargeevent/v1/*')
global with sharing class WCF_AppLargeEvent {
    static final Integer MAX_EVENTS = 30, MAX_DAYS = 31;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            allowed();
            String r = route(req.requestURI);
            if (r == 'list') { send(all()); return; }
            if (r != 'one' && r != 'file') throw WCF_AppEventPlan.fail(404, 'not_found');
            WCF_Event_Plan__c p = largeOf(req.params.get('large'));
            if (r == 'one') { send(one(p.Id)); return; }
            Id f = WCF_AppEventPlan.toId(req.params.get('file'), ContentDocument.SObjectType);
            if (f == null || !WCF_AppEventPlan.fileIds(p).contains(f)) throw WCF_AppEventPlan.fail(404, 'not_found');
            WCF_AppEventPlan.sendFile(f, f);
        } catch (Exception e) { WCF_AppEventPlan.trouble(e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            allowed();
            String r = route(req.requestURI);
            if (r == 'file') {
                WCF_Event_Plan__c p = largeOf(req.params.get('large'));
                WCF_AppEventPlan.addFile(p, req, 'large');
                send(one(p.Id));
                return;
            }
            if ((r != 'save' && r != 'remove') || !req.params.isEmpty()) throw WCF_AppEventPlan.fail(404, 'not_found');
            Map<String, Object> b;
            try {
                b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString());
            } catch (Exception e) { throw WCF_AppEventPlan.fail(400, 'bad_json'); }
            String what = b.get('what') instanceof String ? (String) b.get('what') : null;
            WCF_Event_Plan__c p = r == 'save' && what == 'large' && b.get('large') == null ? null : largeOf(b.get('large'));
            if (r == 'save') {
                if (what == 'large') p = details(p, b);
                else if (what == 'event') part(p, b);
                else WCF_AppEventPlan.save(null, p, b);
            } else if (what == 'large') { drop(p, b); send(all()); return; }
            else if (what == 'role' || what == 'cost' || what == 'income' || what == 'file') WCF_AppEventPlan.remove(p, b);
            else throw WCF_AppEventPlan.fail(400, 'bad_request');
            send(one(p.Id));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppEventPlan.trouble(e);
        }
    }

    static void allowed() { if (!Schema.SObjectType.WCF_Event_Guest__c.isAccessible()) throw WCF_AppEventPlan.fail(403, 'forbidden'); }
    static String route(String uri) { return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcflargeevent/v1/').removeEnd('/').toLowerCase(); }
    static void send(Object body) { WCF_AppEventSignups.send(200, body); }
    public static WCF_Event_Plan__c largeOf(Object raw) {
        Id i = WCF_AppEventPlan.toId(raw, WCF_Event_Plan__c.SObjectType);
        List<WCF_Event_Plan__c> ps = [SELECT Id, Title__c, First_Day__c, Last_Day__c, Place__c, Notes__c, Part_Of__c FROM WCF_Event_Plan__c
            WHERE Id = :i AND Title__c != null AND Campaign__c = null WITH USER_MODE LIMIT 1];
        if (i == null || ps.isEmpty()) throw WCF_AppEventPlan.fail(404, 'not_found');
        return ps[0];
    }
    static Map<String, Object> headOf(WCF_Event_Plan__c p) {
        return new Map<String, Object>{ 'id' => p.Id, 'name' => p.Title__c, 'start' => WCF_AppEventSignups.day(p.First_Day__c), 'end' => WCF_AppEventSignups.day(p.Last_Day__c), 'place' => p.Place__c };
    }

    // =========================== every large event ===========================
    static Map<String, Object> all() {
        List<Object> items = new List<Object>(), inOne = new List<Object>();
        Map<Id, Id> largeOfEvent = new Map<Id, Id>();
        for (WCF_Event_Plan__c x : [SELECT Campaign__c, Part_Of__c FROM WCF_Event_Plan__c WHERE Part_Of__c != null AND Campaign__c != null WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 500]) largeOfEvent.put(x.Campaign__c, x.Part_Of__c);
        Map<Id, Integer> n = new Map<Id, Integer>();
        for (Campaign c : WCF_AppEventSignups.findAll(largeOfEvent.keySet())) {
            Id big = largeOfEvent.get(c.Id);
            n.put(big, (n.containsKey(big) ? n.get(big) : 0) + 1);
            inOne.add(new Map<String, Object>{ 'eventId' => c.Id, 'largeId' => big });
        }
        for (WCF_Event_Plan__c p : [SELECT Id, Title__c, First_Day__c, Last_Day__c, Place__c FROM WCF_Event_Plan__c WHERE Title__c != null AND Campaign__c = null WITH USER_MODE ORDER BY First_Day__c DESC, CreatedDate LIMIT 200]) {
            Map<String, Object> o = headOf(p);
            o.put('events', n.containsKey(p.Id) ? n.get(p.Id) : 0);
            items.add(o);
        }
        return new Map<String, Object>{ 'today' => WCF_AppEventSignups.day(WCF_AppApi.todayEt()), 'items' => items, 'inOne' => inOne };
    }

    // =========================== one large event ===========================
    static Map<String, Object> one(Id pid) {
        WCF_Event_Plan__c p = largeOf(pid);
        // Plan -> its event. The large event's own plan has none.
        Map<Id, Id> planOfEvent = new Map<Id, Id>(), eventOfPlan = new Map<Id, Id>{ p.Id => null };
        Map<Id, WCF_Event_Plan__c> kids = new Map<Id, WCF_Event_Plan__c>([SELECT Id, Campaign__c, Tables_Shown__c FROM WCF_Event_Plan__c WHERE Part_Of__c = :pid AND Campaign__c != null WITH USER_MODE LIMIT :MAX_EVENTS]);
        for (WCF_Event_Plan__c k : kids.values()) planOfEvent.put(k.Campaign__c, k.Id);
        List<Campaign> cs = WCF_AppEventSignups.findAll(planOfEvent.keySet());
        for (Campaign c : cs) eventOfPlan.put(planOfEvent.get(c.Id), c.Id);
        Set<Id> plans = eventOfPlan.keySet().clone(), events = new Map<Id, Campaign>(cs).keySet();

        Map<Id, Map<String, Integer>> n = new Map<Id, Map<String, Integer>>();
        for (Id e : events) n.put(e, new Map<String, Integer>());
        Map<Id, Map<Id, Decimal>> here = WCF_AppEventSignups.hoursOn(events, null);
        for (CampaignMember m : [SELECT CampaignId, ContactId, Status FROM CampaignMember WHERE CampaignId IN :events AND ContactId != null WITH USER_MODE LIMIT 10000])
            WCF_AppEventPlan.add(n.get(m.CampaignId), WCF_AppEventSignups.stateOf(m.Status, here.containsKey(m.CampaignId) && here.get(m.CampaignId).containsKey(m.ContactId)));
        for (WCF_Event_Table__c t : [SELECT Event_Plan__c FROM WCF_Event_Table__c WHERE Event_Plan__c IN :plans WITH USER_MODE LIMIT 2000]) count(n, eventOfPlan.get(t.Event_Plan__c), 'tables');
        for (WCF_Event_Guest__c g : [SELECT Event_Plan__c, Contact__c, Table__c, Arrived_At__c FROM WCF_Event_Guest__c WHERE Event_Plan__c IN :plans WITH USER_MODE LIMIT 5000]) {
            if (g.Table__c != null) count(n, eventOfPlan.get(g.Event_Plan__c), 'seated');
            if (g.Contact__c == null && g.Arrived_At__c != null) count(n, eventOfPlan.get(g.Event_Plan__c), 'came_unnamed');
        }
        List<Object> parts = new List<Object>();
        for (Campaign c : cs) {
            Map<String, Integer> k = n.get(c.Id);
            parts.add(new Map<String, Object>{ 'event' => WCF_AppEventSignups.eventOut(c), 'time' => c.App_Time__c, 'place' => c.App_Place__c, 'signedUp' => num(k, 'signed_up') + num(k, 'came') + num(k, 'no_show'),
                'came' => num(k, 'came') + num(k, 'came_unnamed'), 'tables' => num(k, 'tables'), 'seated' => num(k, 'seated'), 'shown' => kids.get(planOfEvent.get(c.Id)).Tables_Shown__c });
        }

        List<Object> roles = new List<Object>(), costs = new List<Object>(), pictures = new List<Object>();
        for (WCF_Event_Role__c r : [SELECT Id, Event_Plan__c, Kind__c, Job__c, Person__c, Phone__c, Note__c FROM WCF_Event_Role__c WHERE Event_Plan__c IN :plans WITH USER_MODE ORDER BY CreatedDate, Name LIMIT 500])
            roles.add(new Map<String, Object>{ 'id' => r.Id, 'eventId' => eventOfPlan.get(r.Event_Plan__c), 'kind' => r.Kind__c, 'job' => r.Job__c, 'name' => r.Person__c, 'phone' => r.Phone__c, 'note' => r.Note__c });
        List<WCF_Event_Cost__c> xs = [SELECT Id, Event_Plan__c, Category__c, What__c, Vendor__c, Amount__c, Spent_On__c, CreatedBy.Name FROM WCF_Event_Cost__c WHERE Event_Plan__c IN :plans AND Removed__c = false
            WITH USER_MODE ORDER BY Spent_On__c, CreatedDate LIMIT 1000];
        Set<Id> holders = new Map<Id, WCF_Event_Cost__c>(xs).keySet().clone();
        holders.addAll(plans);
        Map<Id, List<Object>> files = WCF_AppEventPlan.filesOn(holders);
        for (WCF_Event_Cost__c x : xs) costs.add(new Map<String, Object>{ 'id' => x.Id, 'eventId' => eventOfPlan.get(x.Event_Plan__c), 'category' => x.Category__c, 'what' => x.What__c, 'vendor' => x.Vendor__c,
            'amount' => x.Amount__c, 'on' => WCF_AppEventSignups.day(x.Spent_On__c), 'by' => x.CreatedBy.Name, 'files' => files.containsKey(x.Id) ? files.get(x.Id) : new List<Object>() });
        for (Id i : plans) if (files.containsKey(i)) for (Object f : files.get(i)) {
            Map<String, Object> pic = (Map<String, Object>) f;
            pic.put('eventId', eventOfPlan.get(i));
            pictures.add(pic);
        }
        return new Map<String, Object>{ 'today' => WCF_AppEventSignups.day(WCF_AppApi.todayEt()), 'large' => headOf(p), 'notes' => p.Notes__c, 'events' => parts, 'roles' => roles, 'costs' => costs, 'pictures' => pictures,
            'categories' => WCF_AppEventSignups.choices(WCF_Event_Cost__c.Category__c), 'money' => WCF_AppEventPlan.canMoney() ? money(events, eventOfPlan) : null };
    }
    static void count(Map<Id, Map<String, Integer>> n, Id event, String k) { if (event != null) WCF_AppEventPlan.add(n.get(event), k); }
    static Integer num(Map<String, Integer> k, String s) { return k.containsKey(s) ? k.get(s) : 0; }

    /** What came in for each event in it, by kind, and the totals staff typed. */
    static Map<String, Object> money(Set<Id> events, Map<Id, Id> eventOfPlan) {
        Map<Id, Map<String, Decimal>> got = new Map<Id, Map<String, Decimal>>();
        for (WCF_Giving.Line l : WCF_Giving.ofCampaigns(events, AccessLevel.SYSTEM_MODE)) {
            if (l.problem != null || l.inKind || l.amount <= 0) continue;
            if (!got.containsKey(l.campaignId)) got.put(l.campaignId, new Map<String, Decimal>());
            Map<String, Decimal> g = got.get(l.campaignId);
            g.put(l.bucket, (g.containsKey(l.bucket) ? g.get(l.bucket) : 0) + l.amount);
        }
        List<Object> received = new List<Object>(), typed = new List<Object>();
        for (Id e : got.keySet()) received.add(new Map<String, Object>{ 'eventId' => e, 'received' => got.get(e) });
        for (WCF_Event_Income__c x : [SELECT Id, Event_Plan__c, What__c, Amount__c, Received_On__c FROM WCF_Event_Income__c WHERE Event_Plan__c IN :eventOfPlan.keySet() AND Removed__c = false WITH USER_MODE ORDER BY Received_On__c, CreatedDate LIMIT 500])
            typed.add(new Map<String, Object>{ 'id' => x.Id, 'eventId' => eventOfPlan.get(x.Event_Plan__c), 'what' => x.What__c, 'amount' => x.Amount__c, 'on' => WCF_AppEventSignups.day(x.Received_On__c) });
        return new Map<String, Object>{ 'events' => received, 'typed' => typed, 'more' => WCF_Giving.truncated };
    }

    // =========================== changing it ===========================
    /** Its name, days and place. p = null makes a new one. */
    static WCF_Event_Plan__c details(WCF_Event_Plan__c p, Map<String, Object> b) {
        WCF_AppEventPlan.only(b, new Set<String>{ 'name', 'start', 'end', 'place' });
        Date s = dayOf(b, 'start'), e = dayOf(b, 'end');
        if (e < s || s.daysBetween(e) > MAX_DAYS) throw WCF_AppEventPlan.fail(400, 'bad_end');
        WCF_Event_Plan__c x = new WCF_Event_Plan__c(Id = p == null ? null : p.Id, Title__c = WCF_AppEventPlan.need(b, 'name', 80), First_Day__c = s, Last_Day__c = e, Place__c = WCF_AppEventPlan.line(b, 'place', 120));
        if (p == null) Database.insert(x, AccessLevel.USER_MODE);
        else Database.update(x, AccessLevel.USER_MODE);
        return x;
    }
    /** Within three years either way: a slip in the year is caught. */
    static Date dayOf(Map<String, Object> b, String k) {
        Date d, today = WCF_AppApi.todayEt();
        try { d = Date.valueOf((String) b.get(k)); } catch (Exception e) { d = null; }
        if (d == null || d < today.addYears(-3) || d > today.addYears(3)) throw WCF_AppEventPlan.fail(400, 'bad_' + k);
        return d;
    }

    /** Put an event in it, or take one out. Taken out, an event keeps its tables and costs, and guests stop seeing its tables. */
    static void part(WCF_Event_Plan__c p, Map<String, Object> b) {
        WCF_AppEventPlan.only(b, new Set<String>{ 'eventId', 'add' });
        Campaign c = WCF_AppEventSignups.find(WCF_AppEventPlan.toId(b.get('eventId'), Campaign.SObjectType));
        if (c == null) throw WCF_AppEventPlan.fail(404, 'not_found');
        Boolean add = WCF_AppEventPlan.yes(b, 'add');
        WCF_Event_Plan__c x = add ? WCF_AppEventPlan.planFor(c) : WCF_AppEventPlan.planOf(c.Id);
        if (add) {
            if (x.Part_Of__c == p.Id) return;
            if (x.Part_Of__c != null) throw WCF_AppEventPlan.fail(409, 'in_another');
            if ([SELECT COUNT() FROM WCF_Event_Plan__c WHERE Part_Of__c = :p.Id WITH USER_MODE] >= MAX_EVENTS) throw WCF_AppEventPlan.fail(409, 'too_many');
            Database.update(new WCF_Event_Plan__c(Id = x.Id, Part_Of__c = p.Id), AccessLevel.USER_MODE);
        } else {
            if (x == null || x.Part_Of__c != p.Id) throw WCF_AppEventPlan.fail(404, 'not_found');
            Database.update(new WCF_Event_Plan__c(Id = x.Id, Part_Of__c = null, Tables_Shown__c = false), AccessLevel.USER_MODE);
        }
    }

    /** Only one made by mistake: with no events in it, and no cost, money or picture ever added, and nothing done or decided on its checklist. */
    static void drop(WCF_Event_Plan__c p, Map<String, Object> b) {
        WCF_AppEventPlan.only(b, new Set<String>());
        if ([SELECT COUNT() FROM WCF_Event_Plan__c WHERE Part_Of__c = :p.Id] > 0 || [SELECT COUNT() FROM WCF_Event_Cost__c WHERE Event_Plan__c = :p.Id] > 0
            || [SELECT COUNT() FROM WCF_Event_Income__c WHERE Event_Plan__c = :p.Id] > 0 || !WCF_AppEventPlan.fileIds(p).isEmpty() || WCF_AppEventChecklist.marked(p.Id)) throw WCF_AppEventPlan.fail(409, 'not_empty');
        Database.delete([SELECT Id FROM WCF_Event_Role__c WHERE Event_Plan__c = :p.Id WITH USER_MODE], AccessLevel.USER_MODE);
        WCF_AppEventChecklist.clear(p.Id);
        Database.delete(new WCF_Event_Plan__c(Id = p.Id), AccessLevel.USER_MODE);
    }
}
