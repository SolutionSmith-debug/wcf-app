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
 *        That person's intake scores: totals and categories, never an answer, and never a later check-in.
 *
 * WHO SEES INTAKE SCORES. The Class facilitator track, and the approved score viewer (WCF_View_Scores). Class planning alone
 * doesn't. Only while the person has a place in a class that is planned or running, one person at a time. No permission set on
 * the track has a score field: the inner class Records reads them after the checks here, so they can't be read any other way.
 *
 * Nobody opens their own line. Never returned: contact details, high-risk or check-in follow-ups, answers, a buddy's number,
 * why a make-up closed, or a workbook entry written while notes were private. Read only. Contract mirrored in the app's
 * worker/class-people.ts, which logs each look at a person and at scores.
 */
@RestResource(urlMapping='/wcfapp/v1/class-people/*')
global with sharing class WCF_AppClassPeople {
    static final Integer WRITTEN_MAX = 300, NOTES_MAX = 100;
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
            } else if (r == 'person' || r == 'intake') {
                Id eid = WCF_AppNextClass.toId(raw, Program_Enrollment__c.SObjectType);
                if (eid == null) throw no(400, 'bad_id');
                if (r == 'intake' && !seesIntake()) throw no(403, 'forbidden');
                Program_Enrollment__c pe = seat(eid);
                WCF_AppNextClass.send(200, r == 'person' ? person(pe) : intake(pe));
            } else throw no(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('class-people GET', e); }
    }

    static Boolean seesIntake() { return WCF_AppTracks.held().contains(WCF_AppTracks.FACILITATOR) || WCF_AppSafety.canSeeScores(); }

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
                    'notes' => notes.containsKey(pe.Contact__c) ? notes.get(pe.Contact__c) : 0 });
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
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'id' => pe.Id, 'personId' => pe.Contact__c, 'name' => pe.Contact__r.Name, 'team' => pe.Team__c,
            'buddies' => buddies(pe, WCF_AppBuddies.groups(WCF_AppBuddies.people(pe.Cohort__c))), 'cohort' => new Map<String, Object>{ 'id' => pe.Cohort__c, 'name' => pe.Cohort__r.Name },
            'weeks' => mine == null ? null : weeks, 'intakeOn' => day(REC.intakeDays(one).get(pe.Contact__c)), 'scores' => seesIntake(),
            'questions' => questions, 'written' => written, 'more' => all.size() == WRITTEN_MAX, 'notes' => notes };
    }

    static Map<String, Object> intake(Program_Enrollment__c pe) {
        Assessment_Result__c r = REC.intake(pe.Contact__c);
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'id' => pe.Id, 'person' => new Map<String, Object>{ 'id' => pe.Contact__c, 'name' => pe.Contact__r.Name },
            'rows' => r == null ? new List<Object>() : new List<Object>{ WCF_AppSafety.scoreRow(r) } };
    }

    // =========================== plumbing ===========================

    static final Records REC = new Records();
    /** What the staff member has no access to of their own: workbook entries and intake results. Reached only after the checks above. */
    without sharing class Records {
        /** The day of each person's latest intake. */
        Map<Id, Date> intakeDays(Set<Id> ids) {
            Map<Id, Date> out = new Map<Id, Date>();
            for (Assessment_Result__c r : [SELECT Contact__c, Administration_Date__c, CreatedDate FROM Assessment_Result__c WHERE Contact__c IN :ids AND Assessment_Wave__c = :INTAKE
                    ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 1000])
                if (!out.containsKey(r.Contact__c)) out.put(r.Contact__c, r.Administration_Date__c == null ? Date.valueOf(r.CreatedDate.format('yyyy-MM-dd', TZ)) : r.Administration_Date__c);
            return out;
        }
        Assessment_Result__c intake(Id cid) {
            List<Assessment_Result__c> rs = Database.query('SELECT ' + String.join(WCF_AppSafety.scoreFields(), ', ') + ' FROM Assessment_Result__c WHERE Contact__c = :cid AND Assessment_Wave__c = :INTAKE '
                + 'ORDER BY Administration_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 1', AccessLevel.SYSTEM_MODE);
            return rs.isEmpty() ? null : rs[0];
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
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/class-people/').removeEnd('/').toLowerCase();
    }
}
