/**
 * Start notices for Resiliency cohorts: 7 days before and the morning of the first class. Daily at 8 AM ET (JOB_NAME).
 * Nobody hears about a class earlier than 7 days before it (Seth, Dec 31 2026: "we are only going to invite everyone 7 days
 * before the first meeting"), so the 15-day notice this once sent is gone.
 *
 * Who: every Enrolled/Active participant with an email (not Do Not Contact) in a running cohort (Automation Enabled,
 * Planned or Active) whose Session 1 is 7 days away or today. One branded email each from info@,
 * logged on the Contact. Nobody is copied.
 *
 * Nothing is queued ahead of time. Each run works from the cohort's dates as they are that morning, and each enrollment
 * remembers the Session 1 date every notice was sent for (Start_Notice_7_For__c, Start_Notice_Day_For__c). So a re-run
 * never repeats a notice, and if a cohort is rescheduled its people get the notices again for the new date, never one
 * with the old date.
 *
 * Catch-up: if a run is missed (job down), the next run still sends the 7-day notice to people who were enrolled before
 * that day. People enrolled on that day or later skip it: their welcome email has just told them the dates.
 * The morning-of notice only goes out on the day itself.
 *
 * rehearse(): sandbox rehearsal that does everything except send (LetterFix cannot send email): it builds the emails,
 * keeps them in lastMessages and records the notices as sent.
 */
public without sharing class WCF_CohortStartNotices implements Schedulable {
    public static final String JOB_NAME = 'WCF Cohort Start Notices (8 AM ET)';
    public static final Integer RUN_HOUR_ET = 8;
    public static final String TZ = 'America/New_York';
    public static final Integer FIRST_WORD_DAYS = 7;
    public static final String KIND_7 = '7-day';
    public static final String KIND_DAY = 'Morning of';
    /** The workbook is in the app (Seth, Dec 31 2026), at whichever address the app has in this org. */
    public static final String WORKBOOK_URL = WCF_AppSafety.APP_URL + '/member/class/workbook';
    static final String WORKBOOK_WORDS = 'Your workbook is in the WCF app. If you don&rsquo;t have an account yet, make one first with the invitation we emailed you, or reply to this email and we&rsquo;ll send it again.';
    static final String LOGO_URL = 'https://warriorschoice.org/wp-content/uploads/2025/04/WCF-Landing-Page-Script_-e1743697050452-1024x132.png';
    /** Brand red as a picture (#DB0000, 600x4): Gmail dark mode recolours CSS red, never a picture. */
    static final String RED_BAR_URL = 'https://warriorschoice.org/wp-content/uploads/2026/12/WCF-Email-Red-DB0000.png';

    public class Notice {
        public Id enrollmentId;
        public Id contactId;
        public String cohortName;
        public String kind;
        public String subject;
        public String html;
        public Date sessionOne;
    }

    public class Result {
        public List<Notice> notices = new List<Notice>();
        public Integer sent = 0;
        public List<String> failures = new List<String>();
    }

    @TestVisible static List<Notice> lastMessages = new List<Notice>();

    public void execute(SchedulableContext sc) { run(); }

    public static Date todayET() { return Date.valueOf(System.now().format('yyyy-MM-dd', TZ)); }

    /** The scheduled run. */
    public static void run() {
        try {
            Result r = process(null, todayET(), true);
            if (!r.failures.isEmpty())
                WCF_ResiliencyAlert.send('WCF cohort start notices: some emails did not go out', String.join(r.failures, '\n'));
        } catch (Exception e) {
            try { WCF_ResiliencyAlert.send('WCF cohort start notices failed', e.getMessage() + '\n' + e.getStackTraceString()); } catch (Exception ignored) {}
        }
    }

    /** Staff or rehearsal run for named cohorts on a given day (any status, Automation Enabled or not). Sends. */
    public static Result runFor(Set<Id> cohortIds, Date today) { return process(cohortIds, today, true); }

    /** Sandbox rehearsal: everything except the send. */
    public static Result rehearse(Set<Id> cohortIds, Date today) { return process(cohortIds, today, false); }

    /** Which notice, if any, an enrollment is due on this day. */
    public static String dueKind(Program_Enrollment__c pe, Date sessionOne, Date today) {
        if (sessionOne == null || today > sessionOne) return null;
        Integer days = today.daysBetween(sessionOne);
        Date enrolledOn = Date.valueOf(pe.CreatedDate.format('yyyy-MM-dd', TZ));
        if (days == 0) return pe.Start_Notice_Day_For__c == sessionOne ? null : KIND_DAY;
        if (days > FIRST_WORD_DAYS) return null;
        return pe.Start_Notice_7_For__c == sessionOne || enrolledOn >= sessionOne.addDays(-FIRST_WORD_DAYS) ? null : KIND_7;
    }

    static Result process(Set<Id> cohortIds, Date today, Boolean deliver) {
        Result res = new Result();
        lastMessages = res.notices;
        Date last = today.addDays(FIRST_WORD_DAYS);
        List<Cohort__c> cohorts = cohortIds == null
            ? [SELECT Id, Name, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c,
                      Session_6_Date__c, Session_7_Date__c, Session_Start_Time__c, Session_Length_Minutes__c, Session_Day_Time__c
               FROM Cohort__c WHERE Automation_Enabled__c = true AND Status__c IN ('Planned', 'Active')
                 AND Session_1_Date__c >= :today AND Session_1_Date__c <= :last]
            : [SELECT Id, Name, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c,
                      Session_6_Date__c, Session_7_Date__c, Session_Start_Time__c, Session_Length_Minutes__c, Session_Day_Time__c
               FROM Cohort__c WHERE Id IN :cohortIds AND Session_1_Date__c >= :today AND Session_1_Date__c <= :last];
        if (cohorts.isEmpty()) return res;
        Map<Id, Cohort__c> byId = new Map<Id, Cohort__c>(cohorts);
        List<Program_Enrollment__c> due = new List<Program_Enrollment__c>();
        for (Program_Enrollment__c pe : [
                SELECT Id, CreatedDate, Cohort__c, Contact__c, Contact__r.FirstName, Contact__r.Email,
                       Start_Notice_7_For__c, Start_Notice_Day_For__c
                FROM Program_Enrollment__c
                WHERE Cohort__c IN :byId.keySet() AND Status__c IN ('Enrolled', 'Active') AND Contact__c != null
                  AND Contact__r.Email != null AND Contact__r.npsp__Do_Not_Contact__c = false
                ORDER BY Cohort__c, CreatedDate]) {
            Cohort__c c = byId.get(pe.Cohort__c);
            String kind = dueKind(pe, c.Session_1_Date__c, today);
            if (kind == null) continue;
            Notice n = new Notice();
            n.enrollmentId = pe.Id;
            n.contactId = pe.Contact__c;
            n.cohortName = c.Name;
            n.kind = kind;
            n.sessionOne = c.Session_1_Date__c;
            Integer days = today.daysBetween(c.Session_1_Date__c);
            n.subject = subject(kind, c, days);
            n.html = html(kind, c, days, pe.Contact__r.FirstName);
            res.notices.add(n);
            due.add(pe);
        }
        if (res.notices.isEmpty()) return res;

        List<Boolean> ok = new List<Boolean>();
        if (!deliver || Test.isRunningTest()) {
            for (Notice n : res.notices) ok.add(true);
        } else {
            Id owa = infoAddressId();
            List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();
            for (Notice n : res.notices) {
                Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
                if (owa != null) m.setOrgWideEmailAddressId(owa);
                m.setTargetObjectId(n.contactId);
                m.setSaveAsActivity(true);
                m.setSubject(n.subject);
                m.setHtmlBody(n.html);
                mails.add(m);
            }
            List<Messaging.SendEmailResult> rs = Messaging.sendEmail(mails, false);
            for (Integer i = 0; i < rs.size(); i++) {
                ok.add(rs[i].isSuccess());
                if (!rs[i].isSuccess())
                    res.failures.add(res.notices[i].cohortName + ' ' + res.notices[i].kind + ' notice, enrollment ' + res.notices[i].enrollmentId
                        + ': ' + rs[i].getErrors()[0].getMessage());
            }
        }
        List<Program_Enrollment__c> marks = new List<Program_Enrollment__c>();
        for (Integer i = 0; i < res.notices.size(); i++) {
            if (!ok[i]) continue;
            Notice n = res.notices[i];
            Program_Enrollment__c m = new Program_Enrollment__c(Id = n.enrollmentId);
            if (n.kind == KIND_7) m.Start_Notice_7_For__c = n.sessionOne;
            else m.Start_Notice_Day_For__c = n.sessionOne;
            marks.add(m);
            res.sent++;
        }
        if (!marks.isEmpty()) update marks;
        return res;
    }

    // ------------------------------------------------------------------ wording

    public static String subject(String kind, Cohort__c c, Integer days) {
        if (kind == KIND_DAY) return 'Tonight: your first Resiliency Program class';
        if (days == 7) return 'One week until your first Resiliency Program class';
        return 'Your Resiliency Program class starts ' + WCF_ParticipantEmail.longDate(c.Session_1_Date__c);
    }

    public static String html(String kind, Cohort__c c, Integer days, String firstName) {
        String classTime = c.Session_Start_Time__c == null ? null : WCF_SessionReminderJob.timeRange(c.Session_Start_Time__c, c.Session_Length_Minutes__c);
        String firstClass = WCF_ParticipantEmail.longDate(c.Session_1_Date__c) + (classTime == null ? '' : ', ' + classTime);
        String hello = p(String.isBlank(firstName) ? 'Hello,' : 'Hi ' + firstName.trim().escapeHtml4() + ',');
        String headline, body;
        if (kind == KIND_DAY) {
            headline = 'Your first class is tonight';
            body = hello
                + p('Your Resiliency Program class starts tonight' + (classTime == null ? '' : ', <strong>' + classTime + '</strong>') + ', live on Zoom.')
                + p('Join with the personal link Zoom emailed you (from no-reply@zoom.us). We also send you a reminder with your link at 5 PM on every class day.')
                + p('Week 1 sets up everything that follows, so please plan to be there. If you can&rsquo;t make it, reply to this email and we&rsquo;ll help.')
                + p(WORKBOOK_WORDS) + button('Open your workbook', WORKBOOK_URL)
                + p('Can&rsquo;t find your Zoom link? Reply to this email and someone from our team will help.');
        } else {
            headline = days == 7 ? 'One week to go' : 'Your class starts in ' + days + ' days';
            body = hello
                + p(days == 7 ? 'Your first Resiliency Program class is one week from today.' : 'Your first Resiliency Program class is coming up in ' + days + ' days.')
                + box(line('First class', firstClass) + line('Where', 'Live on Zoom')
                    + '<p style="margin:10px 0 0 0;color:#1B1E22;font-size:14px;line-height:1.8;">' + WCF_ParticipantEmail.weekList(sessionDates(c)) + '</p>')
                + p('Before the first class, Zoom will email you your personal join link (from no-reply@zoom.us). Use that link every week.')
                + p('Week 1 sets up everything that follows, so please plan to be there.')
                + p(WORKBOOK_WORDS) + button('Open your workbook', WORKBOOK_URL)
                + p('If you can&rsquo;t make Week 1, or this day or time no longer works for you, reply to this email and we&rsquo;ll help.');
        }
        return shell(headline, body);
    }

    public static List<Date> sessionDates(Cohort__c c) {
        List<Date> out = new List<Date>();
        for (Date d : new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
                                      c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c })
            if (d != null) out.add(d);
        return out;
    }

    // ------------------------------------------------------------------ dark-mode-safe branded frame (no CSS red anywhere)

    static String p(String html) { return '<p style="margin:0 0 14px 0;color:#1B1E22;font-size:16px;line-height:1.6;">' + html + '</p>'; }

    static String line(String label, String value) {
        return '<p style="margin:0 0 4px 0;color:#1B1E22;font-size:15px;line-height:1.6;"><strong>' + label + ':</strong> ' + value + '</p>';
    }

    static String box(String html) {
        return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px 0;"><tr>'
            + '<td style="background-color:#f7f8f9;border:1px solid #e3e5e8;border-radius:6px;padding:16px 18px;">' + html + '</td></tr></table>';
    }

    /** Everyday button: black, white text (the big red picture buttons are only for "your next step" and program results). */
    static String button(String label, String url) {
        return '<table role="presentation" class="wcf-btn" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px 0;"><tr>'
            + '<td align="center" bgcolor="#0D0E10" style="background-color:#0D0E10;border-radius:6px;">'
            + '<a href="' + url + '" style="display:inline-block;padding:13px 24px;color:#ffffff;font-size:16px;line-height:20px;font-weight:bold;'
            + 'text-decoration:none;border-radius:6px;font-family:Arial,Helvetica,sans-serif;">' + label + '</a></td></tr></table>';
    }

    public static String shell(String headline, String bodyHtml) {
        return '<!DOCTYPE html><html lang="en">' + WCF_EmailLayout.head()
            + '<body style="margin:0;padding:0;background-color:#f4f5f6;">'
            + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f5f6;"><tr>'
            + '<td class="wcf-outer" align="center" style="padding:24px 8px;">'
            + '<table role="presentation" class="wcf-frame" width="600" cellpadding="0" cellspacing="0" border="0" '
            + 'style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e3e5e8;border-radius:8px;font-family:Arial,Helvetica,sans-serif;">'
            + '<tr><td style="background-color:#0D0E10;padding:18px 24px;text-align:center;border-radius:8px 8px 0 0;">'
            + '<img src="' + LOGO_URL + '" alt="Warriors Choice Foundation" width="260" style="max-width:260px;height:auto;"/></td></tr>'
            + '<tr><td style="padding:0;line-height:0;font-size:0;"><img src="' + RED_BAR_URL + '" alt="" width="600" height="4" style="display:block;width:100%;height:4px;border:0;"/></td></tr>'
            + '<tr><td class="wcf-pad" style="padding:28px 32px;">'
            + '<div style="color:#5F6368;font-size:13px;font-weight:bold;letter-spacing:1px;">RESILIENCY PROGRAM</div>'
            + '<h1 style="margin:6px 0 18px 0;font-size:24px;line-height:1.25;color:#0D0E10;">' + headline + '</h1>' + bodyHtml
            + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;"><tr>'
            + '<td style="background-color:#f7f8f9;border-left:4px solid #0D0E10;padding:14px 16px;">'
            + '<p style="margin:0 0 6px 0;color:#0D0E10;font-size:15px;font-weight:bold;">If you need support right now</p>'
            + '<p style="margin:0;color:#1B1E22;font-size:15px;line-height:1.5;">Please don&rsquo;t wait. If you or someone you know is a veteran or service member in crisis, '
            + 'the Veterans Crisis Line is free, confidential, and available 24/7: <strong>Dial 988, then Press 1</strong>, text <strong>838255</strong>, or chat at '
            + '<a href="https://www.veteranscrisisline.net/get-help-now/chat/" style="color:#1B1E22;text-decoration:underline;">VeteransCrisisLine.net/Chat</a>. '
            + 'If you are in immediate danger, call 911.</p></td></tr></table>'
            + '<p style="margin:0 0 14px 0;color:#1B1E22;font-size:16px;line-height:1.6;">Questions? Just reply to this email.</p>'
            + '<p style="margin:0;color:#1B1E22;font-size:16px;line-height:1.6;"><strong>The Warriors Choice Foundation Team</strong></p></td></tr>'
            + '<tr><td style="background-color:#0D0E10;padding:16px 24px;border-radius:0 0 8px 8px;">'
            + '<p style="margin:0 0 4px 0;color:#ffffff;font-size:13px;font-weight:bold;">Warriors Choice Foundation, Inc.</p>'
            + '<p style="margin:0 0 4px 0;color:#A8AEB4;font-size:12px;">110 Front Street, Suite 300, Jupiter, FL 33477</p>'
            + '<p style="margin:0;color:#A8AEB4;font-size:12px;">The Resiliency Program is education and peer support, not crisis care or medical treatment.</p>'
            + '</td></tr></table></td></tr></table></body></html>';
    }

    static Id infoAddressId() {
        List<OrgWideEmailAddress> owa = [SELECT Id FROM OrgWideEmailAddress WHERE Address = 'info@warriorschoice.org' LIMIT 1];
        return owa.isEmpty() ? null : owa[0].Id;
    }

    // ------------------------------------------------------------------ schedule

    /** Schedules the daily 8 AM ET run. Cron hours follow the scheduling user's time zone, so convert 8 AM ET to it. */
    public static String schedule() { return schedule(JOB_NAME); }

    public static String schedule(String jobName) {
        DateTime probe = DateTime.newInstanceGmt(Date.today(), Time.newInstance(12, 0, 0, 0));
        Integer etHour = Integer.valueOf(probe.format('H', TZ));
        Integer userHour = Integer.valueOf(probe.format('H', UserInfo.getTimeZone().getID()));
        Integer h = Math.mod(RUN_HOUR_ET + (userHour - etHour) + 24, 24);
        return System.schedule(jobName, '0 0 ' + h + ' * * ?', new WCF_CohortStartNotices());
    }
}
