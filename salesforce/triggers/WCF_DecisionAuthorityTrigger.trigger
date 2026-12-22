/** One active Decision Authority row per request type; newly named deciders get the requests already waiting. See WCF_Approvals. */
trigger WCF_DecisionAuthorityTrigger on WCF_Decision_Authority__c (before insert, before update, after update) {
    if (Trigger.isBefore) WCF_Approvals.authorityBefore(Trigger.new);
    else WCF_Approvals.authorityAfter(Trigger.new, Trigger.oldMap);
}
