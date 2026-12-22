/** Governance register: a document is Approved only through a verified board disposition. See WCF_Board. */
trigger WCF_GovernanceDocTrigger on WCF_Governance_Doc__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else WCF_Board.docBefore(Trigger.new, Trigger.oldMap);
}
