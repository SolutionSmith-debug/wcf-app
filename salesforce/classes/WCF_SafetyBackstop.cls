/**
 * Hourly: high-risk follow-ups still not contacted 24 hours after they opened go to the safety deputy, and the lead
 * and deputy get one short email (WCF_AppSafety.Setup.backstop). A backstop, never a response promise.
 * Loads WCF_AppSafety by name, so this scheduled job never blocks a redeploy of that class.
 * Schedule once, as an admin:  System.schedule('WCF_Safety_Backstop', '0 5 * * * ?', new WCF_SafetyBackstop());
 */
public without sharing class WCF_SafetyBackstop implements Schedulable {
    public void execute(SchedulableContext sc) {
        Callable c = (Callable) Type.forName('WCF_AppSafety').newInstance();
        c.call('backstop', null);
    }
}
