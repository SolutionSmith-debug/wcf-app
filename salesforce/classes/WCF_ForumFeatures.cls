/**
 * WCF_ForumFeatures: what posts from WCF can carry in the member community, and the two spaces only WCF writes in.
 * Shared by the member side (WCF_MemberForum) and the moderators' side (WCF_AppForum). Rules shared with everything else: WCF_Forum.
 *
 * "FROM WCF" (kind "wcf") AND "THE STANDARD" (kind "standard") are for everyone in a class and everyone who has finished.
 * Only WCF writes there and nobody replies, because an answer would show people's names to classes they aren't in. "The
 * standard" is how a dog should do each thing, one post for each.
 *
 * A SPOTLIGHT is a person or a dog for one month; a REWARD is something someone earned and what WCF sent them. Staff
 * decide both: nothing here counts workouts or reads anyone's log. Either goes only in "From WCF".
 *
 * A POST ABOUT A PERSON tells people outside their class that they are in a program, so it waits ("Their yes") until
 * they have seen all of it in the app and said yes. Only their own answer shows it: a moderator can take it down but never
 * show it without that. They can take the yes back at any time and it stops showing at once. After a no it never shows;
 * staff would have to write a new one. It also stops showing if they are taken out of the program, have died, or their
 * record is gone, and never shows to someone who blocked them. Nothing can be added under it, because they never saw that.
 *
 * PHOTOS are Salesforce Files, as on a member's post. A VIDEO is in the app's private storage: only its key is here, and
 * the app asks this class for the key, for one person and one post, each time somebody plays it.
 */
public without sharing class WCF_ForumFeatures {
    public static final String SPOTLIGHT = 'Spotlight', REWARD = 'Reward';
    public static final String ASKED = 'Asked', YES = 'Yes', NO = 'No';
    public static final Integer TITLE_MAX = 80, DOG_MAX = 60, GIFT_MAX = 120;
    /** Minutes a photo may wait for its post. A post is saved seconds after its photo, and never more than ten minutes. */
    @TestVisible static Integer SWEEP_AFTER = 30;

    /** Read with every post, on both sides. */
    public static final String FIELDS = 'Title__c, Feature__c, Feature_Month__c, About__c, About__r.FirstName, About__r.LastName, About__r.Name, About__r.Interest_Status__c, '
        + 'About__r.npsp__Deceased__c, About_Name__c, About_Answer__c, Gift__c, Video__c';

    /** Which of the two spaces only WCF writes in have something showing. */
    public static Set<String> said() {
        Set<String> out = new Set<String>();
        for (AggregateResult a : [SELECT Space__c s FROM WCF_Community_Post__c WHERE Space__c IN (:WCF_Forum.WCF_SPACE, :WCF_Forum.STANDARD) AND Status__c = :WCF_Forum.SHOWN GROUP BY Space__c])
            out.add(WCF_Forum.kindOf((String) a.get('s')));
        return out;
    }

    /** It is about a person: true even once their record is gone. */
    public static Boolean personal(WCF_Community_Post__c p) { return p.About_Answer__c != null; }

    /** A post about a person may show to this member: that person said yes, is still in the program, and isn't someone they blocked. Any other post may. */
    public static Boolean may(WCF_Community_Post__c p, Id cid) {
        if (!personal(p)) return true;
        if (p.About_Answer__c != YES || p.About__c == null || p.About__r.npsp__Deceased__c == true || WCF_Forum.GONE.contains(p.About__r.Interest_Status__c)) return false;
        return p.About__c == cid || !WCF_Forum.blockedBy(cid).contains(p.About__c);
    }

    /**
     * Whether a post about `other` shows to `viewer` today, for WCF_MemberApi.canSee: their photo goes wherever their name does
     * (Seth, Dec 27 2026). The caller has checked that `other` is still in the program.
     */
    public static Boolean seen(Id viewer, Id other) {
        if (!WCF_Forum.config().open || WCF_Forum.spacesFor(viewer).isEmpty() || WCF_Forum.blockedBy(viewer).contains(other)) return false;
        return [SELECT COUNT() FROM WCF_Community_Post__c WHERE About__c = :other AND About_Answer__c = :YES AND Status__c = :WCF_Forum.SHOWN AND Space__c = :WCF_Forum.WCF_SPACE] > 0;
    }

    /** Profile photos for a list of posts: their listed writers', and those of the people WCF's posts are about. */
    public static Map<Id, Id> faces(Set<Id> listed, List<WCF_Community_Post__c> posts) {
        Set<Id> who = new Set<Id>(listed);
        for (WCF_Community_Post__c p : posts) if (p.About__c != null) who.add(p.About__c);
        return WCF_MemberPhoto.photosFor(who);
    }

    /** What a post carries, as a member sees it. "aboutMe" is the only thing that says it is about the reader; nobody else's Id is ever sent, only their photo's File Id, which the app seals. */
    public static void add(Map<String, Object> v, WCF_Community_Post__c p, Id cid, Map<Id, Id> photos) {
        Boolean gone = v.get('state') == 'gone';
        Map<String, Object> who = gone || p.About__c == null ? null : WCF_Forum.person(p.About__r);
        v.put('title', gone ? null : p.Title__c);
        v.put('feature', gone || p.Feature__c == null ? null : p.Feature__c.toLowerCase());
        v.put('month', gone || p.Feature_Month__c == null ? null : String.valueOf(p.Feature_Month__c).left(7));
        v.put('about', who);
        v.put('aboutMe', !gone && p.About__c != null && p.About__c == cid);
        v.put('aboutPhoto', who == null || p.About__c == cid ? null : photos.get(p.About__c));
        v.put('dog', gone ? null : p.About_Name__c);
        v.put('gift', gone ? null : p.Gift__c);
        v.put('video', !gone && p.Video__c != null);
    }

    // =========================== the person a post is about ===========================

    /** The posts WCF is asking this member about, oldest first. */
    public static List<WCF_Community_Post__c> asks(Id cid, String fields) {
        String waiting = WCF_Forum.WAITING, held = WCF_Forum.HELD_YES, answer = ASKED;
        return Database.query('SELECT ' + fields + ' FROM WCF_Community_Post__c WHERE About__c = :cid AND About_Answer__c = :answer AND Status__c = :waiting AND Held_For__c = :held ORDER BY CreatedDate ASC LIMIT 20');
    }

    /** {"post","yes"}: yes shows it to everyone from now; no, or taking a yes back, takes it away for good. */
    public static Map<String, Object> answer(Id cid, Map<String, Object> b) {
        Id postId = WCF_Forum.postId(b.get('post'));
        if (postId == null || !(b.get('yes') instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Post__c> ps = [SELECT Id, Status__c, Held_For__c, About_Answer__c, Shown_On__c FROM WCF_Community_Post__c WHERE Id = :postId AND About__c = :cid FOR UPDATE];
        if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        WCF_Community_Post__c p = ps[0];
        Boolean asking = p.About_Answer__c == ASKED && p.Status__c == WCF_Forum.WAITING && p.Held_For__c == WCF_Forum.HELD_YES, showing = p.About_Answer__c == YES;
        if (b.get('yes') == true ? !asking : !asking && !showing) throw WCF_Forum.stop(404, 'not_found');
        DateTime now = System.now();
        p.About_Answered_On__c = now;
        p.Held_For__c = null;
        if (b.get('yes') == true) {
            p.About_Answer__c = YES;
            p.Status__c = WCF_Forum.SHOWN;
            p.Shown_On__c = now;
            p.Last_Activity__c = now;
        } else {
            p.About_Answer__c = NO;
            p.Status__c = WCF_Forum.HIDDEN;
        }
        update p;
        return new Map<String, Object>{ 'yes' => b.get('yes') };
    }

    // =========================== photos and videos ===========================

    /** Keeps a photo for the post being written, on no record yet. */
    public static Id keep(Blob body) {
        if (body == null || body.size() == 0 || !EncodingUtil.base64Encode(body).startsWith('/9j/')) throw WCF_Forum.stop(400, 'bad_file'); // FF D8 FF: a JPEG
        if (body.size() > WCF_MemberPhoto.MAX_BYTES) throw WCF_Forum.stop(400, 'too_big');
        sweep();
        ContentVersion v = new ContentVersion(Title = WCF_Forum.LOOSE_TITLE, PathOnClient = 'community-photo.jpg', VersionData = body,
            Description = 'On a post in the member community. Delete it to take the picture off the post.');
        insert v;
        return [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
    }

    /** A File this class kept a moment ago, for this same user, that is on no record yet. Any other File Id is refused. */
    public static Id loose(Id docId) {
        if (docId == null) throw WCF_Forum.stop(400, 'bad_request');
        DateTime since = System.now().addMinutes(-10);
        if ([SELECT COUNT() FROM ContentDocument WHERE Id = :docId AND Title = :WCF_Forum.LOOSE_TITLE AND CreatedDate > :since AND OwnerId = :UserInfo.getUserId()] == 0
            || [SELECT COUNT() FROM ContentDocumentLink WHERE ContentDocumentId = :docId] > 1
            || [SELECT COUNT() FROM WCF_Community_Post__c WHERE Photo__c = :String.valueOf(docId)] > 0) throw WCF_Forum.stop(404, 'not_found');
        return docId;
    }

    /** Puts the photo on its post, once the post is saved. */
    public static void attach(Id docId, Id postId) {
        insert new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = postId, ShareType = 'V');
        update new ContentDocument(Id = docId, Title = WCF_Forum.PHOTO_TITLE);
    }

    /**
     * Photos this user kept for a post that was then never saved, however long ago: gone for good. A photo loses LOOSE_TITLE in
     * the same step that puts it on a post, and the posts are asked too before anything is deleted. A File that can't be
     * cleared now is tried again by the next run: it never stops a photo or the hourly email.
     */
    public static void sweep() {
        try {
            DateTime late = System.now().addMinutes(-SWEEP_AFTER);
            Map<Id, ContentDocument> old = new Map<Id, ContentDocument>([SELECT Id FROM ContentDocument WHERE Title = :WCF_Forum.LOOSE_TITLE
                AND OwnerId = :UserInfo.getUserId() AND CreatedDate < :late ORDER BY CreatedDate LIMIT 200]);
            if (old.isEmpty()) return;
            Set<String> ids = new Set<String>();
            for (Id i : old.keySet()) ids.add(i);
            for (WCF_Community_Post__c p : [SELECT Photo__c FROM WCF_Community_Post__c WHERE Photo__c IN :ids]) old.remove((Id) p.Photo__c);
            if (old.isEmpty()) return;
            delete old.values();
            Database.emptyRecycleBin(old.values());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_ForumFeatures sweep ' + e.getTypeName() + ': ' + e.getMessage());
        }
    }

    /** Where a post's video is kept, for the app. The caller has checked who may see the post. */
    public static Map<String, Object> video(Id postId) {
        List<WCF_Community_Post__c> ps = [SELECT Video__c, Video_Type__c FROM WCF_Community_Post__c WHERE Id = :postId AND Video__c != null];
        if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        return new Map<String, Object>{ 'key' => ps[0].Video__c, 'type' => ps[0].Video_Type__c };
    }

    // =========================== staff write one ===========================

    /** The keys a post from WCF may have besides its space, topic and words. */
    public static final Set<String> KEYS = new Set<String>{ 'title', 'feature', 'month', 'about', 'dog', 'gift', 'photo', 'alt', 'video', 'videoType', 'videoBytes' };

    static String words(Map<String, Object> b, String k, Integer max) {
        if (b.get(k) == null) return null;
        String s = WCF_Forum.clean(b.get(k), max);
        if (s == null) throw WCF_Forum.stop(400, 'bad_text');
        return s.normalizeSpace();
    }

    /** Checks what goes with a post from WCF and puts it on p, which is not saved yet. */
    public static void fill(WCF_Community_Post__c p, String kind, Map<String, Object> b) {
        Boolean given = false;
        for (String k : KEYS) if (b.get(k) != null) given = true;
        if (!given) return;
        // A subject and words only where members post without their names: nothing else belongs there.
        if (kind == 'board') for (String k : KEYS) if (k != 'title' && b.get(k) != null) throw WCF_Forum.stop(400, 'bad_request');
        p.Title__c = words(b, 'title', TITLE_MAX);
        Object f = b.get('feature');
        String feature = f == 'spotlight' ? SPOTLIGHT : f == 'reward' ? REWARD : null;
        if (f != null && (feature == null || kind != 'wcf' || p.Title__c == null)) throw WCF_Forum.stop(400, 'bad_request');
        p.Feature__c = feature;
        p.About_Name__c = words(b, 'dog', DOG_MAX);
        p.Gift__c = words(b, 'gift', GIFT_MAX);
        Id about = b.get('about') == null ? null : WCF_Forum.contactId(b.get('about'));
        if (b.get('about') != null && about == null) throw WCF_Forum.stop(400, 'bad_request');
        String m = b.get('month') instanceof String ? (String) b.get('month') : null;
        if ((feature == SPOTLIGHT) != (b.get('month') != null) || (feature != REWARD && p.Gift__c != null) || (feature == null && (about != null || p.About_Name__c != null))) throw WCF_Forum.stop(400, 'bad_request');
        if (feature == SPOTLIGHT) {
            if (m == null || !Pattern.matches('20[0-9]{2}-(0[1-9]|1[0-2])', m) || (about == null && p.About_Name__c == null)) throw WCF_Forum.stop(400, 'bad_request');
            p.Feature_Month__c = Date.valueOf(m + '-01');
        }
        if (feature == REWARD && (about == null || p.Gift__c == null)) throw WCF_Forum.stop(400, 'bad_request');
        if (about != null) {
            // Nobody writes one about themself, and it can only be about someone who can open the app and answer.
            if (WCF_AppSafety.isOwn(about)) throw WCF_Forum.stop(403, 'own_record');
            if (WCF_Forum.takenOut(about) != false || WCF_Forum.spacesFor(about).isEmpty()) throw WCF_Forum.stop(409, 'not_member');
            p.About__c = about;
            p.About_Answer__c = ASKED;
            p.Status__c = WCF_Forum.WAITING;
            p.Held_For__c = WCF_Forum.HELD_YES;
            p.Shown_On__c = null;
        }
        if (b.get('photo') != null) p.Photo__c = loose(WCF_Forum.idOf(b.get('photo'), ContentDocument.SObjectType));
        p.Photo_Alt__c = words(b, 'alt', WCF_Forum.ALT_MAX);
        if ((p.Photo__c == null) != (p.Photo_Alt__c == null)) throw WCF_Forum.stop(400, 'bad_request');
        if (b.get('video') != null) {
            Object key = b.get('video'), type = b.get('videoType'), size = b.get('videoBytes');
            // Its first picture is the photo, so there is always something to show before it plays.
            if (p.Photo__c == null || !(key instanceof String) || !Pattern.matches('community/[0-9a-f-]{36}', (String) key) || (type != 'video/mp4' && type != 'video/quicktime')
                || !(size instanceof Integer) || (Integer) size < 1) throw WCF_Forum.stop(400, 'bad_request');
            p.Video__c = (String) key;
            p.Video_Type__c = (String) type;
            p.Video_Bytes__c = (Integer) size;
        } else if (b.get('videoType') != null || b.get('videoBytes') != null) throw WCF_Forum.stop(400, 'bad_request');
    }

    /** Takes a video off its post for good. The app deletes the file itself once this has worked. */
    public static Map<String, Object> dropVideo(Id postId) {
        List<WCF_Community_Post__c> ps = [SELECT Id, Video__c, Video_Bytes__c FROM WCF_Community_Post__c WHERE Id = :postId AND Video__c != null FOR UPDATE];
        if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        Map<String, Object> out = new Map<String, Object>{ 'key' => ps[0].Video__c, 'bytes' => ps[0].Video_Bytes__c };
        update new WCF_Community_Post__c(Id = postId, Video__c = null, Video_Type__c = null, Video_Bytes__c = null);
        return out;
    }
}
