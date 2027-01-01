/**
 * WCF_OutreachVolunteers: what both sides of volunteer outreach share (Seth, Dec 31 2026: "high-level volunteers with their own account
 * where they can record outreach and task completion without Salesforce"). The volunteer records it through WCF_MemberOutreach, staff name
 * them, give them tasks and read it through WCF_AppOutreachVolunteers. Not a REST class.
 *
 * Staff can hand a volunteer a website, partner or volunteer inquiry (Seth, same day: "Also inquiries staff hand to them"). The volunteer
 * then sees that person's name, phone, email and message, only while the task is open, the follow-up is still WCF's open work and they are
 * still named. Never someone in a program, never someone marked do not contact, never another reason: staysWithStaff() decides, again each
 * time it is shown. What the volunteer records goes into the follow-up's history. The follow-up itself is only ever finished by staff.
 *
 * Everything hangs on WCF_Outreach_Volunteer__c, the one record with a Contact on it, so a record merge moves that and the rest comes
 * along. After a merge someone can have two of them: so tasks and records are always found by the person. Limits mirrored in the app's
 * src/lib/volunteer-outreach.ts.
 */
public without sharing class WCF_OutreachVolunteers {
    public static final Set<String> HOW = new Set<String>{ 'person', 'call', 'message', 'event', 'dropoff', 'other' };
    public static final Set<String> KINDS = new Set<String>{ 'business', 'veterans', 'responders', 'community', 'public', 'person' };
    public static final Set<String> RESULTS = new Set<String>{ 'interested', 'later', 'waiting', 'shared', 'no' };
    public static final Integer TITLE_MAX = 120, DETAILS_MAX = 1000, WHO_MAX = 120, NOTES_MAX = 2000, REACH_MAX = 200, NOTE_MAX = 500, PEOPLE_MAX = 5000, BACK_DAYS = 60, AHEAD_DAYS = 366;
    /** Most rows one answer holds, and most a volunteer may add: records in 24 hours, open tasks at one time. */
    public static Integer entriesMax = 100, doneMax = 30, dayLimit = 40, openLimit = 60;

    // =========================== who ===========================

    /** The person's record as an outreach volunteer: the active one first, then the newest. Null when staff never named them. */
    public static WCF_Outreach_Volunteer__c record(Id cid) {
        List<WCF_Outreach_Volunteer__c> vs = [SELECT Id, Contact__c, Active__c, Since__c, Ended_On__c FROM WCF_Outreach_Volunteer__c WHERE Contact__c = :cid AND Contact__c != null
            ORDER BY Active__c DESC, CreatedDate DESC LIMIT 1];
        return vs.isEmpty() ? null : vs[0];
    }
    public static Boolean active(Id cid) {
        WCF_Outreach_Volunteer__c v = record(cid);
        return v != null && v.Active__c;
    }

    // =========================== reading a form ===========================

    /** A record from what a form sent, not saved yet. */
    public static WCF_Volunteer_Outreach__c entry(Map<String, Object> b) {
        Date day = WCF_Fitness.dayOf(b.get('day')), today = WCF_Fitness.today();
        if (day > today || day < today.addDays(-BACK_DAYS)) throw WCF_Fitness.stop(400, 'bad_day');
        Boolean wants = flag(b.get('wants'));
        String reach = WCF_Fitness.text(b.get('reach'), REACH_MAX), who = WCF_Fitness.text(b.get('who'), WHO_MAX);
        if (who == null || (wants && reach == null) || (!wants && reach != null)) throw WCF_Fitness.stop(400, 'bad_details');
        return new WCF_Volunteer_Outreach__c(Day__c = day, How__c = oneOf(b.get('how'), HOW), Kind__c = oneOf(b.get('kind'), KINDS), Who__c = who, Result__c = oneOf(b.get('result'), RESULTS),
            People__c = b.get('people') == null ? null : WCF_Fitness.whole(b.get('people'), 1, PEOPLE_MAX), Notes__c = WCF_Fitness.text(b.get('notes'), NOTES_MAX), Wants_WCF__c = wants, Reach__c = reach);
    }
    /** A task from what a form sent, not saved yet. */
    public static WCF_Volunteer_Task__c task(Map<String, Object> b) {
        String title = WCF_Fitness.text(b.get('title'), TITLE_MAX);
        if (title == null) throw WCF_Fitness.stop(400, 'bad_details');
        return new WCF_Volunteer_Task__c(Title__c = title, Details__c = WCF_Fitness.text(b.get('details'), DETAILS_MAX), Due_On__c = due(b.get('due')));
    }
    /** A day from today to a year ahead, or none. */
    public static Date due(Object raw) {
        if (raw == null) return null;
        Date d = WCF_Fitness.dayOf(raw), today = WCF_Fitness.today();
        if (d < today || d > today.addDays(AHEAD_DAYS)) throw WCF_Fitness.stop(400, 'bad_day');
        return d;
    }
    public static Boolean flag(Object raw) {
        if (!(raw instanceof Boolean)) throw WCF_Fitness.stop(400, 'bad_details');
        return (Boolean) raw;
    }
    static String oneOf(Object raw, Set<String> allowed) {
        if (!(raw instanceof String) || !allowed.contains((String) raw)) throw WCF_Fitness.stop(400, 'bad_details');
        return (String) raw;
    }

    // =========================== what both sides see ===========================

    /** A follow-up staff have finished. Its task is over too, without anybody ticking it. */
    public static final Set<String> FINISHED = new Set<String>{ WCF_Outreach.CONTACTED, WCF_Outreach.COMPLETE };
    public static List<WCF_Volunteer_Task__c> openTasks(Id cid) {
        return [SELECT Id, Title__c, Details__c, Due_On__c, From_WCF__c, Inquiry__c, CreatedDate FROM WCF_Volunteer_Task__c
            WHERE Volunteer__r.Contact__c = :cid AND Done_On__c = null AND Removed__c = false AND (Inquiry__c = null OR Inquiry__r.Status__c NOT IN :FINISHED)
            ORDER BY Due_On__c ASC NULLS LAST, CreatedDate ASC, Name ASC LIMIT 200];
    }
    public static Map<String, Object> taskOut(WCF_Volunteer_Task__c t) {
        return new Map<String, Object>{ 'id' => t.Id, 'title' => t.Title__c, 'details' => t.Details__c, 'due' => WCF_Fitness.day(t.Due_On__c), 'fromWcf' => t.From_WCF__c, 'since' => day(t.CreatedDate) };
    }
    /** Finished ones, newest first. An inquiry's says which kind it was, never whom it was about. */
    public static List<Object> done(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Volunteer_Task__c t : [SELECT Id, Title__c, From_WCF__c, Inquiry__c, Done_On__c, Done_Note__c FROM WCF_Volunteer_Task__c
                WHERE Volunteer__r.Contact__c = :cid AND Done_On__c != null AND Removed__c = false ORDER BY Done_On__c DESC, Name DESC LIMIT :doneMax])
            out.add(new Map<String, Object>{ 'id' => t.Id, 'title' => t.Title__c, 'fromWcf' => t.From_WCF__c, 'inquiry' => t.Inquiry__c != null, 'doneOn' => day(t.Done_On__c), 'note' => t.Done_Note__c });
        return out;
    }
    public static Integer doneCount(Id cid) { return [SELECT COUNT() FROM WCF_Volunteer_Task__c WHERE Volunteer__r.Contact__c = :cid AND Done_On__c != null AND Removed__c = false]; }

    /** What they recorded, newest day first. handledBy is added for staff only (WCF_AppOutreachVolunteers). */
    public static List<WCF_Volunteer_Outreach__c> entries(Id cid) {
        return [SELECT Id, Day__c, How__c, Kind__c, Who__c, People__c, Result__c, Notes__c, Wants_WCF__c, Reach__c, Handled_On__c, Handled_By__r.Name, Task__c, Task__r.Title__c, Task__r.Inquiry__c
            FROM WCF_Volunteer_Outreach__c WHERE Volunteer__r.Contact__c = :cid AND Removed__c = false ORDER BY Day__c DESC, CreatedDate DESC, Name DESC LIMIT :entriesMax];
    }
    public static Integer entryCount(Id cid) { return [SELECT COUNT() FROM WCF_Volunteer_Outreach__c WHERE Volunteer__r.Contact__c = :cid AND Removed__c = false]; }
    public static Map<String, Object> entryOut(WCF_Volunteer_Outreach__c e) {
        return new Map<String, Object>{ 'id' => e.Id, 'day' => WCF_Fitness.day(e.Day__c), 'how' => e.How__c, 'kind' => e.Kind__c, 'who' => e.Who__c, 'people' => e.People__c == null ? null : (Object) e.People__c.intValue(),
            'result' => e.Result__c, 'notes' => e.Notes__c, 'wants' => e.Wants_WCF__c, 'reach' => e.Reach__c, 'handledOn' => day(e.Handled_On__c), 'task' => e.Task__c == null ? null : e.Task__r.Title__c,
            'inquiry' => e.Task__c != null && e.Task__r.Inquiry__c != null };
    }
    /** How many records and about how many people since a day. A record without a number counts as no people, never as one. */
    public static Map<String, Object> total(Id cid, Date since) {
        List<AggregateResult> a = cid == null
            ? [SELECT COUNT(Id) n, SUM(People__c) p FROM WCF_Volunteer_Outreach__c WHERE Removed__c = false AND Day__c >= :since]
            : [SELECT COUNT(Id) n, SUM(People__c) p FROM WCF_Volunteer_Outreach__c WHERE Removed__c = false AND Day__c >= :since AND Volunteer__r.Contact__c = :cid];
        Decimal p = (Decimal) a[0].get('p');
        return new Map<String, Object>{ 'records' => a[0].get('n'), 'people' => p == null ? 0 : p.intValue() };
    }
    /** The last 30 days, and this calendar year. */
    public static Map<String, Object> totals(Id cid) {
        Date today = WCF_Fitness.today();
        return new Map<String, Object>{ 'month' => total(cid, today.addDays(-29)), 'year' => total(cid, Date.newInstance(today.year(), 1, 1)) };
    }

    // =========================== inquiries staff hand over ===========================

    public static WCF_Outreach__c followUp(Id oid) {
        List<WCF_Outreach__c> os = followUps(new Set<Id>{ oid });
        return os.isEmpty() ? null : os[0];
    }
    static List<WCF_Outreach__c> followUps(Set<Id> ids) {
        return Database.query('SELECT Id, Reason__c, Status__c, Details__c, Log__c, Opened_On__c, Contact__c, Contact__r.Name, Contact__r.Email, Contact__r.MobilePhone, Contact__r.Phone, Contact__r.DoNotCall, '
            + 'Contact__r.HasOptedOutOfEmail, Contact__r.npsp__Do_Not_Contact__c, Contact__r.npsp__Deceased__c, Lead__c, Lead__r.Name, Lead__r.Email, Lead__r.MobilePhone, Lead__r.Phone, Lead__r.DoNotCall, Lead__r.HasOptedOutOfEmail, '
            + WCF_OutreachRetry.FIELDS + ' FROM WCF_Outreach__c WHERE Id IN :ids');
    }
    /**
     * The ones a volunteer may not have or keep: any other kind of follow-up, a finished one, someone marked do not contact or deceased, and
     * anyone WCF has in a program, also when an inquiry only shares its email address with them.
     */
    public static Set<Id> staysWithStaff(List<WCF_Outreach__c> os) {
        Set<Id> out = new Set<Id>(), people = new Set<Id>();
        Set<String> emails = new Set<String>();
        for (WCF_Outreach__c o : os) {
            if (!WCF_AppApi.COMMUNITY.contains(o.Reason__c) || !WCF_AppApi.isOpen(o) || (o.Contact__c == null && o.Lead__c == null)
                || (o.Contact__c != null && (o.Contact__r.npsp__Do_Not_Contact__c == true || o.Contact__r.npsp__Deceased__c == true))) out.add(o.Id);
            else if (o.Contact__c != null) people.add(o.Contact__c);
            else if (o.Lead__r.Email != null) emails.add(o.Lead__r.Email.toLowerCase());
        }
        Map<String, Set<Id>> sameEmail = new Map<String, Set<Id>>();
        if (!emails.isEmpty()) for (Contact c : [SELECT Id, Email FROM Contact WHERE Email IN :emails LIMIT 500]) {
            String e = c.Email.toLowerCase();
            if (!sameEmail.containsKey(e)) sameEmail.put(e, new Set<Id>());
            sameEmail.get(e).add(c.Id);
            people.add(c.Id);
        }
        Set<Id> program = WCF_MemberEvents.inPrograms(people);
        for (WCF_Outreach__c o : os) {
            if (o.Contact__c != null && program.contains(o.Contact__c)) out.add(o.Id);
            if (o.Contact__c == null && o.Lead__c != null && o.Lead__r.Email != null && sameEmail.containsKey(o.Lead__r.Email.toLowerCase()))
                for (Id c : sameEmail.get(o.Lead__r.Email.toLowerCase())) if (program.contains(c)) out.add(o.Id);
        }
        return out;
    }
    /** What the volunteer sees of each inquiry in their open tasks, by follow-up. One that isn't here any more is no longer theirs. */
    public static Map<Id, Map<String, Object>> inquiries(List<WCF_Volunteer_Task__c> tasks) {
        Map<Id, Map<String, Object>> out = new Map<Id, Map<String, Object>>();
        Set<Id> ids = new Set<Id>();
        for (WCF_Volunteer_Task__c t : tasks) if (t.Inquiry__c != null) ids.add(t.Inquiry__c);
        if (ids.isEmpty()) return out;
        List<WCF_Outreach__c> os = followUps(ids);
        Set<Id> hidden = staysWithStaff(os);
        for (WCF_Outreach__c o : os) if (!hidden.contains(o.Id)) out.put(o.Id, inquiryOut(o));
        return out;
    }
    static Map<String, Object> inquiryOut(WCF_Outreach__c o) {
        Boolean lead = o.Contact__c == null, noCall = lead ? o.Lead__r.DoNotCall == true : o.Contact__r.DoNotCall == true, noEmail = lead ? o.Lead__r.HasOptedOutOfEmail == true : o.Contact__r.HasOptedOutOfEmail == true;
        String mobile = lead ? o.Lead__r.MobilePhone : o.Contact__r.MobilePhone, phone = lead ? o.Lead__r.Phone : o.Contact__r.Phone, email = lead ? o.Lead__r.Email : o.Contact__r.Email;
        return new Map<String, Object>{ 'reason' => o.Reason__c, 'name' => lead ? o.Lead__r.Name : o.Contact__r.Name, 'phone' => noCall ? null : String.isNotBlank(mobile) ? mobile : phone, 'email' => noEmail ? null : email,
            'noCall' => noCall, 'noEmail' => noEmail, 'message' => words(o), 'on' => day(o.Opened_On__c) };
    }
    /** What the person wrote, as the volunteer reads it. Staff read the same words before they hand it over. The form's tick for a veteran or first responder stays with staff. */
    public static String words(WCF_Outreach__c o) {
        return o.Details__c == null ? null : o.Details__c.replaceFirst('; Veteran or first responder( \\([^)]*\\))?(?=;| \\||$)', '').left(2000);
    }
    /** Which volunteer has each of these follow-ups now: their name, for staff lists. */
    public static Map<Id, String> holders(Set<Id> outreach) {
        Map<Id, String> out = new Map<Id, String>();
        if (outreach.isEmpty()) return out;
        for (WCF_Volunteer_Task__c t : [SELECT Inquiry__c, Volunteer__r.Contact__r.Name FROM WCF_Volunteer_Task__c WHERE Inquiry__c IN :outreach AND Done_On__c = null AND Removed__c = false AND Volunteer__r.Active__c = true])
            out.put(t.Inquiry__c, t.Volunteer__r.Contact__r.Name);
        return out;
    }
    /** One line in the follow-up's history. The status is never touched, so it stays WCF's open work. */
    public static void note(Id oid, String who, String what) {
        List<WCF_Outreach__c> os = [SELECT Id, Log__c FROM WCF_Outreach__c WHERE Id = :oid FOR UPDATE];
        if (os.isEmpty()) return;
        String line = WCF_Outreach.stamp(System.now()) + ' | ' + who.left(80) + ' | ' + what.replaceAll('\\s+', ' ').trim();
        update new WCF_Outreach__c(Id = oid, Log__c = WCF_AppApi.withLine(os[0].Log__c, line), Last_Update_On__c = System.now(), Last_Update_By__c = who.left(80));
    }

    public static String day(Datetime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
}
