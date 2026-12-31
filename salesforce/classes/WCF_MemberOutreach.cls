/**
 * WCF_MemberOutreach: an outreach volunteer's own page in the WCF web app (Seth, Dec 31 2026: "high-level volunteers with their own account
 * where they can record outreach and task completion without Salesforce"). Only someone staff named has it (WCF_AppOutreachVolunteers);
 * for everyone else every route answers not_named.
 *
 *   GET  /services/apexrest/wcfmemberoutreach/v1/mine?contact=<Contact Id>&terms=<version>   their tasks, what they finished, what they recorded
 *   POST .../agree   {contact, terms, wording}                      agrees to the volunteer policies in force
 *   POST .../save    {contact, terms, saveKey, id?, day, how, kind, who, people, result, notes, wants, reach, task?, finish?, next?}
 *        A new record, or with "id" one of their own changed. "task" is the task it was for, "finish" marks that one done, and "next" adds
 *        a task of their own to go back to them on that day.
 *   POST .../remove  {contact, terms, id}                           takes one of their own records off, until WCF has followed up on it
 *   POST .../task    {contact, terms, saveKey, title, details, due}  a task they add for themselves
 *   POST .../done    {contact, terms, id, done, note}
 *   POST .../drop    {contact, terms, id}                           takes one of their own tasks off, never one from WCF
 *   POST .../back    {contact, terms, id, note}                     gives an inquiry back to WCF
 *
 * They see their own only. Until they have agreed to the policies in force ("terms", which the app names) they get nothing but the version
 * they last agreed to, and every other write answers agree_first. An inquiry WCF handed over is shown by the rule in WCF_OutreachVolunteers,
 * and what they do with it goes in its history for staff. They never see that history, another volunteer or who at WCF is on something.
 * A watch phrase (WCF_Forum's list) only tells the app to show the writer the crisis lines: nothing is kept about it and nobody is told.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so it runs
 * without sharing on purpose. The app takes the Contact from the signed-in member's own session and checks it on every answer. Contract
 * mirrored in the app's worker/member-outreach.ts.
 */
@RestResource(urlMapping='/wcfmemberoutreach/v1/*')
global without sharing class WCF_MemberOutreach {
    static final String BASE = '/wcfmemberoutreach/v1/';
    static final Set<String> WRITES = new Set<String>{ 'agree', 'save', 'remove', 'task', 'done', 'drop', 'back' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = WCF_Fitness.idOf(req.params.get('contact'), Contact.SObjectType);
            if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
            named(cid);
            WCF_Fitness.send(200, mine(cid, req.params.get('terms')));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberOutreach', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!WRITES.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = WCF_Fitness.idOf(b.get('contact'), Contact.SObjectType);
            if (cid == null || !WCF_MemberEvents.termsOk(b)) throw WCF_Fitness.stop(400, 'bad_request');
            // One at a time for one person, so a double press or two windows can't get past a limit or save twice.
            if ([SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE].isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
            WCF_Outreach_Volunteer__c v = named(cid);
            if (!WCF_MemberEvents.agreed(cid, b, null)) throw WCF_Fitness.stop(409, 'agree_first');
            String said = r == 'save' ? save(v, b) : r == 'task' ? add(v, b) : r == 'done' ? finish(v, b) : r == 'back' ? giveBack(v, b) : null;
            if (r == 'remove') removeRecord(v, b);
            if (r == 'drop') drop(v, b);
            Map<String, Object> out = mine(cid, (String) b.get('terms'));
            WCF_Forum.Config cfg = WCF_Forum.config();
            out.put('support', said != null && cfg.supportNote && WCF_Forum.watched(said, cfg.phrases));
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberOutreach', e);
        }
    }

    static WCF_Outreach_Volunteer__c named(Id cid) {
        WCF_Outreach_Volunteer__c v = WCF_OutreachVolunteers.record(cid);
        if (v == null || !v.Active__c) throw WCF_Fitness.stop(403, 'not_named');
        return v;
    }

    static Map<String, Object> mine(Id cid, String terms) {
        WCF_Volunteer_Agreement__c a = WCF_MemberEvents.agreement(cid);
        Boolean ok = a != null && a.Version__c == terms;
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'agreedVersion' => a == null ? null : a.Version__c, 'agreed' => ok };
        if (!ok) return out;
        List<Object> tasks = new List<Object>(), entries = new List<Object>();
        for (WCF_Volunteer_Task__c t : open(cid).values()) tasks.add(shown(t));
        for (WCF_Volunteer_Outreach__c e : WCF_OutreachVolunteers.entries(cid)) entries.add(WCF_OutreachVolunteers.entryOut(e));
        List<Object> done = WCF_OutreachVolunteers.done(cid);
        out.putAll(new Map<String, Object>{ 'tasks' => tasks, 'done' => done, 'moreDone' => done.size() < WCF_OutreachVolunteers.doneMax ? 0 : WCF_OutreachVolunteers.doneCount(cid) - done.size(),
            'entries' => entries, 'moreEntries' => entries.size() < WCF_OutreachVolunteers.entriesMax ? 0 : WCF_OutreachVolunteers.entryCount(cid) - entries.size(), 'totals' => WCF_OutreachVolunteers.totals(cid) });
        return out;
    }

    /** Their open tasks. One with an inquiry that is no longer theirs to see (staff finished it, for one) isn't among them. */
    static Map<Id, WCF_Volunteer_Task__c> open(Id cid) {
        List<WCF_Volunteer_Task__c> ts = WCF_OutreachVolunteers.openTasks(cid);
        seen = WCF_OutreachVolunteers.inquiries(ts);
        Map<Id, WCF_Volunteer_Task__c> out = new Map<Id, WCF_Volunteer_Task__c>();
        for (WCF_Volunteer_Task__c t : ts) if (t.Inquiry__c == null || seen.containsKey(t.Inquiry__c)) out.put(t.Id, t);
        return out;
    }
    static Map<Id, Map<String, Object>> seen;
    static Map<String, Object> shown(WCF_Volunteer_Task__c t) {
        Map<String, Object> m = WCF_OutreachVolunteers.taskOut(t);
        m.put('inquiry', t.Inquiry__c == null ? null : seen.get(t.Inquiry__c));
        return m;
    }
    static WCF_Volunteer_Task__c openTask(WCF_Outreach_Volunteer__c v, Object raw) {
        Id tid = WCF_Fitness.idOf(raw, WCF_Volunteer_Task__c.SObjectType);
        if (tid == null) throw WCF_Fitness.stop(400, 'bad_request');
        WCF_Volunteer_Task__c t = open(v.Contact__c).get(tid);
        if (t == null) throw WCF_Fitness.stop(409, 'task_gone');
        return t;
    }
    static String nameOf(WCF_Outreach_Volunteer__c v) { return [SELECT Name FROM Contact WHERE Id = :v.Contact__c].Name.left(66) + ' (volunteer)'; }

    // =========================== what they recorded ===========================

    static String save(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        WCF_Volunteer_Outreach__c e = WCF_OutreachVolunteers.entry(b);
        String words = e.Who__c + ' ' + (e.Notes__c == null ? '' : e.Notes__c);
        if (b.get('id') != null) {
            if (b.get('task') != null || b.get('finish') != null || b.get('next') != null) throw WCF_Fitness.stop(400, 'bad_request');
            WCF_Volunteer_Outreach__c was = own(v, b.get('id'));
            e.Id = was.Id;
            update e;
            if (was.Task__c != null && was.Task__r.Inquiry__c != null) WCF_OutreachVolunteers.note(was.Task__r.Inquiry__c, nameOf(v), 'Corrected what they recorded. ' + line(e));
            return words;
        }
        String key = WCF_SaveOnce.key(b.get('saveKey'), v.Contact__c);
        // Sent again because the answer was lost: it is already here, and so is everything saved with it.
        if (key != null && [SELECT COUNT() FROM WCF_Volunteer_Outreach__c WHERE Save_Key__c = :key] > 0) return words;
        if ([SELECT COUNT() FROM WCF_Volunteer_Outreach__c WHERE Volunteer__r.Contact__c = :v.Contact__c AND CreatedDate > :System.now().addHours(-24)] >= WCF_OutreachVolunteers.dayLimit) throw WCF_Fitness.stop(409, 'enough');
        WCF_Volunteer_Task__c t = b.get('task') == null ? null : openTask(v, b.get('task'));
        Boolean finish = b.get('finish') == null ? false : WCF_OutreachVolunteers.flag(b.get('finish'));
        Date again = WCF_OutreachVolunteers.due(b.get('next'));
        if ((finish && t == null) || (again != null && t != null && t.Inquiry__c != null)) throw WCF_Fitness.stop(400, 'bad_request');
        e.Volunteer__c = v.Id;
        e.Task__c = t == null ? null : t.Id;
        e.Save_Key__c = key;
        insert e;
        if (finish) update new WCF_Volunteer_Task__c(Id = t.Id, Done_On__c = System.now());
        if (again != null) {
            room(v);
            insert new WCF_Volunteer_Task__c(Volunteer__c = v.Id, Title__c = ('Go back to ' + e.Who__c).left(WCF_OutreachVolunteers.TITLE_MAX), Due_On__c = again);
        }
        if (t != null && t.Inquiry__c != null) WCF_OutreachVolunteers.note(t.Inquiry__c, nameOf(v), line(e) + (finish ? ' They are done with it.' : ''));
        return words;
    }
    /** What staff read about it in the follow-up's history. */
    static String line(WCF_Volunteer_Outreach__c e) {
        return HOW_SAID.get(e.How__c) + ' on ' + DateTime.newInstance(e.Day__c, Time.newInstance(12, 0, 0, 0)).format('MMM d, yyyy') + '. ' + RESULT_SAID.get(e.Result__c) + '.'
            + (e.Notes__c == null ? '' : ' ' + e.Notes__c) + (e.Wants_WCF__c ? ' Asks WCF to follow up: ' + e.Reach__c : '');
    }
    static final Map<String, String> HOW_SAID = new Map<String, String>{ 'person' => 'Met in person', 'call' => 'Called', 'message' => 'Wrote', 'event' => 'Met at an event', 'dropoff' => 'Dropped off materials', 'other' => 'Reached out' };
    static final Map<String, String> RESULT_SAID = new Map<String, String>{ 'interested' => 'Interested', 'later' => 'Asked to hear again later', 'waiting' => 'No answer yet', 'shared' => 'Shared information', 'no' => 'Not interested' };

    static void removeRecord(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        WCF_Volunteer_Outreach__c was = own(v, b.get('id'));
        update new WCF_Volunteer_Outreach__c(Id = was.Id, Removed__c = true);
        if (was.Task__c != null && was.Task__r.Inquiry__c != null)
            WCF_OutreachVolunteers.note(was.Task__r.Inquiry__c, nameOf(v), 'Took off what they recorded for ' + DateTime.newInstance(was.Day__c, Time.newInstance(12, 0, 0, 0)).format('MMM d, yyyy'));
    }
    /** One of their own that they can still change: WCF hasn't followed up on it. */
    static WCF_Volunteer_Outreach__c own(WCF_Outreach_Volunteer__c v, Object raw) {
        Id eid = WCF_Fitness.idOf(raw, WCF_Volunteer_Outreach__c.SObjectType);
        if (eid == null) throw WCF_Fitness.stop(400, 'bad_request');
        List<WCF_Volunteer_Outreach__c> es = [SELECT Id, Day__c, Handled_On__c, Task__c, Task__r.Inquiry__c FROM WCF_Volunteer_Outreach__c WHERE Id = :eid AND Volunteer__r.Contact__c = :v.Contact__c AND Removed__c = false];
        if (es.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        if (es[0].Handled_On__c != null) throw WCF_Fitness.stop(409, 'handled');
        return es[0];
    }

    // =========================== tasks ===========================

    static void room(WCF_Outreach_Volunteer__c v) {
        if ([SELECT COUNT() FROM WCF_Volunteer_Task__c WHERE Volunteer__r.Contact__c = :v.Contact__c AND From_WCF__c = false AND Done_On__c = null AND Removed__c = false] >= WCF_OutreachVolunteers.openLimit) throw WCF_Fitness.stop(409, 'too_many');
    }
    static String add(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        WCF_Volunteer_Task__c t = WCF_OutreachVolunteers.task(b);
        String key = WCF_SaveOnce.key(b.get('saveKey'), v.Contact__c), words = t.Title__c + ' ' + (t.Details__c == null ? '' : t.Details__c);
        if (key != null && [SELECT COUNT() FROM WCF_Volunteer_Task__c WHERE Save_Key__c = :key] > 0) return words;
        room(v);
        t.Volunteer__c = v.Id;
        t.Save_Key__c = key;
        insert t;
        return words;
    }
    static String finish(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        String note = WCF_Fitness.text(b.get('note'), WCF_OutreachVolunteers.NOTE_MAX);
        if (WCF_OutreachVolunteers.flag(b.get('done'))) {
            WCF_Volunteer_Task__c t = openTask(v, b.get('id'));
            update new WCF_Volunteer_Task__c(Id = t.Id, Done_On__c = System.now(), Done_Note__c = note);
            if (t.Inquiry__c != null) WCF_OutreachVolunteers.note(t.Inquiry__c, nameOf(v), 'Marked it done' + (note == null ? '' : ': ' + note));
            return note;
        }
        // An inquiry that was finished is staff's again, so opening it again would show that person's number once more: staff hand it over.
        Id tid = WCF_Fitness.idOf(b.get('id'), WCF_Volunteer_Task__c.SObjectType);
        if (tid == null || note != null) throw WCF_Fitness.stop(400, 'bad_request');
        List<WCF_Volunteer_Task__c> ts = [SELECT Id, Inquiry__c FROM WCF_Volunteer_Task__c WHERE Id = :tid AND Volunteer__r.Contact__c = :v.Contact__c AND Done_On__c != null AND Removed__c = false];
        if (ts.isEmpty() || ts[0].Inquiry__c != null) throw WCF_Fitness.stop(409, 'task_gone');
        update new WCF_Volunteer_Task__c(Id = tid, Done_On__c = null, Done_Note__c = null);
        return null;
    }
    static void drop(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        WCF_Volunteer_Task__c t = openTask(v, b.get('id'));
        if (t.From_WCF__c) throw WCF_Fitness.stop(409, 'from_wcf');
        update new WCF_Volunteer_Task__c(Id = t.Id, Removed__c = true);
    }
    static String giveBack(WCF_Outreach_Volunteer__c v, Map<String, Object> b) {
        String note = WCF_Fitness.text(b.get('note'), WCF_OutreachVolunteers.NOTE_MAX);
        WCF_Volunteer_Task__c t = openTask(v, b.get('id'));
        if (t.Inquiry__c == null) throw WCF_Fitness.stop(400, 'bad_request');
        update new WCF_Volunteer_Task__c(Id = t.Id, Removed__c = true, Done_Note__c = note);
        WCF_OutreachVolunteers.note(t.Inquiry__c, nameOf(v), 'Gave it back to WCF' + (note == null ? '' : ': ' + note));
        return note;
    }
}
