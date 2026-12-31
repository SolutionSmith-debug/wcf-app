// The feeding tracker, for a dog handler (/api/member/dog-feeding) and for staff (/api/dogs/:id/feeding, in dogs.ts). Data from the
// Apex classes WCF_MemberDogHealth and WCF_AppDogs, which share WCF_DogFeeding:
//   GET  /             each of their dogs: the plan, what WCF said about it, earlier plans, the daily log, what is bought, and the
//                      foods to pick from (dog-foods.ts)
//   GET  /record/<dog>/<file>            the plan and the log of the last 7, 30 or 90 days as a PDF, for a vet visit (feeding-pdf.ts)
//   POST /plan         {dog, copy, plan} the same start day puts that plan right; a new day adds one
//   POST /ask          {dog, copy}       a handler asks WCF to look at the plan
//   POST /day          {dog, day}        one day of the log, whole each time
//   POST /day/remove   {dog, day}        that day, taken off for good
//   POST /entry        {dog, day, entry} one feeding more on that day; the same key again is the same feeding
//   POST /entry/remove {dog, day, key}
//   POST /done         {dog, day, done}  that's everything they ate that day, or it isn't
//   POST /supplies     {dog, supplies}   the whole list each time
// Staff also POST /review {handler, copy, decision, ...}: what WCF says about a handler's plan. copy is which copy of the plan the
// page showed, so nobody saves over, or approves, a plan that changed since.
//
// A tracker is one dog's, as one keeper filled it in. A handler gets their own only; staff also read each handler's, without what
// the handler pays; a handler gets what staff said about a plan, never who. The two amounts a day is held against are worked out here (src/lib/feeding.ts), never taken from the page.
// The rules of handler.ts hold, as in dog-health.ts. The activity log gets the step and the record: never a food, a number or a
// note. Nothing is told to anyone from what is typed here, and no AI agent tool reads it.

import { Hono } from "hono";
import { useMock } from "./data";
import { DOG_HEALTH_BASE } from "./dog-health";
import { sampleFeeding } from "./feeding-sample";
import { foodsIn } from "./dog-foods";
import { aDay, idOf, lenient, list, moment, numbers, obj, pick, strict, three, words, yesNo, type Rule } from "./feeding-fields";
import { feedingPdf } from "./feeding-pdf";
import { jsonObject, requireAppWrite } from "./guard";
import { Refused, etToday, makeRef, openDogRef, own } from "./handler-data";
import { oneLine } from "./labs-in";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, serviceFetch } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { isDay } from "../src/lib/handler";
import { plusDays } from "../src/lib/dog-health";
import { MAIN_KINDS } from "../src/lib/dog-foods";
import {
  APPETITES, BLANK_DAY, BLANK_ENTRY, BLANK_PLAN, BLANK_PRODUCT, DAY_LIMITS, DOGS_MAX, ENTRIES_MAX, ENTRY_LIMITS, FEEDING_CHANGES, FEEDING_RULES, FOOD_MAX, LOG_BACK_DAYS, MEALS_MAX, MUSCLES, NOTE_MAX, PLAN_LIMITS, PRODUCTS_MAX,
  PRODUCT_LIMITS, RECOVERIES, REVIEWS, REVIEW_MAX, SOURCES, STAGES, SUPPLEMENT_MAX, UNITS, VET_MAX, WORKLOADS, answerProblems, isFeedingNo, isTime, planSums, recordFile, recordSpan, refOf, timesOf,
  type Entry, type FeedingBook, type FeedingChange, type FeedingDay, type FeedingPlan, type FeedingRow, type MemberFeeding, type PlanAnswer, type PlanReview, type Product, type Review, type StaffFeeding, type StaffFeedings, type Step,
  type Supplies,
} from "../src/lib/feeding";

/** Made by the page for each feeding. */
const KEY = /^[A-Za-z0-9-]{8,40}$/;
const aRef: Rule = (x) => (typeof x === "string" && refOf(x) ? x : undefined);
/** "07:00,17:30": each once, soonest first. */
const mealTimes: Rule = (x) => {
  const t = typeof x === "string" ? x.split(",") : [];
  return t.length > 0 && t.length <= MEALS_MAX && t.every(isTime) && t.every((v, i) => i === 0 || t[i - 1] < v) ? x : undefined;
};
const PLAN: Record<string, Rule> = {
  ...numbers(PLAN_LIMITS), startsOn: aDay, vetOn: aDay, stage: pick(STAGES), muscle: pick(MUSCLES), workload: pick(WORKLOADS), food: words(FOOD_MAX), supplement: words(SUPPLEMENT_MAX), vet: words(VET_MAX),
  treatOneInMain: yesNo, treatTwoInMain: yesNo, foodRef: aRef, treatOneRef: aRef, treatTwoRef: aRef, treatOne: words(FOOD_MAX), treatTwo: words(FOOD_MAX), foodKind: pick(MAIN_KINDS), complete: yesNo, times: mealTimes,
};
const DAY: Record<string, Rule> = { ...numbers(DAY_LIMITS), water: yesNo, appetite: pick(APPETITES), recovery: pick(RECOVERIES), muscle: pick(MUSCLES), note: words(NOTE_MAX) };
const PRODUCT: Record<string, Rule> = { ...numbers(PRODUCT_LIMITS), source: pick(SOURCES), unit: pick(UNITS), name: words(FOOD_MAX), openedOn: aDay };

const recent = (d: unknown, today: string): d is string => isDay(d) && d <= today && d >= plusDays(today, -LOG_BACK_DAYS);
/** A plan needs the day it starts and the dog's weight; the rest can wait. */
export function planFrom(x: unknown, today: string): (FeedingPlan & { startsOn: string }) | null {
  const p = strict(x, PLAN, BLANK_PLAN);
  // A food from the library comes with its calories, and as many meal times as meals.
  const whole = p && [[p.foodRef, p.foodKcalKg], [p.treatOneRef, p.treatOneKcalKg], [p.treatTwoRef, p.treatTwoKcalKg]].every(([ref, kcal]) => ref === null || kcal !== null) && (p.times === null || timesOf(p).length === p.meals);
  return p && whole && p.weightLb !== null && recent(p.startsOn, today) && (p.vetOn === null || p.vetOn <= today) ? { ...p, startsOn: p.startsOn } : null;
}
export function dayFrom(x: unknown, today: string): Omit<FeedingDay, "targetKcal" | "foodKcalKg" | "entries" | "open"> | null {
  const { day, ...rest } = obj(x), d = strict(rest, DAY, BLANK_DAY);
  if (!d || !recent(day, today) || Object.keys(DAY).every((k) => d[k as keyof typeof d] === null)) return null;
  const { targetKcal: _t, foodKcalKg: _f, ...typed } = d;
  return { day, ...typed };
}
const ENTRY: Record<string, Rule> = { ...numbers(ENTRY_LIMITS), key: (x) => (typeof x === "string" && KEY.test(x) ? x : undefined), at: (x) => (isTime(x) ? x : undefined), kind: pick(["main", "extra"]), name: words(FOOD_MAX) };
/** Main food has its grams, anything else its calories: never both, and never neither. */
export function entryFrom(x: unknown): Entry | null {
  const e = strict(x, ENTRY, BLANK_ENTRY);
  return e && e.key && e.at && e.kind && (e.kind === "main" ? e.grams !== null && e.kcal === null : e.kcal !== null && e.grams === null && e.left === null) ? e : null;
}
const whole = (x: unknown, max: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= max;
export function suppliesFrom(x: unknown, today: string): Supplies | null {
  const { dogs, days, countedOn = null, products, ...more } = obj(x);
  if (Object.keys(more).length || !whole(dogs, DOGS_MAX) || !whole(days, REVIEW_MAX) || !(countedOn === null || recent(countedOn, today)) || !Array.isArray(products) || products.length > PRODUCTS_MAX) return null;
  const rows = products.map((p) => strict(p, PRODUCT, BLANK_PRODUCT));
  // What is at home needs the day it was counted, and a package can't be opened after that.
  const home = (p: Product) => p.sealed !== null || p.left !== null || p.openedOn !== null;
  return rows.every((p): p is Product => p !== null && p.source !== null && p.unit !== null && (!home(p) || (countedOn !== null && (p.openedOn === null || p.openedOn <= countedOn)))) ? { dogs, days, countedOn, products: rows } : null;
}

// ── Salesforce's answer ──────────────────────────────────────────────────────

const amount = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? three(x) : null);
function suppliesIn(x: unknown): Supplies | null {
  const o = obj(x);
  return Array.isArray(o.products) ? { dogs: whole(o.dogs, DOGS_MAX) ? o.dogs : 1, days: whole(o.days, REVIEW_MAX) ? o.days : 30, countedOn: isDay(o.countedOn) ? o.countedOn : null, products: list(o.products, PRODUCTS_MAX).map((p) => lenient(p, PRODUCT, BLANK_PRODUCT)) } : null;
}
const COPY = /^\d{4}-\d{2}-\d{2}\/\d{1,6}$/;
const REVIEW_STATES = pick(REVIEWS), DID = pick([...REVIEWS, "Asked", "Changed"]), NOTE = words(NOTE_MAX);
/** staff: with who at WCF did it. */
function reviewIn(x: unknown, staff: boolean): PlanReview {
  const o = obj(x);
  return {
    state: (REVIEW_STATES(o.state) as Review | undefined) ?? null, askedOn: moment(o.askedOn),
    steps: list(o.steps, 40).flatMap((s): Step[] => {
      const what = DID(s.what) as Step["what"] | undefined, at = moment(s.at);
      return what && at ? [{ what, at, by: staff ? oneLine(s.by, 120) : null, note: (NOTE(s.note) as string | undefined) ?? null, vet: oneLine(s.vet, VET_MAX), vetOn: isDay(s.vetOn) ? s.vetOn : null, kcal: amount(s.kcal), mainG: amount(s.mainG) }] : [];
    }),
  };
}
export function shapeBook(raw: unknown, staff = false): FeedingBook {
  const o = obj(raw), plans = list(o.plans, 24).flatMap((p) => (isDay(p.startsOn) ? [{ raw: p, on: p.startsOn, plan: { ...lenient(p.details, PLAN, BLANK_PLAN), startsOn: p.startsOn } }] : []));
  return {
    plan: plans[0]?.plan ?? null, copy: typeof o.copy === "string" && COPY.test(o.copy) ? o.copy : null, review: reviewIn(o.review, staff),
    earlier: plans.slice(1).map((p) => ({ startsOn: p.on, food: p.plan.food, kcal: amount(p.raw.kcal), mainG: amount(p.raw.mainG) })),
    days: list(o.days, 130).flatMap((d) => (isDay(d.day) ? [{
      day: d.day, ...lenient(d, DAY, BLANK_DAY), targetKcal: amount(d.targetKcal), foodKcalKg: amount(d.foodKcalKg),
      // A day's sum can pass what one box may hold.
      ...(list(d.entries, ENTRIES_MAX).length && { mainG: amount(d.mainG), extraKcal: amount(d.extraKcal) }), entries: list(d.entries, ENTRIES_MAX).flatMap((e) => entryFrom(lenient(e, ENTRY, BLANK_ENTRY)) ?? []), open: d.open === true,
    }] : [])),
    supplies: suppliesIn(o.supplies),
  };
}
export function shapeStaffFeeding(raw: unknown): StaffFeeding {
  const o = obj(raw), id = idOf(o.id);
  if (!id) throw new SalesforceError("upstream", "no dog in the answer");
  return {
    id, name: oneLine(o.name, 80) ?? "Dog", mayChange: o.mayChange === true, wcf: shapeBook(o.wcf, true), foods: foodsIn(o.foods),
    handlers: list(o.handlers, 20).flatMap((h) => {
      const personId = idOf(h.personId), { supplies: _s, ...book } = shapeBook(h, true);
      return personId ? [{ personId, name: oneLine(h.name, 120) ?? "Handler", now: h.now === true, own: h.own === true, ...book }] : [];
    }),
  };
}
/** Where each dog's plan stands, for staff. */
export function shapeFeedings(raw: unknown): StaffFeedings {
  return {
    rows: list(obj(raw).rows, 1200).flatMap((r): FeedingRow[] => {
      const dogId = idOf(r.dogId), day = (x: unknown) => (isDay(x) ? x : null);
      return dogId ? [{
        dogId, dog: oneLine(r.dog, 80) ?? "Dog", handlerId: idOf(r.handlerId), handler: oneLine(r.handler, 120), own: r.own === true, startsOn: day(r.startsOn), state: (REVIEW_STATES(r.state) as Review | undefined) ?? null,
        askedOn: moment(r.askedOn), amount: r.amount === true, food: r.food === "Recalled" || r.food === "On hold" ? r.food : null, loggedOn: day(r.loggedOn), weighedOn: day(r.weighedOn),
      }] : [];
    }),
  };
}

// ── one change, for both sides ───────────────────────────────────────────────

/** undefined: a page from before plans had copies. */
const isCopy = (x: unknown): x is string | null => x === null || (typeof x === "string" && COPY.test(x));
/** The change's own part of the request, checked, as Salesforce takes it. null = refuse it. */
export function feedingChange(what: FeedingChange, b: Record<string, unknown>, today: string): Record<string, unknown> | null {
  if (what === "plan") {
    const p = planFrom(b.plan, today);
    if (!p || (b.copy !== undefined && !isCopy(b.copy))) return null;
    const { startsOn, ...details } = p, s = planSums(p), two = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    return { ...(b.copy !== undefined && { copy: b.copy }), startsOn, details: { ...details, rules: FEEDING_RULES }, kcal: two(s.target), mainG: two(s.mainG), foodKcalKg: p.foodKcalKg };
  }
  if (what === "ask") return typeof b.copy === "string" && isCopy(b.copy) ? { copy: b.copy } : null;
  if (what === "day") return dayFrom(b.day, today);
  if (what === "supplies") {
    const supplies = suppliesFrom(b.supplies, today);
    return supplies && { supplies };
  }
  if (!recent(b.day, today)) return null;
  if (what === "entry") {
    const entry = entryFrom(b.entry);
    return entry && { day: b.day, entry };
  }
  if (what === "entry/remove") return typeof b.key === "string" && KEY.test(b.key) ? { day: b.day, key: b.key } : null;
  if (what === "done") return typeof b.done === "boolean" ? { day: b.day, done: b.done } : null;
  return { day: b.day };
}
/** The fields besides the dog that each change takes. */
export const CHANGE_FIELDS: Record<FeedingChange, readonly string[]> = {
  plan: ["copy", "plan"], ask: ["copy"], day: ["day"], "day/remove": ["day"], entry: ["day", "entry"], "entry/remove": ["day", "key"], done: ["day", "done"], supplies: ["supplies"],
};
export const REVIEW_FIELDS = ["handler", "copy", "decision", "note", "vet", "vetOn", "label"];
/** What staff say about a plan. handler: whose plan it is; null = WCF's own. */
export function reviewFrom(b: Record<string, unknown>, today: string, okId: (x: string) => boolean): (PlanAnswer & { handler: string | null; copy: string }) | null {
  const { handler, copy, ...rest } = b, decision = REVIEW_STATES(rest.decision) as Review | undefined, text = (x: unknown, max: number) => (x === null || x === undefined ? null : (words(max)(x) as string | null | undefined));
  const note = text(rest.note, NOTE_MAX), vet = text(rest.vet, VET_MAX), vetOn = rest.vetOn ?? null;
  if (!decision || !(handler === null || (typeof handler === "string" && okId(handler))) || typeof copy !== "string" || !isCopy(copy) || note === undefined || vet === undefined || !(vetOn === null || isDay(vetOn)) || typeof rest.label !== "boolean") return null;
  const a: PlanAnswer = decision === "Reviewed" ? { decision, note, vet, vetOn, label: rest.label } : { decision, note, vet: null, vetOn: null, label: false };
  return Object.keys(answerProblems(a, today)).length ? null : { ...a, handler, copy };
}
export const changeName = (what: string): string => `feeding_${what.replace("/", "_")}`;

// ── a handler's own ──────────────────────────────────────────────────────────

async function ask(c: MC, path: string, body?: Record<string, unknown>): Promise<MemberFeeding> {
  const contactId = c.get("member").contactId;
  let raw: Record<string, unknown>;
  if (useMock(c.env, c.req.url)) raw = sampleFeeding(contactId, path, body ?? null);
  else {
    const res = await serviceFetch(c.env, path, body ? { base: DOG_HEALTH_BASE, body: { ...body, contact: contactId } } : { base: DOG_HEALTH_BASE, query: { contact: contactId } });
    if (res.status === 400) {
      const why = obj(await res.json().catch(() => null)).error;
      throw new Refused(typeof why === "string" ? why.slice(0, 40) : "rejected");
    }
    if (!res.ok) throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : "upstream", `member feeding ${res.status}`);
    raw = own(await res.json(), contactId);
  }
  const dogs: MemberFeeding["dogs"] = [];
  for (const d of raw.handler === true ? list(raw.dogs, 20) : []) {
    const id = idOf(d.id);
    if (id) dogs.push({ ref: await makeRef(c.env, { p: "dog", c: contactId, i: id }), name: oneLine(d.name, 80) ?? "Your dog", ...shapeBook(d) });
  }
  return { dogs, foods: dogs.length ? foodsIn(raw.foods) : [] };
}

export const dogFeeding = new Hono<{ Bindings: Env; Variables: MemberVars }>();
dogFeeding.use("*", requireMember, noInput);
const LIMIT: Limit = { free: 80, capS: 600 };

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: isFeedingNo(e.code) || ["not_handler", "not_your_dog", "bad_request"].includes(e.code) ? e.code : "rejected" }, 400);
  if (e instanceof SalesforceError && e.code === "not_found") return c.json({ error: "not_found" }, 404);
  console.error(`dog_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  return c.json({ error: "salesforce_unavailable" }, 502);
}

dogFeeding.get("/", async (c) => {
  try {
    return c.json(await ask(c, "/feeding"));
  } catch (e) {
    return trouble(c, "feeding_read", e);
  }
});

/** The plan and the log of the days they pick, as a PDF made now and kept nowhere. It never has what they pay. */
dogFeeding.get("/record/:dog/:file", async (c) => {
  const m = c.get("member"), dog = await openDogRef(c.env, m.contactId, c.req.param("dog")), span = recordSpan(c.req.param("file"));
  if (!dog || !span) return c.json({ error: "not_found" }, 404);
  const wait_s = await slowDown(c.env, "dog-feeding-record", m.memberId, { free: 20, capS: 600 });
  if (wait_s) return wait(c, wait_s);
  try {
    const all = await ask(c, "/feeding"), refs = await Promise.all(all.dogs.map((d) => openDogRef(c.env, m.contactId, d.ref))), d = all.dogs[refs.findIndex((x) => x?.id === dog.id)];
    if (!d) return c.json({ error: "not_found" }, 404);
    const bytes = feedingPdf({ dog: d.name, keeper: "handler", book: d, foods: all.foods }, span, etToday());
    await log(c, "handler.feeding_record", m.contactId, "ok");
    return pdf(bytes, recordFile(span));
  } catch (e) {
    return trouble(c, "feeding_record", e);
  }
});
export const pdf = (bytes: Uint8Array, name: string): Response =>
  new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Content-Length": String(bytes.length) } });

for (const what of FEEDING_CHANGES) dogFeeding.post(`/${what}`, requireAppWrite, async (c) => {
  const m = c.get("member"), b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => k !== "dog" && !CHANGE_FIELDS[what].includes(k))) return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const body = feedingChange(what, b, etToday());
  if (!body) return c.json({ error: "bad_details" }, 400);
  const wait_s = await slowDown(c.env, "dog-feeding", m.memberId, LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const d = await ask(c, `/feeding/${what}`, { dog: dog.id, ...body });
    await log(c, `handler.${changeName(what)}`, m.contactId, "ok");
    return c.json(d);
  } catch (e) {
    await log(c, `handler.${changeName(what)}`, m.contactId, "error");
    return trouble(c, changeName(what), e);
  }
});
