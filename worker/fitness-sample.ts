// A made-up Fitness page for local development with DEV_MOCK=1 (localhost only). Both sides work from the same lists, so
// what a sample staff member shows is what the sample member sees. The workouts, challenges and recipes are invented here:
// they are not WCF's. Murph and the services' tests are the app's own cards (service-workouts.ts). The lifting programs and exercise pages are the app's own starting set (lifting-starter.ts).

import { todayEt } from "./member-data";
import { STARTER_EXERCISES, STARTER_PROGRAMS } from "./lifting-starter";
import { SERVICE_WORKOUTS } from "./service-workouts";
import { NO_WORDS, SHARE_TERMS, type FitnessWords } from "../src/lib/fitness";
import { readPlan } from "../src/lib/lifting";

export class SampleStop extends Error {
  constructor(readonly status: 400 | 404 | 409, readonly code: string) {
    super(code);
  }
}

const DAY = 86_400_000, JORDAN = "003SAMPLE0000001";
const day = (back: number): string => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - back * DAY).toISOString().slice(0, 10);
const ACTIVITIES = ["Walking", "Running", "Rucking", "Biking", "Swimming", "Strength", "Stretching or yoga", "Sports", "Seated or adaptive", "With my dog", "Other"];

interface Item extends FitnessWords { id: string; shown: boolean; shownOn: string | null; shownBy: string | null; edits: number }
interface Entry { id: string; member: string; date: string; activity: string; minutes: number; effort: string | null; note: string | null; workout: string | null }

let n = 0;
const make = (i: Partial<FitnessWords> & Pick<FitnessWords, "kind" | "title" | "about">, shown = true): Item =>
  ({ ...NO_WORDS, ...i, id: `a1FSAMPLE${String(++n).padStart(6, "0")}`, shown, shownOn: shown ? new Date(Date.now() - 9 * DAY).toISOString() : null, shownBy: shown ? "Sample Coordinator" : null, edits: 0 });

const items: Item[] = [
  make({
    kind: "Workout", title: "Warrior Twenty", about: "Twenty minutes, no equipment, any room in the house.", activity: "Strength", minutes: 20, level: "Medium",
    steps: ["Warm up: march in place for 3 minutes.", "10 squats to a chair, 10 push-ups against a wall or the floor, 20 marching steps.", "Rest for 1 minute.", "Do that 4 times.", "Cool down: walk slowly and breathe for 3 minutes."],
  }),
  make({
    kind: "Workout", title: "Ruck and Reset", about: "A steady walk with a light pack. Go alone or bring someone.", activity: "Rucking", minutes: 45, level: "Medium", needs: ["A backpack", "10 to 20 pounds to start", "Water"],
    steps: ["Walk 5 minutes without hurrying.", "Walk 35 minutes at a pace where you can still talk.", "Slow down for the last 5 minutes.", "Take the pack off and stretch your back and calves."],
  }),
  make({
    kind: "Workout", title: "Strong From the Chair", about: "Upper body and breathing, all of it seated.", activity: "Seated or adaptive", minutes: 15, level: "Easy", needs: ["A sturdy chair or your wheelchair", "Light weights or two water bottles"],
    steps: ["Roll your shoulders 10 times each way.", "Press the weights overhead 10 times.", "Pull your elbows back 10 times.", "Rest, then repeat twice.", "Finish with 10 slow breaths."],
  }),
  make({ kind: "Challenge", title: "Twelve Days of Moving", about: "Move on 12 days before the challenge ends. A short walk counts.", goalType: "Days", goal: 12, starts: day(12), ends: day(-15) }),
  make({ kind: "Challenge", title: "Ruck 300", about: "Three hundred minutes under a pack, spread out however you like.", activity: "Rucking", goalType: "Minutes", goal: 300, starts: day(-9), ends: day(-39) }),
  make({ kind: "Challenge", title: "Fall Ten", about: "Ten workouts to finish the season.", goalType: "Workouts", goal: 10, starts: day(34), ends: day(4) }),
  make({
    kind: "Recipe", title: "Turkey and Black Bean Chili", about: "One pot, and it freezes well.", minutes: 40, serves: 6, needs: ["1 pound ground turkey", "1 onion, chopped", "2 cans black beans, rinsed", "1 can diced tomatoes", "2 cups broth", "2 tablespoons chili powder"],
    steps: ["Brown the turkey with the onion in a big pot.", "Stir in the chili powder for 1 minute.", "Add everything else.", "Simmer for 25 minutes, then taste and add salt."],
  }),
  make({
    kind: "Recipe", title: "Overnight Oats", about: "Make it at night, eat it on the way out the door.", minutes: 5, serves: 1, needs: ["Half a cup of rolled oats", "Half a cup of milk", "A quarter cup of plain yogurt", "A handful of berries"],
    steps: ["Stir the oats, milk and yogurt together in a jar.", "Put it in the fridge overnight.", "Add the berries in the morning."],
  }),
  make({ kind: "Workout", title: "Hill Repeats", about: "Short climbs with an easy walk back down.", activity: "Running", minutes: 30, level: "Hard", steps: ["Warm up for 8 minutes.", "Go uphill for 1 minute, walk back down. Do that 8 times.", "Cool down for 6 minutes."] }, false),
  ...SERVICE_WORKOUTS.map((w) => make(w)),
  ...STARTER_PROGRAMS.map((p) => make(p)), ...STARTER_EXERCISES.map((x) => make(x)),
];
const [TWENTY, RUCK] = items, TWELVE = items[3], FALL = items[5];

const entries: Entry[] = [];
const add = (member: string, back: number, activity: string, minutes: number, effort: string | null = null, note: string | null = null, workout: string | null = null): Entry => {
  const e = { id: `a1LSAMPLE${String(entries.length + 1).padStart(6, "0")}`, member, date: day(back), activity, minutes, effort, note, workout };
  entries.push(e);
  return e;
};
([[0, "With my dog", 25, "Easy", "Cold morning. Glad I went."], [2, "Strength", 20, "Medium", null, TWENTY.id], [3, "Walking", 30, "Easy"], [5, "Rucking", 45, "Hard", "Fifteen pounds this time.", RUCK.id], [8, "Walking", 35], [9, "Strength", 20, "Medium", null, TWENTY.id],
  [11, "Biking", 40, "Medium"], [15, "Walking", 30], [17, "Strength", 25], [19, "Running", 20, "Hard"], [22, "Walking", 45], [24, "Rucking", 50], [29, "Walking", 30], [31, "Swimming", 30], [36, "Walking", 25], [38, "Strength", 20], [43, "Walking", 40], [50, "Biking", 35],
] as [number, string, number, string?, string?, string?][]).forEach(([b, a, m, e, t, w]) => add(JORDAN, b, a, m, e ?? null, t ?? null, w ?? null));

interface LiftRow { member: string; program: string; past: boolean; week: number; day: number; slot: number; exercise: string; date: string; sets: string }
/** The sample member is in week 2 of the first program: week 1 done, and part of day 1 of week 2. */
const lifts: LiftRow[] = (() => {
  const p = items.find((i) => i.kind === "Program")!, weeks = readPlan(p.plan!).weeks, load = [65, 45, 20, 15, 0, 10];
  return [[1, 1, 9], [1, 2, 7], [1, 3, 4], [2, 1, 1]].flatMap(([week, d, back]) => weeks[week! - 1]!.days[d! - 1]!.rows.slice(0, week === 2 ? 2 : 9).map((r, k) => {
    const lb = (load[k] ?? 0) + (week === 2 ? 5 : 0), reps = Number(/\d+/.exec(r.reps)?.[0] ?? 8);
    return { member: JORDAN, program: p.id, past: false, week: week!, day: d!, slot: k + 1, exercise: r.exercise, date: day(back!), sets: Array.from({ length: r.sets }, (_, n) => `${n === r.sets - 1 && k % 2 ? Math.max(1, reps - 1) : reps}x${load[k] ? lb : ""}`).join(",") };
  }));
})();

const joined = new Map<string, Set<string>>([[JORDAN, new Set([TWELVE.id, FALL.id])]]);
/** WCF workouts and programs on someone's own list, and on which weekdays. The sample member has a program and a workout. */
const plans = new Map<string, Map<string, string>>([[JORDAN, new Map([[items.find((i) => i.kind === "Program")!.id, "135"], [TWENTY.id, "26"]])]]);
const shares = new Map<string, string>();   // who shares, and since when

const words = (i: Item) => ({ id: i.id, ...Object.fromEntries((["kind", "title", "about", "activity", "minutes", "level", "needs", "steps", "serves", "goalType", "goal", "starts", "ends", "plan", "watch", "swap", "video", "also"] as const).map((k) => [k, i[k]])) });
const live = (i: Item) => i.shown && (i.kind !== "Challenge" || i.ends! >= day(14));
const LIFTING = ["Program", "Exercise"];
const row = (e: Entry) => ({ ...e, workout: items.find((i) => i.id === e.workout)?.title ?? null });
const sharing = (m: string) => ({ shares: shares.has(m), since: shares.get(m) ?? null, version: shares.has(m) ? SHARE_TERMS.version : null });

export function sampleMemberFitness(path: string, me: string, b: Record<string, unknown>): Record<string, unknown> {
  const plan = plans.get(me) ?? new Map<string, string>(), mine = joined.get(me) ?? new Set<string>(), item = (id: unknown, ...kinds: string[]) => {
    const i = items.find((x) => x.id === id && kinds.includes(x.kind) && live(x));
    if (!i) throw new SampleStop(404, "not_found");
    return i;
  };
  if (path === "/mine") {
    return {
      contactId: me, activities: ACTIVITIES, ...sharing(me), items: items.filter((i) => live(i) && !LIFTING.includes(i.kind)).map((i) => ({ ...words(i), joined: mine.has(i.id), days: plan.get(i.id) ?? null })),
      log: entries.filter((e) => e.member === me && e.date >= day(91)).sort((x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id)).map(row),
    };
  }
  if (path === "/programs") {
    return { contactId: me, items: items.filter((i) => live(i) && LIFTING.includes(i.kind)).map((i) => ({ ...words(i), days: plan.get(i.id) ?? null })), lifts: lifts.filter((l) => l.member === me).sort((x, y) => y.date.localeCompare(x.date)) };
  }
  if (path === "/lift") {
    const p = item(b.program, "Program"), same = (l: LiftRow) => l.member === me && l.program === p.id && !l.past && l.week === b.week && l.day === b.day && l.slot === b.slot && l.exercise === b.exercise;
    if (!p.plan!.includes(b.exercise as string)) throw new SampleStop(400, "bad_details");
    const at = lifts.findIndex(same);
    if (at >= 0) lifts.splice(at, 1);
    if (b.sets !== null) lifts.push({ member: me, program: p.id, past: false, week: b.week as number, day: b.day as number, slot: b.slot as number, exercise: b.exercise as string, date: b.date as string, sets: b.sets as string });
    return { contactId: me, saved: b.sets !== null };
  }
  if (path === "/lift/restart") {
    const p = item(b.program, "Program");
    for (const l of lifts) if (l.member === me && l.program === p.id) l.past = true;
    return { contactId: me, restarted: true };
  }
  if (path === "/log") {
    if (!ACTIVITIES.includes(b.activity as string)) throw new SampleStop(400, "bad_details");
    if (entries.filter((e) => e.member === me && e.date === b.date).length >= 5) throw new SampleStop(409, "day_full");
    const w = b.workout === null ? null : item(b.workout, "Workout", "Program").id;
    const e = add(me, 0, b.activity as string, b.minutes as number, b.effort as string | null, b.note as string | null, w);
    e.date = b.date as string;
    return { contactId: me, entry: row(e) };
  }
  if (path === "/log/remove") {
    const e = entries.find((x) => x.id === b.entry && x.member === me);
    if (!e) throw new SampleStop(404, "not_found");
    e.member = "";   // kept in the list so ids stay unique
    return { contactId: me, removed: true };
  }
  if (path === "/challenge") {
    const i = item(b.challenge, "Challenge");
    if (b.join && !mine.has(i.id) && i.ends! < day(0)) throw new SampleStop(409, "over");
    if (b.join) mine.add(i.id);
    else mine.delete(i.id);
    joined.set(me, mine);
    return { contactId: me, joined: b.join };
  }
  if (path === "/plan") {
    const i = item(b.item, "Workout", "Program");
    if (typeof b.days === "string") plan.set(i.id, b.days);
    else plan.delete(i.id);
    plans.set(me, plan);
    return { contactId: me, days: b.days };
  }
  if (b.on) shares.set(me, shares.get(me) ?? day(0));
  else shares.delete(me);
  return { contactId: me, ...sharing(me) };
}

// ── staff ────────────────────────────────────────────────────────────────────

const used = (i: Item) => [...plans.values()].some((p) => p.has(i.id)) || [...joined.values()].some((s) => s.has(i.id)) || entries.some((e) => e.workout === i.id) || lifts.some((l) => l.program === i.id);
const version = (i: Item) => `sample${i.id.slice(9)}v${i.edits}`;
const view = (i: Item) => ({ ...words(i), version: version(i), shown: i.shown, shownOn: i.shownOn, shownBy: i.shownBy, used: used(i) });
export const sampleStaffItems = () => ({ activities: ACTIVITIES, items: items.map(view) });

export function sampleStaffChange(path: string, d: Record<string, unknown>, by: string): Record<string, unknown> {
  const { id, version: seen, ...w } = d;
  if (path === "/save" && id === null) {
    if (items.length >= 380) throw new SampleStop(409, "full");
    items.unshift(make(w as unknown as FitnessWords, false));
    return view(items[0]);
  }
  const i = items.find((x) => x.id === id);
  if (!i) throw new SampleStop(404, "not_found");
  if (version(i) !== seen) throw new SampleStop(409, "changed");
  if (path === "/save") {
    if (i.kind === "Challenge" && used(i) && (["goalType", "goal", "activity", "starts", "ends"] as const).some((k) => i[k] !== w[k])) throw new SampleStop(409, "joined");
    Object.assign(i, w);
  } else if (path === "/remove") {
    if (used(i)) throw new SampleStop(409, "joined");
    items.splice(items.indexOf(i), 1);
    return { removed: true };
  } else {
    if (path === "/show" && i.kind === "Challenge" && i.ends! < day(0)) throw new SampleStop(409, "over");
    i.shown = path === "/show";
    if (i.shown) Object.assign(i, { shownOn: new Date().toISOString(), shownBy: by });
  }
  i.edits += 1;
  return view(i);
}

/** Made-up people who share, and the sample member as soon as they turn it on. A steady one, one gone quiet, one doing much less, one who just started. */
export function sampleShared(): Record<string, unknown> {
  const every = (from: number, to: number, step: number, minutes: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => ({ date: day(from + k * step), minutes: minutes + (k % 3) * 5 }));
  const people = [
    { id: "003SAMPLE0000002", name: "Dana Whitfield", since: day(80), days: every(1, 60, 2, 25) },
    { id: "003SAMPLE0000003", name: "Marcus Bell", since: day(70), days: every(19, 60, 3, 35) },
    { id: "003SAMPLE0000004", name: "Alicia Moreno", since: day(75), days: [{ date: day(2), minutes: 10 }, ...every(14, 60, 2, 40)] },
    { id: "003SAMPLE0000005", name: "Tom Okafor", since: day(6), days: [{ date: day(4), minutes: 30 }] },
  ];
  const since = shares.get(JORDAN);
  if (since) people.push({ id: JORDAN, name: "Jordan Reyes", since, days: entries.filter((e) => e.member === JORDAN && e.date >= since).map(({ date, minutes }) => ({ date, minutes })) });
  return { today: day(0), people };
}
