// Sample feeding trackers (localhost with DEV_MOCK=1 only). Every number and food is invented. It keeps to the rules of the Apex class
// WCF_DogFeeding: one plan for each start day, one log line for each day, and a day held against the plan in force on it.

import { SampleDogNo } from "./dogs-sample";
import { SAMPLE_DOG, Refused, etToday } from "./handler-data";
import { isSampleSupporter } from "./member-me";
import { plusDays } from "../src/lib/dog-health";
import { BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, planSums, type FeedingPlan } from "../src/lib/feeding";

type Raw = Record<string, unknown>;
interface Book { plans: (Raw & { startsOn: string })[]; days: (Raw & { day: string })[]; supplies: unknown }
const books = new Map<string, Book>();
export function resetSampleFeeding(): void { books.clear(); }

const plan = (startsOn: string, p: Partial<FeedingPlan>) => {
  const s = planSums({ ...BLANK_PLAN, ...p }), { startsOn: _s, ...details } = { ...BLANK_PLAN, ...p };
  return { startsOn, details, kcal: s.target, mainG: s.mainG, foodKcalKg: p.foodKcalKg ?? null };
};
/** A handler's: a plan, an earlier one, and most of the last month logged. */
function filled(): Book {
  const today = etToday(), of = { stage: "Adult working dog" as const, weightLb: 62, goalLb: 60, body: 6, muscle: "Normal" as const, food: "Sample Kitchen Working Dog", foodKcalKg: 3600, meals: 2 };
  const b: Book = {
    plans: [
      plan(plusDays(today, -41), { ...of, factor: 1.6, supplementKcal: 40, supplement: "Sample fish oil, one pump", treatOneG: 30, treatOneKcalKg: 3600, treatOneInMain: true, rewardKcal: 45, vet: "Weigh again in four weeks." }),
      plan(plusDays(today, -96), { ...of, weightLb: 64, body: 7, factor: 1.4, supplementKcal: 0, rewardKcal: 0 }),
    ],
    days: [], supplies: { dogs: 1, days: 30, products: [{ ...BLANK_PRODUCT, source: "main", name: "Sample Kitchen Working Dog", unit: "lb wt", pack: 30, price: 62.5 }, { ...BLANK_PRODUCT, name: "Sample fish oil", unit: "mL", pack: 240, price: 18, daily: 5 }] },
  };
  for (let i = 1; i <= 27; i++) {
    if (i === 6 || i === 13 || i === 20) continue;   // days nobody logged
    b.days.push({
      ...BLANK_DAY, day: plusDays(today, -i), mainG: i === 22 ? 290 : 340 + ((i * 7) % 26), extraKcal: 70 + ((i * 5) % 30), water: true, stool: i === 9 ? 5 : i % 3 ? 2 : 3, appetite: i === 9 ? "Reduced" : "Normal",
      activityMin: 40 + ((i * 11) % 50), recovery: i === 16 ? "Slow" : "Normal", ...(i % 9 === 1 ? { weightLb: 61.2 + i / 25, body: i > 9 ? 6 : 5, muscle: "Normal" } : {}), note: i === 9 ? "New training food today." : null,
    });
  }
  return b;
}
/** The day's target and food calories, from the newest plan that had started. */
const held = (b: Book, d: Raw & { day: string }) => {
  const p = b.plans.find((x) => x.startsOn <= d.day);
  return { ...d, targetKcal: p?.kcal ?? null, foodKcalKg: p?.foodKcalKg ?? null };
};
export function sampleBook(key: string, first: () => Book = () => ({ plans: [], days: [], supplies: null })): Raw {
  const b = books.get(key) ?? first();
  books.set(key, b);
  return { plans: b.plans, days: b.days.map((d) => held(b, d)).sort((x, y) => y.day.localeCompare(x.day)), supplies: b.supplies };
}
/** One change, as WCF_DogFeeding makes it. path: "/feeding/plan" and so on. */
export function sampleFeedingChange(key: string, path: string, body: Raw): void {
  const b = books.get(key)!, { dog: _d, ...rest } = body;
  if (path === "/feeding/plan") b.plans = [rest as Book["plans"][number], ...b.plans.filter((p) => p.startsOn !== rest.startsOn)].sort((x, y) => y.startsOn.localeCompare(x.startsOn));
  if (path === "/feeding/day") b.days = [rest as Book["days"][number], ...b.days.filter((d) => d.day !== rest.day)];
  if (path === "/feeding/day/remove") b.days = b.days.filter((d) => d.day !== rest.day);
  if (path === "/feeding/supplies") {
    if (!b.plans.length) throw new Refused("no_plan");
    b.supplies = rest.supplies;
  }
}

/** The sample handler's answer. */
export function sampleFeeding(contactId: string, path: string, body: Raw | null): Raw {
  if (isSampleSupporter(contactId)) return { contactId, handler: false, dogs: [] };
  const key = `${contactId}:${SAMPLE_DOG.id}`;
  sampleBook(key, filled);
  if (body) {
    if (body.dog !== SAMPLE_DOG.id) throw new Refused("not_your_dog");
    sampleFeedingChange(key, path, body);
  }
  return { contactId, handler: true, dogs: [{ id: SAMPLE_DOG.id, name: SAMPLE_DOG.name, ...sampleBook(key) }] };
}
/** One dog for staff: WCF's own, and the handler's when a dog on the list has one. */
export function sampleStaffFeeding(dog: { id: string; name: string; handler: { personId: string; name: string } | null }, path: string, body: Raw | null): Raw {
  const wcf = `wcf:${dog.id}`, own = `${dog.handler?.personId}:${dog.id}`;
  sampleBook(wcf);
  if (path === "/feeding/supplies" && !books.get(wcf)!.plans.length) throw new SampleDogNo("no_plan");
  if (body) sampleFeedingChange(wcf, path, body);
  return { id: dog.id, name: dog.name, mayChange: true, wcf: sampleBook(wcf), handlers: dog.handler ? [{ ...dog.handler, now: true, ...sampleBook(own, filled) }] : [] };
}
