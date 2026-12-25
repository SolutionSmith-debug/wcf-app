// Rules of the board pages that can be checked without a browser.
import type { Execution } from "./board-types";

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
