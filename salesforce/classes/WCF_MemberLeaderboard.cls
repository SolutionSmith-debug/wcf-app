/**
 * WCF_MemberLeaderboard: the classes' and graduates' leaderboards on the member side of the WCF web app (Seth, Dec 24 2026).
 *
 *   GET  /services/apexrest/wcfmemberleaders/v1/board?contact=<Contact Id>
 *        Which leaderboard they are on ('class', 'graduates' or null for neither), its posted results, by first name, last initial and photo, and every result of this member's own.
 *   GET  /services/apexrest/wcfmemberleaders/v1/room?contact=&event=&list=&mark=&date=
 *        Whether this result could be sent now, asked before a long video goes up.
 *   POST /services/apexrest/wcfmemberleaders/v1/send    {"contact","event","list","mark","date","version","key","type"}
 *   POST /services/apexrest/wcfmemberleaders/v1/remove  {"contact","result"}     gone for good; their own only
 *   GET  /services/apexrest/wcfmemberleaders/v1/proofs  the storage names of proof still waiting, for the app's daily clean-up. Nothing about whose.
 *
 * Someone in a class is on that class's leaderboard only, a graduate on the graduates' (WCF_Leaderboard.placeOf); anyone else
 * can't send. What someone sends waits for an admin
 * (WCF_AppLeaderboard) and shows to nobody else before that. Anyone can always see and take off
 * their own result, also once they are on neither. One result can wait for each event.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by
 * itself, so it runs without sharing on purpose. The app takes the Contact from the signed-in member's own session and
 * checks it on every answer. Contract mirrored in the app's worker/leaderboard.ts.
 */
@RestResource(urlMapping='/wcfmemberleaders/v1/*')
global without sharing class WCF_MemberLeaderboard {
    static final String BASE = '/wcfmemberleaders/v1/';
    static final Set<String> VIDEO = new Set<String>{ 'video/mp4', 'video/quicktime' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r == 'proofs') { WCF_Fitness.send(200, proofs()); return; }
            if (r != 'board' && r != 'room') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = who(req.params.get('contact'));
            if (r == 'board') { WCF_Fitness.send(200, board(cid)); return; }
            placed(cid);
            String mark = req.params.get('mark');
            if (mark == null || !Pattern.matches('\\d{1,6}', mark)) throw WCF_Fitness.stop(400, 'bad_details');
            read(cid, new Map<String, Object>{ 'event' => req.params.get('event'), 'list' => req.params.get('list'), 'mark' => Integer.valueOf(mark), 'date' => req.params.get('date') });
            WCF_Fitness.send(200, new Map<String, Object>{ 'contactId' => cid, 'room' => true });
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberLeaderboard', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'send' && r != 'remove') throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = who(b.get('contact'));
            Map<String, Object> out = r == 'send' ? add(cid, b) : remove(cid, b);
            out.put('contactId', cid);
            WCF_Fitness.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberLeaderboard', e);
        }
    }

    static Id who(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
        return cid;
    }
    static void placed(Id cid) { if (WCF_Leaderboard.placeOf(cid) == null) throw WCF_Fitness.stop(403, 'no_board'); }

    static Map<String, Object> board(Id cid) {
        WCF_Forum.Space place = WCF_Leaderboard.placeOf(cid);
        List<WCF_Leader_Result__c> posted = WCF_Leaderboard.board(place);
        Set<Id> people = new Set<Id>();
        for (WCF_Leader_Result__c r : posted) people.add(r.Member__c);
        Map<Id, Id> photos = WCF_MemberPhoto.photosFor(people);
        List<Object> rows = new List<Object>(), own = new List<Object>();
        for (WCF_Leader_Result__c r : posted) {
            Map<String, Object> p = WCF_Forum.person(r.Member__r);
            if (p == null) continue;
            // No record Id goes with someone else's result.
            p.putAll(new Map<String, Object>{ 'event' => r.Event__c, 'list' => r.List__c, 'mark' => r.Mark__c.intValue(), 'date' => WCF_Fitness.day(r.Done_On__c),
                'me' => r.Member__c == cid, 'photo' => photos.get(r.Member__c) });
            rows.add(p);
        }
        for (WCF_Leader_Result__c r : [SELECT Id, Event__c, List__c, Mark__c, Done_On__c, State__c, Reason__c FROM WCF_Leader_Result__c
                WHERE Member__c = :cid ORDER BY Sent_At__c DESC, Id DESC LIMIT 200]) {
            Map<String, Object> v = WCF_Leaderboard.view(r);
            v.putAll(new Map<String, Object>{ 'state' => r.State__c, 'reason' => r.Reason__c });
            own.add(v);
        }
        return new Map<String, Object>{ 'contactId' => cid, 'board' => place == null ? null : place.kind, 'rows' => rows, 'mine' => own };
    }

    /** A result as it would be saved, or a refusal: one waiting for each event, and nothing worse than what is posted. */
    static WCF_Leader_Result__c read(Id cid, Map<String, Object> b) {
        String event = WCF_Fitness.text(b.get('event'), 20), listed = WCF_Fitness.text(b.get('list'), 10);
        Date d = WCF_Fitness.dayOf(b.get('date')), today = WCF_Fitness.today();
        if (!WCF_Leaderboard.isEvent(event) || !WCF_Leaderboard.LISTS.contains(listed) || d > today || d < today.addDays(-WCF_Leaderboard.BACK_DAYS)) throw WCF_Fitness.stop(400, 'bad_details');
        Integer mark = WCF_Leaderboard.mark(event, b.get('mark'));
        for (WCF_Leader_Result__c r : [SELECT State__c, List__c, Mark__c FROM WCF_Leader_Result__c WHERE Member__c = :cid AND Event__c = :event AND State__c != :WCF_Leaderboard.BACK]) {
            if (r.State__c == WCF_Leaderboard.WAITING) throw WCF_Fitness.stop(409, 'waiting');
            if (r.List__c == listed && !WCF_Leaderboard.beats(event, mark, r.Mark__c)) throw WCF_Fitness.stop(409, 'not_better');
        }
        return new WCF_Leader_Result__c(Member__c = cid, Event__c = event, List__c = listed, Mark__c = mark, Done_On__c = d);
    }

    static Map<String, Object> add(Id cid, Map<String, Object> b) {
        placed(cid);
        // Held, so two sent at the same moment can't both wait.
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE];
        WCF_Leader_Result__c r = read(cid, b);
        String key = WCF_Fitness.text(b.get('key'), 60), type = WCF_Fitness.text(b.get('type'), 20), version = WCF_Fitness.text(b.get('version'), 20);
        if (key == null || !Pattern.matches('proof/[0-9a-f-]{36}', key) || version == null || !(VIDEO.contains(type) || (type == 'image/jpeg' && !WCF_Leaderboard.needsVideo(r.Event__c))))
            throw WCF_Fitness.stop(400, 'bad_details');
        // The new one takes the place of any that came back for this event.
        delete [SELECT Id FROM WCF_Leader_Result__c WHERE Member__c = :cid AND Event__c = :r.Event__c AND State__c = :WCF_Leaderboard.BACK];
        r.State__c = WCF_Leaderboard.WAITING;
        r.Proof_Key__c = key;
        r.Proof_Type__c = type;
        r.Agreed_Version__c = version;
        r.Sent_At__c = System.now();
        insert r;
        return new Map<String, Object>{ 'sent' => true };
    }

    static Map<String, Object> remove(Id cid, Map<String, Object> b) {
        Id rid = WCF_Fitness.idOf(b.get('result'), WCF_Leader_Result__c.SObjectType);
        List<WCF_Leader_Result__c> rs = [SELECT Id, Proof_Key__c FROM WCF_Leader_Result__c WHERE Id = :rid AND Member__c = :cid FOR UPDATE];
        if (rid == null || rs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');   // someone else's reads the same as none at all
        String key = rs[0].Proof_Key__c;
        delete rs;
        Database.emptyRecycleBin(rs);
        return new Map<String, Object>{ 'removed' => true, 'key' => key };
    }

    static Map<String, Object> proofs() {
        List<String> keys = new List<String>();
        for (WCF_Leader_Result__c r : [SELECT Proof_Key__c FROM WCF_Leader_Result__c WHERE Proof_Key__c != null LIMIT 10000]) keys.add(r.Proof_Key__c);
        return new Map<String, Object>{ 'keys' => keys };
    }
}
