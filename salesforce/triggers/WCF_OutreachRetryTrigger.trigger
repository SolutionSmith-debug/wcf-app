/**
 * Someone recorded as Unable to Reach joins the "Couldn't reach them" group, and leaves it when the status changes to
 * anything else (WCF_OutreachRetry). Here, so it is the same from the app, the one-tap page in emails and Salesforce itself.
 */
trigger WCF_OutreachRetryTrigger on WCF_Outreach__c (before update) {
    WCF_OutreachRetry.stamp(Trigger.new, Trigger.oldMap);
}
