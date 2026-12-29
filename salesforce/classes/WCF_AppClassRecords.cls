/**
 * WCF_AppClassRecords: what happened at each night of a Resiliency class (Seth and A.J., Dec 29 2026: "an after class for each
 * session": when it started, what was covered, how it went). Whoever taught it files the record. Two other people check it, one
 * against attendance and one for the whole. It approves nothing and pays nobody.
 *
 *   GET  /services/apexrest/wcfapp/v1/class-records/list[?id=<Cohort__c>]          one class: a line for each of its nights
 *   GET  .../one?id=<Cohort__c>&week=1..7&again=0..3                               one night: its record, its history, and what the app knows
 *   GET  .../summary?id=<Cohort__c>                                                every night with its words, for the end of a class
 *   POST .../file    {cohort, week, again, <the form>, key}                        409 exists, not_yet, not_needed, no_slides
 *   POST .../change  {id, seen, why, <the form>}                                   both checks come off. 409 changed, no_change
 *   POST .../check   {id, seen, step: count|review, name, note}                    409 changed, not_now, yours, same_person, note_needed
 *   POST .../back    {id, seen, name, fix}                                         409 changed, not_now
 *
 * Who: whoever may run a class reads, files and corrects (WCF_AppNextClass.runs). Checking is for the Class planning role
 * (allowed), never by the sign-in that filed or last changed the record, and the two checks are two sign-ins. The names are typed too,
 * because a sign-in can be shared. No permission set opens the two objects: the inner class reads and writes them in system mode.
 *
 * A record is about the class, never about a person in it. It holds counts only, words with the full name of someone in the class
 * are refused (names_someone), and a safety hand-off is a yes with nothing beside it. Nothing here writes attendance.
 * Never an agent tool. Contract mirrored in the app's worker/class-records.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/class-records/*')
global with sharing class WCF_AppClassRecords {
    /** Classes before this day can have a record, but one is never called late. */
    @TestVisible static Date starts = Date.newInstance(2027, 1, 1);
    static final Integer WEEKS = 7, MOST_AGAIN = 3, BACK_DAYS = 120;
    static final String TZ = 'America/New_York';
    static final Set<String> OUTCOMES = new Set<String>{ 'held', 'part', 'cancelled' }, FEELS = new Set<String>{ 'good', 'mixed', 'hard' }, WAYS = new Set<String>{ 'zoom', 'room', 'both' };
    /** The form, in the order its changes are listed, and where each part is kept. */
    static final Map<String, String> FORM = new Map<String, String>{
        'happened' => 'Happened__c', 'heldOn' => 'Held_On__c', 'start' => 'Started__c', 'end' => 'Ended__c', 'minutes' => 'Minutes__c', 'way' => 'Way__c', 'expected' => 'Expected__c', 'present' => 'Present__c',
        'covered' => 'Covered__c', 'slides' => 'Slides__c', 'materials' => 'Materials__c', 'assignment' => 'Assignment__c', 'feel' => 'Feel__c', 'went' => 'Went__c', 'off' => 'Off__c', 'handoff' => 'Handoff__c', 'taught' => 'Taught_By__c'
    };
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppNextClass.runs()) throw no(403, 'forbidden');
            String r = route(req), raw = req.params.get('id');
            Id cid = WCF_AppNextClass.toId(raw, Cohort__c.SObjectType);
            if (raw != null && cid == null) throw no(400, 'bad_id');
            if (r == 'list') WCF_AppNextClass.send(200, board(cid));
            else if (cid == null) throw no(r == 'one' || r == 'summary' ? 400 : 404, r == 'one' || r == 'summary' ? 'bad_id' : 'not_found');
            else if (r == 'one') WCF_AppNextClass.send(200, one(SYS.cohort(cid), whole(req.params.get('week'), 1, WEEKS), whole(req.params.get('again'), 0, MOST_AGAIN)));
            else if (r == 'summary') WCF_AppNextClass.send(200, summary(SYS.cohort(cid)));
            else throw no(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('class-records GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!WCF_AppNextClass.runs()) throw no(403, 'forbidden');
            String r = route(req);
            if (!new Set<String>{ 'file', 'change', 'check', 'back' }.contains(r)) throw no(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            Id id = r == 'file' ? file(b) : r == 'change' ? change(b) : r == 'check' ? check(b) : sendBack(b);
            WCF_Class_Record__c g = SYS.one(id);
            WCF_AppNextClass.send(200, one(SYS.cohort(g.Cohort__c), g.Week__c.intValue(), g.Again__c.intValue()));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('class-records POST', e);
        }
    }

    // =========================== reading ===========================

    static Map<String, Object> board(Id cid) {
        List<Cohort__c> open = SYS.cohorts();
        List<Object> classes = new List<Object>();
        for (Cohort__c c : open) classes.add(told(c));
        // Unless one is named: the class that met last. Its record is the one somebody is here for.
        Date today = WCF_AppApi.todayEt(), last;
        Cohort__c c = cid != null ? SYS.cohort(cid) : open.isEmpty() ? null : open[0];
        if (cid == null) for (Cohort__c k : open) for (Date d : datesOf(k)) if (d != null && d <= today && (last == null || d > last)) { last = d; c = k; }
        List<Object> nights = new List<Object>();
        if (c != null) for (Slot n : nightsOf(c, SYS.ofClass(c.Id))) nights.add(n.line());
        return new Map<String, Object>{ 'classes' => classes, 'cohort' => c == null ? null : told(c), 'nights' => nights };
    }

    static Map<String, Object> summary(Cohort__c c) {
        List<Object> nights = new List<Object>();
        for (Slot n : nightsOf(c, SYS.ofClass(c.Id))) {
            Map<String, Object> o = n.line();
            WCF_Class_Record__c r = n.r;
            if (r != null) o.putAll(new Map<String, Object>{ 'way' => r.Way__c, 'expected' => r.Expected__c, 'present' => r.Present__c, 'covered' => r.Covered__c, 'went' => r.Went__c, 'off' => r.Off__c, 'taught' => r.Taught_By__c });
            nights.add(o);
        }
        return new Map<String, Object>{ 'cohort' => told(c), 'nights' => nights };
    }

    static Map<String, Object> told(Cohort__c c) { return new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c }; }

    static Map<String, Object> one(Cohort__c c, Integer week, Integer again) {
        Slot n;
        for (Slot k : nightsOf(c, SYS.ofClass(c.Id))) if (k.week == week && k.again == again) n = k;
        if (n == null) throw no(404, 'not_found');
        WCF_Class_Record__c r = n.r;
        Boolean checks = WCF_AppNextClass.allowed(), mine = r != null && mine(r), counter = r != null && r.Counted_By__c == UserInfo.getUserId();
        Date night = r != null && r.Held_On__c != null ? r.Held_On__c : again == 0 ? n.planned : null;
        List<Object> changes = new List<Object>();
        if (r != null) for (WCF_Class_Record_Change__c h : SYS.changes(r.Id))
            changes.add(new Map<String, Object>{ 'id' => h.Id, 'what' => h.What__c, 'was' => h.Was__c, 'now' => h.Now__c, 'why' => h.Why__c, 'on' => h.CreatedDate, 'by' => h.CreatedBy.Name });
        return new Map<String, Object>{
            'cohort' => told(c), 'night' => n.line(), 'app' => appSays(c, night), 'deck' => deckOf(SYS.deck(week, night)), 'record' => r == null ? null : whole(r), 'changes' => changes,
            'planned' => new Map<String, Object>{ 'date' => ymd(n.planned), 'at' => clock(c.Session_Start_Time__c), 'minutes' => c.Session_Length_Minutes__c == null ? null : (Object) c.Session_Length_Minutes__c.intValue() },
            'can' => new Map<String, Object>{
                'file' => r == null && n.stage() != 'later', 'change' => r != null, 'count' => n.stage() == 'filed' && checks && !mine, 'review' => n.stage() == 'counted' && checks && !mine && !counter,
                'back' => r != null && n.stage() != 'back' && checks && !mine, 'why' => !checks ? 'role' : mine ? 'yours' : counter && n.stage() == 'counted' ? 'counted' : null
            }
        };
    }
    static Map<String, Object> whole(WCF_Class_Record__c r) {
        Map<String, Object> o = new Map<String, Object>{ 'id' => r.Id, 'filedOn' => r.Filed_At__c, 'filedBy' => r.Filed_By__r.Name, 'seen' => seenOf(r), 'deck' => r.Deck_Version__c == null ? null : deckOf(r.Deck_Version__r),
            'counted' => step(r.Counted_Name__c, r.Counted_At__c, r.Counted_By__r.Name, r.Counted_Note__c), 'reviewed' => step(r.Reviewed_Name__c, r.Reviewed_At__c, r.Reviewed_By__r.Name, r.Reviewed_Note__c),
            'back' => step(r.Back_Name__c, r.Back_At__c, r.Back_By__r.Name, r.Back_Note__c) };
        for (String k : FORM.keySet()) o.put(k, valueOf(r, k));
        return o;
    }
    static Map<String, Object> step(String name, Datetime at, String whose, String note) {
        return at == null ? null : new Map<String, Object>{ 'name' => name, 'on' => at, 'by' => whose, 'note' => note };
    }
    static Map<String, Object> deckOf(WCF_Class_Deck_Version__c v) {
        return v == null ? null : new Map<String, Object>{ 'number' => v.Name, 'title' => v.Title__c, 'on' => v.CreatedDate };
    }

    /** One class night: planned, or held in place of one that was missed. */
    class Slot {
        Integer week, again;
        String sessionId;
        Date planned;
        String at;
        WCF_Class_Record__c r;
        /** The next weekday. Null for a class before records started, and for one held in place of another: nobody knows yet when that is. */
        Date due() { return again > 0 || planned == null || planned < starts ? null : nextWeekday(planned); }
        String stage() {
            if (r != null) return stageOf(r);
            if (again > 0) return 'makeup';
            Date today = WCF_AppApi.todayEt();
            if (planned == null || planned > today) return 'later';
            return due() == null ? 'old' : due() < today ? 'late' : 'due';
        }
        Map<String, Object> line() {
            return new Map<String, Object>{ 'week' => week, 'again' => again, 'sessionId' => sessionId, 'date' => ymd(planned), 'at' => at, 'due' => ymd(due()), 'stage' => stage(), 'id' => r == null ? null : r.Id,
                'happened' => r == null ? null : r.Happened__c, 'feel' => r == null ? null : r.Feel__c, 'heldOn' => r == null ? null : ymd(r.Held_On__c), 'minutes' => r == null || r.Minutes__c == null ? null : (Object) r.Minutes__c.intValue() };
        }
    }
    /** filed (attendance not checked), counted (not reviewed), back or done. A cancelled class has no attendance to check. */
    @TestVisible static String stageOf(WCF_Class_Record__c r) {
        return r.Back_At__c != null ? 'back' : r.Reviewed_At__c != null ? 'done' : r.Counted_At__c != null || r.Happened__c == 'cancelled' ? 'counted' : 'filed';
    }

    /** The seven nights in order, each followed by any class held in its place. A missed or cut short one leaves room for the next. */
    static List<Slot> nightsOf(Cohort__c c, List<WCF_Class_Record__c> records) { return nightsOf(c, records, codeOf(c, records)); }
    static List<Slot> nightsOf(Cohort__c c, List<WCF_Class_Record__c> records, String code) {
        Map<String, WCF_Class_Record__c> had = new Map<String, WCF_Class_Record__c>();
        for (WCF_Class_Record__c r : records) had.put(r.Week__c.intValue() + '|' + r.Again__c.intValue(), r);
        List<Date> dates = datesOf(c);
        List<Slot> out = new List<Slot>();
        for (Integer w = 1; w <= WEEKS; w++) {
            WCF_Class_Record__c before;
            for (Integer a = 0; a <= MOST_AGAIN; a++) {
                WCF_Class_Record__c r = had.get(w + '|' + a);
                if (a > 0 && r == null && (before == null || before.Happened__c == 'held')) break;
                Slot n = new Slot();
                n.week = w; n.again = a; n.r = r;
                n.sessionId = r != null ? r.Session_Id__c : idFor(code, w, a);
                n.planned = a > 0 ? null : r != null && r.Planned_On__c != null ? r.Planned_On__c : dates[w - 1];
                n.at = a > 0 ? null : clock(c.Session_Start_Time__c);
                out.add(n);
                before = r;
            }
        }
        return out;
    }

    static String idFor(String code, Integer week, Integer again) { return code + '-W0' + week + (again == 0 ? '' : '-M0' + again); }
    /** The class's own code. Kept with its first record; before that, the one it would get now: the quarter of its first night and the next free number. */
    static String codeOf(Cohort__c c, List<WCF_Class_Record__c> records) {
        if (!records.isEmpty()) return records[0].Class_Code__c;
        Date first;
        for (Date d : datesOf(c)) if (first == null && d != null) first = d;
        if (first == null) first = WCF_AppApi.todayEt();
        String start = first.year() + '-Q' + ((first.month() - 1) / 3 + 1) + '-C';
        Integer top = 0;
        for (String k : SYS.codes(start)) top = Math.max(top, Integer.valueOf(k.substringAfter('-C')));
        return start + String.valueOf(top + 1).leftPad(2, '0');
    }

    // =========================== what the app knows about the night ===========================

    /** Who was there by the app's attendance, and when the first person joined and the last one left. people is null with nothing recorded: that is never "nobody came". */
    static Map<String, Object> appSays(Cohort__c c, Date night) {
        Map<String, Object> out = new Map<String, Object>{ 'on' => ymd(night), 'expected' => 0, 'people' => null, 'start' => null, 'end' => null };
        if (night == null) return out;
        Map<Id, Integer> best = new Map<Id, Integer>();   // 2 there, 1 for part of it, 0 not there
        Datetime first, last;
        for (Attendance__c a : SYS.attendance(c.Id, night)) {
            if (a.Joined_At__c != null && (first == null || a.Joined_At__c < first)) first = a.Joined_At__c;
            if (a.Left_At__c != null && (last == null || a.Left_At__c > last)) last = a.Left_At__c;
            Integer v = a.Present__c == true ? 2 : a.Minutes_Attended__c != null && a.Minutes_Attended__c > 0 ? 1 : 0;
            best.put(a.Enrollment__c, best.containsKey(a.Enrollment__c) ? Math.max(best.get(a.Enrollment__c), v) : v);
        }
        // Someone who left since then still counts for that night when they have a row for it. Someone who joined later doesn't.
        Set<Id> expected = new Set<Id>(best.keySet());
        for (Program_Enrollment__c pe : SYS.seated(c.Id)) if (Date.valueOf(pe.CreatedDate.format('yyyy-MM-dd', TZ)) <= night) expected.add(pe.Id);
        out.put('expected', expected.size());
        if (!best.isEmpty()) {
            Integer here = 0, part = 0;
            for (Integer v : best.values()) if (v == 2) here++; else if (v == 1) part++;
            out.put('people', new Map<String, Object>{ 'present' => here, 'part' => part, 'absent' => expected.size() - here - part });
        }
        out.put('start', first == null ? null : first.format('HH:mm', TZ));
        out.put('end', last == null ? null : last.format('HH:mm', TZ));
        return out;
    }

    // =========================== writing ===========================

    static Id file(Map<String, Object> b) {
        only(b, new Set<String>{ 'cohort', 'week', 'again', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        Id cid = WCF_AppNextClass.toId(b.get('cohort'), Cohort__c.SObjectType);
        if (key == null || cid == null) throw no(400, 'bad_request');
        // One at a time for a class, so two people filing together can't both be first.
        SYS.hold(cid);
        List<WCF_Class_Record__c> same = SYS.byKey(key);
        if (!same.isEmpty()) return same[0].Id;
        Cohort__c c = SYS.cohort(cid);
        Integer week = num(b.get('week'), 1, WEEKS), again = num(b.get('again'), 0, MOST_AGAIN);
        List<WCF_Class_Record__c> records = SYS.ofClass(cid);
        Slot n, before;
        for (Slot k : nightsOf(c, records)) if (k.week == week) { if (k.again == again) n = k; if (k.again == again - 1) before = k; }
        // Held again only after a class that was missed or cut short.
        if (n == null) throw no(409, 'not_needed');
        if (n.r != null) throw no(409, 'exists');
        if (n.stage() == 'later') throw no(409, 'not_yet');
        String code = codeOf(c, records);
        WCF_Class_Record__c r = new WCF_Class_Record__c(Cohort__c = cid, Week__c = week, Again__c = again, Class_Code__c = code, Code_Key__c = records.isEmpty() ? code : null, Session_Id__c = idFor(code, week, again),
            In_Place_Of__c = before == null || before.r == null ? null : before.r.Id, Planned_On__c = n.planned, Planned_At__c = n.at, Filed_At__c = System.now(), Filed_By__c = UserInfo.getUserId(), Save_Key__c = key);
        fill(r, b, week);
        SYS.put(r);
        return r.Id;
    }

    /** A correction: every part that changed is kept as it was, with the reason, and both checks come off. */
    static Id change(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'seen', 'why' });
        WCF_Class_Record__c was = held(b);
        String why = words(b.get('why'), 255), stage = stageOf(was);
        if (why == null) throw no(400, 'bad_request');
        noNames(was.Cohort__c, new List<String>{ why });
        WCF_Class_Record__c r = new WCF_Class_Record__c(Id = was.Id, Planned_On__c = was.Planned_On__c, Again__c = was.Again__c, Cohort__c = was.Cohort__c, Held_On__c = was.Held_On__c, Deck_Version__c = was.Deck_Version__c);
        fill(r, b, was.Week__c.intValue());
        List<WCF_Class_Record_Change__c> kept = new List<WCF_Class_Record_Change__c>();
        for (String k : FORM.keySet()) {
            String before = said(valueOf(was, k)), after = said(valueOf(r, k));
            if (before == null ? after != null : !before.equals(after)) kept.add(new WCF_Class_Record_Change__c(Record__c = was.Id, What__c = k, Was__c = before, Now__c = after, Why__c = why));
        }
        // Sent back, and right as it was: it may be filed again without a change, with the reason.
        if (kept.isEmpty() && stage != 'back') throw no(409, 'no_change');
        if (kept.isEmpty()) kept.add(new WCF_Class_Record_Change__c(Record__c = was.Id, What__c = 'same', Why__c = why));
        // A class held in place of this one stands on it having been missed.
        if (r.Happened__c == 'held' && SYS.heldAgain(was.Id)) throw no(409, 'held_again');
        kept.addAll(checksOff(was));
        clearChecks(r);
        r.Changed_By__c = UserInfo.getUserId();
        SYS.put(r);
        SYS.putAll(kept);
        return r.Id;
    }

    static Id check(Map<String, Object> b) {
        if (!WCF_AppNextClass.allowed()) throw no(403, 'forbidden');
        exactly(b, new Set<String>{ 'id', 'seen', 'step', 'name', 'note' });
        String which = pick(b.get('step'), new Set<String>{ 'count', 'review' }), name = nameIn(b.get('name')), note = words(b.get('note'), 500);
        WCF_Class_Record__c r = held(b);
        if (stageOf(r) != (which == 'count' ? 'filed' : 'counted')) throw no(409, 'not_now');
        if (mine(r)) throw no(409, 'yours');
        if (which == 'review' && r.Counted_By__c == UserInfo.getUserId()) throw no(409, 'same_person');
        noNames(r.Cohort__c, new List<String>{ note });
        WCF_Class_Record__c g = new WCF_Class_Record__c(Id = r.Id);
        if (which == 'count') {
            Map<String, Object> app = appSays(SYS.cohort(r.Cohort__c), r.Held_On__c), people = (Map<String, Object>) app.get('people');
            // Everyone who came counts, for part of it too. Another number than the app's, or nothing in the app at all: say where the count came from.
            if (note == null && (people == null || (Integer) people.get('present') + (Integer) people.get('part') != r.Present__c.intValue() || app.get('expected') != r.Expected__c.intValue())) throw no(409, 'note_needed');
            g.Counted_At__c = System.now(); g.Counted_By__c = UserInfo.getUserId(); g.Counted_Name__c = name; g.Counted_Note__c = note;
        } else {
            g.Reviewed_At__c = System.now(); g.Reviewed_By__c = UserInfo.getUserId(); g.Reviewed_Name__c = name; g.Reviewed_Note__c = note;
        }
        SYS.put(g);
        return r.Id;
    }

    static Id sendBack(Map<String, Object> b) {
        if (!WCF_AppNextClass.allowed()) throw no(403, 'forbidden');
        exactly(b, new Set<String>{ 'id', 'seen', 'name', 'fix' });
        String name = nameIn(b.get('name')), fix = words(b.get('fix'), 500);
        if (fix == null) throw no(400, 'bad_request');
        WCF_Class_Record__c r = held(b);
        if (stageOf(r) == 'back') throw no(409, 'not_now');
        if (mine(r)) throw no(409, 'yours');
        noNames(r.Cohort__c, new List<String>{ fix });
        List<WCF_Class_Record_Change__c> kept = checksOff(r);
        kept.add(new WCF_Class_Record_Change__c(Record__c = r.Id, What__c = 'back', Now__c = fix, Why__c = name));
        WCF_Class_Record__c g = new WCF_Class_Record__c(Id = r.Id);
        clearChecks(g);
        g.Back_At__c = System.now(); g.Back_By__c = UserInfo.getUserId(); g.Back_Name__c = name; g.Back_Note__c = fix;
        SYS.put(g);
        SYS.putAll(kept);
        return r.Id;
    }

    /** The form onto the record, checked. A cancelled class keeps only why. */
    static void fill(WCF_Class_Record__c r, Map<String, Object> b, Integer week) {
        String happened = pick(b.get('happened'), OUTCOMES), off = words(b.get('off'), 1000), covered = words(b.get('covered'), 2000), went = words(b.get('went'), 2000),
            materials = words(b.get('materials'), 255), assignment = words(b.get('assignment'), 1000);
        Boolean slides = yes(b.get('slides')), handoff = yes(b.get('handoff')), cancelled = happened == 'cancelled';
        Date night = dayOf(b.get('heldOn')), wasNight = r.Held_On__c;
        String startAt = clockIn(b.get('start')), endAt = clockIn(b.get('end'));
        r.Happened__c = happened; r.Off__c = off; r.Handoff__c = handoff; r.Taught_By__c = nameIn(b.get('taught')); r.Held_On__c = night; r.Started__c = startAt; r.Ended__c = endAt;
        r.Minutes__c = b.get('minutes') == null ? null : num(b.get('minutes'), 1, 600);
        r.Way__c = b.get('way') == null ? null : pick(b.get('way'), WAYS);
        r.Feel__c = b.get('feel') == null ? null : pick(b.get('feel'), FEELS);
        r.Expected__c = b.get('expected') == null ? null : num(b.get('expected'), 0, 500);
        r.Present__c = b.get('present') == null ? null : num(b.get('present'), 0, 500);
        r.Covered__c = covered; r.Went__c = went; r.Slides__c = slides; r.Materials__c = materials; r.Assignment__c = assignment;
        if (cancelled) {
            if (night != null || startAt != null || endAt != null || r.Minutes__c != null || r.Way__c != null || r.Feel__c != null || r.Expected__c != null || r.Present__c != null || covered != null || went != null || slides || materials != null || assignment != null)
                throw no(400, 'bad_request');
            if (off == null) throw no(400, 'say_why');
        } else {
            if (night == null || night > WCF_AppApi.todayEt()) throw no(400, 'bad_date');
            if (startAt == null || endAt == null || r.Minutes__c == null || r.Way__c == null || r.Feel__c == null || r.Expected__c == null || r.Present__c == null || covered == null || went == null) throw no(400, 'bad_request');
            Integer span = minutesOf(endAt) - minutesOf(startAt);
            if (span <= 0 || r.Minutes__c > span) throw no(400, 'bad_times');
            if (r.Present__c > r.Expected__c) throw no(400, 'bad_count');
            if (off == null && (happened == 'part' || (r.Planned_On__c != null && night != r.Planned_On__c))) throw no(400, 'say_why');
        }
        noNames(r.Cohort__c, new List<String>{ covered, went, off, materials, assignment });
        // The copy of the slides from that night stays, unless the day was changed.
        if (!slides) r.Deck_Version__c = null;
        else if (r.Deck_Version__c == null || wasNight != night) {
            WCF_Class_Deck_Version__c v = SYS.deck(week, night);
            if (v == null) throw no(409, 'no_slides');
            r.Deck_Version__c = v.Id;
        }
    }

    /** Refuses words with the full name of anyone who is or was in the class. A first name alone can't be told from any other word: the page asks for none. */
    static void noNames(Id cohort, List<String> texts) {
        String all = '';
        for (String t : texts) if (t != null) all += plain(t);
        if (all == '') return;
        for (Program_Enrollment__c pe : SYS.everyone(cohort)) {
            String f = pe.Contact__r == null ? null : pe.Contact__r.FirstName, l = pe.Contact__r == null ? null : pe.Contact__r.LastName;
            if (String.isNotBlank(f) && String.isNotBlank(l) && plain(f + ' ' + l).trim().contains(' ') && all.contains(plain(f + ' ' + l))) throw no(400, 'names_someone');
        }
    }
    static String plain(String s) { return ' ' + s.toLowerCase().replaceAll('[^\\p{L}\\p{N}]+', ' ').trim() + ' '; }

    static Boolean mine(WCF_Class_Record__c r) { return r.Filed_By__c == UserInfo.getUserId() || r.Changed_By__c == UserInfo.getUserId(); }

    /** A line for the history when a check that was made no longer counts. */
    static List<WCF_Class_Record_Change__c> checksOff(WCF_Class_Record__c r) {
        List<String> had = new List<String>();
        if (r.Counted_At__c != null) had.add('Attendance checked by ' + r.Counted_Name__c + ' on ' + r.Counted_At__c.format('yyyy-MM-dd', TZ));
        if (r.Reviewed_At__c != null) had.add('Reviewed by ' + r.Reviewed_Name__c + ' on ' + r.Reviewed_At__c.format('yyyy-MM-dd', TZ));
        return had.isEmpty() ? new List<WCF_Class_Record_Change__c>() : new List<WCF_Class_Record_Change__c>{ new WCF_Class_Record_Change__c(Record__c = r.Id, What__c = 'checks', Was__c = String.join(had, '. ')) };
    }
    static void clearChecks(WCF_Class_Record__c g) {
        for (String p : new List<String>{ 'Counted', 'Reviewed', 'Back' }) for (String f : new List<String>{ '_At__c', '_By__c', '_Name__c', '_Note__c' }) g.put(p + f, null);
    }

    // =========================== everything waiting ===========================

    /**
     * For WCF_AppTodo: what this person can take off the list, or null for someone who doesn't check records. One row for a class with
     * late records, and one for each record they may check or that was sent back to them.
     */
    public static List<Object> waiting() {
        if (!WCF_AppNextClass.allowed()) return null;
        List<Object> rows = new List<Object>();
        List<Cohort__c> cohorts = SYS.cohorts();
        Map<Id, List<WCF_Class_Record__c>> whose = new Map<Id, List<WCF_Class_Record__c>>();
        for (Cohort__c c : cohorts) whose.put(c.Id, new List<WCF_Class_Record__c>());
        for (WCF_Class_Record__c r : SYS.ofClasses(whose.keySet())) whose.get(r.Cohort__c).add(r);
        for (Cohort__c c : cohorts) {
            List<Integer> late = new List<Integer>();
            Date due;
            for (Slot n : nightsOf(c, whose.get(c.Id), '')) {   // no IDs in this list, so none are worked out
                String s = n.stage(), why = null;
                if (s == 'late') { late.add(n.week); if (due == null) due = n.due(); continue; }
                if (n.r == null) continue;
                if (s == 'back') why = mine(n.r) ? 'back' : null;
                else if (!mine(n.r)) why = s == 'filed' ? 'count' : s == 'counted' && n.r.Counted_By__c != UserInfo.getUserId() ? 'review' : null;
                if (why != null) rows.add(new Map<String, Object>{ 'id' => n.r.Id, 'cohortId' => c.Id, 'cohort' => c.Name, 'why' => why, 'week' => n.week, 'again' => n.again, 'n' => 1, 'due' => null,
                    'since' => (why == 'back' ? n.r.Back_At__c : n.r.Filed_At__c).format('yyyy-MM-dd', TZ) });
            }
            if (!late.isEmpty()) rows.add(new Map<String, Object>{ 'id' => c.Id, 'cohortId' => c.Id, 'cohort' => c.Name, 'why' => 'late', 'week' => late[0], 'again' => 0, 'n' => late.size(), 'due' => ymd(due), 'since' => null });
        }
        return rows;
    }

    /**
     * For WCF_AppInvoices, after its own check of who is asking: the classes in the list, and these, with each night and where its
     * record stands. mine: this sign-in filed or last changed it. An ID only where there is a record. Never the words, or how many came.
     */
    public static List<Map<String, Object>> forInvoices(Set<Id> these) {
        Map<Id, Cohort__c> cohorts = new Map<Id, Cohort__c>(SYS.cohorts());
        Set<Id> more = new Set<Id>(these);
        more.removeAll(cohorts.keySet());
        if (!more.isEmpty()) cohorts.putAll(SYS.older(more));
        Map<Id, List<WCF_Class_Record__c>> whose = new Map<Id, List<WCF_Class_Record__c>>();
        for (Id c : cohorts.keySet()) whose.put(c, new List<WCF_Class_Record__c>());
        for (WCF_Class_Record__c r : SYS.ofClasses(whose.keySet())) whose.get(r.Cohort__c).add(r);
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (Cohort__c c : cohorts.values()) {
            List<Object> nights = new List<Object>();
            for (Slot n : nightsOf(c, whose.get(c.Id), '')) nights.add(new Map<String, Object>{ 'week' => n.week, 'again' => n.again, 'date' => ymd(n.planned), 'stage' => n.stage(), 'sessionId' => n.r == null ? null : n.r.Session_Id__c,
                'happened' => n.r == null ? null : n.r.Happened__c, 'heldOn' => n.r == null ? null : ymd(n.r.Held_On__c), 'taught' => n.r == null ? null : n.r.Taught_By__c, 'mine' => n.r != null && mine(n.r) });
            out.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'nights' => nights });
        }
        return out;
    }

    // =========================== plumbing ===========================

    static WCF_AppNextClass.StopException no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }
    /** The whole form plus these, nothing else and nothing left out. */
    static void only(Map<String, Object> b, Set<String> more) {
        Set<String> all = new Set<String>(FORM.keySet());
        all.addAll(more);
        exactly(b, all);
    }
    static void exactly(Map<String, Object> b, Set<String> keys) { if (!keys.equals(b.keySet())) throw no(400, 'bad_request'); }
    static String pick(Object raw, Set<String> known) {
        if (!(raw instanceof String) || !known.contains((String) raw)) throw no(400, 'bad_request');
        return (String) raw;
    }
    static Boolean yes(Object raw) {
        if (!(raw instanceof Boolean)) throw no(400, 'bad_request');
        return (Boolean) raw;
    }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw no(400, 'bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    /** A typed name: two letters at least, as for volunteer hours. */
    static String nameIn(Object raw) {
        String s = words(raw, 80);
        if (s == null || !Pattern.compile('\\p{L}.*\\p{L}').matcher(s).find()) throw no(400, 'no_name');
        return s;
    }
    static Integer num(Object raw, Integer least, Integer most) {
        if (!(raw instanceof Integer) || (Integer) raw < least || (Integer) raw > most) throw no(400, 'bad_request');
        return (Integer) raw;
    }
    static Integer whole(String raw, Integer least, Integer most) {
        if (raw == null || !Pattern.matches('[0-9]', raw)) throw no(400, 'bad_request');
        return num(Integer.valueOf(raw), least, most);
    }
    static Date dayOf(Object raw) {
        if (raw == null) return null;
        Date d;
        if (raw instanceof String && Pattern.matches('20\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw) throw no(400, 'bad_date');
        return d;
    }
    static String clockIn(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof String) || !Pattern.matches('([01]\\d|2[0-3]):[0-5]\\d', (String) raw)) throw no(400, 'bad_times');
        return (String) raw;
    }
    static Integer minutesOf(String t) { return Integer.valueOf(t.substring(0, 2)) * 60 + Integer.valueOf(t.substring(3)); }
    static String clock(Time t) { return t == null ? null : String.valueOf(t.hour()).leftPad(2, '0') + ':' + String.valueOf(t.minute()).leftPad(2, '0'); }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    /** Friday, Saturday and Sunday nights are due on Monday. */
    @TestVisible static Date nextWeekday(Date d) {
        Date n = d.addDays(1);
        Integer day = Math.mod(Date.newInstance(1900, 1, 1).daysBetween(n), 7);   // Jan 1 1900 was a Monday
        return day == 5 ? n.addDays(2) : day == 6 ? n.addDays(1) : n;
    }
    /** One part of a record as the form sends it. */
    static Object valueOf(WCF_Class_Record__c r, String part) {
        Object v = r.get(FORM.get(part));
        return v instanceof Date ? String.valueOf((Date) v) : v instanceof Decimal ? (Object) ((Decimal) v).intValue() : v;
    }
    /** A value for the history. Salesforce keeps line breaks its own way. */
    static String said(Object v) { return v == null ? null : String.valueOf(v).replace('\r\n', '\n'); }
    /** Which version of a record someone is looking at, so nobody saves over, or checks, a change they haven't seen. */
    static String seenOf(WCF_Class_Record__c r) { return r.LastModifiedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static WCF_Class_Record__c held(Map<String, Object> b) {
        Id i = WCF_AppNextClass.toId(b.get('id'), WCF_Class_Record__c.SObjectType);
        if (i == null) throw no(400, 'bad_id');
        SYS.lockRecord(i);
        WCF_Class_Record__c r = SYS.one(i);
        if (b.get('seen') != seenOf(r)) throw no(409, 'changed');
        return r;
    }
    static List<Date> datesOf(Cohort__c c) {
        return new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c, c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/class-records/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the two objects, and the only code here that reads attendance: as counts and times. */
    without sharing class Rows {
        /** Planned and running classes, and the ones that ended lately: their last records are still to be checked. */
        List<Cohort__c> cohorts() {
            Date since = WCF_AppApi.todayEt().addDays(-BACK_DAYS);
            return [SELECT Id, Name, Status__c, Session_Start_Time__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c
                WHERE Status__c IN ('Planned', 'Active') OR (Status__c = 'Completed' AND Session_7_Date__c >= :since) ORDER BY Session_1_Date__c ASC NULLS LAST, Name LIMIT 20];
        }
        Map<Id, Cohort__c> older(Set<Id> ids) {
            return new Map<Id, Cohort__c>([SELECT Id, Name, Status__c, Session_Start_Time__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c
                FROM Cohort__c WHERE Id IN :ids]);
        }
        Cohort__c cohort(Id cid) {
            List<Cohort__c> cs = [SELECT Id, Name, Status__c, Session_Start_Time__c, Session_Length_Minutes__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c,
                Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Id = :cid];
            if (cs.isEmpty()) throw no(404, 'not_found');
            return cs[0];
        }
        void hold(Id cid) { List<Cohort__c> cs = [SELECT Id FROM Cohort__c WHERE Id = :cid FOR UPDATE]; }
        void lockRecord(Id id) { List<WCF_Class_Record__c> rs = [SELECT Id FROM WCF_Class_Record__c WHERE Id = :id FOR UPDATE]; }
        List<WCF_Class_Record__c> ofClass(Id cid) { return ofClasses(new Set<Id>{ cid }); }
        List<WCF_Class_Record__c> ofClasses(Set<Id> cids) { return read(cids, null); }
        WCF_Class_Record__c one(Id id) {
            List<WCF_Class_Record__c> rs = read(new Set<Id>(), id);
            if (rs.isEmpty()) throw no(404, 'not_found');
            return rs[0];
        }
        List<WCF_Class_Record__c> read(Set<Id> cids, Id one) {
            return [SELECT Id, Session_Id__c, Class_Code__c, Cohort__c, Week__c, Again__c, Happened__c, Planned_On__c, Held_On__c, Started__c, Ended__c, Minutes__c, Way__c, Expected__c, Present__c, Covered__c, Slides__c,
                Deck_Version__c, Deck_Version__r.Name, Deck_Version__r.Title__c, Deck_Version__r.CreatedDate, Materials__c, Assignment__c, Feel__c, Went__c, Off__c, Handoff__c, Taught_By__c, Filed_At__c, Filed_By__c, Filed_By__r.Name,
                Changed_By__c, Counted_At__c, Counted_By__c, Counted_By__r.Name, Counted_Name__c, Counted_Note__c, Reviewed_At__c, Reviewed_By__c, Reviewed_By__r.Name, Reviewed_Name__c, Reviewed_Note__c,
                Back_At__c, Back_By__c, Back_By__r.Name, Back_Name__c, Back_Note__c, LastModifiedDate
                FROM WCF_Class_Record__c WHERE Cohort__c IN :cids OR Id = :one ORDER BY Week__c, Again__c LIMIT 1000];
        }
        List<WCF_Class_Record__c> byKey(String key) { return [SELECT Id FROM WCF_Class_Record__c WHERE Save_Key__c = :key]; }
        Boolean heldAgain(Id record) { return [SELECT COUNT() FROM WCF_Class_Record__c WHERE In_Place_Of__c = :record] > 0; }
        List<String> codes(String start) {
            String some = start + '%';
            List<String> out = new List<String>();
            for (WCF_Class_Record__c r : [SELECT Code_Key__c FROM WCF_Class_Record__c WHERE Code_Key__c LIKE :some LIMIT 500]) out.add(r.Code_Key__c);
            return out;
        }
        List<WCF_Class_Record_Change__c> changes(Id record) {
            return [SELECT Id, What__c, Was__c, Now__c, Why__c, CreatedDate, CreatedBy.Name FROM WCF_Class_Record_Change__c WHERE Record__c = :record ORDER BY CreatedDate DESC, Name DESC LIMIT 200];
        }
        /** The newest saved copy of the week's slides on that day. on null: the newest there is. */
        WCF_Class_Deck_Version__c deck(Integer week, Date night) {
            Datetime before = night == null ? System.now() : Datetime.newInstanceGmt(night.addDays(1), Time.newInstance(5, 0, 0, 0));
            List<WCF_Class_Deck_Version__c> vs = [SELECT Id, Name, Title__c, CreatedDate FROM WCF_Class_Deck_Version__c WHERE Deck__r.Key__c = :('W' + week) AND Slide_Count__c > 0 AND CreatedDate < :before ORDER BY Name DESC LIMIT 1];
            return vs.isEmpty() ? null : vs[0];
        }
        List<Attendance__c> attendance(Id cid, Date night) {
            return [SELECT Enrollment__c, Present__c, Minutes_Attended__c, Joined_At__c, Left_At__c FROM Attendance__c WHERE Enrollment__r.Cohort__c = :cid AND Session_Date__c = :night LIMIT 2000];
        }
        List<Program_Enrollment__c> seated(Id cid) { return [SELECT Id, CreatedDate FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Status__c IN ('Enrolled', 'Active', 'Completed') LIMIT 500]; }
        List<Program_Enrollment__c> everyone(Id cid) { return [SELECT Contact__r.FirstName, Contact__r.LastName FROM Program_Enrollment__c WHERE Cohort__c = :cid LIMIT 1000]; }
        void put(WCF_Class_Record__c r) { if (r.Id == null) insert r; else update r; }
        void putAll(List<WCF_Class_Record_Change__c> rows) { insert rows; }
    }
}
