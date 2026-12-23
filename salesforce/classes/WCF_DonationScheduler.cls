/**
 * WCF_DonationScheduler: every hour, WCF_Donations retries Stripe notifications that failed, ties payments to their gifts,
 * marks commitments that were never paid, and sends receipts that are waiting.
 * Loads the class by name so a scheduled job never blocks a deploy of WCF_Donations.
 * Schedule once per org: System.schedule('WCF Website Donations', '0 20 * * * ?', new WCF_DonationScheduler());
 */
public with sharing class WCF_DonationScheduler implements Schedulable {
    public void execute(SchedulableContext sc) {
        Type t = Type.forName('WCF_Donations');
        if (t != null) ((Callable) t.newInstance()).call('hourly', new Map<String, Object>());
    }
}
