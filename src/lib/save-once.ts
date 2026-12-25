// One press of a Save button is one record. When the answer to a save is lost, the page can't know whether it was saved. So the
// same content sent again carries the same random key, and the record made the first time comes back (worker/save-key.ts).

/** Long enough to try again on a bad connection; short enough that doing the same thing again later that day is a new record. */
const KEEP_MS = 10 * 60_000;
const waiting = new Map<string, { same: string; key: string; at: number }>();

/**
 * Runs a save with its key. `where` is the form, `what` everything that is sent: change a word and it is another save. Kept in
 * this page's memory only, also when the form closes and opens again, until the save is answered.
 */
export async function saveOnce<T>(where: string, what: unknown, run: (key: string) => Promise<T>): Promise<T> {
  const same = JSON.stringify(what), had = waiting.get(where);
  const mine = had && had.same === same && Date.now() - had.at < KEEP_MS ? had : { same, key: crypto.randomUUID(), at: Date.now() };
  waiting.set(where, mine);
  const done = await run(mine.key);
  if (waiting.get(where) === mine) waiting.delete(where);
  return done;
}

/** Someone signed out: nothing they typed stays in memory. */
export const forgetSaves = (): void => waiting.clear();

/** Sent as a POST only to keep what was typed out of the address: these save nothing. */
const LOOKUPS = new Set(["/api/people", "/api/tools/find", "/api/volunteers/people"]);
/** Whether a staff call that failed may have saved all the same: Salesforce's answer never came. */
export const maybeSaved = (path: string, method: string | undefined, code: string): boolean =>
  code === "salesforce_unavailable" && method === "POST" && !LOOKUPS.has(path);
