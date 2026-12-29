/**
 * WCF_AppPath: the "Where people drop off" page of the WCF web app (Seth, Dec 23 2026). How many people go from the
 * interest form to an invitation, the intake, a class and the end of it, how long each step takes, how fast staff get back
 * to people, how full the classes are, which later check-ins come back, and the same for service dog applications.
 *
 *   GET .../wcfapp/v1/path/steps     no parameters
 *
 * Counts and days only: never a name, a person's Id, a staff name, a score or a reason. High-risk and check-in follow-ups
 * are not read at all. Runs as the signed-in user (with sharing, USER_MODE); a part they can't read comes back as
 * { available: false } and the rest still shows.
 *
 * Small groups: nothing is worked out for a group (a time span, a quarter, a kind of request, a class, a check-in, one
 * length of time) of fewer than MIN_GROUP people; its size comes back as null. Inside a group of MIN_GROUP or more the
 * steps are given as they are, so "2 stopped here" can appear: staff see the same people on the Participants page.
 *
 * Method:
 *  - A person is on the path when their Contact has an Interest Date. Those without one who did an intake or were in a
 *    class are only counted (noForm).
 *  - Reaching a later step counts as having passed the earlier ones, whatever is on file for those.
 *  - Not going on is either "waiting" (still on the way) or "stopped" (declined, removed, no reply, withdrawn).
 *  - Days come only from dates Salesforce holds; a step without a date, or dated before the one it follows, is left out.
 *  - Someone who died before finishing is left out altogether.
 *  - ZZTEST people are left out, except in a sandbox, where they are the only people there are (testPeople says so).
 *  - Salesforce doesn't keep the dates of service dog stages. How far a closed application got comes from the stage moves
 *    made in the app and from removals; without either it counts as far as its submission (unknownStage says how many).
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Contract mirrored in the app's src/lib/path.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/path/*')
global with sharing class WCF_AppPath {
    public static final Integer MIN_GROUP = 5;
    static final Integer LONG_WAIT_DAYS = 30;
    static final String TZ = 'America/New_York';

    static final List<String> WINDOWS = new List<String>{ 'all', 'y1', 'h1', 'd90' };
    static final List<String> STEPS = new List<String>{ 'interest', 'invited', 'intake', 'class', 'finished' };
    static final Integer INVITED = 1;
    static final Integer INTAKE = 2;
    static final Integer IN_CLASS = 3;
    static final Integer FINISHED = 4;
    static final List<String> DOG_STEPS = new List<String>{ 'started', 'submitted', 'interview', 'board', 'placed' };
    static final Map<String, Integer> DOG_STAGES = new Map<String, Integer>{
        'Registration Started' => 0, 'Application Submitted' => 1, 'Fee Paid' => 1, 'Interview' => 2, 'Board Review' => 3, 'Approved/Placed' => 4
    };
    static final Set<String> DOG_STOPPED = new Set<String>{ 'Declined', 'Withdrawn', 'Disqualified' };

    static final Set<String> STOPPED = new Set<String>{ 'Declined', 'Disqualified', 'Removed', 'Unresponsive' };
    static final Set<String> LEFT_PROGRAM = new Set<String>{ 'Withdrawn', 'Do Not Contact' };
    /** Interest Status to the step it proves. Unresponsive is set when an invitation goes unanswered. */
    static final Map<String, Integer> STATUS_STEP = new Map<String, Integer>{
        'Intake Invited' => 1, 'Unresponsive' => 1, 'Assessed' => 2, 'Awaiting Cohort' => 2, 'Enrolled' => 3, 'Completed' => 4
    };
    static final Set<String> PLACED = new Set<String>{ 'Enrolled', 'Active', 'Completed' };

    static final String NEW_INTEREST = 'New Interest';
    static final List<String> KINDS = new List<String>{
        NEW_INTEREST, 'Service Dog Application', 'Call Request', 'Website Inquiry', 'Partnership Inquiry', 'Volunteer Application'
    };
    /** A follow-up at one of these has been tried at least once. */
    static final List<String> TRIED_STATUSES = new List<String>{ 'Contacted', 'Follow-up Complete', 'Unable to Reach' };

    static final List<String> WAVES = new List<String>{ 'Course Completion', '30-Day', '60-Day', '3-Month', '6-Month', '12-Month', '18-Month', '24-Month' };
    static final List<String> WAVE_KEYS = new List<String>{ 'end', 'd30', 'd60', 'm3', 'm6', 'm12', 'm18', 'm24' };
    static final Integer MAX_QUARTERS = 8;
    static final Integer MAX_CLASSES = 12;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (req.requestURI == null || !req.requestURI.endsWith('/wcfapp/v1/path/steps')) { send(404, err('not_found')); return; }
            if (req.params != null && !req.params.isEmpty()) { send(400, err('bad_request')); return; }
            send(200, new Counts(countTestPeople(), WCF_AppApi.todayEt()).read().report());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppPath GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** Tests set this, because a test can't choose which kind of org it runs in. */
    @TestVisible static Boolean testPeople;
    static Boolean countTestPeople() {
        if (testPeople == null) testPeople = [SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox;
        return testPeople;
    }

    /** One person's way through the program, or one dog application's. Never leaves this class. */
    class Walk {
        /** The day each step was reached, as far as Salesforce knows. The first is when they asked or started. */
        List<Date> days = new List<Date>{ null, null, null, null, null };
        /** The furthest step reached. */
        Integer step = 0;
        Boolean stopped = false;
        Boolean gone = false;
        void reach(Integer s) { if (s > step) step = s; }
        /** The earliest day a step was reached. */
        void reach(Integer s, Date d) { reach(s); if (d != null && (days[s] == null || d < days[s])) days[s] = d; }
    }
    /** A length of time between two steps. */
    class Leg {
        String key; Integer fromStep; Integer toStep;
        Leg(String key, Integer fromStep, Integer toStep) { this.key = key; this.fromStep = fromStep; this.toStep = toStep; }
    }
    /** One request to WCF and how long it took to try the person: hours, or null when nobody has yet. */
    class Reply { String kind; Date opened; Decimal hours; }

    @TestVisible with sharing class Counts {
        Boolean tests;
        Date today;
        /** The parts the signed-in user can't read. */
        @TestVisible Set<String> hidden = new Set<String>();
        // What is read, so a test can hand in made-up rows instead.
        @TestVisible List<Contact> contactRows = new List<Contact>();
        @TestVisible List<Contact> invitedRows = new List<Contact>();
        @TestVisible List<Assessment_Result__c> intakeRows = new List<Assessment_Result__c>();
        @TestVisible List<Cohort__c> cohortRows = new List<Cohort__c>();
        @TestVisible List<Program_Enrollment__c> enrollmentRows = new List<Program_Enrollment__c>();
        @TestVisible List<Wave_Schedule__c> checkinRows = new List<Wave_Schedule__c>();
        @TestVisible List<WCF_Program__c> dogRows = new List<WCF_Program__c>();
        @TestVisible List<Task> moveRows = new List<Task>();
        @TestVisible List<WCF_Program_Removal__c> removalRows = new List<WCF_Program_Removal__c>();
        @TestVisible List<Placement__c> placementRows = new List<Placement__c>();
        List<Reply> replies = new List<Reply>();
        /** Requests that came from a ZZTEST Lead. */
        @TestVisible Set<Id> testRequests = new Set<Id>();
        /** Contact to the day the invitation went out: it is sent when their New Interest follow-up opens. */
        Map<Id, Date> interestOpened = new Map<Id, Date>();

        @TestVisible Counts(Boolean tests, Date today) { this.tests = tests; this.today = today; }

        /** Everything the page needs, each part on its own, as the signed-in user. */
        @TestVisible Counts read() {
            try {
                // Two searches, not one with OR: among WCF's 500,000 contacts the OR took 5 to 15 seconds, and these take half a second each.
                Map<Id, Contact> asked = new Map<Id, Contact>([SELECT Id, Name, Interest_Date__c, Interest_Status__c, Participation_Status__c FROM Contact
                    WHERE Interest_Date__c != null WITH USER_MODE LIMIT 10000]);
                asked.putAll([SELECT Id, Name, Interest_Date__c, Interest_Status__c, Participation_Status__c FROM Contact
                    WHERE Interest_Status__c != null WITH USER_MODE LIMIT 10000]);
                contactRows = asked.values();
                intakeRows = [SELECT Contact__c, Contact__r.Name, Administration_Date__c, CreatedDate FROM Assessment_Result__c
                    WHERE Contact__c != null AND Assessment_Wave__c = 'Baseline' WITH USER_MODE LIMIT 10000];
            } catch (Exception e) { hide('path', e); }
            // The day of the invitation is kept only while the person is waiting on it. Left out if it can't be read.
            try {
                invitedRows = [SELECT Id, Intake_Invited_On__c FROM Contact WHERE Intake_Invited_On__c != null WITH USER_MODE LIMIT 5000];
            } catch (Exception e) { hide('invited', e); }
            try {
                cohortRows = [SELECT Id, Name, Status__c, Start_Date__c, Completion_Date__c, Capacity__c FROM Cohort__c
                    WITH USER_MODE ORDER BY Start_Date__c DESC NULLS FIRST, Name LIMIT 200];
                enrollmentRows = [SELECT Contact__c, Contact__r.Name, Cohort__c, Status__c, Completion_Date__c FROM Program_Enrollment__c
                    WHERE Cohort__c != null AND Contact__c != null WITH USER_MODE LIMIT 10000];
            } catch (Exception e) { hide('seats', e); hide('path', e); }
            // Only to leave test people out. Website and partner inquiries belong to a Lead, which most tracks can't read.
            if (!tests) {
                try {
                    for (WCF_Outreach__c o : [SELECT Id, Lead__r.Name FROM WCF_Outreach__c WHERE Reason__c IN :KINDS AND Lead__c != null WITH USER_MODE LIMIT 5000])
                        if (skip(o.Lead__r?.Name)) testRequests.add(o.Id);
                } catch (Exception e) { hide('leads', e); }
            }
            try {
                for (WCF_Outreach__c o : [SELECT Id, Reason__c, Status__c, Opened_On__c, Last_Update_On__c, Log__c, Contact__c, Contact__r.Name
                        FROM WCF_Outreach__c WHERE Reason__c IN :KINDS AND Opened_On__c != null WITH USER_MODE LIMIT 5000]) addRequest(o);
            } catch (Exception e) { hide('followUps', e); }
            try {
                checkinRows = [SELECT Wave__c, Status__c, Invited_On__c, Due_Date__c, Result__r.Administration_Date__c, Participant__r.Name FROM Wave_Schedule__c
                    WHERE Wave__c IN :WAVES AND Status__c IN ('Invited', 'Reminded', 'Lapsed', 'Completed') WITH USER_MODE LIMIT 10000];
            } catch (Exception e) { hide('checkIns', e); }
            try {
                String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
                dogRows = [SELECT Id, Name, Contact__c, Contact__r.Name, Service_Dog_Stage__c, CreatedDate, Application_Submitted_Date__c, Signature_Date__c
                    FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) WITH USER_MODE LIMIT 5000];
            } catch (Exception e) { hide('dogs', e); }
            // These only say more about a dog application, so the page does without what can't be read.
            try {
                String moved = WCF_AppTools.STAGE_TASK + ': %';
                moveRows = [SELECT Subject FROM Task WHERE Subject LIKE :moved WITH USER_MODE LIMIT 5000];
            } catch (Exception e) { hide('moves', e); }
            try {
                removalRows = [SELECT WCF_Program__c, Contact__c, Prior_Status__c FROM WCF_Program_Removal__c
                    WHERE Prior_Status__c LIKE 'Stage: %' WITH USER_MODE LIMIT 2000];
            } catch (Exception e) { hide('removals', e); }
            try {
                placementRows = [SELECT Recipient__c, Placement_Date__c FROM Placement__c
                    WHERE Recipient__c != null AND Placement_Date__c != null WITH USER_MODE LIMIT 5000];
            } catch (Exception e) { hide('placements', e); }
            return this;
        }
        void hide(String part, Exception e) {
            hidden.add(part);
            System.debug(LoggingLevel.WARN, 'WCF_AppPath ' + part + ' not read: ' + e.getTypeName());
        }
        Boolean can(String part) { return !hidden.contains(part); }

        /** ZZTEST people and classes, in or out. */
        Boolean skip(String name) { return !tests && name != null && name.toUpperCase().contains('ZZTEST'); }

        @TestVisible Map<String, Object> report() {
            Map<String, Object> way = path();   // first: seats() counts the people waiting for a class from it
            return new Map<String, Object>{
                'asOf' => WCF_AppApi.nowIso(), 'minGroup' => MIN_GROUP, 'testPeople' => tests,
                'path' => way, 'followUps' => followUps(), 'checkIns' => checkIns(), 'seats' => seats(), 'dogs' => dogs()
            };
        }

        // ── the Resiliency path ──────────────────────────────────────────────

        Map<Id, Walk> people = new Map<Id, Walk>();
        /** People with an intake or a place in a class but no interest form date. */
        Integer noForm = 0;

        Map<String, Object> path() {
            if (!can('path')) return notGiven();
            walkPeople();
            List<Walk> asked = new List<Walk>();
            for (Walk w : people.values()) if (w.days[0] != null && !w.gone) asked.add(w);
            Map<String, Object> out = given();
            out.put('windows', windows(asked, STEPS, new List<Leg>{ new Leg('invited', 0, INVITED), new Leg('intake', 0, INTAKE), new Leg('class', INTAKE, IN_CLASS),
                new Leg('finished', IN_CLASS, FINISHED), new Leg('whole', 0, IN_CLASS) }, new List<Integer>{ 0, INVITED, INTAKE, null, null }));
            out.put('quarters', quarters(asked));
            out.put('noForm', enough(noForm));
            return out;
        }

        void walkPeople() {
            for (Contact c : contactRows) {
                if (skip(c.Name)) continue;
                Walk w = new Walk();
                w.days[0] = c.Interest_Date__c;
                if (STATUS_STEP.containsKey(c.Interest_Status__c)) w.reach(STATUS_STEP.get(c.Interest_Status__c));
                w.stopped = STOPPED.contains(c.Interest_Status__c) || LEFT_PROGRAM.contains(c.Participation_Status__c);
                w.gone = c.Participation_Status__c == 'Deceased';
                people.put(c.Id, w);
            }
            for (Contact c : invitedRows) if (people.containsKey(c.Id)) people.get(c.Id).reach(INVITED, c.Intake_Invited_On__c);
            for (Id cid : interestOpened.keySet()) if (people.containsKey(cid)) people.get(cid).reach(INVITED, interestOpened.get(cid));
            Set<Id> others = new Set<Id>();
            for (Assessment_Result__c r : intakeRows) {
                if (skip(r.Contact__r?.Name)) continue;
                Walk w = people.get(r.Contact__c);
                if (w == null || w.days[0] == null) others.add(r.Contact__c);
                if (w != null) w.reach(INTAKE, r.Administration_Date__c != null ? r.Administration_Date__c : dayEt(r.CreatedDate));
            }

            Map<Id, Cohort__c> cohorts = new Map<Id, Cohort__c>(cohortRows);
            Set<Id> stillIn = new Set<Id>();
            Set<Id> leftOne = new Set<Id>();
            for (Program_Enrollment__c e : enrollmentRows) {
                Cohort__c c = cohorts.get(e.Cohort__c);
                if (c == null || skip(e.Contact__r?.Name) || skip(c.Name) || !(PLACED.contains(e.Status__c) || e.Status__c == 'Withdrawn')) continue;
                Walk w = people.get(e.Contact__c);
                if (w == null || w.days[0] == null) others.add(e.Contact__c);
                if (w == null) continue;
                if (e.Status__c == 'Withdrawn') { w.reach(IN_CLASS); leftOne.add(e.Contact__c); continue; }
                stillIn.add(e.Contact__c);
                w.reach(IN_CLASS, c.Start_Date__c);
                if (finished(e, c)) w.reach(FINISHED, e.Completion_Date__c != null ? e.Completion_Date__c : c.Completion_Date__c);
            }
            noForm = others.size();

            Map<Id, String> status = new Map<Id, String>();
            for (Contact c : contactRows) status.put(c.Id, c.Interest_Status__c);
            for (Id cid : people.keySet()) {
                Walk w = people.get(cid);
                // Left their only class, and not on the list for another.
                if (leftOne.contains(cid) && !stillIn.contains(cid) && status.get(cid) != 'Awaiting Cohort') w.stopped = true;
                if (w.step == FINISHED) { w.stopped = false; w.gone = false; }
            }
        }
        Boolean finished(Program_Enrollment__c e, Cohort__c c) { return e.Status__c == 'Completed' || (c.Status__c == 'Completed' && PLACED.contains(e.Status__c)); }

        /** The path for each time span people can pick, by the day they asked. */
        List<Object> windows(List<Walk> everyone, List<String> steps, List<Leg> legs, List<Integer> waitFrom) {
            List<Object> out = new List<Object>();
            for (String key : WINDOWS) {
                Date since = since(key);
                List<Walk> mine = new List<Walk>();
                for (Walk w : everyone) if (since == null || w.days[0] >= since) mine.add(w);
                Map<String, Object> m = new Map<String, Object>{ 'window' => key, 'total' => enough(mine.size()) };
                if (mine.size() >= MIN_GROUP) {
                    m.put('steps', stepRows(mine, steps, waitFrom));
                    m.put('legs', legRows(mine, legs));
                }
                out.add(m);
            }
            return out;
        }
        List<Object> stepRows(List<Walk> mine, List<String> steps, List<Integer> waitFrom) {
            List<Object> out = new List<Object>();
            for (Integer s = 0; s < steps.size(); s++) {
                Integer reached = 0, waiting = 0, stopped = 0, tooLong = 0;
                List<Integer> waits = new List<Integer>();
                for (Walk w : mine) {
                    if (w.step >= s) reached++;
                    if (w.step != s || s == steps.size() - 1) continue;
                    if (w.stopped) { stopped++; continue; }
                    waiting++;
                    Date fromDay = waitFrom[s] == null ? null : w.days[waitFrom[s]];
                    if (fromDay == null || fromDay > today) continue;
                    waits.add(fromDay.daysBetween(today));
                    if (fromDay.daysBetween(today) > LONG_WAIT_DAYS) tooLong++;
                }
                Boolean say = waits.size() >= MIN_GROUP;
                out.add(new Map<String, Object>{ 'key' => steps[s], 'reached' => reached, 'waiting' => waiting, 'stopped' => stopped,
                    'waitDays' => say ? at(waits, 0.5) : null, 'overMonth' => say ? tooLong : null });
            }
            return out;
        }
        List<Object> legRows(List<Walk> mine, List<Leg> legs) {
            List<Object> out = new List<Object>();
            for (Leg l : legs) {
                List<Integer> days = new List<Integer>();
                for (Walk w : mine) {
                    Date a = w.days[l.fromStep], b = w.days[l.toStep];
                    if (a != null && b != null && b >= a && b <= today) days.add(a.daysBetween(b));
                }
                Map<String, Object> m = new Map<String, Object>{ 'key' => l.key, 'n' => enough(days.size()) };
                if (days.size() >= MIN_GROUP) { m.put('low', at(days, 0.25)); m.put('median', at(days, 0.5)); m.put('high', at(days, 0.75)); }
                out.add(m);
            }
            return out;
        }

        /** The same steps for the people who asked in each quarter, newest first. */
        List<Object> quarters(List<Walk> asked) {
            List<Object> out = new List<Object>();
            Date starts = Date.newInstance(today.year(), 3 * ((today.month() - 1) / 3) + 1, 1);
            for (Integer i = 0; i < MAX_QUARTERS; i++) {
                Date begins = starts.addMonths(-3 * i), ends = begins.addMonths(3);
                List<Integer> reached = new List<Integer>{ 0, 0, 0, 0, 0 };
                for (Walk w : asked) if (w.days[0] >= begins && w.days[0] < ends) for (Integer s = 0; s <= w.step; s++) reached[s] = reached[s] + 1;
                Map<String, Object> m = new Map<String, Object>{ 'starts' => String.valueOf(begins), 'n' => enough(reached[0]) };
                if (reached[0] >= MIN_GROUP) m.put('reached', reached);
                out.add(m);
            }
            return out;
        }

        // ── how fast staff get back to people ────────────────────────────────

        @TestVisible void addRequest(WCF_Outreach__c o) {
            if (!KINDS.contains(o.Reason__c) || o.Opened_On__c == null || skip(o.Contact__r?.Name) || testRequests.contains(o.Id)) return;
            if (o.Reason__c == NEW_INTEREST && o.Contact__c != null) {
                Date d = dayEt(o.Opened_On__c);
                if (!interestOpened.containsKey(o.Contact__c) || d < interestOpened.get(o.Contact__c)) interestOpened.put(o.Contact__c, d);
            }
            DateTime tried = firstTry(o.Log__c);
            if (tried == null && TRIED_STATUSES.contains(o.Status__c)) tried = o.Last_Update_On__c;
            if (tried == null && o.Status__c != 'Pending Outreach') return;   // closed without anyone needing to reply
            Reply r = new Reply();
            r.kind = o.Reason__c;
            r.opened = dayEt(o.Opened_On__c);
            r.hours = tried == null ? null : Math.max(0.0, (tried.getTime() - o.Opened_On__c.getTime()) / 3600000.0);
            replies.add(r);
        }

        List<Object> requestsIn(String key) {
            Date since = since(key);
            List<Object> out = new List<Object>();
            for (String kind : KINDS) {
                Integer n = 0;
                List<Integer> buckets = new List<Integer>{ 0, 0, 0, 0, 0 };
                List<Decimal> hours = new List<Decimal>();
                for (Reply r : replies) {
                    if (r.kind != kind || (since != null && r.opened < since)) continue;
                    n++;
                    Integer b = r.hours == null ? 4 : r.hours < 24 ? 0 : r.hours < 72 ? 1 : r.hours < 168 ? 2 : 3;
                    buckets[b] = buckets[b] + 1;
                    if (r.hours != null) hours.add(r.hours);
                }
                if (n == 0) continue;
                Map<String, Object> m = new Map<String, Object>{ 'kind' => kind, 'n' => enough(n) };
                if (n >= MIN_GROUP) {
                    m.put('buckets', buckets);
                    // The time by which half of ALL of them had been tried, so the ones still waiting count too.
                    hours.sort();
                    Integer half = (n + 1) / 2;
                    m.put('halfHours', hours.size() >= half ? hours[half - 1].setScale(0, RoundingMode.HALF_UP).intValue() : null);
                }
                out.add(m);
            }
            return out;
        }
        Map<String, Object> followUps() {
            if (!can('followUps')) return notGiven();
            Map<String, Object> out = given();
            List<Object> ws = new List<Object>();
            for (String key : WINDOWS) ws.add(new Map<String, Object>{ 'window' => key, 'kinds' => requestsIn(key) });
            out.put('windows', ws);
            return out;
        }

        // ── the check-ins after class ────────────────────────────────────────

        List<Object> checkInsIn(String key) {
            Date since = since(key);
            List<Object> out = new List<Object>();
            for (Integer i = 0; i < WAVES.size(); i++) {
                Integer asked = 0, done = 0, lapsed = 0;
                List<Integer> days = new List<Integer>();
                for (Wave_Schedule__c w : checkinRows) {
                    if (w.Wave__c != WAVES[i] || skip(w.Participant__r?.Name)) continue;
                    Date sent = w.Invited_On__c != null ? dayEt(w.Invited_On__c) : w.Due_Date__c;
                    if (since != null && (sent == null || sent < since)) continue;
                    asked++;
                    if (w.Status__c == 'Lapsed') lapsed++;
                    if (w.Status__c != 'Completed') continue;
                    done++;
                    Date answered = w.Result__r?.Administration_Date__c;
                    if (w.Invited_On__c != null && answered != null && answered >= sent) days.add(sent.daysBetween(answered));
                }
                if (asked == 0) continue;
                Map<String, Object> m = new Map<String, Object>{ 'point' => WAVE_KEYS[i], 'asked' => enough(asked) };
                if (asked >= MIN_GROUP) {
                    m.put('done', done);
                    m.put('lapsed', lapsed);
                    m.put('days', days.size() >= MIN_GROUP ? at(days, 0.5) : null);
                }
                out.add(m);
            }
            return out;
        }
        Map<String, Object> checkIns() {
            if (!can('checkIns')) return notGiven();
            Map<String, Object> out = given();
            List<Object> ws = new List<Object>();
            for (String key : WINDOWS) ws.add(new Map<String, Object>{ 'window' => key, 'points' => checkInsIn(key) });
            out.put('windows', ws);
            return out;
        }

        // ── class seats ──────────────────────────────────────────────────────

        Map<String, Object> seats() {
            if (!can('seats')) return notGiven();
            Map<Id, List<Program_Enrollment__c>> byCohort = new Map<Id, List<Program_Enrollment__c>>();
            Map<Id, Set<Id>> inNow = new Map<Id, Set<Id>>();   // person to the classes they have a place in
            for (Program_Enrollment__c e : enrollmentRows) {
                if (skip(e.Contact__r?.Name)) continue;
                if (!byCohort.containsKey(e.Cohort__c)) byCohort.put(e.Cohort__c, new List<Program_Enrollment__c>());
                byCohort.get(e.Cohort__c).add(e);
                if (!PLACED.contains(e.Status__c)) continue;
                if (!inNow.containsKey(e.Contact__c)) inNow.put(e.Contact__c, new Set<Id>());
                inNow.get(e.Contact__c).add(e.Cohort__c);
            }
            List<Object> classes = new List<Object>();
            Integer open = 0;
            Boolean openKnown = true;
            for (Cohort__c c : cohortRows) {
                if (skip(c.Name)) continue;
                Integer filled = 0, done = 0, left = 0;
                if (byCohort.containsKey(c.Id)) for (Program_Enrollment__c e : byCohort.get(c.Id)) {
                    if (PLACED.contains(e.Status__c)) { filled++; if (finished(e, c)) done++; }
                    else if (e.Status__c == 'Withdrawn' && !inNow.containsKey(e.Contact__c)) left++;   // a move to another class isn't leaving
                }
                String state = c.Status__c == 'Completed' ? 'finished' : c.Start_Date__c != null && c.Start_Date__c <= today ? 'running' : 'planned';
                Integer capacity = c.Capacity__c == null ? null : c.Capacity__c.intValue();
                if (state == 'planned' && capacity != null) {
                    if (enough(filled) == null) openKnown = false; else open += Math.max(0, capacity - filled);
                }
                if (classes.size() >= MAX_CLASSES) continue;
                Map<String, Object> m = new Map<String, Object>{ 'name' => c.Name, 'starts' => c.Start_Date__c == null ? null : String.valueOf(c.Start_Date__c),
                    'state' => state, 'capacity' => capacity, 'filled' => enough(filled) };
                if (filled + left >= MIN_GROUP && enough(filled) != null) { m.put('finished', done); m.put('left', left); }
                classes.add(m);
            }
            Integer waiting = 0;
            for (Walk w : people.values()) if (w.step == INTAKE && !w.stopped && !w.gone) waiting++;
            Map<String, Object> out = given();
            out.put('classes', classes);
            out.put('openSeats', openKnown ? open : null);
            out.put('waiting', can('path') ? enough(waiting) : null);
            return out;
        }

        // ── service dog applications ─────────────────────────────────────────

        Map<String, Object> dogs() {
            if (!can('dogs')) return notGiven();
            // How far closed applications had got: the stage moves made in the app, and the stage before a removal.
            Map<String, Integer> furthest = new Map<String, Integer>();
            Pattern moved = Pattern.compile('^' + Pattern.quote(WCF_AppTools.STAGE_TASK) + ': (.+) to (.+) \\(([^()]+)\\)$');
            for (Task t : moveRows) {
                Matcher m = moved.matcher(t.Subject == null ? '' : t.Subject);
                if (m.matches()) for (Integer g = 1; g <= 2; g++) keep(furthest, m.group(3), DOG_STAGES.get(m.group(g)));
            }
            for (WCF_Program_Removal__c r : removalRows)
                for (String s : r.Prior_Status__c.removeStart('Stage: ').split(', '))
                    keep(furthest, r.WCF_Program__c != null ? (String) r.WCF_Program__c : (String) r.Contact__c, DOG_STAGES.get(s));
            Map<Id, Date> placedOn = new Map<Id, Date>();
            for (Placement__c p : placementRows)
                if (!placedOn.containsKey(p.Recipient__c) || p.Placement_Date__c < placedOn.get(p.Recipient__c)) placedOn.put(p.Recipient__c, p.Placement_Date__c);

            List<Walk> walks = new List<Walk>();
            Integer unknown = 0;
            for (WCF_Program__c p : dogRows) {
                if (skip(p.Contact__r?.Name)) continue;
                Walk w = new Walk();
                w.days[0] = dayEt(p.CreatedDate);
                DateTime sent = p.Application_Submitted_Date__c != null ? p.Application_Submitted_Date__c : p.Signature_Date__c;
                if (sent != null) w.reach(1, dayEt(sent));
                w.stopped = DOG_STOPPED.contains(p.Service_Dog_Stage__c);
                if (p.Service_Dog_Stage__c == 'Declined') w.reach(1);   // only a submitted application is decided on
                if (w.stopped) {
                    Integer known = -1;
                    for (String k : new List<String>{ p.Name, (String) p.Id, (String) p.Contact__c })
                        if (k != null && furthest.containsKey(k)) known = Math.max(known, furthest.get(k));
                    if (known >= 0) w.reach(Math.min(known, 3)); else if (w.step >= 1) unknown++;
                } else if (DOG_STAGES.containsKey(p.Service_Dog_Stage__c)) w.reach(DOG_STAGES.get(p.Service_Dog_Stage__c));
                if (w.step == 4 && placedOn.containsKey(p.Contact__c)) w.days[4] = placedOn.get(p.Contact__c);
                walks.add(w);
            }
            Map<String, Object> out = given();
            out.put('windows', windows(walks, DOG_STEPS, new List<Leg>{ new Leg('submitted', 0, 1), new Leg('placed', 1, 4) }, new List<Integer>{ 0, 1, 1, 1, null }));
            out.put('unknownStage', enough(unknown));
            return out;
        }
        void keep(Map<String, Integer> furthest, String k, Integer s) {
            if (k != null && s != null && (!furthest.containsKey(k) || furthest.get(k) < s)) furthest.put(k, s);
        }

        // ── small helpers ────────────────────────────────────────────────────

        Date since(String key) { return key == 'y1' ? today.addMonths(-12) : key == 'h1' ? today.addMonths(-6) : key == 'd90' ? today.addDays(-90) : null; }
    }

    static Map<String, Object> given() { return new Map<String, Object>{ 'available' => true }; }
    static Map<String, Object> notGiven() { return new Map<String, Object>{ 'available' => false }; }
    /** 0, or MIN_GROUP and up; null for the few in between. */
    static Integer enough(Integer n) { return n == 0 || n >= MIN_GROUP ? n : null; }
    static Date dayEt(DateTime t) { return t == null ? null : Date.valueOf(t.format('yyyy-MM-dd', TZ)); }
    /** The value a share of the way through a list (0.5: the middle one). */
    static Integer at(List<Integer> values, Decimal share) {
        List<Integer> v = values.clone();
        v.sort();
        return v[((v.size() - 1) * share).setScale(0, RoundingMode.HALF_UP).intValue()];
    }

    /** When staff first tried the person: the earliest log line that sets one of the TRIED_STATUSES. Lines read "2026-12-09 3:05 PM EST | who | text". */
    @TestVisible static DateTime firstTry(String log) {
        if (String.isBlank(log)) return null;
        DateTime first;
        for (String line : log.split('\n')) {
            List<String> parts = line.split(' \\| ', 3);
            if (parts.size() < 3) continue;
            String text = parts[2].trim();
            Boolean tried = false;
            for (String s : TRIED_STATUSES) if (text == s || text.startsWith(s + ':')) tried = true;
            DateTime t = tried ? logTime(parts[0].trim()) : null;
            if (t != null && (first == null || t < first)) first = t;
        }
        return first;
    }
    static DateTime logTime(String stamp) {
        Matcher m = Pattern.compile('^(\\d{4})-(\\d{2})-(\\d{2}) (\\d{1,2}):(\\d{2}) ([AP]M).*$').matcher(stamp);
        if (!m.matches()) return null;
        Integer h = Math.mod(Integer.valueOf(m.group(4)), 12) + (m.group(6) == 'PM' ? 12 : 0);
        DateTime asGmt = DateTime.newInstanceGmt(Integer.valueOf(m.group(1)), Integer.valueOf(m.group(2)), Integer.valueOf(m.group(3)), h, Integer.valueOf(m.group(5)), 0);
        return asGmt.addSeconds(-TimeZone.getTimeZone(TZ).getOffset(asGmt) / 1000);
    }

    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Map<String, Object> body) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
