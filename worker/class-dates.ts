// A member's class dates (/api/member/class-dates; Seth and A.J., Dec 23 2026: "they can opt in for a date range to begin the
// resiliency program"). They say when they can start, and answer for a place WCF holds for them.
//
//   GET  /         where they stand, their dates, and the class starts being planned
//   POST /         {from, to}: days, or both null for "any time works"
//   POST /answer   {start, yes}: for the place held for them. start is the day on their screen, so a changed class is never answered for
//   POST /leave    {start}: give up a place in a class that hasn't started
//
// The member side's rules: the Contact comes only from the session, a request names no class or record, and Salesforce's
// answer (WCF_MemberClassDates) is refused unless it is about the same Contact. Salesforce holds the seat rules. The log
// gets the step only, never the dates. A member never reads why there is nothing to pick, their place in line, or who else is in a class.

import { Hono } from "hono";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { line, list, sampleDay, ymd } from "./member-events";
import { programOnly } from "./member-me";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { DATE_STATES, datesProblem, type ClassDates } from "../src/lib/class-dates";
import { MAX_MISSES } from "../src/lib/class-plan";

export const classDates = new Hono<{ Bindings: Env; Variables: MemberVars }>();
classDates.use("*", requireMember, noInput, programOnly);

const LIMIT: Limit = { free: 30, capS: 600 };
const day = (x: unknown): string | null => { const d = ymd(x); return d && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d ? d : null; };
const safeDay = (x: unknown): string | null => { try { return day(x); } catch { return null; } };

export function shapeDates(raw: Record<string, unknown>): ClassDates {
  const state = DATE_STATES.find((s) => s === raw.state) ?? "none";
  const picks = state === "early" || state === "waiting" || state === "offered", seat = state === "offered" || state === "booked";
  const r = raw.rule as Record<string, unknown> | null | undefined;
  const n = r?.misses;
  return {
    state, from: picks ? ymd(raw.from) : null, to: picks ? ymd(raw.to) : null, start: seat ? ymd(raw.start) : null, dayTime: seat ? line(raw.dayTime, 80) || null : null,
    classes: picks ? list(raw.classes).slice(0, 6).flatMap((c) => { const start = ymd(c.start); return start ? [{ start, dayTime: line(c.dayTime, 80) || null }] : []; }) : [],
    rule: state !== "none" && typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_MISSES ? { misses: n, inARow: r?.inARow === true } : null,
  };
}

class Changed extends Error {}
async function call(env: Env, contactId: string, path: string, body?: Record<string, unknown>): Promise<ClassDates> {
  const res = await serviceFetch(env, `/class-dates/${path}`, body ? { body: { contact: contactId, ...body } } : { query: { contact: contactId } });
  if (res.status === 409) throw new Changed();
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `class dates ${res.status}`);
  return shapeDates(mustBeFor(await res.json(), contactId));
}
function trouble(c: MC, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Changed) return c.json({ error: "class_changed" }, 409);
  console.error("class_dates_failed", sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

classDates.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(useMock(c.env, c.req.url) ? sampleDates(id) : await call(c.env, id, "mine"));
  } catch (e) {
    return trouble(c, e);
  }
});

const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === keys.join();
/** One change: checked, slowed down, sent, and logged by its step alone. */
async function change(c: MC, step: "pick" | "yes" | "no" | "leave", path: string, body: Record<string, unknown>) {
  const m = c.get("member"), mock = useMock(c.env, c.req.url);
  const w = mock ? 0 : await slowDown(c.env, "class-dates", m.memberId, LIMIT);
  if (w) return wait(c, w);
  try {
    const d = mock ? sampleStep(m.contactId, step, body) : await call(c.env, m.contactId, path, body);
    await log(c, `member.class_dates.${step}`, m.contactId, "ok");
    return c.json(d);
  } catch (e) {
    if (e instanceof Changed) await log(c, `member.class_dates.${step}`, m.contactId, "denied", "changed");
    return trouble(c, e);
  }
}
classDates.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["from", "to"])) return c.json({ error: "bad_request" }, 400);
  if (b.from === null && b.to === null) return change(c, "pick", "pick", { from: null, to: null });
  const from = safeDay(b.from), to = safeDay(b.to);
  if (!from || !to || datesProblem(from, to, todayEt())) return c.json({ error: "bad_dates" }, 400);
  return change(c, "pick", "pick", { from, to });
});
classDates.post("/answer", requireAppWrite, async (c) => {
  const b = await jsonObject(c), start = safeDay(b?.start);
  if (!only(b, ["start", "yes"]) || !start || typeof b.yes !== "boolean") return c.json({ error: "bad_request" }, 400);
  return change(c, b.yes ? "yes" : "no", "answer", { start, yes: b.yes });
});
classDates.post("/leave", requireAppWrite, async (c) => {
  const b = await jsonObject(c), start = safeDay(b?.start);
  return only(b, ["start"]) && start ? change(c, "leave", "leave", { start }) : c.json({ error: "bad_request" }, 400);
});

// ── sample data (localhost only) ─────────────────────────────────────────────

const samples = new Map<string, ClassDates>();
/** The sample member is in a class now. The one still waiting (their Id ends in 2) has a place held for them. */
function sampleDates(id: string): ClassDates {
  const classes = [{ start: sampleDay(25), dayTime: "Tuesdays, 7:00 PM to 8:30 PM Eastern" }, { start: sampleDay(95), dayTime: "Thursdays, 7:00 PM to 8:30 PM Eastern" }];
  return samples.get(id) ?? (id.endsWith("2")
    ? { state: "offered", from: sampleDay(10), to: sampleDay(60), ...classes[0], classes, rule: { misses: 2, inARow: false } }
    : { state: "running", from: null, to: null, start: null, dayTime: null, classes: [], rule: { misses: 2, inARow: false } });
}
function sampleStep(id: string, step: string, body: Record<string, unknown>): ClassDates {
  const d = sampleDates(id), open = d.state === "offered" || d.state === "waiting" || d.state === "early";
  if (step === "pick" ? !open : d.start !== body.start || d.state !== (step === "leave" ? "booked" : "offered")) throw new Changed();
  const next: ClassDates = step === "pick" ? { ...d, from: body.from as string | null, to: body.to as string | null }
    : step === "yes" ? { ...d, state: "booked", from: null, to: null, classes: [] }
      : { ...d, state: "waiting", start: null, dayTime: null, classes: [{ start: sampleDay(95), dayTime: "Thursdays, 7:00 PM to 8:30 PM Eastern" }] };
  samples.set(id, next);
  return next;
}
