/**
 * WCF_AppBookings: the Calendar page in the Team Room (Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for
 * back office"): what members asked for and what is set, class nights, WCF's events and training sessions on one calendar.
 *
 *   GET  /services/apexrest/wcfapp/v1/bookings/calendar?from=&to=   everything between two days, 62 at most
 *   GET  /services/apexrest/wcfapp/v1/bookings/list                 asked for, to come, to settle, and lately settled
 *   GET  /services/apexrest/wcfapp/v1/bookings/setup                the kinds of call, and closed times to come
 *   POST /services/apexrest/wcfapp/v1/bookings/set    {id, rev, startsAt, host, login, link}   the day and time, and who takes it
 *   POST /services/apexrest/wcfapp/v1/bookings/settle {id, was, status}    how it went: Done or Missed. One asked for: Done, they talked
 *   POST /services/apexrest/wcfapp/v1/bookings/cancel {id, rev}            one that is set; one asked for: WCF has no time that works
 *   POST /services/apexrest/wcfapp/v1/bookings/kind   {id, rev, name, about, track, who, how, minutes, on}   (admins)
 *   POST /services/apexrest/wcfapp/v1/bookings/close  {startsAt, endsAt, track, reason}
 *   POST /services/apexrest/wcfapp/v1/bookings/reopen {id}
 *
 * track and who in a kind are one or several, "resiliency;k9" (Seth, Dec 31 2026: "Should be a checkbox selection so you can select
 * multiple"): every team named sees and works those bookings.
 *
 * Who: a track sees and works its own bookings; someone on no track the ones whose program they can read, and leadership's are for any
 * admin (WCF_Admins). The Class facilitator track has none of this. Nobody gets a booking they asked for themselves as a participant.
 * Class nights and events in the app are for everyone here: they name nobody. No permission set opens the objects, so the inner class
 * reads and writes in system mode, after those checks.
 *
 * host is whoever takes the call: a code the app makes for each person who signs in, and their staff login (WCF_Schedules). The person
 * who asked sees a first name, once a time is set. Any day and time ahead can be set, also outside anyone's hours, but never two calls
 * at once for one person.
 *
 * waiting() is what WCF_AppTodo shows: who and when, never their note. A save's answer has "tell" (what the person should hear) and
 * "email": where the app may write to them, or null. The app never gives it to the browser. Never an agent tool. Access: the
 * WCF_App_User permission set. Contract mirrored in the app's worker/bookings.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/bookings/*')
global with sharing class WCF_AppBookings {
    static final String BASE = '/wcfapp/v1/bookings/';
    static final Integer RANGE_MAX = 62, BACK_DAYS = 60, REASON_MAX = 80, CLOSED_MAX_DAYS = 120, MOVE_DAYS = 365;
    static final Set<String> POSTS = new Set<String>{ 'set', 'settle', 'cancel', 'kind', 'close', 'reopen' };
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
    public static Set<String> held() {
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

    /**
     * What someone asked for and nobody has answered, today's calls, and the ones that are over with nothing said about how they went.
     * Null for someone who has no bookings.
     */
    public static List<Object> waiting() {
        Set<String> mine = held();
        if (mine.isEmpty()) return null;
        List<Object> rows = new List<Object>();
        Datetime tonight = WCF_Bookings.et(WCF_Fitness.today().addDays(1), 0);
        for (WCF_Booking__c b : SYS.open(mine, tonight)) {
            if (WCF_AppSafety.isOwn(b.Contact__c)) continue;
            Boolean asked = b.Status__c == WCF_Bookings.ASKED;
            // contactId and host: for the app alone, which leaves out what isn't for the person using a shared login.
            rows.add(new Map<String, Object>{ 'id' => b.Id, 'contactId' => b.Contact__c, 'who' => b.Contact__r.Name, 'kind' => b.Kind__r.Name, 'asked' => asked, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c),
                'over' => !asked && WCF_Bookings.ends(b) <= System.now(), 'host' => b.Host_Key__c, 'since' => WCF_Bookings.iso(b.CreatedDate) });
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
            i.putAll(new Map<String, Object>{ 'personId' => x.Contact__c, 'person' => x.Contact__c == null ? null : x.Contact__r.Name, 'how' => x.Kind__r.How__c, 'status' => x.Status__c, 'host' => x.Host_Key__c, 'hostLogin' => x.Host_Login__c, 'hostName' => x.Host_Login__r.Name });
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
            'kind' => b.Kind__r.Name, 'track' => b.Kind__r.Track__c, 'how' => b.Kind__r.How__c, 'link' => b.Kind__r.How__c == 'zoom' ? b.Link__c : null, 'startsAt' => WCF_Bookings.iso(b.Starts_At__c),
            'minutes' => b.Minutes__c.intValue(), 'note' => b.Note__c, 'good' => WCF_Bookings.good(b.Good_Times__c), 'status' => b.Status__c, 'cancelledBy' => b.Cancelled_By__c, 'askedOn' => WCF_Bookings.iso(b.CreatedDate),
            'rev' => rev(b), 'host' => b.Host_Key__c, 'hostLogin' => b.Host_Login__c, 'hostName' => b.Host_Login__r.Name };
    }
    /** What a page could be about to act on without having seen it: the person may have asked for other times a moment ago. */
    static String rev(WCF_Booking__c b) {
        return hash(new List<Object>{ b.Status__c, WCF_Bookings.iso(b.Starts_At__c), b.Good_Times__c, b.Note__c, b.Host_Key__c, b.Link__c });
    }
    public static String hash(List<Object> parts) { return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(JSON.serialize(parts)))).left(32); }

    static Map<String, Object> change(Set<String> mine, String step, Map<String, Object> b) {
        Id bid = WCF_Fitness.idOf(b.get('id'), WCF_Booking__c.SObjectType);
        if (bid == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_Booking__c x = SYS.one(bid);
        if (x == null || !WCF_Bookings.shares(x.Kind__r.Track__c, mine) || WCF_AppSafety.isOwn(x.Contact__c)) throw WCF_Fitness.stop(404, 'not_found');
        if (step == 'set') return setTime(x, b);
        x = SYS.held(bid);
        Boolean asked = x.Status__c == WCF_Bookings.ASKED;
        if (step == 'settle') {
            String was = WCF_Fitness.text(b.get('was'), 12), status = WCF_Fitness.text(b.get('status'), 12);
            if (status != WCF_Bookings.DONE && (status != WCF_Bookings.MISSED || was == WCF_Bookings.ASKED)) throw WCF_Fitness.stop(400, 'bad_details');
            if (x.Status__c != was || was == WCF_Bookings.CANCELLED) throw WCF_Fitness.stop(409, 'changed');
            if (!asked && x.Starts_At__c > System.now()) throw WCF_Fitness.stop(409, 'not_yet');
            // They talked without a time being set: that is when it was.
            SYS.save(asked ? new WCF_Booking__c(Id = bid, Status__c = status, Starts_At__c = System.now()) : new WCF_Booking__c(Id = bid, Status__c = status));
            return after(bid, null);
        }
        if (x.Status__c == WCF_Bookings.CANCELLED) return after(bid, null);
        if ((!asked && x.Status__c != WCF_Bookings.BOOKED) || rev(x) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
        SYS.save(new WCF_Booking__c(Id = bid, Status__c = WCF_Bookings.CANCELLED, Cancelled_By__c = 'WCF'));
        // One whose time had gone by is only being tidied up: nobody is told about it.
        return after(bid, asked ? 'none' : WCF_Bookings.ends(x) > System.now() ? 'cancelled' : null);
    }
    /** The day and time, who takes it and, on Zoom, the link. Also to move one, or to hand it to someone else. */
    static Map<String, Object> setTime(WCF_Booking__c x, Map<String, Object> b) {
        Datetime starts = WCF_Bookings.moment(b.get('startsAt')), now = System.now();
        String host = WCF_Schedules.key(b.get('host')), link = WCF_Fitness.text(b.get('link'), 255);
        Id login = WCF_Fitness.idOf(b.get('login'), User.SObjectType);
        if (login == null) throw WCF_Fitness.stop(400, 'bad_details');
        if (x.Kind__r.How__c != 'zoom') link = null;
        else if (!WCF_Bookings.joins(link)) throw WCF_Fitness.stop(400, 'bad_link');
        // Everyone else setting a time waits here first, and then sees what this one took.
        WCF_Bookings.hold();
        x = SYS.held(x.Id);
        Boolean asked = x.Status__c == WCF_Bookings.ASKED, same = x.Starts_At__c == starts;
        if (!asked && x.Status__c != WCF_Bookings.BOOKED) throw WCF_Fitness.stop(409, 'changed');
        if (!asked && same && x.Host_Key__c == host && x.Link__c == link) return after(x.Id, null);   // saved already, and the answer was lost
        if (rev(x) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
        if (starts <= now || starts > now.addDays(MOVE_DAYS)) throw WCF_Fitness.stop(400, 'bad_time');
        if (!takes(login, x.Kind__r.Track__c)) throw WCF_Fitness.stop(409, 'not_theirs');
        if (!WCF_Bookings.free(host, starts, x.Minutes__c.intValue(), x.Id)) throw WCF_Fitness.stop(409, 'taken');
        WCF_Booking__c next = new WCF_Booking__c(Id = x.Id, Status__c = WCF_Bookings.BOOKED, Starts_At__c = starts, Host_Key__c = host, Host_Login__c = login, Link__c = link);
        if (!same) { next.Set_On__c = now; next.Reminded_On__c = null; }
        SYS.save(next);
        return after(x.Id, asked ? 'set' : same ? null : 'moved');
    }
    /** On one of the teams it is for, or on none. */
    static Boolean takes(Id login, String kept) {
        for (String t : WCF_Bookings.names(kept)) if (WCF_AppStaff.mayTake(login, t)) return true;
        return false;
    }
    /** tell: what the person should hear, or null. */
    static Map<String, Object> after(Id bid, String tell) {
        WCF_Booking__c b = SYS.one(bid);
        return new Map<String, Object>{ 'booking' => told(b), 'tell' => tell, 'email' => tell != null && b.Contact__c != null ? WCF_Bookings.mailbox(b.Contact__c) : null };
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
        return new Map<String, Object>{ 'id' => k.Id, 'rev' => rev(k), 'name' => k.Name, 'about' => k.About__c, 'track' => k.Track__c, 'who' => k.Who__c, 'how' => k.How__c, 'minutes' => k.Minutes__c.intValue(), 'on' => k.On__c };
    }
    /** What a page could be about to overwrite. */
    static String rev(WCF_Booking_Kind__c k) { return hash(new List<Object>{ k.Name, k.About__c, k.Track__c, k.Who__c, k.How__c, k.Minutes__c.intValue(), k.On__c }); }

    static Map<String, Object> kind(Set<String> mine, Map<String, Object> b) {
        if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden');
        String name = WCF_Fitness.text(b.get('name'), 60), about = WCF_Fitness.text(b.get('about'), 200), track = WCF_Bookings.several(b.get('track'), WCF_Bookings.TRACKS), who = WCF_Bookings.several(b.get('who'), WCF_Bookings.WHO), how = WCF_Fitness.text(b.get('how'), 8);
        Integer minutes = WCF_Fitness.whole(b.get('minutes'), 15, 60);
        if (name == null || !(b.get('on') instanceof Boolean) || !WCF_Bookings.HOW.contains(how) || !WCF_Bookings.LENGTHS.contains(minutes))
            throw WCF_Fitness.stop(400, 'bad_details');
        if (!mine.containsAll(WCF_Bookings.names(track))) throw WCF_Fitness.stop(403, 'forbidden');
        WCF_Booking_Kind__c k = new WCF_Booking_Kind__c(Name = name, About__c = about, Track__c = track, Who__c = who, How__c = how, Minutes__c = minutes, On__c = (Boolean) b.get('on'));
        if (b.get('id') != null) {
            k.Id = WCF_Fitness.idOf(b.get('id'), WCF_Booking_Kind__c.SObjectType);
            if (k.Id == null) throw WCF_Fitness.stop(400, 'bad_details');
            WCF_Booking_Kind__c now = SYS.kind(k.Id);
            if (now == null || !mine.containsAll(WCF_Bookings.names(now.Track__c))) throw WCF_Fitness.stop(404, 'not_found');
            // Saved already, and the answer was lost.
            if (rev(now) == rev(k)) return setup(mine);
            if (rev(now) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
            // Whoever is to take a call can't lose sight of it: a team comes off once nobody waits and no time is set.
            if (!new Set<String>(WCF_Bookings.names(track)).containsAll(WCF_Bookings.names(now.Track__c)) && SYS.inUse(k.Id)) throw WCF_Fitness.stop(409, 'in_use');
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
            List<String> names = WCF_Bookings.likeAny(tracks);
            return Database.query(READ + 'WHERE Kind__r.Track__c LIKE :names AND Status__c != :off AND Starts_At__c >= :a AND Starts_At__c < :z ORDER BY Starts_At__c LIMIT 1000');
        }
        /** Asked for, or set and starting before then. */
        List<WCF_Booking__c> open(Set<String> tracks, Datetime z) {
            String booked = WCF_Bookings.BOOKED, asked = WCF_Bookings.ASKED;
            List<String> names = WCF_Bookings.likeAny(tracks);
            return Database.query(READ + 'WHERE Kind__r.Track__c LIKE :names AND Contact__c != null AND (Status__c = :asked OR (Status__c = :booked AND Starts_At__c < :z)) ORDER BY Starts_At__c NULLS FIRST, CreatedDate LIMIT 200');
        }
        List<WCF_Booking__c> all(Set<String> tracks) {
            Set<String> open = new Set<String>{ WCF_Bookings.BOOKED, WCF_Bookings.ASKED };
            Datetime a = System.now().addDays(-BACK_DAYS);
            List<String> names = WCF_Bookings.likeAny(tracks);
            return Database.query(READ + 'WHERE Kind__r.Track__c LIKE :names AND (Status__c IN :open OR Starts_At__c > :a OR (Starts_At__c = null AND LastModifiedDate > :a)) ORDER BY Starts_At__c DESC NULLS FIRST, CreatedDate LIMIT 1000');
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
        List<WCF_Booking_Kind__c> kinds(Set<String> tracks) {
            List<String> names = WCF_Bookings.likeAny(tracks);
            return Database.query('SELECT ' + WCF_Bookings.KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE Track__c LIKE :names ORDER BY Name LIMIT 100');
        }
        Boolean inUse(Id kid) { return [SELECT COUNT() FROM WCF_Booking__c WHERE Kind__c = :kid AND Status__c IN (:WCF_Bookings.ASKED, :WCF_Bookings.BOOKED)] > 0; }
        WCF_Booking_Kind__c kind(Id kid) {
            List<WCF_Booking_Kind__c> ks = Database.query('SELECT ' + WCF_Bookings.KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE Id = :kid FOR UPDATE');
            return ks.isEmpty() ? null : ks[0];
        }
        Boolean named(String name, Id besides) { return [SELECT COUNT() FROM WCF_Booking_Kind__c WHERE Name = :name AND Id != :besides] > 0; }
        void saveKind(WCF_Booking_Kind__c k) { upsert k; }
    }
}
