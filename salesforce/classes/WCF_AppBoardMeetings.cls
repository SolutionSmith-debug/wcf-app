/**
 * WCF_AppBoardMeetings: the staff side of the board's meetings, for the Board pages of the WCF web app (Seth, Dec 31 2026). The rules are
 * in WCF_BoardMeetings; this class only opens the door: the Board Secretary and the Chair run it, a board responder reads meetings and
 * review items. They can do the same from their own board account (WCF_MemberBoard). Nobody votes here: staff logins are shared, and a vote is a director's own.
 *
 *   GET  /services/apexrest/wcfapp/v1/board-meetings                       meetings, written consents, review items, who does what, the board
 *   GET  .../board-meetings/meeting/<Id> | item/<Id> | chat?n=&item=&meeting=
 *   POST .../board-meetings/<what>    each with "saveKey" where it adds something:
 *     meeting, status, attend, zoom, host, motion, open, vote (one said out loud), close, withdraw, minutes, settle, approved, file, consent,
 *     item, agenda, assign, task, done, drop, outcome, account, say
 *
 * No permission set opens the objects. Contract mirrored in the app's worker/board-meetings.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/board-meetings/*')
global with sharing class WCF_AppBoardMeetings {
    static final String BASE = '/wcfapp/v1/board-meetings';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            WCF_BoardMeetings.Who w = WCF_BoardMeetings.staff();
            List<String> at = WCF_Fitness.route(req, BASE).removeStart('/').split('/');
            Map<String, String> q = req.params;
            if (at[0] == '' && at.size() == 1) WCF_Fitness.send(200, WCF_BoardMeetings.home(w));
            else if (at[0] == 'meeting' && at.size() == 2) WCF_Fitness.send(200, WCF_BoardMeetings.meeting(WCF_BoardMeetings.given(at[1], WCF_Board_Meeting__c.SObjectType), w));
            else if (at[0] == 'item' && at.size() == 2) WCF_Fitness.send(200, WCF_BoardMeetings.item(WCF_BoardMeetings.given(at[1], WCF_Board_Item__c.SObjectType), w));
            else if (at[0] == 'people' && at.size() == 1) WCF_Fitness.send(200, new Map<String, Object>{ 'people' => WCF_BoardMeetings.people(w) });
            else if (at[0] == 'chat' && at.size() == 1) WCF_Fitness.send(200, WCF_BoardMeetings.chat(w, WCF_BoardMeetings.howMany(q.get('n')), WCF_BoardMeetings.opt(q.get('item'), WCF_Board_Item__c.SObjectType), WCF_BoardMeetings.opt(q.get('meeting'), WCF_Board_Meeting__c.SObjectType)));
            else throw WCF_Fitness.stop(404, 'not_found');
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppBoardMeetings', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        String what = WCF_Fitness.route(req, BASE).removeStart('/');
        // Salesforce refuses to call Zoom after a savepoint, and those two save at most one record, after Zoom has answered.
        Savepoint sp = what == 'zoom' || what == 'host' ? null : Database.setSavepoint();
        try {
            WCF_BoardMeetings.Who w = WCF_BoardMeetings.staff();
            Map<String, Object> b = WCF_Fitness.body(req);
            if (what == 'host') { WCF_Fitness.send(200, WCF_BoardMeetings.hostLink(w, meeting(b))); return; }
            WCF_Fitness.send(200, new Map<String, Object>{ 'id' => run(what, w, b, WCF_SaveOnce.key(b.get('saveKey'), UserInfo.getUserId())) });
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppBoardMeetings', WCF_BoardMeetings.plain(e));
        }
    }

    static Id meeting(Map<String, Object> b) { return WCF_BoardMeetings.given(b.get('id'), WCF_Board_Meeting__c.SObjectType); }
    static Id motion(Map<String, Object> b) { return WCF_BoardMeetings.given(b.get('id'), WCF_Board_Motion__c.SObjectType); }
    static Id item(Map<String, Object> b) { return WCF_BoardMeetings.given(b.get('id'), WCF_Board_Item__c.SObjectType); }
    static Id task(Map<String, Object> b) { return WCF_BoardMeetings.given(b.get('id'), WCF_Board_Task__c.SObjectType); }

    /** Does it, and answers with the record it was about. Also for a Chair or Secretary on their own board pages (WCF_MemberBoard): each rule asks who they are again. */
    public static Id run(String what, WCF_BoardMeetings.Who w, Map<String, Object> b, String key) {
        if (what == 'meeting') return WCF_BoardMeetings.saveMeeting(w, b, key);
        if (what == 'status') return WCF_BoardMeetings.status(w, meeting(b), String.valueOf(b.get('to')));
        if (what == 'attend') return WCF_BoardMeetings.attend(w, meeting(b), b.get('seatId'), b.get('state'), b.get('how'));
        if (what == 'zoom') return WCF_BoardMeetings.zoom(w, meeting(b));
        if (what == 'motion') return WCF_BoardMeetings.saveMotion(w, b, key);
        if (what == 'open') return WCF_BoardMeetings.openMotion(w, motion(b));
        if (what == 'vote') return WCF_BoardMeetings.voteFor(w, motion(b), b.get('seatId'), b.get('vote'));
        if (what == 'close') return WCF_BoardMeetings.closeMotion(w, motion(b));
        if (what == 'withdraw') return WCF_BoardMeetings.withdrawMotion(w, motion(b));
        if (what == 'minutes') return WCF_BoardMeetings.sendMinutes(w, meeting(b), b.get('out') == true);
        if (what == 'settle') return WCF_BoardMeetings.settle(w, WCF_BoardMeetings.given(b.get('id'), WCF_Board_Minutes_Reply__c.SObjectType), b.get('settled') == true);
        if (what == 'approved') return WCF_BoardMeetings.approvedOutside(w, meeting(b), b.get('on'), b.get('basis'));
        if (what == 'file') return WCF_BoardMeetings.file(w, meeting(b), b.get('url'));
        if (what == 'consent') return WCF_BoardMeetings.fileConsent(w, motion(b), b.get('url'));
        if (what == 'item') return WCF_BoardMeetings.saveItem(w, b, key);
        if (what == 'agenda') return WCF_BoardMeetings.putOnAgenda(w, item(b), b.get('meetingId'));
        if (what == 'assign') return WCF_BoardMeetings.assign(w, item(b), b.get('seatIds'), b.get('dueOn'));
        if (what == 'task') return WCF_BoardMeetings.saveTask(w, b, key);
        if (what == 'done') return WCF_BoardMeetings.taskDone(w, task(b), b.get('done'), b.get('answer'));
        if (what == 'drop') { WCF_BoardMeetings.dropTask(w, task(b)); return task(b); }
        if (what == 'outcome') return WCF_BoardMeetings.outcome(w, motion(b), b.get('ownerId'), b.get('dueOn'));
        if (what == 'about') return WCF_BoardMeetings.about(w, b.get('id'), b.get('title'), b.get('bio'));
        if (what == 'account') { WCF_BoardMeetings.seatAccount(w, b.get('id'), b.get('contactId'), b.get('open')); return WCF_BoardMeetings.given(b.get('id'), WCF_Board_Seat__c.SObjectType); }
        if (what == 'say') return WCF_BoardMeetings.say(w, b, key);
        throw WCF_Fitness.stop(404, 'not_found');
    }
}
