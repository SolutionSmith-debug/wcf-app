/** Cohorts set to "Offer seats" offer their open seats; open offers close when a cohort leaves Planned (WCF_CohortSeats). */
trigger WCF_CohortSeatsCohortTrigger on Cohort__c (after insert, after update) {
    WCF_CohortSeats.afterCohortSave(Trigger.new, Trigger.isUpdate ? Trigger.oldMap : null);
}
