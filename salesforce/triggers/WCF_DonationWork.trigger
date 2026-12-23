/** Stripe told us something about a website donation: write it into the tracker (WCF_Donations). */
trigger WCF_DonationWork on WCF_Donation_Work__e (after insert) {
    WCF_Donations.handle(Trigger.new);
}
