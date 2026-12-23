/**
 * WCF_StripeWebhook: where Stripe tells Salesforce what happened to a website donation (paid, declined, refunded,
 * disputed, monthly gift ended). Public address: /services/apexrest/stripewebhook on the WCF Engine Hooks site.
 *
 * It only checks, trims and saves; WCF_Donations does the work right after, as its own user.
 *   - Nothing is accepted until an administrator has entered Stripe's signing secret in WCF Donation Config. Without it
 *     the answer is 503, so Stripe keeps the notification and tries again (for up to three days).
 *   - Every notification must carry Stripe's signature over the exact bytes sent, no more than five minutes old.
 *   - A sandbox takes only Stripe's test-mode notifications and Production only live ones.
 *   - Only donations from WCF's two donation forms are kept. The shop, event tickets, application fees and every other
 *     Stripe payment are answered "received" and nothing is saved.
 *   - What is saved is a short list of facts (WCF_Donations.Facts). Never the whole message, never card details.
 * Stripe may send the same notification twice, or out of order: the event id is unique, and WCF_Donations does not
 * depend on the order.
 */
@RestResource(urlMapping='/stripewebhook')
global without sharing class WCF_StripeWebhook {
    @TestVisible private static final Integer MAX_BYTES = 1000000;
    @TestVisible private static final Integer TOLERANCE_SECONDS = 300;
    /** Tests choose which mode this org listens to. */
    @TestVisible private static Boolean testLiveMode;

    @HttpPost
    global static void handlePost() {
        RestResponse res = RestContext.response;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        Integer code;
        try {
            code = receive(RestContext.request);
        } catch (Exception e) {
            // Stripe tries again after a 500. The body is never logged.
            System.debug(LoggingLevel.ERROR, 'WCF_StripeWebhook ' + e.getTypeName() + ' ' + e.getMessage());
            code = 500;
        }
        res.statusCode = code;
        res.responseBody = Blob.valueOf('{"received":' + (code == 200) + '}');
    }

    private static Integer receive(RestRequest req) {
        WCF_Donation_Config__c cfg = WCF_Donation_Config__c.getOrgDefaults();
        String secret = cfg == null ? null : cfg.Webhook_Secret__c;
        if (String.isBlank(secret)) return 503;
        if (req == null || req.requestBody == null || req.requestBody.size() == 0) return 400;
        if (req.requestBody.size() > MAX_BYTES) return 413;

        String body;
        try { body = req.requestBody.toString(); } catch (Exception e) { return 400; }
        if (!signed(header(req, 'Stripe-Signature'), body, secret.trim())) return 400;

        Map<String, Object> event;
        try { event = (Map<String, Object>) JSON.deserializeUntyped(body); } catch (Exception e) { return 400; }
        String eventId = event.get('id') instanceof String ? (String) event.get('id') : null;
        if (String.isBlank(eventId)) return 400;
        if ((event.get('livemode') == true) != liveMode()) return 200;

        WCF_Donations.Facts f = WCF_Donations.read(event);
        if (f == null || !WCF_Donations.ours(f)) return 200;

        WCF_Stripe_Event__c n = new WCF_Stripe_Event__c(
            Event_ID__c = eventId.left(100), Type__c = f.type.left(80), Happened_On__c = f.at(),
            Facts__c = JSON.serialize(f, true), Status__c = 'New', Tries__c = 0
        );
        Database.SaveResult r = Database.insert(n, false);
        if (!r.isSuccess()) {
            for (Database.Error e : r.getErrors()) if (e.getStatusCode() == StatusCode.DUPLICATE_VALUE) return 200;
            throw new WCF_Donations.DonationException(r.getErrors()[0].getMessage());
        }
        // If this fails the notification is still saved, and the hourly job picks it up.
        EventBus.publish(new WCF_Donation_Work__e(Notification_Id__c = n.Id));
        return 200;
    }

    /** Stripe's scheme: "t=<seconds>,v1=<hex>[,v1=<hex>]", HMAC-SHA256 of "<t>.<body>". More than one v1 while a secret is being changed. */
    @TestVisible
    private static Boolean signed(String header, String body, String secret) {
        if (String.isBlank(header) || header.length() > 2000) return false;
        String t;
        List<String> given = new List<String>();
        for (String part : header.split(',')) {
            String k = part.substringBefore('=').trim();
            String v = part.substringAfter('=').trim();
            if (k == 't') t = v;
            else if (k == 'v1') given.add(v.toLowerCase());
        }
        if (t == null || !t.isNumeric() || t.length() > 11 || given.isEmpty()) return false;
        Long age = System.now().getTime() / 1000 - Long.valueOf(t);
        if (Math.abs(age) > TOLERANCE_SECONDS) return false;
        String expected = EncodingUtil.convertToHex(Crypto.generateMac('HmacSHA256', Blob.valueOf(t + '.' + body), Blob.valueOf(secret)));
        Boolean ok = false;
        for (String g : given) if (same(expected, g)) ok = true;
        return ok;
    }

    /** Compares every character whatever they are, so the time taken says nothing about how close a guess was. */
    private static Boolean same(String a, String b) {
        if (a.length() != b.length()) return false;
        Integer diff = 0;
        for (Integer i = 0; i < a.length(); i++) diff |= a.charAt(i) ^ b.charAt(i);
        return diff == 0;
    }

    private static String header(RestRequest req, String name) {
        for (String k : req.headers.keySet()) if (k.equalsIgnoreCase(name)) return req.headers.get(k);
        return null;
    }

    private static Boolean liveMode() {
        if (Test.isRunningTest() && testLiveMode != null) return testLiveMode;
        return ![SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox;
    }
}
