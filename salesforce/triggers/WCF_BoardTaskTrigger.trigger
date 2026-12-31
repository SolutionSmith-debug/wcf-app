/** Reviews asked for and action items: written only by the app's own class, and kept. See WCF_BoardMeetings. */
trigger WCF_BoardTaskTrigger on WCF_Board_Task__c (before insert, before update, before delete) {
    WCF_BoardMeetings.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isDelete);
}
