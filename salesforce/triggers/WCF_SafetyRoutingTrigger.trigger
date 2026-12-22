/**
 * New high-risk follow-ups go to the Program Safety lead (or deputy) as they are created (WCF_AppSafety.route).
 * The class is loaded by name, so this trigger never blocks a redeploy of WCF_AppSafety.
 */
trigger WCF_SafetyRoutingTrigger on WCF_Outreach__c (before insert) {
    Type safety = Type.forName('WCF_AppSafety');
    if (safety != null) ((Callable) safety.newInstance()).call('route', new Map<String, Object>{ 'rows' => Trigger.new });
}
