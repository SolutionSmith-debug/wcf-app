// Nobody opens their own participant record on the staff side. Salesforce keeps that rule for a login, but it can't know which person is
// using a shared one, so for them the app keeps it, on every call it makes to Salesforce for them (salesforce.ts).

const KEEP = 15;   // an Id is the same in its 15 and its 18 character form
const isOwn = (x: unknown, own: string): boolean => typeof x === "string" && (x.length === 15 || x.length === 18) && x.slice(0, KEEP) === own.slice(0, KEEP);

/** The address or what is sent names their own record. */
export const namesOwn = (own: string, ...parts: (string | undefined)[]): boolean => parts.some((p) => p?.includes(own.slice(0, KEEP)));

/** An answer without them: their line leaves every list. null: the answer itself is about them. */
export function withoutOwn(x: unknown, own: string): unknown {
  if (Array.isArray(x)) return x.flatMap((i) => (isOwn(i, own) || about(i, own) ? [] : [withoutOwn(i, own)]));
  if (!x || typeof x !== "object") return x;
  if (about(x, own)) return null;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, withoutOwn(v, own)]));
}
const about = (x: unknown, own: string): boolean => !!x && typeof x === "object" && !Array.isArray(x) && Object.values(x).some((v) => isOwn(v, own));
