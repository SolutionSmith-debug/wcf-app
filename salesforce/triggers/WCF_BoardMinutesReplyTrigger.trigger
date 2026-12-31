/** What board members said about the minutes: written only by the app's own class, and kept. See WCF_BoardMeetings. */
trigger WCF_BoardMinutesReplyTrigger on WCF_Board_Minutes_Reply__c (before insert, before update, before delete) {
    WCF_BoardMeetings.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isDelete);
}
