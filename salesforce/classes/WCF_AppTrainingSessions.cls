/**
 * WCF_AppTrainingSessions: one-on-one training, the trainers' side (Seth, Dec 24 2026). The shared lessons stay general; what is
 * particular to one dog comes from these sessions. A trainer gives an ask a time and a Zoom link, writes rough notes while they
 * talk, then shares a tidy version with the handler. Always as the signed-in staff member ("with sharing", USER_MODE), and only
 * with edit access to these sessions, which the WCF_Training_Staff permission set gives.
 *
 *   GET  /services/apexrest/wcfapp/v1/training-sessions/list          everything open, the latest finished ones, and who can take one
 *   GET  /services/apexrest/wcfapp/v1/training-sessions/one?id=       one session with its notes, and what was shared before about the same dog
 *   POST .../schedule {id, rev, startsAt, minutes, trainer, link}     set it, or change what was set
 *   POST .../notes    {id, rev, rough, workedOn, howItWent, practiceNext, watchFor, share}
 *   POST .../cancel   {id, rev}
 *
 * rev is what the page last saw: if someone else changed the session since, nothing is saved ("changed"). The answer to a POST is
 * the session as it is now, plus "email": where the app may tell the handler, or null when WCF may not write to them. The app
 * never passes that on to the browser. Nobody sees or works on their own session (WCF_AppSafety.isOwn). A handler never sees the
 * rough notes, a draft, or a name. Never an agent tool. Contract mirrored in the app's worker/training-sessions-staff.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/training-sessions/*')
global with sharing class WCF_AppTrainingSessions {
    public static final String ASKED = 'Asked', SCHEDULED = 'Scheduled', DONE = 'Done', CANCELLED = 'Cancelled';
    public static final List<String> DAYS = new List<String>{ 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun' }, TIMES = new List<String>{ 'Morning', 'Afternoon', 'Evening' };
    static final Integer ROUGH_MAX = 10000, PART_MAX = 2000, DONE_SHOWN = 100, EARLIER = 5, AHEAD_DAYS = 365;
    static final List<Integer> LENGTHS = new List<Integer>{ 15, 20, 30, 45, 60, 90 };
    /** A link that joins a Zoom meeting (/j/, /w/ or a personal room), and nothing else. Never /s/, which starts it as the host. */
    static final Pattern ZOOM = Pattern.compile('https://([a-z0-9-]+\\.)*zoom\\.us/(j|w|my)/[A-Za-z0-9._~/?&=%+-]+');

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'list' && r != 'one') throw WCF_AppNextClass.stop(404, 'not_found');
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            WCF_AppNextClass.send(200, r == 'list' ? everything() : one(load(req.params.get('id'), false)));
        } catch (Exception e) { WCF_AppNextClass.failed('training-sessions GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            if (r != 'schedule' && r != 'notes' && r != 'cancel') throw WCF_AppNextClass.stop(404, 'not_found');
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            WCF_Training_Session__c s = load(b.get('id'), true);
            if (b.get('rev') != rev(s)) throw WCF_AppNextClass.stop(409, 'changed');
            if (r == 'schedule') schedule(s, b);
            else if (r == 'notes') notes(s, b);
            else cancel(s, b);
            Map<String, Object> out = one(load(s.Id, false));
            out.put('email', new Mailbox().forPerson(s.Handler__c));
            WCF_AppNextClass.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('training-sessions POST', e);
        }
    }

    /** Whoever may work on these sessions. */
    public static Boolean allowed() { return Schema.sObjectType.WCF_Training_Session__c.fields.Shared_On__c.isUpdateable(); }

    // =========================== reading ===========================

    static final String FIELDS = 'SELECT Id, Handler__c, Handler__r.Name, Dog__c, Dog__r.Name, Status__c, Topics__c, Ask__c, Days__c, Times__c, New_Time__c, Trainer__c, Trainer__r.Name, '
        + 'Starts_At__c, Minutes__c, Meeting_Link__c, Rough_Notes__c, Worked_On__c, How_It_Went__c, Practice_Next__c, Watch_For__c, Shared_On__c, Seen_On__c, CreatedDate FROM WCF_Training_Session__c ';

    static Map<String, Object> everything() {
        List<Object> rows = new List<Object>();
        List<String> open = new List<String>{ ASKED, SCHEDULED };
        String finished = DONE;
        Integer most = DONE_SHOWN;
        List<WCF_Training_Session__c> found = Database.query(FIELDS + 'WHERE Status__c IN :open AND Handler__c != null ORDER BY CreatedDate ASC LIMIT 500', AccessLevel.USER_MODE);
        found.addAll((List<WCF_Training_Session__c>) Database.query(FIELDS + 'WHERE Status__c = :finished AND Handler__c != null ORDER BY Shared_On__c DESC LIMIT :most', AccessLevel.USER_MODE));
        for (WCF_Training_Session__c s : found) if (!WCF_AppSafety.isOwn(s.Handler__c)) rows.add(row(s));
        return new Map<String, Object>{ 'sessions' => rows, 'trainers' => trainers() };
    }

    static List<Object> trainers() {
        List<Object> out = new List<Object>();
        Set<Id> can = WCF_AppStaff.assigned('WCF_Training_Staff');
        for (User u : [SELECT Id, Name FROM User WHERE Id IN :can AND IsActive = true ORDER BY Name LIMIT 100])
            out.add(new Map<String, Object>{ 'id' => u.Id, 'name' => u.Name, 'me' => u.Id == UserInfo.getUserId() });
        return out;
    }

    static Map<String, Object> row(WCF_Training_Session__c s) {
        return new Map<String, Object>{ 'id' => s.Id, 'personId' => s.Handler__c, 'person' => s.Handler__r.Name, 'dog' => s.Dog__c == null ? null : s.Dog__r.Name, 'status' => s.Status__c,
            'topics' => split(s.Topics__c), 'ask' => s.Ask__c, 'days' => split(s.Days__c), 'times' => split(s.Times__c), 'newTime' => s.New_Time__c, 'askedOn' => iso(s.CreatedDate),
            'trainerId' => s.Trainer__c, 'trainer' => s.Trainer__c == null ? null : s.Trainer__r.Name, 'startsAt' => iso(s.Starts_At__c), 'minutes' => s.Minutes__c, 'link' => s.Meeting_Link__c,
            'sharedOn' => iso(s.Shared_On__c), 'seenOn' => iso(s.Seen_On__c) };
    }

    static Map<String, Object> one(WCF_Training_Session__c s) {
        Map<String, Object> out = row(s);
        out.putAll(parts(s));
        out.put('rough', s.Rough_Notes__c);
        out.put('rev', rev(s));
        List<Object> earlierOnes = new List<Object>();
        String finished = DONE;
        Integer most = EARLIER;
        Id sid = s.Id, dog = s.Dog__c, person = s.Handler__c;
        if (dog != null) for (WCF_Training_Session__c e : (List<WCF_Training_Session__c>) Database.query(FIELDS
                + 'WHERE Dog__c = :dog AND Handler__c = :person AND Id != :sid AND Status__c = :finished ORDER BY Shared_On__c DESC LIMIT :most', AccessLevel.USER_MODE)) {
            Map<String, Object> p = parts(e);
            p.put('id', e.Id);
            p.put('startsAt', iso(e.Starts_At__c));
            earlierOnes.add(p);
        }
        out.put('earlier', earlierOnes);
        return out;
    }
    static Map<String, Object> parts(WCF_Training_Session__c s) {
        return new Map<String, Object>{ 'workedOn' => s.Worked_On__c, 'howItWent' => s.How_It_Went__c, 'practiceNext' => s.Practice_Next__c, 'watchFor' => s.Watch_For__c };
    }

    /** One about the person asking looks the same as one that isn't there. */
    static WCF_Training_Session__c load(Object raw, Boolean toChange) {
        Id sid = WCF_AppNextClass.toId(raw, WCF_Training_Session__c.SObjectType);
        if (sid == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        List<WCF_Training_Session__c> ss = Database.query(FIELDS + 'WHERE Id = :sid AND Handler__c != null' + (toChange ? ' FOR UPDATE' : ''), AccessLevel.USER_MODE);
        if (ss.isEmpty() || WCF_AppSafety.isOwn(ss[0].Handler__c)) throw WCF_AppNextClass.stop(404, 'not_found');
        return ss[0];
    }

    /** What a trainer could be about to overwrite. That the handler opened the notes isn't part of it. */
    @TestVisible static String rev(WCF_Training_Session__c s) {
        String all = JSON.serialize(new List<Object>{ s.Status__c, s.New_Time__c, s.Trainer__c, iso(s.Starts_At__c), s.Minutes__c == null ? null : s.Minutes__c.intValue(), s.Meeting_Link__c,
            s.Rough_Notes__c, s.Worked_On__c, s.How_It_Went__c, s.Practice_Next__c, s.Watch_For__c });
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(all))).left(32);
    }

    // =========================== changing ===========================

    static void schedule(WCF_Training_Session__c s, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'rev', 'startsAt', 'minutes', 'trainer', 'link' });
        if (s.Status__c != ASKED && s.Status__c != SCHEDULED) throw WCF_AppNextClass.stop(409, 'closed');
        DateTime at = whenOf(b.get('startsAt'));
        Id trainer = WCF_AppNextClass.toId(b.get('trainer'), User.SObjectType);
        if (at == null || trainer == null || !(b.get('minutes') instanceof Integer) || !LENGTHS.contains((Integer) b.get('minutes'))) throw WCF_AppNextClass.stop(400, 'bad_request');
        if (at <= System.now() || at > System.now().addDays(AHEAD_DAYS)) throw WCF_AppNextClass.stop(400, 'bad_time');
        String link = b.get('link') instanceof String ? ((String) b.get('link')).trim() : '';
        if (link.length() > 255 || !ZOOM.matcher(link).matches() || link.containsIgnoreCase('zak=')) throw WCF_AppNextClass.stop(400, 'bad_link');
        if (!WCF_AppStaff.assigned('WCF_Training_Staff').contains(trainer)) throw WCF_AppNextClass.stop(400, 'bad_trainer');
        if (WCF_AppSafety.isOwnFor(trainer, s.Handler__c)) throw WCF_AppNextClass.stop(400, 'bad_trainer');
        Database.update(new WCF_Training_Session__c(Id = s.Id, Status__c = SCHEDULED, New_Time__c = false, Starts_At__c = at, Minutes__c = (Integer) b.get('minutes'),
            Trainer__c = trainer, Meeting_Link__c = link), AccessLevel.USER_MODE);
    }

    static void notes(WCF_Training_Session__c s, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'rev', 'rough', 'workedOn', 'howItWent', 'practiceNext', 'watchFor', 'share' });
        if (!(b.get('share') instanceof Boolean)) throw WCF_AppNextClass.stop(400, 'bad_request');
        Boolean share = (Boolean) b.get('share');
        if (s.Status__c != SCHEDULED && s.Status__c != DONE) throw WCF_AppNextClass.stop(409, 'closed');
        // Once shared, what is saved is what the handler reads: there is no draft beside it.
        if (s.Status__c == DONE && !share) throw WCF_AppNextClass.stop(409, 'already_shared');
        WCF_Training_Session__c up = new WCF_Training_Session__c(Id = s.Id, Rough_Notes__c = words(b.get('rough'), ROUGH_MAX), Worked_On__c = words(b.get('workedOn'), PART_MAX),
            How_It_Went__c = words(b.get('howItWent'), PART_MAX), Practice_Next__c = words(b.get('practiceNext'), PART_MAX), Watch_For__c = words(b.get('watchFor'), PART_MAX));
        if (share) {
            if (s.Starts_At__c > System.now()) throw WCF_AppNextClass.stop(409, 'not_yet');
            if (up.Worked_On__c == null && up.How_It_Went__c == null && up.Practice_Next__c == null && up.Watch_For__c == null) throw WCF_AppNextClass.stop(400, 'empty');
            up.Status__c = DONE;
            up.Meeting_Link__c = null;
            up.Shared_On__c = System.now();
            up.Seen_On__c = null;
        }
        Database.update(up, AccessLevel.USER_MODE);
    }

    static void cancel(WCF_Training_Session__c s, Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'rev' });
        if (s.Status__c != ASKED && s.Status__c != SCHEDULED) throw WCF_AppNextClass.stop(409, 'closed');
        Database.update(new WCF_Training_Session__c(Id = s.Id, Status__c = CANCELLED, Cancelled_By__c = 'WCF', Meeting_Link__c = null), AccessLevel.USER_MODE);
    }

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw WCF_AppNextClass.stop(400, 'bad_request');
        return WCF_MemberEvents.text((String) raw, max);
    }
    static DateTime whenOf(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:00Z', (String) raw)) return null;
        try { return (DateTime) JSON.deserialize('"' + raw + '"', DateTime.class); } catch (Exception e) { return null; }
    }

    // =========================== shared with WCF_MemberTrainingSessions ===========================

    /** A session whose planned time has passed. */
    public static Boolean over(WCF_Training_Session__c s) {
        return s.Starts_At__c != null && s.Starts_At__c.addMinutes(s.Minutes__c == null ? 60 : s.Minutes__c.intValue()) < System.now();
    }
    /** What a handler can ask about: the practice log's skills, so WCF changes one list for both. */
    public static List<String> topics() {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry e : WCF_Practice_Session__c.Skills__c.getDescribe().getPicklistValues()) if (e.isActive()) out.add(e.getValue());
        return out;
    }
    public static List<String> split(String s) { return String.isBlank(s) ? new List<String>() : s.split(';'); }
    public static String iso(DateTime d) { return d == null ? null : d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }

    /** Where WCF may write to a handler about their session, or null. More than a trainer's own access shows, so it is read here alone. */
    without sharing class Mailbox {
        String forPerson(Id person) {
            Contact c = [SELECT Email, HasOptedOutOfEmail, npsp__Do_Not_Contact__c, npsp__Deceased__c FROM Contact WHERE Id = :person];
            return c.HasOptedOutOfEmail == true || c.npsp__Do_Not_Contact__c == true || c.npsp__Deceased__c == true ? null : c.Email;
        }
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/training-sessions/').removeEnd('/').toLowerCase();
    }
}
