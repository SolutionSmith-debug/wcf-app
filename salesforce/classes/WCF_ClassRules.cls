/**
 * WCF_ClassRules: the missed-session rule for Resiliency classes, and how someone goes back to waiting for a class.
 * (Seth and A.J., Dec 23 2026: "if they miss 2 sessions or they miss 2 consecutive sessions, they'll be dropped and then
 * they'll just pick up in that next".)
 *
 * What counts as a missed session: the session is over, attendance was recorded for the class that night, this person was
 * not there at all, and they did not make it up in time. Never counted: a night with no record for anyone (a silent Zoom
 * feed), a night they joined part of, a make-up that is done or still open, a make-up whose link went out too late or never
 * went out (the Week 1 rule in WCF_Makeup forgives those too), and a night before they joined the class.
 *
 * The rule (WCF_Class_Rule__c, changed by a super admin on the app's Next class page) says whether people are moved
 * automatically, after how many missed sessions (2 unless changed), and whether they must be in a row. It is OFF until
 * someone turns it on. Keep In Cohort on the enrollment exempts one person. Nobody is moved once the last session is over.
 *
 * Moving someone is what the Week 1 rule does: the enrollment is Withdrawn (which cancels their Zoom link), they are
 * Awaiting Cohort again with their old wait date, so they are near the front, and check-ins planned for that class are
 * superseded. Then any class still offering seats is filled (WCF_CohortSeats). They get one email.
 *
 * Schedule it daily after the 10:00 AM ET run of WCF_ResiliencyOps, which applies the Week 1 rule first.
 */
public without sharing class WCF_ClassRules implements Schedulable {
    public static final Integer DEFAULT_MISSES = 2;
    static final String TZ = 'America/New_York';
    static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };
    /** Moved in one run at most, so one bad night of data can never empty a class. The rest wait for staff. */
    @TestVisible static final Integer MAX_A_DAY = 10;

    public void execute(SchedulableContext ctx) { dailyRun(System.now()); }

    // ── the rule ────────────────────────────────────────────────────────────

    public class Rule {
        public Boolean running; public Integer misses; public Boolean inARow;
        public Map<String, Object> asMap() { return new Map<String, Object>{ 'on' => running, 'misses' => misses, 'inARow' => inARow }; }
    }
    public static Rule rule() {
        WCF_Class_Rule__c s = WCF_Class_Rule__c.getOrgDefaults();
        Rule r = new Rule();
        r.running = s != null && s.On__c == true;
        r.misses = s == null || s.Misses__c == null ? DEFAULT_MISSES : s.Misses__c.intValue();
        r.inARow = s != null && s.In_A_Row__c == true;
        return r;
    }
    public static void save(Boolean running, Integer misses, Boolean inARow) {
        WCF_Class_Rule__c s = WCF_Class_Rule__c.getOrgDefaults();
        if (s == null || s.Id == null) s = new WCF_Class_Rule__c(SetupOwnerId = UserInfo.getOrganizationId());
        s.On__c = running;
        s.Misses__c = misses;
        s.In_A_Row__c = inARow;
        upsert s;
    }

    // ── who has missed what ─────────────────────────────────────────────────

    /** One person's missed sessions in one class. */
    public class Standing {
        /** The weeks missed, in order. */
        public List<Integer> weeks = new List<Integer>();
        /** Missed, with a make-up still open: not counted yet. */
        public List<Integer> open = new List<Integer>();
        /** The most missed in a row. A night nobody has a record for is passed over. */
        public Integer longest = 0;
        /** The class still has a session to come. */
        public Boolean canMove = false;
        public Integer counted(Rule r) { return r.inARow ? longest : weeks.size(); }
        public Boolean atLimit(Rule r) { return canMove && counted(r) >= r.misses; }
    }

    static List<Date> datesOf(Cohort__c c) {
        return new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
            c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
    }

    public static Map<Id, Standing> standings(Set<Id> enrollmentIds, DateTime now) {
        Map<Id, Standing> out = new Map<Id, Standing>();
        List<Program_Enrollment__c> pes = [SELECT Id, CreatedDate, Cohort__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_2_Date__c,
                Cohort__r.Session_3_Date__c, Cohort__r.Session_4_Date__c, Cohort__r.Session_5_Date__c, Cohort__r.Session_6_Date__c, Cohort__r.Session_7_Date__c
                FROM Program_Enrollment__c WHERE Id IN :enrollmentIds AND Cohort__c != null];
        Set<Id> classes = new Set<Id>();
        for (Program_Enrollment__c pe : pes) classes.add(pe.Cohort__c);
        // Which nights of each class have any record at all.
        Map<Id, Set<Date>> recorded = new Map<Id, Set<Date>>();
        for (Id c : classes) recorded.put(c, new Set<Date>());
        for (AggregateResult r : [SELECT Enrollment__r.Cohort__c c, Session_Date__c d FROM Attendance__c
                WHERE Enrollment__r.Cohort__c IN :classes AND Session_Date__c != null GROUP BY Enrollment__r.Cohort__c, Session_Date__c])
            recorded.get((Id) r.get('c')).add((Date) r.get('d'));
        // Their own rows. A roll-call row and a Zoom row for one night count once: being there on either is being there.
        Map<String, String> nights = new Map<String, String>();
        for (Attendance__c a : [SELECT Enrollment__c, Session_Date__c, Present__c, Minutes_Attended__c, Makeup_Due__c, Makeup_Link_Sent__c,
                Makeup_Completed__c, Makeup_Outcome__c FROM Attendance__c WHERE Enrollment__c IN :enrollmentIds AND Session_Date__c != null]) {
            String k = a.Enrollment__c + '|' + String.valueOf(a.Session_Date__c), was = nights.get(k), s = stateOf(a, now);
            if (was == null || was == 'missed' || (was == 'open' && s == 'fine')) nights.put(k, s);
        }
        Date today = Date.valueOf(now.format('yyyy-MM-dd', TZ));
        for (Program_Enrollment__c pe : pes) {
            Standing st = new Standing();
            Date joined = Date.valueOf(pe.CreatedDate.format('yyyy-MM-dd', TZ));
            List<Date> ds = datesOf(pe.Cohort__r);
            Integer run = 0;
            for (Integer i = 0; i < ds.size(); i++) {
                Date d = ds[i];
                if (d == null) continue;
                if (d >= today) { st.canMove = true; continue; }
                if (d < joined || !recorded.get(pe.Cohort__c).contains(d)) continue;
                String k = pe.Id + '|' + String.valueOf(d), s = nights.containsKey(k) ? nights.get(k) : 'missed';
                if (s == 'missed') { st.weeks.add(i + 1); run++; st.longest = Math.max(st.longest, run); }
                else { run = 0; if (s == 'open') st.open.add(i + 1); }
            }
            out.put(pe.Id, st);
        }
        return out;
    }
    /** missed, open (a make-up they can still finish) or fine. */
    static String stateOf(Attendance__c a, DateTime now) {
        if (a.Present__c == true || (a.Minutes_Attended__c != null && a.Minutes_Attended__c > 0) || a.Makeup_Completed__c != null) return 'fine';
        if (a.Makeup_Due__c == null) return 'missed';
        if (a.Makeup_Due__c > now) return 'open';
        Boolean late = a.Makeup_Link_Sent__c == null || a.Makeup_Link_Sent__c > a.Makeup_Due__c.addHours(-48);
        return late || (a.Makeup_Outcome__c != null && a.Makeup_Outcome__c.startsWith('Not penalized')) ? 'fine' : 'missed';
    }

    // ── back to waiting ─────────────────────────────────────────────────────

    /**
     * Takes these people out of their class and puts them back in line for the next one. anyDates: forget the dates they
     * picked, so the very next class can take them. The caller fills the open seats afterwards (WCF_CohortSeats).
     */
    public static List<Program_Enrollment__c> backToWaiting(Set<Id> enrollmentIds, Boolean anyDates) {
        List<Program_Enrollment__c> pes = [SELECT Id, Contact__c, Contact__r.FirstName, Contact__r.Name, Contact__r.Email, Cohort__c, Cohort__r.Name, Status__c
            FROM Program_Enrollment__c WHERE Id IN :enrollmentIds AND Status__c IN :SEATED AND Cohort__c != null AND Contact__c != null FOR UPDATE];
        if (pes.isEmpty()) return pes;
        Set<Id> people = new Set<Id>(), classes = new Set<Id>();
        Set<String> pairs = new Set<String>();
        for (Program_Enrollment__c pe : pes) {
            pe.Status__c = 'Withdrawn';
            people.add(pe.Contact__c);
            classes.add(pe.Cohort__c);
            pairs.add(pe.Contact__c + '|' + pe.Cohort__c);
        }
        update pes; // the enrollment's own automation cancels their Zoom link and takes them off the class's mailing list
        List<Contact> cons = new List<Contact>();
        for (Id p : people) {
            Contact k = new Contact(Id = p, Interest_Status__c = WCF_CohortSeats.AWAITING);
            if (anyDates) { k.Class_Start_From__c = null; k.Class_Start_To__c = null; }
            cons.add(k);
        }
        update cons;
        List<Wave_Schedule__c> waves = new List<Wave_Schedule__c>();
        for (Wave_Schedule__c w : [SELECT Id, Participant__c, Source_Cohort__c FROM Wave_Schedule__c
                WHERE Participant__c IN :people AND Source_Cohort__c IN :classes AND Status__c = 'Scheduled'])
            if (pairs.contains(w.Participant__c + '|' + w.Source_Cohort__c)) waves.add(new Wave_Schedule__c(Id = w.Id, Status__c = 'Superseded'));
        if (!waves.isEmpty()) update waves;
        WCF_CohortSeats.markLeft(pes);
        return pes;
    }

    /** Moves people who missed too many sessions to the next class, offers them its seats, and emails each of them once. Returns who. */
    public static List<Program_Enrollment__c> roll(Set<Id> enrollmentIds, List<String> notEmailed) {
        List<Program_Enrollment__c> moved = backToWaiting(enrollmentIds, true);
        if (moved.isEmpty()) return moved;
        WCF_CohortSeats.fillAll();
        List<Messaging.SingleEmailMessage> msgs = new List<Messaging.SingleEmailMessage>();
        List<String> names = new List<String>();
        for (Program_Enrollment__c pe : moved) {
            if (String.isBlank(pe.Contact__r.Email)) { notEmailed.add(pe.Contact__r.Name + ' (no email on file)'); continue; }
            msgs.add(WCF_Makeup.message(pe.Contact__c, pe.Cohort__r.Name, SUBJECT, WCF_ParticipantEmail.shell('Your place moves to the next class', html(pe.Contact__r.FirstName))));
            names.add(pe.Contact__r.Name);
        }
        if (msgs.isEmpty()) return moved;
        try {
            List<Messaging.SendEmailResult> rs = Messaging.sendEmail(msgs, false);
            for (Integer i = 0; i < rs.size(); i++) if (!rs[i].isSuccess()) notEmailed.add(names[i] + ' (' + rs[i].getErrors()[0].getMessage() + ')');
        } catch (Exception e) {
            notEmailed.addAll(names); // moved all the same: staff are told who still needs to hear
        }
        return moved;
    }
    public static final String SUBJECT = 'Your place moves to the next class';
    @TestVisible static String html(String firstName) {
        return WCF_ParticipantEmail.p(WCF_ParticipantEmail.greeting(firstName))
            + WCF_ParticipantEmail.p('We missed you at some of your class sessions. Each week builds on the one before it, so we&rsquo;ve moved your place to the next class, where you can start again from Week 1 and get all of it.')
            + WCF_ParticipantEmail.box('<p style="margin:0 0 8px 0;color:#1B1E22;font-size:14px;line-height:1.6;"><strong>There&rsquo;s nothing to fill in again.</strong> You keep your place in line, and we&rsquo;ll contact you to confirm the day and time.</p>'
                + '<p style="margin:0;color:#1B1E22;font-size:14px;line-height:1.6;">The Zoom link for your current class no longer works.</p>')
            + WCF_ParticipantEmail.p('If some dates won&rsquo;t work for you, or you think we have this wrong, just reply to this email and tell us.');
    }

    // ── every morning ───────────────────────────────────────────────────────

    public static void dailyRun(DateTime now) {
        Rule r = rule();
        if (!r.running) return;
        try {
            Set<Id> ids = new Map<Id, Program_Enrollment__c>([SELECT Id FROM Program_Enrollment__c WHERE Status__c IN :SEATED
                AND Keep_In_Cohort__c = false AND Cohort__r.Status__c = 'Active' LIMIT 1000]).keySet();
            Map<Id, Standing> all = standings(ids, now);
            Set<Id> due = new Set<Id>();
            for (Id i : all.keySet()) if (all.get(i).atLimit(r)) due.add(i);
            if (due.isEmpty()) return;
            if (due.size() > MAX_A_DAY) {
                WCF_ResiliencyAlert.sendClass('WCF missed sessions: nobody was moved, please check',
                    due.size() + ' people reached the missed-session limit on the same day. That is more than usual, so nobody was moved or emailed. '
                    + 'Check that attendance came through properly, then move people from the Next class page in the WCF app.');
                return;
            }
            List<String> notEmailed = new List<String>(), names = new List<String>();
            for (Program_Enrollment__c pe : roll(due, notEmailed)) names.add(pe.Contact__r.Name + ' (' + pe.Cohort__r.Name + ')');
            WCF_ResiliencyAlert.sendClass('WCF missed sessions: ' + names.size() + ' moved to the next class',
                'These participants missed ' + r.misses + (r.inARow ? ' sessions in a row' : ' sessions') + ' without making them up. They are back in line for the next class and were emailed. '
                + 'To keep someone in their class next time, tick Keep In Cohort or use the Next class page in the WCF app.\n\n' + String.join(names, '\n')
                + (notEmailed.isEmpty() ? '' : '\n\nThe email did not go out to:\n' + String.join(notEmailed, '\n')));
        } catch (Exception e) {
            WCF_ResiliencyAlert.send('WCF missed-session job had a problem', e.getMessage());
        }
    }
}
