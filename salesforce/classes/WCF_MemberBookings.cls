/**
 * WCF_MemberBookings: "Book a time" in the member's side of the WCF web app (Seth, Dec 31 2026: "Add scheduler function for users").
 * A member picks a kind of call and a time that is open, and it is theirs at once. They can move it or call it off themselves.
 *
 *   GET  /services/apexrest/wcfmemberbookings/v1/mine?contact=               what they can book, and what they have booked
 *   GET  /services/apexrest/wcfmemberbookings/v1/times?contact=&kind=[&moving=]   the open times of one kind
 *   POST /services/apexrest/wcfmemberbookings/v1/book   {contact, kind, startsAt, note, saveKey}
 *   POST /services/apexrest/wcfmemberbookings/v1/move   {contact, id, startsAt}
 *   POST /services/apexrest/wcfmemberbookings/v1/cancel {contact, id}
 *
 * And for the app itself, about nobody the app can name:
 *   GET  /services/apexrest/wcfmemberbookings/v1/google   what goes on WCF's Google calendar: what and when, never who
 *   POST /services/apexrest/wcfmemberbookings/v1/remind   {} the reminders to send now, each given out once
 *
 * WCF_Bookings has the rules. A member never learns who else booked, why no time is open, or who at WCF will call: "WCF". A watch
 * phrase in a note (WCF_Forum's list) only tells the app to show the writer the crisis lines. The answer to a save has "email": where
 * the app may write to them, or null. The app never gives it to the browser.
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
                    'items' => WCF_Bookings.forGoogle(today.addDays(-GOOGLE_BACK), today.addDays(GOOGLE_AHEAD)) });
                return;
            }
            if (r != 'mine' && r != 'times') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(req.params.get('contact'));
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, r == 'mine' ? mine(cid) : times(cid, req.params.get('kind'), req.params.get('moving')));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberBookings', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'book' && r != 'move' && r != 'cancel' && r != 'remind') throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            if (r == 'remind') { WCF_Fitness.send(200, new Map<String, Object>{ 'reminders' => WCF_Bookings.remind() }); return; }
            Id cid = who(b.get('contact')), bid;
            if (r == 'book') bid = WCF_Bookings.book(cid, b.get('kind'), b.get('startsAt'), b.get('note'), b.get('saveKey'));
            else if (r == 'move') bid = WCF_Bookings.move(cid, b.get('id'), b.get('startsAt'));
            else bid = WCF_Bookings.cancel(cid, b.get('id'));
            Map<String, Object> out = mine(cid);
            out.put('saved', bid);
            out.put('email', WCF_Bookings.mailbox(cid));
            if (r == 'book') {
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
            kinds.add(new Map<String, Object>{ 'id' => k.Id, 'name' => k.Name, 'about' => k.About__c, 'how' => k.How__c, 'minutes' => k.Minutes__c.intValue() });
        for (WCF_Booking__c b : WCF_Bookings.ahead(cid)) {
            Boolean stands = b.Status__c == WCF_Bookings.BOOKED;
            rows.add(new Map<String, Object>{ 'id' => b.Id, 'kindId' => b.Kind__c, 'name' => b.Kind__r.Name, 'how' => b.Kind__r.How__c, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c),
                'minutes' => b.Minutes__c.intValue(), 'off' => !stands, 'link' => stands && b.Kind__r.How__c == 'zoom' ? b.Kind__r.Link__c : null, 'note' => b.Note__c });
        }
        return new Map<String, Object>{ 'contactId' => cid, 'kinds' => kinds, 'bookings' => rows };
    }

    static Map<String, Object> times(Id cid, String kind, String moving) {
        WCF_Booking_Kind__c k = WCF_Bookings.kindFor(cid, kind);
        Id except;
        if (moving != null) {
            Id bid = WCF_Fitness.idOf(moving, WCF_Booking__c.SObjectType);
            // Its own time doesn't stand in its way. Someone else's booking is never named here.
            if (bid == null || [SELECT COUNT() FROM WCF_Booking__c WHERE Id = :bid AND Contact__c = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
            except = bid;
        }
        List<String> out = new List<String>();
        for (Datetime t : WCF_Bookings.open(k, except)) out.add(WCF_Bookings.iso(t));
        return new Map<String, Object>{ 'contactId' => cid, 'kindId' => k.Id, 'times' => out };
    }
}
