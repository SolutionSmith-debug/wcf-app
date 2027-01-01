/**
 * WCF_MemberApi: what the WCF web app may read for members (participants), who have no Salesforce login.
 *
 *   GET /services/apexrest/wcfmember/v1/home?contact=<Contact Id>    that person's own program steps
 *   GET /services/apexrest/wcfmember/v1/class?contact=<Contact Id>   that person's own class: dates, meeting time, their Zoom link,
 *                                                                    their team, their check-in dates
 *   GET /services/apexrest/wcfmember/v1/course                       the seven weeks and the workbook (the same for everyone)
 *   GET /services/apexrest/wcfmember/v1/classmates?contact=<Id>      the other people in that person's class: first name,
 *                                                                    last initial, team and the Id of their profile photo
 *   GET /services/apexrest/wcfmember/v1/graduates?contact=<Id>       once that person has finished: everyone else who has,
 *                                                                    first name, last initial, the month their class began
 *                                                                    and the Id of their profile photo
 *   GET /services/apexrest/wcfmember/v1/interest?since=<ISO time>    new Resiliency interest forms marked for the app, to send account invitations,
 *                                                                    with what participants report so far (group figures only) for that email
 *                                       &after=<outreach Id>          (the next page: what follows that record, opened at that time)
 *   GET /services/apexrest/wcfmember/v1/intake?contact=<Contact Id>  whether to remind that person about the first questions, and at which address
 *   GET /services/apexrest/wcfmember/v1/newcomers?since=<day>       people with an app account who came into Resiliency on that day or later (the
 *                                                                    interest form, or a service dog application): the day, for the reminders about
 *                                                                    the first questions
 *   POST /services/apexrest/wcfmember/v1/accounts {"accounts":[{"contact","on"}]}   who has an app account and since when (App_Account_On__c), so
 *                                                                    Salesforce's own emails can open the app for them. Up to 50.
 *   POST /services/apexrest/wcfmember/v1/invited {"contacts":[…]}    for the daily reminder to people who were invited and have no account
 *                                                                    yet: each one's address today, or that there must be no email. Up to 50.
 *   GET /services/apexrest/wcfmember/v1/call?contact=<Contact Id>    whether that person has asked for a call that is still waiting
 *   POST /services/apexrest/wcfmember/v1/call  {"contact","about","when","note","phone"}   "Ask WCF to call me": opens a Call Request
 *                                                                    outreach. note (why they're asking) and phone (a number to add or
 *                                                                    change) are optional
 *   POST /services/apexrest/wcfmember/v1/phone {"contact","phone"}   that person's own phone number, added or changed on their Contact
 *   POST /services/apexrest/wcfmember/v1/rate  {"contact","rater","week","rating"}   one-tap session rating (Session_Feedback__c)
 *   POST /services/apexrest/wcfmember/v1/zoom-tested  {"contact"}   "I tested Zoom" before the first class: stamps
 *                                                                    Program_Enrollment__c.Zoom_Tested_On__c on their class
 *
 * /home also carries, per program, the stage the member's journey bar shows ("stage"), and for Resiliency the 30-day
 * and 60-day check-ins ("followUps") and whether their intake check-in waits for them ("intakeOpen"). A service dog decline reads as "review", like the steps (given by phone first).
 *
 * /class also takes rater=<64 hex>: the app's one-way key for this member, so it can show which sessions they rated.
 *
 * It is called by one Salesforce user, "WCF App Member Service", whose permission set (WCF_Member_Service) grants
 * this class and no object at all. So the class runs "without sharing" and in system mode on purpose, and these
 * answers are everything that user can reach: its key opens no record, list, report or search by itself. Its only writes
 * are a call request (one waiting at a time per person), their own phone number, a session rating (one per session per member),
 * the day they tested Zoom on their own class enrollment and the day their app account was made.
 *
 * The app sends the Contact Id of the signed-in member's own session and checks it again on the answer.
 * Members see plain steps. Never notes, scores, flags, staff names (so no facilitator), attendance, or a decision not
 * yet given by phone. Other members appear by first name and last initial only, never with an Id, email, phone or
 * address (Seth, Dec 21 2026: classmates see each other; graduates see every other graduate; no opt-out). The one Id
 * sent with them is their profile photo's File Id (WCF_MemberPhoto), which the app swaps for a ref of its own before
 * any browser sees the list (Seth, Dec 21 2026: whoever sees the name sees the photo). canSee() is the same rule
 * (and the leaderboard's, and that of people open to being contacted),
 * asked about one person, for WCF_MemberPhoto to check before it sends anyone's photo.
 * Contract mirrored in the app's worker/member-data.ts, worker/interest.ts, worker/account-marks.ts,
 * worker/intake-reminders.ts and worker/invite-reminders.ts.
 *
 * Session ratings stay anonymous, like the Session Feedback form (FormAssembly Form 18) they sit beside: the record
 * holds the week, the rating, the class and the app's one-way rater key, never the Contact.
 */
@RestResource(urlMapping='/wcfmember/v1/*')
global without sharing class WCF_MemberApi {
    /** One page of interest forms. When a page is full, the app asks for what follows its last record. */
    @TestVisible static final Integer PAGE = 50;
    /** Comes before every record's Id. */
    static final Id FIRST = '000000000000000AAA';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/').removeEnd('/').toLowerCase();
            if (r == 'home') {
                Id cid = contactId(req.params.get('contact'));
                if (cid == null) { send(400, err('bad_id')); return; }
                Map<String, Object> h = home(cid);
                if (h == null) { send(404, err('not_found')); return; }
                send(200, h);
                return;
            }
            if (r == 'class') {
                Id cid = contactId(req.params.get('contact'));
                String rater = req.params.get('rater');
                if (cid == null || (rater != null && !isRater(rater))) { send(400, err('bad_id')); return; }
                Map<String, Object> c = myClass(cid, rater);
                if (c == null) { send(404, err('not_found')); return; }
                send(200, c);
                return;
            }
            if (r == 'classmates' || r == 'graduates') {
                Id cid = contactId(req.params.get('contact'));
                if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                Map<String, Object> c = r == 'classmates' ? classmates(cid) : graduates(cid);
                if (c == null) { send(404, err('not_found')); return; }
                send(200, c);
                return;
            }
            if (r == 'course') {
                if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
                send(200, course());
                return;
            }
            if (r == 'call') {
                Id cid = contactId(req.params.get('contact'));
                if (cid == null) { send(400, err('bad_id')); return; }
                Map<String, Object> c = callState(cid);
                if (c == null) { send(404, err('not_found')); return; }
                send(200, c);
                return;
            }
            if (r == 'interest') {
                DateTime since = toTime(req.params.get('since'));
                if (since == null) { send(400, err('bad_time')); return; }
                Id after = req.params.containsKey('after') ? toId(req.params.get('after'), WCF_Outreach__c.SObjectType) : FIRST;
                if (after == null) { send(400, err('bad_id')); return; }
                List<Object> items = interest(since, after);
                Map<String, Object> out = new Map<String, Object>{ 'items' => items };
                if (!items.isEmpty()) out.put('program', program());
                send(200, out);
                return;
            }
            if (r == 'intake') {
                Id cid = contactId(req.params.get('contact'));
                if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                Map<String, Object> i = intake(cid);
                if (i == null) { send(404, err('not_found')); return; }
                send(200, i);
                return;
            }
            if (r == 'newcomers') {
                Date since = toDay(req.params.get('since'));
                if (since == null || req.params.size() != 1) { send(400, err('bad_time')); return; }
                send(200, new Map<String, Object>{ 'people' => newcomers(since) });
                return;
            }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApi ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** The member's writes. Each names the Contact from the app's session. The note on a call request is the only free text. */
    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/').removeEnd('/').toLowerCase();
            if (r != 'call' && r != 'phone' && r != 'rate' && r != 'zoom-tested' && r != 'invited' && r != 'accounts') { send(404, err('not_found')); return; }
            if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'invited') {
                List<Id> asked;
                try { asked = WCF_AppInvites.ids(body.get('contacts'), WCF_AppInvites.MAX_REACH); } catch (WCF_Fitness.StopException e) { send(e.status, err(e.code)); return; }
                send(200, WCF_AppInvites.reach(asked));
                return;
            }
            if (r == 'accounts') {
                Map<Id, Date> days = accountDays(body);
                if (days == null) { send(400, err('bad_request')); return; }
                send(200, markAccounts(days));
                return;
            }
            Id cid = contactId(body.get('contact') instanceof String ? (String) body.get('contact') : null);
            if (cid == null) { send(400, err('bad_id')); return; }
            if (r == 'call') { askForCall(cid, body); return; }
            if (r == 'phone') { changePhone(cid, body); return; }
            if (r == 'zoom-tested') { zoomTested(cid, body); return; }
            rate(cid, body);
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApi POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== "Ask WCF to call me" ===========================
    /**
     * What the member picked, in the words staff see on the outreach. Since Dec 29 2026 (Seth: "a details box where you can enter
     * free text if you want to include a note on why you are requesting") they can add a note too. It is kept in a field of its
     * own, Member_Note__c, and never in Details__c or Log__c: staff emails, reports and AI agents read those.
     */
    @TestVisible static final Map<String, String> CALL_ABOUT = new Map<String, String>{
        'class' => 'My class', 'checkin' => 'A check-in', 'dog' => 'The service dog program', 'other' => 'Something else' };
    @TestVisible static final Map<String, String> CALL_WHEN = new Map<String, String>{
        'morning' => 'Morning', 'afternoon' => 'Afternoon', 'evening' => 'Evening', 'any' => 'Any time' };

    static final Set<String> CALL_KEYS = new Set<String>{ 'contact', 'about', 'when', 'note', 'phone' };
    /** Longest note, and the most one request holds when a second window adds to it. NOTE_MAX is mirrored in the app's src/lib/call.ts. */
    @TestVisible static final Integer NOTE_MAX = 1000, NOTES_MAX = 4000;
    /** A number as the app writes it: "(352) 555-0100", or + and the country code for one outside the US and Canada. */
    static final String PHONE_FORM = '\\([2-9]\\d{2}\\) [2-9]\\d{2}-\\d{4}|\\+[2-9]\\d{7,14}';
    static final String MEMBER_IN_APP = ' | Member, in the WCF app | ';

    static WCF_Outreach__c waitingCall(Id cid) {
        List<WCF_Outreach__c> os = [SELECT Id, Opened_On__c, Member_Note__c, Log__c FROM WCF_Outreach__c WHERE Contact__c = :cid
            AND Reason__c = :WCF_AppApi.REASON_CALL AND Status__c = :WCF_Outreach.PENDING ORDER BY Opened_On__c DESC LIMIT 1];
        return os.isEmpty() ? null : os[0];
    }

    /** An extension at the end of a number: "x12", "ext. 12", "#12". Its digits aren't the end of the number. */
    static final String EXTENSION = '(?i)(extension|extn|ext|x|#)\\D{0,3}\\d{1,6}\\D*$';

    /** Whether a call request is still waiting, and the last four digits of the number staff will call (the member's own). */
    static Map<String, Object> callState(Id cid) {
        List<Contact> cs = [SELECT Id, MobilePhone, Phone, HomePhone FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        Contact c = cs[0];
        String p = String.isNotBlank(c.MobilePhone) ? c.MobilePhone : String.isNotBlank(c.Phone) ? c.Phone : c.HomePhone;
        String digits = p == null ? '' : p.replaceFirst(EXTENSION, '').replaceAll('[^0-9]', '');
        WCF_Outreach__c o = waitingCall(cid);
        return new Map<String, Object>{
            'contactId' => c.Id, 'waiting' => o != null,
            'askedOn' => o == null || o.Opened_On__c == null ? null : o.Opened_On__c.format('yyyy-MM-dd', 'America/New_York'),
            'phoneEnding' => digits.length() >= 7 ? digits.right(4) : null
        };
    }

    /**
     * Opens one Call Request outreach for staff (My Work in the app, and the open-outreach lists). One waiting at a time: a note sent
     * while one waits is added to it, so it is never lost. support = the note has a watch phrase in it (WCF_Forum's list), so the app
     * shows the writer the crisis lines. Nothing is kept about that and nobody is told.
     */
    static void askForCall(Id cid, Map<String, Object> body) {
        String about = CALL_ABOUT.get(body.get('about') instanceof String ? (String) body.get('about') : '');
        String whenText = CALL_WHEN.get(body.get('when') instanceof String ? (String) body.get('when') : '');
        Object n = body.get('note'), p = body.get('phone');
        if (about == null || whenText == null || !CALL_KEYS.containsAll(body.keySet())
            || (n != null && (!(n instanceof String) || ((String) n).length() > NOTE_MAX)) || (p != null && !isPhone(p))) { send(400, err('bad_request')); return; }
        String note = n == null || String.isBlank((String) n) ? null : ((String) n).trim();
        // One at a time for one person, so two windows can't open two requests.
        if ([SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE].isEmpty()) { send(404, err('not_found')); return; }
        Boolean created = false;
        WCF_Outreach__c had = waitingCall(cid);
        if (had == null) {
            String details = 'Asked for a call in the WCF app. About: ' + about + '. Best time: ' + whenText + ' (Eastern).'
                + (note == null ? '' : ' They left a note: read it on their page in the app.');
            WCF_Outreach__c o = WCF_Outreach.newOutreach(cid, null, WCF_AppApi.REASON_CALL, details);
            o.Log__c = WCF_Outreach.stamp(System.now()) + MEMBER_IN_APP + 'Asked for a call. About: ' + about + '. Best time: ' + whenText + ' (Eastern)'
                + (note == null ? '' : '. Left a note');
            o.Member_Note__c = note;
            insert o;
            created = true;
        } else if (note != null && (had.Member_Note__c == null || !had.Member_Note__c.contains(note))) {
            String both = had.Member_Note__c == null ? note : had.Member_Note__c + '\n\n' + note;
            if (both.length() > NOTES_MAX) { send(409, err('note_full')); return; }
            update new WCF_Outreach__c(Id = had.Id, Member_Note__c = both,
                Log__c = WCF_AppApi.withLine(had.Log__c, WCF_Outreach.stamp(System.now()) + MEMBER_IN_APP + 'Left a note'));
        }
        if (p != null) savePhone(cid, (String) p);
        Map<String, Object> out = callState(cid);
        out.put('created', created);
        WCF_Forum.Config cfg = WCF_Forum.config();
        out.put('support', note != null && cfg.supportNote && WCF_Forum.watched(note, cfg.phrases));
        send(200, out);
    }

    // =========================== their own phone number ===========================
    static Boolean isPhone(Object raw) { return raw instanceof String && Pattern.matches(PHONE_FORM, (String) raw); }
    static String phoneDigits(String s) {
        String d = s == null ? '' : s.replaceFirst(EXTENSION, '').replaceAll('[^0-9]', '');
        return d.length() == 11 ? d.removeStart('1') : d;
    }

    /** "If a phone number is not stored, it should be able to be added directly from the web app" (Seth, Dec 29 2026). */
    static void changePhone(Id cid, Map<String, Object> body) {
        if (body.size() != 2 || !isPhone(body.get('phone'))) { send(400, err('bad_request')); return; }
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
        savePhone(cid, (String) body.get('phone'));
        send(200, callState(cid));
    }

    /**
     * Saves to Mobile, the number staff and the app read first. A different mobile number that was there moves to Other Phone when that
     * is empty, because Mobile has no history. A yes to texts was for the old number, so it ends with it. A call request that is waiting
     * says the number changed, never the number.
     */
    static void savePhone(Id cid, String phone) {
        Contact c = [SELECT Id, MobilePhone, OtherPhone, SMS_Consent__c FROM Contact WHERE Id = :cid FOR UPDATE];
        if (phoneDigits(c.MobilePhone) == phoneDigits(phone)) return;
        Contact up = new Contact(Id = cid, MobilePhone = phone);
        if (String.isNotBlank(c.MobilePhone)) {
            if (String.isBlank(c.OtherPhone)) up.OtherPhone = c.MobilePhone;
            if (c.SMS_Consent__c == true) { up.SMS_Consent__c = false; up.SMS_Consent_Date__c = null; }
        }
        update up;
        WCF_Outreach__c o = waitingCall(cid);
        if (o != null) update new WCF_Outreach__c(Id = o.Id, Log__c = WCF_AppApi.withLine(o.Log__c, WCF_Outreach.stamp(System.now()) + MEMBER_IN_APP + 'Updated their phone number'));
    }

    // =========================== one-tap session rating ===========================
    /** A session can be rated from the time it starts until this many days after it. */
    @TestVisible static final Integer RATE_DAYS = 7;

    static Boolean isRater(String s) { return s != null && Pattern.matches('[0-9a-f]{64}', s); }

    /** Session_Feedback__c.Week__c holds "Week 3 - Values Based Goals", the same labels Form 18 uses. */
    @TestVisible static Map<Integer, String> weekLabels() {
        Map<Integer, String> out = new Map<Integer, String>();
        for (Schema.PicklistEntry e : Session_Feedback__c.Week__c.getDescribe().getPicklistValues()) {
            Integer n = weekNumber(e.getValue());
            if (e.isActive() && n != null && !out.containsKey(n)) out.put(n, e.getValue());
        }
        return out;
    }
    @TestVisible static Integer weekNumber(String label) {
        if (label == null) return null;
        Matcher m = Pattern.compile('^Week (\\d{1,2})( .*)?$').matcher(label);
        return m.matches() ? Integer.valueOf(m.group(1)) : null;
    }

    /** This member's ratings in this class: week -> 1 to 5. */
    static List<Object> ratings(Id cohortId, String rater) {
        List<Object> out = new List<Object>();
        if (cohortId == null || !isRater(rater)) return out;
        for (Session_Feedback__c f : [SELECT Week__c, Overall_Rating__c FROM Session_Feedback__c
                WHERE Rater_Key__c = :rater AND Cohort__c = :cohortId AND Overall_Rating__c != null ORDER BY Submission_Date__c LIMIT 20]) {
            Integer n = weekNumber(f.Week__c);
            if (n != null) out.add(new Map<String, Object>{ 'week' => n, 'rating' => f.Overall_Rating__c.intValue() });
        }
        return out;
    }

    /**
     * Same scale and words as Form 18's "Overall, how was today's session?" (1 Poor to 5 Excellent), on the same object, so
     * the ratings sit together. Only a session of the member's own class, once it has started and for RATE_DAYS after.
     * Tapping again changes the rating; it never adds a second one.
     */
    static void rate(Id cid, Map<String, Object> body) {
        Object w = body.get('week'), g = body.get('rating'), k = body.get('rater');
        String rater = k instanceof String ? (String) k : null;
        if (!(w instanceof Integer) || !(g instanceof Integer) || !isRater(rater) || body.size() != 4) { send(400, err('bad_request')); return; }
        Integer week = (Integer) w, rating = (Integer) g;
        if (week < 1 || week > 7 || rating < 1 || rating > 5) { send(400, err('bad_request')); return; }
        Program_Enrollment__c pe = current(cid);
        if (pe == null) { send(409, err('no_class')); return; }
        Cohort__c c = pe.Cohort__r;
        List<Date> ds = new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
                                        c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
        Date d = ds[week - 1];
        if (d == null) { send(409, err('not_yet')); return; }
        Date today = WCF_AppApi.todayEt();
        Time t = c.Session_Start_Time__c;
        String nowEt = System.now().format('HH:mm', 'America/New_York');
        String startEt = t == null ? '00:00' : String.valueOf(t.hour()).leftPad(2, '0') + ':' + String.valueOf(t.minute()).leftPad(2, '0');
        if (d > today || (d == today && nowEt < startEt)) { send(409, err('not_yet')); return; }
        if (d.daysBetween(today) > RATE_DAYS) { send(409, err('too_late')); return; }
        String label = weekLabels().get(week);
        if (label == null) { send(409, err('not_yet')); return; }
        List<Session_Feedback__c> had = [SELECT Id FROM Session_Feedback__c WHERE Rater_Key__c = :rater AND Cohort__c = :pe.Cohort__c
            AND Week__c = :label ORDER BY CreatedDate LIMIT 1];
        Session_Feedback__c f = had.isEmpty()
            ? new Session_Feedback__c(Week__c = label, Cohort__c = pe.Cohort__c, Rater_Key__c = rater)
            : new Session_Feedback__c(Id = had[0].Id);
        f.Overall_Rating__c = rating;
        f.Submission_Date__c = System.now();
        upsert f;
        send(200, new Map<String, Object>{ 'contactId' => cid, 'week' => week, 'rating' => rating });
    }

    // =========================== a member's own steps ===========================
    static Map<String, Object> home(Id cid) {
        List<Contact> cs = [SELECT Id, FirstName FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        WCF_TrackChecklist.Res r = WCF_TrackChecklist.resiliency(new Set<Id>{ cid }).get(cid);
        WCF_TrackChecklist.Ctx dog = WCF_TrackChecklist.dogCtx(cid);
        List<Object> tracks = new List<Object>();
        if (r != null) {
            List<Object> steps = new List<Object>();
            for (WCF_TrackChecklist.Step s : WCF_TrackChecklist.resSteps(r)) steps.add(step(s.label, s.done, s.onDate)); // never s.note
            tracks.add(new Map<String, Object>{ 'key' => 'resiliency', 'steps' => steps, 'stage' => RES_STAGE.get(r.state()), 'followUps' => followUps(cid),
                'intakeOpen' => intakeOpen(cid, r) });
        }
        if (dog.dog != null && dog.dog.Service_Dog_Stage__c != 'Withdrawn') {
            List<Object> steps = dogSteps(dog);
            tracks.add(new Map<String, Object>{ 'key' => 'k9', 'steps' => steps, 'stage' => dogStage(steps) });
        }
        return new Map<String, Object>{ 'contactId' => cs[0].Id, 'firstName' => cs[0].FirstName, 'tracks' => tracks };
    }

    /**
     * Four plain stages (Seth, Dec 20 2026: Received, In review, Interview, Decision). A decline is given by phone
     * first, so Declined and Disqualified read the same as an application still in review.
     */
    @TestVisible static List<Object> dogSteps(WCF_TrackChecklist.Ctx c) {
        String st = c.dog.Service_Dog_Stage__c;
        Boolean closed = WCF_TrackChecklist.DOG_CLOSED.contains(st);
        DateTime sub = c.dog.Application_Submitted_Date__c != null ? c.dog.Application_Submitted_Date__c : c.dog.Signature_Date__c;
        Boolean placed = c.placed != null || st == 'Approved/Placed';
        Boolean interview = placed || st == 'Interview' || st == 'Board Review';
        // WCF needs a new one from someone whose application came in on an old form: nothing is in review until it arrives.
        Boolean again = WCF_MemberApplication.doAgain(c.dog);
        Boolean contacted = !again && c.dogOut != null && c.dogOut.Status__c != WCF_Outreach.PENDING;
        Boolean review = interview || contacted || closed;
        Boolean received = review || (!again && (sub != null || st == 'Application Submitted' || st == 'Fee Paid'));
        return new List<Object>{
            step('Application received', received, again ? null : WCF_TrackChecklist.et(sub)),
            step('In review', review, null),
            step('Interview', interview, null),
            step('Decision', placed, null)
        };
    }

    /**
     * The journey bar's stage, from the furthest dog step reached. "Application received" and "In review" both read as
     * "review", so a decline (which marks In review done) never makes the bar say an interview comes next.
     */
    @TestVisible static String dogStage(List<Object> steps) {
        Boolean received = stepDone(steps, 0), review = stepDone(steps, 1), interview = stepDone(steps, 2), placed = stepDone(steps, 3);
        return placed ? 'decision' : interview ? 'interview' : received || review ? 'review' : 'applying';
    }
    static Boolean stepDone(List<Object> steps, Integer i) { return steps.size() > i && ((Map<String, Object>) steps[i]).get('done') == true; }

    /** Resiliency stage for the journey bar, from the same state the staff person page shows. */
    @TestVisible static final Map<String, String> RES_STAGE = new Map<String, String>{
        WCF_TrackChecklist.RES_NONE => 'interest', WCF_TrackChecklist.RES_INTEREST => 'interest', WCF_TrackChecklist.RES_INVITED => 'invited',
        WCF_TrackChecklist.RES_AWAITING => 'waiting', WCF_TrackChecklist.RES_IN_COHORT => 'class', WCF_TrackChecklist.RES_DONE => 'finished'
    };

    /** The 30-day and 60-day check-ins after the course (A.J., Dec 7 2026), in the states a member may see. */
    static final Set<String> FOLLOW_UPS = new Set<String>{ '30-Day', '60-Day' };
    static List<Object> followUps(Id cid) {
        List<Object> out = new List<Object>();
        for (Wave_Schedule__c w : [SELECT Wave__c, Status__c FROM Wave_Schedule__c WHERE Participant__c = :cid AND Wave__c IN :FOLLOW_UPS
                AND Status__c IN :CHECKIN_STATE.keySet() ORDER BY Due_Date__c ASC NULLS LAST LIMIT 4])
            out.add(new Map<String, Object>{ 'wave' => w.Wave__c, 'state' => CHECKIN_STATE.get(w.Status__c) });
        return out;
    }

    /**
     * Someone coming into Resiliency (their interest form is in, or WCF invited them) whose intake can be filled in now: the same answer
     * as the check-in page. An invitation to the intake itself isn't asked for: the account is the invitation (Seth, Dec 31 2026: "trigger an
     * app invite instead of the initial mental health questionnaire"). Never for someone WCF knows only from another program.
     */
    static Boolean intakeOpen(Id cid, WCF_TrackChecklist.Res r) {
        return r.state() != WCF_TrackChecklist.RES_NONE && !r.completed() && WCF_MemberCheckin.intakeOpen(cid);
    }

    static Map<String, Object> step(String label, Boolean done, Date onDate) {
        return new Map<String, Object>{ 'label' => label, 'done' => done == true, 'date' => onDate == null ? null : String.valueOf(onDate) };
    }

    // =========================== a member's own class ===========================
    /** Check-in states a member may see. Superseded, Removed and Suppressed (K9) rows are not theirs to do, so never shown. */
    static final Map<String, String> CHECKIN_STATE = new Map<String, String>{
        'Scheduled' => 'later', 'Invited' => 'open', 'Reminded' => 'open', 'Completed' => 'done', 'Lapsed' => 'closed'
    };

    static Map<String, Object> myClass(Id cid, String rater) {
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        Program_Enrollment__c pe = current(cid);
        return new Map<String, Object>{
            'contactId' => cs[0].Id, 'cohort' => cohort(pe), 'checkins' => checkins(cid), 'course' => course(),
            'ratings' => ratings(pe == null ? null : pe.Cohort__c, rater)
        };
    }

    /**
     * The class to show: an open one before a finished one, then the latest. A Withdrawn enrollment is never shown,
     * because a removal reads like a decline.
     */
    @TestVisible static Program_Enrollment__c current(Id cid) {
        Program_Enrollment__c best;
        for (Program_Enrollment__c pe : [SELECT Id, Status__c, Team__c, Zoom_Join_URL__c, Zoom_Tested_On__c, Contact__r.FirstName, Contact__r.LastName, Contact__r.Email, Cohort__c, Cohort__r.Name, Cohort__r.Status__c,
                Cohort__r.Start_Date__c, Cohort__r.Completion_Date__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_2_Date__c,
                Cohort__r.Session_3_Date__c, Cohort__r.Session_4_Date__c, Cohort__r.Session_5_Date__c, Cohort__r.Session_6_Date__c,
                Cohort__r.Session_7_Date__c, Cohort__r.Session_Start_Time__c, Cohort__r.Session_Length_Minutes__c,
                Cohort__r.Chat_Space_Alpha_URL__c, Cohort__r.Chat_Space_Bravo_URL__c, Cohort__r.Chat_Space_Charlie_URL__c
                FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c != 'Withdrawn'
                ORDER BY Cohort__r.Start_Date__c DESC NULLS FIRST, CreatedDate DESC LIMIT 10]) {
            if (best == null) best = pe;
            if (pe.Status__c != 'Completed' && pe.Cohort__r.Status__c != 'Completed') return pe;
        }
        return best;
    }

    /** Session N is week N. The Zoom link is this person's own registration, never the cohort's or anyone else's. */
    static Map<String, Object> cohort(Program_Enrollment__c pe) {
        if (pe == null) return null;
        Cohort__c c = pe.Cohort__r;
        List<Date> ds = new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
                                        c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
        List<Object> sessions = new List<Object>();
        for (Integer i = 0; i < ds.size(); i++)
            if (ds[i] != null) sessions.add(new Map<String, Object>{ 'week' => i + 1, 'date' => String.valueOf(ds[i]) });
        String chat = pe.Team__c == 'Alpha' ? c.Chat_Space_Alpha_URL__c : pe.Team__c == 'Bravo' ? c.Chat_Space_Bravo_URL__c
            : pe.Team__c == 'Charlie' ? c.Chat_Space_Charlie_URL__c : null;
        Time t = c.Session_Start_Time__c;
        return new Map<String, Object>{
            'name' => c.Name, 'status' => c.Status__c, 'finished' => pe.Status__c == 'Completed' || c.Status__c == 'Completed',
            'startDate' => day(c.Start_Date__c), 'endDate' => day(c.Completion_Date__c),
            'startTime' => t == null ? null : String.valueOf(t.hour()).leftPad(2, '0') + ':' + String.valueOf(t.minute()).leftPad(2, '0'),
            'minutes' => c.Session_Length_Minutes__c == null ? null : c.Session_Length_Minutes__c.intValue(),
            'sessions' => sessions, 'joinUrl' => pe.Zoom_Join_URL__c, 'team' => pe.Team__c, 'teamChatUrl' => chat,
            'zoomTestedOn' => day(pe.Zoom_Tested_On__c),
            // For opening the class inside the app: how they show in Zoom, and the address they are registered under. Their own, to them only.
            'zoomName' => zoomName(pe.Contact__r), 'zoomEmail' => pe.Contact__r.Email
        };
    }

    /** "Riley S.": as classmates see them everywhere else in the app. */
    static String zoomName(Contact c) {
        return ((c.FirstName == null ? '' : c.FirstName + ' ') + (String.isBlank(c.LastName) ? '' : c.LastName.left(1) + '.')).trim();
    }

    // =========================== "Test your Zoom" ===========================
    /**
     * "I tested Zoom": the day the member says Zoom's test meeting worked for them, on their own class enrollment, so
     * staff can see before the first night who may need help. The first day counts; tapping again changes nothing.
     * Only while their class hasn't finished.
     */
    static void zoomTested(Id cid, Map<String, Object> body) {
        if (body.size() != 1) { send(400, err('bad_request')); return; }
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) { send(404, err('not_found')); return; }
        Program_Enrollment__c pe = current(cid);
        if (pe == null || pe.Status__c == 'Completed' || pe.Cohort__r.Status__c == 'Completed') { send(409, err('no_class')); return; }
        Date tested = pe.Zoom_Tested_On__c;
        if (tested == null) {
            tested = WCF_AppApi.todayEt();
            update new Program_Enrollment__c(Id = pe.Id, Zoom_Tested_On__c = tested);
        }
        send(200, new Map<String, Object>{ 'contactId' => cid, 'zoomTestedOn' => day(tested) });
    }

    static List<Object> checkins(Id cid) {
        List<Object> out = new List<Object>();
        for (Wave_Schedule__c w : [SELECT Wave__c, Status__c, Due_Date__c FROM Wave_Schedule__c
                WHERE Participant__c = :cid AND Status__c IN :CHECKIN_STATE.keySet() ORDER BY Due_Date__c ASC NULLS LAST LIMIT 20])
            out.add(new Map<String, Object>{ 'wave' => w.Wave__c, 'due' => day(w.Due_Date__c), 'state' => CHECKIN_STATE.get(w.Status__c) });
        return out;
    }

    /** The week titles and workbook the session reminder and welcome emails already use, so the app says the same. */
    static Map<String, Object> course() {
        List<Object> weeks = new List<Object>();
        for (Integer i = 0; i < WCF_SessionReminderJob.WEEK_TITLES.size(); i++)
            weeks.add(new Map<String, Object>{ 'week' => i + 1, 'title' => WCF_SessionReminderJob.WEEK_TITLES[i] });
        return new Map<String, Object>{ 'weeks' => weeks, 'workbookUrl' => WCF_ParticipantEmail.WORKBOOK_URL };
    }

    static String day(Date d) { return d == null ? null : String.valueOf(d); }

    // =========================== other members ===========================
    /** Enrollment states that count as being in a class. Interested has no seat yet; Withdrawn has left. */
    @TestVisible static final Set<String> IN_CLASS = new Set<String>{ 'Enrolled', 'Active', 'Completed' };
    /** People taken out of the program, or who said no, are never listed to anyone. */
    @TestVisible static final Set<String> GONE = new Set<String>{ 'Disqualified', 'Removed', 'Declined' };
    static final Integer MAX_CLASS = 200, MAX_GRADUATES = 2000;

    /** The rest of this person's current class, if they are in it. First name, last initial and team. */
    static Map<String, Object> classmates(Id cid) {
        Boolean out = takenOut(cid);
        if (out == null) return null;
        Program_Enrollment__c me = out ? null : current(cid);
        Listed people = new Listed();
        if (me != null && IN_CLASS.contains(me.Status__c)) {
            for (Program_Enrollment__c pe : [SELECT Contact__c, Contact__r.FirstName, Contact__r.LastName, Team__c
                    FROM Program_Enrollment__c WHERE Cohort__c = :me.Cohort__c AND Contact__c != :cid AND Status__c IN :IN_CLASS
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false
                    ORDER BY Contact__r.FirstName ASC, Contact__r.LastName ASC LIMIT :MAX_CLASS]) {
                Map<String, Object> p = person(pe.Contact__c, pe.Contact__r, people);
                if (p != null) p.put('team', pe.Team__c);
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'classmates' => people.withPhotos() };
    }

    /** The people on one list, in order, each once. */
    class Listed {
        public List<Id> ids = new List<Id>();
        public Set<Id> seen = new Set<Id>();
        public List<Map<String, Object>> people = new List<Map<String, Object>>();
        /** Each with their profile photo's File Id, or null. */
        public List<Object> withPhotos() {
            Map<Id, Id> photos = WCF_MemberPhoto.photosFor(seen);
            List<Object> out = new List<Object>();
            for (Integer i = 0; i < ids.size(); i++) {
                people[i].put('photo', photos.get(ids[i]));
                out.add(people[i]);
            }
            return out;
        }
    }
    /** Add one person to a list (first name and initial), unless they have no first name or are on it already. */
    static Map<String, Object> person(Id cid, Contact c, Listed onto) {
        if (onto.seen.contains(cid)) return null;
        Map<String, Object> p = person(c);
        if (p == null) return null;
        onto.seen.add(cid);
        onto.ids.add(cid);
        onto.people.add(p);
        return p;
    }

    /**
     * Finished = a class marked Completed, or this enrollment marked Completed, and the person still in it. The same
     * rule as the certificate (Seth, Dec 7 2026). Nobody is listed to a person who has not finished.
     */
    static Map<String, Object> graduates(Id cid) {
        Boolean out = takenOut(cid);
        if (out == null) return null;
        Boolean done = !out && finished(cid);
        Listed people = new Listed();
        if (done) {
            for (Program_Enrollment__c pe : [SELECT Contact__c, Contact__r.FirstName, Contact__r.LastName, Cohort__r.Start_Date__c
                    FROM Program_Enrollment__c WHERE Contact__c != :cid AND Cohort__c != null AND Status__c IN :IN_CLASS
                    AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed')
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false
                    ORDER BY Cohort__r.Start_Date__c DESC NULLS LAST, Contact__r.FirstName ASC, Contact__r.LastName ASC
                    LIMIT :MAX_GRADUATES]) {
                Map<String, Object> p = person(pe.Contact__c, pe.Contact__r, people);
                if (p == null) continue;
                Date d = pe.Cohort__r.Start_Date__c;
                p.put('classOf', d == null ? null : String.valueOf(d).left(7));
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'graduate' => done, 'graduates' => people.withPhotos() };
    }

    /**
     * Whether this person is a graduate: finished the course and not taken out of the program. null = no such Contact.
     * The Graduates list's own rule, for WCF_MemberCommunity (events and volunteering are for graduates).
     */
    public static Boolean graduate(Id cid) {
        Boolean out = takenOut(cid);
        if (out == null) return null;
        return !out && finished(cid);
    }

    /** Finished the course: the certificate rule (Seth, Dec 7 2026). */
    static Boolean finished(Id cid) {
        return ![SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c IN :IN_CLASS
                 AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed') LIMIT 1].isEmpty();
    }

    /**
     * Whether `viewer` is shown `other` today: in the viewer's current class (classmates()), or both have finished
     * (graduates()), or the other person has a result on the leaderboard, which every member sees, is open to contact, or
     * said yes to a post WCF wrote about them that shows to the viewer. The lists' own rule,
     * asked about one person, so a photo goes to no one a list wouldn't name.
     */
    public static Boolean canSee(Id viewer, Id other) {
        if (viewer == null || other == null || viewer == other) return false;
        Boolean out = takenOut(viewer);
        if (out == null || out) return false;
        if ([SELECT Id FROM Contact WHERE Id = :other AND (Interest_Status__c = null OR Interest_Status__c NOT IN :GONE)
             AND npsp__Deceased__c = false].isEmpty()) return false;
        Program_Enrollment__c me = current(viewer);
        if (me != null && IN_CLASS.contains(me.Status__c) && ![SELECT Id FROM Program_Enrollment__c
                WHERE Cohort__c = :me.Cohort__c AND Contact__c = :other AND Status__c IN :IN_CLASS LIMIT 1].isEmpty()) return true;
        return (finished(viewer) && finished(other)) || WCF_Leaderboard.isOn(other) || WCF_ForumContacts.seen(viewer, other) || WCF_ForumFeatures.seen(viewer, other)
            || WCF_BoardMeetings.together(viewer, other);
    }

    /** null = no such Contact; true = taken out of the program, so they see no one either. */
    static Boolean takenOut(Id cid) {
        List<Contact> cs = [SELECT Interest_Status__c FROM Contact WHERE Id = :cid];
        return cs.isEmpty() ? null : GONE.contains(cs[0].Interest_Status__c);
    }

    /** First name and the first letter of the last name. Nothing else about another person ever leaves here. */
    @TestVisible static Map<String, Object> person(Contact c) {
        String first = c.FirstName == null ? '' : c.FirstName.normalizeSpace();
        String last = c.LastName == null ? '' : c.LastName.normalizeSpace();
        if (String.isBlank(first)) return null;
        return new Map<String, Object>{ 'first' => first.left(40), 'initial' => last == '' ? null : last.left(1).toUpperCase() };
    }

    // =========================== new interest forms ===========================
    /**
     * New Interest records marked for the app since a time, oldest first, each with the exact Contact the form wrote.
     * WCF_Outreach marks one (App_Invite_On__c) instead of emailing the questionnaire while the label WCF_Intake_In_App is
     * on, and marks it again when the same person sends the form again while it is still open. A record it emailed has no mark, so
     * nobody gets both. after: leave out that second's records up to and including this one, because an import can mark
     * more than a page in one second.
     * fromForm = false for people added by the service dog bridge, who did not fill the interest form.
     * sameEmail = Contacts with that address, this one included. hasRecords = the person was already in a program or
     * has assessment results. The app sends either kind to staff instead of emailing, so an account is never tied to
     * the wrong person's history.
     */
    static List<Object> interest(DateTime since, Id after) {
        List<WCF_Outreach__c> outs = [SELECT Id, App_Invite_On__c, Contact__c, Contact__r.Email, Contact__r.Interest_Notes__c
            FROM WCF_Outreach__c WHERE Reason__c = :WCF_Outreach.REASON_INTEREST AND Contact__c != null
            AND (App_Invite_On__c > :since OR (App_Invite_On__c = :since AND Id > :after))
            ORDER BY App_Invite_On__c ASC, Id ASC LIMIT :PAGE];
        Set<Id> cids = new Set<Id>();
        Set<String> emails = new Set<String>();
        for (WCF_Outreach__c o : outs) {
            cids.add(o.Contact__c);
            if (o.Contact__r.Email != null) emails.add(o.Contact__r.Email.toLowerCase());
        }
        Map<String, Integer> sameEmail = new Map<String, Integer>();
        if (!emails.isEmpty())
            for (Contact c : [SELECT Email FROM Contact WHERE Email IN :emails LIMIT 5000]) {
                String k = c.Email.toLowerCase();
                sameEmail.put(k, (sameEmail.containsKey(k) ? sameEmail.get(k) : 0) + 1);
            }
        Set<Id> known = new Set<Id>();
        for (Assessment_Result__c a : [SELECT Contact__c FROM Assessment_Result__c WHERE Contact__c IN :cids]) known.add(a.Contact__c);
        for (Program_Enrollment__c e : [SELECT Contact__c FROM Program_Enrollment__c WHERE Contact__c IN :cids]) known.add(e.Contact__c);
        for (WCF_Program__c p : [SELECT Contact__c FROM WCF_Program__c WHERE Contact__c IN :cids]) known.add(p.Contact__c);

        List<Object> items = new List<Object>();
        for (WCF_Outreach__c o : outs) {
            String notes = o.Contact__r.Interest_Notes__c, email = o.Contact__r.Email;
            items.add(new Map<String, Object>{
                'outreachId' => o.Id, 'contactId' => o.Contact__c, 'email' => email,
                'openedOn' => WCF_AppApi.iso(o.App_Invite_On__c),
                'fromForm' => notes == null || !notes.startsWith(WCF_Outreach.BRIDGE_NOTE),
                'sameEmail' => email == null ? 0 : sameEmail.get(email.toLowerCase()),
                'hasRecords' => known.contains(o.Contact__c)
            });
        }
        return items;
    }

    /**
     * What the reply to the interest form says participants report so far: the public results page's own numbers, by its own
     * rule (WCF_PublicResults leaves out anything about fewer than 5 people). The reply goes out without them if they can't be read.
     */
    static Map<String, Object> program() {
        try {
            Map<String, Object> r = WCF_PublicResults.build(Date.today());
            Map<String, Object> groups = (Map<String, Object>) r.get('groups'), everyone = (Map<String, Object>) groups.get('all');
            Map<String, Object> measures = everyone == null ? new Map<String, Object>() : (Map<String, Object>) everyone.get('measures');
            Map<String, Object> out = new Map<String, Object>{ 'followUps' => ((Map<String, Object>) r.get('counts')).get('withFollowUp'),
                'asOf' => DateTime.newInstanceGmt(Date.today(), Time.newInstance(12, 0, 0, 0)).formatGmt('MMMM yyyy') };
            for (String k : new List<String>{ 'ptsd', 'regulation', 'wellbeing' }) {
                Map<String, Object> one = (Map<String, Object>) measures.get(k);
                Object pct = one == null ? null : one.get('improvedPct');
                out.put(k, pct == null ? null : ((Decimal) pct).setScale(0, RoundingMode.HALF_UP).intValue());
            }
            return out;
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApi program ' + e.getTypeName());
            return null;
        }
    }

    /**
     * For the app's reminder to someone with an account whose first questions aren't answered: whether to send it, and to which
     * address. The same rule as the To do line, also for someone who came in with a service dog application (Seth, Dec 31 2026: dog
     * applicants do their intake in the app): Salesforce's own reminders (WCF_Intake_Reminders) leave out anyone with an account.
     */
    static Map<String, Object> intake(Id cid) {
        List<Contact> cs = [SELECT Email, HasOptedOutOfEmail, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        Contact c = cs[0];
        Boolean may = c.Email != null && c.HasOptedOutOfEmail != true && c.npsp__Do_Not_Contact__c != true && c.npsp__Deceased__c != true;
        Boolean remind = may && intakeOpen(cid, WCF_TrackChecklist.resiliency(new Set<Id>{ cid }).get(cid));
        return new Map<String, Object>{ 'contactId' => cid, 'remind' => remind, 'email' => remind ? c.Email : null };
    }

    /**
     * People with an app account who came into Resiliency on that day or later. Their reminders count from that day when the account is
     * older: a volunteer who applies for a service dog, for example. /intake still says whether each one gets any.
     */
    static List<Object> newcomers(Date since) {
        List<Object> out = new List<Object>();
        for (Contact c : [SELECT Id, Interest_Date__c FROM Contact WHERE App_Account_On__c != null AND Interest_Date__c >= :since
                ORDER BY Interest_Date__c, Id LIMIT 500]) out.add(new Map<String, Object>{ 'contactId' => c.Id, 'on' => String.valueOf(c.Interest_Date__c) });
        return out;
    }

    // =========================== who has an app account ===========================
    /** The accounts named in the request, or null when it isn't a plain list of up to 50 of them. */
    static Map<Id, Date> accountDays(Map<String, Object> body) {
        if (body.size() != 1 || !(body.get('accounts') instanceof List<Object>)) return null;
        List<Object> rows = (List<Object>) body.get('accounts');
        if (rows.isEmpty() || rows.size() > PAGE) return null;
        Map<Id, Date> out = new Map<Id, Date>();
        for (Object x : rows) {
            if (!(x instanceof Map<String, Object>)) return null;
            Map<String, Object> m = (Map<String, Object>) x;
            Id cid = contactId(m.get('contact') instanceof String ? (String) m.get('contact') : null);
            Date day = toDay(m.get('on') instanceof String ? (String) m.get('on') : null);
            if (cid == null || day == null) return null;
            out.put(cid, day);
        }
        return out;
    }

    /** Saved once for each person and never changed after: an account stays with its Contact. left = the ones that wouldn't save. */
    static Map<String, Object> markAccounts(Map<Id, Date> days) {
        List<Contact> fix = new List<Contact>();
        for (Contact c : [SELECT Id FROM Contact WHERE Id IN :days.keySet() AND App_Account_On__c = null])
            fix.add(new Contact(Id = c.Id, App_Account_On__c = days.get(c.Id)));
        Integer marked = 0;
        for (Database.SaveResult sr : Database.update(fix, false)) {
            if (sr.isSuccess()) marked++;
            else System.debug(LoggingLevel.ERROR, 'WCF_MemberApi accounts: ' + sr.getErrors()[0].getStatusCode());
        }
        return new Map<String, Object>{ 'marked' => marked, 'left' => fix.size() - marked };
    }

    // =========================== helpers ===========================
    static Id contactId(String s) { return toId(s, Contact.SObjectType); }
    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static DateTime toTime(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', s)) return null;
        try { return (DateTime) JSON.deserialize('"' + s + '"', DateTime.class); } catch (Exception e) { return null; }
    }
    static Date toDay(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', s)) return null;
        try { return Date.valueOf(s); } catch (Exception e) { return null; }
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
