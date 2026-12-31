/**
 * WCF_Bookings: the rules for booking a time with WCF, shared by the member side (WCF_MemberBookings) and the Team Room (WCF_AppBookings).
 * Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for back office". Not a REST class.
 *
 * WCF sets up kinds of booking, each with whose it is, its weekly open hours in Eastern time, how long one takes and how it is held.
 * This class alone says which times are open: inside those hours, far enough ahead, not on a closed time, and one booking at a time for
 * each of WCF's teams (a one-on-one training session counts for the service dog team). A time is worked out again, with that team's
 * kinds held, at the moment somebody books it, so two people never get the same one.
 *
 * It says nothing about Google: what is on WCF's Google calendar never opens or closes a time. Limits mirrored in src/lib/booking.ts.
 */
public without sharing class WCF_Bookings {
    public static final String BOOKED = 'Booked', CANCELLED = 'Cancelled', DONE = 'Done', MISSED = 'Missed', LEADERSHIP = 'leadership', ZONE = 'America/New_York';
    public static final Set<String> TRACKS = new Set<String>{ WCF_AppTracks.RESILIENCY, WCF_AppTracks.K9, WCF_AppTracks.COMMUNITY, LEADERSHIP },
        WHO = new Set<String>{ 'everyone', 'program', 'handlers' }, HOW = new Set<String>{ 'phone', 'zoom' };
    public static final Set<Integer> LENGTHS = new Set<Integer>{ 15, 20, 30, 45, 60 };
    static final List<String> DAYS = new List<String>{ 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun' };
    /** How many times a person can hold at once. One of each kind. */
    public static Integer openMax = 3;
    public static final Integer NOTE_MAX = 500, AHEAD_MAX = 60, WINDOWS_MAX = 28;
    static final Integer LONGEST = 90;
    /** A link that joins a Zoom meeting, and nothing else. Never /s/ or a zak, which start it as the host. */
    static final Pattern ZOOM = Pattern.compile('https://([a-z0-9-]+\\.)*zoom\\.us/(j|w|my)/[A-Za-z0-9._~/?&=%+-]+');
    public static Boolean joins(String link) { return link != null && link.length() <= 255 && ZOOM.matcher(link).matches() && !link.containsIgnoreCase('zak='); }

    // =========================== the week ===========================

    /** One stretch of open hours: day 1 is Monday, times are minutes after midnight, Eastern. */
    public class Window {
        public Integer day, start, finish;
        public Window(Integer day, Integer start, Integer finish) { this.day = day; this.start = start; this.finish = finish; }
    }
    public static List<Window> windows(String hours) {
        List<Window> out = new List<Window>();
        if (hours != null) for (String part : hours.split(';')) {
            Matcher m = Pattern.compile('(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\\d{2}):(\\d{2})-(\\d{2}):(\\d{2})').matcher(part.trim());
            if (m.matches()) out.add(new Window(DAYS.indexOf(m.group(1)) + 1, at(m.group(2), m.group(3)), at(m.group(4), m.group(5))));
        }
        return out;
    }
    static Integer at(String h, String m) { return Integer.valueOf(h) * 60 + Integer.valueOf(m); }
    /** The hours a form sent, [{day, from: "09:00", to: "12:00"}], as they are kept. Two that touch or cross on one day are refused, and so is one too short for a booking. */
    public static String hoursText(Object raw, Integer minutes) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > WINDOWS_MAX) throw WCF_Fitness.stop(400, 'bad_details');
        Map<Integer, List<Integer>> starts = new Map<Integer, List<Integer>>();
        Map<Integer, Integer> ends = new Map<Integer, Integer>();
        for (Object o : (List<Object>) raw) {
            if (!(o instanceof Map<String, Object>)) throw WCF_Fitness.stop(400, 'bad_details');
            Map<String, Object> w = (Map<String, Object>) o;
            Integer day = WCF_Fitness.whole(w.get('day'), 1, 7), a = clock(w.get('from')), b = clock(w.get('to')), key = day * 10000 + a;
            if (b - a < minutes || ends.containsKey(key)) throw WCF_Fitness.stop(400, 'bad_hours');
            if (!starts.containsKey(day)) starts.put(day, new List<Integer>());
            starts.get(day).add(a);
            ends.put(key, b);
        }
        List<String> out = new List<String>();
        for (Integer day = 1; day <= 7; day++) {
            if (!starts.containsKey(day)) continue;
            List<Integer> ss = starts.get(day);
            ss.sort();
            Integer last = -1;
            for (Integer a : ss) {
                Integer b = ends.get(day * 10000 + a);
                if (a < last) throw WCF_Fitness.stop(400, 'bad_hours');
                out.add(DAYS[day - 1] + ' ' + hm(a) + '-' + hm(b));
                last = b;
            }
        }
        return out.isEmpty() ? null : String.join(out, '; ');
    }
    static Integer clock(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('([01]\\d|2[0-3]):[0-5]\\d', (String) raw)) throw WCF_Fitness.stop(400, 'bad_details');
        return at(((String) raw).left(2), ((String) raw).right(2));
    }
    public static String hm(Integer minutes) { return String.valueOf(minutes / 60).leftPad(2, '0') + ':' + String.valueOf(Math.mod(minutes, 60)).leftPad(2, '0'); }

    /** That many minutes after midnight on that day in Eastern time, whatever the clocks do. */
    public static Datetime et(Date d, Integer minutes) {
        TimeZone z = TimeZone.getTimeZone(ZONE);
        Datetime wall = Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).addMinutes(minutes), t = wall.addSeconds(-z.getOffset(wall) / 1000);
        return wall.addSeconds(-z.getOffset(t) / 1000);
    }
    public static Date dayEt(Datetime t) { return Date.valueOf(t.format('yyyy-MM-dd', ZONE) + ' 00:00:00'); }
    /** 1 is Monday. January 1, 1900 was one. */
    static Integer weekday(Date d) { return Math.mod(Date.newInstance(1900, 1, 1).daysBetween(d), 7) + 1; }

    // =========================== which times are open ===========================

    public static final String KIND_FIELDS = 'Id, Name, About__c, Track__c, Who__c, How__c, Link__c, Minutes__c, Hours__c, Notice_Hours__c, Days_Ahead__c, On__c';

    class Span {
        Datetime a, b;
        Span(Datetime a, Datetime b) { this.a = a; this.b = b; }
    }
    /** When this team can't take a booking: another one, a closed time, a one-on-one training session. except: the booking being moved. */
    static List<Span> busy(String track, Datetime a, Datetime b, Id except, Boolean bookingsOnly) {
        List<Span> out = new List<Span>();
        Datetime early = a.addMinutes(-LONGEST);
        for (WCF_Booking__c x : [SELECT Starts_At__c, Minutes__c FROM WCF_Booking__c WHERE Status__c = :BOOKED AND Kind__r.Track__c = :track AND Id != :except AND Starts_At__c > :early AND Starts_At__c < :b])
            out.add(new Span(x.Starts_At__c, x.Starts_At__c.addMinutes(x.Minutes__c.intValue())));
        if (track == WCF_AppTracks.K9) for (WCF_Training_Session__c s : [SELECT Starts_At__c, Minutes__c FROM WCF_Training_Session__c WHERE Status__c = :WCF_AppTrainingSessions.SCHEDULED AND Starts_At__c > :early AND Starts_At__c < :b])
            out.add(new Span(s.Starts_At__c, s.Starts_At__c.addMinutes(s.Minutes__c == null ? 60 : s.Minutes__c.intValue())));
        if (!bookingsOnly) for (WCF_Booking_Closed__c c : [SELECT Starts_At__c, Ends_At__c FROM WCF_Booking_Closed__c WHERE (Track__c = null OR Track__c = :track) AND Starts_At__c < :b AND Ends_At__c > :a])
            out.add(new Span(c.Starts_At__c, c.Ends_At__c));
        return out;
    }
    /** Nothing else is on for this team then. For staff, who may go outside the open hours. */
    public static Boolean free(String track, Datetime starts, Integer minutes, Id except) {
        Datetime ends = starts.addMinutes(minutes);
        for (Span s : busy(track, starts, ends, except, true)) if (s.a < ends && s.b > starts) return false;
        return true;
    }

    public static List<Datetime> open(WCF_Booking_Kind__c k, Id except) {
        List<Datetime> out = new List<Datetime>();
        List<Window> week = windows(k.Hours__c);
        if (week.isEmpty() || k.On__c != true) return out;
        Integer minutes = k.Minutes__c.intValue();
        Datetime earliest = System.now().addHours(k.Notice_Hours__c.intValue());
        Date first = dayEt(earliest), last = dayEt(System.now()).addDays(k.Days_Ahead__c.intValue());
        if (last < first) return out;
        List<Span> taken = busy(k.Track__c, et(first, 0), et(last.addDays(1), 0), except, false);
        for (Date d = first; d <= last; d = d.addDays(1)) {
            Integer wd = weekday(d);
            Datetime from0, to0;
            List<Span> near;
            for (Window w : week) {
                if (w.day != wd) continue;
                if (near == null) {
                    near = new List<Span>();
                    from0 = et(d, 0);
                    to0 = et(d.addDays(1), 0);
                    for (Span s : taken) if (s.a < to0 && s.b > from0) near.add(s);
                }
                for (Integer m = w.start; m + minutes <= w.finish; m += minutes) {
                    Datetime a = et(d, m), b = a.addMinutes(minutes);
                    if (a < earliest) continue;
                    Boolean hit = false;
                    for (Span s : near) if (s.a < b && s.b > a) { hit = true; break; }
                    if (!hit) out.add(a);
                }
            }
        }
        return out;
    }
    static Boolean isOpen(WCF_Booking_Kind__c k, Datetime at, Id except) {
        for (Datetime t : open(k, except)) if (t == at) return true;
        return false;
    }
    /** One booking at a time for one team: everything of that team's is held until this save is over. */
    public static void hold(String track) {
        List<WCF_Booking_Kind__c> held = [SELECT Id FROM WCF_Booking_Kind__c WHERE Track__c = :track FOR UPDATE];
    }

    // =========================== a member's own ===========================

    static WCF_Booking_Kind__c kind(Id id) {
        List<WCF_Booking_Kind__c> ks = Database.query('SELECT ' + KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE Id = :id');
        return ks.isEmpty() ? null : ks[0];
    }
    /** Asked once in a request: a booking looks at what someone can book twice, and being in a program can take six queries. */
    @TestVisible static Map<Id, Boolean> programs = new Map<Id, Boolean>(), handlers = new Map<Id, Boolean>();
    static Boolean fits(WCF_Booking_Kind__c k, Id cid) {
        if (k.Who__c == 'program') {
            if (!programs.containsKey(cid)) programs.put(cid, WCF_MemberEvents.inProgram(cid) == true);
            return programs.get(cid);
        }
        if (k.Who__c == 'handlers') {
            if (!handlers.containsKey(cid)) handlers.put(cid, WCF_Training.isHandler(cid));
            return handlers.get(cid);
        }
        return k.Who__c == 'everyone';
    }
    /** What this person can book. */
    public static List<WCF_Booking_Kind__c> kindsFor(Id cid) {
        List<WCF_Booking_Kind__c> out = new List<WCF_Booking_Kind__c>();
        for (WCF_Booking_Kind__c k : Database.query('SELECT ' + KIND_FIELDS + ' FROM WCF_Booking_Kind__c WHERE On__c = true ORDER BY Name LIMIT 50')) {
            if (String.isBlank(k.Hours__c)) continue;   // a long text can't be asked for in the query
            if (fits(k, cid)) out.add(k);
        }
        return out;
    }
    public static WCF_Booking_Kind__c kindFor(Id cid, Object raw) {
        Id kid = WCF_Fitness.idOf(raw, WCF_Booking_Kind__c.SObjectType);
        if (kid == null) throw WCF_Fitness.stop(400, 'bad_details');
        for (WCF_Booking_Kind__c k : kindsFor(cid)) if (k.Id == kid) return k;
        throw WCF_Fitness.stop(409, 'closed');
    }
    /** The number WCF would call has enough digits to be one. */
    public static String phone(Contact c) {
        String p = String.isNotBlank(c.MobilePhone) ? c.MobilePhone : String.isNotBlank(c.Phone) ? c.Phone : c.HomePhone;
        return p != null && p.replaceAll('[^0-9]', '').length() >= 7 ? p : null;
    }

    public static final String FIELDS = 'Id, Contact__c, Kind__c, Kind__r.Name, Kind__r.Track__c, Kind__r.How__c, Kind__r.Link__c, Starts_At__c, Minutes__c, Note__c, Status__c, Cancelled_By__c, CreatedDate';
    /** What is ahead of them, soonest first, and what WCF called off until its time has gone by. */
    public static List<WCF_Booking__c> ahead(Id cid) {
        Datetime now = System.now(), back = now.addMinutes(-LONGEST);
        List<WCF_Booking__c> out = new List<WCF_Booking__c>();
        for (WCF_Booking__c b : Database.query('SELECT ' + FIELDS + ' FROM WCF_Booking__c WHERE Contact__c = :cid AND Starts_At__c > :back AND (Status__c = :BOOKED OR (Status__c = :CANCELLED AND Cancelled_By__c = \'WCF\')) ORDER BY Starts_At__c LIMIT 50'))
            if (b.Status__c == BOOKED ? ends(b) > now : b.Starts_At__c > now) out.add(b);
        return out;
    }
    public static Datetime ends(WCF_Booking__c b) { return b.Starts_At__c.addMinutes(b.Minutes__c.intValue()); }

    /** The booking a press made, or already had made. One at a time for one person, then one at a time for the team. */
    public static Id book(Id cid, Object kindId, Object startsAt, Object noteRaw, Object keyRaw) {
        String note = WCF_Fitness.text(noteRaw, NOTE_MAX), key = WCF_SaveOnce.key(keyRaw, cid);
        Datetime at = moment(startsAt);
        if (key == null) throw WCF_Fitness.stop(400, 'bad_details');
        List<Contact> cs = [SELECT MobilePhone, Phone, HomePhone FROM Contact WHERE Id = :cid FOR UPDATE];
        if (cs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        // Sent again because the answer was lost: it is already theirs.
        List<WCF_Booking__c> had = [SELECT Id FROM WCF_Booking__c WHERE Save_Key__c = :key AND Contact__c = :cid];
        if (!had.isEmpty()) return had[0].Id;
        WCF_Booking_Kind__c k = kindFor(cid, kindId);
        if (k.How__c == 'phone' && phone(cs[0]) == null) throw WCF_Fitness.stop(409, 'no_phone');
        Integer held = 0;
        for (WCF_Booking__c b : ahead(cid)) {
            if (b.Status__c != BOOKED) continue;
            if (b.Kind__c == k.Id) throw WCF_Fitness.stop(409, 'already');
            held++;
        }
        if (held >= openMax) throw WCF_Fitness.stop(409, 'enough');
        hold(k.Track__c);
        if (!isOpen(kind(k.Id), at, null)) throw WCF_Fitness.stop(409, 'taken');
        WCF_Booking__c b = new WCF_Booking__c(Contact__c = cid, Kind__c = k.Id, Starts_At__c = at, Minutes__c = k.Minutes__c, Note__c = note, Status__c = BOOKED, Save_Key__c = key);
        insert b;
        return b.Id;
    }
    /** Their own booking that hasn't started. Anyone else's looks like one that isn't there. */
    static WCF_Booking__c own(Id cid, Object raw) {
        Id bid = WCF_Fitness.idOf(raw, WCF_Booking__c.SObjectType);
        if (bid == null) throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Booking__c> bs = [SELECT Id, Kind__c, Starts_At__c, Minutes__c, Status__c, Cancelled_By__c FROM WCF_Booking__c WHERE Id = :bid AND Contact__c = :cid FOR UPDATE];
        if (bs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        return bs[0];
    }
    public static Id move(Id cid, Object raw, Object startsAt) {
        WCF_Booking__c b = own(cid, raw);
        Datetime at = moment(startsAt);
        if (b.Status__c != BOOKED) throw WCF_Fitness.stop(409, 'changed');
        if (b.Starts_At__c == at) return b.Id;   // the answer was lost, and it was asked again
        if (b.Starts_At__c <= System.now()) throw WCF_Fitness.stop(409, 'started');
        WCF_Booking_Kind__c k = kindFor(cid, String.valueOf(b.Kind__c));
        hold(k.Track__c);
        if (!isOpen(kind(k.Id), at, b.Id)) throw WCF_Fitness.stop(409, 'taken');
        update new WCF_Booking__c(Id = b.Id, Starts_At__c = at, Minutes__c = k.Minutes__c, Reminded_On__c = null);
        return b.Id;
    }
    public static Id cancel(Id cid, Object raw) {
        WCF_Booking__c b = own(cid, raw);
        if (b.Status__c == CANCELLED) return b.Id;
        if (b.Status__c != BOOKED) throw WCF_Fitness.stop(409, 'changed');
        if (b.Starts_At__c <= System.now()) throw WCF_Fitness.stop(409, 'started');
        update new WCF_Booking__c(Id = b.Id, Status__c = CANCELLED, Cancelled_By__c = 'Member');
        return b.Id;
    }

    // =========================== what goes on a calendar ===========================

    /** Class nights and WCF's own events in these days: nothing about a person. Never a Private event, and never one that isn't shown in the app. */
    public static List<Map<String, Object>> shared(Date a, Date b) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (Cohort__c c : [SELECT Id, Name, Session_Start_Time__c, Session_Length_Minutes__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c,
                Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Status__c IN ('Planned', 'Active') ORDER BY Session_1_Date__c ASC NULLS LAST LIMIT 20]) {
            for (Integer w = 1; w <= 7; w++) {
                Date d = (Date) c.get('Session_' + w + '_Date__c');
                if (d == null || d < a || d > b) continue;
                Time t = c.Session_Start_Time__c;
                Datetime starts = t == null ? null : et(d, t.hour() * 60 + t.minute());
                Integer minutes = c.Session_Length_Minutes__c == null ? 60 : c.Session_Length_Minutes__c.intValue();
                out.add(item('class', c.Id, 'Class: ' + c.Name + ', week ' + w, starts, starts == null ? null : starts.addMinutes(minutes), d, null, String.valueOf(w)));
            }
        }
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        for (Campaign c : [SELECT Id, Name, StartDate, EndDate, App_Title__c, App_Time__c, App_Place__c, App_Listing__c, RecordType.DeveloperName FROM Campaign
                WHERE RecordType.DeveloperName IN :types AND IsActive = true AND StartDate <= :b AND (StartDate >= :a OR EndDate >= :a) ORDER BY StartDate, Name LIMIT 100]) {
            String listing = c.App_Listing__c != null ? c.App_Listing__c : WCF_MemberEvents.KINDS.get(c.RecordType.DeveloperName) == 'volunteer' ? 'Show' : 'Hidden';
            if (listing != 'Show' && listing != 'Featured') continue;
            Map<String, Object> e = item('event', c.Id, WCF_MemberEvents.nameOf(c), null, null, c.StartDate, c.EndDate == null || c.EndDate <= c.StartDate ? null : c.EndDate, '');
            e.put('time', c.App_Time__c);
            e.put('place', c.App_Place__c);
            out.add(e);
        }
        return out;
    }
    /** key: the same thing always has the same one, so it is put on Google's calendar once and changed there after. */
    public static Map<String, Object> item(String source, Id id, String title, Datetime starts, Datetime ends, Date day, Date lastDay, String part) {
        return new Map<String, Object>{ 'key' => source + '.' + id + (part == '' ? '' : '.' + part), 'source' => source, 'id' => id, 'title' => title, 'startsAt' => iso(starts), 'endsAt' => iso(ends),
            'day' => WCF_Fitness.day(day), 'lastDay' => WCF_Fitness.day(lastDay) };
    }
    public static final Map<String, String> TRACK_NAMES = new Map<String, String>{ WCF_AppTracks.RESILIENCY => 'Resiliency', WCF_AppTracks.K9 => 'Service dog', WCF_AppTracks.COMMUNITY => 'Community relations', LEADERSHIP => 'Leadership' };
    /**
     * Everything that goes on WCF's Google calendar: what and when. Never whose booking it is, a note, a reason or a link, because people
     * outside the Team Room may have that calendar on their phones.
     */
    public static List<Map<String, Object>> forGoogle(Date a, Date b) {
        List<Map<String, Object>> out = shared(a, b);
        Datetime a0 = et(a, 0), b0 = et(b.addDays(1), 0);
        for (WCF_Booking__c x : [SELECT Id, Kind__r.Name, Starts_At__c, Minutes__c FROM WCF_Booking__c WHERE Status__c = :BOOKED AND Starts_At__c >= :a0 AND Starts_At__c < :b0 ORDER BY Starts_At__c LIMIT 1000])
            out.add(item('booking', x.Id, 'Booked: ' + x.Kind__r.Name, x.Starts_At__c, ends(x), dayEt(x.Starts_At__c), null, ''));
        for (WCF_Training_Session__c s : [SELECT Id, Starts_At__c, Minutes__c FROM WCF_Training_Session__c WHERE Status__c = :WCF_AppTrainingSessions.SCHEDULED AND Starts_At__c >= :a0 AND Starts_At__c < :b0 ORDER BY Starts_At__c LIMIT 300])
            out.add(item('session', s.Id, 'One-on-one training session', s.Starts_At__c, s.Starts_At__c.addMinutes(s.Minutes__c == null ? 60 : s.Minutes__c.intValue()), dayEt(s.Starts_At__c), null, ''));
        for (WCF_Booking_Closed__c c : [SELECT Id, Starts_At__c, Ends_At__c, Track__c FROM WCF_Booking_Closed__c WHERE Starts_At__c < :b0 AND Ends_At__c > :a0 ORDER BY Starts_At__c LIMIT 200])
            out.add(item('closed', c.Id, 'No bookings' + (c.Track__c == null ? '' : ': ' + TRACK_NAMES.get(c.Track__c)), c.Starts_At__c, c.Ends_At__c, dayEt(c.Starts_At__c), null, ''));
        return out;
    }

    // =========================== emails ===========================

    /** Where WCF may write to someone about their booking, or null. */
    public static String mailbox(Id cid) {
        List<Contact> cs = [SELECT Email, HasOptedOutOfEmail, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :cid];
        return cs.isEmpty() || cs[0].HasOptedOutOfEmail == true || cs[0].npsp__Do_Not_Contact__c == true || cs[0].npsp__Deceased__c == true ? null : cs[0].Email;
    }
    /** A reminder goes to a time in the next day that was booked at least this long before it. */
    static final Integer REMIND_HOURS = 24, BOOKED_BEFORE = 30;
    /** The bookings to remind people of now, taken so that none is reminded twice: one whose email is then lost gets none. */
    public static List<Object> remind() {
        List<Object> out = new List<Object>();
        List<WCF_Booking__c> taken = new List<WCF_Booking__c>();
        Datetime from0 = System.now().addHours(2), to0 = System.now().addHours(REMIND_HOURS);
        for (WCF_Booking__c b : [SELECT Id, Contact__c, Contact__r.Email, Contact__r.HasOptedOutOfEmail, Contact__r.npsp__Do_Not_Contact__c, Contact__r.npsp__Deceased__c, Kind__r.How__c, Starts_At__c, CreatedDate
                FROM WCF_Booking__c WHERE Status__c = :BOOKED AND Reminded_On__c = null AND Contact__c != null AND Starts_At__c > :from0 AND Starts_At__c <= :to0 LIMIT 100 FOR UPDATE]) {
            taken.add(new WCF_Booking__c(Id = b.Id, Reminded_On__c = System.now()));
            Contact c = b.Contact__r;
            if (b.CreatedDate > b.Starts_At__c.addHours(-BOOKED_BEFORE) || c.Email == null || c.HasOptedOutOfEmail || c.npsp__Do_Not_Contact__c == true || c.npsp__Deceased__c == true) continue;
            out.add(new Map<String, Object>{ 'email' => c.Email, 'startsAt' => iso(b.Starts_At__c), 'how' => b.Kind__r.How__c });
        }
        update taken;
        return out;
    }

    // =========================== small things ===========================

    public static Datetime moment(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:00Z', (String) raw)) throw WCF_Fitness.stop(400, 'bad_details');
        try { return (Datetime) JSON.deserialize('"' + raw + '"', Datetime.class); } catch (Exception e) { throw WCF_Fitness.stop(400, 'bad_details'); }
    }
    public static String iso(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
}
