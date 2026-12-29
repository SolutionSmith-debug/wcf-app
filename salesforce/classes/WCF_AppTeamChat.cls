/**
 * WCF_AppTeamChat: Team chat, where staff write to each other in the app's Team Room (Seth and A.J., Dec 28 2026). A message
 * goes to everyone, to a responsibility (a track, or leadership) or to one person, and can ask for something to be done.
 *
 *   GET  /services/apexrest/wcfapp/v1/team-chat/list?show=all|board|me|asked|done&n=   messages with their answers, newest talk first
 *   GET  /services/apexrest/wcfapp/v1/team-chat/news                             how many things are new for the signed-in person
 *   POST .../post   {to, person, text, todo, due, key}    write one
 *   POST .../reply  {id, text, key}                       answer one
 *   POST .../task   {id, text, due, key}                  add something to do to a talk
 *   POST .../done   {id, done}                            check off something to do, or open it again
 *   POST .../remove {id}                                  take back one's own words
 *   POST .../read   {at, board}                           the newest thing they have seen, on the All staff board or in the rest
 *
 * Who sees a message: its writer; for "person", that person too; for a track, whoever is on it, and leadership (people on no
 * track, WCF_AppTracks); for "leadership", leadership; for "everyone", all staff with the app. Its answers go with it. One
 * someone may not see answers like one that isn't there. The ones to everyone are the All staff board: a list of their own
 * ("board"), never in "all", and how far someone has read is kept for each of the two.
 *
 * Something to do is the message itself, or a line added under it (a post with To_Do__c). It waits on whoever the talk is to;
 * between two people, on the one who didn't ask. Whoever sees it can check it off or open it again, and each time is kept with
 * the name (WCF_Team_Step__c).
 *
 * No permission set opens the three objects, so the inner class reads and writes them in system mode, and "mine" below is on
 * every read. The answer to a new ask carries "tell": the work addresses the app may write to. The app never passes those on
 * to the browser, and that email never says what was asked. What someone takes back is deleted; a message with answers under
 * it keeps an empty place until they are gone too. Never an agent tool.
 * Contract mirrored in the app's worker/team-chat.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/team-chat/*')
global with sharing class WCF_AppTeamChat {
    public static final String EVERYONE = 'everyone', LEADERSHIP = 'leadership', PERSON = 'person';
    static final Integer TEXT_MAX = 2000, MOST = 300, ANSWERS_MOST = 1000, ANSWERS_EACH = 200, TASKS_EACH = 50, STEPS_MOST = 2000, DUE_DAYS = 366, NEW_DAYS = 7, ONE_EMAIL_MINUTES = 60;
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'list' && r != 'news') throw WCF_AppNextClass.stop(404, 'not_found');
            if (r == 'news') { WCF_AppNextClass.send(200, new Map<String, Object>{ 'news' => SYS.news().all() }); return; }
            String show = req.params.get('show'), n = req.params.get('n');
            if (!new Set<String>{ 'all', 'board', 'me', 'asked', 'done' }.contains(show) || n == null || !Pattern.matches('[1-9][0-9]{0,2}', n) || Integer.valueOf(n) > MOST) throw WCF_AppNextClass.stop(400, 'bad_request');
            WCF_AppNextClass.send(200, everything(show, Integer.valueOf(n)));
        } catch (Exception e) { WCF_AppNextClass.failed('team-chat GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            if (!new Set<String>{ 'post', 'reply', 'task', 'done', 'remove', 'read' }.contains(r)) throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            if (r == 'post') WCF_AppNextClass.send(200, write(b));
            else if (r == 'reply') WCF_AppNextClass.send(200, answer(b));
            else if (r == 'task') WCF_AppNextClass.send(200, addTask(b));
            else if (r == 'done') WCF_AppNextClass.send(200, mark(b));
            else if (r == 'remove') WCF_AppNextClass.send(200, takeBack(b));
            else WCF_AppNextClass.send(200, seen(b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('team-chat POST', e);
        }
    }

    // =========================== reading ===========================

    static Map<String, Object> everything(String show, Integer n) {
        Map<String, Object> out = new Map<String, Object>{ 'people' => people(), 'track' => WCF_AppTracks.mine(), 'tasks' => new List<Object>() };
        Integer total = SYS.count(show);
        News fresh = SYS.news();
        out.putAll(new Map<String, Object>{ 'total' => total, 'waiting' => show == 'me' ? total : SYS.count('me'), 'news' => fresh.all(), 'board' => board(show == 'board' ? total : SYS.count('board'), fresh.board) });
        if (show == 'all' || show == 'board') {
            out.putAll(new Map<String, Object>{ 'threads' => threads(SYS.tops(show, n)) });
            return out;
        }
        // The other lists are of things to do, in order, each with the talk it is in.
        Set<Id> talks = new Set<Id>();
        List<Object> ids = new List<Object>();
        for (WCF_Team_Post__c p : SYS.tasks(show, n)) { ids.add(p.Id); talks.add(p.Parent__c == null ? p.Id : p.Parent__c); }
        out.putAll(new Map<String, Object>{ 'tasks' => ids, 'threads' => threads(SYS.talks(talks)) });
        return out;
    }

    /** How much is new to someone: on the All staff board, and in the rest. */
    class News {
        Integer board = 0, rest = 0;
        Integer all() { return board + rest; }
    }

    /** The All staff board from outside: how much is on it, how much of it is new, and who wrote last. Never the words. */
    static Map<String, Object> board(Integer total, Integer fresh) {
        WCF_Team_Post__c last = SYS.lastOnBoard();
        return new Map<String, Object>{ 'total' => total, 'news' => fresh, 'who' => last == null ? null : last.CreatedBy.Name, 'mine' => last != null && last.CreatedById == UserInfo.getUserId(), 'at' => last == null ? null : iso(last.CreatedDate) };
    }

    /** Who can be written to: everyone with the app but the person asking, with their track. */
    static List<Object> people() {
        List<Object> out = new List<Object>();
        for (Object o : WCF_AppStaff.everyone()) {
            Map<String, Object> p = (Map<String, Object>) o;
            if (p.get('me') != true) out.add(new Map<String, Object>{ 'id' => p.get('id'), 'name' => p.get('name'), 'track' => p.get('track') });
        }
        return out;
    }

    static List<Object> threads(List<WCF_Team_Post__c> tops) {
        Map<Id, List<Object>> under = new Map<Id, List<Object>>();
        Map<Id, Integer> total = SYS.howMany(tops);
        for (WCF_Team_Post__c a : SYS.answers(tops)) {
            if (!under.containsKey(a.Parent__c)) under.put(a.Parent__c, new List<Object>());
            List<Object> so = under.get(a.Parent__c);
            if (so.isEmpty()) so.add(said(a)); else so.add(0, said(a));   // newest came first: turn them round. add(0) fails on an empty list
        }
        Map<Id, List<Object>> todo = tasksUnder(tops);
        List<Object> out = new List<Object>();
        for (WCF_Team_Post__c p : tops) {
            Map<String, Object> t = said(p);
            t.putAll(new Map<String, Object>{ 'to' => p.Audience__c, 'personId' => p.Person__c, 'person' => p.Person__c == null ? null : p.Person__r.Name, 'removed' => p.Removed__c,
                'tasks' => todo.containsKey(p.Id) ? todo.get(p.Id) : new List<Object>(), 'lastOn' => iso(p.Last_On__c),
                'answers' => under.containsKey(p.Id) ? under.get(p.Id) : new List<Object>(), 'answered' => total.containsKey(p.Id) ? total.get(p.Id) : 0 });
            out.add(t);
        }
        return out;
    }
    /** What there is to do in each talk: the message itself first, then what was added, oldest first, each with who checked it off or opened it again. */
    static Map<Id, List<Object>> tasksUnder(List<WCF_Team_Post__c> tops) {
        List<WCF_Team_Post__c> all = new List<WCF_Team_Post__c>();
        for (WCF_Team_Post__c p : tops) if (p.To_Do__c && !p.Removed__c) all.add(p);
        all.addAll(SYS.added(tops));
        Map<Id, List<Object>> steps = new Map<Id, List<Object>>(), out = new Map<Id, List<Object>>();
        for (WCF_Team_Step__c s : SYS.steps(all)) {
            if (!steps.containsKey(s.Post__c)) steps.put(s.Post__c, new List<Object>());
            steps.get(s.Post__c).add(new Map<String, Object>{ 'who' => s.CreatedBy.Name, 'at' => iso(s.CreatedDate), 'done' => s.Done__c });
        }
        for (WCF_Team_Post__c p : all) {
            Id talk = p.Parent__c == null ? p.Id : p.Parent__c;
            Map<String, Object> t = said(p);
            t.putAll(new Map<String, Object>{ 'due' => p.Due_On__c == null ? null : String.valueOf(p.Due_On__c), 'doneOn' => iso(p.Done_On__c), 'doneBy' => p.Done_By__c == null ? null : p.Done_By__r.Name,
                'steps' => steps.containsKey(p.Id) ? steps.get(p.Id) : new List<Object>() });
            if (!out.containsKey(talk)) out.put(talk, new List<Object>());
            out.get(talk).add(t);
        }
        return out;
    }
    static Map<String, Object> said(WCF_Team_Post__c p) {
        return new Map<String, Object>{ 'id' => p.Id, 'who' => p.CreatedBy.Name, 'mine' => p.CreatedById == UserInfo.getUserId(), 'text' => p.Removed__c ? null : p.Body__c, 'at' => iso(p.CreatedDate) };
    }
    static Map<String, Object> one(Id id) {
        return new Map<String, Object>{ 'thread' => threads(new List<WCF_Team_Post__c>{ SYS.top(id, false) })[0] };
    }

    /** For My work (WCF_AppTodo): what someone asked of this person, or of what they look after. Who asked and since when, never the words. */
    public static List<Object> waiting() {
        List<Object> rows = new List<Object>();
        for (WCF_Team_Post__c p : SYS.tasks('me', 200))
            rows.add(new Map<String, Object>{ 'id' => p.Id, 'who' => p.CreatedBy.Name, 'to' => p.Parent__c == null ? p.Audience__c : p.Parent__r.Audience__c, 'since' => p.CreatedDate.format('yyyy-MM-dd', 'America/New_York'), 'due' => p.Due_On__c == null ? null : String.valueOf(p.Due_On__c) });
        return rows;
    }

    // =========================== writing ===========================

    static Map<String, Object> write(Map<String, Object> b) {
        only(b, new Set<String>{ 'to', 'person', 'text', 'todo', 'due', 'key' });
        String to = b.get('to') instanceof String ? (String) b.get('to') : '', key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key == null || !(b.get('todo') instanceof Boolean) || (to != EVERYONE && to != LEADERSHIP && to != PERSON && !WCF_AppTracks.PERMS.containsKey(to))) throw WCF_AppNextClass.stop(400, 'bad_request');
        Boolean todo = (Boolean) b.get('todo');
        // An ask that everyone has is an ask nobody has.
        if (todo && to == EVERYONE) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Team_Post__c had = SYS.byKey(key);
        if (had != null) return one(had.Id);
        Id whom = null;
        if (to == PERSON) {
            whom = WCF_AppNextClass.toId(b.get('person'), User.SObjectType);
            if (whom == null || whom == UserInfo.getUserId() || WCF_AppStaff.nameOf(whom) == null) throw WCF_AppNextClass.stop(409, 'bad_person');
        } else if (b.get('person') != null) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Team_Post__c p = new WCF_Team_Post__c(Audience__c = to, Person__c = whom, Body__c = words(b.get('text')), To_Do__c = todo, Due_On__c = dueOf(b.get('due'), todo), Last_On__c = System.now(), Save_Key__c = key);
        SYS.add(p);
        Map<String, Object> out = one(p.Id);
        if (todo) out.put('tell', SYS.addresses(recipients(to, whom)));
        return out;
    }

    static Map<String, Object> answer(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'text', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Team_Post__c p = SYS.top(idOf(b.get('id')), true);
        WCF_Team_Post__c had = SYS.byKey(key);
        if (had == null) {
            if (p.Removed__c) throw WCF_AppNextClass.stop(409, 'gone');
            if (SYS.under(p.Id, false) >= ANSWERS_EACH) throw WCF_AppNextClass.stop(409, 'full');
            SYS.add(new WCF_Team_Post__c(Parent__c = p.Id, Body__c = words(b.get('text')), Save_Key__c = key));
            SYS.save(new WCF_Team_Post__c(Id = p.Id, Last_On__c = System.now()));
        } else if (had.Parent__c != p.Id) throw WCF_AppNextClass.stop(400, 'bad_request');
        return one(p.Id);
    }

    /** One more thing to do in a talk that is there already. Like an ask, never in one that is to everyone. */
    static Map<String, Object> addTask(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'text', 'due', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Team_Post__c p = SYS.top(idOf(b.get('id')), true);
        if (p.Audience__c == EVERYONE) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Team_Post__c had = SYS.byKey(key);
        if (had != null) {
            if (had.Parent__c != p.Id) throw WCF_AppNextClass.stop(400, 'bad_request');
            return one(p.Id);
        }
        if (p.Removed__c) throw WCF_AppNextClass.stop(409, 'gone');
        if (SYS.under(p.Id, true) >= TASKS_EACH) throw WCF_AppNextClass.stop(409, 'full');
        // Several added one after the other are one email, not one each.
        Boolean told = SYS.askedLately(p.Id);
        SYS.add(new WCF_Team_Post__c(Parent__c = p.Id, Body__c = words(b.get('text')), To_Do__c = true, Due_On__c = dueOf(b.get('due'), true), Save_Key__c = key));
        SYS.save(new WCF_Team_Post__c(Id = p.Id, Last_On__c = System.now()));
        Map<String, Object> out = one(p.Id);
        if (!told) out.put('tell', SYS.addresses(recipients(p.Audience__c, p.Person__c == UserInfo.getUserId() ? p.CreatedById : p.Person__c)));
        return out;
    }

    static Map<String, Object> mark(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'done' });
        if (!(b.get('done') instanceof Boolean)) throw WCF_AppNextClass.stop(400, 'bad_request');
        Boolean done = (Boolean) b.get('done');
        WCF_Team_Post__c p = SYS.task(idOf(b.get('id')));
        if (!p.To_Do__c || p.Removed__c) throw WCF_AppNextClass.stop(409, 'gone');
        // Two people can press it at once: the first one's name stays.
        if (done != (p.Done_On__c != null)) SYS.check(p.Id, done);
        return one(p.Parent__c == null ? p.Id : p.Parent__c);
    }

    static Map<String, Object> takeBack(Map<String, Object> b) {
        only(b, new Set<String>{ 'id' });
        SYS.takeBack(idOf(b.get('id')));
        return new Map<String, Object>{ 'ok' => true };
    }

    static Map<String, Object> seen(Map<String, Object> b) {
        only(b, new Set<String>{ 'at', 'board' });
        DateTime at = null;
        try { at = (DateTime) JSON.deserialize('"' + String.escapeSingleQuotes(String.valueOf(b.get('at'))) + '"', DateTime.class); } catch (Exception e) { at = null; }
        if (at == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        SYS.read(at > System.now() ? System.now() : at, b.get('board') == true);
        return new Map<String, Object>{ 'news' => SYS.news().all() };
    }

    /** Whose it is to do. A responsibility nobody holds falls to leadership. Never the writer. */
    static Set<Id> recipients(String to, Id whom) {
        Set<Id> out = new Set<Id>();
        if (to == PERSON) { out.add(whom); return out; }
        Set<Id> lead = new Set<Id>();
        for (Object o : WCF_AppStaff.everyone()) {
            Map<String, Object> p = (Map<String, Object>) o;
            if (p.get('track') == null) lead.add((Id) p.get('id'));
            else if (p.get('track') == to) out.add((Id) p.get('id'));
        }
        if (to == LEADERSHIP || out.isEmpty()) out = lead;
        out.remove(UserInfo.getUserId());
        return out;
    }

    // =========================== plumbing ===========================

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static String words(Object raw) {
        String t = raw instanceof String && ((String) raw).length() <= TEXT_MAX ? WCF_MemberEvents.text((String) raw, TEXT_MAX) : null;
        if (t == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        return t;
    }
    static Date dueOf(Object raw, Boolean todo) {
        if (raw == null) return null;
        Date d = null;
        if (todo && raw instanceof String && Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        Date today = WCF_AppApi.todayEt();
        if (d == null || String.valueOf(d) != (String) raw || d < today || d > today.addDays(DUE_DAYS)) throw WCF_AppNextClass.stop(400, 'bad_date');
        return d;
    }
    static Id idOf(Object raw) {
        Id i = WCF_AppNextClass.toId(raw, WCF_Team_Post__c.SObjectType);
        if (i == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        return i;
    }
    /** To the millisecond, so "read up to here" never counts the newest message as new again. */
    static String iso(DateTime d) { return d == null ? null : d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/team-chat/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the three objects. */
    without sharing class Rows {
        final String FIELDS = 'SELECT Id, Parent__c, CreatedById, CreatedBy.Name, CreatedDate, Body__c, Audience__c, Person__c, Person__r.Name, To_Do__c, Due_On__c, Done_On__c, Done_By__c, Done_By__r.Name, '
            + 'Removed__c, Last_On__c, Parent__r.Audience__c FROM WCF_Team_Post__c ';

        /** The messages the signed-in person may see. at: '' for the message itself, 'Parent__r.' from one of its answers. */
        String mine(String at) {
            return '(' + at + 'CreatedById = \'' + UserInfo.getUserId() + '\' OR ' + at + 'Person__c = \'' + UserInfo.getUserId() + '\' OR ' + at + 'Audience__c IN (' + quoted(audiences()) + '))';
        }
        /** Everyone's, and what they look after. Leadership looks after all of it. Never "person": that is by name alone. */
        Set<String> audiences() {
            Set<String> out = new Set<String>{ EVERYONE };
            if (WCF_AppTracks.held().isEmpty()) { out.add(LEADERSHIP); out.addAll(WCF_AppTracks.PERMS.keySet()); }
            else out.addAll(WCF_AppTracks.held());
            return out;
        }
        /** Whose asks wait on them: their own tracks', or leadership's with the ones of a track nobody is on. */
        Set<String> theirs() {
            if (!WCF_AppTracks.held().isEmpty()) return WCF_AppTracks.held();
            Set<String> out = new Set<String>{ LEADERSHIP }, manned = new Set<String>();
            for (Object o : WCF_AppStaff.everyone()) manned.add((String) ((Map<String, Object>) o).get('track'));
            for (String t : WCF_AppTracks.PERMS.keySet()) if (!manned.contains(t)) out.add(t);
            return out;
        }
        /** Our own fixed words only. */
        String quoted(Set<String> xs) { return '\'' + String.join(new List<String>(xs), '\',\'') + '\''; }

        /** 'board': the talks to everyone. 'all': every other talk. The rest: things to do, whether the message itself or a line added under it. */
        String wanted(String show) {
            if (show == 'all' || show == 'board') return 'WHERE Parent__c = null AND Audience__c ' + (show == 'board' ? '=' : '!=') + ' \'' + EVERYONE + '\' AND ' + mine('');
            return 'WHERE To_Do__c = true AND Removed__c = false AND Done_On__c ' + (show == 'done' ? '!=' : '=') + ' null' + (show == 'asked' ? ' AND CreatedById = \'' + UserInfo.getUserId() + '\'' : '')
                + ' AND ((Parent__c = null AND ' + mine('') + forMe(show, '') + ') OR (Parent__c != null AND ' + mine('Parent__r.') + forMe(show, 'Parent__r.') + '))';
        }
        /** Between two people it waits on the one who didn't ask. */
        String forMe(String show, String at) {
            return show != 'me' ? '' : ' AND ((' + at + 'Audience__c = \'' + PERSON + '\' AND CreatedById != \'' + UserInfo.getUserId() + '\') OR ' + at + 'Audience__c IN (' + quoted(theirs()) + '))';
        }
        List<WCF_Team_Post__c> tops(String show, Integer n) { return Database.query(FIELDS + wanted(show) + ' ORDER BY Last_On__c DESC NULLS LAST, Id DESC LIMIT :n'); }
        List<WCF_Team_Post__c> tasks(String show, Integer n) {
            // What waits on someone goes by the day it's needed, then the longest wait.
            return Database.query(FIELDS + wanted(show) + ' ORDER BY ' + (show == 'done' ? 'Done_On__c DESC' : 'Due_On__c ASC NULLS LAST, CreatedDate ASC') + ', Id DESC LIMIT :n');
        }
        /** The talks some things to do are in. Whoever sees one sees the other. */
        List<WCF_Team_Post__c> talks(Set<Id> ids) { return Database.query(FIELDS + 'WHERE Id IN :ids AND Parent__c = null AND ' + mine('')); }
        Integer count(String show) { return Database.countQuery('SELECT COUNT() FROM WCF_Team_Post__c ' + wanted(show)); }

        /** What was added under these talks, oldest first. */
        List<WCF_Team_Post__c> added(List<WCF_Team_Post__c> tops) {
            Set<Id> under = new Map<Id, WCF_Team_Post__c>(tops).keySet();
            return Database.query(FIELDS + 'WHERE Parent__c IN :under AND To_Do__c = true AND Removed__c = false ORDER BY CreatedDate ASC, Id ASC LIMIT 5000');
        }
        List<WCF_Team_Step__c> steps(List<WCF_Team_Post__c> tasks) {
            List<WCF_Team_Step__c> newest = [SELECT Post__c, Done__c, CreatedBy.Name, CreatedDate FROM WCF_Team_Step__c WHERE Post__c IN :tasks ORDER BY CreatedDate DESC, Id DESC LIMIT :STEPS_MOST], out = new List<WCF_Team_Step__c>();
            for (Integer i = newest.size() - 1; i >= 0; i--) out.add(newest[i]);
            return out;
        }
        Integer under(Id talk, Boolean todo) { return [SELECT COUNT() FROM WCF_Team_Post__c WHERE Parent__c = :talk AND To_Do__c = :todo]; }
        /** This person asked for something in this talk within the hour, so its email has gone already. */
        Boolean askedLately(Id talk) {
            DateTime since = System.now().addMinutes(-ONE_EMAIL_MINUTES);
            return [SELECT COUNT() FROM WCF_Team_Post__c WHERE (Id = :talk OR Parent__c = :talk) AND To_Do__c = true AND CreatedById = :UserInfo.getUserId() AND CreatedDate >= :since] > 0;
        }
        /** Something to do, held for a change: the message itself or a line under it, in a talk they may see. */
        WCF_Team_Post__c task(Id id) {
            List<WCF_Team_Post__c> held = [SELECT Id FROM WCF_Team_Post__c WHERE Id = :id LIMIT 1 FOR UPDATE];
            List<WCF_Team_Post__c> ps = Database.query(FIELDS + 'WHERE Id = :id AND ((Parent__c = null AND ' + mine('') + ') OR (Parent__c != null AND ' + mine('Parent__r.') + '))');
            if (ps.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return ps[0];
        }
        void check(Id id, Boolean done) {
            update new WCF_Team_Post__c(Id = id, Done_On__c = done ? System.now() : null, Done_By__c = done ? UserInfo.getUserId() : null);
            insert new WCF_Team_Step__c(Post__c = id, Done__c = done);
        }

        WCF_Team_Post__c top(Id id, Boolean toChange) {
            // CreatedBy.Name and FOR UPDATE can't go in one query, so the row is held first.
            if (toChange) { List<WCF_Team_Post__c> held = [SELECT Id FROM WCF_Team_Post__c WHERE Id = :id LIMIT 1 FOR UPDATE]; }
            List<WCF_Team_Post__c> ps = Database.query(FIELDS + 'WHERE Id = :id AND Parent__c = null AND ' + mine(''));
            if (ps.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return ps[0];
        }
        /** One's own words, also after a change of track. The message above is held, so no answer can come in at the same moment. */
        void takeBack(Id id) {
            List<WCF_Team_Post__c> ps = [SELECT Id, Parent__c FROM WCF_Team_Post__c WHERE Id = :id AND CreatedById = :UserInfo.getUserId() AND Removed__c = false];
            if (ps.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            Id topId = ps[0].Parent__c == null ? id : ps[0].Parent__c;
            List<WCF_Team_Post__c> held = [SELECT Id, Removed__c FROM WCF_Team_Post__c WHERE Id = :topId FOR UPDATE];
            Integer others = [SELECT COUNT() FROM WCF_Team_Post__c WHERE Parent__c = :topId AND Id != :id];
            if (ps[0].Parent__c == null && others > 0) { update new WCF_Team_Post__c(Id = id, Removed__c = true, Body__c = null); return; }
            delete ps;
            if (ps[0].Parent__c != null && others == 0 && !held.isEmpty() && held[0].Removed__c) delete held;
        }
        WCF_Team_Post__c byKey(String key) {
            List<WCF_Team_Post__c> ps = [SELECT Id, Parent__c FROM WCF_Team_Post__c WHERE Save_Key__c = :key];
            return ps.isEmpty() ? null : ps[0];
        }
        List<WCF_Team_Post__c> answers(List<WCF_Team_Post__c> tops) {
            Integer most = ANSWERS_MOST;
            Set<Id> under = new Map<Id, WCF_Team_Post__c>(tops).keySet();
            return Database.query(FIELDS + 'WHERE Parent__c IN :under AND To_Do__c = false ORDER BY CreatedDate DESC, Id DESC LIMIT :most');
        }
        Map<Id, Integer> howMany(List<WCF_Team_Post__c> tops) {
            Map<Id, Integer> out = new Map<Id, Integer>();
            for (AggregateResult a : [SELECT Parent__c p, COUNT(Id) n FROM WCF_Team_Post__c WHERE Parent__c IN :tops AND To_Do__c = false GROUP BY Parent__c]) out.put((Id) a.get('p'), (Integer) a.get('n'));
            return out;
        }

        /** The newest thing on the All staff board that is still there. */
        WCF_Team_Post__c lastOnBoard() {
            List<WCF_Team_Post__c> ps = [SELECT CreatedById, CreatedBy.Name, CreatedDate FROM WCF_Team_Post__c WHERE Removed__c = false AND (Audience__c = :EVERYONE OR Parent__r.Audience__c = :EVERYONE) ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
            return ps.isEmpty() ? null : ps[0];
        }

        /**
         * Written by someone else since they last looked, on the board and in the rest, in one question. Someone who never looked
         * gets the last week. Until they open the board, it goes by the rest.
         */
        News news() {
            Id me = UserInfo.getUserId();
            List<WCF_Team_Read__c> r = [SELECT Read_On__c, Board_Read_On__c FROM WCF_Team_Read__c WHERE User_Key__c = :String.valueOf(me)];
            DateTime rest = r.isEmpty() || r[0].Read_On__c == null ? System.now().addDays(-NEW_DAYS) : r[0].Read_On__c;
            DateTime board = r.isEmpty() || r[0].Board_Read_On__c == null ? rest : r[0].Board_Read_On__c;
            News out = new News();
            for (AggregateResult a : Database.query('SELECT Audience__c a, Parent__r.Audience__c p, COUNT(Id) n FROM WCF_Team_Post__c WHERE Removed__c = false AND CreatedById != :me'
                + ' AND ((Parent__c = null AND ' + since('') + mine('') + ') OR (Parent__c != null AND ' + since('Parent__r.') + mine('Parent__r.') + ')) GROUP BY Audience__c, Parent__r.Audience__c')) {
                if (a.get('a') == EVERYONE || a.get('p') == EVERYONE) out.board += (Integer) a.get('n'); else out.rest += (Integer) a.get('n');
            }
            return out;
        }
        /** Later than the time that goes with where it was written: :board or :rest, in news(). */
        String since(String at) {
            return '((' + at + 'Audience__c = \'' + EVERYONE + '\' AND CreatedDate > :board) OR (' + at + 'Audience__c != \'' + EVERYONE + '\' AND CreatedDate > :rest)) AND ';
        }
        void read(DateTime at, Boolean onBoard) {
            String me = UserInfo.getUserId();
            List<WCF_Team_Read__c> r = [SELECT Read_On__c, Board_Read_On__c FROM WCF_Team_Read__c WHERE User_Key__c = :me];
            DateTime rest = r.isEmpty() ? null : r[0].Read_On__c, board = r.isEmpty() ? null : r[0].Board_Read_On__c;
            if (rest == null) rest = System.now().addDays(-NEW_DAYS);
            if (board == null) board = rest;   // reading one of the two never marks the other
            if (at <= (onBoard ? board : rest)) return;   // another tab is further on
            upsert new WCF_Team_Read__c(User_Key__c = me, User__c = me, Read_On__c = onBoard ? rest : at, Board_Read_On__c = onBoard ? at : board) User_Key__c;
        }

        List<String> addresses(Set<Id> people) {
            List<String> out = new List<String>();
            for (User u : [SELECT Email FROM User WHERE Id IN :people AND IsActive = true ORDER BY Id LIMIT 50]) if (u.Email != null && !out.contains(u.Email)) out.add(u.Email);
            return out;
        }
        void add(WCF_Team_Post__c p) { insert p; }
        void save(WCF_Team_Post__c p) { update p; }
    }
}
