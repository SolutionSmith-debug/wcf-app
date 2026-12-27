/**
 * WCF_MemberMessages: private messages between two members in the WCF web app (Seth, Dec 23 2026). Rules shared with
 * the community are in WCF_Forum.
 *
 *   GET  /services/apexrest/wcfmembermessages/v1/list?contact=<Contact Id>
 *        Whether messages are on here, the member's own choice, their conversations, who they can write to, who they blocked.
 *   GET  /services/apexrest/wcfmembermessages/v1/contacts?contact=<Contact Id>    coaches and alumni open to being contacted (WCF_ForumContacts)
 *   POST /services/apexrest/wcfmembermessages/v1/listed  {"contact","on","help","version"}    be on that list, or come off it
 *   POST /services/apexrest/wcfmembermessages/v1/turn    {"contact","on","version"}      take messages, or stop
 *   POST /services/apexrest/wcfmembermessages/v1/open    {"contact","version","talk"|"person","before":{"at","id"}}   read one conversation
 *   POST /services/apexrest/wcfmembermessages/v1/send    {"contact","version","talk"|"person","text","workout"}   workout = one of their own: the message keeps a copy
 *   POST /services/apexrest/wcfmembermessages/v1/report  {"contact","message","reason"}
 *   POST /services/apexrest/wcfmembermessages/v1/remove  {"contact","message"}           take back their own
 *   POST /services/apexrest/wcfmembermessages/v1/block   {"contact","person","on"}
 *
 * WHO. Two people in the same class, or two graduates (Seth, Dec 24 2026, opened to classmates: "Private messages open to
 * people still in a class, with the same turn-on step, reports and blocking graduates have"), and only two who have both
 * read how messages work and turned them on. Nobody outside a class or the graduates has messages (circles below).
 * One exception (Seth and A.J., Dec 24 2026): a coach or a graduate who said they are open to being contacted can be written to by
 * anyone in a class or finished, and that conversation then goes on between the two.
 * Someone who hasn't, who switched them off, who left the program or who blocked this member all read the same to them:
 * not in the list, and "not_taking" (409) on a message. Nobody is told they were blocked.
 *
 * THE WORDS. "version" is the version of "how messages work" the app shows today. A member who agreed to an older one
 * reads "off" (409) until they have read the new words and turned messages on again.
 *
 * FIRST MESSAGE. Until the other person answers, only one message can be waiting for them (409 wait_reply).
 *
 * WHO ELSE READS THEM. Nobody at WCF, in the app, unless one of the two reports a message: a moderator then sees that
 * message and the few before it (WCF_AppForum). A watch phrase never sends a message to anyone; if WCF has the support
 * note on, the writer alone sees the crisis lines. Members read this before they turn messages on, and the app says it
 * again where they write. The words themselves are stored in Salesforce, in private records no profile can open.
 *
 * Messages are off until a super admin switches them on, and stop if nobody moderates: a report has to reach someone.
 *
 * Called only by the "WCF App Member Service" user, so it runs without sharing on purpose: see WCF_MemberForum. Contact
 * Ids in the answers go to the app only, which seals them. Contract mirrored in the app's worker/messages.ts.
 */
@RestResource(urlMapping='/wcfmembermessages/v1/*')
global without sharing class WCF_MemberMessages {
    public static final Integer TEXT_MAX = 1000, PAGE = 50;
    @TestVisible static final Integer DAILY_MAX = 100, NEW_DAILY_MAX = 15, UNSENT_MAX = 3;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'list' && r != 'contacts') { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Id cid = WCF_Forum.contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (WCF_Forum.takenOut(cid) == null) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            WCF_Forum.send(200, r == 'list' ? lists(cid) : WCF_ForumContacts.listFor(cid));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberMessages GET ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            String r = route(req.requestURI);
            if (!new Set<String>{ 'turn', 'open', 'send', 'report', 'remove', 'block', 'listed' }.contains(r) || !req.params.isEmpty()) {
                WCF_Forum.send(404, WCF_Forum.err('not_found')); return;
            }
            Map<String, Object> b = WCF_Forum.body(req);
            Id cid = b == null ? null : WCF_Forum.contactId(b.get('contact'));
            if (cid == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (!allowed(cid)) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            // Blocking works even while messages are switched off: it also hides the person's posts.
            if (r == 'block' || (r == 'listed' && b.get('on') == false) ? !WCF_Forum.config().open : !isOn()) { WCF_Forum.send(409, WCF_Forum.err('closed')); return; }
            sp = Database.setSavepoint();
            Map<String, Object> out = r == 'turn' ? turn(cid, b) : r == 'open' ? open(cid, b) : r == 'send' ? write(cid, b)
                : r == 'report' ? report(cid, b) : r == 'remove' ? remove(cid, b) : r == 'listed' ? WCF_ForumContacts.choose(cid, b) : block(cid, b);
            out.put('contactId', cid);
            WCF_Forum.send(200, out);
        } catch (WCF_Forum.StopException s) {
            if (sp != null) Database.rollback(sp);
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberMessages POST ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    static String route(String uri) {
        String u = uri == null ? '' : uri.substringAfter('/wcfmembermessages/v1/');
        return u.endsWith('/') ? u.removeEnd('/') : u;
    }

    /** Messages are on here: the community is open, WCF switched them on, and somebody would read a report. */
    public static Boolean isOn() { WCF_Forum.Config c = WCF_Forum.config(); return c.open && c.messages && !WCF_Forum.moderators().isEmpty(); }

    // =========================== who can write to whom ===========================

    static final String FINISHED = 'graduates';
    /**
     * What each of these people shares with others: every class they are in, and having finished. The rules are the class
     * and Graduates lists' own (WCF_Forum.listed). Someone in neither, taken out of the program or who has died isn't in
     * the answer.
     */
    public static Map<Id, Set<String>> circles(Set<Id> people) {
        Map<Id, Set<String>> out = new Map<Id, Set<String>>();
        if (people.isEmpty()) return out;
        for (Program_Enrollment__c pe : [SELECT Contact__c, Cohort__c, Status__c, Cohort__r.Status__c FROM Program_Enrollment__c
                WHERE Contact__c IN :people AND Cohort__c != null AND Status__c IN :WCF_Forum.IN_CLASS
                AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :WCF_Forum.GONE)
                AND Contact__r.npsp__Deceased__c = false]) {
            if (!out.containsKey(pe.Contact__c)) out.put(pe.Contact__c, new Set<String>());
            out.get(pe.Contact__c).add(pe.Cohort__c);
            if (pe.Status__c == 'Completed' || pe.Cohort__r.Status__c == 'Completed') out.get(pe.Contact__c).add(FINISHED);
        }
        return out;
    }
    /** Two people may write to each other: a class in common, or both finished. The same whichever of them asks. */
    public static Boolean meet(Map<Id, Set<String>> all, Id a, Id b) {
        if (!all.containsKey(a) || !all.containsKey(b)) return false;
        for (String x : all.get(a)) if (all.get(b).contains(x)) return true;
        return false;
    }
    static Boolean allowed(Id cid) { return circles(new Set<Id>{ cid }).containsKey(cid); }
    /** Of these people, the ones in this member's class or, once this member has finished, the other graduates; then anyone open to being contacted, and whoever they already write with because one of them was. */
    static Set<Id> peers(Id cid, Set<Id> others) { return peers(cid, others, null); }
    /** known = the circles of all of them and this member, when the caller has already looked them up. */
    static Set<Id> peers(Id cid, Set<Id> others, Map<Id, Set<String>> known) {
        Set<Id> out = new Set<Id>(), both = new Set<Id>(others);
        both.remove(null);
        both.remove(cid);
        if (both.isEmpty()) return out;
        Set<Id> asked = new Set<Id>(both);
        both.add(cid);
        Map<Id, Set<String>> all = known == null ? circles(both) : known;
        if (!all.containsKey(cid)) return out;
        Set<Id> rest = new Set<Id>();
        for (Id o : asked) if (meet(all, cid, o)) out.add(o); else if (all.containsKey(o)) rest.add(o);
        Set<Id> listed = WCF_ForumContacts.open(rest, all);
        out.addAll(listed);
        rest.removeAll(listed);
        out.addAll(WCF_ForumContacts.begun(cid, rest));
        return out;
    }
    /** The same, without anyone this member blocked: whose conversation shows. */
    static Set<Id> showing(Id cid, Set<Id> others) { return showing(cid, others, null); }
    static Set<Id> showing(Id cid, Set<Id> others, Map<Id, Set<String>> known) {
        Set<Id> out = peers(cid, others, known);
        if (!out.isEmpty()) out.removeAll(WCF_Forum.blockedBy(cid));
        return out;
    }

    /** Of these people, the ones taking messages: the newest row each has counts. */
    static Set<Id> taking(Set<Id> people) {
        Set<Id> out = new Set<Id>(), met = new Set<Id>();
        for (WCF_Community_Member__c m : [SELECT Member__c, Messages_On__c FROM WCF_Community_Member__c WHERE Member__c IN :people ORDER BY LastModifiedDate DESC, Id DESC])
            if (met.add(m.Member__c) && m.Messages_On__c) out.add(m.Member__c);
        return out;
    }
    /** Of these people, the ones who blocked this member. */
    static Set<Id> blockers(Id cid, Set<Id> people) {
        Set<Id> out = new Set<Id>();
        for (WCF_Community_Block__c x : [SELECT Blocker__c FROM WCF_Community_Block__c WHERE Blocked__c = :cid AND Blocker__c IN :people]) out.add(x.Blocker__c);
        return out;
    }

    /** This member has messages on, and agreed to the words as they are today. */
    public static Boolean takes(Id cid, Object version) {
        return takes(WCF_Forum.choices(cid), version);
    }
    public static Boolean takes(WCF_Community_Member__c me, Object version) {
        return me != null && me.Messages_On__c && version instanceof String && me.Agreed_Version__c == (String) version;
    }

    public static Map<String, Object> card(Contact c, Map<Id, Id> photos) {
        Map<String, Object> out = WCF_Forum.person(c);
        if (out == null) return null;
        out.put('person', c.Id);
        out.put('photo', photos.get(c.Id));
        return out;
    }

    static Map<String, Object> lists(Id cid) {
        Map<Id, Set<String>> mine = circles(new Set<Id>{ cid });
        Boolean member = mine.containsKey(cid);
        Boolean live = member && isOn();
        WCF_Community_Member__c me = member ? WCF_Forum.choices(cid) : null;
        Boolean taking = me != null && me.Messages_On__c;
        List<Object> talks = new List<Object>(), people = new List<Object>(), blocked = new List<Object>();
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'member' => member, 'graduate' => member && mine.get(cid).contains(FINISHED), 'on' => live, 'takes' => taking,
            'version' => me == null ? null : me.Agreed_Version__c, 'talks' => talks, 'people' => people, 'blocked' => blocked };
        if (member && WCF_Forum.config().open) {
            Set<Id> b = WCF_Forum.blockedBy(cid);
            if (!b.isEmpty()) {
                Map<Id, Id> faces = WCF_MemberPhoto.photosFor(b);
                for (Contact c : [SELECT Id, FirstName, LastName FROM Contact WHERE Id IN :b ORDER BY FirstName, LastName]) {
                    Map<String, Object> v = card(c, faces);
                    if (v != null) blocked.add(v);
                }
            }
        }
        if (!live || !taking) return out;

        // Each conversation brings its own newest message, so a busy one never crowds out a quiet one.
        List<WCF_Community_Conversation__c> cs = [SELECT Id, Person_A__c, Person_B__c, Read_By_A__c, Read_By_B__c, Last_Message_On__c,
                (SELECT Id, Sender__c, Body__c, CreatedDate FROM Messages__r WHERE Status__c = :WCF_Forum.SHOWN ORDER BY CreatedDate DESC, Id DESC LIMIT 1)
            FROM WCF_Community_Conversation__c
            WHERE (Person_A__c = :cid OR Person_B__c = :cid) AND Last_Message_On__c != null ORDER BY Last_Message_On__c DESC LIMIT 200];
        Set<Id> others = new Set<Id>();
        for (WCF_Community_Conversation__c c : cs) others.add(other(c, cid));
        // Everyone taking messages, so a member can pick somebody new.
        Set<Id> all = new Set<Id>();
        for (WCF_Community_Member__c m : [SELECT Member__c FROM WCF_Community_Member__c WHERE Messages_On__c = true AND Member__c != null LIMIT 2000]) all.add(m.Member__c);
        // Someone no longer on a list with this member, or blocked, takes the conversation with them.
        Set<Id> either = new Set<Id>(all);
        either.addAll(others);
        Set<Id> shown = showing(cid, either), listed = new Set<Id>(others), can = new Set<Id>(all);
        listed.retainAll(shown);
        can.retainAll(shown);
        if (!can.isEmpty()) can = taking(can);
        if (!can.isEmpty()) can.removeAll(blockers(cid, can));
        Set<Id> named = new Set<Id>(can);
        named.addAll(listed);
        List<Contact> ordered = [SELECT Id, FirstName, LastName FROM Contact WHERE Id IN :named ORDER BY FirstName, LastName];
        Map<Id, Contact> names = new Map<Id, Contact>(ordered);
        Map<Id, Id> photos = WCF_MemberPhoto.photosFor(named);
        for (WCF_Community_Conversation__c c : cs) {
            Id o = other(c, cid);
            Map<String, Object> who = o == null || !listed.contains(o) || !names.containsKey(o) ? null : card(names.get(o), photos);
            if (who == null) continue;
            WCF_Community_Message__c m = c.Messages__r.isEmpty() ? null : c.Messages__r[0];
            DateTime read = readBy(c, cid);
            who.put('talk', c.Id);
            who.put('at', WCF_Forum.stamp(m == null ? c.Last_Message_On__c : m.CreatedDate));
            who.put('last', m == null ? null : m.Body__c.normalizeSpace().abbreviate(90));
            who.put('mine', m != null && m.Sender__c == cid);
            // Writing marks a conversation read, so only its newest message can be one they haven't opened.
            who.put('unread', m != null && m.Sender__c != cid && (read == null || m.CreatedDate > read));
            talks.add(who);
        }
        for (Contact c : ordered) {
            if (!can.contains(c.Id)) continue;
            Map<String, Object> v = card(c, photos);
            if (v != null) people.add(v);
        }
        return out;
    }

    // =========================== one conversation ===========================

    static final String FIELDS = 'Id, Person_A__c, Person_B__c, Read_By_A__c, Read_By_B__c, Last_Message_On__c, Open_Contact__c';
    static Id other(WCF_Community_Conversation__c c, Id cid) {
        Id o = c.Person_A__c == cid ? c.Person_B__c : c.Person_A__c;
        return o == cid ? null : o; // two records of one person, merged
    }
    static DateTime readBy(WCF_Community_Conversation__c c, Id cid) { return c.Person_A__c == cid ? c.Read_By_A__c : c.Read_By_B__c; }

    static Id conversationId(Object raw) { return WCF_Forum.idOf(raw, WCF_Community_Conversation__c.SObjectType); }
    static Id messageId(Object raw) { return WCF_Forum.idOf(raw, WCF_Community_Message__c.SObjectType); }

    /** The conversation the request names, or the one with the person it names (null when there is none yet). */
    static WCF_Community_Conversation__c find(Id cid, Map<String, Object> b) {
        Object rawTalk = b.get('talk'), rawPerson = b.get('person');
        if ((rawTalk == null) == (rawPerson == null)) throw WCF_Forum.stop(400, 'bad_request');
        if (rawTalk != null) {
            Id t = conversationId(rawTalk);
            if (t == null) throw WCF_Forum.stop(400, 'bad_request');
            List<WCF_Community_Conversation__c> cs = Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Conversation__c WHERE Id = :t AND (Person_A__c = :cid OR Person_B__c = :cid)');
            if (cs.isEmpty() || other(cs[0], cid) == null) throw WCF_Forum.stop(404, 'not_found');
            return cs[0];
        }
        Id p = WCF_Forum.contactId(rawPerson);
        if (p == null || p == cid) throw WCF_Forum.stop(400, 'bad_request');
        return between(cid, p);
    }
    static WCF_Community_Conversation__c between(Id cid, Id p) {
        List<WCF_Community_Conversation__c> cs = Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Conversation__c '
            + 'WHERE (Person_A__c = :cid AND Person_B__c = :p) OR (Person_A__c = :p AND Person_B__c = :cid) ORDER BY Last_Message_On__c DESC NULLS LAST, Id LIMIT 1');
        return cs.isEmpty() ? null : cs[0];
    }

    /** The other person as this member may see them, or "not found": still a classmate or fellow graduate, and not someone they blocked. */
    static Map<String, Object> shownPerson(Id cid, Id o) {
        if (o == null || !showing(cid, new Set<Id>{ o }).contains(o)) throw WCF_Forum.stop(404, 'not_found');
        Map<String, Object> who = card([SELECT Id, FirstName, LastName FROM Contact WHERE Id = :o], WCF_MemberPhoto.photosFor(new Set<Id>{ o }));
        if (who == null) throw WCF_Forum.stop(404, 'not_found');
        return who;
    }

    static Map<String, Object> open(Id cid, Map<String, Object> b) {
        if (!takes(cid, b.get('version'))) throw WCF_Forum.stop(409, 'off');
        WCF_Community_Conversation__c c = find(cid, b);
        Id o = c == null ? WCF_Forum.contactId(b.get('person')) : other(c, cid);
        Map<String, Object> who = shownPerson(cid, o);
        Object raw = b.get('before');
        Map<String, Object> before = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
        Id last = before == null ? null : messageId(before.get('id'));
        Object at = before == null ? null : before.get('at');
        if (raw != null && (c == null || last == null || !(at instanceof Long || at instanceof Integer))) throw WCF_Forum.stop(400, 'bad_request');
        Map<String, Object> out = new Map<String, Object>{ 'with' => who, 'talk' => c == null ? null : c.Id, 'state' => state(cid, o, c), 'messages' => new List<Object>(), 'more' => null };
        if (c == null) return out;
        DateTime beforeAt = raw == null ? null : DateTime.newInstance(Long.valueOf(String.valueOf(at)));
        Id talkId = c.Id;
        Integer take = PAGE + 1;
        String shown = WCF_Forum.SHOWN, hidden = WCF_Forum.HIDDEN;
        List<WCF_Community_Message__c> ms = Database.query('SELECT Id, Sender__c, Body__c, Workout__c, Status__c, CreatedDate FROM WCF_Community_Message__c WHERE Conversation__c = :talkId '
            + 'AND (Status__c = :shown OR (Status__c = :hidden AND Sender__c = :cid))'
            + (raw == null ? '' : ' AND (CreatedDate < :beforeAt OR (CreatedDate = :beforeAt AND Id < :last))') + ' ORDER BY CreatedDate DESC, Id DESC LIMIT :take');
        if (ms.size() > PAGE) {
            ms.remove(ms.size() - 1);
            WCF_Community_Message__c z = ms[ms.size() - 1];
            out.put('more', new Map<String, Object>{ 'at' => z.CreatedDate.getTime(), 'id' => z.Id });
        }
        Set<Id> ids = new Map<Id, WCF_Community_Message__c>(ms).keySet(), reported = new Set<Id>();
        for (WCF_Community_Report__c r : [SELECT Message__c FROM WCF_Community_Report__c WHERE Message__c IN :ids AND Reporter__c = :cid]) reported.add(r.Message__c);
        List<Object> rows = new List<Object>();
        for (Integer i = ms.size() - 1; i >= 0; i--) rows.add(view(ms[i], cid, reported));
        out.put('messages', rows);
        if (raw == null) {
            if (c.Person_A__c == cid) c.Read_By_A__c = System.now(); else c.Read_By_B__c = System.now();
            update c;
            WCF_Community_Member__c me = WCF_Forum.myChoices(cid);
            me.Visited_On__c = System.now();
            upsert me;
        }
        return out;
    }

    /** One message as this member sees it. A hidden one is their own, taken down by WCF, and they are not told why. */
    static Map<String, Object> view(WCF_Community_Message__c m, Id cid, Set<Id> reported) {
        return new Map<String, Object>{ 'id' => m.Id, 'mine' => m.Sender__c == cid, 'hidden' => m.Status__c == WCF_Forum.HIDDEN, 'text' => m.Body__c, 'workout' => m.Workout__c,
            'reported' => reported.contains(m.Id), 'at' => WCF_Forum.stamp(m.CreatedDate) };
    }

    /**
     * ok = they can write; wait = one message is already waiting for an answer; off = the other person isn't taking messages.
     * Only for somebody who shows to this member: every caller has just asked showing.
     */
    static String state(Id cid, Id o, WCF_Community_Conversation__c c) {
        Set<Id> one = new Set<Id>{ o };
        if (taking(one).isEmpty() || !blockers(cid, one).isEmpty()) return 'off';
        return c == null ? 'ok' : turnOf(cid, c);
    }
    /** ok or wait, for someone who is taking this member's messages. */
    static String turnOf(Id cid, WCF_Community_Conversation__c c) {
        Integer waiting = 0, unsent = 0;
        for (WCF_Community_Message__c m : [SELECT Sender__c, Status__c FROM WCF_Community_Message__c WHERE Conversation__c = :c.Id ORDER BY CreatedDate ASC, Id ASC LIMIT 20]) {
            if (m.Sender__c != cid) return 'ok';
            if (m.Status__c == WCF_Forum.REMOVED) unsent++; else waiting++;
        }
        return waiting > 0 || unsent >= UNSENT_MAX ? 'wait' : 'ok';
    }

    static Map<String, Object> write(Id cid, Map<String, Object> b) {
        // The two people's own rows, locked in one order, so two first messages at once can't open two conversations.
        WCF_Community_Conversation__c c = find(cid, b);
        Id o = c == null ? WCF_Forum.contactId(b.get('person')) : other(c, cid);
        Set<Id> both = new Set<Id>{ cid, o };
        List<WCF_Community_Member__c> locked = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c IN :both FOR UPDATE];
        if (locked.isEmpty() || !takes(cid, b.get('version'))) throw WCF_Forum.stop(409, 'off');
        Map<Id, Set<String>> all = circles(both);
        if (!showing(cid, new Set<Id>{ o }, all).contains(o)) throw WCF_Forum.stop(404, 'not_found');
        if (c == null) c = between(cid, o);
        String st = state(cid, o, c);
        if (st != 'ok') throw WCF_Forum.stop(409, st == 'off' ? 'not_taking' : 'wait_reply');
        String text = WCF_Forum.clean(b.get('text'), TEXT_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        String workout = WCF_Forum.shared(cid, b.get('workout'));
        DateTime since = System.now().addDays(-1);
        if ([SELECT COUNT() FROM WCF_Community_Message__c WHERE Sender__c = :cid AND CreatedDate > :since] >= DAILY_MAX) throw WCF_Forum.stop(409, 'slow_down');
        if (c == null) {
            // Person A is whoever started it.
            if ([SELECT COUNT() FROM WCF_Community_Conversation__c WHERE Person_A__c = :cid AND CreatedDate > :since] >= NEW_DAILY_MAX) throw WCF_Forum.stop(409, 'slow_down');
            c = new WCF_Community_Conversation__c(Person_A__c = cid, Person_B__c = o, Open_Contact__c = false);
            insert c;
        }
        WCF_Community_Message__c m = new WCF_Community_Message__c(Conversation__c = c.Id, Sender__c = cid, Body__c = text, Workout__c = workout, Status__c = WCF_Forum.SHOWN);
        insert m;
        // They share no class, so one of them is on the list of people open to being contacted: from here the two can go on writing.
        if (!c.Open_Contact__c && !meet(all, cid, o)) c.Open_Contact__c = true;
        c.Last_Message_On__c = System.now();
        if (c.Person_A__c == cid) c.Read_By_A__c = c.Last_Message_On__c; else c.Read_By_B__c = c.Last_Message_On__c;
        update c;
        WCF_Forum.Config cfg = WCF_Forum.config();
        m = [SELECT Id, Sender__c, Body__c, Workout__c, Status__c, CreatedDate FROM WCF_Community_Message__c WHERE Id = :m.Id];
        // The writer alone may see the crisis lines after a message that matched a watch phrase. Nobody else is told.
        return new Map<String, Object>{ 'talk' => c.Id, 'message' => view(m, cid, new Set<Id>()), 'state' => turnOf(cid, c),
            'support' => cfg.supportNote && (WCF_Forum.watched(text, cfg.phrases) || (workout != null && WCF_Forum.watched(workout, cfg.phrases))) };
    }

    // =========================== report, take back, block, on and off ===========================

    /** A message in one of this member's conversations that shows to them right now. */
    static WCF_Community_Message__c mine(Id cid, Object raw) {
        Id mid = messageId(raw);
        if (mid == null) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Message__c> ms = [SELECT Id, Sender__c, Status__c, Conversation__c FROM WCF_Community_Message__c
            WHERE Id = :mid AND (Conversation__r.Person_A__c = :cid OR Conversation__r.Person_B__c = :cid)];
        if (ms.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        return ms[0];
    }

    /** One report a message. A moderator then sees it and the few before it; the person who wrote it is not told. */
    static Map<String, Object> report(Id cid, Map<String, Object> b) {
        Object raw = b.get('reason');
        String reason = raw instanceof String ? WCF_Forum.REPORT_REASONS.get((String) raw) : null;
        if (reason == null) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Community_Message__c m = mine(cid, b.get('message'));
        if (m.Status__c != WCF_Forum.SHOWN) throw WCF_Forum.stop(404, 'not_found');
        if (m.Sender__c == cid) throw WCF_Forum.stop(409, 'own_post');
        if ([SELECT COUNT() FROM WCF_Community_Report__c WHERE Message__c = :m.Id AND Reporter__c = :cid] == 0)
            insert new WCF_Community_Report__c(Message__c = m.Id, Reporter__c = cid, Reason__c = reason, Status__c = WCF_Forum.REPORT_OPEN);
        return new Map<String, Object>{ 'ok' => true };
    }

    /** The sender takes a message back: it stops showing to both. A report already made on it stays with the moderators. */
    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        WCF_Community_Message__c m = mine(cid, b.get('message'));
        if (m.Sender__c != cid) throw WCF_Forum.stop(404, 'not_found');
        if (m.Status__c != WCF_Forum.REMOVED) update new WCF_Community_Message__c(Id = m.Id, Status__c = WCF_Forum.REMOVED);
        return new Map<String, Object>{ 'ok' => true };
    }

    /** Block or unblock a classmate or another graduate. The answer is the same whoever they are, and they are never told. */
    static Map<String, Object> block(Id cid, Map<String, Object> b) {
        Id p = WCF_Forum.contactId(b.get('person'));
        if (p == null || p == cid || !(b.get('on') instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Block__c> rows = [SELECT Id FROM WCF_Community_Block__c WHERE Blocker__c = :cid AND Blocked__c = :p LIMIT 200];
        if (b.get('on') == false) {
            delete rows;
        } else if (rows.isEmpty()) {
            if (!peers(cid, new Set<Id>{ p }).contains(p)) throw WCF_Forum.stop(404, 'not_found');
            insert new WCF_Community_Block__c(Blocker__c = cid, Blocked__c = p);
        }
        return new Map<String, Object>{ 'ok' => true };
    }

    /** Turning messages on records which version of the words they had just read. Turning them off keeps every conversation. */
    static Map<String, Object> turn(Id cid, Map<String, Object> b) {
        if (!(b.get('on') instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Community_Member__c me = WCF_Forum.myChoices(cid);
        me.Messages_On__c = (Boolean) b.get('on');
        if (me.Messages_On__c) {
            String v = b.get('version') instanceof String ? (String) b.get('version') : null;
            if (v == null || !Pattern.matches('[0-9.-]{4,20}', v)) throw WCF_Forum.stop(400, 'bad_request');
            me.Agreed_Version__c = v;
            me.Agreed_On__c = System.now();
            me.Visited_On__c = me.Agreed_On__c;
        }
        upsert me;
        return new Map<String, Object>{ 'takes' => me.Messages_On__c, 'version' => me.Agreed_Version__c };
    }
}
