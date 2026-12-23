/**
 * WCF_DonationReport: website donations in the community relations daily and weekly (WCF_Inquiry.sendReport). Takes the
 * place of WCF_Form9Gifts, which covered one of the two donation forms and could not say whether a gift was processed.
 *
 * Two lists: gifts Stripe processed since the last report, with when each was made, processed and receipted; and what
 * needs a person (not confirmed by Stripe, not paid, declined, receipt not sent, no Salesforce gift, refunded, disputed,
 * monthly gift ended).
 * Read-only. Never card details, and no Stripe numbers.
 */
public without sharing class WCF_DonationReport {
    /** A list longer than this is counted, not listed. A burst of declined cards is usually someone testing stolen ones. */
    static final Integer MOST = 25;
    static final Integer BURST = 10;
    static final String F = 'Id, Name, Donor_First_Name__c, Donor_Last_Name__c, Donor_Email__c, Donor_Phone__c, Amount__c, Covered_Processing_Fee__c, Frequency__c, Source__c, Status__c, Committed_On__c, '
        + 'Processed_On__c, Failed_On__c, Failure_Reason__c, Refunded_On__c, Refunded_Amount__c, Receipt_Status__c, Receipt_Sent_On__c, Receipt_Note__c, Gift_Record_Note__c, Opportunity__c';

    public class Data {
        public List<WCF_Donation__c> gifts = new List<WCF_Donation__c>();
        public List<WCF_Donation__c> check = new List<WCF_Donation__c>();
        public List<WCF_Donation__c> unpaid = new List<WCF_Donation__c>();
        public List<WCF_Donation__c> receipts = new List<WCF_Donation__c>();
        public List<WCF_Donation__c> unlinked = new List<WCF_Donation__c>();
        public List<WCF_Donation__c> back = new List<WCF_Donation__c>();
        public List<WCF_Stripe_Event__c> ended = new List<WCF_Stripe_Event__c>();
        public Integer attention() { return check.size() + unpaid.size() + receipts.size() + unlinked.size() + back.size() + ended.size(); }
        public Boolean isEmpty() { return gifts.isEmpty() && attention() == 0; }
    }

    public static Data load(Integer days) {
        Data d = new Data();
        DateTime since = System.now().addDays(-days);
        DateTime dayAgo = System.now().addDays(-1);
        DateTime monthAgo = System.now().addDays(-30);
        d.gifts = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Processed_On__c >= :since ORDER BY Processed_On__c LIMIT 200');
        // Listed until someone settles it, not only once.
        d.check = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Status__c = \'' + WCF_Donations.CHECK_STRIPE + '\' AND Committed_On__c >= :monthAgo ORDER BY Committed_On__c LIMIT 100');
        // A commitment counts as not paid two hours after the form, so the window ends two hours ago: none falls between two reports.
        DateTime from2 = since.addHours(-2);
        DateTime to2 = System.now().addHours(-2);
        d.unpaid = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Processed_On__c = null AND ((Status__c IN (\'Committed\', \'Not paid\') AND Committed_On__c >= :from2 AND Committed_On__c < :to2) '
            + 'OR (Status__c = \'Failed\' AND Failed_On__c >= :since)) ORDER BY Committed_On__c LIMIT 1000');
        d.receipts = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Receipt_Status__c = \'Could not send\' AND Status__c = \'Processed\' AND Processed_On__c >= :monthAgo ORDER BY Processed_On__c LIMIT 100');
        d.unlinked = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Opportunity__c = null AND Processed_On__c < :dayAgo AND Processed_On__c >= :monthAgo ORDER BY Processed_On__c LIMIT 100');
        d.back = Database.query('SELECT ' + F + ' FROM WCF_Donation__c WHERE Status__c IN (\'Refunded\', \'Partly refunded\', \'Disputed\') AND (Refunded_On__c >= :since OR (Status__c = \'Disputed\' AND LastModifiedDate >= :since)) ORDER BY Refunded_On__c LIMIT 100');
        d.ended = [SELECT Id, Happened_On__c, Donation__r.Id, Donation__r.Name, Donation__r.Donor_First_Name__c, Donation__r.Donor_Last_Name__c, Donation__r.Donor_Email__c, Donation__r.Donor_Phone__c, Donation__r.Amount__c
            FROM WCF_Stripe_Event__c WHERE Type__c = 'customer.subscription.deleted' AND Donation__c != null AND Happened_On__c >= :since ORDER BY Happened_On__c LIMIT 100];
        return d;
    }

    /** Added to the email subject, e.g. ", 2 website donations, 1 to follow up". Empty when there is nothing. */
    public static String subjectPart(Data d) {
        if (d == null || d.isEmpty()) return '';
        String s = d.gifts.isEmpty() ? '' : ', ' + d.gifts.size() + ' website donation' + (d.gifts.size() == 1 ? '' : 's');
        return d.attention() == 0 ? s : s + ', ' + d.attention() + ' donation item' + (d.attention() == 1 ? '' : 's') + ' to follow up';
    }

    public static String html(Data d, Boolean weekly) {
        if (d == null) return '';
        String h = WCF_EmailLayout.section('Website donations ' + (weekly ? 'this week' : 'since yesterday') + ' (' + d.gifts.size() + ')');
        if (d.gifts.isEmpty()) h += WCF_EmailLayout.none('No gifts were processed from the donation forms.');
        else {
            Decimal once = 0; Decimal monthly = 0; Integer sent = 0;
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : d.gifts) {
                if (g.Frequency__c == 'Monthly') monthly += amt(g); else once += amt(g);
                if (g.Receipt_Status__c == 'Sent') sent++;
                if (r.size() < MOST) r.add(new List<String>{ who(g), gift(g), e(g.Source__c), e(at(g.Committed_On__c)), e(at(g.Processed_On__c)), e(receipt(g)), open(g.Id) });
            }
            List<String> totals = new List<String>();
            if (once > 0) totals.add(money(once) + ' one-time');
            if (monthly > 0) totals.add(money(monthly) + ' monthly');
            h += WCF_EmailLayout.none('Processed: ' + String.join(totals, ', ') + '. Receipts sent: ' + sent + ' of ' + d.gifts.size() + '.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Form', 'Committed', 'Processed', 'Receipt', '' }, r) + more(d.gifts.size());
        }
        if (d.attention() == 0) return h;

        h += WCF_EmailLayout.section('Donations to follow up (' + d.attention() + ')');
        if (!d.check.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : top(d.check)) r.add(new List<String>{ who(g), gift(g), e(g.Source__c), e(at(g.Committed_On__c)), open(g.Id) });
            h += WCF_EmailLayout.sub('Not confirmed by Stripe (' + d.check.size() + ')')
                + WCF_EmailLayout.none('The form saved these gifts as paid, but Stripe has not told Salesforce that WCF has the money, so no receipt was sent. Someone with Stripe access should look each one up. '
                    + 'If the payment is there, press Resend on its notification, and the receipt goes out by itself. If it is not there, the money did not reach WCF: tell the web team today, and correct the gift in Salesforce.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Form', 'Committed', '' }, r) + more(d.check.size());
        }
        if (d.unpaid.size() > BURST) {
            h += WCF_EmailLayout.sub('Did not go through (' + d.unpaid.size() + ')')
                + WCF_EmailLayout.none(d.unpaid.size() + ' tries on the donation forms did not go through. That many at once is usually someone testing stolen card numbers, not donors. They are not listed here. '
                + 'Tell the web team, and do not contact these names before checking them. See the "Committed, not paid" list in Salesforce.');
        } else if (!d.unpaid.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : d.unpaid) r.add(new List<String>{ who(g), gift(g), e(at(g.Committed_On__c)), e(g.Status__c == 'Failed' ? 'Declined. ' + g.Failure_Reason__c : 'The form was sent but no payment came through.'), open(g.Id) });
            h += WCF_EmailLayout.sub('Did not go through (' + d.unpaid.size() + ')') + WCF_EmailLayout.none('They chose to give and the payment did not work. A friendly note or call can save the gift.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Committed', 'What happened', '' }, r);
        }
        if (!d.receipts.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : top(d.receipts)) r.add(new List<String>{ who(g), gift(g), e(at(g.Processed_On__c)), e(g.Receipt_Note__c), open(g.Id) });
            h += WCF_EmailLayout.sub('Receipt could not be sent (' + d.receipts.size() + ')') + WCF_EmailLayout.none('Correct the email address on the record, then set Receipt Status to Waiting. It goes out within the hour.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Processed', 'Why', '' }, r) + more(d.receipts.size());
        }
        if (!d.back.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : top(d.back)) r.add(new List<String>{ who(g), gift(g), e(at(g.Processed_On__c)),
                e(g.Status__c == 'Disputed' ? g.Failure_Reason__c : g.Status__c + ', ' + money(g.Refunded_Amount__c) + ' on ' + at(g.Refunded_On__c)), open(g.Id) });
            h += WCF_EmailLayout.sub('Refunded or disputed (' + d.back.size() + ')') + WCF_EmailLayout.none('The gift in Salesforce still shows the full amount. Correct it there, and tell the donor their receipt no longer stands.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Processed', 'What happened', '' }, r) + more(d.back.size());
        }
        if (!d.ended.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Stripe_Event__c n : d.ended) if (r.size() < MOST) r.add(new List<String>{ who(n.Donation__r), e(money(n.Donation__r.Amount__c) + ' monthly'), e(at(n.Happened_On__c)), open(n.Donation__r.Id) });
            h += WCF_EmailLayout.sub('Monthly gift ended (' + d.ended.size() + ')') + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Ended', '' }, r) + more(d.ended.size());
        }
        if (!d.unlinked.isEmpty()) {
            List<List<String>> r = new List<List<String>>();
            for (WCF_Donation__c g : top(d.unlinked)) r.add(new List<String>{ who(g), gift(g), e(at(g.Processed_On__c)), e(g.Gift_Record_Note__c == null ? 'Not matched to a gift yet.' : g.Gift_Record_Note__c), open(g.Id) });
            h += WCF_EmailLayout.sub('Paid, but no gift in Salesforce (' + d.unlinked.size() + ')') + WCF_EmailLayout.none('The money arrived and the donation form did not save the gift. Enter it in Salesforce so it counts in the totals.')
                + WCF_EmailLayout.rows(new List<String>{ 'Donor', 'Gift', 'Processed', 'Note', '' }, r) + more(d.unlinked.size());
        }
        return h;
    }

    static List<WCF_Donation__c> top(List<WCF_Donation__c> l) {
        List<WCF_Donation__c> t = new List<WCF_Donation__c>();
        for (WCF_Donation__c g : l) if (t.size() < MOST) t.add(g);
        return t;
    }
    static String more(Integer n) { return n > MOST ? WCF_EmailLayout.none('And ' + (n - MOST) + ' more in Salesforce, Website Donations.') : ''; }
    static Decimal amt(WCF_Donation__c g) { return g.Amount__c == null ? 0 : g.Amount__c; }
    static String who(WCF_Donation__c g) {
        String n = ((g.Donor_First_Name__c == null ? '' : g.Donor_First_Name__c + ' ') + (g.Donor_Last_Name__c == null ? '' : g.Donor_Last_Name__c)).trim();
        return '<strong>' + e(n == '' ? '(no name)' : n) + '</strong>' + (String.isBlank(g.Donor_Email__c) ? '' : '<br/>' + e(g.Donor_Email__c)) + (String.isBlank(g.Donor_Phone__c) ? '' : '<br/>' + e(g.Donor_Phone__c));
    }
    static String gift(WCF_Donation__c g) {
        return '<strong>' + e(money(g.Amount__c) + (g.Frequency__c == 'Monthly' ? ' monthly' : ' one-time')) + '</strong>'
            + (g.Covered_Processing_Fee__c != null && g.Covered_Processing_Fee__c > 0 ? '<br/>' + e('includes ' + money(g.Covered_Processing_Fee__c) + ' to cover card fees') : '');
    }
    static String receipt(WCF_Donation__c g) {
        if (g.Receipt_Status__c == 'Sent') return 'Sent ' + at(g.Receipt_Sent_On__c);
        return g.Receipt_Status__c == 'Waiting' ? 'Not sent yet' : g.Receipt_Status__c;
    }
    static String at(DateTime t) { return t == null ? '' : t.format('M/d/yyyy h:mm a', 'America/New_York'); }
    static String open(Id i) { return WCF_EmailLayout.linkButton(WCF_Outreach.recordUrl(i), 'Open in Salesforce'); }
    static String money(Decimal v) { return WCF_DonationReceipt.money(v); }
    static String e(String s) { return WCF_EmailLayout.esc(s); }
}
