// Made-up battle buddies for local development with DEV_MOCK=1 (localhost only), for both sides. Every name is invented.
// Pairing people lasts while the dev server runs.

import { sampleDay } from "./member-events";
import { SalesforceError } from "./salesforce";
import { SAMPLE_GRADUATE, mockMemberClassmates } from "./mock";
import { mondayOf } from "../src/lib/buddies";

const refuse = (code: string) => new SalesforceError("upstream", "salesforce 409", null, { error: code });
interface Person { id: string; name: string; team: string | null; own: boolean; group: string | null }
interface SampleClass { id: string; name: string; first: number; people: Person[]; groups: Map<string, { since: string; talked: string[] }> }
let made = 0;
const people = (from: number, rows: [string, string | null][]): Person[] => rows.map(([name, team], i) => ({ id: `a0XSAMPLE${String(from + i).padStart(7, "0")}`, name, team, own: false, group: null }));
const classes: SampleClass[] = [
  { id: "a0YSAMPLE000007", name: "Cohort 7 (sample, starts tonight)", first: 0, groups: new Map(), people: people(4701, [["Ana Brooks", null], ["Bryce Colter", null], ["Dana Whitfield", null], ["Eli Navarro", null], ["Farrah Quinn", null], ["Gus Halvorsen", null], ["Ivy Tran", null], ["Marcus Bell", null], ["Nora Pike", null]]) },
  { id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", first: -30, groups: new Map(), people: people(4501, [["Jordan Reyes", "Bravo"], ["Alex Porter", "Bravo"], ["Casey Nolan", "Alpha"], ["Drew Hale", "Alpha"], ["Jamie Lund", "Charlie"]]) },
  { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", first: 25, groups: new Map(), people: people(4401, [["Morgan Tate", null]]) },
  { id: "a0YSAMPLE000006", name: "Cohort 6 (sample)", first: 95, groups: new Map(), people: [] },
];
const weekAgo = (n: number): string => mondayOf(sampleDay(-7 * n));
function put(c: SampleClass, them: Person[], daysAgo: number, talked: string[]): void {
  const day = sampleDay(-daysAgo).replaceAll("-", ""), id = `${c.id}AAA-${day}-${String(++made).padStart(12, "0")}`;
  c.groups.set(id, { since: sampleDay(-daysAgo), talked });
  for (const p of them) p.group = id;
}
{
  const c = classes[1];
  put(c, c.people.slice(0, 2), 30, [weekAgo(4), weekAgo(3), weekAgo(1), weekAgo(0)]);
  put(c, c.people.slice(2, 4), 30, [weekAgo(3)]);
}
const find = (id: string): SampleClass => { const c = classes.find((x) => x.id === id); if (!c) throw new SalesforceError("not_found", "no such sample"); return c; };

export function sampleBuddies(id: string) {
  const c = find(id);
  return {
    asOf: new Date().toISOString(), week: weekAgo(0), cohort: { id: c.id, name: c.name, finished: false, starts: sampleDay(c.first) },
    people: c.people, groups: [...c.groups].map(([g, v]) => ({ id: g, ...v })),
  };
}
export function samplePair(id: string, groups: string[][]) {
  const c = find(id), all = groups.map((g) => g.map((x) => c.people.find((p) => p.id === x)));
  if (all.flat().some((p) => !p || p.group)) throw refuse("changed");
  for (const g of all) put(c, g as Person[], 0, []);
  return sampleBuddies(id);
}
export function sampleSplit(id: string, group: string) {
  const c = find(id);
  if (!c.groups.delete(group)) throw refuse("changed");
  for (const p of c.people) if (p.group === group) p.group = null;
  return sampleBuddies(id);
}

// ── the member's own ─────────────────────────────────────────────────────────

/** What the sample member did this week. Their buddy is the first of their made-up classmates, who shows a number. */
const mine = new Map<string, { talked: boolean; phone: string | null }>();
export function sampleMemberBuddies(path: string, contactId: string, body?: Record<string, unknown>): Record<string, unknown> {
  const mate = (mockMemberClassmates(contactId).classmates as Record<string, unknown>[])[0];
  if (!mate || contactId === SAMPLE_GRADUATE) {
    if (body) throw refuse("changed");
    return { contactId, buddy: null };
  }
  const me = mine.get(contactId) ?? { talked: false, phone: null };
  if (path === "/talked") me.talked = true;
  if (path === "/undo") me.talked = false;
  if (path === "/phone") me.phone = typeof body?.phone === "string" ? body.phone : null;
  mine.set(contactId, me);
  return { contactId, buddy: { people: [{ ...mate, phone: "3525550100" }], week: weekAgo(0), talked: me.talked, byMe: me.talked, due: true, lesson: 3, phone: me.phone } };
}
