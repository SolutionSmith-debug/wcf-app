// Setting up a whole class, staff side (Seth, Dec 31 2026: "Full cohort set up in app"). Salesforce is a fake here; every
// class, teacher and date is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { cleanAbout, cleanTimes, shapeSetup, shapeWaiting } from "../worker/class-setup";
import { samplePlace, sampleSetup, sampleStep, sampleWaiting } from "../worker/class-setup-sample";
import { TOOLS } from "../worker/agent-tools";
import { SalesforceError } from "../worker/salesforce";
import { CLASS_MINUTES, FIRST_WORD_DAYS, ONE_PERSON, SETUP_PROBLEM, clash, classOver, datesSet, holiday, inviteDay, isDay, nameFor, nameOk, openSeats, reminderLate, seatsOk, setupSteps, setupWords, skipWeek, tidyName, timesProblem, weeklyFrom, type ClassSetup, type ClassTimes, type SetupClass, type SetupRow } from "../src/lib/class-setup";
import { addDays, todayEt } from "../src/lib/format";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfapp/v1";
const K = "a0YWK0000000001AAA", TEACH = "003WK0000000TCHAAA", STAMP = "0123456789abcdef", ANN = "003WK0000000ANNAAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
/** Things Salesforce should never send on, to prove the app drops them. */
const LEAK = { email: "ann@example.org", phone: "555-010-0000", joinUrl: "https://zoom.example/LEAK", createdById: STAFF };

const FIRST = addDays(todayEt(), 40), DATES = weeklyFrom(FIRST);
const TIMES: ClassTimes = { dates: DATES, time: "19:00", minutes: 90 };
const ABOUT = { name: "Class 9", type: "Veteran" as const, capacity: 12, teacher: TEACH };
const row = (over: Record<string, unknown> = {}) => ({
  id: K, name: "Class 9", status: "Planned", type: "Veteran", capacity: 12, dates: DATES, time: "19:00", minutes: 90, dayTime: "Tuesdays, 7:00 PM to 8:30 PM Eastern",
  teacher: { id: TEACH, name: "Casey Example", ...LEAK }, seats: "closed", emails: false, zoom: false, people: 2, held: 3, ...LEAK, ...over,
});
const board = (over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-31T15:00:00Z", today: todayEt(), classes: [row(), row({ id: "nope" })], teachers: [{ id: TEACH, name: "Casey Example", ...LEAK }, { id: K, name: "Not a person" }], ...LEAK,
  cohort: { ...row(), stamp: STAMP, linked: 1, list: true, notice: null, waiting: 4, canRemove: false }, usual: { time: "19:00", minutes: 90, capacity: 15, teacher: TEACH, ...LEAK }, firstNotices: true, ...over,
});
let answer: (step: string) => Response;
const world = (): Seen[] => outside((u) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/class-setup/`) ? answer(u.pathname.slice(`${BASE}/class-setup/`.length)) : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string | undefined, path = "") => call(e, `${APP}/api/class-setup${path}`, { cookie });
const post = (cookie: string | undefined, step: string, body: unknown, write = true) => call(e, `${APP}/api/class-setup/${step}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const asked = (seen: Seen[]) => seen.filter((s) => s.url.includes("/class-setup/"));
const sent = (seen: Seen[]) => asked(seen).filter((s) => s.method === "POST").map((s) => [new URL(s.url).pathname.split("/").pop(), JSON.parse(s.body!) as unknown]);
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'class_setup%' ORDER BY id").all()).results;
const at = { cohort: K, stamp: STAMP };
/** Every step there is, with a body it takes. */
const STEPS: [string, Record<string, unknown>][] = [
  ["create", { ...ABOUT, ...TIMES }], ["details", { ...at, ...ABOUT, teacher: null }], ["schedule", { ...at, ...TIMES, tell: true }], ["quiet", { cohort: K }],
  ["seats", { ...at, offer: true }], ["emails", { ...at, on: false }], ["start", at], ["remove", at],
];
const PLACE = { ...at, person: ANN };
const waiting = (over: Record<string, unknown> = {}) => ({ cohort: K, people: [{ id: ANN, name: "Ann Example", since: "2026-11-02", ...LEAK }, { id: K, name: "Not a person" }], others: 3, noEmail: 2, ...LEAK, ...over });

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answer = () => json(board());
});
afterEach(() => vi.restoreAllMocks());

describe("setting up a class", () => {
  it("comes through field by field, asked as the staff member", async () => {
    const seen = world(), cookie = await signIn();
    const raw = await (await get(cookie, `?id=${K}`)).text(), d = JSON.parse(raw) as ClassSetup;
    expect(d.classes.map((c) => c.id)).toEqual([K]);
    expect(d.teachers).toEqual([{ id: TEACH, name: "Casey Example" }]);
    // The last class ran 90 minutes. A new one starts at WCF's hour all the same, so its length isn't passed on.
    expect(d.usual).toEqual({ time: "19:00", capacity: 15, teacher: TEACH });
    expect(CLASS_MINUTES).toBe(60);
    expect(d.cohort).toMatchObject({ stamp: STAMP, dates: DATES, people: 2, held: 3, linked: 1, waiting: 4, notice: null, canRemove: false });
    expect(Object.keys(d.cohort!).sort()).toEqual(["canRemove", "capacity", "dates", "dayTime", "emails", "held", "id", "linked", "list", "minutes", "name", "notice", "people", "seats", "stamp", "status", "teacher", "time", "type", "waiting", "zoom"]);
    expect(raw).not.toMatch(/LEAK|example\.org|555-010|005WK/);
    expect(asked(seen).map((s) => [new URL(s.url).pathname + new URL(s.url).search, s.auth])).toEqual([[`${BASE}/class-setup/board?id=${K}`, "Bearer access-1"]]);
    for (const q of ["?id=x", `?id=${TEACH}`, `?cohort=${K}`, `?id=${K}&x=1`]) expect((await get(cookie, q)).status, q).toBe(400);
  });

  it("never reads a broken answer as no classes, or a class nobody could safely change", () => {
    for (const x of [{}, { today: "2026-12-31" }, board({ classes: null }), board({ cohort: { ...row(), stamp: "x" } })]) expect(() => shapeSetup(x)).toThrow();
    expect(shapeSetup(board({ cohort: null })).cohort).toBeNull();
    // A setting this page doesn't know reads as the one that enrolls people unasked, so staff look at it.
    expect(shapeSetup(board({ classes: [row({ seats: "new" })] })).classes[0].seats).toBe("auto");
    expect(shapeSetup(board({ classes: [row({ dates: ["2027-02-30", null], time: "7 PM", minutes: -1, type: "x", emails: "yes", teacher: { id: K } })] })).classes[0])
      .toMatchObject({ dates: Array(7).fill(null), time: null, minutes: null, type: null, emails: false, teacher: null });
  });

  it("sends each step as checked, and logs the step and the class: never a name, a teacher or a date", async () => {
    const seen = world(), cookie = await signIn();
    for (const [step, body] of STEPS) expect((await post(cookie, step, body)).status, step).toBe(200);
    expect(sent(seen)).toEqual(STEPS);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([
      ["class_setup.create", null, "ok", null], ["class_setup.details", K, "ok", null], ["class_setup.schedule", K, "ok", "emails the class"], ["class_setup.quiet", K, "ok", null],
      ["class_setup.seats", K, "ok", "on"], ["class_setup.emails", K, "ok", "off"], ["class_setup.start", K, "ok", null], ["class_setup.remove", K, "ok", null],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(new RegExp(`Class 9|Casey|${TEACH}|${FIRST}`));
  });

  it("refuses a bad step before Salesforce is asked", async () => {
    const seen = world(), cookie = await signIn(), make = { ...ABOUT, ...TIMES };
    const bad: [string, unknown][] = [
      ...[{ ...make, name: 5 }, { ...make, name: "x" }, { ...make, name: "<b>Class</b>" }, { ...make, type: "Anyone" }, { ...make, capacity: 0 }, { ...make, capacity: "12" }, { ...make, capacity: 61 }, { ...make, teacher: K }, { ...make, teacher: "" },
        { ...make, dates: DATES.slice(1) }, { ...make, dates: ["2027-02-30", ...DATES.slice(1)] }, { ...make, dates: weeklyFrom(addDays(todayEt(), -7)) }, { ...make, dates: [...DATES].reverse() }, { ...make, dates: [...DATES.slice(0, 6), addDays(DATES[6], 1)] },
        { ...make, time: "7 PM" }, { ...make, time: "03:00" }, { ...make, time: "19:03" }, { ...make, minutes: 10 }, { ...make, time: "22:00", minutes: 180 }, { ...make, offering: true }, ABOUT, TIMES, [], "x"].map((b): [string, unknown] => ["create", b]),
      ["details", { ...ABOUT, cohort: K }], ["details", { ...at, ...ABOUT, cohort: TEACH }], ["details", { ...at, ...ABOUT, stamp: "x" }], ["schedule", { ...at, ...TIMES }], ["schedule", { ...at, ...TIMES, tell: "yes" }],
      ["quiet", {}], ["quiet", at], ["seats", { ...at, offer: 1 }], ["seats", { ...at, on: true }], ["emails", { ...at }], ["start", { cohort: K }], ["remove", { ...at, why: "x" }],
    ];
    for (const [step, b] of bad) expect((await post(cookie, step, b)).status, `${step} ${JSON.stringify(b)}`).toBe(400);
    expect(asked(seen)).toEqual([]);
    // Sample ids are for sample data only.
    expect(cleanAbout({ ...ABOUT, teacher: "003SAMPLE0000901" }, false)).toBe("bad_request");
  });

  it("lets a night that is over, or one moved after Zoom is set up, go to Salesforce, which knows about both", () => {
    const gone = weeklyFrom(addDays(todayEt(), -14)), moved = [...DATES.slice(0, 6), addDays(DATES[6], 1)];
    expect([cleanTimes({ ...TIMES, dates: gone }, true), cleanTimes({ ...TIMES, dates: gone }, false)]).toEqual(["past_date", { ...TIMES, dates: gone }]);
    expect([cleanTimes({ ...TIMES, dates: moved }, true), cleanTimes({ ...TIMES, dates: moved }, false)]).toEqual(["weekday", { ...TIMES, dates: moved }]);
  });

  it("says why a step no longer fits, whichever way Salesforce says it, and the log says it was refused", async () => {
    world();
    const cookie = await signIn();
    answer = () => json({ error: "changed" }, 409);
    const r = await post(cookie, "seats", { ...at, offer: true });
    expect([r.status, await r.json()]).toEqual([409, { error: "changed" }]);
    answer = () => json({ error: "past_date" }, 400);
    const p = await post(cookie, "schedule", { ...at, ...TIMES, tell: false });
    expect([p.status, await p.json()]).toEqual([409, { error: "past_date" }]);
    // Anything it doesn't know isn't passed on.
    answer = () => json({ error: "LEAK" }, 409);
    expect(await (await post(cookie, "start", at)).text()).not.toContain("LEAK");
    answer = () => json({ error: "forbidden" }, 403);
    expect((await post(cookie, "remove", at)).status).toBe(403);
    const rows = await log();
    expect(rows).toHaveLength(4);
    expect(rows.some((x) => x.outcome === "ok")).toBe(false);
    for (const code of ["changed", "name_taken", "seats_taken", "needs_teacher", "tell_people", "no_notice", "started", "not_ready", "not_yet", "in_use", "class_over", "begun", "past_date", "weekday", "too_early", "not_waiting"])
      expect(setupWords(code), code).toMatch(/\.$/);
    expect([setupWords("something_new"), setupWords("toString")]).toEqual([null, null]);
  });

  it("needs a sign-in, and the app's own header to change anything", async () => {
    const seen = world();
    expect((await get(undefined)).status).toBe(401);
    for (const [step, body] of STEPS) expect((await post(undefined, step, body)).status, step).toBe(401);
    const cookie = await signIn();
    for (const [step, body] of STEPS) expect((await post(cookie, step, body, false)).status, step).toBe(403);
    expect(asked(seen)).toEqual([]);
  });

  it("names only the people about to be put in the class, with no way to reach them", async () => {
    const seen = world(), cookie = await signIn();
    answer = () => json(waiting());
    const raw = await (await get(cookie, `/waiting?id=${K}`)).text();
    expect(JSON.parse(raw)).toEqual({ people: [{ id: ANN, name: "Ann Example", since: "2026-11-02" }], others: 3, noEmail: 2 });
    // Before that count is in Salesforce, the list still works.
    expect(shapeWaiting(waiting({ noEmail: undefined }), K).noEmail).toBe(0);
    expect(asked(seen).map((s) => new URL(s.url).pathname + new URL(s.url).search)).toEqual([`${BASE}/class-setup/waiting?id=${K}`]);
    for (const q of ["", "?id=x", `?id=${ANN}`, `?id=${K}&x=1`]) expect((await get(cookie, `/waiting${q}`)).status, q).toBe(400);
    expect((await get(undefined, `/waiting?id=${K}`)).status).toBe(401);
    // A broken list, or one for another class, is never "nobody is waiting".
    for (const x of [{}, waiting({ people: null }), waiting({ cohort: "a0YWK0000000002AAA" })]) expect(() => shapeWaiting(x, K)).toThrow();
  });

  it("puts one person in at a time, for the class as the page showed it, and logs whose record", async () => {
    const seen = world(), cookie = await signIn();
    answer = () => json({ placed: ANN });
    const r = await post(cookie, "place", PLACE);
    expect([r.status, await r.json()]).toEqual([200, { placed: ANN }]);
    expect(sent(seen)).toEqual([["place", PLACE]]);
    for (const b of [at, { ...PLACE, person: K }, { ...PLACE, person: [ANN] }, { ...PLACE, stamp: "x" }, { ...PLACE, cohort: ANN }, { ...PLACE, all: true }]) expect((await post(cookie, "place", b)).status, JSON.stringify(b)).toBe(400);
    expect((await post(undefined, "place", PLACE)).status).toBe(401);
    expect((await post(cookie, "place", PLACE, false)).status).toBe(403);
    expect(sent(seen)).toHaveLength(1);
    // Salesforce answering for someone else is trouble, not a yes.
    answer = () => json({ placed: "003WK0000000BOBAAA" });
    expect((await post(cookie, "place", PLACE)).status).toBe(502);
    for (const code of ["too_early", "not_waiting"]) {
      answer = () => json({ error: code }, 409);
      const no = await post(cookie, "place", PLACE);
      expect([no.status, await no.json()]).toEqual([409, { error: code }]);
    }
    answer = () => json({ error: "own_record" }, 403);
    expect(await (await post(cookie, "place", PLACE)).json()).toEqual({ error: "own_record" });
    expect((await log()).map((x) => [x.action, x.record_id, x.outcome])).toEqual([["class_setup.place", ANN, "ok"], ["class_setup.place", ANN, "error"], ["class_setup.place", ANN, "denied"], ["class_setup.place", ANN, "denied"], ["class_setup.place", ANN, "denied"]]);
    for (const code of ONE_PERSON) expect(setupWords(code), code).toMatch(/\.$/);
  });

  it("is never something an agent can do", () => {
    expect(JSON.stringify(TOOLS.map((t) => [t.name, t.description]))).not.toMatch(/class.setup|set up a class|offer seats/i);
  });
});

describe("the seven dates", () => {
  const today = "2026-12-31", t = (over: Partial<ClassTimes> = {}): ClassTimes => ({ dates: weeklyFrom("2027-01-11"), time: "19:00", minutes: 90, ...over });
  it("fill in a week apart, and a week off moves the rest", () => {
    expect(weeklyFrom("2027-01-11")).toEqual(["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"]);
    expect(skipWeek(weeklyFrom("2027-01-11"), 1).slice(0, 3)).toEqual(["2027-01-11", "2027-01-25", "2027-02-01"]);
    expect(timesProblem(t({ dates: skipWeek(t().dates, 1) }), today)).toBeNull();
    // Across the change to summer time the days stay the days.
    expect(weeklyFrom("2027-03-02")[2]).toBe("2027-03-16");
  });
  it("say what's wrong, one thing at a time", () => {
    expect(timesProblem(t(), today)).toBeNull();
    expect(timesProblem(t({ time: "" }), today)).toBe("bad_time");
    expect(timesProblem(t({ minutes: 20 }), today)).toBe("bad_length");
    expect(timesProblem(t({ time: "22:30", minutes: 120 }), today)).toBe("bad_length");
    expect(timesProblem(t({ dates: ["", ...t().dates.slice(1)] }), today)).toBe("bad_dates");
    expect(timesProblem(t(), "2027-01-12")).toBe("past_date");
    expect(timesProblem(t(), "2027-01-12", t().dates)).toBeNull();
    const moved = t({ dates: ["2027-01-12", ...t().dates.slice(1)] });
    expect([timesProblem(moved, today), timesProblem(moved, today, [], true)]).toEqual(["weekday", null]);
    expect(timesProblem(t({ dates: [...t().dates.slice(0, 6), "2027-08-02"] }), today)).toBe("too_long");
    expect(Object.values(SETUP_PROBLEM).every((x) => x.endsWith("."))).toBe(true);
    expect([isDay("2027-02-28"), isDay("2027-02-29"), isDay("2027-2-1"), isDay(null)]).toEqual([true, false, false, false]);
  });
  it("name a holiday and never move for one", () => {
    expect(["2027-01-18", "2027-02-15", "2027-05-31", "2027-09-06", "2027-10-11", "2027-11-25", "2027-12-25", "2027-01-25"].map(holiday))
      .toEqual(["Martin Luther King Jr. Day", "Presidents’ Day", "Memorial Day", "Labor Day", "Columbus Day", "Thanksgiving", "Christmas Day", null]);
  });
  it("warn when another class has the Zoom host", () => {
    const other = shapeSetup(board({ classes: [row({ dates: weeklyFrom("2027-01-18"), time: "20:00" })] })).classes;
    expect(clash(t(), other, null)).toEqual({ name: "Class 9", date: "2027-01-18" });
    expect([clash(t(), other, K), clash(t({ minutes: 60 }), other, null), clash(t({ dates: weeklyFrom("2027-01-12") }), other, null)]).toEqual([null, null, null]);
  });
});

describe("a class's name and where it stands", () => {
  it("names a class by its month, with a letter when that's taken", () => {
    expect([nameFor("2027-01-11", []), nameFor("2027-01-11", ["cohort 2027-01"]), nameFor("2027-01-11", ["Cohort 2027-01", "Cohort 2027-01b"])]).toEqual(["Cohort 2027-01", "Cohort 2027-01b", "Cohort 2027-01c"]);
    expect([nameOk("Cohort 2027-01"), nameOk("José’s class"), nameOk(tidyName("José’s  class ")), nameOk("=1+1"), nameOk("ab"), nameOk("x".repeat(61))]).toEqual([true, false, true, false, false, false]);
    expect([seatsOk(1), seatsOk(60), seatsOk(61), seatsOk(1.5)]).toEqual([true, true, false, false]);
  });
  it("lists what is left, and slides only once they are known", () => {
    const c = shapeSetup(board()).cohort!, by = (x: SetupClass, weeks: number | null) => Object.fromEntries(setupSteps(x, weeks).map((s) => [s.key, s.done]));
    expect(by(c, 6)).toEqual({ dates: true, teacher: true, seats: false, zoom: false, slides: false, emails: false });
    expect(Object.keys(by(c, null))).not.toContain("slides");
    expect(by({ ...c, seats: "offer", zoom: true, linked: 2, emails: true }, 7)).toEqual({ dates: true, teacher: true, seats: true, zoom: true, slides: true, emails: true });
    expect(by({ ...c, zoom: true, linked: 1 }, 7).zoom).toBe(false);
    // Everyone who was waiting is in it: nothing left to do about people, though it never offered a seat.
    expect([by({ ...c, waiting: 0 }, 7).seats, by({ ...c, people: 0, held: 0, waiting: 0 }, 7).seats]).toEqual([true, false]);
    expect([FIRST_WORD_DAYS, inviteDay({ ...c, dates: weeklyFrom("2027-01-11") }), inviteDay({ ...c, dates: Array(7).fill(null) as null[] })]).toEqual([7, "2027-01-04", null]);
    expect([openSeats(c), openSeats({ ...c, held: 99 }), datesSet({ ...c, time: null }), datesSet({ ...c, dates: [null, ...DATES.slice(1)] })]).toEqual([9, 0, false, false]);
  });
  // Dec 31 2026, a made-up class on the test site: the first person took Salesforce 17 seconds, the page gave up at 15 and said nobody was added.
  it("waits a minute for a step, and asks once more about someone when no answer came", async () => {
    world();
    const cookie = await signIn(), wait = vi.spyOn(AbortSignal, "timeout");
    answer = () => json({ placed: ANN });
    expect((await post(cookie, "place", PLACE)).status).toBe(200);
    for (const [step, body] of STEPS) { answer = () => json(board()); await post(cookie, step, body); }
    expect(wait.mock.calls.filter(([ms]) => ms === 60_000)).toHaveLength(1 + STEPS.length);

    vi.restoreAllMocks();
    const [load] = Object.values(import.meta.glob("../src/lib/class-setup-api.ts")), { setupApi, lostAnswer } = (await load()) as { setupApi: { place: (c: object, p: string) => Promise<unknown> }; lostAnswer: (x: unknown) => boolean };
    const told: string[] = [], replies: (() => Response)[] = [], lost = () => json({ error: "salesforce_unavailable" }, 504), yes = () => json({ placed: ANN });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => { told.push(String(init?.body)); return replies.shift()!(); });
    const place = (...r: (() => Response)[]) => { told.length = 0; replies.splice(0, 9, ...r); return setupApi.place({ id: K, stamp: STAMP }, ANN).then(() => "in", (x: { code?: string }) => [x.code, lostAnswer(x)]); };
    expect([await place(yes), told.length]).toEqual(["in", 1]);
    expect([await place(lost, yes), told.length, told[0] === told[1]]).toEqual(["in", 2, true]);
    expect([await place(() => { throw new TypeError("connection lost"); }, yes), told.length]).toEqual(["in", 2]);
    expect([await place(lost, lost), told.length]).toEqual([["salesforce_unavailable", true], 2]);
    // A plain no is a no: it is never asked again.
    expect([await place(() => json({ error: "not_waiting" }, 409)), told.length]).toEqual([["not_waiting", false], 1]);
  });

  it("promises the notices before a first class only when Salesforce says they go out, and knows a reminder that comes too late", () => {
    expect(shapeSetup(board()).firstNotices).toBe(true);
    for (const firstNotices of [false, undefined, "yes", 1]) expect(shapeSetup(board({ firstNotices })).firstNotices).toBe(false);
    expect(["10:00", "17:00", "17:30", "19:00", null].map((time) => reminderLate({ ...shapeSetup(board()).cohort!, time }))).toEqual([true, true, false, false, false]);
  });
  it("knows a class that is over", () => {
    const c: SetupRow = shapeSetup(board()).classes[0], end = addDays(DATES[6], 1);
    expect([classOver(c, DATES[6]), classOver(c, end), classOver({ ...c, status: "Completed" }, FIRST), classOver({ ...c, status: "Active" }, FIRST)]).toEqual([false, true, true, false]);
  });
});

describe("the made-up classes", () => {
  const why = (f: () => unknown) => { try { f(); return null; } catch (x) { return (x as SalesforceError).body && JSON.parse(JSON.stringify((x as SalesforceError).body)).error; } };
  it("take everyone waiting one by one while there are seats, and only from 7 days before", () => {
    const id = "a0YSAMPLE000008", one = () => shapeSetup(sampleSetup(id)).cohort!, was = one(), line = shapeWaiting(sampleWaiting(id), id);
    expect([line.people.length, line.others]).toEqual([4, 2]);
    for (const p of line.people) expect(samplePlace({ cohort: id, stamp: was.stamp, person: p.id })).toEqual({ placed: p.id });
    expect(one()).toMatchObject({ stamp: was.stamp, people: was.people + 4, linked: was.linked + 4, waiting: 2 });
    expect(shapeWaiting(sampleWaiting(id), id)).toEqual({ people: [], others: 2, noEmail: 1 });
    expect(why(() => samplePlace({ cohort: id, stamp: was.stamp, person: line.people[0].id }))).toBe("not_waiting");
    const later = shapeSetup(sampleSetup("a0YSAMPLE000004")).cohort!;
    expect(why(() => samplePlace({ cohort: later.id, stamp: later.stamp, person: "003SAMPLE0000434" }))).toBe("too_early");
  });
  it("go from new to offering seats and emails, and the last step refuses what no longer fits", () => {
    const far = shapeSetup(sampleStep("create", { ...ABOUT, name: "Made-up later class", teacher: null, ...TIMES })).cohort!;
    expect(why(() => sampleStep("seats", { cohort: far.id, stamp: far.stamp, offer: true }))).toBe("too_early");
    const made = shapeSetup(sampleStep("create", { ...ABOUT, name: "Made-up class", teacher: null, ...TIMES, dates: weeklyFrom(addDays(todayEt(), 7)) })).cohort!, id = made.id;
    const now = () => shapeSetup(sampleSetup(id)).cohort!, step = (name: string, more: object = {}) => sampleStep(name, { cohort: id, stamp: now().stamp, ...more });
    expect(made).toMatchObject({ status: "Planned", seats: "closed", emails: false, zoom: false, people: 0, canRemove: true });
    expect(why(() => sampleStep("create", { ...ABOUT, name: "made-up CLASS", teacher: null, ...TIMES }))).toBe("name_taken");
    expect(why(() => sampleStep("seats", { cohort: id, stamp: STAMP, offer: true }))).toBe("changed");
    expect(why(() => step("emails", { on: true }))).toBe("needs_teacher");
    step("details", { ...ABOUT, name: "Made-up class", teacher: "003SAMPLE0000901" });
    step("seats", { offer: true });
    expect(now()).toMatchObject({ seats: "offer", held: 5, waiting: 0, canRemove: false });
    expect(why(() => step("start"))).toBe("not_yet");
    step("emails", { on: true });
    expect(now()).toMatchObject({ emails: true, zoom: true });
    expect(why(() => step("remove"))).toBe("in_use");
    expect(shapeSetup(sampleSetup("a0YSAMPLE000004")).cohort).toMatchObject({ people: 1, held: 3 });
    expect(why(() => sampleStep("schedule", { cohort: "a0YSAMPLE000004", stamp: shapeSetup(sampleSetup("a0YSAMPLE000004")).cohort!.stamp, ...TIMES, tell: false }))).toBe("tell_people");
  });
});
