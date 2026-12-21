/** A new high-risk follow-up goes to the safety lead (the deputy when there is no lead). See WCF_AppSafety.route. */
trigger WCF_SafetyRoutingTrigger on WCF_Outreach__c (before insert) {
    WCF_AppSafety.route(Trigger.new);
}
