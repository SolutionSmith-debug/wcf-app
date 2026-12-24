/** Seat offers (WCF_CohortSeats): defaults and checks on new offers, acceptance checks, enroll on accept, refill on decline. */
trigger WCF_SeatOfferTrigger on WCF_Seat_Offer__c (before insert, before update, after update) {
    if (Trigger.isBefore && Trigger.isInsert) WCF_CohortSeats.beforeInsert(Trigger.new);
    else if (Trigger.isBefore && Trigger.isUpdate) WCF_CohortSeats.beforeUpdate(Trigger.new, Trigger.oldMap);
    else if (Trigger.isAfter && Trigger.isUpdate) WCF_CohortSeats.afterUpdate(Trigger.new, Trigger.oldMap);
}
