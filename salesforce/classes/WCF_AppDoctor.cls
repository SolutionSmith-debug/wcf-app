/**
 * WCF_AppDoctor: a Resiliency participant's primary care doctor (Seth, Dec 24 2026: "we are going to get their primary care
 * provider, contact information, so we should be able to have that stored on their profile and a way for us to send emails or
 * phone numbers to that person from their profile"). The "Primary care doctor" panel on a person's page in the WCF web app.
 *
 *   GET  /services/apexrest/wcfapp/v1/doctor/of?id=<Contact Id>
 *   POST /services/apexrest/wcfapp/v1/doctor/save    {"person","name","clinic","phone","email","permission"}
 *   POST /services/apexrest/wcfapp/v1/doctor/remove  {"person"}   the details go; the emails and calls stay in the history
 *   POST /services/apexrest/wcfapp/v1/doctor/start   {"person","text","key"}   keeps an email before the app sends it
 *   POST /services/apexrest/wcfapp/v1/doctor/done    {"message","result":"sent"|"held"|"failed"}   what became of it
 *   POST /services/apexrest/wcfapp/v1/doctor/call    {"person","result":"reached"|"voicemail"|"no_answer","note","key"}
 * GET, save, remove and call answer with the panel as it is now. The same key again is the same email or call.
 *
 * For the Resiliency track and for leadership who can read program enrollments, about someone they can open, never themselves.
 * No permission set opens the two objects: this class reads and writes them only after those checks. The permission a
 * participant signs is handled outside the app; here it is one tick, and a missing one is a reminder, not a stop.
 * Contract mirrored in the app's worker/doctor.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/doctor/*')
global with sharing class WCF_AppDoctor {
    static final Integer MAX_TEXT = 1000, MAX_NOTE = 500, MAX_HISTORY = 100;
    /** Emails to one person's doctor in a day, by everyone together. */
    @TestVisible static final Integer DAY_LIMIT = 5;
    static final String SENDING = 'Sending', FAILED = 'Failed';
    static final Map<String, String> RESULTS = new Map<String, String>{ 'sent' => 'Sent', 'held' => 'Held', 'failed' => FAILED };
    static final Map<String, String> CALLS = new Map<String, String>{ 'reached' => 'Reached', 'voicemail' => 'Voicemail', 'no_answer' => 'No answer' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'of') throw no(404, 'not_found');
            if (req.params.size() != 1) throw no(400, 'bad_id');
            WCF_AppNextClass.send(200, panel(person(req.params.get('id'))));
        } catch (Exception e) { WCF_AppNextClass.failed('doctor GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (!new Set<String>{ 'save', 'remove', 'start', 'done', 'call' }.contains(r) || !req.params.isEmpty()) throw no(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            if (r == 'done') { done(b); return; }
            Contact who = person(b.get('person'));
            if (r == 'start') { start(who, b); return; }
            if (r == 'save') save(who, b); else if (r == 'remove') remove(who, b); else call(who, b);
            WCF_AppNextClass.send(200, panel(who));
        } catch (Exception e) { WCF_AppNextClass.failed('doctor POST', e); }
    }

    /** The person, if the signed-in staff member may see their doctor. */
    static Contact person(Object raw) {
        if (!WCF_AppTracks.opens(WCF_AppTracks.RESILIENCY)) throw no(403, 'forbidden');
        Id pid = WCF_AppNextClass.toId(raw, Contact.SObjectType);
        if (pid == null) throw no(400, 'bad_id');
        if (WCF_AppSafety.isOwn(pid)) throw no(403, 'own_record');
        List<Contact> cs = [SELECT Id, Name FROM Contact WHERE Id = :pid WITH USER_MODE LIMIT 1];
        if (cs.isEmpty()) throw no(404, 'not_found');
        return cs[0];
    }

    static Map<String, Object> panel(Contact who) {
        WCF_Doctor__c d = WIDE.doctor(who.Id);
        List<Object> history = new List<Object>();
        for (WCF_Doctor_Contact__c x : WIDE.history(who.Id)) history.add(new Map<String, Object>{ 'id' => x.Id, 'way' => x.Way__c, 'state' => x.State__c,
            'text' => x.Body__c, 'doctor' => x.Doctor__c, 'on' => x.CreatedDate, 'by' => x.CreatedBy.Name });
        return new Map<String, Object>{ 'personId' => who.Id, 'personName' => who.Name, 'stop' => WIDE.stopped(who.Id), 'history' => history,
            'doctor' => d == null ? null : new Map<String, Object>{ 'name' => d.Doctor_Name__c, 'clinic' => d.Clinic__c, 'phone' => d.Phone__c, 'email' => d.Email__c,
                'permission' => d.Permission_On_File__c, 'permissionOn' => d.Permission_Ticked_On__c == null ? null : String.valueOf(d.Permission_Ticked_On__c),
                'by' => d.LastModifiedBy.Name, 'on' => d.LastModifiedDate } };
    }

    static void save(Contact who, Map<String, Object> b) {
        if (!new Set<String>{ 'person', 'name', 'clinic', 'phone', 'email', 'permission' }.containsAll(b.keySet()) || !(b.get('permission') instanceof Boolean)) throw no(400, 'bad_request');
        String name = text(b.get('name'), 80), clinic = text(b.get('clinic'), 120), phone = text(b.get('phone'), 40), email = text(b.get('email'), 80);
        if ((name == null && clinic == null) || (phone == null && email == null)) throw no(400, 'bad_request');
        WIDE.hold(who.Id);
        WCF_Doctor__c was = WIDE.doctor(who.Id);
        WCF_Doctor__c d = was == null ? new WCF_Doctor__c(Contact__c = who.Id) : new WCF_Doctor__c(Id = was.Id);
        Boolean ok = (Boolean) b.get('permission');
        d.Doctor_Name__c = name; d.Clinic__c = clinic; d.Phone__c = phone; d.Email__c = email;
        d.Permission_On_File__c = ok;
        d.Permission_Ticked_On__c = !ok ? null : was != null && was.Permission_On_File__c ? was.Permission_Ticked_On__c : WCF_AppApi.todayEt();
        WIDE.save(d);
    }

    static void remove(Contact who, Map<String, Object> b) {
        if (b.size() != 1) throw no(400, 'bad_request');
        WIDE.hold(who.Id);
        WIDE.forget(who.Id);
    }

    static void start(Contact who, Map<String, Object> b) {
        String words = text(b.get('text'), MAX_TEXT), full = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (words == null || full == null || b.size() != 3) throw no(400, 'bad_request');
        // Taken in turns for one person, so two presses at once are one email and the day's limit holds.
        WIDE.hold(who.Id);
        WCF_Doctor__c d = WIDE.doctor(who.Id);
        WCF_Doctor_Contact__c m = WIDE.byKey(full);
        // The app sends the words it was given, so a key never stands for other words, or another person, than the ones kept here.
        if (m != null && (m.Contact__c != who.Id || m.Way__c != 'Email' || (m.State__c != FAILED && flat(m.Body__c) != flat(words)))) throw no(400, 'bad_request');
        Boolean fresh = m == null || m.State__c == FAILED;
        if (fresh) {
            if (WIDE.stopped(who.Id)) throw no(409, 'do_not_contact');
            if (d == null || d.Email__c == null) throw no(409, 'no_email');
            if (WIDE.today(who.Id) >= DAY_LIMIT) throw no(409, 'too_many');
            if (m == null) m = new WCF_Doctor_Contact__c(Contact__c = who.Id, Way__c = 'Email', Send_Key__c = full);
            m.Body__c = words; m.State__c = SENDING; m.Doctor__c = label(d);
            WIDE.keep(m);
        }
        WCF_AppNextClass.send(200, new Map<String, Object>{ 'personId' => who.Id, 'message' => m.Id, 'state' => m.State__c, 'fresh' => fresh,
            'email' => d == null ? null : d.Email__c, 'name' => d == null ? null : d.Doctor_Name__c });
    }

    static void done(Map<String, Object> b) {
        if (!WCF_AppTracks.opens(WCF_AppTracks.RESILIENCY)) throw no(403, 'forbidden');
        Object said = b.get('result');
        String state = said instanceof String ? RESULTS.get((String) said) : null;
        Id mid = WCF_AppNextClass.toId(b.get('message'), WCF_Doctor_Contact__c.SObjectType);
        if (state == null || mid == null || b.size() != 2) throw no(400, 'bad_request');
        WCF_Doctor_Contact__c m = WIDE.mine(mid);
        if (m == null) throw no(404, 'not_found');
        if (m.State__c == SENDING) WIDE.keep(new WCF_Doctor_Contact__c(Id = m.Id, State__c = state));
        WCF_AppNextClass.send(200, panel(person(m.Contact__c)));
    }

    static void call(Contact who, Map<String, Object> b) {
        Object said = b.get('result'), note = b.get('note');
        String state = said instanceof String ? CALLS.get((String) said) : null, full = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (state == null || !new Set<String>{ 'person', 'result', 'note', 'key' }.containsAll(b.keySet())) throw no(400, 'bad_request');
        String words = text(note, MAX_NOTE);
        WIDE.hold(who.Id);
        if (full != null && WIDE.byKey(full) != null) return;
        WCF_Doctor__c d = WIDE.doctor(who.Id);
        if (d == null) throw no(409, 'no_doctor');
        WIDE.keep(new WCF_Doctor_Contact__c(Contact__c = who.Id, Way__c = 'Call', State__c = state, Body__c = words, Doctor__c = label(d), Send_Key__c = full));
    }

    static String label(WCF_Doctor__c d) { return d.Doctor_Name__c == null ? d.Clinic__c : d.Doctor_Name__c; }
    static String flat(String s) { return s == null ? '' : s.replaceAll('\\s+', ' ').trim(); }
    /** Trimmed, or null when blank. Anything that isn't text, or is too long, is refused. */
    static String text(Object x, Integer max) {
        if (x == null) return null;
        if (!(x instanceof String) || ((String) x).length() > max) throw no(400, 'bad_request');
        return String.isBlank((String) x) ? null : ((String) x).trim();
    }
    static WCF_AppNextClass.StopException no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }

    /** The two objects no permission set opens. Every caller has been through person() or wrote the row themselves. */
    without sharing class WideReads {
        /** The newest one: after two records of one person are merged there can be two. */
        WCF_Doctor__c doctor(Id pid) {
            List<WCF_Doctor__c> ds = [SELECT Id, Doctor_Name__c, Clinic__c, Phone__c, Email__c, Permission_On_File__c, Permission_Ticked_On__c, LastModifiedDate, LastModifiedBy.Name
                FROM WCF_Doctor__c WHERE Contact__c = :pid ORDER BY LastModifiedDate DESC, Name DESC LIMIT 1];
            return ds.isEmpty() ? null : ds[0];
        }
        /** Failed emails never went, so they aren't history. */
        List<WCF_Doctor_Contact__c> history(Id pid) {
            return [SELECT Id, Way__c, State__c, Body__c, Doctor__c, CreatedDate, CreatedBy.Name FROM WCF_Doctor_Contact__c
                WHERE Contact__c = :pid AND State__c != :FAILED ORDER BY CreatedDate DESC, Name DESC LIMIT :MAX_HISTORY];
        }
        /** Only ever stops an email, so it is read whatever the staff member's own field access. */
        Boolean stopped(Id pid) {
            Contact c = [SELECT npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :pid];
            return c.npsp__Do_Not_Contact__c == true || c.npsp__Deceased__c == true;
        }
        void hold(Id pid) { List<Contact> held = [SELECT Id FROM Contact WHERE Id = :pid FOR UPDATE]; }
        void save(WCF_Doctor__c d) { upsert d; }
        void forget(Id pid) { delete [SELECT Id FROM WCF_Doctor__c WHERE Contact__c = :pid]; }
        void keep(WCF_Doctor_Contact__c m) { upsert m; }
        WCF_Doctor_Contact__c byKey(String full) {
            List<WCF_Doctor_Contact__c> ms = [SELECT Id, Contact__c, Way__c, State__c, Body__c FROM WCF_Doctor_Contact__c WHERE Send_Key__c = :full LIMIT 1];
            return ms.isEmpty() ? null : ms[0];
        }
        /** Only the staff member who wrote it says what became of it. */
        WCF_Doctor_Contact__c mine(Id mid) {
            List<WCF_Doctor_Contact__c> ms = [SELECT Id, Contact__c, State__c FROM WCF_Doctor_Contact__c WHERE Id = :mid AND Way__c = 'Email' AND CreatedById = :UserInfo.getUserId() FOR UPDATE];
            return ms.isEmpty() ? null : ms[0];
        }
        Integer today(Id pid) {
            DateTime since = System.now().addDays(-1);
            return [SELECT COUNT() FROM WCF_Doctor_Contact__c WHERE Contact__c = :pid AND Way__c = 'Email' AND State__c != :FAILED AND CreatedDate > :since];
        }
    }
    static final WideReads WIDE = new WideReads();

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/doctor/').removeEnd('/').toLowerCase();
    }
}
