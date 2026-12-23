/** WCF_SampleStaff: made-up staff work (time, approvals, form errors, community posts). Steps are called by WCF_SampleData. Sandbox only. */
public without sharing class WCF_SampleStaff {
    static final String BASIS = 'Sample data';

    /** Time for the signed-in user and one more person (their User Id is passed in, never written here). */
    public static void hours(Id other) {
        if ([SELECT COUNT() FROM WCF_Time_Entry__c WHERE Note__c = :BASIS] > 0) return;
        List<String> what = WCF_SampleKit.values(WCF_Time_Entry__c.Activity__c), programs = WCF_SampleKit.values(WCF_Time_Entry__c.Program__c);
        List<WCF_Time_Entry__c> out = new List<WCF_Time_Entry__c>();
        List<WCF_Staff_Cost_Rate__c> rates = new List<WCF_Staff_Cost_Rate__c>();
        for (Id who : new List<Id>{ UserInfo.getUserId(), other }) {
            if (who == null) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('hours' + (who == other));
            for (Integer ago = 1; ago <= 84; ago++) {
                Date d = WCF_SampleKit.TODAY.addDays(-ago);
                Integer day = Math.mod(Date.newInstance(1900, 1, 1).daysBetween(d), 7);
                if (day > 4 || r.chance(0.12)) continue;
                for (Integer n = 0; n < r.between(1, 3); n++) out.add(new WCF_Time_Entry__c(OwnerId = who, Worked_On__c = d, Minutes__c = r.between(2, 14) * 15, Activity__c = r.pick(what), Program__c = r.pick(programs), Source__c = 'Entered', Note__c = BASIS));
            }
            if ([SELECT COUNT() FROM WCF_Staff_Cost_Rate__c WHERE Staff_User__c = :who] == 0)
                rates.add(new WCF_Staff_Cost_Rate__c(Staff_User__c = who, Hourly_Cost__c = who == other ? 38.43 : 41.17, Effective_From__c = WCF_SampleKit.TODAY.addDays(-365)));
        }
        WCF_SampleKit.ins(out);
        WCF_SampleKit.ins(rates);
    }

    public static void formErrors() {
        if ([SELECT COUNT() FROM WCF_Form_Error__c WHERE Response_Id__c LIKE 'SAMPLE-%'] > 0) return;
        List<WCF_Form_Error__c> out = new List<WCF_Form_Error__c>();
        for (Integer i = 0; i < 6; i++) out.add(new WCF_Form_Error__c(Form__c = Math.mod(i, 2) == 0 ? 'Sample interest form' : 'Sample volunteer form', Response_Id__c = 'SAMPLE-' + i, Source__c = WCF_FormErrors.SRC_FA, From__c = 'sample@sample.invalid',
            // More than a day old, so the hourly watch sends no notice about them.
            Received_On__c = System.now().addDays(-2 - i * 4), Status__c = i < 2 ? 'Open' : 'Resolved', Subject__c = 'Made-up form error', Error__c = 'Made-up error for sample data: a required field was missing.'));
        WCF_SampleKit.ins(out);
    }

    /** Who decides what: any admin, except a personal-data export, which waits until somebody is named. Requests are made in the app or by requests(). */
    public static void deciders() {
        if ([SELECT COUNT() FROM WCF_Decision_Authority__c WHERE Active__c = true] > 0) return;
        List<WCF_Decision_Authority__c> out = new List<WCF_Decision_Authority__c>();
        for (String t : WCF_SampleKit.values(WCF_Decision_Authority__c.Request_Type__c))
            out.add(new WCF_Decision_Authority__c(Request_Type__c = t, Any_Admin__c = t != 'Personal-data export', Active__c = true, Status__c = 'Recommended', Basis__c = BASIS, Second_Review__c = 'Never', Max_Amount__c = t == 'K9 operating cost' ? 1500 : null, Expires_After_Days__c = 30));
        WCF_SampleKit.ins(out);
    }

    /** Requests made by the signed-in user; another admin decides on them. */
    public static void requests() {
        if ([SELECT COUNT() FROM WCF_Approval_Request__c WHERE Title__c LIKE 'Sample:%'] > 0) return;
        WCF_SampleKit.ins(new List<WCF_Approval_Request__c>{
            new WCF_Approval_Request__c(Request_Type__c = 'K9 operating cost', Title__c = 'Sample: crate and bedding for two puppies', Reason__c = 'Made-up request for sample data.', Amount__c = 420),
            new WCF_Approval_Request__c(Request_Type__c = 'System change', Title__c = 'Sample: change the class reminder time', Reason__c = 'Made-up request for sample data.', Before__c = 'The reminder goes out at 5 PM.', After__c = 'The reminder goes out at 3 PM.', Recovery_Path__c = 'Set the time back to 5 PM'),
            new WCF_Approval_Request__c(Request_Type__c = 'Personal-data export', Title__c = 'Sample: mailing list for binders', Reason__c = 'Made-up request for sample data.', Purpose__c = 'Print address labels', Scope__c = 'Names and addresses, 7 people', Audience__c = 'Staff only', Delivery__c = 'Printed, then shredded', Touches__c = 7)
        });
    }

    // =========================== board review ===========================

    /** Made-up seats carry "(sample)" in their name and made-up packets end in SM01, SM02, SM03. */
    static final List<String> SEATS = new List<String>{ 'Chair', 'Treasurer', 'Secretary', 'None', 'None' };

    static Map<String, Object> post(String op, Map<String, Object> body) {
        RestContext.request = new RestRequest();
        RestContext.request.requestURI = '/services/apexrest/wcfboard/v1/' + op;
        RestContext.request.httpMethod = 'POST';
        RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.response = new RestResponse();
        WCF_AppBoard.doPost();
        Map<String, Object> m = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        if (m.get('error') != null) throw new WCF_SampleKit.SampleException(op + ': ' + m.get('error'));
        return m;
    }

    static WCF_Board_Item__c item(String topic, String lane, String section, String outcome) {
        return new WCF_Board_Item__c(Topic__c = topic, Lane__c = lane, Section__c = section, Authority__c = 'Board', Sponsor__c = 'Sample sponsor', Requested_Outcome__c = outcome,
            Impact__c = lane == 'Decision' ? 'Made-up impact: no change to this year\'s budget.' : null, Recommendation__c = lane == 'Decision' ? 'Made-up recommendation for sample data.' : null);
    }

    /** One review packet. days: opens, questions due, answers due, closes, counted from today. Wording is added to consent and decision items. */
    static WCF_Board_Cycle__c packet(String name, List<Integer> days, List<WCF_Board_Item__c> items) {
        WCF_Board_Cycle__c c = new WCF_Board_Cycle__c(Name = name, Kind__c = 'Board', Chair_Summary__c = 'A made-up packet, so the page has something to show.', Responder__c = UserInfo.getUserId(),
            Opens_At__c = System.now().addDays(days[0]), Questions_Due__c = System.now().addDays(days[1]), Answers_Due__c = System.now().addDays(days[2]), Closes_At__c = System.now().addDays(days[3]));
        insert c;
        Integer n = 1;
        for (WCF_Board_Item__c i : items) { i.Cycle__c = c.Id; i.Order__c = n++; }
        insert items;
        List<WCF_Board_Revision__c> words = new List<WCF_Board_Revision__c>();
        for (WCF_Board_Item__c i : items) if (i.Lane__c == 'Decision' || i.Lane__c == 'Proposed consent') words.add(new WCF_Board_Revision__c(Item__c = i.Id, Resolution_Text__c = 'RESOLVED (made-up wording for sample data): ' + i.Requested_Outcome__c));
        insert words;
        return c;
    }

    static void issue(Id cid) {
        update new WCF_Board_Cycle__c(Id = cid, Dates_Confirmed_On__c = System.now(), Check_Version__c = true, Check_Title__c = true, Check_Permissions__c = true, Check_Links__c = true, Check_Legible__c = true);
        update new WCF_Board_Cycle__c(Id = cid, Chair_Release_OK__c = true);
        Blob pdf = Blob.toPdf('Sample board packet. Everything in it is made up.');
        Map<String, Object> revs = new Map<String, Object>();
        for (WCF_Board_Item__c i : [SELECT Id, Current_Revision__c FROM WCF_Board_Item__c WHERE Cycle__c = :cid]) revs.put(i.Id, i.Current_Revision__c.intValue());
        post('issue', new Map<String, Object>{ 'id' => cid, 'pdf' => EncodingUtil.base64Encode(pdf), 'fingerprint' => EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', pdf)), 'revisions' => revs });
    }

    static List<WCF_Board_Seat__c> seats() { return [SELECT Id FROM WCF_Board_Seat__c WHERE Name LIKE '%(sample)' ORDER BY Name]; }

    /** Part 1: the roster and a finished review. Part 2: a review open now, with notes. Part 3: a draft and the document register. Needs the Secretary, Chair and responder roles. */
    public static void board(Integer part) {
        String year = String.valueOf(WCF_SampleKit.TODAY.year());
        if (part == 1) {
            if (!seats().isEmpty()) return;
            List<WCF_Board_Seat__c> ss = new List<WCF_Board_Seat__c>();
            for (Integer i = 0; i < SEATS.size(); i++) {
                Contact c = WCF_SampleKit.person('x', 520 + i * 3, 0);
                ss.add(new WCF_Board_Seat__c(Name = c.FirstName + ' ' + c.LastName + ' (sample)', Seat_Type__c = i == 4 ? 'Non-voting trustee' : 'Director', Office__c = SEATS[i], Active__c = true,
                    Term_Start__c = WCF_SampleKit.TODAY.addDays(-300 - i * 40), Term_End__c = WCF_SampleKit.TODAY.addDays(430 - i * 40), Verified_Basis__c = 'Made-up roster for sample data', Committees__c = i == 1 ? 'Finance' : null));
            }
            insert ss;
            List<WCF_Board_Item__c> items = new List<WCF_Board_Item__c>{
                item('Sample: minutes of the last meeting', 'Proposed consent', 'Proposed consent', 'The minutes are approved as presented.'),
                item('Sample: open a second training day', 'Decision', 'New business', 'A second weekly training day is opened.'),
                item('Sample: change the logo', 'Decision', 'New business', 'The logo is changed.'),
                item('Sample: buy a second van', 'Decision', 'Old business', 'A second van is bought.'),
                item('Sample: program report', 'Information', 'Reports', 'For information.')
            };
            WCF_Board_Cycle__c c = packet(year + '-Q4-SM01', new List<Integer>{ -9, -6, -5, 1 }, items);
            issue(c.Id);
            post('close', new Map<String, Object>{ 'id' => c.Id });
            List<String> ends = new List<String>{ 'Approved', 'Approved', 'Not approved', 'Deferred', 'Information only' };
            for (Integer i = 0; i < items.size(); i++) {
                Map<String, Object> b = new Map<String, Object>{ 'itemId' => items[i].Id, 'disposition' => ends[i] };
                if (i < 3) b.putAll(new Map<String, Object>{ 'actionPath' => 'Formal meeting', 'verifiedBy' => 'Sample Secretary', 'verifiedOn' => String.valueOf(Date.today()), 'basis' => 'Made-up minutes',
                    'recordUrl' => 'https://example.org/sample/minutes', 'meetingSummary' => 'Made-up meeting summary.', 'revision' => 1 });
                if (i < 2) b.putAll(new Map<String, Object>{ 'ownerId' => UserInfo.getUserId(), 'dueOn' => String.valueOf(Date.today().addDays(i == 0 ? 10 : 45)) });
                if (i == 3) b.put('carryForwardOn', String.valueOf(Date.today().addDays(60)));
                post('closeout', b);
            }
        } else if (part == 2) {
            String name = year + '-Q4-SM02';
            if ([SELECT COUNT() FROM WCF_Board_Cycle__c WHERE Name = :name] > 0) return;
            List<WCF_Board_Item__c> items = new List<WCF_Board_Item__c>{
                item('Sample: minutes of the committee', 'Proposed consent', 'Proposed consent', 'The committee minutes are accepted.'),
                item('Sample: adopt a travel policy', 'Decision', 'New business', 'The travel policy is adopted.'),
                item('Sample: renew the training space', 'Decision', 'Old business', 'The lease on the training space is renewed for one year.'),
                item('Sample: ideas for the spring event', 'Discussion', 'New business', 'Share ideas.'),
                item('Sample: numbers for the quarter', 'Information', 'Reports', 'For information.')
            };
            WCF_Board_Cycle__c c = packet(name, new List<Integer>{ -2, 4, 6, 9 }, items);
            issue(c.Id);
            List<WCF_Board_Seat__c> ss = seats();
            insert new List<WCF_Board_Note__c>{
                new WCF_Board_Note__c(Item__c = items[1].Id, Seat__c = ss[1].Id, Type__c = 'Question', Body__c = 'Made-up question: does this cover volunteers too?'),
                new WCF_Board_Note__c(Item__c = items[1].Id, Seat__c = ss[3].Id, Type__c = 'Proposed amendment', Body__c = 'Made-up amendment: add a daily limit for meals.'),
                new WCF_Board_Note__c(Item__c = items[2].Id, Seat__c = ss[2].Id, Type__c = 'Clarification', Body__c = 'Made-up clarification: the current lease ends in the spring.')
            };
            insert new WCF_Board_Disclosure__c(Item__c = items[2].Id, Seat__c = ss[0].Id);
            post('answer', new Map<String, Object>{ 'itemId' => items[1].Id, 'text' => 'Made-up answer: yes, volunteers are covered.' });
        } else {
            String name = String.valueOf(WCF_SampleKit.TODAY.addDays(40).year()) + '-Q1-SM03';
            if ([SELECT COUNT() FROM WCF_Board_Cycle__c WHERE Name = :name] > 0) return;
            packet(name, new List<Integer>{ 20, 26, 28, 32 }, new List<WCF_Board_Item__c>{
                item('Sample: approve the yearly calendar', 'Proposed consent', 'Proposed consent', 'The yearly calendar is approved.'),
                item('Sample: name a volunteer lead', 'Decision', 'New business', 'A volunteer lead is named.')
            });
            WCF_Board_Item__c adopted = [SELECT Id FROM WCF_Board_Item__c WHERE Topic__c = 'Sample: open a second training day' LIMIT 1];
            List<WCF_Governance_Doc__c> docs = new List<WCF_Governance_Doc__c>{
                new WCF_Governance_Doc__c(Code__c = 'D91', Name = 'Sample: yearly service agreement', Kind__c = 'Director form', Applies_To__c = 'All seats', Status__c = 'Approved'),
                new WCF_Governance_Doc__c(Code__c = 'D92', Name = 'Sample: conflict statement', Kind__c = 'Director form', Applies_To__c = 'Voting directors', Status__c = 'Counsel'),
                new WCF_Governance_Doc__c(Code__c = 'S91', Name = 'Sample: event pledge', Kind__c = 'Supplementary form', Applies_To__c = 'Event fundraising', Status__c = 'Draft'),
                new WCF_Governance_Doc__c(Code__c = 'P-901', Name = 'Sample: travel policy', Kind__c = 'Policy', Applies_To__c = 'Not signed by seats', Status__c = 'Verify')
            };
            for (WCF_Governance_Doc__c d : docs) { d.Area__c = 'Governance'; d.Frequency__c = 'Yearly'; d.Revision__c = '1'; d.Owner_Role__c = 'Secretary'; d.Next_Review_On__c = WCF_SampleKit.TODAY.addDays(90); }
            docs[0].Adopted_By_Item__c = adopted.Id;
            docs[0].Adopted_On__c = WCF_SampleKit.TODAY;
            docs[0].Effective_On__c = WCF_SampleKit.TODAY;
            insert docs;
            List<Id> ids = new List<Id>(new Map<Id, WCF_Board_Seat__c>(seats()).keySet());
            post('doc-issue', new Map<String, Object>{ 'docId' => docs[0].Id, 'seatIds' => ids });
            List<WCF_Governance_Execution__c> xs = [SELECT Id FROM WCF_Governance_Execution__c WHERE Document__c = :docs[0].Id ORDER BY Id];
            for (Integer i = 0; i < 2; i++) post('execution', new Map<String, Object>{ 'id' => xs[i].Id, 'receivedOn' => String.valueOf(Date.today()), 'reviewed' => true, 'signature' => 'Signed', 'signedOn' => String.valueOf(Date.today()) });
        }
    }

    // =========================== member community ===========================

    static WCF_Community_Post__c post(Contact who, Cohort__c co, Integer hoursAgo, String words) {
        DateTime at = System.now().addHours(-hoursAgo);
        return new WCF_Community_Post__c(Author__c = who == null ? null : who.Id, Staff_Author__c = who == null ? UserInfo.getUserId() : null, Cohort__c = co == null ? null : co.Id, Space__c = co == null ? WCF_Forum.GRADUATES : WCF_Forum.CLASS_SPACE,
            Body__c = words, Status__c = WCF_Forum.SHOWN, Shown_On__c = at, Last_Activity__c = at);
    }

    public static void community() {
        if ([SELECT COUNT() FROM WCF_Community_Post__c WHERE Author__r.Department LIKE 'WCF sample data %'] > 0) return;
        Cohort__c now = WCF_SampleKit.cohort(8);
        List<Contact> a = WCF_SampleKit.who('R8-').values(), g = WCF_SampleKit.who('R4-').values();
        List<WCF_Community_Post__c> tops = new List<WCF_Community_Post__c>{
            post(null, now, 180, 'Welcome, everyone. This is a made-up post so the page has something to show.'),
            post(a[0], now, 150, 'Hi all, looking forward to Monday. I used the breathing exercise at work today and it helped.'),
            post(a[1], now, 96, 'Does anyone else take notes by hand? I found it easier to remember the week that way.'),
            post(a[2], now, 60, 'My daughter noticed I was calmer this week. Small win.'),
            post(a[3], now, 30, 'Anyone walking in the mornings? I could use company for a goal.'),
            post(g[0], null, 400, 'A year out and I still use the gratitude list. Good to see new names here.'),
            post(g[1], null, 260, 'I am helping at the packing day. Come say hello if you are there.'),
            post(g[2], null, 48, 'Is there a list of the videos we watched in class?'),
            post(a[4], now, 5, 'First post, checking that this works.'),
            post(g[3], null, 9, 'I have a spare crate if a handler can use one.'),
            post(a[5], now, 40, 'This made-up post was taken down so the moderator page shows one.')
        };
        for (Integer i = 8; i < 10; i++) { tops[i].Status__c = WCF_Forum.WAITING; tops[i].Held_For__c = i == 8 ? WCF_Forum.HELD_REVIEW : WCF_Forum.HELD_WATCH; tops[i].Watch_Match__c = i == 9; tops[i].Shown_On__c = null; }
        tops[10].Status__c = WCF_Forum.HIDDEN;
        tops[10].Decision__c = 'Hidden';
        tops[10].Decided_By__c = UserInfo.getUserId();
        tops[10].Decided_On__c = System.now().addHours(-20);
        tops[10].Hidden_Reason__c = 'Does not belong in this space';
        WCF_SampleKit.ins(tops);
        List<WCF_Community_Post__c> replies = new List<WCF_Community_Post__c>();
        List<String> said = new List<String>{ 'Same here.', 'I do, in the workbook margins.', 'That is great to hear.', 'I walk at six, happy to check in.', 'Thank you for saying that.', 'I will be there.', 'Under The course, I think.' };
        for (Integer i = 0; i < said.size(); i++) {
            Integer target = i + 1;
            Boolean cls = target < 5;
            WCF_Community_Post__c r = post(cls ? a[Math.mod(target + 4, 9)] : g[Math.mod(target, 8) + 1], cls ? now : null, 20 + i, said[i]);
            r.Parent__c = tops[target].Id;
            replies.add(r);
        }
        WCF_SampleKit.ins(replies);
        WCF_SampleKit.ins(new List<WCF_Community_Report__c>{
            new WCF_Community_Report__c(Post__c = tops[4].Id, Reporter__c = a[6].Id, Reason__c = 'Other', Status__c = WCF_Forum.REPORT_OPEN),
            new WCF_Community_Report__c(Post__c = tops[10].Id, Reporter__c = a[7].Id, Reason__c = 'Unkind', Status__c = WCF_Forum.REPORT_CLOSED, Closed_By__c = UserInfo.getUserId(), Closed_On__c = System.now().addHours(-20))
        });
    }

    /** Topics, groups with people in them, and a few private messages. Run after community(). */
    public static void groups() {
        if ([SELECT COUNT() FROM WCF_Community_Group__c WHERE Name LIKE 'Sample: %'] > 0) return;
        List<Contact> g = WCF_SampleKit.who('R4-').values();
        List<WCF_Community_Group__c> made = new List<WCF_Community_Group__c>{
            new WCF_Community_Group__c(Name = 'Sample: Life after class', Kind__c = WCF_Forum.TOPIC, Active__c = true),
            new WCF_Community_Group__c(Name = 'Sample: Work and school', Kind__c = WCF_Forum.TOPIC, Active__c = true),
            new WCF_Community_Group__c(Name = 'Sample: Early walks', Kind__c = WCF_Forum.GROUP_KIND, Active__c = true, About__c = 'A made-up group for people who like to be out before breakfast.'),
            new WCF_Community_Group__c(Name = 'Sample: Books and podcasts', Kind__c = WCF_Forum.GROUP_KIND, Active__c = true, About__c = 'A made-up group for what you are reading or listening to.')
        };
        WCF_SampleKit.ins(made);
        List<WCF_Community_Membership__c> joined = new List<WCF_Community_Membership__c>();
        for (Integer i = 0; i < 6; i++) joined.add(new WCF_Community_Membership__c(Group__c = made[i < 4 ? 2 : 3].Id, Member__c = g[i].Id));
        WCF_SampleKit.ins(joined);
        List<WCF_Community_Post__c> posts = new List<WCF_Community_Post__c>{
            post(g[4], null, 70, 'I started a night course this month. Any tips for studying after a long day?'),
            post(g[5], null, 30, 'What kept you going with your goals after the last class?'),
            post(null, null, 100, 'Welcome to this made-up group. Say hello when you join.'),
            post(g[1], null, 26, 'Down by the water at six tomorrow if anyone is up.'),
            post(g[5], null, 50, 'Listening to a history podcast on the drive to work. Happy to share the name.')
        };
        posts[0].Group__c = made[1].Id;
        posts[1].Group__c = made[0].Id;
        for (Integer i = 2; i < 5; i++) { posts[i].Space__c = WCF_Forum.GROUP_SPACE; posts[i].Group__c = made[i == 4 ? 3 : 2].Id; }
        WCF_SampleKit.ins(posts);
        // Private messages between made-up people only, one of them reported so the moderator page has one to decide.
        List<WCF_Community_Member__c> turned = new List<WCF_Community_Member__c>();
        for (Integer i = 0; i < 6; i++) turned.add(new WCF_Community_Member__c(Member__c = g[i].Id, Messages_On__c = true, Agreed_On__c = System.now().addDays(-3), Agreed_Version__c = '2026-12-23', Seen_On__c = System.now().addDays(-1), Visited_On__c = System.now().addDays(-1)));
        WCF_SampleKit.ins(turned);
        List<WCF_Community_Conversation__c> talks = new List<WCF_Community_Conversation__c>{
            new WCF_Community_Conversation__c(Person_A__c = g[0].Id, Person_B__c = g[1].Id, Last_Message_On__c = System.now()),
            new WCF_Community_Conversation__c(Person_A__c = g[2].Id, Person_B__c = g[3].Id, Last_Message_On__c = System.now())
        };
        WCF_SampleKit.ins(talks);
        List<WCF_Community_Message__c> said = new List<WCF_Community_Message__c>{
            new WCF_Community_Message__c(Conversation__c = talks[0].Id, Sender__c = g[0].Id, Status__c = WCF_Forum.SHOWN, Body__c = 'Good to see your name in here. Are you still walking in the mornings?'),
            new WCF_Community_Message__c(Conversation__c = talks[0].Id, Sender__c = g[1].Id, Status__c = WCF_Forum.SHOWN, Body__c = 'Most days. Join us at six if you like.'),
            new WCF_Community_Message__c(Conversation__c = talks[1].Id, Sender__c = g[2].Id, Status__c = WCF_Forum.SHOWN, Body__c = 'Hi, do you have a minute to talk about the packing day?'),
            new WCF_Community_Message__c(Conversation__c = talks[1].Id, Sender__c = g[3].Id, Status__c = WCF_Forum.SHOWN, Body__c = 'This made-up message was reported so the moderator page shows one.')
        };
        WCF_SampleKit.ins(said);
        WCF_SampleKit.ins(new List<WCF_Community_Report__c>{ new WCF_Community_Report__c(Message__c = said[3].Id, Reporter__c = g[2].Id, Reason__c = 'Unkind', Status__c = WCF_Forum.REPORT_OPEN) });
    }
}
