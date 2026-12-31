// A made-up leaderboard for local development with DEV_MOCK=1 (localhost only). Both sides work from the same list, so what a
// sample staff member approves is what the sample member sees. Everyone and every number here is invented.

import { SampleStop } from "./fitness-sample";
import { todayEt } from "./member-data";
import { beats, eventOf } from "../src/lib/leaderboard";

const JORDAN = "003SAMPLE0000001";
const day = (back: number): string => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
const PEOPLE: Record<string, [string, string]> = {
  [JORDAN]: ["Jordan", "R"], "003SAMPLE0000002": ["Dana", "W"], "003SAMPLE0000003": ["Marcus", "B"], "003SAMPLE0000004": ["Alicia", "M"], "003SAMPLE0000005": ["Tom", "O"],
  "003SAMPLE0000006": ["Priya", "S"], "003SAMPLE0000007": ["Eli", "C"],
};
interface Row { id: string; member: string; event: string; list: string; mark: number; date: string; state: "Waiting" | "Posted" | "Sent back"; reason: string | null; key: string | null; type: string | null; show: boolean; sentOn: string }

let n = 100;
const make = (who: number, event: string, list: string, mark: number, back: number, state: Row["state"] = "Posted", reason: string | null = null): Row => ({
  id: `a1RSAMPLE${String(++n).padStart(6, "0")}`, member: `003SAMPLE000000${who}`, event, list, mark, date: day(back), state, reason, key: null, show: false,
  type: eventOf(event)!.proof === "video" ? "video/mp4" : "image/jpeg", sentOn: `${day(Math.max(0, back - 1))}T15:00:00Z`,
});
const rows: Row[] = [
  make(3, "deadlift", "Men", 455, 3, "Waiting"), make(2, "run1", "Women", 452, 2, "Waiting"),
  make(3, "squat", "Men", 385, 20), make(5, "squat", "Men", 315, 31), make(7, "squat", "Men", 315, 12), make(1, "squat", "Men", 275, 9),
  make(2, "squat", "Women", 205, 14), make(4, "squat", "Women", 185, 40), make(3, "bench", "Men", 285, 22), make(5, "bench", "Men", 225, 30), make(6, "bench", "Women", 115, 18),
  make(3, "clean", "Men", 245, 17), make(5, "clean", "Men", 205, 24), make(4, "clean", "Women", 125, 13), make(3, "cleanjerk", "Men", 225, 17), make(2, "snatch", "Women", 95, 21),
  make(5, "deadlift", "Men", 405, 28), make(4, "deadlift", "Women", 265, 16), make(7, "run880", "Men", 158, 25), make(5, "run1", "Men", 401, 15), make(7, "run1", "Men", 388, 6), make(4, "run1", "Women", 471, 35),
  make(7, "run3", "Men", 1322, 11), make(2, "run3", "Women", 1504, 19), make(5, "murph", "Men", 2890, 44), make(6, "murph", "Women", 3315, 41), make(3, "murphvest", "Men", 3154, 44), make(3, "usmcpft", "Men", 271, 26), make(4, "aft", "Women", 438, 33),
  make(4, "run3", "Women", 1650, 8, "Sent back", "unclear"),
];

/** Whether everyone may play its video. The made-up results have none: only one sent on this computer does. */
const plays = (r: Row) => r.show && r.key !== null && r.type !== "image/jpeg";
const view = ({ id, event, list, mark, date }: Row) => ({ id, event, list, mark, date });
const named = (r: Row) => ({ first: PEOPLE[r.member]![0], initial: PEOPLE[r.member]![1] });

export const sampleBoard = (me: string): Record<string, unknown> => ({
  contactId: me, open: true, rows: rows.filter((r) => r.state === "Posted").map((r) => ({ ...named(r), event: r.event, list: r.list, mark: r.mark, date: r.date, me: r.member === me, photo: null, member: r.member, video: plays(r) ? r.id : null })),
  mine: rows.filter((r) => r.member === me).reverse().sort((a, b) => b.sentOn.localeCompare(a.sentOn)).map((r) => ({ ...view(r), state: r.state, reason: r.reason, shows: plays(r) })),
});
interface Sent { event: string; list: string; mark: number; date: string; show?: boolean }
export function sampleRoom(me: string, s: Sent): Record<string, unknown> {
  for (const r of rows) {
    if (r.member !== me || r.event !== s.event) continue;
    if (r.state === "Waiting") throw new SampleStop(409, "waiting");
    if (r.state === "Posted" && r.list === s.list && !beats(eventOf(s.event)!, s.mark, r.mark)) throw new SampleStop(409, "not_better");
  }
  return { contactId: me, room: true };
}
export function sampleSend(me: string, s: Sent, key: string, type: string): Record<string, unknown> {
  sampleRoom(me, s);
  const back = rows.findIndex((r) => r.member === me && r.event === s.event && r.state === "Sent back");
  if (back >= 0) rows.splice(back, 1);
  rows.push({ id: `a1RSAMPLE${String(++n).padStart(6, "0")}`, member: me, event: s.event, list: s.list, mark: s.mark, date: s.date, state: "Waiting", reason: null, key, type, show: s.show === true, sentOn: `${new Date().toISOString().slice(0, 19)}Z` });
  return { contactId: me, sent: true };
}
export function sampleRemove(me: string, id: string): Record<string, unknown> {
  const i = rows.findIndex((r) => r.id === id && r.member === me);
  if (i < 0) throw new SampleStop(404, "not_found");
  return { contactId: me, removed: true, key: rows.splice(i, 1)[0]!.key };
}

export function sampleVideo(me: string, id: string): Record<string, unknown> {
  const r = rows.find((x) => x.id === id && x.state === "Posted" && plays(x));
  if (!r) throw new SampleStop(404, "not_found");
  return { contactId: me, key: r.key, type: r.type };
}
export function sampleHide(me: string, id: string): Record<string, unknown> {
  const r = rows.find((x) => x.id === id && x.member === me);
  if (!r) throw new SampleStop(404, "not_found");
  const key = r.state === "Waiting" ? null : r.key;
  Object.assign(r, { show: false, key: key ? null : r.key });
  return { contactId: me, hidden: true, key };
}

export function sampleStaffList(): Record<string, unknown> {
  const of = (state: Row["state"]) => rows.filter((r) => r.state === state).map((r) => ({ ...view(r), ...named(r), member: r.member, type: r.type, shows: plays(r), sentOn: r.sentOn }));
  return { waiting: of("Waiting").sort((a, b) => a.sentOn.localeCompare(b.sentOn)), posted: of("Posted").sort((a, b) => b.date.localeCompare(a.date)), own: 0 };
}
const waiting = (id: string): Row => {
  const r = rows.find((x) => x.id === id);
  if (!r) throw new SampleStop(404, "not_found");
  if (r.state !== "Waiting") throw new SampleStop(409, "changed");
  return r;
};
/** A drawn stopwatch for the made-up results, the real file for one sent on this computer. */
export function sampleProof(id: string): Record<string, unknown> {
  const r = rows.find((x) => x.id === id && x.state === "Posted" && plays(x)) ?? waiting(id);
  if (r.key) return { key: r.key, type: r.type };
  if (r.type !== "image/jpeg") throw new SampleStop(404, "not_found");
  return { sample: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360"><rect width="480" height="360" fill="#0D0D0D"/><text x="240" y="150" fill="#fff" font-family="Arial" font-size="72" font-weight="700" text-anchor="middle">7:32</text><text x="240" y="220" fill="#fff" font-family="Arial" font-size="32" text-anchor="middle">1.00 mile</text><text x="240" y="310" fill="#D6D7D8" font-family="Arial" font-size="20" text-anchor="middle">Made-up sample</text></svg>') };
}
export function sampleDecide(act: string, id: string, reason: string | null): Record<string, unknown> {
  const r = act === "down" ? rows.find((x) => x.id === id && x.state === "Posted") : waiting(id);
  if (!r) throw new SampleStop(409, "changed");
  const old: (string | null)[] = [], keep = act === "approve" && plays(r);
  if (act === "approve") for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.member === r.member && rows[i]!.event === r.event && rows[i]!.state === "Posted") old.push(rows.splice(i, 1)[0]!.key);
  const key = keep ? null : r.key;
  Object.assign(r, { state: act === "approve" ? "Posted" : "Sent back", reason: act === "down" ? "off" : reason, show: keep, key: keep ? r.key : null });
  return { done: true, key, old };
}
