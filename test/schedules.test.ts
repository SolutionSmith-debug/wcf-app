// Everyone's hours, time away and staff meetings (worker/schedules.ts) and the sums about them (src/lib/schedule.ts). Salesforce
// (WCF_AppSchedules) keeps them; these tests check whose the app says something is, what one person sees of another's, what the Worker
// refuses and what it logs. Everyone here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NEW_MEETING, SCHEDULE_MAX, awayText, clashes, datesOf, fewOf, freeTimes, heldOn, isIn, meetingProblem, nextHeld, repeatText, scheduleItems, toAnswer, usualParts,
  type Meeting, type Schedules, type StaffPerson,
} from "../src/lib/schedule";
import type { BookingTrack } from "../src/lib/booking";
import { TOOLS } from "../worker/agent-tools";
import { SchedulePeople, scheduleKey } from "../worker/schedule-people";
import rulesClass from "../salesforce/classes/WCF_Schedules.cls?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

// ── the sums ─────────────────────────────────────────────────────────────────

const MEETING: Meeting = { id: "m1", rev: "r", title: "Team meeting", day: "2027-01-05", start: "10:00", minutes: 60, repeats: "none", until: null, place: null, link: null, notes: null, everyone: false, host: "sam", hostName: "Sam Staff", people: [], skips: [], canChange: false, says: null };
const meeting = (over: Partial<Meeting> = {}): Meeting => ({ ...MEETING, ...over });
const person = (id: string, over: Partial<StaffPerson> = {}): StaffPerson => ({ id, name: `${id} Staff`, track: null, work: [], book: [], takes: [], link: null, ...over });
const team = (over: Partial<Schedules> = {}): Schedules => ({ today: "2027-01-04", from: "2027-01-04", to: "2027-04-04", me: "sam", tracks: ["community"], people: [person("sam"), person("pat")], away: [], busy: [], closed: [], meetings: [], ...over });
const NOW = Date.parse("2027-01-04T12:00:00Z");

describe("the days a meeting falls on", () => {
  it("repeats by the week, every other week and by its weekday in the month, and leaves out what isn't held", () => {
    expect(datesOf(meeting(), "2027-01-01", "2027-12-31")).toEqual(["2027-01-05"]);
    expect(datesOf(meeting(), "2027-01-06", "2027-12-31")).toEqual([]);
    expect(datesOf(meeting({ repeats: "week", skips: ["2027-01-19"], until: "2027-02-01" }), "2027-01-01", "2027-12-31")).toEqual(["2027-01-05", "2027-01-12", "2027-01-26"]);
    expect(datesOf(meeting({ repeats: "two_weeks" }), "2027-01-13", "2027-02-20")).toEqual(["2027-01-19", "2027-02-02", "2027-02-16"]);
    expect(datesOf(meeting({ repeats: "month" }), "2027-01-01", "2027-04-30")).toEqual(["2027-01-05", "2027-02-02", "2027-03-02", "2027-04-06"]);
    // A fifth Friday is the last one in the months that have four.
    expect(datesOf(meeting({ day: "2027-01-29", repeats: "month" }), "2027-01-01", "2027-05-31")).toEqual(["2027-01-29", "2027-02-26", "2027-03-26", "2027-04-30", "2027-05-28"]);
  });
  it("keeps its time of day when the clocks change", () => {
    expect([heldOn(meeting(), "2027-03-09"), heldOn(meeting(), "2027-03-16")].map((h) => [h.startsAt, h.endsAt])).toEqual([["2027-03-09T15:00:00Z", "2027-03-09T16:00:00Z"], ["2027-03-16T14:00:00Z", "2027-03-16T15:00:00Z"]]);
  });
  it("says how it repeats, and when it is next", () => {
    expect([repeatText(meeting()), repeatText(meeting({ repeats: "week", until: "2027-03-02" })), repeatText(meeting({ repeats: "two_weeks" })), repeatText(meeting({ repeats: "month" })), repeatText(meeting({ day: "2027-01-29", repeats: "month" }))])
      .toEqual(["", "Every Tuesday until March 2, 2027", "Every other Tuesday", "The first Tuesday of every month", "The last Friday of every month"]);
    expect(nextHeld(meeting({ repeats: "week", skips: ["2027-01-05"] }), "2027-01-04", NOW)?.day).toBe("2027-01-12");
    expect(nextHeld(meeting(), "2027-01-05", Date.parse("2027-01-05T15:30:00Z"))?.day).toBe("2027-01-05");
    expect(nextHeld(meeting(), "2027-01-05", Date.parse("2027-01-05T16:00:00Z"))).toBeNull();
  });
  it("waits for a yes or no only where someone was asked and it is still to come", () => {
    const d = team({ meetings: [meeting({ id: "b", day: "2027-01-08", says: "-" }), meeting({ id: "a", says: "-" }), meeting({ id: "c", says: "yes" }), meeting({ id: "d", says: null }), meeting({ id: "e", says: "-", everyone: true }), meeting({ id: "f", says: "-", day: "2027-01-02" })] });
    expect(toAnswer(d, NOW).map((x) => x.m.id)).toEqual(["a", "b"]);
  });
  it("is a line on each day of the calendar, with time away beside it", () => {
    const d = team({ meetings: [meeting({ repeats: "week" })], away: [{ id: "x", who: "pat", name: "pat Staff", startsAt: "2027-01-06T05:00:00Z", endsAt: "2027-01-08T05:00:00Z", note: "Trip", mine: false }] });
    expect(scheduleItems(d, "2027-01-04", "2027-01-15").map((i) => [i.source, i.title, i.day, i.lastDay, i.startsAt])).toEqual([["meeting", "Team meeting", "2027-01-05", null, "2027-01-05T15:00:00Z"], ["meeting", "Team meeting", "2027-01-12", null, "2027-01-12T15:00:00Z"], ["away", "pat Staff is away", "2027-01-06", "2027-01-07", null]]);
    expect([awayText(d.away[0]), awayText({ startsAt: "2027-01-06T18:00:00Z", endsAt: "2027-01-06T20:30:00Z" })].map((t) => t.replaceAll(", 2027", ""))).toEqual(["Wednesday, January 6 to Thursday, January 7", "Wednesday, January 6, 1 PM to 3:30 PM"]);
  });
});

describe("finding a time", () => {
  const work = [{ day: 2, from: "09:00", to: "12:00" }], book = [{ day: 2, from: "10:15", to: "11:30" }];
  const et = (t: string) => `${new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", day: "numeric" })} ${new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`;
  const first = (d: Schedules, good: string[], who = ["sam"], tracks: BookingTrack[] = ["community"]) => freeTimes(d, { who, minutes: 30, call: { good, tracks } }, NOW).filter((t) => t < "2027-01-06").map(et);
  it("offers a call inside the hours someone takes calls, inside the parts that suit the member, and around what is taken", () => {
    const d = team({ people: [person("sam", { work, book, takes: ["community"] }), person("pat")] });
    expect(first(d, ["Tue AM"])).toEqual(["5 Tue 10:15 AM", "5 Tue 10:30 AM", "5 Tue 11:00 AM"]);
    expect(first(d, ["Mon AM", "Tue PM"])).toEqual([]);
    expect(first({ ...d, busy: [{ who: "sam", startsAt: "2027-01-05T15:30:00Z", endsAt: "2027-01-05T16:00:00Z" }] }, ["Tue AM"])).toEqual(["5 Tue 11:00 AM"]);
    expect(first({ ...d, closed: [{ startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-06T05:00:00Z", track: "community" }] }, ["Tue AM"])).toEqual([]);
    expect(first({ ...d, closed: [{ startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-06T05:00:00Z", track: "k9" }] }, ["Tue AM"])).toHaveLength(3);
    // For two teams: one closed still leaves the other, unless it is their own.
    const shut = { ...d, closed: [{ startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-06T05:00:00Z", track: "community" as const }] }, two: BookingTrack[] = ["k9", "community"];
    expect(first(shut, ["Tue AM"], ["sam"], two)).toHaveLength(3);
    expect(first({ ...shut, people: shut.people.map((p) => ({ ...p, track: "community" as const })) }, ["Tue AM"], ["sam"], two)).toEqual([]);
    expect(first({ ...shut, closed: [...shut.closed, { ...shut.closed[0], track: "k9" }] }, ["Tue AM"], ["sam"], two)).toEqual([]);
    // They take other teams' calls in those hours: their working week counts. Nothing filled in: whatever suits the member.
    expect(first(team({ people: [person("sam", { work, book, takes: ["k9"] })] }), ["Tue AM"])).toHaveLength(6);
    expect(first(team(), ["Tue AM"])).toHaveLength(8);
  });
  it("finds a meeting inside everyone's week, and says who can't", () => {
    const d = team({ people: [person("sam", { work }), person("pat")], meetings: [meeting({ minutes: 30, people: [{ id: "pat", name: "pat Staff", says: "no" }] })] });
    const at = freeTimes(d, { who: ["sam", "pat"], minutes: 60 }, NOW).filter((t) => t < "2027-01-06").map(et);
    expect(at).toEqual(["5 Tue 9:00 AM", "5 Tue 10:30 AM", "5 Tue 11:00 AM"]);
    expect(clashes(d, ["sam", "pat"], "2027-01-05T15:15:00Z", 30)).toEqual(["sam Staff"]);
    expect([isIn(d.meetings[0], "pat"), isIn(d.meetings[0], "kim"), isIn(meeting({ everyone: true }), "kim"), isIn(meeting({ everyone: true, people: [{ id: "kim", name: "", says: "no" }] }), "kim")]).toEqual([false, false, true, false]);
  });
  it("gives a few times spread over the day, on the first days", () => {
    const t = (d: number, h: number) => `2027-01-0${d}T${h}:00:00Z`, few = fewOf([...[14, 15, 16, 17, 18, 19, 20].map((h) => t(5, h)), t(6, 15)]);
    expect(few).toEqual([{ day: "2027-01-05", times: [t(5, 14), t(5, 16), t(5, 18), t(5, 20)] }, { day: "2027-01-06", times: [t(6, 15)] }]);
  });
  it("tells a member which parts of the week usually have someone, and nothing else", () => {
    const hosts = [{ takes: ["community"], hours: [{ day: 1, from: "11:45", to: "13:00" }, { day: 4, from: "16:30", to: "18:00" }] }, { takes: ["k9"], hours: [{ day: 2, from: "09:00", to: "17:00" }] }];
    expect(usualParts(hosts, ["community"], 30)).toEqual(["Mon PM", "Thu PM", "Thu Eve"]);
    expect(usualParts(hosts, ["k9", "community"], 30)).toEqual(["Mon PM", "Tue AM", "Tue PM", "Thu PM", "Thu Eve"]);
    expect(usualParts(hosts, ["resiliency"], 30)).toEqual([]);
  });
});

describe("a meeting's form", () => {
  it("says what is missing or wrong", () => {
    const f = { ...NEW_MEETING("2027-01-05"), title: "Plan", people: ["pat"] }, p = (over: object) => meetingProblem({ ...f, ...over }, NOW);
    expect(p({})).toBeNull();
    expect([p({ title: " " }), p({ day: "" }), p({ start: "25:00" }), p({ minutes: 0 }), p({ minutes: SCHEDULE_MAX.minutes + 1 }), p({ start: "23:45" }), p({ repeats: "week", until: "2027-01-01" }), p({ day: "2027-01-03" }), p({ people: [] })].every(Boolean)).toBe(true);
    expect([p({ people: [], everyone: true }), p({ day: "2026-12-01", repeats: "week" }), p({ repeats: "week", until: "2027-02-01" })]).toEqual([null, null, null]);
  });
});

// ── the Worker ───────────────────────────────────────────────────────────────

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000SCHEDAA", OTHER = "005WK000000SCHEDBA", SHARED = "005WK000000SCHEDCA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/schedules/`, REV = "0123456789abcdef0123456789abcdef", LINK = "https://us06web.zoom.us/j/12345678901?pwd=made.1";
const M = (n: number) => `a6MWK000000000${n}AAA`, AWAY = "a6NWK0000000001AAA", PAT = "prfPPPPPPPPPPPPPPP", ALEX = "prfAAAAAAAAAAAAAAA", GONE = "prfGGGGGGGGGGGGGGG", SAM = "prfSSSSSSSSSSSSSSS";
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, APP_ORIGIN: BASE, STAFF_PROFILES: "1" });
let asked: { path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, admin: boolean, k: Record<string, string>;

const profile = (id: string, first: string, last: string, login: string, active = 1) =>
  env.DB.prepare("INSERT INTO staff_profiles (id, login_id, login_name, first_name, last_name, name, sign_in, sign_in_key, active, created_at) VALUES (?, ?, 'Shared Login', ?, ?, ?, ?, ?, ?, 0)").bind(id, login, first, last, `${first} ${last}`, last, last.toLowerCase(), active);
const raw = () => ({
  today: "2027-01-04", from: "2027-01-04", to: "2027-06-30", admin, tracks: ["community", "money"],
  staff: [{ id: USER, name: "Sam Staff", track: null }, { id: OTHER, name: "Kim Coordinator", track: "k9", email: "leak@example.org" }, { id: SHARED, name: "Shared Login", track: "community" }, { id: "nope", name: "Nope" }],
  schedules: [
    { key: k.SAM, login: USER, work: [{ day: 1, from: "09:00", to: "17:00" }, { day: 9, from: "09:00", to: "17:00" }], book: [], takes: ["community", "money"], link: "https://zoom.us.evil.example/j/1" },
    { key: k.PAT, login: SHARED, work: [], book: [{ day: 2, from: "10:00", to: "12:00" }], takes: ["community"], link: LINK }, { key: k.GONE, login: SHARED, work: [{ day: 1, from: "09:00", to: "17:00" }] },
  ],
  away: [{ id: AWAY, key: k.PAT, login: SHARED, startsAt: "2027-01-11T05:00:00Z", endsAt: "2027-01-12T05:00:00Z", note: "Out of town" }],
  busy: [{ key: k.OTHER, startsAt: "2027-01-05T15:00:00Z", endsAt: "2027-01-05T15:30:00Z", person: "leak-me" }],
  sessions: [{ login: OTHER, startsAt: "2027-01-06T15:00:00Z", endsAt: "2027-01-06T16:00:00Z" }, { login: SHARED, startsAt: "2027-01-06T15:00:00Z", endsAt: "2027-01-06T16:00:00Z" }], closed: [{ startsAt: "2027-01-18T05:00:00Z", endsAt: "2027-01-19T05:00:00Z", track: null, reason: "leak-me" }],
  meetings: [
    { id: M(1), rev: REV, title: "Class plan", day: "2027-01-05", start: "13:00", minutes: 30, repeats: "none", until: null, place: "Office", link: LINK, notes: "Bring\nthe plan.", everyone: false, host: k.OTHER, hostLogin: OTHER, people: [{ key: k.SAM, login: USER, says: "-" }, { key: k.PAT, login: SHARED, says: "yes" }], skips: [] },
    { id: M(2), rev: REV, title: "leak-me", day: "2027-01-07", start: "09:00", minutes: 30, repeats: "month", until: null, place: "leak-me", link: LINK, notes: "leak-me", everyone: false, host: k.ALEX, hostLogin: SHARED, people: [{ key: k.PAT, login: SHARED, says: "no" }, { key: k.OTHER, login: OTHER, says: "-" }], skips: [] },
    { id: M(3), rev: REV, title: "Everyone", day: "2027-01-08", start: "09:00", minutes: 60, repeats: "week", until: null, place: null, link: null, notes: null, everyone: true, host: k.PAT, hostLogin: SHARED, people: [], skips: ["2027-01-15"] },
    { id: M(4), rev: "old", title: "Unreadable", day: "2027-01-08", start: "09:00", minutes: 60, repeats: "week" },
  ],
});
beforeEach(async () => {
  for (const t of ["audit_log", "sessions", "staff_profiles"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  asked = []; refuse = null; admin = false;
  k = Object.fromEntries(await Promise.all(Object.entries({ USER, OTHER, SHARED, PAT, ALEX, GONE, SAM }).map(async ([n, id]) => [n, await scheduleKey(id)])));
  await env.DB.batch([profile(PAT, "Pat", "Smith", SHARED), profile(ALEX, "Alex", "Jones", SHARED), profile(GONE, "Lee", "Gone", SHARED, 0), profile(SAM, "Sam", "Brown", USER)]);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length);
    asked.push({ path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    return json(path.startsWith("all") ? raw() : { ok: true, id: path === "hours" ? null : M(9) });
  });
});
afterEach(() => vi.restoreAllMocks());

/** In, as a person under the login. */
async function signIn(as: string, e = live): Promise<string> {
  const state = new URL((await call(e, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  const ck = cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
  await env.DB.prepare("UPDATE sessions SET profile_id = ?, profile_name = (SELECT name FROM staff_profiles WHERE id = ?1)").bind(as).run();
  return ck;
}
/** Without people under logins, the login is the person. */
const plain = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, APP_ORIGIN: BASE });
const S = `${BASE}/api/schedules`;
async function read(as = PAT) { const r = await call(live, `${S}/2027-01-04/2027-06-30`, { cookie: await signIn(as) }); return { status: r.status, text: await r.clone().text(), d: await r.json<Schedules>() }; }
async function send(path: string, body: unknown, opts: { as?: string; headers?: Record<string, string>; write?: boolean } = {}) {
  const r = await call(live, S + path, { method: "POST", cookie: await signIn(opts.as ?? PAT), write: opts.write ?? true, body: JSON.stringify(body), headers: opts.headers });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'schedule%' ORDER BY id").all<Record<string, unknown>>()).results;
const PRESS = { "X-WCF-Save": "press-0000000000000001" };
const NEW = { id: null, rev: null, title: " Plan ", day: "2099-01-06", start: "10:00", minutes: 30, repeats: "week", until: "", place: "Office", link: "", notes: "", everyone: false, people: [SAM, ALEX], instead: null };

describe("what one person sees", () => {
  it("names the people under a shared login, and never shows the code Salesforce keeps", async () => {
    const { text, d } = await read();
    expect([d.me, d.tracks, d.people.map((p) => [p.id, p.name, p.track])]).toEqual([PAT, ["community"], [[ALEX, "Alex Jones", "community"], [OTHER, "Kim Coordinator", "k9"], [PAT, "Pat Smith", "community"], [SAM, "Sam Brown", null]]]);
    expect(d.people.find((p) => p.id === SAM)).toMatchObject({ work: [{ day: 1, from: "09:00", to: "17:00" }], takes: ["community"], link: null });
    expect(d.people.find((p) => p.id === PAT)).toMatchObject({ book: [{ day: 2, from: "10:00", to: "12:00" }], link: LINK });
    expect(d.away).toEqual([{ id: AWAY, who: PAT, name: "Pat Smith", startsAt: "2027-01-11T05:00:00Z", endsAt: "2027-01-12T05:00:00Z", note: "Out of town", mine: true }]);
    for (const key of Object.values(k)) expect(text).not.toContain(key);
    expect(text).not.toMatch(/leak@|evil|Gone|money|Unreadable|Shared Login/);
    expect(asked[0].path).toBe("all?from=2027-01-04&to=2027-06-30");
  });
  it("gives a meeting someone isn't in only as times its people are busy, also to an admin", async () => {
    for (const a of [false, true]) {
      admin = a;
      const { d, text } = await read(SAM), plan = d.meetings.find((m) => m.id === M(1))!;
      expect(d.meetings.map((m) => [m.title, m.says, m.canChange])).toEqual([["Class plan", "-", a], ["Everyone", "-", a]]);
      expect([plan.hostName, plan.people, plan.notes, plan.link]).toEqual(["Kim Coordinator", [{ id: PAT, name: "Pat Smith", says: "yes" }, { id: SAM, name: "Sam Brown", says: "-" }], "Bring\nthe plan.", LINK]);
      // The host and whoever hasn't said no, for about three months ahead. A session under a shared login could be anyone's, so it is nobody's.
      const at = (who: string) => d.busy.filter((b) => b.who === who).map((b) => b.startsAt);
      expect([at(ALEX), at(PAT)]).toEqual([["2027-01-07T14:00:00Z", "2027-02-04T14:00:00Z", "2027-03-04T14:00:00Z", "2027-04-01T13:00:00Z"], []]);
      expect(at(OTHER)).toEqual(["2027-01-05T15:00:00Z", "2027-01-06T15:00:00Z", ...at(ALEX)]);
      expect(text).not.toContain("leak");
    }
    admin = false;
    const mine = (await read(PAT)).d.meetings;
    // Whoever said no still sees it, and can say yes after all.
    expect(mine.map((m) => [m.title, m.says, m.canChange])).toEqual([["Class plan", "yes", false], ["leak-me", "no", false], ["Everyone", null, true]]);
    expect((await read(ALEX)).d.meetings.map((m) => m.title)).toEqual(["leak-me", "Everyone"]);
  });
  it("needs a sign-in and sensible days, and says when it can't be read", async () => {
    expect((await call(live, `${S}/2027-01-04/2027-02-04`)).status).toBe(401);
    const ck = await signIn(PAT);
    for (const p of ["/2027-01-04/2027-01-03", "/2027-01-04/2028-02-10", "/soon/2027-01-04", "/2027-01-04/2027-01-05?me=x"]) expect([p, (await call(live, S + p, { cookie: ck })).status]).toEqual([p, 400]);
    expect(asked).toEqual([]);
    refuse = [500, "server_error"];
    expect((await call(live, `${S}/2027-01-04/2027-02-04`, { cookie: ck })).status).toBe(502);
  });
});

describe("changing", () => {
  it("saves hours, time away and answers as whoever signed in, whatever the page sends", async () => {
    const hours = { work: [{ day: 1, from: "09:00", to: "17:00" }], book: [{ day: 1, from: "10:00", to: "12:00" }], takes: ["community"], link: ` ${LINK} ` };
    expect((await send("/hours", hours)).body).toEqual({ ok: true });
    expect((await send("/away", { startsAt: "2099-01-05T05:00:00Z", endsAt: "2099-01-06T05:00:00Z", note: " Trip " })).status).toBe(200);
    expect((await send("/back", { id: AWAY })).status).toBe(200);
    expect((await send("/answer", { id: M(1), says: "no" })).status).toBe(200);
    expect((await send("/hours", hours, { as: SAM })).status).toBe(200);
    expect(asked).toEqual([
      { path: "hours", body: { key: k.PAT, ...hours, link: LINK } }, { path: "away", body: { key: k.PAT, startsAt: "2099-01-05T05:00:00Z", endsAt: "2099-01-06T05:00:00Z", note: "Trip" } },
      { path: "back", body: { key: k.PAT, id: AWAY } }, { path: "answer", body: { key: k.PAT, id: M(1), says: "no" } }, { path: "hours", body: { key: k.SAM, ...hours, link: LINK } },
    ]);
    expect(JSON.stringify(asked)).not.toMatch(/Pat|Smith|prf/);
    expect((await send("/hours", { ...hours, key: k.ALEX })).status).toBe(400);
    expect((await send("/hours", { ...hours, who: ALEX })).status).toBe(400);
  });
  it("sets up, changes, leaves out a day of, and cancels a meeting", async () => {
    expect((await send("/meeting", NEW, { headers: PRESS })).body).toEqual({ ok: true });
    expect(asked[0]).toEqual({ path: "meeting", body: { key: k.PAT, id: null, rev: null, title: "Plan", day: "2099-01-06", start: "10:00", minutes: 30, repeats: "week", until: null, place: "Office", link: null, notes: null, everyone: false, people: [{ key: k.SAM, login: USER }, { key: k.ALEX, login: SHARED }], instead: null, saveKey: PRESS["X-WCF-Save"] } });
    const instead = { id: M(3), rev: REV, day: "2099-01-09" };
    expect((await send("/meeting", { ...NEW, repeats: "none", everyone: true, people: [], instead }, { headers: PRESS })).status).toBe(200);
    expect(asked[1].body).toMatchObject({ everyone: true, people: [], instead });
    expect((await send("/meeting", { ...NEW, id: M(1), rev: REV })).status).toBe(200);
    expect(asked[2].body).toMatchObject({ id: M(1), rev: REV, saveKey: null });
    expect((await send("/skip", { id: M(3), rev: REV, day: "2099-01-09" })).status).toBe(200);
    expect((await send("/drop", { id: M(3), rev: REV })).status).toBe(200);
    expect(asked.slice(3)).toEqual([{ path: "skip", body: { key: k.PAT, id: M(3), rev: REV, day: "2099-01-09" } }, { path: "drop", body: { key: k.PAT, id: M(3), rev: REV } }]);
  });
  it("refuses what makes no sense before Salesforce is asked", async () => {
    const h = { work: [], book: [], takes: [], link: "" };
    for (const [path, body, error] of [
      ["/hours", { ...h, work: [{ day: 1, from: "12:00", to: "09:00" }] }, "bad_hours"], ["/hours", { ...h, work: [{ day: 1, from: "09:00", to: "12:00" }, { day: 1, from: "11:00", to: "13:00" }] }, "bad_hours"], ["/hours", { ...h, work: [{ day: 8, from: "09:00", to: "12:00" }] }, "bad_hours"],
      ["/hours", { ...h, link: "https://us06web.zoom.us/s/12345678901?zak=host" }, "bad_link"], ["/hours", { ...h, takes: ["community"] }, "bad_takes"], ["/hours", { ...h, takes: ["money"] }, "bad_request"],
      ["/away", { startsAt: "2099-01-06T05:00:00Z", endsAt: "2099-01-05T05:00:00Z", note: "" }, "bad_time"], ["/away", { startsAt: "2020-01-05T05:00:00Z", endsAt: "2020-01-06T05:00:00Z", note: "" }, "bad_time"], ["/away", { startsAt: "2099-01-05T05:00:00Z", endsAt: "2099-01-06T05:00:00Z", note: "x".repeat(SCHEDULE_MAX.away + 1) }, "bad_request"],
      ["/meeting", { ...NEW, title: " " }, "bad_time"], ["/meeting", { ...NEW, day: "2020-01-06", repeats: "none" }, "bad_time"], ["/meeting", { ...NEW, link: "http://example.org" }, "bad_link"], ["/meeting", { ...NEW, people: [GONE] }, "bad_request"], ["/meeting", { ...NEW, people: [SHARED] }, "bad_request"], ["/meeting", { ...NEW, people: ["Sam Staff"] }, "bad_request"],
      ["/meeting", { ...NEW, host: USER }, "bad_request"], ["/meeting", { ...NEW, id: M(1), rev: "old" }, "bad_request"], ["/meeting", { ...NEW, instead: { id: M(3) } }, "bad_request"], ["/skip", { id: M(3), rev: REV, day: "soon" }, "bad_request"], ["/drop", { id: M(3) }, "bad_request"], ["/answer", { id: M(1), says: "maybe" }, "bad_request"], ["/back", { id: "nope" }, "bad_request"],
    ] as const) expect([path, error, await send(path, body, { headers: PRESS })]).toEqual([path, error, { status: 400, body: { error } }]);
    expect((await send("/meeting", NEW)).status).toBe(400);   // no key of this press
    expect((await send("/drop", { id: M(3), rev: REV }, { write: false })).status).toBe(403);
    expect(asked).toEqual([]);
  });
  it("passes on Salesforce's reasons, and logs the record and the step only", async () => {
    await send("/meeting", NEW, { headers: PRESS });
    await send("/answer", { id: M(1), says: "yes" });
    refuse = [409, "changed"];
    expect(await send("/drop", { id: M(3), rev: REV })).toEqual({ status: 409, body: { error: "changed" } });
    refuse = [403, "forbidden"];
    expect((await send("/drop", { id: M(3), rev: REV })).status).toBe(403);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail, r.actor_name])).toEqual([["schedule.meeting", M(9), "ok", null, "Pat Smith"], ["schedule.answer", M(9), "ok", null, "Pat Smith"], ["schedule.drop", M(3), "error", "changed", "Pat Smith"], ["schedule.drop", M(3), "denied", "forbidden", "Pat Smith"]]);
    expect(JSON.stringify(rows)).not.toMatch(/Plan|Office|2099|Alex|"yes"/);
    expect(JSON.stringify(rows)).not.toContain(k.PAT);
  });
});

describe("whose something is", () => {
  it("is the login itself until there are people under it, and a first name only for who the app knows", async () => {
    const p = await SchedulePeople.open(live);
    expect(await Promise.all([p.pick(PAT), p.pick(OTHER), p.pick(SHARED), p.pick(GONE), p.pick("prfNOBODYNOBODYNO")])).toEqual([{ key: k.PAT, login: SHARED }, { key: k.OTHER, login: OTHER }, null, null, null]);
    expect(await Promise.all([p.first(k.PAT, SHARED, "Shared"), p.first(k.OTHER, OTHER, "Kim"), p.first(k.SHARED, SHARED, "Shared"), p.first("x", OTHER, "Kim")])).toEqual(["Pat", "Kim", null, null]);
    expect([p.here(k.PAT), p.here(k.GONE), p.here(k.OTHER)]).toEqual([true, false, true]);
    expect(await SchedulePeople.open(plain).then((q) => q.pick(SHARED))).toEqual({ key: k.SHARED, login: SHARED });
  });
  it("is a code that names nobody: always the same, and no two alike", async () => {
    expect(k.PAT).toMatch(/^[0-9a-f]{32}$/);
    expect(await scheduleKey(PAT)).toBe(k.PAT);
    expect(new Set(Object.values(k)).size).toBe(7);
  });
});

describe("the page with sample data, its rules and agents", () => {
  const sample = makeEnv({ DEV_MOCK: "1", SF_LOGIN_URL: "" });
  it("sets up a meeting that repeats, leaves out a day, and takes it off again", async () => {
    const ck = cookieFrom(await call(sample, `${LOCAL}/auth/login`)), to = async (path: string, b: unknown, headers?: Record<string, string>) => (await call(sample, `${LOCAL}/api/schedules${path}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(b), headers })).status;
    const get = async () => (await call(sample, `${LOCAL}/api/schedules/2099-01-01/2099-02-28`, { cookie: ck })).json<Schedules>(), ours = async () => (await get()).meetings.find((m) => m.title === "Plan");
    const who = (await get()).people.find((p) => p.name === "Sample Trainer")!.id;
    expect(await to("/meeting", { ...NEW, people: [who] }, PRESS)).toBe(200);
    expect(await to("/meeting", { ...NEW, people: [who] }, PRESS)).toBe(200);
    expect((await get()).meetings.filter((m) => m.title === "Plan")).toHaveLength(1);
    const m = (await ours())!;
    expect(await to("/skip", { id: m.id, rev: m.rev, day: "2099-01-13" })).toBe(200);
    expect(await to("/drop", { id: m.id, rev: m.rev })).toBe(409);
    const now = (await ours())!;
    expect(datesOf(now, "2099-01-01", "2099-01-31")).toEqual(["2099-01-06", "2099-01-20", "2099-01-27"]);
    expect(await to("/drop", { id: now.id, rev: now.rev })).toBe(200);
    expect(await ours()).toBeUndefined();
  });
  it("is no agent's, and has the same limits as Salesforce", () => {
    expect(TOOLS.map((t) => t.name).filter((n) => /schedul|meeting|availab|hours/i.test(n))).toEqual([]);
    expect(rulesClass).toContain(`PEOPLE_MAX = ${SCHEDULE_MAX.people},`);
    expect(rulesClass).toContain(`AHEAD_DAYS = ${SCHEDULE_MAX.ahead};`);
  });
});
