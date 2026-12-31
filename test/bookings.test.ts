// Bookings, the staff side (worker/bookings.ts), the emails about them (booking-mail.ts) and the sums both sides share (src/lib/booking.ts).
// Salesforce (WCF_AppBookings) decides who sees which and what is open; these tests check what the Worker refuses, passes on, sends and
// logs. The member side is in member-isolation.test.ts. Everyone here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOOKING_LENGTHS, BOOKING_MAX, BOOKING_TRACKS, BOOKING_WHO, byDay, daysShown, eventProblem, hoursProblem, hoursText, isDayText, momentText, onDays, shiftDay, weekdayOf,
  type BookingSetup, type CalendarData, type StaffBookings, type StaffBookingSaved,
} from "../src/lib/booking";
import { memberSteps } from "../src/lib/steps";
import { TODO_AREAS } from "../src/lib/todo";
import { TOOLS } from "../worker/agent-tools";
import { bookingNote, bookingReminders } from "../worker/booking-mail";
import { cleanTodo } from "../worker/todo";
import rulesClass from "../salesforce/classes/WCF_Bookings.cls?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TBOOKAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/bookings/`, SERVICE = `${SFHOST}/services/apexrest/wcfmemberbookings/v1`;
const ONE = "a6BWK0000000001AAA", KIND = "a6AWK0000000001AAA", CLOSED = "a6CWK0000000001AAA", ANN = "003WK000000ANNBKAA", REV = "0123456789abcdef0123456789abcdef";
const LATER = "2099-01-06T15:00:00Z", LINK = "https://us06web.zoom.us/j/12345678901?pwd=made.1";

const booking = (over: Record<string, unknown> = {}) => ({
  id: ONE, personId: ANN, person: "Ann Example", phone: "(555) 010-0100", kind: "Volunteering call", track: "community", how: "phone", link: null, startsAt: LATER, minutes: 30,
  note: "I can bring a truck.", status: "Booked", cancelledBy: null, bookedOn: "2026-12-30T15:00:00Z", email: "leak@example.org", ...over,
});
const kind = (over: Record<string, unknown> = {}) => ({
  id: KIND, rev: REV, name: "Volunteering call", about: "Events and how to help.", track: "community", who: "everyone", how: "phone", link: null, minutes: 30, hours: [{ day: 2, from: "09:00", to: "12:00" }], notice: 24, ahead: 21, on: true, secret: "leak-me", ...over,
});
const setup = () => ({ admin: true, tracks: [...BOOKING_TRACKS, "money"], kinds: [kind(), kind({ id: "nope" })], closed: [{ id: CLOSED, startsAt: "2099-01-01T05:00:00Z", endsAt: "2099-01-02T05:00:00Z", track: null, reason: "Office closed" }, { id: CLOSED }] });
const GOOD = { id: null, rev: null, name: "Service dog call", about: "", track: "k9", who: "handlers", how: "zoom", link: LINK, minutes: 30, hours: [{ day: 1, from: "10:00", to: "12:00" }], notice: 24, ahead: 14, on: true };

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, tell: boolean, reminders: unknown[];
const service = { SF_MEMBER_URL: SFHOST, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" };
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, APP_ORIGIN: BASE, MAIL_MODE: "outbox", BOOKING_MAIL: "0", MEMBER_BOOKING: "1", ...service });

beforeEach(async () => {
  for (const t of ["audit_log", "outbox"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  asked = []; refuse = null; tell = true; reminders = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (url === `${SFHOST}/services/oauth2/token`) return json({ access_token: "svc", instance_url: SFHOST });
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    if (url === `${SERVICE}/remind`) return json({ reminders });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length);
    asked.push({ method: init?.method ?? "GET", path, body });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "list") return json({ bookings: [booking(), booking({ id: "a6BWK0000000002AAA", personId: null, person: "Gone Person", phone: "(555) 010-0111", how: "zoom", link: "https://zoom.us.evil.example/j/1" }), booking({ status: "Maybe" }), { id: ONE }] });
    if (path.startsWith("calendar")) return json({
      today: "2026-12-31", from: "2026-12-27", to: "2027-01-02", admin: false, items: [
        { key: "booking.1", source: "booking", id: ONE, title: "Volunteering call", startsAt: "2026-12-31T15:00:00Z", endsAt: "2026-12-31T15:30:00Z", day: "2026-12-31", personId: ANN, person: "Ann Example", how: "phone", status: "Booked", track: "community", note: "leak-me" },
        { key: "event.1", source: "event", id: ANN, title: "Pantry day", startsAt: null, endsAt: null, day: "2027-01-02", lastDay: "2027-01-02", time: "9 AM to noon", place: "The park", person: "Not a person" },
        { key: "google.1", source: "google", id: ONE, title: "Not Salesforce's to say", day: "2027-01-01" }, { key: "x", source: "event", id: ONE, title: "No day" },
      ],
    });
    if (["kind", "close", "reopen", "setup"].includes(path)) return json({ ...setup(), ...(path === "close" ? { booked: 2 } : {}) });
    return json({ booking: booking(path === "settle" ? { status: body!.status } : path === "cancel" ? { status: "Cancelled", cancelledBy: "WCF" } : { startsAt: body!.startsAt }), tell, email: "ann@example.org" });
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function signIn(e = live): Promise<string> {
  const state = new URL((await call(e, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, e = live, write = true) {
  const r = await call(e, `${BASE}/api/bookings${path}`, { method: "POST", cookie: await signIn(e), write, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'booking%' ORDER BY id").all<Record<string, unknown>>()).results;
const held = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox").first<{ n: number }>())!.n;

describe("reading", () => {
  it("gives the bookings, never an address, a link that isn't Zoom's or a phone number of a person who is gone", async () => {
    const text = await (await call(live, `${BASE}/api/bookings`, { cookie: await signIn() })).text(), d = JSON.parse(text) as StaffBookings;
    expect(d.bookings.map((b) => [b.id, b.person, b.phone, b.link, b.note])).toEqual([[ONE, "Ann Example", "(555) 010-0100", null, "I can bring a truck."], ["a6BWK0000000002AAA", null, null, null, "I can bring a truck."]]);
    expect(text).not.toMatch(/leak|evil|Gone Person/);
  });
  it("gives a stretch of days, and drops what it can't read", async () => {
    const d = await (await call(live, `${BASE}/api/bookings/calendar/2026-12-27/2027-01-02`, { cookie: await signIn() })).json<CalendarData>();
    expect(asked.at(-1)!.path).toBe("calendar?from=2026-12-27&to=2027-01-02");
    expect(d.items.map((i) => [i.key, i.person, i.time, i.lastDay])).toEqual([["booking.1", "Ann Example", null, null], ["event.1", null, "9 AM to noon", null]]);
    expect(JSON.stringify(d)).not.toContain("leak-me");
    asked = [];
    for (const p of ["2027-01-02/2026-12-27", "2026-12-01/2027-03-01", "2026-02-30/2026-03-02", "today/tomorrow"]) expect((await call(live, `${BASE}/api/bookings/calendar/${p}`, { cookie: await signIn() })).status).toBe(400);
    expect((await call(live, `${BASE}/api/bookings?person=${ANN}`, { cookie: await signIn() })).status).toBe(400);
    expect((await call(live, `${BASE}/api/bookings`)).status).toBe(401);
    expect(asked).toEqual([]);
  });
  it("gives what can be booked, and says no when Salesforce does", async () => {
    const d = await (await call(live, `${BASE}/api/bookings/setup`, { cookie: await signIn() })).json<BookingSetup>();
    expect([d.tracks, d.kinds.length, d.closed.length, d.kinds[0].link]).toEqual([[...BOOKING_TRACKS], 1, 1, ""]);
    expect(JSON.stringify(d)).not.toContain("leak-me");
    refuse = [403, "forbidden"];
    for (const p of ["", "/setup", "/calendar/2026-12-27/2027-01-02"]) expect((await call(live, `${BASE}/api/bookings${p}`, { cookie: await signIn() })).status).toBe(403);
  });
});

describe("what can be booked", () => {
  it("sends the whole form, and refuses anything out of bounds before Salesforce is asked", async () => {
    expect((await send("/kind", GOOD)).status).toBe(200);
    expect(asked.at(-1)).toEqual({ method: "POST", path: "kind", body: { ...GOOD, about: null } });
    expect((await send("/kind", { ...GOOD, id: KIND, rev: REV, how: "phone", link: "left over" })).status).toBe(200);
    expect(asked.at(-1)!.body).toMatchObject({ id: KIND, rev: REV, link: null });
    asked = [];
    for (const bad of [{ id: KIND }, { rev: REV }, { name: " " }, { name: "x".repeat(BOOKING_MAX.name + 1) }, { about: "x".repeat(BOOKING_MAX.about + 1) }, { track: "facilitator" }, { who: "nobody" }, { how: "text" }, { minutes: 25 }, { notice: -1 }, { ahead: 0 }, { ahead: BOOKING_MAX.ahead + 1 }, { on: "yes" }, { owner: USER }])
      expect([bad, (await send("/kind", { ...GOOD, ...bad })).status]).toEqual([bad, 400]);
    for (const link of ["", "http://us06web.zoom.us/j/1", "https://zoom.us.evil.example/j/12345678901"]) expect((await send("/kind", { ...GOOD, link })).body).toEqual({ error: "bad_link" });
    for (const hours of [[], [{ day: 1, from: "10:00", to: "10:15" }], [{ day: 8, from: "10:00", to: "12:00" }], [{ day: 1, from: "10:00", to: "12:00" }, { day: 1, from: "11:00", to: "13:00" }]]) expect((await send("/kind", { ...GOOD, hours })).body).toEqual({ error: "bad_hours" });
    expect((await send("/kind", { ...GOOD, hours: [], on: false })).status).toBe(200);
    expect((await send("/kind", GOOD, live, false)).status).toBe(403);
    expect(asked.length).toBe(1);
  });
  it("closes a time and says how many bookings stand inside it", async () => {
    const b = { startsAt: "2099-01-01T05:00:00Z", endsAt: "2099-01-02T05:00:00Z", track: null, reason: "Office closed" };
    expect((await send("/close", b)).body).toMatchObject({ booked: 2, closed: [{ id: CLOSED }] });
    expect(asked.at(-1)!.body).toEqual(b);
    expect((await send("/reopen", { id: CLOSED })).status).toBe(200);
    for (const bad of [{ endsAt: b.startsAt }, { startsAt: "2020-01-01T05:00:00Z", endsAt: "2020-01-02T05:00:00Z" }]) expect((await send("/close", { ...b, ...bad })).body).toEqual({ error: "bad_time" });
    for (const bad of [{ track: "money" }, { reason: "x".repeat(BOOKING_MAX.reason + 1) }, { startsAt: "2099-01-01" }]) expect((await send("/close", { ...b, ...bad })).status).toBe(400);
    expect((await log()).map((r) => [r.action, r.record_id, r.outcome])).toEqual([["booking.close", null, "ok"], ["booking.reopen", CLOSED, "ok"]]);
    expect(JSON.stringify(await log())).not.toMatch(/Office|2099/);
  });
});

describe("one booking", () => {
  it("is settled, moved or cancelled as the page saw it, and the log has the step and the record only", async () => {
    expect((await send(`/${ONE}/settle`, { was: "Booked", status: "Done" })).body).toMatchObject({ booking: { status: "Done" } });
    expect((await send(`/${ONE}/move`, { was: LATER, startsAt: "2099-01-07T15:00:00Z" })).body).toMatchObject({ booking: { startsAt: "2099-01-07T15:00:00Z" }, told: "off" });
    expect((await send(`/${ONE}/cancel`, {})).body).toMatchObject({ booking: { status: "Cancelled", cancelledBy: "WCF" }, told: "off" });
    expect(asked.map((a) => a.body)).toEqual([{ id: ONE, was: "Booked", status: "Done" }, { id: ONE, was: LATER, startsAt: "2099-01-07T15:00:00Z" }, { id: ONE }]);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([["booking.settle", ONE, "ok", "Done"], ["booking.move", ONE, "ok", null], ["booking.cancel", ONE, "ok", null]]);
    expect(JSON.stringify(rows)).not.toMatch(/Ann|truck|2099|Volunteering|example\.org/);
    expect(await held()).toBe(0);
  });
  it("refuses what makes no sense, and passes on Salesforce's reasons", async () => {
    for (const [p, b] of [[`/${ONE}/settle`, { was: "Booked", status: "Cancelled" }], [`/${ONE}/settle`, { status: "Done" }], [`/${ONE}/cancel`, { note: "x" }], [`/${ONE}/move`, { was: LATER, startsAt: "2020-01-07T15:00:00Z" }], ["/not-an-id/cancel", {}]] as const)
      expect((await send(p, b)).status).toBe(400);
    expect(asked).toEqual([]);
    for (const code of ["changed", "not_yet", "taken"]) {
      refuse = [409, code];
      expect(await send(`/${ONE}/move`, { was: LATER, startsAt: "2099-01-07T15:00:00Z" })).toEqual({ status: 409, body: { error: code } });
    }
    refuse = [403, "forbidden"];
    expect((await send(`/${ONE}/cancel`, {})).status).toBe(403);
    expect((await log()).map((r) => [r.outcome, r.detail])).toEqual([["error", "changed"], ["error", "not_yet"], ["error", "taken"], ["denied", "forbidden"]]);
  });
  it("writes to the person only once WCF turned those emails on, and never when there is nothing to tell", async () => {
    const on = { ...live, BOOKING_MAIL: "1" };
    expect((await send(`/${ONE}/cancel`, {}, on)).body.told).toBe("held");
    expect(await held()).toBe(1);
    tell = false;
    expect((await send(`/${ONE}/cancel`, {}, on)).body.told).toBeNull();
    expect(await held()).toBe(1);
  });
});

describe("the emails", () => {
  const notes = (["booked", "moved", "wcf_moved", "wcf_cancelled", "soon"] as const).flatMap((w) => (["phone", "zoom"] as const).map((how) => bookingNote(w, { startsAt: "2027-01-05T19:30:00Z", how }, BASE)));
  it("say when, and never what kind of booking, a program, a person or a link that joins", () => {
    for (const n of notes) {
      expect(n.lead).toContain("Tuesday, January 5 at 2:30 PM Eastern time");
      expect(JSON.stringify(n)).not.toMatch(/Resiliency|service dog|volunteer|zoom\.us|\/member\/book/i);
    }
    expect(new Set(notes.map((n) => n.subject)).size).toBe(4);
  });
  it("remind once an hour's run finds one, only while they are on, and the log has the count", async () => {
    reminders = [{ email: "ann@example.org", startsAt: LATER, how: "phone" }, { email: null, startsAt: LATER, how: "zoom" }, { email: "bo@example.org", startsAt: "soon", how: "phone" }];
    await bookingReminders(live);
    expect([await held(), await log()]).toEqual([0, []]);
    await bookingReminders({ ...live, BOOKING_MAIL: "1", MEMBER_BOOKING: "0" });
    expect(await held()).toBe(0);
    await bookingReminders({ ...live, BOOKING_MAIL: "1" });
    expect(await held()).toBe(1);
    expect((await log()).map((r) => [r.action, r.detail])).toEqual([["booking.reminders", "1 sent"]]);
  });
});

describe("around it", () => {
  it("waits for staff on the day and after, by name and kind, never with the note or the phone number", () => {
    const got = cleanTodo({ areas: { bookings: [{ id: ONE, contactId: ANN, who: "Ann Example", kind: "Volunteering call", startsAt: "2026-12-31T15:00:00Z", over: true, note: "leak-me", phone: "leak-me" }] } });
    expect(got.items).toEqual([expect.objectContaining({ area: "bookings", href: "/calendar?tab=bookings" })]);
    expect(JSON.stringify(got)).toContain("Ann Example");
    expect(JSON.stringify(got)).not.toMatch(/leak-me|003WK/);
    expect(TODO_AREAS.bookings.track).toBe("team");
  });
  it("is on My steps until it is over, and stays there when WCF cancelled it", () => {
    const b = { ref: "r", name: "Volunteering call", how: "phone" as const, startsAt: LATER, minutes: 30, off: false, joinUrl: null, note: "leak-me" };
    const steps = memberSteps({ bookings: [b, { ...b, startsAt: "2020-01-01T15:00:00Z" }, { ...b, off: true }] } as Parameters<typeof memberSteps>[0], "2099-01-05");
    expect(steps.filter((s) => s.kind === "booked").map((s) => [s.due, (s as { off: boolean }).off])).toEqual([["2099-01-06", false], ["2099-01-06", true]]);
    expect(JSON.stringify(steps)).not.toContain("leak-me");
  });
  it("is no agent's to read", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/booking|calendar/i);
  });
  it("has the same limits as Salesforce", () => {
    expect(rulesClass).toContain(`LENGTHS = new Set<Integer>{ ${BOOKING_LENGTHS.join(", ")} }`);
    expect(rulesClass).toContain(`NOTE_MAX = ${BOOKING_MAX.note}, AHEAD_MAX = ${BOOKING_MAX.ahead}, WINDOWS_MAX = ${BOOKING_MAX.windows};`);
    expect(rulesClass).toContain(`WHO = new Set<String>{ ${BOOKING_WHO.map((x) => `'${x}'`).join(", ")} }`);
  });
  it("shows a track its own bookings on localhost, and changes them", async () => {
    const mock = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: "k9" }), ck = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const all = await (await call(mock, `${LOCAL}/api/bookings`, { cookie: ck })).json<StaffBookings>();
    expect(new Set(all.bookings.map((b) => b.track))).toEqual(new Set(["k9"]));
    const past = all.bookings.find((b) => b.status === "Booked" && Date.parse(b.startsAt) < Date.now())!;
    const r = await call(mock, `${LOCAL}/api/bookings/${past.id}/settle`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ was: "Booked", status: "Done" }) });
    expect((await r.json<StaffBookingSaved>()).booking.status).toBe("Done");
    const no = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: "facilitator" });
    expect((await call(no, `${LOCAL}/api/bookings`, { cookie: cookieFrom(await call(no, `${LOCAL}/auth/login`)) })).status).toBe(403);
  });
});

describe("the sums", () => {
  it("puts open times under their Eastern day, also late in the evening and when the clocks change", () => {
    expect(byDay(["2027-01-06T02:00:00Z", "2027-01-05T15:00:00Z", "2027-01-06T15:00:00Z"])).toEqual([{ day: "2027-01-05", times: ["2027-01-05T15:00:00Z", "2027-01-06T02:00:00Z"] }, { day: "2027-01-06", times: ["2027-01-06T15:00:00Z"] }]);
    expect([momentText("2027-03-12T15:00:00Z"), momentText("2027-03-15T14:00:00Z")]).toEqual(["Friday, March 12 at 10:00 AM Eastern time", "Monday, March 15 at 10:00 AM Eastern time"]);
  });
  it("shows whole weeks from Sunday, and moves by a week or a month", () => {
    const week = daysShown("week", "2026-12-31"), month = daysShown("month", "2027-02-10");
    expect([week[0], week[6], week.length]).toEqual(["2026-12-27", "2027-01-02", 7]);
    expect([month[0], month.at(-1), month.length % 7]).toEqual(["2027-01-31", "2027-03-06", 0]);
    expect([shiftDay("week", "2026-12-31", 1), shiftDay("month", "2027-01-31", 1), shiftDay("month", "2027-01-31", -2)]).toEqual(["2027-01-07", "2027-02-28", "2026-11-30"]);
    expect([weekdayOf("2027-01-04"), weekdayOf("2027-01-03"), isDayText("2027-02-29"), isDayText("2028-02-29")]).toEqual([1, 7, false, true]);
  });
  it("puts something on each day it is on, and not on the next when it ends at midnight", () => {
    const days = ["2027-01-04", "2027-01-05", "2027-01-06"], timed = (startsAt: string, endsAt: string) => onDays({ day: "2027-01-04", lastDay: null, startsAt, endsAt }, days);
    expect(timed("2027-01-04T15:00:00Z", "2027-01-05T05:00:00Z")).toEqual(["2027-01-04"]);
    expect(timed("2027-01-04T15:00:00Z", "2027-01-05T15:00:00Z")).toEqual(["2027-01-04", "2027-01-05"]);
    expect(onDays({ day: "2027-01-05", lastDay: "2027-01-09", startsAt: null, endsAt: null }, days)).toEqual(["2027-01-05", "2027-01-06"]);
  });
  it("says what is wrong with open hours and with an event", () => {
    expect(hoursProblem([{ day: 1, from: "09:00", to: "12:00" }, { day: 1, from: "12:00", to: "13:00" }], 30)).toBeNull();
    expect(hoursProblem([{ day: 1, from: "09:00", to: "12:00" }, { day: 1, from: "11:30", to: "13:00" }], 30)).toContain("Monday");
    expect(hoursText([{ day: 3, from: "13:00", to: "16:30" }, { day: 1, from: "09:00", to: "12:00" }])).toBe("Monday 9 AM to 12 PM. Wednesday 1 PM to 4:30 PM.");
    const e = { title: "Meeting", allDay: false, day: "", lastDay: "", startsAt: "2027-01-05T15:00:00Z", endsAt: "2027-01-05T16:00:00Z", place: "", notes: "" };
    expect(eventProblem(e)).toBeNull();
    for (const bad of [{ title: " " }, { endsAt: e.startsAt }, { startsAt: "" }, { allDay: true }, { allDay: true, day: "2027-01-06", lastDay: "2027-01-05" }]) expect(eventProblem({ ...e, ...bad })).not.toBeNull();
  });
});
