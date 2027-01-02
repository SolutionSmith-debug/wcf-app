/**
 * WCF_AppViews: the section pages of the WCF web app (People, Resiliency, Service Dog,
 * Systems & Governance), called through WCF_AppApi AS THE SIGNED-IN STAFF USER.
 *
 * "with sharing" + USER_MODE queries: each person sees only what Salesforce lets them see. Each
 * block is read on its own; a block the user can't read comes back as { "available": false }
 * instead of failing the whole page (e.g. a service-dog-only user opening Resiliency).
 *
 * Same data as the daily and weekly staff emails (WCF_ProgramReport, WCF_ServiceDogReport,
 * WCF_FormErrors), in the same order, with the same rule: names, contact details, status and
 * dates only. Never assessment scores, answers, outreach notes or concern flags.
 */
public with sharing class WCF_AppViews {
    public static final Integer MAX_ROWS = 300;
    public static final Integer RECENT_DAYS = 14;
    public static final Set<String> CHECKIN_OPEN = new Set<String>{ 'Invited', 'Reminded', 'Lapsed' };
    /** Enrollments that hold a seat. "Interested" only asked, and "Withdrawn" left: every page that counts a class uses these. */
    public static final Set<String> IN_CLASS = new Set<String>{ 'Enrolled', 'Active', 'Completed' };
    /** People no longer looking for a place: never listed as new interest or a new intake (as in the daily summary). */
    public static final Set<String> NOT_LOOKING = new Set<String>{ 'Declined', 'Disqualified', 'Removed' };

    // ── People ──────────────────────────────────────────────────────

    public static Map<String, Object> intake() {
        Date today = WCF_AppApi.todayEt();
        Date since = today.addDays(-RECENT_DAYS);
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'recentDays' => RECENT_DAYS };

        try {
            List<Object> rows = new List<Object>();
            for (Contact c : [SELECT Id, Name, Interest_Status__c, Interest_Date__c FROM Contact
                    WHERE Interest_Date__c >= :since AND Interest_Status__c != null AND Interest_Status__c NOT IN :NOT_LOOKING
                    WITH USER_MODE ORDER BY Interest_Date__c DESC LIMIT :MAX_ROWS])
                rows.add(personRow(c.Id, c.Name, c.Interest_Date__c, today, c.Interest_Status__c));
            out.put('newInterest', block(rows));
        } catch (Exception e) { out.put('newInterest', unavailable()); }

        try {
            List<Contact> invited = [SELECT Id, Name, FirstName, LastName, Interest_Date__c FROM Contact
                WHERE Interest_Status__c = 'Intake Invited' WITH USER_MODE ORDER BY Interest_Date__c ASC NULLS LAST LIMIT :MAX_ROWS];
            Set<Id> dup = possibleDuplicates(invited);
            List<Object> rows = new List<Object>();
            for (Contact c : invited) {
                Map<String, Object> r = personRow(c.Id, c.Name, c.Interest_Date__c, today, 'Intake Invited');
                r.put('possibleDuplicate', dup.contains(c.Id));
                rows.add(r);
            }
            out.put('invited', block(rows));
        } catch (Exception e) { out.put('invited', unavailable()); }

        // Everyone at one step, longest wait first. "Interested" and "Assessed" are people between two steps: nothing else lists them.
        for (List<String> step : new List<List<String>>{ new List<String>{ 'interested', 'Interested' }, new List<String>{ 'assessed', 'Assessed' }, new List<String>{ 'awaitingCohort', 'Awaiting Cohort' } }) {
            String status = step[1];
            try {
                List<Object> rows = new List<Object>();
                for (Contact c : [SELECT Id, Name, Interest_Date__c FROM Contact WHERE Interest_Status__c = :status
                        WITH USER_MODE ORDER BY Interest_Date__c ASC NULLS LAST LIMIT :MAX_ROWS])
                    rows.add(personRow(c.Id, c.Name, c.Interest_Date__c, today, status));
                out.put(step[0], block(rows));
            } catch (Exception e) { out.put(step[0], unavailable()); }
        }

        try {
            DateTime sinceDt = WCF_AppReports.midnightEt(since);
            List<Object> rows = new List<Object>();
            for (Assessment_Result__c a : [SELECT Contact__c, Contact__r.Name, CreatedDate FROM Assessment_Result__c
                    WHERE Assessment_Wave__c = 'Baseline' AND CreatedDate >= :sinceDt AND Contact__c != null
                    AND Contact__r.Interest_Status__c NOT IN :NOT_LOOKING
                    WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :MAX_ROWS])
                rows.add(personRow(a.Contact__c, a.Contact__r.Name, WCF_AppReports.dayEt(a.CreatedDate), today, 'Intake completed'));
            out.put('newIntake', block(rows));
        } catch (Exception e) { out.put('newIntake', unavailable()); }

        return out;
    }

    /** Intake Invited people whose first + last name match someone who did the intake under another record. */
    public static Set<Id> possibleDuplicates(List<Contact> invited) {
        Set<String> lastNames = new Set<String>();
        Set<Id> ids = new Set<Id>();
        for (Contact c : invited) { ids.add(c.Id); if (c.LastName != null) lastNames.add(c.LastName); }
        Set<String> doneElsewhere = new Set<String>();
        for (Assessment_Result__c a : [SELECT Contact__r.FirstName, Contact__r.LastName FROM Assessment_Result__c
                WHERE Assessment_Wave__c = 'Baseline' AND Contact__r.LastName IN :lastNames AND Contact__c NOT IN :ids
                WITH USER_MODE LIMIT 2000])
            doneElsewhere.add(nameKey(a.Contact__r.FirstName, a.Contact__r.LastName));
        Set<Id> out = new Set<Id>();
        for (Contact c : invited) if (doneElsewhere.contains(nameKey(c.FirstName, c.LastName))) out.add(c.Id);
        return out;
    }

    static final Integer FOUND_MAX = 25;

    /**
     * Search as you type over the Contacts the user can see: names from the 1st letter, email and phone from the 2nd (Seth, Dec 23 2026).
     * Best first: names that start with the text, last names that do, any other part of a name, then email or phone. "by" says which it
     * was, and "phone" is the number that matched. Salesforce's index finds the start of a part (Okafor, tom.okafor@, an area code, the
     * last four digits), never the middle of one. Null when there is no letter or number to look for.
     */
    public static Map<String, Object> search(String q) {
        String term = q == null ? '' : q.trim().normalizeSpace();
        // Only letters, digits, spaces, @ and . reach the index: its operators and quotes become spaces.
        String safe = term.replaceAll('[^\\p{L}\\p{N}@. ]', ' ').normalizeSpace();
        if (term.length() > 80 || !Pattern.matches('.*[\\p{L}\\p{N}].*', safe)) return null;
        String digits = term.replaceAll('[^0-9]', '');
        Boolean isPhone = Pattern.matches('[0-9 ()+./-]+', term);
        // The country's 1, also before the number is finished. No area code starts with 1; the last four digits can.
        if (isPhone && (term.startsWith('+') || digits.length() > 4)) digits = digits.removeStart('1');
        // Where someone stands with the Resiliency Program is shown only to staff who may read it; search works without.
        Boolean interest = Schema.SObjectType.Contact.fields.Interest_Status__c.isAccessible();
        String pick = 'SELECT Id, Name, Email, Phone, MobilePhone, MailingCity, MailingState' + WCF_AppApi.homePhone('') + (interest ? ', Interest_Status__c' : '') + ' FROM Contact WHERE ';

        Map<Id, Contact> found = new Map<Id, Contact>();
        List<Object> rows = new List<Object>();
        String starts = startsWith(term);
        if (!isPhone) {
            add(rows, found, Database.query(pick + 'Name LIKE :starts ORDER BY FirstName, LastName, Id LIMIT :FOUND_MAX', AccessLevel.USER_MODE), 'name', null, interest);
            if (rows.size() < FOUND_MAX)
                add(rows, found, Database.query(pick + 'LastName LIKE :starts ORDER BY LastName, FirstName, Id LIMIT :FOUND_MAX', AccessLevel.USER_MODE), 'name', null, interest);
        }
        if (safe.length() >= 2 && (!isPhone || digits.length() >= 2)) {
            String words = safe.replace(' ', '* ') + '*', phone = digits + '*';
            for (String kind : isPhone ? new List<String>{ 'phone', 'email' } : new List<String>{ 'name', 'email' }) {
                if (rows.size() >= FOUND_MAX) break;
                List<List<SObject>> hits;
                try {
                    if (kind == 'phone') hits = [FIND :phone IN PHONE FIELDS RETURNING Contact(Id ORDER BY LastName, FirstName LIMIT 50) WITH USER_MODE];
                    else if (kind == 'email') hits = [FIND :words IN EMAIL FIELDS RETURNING Contact(Id ORDER BY LastName, FirstName LIMIT 50) WITH USER_MODE];
                    else hits = [FIND :words IN NAME FIELDS RETURNING Contact(Id ORDER BY LastName, FirstName LIMIT 50) WITH USER_MODE];
                } catch (System.SearchException e) { continue; }   // too little for the index to look for ("j. s")
                Set<Id> ids = new Set<Id>();
                for (SObject h : hits[0]) if (!found.containsKey(h.Id)) ids.add(h.Id);
                if (!ids.isEmpty()) add(rows, found, Database.query(pick + 'Id IN :ids ORDER BY LastName, FirstName, Id LIMIT :FOUND_MAX', AccessLevel.USER_MODE),
                    kind, digits, interest);
            }
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'query' => term, 'people' => rows };
    }

    /** The text as the start of a name, for LIKE: its own wildcards are taken literally. */
    public static String startsWith(String term) {
        return term.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%';
    }

    static void add(List<Object> rows, Map<Id, Contact> found, List<Contact> cs, String kind, String digits, Boolean interest) {
        for (Contact c : cs) {
            if (rows.size() >= FOUND_MAX) return;
            if (found.containsKey(c.Id)) continue;
            found.put(c.Id, c);
            String phone = null;
            if (kind == 'phone') for (String p : new List<String>{ c.MobilePhone, c.Phone, c.isSet('HomePhone') ? c.HomePhone : null })
                if (phone == null && p != null && p.replaceAll('[^0-9]', '').contains(digits)) phone = p;
            rows.add(new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'email' => c.Email,
                'place' => String.join(new List<String>{ c.MailingCity, c.MailingState }, ', ').removeStart(', ').removeEnd(', '),
                'status' => interest ? c.Interest_Status__c : null, 'by' => kind, 'phone' => phone
            });
        }
    }

    // ── Resiliency ───────────────────────────────────────────────────────────

    public static Map<String, Object> resiliency() {
        Date today = WCF_AppApi.todayEt();
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        List<Cohort__c> cohorts;
        try {
            cohorts = [SELECT Id, Name, Status__c, Cohort_Type__c, Start_Date__c, Completion_Date__c, Capacity__c
                FROM Cohort__c WHERE (NOT Name LIKE 'ZZTEST%') WITH USER_MODE ORDER BY Start_Date__c DESC NULLS LAST LIMIT 50];
        } catch (Exception e) {
            out.put('available', false);
            return out;
        }
        out.put('available', true);
        Map<Id, Map<String, Object>> byId = new Map<Id, Map<String, Object>>();
        List<Object> cohortList = new List<Object>();
        for (Cohort__c c : cohorts) {
            Map<String, Object> m = new Map<String, Object>{
                'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'type' => c.Cohort_Type__c,
                'start' => ymd(c.Start_Date__c), 'end' => ymd(c.Completion_Date__c),
                'capacity' => c.Capacity__c == null ? null : (Object) c.Capacity__c.intValue(),
                'finished' => c.Status__c == 'Completed',
                'people' => new List<Object>(), 'checkins' => new List<Object>(), 'risk' => new List<Object>(),
                'ratings' => new List<Object>(), 'enrolled' => 0, 'closedRisk' => 0, 'lapsed' => 0
            };
            byId.put(c.Id, m);
            cohortList.add(m);
        }
        Set<Id> cohortIds = byId.keySet();
        Map<Id, Id> cohortByContact = new Map<Id, Id>();
        Map<Id, Map<String, Object>> rosterRow = new Map<Id, Map<String, Object>>();
        try {
            for (Program_Enrollment__c pe : [SELECT Id, Contact__c, Contact__r.Name, Status__c, Cohort__c FROM Program_Enrollment__c
                    WHERE Cohort__c IN :cohortIds AND Status__c IN :IN_CLASS WITH USER_MODE
                    ORDER BY Cohort__r.Start_Date__c ASC NULLS FIRST, Contact__r.LastName LIMIT 2000]) {
                Map<String, Object> m = byId.get(pe.Cohort__c);
                Map<String, Object> row = new Map<String, Object>{ 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name, 'status' => pe.Status__c };
                ((List<Object>) m.get('people')).add(row);
                rosterRow.put(pe.Id, row);
                m.put('enrolled', (Integer) m.get('enrolled') + 1);
                cohortByContact.put(pe.Contact__c, pe.Cohort__c);   // oldest class first, so someone in two is under the latest
            }
            out.put('rosters', true);
        } catch (Exception e) { out.put('rosters', false); }
        // Who has said Zoom's test meeting worked for them (the member's "Test your Zoom" step). Its own query, so a
        // user without that field still gets the roster.
        try {
            if (!rosterRow.isEmpty()) {
                Set<Id> rows = rosterRow.keySet();
                for (Program_Enrollment__c pe : [SELECT Id, Zoom_Tested_On__c FROM Program_Enrollment__c
                        WHERE Id IN :rows AND Zoom_Tested_On__c != null WITH USER_MODE LIMIT 2000])
                    rosterRow.get(pe.Id).put('zoomTestedOn', ymd(pe.Zoom_Tested_On__c));
            }
            out.put('zoomTests', true);
        } catch (Exception e) { out.put('zoomTests', false); }
        try {
            for (Wave_Schedule__c w : [SELECT Wave__c, Status__c, Due_Date__c, Source_Cohort__c, Participant__c, Participant__r.Name
                    FROM Wave_Schedule__c WHERE Source_Cohort__c IN :cohortIds AND Status__c IN :CHECKIN_OPEN
                    WITH USER_MODE ORDER BY Due_Date__c, Participant__r.LastName LIMIT 2000]) {
                Map<String, Object> m = byId.get(w.Source_Cohort__c);
                ((List<Object>) m.get('checkins')).add(new Map<String, Object>{
                    'personId' => w.Participant__c, 'name' => w.Participant__r.Name, 'wave' => w.Wave__c,
                    'status' => w.Status__c, 'due' => ymd(w.Due_Date__c),
                    'overdue' => w.Status__c == 'Lapsed' || (w.Due_Date__c != null && w.Due_Date__c < today)
                });
                if (w.Status__c == 'Lapsed') m.put('lapsed', (Integer) m.get('lapsed') + 1);
            }
            out.put('checkins', true);
        } catch (Exception e) { out.put('checkins', false); }
        List<Object> riskNoCohort = new List<Object>();
        try {
            // Only staff with a response duty see high-risk follow-ups (WCF_AppSafety); nobody sees their own.
            if (!WCF_AppSafety.canSeeFlags()) throw new WCF_AppSafety.NotAllowedException();
            String risk = WCF_Outreach.REASON_RISK;
            for (WCF_Outreach__c o : Database.query('SELECT Id, Name, Status__c, Opened_On__c, Contact__c, Contact__r.Name, Assigned_To__r.Name '
                    + 'FROM WCF_Outreach__c WHERE Reason__c = :risk AND ' + WCF_OutreachRetry.WORK_WHERE + ' ORDER BY Opened_On__c LIMIT 500',
                    AccessLevel.USER_MODE)) {
                if (WCF_AppSafety.isOwn(o.Contact__c)) continue;
                Map<String, Object> r = new Map<String, Object>{
                    'outreachId' => o.Id, 'ref' => o.Name, 'personId' => o.Contact__c,
                    'name' => o.Contact__r == null ? 'Unknown person' : o.Contact__r.Name, 'status' => o.Status__c,
                    'openedOn' => WCF_AppApi.iso(o.Opened_On__c), 'owner' => o.Assigned_To__r == null ? null : o.Assigned_To__r.Name
                };
                Id cid = cohortByContact.get(o.Contact__c);
                if (cid == null) riskNoCohort.add(r); else ((List<Object>) byId.get(cid).get('risk')).add(r);
            }
            Set<String> closed = new Set<String>{ WCF_Outreach.COMPLETE, WCF_Outreach.UNREACHABLE };
            Set<Id> contacts = cohortByContact.keySet();
            for (AggregateResult ar : [SELECT Contact__c c FROM WCF_Outreach__c WHERE Reason__c = :risk AND Status__c IN :closed AND Retry_State__c = null
                    AND Contact__c IN :contacts WITH USER_MODE GROUP BY Contact__c]) {
                if (WCF_AppSafety.isOwn((Id) ar.get('c'))) continue;
                Id cid = cohortByContact.get((Id) ar.get('c'));
                if (cid != null) byId.get(cid).put('closedRisk', (Integer) byId.get(cid).get('closedRisk') + 1);
            }
            out.put('riskAvailable', true);
        } catch (Exception e) { out.put('riskAvailable', false); }
        // Session ratings from the app (Session Feedback, anonymous): average and count per week. Who rated is never read.
        try {
            Map<Id, Map<Integer, Object>> rated = new Map<Id, Map<Integer, Object>>();
            for (AggregateResult ar : [SELECT Cohort__c c, Week__c w, AVG(Overall_Rating__c) a, COUNT(Id) n FROM Session_Feedback__c
                    WHERE Cohort__c IN :cohortIds AND Overall_Rating__c != null WITH USER_MODE GROUP BY Cohort__c, Week__c LIMIT 500]) {
                Integer wk = weekOf((String) ar.get('w'));
                if (wk == null || ar.get('a') == null) continue;
                Id cid = (Id) ar.get('c');
                if (!rated.containsKey(cid)) rated.put(cid, new Map<Integer, Object>());
                rated.get(cid).put(wk, new Map<String, Object>{
                    'week' => wk, 'average' => ((Decimal) ar.get('a')).setScale(1, RoundingMode.HALF_UP), 'count' => (Integer) ar.get('n') });
            }
            for (Id cid : rated.keySet()) {
                List<Object> rows = (List<Object>) byId.get(cid).get('ratings');
                for (Integer wk = 1; wk <= 12; wk++) if (rated.get(cid).containsKey(wk)) rows.add(rated.get(cid).get(wk));
            }
            out.put('ratingsAvailable', true);
        } catch (Exception e) { out.put('ratingsAvailable', false); }
        out.put('cohorts', cohortList);
        out.put('riskNoCohort', riskNoCohort);
        return out;
    }

    // ── Service Dog ──────────────────────────────────────────────────────────

    public static Map<String, Object> k9() {
        Date today = WCF_AppApi.todayEt();
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso() };
        String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
        List<WCF_Program__c> apps;
        try {
            apps = [SELECT Id, Name, CreatedDate, Contact__c, Contact__r.Name, Service_Dog_Stage__c, Signature_Date__c,
                    Application_Submitted_Date__c, Application_Fee_Paid__c, Fee_Waived__c
                FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 1000];
        } catch (Exception e) {
            out.put('available', false);
            return out;
        }
        out.put('available', true);
        Map<Id, WCF_Outreach__c> latest = new Map<Id, WCF_Outreach__c>();
        try {
            String reason = WCF_Outreach.REASON_SERVICE_DOG;
            for (WCF_Outreach__c o : [SELECT Id, Contact__c, Status__c, Last_Update_On__c, Assigned_To__r.Name FROM WCF_Outreach__c
                    WHERE Reason__c = :reason WITH USER_MODE ORDER BY Opened_On__c ASC LIMIT 2000])
                latest.put(o.Contact__c, o); // ascending, so the newest wins
            out.put('outreachAvailable', true);
        } catch (Exception e) { out.put('outreachAvailable', false); }

        // How far contacting each applicant's references has got. Left out when this user can't see it.
        Map<Id, Map<String, Object>> refs;
        try {
            Map<Id, Map<String, Object>> counts = new Map<Id, Map<String, Object>>();
            for (AggregateResult r : [SELECT WCF_Program__c pid, Contact_Status__c st, COUNT(Id) n FROM WCF_Reference__c
                    WHERE WCF_Program__c IN :apps WITH USER_MODE GROUP BY WCF_Program__c, Contact_Status__c]) {
                Id pid = (Id) r.get('pid');
                String st = (String) r.get('st');
                Integer n = (Integer) r.get('n');
                if (!counts.containsKey(pid)) counts.put(pid, new Map<String, Object>{ 'total' => 0, 'tried' => 0, 'confirmed' => 0, 'concern' => 0 });
                Map<String, Object> c = counts.get(pid);
                c.put('total', (Integer) c.get('total') + n);
                if (st != null) c.put('tried', (Integer) c.get('tried') + n);
                if (st == 'Confirmed') c.put('confirmed', (Integer) c.get('confirmed') + n);
                if (st == 'Concern to discuss') c.put('concern', (Integer) c.get('concern') + n);
            }
            refs = counts;
        } catch (Exception e) { refs = null; }

        Map<String, Integer> byStage = new Map<String, Integer>();
        List<Object> open = new List<Object>(), closed = new List<Object>();
        // Why one was closed in the app, from the move itself: which of the choices, never the note. Newest first, so the last close counts.
        Map<String, String> closedWhy = new Map<String, String>();
        try {
            String closes = WCF_AppTools.STAGE_TASK + ': % to ' + WCF_AppTools.CLOSED + ' (%';
            for (Task t : [SELECT Subject, Description FROM Task WHERE Subject LIKE :closes WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 1000]) {
                String ref = t.Subject.substringAfterLast('(').removeEnd(')');
                if (closedWhy.containsKey(ref)) continue;
                closedWhy.put(ref, null);
                for (String k : WCF_AppTools.CLOSE_WHY.keySet()) if (t.Description != null && t.Description.startsWith(WCF_AppTools.CLOSE_WHY.get(k) + ': ')) closedWhy.put(ref, k);
            }
        } catch (Exception e) { closedWhy.clear(); }
        for (WCF_Program__c p : apps) {
            String st = String.isBlank(p.Service_Dog_Stage__c) ? '(no stage)' : p.Service_Dog_Stage__c;
            byStage.put(st, (byStage.containsKey(st) ? byStage.get(st) : 0) + 1);
            Boolean done = WCF_ServiceDogReport.CLOSED_STAGES.contains(st);
            DateTime sub = WCF_ServiceDogReport.submitted(p);
            WCF_Outreach__c o = latest.get(p.Contact__c);
            (done ? closed : open).add(new Map<String, Object>{
                'why' => st == WCF_AppTools.CLOSED ? closedWhy.get(p.Name) : null,
                'id' => p.Id, 'ref' => p.Name, 'personId' => p.Contact__c,
                'name' => p.Contact__r == null ? 'Unknown person' : p.Contact__r.Name, 'stage' => st,
                'submittedOn' => sub == null ? null : ymd(WCF_AppReports.dayEt(sub)),
                'daysWaiting' => sub == null ? null : (Object) WCF_AppReports.dayEt(sub).daysBetween(today),
                'feePaid' => p.Application_Fee_Paid__c != null && p.Application_Fee_Paid__c > 0, 'feeWaived' => p.Fee_Waived__c == true,
                'outreachStatus' => o == null ? null : o.Status__c,
                'owner' => o == null || o.Assigned_To__r == null ? null : o.Assigned_To__r.Name,
                'references' => refs == null ? null : refs.containsKey(p.Id) ? refs.get(p.Id) : new Map<String, Object>{ 'total' => 0, 'tried' => 0, 'confirmed' => 0, 'concern' => 0 }
            });
        }
        List<Object> stages = new List<Object>();
        Set<String> listed = new Set<String>();
        for (String s : WCF_ServiceDogReport.STAGE_ORDER) {
            stages.add(new Map<String, Object>{ 'stage' => s, 'count' => byStage.containsKey(s) ? byStage.get(s) : 0, 'closed' => WCF_ServiceDogReport.CLOSED_STAGES.contains(s) });
            listed.add(s);
        }
        for (String s : byStage.keySet()) if (!listed.contains(s))
            stages.add(new Map<String, Object>{ 'stage' => s, 'count' => byStage.get(s), 'closed' => WCF_ServiceDogReport.CLOSED_STAGES.contains(s) });
        out.put('stages', stages);
        out.put('open', open);
        out.put('closed', closed);
        out.put('total', apps.size());
        return out;
    }

    // ── Systems & Governance ─────────────────────────────────────────────────

    public static Map<String, Object> systems() {
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'admin' => isAdmin() };
        try {
            List<Object> rows = new List<Object>();
            for (WCF_Form_Error__c f : [SELECT Id, Name, Received_On__c, Form__c, Response_Id__c, Error__c, Status__c FROM WCF_Form_Error__c
                    WHERE Status__c = 'Open' WITH USER_MODE ORDER BY Received_On__c DESC LIMIT 100])
                rows.add(new Map<String, Object>{
                    'id' => f.Id, 'ref' => f.Name, 'receivedOn' => WCF_AppApi.iso(f.Received_On__c), 'form' => f.Form__c,
                    'responseId' => f.Response_Id__c, 'error' => f.Error__c == null ? null : f.Error__c.left(300)
                });
            out.put('formErrors', block(rows));
        } catch (Exception e) { out.put('formErrors', unavailable()); }

        if (isAdmin()) {
            try {
                DateTime since = System.now().addDays(-7);
                List<Object> rows = new List<Object>();
                for (AsyncApexJob j : [SELECT Id, JobType, Status, CompletedDate, ApexClass.Name, ExtendedStatus FROM AsyncApexJob
                        WHERE Status = 'Failed' AND CreatedDate >= :since ORDER BY CreatedDate DESC LIMIT 50])
                    rows.add(new Map<String, Object>{
                        'id' => j.Id, 'type' => j.JobType, 'className' => j.ApexClass == null ? null : j.ApexClass.Name,
                        'completedOn' => WCF_AppApi.iso(j.CompletedDate),
                        'error' => j.ExtendedStatus == null ? null : j.ExtendedStatus.left(200)
                    });
                out.put('failedJobs', block(rows));
            } catch (Exception e) { out.put('failedJobs', unavailable()); }
            try {
                List<Object> rows = new List<Object>();
                // JobType 7 = Scheduled Apex, 6 = scheduled flow (its name carries a "-N" version suffix).
                for (CronTrigger t : [SELECT Id, CronJobDetail.Name, CronJobDetail.JobType, State, NextFireTime, PreviousFireTime FROM CronTrigger
                        WHERE CronJobDetail.JobType IN ('6', '7') ORDER BY CronJobDetail.Name LIMIT 100]) {
                    Boolean isFlow = t.CronJobDetail.JobType == '6';
                    String name = t.CronJobDetail.Name;
                    if (isFlow && name != null) name = name.replaceFirst('-\\d+$', '');
                    rows.add(new Map<String, Object>{
                        'name' => name, 'kind' => isFlow ? 'Flow' : 'Apex', 'state' => t.State,
                        'next' => WCF_AppApi.iso(t.NextFireTime), 'previous' => WCF_AppApi.iso(t.PreviousFireTime)
                    });
                }
                out.put('scheduledJobs', block(rows));
            } catch (Exception e) { out.put('scheduledJobs', unavailable()); }
        }
        return out;
    }

    /** A Salesforce admin = "Modify All Data" through a profile or permission set. Not "View Setup": office staff and read-only profiles have that too. */
    static Boolean adminCache;
    public static Boolean isAdmin() {
        if (adminCache == null) {
            try {
                adminCache = ![SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :UserInfo.getUserId()
                    AND PermissionSet.PermissionsModifyAllData = true LIMIT 1].isEmpty();
            } catch (Exception e) { adminCache = false; }
        }
        return adminCache;
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    static Map<String, Object> personRow(Id id, String name, Date onDate, Date today, String status) {
        return new Map<String, Object>{
            'personId' => id, 'name' => name == null ? 'Unknown person' : name, 'status' => status,
            'date' => ymd(onDate), 'days' => onDate == null ? null : (Object) onDate.daysBetween(today)
        };
    }
    static Map<String, Object> block(List<Object> rows) {
        return new Map<String, Object>{ 'available' => true, 'count' => rows.size(), 'rows' => rows };
    }
    static Map<String, Object> unavailable() {
        return new Map<String, Object>{ 'available' => false, 'count' => 0, 'rows' => new List<Object>() };
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    /** 3 from "Week 3 - Values Based Goals" (Session_Feedback__c.Week__c). */
    @TestVisible static Integer weekOf(String label) {
        Matcher m = Pattern.compile('^Week (\\d{1,2})( .*)?$').matcher(label == null ? '' : label);
        return m.matches() ? Integer.valueOf(m.group(1)) : null;
    }
    static String nameKey(String f, String l) { return ((f == null ? '' : f) + '|' + (l == null ? '' : l)).toLowerCase(); }
}
