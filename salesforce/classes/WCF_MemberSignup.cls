/**
 * WCF_MemberSignup: which Contact a new WCF web app account belongs to, when someone signs up by themselves as a
 * volunteer or donor (Seth, Dec 23 2026: "Anyone, after an emailed code").
 *
 *   POST /services/apexrest/wcfmembersignup/v1/account  {"email","first","last"}
 *        -> {"result":"new","contactId"}       no one in Salesforce had this address: a Contact was made
 *        -> {"result":"matched","contactId"}   exactly one Contact has it, with this name, and is in no program
 *        -> {"result":"review","reason","contactId"}   a person at WCF has to look first; nothing was made or changed
 *   With "invited" (a Contact Id) as well: WCF already sent this address an invitation for that Contact, so the only
 *   question is whether the name is theirs -> "matched", or "review" with other_name. Someone who shares the address
 *   never opens the invited person's record by signing up as themselves.
 *
 * The app calls this only after the person typed a code emailed to that address, so the address is theirs. An address is
 * not proof of who someone is, though: people share one. So an existing Contact is used only when it is the only one
 * with the address and the name fits, and never when that Contact has program records (an interest form, a check-in, a
 * class, an application, a dog): those accounts are opened by WCF's invitation. Everything else waits for staff:
 *   same_email    more than one Contact has the address (contactId is the one changed last)
 *   has_records   the Contact is in a program
 *   other_name    the Contact's name is someone else's, or WCF has marked them deceased
 *
 * It reads and writes nothing else about the person, and never changes a Contact that was already there.
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object),
 * so it runs without sharing on purpose. Contract mirrored in the app's worker/signup.ts.
 */
@RestResource(urlMapping='/wcfmembersignup/v1/*')
global without sharing class WCF_MemberSignup {
    static final Integer FIRST_MAX = 40, LAST_MAX = 80;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmembersignup/v1/').removeEnd('/').toLowerCase();
            if (r != 'account' || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            Boolean invited = body != null && body.containsKey('invited');
            if (body == null || body.size() != (invited ? 4 : 3)) { send(400, err('bad_request')); return; }
            String email = emailOf(body.get('email')), first = nameOf(body.get('first'), FIRST_MAX), last = nameOf(body.get('last'), LAST_MAX);
            if (email == null) { send(400, err('bad_email')); return; }
            if (first == null || last == null) { send(400, err('bad_name')); return; }
            if (!invited) { send(200, account(email, first, last)); return; }
            Map<String, Object> a = invitedAs(body.get('invited'), first, last);
            if (a == null) send(404, err('not_found')); else send(200, a);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberSignup ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    static Map<String, Object> account(String email, String first, String last) {
        List<Contact> cs = withAddress(email);
        if (cs.isEmpty()) {
            Contact c = new Contact(FirstName = first, LastName = last, Email = email, LeadSource = 'Web');
            // Someone else with the same name is not this person: only the address decides, and no one has it.
            Database.DMLOptions o = new Database.DMLOptions();
            o.DuplicateRuleHeader.allowSave = true;
            Database.insert(c, o);
            return answer('new', null, c.Id);
        }
        if (cs.size() > 1) return answer('review', 'same_email', cs[0].Id);
        if (WCF_MemberEvents.inProgram(cs[0].Id) != false) return answer('review', 'has_records', cs[0].Id);
        if (cs[0].npsp__Deceased__c || !sameName(cs[0], first, last)) return answer('review', 'other_name', cs[0].Id);
        return answer('matched', null, cs[0].Id);
    }

    /** How many records the search may bring back. At this many it may have left some out, so every Contact is read instead. */
    @TestVisible static Integer FOUND_MAX = 200;

    /**
     * The Contacts with this address in any of the four email fields, the one changed last first, two at most.
     * Only Email has an index. Asking about all four at once read every Contact, over 500,000 in Production, and took 1 to 2.5
     * seconds. So Email is asked by itself, which also finds a record made a moment ago, and Salesforce's search finds the other
     * three. The search also finds addresses that only look alike, so what it found is read again and only the exact address counts.
     */
    public static List<Contact> withAddress(String email) {
        Set<Id> ids = new Map<Id, Contact>([SELECT Id FROM Contact WHERE Email = :email ORDER BY LastModifiedDate DESC LIMIT 2]).keySet().clone();
        String words = '"' + email + '"';
        List<SObject> found = [FIND :words IN EMAIL FIELDS RETURNING Contact(Id LIMIT :FOUND_MAX)][0];
        if (found.size() >= FOUND_MAX)
            return [SELECT Id, FirstName, LastName, npsp__Deceased__c FROM Contact WHERE Email = :email OR npe01__HomeEmail__c = :email
                OR npe01__WorkEmail__c = :email OR npe01__AlternateEmail__c = :email ORDER BY LastModifiedDate DESC LIMIT 2];
        for (SObject r : found) ids.add(r.Id);
        return [SELECT Id, FirstName, LastName, npsp__Deceased__c FROM Contact WHERE Id IN :ids AND (Email = :email OR npe01__HomeEmail__c = :email
            OR npe01__WorkEmail__c = :email OR npe01__AlternateEmail__c = :email) ORDER BY LastModifiedDate DESC LIMIT 2];
    }

    /** The person WCF invited at this address: theirs when the name is. Null when there is no such Contact. */
    static Map<String, Object> invitedAs(Object raw, String first, String last) {
        Id contactId;
        try { contactId = raw instanceof String ? Id.valueOf((String) raw) : null; } catch (Exception e) { return null; }
        if (contactId == null || contactId.getSobjectType() != Contact.SObjectType) return null;
        List<Contact> cs = [SELECT Id, FirstName, LastName, npsp__Deceased__c FROM Contact WHERE Id = :contactId];
        if (cs.isEmpty()) return null;
        Boolean theirs = !cs[0].npsp__Deceased__c && sameName(cs[0], first, last);
        return theirs ? answer('matched', null, cs[0].Id) : answer('review', 'other_name', cs[0].Id);
    }

    static Map<String, Object> answer(String result, String reason, Id contactId) {
        return new Map<String, Object>{ 'result' => result, 'reason' => reason, 'contactId' => contactId };
    }

    /** The same last name, and first names where one begins the other ("Rob" and "Robert"). Anything looser is for a person to judge. */
    @TestVisible static Boolean sameName(Contact c, String first, String last) {
        String a = letters(c.FirstName), b = letters(first), x = letters(c.LastName), y = letters(last);
        return a.length() > 1 && b.length() > 1 && x != '' && x == y && (a.startsWith(b) || b.startsWith(a));
    }
    static String letters(String s) { return s == null ? '' : s.toLowerCase().replaceAll('[^\\p{L}]', ''); }

    static String nameOf(Object o, Integer max) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).normalizeSpace();
        // Letters, spaces and what names have in them. No digits, links or markup end up in a Contact's name.
        return s.length() <= max && Pattern.matches('[\\p{L}\\p{M}][\\p{L}\\p{M} .\'\\u2019-]*', s) ? s : null;
    }
    public static String emailOf(Object o) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).trim().toLowerCase();
        return s.length() <= 80 && Pattern.matches('[a-z0-9._%+\'\\-]+@[a-z0-9.\\-]+\\.[a-z]{2,63}', s) ? s : null;
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
