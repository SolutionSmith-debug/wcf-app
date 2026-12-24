/**
 * WCF_ForumContacts: coaches and alumni who said other members may contact them, for the Alumni and Community pages of the
 * WCF web app. Rules shared with the community are in WCF_Forum, private messages in WCF_MemberMessages.
 *
 * Nobody is listed unless they switched it on themself, and it starts off. They have to have finished the course, or be
 * someone a moderator named a class coach, and to be taking private messages: a message in the app is the only way
 * this lets anyone reach them. No email, phone number or last name is ever shown.
 *
 * Everyone in a class and everyone who has finished sees the list, so someone on it can hear from a person they share no
 * class with. That conversation is marked (Open_Contact__c) and goes on if they later switch this off: they stop being
 * listed and nobody new can write, and blocking ends the one they have. Being open doesn't show them who else is in WCF's
 * classes: they meet a person outside their own class only when that person writes to them.
 *
 * What they can help with is ticked from a short list, never typed, so there is nothing here for a moderator to read.
 *
 * Called only by WCF_MemberMessages, WCF_ForumNews, WCF_MemberApi and WCF_AppForum. Without sharing like the rest: see WCF_Forum.
 */
public without sharing class WCF_ForumContacts {
    static final String FINISHED = 'graduates';
    /** The same list is in the app's src/lib/contacts.ts (a test there compares them). */
    public static final List<String> HELP = new List<String>{ 'class', 'after', 'dogs', 'fitness', 'family', 'work' };

    /** What decides whether these people are listed: the newest row each has (a merge can leave two). */
    static Map<Id, WCF_Community_Member__c> rows(Set<Id> people) {
        Map<Id, WCF_Community_Member__c> out = new Map<Id, WCF_Community_Member__c>();
        for (WCF_Community_Member__c m : [SELECT Member__c, Messages_On__c, Open_To_Contact__c, Coach__c, Help_With__c FROM WCF_Community_Member__c
                WHERE Member__c IN :people ORDER BY LastModifiedDate DESC, Id DESC])
            if (!out.containsKey(m.Member__c)) out.put(m.Member__c, m);
        return out;
    }
    /** They may be on the list at all: finished, or a coach who is in a class. */
    static Boolean may(WCF_Community_Member__c m, Set<String> circle) { return circle != null && (circle.contains(FINISHED) || (m != null && m.Coach__c == true)); }

    /** Of these people, the ones on the list today. circles = WCF_MemberMessages.circles, which leaves out anyone taken out of the program. */
    public static Set<Id> open(Set<Id> people, Map<Id, Set<String>> circles) { return onList(people, circles).keySet(); }
    static Map<Id, WCF_Community_Member__c> onList(Set<Id> people, Map<Id, Set<String>> circles) {
        Map<Id, WCF_Community_Member__c> out = new Map<Id, WCF_Community_Member__c>();
        if (people.isEmpty()) return out;
        Map<Id, WCF_Community_Member__c> all = rows(people);
        for (Id p : all.keySet()) {
            WCF_Community_Member__c m = all.get(p);
            if (m.Open_To_Contact__c && m.Messages_On__c && may(m, circles.get(p))) out.put(p, m);
        }
        return out;
    }

    /** Of these people, the ones this member already has a conversation with that began this way. */
    public static Set<Id> begun(Id cid, Set<Id> people) {
        Set<Id> out = new Set<Id>();
        if (people.isEmpty()) return out;
        for (WCF_Community_Conversation__c c : [SELECT Person_A__c, Person_B__c FROM WCF_Community_Conversation__c WHERE Open_Contact__c = true
                AND ((Person_A__c = :cid AND Person_B__c IN :people) OR (Person_B__c = :cid AND Person_A__c IN :people)) LIMIT 2000])
            out.add(c.Person_A__c == cid ? c.Person_B__c : c.Person_A__c);
        return out;
    }

    /** Whoever sees a name here sees the photo: on the list, or in a conversation that began from it. */
    public static Boolean seen(Id viewer, Id other) {
        if (!WCF_Forum.config().open) return false;
        Map<Id, Set<String>> all = WCF_MemberMessages.circles(new Set<Id>{ viewer, other });
        if (!all.containsKey(viewer) || !all.containsKey(other)) return false;
        Set<Id> one = new Set<Id>{ other };
        return !open(one, all).isEmpty() || !begun(viewer, one).isEmpty();
    }

    /** The list as this member sees it, coaches first, and their own choice. */
    public static Map<String, Object> listFor(Id cid) {
        Set<String> mine = WCF_MemberMessages.circles(new Set<Id>{ cid }).get(cid);
        Boolean member = mine != null, live = member && WCF_MemberMessages.isOn();
        WCF_Community_Member__c me = member ? WCF_Forum.choices(cid) : null;
        List<Object> people = new List<Object>();
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'member' => member, 'on' => live, 'people' => people,
            'me' => new Map<String, Object>{ 'may' => may(me, mine), 'open' => me != null && me.Open_To_Contact__c == true, 'coach' => me != null && me.Coach__c == true,
                'help' => split(me), 'takes' => me != null && me.Messages_On__c == true, 'version' => me == null ? null : me.Agreed_Version__c } };
        if (!live) return out;
        Set<Id> asked = new Set<Id>();
        for (WCF_Community_Member__c m : [SELECT Member__c FROM WCF_Community_Member__c WHERE Open_To_Contact__c = true AND Messages_On__c = true AND Member__c != null AND Member__c != :cid LIMIT 1000]) asked.add(m.Member__c);
        if (asked.isEmpty()) return out;
        Map<Id, WCF_Community_Member__c> theirs = onList(asked, WCF_MemberMessages.circles(asked));
        Set<Id> shown = new Set<Id>(theirs.keySet());
        for (WCF_Community_Block__c x : [SELECT Blocker__c, Blocked__c FROM WCF_Community_Block__c
                WHERE (Blocker__c = :cid AND Blocked__c IN :shown) OR (Blocked__c = :cid AND Blocker__c IN :shown)])
            shown.remove(x.Blocker__c == cid ? x.Blocked__c : x.Blocker__c);
        Map<Id, Id> photos = WCF_MemberPhoto.photosFor(shown);
        List<Object> rest = new List<Object>();
        for (Contact c : [SELECT Id, FirstName, LastName FROM Contact WHERE Id IN :shown ORDER BY FirstName, LastName]) {
            Map<String, Object> v = WCF_MemberMessages.card(c, photos);
            if (v == null) continue;
            WCF_Community_Member__c m = theirs.get(c.Id);
            v.put('coach', m.Coach__c);
            v.put('help', split(m));
            if (m.Coach__c) people.add(v); else rest.add(v);
        }
        people.addAll(rest);
        return out;
    }
    static List<String> split(WCF_Community_Member__c m) {
        List<String> out = new List<String>();
        if (m != null && m.Help_With__c != null) for (String h : HELP) if (m.Help_With__c.split(';').contains(h)) out.add(h);
        return out;
    }

    /** {"on", "help":[...], "version"}: be on the list, change what it says, or come off it. Coming off always works. */
    public static Map<String, Object> choose(Id cid, Map<String, Object> b) {
        if (!(b.get('on') instanceof Boolean) || !(b.get('help') instanceof List<Object>)) throw WCF_Forum.stop(400, 'bad_request');
        List<Object> asked = (List<Object>) b.get('help');
        for (Object h : asked) if (!(h instanceof String) || !HELP.contains((String) h)) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Community_Member__c me = WCF_Forum.myChoices(cid);
        Boolean yes = (Boolean) b.get('on');
        if (yes) {
            if (!may(me, WCF_MemberMessages.circles(new Set<Id>{ cid }).get(cid))) throw WCF_Forum.stop(404, 'not_found');
            if (!WCF_MemberMessages.takes(me, b.get('version'))) throw WCF_Forum.stop(409, 'off');
        }
        List<String> picked = new List<String>();
        for (String h : HELP) if (asked.contains(h)) picked.add(h);
        me.Open_To_Contact__c = yes;
        me.Open_On__c = System.now();
        me.Help_With__c = yes && !picked.isEmpty() ? String.join(picked, ';') : null;
        upsert me;
        return new Map<String, Object>{ 'open' => yes, 'help' => split(me) };
    }

    // =========================== the moderators' side (WCF_AppForum has checked who asks) ===========================

    /** The class coaches, by name, and whether each is listed right now. */
    public static List<Object> coaches() {
        Map<Id, WCF_Community_Member__c> all = new Map<Id, WCF_Community_Member__c>();
        for (WCF_Community_Member__c m : [SELECT Member__c FROM WCF_Community_Member__c WHERE Coach__c = true AND Member__c != null LIMIT 200]) all.put(m.Member__c, m);
        Set<Id> open = all.isEmpty() ? new Set<Id>() : open(all.keySet(), WCF_MemberMessages.circles(all.keySet()));
        Map<Id, WCF_Community_Member__c> now = all.isEmpty() ? all : rows(all.keySet());
        List<Object> out = new List<Object>();
        for (Contact c : [SELECT Id, Name FROM Contact WHERE Id IN :all.keySet() ORDER BY Name])
            if (now.get(c.Id).Coach__c) out.add(new Map<String, Object>{ 'personId' => c.Id, 'name' => c.Name, 'listed' => open.contains(c.Id) });
        return out;
    }

    /** Names someone in a class, or who has finished, a class coach, or takes that back. It never lists them: only they can. */
    public static void coach(Id person, Boolean yes) {
        if (yes && !WCF_MemberMessages.circles(new Set<Id>{ person }).containsKey(person)) throw WCF_Forum.stop(409, 'not_member');
        WCF_Community_Member__c m = WCF_Forum.choices(person);
        if (m == null && !yes) return;
        if (m == null) m = WCF_Forum.myChoices(person);
        m.Coach__c = yes;
        upsert m;
    }
}
