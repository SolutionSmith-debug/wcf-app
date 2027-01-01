/**
 * WCF_AppAlerts: alerts in the WCF web app, always as the signed-in staff user ("with sharing" + USER_MODE). Seth,
 * Dec 21 2026: "the daily reports should show up as alerts because all of the information will be available in a
 * holistic manner for the back-end office staff." Each thing the daily report emails list (a new interest form, an
 * intake, a new service dog application, a website inquiry, a form problem...) becomes one alert, newest first, for the
 * last DAYS days, until the person marks it done.
 *
 *   GET  /services/apexrest/wcfalerts/v1/feed                    this user's alerts
 *   POST /services/apexrest/wcfalerts/v1/done     {"keys":[..]}  mark alerts done (each key = kind:recordId:YYYY-MM-DD)
 *   POST /services/apexrest/wcfalerts/v1/undone   {"keys":[..]}  put them back
 *   GET  /services/apexrest/wcfalerts/v1/settings                 the Alerts and reports page (super admins only)
 *   POST /services/apexrest/wcfalerts/v1/settings {...}           change one alert kind or report email (WCF_AlertSettings.save)
 *
 * Who gets what: WCF_AlertSettings (on or off, everyone with access or chosen people) and then the person's own
 * Salesforce access, because every list is read as them: a record they can't read never becomes their alert. High-risk
 * results reach safety responders only (WCF_AppSafety). Nobody gets an alert about their own participant record.
 * An alert carries a kind, a name, a day and one plain detail (a stage, a check-in wave, an event, a form): never a score,
 * answer, note, concern wording, removal reason or the message someone wrote. Which alerts a person marked done is kept
 * on their own private WCF_Alert_Inbox__c (keys only, 30 days). Contract mirrored in the app's worker/alerts.ts.
 */
@RestResource(urlMapping='/wcfalerts/v1/*')
global with sharing class WCF_AppAlerts {
    public static final Integer DAYS = 14, PER_KIND = 50, MAX_ITEMS = 200, KEEP_DAYS = 30, MAX_KEYS = 200, MAX_KEPT = 3000;
    static final String TZ = 'America/New_York';
    static final Pattern KEY = Pattern.compile('[a-z_]{2,20}:[a-zA-Z0-9]{15,18}:\\d{4}-\\d{2}-\\d{2}');
    static final String COMMUNITY_LINK = '/summary/community';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r == 'feed') { send(200, feed()); return; }
            if (r == 'settings') { send(200, WCF_AlertSettings.screen()); return; }
            send(404, err('not_found'));
        } catch (WCF_AlertSettings.NotAllowedException e) {
            send(403, err('forbidden'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAlerts GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'done' && r != 'undone' && r != 'settings') { send(404, err('not_found')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'settings') {
                try { send(200, WCF_AlertSettings.save(body)); }
                catch (WCF_AlertSettings.SettingException e) { send(400, err(e.getMessage())); }
                return;
            }
            List<String> keys = keysFrom(body.get('keys'));
            if (keys == null || body.size() != 1) { send(400, err('bad_request')); return; }
            send(200, new Map<String, Object>{ 'ok' => true, 'done' => mark(keys, r == 'done') });
        } catch (WCF_AlertSettings.NotAllowedException e) {
            send(403, err('forbidden'));
        } catch (System.DmlException e) {
            Boolean noAccess = e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY;
            send(noAccess ? 403 : 400, err(noAccess ? 'forbidden' : 'rejected'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppAlerts POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // ── the feed ─────────────────────────────────────────────────────────────

    public static Map<String, Object> feed() {
        Id me = UserInfo.getUserId();
        Date today = WCF_AppApi.todayEt();
        Date sinceDay = today.addDays(-DAYS);
        DateTime since = midnightEt(sinceDay);
        List<Item> items = new List<Item>();
        List<Object> kinds = new List<Object>();
        // A kind is read PER_KIND at a time, newest first. For each one this person marked done, one more is read: without
        // that, once the newest of a busy kind (more than PER_KIND in these days) were done, the older ones never showed.
        Set<String> done = doneKeys();
        Map<String, Integer> doneOf = new Map<String, Integer>();
        for (String d : done) {
            String kindKey = d.substringBefore(':');
            doneOf.put(kindKey, (doneOf.containsKey(kindKey) ? doneOf.get(kindKey) : 0) + 1);
        }
        // The alerts are the work before and around a class, none of it a class facilitator's.
        Boolean noneOfIt = WCF_AppTracks.classesOnly();
        for (WCF_AlertSettings.Kind k : WCF_AlertSettings.KINDS) {
            if (noneOfIt || !WCF_AlertSettings.alertFor(k.key, me) || !gateOk(k.gate)) continue;
            List<Item> found;
            try { found = read(k.key, since, sinceDay, today, PER_KIND + (doneOf.containsKey(k.key) ? doneOf.get(k.key) : 0)); }
            catch (Exception e) { continue; }   // the person can't read this list: no alerts of this kind for them
            kinds.add(new Map<String, Object>{ 'key' => k.key, 'label' => k.label, 'area' => k.area });
            for (Item i : found) { i.kind = k; items.add(i); }
        }

        Set<Id> own = WCF_AppSafety.ownContacts();
        List<Item> keep = new List<Item>();
        Integer doneCount = 0;
        for (Item i : items) {
            if (i.personId != null && own.contains(i.personId)) continue;   // never their own participant record
            if (done.contains(i.key())) { doneCount++; continue; }
            keep.add(i);
        }
        keep.sort();
        List<Object> rows = new List<Object>();
        for (Item i : keep) {
            if (rows.size() >= MAX_ITEMS) break;
            rows.add(i.toMap());
        }
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'days' => DAYS, 'count' => keep.size(), 'done' => doneCount, 'items' => rows,
            'kinds' => kinds, 'superAdmin' => WCF_AlertSettings.isSuperAdmin()
        };
    }

    static Boolean gateOk(String gate) {
        if (gate == 'responder') return WCF_AppSafety.canSeeFlags();
        if (gate == 'admin') return WCF_AppViews.isAdmin();
        return true;
    }

    /** One alert. Sorted newest first. */
    public class Item implements Comparable {
        public WCF_AlertSettings.Kind kind;
        public Id recordId, personId;
        public String name, detail, link;
        public DateTime at;     // when it happened, if known to the minute
        public Date day;        // the Eastern day it happened
        public Item(Id recordId, Id personId, String name, String detail, DateTime at, Date day, String link) {
            this.recordId = recordId; this.personId = personId; this.name = String.isBlank(name) ? 'Unknown person' : name.left(120);
            this.detail = detail == null ? null : detail.left(120); this.at = at; this.day = at != null ? WCF_AppAlerts.dayEt(at) : day; this.link = link;
        }
        public String key() { return kind.key + ':' + recordId + ':' + String.valueOf(day); }
        DateTime sortTime() { return at != null ? at : WCF_AppAlerts.midnightEt(day).addHours(12); }
        public Integer compareTo(Object o) {
            DateTime a = sortTime(), b = ((Item) o).sortTime();
            return a == b ? 0 : (a > b ? -1 : 1);
        }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{
                'key' => key(), 'kind' => kind.key, 'area' => kind.area, 'title' => kind.label, 'name' => name, 'detail' => detail,
                'personId' => personId, 'link' => link, 'on' => String.valueOf(day), 'at' => WCF_AppApi.iso(at)
            };
        }
    }

    static String person(Id contactId) { return contactId == null ? null : '/person/' + contactId; }

    /** One kind's list, the newest n, read as the signed-in user. Throws when they can't read it. */
    @TestVisible static List<Item> read(String kind, DateTime since, Date sinceDay, Date today, Integer n) {
        List<Item> out = new List<Item>();
        if (kind == 'interest') {
            for (Contact c : [SELECT Id, Name, Interest_Date__c FROM Contact WHERE Interest_Date__c >= :sinceDay AND Interest_Date__c <= :today
                    AND Interest_Status__c != null AND Interest_Status__c NOT IN ('Declined', 'Disqualified', 'Removed')
                    WITH USER_MODE ORDER BY Interest_Date__c DESC LIMIT :n])
                out.add(new Item(c.Id, c.Id, c.Name, null, null, c.Interest_Date__c, person(c.Id)));
        } else if (kind == 'intake') {
            for (Assessment_Result__c a : [SELECT Id, Contact__c, Contact__r.Name, CreatedDate FROM Assessment_Result__c
                    WHERE Assessment_Wave__c = 'Baseline' AND CreatedDate >= :since AND Contact__c != null
                    WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :n])
                out.add(new Item(a.Id, a.Contact__c, a.Contact__r == null ? null : a.Contact__r.Name, null, a.CreatedDate, null, person(a.Contact__c)));
        } else if (kind == WCF_AlertSettings.HIGH_RISK || kind == 'call_request') {
            String reason = kind == 'call_request' ? WCF_AppApi.REASON_CALL : WCF_Outreach.REASON_RISK;
            for (WCF_Outreach__c o : [SELECT Id, Status__c, Opened_On__c, Contact__c, Contact__r.Name FROM WCF_Outreach__c
                    WHERE Reason__c = :reason AND Opened_On__c >= :since WITH USER_MODE ORDER BY Opened_On__c DESC LIMIT :n])
                out.add(new Item(o.Id, o.Contact__c, o.Contact__r == null ? null : o.Contact__r.Name, o.Status__c, o.Opened_On__c, null, person(o.Contact__c)));
        } else if (kind == 'lapsed') {
            for (Wave_Schedule__c w : [SELECT Id, Wave__c, Lapsed_On__c, Participant__c, Participant__r.Name FROM Wave_Schedule__c
                    WHERE Status__c = 'Lapsed' AND Lapsed_On__c >= :sinceDay WITH USER_MODE ORDER BY Lapsed_On__c DESC LIMIT :n])
                out.add(new Item(w.Id, w.Participant__c, w.Participant__r == null ? null : w.Participant__r.Name,
                    String.isBlank(w.Wave__c) ? null : w.Wave__c + ' check-in', null, w.Lapsed_On__c, person(w.Participant__c)));
        } else if (kind == 'removal') {
            for (WCF_Program_Removal__c x : [SELECT Id, Contact__c, Contact__r.Name, Outcome__c, Removed_On__c, Reinstated_On__c
                    FROM WCF_Program_Removal__c WHERE Program__c = 'Resiliency Program' AND (Removed_On__c >= :since OR Reinstated_On__c >= :since)
                    WITH USER_MODE ORDER BY Removed_On__c DESC LIMIT :n]) {
                Boolean back = x.Reinstated_On__c != null && x.Reinstated_On__c >= since;
                out.add(new Item(x.Id, x.Contact__c, x.Contact__r == null ? null : x.Contact__r.Name,
                    back ? 'Reinstated' : (String.isBlank(x.Outcome__c) ? 'Removed' : x.Outcome__c), back ? x.Reinstated_On__c : x.Removed_On__c, null, person(x.Contact__c)));
            }
        } else if (kind == 'dog_app') {
            String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
            for (WCF_Program__c p : [SELECT Id, CreatedDate, Contact__c, Contact__r.Name, Service_Dog_Stage__c, Signature_Date__c,
                    Application_Submitted_Date__c FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType)
                    WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 300]) {
                DateTime sub = WCF_ServiceDogReport.submitted(p);
                if (sub == null || sub < since || p.Service_Dog_Stage__c == 'Registration Started' || out.size() >= n) continue;
                out.add(new Item(p.Id, p.Contact__c, p.Contact__r == null ? null : p.Contact__r.Name, p.Service_Dog_Stage__c, sub, null, '/service-dog/application/' + p.Id));
            }
        } else if (kind == 'dog_checkin') {
            // Read by name so this class compiles in an org without the dog check-in objects.
            for (SObject r : Database.query('SELECT Id, Dog__r.Name, Handler__c, Handler__r.Name, Completed_On__c, Serious_Aggression__c '
                    + 'FROM Dog_Behavior_Assessment__c WHERE Dog__c != null AND Completed_On__c >= :since ORDER BY Completed_On__c DESC LIMIT :n', AccessLevel.USER_MODE)) {
                SObject dog = r.getSObject('Dog__r'), handler = r.getSObject('Handler__r');
                String dogName = dog == null ? null : (String) dog.get('Name');
                Boolean flagged = r.get('Serious_Aggression__c') == true;
                Id hid = (Id) r.get('Handler__c');
                out.add(new Item(r.Id, hid, handler == null ? null : (String) handler.get('Name'),
                    (String.isBlank(dogName) ? 'Dog' : dogName) + (flagged ? ', flagged for a trainer' : ''), (DateTime) r.get('Completed_On__c'), null, person(hid)));
            }
        } else if (kind == 'upload') {
            for (SObject u : Database.query('SELECT Id, Kind__c, Handler__c, Handler__r.Name, CreatedDate FROM WCF_Handler_Upload__c '
                    + 'WHERE Seen_By_Staff__c = false AND CreatedDate >= :since ORDER BY CreatedDate DESC LIMIT :n', AccessLevel.USER_MODE)) {
                SObject handler = u.getSObject('Handler__r');
                out.add(new Item(u.Id, (Id) u.get('Handler__c'), handler == null ? null : (String) handler.get('Name'), (String) u.get('Kind__c'),
                    (DateTime) u.get('CreatedDate'), null, '/service-dog/uploads'));
            }
        } else if (kind == 'quiz') {
            String toMark = 'To mark';
            for (SObject t : Database.query('SELECT Id, Contact__c, Contact__r.Name, Module__r.Title__c, Submitted_At__c FROM WCF_Quiz_Attempt__c '
                    + 'WHERE Status__c = :toMark AND Submitted_At__c >= :since ORDER BY Submitted_At__c DESC LIMIT :n', AccessLevel.USER_MODE)) {
                SObject c = t.getSObject('Contact__r'), m = t.getSObject('Module__r');
                out.add(new Item(t.Id, (Id) t.get('Contact__c'), c == null ? null : (String) c.get('Name'), m == null ? null : (String) m.get('Title__c'),
                    (DateTime) t.get('Submitted_At__c'), null, '/training'));
            }
        } else if (kind == 'inquiry' || kind == 'partner' || kind == 'volunteer') {
            String reason = kind == 'inquiry' ? WCF_Inquiry.REASON_INQUIRY : kind == 'partner' ? WCF_Inquiry.REASON_PARTNER : WCF_Inquiry.REASON_VOLUNTEER;
            for (WCF_Outreach__c o : [SELECT Id, Opened_On__c, Contact__c, Contact__r.Name, Lead__c, Lead__r.Name FROM WCF_Outreach__c
                    WHERE Reason__c = :reason AND Opened_On__c >= :since WITH USER_MODE ORDER BY Opened_On__c DESC LIMIT :n]) {
                String nm = o.Lead__r != null ? o.Lead__r.Name : (o.Contact__r == null ? null : o.Contact__r.Name);
                out.add(new Item(o.Id, o.Contact__c, nm, null, o.Opened_On__c, null, o.Contact__c != null ? person(o.Contact__c) : COMMUNITY_LINK));
            }
        } else if (kind == 'event_signup') {
            Id rt = WCF_EventSignups.rtId();
            if (rt == null) return out;
            // An event marked Private is left out whole, as on a person's timeline and Summaries. Found first, so its sign-ups never take up one of the n places.
            Set<Id> events = new Set<Id>();
            for (AggregateResult g : [SELECT CampaignId cid FROM CampaignMember WHERE Campaign.RecordTypeId = :rt AND CreatedDate >= :since
                    AND Status NOT IN :WCF_AppEvents.INVITED WITH USER_MODE GROUP BY CampaignId]) events.add((Id) g.get('cid'));
            Set<Id> hidden = WCF_PersonActivity.privateAmong(events);
            for (CampaignMember m : [SELECT Id, Name, ContactId, CreatedDate, Campaign.Name FROM CampaignMember
                    WHERE Campaign.RecordTypeId = :rt AND CreatedDate >= :since AND Status NOT IN :WCF_AppEvents.INVITED
                    AND CampaignId NOT IN :hidden WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :n])
                out.add(new Item(m.Id, m.ContactId, m.Name, m.Campaign == null ? null : m.Campaign.Name, m.CreatedDate, null,
                    m.ContactId != null ? person(m.ContactId) : COMMUNITY_LINK));
        } else if (kind == 'form_error') {
            String src = WCF_FormErrors.SRC_FA;
            for (WCF_Form_Error__c f : [SELECT Id, Name, Form__c, Status__c, Received_On__c FROM WCF_Form_Error__c
                    WHERE Source__c = :src AND Received_On__c >= :since WITH USER_MODE ORDER BY Received_On__c DESC LIMIT :n])
                out.add(new Item(f.Id, null, String.isBlank(f.Form__c) ? f.Name : f.Form__c, f.Status__c, f.Received_On__c, null, '/systems'));
        } else if (kind == 'job_failed') {
            for (AsyncApexJob j : [SELECT Id, JobType, CreatedDate, CompletedDate, ApexClass.Name FROM AsyncApexJob
                    WHERE Status = 'Failed' AND CreatedDate >= :since ORDER BY CreatedDate DESC LIMIT :n])
                out.add(new Item(j.Id, null, j.ApexClass == null ? 'A scheduled job' : j.ApexClass.Name, j.JobType,
                    j.CompletedDate != null ? j.CompletedDate : j.CreatedDate, null, '/systems'));
        }
        return out;
    }

    // ── done ─────────────────────────────────────────────────────────────────

    /** Valid alert keys, or null when the list isn't one. */
    @TestVisible static List<String> keysFrom(Object o) {
        if (!(o instanceof List<Object>)) return null;
        List<Object> l = (List<Object>) o;
        if (l.isEmpty() || l.size() > MAX_KEYS) return null;
        List<String> out = new List<String>();
        for (Object x : l) {
            if (!(x instanceof String) || !KEY.matcher((String) x).matches()) return null;
            String k = (String) x;
            if (WCF_AlertSettings.kind(k.substringBefore(':')) == null) return null;
            String day = k.substringAfterLast(':');
            try { if (String.valueOf(Date.valueOf(day)) != day) return null; } catch (Exception e) { return null; }
            out.add(k);
        }
        return out;
    }

    static Set<String> doneKeys() {
        try {
            Id me = UserInfo.getUserId();
            Set<String> out = new Set<String>();
            for (WCF_Alert_Inbox__c b : [SELECT Done_Keys__c FROM WCF_Alert_Inbox__c WHERE OwnerId = :me WITH USER_MODE ORDER BY CreatedDate LIMIT 5])
                out.addAll(lines(b.Done_Keys__c));
            return out;
        } catch (Exception e) { return new Set<String>(); }    // can't read the inbox: nothing is hidden
    }

    /**
     * Add (done) or take away (undone) keys on the user's own inbox; keys older than KEEP_DAYS fall off. Returns how many
     * are kept. One inbox per person (owned by them); should two ever exist, the first keeps everything and the rest are emptied.
     */
    static Integer mark(List<String> keys, Boolean done) {
        Id me = UserInfo.getUserId();
        List<WCF_Alert_Inbox__c> box = [SELECT Id, Done_Keys__c FROM WCF_Alert_Inbox__c WHERE OwnerId = :me LIMIT 5 FOR UPDATE];
        Set<String> kept = new Set<String>();
        for (WCF_Alert_Inbox__c b : box) kept.addAll(lines(b.Done_Keys__c));
        if (done) kept.addAll(keys); else kept.removeAll(keys);
        Date floor = WCF_AppApi.todayEt().addDays(-KEEP_DAYS);
        // Each key with its day in front, only to sort them by day.
        List<String> byDay = new List<String>();
        for (String k : kept) {
            Date d;
            try { d = Date.valueOf(k.substringAfterLast(':')); } catch (Exception e) { continue; }
            if (d >= floor) byDay.add(String.valueOf(d) + '\n' + k);
        }
        byDay.sort();
        // The newest that fit. The field has room for far fewer than MAX_KEPT keys, and Salesforce refuses a save that is
        // longer than the field: every "done" then failed until old keys aged out. So the ones from the oldest days give way
        // (a line break is counted as two characters, to be safe).
        Integer room = WCF_Alert_Inbox__c.Done_Keys__c.getDescribe().getLength(), used = 0;
        List<String> out = new List<String>();
        for (Integer i = byDay.size() - 1; i >= 0 && out.size() < MAX_KEPT; i--) {
            String k = byDay[i].substringAfter('\n');
            if (used + k.length() + 2 > room) break;
            used += k.length() + 2;
            out.add(k);
        }
        String text = out.isEmpty() ? null : String.join(out, '\n');
        if (box.isEmpty()) {
            Database.insert(new WCF_Alert_Inbox__c(Done_Keys__c = text), AccessLevel.USER_MODE);
        } else {
            List<WCF_Alert_Inbox__c> upd = new List<WCF_Alert_Inbox__c>();
            for (Integer i = 0; i < box.size(); i++) upd.add(new WCF_Alert_Inbox__c(Id = box[i].Id, Done_Keys__c = i == 0 ? text : null));
            Database.update(upd, AccessLevel.USER_MODE);
        }
        return out.size();
    }

    static Set<String> lines(String s) {
        Set<String> out = new Set<String>();
        if (String.isNotBlank(s)) for (String x : s.split('\n')) if (String.isNotBlank(x)) out.add(x.trim());
        return out;
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    public static Date dayEt(DateTime t) { return t == null ? null : Date.valueOf(t.format('yyyy-MM-dd', TZ)); }
    /** Midnight Eastern at the start of that day, whatever the user's own time zone is. */
    public static DateTime midnightEt(Date d) {
        DateTime g = DateTime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0));
        return g.addSeconds(-TimeZone.getTimeZone(TZ).getOffset(g) / 1000);
    }
    @TestVisible static String route(String uri) {
        if (uri == null) return '';
        return uri.substringBefore('?').substringAfter('/wcfalerts/v1/').removeEnd('/').toLowerCase();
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
