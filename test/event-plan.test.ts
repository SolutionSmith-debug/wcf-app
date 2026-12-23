// Planning an event (Seth and A.J., Dec 23 2026): tables, who does what, the door, costs with receipts, and what came in.
// Salesforce is a fake here; every person, event and amount is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { testJpeg } from "./photo-fake";
import { TOOLS } from "../worker/agent-tools";
import { shapePlan } from "../worker/event-plan";
import { bottomLine, type EventPlan } from "../src/lib/event-plan";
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
  guests: [{ id: G1, personId: ANN, name: "Ann Example", tableId: T1, seat: 2, state: "signed_up", headline: "Owner", bio: "Words", sharing: "Share", sharePhoto: true, answeredOn: "2027-01-02", answeredIn: "App", ...LEAK }, { id: "nope" }],
  people: [{ personId: "003WK00000000BOAAA", name: "Bo Example", state: "came", ...LEAK }],
  roles: [{ id: "a6RWK0000000001AAA", kind: "Emergency", job: "Hospital", name: null, phone: "javascript:1", note: null }, { id: "a6RWK0000000002AAA", kind: "Boss", job: "x" }],
  costs: [{ id: COST, category: "Venue", what: "Room", vendor: "Sample Hall", amount: 1200.5, on: "2027-01-02", by: "Pat Staff", files: [{ id: DOC, name: "Receipt", type: "pdf", url: "LEAK" }, { id: DOC, type: "exe" }], ...LEAK }],
  pictures: [], categories: ["Venue", "Food"], counts: { signedUp: 2, came: 1, noShow: 0, canceled: 0, hours: 0 }, heard: [{ name: "Radio", people: 1 }, { name: "TV", people: 3 }], states: [{ name: "", people: 1 }],
  money: { received: { event: 900, gift: 500, part: 0, grant: 0, unsure: 75 }, typed: [{ id: "a6IWK0000000001AAA", what: "Raffle", amount: 80, on: "2027-01-09", ...LEAK }], more: false }, ...over,
});
let answers: Record<string, (u: URL, init?: RequestInit) => Response>;
const world = (): Seen[] => outside((u, init) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)]?.(u, init) : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string, path = "", ev = EV) => call(e, `${APP}/api/event-plan/${ev}${path}`, { cookie });
const post = (cookie: string, path: string, body: unknown, write = true, ev = EV) => call(e, `${APP}/api/event-plan/${ev}${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const file = (cookie: string, bytes: Uint8Array, q = "") => call(e, `${APP}/api/event-plan/${EV}/file${q}`, { cookie, method: "POST", write: true, body: bytes as unknown as string, headers: { "Content-Type": "application/octet-stream" } });
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'event_plan%' ORDER BY id").all()).results;
const PDF = new TextEncoder().encode("%PDF-1.4 sample receipt");

beforeEach(async () => {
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
      { what: "seat", personId: ANN, tableId: T1, seat: 3 }, { what: "seat", name: "Guest of Ann", tableId: null, seat: null }, { what: "card", id: G1, headline: "Owner", bio: null, told: true, photo: false }, { what: "here", id: G1, personId: ANN, here: true },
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
      [{ what: "seat", tableId: T1, seat: 1 }, "bad_request"], [{ what: "seat", personId: ANN, name: "Ann", tableId: T1, seat: 1 }, "bad_request"], [{ what: "seat", personId: ANN, tableId: null, seat: 1 }, "bad_seat"], [{ what: "card", id: G1, told: "yes", photo: false }, "bad_told"],
      [{ what: "constructor" }, "bad_request"], [{}, "bad_request"], [[], "bad_request"]] as const) {
      const r = await post(cookie, "/save", b);
      expect([r.status, await r.json()], JSON.stringify(b)).toEqual([400, { error }]);
    }
    for (const b of [{ what: "table" }, { what: "event", id: T1 }, { what: "table", id: T1, all: true }]) expect((await post(cookie, "/remove", b)).status).toBe(400);
    expect(seen.length, "Salesforce is never asked").toBe(before);
    for (const path of ["/save", "/remove", "/file"]) expect((await post(cookie, path, good[0], false)).status, path).toBe(403);
    for (const code of ["table_full", "seat_taken", "they_said_no", "not_open"]) {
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

  it("is no agent's tool, and Salesforce's lists and roles match the app's", () => {
    expect(TOOLS.some((t) => /seat|event_plan|receipt|table/i.test(t.name))).toBe(false);
    expect([...heard.matchAll(/<value>\s*<fullName>([^<]+)</g)].map((m) => m[1])).toEqual([...HEARD_ABOUT]);
    expect(volunteerStaff).toMatch(/<apexClass>WCF_AppEventPlan<\/apexClass>/);
    expect(volunteerStaff).not.toMatch(/WCF_Event_Income__c|WCF_MemberTable/);
    expect(memberService).toMatch(/<apexClass>WCF_MemberTable<\/apexClass>/);
    expect(memberService).not.toMatch(/WCF_AppEventPlan/);
    expect(memberService).not.toMatch(/WCF_Event_(Cost|Income|Role)__c/);
  });
});
