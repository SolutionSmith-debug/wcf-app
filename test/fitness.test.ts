// The Fitness page, staff side and shared rules. Salesforce (WCF_AppFitness) decides who gets an answer; these tests cover
// what the Worker lets through, what it passes on, what it writes in the activity log and what it never does. The member
// side's own-record tests are in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { shapeShared } from "../worker/fitness-staff";
import { NO_WORDS, SHARE_TERMS, challengeProgress, challengeState, fitnessWeeks, itemProblems, sharedChange, type FitnessWords, type SharedLogs } from "../src/lib/fitness";
import { roleInfo } from "../src/lib/staff-access";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com", BASE = "/services/apexrest/wcffitness/v1";
const ID = "a5IWK0000000W1AAAA", V = "0123456789abcdef", PERSON = "003WK0000000AAAAAA";
const WORKOUT: FitnessWords = { ...NO_WORDS, kind: "Workout", title: "Twenty", about: "Twenty minutes.", activity: "Strength", minutes: 20, level: "Easy", needs: [], steps: ["Warm up", "Work"] };
const CHALLENGE: FitnessWords = { ...WORKOUT, kind: "Challenge", activity: null, minutes: null, level: null, steps: [], goalType: "Days", goal: 3, starts: "2026-12-01", ends: "2026-12-20" };
const PROGRAM: FitnessWords = { ...WORKOUT, kind: "Program", title: "Two days", plan: "Week 1\nDay 1: Lower\nBack squat | 3 | 5 | RPE 7" };
const EXERCISE: FitnessWords = { ...NO_WORDS, kind: "Exercise", title: "Back squat", about: "Legs.", steps: ["Sit down", "Stand up"], watch: ["Use the safety bars"], swap: "Goblet squat", video: "abcdefghijk", also: ["Squat"] };
const sfItem = { ...WORKOUT, id: ID, version: V, shown: true, shownOn: "2026-12-22T15:00:00Z", shownBy: "Pat Staff", used: false, createdById: PAT };

describe("the rules both sides use", () => {
  const log = [["2026-11-30", "Walking", 60], ["2026-12-01", "Walking", 20], ["2026-12-01", "Running", 10], ["2026-12-20", "Walking", 30], ["2026-12-21", "Walking", 99]].map(([date, activity, minutes]) => ({ date: date as string, activity: activity as string, minutes: minutes as number }));

  it("counts a challenge from the member's own log, within its dates, first and last day included", () => {
    expect(challengeProgress(CHALLENGE, log)).toEqual({ done: 2, goal: 3, met: false });
    expect(challengeProgress({ ...CHALLENGE, goalType: "Workouts" }, log)).toEqual({ done: 3, goal: 3, met: true });
    expect(challengeProgress({ ...CHALLENGE, goalType: "Minutes", goal: 50, activity: "Walking" }, log)).toEqual({ done: 50, goal: 50, met: true });
    expect(["2026-11-30", "2026-12-01", "2026-12-20", "2026-12-21"].map((d) => challengeState(CHALLENGE, d))).toEqual(["soon", "now", "now", "over"]);
  });

  it("adds weeks up by day, so two workouts on one day are one day", () => {
    expect(fitnessWeeks(log, "2026-12-02", 2)).toEqual([{ start: "2026-11-30", minutes: 90, days: 2 }, { start: "2026-11-23", minutes: 0, days: 0 }]);
  });

  it("calls a log quiet after 14 days, and lighter only against four full weeks they shared", () => {
    const today = "2026-12-23", starts = ["2026-12-21", "2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16"];
    const weeks = (last: number) => starts.map((start, i) => ({ start, minutes: i === 1 ? last : i === 0 ? 0 : 100, days: 2 }));
    expect(sharedChange({ since: "2026-11-01", lastOn: "2026-12-09", weeks: weeks(100) }, today)).toBe("quiet");
    expect(sharedChange({ since: "2026-11-01", lastOn: "2026-12-10", weeks: weeks(100) }, today)).toBeNull();
    expect(sharedChange({ since: "2026-11-01", lastOn: "2026-12-15", weeks: weeks(49) }, today)).toBe("less");
    expect(sharedChange({ since: "2026-11-01", lastOn: "2026-12-15", weeks: weeks(50) }, today)).toBeNull();
    expect(sharedChange({ since: "2026-11-17", lastOn: "2026-12-15", weeks: weeks(0) }, today)).toBeNull();
    expect(sharedChange({ since: "2026-12-20", lastOn: null, weeks: weeks(0).slice(0, 2) }, today)).toBeNull();
  });

  it("says what is missing before something is saved", () => {
    expect(itemProblems(WORKOUT)).toEqual([]);
    expect(itemProblems(CHALLENGE)).toEqual([]);
    expect(itemProblems(PROGRAM)).toEqual([]);
    expect(itemProblems(EXERCISE)).toEqual([]);
    expect(itemProblems({ ...PROGRAM, plan: "Back squat" }).length).toBeGreaterThan(0);
    expect(itemProblems({ ...EXERCISE, video: "?" }).length).toBeGreaterThan(0);
    expect(itemProblems({ ...WORKOUT, title: "", minutes: 0, level: null, steps: [] })).toHaveLength(4);
    expect(itemProblems({ ...CHALLENGE, ends: "2026-11-01" })).toEqual(["The last day can't be before the first day."]);
    expect(itemProblems({ ...CHALLENGE, ends: "2027-03-01" })).toEqual(["Keep it to 62 days or fewer."]);
    expect(itemProblems({ ...CHALLENGE, goal: 21 })).toEqual(["The goal has more days than the challenge."]);
  });
});

describe("the staff page", () => {
  let e: ReturnType<typeof makeEnv>, cookie = "", seen: Seen[], answer: (path: string) => Response;
  const get = (p: string) => call(e, `${APP}/api/fitness${p}`, { cookie });
  const post = (p: string, body: unknown, write = true) => call(e, `${APP}/api/fitness${p}`, { cookie, write, method: "POST", body: JSON.stringify(body) });
  const asked = () => seen.filter((s) => s.url.includes(BASE));
  const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'fitness.%'").all()).results;

  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = (p) => (p === "items" ? json({ activities: ["Strength"], items: [sfItem] }) : json(sfItem));
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(`${BASE}/`) ? answer(u.pathname.slice(BASE.length + 1)) : undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${new URL(start.headers.get("location")!).searchParams.get("state")!}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs a sign-in, and a write needs the app's header", async () => {
    expect((await call(e, `${APP}/api/fitness/items`)).status).toBe(401);
    expect((await call(e, `${APP}/api/fitness/shared`)).status).toBe(401);
    expect((await post("/items", { id: null, version: null, ...WORKOUT }, false)).status).toBe(403);
    expect(asked()).toEqual([]);
  });

  it("reads the list re-shaped, and passes on Salesforce's no", async () => {
    const r = await (await get("/items")).json<{ items: Record<string, unknown>[] }>();
    expect(r.items).toEqual([{ ...WORKOUT, id: ID, version: V, shown: true, shownOn: "2026-12-22T15:00:00Z", shownBy: "Pat Staff", used: false }]);
    answer = () => json({ error: "forbidden" }, 403);
    expect((await get("/items")).status).toBe(403);
    expect((await get("/shared")).status).toBe(403);
    expect(await logged()).toEqual([{ action: "fitness.shared", record_id: null, outcome: "denied", detail: "looked at shared workout logs (forbidden)" }]);
  });

  it("saves only what belongs to its kind, and never logs the words", async () => {
    expect((await post("/items", { id: null, version: null, ...WORKOUT, title: "  Twenty\n", goal: 9, goalType: "Days", serves: 4 })).status).toBe(200);
    expect(JSON.parse(asked()[0].body!)).toEqual({ id: null, version: null, ...WORKOUT });
    for (const bad of [{ ...WORKOUT, steps: [] }, { ...WORKOUT, kind: "Diet" }, { ...WORKOUT, minutes: "20" }, { ...CHALLENGE, starts: "soon" }]) expect((await post("/items", { id: null, version: null, ...bad })).status).toBe(400);
    for (const bad of [{ ...WORKOUT, shown: true }, { ...WORKOUT, contact: PERSON }]) expect((await post("/items", { id: null, version: null, ...bad })).status).toBe(400);
    expect((await post("/items", { id: ID, version: null, ...WORKOUT })).status).toBe(400);
    expect((await post(`/items/${ID}/show`, { version: V })).status).toBe(200);
    expect((await post(`/items/${ID}/burn`, { version: V })).status).toBe(404);
    expect((await post(`/items/nope/show`, { version: V })).status).toBe(400);
    expect(asked()).toHaveLength(2);
    expect(await logged()).toEqual([{ action: "fitness.item", record_id: ID, outcome: "ok", detail: "add workout" }, { action: "fitness.item", record_id: ID, outcome: "ok", detail: "show" }]);
  });

  it("saves a lifting program and an exercise, and refuses a plan or a video address the app can't read", async () => {
    for (const i of [PROGRAM, EXERCISE]) expect((await post("/items", { id: null, version: null, ...i })).status).toBe(200);
    expect(asked().map((s) => JSON.parse(s.body!))).toEqual([PROGRAM, EXERCISE].map((i) => ({ id: null, version: null, ...i })));
    expect((await post("/items", { id: null, version: null, ...EXERCISE, plan: PROGRAM.plan, minutes: 20 })).status).toBe(200);
    expect(JSON.parse(asked()[2].body!)).toMatchObject({ plan: null, minutes: null });
    for (const bad of [{ ...PROGRAM, plan: null }, { ...PROGRAM, plan: "Week 1" }, { ...PROGRAM, plan: 5 }, { ...EXERCISE, video: "https://example.org/x" }, { ...EXERCISE, also: "Squat" }]) expect((await post("/items", { id: null, version: null, ...bad })).status).toBe(400);
    expect(asked()).toHaveLength(3);
    expect(JSON.stringify(await logged())).not.toMatch(/squat|Two days|abcdefghijk/i);
  });

  it("says why Salesforce refused", async () => {
    for (const code of ["changed", "joined", "over", "full"]) {
      answer = () => json({ error: code }, 409);
      const r = await post(`/items/${ID}/remove`, { version: V });
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
  });

  it("shows weeks of shared logs: no note, no kind of workout, nothing from before they shared, and no names in the log", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    answer = () => json({ today, people: [
      { id: PERSON, name: "Ann Example", since: today, email: "leak@example.org", days: [{ date: today, minutes: 20, note: "secret", activity: "Running" }, { date: today, minutes: 15 }, { date: "2026-01-02", minutes: 200 }] },
      { id: "nope", name: "Bad", since: today, days: [] }, { id: PERSON, name: "No date", days: [] },
    ] });
    const text = await (await get("/shared")).text(), r = JSON.parse(text) as SharedLogs;
    expect(asked()[0].url).toContain(`version=${SHARE_TERMS.version}`);
    expect(r.people).toHaveLength(1);
    expect(r.people[0]).toMatchObject({ id: PERSON, name: "Ann Example", since: today, lastOn: today, change: null });
    expect(r.people[0].weeks).toHaveLength(1);
    expect(r.people[0].weeks[0]).toMatchObject({ minutes: 35, days: 1 });
    expect(text).not.toMatch(/secret|Running|leak|2026-01-02/);
    const rows = await logged();
    expect(rows).toEqual([{ action: "fitness.shared", record_id: null, outcome: "ok", detail: "looked at shared workout logs" }]);
    expect(() => shapeShared({ people: [] })).toThrow();
  });

  it("is a private role a super admin gives, and no agent has a tool for any of it", () => {
    expect(roleInfo("WCF_Fitness_Viewer").sensitive).toBe(true);
    expect(JSON.stringify(TOOLS)).not.toMatch(/fitness|workout/i);
  });
});

describe("sample data on localhost", () => {
  it("works from one list on both sides: a member who turns sharing on shows up for staff, and goes when they turn it off", async () => {
    vi.restoreAllMocks();
    const e = makeEnv({ DEV_MOCK: "1" });
    const go = (cookie: string, p: string, body?: unknown) => call(e, `${LOCAL}${p}`, body === undefined ? { cookie } : { cookie, write: true, method: "POST", body: JSON.stringify(body) });
    const jar = (r: Response) => (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const member = jar(await call(e, `${LOCAL}/api/member/sample`)), staff = jar(await call(e, `${LOCAL}/auth/login`));
    const names = async () => (await (await go(staff, "/api/fitness/shared")).json<SharedLogs>()).people.map((p) => p.name);
    expect(await names()).not.toContain("Jordan Reyes");
    expect((await go(member, "/api/member/fitness/share", { on: true, version: SHARE_TERMS.version })).status).toBe(200);
    expect(await names()).toContain("Jordan Reyes");
    expect((await go(member, "/api/member/fitness/share", { on: false })).status).toBe(200);
    expect(await names()).not.toContain("Jordan Reyes");
    const made = await (await go(staff, "/api/fitness/items", { id: null, version: null, ...WORKOUT })).json<{ id: string; version: string; shown: boolean }>();
    const seen = async () => (await (await go(member, "/api/member/fitness")).json<{ items: { title: string }[] }>()).items.map((i) => i.title);
    expect(made.shown).toBe(false);
    expect(await seen()).not.toContain("Twenty");
    expect((await go(staff, `/api/fitness/items/${made.id}/show`, { version: made.version })).status).toBe(200);
    expect(await seen()).toContain("Twenty");
  });
});
