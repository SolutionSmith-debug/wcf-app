/**
 * WCF_AppNextClass: who is expected in the next Resiliency class, for staff in the WCF web app (Seth and A.J., Dec 23 2026:
 * "I'd like to look at that list so that we can bump off, move people into the cohort that are actually going to attend").
 * Called AS THE SIGNED-IN STAFF USER ("with sharing", USER_MODE), with the WCF_Class_Staff custom permission.
 *
 *   GET  /services/apexrest/wcfapp/v1/next-class/list[?id=<Cohort__c Id>]
 *        The classes being planned, one of them with who has a place or is held one, who is waiting (longest first) and
 *        whether the class fits the dates they picked, and who in a class now has missed sessions.
 *   POST /services/apexrest/wcfapp/v1/next-class/change   {"cohort","out":<enrollment or offer Id>|null,"person":<Contact Id>|null,"reason":"..."|null}
 *        Takes someone off the list, puts someone on it, or both at once (a swap). Someone taken off keeps their place in
 *        line for the next class. Offering a seat ahead of someone who has waited longer needs a reason.
 *   POST /services/apexrest/wcfapp/v1/next-class/confirm  {"offer"}         they said the day and time work: enrolls them
 *   GET  /services/apexrest/wcfapp/v1/next-class/missed   who in a class now has missed sessions, and who is flagged to review
 *   POST /services/apexrest/wcfapp/v1/next-class/keep     {"enrollment","keep":true|false}   reviewed: this person stays in their class
 *   POST /services/apexrest/wcfapp/v1/next-class/roll     {"enrollment"}    move someone who missed sessions to the next class now
 *   POST /services/apexrest/wcfapp/v1/next-class/rule     {"misses","inARow"}   how many missed sessions flag someone. Super admins only.
 *
 * Whoever runs a class (runs()) gets missed, keep and roll, and nothing else here: Seth, Dec 29 2026, "that should get
 * flagged for review. By AJ and the resiliency facilitator and the resiliency account permission set". Nobody is moved
 * unless one of them presses it. change and confirm answer with the whole list; keep, roll and rule with the missed one.
 *
 * The seat rules are WCF_CohortSeats and its triggers; the missed-session rule is WCF_ClassRules. Nobody changes their own place. Never returned: contact details, scores, flags, why a make-up closed.
 * Contract mirrored in the app's worker/next-class.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/next-class/*')
global with sharing class WCF_AppNextClass {
    public static final String PERM = 'WCF_Class_Staff';
    static final Integer MAX_WAITING = 200, REASON_MAX = 255;
    static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };

    public class StopException extends Exception { public Integer status; public String code; }
    public static StopException stop(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    public static Boolean allowed() { return FeatureManagement.checkPermission(PERM) && !WCF_AppTracks.closed(WCF_AppTracks.RESILIENCY); }

    /** May run a class: whoever plans them, and the Class facilitator track, which gets only the missed sessions in this file. */
    public static Boolean runs() { return allowed() || WCF_AppTracks.held().contains(WCF_AppTracks.FACILITATOR); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'list' && r != 'missed') throw stop(404, 'not_found');
            if (r == 'missed' ? !runs() : !allowed()) throw stop(403, 'forbidden');
            if (r == 'missed') {
                if (!req.params.isEmpty()) throw stop(400, 'bad_request');
                send(200, missedNow());
                return;
            }
            String raw = req.params.get('id');
            Id cid = toId(raw, Cohort__c.SObjectType);
            if (req.params.size() > (raw == null ? 0 : 1) || (raw != null && cid == null)) throw stop(400, 'bad_id');
            send(200, board(cid));
        } catch (Exception e) { failed('GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            String r = route(req);
            if (!new Set<String>{ 'change', 'confirm', 'keep', 'roll', 'rule' }.contains(r) || !req.params.isEmpty()) throw stop(404, 'not_found');
            if (r == 'keep' || r == 'roll' ? !runs() : !allowed()) throw stop(403, 'forbidden');
            Map<String, Object> b = body(req);
            sp = Database.setSavepoint();
            Id cid;
            if (r == 'change') cid = change(b);
            else if (r == 'confirm') cid = confirm(b);
            else if (r == 'keep') keep(b);
            else if (r == 'roll') rollNow(b);
            else saveRule(b);
            send(200, r == 'change' || r == 'confirm' ? board(cid) : missedNow());
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            WCF_CohortSeats.pauseRefill = false;
            failed('POST', e);
        }
    }

    // =========================== the list ===========================

    static Map<String, Object> board(Id cid) {
        Date today = WCF_AppApi.todayEt();
        List<Cohort__c> planned = [SELECT Id, Name, Status__c, Seat_Assignment__c, Cohort_Type__c, Capacity__c, Start_Date__c, Session_1_Date__c, Session_Day_Time__c
            FROM Cohort__c WHERE Status__c = 'Planned' WITH USER_MODE ORDER BY Start_Date__c ASC NULLS LAST, Name LIMIT 20];
        Cohort__c c;
        for (Cohort__c k : planned) if (cid == null ? c == null : k.Id == cid) c = k;
        if (cid != null && c == null) throw stop(404, 'not_found');
        List<Object> classes = new List<Object>();
        for (Cohort__c k : planned) classes.add(new Map<String, Object>{ 'id' => k.Id, 'name' => k.Name, 'start' => day(WCF_CohortSeats.startOf(k)) });

        Date start = c == null ? null : WCF_CohortSeats.startOf(c);
        List<Object> expected = new List<Object>();
        Set<Id> before = new Set<Id>();
        Set<Id> own = WCF_AppSafety.ownContacts();
        if (c != null) {
            for (Program_Enrollment__c pe : [SELECT Id, Contact__c, Contact__r.Name, Contact__r.Cohort_Wait_Since__c, Contact__r.Class_Start_From__c, Contact__r.Class_Start_To__c
                    FROM Program_Enrollment__c WHERE Cohort__c = :c.Id AND Status__c IN :SEATED WITH USER_MODE ORDER BY Contact__r.LastName, Contact__r.FirstName LIMIT 200])
                expected.add(person(pe.Id, 'enrolled', pe.Contact__c, pe.Contact__r, start, own));
            for (WCF_Seat_Offer__c o : [SELECT Id, Status__c, Contact__c, Contact__r.Name, Contact__r.Cohort_Wait_Since__c, Contact__r.Class_Start_From__c, Contact__r.Class_Start_To__c
                    FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id AND Contact__c != null WITH USER_MODE ORDER BY Offered_On__c, Name LIMIT 500]) {
                if (o.Status__c == WCF_CohortSeats.OFFERED) expected.add(person(o.Id, 'held', o.Contact__c, o.Contact__r, start, own));
                else before.add(o.Contact__c);
            }
        }

        // Waiting: who, from the seat rules; their names and dates, as this staff member may read them.
        Set<Id> ids = new Set<Id>();
        List<Contact> line = WCF_CohortSeats.waitingList();
        for (Contact k : line) ids.add(k.Id);
        ids.removeAll(WCF_CohortSeats.notAvailable(ids, null));
        Set<Id> shown = new Set<Id>();
        for (Contact k : line) if (ids.contains(k.Id) && shown.size() < MAX_WAITING) shown.add(k.Id);
        Map<Id, Contact> names = new Map<Id, Contact>([SELECT Id, Name, Cohort_Wait_Since__c, Class_Start_From__c, Class_Start_To__c FROM Contact WHERE Id IN :shown WITH USER_MODE]);
        List<Object> waiting = new List<Object>();
        for (Contact k : line) if (names.containsKey(k.Id)) {
            Map<String, Object> row = person(null, 'waiting', k.Id, names.get(k.Id), start, own);
            row.put('before', before.contains(k.Id));
            waiting.add(row);
        }

        Map<String, Object> out = missedNow();
        out.putAll(new Map<String, Object>{
            'today' => day(today), 'classes' => classes,
            'cohort' => c == null ? null : new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'start' => day(start), 'dayTime' => c.Session_Day_Time__c,
                'capacity' => WCF_CohortSeats.capacity(c), 'offering' => c.Seat_Assignment__c == WCF_CohortSeats.MODE_OFFER },
            'expected' => expected, 'waiting' => waiting, 'waitingTotal' => ids.size()
        });
        return out;
    }

    static Map<String, Object> missedNow() {
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'missed' => missed(WCF_AppSafety.ownContacts()), 'rule' => WCF_ClassRules.rule().asMap(),
            'canSetRule' => allowed() && FeatureManagement.checkPermission('WCF_Super_Admin') };
    }

    /** ref: the enrollment or offer a change names. fits: null when there is nothing to compare. */
    static Map<String, Object> person(Id ref, String state, Id pid, Contact k, Date start, Set<Id> own) {
        Boolean picked = k.Class_Start_From__c != null || k.Class_Start_To__c != null;
        return new Map<String, Object>{ 'ref' => ref, 'state' => state, 'personId' => pid, 'name' => k.Name, 'since' => day(k.Cohort_Wait_Since__c),
            'from' => day(k.Class_Start_From__c), 'to' => day(k.Class_Start_To__c),
            'fits' => picked && start != null ? (Object) WCF_CohortSeats.fits(start, k.Class_Start_From__c, k.Class_Start_To__c) : null, 'own' => own.contains(pid) };
    }

    /** People in a class now who have missed sessions, the most first, and anyone staff marked to keep. Never the staff member's own. */
    static List<Object> missed(Set<Id> own) {
        // Keep and the reviewed weeks come from the rule: the Class facilitator track can't read those fields themselves.
        Map<Id, Program_Enrollment__c> pes = new Map<Id, Program_Enrollment__c>([SELECT Id, Contact__c, Contact__r.Name, Cohort__c, Cohort__r.Name
            FROM Program_Enrollment__c WHERE Cohort__r.Status__c = 'Active' AND Status__c IN :SEATED AND Contact__c != null WITH USER_MODE ORDER BY Contact__r.LastName LIMIT 500]);
        WCF_ClassRules.Rule r = WCF_ClassRules.rule();
        Map<Id, WCF_ClassRules.Standing> all = WCF_ClassRules.standings(pes.keySet(), System.now());
        List<Object> out = new List<Object>();
        for (Integer n = 7; n >= 0; n--) for (Program_Enrollment__c pe : pes.values()) {
            WCF_ClassRules.Standing s = all.get(pe.Id);
            if (s == null || own.contains(pe.Contact__c) || s.weeks.size() != n || (n == 0 && s.open.isEmpty() && !s.keep)) continue;
            out.add(new Map<String, Object>{ 'enrollment' => pe.Id, 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name, 'cohortId' => pe.Cohort__c, 'cohort' => pe.Cohort__r.Name,
                'weeks' => s.weeks, 'open' => s.open, 'last' => day(s.last), 'atLimit' => s.atLimit(r), 'flagged' => s.flagged(r), 'week1' => s.week1, 'canMove' => s.canMove, 'keep' => s.keep });
        }
        return out;
    }

    /** Who is flagged for missed sessions, for the list of everything waiting (WCF_AppTodo). Null: not this person's to work in. */
    public static List<Object> toReview() {
        if (!allowed()) return null;
        List<Object> rows = new List<Object>();
        for (Object o : missed(WCF_AppSafety.ownContacts())) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (m.get('flagged') == true) rows.add(new Map<String, Object>{ 'id' => m.get('enrollment'), 'personId' => m.get('personId'), 'who' => m.get('name'),
                'cohort' => m.get('cohort'), 'weeks' => m.get('weeks'), 'week1' => m.get('week1'), 'since' => m.get('last') });
        }
        return rows;
    }

    // =========================== changes ===========================

    static Id change(Map<String, Object> b) {
        if (!new Set<String>{ 'cohort', 'out', 'person', 'reason' }.containsAll(b.keySet())) throw stop(400, 'bad_request');
        Id cid = toId(b.get('cohort'), Cohort__c.SObjectType), person = toId(b.get('person'), Contact.SObjectType);
        Id offer = toId(b.get('out'), WCF_Seat_Offer__c.SObjectType), seat = toId(b.get('out'), Program_Enrollment__c.SObjectType);
        Object why = b.get('reason');
        if (cid == null || (b.get('person') != null && person == null) || (b.get('out') != null && offer == null && seat == null) || (b.get('person') == null && b.get('out') == null)
            || (why != null && (!(why instanceof String) || ((String) why).length() > REASON_MAX))) throw stop(400, 'bad_request');
        if ([SELECT Id FROM Cohort__c WHERE Id = :cid AND Status__c = 'Planned' WITH USER_MODE LIMIT 1].isEmpty()) throw stop(409, 'changed');
        WCF_CohortSeats.pauseRefill = true;
        if (offer != null) {
            WCF_Seat_Offer__c o = heldOffer(offer, cid);
            Database.update(new WCF_Seat_Offer__c(Id = o.Id, Status__c = 'Withdrawn'), AccessLevel.USER_MODE);
        } else if (seat != null) {
            mineToChange(seat, cid);
            WCF_ClassRules.backToWaiting(new Set<Id>{ seat }, false);
        }
        if (person != null) {
            if (WCF_AppSafety.isOwn(person)) throw stop(403, 'own_record');
            if ([SELECT Id FROM Contact WHERE Id = :person WITH USER_MODE LIMIT 1].isEmpty()) throw stop(404, 'not_found');
            WCF_CohortSeats.freeKey(person, cid);
            Database.insert(new WCF_Seat_Offer__c(Contact__c = person, Cohort__c = cid, Status__c = WCF_CohortSeats.OFFERED,
                Exception_Reason__c = String.isBlank((String) why) ? null : ((String) why).trim()), AccessLevel.USER_MODE);
        }
        WCF_CohortSeats.pauseRefill = false;
        WCF_CohortSeats.fillAll();
        return cid;
    }

    static Id confirm(Map<String, Object> b) {
        Id offer = toId(b.get('offer'), WCF_Seat_Offer__c.SObjectType);
        if (offer == null || b.size() != 1) throw stop(400, 'bad_request');
        WCF_Seat_Offer__c o = heldOffer(offer, null);
        Database.update(new WCF_Seat_Offer__c(Id = o.Id, Class_Time_Confirmed__c = true, Status__c = WCF_CohortSeats.ACCEPTED), AccessLevel.USER_MODE);
        return o.Cohort__c;
    }

    static void keep(Map<String, Object> b) {
        Id seat = toId(b.get('enrollment'), Program_Enrollment__c.SObjectType);
        if (seat == null || b.size() != 2 || !(b.get('keep') instanceof Boolean)) throw stop(400, 'bad_request');
        mineToReview(seat);
        WCF_ClassRules.review(seat, (Boolean) b.get('keep'));
    }

    static void rollNow(Map<String, Object> b) {
        Id seat = toId(b.get('enrollment'), Program_Enrollment__c.SObjectType);
        if (seat == null || b.size() != 1) throw stop(400, 'bad_request');
        mineToReview(seat);
        // Only someone who has missed a session: anything else is not this button's job.
        WCF_ClassRules.Standing s = WCF_ClassRules.standings(new Set<Id>{ seat }, System.now()).get(seat);
        if (s == null || !s.canMove || s.weeks.isEmpty()) throw stop(409, 'changed');
        List<String> notEmailed = new List<String>();
        if (WCF_ClassRules.roll(new Set<Id>{ seat }, notEmailed).isEmpty()) throw stop(409, 'changed');
        if (!notEmailed.isEmpty()) WCF_ResiliencyAlert.sendClass('WCF missed sessions: an email did not go out', 'Moved to the next class, but not told by email yet:\n' + String.join(notEmailed, '\n'));
    }

    static void saveRule(Map<String, Object> b) {
        if (!FeatureManagement.checkPermission('WCF_Super_Admin')) throw stop(403, 'super_only');
        if (b.size() != 2 || !(b.get('inARow') instanceof Boolean) || !(b.get('misses') instanceof Integer)) throw stop(400, 'bad_request');
        Integer n = (Integer) b.get('misses');
        if (n < 1 || n > 6) throw stop(400, 'bad_request');
        WCF_ClassRules.save(n, (Boolean) b.get('inARow'));
    }

    /** An open offer this staff member can see and may answer for. Someone else may have settled it since the page was opened. */
    static WCF_Seat_Offer__c heldOffer(Id oid, Id cid) {
        List<WCF_Seat_Offer__c> os = [SELECT Id, Contact__c, Cohort__c, Status__c FROM WCF_Seat_Offer__c WHERE Id = :oid WITH USER_MODE LIMIT 1];
        if (os.isEmpty()) throw stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(os[0].Contact__c)) throw stop(403, 'own_record');
        if (os[0].Status__c != WCF_CohortSeats.OFFERED || (cid != null && os[0].Cohort__c != cid)) throw stop(409, 'changed');
        return os[0];
    }
    /** An enrollment this staff member can see, still in its class. Never their own. */
    static Program_Enrollment__c seated(Id seat) {
        List<Program_Enrollment__c> pes = [SELECT Id, Contact__c, Cohort__c, Cohort__r.Status__c, Status__c FROM Program_Enrollment__c WHERE Id = :seat WITH USER_MODE LIMIT 1];
        if (pes.isEmpty()) throw stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(pes[0].Contact__c)) throw stop(403, 'own_record');
        if (!SEATED.contains(pes[0].Status__c)) throw stop(409, 'changed');
        return pes[0];
    }
    /** The two answers to a missed-session flag, in a class running now: whoever runs classes may give them, so no edit access is asked for. */
    static void mineToReview(Id seat) { if (seated(seat).Cohort__r.Status__c != 'Active') throw stop(409, 'changed'); }
    /** An enrollment this staff member may edit. */
    static void mineToChange(Id seat, Id cid) {
        if (seated(seat).Cohort__c != cid) throw stop(409, 'changed');
        List<UserRecordAccess> a = [SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = :UserInfo.getUserId() AND RecordId = :seat];
        if (a.isEmpty() || !a[0].HasEditAccess || !Schema.SObjectType.Program_Enrollment__c.fields.Keep_In_Cohort__c.isUpdateable()) throw stop(403, 'forbidden');
    }

    /** The seat rules answer in words written for Salesforce. The app gets a short code for each. */
    @TestVisible static String codeOf(String said) {
        if (said == null) return 'rejected';
        if (said.contains('Exception Reason')) return 'needs_reason';
        if (said.contains('cohort is full')) return 'full';
        if (said.contains('not taking seat offers')) return 'not_offering';
        if (said.contains('Only people at Interest Status')) return 'changed';
        if (said.contains('already') || said.contains('removed from the program')) return 'not_available';
        return 'rejected';
    }

    // =========================== plumbing (WCF_AppClassNotes and WCF_AppFormTime use it too) ===========================
    public static void failed(String verb, Exception e) {
        if (e instanceof StopException) { StopException s = (StopException) e; send(s.status, err(s.code)); return; }
        if (e instanceof System.DmlException) {
            String c = codeOf(e.getMessage());
            Boolean denied = c == 'rejected' && String.valueOf(((DmlException) e).getDmlType(0)).startsWith('INSUFFICIENT_ACCESS');
            if (c == 'rejected') System.debug(LoggingLevel.ERROR, 'WCF_AppNextClass ' + verb + ': ' + e.getMessage());
            send(denied ? 403 : c == 'rejected' ? 400 : 409, err(denied ? 'forbidden' : c));
            return;
        }
        if (e instanceof System.QueryException || e instanceof System.NoAccessException || e instanceof System.SecurityException) { send(403, err('forbidden')); return; }
        System.debug(LoggingLevel.ERROR, 'WCF_AppNextClass ' + verb + ' ' + e.getTypeName() + ': ' + e.getMessage());
        send(500, err('server_error'));
    }
    /** The request's JSON object, or a 400. */
    public static Map<String, Object> body(RestRequest req) {
        Object o;
        try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { o = null; }
        if (!(o instanceof Map<String, Object>)) throw stop(400, 'bad_json');
        return (Map<String, Object>) o;
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/next-class/').removeEnd('/').toLowerCase();
    }
    public static Id toId(Object raw, Schema.SObjectType t) {
        String s = raw instanceof String ? (String) raw : null;
        if (s == null || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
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
