/**
 * WCF_BoardMeetings: board meetings in the WCF web app, with the board's own pages (Seth, Dec 31 2026: "Board meeting tab at Zoom
 * capability add board chat review items ability to assign review items voting privileges approval status front end board user accounts
 * meeting records minutes review"). The rules and the data both sides share: staff come in through WCF_AppBoardMeetings, board members
 * through WCF_MemberBoard. Not a REST class.
 *
 * What counts as the board acting (Florida Statutes 617.0820 to 617.0824, WCF's bylaws; Seth's choice, Dec 31 2026):
 *  - In a meeting: a vote opens only while the meeting is in session with a quorum present, on the exact wording, once it is moved and
 *    seconded. Only a voting director marked present votes, once each. It carries with a majority of the directors present, or more
 *    where the Secretary says the bylaws ask for more. Nobody's silence counts: it can't close until everyone present has answered.
 *  - Between meetings: a written consent counts only once EVERY voting director in office has signed it from their own account. One
 *    who declines, or never answers, means it does not pass. The app has a switch for it (BOARD_WRITTEN_CONSENT).
 *  - Trustees and advisors read, review and chat, and never vote.
 *  - Chat, reviews and "the minutes look right" are never votes. Minutes are approved by a motion of the board, or outside the app
 *    with what that rests on. The Secretary then files the signed minutes, and only after that is an item's outcome recorded.
 *  - A vote comes from the director's own account, or the Secretary types in one said out loud, which is marked. A signature can only
 *    be the director's own. Staff logins are shared, so no vote ever comes from one.
 *
 * Who runs it: the Board Secretary and the Chair, from a staff login (permission sets WCF_Board_Secretary and WCF_Board_Chair) or from their own
 * board account (Seth, same day: "Chair and Secretary run them"). There the office on their verified seat decides, and nothing else does: a
 * Vice Chair, President or Treasurer runs nothing. Opening someone's board account stays with staff, and so does who each seat belongs to.
 *
 * No permission set opens these objects, and the guard below refuses a change to a vote, a motion, a meeting or a message that doesn't come
 * from here. Nothing is deleted, except an assignment nobody has answered. Contract mirrored in the app's worker/board-meetings.ts.
 */
public without sharing class WCF_BoardMeetings {
    public static final String PLANNING = 'Planning', PLANNED = 'Planned', SESSION = 'In session', ENDED = 'Ended', CANCELLED = 'Cancelled';
    public static final String M_DRAFT = 'Draft', M_BOARD = 'With the board', M_APPROVED = 'Approved', M_FILED = 'Filed';
    public static final String DRAFT = 'Draft', OPENED = 'Open', CLOSED = 'Closed', WITHDRAWN = 'Withdrawn', IN_MEETING = 'Meeting', WRITTEN = 'Written';
    public static final String PRESENT = 'Present', CARRIED = 'Carried', NOT_CARRIED = 'Not carried', SIGNED = 'Signed', DECLINED = 'Declined';
    static final Set<String> KINDS = new Set<String>{ 'Quarterly', 'Annual', 'Special' }, STATES = new Set<String>{ PRESENT, 'Absent', 'Left' }, HOWS = new Set<String>{ 'In person', 'Zoom', 'Phone' };
    static final Set<String> VOTES = new Set<String>{ 'For', 'Against', 'Abstain', 'Recused' }, PLANS = new Set<String>{ 'Coming', 'Not coming' }, REPLIES = new Set<String>{ 'Looks right', 'Correction' };
    static final Integer AGENDA_MAX = 120000, WORDING_MAX = 20000, SAID_MAX = 4000, MEETINGS_MOST = 100, ITEMS_MOST = 200, CHAT_MOST = 300;
    /** The host can start Zoom from this long before the time until this long after it. */
    static final Integer BEFORE_MIN = 120, AFTER_MIN = 480;

    /** On only while this class is saving. */
    static Boolean writing = false;

    // =========================== who is asking ===========================
    public class Who {
        public Boolean secretary = false, chair = false, responder = false;
        /** The board member, when they came in through their own account. */
        public WCF_Board_Seat__c me;
        public Boolean runs() { return secretary || chair; }
        Boolean staff() { return me == null; }
        /** Sees what is still being prepared: staff, and whoever runs the board from their own account. */
        Boolean sees() { return staff() || runs(); }
        String role() { return secretary ? 'Secretary' : 'Chair'; }
    }
    public static Who staff() {
        Who w = new Who();
        w.secretary = WCF_Board.secretary();
        w.chair = WCF_Board.chair();
        w.responder = WCF_Board.responder();
        if (!w.runs() && !w.responder) throw no(403, 'no_board_role');
        return w;
    }
    /** The board member this person record belongs to: an active seat the Secretary has verified, with its pages opened. Anyone else gets nothing. The office on that seat says whether they run the board too. */
    public static Who member(Id contactId) {
        List<WCF_Board_Seat__c> s = [SELECT Id, Name, Title__c, Office__c, Seat_Type__c, Voting__c, Term_Start__c, Term_End__c, Contact__c, Chat_Seen_At__c FROM WCF_Board_Seat__c
            WHERE Contact__c = :contactId AND Contact__c != null AND Active__c = true AND App_Open__c = true AND Verified_On__c != null ORDER BY CreatedDate LIMIT 1];
        if (s.isEmpty()) return null;
        Who w = new Who();
        w.me = s[0];
        w.secretary = w.me.Office__c == 'Secretary';
        w.chair = w.me.Office__c == 'Chair';
        return w;
    }

    static WCF_Fitness.StopException no(Integer status, String code) { return WCF_Fitness.stop(status, code); }
    static void need(Boolean ok) { if (ok != true) throw no(403, 'forbidden'); }

    // =========================== reading ===========================
    /** Everything the board pages open on. Someone on the board who doesn't run it never sees a meeting that is still being planned, or an item nobody has shared. */
    public static Map<String, Object> home(Who w) {
        List<Object> meetings = new List<Object>(), writtenOnes = new List<Object>();
        for (WCF_Board_Meeting__c m : meetingsFor(w)) meetings.add(head(m));
        for (WCF_Board_Motion__c x : motionsWhere(null, null)) if (w.sees() || x.State__c != DRAFT) writtenOnes.add(motion(x, w));
        Map<String, Object> out = new Map<String, Object>{ 'roles' => roles(w), 'seats' => seats(w), 'meetings' => meetings, 'written' => writtenOnes, 'items' => items(w), 'tasks' => tasks(null, null, w) };
        out.put('replied', w.staff() ? new List<Object>() : repliedTo(w.me.Id));
        if (!w.staff()) out.put('me', person(w.me, WCF_MemberPhoto.photosFor(new Set<Id>{ w.me.Contact__c }), w));
        Datetime seen = w.staff() ? null : w.me.Chat_Seen_At__c;
        if (w.staff() ? w.runs() : true) out.put('chat', chatHead(w, seen));
        if (!w.staff()) out.put('mine', mine(w));
        return out;
    }

    public static Map<String, Object> roles(Who w) {
        return new Map<String, Object>{ 'secretary' => w.secretary, 'chair' => w.chair, 'responder' => w.responder, 'seatId' => w.staff() ? null : w.me.Id, 'votes' => !w.staff() && w.me.Voting__c };
    }

    /** The board as it stands. Whether someone's own pages are open is for the people who run it. */
    static List<Object> seats(Who w) {
        List<Object> out = new List<Object>();
        for (WCF_Board_Seat__c s : [SELECT Id, Name, Title__c, Office__c, Seat_Type__c, Voting__c, Active__c, Verified_On__c, App_Open__c, Contact__c, Contact__r.Name FROM WCF_Board_Seat__c ORDER BY Active__c DESC, Name LIMIT 200]) {
            Map<String, Object> one = new Map<String, Object>{ 'id' => s.Id, 'name' => s.Name, 'title' => s.Title__c, 'office' => s.Office__c == 'None' ? null : s.Office__c, 'type' => s.Seat_Type__c, 'voting' => s.Voting__c, 'active' => s.Active__c };
            if (w.staff() && w.runs()) one.putAll(new Map<String, Object>{ 'verified' => s.Verified_On__c != null, 'open' => s.App_Open__c, 'personId' => s.Contact__c, 'person' => s.Contact__c == null ? null : s.Contact__r.Name });
            out.add(one);
        }
        return out;
    }

    // =========================== who is on the board, and one member's own record ===========================
    /** One seat as the board reads it. Never an email address, a phone number or whose record it is: the photo is the one on that person's account. */
    static Map<String, Object> person(WCF_Board_Seat__c s, Map<Id, Id> photos, Who w) {
        return new Map<String, Object>{ 'id' => s.Id, 'name' => s.Name, 'title' => s.Title__c, 'office' => s.Office__c == 'None' ? null : s.Office__c, 'type' => s.Seat_Type__c, 'voting' => s.Voting__c,
            'termStart' => day(s.Term_Start__c), 'termEnd' => day(s.Term_End__c), 'photo' => w.staff() ? null : photos.get(s.Contact__c), 'mine' => !w.staff() && s.Id == w.me.Id };
    }
    /** Everyone on an active seat, with what WCF says about them (Seth, Dec 31 2026: "We should make each of the board members' accounts personalized."). */
    public static List<Object> people(Who w) {
        List<Object> out = new List<Object>();
        Set<Id> cids = new Set<Id>();
        List<WCF_Board_Seat__c> all = [SELECT Id, Name, Title__c, Bio__c, Office__c, Seat_Type__c, Voting__c, Term_Start__c, Term_End__c, Contact__c FROM WCF_Board_Seat__c WHERE Active__c = true ORDER BY Voting__c DESC, Name LIMIT 200];
        for (WCF_Board_Seat__c s : all) if (s.Contact__c != null) cids.add(s.Contact__c);
        Map<Id, Id> photos = w.staff() ? new Map<Id, Id>() : WCF_MemberPhoto.photosFor(cids);
        for (WCF_Board_Seat__c s : all) {
            Map<String, Object> one = person(s, photos, w);
            one.put('bio', s.Bio__c);
            out.add(one);
        }
        return out;
    }
    /** May this member see that person's photo because both are on the board? Asked by WCF_MemberApi.canSee. */
    public static Boolean together(Id viewer, Id other) {
        return [SELECT COUNT() FROM WCF_Board_Seat__c WHERE Contact__c = :other AND Active__c = true] > 0 && member(viewer) != null;
    }
    /** What the board reads about one seat. The Secretary and the Chair write it for anyone; a board member changes their own bio, and their title stays WCF's. */
    public static Id about(Who w, Object seatId, Object title, Object bio) {
        need(w.runs());
        Id seat = given(seatId, WCF_Board_Seat__c.SObjectType);
        if ([SELECT COUNT() FROM WCF_Board_Seat__c WHERE Id = :seat AND Active__c = true] == 0) throw no(404, 'not_found');
        return seatSays(new WCF_Board_Seat__c(Id = seat, Title__c = WCF_Fitness.text(title, 80), Bio__c = WCF_Fitness.text(bio, BIO_MOST)));
    }
    public static Id ownBio(Who w, Object bio) {
        need(!w.staff());
        return seatSays(new WCF_Board_Seat__c(Id = w.me.Id, Bio__c = WCF_Fitness.text(bio, BIO_MOST)));
    }
    static final Integer BIO_MOST = 5000;
    static Id seatSays(WCF_Board_Seat__c s) {
        Boolean was = WCF_Board.internal;
        WCF_Board.internal = true;   // nothing on the roster itself: who they are, their seat and their vote stay the Secretary's
        try { update s; } finally { WCF_Board.internal = was; }
        return s.Id;
    }
    /** One board member's own record: how they voted or signed, the meetings that are over and whether they were marked there, and what they were asked to do. Nobody else's. */
    public static Map<String, Object> yours(Who w) {
        need(!w.staff());
        Id seat = w.me.Id;
        List<Object> votes = new List<Object>(), there = new List<Object>();
        for (WCF_Board_Vote__c v : [SELECT Vote__c, By_Secretary__c, Cast_At__c, Motion__c, Motion__r.Way__c, Motion__r.Wording__c, Motion__r.State__c, Motion__r.Result__c, Motion__r.Meeting__c, Motion__r.Meeting__r.Title__c, Motion__r.Item__c, Motion__r.Item__r.Topic__c
                FROM WCF_Board_Vote__c WHERE Seat__c = :seat ORDER BY Cast_At__c DESC NULLS LAST LIMIT 100])
            votes.add(new Map<String, Object>{ 'id' => v.Motion__c, 'way' => v.Motion__r.Way__c, 'wording' => v.Motion__r.Wording__c, 'state' => v.Motion__r.State__c, 'result' => v.Motion__r.Result__c, 'vote' => v.Vote__c, 'bySecretary' => v.By_Secretary__c,
                'at' => iso(v.Cast_At__c), 'meetingId' => v.Motion__r.Meeting__c, 'meeting' => v.Motion__r.Meeting__r.Title__c, 'itemId' => v.Motion__r.Item__c, 'item' => v.Motion__r.Item__r.Topic__c });
        for (WCF_Board_Attendance__c a : [SELECT State__c, How__c, Meeting__c, Meeting__r.Title__c, Meeting__r.Starts_At__c FROM WCF_Board_Attendance__c WHERE Seat__c = :seat AND Meeting__r.Status__c = :ENDED ORDER BY Meeting__r.Starts_At__c DESC LIMIT 100])
            there.add(new Map<String, Object>{ 'id' => a.Meeting__c, 'title' => a.Meeting__r.Title__c, 'startsAt' => iso(a.Meeting__r.Starts_At__c), 'state' => a.State__c, 'how' => a.How__c });
        return new Map<String, Object>{ 'roles' => roles(w), 'votes' => votes, 'meetings' => there };
    }

    static final String MEETING_FIELDS = 'SELECT Id, Name, Title__c, Kind__c, Status__c, Starts_At__c, Minutes__c, Place__c, Presiding__c, Recorder__c, Zoom_Meeting_Id__c, Zoom_Link__c, Zoom_Pass__c, Zoom_Starts_At__c, Zoom_Asked__c, '
        + 'Notice_On__c, Notice_How__c, Notice_Record__c, In_Office__c, Quorum_Needed__c, Quorum_Basis__c, Opened_At__c, Adjourned_At__c, Guests__c, Agenda__c, Next_At__c, Minutes_Status__c, Minutes_By__c, '
        + 'Minutes_Version__c, Minutes_Sent_On__c, Minutes_Approved_On__c, Minutes_Basis__c, Minutes_Record__c, LastModifiedDate FROM WCF_Board_Meeting__c ';

    static List<WCF_Board_Meeting__c> meetingsFor(Who w) {
        Boolean all = w.sees();
        Integer most = MEETINGS_MOST;
        return Database.query(MEETING_FIELDS + (all ? '' : 'WHERE Status__c != \'Planning\' ') + 'ORDER BY Starts_At__c DESC NULLS FIRST, Name DESC LIMIT :most');
    }
    static WCF_Board_Meeting__c meetingRow(Id id, Who w) {
        List<WCF_Board_Meeting__c> ms = Database.query(MEETING_FIELDS + 'WHERE Id = :id');
        if (ms.isEmpty() || (!w.sees() && ms[0].Status__c == PLANNING)) throw no(404, 'not_found');
        return ms[0];
    }
    static Map<String, Object> head(WCF_Board_Meeting__c m) {
        return new Map<String, Object>{ 'id' => m.Id, 'ref' => m.Name, 'title' => m.Title__c, 'kind' => m.Kind__c, 'status' => m.Status__c, 'startsAt' => iso(m.Starts_At__c), 'minutes' => m.Minutes__c == null ? null : m.Minutes__c.intValue(),
            'place' => m.Place__c, 'zoom' => m.Zoom_Meeting_Id__c != null, 'minutesStatus' => m.Minutes_Status__c, 'minutesVersion' => count(m.Minutes_Version__c) };
    }

    public static Map<String, Object> meeting(Id id, Who w) {
        WCF_Board_Meeting__c m = meetingRow(id, w);
        Map<String, Object> out = head(m);
        Boolean minutesShown = w.sees() || m.Minutes_Status__c != M_DRAFT;
        List<Object> there = new List<Object>(), motions = new List<Object>(), replies = new List<Object>();
        for (WCF_Board_Attendance__c a : attendance(m.Id)) there.add(new Map<String, Object>{ 'seatId' => a.Seat__c, 'plan' => a.Plan__c, 'hereAt' => iso(a.Here_At__c), 'state' => a.State__c, 'how' => a.How__c });
        for (WCF_Board_Motion__c x : motionsWhere(m.Id, null)) motions.add(motion(x, w));
        for (WCF_Board_Minutes_Reply__c r : [SELECT Id, Seat__c, Version__c, Answer__c, Note__c, Settled__c, LastModifiedDate FROM WCF_Board_Minutes_Reply__c WHERE Meeting__c = :m.Id ORDER BY Version__c DESC, LastModifiedDate DESC LIMIT 200]) {
            // What someone asked to have corrected is for whoever keeps the minutes, and for them.
            if (!w.runs() && (w.staff() || r.Seat__c != w.me.Id)) continue;
            replies.add(new Map<String, Object>{ 'id' => r.Id, 'seatId' => r.Seat__c, 'version' => count(r.Version__c), 'answer' => r.Answer__c, 'note' => r.Note__c, 'settled' => r.Settled__c, 'at' => iso(r.LastModifiedDate) });
        }
        Integer inOffice = m.In_Office__c == null ? directors().size() : m.In_Office__c.intValue();
        out.putAll(new Map<String, Object>{ 'presidingId' => m.Presiding__c, 'recorder' => m.Recorder__c, 'zoomLink' => m.Zoom_Link__c, 'zoomPass' => m.Zoom_Pass__c, 'zoomOld' => m.Zoom_Meeting_Id__c != null && m.Zoom_Starts_At__c != m.Starts_At__c, 'zoomAsked' => m.Zoom_Asked__c != null,
            'noticeOn' => day(m.Notice_On__c), 'noticeHow' => m.Notice_How__c, 'noticeRecord' => m.Notice_Record__c, 'inOffice' => inOffice, 'quorumNeeded' => quorum(m, inOffice), 'quorumSet' => m.Quorum_Needed__c != null,
            'quorumBasis' => m.Quorum_Basis__c, 'openedAt' => iso(m.Opened_At__c), 'adjournedAt' => iso(m.Adjourned_At__c), 'guests' => m.Guests__c, 'agenda' => agendaFor(m, minutesShown), 'nextAt' => iso(m.Next_At__c),
            'minutesBy' => m.Minutes_By__c, 'minutesSentOn' => iso(m.Minutes_Sent_On__c), 'minutesApprovedOn' => day(m.Minutes_Approved_On__c), 'minutesBasis' => m.Minutes_Basis__c, 'minutesRecord' => m.Minutes_Record__c,
            'seen' => stamp(m.LastModifiedDate), 'attendance' => there, 'motions' => motions, 'replies' => replies, 'tasks' => tasks(null, m.Id, w), 'items' => itemsOn(m.Id), 'seats' => seats(w), 'roles' => roles(w) });
        return out;
    }
    /** The agenda as saved. Until the minutes go to the board, what was written down during the meeting stays with whoever keeps them. */
    static List<Object> agendaFor(WCF_Board_Meeting__c m, Boolean withNotes) {
        List<Object> parts = m.Agenda__c == null ? new List<Object>() : (List<Object>) JSON.deserializeUntyped(m.Agenda__c);
        if (!withNotes) for (Object p : parts) ((Map<String, Object>) p).put('notes', null);
        return parts;
    }

    static List<WCF_Board_Attendance__c> attendance(Id meeting) {
        return [SELECT Id, Seat__c, Seat__r.Voting__c, Plan__c, Here_At__c, State__c, How__c FROM WCF_Board_Attendance__c WHERE Meeting__c = :meeting ORDER BY Name LIMIT 200];
    }
    /** Voting directors marked present now. */
    static Set<Id> presentNow(Id meeting) {
        Set<Id> out = new Set<Id>();
        for (WCF_Board_Attendance__c a : attendance(meeting)) if (a.State__c == PRESENT && a.Seat__r.Voting__c) out.add(a.Seat__c);
        return out;
    }
    /** Every voting director in office. */
    static Set<Id> directors() { return new Map<Id, WCF_Board_Seat__c>([SELECT Id FROM WCF_Board_Seat__c WHERE Active__c = true AND Voting__c = true]).keySet(); }
    static Integer majority(Integer n) { return n / 2 + 1; }
    static Integer quorum(WCF_Board_Meeting__c m, Integer inOffice) { return m.Quorum_Needed__c == null ? majority(inOffice) : m.Quorum_Needed__c.intValue(); }

    /** A meeting's motions, an item's, or with neither the written consents. */
    static List<WCF_Board_Motion__c> motionsWhere(Id meeting, Id item) {
        String q = 'SELECT Id, Name, Way__c, Meeting__c, Meeting__r.Status__c, Meeting__r.Minutes_Status__c, Meeting__r.Minutes_Record__c, Item__c, Item_Revision__c, Minutes_Of__c, Minutes_Version__c, Wording__c, Moved_By__c, Seconded_By__c, State__c, Set_Needed__c, '
            + 'Needed_Why__c, Due_On__c, Opened_At__c, Closed_At__c, In_Office__c, Present__c, Needed__c, For__c, Against__c, Abstained__c, Recused__c, Result__c, Record__c, '
            + '(SELECT Seat__c, Vote__c, By_Secretary__c, Signature__c, Cast_At__c FROM Votes__r ORDER BY Cast_At__c) FROM WCF_Board_Motion__c WHERE ';
        String w = WRITTEN;
        q += meeting != null ? 'Meeting__c = :meeting' : item != null ? 'Item__c = :item' : 'Way__c = :w';
        return Database.query(q + ' ORDER BY Name LIMIT 100');
    }
    /**
     * A motion as this person may see it. While a vote is open everyone sees who has answered, and nobody sees how, except their own and what
     * the Secretary typed in for someone. A written consent is a paper going round: who has signed shows as it goes.
     */
    static Map<String, Object> motion(WCF_Board_Motion__c x, Who w) {
        List<Object> votes = new List<Object>(), answered = new List<Object>();
        String mine;
        for (WCF_Board_Vote__c v : x.Votes__r) {
            answered.add(v.Seat__c);
            Boolean own = !w.staff() && v.Seat__c == w.me.Id;
            if (own) mine = v.Vote__c;
            if (own || x.State__c == CLOSED || x.Way__c == WRITTEN || (w.secretary && v.By_Secretary__c))
                votes.add(new Map<String, Object>{ 'seatId' => v.Seat__c, 'vote' => v.Vote__c, 'bySecretary' => v.By_Secretary__c, 'at' => iso(v.Cast_At__c), 'signature' => v.Signature__c });
        }
        return new Map<String, Object>{ 'id' => x.Id, 'ref' => x.Name, 'way' => x.Way__c, 'meetingId' => x.Meeting__c, 'itemId' => x.Item__c, 'itemRevision' => x.Item_Revision__c == null ? null : x.Item_Revision__c.intValue(), 'minutesOfId' => x.Minutes_Of__c,
            'wording' => x.Wording__c, 'movedById' => x.Moved_By__c, 'secondedById' => x.Seconded_By__c, 'state' => x.State__c, 'setNeeded' => x.Set_Needed__c == null ? null : x.Set_Needed__c.intValue(), 'neededWhy' => x.Needed_Why__c,
            'dueOn' => day(x.Due_On__c), 'openedAt' => iso(x.Opened_At__c), 'closedAt' => iso(x.Closed_At__c), 'inOffice' => count(x.In_Office__c), 'present' => count(x.Present__c), 'needed' => count(x.Needed__c), 'for' => count(x.For__c),
            'against' => count(x.Against__c), 'abstained' => count(x.Abstained__c), 'recused' => count(x.Recused__c), 'result' => x.Result__c, 'recordUrl' => x.Record__c, 'minutesStatus' => x.Meeting__c == null ? null : x.Meeting__r.Minutes_Status__c,
            'votes' => votes, 'answered' => answered, 'mine' => mine };
    }

    static List<Object> tasks(Id item, Id meeting, Who w) {
        String q = 'SELECT Id, Name, Kind__c, Item__c, Item__r.Topic__c, Meeting__c, What__c, Seat__c, Person__c, Due_On__c, Done_On__c, Answer__c FROM WCF_Board_Task__c';
        q += item != null ? ' WHERE Item__c = :item' : meeting != null ? ' WHERE Meeting__c = :meeting' : '';
        List<Object> out = new List<Object>();
        for (WCF_Board_Task__c t : Database.query(q + ' ORDER BY Done_On__c DESC NULLS FIRST, Due_On__c NULLS LAST, Name LIMIT 300'))
            out.add(new Map<String, Object>{ 'id' => t.Id, 'ref' => t.Name, 'kind' => t.Kind__c, 'itemId' => t.Item__c, 'item' => t.Item__c == null ? null : t.Item__r.Topic__c, 'meetingId' => t.Meeting__c, 'what' => t.What__c, 'seatId' => t.Seat__c, 'person' => t.Person__c,
                'dueOn' => day(t.Due_On__c), 'doneOn' => day(t.Done_On__c), 'answer' => t.Answer__c, 'mine' => !w.staff() && t.Seat__c == w.me.Id });
        return out;
    }
    static List<Object> repliedTo(Id seat) {
        List<Object> out = new List<Object>();
        for (WCF_Board_Minutes_Reply__c r : [SELECT Meeting__c, Version__c FROM WCF_Board_Minutes_Reply__c WHERE Seat__c = :seat LIMIT 500]) out.add(new Map<String, Object>{ 'meetingId' => r.Meeting__c, 'version' => count(r.Version__c) });
        return out;
    }

    // =========================== review items ===========================
    static final String ITEM_FIELDS = 'SELECT Id, Item_Code__c, Topic__c, Section__c, Lane__c, Sponsor__c, Needed_By__c, Requested_Outcome__c, Recommendation__c, Alternatives__c, Impact__c, Evidence_Url__c, Current_Revision__c, '
        + 'Cycle__c, Cycle__r.Name, Cycle__r.Status__c, Cycle__r.Kind__c, Meeting__c, Meeting__r.Status__c, Disposition__c, Disposition_On__c, Verified_On__c, Formal_Record_Url__c, CreatedDate, '
        + '(SELECT Seat__c, Done_On__c FROM WCF_Board_Tasks__r), (SELECT Id, Way__c, State__c, Result__c, Closed_At__c, Meeting__c, Meeting__r.Minutes_Status__c, Record__c FROM WCF_Board_Motions__r ORDER BY Name DESC LIMIT 5) FROM WCF_Board_Item__c ';

    /** On the board's own pages: once it is on a shared meeting's agenda, assigned to someone, sent out for review, or voted on. */
    static Boolean shared(WCF_Board_Item__c i) {
        if (i.Meeting__c != null && i.Meeting__r.Status__c != PLANNING) return true;
        if (i.Cycle__c != null && i.Cycle__r.Status__c != WCF_Board.DRAFT) return true;
        if (!i.WCF_Board_Tasks__r.isEmpty()) return true;
        for (WCF_Board_Motion__c x : i.WCF_Board_Motions__r) if (x.State__c != DRAFT) return true;
        return false;
    }
    static List<Object> items(Who w) {
        List<Object> out = new List<Object>();
        Integer most = ITEMS_MOST;
        for (WCF_Board_Item__c i : Database.query(ITEM_FIELDS + 'ORDER BY CreatedDate DESC LIMIT :most')) if (w.sees() || shared(i)) out.add(itemHead(i));
        return out;
    }
    static List<Object> itemsOn(Id meetingId) {
        List<Object> out = new List<Object>();
        for (WCF_Board_Item__c i : Database.query(ITEM_FIELDS + 'WHERE Meeting__c = :meetingId ORDER BY Order__c NULLS LAST, CreatedDate LIMIT 100')) out.add(itemHead(i));
        return out;
    }
    static Map<String, Object> itemHead(WCF_Board_Item__c i) {
        Integer done = 0;
        Set<Object> asked = new Set<Object>();
        for (WCF_Board_Task__c t : i.WCF_Board_Tasks__r) { asked.add(t.Seat__c); if (t.Done_On__c != null) done++; }
        // The latest that wasn't withdrawn says where it stands.
        Map<String, Object> last;
        for (WCF_Board_Motion__c x : i.WCF_Board_Motions__r) if (last == null && x.State__c != WITHDRAWN) last = new Map<String, Object>{ 'id' => x.Id, 'way' => x.Way__c, 'state' => x.State__c, 'result' => x.Result__c, 'closedAt' => iso(x.Closed_At__c),
            'meetingId' => x.Meeting__c, 'minutesStatus' => x.Meeting__c == null ? null : x.Meeting__r.Minutes_Status__c, 'recorded' => x.Record__c != null };
        return new Map<String, Object>{ 'id' => i.Id, 'code' => i.Item_Code__c, 'topic' => i.Topic__c, 'section' => i.Section__c, 'lane' => i.Lane__c, 'neededBy' => day(i.Needed_By__c), 'meetingId' => i.Meeting__c, 'cycleId' => i.Cycle__c,
            'cycle' => i.Cycle__c == null ? null : i.Cycle__r.Name, 'cycleStatus' => i.Cycle__c == null ? null : i.Cycle__r.Status__c, 'disposition' => i.Disposition__c, 'decidedOn' => day(i.Verified_On__c), 'recordUrl' => i.Formal_Record_Url__c,
            'asked' => new List<Object>(asked), 'done' => done, 'motion' => last, 'revision' => count(i.Current_Revision__c), 'createdAt' => iso(i.CreatedDate) };
    }
    static WCF_Board_Item__c itemRow(Id id, Who w) {
        List<WCF_Board_Item__c> is = Database.query(ITEM_FIELDS + 'WHERE Id = :id');
        if (is.isEmpty() || (!w.sees() && !shared(is[0]))) throw no(404, 'not_found');
        return is[0];
    }
    public static Map<String, Object> item(Id id, Who w) {
        WCF_Board_Item__c i = itemRow(id, w);
        Map<String, Object> out = itemHead(i);
        List<Object> motions = new List<Object>(), meetings = new List<Object>();
        for (WCF_Board_Motion__c x : motionsWhere(null, i.Id)) if (w.sees() || x.State__c != DRAFT) motions.add(motion(x, w));
        for (WCF_Board_Meeting__c m : meetingsFor(w)) meetings.add(head(m));
        WCF_Board_Revision__c now = wording(i.Id);
        out.putAll(new Map<String, Object>{ 'sponsor' => i.Sponsor__c, 'requestedOutcome' => i.Requested_Outcome__c, 'recommendation' => i.Recommendation__c, 'alternatives' => i.Alternatives__c, 'impact' => i.Impact__c, 'evidenceUrl' => i.Evidence_Url__c,
            'wording' => now == null ? null : now.Resolution_Text__c, 'tasks' => tasks(i.Id, null, w), 'motions' => motions, 'meetings' => meetings, 'seats' => seats(w), 'roles' => roles(w) });
        return out;
    }
    /** The wording as it stands. */
    static WCF_Board_Revision__c wording(Id item) {
        List<WCF_Board_Revision__c> v = [SELECT Version__c, Resolution_Text__c FROM WCF_Board_Revision__c WHERE Item__c = :item ORDER BY Version__c DESC LIMIT 1];
        return v.isEmpty() ? null : v[0];
    }

    // =========================== the chat ===========================
    static Map<String, Object> chatHead(Who w, Datetime seen) {
        Integer total = [SELECT COUNT() FROM WCF_Board_Message__c];
        List<WCF_Board_Message__c> last = [SELECT CreatedDate FROM WCF_Board_Message__c ORDER BY CreatedDate DESC, Name DESC LIMIT 1];
        Integer news = w.staff() ? 0 : [SELECT COUNT() FROM WCF_Board_Message__c WHERE Seat__c != :w.me.Id AND CreatedDate > :(seen == null ? Datetime.newInstanceGmt(2000, 1, 1) : seen)];
        return new Map<String, Object>{ 'total' => total, 'news' => news, 'lastAt' => last.isEmpty() ? null : iso(last[0].CreatedDate) };
    }
    /** The newest n messages, oldest first, or only those about one item or meeting. */
    public static Map<String, Object> chat(Who w, Integer n, Id item, Id meeting) {
        need(w.staff() ? w.runs() : true);
        if (n < 1 || n > CHAT_MOST) throw no(400, 'bad_request');
        if (item != null) itemRow(item, w);
        if (meeting != null) meetingRow(meeting, w);
        String where_x = item != null ? ' WHERE Item__c = :item' : meeting != null ? ' WHERE Meeting__c = :meeting' : '';
        List<Object> out = new List<Object>();
        List<WCF_Board_Message__c> rows = Database.query('SELECT Id, Body__c, Seat__c, From_Role__c, Item__c, Item__r.Topic__c, Meeting__c, Meeting__r.Title__c, CreatedDate FROM WCF_Board_Message__c' + where_x + ' ORDER BY CreatedDate DESC, Name DESC LIMIT :n');
        for (Integer i = rows.size() - 1; i >= 0; i--) {
            WCF_Board_Message__c m = rows[i];
            out.add(new Map<String, Object>{ 'id' => m.Id, 'text' => m.Body__c, 'seatId' => m.Seat__c, 'role' => m.From_Role__c, 'itemId' => m.Item__c, 'item' => m.Item__c == null ? null : m.Item__r.Topic__c, 'meetingId' => m.Meeting__c,
                'meeting' => m.Meeting__c == null ? null : m.Meeting__r.Title__c, 'at' => stamp(m.CreatedDate), 'mine' => !w.staff() && m.Seat__c == w.me.Id });
        }
        return new Map<String, Object>{ 'messages' => out, 'total' => Database.countQuery('SELECT COUNT() FROM WCF_Board_Message__c' + where_x), 'seats' => seats(w), 'roles' => roles(w) };
    }
    /** Something written in the chat. key: this one press. */
    public static Id say(Who w, Map<String, Object> b, String key) {
        need(w.staff() ? w.runs() : true);
        String text = must(WCF_Fitness.text(b.get('text'), SAID_MAX));
        Id item = opt(b.get('itemId'), WCF_Board_Item__c.SObjectType), meeting = opt(b.get('meetingId'), WCF_Board_Meeting__c.SObjectType);
        if (item != null) itemRow(item, w);
        if (meeting != null) meetingRow(meeting, w);
        List<WCF_Board_Message__c> had = key == null ? new List<WCF_Board_Message__c>() : [SELECT Id FROM WCF_Board_Message__c WHERE Save_Key__c = :key];
        if (!had.isEmpty()) return had[0].Id;
        WCF_Board_Message__c m = new WCF_Board_Message__c(Body__c = text, Item__c = item, Meeting__c = meeting, Save_Key__c = key, Seat__c = w.staff() ? null : w.me.Id, From_Role__c = w.staff() ? w.role() : null);
        put(m);
        return m.Id;
    }
    /** How far a board member has read. It only ever moves forward. */
    public static void seen(Who w, Datetime at) {
        need(!w.staff());
        if (at == null || at > System.now().addMinutes(5) || (w.me.Chat_Seen_At__c != null && at <= w.me.Chat_Seen_At__c)) return;
        Boolean was = WCF_Board.internal;
        WCF_Board.internal = true;
        try { update new WCF_Board_Seat__c(Id = w.me.Id, Chat_Seen_At__c = at); } finally { WCF_Board.internal = was; }
    }

    // =========================== a meeting: planning and running it ===========================
    /** Saves only the boxes that were sent. seen: the version they were looking at, so nobody saves over somebody else. */
    public static Id saveMeeting(Who w, Map<String, Object> b, String key) {
        need(w.runs());
        Id id = opt(b.get('id'), WCF_Board_Meeting__c.SObjectType);
        WCF_Board_Meeting__c m;
        if (id == null) {
            List<WCF_Board_Meeting__c> had = key == null ? new List<WCF_Board_Meeting__c>() : [SELECT Id FROM WCF_Board_Meeting__c WHERE Save_Key__c = :key];
            if (!had.isEmpty()) return had[0].Id;
            m = new WCF_Board_Meeting__c(Status__c = PLANNING, Minutes_Status__c = M_DRAFT, Minutes_Version__c = 0, Save_Key__c = key);
        } else {
            m = held(id);
            if (b.get('seen') != stamp(m.LastModifiedDate)) throw no(409, 'changed');
            if (m.Status__c == CANCELLED) throw no(409, 'meeting_cancelled');
            unlocked(m);
        }
        if (b.containsKey('title')) m.Title__c = WCF_Fitness.text(b.get('title'), 120);
        if (b.containsKey('kind')) m.Kind__c = oneOf(b.get('kind'), KINDS);
        if (b.containsKey('startsAt')) {
            Datetime at = timeOf(b.get('startsAt'));
            if (m.Opened_At__c != null && at != m.Starts_At__c) throw no(409, 'already_started');
            m.Starts_At__c = at;
        }
        if (b.containsKey('minutes')) m.Minutes__c = b.get('minutes') == null ? null : WCF_Fitness.whole(b.get('minutes'), 5, 720);
        if (b.containsKey('place')) m.Place__c = WCF_Fitness.text(b.get('place'), 255);
        if (b.containsKey('presidingId')) m.Presiding__c = opt(b.get('presidingId'), WCF_Board_Seat__c.SObjectType);
        if (b.containsKey('recorder')) m.Recorder__c = WCF_Fitness.text(b.get('recorder'), 80);
        if (b.containsKey('noticeOn')) m.Notice_On__c = b.get('noticeOn') == null ? null : WCF_Fitness.dayOf(b.get('noticeOn'));
        if (b.containsKey('noticeHow')) m.Notice_How__c = WCF_Fitness.text(b.get('noticeHow'), 255);
        if (b.containsKey('noticeRecord')) m.Notice_Record__c = link(b.get('noticeRecord'));
        if (b.containsKey('guests')) m.Guests__c = WCF_Fitness.text(b.get('guests'), 255);
        if (b.containsKey('nextAt')) m.Next_At__c = timeOf(b.get('nextAt'));
        if (b.containsKey('minutesBy')) m.Minutes_By__c = WCF_Fitness.text(b.get('minutesBy'), 80);
        if (b.containsKey('quorumNeeded') || b.containsKey('quorumBasis')) {
            Integer n = b.get('quorumNeeded') == null ? null : WCF_Fitness.whole(b.get('quorumNeeded'), 1, 99);
            String basis = WCF_Fitness.text(b.get('quorumBasis'), 255);
            if ((n != m.Quorum_Needed__c || basis != m.Quorum_Basis__c) && id != null && [SELECT COUNT() FROM WCF_Board_Motion__c WHERE Meeting__c = :id AND Opened_At__c != null] > 0) throw no(409, 'votes_started');
            if (n != null && basis == null) throw no(400, 'quorum_basis_required');
            m.Quorum_Needed__c = n;
            m.Quorum_Basis__c = basis;
        }
        if (b.containsKey('agenda')) {
            // The app checks every part (shapeAgenda); here only that it is a list of them, and not too long.
            if (!(b.get('agenda') instanceof List<Object>)) throw no(400, 'bad_details');
            for (Object p : (List<Object>) b.get('agenda')) if (!(p instanceof Map<String, Object>)) throw no(400, 'bad_details');
            String s = JSON.serialize(b.get('agenda'));
            if (s.length() > AGENDA_MAX) throw no(400, 'too_long');
            m.Agenda__c = s;
        }
        if (String.isBlank(m.Title__c) || m.Kind__c == null) throw no(400, 'bad_details');
        if (m.Status__c != PLANNING && m.Starts_At__c == null) throw no(400, 'time_required');
        put(m);
        return m.Id;
    }

    /** The minutes can't change once the board has approved them, or while it is voting on them. */
    static void unlocked(WCF_Board_Meeting__c m) {
        if (m.Minutes_Status__c == M_APPROVED || m.Minutes_Status__c == M_FILED) throw no(409, 'minutes_locked');
        if ([SELECT COUNT() FROM WCF_Board_Motion__c WHERE Minutes_Of__c = :m.Id AND State__c = :OPENED] > 0) throw no(409, 'minutes_being_voted');
    }

    /** Shared with the board, called to order, ended, taken back or cancelled. */
    public static Id status(Who w, Id id, String to) {
        need(w.runs());
        WCF_Board_Meeting__c m = held(id);
        String was = m.Status__c;
        if (was == to) return id;
        if (to == PLANNED && was == PLANNING) {
            if (m.Starts_At__c == null) throw no(400, 'time_required');
        } else if (to == PLANNING && was == PLANNED) {
            // Nothing else changes: the board just doesn't see it until it is shared again.
        } else if (to == CANCELLED && (was == PLANNED || was == PLANNING)) {
            // An item on its agenda goes back to waiting for a meeting.
            List<WCF_Board_Item__c> back = [SELECT Id FROM WCF_Board_Item__c WHERE Meeting__c = :id];
            for (WCF_Board_Item__c i : back) i.Meeting__c = null;
            update back;
        } else if (to == SESSION && (was == PLANNED || was == ENDED)) {
            Datetime at = System.now();
            if (was == ENDED) {
                // Ended too soon by mistake. Once the minutes have gone out it stays ended.
                if (m.Adjourned_At__c == null || m.Adjourned_At__c < at.addHours(-3) || m.Minutes_Status__c != M_DRAFT || count(m.Minutes_Version__c) > 0) throw no(409, 'stays_ended');
                m.Adjourned_At__c = null;
            } else {
                if (m.Starts_At__c == null || at < m.Starts_At__c.addHours(-12) || at > m.Starts_At__c.addHours(24)) throw no(409, 'not_the_day');
                m.Opened_At__c = at;
                m.In_Office__c = directors().size();
            }
        } else if (to == ENDED && was == SESSION) {
            if ([SELECT COUNT() FROM WCF_Board_Motion__c WHERE Meeting__c = :id AND State__c = :OPENED] > 0) throw no(409, 'vote_open');
            m.Adjourned_At__c = System.now();
        } else throw no(409, 'bad_change');
        m.Status__c = to;
        put(m);
        return id;
    }

    /** Roll call, by whoever runs the meeting. */
    public static Id attend(Who w, Id id, Object seatId, Object state, Object how) {
        need(w.runs());
        WCF_Board_Meeting__c m = held(id);
        if (m.Status__c != SESSION && m.Status__c != ENDED) throw no(409, 'not_in_session');
        unlocked(m);
        WCF_Board_Attendance__c a = place(m.Id, onBoard(seatId));
        a.State__c = oneOf(state, STATES);
        a.How__c = how == null ? null : oneOf(how, HOWS);
        if (a.State__c != PRESENT) a.How__c = null;
        // Somebody who leaves in the middle of a vote takes an answer that isn't there yet with them, never one they gave.
        put(a);
        return id;
    }
    /** Their row for this meeting, made the first time. */
    static WCF_Board_Attendance__c place(Id meeting, Id seat) {
        String key = String.valueOf(meeting).left(15) + ':' + String.valueOf(seat).left(15);
        List<WCF_Board_Attendance__c> had = [SELECT Id, Plan__c, Here_At__c, State__c, How__c FROM WCF_Board_Attendance__c WHERE Key__c = :key FOR UPDATE];
        return had.isEmpty() ? new WCF_Board_Attendance__c(Meeting__c = meeting, Seat__c = seat, Key__c = key) : had[0];
    }
    static Id onBoard(Object raw) {
        Id seat = given(raw, WCF_Board_Seat__c.SObjectType);
        if ([SELECT COUNT() FROM WCF_Board_Seat__c WHERE Id = :seat AND Active__c = true] == 0) throw no(404, 'not_found');
        return seat;
    }
    /** A board member says whether they are coming. */
    public static void plan(Who w, Id id, Object plan) {
        need(!w.staff());
        WCF_Board_Meeting__c m = meetingRow(id, w);
        if (m.Status__c != PLANNED) throw no(409, 'changed');
        WCF_Board_Attendance__c a = place(m.Id, w.me.Id);
        a.Plan__c = oneOf(plan, PLANS);
        put(a);
    }
    /** "I'm here". Whoever runs the meeting still marks who is present. */
    public static void here(Who w, Id id) {
        need(!w.staff());
        WCF_Board_Meeting__c m = meetingRow(id, w);
        if (m.Status__c != SESSION) throw no(409, 'not_in_session');
        WCF_Board_Attendance__c a = place(m.Id, w.me.Id);
        if (a.Here_At__c == null) a.Here_At__c = System.now();
        put(a);
    }

    // =========================== Zoom ===========================
    /**
     * Makes the meeting in Zoom, or gives Zoom its new time. No registration, so Zoom emails nobody, and nothing is recorded by itself. The caller sets no savepoint: Salesforce refuses to call Zoom after one.
     * From a board member's own page it only asks staff to: those pages run as the app's service user, and Salesforce lets that kind of user use no outside connection (tried Dec 31 2026). Staff see it under Everything
     * waiting. For the same reason nobody has to start the call as its host: the first person to join opens it.
     */
    public static Id zoom(Who w, Id id) {
        need(w.runs());
        WCF_Board_Meeting__c m = meetingRow(id, w);
        if (m.Status__c != PLANNING && m.Status__c != PLANNED) throw no(409, 'bad_change');
        if (m.Starts_At__c == null) throw no(400, 'time_required');
        if (!w.staff()) {
            if (m.Zoom_Meeting_Id__c != null && m.Zoom_Starts_At__c == m.Starts_At__c) throw no(409, 'bad_change');
            if (m.Zoom_Asked__c == null) put(new WCF_Board_Meeting__c(Id = id, Zoom_Asked__c = System.now()));
            return id;
        }
        Map<String, Object> at = new Map<String, Object>{ 'start_time' => iso(m.Starts_At__c), 'timezone' => 'America/New_York', 'duration' => m.Minutes__c == null ? 60 : m.Minutes__c.intValue() };
        if (m.Zoom_Meeting_Id__c != null) {
            if (ask('PATCH', '/meetings/' + m.Zoom_Meeting_Id__c, at).getStatusCode() != 204) throw no(409, 'zoom_down');
            put(new WCF_Board_Meeting__c(Id = id, Zoom_Starts_At__c = m.Starts_At__c, Zoom_Asked__c = null));
            return id;
        }
        String pass = String.valueOf(100000 + Math.abs(Math.mod(Crypto.getRandomInteger(), 900000)));
        at.putAll(new Map<String, Object>{ 'topic' => 'WCF board meeting', 'type' => 2, 'password' => pass, 'settings' => new Map<String, Object>{ 'approval_type' => 2, 'join_before_host' => true, 'jbh_time' => 0, 'waiting_room' => false, 'auto_recording' => 'none', 'meeting_authentication' => false, 'email_notification' => false } });
        HttpResponse res = ask('POST', '/users/' + WCF_ZoomApi.user(WCF_ZoomApi.HOST_USER) + '/meetings', at);
        Map<String, Object> made = res.getStatusCode() == 201 ? WCF_ZoomApi.parse(res) : new Map<String, Object>();
        String zid = made.get('id') == null ? '' : String.valueOf(made.get('id')), url = made.get('join_url') instanceof String ? (String) made.get('join_url') : '';
        if (!Pattern.matches('[0-9]{9,12}', zid) || !Pattern.matches('https://([a-z0-9-]+\\.)*zoom\\.us/\\S{1,230}', url)) throw no(409, 'zoom_down');
        put(new WCF_Board_Meeting__c(Id = id, Zoom_Meeting_Id__c = zid, Zoom_Link__c = url, Zoom_Pass__c = made.get('password') instanceof String ? ((String) made.get('password')).left(20) : pass, Zoom_Starts_At__c = m.Starts_At__c, Zoom_Asked__c = null));
        return id;
    }
    /** Zoom's link that opens it as host, for the Team Room. Whoever has it runs the call: it is never saved or logged. */
    public static Map<String, Object> hostLink(Who w, Id id) {
        need(w.staff() && w.runs());
        WCF_Board_Meeting__c m = meetingRow(id, w);
        if (m.Zoom_Meeting_Id__c == null) throw no(409, 'no_meeting');
        Datetime now = System.now();
        if (m.Status__c != SESSION && (m.Status__c != PLANNED || now < m.Starts_At__c.addMinutes(-BEFORE_MIN) || now > m.Starts_At__c.addMinutes(AFTER_MIN))) throw no(409, 'not_the_day');
        HttpResponse res = ask('GET', '/meetings/' + m.Zoom_Meeting_Id__c, null);
        if (res.getStatusCode() == 404) throw no(409, 'zoom_missing');
        Map<String, Object> z = res.getStatusCode() == 200 ? WCF_ZoomApi.parse(res) : new Map<String, Object>();
        if (!(z.get('start_url') instanceof String)) throw no(409, 'zoom_down');
        return new Map<String, Object>{ 'url' => z.get('start_url'), 'pass' => z.get('password') };
    }
    @TestVisible static void linkForTest(Id id, String zoomId) { put(new WCF_Board_Meeting__c(Id = id, Zoom_Meeting_Id__c = zoomId, Zoom_Link__c = 'https://zoom.us/j/' + zoomId)); }
    static HttpResponse ask(String method, String path, Object body) {
        try { return WCF_ZoomApi.send(method, path, body); } catch (System.CalloutException e) {
            System.debug(LoggingLevel.ERROR, 'WCF_BoardMeetings Zoom: ' + e.getMessage());
            throw no(409, 'zoom_down');
        }
    }

    // =========================== motions and votes ===========================
    /** Written down before it is voted on. The wording of a review item is that item's own, so what is voted on is what was reviewed. */
    public static Id saveMotion(Who w, Map<String, Object> b, String key) {
        need(w.runs());
        Id id = opt(b.get('id'), WCF_Board_Motion__c.SObjectType);
        WCF_Board_Motion__c x;
        if (id == null) {
            List<WCF_Board_Motion__c> had = key == null ? new List<WCF_Board_Motion__c>() : [SELECT Id FROM WCF_Board_Motion__c WHERE Save_Key__c = :key];
            if (!had.isEmpty()) return had[0].Id;
            x = new WCF_Board_Motion__c(State__c = DRAFT, Way__c = oneOf(b.get('way'), new Set<String>{ IN_MEETING, WRITTEN }), Save_Key__c = key);
            if (x.Way__c == IN_MEETING) {
                x.Meeting__c = given(b.get('meetingId'), WCF_Board_Meeting__c.SObjectType);
                WCF_Board_Meeting__c m = held(x.Meeting__c);
                if (m.Status__c == ENDED || m.Status__c == CANCELLED) throw no(409, 'not_in_session');
            }
        } else {
            x = motionHeld(id);
            if (x.State__c != DRAFT) throw no(409, 'motion_locked');
        }
        x.Item__c = opt(b.get('itemId'), WCF_Board_Item__c.SObjectType);
        x.Minutes_Of__c = opt(b.get('minutesOfId'), WCF_Board_Meeting__c.SObjectType);
        if (x.Item__c != null && x.Minutes_Of__c != null) throw no(400, 'bad_details');
        x.Item_Revision__c = null;
        if (x.Item__c != null) copyWording(x); else x.Wording__c = must(WCF_Fitness.text(b.get('wording'), WORDING_MAX));
        if (x.Minutes_Of__c != null) {
            if (x.Minutes_Of__c == x.Meeting__c) throw no(400, 'bad_details');
            minutesReady(x);
        }
        x.Moved_By__c = x.Way__c == WRITTEN ? null : votingSeat(b.get('movedById'));
        x.Seconded_By__c = x.Way__c == WRITTEN ? null : votingSeat(b.get('secondedById'));
        if (x.Moved_By__c != null && x.Moved_By__c == x.Seconded_By__c) throw no(400, 'same_person');
        x.Set_Needed__c = x.Way__c == WRITTEN || b.get('setNeeded') == null ? null : WCF_Fitness.whole(b.get('setNeeded'), 1, 99);
        x.Needed_Why__c = x.Set_Needed__c == null ? null : WCF_Fitness.text(b.get('neededWhy'), 255);
        if (x.Set_Needed__c != null && x.Needed_Why__c == null) throw no(400, 'needed_why_required');
        x.Due_On__c = x.Way__c != WRITTEN || b.get('dueOn') == null ? null : WCF_Fitness.dayOf(b.get('dueOn'));
        put(x);
        return x.Id;
    }
    static void copyWording(WCF_Board_Motion__c x) {
        WCF_Board_Item__c i = [SELECT Id, Disposition__c FROM WCF_Board_Item__c WHERE Id = :x.Item__c];
        if (WCF_Board.FORMAL.contains(i.Disposition__c)) throw no(409, 'item_decided');
        WCF_Board_Revision__c v = wording(x.Item__c);
        if (v == null) throw no(409, 'item_needs_wording');
        if (v.Resolution_Text__c.length() > WORDING_MAX) throw no(400, 'too_long');
        x.Wording__c = v.Resolution_Text__c;
        x.Item_Revision__c = v.Version__c;
    }
    static void minutesReady(WCF_Board_Motion__c x) {
        WCF_Board_Meeting__c of_x = [SELECT Minutes_Status__c, Minutes_Version__c FROM WCF_Board_Meeting__c WHERE Id = :x.Minutes_Of__c];
        if (of_x.Minutes_Status__c != M_BOARD) throw no(409, 'minutes_not_out');
        x.Minutes_Version__c = of_x.Minutes_Version__c;
    }
    static Id votingSeat(Object raw) {
        if (raw == null) return null;
        Id seat = given(raw, WCF_Board_Seat__c.SObjectType);
        if (!directors().contains(seat)) throw no(400, 'not_a_director');
        return seat;
    }

    /** Opens voting, or sends a written consent round. From here on the wording can't change. */
    public static Id openMotion(Who w, Id id) {
        need(w.runs());
        WCF_Board_Motion__c x = motionHeld(id);
        if (x.State__c != DRAFT) throw no(409, 'motion_locked');
        if (x.Item__c != null) copyWording(x);   // the wording as it stands at this moment
        if (x.Minutes_Of__c != null) minutesReady(x);
        Set<Id> office = directors();
        if (x.Way__c == WRITTEN) {
            if (office.isEmpty()) throw no(409, 'no_directors');
            // Each director has to sign it themselves, so each needs their own way in.
            if ([SELECT COUNT() FROM WCF_Board_Seat__c WHERE Id IN :office AND (App_Open__c = false OR Contact__c = null OR Verified_On__c = null)] > 0) throw no(409, 'director_without_account');
            x.In_Office__c = office.size();
            x.Needed__c = office.size();
        } else {
            WCF_Board_Meeting__c m = held(x.Meeting__c);
            if (m.Status__c != SESSION) throw no(409, 'not_in_session');
            if (x.Moved_By__c == null || x.Seconded_By__c == null) throw no(409, 'mover_required');
            Set<Id> there = presentNow(m.Id);
            if (there.size() < quorum(m, m.In_Office__c.intValue())) throw no(409, 'no_quorum');
            if (!there.contains(x.Moved_By__c) || !there.contains(x.Seconded_By__c)) throw no(409, 'mover_not_present');
            if ([SELECT COUNT() FROM WCF_Board_Motion__c WHERE Meeting__c = :m.Id AND State__c = :OPENED] > 0) throw no(409, 'vote_open');
            x.In_Office__c = m.In_Office__c;
        }
        x.State__c = OPENED;
        x.Opened_At__c = System.now();
        put(x);
        return id;
    }

    /** A director votes from their own account. */
    public static void vote(Who w, Id id, Object vote) {
        need(!w.staff());
        if (!w.me.Voting__c) throw no(403, 'not_a_voter');
        cast_x(motionHeld(id), w.me.Id, oneOf(vote, VOTES), false);
    }
    /** The Secretary types in a vote said out loud. It is marked, and it never replaces one the director gave. */
    public static Id voteFor(Who w, Id id, Object seatId, Object vote) {
        need(w.secretary);
        WCF_Board_Motion__c x = motionHeld(id);
        Id seat = votingSeat(must(seatId));
        // The Secretary's own vote is cast like anyone's, never typed in as one they heard.
        if (!w.staff() && seat == w.me.Id) throw no(409, 'own_vote');
        if ([SELECT COUNT() FROM WCF_Board_Vote__c WHERE Motion__c = :id AND Seat__c = :seat AND By_Secretary__c = false] > 0) throw no(409, 'voted_already');
        cast_x(x, seat, oneOf(vote, VOTES), true);
        return id;
    }
    static void cast_x(WCF_Board_Motion__c x, Id seat, String said, Boolean bySecretary) {
        if (x.Way__c != IN_MEETING || x.State__c != OPENED) throw no(409, 'vote_closed');
        if (!presentNow(x.Meeting__c).contains(seat)) throw no(409, 'not_present');
        WCF_Board_Vote__c v = voteRow(x.Id, seat);
        answer(v, said);
        v.By_Secretary__c = bySecretary;
        put(v);
    }
    static WCF_Board_Vote__c voteRow(Id motion, Id seat) {
        String key = String.valueOf(motion).left(15) + ':' + String.valueOf(seat).left(15);
        List<WCF_Board_Vote__c> had = [SELECT Id, Vote__c, By_Secretary__c, Cast_At__c, Earlier__c, Signature__c FROM WCF_Board_Vote__c WHERE Key__c = :key];
        return had.isEmpty() ? new WCF_Board_Vote__c(Motion__c = motion, Seat__c = seat, Key__c = key) : had[0];
    }
    /** A changed answer keeps the one before it. */
    static void answer(WCF_Board_Vote__c v, String said) {
        if (v.Vote__c != null && v.Vote__c != said) v.Earlier__c = ((v.Earlier__c == null ? '' : v.Earlier__c + '\n') + iso(v.Cast_At__c) + ' ' + v.Vote__c).left(4000);
        v.Vote__c = said;
        v.Cast_At__c = System.now();
    }

    /** Signs a written consent, or declines to. words: what stood above the signature, from the app itself and never the browser. When the last director signs, it takes effect. */
    public static void sign(Who w, Id id, Object yes, Object name, Object words) {
        need(!w.staff());
        if (!w.me.Voting__c) throw no(403, 'not_a_voter');
        if (!(yes instanceof Boolean)) throw no(400, 'bad_details');
        WCF_Board_Motion__c x = motionHeld(id);
        if (x.Way__c != WRITTEN || x.State__c != OPENED) throw no(409, 'vote_closed');
        WCF_Board_Vote__c v = voteRow(x.Id, w.me.Id);
        answer(v, (Boolean) yes ? SIGNED : DECLINED);
        v.By_Secretary__c = false;
        v.Signature__c = (Boolean) yes ? must(WCF_Fitness.text(name, 120)) : null;
        v.Agreed_Words__c = (Boolean) yes ? must(WCF_Fitness.text(words, 2000)) : null;
        put(v);
        if (everyoneSigned(x.Id)) finish(x);
    }
    /** Every voting director in office now, so one who joined since has to sign too. */
    static Boolean everyoneSigned(Id motion) {
        Set<Id> left = directors();
        if (left.isEmpty()) return false;
        for (WCF_Board_Vote__c v : [SELECT Seat__c FROM WCF_Board_Vote__c WHERE Motion__c = :motion AND Vote__c = :SIGNED]) left.remove(v.Seat__c);
        return left.isEmpty();
    }

    /** Closes a vote and works out the result, or ends a written consent that not everyone signed. */
    public static Id closeMotion(Who w, Id id) {
        need(w.runs());
        WCF_Board_Motion__c x = motionHeld(id);
        if (x.State__c != OPENED) throw no(409, 'vote_closed');
        if (x.Way__c == IN_MEETING) {
            WCF_Board_Meeting__c m = held(x.Meeting__c);
            Set<Id> there = presentNow(m.Id);
            if (there.size() < quorum(m, m.In_Office__c.intValue())) throw no(409, 'no_quorum');
            Set<Id> silent = there.clone();
            // Someone who voted and then left was in the room for this vote.
            for (WCF_Board_Vote__c v : [SELECT Seat__c FROM WCF_Board_Vote__c WHERE Motion__c = :id]) { silent.remove(v.Seat__c); there.add(v.Seat__c); }
            if (!silent.isEmpty()) throw no(409, 'votes_missing');
            x.Present__c = there.size();
        }
        finish(x);
        return id;
    }
    static void finish(WCF_Board_Motion__c x) {
        Map<String, Integer> n = new Map<String, Integer>{ 'For' => 0, 'Against' => 0, 'Abstain' => 0, 'Recused' => 0, SIGNED => 0, DECLINED => 0 };
        Set<Id> office = directors();
        for (WCF_Board_Vote__c v : [SELECT Vote__c, Seat__c FROM WCF_Board_Vote__c WHERE Motion__c = :x.Id]) if (x.Way__c == IN_MEETING || office.contains(v.Seat__c)) n.put(v.Vote__c, n.get(v.Vote__c) + 1);
        Boolean wrote = x.Way__c == WRITTEN;
        x.For__c = wrote ? n.get(SIGNED) : n.get('For');
        x.Against__c = wrote ? n.get(DECLINED) : n.get('Against');
        x.Abstained__c = n.get('Abstain');
        x.Recused__c = n.get('Recused');
        if (wrote) { x.In_Office__c = office.size(); x.Needed__c = office.size(); }
        // Florida Statutes 617.0824(3): a majority of the directors present, or more where the bylaws ask for it. An abstention or a recusal still counts as present.
        else x.Needed__c = x.Set_Needed__c == null ? majority(x.Present__c.intValue()) : x.Set_Needed__c;
        x.Result__c = x.Needed__c > 0 && x.For__c >= x.Needed__c ? CARRIED : NOT_CARRIED;
        x.State__c = CLOSED;
        x.Closed_At__c = System.now();
        put(x);
        if (x.Minutes_Of__c == null || x.Result__c != CARRIED) return;
        WCF_Board_Meeting__c m = held(x.Minutes_Of__c);
        if (m.Minutes_Status__c != M_BOARD || m.Minutes_Version__c != x.Minutes_Version__c) throw no(409, 'minutes_changed');
        m.Minutes_Status__c = M_APPROVED;
        m.Minutes_Approved_On__c = today();
        m.Minutes_Basis__c = (wrote ? 'Written consent ' : 'Motion ') + x.Name + ', carried';
        put(m);
    }
    /** Taken back before a result. The answers already given stay on it. */
    public static Id withdrawMotion(Who w, Id id) {
        need(w.runs());
        WCF_Board_Motion__c x = motionHeld(id);
        if (x.State__c != DRAFT && x.State__c != OPENED) throw no(409, 'vote_closed');
        x.State__c = WITHDRAWN;
        x.Closed_At__c = System.now();
        put(x);
        return id;
    }

    // =========================== minutes ===========================
    /** To the board to read (a new version each time), or back to a draft. */
    public static Id sendMinutes(Who w, Id id, Boolean out) {
        need(w.runs());
        WCF_Board_Meeting__c m = held(id);
        if (m.Status__c != ENDED) throw no(409, 'not_ended');
        unlocked(m);
        if (out == true) {
            m.Minutes_Status__c = M_BOARD;
            m.Minutes_Version__c = count(m.Minutes_Version__c) + 1;
            m.Minutes_Sent_On__c = System.now();
        } else m.Minutes_Status__c = M_DRAFT;
        put(m);
        return id;
    }
    /** What a board member says about the version they read. */
    public static void reply(Who w, Id id, Object version, Object answer, Object note) {
        need(!w.staff());
        WCF_Board_Meeting__c m = meetingRow(id, w);
        if (m.Minutes_Status__c != M_BOARD || version != count(m.Minutes_Version__c)) throw no(409, 'minutes_changed');
        String said = oneOf(answer, REPLIES), key = String.valueOf(id).left(15) + ':' + String.valueOf(w.me.Id).left(15) + ':' + count(m.Minutes_Version__c);
        List<WCF_Board_Minutes_Reply__c> had = [SELECT Id FROM WCF_Board_Minutes_Reply__c WHERE Key__c = :key FOR UPDATE];
        WCF_Board_Minutes_Reply__c r = had.isEmpty() ? new WCF_Board_Minutes_Reply__c(Meeting__c = id, Seat__c = w.me.Id, Version__c = m.Minutes_Version__c, Key__c = key) : had[0];
        r.Answer__c = said;
        r.Note__c = said == 'Correction' ? must(WCF_Fitness.text(note, 2000)) : null;
        r.Settled__c = false;
        put(r);
    }
    public static Id settle(Who w, Id replyId, Boolean settled) {
        need(w.runs());
        List<WCF_Board_Minutes_Reply__c> r = [SELECT Id, Meeting__c FROM WCF_Board_Minutes_Reply__c WHERE Id = :replyId];
        if (r.isEmpty()) throw no(404, 'not_found');
        r[0].Settled__c = settled == true;
        put(r[0]);
        return r[0].Meeting__c;
    }
    /** Approved somewhere else, such as a meeting before the app had this page. */
    public static Id approvedOutside(Who w, Id id, Object on_x, Object basis) {
        need(w.secretary);
        WCF_Board_Meeting__c m = held(id);
        if (m.Status__c != ENDED) throw no(409, 'not_ended');
        unlocked(m);
        Date d = WCF_Fitness.dayOf(on_x);
        if (d > today() || (m.Adjourned_At__c != null && d < eastern(m.Adjourned_At__c))) throw no(400, 'bad_date');
        m.Minutes_Status__c = M_APPROVED;
        m.Minutes_Approved_On__c = d;
        m.Minutes_Basis__c = must(WCF_Fitness.text(basis, 255));
        put(m);
        return id;
    }
    /** The signed minutes are in WCF's records. */
    public static Id file(Who w, Id id, Object url) {
        need(w.secretary);
        WCF_Board_Meeting__c m = held(id);
        if (m.Minutes_Status__c != M_APPROVED && m.Minutes_Status__c != M_FILED) throw no(409, 'minutes_not_approved');
        m.Minutes_Record__c = (String) must(link(url));
        m.Minutes_Status__c = M_FILED;
        put(m);
        return id;
    }
    /** The signed record of a written consent. */
    public static Id fileConsent(Who w, Id id, Object url) {
        need(w.secretary);
        WCF_Board_Motion__c x = motionHeld(id);
        if (x.Way__c != WRITTEN || x.State__c != CLOSED) throw no(409, 'bad_change');
        x.Record__c = (String) must(link(url));
        put(x);
        return id;
    }

    // =========================== review items: writing ===========================
    public static Id saveItem(Who w, Map<String, Object> b, String key) {
        need(w.runs());
        Id id = opt(b.get('id'), WCF_Board_Item__c.SObjectType);
        if (id != null) need(w.secretary);
        if (id == null && key != null) {
            List<WCF_Board_Item__c> had = [SELECT Id FROM WCF_Board_Item__c WHERE Save_Key__c = :key];
            if (!had.isEmpty()) return had[0].Id;
        }
        WCF_Board_Item__c i = id == null ? new WCF_Board_Item__c(Lane__c = 'Decision', Authority__c = 'Board', Save_Key__c = key) : new WCF_Board_Item__c(Id = id);
        if (b.containsKey('topic')) i.Topic__c = must(WCF_Fitness.text(b.get('topic'), 255));
        if (b.containsKey('lane')) i.Lane__c = oneOf(b.get('lane'), new Set<String>{ 'Decision', 'Discussion', 'Information' });
        if (b.containsKey('sponsor')) i.Sponsor__c = WCF_Fitness.text(b.get('sponsor'), 120);
        if (b.containsKey('neededBy')) i.Needed_By__c = b.get('neededBy') == null ? null : WCF_Fitness.dayOf(b.get('neededBy'));
        if (b.containsKey('requestedOutcome')) i.Requested_Outcome__c = WCF_Fitness.text(b.get('requestedOutcome'), 2000);
        if (b.containsKey('recommendation')) i.Recommendation__c = WCF_Fitness.text(b.get('recommendation'), 4000);
        if (b.containsKey('alternatives')) i.Alternatives__c = WCF_Fitness.text(b.get('alternatives'), 4000);
        if (b.containsKey('impact')) i.Impact__c = WCF_Fitness.text(b.get('impact'), 4000);
        if (b.containsKey('evidenceUrl')) i.Evidence_Url__c = link(b.get('evidenceUrl'));
        String words = WCF_Fitness.text(b.get('wording'), WORDING_MAX);
        // What the board is voting on, or has voted for, is the wording as it was then.
        if (id != null && words != null && !words.equals(wording(id)?.Resolution_Text__c)
            && [SELECT COUNT() FROM WCF_Board_Motion__c WHERE Item__c = :id AND (State__c = :OPENED OR (State__c = :CLOSED AND Result__c = :CARRIED))] > 0) throw no(409, 'wording_voted');
        Boolean was = WCF_Board.internal;
        WCF_Board.internal = id == null;   // the Chair may add one too; changing one stays with the Secretary
        WCF_Board.ownSecretary = id != null && !w.staff();
        try {
            if (id == null) insert i; else update i;
            WCF_Board_Revision__c now = id == null ? null : wording(id);
            if (words != null && (now == null || !words.equals(now.Resolution_Text__c)))
                insert new WCF_Board_Revision__c(Item__c = i.Id, Resolution_Text__c = words, What_Changed__c = now == null ? null : 'Changed on the item\'s page');
        } finally { WCF_Board.internal = was; WCF_Board.ownSecretary = false; }
        return i.Id;
    }
    /** On a meeting's agenda, or off it. */
    public static Id putOnAgenda(Who w, Id item, Object meetingId) {
        need(w.runs());
        WCF_Board_Item__c i = itemRow(item, w);
        Id to = opt(meetingId, WCF_Board_Meeting__c.SObjectType);
        if (WCF_Board.FORMAL.contains(i.Disposition__c)) throw no(409, 'item_decided');
        if (to != null) {
            String s = meetingRow(to, w).Status__c;
            if (s == ENDED || s == CANCELLED) throw no(409, 'not_in_session');
        }
        for (WCF_Board_Motion__c x : i.WCF_Board_Motions__r) if (x.State__c == OPENED) throw no(409, 'vote_open');
        update new WCF_Board_Item__c(Id = item, Meeting__c = to);
        return item;
    }
    /** Asks board members to look at an item, each once. A review is never a vote. */
    public static Id assign(Who w, Id item, Object seatIds, Object dueOn) {
        need(w.runs());
        itemRow(item, w);
        if (!(seatIds instanceof List<Object>) || ((List<Object>) seatIds).isEmpty() || ((List<Object>) seatIds).size() > 50) throw no(400, 'bad_details');
        Date due = dueOn == null ? null : WCF_Fitness.dayOf(dueOn);
        Map<String, WCF_Board_Task__c> want = new Map<String, WCF_Board_Task__c>();
        for (Object o : (List<Object>) seatIds) {
            Id seat = given(o, WCF_Board_Seat__c.SObjectType);
            String key = String.valueOf(item).left(15) + ':' + String.valueOf(seat).left(15);
            want.put(key, new WCF_Board_Task__c(Kind__c = 'Review', Item__c = item, Seat__c = seat, Due_On__c = due, Key__c = key));
        }
        Set<Id> seats = new Set<Id>();
        for (WCF_Board_Task__c t : want.values()) seats.add(t.Seat__c);
        if ([SELECT COUNT() FROM WCF_Board_Seat__c WHERE Id IN :seats AND Active__c = true] != seats.size()) throw no(404, 'not_found');
        // Someone already asked keeps what they answered, and gets the new day.
        for (WCF_Board_Task__c t : [SELECT Id, Key__c, Done_On__c FROM WCF_Board_Task__c WHERE Key__c IN :want.keySet()]) {
            if (t.Done_On__c != null) want.remove(t.Key__c); else want.put(t.Key__c, new WCF_Board_Task__c(Id = t.Id, Due_On__c = due));
        }
        writing = true;
        try { upsert want.values(); } finally { writing = false; }
        return item;
    }
    /** An action item from a meeting: what, who and by when. */
    public static Id saveTask(Who w, Map<String, Object> b, String key) {
        need(w.runs());
        Id id = opt(b.get('id'), WCF_Board_Task__c.SObjectType);
        WCF_Board_Task__c t;
        if (id == null) {
            List<WCF_Board_Task__c> had = key == null ? new List<WCF_Board_Task__c>() : [SELECT Id FROM WCF_Board_Task__c WHERE Save_Key__c = :key];
            if (!had.isEmpty()) return had[0].Id;
            t = new WCF_Board_Task__c(Kind__c = 'Action', Meeting__c = given(b.get('meetingId'), WCF_Board_Meeting__c.SObjectType), Save_Key__c = key);
        } else {
            List<WCF_Board_Task__c> is = [SELECT Id, Meeting__c, Kind__c, Done_On__c FROM WCF_Board_Task__c WHERE Id = :id FOR UPDATE];
            if (is.isEmpty() || is[0].Kind__c != 'Action') throw no(404, 'not_found');
            t = is[0];
            if (t.Done_On__c != null) throw no(409, 'done_already');
        }
        if (held(t.Meeting__c).Status__c == CANCELLED) throw no(409, 'meeting_cancelled');
        t.What__c = must(WCF_Fitness.text(b.get('what'), 255));
        t.Seat__c = b.get('seatId') == null ? null : onBoard(b.get('seatId'));
        t.Person__c = t.Seat__c != null ? null : must(WCF_Fitness.text(b.get('person'), 80));
        t.Due_On__c = b.get('dueOn') == null ? null : WCF_Fitness.dayOf(b.get('dueOn'));
        put(t);
        return t.Id;
    }
    /** Done, with what they found or did. A board member does their own; whoever runs the board can do it for someone, or open it again. */
    public static Id taskDone(Who w, Id id, Object done, Object answer) {
        List<WCF_Board_Task__c> is = [SELECT Id, Seat__c, Kind__c, Done_On__c, Answer__c FROM WCF_Board_Task__c WHERE Id = :id FOR UPDATE];
        if (is.isEmpty() || (!w.sees() && is[0].Seat__c != w.me.Id)) throw no(404, 'not_found');
        need(w.staff() ? w.runs() : true);
        if (!(done instanceof Boolean)) throw no(400, 'bad_details');
        WCF_Board_Task__c t = is[0];
        t.Done_On__c = (Boolean) done ? (t.Done_On__c == null ? today() : t.Done_On__c) : null;
        if ((Boolean) done) t.Answer__c = WCF_Fitness.text(answer, SAID_MAX);
        put(t);
        return id;
    }
    /** An assignment made by mistake. One with an answer stays. */
    public static void dropTask(Who w, Id id) {
        need(w.runs());
        List<WCF_Board_Task__c> is = [SELECT Id, Done_On__c, Answer__c FROM WCF_Board_Task__c WHERE Id = :id FOR UPDATE];
        if (is.isEmpty()) return;
        if (is[0].Done_On__c != null || is[0].Answer__c != null) throw no(409, 'done_already');
        writing = true;
        try { delete is; } finally { writing = false; }
    }
    /**
     * The board's answer on the item itself, once the signed record is filed: the same outcome the Secretary records after a review, so it
     * shows under formal actions, closes the staff request behind it, and can adopt a governance document.
     */
    public static Id outcome(Who w, Id motionId, Object ownerId, Object dueOn) {
        need(w.secretary);
        List<WCF_Board_Motion__c> xs = [SELECT Id, Name, Way__c, State__c, Result__c, Item__c, Item_Revision__c, Closed_At__c, For__c, Against__c, Abstained__c, Recused__c, Present__c, In_Office__c, Record__c, Meeting__r.Name, Meeting__r.Title__c, Meeting__r.Minutes_Status__c,
            Meeting__r.Minutes_Record__c, Item__r.Cycle__r.Status__c, Item__r.Cycle__r.Kind__c FROM WCF_Board_Motion__c WHERE Id = :motionId];
        if (xs.isEmpty() || xs[0].Item__c == null) throw no(404, 'not_found');
        WCF_Board_Motion__c x = xs[0];
        if (x.State__c != CLOSED) throw no(409, 'vote_not_closed');
        Boolean wrote = x.Way__c == WRITTEN;
        if (wrote ? (x.Result__c != CARRIED || x.Record__c == null) : x.Meeting__r.Minutes_Status__c != M_FILED) throw no(409, 'record_not_filed');
        Boolean yes = x.Result__c == CARRIED;
        WCF_Board_Item__c i = new WCF_Board_Item__c(Id = x.Item__c, Disposition__c = yes ? 'Approved' : 'Not approved', Disposition_Revision__c = x.Item_Revision__c, Verified_By_Name__c = (w.staff() ? UserInfo.getName() : w.me.Name).left(120), Verified_On__c = today(),
            Action_Path__c = wrote ? 'Verified written action' : 'Formal meeting', Formal_Record_Url__c = wrote ? x.Record__c : x.Meeting__r.Minutes_Record__c, Effective_At__c = x.Closed_At__c);
        String counted = wrote ? 'signed by all ' + x.In_Office__c.intValue() + ' voting directors in office' : x.For__c.intValue() + ' for, ' + x.Against__c.intValue() + ' against, ' + x.Abstained__c.intValue() + ' abstained, ' + x.Recused__c.intValue() + ' recused, ' + x.Present__c.intValue() + ' present';
        i.Verification_Basis__c = (x.Name + ': ' + counted).left(255);
        if (!wrote) i.Meeting_Summary__c = (x.Meeting__r.Title__c + ' (' + x.Meeting__r.Name + '), motion ' + x.Name + ': ' + counted + '. ' + x.Result__c + '.').left(255);
        if (yes) {
            i.Owner_If_Approved__c = given(ownerId, User.SObjectType);
            i.Due_On__c = WCF_Fitness.dayOf(dueOn);
        }
        WCF_Board.fromMeeting = true;
        WCF_Board.ownSecretary = !w.staff();
        try { update i; } finally { WCF_Board.fromMeeting = false; WCF_Board.ownSecretary = false; }
        return x.Item__c;
    }
    /** Who at WCF can be given something the board approved, for a Secretary on their own pages: names only, and for nobody else on the board. */
    public static List<Object> owners(Who w) {
        need(w.secretary);
        List<Object> out = new List<Object>();
        for (User u : WCF_AppStaff.users()) out.add(new Map<String, Object>{ 'id' => u.Id, 'name' => u.Name });
        return out;
    }

    // =========================== board members' own accounts ===========================
    /** Whose person record a seat is, and whether the board pages are open in that person's own account. It sends nothing. Staff only, also when the Secretary has pages of their own. */
    public static void seatAccount(Who w, Object seatId, Object contactId, Object open) {
        need(w.staff() && w.secretary);
        if (!(open instanceof Boolean)) throw no(400, 'bad_details');
        Id seat = given(seatId, WCF_Board_Seat__c.SObjectType), person = opt(contactId, Contact.SObjectType);
        List<WCF_Board_Seat__c> is = [SELECT Id, Active__c, Verified_On__c FROM WCF_Board_Seat__c WHERE Id = :seat FOR UPDATE];
        if (is.isEmpty()) throw no(404, 'not_found');
        if (person != null) {
            if ([SELECT COUNT() FROM Contact WHERE Id = :person] == 0) throw no(404, 'not_found');
            if ([SELECT COUNT() FROM WCF_Board_Seat__c WHERE Contact__c = :person AND Active__c = true AND Id != :seat] > 0) throw no(409, 'person_has_seat');
        }
        if ((Boolean) open) {
            if (person == null) throw no(400, 'person_required');
            if (!is[0].Active__c || is[0].Verified_On__c == null) throw no(409, 'seat_not_verified');
        }
        update new WCF_Board_Seat__c(Id = seat, Contact__c = person, App_Open__c = (Boolean) open);
    }

    // =========================== what waits ===========================
    /** What a board member still has to do, for their To do list and the top of their Board page. */
    public static List<Object> mine(Who w) {
        need(!w.staff());
        List<Object> out = new List<Object>();
        Id seat = w.me.Id;
        Set<Id> said = new Set<Id>(), signed = new Set<Id>();
        Set<String> read = new Set<String>();
        for (WCF_Board_Attendance__c a : [SELECT Meeting__c FROM WCF_Board_Attendance__c WHERE Seat__c = :seat AND Plan__c != null]) said.add(a.Meeting__c);
        for (WCF_Board_Minutes_Reply__c r : [SELECT Meeting__c, Version__c FROM WCF_Board_Minutes_Reply__c WHERE Seat__c = :seat]) read.add(r.Meeting__c + ':' + count(r.Version__c));
        for (WCF_Board_Meeting__c m : [SELECT Id, Title__c, Status__c, Starts_At__c, Minutes_Status__c, Minutes_Version__c FROM WCF_Board_Meeting__c WHERE Status__c IN (:PLANNED, :SESSION) OR Minutes_Status__c = :M_BOARD ORDER BY Starts_At__c LIMIT 50]) {
            if (m.Status__c == SESSION) out.add(todo('now', m.Id, m.Title__c, null));
            else if (m.Status__c == PLANNED && m.Starts_At__c > System.now() && !said.contains(m.Id)) out.add(todo('plan', m.Id, m.Title__c, eastern(m.Starts_At__c)));
            else if (m.Status__c == ENDED && m.Minutes_Status__c == M_BOARD && !read.contains(m.Id + ':' + count(m.Minutes_Version__c))) out.add(todo('minutes', m.Id, m.Title__c, null));
        }
        if (w.me.Voting__c) {
            for (WCF_Board_Vote__c v : [SELECT Motion__c FROM WCF_Board_Vote__c WHERE Seat__c = :seat AND Motion__r.Way__c = :WRITTEN AND Motion__r.State__c = :OPENED]) signed.add(v.Motion__c);
            for (WCF_Board_Motion__c x : [SELECT Id, Name, Due_On__c FROM WCF_Board_Motion__c WHERE Way__c = :WRITTEN AND State__c = :OPENED AND Id NOT IN :signed ORDER BY Due_On__c NULLS LAST LIMIT 50]) out.add(todo('sign', x.Id, x.Name, x.Due_On__c));
        }
        for (WCF_Board_Task__c t : [SELECT Id, Kind__c, Item__c, Item__r.Topic__c, Meeting__c, What__c, Due_On__c FROM WCF_Board_Task__c WHERE Seat__c = :seat AND Done_On__c = null ORDER BY Due_On__c NULLS LAST LIMIT 50])
            out.add(t.Kind__c == 'Review' ? todo('review', t.Item__c, t.Item__r.Topic__c, t.Due_On__c) : todo('action', t.Meeting__c, t.What__c, t.Due_On__c));
        // And what a meeting that is over still needs from whoever runs the board.
        if (w.runs()) for (Object o : afterMeetings()) {
            Map<String, Object> one = (Map<String, Object>) o;
            String what = (String) one.get('what');
            if (w.secretary || !SECRETARYS.contains(what)) out.add(todo(KIND_OF.get(what), (Id) one.get('id'), (String) one.get('title'), null));
        }
        return out;
    }
    static Map<String, Object> todo(String kind, Id id, String title, Date due) { return new Map<String, Object>{ 'kind' => kind, 'id' => id, 'title' => title, 'due' => day(due) }; }

    /** For Everything waiting (WCF_AppTodo), for the Secretary and the Chair: Zoom that someone asked for, and what a meeting that ended still needs. Names of meetings and counts only, never a motion's words. */
    public static List<Object> staffWaiting() {
        if (!WCF_Board.secretary() && !WCF_Board.chair()) return null;
        List<Object> out = new List<Object>();
        for (WCF_Board_Meeting__c m : [SELECT Id, Title__c, Zoom_Asked__c FROM WCF_Board_Meeting__c WHERE Zoom_Asked__c != null AND Status__c IN (:PLANNING, :PLANNED) ORDER BY Starts_At__c LIMIT 50])
            out.add(new Map<String, Object>{ 'id' => m.Id, 'title' => m.Title__c, 'what' => 'zoom', 'n' => null, 'since' => day(eastern(m.Zoom_Asked__c)) });
        out.addAll(afterMeetings());
        return out;
    }
    /** Filing, and what the board decided on each item, are the Secretary's. */
    static final Set<String> SECRETARYS = new Set<String>{ 'file', 'outcomes' };
    static final Map<String, String> KIND_OF = new Map<String, String>{ 'minutes' => 'write', 'corrections' => 'correct', 'file' => 'file', 'outcomes' => 'record' };
    static List<Object> afterMeetings() {
        List<Object> out = new List<Object>();
        for (WCF_Board_Meeting__c m : [SELECT Id, Title__c, Status__c, Starts_At__c, Adjourned_At__c, Minutes_Status__c, Minutes_Approved_On__c, (SELECT Id FROM Minutes_Replies__r WHERE Answer__c = 'Correction' AND Settled__c = false),
                (SELECT Id FROM Motions__r WHERE State__c = 'Closed' AND Item__c != null AND Item__r.Disposition__c = null) FROM WCF_Board_Meeting__c WHERE Status__c = :ENDED ORDER BY Starts_At__c DESC LIMIT 50]) {
            String what = m.Minutes_Status__c == M_DRAFT ? 'minutes' : !m.Minutes_Replies__r.isEmpty() && m.Minutes_Status__c == M_BOARD ? 'corrections' : m.Minutes_Status__c == M_APPROVED ? 'file' : m.Minutes_Status__c == M_FILED && !m.Motions__r.isEmpty() ? 'outcomes' : null;
            if (what == null) continue;
            out.add(new Map<String, Object>{ 'id' => m.Id, 'title' => m.Title__c, 'what' => what, 'n' => what == 'corrections' ? m.Minutes_Replies__r.size() : what == 'outcomes' ? m.Motions__r.size() : null,
                'since' => day(what == 'file' ? m.Minutes_Approved_On__c : eastern(m.Adjourned_At__c)) });
        }
        return out;
    }

    // =========================== plumbing ===========================
    /** From the triggers: these records are written by this class alone, and kept. */
    public static void guard(List<SObject> rows, Boolean deleting) {
        if (writing || (deleting && WCF_Approvals.inSandbox())) return;
        for (SObject r : rows) r.addError(deleting ? 'records_are_kept' : 'app_only');
    }
    static void put(SObject r) {
        Boolean was = writing;
        writing = true;
        try { if (r.Id == null) insert r; else update r; } finally { writing = was; }
    }
    /** What went wrong, as the app is told it: a rule of the board's own triggers (WCF_Board) that said no answers with its code, like the rules here. */
    public static Exception plain(Exception e) {
        if (!(e instanceof System.DmlException) || e.getNumDml() == 0) return e;
        if (e.getDmlType(0) == StatusCode.DUPLICATE_VALUE) return no(409, 'changed');   // two presses at the same moment
        String said = e.getDmlMessage(0);
        return e.getDmlType(0) == StatusCode.FIELD_CUSTOM_VALIDATION_EXCEPTION && said != null && Pattern.matches('[a-z_]{3,40}', said) ? no(409, said) : e;
    }
    /** The meeting, held while it is changed. */
    static WCF_Board_Meeting__c held(Id id) {
        List<WCF_Board_Meeting__c> ms = Database.query(MEETING_FIELDS + 'WHERE Id = :id FOR UPDATE');
        if (ms.isEmpty()) throw no(404, 'not_found');
        return ms[0];
    }
    /** The motion, held, so a vote and its closing can't cross. */
    static WCF_Board_Motion__c motionHeld(Id id) {
        List<WCF_Board_Motion__c> xs = [SELECT Id, Name, Way__c, Meeting__c, Item__c, Item_Revision__c, Minutes_Of__c, Minutes_Version__c, Wording__c, Moved_By__c, Seconded_By__c, State__c, Set_Needed__c, Needed_Why__c, Due_On__c, In_Office__c, Present__c, Needed__c
            FROM WCF_Board_Motion__c WHERE Id = :id FOR UPDATE];
        if (xs.isEmpty()) throw no(404, 'not_found');
        return xs[0];
    }
    public static Id given(Object raw, SObjectType type) {
        Id i = WCF_Fitness.idOf(raw, type);
        if (i == null) throw no(400, 'bad_id');
        return i;
    }
    public static Id opt(Object raw, SObjectType type) { return raw == null ? null : given(raw, type); }
    /** How many messages were asked for: 60 unless it says. */
    public static Integer howMany(String raw) { return raw == null ? 60 : raw.isNumeric() && raw.length() < 4 ? Integer.valueOf(raw) : 0; }
    static String must(Object v) {
        if (v == null || String.isBlank(String.valueOf(v))) throw no(400, 'bad_details');
        return String.valueOf(v);
    }
    static String oneOf(Object raw, Set<String> of_x) {
        if (!(raw instanceof String) || !of_x.contains((String) raw)) throw no(400, 'bad_details');
        return (String) raw;
    }
    static String link(Object raw) {
        String s = WCF_Fitness.text(raw, 255);
        if (s != null && !Pattern.matches('https://[^\\s"<>]+', s)) throw no(400, 'bad_link');
        return s;
    }
    public static Datetime timeOf(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof String) || !Pattern.matches('20\\d{2}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{3})?Z', (String) raw)) throw no(400, 'bad_details');
        try { return (Datetime) JSON.deserialize('"' + (String) raw + '"', Datetime.class); } catch (Exception e) { throw no(400, 'bad_details'); }
    }
    static Date today() { return WCF_Fitness.today(); }
    /** The day it is in Florida at that moment: an evening meeting is already the next day in Salesforce's own time. */
    static Date eastern(Datetime t) { return t == null ? null : Date.valueOf(t.format('yyyy-MM-dd', 'America/New_York')); }
    static Integer count(Decimal d) { return d == null ? 0 : d.intValue(); }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String iso(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    static String stamp(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
}
