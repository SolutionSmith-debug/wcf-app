/** Who is at a board meeting: written only by the app's own class, and kept. See WCF_BoardMeetings. */
trigger WCF_BoardAttendanceTrigger on WCF_Board_Attendance__c (before insert, before update, before delete) {
    WCF_BoardMeetings.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isDelete);
}
