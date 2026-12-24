/**
 * WCF_OutreachRetryScheduler: once a day, WCF_OutreachRetry emails the people staff couldn't reach who are due an email.
 * Loads the class by name so a scheduled job never blocks a deploy of WCF_OutreachRetry.
 * Schedule once per org: System.schedule('WCF Could Not Reach Emails', '0 0 10 * * ?', new WCF_OutreachRetryScheduler());
 */
public with sharing class WCF_OutreachRetryScheduler implements Schedulable {
    public void execute(SchedulableContext sc) {
        Type t = Type.forName('WCF_OutreachRetry');
        if (t != null) ((Callable) t.newInstance()).call('daily', new Map<String, Object>());
    }
}
