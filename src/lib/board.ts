// Rules of the board pages that can be checked without a browser.
import type { BoardItem, Execution } from "./board-types";

/**
 * What the Secretary's "how the notice went out, or an access problem" form sends for one recipient. How the notice went out
 * is one line for the whole review, so saving one person's access problem must not wipe it: left empty, that line isn't sent
 * at all and what is recorded stays. An empty access problem is still sent, because that is how one is cleared.
 */
export function recipientBody(b: Record<string, unknown>): Record<string, unknown> {
  const { channel, ...rest } = b;
  return channel === null || channel === undefined || channel === "" ? rest : b;
}

/**
 * Where one document's signatures stand. A row belongs to the revision it was issued for (Salesforce keeps one row a seat for
 * each revision). So once a new revision is adopted, the earlier rows stay only as history: they don't count toward
 * "signed for this revision", and their seats can be issued the new revision like any other seat.
 */
export function signing<S extends { id: string }>(docId: string, executions: Execution[], seats: S[]): { rows: Execution[]; current: number; signed: number; notYet: S[] } {
  const rows = executions.filter((e) => e.docId === docId);
  const now = rows.filter((e) => !e.stale);
  return { rows, current: now.length, signed: now.filter((e) => e.signature === "Signed").length, notYet: seats.filter((s) => !now.some((e) => e.seatId === s.id)) };
}

/**
 * Whether the Secretary can still change who follows through on an item, and by when. The outcome itself is final once it is
 * formal, but people leave and dates move: until the work is marked done, these two can change on what was approved.
 */
export function followThroughOpen(i: Pick<BoardItem, "disposition" | "completedOn">): boolean {
  return (i.disposition === "Approved" || i.disposition === "Approved within committee authority") && !i.completedOn;
}

/** The boxes of the Secretary's "Record the outcome" form, by the names the app sends. */
export const OUTCOME_KEYS = ["disposition", "actionPath", "verifiedBy", "verifiedOn", "basis", "recordUrl", "meetingSummary", "effectiveAt", "revision", "recusals",
  "ownerId", "dueOn", "carryForwardOn"] as const;

/**
 * What that form starts from: everything already recorded for the item. The form sends every box, and an empty box erases what
 * was saved. Started empty, it wiped the recusals, the follow-through owner and the due date when the Secretary came back to
 * change one thing, with those still showing just above the form. The wording version starts at the current one, as before.
 */
export function outcomeStart(i: BoardItem): Record<string, unknown> {
  const saved = i as unknown as Record<string, unknown>;
  return { ...Object.fromEntries(OUTCOME_KEYS.map((k) => [k, saved[k] ?? ""])), revision: i.revision, disposition: i.disposition ?? "" };
}
