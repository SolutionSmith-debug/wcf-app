/**
 * WCF_MemberApi: what the WCF web app may read for members (participants), who have no Salesforce login.
 *
 *   GET /services/apexrest/wcfmember/v1/home?contact=<Contact Id>    that person's own program steps
 *   GET /services/apexrest/wcfmember/v1/class?contact=<Contact Id>   that person's own class: dates, meeting time, their Zoom link,
 *                                                                    their team, their check-in dates
 *   GET /services/apexrest/wcfmember/v1/course                       the seven weeks and the workbook (the same for everyone)
 *   GET /services/apexrest/wcfmember/v1/classmates?contact=<Id>      the other people in that person's class: first name,
 *                                                                    last initial and team only
 *   GET /services/apexrest/wcfmember/v1/graduates?contact=<Id>       once that person has finished: everyone else who has,
 *                                                                    first name, last initial and the month their class began
 *   GET /services/apexrest/wcfmember/v1/interest?since=<ISO time>    new Resiliency interest forms, to send account invitations
 *
 * It is called by one Salesforce user, "WCF App Member Service", whose permission set (WCF_Member_Service) grants
 * this class and no object at all. So the class runs "without sharing" and in system mode on purpose, and these
 * answers are everything that user can reach: its key opens no record, list, report or search by itself.
 *
 * The app sends the Contact Id of the signed-in member's own session and checks it again on the answer.
 * Members see plain steps. Never notes, scores, flags, staff names (so no facilitator), attendance, or a decision not
 * yet given by phone. Other members appear by first name and last initial only, never with an Id, email, phone or
 * address (Seth, Dec 21 2026: classmates see each other; graduates see every other graduate; no opt-out).
 * Read only. Contract mirrored in the app's worker/member-data.ts and worker/interest.ts.
 */
@RestResource(urlMapping='/wcfmember/v1/*')
global without sharing class WCF_MemberApi {
    /** One page of interest forms. The app asks again from the last one when a page is full. */
    @TestVisible static final Integer PAGE = 50;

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
                if (cid == null) { send(400, err('bad_id')); return; }
                Map<String, Object> c = myClass(cid);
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
            if (r == 'interest') {
                DateTime since = toTime(req.params.get('since'));
                if (since == null) { send(400, err('bad_time')); return; }
                send(200, new Map<String, Object>{ 'items' => interest(since) });
                return;
            }
            send(404, err('not_found'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApi ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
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
            tracks.add(new Map<String, Object>{ 'key' => 'resiliency', 'steps' => steps });
        }
        if (dog.dog != null && dog.dog.Service_Dog_Stage__c != 'Withdrawn')
            tracks.add(new Map<String, Object>{ 'key' => 'k9', 'steps' => dogSteps(dog) });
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
        Boolean contacted = c.dogOut != null && c.dogOut.Status__c != WCF_Outreach.PENDING;
        Boolean review = interview || contacted || closed;
        Boolean received = review || sub != null || st == 'Application Submitted' || st == 'Fee Paid';
        return new List<Object>{
            step('Application received', received, WCF_TrackChecklist.et(sub)),
            step('In review', review, null),
            step('Interview', interview, null),
            step('Decision', placed, null)
        };
    }

    static Map<String, Object> step(String label, Boolean done, Date onDate) {
        return new Map<String, Object>{ 'label' => label, 'done' => done == true, 'date' => onDate == null ? null : String.valueOf(onDate) };
    }

    // =========================== a member's own class ===========================
    /** Check-in states a member may see. Superseded, Removed and Suppressed (K9) rows are not theirs to do, so never shown. */
    static final Map<String, String> CHECKIN_STATE = new Map<String, String>{
        'Scheduled' => 'later', 'Invited' => 'open', 'Reminded' => 'open', 'Completed' => 'done', 'Lapsed' => 'closed'
    };

    static Map<String, Object> myClass(Id cid) {
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        return new Map<String, Object>{
            'contactId' => cs[0].Id, 'cohort' => cohort(current(cid)), 'checkins' => checkins(cid), 'course' => course()
        };
    }

    /**
     * The class to show: an open one before a finished one, then the latest. A Withdrawn enrollment is never shown,
     * because a removal reads like a decline.
     */
    @TestVisible static Program_Enrollment__c current(Id cid) {
        Program_Enrollment__c best;
        for (Program_Enrollment__c pe : [SELECT Id, Status__c, Team__c, Zoom_Join_URL__c, Cohort__c, Cohort__r.Name, Cohort__r.Status__c,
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
            'sessions' => sessions, 'joinUrl' => pe.Zoom_Join_URL__c, 'team' => pe.Team__c, 'teamChatUrl' => chat
        };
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
        List<Object> people = new List<Object>();
        if (me != null && IN_CLASS.contains(me.Status__c)) {
            Set<Id> seen = new Set<Id>{ cid };
            for (Program_Enrollment__c pe : [SELECT Contact__c, Contact__r.FirstName, Contact__r.LastName, Team__c
                    FROM Program_Enrollment__c WHERE Cohort__c = :me.Cohort__c AND Contact__c != :cid AND Status__c IN :IN_CLASS
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false
                    ORDER BY Contact__r.FirstName ASC, Contact__r.LastName ASC LIMIT :MAX_CLASS]) {
                Map<String, Object> p = person(pe.Contact__r);
                if (p == null || !seen.add(pe.Contact__c)) continue;
                p.put('team', pe.Team__c);
                people.add(p);
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'classmates' => people };
    }

    /**
     * Finished = a class marked Completed, or this enrollment marked Completed, and the person still in it. The same
     * rule as the certificate (Seth, Dec 7 2026). Nobody is listed to a person who has not finished.
     */
    static Map<String, Object> graduates(Id cid) {
        Boolean out = takenOut(cid);
        if (out == null) return null;
        Boolean done = !out && ![SELECT Id FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c IN :IN_CLASS
                         AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed') LIMIT 1].isEmpty();
        List<Object> people = new List<Object>();
        if (done) {
            Set<Id> seen = new Set<Id>{ cid };
            for (Program_Enrollment__c pe : [SELECT Contact__c, Contact__r.FirstName, Contact__r.LastName, Cohort__r.Start_Date__c
                    FROM Program_Enrollment__c WHERE Contact__c != :cid AND Cohort__c != null AND Status__c IN :IN_CLASS
                    AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed')
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false
                    ORDER BY Cohort__r.Start_Date__c DESC NULLS LAST, Contact__r.FirstName ASC, Contact__r.LastName ASC
                    LIMIT :MAX_GRADUATES]) {
                Map<String, Object> p = person(pe.Contact__r);
                if (p == null || !seen.add(pe.Contact__c)) continue;
                Date d = pe.Cohort__r.Start_Date__c;
                p.put('classOf', d == null ? null : String.valueOf(d).left(7));
                people.add(p);
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'graduate' => done, 'graduates' => people };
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
     * New Interest records opened since a time, oldest first, each with the exact Contact the form wrote.
     * fromForm = false for people added by the service dog bridge, who did not fill the interest form.
     * sameEmail = Contacts with that address, this one included. hasRecords = the person was already in a program or
     * has assessment results. The app sends either kind to staff instead of emailing, so an account is never tied to
     * the wrong person's history.
     */
    static List<Object> interest(DateTime since) {
        List<WCF_Outreach__c> outs = [SELECT Id, CreatedDate, Contact__c, Contact__r.Email, Contact__r.Interest_Notes__c
            FROM WCF_Outreach__c WHERE Reason__c = :WCF_Outreach.REASON_INTEREST AND Contact__c != null AND CreatedDate >= :since
            ORDER BY CreatedDate ASC, Id ASC LIMIT :PAGE];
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
                'openedOn' => WCF_AppApi.iso(o.CreatedDate),
                'fromForm' => notes == null || !notes.startsWith(WCF_Outreach.BRIDGE_NOTE),
                'sameEmail' => email == null ? 0 : sameEmail.get(email.toLowerCase()),
                'hasRecords' => known.contains(o.Contact__c)
            });
        }
        return items;
    }

    // =========================== helpers ===========================
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static DateTime toTime(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', s)) return null;
        try { return (DateTime) JSON.deserialize('"' + s + '"', DateTime.class); } catch (Exception e) { return null; }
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
