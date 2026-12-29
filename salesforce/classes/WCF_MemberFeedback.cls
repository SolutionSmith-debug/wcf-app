/**
 * WCF_MemberFeedback: a member's bug reports, feedback and suggestions, for the Feedback page of the WCF web app (Seth, Dec 29 2026:
 * "for all users"). Everyone with an account has it, volunteers and donors too.
 *
 *   GET  /services/apexrest/wcfmemberfeedback/v1/mine?contact=<Contact Id>                               what they sent, newest first
 *   POST /services/apexrest/wcfmemberfeedback/v1/send {"contact","kind","about","text","device","saveKey"}
 *
 * WCF's admins read it with the member's name (WCF_AppFeedback), and the page and the privacy notice say so. A watch phrase (WCF_Forum's
 * list) only tells the app to show the writer the crisis lines: nothing is kept about it and nobody is told.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so it runs
 * without sharing on purpose. The app takes the Contact from the signed-in member's own session and checks it on every answer. Contract
 * mirrored in the app's worker/member-feedback.ts.
 */
@RestResource(urlMapping='/wcfmemberfeedback/v1/*')
global without sharing class WCF_MemberFeedback {
    static final String BASE = '/wcfmemberfeedback/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'mine') throw WCF_Fitness.stop(404, 'not_found');
            Id cid = WCF_Fitness.idOf(req.params.get('contact'), Contact.SObjectType);
            if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
            if ([SELECT COUNT() FROM Contact WHERE Id = :cid] == 0) throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, mine(cid));
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberFeedback', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (WCF_Fitness.route(req, BASE) != 'send') throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = WCF_Fitness.idOf(b.get('contact'), Contact.SObjectType);
            if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
            WCF_Fitness.send(200, send(cid, b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberFeedback', e);
        }
    }

    static Map<String, Object> mine(Id cid) {
        List<Object> rows = new List<Object>();
        for (WCF_App_Feedback__c f : [SELECT Id, Kind__c, About__c, Body__c, State__c, CreatedDate FROM WCF_App_Feedback__c WHERE Member__c = :cid ORDER BY CreatedDate DESC, Name DESC LIMIT :WCF_Feedback.mineMax])
            rows.add(WCF_Feedback.sent(f));
        Integer more = rows.size() < WCF_Feedback.mineMax ? 0 : [SELECT COUNT() FROM WCF_App_Feedback__c WHERE Member__c = :cid] - rows.size();
        return new Map<String, Object>{ 'contactId' => cid, 'mine' => rows, 'more' => more };
    }

    static Map<String, Object> send(Id cid, Map<String, Object> b) {
        WCF_App_Feedback__c f = WCF_Feedback.fresh(b);
        // One at a time for one person, so a double press or two windows can't get past the limit or save twice.
        if ([SELECT Id FROM Contact WHERE Id = :cid FOR UPDATE].isEmpty()) throw WCF_Fitness.stop(404, 'not_found');
        String key = WCF_SaveOnce.key(b.get('saveKey'), cid);
        // Sent again because the answer was lost: it is already here.
        if (key == null || [SELECT COUNT() FROM WCF_App_Feedback__c WHERE Save_Key__c = :key AND Member__c = :cid] == 0) {
            if ([SELECT COUNT() FROM WCF_App_Feedback__c WHERE Member__c = :cid AND CreatedDate > :WCF_Feedback.dayAgo()] >= WCF_Feedback.memberDay) throw WCF_Fitness.stop(409, 'enough');
            f.Member__c = cid;
            f.From_Member__c = true;
            f.Save_Key__c = key;
            insert f;
        }
        WCF_Forum.Config cfg = WCF_Forum.config();
        Map<String, Object> out = mine(cid);
        out.put('support', cfg.supportNote && WCF_Forum.watched(f.Body__c, cfg.phrases));
        return out;
    }
}
