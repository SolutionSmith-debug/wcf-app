/** The Secretary's verified roster. See WCF_Board. */
trigger WCF_BoardSeatTrigger on WCF_Board_Seat__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else WCF_Board.seatBefore(Trigger.new, Trigger.oldMap);
}
