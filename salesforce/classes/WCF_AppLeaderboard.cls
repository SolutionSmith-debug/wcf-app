/**
 * WCF_AppLeaderboard: the staff side of the classes' and graduates' leaderboards (Seth, Dec 24 2026: "Valid proof must be submitted to
 * the Warriors Choice team before. Any leaderboard posting is approved").
 *
 *   GET  /services/apexrest/wcfleaders/v1/list              what waits, oldest first, and what is posted
 *   GET  /services/apexrest/wcfleaders/v1/proof?id=         where the proof of one waiting result is
 *   POST /services/apexrest/wcfleaders/v1/approve {"id"}    their class sees it, or the graduates once they have finished
 *   POST /services/apexrest/wcfleaders/v1/back    {"id","reason"}   not posted; the member reads why
 *   POST /services/apexrest/wcfleaders/v1/down    {"id"}    takes a posted one off
 *
 * WHO. Any admin (WCF_Admins; Seth, Dec 23 2026: "Any admin should be able to approve basic things"), never for their own
 * result. The member is never told who decided. Names are what other members will see: first name and last initial. The
 * person's record is linked only for staff who may open it in Salesforce.
 *
 * Every decision gives back where the proof is and forgets it here; the app then deletes the file.
 *
 * Nobody has access to WCF_Leader_Result__c, so the inner class Records reads and writes it past sharing, only after the
 * check above. Contract mirrored in the app's worker/leaderboard-staff.ts.
 */
@RestResource(urlMapping='/wcfleaders/v1/*')
global with sharing class WCF_AppLeaderboard {
    static final String BASE = '/wcfleaders/v1/';
    /** The same keys as BACK_REASONS in src/lib/leaderboard.ts. 'off' is only for a posted one. */
    static final Set<String> REASONS = new Set<String>{ 'unclear', 'whole', 'number', 'rules', 'private' };
    static final Records REC = new Records();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'list' && r != 'proof') throw WCF_Fitness.stop(404, 'not_found');
            admin();
            if (r == 'list') { WCF_Fitness.send(200, everything()); return; }
            WCF_Leader_Result__c one = one(req.params.get('id'), WCF_Leaderboard.WAITING);
            WCF_Fitness.send(200, new Map<String, Object>{ 'key' => one.Proof_Key__c, 'type' => one.Proof_Type__c });
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppLeaderboard', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!new Set<String>{ 'approve', 'back', 'down' }.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            admin();
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Leader_Result__c one = one(b.get('id'), r == 'down' ? WCF_Leaderboard.POSTED : WCF_Leaderboard.WAITING);
            String reason = r == 'back' ? WCF_Fitness.text(b.get('reason'), 20) : r == 'down' ? 'off' : null, key = one.Proof_Key__c;
            if (r == 'back' && !REASONS.contains(reason)) throw WCF_Fitness.stop(400, 'bad_details');
            if (r == 'approve' && key == null) throw WCF_Fitness.stop(400, 'bad_details');
            REC.decide(one, r == 'approve' ? WCF_Leaderboard.POSTED : WCF_Leaderboard.BACK, reason);
            WCF_Fitness.send(200, new Map<String, Object>{ 'done' => true, 'key' => key });
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppLeaderboard', e);
        }
    }

    static void admin() { if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden'); }

    /** The one named, held, as long as it is still where the staff member saw it. Never one's own. */
    static WCF_Leader_Result__c one(Object raw, String state) {
        Id rid = WCF_Fitness.idOf(raw, WCF_Leader_Result__c.SObjectType);
        WCF_Leader_Result__c r = rid == null ? null : REC.hold(rid);
        if (r == null || r.Member__c == null || WCF_AppSafety.isOwn(r.Member__c)) throw WCF_Fitness.stop(404, 'not_found');
        if (r.State__c != state) throw WCF_Fitness.stop(409, 'changed');
        return r;
    }

    static Map<String, Object> everything() {
        List<Object> waits = waiting(500), posted = new List<Object>();
        for (WCF_Leader_Result__c r : REC.posted()) if (!WCF_AppSafety.isOwn(r.Member__c)) posted.add(view(r));
        open(waits);
        open(posted);
        return new Map<String, Object>{ 'waiting' => waits, 'posted' => posted, 'own' => REC.own(WCF_AppSafety.ownContacts()) };
    }

    /** What waits, oldest first, without the signed-in person's own. Also for My work (WCF_AppTodo), which asks allowed() first. */
    public static List<Object> waiting(Integer most) {
        List<Object> out = new List<Object>();
        for (WCF_Leader_Result__c r : REC.waits(most)) if (!WCF_AppSafety.isOwn(r.Member__c)) out.add(view(r));
        return out;
    }
    public static Boolean allowed() { return WCF_Admins.me(); }

    static Map<String, Object> view(WCF_Leader_Result__c r) {
        Map<String, Object> v = WCF_Leaderboard.view(r), p = WCF_Forum.person(r.Member__r);
        if (p != null) v.putAll(p);
        v.putAll(new Map<String, Object>{ 'member' => r.Member__c, 'type' => r.Proof_Type__c, 'sentOn' => r.Sent_At__c == null ? null : r.Sent_At__c.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'') });
        return v;
    }
    /** Keeps the person's Id only where this staff member may open their record. */
    static void open(List<Object> rows) {
        Set<Id> ids = new Set<Id>();
        for (Object o : rows) ids.add((Id) ((Map<String, Object>) o).get('member'));
        Map<Id, Contact> mine = new Map<Id, Contact>([SELECT Id FROM Contact WHERE Id IN :ids]);
        for (Object o : rows) {
            Map<String, Object> v = (Map<String, Object>) o;
            if (!mine.containsKey((Id) v.get('member'))) v.put('member', null);
        }
    }

    /** The results, which nobody has access to of their own. Reached only after the check above. */
    without sharing class Records {
        WCF_Leader_Result__c hold(Id rid) {
            List<WCF_Leader_Result__c> rs = [SELECT Id, Member__c, Event__c, State__c, Proof_Key__c, Proof_Type__c FROM WCF_Leader_Result__c WHERE Id = :rid FOR UPDATE];
            return rs.isEmpty() ? null : rs[0];
        }
        List<WCF_Leader_Result__c> waits(Integer most) {
            return [SELECT Id, Member__c, Member__r.FirstName, Member__r.LastName, Event__c, List__c, Mark__c, Done_On__c, Proof_Type__c, Sent_At__c FROM WCF_Leader_Result__c
                WHERE State__c = :WCF_Leaderboard.WAITING AND Member__c != null ORDER BY Sent_At__c, Id LIMIT :most];
        }
        List<WCF_Leader_Result__c> posted() {
            return [SELECT Id, Member__c, Member__r.FirstName, Member__r.LastName, Event__c, List__c, Mark__c, Done_On__c, Proof_Type__c, Sent_At__c FROM WCF_Leader_Result__c
                WHERE State__c = :WCF_Leaderboard.POSTED AND Member__c != null ORDER BY Done_On__c DESC, Id DESC LIMIT 5000];
        }
        /** How many of the signed-in person's own wait: another admin has to look at those. */
        Integer own(Set<Id> contacts) { return [SELECT COUNT() FROM WCF_Leader_Result__c WHERE State__c = :WCF_Leaderboard.WAITING AND Member__c IN :contacts]; }
        void decide(WCF_Leader_Result__c r, String state, String reason) {
            // The newly approved one takes the place of the one before it.
            if (state == WCF_Leaderboard.POSTED) delete [SELECT Id FROM WCF_Leader_Result__c WHERE Member__c = :r.Member__c AND Event__c = :r.Event__c AND State__c = :state AND Id != :r.Id];
            update new WCF_Leader_Result__c(Id = r.Id, State__c = state, Reason__c = reason, Proof_Key__c = null, Decided_By__c = UserInfo.getUserId(), Decided_On__c = System.now());
        }
    }
}
