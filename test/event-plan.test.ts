// Planning an event (Seth and A.J., Dec 23 2026): tables, who does what, the door, costs with receipts, and what came in.
// Salesforce is a fake here; every person, event and amount is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { testJpeg } from "./photo-fake";
import { TOOLS } from "../worker/agent-tools";
import { shapePlan } from "../worker/event-plan";
import { shapeLarge } from "../worker/large-event";
import { addedCost, atTable, bottomLine, largeBottom, largeSplit, type EventPlan, type LargeEvent, type PlanCost } from "../src/lib/event-plan";
import { HEARD_ABOUT } from "../src/lib/member-events";
import heard from "../salesforce/objects/CampaignMember/fields/Heard_About_WCF__c.field-meta.xml?raw";
import volunteerStaff from "../salesforce/permissionsets/WCF_Volunteer_Staff.permissionset-meta.xml?raw";
import memberService from "../salesforce/permissionsets/WCF_Member_Service.permissionset-meta.xml?raw";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfeventplan/v1";
const EV = "701WK00000EVENT1AA", ANN = "003WK0000000ANNAAA", T1 = "a6TWK0000000001AAA", G1 = "a6GWK0000000001AAA", COST = "a6CWK0000000001AAA", DOC = "069WK0000000DOCAAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });

const LEAK = { email: "ann@example.org", phoneNumber: "555-010-0000", donor: "LEAK", createdById: STAFF };
const plan = (over: Record<string, unknown> = {}) => ({
  today: "2027-01-09", event: { id: EV, kind: "fundraiser", name: "Benefit Dinner", start: "2027-01-09", end: null, ...LEAK }, notes: "Doors at 6.\r\nDinner at 7.\u0007", shown: true,
  tables: [{ id: T1, name: "Table 1", seats: 8, ...LEAK }, { id: "x", name: "bad" }],
  guests: [{ id: G1, personId: ANN, name: "Ann Example", tableId: T1, seat: 2, state: "signed_up", headline: "Owner", bio: "Words", sharing: "Share", answeredOn: "2027-01-02", answeredIn: "App", ...LEAK }, { id: "nope" }],
  people: [{ personId: "003WK00000000BOAAA", name: "Bo Example", state: "came", ...LEAK }],
  roles: [{ id: "a6RWK0000000001AAA", kind: "Emergency", job: "Hospital", name: null, phone: "javascript:1", note: null }, { id: "a6RWK0000000002AAA", kind: "Boss", job: "x" }],
  costs: [{ id: COST, category: "Venue", what: "Room", vendor: "Sample Hall", amount: 1200.5, on: "2027-01-02", by: "Pat Staff", files: [{ id: DOC, name: "Receipt", type: "pdf", url: "LEAK" }, { id: DOC, type: "exe" }], ...LEAK }],
  pictures: [], categories: ["Venue", "Food"], counts: { signedUp: 2, came: 1, noShow: 0, canceled: 0, hours: 0 }, heard: [{ name: "Radio", people: 1 }, { name: "TV", people: 3 }], states: [{ name: "", people: 1 }],
  money: { received: { event: 900, gift: 500, part: 0, grant: 0, unsure: 75 }, typed: [{ id: "a6IWK0000000001AAA", what: "Raffle", amount: 80, on: "2027-01-09", ...LEAK }], more: false }, ...over,
});
const LBASE = "/services/apexrest/wcflargeevent/v1", BIG = "a6PWK0000000001AAA", EV2 = "701WK00000EVENT2AA", HIDDEN = "701WK00000HIDDENAA";
const weekend = (over: Record<string, unknown> = {}) => ({
  today: "2027-01-09", large: { id: BIG, name: "Gala Weekend", start: "2027-01-08", end: "2027-01-10", place: "Sample Hotel", ...LEAK }, notes: null, categories: ["Venue"],
  events: [{ event: { id: EV, kind: "fundraiser", name: "Benefit Dinner", start: "2027-01-09", end: null, ...LEAK }, time: "6 PM", place: null, signedUp: 2, came: 1, tables: 1, seated: 1, shown: true, ...LEAK },
    { event: { id: EV2, kind: "event", name: "Breakfast", start: "2027-01-10", end: null }, signedUp: 1 }, { event: { id: "nope" } }],
  roles: [{ id: "a6RWK0000000001AAA", eventId: null, kind: "In charge", job: "All of it", name: "Pat", ...LEAK }, { id: "a6RWK0000000002AAA", eventId: HIDDEN, kind: "In charge", job: "LEAK" }],
  costs: [{ id: COST, eventId: EV, category: "Venue", what: "Room", amount: 1200.5, on: "2027-01-02", files: [{ id: DOC, name: "Receipt", type: "pdf", url: "LEAK" }] }, { id: "a6CWK0000000002AAA", eventId: null, category: "Venue", what: "Signs", amount: 99.25, on: "2027-01-02", files: [] }],
  pictures: [{ id: DOC, eventId: EV2, name: "Room", type: "jpg", url: "LEAK" }],
  money: { events: [{ eventId: EV, received: { event: 900, gift: 500, unsure: 75 } }, { eventId: HIDDEN, received: { event: 5 } }], typed: [{ id: "a6IWK0000000001AAA", eventId: null, what: "Raffle", amount: 80, on: "2027-01-09", ...LEAK }], more: false }, ...over,
});
let large: Record<string, (u: URL, init?: RequestInit) => Response>;
let answers: Record<string, (u: URL, init?: RequestInit) => Response>;
const world = (): Seen[] => outside((u, init) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  if (u.pathname.startsWith(`${LBASE}/`)) return large[u.pathname.slice(LBASE.length + 1)]?.(u, init);
  return u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)]?.(u, init) : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string, path = "", ev = EV) => call(e, `${APP}/api/event-plan/${ev}${path}`, { cookie });
const post = (cookie: string, path: string, body: unknown, write = true, ev = EV) => call(e, `${APP}/api/event-plan/${ev}${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const file = (cookie: string, bytes: Uint8Array, q = "") => call(e, `${APP}/api/event-plan/${EV}/file${q}`, { cookie, method: "POST", write: true, body: bytes as unknown as string, headers: { "Content-Type": "application/octet-stream" } });
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'event_plan%' OR action LIKE 'large_event%' ORDER BY id").all()).results;
const PDF = new TextEncoder().encode("%PDF-1.4 sample receipt");

const big = (cookie: string, path = "", body?: unknown, write = true) => call(e, `${APP}/api/large-events${path}`, body === undefined ? { cookie } : { cookie, method: "POST", write, body: JSON.stringify(body) });

beforeEach(async () => {
  large = {
    list: () => json({ today: "2027-01-09", items: [{ id: BIG, name: "Gala Weekend", start: "2027-01-08", end: "2027-01-10", place: null, events: 2, ...LEAK }, { id: "x" }], inOne: [{ eventId: EV, largeId: BIG }, { eventId: "x", largeId: BIG }] }),
    one: () => json(weekend()), save: () => json(weekend()), remove: () => json(weekend()),
    file: (u, init) => (init?.method === "POST" ? json(weekend()) : new Response(PDF, { headers: { "X-WCF-Contact": u.searchParams.get("file")! } })),
  };
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = {
    plan: () => json(plan()), save: () => json(plan()), remove: () => json(plan({ tables: [] })),
    photos: () => json({ eventId: EV, people: [ANN, "nope", EV] }),
    photo: (u) => new Response(testJpeg(480, 480), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": u.searchParams.get("person")! } }),
    file: (u, init) => (init?.method === "POST" ? json(plan()) : new Response(PDF, { headers: { "Content-Type": "application/octet-stream", "X-WCF-Contact": u.searchParams.get("file")! } })),
  };
});
afterEach(() => vi.restoreAllMocks());

describe("Event planning for staff", () => {
  it("shows the plan field by field, asked for as the staff member", async () => {
    const seen = world(), cookie = await signIn(), r = await get(cookie), raw = await r.text(), p = JSON.parse(raw) as EventPlan;
    expect(r.status).toBe(200);
    expect(raw).not.toMatch(/LEAK|example\.org|555-010|005WK|javascript/);
    expect(p.notes).toBe("Doors at 6.\nDinner at 7.");
    expect(p.tables).toEqual([{ id: T1, name: "Table 1", seats: 8 }]);
    expect(p.guests).toHaveLength(1);
    expect(p.roles).toEqual([{ id: "a6RWK0000000001AAA", kind: "Emergency", job: "Hospital", name: null, phone: null, note: null }]);
    expect(p.costs[0].files).toEqual([{ id: DOC, name: "Receipt", type: "pdf" }]);
    expect(p.heard.map((x) => x.name)).toEqual(["TV", "Radio"]);
    expect(seen.filter((s) => s.url.includes(BASE)).every((s) => s.auth === "Bearer access-1")).toBe(true);
    // Another event's plan is refused, and so is a plan with no event.
    answers.plan = () => json(plan({ event: { id: "701WK0000OTHER1AAA", kind: "event", name: "x", start: "2027-01-09" } }));
    expect((await get(cookie)).status).toBe(502);
    // Salesforce says no: no role, or a Private event.
    for (const status of [403, 404]) { answers.plan = () => json({ error: "x" }, status); expect((await get(cookie)).status).toBe(status); }
    expect((await get("", "")).status).toBe(401);
    for (const bad of [ANN, "nope"]) expect((await get(cookie, "", bad)).status).toBe(400);
  });

  it("sends one change at a time, checked first, and the log says which part and nothing more", async () => {
    const seen = world(), cookie = await signIn();
    const good = [
      { what: "notes", notes: "Doors at 6." }, { what: "shown", shown: true }, { what: "table", name: " Table 2 ", seats: null },
      { what: "role", kind: "Emergency", job: "Hospital", name: null, phone: "(555) 010-0199", note: null }, { what: "cost", id: COST, category: "Venue", item: "Room", vendor: null, amount: 0.29, on: "2027-01-02" },
      { what: "seat", personId: ANN, tableId: T1, seat: 3 }, { what: "seat", name: "Guest of Ann", tableId: null, seat: null }, { what: "card", id: G1, headline: "Owner", bio: null, told: true }, { what: "here", id: G1, personId: ANN, here: true },
    ];
    for (const b of good) expect((await post(cookie, "/save", b)).status, JSON.stringify(b)).toBe(200);
    const sent = seen.filter((s) => s.url.includes(`${BASE}/save`)).map((s) => JSON.parse(s.body!) as Record<string, unknown>);
    expect(sent).toEqual(good.map((b) => ({ event: EV, ...b, ...(b.what === "table" ? { name: "Table 2" } : {}) })));
    expect((await post(cookie, "/remove", { what: "table", id: T1 })).status).toBe(200);
    expect((await log()).map((x) => [x.action, x.record_id, x.detail])).toEqual([...good.map((b) => [`event_plan.${b.what}`, EV, ["table", "role"].includes(b.what) ? "add" : "change"]), ["event_plan.table", EV, "remove"]]);
    expect(JSON.stringify(await log())).not.toMatch(/Ann|Owner|0\.29|Room/);
    const cost = { what: "cost", category: "Venue", item: "Room", vendor: null, amount: 10, on: "2027-01-02" }, before = seen.length;
    for (const [b, error] of [[{ ...cost, amount: 0 }, "bad_amount"], [{ ...cost, amount: "10" }, "bad_amount"], [{ ...cost, amount: 1.234 }, "bad_amount"], [{ ...cost, on: "2027-02-30" }, "bad_on"], [{ ...cost, item: " " }, "bad_item"], [{ ...cost, id: "x" }, "bad_request"],
      [{ ...cost, quickbooks: true }, "bad_request"], [{ what: "role", kind: "Contact", job: "Caterer" }, "bad_phone"], [{ what: "role", kind: "Contact", job: "Caterer", phone: "call me" }, "bad_phone"], [{ what: "seat", personId: EV, tableId: T1, seat: "1" }, "bad_seat"],
      [{ what: "seat", tableId: T1, seat: 1 }, "bad_request"], [{ what: "seat", personId: ANN, name: "Ann", tableId: T1, seat: 1 }, "bad_request"], [{ what: "seat", personId: ANN, tableId: null, seat: 1 }, "bad_seat"], [{ what: "card", id: G1, told: "yes" }, "bad_told"], [{ what: "card", id: G1, headline: "Owner", bio: null, told: true, photo: false }, "bad_request"],
      [{ what: "constructor" }, "bad_request"], [{}, "bad_request"], [[], "bad_request"]] as const) {
      const r = await post(cookie, "/save", b);
      expect([r.status, await r.json()], JSON.stringify(b)).toEqual([400, { error }]);
    }
    for (const b of [{ what: "table" }, { what: "event", id: T1 }, { what: "table", id: T1, all: true }]) expect((await post(cookie, "/remove", b)).status).toBe(400);
    expect(seen.length, "Salesforce is never asked").toBe(before);
    for (const path of ["/save", "/remove", "/file"]) expect((await post(cookie, path, good[0], false)).status, path).toBe(403);
    for (const code of ["not_large", "table_full", "seat_taken", "they_said_no", "not_open"]) {
      answers.save = () => json({ error: code }, 409);
      const r = await post(cookie, "/save", good[5]);
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
  });

  it("takes a receipt or a picture by what the file is, without where a photo was taken", async () => {
    const seen = world(), cookie = await signIn();
    let got: Uint8Array | null = null;
    answers.file = (_u, init) => { got = new Uint8Array(init!.body as ArrayBuffer); return json(plan()); };
    expect((await file(cookie, PDF, `?name=Hall&cost=${COST}`)).status).toBe(200);
    expect(new URL(seen.at(-1)!.url).searchParams.get("cost")).toBe(COST);
    expect((await file(cookie, testJpeg(600, 400, { exif: "GPS 26.9N 80.1W" }), "?name=Room")).status).toBe(200);
    expect(new TextDecoder().decode(got!)).not.toContain("GPS");
    for (const [bytes, q, status] of [[PDF, "?name=x", 400], [new TextEncoder().encode("<html>"), `?cost=${COST}`, 400], [new Uint8Array(0), `?cost=${COST}`, 400], [PDF, `?cost=${EV}x`, 400], [PDF, `?cost=${COST}&contact=${ANN}`, 400], [new Uint8Array(5_000_000), `?cost=${COST}`, 413]] as const)
      expect((await file(cookie, bytes, q)).status, q).toBe(status);
    expect((await log()).map((x) => x.detail)).toEqual(["add", "add"]);
  });

  it("opens only the file or photo that was asked for", async () => {
    world();
    const cookie = await signIn(), f = await get(cookie, `/file/${DOC}`);
    expect([f.status, f.headers.get("content-type"), f.headers.get("x-content-type-options")]).toEqual([200, "application/pdf", "nosniff"]);
    expect(await (await get(cookie, "/photos")).json()).toEqual({ people: [ANN] });
    expect((await get(cookie, `/photo/${ANN}`)).headers.get("content-type")).toBe("image/jpeg");
    for (const p of [`/photo/${EV}`, "/photo/nope", "/file/nope"]) expect((await get(cookie, p)).status, p).toBe(400);
    answers.photo = () => new Response(testJpeg(480, 480), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": "003WK00000000BOAAA" } });
    answers.file = () => new Response(PDF, { headers: { "X-WCF-Contact": "069WK000000OTHERAA" } });
    answers.photos = () => json({ eventId: "701WK0000OTHER1AAA", people: [ANN] });
    for (const p of [`/photo/${ANN}`, `/file/${DOC}`, "/photos"]) expect((await get(cookie, p)).status, p).toBe(502);
    answers.file = () => new Response("<script>", { headers: { "X-WCF-Contact": DOC } });
    expect((await get(cookie, `/file/${DOC}`)).status).toBe(404);
    for (const p of ["/photos", `/photo/${ANN}`, `/file/${DOC}`]) expect((await get("", p)).status).toBe(401);
  });

  it("adds up cost beside what came in, and leaves what nobody sorted out of it", () => {
    const p = { ...shapePlan(plan(), EV), today: "2027-01-10" };
    expect(bottomLine(p)).toEqual({ cost: 1200.5, payments: 1400, typed: 80, unsorted: 75, came: 1480, left: 279.5, costEach: 1200.5, paidEach: 1480, people: 1, byCame: true });
    expect(bottomLine({ ...p, today: "2027-01-09" }), "still going: by who signed up").toMatchObject({ people: 2, byCame: false });
    expect(bottomLine({ ...p, counts: { ...p.counts, came: 0 } })).toMatchObject({ costEach: 600.25, people: 2 });
    expect(bottomLine({ ...p, money: null }), "staff who don't see Finances").toBeNull();
  });

  it("puts a new cost's receipt on that cost, not on one someone else added meanwhile", () => {
    const c = (id: string, what: string, amount: number, on: string): PlanCost => ({ id, category: "Food", what, vendor: null, amount, on, by: null, files: [] });
    const had = [c(COST, "Room", 1200.5, "2027-01-02")];
    const mine = c("a6CWK0000000003AAA", "Ice", 42.5, "2027-01-09"), theirs = c("a6CWK0000000002AAA", "Flowers", 310, "2027-01-08");
    const typed = { category: "Food", item: " Ice ", vendor: null, amount: 42.5, on: "2027-01-09" };
    // The usual case: one new cost since the page was read.
    expect(addedCost(had, [had[0], mine], typed)?.id).toBe(mine.id);
    // Salesforce lists costs by the day they were paid, so a cost someone else added meanwhile, paid a day earlier, comes first.
    expect(addedCost(had, [had[0], theirs, mine], typed)?.id, "not the other person's cost").toBe(mine.id);
    // Two that say the same, from two people: the later one is the one just saved.
    const twin = c("a6CWK0000000004AAA", "Ice", 42.5, "2027-01-09");
    expect(addedCost(had, [had[0], twin, mine], typed)?.id).toBe(mine.id);
    // Salesforce tidied the words: the amount and the day still say which.
    expect(addedCost(had, [had[0], theirs, { ...mine, what: "Ice (bags)" }], typed)?.id).toBe(mine.id);
    // Nothing new says what was typed: the receipt goes nowhere rather than on someone else's cost.
    expect(addedCost(had, [had[0], theirs, twin], { item: "Tent", amount: 99, on: "2027-01-07" })).toBeNull();
    expect(addedCost(had, had, typed)).toBeNull();
  });

  it("still shows a guest who canceled at the table they hold, so staff can see why the seat is taken and free it", () => {
    const seated = plan().guests[0] as Record<string, unknown>;
    const p = shapePlan(plan({ guests: [{ ...seated, state: "canceled" }, { ...seated, id: "a6GWK0000000002AAA", personId: "003WK00000000CYAAA", name: "Cy Example", tableId: null, seat: null, state: "canceled" }] }), EV);
    // Salesforce still counts their place at the table (seat_taken, table_full), so the page has to show it.
    expect(atTable(p, T1).map((g) => [g.name, g.seat, g.state])).toEqual([["Ann Example", 2, "canceled"]]);
    // With no table they hold nothing: they stay off "No table yet".
    expect(atTable(p, null)).toEqual([]);
  });

  it("is no agent's tool, and Salesforce's lists and roles match the app's", () => {
    expect(TOOLS.some((t) => /seat|event_plan|large_event|receipt|table/i.test(t.name))).toBe(false);
    expect([...heard.matchAll(/<value>\s*<fullName>([^<]+)</g)].map((m) => m[1])).toEqual([...HEARD_ABOUT]);
    expect(volunteerStaff).toMatch(/<apexClass>WCF_AppLargeEvent<\/apexClass>/);
    expect(memberService).not.toMatch(/WCF_AppLargeEvent/);
    expect(volunteerStaff).toMatch(/<apexClass>WCF_AppEventPlan<\/apexClass>/);
    expect(volunteerStaff).not.toMatch(/WCF_Event_Income__c|WCF_MemberTable/);
    expect(memberService).toMatch(/<apexClass>WCF_MemberTable<\/apexClass>/);
    expect(memberService).not.toMatch(/WCF_AppEventPlan/);
    expect(memberService).not.toMatch(/WCF_Event_(Cost|Income|Role)__c/);
  });
});

describe("Large events for staff", () => {
  it("shows one field by field, and nothing about an event that isn't in it", async () => {
    const seen = world(), cookie = await signIn(), r = await big(cookie, `/${BIG}`), raw = await r.text(), d = JSON.parse(raw) as LargeEvent;
    expect(r.status).toBe(200);
    expect(raw).not.toMatch(/LEAK|example\.org|555-010|005WK|HIDDEN/);
    expect(d.events.map((x) => [x.event.name, x.signedUp, x.tables])).toEqual([["Benefit Dinner", 2, 1], ["Breakfast", 1, 0]]);
    expect(d.roles.map((x) => [x.job, x.eventId])).toEqual([["All of it", null]]);
    expect(d.pictures).toEqual([{ id: DOC, eventId: EV2, name: "Room", type: "jpg" }]);
    expect(await (await big(cookie)).json()).toEqual({ today: "2027-01-09", items: [{ id: BIG, name: "Gala Weekend", start: "2027-01-08", end: "2027-01-10", place: null, events: 2 }], inOne: [{ eventId: EV, largeId: BIG }] });
    expect(seen.filter((s) => s.url.includes(LBASE)).every((s) => s.auth === "Bearer access-1")).toBe(true);
    large.one = () => json(weekend({ large: { id: "a6PWK0000000009AAA", name: "Other", start: "2027-01-08", end: "2027-01-10" } }));
    expect((await big(cookie, `/${BIG}`)).status, "another one's answer").toBe(502);
    for (const status of [403, 404]) { large.one = () => json({ error: "x" }, status); expect((await big(cookie, `/${BIG}`)).status).toBe(status); }
    for (const p of ["", `/${BIG}`, `/${BIG}/file/${DOC}`]) expect((await big("", p)).status, p).toBe(401);
    for (const p of ["/nope", `/${BIG}/file/nope`]) expect((await big(cookie, p)).status, p).toBe(400);
  });

  it("sends one change at a time, checked first, and logs only which part", async () => {
    const seen = world(), cookie = await signIn(), about = { name: "Gala Weekend", start: "2027-01-08", end: "2027-01-10", place: null };
    expect((await big(cookie, "", about)).status).toBe(200);
    const good = [{ what: "large", ...about, place: "Sample Hotel" }, { what: "event", eventId: EV, add: true }, { what: "event", eventId: EV, add: false }, { what: "notes", notes: "Friday at 6." },
      { what: "role", kind: "In charge", job: "All of it", name: "Pat", phone: null, note: null }, { what: "cost", category: "Venue", item: "Signs", vendor: null, amount: 99.25, on: "2027-01-02" }, { what: "income", item: "Raffle", amount: 80, on: "2027-01-09" }];
    for (const b of good) expect((await big(cookie, `/${BIG}/save`, b)).status, JSON.stringify(b)).toBe(200);
    const sent = seen.filter((s) => s.url.includes(`${LBASE}/save`)).map((s) => JSON.parse(s.body!) as Record<string, unknown>);
    expect(sent).toEqual([{ what: "large", ...about }, ...good.map((b) => ({ large: BIG, ...b }))]);
    expect((await big(cookie, `/${BIG}/remove`, { what: "cost", id: COST })).status).toBe(200);
    large.remove = large.list;
    expect(((await (await big(cookie, `/${BIG}/remove`, { what: "large" })).json()) as { items: unknown[] }).items).toHaveLength(1);
    expect((await log()).map((x) => [x.action, x.record_id, x.detail])).toEqual([["large", "add"], ["large", "change"], ["event", "add"], ["event", "remove"], ["notes", "change"], ["role", "add"], ["cost", "add"], ["income", "add"], ["cost", "remove"], ["large", "remove"]].map(([p, how]) => [`large_event.${p}`, BIG, how]));
    expect(JSON.stringify(await log())).not.toMatch(/Gala|Pat"|Signs|99\.25/);
    const before = seen.length;
    for (const [path, b, error] of [["", { ...about, name: " " }, "bad_name"], ["", { ...about, end: "2027-01-07" }, "bad_end"], ["", { ...about, start: "2027-02-30" }, "bad_start"], ["", { ...about, id: BIG }, "bad_request"], ["/save", { what: "event", eventId: ANN, add: true }, "bad_request"],
      ["/save", { what: "event", eventId: EV, add: "yes" }, "bad_request"], ["/save", { what: "table", name: "Table 1", seats: 8 }, "bad_request"], ["/save", { what: "here", id: G1, here: true }, "bad_request"], ["/save", { what: "cost", category: "Venue", item: "x", amount: 0, on: "2027-01-02" }, "bad_amount"],
      ["/remove", { what: "large", id: BIG }, "bad_request"], ["/remove", { what: "guest", id: G1 }, "bad_request"], ["/remove", { what: "cost" }, "bad_request"]] as const) {
      const r = await big(cookie, path ? `/${BIG}${path}` : "", b);
      expect([r.status, await r.json()], JSON.stringify(b)).toEqual([400, { error }]);
    }
    expect(seen.length, "Salesforce is never asked").toBe(before);
    for (const p of ["", `/${BIG}/save`, `/${BIG}/remove`, `/${BIG}/file`]) expect((await big(cookie, p, about, false)).status, p).toBe(403);
    for (const code of ["in_another", "too_many", "not_empty"]) {
      large.save = () => json({ error: code }, 409);
      const r = await big(cookie, `/${BIG}/save`, good[1]);
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
  });

  it("takes and opens its own files only", async () => {
    const seen = world(), cookie = await signIn(), url = `${APP}/api/large-events/${BIG}/file`;
    const send = (bytes: Uint8Array, q: string) => call(e, url + q, { cookie, method: "POST", write: true, body: bytes as unknown as string, headers: { "Content-Type": "application/octet-stream" } });
    expect((await send(PDF, `?name=Signs&cost=${COST}`)).status).toBe(200);
    expect(Object.fromEntries(new URL(seen.at(-1)!.url).searchParams)).toEqual({ large: BIG, name: "Signs", type: "pdf", cost: COST });
    expect((await send(PDF, "?name=x")).status, "a picture has to be a photo").toBe(400);
    expect((await big(cookie, `/${BIG}/file/${DOC}`)).headers.get("content-type")).toBe("application/pdf");
    large.file = () => new Response(PDF, { headers: { "X-WCF-Contact": "069WK000000OTHERAA" } });
    expect((await big(cookie, `/${BIG}/file/${DOC}`)).status).toBe(502);
  });

  it("adds the whole weekend up, and splits it by event", () => {
    const d = shapeLarge(weekend(), BIG);
    expect(largeBottom(d)).toMatchObject({ cost: 1299.75, payments: 1400, typed: 80, unsorted: 75, came: 1480, left: 180.25, costEach: null });
    expect(largeSplit(d)).toEqual([{ eventId: EV, name: "Benefit Dinner", cost: 1200.5, came: 1400 }, { eventId: EV2, name: "Breakfast", cost: 0, came: 0 }, { eventId: null, name: "Shared by all of them", cost: 99.25, came: 80 }]);
    expect(largeBottom({ ...d, money: null })).toBeNull();
    expect(largeSplit({ ...d, money: null }).every((x) => x.came === null)).toBe(true);
  });
});
