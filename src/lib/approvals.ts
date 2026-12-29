// Rules of the Approvals page that can be checked without a browser.
import type { ApprovalQueue, ApprovalRequest } from "./approvals-types";

/**
 * The requests waiting for this person's decision, not the ones they already said yes to, the one that has waited longest first, as the page says.
 */
export function waitingForMe(requests: ApprovalRequest[]): ApprovalRequest[] {
  return requests.filter((r) => r.canDecide && r.needsYes).sort((a, b) => (a.requestedOn ?? "").localeCompare(b.requestedOn ?? ""));
}

/** Every request, the newest first: Salesforce sends what still waits first. */
export const newestFirst = (requests: ApprovalRequest[]): ApprovalRequest[] => [...requests].sort((a, b) => (b.requestedOn ?? "").localeCompare(a.requestedOn ?? ""));

/**
 * What to say when the list was cut short, or null. What still waits is sent first, so the list of what waits for this person
 * is only short when nothing but waiting requests fit.
 */
export function cutShort(q: ApprovalQueue, show: "waiting" | "mine" | "all"): string | null {
  if (!q.missing || (show === "waiting" && q.requests.some((r) => r.status !== "Waiting" && r.status !== "Awaiting board"))) return null;
  const one = q.missing === 1;
  return show === "waiting" ? `${q.missing} more ${one ? "request" : "requests"} didn't fit here. Decide some of these to see the rest.`
    : `${q.missing} older ${one ? "request isn't" : "requests aren't"} in this list.`;
}
