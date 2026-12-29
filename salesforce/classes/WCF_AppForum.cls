/**
 * WCF_AppForum: the staff side of the member community in the WCF web app (rules in WCF_Forum).
 *
 *   GET  /services/apexrest/wcfappforum/v1/overview
 *        Settings, who moderates, and (moderators only) the posts waiting to be read, the private messages members have
 *        reported, the spaces, and the topics and groups.
 *   GET  /services/apexrest/wcfappforum/v1/photo?post=<Post Id>                               moderators: a post's photo
 *   POST /services/apexrest/wcfappforum/v1/space     {"kind","cohort"|"group","before":{"at","id"}}  moderators: read one space
 *   POST /services/apexrest/wcfappforum/v1/decide    {"post","action":"show"|"hide","reason"} moderators
 *   POST /services/apexrest/wcfappforum/v1/writer    {"post"}                                 moderators: who wrote a post on the board
 *   POST /services/apexrest/wcfappforum/v1/message   {"message","action":"leave"|"hide","reason"}    moderators: a reported message
 *   POST /services/apexrest/wcfappforum/v1/say       {"kind","cohort"|"group","topic","parent","text"} and what goes with it (WCF_ForumFeatures.fill)  moderators: post as WCF
 *   GET  /services/apexrest/wcfappforum/v1/video?post=<Post Id>                               moderators: where the app keeps a post's video
 *   POST /services/apexrest/wcfappforum/v1/photo     body = the JPEG for the post being written                 moderators
 *   POST /services/apexrest/wcfappforum/v1/unvideo   {"post"}                                 moderators: take a video off for good
 *   POST /services/apexrest/wcfappforum/v1/coach     {"person","on"}                          moderators: name a class coach (WCF_ForumContacts)
 *   POST /services/apexrest/wcfappforum/v1/group     {"id","kind":"topic"|"group","name","about","active"} moderators: add or change one
 *   POST /services/apexrest/wcfappforum/v1/settings  {"open","posting","reviewFirst","holdWatched","supportNote","messages",
 *                                                     "photos","reviewPhotos","emailNotices","board","reportsToHide","watchPhrases"}  super admins
 *
 * WHO. Moderators hold the custom permission WCF_Community_Moderator; settings are changed only by a super admin
 * (WCF_Super_Admin). Neither role gives the other. Everyone else gets 403. Nobody is named in code.
 *
 * A moderator never decides on a post they wrote themself as a participant (403 own_record), and their own posts are
 * left out of the waiting list, counted only. A post that matched a watch phrase is on that list while it shows, until a moderator decides on it. Who reported a post is never sent. A watch-phrase match is a prompt to
 * read the post closely: this class opens no follow-up and scores nothing.
 *
 * PRIVATE MESSAGES reach a moderator only when one of the two people reported one: that message and the CONTEXT ones
 * before it, never the rest of the conversation, and never one the moderator is part of. There is no way here to look
 * a conversation up. The two people are told all of this before they can write.
 *
 * POSTS ON THE BOARD come without their writer ("nameless"), in the waiting list and in the space, so nobody meets the name
 * by reading along. A moderator who needs it asks for that one post (writer), and the app writes down that they looked.
 *
 * A POST ABOUT A PERSON waits for that person's own yes (WCF_ForumFeatures), so it is not in the waiting list and no moderator can
 * show it without one (409 needs_yes). Its space says how it stands.
 *
 * The community can be opened only while at least one active app user moderates it (409 no_moderator).
 *
 * Posts are private records that no profile or permission set grants, so they are read and written in system mode
 * (the Records class below), always after the permission checks here. Contract mirrored in the app's worker/forum-staff.ts.
 */
@RestResource(urlMapping='/wcfappforum/v1/*')
global with sharing class WCF_AppForum {
    static final Integer QUEUE_MAX = 200;
    static final Integer EXCERPT = 300;
    static final Integer SPACES_MAX = 60;
    /** How many messages before a reported one a moderator sees. Members are told "the few before it" (src/lib/messages.ts says the number). */
    @TestVisible static final Integer CONTEXT = 5;

    @TestVisible static Boolean isMod() { return FeatureManagement.checkPermission(WCF_Forum.PERM); }
    @TestVisible static Boolean isSuper() { return FeatureManagement.checkPermission(WCF_Forum.SUPER_PERM); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!isMod() && !isSuper()) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
            String r = route(req.requestURI);
            if (r == 'photo' && req.params.size() == 1) {
                if (!isMod()) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
                SYS.photo(WCF_Forum.postId(req.params.get('post')));
                return;
            }
            if (r == 'video' && req.params.size() == 1) {
                if (!isMod()) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
                WCF_Forum.send(200, WCF_ForumFeatures.video(WCF_Forum.postId(req.params.get('post'))));
                return;
            }
            if (r != 'overview' || !req.params.isEmpty()) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            WCF_Forum.send(200, overview());
        } catch (WCF_Forum.StopException s) {
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppForum GET ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            Boolean mod = isMod();
            Boolean sup = isSuper();
            if (!mod && !sup) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
            String r = route(req.requestURI);
            if (!new Set<String>{ 'space', 'decide', 'writer', 'message', 'say', 'photo', 'unvideo', 'coach', 'group', 'settings' }.contains(r) || !req.params.isEmpty()) {
                WCF_Forum.send(404, WCF_Forum.err('not_found')); return;
            }
            if (r == 'settings' ? !sup : !mod) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
            // A photo's body is the picture itself.
            Map<String, Object> b = r == 'photo' ? new Map<String, Object>() : WCF_Forum.body(req);
            if (b == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            sp = Database.setSavepoint();
            WCF_Forum.send(200, r == 'space' ? space(b) : r == 'decide' ? decide(b) : r == 'writer' ? writer(b) : r == 'message' ? message(b) : r == 'say' ? say(b) : r == 'photo' ? new Map<String, Object>{ 'photo' => WCF_ForumFeatures.keep(req.requestBody) } : r == 'unvideo' ? unvideo(b) : r == 'coach' ? coach(b) : r == 'group' ? topicOrGroup(b) : settings(b));
        } catch (WCF_Forum.StopException s) {
            if (sp != null) Database.rollback(sp);
            WCF_Forum.send(s.status, WCF_Forum.err(s.code));
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_AppForum POST ' + e.getTypeName() + ': ' + e.getMessage());
            WCF_Forum.send(500, WCF_Forum.err('server_error'));
        }
    }

    static String route(String uri) {
        String u = uri == null ? '' : uri.substringAfter('/wcfappforum/v1/');
        return u.endsWith('/') ? u.removeEnd('/') : u;
    }
    static void only(Map<String, Object> b, Set<String> keys) { for (String k : b.keySet()) if (!keys.contains(k)) throw WCF_Forum.stop(400, 'bad_request'); }

    // =========================== overview and settings ===========================

    @TestVisible static Map<String, Object> overview() {
        WCF_Forum.Config cfg = WCF_Forum.config();
        Boolean mod = isMod();
        List<String> names = new List<String>();
        for (User u : WCF_Forum.moderators()) names.add(u.Name);
        Map<String, Object> out = new Map<String, Object>{
            'asOf' => WCF_Forum.stamp(System.now()), 'canSet' => isSuper(), 'moderator' => mod,
            'settings' => new Map<String, Object>{
                'open' => cfg.open, 'posting' => cfg.posting, 'reviewFirst' => cfg.reviewFirst, 'holdWatched' => cfg.holdWatched,
                'supportNote' => cfg.supportNote, 'messages' => cfg.messages, 'photos' => cfg.photos, 'reviewPhotos' => cfg.reviewPhotos, 'emailNotices' => cfg.emailNotices, 'board' => cfg.board, 'reportsToHide' => cfg.reportsToHide, 'watchPhrases' => cfg.phrases
            },
            'builtIn' => !cfg.saved, 'changedBy' => cfg.changedBy, 'changedOn' => WCF_Forum.stamp(cfg.changedOn),
            'moderators' => names, 'queue' => new List<Object>(), 'own' => 0, 'spaces' => new List<Object>(),
            'messages' => new List<Object>(), 'groups' => new List<Object>(), 'coaches' => new List<Object>()
        };
        if (mod) {
            SYS.queue(out);
            out.put('spaces', SYS.spaces());
            SYS.reportedMessages(out);
            out.put('groups', SYS.groups());
            out.put('coaches', WCF_ForumContacts.coaches());
        }
        return out;
    }

    /** A super admin saves all the settings at once. Opening needs somebody to moderate. */
    static Map<String, Object> settings(Map<String, Object> b) {
        only(b, new Set<String>{ 'open', 'posting', 'reviewFirst', 'holdWatched', 'supportNote', 'messages', 'photos', 'reviewPhotos', 'emailNotices', 'board', 'reportsToHide', 'watchPhrases' });
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = flag(b, 'open');
        c.posting = flag(b, 'posting');
        c.reviewFirst = flag(b, 'reviewFirst');
        c.holdWatched = flag(b, 'holdWatched');
        c.supportNote = flag(b, 'supportNote');
        c.messages = flag(b, 'messages');
        c.photos = flag(b, 'photos');
        c.reviewPhotos = flag(b, 'reviewPhotos');
        c.emailNotices = flag(b, 'emailNotices');
        c.board = flag(b, 'board');
        Object n = b.get('reportsToHide');
        if (!(n instanceof Integer) || (Integer) n < 0 || (Integer) n > WCF_Forum.REPORTS_MAX) throw WCF_Forum.stop(400, 'bad_request');
        c.reportsToHide = (Integer) n;
        Object raw = b.get('watchPhrases');
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > WCF_Forum.PHRASES_MAX) throw WCF_Forum.stop(400, 'bad_request');
        List<String> asked = new List<String>();
        for (Object p : (List<Object>) raw) {
            if (!(p instanceof String) || ((String) p).length() > WCF_Forum.PHRASE_MAX) throw WCF_Forum.stop(400, 'bad_request');
            asked.add((String) p);
        }
        c.phrases = WCF_Forum.phrases(asked);
        if (c.open && WCF_Forum.moderators().isEmpty()) throw WCF_Forum.stop(409, 'no_moderator');
        SYS.save(c);
        return overview();
    }
    static Boolean flag(Map<String, Object> b, String k) {
        Object v = b.get(k);
        if (!(v instanceof Boolean)) throw WCF_Forum.stop(400, 'bad_request');
        return (Boolean) v;
    }

    // =========================== moderating ===========================

    static WCF_Forum.Space spaceOf(Map<String, Object> b) {
        WCF_Forum.Space s = WCF_Forum.asked(b);
        if (s.kind == 'class' || s.kind == 'group') {
            s.name = s.kind == 'class' ? SYS.cohortName(s.key) : SYS.groupName(s.key);
            if (s.name == null) throw WCF_Forum.stop(404, 'not_found');
        }
        return s;
    }

    static Map<String, Object> space(Map<String, Object> b) {
        only(b, new Set<String>{ 'kind', 'cohort', 'group', 'before' });
        WCF_Forum.Space s = spaceOf(b);
        Object raw = b.get('before');
        DateTime beforeAt;
        Id beforeId;
        if (raw != null) {
            Map<String, Object> before = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            beforeId = before == null ? null : WCF_Forum.postId(before.get('id'));
            Object at = before == null ? null : before.get('at');
            if (beforeId == null || !(at instanceof Long || at instanceof Integer)) throw WCF_Forum.stop(400, 'bad_request');
            beforeAt = DateTime.newInstance(Long.valueOf(String.valueOf(at)));
        }
        Map<String, Object> out = SYS.threads(s, beforeAt, beforeId);
        out.put('asOf', WCF_Forum.stamp(System.now()));
        out.put('space', new Map<String, Object>{ 'kind' => s.kind, 'cohort' => s.cohortId(), 'group' => s.groupId(), 'name' => s.name });
        return out;
    }

    static Map<String, Object> decide(Map<String, Object> b) {
        only(b, new Set<String>{ 'post', 'action', 'reason' });
        Id postId = WCF_Forum.postId(b.get('post'));
        String action = b.get('action') instanceof String ? (String) b.get('action') : null;
        if (postId == null || (action != 'show' && action != 'hide')) throw WCF_Forum.stop(400, 'bad_request');
        Object raw = b.get('reason');
        String reason = raw instanceof String ? WCF_Forum.HIDE_REASONS.get((String) raw) : null;
        if (action == 'hide' ? reason == null : raw != null) throw WCF_Forum.stop(400, 'bad_request');
        return new Map<String, Object>{ 'ok' => true, 'post' => SYS.decide(postId, action == 'show', reason) };
    }

    /** Who wrote one post on the board. Every other post already carries its writer's name. */
    static Map<String, Object> writer(Map<String, Object> b) {
        only(b, new Set<String>{ 'post' });
        Id postId = WCF_Forum.postId(b.get('post'));
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        return new Map<String, Object>{ 'ok' => true, 'post' => postId, 'author' => SYS.writer(postId) };
    }

    /** A message a member reported: leave it, or take it down. The reports on it are closed either way. */
    static Map<String, Object> message(Map<String, Object> b) {
        only(b, new Set<String>{ 'message', 'action', 'reason' });
        Id mid = WCF_Forum.idOf(b.get('message'), WCF_Community_Message__c.SObjectType);
        String action = b.get('action') instanceof String ? (String) b.get('action') : null;
        if (mid == null || (action != 'leave' && action != 'hide')) throw WCF_Forum.stop(400, 'bad_request');
        Object raw = b.get('reason');
        String reason = raw instanceof String ? WCF_Forum.HIDE_REASONS.get((String) raw) : null;
        if (action == 'hide' ? reason == null : raw != null) throw WCF_Forum.stop(400, 'bad_request');
        SYS.decideMessage(mid, action == 'hide', reason);
        return new Map<String, Object>{ 'ok' => true };
    }

    /** Adds a topic or a group, or renames, reworks, closes or reopens one. Its kind never changes. Nothing is deleted. */
    static Map<String, Object> topicOrGroup(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'kind', 'name', 'about', 'active' });
        Id gid = b.get('id') == null ? null : WCF_Forum.groupId(b.get('id'));
        String kind = b.get('kind') == 'topic' ? WCF_Forum.TOPIC : b.get('kind') == 'group' ? WCF_Forum.GROUP_KIND : null;
        String name = WCF_Forum.clean(b.get('name'), WCF_Forum.GROUP_NAME_MAX), about = b.get('about') == null ? null : WCF_Forum.clean(b.get('about'), WCF_Forum.ABOUT_MAX);
        if ((b.get('id') != null && gid == null) || kind == null || name == null || (b.get('about') != null && about == null)) throw WCF_Forum.stop(400, 'bad_request');
        SYS.saveGroup(gid, kind, name.normalizeSpace(), about == null ? null : about.normalizeSpace(), flag(b, 'active'));
        return new Map<String, Object>{ 'ok' => true, 'groups' => SYS.groups() };
    }

    static Map<String, Object> say(Map<String, Object> b) {
        Set<String> keys = new Set<String>{ 'kind', 'cohort', 'group', 'topic', 'parent', 'text' };
        keys.addAll(WCF_ForumFeatures.KEYS);
        only(b, keys);
        Object rawParent = b.get('parent');
        Id parent = rawParent == null ? null : WCF_Forum.postId(rawParent);
        if (rawParent != null && parent == null) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Forum.Space s = parent == null ? spaceOf(b) : null;
        if (parent != null) for (String k : WCF_ForumFeatures.KEYS) if (b.get(k) != null) throw WCF_Forum.stop(400, 'bad_request');
        if (parent != null && (b.get('kind') != null || b.get('cohort') != null || b.get('group') != null || b.get('topic') != null)) throw WCF_Forum.stop(400, 'bad_request');
        String text = WCF_Forum.clean(b.get('text'), parent == null ? WCF_Forum.POST_MAX : WCF_Forum.REPLY_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        if (b.get('topic') != null && s.kind != 'graduates') throw WCF_Forum.stop(400, 'bad_request');
        return new Map<String, Object>{ 'ok' => true, 'post' => SYS.say(s, WCF_Forum.topicFrom(b.get('topic')), parent, text, b) };
    }

    static Map<String, Object> unvideo(Map<String, Object> b) {
        only(b, new Set<String>{ 'post' });
        Id postId = WCF_Forum.postId(b.get('post'));
        if (postId == null) throw WCF_Forum.stop(400, 'bad_request');
        return WCF_ForumFeatures.dropVideo(postId);
    }

    static Map<String, Object> coach(Map<String, Object> b) {
        only(b, new Set<String>{ 'person', 'on' });
        Id person = WCF_Forum.contactId(b.get('person'));
        if (person == null) throw WCF_Forum.stop(400, 'bad_request');
        WCF_ForumContacts.coach(person, flag(b, 'on'));
        return new Map<String, Object>{ 'ok' => true, 'coaches' => WCF_ForumContacts.coaches() };
    }

    @TestVisible static final Records SYS = new Records();

    /** Posts and reports, read and written in system mode. Every caller above has checked the signed-in user's role first. */
    @TestVisible without sharing class Records {
        final String FIELDS = 'Id, Name, Parent__c, Parent__r.Title__c, Parent__r.Body__c, Reply_To__c, Reply_To__r.Body__c, Author__c, Author__r.Name, Staff_Author__c, Staff_Author__r.Name, Space__c, Cohort__c, Cohort__r.Name, Group__c, Group__r.Name, Photo__c, Photo_Alt__c, Workout__c, '
            + 'Body__c, Status__c, Held_For__c, Watch_Match__c, CreatedDate, Last_Activity__c, Decision__c, Decided_By__r.Name, Decided_On__c, Hidden_Reason__c, ' + WCF_ForumFeatures.FIELDS;

        void save(WCF_Forum.Config c) { WCF_Forum.save(c); }

        String cohortName(Id cohort) {
            List<Cohort__c> cs = [SELECT Name FROM Cohort__c WHERE Id = :cohort];
            return cs.isEmpty() ? null : cs[0].Name;
        }

        String groupName(Id g) {
            List<WCF_Community_Group__c> gs = [SELECT Name FROM WCF_Community_Group__c WHERE Id = :g AND Kind__c = :WCF_Forum.GROUP_KIND];
            return gs.isEmpty() ? null : gs[0].Name;
        }

        /** Every topic and group, closed ones last, with how many posts carry it and how many people are in it. */
        List<Object> groups() {
            Map<Id, Integer> posts = new Map<Id, Integer>(), people = new Map<Id, Integer>();
            for (AggregateResult a : [SELECT Group__c g, COUNT(Id) n FROM WCF_Community_Post__c WHERE Group__c != null AND Parent__c = null
                    AND Status__c != :WCF_Forum.REMOVED GROUP BY Group__c LIMIT 1000]) posts.put((Id) a.get('g'), (Integer) a.get('n'));
            for (AggregateResult a : [SELECT Group__c g, COUNT_DISTINCT(Member__c) n FROM WCF_Community_Membership__c WHERE Group__c != null GROUP BY Group__c LIMIT 1000])
                people.put((Id) a.get('g'), (Integer) a.get('n'));
            List<Object> out = new List<Object>();
            for (WCF_Community_Group__c g : [SELECT Id, Name, Kind__c, About__c, Active__c FROM WCF_Community_Group__c ORDER BY Active__c DESC, Name LIMIT 500]) {
                out.add(new Map<String, Object>{ 'id' => g.Id, 'kind' => g.Kind__c == WCF_Forum.GROUP_KIND ? 'group' : 'topic', 'name' => g.Name, 'about' => g.About__c,
                    'active' => g.Active__c, 'posts' => posts.containsKey(g.Id) ? posts.get(g.Id) : 0, 'members' => people.containsKey(g.Id) ? people.get(g.Id) : 0 });
            }
            return out;
        }

        void saveGroup(Id gid, String kind, String name, String about, Boolean active) {
            if (gid != null && [SELECT COUNT() FROM WCF_Community_Group__c WHERE Id = :gid AND Kind__c = :kind] == 0) throw WCF_Forum.stop(404, 'not_found');
            if (active) {
                if ([SELECT COUNT() FROM WCF_Community_Group__c WHERE Kind__c = :kind AND Active__c = true AND Name = :name AND Id != :gid] > 0) throw WCF_Forum.stop(409, 'same_name');
                if ([SELECT COUNT() FROM WCF_Community_Group__c WHERE Kind__c = :kind AND Active__c = true AND Id != :gid] >= WCF_Forum.GROUPS_MAX) throw WCF_Forum.stop(409, 'too_many');
            }
            WCF_Community_Group__c g = new WCF_Community_Group__c(Name = name, Kind__c = kind, About__c = about, Active__c = active);
            if (gid != null) { g.Id = gid; update g; } else insert g;
        }

        /** The photo on a post, for a moderator. On their own post too: it is their own picture, and says nothing about its handling. */
        void photo(Id postId) {
            List<WCF_Community_Post__c> ps = postId == null ? new List<WCF_Community_Post__c>() : [SELECT Photo__c FROM WCF_Community_Post__c WHERE Id = :postId];
            try {
                WCF_MemberPhoto.sendPicture(postId, ps.isEmpty() ? null : WCF_Forum.idOf(ps[0].Photo__c, ContentDocument.SObjectType));
            } catch (WCF_MemberPhoto.StopException none) {
                throw WCF_Forum.stop(404, 'not_found');
            }
        }

        /**
         * Private messages with an open report: each with the CONTEXT before it, oldest first, and full names, so a
         * moderator can act. One the moderator is part of is counted with their own posts and left out.
         */
        void reportedMessages(Map<String, Object> out) {
            Map<Id, List<Object>> reps = new Map<Id, List<Object>>();
            for (WCF_Community_Report__c r : [SELECT Message__c, Reason__c, CreatedDate FROM WCF_Community_Report__c
                    WHERE Message__c != null AND Status__c = :WCF_Forum.REPORT_OPEN ORDER BY CreatedDate ASC LIMIT 200]) {
                if (!reps.containsKey(r.Message__c)) reps.put(r.Message__c, new List<Object>());
                reps.get(r.Message__c).add(new Map<String, Object>{ 'reason' => key(WCF_Forum.REPORT_REASONS, r.Reason__c), 'at' => WCF_Forum.stamp(r.CreatedDate) });
            }
            List<Object> rows = new List<Object>();
            Integer own = 0;
            if (!reps.isEmpty()) {
                for (WCF_Community_Message__c m : [SELECT Id, Name, Conversation__c, Conversation__r.Person_A__c, Conversation__r.Person_B__c, Conversation__r.Person_A__r.Name,
                        Conversation__r.Person_B__r.Name, Sender__c, Body__c, Workout__c, Status__c, CreatedDate FROM WCF_Community_Message__c WHERE Id IN :reps.keySet() ORDER BY CreatedDate ASC LIMIT 30]) {
                    if (WCF_AppSafety.isOwn(m.Conversation__r.Person_A__c) || WCF_AppSafety.isOwn(m.Conversation__r.Person_B__c)) { own++; continue; }
                    List<WCF_Community_Message__c> near = [SELECT Id, Sender__c, Body__c, Workout__c, Status__c, CreatedDate FROM WCF_Community_Message__c
                        WHERE Conversation__c = :m.Conversation__c AND Id != :m.Id AND CreatedDate <= :m.CreatedDate ORDER BY CreatedDate DESC, Id DESC LIMIT :CONTEXT];
                    List<Object> before = new List<Object>();
                    for (Integer i = near.size() - 1; i >= 0; i--) before.add(line(near[i], m));
                    Map<String, Object> v = line(m, m);
                    v.putAll(new Map<String, Object>{ 'id' => m.Id, 'ref' => m.Name, 'reports' => reps.get(m.Id), 'before' => before });
                    rows.add(v);
                }
            }
            out.put('messages', rows);
            out.put('own', (Integer) out.get('own') + own);
        }
        Map<String, Object> line(WCF_Community_Message__c x, WCF_Community_Message__c m) {
            Boolean a = x.Sender__c == m.Conversation__r.Person_A__c;
            return new Map<String, Object>{ 'from' => x.Sender__c == null ? null : new Map<String, Object>{ 'personId' => x.Sender__c,
                'name' => a ? m.Conversation__r.Person_A__r.Name : m.Conversation__r.Person_B__r.Name }, 'text' => x.Body__c, 'workout' => x.Workout__c, 'at' => WCF_Forum.stamp(x.CreatedDate),
                'status' => x.Status__c == null ? null : x.Status__c.toLowerCase() };
        }

        void decideMessage(Id mid, Boolean hide, String reason) {
            List<WCF_Community_Message__c> ms = [SELECT Id, Status__c, Conversation__r.Person_A__c, Conversation__r.Person_B__c FROM WCF_Community_Message__c WHERE Id = :mid];
            // Only a message somebody has reported and nobody has settled: there is no other way to one.
            if (ms.isEmpty() || [SELECT COUNT() FROM WCF_Community_Report__c WHERE Message__c = :mid AND Status__c = :WCF_Forum.REPORT_OPEN] == 0) throw WCF_Forum.stop(404, 'not_found');
            WCF_Community_Message__c m = ms[0];
            if (WCF_AppSafety.isOwn(m.Conversation__r.Person_A__c) || WCF_AppSafety.isOwn(m.Conversation__r.Person_B__c)) throw WCF_Forum.stop(403, 'own_record');
            WCF_Community_Message__c u = new WCF_Community_Message__c(Id = mid, Decided_By__c = UserInfo.getUserId(), Decided_On__c = System.now());
            // One its sender already took back stays taken back.
            if (hide && m.Status__c == WCF_Forum.SHOWN) { u.Status__c = WCF_Forum.HIDDEN; u.Hidden_Reason__c = reason; }
            update u;
            WCF_Forum.closeReports([SELECT Id FROM WCF_Community_Report__c WHERE Message__c = :mid AND Status__c = :WCF_Forum.REPORT_OPEN LIMIT 200], UserInfo.getUserId());
        }

        /** Open reports on these posts, oldest first: the reason and the time, never who. */
        Map<Id, List<Object>> reports(Set<Id> postIds) {
            Map<Id, List<Object>> out = new Map<Id, List<Object>>();
            if (postIds.isEmpty()) return out;
            for (WCF_Community_Report__c r : [SELECT Post__c, Reason__c, CreatedDate FROM WCF_Community_Report__c
                    WHERE Post__c IN :postIds AND Status__c = :WCF_Forum.REPORT_OPEN ORDER BY CreatedDate ASC LIMIT 1000]) {
                if (!out.containsKey(r.Post__c)) out.put(r.Post__c, new List<Object>());
                out.get(r.Post__c).add(new Map<String, Object>{ 'reason' => key(WCF_Forum.REPORT_REASONS, r.Reason__c), 'at' => WCF_Forum.stamp(r.CreatedDate) });
            }
            return out;
        }

        /**
         * Posts for a moderator to read: everything waiting, and anything showing that a member has reported or that matched
         * a watch phrase and no moderator has decided on yet. Their own posts as a participant are counted and left out.
         */
        void queue(Map<String, Object> out) {
            Map<Id, WCF_Community_Post__c> posts = new Map<Id, WCF_Community_Post__c>(
                (List<WCF_Community_Post__c>) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Status__c = \''
                    + WCF_Forum.WAITING + '\' AND (Held_For__c = null OR Held_For__c != \'' + WCF_Forum.HELD_YES + '\') ORDER BY CreatedDate ASC LIMIT ' + QUEUE_MAX));
            Set<Id> reported = new Set<Id>();
            for (WCF_Community_Report__c r : [SELECT Post__c FROM WCF_Community_Report__c
                    WHERE Status__c = :WCF_Forum.REPORT_OPEN AND Post__r.Status__c = :WCF_Forum.SHOWN LIMIT 500]) reported.add(r.Post__c);
            Set<Id> flagged = new Map<Id, WCF_Community_Post__c>([SELECT Id FROM WCF_Community_Post__c
                WHERE Status__c = :WCF_Forum.SHOWN AND Watch_Match__c = true AND Decision__c = null ORDER BY CreatedDate ASC LIMIT :QUEUE_MAX]).keySet();
            flagged.removeAll(reported);
            reported.removeAll(posts.keySet());
            if (!reported.isEmpty())
                posts.putAll((List<WCF_Community_Post__c>) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id IN :reported LIMIT ' + QUEUE_MAX));
            if (!flagged.isEmpty())
                posts.putAll((List<WCF_Community_Post__c>) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id IN :flagged'));
            Map<Id, List<Object>> reps = reports(posts.keySet());
            List<Object> rows = new List<Object>();
            Integer own = 0;
            for (WCF_Community_Post__c p : posts.values()) {
                if (WCF_AppSafety.isOwn(p.Author__c)) { own++; continue; }
                rows.add(view(p, reps.get(p.Id)));
            }
            out.put('queue', rows);
            out.put('own', own);
        }

        /** The member who wrote a post on the board; null when their record has since been deleted. Never the moderator's own. */
        Map<String, Object> writer(Id postId) {
            List<WCF_Community_Post__c> ps = [SELECT Author__c, Author__r.Name, Staff_Author__c, Space__c FROM WCF_Community_Post__c WHERE Id = :postId AND Space__c = :WCF_Forum.BOARD];
            if (ps.isEmpty() || WCF_Forum.byWcf(ps[0])) throw WCF_Forum.stop(404, 'not_found');
            if (WCF_AppSafety.isOwn(ps[0].Author__c)) throw WCF_Forum.stop(403, 'own_record');
            return ps[0].Author__c == null ? null : new Map<String, Object>{ 'personId' => ps[0].Author__c, 'name' => ps[0].Author__r.Name };
        }

        /** The two WCF writes in, the graduates' space, the board (when it is on or has posts) and every class space: classes that aren't finished, and any class with posts. */
        List<Object> spaces() {
            Map<Id, Integer> counts = new Map<Id, Integer>();
            Map<Id, DateTime> latest = new Map<Id, DateTime>();
            // The spaces there is one of. In the graduates' space the group is only a post's topic.
            Map<String, Integer> single = new Map<String, Integer>{ 'wcf' => 0, 'standard' => 0, 'graduates' => 0, 'board' => 0 };
            Map<String, DateTime> singleLatest = new Map<String, DateTime>();
            for (AggregateResult a : [SELECT Space__c s, Cohort__c c, Group__c g, COUNT(Id) n, MAX(CreatedDate) t FROM WCF_Community_Post__c
                    WHERE Status__c != :WCF_Forum.REMOVED GROUP BY Space__c, Cohort__c, Group__c LIMIT 1000]) {
                DateTime t = (DateTime) a.get('t');
                String k = WCF_Forum.kindOf((String) a.get('s'));
                if (single.containsKey(k)) {
                    single.put(k, single.get(k) + (Integer) a.get('n'));
                    if (singleLatest.get(k) == null || t > singleLatest.get(k)) singleLatest.put(k, t);
                    continue;
                }
                Id c = (Id) a.get((String) a.get('s') == WCF_Forum.GROUP_SPACE ? 'g' : 'c');
                if (c == null) continue;
                counts.put(c, (Integer) a.get('n'));
                latest.put(c, (DateTime) a.get('t'));
            }
            List<Object> out = new List<Object>();
            for (String k : new List<String>{ 'wcf', 'standard', 'graduates', 'board' })
                if (k != 'board' || single.get(k) > 0 || WCF_Forum.config().board)
                    out.add(new Map<String, Object>{ 'kind' => k, 'cohort' => null, 'group' => null, 'name' => null, 'posts' => single.get(k), 'lastPostOn' => WCF_Forum.stamp(singleLatest.get(k)) });
            Set<Id> withPosts = counts.keySet();
            for (WCF_Community_Group__c g : [SELECT Id, Name FROM WCF_Community_Group__c WHERE Kind__c = :WCF_Forum.GROUP_KIND AND (Active__c = true OR Id IN :withPosts) ORDER BY Name LIMIT :SPACES_MAX])
                out.add(new Map<String, Object>{ 'kind' => 'group', 'cohort' => null, 'group' => g.Id, 'name' => g.Name,
                    'posts' => counts.containsKey(g.Id) ? counts.get(g.Id) : 0, 'lastPostOn' => WCF_Forum.stamp(latest.get(g.Id)) });
            for (Cohort__c c : [SELECT Id, Name FROM Cohort__c WHERE Id IN :withPosts OR (Status__c != 'Completed' AND Status__c != 'Cancelled')
                    ORDER BY Start_Date__c DESC NULLS LAST, Name ASC LIMIT :SPACES_MAX]) {
                out.add(new Map<String, Object>{ 'kind' => 'class', 'cohort' => c.Id, 'group' => null, 'name' => c.Name,
                    'posts' => counts.containsKey(c.Id) ? counts.get(c.Id) : 0, 'lastPostOn' => WCF_Forum.stamp(latest.get(c.Id)) });
            }
            return out;
        }

        /** One page of a space as staff see it: every thread and reply, whatever its state, newest activity first. */
        Map<String, Object> threads(WCF_Forum.Space s, DateTime beforeAt, Id beforeId) {
            String pick = s.picklist();
            Id cohort = s.cohortId(), grp = s.groupId();
            Integer take = WCF_Forum.PAGE + 1;
            String q = 'SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Parent__c = null AND Space__c = :pick AND Cohort__c = :cohort' + (grp == null ? '' : ' AND Group__c = :grp');
            if (beforeId != null) q += ' AND (Last_Activity__c < :beforeAt OR (Last_Activity__c = :beforeAt AND Id < :beforeId))';
            List<WCF_Community_Post__c> tops = Database.query(q + ' ORDER BY Last_Activity__c DESC NULLS LAST, Id DESC LIMIT :take');
            Map<String, Object> more = null;
            if (tops.size() > WCF_Forum.PAGE) {
                tops.remove(tops.size() - 1);
                WCF_Community_Post__c last = tops[tops.size() - 1];
                more = new Map<String, Object>{ 'at' => last.Last_Activity__c == null ? 0 : last.Last_Activity__c.getTime(), 'id' => last.Id };
            }
            Set<Id> topIds = new Map<Id, WCF_Community_Post__c>(tops).keySet();
            Integer cap = WCF_Forum.MAX_REPLIES;
            List<WCF_Community_Post__c> under = tops.isEmpty() ? new List<WCF_Community_Post__c>() : (List<WCF_Community_Post__c>)
                Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Parent__c IN :topIds ORDER BY CreatedDate ASC, Id ASC LIMIT :cap');
            Set<Id> ids = new Set<Id>(topIds);
            for (WCF_Community_Post__c r : under) ids.add(r.Id);
            Map<Id, List<Object>> reps = reports(ids);
            Map<Id, List<Object>> replies = new Map<Id, List<Object>>();
            for (WCF_Community_Post__c r : under) {
                if (!replies.containsKey(r.Parent__c)) replies.put(r.Parent__c, new List<Object>());
                replies.get(r.Parent__c).add(view(r, reps.get(r.Id)));
            }
            List<Object> out = new List<Object>();
            for (WCF_Community_Post__c t : tops) {
                Map<String, Object> v = view(t, reps.get(t.Id));
                v.put('replies', replies.containsKey(t.Id) ? replies.get(t.Id) : new List<Object>());
                out.add(v);
            }
            return new Map<String, Object>{ 'threads' => out, 'more' => more };
        }

        /**
         * Show or hide one post. The first time a post is shown, its thread moves to the top of the space. Open reports
         * on it are closed either way: a moderator has read it.
         */
        Map<String, Object> decide(Id postId, Boolean show, String reason) {
            List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Author__c, Status__c, Shown_On__c, About__c, About_Answer__c FROM WCF_Community_Post__c WHERE Id = :postId FOR UPDATE];
            if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
            WCF_Community_Post__c p = ps[0];
            if (WCF_AppSafety.isOwn(p.Author__c)) throw WCF_Forum.stop(403, 'own_record');
            if (p.Status__c == WCF_Forum.REMOVED) throw WCF_Forum.stop(409, 'gone');
            if (show && WCF_ForumFeatures.personal(p) && (p.About_Answer__c != WCF_ForumFeatures.YES || p.About__c == null)) throw WCF_Forum.stop(409, 'needs_yes');
            DateTime now = System.now();
            Boolean first = show && p.Shown_On__c == null;
            p.Status__c = show ? WCF_Forum.SHOWN : WCF_Forum.HIDDEN;
            p.Held_For__c = null;
            p.Decision__c = show ? 'Shown' : 'Hidden';
            p.Decided_By__c = UserInfo.getUserId();
            p.Decided_On__c = now;
            p.Hidden_Reason__c = show ? null : reason;
            if (first) {
                p.Shown_On__c = now;
                if (p.Parent__c == null) p.Last_Activity__c = now;
            }
            update p;
            if (first && p.Parent__c != null) WCF_Forum.touch(p.Parent__c);
            WCF_Forum.closeReports(p.Id, UserInfo.getUserId());
            return one(p.Id);
        }

        /** WCF's own words in a space, shown at once unless they are about a person, who is asked first. Members see "WCF", never the staff member's name. */
        Map<String, Object> say(WCF_Forum.Space s, Id topic, Id parent, String text, Map<String, Object> more) {
            Id threadId;
            String pick;
            Id cohort, grp;
            if (parent != null) {
                List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Space__c, Cohort__c, Group__c, About_Answer__c FROM WCF_Community_Post__c WHERE Id = :parent];
                // Nothing goes under a post about a person: they never saw it when they said yes.
                if (ps.isEmpty() || WCF_ForumFeatures.personal(ps[0])) throw WCF_Forum.stop(404, 'not_found');
                threadId = ps[0].Parent__c == null ? ps[0].Id : ps[0].Parent__c;
                pick = ps[0].Space__c;
                cohort = ps[0].Cohort__c;
                if (pick == WCF_Forum.GROUP_SPACE) grp = ps[0].Group__c;
            } else {
                pick = s.picklist();
                cohort = s.cohortId();
                grp = s.kind == 'graduates' ? topic : s.groupId();
            }
            DateTime now = System.now();
            WCF_Community_Post__c p = new WCF_Community_Post__c(Staff_Author__c = UserInfo.getUserId(), Space__c = pick, Cohort__c = cohort, Group__c = grp,
                Parent__c = threadId, Reply_To__c = threadId == null || parent == threadId ? null : parent, Body__c = text, Status__c = WCF_Forum.SHOWN, Shown_On__c = now, Last_Activity__c = threadId == null ? now : null);
            if (threadId == null) WCF_ForumFeatures.fill(p, s.kind, more);
            insert p;
            if (p.Photo__c != null) WCF_ForumFeatures.attach((Id) p.Photo__c, p.Id);
            if (threadId != null) WCF_Forum.touch(threadId);
            return one(p.Id);
        }

        Map<String, Object> one(Id postId) {
            WCF_Community_Post__c p = (WCF_Community_Post__c) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id = :postId');
            return view(p, reports(new Set<Id>{ postId }).get(postId));
        }

        /** One post as a moderator sees it. A member's post on the board: without the name (writer gives it). On their own post as a participant: the words, and nothing about its handling. */
        Map<String, Object> view(WCF_Community_Post__c p, List<Object> reps) {
            Boolean own = WCF_AppSafety.isOwn(p.Author__c), nameless = p.Space__c == WCF_Forum.BOARD && p.Staff_Author__c == null;
            // What it answers: another reply, or the post that started the thread with its subject first.
            String above = p.Reply_To__c != null ? p.Reply_To__r.Body__c : p.Parent__c == null ? null : p.Parent__r.Title__c == null ? p.Parent__r.Body__c : p.Parent__r.Title__c + '\n' + p.Parent__r.Body__c;
            Map<String, Object> decided = own || p.Decision__c == null ? null : new Map<String, Object>{
                'action' => p.Decision__c == 'Shown' ? 'show' : 'hide', 'by' => p.Decided_By__r == null ? null : p.Decided_By__r.Name,
                'on' => WCF_Forum.stamp(p.Decided_On__c), 'reason' => key(WCF_Forum.HIDE_REASONS, p.Hidden_Reason__c)
            };
            return new Map<String, Object>{
                'id' => p.Id, 'ref' => p.Name, 'kind' => WCF_Forum.kindOf(p.Space__c), 'cohort' => p.Cohort__c,
                'group' => p.Space__c == WCF_Forum.GROUP_SPACE ? p.Group__c : null, 'topic' => p.Space__c == WCF_Forum.GRADUATES && p.Group__r != null ? p.Group__r.Name : null,
                'space' => p.Space__c == WCF_Forum.GROUP_SPACE ? (p.Group__r == null ? null : p.Group__r.Name) : p.Cohort__r == null ? null : p.Cohort__r.Name,
                'picture' => p.Photo__c != null, 'alt' => p.Photo_Alt__c, 'workout' => p.Workout__c, 'replyTo' => p.Reply_To__c == null ? p.Parent__c : p.Reply_To__c, 'replyToText' => above == null ? null : above.left(EXCERPT),
                'nameless' => nameless, 'author' => p.Author__c == null || nameless ? null : new Map<String, Object>{ 'personId' => p.Author__c, 'name' => p.Author__r.Name },
                'postedBy' => p.Author__c != null || p.Staff_Author__r == null ? null : p.Staff_Author__r.Name,
                'text' => p.Body__c, 'at' => WCF_Forum.stamp(p.CreatedDate), 'status' => p.Status__c == null ? null : p.Status__c.toLowerCase(),
                'heldFor' => own ? null : p.Held_For__c == WCF_Forum.HELD_WATCH ? 'watch' : p.Held_For__c == WCF_Forum.HELD_REPORTED ? 'reported'
                    : p.Held_For__c == WCF_Forum.HELD_PHOTO ? 'photo' : p.Held_For__c == WCF_Forum.HELD_REVIEW ? 'review' : p.Held_For__c == WCF_Forum.HELD_YES ? 'yes' : null,
                'watch' => !own && p.Watch_Match__c == true, 'reports' => own || reps == null ? new List<Object>() : reps,
                'decided' => decided, 'own' => own,
                'title' => p.Title__c, 'feature' => p.Feature__c == null ? null : p.Feature__c.toLowerCase(), 'month' => p.Feature_Month__c == null ? null : String.valueOf(p.Feature_Month__c).left(7),
                'about' => p.About__c == null ? null : new Map<String, Object>{ 'personId' => p.About__c, 'name' => p.About__r.Name }, 'answer' => p.About_Answer__c == null ? null : p.About_Answer__c.toLowerCase(),
                'dog' => p.About_Name__c, 'gift' => p.Gift__c, 'video' => p.Video__c != null
            };
        }

        String key(Map<String, String> choices, String picked) {
            for (String k : choices.keySet()) if (choices.get(k) == picked) return k;
            return null;
        }
    }
}
