/**
 * WCF_AppRunClass: running a Resiliency class, for staff in the WCF web app (Seth, Dec 23 2026: the instructor who holds the
 * meetings "can quickly and easily set up the Zoom, edit their uploaded slides for each week, all that").
 * Called AS THE SIGNED-IN STAFF USER ("with sharing", USER_MODE), with the WCF_Class_Staff custom permission or on the Class facilitator track.
 *
 *   GET  /services/apexrest/wcfapp/v1/run-class/class[?id=<Cohort__c Id>]
 *        One class (the one that meets next, if none is named): its seven nights, where Zoom stands, each week's slides in short.
 *   POST /services/apexrest/wcfapp/v1/run-class/zoom    {"cohort"}   makes the class's Zoom meeting if it has none, and registers
 *        everyone enrolled who has no Zoom link yet (WCF_ZoomCohortProvisioner, in the background). ZOOM EMAILS EACH OF THEM.
 *        409 "busy" while a run asked for here hasn't finished: two at once would make two meetings.
 *   POST /services/apexrest/wcfapp/v1/run-class/start   {"cohort"}   {"url", "pass"}: Zoom's link that opens the meeting as its host, and the meeting's passcode, which that link leaves out.
 *        Only around a class night. Whoever has the link runs the meeting: it is never saved or logged.
 *   GET  /services/apexrest/wcfapp/v1/run-class/slides?week=1..7[&version=<Id>]   one week's slides and its earlier saves
 *   POST /services/apexrest/wcfapp/v1/run-class/slides  {"week","base","title","count","slides":"<JSON>"}
 *        A save adds a version and never changes an old one. base = the version it was changed from: 409 "changed" if there is a newer one.
 *   POST /services/apexrest/wcfapp/v1/run-class/picture?week=1..7   a JPEG for a slide   {"id"}
 *   GET  /services/apexrest/wcfapp/v1/run-class/picture?id=<ContentVersion Id>
 *
 * One set of slides a week, used by every class. Contract mirrored in the app's worker/run-class.ts, which checks every slide.
 */
@RestResource(urlMapping='/wcfapp/v1/run-class/*')
global with sharing class WCF_AppRunClass {
    static final Integer WEEKS = 7, SLIDES_MAX = 80, TITLE_MAX = 120, DECK_MAX = 130000, PICTURE_MAX = 1500000, EARLIER = 20;
    /** Class can be started from this long before it begins until this long after it ends. */
    static final Integer BEFORE_MIN = 120, AFTER_MIN = 60;
    static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppNextClass.runs()) throw no(403, 'forbidden');
            String r = route(req);
            if (r == 'class') {
                Id cid = idOf(req, 'id', Cohort__c.SObjectType);
                WCF_AppNextClass.send(200, board(cid));
            } else if (r == 'slides') {
                Integer w = weekOf(req.params.get('week'));
                WCF_AppNextClass.send(200, deck(w, idOf(req, 'version', WCF_Class_Deck_Version__c.SObjectType)));
            } else if (r == 'picture') {
                Id v = idOf(req, 'id', ContentVersion.SObjectType);
                if (v == null) throw no(400, 'bad_id');
                sendPicture(v);
            } else throw no(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('run-class GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp;
        try {
            if (!WCF_AppNextClass.runs()) throw no(403, 'forbidden');
            String r = route(req);
            // No savepoint here: Salesforce refuses to call Zoom after one.
            if (r == 'start') { WCF_AppNextClass.send(200, hostLink(cohortIn(req))); return; }
            sp = Database.setSavepoint();
            if (r == 'zoom') { zoom(cohortIn(req)); WCF_AppNextClass.send(200, new Map<String, Object>{ 'ok' => true }); }
            else if (r == 'slides') WCF_AppNextClass.send(200, save(WCF_AppNextClass.body(req)));
            else if (r == 'picture') WCF_AppNextClass.send(200, new Map<String, Object>{ 'id' => savePicture(weekOf(req.params.get('week')), req.requestBody) });
            else throw no(404, 'not_found');
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            WCF_AppNextClass.failed('run-class POST', e);
        }
    }

    // =========================== the class and its Zoom ===========================

    static Map<String, Object> board(Id cid) {
        Date today = WCF_AppApi.todayEt();
        List<Object> classes = new List<Object>();
        Cohort__c c;
        List<Cohort__c> open = openClasses();
        for (Cohort__c k : open) classes.add(new Map<String, Object>{ 'id' => k.Id, 'name' => k.Name, 'status' => k.Status__c });
        if (cid == null && !open.isEmpty()) cid = meetsNext(open).Id;
        if (cid != null) c = cohort(cid);

        List<Object> nights = new List<Object>();
        Integer people = 0, linked = 0;
        if (c != null) {
            List<Date> ds = datesOf(c);
            for (Integer i = 0; i < WEEKS; i++) {
                Datetime at = startsAt(c, ds[i]);
                nights.add(new Map<String, Object>{ 'week' => i + 1, 'date' => ds[i] == null ? null : String.valueOf(ds[i]), 'at' => at,
                    'opens' => at == null ? null : at.addMinutes(-BEFORE_MIN), 'closes' => at == null ? null : at.addMinutes(minutes(c) + AFTER_MIN) });
            }
            for (Program_Enrollment__c pe : [SELECT Zoom_Registrant_ID__c FROM Program_Enrollment__c WHERE Cohort__c = :c.Id AND Status__c IN :SEATED WITH USER_MODE LIMIT 500]) {
                people++;
                if (pe.Zoom_Registrant_ID__c != null) linked++;
            }
        }
        List<Object> decks = new List<Object>();
        for (WCF_Class_Deck__c d : [SELECT Week__c, (SELECT Title__c, Slide_Count__c, CreatedDate FROM Versions__r ORDER BY Name DESC LIMIT 1) FROM WCF_Class_Deck__c WITH USER_MODE ORDER BY Week__c LIMIT 7])
            for (WCF_Class_Deck_Version__c v : d.Versions__r)
                decks.add(new Map<String, Object>{ 'week' => d.Week__c.intValue(), 'title' => v.Title__c, 'slides' => v.Slide_Count__c.intValue(), 'savedOn' => v.CreatedDate });
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => String.valueOf(today), 'classes' => classes, 'nights' => nights, 'decks' => decks,
            'cohort' => c == null ? null : new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'status' => c.Status__c, 'dayTime' => c.Session_Day_Time__c,
                'minutes' => c.Session_Length_Minutes__c == null ? null : (Object) minutes(c) },
            'zoom' => new Map<String, Object>{ 'meeting' => c == null ? null : c.Zoom_Meeting_ID__c, 'people' => people, 'linked' => linked, 'needs' => c == null ? new List<String>() : needs(c) }
        };
    }

    /** The classes being planned or running now. */
    public static List<Cohort__c> openClasses() {
        return [SELECT Id, Name, Status__c, Session_1_Date__c, Session_2_Date__c, Session_3_Date__c, Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c
            FROM Cohort__c WHERE Status__c IN ('Planned', 'Active') WITH USER_MODE ORDER BY Session_1_Date__c ASC NULLS LAST, Name LIMIT 20];
    }
    /** The one with the next class night; with no night left, the first of them. */
    public static Cohort__c meetsNext(List<Cohort__c> open) {
        Date today = WCF_AppApi.todayEt(), first;
        Cohort__c soonest = open[0];
        for (Cohort__c k : open) for (Date d : datesOf(k)) if (d != null && d >= today && (first == null || d < first)) { first = d; soonest = k; }
        return soonest;
    }

    static Cohort__c cohort(Id cid) {
        List<Cohort__c> cs = [SELECT Id, Name, Status__c, Session_Day_Time__c, Session_Start_Time__c, Session_Length_Minutes__c, Zoom_Meeting_ID__c, Session_1_Date__c, Session_2_Date__c,
            Session_3_Date__c, Session_4_Date__c, Session_5_Date__c, Session_6_Date__c, Session_7_Date__c FROM Cohort__c WHERE Id = :cid WITH USER_MODE];
        if (cs.isEmpty()) throw no(404, 'not_found');
        return cs[0];
    }
    /** Seven, in order, null where a week has no date. */
    static List<Date> datesOf(Cohort__c c) {
        return new List<Date>{ c.Session_1_Date__c, c.Session_2_Date__c, c.Session_3_Date__c, c.Session_4_Date__c, c.Session_5_Date__c, c.Session_6_Date__c, c.Session_7_Date__c };
    }
    static Integer minutes(Cohort__c c) { return c.Session_Length_Minutes__c == null ? 60 : c.Session_Length_Minutes__c.intValue(); }
    static Datetime startsAt(Cohort__c c, Date d) {
        if (d == null || c.Session_Start_Time__c == null) return null;
        return Datetime.valueOfGmt(WCF_ZoomSeriesSync.utcIso(d, c.Session_Start_Time__c).replace('T', ' ').removeEnd('Z'));
    }
    /** What WCF_ZoomCohortProvisioner would refuse, told before anyone presses the button. */
    static List<String> needs(Cohort__c c) {
        List<String> out = new List<String>();
        Date one;
        Boolean gap = false, mixed = false;
        for (Date d : datesOf(c)) {
            if (d == null) { gap = true; continue; }
            if (one == null) one = d;
            else if (Math.mod(one.daysBetween(d), 7) != 0) mixed = true;
        }
        if (gap) out.add('dates');
        if (mixed) out.add('weekday');
        if (c.Session_Start_Time__c == null) out.add('time');
        if (c.Session_Length_Minutes__c == null) out.add('length');
        return out;
    }

    static void zoom(Id cid) {
        Cohort__c c = cohort(cid);
        if (c.Status__c != 'Planned' && c.Status__c != 'Active') throw no(409, 'class_over');
        Boolean has = String.isNotBlank(c.Zoom_Meeting_ID__c);
        if (!has && !needs(c).isEmpty()) throw no(409, 'not_ready');
        if (has && [SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :cid AND Status__c IN :SEATED AND Zoom_Registrant_ID__c = null WITH USER_MODE] == 0) throw no(409, 'already');
        // One run at a time. A run saves its meeting only after Zoom has sent everyone their link, so a second one started
        // meanwhile (a second press when the page stopped waiting, or two people at once) would make a second meeting and
        // have Zoom email everyone again, with a link to the other meeting.
        if (new Jobs().zoomUnderWay()) throw no(409, 'busy');
        // And for two presses in the same instant: Salesforce refuses a second job with this name while the first still waits.
        AsyncOptions once = new AsyncOptions();
        once.DuplicateSignature = QueueableDuplicateSignature.Builder().addString('WCF_AppRunClass.zoom').build();
        try { System.enqueueJob(new WCF_ZoomCohortProvisioner(cid), once); } catch (DuplicateMessageException e) { throw no(409, 'busy'); }
    }

    /** Background jobs are read without sharing, so one person's run counts for the next person too. */
    without sharing class Jobs {
        /** A run asked for in the last 15 minutes that hasn't finished. An older one is stuck, and doesn't hold a class night up. */
        Boolean zoomUnderWay() {
            Datetime since = System.now().addMinutes(-15);
            return [SELECT COUNT() FROM AsyncApexJob WHERE JobType = 'Queueable' AND ApexClass.Name = 'WCF_ZoomCohortProvisioner'
                AND Status IN ('Holding', 'Queued', 'Preparing', 'Processing') AND CreatedDate >= :since] > 0;
        }
    }

    static Map<String, Object> hostLink(Id cid) {
        Cohort__c c = cohort(cid);
        Datetime now = System.now();
        Boolean open = false;
        for (Date d : datesOf(c)) {
            Datetime at = startsAt(c, d);
            if (at != null && now >= at.addMinutes(-BEFORE_MIN) && now < at.addMinutes(minutes(c) + AFTER_MIN)) open = true;
        }
        if (!open) throw no(409, 'not_tonight');
        if (c.Zoom_Meeting_ID__c == null || !Pattern.matches('[0-9]{9,12}', c.Zoom_Meeting_ID__c)) throw no(409, 'no_meeting');
        HttpResponse res;
        try { res = WCF_ZoomApi.send('GET', '/meetings/' + c.Zoom_Meeting_ID__c, null); } catch (System.CalloutException e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppRunClass start: ' + e.getMessage());
            throw no(409, 'zoom_down');
        }
        if (res.getStatusCode() == 404) throw no(409, 'zoom_missing');
        Map<String, Object> m = res.getStatusCode() == 200 ? WCF_ZoomApi.parse(res) : new Map<String, Object>();
        Object url = m.get('start_url');
        if (!(url instanceof String)) throw no(409, 'zoom_down');
        return new Map<String, Object>{ 'url' => url, 'pass' => m.get('password') };
    }

    // =========================== slides ===========================

    static Map<String, Object> deck(Integer week, Id version) {
        List<WCF_Class_Deck_Version__c> all = [SELECT Id, Title__c, Slide_Count__c, CreatedDate, CreatedBy.Name FROM WCF_Class_Deck_Version__c
            WHERE Deck__r.Key__c = :key(week) WITH USER_MODE ORDER BY Name DESC LIMIT :(EARLIER + 1)];
        WCF_Class_Deck_Version__c shown = all.isEmpty() ? null : all[0];
        if (version != null) {
            shown = null;
            for (WCF_Class_Deck_Version__c v : all) if (v.Id == version) shown = v;
            if (shown == null) throw no(404, 'not_found');
        }
        List<Object> earlier = new List<Object>();
        for (Integer i = 1; i < all.size(); i++) earlier.add(new Map<String, Object>{ 'id' => all[i].Id, 'on' => all[i].CreatedDate, 'by' => all[i].CreatedBy.Name, 'slides' => all[i].Slide_Count__c.intValue() });
        return new Map<String, Object>{
            'week' => week, 'version' => all.isEmpty() ? null : all[0].Id, 'earlier' => earlier,
            'title' => shown == null ? null : shown.Title__c, 'savedOn' => shown == null ? null : shown.CreatedDate, 'by' => shown == null ? null : shown.CreatedBy.Name,
            // The slides themselves are long: read only the ones asked for.
            'slides' => shown == null ? '[]' : [SELECT Slides__c FROM WCF_Class_Deck_Version__c WHERE Id = :shown.Id WITH USER_MODE].Slides__c
        };
    }

    static Map<String, Object> save(Map<String, Object> b) {
        if (!new Set<String>{ 'week', 'base', 'title', 'count', 'slides' }.equals(b.keySet())) throw no(400, 'bad_request');
        Integer week = b.get('week') instanceof Integer ? weekOf(String.valueOf(b.get('week'))) : null;
        Id base = WCF_AppNextClass.toId(b.get('base'), WCF_Class_Deck_Version__c.SObjectType);
        String title = b.get('title') instanceof String ? (String) b.get('title') : null, slides = b.get('slides') instanceof String ? (String) b.get('slides') : null;
        if (week == null || (b.get('base') != null && base == null) || title == null || title.length() > TITLE_MAX || slides == null || slides.length() > DECK_MAX) throw no(400, 'bad_request');
        Object raw;
        try { raw = JSON.deserializeUntyped(slides); } catch (Exception e) { raw = null; }
        Integer n = raw instanceof List<Object> ? ((List<Object>) raw).size() : -1;
        if (n < 0 || n > SLIDES_MAX || b.get('count') != n) throw no(400, 'bad_request');

        Id d = deckId(week);
        // One save at a time for a week, so two people pressing Save together can't both think they were first.
        List<WCF_Class_Deck__c> held = [SELECT Id FROM WCF_Class_Deck__c WHERE Id = :d FOR UPDATE];
        List<WCF_Class_Deck_Version__c> last = [SELECT Id FROM WCF_Class_Deck_Version__c WHERE Deck__c = :held[0].Id WITH USER_MODE ORDER BY Name DESC LIMIT 1];
        if ((last.isEmpty() ? null : last[0].Id) != base) throw no(409, 'changed');
        Database.insert(new WCF_Class_Deck_Version__c(Deck__c = d, Title__c = title, Slide_Count__c = n, Slides__c = slides), AccessLevel.USER_MODE);
        return deck(week, null);
    }

    static String key(Integer week) { return 'W' + week; }
    static Id deckId(Integer week) {
        List<WCF_Class_Deck__c> ds = [SELECT Id FROM WCF_Class_Deck__c WHERE Key__c = :key(week) WITH USER_MODE];
        if (!ds.isEmpty()) return ds[0].Id;
        WCF_Class_Deck__c d = new WCF_Class_Deck__c(Week__c = week, Key__c = key(week));
        Database.insert(d, AccessLevel.USER_MODE);
        return d.Id;
    }

    static Id savePicture(Integer week, Blob jpeg) {
        if (jpeg == null || jpeg.size() < 100 || jpeg.size() > PICTURE_MAX || !EncodingUtil.convertToHex(jpeg).startsWith('ffd8ff')) throw no(400, 'bad_file');
        ContentVersion v = new ContentVersion(Title = 'Slide picture, week ' + week, PathOnClient = 'slide.jpg', VersionData = jpeg, FirstPublishLocationId = deckId(week));
        insert v;
        return v.Id;
    }
    /** Only a picture that belongs to a week's slides, never any other file. */
    static void sendPicture(Id version) {
        List<ContentVersion> vs = [SELECT ContentDocumentId, ContentSize FROM ContentVersion WHERE Id = :version WITH USER_MODE];
        if (vs.isEmpty() || vs[0].ContentSize > PICTURE_MAX) throw no(404, 'not_found');
        Boolean ours = false;
        for (ContentDocumentLink l : [SELECT LinkedEntityId FROM ContentDocumentLink WHERE ContentDocumentId = :vs[0].ContentDocumentId])
            if (l.LinkedEntityId.getSObjectType() == WCF_Class_Deck__c.SObjectType) ours = true;
        if (!ours) throw no(404, 'not_found');
        RestResponse res = RestContext.response;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'image/jpeg');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = [SELECT VersionData FROM ContentVersion WHERE Id = :version].VersionData;
    }

    // =========================== plumbing ===========================

    static Exception no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/run-class/').removeEnd('/').toLowerCase();
    }
    static Integer weekOf(String s) {
        if (s == null || !Pattern.matches('[1-7]', s)) throw no(400, 'bad_request');
        return Integer.valueOf(s);
    }
    static Id idOf(RestRequest req, String name, Schema.SObjectType t) {
        String raw = req.params.get(name);
        Id i = WCF_AppNextClass.toId(raw, t);
        if (raw != null && i == null) throw no(400, 'bad_id');
        return i;
    }
    static Id cohortIn(RestRequest req) {
        Map<String, Object> b = WCF_AppNextClass.body(req);
        Id c = WCF_AppNextClass.toId(b.get('cohort'), Cohort__c.SObjectType);
        if (c == null || b.size() != 1) throw no(400, 'bad_request');
        return c;
    }
}
