/**
 * WCF_AppForum: the staff side of the member community in the WCF web app (rules in WCF_Forum).
 *
 *   GET  /services/apexrest/wcfappforum/v1/overview
 *        Settings, who moderates, and (moderators only) the posts waiting to be read and the list of spaces.
 *   POST /services/apexrest/wcfappforum/v1/space     {"kind","cohort","before":{"at","id"}}   moderators: read one space
 *   POST /services/apexrest/wcfappforum/v1/decide    {"post","action":"show"|"hide","reason"} moderators
 *   POST /services/apexrest/wcfappforum/v1/say       {"kind","cohort","parent","text"}        moderators: post as WCF
 *   POST /services/apexrest/wcfappforum/v1/settings  {"open","posting","reviewFirst","holdWatched","supportNote",
 *                                                     "reportsToHide","watchPhrases"}         super admins
 *
 * WHO. Moderators hold the custom permission WCF_Community_Moderator; settings are changed only by a super admin
 * (WCF_Super_Admin). Neither role gives the other. Everyone else gets 403. Nobody is named in code.
 *
 * A moderator never decides on a post they wrote themself as a participant (403 own_record), and their own posts are
 * left out of the waiting list, counted only. Who reported a post is never sent. A watch-phrase match is a prompt to
 * read the post closely: this class opens no follow-up and scores nothing.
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

    @TestVisible static Boolean isMod() { return FeatureManagement.checkPermission(WCF_Forum.PERM); }
    @TestVisible static Boolean isSuper() { return FeatureManagement.checkPermission(WCF_Forum.SUPER_PERM); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!isMod() && !isSuper()) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
            if (route(req.requestURI) != 'overview' || !req.params.isEmpty()) { WCF_Forum.send(404, WCF_Forum.err('not_found')); return; }
            WCF_Forum.send(200, overview());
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
            if (!new Set<String>{ 'space', 'decide', 'say', 'settings' }.contains(r) || !req.params.isEmpty()) {
                WCF_Forum.send(404, WCF_Forum.err('not_found')); return;
            }
            if (r == 'settings' ? !sup : !mod) { WCF_Forum.send(403, WCF_Forum.err('not_allowed')); return; }
            Map<String, Object> b = WCF_Forum.body(req);
            if (b == null) { WCF_Forum.send(400, WCF_Forum.err('bad_request')); return; }
            sp = Database.setSavepoint();
            WCF_Forum.send(200, r == 'space' ? space(b) : r == 'decide' ? decide(b) : r == 'say' ? say(b) : settings(b));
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
                'supportNote' => cfg.supportNote, 'reportsToHide' => cfg.reportsToHide, 'watchPhrases' => cfg.phrases
            },
            'builtIn' => !cfg.saved, 'changedBy' => cfg.changedBy, 'changedOn' => WCF_Forum.stamp(cfg.changedOn),
            'moderators' => names, 'queue' => new List<Object>(), 'own' => 0, 'spaces' => new List<Object>()
        };
        if (mod) {
            SYS.queue(out);
            out.put('spaces', SYS.spaces());
        }
        return out;
    }

    /** A super admin saves all the settings at once. Opening needs somebody to moderate. */
    static Map<String, Object> settings(Map<String, Object> b) {
        only(b, new Set<String>{ 'open', 'posting', 'reviewFirst', 'holdWatched', 'supportNote', 'reportsToHide', 'watchPhrases' });
        WCF_Forum.Config c = new WCF_Forum.Config();
        c.open = flag(b, 'open');
        c.posting = flag(b, 'posting');
        c.reviewFirst = flag(b, 'reviewFirst');
        c.holdWatched = flag(b, 'holdWatched');
        c.supportNote = flag(b, 'supportNote');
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
        String kind = b.get('kind') instanceof String ? (String) b.get('kind') : null;
        Object rawCohort = b.get('cohort');
        Id cohort = rawCohort == null ? null : WCF_Forum.cohortId(rawCohort);
        if (kind != 'class' && kind != 'graduates') throw WCF_Forum.stop(400, 'bad_request');
        if ((kind == 'class') != (cohort != null) || (rawCohort != null && cohort == null)) throw WCF_Forum.stop(400, 'bad_request');
        String name = kind == 'class' ? SYS.cohortName(cohort) : null;
        if (kind == 'class' && name == null) throw WCF_Forum.stop(404, 'not_found');
        return new WCF_Forum.Space(kind, cohort, name);
    }

    static Map<String, Object> space(Map<String, Object> b) {
        only(b, new Set<String>{ 'kind', 'cohort', 'before' });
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
        out.put('space', new Map<String, Object>{ 'kind' => s.kind, 'cohort' => s.cohortId, 'name' => s.name });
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

    static Map<String, Object> say(Map<String, Object> b) {
        only(b, new Set<String>{ 'kind', 'cohort', 'parent', 'text' });
        Object rawParent = b.get('parent');
        Id parent = rawParent == null ? null : WCF_Forum.postId(rawParent);
        if (rawParent != null && parent == null) throw WCF_Forum.stop(400, 'bad_request');
        WCF_Forum.Space s = parent == null ? spaceOf(b) : null;
        if (parent != null && (b.get('kind') != null || b.get('cohort') != null)) throw WCF_Forum.stop(400, 'bad_request');
        String text = WCF_Forum.clean(b.get('text'), parent == null ? WCF_Forum.POST_MAX : WCF_Forum.REPLY_MAX);
        if (text == null) throw WCF_Forum.stop(400, 'bad_text');
        return new Map<String, Object>{ 'ok' => true, 'post' => SYS.say(s, parent, text) };
    }

    @TestVisible static final Records SYS = new Records();

    /** Posts and reports, read and written in system mode. Every caller above has checked the signed-in user's role first. */
    @TestVisible without sharing class Records {
        final String FIELDS = 'Id, Name, Parent__c, Parent__r.Body__c, Author__c, Author__r.Name, Staff_Author__r.Name, Space__c, Cohort__c, Cohort__r.Name, '
            + 'Body__c, Status__c, Held_For__c, Watch_Match__c, CreatedDate, Last_Activity__c, Decision__c, Decided_By__r.Name, Decided_On__c, Hidden_Reason__c';

        void save(WCF_Forum.Config c) { WCF_Forum.save(c); }

        String cohortName(Id cohort) {
            List<Cohort__c> cs = [SELECT Name FROM Cohort__c WHERE Id = :cohort];
            return cs.isEmpty() ? null : cs[0].Name;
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
         * Posts for a moderator to read: everything waiting, and anything showing that a member has reported. Their own
         * posts as a participant are counted and left out.
         */
        void queue(Map<String, Object> out) {
            Map<Id, WCF_Community_Post__c> posts = new Map<Id, WCF_Community_Post__c>(
                (List<WCF_Community_Post__c>) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Status__c = \''
                    + WCF_Forum.WAITING + '\' ORDER BY CreatedDate ASC LIMIT ' + QUEUE_MAX));
            Set<Id> reported = new Set<Id>();
            for (WCF_Community_Report__c r : [SELECT Post__c FROM WCF_Community_Report__c
                    WHERE Status__c = :WCF_Forum.REPORT_OPEN AND Post__r.Status__c = :WCF_Forum.SHOWN LIMIT 500]) reported.add(r.Post__c);
            reported.removeAll(posts.keySet());
            if (!reported.isEmpty())
                posts.putAll((List<WCF_Community_Post__c>) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id IN :reported LIMIT ' + QUEUE_MAX));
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

        /** The graduates' space and every class space: classes that aren't finished, and any class with posts. */
        List<Object> spaces() {
            Map<Id, Integer> counts = new Map<Id, Integer>();
            Map<Id, DateTime> latest = new Map<Id, DateTime>();
            Integer grads = 0;
            DateTime gradsLatest;
            for (AggregateResult a : [SELECT Space__c s, Cohort__c c, COUNT(Id) n, MAX(CreatedDate) t FROM WCF_Community_Post__c
                    WHERE Status__c != :WCF_Forum.REMOVED GROUP BY Space__c, Cohort__c LIMIT 500]) {
                if ((String) a.get('s') == WCF_Forum.GRADUATES) { grads += (Integer) a.get('n'); gradsLatest = (DateTime) a.get('t'); continue; }
                Id c = (Id) a.get('c');
                if (c == null) continue;
                counts.put(c, (Integer) a.get('n'));
                latest.put(c, (DateTime) a.get('t'));
            }
            List<Object> out = new List<Object>();
            out.add(new Map<String, Object>{ 'kind' => 'graduates', 'cohort' => null, 'name' => null, 'posts' => grads, 'lastPostOn' => WCF_Forum.stamp(gradsLatest) });
            Set<Id> withPosts = counts.keySet();
            for (Cohort__c c : [SELECT Id, Name FROM Cohort__c WHERE Id IN :withPosts OR (Status__c != 'Completed' AND Status__c != 'Cancelled')
                    ORDER BY Start_Date__c DESC NULLS LAST, Name ASC LIMIT :SPACES_MAX]) {
                out.add(new Map<String, Object>{ 'kind' => 'class', 'cohort' => c.Id, 'name' => c.Name,
                    'posts' => counts.containsKey(c.Id) ? counts.get(c.Id) : 0, 'lastPostOn' => WCF_Forum.stamp(latest.get(c.Id)) });
            }
            return out;
        }

        /** One page of a space as staff see it: every thread and reply, whatever its state, newest activity first. */
        Map<String, Object> threads(WCF_Forum.Space s, DateTime beforeAt, Id beforeId) {
            String pick = s.picklist();
            Id cohort = s.cohortId;
            Integer take = WCF_Forum.PAGE + 1;
            String q = 'SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Parent__c = null AND Space__c = :pick AND Cohort__c = :cohort';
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
            List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Author__c, Status__c, Shown_On__c FROM WCF_Community_Post__c WHERE Id = :postId FOR UPDATE];
            if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
            WCF_Community_Post__c p = ps[0];
            if (WCF_AppSafety.isOwn(p.Author__c)) throw WCF_Forum.stop(403, 'own_record');
            if (p.Status__c == WCF_Forum.REMOVED) throw WCF_Forum.stop(409, 'gone');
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

        /** WCF's own words in a space, shown at once. Members see "WCF", never the staff member's name. */
        Map<String, Object> say(WCF_Forum.Space s, Id parent, String text) {
            Id threadId;
            String pick;
            Id cohort;
            if (parent != null) {
                List<WCF_Community_Post__c> ps = [SELECT Id, Parent__c, Space__c, Cohort__c FROM WCF_Community_Post__c WHERE Id = :parent];
                if (ps.isEmpty()) throw WCF_Forum.stop(404, 'not_found');
                threadId = ps[0].Parent__c == null ? ps[0].Id : ps[0].Parent__c;
                pick = ps[0].Space__c;
                cohort = ps[0].Cohort__c;
            } else {
                pick = s.picklist();
                cohort = s.cohortId;
            }
            DateTime now = System.now();
            WCF_Community_Post__c p = new WCF_Community_Post__c(Staff_Author__c = UserInfo.getUserId(), Space__c = pick, Cohort__c = cohort,
                Parent__c = threadId, Body__c = text, Status__c = WCF_Forum.SHOWN, Shown_On__c = now, Last_Activity__c = threadId == null ? now : null);
            insert p;
            if (threadId != null) WCF_Forum.touch(threadId);
            return one(p.Id);
        }

        Map<String, Object> one(Id postId) {
            WCF_Community_Post__c p = (WCF_Community_Post__c) Database.query('SELECT ' + FIELDS + ' FROM WCF_Community_Post__c WHERE Id = :postId');
            return view(p, reports(new Set<Id>{ postId }).get(postId));
        }

        /** One post as a moderator sees it. On their own post as a participant: the words, and nothing about its handling. */
        Map<String, Object> view(WCF_Community_Post__c p, List<Object> reps) {
            Boolean own = WCF_AppSafety.isOwn(p.Author__c);
            String thread = p.Parent__r == null || p.Parent__r.Body__c == null ? null : p.Parent__r.Body__c.left(EXCERPT);
            Map<String, Object> decided = own || p.Decision__c == null ? null : new Map<String, Object>{
                'action' => p.Decision__c == 'Shown' ? 'show' : 'hide', 'by' => p.Decided_By__r == null ? null : p.Decided_By__r.Name,
                'on' => WCF_Forum.stamp(p.Decided_On__c), 'reason' => key(WCF_Forum.HIDE_REASONS, p.Hidden_Reason__c)
            };
            return new Map<String, Object>{
                'id' => p.Id, 'ref' => p.Name, 'kind' => WCF_Forum.kindOf(p.Space__c), 'cohort' => p.Cohort__c,
                'space' => p.Cohort__r == null ? null : p.Cohort__r.Name, 'replyTo' => p.Parent__c, 'replyToText' => thread,
                'author' => p.Author__c == null ? null : new Map<String, Object>{ 'personId' => p.Author__c, 'name' => p.Author__r.Name },
                'postedBy' => p.Author__c != null || p.Staff_Author__r == null ? null : p.Staff_Author__r.Name,
                'text' => p.Body__c, 'at' => WCF_Forum.stamp(p.CreatedDate), 'status' => p.Status__c == null ? null : p.Status__c.toLowerCase(),
                'heldFor' => own ? null : p.Held_For__c == WCF_Forum.HELD_WATCH ? 'watch' : p.Held_For__c == WCF_Forum.HELD_REPORTED ? 'reported'
                    : p.Held_For__c == WCF_Forum.HELD_REVIEW ? 'review' : null,
                'watch' => !own && p.Watch_Match__c == true, 'reports' => own || reps == null ? new List<Object>() : reps,
                'decided' => decided, 'own' => own
            };
        }

        String key(Map<String, String> choices, String picked) {
            for (String k : choices.keySet()) if (choices.get(k) == picked) return k;
            return null;
        }
    }
}
