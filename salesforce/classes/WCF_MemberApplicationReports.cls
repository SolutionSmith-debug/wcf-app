/**
 * Sends the full application report (branded PDF, uploads attached) for applications that came in through the WCF app.
 *
 * The web form's connector signs in as an administrator, so its applications are reported the moment files land. The
 * app's own Salesforce user may open nothing, so it can't draw that PDF. This job runs every 15 minutes as whoever
 * scheduled it (an administrator) and hands each new application to the same report service. Staff already got the
 * short notice from WCF_MemberApplication when it arrived.
 * Start once, as an administrator: WCF_MemberApplicationReports.start();
 */
public with sharing class WCF_MemberApplicationReports implements Schedulable {
    public void execute(SchedulableContext sc) { run(); }

    /** Tries for a few hours, then stops: the notice already went out, and the record has everything. */
    public static List<Id> run() {
        DateTime since = System.now().addHours(-3);
        List<Id> sent = new List<Id>();
        for (WCF_App_Draft__c d : [SELECT Program__c FROM WCF_App_Draft__c WHERE Status__c = :WCF_MemberApplication.SENT AND LastModifiedDate >= :since
                AND Program__c != null AND Program__r.Last_Application_Report_Sent__c = null ORDER BY LastModifiedDate LIMIT 10]) {
            sent.add(d.Program__c);
            // One job each: every application's files are read into memory.
            if (!Test.isRunningTest()) System.enqueueJob(new WCF_ServiceDogApplicationReportService.ReportJob(new Set<Id>{ d.Program__c }));
        }
        return sent;
    }

    public static void start() {
        // A test's own names, so a test never clashes with the jobs already running in the org.
        String tag = Test.isRunningTest() ? ' (test)' : '';
        for (String m : new List<String>{ '4', '19', '34', '49' })
            System.schedule('WCF app: application reports :' + m.leftPad(2, '0') + tag, '0 ' + m + ' * * * ?', new WCF_MemberApplicationReports());
    }
}
