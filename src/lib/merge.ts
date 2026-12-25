// Plain words for merging two records of one person (src/pages/MergePage.tsx). The codes come from WCF_PersonMerge in
// Salesforce and from worker/merge.ts.

import type { CountKey, MergeState, NoContact, PickKey, Reason, Refusal, Warning, Why } from "./merge-types";

export const WHY_LABEL: Record<Why, string> = {
  same_email: "Same email", same_phone: "Same phone", same_birthday: "Same birthday", same_address: "Same address", same_name: "Same name",
};
export const PICK_LABEL: Record<PickKey, string> = {
  name: "Name", email: "Email", mobile: "Mobile phone", home: "Home phone", work: "Work phone", birthdate: "Birthday", address: "Mailing address",
};
export const COUNT_LABEL: Record<CountKey, string> = {
  classes: "Classes", checkins: "Check-ins", applications: "Service dog applications", dogs: "Dog matches", hours: "Volunteer sign-ins", events: "Event sign-ups",
  activity: "Notes, emails and calls", files: "Files", gifts: "Gifts and payments",
};
export const NO_CONTACT_LABEL: Record<NoContact, string> = {
  HasOptedOutOfEmail: "No email", DoNotCall: "No calls", npsp__Do_Not_Contact__c: "Do not contact", npsp__Deceased__c: "Deceased",
};
export const STATE_LABEL: Record<MergeState, string> = {
  new: "Not asked yet", waiting: "Waiting for approval", approved: "Approved", board: "With the board", expired: "Approval ran out", declined: "Not approved",
  withdrawn: "Withdrawn", merged: "Merged", undone: "Undone",
};

/** Why a pair can't be merged as it stands. */
export const REFUSAL_TEXT: Record<Refusal, string> = {
  same_record: "This is the same record twice.",
  own_record: "One of these is your own record. Someone else has to do this.",
  already_asked: "There is already an open request about one of these records. Finish or withdraw that one first.",
  no_match: "These two records don't share an email, phone, birthday, address or name, so the app won't merge them. If they are the same person, add the matching email or phone to one of them in Salesforce first.",
  name_only: "These two only share a name, and one of them came from the October 2026 import. Many people share a name, so the app won't merge them until something else matches too.",
  two_staff: "Each of these records belongs to a different staff member's sign-in, so they can't be one person.",
  keep_other: "The other record has to be the one that stays.",
  both_in_use: "Both records hold things that can't be moved, so the app can't merge them. Leave both as they are and note it on the person's follow-up.",
  both_accounts: "Both records have an account or invitation in this app, so the app can't merge them. Find out which one the person uses, and tell whoever looks after the app.",
};
export const REASON_TEXT: Record<Reason, string> = {
  app_records: "it holds their course work or a form they started in the app",
  further_along: "it is further along in the program",
  app_account: "their app account or invitation belongs to it",
};
export const WARNING_TEXT: Record<Warning, string> = {
  two_intakes: "Both records have an intake check-in. Both stay on file, with their own dates.",
  same_class: "Both records are in the same class. The person will be listed twice until one enrollment is removed.",
  open_checkins: "The other record has check-ins still to come. They move over, so look at the schedule afterward.",
  volunteer_interest: "The other record says they're interested in volunteering. That isn't copied, because it would open a new follow-up. Add it by hand if it's still true.",
  no_contact: "One of the records says not to contact them in some way. The record that stays will say so too.",
  research_no: "One of the records says no to research. The record that stays will say no too.",
  notes_full: "Some notes on the other record are too long to add. They stay in the saved copy.",
  household: "The other record shares a household with someone else. That person stays in it.",
};

/**
 * What the merge page says when one of the two records changed after the merge was asked for. Only a request that is still
 * waiting can be withdrawn, by whoever asked. One that was approved, or sent to the board, can't be, and no new request can
 * be made about these records while it is open: so the words say when asking again becomes possible, not to withdraw it.
 */
export function changedText(state: MergeState, lastsTo: string | null): string {
  const what = "Something changed on one of the two records since this was asked, so it can't be merged as approved.";
  if (state === "approved") return `${what} It was already approved, so it can't be withdrawn. Once the approval runs out${lastsTo ? ` (it lasts to ${lastsTo})` : ""}, look at the records again and ask again.`;
  if (state === "board") return `${what} It is with the board, so it can't be withdrawn. Once the board's action is recorded and any approval has run out, look at the records again and ask again.`;
  return `${what} Withdraw this request in Approvals, look at the records again and ask again.`;
}

/** What each refusal by the merge rules means (mergeText in refusals.ts). */
export const MERGE_ERRORS: Record<string, string> = {
  ...REFUSAL_TEXT,
  not_yours: "Only the person who asked, or the person who decides merges, can do this.",
  changed_since: "Something changed on one of the two records since this was asked, so nothing was merged. Look at them again and ask again.",
  not_approved: "This hasn't been approved yet, so nothing was merged.",
  expired: "The approval ran out before the merge was done. Ask again.",
  already_done: "This merge was already done. Refresh the page to see it.",
  not_merged: "There is no merge to undo here. Refresh the page.",
  kept_is_gone: "The record that stayed isn't in Salesforce any more, so this can't be undone here. Tell a Salesforce admin: the saved copy is still there.",
  too_many_records: "One of these records has too much attached to it to merge here. A Salesforce admin has to do it.",
  merge_failed: "Salesforce refused the merge, so nothing changed. Tell a Salesforce admin.",
  undo_failed: "Salesforce couldn't bring the other record back, so nothing changed. Tell a Salesforce admin: the saved copy is still there.",
  reason_required: "Say why in at least 10 characters.",
  busy: "Someone else is saving one of these records right now. Wait a moment and try again.",
  own_record: REFUSAL_TEXT.own_record,
  salesforce_unavailable: "Salesforce didn't answer in time, and it may still be working on it. Wait a minute, then refresh this page to see where it stands before you try again.",
};
