/** Time Entries: Function follows Activity and Program; minutes, one running timer and the 14-day lock. See WCF_TimeEntries. */
trigger WCF_TimeEntryTrigger on WCF_Time_Entry__c (before insert, before update, before delete) {
    if (Trigger.isDelete) WCF_TimeEntries.beforeDelete(Trigger.old);
    else WCF_TimeEntries.beforeSave(Trigger.new, Trigger.oldMap);
}
