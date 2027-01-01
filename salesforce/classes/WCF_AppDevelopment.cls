/**
 * WCF_AppDevelopment: the Development and Donor Geography pages of the WCF web app, called AS THE SIGNED-IN STAFF
 * USER. Only staff holding the WCF_Development custom permission (permission set WCF_Development) get an answer;
 * everyone else gets 403 {"error":"not_allowed"}. Read only: nothing here changes a record or writes to Mailchimp.
 *
 *   GET .../wcfapp/v1/development/access              { allowed: true } (the app asks before it reads the website shop)
 *   GET .../wcfapp/v1/development/overview            gifts (NPSP), who gave them, recurring donations, lapsed donors
 *   GET .../wcfapp/v1/development/signups             newsletter sign-ups from Mailchimp, as counts (WCF_MailchimpApi)
 *   GET .../wcfapp/v1/development/geography?months=12|24   donors by state and by 5-digit ZIP, counts and totals only
 *   GET .../wcfapp/v1/development/grants              grant pipeline: open grants, awards, deliverables due
 *   GET .../wcfapp/v1/development/outcomes?period=ytd|last-year|12m|all   the funder outcome report: counts only
 *
 * Gifts, donors and grants are read "with sharing" and USER_MODE, so each person sees what Salesforce lets them see;
 * a block the user can't read comes back { "available": false }. The funder outcome report counts program records
 * WITHOUT sharing (Outcomes, below), because development staff need the totals without access to anyone's program
 * records: it returns whole-number counts and nothing else, never a name, an Id, a date of a person, a score or money.
 *
 * Rules (Seth, Dec 21 2026):
 *  - A gift is a won Opportunity that is not a service dog application fee and not a ZZTEST record. Since Dec 23 2026
 *    WCF_Giving decides which of those are gifts (event tickets, golf teams and registrations are saved as donations too),
 *    and only money received counts, on the day it came in, less refunds. A part gift counts for the part that was given.
 *  - Contacts from the October 2026 bulk import (created Oct 23-27 2026 with no Lead Source) are never used for
 *    marketing: the lapsed-donor list leaves them out, along with deceased and do-not-contact donors.
 *  - The donor map works from donors (people with a gift), never from all Contacts, and its finest level is a 5-digit
 *    ZIP code sent to the app's server, which turns it into county counts. No street addresses, no pins.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/* (Salesforce picks the longest pattern that matches).
 * Contract mirrored in the app's worker/development.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/development/*')
global with sharing class WCF_AppDevelopment {
    public static final String PERMISSION = 'WCF_Development';
    /** Opportunity record types that are fees, not gifts. */
    public static final Set<String> NOT_GIFTS = new Set<String>{ 'Service_Dog_Application_Fee' };
    /** The October 2026 Contact import: Oct 23-27 2026, Eastern time. */
    public static final DateTime IMPORT_FROM = DateTime.newInstanceGmt(2026, 10, 23, 4, 0, 0);
    public static final DateTime IMPORT_TO = DateTime.newInstanceGmt(2026, 10, 28, 4, 0, 0);
    /** Before WCF's first gift on record. */
    static final Date FIRST_DAY = Date.newInstance(2000, 1, 1);
    static final Integer RECENT_DAYS = 30;
    static final Integer LIST_ROWS = 50;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!allowed()) { send(403, err('not_allowed')); return; }
            String r = route(req.requestURI);
            Map<String, String> p = req.params == null ? new Map<String, String>() : req.params;
            if (r == 'access' && p.isEmpty()) { send(200, new Map<String, Object>{ 'allowed' => true }); return; }
            if (r == 'overview' && p.isEmpty()) { send(200, overview()); return; }
            if (r == 'signups' && p.isEmpty()) { send(200, signups()); return; }
            if (r == 'grants' && p.isEmpty()) { send(200, grants()); return; }
            if (r == 'geography') {
                String m = p.get('months');
                if (p.size() != 1 || (m != '12' && m != '24')) { send(400, err('bad_request')); return; }
                send(200, geography(Integer.valueOf(m)));
                return;
            }
            if (r == 'outcomes') {
                String period = p.get('period');
                if (p.size() != 1 || !PERIODS.contains(period)) { send(400, err('bad_request')); return; }
                send(200, new Outcomes().report(period));
                return;
            }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppDevelopment GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** The WCF_Development custom permission, from the WCF_Development permission set. */
    public static Boolean allowed() { return FeatureManagement.checkPermission(PERMISSION); }

    // ── Gifts, recurring donations, lapsed donors ───────────────────────────

    public static Map<String, Object> overview() {
        Date today = WCF_AppApi.todayEt();
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(today) };
        GiftSummary summary = new GiftSummary(today);
        Donors donors = new Donors(today);
        Lapsed lapsed = new Lapsed(today);
        try {
            // Every gift on record, so a donor's first gift is really their first.
            List<WCF_Giving.Line> lines = WCF_Giving.between(FIRST_DAY, today, AccessLevel.USER_MODE);
            scan(lines, new List<GiftVisitor>{ summary, donors, lapsed });
            for (WCF_Giving.Line l : lines) if (l.asks()) lapsed.hold(l);
            Map<String, Object> gifts = summary.result(WCF_Giving.truncated);
            gifts.put('unsorted', unsorted());
            gifts.put('thanksToDo', thanksToDo());
            out.put('gifts', gifts);
            out.put('donors', donors.result());
            out.put('lapsed', lapsed.result());
        } catch (Exception e) {
            for (String block : new List<String>{ 'gifts', 'donors', 'lapsed' }) out.put(block, new Map<String, Object>{ 'available' => false });
        }
        try {
            out.put('recurring', recurring(today));
        } catch (Exception e) {
            out.put('recurring', new Map<String, Object>{ 'available' => false });
        }
        return out;
    }

    /** Something that looks at each amount given once: the gift's record, and the money that came in on it. */
    public interface GiftVisitor { void visit(Opportunity o, WCF_Giving.Line l); }

    /** Gifts and grants received in [fromDate, toDate], newest first. Returns true when there were more than one answer holds. */
    public static Boolean scanGifts(Date fromDate, Date toDate, List<GiftVisitor> visitors) {
        scan(WCF_Giving.between(fromDate, toDate, AccessLevel.USER_MODE), visitors);
        return WCF_Giving.truncated;
    }

    /** Hands each gift of money among these lines (oldest first, as WCF_Giving sorts them) to every visitor, newest first. */
    static void scan(List<WCF_Giving.Line> lines, List<GiftVisitor> visitors) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Giving.Line l : lines) if (l.counts() && l.giftPart() > 0) ids.add(l.giftId);
        Map<Id, Opportunity> gifts = new Map<Id, Opportunity>([SELECT Id, RecordType.Name, Campaign.Name, AccountId,
                Account.Name, Account.RecordType.DeveloperName, Account.BillingState, Account.BillingPostalCode, Account.BillingCountry,
                npsp__Primary_Contact__c, npsp__Primary_Contact__r.Name, npsp__Primary_Contact__r.CreatedDate,
                npsp__Primary_Contact__r.LeadSource, npsp__Primary_Contact__r.npsp__Deceased__c, npsp__Primary_Contact__r.npsp__Do_Not_Contact__c,
                npsp__Primary_Contact__r.MailingState, npsp__Primary_Contact__r.MailingPostalCode, npsp__Primary_Contact__r.MailingCountry
            FROM Opportunity WHERE Id IN :ids WITH USER_MODE]);
        for (Integer i = lines.size() - 1; i >= 0; i--) {
            WCF_Giving.Line l = lines[i];
            if (!l.counts() || l.giftPart() <= 0 || !gifts.containsKey(l.giftId)) continue;
            for (GiftVisitor v : visitors) v.visit(gifts.get(l.giftId), l);
        }
    }

    /** Payments to sort, the same list WCF_AppGiving shows: whatever their year, and in none of the totals here. */
    static Map<String, Object> unsorted() {
        List<WCF_Giving.Line> waiting = WCF_Giving.waiting(AccessLevel.USER_MODE);
        Decimal amount = 0;
        for (WCF_Giving.Line l : waiting) amount += l.amount;
        return new Map<String, Object>{ 'count' => waiting.size(), 'amount' => amount };
    }

    /** How many wait on the Thank-yous list, which follows the thank-you rules. null when this user can't read it. */
    static Integer thanksToDo() {
        try {
            return Database.countQueryWithBinds('SELECT COUNT() FROM WCF_Donor_Thanks__c WHERE Status__c IN :open',
                new Map<String, Object>{ 'open' => new Set<String>{ WCF_Thanks.TODO, WCF_Thanks.FAILED } }, AccessLevel.USER_MODE);
        } catch (System.QueryException e) {
            return null;
        }
    }

    /** Totals for this year, last year and the last 30 days; the last 12 months by month, by type and by campaign. */
    public class GiftSummary implements GiftVisitor {
        Date today, yearStart, lastYearStart, lastYearSameDay, chartFrom, recentFrom;
        Tally ytd = new Tally(), lastYtd = new Tally(), lastYear = new Tally(), recent = new Tally();
        List<String> monthKeys = new List<String>();
        Map<String, Tally> months = new Map<String, Tally>();
        Map<String, Tally> types = new Map<String, Tally>();
        Map<String, Tally> campaigns = new Map<String, Tally>();
        List<Object> recentRows = new List<Object>();

        public GiftSummary(Date today) {
            this.today = today;
            yearStart = Date.newInstance(today.year(), 1, 1);
            lastYearStart = yearStart.addYears(-1);
            lastYearSameDay = today.addYears(-1);
            chartFrom = Date.newInstance(today.year(), today.month(), 1).addMonths(-11);
            recentFrom = today.addDays(-RECENT_DAYS + 1);
            for (Date m = chartFrom; m <= today; m = m.addMonths(1)) {
                monthKeys.add(monthKey(m));
                months.put(monthKey(m), new Tally());
            }
        }

        public void visit(Opportunity o, WCF_Giving.Line l) {
            Decimal amt = l.giftPart();
            String donor = donorKey(o);
            Date d = l.receivedOn;
            String type = l.kind;
            if (d >= yearStart) ytd.add(amt, donor);
            if (d >= chartFrom) {
                if (!types.containsKey(type)) types.put(type, new Tally());
                types.get(type).add(amt, donor);
                String c = o.Campaign == null || String.isBlank(o.Campaign.Name) ? 'No campaign' : o.Campaign.Name;
                if (!campaigns.containsKey(c)) campaigns.put(c, new Tally());
                campaigns.get(c).add(amt, donor);
            }
            if (d >= lastYearStart && d < yearStart) lastYear.add(amt, donor);
            if (d >= lastYearStart && d <= lastYearSameDay) lastYtd.add(amt, donor);
            if (months.containsKey(monthKey(d))) months.get(monthKey(d)).add(amt, donor);
            if (d >= recentFrom) {
                recent.add(amt, donor);
                if (recentRows.size() < LIST_ROWS) recentRows.add(new Map<String, Object>{
                    'id' => o.Id, 'date' => ymd(d), 'donor' => donorName(o), 'donorId' => donorId(o), 'amount' => amt, 'type' => type,
                    'campaign' => o.Campaign == null ? null : o.Campaign.Name,
                    'recurring' => l.recurring
                });
            }
        }

        public Map<String, Object> result(Boolean truncated) {
            List<Object> monthRows = new List<Object>();
            for (String k : monthKeys) monthRows.add(months.get(k).row('month', k));
            List<Object> typeRows = topRows(types, 'type', 20);
            List<Object> campaignRows = topRows(campaigns, 'campaign', 8);
            return new Map<String, Object>{
                'available' => true, 'truncated' => truncated,
                'yearToDate' => ytd.summary(), 'lastYearToDate' => lastYtd.summary(), 'lastYear' => lastYear.summary(),
                'recent' => recent.summary(), 'recentDays' => RECENT_DAYS,
                'months' => monthRows, 'types' => typeRows, 'campaigns' => campaignRows,
                'recentGifts' => recentRows
            };
        }
    }

    /** Gift sizes, by the least each band holds. */
    static final List<Integer> SIZES = new List<Integer>{ 0, 50, 100, 250, 500, 1000, 5000 };
    static final Integer TOP_DONORS = 10;

    /** Who gave in the last 12 months: new or back again, how much at a time, and how much comes from the largest donors. */
    public class Donors implements GiftVisitor {
        Date fromDay;
        List<String> monthKeys = new List<String>();
        Map<String, Set<String>> gaveIn = new Map<String, Set<String>>();
        Map<String, DonorRow> byDonor = new Map<String, DonorRow>();
        Map<Integer, Tally> bySize = new Map<Integer, Tally>();
        List<Decimal> amounts = new List<Decimal>();
        Tally recurring = new Tally();

        public Donors(Date today) {
            fromDay = Date.newInstance(today.year(), today.month(), 1).addMonths(-11);
            for (Date m = fromDay; m <= today; m = m.addMonths(1)) { monthKeys.add(monthKey(m)); gaveIn.put(monthKey(m), new Set<String>()); }
            for (Integer s : SIZES) bySize.put(s, new Tally());
        }

        public void visit(Opportunity o, WCF_Giving.Line l) {
            String k = donorKey(o);
            if (!byDonor.containsKey(k)) byDonor.put(k, new DonorRow(o));
            DonorRow row = byDonor.get(k);
            row.first = l.receivedOn; // newest first, so the last one seen is the first they gave
            if (l.receivedOn < fromDay) return;
            Decimal amt = l.giftPart();
            row.amount += amt;
            row.gifts++;
            amounts.add(amt);
            Integer band = 0;
            for (Integer s : SIZES) if (amt >= s) band = s;
            bySize.get(band).add(amt, k);
            if (l.recurring) recurring.add(amt, k);
            gaveIn.get(monthKey(l.receivedOn)).add(k);
        }

        public Map<String, Object> result() {
            List<DonorRow> gave = new List<DonorRow>();
            Integer fresh = 0, again = 0;
            Decimal total = 0;
            for (DonorRow d : byDonor.values()) {
                if (d.gifts == 0) continue;
                gave.add(d);
                total += d.amount;
                if (d.first >= fromDay) fresh++;
                if (d.gifts > 1) again++;
            }
            gave.sort();
            List<Object> top = new List<Object>();
            Decimal topAmount = 0;
            for (Integer i = 0; i < gave.size() && i < TOP_DONORS; i++) { top.add(gave[i].toMap()); topAmount += gave[i].amount; }
            List<Object> months = new List<Object>();
            for (String m : monthKeys) {
                Integer newHere = 0;
                for (String k : gaveIn.get(m)) if (monthKey(byDonor.get(k).first) == m) newHere++;
                months.add(new Map<String, Object>{ 'month' => m, 'fresh' => newHere, 'back' => gaveIn.get(m).size() - newHere });
            }
            List<Object> bands = new List<Object>(); // not "sizes": Apex would read it as SIZES
            for (Integer s : SIZES) bands.add(bySize.get(s).row('least', String.valueOf(s)));
            amounts.sort();
            Integer n = amounts.size();
            Decimal middle = n == 0 ? 0 : (Math.mod(n, 2) == 1 ? amounts[n / 2] : (amounts[n / 2 - 1] + amounts[n / 2]) / 2);
            return new Map<String, Object>{
                'available' => true, 'from' => ymd(fromDay), 'donors' => gave.size(), 'gifts' => n, 'amount' => total,
                'fresh' => fresh, 'again' => again, 'typical' => middle, 'largest' => n == 0 ? 0 : amounts[n - 1],
                'recurring' => recurring.summary(), 'months' => months, 'sizes' => bands, 'top' => top, 'topAmount' => topAmount
            };
        }
    }

    public class DonorRow implements Comparable {
        public Opportunity o;
        public Date first;
        public Decimal amount = 0;
        public Integer gifts = 0;
        public DonorRow(Opportunity o) { this.o = o; }
        public Integer compareTo(Object other) {
            Decimal b = ((DonorRow) other).amount;
            return amount == b ? 0 : (amount > b ? -1 : 1);
        }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{ 'donor' => donorName(o), 'donorId' => donorId(o), 'amount' => amount, 'gifts' => gifts, 'since' => ymd(first) };
        }
    }

    /**
     * Lapsed = gave in the 12 months before last (months 13-24) and nothing in the last 12 months. Counts include
     * everyone; the list leaves out the October 2026 import, deceased and do-not-contact donors, and says how many.
     * A donor with a payment from the last 12 months under Payments to sort has not stopped as far as anyone knows, so they
     * are neither counted nor listed until someone says what it was (Seth, Dec 28 2026); "waiting" says how many.
     * Gifts arrive newest first, so a donor whose first gift seen is more than a year old has given nothing since.
     */
    public class Lapsed implements GiftVisitor {
        Date yearAgo, twoYearsAgo;
        Set<String> recentDonors = new Set<String>(), priorDonors = new Set<String>();
        Map<String, Decimal> priorAmount = new Map<String, Decimal>();
        Map<String, LapsedRow> lastGift = new Map<String, LapsedRow>();

        /** Donors with a payment nobody has sorted yet, received in the last 12 months. */
        Set<String> unsure = new Set<String>();

        public Lapsed(Date today) { yearAgo = today.addMonths(-12); twoYearsAgo = today.addMonths(-24); }

        public void visit(Opportunity o, WCF_Giving.Line l) {
            String k = donorKey(o);
            if (l.receivedOn > yearAgo) { recentDonors.add(k); return; }
            if (l.receivedOn <= twoYearsAgo) return;
            priorDonors.add(k);
            priorAmount.put(k, (priorAmount.containsKey(k) ? priorAmount.get(k) : 0) + l.giftPart());
            if (!recentDonors.contains(k) && !lastGift.containsKey(k)) lastGift.put(k, new LapsedRow(o, l));
        }

        public void hold(WCF_Giving.Line l) {
            if (l.receivedOn > yearAgo) unsure.add(l.accountId != null ? l.accountId : (l.contactId != null ? l.contactId : l.giftId)); // as donorKey
        }

        public Map<String, Object> result() {
            Integer retained = 0, newOrReturning = 0, leftOff = 0, waiting = 0;
            for (String k : priorDonors) if (recentDonors.contains(k)) retained++;
            for (String k : recentDonors) if (!priorDonors.contains(k)) newOrReturning++;
            List<LapsedRow> rows = new List<LapsedRow>();
            for (String k : lastGift.keySet()) {
                if (unsure.contains(k)) { waiting++; continue; }
                LapsedRow row = lastGift.get(k);
                if (!listable(row.o)) { leftOff++; continue; }
                row.prior = priorAmount.get(k);
                rows.add(row);
            }
            rows.sort();
            List<Object> shown = new List<Object>();
            for (Integer i = 0; i < rows.size() && i < LIST_ROWS; i++) shown.add(rows[i].toMap());
            return new Map<String, Object>{
                'available' => true, 'count' => lastGift.size() - waiting, 'waiting' => waiting, 'leftOff' => leftOff, 'rows' => shown,
                'priorDonors' => priorDonors.size(), 'retained' => retained, 'newOrReturning' => newOrReturning
            };
        }
    }

    /** May this donor appear on a list staff use to reach out? Not the October 2026 import, deceased or do-not-contact. */
    public static Boolean listable(Opportunity o) {
        Contact c = o.npsp__Primary_Contact__r;
        if (c == null) return true; // an organization gift with no contact person
        if (c.npsp__Deceased__c == true || c.npsp__Do_Not_Contact__c == true) return false;
        return !fromOctoberImport(c.CreatedDate, c.LeadSource);
    }
    public static Boolean fromOctoberImport(DateTime created, String leadSource) {
        return created != null && created >= IMPORT_FROM && created < IMPORT_TO && String.isBlank(leadSource);
    }

    public class LapsedRow implements Comparable {
        public Opportunity o;
        public WCF_Giving.Line last;
        public Decimal prior = 0;
        public LapsedRow(Opportunity o, WCF_Giving.Line last) { this.o = o; this.last = last; }
        public Integer compareTo(Object other) {
            Decimal b = ((LapsedRow) other).prior;
            return prior == b ? 0 : (prior > b ? -1 : 1);
        }
        public Map<String, Object> toMap() {
            return new Map<String, Object>{
                'donor' => donorName(o), 'donorId' => donorId(o), 'lastGiftOn' => ymd(last.receivedOn),
                'lastGift' => last.giftPart(), 'priorYear' => prior
            };
        }
    }

    static Map<String, Object> recurring(Date today) {
        Date endedFrom = today.addDays(-90);
        Date monthStart = Date.newInstance(today.year(), today.month(), 1);
        List<npe03__Recurring_Donation__c> rds = [SELECT Id, npe03__Amount__c, npe03__Installment_Period__c, npsp__InstallmentFrequency__c,
                npsp__Status__c, npsp__ClosedReason__c, npe03__Last_Payment_Date__c, npe03__Next_Payment_Date__c,
                npe03__Date_Established__c, npsp__EndDate__c, Stripe_Failed_Payment_Count__c,
                npe03__Contact__r.Name, npe03__Organization__r.Name
            FROM npe03__Recurring_Donation__c
            WHERE (npsp__Status__c IN ('Active', 'Lapsed', 'Paused') OR (npsp__Status__c = 'Closed' AND npsp__EndDate__c >= :endedFrom))
                AND (NOT Name LIKE '%ZZTEST%')
            WITH USER_MODE ORDER BY npe03__Date_Established__c DESC LIMIT 2000];
        Integer active = 0, newThisMonth = 0;
        Decimal monthly = 0;
        List<Object> attention = new List<Object>(), ended = new List<Object>();
        for (npe03__Recurring_Donation__c r : rds) {
            String who = r.npe03__Contact__r != null ? r.npe03__Contact__r.Name : (r.npe03__Organization__r != null ? r.npe03__Organization__r.Name : 'Unknown donor');
            Integer failed = r.Stripe_Failed_Payment_Count__c == null ? 0 : r.Stripe_Failed_Payment_Count__c.intValue();
            Map<String, Object> row = new Map<String, Object>{
                'id' => r.Id, 'donor' => who, 'amount' => r.npe03__Amount__c == null ? 0 : r.npe03__Amount__c,
                'schedule' => schedule(r.npe03__Installment_Period__c, r.npsp__InstallmentFrequency__c),
                'status' => r.npsp__Status__c, 'reason' => r.npsp__ClosedReason__c, 'failedPayments' => failed,
                'lastPaidOn' => ymd(r.npe03__Last_Payment_Date__c), 'nextOn' => ymd(r.npe03__Next_Payment_Date__c),
                'endedOn' => ymd(r.npsp__EndDate__c)
            };
            if (r.npsp__Status__c == 'Active') {
                active++;
                monthly += perMonth(r.npe03__Amount__c, r.npe03__Installment_Period__c, r.npsp__InstallmentFrequency__c);
                if (r.npe03__Date_Established__c != null && r.npe03__Date_Established__c >= monthStart) newThisMonth++;
                if (failed > 0 && attention.size() < LIST_ROWS) attention.add(row);
            } else if (r.npsp__Status__c == 'Closed') {
                if (ended.size() < LIST_ROWS) ended.add(row);
            } else if (attention.size() < LIST_ROWS) {
                attention.add(row); // Lapsed or Paused
            }
        }
        return new Map<String, Object>{
            'available' => true, 'active' => active, 'monthlyValue' => monthly.setScale(2), 'newThisMonth' => newThisMonth,
            'attention' => attention, 'ended' => ended, 'endedDays' => 90
        };
    }

    /** What one installment is worth a month. */
    public static Decimal perMonth(Decimal amount, String period, Decimal frequency) {
        if (amount == null) return 0;
        Decimal every = frequency == null || frequency <= 0 ? 1 : frequency;
        if (period == 'Yearly') return amount / (12 * every);
        if (period == 'Weekly') return amount * 52 / 12 / every;
        if (period == '1st and 15th') return amount * 2;
        return amount / every; // Monthly
    }
    static String schedule(String period, Decimal frequency) {
        Integer every = frequency == null || frequency <= 1 ? 1 : frequency.intValue();
        if (period == '1st and 15th') return 'Twice a month';
        if (period == 'Yearly') return every == 1 ? 'Yearly' : 'Every ' + every + ' years';
        if (period == 'Weekly') return every == 1 ? 'Weekly' : 'Every ' + every + ' weeks';
        return every == 1 ? 'Monthly' : 'Every ' + every + ' months';
    }

    // ── Newsletter sign-ups (Mailchimp, through WCF's existing connection) ──

    public static Map<String, Object> signups() {
        Date today = WCF_AppApi.todayEt();
        Date fromDate = Date.newInstance(today.year(), today.month(), 1).addMonths(-11);
        String listPath = '/lists/' + WCF_MailchimpApi.LIST_ID;
        try {
            Map<String, Object> stats = mc(listPath + '?fields=stats.member_count,stats.unsubscribe_count,stats.cleaned_count');
            // The list's daily totals, newest first: counts only, no member records. Reading members took 10+ seconds per 1,000.
            Map<String, Object> activity = mc(listPath + '/activity?count=' + ACTIVITY_DAYS
                + '&fields=activity.day,activity.subs,activity.other_adds,activity.unsubs');
            if (stats == null || activity == null) return new Map<String, Object>{ 'available' => false };

            List<String> keys = new List<String>();
            Map<String, Integer> signupsBy = new Map<String, Integer>(), addedBy = new Map<String, Integer>(), leftBy = new Map<String, Integer>();
            for (Date m = fromDate; m <= today; m = m.addMonths(1)) {
                String k = monthKey(m);
                keys.add(k);
                signupsBy.put(k, 0); addedBy.put(k, 0); leftBy.put(k, 0);
            }
            Integer signedUp = 0, added = 0, unsubscribed = 0;
            for (Object x : listOf(activity.get('activity'))) {
                if (!(x instanceof Map<String, Object>)) continue;
                Map<String, Object> d = (Map<String, Object>) x;
                String key = monthOf(d.get('day'));
                if (key == null || !signupsBy.containsKey(key)) continue;
                Integer subs = whole(d.get('subs')), adds = whole(d.get('other_adds')), unsubs = whole(d.get('unsubs'));
                signedUp += subs; added += adds; unsubscribed += unsubs;
                signupsBy.put(key, signupsBy.get(key) + subs);
                addedBy.put(key, addedBy.get(key) + adds);
                leftBy.put(key, leftBy.get(key) + unsubs);
            }
            List<Object> monthRows = new List<Object>();
            for (String k : keys)
                monthRows.add(new Map<String, Object>{ 'month' => k, 'signups' => signupsBy.get(k), 'added' => addedBy.get(k), 'unsubscribes' => leftBy.get(k) });
            Map<String, Object> st = stats.get('stats') instanceof Map<String, Object> ? (Map<String, Object>) stats.get('stats') : new Map<String, Object>();
            return new Map<String, Object>{
                'available' => true, 'asOf' => WCF_AppApi.nowIso(),
                'subscribed' => st.get('member_count'), 'unsubscribedAll' => st.get('unsubscribe_count'), 'cleaned' => st.get('cleaned_count'),
                'signups' => signedUp, 'added' => added, 'unsubscribes' => unsubscribed, 'months' => monthRows
            };
        } catch (System.CalloutException e) {
            return new Map<String, Object>{ 'available' => false };
        } catch (System.JSONException e) {
            return new Map<String, Object>{ 'available' => false };
        }
    }


    /** "2026-11" from Mailchimp's "2026-11-03T14:22:10+00:00"; null if it isn't one. */
    static String monthOf(Object at) {
        if (!(at instanceof String)) return null;
        String s = (String) at;
        return Pattern.matches('\\d{4}-\\d{2}.*', s) ? s.left(7) : null;
    }

    /** One read-only Mailchimp call; null unless it answered 200 with a JSON object. */
    static Map<String, Object> mc(String path) {
        HttpResponse res = WCF_MailchimpApi.send('GET', path, null);
        if (res == null || res.getStatusCode() != 200) return null;
        Object body = JSON.deserializeUntyped(res.getBody());
        return body instanceof Map<String, Object> ? (Map<String, Object>) body : null;
    }
    /** 12 months back from the end of this month is at most 396 days. */
    static final Integer ACTIVITY_DAYS = 400;
    static Integer whole(Object x) { return x instanceof Integer ? (Integer) x : 0; }
    static List<Object> listOf(Object x) { return x instanceof List<Object> ? (List<Object>) x : new List<Object>(); }

    // ── Donor geography ─────────────────────────────────────────────────────

    /**
     * Donors who gave in the last 12 or 24 months, by state (donors and total given) and by 5-digit ZIP (donors only).
     * A donor's place is their household or organization address, else their contact's mailing address.
     */
    public static Map<String, Object> geography(Integer months) {
        Date today = WCF_AppApi.todayEt();
        Places places = new Places();
        Boolean truncated;
        try {
            truncated = scanGifts(today.addMonths(-months).addDays(1), today, new List<GiftVisitor>{ places });
        } catch (Exception e) {
            return new Map<String, Object>{ 'available' => false, 'months' => months };
        }
        Map<String, Object> out = places.result();
        out.put('asOf', WCF_AppApi.nowIso());
        out.put('months', months);
        out.put('truncated', truncated);
        return out;
    }

    /** Where donors live: the newest gift's address wins. Counts by state and by ZIP code; amounts by state only. */
    public class Places implements GiftVisitor {
        Map<String, String> stateOf = new Map<String, String>(), zipOf = new Map<String, String>();
        Map<String, Decimal> given = new Map<String, Decimal>();
        Set<String> abroad = new Set<String>(), unknown = new Set<String>();

        public void visit(Opportunity o, WCF_Giving.Line l) {
            String k = donorKey(o);
            given.put(k, (given.containsKey(k) ? given.get(k) : 0) + l.giftPart());
            if (stateOf.containsKey(k) || abroad.contains(k) || unknown.contains(k)) return;
            Contact c = o.npsp__Primary_Contact__r;
            Account a = o.Account;
            String st = null, zip = null, country = null;
            if (a != null && String.isNotBlank(a.BillingState)) { st = a.BillingState; zip = a.BillingPostalCode; country = a.BillingCountry; }
            else if (c != null && String.isNotBlank(c.MailingState)) { st = c.MailingState; zip = c.MailingPostalCode; country = c.MailingCountry; }
            // An address abroad often has no state at all: its country still says the donor lives outside the U.S.
            else if (a != null && String.isNotBlank(a.BillingCountry)) country = a.BillingCountry;
            else if (c != null && String.isNotBlank(c.MailingCountry)) country = c.MailingCountry;
            if (!isUs(country)) { abroad.add(k); return; }
            String code = stateCode(st);
            if (code == null) { unknown.add(k); return; }
            stateOf.put(k, code);
            String z5 = zip5(zip);
            if (z5 != null) zipOf.put(k, z5);
        }

        public Map<String, Object> result() {
            Map<String, Integer> donorsByState = new Map<String, Integer>();
            Map<String, Decimal> amountByState = new Map<String, Decimal>();
            Map<String, Integer> donorsByZip = new Map<String, Integer>();
            for (String k : stateOf.keySet()) {
                String st = stateOf.get(k);
                donorsByState.put(st, (donorsByState.containsKey(st) ? donorsByState.get(st) : 0) + 1);
                amountByState.put(st, (amountByState.containsKey(st) ? amountByState.get(st) : 0) + given.get(k));
                String z = zipOf.get(k);
                if (z != null) donorsByZip.put(z, (donorsByZip.containsKey(z) ? donorsByZip.get(z) : 0) + 1);
            }
            List<Object> states = new List<Object>();
            for (String st : donorsByState.keySet())
                states.add(new Map<String, Object>{ 'state' => st, 'donors' => donorsByState.get(st), 'amount' => amountByState.get(st) });
            List<Object> zips = new List<Object>();
            for (String z : donorsByZip.keySet()) zips.add(new Map<String, Object>{ 'zip' => z, 'donors' => donorsByZip.get(z) });
            return new Map<String, Object>{
                'available' => true, 'donors' => given.size(), 'states' => states, 'zips' => zips,
                'abroad' => abroad.size(), 'unknown' => unknown.size()
            };
        }
    }

    static final Set<String> US_NAMES = new Set<String>{ '', 'US', 'USA', 'U.S.', 'U.S.A.', 'UNITED STATES', 'UNITED STATES OF AMERICA', 'AMERICA' };
    public static Boolean isUs(String country) { return country == null || US_NAMES.contains(country.trim().toUpperCase()); }

    static final Map<String, String> STATE_NAMES = new Map<String, String>{
        'ALABAMA' => 'AL', 'ALASKA' => 'AK', 'ARIZONA' => 'AZ', 'ARKANSAS' => 'AR', 'CALIFORNIA' => 'CA', 'COLORADO' => 'CO',
        'CONNECTICUT' => 'CT', 'DELAWARE' => 'DE', 'DISTRICT OF COLUMBIA' => 'DC', 'WASHINGTON DC' => 'DC', 'WASHINGTON D.C.' => 'DC',
        'FLORIDA' => 'FL', 'GEORGIA' => 'GA', 'HAWAII' => 'HI', 'IDAHO' => 'ID', 'ILLINOIS' => 'IL', 'INDIANA' => 'IN', 'IOWA' => 'IA',
        'KANSAS' => 'KS', 'KENTUCKY' => 'KY', 'LOUISIANA' => 'LA', 'MAINE' => 'ME', 'MARYLAND' => 'MD', 'MASSACHUSETTS' => 'MA',
        'MICHIGAN' => 'MI', 'MINNESOTA' => 'MN', 'MISSISSIPPI' => 'MS', 'MISSOURI' => 'MO', 'MONTANA' => 'MT', 'NEBRASKA' => 'NE',
        'NEVADA' => 'NV', 'NEW HAMPSHIRE' => 'NH', 'NEW JERSEY' => 'NJ', 'NEW MEXICO' => 'NM', 'NEW YORK' => 'NY',
        'NORTH CAROLINA' => 'NC', 'NORTH DAKOTA' => 'ND', 'OHIO' => 'OH', 'OKLAHOMA' => 'OK', 'OREGON' => 'OR', 'PENNSYLVANIA' => 'PA',
        'RHODE ISLAND' => 'RI', 'SOUTH CAROLINA' => 'SC', 'SOUTH DAKOTA' => 'SD', 'TENNESSEE' => 'TN', 'TEXAS' => 'TX', 'UTAH' => 'UT',
        'VERMONT' => 'VT', 'VIRGINIA' => 'VA', 'WASHINGTON' => 'WA', 'WEST VIRGINIA' => 'WV', 'WISCONSIN' => 'WI', 'WYOMING' => 'WY',
        'PUERTO RICO' => 'PR', 'GUAM' => 'GU', 'U.S. VIRGIN ISLANDS' => 'VI', 'VIRGIN ISLANDS' => 'VI', 'AMERICAN SAMOA' => 'AS',
        'NORTHERN MARIANA ISLANDS' => 'MP'
    };
    /** Every code stateCode() accepts: states, DC, territories and the military mail codes. */
    static final Set<String> CODES = codes();
    static Set<String> codes() {
        Set<String> out = new Set<String>(STATE_NAMES.values());
        out.addAll(new Set<String>{ 'AA', 'AE', 'AP' });
        return out;
    }

    /** A 2-letter state code from "FL", "fl", "Florida" or "Florida "; null when it isn't a US state or territory. */
    public static String stateCode(String s) {
        if (s == null) return null;
        String t = s.trim().toUpperCase().replaceAll('\\s+', ' ');
        if (CODES.contains(t)) return t;
        return STATE_NAMES.get(t);
    }
    public static String zip5(String postal) {
        if (postal == null) return null;
        Matcher m = Pattern.compile('^\\s*(\\d{5})(-?\\d{4})?\\s*$').matcher(postal);
        return m.matches() ? m.group(1) : null;
    }

    // ── Grant pipeline ──────────────────────────────────────────────────────

    public static Map<String, Object> grants() {
        Date today = WCF_AppApi.todayEt();
        Date yearAgo = today.addDays(-365);
        Date soon = today.addDays(90);
        Map<String, Object> out = new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => ymd(today) };
        Schema.RecordTypeInfo grantRt = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName().get('Grant');
        if (grantRt == null) { out.put('available', false); return out; }
        Id rt = grantRt.getRecordTypeId();
        try {
            List<Object> open = new List<Object>();
            Map<String, Integer> stageCount = new Map<String, Integer>();
            Map<String, Decimal> stageAsk = new Map<String, Decimal>();
            for (Opportunity o : [SELECT Id, Name, Account.Name, StageName, Amount, npsp__Requested_Amount__c, CloseDate,
                    npsp__Next_Grant_Deadline_Due_Date__c, npsp__Grant_Period_Start_Date__c, npsp__Grant_Period_End_Date__c,
                    npsp__Is_Grant_Renewal__c, Owner.Name
                    FROM Opportunity WHERE RecordTypeId = :rt AND IsClosed = false AND (NOT Name LIKE '%ZZTEST%')
                    WITH USER_MODE ORDER BY CloseDate ASC LIMIT 300]) {
                Decimal ask = o.npsp__Requested_Amount__c != null ? o.npsp__Requested_Amount__c : (o.Amount == null ? 0 : o.Amount);
                stageCount.put(o.StageName, (stageCount.containsKey(o.StageName) ? stageCount.get(o.StageName) : 0) + 1);
                stageAsk.put(o.StageName, (stageAsk.containsKey(o.StageName) ? stageAsk.get(o.StageName) : 0) + ask);
                open.add(new Map<String, Object>{
                    'id' => o.Id, 'name' => o.Name, 'funder' => o.Account == null ? null : o.Account.Name, 'stage' => o.StageName,
                    'requested' => ask, 'decisionOn' => ymd(o.CloseDate), 'nextDueOn' => ymd(o.npsp__Next_Grant_Deadline_Due_Date__c),
                    'renewal' => o.npsp__Is_Grant_Renewal__c == true, 'owner' => o.Owner == null ? null : o.Owner.Name,
                    'overdue' => o.CloseDate != null && o.CloseDate < today
                });
            }
            List<Object> stages = new List<Object>();
            for (Schema.PicklistEntry pe : Opportunity.StageName.getDescribe().getPicklistValues()) {
                String s = pe.getValue();
                if (stageCount.containsKey(s)) {
                    stages.add(new Map<String, Object>{ 'stage' => s, 'count' => stageCount.get(s), 'requested' => stageAsk.get(s) });
                    stageCount.remove(s);
                }
            }
            for (String s : stageCount.keySet()) stages.add(new Map<String, Object>{ 'stage' => s, 'count' => stageCount.get(s), 'requested' => stageAsk.get(s) });
            out.put('open', open);
            out.put('stages', stages);

            List<Object> awarded = new List<Object>();
            Decimal awardedTotal = 0;
            for (Opportunity o : [SELECT Id, Name, Account.Name, Amount, CloseDate, npsp__Grant_Period_End_Date__c FROM Opportunity
                    WHERE RecordTypeId = :rt AND IsWon = true AND CloseDate >= :yearAgo AND (NOT Name LIKE '%ZZTEST%')
                    WITH USER_MODE ORDER BY CloseDate DESC LIMIT 100]) {
                awardedTotal += o.Amount == null ? 0 : o.Amount;
                awarded.add(new Map<String, Object>{
                    'id' => o.Id, 'name' => o.Name, 'funder' => o.Account == null ? null : o.Account.Name,
                    'amount' => o.Amount == null ? 0 : o.Amount, 'awardedOn' => ymd(o.CloseDate), 'periodEndsOn' => ymd(o.npsp__Grant_Period_End_Date__c)
                });
            }
            out.put('awarded', awarded);
            out.put('awardedTotal', awardedTotal);
            out.put('declined', [SELECT COUNT() FROM Opportunity WHERE RecordTypeId = :rt AND IsClosed = true AND IsWon = false
                AND CloseDate >= :yearAgo AND (NOT Name LIKE '%ZZTEST%') WITH USER_MODE]);

            List<Object> ending = new List<Object>();
            for (Opportunity o : [SELECT Id, Name, Account.Name, Amount, npsp__Grant_Period_End_Date__c FROM Opportunity
                    WHERE RecordTypeId = :rt AND IsWon = true AND npsp__Grant_Period_End_Date__c >= :today
                    AND npsp__Grant_Period_End_Date__c <= :soon AND (NOT Name LIKE '%ZZTEST%')
                    WITH USER_MODE ORDER BY npsp__Grant_Period_End_Date__c LIMIT 50])
                ending.add(new Map<String, Object>{
                    'id' => o.Id, 'name' => o.Name, 'funder' => o.Account == null ? null : o.Account.Name,
                    'amount' => o.Amount == null ? 0 : o.Amount, 'periodEndsOn' => ymd(o.npsp__Grant_Period_End_Date__c)
                });
            out.put('ending', ending);
            out.put('available', true);
        } catch (Exception e) {
            out.put('available', false);
            return out;
        }
        try {
            List<Object> due = new List<Object>();
            for (npsp__Grant_Deadline__c g : [SELECT Id, Name, npsp__Type__c, npsp__Grant_Deadline_Due_Date__c, npsp__Opportunity__c,
                    npsp__Opportunity__r.Name, npsp__Opportunity__r.Account.Name
                    FROM npsp__Grant_Deadline__c WHERE npsp__Grant_Deliverable_Close_Date__c = null
                    AND npsp__Grant_Deadline_Due_Date__c <= :soon AND (NOT npsp__Opportunity__r.Name LIKE '%ZZTEST%')
                    WITH USER_MODE ORDER BY npsp__Grant_Deadline_Due_Date__c ASC NULLS LAST LIMIT 100]) {
                Date d = g.npsp__Grant_Deadline_Due_Date__c;
                due.add(new Map<String, Object>{
                    'id' => g.Id, 'name' => g.Name, 'type' => g.npsp__Type__c, 'dueOn' => ymd(d), 'overdue' => d != null && d < today,
                    'grantId' => g.npsp__Opportunity__c, 'grant' => g.npsp__Opportunity__r == null ? null : g.npsp__Opportunity__r.Name,
                    'funder' => g.npsp__Opportunity__r == null || g.npsp__Opportunity__r.Account == null ? null : g.npsp__Opportunity__r.Account.Name
                });
            }
            out.put('deliverables', new Map<String, Object>{ 'available' => true, 'rows' => due, 'days' => 90 });
        } catch (Exception e) {
            out.put('deliverables', new Map<String, Object>{ 'available' => false, 'rows' => new List<Object>(), 'days' => 90 });
        }
        return out;
    }

    // ── Funder outcome report: counts only ──────────────────────────────────

    public static final Set<String> PERIODS = new Set<String>{ 'ytd', 'last-year', '12m', 'all' };

    /**
     * Whole-number counts of what WCF's programs did in a period, for funders. Runs without sharing so development staff
     * get the totals without seeing anyone's program records; only counts leave this class. ZZTEST records left out.
     */
    public without sharing class Outcomes {
        /** Whom the last report counted as served, for WCF_GrantFacts. It never leaves Salesforce. */
        public Set<Id> served = new Set<Id>();
        public Map<String, Object> report(String period) {
            served.clear();
            Date today = WCF_AppApi.todayEt();
            Date fromDate = period == 'ytd' ? Date.newInstance(today.year(), 1, 1)
                : period == 'last-year' ? Date.newInstance(today.year() - 1, 1, 1)
                : period == '12m' ? today.addDays(-364)
                : Date.newInstance(2000, 1, 1);
            Date toDate = period == 'last-year' ? Date.newInstance(today.year() - 1, 12, 31) : today;
            // A day starts at midnight Eastern: 4 AM GMT in summer, 5 AM in winter. A fixed 4 AM put the last hour of
            // December 31 in the new year, and left the last hour of today out.
            DateTime fromDt = WCF_AppReports.midnightEt(fromDate);
            DateTime toDt = WCF_AppReports.midnightEt(toDate.addDays(1));
            Map<String, Object> out = new Map<String, Object>{
                'asOf' => WCF_AppApi.nowIso(), 'period' => period, 'from' => period == 'all' ? null : ymd(fromDate), 'to' => ymd(toDate)
            };

            // Resiliency
            Set<Id> intake = new Set<Id>(), checkinPeople = new Set<Id>();
            Integer checkins = 0;
            for (Assessment_Result__c a : [SELECT Contact__c, Assessment_Wave__c FROM Assessment_Result__c
                    WHERE Contact__c != null AND (NOT Contact__r.Name LIKE '%ZZTEST%') AND (Cohort__c = null OR (NOT Cohort__r.Name LIKE '%ZZTEST%'))
                    AND ((Administration_Date__c >= :fromDate AND Administration_Date__c <= :toDate)
                        OR (Administration_Date__c = null AND CreatedDate >= :fromDt AND CreatedDate < :toDt))
                    LIMIT 20000]) {
                if (a.Assessment_Wave__c == 'Baseline') intake.add(a.Contact__c);
                else { checkins++; checkinPeople.add(a.Contact__c); }
                served.add(a.Contact__c);
            }
            Integer classes = [SELECT COUNT() FROM Cohort__c WHERE Start_Date__c >= :fromDate AND Start_Date__c <= :toDate
                AND (NOT Name LIKE 'ZZTEST%')];
            Set<Id> enrolled = new Set<Id>(), finished = new Set<Id>();
            for (Program_Enrollment__c pe : [SELECT Contact__c, Cohort__r.Start_Date__c, Cohort__r.Status__c, Cohort__r.Completion_Date__c
                    FROM Program_Enrollment__c WHERE Contact__c != null AND Status__c IN :WCF_AppViews.IN_CLASS AND (NOT Cohort__r.Name LIKE 'ZZTEST%')
                    AND (NOT Contact__r.Name LIKE '%ZZTEST%')
                    AND ((Cohort__r.Start_Date__c >= :fromDate AND Cohort__r.Start_Date__c <= :toDate)
                        OR (Cohort__r.Completion_Date__c >= :fromDate AND Cohort__r.Completion_Date__c <= :toDate))
                    LIMIT 20000]) {
                Date s = pe.Cohort__r.Start_Date__c, c = pe.Cohort__r.Completion_Date__c;
                if (s != null && s >= fromDate && s <= toDate) { enrolled.add(pe.Contact__c); served.add(pe.Contact__c); }
                if (pe.Cohort__r.Status__c == 'Completed' && c != null && c >= fromDate && c <= toDate) { finished.add(pe.Contact__c); served.add(pe.Contact__c); }
            }
            out.put('resiliency', new Map<String, Object>{
                'intakes' => intake.size(), 'classesStarted' => classes, 'enrolled' => enrolled.size(), 'finished' => finished.size(),
                'checkins' => checkins, 'checkinPeople' => checkinPeople.size()
            });

            // Service dog
            String dogType = WCF_ServiceDogPipeline.DOG_TYPE;
            Integer applications = 0;
            for (WCF_Program__c p : [SELECT Id, Contact__c, CreatedDate, Signature_Date__c, Application_Submitted_Date__c FROM WCF_Program__c
                    WHERE Program_Type__c INCLUDES (:dogType) AND Contact__c != null AND (NOT Contact__r.Name LIKE '%ZZTEST%')
                    AND CreatedDate < :toDt LIMIT 20000]) {
                DateTime sub = WCF_ServiceDogReport.submitted(p);
                if (sub == null) continue;
                Date d = Date.valueOf(sub.format('yyyy-MM-dd', 'America/New_York'));
                if (d >= fromDate && d <= toDate) { applications++; served.add(p.Contact__c); }
            }
            Set<Id> handlers = new Set<Id>();
            Integer placed = 0;
            for (Placement__c p : [SELECT Recipient__c, Dog__r.Name, Dog__r.Earlier_Names__c FROM Placement__c WHERE Placement_Date__c >= :fromDate AND Placement_Date__c <= :toDate
                    AND Placement_Status__c != 'Canceled' AND Dog__c != null AND (NOT Recipient__r.Name LIKE '%ZZTEST%') LIMIT 5000]) {
                if (WCF_TestRecords.dog(p.Dog__r)) continue;
                placed++;
                if (p.Recipient__c != null) { handlers.add(p.Recipient__c); served.add(p.Recipient__c); }
            }
            Integer placedNow = 0;
            for (Placement__c p : [SELECT Dog__r.Name, Dog__r.Earlier_Names__c FROM Placement__c WHERE Placement_Status__c = 'Active' AND (NOT Recipient__r.Name LIKE '%ZZTEST%') LIMIT 5000])
                if (!WCF_TestRecords.dog(p.Dog__r)) placedNow++;
            out.put('serviceDog', new Map<String, Object>{
                'applications' => applications, 'placements' => placed, 'handlers' => handlers.size(),
                'activePlacementsNow' => placedNow,
                'dogsInTrainingNow' => [SELECT COUNT() FROM Dog__c WHERE Status__c IN ('In Training', 'In Kennel') AND (NOT Name LIKE 'ZZTEST%')]
            });

            // Community: event and volunteer sign-ups. Not people who canceled, or whom WCF only invited.
            Integer signups = 0;
            Set<Id> volunteers = new Set<Id>();
            for (CampaignMember cm : [SELECT ContactId, LeadId, FirstName, LastName FROM CampaignMember
                    WHERE Campaign.RecordType.DeveloperName IN ('Event', 'Volunteers_Campaign') AND CreatedDate >= :fromDt AND CreatedDate < :toDt
                    AND Status NOT IN :WCF_AppEvents.NOT_GOING AND (NOT Campaign.Name LIKE 'ZZTEST%') LIMIT 20000]) {
                if (testName(cm.FirstName) || testName(cm.LastName)) continue;
                signups++;
                if (cm.ContactId != null) volunteers.add(cm.ContactId);
            }
            out.put('community', new Map<String, Object>{ 'signups' => signups, 'people' => volunteers.size() });

            // People served and how many states they live in (counts only).
            Set<String> states = new Set<String>();
            List<Id> servedIds = new List<Id>(served);
            for (Integer i = 0; i < servedIds.size(); i += 2000) {
                List<Id> chunk = new List<Id>();
                for (Integer j = i; j < Math.min(i + 2000, servedIds.size()); j++) chunk.add(servedIds[j]);
                for (Contact c : [SELECT MailingState, MailingCountry FROM Contact WHERE Id IN :chunk]) {
                    String code = isUs(c.MailingCountry) ? stateCode(c.MailingState) : null;
                    if (code != null) states.add(code);
                }
            }
            out.put('people', new Map<String, Object>{ 'served' => served.size(), 'states' => states.size() });
            return out;
        }
    }
    static Boolean testName(String s) { return s != null && s.toUpperCase().contains('ZZTEST'); }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** Counts and sums for one group of gifts. */
    class Tally {
        public Decimal amount = 0;
        public Integer count = 0;
        public Set<String> donors = new Set<String>();
        public void add(Decimal a, String donor) { amount += a; count++; donors.add(donor); }
        public Map<String, Object> summary() { return new Map<String, Object>{ 'amount' => amount, 'gifts' => count, 'donors' => donors.size() }; }
        public Map<String, Object> row(String keyName, String key) {
            Map<String, Object> m = summary();
            m.put(keyName, key);
            return m;
        }
    }
    static List<Object> topRows(Map<String, Tally> tallies, String keyName, Integer n) {
        List<String> keys = new List<String>(tallies.keySet());
        List<Object> out = new List<Object>();
        while (!keys.isEmpty() && out.size() < n) {
            Integer best = 0;
            for (Integer i = 1; i < keys.size(); i++) if (tallies.get(keys[i]).amount > tallies.get(keys[best]).amount) best = i;
            out.add(tallies.get(keys[best]).row(keyName, keys[best]));
            keys.remove(best);
        }
        return out;
    }

    /** One donor = one household or organization Account (else the contact, else the gift itself). */
    static String donorKey(Opportunity o) {
        if (o.AccountId != null) return o.AccountId;
        if (o.npsp__Primary_Contact__c != null) return o.npsp__Primary_Contact__c;
        return o.Id;
    }
    /** The person's name for a household gift; the organization's name for an organization gift. */
    static String donorName(Opportunity o) {
        Boolean org = o.Account != null && o.Account.RecordType != null && o.Account.RecordType.DeveloperName == 'Organization';
        if (!org && o.npsp__Primary_Contact__r != null && String.isNotBlank(o.npsp__Primary_Contact__r.Name)) return o.npsp__Primary_Contact__r.Name;
        if (o.Account != null && String.isNotBlank(o.Account.Name)) return o.Account.Name;
        return 'Unknown donor';
    }
    /** Where staff open the donor in Salesforce: the person for a household gift, else the account. */
    static Id donorId(Opportunity o) {
        Boolean org = o.Account != null && o.Account.RecordType != null && o.Account.RecordType.DeveloperName == 'Organization';
        if (!org && o.npsp__Primary_Contact__c != null) return o.npsp__Primary_Contact__c;
        return o.AccountId;
    }
    static String monthKey(Date d) { return DateTime.newInstanceGmt(d, Time.newInstance(12, 0, 0, 0)).formatGmt('yyyy-MM'); }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/development/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
