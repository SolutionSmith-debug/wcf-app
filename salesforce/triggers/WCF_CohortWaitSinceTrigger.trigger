/** People waiting for a cohort get the date their wait started (their Baseline intake), for the seat-offer queue. */
trigger WCF_CohortWaitSinceTrigger on Contact (before insert, before update) {
    WCF_CohortSeats.stampWaitSince(Trigger.new, Trigger.isUpdate ? Trigger.oldMap : null);
}
