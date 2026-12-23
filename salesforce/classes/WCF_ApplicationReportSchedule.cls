/**
 * Runs WCF_MemberApplicationReports every 15 minutes. Start once, as an administrator: WCF_ApplicationReportSchedule.start();
 *
 * Salesforce refuses to change a class while a scheduled job depends on it, or on anything it names in turn. So the job is
 * this small class, which finds the one that does the work by name: the app's other classes can be deployed while it runs.
 */
public with sharing class WCF_ApplicationReportSchedule implements Schedulable {
    public void execute(SchedulableContext sc) {
        ((Callable) Type.forName('WCF_MemberApplicationReports').newInstance()).call('run', null);
    }

    public static void start() {
        // A test's own names, so a test never clashes with the jobs already running in the org.
        String tag = Test.isRunningTest() ? ' (test)' : '';
        for (String m : new List<String>{ '4', '19', '34', '49' })
            System.schedule('WCF app: application reports :' + m.leftPad(2, '0') + tag, '0 ' + m + ' * * * ?', new WCF_ApplicationReportSchedule());
    }
}
