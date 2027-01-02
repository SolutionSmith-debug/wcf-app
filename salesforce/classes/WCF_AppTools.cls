/**
 * WCF_AppTools: the staff app's smaller tools, called AS THE SIGNED-IN STAFF USER like WCF_AppApi. "with sharing" and
 * USER_MODE: each person sees and changes only what their own profile, permission sets and sharing allow. A part the
 * user can't read is left out (and named in "hidden"), never the whole answer.
 *
 *   POST /services/apexrest/wcfapp/v1/tools/find      {"q":"<1-80 chars>"}
 *        The quick search key: people (the same search as People & Intake), cohorts and dogs by name (one letter: names starting with it).
 *   GET  /services/apexrest/wcfapp/v1/tools/since?at=<yyyy-MM-ddTHH:mm:ssZ>
 *        What changed since the user was last in the app (the app keeps that time): counts, a few names.
 *   GET  /services/apexrest/wcfapp/v1/tools/timeline?id=<Contact Id>
 *        One person's timeline: forms, check-ins handed in and due, class, service dog, follow-ups, emails sent, events,
 *        volunteer hours and (WCF_Development only) gifts.
 *   GET  /services/apexrest/wcfapp/v1/tools/stage
 *        Whether this user may move service dog applicants between review stages, and from and to which.
 *   POST /services/apexrest/wcfapp/v1/tools/stage     {"id":"<WCF_Program__c Id>","stage":"Interview","reason":"..."}
 *        Move one applicant. The reason is kept on a completed Task on their Contact; answers the Service Dog page.
 *   GET  /services/apexrest/wcfapp/v1/tools/address?id=<Program_Enrollment__c Id>
 *        A binder that is ready to mail: the address on the record, for the app's USPS check. Nothing is changed.
 *
 * Never scores, answers, concern flags, comparison categories, removal reasons or notes from a removal. High-risk and
 * check-in follow-ups only for staff with a safety role (WCF_AppSafety); nobody gets their own record. This longer URL
 * mapping wins over WCF_AppApi's /wcfapp/v1/*. Access: the WCF_App_User permission set. Contract mirrored in the app's
 * worker/staff-tools.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/tools/*')
global with sharing class WCF_AppTools {
    static final String STARTED = 'Registration Started', SENT = 'Application Submitted', PAID = 'Fee Paid', DECLINED = 'Declined';
    /** Closed without a decision. Nothing is deleted: the record, its answers and files stay, and it can be put back. */
    public static final String CLOSED = 'Withdrawn';
    /** The steps of a review, in order. */
    static final List<String> REVIEW = new List<String>{ SENT, PAID, 'Interview', 'Board Review' };
    /**
     * Where an application can go in the app: forward or back among the review steps, approved (Seth, Dec 31 2026, on a card: "Service dog
     * staff and admins"), or closed (Seth, Jan 2 2027: "forward or backwards in the stage and also mark as deleted or resolved").
     * Nobody is emailed about any of it. Approving opens the dog pages for them in the member app (WCF_Training.isApproved); moving back from
     * it closes them again. Declining stays in Salesforce, and so does Disqualified. movesFrom() says which fits which stage.
     */
    public static final List<String> MOVE_TO = new List<String>{ STARTED, SENT, PAID, 'Interview', 'Board Review', WCF_Training.APPROVED, CLOSED };
    public static final List<String> MOVE_FROM = new List<String>{ STARTED, SENT, PAID, 'Interview', 'Board Review', WCF_Training.APPROVED, DECLINED, CLOSED };
    /** Why one was closed, as it starts the note on their record. The list of closed ones reads it back. */
    public static final Map<String, String> CLOSE_WHY = new Map<String, String>{ 'resolved' => 'Resolved', 'unreached' => 'Couldn\u2019t reach them',
        'deleted' => 'Deleted (a duplicate, a test or not a real application)' };

    /** The same list as movesFrom in the app's tools-types.ts. One that was never sent can only be closed: moving it on would stop them finishing it. */
    public static List<String> movesFrom(String stage) {
        List<String> out = new List<String>();
        if (!MOVE_FROM.contains(stage)) return out;
        if (stage == STARTED) return new List<String>{ CLOSED };
        if (stage == CLOSED) out.add(STARTED);
        for (String s : REVIEW) if (s != stage) out.add(s);
        if (REVIEW.contains(stage)) { out.add(WCF_Training.APPROVED); out.add(CLOSED); }
        return out;
    }
    /** Subject of the Task that records a move and its reason. The timeline and "since" read it back. */
    public static final String STAGE_TASK = 'Service dog stage moved';
    public static final String READY = 'Ready to Mail';
    static final Integer FIND_MAX = 8;
    static final Integer MAX_EVENTS = 300;
    static final Integer MAX_SINCE_DAYS = 31;
    /** Emails to staff, never to the person: not shown on the timeline even if one was logged on the Contact. */
    static final List<String> INTERNAL_SUBJECTS = new List<String>{ '[WCF Internal]', 'HIGH RISK', 'high-risk', 'score', 'assessment summary' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r == 'since') {
                DateTime at = parseIso(req.params.get('at'));   // a few minutes ahead is allowed: two clocks
                if (at == null || req.params.size() != 1 || at > System.now().addMinutes(5) || at < System.now().addDays(-MAX_SINCE_DAYS)) { send(400, err('bad_time')); return; }
                send(200, since(at));
                return;
            }
            if (r == 'timeline') {
                if (WCF_AppTracks.classesOnly()) { send(403, err('forbidden')); return; }   // a class facilitator sees people in WCF_AppClassPeople
                Id cid = toId(req.params.get('id'), Contact.SObjectType);
                if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                if (WCF_AppSafety.isOwn(cid)) { send(403, err('own_record')); return; }
                Map<String, Object> t = timeline(cid);
                if (t == null) { send(404, err('not_found')); return; }
                send(200, t);
                return;
            }
            if (r == 'stage') {
                if (!req.params.isEmpty()) { send(400, err('bad_request')); return; }
                send(200, stageRules());
                return;
            }
            if (r == 'address') {
                Id eid = toId(req.params.get('id'), Program_Enrollment__c.SObjectType);
                if (eid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
                address(eid);
                return;
            }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTools GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'find' && r != 'stage') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'find') {   // POST so the search text never sits in a request address or log
                if (WCF_AppTracks.classesOnly()) { send(403, err('forbidden')); return; }
                Map<String, Object> found = quickFind(body.get('q') instanceof String ? (String) body.get('q') : null);
                if (found == null) { send(400, err('bad_query')); return; }
                send(200, found);
                return;
            }
            moveStage(body);
        } catch (System.DmlException e) {
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTools POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== quick search ===========================

    /** People (WCF_AppViews.search), cohorts, dogs and events whose name holds the text (one letter: starts with it). Null when there is nothing to look for. */
    public static Map<String, Object> quickFind(String q) {
        Map<String, Object> people = WCF_AppViews.search(q);
        if (people == null) return null;
        String term = q.trim();
        // A name fragment only: LIKE's own wildcards are taken literally.
        String likeTerm = (term.length() == 1 ? '' : '%') + WCF_AppViews.startsWith(term);
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'query' => term, 'people' => people.get('people') };
        List<String> hidden = new List<String>();

        List<Object> cohorts = new List<Object>();
        try {
            for (Cohort__c c : [SELECT Id, Name, Status__c, Start_Date__c FROM Cohort__c WHERE Name LIKE :likeTerm AND (NOT Name LIKE 'ZZTEST%')
                    WITH USER_MODE ORDER BY Start_Date__c DESC NULLS LAST LIMIT :FIND_MAX])
                cohorts.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'start' => day(c.Start_Date__c) });
        } catch (Exception e) { hidden.add('cohorts'); }
        out.put('cohorts', cohorts);

        List<Object> dogs = new List<Object>();
        try {
            List<Dog__c> found = [SELECT Id, Name FROM Dog__c WHERE Name LIKE :likeTerm WITH USER_MODE ORDER BY Name LIMIT :FIND_MAX];
            Map<Id, Placement__c> handler = new Map<Id, Placement__c>();
            if (!found.isEmpty()) {
                Set<Id> ids = new Map<Id, Dog__c>(found).keySet();
                try {
                    // Ascending, so each dog's newest open placement wins.
                    for (Placement__c p : [SELECT Dog__c, Recipient__c, Recipient__r.Name FROM Placement__c WHERE Dog__c IN :ids
                            AND Placement_Status__c IN ('Active', 'Pending') AND Recipient__c != null WITH USER_MODE ORDER BY CreatedDate ASC LIMIT 200])
                        if (!WCF_AppSafety.isOwn(p.Recipient__c)) handler.put(p.Dog__c, p);
                } catch (Exception e) { hidden.add('handlers'); }
            }
            for (Dog__c d : found) {
                Placement__c p = handler.get(d.Id);
                dogs.add(new Map<String, Object>{
                    'id' => d.Id, 'name' => d.Name,
                    'handlerId' => p == null ? null : p.Recipient__c, 'handlerName' => p == null || p.Recipient__r == null ? null : p.Recipient__r.Name
                });
            }
        } catch (Exception e) { hidden.add('dogs'); }
        out.put('dogs', dogs);

        // Events, for whoever has the Event sign-ups page to open one on. A Private event is never here.
        List<Object> events = new List<Object>();
        if (Schema.sObjectType.WCF_Event_Note__c.isAccessible()) {
            try {
                Set<String> types = WCF_MemberEvents.KINDS.keySet();
                String PRIVATE_EVENT = WCF_PersonActivity.PRIVATE_EVENT;
                Integer most = FIND_MAX;
                for (Campaign c : (List<Campaign>) Database.query('SELECT Id, Name, App_Title__c, StartDate FROM Campaign WHERE ' + WCF_AppEventSignups.LISTED_EVENT
                        + 'AND (Name LIKE :likeTerm OR App_Title__c LIKE :likeTerm) ORDER BY StartDate DESC LIMIT :most', AccessLevel.USER_MODE))
                    events.add(new Map<String, Object>{ 'id' => c.Id, 'name' => WCF_MemberEvents.nameOf(c), 'start' => day(c.StartDate) });
            } catch (Exception e) { hidden.add('events'); }
        }
        out.put('events', events);
        out.put('hidden', hidden);
        return out;
    }

    // =========================== since you were last here ===========================

    public static Map<String, Object> since(DateTime at) {
        Date fromDay = Date.valueOf(at.format('yyyy-MM-dd', 'America/New_York'));
        String me = UserInfo.getName();
        List<Object> items = new List<Object>();
        List<String> hidden = new List<String>();

        // Follow-ups opened since, and ones someone else updated since. Flags only for responders; never their own.
        try {
            Integer opened = 0, changed = 0;
            List<Object> openedRows = new List<Object>(), changedRows = new List<Object>();
            for (WCF_Outreach__c o : [SELECT Id, Reason__c, Status__c, Opened_On__c, Last_Update_On__c, Last_Update_By__c, Contact__c, Contact__r.Name
                    FROM WCF_Outreach__c WHERE Opened_On__c >= :at OR Last_Update_On__c >= :at
                    WITH USER_MODE ORDER BY Opened_On__c DESC LIMIT 500]) {
                if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) continue;
                String name = o.Contact__c == null ? 'A website or partner inquiry' : (o.Contact__r == null ? 'Unknown person' : o.Contact__r.Name);
                if (o.Opened_On__c != null && o.Opened_On__c >= at) {
                    opened++;
                    if (openedRows.size() < 5) openedRows.add(sinceRow(o.Contact__c, name, o.Reason__c));
                } else if (o.Last_Update_On__c != null && o.Last_Update_On__c >= at && o.Last_Update_By__c != me) {
                    changed++;
                    if (changedRows.size() < 5) changedRows.add(sinceRow(o.Contact__c, name,
                        o.Status__c + (String.isBlank(o.Last_Update_By__c) ? '' : ' by ' + o.Last_Update_By__c.left(80))));
                }
            }
            items.add(sinceItem('work', 'New follow-ups', opened, '/work', openedRows));
            items.add(sinceItem('updated', 'Follow-ups updated by someone else', changed, '/work', changedRows));
        } catch (Exception e) { hidden.add('work'); }

        try {
            items.add(sinceItem('interest', 'New Resiliency interest forms',
                [SELECT COUNT() FROM Contact WHERE Interest_Date__c >= :fromDay AND Interest_Status__c != null WITH USER_MODE], '/people', null));
        } catch (Exception e) { hidden.add('interest'); }
        try {
            items.add(sinceItem('intake', 'Intake check-ins handed in',
                [SELECT COUNT() FROM Assessment_Result__c WHERE Assessment_Wave__c = 'Baseline' AND CreatedDate >= :at WITH USER_MODE], '/people', null));
            items.add(sinceItem('checkins', 'Later check-ins handed in',
                [SELECT COUNT() FROM Assessment_Result__c WHERE Assessment_Wave__c != 'Baseline' AND CreatedDate >= :at WITH USER_MODE], '/resiliency', null));
        } catch (Exception e) { hidden.add('checkins'); }
        try {
            String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
            items.add(sinceItem('apps', 'Service dog applications submitted',
                [SELECT COUNT() FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) AND Application_Submitted_Date__c >= :at WITH USER_MODE],
                '/service-dog', null));
        } catch (Exception e) { hidden.add('apps'); }
        try {
            String stageLike = STAGE_TASK + '%';
            Id myId = UserInfo.getUserId();
            items.add(sinceItem('stages', 'Service dog applicants moved by someone else',
                [SELECT COUNT() FROM Task WHERE Subject LIKE :stageLike AND CreatedDate >= :at AND CreatedById != :myId WITH USER_MODE], '/service-dog', null));
        } catch (Exception e) { hidden.add('stages'); }
        try {
            items.add(sinceItem('certificates', 'Certificates sent',
                [SELECT COUNT() FROM Program_Enrollment__c WHERE Certificate_Sent_On__c >= :at WITH USER_MODE], '/resiliency', null));
            items.add(sinceItem('binders', 'Binder addresses confirmed, ready to mail',
                [SELECT COUNT() FROM Program_Enrollment__c WHERE Binder_Status__c = :READY AND Contact__r.Mailing_Address_Confirmed_On__c >= :fromDay WITH USER_MODE],
                '/resiliency', null));
        } catch (Exception e) { hidden.add('certificates'); }
        try {
            items.add(sinceItem('formErrors', 'New form problems',
                [SELECT COUNT() FROM WCF_Form_Error__c WHERE Received_On__c >= :at AND Status__c = 'Open' WITH USER_MODE], '/systems', null));
        } catch (Exception e) { hidden.add('formErrors'); }

        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'since' => WCF_AppApi.iso(at), 'items' => items, 'hidden' => hidden };
    }

    static Map<String, Object> sinceItem(String key, String label, Integer n, String href, List<Object> rows) {
        return new Map<String, Object>{ 'key' => key, 'label' => label, 'count' => n, 'href' => href, 'rows' => rows == null ? new List<Object>() : rows };
    }
    static Map<String, Object> sinceRow(Id personId, String name, String note) {
        return new Map<String, Object>{ 'personId' => personId, 'name' => name, 'note' => note };
    }

    // =========================== one person's timeline ===========================

    public static Map<String, Object> timeline(Id cid) {
        List<Contact> cs = Database.query('SELECT Id, Name, CreatedDate FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        if (cs.isEmpty()) return null;
        Contact c = cs[0];
        Date today = WCF_AppApi.todayEt();
        List<Entry> events = new List<Entry>();
        List<Object> current = new List<Object>();
        List<String> hidden = new List<String>();
        events.add(new Entry(atTime(c.CreatedDate), 'form', 'Record created in Salesforce', null, null));

        try {
            List<Contact> ints = Database.query('SELECT Interest_Date__c, Interest_Status__c FROM Contact WHERE Id = :cid LIMIT 1', AccessLevel.USER_MODE);
            if (ints[0].Interest_Date__c != null) events.add(new Entry(atDay(ints[0].Interest_Date__c), 'form', 'Resiliency interest form', null, null));
            if (String.isNotBlank(ints[0].Interest_Status__c)) current.add(fact('Resiliency', ints[0].Interest_Status__c));
        } catch (Exception e) { hidden.add('interest'); }

        // Check-ins handed in: which one and when. Never a score, an answer or a flag.
        Set<String> handedIn = new Set<String>();
        try {
            for (Assessment_Result__c a : [SELECT Assessment_Wave__c, Administration_Date__c, CreatedDate FROM Assessment_Result__c
                    WHERE Contact__c = :cid WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 50]) {
                String wave = String.isBlank(a.Assessment_Wave__c) ? 'A' : a.Assessment_Wave__c;
                handedIn.add(wave);
                events.add(new Entry(a.Administration_Date__c != null ? atDay(a.Administration_Date__c) : atTime(a.CreatedDate), 'checkin',
                    wave == 'Baseline' ? 'Intake check-in handed in' : wave + ' check-in handed in', null, null));
            }
        } catch (Exception e) { hidden.add('checkins'); }
        try {
            for (Wave_Schedule__c w : [SELECT Wave__c, Status__c, Due_Date__c FROM Wave_Schedule__c WHERE Participant__c = :cid AND Due_Date__c != null
                    WITH USER_MODE ORDER BY Due_Date__c DESC LIMIT 50]) {
                String wave = String.isBlank(w.Wave__c) ? 'A' : w.Wave__c;
                Boolean over = w.Status__c == 'Completed' || w.Status__c == 'Removed';
                // Handed in already has its own line, on the day it happened. One that is over before its day never comes up.
                if (over && (w.Due_Date__c > today || (w.Status__c == 'Completed' && handedIn.contains(wave)))) continue;
                Entry ev = new Entry(atDay(w.Due_Date__c), 'checkin', wave + ' check-in due', w.Status__c, null);
                ev.upcoming = !over && w.Due_Date__c >= today;
                events.add(ev);
            }
        } catch (Exception e) { hidden.add('due'); }

        // Class: joined, start and end, certificate, binder.
        try {
            for (Program_Enrollment__c pe : [SELECT Id, CreatedDate, Status__c, Cohort__c, Cohort__r.Name, Cohort__r.Start_Date__c, Cohort__r.Completion_Date__c
                    FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 10]) {
                String name = pe.Cohort__r == null ? 'a cohort' : pe.Cohort__r.Name;
                events.add(new Entry(atTime(pe.CreatedDate), 'class', 'Placed in ' + name, pe.Status__c, null).cohort(pe.Cohort__c));
                if (pe.Cohort__r != null && pe.Cohort__r.Start_Date__c != null) {
                    Entry s = new Entry(atDay(pe.Cohort__r.Start_Date__c), 'class', 'Class starts', name, null).cohort(pe.Cohort__c);
                    s.upcoming = pe.Cohort__r.Start_Date__c > today;
                    events.add(s);
                }
                if (pe.Cohort__r != null && pe.Cohort__r.Completion_Date__c != null) {
                    Entry f = new Entry(atDay(pe.Cohort__r.Completion_Date__c), 'class', 'Class ends', name, null).cohort(pe.Cohort__c);
                    f.upcoming = pe.Cohort__r.Completion_Date__c > today;
                    events.add(f);
                }
            }
        } catch (Exception e) { hidden.add('class'); }
        try {
            for (Program_Enrollment__c pe : [SELECT Certificate_Sent_On__c, Binder_Mailed_On__c FROM Program_Enrollment__c
                    WHERE Contact__c = :cid AND (Certificate_Sent_On__c != null OR Binder_Mailed_On__c != null) WITH USER_MODE LIMIT 10]) {
                if (pe.Certificate_Sent_On__c != null) events.add(new Entry(atTime(pe.Certificate_Sent_On__c), 'class', 'Certificate sent', null, null));
                if (pe.Binder_Mailed_On__c != null) events.add(new Entry(atDay(pe.Binder_Mailed_On__c), 'class', 'Printed binder mailed', null, null));
            }
        } catch (Exception e) { hidden.add('certificate'); }

        // Service dog: the application, the current stage, matches with a dog.
        try {
            String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
            for (WCF_Program__c p : [SELECT Id, Name, CreatedDate, Service_Dog_Stage__c, Application_Submitted_Date__c, Signature_Date__c
                    FROM WCF_Program__c WHERE Contact__c = :cid AND Program_Type__c INCLUDES (:dogType) WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 5]) {
                String st = String.isBlank(p.Service_Dog_Stage__c) ? 'Application on file' : p.Service_Dog_Stage__c;
                current.add(fact('Service dog', st));
                events.add(new Entry(atTime(p.CreatedDate), 'dog', 'Service dog application started', p.Name, null).opens('application', p.Id));
                if (st != 'Registration Started') events.add(new Entry(atTime(WCF_ServiceDogReport.submitted(p)), 'dog', 'Service dog application submitted', p.Name, null).opens('application', p.Id));
            }
        } catch (Exception e) { hidden.add('dog'); }
        try {
            for (Placement__c p : [SELECT Placement_Date__c, Placement_Status__c, CreatedDate, Dog__c, Dog__r.Name FROM Placement__c
                    WHERE Recipient__c = :cid WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 10])
                events.add(new Entry(p.Placement_Date__c != null ? atDay(p.Placement_Date__c) : atTime(p.CreatedDate), 'dog',
                    'Matched with ' + (p.Dog__r == null || String.isBlank(p.Dog__r.Name) ? 'a dog' : p.Dog__r.Name), p.Placement_Status__c, null).opens('dog', p.Dog__c));
        } catch (Exception e) { hidden.add('placements'); }
        // One-on-one sessions, for whoever runs them: that there is one and where it stands. Never the ask, the notes or the link.
        if (WCF_AppTrainingSessions.allowed()) {
            try {
                for (WCF_Training_Session__c s : [SELECT Id, Status__c, Starts_At__c, CreatedDate, Dog__r.Name FROM WCF_Training_Session__c
                        WHERE Handler__c = :cid AND Status__c != :WCF_AppTrainingSessions.CANCELLED WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 20]) {
                    Boolean asked = s.Starts_At__c == null;
                    Entry ev = new Entry(atTime(asked ? s.CreatedDate : s.Starts_At__c), 'dog', asked ? 'Asked for a one-on-one session' : 'One-on-one session',
                        s.Dog__r == null ? null : s.Dog__r.Name, null).opens('session', s.Id);
                    ev.upcoming = s.Status__c == WCF_AppTrainingSessions.SCHEDULED && !asked && s.Starts_At__c > System.now();
                    events.add(ev);
                }
            } catch (Exception e) { hidden.add('sessions'); }
        }
        // Removed from a program, or reinstated: the program and outcome only (the reason and note stay in Salesforce).
        try {
            for (WCF_Program_Removal__c r : [SELECT Program__c, Outcome__c, Removed_On__c, Reinstated_On__c FROM WCF_Program_Removal__c
                    WHERE Contact__c = :cid WITH USER_MODE ORDER BY Removed_On__c DESC NULLS LAST LIMIT 10]) {
                String prog = String.isBlank(r.Program__c) ? 'a program' : r.Program__c;
                if (r.Removed_On__c != null) events.add(new Entry(atTime(r.Removed_On__c), 'form', 'Removed from ' + prog, r.Outcome__c, null));
                if (r.Reinstated_On__c != null) events.add(new Entry(atTime(r.Reinstated_On__c), 'form', 'Reinstated in ' + prog, null, null));
            }
        } catch (Exception e) { hidden.add('removals'); }

        // Follow-ups: when each opened, and every line of its log (who and what). Flags only for responders.
        try {
            for (WCF_Outreach__c o : [SELECT Name, Reason__c, Opened_On__c, Log__c, Contact__c FROM WCF_Outreach__c
                    WHERE Contact__c = :cid WITH USER_MODE ORDER BY Opened_On__c DESC LIMIT 50]) {
                if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) continue;
                Entry opened = new Entry(atTime(o.Opened_On__c), 'outreach', 'Follow-up opened: ' + o.Reason__c, o.Name, null);
                events.add(opened);
                if (String.isBlank(o.Log__c)) continue;
                String first = 'Opened: ' + o.Reason__c;
                for (String line : o.Log__c.split('\n')) {
                    Entry ev = logEvent(line, o.Reason__c);
                    if (ev == null) continue;
                    if (ev.title.startsWith(first)) {   // the log's own opening line: one entry, not two, with why it opened
                        String why = ev.title.removeStart(first).trim().removeStart('(').removeEnd(')');
                        if (why != '') opened.detail = o.Name + ': ' + why;
                    } else events.add(ev);
                }
            }
        } catch (Exception e) { hidden.add('outreach'); }

        // Emails sent to the person, and service dog stage moves made in the app (with the reason given). An email's subject can
        // name another track's program, so someone on a track sees the moves alone.
        Boolean onTrack = WCF_AppTracks.mine() != null;
        if (onTrack) hidden.add('emails');
        try {
            for (Task t : [SELECT Subject, TaskSubtype, CreatedDate, Description, CreatedBy.Name FROM Task WHERE WhoId = :cid
                    WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 100]) {
                String subj = t.Subject == null ? '' : t.Subject;
                if (t.TaskSubtype == 'Email') {
                    if (onTrack || internal(subj)) continue;
                    events.add(new Entry(atTime(t.CreatedDate), 'email', 'Email sent: ' + subj.removeStart('Email: ').left(200), null, null));
                } else if (subj.startsWith(STAGE_TASK)) {
                    events.add(new Entry(atTime(t.CreatedDate), 'dog', subj.left(200), t.Description == null ? null : t.Description.left(600),
                        t.CreatedBy == null ? null : t.CreatedBy.Name));
                }
            }
        } catch (Exception e) { if (!onTrack) hidden.add('emails'); }

        // Events, volunteer hours and gifts (WCF_PersonActivity): each only for staff who can read that part.
        try { WCF_PersonActivity.events(cid, events); } catch (Exception e) { hidden.add('events'); }
        try { WCF_PersonActivity.hours(cid, events, current); } catch (Exception e) { hidden.add('hours'); }
        try { WCF_PersonActivity.gifts(cid, events, current); } catch (Exception e) { hidden.add('gifts'); }

        List<Entry> dated = new List<Entry>();
        for (Entry ev : events) if (ev.at != null) dated.add(ev);
        dated.sort();
        List<Object> out = new List<Object>();
        for (Entry ev : dated) { if (out.size() >= MAX_EVENTS) break; out.add(ev.toMap()); }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => day(today), 'person' => new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name },
            'current' => current, 'events' => out, 'hidden' => hidden
        };
    }

    /** "2026-12-21 3:04 PM EST | Sam Staff | Contacted: left a message" (WCF_Outreach.stamp) as an event. Null if not that shape. */
    @TestVisible static Entry logEvent(String line, String reason) {
        if (String.isBlank(line)) return null;
        List<String> parts = line.split(' \\| ', 3);
        if (parts.size() < 3) return null;
        Matcher m = Pattern.compile('^(\\d{4}-\\d{2}-\\d{2}) (\\d{1,2}):(\\d{2}) ([AP]M).*$').matcher(parts[0].trim());
        if (!m.matches()) return null;
        Integer h = Integer.valueOf(m.group(2));
        if (h < 1 || h > 12) return null;
        if (m.group(4) == 'PM' && h != 12) h += 12;
        if (m.group(4) == 'AM' && h == 12) h = 0;
        String at = m.group(1) + 'T' + (h < 10 ? '0' : '') + h + ':' + m.group(3);
        return new Entry(at, 'outreach', parts[2].trim().left(500), reason, parts[1].trim().left(80));
    }

    static Boolean internal(String subject) {
        for (String s : INTERNAL_SUBJECTS) if (subject.containsIgnoreCase(s)) return true;
        return false;
    }

    static Map<String, Object> fact(String label, String value) { return new Map<String, Object>{ 'label' => label, 'value' => value }; }

    /** One thing that happened (or is due). at = Eastern local time "yyyy-MM-ddTHH:mm", or a day "yyyy-MM-dd". Newest first. */
    public class Entry implements Comparable {
        public String at; public String kind; public String title; public String detail; public String who;
        public Boolean upcoming = false; public Id cohortId;
        /** The app's own page this line is about ('dog', 'application', 'session' or 'event') and its record. The app offers it only to staff who have that page. */
        public String page; public Id pageId;
        public Entry(String at, String kind, String title, String detail, String who) {
            this.at = at; this.kind = kind; this.title = title; this.detail = detail; this.who = who;
        }
        public Entry cohort(Id c) { this.cohortId = c; return this; }
        public Entry opens(String p, Id record) { if (record != null) { this.page = p; this.pageId = record; } return this; }
        public Integer compareTo(Object other) {
            // Case-sensitive, character by character: "2026-12-21" (a day) sorts just before that day's times.
            Integer d = at.compareTo(((Entry) other).at);
            return d == 0 ? 0 : (d > 0 ? -1 : 1);
        }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{ 'at' => at, 'kind' => kind, 'title' => title, 'detail' => detail, 'by' => who, 'upcoming' => upcoming, 'cohortId' => cohortId,
                'page' => page, 'pageId' => pageId };
        }
    }

    // =========================== service dog stage moves ===========================

    public static Boolean canMove() {
        return Schema.sObjectType.WCF_Program__c.isUpdateable() && Schema.sObjectType.WCF_Program__c.fields.Service_Dog_Stage__c.isUpdateable()
            && Schema.sObjectType.Task.isCreateable();
    }

    public static Map<String, Object> stageRules() {
        return new Map<String, Object>{ 'canMove' => canMove(), 'from' => MOVE_FROM, 'to' => MOVE_TO };
    }

    static void moveStage(Map<String, Object> body) {
        Id pid = toId(body.get('id') instanceof String ? (String) body.get('id') : null, WCF_Program__c.SObjectType);
        String stage = body.get('stage') instanceof String ? (String) body.get('stage') : null;
        String reason = body.get('reason') instanceof String ? ((String) body.get('reason')).replaceAll('[\\x00-\\x1F\\x7F]', ' ').normalizeSpace() : '';
        String why = body.get('why') instanceof String ? (String) body.get('why') : null;
        if (pid == null || !MOVE_TO.contains(stage) || (stage == CLOSED) != CLOSE_WHY.containsKey(why) || (stage != CLOSED && body.containsKey('why')) || reason.length() < 3 || reason.length() > 500) { send(400, err('bad_request')); return; }
        if (!canMove()) { send(403, err('forbidden')); return; }
        List<WCF_Program__c> ps = Database.query('SELECT Id, Name, Contact__c, Program_Type__c, Service_Dog_Stage__c FROM WCF_Program__c WHERE Id = :pid LIMIT 1',
            AccessLevel.USER_MODE);
        if (ps.isEmpty()) { send(404, err('not_found')); return; }
        WCF_Program__c p = ps[0];
        if (!WCF_ServiceDogPipeline.isDog(p) || p.Contact__c == null) { send(400, err('bad_request')); return; }
        if (WCF_AppSafety.isOwn(p.Contact__c)) { send(403, err('own_record')); return; }
        String fromStage = p.Service_Dog_Stage__c;
        if (fromStage == stage && MOVE_FROM.contains(stage)) { send(200, WCF_AppViews.k9()); return; }
        // Someone else moved it meanwhile, or this step doesn't fit where it is: the page reloads and shows where it is now.
        if (!movesFrom(fromStage).contains(stage)) { send(409, err('bad_state')); return; }
        List<UserRecordAccess> acc = [SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = :UserInfo.getUserId() AND RecordId = :pid];
        if (acc.isEmpty() || !acc[0].HasEditAccess) { send(403, err('forbidden')); return; }
        StageHelp help = new StageHelp();
        // Taken out of the program in Salesforce: that is undone there, with its own note, or the record would say both.
        if (fromStage == CLOSED && help.removed(p)) { send(409, err('removed')); return; }
        if (stage == SENT && help.wouldEmail(p.Contact__c)) { send(409, err('would_email')); return; }
        if (stage == CLOSED) reason = CLOSE_WHY.get(why) + ': ' + reason;
        Savepoint sp = Database.setSavepoint();
        // The same quiet WCF_ProgramRemoval uses for its own changes: no "We received your application" email, no new follow-up, and a closed one can open again.
        Boolean was = WCF_ProgramRemoval.applying;
        WCF_ProgramRemoval.applying = true;
        try {
            Database.update(new WCF_Program__c(Id = pid, Service_Dog_Stage__c = stage), AccessLevel.USER_MODE);
            if (stage == CLOSED) help.closeFollowUps(p);
            Database.insert(new Task(WhoId = p.Contact__c, OwnerId = UserInfo.getUserId(), Status = 'Completed', Priority = 'Normal',
                ActivityDate = WCF_AppApi.todayEt(), Subject = (STAGE_TASK + ': ' + fromStage + ' to ' + stage + ' (' + p.Name + ')').left(255),
                Description = reason), AccessLevel.USER_MODE);
        } catch (Exception e) {
            Database.rollback(sp);
            throw e;
        } finally { WCF_ProgramRemoval.applying = was; }
        send(200, WCF_AppViews.k9());
    }

    /** What a stage move has to know or settle whatever the person moving it can open. moveStage has checked they may change this application. */
    without sharing class StageHelp {
        Boolean removed(WCF_Program__c p) {
            return [SELECT COUNT() FROM WCF_Program_Removal__c WHERE Contact__c = :p.Contact__c AND Program__c = :WCF_ProgramRemoval.DOG AND Is_Active__c = true
                AND (WCF_Program__c = null OR WCF_Program__c = :p.Id)] > 0;
        }
        /**
         * Reaching "Application Submitted" starts Resiliency for someone who never was in it, with an email (WCF_ServiceDogResiliencyBridge, which
         * isn't in this repository). Nobody is emailed from here, so that one step is refused for them. Stricter than the bridge, never looser.
         */
        Boolean wouldEmail(Id cid) {
            Contact c = [SELECT Interest_Status__c FROM Contact WHERE Id = :cid];
            return String.isBlank(c.Interest_Status__c) || c.Interest_Status__c == 'Unresponsive';
        }
        /**
         * Their service dog follow-ups close with it, so nobody is asked to call them and the emails to people WCF couldn't reach stop.
         * Not while another application of theirs is open. Every other follow-up, high-risk above all, stays as it is.
         */
        void closeFollowUps(WCF_Program__c p) {
            for (WCF_Program__c x : [SELECT Service_Dog_Stage__c FROM WCF_Program__c WHERE Contact__c = :p.Contact__c AND Is_Service_Dog_Program__c = true AND Id != :p.Id])
                if (!WCF_ServiceDogReport.CLOSED_STAGES.contains(x.Service_Dog_Stage__c)) return;
            Id cid = p.Contact__c;
            String dog = WCF_Outreach.REASON_SERVICE_DOG;
            List<WCF_Outreach__c> ups = Database.query('SELECT Id, Log__c FROM WCF_Outreach__c WHERE Contact__c = :cid AND Reason__c = :dog AND '
                + WCF_OutreachRetry.WORK_WHERE + ' FOR UPDATE');
            for (WCF_Outreach__c o : ups) {
                o.Status__c = WCF_ProgramRemoval.OUT_CLOSED;
                o.Last_Update_On__c = System.now();
                o.Last_Update_By__c = UserInfo.getName().left(80);
                o.Log__c = WCF_AppApi.withLine(o.Log__c, WCF_Outreach.stamp(System.now()) + ' | ' + UserInfo.getName().left(80) + ' | Closed with their application, ' + p.Name);
            }
            update ups;
        }
    }

    // =========================== binder address (for the USPS check) ===========================

    static void address(Id eid) {
        List<Program_Enrollment__c> rows = Database.query('SELECT Id, Binder_Status__c, Contact__c, Contact__r.MailingStreet, Contact__r.MailingCity, '
            + 'Contact__r.MailingState, Contact__r.MailingPostalCode FROM Program_Enrollment__c WHERE Id = :eid LIMIT 1', AccessLevel.USER_MODE);
        if (rows.isEmpty()) { send(404, err('not_found')); return; }
        Program_Enrollment__c e = rows[0];
        if (WCF_AppSafety.isOwn(e.Contact__c)) { send(403, err('own_record')); return; }
        if (e.Binder_Status__c != READY || e.Contact__r == null) { send(409, err('bad_state')); return; }
        List<String> lines = new List<String>();
        if (String.isNotBlank(e.Contact__r.MailingStreet))
            for (String l : e.Contact__r.MailingStreet.split('\\r?\\n')) if (String.isNotBlank(l)) lines.add(l.trim());
        send(200, new Map<String, Object>{
            'enrollmentId' => e.Id,
            'street' => lines.isEmpty() ? '' : lines.remove(0),
            'street2' => String.join(lines, ' '),
            'city' => e.Contact__r.MailingCity == null ? '' : e.Contact__r.MailingCity.trim(),
            'state' => e.Contact__r.MailingState == null ? '' : e.Contact__r.MailingState.trim(),
            'postal' => e.Contact__r.MailingPostalCode == null ? '' : e.Contact__r.MailingPostalCode.trim()
        });
    }

    // =========================== plumbing ===========================

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/tools/').removeEnd('/').toLowerCase();
    }
    @TestVisible static DateTime parseIso(String s) {
        if (String.isBlank(s) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z', s)) return null;
        try { return (DateTime) JSON.deserialize('"' + s + '"', DateTime.class); } catch (Exception e) { return null; }
    }
    public static String atTime(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd\'T\'HH:mm', 'America/New_York'); }
    public static String atDay(Date d) { return d == null ? null : String.valueOf(d); }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    /** A record Id of the given object, or null. (Like WCF_AppApi's, which is private to it.) */
    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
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
