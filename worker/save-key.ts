// One press of a Save button is one record. When Salesforce saves something and the answer is lost on the way back, the person
// is told it didn't save and presses again. The page sends the same random key both times (src/lib/save-once.ts), in a header
// of its own, and Salesforce answers with the record it already made (WCF_SaveOnce). A save without a key goes on as before.

import type { Context } from "hono";

/** The key of this press, or null. It names nobody and nothing: Salesforce puts the signed-in person's own Id in front. */
export function saveKey(c: Context): string | null {
  const k = c.req.header("X-WCF-Save");
  return k && /^[A-Za-z0-9-]{16,40}$/.test(k) ? k : null;
}

const samples = new Map<string, unknown>();
/** The same for sample data (localhost only), which has no Salesforce to remember. */
export function sampleOnce<T>(whose: string, key: string | null, make: () => T): T {
  if (!key) return make();
  const id = `${whose}:${key}`;
  if (!samples.has(id)) samples.set(id, make());
  return samples.get(id) as T;
}
