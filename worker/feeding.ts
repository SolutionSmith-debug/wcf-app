// The feeding tracker, for a dog handler (/api/member/dog-feeding) and for staff (/api/dogs/:id/feeding, in dogs.ts). Data from the
// Apex classes WCF_MemberDogHealth and WCF_AppDogs, which share WCF_DogFeeding:
//   GET  /             each of their dogs: the plan, earlier plans, the daily log, and what is bought
//   POST /plan         {dog, plan}       the same start day puts that plan right; a new day adds one
//   POST /day          {dog, day}        one day of the log, whole each time
//   POST /day/remove   {dog, day}        that day, taken off for good
//   POST /supplies     {dog, supplies}   the whole list each time
//
// A tracker is one dog's, as one keeper filled it in. A handler gets their own only; staff also read each handler's, without what
// the handler pays. The two amounts a day is held against are worked out here (src/lib/feeding.ts), never taken from the page.
// The rules of handler.ts hold, as in dog-health.ts. The activity log gets the step and the record: never a food, a number or a
// note. Nothing is told to anyone from what is typed here, and no AI agent tool reads it.

import { Hono } from "hono";
import { useMock } from "./data";
import { DOG_HEALTH_BASE } from "./dog-health";
import { sampleFeeding } from "./feeding-sample";
import { isSampleId, isSfId, jsonObject, requireAppWrite } from "./guard";
import { Refused, etToday, makeRef, openDogRef, own } from "./handler-data";
import { oneLine } from "./labs-in";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, serviceFetch } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { isDay } from "../src/lib/handler";
import { plusDays } from "../src/lib/dog-health";
import {
  APPETITES, BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, DAY_LIMITS, DOGS_MAX, FEEDING_CHANGES, FOOD_MAX, LOG_BACK_DAYS, MUSCLES, NOTE_MAX, PLAN_LIMITS, PRODUCTS_MAX, PRODUCT_LIMITS, RECOVERIES, REVIEW_MAX, SOURCES, STAGES,
  SUPPLEMENT_MAX, UNITS, VET_MAX, inLimit, isFeedingNo, planSums,
  type FeedingBook, type FeedingChange, type FeedingDay, type FeedingPlan, type Limit as Bounds, type MemberFeeding, type Product, type StaffFeeding, type Supplies,
} from "../src/lib/feeding";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []);
const three = (n: number) => Math.round(n * 1000) / 1000;
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);

// ── one field at a time ──────────────────────────────────────────────────────
// Each field's own rule, for what a page sends and for what Salesforce answers: undefined = that isn't a value for this field.

type Rule = (x: unknown) => unknown;
const number = (l: Bounds): Rule => (x) => (typeof x === "number" && inLimit(three(x), l) ? three(x) : undefined);
const pick = (from: readonly string[]): Rule => (x) => (typeof x === "string" && from.includes(x) ? x : undefined);
const yesNo: Rule = (x) => (typeof x === "boolean" ? x : undefined);
const words = (max: number): Rule => (x) => (typeof x === "string" && x.length <= max ? oneLine(x, max) : undefined);
const numbers = (l: Record<string, Bounds>): Record<string, Rule> => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, number(v)]));

const PLAN: Record<string, Rule> = {
  ...numbers(PLAN_LIMITS), startsOn: (x) => (isDay(x) ? x : undefined), vetOn: (x) => (isDay(x) ? x : undefined), stage: pick(STAGES), muscle: pick(MUSCLES), food: words(FOOD_MAX), supplement: words(SUPPLEMENT_MAX), vet: words(VET_MAX),
  treatOneInMain: yesNo, treatTwoInMain: yesNo,
};
const DAY: Record<string, Rule> = { ...numbers(DAY_LIMITS), water: yesNo, appetite: pick(APPETITES), recovery: pick(RECOVERIES), muscle: pick(MUSCLES), note: words(NOTE_MAX) };
const PRODUCT: Record<string, Rule> = { ...numbers(PRODUCT_LIMITS), source: pick(SOURCES), unit: pick(UNITS), name: words(FOOD_MAX) };

/** Salesforce's answer: a value that breaks its field's rule is left blank. */
const lenient = <T extends object>(x: unknown, rules: Record<string, Rule>, blank: T): T =>
  ({ ...blank, ...Object.fromEntries(Object.entries(rules).map(([k, r]) => [k, r(obj(x)[k]) ?? (blank as Record<string, unknown>)[k] ?? null])) });
/** What a page sent: every field known and within its rule, or null to refuse all of it. */
function strict<T extends object>(x: unknown, rules: Record<string, Rule>, blank: T): T | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const out = { ...blank } as Record<string, unknown>;
  for (const [k, v] of Object.entries(x)) {
    if (!Object.hasOwn(rules, k)) return null;
    const value = v === null ? null : rules[k](v);
    if (value === undefined) return null;
    out[k] = value;
  }
  return out as T;
}

const recent = (d: unknown, today: string): d is string => isDay(d) && d <= today && d >= plusDays(today, -LOG_BACK_DAYS);
/** A plan needs the day it starts and the dog's weight; the rest can wait. */
export function planFrom(x: unknown, today: string): (FeedingPlan & { startsOn: string }) | null {
  const p = strict(x, PLAN, BLANK_PLAN);
  return p && p.weightLb !== null && recent(p.startsOn, today) && (p.vetOn === null || p.vetOn <= today) ? { ...p, startsOn: p.startsOn } : null;
}
export function dayFrom(x: unknown, today: string): Omit<FeedingDay, "targetKcal" | "foodKcalKg"> | null {
  const { day, ...rest } = obj(x), d = strict(rest, DAY, BLANK_DAY);
  if (!d || !recent(day, today) || Object.keys(DAY).every((k) => d[k as keyof typeof d] === null)) return null;
  const { targetKcal: _t, foodKcalKg: _f, ...typed } = d;
  return { day, ...typed };
}
const whole = (x: unknown, max: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= max;
export function suppliesFrom(x: unknown): Supplies | null {
  const { dogs, days, products, ...more } = obj(x);
  if (Object.keys(more).length || !whole(dogs, DOGS_MAX) || !whole(days, REVIEW_MAX) || !Array.isArray(products) || products.length > PRODUCTS_MAX) return null;
  const rows = products.map((p) => strict(p, PRODUCT, BLANK_PRODUCT));
  return rows.every((p): p is Product => p !== null && p.source !== null && p.unit !== null) ? { dogs, days, products: rows } : null;
}

// ── Salesforce's answer ──────────────────────────────────────────────────────

const amount = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? three(x) : null);
function suppliesIn(x: unknown): Supplies | null {
  const o = obj(x);
  return Array.isArray(o.products) ? { dogs: whole(o.dogs, DOGS_MAX) ? o.dogs : 1, days: whole(o.days, REVIEW_MAX) ? o.days : 30, products: list(o.products, PRODUCTS_MAX).map((p) => lenient(p, PRODUCT, BLANK_PRODUCT)) } : null;
}
export function shapeBook(raw: unknown): FeedingBook {
  const o = obj(raw), plans = list(o.plans, 24).flatMap((p) => (isDay(p.startsOn) ? [{ raw: p, on: p.startsOn, plan: { ...lenient(p.details, PLAN, BLANK_PLAN), startsOn: p.startsOn } }] : []));
  return {
    plan: plans[0]?.plan ?? null,
    earlier: plans.slice(1).map((p) => ({ startsOn: p.on, food: p.plan.food, kcal: amount(p.raw.kcal), mainG: amount(p.raw.mainG) })),
    days: list(o.days, 130).flatMap((d) => (isDay(d.day) ? [{ day: d.day, ...lenient(d, DAY, BLANK_DAY), targetKcal: amount(d.targetKcal), foodKcalKg: amount(d.foodKcalKg) }] : [])),
    supplies: suppliesIn(o.supplies),
  };
}
export function shapeStaffFeeding(raw: unknown): StaffFeeding {
  const o = obj(raw), id = idOf(o.id);
  if (!id) throw new SalesforceError("upstream", "no dog in the answer");
  return {
    id, name: oneLine(o.name, 80) ?? "Dog", mayChange: o.mayChange === true, wcf: shapeBook(o.wcf),
    handlers: list(o.handlers, 20).flatMap((h) => {
      const personId = idOf(h.personId), { supplies: _s, ...book } = shapeBook(h);
      return personId ? [{ personId, name: oneLine(h.name, 120) ?? "Handler", now: h.now === true, ...book }] : [];
    }),
  };
}

// ── one change, for both sides ───────────────────────────────────────────────

/** The change's own part of the request, checked, as Salesforce takes it. null = refuse it. */
export function feedingChange(what: FeedingChange, b: Record<string, unknown>, today: string): Record<string, unknown> | null {
  if (what === "plan") {
    const p = planFrom(b.plan, today);
    if (!p) return null;
    const { startsOn, ...details } = p, s = planSums(p), two = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    return { startsOn, details, kcal: two(s.target), mainG: two(s.mainG), foodKcalKg: p.foodKcalKg };
  }
  if (what === "day") return dayFrom(b.day, today);
  if (what === "day/remove") return recent(b.day, today) ? { day: b.day } : null;
  const supplies = suppliesFrom(b.supplies);
  return supplies && { supplies };
}
/** The one field besides the dog that each change takes. */
export const changeField = (what: FeedingChange): string => (what === "day/remove" ? "day" : what);
export const changeName = (what: FeedingChange): string => `feeding_${what.replace("/", "_")}`;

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
  return { dogs };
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

for (const what of FEEDING_CHANGES) dogFeeding.post(`/${what}`, requireAppWrite, async (c) => {
  const m = c.get("member"), b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => k !== "dog" && k !== changeField(what))) return c.json({ error: "bad_request" }, 400);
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
