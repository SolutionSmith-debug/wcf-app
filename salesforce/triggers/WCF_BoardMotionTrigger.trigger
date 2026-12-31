/** Motions and written consents: written only by the app's own class, and kept. See WCF_BoardMeetings. */
trigger WCF_BoardMotionTrigger on WCF_Board_Motion__c (before insert, before update, before delete) {
    WCF_BoardMeetings.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isDelete);
}
