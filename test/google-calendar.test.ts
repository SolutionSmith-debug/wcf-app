// WCF's own Google calendar (worker/google-calendar.ts): who may connect it, what the app puts on it from Salesforce, and what staff may
// add, change or take off. Google is stood in for by a small calendar kept here, and everyone is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoogleEvents, GoogleSetup } from "../src/lib/booking";
import { forgetCalendarKey, lineFor, nudgeCalendar, syncCalendar } from "../worker/google-calendar";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000GCALXAA", CLIENT = "client-1.apps.example";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SCOPE = "https://www.googleapis.com/auth/calendar.app.created", CAL = "https://www.googleapis.com/calendar/v3/calendars";
const on = makeEnv({
  DEV_MOCK: "0", SF_ORG_ID: ORG, APP_ORIGIN: APP, GOOGLE_MAIL_CLIENT_ID: CLIENT, GOOGLE_MAIL_CLIENT_SECRET: "secret-1",
  SF_MEMBER_URL: SFHOST, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret",
});
type Ev = Record<string, unknown> & { id: string };
const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let admin: boolean, track: string | null, account: string, scope: string, revoked: number, fresh: () => Response, calendars: { id: string; body: Record<string, unknown> }[], events: Map<string, Ev>, tag: number;
let items: unknown[], meetings: unknown[], calls: { method: string; path: string; query: URLSearchParams; match: string | null; body: Record<string, unknown> | null }[], fail: number | null;
const etag = () => `"${++tag}"`;
const stamped = (id: string, body: Record<string, unknown>): Ev => ({ htmlLink: `https://www.google.com/calendar/event?eid=${id}`, status: "confirmed", ...body, id, etag: etag() });

function calendarFake(url: URL, init?: RequestInit): Response {
  const method = init?.method ?? "GET", path = decodeURIComponent(url.pathname.slice("/calendar/v3/calendars".length)), body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null, match = new Headers(init?.headers).get("If-Match");
  calls.push({ method, path, query: url.searchParams, match, body });
  if (fail) return json({ error: {} }, fail);
  if (path === "" && method === "POST") { calendars.push({ id: `cal${calendars.length + 1}@group.calendar.google.com`, body: body! }); return json({ id: calendars.at(-1)!.id }); }
  const [, cal, , id] = path.split("/");
  if (!calendars.some((c) => c.id === cal)) return json({}, 404);
  if (!path.includes("/events")) return json({ id: cal });
  if (!id && method === "GET") {
    const ours = url.searchParams.get("privateExtendedProperty") === "app=wcf";
    return json({ items: [...events.values()].filter((e) => e.status !== "cancelled" && (!ours || JSON.stringify(e).includes('"app":"wcf"'))) });
  }
  if (!id) { const k = String(body!.id); if (events.has(k)) return json({}, 409); events.set(k, stamped(k, body!)); return json(events.get(k)); }
  const e = events.get(id);
  if (!e) return json({}, 404);
  if (method === "GET") return json(e);
  if (match && match !== e.etag) return json({}, 412);
  if (method === "DELETE") { if (e.status === "cancelled") return json({}, 410); events.set(id, { ...e, status: "cancelled" }); return new Response(null, { status: 204 }); }
  events.set(id, stamped(id, method === "PUT" ? body! : { ...e, ...body }));
  return json(events.get(id));
}

beforeEach(async () => {
  for (const t of ["audit_log", "app_state"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  forgetCalendarKey();
  admin = true; track = null; account = "calendar@warriorschoice.org"; scope = `openid email ${SCOPE}`; revoked = 0; calendars = []; events = new Map(); tag = 0; items = []; meetings = []; calls = []; fail = null;
  fresh = () => json({ access_token: "short-key", expires_in: 3600 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (url === `${SFHOST}/services/oauth2/token`) return json({ access_token: "svc", instance_url: SFHOST });
    if (url.startsWith(`${SFHOST}/services/apexrest/wcfmemberbookings/v1/google`)) return json({ from: "2026-12-31", to: "2027-04-01", items, meetings });
    if (url === `${SFHOST}/services/apexrest/wcfapp/v1/me`) return track === "?" ? json({ error: "server_error" }, 500) : json({ track, roles: [] });
    if (url.startsWith(SFHOST)) return json({ asOf: "2026-12-31T12:00:00Z", admin });
    if (url.startsWith(CAL)) return calendarFake(new URL(url), init);
    const form = new URLSearchParams(String(init?.body));
    if (url === "https://oauth2.googleapis.com/token") return form.get("grant_type") === "refresh_token" ? fresh()
      : json({ access_token: "first", refresh_token: "lasting-key", expires_in: 3600, scope, id_token: `x.${b64(JSON.stringify({ aud: CLIENT, email: account, email_verified: true }))}.x` });
    if (url === "https://oauth2.googleapis.com/revoke") { revoked++; return json({}); }
    throw new Error("unexpected fetch " + url);
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const start = await call(on, `${APP}/auth/login`);
  return cookieFrom(await call(on, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const G = `${APP}/api/google-calendar`;
const get = (ck: string, p: string) => call(on, G + p, { cookie: ck });
const post = (ck: string, p: string, body: unknown = {}, headers: Record<string, string> = {}) => call(on, G + p, { method: "POST", cookie: ck, write: true, headers, body: JSON.stringify(body) });
const started = async (ck: string) => new URL((await (await post(ck, "/setup/connect")).json<{ url: string }>()).url);
const finish = async (ck: string, u: URL, extra = "code=ok") => (await call(on, `${APP}/auth/google-calendar?${extra}&state=${encodeURIComponent(u.searchParams.get("state")!)}`, { cookie: ck })).headers.get("location")!;
async function connected(): Promise<string> {
  const ck = await signIn();
  expect(await finish(ck, await started(ck))).toBe("/calendar?tab=google&google=connected");
  calls = [];
  return ck;
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'calendar.%' ORDER BY id").all<Record<string, unknown>>()).results;
const link = () => env.DB.prepare("SELECT value FROM app_state WHERE key = 'google-calendar'").first<{ value: string }>();
const FORM = { title: "Staff meeting", allDay: false, day: "", lastDay: "", startsAt: "2027-01-05T15:00:00Z", endsAt: "2027-01-05T16:00:00Z", place: "Office", notes: "Bring the plan." };
const KEY = { "X-WCF-Save": "press-0000000000000001" };

describe("connecting it", () => {
  it("asks only for calendars the app makes itself, makes one, and keeps the key and the account encrypted", async () => {
    const ck = await signIn(), u = await started(ck);
    expect([u.origin, u.searchParams.get("scope"), u.searchParams.get("redirect_uri"), u.searchParams.get("access_type")]).toEqual(["https://accounts.google.com", `openid email ${SCOPE}`, `${APP}/auth/google-calendar`, "offline"]);
    expect(await finish(ck, u)).toBe("/calendar?tab=google&google=connected");
    expect(calendars.map((c) => [c.body.summary, c.body.timeZone])).toEqual([["WCF Team Room (test site)", "America/New_York"]]);
    expect((await link())!.value).not.toMatch(/lasting-key|calendar@/);
    const s = await (await get(ck, "/setup/state")).json<GoogleSetup>();
    expect(s).toMatchObject({ state: "ok", account, url: "https://calendar.google.com/calendar/r" });
    expect(JSON.stringify(s)).not.toMatch(/lasting|secret|group\.calendar/);
    expect((await log()).map((r) => [r.action, r.outcome])).toEqual([["calendar.connect", "ok"]]);
    expect(JSON.stringify(await log())).not.toMatch(/@|lasting/);
  });
  it("is for admins, both when asking and when Google answers, and each answer works once in the browser that asked", async () => {
    const ck = await signIn(), u = await started(ck);
    expect(await finish(await signIn(), u)).toContain("google=expired");
    const again = await started(ck);
    admin = false;
    expect(await finish(ck, again)).toContain("google=failed");
    for (const p of ["/setup/connect", "/setup/disconnect"]) expect((await post(ck, p)).status).toBe(403);
    expect((await get(ck, "/setup/state")).status).toBe(403);
    admin = true;
    const third = await started(ck);
    expect(await finish(ck, third, "error=access_denied")).toContain("google=cancelled");
    expect(await finish(ck, third)).toContain("google=expired");
    expect(await link()).toBeNull();
    expect((await call(on, `${G}/setup/state`)).status).toBe(401);
  });
  it("takes a WCF account only, and one that ticked the permission", async () => {
    const ck = await signIn();
    account = "someone@elsewhere.example";
    expect(await finish(ck, await started(ck))).toContain("google=wrong_account");
    expect(revoked).toBe(1);
    account = "calendar@warriorschoice.org"; scope = "openid email";
    expect(await finish(ck, await started(ck))).toContain("google=not_allowed");
    // A WCF account may hold the app's email too, so its yes is never handed back for it.
    expect([revoked, await link(), calendars.length]).toEqual([1, null, 0]);
  });
  it("connects again to the same calendar, and disconnecting only forgets the key", async () => {
    const ck = await connected();
    expect((await post(ck, "/setup/disconnect")).status).toBe(200);
    expect([await link(), revoked]).toEqual([null, 0]);
    expect((await (await get(ck, "/events/2027-01-01/2027-01-31")).json<GoogleEvents>()).state).toBe("ready");
    expect(await finish(ck, await started(ck))).toContain("google=connected");
    expect(calendars.length).toBe(1);
  });
});

describe("what the app puts on it", () => {
  const booked = { key: "booking.a6B1", source: "booking", id: "a6B1", title: "Booked: Volunteering call", startsAt: "2027-01-05T15:00:00Z", endsAt: "2027-01-05T15:30:00Z", day: "2027-01-05", lastDay: null, person: "Ann Example", note: "leak-me" };
  const event = { key: "event.701", source: "event", id: "701", title: "Pantry day", startsAt: null, endsAt: null, day: "2027-01-09", lastDay: "2027-01-10", time: "9 AM to noon", place: "The park" };
  it("adds, moves and takes off, once each, and never says who", async () => {
    await connected();
    items = [booked, event, { key: "x", source: "gift", title: "Not a kind", day: "2027-01-05" }];
    expect(await syncCalendar(on)).toEqual({ changed: 2, left: 0 });
    expect(JSON.stringify([...events.values()])).not.toMatch(/Ann|leak-me|Not a kind/);
    const [a, b] = [...events.values()];
    expect(a).toMatchObject({ summary: "Booked: Volunteering call", start: { dateTime: booked.startsAt } });
    expect(b).toMatchObject({ summary: "Pantry day", location: "The park", start: { date: "2027-01-09" }, end: { date: "2027-01-11" } });
    expect(calls.filter((c) => c.method !== "GET").every((c) => c.query.get("sendUpdates") === "none")).toBe(true);
    calls = [];
    expect(await syncCalendar(on)).toEqual({ changed: 0, left: 0 });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    items = [{ ...booked, startsAt: "2027-01-06T15:00:00Z", endsAt: "2027-01-06T15:30:00Z", day: "2027-01-06" }];
    expect(await syncCalendar(on)).toEqual({ changed: 2, left: 0 });
    expect(events.get(a.id)).toMatchObject({ start: { dateTime: "2027-01-06T15:00:00Z" } });
    expect(events.get(b.id)!.status).toBe("cancelled");
    // An id Google has seen before is put back by changing it.
    items = [event];
    await syncCalendar(on);
    expect([events.get(b.id)!.status, events.get(a.id)!.status]).toEqual(["confirmed", "cancelled"]);
  });
  it("puts a meeting of everyone on each day it falls on: what, when and where, never its link, its notes or who comes", async () => {
    await connected();
    meetings = [{ id: "a6MWK0000000001AAA", title: "Team meeting", day: "2027-03-01", start: "10:00", minutes: 60, repeats: "week", until: "2027-03-29", place: "Office", skips: ["2027-03-08"], link: "https://us06web.zoom.us/j/1", notes: "leak-me", host: "leak-me", people: ["leak-me"] }, { id: "odd" }];
    expect(await syncCalendar(on)).toEqual({ changed: 4, left: 0 });
    // Ten in the morning on both sides of the day the clocks change.
    expect([...events.values()].map((e) => [e.summary, e.location, (e.start as { dateTime: string }).dateTime])).toEqual([["2027-03-01T15", 0], ["2027-03-15T14", 0], ["2027-03-22T14", 0], ["2027-03-29T14", 0]].map(([h]) => ["Team meeting", "Office", `${h}:00:00Z`]));
    expect(JSON.stringify([...events.values()])).not.toMatch(/leak-me|zoom/);
    meetings = [{ ...(meetings[0] as object), skips: ["2027-03-08", "2027-03-15"] }];
    expect(await syncCalendar(on)).toEqual({ changed: 1, left: 0 });
  });
  it("puts right what someone changed there, and leaves what people added and what is over", async () => {
    await connected();
    items = [booked];
    await syncCalendar(on);
    const [id] = events.keys();
    events.set(id, { ...events.get(id)!, summary: "Changed by hand" });
    events.set("staff1", stamped("staff1", { summary: "Lunch", start: { date: "2027-01-05" }, end: { date: "2027-01-06" } }));
    const past = (await lineFor({ ...booked, key: "booking.old", startsAt: "2026-12-30T15:00:00Z", endsAt: "2026-12-30T15:30:00Z", day: "2026-12-30" }))!;
    events.set(past.id, stamped(past.id, past.body));
    expect(await syncCalendar(on)).toEqual({ changed: 1, left: 0 });
    expect([events.get(id)!.summary, events.get("staff1")!.summary, events.get(past.id)!.status]).toEqual(["Booked: Volunteering call", "Lunch", "confirmed"]);
  });
  it("does 40 changes in a run, soonest first, and the rest in the next", async () => {
    await connected();
    items = Array.from({ length: 45 }, (_, i) => ({ ...event, key: `event.${i}`, title: `Day ${i}`, day: `2027-0${i < 28 ? 1 : 2}-${String((i % 28) + 1).padStart(2, "0")}`, lastDay: null }));
    expect(await syncCalendar(on)).toEqual({ changed: 40, left: 5 });
    expect([...events.values()].some((e) => e.summary === "Day 44")).toBe(false);
    expect(await syncCalendar(on)).toEqual({ changed: 5, left: 0 });
  });
  it("does nothing while it isn't connected, and says when the connection ended or the calendar is gone", async () => {
    expect(await syncCalendar(on)).toBeNull();
    const ck = await connected();
    calendars = [];
    await nudgeCalendar(on);
    expect((await (await get(ck, "/events/2027-01-01/2027-01-31")).json<GoogleEvents>()).state).toBe("lapsed");
    expect(await finish(ck, await started(ck))).toContain("google=connected");
    expect(calendars.length).toBe(1);
    forgetCalendarKey();
    fresh = () => json({ error: "invalid_grant" }, 400);
    expect((await (await get(ck, "/events/2027-01-01/2027-01-31")).json<GoogleEvents>()).state).toBe("lapsed");
    expect((await (await get(ck, "/setup/state")).json<GoogleSetup>()).state).toBe("lapsed");
  });
});

describe("what staff add", () => {
  const list = async (ck: string) => (await get(ck, "/events/2027-01-01/2027-01-31")).json<GoogleEvents>();
  it("adds one once for each press, changes it as the page saw it, and takes it off", async () => {
    const ck = await connected();
    for (let i = 0; i < 2; i++) expect((await post(ck, "/events/add", FORM, KEY)).status).toBe(200);
    let d = await list(ck);
    expect(d.events).toEqual([expect.objectContaining({ title: "Staff meeting", startsAt: FORM.startsAt, day: "2027-01-05", place: "Office", notes: "Bring the plan.", repeats: false })]);
    const [e] = d.events;
    expect((await post(ck, `/events/${e.id}/change`, { ...FORM, allDay: true, startsAt: "", endsAt: "", day: "2027-01-07", lastDay: "2027-01-08", etag: e.etag })).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", match: e.etag, body: { start: { date: "2027-01-07", dateTime: null }, end: { date: "2027-01-09", dateTime: null } } });
    expect(await (await post(ck, `/events/${e.id}/change`, { ...FORM, etag: e.etag })).json()).toEqual({ error: "changed" });
    expect((await post(ck, `/events/${e.id}/remove`, { etag: e.etag })).status).toBe(409);
    d = await list(ck);
    expect(d.events[0]).toMatchObject({ startsAt: null, day: "2027-01-07", lastDay: "2027-01-08" });
    for (let i = 0; i < 2; i++) expect((await post(ck, `/events/${e.id}/remove`, { etag: d.events[0].etag })).status).toBe(200);
    expect((await list(ck)).events).toEqual([]);
    const rows = (await log()).slice(1);
    expect(rows.map((r) => [r.action, r.outcome])).toEqual([["calendar.event.add", "ok"], ["calendar.event.add", "ok"], ["calendar.event.change", "ok"], ["calendar.event.change", "error"], ["calendar.event.remove", "error"], ["calendar.event.remove", "ok"], ["calendar.event.remove", "ok"]]);
    expect(JSON.stringify(rows)).not.toMatch(/meeting|Office|plan|2027/);
  });
  it("shows words only, never the app's own lines, and changes neither those nor a repeating one", async () => {
    const ck = await connected();
    items = [{ key: "class.1", source: "class", id: "1", title: "Class: Cohort 9, week 1", startsAt: "2027-01-05T23:00:00Z", endsAt: "2027-01-06T00:30:00Z", day: "2027-01-05", lastDay: null }];
    await syncCalendar(on);
    const [ours] = events.values();
    events.set("typed", stamped("typed", { description: "<b>Agenda</b><br>One &amp; two<script>x</script>", htmlLink: "javascript:alert(1)", recurringEventId: "series", start: { dateTime: "2027-01-05T22:00:00-05:00" }, end: { dateTime: "2027-01-05T23:00:00-05:00" }, attendees: [{ email: "leak@example.org" }] }));
    const d = await list(ck);
    expect(d.events).toEqual([expect.objectContaining({ id: "typed", title: "No title", notes: "Agenda\nOne & twox", url: null, repeats: true, day: "2027-01-05", startsAt: "2027-01-06T03:00:00Z" })]);
    expect(JSON.stringify(d)).not.toContain("leak");
    for (const e of [ours, events.get("typed")!]) expect(await (await post(ck, `/events/${e.id}/change`, { ...FORM, etag: e.etag })).json()).toEqual({ error: "event_gone" });
    await post(ck, `/events/${ours.id}/remove`, { etag: ours.etag });
    expect(events.get(ours.id)!.status).toBe("confirmed");
  });
  it("refuses what makes no sense before Google is asked", async () => {
    const ck = await connected();
    for (const bad of [{ title: " " }, { title: "x".repeat(121) }, { endsAt: FORM.startsAt }, { allDay: true }, { notes: 7 }, { attendees: ["a@example.org"] }]) expect([bad, (await post(ck, "/events/add", { ...FORM, ...bad }, KEY)).status]).toEqual([bad, 400]);
    expect((await post(ck, "/events/add", FORM)).status).toBe(400);
    expect((await post(ck, "/events/typed/change", { ...FORM, etag: "*" })).status).toBe(400);
    expect((await post(ck, "/events/typed/remove", { etag: '"1"', all: true })).status).toBe(400);
    for (const p of ["/events/2027-01-31/2027-01-01", "/events/2027-01-01/2027-06-01", "/events/2027-01-01/2027-01-31?q=x"]) expect((await get(ck, p)).status).toBe(400);
    expect(calls).toEqual([]);
  });
  it("is not for someone who only runs classes, nor while Salesforce can't say who someone is", async () => {
    const ck = await connected();
    for (const [t, want] of [["facilitator", 403], ["?", 502], ["k9", 200]] as const) {
      track = t;
      expect([t, (await get(ck, "/events/2027-01-01/2027-01-31")).status]).toEqual([t, want]);
    }
    expect((await call(on, `${G}/events/2027-01-01/2027-01-31`)).status).toBe(401);
  });
  it("says so when Google doesn't answer, and keeps the rest of the page working", async () => {
    const ck = await connected();
    fail = 503;
    expect(await list(ck)).toEqual({ state: "down", events: [] });
    expect((await post(ck, "/events/add", FORM, KEY)).status).toBe(502);
  });
  it("runs on made-up events on localhost", async () => {
    const mock = makeEnv({ DEV_MOCK: "1" }), ck = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const d = await (await call(mock, `${LOCAL}/api/google-calendar/events/2027-01-01/2027-01-31`, { cookie: ck })).json<GoogleEvents>();
    expect([d.state, d.events.length > 0]).toEqual(["ok", true]);
  });
});
