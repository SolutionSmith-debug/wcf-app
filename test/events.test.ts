// Event check-in, volunteer hours and finding volunteers by skill (events-staff.ts, event-pass.ts, member-pass.ts).
// Sample-data mode walks every staff step; a stubbed Salesforce checks that answers are re-shaped field by field,
// that Salesforce's reasons for saying no reach staff, and that the activity log names the event, never the person.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { resetMock } from "../worker/mock";
import { resetEventsMock } from "../worker/events-mock";
import { makePass, readPass } from "../worker/event-pass";
import { seal } from "../worker/crypto";
import { checkedInText, hoursWentIn, needsAgreement, type EventDetail, type EventPerson, type EventsList, type HoursLog, type PeopleAsk, type VolunteerMap, type VolunteerMatches } from "../src/lib/events-types";
import { FLORIDA_AREAS, countyTitle, isAreaId, placeName, stateOf } from "../src/lib/volunteer-areas";
import { countAreas, namesOf, placedIn } from "../worker/volunteer-map";

const LOCAL = "http://localhost:5173";
const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const ASSETS = { fetch: async () => new Response("<!doctype html><title>app</title>", { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
const mockEnv = makeEnv({ DEV_MOCK: "1", ASSETS });

const TODAY_EV = "701SAMPLE000011AAA", LATER_EV = "701SAMPLE000012AAA", PAST_EV = "701SAMPLE000006AAA";
const AVERY = "003SAMPLE0000101", BLAKE = "003SAMPLE0000102", CASEY = "003SAMPLE0000103";

async function signIn(): Promise<string> {
  const r = await call(mockEnv, `${LOCAL}/auth/login?return=/check-in`);
  return cookieFrom(r);
}
const get = (ck: string, path: string) => call(mockEnv, `${LOCAL}${path}`, { cookie: ck });
const post = (ck: string, path: string, body: unknown) => call(mockEnv, `${LOCAL}${path}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body) });
const person = (d: EventDetail, id: string) => d.people.find((p) => p.contactId === id);

type LogRow = { action: string; record_id: string | null; outcome: string; detail: string | null };
async function eventLog(): Promise<LogRow[]> {
  return (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'event.%' OR action LIKE 'volunteer.%' ORDER BY id").all<LogRow>()).results;
}

beforeEach(async () => {
  resetMock();
  resetEventsMock();
  await env.DB.exec("DELETE FROM audit_log");
});
afterEach(() => vi.restoreAllMocks());

describe("volunteer passes", () => {
  it("open only as passes made with the app's key for a Contact", async () => {
    const pass = await makePass(KEY, BLAKE);
    expect(pass.startsWith("WCFP1.")).toBe(true);
    expect(pass).not.toContain(BLAKE);
    expect(await readPass(KEY, pass)).toBe(BLAKE);
    // Another sealed value (a different label), a changed pass, junk and something too long are all refused.
    expect(await readPass(KEY, "WCFP1." + (await seal(KEY, `other|${BLAKE}`)))).toBeNull();
    expect(await readPass(KEY, pass.slice(0, -2) + (pass.endsWith("A") ? "BB" : "AA"))).toBeNull();
    expect(await readPass(KEY, "WCFP1.not-a-pass")).toBeNull();
    expect(await readPass(KEY, BLAKE)).toBeNull();
    expect(await readPass(KEY, pass + "A".repeat(200))).toBeNull();
    expect(await readPass("AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=", pass)).toBeNull();
    await expect(makePass(KEY, "001SAMPLE0000001")).rejects.toThrow();
  });
});

describe("event check-in (sample data)", () => {
  it("lists events and one event's list, and refuses anything else", async () => {
    expect((await call(mockEnv, `${LOCAL}/api/events`)).status).toBe(401);
    const ck = await signIn();
    const list = await (await get(ck, "/api/events")).json<EventsList>();
    expect(list.events.map((e) => e.id)).toContain(TODAY_EV);
    expect(list.events.find((e) => e.id === TODAY_EV)).toMatchObject({ open: true, signedUp: 3, checkedIn: 0 });
    expect(list.events.find((e) => e.id === LATER_EV)?.open).toBe(false);
    const d = await (await get(ck, `/api/events/${TODAY_EV}`)).json<EventDetail>();
    expect(d.people.map((p) => p.name)).toEqual(["Blake Example", "Finley Placeholder", "Avery Sample", "Casey Testperson"]);
    expect(Object.keys(d.people[0]).sort()).toEqual(["agreed", "came", "checkedInAt", "checkedOutAt", "contactId", "hours", "method", "name", "own", "signup"]);
    expect((await get(ck, "/api/events?id=x")).status).toBe(400);
    expect((await get(ck, `/api/events/${TODAY_EV}?contact=${AVERY}`)).status).toBe(400);
    expect((await get(ck, "/api/events/not-an-id")).status).toBe(400);
    expect((await get(ck, "/api/events/701SAMPLE000099AAA")).status).toBe(404);
  });

  it("says who has no volunteer agreement yet, and checks them in all the same", async () => {
    const ck = await signIn();
    let d = await (await get(ck, `/api/events/${TODAY_EV}`)).json<EventDetail>();
    const casey = d.people.find((p) => p.name === "Casey Testperson")!;
    expect(d.people.filter(needsAgreement).map((p) => p.name)).toEqual(["Casey Testperson"]);
    expect(checkedInText(d.people.find((p) => p.name === "Avery Sample")!, "Avery Sample is checked in.")).toBe("Avery Sample is checked in.");
    d = await (await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: casey.contactId })).json<EventDetail>();
    expect(d.last).toMatchObject({ came: true, agreed: false });
    expect(checkedInText(d.last!, "Casey Testperson is checked in.")).toBe("Casey Testperson is checked in. No agreement yet: hand them the app or a paper form.");
    await post(ck, `/api/events/${TODAY_EV}/undo`, { contactId: casey.contactId });
    // Nobody is counted who isn't coming, or when Salesforce didn't say.
    const who = (more: Partial<EventPerson>): EventPerson => ({ ...casey, ...more });
    expect([who({}), who({ signup: null, came: true })].map(needsAgreement)).toEqual([true, true]);
    for (const not of [who({ agreed: null }), who({ agreed: true }), who({ signup: "Canceled" }), who({ signup: "Sent" }), who({ signup: "Prospect" }), who({ signup: null })]) expect(needsAgreement(not)).toBe(false);
  });

  it("checks in by tap, checks out with hours, changes hours, and undoes", async () => {
    const ck = await signIn();
    // Writes need the app's header.
    expect((await call(mockEnv, `${LOCAL}/api/events/${TODAY_EV}/checkin`, { method: "POST", cookie: ck, body: JSON.stringify({ contactId: AVERY }) })).status).toBe(403);
    let d = await (await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: AVERY })).json<EventDetail>();
    expect(d.last).toMatchObject({ contactId: AVERY, came: true, method: "Tap", hours: null });
    expect(d.event.checkedIn).toBe(1);
    // Twice is still once.
    d = await (await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: AVERY })).json<EventDetail>();
    expect(d.event.checkedIn).toBe(1);
    d = await (await post(ck, `/api/events/${TODAY_EV}/checkout`, { contactId: AVERY })).json<EventDetail>();
    expect(d.last?.checkedOutAt).toBeTruthy();
    expect(d.last?.hours).toBe(0.25);
    d = await (await post(ck, `/api/events/${TODAY_EV}/hours`, { contactId: AVERY, hours: 2.5 })).json<EventDetail>();
    expect(person(d, AVERY)?.hours).toBe(2.5);
    for (const hours of [2.3, 0, -1, 25, "3", null]) {
      const r = await post(ck, `/api/events/${TODAY_EV}/hours`, { contactId: AVERY, hours });
      expect(r.status, String(hours)).toBe(400);
      expect((await r.json<{ error: string }>()).error).toBe("bad_hours");
    }
    d = await (await post(ck, `/api/events/${TODAY_EV}/undo`, { contactId: AVERY })).json<EventDetail>();
    expect(person(d, AVERY)).toMatchObject({ came: false, signup: "Confirmed" });
    expect((await (await post(ck, `/api/events/${TODAY_EV}/checkout`, { contactId: AVERY })).json<{ error: string }>()).error).toBe("not_checked_in");
    // Only Tap and Walk-in can be asked for; a scan goes through the pass.
    expect((await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: AVERY, method: "Scan" })).status).toBe(400);
    expect((await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: "001SAMPLE0000001" })).status).toBe(400);
    // Check-in is open from the day before to the day after.
    const late = await post(ck, `/api/events/${LATER_EV}/checkin`, { contactId: AVERY });
    expect([late.status, (await late.json<{ error: string }>()).error]).toEqual([400, "not_open"]);
    // The log names the event and what was done, never the person.
    const log = await eventLog();
    expect(log.map((l) => [l.action, l.outcome])).toEqual([
      ["event.checkin", "ok"], ["event.checkin", "ok"], ["event.checkout", "ok"], ["event.hours", "ok"], ["event.undo", "ok"],
      ["event.checkout", "denied"], ["event.checkin", "denied"],
    ]);
    expect(log.every((l) => l.record_id === TODAY_EV || l.record_id === LATER_EV)).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Avery|Sample|003SAMPLE/);
  });

  it("checks in by scanned pass, and refuses anything that isn't one", async () => {
    const ck = await signIn();
    const d = await (await post(ck, `/api/events/${TODAY_EV}/scan`, { code: await makePass(KEY, BLAKE) })).json<EventDetail>();
    expect(d.last).toMatchObject({ contactId: BLAKE, name: "Blake Example", came: true, method: "Scan" });
    for (const code of ["WCFP1.forged", BLAKE, "https://example.org/", "WCFP1." + (await seal(KEY, `other|${CASEY}`)), 42]) {
      const r = await post(ck, `/api/events/${TODAY_EV}/scan`, { code });
      expect(r.status, String(code)).toBe(400);
    }
    const log = await eventLog();
    expect(log[0]).toMatchObject({ action: "event.checkin", outcome: "ok", detail: "scan", record_id: TODAY_EV });
    expect(log.filter((l) => l.detail === "not_a_pass")).toHaveLength(4);
  });

  it("fills in the same hours for everyone without them, and keeps hours already given", async () => {
    const ck = await signIn();
    await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: AVERY });
    await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: BLAKE });
    await post(ck, `/api/events/${TODAY_EV}/hours`, { contactId: BLAKE, hours: 1 });
    const d = await (await post(ck, `/api/events/${TODAY_EV}/hours-all`, { hours: 3 })).json<EventDetail>();
    expect(d.updated).toBe(1);
    expect([person(d, AVERY)?.hours, person(d, BLAKE)?.hours]).toEqual([3, 1]);
    expect((await post(ck, `/api/events/${TODAY_EV}/hours-all`, { hours: 17 })).status).toBe(400);
  });

  it("adds walk-ins with a name and an email or mobile, and sends look-alikes back to search", async () => {
    const ck = await signIn();
    const no = async (body: Record<string, unknown>) => (await (await post(ck, `/api/events/${TODAY_EV}/walkin`, body)).json<{ error: string }>()).error;
    expect(await no({ firstName: "", lastName: "Walker", email: "w@example.org" })).toBe("bad_name");
    expect(await no({ firstName: "Wren", lastName: "Walker" })).toBe("need_contact");
    expect(await no({ firstName: "Wren", lastName: "Walker", email: "not an email" })).toBe("bad_email");
    expect(await no({ firstName: "Wren", lastName: "Walker", phone: "555-01" })).toBe("bad_phone");
    expect(await no({ firstName: "Wren", lastName: "Walker", email: "taken@example.org" })).toBe("ambiguous");
    const d = await (await post(ck, `/api/events/${TODAY_EV}/walkin`, { firstName: " Wren ", lastName: "Walker", phone: "(561) 555-0199" })).json<EventDetail>();
    expect(d.last).toMatchObject({ name: "Wren Walker", came: true, method: "Walk-in" });
    // Someone found with "Find a person" is checked in as a walk-in too.
    const r = await (await post(ck, `/api/events/${TODAY_EV}/checkin`, { contactId: "003SAMPLE0000004", method: "Walk-in" })).json<EventDetail>();
    expect(r.last).toMatchObject({ name: "Alicia Moreno", method: "Walk-in", signup: "Completed" });
    const log = await eventLog();
    expect(JSON.stringify(log)).not.toMatch(/Wren|Walker|555|example\.org|Alicia/);
  });

  it("adds a volunteer or donor once, after showing whoever WCF may already have, and invites them", async () => {
    for (const t of ["members", "member_invites", "outbox"]) await env.DB.exec(`DELETE FROM ${t}`);
    const ck = await signIn();
    const P = { firstName: " Wynn ", lastName: "Newcomer", email: "Wynn@Example.org", phone: null, volunteer: true, invite: true, seen: [] as string[] };
    const add = async (x: Partial<typeof P> | Record<string, unknown>) => { const r = await post(ck, "/api/volunteers/add", { ...P, ...x }); return [r.status, await r.json<Record<string, unknown>>()] as const; };
    for (const [x, code] of [[{ firstName: "" }, "bad_name"], [{ email: "nope" }, "bad_email"], [{ phone: "12" }, "bad_phone"], [{ email: null, phone: "5615550188" }, "need_email"],
      [{ email: null, invite: false }, "need_contact"], [{ seen: ["x"] }, "bad_request"], [{ extra: 1 }, "bad_request"], [{ volunteer: "yes" }, "bad_request"]] as const)
      expect(await add(x), code).toEqual([400, { error: code }]);
    // Someone on file, by address, number or name: shown, and nothing is added or sent.
    expect((await add({ email: "jordan.reyes@example.com" }))[1]).toEqual({ same: [{ id: "003SAMPLE0000001", name: "Jordan Reyes", by: "email" }] });
    expect((await add({ firstName: "Jordan", lastName: "Reyes" }))[1]).toMatchObject({ same: [{ by: "name" }, { by: "name" }] });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM member_invites").first<{ n: number }>())!.n).toBe(0);
    const [status, made] = await add({});
    expect([status, made.invite]).toEqual([200, "held"]);
    const row = await env.DB.prepare("SELECT contact_id, status, source FROM member_invites").all();
    expect(row.results).toEqual([{ contact_id: made.added, status: "sent", source: "staff" }]);
    expect((await (await post(ck, "/api/volunteers/people", { q: "Newcomer" })).text())).toContain(String(made.added));
    // The answer got lost and they press again: the record just made, never a second one or a second email.
    expect((await add({}))[1]).toEqual({ same: [{ id: made.added, name: "Wynn Newcomer", by: "email" }] });
    // A donor without an invitation isn't on the volunteers list. An address that already opens an account adds nobody.
    const [, donor] = await add({ firstName: "Dot", email: null, phone: "(561) 555-0188", volunteer: false, invite: false });
    expect(donor.invite).toBe("no");
    expect((await (await post(ck, "/api/volunteers/people", { q: "Dot" })).text())).not.toContain(String(donor.added));
    const lines = await env.DB.prepare("SELECT action, record_id, detail FROM audit_log WHERE action IN ('person.add', 'account.invite') ORDER BY id").all();
    expect(lines.results.map((l) => [l.action, l.record_id])).toEqual([["person.add", made.added], ["account.invite", made.added], ["person.add", donor.added]]);
    expect(JSON.stringify(lines.results)).not.toMatch(/Wynn|example|555/i);
  });

  it("lets the other tracks add nobody", async () => {
    for (const track of ["k9", "resiliency", "facilitator"]) {
      const e = makeEnv({ DEV_MOCK: "1", ASSETS, DEV_MOCK_TRACK: track }), ck = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
      const r = await call(e, `${LOCAL}/api/volunteers/add`, { method: "POST", cookie: ck, write: true, body: "{}" });
      expect(r.status, track).toBe(403);
    }
  });

  it("allows the camera only on the check-in pages", async () => {
    const scan = await call(mockEnv, `${LOCAL}/check-in/${TODAY_EV}/scan`);
    expect(scan.headers.get("Permissions-Policy")).toContain("camera=(self)");
    for (const p of ["/", "/check-in", "/volunteers", "/member/pass", "/api/events"]) {
      expect((await call(mockEnv, `${LOCAL}${p}`)).headers.get("Permissions-Policy"), p).toContain("camera=()");
    }
  });
});

describe("volunteer hours and skills (sample data)", () => {
  const find = async (ck: string, ask: Partial<PeopleAsk> = {}) => (await post(ck, "/api/volunteers/people", ask)).json<VolunteerMatches>();

  it("shows the hours log and adds hours given on a past day", async () => {
    const ck = await signIn();
    const log = await (await get(ck, "/api/volunteers/hours")).json<HoursLog>();
    expect(log.totals).toMatchObject({ hoursYear: 6, volunteersYear: 3, hoursToFill: 1 });
    expect(log.top[0]).toMatchObject({ personId: AVERY, hours: 3 });
    expect((await get(ck, "/api/volunteers/hours?contact=x")).status).toBe(400);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const after = await (await post(ck, "/api/volunteers/hours", { contactId: CASEY, eventId: PAST_EV, day: today, hours: 4 })).json<HoursLog>();
    expect(after.totals.hoursYear).toBe(10);
    expect(after.rows[0]).toMatchObject({ personId: CASEY, hours: 4, method: "Entered" });
    const bad = async (body: Record<string, unknown>) => (await (await post(ck, "/api/volunteers/hours", { contactId: CASEY, eventId: PAST_EV, day: today, hours: 1, ...body })).json<{ error: string }>()).error;
    expect(await bad({ day: "2099-01-01" })).toBe("bad_day");
    expect(await bad({ day: "2020-01-01" })).toBe("bad_day");
    expect(await bad({ day: "yesterday" })).toBe("bad_day");
    expect(await bad({ hours: 0.1 })).toBe("bad_hours");
    expect(await bad({ eventId: "x" })).toBe("bad_request");
    expect((await eventLog()).map((l) => [l.action, l.record_id, l.detail])).toEqual([["volunteer.hours", PAST_EV, "entered"]]);
  });

  it("knows the hours went in when the answer to the save was lost, so a second press can't add them twice", async () => {
    const ck = await signIn();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const before = await (await get(ck, "/api/volunteers/hours")).json<HoursLog>();
    const sent = { personId: CASEY, eventId: PAST_EV, day: today, hours: 4 };
    // Nothing was saved: the log is as it was, so the page says it failed.
    expect(hoursWentIn(before, before, sent)).toBe(false);
    // Salesforce kept them and the answer never came: the log, read again, has them.
    await post(ck, "/api/volunteers/hours", { contactId: CASEY, eventId: PAST_EV, day: today, hours: 4 });
    const after = await (await get(ck, "/api/volunteers/hours")).json<HoursLog>();
    expect(hoursWentIn(before, after, sent)).toBe(true);
    // Never someone else's hours, another number of hours or another day, and never hours that were there before the press.
    expect(hoursWentIn(before, after, { ...sent, personId: AVERY })).toBe(false);
    expect(hoursWentIn(before, after, { ...sent, hours: 3 })).toBe(false);
    expect(hoursWentIn(before, after, { ...sent, day: "2026-01-01" })).toBe(false);
    expect(hoursWentIn(after, after, sent)).toBe(false);
    // Nothing else stops the second press: the same hours sent again are simply added again.
    const twice = await (await post(ck, "/api/volunteers/hours", { contactId: CASEY, eventId: PAST_EV, day: today, hours: 4 })).json<HoursLog>();
    expect(twice.rows.filter((r) => r.personId === CASEY && r.day === today && r.hours === 4)).toHaveLength(2);
  });

  it("finds volunteers by skill, skill group and availability, best match first, with no contact details", async () => {
    const ck = await signIn();
    const all = await find(ck);
    expect(all.options.groups).toContain("Events and Logistics");
    expect(all.people.length).toBeGreaterThan(3);
    const m = await find(ck, { skills: ["Event Planning", "Grant Writing"] });
    expect(m.people[0]).toMatchObject({ id: AVERY, matched: 2 });
    expect(Object.keys(m.people[0]).sort()).toEqual(["area", "areaBy", "availability", "came", "county", "events", "great", "groups", "hours", "id", "lastDay", "lastEvent", "lastEventDay", "matched", "matchedGroups", "name", "notes", "own", "problems", "skills", "status", "types"]);
    const g = await find(ck, { groups: ["Events and Logistics"], availability: ["Weekdays"] });
    // The one who is free on weekdays, then people who haven't said when they are free.
    expect(g.people[0].id).toBe(BLAKE);
    expect(g.people.every((p) => p.groups.includes("Events and Logistics") && (p.id === BLAKE || p.availability.length === 0))).toBe(true);
    for (const bad of [{ contact: "x" }, { skills: ["<script>"] }, { skills: "Event Planning" }, { q: 7 }, { type: ["x"] }, { area: 3 }, [], "x"])
      expect((await post(ck, "/api/volunteers/people", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await get(ck, "/api/volunteers?skills=Other")).status).toBe(404); // a POST only: nothing typed is in an address
  });

  it("lists people who only came to an event, who to ask first, and nothing about your own notes", async () => {
    const ck = await signIn();
    const all = await find(ck);
    expect(all.people.find((p) => p.name === "Alicia Moreno")).toMatchObject({ skills: [], types: ["Food and meals"], notes: 1 });
    const own = all.people.filter((p) => p.own);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ notes: 0, great: 0, problems: 0, types: [] });
    expect((await find(ck, { type: "Setup and logistics" })).people.map((p) => p.id)).toEqual([AVERY]);
    expect((await find(ck, { q: "alicia" })).people.map((p) => p.name)).toEqual(["Alicia Moreno"]);
    expect((await find(ck, { q: "alicia", skills: ["Event Planning"] })).people).toEqual([]);
  });

  it("maps volunteers and their skills by area, and lists the same people for an area", async () => {
    expect((await call(mockEnv, `${LOCAL}/api/volunteers/map`)).status).toBe(401);
    const ck = await signIn();
    const m = await (await get(ck, "/api/volunteers/map")).json<VolunteerMap>();
    expect(Object.keys(m).sort()).toEqual(["areas", "asOf", "counties", "more", "names", "oddZip", "options", "total"]);
    expect(m.areas.reduce((n, a) => n + a.people, 0)).toBe(m.total);
    for (const a of m.areas) {
      expect(Object.keys(a).sort()).toEqual(["byAddress", "groups", "id", "people", "skills"]);
      expect(isAreaId(a.id)).toBe(true);
    }
    // Each count on the map is the number of people the list shows for it.
    const pb = m.areas.find((a) => a.id === "FL-palm-beach")!;
    const here = await find(ck, { area: "FL-palm-beach", groups: ["Events and Logistics"] });
    expect(here.people).toHaveLength(pb.groups["Events and Logistics"]);
    expect(here.people.every((p) => p.area === "FL-palm-beach")).toBe(true);
    expect(here.shown).toBe(here.people.length);
    // The choices for "where" stay whole while one area is picked, and "FL" is all of Florida.
    expect(here.areas.length).toBeGreaterThan(1);
    const florida = m.areas.filter((a) => a.id.startsWith("FL-")).reduce((n, a) => n + a.people, 0);
    const volunteers = async (area: string) => (await find(ck, { area })).people.filter((p) => p.skills.length > 0 || p.status === "Active" || p.hours > 0);
    expect(await volunteers("FL")).toHaveLength(florida);
    expect((await volunteers("none")).filter((p) => p.name !== "Alicia Moreno" && !p.own)).toHaveLength(m.areas.find((a) => a.id === "none")!.people);
    for (const bad of [{ area: "33458" }, { area: "561" }, { area: "FL-nowhere" }, { area: "constructor" }, { area: "__proto__" }, { area: "fl" }, { area: "12099" }, { area: "county-33458" }, { area: "county-99" }, { county: "county-12099" }, { zip: "33458" }, { place: "1" }])
      expect((await post(ck, "/api/volunteers/people", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await get(ck, "/api/volunteers/map?area=FL")).status).toBe(400);
  });

  it("counts everyone once by county, from ZIP codes only, and lists the same people for a county or for none", async () => {
    const ck = await signIn();
    const m = await (await get(ck, "/api/volunteers/map")).json<VolunteerMap>();
    expect(m.counties.reduce((n, a) => n + a.people, 0)).toBe(m.total);
    expect(m.names["county-12099"]).toBe("Palm Beach County");
    // Every county has a name, and nothing else does.
    expect(Object.keys(m.names).sort()).toEqual(m.counties.map((a) => a.id).filter((id) => id.startsWith("county-")).sort());
    const volunteers = async (area: string) => (await find(ck, { area })).people.filter((p) => !p.own && (p.skills.length > 0 || p.status === "Active" || p.hours > 0) && p.name !== "Alicia Moreno");
    const pb = await volunteers("county-12099");
    expect(pb).toHaveLength(m.counties.find((a) => a.id === "county-12099")!.people);
    expect(pb.every((p) => p.county === "county-12099" && p.areaBy === "address")).toBe(true);
    // Only a phone number puts Blake in the Palm Beach area, so Blake is in no county.
    const none = await volunteers("no-county");
    expect(none).toHaveLength(m.counties.find((a) => a.id === "no-county")!.people);
    expect(none.find((p) => p.id === BLAKE)).toMatchObject({ area: "FL-palm-beach", areaBy: "phone", county: null });
    expect(m.oddZip).toBeGreaterThan(0);
    const empty = await find(ck, { area: "county-12077" });
    expect([empty.total, empty.names["county-12077"]]).toEqual([0, "Liberty County"]);
  });
});

describe("volunteers by county", () => {
  it("never makes a county out of a phone number", () => {
    const county = (p: unknown) => { const at = placedIn(p)!; return [at.county, at.oddZip]; };
    expect(county({ zip: "33458", state: "GA", ac: "212" })).toEqual(["county-12099", false]);
    // Broward's area codes cover that one county and nothing else, and it is still a guess.
    expect(county({ ac: "954" })).toEqual(["no-county", false]);
    expect(county({ state: "FL", ac: "561" })).toEqual(["no-county", false]);
    expect(county({ zip: "00000", state: "FL" })).toEqual(["no-county", true]);
    expect(county({ abroad: true, zip: "33458" })).toEqual(["abroad", false]);
  });

  it("names counties the way people say them", () => {
    expect(namesOf(["county-22071", "county-24510", "county-24005", "county-32510", "county-02020", "county-11001", "no-county", "FL", "county-12999"])).toEqual({
      "county-22071": "Orleans Parish", "county-24510": "Baltimore (city)", "county-24005": "Baltimore County", "county-32510": "Carson City", "county-02020": "Anchorage", "county-11001": "District of Columbia",
    });
    expect(countyTitle("51095", "James City")).toBe("James City County");
    expect(placeName("county-01117", namesOf(["county-01117"]))).toBe("Shelby County, Alabama");
    expect([placeName("county-01117", {}), placeName("no-county", {}), placeName("GA", {})]).toEqual(["A county in Alabama", "No ZIP code to go by", "Georgia"]);
    expect(["county-01117", "county-99001", "no-county", "FL-miami"].map(stateOf)).toEqual(["AL", null, null, "FL"]);
  });
});

describe("where a volunteer is", () => {
  it("goes by the address first, then the phone's area code, and says which", () => {
    expect(placedIn({ zip: "33458", state: "GA", ac: "212" })).toMatchObject({ area: "FL-palm-beach", by: "address" });
    expect(placedIn({ ac: "561" })).toMatchObject({ area: "FL-palm-beach", by: "phone" });
    expect(placedIn({ zip: "35242", ac: "561" })).toMatchObject({ area: "AL", by: "address" });
    expect(placedIn({ state: " alabama " })).toMatchObject({ area: "AL", by: "address" });
    expect(placedIn({ state: "PR", zip: "00901" })).toMatchObject({ area: "PR", by: "address" });
    // Florida by address with no usable ZIP code: a Florida number says which part, any other number doesn't.
    expect(placedIn({ state: "FL", ac: "772" })).toMatchObject({ area: "FL-treasure-coast", by: "phone" });
    expect(placedIn({ state: "Florida", zip: "00000", ac: "212" })).toMatchObject({ area: "FL-unknown", by: "address" });
    expect(placedIn({ abroad: true, ac: "561" })).toMatchObject({ area: "abroad", by: "address" });
    for (const nothing of [{}, { ac: "555" }, { ac: "constructor" }, { state: "constructor" }, { zip: "3345" }, { zip: 33458, ac: 561 }]) expect(placedIn(nothing)).toMatchObject({ area: "none", by: null });
    for (const missing of [null, undefined, "FL", 5]) expect(placedIn(missing)).toBeNull();
  });

  it("puts every Florida county in exactly one area", () => {
    const all = FLORIDA_AREAS.flatMap((a) => a.fips);
    expect([all.length, new Set(all).size]).toEqual([67, 67]);
  });

  it("counts each person once per skill, whatever a skill is called", () => {
    const row = (skills: string[]) => ({ place: { area: "GA", by: "phone" as const }, skills, groups: [] });
    const [ga, none] = countAreas([row(["constructor", "constructor"]), row(["constructor", "Other"]), { place: null, skills: [], groups: [] }]);
    expect([ga.id, ga.people, Object.entries(ga.skills)]).toEqual(["GA", 2, [["constructor", 2], ["Other", 1]]]);
    expect([none.id, none.people, Object.entries(none.skills)]).toEqual(["none", 1, []]);
  });
});

// ── against a stubbed Salesforce ─────────────────────────────────────────────

const BASE = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TEST4AA";
const EV = "701WK0000000EVTAAA";
const VOL = "003WK0000000VOLAAA";
const APEX = "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfevents/v1";
const sfEnv = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

/** Salesforce's event answer, with things the app must never pass on. */
const detail = (contactId = VOL) => ({
  asOf: "2026-12-22T15:00:00Z", today: "2026-12-22", Email: "leak@example.org",
  event: { id: EV, name: "Pantry Day", start: "2026-12-22", end: "2026-12-22", active: true, open: true, signedUp: 2, checkedIn: 1, hours: 0, hoursToFill: 1, about: "Noon to 3", skills: ["Event Planning"], shiftHours: 3, OwnerId: "005leak" },
  people: [{ contactId, name: "Val Example", signup: "Completed", came: true, checkedInAt: "2026-12-22T15:00:00Z", checkedOutAt: null, hours: null, method: "Scan", own: false, agreed: false, agreedOn: "2026-01-01", email: "leak@example.org", phone: "5550100", notes: "leak note" }],
  last: { contactId, name: "Val Example", signup: "Completed", came: true, checkedInAt: "2026-12-22T15:00:00Z", checkedOutAt: null, hours: null, method: "Teleport", own: false, agreed: "no", email: "leak@example.org" },
});

function salesforce(answer: (path: string, body: Record<string, unknown> | null) => Response) {
  const seen: { path: string; body: Record<string, unknown> | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: "https://example--sandbox.sandbox.my.salesforce.com", id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (url.startsWith(APEX)) {
      const u = new URL(url);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
      seen.push({ path: u.pathname.replace("/services/apexrest/wcfevents/v1", "") + u.search, body });
      return answer(u.pathname.replace("/services/apexrest/wcfevents/v1", ""), body);
    }
    throw new Error("unexpected fetch " + url);
  });
  return seen;
}
async function staffIn(): Promise<string> {
  const start = await call(sfEnv, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(sfEnv, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}

describe("event check-in against Salesforce", () => {
  it("re-shapes Salesforce's answer field by field and sends only the pass's Contact", async () => {
    const seen = salesforce(() => json(detail()));
    const ck = await staffIn();
    const r = await call(sfEnv, `${BASE}/api/events/${EV}/scan`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ code: await makePass(KEY, VOL) }) });
    expect(r.status).toBe(200);
    const d = await r.json<EventDetail & Record<string, unknown>>();
    expect(JSON.stringify(d)).not.toMatch(/leak|5550100|OwnerId|Teleport/);
    expect(d.last?.method).toBeNull();
    expect([d.people[0].agreed, d.last?.agreed]).toEqual([false, null]);
    expect(seen).toEqual([{ path: "/checkin", body: { eventId: EV, contactId: VOL, method: "Scan" } }]);
  });

  it("turns rough places into areas and passes on no ZIP code, area code, state or name", async () => {
    const place = { zip: "33458", state: "FL", ac: "561", street: "1 Leak Street", phone: "5615550100" };
    const seen = salesforce((path) => json(path === "/map"
      ? { asOf: "2026-12-23T15:00:00Z", more: false, options: { skills: [], groups: ["Other"], availability: [] },
        rows: [{ skills: ["Event Planning"], groups: ["Events and Logistics"], place, name: "Val Leak", id: VOL }, { skills: [], groups: [], place: { ac: "205", email: "leak@example.org" } }] }
      : { asOf: "2026-12-23T15:00:00Z", total: 2, shown: 2, more: false, options: {},
        people: [{ id: VOL, name: "Val Example", skills: ["Event Planning"], groups: [], availability: [], status: "Active", hours: 1, lastDay: null, matched: 0, matchedGroups: 0, place, phone: "5615550100", events: 2, came: 1, lastEvent: "Pantry Day", lastEventDay: "2026-12-20", own: false, notes: 2, great: 1, problems: 0, types: ["Food"], text: "note leak" },
          { id: "003WK0000000VOBAAA", name: "Bo Example", skills: [], groups: [], availability: [], status: "Active", hours: 0, lastDay: null, matched: 0, matchedGroups: 0, place: { ac: "205" }, own: true, notes: 3, great: 0, problems: 3, types: ["Food"] }], types: ["Food"] }));
    const ck = await staffIn();
    const map = await (await call(sfEnv, `${BASE}/api/volunteers/map`, { cookie: ck })).text();
    expect(JSON.parse(map).areas).toEqual([
      { id: "AL", people: 1, byAddress: 0, groups: {}, skills: {} },
      { id: "FL-palm-beach", people: 1, byAddress: 1, groups: { "Events and Logistics": 1 }, skills: { "Event Planning": 1 } },
    ]);
    expect(JSON.parse(map)).toMatchObject({ counties: [{ id: "county-12099", people: 1 }, { id: "no-county", people: 1 }], names: { "county-12099": "Palm Beach County" }, oddZip: 0 });
    const ask = async (body: unknown, write = true, cookie = ck) => call(sfEnv, `${BASE}/api/volunteers/people`, { method: "POST", cookie, write, body: JSON.stringify(body) });
    const found = await (await ask({ q: "  Val ", area: "FL-palm-beach", skills: ["Event Planning"] })).text();
    expect(JSON.parse(found).people).toMatchObject([{ id: VOL, area: "FL-palm-beach", areaBy: "address", events: 2, great: 1, types: ["Food"] }]);
    // Their own row says nothing about notes, whatever Salesforce sent.
    expect(((await (await ask({})).json()) as VolunteerMatches).people[1]).toMatchObject({ own: true, notes: 0, problems: 0, types: [] });
    expect([(await ask({}, false)).status, (await ask({}, true, "")).status]).toEqual([403, 401]);
    expect(JSON.parse(found)).toMatchObject({ shown: 1, more: false });
    for (const answer of [map, found]) expect(answer).not.toMatch(/33458|561|205|leak|place"|"state"/i);
    expect(map).not.toContain(VOL);
    // The area itself stays here: Salesforce is asked for everyone's rough place, never for "who is in this area".
    expect(seen.map((s) => s.path)).toEqual(["/map", "/people", "/people"]);
    expect(seen[1].body).toEqual({ q: "Val", type: null, skills: ["Event Planning"], groups: [], availability: [] });
  });

  it("works with a Salesforce that doesn't send places yet", async () => {
    salesforce(() => json({ asOf: null, total: 1, shown: 1, more: false, options: {}, people: [{ id: VOL, name: "Val Example", skills: [] }] }));
    const r = await (await call(sfEnv, `${BASE}/api/volunteers/people`, { method: "POST", cookie: await staffIn(), write: true, body: "{}" })).json<VolunteerMatches>();
    expect(r.people[0]).toMatchObject({ area: null, areaBy: null, county: null });
    expect([r.areas, r.counties]).toEqual([[], []]);
  });

  it("passes on Salesforce's reasons for saying no, and keeps anything else plain", async () => {
    let reason = "not_open";
    salesforce(() => json({ error: reason }, 400));
    const ck = await staffIn();
    const tap = () => call(sfEnv, `${BASE}/api/events/${EV}/checkin`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ contactId: VOL }) });
    for (const code of ["not_open", "cannot_undo", "ambiguous", "not_checked_in"]) {
      reason = code;
      const r = await tap();
      expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([400, code]);
    }
    reason = "Something internal: FIELD_CUSTOM_VALIDATION_EXCEPTION";
    expect(await (await tap()).json()).toEqual({ error: "rejected" });
    reason = "made_up_code";
    expect(await (await tap()).json()).toEqual({ error: "rejected" });
  });

  it("tells staff when it's their own record, and logs it as refused", async () => {
    salesforce(() => json({ error: "own_record" }, 403));
    const ck = await staffIn();
    const r = await call(sfEnv, `${BASE}/api/events/${EV}/hours`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ contactId: VOL, hours: 2 }) });
    expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([403, "own_record"]);
    const log = (await env.DB.prepare("SELECT action, record_id, outcome FROM audit_log WHERE sf_user_id = ? AND action LIKE 'event.%'").bind(USER).all()).results;
    expect(log).toEqual([{ action: "event.hours", record_id: EV, outcome: "denied" }]);
  });
});
