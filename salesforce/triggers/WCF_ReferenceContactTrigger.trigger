/** Contact log for a service dog applicant's references: the newest entry is the reference's Contact Status. See WCF_ReferenceLog. */
trigger WCF_ReferenceContactTrigger on WCF_Reference_Contact__c (before insert, before update, after insert, after update, after delete, after undelete) {
    if (Trigger.isBefore) WCF_ReferenceLog.check(Trigger.new);
    else WCF_ReferenceLog.settle(Trigger.isDelete ? Trigger.old : Trigger.new);
}
