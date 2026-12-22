/** Conflict disclosures: that one exists and its disposition, never details. See WCF_Board. */
trigger WCF_BoardDisclosureTrigger on WCF_Board_Disclosure__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else WCF_Board.disclosureBefore(Trigger.new, Trigger.oldMap);
}
