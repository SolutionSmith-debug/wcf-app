/** WCF_SampleClasses: the Resiliency half of the made-up data set. Steps are called by WCF_SampleData. Sandbox only. */
public without sharing class WCF_SampleClasses {
    static final Integer PIPELINE = 110, PIPE_PART = 37;
    static final List<String> BRANCHES = new List<String>{ 'Army', 'Navy', 'Marines', 'Air Force', 'Coast Guard', 'First Responder', 'Army', 'First Responder' };

    static void about(Contact c, WCF_SampleKit.Rnd r, Date interest) {
        String branch = r.pick(BRANCHES);
        c.Veteran_or_First_Responder__c = true;
        c.Branch_or_Service__c = branch;
        c.Participant_Type__c = branch == 'First Responder' ? 'First Responder' : 'Veteran';
        c.Population__c = c.Participant_Type__c;
        c.Participation_Status__c = 'Active';
        c.Research_Consent__c = 'Consented';
        c.Research_Consent_Date__c = interest;
        c.Interest_Date__c = interest;
        // The app emails an account invitation to anyone new who filled in the interest form. This note tells it these people did not.
        c.Interest_Notes__c = WCF_Outreach.BRIDGE_NOTE + ' (sample data)';
    }

    // =========================== people ===========================

    /** Parts 1 to 8: the people of each class. */
    public static void classPeople(Integer c) {
        if (!WCF_SampleKit.who('R' + c + '-').isEmpty()) return;
        List<Contact> out = new List<Contact>();
        for (Integer i = 0; i < WCF_SampleKit.CLASS_SIZE[c - 1]; i++) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('person' + c + '-' + i);
            Contact p = WCF_SampleKit.person(WCF_SampleKit.classKey(c, i), (c - 1) * 20 + i, r.chance(0.78) ? r.upTo(WCF_SampleKit.FLORIDA) : 32 + r.upTo(13));
            about(p, r, WCF_SampleKit.classStart(c).addDays(-r.between(20, 95)));
            p.Interest_Status__c = WCF_SampleKit.leftClass(c, i) ? 'Unresponsive' : WCF_SampleKit.running(c) ? 'Enrolled' : 'Completed';
            if (r.chance(0.7)) p.Mailing_Address_Confirmed_On__c = WCF_SampleKit.classStart(c);
            out.add(p);
        }
        WCF_SampleKit.ins(out);
    }

    /** Where each of the 110 people who asked but are in no class got to. The newest are still moving. */
    static String pipelineStatus(Integer n) {
        Integer q = Math.mod(n, 14);
        if (n >= 96) return q < 6 ? 'Intake Invited' : q < 9 ? 'Assessed' : 'Awaiting Cohort';
        if (n >= 83) return q < 3 ? 'Intake Invited' : q < 5 ? 'Assessed' : q < 10 ? 'Awaiting Cohort' : q < 12 ? 'Unresponsive' : 'Declined';
        return q < 5 ? 'Unresponsive' : q < 8 ? 'Declined' : q < 11 ? 'Intake Invited' : q == 11 ? 'Assessed' : q == 12 ? 'Disqualified' : 'Removed';
    }
    static Date pipelineDate(Integer n) {
        // Spread over the last two years, the newest a day or two ago.
        return WCF_SampleKit.TODAY.addDays(-Integer.valueOf(Math.round((109 - n) * 6.6)) - 1);
    }
    static Boolean tookIntake(Integer n) {
        String s = pipelineStatus(n);
        return s == 'Assessed' || s == 'Awaiting Cohort' || (s != 'Intake Invited' && Math.mod(n, 3) == 0);
    }
    static String pipeKey(Integer n) { return 'P-' + String.valueOf(n).leftPad(3, '0'); }

    /** Parts 1 to 3: people who filled in the interest form and are in no class. */
    public static void pipeline(Integer part) {
        List<Contact> out = new List<Contact>();
        Map<String, Contact> there = WCF_SampleKit.who('P-');
        List<Contact> gone = new List<Contact>();
        for (Integer n = (part - 1) * PIPE_PART; n < Math.min(PIPELINE, part * PIPE_PART); n++) {
            if (there.containsKey(pipeKey(n))) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('pipe' + n);
            Contact p = WCF_SampleKit.person(pipeKey(n), 200 + n, r.chance(0.75) ? r.upTo(WCF_SampleKit.FLORIDA) : 32 + r.upTo(13));
            about(p, r, pipelineDate(n));
            String s = pipelineStatus(n);
            // A removal sets its own status, below.
            p.Interest_Status__c = s == 'Disqualified' || s == 'Removed' ? 'Assessed' : s;
            if (s == 'Intake Invited') p.Intake_Invited_On__c = WCF_SampleKit.noLater(p.Interest_Date__c.addDays(1));
            out.add(p);
            if (s == 'Disqualified' || s == 'Removed') gone.add(p);
        }
        WCF_SampleKit.ins(out);
        List<WCF_Program_Removal__c> removals = new List<WCF_Program_Removal__c>();
        for (Contact p : gone) {
            Boolean dq = pipelineStatus(Integer.valueOf(WCF_SampleKit.keyOf(p).substring(2))) == 'Disqualified';
            removals.add(new WCF_Program_Removal__c(Contact__c = p.Id, Program__c = 'Resiliency Program', Outcome__c = dq ? 'Disqualified' : 'Removed by staff',
                Reason__c = dq ? 'Does not meet eligibility' : 'Could not be reached', Note__c = 'Made-up note for sample data.'));
        }
        if (!removals.isEmpty()) insert removals;
    }

    // =========================== classes and seats ===========================

    public static void cohorts() {
        List<Cohort__c> out = new List<Cohort__c>();
        for (Integer c = 1; c <= WCF_SampleKit.CLASSES; c++) {
            if ([SELECT COUNT() FROM Cohort__c WHERE Name = :WCF_SampleKit.className(c)] > 0) continue;
            Cohort__c x = new Cohort__c(Name = WCF_SampleKit.className(c), Start_Date__c = WCF_SampleKit.classStart(c), Capacity__c = 15, Cohort_Type__c = 'Veteran',
                Status__c = WCF_SampleKit.running(c) ? 'Active' : 'Completed', Session_Day_Time__c = 'Mondays, 7:00 PM ET', Session_Start_Time__c = Time.newInstance(19, 0, 0, 0),
                // A made-up number, so no Mailchimp segment is made for it.
                Session_Length_Minutes__c = 90, MailChimp_Segment_ID__c = 990000 + c, Automation_Enabled__c = false, Knowledge_Checks_Required__c = c >= 5);
            for (Integer w = 1; w <= 7; w++) x.put('Session_' + w + '_Date__c', WCF_SampleKit.session(c, w));
            out.add(x);
        }
        WCF_SampleKit.ins(out);
    }

    /** Parts 1 to 8. */
    public static void enrollments(Integer c) {
        Cohort__c co = WCF_SampleKit.cohort(c);
        if ([SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :co.Id] > 0) return;
        Boolean now = WCF_SampleKit.running(c);
        Date done = WCF_SampleKit.classEnd(c);
        List<Program_Enrollment__c> out = new List<Program_Enrollment__c>();
        Map<String, Contact> people = WCF_SampleKit.who('R' + c + '-');
        Integer i = 0;
        for (String k : people.keySet()) {
            Boolean left = WCF_SampleKit.leftClass(c, i);
            Program_Enrollment__c e = new Program_Enrollment__c(Contact__c = people.get(k).Id, Cohort__c = co.Id, Status__c = left ? 'Withdrawn' : now ? 'Interested' : 'Completed');
            if (!left && c >= 7) {
                e.Team__c = new List<String>{ 'Alpha', 'Bravo', 'Charlie' }[Math.mod(i, 3)];
                if (now && Math.mod(i, 4) != 0) e.Zoom_Tested_On__c = WCF_SampleKit.classStart(c).addDays(-2);
            }
            if (!left && !now) {
                e.Completion_Date__c = done;
                e.Certificate_Sent_On__c = WCF_SampleKit.at(done.addDays(1), 9, 0);
                e.Binder_Status__c = 'Mailed';
                e.Binder_Mailed_On__c = done.addDays(12);
                if (c == 7) {
                    if (i < 3) { e.Binder_Status__c = 'Address Needed'; e.Binder_Mailed_On__c = null; }
                    else if (i < 7) { e.Binder_Status__c = 'Ready to Mail'; e.Binder_Mailed_On__c = null; }
                    else e.Binder_Mailed_On__c = WCF_SampleKit.TODAY.addDays(-6);
                }
            }
            out.add(e);
            i++;
        }
        WCF_SampleKit.ins(out);
        List<Contact> addresses = new List<Contact>();
        if (c == 7) {
            Integer n = 0;
            for (Contact p : people.values()) {
                addresses.add(new Contact(Id = p.Id, Mailing_Address_Confirmed_On__c = n < 3 ? null : WCF_SampleKit.TODAY.addDays(-20)));
                n++;
            }
            WCF_SampleKit.upd(addresses);
        }
        if (!now) return;
        // Added as Interested and then started, so nothing meant for a new seat runs.
        List<Program_Enrollment__c> start = new List<Program_Enrollment__c>();
        for (Program_Enrollment__c e : out) if (e.Status__c == 'Interested') start.add(new Program_Enrollment__c(Id = e.Id, Status__c = 'Active'));
        WCF_SampleKit.upd(start);
    }

    // =========================== scores ===========================

    static final List<String> WAVES = new List<String>{ 'Course Completion', '30-Day', '60-Day', '3-Month', '6-Month', '12-Month', '18-Month', '24-Month' };
    static final List<Integer> WAVE_DAYS = new List<Integer>{ 0, 30, 60, 90, 180, 365, 545, 730 };
    static final List<Double> ANSWERED = new List<Double>{ 0.93, 0.84, 0.77, 0.74, 0.68, 0.62, 0.58, 0.55 };
    static final List<Double> BETTER = new List<Double>{ 0.74, 0.71, 0.68, 0.66, 0.64, 0.62, 0.63, 0.61 };
    static final Set<Integer> COPE_GOOD = new Set<Integer>{ 2, 7, 14, 25, 12, 17, 20, 24, 18, 28, 22, 27, 5, 15, 10, 23 };

    static List<Integer> items(WCF_SampleKit.Rnd r, String scale, Decimal share) {
        Double level = share.doubleValue();
        WCF_CheckinScoring.Scale s = WCF_CheckinScoring.scale(scale);
        List<Integer> out = new List<Integer>();
        for (Integer n = 1; n <= s.items; n++) {
            Double want = level;
            if (scale == 'cope') want = COPE_GOOD.contains(n) ? 1 - level * 0.9 : level * 0.8;
            Double x = Math.max(0.0, Math.min(1.0, want + (r.next() - 0.5) * 0.55));
            Integer v = s.low + Integer.valueOf(Math.round(x * (s.high - s.low)));
            if (scale == 'ders' && (n == 1 || n == 4 || n == 6)) v = 6 - v;
            out.add(v);
        }
        return out;
    }

    /** One finished check-in. level: 0 = doing very well, 1 = struggling. Every answer and every total agree. */
    static Assessment_Result__c result(Id person, String key, String wave, Date day, Double level) {
        WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('scores' + key + wave);
        Map<String, List<Integer>> a = new Map<String, List<Integer>>{
            'pcl5' => items(r, 'pcl5', level), 'who5' => items(r, 'who5', 1 - level), 'cdrisc' => items(r, 'cdrisc', 1 - level * 0.85),
            'cope' => items(r, 'cope', level), 'ders' => items(r, 'ders', level * 0.8), 'mspss' => items(r, 'mspss', 1 - level * 0.8), 'gad7' => items(r, 'gad7', level)
        };
        Assessment_Result__c x = new Assessment_Result__c(Contact__c = person, Assessment_Wave__c = wave, Administration_Date__c = day, Research_Consent_at_Time__c = true,
            // Both keep the automations away from made-up answers: no write-up is asked for and no follow-up is opened.
            Interpretation_Status__c = 'Manual_Review', Escalation_Status__c = 'Not Applicable');
        WCF_CheckinScoring.apply(x, a);
        return x;
    }
    static Double startLevel(String key) { return 0.42 + new WCF_SampleKit.Rnd('level' + key).next() * 0.36; }
    static Double levelAt(String key, Integer wave) {
        WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('change' + key);
        Double mine = BETTER[wave] + (r.next() - 0.5) * 0.3;
        return Math.min(0.95, startLevel(key) * (r.next() < 0.12 ? 1.08 : mine));
    }
    /** Did they answer this check-in? The same people skip more as time goes on. */
    static Boolean answered(Integer c, Integer i, Integer wave) {
        Integer n = WCF_SampleKit.CLASS_SIZE[c - 1];
        return Math.mod(i * 11 + wave * 2, n) < Math.max(6, Integer.valueOf(Math.round(n * ANSWERED[wave])));
    }
    static Date due(Integer c, Integer wave) { return WCF_SampleKit.classEnd(c).addDays(WAVE_DAYS[wave]); }
    /** In the newest finished class, four people's 30-day check-in is open right now. */
    static Boolean openNow(Integer c, Integer i, Integer wave) { return c == 7 && wave == 1 && i >= 8; }

    static Set<String> have(String prefix) {
        String term = WCF_SampleKit.mark(prefix) + '%';
        Set<String> out = new Set<String>();
        for (Assessment_Result__c a : [SELECT Contact__r.Department, Assessment_Wave__c FROM Assessment_Result__c WHERE Contact__r.Department LIKE :term])
            out.add(a.Contact__r.Department.removeStart(WCF_SampleKit.MARK + ' ') + a.Assessment_Wave__c);
        return out;
    }

    /** Parts 1 to 16: two for each class (first the intake and the first two check-ins, then the rest). */
    public static void scores(Integer part) {
        Integer c = Integer.valueOf(Math.ceil(part / 2.0));
        Boolean first = Math.mod(part, 2) == 1;
        Cohort__c co = WCF_SampleKit.cohort(c);
        Set<String> there = have('R' + c + '-');
        List<Assessment_Result__c> out = new List<Assessment_Result__c>();
        Integer i = 0;
        Map<String, Contact> people = WCF_SampleKit.who('R' + c + '-');
        for (String k : people.keySet()) {
            Contact p = people.get(k);
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('days' + k);
            if (first && !there.contains(k + 'Baseline')) out.add(result(p.Id, k, 'Baseline', p.Interest_Date__c.addDays(r.between(2, 14)), startLevel(k)));
            if (!WCF_SampleKit.leftClass(c, i) && !WCF_SampleKit.running(c)) for (Integer w = first ? 0 : 2; w < (first ? 2 : WAVES.size()); w++) {
                if (due(c, w).addDays(1) > WCF_SampleKit.TODAY || !answered(c, i, w) || openNow(c, i, w) || there.contains(k + WAVES[w])) continue;
                Assessment_Result__c x = result(p.Id, k, WAVES[w], WCF_SampleKit.noLater(due(c, w).addDays(r.between(0, 6))), levelAt(k, w));
                Double change = levelAt(k, w) - startLevel(k);
                x.Baseline_Comparison_Result__c = change < -0.08 ? 'Improved' : change > 0.02 ? 'Reach out' : 'Holding steady';
                out.add(x);
            }
            i++;
        }
        for (Assessment_Result__c x : out) x.Cohort__c = co.Id;
        WCF_SampleKit.ins(out);
    }

    /** Intakes of people who are in no class. */
    public static void pipelineScores() {
        Set<String> there = have('P-');
        List<Assessment_Result__c> out = new List<Assessment_Result__c>();
        Map<String, Contact> people = WCF_SampleKit.who('P-');
        for (String k : people.keySet()) {
            Integer n = Integer.valueOf(k.substring(2));
            if (!tookIntake(n) || there.contains(k + 'Baseline')) continue;
            Contact p = people.get(k);
            out.add(result(p.Id, k, 'Baseline', WCF_SampleKit.noLater(p.Interest_Date__c.addDays(new WCF_SampleKit.Rnd('pd' + n).between(1, 12))), startLevel(k)));
        }
        WCF_SampleKit.ins(out);
    }

    /** Parts 1 to 7: the check-ins each finished class was sent, answered or not. */
    public static void waves(Integer c) {
        Cohort__c co = WCF_SampleKit.cohort(c);
        if ([SELECT COUNT() FROM Wave_Schedule__c WHERE Source_Cohort__c = :co.Id] > 0) return;
        Map<String, Contact> people = WCF_SampleKit.who('R' + c + '-');
        Map<String, Assessment_Result__c> results = new Map<String, Assessment_Result__c>();
        Set<Id> ids = new Set<Id>();
        for (Contact p : people.values()) ids.add(p.Id);
        for (Assessment_Result__c a : [SELECT Id, Contact__c, Assessment_Wave__c, Administration_Date__c FROM Assessment_Result__c WHERE Contact__c IN :ids])
            results.put(a.Contact__c + a.Assessment_Wave__c, a);
        List<Wave_Schedule__c> out = new List<Wave_Schedule__c>();
        Integer i = -1;
        for (Contact p : people.values()) {
            i++;
            if (WCF_SampleKit.leftClass(c, i)) continue;
            for (Integer w = 0; w < WAVES.size(); w++) {
                Date dated = due(c, w);
                if (openNow(c, i, w)) dated = WCF_SampleKit.TODAY.addDays(-3);
                // Later check-ins are listed only for the two newest finished classes: those people have no email address, so none is sent.
                if (dated > WCF_SampleKit.TODAY && c < 6) continue;
                Wave_Schedule__c x = new Wave_Schedule__c(Participant__c = p.Id, Wave__c = WAVES[w], Due_Date__c = dated, Series_Anchor__c = WCF_SampleKit.classEnd(c), Source_Cohort__c = co.Id);
                Assessment_Result__c a = results.get(p.Id + WAVES[w]);
                if (dated <= WCF_SampleKit.TODAY) { x.Invited_On__c = WCF_SampleKit.at(dated, 13, 0); x.Reminder_Count__c = 0; }
                if (a != null) { x.Status__c = 'Completed'; x.Result__c = a.Id; if (a.Administration_Date__c > dated.addDays(2)) x.Reminder_Count__c = 1; }
                else if (dated > WCF_SampleKit.TODAY) x.Status__c = 'Scheduled';
                else if (dated.addDays(8) > WCF_SampleKit.TODAY) x.Status__c = Math.mod(i, 2) == 0 ? 'Invited' : 'Reminded';
                else { x.Status__c = 'Lapsed'; x.Lapsed_On__c = dated.addDays(8); x.Reminder_Count__c = 2; }
                if (x.Status__c == 'Reminded') { x.Reminder_Count__c = 1; x.Last_Reminded_On__c = WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(-1), 13, 0); }
                out.add(x);
            }
        }
        WCF_SampleKit.ins(out);
    }

    // =========================== nights, ratings and weekly checks ===========================

    /** Parts 1 to 8: who came to each night, with make-ups for those who missed one. */
    public static void attendance(Integer c) {
        Cohort__c co = WCF_SampleKit.cohort(c);
        if ([SELECT COUNT() FROM Attendance__c WHERE Enrollment__r.Cohort__c = :co.Id] > 0) return;
        List<Attendance__c> out = new List<Attendance__c>();
        Integer i = -1;
        for (Program_Enrollment__c e : [SELECT Id, Contact__r.Department FROM Program_Enrollment__c WHERE Cohort__c = :co.Id ORDER BY Contact__r.Department]) {
            i++;
            Integer lastNight = WCF_SampleKit.leftClass(c, i) ? 2 : 7;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('nights' + c + '-' + i);
            for (Integer w = 1; w <= lastNight; w++) {
                Date d = WCF_SampleKit.session(c, w);
                Boolean here = r.chance(0.89);
                Integer late = r.upTo(12), mins = r.between(68, 90), done = r.between(1, 6);
                Boolean madeUp = r.chance(0.7), slow = r.chance(0.5);
                if (d >= WCF_SampleKit.TODAY) continue;
                Attendance__c a = new Attendance__c(Enrollment__c = e.Id, Session_Date__c = d, Week__c = WCF_SampleKit.weekLabel(w), Present__c = here, Source__c = 'Zoom');
                if (here) {
                    a.Joined_At__c = WCF_SampleKit.at(d, 19, late);
                    a.Minutes_Attended__c = Math.min(mins, 90 - late);
                    a.Left_At__c = a.Joined_At__c.addMinutes(a.Minutes_Attended__c.intValue());
                } else {
                    a.Source__c = 'Roll-call';
                    a.Makeup_Required__c = true;
                    a.Makeup_Due__c = WCF_SampleKit.at(d.addDays(9), 19, 0);
                    if (d.addDays(2) <= WCF_SampleKit.TODAY && lastNight == 7) a.Makeup_Link_Sent__c = WCF_SampleKit.at(d.addDays(1), 10, 0);
                    if (lastNight == 7 && madeUp && d.addDays(done + 1) < WCF_SampleKit.TODAY) {
                        a.Makeup_Completed__c = WCF_SampleKit.at(d.addDays(done + 1), 20, 15);
                        a.Makeup_Watched_Pct__c = 100;
                        a.Makeup_Outcome__c = 'Completed';
                    } else if (a.Makeup_Link_Sent__c != null && slow) a.Makeup_Watched_Pct__c = 35;
                    if (a.Makeup_Completed__c == null && !WCF_SampleKit.running(c)) a.Makeup_Outcome__c = 'Kept in class by staff';
                }
                out.add(a);
            }
        }
        WCF_SampleKit.ins(out);
    }

    /** Recordings for the two newest classes; one is waiting for staff to approve it. */
    public static void makeups() {
        List<Makeup_Video__c> out = new List<Makeup_Video__c>();
        for (Integer c = 7; c <= 8; c++) {
            Cohort__c co = WCF_SampleKit.cohort(c);
            if ([SELECT COUNT() FROM Makeup_Video__c WHERE Cohort__c = :co.Id] > 0) continue;
            for (Integer w = 1; w <= 7; w++) {
                Date d = WCF_SampleKit.session(c, w);
                if (d >= WCF_SampleKit.TODAY) continue;
                Boolean waiting = c == 8 && d.addDays(7) >= WCF_SampleKit.TODAY;
                out.add(new Makeup_Video__c(Cohort__c = co.Id, Week__c = w, Session_Date__c = d, Name = 'Sample recording, week ' + w, Duration_Seconds__c = 5100, Video_Url__c = 'https://example.com/sample-recording-week-' + w,
                    Approved__c = !waiting, Approved_At__c = waiting ? null : WCF_SampleKit.at(d.addDays(1), 9, 30), Links_Sent__c = waiting ? null : WCF_SampleKit.at(d.addDays(1), 10, 0),
                    Due__c = WCF_SampleKit.at(d.addDays(9), 19, 0)));
            }
        }
        WCF_SampleKit.ins(out);
    }

    /** Parts 4 to 8: ratings given without a name after each night. */
    public static void ratings(Integer c) {
        Cohort__c co = WCF_SampleKit.cohort(c);
        if ([SELECT COUNT() FROM Session_Feedback__c WHERE Cohort__c = :co.Id] > 0) return;
        List<Session_Feedback__c> out = new List<Session_Feedback__c>();
        for (Integer w = 1; w <= 7; w++) {
            Date d = WCF_SampleKit.session(c, w);
            if (d >= WCF_SampleKit.TODAY) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('rate' + c + '-' + w);
            Integer n = r.between(6, 10);
            for (Integer i = 0; i < n; i++) out.add(new Session_Feedback__c(Cohort__c = co.Id, Week__c = WCF_SampleKit.weekLabel(w), Submission_Date__c = WCF_SampleKit.past(WCF_SampleKit.at(d, 21, i)),
                Overall_Rating__c = r.chance(0.6) ? 5 : r.chance(0.7) ? 4 : 3, Usefulness_Rating__c = r.chance(0.55) ? 5 : r.chance(0.7) ? 4 : 3, Pace__c = r.chance(0.7) ? 3 : r.chance(0.5) ? 2 : 4));
        }
        WCF_SampleKit.ins(out);
    }

    /** Parts 5 to 8: the weekly checks each person finished, with the questions as this org asks them today. */
    public static void weeklyChecks(Integer c) {
        Cohort__c co = WCF_SampleKit.cohort(c);
        if ([SELECT COUNT() FROM WCF_Quiz_Attempt__c WHERE Enrollment__r.Cohort__c = :co.Id] > 0) return;
        List<Program_Enrollment__c> es = [SELECT Id, Contact__c, Status__c FROM Program_Enrollment__c WHERE Cohort__c = :co.Id AND Status__c != 'Withdrawn' ORDER BY Contact__r.Department];
        WCF_MemberKnowledge.Standing s = WCF_MemberKnowledge.load(es[0].Contact__c);
        List<WCF_Quiz_Attempt__c> out = new List<WCF_Quiz_Attempt__c>();
        List<Program_Enrollment__c> counts = new List<Program_Enrollment__c>();
        Map<Integer, String> asked = new Map<Integer, String>();
        for (Integer w : s.offered()) {
            List<Object> keep = new List<Object>();
            for (WCF_Quiz_Question__c q : s.questions.get(w)) keep.add(WCF_MemberKnowledge.full(q));
            asked.put(w, JSON.serialize(keep));
        }
        Integer i = 0;
        for (Program_Enrollment__c e : es) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('check' + c + '-' + i);
            Double knows = 0.68 + r.next() * 0.3;
            Integer done = 0;
            for (Integer w : s.offered()) {
                Date d = WCF_SampleKit.session(c, w);
                Boolean skipped = WCF_SampleKit.running(c) && r.chance(0.15), again = r.chance(0.2);
                if (d >= WCF_SampleKit.TODAY || skipped) continue;
                done++;
                for (Integer t = 0; t < (again ? 2 : 1); t++) {
                    Map<String, Object> answers = new Map<String, Object>();
                    for (WCF_Quiz_Question__c q : s.questions.get(w)) {
                        List<String> letters = WCF_Training.letters(q);
                        answers.put(String.valueOf(q.Number__c.intValue()), r.chance(t == 0 ? knows : 0.95) ? q.Answer__c : r.pick(letters));
                    }
                    WCF_Quiz_Attempt__c x = WCF_Training.mark(e.Contact__c, s.weeks.get(w), s.questions.get(w), answers);
                    x.Status__c = WCF_MemberKnowledge.DONE;
                    x.Points_Needed__c = 0;
                    x.Enrollment__c = e.Id;
                    x.Questions_Asked__c = asked.get(w);
                    x.Submitted_At__c = WCF_SampleKit.past(WCF_SampleKit.at(d.addDays(t), 20, 30 + i));
                    out.add(x);
                }
            }
            counts.add(new Program_Enrollment__c(Id = e.Id, Knowledge_Checks_Done__c = done));
            i++;
        }
        WCF_SampleKit.ins(out);
        WCF_SampleKit.upd(counts);
    }

    // =========================== staff follow-ups ===========================

    /** Parts 1 to 6: the first call after each interest form, over two years. */
    public static void interestCalls(Integer part) {
        List<WCF_Outreach__c> out = new List<WCF_Outreach__c>();
        List<Contact> people = WCF_SampleKit.who('P-').values();
        for (Integer c = 1; c <= 8; c++) people.addAll(WCF_SampleKit.who('R' + c + '-').values());
        Set<Id> there = new Set<Id>();
        for (WCF_Outreach__c o : [SELECT Contact__c FROM WCF_Outreach__c WHERE Contact__c IN :people AND Reason__c = 'New Interest']) there.add(o.Contact__c);
        for (Contact p : people) {
            if (there.contains(p.Id)) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('call' + p.Department);
            Integer age = p.Interest_Date__c.daysBetween(WCF_SampleKit.TODAY);
            // Follow-up got faster over time.
            Integer hours = age > 500 ? r.between(20, 190) : age > 250 ? r.between(6, 110) : r.between(2, 60);
            Boolean waiting = age < 16 && r.chance(0.7);
            String status = waiting ? 'Pending Outreach' : p.Interest_Status__c == 'Unresponsive' && r.chance(0.6) ? 'Unable to Reach' : r.chance(0.85) ? 'Follow-up Complete' : 'Contacted';
            WCF_Outreach__c o = WCF_SampleKit.followUp('New Interest', status, WCF_SampleKit.at(p.Interest_Date__c, 10, r.upTo(59)), hours, 'Filled in the interest form.');
            o.Contact__c = p.Id;
            out.add(o);
            // The app reads these 50 at a time by the second they were saved, so no second may hold more than that.
            if (out.size() == 40) break;
        }
        WCF_SampleKit.ins(out);
    }

    /**
     * High-risk, call-me and check-in follow-ups. They start as Contacted so the safety chat gets no notice about made-up
     * people; openUrgent puts some back to waiting once the chat's look-back has passed.
     */
    public static void urgent() {
        if ([SELECT COUNT() FROM WCF_Outreach__c WHERE Contact__r.Department LIKE 'WCF sample data R%' AND Reason__c = 'Call Request'] > 0) return;
        List<WCF_Outreach__c> out = new List<WCF_Outreach__c>();
        List<Assessment_Result__c> high = [SELECT Id, Contact__c, Administration_Date__c FROM Assessment_Result__c
            WHERE Contact__r.Department LIKE 'WCF sample data %' AND PCL5_Total__c >= 45 ORDER BY Administration_Date__c DESC LIMIT 14];
        Set<Id> once = new Set<Id>();
        Integer n = 0;
        for (Assessment_Result__c a : high) {
            if (!once.add(a.Contact__c)) continue;
            WCF_Outreach__c o = WCF_SampleKit.followUp('High-Risk Result', n < 5 ? 'Contacted' : 'Follow-up Complete', WCF_SampleKit.at(n < 5 ? WCF_SampleKit.TODAY.addDays(-1 - n) : a.Administration_Date__c, 11, 5), 3 + n * 4, 'Made-up result for sample data.');
            o.Contact__c = a.Contact__c;
            o.Assessment_Result__c = a.Id;
            out.add(o);
            n++;
        }
        List<Contact> cs = WCF_SampleKit.who('R7-').values();
        cs.addAll(WCF_SampleKit.who('R8-').values());
        for (Integer i = 0; i < 9; i++) {
            WCF_Outreach__c o = WCF_SampleKit.followUp('Call Request', i < 3 ? 'Contacted' : 'Follow-up Complete', WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(i < 3 ? -1 : -6 * i), 15, 10 + i), 1 + i * 3, 'Asked for a call from the app.');
            o.Contact__c = cs[i * 2].Id;
            out.add(o);
        }
        for (Integer i = 0; i < 6; i++) {
            WCF_Outreach__c o = WCF_SampleKit.followUp('Check-in Follow-up', i < 3 ? 'Pending Outreach' : 'Follow-up Complete', WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(-2 - 5 * i), 14, 20 + i), 20, 'Missed a check-in.');
            o.Contact__c = cs[i].Id;
            out.add(o);
        }
        WCF_SampleKit.ins(out);
    }

    /** Run at least 20 minutes after urgent(): some of those follow-ups are waiting again. */
    public static void openUrgent() {
        List<WCF_Outreach__c> out = new List<WCF_Outreach__c>();
        DateTime old = System.now().addMinutes(-20);
        for (WCF_Outreach__c o : [SELECT Id FROM WCF_Outreach__c WHERE Contact__r.Department LIKE 'WCF sample data %' AND Reason__c IN ('High-Risk Result', 'Call Request')
                AND Status__c = 'Contacted' AND Opened_On__c >= :System.now().addDays(-4) AND CreatedDate < :old ORDER BY Opened_On__c DESC LIMIT 6])
            out.add(new WCF_Outreach__c(Id = o.Id, Status__c = 'Pending Outreach', Log__c = null, Last_Update_On__c = null, Last_Update_By__c = null));
        WCF_SampleKit.upd(out);
    }
}
