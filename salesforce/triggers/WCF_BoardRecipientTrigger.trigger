/** The roster snapshot of an issued cycle. See WCF_Board. */
trigger WCF_BoardRecipientTrigger on WCF_Board_Recipient__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.recipientDelete(Trigger.old);
    else WCF_Board.recipientBefore(Trigger.new, Trigger.oldMap);
}
