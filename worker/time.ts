// Staff time: My time (every staff member logs their own) and Spending (super admins). /api/time/*.
//
// Runs as the signed-in staff user through the Apex class WCF_AppTime ("with sharing", user mode). Time Entries are
// private in Salesforce, so each person sees only their own; the WCF Spending Admin permission set adds everyone's
// time and the hourly costs. The app's own database keeps only whose an entry is, under a shared login (staff_time). The activity log records what was
// done (logged, changed, deleted, cost set), never minutes, notes or money.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { sampleOnce, saveKey } from "./save-key";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { keepTime, timeOf } from "./staff-people";
import type { Env, StaffSession, Vars } from "./types";
import {
  MAX_HOURLY, MAX_MINUTES, MAX_RANGE_DAYS, OUTREACH_MAX_MINUTES, SOURCES, SPENDING_MONTHS,
  addDays, cleanNote, daysBetween, functionOf, isActivity, isDay, isFn, isProgram, monthList, weekStart,
  type GroupRow, type MonthRow, type MyTime, type PersonRow, type RateRow, type Source, type Spending, type SpendingMonths, type Sum, type TimeEntry,
} from "../src/lib/time";

export const timeStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
timeStaff.use("*", requireSession);

const BASE = "/services/apexrest/wcfapptime/v1";

// ── shaping Salesforce's answers, field by field ─────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const whole = (x: unknown, max: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max ? x : null);
const money = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : 0);
const iso = (x: unknown): string | null => (typeof x === "string" && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const sfId = (x: unknown): string | null => (typeof x === "string" && isSfId(x) ? x : null);

export function cleanEntry(x: Record<string, unknown>): TimeEntry | null {
  const id = sfId(x.id);
  const minutes = x.minutes === null ? null : whole(x.minutes, MAX_MINUTES);
  const startedAt = iso(x.startedAt);
  if (!id || !isDay(x.workedOn) || !isActivity(x.activity) || !isProgram(x.program)) return null;
  if (minutes === null && (x.minutes !== null || !startedAt)) return null;
  const personId = sfId(x.personId);
  return {
    id, workedOn: x.workedOn, minutes, startedAt,
    activity: x.activity, program: x.program,
    fn: isFn(x.function) ? x.function : functionOf(x.activity, x.program),
    note: str(x.note, 255) ?? "",
    personId, personName: personId ? str(x.personName, 120) : null,
    source: (SOURCES as readonly unknown[]).includes(x.source) ? (x.source as Source) : "Entered",
    locked: x.locked === true,
  };
}

export function cleanMine(x: unknown, from: string, to: string): MyTime {
  const o = obj(x);
  const running = o.running ? cleanEntry(obj(o.running)) : null;
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(),
    today: isDay(o.today) ? o.today : to,
    from, to,
    lockDays: whole(o.lockDays, 365) ?? 14,
    spendingAdmin: o.spendingAdmin === true,
    running: running && running.minutes === null ? running : null,
    entries: list(o.entries).slice(0, 500).flatMap((e) => {
      const c = cleanEntry(e);
      return c && c.minutes !== null ? [c] : [];
    }),
  };
}

function sum(x: Record<string, unknown>): Sum {
  return { minutes: whole(x.minutes, 1e9) ?? 0, cost: money(x.cost), uncostedMinutes: whole(x.uncostedMinutes, 1e9) ?? 0 };
}

export function cleanSpending(x: unknown, months: SpendingMonths): Spending {
  const o = obj(x);
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(),
    from: isDay(o.from) ? o.from : "",
    to: isDay(o.to) ? o.to : "",
    monthsBack: months,
    truncated: o.truncated === true,
    months: list(o.months).slice(0, 100).flatMap((r): MonthRow[] =>
      typeof r.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month) && isFn(r.function) ? [{ month: r.month, fn: r.function, ...sum(r) }] : []),
    groups: list(o.groups).slice(0, 200).flatMap((r): GroupRow[] =>
      isActivity(r.activity) && isProgram(r.program) ? [{ activity: r.activity, program: r.program, fn: functionOf(r.activity, r.program), ...sum(r) }] : []),
    people: list(o.people).slice(0, 300).flatMap((r): PersonRow[] => {
      const userId = sfId(r.userId);
      return userId ? [{ userId, name: str(r.name, 120) ?? "Staff member", ...sum(r) }] : [];
    }),
    rates: list(o.rates).slice(0, 300).flatMap((r): RateRow[] => {
      const userId = sfId(r.userId);
      if (!userId) return [];
      return [{
        userId, name: str(r.name, 120) ?? "Staff member",
        current: typeof r.current === "number" && Number.isFinite(r.current) && r.current >= 0 ? money(r.current) : null,
        history: list(r.history).slice(0, 20).flatMap((h) => {
          const id = sfId(h.id);
          return id && isDay(h.from) && typeof h.hourlyCost === "number" ? [{ id, hourlyCost: money(h.hourlyCost), from: h.from }] : [];
        }),
      }];
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── checking what the page sends ─────────────────────────────────────────────

type Check<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error = "bad_request"): { ok: false; error: string } => ({ ok: false, error });

/** Only these keys, nothing else: a page never names whose time it is. */
function only(b: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(b).every((k) => keys.includes(k));
}

export interface EntryInput { id?: string; workedOn: string; minutes: number; activity: string; program: string; note: string }

export function checkEntry(b: Record<string, unknown> | null, today: string, okId: (id: string) => boolean): Check<EntryInput> {
  if (!b || !only(b, ["id", "workedOn", "minutes", "activity", "program", "note"])) return bad();
  if (b.id !== undefined && (typeof b.id !== "string" || !okId(b.id))) return bad();
  if (!isDay(b.workedOn)) return bad("bad_day");
  // Today is Eastern time here and in Salesforce; a day ahead is let through for someone west of Eastern at midnight,
  // and Salesforce has the last word.
  if (daysBetween(today, b.workedOn) > 1 || daysBetween(b.workedOn, today) > 3 * 366) return bad("bad_day");
  if (typeof b.minutes !== "number" || !Number.isInteger(b.minutes) || b.minutes < 1 || b.minutes > MAX_MINUTES) return bad("bad_minutes");
  if (!isActivity(b.activity) || !isProgram(b.program)) return bad();
  const note = cleanNote(b.note);
  if (note === null) return bad("bad_note");
  return { ok: true, value: { ...(b.id ? { id: b.id as string } : {}), workedOn: b.workedOn, minutes: b.minutes, activity: b.activity, program: b.program, note } };
}

export function checkStart(b: Record<string, unknown> | null): Check<{ activity: string; program: string; note: string }> {
  if (!b || !only(b, ["activity", "program", "note"]) || !isActivity(b.activity) || !isProgram(b.program)) return bad();
  const note = cleanNote(b.note);
  if (note === null) return bad("bad_note");
  return { ok: true, value: { activity: b.activity, program: b.program, note } };
}

export function checkRate(b: Record<string, unknown> | null, today: string): Check<{ userId: string; hourlyCost: number; effectiveFrom: string }> {
  if (!b || !only(b, ["userId", "hourlyCost", "effectiveFrom"]) || typeof b.userId !== "string" || !/^005[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/.test(b.userId)) return bad();
  const c = b.hourlyCost;
  if (typeof c !== "number" || !Number.isFinite(c) || c < 0 || c > MAX_HOURLY || Math.abs(c * 100 - Math.round(c * 100)) > 1e-6) return bad("bad_amount");
  if (!isDay(b.effectiveFrom) || b.effectiveFrom < "2020-01-01" || daysBetween(today, b.effectiveFrom) > 366) return bad("bad_rate_day");
  return { ok: true, value: { userId: b.userId, hourlyCost: Math.round(c * 100) / 100, effectiveFrom: b.effectiveFrom } };
}

/** Today in Eastern time, WCF's working day (Salesforce uses the same). */
export function todayEt(now = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const ME = "005SAMPLE000000001";
const OTHER = "005SAMPLE000000002";
const SAMPLE_ID = /^a0TSAMPLE[0-9]{7}$/;
interface MockEntry extends TimeEntry { owner: string }
interface MockRate { id: string; userId: string; hourlyCost: number; from: string }
let mock: { entries: MockEntry[]; rates: MockRate[]; n: number } | null = null;

function mockStore() {
  if (mock) return mock;
  const t = todayEt();
  const e = (owner: string, back: number, minutes: number, activity: TimeEntry["activity"], program: TimeEntry["program"], note = ""): MockEntry => ({
    owner, id: "", workedOn: addDays(t, -back), minutes, startedAt: null, activity, program, fn: functionOf(activity, program), note,
    personId: null, personName: null, source: "Entered", locked: false,
  });
  const entries: MockEntry[] = [
    e(ME, 0, 45, "Outreach and follow-up", "Resiliency", "Follow-up calls"),
    e(ME, 1, 90, "Classes and sessions", "Resiliency", "Week 3 class"),
    e(ME, 2, 30, "Grants", "General", "Grant report draft"),
    e(ME, 3, 60, "Administration and finance", "General"),
    e(ME, 9, 120, "Dog training and placements", "Service Dog"),
    e(ME, 20, 60, "Board and governance", "General"),
  ];
  // Six months of time for two people, so the Spending page has something to show.
  for (let back = 25; back < 200; back += 5) {
    entries.push(e(ME, back, 240, back % 3 ? "Outreach and follow-up" : "Classes and sessions", "Resiliency"));
    entries.push(e(OTHER, back, 180, back % 2 ? "Dog training and placements" : "Donors and fundraising", back % 2 ? "Service Dog" : "General"));
    entries.push(e(OTHER, back + 1, 60, "Administration and finance", "General"));
  }
  entries.forEach((x, i) => { x.id = `a0TSAMPLE${String(i + 1).padStart(7, "0")}`; });
  mock = {
    entries,
    rates: [{ id: "a0TSAMPLE9000001", userId: ME, hourlyCost: 32, from: addDays(t, -400) }],
    n: entries.length,
  };
  return mock;
}

/** The sample user is a super admin, so nothing is locked for them. */
function mockEntryOut(x: MockEntry): TimeEntry {
  const { owner: _owner, ...rest } = x;
  return { ...rest, locked: false };
}

function mockMine(from: string, to: string): MyTime {
  const s = mockStore();
  const today = todayEt();
  const mine = s.entries.filter((x) => x.owner === ME);
  const run = mine.find((x) => x.minutes === null) ?? null;
  return {
    asOf: new Date().toISOString(), today, from, to, lockDays: 14, spendingAdmin: true,
    running: run ? mockEntryOut(run) : null,
    entries: mine.filter((x) => x.minutes !== null && x.workedOn >= from && x.workedOn <= to)
      .sort((a, b) => b.workedOn.localeCompare(a.workedOn)).map((x) => mockEntryOut(x)),
  };
}

function mockSpending(months: SpendingMonths): Spending {
  const s = mockStore();
  const to = todayEt();
  const from = `${monthList(addDays(to, -31 * (months - 1)), to)[0]}-01`;
  const names: Record<string, string> = { [ME]: "Sample Staff", [OTHER]: "Sample Trainer" };
  const rateOn = (u: string, d: string) => s.rates.filter((r) => r.userId === u && r.from <= d).sort((a, b) => a.from.localeCompare(b.from)).pop()?.hourlyCost ?? null;
  const months_ = new Map<string, MonthRow>();
  const groups = new Map<string, GroupRow>();
  const people = new Map<string, PersonRow>();
  const add = (row: Sum, m: number, rate: number | null) => {
    row.minutes += m;
    if (rate === null) row.uncostedMinutes += m;
    else row.cost = Math.round((row.cost + (m * rate) / 60) * 100) / 100;
  };
  for (const x of s.entries) {
    if (x.minutes === null || x.workedOn < from || x.workedOn > to) continue;
    const r = rateOn(x.owner, x.workedOn);
    const mk = `${x.workedOn.slice(0, 7)}|${x.fn}`;
    if (!months_.has(mk)) months_.set(mk, { month: x.workedOn.slice(0, 7), fn: x.fn, minutes: 0, cost: 0, uncostedMinutes: 0 });
    add(months_.get(mk)!, x.minutes, r);
    const gk = `${x.activity}|${x.program}`;
    if (!groups.has(gk)) groups.set(gk, { activity: x.activity, program: x.program, fn: x.fn, minutes: 0, cost: 0, uncostedMinutes: 0 });
    add(groups.get(gk)!, x.minutes, r);
    if (!people.has(x.owner)) people.set(x.owner, { userId: x.owner, name: names[x.owner] ?? "Staff member", minutes: 0, cost: 0, uncostedMinutes: 0 });
    add(people.get(x.owner)!, x.minutes, r);
  }
  return {
    asOf: new Date().toISOString(), from, to, monthsBack: months, truncated: false,
    months: [...months_.values()], groups: [...groups.values()], people: [...people.values()],
    rates: Object.entries(names).map(([userId, name]) => ({
      userId, name, current: rateOn(userId, to),
      history: s.rates.filter((r) => r.userId === userId).sort((a, b) => b.from.localeCompare(a.from)).map((r) => ({ id: r.id, hourlyCost: r.hourlyCost, from: r.from })),
    })),
  };
}

function mockId(): string {
  const s = mockStore();
  s.n++;
  return `a0TSAMPLE${String(s.n).padStart(7, "0")}`;
}

/** A new sample entry, once for each press of Save. */
const mockAdd = (key: string | null, make: () => MockEntry): TimeEntry =>
  mockEntryOut(sampleOnce("time", key, () => { const x = make(); mockStore().entries.push(x); return x; }));

// ── routes ───────────────────────────────────────────────────────────────────

const okId = (c: C) => (id: string) => isSfId(id) || (useMock(c.env, c.req.url) && SAMPLE_ID.test(id));

/** What went wrong, in the app's words: Salesforce's own code is passed on only when it is one the pages know. */
const KNOWN: Record<string, string> = { locked: "locked", running: "running", not_running: "not_running", bad_date: "bad_day", bad_user: "bad_rate_user" };
function timeError(c: C, e: unknown, dayCode = "bad_day") {
  if (e instanceof SalesforceError && e.apexCode && e.apexCode in KNOWN && (e.code === "bad_request" || e.message.endsWith("409"))) {
    const code = e.apexCode === "bad_date" ? dayCode : KNOWN[e.apexCode];
    return c.json({ error: code }, e.code === "bad_request" ? 400 : 409);
  }
  return handleSfError(c, e);
}

async function log(c: C, action: string, outcome: "ok" | "error", recordId: string | null, detail?: string) {
  const s = c.get("session");
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
}

function call<T = unknown>(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown): Promise<T> {
  return apex<T>(c.env, c.get("session") as StaffSession, method, path, query, body, BASE);
}

/** Under a shared login each person has only their own time. Salesforce runs one timer for each login, so one that is somebody else's is said, not shown. */
async function own(c: C, d: MyTime): Promise<MyTime> {
  const mine = await timeOf(c.env, c.get("session"), [...d.entries, ...(d.running ? [d.running] : [])].map((e) => e.id));
  const running = d.running && mine.get(d.running.id) ? d.running : null;
  return { ...d, entries: d.entries.filter((e) => mine.get(e.id)), running, ...(d.running && !running ? { othersTimer: true } : {}) };
}
const isOwn = async (c: C, id: string): Promise<boolean> => (await timeOf(c.env, c.get("session"), [id])).get(id) === true;
/** A new entry, marked as this person's. */
async function made(c: C, entry: TimeEntry) {
  await keepTime(c.env, c.get("session"), entry.id);
  return c.json({ entry });
}

/** GET /api/time?from=&to= — your own time on those days (this week by default). */
timeStaff.get("/", async (c) => {
  const today = todayEt();
  const from = c.req.query("from") ?? weekStart(today);
  // Checked before the week's last day is worked out from it: six days can't be added to a day that doesn't exist.
  if (!isDay(from)) return c.json({ error: "bad_request" }, 400);
  const to = c.req.query("to") ?? addDays(from, 6);
  if (!isDay(to) || to < from || daysBetween(from, to) > MAX_RANGE_DAYS) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(await own(c, mockMine(from, to)));
  try {
    return c.json(await own(c, cleanMine(await call(c, "GET", "/mine", { from, to }), from, to)));
  } catch (e) {
    return timeError(c, e);
  }
});

timeStaff.post("/save", requireAppWrite, async (c) => {
  const r = checkEntry(await jsonObject(c), todayEt(), okId(c));
  if (!r.ok) return c.json({ error: r.error }, 400);
  const v = r.value, key = v.id ? null : saveKey(c);
  if (v.id && !(await isOwn(c, v.id))) return c.json({ error: "not_found" }, 404);
  if (useMock(c.env, c.req.url)) {
    const s = mockStore();
    const fn = functionOf(v.activity, v.program);
    if (v.id) {
      const x = s.entries.find((e) => e.id === v.id && e.owner === ME);
      if (!x) return c.json({ error: "not_found" }, 404);
      if (x.minutes === null) return c.json({ error: "running" }, 400);
      Object.assign(x, { workedOn: v.workedOn, minutes: v.minutes, activity: v.activity, program: v.program, fn, note: v.note });
      return c.json({ entry: mockEntryOut(x) });
    }
    return made(c, mockAdd(key, () => ({ owner: ME, id: mockId(), workedOn: v.workedOn, minutes: v.minutes, startedAt: null, activity: v.activity as TimeEntry["activity"],
      program: v.program as TimeEntry["program"], fn, note: v.note, personId: null, personName: null, source: "Entered", locked: false })));
  }
  try {
    const entry = cleanEntry(obj(obj(await call(c, "POST", "/save", undefined, { ...v, note: v.note || null, ...(key ? { key } : {}) })).entry));
    if (!entry) return c.json({ error: "salesforce_unavailable" }, 502);
    await log(c, "time.save", "ok", entry.id, v.id ? "changed" : "added");
    return v.id ? c.json({ entry }) : made(c, entry);
  } catch (e) {
    await log(c, "time.save", "error", v.id ?? null, e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return timeError(c, e);
  }
});

timeStaff.post("/delete", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !only(b, ["id"]) || typeof b.id !== "string" || !okId(c)(b.id)) return c.json({ error: "bad_request" }, 400);
  const id = b.id;
  if (!(await isOwn(c, id))) return c.json({ error: "not_found" }, 404);
  if (useMock(c.env, c.req.url)) {
    const s = mockStore();
    const i = s.entries.findIndex((e) => e.id === id && e.owner === ME);
    if (i < 0) return c.json({ error: "not_found" }, 404);
    s.entries.splice(i, 1);
    return c.json({ ok: true });
  }
  try {
    await call(c, "POST", "/delete", undefined, { id });
    await log(c, "time.delete", "ok", id);
    return c.json({ ok: true });
  } catch (e) {
    await log(c, "time.delete", "error", id, e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return timeError(c, e);
  }
});

timeStaff.post("/start", requireAppWrite, async (c) => {
  const r = checkStart(await jsonObject(c));
  if (!r.ok) return c.json({ error: r.error }, 400);
  const v = r.value;
  if (useMock(c.env, c.req.url)) {
    const s = mockStore();
    if (s.entries.some((e) => e.owner === ME && e.minutes === null)) return c.json({ error: "running" }, 409);
    const x: MockEntry = { owner: ME, id: mockId(), workedOn: todayEt(), minutes: null, startedAt: new Date().toISOString(), activity: v.activity as TimeEntry["activity"],
      program: v.program as TimeEntry["program"], fn: functionOf(v.activity, v.program), note: v.note, personId: null, personName: null, source: "Timer", locked: false };
    s.entries.push(x);
    return made(c, mockEntryOut(x));
  }
  try {
    const entry = cleanEntry(obj(obj(await call(c, "POST", "/start", undefined, { ...v, note: v.note || null })).entry));
    if (!entry) return c.json({ error: "salesforce_unavailable" }, 502);
    await log(c, "time.timer", "ok", entry.id, "started");
    return made(c, entry);
  } catch (e) {
    return timeError(c, e);
  }
});

timeStaff.post("/stop", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !only(b, ["id"]) || typeof b.id !== "string" || !okId(c)(b.id)) return c.json({ error: "bad_request" }, 400);
  const id = b.id;
  if (!(await isOwn(c, id))) return c.json({ error: "not_found" }, 404);
  if (useMock(c.env, c.req.url)) {
    const x = mockStore().entries.find((e) => e.id === id && e.owner === ME);
    if (!x) return c.json({ error: "not_found" }, 404);
    if (x.minutes !== null || !x.startedAt) return c.json({ error: "not_running" }, 409);
    const raw = (Date.now() - Date.parse(x.startedAt)) / 60_000;
    x.minutes = Math.max(1, Math.min(MAX_MINUTES, Math.round(raw)));
    return c.json({ entry: mockEntryOut(x), capped: raw > MAX_MINUTES });
  }
  try {
    const r = obj(await call(c, "POST", "/stop", undefined, { id }));
    const entry = cleanEntry(obj(r.entry));
    if (!entry) return c.json({ error: "salesforce_unavailable" }, 502);
    await log(c, "time.timer", "ok", id, "stopped");
    return c.json({ entry, capped: r.capped === true });
  } catch (e) {
    return timeError(c, e);
  }
});

/** "How long did that take?" after recording outreach: the person and program come from the outreach record in Salesforce. */
timeStaff.post("/outreach", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !only(b, ["outreachId", "minutes"]) || typeof b.outreachId !== "string") return c.json({ error: "bad_request" }, 400);
  const outreachId = b.outreachId, key = saveKey(c);
  const mockMode = useMock(c.env, c.req.url);
  if (!(isSfId(outreachId) || (mockMode && /^a0XSAMPLE[0-9]{7}$/.test(outreachId)))) return c.json({ error: "bad_request" }, 400);
  if (typeof b.minutes !== "number" || !Number.isInteger(b.minutes) || b.minutes < 1 || b.minutes > OUTREACH_MAX_MINUTES) return c.json({ error: "bad_minutes" }, 400);
  if (mockMode) {
    const minutes = b.minutes;
    return made(c, mockAdd(key, () => ({ owner: ME, id: mockId(), workedOn: todayEt(), minutes, startedAt: null, activity: "Outreach and follow-up", program: "Resiliency",
      fn: "Program services", note: "", personId: "003SAMPLE0000001", personName: "Sample Member", source: "After outreach", locked: false })));
  }
  try {
    const entry = cleanEntry(obj(obj(await call(c, "POST", "/outreach", undefined, { outreachId, minutes: b.minutes, ...(key ? { key } : {}) })).entry));
    if (!entry) return c.json({ error: "salesforce_unavailable" }, 502);
    await log(c, "time.save", "ok", entry.id, "after-outreach");
    return made(c, entry);
  } catch (e) {
    await log(c, "time.save", "error", outreachId, e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return timeError(c, e);
  }
});

// ── super admins ─────────────────────────────────────────────────────────────

timeStaff.get("/spending", async (c) => {
  const m = Number(c.req.query("months") ?? "12");
  if (!(SPENDING_MONTHS as readonly number[]).includes(m)) return c.json({ error: "bad_request" }, 400);
  const months = m as SpendingMonths;
  if (useMock(c.env, c.req.url)) return c.json(mockSpending(months));
  try {
    return c.json(cleanSpending(await call(c, "GET", "/spending", { months: String(months) }), months));
  } catch (e) {
    return timeError(c, e);
  }
});

timeStaff.post("/rate", requireAppWrite, async (c) => {
  const r = checkRate(await jsonObject(c), todayEt());
  if (!r.ok) return c.json({ error: r.error }, 400);
  const v = r.value;
  if (useMock(c.env, c.req.url)) {
    const s = mockStore();
    const same = s.rates.find((x) => x.userId === v.userId && x.from === v.effectiveFrom);
    if (same) same.hourlyCost = v.hourlyCost;
    else s.rates.push({ id: mockId(), userId: v.userId, hourlyCost: v.hourlyCost, from: v.effectiveFrom });
    return c.json({ ok: true });
  }
  try {
    await call(c, "POST", "/rate", undefined, v);
    // Whose cost was set, never the amount.
    await log(c, "time.rate", "ok", v.userId, "set");
    return c.json({ ok: true });
  } catch (e) {
    await log(c, "time.rate", "error", v.userId, e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return timeError(c, e, "bad_rate_day");
  }
});

timeStaff.post("/rate-delete", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !only(b, ["id"]) || typeof b.id !== "string" || !okId(c)(b.id)) return c.json({ error: "bad_request" }, 400);
  const id = b.id;
  if (useMock(c.env, c.req.url)) {
    const s = mockStore();
    const i = s.rates.findIndex((x) => x.id === id);
    if (i < 0) return c.json({ error: "not_found" }, 404);
    s.rates.splice(i, 1);
    return c.json({ ok: true });
  }
  try {
    await call(c, "POST", "/rate-delete", undefined, { id });
    await log(c, "time.rate", "ok", id, "deleted");
    return c.json({ ok: true });
  } catch (e) {
    return timeError(c, e);
  }
});
