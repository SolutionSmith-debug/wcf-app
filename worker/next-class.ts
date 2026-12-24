// The next Resiliency class (/api/next-class): who is expected, who is waiting, and who has missed sessions (Seth and A.J.,
// Dec 23 2026: "I'd like to look at that list so that we can bump off, move people into the cohort that are actually going
// to attend"; "if they miss 2 sessions ... they'll be dropped and then they'll just pick up in that next").
//
//   GET  /[?id=<class>]  the classes being planned, one of them with its list, and missed sessions in the classes on now
//   POST /change         {cohort, out, person, reason}: take someone off, put someone on, or swap the two
//   POST /confirm        {offer}: they said the day and time work, so they are enrolled
//   POST /keep           {enrollment, keep}: never move this person for missed sessions, or go back to the rule
//   POST /roll           {enrollment}: move someone who missed sessions to the next class now
//   POST /rule           {on, misses, inARow}: the missed-session rule (super admins)
//
// Runs as the signed-in staff member through WCF_AppNextClass (the Class staff role). Salesforce holds the seat rules, and
// answers every change with the list as it is now. No contact details, scores or flags come through. The activity log says
// which step and which record: never a name, the dates someone picked or the reason typed. Never an agent tool.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { line, list, sampleDay, ymd } from "./member-events";
import { apex, SalesforceError } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { MAX_MISSES, REASON_MAX, type MissedPerson, type MissRule, type NextClass, type NextPerson, type SeatChange } from "../src/lib/class-plan";

export const nextClass = new Hono<{ Bindings: Env; Variables: Vars }>();
nextClass.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SAMPLE_REF = /^a0XSAMPLE[0-9]{7}$/, SAMPLE_PERSON = /^003SAMPLE[0-9]{7}$/;
/** An Id, as Salesforce or the sample data (localhost only) spells it. */
export const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && (SAMPLE_REF.test(x) || SAMPLE_PERSON.test(x))));
const idOut = (x: unknown): string | null => (idIn(x, true) ? x : null);

// ── shaping what comes back ──────────────────────────────────────────────────

const weeks = (x: unknown): number[] => (Array.isArray(x) ? [...new Set(x)].filter((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 7) : []);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);

function shapePerson(o: Record<string, unknown>): NextPerson | null {
  const personId = idOut(o.personId), ref = idOut(o.ref);
  const state = (["enrolled", "held", "waiting"] as const).find((s) => s === o.state);
  if (!personId || !state || (state !== "waiting" && !ref)) return null;
  return {
    ref: state === "waiting" ? null : ref, state, personId, name: line(o.name, 120) || "Name not shared", since: ymd(o.since), from: ymd(o.from), to: ymd(o.to),
    fits: typeof o.fits === "boolean" ? o.fits : null, own: o.own === true, before: o.before === true,
  };
}
function shapeMissed(o: Record<string, unknown>): MissedPerson | null {
  const enrollment = idOut(o.enrollment), personId = idOut(o.personId), cohortId = idOut(o.cohortId);
  return enrollment && personId && cohortId
    ? { enrollment, personId, cohortId, name: line(o.name, 120) || "Name not shared", cohort: line(o.cohort, 80), weeks: weeks(o.weeks), open: weeks(o.open), atLimit: o.atLimit === true, canMove: o.canMove === true, keep: o.keep === true } : null;
}
function shapeRule(o: Record<string, unknown>): MissRule {
  const n = count(o.misses);
  return { on: o.on === true, misses: n >= 1 && n <= MAX_MISSES ? n : 2, inARow: o.inARow === true };
}
export function shapeNextClass(raw: unknown): NextClass {
  const o = obj(raw), k = obj(o.cohort), id = idOut(k.id);
  const people = (x: unknown) => list(x).slice(0, 700).map(shapePerson).filter((p) => p !== null);
  const today = ymd(o.today);
  if (!today) throw new SalesforceError("upstream", "next class answer without a day");
  return {
    asOf: line(o.asOf, 40), today,
    classes: list(o.classes).slice(0, 20).flatMap((c) => { const i = idOut(c.id); return i ? [{ id: i, name: line(c.name, 80), start: ymd(c.start) }] : []; }),
    cohort: id ? { id, name: line(k.name, 80), start: ymd(k.start), dayTime: line(k.dayTime, 80) || null, capacity: count(k.capacity), offering: k.offering === true } : null,
    expected: people(o.expected).filter((p) => p.state !== "waiting"), waiting: people(o.waiting).filter((p) => p.state === "waiting"), waitingTotal: count(o.waitingTotal),
    missed: list(o.missed).slice(0, 500).map(shapeMissed).filter((m) => m !== null), rule: shapeRule(obj(o.rule)), canSetRule: o.canSetRule === true,
  };
}

// ── checking what comes in ───────────────────────────────────────────────────

const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
export function cleanChange(b: Record<string, unknown> | null, sample: boolean): SeatChange | null {
  if (!only(b, ["cohort", "out", "person", "reason"]) || !idIn(b.cohort, sample)) return null;
  const { out, person, reason } = b;
  if ((out !== null && !idIn(out, sample)) || (person !== null && !(idIn(person, sample) && person.startsWith("003"))) || (!out && !person)) return null;
  if (reason !== null && (typeof reason !== "string" || reason.length > REASON_MAX)) return null;
  return { cohort: b.cohort, out, person, reason: line(reason, REASON_MAX) || null };
}
export function cleanRule(b: Record<string, unknown> | null): MissRule | null {
  if (!only(b, ["on", "misses", "inARow"]) || typeof b.on !== "boolean" || typeof b.inARow !== "boolean") return null;
  const n = b.misses;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_MISSES ? { on: b.on, misses: n, inARow: b.inARow } : null;
}

// ── routes ───────────────────────────────────────────────────────────────────

const REFUSED = ["needs_reason", "full", "not_offering", "not_available", "changed"];
/** Salesforce's own word for why a step no longer fits, or null when it's some other trouble. */
export function refusal(e: unknown, words: string[] = REFUSED): string | null {
  if (!(e instanceof SalesforceError) || e.message !== "salesforce 409") return null;
  const why = obj(e.body).error;
  return words.find((w) => w === why) ?? "changed";
}

nextClass.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("id");
  if ([...q.keys()].some((k) => k !== "id") || (id !== null && !idIn(id, mock(c)))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeNextClass(mock(c) ? sampleBoard(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/next-class/list", id ? { id } : undefined)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

async function change(c: C, step: string, record: string | null, body: unknown, sample: () => unknown) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `next_class.${step}`, recordId: record ?? undefined, outcome, detail });
  try {
    const d = shapeNextClass(mock(c) ? sample() : await apex<unknown>(c.env, s, "POST", `/next-class/${step}`, undefined, body));
    await log("ok");
    return c.json(d);
  } catch (e) {
    const why = refusal(e);
    if (why) {
      await log("denied", why);
      return c.json({ error: why }, 409);
    }
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", e instanceof SalesforceError ? e.code : "error");
    return handleSfError(c, e);
  }
}

nextClass.post("/change", requireAppWrite, async (c) => {
  const v = cleanChange(await jsonObject(c), mock(c));
  return v ? change(c, "change", v.person ?? v.out, v, () => sampleChange(v)) : c.json({ error: "bad_request" }, 400);
});
nextClass.post("/confirm", requireAppWrite, async (c) => {
  const b = await jsonObject(c), offer = b?.offer;
  return only(b, ["offer"]) && idIn(offer, mock(c)) ? change(c, "confirm", offer, { offer }, () => sampleConfirm(offer)) : c.json({ error: "bad_request" }, 400);
});
nextClass.post("/keep", requireAppWrite, async (c) => {
  const b = await jsonObject(c), enrollment = b?.enrollment, keep = b?.keep;
  return only(b, ["enrollment", "keep"]) && idIn(enrollment, mock(c)) && typeof keep === "boolean"
    ? change(c, "keep", enrollment, { enrollment, keep }, () => sampleMissed(enrollment, (m) => { m.keep = keep; })) : c.json({ error: "bad_request" }, 400);
});
nextClass.post("/roll", requireAppWrite, async (c) => {
  const b = await jsonObject(c), enrollment = b?.enrollment;
  return only(b, ["enrollment"]) && idIn(enrollment, mock(c)) ? change(c, "roll", enrollment, { enrollment }, () => sampleRoll(enrollment)) : c.json({ error: "bad_request" }, 400);
});
nextClass.post("/rule", requireAppWrite, async (c) => {
  const v = cleanRule(await jsonObject(c));
  return v ? change(c, "rule", null, v, () => { sample().rule = v; return sampleBoard(null); }) : c.json({ error: "bad_request" }, 400);
});

// ── sample data (localhost only) ─────────────────────────────────────────────

type SampleRow = NextPerson & { cohort: string | null };
interface Sample { rows: SampleRow[]; missed: MissedPerson[]; rule: MissRule; next: number }
let made: Sample | null = null;
/** "Tuesdays, 7:00 PM to 8:30 PM Eastern", for the weekday a sample class starts on. */
export const sampleTime = (start: string): string => `${new Date(`${start}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" })}s, 7:00 PM to 8:30 PM Eastern`;
const NEXT = { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", start: () => sampleDay(25), capacity: 8 };
const LATER = { id: "a0YSAMPLE000006", name: "Cohort 6 (sample)", start: () => sampleDay(95), capacity: 15 };
function sample(): Sample {
  if (made) return made;
  let n = 0;
  const row = (name: string, state: NextPerson["state"], waited: number, dates: [number, number] | null = null, more: Partial<SampleRow> = {}): SampleRow => {
    n++;
    return {
      ref: state === "waiting" ? null : `a0XSAMPLE${String(4000 + n).padStart(7, "0")}`, state, cohort: state === "waiting" ? null : NEXT.id, personId: `003SAMPLE${String(400 + n).padStart(7, "0")}`, name,
      since: sampleDay(-waited), from: dates && sampleDay(dates[0]), to: dates && sampleDay(dates[1]), fits: null, own: false, before: false, ...more,
    };
  };
  made = {
    next: 5000, rule: { on: false, misses: 2, inARow: false },
    rows: [
      row("Jordan Reyes", "enrolled", 88, [0, 60], { personId: "003SAMPLE0000001" }), row("Alicia Moreno", "enrolled", 81, null, { personId: "003SAMPLE0000004" }), row("Owen Brooks", "enrolled", 77, [10, 45]),
      row("Priya Shah", "held", 74, [5, 40]), row("Grace Kim", "held", 70), row("Sam Ortiz", "held", 66, [20, 80]), row("Kendra Hayes", "held", 61), row("Lee Park", "held", 58, [15, 30]),
      row("Darnell Price", "waiting", 92, [80, 140]), row("Morgan Ellis", "waiting", 55), row("Casey Lin", "waiting", 49, [0, 45]), row("Robin Fox", "waiting", 43, [60, 120]), row("Terry Vance", "waiting", 38), row("Sample Staff", "waiting", 30, null, { own: true }),
    ],
    missed: [
      { enrollment: "a0XSAMPLE0004901", personId: "003SAMPLE0000421", name: "Nia Torres", cohortId: "a0YSAMPLE000007", cohort: "Cohort 7 (sample, Wednesdays)", weeks: [1, 3], open: [], atLimit: true, canMove: true, keep: false },
      { enrollment: "a0XSAMPLE0004902", personId: "003SAMPLE0000003", name: "Marcus Bell", cohortId: "a0YSAMPLE000005", cohort: "Cohort 5 (sample, in progress)", weeks: [], open: [3], atLimit: false, canMove: true, keep: false },
    ],
  };
  return made;
}
const no = (status: 404 | 409, error: string) => (status === 404 ? new SalesforceError("not_found", "not found") : new SalesforceError("upstream", "salesforce 409", null, { error }));
function sampleBoard(id: string | null): unknown {
  const s = sample(), k = [NEXT, LATER].find((c) => c.id === (id ?? NEXT.id));
  if (!k) throw no(404, "");
  const start = k.start(), fits = (p: SampleRow) => ({ ...p, fits: p.from && p.to ? start >= p.from && start <= p.to : null });
  const last = (p: SampleRow) => p.name.split(" ").at(-1)!;
  const mine = s.rows.filter((p) => p.cohort === k.id), line = s.rows.filter((p) => p.state === "waiting").sort((a, b) => a.since!.localeCompare(b.since!));
  return {
    asOf: new Date().toISOString(), today: sampleDay(0), classes: [NEXT, LATER].map((c) => ({ id: c.id, name: c.name, start: c.start() })),
    cohort: { ...k, start, dayTime: sampleTime(start), offering: k === NEXT },
    expected: [...mine.filter((p) => p.state === "enrolled").sort((a, b) => last(a).localeCompare(last(b))), ...mine.filter((p) => p.state === "held")].map(fits),
    waiting: line.map(fits), waitingTotal: line.length,
    missed: s.missed.map((m) => ({ ...m, atLimit: m.canMove && m.weeks.length >= s.rule.misses })), rule: s.rule, canSetRule: true,
  };
}
/** The same checks the seat rules make, on the sample rows. */
function sampleChange(v: SeatChange): unknown {
  const s = sample(), out = v.out ? s.rows.find((r) => r.ref === v.out && r.cohort === v.cohort) : null, into = v.person ? s.rows.find((r) => r.personId === v.person) : null;
  if (v.out && !out) throw no(409, "changed");
  if (v.person) {
    if (!into) throw no(404, "");
    if (into.own) throw new SalesforceError("forbidden", "own_record");
    if (v.cohort !== NEXT.id) throw no(409, "not_offering");
    if (into.state !== "waiting") throw no(409, "not_available");
    if (s.rows.filter((r) => r.cohort === v.cohort).length - (out ? 1 : 0) >= NEXT.capacity) throw no(409, "full");
    const start = NEXT.start(), first = s.rows.filter((r) => r.state === "waiting" && !r.before && (!r.from || (start >= r.from && start <= r.to!))).sort((a, b) => a.since!.localeCompare(b.since!))[0];
    if (first && first !== into && !v.reason) throw no(409, "needs_reason");
  }
  if (out) Object.assign(out, { ref: null, state: "waiting", cohort: null, before: true });
  const give = into ?? (out ? s.rows.filter((r) => r.state === "waiting" && !r.before && !r.own && (!r.from || (NEXT.start() >= r.from && NEXT.start() <= r.to!))).sort((a, b) => a.since!.localeCompare(b.since!))[0] : null);
  if (give) Object.assign(give, { ref: `a0XSAMPLE${String(++s.next).padStart(7, "0")}`, state: "held", cohort: v.cohort });
  return sampleBoard(v.cohort);
}
function sampleConfirm(offer: string): unknown {
  const r = sample().rows.find((x) => x.ref === offer && x.state === "held");
  if (!r) throw no(409, "changed");
  r.state = "enrolled";
  return sampleBoard(r.cohort);
}
function sampleMissed(enrollment: string, step: (m: MissedPerson) => void): unknown {
  const m = sample().missed.find((x) => x.enrollment === enrollment);
  if (!m) throw no(409, "changed");
  step(m);
  return sampleBoard(null);
}
const sampleRoll = (enrollment: string) => sampleMissed(enrollment, (m) => {
  const s = sample();
  s.missed = s.missed.filter((x) => x !== m);
  s.rows.push({ ref: null, state: "waiting", cohort: null, personId: m.personId, name: m.name, since: sampleDay(-120), from: null, to: null, fits: null, own: false, before: false });
});
