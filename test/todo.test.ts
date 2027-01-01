// My work: everything waiting on one staff member, joined from Salesforce, the app's own database and the website's shop.
// Salesforce decides who may work in what; these tests check that the Worker leaves out what it refuses, keeps the rest
// when one list breaks, and passes on only the fields it knows.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { cleanTodo } from "../worker/todo";
import { TODO_AREAS, clearAreas, firstRows, foldedWith, needsToday, peopleIn, restByTrack, staysFolded, todaySaid, todoSections, type TodoData, type TodoItem, type TodoShop } from "../src/lib/todo";

const BASE = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const SHOP = "https://shop.example.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TODO1AA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com";
const SF = `${SFHOST}/services/apexrest/wcfapp/v1`;
const DUE = `${SFHOST}/services/apexrest/wcfapphandler/v1/due`;
const PERSON = "003WK000001TODOAAA";
const id = (n: number) => `a0XWK000${String(n).padStart(3, "0")}TODOAAA`;
const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const withShop = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_" + "a".repeat(64) });

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const etDay = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const follow = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n), ref: `OUT-${n}`, reason: "New Interest", track: "resiliency", status: "Pending Outreach", priority: 2, personId: PERSON, personName: "Ann Example",
  openedOn: "2026-12-20T00:00:00Z", ageDays: 1, overdue: false, nextAction: "Call", assignedToId: null, mine: false, ...over,
});
/** WCF_AppTodo's answer for someone with several roles, plus fields it never sends: if one ever came, it must stop here. */
const lists = (over: Record<string, unknown> = {}) => ({
  asOf: "x", today: etDay(0), tracks: [], failed: [], store: true,
  areas: {
    approvals: [{ id: id(11), ref: "REQ-0007", kind: "export", who: "Kim Asker", since: etDay(-1), title: "SECRET title", reason: "SECRET reason" }],
    binders: [{ id: id(12), personId: PERSON, who: "Ben Binder", cohort: "Cohort 9", since: etDay(-3), address: "SECRET street" }],
    missedSessions: [{ id: id(22), personId: PERSON, who: "Mia Missed", cohort: "Cohort 9", weeks: [1, 3, "SECRET"], week1: true, since: etDay(-2), notes: "SECRET notes" }],
    recordings: [{ id: id(13), cohortId: id(9), cohort: "Cohort 9", week: 3, since: etDay(-1), url: "https://SECRET.example" }],
    weeklyChecks: [{ n: 3, stem: "SECRET question" }],
    uploads: [{ n: 4, since: etDay(-5) }],
    grants: [{ id: id(14), who: "Example Fund", what: "Interim report", kind: "Interim Report", due: etDay(-3), amount: 98765 }, { id: id(15), who: "Later Fund", what: "Final report", kind: "Final Report", due: etDay(9) }],
    recurring: [{ id: id(16), who: "Dee Donor", kind: "failed", n: 2, amount: 98765 }],
    thanks: [{ id: id(19), who: "Tia Donor", kind: "Gift to mail", failed: false, since: etDay(-2), reason: "SECRET 98765" }, { id: id(20), who: "Ned Donor", kind: "Email", failed: true, since: etDay(-1) }],
    giftCheck: [{ id: "giftCheck", n: 2, amount: 98765 }],
    formErrors: [],
    madeUp: [{ id: id(17), who: "SECRET area" }],
  },
  ...over,
});
const dogs = () => ({
  records: [{ id: id(18), handlerId: PERSON, handlerName: "Hal Handler", dogId: "a0TWK000001TODOAAA", dogName: "Rex", category: "Vaccination record", takenOn: etDay(-360), dueOn: etDay(-2), dueFor: "Rabies", createdDate: "2026-01-01T15:00:00.000Z" }],
});

type Answer = (url: URL, init?: RequestInit) => Response | Promise<Response> | null;
function fake(answer: Answer): string[] {
  const seen: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    seen.push(url);
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Todo", active: true });
    const r = await answer(new URL(url), init);
    if (r) return r;
    throw new Error("unexpected fetch " + url);
  });
  return seen;
}
/** Salesforce with every list answering, except the ones a test changes. */
const org = (over: { work?: () => Response; list?: () => Response; due?: () => Response; me?: () => Response } = {}): Answer => (u) => {
  const url = u.toString();
  if (url === `${SF}/work?filter=all`) return over.work?.() ?? json({ asOf: "x", items: [follow(1), follow(2, { assignedToId: USER, assignedToName: "Sam Todo", mine: true, track: "k9" }), follow(3, { assignedToId: "005WK000000OTHR1AA", assignedToName: "Kim Other", personName: "Someone Elses" })] });
  if (url === `${SF}/todo/list`) return over.list?.() ?? json(lists());
  if (url === `${SF}/me`) return over.me?.() ?? json({ track: null, roles: [], flags: false });
  if (url === DUE) return over.due?.() ?? json(dogs());
  return null;
};
async function signIn(en = e): Promise<string> {
  const start = await call(en, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(en, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function load(answer: Answer, en = e): Promise<{ status: number; d: TodoData; raw: string; seen: string[] }> {
  const seen = fake(answer);
  const r = await call(en, `${BASE}/api/todo`, { cookie: await signIn(en) });
  const raw = await r.text();
  return { status: r.status, d: JSON.parse(raw) as TodoData, raw, seen };
}
const of = (d: { items: TodoItem[] }, area: string) => d.items.filter((i) => i.area === area);

beforeEach(async () => { await env.DB.prepare("DELETE FROM member_invites").run(); });
afterEach(() => vi.restoreAllMocks());

describe("everything waiting on one person", () => {
  it("says how many follow-ups Salesforce left out of a very long list", async () => {
    const { d } = await load(org({ work: () => json({ asOf: "x", items: [follow(1)], more: 3 }) }));
    expect([d.work.length, d.more]).toEqual([1, 3]);
    expect((await load(org())).d.more).toBe(0);
  });

  it("joins the lists, links each row to where it is done, and passes on only fields it knows", async () => {
    const { status, d, raw } = await load(org());
    expect(status).toBe(200);
    expect(raw).not.toMatch(/SECRET|98765|madeUp/);
    expect(d.failed).toEqual([]);
    expect(of(d, "approvals")).toEqual([{
      area: "approvals", id: id(11), title: "Personal-data export", detail: "REQ-0007 · asked by Kim Asker", href: "/approvals", since: etDay(-1), due: null, late: false, n: 1,
    }]);
    expect(of(d, "binders")[0]).toMatchObject({ title: "Ben Binder", detail: "Certificate binder · Cohort 9", href: "/resiliency#binders" });
    expect(of(d, "missedSessions")[0]).toMatchObject({ title: "Mia Missed", detail: "Cohort 9 · missed weeks 1 and 3 · Week 1 make-up not finished", href: "/resiliency/next#nc-missed" });
    expect(of(d, "recordings")[0]).toMatchObject({ title: "Cohort 9, week 3", href: `/resiliency?cohort=${id(9)}` });
    expect(of(d, "weeklyChecks")).toEqual([expect.objectContaining({ title: "3 weeks", detail: "Read the questions, then approve them", href: "/weekly-checks", n: 3 })]);
    expect(of(d, "uploads")[0]).toMatchObject({ title: "4 uploads nobody has looked at", n: 4 });
    expect(of(d, "grants").map((i) => [i.title, i.detail, i.late])).toEqual([["Example Fund", "Interim report", true], ["Later Fund", "Final report", false]]);
    expect(of(d, "recurring")[0]).toMatchObject({ title: "Dee Donor", detail: "Payment failed 2 times" });
    expect(of(d, "dogRecords")[0]).toMatchObject({ title: "Rex: Rabies", detail: "Handler: Hal Handler", due: etDay(-2), late: true });
    expect(of(d, "thanks").map((i) => [i.title, i.detail, i.href])).toEqual([["Tia Donor", "Item to mail", "/development/thank-yous"], ["Ned Donor", "The thank-you email didn’t go out", "/development/thank-yous"]]);
    expect(of(d, "giftCheck")[0]).toMatchObject({ title: "2 payments", href: "/development/giving#giving-check", n: 2 });
    expect(d.areas).toContain("formErrors");
    expect(d.areas).not.toContain("quizzes");
  });

  it("shows follow-ups that are theirs or nobody's, and only counts the ones other staff are on", async () => {
    const { d, raw } = await load(org());
    expect(d.work.map((w) => w.ref)).toEqual(["OUT-1", "OUT-2"]);
    expect(d.withOthers).toEqual({ resiliency: 1 });
    expect(raw).not.toContain("Someone Elses");
  });

  it("app accounts waiting for a person come from the app's own database, as a count", async () => {
    const at = Math.floor(Date.now() / 1000) - 3 * 86_400;
    await env.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, status, source, reason, created_at) VALUES ('todo-1', ?, 'mac', 'review', 'interest', 'shared_email', ?)").bind(PERSON, at).run();
    const { d, raw } = await load(org());
    expect(of(d, "accounts")).toEqual([expect.objectContaining({ title: "1 app account to approve", n: 1, since: etDay(-3), href: "/people#accounts" })]);
    expect(raw).not.toContain("shared_email");
    // Intake is Resiliency's work: another track isn't handed it.
    vi.restoreAllMocks();
    expect(of((await load(org({ list: () => json(lists({ tracks: ["resiliency"] })), me: () => json({ track: "resiliency", roles: [], flags: false }) }))).d, "accounts")).toHaveLength(1);
    vi.restoreAllMocks();
    const k9 = (await load(org({ list: () => json(lists({ tracks: ["k9"] })), me: () => json({ track: "k9", roles: [], flags: false }) }))).d;
    expect([of(k9, "accounts"), k9.areas.includes("accounts"), k9.failed]).toEqual([[], false, []]);
  });

  it("anyone can approve a volunteer's or donor's own sign-up, whatever their track; interest forms stay with Resiliency", async () => {
    const at = Math.floor(Date.now() / 1000) - 2 * 86_400;
    const add = (n: number, source: string) => env.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, status, source, reason, created_at) VALUES (?, ?, ?, 'review', ?, 'shared_email', ?)").bind(`todo-${n}`, PERSON, `mac${n}`, source, at).run();
    await add(1, "form");
    await add(2, "signup");
    await add(3, "signup");
    const seen = async (tracks: string[], me?: () => Response) => {
      vi.restoreAllMocks();
      const { d } = await load(org({ list: () => json(lists({ tracks })), me: me ?? (() => json({ track: tracks[0] ?? null, roles: [], flags: false })) }));
      return [...of(d, "accounts"), ...of(d, "signups")].map((i) => i.title);
    };
    const all = ["1 app account to approve", "2 volunteer or donor accounts to approve"];
    expect(await seen([])).toEqual(all);
    expect(await seen(["resiliency"])).toEqual(all);
    expect(await seen(["community"])).toEqual([all[1]]);
    expect(await seen(["k9"])).toEqual([all[1]]);
    // Someone who only runs classes settles none, and nobody does when Salesforce refuses to say who they are.
    expect(await seen([], () => json({ track: "facilitator", roles: [], flags: false }))).toEqual([]);
    expect(await seen([], () => json({ error: "forbidden" }, 403))).toEqual([]);
  });
});

describe("one list never costs the others", () => {
  it("a list this person may not see is left out, not reported as broken", async () => {
    const { d } = await load(org({ due: () => json({ error: "forbidden" }, 403) }));
    expect(d.failed).toEqual([]);
    expect(d.areas).not.toContain("dogRecords");
    expect(of(d, "binders")).toHaveLength(1);
  });

  it("a list that breaks is named, and the rest still shows", async () => {
    const { status, d } = await load(org({ due: () => json({ error: "server_error" }, 500), list: () => json(lists({ failed: ["quizzes", "nonsense"] })) }));
    expect(status).toBe(200);
    expect(d.failed.sort()).toEqual(["dogRecords", "quizzes"]);
    expect(d.listFailed).toBe(false);
    expect(d.work).toHaveLength(2);
  });

  it("without Salesforce's list, follow-ups still show, and the page is told the rest is missing", async () => {
    const { status, d } = await load(org({ list: () => json({ error: "not_found" }, 404) }));
    expect(status).toBe(200);
    expect(d.listFailed).toBe(true);
    expect(d.work).toHaveLength(2);
    expect(of(d, "dogRecords")).toHaveLength(1);
  });

  it("without follow-ups, the other lists still show", async () => {
    const { status, d } = await load(org({ work: () => json({ error: "server_error" }, 500) }));
    expect(status).toBe(200);
    expect(d.failed).toEqual(["followups"]);
    expect(of(d, "binders")).toHaveLength(1);
  });

  it("with nothing from Salesforce it says so, rather than show a short list", async () => {
    const down = () => json({ error: "server_error" }, 500);
    const { status, d } = await load(org({ work: down, list: down, due: down }));
    expect(status).toBe(502);
    expect(d).toEqual({ error: "salesforce_unavailable" });
  });

  it("a Salesforce sign-in that ended signs the person out of the app", async () => {
    const seen = fake((u) => (u.toString().startsWith(`${SF}/work`) ? json({}, 401) : null));
    const ck = await signIn();
    vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
      seen.push(String(input));
      return String(input).includes("/oauth2/token") ? json({ error: "invalid_grant" }, 400) : json({}, 401);
    });
    const r = await call(e, `${BASE}/api/todo`, { cookie: ck });
    expect(r.status).toBe(401);
    expect(seen.some((u) => u.includes("/todo/list"))).toBe(false);
  });
});

describe("shop orders, on their own", () => {
  const order = (n: number, over: Record<string, unknown> = {}) => ({
    id: n, number: String(n), status: "processing", placedAt: new Date(Date.now() - 4 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z"), shippedAt: null, printedAt: null,
    name: "SECRET Buyer", city: "SECRET City", state: "FL", shipping: "USPS", note: "SECRET note", inShipStation: false, tracking: [], items: [{ name: "Paw Ornament", options: "", qty: 2, print: true }], ...over,
  });
  const shopOrg = (access: Response, shop: () => Response): Answer => (u) => (u.toString() === `${SF}/store/access` ? access : u.origin === SHOP ? shop() : null);
  const get = async (answer: Answer) => {
    const seen = fake(answer);
    const r = await call(withShop, `${BASE}/api/todo/shop`, { cookie: await signIn(withShop) });
    const raw = await r.text();
    return { status: r.status, d: JSON.parse(raw) as TodoShop, raw, seen };
  };

  it("lists orders to print or ship by number, never the buyer", async () => {
    const { d, raw } = await get(shopOrg(json({ allowed: true }), () => json({
      version: 1, asOf: "2026-12-22T17:00:00Z", shippedDays: 30, truncated: false,
      orders: [order(7), order(8, { status: "on-hold" }), order(9, { status: "completed" }), order(10, { printedAt: "2026-12-22T14:00:00Z", inShipStation: true, placedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z") })],
    })));
    expect(d.ok).toBe(true);
    expect(d.items.map((i) => [i.title, i.detail, i.late])).toEqual([["Order 7", "Print 2 ornaments, then ship · not in ShipStation yet", true], ["Order 10", "Ready to ship", false]]);
    expect(raw).not.toContain("SECRET");
  });

  it("without the store role the website is never asked", async () => {
    const { status, seen } = await get(shopOrg(json({ error: "not_allowed" }, 403), () => json({})));
    expect(status).toBe(403);
    expect(seen.some((u) => u.startsWith(SHOP))).toBe(false);
  });

  it("a website that doesn't answer is reported, not shown as nothing to do", async () => {
    const { status, d } = await get(shopOrg(json({ allowed: true }), () => new Response("down", { status: 503 })));
    expect(status).toBe(200);
    expect(d).toEqual({ ok: false, items: [] });
  });

  it("the page asks for orders only when the person has the role and the shop is connected", async () => {
    expect((await load(org(), withShop)).d.shop).toBe(true);
    vi.restoreAllMocks();
    expect((await load(org())).d.shop).toBe(false);
    vi.restoreAllMocks();
    expect((await load(org({ list: () => json(lists({ store: false })) }), withShop)).d.shop).toBe(false);
  });
});

describe("who may ask", () => {
  it("needs a staff sign-in, and takes no input", async () => {
    fake(org());
    for (const p of ["/api/todo", "/api/todo/shop"]) expect((await call(e, `${BASE}${p}`)).status).toBe(401);
    const ck = await signIn();
    for (const p of ["/api/todo?userId=005", "/api/todo/shop?x=1"]) expect((await call(e, `${BASE}${p}`, { cookie: ck })).status).toBe(400);
  });

  it("sample mode answers with made-up data only", async () => {
    const mock = makeEnv({ DEV_MOCK: "1" });
    const ck = cookieFrom(await call(mock, `${LOCAL}/auth/login?return=/work`));
    const d = await (await call(mock, `${LOCAL}/api/todo`, { cookie: ck })).json<TodoData>();
    expect(new Set(d.items.map((i) => TODO_AREAS[i.area].track))).toEqual(new Set(["team", "resiliency", "k9", "community", "fundraising", "leadership"]));
    expect((await (await call(mock, `${LOCAL}/api/todo/shop`, { cookie: ck })).json<TodoShop>()).items.length).toBeGreaterThan(0);
  });

  it("sample mode can show a track's own list", async () => {
    const want = { resiliency: ["accounts", "binders", "classQuestions", "classRecords", "missedSessions", "recordings", "signups", "social", "toCall", "weeklyChecks"], k9: ["dogQuestions", "dogRecords", "dogReviews", "heats", "paidApps", "quizzes", "sessions", "signups", "social", "uploads"], community: ["hoursToApprove", "signups", "social", "volunteerHours", "volunteerOutreach"] };
    for (const [track, own] of Object.entries(want)) {
      const mock = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: track });
      const d = await (await call(mock, `${LOCAL}/api/todo`, { cookie: cookieFrom(await call(mock, `${LOCAL}/auth/login?return=/work`)) })).json<TodoData>();
      expect(d.areas.filter((a) => a !== "followups").sort(), track).toEqual(["asks", "bookings", "meetings", "approvals", "approved", ...own].sort());
      expect([d.tracks, d.work.every((w) => w.track === track), d.shop], track).toEqual([[track], true, track === "community"]);
    }
  });
});

// Seth, Dec 31 2026: no email for a new application. "They will just need to be reviewed in the team room."
describe("an application nobody has reviewed", () => {
  it("opens the application itself, and says only who and since when", () => {
    const [row] = cleanTodo({ areas: { dogReviews: [{ id: id(31), who: "Ann Example", since: etDay(-2), stage: "SECRET", answers: "SECRET" }] } }).items;
    expect(row).toMatchObject({ area: "dogReviews", title: "Ann Example", href: `/service-dog/application/${id(31)}`, since: etDay(-2) });
    expect(JSON.stringify(row)).not.toContain("SECRET");
    expect(TODO_AREAS.dogReviews.track).toBe("k9");
  });
  it("is left out without a real id", () => expect(cleanTodo({ areas: { dogReviews: [{ id: "x", who: "Ann Example" }] } }).items).toEqual([]));
});

describe("an application that hasn't saved", () => {
  it("names the person and what Salesforce refused, under Service dog, and nothing else", () => {
    const [row] = cleanTodo({ areas: { paidApps: [{ id: id(30), personId: PERSON, who: "Pat Paid", why: "Invalid email address: Vet Email", since: etDay(-1), answers: "SECRET", ref: "cs_test_SECRET" }] } }).items;
    expect(row).toMatchObject({ area: "paidApps", title: "Pat Paid", href: `/person/${PERSON}`, since: etDay(-1) });
    expect(row.detail).toContain("Salesforce said: Invalid email address: Vet Email");
    expect(JSON.stringify(row)).not.toContain("SECRET");
    expect(TODO_AREAS.paidApps.track).toBe("k9");
    expect(row.detail).toContain("Paid the fee");
  });
  it("says so when no fee was taken", () => {
    const [row] = cleanTodo({ areas: { paidApps: [{ id: id(30), personId: PERSON, who: "Pat Free", why: "Test refusal", since: etDay(-1), paid: false }] } }).items;
    expect(row.detail).toBe("Pressed Send, but the application wouldn’t go in. No fee was taken. Salesforce said: Test refusal");
  });
});

describe("grouping by track", () => {
  const base = (over: Partial<TodoData> = {}): TodoData => ({
    asOf: "x", tracks: [], areas: ["followups", "binders", "uploads", "approvals", "recordings", "weeklyChecks"], work: [], withOthers: {}, more: 0, failed: [], listFailed: false, shop: false,
    items: [...cleanTodo(lists()).items], ...over,
  });
  const wi = (n: number, over: Record<string, unknown>) => follow(n, { lastUpdateOn: null, lastUpdateBy: null, assignedToName: null, followUpOn: null, trying: null, ...over }) as unknown as TodoData["work"][number];
  const shape = (d: TodoData, show: Parameters<typeof todoSections>[2] = "yours", shop: TodoShop | null = null) =>
    todoSections(d, shop, show).filter((s) => s.count > 0).map((s) => [s.track, s.groups.map((g) => g.area)]);

  it("shows everything someone may work in, by track", () => {
    expect(shape(base())).toEqual([["resiliency", ["missedSessions", "recordings", "weeklyChecks", "binders"]], ["k9", ["uploads"]], ["fundraising", ["grants", "recurring", "thanks", "giftCheck"]], ["leadership", ["approvals"]]]);
  });

  it("a track's manager also sees what a role on top of the track brings, such as flagged follow-ups for a responder", () => {
    const d = base({ tracks: ["k9"], items: [], work: [wi(1, { reason: "High-Risk Result", priority: 1 }), wi(2, { track: "k9" })], withOthers: { k9: 1 } });
    expect(shape(d)).toEqual([["resiliency", ["followups"]], ["k9", ["followups"]]]);
    expect(todoSections(d, null, "yours").map((s) => s.withOthers)).toEqual([0, 0, 1, 0, 0, 0]);
    expect(shape(d, "k9")).toEqual([["k9", ["followups"]]]);
  });

  it("shop orders sit with Community relations", () => {
    const shop: TodoShop = { ok: true, items: [{ area: "orders", id: "7", title: "Order 7", detail: null, href: "/store", since: null, due: null, late: true, n: 1 }] };
    expect(shape(base({ items: [] }), "yours", shop)).toEqual([["community", ["orders"]]]);
  });

  it("Home puts who needs a call first: high-risk results, people who asked, and anything late", () => {
    const work = [
      wi(1, { reason: "High-Risk Result", priority: 1 }), wi(2, { reason: "Call Request", personId: "003WK000002TODOAAA" }), wi(3, { overdue: true }),
      wi(4, {}), wi(5, { reason: "Website Inquiry", personId: null }), wi(6, { reason: "Website Inquiry", personId: null, overdue: true }),
    ];
    const today = needsToday(base({ work }));
    expect(today.map((w) => w.ref)).toEqual(["OUT-1", "OUT-2", "OUT-3", "OUT-6"]);
    // Two follow-ups for one person are one person; an inquiry with no record counts on its own.
    expect(peopleIn(today)).toBe(3);
  });

  it("a folded list on Home opens again for anyone new, or anyone who turned late or high-risk", () => {
    const a = wi(1, { reason: "High-Risk Result", priority: 1 }), b = wi(2, { reason: "Call Request" });
    const seen = foldedWith([a, b]);
    expect(staysFolded(null, [a, b])).toBe(false);
    expect(staysFolded(seen, [a, b])).toBe(true);
    expect(staysFolded(seen, [b])).toBe(true);
    expect(staysFolded(seen, [a, b, wi(3, { reason: "Call Request" })])).toBe(false);
    expect(staysFolded(seen, [{ ...a, overdue: true }, b])).toBe(false);
    expect(staysFolded(seen, [a, { ...b, priority: 1 }])).toBe(false);
  });

  it("the folded list still says how many people, and how many are high-risk or late", () => {
    expect(todaySaid([wi(1, { reason: "Call Request" })])).toBe("1 person");
    expect(todaySaid([wi(1, { priority: 1, overdue: true }), wi(2, { personId: "003WK000002TODOAAA", overdue: true })])).toBe("2 people, 1 high-risk, 2 late");
  });

  it("the rest of Home is one line for each kind of work, their own tracks first, and nothing is counted twice", () => {
    const work = [wi(1, { overdue: true }), wi(2, {}), wi(3, {}), wi(4, { reason: "Website Inquiry", track: "community" }), wi(5, { reason: "Partnership Inquiry", track: "community" })];
    const rest = restByTrack(base({ work, tracks: ["community"] }), null);
    expect(rest[0]).toMatchObject({ track: "community", lines: [{ area: "followups", count: 2, text: "2 inquiries", href: "/work?track=community" }] });
    const lines = rest.flatMap((s) => s.lines);
    expect(lines.filter((l) => l.area === "followups").map((l) => l.text)).toEqual(["2 inquiries", "2 new interest forms"]);
    expect(lines.filter((l) => l.area === "binders")).toMatchObject([{ count: 1 }]);
    expect(restByTrack(base({ items: [], work: [wi(1, { overdue: true })] }), null)).toEqual([]);
  });

  it("urgent kinds come first, then late ones, and counts add up what each row stands for", () => {
    const d = base({ work: [wi(1, { priority: 1, overdue: true })] });
    expect(todoSections(d, null, "resiliency")[0]).toMatchObject({ count: 7, late: 1, groups: [{ area: "followups", urgent: true }, { area: "missedSessions" }, { area: "recordings" }, { area: "weeklyChecks" }, { area: "binders" }] });
    expect(todoSections(d, null, "k9")[0].count).toBe(4);
  });

  it("shortens a long list, but never leaves out an urgent follow-up", () => {
    const work = [...Array(7).keys()].map((n) => wi(n, { priority: 1 })).concat([...Array(10).keys()].map((n) => wi(n + 7, { priority: 2 })));
    expect(firstRows({ work, items: [] }, 5).work).toEqual(work.slice(0, 7));
    expect(firstRows({ work: work.slice(5), items: [] }, 5).work).toEqual(work.slice(5, 10));
    expect(firstRows({ work: work.slice(7, 13), items: [] }, 5).work).toHaveLength(6);   // one more is shown, not hidden behind a button
    const items = base().items;
    expect(items.length).toBeGreaterThan(6);
    expect(firstRows({ work: [], items }, 5).items).toEqual(items.slice(0, 5));
  });

  it("a long list never folds away someone who asked for a call, or a late follow-up", () => {
    // Salesforce's order: high-risk results, then late ones, then the longest wait. A call asked for today is the newest, so it comes last.
    const work = [
      wi(0, { reason: "High-Risk Result", priority: 1 }), wi(1, { reason: "High-Risk Result", priority: 1 }),
      ...[2, 3, 4, 5, 6].map((n) => wi(n, { overdue: true })), ...[7, 8, 9].map((n) => wi(n, {})), wi(10, { reason: "Call Request" }),
    ];
    const few = firstRows({ work, items: [] }, 5).work;
    expect(few.map((w) => w.ref)).toEqual(["OUT-0", "OUT-1", "OUT-2", "OUT-3", "OUT-4", "OUT-5", "OUT-6", "OUT-10"]);
    // Everyone Home lists under who needs a call today is in view on Everything waiting too.
    expect(needsToday(base({ work })).filter((w) => !few.includes(w))).toEqual([]);
  });

  it("names what was checked and is clear, never what couldn't be checked or isn't theirs", () => {
    const d = base({ areas: ["followups", "binders", "formErrors", "quizzes"], failed: ["quizzes"] });
    expect(clearAreas(d, null, "yours")).toEqual(["formErrors"]);
    expect(clearAreas(d, { ok: true, items: [] }, "yours")).toEqual(["orders", "formErrors"]);
    expect(clearAreas(d, { ok: false, items: [] }, "community")).toEqual([]);
  });
});
