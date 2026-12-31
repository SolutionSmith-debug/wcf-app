/**
 * WCF_Giving: what a donor gave, worked out one way for everybody who asks: staff (WCF_AppGiving), the donor
 * (WCF_MemberGiving) and the thank-yous (WCF_Thanks). Reads only.
 *
 * Money received, never promised: each paid payment on a gift counts on the day it was paid. A gift with no payment
 * records counts on its close date once it is Closed Won. Pledges, unpaid installments and gifts with no amount don't
 * count. Money given back does not count either: refunds and disputes come from the website donation tracker
 * (WCF_Donation__c) where an org has it. Nor does a website gift that only the form calls paid (the tracker's Check
 * Stripe): it counts once Stripe says WCF has the money.
 *
 * Is it a gift? Many payments saved with the record type Donation are event tickets, golf teams and registrations
 * (checked in Production, Dec 23 2026: 87 won records, about 35 of them plainly donations). A giving history is used
 * for taxes, so the app never guesses in the donor's favour:
 *   - Staff's answer on the record wins (Opportunity.Giving_History__c: Gift, Part gift, Not a gift).
 *   - Sure without asking: a payment from WCF's own donation forms, a recurring gift, a major, matching or in-kind gift
 *     or a grant, and a record named a "Donation" whose name and campaign don't point at an event.
 *   - A part gift says what the donor got in return (Opportunity.Value_In_Return__c), and only the rest counts as given.
 *   - Anything else waits for staff ("check") and is never shown to the donor or thanked.
 *
 * A person's history holds the gifts where they are the primary contact, except those on an organization's account:
 * a company's gift is the company's, and is never shown to the person who sent it.
 *
 * find looks a donor up as someone types, among those with a payment on record only.
 */
public inherited sharing class WCF_Giving {
    public static final String GIFT = 'Gift';
    public static final String PART = 'Part gift';
    public static final String NOT_GIFT = 'Not a gift';
    /** Not a picklist value: waiting for staff to say. */
    public static final String CHECK = 'check';
    public static final Set<String> ANSWERS = new Set<String>{ GIFT, PART, NOT_GIFT };

    /** Sorting money for totals (bucketOf). EVENTS also holds anything else staff said is not a gift. */
    public static final String GIFTS = 'gift', PARTS = 'part', GRANTS = 'grant', EVENTS = 'event', UNSORTED = 'unsure';

    /** Why a record brought in nothing. */
    public static final String NO_AMOUNT = 'no_amount', NOT_PAID = 'not_paid', REFUNDED = 'refunded', DISPUTED = 'disputed', UNCONFIRMED = 'unconfirmed';

    static final Integer MAX_RECORDS = 2000;
    static final Set<String> SURE_TYPES = new Set<String>{ 'MajorGift', 'MatchingGift', 'InKindGift', 'Grant' };
    static final String IN_KIND = 'InKindGift';
    static final Pattern EVENT_WORDS = Pattern.compile('.*\\b(golf|fairways?|foursome|gala|dinner|ticket|tickets|registrations?|register|sponsor|sponsors|sponsorship|table|raffle|auction|tournament|banquet|event|admission|operator experience|shop|order|fee)\\b.*');

    /** One amount received on one day (or one record that brought in nothing, with the reason in problem). */
    public class Line implements Comparable {
        public Id giftId;
        public String recordName;
        public Id contactId;
        public String contactName;
        public Id accountId;
        public String accountName;
        /** True when an organization gave it, not a person. */
        public Boolean org = false;
        /** YYYY-MM-DD the money came in, Eastern. */
        public Date receivedOn;
        /** What WCF kept, after any refund. */
        public Decimal amount = 0;
        public Decimal refunded = 0;
        /** What the donor got in return, for a part gift. */
        public Decimal value = 0;
        /** Gift, Part gift, Not a gift or check. */
        public String what;
        /** What the money was, for totals: GIFTS, PARTS, GRANTS, EVENTS or UNSORTED (bucketOf). */
        public String bucket;
        /** Staff said so on the record. */
        public Boolean answered = false;
        public String kind;
        public Boolean inKind = false;
        public String description;
        public Boolean recurring = false;
        public String campaign;
        public Id campaignId;
        public String problem;
        /** Paid by card on the website: its receipt already thanks the donor. */
        public Boolean website = false;
        public Boolean doNotThank = false;

        /** Counts as a gift of money. */
        public Boolean counts() { return problem == null && !inKind && amount > 0 && (what == GIFT || what == PART); }
        /** A gift staff can thank them for by name in an email: money that counts, or donated goods. Never one marked Do Not Acknowledge. */
        public Boolean thankable() { return !doNotThank && problem == null && (inKind ? what == GIFT : counts() && giftPart() > 0); }
        /** The part that was a gift. */
        public Decimal giftPart() { return Math.max(0, amount - value); }
        /** Staff still have to say what it was, or fill in what is missing. */
        public Boolean asks() {
            if (what == CHECK) return problem == null || problem == NO_AMOUNT;
            return what != NOT_GIFT && problem == NO_AMOUNT;
        }
        public String donorKey() { return org ? (String) accountId : (String) contactId; }
        public Integer year() { return receivedOn.year(); }
        /** Oldest first. */
        public Integer compareTo(Object other) {
            Line b = (Line) other;
            if (receivedOn != b.receivedOn) return receivedOn > b.receivedOn ? 1 : -1;
            return giftId == b.giftId ? 0 : (String.valueOf(giftId) > String.valueOf(b.giftId) ? 1 : -1);
        }
    }

    // ── reading ─────────────────────────────────────────────────────────────

    public static final String FIELDS = 'Id, Name, Amount, CloseDate, IsWon, RecordType.DeveloperName, RecordType.Name, '
        + 'CampaignId, Campaign.Name, Campaign.RecordType.DeveloperName, AccountId, Account.Name, Account.RecordType.DeveloperName, '
        + 'npsp__Primary_Contact__c, npsp__Primary_Contact__r.Name, npe03__Recurring_Donation__c, npsp__Acknowledgment_Status__c, '
        + 'Giving_History__c, Value_In_Return__c, npsp__Fair_Market_Value__c, npsp__In_Kind_Description__c, Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c, '
        + '(SELECT npe01__Payment_Amount__c, npe01__Payment_Date__c, npe01__Paid__c, npe01__Written_Off__c FROM npe01__OppPayment__r ORDER BY npe01__Payment_Date__c)';
    /** Not a fee, not a test record. Won, or a pledge that money has come in on. */
    static final String ALWAYS = ' AND (IsWon = true OR npe01__Payments_Made__c > 0) AND (NOT Name LIKE \'%ZZTEST%\') ';

    /** Everything one person or one organization gave, oldest first, with what still needs an answer. */
    public static List<Line> ofDonor(Id donor, AccessLevel mode) {
        return ofDonors(new Set<Id>{ donor }, mode);
    }

    public static List<Line> ofDonors(Set<Id> donors, AccessLevel mode) {
        Set<Id> contacts = new Set<Id>(), accounts = new Set<Id>();
        for (Id d : donors) if (d != null) { if (d.getSObjectType() == Contact.SObjectType) contacts.add(d); else accounts.add(d); }
        Map<String, Object> binds = new Map<String, Object>{ 'contacts' => contacts, 'accounts' => accounts };
        List<Line> out = new List<Line>();
        if (!contacts.isEmpty()) for (Line l : lines(read('npsp__Primary_Contact__c IN :contacts', binds, mode))) if (!l.org) out.add(l);
        if (!accounts.isEmpty()) for (Line l : lines(read('AccountId IN :accounts', binds, mode))) if (l.org) out.add(l);
        out.sort();
        return out;
    }

    /** Every gift that came in between two days, and won records of those days that brought in nothing. */
    public static List<Line> between(Date fromDay, Date toDay, AccessLevel mode) { return between(fromDay, toDay, mode, false); }

    /** Service dog application fees that came in between two days, less what was given back. Never gifts: only for a total. */
    public static List<Line> fees(Date fromDay, Date toDay, AccessLevel mode) { return between(fromDay, toDay, mode, true); }

    static List<Line> between(Date fromDay, Date toDay, AccessLevel mode, Boolean fees) {
        Map<String, Object> binds = new Map<String, Object>{ 'fromDay' => fromDay, 'toDay' => toDay };
        Map<Id, Opportunity> found = new Map<Id, Opportunity>(read('Id IN (SELECT npe01__Opportunity__c FROM npe01__OppPayment__c '
            + 'WHERE npe01__Paid__c = true AND npe01__Payment_Date__c >= :fromDay AND npe01__Payment_Date__c <= :toDay)', binds, mode, fees));
        for (Opportunity o : read('IsWon = true AND CloseDate >= :fromDay AND CloseDate <= :toDay AND (npe01__Payments_Made__c = 0 OR npe01__Payments_Made__c = null)', binds, mode, fees))
            found.put(o.Id, o);
        List<Line> out = new List<Line>();
        for (Line l : lines(found.values(), fees)) if (l.receivedOn >= fromDay && l.receivedOn <= toDay) out.add(l);
        out.sort();
        return out;
    }

    /**
     * "Payments to sort": every payment that waits for staff, whatever its year, oldest first. The query leaves out records
     * already settled, so they don't use up the most one answer holds; asks() has the last word.
     */
    public static List<Line> waiting(AccessLevel mode) {
        List<Line> out = new List<Line>();
        for (Line l : lines(read('(Giving_History__c = null OR Giving_History__c = :part OR Amount = null OR Amount <= 0)',
                new Map<String, Object>{ 'part' => PART }, mode))) if (l.asks()) out.add(l);
        out.sort();
        return out;
    }

    /** Everything saved against one event's campaign, oldest first, with what still needs an answer. */
    public static List<Line> ofCampaigns(Set<Id> campaigns, AccessLevel mode) {
        List<Line> out = lines(read('CampaignId IN :campaigns', new Map<String, Object>{ 'campaigns' => campaigns }, mode));
        out.sort();
        return out;
    }

    /** True when there were more records than one answer holds. */
    public static Boolean truncated = false;

    static List<Opportunity> read(String wherePart, Map<String, Object> binds, AccessLevel mode) { return read(wherePart, binds, mode, false); }
    static List<Opportunity> read(String wherePart, Map<String, Object> binds, AccessLevel mode, Boolean fees) {
        Map<String, Object> b = binds.clone();
        b.put('fees', feeTypes());
        List<Opportunity> os = Database.queryWithBinds('SELECT ' + FIELDS + ' FROM Opportunity WHERE ' + wherePart + ALWAYS
            + 'AND RecordTypeId ' + (fees ? '' : 'NOT ') + 'IN :fees ORDER BY CloseDate DESC, Id DESC LIMIT ' + MAX_RECORDS, b, mode);
        if (os.size() >= MAX_RECORDS) truncated = true;
        return os;
    }

    static Set<Id> feeTypes() {
        Set<Id> out = new Set<Id>();
        Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName();
        for (String dev : WCF_AppDevelopment.NOT_GIFTS) if (rts.containsKey(dev)) out.add(rts.get(dev).getRecordTypeId());
        return out;
    }

    // ── finding a donor as someone types ────────────────────────────────────

    /** One donor that matches what was typed. */
    public class Found implements Comparable {
        public Id donor;
        public String name;
        public Boolean org;
        /** "Jupiter, FL": tells two donors with one name apart. */
        public String place;
        /** What matched: name, email or phone. */
        public String how = 'name';
        Integer rank;
        /** Best match first, then by name. */
        public Integer compareTo(Object other) {
            Found b = (Found) other;
            return rank != b.rank ? (rank > b.rank ? 1 : -1) : name.toLowerCase().compareTo(b.name.toLowerCase());
        }
    }

    /**
     * Donors for what someone has typed so far, by the same rules as WCF_AppViews.search: names from the 1st letter, a person's email and
     * phone from the 2nd, and always the start of a part, never the middle of one. It looks among the payments on record, not the Contacts,
     * so the imported contacts who never gave don't crowd out the people who did. Null when there is no letter or number to look for.
     */
    public static List<Found> find(String q, Integer most, AccessLevel mode) {
        String term = q == null ? '' : q.trim().normalizeSpace().toLowerCase();
        if (term.length() > 80 || !Pattern.matches('.*[\\p{L}\\p{N}].*', term)) return null;
        Boolean isPhone = Pattern.matches('[0-9 ()+./-]+', term), oneWord = term.length() >= 2 && !term.contains(' ');
        String digits = isPhone ? term.replaceAll('[^0-9]', '') : '';
        if (isPhone && (term.startsWith('+') || digits.length() > 4)) digits = digits.removeStart('1');   // the country's 1, as in WCF_AppViews.search
        List<String> words = term.split(' ');

        String person = 'npsp__Primary_Contact__r.', fields = 'Id, AccountId, Account.Name, Account.RecordType.DeveloperName, Account.BillingCity, Account.BillingState, npsp__Primary_Contact__c, '
            + person + 'Name, ' + person + 'LastName, ' + person + 'Email, ' + person + 'MailingCity, ' + person + 'MailingState';
        Map<String, Object> binds = new Map<String, Object>{ 'fees' => feeTypes() };
        List<String> named = new List<String>(), called = new List<String>();
        for (Integer i = 0; i < words.size(); i++) {
            String starts = WCF_AppViews.startsWith(words[i]);
            binds.put('w' + i, new List<String>{ starts, '% ' + starts, '%-' + starts });
            named.add(person + 'Name LIKE :w' + i);
            called.add('Account.Name LIKE :w' + i);
        }
        List<String> fits = new List<String>{ '(' + String.join(named, ' AND ') + ')',
            '((Account.RecordType.DeveloperName = \'Organization\' OR npsp__Primary_Contact__c = null) AND ' + String.join(called, ' AND ') + ')' };
        if (oneWord) { fits.add(person + 'Email LIKE :email'); binds.put('email', '%' + WCF_AppViews.startsWith(term)); }
        List<String> phones = new List<String>();
        if (digits.length() >= 2) {
            // Not every role may read phone numbers: searching by name works without them.
            if (Schema.SObjectType.Contact.fields.Phone.isAccessible()) phones.add('Phone');
            if (Schema.SObjectType.Contact.fields.MobilePhone.isAccessible()) phones.add('MobilePhone');
            binds.put('phone', '%' + String.join(digits.split(''), '%') + '%');
            for (String f : phones) { fields += ', ' + person + f; fits.add(person + f + ' LIKE :phone'); }
        }

        List<Found> out = new List<Found>();
        Set<Id> seen = new Set<Id>();
        for (Opportunity o : (List<Opportunity>) Database.queryWithBinds('SELECT ' + fields + ' FROM Opportunity WHERE (' + String.join(fits, ' OR ') + ')' + ALWAYS
                + 'AND RecordTypeId NOT IN :fees ORDER BY CloseDate DESC, Id DESC LIMIT ' + MAX_RECORDS, binds, mode)) {
            Found f = new Found();
            f.org = gaveAsOrg(o);
            f.donor = f.org ? o.AccountId : o.npsp__Primary_Contact__c;
            if (f.donor == null || !seen.add(f.donor)) continue;
            Contact c = f.org ? null : o.npsp__Primary_Contact__r;
            f.name = f.org ? o.Account.Name : c.Name;
            f.place = f.org ? placeOf(o.Account.BillingCity, o.Account.BillingState) : placeOf(c.MailingCity, c.MailingState);
            String low = f.name.toLowerCase();
            if (low.startsWith(term)) f.rank = 0;
            else if (c != null && c.LastName.toLowerCase().startsWith(term)) f.rank = 1;
            else if (startsWords(low, words)) f.rank = 2;
            else if (c != null && oneWord && c.Email != null && Pattern.compile('(^|[^\\p{L}\\p{N}])' + Pattern.quote(term)).matcher(c.Email.toLowerCase()).find()) { f.rank = 3; f.how = 'email'; }
            else if (c != null && startsPhone(c, phones, digits)) { f.rank = 3; f.how = 'phone'; }
            else continue;
            out.add(f);
        }
        out.sort();
        while (out.size() > most) out.remove(out.size() - 1);
        return out;
    }

    static String placeOf(String city, String region) {
        return String.isBlank(city) || String.isBlank(region) ? (String.isBlank(city) ? region : city) : city + ', ' + region;
    }
    /** Every word typed starts a part of the name. */
    static Boolean startsWords(String name, List<String> words) {
        for (String w : words) if (!name.startsWith(w) && !name.contains(' ' + w) && !name.contains('-' + w)) return false;
        return true;
    }
    /** The start of the whole number, of the last seven digits or of the last four. */
    static Boolean startsPhone(Contact c, List<String> phones, String digits) {
        for (String f : phones) {
            String n = (String) c.get(f);
            n = n == null ? '' : n.replaceAll('[^0-9]', '').right(10);
            if (n.startsWith(digits) || n.right(7).startsWith(digits) || n.right(4).startsWith(digits)) return true;
        }
        return false;
    }

    // ── from records to lines ───────────────────────────────────────────────

    static List<Line> lines(List<Opportunity> os) { return lines(os, false); }
    static List<Line> lines(List<Opportunity> os, Boolean fees) {
        Map<Id, Back> backs = Test.isRunningTest() && testBack != null ? testBack : new Tracker().read(new Map<Id, Opportunity>(os));
        List<Line> out = new List<Line>();
        for (Opportunity o : os) {
            Back back = backs.containsKey(o.Id) ? backs.get(o.Id) : new Back();
            // The tracker follows the donation forms only. For a fee, staff record what was given back as a payment below zero.
            if (fees) back.refunded = Math.max(back.refunded, givenBack(o));
            out.addAll(linesOf(o, back));
        }
        return out;
    }

    /** What staff recorded as given back on one record: its paid payments below zero, as an amount above zero. */
    static Decimal givenBack(Opportunity o) {
        Decimal sum = 0;
        for (npe01__OppPayment__c p : o.npe01__OppPayment__r)
            if (p.npe01__Paid__c == true && p.npe01__Written_Off__c != true && p.npe01__Payment_Amount__c != null && p.npe01__Payment_Amount__c < 0) sum -= p.npe01__Payment_Amount__c;
        return sum;
    }

    static List<Line> linesOf(Opportunity o, Back back) {
        List<Line> out = new List<Line>();
        Boolean anyPayment = false;
        for (npe01__OppPayment__c p : o.npe01__OppPayment__r) {
            if (p.npe01__Written_Off__c == true) continue;
            anyPayment = true;
            if (p.npe01__Paid__c != true || p.npe01__Payment_Amount__c == null || p.npe01__Payment_Amount__c <= 0) continue;
            Line l = base(o, back);
            l.receivedOn = p.npe01__Payment_Date__c == null ? o.CloseDate : p.npe01__Payment_Date__c;
            l.amount = p.npe01__Payment_Amount__c;
            out.add(l);
        }
        if (out.isEmpty()) {
            Line l = base(o, back);
            l.receivedOn = o.CloseDate;
            if (l.inKind) { out.add(l); return out; }
            if (o.Amount == null || o.Amount <= 0) l.problem = NO_AMOUNT;
            else if (anyPayment) l.problem = NOT_PAID;
            else l.amount = o.Amount;
            out.add(l);
            if (l.problem != null) return out;
        }
        // In-kind gifts are described, never priced: the donor values them, not WCF.
        if (out[0].inKind) {
            Line only = out[0];
            only.amount = 0;
            return new List<Line>{ only };
        }
        if (back.disputed) for (Line l : out) { l.problem = DISPUTED; }
        else if (back.unconfirmed) for (Line l : out) { l.problem = UNCONFIRMED; }
        // Money given back comes off the latest payment first.
        Decimal owed = back.refunded;
        for (Integer i = out.size() - 1; i >= 0 && owed > 0; i--) {
            Decimal off = Math.min(owed, out[i].amount);
            out[i].amount -= off;
            out[i].refunded = off;
            owed -= off;
            if (out[i].amount <= 0 && out[i].problem == null) out[i].problem = REFUNDED;
        }
        // What they got in return is counted once, against the earliest money.
        Decimal got = o.Value_In_Return__c == null || out[0].what != PART ? 0 : o.Value_In_Return__c;
        for (Line l : out) {
            if (got <= 0) break;
            l.value = Math.min(got, l.amount);
            got -= l.value;
        }
        return out;
    }

    /** True when an organization gave it, not a person. */
    static Boolean gaveAsOrg(Opportunity o) {
        return o.Account != null && (o.npsp__Primary_Contact__c == null || (o.Account.RecordType != null && o.Account.RecordType.DeveloperName == 'Organization'));
    }

    static Line base(Opportunity o, Back back) {
        Line l = new Line();
        l.giftId = o.Id;
        l.recordName = o.Name;
        l.contactId = o.npsp__Primary_Contact__c;
        l.contactName = o.npsp__Primary_Contact__r == null ? null : o.npsp__Primary_Contact__r.Name;
        l.accountId = o.AccountId;
        l.accountName = o.Account == null ? null : o.Account.Name;
        l.org = gaveAsOrg(o);
        String type = o.RecordType == null ? null : o.RecordType.DeveloperName;
        l.inKind = type == IN_KIND;
        l.recurring = o.npe03__Recurring_Donation__c != null;
        l.kind = l.recurring ? 'Recurring gift' : (type == null || type == 'Donation' ? 'Gift' : o.RecordType.Name);
        l.description = l.inKind && o.npsp__In_Kind_Description__c != null ? o.npsp__In_Kind_Description__c.stripHtmlTags().normalizeSpace().left(300) : null;
        l.campaign = o.Campaign == null ? null : o.Campaign.Name;
        l.campaignId = o.CampaignId;
        l.website = back.tracked || String.isNotBlank(o.Stripe_Payment_Intent_ID__c) || String.isNotBlank(o.Stripe_Charge_ID__c);
        l.doNotThank = o.npsp__Acknowledgment_Status__c == 'Do Not Acknowledge';
        l.what = whatIs(o, back.tracked);
        l.bucket = bucketOf(o, back.tracked);
        l.answered = String.isNotBlank(o.Giving_History__c) && l.what != CHECK;
        return l;
    }

    @TestVisible static String whatIs(Opportunity o, Boolean fromDonationForm) {
        String type = o.RecordType == null ? 'Donation' : o.RecordType.DeveloperName;
        if (String.isNotBlank(o.Giving_History__c)) {
            // A part gift needs to say what the donor got back, or their history would overstate the gift.
            Boolean valued = o.Value_In_Return__c != null && o.Value_In_Return__c > 0;
            return o.Giving_History__c == PART && (!valued || type == IN_KIND) ? CHECK : o.Giving_History__c;
        }
        // NPSP keeps Fair Market Value for in-kind gifts. On anything else nobody can tell what it was meant to say.
        if (type != IN_KIND && o.npsp__Fair_Market_Value__c != null && o.npsp__Fair_Market_Value__c > 0) return CHECK;
        if (fromDonationForm || o.npe03__Recurring_Donation__c != null) return GIFT;
        if (SURE_TYPES.contains(type)) return GIFT;
        if (type != 'Donation') return CHECK;
        return !looksLikeEvent(o) && words(o).contains('donation') ? GIFT : CHECK;
    }

    /**
     * Where a payment belongs in a total. Unlike whatIs, a likely event ticket counts as an event before staff confirm it,
     * so this is for sums on a staff page, never for what a donor is told. The query needs the fields in FIELDS.
     */
    public static String bucketOf(Opportunity o, Boolean fromDonationForm) {
        String found = whatIs(o, fromDonationForm);
        if (found == PART) return PARTS;
        if (found == NOT_GIFT) return EVENTS;
        if (found == GIFT) return o.RecordType != null && o.RecordType.DeveloperName == 'Grant' ? GRANTS : GIFTS;
        return looksLikeEvent(o) ? EVENTS : UNSORTED;
    }

    static Boolean looksLikeEvent(Opportunity o) {
        return (o.Campaign != null && o.Campaign.RecordType != null && o.Campaign.RecordType.DeveloperName == 'Event') || EVENT_WORDS.matcher(words(o)).matches();
    }
    static String words(Opportunity o) {
        return ((o.Name == null ? '' : o.Name) + ' ' + (o.Campaign == null || o.Campaign.Name == null ? '' : o.Campaign.Name)).toLowerCase().normalizeSpace();
    }

    // ── the website donation tracker (not in every org) ─────────────────────

    public class Back {
        public Boolean tracked = false;
        public Boolean disputed = false;
        /** The donation form saved it as paid, and Stripe hasn't said so. */
        public Boolean unconfirmed = false;
        public Decimal refunded = 0;
    }
    @TestVisible static Map<Id, Back> testBack;

    /**
     * Refunds, disputes and unconfirmed payments for gifts the caller has already read. Without sharing and in system mode,
     * because leaving out a refund would overstate what someone gave: it hands back four facts per gift and nothing else
     * from the tracker.
     */
    without sharing class Tracker {
        Map<Id, Back> read(Map<Id, Opportunity> found) {
            Map<Id, Back> out = new Map<Id, Back>();
            Set<Id> gifts = found.keySet();
            if (gifts.isEmpty() || Type.forName('WCF_Donation__c') == null) return out;
            for (SObject d : Database.queryWithBinds('SELECT Opportunity__c, Status__c, Amount__c, Refunded_Amount__c FROM WCF_Donation__c WHERE Opportunity__c IN :gifts',
                    new Map<String, Object>{ 'gifts' => gifts }, AccessLevel.SYSTEM_MODE)) {
                Id g = (Id) d.get('Opportunity__c');
                if (!out.containsKey(g)) out.put(g, new Back());
                Back b = out.get(g);
                b.tracked = true;
                String st = (String) d.get('Status__c');
                if (st == 'Disputed') b.disputed = true;
                if (st == 'Refunded' || st == 'Partly refunded') {
                    Decimal r = (Decimal) d.get('Refunded_Amount__c');
                    b.refunded += r != null ? r : (st == 'Refunded' && d.get('Amount__c') != null ? (Decimal) d.get('Amount__c') : 0);
                }
            }
            unconfirmed(found, out);
            return out;
        }
        /** Not linked to its gift yet (WCF_Donations links it once Stripe confirms), so it is matched on Stripe's own numbers. */
        void unconfirmed(Map<Id, Opportunity> found, Map<Id, Back> out) {
            Map<String, Id> byNumber = new Map<String, Id>();
            for (Opportunity o : found.values()) {
                if (o.Stripe_Payment_Intent_ID__c != null) byNumber.put(o.Stripe_Payment_Intent_ID__c, o.Id);
                if (o.Stripe_Charge_ID__c != null) byNumber.put(o.Stripe_Charge_ID__c, o.Id);
            }
            if (byNumber.isEmpty()) return;
            for (SObject d : Database.queryWithBinds('SELECT Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c FROM WCF_Donation__c WHERE Status__c = \'Check Stripe\' '
                    + 'AND (Stripe_Payment_Intent_ID__c IN :numbers OR Stripe_Charge_ID__c IN :numbers)',
                    new Map<String, Object>{ 'numbers' => byNumber.keySet() }, AccessLevel.SYSTEM_MODE)) {
                Id g = byNumber.get((String) d.get('Stripe_Payment_Intent_ID__c'));
                if (g == null) g = byNumber.get((String) d.get('Stripe_Charge_ID__c'));
                if (g == null) continue;
                if (!out.containsKey(g)) out.put(g, new Back());
                out.get(g).tracked = true;
                out.get(g).unconfirmed = true;
            }
        }
    }

    // ── a donor's history, as the app shows it ──────────────────────────────

    /** What the donor may see: gifts and part gifts, and goods they donated. Nothing that waits for an answer. */
    public static List<Object> donorLines(List<Line> all) {
        List<Object> out = new List<Object>();
        for (Line l : all) {
            Boolean goods = l.inKind && l.what == GIFT;
            if (!goods && !l.counts()) continue;
            out.add(new Map<String, Object>{
                'on' => day(l.receivedOn), 'kind' => l.kind, 'amount' => l.amount, 'refunded' => l.refunded,
                'part' => !goods && l.what == PART, 'value' => l.value, 'goods' => goods, 'description' => goods ? l.description : null
            });
        }
        return out;
    }

    /** "100 Main St", "Apt 4", "Jupiter, FL 33458". */
    public static List<String> addressLines(String street, String city, String region, String postal) {
        List<String> out = new List<String>();
        if (String.isNotBlank(street)) for (String l : street.split('\\r?\\n')) if (String.isNotBlank(l)) out.add(l.trim());
        String tail = ((String.isBlank(region) ? '' : region.trim()) + ' ' + (String.isBlank(postal) ? '' : postal.trim())).trim();
        String last = String.isBlank(city) ? tail : (tail == '' ? city.trim() : city.trim() + ', ' + tail);
        if (String.isNotBlank(last)) out.add(last);
        return out;
    }

    public static String day(Date d) { return d == null ? null : String.valueOf(d); }
}
