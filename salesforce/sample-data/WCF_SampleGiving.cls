/** WCF_SampleGiving: volunteers, events, donors, grants and inquiries of the made-up data set. Steps are called by WCF_SampleData. Sandbox only. */
public without sharing class WCF_SampleGiving {
    static final Integer VOLUNTEERS = 45, DONORS = 60;
    static String vKey(Integer i) { return 'V-' + String.valueOf(i).leftPad(2, '0'); }
    static String gKey(Integer i) { return 'G-' + String.valueOf(i).leftPad(2, '0'); }

    // =========================== volunteers ===========================

    public static void volunteers() {
        if (!WCF_SampleKit.who('V-').isEmpty()) return;
        List<String> skills = new List<String>();
        // The skills the volunteer form offers, left out: the package's older values.
        Set<String> older = new Set<String>{ 'Computer usage', 'Manual labor', 'Fundraising', 'Landscaping', 'Salesforce', 'MailChimp', 'Other' };
        for (String s : WCF_SampleKit.values(Contact.GW_Volunteers__Volunteer_Skills__c)) if (!older.contains(s)) skills.add(s);
        List<String> interests = WCF_SampleKit.values(Contact.Volunteer_Area_of_Interest__c), days = new List<String>{ 'Weekdays', 'Weekends', 'Morning', 'Afternoon' };
        List<Contact> out = new List<Contact>();
        for (Integer i = 0; i < VOLUNTEERS; i++) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('volunteer' + i);
            // More around Tampa Bay and Orlando, then every other part of Florida, then a few states.
            Contact p = WCF_SampleKit.person(vKey(i), 340 + i, i < 12 ? new List<Integer>{ 0, 1, 2, 7 }[Math.mod(i, 4)] : i < 36 ? i - 4 : 32 + Math.mod(i - 36, 13));
            // Some gave only a phone number.
            if (Math.mod(i, 5) == 4) { p.MailingStreet = null; p.MailingCity = null; p.MailingState = null; p.MailingPostalCode = null; p.MailingCountry = null; }
            p.GW_Volunteers__Volunteer_Skills__c = String.join(r.some(skills, r.between(1, 4)), ';');
            p.GW_Volunteers__Volunteer_Availability__c = String.join(r.some(days, r.between(1, 2)), ';');
            p.GW_Volunteers__Volunteer_Status__c = isNew(i) ? 'New Sign Up' : 'Active';
            if (isNew(i)) { p.Interested_in_Volunteering__c = true; p.Volunteer_Area_of_Interest__c = r.pick(interests); }
            out.add(p);
        }
        WCF_SampleKit.ins(out);
        // In the same step, so the job that looks for new volunteers finds a follow-up already open.
        List<WCF_Outreach__c> calls = new List<WCF_Outreach__c>();
        for (Integer i = 0; i < VOLUNTEERS; i++) {
            if (!isNew(i) && Math.mod(i, 3) != 0) continue;
            WCF_Outreach__c o = WCF_SampleKit.followUp('Volunteer Application', isNew(i) ? 'Pending Outreach' : 'Follow-up Complete', WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(isNew(i) ? -1 - Math.mod(i, 6) : -20 - i * 7), 9, i), 5 + i * 3, 'Asked to volunteer.');
            o.Contact__c = out[i].Id;
            calls.add(o);
        }
        WCF_SampleKit.ins(calls);
    }
    static Boolean isNew(Integer i) { return Math.mod(i, 9) == 8; }

    // =========================== events ===========================

    public static final List<String> EVENTS = new List<String>{
        // name | record type | starts, days from today | lasts days | how many people | place
        'Sample Veterans Breakfast|Volunteers_Campaign|-42|0|18|Tampa', 'Sample Puppy Social|Volunteers_Campaign|-95|0|12|Orlando', 'Sample Park Cleanup|Volunteers_Campaign|-160|0|14|Clearwater',
        'Sample 5K Water Stop|Volunteers_Campaign|-230|0|16|St. Petersburg', 'Sample Toy Drive|Volunteers_Campaign|-5|0|15|Brandon', 'Sample Packing Day|Volunteers_Campaign|0|0|13|Tampa',
        'Sample Open House|Volunteers_Campaign|17|0|9|Tampa', 'Sample Golf Day Helpers|Volunteers_Campaign|45|0|6|Orlando',
        'Sample Fall Golf Day|Event|-70|0|24|Orlando', 'Sample Spring Dinner|Event|-240|0|26|Tampa', 'Sample Winter Dinner|Event|38|0|17|Tampa', 'Sample Graduate Cookout|Event|24|0|10|Lakeland',
        'Sample Year-End Appeal|Fundraising|-22|30|0|', 'Sample Summer Appeal|Fundraising|-190|60|0|'
    };
    public static Map<String, Campaign> campaigns() {
        Map<String, Campaign> out = new Map<String, Campaign>();
        for (Campaign c : [SELECT Id, Name, StartDate, RecordType.DeveloperName FROM Campaign WHERE Name LIKE 'Sample %']) out.put(c.Name, c);
        return out;
    }

    /** What the app says about an upcoming event: time | place | cost | who it's for | what to bring | good to know | details | picture on WCF's website. */
    static final Map<String, String> WORDS = new Map<String, String>{
        'Sample Packing Day' => '9:00 AM to 1:00 PM|Sample Warehouse||Anyone 16 or older|Closed shoes and a water bottle.|Park behind the building. Check in at the loading door.|'
            + 'Help pack boxes of groceries for veteran and first responder families. We show you what to do, and there is a job for everyone.|2026/01/mealsthatmatter2-scaled.jpeg',
        'Sample Open House' => '10:00 AM to 2:00 PM|Sample Training Center||Friendly people who like talking with visitors|A smile. We have a shirt for you.|Lunch is on us. Dogs in training will be there, so please leave yours at home.|'
            + 'Greet visitors, hand out programs and show people around while the puppies steal the show.|2026/03/litter.jpg',
        'Sample Golf Day Helpers' => '7:00 AM to 1:00 PM|Sample Golf Club||Anyone 18 or older|Sunscreen, a hat and comfortable shoes.|Breakfast is at 6:30 AM. You do not need to play golf.|'
            + 'Help golfers check in, drive a cart or run a contest hole.|2026/08/pga-national-championship-course.jpg',
        'Sample Graduate Cookout' => '11:00 AM to 3:00 PM|Sample Lakeside Park|Free|Graduates, their families and friends of WCF|A folding chair.|Dogs on a leash are welcome. There is shade, parking and a playground.|'
            + 'Burgers, barbecue and good company. Come celebrate this year\'s graduates.|',
        'Sample Winter Dinner' => '6:00 PM to 9:00 PM|Sample Ballroom|$75 a seat|Everyone 21 or older|Cocktail attire.|Free parking in the garage next door.|'
            + 'Dinner, live music and an auction. Every seat helps train a service dog.|2026/08/pga-national-resort.jpg'
    };
    /** Fills in the App_ fields of one event. Every event says it is made up. */
    static void words(Campaign c, String town) {
        List<String> w = (WORDS.containsKey(c.Name) ? WORDS.get(c.Name) : '9:00 AM to 1:00 PM||||||A sample event.|').split('\\|', -1);
        c.App_Time__c = w[0];
        c.App_Place__c = (w[1] == '' ? '' : w[1] + ', ') + town + ', Florida';
        c.App_Address__c = w[1] == '' ? null : '100 Sample Way, ' + town + ', FL';
        c.App_Cost__c = w[2] == '' ? null : w[2];
        c.App_Who__c = w[3] == '' ? null : w[3];
        c.App_Bring__c = w[4] == '' ? null : w[4];
        c.App_Know__c = w[5] == '' ? null : w[5];
        c.App_Details__c = w[6] + '\n\nThis is a made-up event, so the pages have something to show. Nothing here will take place.';
        c.App_Image__c = w[7] == '' ? null : 'https://warriorschoice.org/wp-content/uploads/' + w[7];
    }
    /** For a set loaded before the app had these fields: writes the words onto the sample events already there. */
    public static void refreshWords() {
        Map<String, Campaign> have = campaigns();
        List<Campaign> cs = new List<Campaign>();
        for (String line : EVENTS) {
            List<String> e = line.split('\\|', -1);
            if (e[1] == 'Fundraising' || !have.containsKey(e[0])) continue;
            Campaign c = new Campaign(Id = have.get(e[0]).Id, Name = e[0]);
            words(c, e[5]);
            cs.add(c);
        }
        update cs;
    }

    public static void events() {
        if (!campaigns().isEmpty()) return;
        List<Campaign> cs = new List<Campaign>();
        for (String line : EVENTS) {
            List<String> e = line.split('\\|', -1);
            Integer starts = Integer.valueOf(e[2]);
            Date dated = WCF_SampleKit.TODAY.addDays(starts);
            Campaign c = new Campaign(Name = e[0], RecordTypeId = WCF_SampleKit.recordType(Campaign.SObjectType, e[1]), StartDate = dated, EndDate = dated.addDays(Integer.valueOf(e[3])), IsActive = true,
                Status = starts < 0 && e[1] != 'Fundraising' ? 'Completed' : 'Planned', Type = e[1] == 'Fundraising' ? 'Email' : 'Other', Description = 'Made-up event for the development website.');
            if (e[1] != 'Fundraising') {
                c.App_Listing__c = starts > 20 && starts < 30 ? 'Featured' : 'Show';
                words(c, e[5]);
            }
            cs.add(c);
        }
        WCF_SampleKit.ins(cs);
        // Salesforce gives a new campaign some statuses of its own: add only the ones it lacks.
        Set<String> has = new Set<String>();
        Map<Id, Integer> last = new Map<Id, Integer>();
        for (CampaignMemberStatus m : [SELECT CampaignId, Label, SortOrder FROM CampaignMemberStatus WHERE CampaignId IN :cs]) {
            has.add(m.CampaignId + m.Label);
            last.put(m.CampaignId, Math.max(m.SortOrder, last.containsKey(m.CampaignId) ? last.get(m.CampaignId) : 0));
        }
        Id helpers = WCF_SampleKit.recordType(Campaign.SObjectType, 'Volunteers_Campaign');
        List<CampaignMemberStatus> sts = new List<CampaignMemberStatus>();
        for (Campaign c : cs) {
            Integer n = last.containsKey(c.Id) ? last.get(c.Id) : 0;
            for (String s : new List<String>{ 'Invited', c.RecordTypeId == helpers ? 'Confirmed' : 'Registered', 'Canceled', 'Attended' })
                if (!has.contains(c.Id + s)) sts.add(new CampaignMemberStatus(CampaignId = c.Id, Label = s, SortOrder = ++n, HasResponded = s != 'Invited'));
        }
        insert sts;
    }

    /** Parts 1 to 12: who came to each event, who signed up, and the hours volunteers gave. */
    public static void eventPeople(Integer part) {
        List<String> e = EVENTS[part - 1].split('\\|', -1);
        Campaign c = campaigns().get(e[0]);
        if ([SELECT COUNT() FROM CampaignMember WHERE CampaignId = :c.Id] > 0) return;
        Boolean helpers = e[1] == 'Volunteers_Campaign';
        Integer starts = Integer.valueOf(e[2]), many = Integer.valueOf(e[4]);
        WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('event' + part);
        List<Contact> pool = WCF_SampleKit.who('V-').values();
        if (!helpers) {
            pool = WCF_SampleKit.who('G-').values();
            pool.addAll(WCF_SampleKit.who('R3-').values());
            pool.addAll(WCF_SampleKit.who('R4-').values());
        }
        List<Contact> going = new List<Contact>();
        Integer at = r.upTo(pool.size());
        while (going.size() < many) { going.add(pool[Math.mod(at, pool.size())]); at += helpers ? 1 : 3; if (going.size() == pool.size()) break; }
        Map<Id, Contact> once = new Map<Id, Contact>(going);
        List<CampaignMember> ms = new List<CampaignMember>();
        Integer i = 0;
        for (Contact p : once.values()) {
            String status = i == 1 ? 'Canceled' : i == 2 ? 'Invited' : starts < 0 ? 'Attended' : helpers ? 'Confirmed' : 'Registered';
            ms.add(new CampaignMember(CampaignId = c.Id, ContactId = p.Id, Status = status));
            i++;
        }
        WCF_SampleKit.ins(ms);
        if (!helpers) return;

        GW_Volunteers__Volunteer_Job__c job = new GW_Volunteers__Volunteer_Job__c(Name = 'Event volunteers', GW_Volunteers__Campaign__c = c.Id, GW_Volunteers__Location_City__c = e[5]);
        insert job;
        GW_Volunteers__Volunteer_Shift__c shift = new GW_Volunteers__Volunteer_Shift__c(GW_Volunteers__Volunteer_Job__c = job.Id, GW_Volunteers__Duration__c = 4,
            GW_Volunteers__Start_Date_Time__c = WCF_SampleKit.at(c.StartDate, 9, 0), GW_Volunteers__Desired_Number_of_Volunteers__c = 15);
        insert shift;
        List<GW_Volunteers__Volunteer_Hours__c> hs = new List<GW_Volunteers__Volunteer_Hours__c>();
        List<WCF_Event_Note__c> notes = new List<WCF_Event_Note__c>();
        for (Integer n = 0; n < ms.size(); n++) {
            if (n == 1 || n == 2) continue;
            GW_Volunteers__Volunteer_Hours__c h = new GW_Volunteers__Volunteer_Hours__c(GW_Volunteers__Contact__c = ms[n].ContactId, GW_Volunteers__Volunteer_Job__c = job.Id, GW_Volunteers__Volunteer_Shift__c = shift.Id,
                GW_Volunteers__Start_Date__c = c.StartDate, GW_Volunteers__Status__c = 'Confirmed', GW_Volunteers__Number_of_Volunteers__c = 1);
            DateTime cameIn = WCF_SampleKit.at(c.StartDate, 8, 45 + Math.mod(n, 14));
            if (starts < 0) {
                if (n == 3) h.GW_Volunteers__Status__c = 'No-Show';
                else if (starts > -14 && n < 7) { h.Checked_In_At__c = cameIn; h.Check_In_Method__c = 'Scan'; }   // came, hours still to be entered
                else {
                    h.GW_Volunteers__Status__c = 'Completed';
                    h.GW_Volunteers__Hours_Worked__c = r.between(4, 10) / 2.0;
                    h.Checked_In_At__c = cameIn;
                    h.Check_In_Method__c = Math.mod(n, 4) == 0 ? 'Tap' : 'Scan';
                    h.Checked_Out_At__c = cameIn.addMinutes(Integer.valueOf(h.GW_Volunteers__Hours_Worked__c * 60));
                    if (starts < -30 && Math.mod(n, 4) == 1) notes.add(new WCF_Event_Note__c(Contact__c = ms[n].ContactId, Campaign__c = c.Id, Rating__c = Math.mod(n, 8) == 1 ? 'Great job' : 'Good job', Note__c = 'Made-up note: arrived early and stayed to pack up.', Prioritize_For__c = 'Setup and logistics'));
                }
            } else if (starts == 0 && n < 8 && cameIn < System.now()) { h.Checked_In_At__c = cameIn; h.Check_In_Method__c = n == 7 ? 'Walk-in' : 'Scan'; }
            hs.add(h);
        }
        WCF_SampleKit.ins(hs);
        WCF_SampleKit.ins(notes);
        if (part != 1) return;
        List<WCF_Volunteer_Agreement__c> agreed = new List<WCF_Volunteer_Agreement__c>();
        for (CampaignMember m : ms) agreed.add(new WCF_Volunteer_Agreement__c(Contact__c = m.ContactId, Campaign__c = c.Id, Agreed_On__c = WCF_SampleKit.at(c.StartDate.addDays(-6), 12, 0), Version__c = 'sample', Source__c = 'Sample data', Wording__c = 'Made-up agreement for sample data.'));
        WCF_SampleKit.ins(agreed);
    }

    // =========================== donors ===========================

    /** Parts 1 and 2. Grouped by county, so the donor map has counties with enough people to show. */
    public static void donors(Integer part) {
        Map<String, Contact> there = WCF_SampleKit.who('G-');
        List<Contact> out = new List<Contact>();
        for (Integer i = (part - 1) * 30; i < part * 30; i++) {
            if (there.containsKey(gKey(i))) continue;
            Integer place = i < 9 ? 0 : i < 16 ? (Math.mod(i, 2) == 0 ? 1 : 6) : i < 23 ? 2 : i < 29 ? 3 : i < 35 ? (Math.mod(i, 2) == 0 ? 4 : 28) : i < 40 ? (Math.mod(i, 2) == 0 ? 5 : 19) : i < 50 ? i - 30 : 32 + (i - 50);
            out.add(WCF_SampleKit.person(gKey(i), 400 + i, place));
        }
        WCF_SampleKit.ins(out);
    }

    static final List<String> ORGS = new List<String>{ 'Sample Harbor Bank', 'Sample Coastal Realty', 'Sample Bay Construction', 'Sample Riverside Dental', 'Sample Corner Hardware', 'Sample Community Fund', 'Sample Print Shop', 'Sample Marina',
        'Sample Oak Foundation', 'Sample Lighthouse Foundation', 'Sample Veterans Trust', 'Sample Paws Foundation', 'Sample County Health Council' };
    public static List<Account> orgs() { return [SELECT Id, Name FROM Account WHERE Site = :WCF_SampleKit.MARK ORDER BY Name]; }
    public static void organizations() {
        if (!orgs().isEmpty()) return;
        List<Account> out = new List<Account>();
        for (Integer i = 0; i < ORGS.size(); i++) {
            List<String> p = WCF_SampleKit.PLACES[Math.mod(i * 3, WCF_SampleKit.FLORIDA)].split('\\|');
            out.add(new Account(Name = ORGS[i], Site = WCF_SampleKit.MARK, RecordTypeId = WCF_SampleKit.recordType(Account.SObjectType, 'Organization'), Phone = '(' + p[3] + ') 555-01' + (60 + i),
                BillingStreet = (900 + i) + ' Sample Avenue', BillingCity = p[0], BillingState = p[1], BillingPostalCode = p[2], BillingCountry = 'United States'));
        }
        WCF_SampleKit.ins(out);
    }

    static Opportunity gift(String name, Date dated, Decimal amount, Contact c, Id account, String type) {
        Opportunity o = new Opportunity(Name = name.left(120), CloseDate = dated, Amount = amount, StageName = 'Closed Won', AccountId = account, RecordTypeId = WCF_SampleKit.recordType(Opportunity.SObjectType, type));
        if (c != null) o.npsp__Primary_Contact__c = c.Id;
        Boolean thanked = Math.mod(Math.abs(name.hashCode()), 10) < 7;
        o.npsp__Acknowledgment_Status__c = thanked ? 'Acknowledged' : 'To Be Acknowledged';
        if (thanked) o.npsp__Acknowledgment_Date__c = WCF_SampleKit.noLater(dated.addDays(3));
        return o;
    }
    static String called(Contact c, String what, Date dated) { return c.FirstName + ' ' + c.LastName + ' ' + what + ' ' + dated.month() + '/' + dated.day() + '/' + dated.year(); }

    /** Saves gifts and says how each was paid. */
    static void saveGifts(List<Opportunity> os) {
        WCF_SampleKit.ins(os);
        List<npe01__OppPayment__c> ps = [SELECT Id FROM npe01__OppPayment__c WHERE npe01__Opportunity__c IN :os AND npe01__Paid__c = true];
        for (Integer i = 0; i < ps.size(); i++) ps[i].npe01__Payment_Method__c = Math.mod(i, 10) < 7 ? 'Credit Card' : Math.mod(i, 10) < 9 ? 'Check' : 'Cash';
        WCF_SampleKit.upd(ps);
    }

    /** Parts 1 to 4: gifts of 15 donors each. Every sixth donor gives monthly (see monthly), every sixth has stopped giving. */
    public static void gifts(Integer part) {
        Map<String, Contact> who = WCF_SampleKit.who('G-');
        Map<String, Campaign> cs = campaigns();
        List<Opportunity> out = new List<Opportunity>();
        Set<Id> has = new Set<Id>();
        for (Opportunity o : [SELECT npsp__Primary_Contact__c FROM Opportunity WHERE npsp__Primary_Contact__r.Department LIKE 'WCF sample data G-%' AND Name LIKE '% Donation %' AND npe03__Recurring_Donation__c = null]) has.add(o.npsp__Primary_Contact__c);
        List<Integer> sizes = new List<Integer>{ 25, 35, 50, 50, 75, 100, 100, 150, 250, 250, 500, 1000 };
        for (Integer i = (part - 1) * 15; i < part * 15; i++) {
            Contact c = who.get(gKey(i));
            if (has.contains(c.Id) || Math.mod(i, 6) == 0) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('gifts' + i);
            Integer kind = Math.mod(i, 6), n = kind <= 2 ? r.between(2, 5) : kind == 5 ? r.between(1, 2) : 1;
            Decimal usual = sizes[r.upTo(sizes.size())];
            for (Integer g = 0; g < n; g++) {
                Integer ago = kind == 5 ? r.between(420, 690) : kind <= 2 ? g * r.between(95, 170) + r.between(2, 60) : (i < 30 ? r.between(1, 50) : r.between(1, 340));
                Date dated = WCF_SampleKit.TODAY.addDays(-Math.min(ago, 720));
                Boolean major = i == 13 || (i == 37 && g == 0);
                Opportunity o = gift(called(c, 'Donation', dated), dated, major ? 5000 : usual * (g == 0 && r.chance(0.3) ? 2 : 1), c, c.AccountId, major ? 'MajorGift' : 'Donation');
                if (ago < 22) o.CampaignId = cs.get('Sample Year-End Appeal').Id;
                else if (ago > 130 && ago < 190) o.CampaignId = cs.get('Sample Summer Appeal').Id;
                out.add(o);
            }
        }
        saveGifts(out);
    }

    /** Monthly donors, 10 of them: seven giving, one lapsed, one paused, one stopped last month. Parts 1 and 2. */
    public static void monthly(Integer part) {
        Map<String, Contact> who = WCF_SampleKit.who('G-');
        List<npe03__Recurring_Donation__c> rds = new List<npe03__Recurring_Donation__c>();
        List<Contact> givers = new List<Contact>();
        List<Integer> months = new List<Integer>(), stopped = new List<Integer>();
        for (Integer m = (part - 1) * 5; m < part * 5; m++) {
            Contact c = who.get(gKey(m * 6));
            if ([SELECT COUNT() FROM npe03__Recurring_Donation__c WHERE npe03__Contact__c = :c.Id] > 0) continue;
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('monthly' + m);
            Integer since = r.between(5, 20);
            String status = m == 7 ? 'Lapsed' : m == 8 ? 'Paused' : m == 9 ? 'Closed' : 'Active';
            Date first = WCF_SampleKit.TODAY.addMonths(-since);
            npe03__Recurring_Donation__c rd = new npe03__Recurring_Donation__c(Name = c.FirstName + ' ' + c.LastName + ' $ Monthly', npe03__Contact__c = c.Id, npe03__Amount__c = new List<Integer>{ 25, 50, 100, 30, 75 }[Math.mod(m, 5)],
                npe03__Installment_Period__c = 'Monthly', npsp__InstallmentFrequency__c = 1, npsp__RecurringType__c = 'Open', npe03__Date_Established__c = first, npsp__StartDate__c = first,
                npsp__Day_of_Month__c = String.valueOf(Math.min(28, first.day())), npsp__PaymentMethod__c = 'Credit Card', npsp__Status__c = 'Active', Stripe_Failed_Payment_Count__c = m == 3 ? 2 : m == 7 ? 4 : 0);
            rds.add(rd);
            givers.add(c);
            months.add(since);
            stopped.add(status == 'Active' ? 0 : 2);
        }
        if (rds.isEmpty()) return;
        WCF_SampleKit.ins(rds);
        List<Opportunity> out = new List<Opportunity>();
        for (Integer k = 0; k < rds.size(); k++) for (Integer g = months[k]; g > stopped[k]; g--) {
            Date dated = WCF_SampleKit.TODAY.addMonths(-g).addDays(1);
            Opportunity o = gift(called(givers[k], 'Monthly Donation', dated), dated, rds[k].npe03__Amount__c, givers[k], givers[k].AccountId, 'Donation');
            o.npe03__Recurring_Donation__c = rds[k].Id;
            out.add(o);
        }
        saveGifts(out);
        if (part == 1) return;
        WCF_SampleKit.upd(new List<npe03__Recurring_Donation__c>{
            new npe03__Recurring_Donation__c(Id = rds[2].Id, npsp__Status__c = 'Lapsed', npsp__ClosedReason__c = 'Card Expired'),
            new npe03__Recurring_Donation__c(Id = rds[3].Id, npsp__Status__c = 'Paused'),
            new npe03__Recurring_Donation__c(Id = rds[4].Id, npsp__Status__c = 'Closed', npsp__ClosedReason__c = 'Financial Difficulty', npsp__EndDate__c = WCF_SampleKit.TODAY.addDays(-40))
        });
    }

    /** Gifts from organizations, goods, event tickets that staff must sort, and dog application fees. */
    public static void otherMoney() {
        List<Account> every = orgs();
        if ([SELECT COUNT() FROM Opportunity WHERE Account.Site = :WCF_SampleKit.MARK] > 0) return;
        Map<String, Account> org = new Map<String, Account>();
        for (Account a : every) org.put(a.Name, a);
        Map<String, Campaign> cs = campaigns();
        List<Opportunity> out = new List<Opportunity>();
        for (Integer i = 0; i < 8; i++) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('org' + i);
            Account a = org.get(ORGS[i]);
            for (Integer g = 0; g < r.between(1, 3); g++) {
                Date dated = WCF_SampleKit.TODAY.addDays(-r.between(5, 220) - g * 200);
                out.add(gift(a.Name + ' Donation ' + dated.year(), dated, new List<Integer>{ 500, 1000, 1500, 2500, 5000 }[r.upTo(5)], null, a.Id, i == 5 ? 'MatchingGift' : 'Donation'));
            }
            if (i == 1 || i == 4 || i == 6) {
                Opportunity o = gift(a.Name + ' in-kind gift', WCF_SampleKit.TODAY.addDays(-30 - i * 25), 300 + i * 50, null, a.Id, 'InKindGift');
                o.StageName = 'In-Kind Received';
                o.npsp__In_Kind_Type__c = 'Goods';
                o.npsp__In_Kind_Description__c = i == 1 ? 'Folding tables and chairs' : i == 4 ? 'Dog crates and leashes' : 'Printed programs';
                out.add(o);
            }
        }
        List<Contact> who = WCF_SampleKit.who('G-').values();
        for (Integer i = 0; i < 17; i++) {
            Contact c = who[i * 3 + 1];
            Campaign ev = cs.get(i < 8 ? 'Sample Fall Golf Day' : i < 12 ? 'Sample Spring Dinner' : 'Sample Winter Dinner');
            Date dated = i < 12 ? ev.StartDate.addDays(-10 - i) : WCF_SampleKit.TODAY.addDays(-2 * i + 20);
            Opportunity o = gift(c.FirstName + ' ' + c.LastName + (i < 8 ? ' Golf Foursome' : i < 14 ? ' Dinner Tickets' : ''), dated, i < 8 ? 600 : i < 14 ? 150 : 80, c, c.AccountId, 'Donation');
            if (i < 14) o.CampaignId = ev.Id;
            if (i < 3 || i == 8) { o.Giving_History__c = 'Part gift'; o.Value_In_Return__c = i < 3 ? 320 : 65; }
            if (i == 3 || i == 9) o.Giving_History__c = 'Not a gift';
            out.add(o);
        }
        for (WCF_Program__c p : [SELECT Application_Fee_Paid__c, Application_Fee_Paid_Date__c, Contact__c, Contact__r.FirstName, Contact__r.LastName, Contact__r.AccountId FROM WCF_Program__c
                WHERE Contact__r.Department LIKE 'WCF sample data %' AND Application_Fee_Paid__c != null])
            out.add(gift(p.Contact__r.FirstName + ' ' + p.Contact__r.LastName + ' Service Dog Application Fee', p.Application_Fee_Paid_Date__c.date(), p.Application_Fee_Paid__c, new Contact(Id = p.Contact__c), p.Contact__r.AccountId, 'Service_Dog_Application_Fee'));
        // Two that need a person: a check promised but not in yet, and one saved without its amount.
        Opportunity promised = gift(called(who[0], 'Donation', WCF_SampleKit.TODAY.addDays(-9)), WCF_SampleKit.TODAY.addDays(-9), 400, who[0], who[0].AccountId, 'Donation');
        promised.npe01__Do_Not_Automatically_Create_Payment__c = true;
        Opportunity blank = gift(called(who[2], 'Donation', WCF_SampleKit.TODAY.addDays(-16)), WCF_SampleKit.TODAY.addDays(-16), null, who[2], who[2].AccountId, 'Donation');
        out.addAll(new List<Opportunity>{ promised, blank });
        saveGifts(out);
        WCF_SampleKit.ins(new List<npe01__OppPayment__c>{ new npe01__OppPayment__c(npe01__Opportunity__c = promised.Id, npe01__Payment_Amount__c = 400, npe01__Scheduled_Date__c = WCF_SampleKit.TODAY.addDays(12), npe01__Paid__c = false) });
    }

    /** Grants at each stage, with what is due next. */
    public static void grants() {
        if ([SELECT COUNT() FROM Opportunity WHERE Name LIKE 'Sample Grant%'] > 0) return;
        Map<String, Account> org = new Map<String, Account>();
        for (Account a : orgs()) org.put(a.Name, a);
        List<String> lines = new List<String>{
            // name | funder | stage | asked | decision, days from today | period ends, days from today
            'Sample Grant: Class Materials|8|Prospecting|7500|120|', 'Sample Grant: Volunteer Training|9|LOI Submitted|12000|75|', 'Sample Grant: Service Dog Vet Care|11|Application Submitted|25000|40|',
            'Sample Grant: Peer Support|10|Proposal/Review|40000|21|', 'Sample Grant: Van Repair|12|Qualification|15000|150|', 'Sample Grant: Kennel Upgrade|11|Application Submitted|18000|-6|',
            'Sample Grant: Resiliency Year 2|10|Awarded|50000|-190|62', 'Sample Grant: Puppy Raising|11|Awarded|20000|-95|270', 'Sample Grant: Laptops|9|Awarded|6000|-310|-20', 'Sample Grant: Outreach Trailer|12|Declined|30000|-60|'
        };
        List<Opportunity> out = new List<Opportunity>();
        for (String l : lines) {
            List<String> g = l.split('\\|', -1);
            Date decides = WCF_SampleKit.TODAY.addDays(Integer.valueOf(g[4]));
            Opportunity o = new Opportunity(Name = g[0], AccountId = org.get(ORGS[Integer.valueOf(g[1])]).Id, StageName = g[2], Amount = Decimal.valueOf(g[3]), npsp__Requested_Amount__c = Decimal.valueOf(g[3]), CloseDate = decides,
                RecordTypeId = WCF_SampleKit.recordType(Opportunity.SObjectType, 'Grant'), npsp__Is_Grant_Renewal__c = g[0].contains('Year 2'));
            if (g[5] != '') { o.npsp__Grant_Period_Start_Date__c = decides.addDays(14); o.npsp__Grant_Period_End_Date__c = WCF_SampleKit.TODAY.addDays(Integer.valueOf(g[5])); }
            out.add(o);
        }
        WCF_SampleKit.ins(out);
        WCF_SampleKit.ins(new List<npsp__Grant_Deadline__c>{
            new npsp__Grant_Deadline__c(Name = 'Letter of intent', npsp__Opportunity__c = out[0].Id, npsp__Type__c = 'LOI', npsp__Grant_Deadline_Due_Date__c = WCF_SampleKit.TODAY.addDays(19)),
            new npsp__Grant_Deadline__c(Name = 'Full application', npsp__Opportunity__c = out[1].Id, npsp__Type__c = 'Application', npsp__Grant_Deadline_Due_Date__c = WCF_SampleKit.TODAY.addDays(33)),
            new npsp__Grant_Deadline__c(Name = 'Interim report', npsp__Opportunity__c = out[7].Id, npsp__Type__c = 'Interim Report', npsp__Grant_Deadline_Due_Date__c = WCF_SampleKit.TODAY.addDays(8)),
            new npsp__Grant_Deadline__c(Name = 'Final report', npsp__Opportunity__c = out[8].Id, npsp__Type__c = 'Final Report', npsp__Grant_Deadline_Due_Date__c = WCF_SampleKit.TODAY.addDays(-3)),
            new npsp__Grant_Deadline__c(Name = 'First report', npsp__Opportunity__c = out[6].Id, npsp__Type__c = 'Interim Report', npsp__Grant_Deadline_Due_Date__c = WCF_SampleKit.TODAY.addDays(-70), npsp__Grant_Deliverable_Close_Date__c = WCF_SampleKit.TODAY.addDays(-74))
        });
    }

    /** Gifts and grants from last year, so this year has something to be compared with. Runs after gifts(). */
    public static void lastYear() {
        if ([SELECT COUNT() FROM Opportunity WHERE Name LIKE 'Sample Grant: Year One%'] > 0) return;
        Map<String, Contact> who = WCF_SampleKit.who('G-');
        List<Opportunity> out = new List<Opportunity>();
        Date first = Date.newInstance(WCF_SampleKit.TODAY.year() - 1, 1, 1);
        for (Integer i = 0; i < 60; i++) {
            Integer kind = Math.mod(i, 6);
            if (kind != 1 && kind != 2 && kind != 5 && i != 13) continue;
            Contact c = who.get(gKey(i));
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('last year' + i);
            for (Integer g = 0; g < r.between(1, 3); g++) {
                Date dated = first.addDays(r.between(3, 360));
                out.add(gift(called(c, 'Donation', dated), dated, i == 13 ? 2500 : new List<Integer>{ 50, 75, 100, 150, 250, 500 }[r.upTo(6)], c, c.AccountId, 'Donation'));
            }
        }
        Map<String, Account> org = new Map<String, Account>();
        for (Account a : orgs()) org.put(a.Name, a);
        for (Integer i = 0; i < 5; i++) out.add(gift(ORGS[i] + ' Donation ' + first.year(), first.addDays(40 + i * 63), 1000 + i * 500, null, org.get(ORGS[i]).Id, 'Donation'));
        out.add(gift('Sample Grant: Year One Classes', first.addDays(150), 30000, null, org.get(ORGS[10]).Id, 'Grant'));
        out.add(gift('Sample Grant: Year One Puppies', first.addDays(262), 12000, null, org.get(ORGS[11]).Id, 'Grant'));
        saveGifts(out);
    }

    /** What the Sponsor page offers, and the donation tracker's rows for recent website gifts. */
    public static void website() {
        if ([SELECT COUNT() FROM WCF_Donation__c WHERE Gift_Key__c LIKE 'sample-%'] > 0) return;
        Map<String, Campaign> cs = campaigns();
        Id dog = [SELECT Id FROM Dog__c WHERE Litter__r.Name LIKE 'Sample Litter %' AND Status__c = 'In Training' AND Id NOT IN (SELECT Dog__c FROM Placement__c) ORDER BY Name LIMIT 1].Id;
        List<WCF_Sponsor_Listing__c> ls = new List<WCF_Sponsor_Listing__c>{
            new WCF_Sponsor_Listing__c(Kind__c = 'Dog', Title__c = 'Sample: help raise a puppy', Dog__c = dog, Goal__c = 3000, Status__c = 'Open', Story__c = 'A made-up story, so the page has something to show.', Purpose__c = 'Food, vet care and training', Fallback__c = 'Other dogs in training'),
            new WCF_Sponsor_Listing__c(Kind__c = 'Event', Title__c = 'Sample: winter dinner table', Campaign__c = cs.get('Sample Winter Dinner').Id, Goal__c = 5000, Status__c = 'Open', Story__c = 'A made-up story, so the page has something to show.', Purpose__c = 'Meals for graduates', Fallback__c = 'The next event'),
            new WCF_Sponsor_Listing__c(Kind__c = 'Item', Title__c = 'Sample: ten training vests', Goal__c = 900, Status__c = 'Open', Story__c = 'A made-up story, so the page has something to show.', Purpose__c = 'Vests and leashes', Fallback__c = 'Other training gear', Other_Gifts__c = 150),
            new WCF_Sponsor_Listing__c(Kind__c = 'Item', Title__c = 'Sample: draft listing', Goal__c = 400, Status__c = 'Draft', Story__c = 'Made up.', Purpose__c = 'Books', Fallback__c = 'Class materials')
        };
        for (WCF_Sponsor_Listing__c l : ls) if (l.Status__c == 'Open') { l.Opened_At__c = System.now().addDays(-25); l.Opened_By__c = UserInfo.getUserId(); }
        WCF_SampleKit.ins(ls);
        List<String> codes = new List<String>();
        for (WCF_Sponsor_Listing__c l : [SELECT Name FROM WCF_Sponsor_Listing__c WHERE Id IN :ls AND Status__c = 'Open' ORDER BY Name]) codes.add(l.Name);

        List<WCF_Donation__c> out = new List<WCF_Donation__c>();
        List<Opportunity> os = [SELECT Id, Amount, CloseDate, npe03__Recurring_Donation__c, npsp__Primary_Contact__c, npsp__Primary_Contact__r.FirstName, npsp__Primary_Contact__r.LastName FROM Opportunity
            WHERE npsp__Primary_Contact__r.Department LIKE 'WCF sample data G-%' AND Name LIKE '% Donation %' AND IsWon = true ORDER BY CloseDate DESC LIMIT 24];
        for (Integer i = 0; i < os.size() + 6; i++) {
            Boolean paid = i < os.size();
            Opportunity o = os[Math.mod(i * (paid ? 1 : 5), os.size())];
            DateTime at = WCF_SampleKit.past(WCF_SampleKit.at(paid ? o.CloseDate : WCF_SampleKit.TODAY.addDays(-2 - i), 14, i));
            WCF_Donation__c d = new WCF_Donation__c(Gift_Key__c = 'sample-' + i, Contact__c = o.npsp__Primary_Contact__c, Donor_First_Name__c = o.npsp__Primary_Contact__r.FirstName, Donor_Last_Name__c = o.npsp__Primary_Contact__r.LastName,
                Amount__c = o.Amount, Committed_On__c = at, Frequency__c = o.npe03__Recurring_Donation__c == null ? 'One-time' : 'Monthly', Source__c = Math.mod(i, 4) == 0 ? 'Service Dog Program form' : 'General donation form',
                Status__c = paid ? 'Processed' : new List<String>{ 'Failed', 'Not paid', 'Failed', 'Not paid', 'Failed', 'Not paid' }[i - os.size()], Receipt_Status__c = paid ? 'Sent' : 'Do not send');
            if (paid) {
                d.Opportunity__c = o.Id;
                d.Recurring_Donation__c = o.npe03__Recurring_Donation__c;
                d.Processed_On__c = at.addMinutes(2);
                d.Receipt_Sent_On__c = at.addMinutes(3);
                if (Math.mod(i, 5) == 1) d.Covered_Processing_Fee__c = (o.Amount * 0.03).setScale(2);
                if (Math.mod(i, 3) == 0) d.Sponsor_Code__c = codes[Math.mod(i, codes.size())];
                if (i == 7) { d.Status__c = 'Partly refunded'; d.Refunded_Amount__c = (o.Amount / 2).setScale(2); d.Refunded_On__c = at.addDays(1) > System.now() ? System.now() : at.addDays(1); }
            } else if (d.Status__c == 'Failed') { d.Failed_On__c = at; d.Failure_Reason__c = 'Your card was declined.'; }
            out.add(d);
        }
        WCF_SampleKit.ins(out);
    }

    /** The thank-you list: some to do, some done, some skipped, one that could not be sent. */
    public static void thanks() {
        if ([SELECT COUNT() FROM WCF_Donor_Thanks__c WHERE Thanks_Key__c LIKE 'sample-%'] > 0) return;
        List<WCF_Donor_Thanks__c> out = new List<WCF_Donor_Thanks__c>();
        List<Opportunity> os = [SELECT Id, Amount, CloseDate, npsp__Primary_Contact__c, AccountId, Account.Site FROM Opportunity WHERE IsWon = true AND Amount > 0 AND Name LIKE '% Donation %'
            AND (npsp__Primary_Contact__r.Department LIKE 'WCF sample data G-%' OR Account.Site = :WCF_SampleKit.MARK) ORDER BY CloseDate DESC, Name LIMIT 16];
        for (Integer i = 0; i < os.size(); i++) {
            Boolean org = os[i].npsp__Primary_Contact__c == null;
            WCF_Donor_Thanks__c t = new WCF_Donor_Thanks__c(Thanks_Key__c = 'sample-' + i, Opportunity__c = os[i].Id, Contact__c = os[i].npsp__Primary_Contact__c, Account__c = org ? os[i].AccountId : null,
                Kind__c = org || Math.mod(i, 3) == 1 ? 'Personal thank-you' : 'Gift to mail', Reason__c = 'Gift of $' + os[i].Amount.intValue(), Status__c = i < 7 ? 'To do' : i < 13 ? 'Done' : i < 15 ? 'Skipped' : 'Could not send');
            if (t.Kind__c == 'Gift to mail') { t.Item__c = 'Sample sticker sheet'; t.Item_Cost__c = 1.25; }
            if (t.Status__c == 'Done') { t.Done_On__c = WCF_SampleKit.TODAY.addDays(-i); t.Done_By__c = UserInfo.getUserId(); }
            if (t.Status__c == 'Skipped') t.Skip_Reason__c = i == 13 ? 'Already thanked' : 'No address';
            if (t.Status__c == 'Could not send') { t.Kind__c = 'Email'; t.Item__c = null; t.Item_Cost__c = null; t.Problem__c = 'No email address on file.'; }
            out.add(t);
        }
        WCF_SampleKit.ins(out);
    }

    // =========================== inquiries and doubles ===========================

    public static void inquiries() {
        if ([SELECT COUNT() FROM Lead WHERE Title = :WCF_SampleKit.MARK] > 0) return;
        List<Lead> out = new List<Lead>();
        for (Integer i = 0; i < 14; i++) {
            Contact sameAs = WCF_SampleKit.person('x', 460 + i, i * 2);
            Boolean partner = i >= 8;
            out.add(new Lead(FirstName = sameAs.FirstName, LastName = sameAs.LastName, Company = partner ? 'Sample Partner ' + (i - 7) : 'Individual', Title = WCF_SampleKit.MARK, Phone = sameAs.MobilePhone, City = sameAs.MailingCity, State = sameAs.MailingState, LeadSource = 'Web',
                Inquiry__c = partner ? 'Made-up message: we would like seats for our crew.' : 'Made-up message: how can I help?', Seats_Interested__c = partner ? 5 + i : null, Payment_Preference__c = partner ? 'Invoice' : null));
        }
        WCF_SampleKit.ins(out);
        List<WCF_Outreach__c> calls = new List<WCF_Outreach__c>();
        for (Integer i = 0; i < 14; i++) {
            Boolean waiting = Math.mod(i, 8) < 2;
            WCF_Outreach__c o = WCF_SampleKit.followUp(i >= 8 ? 'Partnership Inquiry' : 'Website Inquiry', waiting ? 'Pending Outreach' : 'Follow-up Complete', WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(waiting ? -1 - Math.mod(i, 8) : -10 - i * 13), 11, i * 3), 4 + i * 6, 'Sent a message from the website.');
            o.Lead__c = out[i].Id;
            calls.add(o);
        }
        WCF_SampleKit.ins(calls);
    }

    /** Three people entered twice, for the page that puts each person on one record. */
    public static void doubles() {
        if (!WCF_SampleKit.who('X-').isEmpty()) return;
        List<Contact> out = new List<Contact>();
        for (Integer i = 0; i < 6; i++) {
            Integer pair = i / 2;
            Contact p = WCF_SampleKit.person('X-' + i, 480 + pair, pair * 4);
            if (Math.mod(i, 2) == 1) { p.MailingStreet = null; p.MailingCity = null; p.MailingState = null; p.MailingPostalCode = null; p.MailingCountry = null; }
            out.add(p);
        }
        WCF_SampleKit.ins(out);
    }
}
