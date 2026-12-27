/**
 * WCF_AppHours: approving volunteer hours for work outside an event, for STAFF in the WCF web app. Super admins and
 * community relations only (Seth, Dec 23 2026: "a super admin or someone in like the community relations management ...
 * will be able to send out a link, have the person do it, and then approve it or edit it or do it themselves"). They also
 * need the volunteer records themselves (permission set WCF_Volunteer_Staff). Everyone else gets forbidden, and nobody
 * decides on, adds or changes their own hours. The rules are in WCF_VolunteerHours.
 *
 * Whoever approves or adds hours signs for them, and the name goes on the certificate (Seth, Dec 24 2026: "anyone who has
 * access to the community relations permission set can log, sign for, and approve"). signer is the name to fill in for them:
 * their own, or null on the community relations track, which shares one sign-in, so whoever is using it types theirs.
 *
 *   GET  /services/apexrest/wcfhours/v1/waiting                 entries waiting, longest wait first
 *   GET  /services/apexrest/wcfhours/v1/person?id=<Contact Id>  one volunteer's approved hours, for a link or a certificate
 *   POST /services/apexrest/wcfhours/v1/approve  {"id","day","hours","kind","place","details","signature"}   as sent, or as staff changed it
 *   POST /services/apexrest/wcfhours/v1/decline  {"id"}
 *   POST /services/apexrest/wcfhours/v1/add      {"contactId","day","hours","kind","place","details","signature"}
 *   POST /services/apexrest/wcfhours/v1/sign     {"contactId","signature"}   signs for their approved hours that nobody has signed for
 *
 * Reads run as the signed-in user. The writes go through WCF_VolunteerHours once the person and the entry are checked,
 * because they hang on a campaign that belongs to nobody. person sends an email address to the app's server only, which
 * uses it to send the volunteer their link and never passes it on. Someone who opted out of email or is marked do not
 * contact comes without an address and with noMail "asked"; someone marked deceased with "record" (Seth, Dec 27 2026). Contract mirrored in worker/hours-staff.ts.
 */
@RestResource(urlMapping='/wcfhours/v1/*')
global with sharing class WCF_AppHours {
    static final Integer MAX_ROWS = 100;

    /** Who approves volunteer hours. Also asked by WCF_AppTodo. */
    public static Boolean allowed() {
        return (FeatureManagement.checkPermission(WCF_Admins.SUPER_PERM) || FeatureManagement.checkPermission(WCF_AppTodo.TRACK_PERMS.get('community')))
            && Schema.sObjectType.GW_Volunteers__Volunteer_Hours__c.isCreateable()
            && Schema.sObjectType.GW_Volunteers__Volunteer_Hours__c.fields.GW_Volunteers__Hours_Worked__c.isUpdateable()
            && Schema.sObjectType.GW_Volunteers__Volunteer_Hours__c.fields.Work_Kind__c.isUpdateable();
    }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'waiting' && r != 'person') { send(404, err('not_found')); return; }
            if (!allowed()) { send(403, err('forbidden')); return; }
            if (r == 'waiting') { send(200, new Map<String, Object>{ 'waiting' => waiting(MAX_ROWS), 'more' => total() > MAX_ROWS, 'signer' => signer() }); return; }
            Contact c = person(req.params.get('id'));
            if (c == null) { send(404, err('not_found')); return; }
            if (WCF_AppSafety.isOwn(c.Id)) { send(403, err('own_record')); return; }
            Map<String, Object> out = WCF_VolunteerHours.approvedFor(c.Id);
            String noMail = new Mailbox().refusal(c.Id);
            out.putAll(new Map<String, Object>{ 'personId' => c.Id, 'name' => c.Name, 'email' => noMail == null ? c.Email : null, 'noMail' => noMail });
            send(200, out);
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppHours GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req.requestURI);
            if (!new Set<String>{ 'approve', 'decline', 'add', 'sign' }.contains(r)) { send(404, err('not_found')); return; }
            if (!allowed()) { send(403, err('forbidden')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { body = null; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'add') add(body); else if (r == 'sign') sign(body); else decide(r == 'approve', body);
        } catch (WCF_VolunteerHours.BadEntryException e) {
            Database.rollback(sp);
            send(400, err(e.getMessage()));
        } catch (System.QueryException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_AppHours POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    static void add(Map<String, Object> body) {
        Contact c = person(body.get('contactId'));
        if (c == null) { send(404, err('not_found')); return; }
        if (WCF_AppSafety.isOwn(c.Id)) { send(403, err('own_record')); return; }
        WCF_VolunteerHours.Entry e = WCF_VolunteerHours.read(body, WCF_VolunteerHours.STAFF_BACK_DAYS);
        String signature = WCF_VolunteerHours.signature(body.get('signature'));
        if (WCF_VolunteerHours.isDuplicate(c.Id, e, null)) { send(400, err('duplicate')); return; }
        WCF_VolunteerHours.add(c.Id, e, signature);
        send(200, new Map<String, Object>{ 'personId' => c.Id });
    }

    static void sign(Map<String, Object> body) {
        Contact c = person(body.get('contactId'));
        if (c == null) { send(404, err('not_found')); return; }
        if (WCF_AppSafety.isOwn(c.Id)) { send(403, err('own_record')); return; }
        Integer n = WCF_VolunteerHours.signFor(c.Id, WCF_VolunteerHours.signature(body.get('signature')));
        send(200, new Map<String, Object>{ 'personId' => c.Id, 'signed' => n });
    }

    /** A person's own sign-in: their name. The shared community relations sign-in: null. */
    static String signer() {
        return FeatureManagement.checkPermission(WCF_AppTodo.TRACK_PERMS.get('community')) ? null : UserInfo.getName();
    }

    static void decide(Boolean yes, Map<String, Object> body) {
        Object raw = body.get('id');
        Id entry = raw instanceof String ? WCF_MemberEvents.idOf((String) raw, GW_Volunteers__Volunteer_Hours__c.SObjectType) : null;
        // Only an entry they can see themselves.
        if (entry == null || [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE Id = :entry WITH USER_MODE] == 0) { send(404, err('not_found')); return; }
        GW_Volunteers__Volunteer_Hours__c h = WCF_VolunteerHours.waitingEntry(entry);
        if (h == null) { send(400, err('not_waiting')); return; }
        if (WCF_AppSafety.isOwn(h.GW_Volunteers__Contact__c)) { send(403, err('own_record')); return; }
        if (yes) {
            WCF_VolunteerHours.Entry e = WCF_VolunteerHours.read(body, WCF_VolunteerHours.STAFF_BACK_DAYS);
            String signature = WCF_VolunteerHours.signature(body.get('signature'));
            if (WCF_VolunteerHours.isDuplicate(h.GW_Volunteers__Contact__c, e, entry)) { send(400, err('duplicate')); return; }
            WCF_VolunteerHours.approve(entry, e, signature);
        } else WCF_VolunteerHours.leaveOut(entry);
        send(200, new Map<String, Object>{ 'personId' => h.GW_Volunteers__Contact__c });
    }

    static Integer total() {
        return [SELECT COUNT() FROM GW_Volunteers__Volunteer_Hours__c WHERE Work_Kind__c != null AND GW_Volunteers__Status__c = :WCF_VolunteerHours.WAITING WITH USER_MODE];
    }
    /** Longest wait first. own = theirs, so someone else has to decide. */
    public static List<Object> waiting(Integer max) {
        List<Object> rows = new List<Object>();
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT Id, GW_Volunteers__Contact__c, GW_Volunteers__Contact__r.Name, GW_Volunteers__Start_Date__c, GW_Volunteers__Hours_Worked__c,
                Work_Kind__c, Work_Place__c, Work_Details__c, Submitted_At__c FROM GW_Volunteers__Volunteer_Hours__c
                WHERE Work_Kind__c != null AND GW_Volunteers__Status__c = :WCF_VolunteerHours.WAITING WITH USER_MODE ORDER BY Submitted_At__c ASC NULLS FIRST, Id ASC LIMIT :max]) {
            Map<String, Object> row = WCF_VolunteerHours.toMap(h);
            row.putAll(new Map<String, Object>{ 'id' => h.Id, 'personId' => h.GW_Volunteers__Contact__c, 'name' => h.GW_Volunteers__Contact__r?.Name,
                'sentOn' => h.Submitted_At__c == null ? null : h.Submitted_At__c.format('yyyy-MM-dd', WCF_AppEvents.TZ), 'own' => WCF_AppSafety.isOwn(h.GW_Volunteers__Contact__c) });
            rows.add(row);
        }
        return rows;
    }

    static Contact person(Object raw) {
        Id p = raw instanceof String ? WCF_MemberEvents.contactId((String) raw) : null;
        List<Contact> cs = p == null ? new List<Contact>() : [SELECT Id, Name, Email FROM Contact WHERE Id = :p WITH USER_MODE LIMIT 1];
        return cs.isEmpty() ? null : cs[0];
    }

    /** Why WCF may not email this person, or null when it may. More than a track's own access shows, so it is read here alone. */
    without sharing class Mailbox {
        String refusal(Id person) {
            Contact c = [SELECT HasOptedOutOfEmail, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :person];
            return c.npsp__Deceased__c == true ? 'record' : c.HasOptedOutOfEmail == true || c.npsp__Do_Not_Contact__c == true ? 'asked' : null;
        }
    }

    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfhours/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return WCF_MemberEvents.err(code); }
    static void send(Integer status, Object body) { WCF_MemberEvents.send(status, body); }
}
