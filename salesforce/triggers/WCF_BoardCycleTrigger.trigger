/** Board and committee review cycles: see WCF_Board. */
trigger WCF_BoardCycleTrigger on WCF_Board_Cycle__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.cycleDelete(Trigger.old);
    else WCF_Board.cycleBefore(Trigger.new, Trigger.oldMap);
}
