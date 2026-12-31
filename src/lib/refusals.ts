// Plain words for the rules Salesforce enforces on approvals and board review. The Worker passes the rule's code
// through ("review_closed"); the approvals and board pages show refusalText(e).

import { ApiError, errorText } from "./api";
import { MERGE_ERRORS } from "./merge";

export const REFUSALS: Record<string, string> = {
  // approvals
  own_request: "You asked for this, and only an admin can approve their own request. Someone else has to decide it.",
  not_approver: "You can't decide this kind of request. The table on this page says who can.",
  not_yours: "Only the person who asked can withdraw or mark this request.",
  note_required: "Say why in the note. The person who asked will see it.",
  second_same_person: "The second approver has to be someone other than the approver and the alternate.",
  over_limit: "This is over the amount staff can approve. Send it to the board instead.",
  already_approved: "This part is already approved.",
  same_person: "The second approval has to come from a different person.",
  bad_change: "This request can't take that change now. Someone may have decided it since you opened the page: refresh to see.",
  own_record: "One of these two records is your own, so someone else has to decide this.",
  awaiting_board: "This request is waiting for the board. It moves once the board's action is recorded.",
  evidence_required: "Say where the record of what was done is kept.",
  expired: "This approval ran out before the action was done. Ask again.",
  type_not_open: "Leadership hasn't turned this kind of request on yet.",
  approver_not_named: "Nobody is named to approve this kind of request yet.",
  alternate_not_named: "You're the named approver, and nobody is named as your alternate yet.",
  no_other_admin: "Nobody in the app is an admin yet, so nobody can approve this.",
  second_not_named: "This needs a second approver, and none is named yet.",
  second_is_requester: "You're the named second approver, so someone else has to be named for this one.",
  not_approved: "This hasn't been approved, so it can't be marked done.",
  cannot_change: "What was asked can't be changed once it's sent. Withdraw it and ask again.",
  missing_fields: "Fill in every required field.",
  bad_amount: "Give an amount above zero, in dollars and cents.",
  bad_count: "Give a whole number for how many people or records it touches.",
  merge_page: "The app carries this merge out itself. Open the merge to finish it.",
  bad_type: "Pick what kind of request this is.",
  // board review
  no_board_role: "You don't hold a board role in Salesforce. The Secretary, Chair or staff contact can see this area.",
  secretary_only: "Only the Secretary can do this.",
  chair_only: "Only the Chair can do this.",
  responder_only: "Only the staff contact for this review can do this.",
  owner_only: "Only the person this follow-through belongs to, or the Secretary, can mark it.",
  review_closed: "This review is closed, so notes can't be added.",
  not_open_yet: "This review hasn't opened yet.",
  issued_locked: "The review has been issued, so its wording is frozen. Add a revision to change an item.",
  closed_locked: "This review is closed and can't be changed.",
  cycle_not_draft: "Only a draft review can be issued.",
  cycle_not_closed: "Record outcomes after the review closes.",
  not_issued: "Only an issued review can be reissued.",
  no_items: "Add at least one item first.",
  no_recipients: "Pick at least one person on the roster to send it to.",
  items_not_ready: "Every item needs its wording (a first revision) before the review is issued.",
  release_check_incomplete: "Finish every release check first.",
  chair_sign_off_needed: "The Chair needs to sign off on the packet as it stands now.",
  dates_missing: "Set all four dates first.",
  dates_not_confirmed: "The Secretary needs to confirm the dates first.",
  dates_out_of_order: "The dates must run in order: opens, questions due, answers due, closes.",
  closes_in_past: "Pick a closing time in the future.",
  close_only_later: "A review can only be closed later, not earlier.",
  notice_required: "Record how the notice went out first.",
  packet_missing: "The packet hasn't been made yet.",
  packet_mismatch: "The packet didn't match what was sent. Try again.",
  packet_out_of_date: "The items changed since this packet was made. Reissue it.",
  packet_changed: "The stored packet doesn't match its fingerprint. Don't use it, and tell the Secretary.",
  not_on_roster: "That person isn't on the verified roster.",
  seat_not_verified: "That seat hasn't been verified on the roster yet.",
  seat_required: "Pick the director this is for.",
  access_check_required: "Run the access check first.",
  access_not_board_only: "That Salesforce user can see more than the board area. Fix their access, then check again.",
  bad_note_type: "Pick a note type.",
  pull_is_final: "An item pulled from consent stays pulled.",
  not_consent: "Only a proposed consent item can be pulled.",
  notes_are_kept: "Notes are kept. They can be marked, not deleted.",
  revisions_are_kept: "Earlier wording is kept. Add a new revision instead.",
  records_are_kept: "Records are kept and can't be deleted here.",
  what_changed_required: "Say what changed from the last wording.",
  wording_required: "Give the wording.",
  topic_required: "Give the item a topic.",
  committee_name_required: "Name the committee.",
  committee_authority_required: "Say where the committee's authority comes from (charter or board resolution).",
  not_a_board_disposition: "That outcome is for committees only.",
  not_a_committee_disposition: "A committee can't record that outcome. It can only recommend to the board, or act within its own authority.",
  lane_cannot_decide: "Information and discussion items can't record an approval.",
  action_path_required: "Say how the action was taken: a formal meeting or a verified written action.",
  verification_required: "Say who verified it, when, and the basis, with a link to the formal record.",
  meeting_summary_required: "Add the meeting summary for an action taken at a meeting.",
  effective_time_required: "Give the date and time the action takes effect.",
  not_current_revision: "The outcome must name the item's current wording.",
  owner_and_due_required: "An approved item needs an owner and a due date.",
  carry_forward_required: "A deferred item needs a carry-forward date.",
  decision_is_final: "This outcome is already recorded and is final.",
  bad_reopen: "Pick a time after the review closes for when this item reopens.",
  nothing_to_verify: "There's nothing to verify yet.",
  not_adopted: "This document hasn't been adopted yet, so it can't be issued for signatures.",
  adoption_not_verified: "Link the formal action that adopted this document first.",
  adoption_dates_required: "Give the adopted and effective dates.",
  not_signed_by_seats: "This document isn't signed by seats.",
  signed_date_required: "Give the date it was signed.",
  pledge_minimum: "The event fundraising pledge is below the minimum in the Board Member Agreement.",
  already_exists: "That already exists.",
  packet_id_used: "Another review already has that packet ID. Use the next number.",
  bad_packet_id: "Use the packet ID pattern YYYY-Q#-XX## (for example 2027-Q1-BR01).",
  bad_code: "Use a code like D01, S01 or P-1.",
  bad_email: "That email address doesn't look right.",
  bad_time: "Pick a date and time.",
  bad_url: "Give a full link starting with https://.",
  bad_number: "That number is out of range.",
  bad_id: "That record wasn't found.",
  bad_status: "Pick a status.",
  bad_check: "Pick a release check.",
  bad_docs: "The standard register couldn't be added.",
  bad_seats: "Pick between 1 and 60 seats.",
  name_required: "Give a name.",
};

const HERE: Record<string, string> = {
  forbidden: "Your role doesn't include this. The Secretary or an admin can check your permission sets in Salesforce.",
  bad_date: "Pick a real date.",
  bad_request: "Something in that form wasn't accepted. Check it and try again.",
};

/** A refusal from the approvals or board area in plain words; anything else as errorText says it. */
export function refusalText(e: unknown): string {
  if (e instanceof ApiError) {
    const t = REFUSALS[e.code] ?? HERE[e.code];
    if (t) return t;
  }
  return errorText(e);
}

/** The same for merging two records of one person, where some codes mean something narrower. */
export function mergeText(e: unknown): string {
  return e instanceof ApiError && Object.hasOwn(MERGE_ERRORS, e.code) ? MERGE_ERRORS[e.code] : refusalText(e);
}
