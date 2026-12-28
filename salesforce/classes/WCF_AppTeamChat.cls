/**
 * WCF_AppTeamChat: Team chat, where staff write to each other in the app's Team Room (Seth and A.J., Dec 28 2026). A message
 * goes to everyone, to a responsibility (a track, or leadership) or to one person, and can ask for something to be done.
 *
 *   GET  /services/apexrest/wcfapp/v1/team-chat/list?show=all|me|asked|done&n=   messages with their answers, newest talk first
 *   GET  /services/apexrest/wcfapp/v1/team-chat/news                             how many things are new for the signed-in person
 *   POST .../post   {to, person, text, todo, due, key}    write one
 *   POST .../reply  {id, text, key}                       answer one
 *   POST .../done   {id, done}                            mark an ask done, or open it again
 *   POST .../remove {id}                                  take back one's own words
 *   POST .../read   {at}                                  the newest thing they have seen
 *
 * Who sees a message: its writer; for "person", that person too; for a track, whoever is on it, and leadership (people on no
 * track, WCF_AppTracks); for "leadership", leadership; for "everyone", all staff with the app. Its answers go with it. One
 * someone may not see answers like one that isn't there. Whoever sees an ask can mark it done, and the name is kept.
 *
 * No permission set opens the two objects, so the inner class reads and writes them in system mode, and "mine" below is on
 * every read. The answer to a new ask carries "tell": the work addresses the app may write to. The app never passes those on
 * to the browser, and that email never says what was asked. What someone takes back is deleted; a message with answers under
 * it keeps an empty place until they are gone too. Never an agent tool.
 * Contract mirrored in the app's worker/team-chat.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/team-chat/*')
global with sharing class WCF_AppTeamChat {
    public static final String EVERYONE = 'everyone', LEADERSHIP = 'leadership', PERSON = 'person';
    static final Integer TEXT_MAX = 2000, MOST = 300, ANSWERS_MOST = 1000, ANSWERS_EACH = 200, DUE_DAYS = 366, NEW_DAYS = 7;
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'list' && r != 'news') throw WCF_AppNextClass.stop(404, 'not_found');
            if (r == 'news') { WCF_AppNextClass.send(200, new Map<String, Object>{ 'news' => SYS.news() }); return; }
            String show = req.params.get('show'), n = req.params.get('n');
            if (!new Set<String>{ 'all', 'me', 'asked', 'done' }.contains(show) || n == null || !Pattern.matches('[1-9][0-9]{0,2}', n) || Integer.valueOf(n) > MOST) throw WCF_AppNextClass.stop(400, 'bad_request');
            WCF_AppNextClass.send(200, everything(show, Integer.valueOf(n)));
        } catch (Exception e) { WCF_AppNextClass.failed('team-chat GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            if (!new Set<String>{ 'post', 'reply', 'done', 'remove', 'read' }.contains(r)) throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            if (r == 'post') WCF_AppNextClass.send(200, write(b));
            else if (r == 'reply') WCF_AppNextClass.send(200, answer(b));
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
        List<WCF_Team_Post__c> tops = SYS.tops(show, n);
        return new Map<String, Object>{ 'people' => people(), 'track' => WCF_AppTracks.mine(), 'threads' => threads(tops), 'total' => SYS.count(show), 'waiting' => SYS.count('me') };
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
        List<Object> out = new List<Object>();
        for (WCF_Team_Post__c p : tops) {
            Map<String, Object> t = said(p);
            t.putAll(new Map<String, Object>{ 'to' => p.Audience__c, 'personId' => p.Person__c, 'person' => p.Person__c == null ? null : p.Person__r.Name, 'todo' => p.To_Do__c, 'due' => p.Due_On__c == null ? null : String.valueOf(p.Due_On__c),
                'doneOn' => iso(p.Done_On__c), 'doneBy' => p.Done_By__c == null ? null : p.Done_By__r.Name, 'removed' => p.Removed__c, 'lastOn' => iso(p.Last_On__c),
                'answers' => under.containsKey(p.Id) ? under.get(p.Id) : new List<Object>(), 'answered' => total.containsKey(p.Id) ? total.get(p.Id) : 0 });
            out.add(t);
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
        for (WCF_Team_Post__c p : SYS.tops('me', 200))
            rows.add(new Map<String, Object>{ 'id' => p.Id, 'who' => p.CreatedBy.Name, 'to' => p.Audience__c, 'since' => p.CreatedDate.format('yyyy-MM-dd', 'America/New_York'), 'due' => p.Due_On__c == null ? null : String.valueOf(p.Due_On__c) });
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
            Map<Id, Integer> n = SYS.howMany(new List<WCF_Team_Post__c>{ p });
            if (n.containsKey(p.Id) && n.get(p.Id) >= ANSWERS_EACH) throw WCF_AppNextClass.stop(409, 'full');
            SYS.add(new WCF_Team_Post__c(Parent__c = p.Id, Body__c = words(b.get('text')), Save_Key__c = key));
            SYS.save(new WCF_Team_Post__c(Id = p.Id, Last_On__c = System.now()));
        } else if (had.Parent__c != p.Id) throw WCF_AppNextClass.stop(400, 'bad_request');
        return one(p.Id);
    }

    static Map<String, Object> mark(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'done' });
        if (!(b.get('done') instanceof Boolean)) throw WCF_AppNextClass.stop(400, 'bad_request');
        Boolean done = (Boolean) b.get('done');
        WCF_Team_Post__c p = SYS.top(idOf(b.get('id')), true);
        if (!p.To_Do__c || p.Removed__c) throw WCF_AppNextClass.stop(409, 'gone');
        // Two people can press it at once: the first one's name stays.
        if (done != (p.Done_On__c != null)) SYS.save(new WCF_Team_Post__c(Id = p.Id, Done_On__c = done ? System.now() : null, Done_By__c = done ? UserInfo.getUserId() : null));
        return one(p.Id);
    }

    static Map<String, Object> takeBack(Map<String, Object> b) {
        only(b, new Set<String>{ 'id' });
        SYS.takeBack(idOf(b.get('id')));
        return new Map<String, Object>{ 'ok' => true };
    }

    static Map<String, Object> seen(Map<String, Object> b) {
        only(b, new Set<String>{ 'at' });
        DateTime at = null;
        try { at = (DateTime) JSON.deserialize('"' + String.escapeSingleQuotes(String.valueOf(b.get('at'))) + '"', DateTime.class); } catch (Exception e) { at = null; }
        if (at == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        SYS.read(at > System.now() ? System.now() : at);
        return new Map<String, Object>{ 'news' => SYS.news() };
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

    /** The only code that touches the two objects. */
    without sharing class Rows {
        final String FIELDS = 'SELECT Id, Parent__c, CreatedById, CreatedBy.Name, CreatedDate, Body__c, Audience__c, Person__c, Person__r.Name, To_Do__c, Due_On__c, Done_On__c, Done_By__c, Done_By__r.Name, '
            + 'Removed__c, Last_On__c FROM WCF_Team_Post__c ';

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

        String wanted(String show) {
            String w = 'WHERE Parent__c = null AND ' + mine('');
            if (show == 'all') return w;
            w += ' AND To_Do__c = true AND Removed__c = false AND Done_On__c ' + (show == 'done' ? '!=' : '=') + ' null';
            if (show == 'asked') w += ' AND CreatedById = \'' + UserInfo.getUserId() + '\'';
            if (show == 'me') w += ' AND (Person__c = \'' + UserInfo.getUserId() + '\' OR Audience__c IN (' + quoted(theirs()) + '))';
            return w;
        }
        List<WCF_Team_Post__c> tops(String show, Integer n) {
            // What waits on someone goes by the day it's needed, then the longest wait.
            String sorted = show == 'me' || show == 'asked' ? 'Due_On__c ASC NULLS LAST, CreatedDate ASC' : show == 'done' ? 'Done_On__c DESC' : 'Last_On__c DESC NULLS LAST';
            return Database.query(FIELDS + wanted(show) + ' ORDER BY ' + sorted + ', Id DESC LIMIT :n');
        }
        Integer count(String show) { return Database.countQuery('SELECT COUNT() FROM WCF_Team_Post__c ' + wanted(show)); }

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
            return Database.query(FIELDS + 'WHERE Parent__c IN :under ORDER BY CreatedDate DESC, Id DESC LIMIT :most');
        }
        Map<Id, Integer> howMany(List<WCF_Team_Post__c> tops) {
            Map<Id, Integer> out = new Map<Id, Integer>();
            for (AggregateResult a : [SELECT Parent__c p, COUNT(Id) n FROM WCF_Team_Post__c WHERE Parent__c IN :tops GROUP BY Parent__c]) out.put((Id) a.get('p'), (Integer) a.get('n'));
            return out;
        }

        /** Written by someone else since they last looked. Someone who never looked gets the last week. */
        Integer news() {
            Id me = UserInfo.getUserId();
            List<WCF_Team_Read__c> r = [SELECT Read_On__c FROM WCF_Team_Read__c WHERE User_Key__c = :String.valueOf(me)];
            DateTime since = r.isEmpty() || r[0].Read_On__c == null ? System.now().addDays(-NEW_DAYS) : r[0].Read_On__c;
            String w = 'SELECT COUNT() FROM WCF_Team_Post__c WHERE Removed__c = false AND CreatedDate > :since AND CreatedById != :me AND ';
            return Database.countQuery(w + 'Parent__c = null AND ' + mine('')) + Database.countQuery(w + 'Parent__c != null AND ' + mine('Parent__r.'));
        }
        void read(DateTime at) {
            String me = UserInfo.getUserId();
            List<WCF_Team_Read__c> r = [SELECT Read_On__c FROM WCF_Team_Read__c WHERE User_Key__c = :me];
            if (!r.isEmpty() && r[0].Read_On__c >= at) return;   // another tab is further on
            upsert new WCF_Team_Read__c(User_Key__c = me, User__c = me, Read_On__c = at) User_Key__c;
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
