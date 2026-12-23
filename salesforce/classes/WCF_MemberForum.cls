/**
 * WCF_MemberForum: the member's side of the community in the WCF web app (rules in WCF_Forum).
 *
 *   GET  /services/apexrest/wcfmemberforum/v1/feed?contact=<Contact Id>
 *        Whether the community is open, whether posts are being taken, and the member's spaces with the newest threads.
 *   POST /services/apexrest/wcfmemberforum/v1/page    {"contact","kind","cohort","before":{"at","id"}}
 *        Older threads in one of the member's spaces.
 *   POST /services/apexrest/wcfmemberforum/v1/post    {"contact","kind","cohort","text"}
 *   POST /services/apexrest/wcfmemberforum/v1/reply   {"contact","post","text"}
 *   POST /services/apexrest/wcfmemberforum/v1/report  {"contact","post","reason"}
 *   POST /services/apexrest/wcfmemberforum/v1/remove  {"contact","post"}     the member's own post or reply
 *
 * A member reaches a post only through a space they are in today (WCF_Forum.spacesFor). A post in any other space, or
 * one that doesn't show to them, reads as "not found", whatever the request names. Refusals a member can be told about
 * are 409 with a code: closed, paused (no posts taken right now), own_post, wcf_post, slow_down.
 *
 * What a member never gets: an Id of another person, a last name, who reported or moderated a post, why a post was
 * held or taken down, a watch-phrase match, or another member's waiting or hidden post. WCF's own posts say "WCF" and
 * never the staff member's name.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service grants this class and no object),
 * so it runs without sharing on purpose. The app sends the Contact Id of the signed-in member's own session and checks
 * it again on every answer. Contract mirrored in the app's worker/forum-data.ts.
 */
@RestResource(urlMapping='/wcfmemberforum/v1/*')
global without sharing class WCF_MemberForum {
    /** A backstop under the app's own slow-down: one member's new posts and replies in a day. */
    @TestVisible static final Integer DAILY_MAX = 40;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'feed') { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            Id cid = WCF_Forum.contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (WCF_Forum.takenOut(cid) == null) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            WCF_Forum.send(200, feed(cid));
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
            if (!new Set<String>{ 'page', 'post', 'reply', 'report', 'remove' }.contains(r) || !req.params.isEmpty()) {
                WCF_Forum.send(404, WCF_Forum.err('not_found')); return;
            }
            Map<String, Object> b = WCF_Forum.body(req);
            Id cid = b == null ? null : WCF_Forum.contactId(b.get('contact'));
            if (cid == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            if (WCF_Forum.takenOut(cid) == null) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            if (!WCF_Forum.config().open) { WCF_Forum.send(409, WCF_Forum.err('closed')); return; }
            sp = Database.setSavepoint();
            Map<String, Object> out = r == 'page' ? page(cid, b) : r == 'post' ? post(cid, b) : r == 'reply' ? reply(cid, b)
                : r == 'report' ? report(cid, b) : remove(cid, b);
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
        List<Object> spaces = new List<Object>();
        if (cfg.open) {
            for (WCF_Forum.Space s : WCF_Forum.spacesFor(cid)) {
                Map<String, Object> one = threads(cid, s, null, null);
                one.put('kind', s.kind);
                one.put('cohort', s.cohortId);
                one.put('name', s.name);
                spaces.add(one);
            }
        }
        return new Map<String, Object>{ 'contactId' => cid, 'open' => cfg.open, 'posting' => cfg.open && WCF_Forum.posting(), 'spaces' => spaces };
    }

    static Map<String, Object> page(Id cid, Map<String, Object> b) {
        WCF_Forum.Space s = space(cid, b);
        Object raw = b.get('before');
        Map<String, Object> before = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
        Id last = before == null ? null : WCF_Forum.postId(before.get('id'));
        Object at = before == null ? null : before.get('at');
        if (last == null || !(at instanceof Long || at instanceof Integer)) throw WCF_Forum.stop(400, 'bad_request');
        Map<String, Object> out = threads(cid, s, DateTime.newInstance(Long.valueOf(String.valueOf(at))), last);
        out.put('kind', s.kind);
        out.put('cohort', s.cohortId);
        return out;
    }

    /** The member's own space named by the request, or "not found". */
    static WCF_Forum.Space space(Id cid, Map<String, Object> b) {
        String kind = b.get('kind') instanceof String ? (String) b.get('kind') : null;
        Object rawCohort = b.get('cohort');
        Id cohort = rawCohort == null ? null : WCF_Forum.cohortId(rawCohort);
        if (kind == null || (rawCohort != null && cohort == null)) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Forum.Space s = WCF_Forum.spaceFor(cid, kind, cohort);
        if (s == null) throw WCF_Forum.stop(404, 'not_found');
        return s;
    }

    /**
     * One page of a space's threads, newest activity first, each with its replies, as this member sees them:
     *   shown    showing to everyone in the space
     *   waiting  the member's own, not showing to anyone else yet
     *   hidden   the member's own, taken down by WCF
     *   gone     no longer showing (kept, without a name or words, only while replies under it still show)
     */
    static Map<String, Object> threads(Id cid, WCF_Forum.Space s, DateTime beforeAt, Id beforeId) {
        String pick = s.picklist();
        Id cohort = s.cohortId;
        Integer take = WCF_Forum.PAGE + 1;
        List<WCF_Community_Post__c> tops;
        if (beforeId == null) {
            tops = [SELECT Id, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate, Last_Activity__c
                FROM WCF_Community_Post__c WHERE Parent__c = null AND Space__c = :pick AND Cohort__c = :cohort
                AND (Status__c = :WCF_Forum.SHOWN OR Author__c = :cid OR Shown_On__c != null)
                ORDER BY Last_Activity__c DESC NULLS LAST, Id DESC LIMIT :take];
        } else {
            tops = [SELECT Id, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate, Last_Activity__c
                FROM WCF_Community_Post__c WHERE Parent__c = null AND Space__c = :pick AND Cohort__c = :cohort
                AND (Status__c = :WCF_Forum.SHOWN OR Author__c = :cid OR Shown_On__c != null)
                AND (Last_Activity__c < :beforeAt OR (Last_Activity__c = :beforeAt AND Id < :beforeId))
                ORDER BY Last_Activity__c DESC NULLS LAST, Id DESC LIMIT :take];
        }
        Map<String, Object> more = null;
        if (tops.size() > WCF_Forum.PAGE) {
            tops.remove(tops.size() - 1);
            WCF_Community_Post__c last = tops[tops.size() - 1];
            more = new Map<String, Object>{ 'at' => last.Last_Activity__c == null ? 0 : last.Last_Activity__c.getTime(), 'id' => last.Id };
        }
        Set<Id> topIds = new Map<Id, WCF_Community_Post__c>(tops).keySet();
        List<WCF_Community_Post__c> under = tops.isEmpty() ? new List<WCF_Community_Post__c>() :
            [SELECT Id, Parent__c, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate
                FROM WCF_Community_Post__c WHERE Parent__c IN :topIds AND (Status__c = :WCF_Forum.SHOWN OR Author__c = :cid)
                ORDER BY CreatedDate ASC, Id ASC LIMIT :WCF_Forum.MAX_REPLIES];

        Set<Id> writers = new Set<Id>();
        for (WCF_Community_Post__c p : tops) if (p.Author__c != null && p.Author__c != cid) writers.add(p.Author__c);
        for (WCF_Community_Post__c p : under) if (p.Author__c != null && p.Author__c != cid) writers.add(p.Author__c);
        Set<Id> listed = WCF_Forum.listed(s.kind, cohort, writers);
        Map<Id, Id> photos = WCF_MemberPhoto.photosFor(listed);

        Map<Id, List<Object>> replies = new Map<Id, List<Object>>();
        for (WCF_Community_Post__c r : under) {
            Map<String, Object> v = view(r, cid, listed, photos);
            if (v.get('state') == 'gone') continue;
            if (!replies.containsKey(r.Parent__c)) replies.put(r.Parent__c, new List<Object>());
            replies.get(r.Parent__c).add(v);
        }
        List<Object> posts = new List<Object>();
        for (WCF_Community_Post__c t : tops) {
            Map<String, Object> v = view(t, cid, listed, photos);
            List<Object> mine = replies.containsKey(t.Id) ? replies.get(t.Id) : new List<Object>();
            if (v.get('state') == 'gone' && mine.isEmpty()) continue;
            v.put('replies', mine);
            posts.add(v);
        }
        return new Map<String, Object>{ 'posts' => posts, 'more' => more };
    }

    /** One post or reply as this member sees it. Nothing of a post that reads "gone" is sent but its Id and time. */
    static Map<String, Object> view(WCF_Community_Post__c p, Id cid, Set<Id> listed, Map<Id, Id> photos) {
        Boolean mine = p.Author__c != null && p.Author__c == cid;
        Boolean wcf = p.Author__c == null;
        String state = 'gone';
        if (p.Status__c == WCF_Forum.SHOWN) state = mine || wcf || listed.contains(p.Author__c) ? 'shown' : 'gone';
        else if (mine && p.Status__c == WCF_Forum.WAITING) state = 'waiting';
        else if (mine && p.Status__c == WCF_Forum.HIDDEN) state = 'hidden';
        Map<String, Object> who = state == 'gone' || wcf ? null : WCF_Forum.person(p.Author__r);
        if (who == null && !wcf) state = 'gone';
        return new Map<String, Object>{
            'id' => p.Id, 'state' => state, 'mine' => mine && state != 'gone', 'wcf' => wcf && state != 'gone',
            'first' => who == null ? null : who.get('first'), 'initial' => who == null ? null : who.get('initial'),
            // The member's own photo is the one they already have on screen: no File Id is sent for it.
            'photo' => state == 'gone' || mine || wcf ? null : photos.get(p.Author__c),
            'text' => state == 'gone' ? null : p.Body__c, 'at' => WCF_Forum.stamp(p.CreatedDate)
        };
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
        return saved(cid, WCF_Forum.fresh(cid, s, null, text, WCF_Forum.config()));
    }

    static Map<String, Object> reply(Id cid, Map<String, Object> b) {
        WCF_Community_Post__c target = shownTo(cid, WCF_Forum.postId(b.get('post')));
        // One level: a reply to a reply goes under the same thread.
        Id threadId = target.Parent__c == null ? target.Id : target.Parent__c;
        if (target.Parent__c != null) shownTo(cid, threadId);
        mayPost(cid);
        String text = WCF_Forum.clean(b.get('text'), WCF_Forum.REPLY_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        WCF_Forum.Space s = new WCF_Forum.Space(WCF_Forum.kindOf(target.Space__c), target.Cohort__c, null);
        WCF_Community_Post__c fresh = WCF_Forum.fresh(cid, s, threadId, text, WCF_Forum.config());
        Map<String, Object> out = saved(cid, fresh);
        if (fresh.Status__c == WCF_Forum.SHOWN) WCF_Forum.touch(threadId);
        out.put('thread', threadId);
        return out;
    }

    static Map<String, Object> saved(Id cid, WCF_Community_Post__c fresh) {
        insert fresh;
        WCF_Community_Post__c p = [SELECT Id, Author__c, Author__r.FirstName, Author__r.LastName, Staff_Author__c, Body__c, Status__c, CreatedDate
            FROM WCF_Community_Post__c WHERE Id = :fresh.Id];
        Map<String, Object> v = view(p, cid, new Set<Id>(), new Map<Id, Id>());
        if (fresh.Parent__c == null) v.put('replies', new List<Object>());
        WCF_Forum.Config cfg = WCF_Forum.config();
        // The note shows the crisis lines after a post that matched a watch phrase. It never says why it is there.
        return new Map<String, Object>{ 'post' => v, 'support' => fresh.Watch_Match__c == true && cfg.supportNote };
    }

    /**
     * A post or reply that shows to this member right now: in one of their spaces, shown, and written by WCF or by
     * someone still on that space's list (or by the member). Anything else is "not found".
     */
    static WCF_Community_Post__c shownTo(Id cid, Id postId) {
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Author__c, Staff_Author__c, Space__c, Cohort__c, Status__c
            FROM WCF_Community_Post__c WHERE Id = :postId];
        if (ps.isEmpty() || ps[0].Status__c != WCF_Forum.SHOWN) throw WCF_Forum.stop(404, 'not_found');
        WCF_Community_Post__c p = ps[0];
        String kind = WCF_Forum.kindOf(p.Space__c);
        if (WCF_Forum.spaceFor(cid, kind, p.Cohort__c) == null) throw WCF_Forum.stop(404, 'not_found');
        if (p.Author__c != null && p.Author__c != cid && !WCF_Forum.listed(kind, p.Cohort__c, new Set<Id>{ p.Author__c }).contains(p.Author__c))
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
        if (p.Author__c == null) throw WCF_Forum.stop(409, 'wcf_post');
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
}
