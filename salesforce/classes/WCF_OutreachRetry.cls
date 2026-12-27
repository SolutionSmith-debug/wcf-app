/**
 * WCF_OutreachRetry: what happens after staff couldn't reach someone (Seth, Dec 24 2026: "they should move to their own
 * group, but not fall off reporting entirely. It should also trigger automatic emails. Every 2 days saying that we tried
 * to reach out").
 *
 * The group: a follow-up recorded as Unable to Reach gets Retry_State__c (stamp(), from WCF_OutreachRetryTrigger):
 *   emailing   an email goes out every few days (WCF_Retry_Rule__c: 2 days apart, 5 at most, unless changed)
 *   stopped    a staff member stopped the emails
 *   decide     the emails ended by themselves (Retry_Why__c), and staff decide what to do next
 * Stop is for the person and holds until staff press Start (Seth, Dec 27 2026): the next follow-up of theirs that staff couldn't
 * reach them about joins the group stopped. Retry_Why__c = staff is that hold, so it stays on a follow-up that leaves the group.
 * It leaves the group when its status changes. A follow-up closed as Unable to Reach before this was built has no state, so
 * it never comes back by itself and never gets an email.
 *
 * The emails run once a day (WCF_OutreachRetryScheduler), the first one the morning after. They are off until WCF_Retry_Rule__c
 * says On, and leave Salesforce only when it also says Really Send. One email per person, however many of their follow-ups are
 * in the group. They end by themselves when:
 *   touch            a newer follow-up opened for them (a form, a request for a call), or another one reached them
 *   do_not_contact   marked do not contact, or deceased          opted_out   opted out of email
 *   no_email         no address on file                          failed      the email didn't go out
 *   max              the last one went out and brought no answer
 * A reply lands in the info@ inbox, which Salesforce can't see: staff record it, or press "Stop the emails".
 *
 * An email never says why WCF is calling: no program, reason, score or staff name, the same words for everyone.
 */
public without sharing class WCF_OutreachRetry implements Callable {
    public static final String EMAILING = 'emailing', STOPPED = 'stopped', DECIDE = 'decide';
    /** Retry_Why__c when staff pressed Stop. */
    static final String BY_STAFF = 'staff';
    public static final String GROUP_WHERE = '(Status__c = \'Unable to Reach\' AND Retry_State__c != null)';
    /** Everything staff still have to work: what was always open, and the group. */
    public static final String WORK_WHERE = '(' + WCF_Outreach.OPEN_WHERE + ' OR ' + GROUP_WHERE + ')';
    /** For a query whose rows go to inGroup() or trying(). */
    public static final String FIELDS = 'Retry_State__c, Retry_Since__c, Retry_Count__c, Retry_Last_On__c, Retry_Next_On__c, Retry_Why__c';
    static final Integer MAX_PEOPLE = 150, MAX_ROWS = 1000;
    static final String WHO = 'WCF, automatic';

    static final String FROM_ADDRESS = 'info@warriorschoice.org';
    static final String LOGO = 'https://warriorschoice.org/wp-content/uploads/2025/04/WCF-Landing-Page-Script_-e1743697050452-1024x132.png';
    public static final String SUBJECT = 'We tried to reach you';
    static final String PREVIEW = 'Reply with a good time to talk.';
    static final String CRISIS = 'Please don\u2019t send anything urgent by email. In an emergency, call 911. The Veterans Crisis Line is open day and night: call 988 and press 1, or text 838255.';

    @TestVisible static List<Messaging.SingleEmailMessage> testSent = new List<Messaging.SingleEmailMessage>();
    @TestVisible static String testError;

    // ── the rule ────────────────────────────────────────────────────────────

    public class Rule { public Boolean running = false; public Boolean deliver = false; public Integer days = 2; public Integer most = 5; }
    @TestVisible static Rule ruleCache;
    public static Rule rule() {
        if (ruleCache != null) return ruleCache;
        WCF_Retry_Rule__c s = WCF_Retry_Rule__c.getOrgDefaults();
        Rule r = new Rule();
        if (s != null) {
            r.running = s.On__c == true;
            r.deliver = s.Deliver__c == true;
            if (s.Days_Apart__c != null && s.Days_Apart__c >= 1) r.days = s.Days_Apart__c.intValue();
            if (s.Most__c != null && s.Most__c >= 1) r.most = s.Most__c.intValue();
        }
        ruleCache = r;
        return r;
    }

    // ── the group ───────────────────────────────────────────────────────────

    public static Boolean inGroup(WCF_Outreach__c o) { return o.Status__c == WCF_Outreach.UNREACHABLE && o.Retry_State__c != null; }

    /** What the app shows about someone in the group. Null for every other follow-up. */
    public static Map<String, Object> trying(WCF_Outreach__c o) {
        if (!inGroup(o)) return null;
        Rule r = rule();
        return new Map<String, Object>{ 'state' => o.Retry_State__c, 'why' => o.Retry_Why__c, 'since' => iso(o.Retry_Since__c),
            'sent' => count(o), 'most' => r.most, 'days' => r.days, 'on' => r.running,
            'lastOn' => o.Retry_Last_On__c == null ? null : String.valueOf(o.Retry_Last_On__c),
            'nextOn' => o.Retry_State__c != EMAILING || o.Retry_Next_On__c == null ? null : String.valueOf(o.Retry_Next_On__c) };
    }

    /** Before update. Joins the group when Unable to Reach is recorded (again, for one closed before the group existed); leaves it on any other status. */
    public static void stamp(List<WCF_Outreach__c> news, Map<Id, WCF_Outreach__c> olds) {
        List<WCF_Outreach__c> joins = new List<WCF_Outreach__c>();
        for (WCF_Outreach__c o : news) {
            WCF_Outreach__c was = olds.get(o.Id);
            if (o.Status__c != WCF_Outreach.UNREACHABLE) {
                if (o.Retry_State__c != null) clear(o);
            } else if (o.Retry_State__c == null && (was.Status__c != WCF_Outreach.UNREACHABLE || was.Last_Update_On__c != o.Last_Update_On__c)) joins.add(o);
        }
        if (joins.isEmpty()) return;
        // Someone already being emailed about another follow-up carries on from there: two follow-ups never mean twice the emails.
        Map<Id, WCF_Outreach__c> had = new Map<Id, WCF_Outreach__c>();
        Set<Id> held = new Set<Id>();
        for (WCF_Outreach__c x : others(joins)) {
            if (isHeld(x)) held.add(key(x));
            if (!inGroup(x) || key(x) == null) continue;
            WCF_Outreach__c best = had.get(key(x));
            if (best == null || count(x) > count(best)) had.put(key(x), x);
        }
        Date day = todayEt();
        for (WCF_Outreach__c o : joins) {
            WCF_Outreach__c x = key(o) == null ? null : had.get(key(o));
            Boolean stay = isHeld(o) || (key(o) != null && held.contains(key(o)));
            o.Retry_State__c = stay ? STOPPED : EMAILING;
            o.Retry_Why__c = stay ? BY_STAFF : null;
            o.Retry_Since__c = System.now();
            o.Retry_Count__c = x == null ? 0 : count(x);
            o.Retry_Last_On__c = x == null ? null : x.Retry_Last_On__c;
            o.Retry_Next_On__c = stay ? null : nextDay(o.Retry_Last_On__c, day);
        }
    }
    /** Staff stopped this person's emails and nobody has started them again, whatever became of this follow-up since. */
    static Boolean isHeld(WCF_Outreach__c o) { return o.Retry_Why__c == BY_STAFF; }
    static void clear(WCF_Outreach__c o) {
        if (!isHeld(o)) o.Retry_Why__c = null;
        o.Retry_State__c = null; o.Retry_Since__c = null;
        o.Retry_Count__c = null; o.Retry_Last_On__c = null; o.Retry_Next_On__c = null;
    }
    /** Tomorrow at the soonest, so there is time to put a mistaken press right. */
    static Date nextDay(Date last, Date day) {
        Date soonest = day.addDays(1);
        return last != null && last.addDays(rule().days) > soonest ? last.addDays(rule().days) : soonest;
    }
    static Integer count(WCF_Outreach__c o) { return o.Retry_Count__c == null ? 0 : o.Retry_Count__c.intValue(); }
    static Id key(WCF_Outreach__c o) { return o.Contact__c != null ? o.Contact__c : o.Lead__c; }

    /** Every follow-up of the same people, these ones left out. */
    static List<WCF_Outreach__c> others(List<WCF_Outreach__c> rows) {
        Set<Id> ids = new Set<Id>(), contacts = new Set<Id>(), leads = new Set<Id>();
        for (WCF_Outreach__c o : rows) { ids.add(o.Id); if (o.Contact__c != null) contacts.add(o.Contact__c); else if (o.Lead__c != null) leads.add(o.Lead__c); }
        return [SELECT Id, Contact__c, Lead__c, Status__c, Opened_On__c, Last_Update_On__c, Retry_State__c, Retry_Why__c, Retry_Count__c, Retry_Last_On__c, Retry_Next_On__c
            FROM WCF_Outreach__c WHERE Id NOT IN :ids AND ((Contact__c != null AND Contact__c IN :contacts) OR (Contact__c = null AND Lead__c != null AND Lead__c IN :leads))];
    }

    // ── staff ───────────────────────────────────────────────────────────────

    /** A staff member stops the emails to this person, for every follow-up of theirs. WCF_AppReach has checked they may work this one. */
    public static void stop(Id oid) {
        WCF_Outreach__c o = [SELECT Id, Contact__c, Lead__c FROM WCF_Outreach__c WHERE Id = :oid];
        List<Id> ids = new List<Id>{ oid };
        for (WCF_Outreach__c x : others(new List<WCF_Outreach__c>{ o })) if (inGroup(x) && x.Retry_State__c == EMAILING) ids.add(x.Id);
        List<WCF_Outreach__c> ups = new List<WCF_Outreach__c>();
        for (WCF_Outreach__c x : [SELECT Id, Log__c, Status__c, Retry_State__c FROM WCF_Outreach__c WHERE Id IN :ids FOR UPDATE])
            if (inGroup(x) && x.Retry_State__c == EMAILING) ups.add(new WCF_Outreach__c(Id = x.Id, Retry_State__c = STOPPED, Retry_Why__c = BY_STAFF, Retry_Next_On__c = null,
                Log__c = withLine(x.Log__c, line(UserInfo.getName(), 'Stopped the automatic emails'))));
        update ups;
    }

    /** A staff member starts them again from the first one, for every follow-up of this person's that staff had stopped. */
    public static void start(Id oid) {
        WCF_Outreach__c asked = [SELECT Id, Contact__c, Lead__c, Status__c, Retry_State__c FROM WCF_Outreach__c WHERE Id = :oid];
        if (!inGroup(asked) || asked.Retry_State__c == EMAILING) return;
        List<Id> ids = new List<Id>{ oid };
        for (WCF_Outreach__c x : others(new List<WCF_Outreach__c>{ asked })) if (isHeld(x)) ids.add(x.Id);
        List<WCF_Outreach__c> ups = new List<WCF_Outreach__c>();
        for (WCF_Outreach__c x : [SELECT Id, Log__c, Status__c, Retry_State__c, Retry_Last_On__c FROM WCF_Outreach__c WHERE Id IN :ids FOR UPDATE]) {
            if (!inGroup(x)) { ups.add(new WCF_Outreach__c(Id = x.Id, Retry_Why__c = null)); continue; }   // out of the group: only the hold goes
            if (x.Retry_State__c == EMAILING) continue;
            ups.add(new WCF_Outreach__c(Id = x.Id, Retry_State__c = EMAILING, Retry_Why__c = null, Retry_Since__c = System.now(), Retry_Count__c = 0,
                Retry_Next_On__c = nextDay(x.Retry_Last_On__c, todayEt()), Log__c = withLine(x.Log__c, line(UserInfo.getName(), 'Started the automatic emails again'))));
        }
        update ups;
    }

    // Its own small helpers: this class also runs in an org without the web app's classes.
    static String iso(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    @TestVisible static Date todayEt() { return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York')); }
    static String withLine(String log, String added) {
        String out = String.isBlank(log) ? added : log + '\n' + added;
        return out.length() > 32000 ? out.right(32000) : out;
    }
    static String line(String who, String what) { return WCF_Outreach.stamp(System.now()) + ' | ' + who.left(80) + ' | ' + what; }

    // ── the daily run ───────────────────────────────────────────────────────

    /** WCF_OutreachRetryScheduler calls this by name, so the schedule never blocks a deploy of this class. */
    public Object call(String action, Map<String, Object> args) { return action == 'daily' ? (Object) run() : null; }

    class Person {
        List<WCF_Outreach__c> rows = new List<WCF_Outreach__c>();
        String firstName, email, stop;
        Integer sent = 0;
        Date last, next;
        DateTime since;
    }

    /** Ends the emails that should end and sends the ones that are due. Returns how many people were emailed. */
    public static Integer run() {
        Rule r = rule();
        if (!r.running) return 0;
        Date day = todayEt();
        List<WCF_Outreach__c> all = [SELECT Id, Contact__c, Lead__c, Status__c, Retry_State__c, Retry_Since__c, Retry_Count__c, Retry_Last_On__c, Retry_Next_On__c,
                Contact__r.FirstName, Contact__r.Email, Contact__r.HasOptedOutOfEmail, Contact__r.npsp__Do_Not_Contact__c, Contact__r.npsp__Deceased__c,
                Lead__r.FirstName, Lead__r.Email, Lead__r.HasOptedOutOfEmail
            FROM WCF_Outreach__c WHERE Status__c = :WCF_Outreach.UNREACHABLE AND Retry_State__c = :EMAILING ORDER BY Retry_Next_On__c NULLS FIRST LIMIT :MAX_ROWS];
        Map<Id, Person> people = new Map<Id, Person>();
        List<Person> queue = new List<Person>();
        for (WCF_Outreach__c o : all) {
            Id k = key(o) == null ? o.Id : key(o);
            Person p = people.get(k);
            if (p == null) { p = new Person(); people.put(k, p); queue.add(p); fill(p, o); }
            p.rows.add(o);
            p.sent = Math.max(p.sent, count(o));
            if (p.last == null || o.Retry_Last_On__c > p.last) p.last = o.Retry_Last_On__c == null ? p.last : o.Retry_Last_On__c;
            if (p.next == null || (o.Retry_Next_On__c != null && o.Retry_Next_On__c < p.next)) p.next = o.Retry_Next_On__c;
            if (p.since == null || o.Retry_Since__c < p.since) p.since = o.Retry_Since__c;
        }
        // Anything newer of theirs, or another follow-up where staff got through, means they are in touch.
        for (WCF_Outreach__c x : others(all)) {
            Person p = key(x) == null ? null : people.get(key(x));
            if (p == null || p.since == null) continue;
            Boolean reached = (x.Status__c == WCF_Outreach.CONTACTED || x.Status__c == WCF_Outreach.COMPLETE) && x.Last_Update_On__c > p.since;
            if (x.Opened_On__c > p.since || reached) p.stop = p.stop == 'do_not_contact' ? p.stop : 'touch';
        }

        Map<Id, WCF_Outreach__c> ups = new Map<Id, WCF_Outreach__c>();
        Map<Id, String> lines = new Map<Id, String>();
        List<Person> due = new List<Person>();
        for (Person p : queue) {
            Boolean now = p.next == null || p.next <= day;
            if (p.stop == null && now && p.sent >= r.most) p.stop = 'max';
            if (p.stop != null) { for (WCF_Outreach__c o : p.rows) { ups.put(o.Id, ended(o.Id, p.stop)); lines.put(o.Id, ENDED_LINE.get(p.stop)); } continue; }
            if (!now || (p.last != null && p.last.addDays(r.days) > day) || due.size() >= MAX_PEOPLE) continue;
            due.add(p);
            for (WCF_Outreach__c o : p.rows) {
                ups.put(o.Id, new WCF_Outreach__c(Id = o.Id, Retry_Count__c = p.sent + 1, Retry_Last_On__c = day, Retry_Next_On__c = day.addDays(r.days)));
                lines.put(o.Id, 'Automatic email ' + (p.sent + 1) + ' of ' + r.most + (r.deliver ? ' sent' : ' (not delivered: real email is off here)'));
            }
        }
        // Counted before it is handed over, so an email can't go out again because the count didn't save.
        Set<Id> saved = write(ups, lines);
        List<Person> going = new List<Person>();
        List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();
        for (Person p : due) {
            Boolean whole = true;
            for (WCF_Outreach__c o : p.rows) if (!saved.contains(o.Id)) whole = false;
            if (!whole) continue;
            going.add(p);
            mails.add(message(p.email, p.firstName, p.sent + 1 >= r.most));
        }
        if (!r.deliver || mails.isEmpty()) return going.size();
        List<String> problems = deliver(mails);
        ups = new Map<Id, WCF_Outreach__c>();
        lines = new Map<Id, String>();
        Integer sent = 0;
        for (Integer i = 0; i < going.size(); i++) {
            if (problems[i] == null) { sent++; continue; }
            Person p = going[i];
            for (WCF_Outreach__c o : p.rows) {
                WCF_Outreach__c u = ended(o.Id, 'failed');
                u.Retry_Count__c = p.sent;
                u.Retry_Last_On__c = p.last;
                ups.put(o.Id, u);
                lines.put(o.Id, 'That email didn\u2019t go out: ' + problems[i].left(200));
            }
        }
        write(ups, lines);
        return sent;
    }

    static final Map<String, String> ENDED_LINE = new Map<String, String>{
        'touch' => 'Automatic emails ended: they have been in touch since', 'do_not_contact' => 'Automatic emails ended: marked do not contact',
        'opted_out' => 'Automatic emails ended: opted out of email', 'no_email' => 'No automatic emails: no email address on file',
        'max' => 'Automatic emails ended: no answer to the last one' };

    static WCF_Outreach__c ended(Id oid, String why) { return new WCF_Outreach__c(Id = oid, Retry_State__c = DECIDE, Retry_Why__c = why, Retry_Next_On__c = null); }

    static void fill(Person p, WCF_Outreach__c o) {
        Boolean out = false;
        if (o.Contact__c != null) {
            p.firstName = o.Contact__r.FirstName; p.email = o.Contact__r.Email; out = o.Contact__r.HasOptedOutOfEmail == true;
            if (o.Contact__r.npsp__Do_Not_Contact__c == true || o.Contact__r.npsp__Deceased__c == true) p.stop = 'do_not_contact';
        } else if (o.Lead__c != null) { p.firstName = o.Lead__r.FirstName; p.email = o.Lead__r.Email; out = o.Lead__r.HasOptedOutOfEmail == true; }
        if (p.stop == null) p.stop = String.isBlank(p.email) ? 'no_email' : (out ? 'opted_out' : null);
    }

    /** Saves the changes with their history line, for rows still in the group and still being emailed or just emailed. Never the last staff update: this isn't one. */
    static Set<Id> write(Map<Id, WCF_Outreach__c> ups, Map<Id, String> lines) {
        Set<Id> ok = new Set<Id>();
        if (ups.isEmpty()) return ok;
        List<WCF_Outreach__c> rows = new List<WCF_Outreach__c>();
        for (WCF_Outreach__c now : [SELECT Id, Log__c, Status__c, Retry_State__c FROM WCF_Outreach__c WHERE Id IN :ups.keySet() FOR UPDATE]) {
            if (!inGroup(now) || now.Retry_State__c != EMAILING) continue;   // recorded or stopped in the meantime
            WCF_Outreach__c u = ups.get(now.Id);
            u.Log__c = withLine(now.Log__c, line(WHO, lines.get(now.Id)));
            rows.add(u);
        }
        List<Database.SaveResult> res = Database.update(rows, false);
        for (Integer i = 0; i < rows.size(); i++) {
            if (res[i].isSuccess()) ok.add(rows[i].Id);
            else System.debug(LoggingLevel.ERROR, 'WCF_OutreachRetry save ' + res[i].getErrors()[0].getMessage());
        }
        return ok;
    }

    // ── the email ───────────────────────────────────────────────────────────

    /** One entry per message: null when it was accepted, else why not. */
    static List<String> deliver(List<Messaging.SingleEmailMessage> ms) {
        List<String> out = new List<String>();
        String no = Test.isRunningTest() ? testError : (senderId() == null ? 'info@ is not set up as a sender in this org' : null);
        if (Test.isRunningTest() || no != null) {
            for (Messaging.SingleEmailMessage m : ms) { if (no == null) testSent.add(m); out.add(no); }
            return out;
        }
        try {
            for (Messaging.SendEmailResult r : Messaging.sendEmail(ms, false)) out.add(r.isSuccess() ? null : r.getErrors()[0].getMessage());
        } catch (Exception e) {
            out.clear();
            for (Messaging.SingleEmailMessage m : ms) out.add(e.getMessage());
        }
        return out;
    }

    /** One email to the address given, to look at before anyone else gets it. Null when it went, else why not. */
    public static String sample(String toAddress, String firstName, Boolean isLast) {
        return deliver(new List<Messaging.SingleEmailMessage>{ message(toAddress, firstName, isLast) })[0];
    }

    static Messaging.SingleEmailMessage message(String toAddress, String firstName, Boolean isLast) {
        Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
        Id sender = senderId();
        if (sender != null) m.setOrgWideEmailAddressId(sender);
        m.setToAddresses(new List<String>{ toAddress });
        m.setSubject(SUBJECT);
        m.setHtmlBody(html(firstName, isLast));
        m.setPlainTextBody(text(firstName, isLast));
        m.setSaveAsActivity(false);
        m.setCharset('UTF-8');
        return m;
    }

    static Id senderCache;
    /** Looked up by name so this class also compiles in a sandbox where email access is off. */
    static Id senderId() {
        if (senderCache != null) return senderCache;
        try {
            List<SObject> a = Database.query('SELECT Id FROM OrgWideEmailAddress WHERE Address = :FROM_ADDRESS LIMIT 1');
            senderCache = a.isEmpty() ? null : a[0].Id;
        } catch (Exception e) { senderCache = null; }
        return senderCache;
    }

    static String greeting(String firstName) { return String.isBlank(firstName) ? 'Hello,' : 'Hello ' + firstName.trim() + ','; }
    /** The same for everyone, whatever the follow-up is about. */
    static List<String> words(Boolean isLast) {
        List<String> out = new List<String>{ 'We tried to reach you and haven\u2019t been able to connect yet. We\u2019d still like to talk with you.',
            'Just reply to this email with a good day and time to call, and the best number for you.' };
        out.add(isLast ? 'This is the last automatic email we\u2019ll send for now. You can still reply any time.' : 'If you\u2019d rather not hear from us, reply and tell us, and we\u2019ll stop.');
        return out;
    }

    @TestVisible static String html(String firstName, Boolean isLast) {
        String body = p(greeting(firstName).escapeHtml4());
        for (String s : words(isLast)) body += p(s.escapeHtml4());
        body += '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin:0 0 20px 0;">Thank you,<br/><strong>Warriors Choice Foundation</strong></p>'
            + '<p style="margin:0;padding-top:16px;border-top:1px solid #e3e5e8;color:#1B1E22;font-size:14px;line-height:1.6;">' + CRISIS.escapeHtml4() + '</p>';
        return WCF_EmailLayout.darkSafe('<!DOCTYPE html><html lang="en">' + WCF_EmailLayout.head().replace('</head>', '<title>' + SUBJECT + '</title></head>') + '<body style="margin:0;padding:0;background-color:#f4f5f6;">'
            + '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f4f5f6;">' + PREVIEW + '</div>'
            + '<div style="background:#f4f5f6;padding:24px 0;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e3e5e8;border-radius:8px;">'
            + '<tr><td style="background:#0D0E10;padding:18px 24px;text-align:center;"><img src="' + LOGO + '" alt="Warriors Choice Foundation" width="260" style="max-width:260px;height:auto;border:0;"/></td></tr>'
            + '<tr><td style="padding:0;line-height:0;font-size:0;">' + WCF_EmailLayout.redBar(600, 4, '') + '</td></tr>'
            + '<tr><td class="wcf-pad" style="padding:28px 32px;"><h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;color:#0D0E10;">' + SUBJECT + '</h1>' + body + '</td></tr>'
            + '<tr><td style="background:#0D0E10;padding:16px 24px;"><p style="margin:0 0 4px 0;color:#ffffff;font-size:13px;font-weight:bold;">Warriors Choice Foundation, Inc.</p>'
            + '<p style="margin:0;color:#A8AEB4;font-size:12px;">110 Front Street, Suite 300, Jupiter, FL 33477</p></td></tr></table></div></body></html>');
    }

    @TestVisible static String text(String firstName, Boolean isLast) {
        List<String> t = new List<String>{ greeting(firstName), '' };
        for (String s : words(isLast)) { t.add(s); t.add(''); }
        t.addAll(new List<String>{ 'Thank you,', 'Warriors Choice Foundation', '', CRISIS, '', 'Warriors Choice Foundation, Inc.', '110 Front Street, Suite 300, Jupiter, FL 33477' });
        return String.join(t, '\n');
    }
    static String p(String h) { return '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin:0 0 14px 0;">' + h + '</p>'; }
}
