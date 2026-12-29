/**
 * WCF_ClassRules: the missed-session rule for Resiliency classes, and how someone goes back to waiting for a class.
 * (Seth and A.J., Dec 23 2026: "if they miss 2 sessions or they miss 2 consecutive sessions, they'll be dropped and then
 * they'll just pick up in that next".)
 *
 * What counts as a missed session: the session is over, attendance was recorded for the class that night, this person was
 * not there at all, and they did not make it up in time. Never counted: a night with no record for anyone (a silent Zoom
 * feed), a night they joined part of, a make-up that is done or still open, a make-up whose link went out too late or never
 * went out (WCF_Makeup forgives those too), and a night before they joined the class.
 *
 * Nobody is moved by this class on its own (Seth, Dec 29 2026: "this should get flagged and moving them should be a manual
 * step"). It has no daily job. The rule (WCF_Class_Rule__c, changed by a super admin on the app's Next class page) says only
 * after how many missed sessions someone is flagged for staff to review (2 unless changed), and whether they must be in a row.
 * Someone who missed Week 1 and didn't finish its required make-up in time is flagged at once (Seth, same day; WCF_Makeup, which
 * lives in the org, no longer moves them). Staff then move the person or keep them in their class. Keeping them settles the weeks missed so far
 * (Misses_Reviewed__c): one more missed week flags them again. Nobody is flagged once the last session is over.
 *
 * Moving someone, when staff press it: the enrollment is Withdrawn (which cancels their Zoom link), they are Awaiting Cohort
 * again with their old wait date, so they are near the front, and check-ins planned for that class are superseded. Then any
 * class still offering seats is filled (WCF_CohortSeats). They get one email.
 */
public without sharing class WCF_ClassRules {
    public static final Integer DEFAULT_MISSES = 2;
    static final String TZ = 'America/New_York';
    static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };

    // ── the rule ────────────────────────────────────────────────────────────

    public class Rule {
        public Integer misses; public Boolean inARow;
        public Map<String, Object> asMap() { return new Map<String, Object>{ 'misses' => misses, 'inARow' => inARow }; }
    }
    public static Rule rule() {
        WCF_Class_Rule__c s = WCF_Class_Rule__c.getOrgDefaults();
        Rule r = new Rule();
        r.misses = s == null || s.Misses__c == null ? DEFAULT_MISSES : s.Misses__c.intValue();
        r.inARow = s != null && s.In_A_Row__c == true;
        return r;
    }
    public static void save(Integer misses, Boolean inARow) {
        WCF_Class_Rule__c s = WCF_Class_Rule__c.getOrgDefaults();
        if (s == null || s.Id == null) s = new WCF_Class_Rule__c(SetupOwnerId = UserInfo.getOrganizationId());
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
        /** Staff looked and kept them in this class. */
        public Boolean keep = false;
        /** The weeks missed that staff had seen when they kept them. */
        public Set<String> reviewed = new Set<String>();
        /** The night of the last one missed. */
        public Date last;
        /** Missed Week 1 and didn't finish the make-up it asks for. That is flagged whatever the rule's number is. */
        public Boolean week1 = false;
        /** Waiting for staff: at the limit, or Week 1 never made up, and nobody has reviewed it yet. */
        public Boolean flagged(Rule r) {
            if (canMove && week1 && !reviewed.contains('1')) return true;
            if (!atLimit(r)) return false;
            for (Integer w : weeks) if (!reviewed.contains(String.valueOf(w))) return true;
            return false;
        }
    }

    static List<Date> datesOf(Cohort__c c) {
        return new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c,
            c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
    }

    public static Map<Id, Standing> standings(Set<Id> enrollmentIds, DateTime now) {
        Map<Id, Standing> out = new Map<Id, Standing>();
        List<Program_Enrollment__c> pes = [SELECT Id, CreatedDate, Keep_In_Cohort__c, Misses_Reviewed__c, Cohort__c, Cohort__r.Session_1_Date__c, Cohort__r.Session_2_Date__c,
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
        Set<String> required = new Set<String>();
        for (Attendance__c a : [SELECT Enrollment__c, Session_Date__c, Present__c, Minutes_Attended__c, Makeup_Due__c, Makeup_Link_Sent__c,
                Makeup_Completed__c, Makeup_Outcome__c, Makeup_Required__c FROM Attendance__c WHERE Enrollment__c IN :enrollmentIds AND Session_Date__c != null]) {
            String k = a.Enrollment__c + '|' + String.valueOf(a.Session_Date__c), was = nights.get(k), s = stateOf(a, now);
            if (a.Makeup_Required__c) required.add(k);
            if (was == null || was == 'missed' || (was == 'open' && s == 'fine')) nights.put(k, s);
        }
        Date today = Date.valueOf(now.format('yyyy-MM-dd', TZ));
        for (Program_Enrollment__c pe : pes) {
            Standing st = new Standing();
            st.keep = pe.Keep_In_Cohort__c;
            if (pe.Misses_Reviewed__c != null) st.reviewed.addAll(pe.Misses_Reviewed__c.split(','));
            Date joined = Date.valueOf(pe.CreatedDate.format('yyyy-MM-dd', TZ));
            List<Date> ds = datesOf(pe.Cohort__r);
            Integer run = 0;
            for (Integer i = 0; i < ds.size(); i++) {
                Date d = ds[i];
                if (d == null) continue;
                if (d >= today) { st.canMove = true; continue; }
                if (d < joined || !recorded.get(pe.Cohort__c).contains(d)) continue;
                String k = pe.Id + '|' + String.valueOf(d), s = nights.containsKey(k) ? nights.get(k) : 'missed';
                if (s == 'missed') { st.weeks.add(i + 1); st.last = d; if (i == 0 && required.contains(k)) st.week1 = true; run++; st.longest = Math.max(st.longest, run); }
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

    /** Staff looked at the weeks someone missed. keep: they stay, and only another missed week flags them again. Off undoes that. */
    public static void review(Id enrollment, Boolean keep) {
        Standing st = standings(new Set<Id>{ enrollment }, System.now()).get(enrollment);
        update new Program_Enrollment__c(Id = enrollment, Keep_In_Cohort__c = keep, Misses_Reviewed__c = keep && st != null && !st.weeks.isEmpty() ? String.join(st.weeks, ',') : null);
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
}
