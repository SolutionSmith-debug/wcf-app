/**
 * WCF_Schedules: when each person in the Team Room works, is away, takes calls with members and meets with other staff. Seth, Dec 31
 * 2026: "the ability for team room individuals to set their availability for front-end users And also set their work availability only
 * visible to other backend users, and set their time for meetings, and set recurring meetings". Shared by WCF_AppSchedules (the Team
 * Room), WCF_AppBookings and WCF_MemberBookings. Not a REST class.
 *
 * Whose something is: a code the app makes for each person who signs in (Key__c, 32 letters and digits that name nobody) and the staff
 * login they use. Several people can share a login, and Salesforce doesn't know them apart: the app puts the names back. Only the same
 * login, or an admin for a meeting, changes something here, and the app checks the person on top of that.
 *
 * Days and times are Eastern. A repeating meeting is kept as its first day and how it repeats: the app works out each day it falls on
 * (src/lib/schedule.ts). No emails. No permission set opens the three objects.
 */
public without sharing class WCF_Schedules {
    public static final Set<String> REPEATS = new Set<String>{ 'none', 'week', 'two_weeks', 'month' };
    static final Integer PEOPLE_MAX = 80, SKIPS_MAX = 150, AWAY_DAYS = 366, AHEAD_DAYS = 730;
    static final Pattern CODE = Pattern.compile('[0-9a-f]{32}');

    public static String key(Object raw) {
        if (!(raw instanceof String) || !CODE.matcher((String) raw).matches()) throw WCF_Fitness.stop(400, 'bad_details');
        return (String) raw;
    }
    static Id me() { return UserInfo.getUserId(); }

    // =========================== who takes calls ===========================

    /** When people take calls with members, for the app to work out which parts of the week usually have someone. */
    public static List<Object> hosts() {
        List<Object> out = new List<Object>();
        for (WCF_Staff_Schedule__c s : [SELECT Key__c, Login__c, Book_Hours__c, Takes__c FROM WCF_Staff_Schedule__c WHERE Takes__c != null AND Login__r.IsActive = true LIMIT 500])
            out.add(new Map<String, Object>{ 'key' => s.Key__c, 'login' => s.Login__c, 'takes' => s.Takes__c.split(';'), 'hours' => week(s.Book_Hours__c) });
        return out;
    }
    public static List<Object> week(String kept) {
        List<Object> out = new List<Object>();
        for (WCF_Bookings.Window w : WCF_Bookings.windows(kept)) out.add(new Map<String, Object>{ 'day' => w.day, 'from' => WCF_Bookings.hm(w.start), 'to' => WCF_Bookings.hm(w.finish) });
        return out;
    }

    // =========================== everyone's, between two days ===========================

    public static Map<String, Object> everyone(Date a, Date b) {
        Datetime a0 = WCF_Bookings.et(a, 0), b0 = WCF_Bookings.et(b.addDays(1), 0), early = a0.addHours(-2);
        List<Object> schedules = new List<Object>(), away = new List<Object>(), busy = new List<Object>(), sessions = new List<Object>(), closed = new List<Object>(), meetings = new List<Object>();
        for (WCF_Staff_Schedule__c s : [SELECT Key__c, Login__c, Work_Hours__c, Book_Hours__c, Takes__c, Zoom_Link__c FROM WCF_Staff_Schedule__c WHERE Login__r.IsActive = true LIMIT 500])
            schedules.add(new Map<String, Object>{ 'key' => s.Key__c, 'login' => s.Login__c, 'work' => week(s.Work_Hours__c), 'book' => week(s.Book_Hours__c), 'takes' => s.Takes__c == null ? new List<String>() : s.Takes__c.split(';'), 'link' => s.Zoom_Link__c });
        for (WCF_Staff_Away__c x : [SELECT Id, Key__c, Login__c, Starts_At__c, Ends_At__c, Note__c FROM WCF_Staff_Away__c WHERE Starts_At__c < :b0 AND Ends_At__c > :a0 ORDER BY Starts_At__c LIMIT 1000])
            away.add(new Map<String, Object>{ 'id' => x.Id, 'key' => x.Key__c, 'login' => x.Login__c, 'startsAt' => WCF_Bookings.iso(x.Starts_At__c), 'endsAt' => WCF_Bookings.iso(x.Ends_At__c), 'note' => x.Note__c });
        // That someone has a call then, for whoever looks for a time with them: never what it is or whom it is with.
        for (WCF_Booking__c x : [SELECT Host_Key__c, Starts_At__c, Minutes__c FROM WCF_Booking__c WHERE Status__c = :WCF_Bookings.BOOKED AND Host_Key__c != null AND Starts_At__c > :early AND Starts_At__c < :b0 ORDER BY Starts_At__c LIMIT 2000])
            busy.add(new Map<String, Object>{ 'key' => x.Host_Key__c, 'startsAt' => WCF_Bookings.iso(x.Starts_At__c), 'endsAt' => WCF_Bookings.iso(WCF_Bookings.ends(x)) });
        for (WCF_Training_Session__c s : [SELECT Trainer__c, Starts_At__c, Minutes__c FROM WCF_Training_Session__c WHERE Status__c = :WCF_AppTrainingSessions.SCHEDULED AND Trainer__c != null AND Starts_At__c > :early AND Starts_At__c < :b0 ORDER BY Starts_At__c LIMIT 500])
            sessions.add(new Map<String, Object>{ 'login' => s.Trainer__c, 'startsAt' => WCF_Bookings.iso(s.Starts_At__c), 'endsAt' => WCF_Bookings.iso(s.Starts_At__c.addMinutes(s.Minutes__c == null ? 60 : s.Minutes__c.intValue())) });
        for (WCF_Booking_Closed__c c : [SELECT Starts_At__c, Ends_At__c, Track__c FROM WCF_Booking_Closed__c WHERE Starts_At__c < :b0 AND Ends_At__c > :a0 ORDER BY Starts_At__c LIMIT 200])
            closed.add(new Map<String, Object>{ 'startsAt' => WCF_Bookings.iso(c.Starts_At__c), 'endsAt' => WCF_Bookings.iso(c.Ends_At__c), 'track' => c.Track__c });
        for (WCF_Staff_Meeting__c m : meetings(a, b)) meetings.add(shape(m));
        return new Map<String, Object>{ 'today' => WCF_Fitness.day(WCF_Fitness.today()), 'from' => WCF_Fitness.day(a), 'to' => WCF_Fitness.day(b), 'admin' => WCF_Admins.me(), 'tracks' => new List<String>(WCF_AppBookings.held()),
            'staff' => WCF_AppStaff.everyone(), 'schedules' => schedules, 'away' => away, 'busy' => busy, 'sessions' => sessions, 'closed' => closed, 'meetings' => meetings };
    }

    // =========================== one person's own ===========================

    /** The working week, when they take calls, whose calls, and their own Zoom link. The same again changes nothing. */
    public static void hours(Map<String, Object> b) {
        String k = key(b.get('key')), work = WCF_Bookings.hoursText(b.get('work'), 15), book = WCF_Bookings.hoursText(b.get('book'), 15), link = WCF_Fitness.text(b.get('link'), 255);
        if (!(b.get('takes') instanceof List<Object>) || (link != null && !WCF_Bookings.joins(link))) throw WCF_Fitness.stop(400, link == null ? 'bad_details' : 'bad_link');
        Set<Object> picked = new Set<Object>((List<Object>) b.get('takes'));
        List<String> takes = new List<String>();
        Set<String> mine = WCF_AppBookings.held();
        for (String t : new List<String>{ WCF_AppTracks.RESILIENCY, WCF_AppTracks.K9, WCF_AppTracks.COMMUNITY, WCF_Bookings.LEADERSHIP }) if (picked.contains(t)) takes.add(t);
        if (takes.size() != picked.size()) throw WCF_Fitness.stop(400, 'bad_details');
        for (String t : takes) if (!mine.contains(t)) throw WCF_Fitness.stop(403, 'forbidden');
        if ((book == null) != takes.isEmpty()) throw WCF_Fitness.stop(400, 'bad_takes');
        List<WCF_Staff_Schedule__c> had = [SELECT Id, Login__c FROM WCF_Staff_Schedule__c WHERE Key__c = :k FOR UPDATE];
        if (!had.isEmpty() && had[0].Login__c != me()) throw WCF_Fitness.stop(403, 'forbidden');
        WCF_Staff_Schedule__c s = new WCF_Staff_Schedule__c(Id = had.isEmpty() ? null : had[0].Id, Key__c = k, Login__c = me(), Work_Hours__c = work, Book_Hours__c = book, Takes__c = takes.isEmpty() ? null : String.join(takes, ';'), Zoom_Link__c = link);
        upsert s;
    }
    /** The same stretch twice is one: a second press. */
    public static void away(Map<String, Object> b) {
        String k = key(b.get('key')), note = WCF_Fitness.text(b.get('note'), 80);
        Datetime a = WCF_Bookings.moment(b.get('startsAt')), z = WCF_Bookings.moment(b.get('endsAt')), now = System.now();
        if (z <= a || z <= now || a > now.addDays(AHEAD_DAYS) || z > a.addDays(AWAY_DAYS)) throw WCF_Fitness.stop(400, 'bad_time');
        if ([SELECT COUNT() FROM WCF_Staff_Away__c WHERE Key__c = :k AND Login__c = :me() AND Starts_At__c = :a AND Ends_At__c = :z] == 0)
            insert new WCF_Staff_Away__c(Key__c = k, Login__c = me(), Starts_At__c = a, Ends_At__c = z, Note__c = note);
    }
    public static void back(Map<String, Object> b) {
        String k = key(b.get('key'));
        Id aid = WCF_Fitness.idOf(b.get('id'), WCF_Staff_Away__c.SObjectType);
        if (aid == null) throw WCF_Fitness.stop(400, 'bad_details');
        delete [SELECT Id FROM WCF_Staff_Away__c WHERE Id = :aid AND Key__c = :k AND Login__c = :me()];
    }

    // =========================== meetings ===========================

    /** Someone asked to a meeting, and what they said: yes, no, or - for nothing yet. */
    class Person {
        String key, says;
        Id login;
        Person(String key, Id login, String says) { this.key = key; this.login = login; this.says = says; }
    }
    static List<Person> people(String kept) {
        List<Person> out = new List<Person>();
        if (kept != null) for (String row : kept.split('\n')) {
            List<String> w = row.trim().split(' ');
            if (w.size() == 3 && CODE.matcher(w[0]).matches()) out.add(new Person(w[0], (Id) w[1], w[2]));
        }
        return out;
    }
    static String kept(List<Person> all) {
        List<String> out = new List<String>();
        for (Person p : all) out.add(p.key + ' ' + p.login + ' ' + p.says);
        return out.isEmpty() ? null : String.join(out, '\n');
    }
    static List<String> skips(WCF_Staff_Meeting__c m) { return String.isBlank(m.Skips__c) ? new List<String>() : m.Skips__c.split(' '); }

    static final String FIELDS = 'Id, Title__c, First_Day__c, Start_Minute__c, Minutes__c, Repeats__c, Until__c, Place__c, Link__c, Notes__c, Everyone__c, Host_Key__c, Host_Login__c, People__c, Skips__c, Off__c';
    /** The ones that may fall on a day between these two. */
    static List<WCF_Staff_Meeting__c> meetings(Date a, Date b) {
        return Database.query('SELECT ' + FIELDS + ' FROM WCF_Staff_Meeting__c WHERE Off__c = false AND First_Day__c <= :b AND (Until__c = null OR Until__c >= :a) ORDER BY First_Day__c DESC, Start_Minute__c LIMIT 1000');
    }
    static Map<String, Object> whenOf(WCF_Staff_Meeting__c m) {
        return new Map<String, Object>{ 'id' => m.Id, 'title' => m.Title__c, 'day' => WCF_Fitness.day(m.First_Day__c), 'start' => WCF_Bookings.hm(m.Start_Minute__c.intValue()), 'minutes' => m.Minutes__c.intValue(),
            'repeats' => m.Repeats__c, 'until' => m.Repeats__c == 'none' ? null : WCF_Fitness.day(m.Until__c), 'place' => m.Place__c, 'skips' => skips(m) };
    }
    static Map<String, Object> shape(WCF_Staff_Meeting__c m) {
        Map<String, Object> out = whenOf(m);
        List<Object> asked = new List<Object>();
        for (Person p : people(m.People__c)) asked.add(new Map<String, Object>{ 'key' => p.key, 'login' => p.login, 'says' => p.says });
        out.putAll(new Map<String, Object>{ 'rev' => rev(m), 'link' => m.Link__c, 'notes' => m.Notes__c, 'everyone' => m.Everyone__c, 'host' => m.Host_Key__c, 'hostLogin' => m.Host_Login__c, 'people' => asked });
        return out;
    }
    /** What a page could be about to write over. What people answered is left out: an answer changes nothing about the meeting. */
    static String rev(WCF_Staff_Meeting__c m) {
        List<String> who = new List<String>();
        for (Person p : people(m.People__c)) who.add(p.key);
        return WCF_AppBookings.hash(new List<Object>{ m.Title__c, WCF_Fitness.day(m.First_Day__c), m.Start_Minute__c.intValue(), m.Minutes__c.intValue(), m.Repeats__c, WCF_Fitness.day(m.Until__c), m.Place__c, m.Link__c, m.Notes__c, m.Everyone__c, who, m.Skips__c });
    }
    static WCF_Staff_Meeting__c held(Object raw) {
        Id mid = WCF_Fitness.idOf(raw, WCF_Staff_Meeting__c.SObjectType);
        if (mid == null) throw WCF_Fitness.stop(400, 'bad_details');
        List<WCF_Staff_Meeting__c> ms = Database.query('SELECT ' + FIELDS + ' FROM WCF_Staff_Meeting__c WHERE Id = :mid FOR UPDATE');
        if (ms.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        return ms[0];
    }
    /** Whoever set it up, or an admin. */
    static WCF_Staff_Meeting__c mine(Object raw, String k) {
        WCF_Staff_Meeting__c m = held(raw);
        if ((m.Host_Login__c != me() || m.Host_Key__c != k) && !WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden');
        return m;
    }

    /** A new one, a change to all of one, or, with "instead", one day of a repeating one held at another time. */
    public static Id meeting(Map<String, Object> b) {
        String k = key(b.get('key')), title = WCF_Fitness.text(b.get('title'), 100), repeats = WCF_Fitness.text(b.get('repeats'), 12), place = WCF_Fitness.text(b.get('place'), 120), link = WCF_Fitness.text(b.get('link'), 255),
            notes = WCF_Fitness.text(b.get('notes'), 2000), press = WCF_SaveOnce.key(b.get('saveKey'), me());
        Date day = WCF_Fitness.dayOf(b.get('day')), until = b.get('until') == null ? null : WCF_Fitness.dayOf(b.get('until')), today = WCF_Fitness.today();
        Integer start = WCF_Bookings.clock(b.get('start')), minutes = WCF_Fitness.whole(b.get('minutes'), 5, 480);
        if (title == null || !REPEATS.contains(repeats) || !(b.get('everyone') instanceof Boolean) || start + minutes > 1440) throw WCF_Fitness.stop(400, 'bad_details');
        if (link != null && !WCF_Bookings.joins(link)) throw WCF_Fitness.stop(400, 'bad_link');
        if (repeats == 'none') until = day;
        if (day > today.addDays(AHEAD_DAYS) || day < today.addDays(-AHEAD_DAYS) || (until != null && (until < day || until > day.addDays(AHEAD_DAYS * 2) || WCF_Bookings.et(until, start + minutes) <= System.now()))) throw WCF_Fitness.stop(400, 'bad_time');
        Boolean all = (Boolean) b.get('everyone');
        WCF_Staff_Meeting__c m = new WCF_Staff_Meeting__c(Title__c = title, First_Day__c = day, Start_Minute__c = start, Minutes__c = minutes, Repeats__c = repeats, Until__c = until, Place__c = place, Link__c = link, Notes__c = notes, Everyone__c = all, Off__c = false);
        List<Person> before = new List<Person>();
        if (b.get('id') == null) {
            if (press == null) throw WCF_Fitness.stop(400, 'bad_details');
            List<WCF_Staff_Meeting__c> had = [SELECT Id FROM WCF_Staff_Meeting__c WHERE Save_Key__c = :press];
            if (!had.isEmpty()) return had[0].Id;
            if (b.get('instead') != null) {
                Map<String, Object> of0 = (Map<String, Object>) b.get('instead');
                WCF_Staff_Meeting__c was = mine(of0.get('id'), k);
                leaveOut(was, of0.get('rev'), of0.get('day'));
                m.Host_Key__c = was.Host_Key__c;
                m.Host_Login__c = was.Host_Login__c;
            } else {
                m.Host_Key__c = k;
                m.Host_Login__c = me();
            }
            m.Save_Key__c = press;
        } else {
            WCF_Staff_Meeting__c now = mine(b.get('id'), k);
            if (now.Off__c) throw WCF_Fitness.stop(409, 'changed');
            m.Id = now.Id;
            m.Host_Key__c = now.Host_Key__c;
            Boolean moved = now.First_Day__c != day || now.Start_Minute__c.intValue() != start || now.Repeats__c != repeats;
            m.Skips__c = moved ? null : now.Skips__c;
            // Someone who said yes said it to that time.
            if (!moved) before = people(now.People__c);
            m.People__c = kept(asked(b.get('people'), all, m.Host_Key__c, before));
            if (rev(m) == rev(now)) return m.Id;   // saved already, and the answer was lost
            if (rev(now) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
        }
        m.People__c = kept(asked(b.get('people'), all, m.Host_Key__c, before));
        upsert m;
        return m.Id;
    }
    /** Whoever is asked, each once, never the one who set it up. For a meeting of everyone only the answers are kept. */
    static List<Person> asked(Object raw, Boolean all, String host, List<Person> before) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > PEOPLE_MAX || (!all && ((List<Object>) raw).isEmpty())) throw WCF_Fitness.stop(400, 'bad_details');
        if (all) return before;
        List<Person> out = new List<Person>();
        Set<String> once = new Set<String>{ host };
        Map<String, String> said = new Map<String, String>();
        for (Person p : before) said.put(p.key, p.says);
        for (Object o : (List<Object>) raw) {
            if (!(o instanceof Map<String, Object>)) throw WCF_Fitness.stop(400, 'bad_details');
            Map<String, Object> p = (Map<String, Object>) o;
            String k = key(p.get('key'));
            Id login = WCF_Fitness.idOf(p.get('login'), User.SObjectType);
            if (login == null || WCF_AppStaff.nameOf(login) == null) throw WCF_Fitness.stop(400, 'bad_details');
            if (once.add(k)) out.add(new Person(k, login, said.containsKey(k) ? said.get(k) : '-'));
        }
        return out;
    }
    static void leaveOut(WCF_Staff_Meeting__c m, Object revRaw, Object dayRaw) {
        String day = WCF_Fitness.day(WCF_Fitness.dayOf(dayRaw)), old = WCF_Fitness.day(WCF_Fitness.today().addDays(-60));
        List<String> days = new List<String>();
        for (String d : skips(m)) if (d > old) days.add(d);
        if (days.contains(day)) return;
        if (m.Off__c || rev(m) != revRaw) throw WCF_Fitness.stop(409, 'changed');
        if (m.Repeats__c == 'none' || days.size() >= SKIPS_MAX) throw WCF_Fitness.stop(400, 'bad_details');
        days.add(day);
        days.sort();
        update new WCF_Staff_Meeting__c(Id = m.Id, Skips__c = String.join(days, ' '));
    }
    /** One day of a repeating one isn't held. */
    public static Id skip(Map<String, Object> b) {
        WCF_Staff_Meeting__c m = mine(b.get('id'), key(b.get('key')));
        leaveOut(m, b.get('rev'), b.get('day'));
        return m.Id;
    }
    /** All of it is off. Nothing is deleted. */
    public static Id drop(Map<String, Object> b) {
        WCF_Staff_Meeting__c m = mine(b.get('id'), key(b.get('key')));
        if (m.Off__c) return m.Id;
        if (rev(m) != b.get('rev')) throw WCF_Fitness.stop(409, 'changed');
        update new WCF_Staff_Meeting__c(Id = m.Id, Off__c = true);
        return m.Id;
    }
    /** Whether they can come. For a meeting of everyone, anyone with the app. */
    public static Id answer(Map<String, Object> b) {
        WCF_Staff_Meeting__c m = held(b.get('id'));
        String k = key(b.get('key')), says = WCF_Fitness.text(b.get('says'), 3);
        if (says != 'yes' && says != 'no') throw WCF_Fitness.stop(400, 'bad_details');
        if (m.Off__c) throw WCF_Fitness.stop(409, 'changed');
        List<Person> all = people(m.People__c);
        Person found;
        for (Person p : all) if (p.key == k && p.login == me()) found = p;
        if (found == null) {
            if (!m.Everyone__c || m.Host_Key__c == k || all.size() >= PEOPLE_MAX) throw WCF_Fitness.stop(404, 'not_found');
            found = new Person(k, me(), says);
            all.add(found);
        }
        found.says = says;
        update new WCF_Staff_Meeting__c(Id = m.Id, People__c = kept(all));
        return m.Id;
    }

    /** For Everything waiting: meetings this login was asked to and hasn't answered. The app keeps the ones for the person using it. */
    public static List<Object> waiting() {
        List<Object> out = new List<Object>();
        String login = me();
        for (WCF_Staff_Meeting__c m : meetings(WCF_Fitness.today(), WCF_Fitness.today().addDays(AHEAD_DAYS))) {
            if (m.Everyone__c || m.People__c == null || !m.People__c.contains(login)) continue;
            for (Person p : people(m.People__c)) if (p.login == login && p.says == '-') {
                Map<String, Object> row = whenOf(m);
                row.put('key', p.key);
                out.add(row);
            }
        }
        return out;
    }
    /** Meetings of everyone, for WCF's Google calendar: what, when and where. Never who, the notes or the link. */
    public static List<Object> forGoogle(Date a, Date b) {
        List<Object> out = new List<Object>();
        for (WCF_Staff_Meeting__c m : meetings(a, b)) if (m.Everyone__c) out.add(whenOf(m));
        return out;
    }
}
