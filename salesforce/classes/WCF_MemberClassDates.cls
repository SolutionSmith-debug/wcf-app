/**
 * WCF_MemberClassDates: a member says when they can start a Resiliency class, and answers for the place held for them
 * (Seth and A.J., Dec 23 2026: "they can opt in for a date range to begin the resiliency program").
 *
 *   GET  /services/apexrest/wcfmember/v1/class-dates/mine?contact=<Contact Id>
 *        where they stand (early, waiting, offered, booked, running, or none: nothing to pick), the dates they picked, the
 *        class starts being planned, and the missed-session rule while it is on
 *   POST /services/apexrest/wcfmember/v1/class-dates/pick    {"contact","from":"2027-01-05"|null,"to":"2027-03-31"|null}   both null: any time
 *   POST /services/apexrest/wcfmember/v1/class-dates/answer  {"contact","start","yes":true|false}   for the place held for them now
 *   POST /services/apexrest/wcfmember/v1/class-dates/leave   {"contact","start"}   give up a place in a class that hasn't started
 *
 * start is the day on the screen they answered from: if the class or the day has changed since, the answer is refused
 * (409 changed) and the page shows the new one. Saying no, or giving up a place, keeps their place in line. The seat rules
 * are WCF_CohortSeats: nothing here can jump the line or put someone in a full class.
 *
 * Someone who was removed, declined, withdrew or asked for no contact gets "none", never why. Never returned: a class's
 * name, how many people it has or are waiting, their place in line, or anyone else.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), so it runs without sharing on
 * purpose and answers only about the Contact the app takes from the member's own session.
 * Contract mirrored in the app's worker/class-dates.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/class-dates/*')
global without sharing class WCF_MemberClassDates {
    static final Integer MAX_STARTS = 6, MAX_MONTHS = 18;
    /** Before the intake is in and checked. They can say when they're free, and it waits with them. */
    static final Set<String> EARLY = new Set<String>{ 'Interested', 'Intake Invited', 'Verification Pending', 'Verified', 'Unresponsive', 'Assessed' };
    static final Set<String> STOPPED = new Set<String>{ 'Withdrawn', 'Do Not Contact', 'Deceased' };
    static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'mine') { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Id cid = WCF_Forum.contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            WCF_Forum.send(200, answerFor(new Standing(cid)));
        } catch (WCF_Forum.StopException s) {
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberClassDates GET ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            String r = route(req);
            if (!new Set<String>{ 'pick', 'answer', 'leave' }.contains(r) || !req.params.isEmpty()) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Map<String, Object> b = WCF_Forum.body(req);
            Id cid = b == null ? null : WCF_Forum.contactId(b.get('contact'));
            if (cid == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            sp = Database.setSavepoint();
            Standing s = new Standing(cid);
            if (r == 'pick') pick(s, b);
            else if (r == 'answer') answer(s, b);
            else leave(s, b);
            WCF_Forum.send(200, answerFor(new Standing(cid)));
        } catch (WCF_Forum.StopException s) {
            if (sp != null) Database.rollback(sp);
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberClassDates POST ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    // =========================== where they stand ===========================

    /** Everything these routes need to know about one person. */
    class Standing {
        Contact who;
        String state = 'none';
        WCF_Seat_Offer__c held;
        Program_Enrollment__c seat;
        Date start;
        String dayTime;

        Standing(Id cid) {
            List<Contact> cs = [SELECT Id, Interest_Status__c, Participation_Status__c, npsp__Deceased__c, npsp__Do_Not_Contact__c, Class_Start_From__c, Class_Start_To__c
                FROM Contact WHERE Id = :cid LIMIT 1];
            if (cs.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
            who = cs[0];
            if (who.npsp__Deceased__c || who.npsp__Do_Not_Contact__c || STOPPED.contains(who.Participation_Status__c)
                || WCF_Forum.GONE.contains(who.Interest_Status__c)
                || [SELECT COUNT() FROM WCF_Program_Removal__c WHERE Contact__c = :cid AND Is_Active__c = true] > 0) return;
            List<Program_Enrollment__c> pes = [SELECT Id, Cohort__c, Cohort__r.Status__c, Cohort__r.Start_Date__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_Day_Time__c
                FROM Program_Enrollment__c WHERE Contact__c = :cid AND Status__c IN :SEATED AND Cohort__c != null AND Cohort__r.Status__c != 'Completed'
                ORDER BY Cohort__r.Start_Date__c DESC NULLS FIRST, CreatedDate DESC LIMIT 1];
            if (!pes.isEmpty()) {
                seat = pes[0];
                start = WCF_CohortSeats.startOf(seat.Cohort__r);
                dayTime = seat.Cohort__r.Session_Day_Time__c;
                state = seat.Cohort__r.Status__c == 'Planned' && (start == null || start > WCF_AppApi.todayEt()) ? 'booked' : 'running';
                return;
            }
            List<WCF_Seat_Offer__c> os = [SELECT Id, Cohort__r.Start_Date__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_Day_Time__c FROM WCF_Seat_Offer__c
                WHERE Contact__c = :cid AND Status__c = :WCF_CohortSeats.OFFERED AND Cohort__r.Status__c = 'Planned' ORDER BY Offered_On__c DESC NULLS LAST LIMIT 1];
            if (!os.isEmpty()) {
                held = os[0];
                start = WCF_CohortSeats.startOf(held.Cohort__r);
                dayTime = held.Cohort__r.Session_Day_Time__c;
                // A class whose day isn't set can't be answered for yet.
                state = start == null ? 'waiting' : 'offered';
            }
            else if (who.Interest_Status__c == WCF_CohortSeats.AWAITING) state = 'waiting';
            else if (EARLY.contains(who.Interest_Status__c)) state = 'early';
        }
        Boolean picks() { return state == 'early' || state == 'waiting' || state == 'offered'; }
    }

    static Map<String, Object> answerFor(Standing s) {
        Boolean open = s.picks();
        WCF_ClassRules.Rule rule = WCF_ClassRules.rule();
        // An answer that has run out no longer counts (WCF_CohortSeats.fits), so it isn't shown as one.
        Boolean past = s.who.Class_Start_To__c != null && s.who.Class_Start_To__c < WCF_AppApi.todayEt();
        return new Map<String, Object>{
            'contactId' => s.who.Id, 'state' => s.state,
            'from' => open && !past ? day(s.who.Class_Start_From__c) : null, 'to' => open && !past ? day(s.who.Class_Start_To__c) : null,
            'start' => s.state == 'offered' || s.state == 'booked' ? day(s.start) : null, 'dayTime' => s.state == 'offered' || s.state == 'booked' ? s.dayTime : null,
            'classes' => open ? starts() : new List<Object>(),
            'rule' => rule.running && s.state != 'none' ? new Map<String, Object>{ 'misses' => rule.misses, 'inARow' => rule.inARow } : null
        };
    }

    /** The class starts WCF is filling, soonest first. Not corporate groups, and not a class staff keep closed. */
    static List<Object> starts() {
        List<Object> out = new List<Object>();
        Date today = WCF_AppApi.todayEt();
        for (Cohort__c c : [SELECT Start_Date__c, Session_1_Date__c, Session_Day_Time__c FROM Cohort__c WHERE Status__c = 'Planned'
                AND Seat_Assignment__c IN (:WCF_CohortSeats.MODE_OFFER, :WCF_CohortSeats.MODE_AUTO) AND Cohort_Type__c != 'Corporate' ORDER BY Start_Date__c ASC NULLS LAST LIMIT 50]) {
            Date d = WCF_CohortSeats.startOf(c);
            if (d != null && d > today && out.size() < MAX_STARTS) out.add(new Map<String, Object>{ 'start' => day(d), 'dayTime' => c.Session_Day_Time__c });
        }
        return out;
    }

    // =========================== what they can do ===========================

    static void pick(Standing s, Map<String, Object> b) {
        if (b.size() != 3 || !b.containsKey('from') || !b.containsKey('to')) throw WCF_Forum.stop(400, 'bad_request');
        if (!s.picks()) throw WCF_Forum.stop(409, 'changed');
        Date a = dayOf(b.get('from')), z = dayOf(b.get('to')), today = WCF_AppApi.todayEt();
        if ((a == null) != (z == null) || (b.get('from') != null && a == null) || (b.get('to') != null && z == null)
            || (a != null && (a < today || z < a || z > today.addMonths(MAX_MONTHS)))) throw WCF_Forum.stop(400, 'bad_dates');
        update new Contact(Id = s.who.Id, Class_Start_From__c = a, Class_Start_To__c = z);
        // A place already held stays theirs to answer for; someone still waiting may now fit a class with room.
        if (s.state == 'waiting') WCF_CohortSeats.fillAll();
    }

    static void answer(Standing s, Map<String, Object> b) {
        if (b.size() != 3 || !(b.get('yes') instanceof Boolean) || dayOf(b.get('start')) == null) throw WCF_Forum.stop(400, 'bad_request');
        if (s.state != 'offered' || s.start != dayOf(b.get('start'))) throw WCF_Forum.stop(409, 'changed');
        Boolean yes = (Boolean) b.get('yes');
        // Yes enrolls them and sends the usual welcome. No lets the place go to the next person; they keep their place in line.
        update new WCF_Seat_Offer__c(Id = s.held.Id, Class_Time_Confirmed__c = yes, Status__c = yes ? WCF_CohortSeats.ACCEPTED : 'Declined');
    }

    static void leave(Standing s, Map<String, Object> b) {
        if (b.size() != 2 || dayOf(b.get('start')) == null) throw WCF_Forum.stop(400, 'bad_request');
        if (s.state != 'booked' || s.start != dayOf(b.get('start'))) throw WCF_Forum.stop(409, 'changed');
        WCF_ClassRules.backToWaiting(new Set<Id>{ s.seat.Id }, false);
        WCF_CohortSeats.fillAll();
    }

    static Date dayOf(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) raw)) return null;
        try {
            Date d = Date.valueOf((String) raw);
            return String.valueOf(d) == (String) raw ? d : null; // not February 30
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmember/v1/class-dates/').removeEnd('/').toLowerCase();
    }
}
