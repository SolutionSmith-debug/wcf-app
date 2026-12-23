/**
 * Keeps WCF_Outreach__c.Track__c in step with Reason__c (WCF_AppTracks). The restriction rule "WCF Track: own
 * follow-ups only" compares it with the track on the staff member's user record.
 */
trigger WCF_OutreachTrackTrigger on WCF_Outreach__c (before insert, before update) {
    WCF_AppTracks.stamp(Trigger.new);
}
