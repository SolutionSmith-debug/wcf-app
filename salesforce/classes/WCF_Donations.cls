/**
 * WCF_Donations: the website donation tracker. One WCF_Donation__c per gift payment, from the moment the donor sends the
 * form to the emailed receipt.
 *
 *   1. Committed   The form's Salesforce connector writes the record before the card is charged (Gift Key FA-<response>).
 *   2. Processed   Stripe says the money went through (WCF_StripeWebhook). Stripe's own time is the gift date.
 *                  Failed / Not paid / Paid on another try / Refunded / Disputed cover everything else that can happen.
 *                  Check Stripe: the form saved the gift as paid, but Stripe has not said so. Never receipted.
 *   3. Receipt     WCF_DonationReceipt emails it, once, and its time is saved here and on the Salesforce gift.
 *
 * Each later charge of a monthly gift is its own record (Gift Key INV-<Stripe invoice>), so it gets its own receipt, and
 * the matching installment in Salesforce is closed as paid.
 *
 * If the form's record is missing (its connector failed), the record is made from what Stripe knows. If Stripe's
 * notification is missing, the hourly job marks the gift Check Stripe for a person to look at: the form's word alone is
 * not enough, because a form linked to the wrong Stripe account would also save a gift with a charge number. Nothing here
 * ever charges, refunds or cancels anything: it only writes down what Stripe did.
 *
 * Runs from the trigger on WCF_Donation_Work__e (its Platform Event Subscriber Configuration names the user, the same
 * one as the website forms' connector) and hourly from WCF_DonationScheduler.
 */
public without sharing class WCF_Donations implements Callable {
    public class DonationException extends Exception {}

    public static final String GENERAL = 'General donation form';
    public static final String SERVICE_DOG = 'Service Dog Program form';
    static final String PAID = 'paid';
    static final String FAILED = 'failed';
    static final String REFUND = 'refund';
    static final String DISPUTE = 'dispute';
    static final String ENDED = 'ended';
    public static final String CHECK_STRIPE = 'Check Stripe';
    /** How long a donor's own payment may take before the commitment counts as not paid. */
    static final Integer NOT_PAID_HOURS = 2;
    static final Integer LINK_DAYS = 30;
    /** A later monthly charge closes an open installment only this close to its own date. */
    static final Integer INSTALLMENT_DAYS = 20;
    static final Integer MAX_TRIES = 24;
    static final Integer TELL_STAFF_AT = 3;

    // ---------------------------------------------------------------- what we keep of a Stripe notification

    public class Facts {
        public String type; public String kind;
        public String form; public String response;
        public String intent; public String charge; public String customer; public String subscription; public String invoice;
        public String donor; public String email; public String reason;
        public Boolean monthly = false; public Boolean first = false;
        public Decimal amount; public Decimal fee; public Decimal refunded;
        public Long created;
        public DateTime at() { return created == null ? System.now() : DateTime.newInstance(created * 1000); }
    }

    /** The facts in a Stripe event, or null when it is not a kind we use. Reads older and newer Stripe API shapes. */
    public static Facts read(Map<String, Object> event) {
        Map<String, Object> o = mapOf(mapOf(event, 'data'), 'object');
        String type = str(event, 'type');
        if (o == null || type == null) return null;
        Facts f = new Facts();
        f.type = type;
        f.created = event.get('created') instanceof Integer || event.get('created') instanceof Long ? Long.valueOf(String.valueOf(event.get('created'))) : null;
        f.customer = idOf(o.get('customer'));
        Map<String, Object> meta = mapOf(o, 'metadata');

        if (type == 'payment_intent.succeeded' || type == 'payment_intent.payment_failed') {
            if (idOf(o.get('invoice')) != null) return null; // a monthly charge: its invoice events tell us
            f.kind = type == 'payment_intent.succeeded' ? PAID : FAILED;
            f.intent = str(o, 'id');
            f.amount = cents(f.kind == PAID && o.get('amount_received') != null ? o.get('amount_received') : o.get('amount'));
            Map<String, Object> c = mapOf(o, 'latest_charge');
            if (c == null) c = first(mapOf(o, 'charges'));
            f.charge = c != null ? str(c, 'id') : idOf(o.get('latest_charge'));
            Map<String, Object> bill = mapOf(c, 'billing_details');
            f.email = pick(str(o, 'receipt_email'), str(bill, 'email'));
            f.donor = str(bill, 'name');
            f.reason = str(mapOf(o, 'last_payment_error'), 'message');
        } else if (type == 'invoice.paid' || type == 'invoice.payment_failed') {
            Map<String, Object> sub = mapOf(o, 'subscription_details');
            Map<String, Object> parent = mapOf(mapOf(o, 'parent'), 'subscription_details');
            f.kind = type == 'invoice.paid' ? PAID : FAILED;
            f.monthly = true;
            f.first = str(o, 'billing_reason') == 'subscription_create';
            f.invoice = str(o, 'id');
            f.subscription = pick(idOf(o.get('subscription')), parent == null ? null : idOf(parent.get('subscription')));
            f.amount = cents(f.kind == PAID ? o.get('amount_paid') : o.get('amount_due'));
            if (f.subscription == null || f.amount == null || f.amount <= 0) return null;
            Map<String, Object> pay = mapOf(first(mapOf(o, 'payments')), 'payment');
            f.intent = pick(idOf(o.get('payment_intent')), pay == null ? null : idOf(pay.get('payment_intent')));
            f.charge = pick(idOf(o.get('charge')), pay == null ? null : idOf(pay.get('charge')));
            f.email = str(o, 'customer_email');
            f.donor = str(o, 'customer_name');
            meta = mapOf(sub, 'metadata');
            if (str(meta, 'created_by') == null) meta = mapOf(parent, 'metadata');
            if (str(meta, 'created_by') == null) meta = lineMetadata(o);
            if (f.kind == FAILED) {
                f.reason = 'Stripe could not charge the card for the monthly gift.';
                Object next = o.get('next_payment_attempt');
                if (next != null) f.reason += ' Stripe tries again on ' + DateTime.newInstance(Long.valueOf(String.valueOf(next)) * 1000).format('MMMM d', 'America/New_York') + '.';
            }
        } else if (type == 'charge.refunded') {
            f.kind = REFUND;
            f.charge = str(o, 'id');
            f.intent = idOf(o.get('payment_intent'));
            f.invoice = idOf(o.get('invoice'));
            f.amount = cents(o.get('amount'));
            f.refunded = cents(o.get('amount_refunded'));
        } else if (type == 'charge.dispute.created') {
            f.kind = DISPUTE;
            f.charge = idOf(o.get('charge'));
            f.intent = idOf(o.get('payment_intent'));
            f.amount = cents(o.get('amount'));
            f.reason = str(o, 'reason');
        } else if (type == 'customer.subscription.deleted') {
            f.kind = ENDED;
            f.monthly = true;
            f.subscription = str(o, 'id');
            f.reason = str(mapOf(o, 'cancellation_details'), 'reason');
        } else {
            return null;
        }

        // FormAssembly stamps every payment it makes: "FormAssembly - Stripe - Reference: Form 10 / Conn. 14 / Resp. 3653".
        String stamp = str(meta, 'created_by');
        if (stamp != null) {
            Matcher m = Pattern.compile('Form\\s+(\\d{1,9})\\b').matcher(stamp);
            if (m.find()) f.form = m.group(1);
            m = Pattern.compile('Resp\\.\\s*(\\d{1,18})\\b').matcher(stamp);
            if (m.find()) f.response = m.group(1);
        }
        if (f.response == null && str(meta, 'fa_response_id') != null && str(meta, 'fa_response_id').isNumeric()) f.response = str(meta, 'fa_response_id');
        f.donor = pick(str(meta, 'donor_name'), f.donor);
        try { f.fee = str(meta, 'covered_processing_fee') == null ? null : Decimal.valueOf(str(meta, 'covered_processing_fee')).setScale(2); } catch (Exception e) { f.fee = null; }
        f.donor = cut(f.donor, 160); f.email = cut(f.email, 80); f.reason = cut(f.reason, 255);
        return f;
    }

    /** True for a payment made by one of WCF's donation forms. Refunds and disputes carry no form: they match by the payment. */
    public static Boolean ours(Facts f) {
        if (source(f.form) != null) return true;
        return (f.kind == REFUND || f.kind == DISPUTE) && byPayment(f) != null;
    }

    static String source(String form) {
        if (form == null) return null;
        WCF_Donation_Config__c cfg = WCF_Donation_Config__c.getOrgDefaults();
        if (listed(cfg == null ? null : cfg.General_Forms__c, '10', form)) return GENERAL;
        if (listed(cfg == null ? null : cfg.Service_Dog_Forms__c, '9', form)) return SERVICE_DOG;
        return null;
    }
    static Boolean listed(String setting, String standard, String form) {
        for (String s : (String.isBlank(setting) ? standard : setting).split(',')) if (s.trim() == form) return true;
        return false;
    }

    // ---------------------------------------------------------------- working a notification

    public static void handle(List<WCF_Donation_Work__e> events) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Donation_Work__e e : events) {
            try {
                Id i = Id.valueOf(e.Notification_Id__c);
                if (i.getSObjectType() == WCF_Stripe_Event__c.SObjectType) ids.add(i);
            } catch (Exception x) { System.debug(LoggingLevel.ERROR, 'WCF_Donations bad notification id'); }
        }
        List<WCF_Stripe_Event__c> ns = [SELECT Id FROM WCF_Stripe_Event__c WHERE Id IN :ids AND Status__c = 'New' ORDER BY Happened_On__c, Name];
        for (WCF_Stripe_Event__c n : ns) {
            if (tired()) return; // still New: the hourly job works the rest
            work(n.Id);
        }
    }

    @TestVisible
    static void work(Id notificationId) {
        Id donationId;
        Savepoint sp = Database.setSavepoint();
        try {
            WCF_Stripe_Event__c n = [SELECT Id, Facts__c, Status__c, Tries__c FROM WCF_Stripe_Event__c WHERE Id = :notificationId FOR UPDATE];
            if (n.Status__c != 'New' && n.Status__c != 'Error') return;
            donationId = apply((Facts) JSON.deserialize(n.Facts__c, Facts.class), n.Tries__c == null ? 0 : n.Tries__c.intValue());
            update new WCF_Stripe_Event__c(Id = n.Id, Status__c = donationId == null ? 'Nothing to do' : 'Done', Donation__c = donationId,
                Tries__c = (n.Tries__c == null ? 0 : n.Tries__c) + 1, Error__c = null);
        } catch (Exception e) {
            Database.rollback(sp);
            failed(notificationId, e.getTypeName() + ': ' + e.getMessage());
            return;
        }
        if (donationId != null) WCF_DonationReceipt.send(donationId);
    }

    static void failed(Id notificationId, String why) {
        WCF_Stripe_Event__c n = [SELECT Id, Name, Type__c, Tries__c FROM WCF_Stripe_Event__c WHERE Id = :notificationId];
        Integer tries = (n.Tries__c == null ? 0 : n.Tries__c.intValue()) + 1;
        update new WCF_Stripe_Event__c(Id = n.Id, Status__c = 'Error', Tries__c = tries, Error__c = why.left(255));
        System.debug(LoggingLevel.ERROR, 'WCF_Donations ' + n.Name + ' ' + why);
        if (tries == TELL_STAFF_AT) insert new WCF_Form_Error__c(
            Form__c = 'Website donation', Source__c = 'Stripe', Status__c = 'Open', Received_On__c = System.now(),
            Subject__c = 'A Stripe notification about a donation could not be saved: ' + n.Name,
            Error__c = 'Stripe Notification ' + n.Name + ' (' + n.Type__c + ') failed ' + tries + ' times. Salesforce keeps trying every hour, up to '
                + MAX_TRIES + ' times. Until then the donation it is about may be missing its processed date or its receipt.\n\n' + why
        );
    }

    /** Writes one notification into the tracker. Returns the donation, or null when there is nothing to write. */
    static Id apply(Facts f, Integer tries) {
        if (f.kind == PAID) return paid(f);
        if (f.kind == FAILED) return notPaid(f);
        if (f.kind == REFUND || f.kind == DISPUTE) return moneyBack(f, tries);
        if (f.kind == ENDED) return ended(f);
        return null;
    }

    static Id paid(Facts f) {
        WCF_Donation__c d = find(f);
        if (d == null) d = fresh(f);
        fill(d, f);
        if (d.Processed_On__c == null) d.Processed_On__c = f.at();
        // A refund or dispute that arrived first stands.
        if (d.Status__c != 'Refunded' && d.Status__c != 'Partly refunded' && d.Status__c != 'Disputed') d.Status__c = 'Processed';
        upsert d;
        link(d.Id);
        return d.Id;
    }

    static Id notPaid(Facts f) {
        WCF_Donation__c d = find(f);
        if (d == null) d = fresh(f);
        if (d.Processed_On__c != null) return d.Id; // paid after all: this one arrived late
        // An earlier try that was declined says nothing about the charge the form saved.
        if (d.Status__c == CHECK_STRIPE && d.Stripe_Payment_Intent_ID__c != f.intent) return d.Id;
        fill(d, f);
        d.Status__c = 'Failed';
        d.Failed_On__c = f.at();
        d.Failure_Reason__c = pick(f.reason, 'Stripe did not say why.');
        upsert d;
        if (f.monthly) {
            npe03__Recurring_Donation__c rd = recurring(f.subscription, f.customer);
            if (rd != null) update new npe03__Recurring_Donation__c(Id = rd.Id,
                Stripe_Failed_Payment_Count__c = (rd.Stripe_Failed_Payment_Count__c == null ? 0 : rd.Stripe_Failed_Payment_Count__c) + 1);
        }
        return d.Id;
    }

    static Id moneyBack(Facts f, Integer tries) {
        Id i = byPayment(f);
        if (i == null) {
            // Its "paid" notification may not have been worked yet: try again for two hours. After that it is a gift from before the tracker.
            if (source(f.form) != null && tries < 2) throw new DonationException('The payment this is about is not in the tracker yet.');
            return null;
        }
        WCF_Donation__c d = lock(i);
        if (f.kind == REFUND) {
            // Each notice says everything given back so far, and Stripe sends a missed one again for days. One older than
            // the refund already here (or as old, with less) arrived late: it never lowers what was given back.
            DateTime happened = f.at();
            Boolean late = d.Refunded_On__c != null && d.Refunded_Amount__c != null
                && (happened < d.Refunded_On__c || (happened == d.Refunded_On__c && f.refunded < d.Refunded_Amount__c));
            if (!late) {
                d.Refunded_On__c = happened;
                d.Refunded_Amount__c = f.refunded;
                d.Status__c = f.refunded >= (d.Amount__c == null ? f.amount : d.Amount__c) ? 'Refunded' : 'Partly refunded';
            }
        } else {
            d.Status__c = 'Disputed';
            d.Failure_Reason__c = cut('Disputed with the card company' + (f.reason == null ? '.' : ': ' + f.reason.replace('_', ' ') + '.'), 255);
        }
        if (d.Receipt_Status__c == 'Waiting') {
            d.Receipt_Status__c = 'Do not send';
            d.Receipt_Note__c = f.kind == REFUND ? 'Refunded before the receipt went out.' : 'Disputed before the receipt went out.';
        }
        update d;
        return d.Id;
    }

    /** The monthly gift was stopped in Stripe, by WCF, by the donor's bank or after too many declines. */
    static Id ended(Facts f) {
        npe03__Recurring_Donation__c rd = recurring(f.subscription, null);
        if (rd != null && rd.npsp__Status__c != 'Closed') update new npe03__Recurring_Donation__c(Id = rd.Id, npsp__Status__c = 'Closed',
            npsp__ClosedReason__c = 'Canceled in Stripe', npsp__EndDate__c = dayEt(f.at()));
        List<WCF_Donation__c> ds = [SELECT Id FROM WCF_Donation__c WHERE Stripe_Subscription_ID__c = :f.subscription ORDER BY Processed_On__c DESC NULLS LAST LIMIT 1];
        if (ds.isEmpty() && rd == null) return null;
        return ds.isEmpty() ? null : ds[0].Id;
    }

    // ---------------------------------------------------------------- the tracker record

    static final String FIELDS = 'Id, Name, Donor_First_Name__c, Donor_Last_Name__c, Donor_Email__c, Donor_Phone__c, Amount__c, Covered_Processing_Fee__c, Frequency__c, '
        + 'Source__c, Status__c, Committed_On__c, Processed_On__c, Failed_On__c, Refunded_On__c, Refunded_Amount__c, Receipt_Status__c, Receipt_Sent_On__c, Receipt_Note__c, FA_Response_ID__c, Gift_Key__c, '
        + 'Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c, Stripe_Customer_ID__c, Stripe_Subscription_ID__c, Stripe_Invoice_ID__c, Opportunity__c, Recurring_Donation__c, Contact__c';

    static WCF_Donation__c lock(Id i) {
        List<WCF_Donation__c> ds = Database.query('SELECT ' + FIELDS + ' FROM WCF_Donation__c WHERE Id = :i FOR UPDATE');
        return ds.isEmpty() ? null : ds[0];
    }

    /** One gift, one key: the form's own payment, or one later monthly charge. */
    @TestVisible
    static String key(Facts f) {
        if (f.monthly && !f.first) return 'INV-' + f.invoice;
        if (f.response != null) return 'FA-' + f.response;
        return f.monthly ? 'INV-' + f.invoice : 'PI-' + f.intent;
    }

    static WCF_Donation__c find(Facts f) {
        Id i = byPayment(f);
        if (i != null) return lock(i);
        String k = key(f);
        List<WCF_Donation__c> ds = [SELECT Id, Processed_On__c, Stripe_Payment_Intent_ID__c FROM WCF_Donation__c WHERE Gift_Key__c = :k LIMIT 1];
        // The same form response charged twice is two gifts: the second gets its own record (see fresh()).
        if (ds.isEmpty() || secondCharge(ds[0], f)) return null;
        return lock(ds[0].Id);
    }
    static Boolean secondCharge(WCF_Donation__c d, Facts f) {
        return d.Processed_On__c != null && d.Stripe_Payment_Intent_ID__c != null && f.intent != null && d.Stripe_Payment_Intent_ID__c != f.intent;
    }

    static Id byPayment(Facts f) {
        // Blank ids are left out: they would match every record that has none.
        if (f.intent != null) for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Stripe_Payment_Intent_ID__c = :f.intent LIMIT 1]) return d.Id;
        if (f.charge != null) for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Stripe_Charge_ID__c = :f.charge LIMIT 1]) return d.Id;
        if (f.invoice != null) for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Stripe_Invoice_ID__c = :f.invoice LIMIT 1]) return d.Id;
        return null;
    }

    /** A record the form did not write: a later monthly charge, or a commitment whose connector failed. */
    static WCF_Donation__c fresh(Facts f) {
        String k = key(f);
        if (![SELECT Id FROM WCF_Donation__c WHERE Gift_Key__c = :k LIMIT 1].isEmpty()) k = 'PI-' + f.intent;
        WCF_Donation__c d = new WCF_Donation__c(Gift_Key__c = k, Committed_On__c = f.at(), Receipt_Status__c = 'Waiting', Status__c = 'Committed');
        if (f.subscription != null) {
            // Later monthly charges: the donor as WCF knows them from the last one, with any correction staff made.
            List<WCF_Donation__c> earlier = [SELECT Donor_First_Name__c, Donor_Last_Name__c, Donor_Email__c, Donor_Phone__c, Committed_On__c, FA_Response_ID__c
                FROM WCF_Donation__c WHERE Stripe_Subscription_ID__c = :f.subscription ORDER BY Committed_On__c DESC, CreatedDate DESC LIMIT 1];
            if (!earlier.isEmpty()) {
                d.Donor_First_Name__c = earlier[0].Donor_First_Name__c; d.Donor_Last_Name__c = earlier[0].Donor_Last_Name__c;
                d.Donor_Email__c = earlier[0].Donor_Email__c; d.Donor_Phone__c = earlier[0].Donor_Phone__c;
                d.Committed_On__c = earlier[0].Committed_On__c;
            }
        }
        return d;
    }

    static void fill(WCF_Donation__c d, Facts f) {
        d.Source__c = pick(source(f.form), d.Source__c);
        d.Frequency__c = f.monthly ? 'Monthly' : 'One-time';
        if (f.amount != null) d.Amount__c = f.amount;
        if (f.fee != null) d.Covered_Processing_Fee__c = f.fee;
        d.FA_Response_ID__c = pick(d.FA_Response_ID__c, f.response);
        d.Stripe_Payment_Intent_ID__c = pick(f.intent, d.Stripe_Payment_Intent_ID__c);
        d.Stripe_Charge_ID__c = pick(f.charge, d.Stripe_Charge_ID__c);
        d.Stripe_Customer_ID__c = pick(f.customer, d.Stripe_Customer_ID__c);
        d.Stripe_Subscription_ID__c = pick(f.subscription, d.Stripe_Subscription_ID__c);
        d.Stripe_Invoice_ID__c = pick(f.invoice, d.Stripe_Invoice_ID__c);
        if (d.Donor_Last_Name__c == null && d.Donor_First_Name__c == null && f.donor != null) {
            String n = f.donor.normalizeSpace();
            d.Donor_First_Name__c = n.contains(' ') ? cut(n.substringBeforeLast(' '), 80) : null;
            d.Donor_Last_Name__c = cut(n.contains(' ') ? n.substringAfterLast(' ') : n, 80);
        }
        if (String.isBlank(d.Donor_Email__c)) d.Donor_Email__c = f.email;
    }

    // ---------------------------------------------------------------- the Salesforce gift (Opportunity)

    /**
     * Ties a processed payment to its Salesforce gift. The form's connector makes the gift a moment after Stripe charges the
     * card, so the first try can be too early; the hourly job tries again. A problem here never holds up the receipt.
     */
    @TestVisible
    static void link(Id donationId) {
        Savepoint sp = Database.setSavepoint();
        try {
            WCF_Donation__c d = lock(donationId);
            if (d == null || d.Processed_On__c == null || d.Opportunity__c != null) return;
            Opportunity o;
            if (d.Frequency__c == 'Monthly') {
                npe03__Recurring_Donation__c rd = recurring(d.Stripe_Subscription_ID__c, d.Stripe_Customer_ID__c);
                if (rd == null) { note(d, 'No matching recurring donation in Salesforce yet.'); return; }
                d.Recurring_Donation__c = rd.Id;
                d.Contact__c = rd.npe03__Contact__c;
                if (rd.Stripe_Failed_Payment_Count__c != null && rd.Stripe_Failed_Payment_Count__c > 0) update new npe03__Recurring_Donation__c(Id = rd.Id, Stripe_Failed_Payment_Count__c = 0);
                o = installment(d, rd);
                if (o == null) { note(d, 'The recurring donation has no open installment for this payment yet.'); return; }
            } else {
                o = oneTime(d);
                if (o == null) { note(d, 'No matching gift in Salesforce yet.'); return; }
                d.Contact__c = o.npsp__Primary_Contact__c;
            }
            d.Opportunity__c = o.Id;
            d.Gift_Record_Note__c = null;
            update d;
            if (d.Receipt_Sent_On__c != null) acknowledge(o.Id, d.Receipt_Sent_On__c);
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_Donations link ' + e.getMessage());
            update new WCF_Donation__c(Id = donationId, Gift_Record_Note__c = ('Could not update the gift: ' + e.getMessage()).left(255));
        }
    }
    static void note(WCF_Donation__c d, String text) { d.Gift_Record_Note__c = text; update d; }

    static Opportunity oneTime(WCF_Donation__c d) {
        if (d.Stripe_Payment_Intent_ID__c == null) return null;
        List<Opportunity> os = [SELECT Id, npsp__Primary_Contact__c FROM Opportunity WHERE Stripe_Payment_Intent_ID__c = :d.Stripe_Payment_Intent_ID__c LIMIT 1];
        return os.isEmpty() ? null : os[0];
    }

    static npe03__Recurring_Donation__c recurring(String subscription, String customer) {
        if (subscription != null) for (npe03__Recurring_Donation__c r : [SELECT Id, npe03__Contact__c, npe03__Organization__c, npe03__Recurring_Donation_Campaign__c, npsp__Status__c, Stripe_Failed_Payment_Count__c
            FROM npe03__Recurring_Donation__c WHERE Stripe_Subscription_ID__c = :subscription LIMIT 1]) return r;
        if (customer != null) for (npe03__Recurring_Donation__c r : [SELECT Id, npe03__Contact__c, npe03__Organization__c, npe03__Recurring_Donation_Campaign__c, npsp__Status__c, Stripe_Failed_Payment_Count__c
            FROM npe03__Recurring_Donation__c WHERE Stripe_Customer_ID__c = :customer AND Stripe_Subscription_ID__c = null ORDER BY CreatedDate DESC LIMIT 1]) return r;
        return null;
    }

    /** Closes the installment nearest the payment date as paid. A later charge with no open installment gets its own gift on the recurring donation. */
    static Opportunity installment(WCF_Donation__c d, npe03__Recurring_Donation__c rd) {
        Date paidOn = dayEt(d.Processed_On__c);
        Boolean later = d.Gift_Key__c != null && d.Gift_Key__c.startsWith('INV-');
        Opportunity best;
        for (Opportunity o : [SELECT Id, CloseDate, npsp__Primary_Contact__c FROM Opportunity WHERE npe03__Recurring_Donation__c = :rd.Id AND IsClosed = false ORDER BY CloseDate LIMIT 50])
            if (best == null || Math.abs(paidOn.daysBetween(o.CloseDate)) < Math.abs(paidOn.daysBetween(best.CloseDate))) best = o;
        if (later && best != null && Math.abs(paidOn.daysBetween(best.CloseDate)) > INSTALLMENT_DAYS) best = null;
        if (best == null && !later) return null; // the form's connector is still making it
        Opportunity up = new Opportunity(StageName = 'Closed Won', CloseDate = paidOn, Amount = d.Amount__c, Covered_Processing_Fee__c = d.Covered_Processing_Fee__c,
            Stripe_Payment_Intent_ID__c = d.Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c = d.Stripe_Charge_ID__c, Stripe_Customer_ID__c = d.Stripe_Customer_ID__c);
        if (best != null) {
            up.Id = best.Id;
            update up;
        } else {
            up.Name = cut(pick(((d.Donor_First_Name__c == null ? '' : d.Donor_First_Name__c + ' ') + (d.Donor_Last_Name__c == null ? '' : d.Donor_Last_Name__c)).trim(), 'Monthly') + ' Donation ' + paidOn.format(), 120);
            up.npe03__Recurring_Donation__c = rd.Id;
            up.npsp__Primary_Contact__c = rd.npe03__Contact__c;
            up.AccountId = rd.npe03__Organization__c;
            up.CampaignId = rd.npe03__Recurring_Donation_Campaign__c;
            List<Opportunity> siblings = [SELECT RecordTypeId FROM Opportunity WHERE npe03__Recurring_Donation__c = :rd.Id ORDER BY CloseDate DESC LIMIT 1];
            if (!siblings.isEmpty() && siblings[0].RecordTypeId != null) up.RecordTypeId = siblings[0].RecordTypeId;
            insert up;
        }
        return up;
    }

    /** The thank-you date on the gift itself, where NPSP's own reports look for it. */
    public static void acknowledge(Id opportunityId, DateTime sentOn) {
        if (opportunityId == null || sentOn == null) return;
        Database.SaveResult r = Database.update(new Opportunity(Id = opportunityId, npsp__Acknowledgment_Status__c = 'Acknowledged', npsp__Acknowledgment_Date__c = dayEt(sentOn)), false);
        if (!r.isSuccess()) System.debug(LoggingLevel.ERROR, 'WCF_Donations acknowledge ' + r.getErrors()[0].getMessage());
    }

    // ---------------------------------------------------------------- every hour

    /** WCF_DonationScheduler calls this by name, so the schedule never blocks a deploy of this class. */
    public Object call(String action, Map<String, Object> args) {
        if (action == 'hourly') hourly();
        return null;
    }

    public static void hourly() {
        DateTime now = System.now();
        for (WCF_Stripe_Event__c n : [SELECT Id FROM WCF_Stripe_Event__c WHERE (Status__c = 'New' AND CreatedDate < :now.addMinutes(-5)) OR (Status__c = 'Error' AND Tries__c < :MAX_TRIES)
                                      ORDER BY Happened_On__c, Name LIMIT 10]) if (!tired()) work(n.Id);
        for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Processed_On__c >= :now.addDays(-LINK_DAYS) AND Opportunity__c = null AND Status__c IN ('Processed', 'Refunded', 'Partly refunded', 'Disputed')
                                  ORDER BY LastModifiedDate LIMIT 10]) if (!tired()) link(d.Id);
        if (!tired()) savedWithoutStripe(now);
        if (!tired()) unpaid(now);
        if (!tired()) paidAnotherTime(now);
        for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Status__c = 'Processed' AND Receipt_Status__c = 'Waiting' ORDER BY Processed_On__c LIMIT 20]) if (!tired()) WCF_DonationReceipt.send(d.Id);
    }

    /**
     * The form saved a gift with a Stripe charge number, and Stripe never told Salesforce about it. Only Stripe's signed
     * notification proves the money reached WCF, so this asks for a person instead of calling it paid: no processed date, no
     * receipt. The payment number is kept so they can look it up, and so the notification settles it if it comes after all.
     */
    static void savedWithoutStripe(DateTime now) {
        Map<String, WCF_Donation__c> open = new Map<String, WCF_Donation__c>();
        for (WCF_Donation__c d : [SELECT Id, FA_Response_ID__c FROM WCF_Donation__c WHERE Status__c IN ('Committed', 'Not paid') AND Frequency__c = 'One-time' AND FA_Response_ID__c != null
                                  AND Processed_On__c = null AND Committed_On__c < :now.addHours(-1) AND Committed_On__c >= :now.addDays(-LINK_DAYS) ORDER BY Committed_On__c DESC LIMIT 200]) open.put(d.FA_Response_ID__c, d);
        if (open.isEmpty()) return;
        List<WCF_Donation__c> ups = new List<WCF_Donation__c>();
        for (Opportunity o : [SELECT Id, FA_Response_ID__c, Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c, Stripe_Customer_ID__c FROM Opportunity
                              WHERE FA_Response_ID__c IN :open.keySet() AND Stripe_Charge_ID__c != null AND IsWon = true]) {
            WCF_Donation__c d = open.remove(o.FA_Response_ID__c);
            if (d == null) continue;
            ups.add(new WCF_Donation__c(Id = d.Id, Status__c = CHECK_STRIPE,
                Stripe_Payment_Intent_ID__c = o.Stripe_Payment_Intent_ID__c, Stripe_Charge_ID__c = o.Stripe_Charge_ID__c, Stripe_Customer_ID__c = o.Stripe_Customer_ID__c));
        }
        Database.update(ups, false);
    }

    static void unpaid(DateTime now) {
        List<WCF_Donation__c> ups = new List<WCF_Donation__c>();
        for (WCF_Donation__c d : [SELECT Id FROM WCF_Donation__c WHERE Status__c = 'Committed' AND Processed_On__c = null AND Committed_On__c < :now.addHours(-NOT_PAID_HOURS) ORDER BY Committed_On__c LIMIT 200])
            ups.add(new WCF_Donation__c(Id = d.Id, Status__c = 'Not paid'));
        Database.update(ups, false);
    }

    /** A donor whose card was declined often sends the form again. Once they have paid, the earlier try needs no follow-up. */
    static void paidAnotherTime(DateTime now) {
        Map<String, List<WCF_Donation__c>> tries = new Map<String, List<WCF_Donation__c>>();
        for (WCF_Donation__c d : [SELECT Id, Donor_Email__c, Committed_On__c FROM WCF_Donation__c WHERE Status__c IN ('Failed', 'Not paid') AND Processed_On__c = null AND Gift_Key__c LIKE 'FA-%'
                                  AND Donor_Email__c != null AND Committed_On__c >= :now.addDays(-7) ORDER BY Committed_On__c DESC LIMIT 200]) {
            String e = d.Donor_Email__c.toLowerCase();
            if (!tries.containsKey(e)) tries.put(e, new List<WCF_Donation__c>());
            tries.get(e).add(d);
        }
        if (tries.isEmpty()) return;
        Map<Id, WCF_Donation__c> ups = new Map<Id, WCF_Donation__c>();
        for (WCF_Donation__c p : [SELECT Donor_Email__c, Processed_On__c FROM WCF_Donation__c WHERE Donor_Email__c IN :tries.keySet() AND Status__c = 'Processed' AND Gift_Key__c LIKE 'FA-%' AND Processed_On__c >= :now.addDays(-7)])
            for (WCF_Donation__c d : tries.get(p.Donor_Email__c.toLowerCase()))
                if (p.Processed_On__c > d.Committed_On__c) ups.put(d.Id, new WCF_Donation__c(Id = d.Id, Status__c = 'Paid on another try'));
        Database.update(ups.values(), false);
    }

    /** Stop well before a Salesforce limit; the next run carries on. */
    static Boolean tired() {
        return Limits.getQueries() > Limits.getLimitQueries() * 0.6 || Limits.getDmlStatements() > Limits.getLimitDmlStatements() * 0.6 || Limits.getCpuTime() > Limits.getLimitCpuTime() * 0.6;
    }

    // ---------------------------------------------------------------- small helpers

    /** The day in Eastern time, the day WCF runs on. */
    public static Date dayEt(DateTime t) { return Date.valueOf(t.format('yyyy-MM-dd', 'America/New_York')); }

    static Map<String, Object> mapOf(Map<String, Object> m, String k) { return m != null && m.get(k) instanceof Map<String, Object> ? (Map<String, Object>) m.get(k) : null; }
    static String str(Map<String, Object> m, String k) { return m != null && m.get(k) instanceof String && String.isNotBlank((String) m.get(k)) ? ((String) m.get(k)).trim() : null; }
    /** Stripe gives an id, or the whole object when it was expanded. */
    static String idOf(Object o) {
        if (o instanceof String) return String.isBlank((String) o) ? null : (String) o;
        return o instanceof Map<String, Object> ? str((Map<String, Object>) o, 'id') : null;
    }
    /** The first entry of a Stripe list. */
    static Map<String, Object> first(Map<String, Object> l) {
        Object data = l == null ? null : l.get('data');
        if (!(data instanceof List<Object>) || ((List<Object>) data).isEmpty()) return null;
        Object x = ((List<Object>) data)[0];
        return x instanceof Map<String, Object> ? (Map<String, Object>) x : null;
    }
    static Map<String, Object> lineMetadata(Map<String, Object> invoice) {
        Map<String, Object> lines = mapOf(invoice, 'lines');
        Object data = lines == null ? null : lines.get('data');
        if (data instanceof List<Object>) for (Object x : (List<Object>) data) {
            Map<String, Object> m = x instanceof Map<String, Object> ? mapOf((Map<String, Object>) x, 'metadata') : null;
            if (str(m, 'created_by') != null) return m;
        }
        return null;
    }
    static Decimal cents(Object o) { return o == null ? null : (Decimal.valueOf(String.valueOf(o)) / 100).setScale(2); }
    static String pick(String a, String b) { return String.isBlank(a) ? b : a; }
    static String cut(String s, Integer n) { return s == null ? null : s.left(n); }
}
