/**
 * WCF_MemberTrainingSessions: one-on-one training for a dog handler (Seth, Dec 24 2026). The handler asks for a Zoom session
 * with a trainer about their dog, sees when it is, and afterwards reads the notes the trainer shared.
 *
 *   GET  /services/apexrest/wcfmembertrainsession/v1/mine?contact=<Contact Id>
 *   POST .../ask     {contact, dog, topics:[skill], ask, days:[Mon..Sun], times:[Morning|Afternoon|Evening]}
 *   POST .../time    {contact, session, days, times}   the time set doesn't work: back to the trainers for another one
 *   POST .../cancel  {contact, session}                before it starts
 *   POST .../seen    {contact, session}                they opened the notes
 *
 * Every answer is the handler's own list as it is now and names their Contact, which the app checks. Runs as the member service
 * user ("without sharing"), so each query is held to the asked-for Contact and to the dogs matched with them now. What leaves:
 * their own words, the time, the Zoom link while a session is set, and the notes once shared. Never the trainer's name, the rough
 * notes, or that there is a draft. Rules and words shared with WCF_AppTrainingSessions. Contract mirrored in worker/training-sessions.ts.
 */
@RestResource(urlMapping='/wcfmembertrainsession/v1/*')
global without sharing class WCF_MemberTrainingSessions {
    static final Integer ASK_MAX = 1000, TOPICS_MAX = 5, LIST_MAX = 100;
    /** A session WCF called off stays on the page this long. */
    static final Integer OFF_DAYS = 30;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'mine') throw WCF_AppNextClass.stop(404, 'not_found');
            WCF_AppNextClass.send(200, mine(who(req.params.get('contact'))));
        } catch (Exception e) { WCF_AppNextClass.failed('member sessions GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            Map<String, Object> b = WCF_AppNextClass.body(req);
            Id cid = who(b.get('contact'));
            if (r == 'ask') ask(cid, b);
            else if (r == 'time') newTime(cid, b);
            else if (r == 'cancel') cancel(cid, b);
            else if (r == 'seen') seen(cid, b);
            else throw WCF_AppNextClass.stop(404, 'not_found');
            WCF_AppNextClass.send(200, mine(cid));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('member sessions POST', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_AppNextClass.toId(raw, Contact.SObjectType);
        if (cid == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        if ([SELECT Id FROM Contact WHERE Id = :cid].isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
        return cid;
    }

    /** The dogs matched with them now, by Id. */
    static Map<Id, String> dogs(Id cid) {
        Map<Id, String> out = new Map<Id, String>();
        for (Placement__c p : [SELECT Dog__c, Dog__r.Name FROM Placement__c WHERE Recipient__c = :cid AND Placement_Status__c IN :WCF_Training.MATCHED AND Dog__c != null
                ORDER BY Placement_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 10]) out.put(p.Dog__c, p.Dog__r.Name);
        return out;
    }

    static Map<String, Object> mine(Id cid) {
        Map<Id, String> theirs = dogs(cid);
        List<Object> dogRows = new List<Object>(), rows = new List<Object>();
        for (Id d : theirs.keySet()) dogRows.add(new Map<String, Object>{ 'id' => d, 'name' => theirs.get(d) });
        DateTime offSince = System.now().addDays(-OFF_DAYS);
        for (WCF_Training_Session__c s : [SELECT Id, Dog__c, Status__c, Topics__c, Ask__c, Days__c, Times__c, New_Time__c, Starts_At__c, Minutes__c, Meeting_Link__c, Cancelled_By__c,
                Worked_On__c, How_It_Went__c, Practice_Next__c, Watch_For__c, Shared_On__c, Seen_On__c, CreatedDate FROM WCF_Training_Session__c
                WHERE Handler__c = :cid AND Dog__c IN :theirs.keySet()
                AND (Status__c != :WCF_AppTrainingSessions.CANCELLED OR (Cancelled_By__c = 'WCF' AND LastModifiedDate >= :offSince))
                ORDER BY CreatedDate DESC, Name DESC LIMIT :LIST_MAX]) {
            Boolean isSet = s.Status__c == WCF_AppTrainingSessions.SCHEDULED, shared = s.Status__c == WCF_AppTrainingSessions.DONE && s.Shared_On__c != null;
            rows.add(new Map<String, Object>{ 'id' => s.Id, 'dogId' => s.Dog__c, 'status' => s.Status__c, 'topics' => WCF_AppTrainingSessions.split(s.Topics__c), 'ask' => s.Ask__c,
                'days' => WCF_AppTrainingSessions.split(s.Days__c), 'times' => WCF_AppTrainingSessions.split(s.Times__c), 'newTime' => s.New_Time__c,
                'askedOn' => WCF_AppTrainingSessions.iso(s.CreatedDate), 'startsAt' => isSet || shared ? WCF_AppTrainingSessions.iso(s.Starts_At__c) : null, 'minutes' => isSet || shared ? s.Minutes__c : null,
                'link' => isSet ? s.Meeting_Link__c : null, 'sharedOn' => shared ? WCF_AppTrainingSessions.iso(s.Shared_On__c) : null, 'seen' => shared && s.Seen_On__c != null,
                'workedOn' => shared ? s.Worked_On__c : null, 'howItWent' => shared ? s.How_It_Went__c : null, 'practiceNext' => shared ? s.Practice_Next__c : null, 'watchFor' => shared ? s.Watch_For__c : null });
        }
        return new Map<String, Object>{ 'contactId' => cid, 'dogs' => dogRows, 'topics' => WCF_AppTrainingSessions.topics(), 'sessions' => rows };
    }

    static void ask(Id cid, Map<String, Object> b) {
        only(b, new Set<String>{ 'contact', 'dog', 'topics', 'ask', 'days', 'times' });
        Id dog = WCF_AppNextClass.toId(b.get('dog'), Dog__c.SObjectType);
        String topics = picks(b.get('topics'), WCF_AppTrainingSessions.topics(), TOPICS_MAX);
        Object words = b.get('ask');
        if (words != null && (!(words instanceof String) || ((String) words).length() > ASK_MAX)) throw WCF_AppNextClass.stop(400, 'bad_request');
        String said = WCF_MemberEvents.text((String) words, ASK_MAX);
        if (topics == null && said == null) throw WCF_AppNextClass.stop(400, 'empty');
        // One ask at a time: a second press waits here and then finds the first.
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        if (dog == null || !dogs(cid).containsKey(dog)) throw WCF_AppNextClass.stop(409, 'not_your_dog');
        for (WCF_Training_Session__c s : [SELECT Status__c, Starts_At__c, Minutes__c FROM WCF_Training_Session__c WHERE Handler__c = :cid AND Dog__c = :dog
                AND Status__c IN (:WCF_AppTrainingSessions.ASKED, :WCF_AppTrainingSessions.SCHEDULED) LIMIT 200])
            if (s.Status__c == WCF_AppTrainingSessions.ASKED || !WCF_AppTrainingSessions.over(s)) throw WCF_AppNextClass.stop(409, 'already_asked');
        insert new WCF_Training_Session__c(Handler__c = cid, Dog__c = dog, Status__c = WCF_AppTrainingSessions.ASKED, Topics__c = topics, Ask__c = said,
            Days__c = picks(b.get('days'), WCF_AppTrainingSessions.DAYS, 7), Times__c = picks(b.get('times'), WCF_AppTrainingSessions.TIMES, 3));
    }

    static void newTime(Id cid, Map<String, Object> b) {
        only(b, new Set<String>{ 'contact', 'session', 'days', 'times' });
        WCF_Training_Session__c s = theirs(cid, b);
        if (s.Status__c != WCF_AppTrainingSessions.SCHEDULED || s.Starts_At__c <= System.now()) throw WCF_AppNextClass.stop(409, 'too_late');
        update new WCF_Training_Session__c(Id = s.Id, Status__c = WCF_AppTrainingSessions.ASKED, New_Time__c = true, Starts_At__c = null, Meeting_Link__c = null,
            Days__c = picks(b.get('days'), WCF_AppTrainingSessions.DAYS, 7), Times__c = picks(b.get('times'), WCF_AppTrainingSessions.TIMES, 3));
    }

    static void cancel(Id cid, Map<String, Object> b) {
        only(b, new Set<String>{ 'contact', 'session' });
        WCF_Training_Session__c s = theirs(cid, b);
        if (s.Status__c != WCF_AppTrainingSessions.ASKED && (s.Status__c != WCF_AppTrainingSessions.SCHEDULED || s.Starts_At__c <= System.now())) throw WCF_AppNextClass.stop(409, 'too_late');
        update new WCF_Training_Session__c(Id = s.Id, Status__c = WCF_AppTrainingSessions.CANCELLED, Cancelled_By__c = 'Handler', Meeting_Link__c = null);
    }

    static void seen(Id cid, Map<String, Object> b) {
        only(b, new Set<String>{ 'contact', 'session' });
        WCF_Training_Session__c s = theirs(cid, b);
        if (s.Status__c != WCF_AppTrainingSessions.DONE || s.Shared_On__c == null) throw WCF_AppNextClass.stop(404, 'not_found');
        if (s.Seen_On__c == null) update new WCF_Training_Session__c(Id = s.Id, Seen_On__c = System.now());
    }

    /** One of their own sessions, about a dog matched with them now, locked. Anyone else's looks like one that isn't there. */
    static WCF_Training_Session__c theirs(Id cid, Map<String, Object> b) {
        Id sid = WCF_AppNextClass.toId(b.get('session'), WCF_Training_Session__c.SObjectType);
        List<WCF_Training_Session__c> ss = sid == null ? new List<WCF_Training_Session__c>()
            : [SELECT Id, Dog__c, Status__c, Starts_At__c, Shared_On__c, Seen_On__c FROM WCF_Training_Session__c WHERE Id = :sid AND Handler__c = :cid FOR UPDATE];
        if (ss.isEmpty() || !dogs(cid).containsKey(ss[0].Dog__c)) throw WCF_AppNextClass.stop(404, 'not_found');
        return ss[0];
    }

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }

    /** Some of the choices, in the choices' own order, as one line of text; null when nothing was picked. */
    static String picks(Object raw, List<String> choices, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > max) throw WCF_AppNextClass.stop(400, 'bad_request');
        Set<Object> picked = new Set<Object>((List<Object>) raw);
        List<String> out = new List<String>();
        for (String c : choices) if (picked.contains(c)) out.add(c);
        String joined = String.join(out, ';');
        if (out.size() != ((List<Object>) raw).size() || joined.length() > 255) throw WCF_AppNextClass.stop(400, 'bad_request');
        return out.isEmpty() ? null : joined;
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmembertrainsession/v1/').removeEnd('/').toLowerCase();
    }
}
