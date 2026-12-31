/**
 * WCF_PersonMerge: puts one person who has two Contact records onto one, and takes it back. The rules live here, not
 * only in the app (WCF_AppMerge is the web app's door to them).
 *
 *  - One pair at a time, never in bulk. The October 2026 import holds about 500,000 Contacts and many share a name with
 *    a real participant, so two records that only share a name can't be merged when either came from it.
 *  - Nothing is merged without an approved "Record merge" request (WCF_Approvals: the person who asked can approve it only as an admin,
 *    and only the person who asked or the person who decides can carry it out, before the approval runs out).
 *  - What was approved is what happens: if either person's name, email, phones, birthday, address, status or consents
 *    changed since the request, the merge stops and has to be asked for again.
 *  - A copy is kept from before the merge, in the same transaction (WCF_Merge__c, which nobody can read in Salesforce):
 *    both people's fields and the Id of every record attached to the one that goes away.
 *  - Undo brings that person back with the same Id (or a new one once Salesforce has emptied its recycle bin), moves
 *    those records back, and restores what the merge changed on the record that stayed, unless someone changed it since.
 *    Salesforce's own undelete brings back only the person.
 *  - The record that stays keeps its program status. A yes to "no email", "no calls", "do not contact" or "deceased" on
 *    either record counts, and so does a research consent that was declined or withdrawn.
 *  - Nothing here opens a follow-up or sends an email: fields that would (interest status, volunteer interest) are
 *    never copied, and records are moved back with the pipelines told to stand down.
 *  - Nobody merges their own participant record.
 *
 * Errors are short codes the app turns into plain words (src/lib/merge.ts).
 */
public without sharing class WCF_PersonMerge {
    public static final String ASKED = 'Asked', MERGED = 'Merged', UNDONE = 'Undone';
    /** More attached records than this is not a quick merge: it has to be looked at by hand. */
    public static final Integer MAX_ROWS = 2000;
    /** The import's days, Eastern (contact import of Oct 23-27 2026, no lead source on any of them). */
    static final Date IMPORT_FROM = Date.newInstance(2026, 10, 23), IMPORT_TO = Date.newInstance(2026, 10, 27);
    static final Integer LONG_TEXT = 131000;
    static final String TZ = 'America/New_York';

    /** True while a merge or an undo is saving, so other rules let the moved records through (WCF_TimeEntries, WCF_Approvals). */
    public static Boolean moving = false;

    public class RefusedException extends Exception {}
    static RefusedException stop(String code) { RefusedException e = new RefusedException(); e.setMessage(code); return e; }

    // ── what is compared, and what carries over ─────────────────────────────

    /** Staff pick which record each of these comes from. The first field decides whether a side has an answer. */
    static final List<String> CHOICES = new List<String>{ 'name', 'email', 'mobile', 'home', 'work', 'birthdate', 'address' };
    static final Map<String, List<String>> GROUPS = new Map<String, List<String>>{
        'name' => new List<String>{ 'LastName', 'FirstName', 'Salutation' },
        'email' => new List<String>{ 'Email' },
        'mobile' => new List<String>{ 'MobilePhone', 'SMS_Consent__c', 'SMS_Consent_Date__c' },
        'home' => new List<String>{ 'HomePhone' },
        'work' => new List<String>{ 'npe01__WorkPhone__c' },
        'birthdate' => new List<String>{ 'Birthdate' },
        'address' => new List<String>{ 'MailingStreet', 'MailingCity', 'MailingState', 'MailingPostalCode', 'MailingCountry', 'Mailing_Address_Confirmed_On__c' }
    };
    /** Yes on either record is yes. */
    static final List<String> FLAGS = new List<String>{
        'HasOptedOutOfEmail', 'HasOptedOutOfFax', 'DoNotCall', 'npsp__Do_Not_Contact__c', 'npsp__Deceased__c', 'npe01__Private__c',
        'GW_Volunteers__Volunteer_Auto_Reminder_Email_Opt_Out__c', 'Veteran_or_First_Responder__c', 'Combat_Deployment__c', 'Line_of_Duty_Exposure__c'
    };
    static final List<String> NO_CONTACT = new List<String>{ 'HasOptedOutOfEmail', 'DoNotCall', 'npsp__Do_Not_Contact__c', 'npsp__Deceased__c' };
    /** Lists: everything picked on either record. */
    static final List<String> LISTS = new List<String>{
        'Branch_or_Service__c', 'GW_Volunteers__Volunteer_Availability__c', 'GW_Volunteers__Volunteer_Skills__c', 'Volunteer_Skill_Groups__c'
    };
    /** Notes: the other record's are added under the kept ones. */
    static final List<String> NOTES = new List<String>{
        'Description', 'Interest_Notes__c', 'Volunteer_Notes__c', 'GW_Volunteers__Volunteer_Notes__c', 'GW_Volunteers__Volunteer_Manager_Notes__c'
    };
    /** Filled in only where the kept record has nothing. */
    static final List<String> FILL = new List<String>{
        'OtherPhone', 'Fax', 'Title', 'Department', 'LeadSource', 'npe01__AlternateEmail__c', 'npe01__HomeEmail__c', 'npe01__WorkEmail__c',
        'Preferred_Method_of_Contact__c', 'Best_Time_to_Call__c', 'Best_Time_to_Call_Other__c', 'Gender__c', 'GW_Volunteers__Volunteer_Organization__c',
        'GW_Volunteers__Volunteer_Status__c', 'GW_Volunteers__Volunteer_Last_Web_Signup_Date__c', 'Separation_or_ETS_Date__c', 'Population__c',
        'Participant_Type__c', 'Claimed_Sponsor_Organization__c', 'Sponsor_Work_Email__c', 'Sponsor_Contact_Name__c', 'Sponsor_Contact_Email__c',
        'Portal_Email__c', 'Fitness_Tracker__c', 'Height__c', 'Weight_lbs__c', 'MOS_Role__c', 'Responder_Department__c', 'Responder_Role__c',
        'Service_Start_Date__c', 'Service_End_Date__c', 'VA_Disability_Rating__c', 'Years_of_Service__c', 'WCF_Staff_User__c'
    };
    /** These belong together, so they come over together or not at all. */
    static final List<String> EMERGENCY = new List<String>{
        'Emergency_Contact_Name__c', 'Emergency_Contact_Phone__c', 'Emergency_Contact_Relationship__c', 'Crisis_Contact_Auth__c'
    };
    static final List<String> CONSENT = new List<String>{ 'Research_Consent__c', 'Research_Consent_Date__c', 'Research_Consent_Withdrawn__c' };
    static final String PARTICIPATION = 'Participation_Status__c', STATUS = 'Interest_Status__c', STUDY = 'Study_ID__c';
    /** Salesforce's nonprofit package keeps these in step with the chosen email and phone. */
    static final List<String> SYNCED = new List<String>{ 'npe01__HomeEmail__c', 'npe01__WorkEmail__c', 'npe01__AlternateEmail__c', 'npe01__Preferred_Email__c',
        'npe01__PreferredPhone__c', 'Phone', 'OtherPhone' };
    /** How far along each program status is. The record further along is the one that stays. */
    static final Map<String, Integer> RANK = new Map<String, Integer>{
        'Interested' => 1, 'Unresponsive' => 1, 'Declined' => 1, 'Intake Invited' => 2, 'Verification Pending' => 2, 'Verified' => 3, 'Assessed' => 4,
        'Awaiting Cohort' => 5, 'Enrolled' => 6, 'Completed' => 7, 'Disqualified' => 8, 'Removed' => 9
    };
    /** Written over an appended note. */
    static final String NOTE_MARK = 'From the record merged on ';

    /** Records that say which Contact they belong to in a key of their own, so that Contact has to be the one that stays. */
    static final List<String> KEYED = new List<String>{ 'WCF_Module_Progress__c', 'WCF_Checkin_Draft__c', 'WCF_App_Draft__c' };

    // ── reading people ──────────────────────────────────────────────────────

    static Map<String, Schema.SObjectField> CONTACT_FIELDS { get { if (CONTACT_FIELDS == null) CONTACT_FIELDS = Contact.SObjectType.getDescribe().fields.getMap(); return CONTACT_FIELDS; } set; }
    static Boolean has(String f) { return CONTACT_FIELDS.containsKey(f.toLowerCase()); }

    /** Every field worth keeping a copy of. */
    static List<String> copyFields() {
        List<String> out = new List<String>{ 'Id', 'Name', 'CreatedDate', 'CreatedById' };
        for (Schema.SObjectField f : CONTACT_FIELDS.values()) {
            Schema.DescribeFieldResult d = f.getDescribe();
            String t = String.valueOf(d.getType());
            if (d.isCalculated() || d.isAutoNumber() || t == 'ADDRESS' || t == 'LOCATION' || t == 'BASE64' || t == 'ID') continue;
            if (!d.isCustom() && (d.getName() == 'Name' || SYSTEM_FIELDS.contains(d.getName()))) continue;
            out.add(d.getName());
        }
        return out;
    }
    static final Set<String> SYSTEM_FIELDS = new Set<String>{
        'IsDeleted', 'MasterRecordId', 'CreatedDate', 'CreatedById', 'LastModifiedDate', 'LastModifiedById', 'SystemModstamp', 'LastActivityDate',
        'LastCURequestDate', 'LastCUUpdateDate', 'LastViewedDate', 'LastReferencedDate', 'IsEmailBounced', 'PhotoUrl', 'JigsawContactId', 'Jigsaw',
        'IsPriorityRecord', 'ContactSource', 'ActivityMetricId', 'ActivityMetricRollupId', 'FirstCallDateTime', 'FirstEmailDateTime', 'IndividualId'
    };

    /** Both people with every field, or a refusal when one is gone. */
    static Map<Id, Contact> people(Id keep, Id gone, Boolean lockRows) {
        List<Id> ids = new List<Id>{ keep, gone };
        Map<Id, Contact> found = new Map<Id, Contact>((List<Contact>) Database.query(
            'SELECT ' + String.join(copyFields(), ', ') + ' FROM Contact WHERE Id IN :ids' + (lockRows ? ' FOR UPDATE' : '')));
        if (!found.containsKey(keep) || !found.containsKey(gone)) throw stop('not_found');
        return found;
    }

    static Boolean blank(Object v) { return v == null || (v instanceof String && String.isBlank((String) v)); }
    static Object val(SObject r, String f) { return has(f) ? r.get(f) : null; }
    static String text(SObject r, String f) { Object v = val(r, f); return blank(v) ? null : String.valueOf(v).trim(); }
    static Boolean yes(SObject r, String f) { return val(r, f) == true; }

    static String digits(Object v) {
        if (blank(v)) return null;
        String d = String.valueOf(v).replaceAll('[^0-9]', '');
        return d.length() < 7 ? null : d.right(10);
    }
    static String plain(Object v) { return blank(v) ? null : String.valueOf(v).toLowerCase().replaceAll('[^a-z0-9]+', ' ').trim(); }

    static Set<String> emailsOf(SObject c) {
        Set<String> out = new Set<String>();
        for (String f : new List<String>{ 'Email', 'npe01__HomeEmail__c', 'npe01__WorkEmail__c', 'npe01__AlternateEmail__c', 'Portal_Email__c' })
            if (text(c, f) != null) out.add(text(c, f).toLowerCase());
        return out;
    }
    static Set<String> phonesOf(SObject c) {
        Set<String> out = new Set<String>();
        for (String f : new List<String>{ 'MobilePhone', 'HomePhone', 'npe01__WorkPhone__c', 'Phone', 'OtherPhone' })
            if (digits(val(c, f)) != null) out.add(digits(val(c, f)));
        return out;
    }

    static Date dayEt(Datetime t) { return Date.valueOf(t.format('yyyy-MM-dd', TZ)); }
    public static Boolean imported(SObject c) {
        Date d = dayEt((Datetime) c.get('CreatedDate'));
        return d >= IMPORT_FROM && d <= IMPORT_TO && text(c, 'LeadSource') == null;
    }

    /** What the two records have in common, strongest first. */
    public static List<String> why(SObject a, SObject b) {
        List<String> out = new List<String>();
        Set<String> em = emailsOf(a); em.retainAll(emailsOf(b));
        if (!em.isEmpty()) out.add('same_email');
        Set<String> ph = phonesOf(a); ph.retainAll(phonesOf(b));
        if (!ph.isEmpty()) out.add('same_phone');
        if (val(a, 'Birthdate') != null && val(a, 'Birthdate') == val(b, 'Birthdate')) out.add('same_birthday');
        String street = plain(val(a, 'MailingStreet')), zip = plain(val(a, 'MailingPostalCode'));
        if (street != null && zip != null && street == plain(val(b, 'MailingStreet')) && zip.left(5) == (plain(val(b, 'MailingPostalCode')) + '     ').left(5)) out.add('same_address');
        if (sameName(a, b)) out.add('same_name');
        return out;
    }
    static Boolean sameName(SObject a, SObject b) {
        return plain(val(a, 'FirstName')) != null && plain(val(a, 'FirstName')) == plain(val(b, 'FirstName')) && plain(val(a, 'LastName')) == plain(val(b, 'LastName'));
    }

    // ── finding the other record ────────────────────────────────────────────

    static final List<String> MATCH_FIELDS = new List<String>{
        'Id', 'Name', 'FirstName', 'LastName', 'CreatedDate', 'LeadSource', 'Birthdate', 'MailingStreet', 'MailingCity', 'MailingState', 'MailingPostalCode',
        'Email', 'npe01__HomeEmail__c', 'npe01__WorkEmail__c', 'npe01__AlternateEmail__c', 'Portal_Email__c',
        'MobilePhone', 'HomePhone', 'npe01__WorkPhone__c', 'Phone', 'OtherPhone', 'Interest_Status__c'
    };
    static String matchFields() {
        List<String> out = new List<String>();
        for (String f : MATCH_FIELDS) if (f == 'Id' || f == 'Name' || has(f)) out.add(f);
        return String.join(out, ', ');
    }

    /**
     * Records that may be the same person: an email or phone in common (Salesforce's search index), or the same name.
     * Returns the records with what matches; name-only matches from the October 2026 import come back as a count.
     */
    public static Map<String, Object> matches(Id cid) {
        List<Contact> mine = (List<Contact>) Database.query('SELECT ' + matchFields() + ' FROM Contact WHERE Id = :cid');
        if (mine.isEmpty()) throw stop('not_found');
        Contact c = mine[0];
        Set<Id> ids = new Set<Id>();
        List<String> terms = new List<String>();
        for (String e : emailsOf(c)) terms.add('"' + e.replaceAll('["\\\\]', '') + '"');
        if (!terms.isEmpty()) for (SObject r : Search.query('FIND \'' + String.escapeSingleQuotes(String.join(terms, ' OR ')) + '\' IN EMAIL FIELDS RETURNING Contact(Id LIMIT 50)')[0]) ids.add(r.Id);
        terms.clear();
        for (String p : phonesOf(c)) terms.add('"' + p + '"');
        if (!terms.isEmpty()) for (SObject r : Search.query('FIND \'' + String.join(terms, ' OR ') + '\' IN PHONE FIELDS RETURNING Contact(Id LIMIT 50)')[0]) ids.add(r.Id);
        String first = c.FirstName, last = c.LastName;
        if (String.isNotBlank(first)) for (Contact r : [SELECT Id FROM Contact WHERE LastName = :last AND FirstName = :first ORDER BY CreatedDate LIMIT 200]) ids.add(r.Id);
        ids.remove(cid);
        List<Object> rows = new List<Object>();
        Integer lookalikes = 0;
        for (SObject r : Database.query('SELECT ' + matchFields() + ' FROM Contact WHERE Id IN :ids ORDER BY CreatedDate LIMIT 300')) {
            List<String> w = why(c, r);
            if (w.isEmpty()) continue;
            if (nameOnly(w) && (imported(r) || imported(c))) { lookalikes++; continue; }
            rows.add(new Map<String, Object>{ 'record' => r, 'why' => w });
        }
        return new Map<String, Object>{ 'person' => c, 'rows' => rows, 'lookalikes' => lookalikes };
    }
    static Boolean nameOnly(List<String> w) { return w.size() == 1 && w[0] == 'same_name'; }

    // ── may these two be merged, and which one stays ────────────────────────

    /** Which of these two have records that name them in a key of their own (the app's course, drafts and check-ins). */
    static Set<Id> keyed(Set<Id> ids) {
        Set<Id> out = new Set<Id>();
        for (String o : KEYED) {
            if (!Schema.getGlobalDescribe().containsKey(o.toLowerCase())) continue;
            for (AggregateResult r : Database.query('SELECT Contact__c c FROM ' + o + ' WHERE Contact__c IN :ids GROUP BY Contact__c')) out.add((Id) r.get('c'));
        }
        return out;
    }
    static Integer rank(SObject c) { Integer r = RANK.get(text(c, STATUS)); return r == null ? 0 : r; }

    /** The reasons a record has to stay. When both have one, these two can't be merged in the app. */
    static Map<String, List<String>> anchors(Contact keep, Contact gone) {
        Map<String, List<String>> out = new Map<String, List<String>>{ 'keep' => new List<String>(), 'gone' => new List<String>() };
        Set<Id> inApp = keyed(new Set<Id>{ keep.Id, gone.Id });
        if (inApp.contains(keep.Id)) out.get('keep').add('app_records');
        if (inApp.contains(gone.Id)) out.get('gone').add('app_records');
        if (rank(keep) > rank(gone)) out.get('keep').add('further_along');
        if (rank(gone) > rank(keep)) out.get('gone').add('further_along');
        return out;
    }

    /** An open request about either record. */
    static Id openMerge(Set<Id> ids, Id except) {
        for (WCF_Merge__c m : [SELECT Id, Status__c, Request__r.Status__c, Request__r.Expires_On__c FROM WCF_Merge__c
                WHERE Status__c = :ASKED AND Id != :except AND (Keep_Id__c IN :ids OR Gone_Id__c IN :ids) ORDER BY CreatedDate DESC LIMIT 50])
            if (new Set<String>{ 'waiting', 'approved', 'board' }.contains(stateOf(m))) return m.Id;
        return null;
    }

    static String refusal(Contact keep, Contact gone, Id except, Map<String, List<String>> an) {
        if (keep.Id == gone.Id) return 'same_record';
        if (WCF_AppSafety.isOwn(keep.Id) || WCF_AppSafety.isOwn(gone.Id)) return 'own_record';
        if (openMerge(new Set<Id>{ keep.Id, gone.Id }, except) != null) return 'already_asked';
        List<String> w = why(keep, gone);
        if (w.isEmpty()) return 'no_match';
        if (nameOnly(w) && (imported(keep) || imported(gone))) return 'name_only';
        Object a = val(keep, 'WCF_Staff_User__c'), b = val(gone, 'WCF_Staff_User__c');
        if (a != null && b != null && a != b) return 'two_staff';
        if (!an.get('gone').isEmpty()) return an.get('keep').isEmpty() ? 'keep_other' : 'both_in_use';
        return null;
    }

    // ── what the merge will change on the record that stays ─────────────────

    /** Where a choice comes from: 'gone' only when that side has an answer and staff picked it, or the kept side has none. */
    static String side(String key, SObject keep, SObject gone, Map<String, String> picks) {
        String f = GROUPS.get(key)[0];
        if (blank(val(gone, f))) return 'keep';
        if (blank(val(keep, f))) return 'gone';
        return picks != null && picks.get(key) == 'gone' ? 'gone' : 'keep';
    }

    static void put(Map<String, Object> s, SObject keep, String f, Object v) {
        if (has(f) && val(keep, f) != v) s.put(f, v);
    }

    /** Field by field, what the kept record gets. "full" collects notes that didn't fit (they stay in the saved copy). */
    static Map<String, Object> changes(Contact keep, Contact gone, Map<String, String> picks, List<String> full) {
        Map<String, Object> s = new Map<String, Object>();
        for (String key : CHOICES) if (side(key, keep, gone, picks) == 'gone') for (String f : GROUPS.get(key)) put(s, keep, f, val(gone, f));
        // The same mobile number on both: a text-message consent recorded on the other one counts.
        if (!s.containsKey('MobilePhone') && digits(keep.MobilePhone) != null && digits(keep.MobilePhone) == digits(gone.MobilePhone)
                && blank(val(keep, 'SMS_Consent_Date__c')) && !blank(val(gone, 'SMS_Consent_Date__c')))
            for (String f : new List<String>{ 'SMS_Consent__c', 'SMS_Consent_Date__c' }) put(s, keep, f, val(gone, f));
        for (String f : FLAGS) if (yes(gone, f) && !yes(keep, f)) put(s, keep, f, true);
        for (String f : LISTS) {
            if (blank(val(gone, f))) continue;
            List<String> all = new List<String>();
            for (String v : ((text(keep, f) == null ? '' : text(keep, f) + ';') + text(gone, f)).split(';')) if (String.isNotBlank(v) && !all.contains(v.trim())) all.add(v.trim());
            if (blank(val(keep, f)) || all.size() > text(keep, f).split(';').size()) put(s, keep, f, String.join(all, ';'));
        }
        for (String f : NOTES) {
            String g = text(gone, f), k = text(keep, f);
            if (g == null || (k != null && k.contains(g))) continue;
            String joined = k == null ? g : k + '\n\n' + NOTE_MARK + System.now().format('MMMM d, yyyy', TZ) + ':\n' + g;
            if (joined.length() <= CONTACT_FIELDS.get(f.toLowerCase()).getDescribe().getLength()) put(s, keep, f, joined);
            else full.add(f);
        }
        for (String f : FILL) if (has(f) && blank(val(keep, f)) && !blank(val(gone, f)) && !s.containsKey(f)) put(s, keep, f, val(gone, f));
        // The email and mobile that weren't picked are kept as the second ones, where there is room.
        Boolean goneEmail = side('email', keep, gone, picks) == 'gone', goneMobile = side('mobile', keep, gone, picks) == 'gone';
        String spare = text(goneEmail ? keep : gone, 'Email');
        if (spare != null && blank(val(keep, 'npe01__AlternateEmail__c')) && !spare.equalsIgnoreCase(text(goneEmail ? gone : keep, 'Email'))) put(s, keep, 'npe01__AlternateEmail__c', spare);
        spare = text(goneMobile ? keep : gone, 'MobilePhone');
        if (spare != null && blank(val(keep, 'OtherPhone')) && digits(spare) != digits(val(goneMobile ? gone : keep, 'MobilePhone'))) put(s, keep, 'OtherPhone', spare);
        if (blank(val(keep, EMERGENCY[0])) && blank(val(keep, EMERGENCY[1]))) for (String f : EMERGENCY) if (!blank(val(gone, f))) put(s, keep, f, val(gone, f));
        // The dates someone can start a class: both ends from the same record.
        if (blank(val(keep, 'Class_Start_From__c')) && blank(val(keep, 'Class_Start_To__c')))
            for (String f : new List<String>{ 'Class_Start_From__c', 'Class_Start_To__c' }) if (!blank(val(gone, f))) put(s, keep, f, val(gone, f));
        if (consentRank(gone) > consentRank(keep)) for (String f : CONSENT) put(s, keep, f, val(gone, f));
        if (participationRank(gone) > participationRank(keep)) put(s, keep, PARTICIPATION, val(gone, PARTICIPATION));
        return s;
    }
    /** A no counts over a yes, and a yes over never asked. */
    static Integer consentRank(SObject c) {
        if (val(c, 'Research_Consent_Withdrawn__c') != null || text(c, 'Research_Consent__c') == 'Declined') return 3;
        return text(c, 'Research_Consent__c') == 'Consented' ? 2 : text(c, 'Research_Consent__c') == null ? 0 : 1;
    }
    /** "Deceased" and "Do Not Contact" count from either record; otherwise the kept record's own answer stands. */
    static Integer participationRank(SObject c) {
        String p = text(c, PARTICIPATION);
        return p == null ? 0 : p == 'Deceased' ? 3 : p == 'Do Not Contact' ? 2 : 1;
    }

    /** Things staff should know before asking. */
    static List<String> warnings(Contact keep, Contact gone, Map<String, Object> ch, List<String> full) {
        List<String> out = new List<String>();
        Set<Id> both = new Set<Id>{ keep.Id, gone.Id };
        Set<Id> withIntake = new Set<Id>();
        for (Assessment_Result__c a : [SELECT Contact__c FROM Assessment_Result__c WHERE Contact__c IN :both AND Assessment_Wave__c = 'Baseline' LIMIT 50]) withIntake.add(a.Contact__c);
        if (withIntake.size() == 2) out.add('two_intakes');
        Map<Id, Set<Id>> classes = new Map<Id, Set<Id>>{ keep.Id => new Set<Id>(), gone.Id => new Set<Id>() };
        for (Program_Enrollment__c e : [SELECT Contact__c, Cohort__c FROM Program_Enrollment__c WHERE Contact__c IN :both AND Cohort__c != null LIMIT 100]) classes.get(e.Contact__c).add(e.Cohort__c);
        classes.get(keep.Id).retainAll(classes.get(gone.Id));
        if (!classes.get(keep.Id).isEmpty()) out.add('same_class');
        if ([SELECT COUNT() FROM Wave_Schedule__c WHERE Participant__c = :gone.Id AND Status__c NOT IN ('Completed', 'Removed')] > 0) out.add('open_checkins');
        if ((yes(gone, 'Interested_in_Volunteering__c') && !yes(keep, 'Interested_in_Volunteering__c'))
                || (!blank(val(gone, 'Volunteer_Area_of_Interest__c')) && blank(val(keep, 'Volunteer_Area_of_Interest__c')))) out.add('volunteer_interest');
        for (String f : NO_CONTACT) if (ch.containsKey(f)) { out.add('no_contact'); break; }
        if (ch.containsKey(CONSENT[0]) || ch.containsKey(CONSENT[2])) if (consentRank(gone) == 3) out.add('research_no');
        if (!full.isEmpty()) out.add('notes_full');
        if (sharedHousehold(gone)) out.add('household');
        return out;
    }
    static Boolean sharedHousehold(Contact c) {
        return c.AccountId != null && [SELECT COUNT() FROM Contact WHERE AccountId = :c.AccountId AND Id != :c.Id] > 0;
    }

    // ── the records attached to a person ────────────────────────────────────

    public class Row {
        public String obj;
        public String field;
        public Id recordId;
        public Row(String obj, String field, Id recordId) { this.obj = obj; this.field = field; this.recordId = recordId; }
        public String key() { return obj + '.' + field; }
    }
    /** Salesforce's own kinds of record that can hang on a Contact and be moved. Every custom kind is included as well. */
    static final Set<String> STANDARD = new Set<String>{ 'Account', 'Asset', 'Attachment', 'CampaignMember', 'Case', 'CaseContactRole', 'ContentDocumentLink', 'Contract',
        'ContractContactRole', 'Event', 'Note', 'Opportunity', 'OpportunityContactRole', 'Task' };
    /** Kept in step by Salesforce itself, so never moved by hand. */
    static final Set<String> SKIP = new Set<String>{ 'Opportunity.ContactId' };
    /** These can't be pointed at another person, so an undo makes them again on the right one and removes the moved one. */
    static final Set<String> REMAKE = new Set<String>{ 'CampaignMember.ContactId', 'Note.ParentId', 'Attachment.ParentId', 'npe4__Relationship__c.npe4__Contact__c',
        'npe5__Affiliation__c.npe5__Contact__c', 'npsp__Partial_Soft_Credit__c.npsp__Contact__c', 'GW_Volunteers__Volunteer_Recurrence_Schedule__c.GW_Volunteers__Contact__c' };
    static final String FILES_KEY = 'ContentDocumentLink.LinkedEntityId';

    /** Every record attached to this person, whoever is signed in. */
    static List<Row> attached(Id cid) { return attached(cid, null); }
    /** only: just these kinds (KINDS), for the counts on the compare page. Salesforce allows 300 of these lookups at once; everything takes about 70. */
    static List<Row> attached(Id cid, Set<String> only) {
        List<Schema.ChildRelationship> rels = new List<Schema.ChildRelationship>();
        Set<String> seen = new Set<String>();
        for (Schema.ChildRelationship r : Contact.SObjectType.getDescribe().getChildRelationships()) {
            String o = String.valueOf(r.getChildSObject()), key = o + '.' + r.getField();
            if (r.getRelationshipName() == null || SKIP.contains(key) || (!o.endsWith('__c') && !STANDARD.contains(o)) || !seen.add(key)) continue;
            if (only != null && !only.contains(key)) continue;
            rels.add(r);
        }
        List<Row> out = new List<Row>();
        Integer i = 0;
        while (i < rels.size()) {
            List<Schema.ChildRelationship> part = new List<Schema.ChildRelationship>();
            List<String> subs = new List<String>();
            while (i < rels.size() && part.size() < 20) {
                part.add(rels[i]);
                subs.add('(SELECT Id FROM ' + rels[i].getRelationshipName() + ')');
                i++;
            }
            for (SObject c : Database.query('SELECT Id, ' + String.join(subs, ', ') + ' FROM Contact WHERE Id = :cid')) {
                for (Schema.ChildRelationship r : part) {
                    List<SObject> kids = c.getSObjects(r.getRelationshipName());
                    if (kids == null) continue;
                    for (SObject k : kids) {
                        out.add(new Row(String.valueOf(r.getChildSObject()), String.valueOf(r.getField()), k.Id));
                        if (out.size() > MAX_ROWS) throw stop('too_many_records');
                    }
                }
            }
        }
        return out;
    }

    /** Kinds the compare page counts, by record. Follow-ups are left out: some are for the safety team only. */
    static final Map<String, String> KINDS = new Map<String, String>{
        'Program_Enrollment__c.Contact__c' => 'classes', 'Assessment_Result__c.Contact__c' => 'checkins', 'WCF_Program__c.Contact__c' => 'applications',
        'Placement__c.Recipient__c' => 'dogs', 'GW_Volunteers__Volunteer_Hours__c.GW_Volunteers__Contact__c' => 'hours', 'CampaignMember.ContactId' => 'events',
        'Task.WhoId' => 'activity', 'Event.WhoId' => 'activity', 'ContentDocumentLink.LinkedEntityId' => 'files', 'Attachment.ParentId' => 'files', 'Note.ParentId' => 'activity',
        'Opportunity.npsp__Primary_Contact__c' => 'gifts'
    };
    static Map<String, Integer> kinds(List<Row> rows) {
        Map<String, Integer> out = new Map<String, Integer>();
        Set<Id> programs = new Set<Id>();
        for (Row r : rows) if (r.obj == 'WCF_Program__c') programs.add(r.recordId);
        Map<Id, WCF_Program__c> dogs = new Map<Id, WCF_Program__c>([SELECT Id FROM WCF_Program__c WHERE Id IN :programs AND Program_Type__c = 'WCF Service Dog Program']);
        for (Row r : rows) {
            String k = KINDS.get(r.key());
            if (k == 'applications' && !dogs.containsKey(r.recordId)) continue;   // the Resiliency program record isn't an application
            // Only kinds of record the signed-in person can open themselves (staff see their own track).
            if (k != null && r.recordId.getSObjectType().getDescribe().isAccessible()) out.put(k, (out.get(k) == null ? 0 : out.get(k)) + 1);
        }
        if (!WCF_AppDevelopment.allowed()) out.remove('gifts');
        return out;
    }
    /** How many attached records, not counting safety follow-ups (the number goes on the approval request). */
    static Integer visible(List<Row> rows) {
        Set<Id> all = new Set<Id>(), outreach = new Set<Id>();
        for (Row r : rows) {
            if (r.obj != 'Account') all.add(r.recordId);   // the household stays where it is
            if (r.obj == 'WCF_Outreach__c') outreach.add(r.recordId);
        }
        if (outreach.isEmpty()) return all.size();
        Set<String> flags = WCF_AppSafety.FLAG_REASONS;
        return all.size() - [SELECT COUNT() FROM WCF_Outreach__c WHERE Id IN :outreach AND Reason__c IN :flags];
    }

    // ── asking ──────────────────────────────────────────────────────────────

    /** The compared facts of both people, so a change after the request is noticed. */
    static String fingerprint(Contact keep, Contact gone) {
        List<String> parts = new List<String>();
        List<String> fields = new List<String>();
        for (String k : CHOICES) fields.addAll(GROUPS.get(k));
        fields.addAll(NO_CONTACT);
        fields.addAll(CONSENT);
        fields.add(PARTICIPATION);
        fields.add(STATUS);
        for (Contact c : new List<Contact>{ keep, gone }) for (String f : fields) parts.add(f + '=' + String.valueOf(val(c, f)));
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(keep.Id + '|' + gone.Id + '|' + String.join(parts, '\n'))));
    }

    public static Map<String, String> cleanPicks(Object o) {
        Map<String, String> out = new Map<String, String>();
        if (o == null) return out;
        if (!(o instanceof Map<String, Object>)) throw stop('bad_request');
        Map<String, Object> m = (Map<String, Object>) o;
        for (String k : m.keySet()) {
            if (!GROUPS.containsKey(k) || (m.get(k) != 'keep' && m.get(k) != 'gone')) throw stop('bad_request');
            out.put(k, (String) m.get(k));
        }
        return out;
    }

    static final Map<String, String> WHY_TEXT = new Map<String, String>{
        'same_email' => 'same email', 'same_phone' => 'same phone', 'same_birthday' => 'same birthday', 'same_address' => 'same address', 'same_name' => 'same name'
    };
    static final Map<String, String> CHOICE_TEXT = new Map<String, String>{
        'name' => 'name', 'email' => 'email', 'mobile' => 'mobile phone', 'home' => 'home phone', 'work' => 'work phone', 'birthdate' => 'birthday', 'address' => 'address'
    };

    /** Sends the approval request for one pair and remembers what was asked. Nothing is merged. */
    public static Id ask(Id keepId, Id goneId, Map<String, String> picks, String reason, String seen) {
        Map<Id, Contact> p = people(keepId, goneId, false);
        Contact keep = p.get(keepId), gone = p.get(goneId);
        String no = refusal(keep, gone, null, anchors(keep, gone));
        if (no != null) throw stop(no);
        if (seen != fingerprint(keep, gone)) throw stop('changed_since');
        List<String> matched = new List<String>();
        for (String w : why(keep, gone)) matched.add(WHY_TEXT.get(w));
        List<String> taken = new List<String>();
        Map<String, String> settled = new Map<String, String>();
        for (String k : CHOICES) {
            settled.put(k, side(k, keep, gone, picks));
            if (settled.get(k) == 'gone') taken.add(CHOICE_TEXT.get(k));
        }
        Integer n = visible(attached(goneId));
        WCF_Approval_Request__c r = new WCF_Approval_Request__c(
            Request_Type__c = WCF_Approvals.TYPES.get('merge'), Title__c = ('Merge two records for ' + keep.Name).left(120), Reason__c = reason,
            Before__c = 'Two records for one person: ' + keep.Name + ', added ' + dayText(keep.CreatedDate) + ', and ' + gone.Name + ', added ' + dayText(gone.CreatedDate) + '.',
            After__c = 'One record: the one added ' + dayText(keep.CreatedDate) + ' stays. '
                + (taken.isEmpty() ? 'It keeps its own name and contact details. ' : 'From the other record it takes the ' + String.join(taken, ', ') + '. ')
                + 'Everything attached to the other record moves to it (' + n + ' record' + (n == 1 ? '' : 's') + ', plus anything only the safety team sees).',
            Evidence__c = 'What matches: ' + String.join(matched, ', ') + '. Both records are side by side on the merge page.',
            Recovery_Path__c = 'A copy of both records is saved before the merge. "Undo this merge" on the merge page brings the other record back with what was attached to it.',
            Touches__c = n + 2);
        insert r;
        WCF_Merge__c m = new WCF_Merge__c(Status__c = ASKED, Request__c = r.Id, Keep_Id__c = keepId, Gone_Id__c = goneId, Keep_Name__c = keep.Name, Gone_Name__c = gone.Name,
            Picks__c = JSON.serialize(settled), Seen__c = seen);
        insert m;
        return m.Id;
    }
    static String dayText(Datetime t) { return t.format('MMMM d, yyyy', TZ); }

    // ── carrying it out ─────────────────────────────────────────────────────

    public static WCF_Merge__c load(Id mid, Boolean lockRow) {
        List<WCF_Merge__c> found = Database.query('SELECT Id, Name, Status__c, Request__c, Request__r.Status__c, Request__r.Expires_On__c, Request__r.Requested_By__c, '
            + 'Request__r.Authority__c, Keep_Id__c, Gone_Id__c, Keep_Name__c, Gone_Name__c, Picks__c, Seen__c, Copy__c, Rows__c, Extra__c, Result__c, Merged_On__c, Merged_By__c, '
            + 'Merged_By__r.Name, Undone_On__c, Undone_By__r.Name, Undo_Reason__c, CreatedDate, CreatedBy.Name FROM WCF_Merge__c WHERE Id = :mid' + (lockRow ? ' FOR UPDATE' : ''));
        return found.isEmpty() ? null : found[0];
    }

    /** Where one merge stands: waiting, approved, expired, declined, withdrawn, board, merged or undone. */
    public static String stateOf(WCF_Merge__c m) {
        if (m.Status__c == MERGED) return 'merged';
        if (m.Status__c == UNDONE) return 'undone';
        String s = m.Request__r == null ? null : m.Request__r.Status__c;
        if (s == WCF_Approvals.WAITING) return 'waiting';
        if (s == WCF_Approvals.BOARD) return 'board';
        if (s == WCF_Approvals.APPROVED) return m.Request__r.Expires_On__c != null && m.Request__r.Expires_On__c < Date.today() ? 'expired' : 'approved';
        return s == WCF_Approvals.DECLINED ? 'declined' : 'withdrawn';
    }

    /** The person who asked, or whoever may decide it: the one the Decision Authority table names, or any admin when it says so. */
    static Boolean actor(WCF_Merge__c m) {
        Id me = UserInfo.getUserId();
        if (m.Request__r == null) return false;
        if (m.Request__r.Requested_By__c == me) return true;
        for (WCF_Decision_Authority__c a : [SELECT Approver__c, Alternate__c, Any_Admin__c FROM WCF_Decision_Authority__c WHERE Id = :m.Request__r.Authority__c])
            if (WCF_Approvals.decides(a, m.Request__r.Requested_By__c, me)) return true;
        return false;
    }
    public static Boolean canMerge(WCF_Merge__c m) { return stateOf(m) == 'approved' && actor(m); }
    public static Boolean canUndo(WCF_Merge__c m) {
        return m.Status__c == MERGED && (actor(m) || m.Merged_By__c == UserInfo.getUserId() || FeatureManagement.checkPermission('WCF_Super_Admin'));
    }

    /** Merges the approved pair. Everything below is one transaction: no copy, no merge. */
    public static void run(Id mid) {
        WCF_Merge__c m = load(mid, true);
        if (m == null) throw stop('not_found');
        String state = stateOf(m);
        if (state == 'merged' || state == 'undone') throw stop('already_done');
        if (state == 'expired') throw stop('expired');
        if (state != 'approved') throw stop('not_approved');
        if (!actor(m)) throw stop('not_yours');
        Id keepId = m.Keep_Id__c, goneId = m.Gone_Id__c;
        Map<Id, Contact> p = people(keepId, goneId, true);
        Contact keep = p.get(keepId), gone = p.get(goneId);
        if (fingerprint(keep, gone) != m.Seen__c) throw stop('changed_since');
        String no = refusal(keep, gone, mid, anchors(keep, gone));
        if (no != null) throw stop(no);

        // The copy from before.
        List<Row> rows = attached(goneId);
        String copy = JSON.serialize(new Map<String, Object>{ 'keep' => keep, 'gone' => gone });
        String ids = JSON.serialize(byKey(rows));
        String extra = JSON.serialize(extras(keep, gone, rows));
        if (copy.length() > LONG_TEXT || ids.length() > LONG_TEXT || extra.length() > LONG_TEXT) throw stop('too_many_records');

        List<String> full = new List<String>();
        Map<String, Object> ch = changes(keep, gone, picksOf(m), full);
        Contact master = new Contact(Id = keepId);
        for (String f : ch.keySet()) if (f != STUDY) master.put(f, ch.get(f));
        moving = true;
        WCF_ProgramRemoval.applying = true;
        try {
            // The approval is used up first: Salesforce's own rules check who is doing this and that it hasn't run out.
            update new WCF_Approval_Request__c(Id = m.Request__c, Status__c = WCF_Approvals.DONE, Done_Evidence__c = 'Merged in the app: ' + m.Name + '.');
            Database.MergeResult res = Database.merge(master, goneId, false);
            if (!res.isSuccess()) {
                System.debug(LoggingLevel.ERROR, 'WCF_PersonMerge: ' + res.getErrors());
                throw stop('merge_failed');
            }
            // The study number can be on one person only, so it moves once the other record is gone.
            if (has(STUDY) && blank(val(keep, STUDY)) && !blank(val(gone, STUDY))) {
                Contact s = new Contact(Id = keepId);
                s.put(STUDY, val(gone, STUDY));
                update s;
                ch.put(STUDY, val(gone, STUDY));
            }
            WCF_CohortSeats.rekey(new Set<Id>{ keepId });
        } finally {
            moving = false;
            WCF_ProgramRemoval.applying = false;
        }
        Set<String> track = new Set<String>(ch.keySet());
        track.addAll(SYNCED);
        update new WCF_Merge__c(Id = mid, Status__c = MERGED, Merged_On__c = System.now(), Merged_By__c = UserInfo.getUserId(), Copy__c = copy, Rows__c = ids, Extra__c = extra,
            Result__c = JSON.serialize(new Map<String, Object>{ 'after' => fieldsOf(keepId, track), 'fields' => new List<String>(ch.keySet()), 'moved' => visible(rows), 'full' => full }));
    }
    public static Map<String, String> picksOf(WCF_Merge__c m) { return (Map<String, String>) JSON.deserialize(m.Picks__c, Map<String, String>.class); }

    static Map<String, List<Id>> byKey(List<Row> rows) {
        Map<String, List<Id>> out = new Map<String, List<Id>>();
        for (Row r : rows) { if (!out.containsKey(r.key())) out.put(r.key(), new List<Id>()); out.get(r.key()).add(r.recordId); }
        return out;
    }
    static Contact fieldsOf(Id cid, Set<String> fields) {
        List<String> f = new List<String>{ 'Id' };
        for (String x : fields) if (has(x)) f.add(x);
        return (Contact) Database.query('SELECT ' + String.join(f, ', ') + ' FROM Contact WHERE Id = :cid')[0];
    }

    /** What Salesforce changes beside the attached records: a sign-up for an event both were on, gifts' households, shared files. */
    static Map<String, Object> extras(Contact keep, Contact gone, List<Row> rows) {
        Map<String, List<Id>> ids = byKey(rows);
        // Both signed up for the same event: Salesforce keeps one of the two sign-ups, and it can be either one.
        Id keepId = keep.Id;
        Set<Id> campaigns = new Set<Id>();
        for (CampaignMember cm : [SELECT CampaignId FROM CampaignMember WHERE ContactId = :keepId LIMIT 2000]) campaigns.add(cm.CampaignId);
        List<SObject> dropped = new List<SObject>(), theirs = new List<SObject>();
        List<Id> mine = ids.get('CampaignMember.ContactId');
        if (mine != null && !campaigns.isEmpty()) {
            String q = 'SELECT ' + String.join(ownFields(CampaignMember.SObjectType, new List<String>{ 'Id', 'CampaignId', 'Status' }), ', ') + ' FROM CampaignMember WHERE CampaignId IN :campaigns AND ';
            dropped = Database.query(q + 'Id IN :mine');
            campaigns.clear();
            for (SObject cm : dropped) campaigns.add((Id) cm.get('CampaignId'));
            if (!campaigns.isEmpty()) theirs = Database.query(q + 'ContactId = :keepId');
        }
        // Gifts and recurring gifts follow the person to the other household.
        Map<Id, Id> accounts = new Map<Id, Id>();
        Id home = gone.AccountId, goneId = gone.Id;
        for (Opportunity o : [SELECT Id, AccountId FROM Opportunity WHERE npsp__Primary_Contact__c = :goneId OR (AccountId = :home AND AccountId != null) LIMIT 2000]) accounts.put(o.Id, o.AccountId);
        for (npe03__Recurring_Donation__c d : [SELECT Id, npe03__Organization__c FROM npe03__Recurring_Donation__c WHERE npe03__Contact__c = :goneId LIMIT 500]) accounts.put(d.Id, d.npe03__Organization__c);
        // Files only the other record had.
        Set<Id> files = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :goneId LIMIT 1000]) files.add(l.ContentDocumentId);
        if (!files.isEmpty()) for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :keepId AND ContentDocumentId IN :files]) files.remove(l.ContentDocumentId);
        return new Map<String, Object>{ 'dropped' => dropped, 'theirs' => theirs, 'accounts' => accounts, 'files' => new List<Id>(files), 'keepHome' => keep.AccountId };
    }

    /** The given fields and every custom field that is typed in, not worked out. */
    static List<String> ownFields(Schema.SObjectType t, List<String> start) {
        List<String> out = new List<String>(start);
        for (Schema.SObjectField f : t.getDescribe().fields.getMap().values()) {
            Schema.DescribeFieldResult d = f.getDescribe();
            if (d.isCustom() && !d.isCalculated() && !d.isAutoNumber() && !out.contains(d.getName())) out.add(d.getName());
        }
        return out;
    }

    // ── taking it back ──────────────────────────────────────────────────────

    /** Counts for the person who asked for the undo. "left" says what has to be put right by hand. */
    public class Undone {
        public Integer moved = 0;
        /** The person came back under a new Id, because the recycle bin had been emptied. */
        public Boolean remade = false;
        public Map<String, Integer> left = new Map<String, Integer>();
        /** Fields on the kept record that were changed after the merge, so they stay as they are now. */
        public List<String> kept = new List<String>();
        /** Fields left empty on a remade record, because filling them would invite the person or open a follow-up. */
        public List<String> notFilled = new List<String>();
        /** Salesforce's own words for what it refused, kept with the merge for whoever looks into it. */
        public List<String> errors = new List<String>();
        public void failed(String key, List<Database.Error> es) {
            left.put(key, (left.containsKey(key) ? left.get(key) : 0) + 1);
            if (errors.size() < 10) errors.add(key + ': ' + (es.isEmpty() ? '' : es[0].getMessage().left(200)));
        }
    }

    public static void undo(Id mid, String reason) {
        WCF_Merge__c m = load(mid, true);
        if (m == null) throw stop('not_found');
        if (m.Status__c != MERGED) throw stop('not_merged');
        if (!canUndo(m)) throw stop('not_yours');
        Map<String, Object> copy = (Map<String, Object>) JSON.deserializeUntyped(m.Copy__c);
        Contact was = (Contact) JSON.deserialize(JSON.serialize(copy.get('keep')), Contact.class), gone = (Contact) JSON.deserialize(JSON.serialize(copy.get('gone')), Contact.class);
        if (ownCopy(was) || ownCopy(gone)) throw stop('own_record');
        Id keepId = m.Keep_Id__c;
        if ([SELECT COUNT() FROM Contact WHERE Id = :keepId] == 0) throw stop('kept_is_gone');
        Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(m.Result__c);
        Contact after = (Contact) JSON.deserialize(JSON.serialize(result.get('after')), Contact.class);
        Undone u = new Undone();
        moving = true;
        WCF_ProgramRemoval.applying = true;
        try {
            restoreKept(keepId, was, after, result, u);
            Id back = bringBack(gone, u);
            Map<String, List<Id>> rows = (Map<String, List<Id>>) JSON.deserialize(m.Rows__c, Map<String, List<Id>>.class);
            Map<String, Object> extra = (Map<String, Object>) JSON.deserializeUntyped(m.Extra__c);
            bothSignedUp(rows, extra, keepId, back, u);
            putBack(rows, keepId, back, u);
            putBackExtras(extra, keepId, back, u);
            WCF_CohortSeats.rekey(new Set<Id>{ keepId, back });
            result.put('undo', new Map<String, Object>{ 'moved' => u.moved, 'remade' => u.remade, 'left' => u.left, 'kept' => u.kept, 'notFilled' => u.notFilled, 'errors' => u.errors });
            update new WCF_Merge__c(Id = mid, Status__c = UNDONE, Undone_On__c = System.now(), Undone_By__c = UserInfo.getUserId(), Undo_Reason__c = reason, Gone_Id__c = back,
                Result__c = JSON.serialize(result));
        } finally {
            moving = false;
            WCF_ProgramRemoval.applying = false;
        }
    }
    /** The signed-in user's own record, told from the saved copy (the other record is gone, so it can't be looked up). */
    static Boolean ownCopy(Contact c) {
        return WCF_AppSafety.isOwn(c.Id) || val(c, 'WCF_Staff_User__c') == UserInfo.getUserId() || (c.Email != null && c.Email.equalsIgnoreCase(UserInfo.getUserEmail()));
    }

    /** The kept record's fields as they were, except any that someone changed after the merge. */
    static void restoreKept(Id keepId, Contact was, Contact after, Map<String, Object> result, Undone u) {
        Set<String> fields = new Set<String>(SYNCED);
        for (Object f : (List<Object>) result.get('fields')) fields.add((String) f);
        Contact current = fieldsOf(keepId, fields), fix = new Contact(Id = keepId);
        Boolean touched = false;
        for (String f : fields) {
            if (!has(f) || val(was, f) == val(after, f)) continue;
            if (val(current, f) != val(after, f)) { if (val(current, f) != val(was, f)) u.kept.add(f); continue; }
            fix.put(f, val(was, f));
            touched = true;
        }
        if (touched) Database.update(fix, pastDuplicates(true));
    }

    /** Two records an undo separates look alike by nature, so a duplicate rule that warns must not refuse either one. One set to Block still does. */
    static Database.DMLOptions pastDuplicates(Boolean allOrNone) {
        Database.DMLOptions o = new Database.DMLOptions();
        o.DuplicateRuleHeader.allowSave = true;
        o.optAllOrNone = allOrNone;
        return o;
    }

    /** The other person: undeleted, or made again from the copy when Salesforce no longer has them. */
    static Id bringBack(Contact gone, Undone u) {
        if ([SELECT COUNT() FROM Contact WHERE Id = :gone.Id] > 0) return gone.Id;   // someone restored them by hand already
        Database.UndeleteResult r = Database.undelete(gone.Id, false);
        if (r.isSuccess()) return gone.Id;
        u.remade = true;
        Set<String> skip = new Set<String>{ 'Id', 'Name', 'CreatedDate', 'CreatedById', 'npsp__Current_Address__c', 'npsp__Batch__c', 'npsp__Primary_Affiliation__c',
            'npo02__Household__c', 'ReportsToId', 'EmailBouncedReason', 'EmailBouncedDate' };
        Set<String> quiet = new Set<String>{ STATUS, 'Interested_in_Volunteering__c', 'Volunteer_Area_of_Interest__c' };
        Contact c = new Contact();
        Map<String, Object> filled = gone.getPopulatedFieldsAsMap();
        for (String f : filled.keySet()) {
            if (skip.contains(f) || blank(filled.get(f)) || f.startsWith('npo02__')) continue;
            if (quiet.contains(f)) { if (filled.get(f) != false) u.notFilled.add(f); continue; }
            try { c.put(f, filled.get(f)); } catch (SObjectException e) { continue; }   // Salesforce's own, such as when the record was made
        }
        Id home = c.AccountId;
        if (home != null && [SELECT COUNT() FROM Account WHERE Id = :home] == 0) c.AccountId = null;
        Database.SaveResult s = Database.insert(c, pastDuplicates(false));
        if (!s.isSuccess()) {
            System.debug(LoggingLevel.ERROR, 'WCF_PersonMerge remake: ' + s.getErrors());
            throw stop('undo_failed');
        }
        return s.getId();
    }

    static void putBack(Map<String, List<Id>> rows, Id keepId, Id back, Undone u) {
        // The ones made again first: a relationship's other half goes away with it.
        for (String key : rows.keySet()) if (REMAKE.contains(key)) remake(key, rows.get(key), keepId, back, u);
        for (String key : rows.keySet()) {
            if (REMAKE.contains(key) || key == FILES_KEY) continue;
            String o = key.substringBefore('.'), f = key.substringAfter('.');
            List<Id> ids = rows.get(key);
            List<SObject> move = new List<SObject>();
            // Only what still hangs on the kept record: anything moved elsewhere since stays there.
            for (SObject r : Database.query('SELECT Id FROM ' + o + ' WHERE Id IN :ids AND ' + f + ' = :keepId')) {
                r.put(f, back);
                move.add(r);
            }
            if (move.isEmpty()) continue;
            for (Database.SaveResult s : Database.update(move, false)) if (s.isSuccess()) u.moved++; else u.failed(key, s.getErrors());
        }
    }

    /** Copies each record onto the person who is back, then removes the one on the kept record. */
    static void remake(String key, List<Id> ids, Id keepId, Id back, Undone u) {
        String o = key.substringBefore('.'), f = key.substringAfter('.');
        Schema.SObjectType t = ids[0].getSObjectType();
        List<String> start = new List<String>{ 'Id', f };
        if (o == 'CampaignMember') start.addAll(new List<String>{ 'CampaignId', 'Status' });
        if (o == 'Note') start.addAll(new List<String>{ 'Title', 'Body', 'IsPrivate' });
        if (o == 'Attachment') start.addAll(new List<String>{ 'Name', 'ContentType', 'Description', 'IsPrivate', 'BodyLength' });
        List<SObject> found = Database.query('SELECT ' + String.join(ownFields(t, start), ', ') + ' FROM ' + o + ' WHERE Id IN :ids AND ' + f + ' = :keepId');
        List<SObject> add = new List<SObject>(), old = new List<SObject>();
        Integer bytes = 0;
        for (SObject r : found) {
            SObject n = t.newSObject();
            for (String x : r.getPopulatedFieldsAsMap().keySet()) if (x != 'Id' && x != 'BodyLength' && x != 'npe4__ReciprocalRelationship__c') n.put(x, r.get(x));
            n.put(f, back);
            if (o == 'Attachment') {
                bytes += (Integer) r.get('BodyLength');
                if (bytes > 2000000) { u.failed(key, new List<Database.Error>()); continue; }   // too big to copy in one go: it stays on the kept record
                Id aid = r.Id;
                n.put('Body', [SELECT Body FROM Attachment WHERE Id = :aid].Body);
            }
            add.add(n);
            old.add(r);
        }
        if (!add.isEmpty()) {
            List<Database.SaveResult> res = Database.insert(add, false);
            List<SObject> remove = new List<SObject>();
            for (Integer i = 0; i < res.size(); i++) {
                if (res[i].isSuccess()) { u.moved++; remove.add(old[i]); } else u.failed(key, res[i].getErrors());
            }
            Database.delete(remove, false);
        }
    }

    /** Events both were signed up for: each gets their own sign-up back, whichever of the two Salesforce kept. */
    static void bothSignedUp(Map<String, List<Id>> rows, Map<String, Object> x, Id keepId, Id back, Undone u) {
        Map<Id, CampaignMember> dropped = signUps(x.get('dropped')), theirs = signUps(x.get('theirs'));
        if (dropped.isEmpty()) return;
        // These are settled here, so the rest of the sign-ups can simply move.
        List<Id> rest = new List<Id>();
        for (Id i : rows.get('CampaignMember.ContactId')) {
            Boolean both = false;
            for (CampaignMember cm : dropped.values()) if (cm.Id == i) both = true;
            if (!both) rest.add(i);
        }
        if (rest.isEmpty()) rows.remove('CampaignMember.ContactId'); else rows.put('CampaignMember.ContactId', rest);

        Set<Id> events = dropped.keySet();
        Map<Id, CampaignMember> held = new Map<Id, CampaignMember>();
        Set<Id> already = new Set<Id>();
        for (SObject r : Database.query('SELECT ContactId, ' + String.join(ownFields(CampaignMember.SObjectType, new List<String>{ 'Id', 'CampaignId', 'Status' }), ', ')
                + ' FROM CampaignMember WHERE CampaignId IN :events AND ContactId IN (:keepId, :back)')) {
            CampaignMember cm = (CampaignMember) r;
            if (cm.ContactId == back) already.add(cm.CampaignId); else held.put(cm.CampaignId, cm);
        }
        List<CampaignMember> fix = new List<CampaignMember>(), add = new List<CampaignMember>();
        for (Id e : events) {
            CampaignMember gone = dropped.get(e), kept = theirs.get(e), cur = held.get(e);
            // The kept record is holding the other person's sign-up, unchanged since: give it its own again.
            if (kept != null && cur != null && !sameSignUp(cur, kept) && sameSignUp(cur, gone)) {
                fix.add(copyOf(kept, new CampaignMember(Id = cur.Id)));
            }
            if (already.contains(e)) u.moved++; else add.add(copyOf(gone, new CampaignMember(ContactId = back, CampaignId = e)));
        }
        if (!fix.isEmpty()) for (Database.SaveResult s : Database.update(fix, false)) if (!s.isSuccess()) u.failed('CampaignMember.ContactId', s.getErrors());
        if (!add.isEmpty()) for (Database.SaveResult s : Database.insert(add, false)) if (s.isSuccess()) u.moved++; else u.failed('CampaignMember.ContactId', s.getErrors());
    }
    static Map<Id, CampaignMember> signUps(Object saved) {
        Map<Id, CampaignMember> out = new Map<Id, CampaignMember>();
        for (Object o : (List<Object>) saved) {
            CampaignMember cm = (CampaignMember) JSON.deserialize(JSON.serialize(o), CampaignMember.class);
            out.put(cm.CampaignId, cm);
        }
        return out;
    }
    static List<String> SIGN_UP_FIELDS { get { if (SIGN_UP_FIELDS == null) SIGN_UP_FIELDS = ownFields(CampaignMember.SObjectType, new List<String>{ 'Status' }); return SIGN_UP_FIELDS; } set; }
    static CampaignMember copyOf(CampaignMember saved, CampaignMember onto) {
        for (String f : SIGN_UP_FIELDS) onto.put(f, saved.get(f));
        return onto;
    }
    static Boolean sameSignUp(CampaignMember a, CampaignMember b) {
        for (String f : SIGN_UP_FIELDS) if (a.get(f) != b.get(f)) return false;
        return true;
    }

    static void putBackExtras(Map<String, Object> x, Id keepId, Id back, Undone u) {
        // Gifts and recurring gifts back to the household they were on.
        Map<String, Object> accounts = (Map<String, Object>) x.get('accounts');
        Id home = [SELECT AccountId FROM Contact WHERE Id = :keepId].AccountId, before = (Id) x.get('keepHome');
        Set<Id> opps = new Set<Id>(), recurring = new Set<Id>();
        for (String i : accounts.keySet()) if (Id.valueOf(i).getSObjectType() == Opportunity.SObjectType) opps.add(i); else recurring.add(i);
        List<SObject> move = new List<SObject>();
        for (Opportunity o : [SELECT Id, AccountId FROM Opportunity WHERE Id IN :opps AND (AccountId = :home OR AccountId = :before)]) {
            Id was = (Id) accounts.get(o.Id);
            if (was != null && o.AccountId != was) move.add(new Opportunity(Id = o.Id, AccountId = was));
        }
        for (npe03__Recurring_Donation__c d : [SELECT Id, npe03__Organization__c FROM npe03__Recurring_Donation__c WHERE Id IN :recurring AND (npe03__Organization__c = :home OR npe03__Organization__c = :before)]) {
            Id was = (Id) accounts.get(d.Id);
            if (was != null && d.npe03__Organization__c != was) move.add(new npe03__Recurring_Donation__c(Id = d.Id, npe03__Organization__c = was));
        }
        if (!move.isEmpty()) for (Database.SaveResult s : Database.update(move, false)) if (!s.isSuccess()) u.failed('Opportunity.AccountId', s.getErrors());
        // Files only the other record had: back on that person, off the kept one.
        List<Id> files = (List<Id>) JSON.deserialize(JSON.serialize(x.get('files')), List<Id>.class);
        if (files.isEmpty()) return;
        Set<Id> there = new Set<Id>();
        List<ContentDocumentLink> add = new List<ContentDocumentLink>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :back AND ContentDocumentId IN :files]) there.add(l.ContentDocumentId);
        for (ContentDocument d : [SELECT Id FROM ContentDocument WHERE Id IN :files]) if (!there.contains(d.Id)) add.add(new ContentDocumentLink(ContentDocumentId = d.Id, LinkedEntityId = back, ShareType = 'V'));
        Integer lost = 0;
        if (!add.isEmpty()) for (Database.SaveResult s : Database.insert(add, false)) if (!s.isSuccess()) { lost++; u.failed(FILES_KEY, s.getErrors()); }
        if (lost > 0) return;   // never take a file off the kept record unless the other person has it
        List<ContentDocumentLink> off = [SELECT Id FROM ContentDocumentLink WHERE LinkedEntityId = :keepId AND ContentDocumentId IN :files];
        if (!off.isEmpty()) delete off;
        u.moved += files.size() - lost;
    }

    /** Every merge this person was in, on either side, newest first. */
    public static List<WCF_Merge__c> about(Id cid) {
        return [SELECT Id, Name, Status__c, Request__r.Status__c, Request__r.Expires_On__c, Keep_Id__c, Gone_Id__c, Keep_Name__c, Gone_Name__c, Merged_On__c, Undone_On__c, CreatedDate
            FROM WCF_Merge__c WHERE Keep_Id__c = :cid OR Gone_Id__c = :cid ORDER BY CreatedDate DESC LIMIT 20];
    }
    /** True when this approval belongs to a merge the app carries out, so it can't be marked done by hand. */
    public static Boolean ownsRequest(Id requestId) { return [SELECT COUNT() FROM WCF_Merge__c WHERE Request__c = :requestId] > 0; }
    /** Is one of the two records in this request the signed-in person's own? */
    public static Boolean isAboutMe(Id requestId) {
        for (WCF_Merge__c m : [SELECT Keep_Id__c, Gone_Id__c FROM WCF_Merge__c WHERE Request__c = :requestId])
            if (WCF_AppSafety.isOwn((Id) m.Keep_Id__c) || WCF_AppSafety.isOwn((Id) m.Gone_Id__c)) return true;
        return false;
    }

    // ── for the approvals queue ─────────────────────────────────────────────

    /** The merges behind these approval requests, by request. */
    public static Map<Id, Id> forRequests(Set<Id> requestIds) {
        Map<Id, Id> out = new Map<Id, Id>();
        for (WCF_Merge__c m : [SELECT Id, Request__c FROM WCF_Merge__c WHERE Request__c IN :requestIds LIMIT 2000]) out.put(m.Request__c, m.Id);
        return out;
    }

    // ── for WCF_AppMerge ────────────────────────────────────────────────────

    /** Everything the compare page shows about a pair that is not merged yet. */
    public static Map<String, Object> compare(Id keepId, Id goneId, Map<String, String> picks, Id except) {
        Map<Id, Contact> p = people(keepId, goneId, false);
        Contact keep = p.get(keepId), gone = p.get(goneId);
        List<String> full = new List<String>();
        Map<String, Object> ch = changes(keep, gone, picks, full);
        Map<String, List<String>> an = anchors(keep, gone);
        String no = refusal(keep, gone, except, an);
        List<String> carries = new List<String>();
        Set<String> chosen = new Set<String>();
        for (String k : CHOICES) chosen.addAll(GROUPS.get(k));
        for (String f : ch.keySet()) if (!chosen.contains(f)) carries.add(label(f));
        if (has(STUDY) && blank(val(keep, STUDY)) && !blank(val(gone, STUDY))) carries.add(label(STUDY));
        return new Map<String, Object>{
            'keep' => side(keep, attached(keepId, KINDS.keySet())), 'gone' => side(gone, attached(goneId, KINDS.keySet())), 'rows' => compared(keep, gone, picks), 'why' => why(keep, gone),
            'refusal' => no, 'openId' => no == 'already_asked' ? openMerge(new Set<Id>{ keepId, goneId }, except) : null, 'keepReasons' => an.get('keep'), 'goneReasons' => an.get('gone'),
            'warnings' => warnings(keep, gone, ch, full), 'carries' => carries, 'seen' => fingerprint(keep, gone)
        };
    }

    static Map<String, Object> side(Contact c, List<Row> rows) {
        List<String> no = new List<String>();
        for (String f : NO_CONTACT) if (yes(c, f)) no.add(f);
        return new Map<String, Object>{
            'id' => c.Id, 'name' => c.Name, 'added' => dayEt(c.CreatedDate), 'source' => fact(c, 'LeadSource'), 'imported' => imported(c), 'status' => fact(c, STATUS),
            'participation' => fact(c, PARTICIPATION),
            'consent' => fact(c, 'Research_Consent_Withdrawn__c') != null ? 'Withdrawn' : fact(c, 'Research_Consent__c'),
            'volunteer' => fact(c, 'GW_Volunteers__Volunteer_Status__c'), 'noContact' => no, 'counts' => kinds(rows)
        };
    }
    /** A field as the signed-in person may see it: nothing when their own access leaves it out. */
    public static String fact(Contact c, String f) { return has(f) && CONTACT_FIELDS.get(f.toLowerCase()).getDescribe().isAccessible() ? text(c, f) : null; }

    public static List<Object> compared(Contact keep, Contact gone, Map<String, String> picks) {
        List<Object> out = new List<Object>();
        for (String k : CHOICES) {
            String a = shown(k, keep), b = shown(k, gone);
            if ((a == null && b == null) || !CONTACT_FIELDS.get(GROUPS.get(k)[0].toLowerCase()).getDescribe().isAccessible()) continue;
            Boolean same = a == null || b == null ? false : k == 'mobile' || k == 'home' || k == 'work' ? digits(a) == digits(b) && digits(a) != null || a == b : plain(a) == plain(b);
            out.add(new Map<String, Object>{ 'key' => k, 'keep' => a, 'gone' => b, 'same' => same, 'pick' => side(k, keep, gone, picks) });
        }
        return out;
    }
    static String shown(String key, SObject c) {
        if (key == 'name') return ((text(c, 'FirstName') == null ? '' : text(c, 'FirstName') + ' ') + text(c, 'LastName')).trim();
        if (key == 'birthdate') return val(c, 'Birthdate') == null ? null : String.valueOf(val(c, 'Birthdate')).left(10);
        if (key == 'address') {
            if (text(c, 'MailingStreet') == null && text(c, 'MailingCity') == null && text(c, 'MailingPostalCode') == null) return null;
            List<String> parts = new List<String>();
            for (String f : new List<String>{ 'MailingStreet', 'MailingCity' }) if (text(c, f) != null) parts.add(text(c, f));
            String tail = ((text(c, 'MailingState') == null ? '' : text(c, 'MailingState') + ' ') + (text(c, 'MailingPostalCode') == null ? '' : text(c, 'MailingPostalCode'))).trim();
            if (tail != '') parts.add(tail);
            return String.join(parts, ', ');
        }
        return text(c, GROUPS.get(key)[0]);
    }
    /** The two people as they were before a merge, from the saved copy. */
    public static List<Contact> copied(WCF_Merge__c m) {
        Map<String, Object> copy = (Map<String, Object>) JSON.deserializeUntyped(m.Copy__c);
        return new List<Contact>{ (Contact) JSON.deserialize(JSON.serialize(copy.get('keep')), Contact.class), (Contact) JSON.deserialize(JSON.serialize(copy.get('gone')), Contact.class) };
    }
    public static String label(String field) { return has(field) ? CONTACT_FIELDS.get(field.toLowerCase()).getDescribe().getLabel() : field; }
}
