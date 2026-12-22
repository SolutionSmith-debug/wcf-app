/** Who was issued, received, signed and verified each governance document revision. See WCF_Board. */
trigger WCF_GovernanceExecutionTrigger on WCF_Governance_Execution__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else WCF_Board.executionBefore(Trigger.new, Trigger.oldMap);
}
