// Event sign-ups (Seth, Dec 23 2026: "a back office tracker for who signed up for which events", with notes on how each
// person did). Salesforce is a fake here; every person, event and note is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { cleanNote } from "../worker/event-signups";
import { TOOLS } from "../worker/agent-tools";
import type { PersonSignups, SignupEvent, SignupEvents, TrackedPeople } from "../src/lib/event-signups";
import perms from "../salesforce/permissionsets/WCF_Volunteer_Staff.permissionset-meta.xml?raw";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfeventsignups/v1";
const EV = "701WK00000EVENT1AA", ANN = "003WK0000000ANNAAA", ME = "003WK00000000MEAAA", NOTE = "a5NWK0000000001AAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
const TYPES = ["Food and meals", "Golf and sports"], RATINGS = ["Great job", "Good job", "Had problems"];

/** Answers as Salesforce sends them, with things it should never send on (contact details, health, a staff id). */
const LEAK = { email: "ann@example.org", phone: "555-010-0000", healthNotes: "LEAK", createdById: STAFF };
const event = { id: EV, kind: "volunteer", name: "Pantry Day", start: "2027-01-09", end: null, ...LEAK };
const person = (over: Record<string, unknown> = {}) => ({
  personId: ANN, name: "Ann Example", hours: 5.5, agreedOn: "2026-12-23", agreedVersion: "2026-12-23", ratings: RATINGS, types: TYPES, ...LEAK,
  events: [{ ...event, state: "came", since: "2026-12-20", hours: 3 }, { ...event, id: "701WK00000EVENT2AA", state: "vanished" }, { ...event, id: "x" }],
  notes: [{ id: NOTE, eventId: EV, rating: "Great job", types: ["Food and meals"], text: "Ran the line.\u0007", on: "2027-01-10", by: "Pat Staff", ...LEAK }], ...over,
});
let answers: Record<string, (b: Record<string, unknown> | null) => Response>;
const world = (): Seen[] => outside((u, init) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  const route = u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)] : undefined;
  return route?.(init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null);
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string, path = "") => call(e, `${APP}/api/event-signups${path}`, { cookie });
const post = (cookie: string, path: string, body: unknown, write = true) => call(e, `${APP}/api/event-signups${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const note = (over: Record<string, unknown> = {}) => ({ personId: ANN, eventId: EV, rating: "Great job", types: ["Food and meals"], text: " Ran the line. ", ...over });
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'event_note%' ORDER BY id").all()).results;

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  const facts = { notes: 2, great: 1, problems: 0, types: ["Food and meals"], ...LEAK };
  answers = {
    events: () => json({ today: "2026-12-23", events: [{ ...event, signedUp: 4, came: 2, noShow: 1, canceled: 1, hours: 6.5 }, { ...event, id: "003WK0000000ANNAAA" }, { ...event, kind: "secret" }, { ...event, name: "" }] }),
    event: () => json({ event, ratings: RATINGS, types: TYPES, more: false, people: [
      { personId: ANN, name: "Ann Example", state: "came", since: "2026-12-20", hours: 3, agreedOn: "2026-12-23", own: false, ...facts },
      { personId: ME, name: "Pat Staff", state: "signed_up", since: "2026-12-21", hours: null, agreedOn: null, own: true, ...facts }, { personId: "nobody", state: "came" }, { personId: ANN, state: "gone" }] }),
    people: () => json({ types: TYPES, more: true, people: [{ personId: ANN, name: "Ann Example", events: 3, came: 2, hours: 5.5, last: "Pantry Day", lastDay: "2027-01-09", own: false, ...facts }] }),
    person: () => json(person()),
    note: () => json(person()),
    remove: () => json(person({ notes: [] })),
  };
});
afterEach(() => vi.restoreAllMocks());

describe("Event sign-ups for staff", () => {
  it("lists events with counts, one event with its people, and one person, field by field", async () => {
    const seen = world(), cookie = await signIn();
    const all = await (await get(cookie)).json<SignupEvents>();
    expect(all.canSee).toBe(true);
    expect(all.events).toEqual([{ id: EV, kind: "volunteer", name: "Pantry Day", start: "2027-01-09", end: null, signedUp: 4, came: 2, noShow: 1, canceled: 1, hours: 6.5 }]);
    const one = await (await get(cookie, `/event/${EV}`)).json<SignupEvent>();
    expect(one.people).toEqual([
      { personId: ANN, name: "Ann Example", state: "came", since: "2026-12-20", hours: 3, agreedOn: "2026-12-23", own: false, notes: 2, great: 1, problems: 0, types: ["Food and meals"] },
      // Their own row says nothing about notes, whatever Salesforce sent.
      { personId: ME, name: "Pat Staff", state: "signed_up", since: "2026-12-21", hours: null, agreedOn: null, own: true, notes: 0, great: 0, problems: 0, types: [] },
    ]);
    const p = await (await get(cookie, `/person/${ANN}`)).json<PersonSignups>();
    expect(p).toEqual({
      personId: ANN, name: "Ann Example", hours: 5.5, agreedOn: "2026-12-23", agreedVersion: "2026-12-23", ratings: RATINGS, types: TYPES,
      events: [{ id: EV, kind: "volunteer", name: "Pantry Day", start: "2027-01-09", state: "came", since: "2026-12-20", hours: 3 }],
      notes: [{ id: NOTE, eventId: EV, rating: "Great job", types: ["Food and meals"], text: "Ran the line.", on: "2027-01-10", by: "Pat Staff" }],
    });
    expect(JSON.stringify([all, one, p])).not.toMatch(/LEAK|example\.org|555-010|005WK/);
    // Asked as the staff member, so their own Salesforce access decides.
    expect(seen.filter((s) => s.url.includes(BASE)).every((s) => s.auth === "Bearer access-1")).toBe(true);
  });

  it("finds people by name or by what to ask them first for, and a name is never in an address", async () => {
    const seen = world(), cookie = await signIn();
    const d = await (await post(cookie, "/people", { q: "  Ann  ", type: "Food and meals" })).json<TrackedPeople>();
    expect(d).toEqual({ types: TYPES, more: true, people: [{ personId: ANN, name: "Ann Example", events: 3, came: 2, hours: 5.5, last: "Pantry Day", lastDay: "2027-01-09", own: false, notes: 2, great: 1, problems: 0, types: ["Food and meals"] }] });
    expect((await post(cookie, "/people", {})).status).toBe(200);
    const asked = seen.filter((s) => s.url.includes(`${BASE}/people`));
    expect(asked.map((s) => [s.method, JSON.parse(s.body!) as unknown])).toEqual([["POST", { q: "Ann", type: "Food and meals" }], ["POST", { q: null, type: null }]]);
    expect(seen.some((s) => /Ann/.test(s.url))).toBe(false);
    for (const bad of [{ q: 7 }, { type: ["x"] }, { q: "Ann", contact: ANN }, [], "x"]) expect((await post(cookie, "/people", bad)).status, JSON.stringify(bad)).toBe(400);
  });

  it("adds and removes a note, and the activity log holds whose record it was and nothing about the note", async () => {
    const seen = world(), cookie = await signIn();
    expect((await post(cookie, "/notes", note())).status).toBe(200);
    expect((await post(cookie, "/notes", note({ eventId: null, rating: null, types: [], text: "Prefers mornings." }))).status).toBe(200);
    const r = await post(cookie, `/notes/${NOTE}/remove`, {});
    expect((await r.json<PersonSignups>()).notes).toEqual([]);
    const sent = seen.filter((s) => s.method === "POST" && s.url.includes(BASE)).map((s) => [new URL(s.url).pathname.slice(BASE.length), JSON.parse(s.body!) as unknown]);
    expect(sent).toEqual([["/note", { contactId: ANN, eventId: EV, rating: "Great job", types: ["Food and meals"], text: "Ran the line." }],
      ["/note", { contactId: ANN, eventId: null, rating: null, types: [], text: "Prefers mornings." }], ["/remove", { noteId: NOTE }]]);
    expect(await log()).toEqual([
      { action: "event_note.add", record_id: ANN, outcome: "ok", detail: null }, { action: "event_note.add", record_id: ANN, outcome: "ok", detail: null },
      { action: "event_note.remove", record_id: ANN, outcome: "ok", detail: null },
    ]);
  });

  it("refuses a bad note before Salesforce is asked, and passes on Salesforce's own reasons", async () => {
    const seen = world(), cookie = await signIn();
    for (const [over, error] of [[{ personId: EV }, "bad_request"], [{ personId: "003SAMPLE0000101" }, "bad_request"], [{ eventId: ANN }, "bad_request"], [{ rating: 5 }, "bad_request"], [{ types: "Food" }, "bad_request"],
      [{ types: ["a", "a"] }, "bad_request"], [{ types: ["a;b"] }, "bad_request"], [{ text: 7 }, "bad_request"], [{ text: "x".repeat(1001) }, "bad_text"], [{ rating: null, types: [], text: "  " }, "empty"], [{ by: "someone else" }, "bad_request"]] as const) {
      const r = await post(cookie, "/notes", note(over));
      expect([r.status, await r.json()], JSON.stringify(over)).toEqual([400, { error }]);
    }
    for (const [path, body] of [["/notes/nope/remove", {}], [`/notes/${NOTE}/remove`, { personId: ANN }]] as const) expect((await post(cookie, path, body)).status).toBe(400);
    for (const path of ["/event/nope", `/event/${ANN}`, "/person/nope", `/person/${EV}`]) expect((await get(cookie, path)).status, path).toBe(400);
    expect(seen.some((s) => s.url.includes(BASE))).toBe(false);
    for (const code of ["not_on_event", "bad_rating", "bad_type", "bad_text", "empty"]) {
      answers.note = () => json({ error: code }, 400);
      expect(await (await post(cookie, "/notes", note())).json()).toEqual({ error: code });
    }
    answers.note = () => json({ error: "something_new" }, 400);
    expect(await (await post(cookie, "/notes", note())).json()).toEqual({ error: "rejected" });
    expect(cleanNote(note({ text: "Two\r\nlines" }), (x): x is string => x === ANN)).toMatchObject({ text: "Two\nlines" });
  });

  it("nobody opens or writes notes about themselves, and staff without the role see nothing", async () => {
    world();
    const cookie = await signIn();
    answers.person = answers.note = () => json({ error: "own_record" }, 403);
    expect([await (await get(cookie, `/person/${ME}`)).json(), await (await post(cookie, "/notes", note({ personId: ME }))).json()]).toEqual([{ error: "own_record" }, { error: "own_record" }]);
    expect(await log()).toEqual([{ action: "event_note.add", record_id: ME, outcome: "denied", detail: "own_record" }]);
    for (const k of Object.keys(answers)) answers[k] = () => json([{ errorCode: "FORBIDDEN" }], 403);
    expect(await (await get(cookie)).json()).toMatchObject({ canSee: false, events: [] });
    for (const path of [`/event/${EV}`, `/person/${ANN}`]) expect(await (await get(cookie, path)).json(), path).toEqual({ error: "forbidden" });
    expect((await post(cookie, "/people", {})).status).toBe(403);
    expect((await post(cookie, "/notes", note())).status).toBe(403);
  });

  it("an answer about someone or something else isn't shown, and nothing opens signed out or cross-site", async () => {
    const seen = world(), cookie = await signIn();
    answers.person = answers.note = () => json(person({ personId: ME }));
    answers.event = () => json({ event: { ...event, id: "701WK0000OTHER1AAA" }, people: [] });
    expect([(await get(cookie, `/person/${ANN}`)).status, (await post(cookie, "/notes", note())).status, (await get(cookie, `/event/${EV}`)).status]).toEqual([502, 502, 502]);
    const before = seen.length;
    expect((await post(cookie, "/notes", note(), false)).status).toBe(403);
    expect((await post(cookie, "/people", {}, false)).status).toBe(403);
    for (const path of ["", `/event/${EV}`, `/person/${ANN}`]) expect((await get("", path)).status).toBe(401);
    expect((await post("", "/notes", note())).status).toBe(401);
    expect(seen).toHaveLength(before);
  });

  it("agents get no sign-ups or notes, and only the event role opens them in Salesforce", () => {
    expect(JSON.stringify(TOOLS.map((t) => t.name))).not.toMatch(/sign.?up|note/i);
    expect(perms).toMatch(/<apexClass>WCF_AppEventSignups<\/apexClass>\s*<enabled>true/);
    // An agreement is a record of what someone agreed to: staff read it and never write it.
    const agreements = /<objectPermissions>(?:(?!<\/objectPermissions>)[\s\S])*<object>WCF_Volunteer_Agreement__c<\/object>/.exec(perms)![0];
    expect(agreements).toContain("<allowCreate>false</allowCreate>");
    expect(agreements).toContain("<allowEdit>false</allowEdit>");
  });
});
