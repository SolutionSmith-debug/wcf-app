// Donor pages for staff: the money figures donors read and what they can sponsor. Salesforce (WCF_AppDonorPages) decides
// who may keep them; these tests cover what the Worker lets through, what it passes on, what it writes in the activity log
// and what it never does. The donors' side is in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { testJpeg } from "./photo-fake";
import { TOOLS } from "../worker/agent-tools";
import { giveLink, formsReady, shapeReport } from "../worker/donor-data";
import { cleanListing, cleanReport, shapeFunds, shapeSponsors } from "../worker/donor-pages";
import {
  asDonorsSee, dogLine, isLink, listingProblems, openUntil, percentOf, readMoney, reportProblems, restOf, saveWords, sponsorTotals, standing, totalOf,
  type ListingInput, type ReportInput, type StaffFunds, type StaffListing, type StaffReport, type StaffSponsors,
} from "../src/lib/donor-pages";
import { roleInfo } from "../src/lib/staff-access";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const PAT = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const BASE = "/services/apexrest/wcfdonorpages/v1";
const R1 = "a0RWK0000000R1AAAA", L1 = "a0SWK0000000L1AAAA", DOG = "a0DWK0000000D1AAAA", EVENT = "701WK00000EVENT1AA";
const V1 = "0123456789abcdef";
const NOTE = "Approved by the treasurer on December 1";

const REPORT: ReportInput = {
  period: "2025", starts: "2025-01-01", ends: "2025-12-31", source: "Made-up return", link: null,
  parts: [
    { part: "Programs", amount: 700, text: "PRIVATE WORDS", lines: [{ label: "Vet bills", amount: 300 }] },
    { part: "Administration", amount: 100, text: null, lines: [] },
    { part: "Fundraising", amount: 200, text: null, lines: [] },
  ],
};
const LISTING: ListingInput = { kind: "Dog", title: "Juniper", story: "PRIVATE WORDS", purpose: "Food", fallback: "Other dogs", goal: 6000, other: null, ends: null, news: null, dog: DOG, event: null };
const sfReport = (over: Record<string, unknown> = {}) => ({ ...REPORT, id: R1, version: V1, status: "Draft", approval: null, publishedAt: null, publishedBy: null, createdById: PAT, ...over });
const sfListing = (over: Record<string, unknown> = {}) => ({
  ...LISTING, id: L1, code: "SP-0001", version: V1, status: "Draft", raised: 0, newsOn: null, photo: false, dog: { sex: "Female", breed: "Unknown", born: "2025-10-01", stage: "In Training" },
  event: null, stopped: null, locked: false, dogId: DOG, dogName: "Juniper", eventId: null, eventName: null, openedAt: null, openedBy: null, donors: ["Bo Example"], ...over,
});

describe("the figures", () => {
  it("add up, and say so when a list leaves something out", () => {
    expect(totalOf(REPORT)).toBe(1000);
    expect(restOf(REPORT.parts[0])).toBe(400);
    expect(restOf({ amount: 0.3, lines: [{ label: "a", amount: 0.1 }, { label: "b", amount: 0.2 }] })).toBe(0);
    expect([percentOf(636, 1000), percentOf(1, 1000), percentOf(0, 1000), percentOf(5, 0)]).toEqual(["64%", "under 1%", "0%", "0%"]);
    expect([readMoney("$330,858"), readMoney("12.5"), readMoney(""), readMoney("1e5"), readMoney("-3"), readMoney("12.345")]).toEqual([330858, 12.5, null, null, null, null]);
  });

  it("never says 100% for a part that isn't all of the spending", () => {
    // $997 of $1,000 is 99.7%: rounded, donors would read that nothing went to the other two parts.
    expect([percentOf(997, 1000), percentOf(2, 1000), percentOf(1, 1000)]).toEqual(["over 99%", "under 1%", "under 1%"]);
    expect([percentOf(995, 1000), percentOf(994, 1000), percentOf(999.99, 1000)]).toEqual(["over 99%", "99%", "over 99%"]);
    // All of it is still all of it, and the total is added up the same way the page does.
    expect(percentOf(1000, 1000)).toBe("100%");
    const all = { parts: [{ amount: 0.29 }, { amount: 0 }, { amount: 0 }] } as Parameters<typeof totalOf>[0];
    expect(percentOf(0.29, totalOf(all))).toBe("100%");
  });

  it("every problem is said in plain words", () => {
    expect(reportProblems(REPORT)).toEqual([]);
    const programs = (over: object) => ({ ...REPORT, parts: [{ ...REPORT.parts[0], ...over }, ...REPORT.parts.slice(1)] });
    expect(reportProblems({ ...REPORT, period: "", source: "" })).toHaveLength(2);
    expect(reportProblems({ ...REPORT, ends: "2024-12-31" })).toEqual(["The last day is before the first day."]);
    expect(reportProblems({ ...REPORT, starts: "2025-02-30" })).toHaveLength(1);
    expect(reportProblems(programs({ amount: 299 }))).toEqual(["The lines under Programs add up to more than its total."]);
    expect(reportProblems(programs({ lines: [{ label: "", amount: 1 }] }))).toHaveLength(1);
    expect(reportProblems({ ...REPORT, parts: REPORT.parts.map((p) => ({ ...p, amount: 0, lines: [] })) })).toEqual(["The three amounts can't all be 0."]);
    for (const link of ["http://example.org", "https://localhost/x", "javascript:alert(1)", 'https://example.org/"x']) expect(isLink(link), link).toBe(false);
    expect(isLink("https://example.org/return.pdf")).toBe(true);
  });

  it("a report with a part missing, or lines that don't fit, is never shown", () => {
    expect(shapeReport({ ...REPORT })).toEqual(REPORT);
    expect(shapeReport({ ...REPORT, parts: REPORT.parts.slice(1) })).toBeNull();
    expect(shapeReport({ ...REPORT, parts: [{ ...REPORT.parts[0], amount: "700" }, ...REPORT.parts.slice(1)] })).toBeNull();
    expect(shapeReport({ ...REPORT, parts: [{ ...REPORT.parts[0], amount: 10 }, ...REPORT.parts.slice(1)] })).toBeNull();
    expect(shapeReport({ ...REPORT, link: "javascript:alert(1)" })?.link).toBeNull();
  });
});

describe("a listing", () => {
  it("is checked before it is saved, and can't lose what donors rely on once it is open", () => {
    expect(listingProblems(LISTING)).toEqual([]);
    expect(listingProblems({ ...LISTING, dog: null })).toEqual(["Choose the dog."]);
    expect(listingProblems({ ...LISTING, fallback: null })).toEqual([]);
    expect(listingProblems({ ...LISTING, fallback: null }, true)).toHaveLength(1);
    expect(listingProblems({ ...LISTING, goal: 0 })).toHaveLength(1);
    expect(cleanListing({ ...LISTING, title: "  Juniper \n" })).toEqual(LISTING);
    for (const bad of [{ kind: "Person" }, { dog: "x" }, { event: EVENT }, { kind: "Item" }, { goal: "6000" }, { ends: "soon" }, { title: null }, { story: 4 }]) {
      expect(cleanListing({ ...LISTING, ...bad }), JSON.stringify(bad)).toBeNull();
    }
  });

  it("says 'Open until' only while someone can still give", () => {
    const l = { ends: "2027-03-01", goal: 100, raised: 40 };
    expect(openUntil(l, false)).toBe("2027-03-01");
    // Closed before its last day (the dog was matched, or staff closed it): the card can't say it is open until then.
    expect(openUntil(l, true)).toBeNull();
    // Fully sponsored: the card has no button, so it isn't open either.
    expect(openUntil({ ...l, raised: 100 }, false)).toBeNull();
    expect(openUntil({ ...l, goal: null, raised: 500 }, false)).toBe("2027-03-01");
    expect(openUntil({ ...l, ends: null }, false)).toBeNull();
  });

  it("shows staff a stopped listing the way donors get it: the closed card, with no word on where the dog is", () => {
    const dog = { sex: "Female" as const, breed: "Belgian Malinois", born: "2025-06-01", stage: "In Training" as const };
    const see = (status: StaffListing["status"], stopped: StaffListing["stopped"]) => asDonorsSee({ status, stopped, dog });
    // The dog was matched or left, the event is over, the last day passed: nobody can give, and only people who gave still see it.
    for (const why of ["dog_matched", "dog_left", "event_off", "ended"] as const) expect(see("Open", why), why).toEqual({ closed: true, l: { status: "Open", stopped: why, dog: { ...dog, stage: null } } });
    expect(see("Closed", null)).toEqual({ closed: true, l: { status: "Closed", stopped: null, dog: { ...dog, stage: null } } });
    // Reaching its goal doesn't close it, and a draft shows as it will look once it is open.
    for (const [status, stopped] of [["Open", "funded"], ["Open", null], ["Draft", "ended"]] as const) expect(see(status, stopped), `${status} ${stopped}`).toEqual({ closed: false, l: { status, stopped, dog } });
    expect(asDonorsSee({ status: "Open", stopped: "ended", dog: null })).toEqual({ closed: true, l: { status: "Open", stopped: "ended", dog: null } });
  });

  it("tells staff that a change to a closed listing shows at once to the people who gave", () => {
    expect(saveWords("Open")).toEqual({ button: "Save changes", done: "Saved. Donors see the change now." });
    // A closed listing is no draft: the people who gave to it still read it, with whatever was just saved.
    expect(saveWords("Closed")).toEqual({ button: "Save changes", done: "Saved. The people who gave to it see the change now." });
    expect(saveWords("Draft")).toEqual({ button: "Save draft", done: "Saved. Donors don't see it until you open it." });
    expect(saveWords(undefined)).toEqual(saveWords("Draft"));
  });

  it("describes a dog without its record: sex, breed and age only", () => {
    expect(dogLine({ sex: "Female", breed: "Belgian Malinois", born: "2025-10-20", stage: null }, "2026-12-23")).toBe("Female Belgian Malinois, about 14 months old");
    expect(dogLine({ sex: "Male", breed: null, born: "2024-01-01", stage: null }, "2026-12-23")).toBe("Male, about 2 years old");
    expect(dogLine({ sex: null, breed: null, born: "2027-01-01", stage: null }, "2026-12-23")).toBe("");
  });

  it("links only to WCF's own form, with the code and nothing else", () => {
    const on = makeEnv({ SPONSOR_FORM_DOG: "https://warriorschoice.tfaforms.net/9?tfa_2300=", SPONSOR_FORM_OTHER: "https://warriorschoice.tfaforms.net/f/donate?tfa_2301=" });
    expect(giveLink(on, "Dog", "SP-0001")).toBe("https://warriorschoice.tfaforms.net/9?tfa_2300=SP-0001");
    expect(giveLink(on, "Event", "SP-0002")).toBe("https://warriorschoice.tfaforms.net/f/donate?tfa_2301=SP-0002");
    expect(giveLink(on, "Dog", "SP-1&x=1")).toBeNull();
    for (const f of ["", "https://evil.example.org/9?tfa_1=", "https://warriorschoice.tfaforms.net.evil.org/9?tfa_1=", "http://warriorschoice.tfaforms.net/9?tfa_1=", "https://warriorschoice.tfaforms.net/9"]) {
      expect(giveLink(makeEnv({ SPONSOR_FORM_DOG: f }), "Dog", "SP-0001"), f).toBeNull();
    }
    expect(formsReady(makeEnv({ SPONSOR_FORM_DOG: "", SPONSOR_FORM_OTHER: "" }))).toEqual({ dog: false, other: false });
  });
});

describe("sponsorships added up for Finances", () => {
  const l = (id: string, over: Partial<StaffListing>) => ({ ...sfListing(), id, title: id, status: "Open", raised: 0, goal: null, ...over }) as StaffListing;
  const all = [
    l("draft", { status: "Draft", raised: 999, goal: 1000 }),
    l("closed", { status: "Closed", kind: "Event", raised: 500, goal: 400 }),
    l("matched", { stopped: "dog_matched", raised: 40.1, goal: 100 }),
    l("half", { raised: 50.2, goal: 100 }),
    l("full", { stopped: "funded", kind: "Item", raised: 120, goal: 100 }),
    l("no goal", { raised: 10 }),
  ];

  it("counts every gift once, and never what donors couldn't see", () => {
    const t = sponsorTotals(all);
    expect(t.offered.map((x) => x.id)).toEqual(["full", "half", "matched", "no goal", "closed"]);
    expect(t.given).toBe(720.3);
    expect(t.byKind).toEqual([{ kind: "Dog", given: 100.3 }, { kind: "Event", given: 500 }, { kind: "Item", given: 120 }]);
    expect(sponsorTotals([])).toEqual({ offered: [], given: 0, byKind: [], open: 0, left: 0, stopped: [] });
  });

  it("says what is still to raise only for what can be sponsored today, and flags what stopped", () => {
    const t = sponsorTotals(all);
    expect([t.open, t.left]).toEqual([2, 49.8]);
    expect(t.stopped.map((x) => x.id)).toEqual(["matched"]);
    expect(all.map(standing)).toEqual(["Draft", "Closed", "Stopped", "Open to donors", "Fully sponsored", "Open to donors"]);
  });
});

describe("as the signed-in person", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  let answer: (path: string) => Response;
  let seen: Seen[];

  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = (p) => {
      if (p === "funds") return json({ asOf: "2026-12-23T15:00:00.000Z", reports: [sfReport()] });
      if (p === "sponsors") return json({ asOf: null, listings: [sfListing()], dogs: [{ id: DOG, name: "Juniper", sex: "Female", breed: null, stage: "In Training", microchip: "leak" }], events: [{ id: EVENT, name: "Pantry", start: "2027-01-09" }, { id: "x", name: "y" }] });
      if (p === "photo") return new Response(testJpeg(480, 480, { comment: "hidden" }), { headers: { "Content-Type": "image/jpeg" } });
      return json(p.startsWith("funds") ? { report: sfReport() } : { listing: sfListing() });
    };
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname.startsWith(`${BASE}/`)) return answer(u.pathname.slice(BASE.length + 1));
      return undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const get = (path: string) => call(e, `${APP}/api/donor-pages${path}`, { cookie });
  const post = (path: string, body: unknown, init: { write?: boolean; cookie?: string } = {}) =>
    call(e, `${APP}/api/donor-pages${path}`, { method: "POST", write: init.write ?? true, cookie: init.cookie ?? cookie, body: JSON.stringify(body) });
  const putPhoto = (bytes: Uint8Array, type = "image/jpeg") => call(e, `${APP}/api/donor-pages/sponsors/${L1}/photo`, { method: "POST", write: true, cookie, body: bytes, headers: { "Content-Type": type } });
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'donorpages.%' ORDER BY id").all()).results;
  const sent = () => seen.map((s) => [s.url.replace(`${SF}${BASE}`, ""), s.body === null ? null : JSON.parse(s.body)]);

  it("reads both lists as that person, re-shaped, with no donor in them", async () => {
    const f = await (await get("/funds")).json<StaffFunds>();
    expect(f.reports[0]).toMatchObject({ id: R1, version: V1, status: "Draft", period: "2025" });
    expect(Object.keys(f.reports[0])).not.toContain("createdById");
    const s = await (await get("/sponsors")).json<StaffSponsors>();
    expect(s.listings[0]).toMatchObject({ id: L1, code: "SP-0001", dogName: "Juniper", dog: { breed: null } });
    expect([s.dogs.length, s.events.length, s.forms]).toEqual([1, 1, { dog: false, other: false }]);
    expect(JSON.stringify(s)).not.toMatch(/Bo Example|microchip/);
    expect(seen.every((x) => x.auth === "Bearer tok")).toBe(true);
    // One that can't be read stops the page rather than going missing from it.
    expect(() => shapeFunds({ reports: [sfReport({ version: "x" })] })).toThrow();
    expect(() => shapeSponsors({ listings: [sfListing({ code: "x" })] }, { dog: false, other: false })).toThrow();
  });

  it("sends a change with exactly its own fields, and logs which record, never the words or amounts", async () => {
    expect((await post("/funds", { id: null, version: null, ...REPORT })).status).toBe(200);
    expect((await post("/funds", { id: R1, version: V1, ...REPORT })).status).toBe(200);
    expect((await post(`/funds/${R1}/publish`, { version: V1, approval: `  ${NOTE} ` })).status).toBe(200);
    expect((await post(`/funds/${R1}/takedown`, { version: V1 })).status).toBe(200);
    answer = () => json({ removed: true });
    expect(await (await post(`/funds/${R1}/remove`, { version: V1 })).json()).toEqual({});
    answer = () => json({ listing: sfListing() });
    expect((await post("/sponsors", { id: null, version: null, ...LISTING })).status).toBe(200);
    expect((await post(`/sponsors/${L1}/open`, { version: V1 })).status).toBe(200);
    expect((await post(`/sponsors/${L1}/close`, { version: V1 })).status).toBe(200);
    expect(sent()).toEqual([
      ["/funds/save", { id: null, version: null, ...REPORT }], ["/funds/save", { id: R1, version: V1, ...REPORT }], ["/funds/publish", { id: R1, version: V1, approval: NOTE }],
      ["/funds/takedown", { id: R1, version: V1 }], ["/funds/remove", { id: R1, version: V1 }], ["/sponsors/save", { id: null, version: null, ...LISTING }],
      ["/sponsors/open", { id: L1, version: V1 }], ["/sponsors/close", { id: L1, version: V1 }],
    ]);
    const l = await logs();
    expect(l.map((x) => [x.action, x.record_id, x.outcome, x.detail])).toEqual([
      ["donorpages.funds", R1, "ok", "add"], ["donorpages.funds", R1, "ok", "edit"], ["donorpages.funds", R1, "ok", "publish"], ["donorpages.funds", R1, "ok", "takedown"], ["donorpages.funds", R1, "ok", "remove"],
      ["donorpages.listing", L1, "ok", "add"], ["donorpages.listing", L1, "ok", "open"], ["donorpages.listing", L1, "ok", "close"],
    ]);
    expect(JSON.stringify(l)).not.toMatch(/PRIVATE|treasurer|Juniper|700|6000/);
  });

  it("never publishes figures without who approved them", async () => {
    for (const approval of ["", "ok", null, undefined, 7, "x".repeat(256)]) {
      const r = await post(`/funds/${R1}/publish`, { version: V1, approval });
      expect([r.status, await r.json()], String(approval)).toEqual([400, { error: "bad_approval" }]);
    }
    expect(seen).toEqual([]);
  });

  it("refuses anything odd before Salesforce is asked", async () => {
    const bad: [string, unknown][] = [
      ["/funds", REPORT], ["/funds", { id: R1, version: null, ...REPORT }], ["/funds", { id: null, version: null, ...REPORT, status: "Published" }], ["/funds", { id: "x", version: V1, ...REPORT }],
      ["/funds/x/publish", { version: V1, approval: NOTE }], [`/funds/${R1}/publish`, { approval: NOTE }], [`/funds/${R1}/takedown`, { version: V1, approval: NOTE }],
      ["/sponsors", LISTING], ["/sponsors", { id: null, version: null, ...LISTING, raised: 100 }], ["/sponsors", { id: null, version: null, ...LISTING, code: "SP-0009" }],
      [`/sponsors/${L1}/open`, {}], [`/sponsors/${L1}/open`, { version: V1, by: PAT }], ["/sponsors/x/close", { version: V1 }], ["/sponsors", []], ["/funds", "text"],
    ];
    for (const [p, b] of bad) {
      const r = await post(p, b);
      expect([p, r.status, await r.json()], JSON.stringify(b)).toEqual([p, 400, { error: "bad_request" }]);
    }
    for (const [p, b] of [["/funds", { id: null, version: null, ...REPORT, period: "" }], ["/sponsors", { id: null, version: null, ...LISTING, title: "" }]] as const) {
      const r = await post(p, b);
      expect([r.status, await r.json()]).toEqual([400, { error: "rejected" }]);
    }
    expect(cleanReport({ ...REPORT, parts: [...REPORT.parts.slice(0, 2), REPORT.parts[0]] })).toBeNull();
    for (const p of ["/funds?all=1", "/sponsors?x=1", `/sponsors/${L1}/photo?v=x`, "/sponsors/x/photo"]) expect((await get(p)).status, p).toBe(400);
    expect((await post("/funds", { id: null, version: null, ...REPORT, source: "x".repeat(50_000) })).status).toBe(400);
    expect((await post(`/sponsors/${L1}/close`, { version: V1 }, { write: false })).status).toBe(403);
    expect((await post(`/sponsors/${L1}/close`, { version: V1 }, { cookie: "" })).status).toBe(401);
    expect((await call(e, `${APP}/api/donor-pages/funds`)).status).toBe(401);
    expect(seen).toEqual([]);
    expect(await logs()).toEqual([]);
  });

  it("passes on what Salesforce refuses: the role, a gift already made, a matched dog", async () => {
    answer = () => json({ error: "forbidden" }, 403);
    for (const p of ["/funds", "/sponsors", `/sponsors/${L1}/photo`]) {
      const r = await get(p);
      expect([p, r.status, await r.json()]).toEqual([p, 403, { error: "forbidden" }]);
    }
    for (const code of ["changed", "has_gifts", "dog_matched", "event_off", "not_ready"]) {
      answer = () => json({ error: code }, 409);
      const r = await post(`/sponsors/${L1}/open`, { version: V1 });
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
    answer = () => json({ error: "server_error" }, 500);
    expect((await post(`/sponsors/${L1}/open`, { version: V1 })).status).toBe(502);
    const l = await logs();
    expect(l.filter((x) => x.outcome === "ok")).toEqual([]);
    expect(l).toContainEqual({ action: "donorpages.listing", record_id: L1, outcome: "denied", detail: "open (dog_matched)" });
  });

  it("a photo is taken apart both ways, so nothing the camera hid reaches a donor", async () => {
    const r = await get(`/sponsors/${L1}/photo?v=3`);
    expect([r.status, r.headers.get("Content-Type"), r.headers.get("Cache-Control")]).toEqual([200, "image/jpeg", "no-store"]);
    expect(new TextDecoder().decode(await r.arrayBuffer())).not.toContain("hidden");
    let saved: Uint8Array | null = null;
    vi.mocked(globalThis.fetch).mockImplementation(async (_u, init) => {
      saved = init?.body ? new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer()) : null;
      return json({ photo: true });
    });
    expect((await putPhoto(testJpeg(480, 480, { exif: "GPS leak" }))).status).toBe(200);
    expect(new TextDecoder().decode(saved!)).not.toContain("GPS leak");
    expect((await putPhoto(new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(400);
    expect((await putPhoto(testJpeg(480, 480), "image/png")).status).toBe(400);
    expect((await post(`/sponsors/${L1}/photo/remove`, {})).status).toBe(200);
    expect((await logs()).map((x) => [x.record_id, x.outcome, x.detail])).toEqual([[L1, "ok", "photo"], [L1, "ok", "photo removed"]]);
  });
});

describe("what never reaches it", () => {
  it("no AI agent tool, and no way for a member's session in", async () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/donor.?page|sponsor|where the money/i);
    expect((await call(makeEnv(), `${APP}/api/donor-pages/funds`, { cookie: "wcf_member=abc" })).status).toBe(401);
  });
  it("the role says what it can publish, and is treated as a private one", () => {
    expect(roleInfo("WCF_Donor_Pages")).toMatchObject({ title: "Donor pages", sensitive: true });
  });
});

describe("sample figures (localhost only)", () => {
  const e = () => makeEnv({ DEV_MOCK: "1" });
  const signIn = async () => cookieFrom(await call(e(), `${LOCAL}/auth/login`));
  const go = async <T,>(cookie: string, path: string, body?: unknown) => {
    const r = await call(e(), `${LOCAL}/api/donor-pages${path}`, { cookie, ...(body === undefined ? {} : { method: "POST", write: true, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json<T>() };
  };

  it("a draft is published, taken down and changed, and nobody writes over someone else's change", async () => {
    const c = await signIn();
    const draft = (await go<StaffFunds>(c, "/funds")).body.reports.find((r) => r.status === "Draft")!;
    const { id, version } = draft;
    const up = await go<StaffReport>(c, `/funds/${id}/publish`, { version, approval: NOTE });
    expect(up.body).toMatchObject({ status: "Published", approval: NOTE, publishedBy: "Sample Staff" });
    const words = { period: "2026 so far", starts: draft.starts, ends: draft.ends, source: draft.source, link: draft.link, parts: draft.parts };
    expect(await go(c, "/funds", { id, version, ...words })).toEqual({ status: 409, body: { error: "changed" } });
    expect((await go<StaffReport>(c, `/funds/${id}/takedown`, { version })).body.status).toBe("Draft");
    expect((await go<StaffReport>(c, "/funds", { id, version, ...words })).body.period).toBe("2026 so far");
    // Donors have read it, so it stays on file.
    const now = (await go<StaffFunds>(c, "/funds")).body.reports.find((r) => r.id === id)!;
    expect(await go(c, `/funds/${id}/remove`, { version: now.version })).toEqual({ status: 409, body: { error: "was_published" } });
  });

  it("what a gift pays for can't change once someone gave, and a matched dog can't be opened again", async () => {
    const c = await signIn();
    const all = (await go<StaffSponsors>(c, "/sponsors")).body.listings;
    const input = (l: StaffListing): ListingInput => ({ kind: l.kind, title: l.title, story: l.story, purpose: l.purpose, fallback: l.fallback, goal: l.goal, other: l.other, ends: l.ends, news: l.news, dog: l.dogId, event: l.eventId });
    const juniper = all.find((l) => l.title === "Juniper")!, ridge = all.find((l) => l.title === "Ridge")!, kit = all.find((l) => l.status === "Draft")!;
    expect([juniper.locked, ridge.stopped]).toEqual([true, "dog_matched"]);
    expect(await go(c, "/sponsors", { id: juniper.id, version: juniper.version, ...input(juniper), purpose: "Something else" })).toEqual({ status: 409, body: { error: "has_gifts" } });
    expect((await go<StaffListing>(c, "/sponsors", { id: juniper.id, version: juniper.version, ...input(juniper), news: "New today." })).body.news).toBe("New today.");
    const shut = (await go<StaffListing>(c, `/sponsors/${ridge.id}/close`, { version: ridge.version })).body;
    expect(await go(c, `/sponsors/${ridge.id}/open`, { version: shut.version })).toEqual({ status: 409, body: { error: "dog_matched" } });
    expect(await go(c, `/sponsors/${kit.id}/open`, { version: kit.version })).toEqual({ status: 409, body: { error: "not_ready" } });
  });
});
