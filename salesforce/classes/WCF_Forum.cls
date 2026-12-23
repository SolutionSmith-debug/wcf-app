/**
 * WCF_Forum: the rules of the member community in the WCF web app, shared by the member side (WCF_MemberForum) and the
 * moderators' side (WCF_AppForum). Seth, Dec 20 2026: drop Mighty Networks; the community moves into the web app.
 *
 * Called "forum" in code because "community" already names the graduates' events and Give back (WCF_MemberCommunity).
 *
 * SPACES. A member posts and reads in at most two places, and each is exactly a list they are already on:
 *   Class      the people in their own class: the My class page's list (WCF_MemberApi.classmates).
 *   Graduates  everyone who has finished the course: the Graduates page's list (WCF_MemberApi.graduates).
 * A post shows to a member only while both they and its writer are on that list. Someone who withdraws, is taken out
 * of the program or has died is not listed, and nothing they wrote shows to other members.
 *
 * WHO MODERATES is not decided here. Whoever holds the custom permission WCF_Community_Moderator (permission set of the
 * same name, given on the app's Staff access page) moderates. No names in code. While nobody holds it, members can't
 * post, and the community can't be opened.
 *
 * HOW A WORRYING POST IS HANDLED is a setting, not code (WCF_Community_Setting__c, one record), because WCF has not
 * decided it yet (A.J.'s review, Dec 21 2026: moderators not named; "keyword flags assist, never replace, trained
 * human review"). With nothing saved the community is CLOSED, and when it is first opened every post waits until a
 * moderator has read it. A watch phrase only ever marks a post for a person to read closely and, if WCF chooses, holds
 * it until they have: it decides nothing about the person, opens no follow-up and tells no one by itself.
 *
 * Runs without sharing on purpose: posts are private records (no profile or permission set grants the objects), read
 * for a member only through WCF_MemberForum's checks and for staff only after WCF_AppForum's permission check.
 */
public without sharing class WCF_Forum {
    public static final String PERM = 'WCF_Community_Moderator';
    public static final String SUPER_PERM = 'WCF_Super_Admin';
    public static final String KEY = 'community';

    public static final String CLASS_SPACE = 'Class', GRADUATES = 'Graduates';
    public static final String WAITING = 'Waiting', SHOWN = 'Shown', HIDDEN = 'Hidden', REMOVED = 'Removed';
    public static final String HELD_REVIEW = 'Review first', HELD_WATCH = 'Watch phrase', HELD_REPORTED = 'Reported';
    public static final String REPORT_OPEN = 'Open', REPORT_CLOSED = 'Closed';

    public static final Integer POST_MAX = 2000, REPLY_MAX = 1000;
    /** Threads a page, newest activity first. The app keeps the same number (src/lib/forum.ts). */
    public static final Integer PAGE = 20;
    public static final Integer MAX_REPLIES = 2000;
    public static final Integer REPORTS_MAX = 5, PHRASES_MAX = 200, PHRASE_MAX = 80;

    /** What a member can say about someone else's post (the app's value => the picklist's). */
    public static final Map<String, String> REPORT_REASONS = new Map<String, String>{
        'safety' => 'Safety', 'unkind' => 'Unkind', 'private' => 'Private', 'other' => 'Other'
    };
    /** Why a moderator took a post down (the app's value => the picklist's). */
    public static final Map<String, String> HIDE_REASONS = new Map<String, String>{
        'unkind' => 'Unkind or disrespectful', 'private' => 'Private details', 'safety' => 'Safety concern',
        'off_topic' => 'Does not belong in this space', 'other' => 'Something else'
    };

    /** WCF_MemberApi's own lists (private there). WCF_ForumTest checks these stay the same as its. */
    public static final Set<String> IN_CLASS = new Set<String>{ 'Enrolled', 'Active', 'Completed' };
    public static final Set<String> GONE = new Set<String>{ 'Disqualified', 'Removed', 'Declined' };

    /**
     * The watch list until WCF saves its own: a starter list for WCF's safety lead to review and change on the app's
     * Member community page. Lower case, no punctuation but apostrophes. It only prompts a person to read a post.
     */
    public static final List<String> STARTER_PHRASES = new List<String>{
        'suicide', 'suicidal', 'kill myself', 'killing myself', 'end my life', 'take my own life', 'end it all',
        'want to die', 'wish i was dead', 'wish i were dead', 'better off dead', 'better off without me',
        'no reason to live', 'not worth living', 'can\'t go on', 'cant go on', 'hurt myself', 'harm myself', 'self harm',
        'overdose', 'goodbye forever'
    };

    /** Thrown to end a request with a status and a short code. */
    public class StopException extends Exception {
        public Integer status;
        public String code;
    }
    public static StopException stop(Integer status, String code) {
        StopException s = new StopException(code);
        s.status = status;
        s.code = code;
        return s;
    }

    // =========================== settings ===========================

    public class Config {
        public Boolean open = false, posting = true, reviewFirst = true, holdWatched = true, supportNote = true;
        public Integer reportsToHide = 1;
        public List<String> phrases = new List<String>();
        /** False = nothing saved yet: these are the built-in settings. */
        public Boolean saved = false;
        public String changedBy;
        public DateTime changedOn;
    }

    static Config cached;
    static List<User> mods;
    // Looked up once in a request: one member's spaces are asked for several times on the way to a reply or a report.
    static Map<Id, Boolean> outOf = new Map<Id, Boolean>();
    static Map<Id, List<Space>> spacesOf = new Map<Id, List<Space>>();
    /** Tests change settings, assignments and people mid-transaction: forget what was looked up. */
    @TestVisible static void reset() { cached = null; mods = null; outOf.clear(); spacesOf.clear(); }

    /** The saved settings, or the built-in ones: closed, every post read first, the starter watch list. */
    public static Config config() {
        if (cached != null) return cached;
        Config c = new Config();
        List<WCF_Community_Setting__c> rows = [SELECT Open__c, Posting__c, Review_First__c, Hold_Watched__c, Support_Note__c,
            Reports_To_Hide__c, Watch_Phrases__c, Changed_By__r.Name, Changed_On__c FROM WCF_Community_Setting__c WHERE Key__c = :KEY LIMIT 1];
        if (rows.isEmpty()) {
            c.phrases.addAll(STARTER_PHRASES);
        } else {
            WCF_Community_Setting__c r = rows[0];
            c.saved = true;
            c.open = r.Open__c == true;
            c.posting = r.Posting__c == true;
            c.reviewFirst = r.Review_First__c == true;
            c.holdWatched = r.Hold_Watched__c == true;
            c.supportNote = r.Support_Note__c == true;
            Integer n = r.Reports_To_Hide__c == null ? 1 : r.Reports_To_Hide__c.intValue();
            c.reportsToHide = Math.max(0, Math.min(REPORTS_MAX, n));
            c.phrases = phrases(r.Watch_Phrases__c == null ? new List<String>() : r.Watch_Phrases__c.split('\n'));
            c.changedBy = r.Changed_By__r == null ? null : r.Changed_By__r.Name;
            c.changedOn = r.Changed_On__c;
        }
        cached = c;
        return c;
    }

    /** Saves the settings as the signed-in user. The caller has already checked who that is. */
    public static void save(Config c) {
        WCF_Community_Setting__c row = new WCF_Community_Setting__c(Name = 'Community', Key__c = KEY, Open__c = c.open, Posting__c = c.posting,
            Review_First__c = c.reviewFirst, Hold_Watched__c = c.holdWatched, Support_Note__c = c.supportNote,
            Reports_To_Hide__c = c.reportsToHide, Watch_Phrases__c = String.join(c.phrases, '\n'),
            Changed_By__c = UserInfo.getUserId(), Changed_On__c = System.now());
        upsert row Key__c;
        cached = null;
    }

    /** Active staff who hold the moderator permission and can use the app, by name. Setup data, read in system mode. */
    public static List<User> moderators() {
        if (mods != null) return mods;
        Set<Id> permIds = new Map<Id, CustomPermission>([SELECT Id FROM CustomPermission WHERE DeveloperName = :PERM]).keySet();
        Set<Id> users = new Set<Id>();
        if (!permIds.isEmpty()) {
            for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment
                    WHERE PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId IN :permIds) LIMIT 500])
                users.add(a.AssigneeId);
        }
        Set<Id> appUsers = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment
                WHERE PermissionSet.Name = :WCF_AppStaff.APP_PERMSET AND AssigneeId IN :users]) appUsers.add(a.AssigneeId);
        mods = [SELECT Id, Name FROM User WHERE Id IN :appUsers AND IsActive = true ORDER BY Name LIMIT 500];
        return mods;
    }

    /** New posts and replies are being taken: open, switched on, and somebody moderates. */
    public static Boolean posting() {
        Config c = config();
        return c.open && c.posting && !moderators().isEmpty();
    }

    // =========================== text ===========================

    /** Plain text with its line breaks (two in a row at most) and nothing unprintable. Null when empty or too long. */
    public static String clean(Object raw, Integer max) {
        if (!(raw instanceof String)) return null;
        String s = ((String) raw).replace('\r\n', '\n').replace('\r', '\n')
            .replaceAll('[\\u0000-\\u0009\\u000B-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]', ' ').replaceAll('[ \\t]+', ' ')
            .replaceAll(' ?\\n ?', '\n').replaceAll('\\n{3,}', '\n\n').trim();
        return s.length() < 1 || s.length() > max ? null : s;
    }

    /** Lower case, with everything but letters, numbers and apostrophes turned into single spaces. */
    public static String plain(String s) {
        if (s == null) return '';
        return s.toLowerCase().replaceAll('[\\u2018\\u2019]', '\'').replaceAll('[^\\p{L}\\p{N}\' ]+', ' ').normalizeSpace();
    }

    /** A watch list as stored: each phrase plain, once, at most PHRASES_MAX of them. */
    public static List<String> phrases(List<String> raw) {
        List<String> out = new List<String>();
        Set<String> seen = new Set<String>();
        if (raw == null) return out;
        for (String r : raw) {
            String p = plain(r);
            if (p.length() < 2 || p.length() > PHRASE_MAX || seen.contains(p)) continue;
            seen.add(p);
            out.add(p);
            if (out.size() >= PHRASES_MAX) break;
        }
        return out;
    }

    /** Whether the text holds one of the phrases as whole words. A prompt for a person to read it: nothing more. */
    public static Boolean watched(String text, List<String> watch) {
        if (watch == null || watch.isEmpty()) return false;
        String t = ' ' + plain(text) + ' ';
        for (String p : watch) if (t.contains(' ' + p + ' ')) return true;
        return false;
    }

    // =========================== spaces ===========================

    public class Space {
        /** 'class' or 'graduates'. */
        public String kind;
        public Id cohortId;
        /** The class's name; null for graduates. */
        public String name;
        public Space(String kind, Id cohortId, String name) { this.kind = kind; this.cohortId = cohortId; this.name = name; }
        public String picklist() { return kind == 'class' ? CLASS_SPACE : GRADUATES; }
    }
    public static String kindOf(String picklist) { return picklist == CLASS_SPACE ? 'class' : 'graduates'; }

    /** null = no such Contact; true = taken out of the program (they see nothing, and nothing of theirs shows). */
    public static Boolean takenOut(Id cid) {
        if (outOf.containsKey(cid)) return outOf.get(cid);
        List<Contact> cs = [SELECT Interest_Status__c FROM Contact WHERE Id = :cid];
        Boolean gone = cs.isEmpty() ? null : GONE.contains(cs[0].Interest_Status__c);
        outOf.put(cid, gone);
        return gone;
    }

    /**
     * The member's class: an open one before a finished one, then the latest; never a Withdrawn enrollment. The same
     * choice as WCF_MemberApi.current (private there; WCF_ForumTest checks the two agree).
     */
    public static Program_Enrollment__c currentClass(Id cid) {
        Program_Enrollment__c best;
        for (Program_Enrollment__c pe : [SELECT Id, Status__c, Cohort__c, Cohort__r.Name, Cohort__r.Status__c
                FROM Program_Enrollment__c WHERE Contact__c = :cid AND Cohort__c != null AND Status__c != 'Withdrawn'
                ORDER BY Cohort__r.Start_Date__c DESC NULLS FIRST, CreatedDate DESC LIMIT 10]) {
            if (best == null) best = pe;
            if (pe.Status__c != 'Completed' && pe.Cohort__r.Status__c != 'Completed') return pe;
        }
        return best;
    }

    /** The spaces this member is in today: their class (if they are in one), then graduates (once they have finished). */
    public static List<Space> spacesFor(Id cid) {
        if (spacesOf.containsKey(cid)) return spacesOf.get(cid);
        List<Space> out = new List<Space>();
        spacesOf.put(cid, out);
        Boolean gone = takenOut(cid);
        if (gone == null || gone) return out;
        Program_Enrollment__c me = currentClass(cid);
        if (me != null && IN_CLASS.contains(me.Status__c)) out.add(new Space('class', me.Cohort__c, me.Cohort__r.Name));
        if (WCF_MemberApi.graduate(cid) == true) out.add(new Space('graduates', null, null));
        return out;
    }

    /** The member's own space of that kind (and class), or null when they aren't in it. */
    public static Space spaceFor(Id cid, String kind, Id cohortId) {
        for (Space s : spacesFor(cid)) if (s.kind == kind && s.cohortId == cohortId) return s;
        return null;
    }

    /** Of these writers, the ones a space's list still names: in that class, or finished, and not taken out. */
    public static Set<Id> listed(String kind, Id cohortId, Set<Id> writers) {
        Set<Id> out = new Set<Id>();
        if (writers == null || writers.isEmpty()) return out;
        if (kind == 'class') {
            for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c
                    WHERE Cohort__c = :cohortId AND Contact__c IN :writers AND Status__c IN :IN_CLASS
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false]) out.add(pe.Contact__c);
        } else {
            for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c
                    WHERE Contact__c IN :writers AND Cohort__c != null AND Status__c IN :IN_CLASS
                    AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed')
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false]) out.add(pe.Contact__c);
        }
        return out;
    }

    /** First name and the first letter of the last name: all another member ever sees of a writer. */
    public static Map<String, Object> person(Contact c) {
        String first = c == null || c.FirstName == null ? '' : c.FirstName.normalizeSpace();
        String last = c == null || c.LastName == null ? '' : c.LastName.normalizeSpace();
        if (String.isBlank(first)) return null;
        return new Map<String, Object>{ 'first' => first.left(40), 'initial' => last == '' ? null : last.left(1).toUpperCase() };
    }

    // =========================== writing ===========================

    /**
     * A new post or reply from a member, with the status the settings give it: waiting when every post is read first,
     * or when it matches a watch phrase and those are held; otherwise shown.
     */
    public static WCF_Community_Post__c fresh(Id author, Space s, Id parentId, String text, Config cfg) {
        Boolean watch = watched(text, cfg.phrases);
        Boolean hold = watch && cfg.holdWatched;
        Boolean wait = cfg.reviewFirst || hold;
        DateTime now = System.now();
        return new WCF_Community_Post__c(Author__c = author, Space__c = s.picklist(), Cohort__c = s.cohortId, Parent__c = parentId,
            Body__c = text, Status__c = wait ? WAITING : SHOWN, Held_For__c = !wait ? null : hold ? HELD_WATCH : HELD_REVIEW,
            Watch_Match__c = watch, Shown_On__c = wait ? null : now, Last_Activity__c = parentId == null ? now : null);
    }

    /** A thread moves to the top of its space when something under it becomes shown. */
    public static void touch(Id threadId) {
        if (threadId != null) update new WCF_Community_Post__c(Id = threadId, Last_Activity__c = System.now());
    }

    /** Closes a post's open reports. closer = the moderator whose decision closed them, or null when its writer took it back. */
    public static void closeReports(Id postId, Id closer) {
        List<WCF_Community_Report__c> open = [SELECT Id FROM WCF_Community_Report__c WHERE Post__c = :postId AND Status__c = :REPORT_OPEN LIMIT 200];
        for (WCF_Community_Report__c r : open) {
            r.Status__c = REPORT_CLOSED;
            r.Closed_By__c = closer;
            r.Closed_On__c = System.now();
        }
        if (!open.isEmpty()) update open;
    }

    // =========================== helpers ===========================

    public static Id idOf(Object raw, Schema.SObjectType t) {
        if (!(raw instanceof String)) return null;
        String s = (String) raw;
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    public static Id contactId(Object raw) { return idOf(raw, Contact.SObjectType); }
    public static Id postId(Object raw) { return idOf(raw, WCF_Community_Post__c.SObjectType); }
    public static Id cohortId(Object raw) { return idOf(raw, Cohort__c.SObjectType); }

    public static Map<String, Object> body(RestRequest req) {
        try {
            Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            return raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
        } catch (Exception e) { return null; }
    }
    /** A time as the app reads it (UTC, to the second). */
    public static String stamp(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    public static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    public static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
