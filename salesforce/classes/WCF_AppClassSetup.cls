/**
 * WCF_AppClassSetup: setting up a whole Resiliency class from the WCF web app (Seth, Dec 31 2026: "Full cohort set up in
 * app"): its name, seven dates, time, teacher and seats, when it offers seats, and when its emails go out.
 * Called AS THE SIGNED-IN STAFF USER, for whoever plans classes (WCF_AppNextClass.allowed). That role can't edit a class in
 * Salesforce itself: the fields below are read and written here, after the checks, and nowhere else.
 *
 *   GET  /services/apexrest/wcfapp/v1/class-setup/board[?id=<Cohort__c Id>]
 *        The classes being planned or running, who has taught before, what the last class used, and one class in full.
 *        firstNotices: the notices before a first class really go out, because their daily job is running in this org.
 *   GET  /services/apexrest/wcfapp/v1/class-setup/waiting?id=<Cohort__c Id>
 *        Who "Put everyone in the class" would put in, by name, longest wait first, and how many more are waiting.
 *   Nobody hears about a class earlier than 7 days before it (Seth, Dec 31 2026): until then seats and place answer 409 "too_early".
 *   POST /services/apexrest/wcfapp/v1/class-setup/<step>   each answers with that same board. "stamp" is the class as the page
 *        showed it: 409 "changed" when someone has changed it since.
 *     create    {name, type, capacity, teacher|null, dates[7], time "19:00", minutes}   always Planned, no seats offered, no emails
 *     details   {cohort, stamp, name, type, capacity, teacher|null}
 *     schedule  {cohort, stamp, dates[7], time, minutes, tell}   with people in the class it changes Zoom and EMAILS THEM the
 *               new schedule 30 minutes later (WCF_ZoomSeriesSync): 409 "tell_people" unless tell is true
 *     quiet     {cohort}                 that email doesn't go out
 *     seats     {cohort, stamp, offer}   offer open seats to the people waiting longest (WCF_CohortSeats), or stop
 *     place     {cohort, stamp, person}  puts one person who is waiting in the class. That EMAILS THEM a welcome, and Zoom sends
 *               their link. Answers {"placed": <Contact Id>}. The page sends one after another, so each stands on its own.
 *     emails    {cohort, stamp, on}      Automation Enabled: the class's own flows then set up Zoom and EMAIL everyone in it
 *     start     {cohort, stamp}          Planned to Active, from the first class day
 *     remove    {cohort, stamp}          a class made by mistake: only by whoever made it, and only while nobody was ever placed in it
 *
 * Finishing a class has no step: WCF_StatusRules does it the morning after the last night, and that sends the certificates.
 * Never returned: who is in the class (WCF_AppNextClass), contact details, Zoom links. Contract mirrored in the app's worker/class-setup.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/class-setup/*')
global with sharing class WCF_AppClassSetup {
    static final Integer WEEKS = 7, NAME_MAX = 60, SEATS_MAX = 60, SPAN_DAYS = 183, AGAIN_MINUTES = 15;
    static final Set<String> TYPES = new Set<String>{ 'Veteran', 'Corporate', 'Mixed' };
    static final Set<String> GOING = new Set<String>{ 'Planned', 'Active' };
    /** A sandbox reaches WCF's real Mailchimp. A class without a list number makes a new list there, so one made here gets a number no list has. */
    @TestVisible static final Decimal TEST_LIST = 990199;
    /** The daily job that emails people 7 days before a first class and that morning. */
    @TestVisible static final String FIRST_NOTICES_JOB = WCF_CohortStartNotices.JOB_NAME;
    static final Map<String, Set<String>> STEPS = new Map<String, Set<String>>{
        'create' => new Set<String>{ 'name', 'type', 'capacity', 'teacher', 'dates', 'time', 'minutes' },
        'details' => new Set<String>{ 'cohort', 'stamp', 'name', 'type', 'capacity', 'teacher' },
        'schedule' => new Set<String>{ 'cohort', 'stamp', 'dates', 'time', 'minutes', 'tell' },
        'quiet' => new Set<String>{ 'cohort' },
        'seats' => new Set<String>{ 'cohort', 'stamp', 'offer' },
        'place' => new Set<String>{ 'cohort', 'stamp', 'person' },
        'emails' => new Set<String>{ 'cohort', 'stamp', 'on' },
        'start' => new Set<String>{ 'cohort', 'stamp' },
        'remove' => new Set<String>{ 'cohort', 'stamp' }
    };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppNextClass.allowed()) throw no(403, 'forbidden');
            String r = route(req);
            if (r != 'board' && r != 'waiting') throw no(404, 'not_found');
            String raw = req.params.get('id');
            Id cid = WCF_AppNextClass.toId(raw, Cohort__c.SObjectType);
            if (req.params.size() > (raw == null ? 0 : 1) || (raw != null && cid == null) || (r == 'waiting' && cid == null)) throw no(400, 'bad_id');
            WCF_AppNextClass.send(200, r == 'waiting' ? waiting(cid) : board(cid));
        } catch (Exception e) { WCF_AppNextClass.failed('class-setup GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            if (!WCF_AppNextClass.allowed()) throw no(403, 'forbidden');
            String r = route(req);
            if (!STEPS.containsKey(r) || !req.params.isEmpty()) throw no(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            if (b.keySet() != STEPS.get(r)) throw no(400, 'bad_request');
            sp = Database.setSavepoint();
            Id cid;
            if (r == 'create') cid = create(b);
            else {
                Cohort__c c = mine(b, r != 'quiet');
                if (r == 'details') details(c, b);
                else if (r == 'schedule') schedule(c, b);
                else if (r == 'quiet') quiet(c);
                else if (r == 'seats') seats(c, truth(b, 'offer'));
                else if (r == 'place') {
                    WCF_AppNextClass.send(200, new Map<String, Object>{ 'placed' => place(c, b) });
                    return;
                }
                else if (r == 'emails') emails(c, truth(b, 'on'));
                else if (r == 'start') startNow(c);
                else remove(c);
                cid = r == 'remove' ? null : c.Id;
            }
            WCF_AppNextClass.send(200, board(cid));
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            WCF_AppNextClass.failed('class-setup POST', e);
        }
    }

    // =========================== what the page shows ===========================

    static Map<String, Object> board(Id cid) {
        Records db = new Records();
        List<Cohort__c> open = db.open();
        Cohort__c c;
        for (Cohort__c k : open) if (k.Id == cid) c = k;
        if (cid != null && c == null) c = db.one(cid);
        Set<Id> ids = new Map<Id, Cohort__c>(open).keySet().clone();
        if (c != null) ids.add(c.Id);
        Map<Id, Integer> people = db.people(ids), held = WCF_CohortSeats.seatsHeld(ids, null);
        List<Object> classes = new List<Object>();
        for (Cohort__c k : open) classes.add(row(k, people.get(k.Id), held.get(k.Id)));
        List<Object> teachers = new List<Object>();
        for (Contact t : db.teachers()) teachers.add(new Map<String, Object>{ 'id' => t.Id, 'name' => t.Name });

        Map<String, Object> one;
        if (c != null) {
            one = row(c, people.get(c.Id), held.get(c.Id));
            one.putAll(new Map<String, Object>{ 'stamp' => stampOf(c), 'linked' => db.linked(c.Id), 'list' => c.MailChimp_Segment_ID__c != null, 'notice' => c.Schedule_Notice_Due__c,
                'waiting' => c.Status__c == 'Planned' ? WCF_CohortSeats.queueFor(c.Id).size() : 0, 'canRemove' => removable(c, db) });
        }
        Cohort__c was = db.latest();
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => String.valueOf(WCF_AppApi.todayEt()), 'classes' => classes, 'teachers' => teachers, 'cohort' => one, 'firstNotices' => db.firstNotices(),
            'usual' => new Map<String, Object>{ 'time' => clock(was?.Session_Start_Time__c), 'minutes' => was?.Session_Length_Minutes__c?.intValue(), 'capacity' => was?.Capacity__c?.intValue(),
                'teacher' => was?.Facilitator__c } };
    }

    /** held counts everyone with a seat: in the class, and offered a place they haven't answered about. */
    static Map<String, Object> row(Cohort__c c, Integer people, Integer held) {
        List<String> dates = new List<String>();
        for (Date d : datesOf(c)) dates.add(d == null ? null : String.valueOf(d));
        return new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'type' => c.Cohort_Type__c, 'capacity' => WCF_CohortSeats.capacity(c),
            'dates' => dates, 'time' => clock(c.Session_Start_Time__c), 'minutes' => c.Session_Length_Minutes__c?.intValue(), 'dayTime' => c.Session_Day_Time__c,
            'teacher' => c.Facilitator__c == null ? null : new Map<String, Object>{ 'id' => c.Facilitator__c, 'name' => c.Facilitator__r.Name },
            'seats' => c.Seat_Assignment__c == WCF_CohortSeats.MODE_OFFER ? 'offer' : c.Seat_Assignment__c == WCF_CohortSeats.MODE_AUTO ? 'auto' : 'closed',
            'emails' => c.Automation_Enabled__c, 'zoom' => String.isNotBlank(c.Zoom_Meeting_ID__c), 'people' => people, 'held' => held };
    }

    static Map<String, Object> waiting(Id cid) {
        Cohort__c c = new Records().one(cid);
        List<Contact> all = c.Status__c == 'Planned' && needs(c).isEmpty() ? WCF_CohortSeats.everyoneFor(c.Id) : new List<Contact>();
        Map<Id, Contact> names = new Map<Id, Contact>([SELECT Id, Name, Cohort_Wait_Since__c FROM Contact WHERE Id IN :all WITH USER_MODE]);
        Set<Id> own = WCF_AppSafety.ownContacts(), others = new Set<Id>();
        for (Contact k : WCF_CohortSeats.waitingList()) others.add(k.Id);
        others.removeAll(WCF_CohortSeats.notAvailable(others, null));
        List<Object> people = new List<Object>();
        for (Contact k : all) {
            // Nobody puts themselves in a class, or someone they can't open.
            if (!names.containsKey(k.Id) || own.contains(k.Id)) { others.add(k.Id); continue; }
            others.remove(k.Id);
            people.add(new Map<String, Object>{ 'id' => k.Id, 'name' => names.get(k.Id).Name, 'since' => names.get(k.Id).Cohort_Wait_Since__c == null ? null : String.valueOf(names.get(k.Id).Cohort_Wait_Since__c) });
        }
        return new Map<String, Object>{ 'cohort' => c.Id, 'people' => people, 'others' => others.size(), 'noEmail' => WCF_CohortSeats.waitingWithoutEmail() };
    }

    // =========================== the steps ===========================

    static Id create(Map<String, Object> b) {
        Cohort__c c = new Cohort__c(Status__c = 'Planned', Seat_Assignment__c = WCF_CohortSeats.MODE_CLOSED, Automation_Enabled__c = false);
        Records db = new Records();
        about(c, b, 0);
        nights(c, b);
        // Two classes can't share a name: Zoom finds a class's meeting by it. The same press sent again gets the class it made.
        for (Cohort__c k : db.named(c.Name)) {
            if (k.CreatedById == UserInfo.getUserId() && k.CreatedDate > System.now().addMinutes(-AGAIN_MINUTES) && datesOf(k) == datesOf(c) && k.Session_Start_Time__c == c.Session_Start_Time__c) return k.Id;
            throw no(409, 'name_taken');
        }
        if (sandbox()) c.MailChimp_Segment_ID__c = TEST_LIST;
        db.add(c);
        return c.Id;
    }

    static void details(Cohort__c c, Map<String, Object> b) {
        Records db = new Records();
        String was = c.Name;
        about(c, b, WCF_CohortSeats.seatsHeld(new Set<Id>{ c.Id }, null).get(c.Id));
        if (c.Facilitator__c == null && c.Automation_Enabled__c) throw no(409, 'needs_teacher');
        if (c.Name != was) for (Cohort__c k : db.named(c.Name)) if (k.Id != c.Id) throw no(409, 'name_taken');
        db.save(new Cohort__c(Id = c.Id, Name = c.Name, Cohort_Type__c = c.Cohort_Type__c, Capacity__c = c.Capacity__c, Facilitator__c = c.Facilitator__c));
    }

    static void schedule(Cohort__c c, Map<String, Object> b) {
        Records db = new Records();
        Boolean tell = truth(b, 'tell');
        String was = whenOf(c);
        nights(c, b);
        if (whenOf(c) == was) return;
        if (!tell && db.people(new Set<Id>{ c.Id }).get(c.Id) > 0) throw no(409, 'tell_people');
        db.save(new Cohort__c(Id = c.Id, Start_Date__c = c.Start_Date__c, Session_Day_Time__c = c.Session_Day_Time__c, Session_Start_Time__c = c.Session_Start_Time__c,
            Session_Length_Minutes__c = c.Session_Length_Minutes__c, Session_1_Date__c = c.Session_1_Date__c, Session_2_Date__c = c.Session_2_Date__c, Session_3_Date__c = c.Session_3_Date__c,
            Session_4_Date__c = c.Session_4_Date__c, Session_5_Date__c = c.Session_5_Date__c, Session_6_Date__c = c.Session_6_Date__c, Session_7_Date__c = c.Session_7_Date__c));
    }

    static void quiet(Cohort__c c) {
        if (c.Schedule_Notice_Due__c == null) throw no(409, 'no_notice');
        new Records().save(new Cohort__c(Id = c.Id, Schedule_Notice_Due__c = null));
    }

    static void seats(Cohort__c c, Boolean offer) {
        if (c.Status__c != 'Planned') throw no(409, 'started');
        if (offer && (!needs(c).isEmpty() || c.Session_1_Date__c < WCF_AppApi.todayEt())) throw no(409, 'not_ready');
        if (offer) notYet(c);
        new Records().save(new Cohort__c(Id = c.Id, Seat_Assignment__c = offer ? WCF_CohortSeats.MODE_OFFER : WCF_CohortSeats.MODE_CLOSED));
    }

    static Id place(Cohort__c c, Map<String, Object> b) {
        Id person = WCF_AppNextClass.toId(b.get('person'), Contact.SObjectType);
        if (person == null) throw no(400, 'bad_request');
        if (c.Status__c != 'Planned') throw no(409, 'started');
        if (!needs(c).isEmpty() || c.Session_1_Date__c < WCF_AppApi.todayEt()) throw no(409, 'not_ready');
        notYet(c);
        if (WCF_AppSafety.isOwn(person)) throw no(403, 'own_record');
        if ([SELECT Id FROM Contact WHERE Id = :person WITH USER_MODE LIMIT 1].isEmpty()) throw no(404, 'not_found');
        if (!WCF_CohortSeats.place(person, c.Id)) throw no(409, 'not_waiting');
        return person;
    }
    /** Nobody hears about a class earlier than 7 days before it. */
    static void notYet(Cohort__c c) { if (WCF_AppApi.todayEt() < c.Session_1_Date__c.addDays(-WCF_CohortStartNotices.FIRST_WORD_DAYS)) throw no(409, 'too_early'); }

    static void emails(Cohort__c c, Boolean go) {
        if (go) {
            if (c.Facilitator__c == null) throw no(409, 'needs_teacher');
            if (!needs(c).isEmpty() || c.Session_7_Date__c < WCF_AppApi.todayEt()) throw no(409, 'not_ready');
        }
        new Records().save(new Cohort__c(Id = c.Id, Automation_Enabled__c = go));
    }

    static void startNow(Cohort__c c) {
        if (c.Status__c != 'Planned') throw no(409, 'started');
        if (c.Session_1_Date__c == null || c.Session_1_Date__c > WCF_AppApi.todayEt()) throw no(409, 'not_yet');
        new Records().save(new Cohort__c(Id = c.Id, Status__c = 'Active'));
    }

    static void remove(Cohort__c c) {
        Records db = new Records();
        if (!removable(c, db)) throw no(409, 'in_use');
        db.drop(c.Id);
    }
    static Boolean removable(Cohort__c c, Records db) {
        return c.Status__c == 'Planned' && c.CreatedById == UserInfo.getUserId() && !c.Automation_Enabled__c && String.isBlank(c.Zoom_Meeting_ID__c)
            && !(c.Session_1_Date__c < WCF_AppApi.todayEt()) && !db.everUsed(c.Id);
    }

    // =========================== checking what comes in ===========================

    /** The class a step is about, still open and still as the page showed it. */
    static Cohort__c mine(Map<String, Object> b, Boolean asShown) {
        Id cid = WCF_AppNextClass.toId(b.get('cohort'), Cohort__c.SObjectType);
        if (cid == null || (asShown && !(b.get('stamp') instanceof String))) throw no(400, 'bad_request');
        Cohort__c c = new Records().one(cid);
        if (!GOING.contains(c.Status__c)) throw no(409, 'class_over');
        if (asShown && (String) b.get('stamp') != stampOf(c)) throw no(409, 'changed');
        return c;
    }

    /** Name, who it's for, seats and teacher. taken: seats that already belong to someone. */
    static void about(Cohort__c c, Map<String, Object> b, Integer taken) {
        Object name = b.get('name'), type = b.get('type'), cap = b.get('capacity');
        if (!(name instanceof String) || !(type instanceof String) || !TYPES.contains((String) type) || !(cap instanceof Integer)) throw no(400, 'bad_request');
        String said = ((String) name).normalizeSpace();
        if (said.length() < 3 || said.length() > NAME_MAX || !Pattern.matches('[\\p{L}\\p{N}][\\p{L}\\p{N} .,&\'()/-]*', said)) throw no(400, 'bad_name');
        Integer n = (Integer) cap;
        if (n < 1 || n > SEATS_MAX) throw no(400, 'bad_request');
        if (n < taken) throw no(409, 'seats_taken');
        Id teacher = WCF_AppNextClass.toId(b.get('teacher'), Contact.SObjectType);
        if (teacher == null && b.get('teacher') != null) throw no(400, 'bad_request');
        // Someone who taught before may be picked again; anyone else has to be a person this staff member can open.
        if (teacher != null && teacher != c.Facilitator__c && !new Map<Id, Contact>(new Records().teachers()).containsKey(teacher)
            && [SELECT Id FROM Contact WHERE Id = :teacher WITH USER_MODE LIMIT 1].isEmpty()) throw no(404, 'not_found');
        c.Name = said;
        c.Cohort_Type__c = (String) type;
        c.Capacity__c = n;
        c.Facilitator__c = teacher;
    }

    /** The seven nights, the time and the length. A night that is over stays as it was, and so do the time and length from then on. */
    static void nights(Cohort__c c, Map<String, Object> b) {
        Date today = WCF_AppApi.todayEt();
        List<Date> was = datesOf(c), ds = new List<Date>();
        Object raw = b.get('dates'), at = b.get('time'), len = b.get('minutes');
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() != WEEKS || !(at instanceof String) || !Pattern.matches('(0[6-9]|1[0-9]|2[0-2]):[0-5][05]', (String) at)
            || !(len instanceof Integer)) throw no(400, 'bad_request');
        for (Object o : (List<Object>) raw) ds.add(dateIn(o));
        Integer hour = Integer.valueOf(((String) at).left(2)), min = Integer.valueOf(((String) at).right(2)), minutes = (Integer) len;
        if (minutes < 30 || minutes > 480 || hour * 60 + min + minutes > 1440) throw no(400, 'bad_length');
        Time t = Time.newInstance(hour, min, 0, 0);
        Boolean begun = was[0] != null && was[0] < today;
        if (begun && (t != c.Session_Start_Time__c || minutes != c.Session_Length_Minutes__c)) throw no(409, 'begun');
        // Zoom makes a series on one weekday. Once it has it, a single night can move to another day.
        Boolean anyDay = String.isNotBlank(c.Zoom_Meeting_ID__c);
        for (Integer i = 0; i < WEEKS; i++) {
            if (was[i] != ds[i] && was[i] != null && was[i] < today) throw no(409, 'begun');
            if (was[i] != ds[i] && ds[i] < today) throw no(400, 'past_date');
            if (i > 0 && ds[i] <= ds[i - 1]) throw no(400, 'date_order');
            if (!anyDay && Math.mod(ds[0].daysBetween(ds[i]), 7) != 0) throw no(400, 'weekday');
        }
        if (ds[0].daysBetween(ds[WEEKS - 1]) > SPAN_DAYS) throw no(400, 'too_long');
        c.Session_1_Date__c = ds[0]; c.Session_2_Date__c = ds[1]; c.Session_3_Date__c = ds[2]; c.Session_4_Date__c = ds[3];
        c.Session_5_Date__c = ds[4]; c.Session_6_Date__c = ds[5]; c.Session_7_Date__c = ds[6];
        c.Start_Date__c = ds[0];
        c.Session_Start_Time__c = t;
        c.Session_Length_Minutes__c = minutes;
        String says = WCF_ParticipantEmail.dayTimeText(ds, t, minutes);
        if (says != null) c.Session_Day_Time__c = says;
    }

    static Date dateIn(Object o) {
        String s = o instanceof String ? (String) o : '';
        if (!Pattern.matches('20[0-9]{2}-[01][0-9]-[0-3][0-9]', s)) throw no(400, 'bad_request');
        Date d;
        try { d = Date.valueOf(s); } catch (Exception e) { throw no(400, 'bad_request'); }
        if (String.valueOf(d) != s) throw no(400, 'bad_request');
        return d;
    }
    static Boolean truth(Map<String, Object> b, String key) {
        if (!(b.get(key) instanceof Boolean)) throw no(400, 'bad_request');
        return (Boolean) b.get(key);
    }

    /** What a class still lacks before anyone can be offered a seat or emailed about it. */
    static List<String> needs(Cohort__c c) {
        List<String> out = new List<String>();
        if (datesOf(c).contains(null)) out.add('dates');
        if (c.Session_Start_Time__c == null) out.add('time');
        if (c.Session_Length_Minutes__c == null) out.add('length');
        return out;
    }

    // =========================== plumbing ===========================

    static List<Date> datesOf(Cohort__c c) {
        return new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c, c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
    }
    static String clock(Time t) { return t == null ? null : String.valueOf(t).left(5); }
    static String whenOf(Cohort__c c) { return String.join(new List<Object>{ datesOf(c), clock(c.Session_Start_Time__c), c.Session_Length_Minutes__c?.intValue() }, '|'); }
    /** The class as staff can change it, in one short word. What the background jobs write doesn't count. */
    static String stampOf(Cohort__c c) {
        String all = String.join(new List<Object>{ c.Id, c.Name, c.Status__c, c.Cohort_Type__c, c.Capacity__c?.intValue(), c.Facilitator__c, whenOf(c), c.Seat_Assignment__c, c.Automation_Enabled__c }, '|');
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(all))).left(16);
    }
    @TestVisible static Boolean sandbox() { return [SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox; }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/class-setup/').removeEnd('/').toLowerCase();
    }
    static WCF_AppNextClass.StopException no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }

    /** Every read and write of a class, past the role's own field access. Called only after WCF_AppNextClass.allowed(). */
    without sharing class Records {
        List<Cohort__c> open() {
            return [SELECT Id, Name, Status__c, Cohort_Type__c, Capacity__c, Facilitator__c, Facilitator__r.Name, Seat_Assignment__c, Automation_Enabled__c, Zoom_Meeting_ID__c, MailChimp_Segment_ID__c,
                Schedule_Notice_Due__c, CreatedById, CreatedDate, Start_Date__c, Session_Day_Time__c, Session_Start_Time__c, Session_Length_Minutes__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c,
                Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Status__c IN :GOING WITH SYSTEM_MODE ORDER BY Session_1_Date__c ASC NULLS LAST, Name LIMIT 50];
        }
        Cohort__c one(Id cid) {
            List<Cohort__c> cs = [SELECT Id, Name, Status__c, Cohort_Type__c, Capacity__c, Facilitator__c, Facilitator__r.Name, Seat_Assignment__c, Automation_Enabled__c, Zoom_Meeting_ID__c, MailChimp_Segment_ID__c,
                Schedule_Notice_Due__c, CreatedById, CreatedDate, Start_Date__c, Session_Day_Time__c, Session_Start_Time__c, Session_Length_Minutes__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c,
                Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Id = :cid WITH SYSTEM_MODE];
            if (cs.isEmpty()) throw no(404, 'not_found');
            return cs[0];
        }
        List<Cohort__c> named(String name) {
            return [SELECT Id, CreatedById, CreatedDate, Session_Start_Time__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c
                FROM Cohort__c WHERE Name = :name WITH SYSTEM_MODE LIMIT 5];
        }
        /** The newest class that isn't a test: a new one starts out like it. */
        Cohort__c latest() {
            List<Cohort__c> cs = [SELECT Session_Start_Time__c, Session_Length_Minutes__c, Capacity__c, Facilitator__c FROM Cohort__c WHERE (NOT Name LIKE 'ZZTEST%') WITH SYSTEM_MODE ORDER BY CreatedDate DESC LIMIT 1];
            return cs.isEmpty() ? null : cs[0];
        }
        /** Everyone who taught a class, the latest first. */
        List<Contact> teachers() {
            Map<Id, Contact> out = new Map<Id, Contact>();
            for (Cohort__c c : [SELECT Facilitator__c, Facilitator__r.Id, Facilitator__r.Name FROM Cohort__c WHERE Facilitator__c != null WITH SYSTEM_MODE ORDER BY CreatedDate DESC LIMIT 200])
                if (out.size() < 12 && !out.containsKey(c.Facilitator__c)) out.put(c.Facilitator__c, c.Facilitator__r);
            return out.values();
        }
        Map<Id, Integer> people(Set<Id> ids) {
            Map<Id, Integer> out = new Map<Id, Integer>();
            for (Id i : ids) out.put(i, 0);
            for (AggregateResult r : [SELECT Cohort__c c, COUNT(Id) n FROM Program_Enrollment__c WHERE Cohort__c IN :ids AND Status__c IN :WCF_CohortSeats.SEATED WITH SYSTEM_MODE GROUP BY Cohort__c])
                out.put((Id) r.get('c'), (Integer) r.get('n'));
            return out;
        }
        Integer linked(Id cid) {
            return [SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Status__c IN :WCF_CohortSeats.SEATED AND Zoom_Registrant_ID__c != null WITH SYSTEM_MODE];
        }
        Boolean firstNotices() {
            return [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.JobType = '7' AND CronJobDetail.Name = :FIRST_NOTICES_JOB AND State IN ('WAITING', 'ACQUIRED', 'EXECUTING') WITH SYSTEM_MODE] > 0;
        }
        Boolean everUsed(Id cid) {
            return [SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :cid WITH SYSTEM_MODE] > 0 || [SELECT COUNT() FROM WCF_Seat_Offer__c WHERE Cohort__c = :cid WITH SYSTEM_MODE] > 0;
        }
        void add(Cohort__c c) { Database.insert(c, AccessLevel.SYSTEM_MODE); }
        void save(Cohort__c c) { Database.update(c, AccessLevel.SYSTEM_MODE); }
        void drop(Id cid) { Database.delete(new Cohort__c(Id = cid), AccessLevel.SYSTEM_MODE); }
    }
}
