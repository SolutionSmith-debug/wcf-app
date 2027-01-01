/**
 * WCF_AppClassPeople: the people in a Resiliency class, for whoever runs it (Seth and A.J., Dec 28 2026: a facilitator who does
 * no onboarding still needs a summary of each person). The WCF web app's Class dashboard. Called AS THE SIGNED-IN STAFF USER
 * ("with sharing"), for the Class facilitator track and the WCF_Class_Staff role (WCF_AppNextClass.runs).
 *
 *   GET /services/apexrest/wcfapp/v1/class-people/class[?id=<Cohort__c Id>]
 *        One class that is planned or running (the one that meets next, if none is named) and a line on each person in it.
 *   GET /services/apexrest/wcfapp/v1/class-people/person?id=<Program_Enrollment__c Id>
 *        One of them: each class night, what they asked and wrote in the workbook, and staff's class notes.
 *   GET /services/apexrest/wcfapp/v1/class-people/intake?id=<Program_Enrollment__c Id>
 *        That person's newest intake: totals and categories, never an answer.
 *   GET /services/apexrest/wcfapp/v1/class-people/checkins?id=<Program_Enrollment__c Id>
 *        Every check-in they have done, newest first: totals and categories.
 *   GET /services/apexrest/wcfapp/v1/class-people/answers?id=<Program_Enrollment__c Id>
 *        What they answered on their newest intake, question by question.
 *
 * WHO SEES WHAT (Seth, Dec 28 2026: "That account should see all of those items"). The Class facilitator track, and the Resiliency track
 * (Dec 31 2026: the one resiliency account has the manager's and the facilitator's pages): scores of the intake and every other check-in, the intake's answers, phone and email, and whether there is a high-risk follow-up and where it stands. They
 * read it: working it, and its notices, stay with the safety lead and deputy. The approved score viewer (WCF_View_Scores): the scores
 * only. Class planning alone: none of it. Only while the person has a place in a class that is planned or running, one person at a time. No permission set on
 * either track has these fields: the inner class Records reads them after the checks here, so they can't be read any other way.
 *
 * Nobody opens their own line. Never returned: a follow-up's notes, any follow-up but a high-risk one, a buddy's number, why a make-up closed, or a workbook entry written while notes were private. Read only. Contract mirrored in the app's
 * worker/class-people.ts, which logs each look at a person and at scores.
 */
@RestResource(urlMapping='/wcfapp/v1/class-people/*')
global with sharing class WCF_AppClassPeople {
    static final Integer WRITTEN_MAX = 300, NOTES_MAX = 100, CHECKINS_MAX = 24, RISKS_MAX = 20;
    static final Set<String> OPEN_CLASS = new Set<String>{ 'Planned', 'Active' };
    static final String INTAKE = 'Baseline', TZ = 'America/New_York';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppNextClass.runs()) throw no(403, 'forbidden');
            String r = route(req), raw = req.params.get('id');
            if (req.params.size() > (raw == null ? 0 : 1)) throw no(400, 'bad_request');
            if (r == 'class') {
                Id cid = WCF_AppNextClass.toId(raw, Cohort__c.SObjectType);
                if (raw != null && cid == null) throw no(400, 'bad_id');
                WCF_AppNextClass.send(200, board(cid));
            } else if (r == 'person' || r == 'intake' || r == 'checkins' || r == 'answers') {
                Id eid = WCF_AppNextClass.toId(raw, Program_Enrollment__c.SObjectType);
                if (eid == null) throw no(400, 'bad_id');
                if (r == 'answers' ? !facilitates() : r != 'person' && !seesIntake()) throw no(403, 'forbidden');
                Program_Enrollment__c pe = seat(eid);
                WCF_AppNextClass.send(200, r == 'person' ? person(pe) : r == 'answers' ? answers(pe) : scores(pe, r == 'intake'));
            } else throw no(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('class-people GET', e); }
    }

    /** On a track that runs Resiliency classes. Never Class planning by itself. */
    static Boolean facilitates() { Set<String> t = WCF_AppTracks.held(); return t.contains(WCF_AppTracks.FACILITATOR) || t.contains(WCF_AppTracks.RESILIENCY); }
    static Boolean seesIntake() { return facilitates() || WCF_AppSafety.canSeeScores(); }

    /** Someone with a place in a class that is planned or running. Their own reads as refused, anyone else as not there. */
    static Program_Enrollment__c seat(Id eid) {
        List<Program_Enrollment__c> pes = [SELECT Id, Contact__c, Contact__r.Name, Cohort__c, Cohort__r.Name, Team__c, Buddy_Group__c FROM Program_Enrollment__c
            WHERE Id = :eid AND Contact__c != null AND Status__c IN :WCF_Buddies.IN_CLASS AND Cohort__r.Status__c IN :OPEN_CLASS WITH USER_MODE];
        if (pes.isEmpty()) throw no(404, 'not_found');
        if (WCF_AppSafety.isOwn(pes[0].Contact__c)) throw no(403, 'own_record');
        return pes[0];
    }

    // =========================== the class ===========================

    static Map<String, Object> board(Id cid) {
        List<Cohort__c> open = WCF_AppRunClass.openClasses();
        List<Object> classes = new List<Object>(), people = new List<Object>();
        Cohort__c c = cid == null && !open.isEmpty() ? WCF_AppRunClass.meetsNext(open) : null;
        for (Cohort__c k : open) {
            classes.add(new Map<String, Object>{ 'id' => k.Id, 'name' => k.Name });
            if (k.Id == cid) c = k;
        }
        if (cid != null && c == null) throw no(404, 'not_found');
        Boolean came = false;
        if (c != null) {
            List<Program_Enrollment__c> all = WCF_AppBuddies.people(c.Id);
            Set<Id> own = WCF_AppSafety.ownContacts(), ids = new Set<Id>();
            for (Program_Enrollment__c pe : all) if (!own.contains(pe.Contact__c)) ids.add(pe.Contact__c);
            Map<String, List<Program_Enrollment__c>> groups = WCF_AppBuddies.groups(all);
            Map<Id, Map<String, Object>> nights = nights(c.Id);
            came = nights != null;
            Map<Id, Date> intakes = REC.intakeDays(ids);
            Map<Id, Map<String, Integer>> wrote = REC.wrote(ids);
            Set<Id> risk = facilitates() ? REC.openRisk(ids) : new Set<Id>();
            Map<Id, Integer> notes = new Map<Id, Integer>();
            for (AggregateResult a : [SELECT Contact__c c, COUNT(Id) n FROM WCF_Class_Note__c WHERE Contact__c IN :ids AND Removed__c = false WITH USER_MODE GROUP BY Contact__c])
                notes.put((Id) a.get('c'), (Integer) a.get('n'));
            for (Program_Enrollment__c pe : all) {
                if (own.contains(pe.Contact__c)) { people.add(new Map<String, Object>{ 'id' => pe.Id, 'name' => pe.Contact__r.Name, 'own' => true }); continue; }
                Map<String, Object> n = nights == null ? null : nights.get(pe.Contact__c);
                Map<String, Integer> w = wrote.get(pe.Contact__c);
                people.add(new Map<String, Object>{ 'id' => pe.Id, 'name' => pe.Contact__r.Name, 'own' => false, 'team' => pe.Team__c, 'buddies' => buddies(pe, groups),
                    'attended' => n == null ? null : n.get('attended'), 'madeUp' => n == null ? null : n.get('madeUp'), 'missed' => n == null ? null : n.get('missed'),
                    'intakeOn' => day(intakes.get(pe.Contact__c)), 'asked' => w.get('asked'), 'waiting' => w.get('waiting'), 'wrote' => w.get('wrote'),
                    'highRisk' => risk.contains(pe.Contact__c), 'notes' => notes.containsKey(pe.Contact__c) ? notes.get(pe.Contact__c) : 0 });
            }
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'classes' => classes, 'cohort' => c == null ? null : new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name },
            'people' => people, 'attendance' => came, 'scores' => seesIntake() };
    }

    static List<String> buddies(Program_Enrollment__c pe, Map<String, List<Program_Enrollment__c>> groups) {
        List<String> names = new List<String>();
        List<Program_Enrollment__c> them = groups.get(WCF_Buddies.groupIn(pe));
        if (them != null) for (Program_Enrollment__c b : them) if (b.Id != pe.Id) names.add(b.Contact__r.Name);
        return names;
    }

    /** Each person's nights as the attendance page works them out. Null when this staff member may not read attendance. */
    static Map<Id, Map<String, Object>> nights(Id cid) {
        Map<String, Object> a = WCF_AppAttendance.cohort(cid, System.now());
        Map<String, Object> p = a == null ? null : (Map<String, Object>) a.get('people');
        if (p == null || p.get('available') != true) return null;
        Map<Id, Map<String, Object>> out = new Map<Id, Map<String, Object>>();
        // Someone who left the class and came back has two rows: the one with a place counts.
        for (Object o : (List<Object>) p.get('rows')) {
            Map<String, Object> row = (Map<String, Object>) o;
            if (WCF_Buddies.IN_CLASS.contains((String) row.get('status'))) out.put((Id) row.get('personId'), row);
        }
        return out;
    }

    // =========================== one person ===========================

    static Map<String, Object> person(Program_Enrollment__c pe) {
        Set<Id> one = new Set<Id>{ pe.Contact__c };
        Map<Id, Map<String, Object>> nights = nights(pe.Cohort__c);
        Map<String, Object> mine = nights == null ? null : nights.get(pe.Contact__c);
        List<Object> weeks = new List<Object>(), questions = new List<Object>(), written = new List<Object>(), notes = new List<Object>();
        if (mine != null) for (Object o : (List<Object>) mine.get('cells')) {
            Map<String, Object> cell = (Map<String, Object>) o, mk = (Map<String, Object>) cell.get('makeup');
            // Whether a make-up is done or still open. Why one closed stays on the attendance page.
            weeks.add(new Map<String, Object>{ 'week' => cell.get('week'), 'state' => cell.get('state'), 'makeup' => mk == null ? null : mk.get('state') == 'done' ? 'done' : new Set<Object>{ 'waiting', 'open', 'overdue' }.contains(mk.get('state')) ? 'open' : 'closed' });
        }
        List<WCF_Workbook_Entry__c> all = REC.written(pe.Contact__c);
        Map<String, String> titles = WCF_Workbook.titles();
        for (WCF_Workbook_Entry__c e : all) {
            Map<String, Object> row = new Map<String, Object>{ 'id' => e.Id, 'n' => WCF_Workbook.whole(e.Number__c), 'title' => titles.get(WCF_Workbook.key(e.Side__c, e.Number__c)),
                'text' => e.Body__c, 'on' => WCF_Workbook.day(e.CreatedDate) };
            if (e.Kind__c == WCF_Workbook.QUESTION) {
                row.putAll(new Map<String, Object>{ 'answered' => e.Answered__c, 'answer' => e.Answer__c });
                questions.add(row);
            } else {
                row.putAll(new Map<String, Object>{ 'kind' => e.Kind__c, 'topic' => e.Topic__c, 'asked' => e.Prompt_Text__c });
                written.add(row);
            }
        }
        for (WCF_Class_Note__c n : [SELECT Id, Cohort__c, Cohort__r.Name, Took_Part__c, Note__c, CreatedDate, CreatedBy.Name FROM WCF_Class_Note__c
                WHERE Contact__c = :pe.Contact__c AND Removed__c = false WITH USER_MODE ORDER BY CreatedDate DESC, Name DESC LIMIT :NOTES_MAX])
            notes.add(new Map<String, Object>{ 'id' => n.Id, 'tookPart' => n.Took_Part__c, 'text' => n.Note__c, 'by' => n.CreatedBy.Name, 'on' => n.CreatedDate.format('yyyy-MM-dd', TZ),
                'from' => n.Cohort__c == pe.Cohort__c ? null : n.Cohort__r.Name });
        Boolean f = facilitates();
        return new Map<String, Object>{ 'contact' => f ? REC.contact(pe.Contact__c) : null, 'followUps' => f ? REC.risks(pe.Contact__c) : null, 'answers' => f,
            'asOf' => WCF_AppApi.nowIso(), 'id' => pe.Id, 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name, 'team' => pe.Team__c,
            'buddies' => buddies(pe, WCF_AppBuddies.groups(WCF_AppBuddies.people(pe.Cohort__c))), 'cohort' => new Map<String, Object>{ 'id' => pe.Cohort__c, 'name' => pe.Cohort__r.Name },
            'weeks' => mine == null ? null : weeks, 'intakeOn' => day(REC.intakeDays(one).get(pe.Contact__c)), 'scores' => seesIntake(),
            'questions' => questions, 'written' => written, 'more' => all.size() == WRITTEN_MAX, 'notes' => notes };
    }

    static Map<String, Object> scores(Program_Enrollment__c pe, Boolean intakeOnly) {
        List<Object> rows = new List<Object>();
        for (Assessment_Result__c r : REC.results(pe.Contact__c, intakeOnly, WCF_AppSafety.scoreFields())) rows.add(WCF_AppSafety.scoreRow(r));
        return about(pe, 'rows', rows);
    }

    /** The newest intake, question by question. The wording is WCF_Form_Text__c's: a missing one is null and the app says so. */
    static Map<String, Object> answers(Program_Enrollment__c pe) {
        List<String> fields = new List<String>{ 'Id', 'Administration_Date__c' };
        for (WCF_CheckinScoring.Scale s : WCF_CheckinScoring.SCALES) for (Integer i = 1; i <= s.items; i++) fields.add(s.field(i));
        List<Assessment_Result__c> rs = REC.results(pe.Contact__c, true, fields);
        List<Object> parts = new List<Object>();
        if (!rs.isEmpty()) {
            Map<String, String> t = WCF_MemberCheckin.texts();
            for (WCF_CheckinScoring.Scale s : WCF_CheckinScoring.SCALES) {
                String p = 'checkin.' + s.key;
                List<Object> items = new List<Object>();
                for (Integer i = 1; i <= s.items; i++) {
                    Decimal v = (Decimal) rs[0].get(s.field(i));
                    items.add(new Map<String, Object>{ 'n' => i, 'text' => t.get(p + '.q' + i), 'value' => v, 'label' => v == null ? null : t.get(p + '.c' + v.intValue()) });
                }
                parts.add(new Map<String, Object>{ 'key' => s.key, 'title' => t.get(p + '.title'), 'ask' => t.get(p + '.ask'), 'items' => items });
            }
        }
        return about(pe, 'parts', parts);
    }

    static Map<String, Object> about(Program_Enrollment__c pe, String key, List<Object> what) {
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'id' => pe.Id, 'person' => new Map<String, Object>{ 'id' => pe.Contact__c, 'name' => pe.Contact__r.Name }, key => what };
    }

    // =========================== plumbing ===========================

    static final Records REC = new Records();
    /** What the staff member has no access to of their own: workbook entries, check-ins, contact details and high-risk follow-ups. Reached only after the checks above. */
    without sharing class Records {
        /** The day of each person's latest intake. */
        Map<Id, Date> intakeDays(Set<Id> ids) {
            Map<Id, Date> out = new Map<Id, Date>();
            for (Assessment_Result__c r : [SELECT Contact__c, Administration_Date__c, CreatedDate FROM Assessment_Result__c WHERE Contact__c IN :ids AND Assessment_Wave__c = :INTAKE
                    ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 1000])
                if (!out.containsKey(r.Contact__c)) out.put(r.Contact__c, r.Administration_Date__c == null ? Date.valueOf(r.CreatedDate.format('yyyy-MM-dd', TZ)) : r.Administration_Date__c);
            return out;
        }
        List<Assessment_Result__c> results(Id cid, Boolean intakeOnly, List<String> fields) {
            return Database.query('SELECT ' + String.join(fields, ', ') + ' FROM Assessment_Result__c WHERE Contact__c = :cid ' + (intakeOnly ? 'AND Assessment_Wave__c = :INTAKE ' : '')
                + 'ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT ' + (intakeOnly ? 1 : CHECKINS_MAX), AccessLevel.SYSTEM_MODE);
        }
        /** The number and address, and whether they asked not to be contacted: the page says that first. */
        Map<String, Object> contact(Id cid) {
            Contact c = [SELECT Email, MobilePhone, Phone, HasOptedOutOfEmail, DoNotCall, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :cid];
            return new Map<String, Object>{ 'phone' => String.isNotBlank(c.MobilePhone) ? c.MobilePhone : c.Phone, 'email' => c.Email,
                'stop' => c.npsp__Do_Not_Contact__c == true || c.npsp__Deceased__c == true, 'noEmail' => c.HasOptedOutOfEmail == true, 'noCalls' => c.DoNotCall == true };
        }
        /** Which of these people have a high-risk follow-up nobody has finished. */
        Set<Id> openRisk(Set<Id> ids) {
            Set<Id> out = new Set<Id>();
            String risk = WCF_Outreach.REASON_RISK;
            for (WCF_Outreach__c o : Database.query('SELECT Contact__c FROM WCF_Outreach__c WHERE Contact__c IN :ids AND Reason__c = :risk AND ' + WCF_OutreachRetry.WORK_WHERE + ' LIMIT 2000', AccessLevel.SYSTEM_MODE)) out.add(o.Contact__c);
            return out;
        }
        /** One person's high-risk follow-ups, newest first: where each stands and who has it, never what was written on it. */
        List<Object> risks(Id cid) {
            List<Object> out = new List<Object>();
            String risk = WCF_Outreach.REASON_RISK;
            Set<Id> open = new Map<Id, SObject>(Database.query('SELECT Id FROM WCF_Outreach__c WHERE Contact__c = :cid AND Reason__c = :risk AND ' + WCF_OutreachRetry.WORK_WHERE + ' LIMIT 200', AccessLevel.SYSTEM_MODE)).keySet();
            for (WCF_Outreach__c o : [SELECT Id, Status__c, Opened_On__c, Last_Update_On__c, Assigned_To__r.Name FROM WCF_Outreach__c WHERE Contact__c = :cid AND Reason__c = :risk
                    ORDER BY Opened_On__c DESC NULLS LAST LIMIT :RISKS_MAX])
                out.add(new Map<String, Object>{ 'id' => o.Id, 'status' => o.Status__c, 'open' => open.contains(o.Id), 'openedOn' => et(o.Opened_On__c), 'updatedOn' => et(o.Last_Update_On__c),
                    'with' => o.Assigned_To__r == null ? null : o.Assigned_To__r.Name });
            return out;
        }
        /** How many questions each person asked, how many still wait, and how much else they wrote, in the class weeks. */
        Map<Id, Map<String, Integer>> wrote(Set<Id> ids) {
            Map<Id, Map<String, Integer>> out = new Map<Id, Map<String, Integer>>();
            for (Id i : ids) out.put(i, new Map<String, Integer>{ 'asked' => 0, 'waiting' => 0, 'wrote' => 0 });
            for (AggregateResult a : [SELECT Member__c m, Kind__c k, Answered__c d, COUNT(Id) n FROM WCF_Workbook_Entry__c
                    WHERE Member__c IN :ids AND Side__c = 'Class' AND Shared__c = true GROUP BY Member__c, Kind__c, Answered__c]) {
                Map<String, Integer> v = out.get((Id) a.get('m'));
                Integer n = (Integer) a.get('n');
                if (a.get('k') != WCF_Workbook.QUESTION) { v.put('wrote', v.get('wrote') + n); continue; }
                v.put('asked', v.get('asked') + n);
                if (a.get('d') != true) v.put('waiting', v.get('waiting') + n);
            }
            return out;
        }
        List<WCF_Workbook_Entry__c> written(Id cid) {
            return [SELECT Id, Side__c, Number__c, Kind__c, Topic__c, Prompt_Text__c, Body__c, Answered__c, Answer__c, CreatedDate FROM WCF_Workbook_Entry__c
                WHERE Member__c = :cid AND Side__c = 'Class' AND Shared__c = true ORDER BY CreatedDate DESC, Name DESC LIMIT :WRITTEN_MAX];
        }
    }

    static Exception no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }
    static String et(DateTime d) { return d == null ? null : d.format('yyyy-MM-dd', TZ); }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/class-people/').removeEnd('/').toLowerCase();
    }
}
