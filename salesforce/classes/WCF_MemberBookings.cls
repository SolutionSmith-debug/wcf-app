/**
 * WCF_MemberBookings: "Book a time" in the member's side of the WCF web app (Seth, Dec 31 2026: "Members should be able to request a
 * booking with general times that work best for them, and then back office personnel can select if/when they're going to meet, and at
 * that point the member will then see who they're booked with by the first name").
 *
 *   GET  /services/apexrest/wcfmemberbookings/v1/mine?contact=     what they can ask for, and what they asked for and have
 *   POST /services/apexrest/wcfmemberbookings/v1/ask    {contact, kind, good, note, saveKey}   good: ["Tue AM", "Thu Eve"]
 *   POST /services/apexrest/wcfmemberbookings/v1/again  {contact, id, was, good, note}   other times; was: the time their page showed, or null
 *   POST /services/apexrest/wcfmemberbookings/v1/cancel {contact, id}
 *
 * And for the app itself, about nobody the app can name:
 *   GET  /services/apexrest/wcfmemberbookings/v1/google   what goes on WCF's Google calendar: what and when, never who
 *   POST /services/apexrest/wcfmemberbookings/v1/remind   {} the reminders to send now, each given out once
 *
 * WCF_Bookings has the rules. "hosts" (when staff take calls) and who takes a call come as a code and a login: the app turns the first
 * into which parts of the week usually have someone, and the second into a first name once a time is set, and gives the browser nothing
 * else. A member never learns who else asked, why no time works, or anyone's hours. A watch phrase in a note (WCF_Forum's list) only
 * tells the app to show the writer the crisis lines.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so it runs
 * without sharing on purpose. The app takes the Contact from the signed-in member's own session and checks it on every answer. Contract
 * mirrored in the app's worker/member-booking.ts and worker/google-calendar.ts.
 */
@RestResource(urlMapping='/wcfmemberbookings/v1/*')
global without sharing class WCF_MemberBookings {
    static final String BASE = '/wcfmemberbookings/v1/';
    /** How far back and ahead WCF's Google calendar is kept in step. */
    public static final Integer GOOGLE_BACK = 7, GOOGLE_AHEAD = 90;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r == 'google') {
                Date today = WCF_Fitness.today();
                WCF_Fitness.send(200, new Map<String, Object>{ 'from' => WCF_Fitness.day(today.addDays(-GOOGLE_BACK)), 'to' => WCF_Fitness.day(today.addDays(GOOGLE_AHEAD)),
                    'items' => WCF_Bookings.forGoogle(today.addDays(-GOOGLE_BACK), today.addDays(GOOGLE_AHEAD)), 'meetings' => WCF_Schedules.forGoogle(today.addDays(-GOOGLE_BACK), today.addDays(GOOGLE_AHEAD)) });
                return;
            }
            if (r != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(req.params.get('contact'));
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(cid));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberBookings', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'ask' && r != 'again' && r != 'cancel' && r != 'remind') throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            if (r == 'remind') { WCF_Fitness.send(200, new Map<String, Object>{ 'reminders' => WCF_Bookings.remind() }); return; }
            Id cid = who(b.get('contact')), bid;
            if (r == 'ask') bid = WCF_Bookings.ask(cid, b.get('kind'), b.get('good'), b.get('note'), b.get('saveKey'));
            else if (r == 'again') bid = WCF_Bookings.again(cid, b.get('id'), b.get('was'), b.get('good'), b.get('note'));
            else bid = WCF_Bookings.cancel(cid, b.get('id'));
            Map<String, Object> out = mine(cid);
            out.put('saved', bid);
            if (r != 'cancel') {
                WCF_Forum.Config cfg = WCF_Forum.config();
                String note = WCF_Fitness.text(b.get('note'), WCF_Bookings.NOTE_MAX);
                out.put('support', cfg.supportNote && note != null && WCF_Forum.watched(note, cfg.phrases));
            }
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberBookings', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        return cid;
    }

    static Map<String, Object> mine(Id cid) {
        List<Object> kinds = new List<Object>(), rows = new List<Object>();
        for (WCF_Booking_Kind__c k : WCF_Bookings.kindsFor(cid))
            kinds.add(new Map<String, Object>{ 'id' => k.Id, 'name' => k.Name, 'about' => k.About__c, 'how' => k.How__c, 'minutes' => k.Minutes__c.intValue(), 'track' => k.Track__c });
        for (WCF_Booking__c b : WCF_Bookings.ahead(cid)) {
            Boolean set0 = b.Status__c == WCF_Bookings.BOOKED;
            Map<String, Object> row = new Map<String, Object>{ 'id' => b.Id, 'kindId' => b.Kind__c, 'name' => b.Kind__r.Name, 'how' => b.Kind__r.How__c, 'status' => b.Status__c, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c),
                'minutes' => b.Minutes__c.intValue(), 'good' => WCF_Bookings.good(b.Good_Times__c), 'note' => b.Note__c };
            if (set0) row.putAll(new Map<String, Object>{ 'link' => b.Kind__r.How__c == 'zoom' ? b.Link__c : null, 'host' => b.Host_Key__c, 'hostLogin' => b.Host_Login__c, 'hostFirst' => b.Host_Login__r.FirstName });
            rows.add(row);
        }
        return new Map<String, Object>{ 'contactId' => cid, 'kinds' => kinds, 'bookings' => rows, 'hosts' => kinds.isEmpty() ? new List<Object>() : WCF_Schedules.hosts() };
    }
}
