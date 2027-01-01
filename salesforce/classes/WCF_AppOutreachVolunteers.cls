/**
 * WCF_AppOutreachVolunteers: outreach volunteers, for STAFF in the WCF web app (Seth, Dec 31 2026: "high-level volunteers with their own
 * account where they can record outreach and task completion without Salesforce"). Staff name them, give them tasks, hand them an inquiry
 * and read what they recorded. The volunteer's own side is WCF_MemberOutreach; the rules both share are in WCF_OutreachVolunteers.
 *
 *   GET  /services/apexrest/wcfapp/v1/outreach-volunteers/list              everyone named, what they asked WCF to follow up on, and the totals
 *   GET  /services/apexrest/wcfapp/v1/outreach-volunteers/person?id=<Contact Id>   one volunteer: tasks and everything they recorded
 *   GET  /services/apexrest/wcfapp/v1/outreach-volunteers/hand?id=<WCF_Outreach__c Id>   who has this inquiry, or who it could go to, and the words the volunteer would read
 *   POST .../add      {id}                                 names someone, or names them again
 *   POST .../end      {id}                                 stops it: their page closes, and inquiries they had go back to staff. Nothing is deleted
 *   POST .../task     {id, title, details, due, key}       gives them a task
 *   POST .../hand     {outreach, id, details, due, key}    hands them an inquiry (Seth, same day: "Also inquiries staff hand to them")
 *   POST .../takeback {task}                               takes a task from WCF off their list, an inquiry too
 *   POST .../handled  {record}                             staff followed up on what the volunteer asked for
 *
 * Who: super admins and the Community relations track, asked again on every call; everyone else gets forbidden. Nobody manages their own
 * record as a volunteer. Handing over an inquiry also needs what recording an outreach on it needs (WCF_AppApi): it is theirs to see and
 * change. The follow-up stays open and staff's to finish. No permission set opens the objects, so the inner class reads and writes them
 * in system mode after those checks. No emails go out from here. Never an agent tool, no export. Access: the WCF_App_User permission set.
 * Contract mirrored in the app's worker/outreach-volunteers.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/outreach-volunteers/*')
global with sharing class WCF_AppOutreachVolunteers {
    static final String BASE = '/wcfapp/v1/outreach-volunteers/';
    static final Set<String> WRITES = new Set<String>{ 'add', 'end', 'task', 'hand', 'takeback', 'handled' };
    static final Integer MAX_ROWS = 200;
    static final Rows SYS = new Rows();

    public static Boolean allowed() {
        return FeatureManagement.checkPermission(WCF_Admins.SUPER_PERM) || FeatureManagement.checkPermission(WCF_AppTodo.TRACK_PERMS.get('community'));
    }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'list' && r != 'person' && r != 'hand') throw WCF_Fitness.stop(404, 'not_found');
            if (!allowed()) throw WCF_Fitness.stop(403, 'forbidden');
            WCF_Fitness.send(200, r == 'list' ? everyone() : r == 'person' ? one(person(req.params.get('id'))) : whoHas(followUp(req.params.get('id'))));
        } catch (System.QueryException e) { WCF_Fitness.failed('WCF_AppOutreachVolunteers', WCF_Fitness.stop(403, 'forbidden'));
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppOutreachVolunteers', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!WRITES.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            if (!allowed()) throw WCF_Fitness.stop(403, 'forbidden');
            Map<String, Object> b = WCF_Fitness.body(req);
            if (r == 'hand') { WCF_Fitness.send(200, hand(b)); return; }
            Contact c = r == 'takeback' ? takeBack(b) : r == 'handled' ? handled(b) : person(b.get('id'));
            if (r == 'add') SYS.name(c.Id); else if (r == 'end') stopFor(c); else if (r == 'task') give(c, b);
            WCF_Fitness.send(200, one(c));
        } catch (System.QueryException e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppOutreachVolunteers', WCF_Fitness.stop(403, 'forbidden'));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppOutreachVolunteers', e);
        }
    }

    /** What volunteers asked WCF to follow up on, for Everything waiting. Who recorded it, never whom they met. Null when it isn't theirs to do. */
    public static List<Object> waiting() {
        if (!allowed()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_Volunteer_Outreach__c e : SYS.asks(MAX_ROWS)) if (!WCF_AppSafety.isOwn(e.Volunteer__r.Contact__c))
            rows.add(new Map<String, Object>{ 'id' => e.Id, 'personId' => e.Volunteer__r.Contact__c, 'who' => e.Volunteer__r.Contact__r.Name, 'since' => WCF_OutreachVolunteers.day(e.CreatedDate) });
        return rows;
    }

    // =========================== reading ===========================

    static Map<String, Object> everyone() {
        Date today = WCF_Fitness.today();
        Map<Id, Map<String, Object>> byPerson = new Map<Id, Map<String, Object>>();
        List<Object> people = new List<Object>();
        for (WCF_Outreach_Volunteer__c v : SYS.volunteers()) {
            if (byPerson.containsKey(v.Contact__c)) continue;   // two after a record merge: the active one is first
            Map<String, Object> m = new Map<String, Object>{ 'personId' => v.Contact__c, 'name' => v.Contact__r.Name, 'active' => v.Active__c, 'since' => WCF_Fitness.day(v.Since__c), 'endedOn' => WCF_Fitness.day(v.Ended_On__c),
                'own' => WCF_AppSafety.isOwn(v.Contact__c), 'open' => 0, 'late' => 0, 'inquiries' => 0, 'records' => 0, 'last' => null };
            byPerson.put(v.Contact__c, m);
            people.add(m);
        }
        for (WCF_Volunteer_Task__c t : SYS.open(byPerson.keySet())) {
            Map<String, Object> m = byPerson.get(t.Volunteer__r.Contact__c);
            m.put('open', (Integer) m.get('open') + 1);
            if (t.Due_On__c != null && t.Due_On__c < today) m.put('late', (Integer) m.get('late') + 1);
            if (t.Inquiry__c != null) m.put('inquiries', (Integer) m.get('inquiries') + 1);
        }
        for (AggregateResult a : SYS.recent(byPerson.keySet(), today.addDays(-29))) byPerson.get((Id) a.get('who')).put('records', a.get('n'));
        for (AggregateResult a : SYS.lastDays(byPerson.keySet())) byPerson.get((Id) a.get('who')).put('last', WCF_Fitness.day((Date) a.get('latest')));
        List<Object> asks = new List<Object>();
        for (WCF_Volunteer_Outreach__c e : SYS.asks(MAX_ROWS)) {
            Map<String, Object> m = WCF_OutreachVolunteers.entryOut(e);
            m.putAll(new Map<String, Object>{ 'personId' => e.Volunteer__r.Contact__c, 'name' => e.Volunteer__r.Contact__r.Name, 'own' => WCF_AppSafety.isOwn(e.Volunteer__r.Contact__c), 'since' => WCF_OutreachVolunteers.day(e.CreatedDate) });
            asks.add(m);
        }
        return new Map<String, Object>{ 'people' => people, 'asks' => asks, 'moreAsks' => asks.size() < MAX_ROWS ? 0 : SYS.countAsks() - asks.size(), 'totals' => WCF_OutreachVolunteers.totals(null) };
    }

    static Map<String, Object> one(Contact c) {
        WCF_Outreach_Volunteer__c v = WCF_OutreachVolunteers.record(c.Id);
        WCF_Volunteer_Agreement__c a = WCF_MemberEvents.agreement(c.Id);
        List<Object> tasks = new List<Object>(), entries = new List<Object>();
        if (v != null) {
            List<WCF_Volunteer_Task__c> ts = WCF_OutreachVolunteers.openTasks(c.Id);
            Map<Id, Map<String, Object>> seen = WCF_OutreachVolunteers.inquiries(ts);
            for (WCF_Volunteer_Task__c t : ts) {
                Map<String, Object> m = WCF_OutreachVolunteers.taskOut(t), q = t.Inquiry__c == null ? null : seen.get(t.Inquiry__c);
                // Whose inquiry it is, for staff. No name: the volunteer can't see that one any more (WCF_OutreachVolunteers.staysWithStaff).
                m.put('inquiry', t.Inquiry__c == null ? null : new Map<String, Object>{ 'name' => q == null ? null : q.get('name'), 'reason' => q == null ? null : q.get('reason') });
                tasks.add(m);
            }
            for (WCF_Volunteer_Outreach__c e : WCF_OutreachVolunteers.entries(c.Id)) {
                Map<String, Object> m = WCF_OutreachVolunteers.entryOut(e);
                m.put('handledBy', e.Handled_By__c == null ? null : e.Handled_By__r.Name);
                entries.add(m);
            }
        }
        List<Object> done = v == null ? new List<Object>() : WCF_OutreachVolunteers.done(c.Id);
        return new Map<String, Object>{ 'personId' => c.Id, 'name' => c.Name, 'email' => c.Email, 'named' => v == null ? null : new Map<String, Object>{ 'active' => v.Active__c, 'since' => WCF_Fitness.day(v.Since__c), 'endedOn' => WCF_Fitness.day(v.Ended_On__c) },
            'agreedVersion' => a == null ? null : a.Version__c, 'agreedOn' => a == null ? null : WCF_OutreachVolunteers.day(a.Agreed_On__c), 'tasks' => tasks,
            'done' => done, 'moreDone' => done.size() < WCF_OutreachVolunteers.doneMax ? 0 : WCF_OutreachVolunteers.doneCount(c.Id) - done.size(),
            'entries' => entries, 'moreEntries' => entries.size() < WCF_OutreachVolunteers.entriesMax ? 0 : WCF_OutreachVolunteers.entryCount(c.Id) - entries.size(), 'totals' => WCF_OutreachVolunteers.totals(c.Id) };
    }

    static Map<String, Object> whoHas(WCF_Outreach__c o) {
        WCF_Volunteer_Task__c t = SYS.holding(o.Id);
        Boolean stays = !WCF_OutreachVolunteers.staysWithStaff(new List<WCF_Outreach__c>{ o }).isEmpty();
        List<Object> to = new List<Object>();
        if (!stays) for (WCF_Outreach_Volunteer__c v : SYS.volunteers()) if (v.Active__c && v.Contact__c != o.Contact__c) to.add(new Map<String, Object>{ 'personId' => v.Contact__c, 'name' => v.Contact__r.Name });
        return new Map<String, Object>{ 'id' => o.Id, 'stays' => stays, 'message' => stays ? null : WCF_OutreachVolunteers.words(o), 'volunteers' => to, 'holder' => t == null ? null : new Map<String, Object>{ 'task' => t.Id, 'personId' => t.Volunteer__r.Contact__c, 'name' => t.Volunteer__r.Contact__r.Name,
            'since' => WCF_OutreachVolunteers.day(t.CreatedDate), 'due' => WCF_Fitness.day(t.Due_On__c) } };
    }

    // =========================== writing ===========================

    /** The page closes, so an inquiry they still had is staff's alone again, and its history says so. */
    static void stopFor(Contact c) {
        for (WCF_Volunteer_Task__c t : WCF_OutreachVolunteers.openTasks(c.Id)) if (t.Inquiry__c != null) {
            SYS.save(new WCF_Volunteer_Task__c(Id = t.Id, Removed__c = true));
            WCF_OutreachVolunteers.note(t.Inquiry__c, me(), 'Taken back from ' + c.Name + ', who is no longer an outreach volunteer');
        }
        SYS.stop(c.Id);
    }

    static void give(Contact c, Map<String, Object> b) {
        WCF_Volunteer_Task__c t = WCF_OutreachVolunteers.task(b);
        put(c.Id, t, b.get('key'));
    }
    /** Saves a task from WCF. False when this same press already saved it. */
    static Boolean put(Id cid, WCF_Volunteer_Task__c t, Object rawKey) {
        String key = WCF_SaveOnce.key(rawKey, UserInfo.getUserId());
        if (key == null) throw WCF_Fitness.stop(400, 'bad_details');
        WCF_SaveOnce.hold(key, cid);
        if (SYS.has(key)) return false;
        WCF_Outreach_Volunteer__c v = WCF_OutreachVolunteers.record(cid);
        if (v == null || !v.Active__c) throw WCF_Fitness.stop(409, 'not_named');
        t.Volunteer__c = v.Id;
        t.From_WCF__c = true;
        t.Save_Key__c = key;
        SYS.save(t);
        return true;
    }

    static Map<String, Object> hand(Map<String, Object> b) {
        WCF_Outreach__c o = followUp(b.get('outreach'));
        Contact c = person(b.get('id'));
        SYS.hold(o.Id);
        WCF_Volunteer_Task__c has = SYS.holding(o.Id);
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key != null && SYS.has(key)) return whoHas(o);
        if (has != null) throw WCF_Fitness.stop(409, 'with_volunteer');
        // The person's own inquiry, and anyone who stays with staff: said the same way, so the answer never tells a reader about a program.
        if (o.Contact__c == c.Id || !WCF_OutreachVolunteers.staysWithStaff(new List<WCF_Outreach__c>{ o }).isEmpty()) throw WCF_Fitness.stop(409, 'stays');
        WCF_Volunteer_Task__c t = new WCF_Volunteer_Task__c(Inquiry__c = o.Id, Title__c = TITLES.get(o.Reason__c), Details__c = WCF_Fitness.text(b.get('details'), WCF_OutreachVolunteers.DETAILS_MAX), Due_On__c = WCF_OutreachVolunteers.due(b.get('due')));
        if (put(c.Id, t, b.get('key'))) WCF_OutreachVolunteers.note(o.Id, me(), 'Handed to ' + c.Name + ', outreach volunteer');
        return whoHas(o);
    }
    static final Map<String, String> TITLES = new Map<String, String>{ 'Website Inquiry' => 'Answer a website inquiry', 'Partnership Inquiry' => 'Answer a partner inquiry', 'Volunteer Application' => 'Welcome someone who offered to volunteer' };

    static Contact takeBack(Map<String, Object> b) {
        WCF_Volunteer_Task__c t = SYS.task(WCF_Fitness.idOf(b.get('task'), WCF_Volunteer_Task__c.SObjectType));
        if (t == null) throw WCF_Fitness.stop(404, 'not_found');
        Contact c = known(t.Volunteer__r.Contact__c);
        if (!t.From_WCF__c || t.Done_On__c != null || t.Removed__c) throw WCF_Fitness.stop(409, 'task_gone');
        SYS.save(new WCF_Volunteer_Task__c(Id = t.Id, Removed__c = true));
        if (t.Inquiry__c != null) WCF_OutreachVolunteers.note(t.Inquiry__c, me(), 'Taken back from ' + c.Name);
        return c;
    }
    static Contact handled(Map<String, Object> b) {
        WCF_Volunteer_Outreach__c e = SYS.record(WCF_Fitness.idOf(b.get('record'), WCF_Volunteer_Outreach__c.SObjectType));
        if (e == null || !e.Wants_WCF__c || e.Removed__c) throw WCF_Fitness.stop(404, 'not_found');
        Contact c = known(e.Volunteer__r.Contact__c);
        if (e.Handled_On__c == null) SYS.save(new WCF_Volunteer_Outreach__c(Id = e.Id, Handled_On__c = System.now(), Handled_By__c = UserInfo.getUserId()));
        return c;
    }

    // =========================== the checks ===========================

    static String me() { return UserInfo.getName(); }

    static Contact person(Object raw) {
        Id p = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (p == null) throw WCF_Fitness.stop(400, 'bad_request');
        return known(p);
    }
    /** Someone the signed-in person can see, and never themselves. */
    static Contact known(Id p) {
        List<Contact> cs = [SELECT Id, Name, Email FROM Contact WHERE Id = :p WITH USER_MODE LIMIT 1];
        if (cs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        if (WCF_AppSafety.isOwn(p)) throw WCF_Fitness.stop(403, 'own_record');
        return cs[0];
    }
    /** An inquiry the signed-in person may work, by the same checks as recording an outreach on it. */
    static WCF_Outreach__c followUp(Object raw) {
        Id oid = WCF_Fitness.idOf(raw, WCF_Outreach__c.SObjectType);
        if (oid == null) throw WCF_Fitness.stop(400, 'bad_request');
        WCF_Outreach__c o = WCF_AppApi.canEdit(oid) ? WCF_AppApi.loadAsUser(oid) : null;
        if (o == null || WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) throw WCF_Fitness.stop(403, 'forbidden');
        return WCF_OutreachVolunteers.followUp(oid);
    }

    /** No permission set opens these objects. Every caller has passed the check for what it asks. */
    without sharing class Rows {
        List<WCF_Outreach_Volunteer__c> volunteers() {
            return [SELECT Contact__c, Contact__r.Name, Active__c, Since__c, Ended_On__c FROM WCF_Outreach_Volunteer__c WHERE Contact__c != null ORDER BY Active__c DESC, Contact__r.LastName, Contact__r.FirstName, CreatedDate DESC LIMIT 500];
        }
        List<WCF_Volunteer_Task__c> open(Set<Id> people) {
            return [SELECT Volunteer__r.Contact__c, Due_On__c, Inquiry__c FROM WCF_Volunteer_Task__c WHERE Volunteer__r.Contact__c IN :people AND Done_On__c = null AND Removed__c = false
                AND (Inquiry__c = null OR Inquiry__r.Status__c NOT IN :WCF_OutreachVolunteers.FINISHED) LIMIT 5000];
        }
        List<AggregateResult> recent(Set<Id> people, Date since) {
            return [SELECT Volunteer__r.Contact__c who, COUNT(Id) n FROM WCF_Volunteer_Outreach__c WHERE Volunteer__r.Contact__c IN :people AND Removed__c = false AND Day__c >= :since GROUP BY Volunteer__r.Contact__c];
        }
        List<AggregateResult> lastDays(Set<Id> people) {
            return [SELECT Volunteer__r.Contact__c who, MAX(Day__c) latest FROM WCF_Volunteer_Outreach__c WHERE Volunteer__r.Contact__c IN :people AND Removed__c = false GROUP BY Volunteer__r.Contact__c];
        }
        /** Asked and not followed up on yet, the longest wait first. Also from someone who has stopped since. */
        List<WCF_Volunteer_Outreach__c> asks(Integer max) {
            return [SELECT Id, Day__c, How__c, Kind__c, Who__c, People__c, Result__c, Notes__c, Wants_WCF__c, Reach__c, Handled_On__c, Task__c, Task__r.Title__c, Task__r.Inquiry__c, CreatedDate, Volunteer__r.Contact__c, Volunteer__r.Contact__r.Name
                FROM WCF_Volunteer_Outreach__c WHERE Wants_WCF__c = true AND Handled_On__c = null AND Removed__c = false AND Volunteer__r.Contact__c != null ORDER BY CreatedDate ASC LIMIT :max];
        }
        Integer countAsks() { return [SELECT COUNT() FROM WCF_Volunteer_Outreach__c WHERE Wants_WCF__c = true AND Handled_On__c = null AND Removed__c = false AND Volunteer__r.Contact__c != null]; }
        WCF_Volunteer_Outreach__c record(Id id) {
            List<WCF_Volunteer_Outreach__c> es = [SELECT Id, Wants_WCF__c, Handled_On__c, Removed__c, Volunteer__r.Contact__c FROM WCF_Volunteer_Outreach__c WHERE Id = :id];
            return es.isEmpty() ? null : es[0];
        }
        WCF_Volunteer_Task__c task(Id id) {
            List<WCF_Volunteer_Task__c> ts = [SELECT Id, From_WCF__c, Inquiry__c, Done_On__c, Removed__c, Volunteer__r.Contact__c FROM WCF_Volunteer_Task__c WHERE Id = :id];
            return ts.isEmpty() ? null : ts[0];
        }
        /** The open task that has this inquiry, while its volunteer is still named. */
        WCF_Volunteer_Task__c holding(Id oid) {
            List<WCF_Volunteer_Task__c> ts = [SELECT Id, Due_On__c, CreatedDate, Volunteer__r.Contact__c, Volunteer__r.Contact__r.Name FROM WCF_Volunteer_Task__c
                WHERE Inquiry__c = :oid AND Done_On__c = null AND Removed__c = false AND Volunteer__r.Active__c = true LIMIT 1];
            return ts.isEmpty() ? null : ts[0];
        }
        /** Two people handing over the same inquiry at once take turns. */
        void hold(Id oid) { List<WCF_Outreach__c> os = [SELECT Id FROM WCF_Outreach__c WHERE Id = :oid FOR UPDATE]; }
        Boolean has(String key) { return [SELECT COUNT() FROM WCF_Volunteer_Task__c WHERE Save_Key__c = :key] > 0; }
        void save(SObject row) { if (row.Id == null) insert row; else update row; }
        /** Named, or named again: the same record goes on, so what they recorded before is still theirs. */
        void name(Id cid) {
            List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
            WCF_Outreach_Volunteer__c v = WCF_OutreachVolunteers.record(cid);
            if (v != null && v.Active__c) return;
            WCF_Outreach_Volunteer__c now = v == null ? new WCF_Outreach_Volunteer__c(Contact__c = cid) : new WCF_Outreach_Volunteer__c(Id = v.Id);
            now.Active__c = true;
            now.Since__c = WCF_Fitness.today();
            now.Ended_On__c = null;
            save(now);
        }
        /** Every active one: two can hang on one person after a record merge. */
        void stop(Id cid) {
            List<WCF_Outreach_Volunteer__c> vs = [SELECT Id FROM WCF_Outreach_Volunteer__c WHERE Contact__c = :cid AND Active__c = true];
            for (WCF_Outreach_Volunteer__c v : vs) { v.Active__c = false; v.Ended_On__c = WCF_Fitness.today(); }
            update vs;
        }
    }
}
