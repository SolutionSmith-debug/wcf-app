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

    /** Who decides what. The first three wait for `me`, the last three for `other`. Requests are made in the app or by request(). */
    public static void deciders(Id me, Id other) {
        if ([SELECT COUNT() FROM WCF_Decision_Authority__c WHERE Active__c = true] > 0) return;
        List<WCF_Decision_Authority__c> out = new List<WCF_Decision_Authority__c>();
        Integer i = 0;
        for (String t : WCF_SampleKit.values(WCF_Decision_Authority__c.Request_Type__c)) {
            Boolean mine = t == 'Group message' || t == 'Program or marketing claim' || t == 'Record merge';
            out.add(new WCF_Decision_Authority__c(Request_Type__c = t, Approver__c = mine ? me : other, Active__c = true, Status__c = 'Recommended', Basis__c = BASIS, Second_Review__c = 'Never', Max_Amount__c = t == 'K9 operating cost' ? 1500 : null, Expires_After_Days__c = 30));
            i++;
        }
        WCF_SampleKit.ins(out);
    }

    /** Requests made by the signed-in user; the other person decides on them. */
    public static void requests() {
        if ([SELECT COUNT() FROM WCF_Approval_Request__c WHERE Title__c LIKE 'Sample:%'] > 0) return;
        WCF_SampleKit.ins(new List<WCF_Approval_Request__c>{
            new WCF_Approval_Request__c(Request_Type__c = 'K9 operating cost', Title__c = 'Sample: crate and bedding for two puppies', Reason__c = 'Made-up request for sample data.', Amount__c = 420),
            new WCF_Approval_Request__c(Request_Type__c = 'System change', Title__c = 'Sample: change the class reminder time', Reason__c = 'Made-up request for sample data.', Before__c = 'The reminder goes out at 5 PM.', After__c = 'The reminder goes out at 3 PM.', Recovery_Path__c = 'Set the time back to 5 PM'),
            new WCF_Approval_Request__c(Request_Type__c = 'Personal-data export', Title__c = 'Sample: mailing list for binders', Reason__c = 'Made-up request for sample data.', Purpose__c = 'Print address labels', Scope__c = 'Names and addresses, 7 people', Audience__c = 'Staff only', Delivery__c = 'Printed, then shredded', Touches__c = 7)
        });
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
        List<String> said = new List<String>{ 'Same here.', 'I do, in the workbook margins.', 'That is great target hear.', 'I walk at six, happy target check in.', 'Thank you for saying that.', 'I will be there.', 'Under The course, I think.' };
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
}
