// Made-up workouts for localhost with DEV_MOCK=1 only, in the shapes WCF_MemberWorkouts answers with. The sample
// community (forum-sample.ts) asks here for the copy that goes on a post or a message, as Salesforce does.

import { todayEt } from "./member-data";
import { SampleStop } from "./fitness-sample";
import { slugOf } from "../src/lib/lifting";
import { BUILT_MAX } from "../src/lib/member-workouts";

const JORDAN = "003SAMPLE0000001";
interface Row { id: string; member: string; title: string; plan: string }
interface LiftRow { member: string; workout: string; slot: number; exercise: string; date: string; sets: string }

let n = 0;
const make = (member: string, title: string, plan: string): Row => ({ id: `a1WSAMPLE${String(++n).padStart(6, "0")}`, member, title, plan });
const rows: Row[] = [
  make(JORDAN, "Garage Day", "Goblet squat | 3 | 10 | 1-2 min | Slow on the way down\nDumbbell bench press | 3 | 8-10 | 1-2 min | \nOne-arm dumbbell row | 3 | 10 each side | 1 min | \nPlank | 3 | 30 sec | 1 min | "),
  make(JORDAN, "Before Work", "Push-up | 3 | 12 | 1 min | On the counter if my shoulder is sore\nReverse lunge | 3 | 8 each side | 1 min | \nDead bug | 2 | 10 each side |  | "),
];
const back = (days: number): string => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const lifts: LiftRow[] = [["Goblet squat", "10x40,10x40,9x40"], ["Dumbbell bench press", "10x35,9x35,8x35"], ["One-arm dumbbell row", "10x40,10x40,10x40"]]
  .map(([exercise, sets], k) => ({ member: JORDAN, workout: rows[0]!.id, slot: k + 1, exercise: exercise!, date: back(6), sets: sets! }));

const mine = (me: string, id: unknown): Row => {
  const w = rows.find((r) => r.id === id && r.member === me);
  if (!w) throw new SampleStop(404, "not_found");
  return w;
};
const view = ({ id, title, plan }: Row) => ({ id, title, plan });

export function sampleWorkouts(path: string, me: string, b: Record<string, unknown>): Record<string, unknown> {
  if (path === "/list") return { contactId: me, workouts: rows.filter((r) => r.member === me).map(view), lifts: lifts.filter((l) => l.member === me).sort((x, y) => y.date.localeCompare(x.date)) };
  if (path === "/save") {
    const old = b.workout === null ? null : mine(me, b.workout), others = rows.filter((r) => r.member === me && r !== old), title = b.title as string;
    if (others.some((r) => slugOf(r.title) === slugOf(title))) throw new SampleStop(409, "same_name");
    if (!old && others.length >= BUILT_MAX.saved) throw new SampleStop(409, "full");
    const w = old ? Object.assign(old, { title, plan: b.plan as string }) : make(me, title, b.plan as string);
    if (!old) rows.unshift(w);
    return { contactId: me, workout: view(w) };
  }
  const w = mine(me, b.workout);
  if (path === "/remove") {
    rows.splice(rows.indexOf(w), 1);
    return { contactId: me, removed: true };
  }
  if (!w.plan.toLowerCase().includes((b.exercise as string).toLowerCase())) throw new SampleStop(400, "bad_details");
  const at = lifts.findIndex((l) => l.member === me && l.workout === w.id && l.slot === b.slot && l.exercise === b.exercise && l.date === b.date);
  if (at >= 0) lifts.splice(at, 1);
  if (b.sets !== null) lifts.push({ member: me, workout: w.id, slot: b.slot as number, exercise: b.exercise as string, date: b.date as string, sets: b.sets as string });
  return { contactId: me, saved: b.sets !== null };
}

/** The copy that goes on a post or a message: their own workout only. Null when it isn't theirs or isn't there. */
export function sampleSnapshot(me: string, id: unknown): string | null {
  const w = rows.find((r) => r.id === id && r.member === me);
  return w ? `${w.title}\n${w.plan}` : null;
}
