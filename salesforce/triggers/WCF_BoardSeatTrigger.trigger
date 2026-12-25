/** The Secretary's verified roster. See WCF_Board. */
trigger WCF_BoardSeatTrigger on WCF_Board_Seat__c (before insert, before update, after update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else if (Trigger.isBefore) WCF_Board.seatBefore(Trigger.new, Trigger.oldMap);
    else WCF_Board.seatAfter(Trigger.new, Trigger.oldMap);
}
