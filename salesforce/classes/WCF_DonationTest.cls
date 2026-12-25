/** Website donation tracker: the Stripe endpoint, every path through WCF_Donations, the receipt and the staff report. Donors are made up. */
@isTest
private class WCF_DonationTest {
    static final String SECRET = 'test_signing_secret_for_apex_tests';
    static Integer seq = 0;

    static WCF_Donation_Config__c config(Boolean receiptsOn) {
        WCF_Donation_Config__c c = new WCF_Donation_Config__c(SetupOwnerId = UserInfo.getOrganizationId(), Webhook_Secret__c = SECRET, Receipts_On__c = receiptsOn, Receipts_From__c = System.now().addDays(-2));
        insert c;
        return c;
    }
    static Long nowSec() { return System.now().getTime() / 1000; }

    static Map<String, Object> meta(String form, String resp, String type) {
        return new Map<String, Object>{ 'created_by' => 'FormAssembly - Stripe - Reference: Form ' + form + ' / Conn. 14 / Resp. ' + resp, 'fa_response_id' => resp,
            'donor_name' => 'Dana Sample', 'donation_type' => type, 'covered_processing_fee' => '1.08' };
    }
    static Map<String, Object> event(String type, Map<String, Object> o) {
        return new Map<String, Object>{ 'id' => 'evt_test_' + (++seq), 'object' => 'event', 'type' => type, 'livemode' => false, 'created' => nowSec(), 'data' => new Map<String, Object>{ 'object' => o } };
    }
    static Map<String, Object> intent(String id, String form, String resp) {
        return new Map<String, Object>{ 'id' => id, 'object' => 'payment_intent', 'amount' => 2608, 'amount_received' => 2608, 'customer' => 'cus_1', 'invoice' => null, 'metadata' => meta(form, resp, 'One-Time'),
            'charges' => new Map<String, Object>{ 'data' => new List<Object>{ new Map<String, Object>{ 'id' => 'ch_' + id, 'billing_details' => new Map<String, Object>{ 'email' => 'card@example.com', 'name' => 'D Sample' } } } } };
    }
    static Map<String, Object> invoice(String id, String reason, String sub, String resp) {
        return new Map<String, Object>{ 'id' => id, 'object' => 'invoice', 'billing_reason' => reason, 'subscription' => sub, 'customer' => 'cus_m', 'amount_paid' => 2700, 'amount_due' => 2700, 'payment_intent' => 'pi_' + id, 'charge' => 'ch_' + id,
            'customer_email' => 'dana@example.com', 'lines' => new Map<String, Object>{ 'data' => new List<Object>{ new Map<String, Object>{ 'metadata' => meta('10', resp, 'Recurring') } } } };
    }

    static RestResponse post(String body, String header) {
        RestRequest req = new RestRequest();
        req.httpMethod = 'POST';
        req.requestURI = '/stripewebhook';
        req.requestBody = body == null ? null : Blob.valueOf(body);
        if (header != null) req.addHeader('stripe-signature', header);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        WCF_StripeWebhook.testLiveMode = false;
        WCF_StripeWebhook.handlePost();
        return RestContext.response;
    }
    static String sign(String body, Long t, String secret) {
        return 't=' + t + ',v1=' + EncodingUtil.convertToHex(Crypto.generateMac('HmacSHA256', Blob.valueOf(t + '.' + body), Blob.valueOf(secret)));
    }
    static Integer send(Map<String, Object> ev) {
        String b = JSON.serialize(ev);
        return post(b, sign(b, nowSec(), SECRET)).statusCode;
    }
    /** Save a notification and work it, as the trigger does. */
    static void happens(Map<String, Object> ev) {
        System.assertEquals(200, send(ev));
        List<WCF_Stripe_Event__c> n = [SELECT Id FROM WCF_Stripe_Event__c WHERE Event_ID__c = :(String) ev.get('id')];
        if (!n.isEmpty()) WCF_Donations.work(n[0].Id);
    }
    static WCF_Donation__c committed(String resp, String frequency, DateTime at) {
        WCF_Donation__c d = new WCF_Donation__c(Gift_Key__c = 'FA-' + resp, FA_Response_ID__c = resp, Donor_First_Name__c = 'Dana', Donor_Last_Name__c = 'Sample', Donor_Email__c = 'dana@example.com',
            Donor_Phone__c = '555-0100', Amount__c = 26.08, Frequency__c = frequency, Source__c = 'General donation form', Committed_On__c = at);
        insert d;
        return d;
    }
    static WCF_Donation__c gift(String key) {
        return [SELECT Id, Name, Status__c, Amount__c, Covered_Processing_Fee__c, Frequency__c, Source__c, Committed_On__c, Processed_On__c, Failed_On__c, Failure_Reason__c, Refunded_Amount__c, Receipt_Status__c, Receipt_Sent_On__c, Receipt_Note__c,
            Donor_First_Name__c, Donor_Last_Name__c, Donor_Email__c, Opportunity__c, Recurring_Donation__c, Contact__c, Gift_Record_Note__c, Stripe_Charge_ID__c, Stripe_Invoice_ID__c, Stripe_Payment_Intent_ID__c FROM WCF_Donation__c WHERE Gift_Key__c = :key];
    }
    static Contact person() {
        Contact c = new Contact(FirstName = 'Dana', LastName = 'Sample', Email = 'dana@example.com');
        insert c;
        return c;
    }
    static Opportunity oneTimeGift(Contact c, String pi) {
        Opportunity o = new Opportunity(Name = 'Dana Sample Donation', StageName = 'Closed Won', CloseDate = Date.today(), Amount = 26.08, npsp__Primary_Contact__c = c.Id, Stripe_Payment_Intent_ID__c = pi, Stripe_Charge_ID__c = 'ch_' + pi);
        insert o;
        return o;
    }

    // ---------------------------------------------------------------- the endpoint

    @isTest static void refusesWhatItCannotTrust() {
        String b = JSON.serialize(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        System.assertEquals(503, post(b, sign(b, nowSec(), SECRET)).statusCode, 'no secret entered yet');
        config(false);
        System.assertEquals(400, post(b, null).statusCode, 'no signature');
        System.assertEquals(400, post(b, sign(b, nowSec(), 'another secret')).statusCode, 'wrong secret');
        System.assertEquals(400, post(b, sign(b, nowSec() - 900, SECRET)).statusCode, 'too old');
        System.assertEquals(400, post(b, sign(b, nowSec() + 900, SECRET)).statusCode, 'from the future');
        System.assertEquals(400, post(b.replace('2608', '9999'), sign(b, nowSec(), SECRET)).statusCode, 'changed on the way');
        System.assertEquals(400, post(b, 't=abc,v1=00').statusCode, 'nonsense time');
        System.assertEquals(400, post(b, 'v0=1').statusCode, 'no v1');
        System.assertEquals(400, post(null, 't=1,v1=00').statusCode, 'no body');
        System.assertEquals(400, post('not json', sign('not json', nowSec(), SECRET)).statusCode, 'not JSON');
        System.assertEquals(400, post('{}', sign('{}', nowSec(), SECRET)).statusCode, 'no event id');
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Stripe_Event__c]);
    }

    @isTest static void acceptsASecondSignatureWhileTheSecretChanges() {
        config(false);
        String b = JSON.serialize(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        Long t = nowSec();
        String good = sign(b, t, SECRET).substringAfter('v1=');
        RestResponse r = post(b, 't=' + t + ',v1=' + 'ab'.repeat(32) + ',v1=' + good + ',v0=zz');
        System.assertEquals(200, r.statusCode);
        System.assertEquals('{"received":true}', r.responseBody.toString());
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Stripe_Event__c]);
    }

    @isTest static void keepsOnlyDonationsAndOnlyOnce() {
        config(false);
        Map<String, Object> gift = event('payment_intent.succeeded', intent('pi_a', '10', '501'));
        System.assertEquals(200, send(gift));
        System.assertEquals(200, send(gift), 'the same event again');
        System.assertEquals(200, send(event('payment_intent.succeeded', intent('pi_b', '35', '502'))), 'an application fee');
        Map<String, Object> shop = intent('pi_c', '10', '503');
        shop.put('metadata', new Map<String, Object>{ 'order_id' => '3729' });
        System.assertEquals(200, send(event('payment_intent.succeeded', shop)), 'a shop order');
        Map<String, Object> monthly = intent('pi_d', '10', '504');
        monthly.put('invoice', 'in_1');
        System.assertEquals(200, send(event('payment_intent.succeeded', monthly)), 'its invoice events tell us');
        System.assertEquals(200, send(event('customer.created', new Map<String, Object>{ 'id' => 'cus_9' })));
        System.assertEquals(200, send(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_shop', 'amount' => 500, 'amount_refunded' => 500 })), 'a shop refund');
        Map<String, Object> live = event('payment_intent.succeeded', intent('pi_e', '10', '505'));
        live.put('livemode', true);
        System.assertEquals(200, send(live), 'live event in a test org');
        List<WCF_Stripe_Event__c> saved = [SELECT Type__c, Facts__c, Status__c FROM WCF_Stripe_Event__c];
        System.assertEquals(1, saved.size());
        System.assertEquals('New', saved[0].Status__c);
        System.assert(!saved[0].Facts__c.contains('billing_details'), 'only the picked facts are kept');
    }

    @isTest static void theTriggerWorksIt() {
        config(true);
        committed('501', 'One-time', System.now().addMinutes(-1));
        Test.startTest();
        System.assertEquals(200, send(event('payment_intent.succeeded', intent('pi_a', '10', '501'))));
        Test.stopTest();
        System.assertEquals('Processed', gift('FA-501').Status__c);
        System.assertEquals('Done', [SELECT Status__c FROM WCF_Stripe_Event__c].Status__c);
        System.assertEquals('Sent', gift('FA-501').Receipt_Status__c);
    }

    // ---------------------------------------------------------------- one-time gifts

    @isTest static void committedThenProcessedThenReceipted() {
        config(true);
        Contact c = person();
        Opportunity o = oneTimeGift(c, 'pi_a');
        DateTime sentOn = System.now().addMinutes(-2);
        committed('501', 'One-time', sentOn);
        System.assertEquals('Committed', gift('FA-501').Status__c);
        System.assertEquals('Waiting', gift('FA-501').Receipt_Status__c);
        Map<String, Object> ev = event('payment_intent.succeeded', intent('pi_a', '10', '501'));
        happens(ev);
        WCF_Donation__c d = gift('FA-501');
        System.assertEquals('Processed', d.Status__c);
        System.assertEquals(DateTime.newInstance((Long) ev.get('created') * 1000), d.Processed_On__c, 'Stripe\'s own time');
        System.assertEquals(26.08, d.Amount__c);
        System.assertEquals(1.08, d.Covered_Processing_Fee__c);
        System.assertEquals('ch_pi_a', d.Stripe_Charge_ID__c);
        System.assertEquals('dana@example.com', d.Donor_Email__c, 'the donor\'s address, not the card\'s');
        System.assertEquals(o.Id, d.Opportunity__c);
        System.assertEquals(c.Id, d.Contact__c);
        System.assertEquals('Sent', d.Receipt_Status__c);
        System.assertNotEquals(null, d.Receipt_Sent_On__c);
        o = [SELECT npsp__Acknowledgment_Status__c, npsp__Acknowledgment_Date__c, StageName, Amount FROM Opportunity WHERE Id = :o.Id];
        System.assertEquals('Acknowledged', o.npsp__Acknowledgment_Status__c);
        System.assertEquals(WCF_Donations.dayEt(System.now()), o.npsp__Acknowledgment_Date__c);
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());

        // Stripe repeats itself under a new event id: nothing changes and no second receipt goes out.
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        WCF_Donations.hourly();
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Donation__c]);
    }

    @isTest static void aMissingCommitmentIsMadeFromStripe() {
        config(true);
        happens(event('payment_intent.succeeded', intent('pi_a', '9', '700')));
        WCF_Donation__c d = gift('FA-700');
        System.assertEquals('Service Dog Program form', d.Source__c);
        System.assertEquals('Dana', d.Donor_First_Name__c);
        System.assertEquals('Sample', d.Donor_Last_Name__c);
        System.assertEquals('card@example.com', d.Donor_Email__c);
        System.assertEquals('Processed', d.Status__c);
        System.assertEquals('No matching gift in Salesforce yet.', d.Gift_Record_Note__c);
        System.assertEquals('Sent', d.Receipt_Status__c, 'the receipt does not wait for the Salesforce gift');

        // The form's connector saves the gift a moment later: the hourly job ties them together and dates the thank-you.
        Opportunity o = oneTimeGift(person(), 'pi_a');
        WCF_Donations.hourly();
        System.assertEquals(o.Id, gift('FA-700').Opportunity__c);
        System.assertEquals(null, gift('FA-700').Gift_Record_Note__c);
        System.assertEquals('Acknowledged', [SELECT npsp__Acknowledgment_Status__c FROM Opportunity WHERE Id = :o.Id].npsp__Acknowledgment_Status__c);
    }

    @isTest static void declinedThenPaid() {
        config(true);
        committed('501', 'One-time', System.now().addMinutes(-5));
        Map<String, Object> bad = intent('pi_a', '10', '501');
        bad.put('last_payment_error', new Map<String, Object>{ 'message' => 'Your card has insufficient funds.' });
        happens(event('payment_intent.payment_failed', bad));
        WCF_Donation__c d = gift('FA-501');
        System.assertEquals('Failed', d.Status__c);
        System.assertEquals('Your card has insufficient funds.', d.Failure_Reason__c);
        System.assertEquals(0, WCF_DonationReceipt.testSent.size(), 'never a receipt for a gift that was not paid');
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        System.assertEquals('Processed', gift('FA-501').Status__c);
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());
        happens(event('payment_intent.payment_failed', bad));
        System.assertEquals('Processed', gift('FA-501').Status__c, 'a late "failed" changes nothing');
    }

    @isTest static void neverPaidAndPaidOnAnotherTry() {
        config(true);
        committed('501', 'One-time', System.now().addHours(-3));
        committed('502', 'One-time', System.now().addMinutes(-30));
        WCF_Donations.hourly();
        System.assertEquals('Not paid', gift('FA-501').Status__c);
        System.assertEquals('Committed', gift('FA-502').Status__c, 'too soon to say');
        happens(event('payment_intent.succeeded', intent('pi_b', '10', '502')));
        WCF_Donations.hourly();
        System.assertEquals('Paid on another try', gift('FA-501').Status__c);
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());
    }

    @isTest static void theSameResponseChargedTwiceIsTwoGifts() {
        config(true);
        committed('501', 'One-time', System.now());
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        happens(event('payment_intent.succeeded', intent('pi_b', '10', '501')));
        System.assertEquals('pi_a', gift('FA-501').Stripe_Payment_Intent_ID__c);
        System.assertEquals('pi_b', gift('PI-pi_b').Stripe_Payment_Intent_ID__c);
        System.assertEquals(2, WCF_DonationReceipt.testSent.size());
    }

    /** The form can be linked to the wrong Stripe account: its charge number alone never makes a gift paid or receipted. */
    @isTest static void aSavedGiftIsNotPaidUntilStripeSaysSo() {
        config(true);
        committed('501', 'One-time', System.now().addHours(-3));
        Opportunity o = oneTimeGift(person(), 'pi_a');
        update new Opportunity(Id = o.Id, FA_Response_ID__c = '501');
        WCF_Donations.hourly();
        WCF_Donations.hourly();
        WCF_Donation__c d = gift('FA-501');
        System.assertEquals('Check Stripe', d.Status__c);
        System.assertEquals(null, d.Processed_On__c);
        System.assertEquals('Waiting', d.Receipt_Status__c);
        System.assertEquals(0, WCF_DonationReceipt.testSent.size(), 'no receipt on the word of the form alone');

        WCF_DonationReport.Data r = WCF_DonationReport.load(1);
        System.assertEquals(1, r.check.size());
        System.assertEquals(0, r.gifts.size() + r.unpaid.size(), 'neither a gift nor a donor to call about a failed card');
        System.assertEquals(', 1 donation item to follow up', WCF_DonationReport.subjectPart(r));
        String h = WCF_DonationReport.html(r, false);
        System.assert(h.contains('Not confirmed by Stripe (1)'), h);
        System.assert(!h.contains('the payment did not work'), h);
        System.assertEquals(new List<String>(), WCF_EmailLayout.bareLinks(h), 'every link is a button');

        // An earlier declined try that arrives late says nothing about this charge.
        happens(event('payment_intent.payment_failed', intent('pi_z', '10', '501')));
        System.assertEquals('Check Stripe', gift('FA-501').Status__c);

        // Stripe's own word settles it.
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        d = gift('FA-501');
        System.assertEquals('Processed', d.Status__c);
        System.assertEquals(o.Id, d.Opportunity__c);
        System.assertEquals('Sent', d.Receipt_Status__c);
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());
        System.assertEquals(0, WCF_DonationReport.load(1).check.size());
    }

    // ---------------------------------------------------------------- refunds and disputes

    @isTest static void refundsAndDisputes() {
        config(true);
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        happens(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 1000 }));
        System.assertEquals('Partly refunded', gift('FA-501').Status__c);
        System.assertEquals(10, gift('FA-501').Refunded_Amount__c);
        happens(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 2608 }));
        System.assertEquals('Refunded', gift('FA-501').Status__c);
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        System.assertEquals('Refunded', gift('FA-501').Status__c, 'a late "paid" does not undo a refund');

        happens(event('payment_intent.succeeded', intent('pi_b', '10', '502')));
        happens(event('charge.dispute.created', new Map<String, Object>{ 'id' => 'dp_1', 'charge' => 'ch_pi_b', 'payment_intent' => 'pi_b', 'amount' => 2608, 'reason' => 'product_not_received' }));
        System.assertEquals('Disputed', gift('FA-502').Status__c);
        System.assertEquals('Disputed with the card company: product not received.', gift('FA-502').Failure_Reason__c);
    }

    /** Stripe sends a missed notice again for days, so the notice of a first, smaller refund can arrive after the one that says all of it went back. */
    @isTest static void anOlderRefundNoticeThatArrivesLateLowersNothing() {
        config(true);
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        Map<String, Object> first = event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 1000 });
        first.put('created', nowSec() - 3600);
        happens(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 2608 }));
        happens(first);
        System.assertEquals('Refunded', gift('FA-501').Status__c, 'the first refund\'s notice came last: all of it had already gone back');
        System.assertEquals(26.08, gift('FA-501').Refunded_Amount__c);
    }

    @isTest static void aRefundBeforeTheReceiptStopsIt() {
        WCF_Donation_Config__c cfg = config(false);
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        System.assertEquals('Waiting', gift('FA-501').Receipt_Status__c, 'receipts are switched off');
        happens(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 2608 }));
        cfg.Receipts_On__c = true;
        update cfg;
        WCF_Donations.hourly();
        System.assertEquals('Do not send', gift('FA-501').Receipt_Status__c);
        System.assertEquals(0, WCF_DonationReceipt.testSent.size());
    }

    @isTest static void aRefundThatArrivesFirstWaits() {
        config(true);
        Map<String, Object> refund = event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_a', 'payment_intent' => 'pi_a', 'amount' => 2608, 'amount_refunded' => 2608, 'metadata' => meta('10', '501', 'One-Time') });
        happens(refund);
        System.assertEquals('Error', [SELECT Status__c FROM WCF_Stripe_Event__c].Status__c);
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        WCF_Donations.hourly();
        System.assertEquals('Refunded', gift('FA-501').Status__c);
        // A refund of a gift from before the tracker is let go after a few tries, without troubling anyone.
        Map<String, Object> old = event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_old', 'payment_intent' => 'pi_old', 'amount' => 2608, 'amount_refunded' => 2608, 'metadata' => meta('10', '40', 'One-Time') });
        happens(old);
        WCF_Donations.hourly();
        WCF_Donations.hourly();
        System.assertEquals('Nothing to do', [SELECT Status__c FROM WCF_Stripe_Event__c WHERE Event_ID__c = :(String) old.get('id')].Status__c);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Form_Error__c]);
    }

    @isTest static void staffHearAboutANotificationThatKeepsFailing() {
        config(true);
        WCF_Stripe_Event__c n = new WCF_Stripe_Event__c(Event_ID__c = 'evt_bad', Type__c = 'payment_intent.succeeded', Happened_On__c = System.now(), Facts__c = '{"kind":"paid","amount":"x"}', Status__c = 'New');
        insert n;
        for (Integer i = 0; i < 4; i++) WCF_Donations.work(n.Id);
        n = [SELECT Status__c, Tries__c, Error__c FROM WCF_Stripe_Event__c WHERE Id = :n.Id];
        System.assertEquals('Error', n.Status__c);
        System.assertEquals(4, n.Tries__c);
        System.assertNotEquals(null, n.Error__c);
        System.assertEquals(1, [SELECT COUNT() FROM WCF_Form_Error__c], 'told once');
    }

    // ---------------------------------------------------------------- monthly gifts

    static npe03__Recurring_Donation__c monthlyGift(Contact c, String sub) {
        npe03__Recurring_Donation__c rd = new npe03__Recurring_Donation__c(npe03__Contact__c = c.Id, npe03__Amount__c = 27, npe03__Installment_Period__c = 'Monthly', npsp__InstallmentFrequency__c = 1, npsp__RecurringType__c = 'Open',
            npsp__Status__c = 'Active', npsp__StartDate__c = Date.today(), npsp__Day_of_Month__c = String.valueOf(Math.min(Date.today().day(), 28)), npe03__Date_Established__c = Date.today(), Stripe_Subscription_ID__c = sub, Stripe_Customer_ID__c = 'cus_m');
        insert rd;
        return rd;
    }
    static Opportunity installment(npe03__Recurring_Donation__c rd, Contact c) {
        List<Opportunity> os = [SELECT Id, CloseDate, StageName FROM Opportunity WHERE npe03__Recurring_Donation__c = :rd.Id AND IsClosed = false ORDER BY CloseDate LIMIT 1];
        if (!os.isEmpty()) return os[0];
        Opportunity o = new Opportunity(Name = 'Installment', StageName = 'Pledged', CloseDate = Date.today(), Amount = 27, npe03__Recurring_Donation__c = rd.Id, npsp__Primary_Contact__c = c.Id);
        insert o;
        return o;
    }

    @isTest static void monthlyGiftFromFirstChargeToEnd() {
        config(true);
        Contact c = person();
        npe03__Recurring_Donation__c rd = monthlyGift(c, 'sub_1');
        Opportunity first = installment(rd, c);
        committed('600', 'Monthly', System.now().addMinutes(-1));
        Test.startTest();
        happens(event('invoice.paid', invoice('in_1', 'subscription_create', 'sub_1', '600')));
        WCF_Donation__c d = gift('FA-600');
        System.assertEquals('Processed', d.Status__c);
        System.assertEquals('Monthly', d.Frequency__c);
        System.assertEquals(27, d.Amount__c);
        System.assertEquals(rd.Id, d.Recurring_Donation__c, 'note: ' + d.Gift_Record_Note__c);
        System.assertEquals(first.Id, d.Opportunity__c, 'note: ' + d.Gift_Record_Note__c);
        first = [SELECT StageName, Stripe_Charge_ID__c, npsp__Acknowledgment_Status__c, CloseDate FROM Opportunity WHERE Id = :first.Id];
        System.assertEquals('Closed Won', first.StageName);
        System.assertEquals('ch_in_1', first.Stripe_Charge_ID__c);
        System.assertEquals('Acknowledged', first.npsp__Acknowledgment_Status__c);
        System.assertEquals(1, WCF_DonationReceipt.testSent.size());

        // The next month's charge: declined, then paid. Its own record, its own receipt, the donor as WCF corrected them.
        update new WCF_Donation__c(Id = d.Id, Donor_Email__c = 'dana.new@example.com');
        Map<String, Object> declined = invoice('in_2', 'subscription_cycle', 'sub_1', '600');
        declined.put('next_payment_attempt', nowSec() + 86400);
        happens(event('invoice.payment_failed', declined));
        System.assertEquals('Failed', gift('INV-in_2').Status__c);
        System.assert(gift('INV-in_2').Failure_Reason__c.contains('Stripe tries again on'));
        System.assertEquals(1, [SELECT Stripe_Failed_Payment_Count__c FROM npe03__Recurring_Donation__c WHERE Id = :rd.Id].Stripe_Failed_Payment_Count__c);
        happens(event('invoice.paid', invoice('in_2', 'subscription_cycle', 'sub_1', '600')));
        WCF_Donation__c second = gift('INV-in_2');
        System.assertEquals('Processed', second.Status__c);
        System.assertEquals('dana.new@example.com', second.Donor_Email__c);
        System.assertEquals(2, WCF_DonationReceipt.testSent.size());
        Test.stopTest();
        System.assertNotEquals(null, second.Opportunity__c, 'note: ' + second.Gift_Record_Note__c);
        System.assertNotEquals(d.Opportunity__c, second.Opportunity__c);
        System.assertEquals(0, [SELECT Stripe_Failed_Payment_Count__c FROM npe03__Recurring_Donation__c WHERE Id = :rd.Id].Stripe_Failed_Payment_Count__c);

        happens(event('customer.subscription.deleted', new Map<String, Object>{ 'id' => 'sub_1', 'customer' => 'cus_m', 'metadata' => meta('10', '600', 'Recurring') }));
        rd = [SELECT npsp__Status__c, npsp__ClosedReason__c FROM npe03__Recurring_Donation__c WHERE Id = :rd.Id];
        System.assertEquals('Closed', rd.npsp__Status__c, 'error: ' + [SELECT Error__c FROM WCF_Stripe_Event__c ORDER BY Name DESC LIMIT 1].Error__c);
        System.assertEquals('Canceled in Stripe', rd.npsp__ClosedReason__c);
    }

    @isTest static void readsNewerStripeShapes() {
        WCF_Donations.Facts f = WCF_Donations.read(event('invoice.paid', new Map<String, Object>{ 'id' => 'in_9', 'billing_reason' => 'subscription_cycle', 'amount_paid' => 2700, 'customer' => new Map<String, Object>{ 'id' => 'cus_x' },
            'parent' => new Map<String, Object>{ 'subscription_details' => new Map<String, Object>{ 'subscription' => 'sub_9', 'metadata' => meta('9', '88', 'Recurring') } },
            'payments' => new Map<String, Object>{ 'data' => new List<Object>{ new Map<String, Object>{ 'payment' => new Map<String, Object>{ 'payment_intent' => 'pi_9' } } } } }));
        System.assertEquals('sub_9', f.subscription);
        System.assertEquals('pi_9', f.intent);
        System.assertEquals('cus_x', f.customer);
        System.assertEquals('9', f.form);
        System.assertEquals('INV-in_9', WCF_Donations.key(f));
        Map<String, Object> pi = intent('pi_n', '10', '77');
        pi.remove('charges');
        pi.put('latest_charge', 'ch_n');
        System.assertEquals('ch_n', WCF_Donations.read(event('payment_intent.succeeded', pi)).charge);
        Map<String, Object> free = invoice('in_0', 'subscription_create', 'sub_0', '1');
        free.put('amount_paid', 0);
        System.assertEquals(null, WCF_Donations.read(event('invoice.paid', free)), 'nothing was charged');
        Map<String, Object> other = invoice('in_5', 'manual', null, '1');
        System.assertEquals(null, WCF_Donations.read(event('invoice.paid', other)), 'not a monthly gift');
    }

    // ---------------------------------------------------------------- the receipt

    @isTest static void whatTheReceiptSays() {
        WCF_Donation__c d = new WCF_Donation__c(Donor_First_Name__c = 'Dana <b>', Donor_Last_Name__c = 'O\'Sample', Donor_Email__c = 'dana@example.com', Amount__c = 1303.40, Covered_Processing_Fee__c = 38.4,
            Frequency__c = 'Monthly', Source__c = 'Service Dog Program form', Processed_On__c = DateTime.newInstanceGmt(2027, 1, 1, 3, 30, 0));
        String h = WCF_DonationReceipt.html(d);
        String t = WCF_DonationReceipt.text(d);
        for (String s : new List<String>{ '$1,303.40', '$38.40', 'December 31, 2026', 'Monthly gift', '81-4094917', '501(c)(3)', 'No goods or services were provided.', 'On behalf of the Board of Directors', 'acknowledge your monthly donation of $1,303.40 on December 31, 2026.',
                'deductible only to the extent that it exceeds what we have provided', 'CH59368', 'Service Dog Program donation form', 'communityrelations@warriorschoice.org' }) {
            System.assert(h.contains(s), 'html: ' + s);
            System.assert(t.contains(s), 'text: ' + s);
        }
        System.assert(h.contains('Dana &lt;b&gt;') && !h.contains('Dana <b>'), 'names are escaped');
        // The attorney's sentence about a "canceled check" is the only one: nothing about canceling a gift (Seth, Dec 23 2026).
        System.assertEquals(1, h.toLowerCase().countMatches('cancel'), 'no cancel wording');
        System.assertEquals(1, t.toLowerCase().countMatches('cancel'), 'no cancel wording');
        System.assert(!h.containsIgnoreCase('#C8102E'), 'brand red only');
        d.Donor_First_Name__c = null; d.Donor_Last_Name__c = null; d.Covered_Processing_Fee__c = 0;
        System.assert(WCF_DonationReceipt.text(d).startsWith('Hello,'));
        System.assert(!WCF_DonationReceipt.text(d).contains('card costs'));
    }

    @isTest static void receiptsThatDoNotGo() {
        WCF_Donation_Config__c cfg = config(true);
        WCF_DonationReceipt.testError = 'Email address is invalid';
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        WCF_Donation__c d = gift('FA-501');
        System.assertEquals('Could not send', d.Receipt_Status__c);
        System.assertEquals('Email address is invalid', d.Receipt_Note__c);
        System.assertEquals(null, d.Receipt_Sent_On__c);
        WCF_DonationReceipt.testError = null;
        WCF_Donations.hourly();
        System.assertEquals(0, WCF_DonationReceipt.testSent.size(), 'a person has to look first');
        update new WCF_Donation__c(Id = d.Id, Receipt_Status__c = 'Waiting', Donor_Email__c = 'fixed@example.com');
        WCF_Donations.hourly();
        System.assertEquals('Sent', gift('FA-501').Receipt_Status__c);
        System.assertEquals('fixed@example.com', WCF_DonationReceipt.testSent[0].getToAddresses()[0]);

        WCF_Donation__c none = committed('502', 'One-time', System.now());
        update new WCF_Donation__c(Id = none.Id, Status__c = 'Processed', Processed_On__c = System.now(), Donor_Email__c = null);
        System.assertEquals(false, WCF_DonationReceipt.send(none.Id));
        System.assertEquals('Could not send', gift('FA-502').Receipt_Status__c);
        WCF_Donation__c old = committed('503', 'One-time', System.now());
        update new WCF_Donation__c(Id = old.Id, Status__c = 'Processed', Processed_On__c = cfg.Receipts_From__c.addMinutes(-1));
        System.assertEquals(false, WCF_DonationReceipt.send(old.Id));
        System.assertEquals('Do not send', gift('FA-503').Receipt_Status__c);
    }

    // ---------------------------------------------------------------- the staff report and the schedule

    @isTest static void theStaffReport() {
        config(true);
        System.assertEquals('', WCF_DonationReport.subjectPart(WCF_DonationReport.load(1)));
        System.assert(WCF_DonationReport.html(WCF_DonationReport.load(1), false).contains('No gifts were processed'));
        happens(event('payment_intent.succeeded', intent('pi_a', '10', '501')));
        committed('502', 'One-time', System.now().addHours(-5));
        WCF_DonationReceipt.testError = 'Email address is invalid';
        happens(event('payment_intent.succeeded', intent('pi_c', '9', '503')));
        WCF_DonationReceipt.testError = null;
        happens(event('payment_intent.succeeded', intent('pi_d', '10', '504')));
        happens(event('charge.refunded', new Map<String, Object>{ 'id' => 'ch_pi_d', 'payment_intent' => 'pi_d', 'amount' => 2608, 'amount_refunded' => 2608 }));
        WCF_Donation__c late = committed('505', 'One-time', System.now().addDays(-3));
        update new WCF_Donation__c(Id = late.Id, Status__c = 'Processed', Processed_On__c = System.now().addDays(-3), Receipt_Status__c = 'Sent');
        WCF_DonationReport.Data d = WCF_DonationReport.load(1);
        System.assertEquals(3, d.gifts.size());
        System.assertEquals(1, d.unpaid.size());
        System.assertEquals(1, d.receipts.size());
        System.assertEquals(1, d.back.size());
        System.assertEquals(1, d.unlinked.size());
        System.assertEquals(', 3 website donations, 4 donation items to follow up', WCF_DonationReport.subjectPart(d));
        String h = WCF_DonationReport.html(d, false);
        for (String s : new List<String>{ 'Website donations since yesterday (3)', 'Did not go through (1)', 'Receipt could not be sent (1)', 'Refunded or disputed (1)', 'Paid, but no gift in Salesforce (1)', 'Email address is invalid' }) System.assert(h.contains(s), s);
        System.assertEquals(new List<String>(), WCF_EmailLayout.bareLinks(h), 'every link is a button');
        System.assert(!h.contains('pi_a') && !h.contains('ch_pi'), 'no Stripe numbers');
    }

    @isTest static void aBurstIsCountedNotListed() {
        List<WCF_Donation__c> many = new List<WCF_Donation__c>();
        for (Integer i = 0; i < 12; i++) many.add(new WCF_Donation__c(Gift_Key__c = 'FA-9' + i, Donor_Last_Name__c = 'Tester' + i, Amount__c = 5, Status__c = 'Not paid', Committed_On__c = System.now().addHours(-4)));
        insert many;
        String h = WCF_DonationReport.html(WCF_DonationReport.load(1), true);
        System.assert(h.contains('testing stolen card numbers'));
        System.assert(!h.contains('Tester3'));
    }

    @isTest static void theSchedule() {
        config(true);
        committed('501', 'One-time', System.now().addHours(-3));
        Test.startTest();
        System.schedule('WCF Website Donations test', '0 20 * * * ?', new WCF_DonationScheduler());
        Test.stopTest();
        new WCF_DonationScheduler().execute(null);
        System.assertEquals('Not paid', gift('FA-501').Status__c);
    }
}
