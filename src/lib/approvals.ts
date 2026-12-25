// Rules of the Approvals page that can be checked without a browser.
import type { ApprovalRequest } from "./approvals-types";

/**
 * The requests waiting for this person's decision, the one that has waited longest first: the page says "Oldest first", and
 * Salesforce sends the newest request first.
 */
export function waitingForMe(requests: ApprovalRequest[]): ApprovalRequest[] {
  return requests.filter((r) => r.canDecide).sort((a, b) => (a.requestedOn ?? "").localeCompare(b.requestedOn ?? ""));
}
