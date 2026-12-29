/**
 * WCF_AppFeedback: Feedback in the Team Room (Seth, Dec 29 2026: "a feedback tab where people can submit a bug report, feedback, or
 * suggestions", "for all users").
 *
 *   GET  /services/apexrest/wcfapp/v1/feedback/mine                   what this login sent, and whether it reads everyone's
 *   POST /services/apexrest/wcfapp/v1/feedback/send  {kind, about, text, device, key}
 *   GET  /services/apexrest/wcfapp/v1/feedback/all?show=open|closed   what members and staff sent, newest first
 *   POST /services/apexrest/wcfapp/v1/feedback/state {id, was, state} where one stands now
 *
 * Who: everyone with the staff app sends and sees their own. Reading all of it and saying where one stands is for any admin
 * (WCF_Admins). No permission set opens the object, so the inner class reads and writes it in system mode, after those checks.
 * Nothing is deleted here. waiting() is what WCF_AppTodo shows: a count, never the words. Never an agent tool. Access: the WCF_App_User
 * permission set. Contract mirrored in the app's worker/feedback.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/feedback/*')
global with sharing class WCF_AppFeedback {
    static final String BASE = '/wcfapp/v1/feedback/';
    /** How many of everyone's one list holds. */
    @TestVisible static Integer allMax = 300;
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r == 'mine') WCF_Fitness.send(200, mine());
            else if (r == 'all') WCF_Fitness.send(200, all(req.params.get('show')));
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppFeedback', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (r != 'send' && r != 'state') throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            WCF_Fitness.send(200, r == 'send' ? send(b) : move(b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppFeedback', e);
        }
    }

    /** What is new, for an admin's Home and Everything waiting. Null for everyone else. */
    public static List<Object> waiting() {
        if (!WCF_Admins.me()) return null;
        Integer n = 0, bugs = 0;
        Datetime since;
        for (AggregateResult a : SYS.fresh()) {
            Integer k = (Integer) a.get('n');
            Datetime oldest = (Datetime) a.get('oldest');
            n += k;
            if (a.get('kind') == 'bug') bugs += k;
            if (since == null || oldest < since) since = oldest;
        }
        return n == 0 ? new List<Object>() : new List<Object>{ new Map<String, Object>{ 'n' => n, 'bugs' => bugs, 'since' => since.format('yyyy-MM-dd', 'America/New_York') } };
    }

    // =========================== what this login sent ===========================

    static Map<String, Object> mine() {
        List<Object> rows = new List<Object>();
        for (WCF_App_Feedback__c f : SYS.mine()) rows.add(WCF_Feedback.sent(f));
        return new Map<String, Object>{ 'admin' => WCF_Admins.me(), 'mine' => rows, 'more' => rows.size() < WCF_Feedback.mineMax ? 0 : SYS.countMine() - rows.size() };
    }
    static Map<String, Object> send(Map<String, Object> b) {
        WCF_App_Feedback__c f = WCF_Feedback.fresh(b);
        f.Save_Key__c = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (f.Save_Key__c == null) throw WCF_Fitness.stop(400, 'bad_details');
        // Sent again because the answer was lost: the one saved the first time is the answer.
        List<WCF_App_Feedback__c> had = SYS.byKey(f.Save_Key__c);
        if (had.isEmpty()) {
            if (SYS.today() >= WCF_Feedback.staffDay) throw WCF_Fitness.stop(409, 'enough');
            SYS.add(f);
        } else f = had[0];
        Map<String, Object> out = mine();
        out.put('id', f.Id);
        return out;
    }

    // =========================== everyone's (any admin) ===========================

    static void admins() { if (!WCF_Admins.me()) throw WCF_Fitness.stop(403, 'forbidden'); }

    static Map<String, Object> all(String show) {
        admins();
        if (show != 'open' && show != 'closed') throw WCF_Fitness.stop(400, 'bad_request');
        List<Object> rows = new List<Object>();
        for (WCF_App_Feedback__c f : SYS.all(show == 'closed')) rows.add(told(f));
        return new Map<String, Object>{ 'show' => show, 'items' => rows, 'more' => rows.size() < allMax ? 0 : SYS.count(show == 'closed') - rows.size() };
    }
    static Map<String, Object> move(Map<String, Object> b) {
        admins();
        Id id = WCF_Fitness.idOf(b.get('id'), WCF_App_Feedback__c.SObjectType);
        String was = WCF_Fitness.text(b.get('was'), 10), state = WCF_Fitness.text(b.get('state'), 10);
        if (id == null || was == state || !WCF_Feedback.STATES.contains(was) || !WCF_Feedback.STATES.contains(state)) throw WCF_Fitness.stop(400, 'bad_details');
        SYS.move(id, was, state);
        return new Map<String, Object>{ 'item' => told(SYS.one(id)) };
    }
    static Map<String, Object> told(WCF_App_Feedback__c f) {
        Map<String, Object> m = WCF_Feedback.sent(f);
        m.putAll(new Map<String, Object>{ 'device' => f.Device__c, 'member' => f.From_Member__c, 'personId' => f.Member__c, 'person' => f.Member__c == null ? null : f.Member__r.Name,
            'by' => f.From_Member__c ? null : f.CreatedBy.Name, 'changedOn' => WCF_Feedback.iso(f.State_On__c), 'changedBy' => f.State_By__c == null ? null : f.State_By__r.Name });
        return m;
    }

    /** No permission set opens the object. Every caller has passed the check for what it asks. */
    without sharing class Rows {
        List<WCF_App_Feedback__c> mine() {
            return [SELECT Id, Kind__c, About__c, Body__c, State__c, CreatedDate FROM WCF_App_Feedback__c WHERE CreatedById = :UserInfo.getUserId() AND From_Member__c = false
                ORDER BY CreatedDate DESC, Name DESC LIMIT :WCF_Feedback.mineMax];
        }
        Integer countMine() { return [SELECT COUNT() FROM WCF_App_Feedback__c WHERE CreatedById = :UserInfo.getUserId() AND From_Member__c = false]; }
        Integer today() { return [SELECT COUNT() FROM WCF_App_Feedback__c WHERE CreatedById = :UserInfo.getUserId() AND From_Member__c = false AND CreatedDate > :WCF_Feedback.dayAgo()]; }
        List<WCF_App_Feedback__c> byKey(String key) { return [SELECT Id FROM WCF_App_Feedback__c WHERE Save_Key__c = :key]; }
        void add(WCF_App_Feedback__c f) { insert f; }

        List<AggregateResult> fresh() { return [SELECT Kind__c kind, COUNT(Id) n, MIN(CreatedDate) oldest FROM WCF_App_Feedback__c WHERE State__c = 'new' GROUP BY Kind__c]; }
        Integer count(Boolean closed) { return closed ? [SELECT COUNT() FROM WCF_App_Feedback__c WHERE State__c = 'closed'] : [SELECT COUNT() FROM WCF_App_Feedback__c WHERE State__c != 'closed']; }
        List<WCF_App_Feedback__c> all(Boolean closed) {
            Set<String> states = closed ? new Set<String>{ 'closed' } : new Set<String>{ 'new', 'working' };
            return [SELECT Id, Kind__c, About__c, Body__c, Device__c, State__c, State_On__c, State_By__c, State_By__r.Name, From_Member__c, Member__c, Member__r.Name, CreatedBy.Name, CreatedDate
                FROM WCF_App_Feedback__c WHERE State__c IN :states ORDER BY CreatedDate DESC, Name DESC LIMIT :allMax];
        }
        WCF_App_Feedback__c one(Id id) {
            return [SELECT Id, Kind__c, About__c, Body__c, Device__c, State__c, State_On__c, State_By__c, State_By__r.Name, From_Member__c, Member__c, Member__r.Name, CreatedBy.Name, CreatedDate
                FROM WCF_App_Feedback__c WHERE Id = :id];
        }
        /** Held while it is changed, and only from where the page last saw it. */
        void move(Id id, String was, String state) {
            List<WCF_App_Feedback__c> fs = [SELECT Id, State__c FROM WCF_App_Feedback__c WHERE Id = :id FOR UPDATE];
            if (fs.isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
            if (fs[0].State__c != was) throw WCF_Fitness.stop(409, 'changed');
            update new WCF_App_Feedback__c(Id = id, State__c = state, State_On__c = System.now(), State_By__c = UserInfo.getUserId());
        }
    }
}
