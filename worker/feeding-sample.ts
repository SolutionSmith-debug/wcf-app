// Sample feeding trackers (localhost with DEV_MOCK=1 only). Every number and food is invented. It keeps to the rules of the Apex class
// WCF_DogFeeding: one plan for each start day, one log line for each day, a day held against the plan in force on it, and an answer
// from WCF that goes when the plan changes.

import { sampleFoodStatus, sampleFoodsToPick } from "./dog-foods-sample";
import { SampleDogNo } from "./dogs-sample";
import { SAMPLE_DOG, Refused, etToday } from "./handler-data";
import { isSampleSupporter } from "./member-me";
import { plusDays } from "../src/lib/dog-health";
import { BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, planSums, refOf, type Entry, type FeedingPlan } from "../src/lib/feeding";

type Raw = Record<string, unknown>;
interface Plan extends Raw { startsOn: string; details: FeedingPlan; kcal: number | null; mainG: number | null; foodKcalKg: number | null; state: string | null; askedOn: string | null; revision: number; steps: Raw[] }
interface Day extends Raw { day: string; entries: Entry[]; open: boolean }
interface Book { plans: Plan[]; days: Day[]; supplies: unknown }
const books = new Map<string, Book>();
export function resetSampleFeeding(): void { books.clear(); }

const plan = (startsOn: string, p: Partial<FeedingPlan>, more: Partial<Plan> = {}): Plan => {
  const details = { ...BLANK_PLAN, ...p }, s = planSums(details);
  return { startsOn, details, kcal: s.target, mainG: s.mainG, foodKcalKg: p.foodKcalKg ?? null, state: null, askedOn: null, revision: 1, steps: [], ...more };
};
const step = (what: string, at: string, p?: Partial<Plan>, more: Raw = {}): Raw => ({ what, at, by: null, note: null, vet: null, vetOn: null, kcal: p?.kcal ?? null, mainG: p?.mainG ?? null, ...more });
/** A handler's: a plan they asked WCF to look at, an earlier one, and most of the last month logged. */
function filled(): Book {
  const today = etToday(), at = (n: number) => `${plusDays(today, -n)}T14:05:00.000Z`;
  const of = { stage: "Adult working dog" as const, weightLb: 62, goalLb: 60, body: 6, muscle: "Normal" as const, food: "Sample Kitchen Working Dog", foodKind: "Dry" as const, complete: true, foodKcalKg: 3600, meals: 2 };
  const now = plan(plusDays(today, -41), {
    ...of, foodRef: "FOOD-00001/1", workload: "Working", factor: 1.6, times: "07:00,17:30", supplementKcal: 40, supplement: "Sample fish oil, one pump", treatOne: "Sample Kitchen Working Dog", treatOneG: 30, treatOneKcalKg: 3600, treatOneInMain: true, rewardKcal: 45,
    vet: "Weigh again in four weeks.",
  }, { askedOn: at(2), revision: 2 });
  now.steps = [step("Asked", at(2), now), step("Changed", at(3), { kcal: 1702, mainG: 449 }), step("Changes needed", at(5), { kcal: 1702, mainG: 449 }, { by: "Sample Trainer", note: "Please add the fish oil you give, and its calories." }), step("Asked", at(6), { kcal: 1702, mainG: 449 })];
  const b: Book = {
    plans: [now, plan(plusDays(today, -96), { ...of, weightLb: 64, body: 7, factor: 1.4, supplementKcal: 0, rewardKcal: 0 })],
    days: [], supplies: {
      dogs: 1, days: 30, countedOn: plusDays(today, -1),
      products: [{ ...BLANK_PRODUCT, source: "main", name: "Sample Kitchen Working Dog", unit: "lb wt", pack: 30, price: 62.5, openDays: 42, sealed: 0, left: 11, openedOn: plusDays(today, -20) }, { ...BLANK_PRODUCT, name: "Sample fish oil", unit: "mL", pack: 240, price: 18, daily: 5, openDays: 30 }],
    },
  };
  for (let i = 1; i <= 27; i++) {
    if (i === 6 || i === 13 || i === 20) continue;   // days nobody logged
    const mainG = i === 22 ? 290 : 340 + ((i * 7) % 26), one = Math.floor(mainG / 2);
    b.days.push({
      ...BLANK_DAY, day: plusDays(today, -i), mainG, extraKcal: 70 + ((i * 5) % 30), water: true, stool: i === 9 ? 5 : i % 3 ? 2 : 3, appetite: i === 9 ? "Reduced" : "Normal",
      activityMin: 40 + ((i * 11) % 50), recovery: i === 16 ? "Slow" : "Normal", ...(i % 9 === 1 ? { weightLb: 61.2 + i / 25, body: i > 9 ? 6 : 5, muscle: "Normal" } : {}), note: i === 9 ? "New training food today." : null, open: false,
      entries: i > 4 ? [] : [
        { key: `sample-${i}-a`, at: "07:05", kind: "main", name: null, grams: one, kcal: null, left: i === 3 ? 20 : null }, { key: `sample-${i}-b`, at: "12:10", kind: "extra", name: "Sample fish oil and rewards", grams: null, kcal: 70 + ((i * 5) % 30), left: null },
        { key: `sample-${i}-c`, at: "17:40", kind: "main", name: null, grams: mainG - one, kcal: null, left: null },
      ],
    });
  }
  return b;
}
/** Another handler's: looked at by WCF, and nothing logged for three weeks. */
function quiet(): Book {
  const b = filled(), today = etToday(), at = `${plusDays(today, -30)}T14:05:00.000Z`;
  Object.assign(b.plans[0], { state: "Reviewed", askedOn: null, steps: [step("Reviewed", at, b.plans[0], { by: "Sample Trainer", vet: "Sample Vet Clinic", vetOn: plusDays(today, -31) }), step("Asked", `${plusDays(today, -32)}T14:05:00.000Z`, b.plans[0])] });
  return { ...b, days: b.days.filter((d) => d.day < plusDays(today, -21)) };
}
const handlersBook = (dogId: string) => (dogId === "a0XSAMPLE0009001" ? quiet : filled);
/** The day's target and food calories, from the newest plan that had started. */
const held = (b: Book, d: Day) => {
  const p = b.plans.find((x) => x.startsOn <= d.day);
  return { ...d, targetKcal: p?.kcal ?? null, foodKcalKg: p?.foodKcalKg ?? null };
};
const copyOf = (p: Plan | undefined) => (p ? `${p.startsOn}/${p.revision}` : null);
const planId = (key: string) => `a0ZSAMPLE${String([...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9_999_999, 7)).padStart(7, "0")}`;
export function sampleBook(key: string, first: () => Book = () => ({ plans: [], days: [], supplies: null }), staff = false): Raw {
  const b = books.get(key) ?? first(), [p] = b.plans;
  books.set(key, b);
  return {
    plans: b.plans.map(({ startsOn, details, kcal, mainG }) => ({ startsOn, details, kcal, mainG })), days: b.days.map((d) => held(b, d)).sort((x, y) => y.day.localeCompare(x.day)), supplies: b.supplies, copy: copyOf(p),
    review: p ? { id: planId(key), state: p.state, askedOn: p.askedOn, steps: staff ? p.steps : p.steps.map(({ by: _b, ...x }) => x) } : null,
  };
}
const namedIn = (key: string): string[] => { const p = books.get(key)?.plans[0]?.details; return [p?.foodRef, p?.treatOneRef, p?.treatTwoRef].flatMap((r) => refOf(r ?? null)?.ref ?? []); };
/** A day's two amounts are its feedings added up. */
function sums(d: Day): Day {
  const of = (k: "main" | "extra") => { const xs = d.entries.filter((e) => e.kind === k); return xs.length ? xs.reduce((n, e) => n + (e.grams ?? e.kcal ?? 0), 0) : d.entries.length && !d.open ? 0 : null; };
  return { ...d, mainG: of("main"), extraKcal: of("extra") };
}

/** One change, as WCF_DogFeeding makes it. path: "/feeding/plan" and so on. no: how this side refuses. */
export function sampleFeedingChange(key: string, path: string, body: Raw, no: (code: string) => Error): void {
  const b = books.get(key)!, { dog: _d, copy, ...rest } = body, [newest] = b.plans, now = new Date().toISOString(), what = path.slice("/feeding/".length), day = b.days.find((d) => d.day === rest.day);
  if ((what === "ask" || what === "review" || (what === "plan" && copy !== undefined)) && copy !== copyOf(newest)) throw no(newest ? "changed" : "no_plan");
  if (what === "plan") {
    const same = b.plans.find((p) => p.startsOn === rest.startsOn), next = rest as unknown as Pick<Plan, "startsOn" | "details" | "kcal" | "mainG" | "foodKcalKg">;
    if (same && JSON.stringify(same.details) === JSON.stringify(next.details)) return;
    const hold = (same ?? newest)?.state === "On hold", was = same ?? newest;
    const p: Plan = {
      ...next, state: hold ? "On hold" : null, askedOn: null, revision: (same?.revision ?? 0) + 1,
      steps: same ? [step("Changed", now, same), ...same.steps] : hold ? was!.steps.filter((x) => x.what === "On hold").slice(0, 1) : [],
    };
    if (!same && newest) newest.askedOn = null;
    b.plans = [p, ...b.plans.filter((x) => x !== same)].sort((x, y) => y.startsOn.localeCompare(x.startsOn));
  }
  if (what === "ask" && newest && !newest.askedOn) { newest.askedOn = now; newest.steps = [step("Asked", now, newest), ...newest.steps]; }
  if (what === "review" && newest) {
    if (rest.decision === "Reviewed" && (newest.mainG === null || namedIn(key).some((r) => ["On hold", "Recalled"].includes(sampleFoodStatus(r) ?? "")))) throw no("no_amount");
    newest.state = String(rest.decision);
    newest.askedOn = null;
    newest.steps = [step(newest.state, now, newest, { by: rest.by, note: rest.note, vet: rest.vet, vetOn: rest.vetOn }), ...newest.steps];
  }
  if (what === "day") {
    const next = { entries: [], open: false, ...day, ...rest } as unknown as Day;
    b.days = [next.entries.length ? sums(next) : next, ...b.days.filter((d) => d !== day)];
  }
  if (what === "day/remove") b.days = b.days.filter((d) => d !== day);
  if (what === "entry") {
    const e = rest.entry as Entry, d: Day = day ?? { ...BLANK_DAY, day: String(rest.day), entries: [], open: true };
    if (!d.entries.length && (d.mainG !== null || d.extraKcal !== null)) throw no("whole_day");
    if (d.entries.some((x) => x.key === e.key)) return;
    const next = sums({ ...d, open: d.entries.length ? d.open : true, entries: [...d.entries, e].sort((x, y) => x.at.localeCompare(y.at)) });
    b.days = [next, ...b.days.filter((x) => x !== day)];
  }
  if (what === "entry/remove" && day) {
    const next = sums({ ...day, entries: day.entries.filter((x) => x.key !== rest.key) }), { day: _on, entries, open: _o, ...typed } = next;
    next.open = entries.length > 0 && next.open;
    b.days = [...(!entries.length && Object.values(typed).every((x) => x === null || x === undefined) ? [] : [next]), ...b.days.filter((x) => x !== day)];
  }
  if (what === "done") {
    if (!day?.entries.length) throw no("bad_request");
    b.days = [sums({ ...day, open: rest.done !== true }), ...b.days.filter((x) => x !== day)];
  }
  if (what === "supplies") {
    if (!b.plans.length) throw no("no_plan");
    b.supplies = rest.supplies;
  }
}

/** The sample handler's answer. */
export function sampleFeeding(contactId: string, path: string, body: Raw | null): Raw {
  if (isSampleSupporter(contactId)) return { contactId, handler: false, dogs: [], foods: [] };
  const key = `${contactId}:${SAMPLE_DOG.id}`;
  sampleBook(key, filled);
  if (body) {
    if (body.dog !== SAMPLE_DOG.id) throw new Refused("not_your_dog");
    sampleFeedingChange(key, path, body, (code) => new Refused(code));
  }
  return { contactId, handler: true, dogs: [{ id: SAMPLE_DOG.id, name: SAMPLE_DOG.name, ...sampleBook(key) }], foods: sampleFoodsToPick(namedIn(key)) };
}
interface SampleDog { id: string; name: string; handler: { personId: string; name: string } | null }
/** One dog for staff: WCF's own, and the handler's when a dog on the list has one. by: who is signed in. */
export function sampleStaffFeeding(dog: SampleDog, path: string, body: Raw | null, by: string): Raw {
  const wcf = `wcf:${dog.id}`, theirs = `${dog.handler?.personId}:${dog.id}`;
  sampleBook(wcf);
  if (dog.handler) sampleBook(theirs, handlersBook(dog.id));
  if (body) {
    const { handler, ...rest } = body;
    if (handler && handler !== dog.handler?.personId) throw new SampleDogNo("no_plan");
    sampleFeedingChange(handler ? theirs : wcf, path, path === "/feeding/review" ? { ...rest, by } : rest, (code) => new SampleDogNo(code));
  }
  return {
    id: dog.id, name: dog.name, mayChange: true, wcf: sampleBook(wcf, undefined, true), handlers: dog.handler ? [{ ...dog.handler, now: true, own: false, ...sampleBook(theirs, handlersBook(dog.id), true) }] : [],
    foods: sampleFoodsToPick([...namedIn(wcf), ...namedIn(theirs)]),
  };
}
/** Where each dog's plan stands, by the same made-up books its page shows. */
export function sampleFeedings(dogs: SampleDog[]): Raw {
  return {
    rows: dogs.flatMap((d): Raw[] => {
      const key = d.handler ? `${d.handler.personId}:${d.id}` : `wcf:${d.id}`;
      if (d.handler) sampleBook(key, handlersBook(d.id));
      const b = books.get(key), p = b?.plans[0], row = { dogId: d.id, dog: d.name, handlerId: d.handler?.personId, handler: d.handler?.name, own: false };
      if (!b || !p) return d.handler ? [row] : [];
      const last = (ok: (x: Day) => boolean) => b.days.filter(ok).map((x) => x.day).sort().at(-1) ?? null;
      const bad = namedIn(key).map(sampleFoodStatus).find((x) => x === "Recalled" || x === "On hold") ?? null;
      return [{ ...row, startsOn: p.startsOn, state: p.state, askedOn: p.askedOn, amount: p.mainG !== null, food: bad, loggedOn: last(() => true), weighedOn: last((x) => (x.weightLb ?? null) !== null) }];
    }),
  };
}
