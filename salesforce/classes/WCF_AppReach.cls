/**
 * WCF_AppReach: reaching someone straight from a follow-up in the WCF web app, with the try logged by itself (Seth,
 * Dec 23 2026: "we should be able to message the user directly and automatically log an outreach").
 *
 *   GET  /services/apexrest/wcfappreach/v1/ways?id=<WCF_Outreach__c Id>
 *        Who it is about and which ways are open: { id, personId, firstName, phone, email, stop, emailStop, doNotCall, sensitive, track }
 *   POST /services/apexrest/wcfappreach/v1/start   { "id", "way": "email"|"app", "text", "key" }
 *        Keeps the message (WCF_Staff_Message__c, "Sending") before the app sends it. Answers { message, state, email, firstName }.
 *        The same key again answers with the same message, so a second press never sends twice.
 *   POST /services/apexrest/wcfappreach/v1/done    { "message", "result": "sent"|"held"|"failed" }
 *        What became of it. Sent or held adds the line to the follow-up's history. Held = real email is switched off there.
 *   POST /services/apexrest/wcfappreach/v1/call    { "id", "result": "voicemail"|"no_answer", "note" }
 *        Logs a call that didn't get through.
 *   POST /services/apexrest/wcfappreach/v1/emails  { "id", "do": "stop"|"start" }
 *        The automatic emails to someone in the "Couldn't reach them" group (WCF_OutreachRetry): stop them, or start again from the first.
 *
 * A message or a missed call is a try, not a talk: nothing here ever changes the follow-up's status, so none of it closes
 * one, high-risk or not. That stays with "Record what happened" (WCF_AppApi).
 *
 * Runs as the signed-in staff member with the same checks as recording an outreach: they can see and edit that follow-up,
 * it is on their track, a flagged one only for a responder, and never one about themselves. Whether someone asked not to be
 * contacted is read whatever the staff member's own field access, because it only ever stops a message.
 * Contract mirrored in the app's worker/reach.ts.
 */
@RestResource(urlMapping='/wcfappreach/v1/*')
global with sharing class WCF_AppReach {
    public static final Integer MAX_TEXT = 1000, MAX_NOTE = 500;
    /** Messages one person can be sent from the app in a day, by everyone together. */
    public static final Integer DAY_LIMIT = 5;
    static final String SENDING = 'Sending', SENT = 'Sent', HELD = 'Held', FAILED = 'Failed';
    static final Map<String, String> RESULTS = new Map<String, String>{ 'sent' => SENT, 'held' => HELD, 'failed' => FAILED };
    static final Map<String, String> WAYS = new Map<String, String>{ 'email' => 'Email', 'app' => 'App' };

    @HttpGet
    global static void doGet() {
        try {
            if (route() != 'ways') { no(404, 'not_found'); return; }
            WCF_Outreach__c o = mine(RestContext.request.params.get('id'));
            if (o == null) return;
            Person p = person(o);
            WCF_AppApi.send(200, new Map<String, Object>{ 'id' => o.Id, 'personId' => o.Contact__c, 'firstName' => p.firstName,
                'phone' => p.phone, 'email' => p.email, 'stop' => p.stop, 'emailStop' => p.emailStop, 'doNotCall' => p.doNotCall, 'sensitive' => sensitive(o),
                'track' => WCF_AppTracks.ofReason(o.Reason__c) });
        } catch (System.QueryException e) { no(403, 'forbidden');
        } catch (System.NoAccessException e) { no(403, 'forbidden');
        } catch (Exception e) { broke('GET', e); }
    }

    @HttpPost
    global static void doPost() {
        try {
            String r = route();
            if (r != 'start' && r != 'done' && r != 'call' && r != 'emails') { no(404, 'not_found'); return; }
            Object raw;
            try { raw = JSON.deserializeUntyped(RestContext.request.requestBody == null ? '' : RestContext.request.requestBody.toString()); } catch (Exception e) { no(400, 'bad_json'); return; }
            if (!(raw instanceof Map<String, Object>)) { no(400, 'bad_request'); return; }
            Map<String, Object> b = (Map<String, Object>) raw;
            if (r == 'start') start(b); else if (r == 'done') done(b); else if (r == 'emails') emails(b); else call(b);
        } catch (System.QueryException e) { no(403, 'forbidden');
        } catch (System.NoAccessException e) { no(403, 'forbidden');
        } catch (System.DmlException e) { no(400, 'rejected');
        } catch (Exception e) { broke('POST', e); }
    }

    static void start(Map<String, Object> b) {
        String way = WAYS.get(str(b.get('way'))), text = str(b.get('text')), key = str(b.get('key'));
        if (way == null || String.isBlank(text) || text.length() > MAX_TEXT || key == null || !Pattern.matches('[A-Za-z0-9-]{16,40}', key)) { no(400, 'bad_request'); return; }
        WCF_Outreach__c o = mine(str(b.get('id')));
        if (o == null) return;
        Person p = person(o);
        // The key belongs to one staff member's one press, so nobody can meet someone else's message with it.
        String full = UserInfo.getUserId() + ':' + key;
        WCF_Staff_Message__c m = WIDE.byKey(full);
        if (m != null && (m.Outreach__c != o.Id || m.Way__c != way)) { no(400, 'bad_request'); return; }
        // The app sends the words it was given, so the same key never stands for other words than the ones kept here.
        if (m != null && m.State__c != FAILED && flat(m.Body__c) != flat(text)) { no(400, 'bad_request'); return; }
        if (m != null && m.State__c != FAILED) { WCF_AppApi.send(200, started(m, p)); return; }
        if (!isOpen(o)) { no(409, 'closed'); return; }
        if (p.stop != null) { no(409, p.stop); return; }
        if (way == 'Email' && p.email == null) { no(409, 'no_email'); return; }
        if (way == 'Email' && p.emailStop != null) { no(409, p.emailStop); return; }
        if (way == 'App' && o.Contact__c == null) { no(409, 'no_account'); return; }
        // Taken in turns for one follow-up, so several people writing at the same moment can't pass the day's limit together.
        if (m == null) WIDE.turn(o.Id);
        if (m == null && WIDE.today(o) >= DAY_LIMIT) { no(409, 'too_many'); return; }
        if (m == null) m = new WCF_Staff_Message__c(Send_Key__c = full, Outreach__c = o.Id, Contact__c = o.Contact__c, Way__c = way);
        m.Body__c = text.trim();
        m.State__c = SENDING;
        try {
            WIDE.save(m);
        } catch (System.DmlException e) {   // two presses at the same moment: the first one is the message
            WCF_Staff_Message__c first = WIDE.byKey(full);
            if (first == null) throw e;
            m = first;
            WCF_AppApi.send(200, started(m, p));
            return;
        }
        Map<String, Object> out = started(m, p);
        out.put('fresh', true);
        WCF_AppApi.send(200, out);
    }

    static Map<String, Object> started(WCF_Staff_Message__c m, Person p) {
        return new Map<String, Object>{ 'message' => m.Id, 'state' => m.State__c, 'fresh' => false, 'email' => p.emailStop == null ? p.email : null, 'firstName' => p.firstName };
    }

    static void done(Map<String, Object> b) {
        String state = RESULTS.get(str(b.get('result')));
        Id mid = WCF_AppApi.toId(str(b.get('message')), WCF_Staff_Message__c.SObjectType);
        if (state == null || mid == null) { no(400, 'bad_request'); return; }
        WCF_Staff_Message__c m = WIDE.message(mid);
        if (m == null) { no(404, 'not_found'); return; }
        WCF_Outreach__c o = mine(m.Outreach__c);
        if (o == null) return;
        if (m.State__c == SENDING) {
            WIDE.save(new WCF_Staff_Message__c(Id = m.Id, State__c = state, Sent_On__c = state == FAILED ? null : System.now()));
            if (state != FAILED) {
                String what = m.Way__c == 'App' ? 'Sent a message in the WCF app' : (state == HELD ? 'Wrote an email (not delivered: real email is off here)' : 'Sent an email');
                tried(o, what + ': ' + m.Body__c, null);
            }
        }
        WCF_AppApi.send(200, new Map<String, Object>{ 'ok' => true, 'item' => WCF_AppApi.item(WCF_AppApi.loadAsUser(o.Id)) });
    }

    static void call(Map<String, Object> b) {
        String result = str(b.get('result')), note = b.get('note') == null ? '' : str(b.get('note'));
        if ((result != 'voicemail' && result != 'no_answer') || note == null || note.length() > MAX_NOTE) { no(400, 'bad_request'); return; }
        WCF_Outreach__c o = mine(str(b.get('id')));
        if (o == null) return;
        if (!isOpen(o)) { no(409, 'closed'); return; }
        tried(o, (result == 'voicemail' ? 'Called, left a voicemail' : 'Called, no answer') + (String.isBlank(note) ? '' : ': ' + note), WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId()));
        WCF_AppApi.send(200, new Map<String, Object>{ 'ok' => true, 'item' => WCF_AppApi.item(WCF_AppApi.loadAsUser(o.Id)) });
    }

    static void emails(Map<String, Object> b) {
        String what = str(b.get('do'));
        if (what != 'stop' && what != 'start') { no(400, 'bad_request'); return; }
        WCF_Outreach__c o = mine(str(b.get('id')));
        if (o == null) return;
        if (!WCF_OutreachRetry.inGroup(o)) { no(409, 'closed'); return; }
        if (what == 'start') {
            Person p = person(o);
            if (p.stop != null) { no(409, p.stop); return; }
            if (p.emailStop != null) { no(409, p.emailStop); return; }
            WCF_OutreachRetry.start(o.Id);
        } else WCF_OutreachRetry.stop(o.Id);
        WCF_AppApi.send(200, new Map<String, Object>{ 'ok' => true, 'item' => WCF_AppApi.item(WCF_AppApi.loadAsUser(o.Id)) });
    }

    /** One line of history: when, who, what. The status is never touched, so the follow-up stays open. The same press (key) adds one line only. */
    static void tried(WCF_Outreach__c o, String what, String key) {
        String line = WCF_Outreach.stamp(System.now()) + ' | ' + UserInfo.getName().left(80) + ' | ' + what.replaceAll('\\s+', ' ').trim();
        // Locked while the line is added, so two people logging at once both keep theirs.
        WCF_Outreach__c now = [SELECT Id, Log__c, Last_Try_Key__c FROM WCF_Outreach__c WHERE Id = :o.Id FOR UPDATE];
        WCF_Outreach__c add = new WCF_Outreach__c(Id = o.Id, Log__c = WCF_AppApi.withLine(now.Log__c, line), Last_Update_On__c = System.now(), Last_Update_By__c = UserInfo.getName().left(80));
        if (!WCF_SaveOnce.seen(key, now, add)) update add;
    }

    /** The follow-up, if the signed-in person may work it. Null = already answered. */
    static WCF_Outreach__c mine(String id) {
        Id oid = WCF_AppApi.toId(id, WCF_Outreach__c.SObjectType);
        if (oid == null) { no(400, 'bad_id'); return null; }
        if (!WCF_AppApi.canEdit(oid)) { no(403, 'forbidden'); return null; }
        WCF_Outreach__c o = WCF_AppApi.loadAsUser(oid);
        if (o == null) { no(404, 'not_found'); return null; }
        return WCF_AppApi.refused(o) ? null : o;
    }

    static Boolean isOpen(WCF_Outreach__c o) {
        return o.Status__c == WCF_Outreach.PENDING || (o.Reason__c == WCF_Outreach.REASON_RISK && o.Status__c == WCF_Outreach.CONTACTED) || WCF_OutreachRetry.inGroup(o);
    }
    /** Anything but a website, partner or volunteer inquiry could tell someone reading over their shoulder about a program. */
    static Boolean sensitive(WCF_Outreach__c o) { return !WCF_AppApi.COMMUNITY.contains(o.Reason__c); }

    class Person { String firstName; String phone; String email; String stop; String emailStop; Boolean doNotCall = false; }

    static Person person(WCF_Outreach__c o) {
        Person p = new Person();
        WCF_AppApi.Reach r = WCF_AppApi.reach(o.Id);   // as the signed-in person: they never get an address they can't see
        p.phone = r.phone;
        p.email = r.email;
        WIDE.fill(p, o.Id);
        return p;
    }

    /** What needs more than the staff member's own sharing: keeping and finding their own message by its key, how many went out today, and who asked not to be contacted. */
    without sharing class WideReads {
        void fill(Person p, Id oid) {
            WCF_Outreach__c o = [SELECT Contact__c, Contact__r.FirstName, Contact__r.npsp__Do_Not_Contact__c, Contact__r.npsp__Deceased__c, Contact__r.HasOptedOutOfEmail, Contact__r.DoNotCall,
                Lead__c, Lead__r.FirstName, Lead__r.HasOptedOutOfEmail, Lead__r.DoNotCall FROM WCF_Outreach__c WHERE Id = :oid];
            if (o.Contact__c != null) {
                p.firstName = o.Contact__r.FirstName;
                if (o.Contact__r.npsp__Deceased__c == true || o.Contact__r.npsp__Do_Not_Contact__c == true) p.stop = 'do_not_contact';
                if (o.Contact__r.HasOptedOutOfEmail == true) p.emailStop = 'email_opt_out';
                p.doNotCall = o.Contact__r.DoNotCall == true;
            } else if (o.Lead__c != null) {
                p.firstName = o.Lead__r.FirstName;
                if (o.Lead__r.HasOptedOutOfEmail == true) p.emailStop = 'email_opt_out';
                p.doNotCall = o.Lead__r.DoNotCall == true;
            }
        }
        void turn(Id oid) { WCF_Outreach__c o = [SELECT Id FROM WCF_Outreach__c WHERE Id = :oid FOR UPDATE]; }
        void save(WCF_Staff_Message__c m) { upsert m; }
        WCF_Staff_Message__c byKey(String full) {
            List<WCF_Staff_Message__c> ms = [SELECT Id, State__c, Way__c, Outreach__c, Body__c FROM WCF_Staff_Message__c WHERE Send_Key__c = :full LIMIT 1];
            return ms.isEmpty() ? null : ms[0];
        }
        /** Only the staff member who wrote it says what became of it. Locked, so saying it twice at once adds one line. */
        WCF_Staff_Message__c message(Id mid) {
            List<WCF_Staff_Message__c> ms = [SELECT Id, State__c, Way__c, Outreach__c, Body__c FROM WCF_Staff_Message__c WHERE Id = :mid AND CreatedById = :UserInfo.getUserId() FOR UPDATE];
            return ms.isEmpty() ? null : ms[0];
        }
        Integer today(WCF_Outreach__c o) {
            DateTime since = System.now().addDays(-1);
            return o.Contact__c == null
                ? [SELECT COUNT() FROM WCF_Staff_Message__c WHERE Outreach__c = :o.Id AND State__c != :FAILED AND CreatedDate > :since]
                : [SELECT COUNT() FROM WCF_Staff_Message__c WHERE Contact__c = :o.Contact__c AND State__c != :FAILED AND CreatedDate > :since];
        }
    }
    static final WideReads WIDE = new WideReads();

    static String route() { return RestContext.request.requestURI.substringBefore('?').substringAfter('/wcfappreach/v1/').removeEnd('/').toLowerCase(); }
    static String flat(String s) { return s == null ? '' : s.replaceAll('\\s+', ' ').trim(); }
    static String str(Object x) { return x instanceof String ? (String) x : null; }
    static void no(Integer status, String code) { WCF_AppApi.send(status, WCF_AppApi.err(code)); }
    static void broke(String how, Exception e) {
        System.debug(LoggingLevel.ERROR, 'WCF_AppReach ' + how + ' ' + e.getTypeName() + ': ' + e.getMessage());
        no(500, 'server_error');
    }
}
