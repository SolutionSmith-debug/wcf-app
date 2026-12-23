/**
 * WCF_ThanksScheduler: once a day, WCF_Thanks looks at recent gifts and makes the thank-yous that are due.
 * Loads the class by name so a scheduled job never blocks a deploy of WCF_Thanks.
 * Schedule once per org: System.schedule('WCF Donor Thank-Yous', '0 0 10 * * ?', new WCF_ThanksScheduler());
 */
public with sharing class WCF_ThanksScheduler implements Schedulable {
    public void execute(SchedulableContext sc) {
        Type t = Type.forName('WCF_Thanks');
        if (t != null) ((Callable) t.newInstance()).call('daily', new Map<String, Object>());
    }
}
