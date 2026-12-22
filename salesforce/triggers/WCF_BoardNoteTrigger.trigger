/** Director notes: never votes; a "Pull from consent" note moves the item at once. See WCF_Board. */
trigger WCF_BoardNoteTrigger on WCF_Board_Note__c (before insert, after insert, before update, before delete) {
    if (Trigger.isDelete) WCF_Board.keepUnlessDraft(Trigger.old);
    else if (Trigger.isBefore) WCF_Board.noteBefore(Trigger.new, Trigger.oldMap);
    else WCF_Board.noteAfter(Trigger.new);
}
