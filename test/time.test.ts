// Staff time (My time) and Spending: shaping, checks, sums, and the routes as the signed-in staff user.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { checkEntry, checkRate, checkStart, cleanEntry, cleanMine, cleanSpending, todayEt } from "../worker/time";
import {
  addDays, cleanNote, duration, firstMonth, functionOf, lockedDay, monthList, monthlyPace, shares, shownMonths, total, weekStart,
  type MonthRow,
} from "../src/lib/time";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const OTHER = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ENTRY = "a2TWK0000000AAAAAA";
const OUTREACH = "a1OWK0000000AAAAAA";
const PERSON = "003WK0000000AAAAAA";
const okId = (id: string) => /^[A-Za-z0-9]{18}$/.test(id);

const sfEntry = (over: Record<string, unknown> = {}) => ({
  id: ENTRY, workedOn: "2026-12-21", minutes: 45, startedAt: null, activity: "Outreach and follow-up", program: "Resiliency",
  function: "Program services", note: "Calls", personId: null, personName: null, outreachId: null, source: "Entered", locked: false, ...over,
});

describe("sums and rules shared with Salesforce", () => {
  it("puts each activity in its Form 990 group, as WCF_TimeEntries does", () => {
    expect(functionOf("Grants", "Service Dog")).toBe("Fundraising");
    expect(functionOf("Donors and fundraising", "General")).toBe("Fundraising");
    expect(functionOf("Systems and technology", "Resiliency")).toBe("Management and general");
    expect(functionOf("Staff training and meetings", "Service Dog")).toBe("Program services");
    expect(functionOf("Other", "General")).toBe("Management and general");
    expect(functionOf("Dog training and placements", "General")).toBe("Program services");
  });

  it("works out weeks, the 14-day lock and plain durations", () => {
    expect(weekStart("2026-12-21")).toBe("2026-12-21"); // a Monday
    expect(weekStart("2026-12-27")).toBe("2026-12-21"); // the Sunday after
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
    expect(lockedDay("2026-12-07", "2026-12-21")).toBe(false);
    expect(lockedDay("2026-12-06", "2026-12-21")).toBe(true);
    expect([duration(5), duration(60), duration(90), duration(960)]).toEqual(["5 min", "1 h", "1 h 30 min", "16 h"]);
    expect(cleanNote("  Calls\n\tand  texts ")).toBe("Calls and texts");
    expect(cleanNote(undefined)).toBe("");
    expect(cleanNote("x".repeat(256))).toBeNull();
    expect(cleanNote(7)).toBeNull();
  });

  it("lists months, keeps the pace to whole months and shares that add to 100", () => {
    expect(monthList("2026-11-01", "2027-02-10")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    const row = (month: string, fn: MonthRow["fn"], cost: number): MonthRow => ({ month, fn, cost, minutes: 60, uncostedMinutes: 0 });
    const rows = [row("2026-09", "Program services", 300), row("2026-10", "Program services", 300), row("2026-11", "Fundraising", 300), row("2026-12", "Program services", 9999)];
    expect(monthlyPace(rows, "2026-07-01", "2026-12-21")).toEqual({ perMonth: 300, months: 3 }); // Sep, Oct, Nov; December is in progress
    expect(monthlyPace(rows, "2026-10-01", "2026-12-21")).toEqual({ perMonth: 300, months: 2 }); // the period starts in October
    // Logging started in November: months before it aren't counted as $0, and the month in progress never is.
    const fresh = [row("2026-11", "Program services", 120), row("2026-12", "Program services", 50)];
    expect(firstMonth(fresh)).toBe("2026-11");
    expect(shownMonths(fresh, "2026-01-01", "2026-12-21")).toEqual(["2026-11", "2026-12"]);
    expect(monthlyPace(fresh, "2026-01-01", "2026-12-21")).toEqual({ perMonth: 120, months: 1 });
    expect(monthlyPace([row("2026-12", "Fundraising", 80)], "2026-01-01", "2026-12-21")).toBeNull();
    expect(monthlyPace([], "2026-01-01", "2026-12-21")).toBeNull();
    expect(shownMonths([], "2026-01-01", "2026-12-21")).toEqual([]);
    const s = shares([row("2026-12", "Program services", 1), row("2026-12", "Management and general", 1), row("2026-12", "Fundraising", 1)]);
    expect(s["Program services"] + s["Management and general"] + s.Fundraising).toBe(100);
    expect(total(rows)).toEqual({ minutes: 240, cost: 10899, uncostedMinutes: 0 });
  });
});

describe("checking what the page sends", () => {
  const today = "2026-12-21";
  const good = { workedOn: today, minutes: 30, activity: "Grants", program: "General", note: " Draft " };

  it("takes an entry with only its own fields", () => {
    expect(checkEntry(good, today, okId)).toEqual({ ok: true, value: { workedOn: today, minutes: 30, activity: "Grants", program: "General", note: "Draft" } });
    expect(checkEntry({ ...good, id: ENTRY }, today, okId)).toMatchObject({ ok: true, value: { id: ENTRY } });
    // Whose time it is comes from the sign-in, never the page.
    for (const extra of [{ ownerId: OTHER }, { personId: PERSON }, { function: "Fundraising" }]) expect(checkEntry({ ...good, ...extra }, today, okId).ok).toBe(false);
  });

  it("refuses bad days, lengths, lists and notes", () => {
    const bad = (over: Record<string, unknown>) => checkEntry({ ...good, ...over }, today, okId);
    expect(bad({ workedOn: "2026-02-30" })).toEqual({ ok: false, error: "bad_day" });
    expect(bad({ workedOn: "2026-12-23" })).toEqual({ ok: false, error: "bad_day" });
    expect(bad({ workedOn: "2022-12-21" })).toEqual({ ok: false, error: "bad_day" });
    expect(bad({ workedOn: "2026-12-22" }).ok).toBe(true); // a day ahead: someone west of Eastern near midnight; Salesforce decides
    for (const minutes of [0, 961, 30.5, "30", null]) expect(bad({ minutes })).toEqual({ ok: false, error: "bad_minutes" });
    expect(bad({ activity: "Napping" }).ok).toBe(false);
    expect(bad({ program: "resiliency" }).ok).toBe(false);
    expect(bad({ note: "x".repeat(256) })).toEqual({ ok: false, error: "bad_note" });
    expect(bad({ id: "nope" }).ok).toBe(false);
    expect(checkEntry(null, today, okId).ok).toBe(false);
    expect(checkStart({ activity: "Grants", program: "General" })).toEqual({ ok: true, value: { activity: "Grants", program: "General", note: "" } });
    expect(checkStart({ activity: "Grants", program: "General", startedAt: "2026-01-01" }).ok).toBe(false);
  });

  it("takes an hourly cost in dollars and cents for a staff user", () => {
    const r = { userId: STAFF, hourlyCost: 31.5, effectiveFrom: "2026-12-01" };
    expect(checkRate(r, "2026-12-21")).toEqual({ ok: true, value: r });
    expect(checkRate({ ...r, hourlyCost: 31.555 }, "2026-12-21")).toEqual({ ok: false, error: "bad_amount" });
    expect(checkRate({ ...r, hourlyCost: -1 }, "2026-12-21")).toEqual({ ok: false, error: "bad_amount" });
    expect(checkRate({ ...r, hourlyCost: 1000.01 }, "2026-12-21")).toEqual({ ok: false, error: "bad_amount" });
    expect(checkRate({ ...r, effectiveFrom: "2019-12-31" }, "2026-12-21")).toEqual({ ok: false, error: "bad_rate_day" });
    expect(checkRate({ ...r, effectiveFrom: "2027-12-23" }, "2026-12-21")).toEqual({ ok: false, error: "bad_rate_day" });
    expect(checkRate({ ...r, userId: PERSON }, "2026-12-21").ok).toBe(false);
    expect(checkRate({ ...r, note: "x" }, "2026-12-21").ok).toBe(false);
  });
});

describe("shaping Salesforce's answers", () => {
  it("keeps an entry's own fields and drops anything else", () => {
    const e = cleanEntry({ ...sfEntry({ personId: PERSON, personName: "Ann Example" }), ownerId: OTHER, cost: 99, rate: 30 })!;
    expect(e).toEqual({
      id: ENTRY, workedOn: "2026-12-21", minutes: 45, startedAt: null, activity: "Outreach and follow-up", program: "Resiliency", fn: "Program services",
      note: "Calls", personId: PERSON, personName: "Ann Example", source: "Entered", locked: false,
    });
    expect(cleanEntry(sfEntry({ activity: "Napping" }))).toBeNull();
    expect(cleanEntry(sfEntry({ minutes: null }))).toBeNull(); // no minutes and no timer start
    expect(cleanEntry(sfEntry({ minutes: null, startedAt: "2026-12-21T14:00:00Z" }))?.minutes).toBeNull();
  });

  it("shows a running timer apart from the list, and never the other way round", () => {
    const m = cleanMine({
      asOf: "2026-12-21T20:00:00.000Z", today: "2026-12-21", lockDays: 14, spendingAdmin: false,
      running: sfEntry({ minutes: 30 }), entries: [sfEntry(), sfEntry({ minutes: null, startedAt: "2026-12-21T14:00:00Z" }), { id: "x" }],
    }, "2026-12-21", "2026-12-27");
    expect(m.running).toBeNull();
    expect(m.entries.map((e) => e.id)).toEqual([ENTRY]);
    expect(m.spendingAdmin).toBe(false);
  });

  it("re-shapes spending, row by row", () => {
    const s = cleanSpending({
      asOf: "2026-12-21T20:00:00.000Z", from: "2026-07-01", to: "2026-12-21", truncated: false, extra: "x",
      months: [{ month: "2026-12", function: "Fundraising", minutes: 30, cost: 15.004, uncostedMinutes: 0 }, { month: "2026-13", function: "Fundraising" }],
      groups: [{ activity: "Grants", program: "General", function: "Program services", minutes: 30, cost: 15, uncostedMinutes: 0, notes: "x" }],
      people: [{ userId: STAFF, name: "Pat Staff", minutes: 30, cost: 15, uncostedMinutes: 0, email: "pat@example.org" }, { userId: "bad" }],
      rates: [{ userId: STAFF, name: "Pat Staff", current: 30, history: [{ id: "a2SWK0000000AAAAAA", hourlyCost: 30, from: "2026-01-01", by: "x" }] }],
    }, 6);
    expect(s.months).toEqual([{ month: "2026-12", fn: "Fundraising", minutes: 30, cost: 15, uncostedMinutes: 0 }]);
    expect(s.groups[0].fn).toBe("Fundraising"); // worked out here, not taken from the answer
    expect(s.people).toEqual([{ userId: STAFF, name: "Pat Staff", minutes: 30, cost: 15, uncostedMinutes: 0 }]);
    expect(JSON.stringify(s)).not.toMatch(/extra|notes|email|"by"/);
  });
});

describe("routes, as the signed-in staff user", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let answer: { status: number; body: unknown } | null = null;
  let posted: { path: string; body: unknown }[] = [];
  function salesforce() {
    posted = [];
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (!u.pathname.startsWith("/services/apexrest/wcfapptime/v1/")) return undefined;
      const path = u.pathname.slice("/services/apexrest/wcfapptime/v1".length);
      if (init?.method === "POST") posted.push({ path, body: JSON.parse(String(init.body)) });
      if (answer) return json(answer.body, answer.status);
      if (path === "/mine") return json({ asOf: "2026-12-21T20:00:00.000Z", today: "2026-12-21", lockDays: 14, spendingAdmin: false, running: null, entries: [sfEntry()] });
      if (path === "/spending") return json({ asOf: "2026-12-21T20:00:00.000Z", from: "2026-07-01", to: "2026-12-21", months: [], groups: [], people: [], rates: [] });
      if (path === "/rate" || path === "/delete" || path === "/rate-delete") return json({ ok: true });
      return json({ entry: sfEntry({ minutes: 30 }), capped: false });
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  const post = (cookie: string, path: string, body: unknown, write = true) =>
    call(e, `${APP}/api/time${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });

  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    answer = null;
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks Salesforce for this week's time as the user", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/time?from=2026-12-21&to=2026-12-27`, { cookie });
    expect(r.status).toBe(200);
    const body = await r.json<{ entries: unknown[]; from: string }>();
    expect(body.entries).toHaveLength(1);
    const asked = new URL(seen.find((s) => s.url.includes("/wcfapptime/v1/mine"))!.url);
    expect([asked.searchParams.get("from"), asked.searchParams.get("to")]).toEqual(["2026-12-21", "2026-12-27"]);
    expect(seen.filter((s) => s.url.includes("/wcfapptime/")).every((s) => s.auth === "Bearer access-1")).toBe(true);
    // No more than about two months at once, and real days only.
    for (const q of ["from=2026-10-01&to=2026-12-21", "from=2026-12-21&to=2026-12-20", "from=2026-02-30&to=2026-03-01"]) {
      expect((await call(e, `${APP}/api/time?${q}`, { cookie })).status).toBe(400);
    }
  });

  // The page's half (its address takes only a real day) is in test/back-button.test.ts, the one test that may load the router.
  it("a week that starts on a day that doesn't exist is turned away", async () => {
    salesforce();
    const cookie = await staff();
    // With no last day given, the Worker works it out from the first: that must not be tried on a day that isn't one.
    for (const q of ["from=2026-13-45", "from=2026-02-30", "from=abc"]) {
      expect((await call(e, `${APP}/api/time?${q}`, { cookie })).status, q).toBe(400);
    }
  });

  it("saves only the entry's own fields and logs what was done, never minutes or notes", async () => {
    salesforce();
    const cookie = await staff();
    const today = todayEt();
    const r = await post(cookie, "/save", { workedOn: today, minutes: 30, activity: "Grants", program: "General", note: "Grant report" });
    expect(r.status).toBe(200);
    expect(posted).toEqual([{ path: "/save", body: { workedOn: today, minutes: 30, activity: "Grants", program: "General", note: "Grant report" } }]);
    await post(cookie, "/outreach", { outreachId: OUTREACH, minutes: 15 });
    expect(posted[1]).toEqual({ path: "/outreach", body: { outreachId: OUTREACH, minutes: 15 } });
    await post(cookie, "/delete", { id: ENTRY });
    const log = await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'time.%' ORDER BY id").all();
    expect(log.results).toEqual([
      { action: "time.save", record_id: ENTRY, outcome: "ok", detail: "added" },
      { action: "time.save", record_id: ENTRY, outcome: "ok", detail: "after-outreach" },
      { action: "time.delete", record_id: ENTRY, outcome: "ok", detail: null },
    ]);
    expect(JSON.stringify(log.results)).not.toMatch(/Grant report|30|15/);
  });

  it("passes on which press of Save new time belongs to, and none for a change", async () => {
    salesforce();
    const cookie = await staff();
    const entry = { workedOn: todayEt(), minutes: 30, activity: "Grants", program: "General", note: "" }, key = "press-0000000000000001";
    const send = (path: string, body: unknown) => call(e, `${APP}/api/time${path}`, { cookie, method: "POST", write: true, body: JSON.stringify(body), headers: { "X-WCF-Save": key } });
    for (const [path, body] of [["/save", entry], ["/outreach", { outreachId: OUTREACH, minutes: 15 }], ["/save", { ...entry, id: ENTRY }]] as const) expect((await send(path, body)).status).toBe(200);
    expect(posted.map((p) => (p.body as { key?: string }).key)).toEqual([key, key, undefined]);
  });

  it("refuses other people's fields, a missing write header and no sign-in", async () => {
    salesforce();
    const cookie = await staff();
    const today = todayEt();
    const entry = { workedOn: today, minutes: 30, activity: "Grants", program: "General" };
    expect((await post(cookie, "/save", { ...entry, ownerId: "005WK000000TEST2AA" })).status).toBe(400);
    expect((await post(cookie, "/save", entry, false)).status).toBe(403);
    expect((await post(cookie, "/outreach", { outreachId: OUTREACH, minutes: 481 })).status).toBe(400);
    expect((await post(cookie, "/outreach", { outreachId: OUTREACH, minutes: 5, personId: PERSON })).status).toBe(400);
    expect((await post(cookie, "/stop", { id: "x" })).status).toBe(400);
    expect(posted).toEqual([]);
    for (const p of ["", "/spending?months=6"]) expect((await call(e, `${APP}/api/time${p}`)).status).toBe(401);
    expect((await post("", "/save", entry)).status).toBe(401);
  });

  it("passes on the rules Salesforce applied: locked, a timer already running", async () => {
    salesforce();
    const cookie = await staff();
    answer = { status: 400, body: { error: "locked" } };
    const r = await post(cookie, "/save", { id: ENTRY, workedOn: todayEt(), minutes: 30, activity: "Grants", program: "General" });
    expect([r.status, await r.json()]).toEqual([400, { error: "locked" }]);
    const log = await env.DB.prepare("SELECT outcome, detail FROM audit_log WHERE action = 'time.save'").first();
    expect(log).toEqual({ outcome: "error", detail: "locked" });
    answer = { status: 409, body: { error: "running" } };
    const s = await post(cookie, "/start", { activity: "Grants", program: "General" });
    expect([s.status, await s.json()]).toEqual([409, { error: "running" }]);
    // An unknown code from Salesforce isn't passed on as is.
    answer = { status: 400, body: { error: "something_new" } };
    const u = await post(cookie, "/start", { activity: "Grants", program: "General" });
    expect([u.status, await u.json()]).toEqual([400, { error: "rejected" }]);
  });

  it("spending: Salesforce decides who is a super admin, and a cost change is logged without the amount", async () => {
    salesforce();
    const cookie = await staff();
    expect((await call(e, `${APP}/api/time/spending?months=7`, { cookie })).status).toBe(400);
    const ok = await call(e, `${APP}/api/time/spending?months=18`, { cookie });
    expect(ok.status).toBe(200);
    expect((await ok.json<{ monthsBack: number }>()).monthsBack).toBe(18);
    const r = await post(cookie, "/rate", { userId: OTHER, hourlyCost: 42.25, effectiveFrom: todayEt() });
    expect(r.status).toBe(200);
    const log = await env.DB.prepare("SELECT action, record_id, detail FROM audit_log WHERE action = 'time.rate'").all();
    expect(log.results).toEqual([{ action: "time.rate", record_id: OTHER, detail: "set" }]);
    expect(JSON.stringify(log.results)).not.toContain("42");
    answer = { status: 403, body: { error: "forbidden" } };
    const no = await call(e, `${APP}/api/time/spending?months=6`, { cookie });
    expect([no.status, await no.json()]).toEqual([403, { error: "forbidden" }]);
  });

  it("works with sample data on localhost: log, change, timer, after outreach, spending, hourly cost", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const p = (path: string, body: unknown) => call(m, `${LOCAL}/api/time${path}`, { cookie, method: "POST", write: true, body: JSON.stringify(body) });
    const today = todayEt();
    const week = await (await call(m, `${LOCAL}/api/time`, { cookie })).json<{ from: string; spendingAdmin: boolean; entries: { id: string }[] }>();
    expect(week.from).toBe(weekStart(today));
    expect(week.spendingAdmin).toBe(true);
    const added = await (await p("/save", { workedOn: today, minutes: 20, activity: "Grants", program: "General" })).json<{ entry: { id: string } }>();
    expect((await p("/save", { id: added.entry.id, workedOn: today, minutes: 25, activity: "Grants", program: "General" })).status).toBe(200);
    const started = await p("/start", { activity: "Classes and sessions", program: "Resiliency" });
    const timer = await started.json<{ entry: { id: string } }>();
    if (started.status === 200) {
      expect((await p("/start", { activity: "Grants", program: "General" })).status).toBe(409);
      const stopped = await (await p("/stop", { id: timer.entry.id })).json<{ entry: { minutes: number } }>();
      expect(stopped.entry.minutes).toBe(1);
    }
    expect((await p("/outreach", { outreachId: "a0XSAMPLE0000001", minutes: 10 })).status).toBe(200);
    expect((await p("/delete", { id: added.entry.id })).status).toBe(200);
    const s = await (await call(m, `${LOCAL}/api/time/spending?months=6`, { cookie })).json<{ people: unknown[]; rates: { userId: string }[] }>();
    expect(s.people.length).toBeGreaterThan(0);
    expect((await p("/rate", { userId: s.rates[1].userId, hourlyCost: 28, effectiveFrom: addDays(today, -300) })).status).toBe(200);
  });
});
