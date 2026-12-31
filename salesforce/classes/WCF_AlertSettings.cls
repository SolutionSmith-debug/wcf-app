/**
 * WCF_AlertSettings: what the WCF web app's super admins control on the Alerts and reports page. Seth, Dec 21 2026: "From
 * the dashboard, we should be able to adjust the daily reports. And who sees them", and "the daily reports should show up
 * as alerts because all of the information will be available in a holistic manner for the back-end office staff."
 *
 *  - ALERTS in the app (WCF_AppAlerts): one kind for each thing the daily report emails list. Each kind is on or off, and
 *    goes either to everyone whose own Salesforce access lets them read it or only to the people chosen. A setting can
 *    only narrow: an alert still shows only when the person can read the record (WCF_AppAlerts reads as the user),
 *    high-risk results reach safety responders only (WCF_AppSafety), and no alert carries a score, answer, note or
 *    reason. High-risk results are locked on for every responder. Each kind can also post a content-free Google Chat
 *    notice (WCF_ChatAlerts): chatSpace(kind).
 *  - REPORT EMAILS (WCF_ProgramReport, WCF_ServiceDogReport, WCF_Inquiry): on or off, which sections, and who gets them,
 *    chosen from the staff address book those emails already use (WCF_Outreach staff keys; the addresses stay in
 *    Salesforce, never in the app's code). With nothing saved, an email keeps its built-in recipients and sections. WCF
 *    Admin stays on every summary and info@ on every daily summary (Seth, Dec 9 2026): those two can't be taken off.
 *
 * The emails and the Chat notices load this class by name (Callable), so they never have to compile against it and a
 * scheduled report job never blocks its deploys:
 *   call('active',     {report})               Boolean, true when nothing is saved
 *   call('recipients', {report, defaults})     List<String> staff keys, the defaults when nothing is saved or everyone chosen has left
 *   call('shows',      {report, section})      Boolean, true when nothing is saved
 *   call('chatSpace',  {kind})                 'urgent', 'systems' or null
 * Settings hold no participant data and are read in system mode. Only holders of the WCF_Alerts_Admin custom permission
 * may open the settings screen or change anything (screen, save).
 */
public without sharing class WCF_AlertSettings implements Callable {
    public static final String PERM = 'WCF_Alerts_Admin';
    public static final String KIND_ALERT = 'Alert', KIND_REPORT = 'Email report';
    public static final String EVERYONE = 'Everyone with access', CHOSEN = 'Chosen people';
    public static final String CHAT_OFF = 'Off', CHAT_SAFETY = 'Safety space', CHAT_SYSTEMS = 'Systems space';
    public static final String URGENT = 'urgent', SYSTEMS = 'systems';
    public static final Integer MAX_PEOPLE = 50, MAX_RECIPIENTS = 20;
    /** WCF Admin on every summary, info@ on every daily summary (Seth, Dec 9 2026). Staff address-book keys, not addresses. */
    public static final String ADMIN_KEY = 'admin', INFO_KEY = 'info';
    public static final String HIGH_RISK = 'high_risk';

    /** Thrown when the signed-in user isn't a super admin. */
    public class NotAllowedException extends Exception {}
    /** A change that breaks a rule; getMessage() is the short code the app shows in plain words. */
    public class SettingException extends Exception {}

    // ── the catalogue ────────────────────────────────────────────────────────

    /**
     * One alert kind. gate: '' = the person's own Salesforce access decides, 'responder' = safety responders only,
     * 'admin' = Salesforce admins only. chat = the Google Chat space it posts to when nothing is saved ('urgent', 'systems'
     * or null). inApp = false for a kind that only ever posts to Chat (the hourly systems check, community posts to read).
     */
    public class Kind {
        public String key, area, label, about, gate, chat;
        public Boolean inApp;
        public Kind(String key, String area, String label, String about, String gate, String chat, Boolean inApp) {
            this.key = key; this.area = area; this.label = label; this.about = about; this.gate = gate; this.chat = chat; this.inApp = inApp;
        }
    }

    public static final List<Kind> KINDS = new List<Kind>{
        new Kind('interest', 'Resiliency', 'New interest form', 'Someone sent the Resiliency interest form.', '', null, true),
        new Kind('intake', 'Resiliency', 'Intake done', 'Someone finished their Resiliency intake check-in.', '', null, true),
        new Kind(HIGH_RISK, 'Resiliency', 'High-risk result',
            'A check-in came back high-risk. Only safety responders ever get it, without the reason or any score.', 'responder', URGENT, true),
        new Kind('call_request', 'Resiliency', 'Asked for a call', 'A member pressed "Ask WCF to call me" in the app.', '', URGENT, true),
        new Kind('lapsed', 'Resiliency', 'Check-in not done', 'A participant\'s check-in reminders ran out without a reply.', '', null, true),
        new Kind('removal', 'Resiliency', 'Removed or reinstated', 'Someone was removed from the Resiliency program, or reinstated.', '', null, true),
        new Kind('dog_app', 'Service dog', 'New service dog application', 'Someone sent a service dog application.', '', null, true),
        new Kind('dog_checkin', 'Service dog', 'Dog check-in returned', 'A handler sent a dog behavior check-in.', '', null, true),
        new Kind('upload', 'Service dog', 'Handler upload', 'A dog handler sent a photo, video, receipt or dog record nobody has opened yet.', '', null, true),
        new Kind('quiz', 'Service dog', 'Quiz answer to mark', 'A handler\'s quiz has written answers waiting for a trainer.', '', null, true),
        new Kind('inquiry', 'Community', 'Website inquiry', 'Someone wrote to WCF through the website\'s Contact Us form.', '', null, true),
        new Kind('partner', 'Community', 'Partnership inquiry', 'An organization asked about partnering with WCF.', '', null, true),
        new Kind('volunteer', 'Community', 'Volunteer application', 'Someone asked to volunteer.', '', null, true),
        new Kind('event_signup', 'Community', 'Event sign-up', 'Someone signed up for a WCF event.', '', null, true),
        new Kind('community_post', 'Community', 'Community post to read',
            'A post matched a watch phrase or was reported, or a private message was reported. Google Chat only.', '', URGENT, false),
        new Kind('form_error', 'Systems', 'Form problem', 'A website form could not save to Salesforce.', '', null, true),
        new Kind('job_failed', 'Systems', 'Scheduled job failed', 'An automatic Salesforce job failed. Salesforce admins only.', 'admin', null, true),
        new Kind('system_watch', 'Systems', 'Systems check',
            'The hourly systems check found something wrong (Zoom feed, form feeds, scheduled jobs, the app\'s own timers). Google Chat only.',
            'admin', SYSTEMS, false)
    };

    /** One staff report email. sections: {key, label}. defaults: the email's own built-in recipients (staff keys). */
    public class Report {
        public String key, label, schedule;
        public Boolean daily, summary;
        public List<String> defaults;
        public List<List<String>> sections;
        public Report(String key, String label, String schedule, Boolean daily, Boolean summary, List<String> defaults, List<List<String>> sections) {
            this.key = key; this.label = label; this.schedule = schedule; this.daily = daily; this.summary = summary;
            this.defaults = defaults; this.sections = sections;
        }
        public List<String> locked() {
            if (summary != true) return new List<String>();
            return daily == true ? new List<String>{ ADMIN_KEY, INFO_KEY } : new List<String>{ ADMIN_KEY };
        }
        public Set<String> sectionKeys() {
            Set<String> s = new Set<String>();
            for (List<String> x : sections) s.add(x[0]);
            return s;
        }
    }

    static final List<List<String>> RES_SECTIONS = new List<List<String>>{
        new List<String>{ 'intake', 'Interest and intake' }, new List<String>{ 'current', 'Current and next cohort' },
        new List<String>{ 'past', 'Finished cohorts' }, new List<String>{ 'recorded', 'Outreach recorded' },
        new List<String>{ 'history', 'Outreach in the last 30 days' } };
    static final List<List<String>> DOG_SECTIONS = new List<List<String>>{
        new List<String>{ 'form_errors', 'Form errors' }, new List<String>{ 'new_apps', 'New applications' },
        new List<String>{ 'waiting', 'Waiting for outreach' }, new List<String>{ 'open', 'Open applications' },
        new List<String>{ 'not_res', 'Applicants who have not finished Resiliency' }, new List<String>{ 'recorded', 'Outreach recorded' },
        new List<String>{ 'history', 'Earlier outreach in the last 30 days' }, new List<String>{ 'stages', 'All applications by stage' },
        new List<String>{ 'dog_checkins', 'Dog behavior check-ins' } };
    static final List<List<String>> CR_SECTIONS = new List<List<String>>{
        new List<String>{ 'received', 'New arrivals' }, new List<String>{ 'waiting', 'Waiting for follow-up' },
        new List<String>{ 'updated', 'Updated (counts)' }, new List<String>{ 'contacted', 'Contacted, follow-up still open' },
        new List<String>{ 'gifts', 'Website donations' }, new List<String>{ 'events', 'Event sign-ups' } };

    static List<Report> reportCache;
    /** Read from the email classes themselves, so the built-in recipients are always the ones they really use. */
    public static List<Report> reports() {
        if (reportCache != null) return reportCache;
        List<List<String>> crWeekly = new List<List<String>>(CR_SECTIONS);
        crWeekly.add(new List<String>{ 'skills', 'Volunteers by skill' });
        reportCache = new List<Report>{
            new Report('res.daily', 'Resiliency daily summary', 'Every morning about 7:50 AM ET; skipped when nothing is new', true, true,
                WCF_ProgramReport.DAILY_KEYS, RES_SECTIONS),
            new Report('res.weekly', 'Resiliency weekly report', 'Mondays about 8:50 AM ET', false, true, WCF_ProgramReport.WEEKLY_KEYS, RES_SECTIONS),
            new Report('dog.daily', 'Service dog daily summary', 'Every morning at 7 AM ET; skipped when nothing happened', true, true,
                WCF_ServiceDogReport.DAILY_KEYS, DOG_SECTIONS),
            new Report('dog.weekly', 'Service dog weekly summary', 'Mondays at 7 AM ET', false, true, WCF_ServiceDogReport.WEEKLY_KEYS, DOG_SECTIONS),
            new Report('cr.daily', 'Community relations daily summary', 'Every morning at 7 AM ET; skipped when nothing is waiting or new', true, true,
                WCF_Inquiry.DAILY_KEYS, CR_SECTIONS),
            new Report('cr.weekly', 'Community relations weekly summary', 'Mondays at 7 AM ET', false, true, WCF_Inquiry.WEEKLY_KEYS, crWeekly),
            new Report('cr.alert', 'New inquiry or volunteer email', 'As each one arrives', false, false, WCF_Inquiry.ALERT_KEYS, new List<List<String>>())
        };
        return reportCache;
    }

    public static Kind kind(String key) {
        for (Kind k : KINDS) if (k.key == key) return k;
        return null;
    }
    public static Report report(String key) {
        for (Report r : reports()) if (r.key == key) return r;
        return null;
    }

    /** The staff address book the report emails use: key -> {name, email}. WCF_Inquiry adds its own keys when it loads. */
    public static Map<String, List<String>> directory() {
        if (WCF_Inquiry.DAILY_KEYS == null) return new Map<String, List<String>>();   // loads WCF_Inquiry, which adds its keys
        Map<String, List<String>> out = new Map<String, List<String>>();
        List<String> keys = new List<String>(WCF_Outreach.STAFF_EMAIL.keySet());
        keys.sort();
        for (String k : keys) {
            String email = WCF_Outreach.STAFF_EMAIL.get(k);
            if (String.isBlank(email)) continue;
            String name = WCF_Outreach.STAFF_NAME.get(k);
            out.put(k, new List<String>{ String.isBlank(name) ? k : name, email });
        }
        return out;
    }

    // ── reading saved settings (system mode; no participant data) ────────────

    static Map<String, WCF_Alert_Setting__c> cache;
    @TestVisible static void forget() { cache = null; reportCache = null; }

    public static Map<String, WCF_Alert_Setting__c> saved() {
        if (cache != null) return cache;
        cache = new Map<String, WCF_Alert_Setting__c>();
        for (WCF_Alert_Setting__c s : [SELECT Id, Name, Key__c, Kind__c, Active__c, Audience__c, Chat_Space__c, Hidden_Sections__c,
                LastModifiedDate, LastModifiedBy.Name,
                (SELECT User__c, User__r.Name, User__r.IsActive, Staff_Key__c FROM Recipients__r ORDER BY CreatedDate, Name)
                FROM WCF_Alert_Setting__c LIMIT 200])
            cache.put(s.Key__c.toLowerCase(), s);
        return cache;
    }
    static WCF_Alert_Setting__c alertSetting(String kind) { return saved().get('alert.' + kind); }
    static WCF_Alert_Setting__c reportSetting(String report) { return saved().get('report.' + report); }

    /** Whether this kind shows to this user in the app (their Salesforce access is checked separately, as them). */
    public static Boolean alertFor(String kindKey, Id userId) {
        Kind k = kind(kindKey);
        if (k == null || k.inApp != true) return false;
        if (k.key == HIGH_RISK) return true;           // locked on for every responder
        WCF_Alert_Setting__c s = alertSetting(k.key);
        if (s == null) return true;
        if (s.Active__c != true) return false;
        if (s.Audience__c != CHOSEN) return true;
        for (WCF_Alert_Recipient__c r : s.Recipients__r) if (r.User__c == userId) return true;
        return false;
    }

    /** 'urgent', 'systems' or null (no Chat notice). High-risk results only ever go to the safety space. */
    public static String chatSpace(String kindKey) {
        Kind k = kind(kindKey);
        if (k == null) return null;
        WCF_Alert_Setting__c s = alertSetting(k.key);
        String space = s == null || String.isBlank(s.Chat_Space__c) ? k.chat
            : s.Chat_Space__c == CHAT_SAFETY ? URGENT : s.Chat_Space__c == CHAT_SYSTEMS ? SYSTEMS : null;
        if (k.key == HIGH_RISK && space != URGENT) return null;
        return space;
    }

    public static Boolean reportOn(String report) {
        WCF_Alert_Setting__c s = reportSetting(report);
        return s == null || s.Active__c == true;
    }

    /** The staff keys an email goes to: the saved ones (still in the address book) plus the locked ones, else the defaults. An email never goes to nobody because everyone chosen has left. */
    public static List<String> recipients(String reportKey, List<String> defaults) {
        Report r = report(reportKey);
        WCF_Alert_Setting__c s = reportSetting(reportKey);
        List<String> out = new List<String>();
        if (s != null && !s.Recipients__r.isEmpty()) {
            Map<String, List<String>> book = directory();
            for (WCF_Alert_Recipient__c x : s.Recipients__r) if (x.Staff_Key__c != null && book.containsKey(x.Staff_Key__c)) out.add(x.Staff_Key__c);
        }
        if (out.isEmpty() && defaults != null) out.addAll(defaults);
        if (r != null) for (String k : r.locked()) if (!out.contains(k)) out.add(k);
        List<String> unique = new List<String>();
        for (String k : out) if (!unique.contains(k)) unique.add(k);
        return unique;
    }

    public static Boolean shows(String report, String section) {
        WCF_Alert_Setting__c s = reportSetting(report);
        return s == null || !hidden(s).contains(section);
    }
    static Set<String> hidden(WCF_Alert_Setting__c s) {
        Set<String> out = new Set<String>();
        if (s != null && String.isNotBlank(s.Hidden_Sections__c)) for (String x : s.Hidden_Sections__c.split(';')) if (String.isNotBlank(x)) out.add(x.trim());
        return out;
    }

    // ── Callable, for the emails and the Chat notices ────────────────────────

    public Object call(String action, Map<String, Object> args) {
        Map<String, Object> a = args == null ? new Map<String, Object>() : args;
        String report = a.get('report') instanceof String ? (String) a.get('report') : null;
        if (action == 'active') return reportOn(report);
        if (action == 'shows') return shows(report, a.get('section') instanceof String ? (String) a.get('section') : null);
        if (action == 'recipients') {
            List<String> defaults = new List<String>();
            Object d = a.get('defaults');
            if (d instanceof List<String>) defaults.addAll((List<String>) d);
            else if (d instanceof List<Object>) for (Object o : (List<Object>) d) if (o instanceof String) defaults.add((String) o);
            return recipients(report, defaults);
        }
        if (action == 'chatSpace') return chatSpace(a.get('kind') instanceof String ? (String) a.get('kind') : null);
        throw new SettingException('unknown_action');
    }

    // ── the settings screen (super admins only) ──────────────────────────────

    static Map<Id, Boolean> superCache = new Map<Id, Boolean>();
    public static Boolean isSuperAdmin() {
        Id me = UserInfo.getUserId();
        if (!superCache.containsKey(me)) superCache.put(me, FeatureManagement.checkPermission(PERM));
        return superCache.get(me);
    }

    public static Map<String, Object> screen() {
        if (!isSuperAdmin()) throw new NotAllowedException();
        Map<Id, String> staff = staffNames();
        List<Object> alerts = new List<Object>();
        for (Kind k : KINDS) {
            WCF_Alert_Setting__c s = alertSetting(k.key);
            List<Object> people = new List<Object>();
            if (s != null) for (WCF_Alert_Recipient__c r : s.Recipients__r)
                if (r.User__c != null && r.User__r?.IsActive != false) people.add(new Map<String, Object>{ 'id' => r.User__c, 'name' => r.User__r == null ? null : r.User__r.Name,
                    'appUser' => staff.containsKey(r.User__c) });
            Boolean locked = k.key == HIGH_RISK;
            alerts.add(new Map<String, Object>{
                'key' => k.key, 'area' => k.area, 'label' => k.label, 'about' => k.about, 'gate' => k.gate, 'inApp' => k.inApp,
                'locked' => locked,
                'active' => locked || s == null || s.Active__c == true,
                'audience' => !locked && s != null && s.Audience__c == CHOSEN ? 'chosen' : 'everyone',
                'people' => people,
                'chat' => chatSpace(k.key), 'chatDefault' => k.chat, 'chatChoices' => chatChoices(k),
                'changedBy' => s == null ? null : s.LastModifiedBy.Name, 'changedOn' => s == null ? null : WCF_AppApi.iso(s.LastModifiedDate)
            });
        }
        Map<String, List<String>> book = directory();
        List<Object> reportRows = new List<Object>();
        for (Report r : reports()) {
            WCF_Alert_Setting__c s = reportSetting(r.key);
            Set<String> hid = hidden(s);
            List<Object> sections = new List<Object>();
            for (List<String> x : r.sections) sections.add(new Map<String, Object>{ 'key' => x[0], 'label' => x[1], 'on' => !hid.contains(x[0]) });
            List<String> locked = r.locked();
            List<Object> to = new List<Object>();
            for (String k : recipients(r.key, r.defaults)) {
                List<String> who = book.get(k);
                if (who == null) continue;
                to.add(new Map<String, Object>{ 'key' => k, 'name' => who[0], 'email' => who[1], 'locked' => locked.contains(k) });
            }
            reportRows.add(new Map<String, Object>{
                'key' => r.key, 'label' => r.label, 'schedule' => r.schedule, 'active' => s == null || s.Active__c == true,
                'saved' => s != null, 'sections' => sections, 'recipients' => to,
                'changedBy' => s == null ? null : s.LastModifiedBy.Name, 'changedOn' => s == null ? null : WCF_AppApi.iso(s.LastModifiedDate)
            });
        }
        List<Object> addressBook = new List<Object>();
        for (String k : book.keySet()) addressBook.add(new Map<String, Object>{ 'key' => k, 'name' => book.get(k)[0], 'email' => book.get(k)[1] });
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'alerts' => alerts, 'reports' => reportRows, 'staff' => WCF_AppStaff.everyone(), 'addressBook' => addressBook
        };
    }

    static List<String> chatChoices(Kind k) {
        return k.key == HIGH_RISK ? new List<String>{ URGENT, 'off' } : new List<String>{ URGENT, SYSTEMS, 'off' };
    }

    static Map<Id, String> staffNames() {
        Map<Id, String> m = new Map<Id, String>();
        for (Object o : WCF_AppStaff.everyone()) {
            Map<String, Object> u = (Map<String, Object>) o;
            m.put((Id) u.get('id'), (String) u.get('name'));
        }
        return m;
    }

    /**
     * Save one alert kind:  {"kind":"alert","key":"interest","active":true,"audience":"everyone"|"chosen","people":["005..."],"chat":"urgent"|"systems"|"off"|null}
     * or one report email:  {"kind":"report","key":"res.daily","active":true,"hidden":["history"],"recipients":["admin","info"]}
     * chat null = back to the built-in default. Returns the screen as it now stands.
     */
    public static Map<String, Object> save(Map<String, Object> body) {
        if (!isSuperAdmin()) throw new NotAllowedException();
        if (body == null) throw new SettingException('bad_request');
        String what = str(body.get('kind')), key = str(body.get('key'));
        Object active = body.get('active');
        if (!(active instanceof Boolean)) throw new SettingException('bad_request');
        if (what == 'alert') saveAlert(key, (Boolean) active, body);
        else if (what == 'report') saveReport(key, (Boolean) active, body);
        else throw new SettingException('bad_request');
        forget();
        return screen();
    }

    static void saveAlert(String key, Boolean active, Map<String, Object> body) {
        Kind k = kind(key);
        if (k == null) throw new SettingException('bad_request');
        String audience = str(body.get('audience'));
        if (audience != 'everyone' && audience != 'chosen') throw new SettingException('bad_request');
        List<String> people = strings(body.get('people'), MAX_PEOPLE);
        if (people == null) throw new SettingException('bad_request');
        Object chatRaw = body.get('chat');
        if (chatRaw != null && !(chatRaw instanceof String)) throw new SettingException('bad_request');
        String chat = (String) chatRaw;
        if (chat != null && chat != URGENT && chat != SYSTEMS && chat != 'off') throw new SettingException('bad_request');
        if (k.key == HIGH_RISK) {
            // A.J.'s review, Dec 21 2026: high-risk results reach every safety responder; never a systems or staff space.
            if (!active || audience != 'everyone' || !people.isEmpty()) throw new SettingException('locked');
            if (chat == SYSTEMS) throw new SettingException('safety_space_only');
        }
        if (k.inApp != true && (!active || audience != 'everyone' || !people.isEmpty())) throw new SettingException('chat_only');
        Map<Id, String> staff = staffNames();
        List<Id> picked = new List<Id>();
        for (String p : people) {
            Id uid;
            try { uid = Id.valueOf(p); } catch (Exception e) { throw new SettingException('bad_request'); }
            if (uid.getSObjectType() != User.SObjectType || !staff.containsKey(uid)) throw new SettingException('not_app_user');
            if (!picked.contains(uid)) picked.add(uid);
        }
        if (audience == 'chosen' && picked.isEmpty()) throw new SettingException('choose_people');
        if (audience == 'everyone') picked.clear();

        WCF_Alert_Setting__c s = new WCF_Alert_Setting__c(Key__c = 'alert.' + k.key, Name = k.label, Kind__c = KIND_ALERT, Active__c = active,
            Audience__c = audience == 'chosen' ? CHOSEN : EVERYONE,
            Chat_Space__c = chat == null ? null : chat == URGENT ? CHAT_SAFETY : chat == SYSTEMS ? CHAT_SYSTEMS : CHAT_OFF);
        List<WCF_Alert_Recipient__c> rows = new List<WCF_Alert_Recipient__c>();
        for (Id u : picked) rows.add(new WCF_Alert_Recipient__c(User__c = u));
        store(s, rows);
    }

    static void saveReport(String key, Boolean active, Map<String, Object> body) {
        Report r = report(key);
        if (r == null) throw new SettingException('bad_request');
        List<String> hid = strings(body.get('hidden'), 20), to = strings(body.get('recipients'), MAX_RECIPIENTS);
        if (hid == null || to == null) throw new SettingException('bad_request');
        Set<String> sectionKeys = r.sectionKeys();
        for (String h : hid) if (!sectionKeys.contains(h)) throw new SettingException('bad_request');
        Map<String, List<String>> book = directory();
        List<String> keys = new List<String>();
        for (String t : to) {
            if (!book.containsKey(t)) throw new SettingException('not_in_address_book');
            if (!keys.contains(t)) keys.add(t);
        }
        for (String l : r.locked()) if (!keys.contains(l)) throw new SettingException('locked');
        if (keys.isEmpty()) throw new SettingException('no_recipients');
        List<String> hiddenKeys = new List<String>(new Set<String>(hid));
        hiddenKeys.sort();
        WCF_Alert_Setting__c s = new WCF_Alert_Setting__c(Key__c = 'report.' + r.key, Name = r.label, Kind__c = KIND_REPORT, Active__c = active,
            Hidden_Sections__c = hiddenKeys.isEmpty() ? null : String.join(hiddenKeys, ';'));
        List<WCF_Alert_Recipient__c> rows = new List<WCF_Alert_Recipient__c>();
        for (String t : keys) rows.add(new WCF_Alert_Recipient__c(Staff_Key__c = t));
        store(s, rows);
    }

    /** One setting and its full recipient list, replaced together. */
    static void store(WCF_Alert_Setting__c s, List<WCF_Alert_Recipient__c> rows) {
        Savepoint sp = Database.setSavepoint();
        try {
            upsert s Key__c;
            delete [SELECT Id FROM WCF_Alert_Recipient__c WHERE Setting__c = :s.Id];
            for (WCF_Alert_Recipient__c r : rows) r.Setting__c = s.Id;
            if (!rows.isEmpty()) insert rows;
        } catch (Exception e) {
            Database.rollback(sp);
            throw e;
        }
    }

    static String str(Object o) { return o instanceof String ? (String) o : null; }
    /** A list of short strings, or null when it isn't one (or is too long). Missing = empty. */
    static List<String> strings(Object o, Integer max) {
        if (o == null) return new List<String>();
        if (!(o instanceof List<Object>)) return null;
        List<Object> l = (List<Object>) o;
        if (l.size() > max) return null;
        List<String> out = new List<String>();
        for (Object x : l) {
            if (!(x instanceof String) || ((String) x).length() > 30) return null;
            out.add((String) x);
        }
        return out;
    }
}
