/** Board items: briefs, answers, the Secretary's closeout. See WCF_Board. */
trigger WCF_BoardItemTrigger on WCF_Board_Item__c (before insert, after insert, before update, after update, before delete) {
    if (Trigger.isDelete) WCF_Board.itemDelete(Trigger.old);
    else if (Trigger.isBefore) WCF_Board.itemBefore(Trigger.new, Trigger.oldMap);
    else WCF_Board.itemAfter(Trigger.new, Trigger.oldMap);
}
