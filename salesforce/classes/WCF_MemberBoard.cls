/**
 * WCF_MemberBoard: the board's own pages in the WCF web app (Seth, Dec 31 2026: "voting privileges", "front end board user accounts").
 * A board member signs in with their own ordinary app account. This class answers only when that account's person record is on an active
 * seat the Secretary has verified, with its pages opened (WCF_BoardMeetings.member). Everybody else is told they are not on the board.
 *
 *   GET  /services/apexrest/wcfmemberboard/v1/me?contact=      on the board or not, and what waits on them
 *   GET  .../home?contact= | meeting?contact=&id= | item?contact=&id= | chat?contact=&n=&item=&meeting=
 *   GET  .../people?contact=       who is on the board: name, title, photo and bio      .../yours?contact=   their own votes, meetings and tasks
 *   GET  .../owners?contact=       for the Secretary: who at WCF can be given something the board approved
 *   POST .../plan | here | vote | sign | reply | done | say | bio | seen      {"contact", ...}
 *
 *   POST .../run/<what>     for the Chair and the Secretary: everything staff can do in WCF_AppBoardMeetings but open someone's account
 *
 * The Chair and the Secretary run the board's meetings from here too (Seth, same day: "Chair and Secretary run them"). The office on their own
 * seat says so, each time.
 *
 * A vote and a signature come from here, and only for the seat this account belongs to: the request never says whose. The words above a
 * signature come from the app's Worker. Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), which can
 * reach no object by itself. The app takes the Contact from the signed-in session and checks it on every answer. Contract mirrored in
 * the app's worker/member-board.ts.
 */
@RestResource(urlMapping='/wcfmemberboard/v1/*')
global without sharing class WCF_MemberBoard {
    static final String BASE = '/wcfmemberboard/v1/';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            Map<String, String> q = req.params;
            Id cid = person(q.get('contact'));
            WCF_BoardMeetings.Who w = WCF_BoardMeetings.member(cid);
            String what = WCF_Fitness.route(req, BASE);
            if (what == 'me') { WCF_Fitness.send(200, new Map<String, Object>{ 'contactId' => cid, 'onBoard' => w != null, 'mine' => w == null ? new List<Object>() : WCF_BoardMeetings.mine(w) }); return; }
            if (w == null) throw WCF_Fitness.stop(403, 'not_on_board');
            Map<String, Object> out;
            if (what == 'home') out = WCF_BoardMeetings.home(w);
            else if (what == 'meeting') out = WCF_BoardMeetings.meeting(WCF_BoardMeetings.given(q.get('id'), WCF_Board_Meeting__c.SObjectType), w);
            else if (what == 'item') out = WCF_BoardMeetings.item(WCF_BoardMeetings.given(q.get('id'), WCF_Board_Item__c.SObjectType), w);
            else if (what == 'chat') out = WCF_BoardMeetings.chat(w, WCF_BoardMeetings.howMany(q.get('n')), WCF_BoardMeetings.opt(q.get('item'), WCF_Board_Item__c.SObjectType), WCF_BoardMeetings.opt(q.get('meeting'), WCF_Board_Meeting__c.SObjectType));
            else if (what == 'people') out = new Map<String, Object>{ 'people' => WCF_BoardMeetings.people(w), 'roles' => WCF_BoardMeetings.roles(w) };
            else if (what == 'yours') out = WCF_BoardMeetings.yours(w);
            else if (what == 'owners') out = new Map<String, Object>{ 'owners' => WCF_BoardMeetings.owners(w) };
            else throw WCF_Fitness.stop(404, 'not_found');
            out.put('contactId', cid);
            WCF_Fitness.send(200, out);
        } catch (Exception e) { WCF_Fitness.failed('WCF_MemberBoard', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        String what = WCF_Fitness.route(req, BASE);
        // Salesforce refuses to call Zoom after a savepoint (see WCF_AppBoardMeetings).
        Savepoint sp = what == 'run/zoom' || what == 'run/host' ? null : Database.setSavepoint();
        try {
            Map<String, Object> b = WCF_Fitness.body(req);
            Id cid = person(b.get('contact'));
            WCF_BoardMeetings.Who w = WCF_BoardMeetings.member(cid);
            if (w == null) throw WCF_Fitness.stop(403, 'not_on_board');
            if (what == 'run/host') {
                Map<String, Object> link = WCF_BoardMeetings.hostLink(w, of_x(b, WCF_Board_Meeting__c.SObjectType));
                link.put('contactId', cid);
                WCF_Fitness.send(200, link);
                return;
            }
            Id made;
            if (what == 'plan') WCF_BoardMeetings.plan(w, of_x(b, WCF_Board_Meeting__c.SObjectType), b.get('plan'));
            else if (what == 'here') WCF_BoardMeetings.here(w, of_x(b, WCF_Board_Meeting__c.SObjectType));
            else if (what == 'vote') WCF_BoardMeetings.vote(w, of_x(b, WCF_Board_Motion__c.SObjectType), b.get('vote'));
            else if (what == 'sign') WCF_BoardMeetings.sign(w, of_x(b, WCF_Board_Motion__c.SObjectType), b.get('yes'), b.get('name'), b.get('words'));
            else if (what == 'reply') WCF_BoardMeetings.reply(w, of_x(b, WCF_Board_Meeting__c.SObjectType), b.get('version'), b.get('answer'), b.get('note'));
            else if (what == 'done') WCF_BoardMeetings.taskDone(w, of_x(b, WCF_Board_Task__c.SObjectType), b.get('done'), b.get('answer'));
            else if (what == 'say') made = WCF_BoardMeetings.say(w, b, WCF_SaveOnce.key(b.get('saveKey'), cid));
            else if (what == 'bio') WCF_BoardMeetings.ownBio(w, b.get('bio'));
            else if (what == 'seen') WCF_BoardMeetings.seen(w, WCF_BoardMeetings.timeOf(b.get('at')));
            else if (what.startsWith('run/')) {
                String step = what.removeStart('run/');
                // Writing in the chat and ticking off one's own are above; whose account opens is for staff.
                if (!w.runs()) throw WCF_Fitness.stop(403, 'forbidden');
                if (step == 'account' || step == 'say') throw WCF_Fitness.stop(404, 'not_found');
                made = WCF_AppBoardMeetings.run(step, w, b, WCF_SaveOnce.key(b.get('saveKey'), cid));
            }
            else throw WCF_Fitness.stop(404, 'not_found');
            WCF_Fitness.send(200, new Map<String, Object>{ 'contactId' => cid, 'ok' => true, 'id' => made });
        } catch (Exception e) {
            if (sp != null) Database.rollback(sp);
            WCF_Fitness.failed('WCF_MemberBoard', WCF_BoardMeetings.plain(e));
        }
    }

    static Id person(Object raw) {
        Id cid = WCF_Fitness.idOf(raw, Contact.SObjectType);
        if (cid == null) throw WCF_Fitness.stop(400, 'bad_request');
        return cid;
    }
    static Id of_x(Map<String, Object> b, SObjectType type) { return WCF_BoardMeetings.given(b.get('id'), type); }
}
