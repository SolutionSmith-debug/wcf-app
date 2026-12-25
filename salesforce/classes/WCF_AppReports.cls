/**
 * WCF_AppReports: the Summaries pages of the WCF web app, called through WCF_AppApi AS THE SIGNED-IN STAFF USER.
 * Same content and order as the daily and weekly staff emails (WCF_ProgramReport, WCF_ServiceDogReport with
 * WCF_DogFollowUpReport, and WCF_Inquiry), so staff can work from the app instead of an inbox.
 *
 * "with sharing" + USER_MODE queries. The email classes run without sharing, so only their constants and pure
 * helpers are used here, never their data. Each list is read on its own; one the user can't read comes back as
 * { "available": false } and the rest of the page still loads.
 *
 * Never returned: assessment scores, answers, outreach notes, concern-flag wording (a count only), dog check-in
 * scores or flag wording (a yes/no only), and the reason written on a program removal.
 */
public with sharing class WCF_AppReports {
    public static final Set<String> PROGRAMS = new Set<String>{ 'resiliency', 'service-dog', 'community' };
    public static final Integer MAX_ROWS = 300;
    public static final Integer HISTORY_DAYS = 30;       // "earlier outreach" list, as in WCF_OutreachDigest
    public static final Integer PAST_COHORTS = 6;        // as in WCF_ProgramReport
    public static final Integer REMINDERS_DONE_DAYS = 10; // intake reminders stop by then, as in WCF_ProgramReport
    static final String TZ = 'America/New_York';
    static final Set<String> NOT_RESILIENCY = new Set<String>{ WCF_Outreach.REASON_SERVICE_DOG, WCF_Inquiry.REASON_INQUIRY,
        WCF_Inquiry.REASON_PARTNER, WCF_Inquiry.REASON_VOLUNTEER };
    static final String OUT_FIELDS = 'SELECT Id, Name, Reason__c, Status__c, Opened_On__c, Last_Update_On__c, Last_Update_By__c, '
        + 'Follow_Up_On__c, Assigned_To__r.Name, Contact__c, Contact__r.Name, Contact__r.Email, Contact__r.MobilePhone, '
        + 'Contact__r.Phone, Contact__r.HomePhone, ' + WCF_OutreachRetry.FIELDS;
    static final String COMMUNITY_FIELDS = ', Details__c, Lead__c, Lead__r.Name, Lead__r.Email, Lead__r.MobilePhone, Lead__r.Phone';

    /** days: 1 = since yesterday, 7 = the last 7 days. Both start at midnight Eastern. */
    public static Map<String, Object> summary(String program, Integer days) {
        Date today = WCF_AppApi.todayEt();
        DateTime since = midnightEt(today.addDays(-days));
        Map<String, Object> out = new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'program' => program, 'days' => days, 'since' => ymd(today.addDays(-days))
        };
        if (program == 'resiliency') resiliency(out, today, since);
        else if (program == 'service-dog') serviceDog(out, today, since);
        else community(out, today, since, days);
        formProblems(out, since);
        return out;
    }

    // ── Resiliency (WCF_ProgramReport) ───────────────────────────────────────

    static void resiliency(Map<String, Object> out, Date today, DateTime since) {
        Date sinceDay = dayEt(since);

        // Cohorts, rosters, check-ins: the same read as the Resiliency page, cut down to what the summary shows.
        Map<String, Object> page = WCF_AppViews.resiliency();
        Boolean cohortsOk = page.get('available') == true;
        List<Object> current = new List<Object>(), past = new List<Object>(), undated = new List<Object>(), checkins = new List<Object>();
        Map<String, String> cohortOf = new Map<String, String>();
        if (cohortsOk) {
            for (Object x : (List<Object>) page.get('cohorts')) {
                Map<String, Object> c = (Map<String, Object>) x;
                for (Object p : (List<Object>) c.get('people')) {   // newest class first: someone in two is under the latest, as on the Resiliency page
                    String pid = (String) ((Map<String, Object>) p).get('personId');
                    if (!cohortOf.containsKey(pid)) cohortOf.put(pid, (String) c.get('name'));
                }
                Boolean finished = c.get('finished') == true;
                if (finished && past.size() >= PAST_COHORTS) continue;
                Map<String, Object> m = new Map<String, Object>{
                    'id' => c.get('id'), 'name' => c.get('name'), 'status' => c.get('status'), 'type' => c.get('type'),
                    'start' => c.get('start'), 'end' => c.get('end'), 'capacity' => c.get('capacity'), 'finished' => finished,
                    'enrolled' => c.get('enrolled'), 'lapsed' => c.get('lapsed'), 'closedRisk' => c.get('closedRisk'),
                    'openRisk' => ((List<Object>) c.get('risk')).size(), 'checkins' => ((List<Object>) c.get('checkins')).size()
                };
                if (finished) past.add(m);
                else if (c.get('start') == null) undated.add(m);
                else if (current.isEmpty()) current.add(m);
                else current.add(0, m);                   // read newest first, shown soonest first
                for (Object k : (List<Object>) c.get('checkins')) {
                    Map<String, Object> ck = (Map<String, Object>) k;
                    ck.put('cohort', c.get('name'));
                    checkins.add(ck);
                }
            }
            current.addAll(undated);
        }
        out.put('current', cohortsOk ? block(current) : unavailable());
        out.put('past', cohortsOk ? block(past) : unavailable());
        out.put('checkins', cohortsOk && page.get('checkins') == true ? block(checkins) : unavailable());

        try {
            if (!WCF_AppSafety.canSeeFlags()) throw new WCF_AppSafety.NotAllowedException();   // responders only (WCF_AppSafety)
            String risk = WCF_Outreach.REASON_RISK;
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(OUT_FIELDS + ' FROM WCF_Outreach__c WHERE Reason__c = :risk AND '
                    + WCF_Outreach.OPEN_WHERE + ' ORDER BY Opened_On__c LIMIT :MAX_ROWS', AccessLevel.USER_MODE)) {
                if (WCF_AppSafety.isOwn(o.Contact__c)) continue;
                Map<String, Object> r = outRow(o, today);
                r.put('label', cohortOf.get(o.Contact__c));
                rows.add(r);
            }
            out.put('risk', block(rows));
        } catch (Exception e) { out.put('risk', unavailable()); }

        try {
            String interest = WCF_Outreach.REASON_INTEREST, pending = WCF_Outreach.PENDING;
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(OUT_FIELDS + ', Contact__r.Interest_Status__c FROM WCF_Outreach__c '
                    + 'WHERE Reason__c = :interest AND Status__c = :pending ORDER BY Opened_On__c LIMIT :MAX_ROWS', AccessLevel.USER_MODE)) {
                Map<String, Object> r = outRow(o, today);
                r.put('label', o.Contact__r == null ? null : o.Contact__r.Interest_Status__c);
                rows.add(r);
            }
            out.put('notContacted', block(rows));
        } catch (Exception e) { out.put('notContacted', unavailable()); }

        List<Contact> fresh, invited, awaiting;
        List<Assessment_Result__c> intakes;
        Set<Id> dup = new Set<Id>();
        Set<String> notLooking = WCF_AppViews.NOT_LOOKING;
        try {
            fresh = [SELECT Id, Name, Email, MobilePhone, Phone, HomePhone, Interest_Status__c, Interest_Date__c FROM Contact
                WHERE Interest_Date__c >= :sinceDay AND Interest_Status__c != null
                AND Interest_Status__c NOT IN :notLooking
                WITH USER_MODE ORDER BY Interest_Date__c DESC LIMIT :MAX_ROWS];
        } catch (Exception e) { fresh = null; }
        try {
            intakes = [SELECT Contact__c, Contact__r.Name, Contact__r.Email, Contact__r.MobilePhone, Contact__r.Phone,
                    Contact__r.HomePhone, Contact__r.Interest_Status__c, CreatedDate FROM Assessment_Result__c
                WHERE Assessment_Wave__c = 'Baseline' AND CreatedDate >= :since AND Contact__c != null
                AND Contact__r.Interest_Status__c NOT IN :notLooking
                WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :MAX_ROWS];
        } catch (Exception e) { intakes = null; }
        try {
            invited = [SELECT Id, Name, FirstName, LastName, Email, MobilePhone, Phone, HomePhone, Interest_Status__c, Interest_Date__c
                FROM Contact WHERE Interest_Status__c = 'Intake Invited' WITH USER_MODE ORDER BY Interest_Date__c LIMIT :MAX_ROWS];
        } catch (Exception e) { invited = null; }
        if (invited != null) {
            try { dup = WCF_AppViews.possibleDuplicates(invited); }
            catch (Exception e) { dup = new Set<Id>(); }    // can't read intake results: no duplicate hint
        }
        try {
            awaiting = [SELECT Id, Name, Email, MobilePhone, Phone, HomePhone, Interest_Status__c, Interest_Date__c FROM Contact
                WHERE Interest_Status__c = 'Awaiting Cohort' WITH USER_MODE ORDER BY Interest_Date__c LIMIT :MAX_ROWS];
        } catch (Exception e) { awaiting = null; }

        Set<Id> who = new Set<Id>();
        for (List<Contact> l : new List<List<Contact>>{ fresh, invited, awaiting }) if (l != null) for (Contact c : l) who.add(c.Id);
        Map<Id, WCF_Outreach__c> last = lastOutreach(who, NOT_RESILIENCY, false);

        out.put('newInterest', people(fresh, last, today, null));
        out.put('awaiting', people(awaiting, last, today, null));
        out.put('invited', people(invited, last, today, dup));
        if (intakes == null) out.put('newIntake', unavailable());
        else {
            List<Object> rows = new List<Object>();
            for (Assessment_Result__c a : intakes) {
                Map<String, Object> r = personRow(a.Contact__c, a.Contact__r, dayEt(a.CreatedDate), today);
                r.put('label', a.Contact__r.Interest_Status__c);
                rows.add(r);
            }
            out.put('newIntake', block(rows));
        }

        try {
            List<Object> rows = new List<Object>();
            for (WCF_Program_Removal__c x : [SELECT Id, Contact__c, Contact__r.Name, Outcome__c, Removed_On__c, Removed_By__r.Name,
                    Reinstated_On__c, Reinstated_By__r.Name FROM WCF_Program_Removal__c
                    WHERE Program__c = 'Resiliency Program' AND (Removed_On__c >= :since OR Reinstated_On__c >= :since)
                    WITH USER_MODE ORDER BY Removed_On__c DESC LIMIT 100]) {
                Boolean back = x.Reinstated_On__c != null && x.Reinstated_On__c >= since;
                rows.add(new Map<String, Object>{
                    'id' => x.Id, 'personId' => x.Contact__c, 'name' => nameOr(x.Contact__r == null ? null : x.Contact__r.Name),
                    'change' => back ? 'Reinstated' : (String.isBlank(x.Outcome__c) ? 'Removed' : x.Outcome__c),
                    'on' => ymd(dayEt(back ? x.Reinstated_On__c : x.Removed_On__c)),
                    'by' => back ? (x.Reinstated_By__r == null ? null : x.Reinstated_By__r.Name)
                        : (x.Removed_By__r == null ? null : x.Removed_By__r.Name)
                });
            }
            out.put('changes', block(rows));
        } catch (Exception e) { out.put('changes', unavailable()); }

        try {
            out.put('newlyLapsed', [SELECT COUNT() FROM Wave_Schedule__c WHERE Status__c = 'Lapsed' AND Lapsed_On__c >= :sinceDay WITH USER_MODE]);
        } catch (Exception e) { out.put('newlyLapsed', null); }

        history(out, NOT_RESILIENCY, false, '', since, today);
    }

    // ── Service dog (WCF_ServiceDogReport + WCF_DogFollowUpReport) ───────────

    static void serviceDog(Map<String, Object> out, Date today, DateTime since) {
        Set<String> reasons = new Set<String>{ WCF_Outreach.REASON_SERVICE_DOG };
        String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
        List<WCF_Program__c> apps;
        try {
            apps = [SELECT Id, Name, CreatedDate, Contact__c, Contact__r.Name, Service_Dog_Stage__c, Signature_Date__c,
                    Application_Submitted_Date__c, Application_Fee_Paid__c, Fee_Waived__c
                FROM WCF_Program__c WHERE Program_Type__c INCLUDES (:dogType) WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 1000];
        } catch (Exception e) { apps = null; }

        if (apps == null) {
            out.put('newApps', unavailable());
            out.put('open', unavailable());
            out.put('stages', new List<Object>());
        } else {
            Set<Id> who = new Set<Id>(), appIds = new Set<Id>();
            for (WCF_Program__c p : apps) { appIds.add(p.Id); if (p.Contact__c != null) who.add(p.Contact__c); }
            Map<Id, WCF_Outreach__c> last = lastOutreach(who, reasons, true);
            Map<Id, Integer> flags = flagCounts(appIds);
            Map<Id, WCF_TrackChecklist.Res> res;
            try { res = WCF_TrackChecklist.resiliency(who); } catch (Exception e) { res = null; }

            Map<String, Integer> byStage = new Map<String, Integer>();
            List<Object> fresh = new List<Object>(), open = new List<Object>();
            for (WCF_Program__c p : apps) {
                String st = String.isBlank(p.Service_Dog_Stage__c) ? '(no stage)' : p.Service_Dog_Stage__c;
                byStage.put(st, (byStage.containsKey(st) ? byStage.get(st) : 0) + 1);
                DateTime sub = WCF_ServiceDogReport.submitted(p);
                Boolean isNew = sub != null && sub >= since && st != 'Registration Started';
                Boolean isOpen = !WCF_ServiceDogReport.CLOSED_STAGES.contains(st);
                if (!isNew && !isOpen) continue;
                WCF_TrackChecklist.Res r = res == null ? null : res.get(p.Contact__c);
                Map<String, Object> m = new Map<String, Object>{
                    'id' => p.Id, 'ref' => p.Name, 'personId' => p.Contact__c,
                    'name' => nameOr(p.Contact__r == null ? null : p.Contact__r.Name), 'stage' => st,
                    'submittedOn' => sub == null ? null : ymd(dayEt(sub)),
                    'days' => sub == null ? null : (Object) dayEt(sub).daysBetween(today),
                    'fee' => p.Fee_Waived__c == true ? 'Waived' : (p.Application_Fee_Paid__c != null && p.Application_Fee_Paid__c > 0 ? 'Paid' : 'Not recorded'),
                    'flags' => flags == null ? null : (Object) (flags.containsKey(p.Id) ? flags.get(p.Id) : 0),
                    'resiliency' => res == null ? null : (r == null ? WCF_TrackChecklist.RES_NONE : r.state()),
                    'resiliencyDone' => res == null ? null : (Object) (r != null && r.completed()),
                    'cohort' => r == null ? null : r.cohort
                };
                m.putAll(lastLine(last == null ? null : last.get(p.Contact__c)));
                if (isNew) fresh.add(m);
                if (isOpen) open.add(m);
            }
            out.put('newApps', block(fresh));
            out.put('open', block(open));
            List<Object> stages = new List<Object>();
            Set<String> listed = new Set<String>(WCF_ServiceDogReport.STAGE_ORDER);
            List<String> order = new List<String>(WCF_ServiceDogReport.STAGE_ORDER);
            for (String s : byStage.keySet()) if (!listed.contains(s)) order.add(s);
            for (String s : order) stages.add(new Map<String, Object>{
                'stage' => s, 'count' => byStage.containsKey(s) ? byStage.get(s) : 0, 'closed' => WCF_ServiceDogReport.CLOSED_STAGES.contains(s) });
            out.put('stages', stages);
        }

        try {
            String reason = WCF_Outreach.REASON_SERVICE_DOG, pending = WCF_Outreach.PENDING;
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(OUT_FIELDS + ' FROM WCF_Outreach__c WHERE Reason__c = :reason AND Status__c = :pending '
                    + 'ORDER BY Opened_On__c LIMIT :MAX_ROWS', AccessLevel.USER_MODE)) rows.add(outRow(o, today));
            out.put('waiting', block(rows));
        } catch (Exception e) { out.put('waiting', unavailable()); }

        dogCheckins(out, today, since);
        history(out, reasons, true, '', since, today);
    }

    /** How many concern flags each application carries. Null when the user can't read the field. Never the wording. */
    static Map<Id, Integer> flagCounts(Set<Id> appIds) {
        try {
            Map<Id, Integer> n = new Map<Id, Integer>();
            for (WCF_Program__c p : [SELECT Id, Concern_Flags__c FROM WCF_Program__c WHERE Id IN :appIds WITH USER_MODE])
                n.put(p.Id, String.isBlank(p.Concern_Flags__c) ? 0 : p.Concern_Flags__c.split(';').size());
            return n;
        } catch (Exception e) { return null; }
    }

    static void dogCheckins(Map<String, Object> out, Date today, DateTime since) {
        try {
            List<Object> rows = new List<Object>();
            for (Dog_Behavior_Assessment__c r : [SELECT Id, Dog__r.Name, Handler__c, Handler__r.Name, Check_In__c, Completed_On__c,
                    Serious_Aggression__c FROM Dog_Behavior_Assessment__c WHERE Dog__c != null AND Completed_On__c >= :since
                    WITH USER_MODE ORDER BY Completed_On__c DESC LIMIT :MAX_ROWS])
                rows.add(new Map<String, Object>{
                    'id' => r.Id, 'dog' => r.Dog__r == null ? null : r.Dog__r.Name, 'personId' => r.Handler__c,
                    'name' => nameOr(r.Handler__r == null ? null : r.Handler__r.Name), 'checkIn' => r.Check_In__c,
                    'on' => ymd(dayEt(r.Completed_On__c)), 'flagged' => r.Serious_Aggression__c == true
                });
            out.put('dogDone', block(rows));
        } catch (Exception e) { out.put('dogDone', unavailable()); }

        try {
            Date horizon = today.addDays(WCF_DogFollowUpReport.UPCOMING_DAYS);
            Date floor = today.addDays(-WCF_DogFollowUpReport.OVERDUE_LIST_DAYS);
            Map<String, List<Object>> g = new Map<String, List<Object>>{
                'dogWaiting' => new List<Object>(), 'dogOverdue' => new List<Object>(),
                'dogNotSent' => new List<Object>(), 'dogUpcoming' => new List<Object>()
            };
            for (Dog_Follow_Up__c f : [SELECT Id, Check_In__c, Due_Date__c, Status__c, Invited_On__c, Reminder_Count__c, Overdue_On__c,
                    Dog__r.Name, Handler__c, Handler__r.Name, Handler__r.Email, Handler__r.MobilePhone, Handler__r.Phone, Handler__r.HomePhone
                    FROM Dog_Follow_Up__c WHERE Status__c IN ('Scheduled', 'Invited', 'Reminded', 'Overdue') AND Due_Date__c <= :horizon
                    WITH USER_MODE ORDER BY Due_Date__c LIMIT 1000]) {
                String k;
                Date onDate = f.Due_Date__c;
                if (f.Status__c == 'Overdue') {
                    if (f.Overdue_On__c != null && f.Overdue_On__c < floor) continue;
                    k = 'dogOverdue';
                    onDate = f.Overdue_On__c;
                } else if (f.Status__c != 'Scheduled') {
                    k = 'dogWaiting';
                    onDate = f.Invited_On__c;
                } else k = f.Due_Date__c < today ? 'dogNotSent' : 'dogUpcoming';
                if (g.get(k).size() >= MAX_ROWS) continue;
                Map<String, Object> r = new Map<String, Object>{
                    'id' => f.Id, 'dog' => f.Dog__r == null ? null : f.Dog__r.Name, 'personId' => f.Handler__c,
                    'name' => nameOr(f.Handler__r == null ? null : f.Handler__r.Name), 'phone' => phone(f.Handler__r),
                    'email' => f.Handler__r == null ? null : f.Handler__r.Email, 'checkIn' => f.Check_In__c, 'on' => ymd(onDate),
                    'reminders' => f.Reminder_Count__c == null ? 0 : f.Reminder_Count__c.intValue()
                };
                g.get(k).add(r);
            }
            for (String k : g.keySet()) out.put(k, block(g.get(k)));
        } catch (Exception e) {
            for (String k : new List<String>{ 'dogWaiting', 'dogOverdue', 'dogNotSent', 'dogUpcoming' }) out.put(k, unavailable());
        }
        out.put('dogReminderMax', WCF_DogFollowUp.REMINDER_DAYS);
    }

    // ── Community relations (WCF_Inquiry + WCF_EventSignups + WCF_VolunteerSkills) ──

    static void community(Map<String, Object> out, Date today, DateTime since, Integer days) {
        Set<String> reasons = WCF_Inquiry.REASONS;
        String pending = WCF_Outreach.PENDING;
        String q = OUT_FIELDS + COMMUNITY_FIELDS + ' FROM WCF_Outreach__c WHERE Reason__c IN :reasons AND ';
        try {
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(q + 'Status__c = :pending ORDER BY Opened_On__c LIMIT :MAX_ROWS', AccessLevel.USER_MODE))
                rows.add(communityRow(o, today, true));
            out.put('waiting', block(rows));
        } catch (Exception e) { out.put('waiting', unavailable()); }
        try {
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(q + 'Opened_On__c >= :since ORDER BY Opened_On__c DESC LIMIT :MAX_ROWS', AccessLevel.USER_MODE))
                rows.add(communityRow(o, today, false));
            out.put('received', block(rows));
        } catch (Exception e) { out.put('received', unavailable()); }

        events(out, today, since);
        out.put('skills', days >= 7 ? skills() : null);     // weekly only, as in the email
        history(out, reasons, true, COMMUNITY_FIELDS, since, today);
    }

    static void events(Map<String, Object> out, Date today, DateTime since) {
        try {
            Id rt = WCF_EventSignups.rtId();
            if (rt == null) { out.put('signups', unavailable()); out.put('events', unavailable()); return; }
            Set<Id> withNew = new Set<Id>();
            List<CampaignMember> signed = [SELECT Id, Status, CreatedDate, CampaignId, Campaign.Name, Name, Email, Phone, MobilePhone, ContactId
                    FROM CampaignMember WHERE Campaign.RecordTypeId = :rt AND CreatedDate >= :since AND Status NOT IN :WCF_AppEvents.INVITED
                    WITH USER_MODE ORDER BY Campaign.StartDate, CreatedDate LIMIT :MAX_ROWS];
            for (CampaignMember m : signed) withNew.add(m.CampaignId);
            List<Campaign> evs = [SELECT Id, Name, StartDate, EndDate FROM Campaign WHERE RecordTypeId = :rt
                AND ((IsActive = true AND (StartDate = null OR StartDate >= :today OR EndDate >= :today)) OR Id IN :withNew)
                WITH USER_MODE ORDER BY StartDate NULLS LAST, Name LIMIT 50];
            Set<Id> ids = new Map<Id, Campaign>(evs).keySet();
            // An event marked Private, such as an invite-only one, is left out whole, as on a person's timeline: the event, who signed up and its numbers.
            Set<Id> asked = new Set<Id>(withNew);
            asked.addAll(ids);
            Set<Id> hidden = WCF_PersonActivity.privateAmong(asked);
            List<Object> rows = new List<Object>();
            for (CampaignMember m : signed) {
                if (hidden.contains(m.CampaignId)) continue;
                rows.add(new Map<String, Object>{
                    'id' => m.Id, 'event' => m.Campaign.Name, 'personId' => m.ContactId, 'name' => nameOr(m.Name),
                    'phone' => String.isNotBlank(m.MobilePhone) ? m.MobilePhone : m.Phone, 'email' => m.Email,
                    'status' => m.Status, 'on' => ymd(dayEt(m.CreatedDate))
                });
            }
            Map<Id, Integer> going = new Map<Id, Integer>(), total = new Map<Id, Integer>();
            for (AggregateResult ar : [SELECT CampaignId cid, Status st, COUNT(Id) n FROM CampaignMember
                    WHERE CampaignId IN :ids AND Status NOT IN :WCF_AppEvents.NOT_GOING WITH USER_MODE GROUP BY CampaignId, Status]) {
                Id cid = (Id) ar.get('cid');
                Integer n = (Integer) ar.get('n');
                total.put(cid, (total.containsKey(cid) ? total.get(cid) : 0) + n);
                if (WCF_EventSignups.GOING.contains((String) ar.get('st'))) going.put(cid, (going.containsKey(cid) ? going.get(cid) : 0) + n);
            }
            List<Object> evRows = new List<Object>();
            for (Campaign c : evs) {
                if (hidden.contains(c.Id)) continue;
                evRows.add(new Map<String, Object>{
                    'id' => c.Id, 'name' => c.Name, 'start' => ymd(c.StartDate), 'end' => ymd(c.EndDate),
                    'past' => c.StartDate != null && c.StartDate < today && (c.EndDate == null || c.EndDate < today),
                    'confirmed' => going.containsKey(c.Id) ? going.get(c.Id) : 0, 'total' => total.containsKey(c.Id) ? total.get(c.Id) : 0
                });
            }
            out.put('signups', block(rows));
            out.put('events', block(evRows));
        } catch (Exception e) {
            out.put('signups', unavailable());
            out.put('events', unavailable());
        }
    }

    /** Volunteers per skill group. Counts only, no names. */
    static Map<String, Object> skills() {
        try {
            Map<String, Integer> people = new Map<String, Integer>();
            Map<String, Map<String, Integer>> counts = new Map<String, Map<String, Integer>>();
            Integer total = 0;
            for (Contact c : [SELECT GW_Volunteers__Volunteer_Skills__c FROM Contact
                    WHERE GW_Volunteers__Volunteer_Skills__c != null WITH USER_MODE LIMIT 2000]) {
                total++;
                Set<String> seen = new Set<String>();
                for (String s : WCF_VolunteerSkills.skills(c.GW_Volunteers__Volunteer_Skills__c)) {
                    String g = WCF_VolunteerSkills.groupOf(s);
                    if (!counts.containsKey(g)) counts.put(g, new Map<String, Integer>());
                    counts.get(g).put(s, (counts.get(g).containsKey(s) ? counts.get(g).get(s) : 0) + 1);
                    if (seen.add(g)) people.put(g, (people.containsKey(g) ? people.get(g) : 0) + 1);
                }
            }
            List<Object> groups = new List<Object>();
            for (String g : WCF_VolunteerSkills.GROUPS) {
                if (!people.containsKey(g)) continue;
                List<String> names = new List<String>(counts.get(g).keySet());
                names.sort();
                List<Object> skillRows = new List<Object>();
                for (String s : names) skillRows.add(new Map<String, Object>{ 'skill' => s, 'count' => counts.get(g).get(s) });
                groups.add(new Map<String, Object>{ 'name' => g, 'people' => people.get(g), 'skills' => skillRows });
            }
            return new Map<String, Object>{ 'available' => true, 'total' => total, 'groups' => groups };
        } catch (Exception e) {
            return new Map<String, Object>{ 'available' => false, 'total' => 0, 'groups' => new List<Object>() };
        }
    }

    // ── shared lists ─────────────────────────────────────────────────────────

    /** "Outreach recorded" in the period, then everyone else from the last 30 days. No notes. */
    static void history(Map<String, Object> out, Set<String> reasons, Boolean include, String extra, DateTime since, Date today) {
        DateTime floor = midnightEt(today.addDays(-HISTORY_DAYS));
        String q = OUT_FIELDS + extra + ' FROM WCF_Outreach__c WHERE Reason__c ' + (include ? 'IN' : 'NOT IN') + ' :reasons AND ';
        // Couldn't be reached yet: their own list, whenever it was recorded, high-risk first (Seth, Dec 24 2026: "not fall off reporting entirely").
        try {
            List<Object> first = new List<Object>(), rest = new List<Object>();
            for (WCF_Outreach__c o : Database.query(q + WCF_OutreachRetry.GROUP_WHERE + ' ORDER BY Retry_Since__c LIMIT :MAX_ROWS', AccessLevel.USER_MODE)) {
                if (WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) continue;
                List<Object> to = o.Reason__c == WCF_Outreach.REASON_RISK ? first : rest;
                to.add(extra == '' ? outRow(o, today) : communityRow(o, today, false));
            }
            first.addAll(rest);
            out.put('unreached', block(first));
        } catch (Exception e) { out.put('unreached', unavailable()); }
        try {
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(q + 'Last_Update_On__c >= :since ORDER BY Last_Update_On__c DESC LIMIT :MAX_ROWS', AccessLevel.USER_MODE))
                if (!WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) rows.add(extra == '' ? outRow(o, today) : communityRow(o, today, false));
            out.put('updated', block(rows));
        } catch (Exception e) { out.put('updated', unavailable()); }
        try {
            List<Object> rows = new List<Object>();
            for (WCF_Outreach__c o : Database.query(q + 'Last_Update_On__c >= :floor AND Last_Update_On__c < :since '
                    + 'ORDER BY Last_Update_On__c DESC LIMIT :MAX_ROWS', AccessLevel.USER_MODE))
                if (!WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) rows.add(extra == '' ? outRow(o, today) : communityRow(o, today, false));
            out.put('earlier', block(rows));
        } catch (Exception e) { out.put('earlier', unavailable()); }
    }

    /** Form errors received in the period, and files saved without a person (a count). */
    static void formProblems(Map<String, Object> out, DateTime since) {
        try {
            String src = WCF_FormErrors.SRC_FA;
            List<Object> rows = new List<Object>();
            for (WCF_Form_Error__c f : [SELECT Id, Name, Received_On__c, Form__c, Status__c FROM WCF_Form_Error__c
                    WHERE Source__c = :src AND Received_On__c >= :since WITH USER_MODE ORDER BY Received_On__c DESC LIMIT 25])
                rows.add(new Map<String, Object>{ 'id' => f.Id, 'ref' => f.Name, 'receivedOn' => WCF_AppApi.iso(f.Received_On__c),
                    'form' => f.Form__c, 'status' => f.Status__c });
            out.put('formErrors', block(rows));
        } catch (Exception e) { out.put('formErrors', unavailable()); }
        try { out.put('orphanFiles', WCF_FormErrors.orphanFiles(since).size()); }
        catch (Exception e) { out.put('orphanFiles', null); }
    }

    /** Newest recorded outreach per person on these tracks. Null when the user can't read outreach. */
    static Map<Id, WCF_Outreach__c> lastOutreach(Set<Id> who, Set<String> reasons, Boolean include) {
        try {
            Map<Id, WCF_Outreach__c> m = new Map<Id, WCF_Outreach__c>();
            if (who.isEmpty()) return m;
            for (WCF_Outreach__c o : Database.query('SELECT Contact__c, Reason__c, Status__c, Last_Update_On__c, Last_Update_By__c FROM WCF_Outreach__c '
                    + 'WHERE Contact__c IN :who AND Reason__c ' + (include ? 'IN' : 'NOT IN') + ' :reasons '
                    + 'ORDER BY Last_Update_On__c ASC NULLS FIRST LIMIT 2000', AccessLevel.USER_MODE))
                if (!WCF_AppSafety.hidden(o.Reason__c, o.Contact__c)) m.put(o.Contact__c, o); // ascending, so the newest wins; never-updated ones only when there is nothing else
            return m;
        } catch (Exception e) { return null; }
    }

    static Map<String, Object> people(List<Contact> cs, Map<Id, WCF_Outreach__c> last, Date today, Set<Id> dup) {
        if (cs == null) return unavailable();
        List<Object> rows = new List<Object>();
        for (Contact c : cs) {
            Map<String, Object> r = personRow(c.Id, c, c.Interest_Date__c, today);
            r.put('label', c.Interest_Status__c);
            if (dup != null) {
                r.put('possibleDuplicate', dup.contains(c.Id));
                r.put('remindersDone', c.Interest_Date__c != null && c.Interest_Date__c.daysBetween(today) >= REMINDERS_DONE_DAYS);
            }
            r.putAll(lastLine(last == null ? null : last.get(c.Id)));
            rows.add(r);
        }
        return block(rows);
    }

    // ── rows ─────────────────────────────────────────────────────────────────

    static Map<String, Object> personRow(Id id, Contact c, Date onDate, Date today) {
        return new Map<String, Object>{
            'personId' => id, 'name' => nameOr(c == null ? null : c.Name), 'phone' => phone(c), 'email' => c == null ? null : c.Email,
            'on' => ymd(onDate), 'days' => onDate == null ? null : (Object) onDate.daysBetween(today)
        };
    }

    /** status, who and date of the last outreach. Never the note. */
    static Map<String, Object> lastLine(WCF_Outreach__c o) {
        return new Map<String, Object>{
            'outreachStatus' => o == null ? null : o.Status__c, 'outreachBy' => o == null ? null : o.Last_Update_By__c,
            'outreachOn' => o == null || o.Last_Update_On__c == null ? null : ymd(dayEt(o.Last_Update_On__c))
        };
    }

    static Map<String, Object> outRow(WCF_Outreach__c o, Date today) {
        Date opened = o.Opened_On__c == null ? null : dayEt(o.Opened_On__c);
        Map<String, Object> r = personRow(o.Contact__c, o.Contact__r, opened, today);
        r.putAll(lastLine(o));
        r.put('outreachId', o.Id);
        r.put('ref', o.Name);
        r.put('reason', o.Reason__c);
        r.put('owner', o.Assigned_To__r == null ? null : o.Assigned_To__r.Name);
        r.put('overdue', WCF_AppApi.overdue(o));
        r.put('open', o.Status__c == WCF_Outreach.PENDING || (o.Reason__c == WCF_Outreach.REASON_RISK && o.Status__c == WCF_Outreach.CONTACTED) || WCF_OutreachRetry.inGroup(o));
        r.put('trying', WCF_OutreachRetry.trying(o));
        return r;
    }

    /** Website and partner inquiries are Leads, volunteers are Contacts. withDetails = the sender's own message, to reply to. */
    static Map<String, Object> communityRow(WCF_Outreach__c o, Date today, Boolean withDetails) {
        Map<String, Object> r = outRow(o, today);
        if (o.Lead__r != null) {
            r.put('name', nameOr(o.Lead__r.Name));
            r.put('email', o.Lead__r.Email);
            r.put('phone', String.isNotBlank(o.Lead__r.MobilePhone) ? o.Lead__r.MobilePhone : o.Lead__r.Phone);
            r.put('leadId', o.Lead__c);
        }
        if (withDetails) r.put('details', o.Details__c == null ? null : o.Details__c.left(300));
        return r;
    }

    static String nameOr(String n) { return String.isBlank(n) ? 'Unknown person' : n; }
    static String phone(Contact c) {
        if (c == null) return null;
        return String.isNotBlank(c.MobilePhone) ? c.MobilePhone : (String.isNotBlank(c.Phone) ? c.Phone : c.HomePhone);
    }
    static Map<String, Object> block(List<Object> rows) {
        return new Map<String, Object>{ 'available' => true, 'count' => rows.size(), 'rows' => rows };
    }
    static Map<String, Object> unavailable() {
        return new Map<String, Object>{ 'available' => false, 'count' => 0, 'rows' => new List<Object>() };
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    /** The Eastern day of a moment, whatever the user's own time zone is. */
    public static Date dayEt(DateTime t) { return t == null ? null : Date.valueOf(t.format('yyyy-MM-dd', TZ)); }
    /** Midnight Eastern at the start of that day, whatever the user's own time zone is. */
    public static DateTime midnightEt(Date d) {
        DateTime g = DateTime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0));
        return g.addSeconds(-TimeZone.getTimeZone(TZ).getOffset(g) / 1000);
    }
}
