/**
 * WCF_DonationReceipt: the gift receipt a website donor gets by email once Stripe has processed the payment.
 *
 * One receipt per payment, so a monthly donor gets one for each charge. Sent from info@, only when:
 *   - Send Receipts is on in WCF Donation Config and the payment was processed at or after Send Receipts From, and
 *   - the donation is Processed (not refunded or disputed) and its receipt is Waiting.
 * The record is marked Sent, with the time, before the email is handed over, so it can never go out twice. A receipt that
 * cannot be sent says why on the record and shows in the staff report. Setting Receipt Status back to Waiting sends it again.
 *
 * The wording is WCF's donation receipt form from its attorney (A.J., Dec 23 2026). Left out: the lines for checks and
 * donated property, which a website card gift never is, and the signer's name (no staff names in public emails). Change
 * the attorney's sentences only with WCF's say. IRS Publication 1771 needs the organization's name, the amount, and that
 * no goods or services were given in return. It also carries the date, EIN and Florida's registration statement
 * (CH59368). Never any card details.
 */
public without sharing class WCF_DonationReceipt {
    public static final String SUBJECT = 'Thank you for your gift to Warriors Choice Foundation';
    public static final String FROM_ADDRESS = 'info@warriorschoice.org';
    static final String CONTACT_ADDRESS = 'communityrelations@warriorschoice.org';
    static final String FLORIDA = 'Warriors Choice Foundation, Inc., Florida registration number CH59368. A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED '
        + 'FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE (800-435-7352) WITHIN THE STATE OR AT WWW.FDACS.GOV. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.';
    static final String LOGO = 'https://warriorschoice.org/wp-content/uploads/2025/04/WCF-Landing-Page-Script_-e1743697050452-1024x132.png';

    /** Tests: messages are collected here instead of sent, and testError makes the send fail. */
    @TestVisible static List<Messaging.SingleEmailMessage> testSent = new List<Messaging.SingleEmailMessage>();
    @TestVisible static String testError;

    /** Sends the receipt if it is due. Never throws: whatever goes wrong is written on the donation. */
    public static Boolean send(Id donationId) {
        try {
            WCF_Donation_Config__c cfg = WCF_Donation_Config__c.getOrgDefaults();
            if (cfg == null || cfg.Receipts_On__c != true || cfg.Receipts_From__c == null) return false;
            WCF_Donation__c d = load(donationId);
            if (d == null || d.Status__c != 'Processed' || d.Receipt_Status__c != 'Waiting' || d.Processed_On__c == null) return false;
            if (d.Processed_On__c < cfg.Receipts_From__c) return mark(d, 'Do not send', 'Processed before receipts were switched on.');
            if (String.isBlank(d.Donor_Email__c)) return mark(d, 'Could not send', 'There is no email address for this donor.');
            if (d.Amount__c == null || d.Amount__c <= 0) return mark(d, 'Could not send', 'The amount is missing.');

            DateTime sentOn = System.now();
            update new WCF_Donation__c(Id = d.Id, Receipt_Status__c = 'Sent', Receipt_Sent_On__c = sentOn, Receipt_Note__c = null);
            String problem = deliver(message(d));
            if (problem != null) {
                update new WCF_Donation__c(Id = d.Id, Receipt_Status__c = 'Could not send', Receipt_Sent_On__c = d.Receipt_Sent_On__c, Receipt_Note__c = problem.left(255));
                return false;
            }
            WCF_Donations.acknowledge(d.Opportunity__c, sentOn);
            return true;
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_DonationReceipt ' + e.getTypeName() + ' ' + e.getMessage());
            return false;
        }
    }

    static WCF_Donation__c load(Id i) {
        List<WCF_Donation__c> ds = [SELECT Id, Name, Donor_First_Name__c, Donor_Last_Name__c, Donor_Email__c, Amount__c, Covered_Processing_Fee__c, Frequency__c, Source__c,
            Status__c, Processed_On__c, Receipt_Status__c, Receipt_Sent_On__c, Opportunity__c FROM WCF_Donation__c WHERE Id = :i FOR UPDATE];
        return ds.isEmpty() ? null : ds[0];
    }

    static Boolean mark(WCF_Donation__c d, String status, String why) {
        update new WCF_Donation__c(Id = d.Id, Receipt_Status__c = status, Receipt_Note__c = why);
        return false;
    }

    /** Null when the email was accepted, else the reason. */
    static String deliver(Messaging.SingleEmailMessage m) {
        if (Test.isRunningTest()) {
            if (testError != null) return testError;
            testSent.add(m);
            return null;
        }
        try {
            Messaging.SendEmailResult r = Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ m }, false)[0];
            return r.isSuccess() ? null : r.getErrors()[0].getMessage();
        } catch (Exception e) {
            return e.getMessage();
        }
    }

    static Messaging.SingleEmailMessage message(WCF_Donation__c d) {
        Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
        Id sender = senderId();
        if (sender != null) m.setOrgWideEmailAddressId(sender);
        m.setToAddresses(new List<String>{ d.Donor_Email__c });
        m.setSubject(SUBJECT);
        m.setHtmlBody(html(d));
        m.setPlainTextBody(text(d));
        m.setSaveAsActivity(false);
        m.setCharset('UTF-8');
        return m;
    }

    /** Looked up by name so this class also compiles in a sandbox where email access is off. */
    static Id senderId() {
        try {
            List<SObject> a = Database.query('SELECT Id FROM OrgWideEmailAddress WHERE Address = :FROM_ADDRESS LIMIT 1');
            return a.isEmpty() ? null : a[0].Id;
        } catch (Exception e) { return null; }
    }

    // ---------------------------------------------------------------- wording

    static String donor(WCF_Donation__c d) { return ((d.Donor_First_Name__c == null ? '' : d.Donor_First_Name__c + ' ') + (d.Donor_Last_Name__c == null ? '' : d.Donor_Last_Name__c)).trim(); }
    static String day(WCF_Donation__c d) { return d.Processed_On__c.format('MMMM d, yyyy', 'America/New_York'); }
    static String greeting(WCF_Donation__c d) { return String.isBlank(d.Donor_First_Name__c) ? 'Hello,' : 'Dear ' + d.Donor_First_Name__c.trim() + ','; }
    static String thanks(WCF_Donation__c d) {
        return 'On behalf of the Board of Directors for Warriors Choice Foundation, a 501(c)(3) nonprofit organization, we would like to thank you for your generous support of our organization. '
            + 'Accordingly, we would like to acknowledge your ' + (d.Frequency__c == 'Monthly' ? 'monthly ' : '') + 'donation of ' + money(d.Amount__c) + ' on ' + day(d) + '.';
    }
    static final String IMPACT = 'Because of supporters like you, more combat veterans and first responders receive the care they\u2019ve earned: service dogs, our Resiliency Program, and long-term success services.';
    static final String NOTHING_GIVEN = 'No goods or services were provided.';
    static final String TAX = 'Please keep this written acknowledgment of your donation for your tax records. The IRS will no longer accept your canceled check as proof of any donation of $250 or more. '
        + 'Changes in tax law also require us to estimate the value of goods or services, if any, that have been rendered to you in return for your contribution and to remind you that your contribution '
        + 'is deductible only to the extent that it exceeds what we have provided. For your records, our Federal Tax-Exemption number is 81-4094917.';
    static final String CLOSING = 'Thank you for your continued support of our important work in this field!';

    static List<List<String>> lines(WCF_Donation__c d) {
        List<List<String>> l = new List<List<String>>();
        if (donor(d) != '') l.add(new List<String>{ 'Donor', donor(d) });
        l.add(new List<String>{ 'Amount', money(d.Amount__c) });
        if (d.Covered_Processing_Fee__c != null && d.Covered_Processing_Fee__c > 0) l.add(new List<String>{ 'Includes', money(d.Covered_Processing_Fee__c) + ' you added to cover card costs' });
        l.add(new List<String>{ 'Date received', day(d) });
        l.add(new List<String>{ 'Type', d.Frequency__c == 'Monthly' ? 'Monthly gift' : 'One-time gift' });
        if (d.Source__c == WCF_Donations.SERVICE_DOG) l.add(new List<String>{ 'Given through', 'Service Dog Program donation form' });
        l.add(new List<String>{ 'Provided in return', NOTHING_GIVEN });
        l.add(new List<String>{ 'Receipt number', d.Name });
        return l;
    }

    /** Public so an administrator can preview a receipt without sending it. */
    public static String html(WCF_Donation__c d) {
        String rows = '';
        for (List<String> l : lines(d)) rows += '<tr><td style="padding:6px 12px 6px 0;color:#5F6368;font-size:15px;line-height:1.5;vertical-align:top;width:38%;">' + l[0]
            + '</td><td style="padding:6px 0;color:#0D0E10;font-size:' + (l[0] == 'Amount' ? '18px' : '15px') + ';line-height:1.5;font-weight:bold;vertical-align:top;word-break:break-word;">' + e(l[1]) + '</td></tr>';
        String body = p(e(greeting(d))) + p(e(thanks(d))) + p(e(IMPACT))
            + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr><td style="background:#f7f8f9;border:1px solid #e3e5e8;border-radius:6px;padding:16px 18px;">'
            + '<h2 style="margin:0 0 8px 0;font-size:18px;line-height:1.3;color:#0D0E10;">Your donation receipt</h2>'
            + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table></td></tr></table>'
            + p(e(TAX)) + p(e(CLOSING))
            + p('Questions about your donation? Just reply to this email, or write to us at <a href="mailto:' + CONTACT_ADDRESS + '" style="color:#1B1E22;text-decoration:underline;">' + CONTACT_ADDRESS + '</a>.')
            + '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin-bottom:0;">Very truly yours,<br/><strong>Warriors Choice Foundation</strong></p>';
        String preview = 'Your receipt for ' + money(d.Amount__c) + ', received ' + day(d) + '.';
        return WCF_EmailLayout.darkSafe('<!DOCTYPE html><html lang="en">' + WCF_EmailLayout.head().replace('</head>', '<title>' + SUBJECT + '</title></head>') + '<body style="margin:0;padding:0;background-color:#f4f5f6;">'
            + '<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f4f5f6;">' + e(preview) + '</div>'
            + '<div style="background:#f4f5f6;padding:24px 0;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e3e5e8;border-radius:8px;">'
            + '<tr><td style="background:#0D0E10;padding:18px 24px;text-align:center;"><img src="' + LOGO + '" alt="Warriors Choice Foundation" width="260" style="max-width:260px;height:auto;border:0;"/></td></tr>'
            + '<tr><td style="padding:0;line-height:0;font-size:0;">' + WCF_EmailLayout.redBar(600, 4, '') + '</td></tr>'
            + '<tr><td class="wcf-pad" style="padding:28px 32px;"><h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.3;color:#0D0E10;">Thank you for your generosity.</h1>' + body + '</td></tr>'
            + '<tr><td class="wcf-pad" style="padding:0 32px 24px 32px;"><p style="margin:0;padding-top:16px;border-top:1px solid #e3e5e8;color:#5F6368;font-size:12px;line-height:1.5;">' + e(FLORIDA) + '</p></td></tr>'
            + '<tr><td style="background:#0D0E10;padding:16px 24px;"><p style="margin:0 0 4px 0;color:#ffffff;font-size:13px;font-weight:bold;">Warriors Choice Foundation, Inc.</p>'
            + '<p style="margin:0 0 4px 0;color:#A8AEB4;font-size:12px;">110 Front Street, Suite 300, Jupiter, FL 33477</p><p style="margin:0;color:#A8AEB4;font-size:12px;">Supporting combat veterans and first responders.</p></td></tr></table></div></body></html>');
    }

    public static String text(WCF_Donation__c d) {
        List<String> t = new List<String>{ greeting(d), '', thanks(d), '', IMPACT, '', 'YOUR DONATION RECEIPT' };
        for (List<String> l : lines(d)) t.add(l[0] + ': ' + l[1]);
        t.addAll(new List<String>{ '', TAX, '', CLOSING, '', 'Questions about your donation? Just reply to this email, or write to us at ' + CONTACT_ADDRESS + '.', '', 'Very truly yours,', 'Warriors Choice Foundation', '',
            FLORIDA, '', 'Warriors Choice Foundation, Inc.', '110 Front Street, Suite 300, Jupiter, FL 33477' });
        return String.join(t, '\n');
    }

    static String p(String h) { return '<p style="color:#1B1E22;font-size:16px;line-height:1.6;margin:0 0 14px 0;">' + h + '</p>'; }
    static String e(String s) { return s == null ? '' : s.escapeHtml4(); }

    /** $1,234.50 (Decimal.format() drops the cents on whole amounts). */
    public static String money(Decimal v) {
        if (v == null) return '$0.00';
        Decimal x = v.setScale(2);
        return '$' + x.intValue().format() + '.' + String.valueOf(x).substringAfter('.');
    }
}
