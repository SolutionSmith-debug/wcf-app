/** Staff approval request rules: see WCF_Approvals. */
trigger WCF_ApprovalRequestTrigger on WCF_Approval_Request__c (before insert, after insert, before update, before delete) {
    if (Trigger.isBefore && Trigger.isInsert) WCF_Approvals.beforeInsert(Trigger.new);
    else if (Trigger.isAfter && Trigger.isInsert) WCF_Approvals.afterInsert(Trigger.new);
    else if (Trigger.isBefore && Trigger.isUpdate) WCF_Approvals.beforeUpdate(Trigger.new, Trigger.oldMap);
    else if (Trigger.isBefore && Trigger.isDelete) WCF_Approvals.beforeDelete(Trigger.old);
}
