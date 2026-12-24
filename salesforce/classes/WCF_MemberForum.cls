/**
 * WCF_MemberForum: the member's side of the community in the WCF web app (rules in WCF_Forum).
 *
 *   GET  /services/apexrest/wcfmemberforum/v1/feed?contact=<Contact Id>
 *        Whether the community is open, whether posts are being taken, the member's class and graduates spaces and the board with the
 *        newest threads, and for a graduate the topics and the groups (which they have joined, and how many are in each).
 *   GET  /services/apexrest/wcfmemberforum/v1/new?contact=<Contact Id>
 *        How many replies and conversations are new to them (WCF_ForumNews).
 *   GET  /services/apexrest/wcfmemberforum/v1/photo?contact=<Contact Id>&post=<Post Id>    the photo on a post they can see
 *   POST /services/apexrest/wcfmemberforum/v1/page    {"contact","kind","cohort"|"group","topic","before":{"at","id"}}
 *        One of the member's spaces, or one topic in the graduates' space: the newest threads, or the ones before a place.
 *   POST /services/apexrest/wcfmemberforum/v1/post    {"contact","kind","cohort"|"group","topic","text","photo","alt","workout"}   workout = one of their own (WCF_MemberWorkouts): the post keeps a copy
 *   POST /services/apexrest/wcfmemberforum/v1/photo?contact=<Contact Id>    body = the JPEG for the post being written. The app
 *        sends it just before `post`, in the same request of the member's. Not on any record until then.
 *   POST /services/apexrest/wcfmemberforum/v1/reply   {"contact","post","text"}
 *   POST /services/apexrest/wcfmemberforum/v1/report  {"contact","post","reason"}
 *   POST /services/apexrest/wcfmemberforum/v1/remove  {"contact","post"}     the member's own post or reply
 *   POST /services/apexrest/wcfmemberforum/v1/group   {"contact","group","in"}     join or leave a group (graduates)
 *   POST /services/apexrest/wcfmemberforum/v1/seen    {"contact"}            they have opened the Community page
 *   POST /services/apexrest/wcfmemberforum/v1/notices {"contact","on"}       "email me when something is new", on or off
 *   GET  /services/apexrest/wcfmemberforum/v1/due     the app's own run, not a member: who to email today (WCF_ForumNews)
 *   POST /services/apexrest/wcfmemberforum/v1/noticed {"contacts":[...]}     the app's own run: these were emailed
 *
 * A member reaches a post only through a space they are in today (WCF_Forum.spacesFor). A post in any other space, or
 * one that doesn't show to them, reads as "not found", whatever the request names. Refusals a member can be told about
 * are 409 with a code: closed, paused (no posts taken right now), own_post, wcf_post, slow_down, no_topic, no_photos.
 *
 * What a member never gets: an Id of another person, a last name, who reported or moderated a post, why a post was
 * held or taken down, a watch-phrase match, or another member's waiting or hidden post. WCF's own posts say "WCF" and
 * never the staff member's name. On the board (kind "board") nothing about a writer is sent at all: no name, photo or
 * handle, and the day instead of the time ("nameless"; the reasons are at the top of WCF_Forum).
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object),
 * so it runs without sharing on purpose. The app sends the Contact Id of the signed-in member's own session and checks
 * it again on every answer. Contract mirrored in the app's worker/forum-data.ts.
 */
@RestResource(urlMapping='/wcfmemberforum/v1/*')
global without sharing class WCF_MemberForum {
    /** A backstop under the app's own slow-down: one member's new posts and replies in a day. */
    @TestVisible static final Integer DAILY_MAX = 40;
    /** Minutes a photo may wait for its post. A post is saved seconds after its photo, and never more than ten minutes. */
    @TestVisible static Integer SWEEP_AFTER = 30;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            // The hourly run also clears away photos no post ever used, so none stays because nobody added another.
            if (r == 'due' && req.params.isEmpty()) { WCF_Forum.send(200, WCF_ForumNews.due()); sweep(); return; }
            if (r != 'feed' && r != 'new' && r != 'photo') { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Id cid = WCF_Forum.contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != (r == 'photo' ? 2 : 1)) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (WCF_Forum.takenOut(cid) == null) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            if (r == 'photo') picture(cid, WCF_Forum.postId(req.params.get('post')));
            else WCF_Forum.send(200, r == 'new' ? WCF_ForumNews.forOne(cid) : feed(cid));
        } catch (WCF_Forum.StopException s) {
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberForum GET ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            String r = route(req.requestURI);
            if (r == 'noticed' && req.params.isEmpty()) { WCF_Forum.send(200, WCF_ForumNews.noticed(WCF_Forum.body(req))); return; }
            if (!new Set<String>{ 'page', 'post', 'photo', 'reply', 'report', 'remove', 'group', 'seen', 'notices' }.contains(r) || req.params.size() != (r == 'photo' ? 1 : 0)) {
                WCF_Forum.send(404, WCF_Forum.err('not_found')); return;
            }
            // A photo's body is the picture itself, so its member is named in the address.
            Map<String, Object> b = r == 'photo' ? new Map<String, Object>{ 'contact' => req.params.get('contact') } : WCF_Forum.body(req);
            Id cid = b == null ? null : WCF_Forum.contactId(b.get('contact'));
            if (cid == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (WCF_Forum.takenOut(cid) == null) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            if (!WCF_Forum.config().open) { WCF_Forum.send(409, WCF_Forum.err('closed')); return; }
            sp = Database.setSavepoint();
            Map<String, Object> out = r == 'page' ? page(cid, b) : r == 'post' ? post(cid, b) : r == 'photo' ? photo(cid, req.requestBody) : r == 'reply' ? reply(cid, b)
                : r == 'report' ? report(cid, b) : r == 'group' ? joinOrLeave(cid, b) : r == 'seen' ? seen(cid) : r == 'notices' ? notices(cid, b) : remove(cid, b);
            out.put('contactId', cid);
            WCF_Forum.send(200, out);
        } catch (WCF_Forum.StopException s) {
            if (sp != null) Database.rollback(sp);
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberForum POST ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    static String route(String uri) {
        String u = uri == null ? '' : uri.substringAfter('/wcfmemberforum/v1/');
        return u.endsWith('/') ? u.removeEnd('/') : u;
    }

    // =========================== reading ===========================

    @TestVisible static Map<String, Object> feed(Id cid) {
        WCF_Forum.Config cfg = WCF_Forum.config();
        List<Object> spaces = new List<Object>(), topics = new List<Object>(), groups = new List<Object>();
        Map<String, Object> notices;
        String since;
        if (cfg.open) {
            Boolean graduate = false;
            Set<Id> joined = new Set<Id>();
            for (WCF_Forum.Space s : WCF_Forum.spacesFor(cid)) {
                if (s.kind == 'graduates') graduate = true;
                // A group's posts are read when the member opens it (page).
                if (s.kind == 'group') { joined.add(s.key); continue; }
                Map<String, Object> one = threads(cid, s, null, null, null);
                name(one, s);
                spaces.add(one);
            }
            if (graduate) {
                for (WCF_Community_Group__c t : WCF_Forum.inUse(WCF_Forum.TOPIC)) topics.add(new Map<String, Object>{ 'id' => t.Id, 'name' => t.Name, 'about' => t.About__c });
                List<WCF_Community_Group__c> gs = WCF_Forum.inUse(WCF_Forum.GROUP_KIND);
                Map<Id, Integer> sizes = sizes(new Map<Id, WCF_Community_Group__c>(gs).keySet());
                Set<Id> fresh = newIn(cid, joined);
                for (WCF_Community_Group__c g : gs) groups.add(new Map<String, Object>{ 'id' => g.Id, 'name' => g.Name, 'about' => g.About__c,
                    'joined' => joined.contains(g.Id), 'members' => sizes.containsKey(g.Id) ? sizes.get(g.Id) : 0, 'fresh' => fresh.contains(g.Id) });
            }
            WCF_Community_Member__c me = WCF_Forum.choices(cid);
            since = me == null ? null : WCF_Forum.stamp(me.Seen_On__c);
            if (cfg.emailNotices) notices = new Map<String, Object>{ 'on' => me == null || me.Email_Notices__c };
        }
        return new Map<String, Object>{ 'contactId' => cid, 'open' => cfg.open, 'posting' => cfg.open && WCF_Forum.posting(), 'photos' => cfg.open && cfg.photos,
            'messages' => WCF_MemberMessages.isOn(),
            'spaces' => spaces, 'topics' => topics, 'groups' => groups, 'since' => since, 'notices' => notices };
    }

    static void name(Map<String, Object> out, WCF_Forum.Space s) {
        out.put('kind', s.kind);
        out.put('cohort', s.cohortId());
        out.put('group', s.groupId());
        out.put('name', s.name);
    }

    /** How many graduates are in each group. A number only, never who. */
    static Map<Id, Integer> sizes(Set<Id> groupIds) {
        Map<Id, Integer> out = new Map<Id, Integer>();
        if (groupIds.isEmpty()) return out;
        for (AggregateResult a : [SELECT Group__c g, COUNT_DISTINCT(Member__c) n FROM WCF_Community_Membership__c WHERE Group__c IN :groupIds
                AND (Member__r.Interest_Status__c = null OR Member__r.Interest_Status__c NOT IN :WCF_Forum.GONE) AND Member__r.npsp__Deceased__c = false GROUP BY Group__c])
            out.put((Id) a.get('g'), (Integer) a.get('n'));
        return out;
    }

    /** The groups with something from someone else since this member last opened the Community page. */
    static Set<Id> newIn(Id cid, Set<Id> joined) {
        Set<Id> out = new Set<Id>(), blocked = WCF_Forum.blockedBy(cid);
        WCF_Community_Member__c me = joined.isEmpty() ? null : WCF_Forum.choices(cid);
        if (me == null || me.Seen_On__c == null) return out;
        DateTime seen = me.Seen_On__c;
        for (AggregateResult a : [SELECT Group__c g FROM WCF_Community_Post__c WHERE Group__c IN :joined AND Space__c = :WCF_Forum.GROUP_SPACE AND Status__c = :WCF_Forum.SHOWN
                AND Shown_On__c > :seen AND (Author__c = null OR (Author__c != :cid AND Author__c NOT IN :blocked)) GROUP BY Group__c]) out.add((Id) a.get('g'));
        return out;
    }

    static Map<String, Object> page(Id cid, Map<String, Object> b) {
        WCF_Forum.Space s = space(cid, b);
        Id topic = b.get('topic') == null ? null : WCF_Forum.groupId(b.get('topic'));
        if (b.get('topic') != null && (topic == null || s.kind != 'graduates')) throw WCF_Forum.stop(400, 'bad_request');
        Object raw = b.get('before');
        Map<String, Object> before = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
        Id last = before == null ? null : WCF_Forum.postId(before.get('id'));
        Object at = before == null ? null : before.get('at');
        if (raw != null && (last == null || !(at instanceof Long || at instanceof Integer))) throw WCF_Forum.stop(400, 'bad_request');
        Map<String, Object> out = threads(cid, s, topic, raw == null ? null : DateTime.newInstance(Long.valueOf(String.valueOf(at))), last);
        name(out, s);
        return out;
    }

    /** The member's own space named by the request, or "not found". */
    static WCF_Forum.Space space(Id cid, Map<String, Object> b) {
        WCF_Forum.Space a = WCF_Forum.asked(b);
        WCF_Forum.Space s = WCF_Forum.spaceFor(cid, a.kind, a.key);
        if (s == null) throw WCF_Forum.stop(404, 'not_found');
        return s;
    }

    /**
     * One page of a space's threads, newest activity first, each with its replies, as this member sees them:
     *   shown    showing to everyone in the space
     *   waiting  the member's own, not showing to anyone else yet
     *   hidden   the member's own, taken down by WCF
     *   gone     no longer showing (kept, without a name or words, only while replies under it still show)
     * topic: only that topic's threads (the graduates' space).
     */
    static Map<String, Object> threads(Id cid, WCF_Forum.Space s, Id topic, DateTime beforeAt, Id beforeId) {
        String pick = s.picklist(), shown = WCF_Forum.SHOWN;
        Id cohort = s.cohortId(), grp = topic == null ? s.groupId() : topic;
        Integer take = WCF_Forum.PAGE + 1;
        List<WCF_Community_Post__c> tops = Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Parent__c = null AND Space__c = :pick AND Cohort__c = :cohort'
            + (grp == null ? '' : ' AND Group__c = :grp')
            + ' AND (Status__c = :shown OR Author__c = :cid OR Shown_On__c != null)'
            + (beforeId == null ? '' : ' AND (Last_Activity__c < :beforeAt OR (Last_Activity__c = :beforeAt AND Id < :beforeId))')
            + ' ORDER BY Last_Activity__c DESC NULLS LAST, Id DESC LIMIT :take');
        Map<String, Object> more = null;
        if (tops.size() > WCF_Forum.PAGE) {
            tops.remove(tops.size() - 1);
            WCF_Community_Post__c last = tops[tops.size() - 1];
            more = new Map<String, Object>{ 'at' => last.Last_Activity__c == null ? 0 : last.Last_Activity__c.getTime(), 'id' => last.Id };
        }
        Set<Id> topIds = new Map<Id, WCF_Community_Post__c>(tops).keySet();
        List<WCF_Community_Post__c> under = tops.isEmpty() ? new List<WCF_Community_Post__c>() :
            [SELECT Id, Parent__c, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate, Shown_On__c,
                Space__c, Group__c, Group__r.Name, Photo__c, Photo_Alt__c, Workout__c, Last_Activity__c FROM WCF_Community_Post__c WHERE Parent__c IN :topIds AND (Status__c = :WCF_Forum.SHOWN OR Author__c = :cid)
                ORDER BY CreatedDate ASC, Id ASC LIMIT :WCF_Forum.MAX_REPLIES];

        Set<Id> writers = new Set<Id>();
        for (WCF_Community_Post__c p : tops) if (p.Author__c != null && p.Author__c != cid) writers.add(p.Author__c);
        for (WCF_Community_Post__c p : under) if (p.Author__c != null && p.Author__c != cid) writers.add(p.Author__c);
        Set<Id> listed = WCF_Forum.showing(cid, s.kind, s.key, writers);
        Boolean board = s.kind == 'board';
        Map<Id, Id> photos = board ? new Map<Id, Id>() : WCF_MemberPhoto.photosFor(listed);
        WCF_Community_Member__c me = board ? WCF_Forum.choices(cid) : null;
        DateTime seen = me == null ? null : me.Seen_On__c;

        Map<Id, List<Object>> replies = new Map<Id, List<Object>>();
        for (WCF_Community_Post__c r : under) {
            Map<String, Object> v = view(r, cid, listed, photos);
            if (board) v.put('fresh', isNew(r, v, seen));
            if (v.get('state') == 'gone') continue;
            if (!replies.containsKey(r.Parent__c)) replies.put(r.Parent__c, new List<Object>());
            replies.get(r.Parent__c).add(v);
        }
        List<Object> posts = new List<Object>();
        for (WCF_Community_Post__c t : tops) {
            Map<String, Object> v = view(t, cid, listed, photos);
            if (board) v.put('fresh', isNew(t, v, seen));
            List<Object> mine = replies.containsKey(t.Id) ? replies.get(t.Id) : new List<Object>();
            if (v.get('state') == 'gone' && mine.isEmpty()) continue;
            v.put('replies', mine);
            posts.add(v);
        }
        return new Map<String, Object>{ 'posts' => posts, 'more' => more };
    }

    /** On the board the times stay here, so the "New" mark is worked out here too. */
    static Boolean isNew(WCF_Community_Post__c p, Map<String, Object> v, DateTime seen) {
        return seen != null && v.get('state') == 'shown' && v.get('mine') == false && p.Shown_On__c != null && p.Shown_On__c > seen;
    }

    static final String FIELDS = 'Id, Parent__c, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate, Shown_On__c, '
        + 'Space__c, Group__c, Group__r.Name, Photo__c, Photo_Alt__c, Workout__c, Last_Activity__c';

    /** One post or reply as this member sees it. Nothing of a post that reads "gone" is sent but its Id and time. */
    static Map<String, Object> view(WCF_Community_Post__c p, Id cid, Set<Id> listed, Map<Id, Id> photos) {
        Boolean mine = p.Author__c != null && p.Author__c == cid;
        Boolean wcf = WCF_Forum.byWcf(p), board = p.Space__c == WCF_Forum.BOARD;
        String state = 'gone';
        if (p.Status__c == WCF_Forum.SHOWN) state = mine || wcf || board || listed.contains(p.Author__c) ? 'shown' : 'gone';
        else if (mine && p.Status__c == WCF_Forum.WAITING) state = 'waiting';
        else if (mine && p.Status__c == WCF_Forum.HIDDEN) state = 'hidden';
        Map<String, Object> who = state == 'gone' || wcf || board ? null : WCF_Forum.person(p.Author__r);
        if (who == null && !wcf && !board) state = 'gone';
        return new Map<String, Object>{
            'id' => p.Id, 'state' => state, 'mine' => mine && state != 'gone', 'wcf' => wcf && state != 'gone',
            'nameless' => board && !wcf && state != 'gone',
            'first' => who == null ? null : who.get('first'), 'initial' => who == null ? null : who.get('initial'),
            // The member's own photo is the one they already have on screen: no File Id is sent for it.
            'photo' => state == 'gone' || mine || wcf || board ? null : photos.get(p.Author__c),
            // For the app only, which turns it into a sealed ref ("Message", "Block"): graduates know each other here.
            'person' => state == 'gone' || mine || wcf || board || p.Space__c == WCF_Forum.CLASS_SPACE ? null : p.Author__c,
            'topic' => state == 'gone' || p.Space__c != WCF_Forum.GRADUATES || p.Group__c == null ? null : p.Group__r.Name,
            'picture' => state != 'gone' && p.Photo__c != null, 'alt' => state == 'gone' || p.Photo__c == null ? null : p.Photo_Alt__c, 'workout' => state == 'gone' ? null : p.Workout__c,
            'text' => state == 'gone' ? null : p.Body__c, 'at' => board ? WCF_Forum.dayStamp(p.CreatedDate) : WCF_Forum.stamp(p.CreatedDate), 'shownOn' => state == 'gone' || board ? null : WCF_Forum.stamp(p.Shown_On__c)
        };
    }

    /** The photo on a post that shows to this member, or on their own, whatever its state. */
    static void picture(Id cid, Id postId) {
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        if (!WCF_Forum.config().open) throw WCF_Forum.stop(404, 'not_found');
        List<WCF_Community_Post__c> own = [SELECT Id FROM WCF_Community_Post__c WHERE Id = :postId AND Author__c = :cid AND Status__c != :WCF_Forum.REMOVED];
        if (own.isEmpty()) shownTo(cid, postId);
        List<WCF_Community_Post__c> ps = [SELECT Photo__c FROM WCF_Community_Post__c WHERE Id = :postId];
        try {
            WCF_MemberPhoto.sendPicture(cid, WCF_Forum.idOf(ps[0].Photo__c, ContentDocument.SObjectType));
        } catch (WCF_MemberPhoto.StopException none) {
            throw WCF_Forum.stop(404, 'not_found');
        }
    }

    // =========================== writing ===========================

    static void mayPost(Id cid) {
        if (!WCF_Forum.posting()) throw WCF_Forum.stop(409, 'paused');
        DateTime since = System.now().addDays(-1);
        if ([SELECT COUNT() FROM WCF_Community_Post__c WHERE Author__c = :cid AND CreatedDate > :since] >= DAILY_MAX) throw WCF_Forum.stop(409, 'slow_down');
    }

    static Map<String, Object> post(Id cid, Map<String, Object> b) {
        WCF_Forum.Space s = space(cid, b);
        mayPost(cid);
        String text = WCF_Forum.clean(b.get('text'), WCF_Forum.POST_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        if (b.get('topic') != null && s.kind != 'graduates') throw WCF_Forum.stop(400, 'bad_request');
        // Words only on the board: a photo, a topic or a workout could give its writer away.
        if (s.kind == 'board' && (b.get('photo') != null || b.get('alt') != null || b.get('workout') != null)) throw WCF_Forum.stop(400, 'bad_request');
        Id topic = WCF_Forum.topicFrom(b.get('topic'));
        Id photoId;
        String alt;
        if (b.get('photo') != null) {
            photoId = loose(WCF_Forum.idOf(b.get('photo'), ContentDocument.SObjectType));
            if (b.get('alt') != null) {
                alt = WCF_Forum.clean(b.get('alt'), WCF_Forum.ALT_MAX);
                if (alt == null) throw WCF_Forum.stop(400, 'bad_text');
                alt = alt.normalizeSpace();
            }
        }
        WCF_Community_Post__c p = WCF_Forum.fresh(cid, s, null, text, WCF_Forum.config(), topic, photoId, alt, WCF_Forum.shared(cid, b.get('workout')));
        Map<String, Object> out = saved(cid, p);
        if (photoId != null) {
            insert new ContentDocumentLink(ContentDocumentId = photoId, LinkedEntityId = p.Id, ShareType = 'V');
            update new ContentDocument(Id = photoId, Title = WCF_Forum.PHOTO_TITLE);
        }
        return out;
    }

    /** Keeps the photo for the post being written. The answer's Id goes to the app only, which sends it straight back in `post`. */
    static Map<String, Object> photo(Id cid, Blob body) {
        if (!WCF_Forum.config().photos) throw WCF_Forum.stop(409, 'no_photos');
        if (WCF_Forum.spacesFor(cid).isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        mayPost(cid);
        if (body == null || body.size() == 0 || !EncodingUtil.base64Encode(body).startsWith('/9j/')) throw WCF_Forum.stop(400, 'bad_file'); // FF D8 FF: a JPEG
        if (body.size() > WCF_MemberPhoto.MAX_BYTES) throw WCF_Forum.stop(400, 'too_big');
        sweep();
        ContentVersion v = new ContentVersion(Title = WCF_Forum.LOOSE_TITLE, PathOnClient = 'community-photo.jpg', VersionData = body,
            Description = 'On a post in the member community. Delete it to take the picture off the post.');
        insert v;
        return new Map<String, Object>{ 'photo' => [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId };
    }

    /**
     * Photos kept for a post that was then never saved, however long ago: gone for good. A photo loses LOOSE_TITLE in the
     * same step that puts it on a post, and the posts are asked too before anything is deleted. A File that can't be
     * cleared now is tried again by the next run: it never stops a member's photo or the hourly email.
     */
    static void sweep() {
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
            System.debug(LoggingLevel.ERROR, 'WCF_MemberForum sweep ' + e.getTypeName() + ': ' + e.getMessage());
        }
    }

    /** A File this class kept a moment ago that is on no record yet. Any other File Id is refused. */
    static Id loose(Id docId) {
        if (docId == null) throw WCF_Forum.stop(400, 'bad_request');
        if (!WCF_Forum.config().photos) throw WCF_Forum.stop(409, 'no_photos');
        DateTime since = System.now().addMinutes(-10);
        if ([SELECT COUNT() FROM ContentDocument WHERE Id = :docId AND Title = :WCF_Forum.LOOSE_TITLE AND CreatedDate > :since AND OwnerId = :UserInfo.getUserId()] == 0
            || [SELECT COUNT() FROM ContentDocumentLink WHERE ContentDocumentId = :docId] > 1
            || [SELECT COUNT() FROM WCF_Community_Post__c WHERE Photo__c = :String.valueOf(docId)] > 0) throw WCF_Forum.stop(404, 'not_found');
        return docId;
    }

    static Map<String, Object> reply(Id cid, Map<String, Object> b) {
        WCF_Community_Post__c target = shownTo(cid, WCF_Forum.postId(b.get('post')));
        // One level: a reply to a reply goes under the same thread.
        Id threadId = target.Parent__c == null ? target.Id : target.Parent__c;
        if (target.Parent__c != null) shownTo(cid, threadId);
        mayPost(cid);
        String text = WCF_Forum.clean(b.get('text'), WCF_Forum.REPLY_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        WCF_Forum.Space s = new WCF_Forum.Space(WCF_Forum.kindOf(target.Space__c), WCF_Forum.keyOf(target), null);
        WCF_Community_Post__c fresh = WCF_Forum.fresh(cid, s, threadId, text, WCF_Forum.config(), null, null, null, null);
        Map<String, Object> out = saved(cid, fresh);
        if (fresh.Status__c == WCF_Forum.SHOWN) WCF_Forum.touch(threadId);
        out.put('thread', threadId);
        return out;
    }

    static Map<String, Object> saved(Id cid, WCF_Community_Post__c fresh) {
        insert fresh;
        Id freshId = fresh.Id;
        WCF_Community_Post__c p = Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id = :freshId');
        Map<String, Object> v = view(p, cid, new Set<Id>(), new Map<Id, Id>());
        if (fresh.Parent__c == null) v.put('replies', new List<Object>());
        WCF_Forum.Config cfg = WCF_Forum.config();
        // The note shows the crisis lines after a post that matched a watch phrase. It never says why it is there.
        return new Map<String, Object>{ 'post' => v, 'support' => fresh.Watch_Match__c == true && cfg.supportNote };
    }

    /**
     * A post or reply that shows to this member right now: in one of their spaces, shown, and written by WCF or by
     * someone still on that space's list (or by the member). On the board, whoever wrote it. Anything else is "not found".
     */
    static WCF_Community_Post__c shownTo(Id cid, Id postId) {
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Author__c, Staff_Author__c, Space__c, Cohort__c, Group__c, Status__c
            FROM WCF_Community_Post__c WHERE Id = :postId];
        if (ps.isEmpty() || ps[0].Status__c != WCF_Forum.SHOWN) throw WCF_Forum.stop(404, 'not_found');
        WCF_Community_Post__c p = ps[0];
        String kind = WCF_Forum.kindOf(p.Space__c);
        Id key = WCF_Forum.keyOf(p);
        if (WCF_Forum.spaceFor(cid, kind, key) == null) throw WCF_Forum.stop(404, 'not_found');
        if (p.Author__c != null && p.Author__c != cid && !WCF_Forum.showing(cid, kind, key, new Set<Id>{ p.Author__c }).contains(p.Author__c))
            throw WCF_Forum.stop(404, 'not_found');
        return p;
    }

    /**
     * "Report this post": one per member per post, ever. The post goes back to waiting for a moderator once enough
     * members have reported it (a setting; 0 = never by itself). The answer is the same whatever happened to the post.
     */
    static Map<String, Object> report(Id cid, Map<String, Object> b) {
        Object raw = b.get('reason');
        String reason = raw instanceof String ? WCF_Forum.REPORT_REASONS.get((String) raw) : null;
        if (reason == null) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Community_Post__c p = shownTo(cid, WCF_Forum.postId(b.get('post')));
        if (p.Parent__c != null) shownTo(cid, p.Parent__c);
        if (p.Author__c == cid) throw WCF_Forum.stop(409, 'own_post');
        if (WCF_Forum.byWcf(p)) throw WCF_Forum.stop(409, 'wcf_post');
        if ([SELECT COUNT() FROM WCF_Community_Report__c WHERE Post__c = :p.Id AND Reporter__c = :cid] == 0) {
            insert new WCF_Community_Report__c(Post__c = p.Id, Reporter__c = cid, Reason__c = reason, Status__c = WCF_Forum.REPORT_OPEN);
            Integer need = WCF_Forum.config().reportsToHide;
            if (need > 0 && [SELECT COUNT() FROM WCF_Community_Report__c WHERE Post__c = :p.Id AND Status__c = :WCF_Forum.REPORT_OPEN] >= need)
                update new WCF_Community_Post__c(Id = p.Id, Status__c = WCF_Forum.WAITING, Held_For__c = WCF_Forum.HELD_REPORTED);
        }
        return new Map<String, Object>{ 'ok' => true };
    }

    /** A member takes back their own post or reply, whatever state it is in. Staff can still read it. */
    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        Id postId = WCF_Forum.postId(b.get('post'));
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Post__c> ps = [SELECT Id, Status__c FROM WCF_Community_Post__c WHERE Id = :postId AND Author__c = :cid];
        if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
        if (ps[0].Status__c != WCF_Forum.REMOVED) {
            update new WCF_Community_Post__c(Id = postId, Status__c = WCF_Forum.REMOVED, Held_For__c = null);
            WCF_Forum.closeReports(postId, null);
        }
        return new Map<String, Object>{ 'ok' => true };
    }

    // =========================== groups and the member's own choices ===========================

    /** Join or leave one group. Leaving also takes what they wrote there off the other members' screens (WCF_Forum.listed). */
    static Map<String, Object> joinOrLeave(Id cid, Map<String, Object> b) {
        Id g = WCF_Forum.groupId(b.get('group'));
        if (g == null || !(b.get('in') instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        if (WCF_Forum.spaceFor(cid, 'graduates', null) == null) throw WCF_Forum.stop(404, 'not_found');
        List<WCF_Community_Membership__c> rows = [SELECT Id FROM WCF_Community_Membership__c WHERE Group__c = :g AND Member__c = :cid LIMIT 200];
        if (b.get('in') == false) {
            delete rows;
        } else {
            if ([SELECT COUNT() FROM WCF_Community_Group__c WHERE Id = :g AND Kind__c = :WCF_Forum.GROUP_KIND AND Active__c = true] == 0) throw WCF_Forum.stop(404, 'not_found');
            if (rows.isEmpty()) insert new WCF_Community_Membership__c(Group__c = g, Member__c = cid);
        }
        Map<Id, Integer> n = sizes(new Set<Id>{ g });
        return new Map<String, Object>{ 'group' => g, 'joined' => b.get('in'), 'members' => n.containsKey(g) ? n.get(g) : 0 };
    }

    static Map<String, Object> seen(Id cid) {
        WCF_Community_Member__c me = WCF_Forum.myChoices(cid);
        me.Seen_On__c = System.now();
        me.Visited_On__c = me.Seen_On__c;
        upsert me;
        return new Map<String, Object>{ 'ok' => true };
    }

    static Map<String, Object> notices(Id cid, Map<String, Object> b) {
        if (!(b.get('on') instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Community_Member__c me = WCF_Forum.myChoices(cid);
        me.Email_Notices__c = (Boolean) b.get('on');
        upsert me;
        return new Map<String, Object>{ 'on' => b.get('on') };
    }
}
