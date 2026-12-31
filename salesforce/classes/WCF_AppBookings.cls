/**
 * WCF_AppBookings: the Calendar page in the Team Room (Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for
 * back office"): what members booked, class nights, WCF's events and training sessions on one calendar, and what can be booked when.
 *
 *   GET  /services/apexrest/wcfapp/v1/bookings/calendar?from=&to=   everything between two days, 62 at most
 *   GET  /services/apexrest/wcfapp/v1/bookings/list                 bookings to come, to settle, and lately settled
 *   GET  /services/apexrest/wcfapp/v1/bookings/setup                the kinds of booking, and closed times to come
 *   POST /services/apexrest/wcfapp/v1/bookings/settle {id, was, status}    how it went: Done or Missed
 *   POST /services/apexrest/wcfapp/v1/bookings/cancel {id}
 *   POST /services/apexrest/wcfapp/v1/bookings/move   {id, was, startsAt}
 *   POST /services/apexrest/wcfapp/v1/bookings/kind   {id, rev, name, about, track, who, how, link, minutes, hours, notice, ahead, on}   (admins)
 *   POST /services/apexrest/wcfapp/v1/bookings/close  {startsAt, endsAt, track, reason}
 *   POST /services/apexrest/wcfapp/v1/bookings/reopen {id}
 *
 * Who: a track sees and works its own bookings; someone on no track the ones whose program they can read, and leadership's are for any
 * admin (WCF_Admins). The Class facilitator track has none of this. Nobody gets a booking they made themselves as a participant. Class
 * nights and events in the app are for everyone here: they name nobody. No permission set opens the objects, so the inner class reads
 * and writes in system mode, after those checks.
 *
 * waiting() is what WCF_AppTodo shows: who and when, never their note. A save's answer has "email": where the app may write to the
 * person, or null. The app never gives it to the browser. Never an agent tool. Access: the WCF_App_User permission set. Contract
 * mirrored in the app's worker/bookings.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/bookings/*')
global with sharing class WCF_AppBookings {
    static final String BASE = '/wcfapp/v1/bookings/';
    static final Integer RANGE_MAX = 62, BACK_DAYS = 60, REASON_MAX = 80, CLOSED_MAX_DAYS = 120, MOVE_DAYS = 365;
    static final Set<String> POSTS = new Set<String>{ 'settle', 'cancel', 'move', 'kind', 'close', 'reopen' };
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'calendar' && r != 'list' && r != 'setup') throw WCF_Fitness.stop(404, 'not_found');
            Set<String> mine = tracks();
            WCF_Fitness.send(200, r == 'calendar' ? calendar(mine, req.params.get('from'), req.params.get('to')) : r == 'list' ? bookings(mine) : setup(mine));
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppBookings', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!POSTS.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            Set<String> mine = tracks();
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Fitness.send(200, r == 'kind' ? kind(mine, b) : r == 'close' ? close(mine, b) : r == 'reopen' ? reopen(mine, b) : change(mine, r, b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppBookings', e);
        }
    }

    /** Whose bookings the signed-in person works with. */
    static Set<String> held() {
        Set<String> out = new Set<String>();
        if (WCF_AppTracks.classesOnly()) return out;
        for (String t : new List<String>{ WCF_AppTracks.RESILIENCY, WCF_AppTracks.K9, WCF_AppTracks.COMMUNITY }) if (WCF_AppTracks.opens(t)) out.add(t);
        if (WCF_Admins.me()) out.add(WCF_Bookings.LEADERSHIP);
        return out;
    }
    static Set<String> tracks() {
        Set<String> out = held();
        if (out.isEmpty()) throw WCF_Fitness.stop(403, 'forbidden');
        return out;
    }

    /** Today's bookings, and the ones that are over with nothing said about how they went. Null for someone who has no bookings. */
    public static List<Object> waiting() {
        Set<String> mine = held();
        if (mine.isEmpty()) return null;
        List<Object> rows = new List<Object>();
        Datetime tonight = WCF_Bookings.et(WCF_Fitness.today().addDays(1), 0);
        for (WCF_Booking__c b : SYS.open(mine, tonight)) {
            if (WCF_AppSafety.isOwn(b.Contact__c)) continue;
            // contactId: for the app alone, which leaves out the person using a shared login when it is their own.
            rows.add(new Map<String, Object>{ 'id' => b.Id, 'contactId' => b.Contact__c, 'who' => b.Contact__r.Name, 'kind' => b.Kind__r.Name, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c), 'over' => WCF_Bookings.ends(b) <= System.now() });
        }
        return rows;
    }

    // =========================== the calendar ===========================

    static Map<String, Object> calendar(Set<String> mine, String fromRaw, String toRaw) {
        Date a = WCF_Fitness.dayOf(fromRaw), b = WCF_Fitness.dayOf(toRaw);
        if (b < a || a.daysBetween(b) >= RANGE_MAX) throw WCF_Fitness.stop(400, 'bad_details');
        Datetime a0 = WCF_Bookings.et(a, 0), b0 = WCF_Bookings.et(b.addDays(1), 0);
        List<Object> items = new List<Object>();
        for (WCF_Booking__c x : SYS.between(mine, a0, b0)) {
            if (WCF_AppSafety.isOwn(x.Contact__c)) continue;
            Map<String, Object> i = WCF_Bookings.item('booking', x.Id, x.Kind__r.Name, x.Starts_At__c, WCF_Bookings.ends(x), WCF_Bookings.dayEt(x.Starts_At__c), null, '');
            i.putAll(new Map<String, Object>{ 'personId' => x.Contact__c, 'person' => x.Contact__c == null ? null : x.Contact__r.Name, 'how' => x.Kind__r.How__c, 'status' => x.Status__c });
            items.add(i);
        }
        if (mine.contains(WCF_AppTracks.K9)) for (WCF_Training_Session__c s : SYS.sessions(a0, b0)) {
            if (WCF_AppSafety.isOwn(s.Handler__c)) continue;
            Map<String, Object> i = WCF_Bookings.item('session', s.Id, 'One-on-one training', s.Starts_At__c, s.Starts_At__c.addMinutes(s.Minutes__c == null ? 60 : s.Minutes__c.intValue()), WCF_Bookings.dayEt(s.Starts_At__c), null, '');
            i.putAll(new Map<String, Object>{ 'personId' => s.Handler__c, 'person' => s.Handler__c == null ? null : s.Handler__r.Name });
            items.add(i);
        }
        for (WCF_Booking_Closed__c c : SYS.closed(mine, a0, b0)) {
            Map<String, Object> i = WCF_Bookings.item('closed', c.Id, 'No bookings', c.Starts_At__c, c.Ends_At__c, WCF_Bookings.dayEt(c.Starts_At__c), null, '');
            i.putAll(new Map<String, Object>{ 'track' => c.Track__c, 'reason' => c.Reason__c });
            items.add(i);
        }
        items.addAll(WCF_Bookings.shared(a, b));
        return new Map<String, Object>{ 'today' => WCF_Fitness.day(WCF_Fitness.today()), 'from' => WCF_Fitness.day(a), 'to' => WCF_Fitness.day(b), 'admin' => WCF_Admins.me(), 'items' => items };
    }

    // =========================== bookings ===========================

    static Map<String, Object> bookings(Set<String> mine) {
        List<Object> rows = new List<Object>();
        for (WCF_Booking__c b : SYS.all(mine)) if (!WCF_AppSafety.isOwn(b.Contact__c)) rows.add(told(b));
        return new Map<String, Object>{ 'bookings' => rows };
    }
    static Map<String, Object> told(WCF_Booking__c b) {
        return new Map<String, Object>{ 'id' => b.Id, 'personId' => b.Contact__c, 'person' => b.Contact__c == null ? null : b.Contact__r.Name, 'phone' => b.Contact__c == null ? null : WCF_Bookings.phone(b.Contact__r),
            'kind' => b.Kind__r.Name, 'track' => b.Kind__r.Track__c, 'how' => b.Kind__r.How__c, 'link' => b.Kind__r.How__c == 'zoom' ? b.Kind__r.Link__c : null, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c),
            'minutes' => b.Minutes__c.intValue(), 'note' => b.Note__c, 'status' => b.Status__c, 'cancelledBy' => b.Cancelled_By__c, 'bookedOn' => WCF_Bookings.iso(b.CreatedDate) };
    }

    static Map<String, Object> change(Set<String> mine, String step, Map<String, Object> b) {
        Id bid = WCF_Fitness.idOf(b.get('id'), WCF_Booking__c.SObjectType);
        if (bid == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Booking__c x = SYS.one(bid);
        if (x == null || !mine.contains(x.Kind__r.Track__c) || WCF_AppSafety.isOwn(x.Contact__c)) throw WCF_Fitness.stop(404, 'not_found');
        // The team first, so this never waits on someone who is booking while they wait on it.
        WCF_Bookings.hold(x.Kind__r.Track__c);
        x = SYS.held(bid);
        Boolean tell = false;
        if (step == 'settle') {
            String was = WCF_Fitness.text(b.get('was'), 12), status = WCF_Fitness.text(b.get('status'), 12);
            if (status != WCF_Bookings.DONE && status != WCF_Bookings.MISSED) throw WCF_Fitness.stop(400, 'bad_details');
            if (x.Status__c != was || was == WCF_Bookings.CANCELLED) throw WCF_Fitness.stop(409, 'changed');
            if (x.Starts_At__c > System.now()) throw WCF_Fitness.stop(409, 'not_yet');
            SYS.save(new WCF_Booking__c(Id = bid, Status__c = status));
        } else {
            if (step == 'cancel' && x.Status__c == WCF_Bookings.CANCELLED) return after(bid, false);
            if (x.Status__c != WCF_Bookings.BOOKED) throw WCF_Fitness.stop(409, 'changed');
            if (step == 'cancel') SYS.save(new WCF_Booking__c(Id = bid, Status__c = WCF_Bookings.CANCELLED, Cancelled_By__c = 'WCF'));
            else {
                Datetime starts = WCF_Bookings.moment(b.get('startsAt')), now = System.now();
                if (starts == x.Starts_At__c) return after(bid, false);
                if (WCF_Bookings.iso(x.Starts_At__c) != b.get('was')) throw WCF_Fitness.stop(409, 'changed');
                if (starts <= now || starts > now.addDays(MOVE_DAYS)) throw WCF_Fitness.stop(400, 'bad_time');
                if (!WCF_Bookings.free(x.Kind__r.Track__c, starts, x.Minutes__c.intValue(), bid)) throw WCF_Fitness.stop(409, 'taken');
                SYS.save(new WCF_Booking__c(Id = bid, Starts_At__c = starts, Reminded_On__c = null));
            }
            // One whose time had gone by is only being tidied up: nobody is told about it.
            tell = WCF_Bookings.ends(x) > System.now() || step == 'move';
        }
        return after(bid, tell);
    }
    static Map<String, Object> after(Id bid, Boolean tell) {
        WCF_Booking__c b = SYS.one(bid);
        return new Map<String, Object>{ 'booking' => told(b), 'tell' => tell, 'email' => tell && b.Contact__c != null ? WCF_Bookings.mailbox(b.Contact__c) : null };
    }

    // =========================== what can be booked ===========================

    static Map<String, Object> setup(Set<String> mine) {
        List<Object> kinds = new List<Object>(), closed = new List<Object>();
        for (WCF_Booking_Kind__c k : SYS.kinds(mine)) kinds.add(shape(k));
        for (WCF_Booking_Closed__c c : SYS.closed(mine, System.now(), System.now().addDays(MOVE_DAYS * 2)))
            closed.add(new Map<String, Object>{ 'id' => c.Id, 'startsAt' => WCF_Bookings.iso(c.Starts_At__c), 'endsAt' => WCF_Bookings.iso(c.Ends_At__c), 'track' => c.Track__c, 'reason' => c.Reason__c });
        return new Map<String, Object>{ 'admin' => WCF_Admins.me(), 'tracks' => new List<String>(mine), 'kinds' => kinds, 'closed' => closed };
    }
    static Map<String, Object> shape(WCF_Booking_Kind__c k) {
        List<Object> hours = new List<Object>();
        for (WCF_Bookings.Window w : WCF_Bookings.windows(k.Hours__c)) hours.add(new Map<String, Object>{ 'day' => w.day, 'from' => WCF_Bookings.hm(w.start), 'to' => WCF_Bookings.hm(w.finish) });
        return new Map<String, Object>{ 'id' => k.Id, 'rev' => rev(k), 'name' => k.Name, 'about' => k.About__c, 'track' => k.Track__c, 'who' => k.Who__c, 'how' => k.How__c, 'link' => k.Link__c,
            'minutes' => k.Minutes__c.intValue(), 'hours' => hours, 'notice' => k.Notice_Hours__c.intValue(), 'ahead' => k.Days_Ahead__c.intValue(), 'on' => k.On__c };
    }
    /** What a page could be about to overwrite. */
    static String rev(WCF_Booking_Kind__c k) {
        String all = JSON.serialize(new List<Object>{ k.Name, k.About__c, k.Track__c, k.Who__c, k.How__c, k.Link__c, k.Minutes__c.intValue(), k.Hours__c, k.Notice_Hours__c.intValue(), k.Days_Ahead__c.intValue(), k.On__c });
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(all))).left(32);
    }

    static Map<String, Object> kind(Set<String> mine, Map<String, Object> b) {
        if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden');
        String name = WCF_Fitness.text(b.get('name'), 60), about = WCF_Fitness.text(b.get('about'), 200), track = WCF_Fitness.text(b.get('track'), 12), who = WCF_Fitness.text(b.get('who'), 12),
            how = WCF_Fitness.text(b.get('how'), 8), link = WCF_Fitness.text(b.get('link'), 255);
        Integer minutes = WCF_Fitness.whole(b.get('minutes'), 15, 60);
        if (name == null || !(b.get('on') instanceof Boolean) || !WCF_Bookings.TRACKS.contains(track) || !WCF_Bookings.WHO.contains(who) || !WCF_Bookings.HOW.contains(how) || !WCF_Bookings.LENGTHS.contains(minutes))
            throw WCF_Fitness.stop(400, 'bad_details');
        if (!mine.contains(track)) throw WCF_Fitness.stop(403, 'forbidden');
        if (how == 'phone') link = null;
        else if (!WCF_Bookings.joins(link)) throw WCF_Fitness.stop(400, 'bad_link');
        WCF_Booking_Kind__c k = new WCF_Booking_Kind__c(Name = name, About__c = about, Track__c = track, Who__c = who, How__c = how, Link__c = link, Minutes__c = minutes, Hours__c = WCF_Bookings.hoursText(b.get('hours'), minutes),
            Notice_Hours__c = WCF_Fitness.whole(b.get('notice'), 0, 336), Days_Ahead__c = WCF_Fitness.whole(b.get('ahead'), 1, WCF_Bookings.AHEAD_MAX), On__c = (Boolean) b.get('on'));
        if (k.On__c && k.Hours__c == null) throw WCF_Fitness.stop(400, 'bad_hours');
        if (b.get('id') != null) {
            k.Id = WCF_Fitness.idOf(b.get('id'), WCF_Booking_Kind__c.SObjectType);
            if (k.Id == null) throw WCF_Fitness.stop(400, 'bad_details');
            WCF_Booking_Kind__c now = SYS.kind(k.Id);
            if (now == null || !mine.contains(now.Track__c)) throw WCF_Fitness.stop(404, 'not_found');
            // Saved already, and the answer was lost.
            if (rev(now) == rev(k)) return setup(mine);
            if (rev(now) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
            // Whose it is decides who sees what is booked, so it stays as it was made.
            if (now.Track__c != track) throw WCF_Fitness.stop(400, 'bad_details');
        }
        if (SYS.named(name, k.Id)) throw WCF_Fitness.stop(409, 'same_name');
        SYS.saveKind(k);
        return setup(mine);
    }

    static Map<String, Object> close(Set<String> mine, Map<String, Object> b) {
        Datetime a = WCF_Bookings.moment(b.get('startsAt')), z = WCF_Bookings.moment(b.get('endsAt'));
        String track = WCF_Fitness.text(b.get('track'), 12), reason = WCF_Fitness.text(b.get('reason'), REASON_MAX);
        if (track == null ? !WCF_Admins.me() : !mine.contains(track)) throw WCF_Fitness.stop(403, 'forbidden');
        if (z <= a || z <= System.now() || a > System.now().addDays(MOVE_DAYS) || z > a.addDays(CLOSED_MAX_DAYS)) throw WCF_Fitness.stop(400, 'bad_time');
        SYS.addClosed(a, z, track, reason);
        Map<String, Object> out = setup(mine);
        // What was booked before stays booked. Staff are told how many, so they can move or cancel them.
        Integer n = 0;
        for (WCF_Booking__c x : SYS.between(track == null ? mine : new Set<String>{ track }, a.addMinutes(-90), z)) if (x.Status__c == WCF_Bookings.BOOKED && WCF_Bookings.ends(x) > a) n++;
        out.put('booked', n);
        return out;
    }
    static Map<String, Object> reopen(Set<String> mine, Map<String, Object> b) {
        Id cid = WCF_Fitness.idOf(b.get('id'), WCF_Booking_Closed__c.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Booking_Closed__c c = SYS.oneClosed(cid);
        if (c != null) {
            if (c.Track__c == null ? !WCF_Admins.me() : !mine.contains(c.Track__c)) throw WCF_Fitness.stop(403, 'forbidden');
            SYS.dropClosed(c);
        }
        return setup(mine);
    }

    /** No permission set opens the objects. Every caller has passed the check for what it asks. */
    without sharing class Rows {
        final String READ = 'SELECT ' + WCF_Bookings.FIELDS + ', Contact__r.Name, Contact__r.MobilePhone, Contact__r.Phone, Contact__r.HomePhone FROM WCF_Booking__c ';
        List<WCF_Booking__c> between(Set<String> tracks, Datetime a, Datetime z) {
            String off = WCF_Bookings.CANCELLED;
            return Database.query(READ + 'WHERE Kind__r.Track__c IN :tracks AND Status__c != :off AND Starts_At__c >= :a AND Starts_At__c < :z ORDER BY Starts_At__c LIMIT 1000');
        }
        /** Still booked and starting before then. */
        List<WCF_Booking__c> open(Set<String> tracks, Datetime z) {
            String booked = WCF_Bookings.BOOKED;
            return Database.query(READ + 'WHERE Kind__r.Track__c IN :tracks AND Status__c = :booked AND Contact__c != null AND Starts_At__c < :z ORDER BY Starts_At__c LIMIT 200');
        }
        List<WCF_Booking__c> all(Set<String> tracks) {
            String booked = WCF_Bookings.BOOKED;
            Datetime a = System.now().addDays(-BACK_DAYS);
            return Database.query(READ + 'WHERE Kind__r.Track__c IN :tracks AND (Status__c = :booked OR Starts_At__c > :a) ORDER BY Starts_At__c DESC LIMIT 1000');
        }
        WCF_Booking__c one(Id bid) {
            List<WCF_Booking__c> bs = Database.query(READ + 'WHERE Id = :bid');
            return bs.isEmpty() ? null : bs[0];
        }
        WCF_Booking__c held(Id bid) {
            List<WCF_Booking__c> bs = Database.query(READ + 'WHERE Id = :bid FOR UPDATE');
            if (bs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
            return bs[0];
        }
        void save(WCF_Booking__c b) { update b; }
        List<WCF_Training_Session__c> sessions(Datetime a, Datetime z) {
            return [SELECT Id, Handler__c, Handler__r.Name, Starts_At__c, Minutes__c FROM WCF_Training_Session__c WHERE Status__c = :WCF_AppTrainingSessions.SCHEDULED AND Starts_At__c >= :a AND Starts_At__c < :z ORDER BY Starts_At__c LIMIT 300];
        }
        List<WCF_Booking_Closed__c> closed(Set<String> tracks, Datetime a, Datetime z) {
            return [SELECT Id, Starts_At__c, Ends_At__c, Track__c, Reason__c FROM WCF_Booking_Closed__c WHERE (Track__c = null OR Track__c IN :tracks) AND Starts_At__c < :z AND Ends_At__c > :a ORDER BY Starts_At__c LIMIT 200];
        }
        WCF_Booking_Closed__c oneClosed(Id cid) {
            List<WCF_Booking_Closed__c> cs = [SELECT Id, Track__c FROM WCF_Booking_Closed__c WHERE Id = :cid];
            return cs.isEmpty() ? null : cs[0];
        }
        /** The same stretch twice is one: a second press, or two people closing the same holiday. */
        void addClosed(Datetime a, Datetime z, String track, String reason) {
            if ([SELECT COUNT() FROM WCF_Booking_Closed__c WHERE Starts_At__c = :a AND Ends_At__c = :z AND Track__c = :track] == 0)
                insert new WCF_Booking_Closed__c(Starts_At__c = a, Ends_At__c = z, Track__c = track, Reason__c = reason);
        }
        void dropClosed(WCF_Booking_Closed__c c) { delete c; }
        List<WCF_Booking_Kind__c> kinds(Set<String> tracks) { return Database.query('SELECT ' + WCF_Bookings.KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE Track__c IN :tracks ORDER BY Name LIMIT 100'); }
        WCF_Booking_Kind__c kind(Id kid) {
            List<WCF_Booking_Kind__c> ks = Database.query('SELECT ' + WCF_Bookings.KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE Id = :kid FOR UPDATE');
            return ks.isEmpty() ? null : ks[0];
        }
        Boolean named(String name, Id besides) { return [SELECT COUNT() FROM WCF_Booking_Kind__c WHERE Name = :name AND Id != :besides] > 0; }
        void saveKind(WCF_Booking_Kind__c k) { upsert k; }
    }
}
