/** A member handed in a check-in on the WCF web app: save it as an Assessment Result (WCF_CheckinProcessor). */
trigger WCF_CheckinSubmitted on WCF_Checkin_Submitted__e (after insert) {
    WCF_CheckinProcessor.handle(Trigger.new);
}
