/** Item revisions are the change log: numbered here, never edited, never deleted once issued. See WCF_Board. */
trigger WCF_BoardRevisionTrigger on WCF_Board_Revision__c (before insert, after insert, before update, before delete) {
    if (Trigger.isInsert && Trigger.isBefore) WCF_Board.revisionBefore(Trigger.new);
    else if (Trigger.isInsert) WCF_Board.revisionAfter(Trigger.new);
    else if (Trigger.isUpdate) WCF_Board.revisionLocked(Trigger.new, false);
    else WCF_Board.revisionLocked(Trigger.old, true);
}
