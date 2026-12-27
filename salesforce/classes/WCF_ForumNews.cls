/**
 * WCF_ForumNews: what is new to a member in the community and in private messages (rules in WCF_Forum).
 *
 * Two uses:
 *   forOne   the numbers a member sees in the app ("2 new replies, 1 new message"), since they last looked.
 *   due      the app's own hourly run: who may be emailed that something new is in their account. The email never says
 *            what, from whom or in which program, and at most one goes out until the member's next visit.
 *
 * A reply is news to whoever started the thread and to everyone who has replied in it, while they and its writer are
 * both still on that space's list and they haven't blocked the writer. Their own replies, and anything waiting for a
 * moderator or taken down, are not news. A message is news to the person it was sent to until they open it.
 *
 * "asks" counts posts from WCF about them that wait for their own yes (WCF_ForumFeatures).
 *
 * On the board a reply counts whoever wrote it, blocked or not: a number that came out one short would say who did.
 *
 * Called only by WCF_MemberForum. Runs without sharing like the rest of the community: see WCF_Forum.
 */
public without sharing class WCF_ForumNews {
    /** Nothing older than this is news. */
    static final Integer DAYS = 30;
    @TestVisible static final Integer PEOPLE_MAX = 500;

    public static Map<String, Object> forOne(Id cid) {
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'replies' => 0, 'messages' => 0 };
        WCF_Forum.Config cfg = WCF_Forum.config();
        out.put('asks', cfg.open && !WCF_Forum.spacesFor(cid).isEmpty() ? WCF_ForumFeatures.asks(cid, 'Id').size() : 0);
        WCF_Community_Member__c me = cfg.open ? WCF_Forum.choices(cid) : null;
        if (me == null) return out;
        if (me.Seen_On__c != null && !WCF_Forum.spacesFor(cid).isEmpty()) out.put('replies', count(replies(new Map<Id, DateTime>{ cid => me.Seen_On__c }), cid));
        if (cfg.messages && me.Messages_On__c) out.put('messages', count(messages(new Map<Id, DateTime>{ cid => null }), cid));
        return out;
    }

    /** {"people":[{"contactId","email"}]}: something came in after their last visit, and no email has gone since that visit. */
    public static Map<String, Object> due() {
        List<Object> out = new List<Object>();
        WCF_Forum.Config cfg = WCF_Forum.config();
        if (cfg.open && cfg.emailNotices) {
            Map<Id, DateTime> visited = new Map<Id, DateTime>();
            Set<Id> writes = new Set<Id>(), seen = new Set<Id>();
            // Newest change first, so a second row left by a merge is passed over. However long ago the last visit was: someone
            // who hasn't been back for over a month is who this email is for. What counts as news is still only the last DAYS days.
            for (WCF_Community_Member__c m : [SELECT Member__c, Messages_On__c, Email_Notices__c, Visited_On__c, Noticed_On__c FROM WCF_Community_Member__c
                    WHERE Member__c != null AND Visited_On__c != null ORDER BY LastModifiedDate DESC, Id DESC LIMIT 2000]) {
                if (!seen.add(m.Member__c) || !m.Email_Notices__c || (m.Noticed_On__c != null && m.Noticed_On__c >= m.Visited_On__c)) continue;
                visited.put(m.Member__c, m.Visited_On__c);
                if (m.Messages_On__c) writes.add(m.Member__c);
                if (visited.size() >= PEOPLE_MAX) break;
            }
            Set<Id> news = new Set<Id>(replies(visited).keySet());
            // WCF wants to show something about them and is waiting for their yes.
            for (WCF_Community_Post__c p : [SELECT About__c, CreatedDate FROM WCF_Community_Post__c WHERE About__c IN :visited.keySet() AND About_Answer__c = :WCF_ForumFeatures.ASKED
                    AND Status__c = :WCF_Forum.WAITING ORDER BY CreatedDate DESC LIMIT 500]) if (p.CreatedDate > visited.get(p.About__c)) news.add(p.About__c);
            if (cfg.messages) {
                Map<Id, DateTime> some = new Map<Id, DateTime>();
                for (Id w : writes) if (!news.contains(w)) some.put(w, visited.get(w));
                news.addAll(messages(some).keySet());
            }
            for (Contact c : [SELECT Id, Email FROM Contact WHERE Id IN :news AND Email != null AND npsp__Deceased__c = false
                    AND (Interest_Status__c = null OR Interest_Status__c NOT IN :WCF_Forum.GONE)])
                out.add(new Map<String, Object>{ 'contactId' => c.Id, 'email' => c.Email });
        }
        return new Map<String, Object>{ 'people' => out };
    }

    /** The app has emailed these people: none of them gets another until they have been back. */
    public static Map<String, Object> noticed(Map<String, Object> b) {
        Object raw = b == null ? null : b.get('contacts');
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > PEOPLE_MAX || b.size() != 1) throw WCF_Forum.stop(400, 'bad_request');
        Set<Id> ids = new Set<Id>();
        for (Object o : (List<Object>) raw) {
            Id i = WCF_Forum.contactId(o);
            if (i == null) throw WCF_Forum.stop(400, 'bad_request');
            ids.add(i);
        }
        List<WCF_Community_Member__c> rows = [SELECT Id FROM WCF_Community_Member__c WHERE Member__c IN :ids LIMIT 2000];
        for (WCF_Community_Member__c r : rows) r.Noticed_On__c = System.now();
        update rows;
        return new Map<String, Object>{ 'ok' => true };
    }

    static Integer count(Map<Id, Integer> m, Id cid) { return m.containsKey(cid) ? m.get(cid) : 0; }
    static void add(Map<Id, Integer> m, Id cid) { m.put(cid, count(m, cid) + 1); }

    /** New replies for each of these people, since the time given for them. People with none are left out. */
    static Map<Id, Integer> replies(Map<Id, DateTime> since) {
        Map<Id, Integer> out = new Map<Id, Integer>();
        if (since.isEmpty()) return out;
        DateTime oldest = System.now();
        for (DateTime t : since.values()) if (t < oldest) oldest = t;
        DateTime floor = System.now().addDays(-DAYS);
        if (oldest < floor) oldest = floor;
        Set<Id> people = since.keySet();
        // The threads each of them started or replied in.
        Map<Id, Set<Id>> followers = new Map<Id, Set<Id>>();
        for (WCF_Community_Post__c p : [SELECT Id, Parent__c, Author__c FROM WCF_Community_Post__c WHERE Author__c IN :people AND Status__c = :WCF_Forum.SHOWN
                ORDER BY CreatedDate DESC LIMIT 5000]) {
            Id t = p.Parent__c == null ? p.Id : p.Parent__c;
            if (!followers.containsKey(t)) followers.put(t, new Set<Id>());
            followers.get(t).add(p.Author__c);
        }
        if (followers.isEmpty()) return out;
        Set<Id> threads = followers.keySet();
        List<WCF_Community_Post__c> fresh = [SELECT Id, Parent__c, Author__c, Space__c, Cohort__c, Group__c, Shown_On__c FROM WCF_Community_Post__c
            WHERE Parent__c IN :threads AND Status__c = :WCF_Forum.SHOWN AND Shown_On__c > :oldest
            AND (Author__c != null OR Staff_Author__c != null OR Space__c = :WCF_Forum.BOARD) ORDER BY Shown_On__c DESC LIMIT 2000];
        // Who is still on each space's list: one question a space, about everyone it matters for.
        Map<String, Set<Id>> ask = new Map<String, Set<Id>>();
        Map<String, WCF_Community_Post__c> sample = new Map<String, WCF_Community_Post__c>();
        for (WCF_Community_Post__c p : fresh) {
            if (p.Space__c == WCF_Forum.BOARD && !WCF_Forum.config().board) continue;
            String k = spot(p);
            if (!ask.containsKey(k)) {
                if (ask.size() >= 25) continue; // far more spaces than one run should ask about: the rest wait for the next
                ask.put(k, new Set<Id>());
                sample.put(k, p);
            }
            ask.get(k).addAll(followers.get(p.Parent__c));
            if (p.Author__c != null) ask.get(k).add(p.Author__c);
        }
        Map<String, Set<Id>> onList = new Map<String, Set<Id>>();
        for (String k : ask.keySet()) onList.put(k, WCF_Forum.listed(WCF_Forum.kindOf(sample.get(k).Space__c), WCF_Forum.keyOf(sample.get(k)), ask.get(k)));
        Set<String> blocks = blocks(people);
        for (WCF_Community_Post__c p : fresh) {
            Set<Id> here = onList.get(spot(p));
            Boolean board = p.Space__c == WCF_Forum.BOARD;
            if (here == null || (!board && p.Author__c != null && !here.contains(p.Author__c))) continue;
            for (Id m : followers.get(p.Parent__c)) {
                if (m == p.Author__c || !here.contains(m) || since.get(m) == null || p.Shown_On__c <= since.get(m)) continue;
                if (!board && p.Author__c != null && blocks.contains(m + ':' + p.Author__c)) continue;
                add(out, m);
            }
        }
        return out;
    }
    static String spot(WCF_Community_Post__c p) { return p.Space__c + ':' + WCF_Forum.keyOf(p); }

    static Set<String> blocks(Set<Id> people) {
        Set<String> out = new Set<String>();
        for (WCF_Community_Block__c x : [SELECT Blocker__c, Blocked__c FROM WCF_Community_Block__c WHERE Blocker__c IN :people LIMIT 5000]) out.add(x.Blocker__c + ':' + x.Blocked__c);
        return out;
    }

    /**
     * Conversations with a message each of these people hasn't opened, and that came after the time given for them (when
     * there is one). The two still have to be classmates or both graduates (or both still in WCF's classes or finished, when one was
     * open to being contacted), and not blocked.
     */
    static Map<Id, Integer> messages(Map<Id, DateTime> since) {
        Map<Id, Integer> out = new Map<Id, Integer>();
        if (since.isEmpty()) return out;
        Set<Id> people = since.keySet();
        DateTime floor = System.now().addDays(-DAYS);
        // Each conversation brings its own newest message. Writing marks a conversation read, so no earlier one can be news.
        List<WCF_Community_Conversation__c> talks = [SELECT Id, Person_A__c, Person_B__c, Read_By_A__c, Read_By_B__c, Open_Contact__c,
                (SELECT Sender__c, CreatedDate FROM Messages__r WHERE Status__c = :WCF_Forum.SHOWN AND CreatedDate > :floor ORDER BY CreatedDate DESC, Id DESC LIMIT 1)
            FROM WCF_Community_Conversation__c WHERE (Person_A__c IN :people OR Person_B__c IN :people) AND Last_Message_On__c > :floor ORDER BY Last_Message_On__c DESC LIMIT 2000];
        if (talks.isEmpty()) return out;
        Set<Id> both = new Set<Id>();
        for (WCF_Community_Conversation__c t : talks) { both.add(t.Person_A__c); both.add(t.Person_B__c); }
        both.remove(null);
        Map<Id, Set<String>> circles = WCF_MemberMessages.circles(both);
        Set<String> blocks = blocks(people);
        for (WCF_Community_Conversation__c t : talks) {
            if (t.Messages__r.isEmpty()) continue;
            WCF_Community_Message__c m = t.Messages__r[0];
            Boolean fromA = m.Sender__c == t.Person_A__c;
            Id to = fromA ? t.Person_B__c : t.Person_A__c;
            DateTime read = fromA ? t.Read_By_B__c : t.Read_By_A__c;
            if (m.Sender__c == null || to == null || to == m.Sender__c || !since.containsKey(to) || (read != null && m.CreatedDate <= read)) continue;
            if (since.get(to) != null && m.CreatedDate <= since.get(to)) continue;
            Boolean open = t.Open_Contact__c && circles.containsKey(m.Sender__c) && circles.containsKey(to);
            if ((!open && !WCF_MemberMessages.meet(circles, m.Sender__c, to)) || blocks.contains(to + ':' + m.Sender__c)) continue;
            add(out, to);
        }
        return out;
    }
}
