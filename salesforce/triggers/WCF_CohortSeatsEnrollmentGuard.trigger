/** Closed cohorts take no enrollments; "Offer seats" cohorts only through an accepted seat offer (WCF_CohortSeats). */
trigger WCF_CohortSeatsEnrollmentGuard on Program_Enrollment__c (before insert) {
    WCF_CohortSeats.guardEnrollments(Trigger.new);
}
