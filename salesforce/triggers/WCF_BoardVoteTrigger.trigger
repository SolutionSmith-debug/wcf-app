/** Each board member's vote or signature: written only by the app's own class, and kept. See WCF_BoardMeetings. */
trigger WCF_BoardVoteTrigger on WCF_Board_Vote__c (before insert, before update, before delete) {
    WCF_BoardMeetings.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isDelete);
}
