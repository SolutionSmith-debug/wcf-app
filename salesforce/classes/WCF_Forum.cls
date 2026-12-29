/**
 * WCF_Forum: the rules of the member community in the WCF web app, shared by the member side (WCF_MemberForum) and the
 * moderators' side (WCF_AppForum). Seth, Dec 20 2026: drop Mighty Networks; the community moves into the web app.
 *
 * Called "forum" in code because "community" already names the graduates' events and Give back (WCF_MemberCommunity).
 *
 * SPACES. A member posts and reads only where they are on the list:
 *   Class      the people in their own class: the My class page's list (WCF_MemberApi.classmates).
 *   Graduates  everyone who has finished the course: the Graduates page's list (WCF_MemberApi.graduates). A post here
 *              can carry a topic.
 *   Group      the graduates who joined that group (WCF_Community_Membership__c), and are still graduates.
 * A post shows to a member only while both they and its writer are on that list. Someone who withdraws, is taken out
 * of the program or has died is not listed, and nothing they wrote shows to other members. Leaving a group takes what
 * they wrote there with them. Someone a member has blocked shows nothing to that member, and is never told.
 *
 * THE BOARD (Seth, Dec 24 2026: "an anonymous submission board where people can post anonymously. The back office should
 * still be able to see who posts") is one more space, for everyone in a class and every graduate, off until a super
 * admin switches it on. No member may be able to work out who wrote there, so its rules differ on purpose:
 *   - a post goes to the app without a name, photo or any handle to its writer, and with the day it was posted, not the time;
 *   - it carries no photo, topic or workout;
 *   - blocking someone changes nothing there, and a writer who leaves WCF's lists keeps showing: a post that went away
 *     with either would say whose it was. It goes when its writer takes it back or a moderator takes it down.
 * Moderators read and decide on it like any other post, without the name; WCF_AppForum gives them the name when they ask
 * for it, one post at a time, and the app logs that. The member terms and privacy notice say WCF staff can see it.
 *
 * A POST AND ITS REPLIES (Seth, Dec 24 2026: "a subject and then can open the post and see the full text and replies underneath, and
 * you can further reply"). Every reply names the post that started its thread (Parent__c), however deep it sits, so moderating,
 * notices and the order of a space work by thread. Reply_To__c is the reply it answers, or empty when it answers the post.
 *
 * TWO SPACES ONLY WCF WRITES IN (Seth and A.J., Dec 24 2026), "From WCF" and "The standard", are for everyone in a class and
 * everyone who has finished, and show once WCF has posted there. Spotlights, rewards, their photos and videos, and the
 * person's own yes are in WCF_ForumFeatures. COACHES AND ALUMNI OPEN TO BEING CONTACTED are in WCF_ForumContacts.
 * Members read "Alumni"; the space's kind and picklist value stay "graduates" and "Graduates".
 *
 * TOPICS AND GROUPS (Seth, Dec 23 2026: "with different topics and groups") are WCF_Community_Group__c records that a
 * moderator adds, renames and closes in the app. PRIVATE MESSAGES are in WCF_MemberMessages, NEW-THINGS NOTICES in
 * WCF_ForumNews. Messages, photos and email notices are each off until a super admin switches them on.
 *
 * WHO MODERATES is not decided here. Whoever holds the custom permission WCF_Community_Moderator (permission set of the
 * same name, given on the app's Staff access page) moderates. No names in code. While nobody holds it, members can't
 * post, and the community can't be opened.
 *
 * HOW A WORRYING POST IS HANDLED is a setting, not code (WCF_Community_Setting__c, one record), because WCF has not
 * decided it yet (A.J.'s review, Dec 21 2026: moderators not named; "keyword flags assist, never replace, trained
 * human review"). With nothing saved the community is CLOSED, and once opened a post shows right away (Seth, Dec 28 2026:
 * "Every post should not be read first. They should just go up."). One that matches a watch phrase shows too, and is on the
 * moderators' list until one of them has read it. WCF can still choose to hold those, or every post, until then. A phrase
 * decides nothing about the person, opens no follow-up and tells no one by itself.
 *
 * Runs without sharing on purpose: posts are private records (no profile or permission set grants the objects), read
 * for a member only through WCF_MemberForum's checks and for staff only after WCF_AppForum's permission check.
 */
public without sharing class WCF_Forum {
    public static final String PERM = 'WCF_Community_Moderator';
    public static final String SUPER_PERM = 'WCF_Super_Admin';
    public static final String KEY = 'community';

    public static final String CLASS_SPACE = 'Class', GRADUATES = 'Graduates', GROUP_SPACE = 'Group', BOARD = 'Board', WCF_SPACE = 'WCF', STANDARD = 'Standard';
    public static final String WAITING = 'Waiting', SHOWN = 'Shown', HIDDEN = 'Hidden', REMOVED = 'Removed';
    public static final String HELD_REVIEW = 'Review first', HELD_WATCH = 'Watch phrase', HELD_REPORTED = 'Reported', HELD_PHOTO = 'Photo', HELD_YES = 'Their yes';
    public static final String REPORT_OPEN = 'Open', REPORT_CLOSED = 'Closed';

    public static final String TOPIC = 'Topic', GROUP_KIND = 'Group';

    public static final Integer POST_MAX = 2000, REPLY_MAX = 1000, ALT_MAX = 200, GROUP_NAME_MAX = 60, ABOUT_MAX = 200;
    /** Threads a page, newest activity first. The app keeps the same number (src/lib/forum.ts). */
    public static final Integer PAGE = 20;
    public static final Integer MAX_REPLIES = 2000;
    /** The replies a member gets when they open one post, oldest first. The app says how many more there are. */
    public static final Integer THREAD_MAX = 500;
    public static final Integer REPORTS_MAX = 5, PHRASES_MAX = 200, PHRASE_MAX = 80, GROUPS_MAX = 60;
    /** The title of a photo's File, so staff who meet one in Salesforce know what it is. */
    /** The File's title once it is on a post, and until then: a File still called the second an hour later is cleared away. */
    public static final String PHOTO_TITLE = 'Community photo (WCF app)', LOOSE_TITLE = 'Community photo, not on a post yet (WCF app)';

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
        public Boolean open = false, posting = true, reviewFirst = false, holdWatched = false, supportNote = true;
        /** Private messages, photos in posts and the "something new" email: off until WCF switches them on. */
        public Boolean messages = false, photos = false, reviewPhotos = false, emailNotices = false;
        /** The space for posts without a name: off until WCF switches it on. */
        public Boolean board = false;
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
    static Map<Id, Set<Id>> blockedOf = new Map<Id, Set<Id>>();
    /** Tests change settings, assignments and people mid-transaction: forget what was looked up. */
    @TestVisible static void reset() { cached = null; mods = null; outOf.clear(); spacesOf.clear(); blockedOf.clear(); }

    /** The saved settings, or the built-in ones: closed, posts show right away once it is open, the starter watch list. */
    public static Config config() {
        if (cached != null) return cached;
        Config c = new Config();
        List<WCF_Community_Setting__c> rows = [SELECT Open__c, Posting__c, Review_First__c, Hold_Watched__c, Support_Note__c,
            Reports_To_Hide__c, Watch_Phrases__c, Messages__c, Photos__c, Review_Photos__c, Email_Notices__c, Board__c, Changed_By__r.Name, Changed_On__c FROM WCF_Community_Setting__c WHERE Key__c = :KEY LIMIT 1];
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
            c.messages = r.Messages__c == true;
            c.photos = r.Photos__c == true;
            c.reviewPhotos = r.Review_Photos__c != false;
            c.emailNotices = r.Email_Notices__c == true;
            c.board = r.Board__c == true;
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
            Messages__c = c.messages, Photos__c = c.photos, Review_Photos__c = c.reviewPhotos, Email_Notices__c = c.emailNotices, Board__c = c.board,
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
        users.retainAll(WCF_AppStaff.assigned(WCF_AppStaff.APP_PERMSET));
        mods = [SELECT Id, Name FROM User WHERE Id IN :users AND IsActive = true ORDER BY Name LIMIT 500];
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
        /** 'class', 'graduates', 'group', 'board', 'wcf' or 'standard'. */
        public String kind;
        /** The class (a Cohort) or the group; null for every other kind. */
        public Id key;
        /** The class's or group's name; null for every other kind. */
        public String name;
        public Space(String kind, Id key, String name) { this.kind = kind; this.key = key; this.name = name; }
        public String picklist() { return SPACE_NAMES.get(kind); }
        /** Only WCF writes here. */
        public Boolean wcfOnly() { return kind == 'wcf' || kind == 'standard'; }
        public Id cohortId() { return kind == 'class' ? key : null; }
        public Id groupId() { return kind == 'group' ? key : null; }
    }
    /** The words a request uses for a space => the picklist's. */
    static final Map<String, String> SPACE_NAMES = new Map<String, String>{ 'class' => CLASS_SPACE, 'graduates' => GRADUATES, 'group' => GROUP_SPACE, 'board' => BOARD, 'wcf' => WCF_SPACE, 'standard' => STANDARD };
    public static String kindOf(String picklist) {
        for (String k : SPACE_NAMES.keySet()) if (SPACE_NAMES.get(k) == picklist) return k;
        return 'graduates';
    }
    /** The class or group a post is in; null everywhere else (in the graduates' space Group__c is only its topic). */
    public static Id keyOf(WCF_Community_Post__c p) { return p.Space__c == CLASS_SPACE ? p.Cohort__c : p.Space__c == GROUP_SPACE ? p.Group__c : null; }
    /** The words a request uses for a space, checked: the kind, and the class or group Id that goes with it. */
    public static Space asked(Map<String, Object> b) {
        String kind = b.get('kind') instanceof String ? (String) b.get('kind') : null;
        Object cohort = b.get('cohort'), grp = b.get('group');
        Id key = kind == 'class' ? cohortId(cohort) : kind == 'group' ? groupId(grp) : null;
        if (!SPACE_NAMES.containsKey(kind) || (kind != 'class' && kind != 'group') != (key == null)
            || (kind != 'class' && cohort != null) || (kind != 'group' && grp != null)) throw stop(400, 'bad_request');
        return new Space(kind, key, null);
    }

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

    /** The spaces this member is in today: their class (if they are in one), then graduates and the groups they joined (once they have finished), then the two WCF writes in and the board (when it is on) for anyone in either. */
    public static List<Space> spacesFor(Id cid) {
        if (spacesOf.containsKey(cid)) return spacesOf.get(cid);
        List<Space> out = new List<Space>();
        spacesOf.put(cid, out);
        Boolean gone = takenOut(cid);
        if (gone == null || gone) return out;
        Program_Enrollment__c me = currentClass(cid);
        if (me != null && IN_CLASS.contains(me.Status__c)) out.add(new Space('class', me.Cohort__c, me.Cohort__r.Name));
        if (WCF_MemberApi.graduate(cid) == true) {
            out.add(new Space('graduates', null, null));
            Set<Id> seen = new Set<Id>();
            for (WCF_Community_Membership__c m : [SELECT Group__c, Group__r.Name FROM WCF_Community_Membership__c
                    WHERE Member__c = :cid AND Group__r.Active__c = true AND Group__r.Kind__c = :GROUP_KIND ORDER BY Group__r.Name LIMIT 200])
                if (seen.add(m.Group__c)) out.add(new Space('group', m.Group__c, m.Group__r.Name));
        }
        if (!out.isEmpty()) {
            out.add(new Space('wcf', null, null));
            out.add(new Space('standard', null, null));
            if (config().board) out.add(new Space('board', null, null));
        }
        return out;
    }

    /** The member's own space of that kind (and class or group), or null when they aren't in it. */
    public static Space spaceFor(Id cid, String kind, Id key) {
        for (Space s : spacesFor(cid)) if (s.kind == kind && s.key == key) return s;
        return null;
    }

    /** Everyone this member has blocked. */
    public static Set<Id> blockedBy(Id cid) {
        if (!blockedOf.containsKey(cid)) {
            Set<Id> out = new Set<Id>();
            for (WCF_Community_Block__c x : [SELECT Blocked__c FROM WCF_Community_Block__c WHERE Blocker__c = :cid AND Blocked__c != null LIMIT 1000]) out.add(x.Blocked__c);
            blockedOf.put(cid, out);
        }
        return blockedOf.get(cid);
    }
    @TestVisible static void forgetBlocks() { blockedOf.clear(); }

    /** The writers whose posts show to this member: on the space's list, and not someone they blocked. On the board, all of them (see the top). */
    public static Set<Id> showing(Id cid, String kind, Id key, Set<Id> writers) {
        if (kind == 'board') return writers;
        Set<Id> out = listed(kind, key, writers);
        if (!out.isEmpty()) out.removeAll(blockedBy(cid));
        return out;
    }

    /** Of these writers, the ones a space's list still names: in that class or group, or finished (on the board: either), and not taken out. */
    public static Set<Id> listed(String kind, Id key, Set<Id> writers) {
        Set<Id> out = new Set<Id>();
        if (writers == null || writers.isEmpty()) return out;
        if (kind == 'class') {
            for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c
                    WHERE Cohort__c = :key AND Contact__c IN :writers AND Status__c IN :IN_CLASS
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false]) out.add(pe.Contact__c);
        } else if (kind == 'board') {
            for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c
                    WHERE Contact__c IN :writers AND Cohort__c != null AND Status__c IN :IN_CLASS
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false]) out.add(pe.Contact__c);
        } else {
            Set<Id> here = writers;
            if (kind == 'group') {
                here = new Set<Id>();
                for (WCF_Community_Membership__c m : [SELECT Member__c FROM WCF_Community_Membership__c WHERE Group__c = :key AND Member__c IN :writers]) here.add(m.Member__c);
                if (here.isEmpty()) return out;
            }
            for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c
                    WHERE Contact__c IN :here AND Cohort__c != null AND Status__c IN :IN_CLASS
                    AND (Status__c = 'Completed' OR Cohort__r.Status__c = 'Completed')
                    AND (Contact__r.Interest_Status__c = null OR Contact__r.Interest_Status__c NOT IN :GONE)
                    AND Contact__r.npsp__Deceased__c = false]) out.add(pe.Contact__c);
        }
        return out;
    }

    /** WCF's own words: only what staff wrote as WCF. A post with neither writer is a member's whose record has since been deleted. */
    public static Boolean byWcf(WCF_Community_Post__c p) { return p.Author__c == null && p.Staff_Author__c != null; }
    /** Its writer's record was deleted. It stops showing, like any writer no longer on the list; on the board nothing changes, as when a writer leaves. */
    public static Boolean orphan(WCF_Community_Post__c p) { return p.Author__c == null && p.Staff_Author__c == null && p.Space__c != BOARD; }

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
     * when it matches a watch phrase and those are held, or when it has a photo and those are; otherwise shown.
     * topic = the graduates' space only. photoId = its File, already checked; alt = what the writer says is in it.
     * workout = a copy of one of the writer's own (shared below): its name and notes are their words, so watch phrases count there and in the subject too.
     * title = its subject (a post only). answers = the reply it answers, or null when it answers the post itself (a reply only).
     */
    public static WCF_Community_Post__c fresh(Id author, Space s, Id parentId, Id answers, String title, String text, Config cfg, Id topic, Id photoId, String alt, String workout) {
        Boolean watch = watched(text, cfg.phrases) || (title != null && watched(title, cfg.phrases)) || (alt != null && watched(alt, cfg.phrases)) || (workout != null && watched(workout, cfg.phrases));
        Boolean hold = watch && cfg.holdWatched;
        Boolean wait = cfg.reviewFirst || hold || (photoId != null && cfg.reviewPhotos);
        DateTime now = System.now();
        return new WCF_Community_Post__c(Author__c = author, Space__c = s.picklist(), Cohort__c = s.cohortId(), Group__c = s.kind == 'graduates' ? topic : s.groupId(),
            Parent__c = parentId, Reply_To__c = answers, Title__c = title, Body__c = text, Photo__c = photoId, Photo_Alt__c = photoId == null ? null : alt, Workout__c = workout, Status__c = wait ? WAITING : SHOWN,
            Held_For__c = !wait ? null : hold ? HELD_WATCH : photoId != null ? HELD_PHOTO : HELD_REVIEW,
            Watch_Match__c = watch, Shown_On__c = wait ? null : now, Last_Activity__c = parentId == null ? now : null);
    }

    /** A copy of the writer's own workout for a post or a message. One that isn't theirs, or isn't there, is "not found". */
    public static String shared(Id author, Object raw) {
        if (raw == null) return null;
        String w = WCF_MemberWorkouts.snapshot(author, raw);
        if (w == null) throw stop(404, 'not_found');
        return w;
    }

    /** A topic that can be picked right now. */
    public static Id topicFrom(Object raw) {
        if (raw == null) return null;
        Id t = groupId(raw);
        if (t == null) throw stop(400, 'bad_request');
        if ([SELECT COUNT() FROM WCF_Community_Group__c WHERE Id = :t AND Kind__c = :TOPIC AND Active__c = true] == 0) throw stop(409, 'no_topic');
        return t;
    }

    /** The topics or groups in use, by name. */
    public static List<WCF_Community_Group__c> inUse(String kind) {
        return [SELECT Id, Name, About__c FROM WCF_Community_Group__c WHERE Kind__c = :kind AND Active__c = true ORDER BY Name LIMIT :GROUPS_MAX];
    }

    /** One member's own choices (messages, email notices, when they last looked), or null before their first visit. The one changed last counts. */
    public static WCF_Community_Member__c choices(Id cid) {
        List<WCF_Community_Member__c> rows = [SELECT Id, Member__c, Messages_On__c, Agreed_On__c, Agreed_Version__c, Email_Notices__c, Seen_On__c, Visited_On__c, Noticed_On__c, Coach__c, Open_To_Contact__c, Help_With__c
            FROM WCF_Community_Member__c WHERE Member__c = :cid ORDER BY LastModifiedDate DESC, Id DESC LIMIT 1];
        return rows.isEmpty() ? null : rows[0];
    }

    /** The same, ready to change and save: a new row for someone who has none. The email is on until they switch it off (and WCF has to have switched it on). */
    public static WCF_Community_Member__c myChoices(Id cid) {
        WCF_Community_Member__c c = choices(cid);
        return c == null ? new WCF_Community_Member__c(Member__c = cid, Messages_On__c = false, Email_Notices__c = true, Coach__c = false, Open_To_Contact__c = false) : c;
    }

    /** A thread moves to the top of its space when something under it becomes shown. */
    public static void touch(Id threadId) {
        if (threadId != null) update new WCF_Community_Post__c(Id = threadId, Last_Activity__c = System.now());
    }

    /** Closes a post's open reports. closer = the moderator whose decision closed them, or null when its writer took it back. */
    public static void closeReports(Id postId, Id closer) {
        closeReports([SELECT Id FROM WCF_Community_Report__c WHERE Post__c = :postId AND Status__c = :REPORT_OPEN LIMIT 200], closer);
    }
    public static void closeReports(List<WCF_Community_Report__c> open, Id closer) {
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
    public static Id groupId(Object raw) { return idOf(raw, WCF_Community_Group__c.SObjectType); }

    public static Map<String, Object> body(RestRequest req) {
        try {
            Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            return raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
        } catch (Exception e) { return null; }
    }
    /** A time as the app reads it (UTC, to the second). */
    public static String stamp(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    /** Only the day (Eastern), as its noon: when something was written on the board. The exact time could be matched to a person. */
    public static String dayStamp(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York') + 'T12:00:00Z'; }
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
