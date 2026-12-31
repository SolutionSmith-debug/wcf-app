/**
 * WCF_AppInvites: who an app invitation may be emailed to, asked just before several go out at once (Seth, Dec 31 2026: "we will invite all
 * Warrior's Choice participants to make the applicable account", "We will send out all invites at the same time").
 *
 *   POST /services/apexrest/wcfapp/v1/invites/check {ids}   up to 5 Contact Ids: each person's name and email as this staff member may read
 *                                                           them, why they must not be emailed, whether they are a participant, and how many
 *                                                           Contacts share the address
 *   POST /services/apexrest/wcfapp/v1/invites/who {ids}     up to 50: the name and phone number of whoever still has no account after the last
 *                                                           reminder, for the staff member who calls them
 *
 * It answers questions and changes nothing: the app keeps the invitations and sends the emails (worker/invite-many.ts). For admins (WCF_Admins)
 * and the Resiliency track. Nobody's own participant record. A person this staff member can't read is left out of the answer.
 *
 * reach() is the same question for the daily reminder (Seth, the same day: "reminder emails that go out once a day ... until they make the
 * account"), which WCF_MemberApi answers for the app's service user: an address, or that there must be no email. Never a name.
 *
 * Never an agent tool. Access: the WCF_App_User permission set.
 */
@RestResource(urlMapping='/wcfapp/v1/invites/*')
global with sharing class WCF_AppInvites {
    /** Each one takes a few questions of its own (WCF_MemberEvents.inProgram), so a few at a time. */
    public static final Integer MAX_CHECK = 5;
    /** For the reminder and the list to call, which only read the Contact. */
    public static final Integer MAX_REACH = 50;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, '/wcfapp/v1/invites/');
            if (r != 'check' && r != 'who') throw WCF_Fitness.stop(404, 'not_found');
            List<Id> asked = ids(WCF_Fitness.body(req).get('ids'), r == 'check' ? MAX_CHECK : MAX_REACH);
            if (!WCF_Admins.me() && !WCF_AppTracks.held().contains(WCF_AppTracks.RESILIENCY)) throw WCF_Fitness.stop(403, 'forbidden');
            WCF_Fitness.send(200, r == 'check' ? check(asked) : toCall(asked));
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppInvites', e); }
    }

    /** The Contact Ids sent, each once. Anything else among them refuses the lot. */
    public static List<Id> ids(Object raw, Integer most) {
        if (!(raw instanceof List<Object>)) throw WCF_Fitness.stop(400, 'bad_details');
        List<Id> out = new List<Id>();
        for (Object o : (List<Object>) raw) {
            Id cid = WCF_Fitness.idOf(o, Contact.SObjectType);
            if (cid == null || out.contains(cid) || out.size() == most) throw WCF_Fitness.stop(400, 'bad_details');
            out.add(cid);
        }
        if (out.isEmpty()) throw WCF_Fitness.stop(400, 'bad_details');
        return out;
    }

    static Map<String, Object> check(List<Id> asked) {
        Map<Id, Contact> seen = new Map<Id, Contact>([SELECT Id, Name, Email FROM Contact WHERE Id IN :asked WITH USER_MODE]);
        Map<Id, String> no = noEmail(asked);
        Map<String, Integer> shared = sharing(seen.values());
        List<Object> people = new List<Object>();
        for (Id cid : asked) {
            if (WCF_AppSafety.isOwn(cid)) { people.add(new Map<String, Object>{ 'id' => cid, 'own' => true }); continue; }
            Contact c = seen.get(cid);
            if (c == null) continue;
            people.add(new Map<String, Object>{ 'id' => cid, 'own' => false, 'name' => c.Name, 'email' => c.Email, 'stop' => no.get(cid), 'participant' => WCF_MemberEvents.inProgram(cid) == true,
                'sameEmail' => c.Email == null ? 0 : shared.get(c.Email.toLowerCase()) });
        }
        return new Map<String, Object>{ 'people' => people };
    }

    /** Someone who must not be contacted has nothing to call: the page says so. Their own record says nothing. */
    static Map<String, Object> toCall(List<Id> asked) {
        Map<Id, String> no = noEmail(asked);
        List<Object> people = new List<Object>();
        for (Contact c : Database.query('SELECT Id, Name, MobilePhone, Phone' + WCF_AppApi.homePhone('') + ' FROM Contact WHERE Id IN :asked', AccessLevel.USER_MODE)) {
            if (WCF_AppSafety.isOwn(c.Id)) continue;
            Boolean stop = no.get(c.Id) == 'do_not_contact';
            people.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'phone' => stop ? null : WCF_AppApi.phoneOf(c), 'stop' => stop });
        }
        return new Map<String, Object>{ 'people' => people };
    }

    /** For the daily reminder: each person's address today, or that there must be no email. Someone who isn't here any more is left out. */
    public static Map<String, Object> reach(List<Id> asked) {
        Map<Id, String> no = noEmail(asked);
        List<Object> people = new List<Object>();
        for (Contact c : SYS.contacts(asked)) people.add(new Map<String, Object>{ 'contactId' => c.Id, 'email' => no.containsKey(c.Id) ? null : c.Email, 'stop' => no.get(c.Id) });
        return new Map<String, Object>{ 'people' => people };
    }

    static Map<Id, String> noEmail(List<Id> asked) {
        Map<Id, String> out = new Map<Id, String>();
        for (Contact c : SYS.contacts(asked)) {
            if (c.npsp__Deceased__c == true || c.npsp__Do_Not_Contact__c == true) out.put(c.Id, 'do_not_contact');
            else if (c.HasOptedOutOfEmail == true) out.put(c.Id, 'email_opt_out');
        }
        return out;
    }

    /** How many Contacts have each of these addresses, whoever may read them. */
    static Map<String, Integer> sharing(List<Contact> cs) {
        Set<String> emails = new Set<String>();
        for (Contact c : cs) if (c.Email != null) emails.add(c.Email.toLowerCase());
        Map<String, Integer> out = new Map<String, Integer>();
        if (!emails.isEmpty()) for (Contact c : SYS.at(emails)) out.put(c.Email.toLowerCase(), (out.containsKey(c.Email.toLowerCase()) ? out.get(c.Email.toLowerCase()) : 0) + 1);
        return out;
    }

    static final Rows SYS = new Rows();
    /** Someone who asked not to be emailed, or whose address another record has, has to count even when this staff member can't read it. */
    without sharing class Rows {
        List<Contact> contacts(List<Id> asked) { return [SELECT Id, Email, HasOptedOutOfEmail, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id IN :asked]; }
        List<Contact> at(Set<String> emails) { return [SELECT Email FROM Contact WHERE Email IN :emails LIMIT 1000]; }
    }
}
