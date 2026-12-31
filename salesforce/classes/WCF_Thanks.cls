/**
 * WCF_Thanks: thanking donors, from the rules in WCF_Thanks_Rule__c. Runs once a day (WCF_ThanksScheduler) and works
 * without the web app. Every rule starts switched off; a super admin makes them and switches them on in the app.
 *
 * A rule says when (first gift, one gift of at least an amount, or the calendar year adding up to an amount) and what:
 *   Gift to mail        an item on the staff list, to pack, mail and mark sent. At most once a year per rule and donor.
 *   Email               sent by itself from info@, with the gift's date and amount and what was given in return.
 *   Personal thank-you  a call or a note on the staff list.
 * When a gift reaches more than one amount, only the highest rule of the same kind and "when" is used, and one gift never
 * sets off two emails or two personal thank-yous (First gift comes before One gift).
 *
 * Never:
 *   - a payment that is not surely a gift (WCF_Giving: event tickets and the like wait for staff), or money given back;
 *   - a gift received before the rule was switched on or its amount, kind or "when" was last changed, or more than 60 days ago;
 *   - someone deceased, marked do not contact, or a gift marked Do Not Acknowledge;
 *   - a second email for a website card payment: its receipt (WCF_DonationReceipt) already thanks the donor. The one
 *     exception is Year total, which is about the year and not the payment.
 * An email that can't or shouldn't go by itself becomes a personal thank-you for staff, with the reason: no email
 * address, opted out of email, an organization's gift, or a contact from the October 2026 import (never used for
 * outreach, Seth, Dec 21 2026).
 *
 * Staff can also write to one donor themselves (note, below, asked for by WCF_AppGiving). It can open with one sentence that names a
 * gift, with its amount and date as Salesforce has them (Seth, Dec 31 2026: "Connect donation amounts"). It never has the tax wording and
 * says it isn't a receipt, so it is never a second one.
 *
 * Thank-you items are a surprise sent afterwards. They are never promised in return for a gift, so the receipt's "No
 * goods or services were provided" stays true.
 */
public without sharing class WCF_Thanks implements Callable {
    public static final String MAIL = 'Gift to mail', EMAIL = 'Email', PERSONAL = 'Personal thank-you';
    public static final String FIRST = 'First gift', ONE = 'One gift', YEAR = 'Year total';
    public static final String TODO = 'To do', DONE = 'Done', SKIPPED = 'Skipped', FAILED = 'Could not send';
    public static final Set<String> KINDS = new Set<String>{ MAIL, EMAIL, PERSONAL };
    public static final Set<String> WHENS = new Set<String>{ FIRST, ONE, YEAR };
    static final Integer LOOK_BACK_DAYS = 60;
    /** More than this in one day waits for the next run. */
    static final Integer MAX_PER_RUN = 150;

    public static final String USUAL_SUBJECT = 'Thank you from Warriors Choice Foundation';   // not SUBJECT: Apex ignores case, so a "subject" passed in would hide it
    static final String FROM_ADDRESS = 'info@warriorschoice.org';
    static final String CONTACT_ADDRESS = 'communityrelations@warriorschoice.org';
    static final String LOGO = 'https://warriorschoice.org/wp-content/uploads/2025/04/WCF-Landing-Page-Script_-e1743697050452-1024x132.png';
    /** From WCF's donation receipt form from its attorney (A.J., Dec 23 2026), as on WCF_DonationReceipt. Don't reword it here. */
    public static final String TAX = 'Please keep this written acknowledgment of your donation for your tax records. The IRS will no longer accept your canceled check as proof of any donation of $250 or more. '
        + 'Changes in tax law also require us to estimate the value of goods or services, if any, that have been rendered to you in return for your contribution and to remind you that your contribution '
        + 'is deductible only to the extent that it exceeds what we have provided. For your records, our Federal Tax-Exemption number is 81-4094917.';
    public static final String FLORIDA = 'Warriors Choice Foundation, Inc., Florida registration number CH59368. A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED '
        + 'FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE (800-435-7352) WITHIN THE STATE OR AT WWW.FDACS.GOV. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.';

    @TestVisible static List<Messaging.SingleEmailMessage> testSent = new List<Messaging.SingleEmailMessage>();
    @TestVisible static String testError;

    /** WCF_ThanksScheduler calls this by name, so the schedule never blocks a deploy of this class. */
    public Object call(String action, Map<String, Object> args) {
        return action == 'daily' ? (Object) run() : null;
    }

    /** Looks at recent gifts, makes the thank-yous that are due and sends the emails. Returns how many it made. */
    public static Integer run() {
        List<WCF_Thanks_Rule__c> rules = [SELECT Id, Name, Kind__c, When__c, Minimum_Amount__c, Item__c, Item_Cost__c, Subject__c, Message__c, Active_Since__c
            FROM WCF_Thanks_Rule__c WHERE Active__c = true AND Active_Since__c != null AND Kind__c IN :KINDS AND When__c IN :WHENS
            ORDER BY Minimum_Amount__c DESC NULLS LAST, CreatedDate LIMIT 100];
        if (rules.isEmpty()) return 0;
        Date today = WCF_AppApi.todayEt();
        Date since = today;
        for (WCF_Thanks_Rule__c r : rules) if (startOf(r) < since) since = startOf(r);
        if (since < today.addDays(-LOOK_BACK_DAYS)) since = today.addDays(-LOOK_BACK_DAYS);

        List<WCF_Giving.Line> recent = new List<WCF_Giving.Line>();
        Set<Id> donors = new Set<Id>();
        for (WCF_Giving.Line l : WCF_Giving.between(since, today, AccessLevel.SYSTEM_MODE)) {
            if (!l.counts() || l.doNotThank || l.donorKey() == null) continue;
            recent.add(l);
            donors.add((Id) l.donorKey());
        }
        List<Due> dues = recent.isEmpty() ? new List<Due>() : due(rules, recent, everything(donors), today);
        Integer made = dues.isEmpty() ? 0 : make(dues, today);
        for (WCF_Thanks_Rule__c r : rules) r.Last_Checked__c = System.now();
        Database.update(rules, false);
        return made;
    }

    @TestVisible static Date startOf(WCF_Thanks_Rule__c r) { return Date.valueOf(r.Active_Since__c.format('yyyy-MM-dd', 'America/New_York')); }

    static Map<String, List<WCF_Giving.Line>> everything(Set<Id> donors) {
        Map<String, List<WCF_Giving.Line>> out = new Map<String, List<WCF_Giving.Line>>();
        for (WCF_Giving.Line l : WCF_Giving.ofDonors(donors, AccessLevel.SYSTEM_MODE)) {
            if (!l.counts()) continue;
            if (!out.containsKey(l.donorKey())) out.put(l.donorKey(), new List<WCF_Giving.Line>());
            out.get(l.donorKey()).add(l);
        }
        return out;
    }

    class Due {
        WCF_Thanks_Rule__c rule; WCF_Giving.Line gift; String key; String reason;
        Due(WCF_Thanks_Rule__c rule, WCF_Giving.Line gift, String key, String reason) { this.rule = rule; this.gift = gift; this.key = key; this.reason = reason; }
    }

    static List<Due> due(List<WCF_Thanks_Rule__c> rules, List<WCF_Giving.Line> recent, Map<String, List<WCF_Giving.Line>> all, Date today) {
        Map<String, Due> out = new Map<String, Due>();
        for (WCF_Giving.Line l : recent) {
            List<WCF_Giving.Line> theirs = all.containsKey(l.donorKey()) ? all.get(l.donorKey()) : new List<WCF_Giving.Line>{ l };
            Decimal yearSoFar = 0;
            for (WCF_Giving.Line x : theirs) if (x.year() == l.year()) yearSoFar += x.giftPart();
            Set<String> settled = new Set<String>();
            for (String w : new List<String>{ FIRST, ONE, YEAR }) for (WCF_Thanks_Rule__c r : rules) {
                if (r.When__c != w) continue;
                // Rules come highest amount first, so the first that fits is the only one in its lane.
                String lane = r.Kind__c + '|' + (r.Kind__c != MAIL && w == ONE ? FIRST : w);
                if (settled.contains(lane) || l.receivedOn < startOf(r)) continue;
                Decimal least = r.Minimum_Amount__c == null ? 0 : r.Minimum_Amount__c;
                String reason;
                if (r.When__c == YEAR) { if (yearSoFar >= least) reason = money(yearSoFar) + ' in ' + l.year(); }
                else if (l.giftPart() >= least && (r.When__c == ONE || theirs[0].giftId == l.giftId)) reason = r.When__c == FIRST ? 'First gift, ' + money(l.giftPart()) : 'One gift of ' + money(l.giftPart());
                if (reason == null) continue;
                settled.add(lane);
                if (r.Kind__c == EMAIL && r.When__c != YEAR && l.website) continue; // its receipt already thanks them
                String key = r.Id + '|' + (r.When__c == FIRST ? l.donorKey() + '|first'
                    : r.When__c == YEAR || r.Kind__c == MAIL ? l.donorKey() + '|' + l.year() : (String) l.giftId);
                out.put(key, new Due(r, l, key, reason));
            }
        }
        for (WCF_Donor_Thanks__c t : [SELECT Thanks_Key__c FROM WCF_Donor_Thanks__c WHERE Thanks_Key__c IN :out.keySet()]) out.remove(t.Thanks_Key__c);
        return out.values();
    }

    static Integer make(List<Due> dues, Date today) {
        Set<Id> ids = new Set<Id>();
        for (Due d : dues) ids.add(d.gift.contactId);
        Map<Id, Contact> people = new Map<Id, Contact>([SELECT Id, FirstName, Email, HasOptedOutOfEmail, npsp__Deceased__c, npsp__Do_Not_Contact__c, CreatedDate, LeadSource
            FROM Contact WHERE Id IN :ids]);
        List<WCF_Donor_Thanks__c> rows = new List<WCF_Donor_Thanks__c>();
        List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();   // same order as rows; null = no email
        for (Due d : dues) {
            if (rows.size() >= MAX_PER_RUN) break;
            Contact c = people.get(d.gift.contactId);
            if (c != null && (c.npsp__Deceased__c == true || c.npsp__Do_Not_Contact__c == true)) continue;
            String kind = d.rule.Kind__c, why;
            if (kind == EMAIL) {
                if (d.gift.org || c == null) why = 'An organization gave this, so it is yours to thank in person.';
                else if (WCF_AppDevelopment.fromOctoberImport(c.CreatedDate, c.LeadSource)) why = 'From the October 2026 contact import, so no automatic email.';
                else if (String.isBlank(c.Email)) why = 'No email address on file.';
                else if (c.HasOptedOutOfEmail == true) why = 'Opted out of email.';
                if (why != null) kind = PERSONAL;
            } else if (!d.gift.org && c != null && WCF_AppDevelopment.fromOctoberImport(c.CreatedDate, c.LeadSource)) {
                why = 'From the October 2026 contact import. Check it is right to contact them first.';
            }
            Boolean byEmail = kind == EMAIL;   // (not "mail": Apex names ignore case, and MAIL is a constant)
            rows.add(new WCF_Donor_Thanks__c(Thanks_Key__c = d.key, Rule__c = d.rule.Id, Contact__c = d.gift.contactId, Account__c = d.gift.org ? d.gift.accountId : null,
                Opportunity__c = d.gift.giftId, Kind__c = kind, Item__c = kind == MAIL ? d.rule.Item__c : null, Item_Cost__c = kind == MAIL ? d.rule.Item_Cost__c : null,
                Reason__c = d.reason.left(120), Status__c = byEmail ? DONE : TODO, Done_On__c = byEmail ? today : null, Problem__c = why));
            mails.add(byEmail ? message(c.Email, c.FirstName, d.rule.Subject__c, d.rule.Message__c, d.rule.When__c == YEAR ? null : d.gift) : null);
        }
        if (rows.isEmpty()) return 0;

        // The rows are saved before the emails are handed over, and one thank-you has one key, so nobody gets two.
        List<Database.SaveResult> saved = Database.insert(rows, false);
        List<WCF_Donor_Thanks__c> sentRows = new List<WCF_Donor_Thanks__c>();
        List<Messaging.SingleEmailMessage> toSend = new List<Messaging.SingleEmailMessage>();
        Integer made = 0;
        for (Integer i = 0; i < rows.size(); i++) {
            if (!saved[i].isSuccess()) continue;
            made++;
            if (mails[i] != null) { sentRows.add(rows[i]); toSend.add(mails[i]); }
        }
        List<String> problems = deliver(toSend);
        List<WCF_Donor_Thanks__c> notSent = new List<WCF_Donor_Thanks__c>();
        Set<Id> thanked = new Set<Id>();
        for (Integer i = 0; i < sentRows.size(); i++) {
            if (problems[i] == null) thanked.add(sentRows[i].Opportunity__c);
            else notSent.add(new WCF_Donor_Thanks__c(Id = sentRows[i].Id, Status__c = FAILED, Done_On__c = null, Problem__c = problems[i].left(255)));
        }
        if (!notSent.isEmpty()) update notSent;
        acknowledge(thanked, today);
        return made;
    }

    /** NPSP's own thank-you date on the gift, where its reports and the Development page look. Never changes one already there. */
    public static void acknowledge(Set<Id> gifts, Date onDay) {
        List<Opportunity> ups = new List<Opportunity>();
        for (Opportunity o : [SELECT Id FROM Opportunity WHERE Id IN :gifts AND npsp__Acknowledgment_Date__c = null])
            ups.add(new Opportunity(Id = o.Id, npsp__Acknowledgment_Status__c = 'Acknowledged', npsp__Acknowledgment_Date__c = onDay));
        for (Database.SaveResult r : Database.update(ups, false))
            if (!r.isSuccess()) System.debug(LoggingLevel.ERROR, 'WCF_Thanks acknowledge ' + r.getErrors()[0].getMessage());
    }

    /**
     * A thank-you marked done by mistake was undone: its date comes off the gift. Only the date that thank-you put there, and only
     * when nothing else thanked for the gift: another thank-you that is done, or the receipt a website payment gets.
     */
    public static void takeBack(Id gift, Date onDay) {
        if (onDay == null || ![SELECT Id FROM WCF_Donor_Thanks__c WHERE Opportunity__c = :gift AND Status__c = :DONE LIMIT 1].isEmpty()) return;
        List<Opportunity> ups = new List<Opportunity>();
        for (Opportunity o : [SELECT Id FROM Opportunity WHERE Id = :gift AND npsp__Acknowledgment_Status__c = 'Acknowledged' AND npsp__Acknowledgment_Date__c = :onDay
                AND Stripe_Payment_Intent_ID__c = null AND Stripe_Charge_ID__c = null])
            ups.add(new Opportunity(Id = o.Id, npsp__Acknowledgment_Status__c = 'To Be Acknowledged', npsp__Acknowledgment_Date__c = null));
        for (Database.SaveResult r : Database.update(ups, false))
            if (!r.isSuccess()) System.debug(LoggingLevel.ERROR, 'WCF_Thanks takeBack ' + r.getErrors()[0].getMessage());
    }

    // ── the email ───────────────────────────────────────────────────────────

    /** One entry per message: null when it was accepted, else why not. */
    static List<String> deliver(List<Messaging.SingleEmailMessage> ms) {
        List<String> out = new List<String>();
        if (ms.isEmpty()) return out;
        if (Test.isRunningTest()) {
            for (Messaging.SingleEmailMessage m : ms) { if (testError == null) testSent.add(m); out.add(testError); }
            return out;
        }
        try {
            for (Messaging.SendEmailResult r : Messaging.sendEmail(ms, false)) out.add(r.isSuccess() ? null : r.getErrors()[0].getMessage());
        } catch (Exception e) {
            out.clear();
            for (Messaging.SingleEmailMessage m : ms) out.add(e.getMessage());
        }
        return out;
    }

    /** Why this person can't be sent an email from the app, as a code the app has words for. Null when they can. */
    public static String cantEmail(Contact c) {
        if (c == null) return 'no_contact';
        if (c.npsp__Deceased__c == true || c.npsp__Do_Not_Contact__c == true) return 'do_not_contact';
        if (WCF_AppDevelopment.fromOctoberImport(c.CreatedDate, c.LeadSource)) return 'imported';
        if (String.isBlank(c.Email)) return 'no_email';
        return c.HasOptedOutOfEmail == true ? 'opted_out' : null;
    }

    /** One email in a staff member's own words. Null when it went, else why not. The caller has asked cantEmail first. */
    public static String note(String toAddress, String firstName, String subject, String words) {
        return deliver(new List<Messaging.SingleEmailMessage>{ message(toAddress, firstName, subject, words, null) })[0];
    }

    /** Closes an email that names a gift. Also in the app (src/lib/giving.ts), which shows it before anything is sent; a test compares them. */
    public static final String NOT_A_RECEIPT = 'This is a thank-you note, not a tax receipt.';

    /** The one sentence that names a gift in an email staff write. The app shows it word for word, and nobody types it. Goods are never priced. */
    public static String says(WCF_Giving.Line g) {
        String onDay = ' on ' + longDay(g.receivedOn) + '.';
        if (g.inKind) return 'Thank you for the goods you donated' + onDay;
        if (g.value > 0) return 'Thank you for your payment of ' + money(g.amount) + ', which included a gift of ' + money(g.giftPart()) + ',' + onDay;
        return 'Thank you for your gift of ' + money(g.amount) + onDay;
    }
    /** What the list says a thank-you was for. */
    public static String forGift(WCF_Giving.Line g) { return (g.inKind ? 'Donated goods' : 'Gift of ' + money(g.giftPart())) + ', ' + longDay(g.receivedOn); }
    /** Staff's words with the gift named above them. */
    public static String named(WCF_Giving.Line g, String words) { return g == null ? words : says(g) + '\n' + words + '\n' + NOT_A_RECEIPT; }

    /** A sample to the person asking for it. For a rule's email, with a made-up $100 gift. Null when it went, else why not. */
    public static String sample(String toAddress, String firstName, String subject, String words, String whenIs) {
        WCF_Giving.Line l = new WCF_Giving.Line();
        l.receivedOn = WCF_AppApi.todayEt();
        l.amount = 100;
        l.what = WCF_Giving.GIFT;
        return deliver(new List<Messaging.SingleEmailMessage>{ message(toAddress, firstName, subject, words, whenIs == ONE || whenIs == FIRST ? l : null) })[0];
    }

    static Messaging.SingleEmailMessage message(String toAddress, String firstName, String subject, String words, WCF_Giving.Line gift) {
        Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
        Id sender = senderId();
        if (sender != null) m.setOrgWideEmailAddressId(sender);
        m.setToAddresses(new List<String>{ toAddress });
        m.setSubject(String.isBlank(subject) ? USUAL_SUBJECT : subject);
        m.setHtmlBody(html(firstName, words, gift));
        m.setPlainTextBody(text(firstName, words, gift));
        m.setSaveAsActivity(false);
        m.setCharset('UTF-8');
        return m;
    }

    static Id senderCache;
    /** Looked up by name so this class also compiles in a sandbox where email access is off. */
    static Id senderId() {
        if (senderCache != null) return senderCache;
        try {
            List<SObject> a = Database.query('SELECT Id FROM OrgWideEmailAddress WHERE Address = :FROM_ADDRESS LIMIT 1');
            senderCache = a.isEmpty() ? null : a[0].Id;
        } catch (Exception e) { senderCache = null; }
        return senderCache;
    }

    static String greeting(String firstName) { return String.isBlank(firstName) ? 'Hello,' : 'Dear ' + firstName.trim() + ','; }
    static List<String> paragraphs(String words) {
        List<String> out = new List<String>();
        if (words != null) for (String s : words.split('\\r?\\n')) if (String.isNotBlank(s)) out.add(s.trim());
        return out;
    }
    static List<List<String>> facts(WCF_Giving.Line g) {
        return new List<List<String>>{
            new List<String>{ 'Amount', money(g.amount) },
            new List<String>{ 'Date received', longDay(g.receivedOn) },
            new List<String>{ 'Provided in return', g.value > 0 ? 'Goods or services worth about ' + money(g.value) + '.' : (g.what == WCF_Giving.PART ? 'The value of what you received was counted with an earlier payment.' : 'No goods or services were provided.') }
        };
    }

    @TestVisible static String html(String firstName, String words, WCF_Giving.Line gift) {
        String body = p(e(greeting(firstName)));
        for (String s : paragraphs(words)) body += p(e(s));
        if (gift != null) {
            String rows = '';
            for (List<String> l : facts(gift)) rows += '<tr><td style="padding:6px 12px 6px 0;color:#5F6368;font-size:15px;line-height:1.5;vertical-align:top;width:38%;">' + l[0]
                + '</td><td style="padding:6px 0;color:#0D0E10;font-size:' + (l[0] == 'Amount' ? '18px' : '15px') + ';line-height:1.5;font-weight:bold;vertical-align:top;">' + e(l[1]) + '</td></tr>';
            body += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr><td style="background:#f7f8f9;border:1px solid #e3e5e8;border-radius:6px;padding:16px 18px;">'
                + '<h2 style="margin:0 0 8px 0;font-size:18px;line-height:1.3;color:#0D0E10;">Your gift</h2>'
                + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table></td></tr></table>' + p(e(TAX));
        }
        body += p('Questions? Just reply to this email, or write to us at <a href="mailto:' + CONTACT_ADDRESS + '" style="color:#1B1E22;text-decoration:underline;">' + CONTACT_ADDRESS + '</a>.')
            + '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin-bottom:0;">Thank you,<br/><strong>Warriors Choice Foundation</strong></p>';
        String preview = gift == null ? (paragraphs(words).isEmpty() ? USUAL_SUBJECT : paragraphs(words)[0].abbreviate(100)) : 'Thank you for your gift of ' + money(gift.amount) + '.';
        return WCF_EmailLayout.darkSafe('<!DOCTYPE html><html lang="en">' + WCF_EmailLayout.head().replace('</head>', '<title>' + USUAL_SUBJECT + '</title></head>') + '<body style="margin:0;padding:0;background-color:#f4f5f6;">'
            + '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f4f5f6;">' + e(preview) + '</div>'
            + '<div style="background:#f4f5f6;padding:24px 0;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e3e5e8;border-radius:8px;">'
            + '<tr><td style="background:#0D0E10;padding:18px 24px;text-align:center;"><img src="' + LOGO + '" alt="Warriors Choice Foundation" width="260" style="max-width:260px;height:auto;border:0;"/></td></tr>'
            + '<tr><td style="padding:0;line-height:0;font-size:0;">' + WCF_EmailLayout.redBar(600, 4, '') + '</td></tr>'
            + '<tr><td class="wcf-pad" style="padding:28px 32px;"><h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;color:#0D0E10;">Thank you.</h1>' + body + '</td></tr>'
            + '<tr><td class="wcf-pad" style="padding:0 32px 24px 32px;"><p style="margin:0;padding-top:16px;border-top:1px solid #e3e5e8;color:#5F6368;font-size:12px;line-height:1.5;">' + e(FLORIDA) + '</p></td></tr>'
            + '<tr><td style="background:#0D0E10;padding:16px 24px;"><p style="margin:0 0 4px 0;color:#ffffff;font-size:13px;font-weight:bold;">Warriors Choice Foundation, Inc.</p>'
            + '<p style="margin:0 0 4px 0;color:#A8AEB4;font-size:12px;">110 Front Street, Suite 300, Jupiter, FL 33477</p><p style="margin:0;color:#A8AEB4;font-size:12px;">Supporting combat veterans and first responders.</p></td></tr></table></div></body></html>');
    }

    @TestVisible static String text(String firstName, String words, WCF_Giving.Line gift) {
        List<String> t = new List<String>{ greeting(firstName), '' };
        for (String s : paragraphs(words)) { t.add(s); t.add(''); }
        if (gift != null) {
            t.add('YOUR GIFT');
            for (List<String> l : facts(gift)) t.add(l[0] + ': ' + l[1]);
            t.addAll(new List<String>{ '', TAX, '' });
        }
        t.addAll(new List<String>{ 'Questions? Just reply to this email, or write to us at ' + CONTACT_ADDRESS + '.', '', 'Thank you,', 'Warriors Choice Foundation', '', FLORIDA, '',
            'Warriors Choice Foundation, Inc.', '110 Front Street, Suite 300, Jupiter, FL 33477' });
        return String.join(t, '\n');
    }

    static String p(String h) { return '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin:0 0 14px 0;">' + h + '</p>'; }
    static String e(String s) { return s == null ? '' : s.escapeHtml4(); }
    static String longDay(Date d) { return DateTime.newInstanceGmt(d, Time.newInstance(12, 0, 0, 0)).formatGmt('MMMM d, yyyy'); }
    /** $1,234.50 (Decimal.format() drops the cents on whole amounts). */
    public static String money(Decimal v) {
        Decimal x = (v == null ? 0 : v).setScale(2);
        return '$' + x.intValue().format() + '.' + String.valueOf(x).substringAfter('.');
    }
}
