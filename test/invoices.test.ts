// Instructor invoices (Finances; worker/invoices.ts). Salesforce (WCF_AppInvoices) decides who gets them and what agrees; these tests
// check what the Worker refuses, passes on and logs, the words for what was found, and the sample desk. Every name, rate and amount is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flagsOf, hasLongNumber, invoiceHref, isStop, lineText, standing, wholeText, type Invoice, type InvoiceDesk, type InvoiceLine } from "../src/lib/invoices";
import { cleanInvoice, cleanRate, shapeDesk } from "../worker/invoices";
import { cleanTodo } from "../worker/todo";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TINVDAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/invoices`, KEY = "press-0000000000000001";
const ID = "a4CWK000001INVACA4", RATE = "a4DWK000001RATACA4", COHORT = "a0YWK000001COHACA4", SEEN = "2026-12-28T15:20:00.000Z", TODAY = "2026-12-29";
const LINE = { week: 1, again: 0, day: "2026-12-14", units: 1, rate: 41.5, amount: 41.5 };
const SAVE = { id: null, vendor: "Sam Sample", number: "S-1", issued: "2026-12-20", cohort: COHORT, total: 41.5, adjustment: 0, adjustWhy: null, lines: [LINE], why: null, seen: null };
const RAW_LINE = { ...LINE, sessionId: "2026-Q4-C01-W01", heldOn: "2026-12-14", stage: "done", taught: "Sam Sample", approved: 41.5, also: null, flags: [] };
const RAW = {
  id: ID, vendor: "Sam Sample", number: "S-1", issued: "2026-12-20", cohortId: COHORT, cohort: "Cohort 9", total: 41.5, adjustment: 0, adjustWhy: null, outcome: null, checkedOn: null, checkedBy: null, checkedNote: null, paidOn: null,
  flags: [], lines: [RAW_LINE], history: [{ on: "2026-12-28T15:20:00Z", by: "Seth", step: "added", name: null, note: null, changes: [] }], mine: false, changedOn: SEEN,
};
const DESK = {
  invoices: [RAW], rates: [{ id: RATE, vendor: "Sam Sample", rate: 41.5, starts: "2026-01-01", ends: null, source: "A made-up agreement", addedBy: "Pat", addedOn: SEEN, changedOn: SEEN }],
  classes: [{ id: COHORT, name: "Cohort 9", nights: [{ week: 1, again: 0, date: "2026-12-14", stage: "done", sessionId: "2026-Q4-C01-W01", happened: "held", heldOn: "2026-12-14", taught: "Sam Sample" }] }],
};
const inv = (more: Partial<Invoice> = {}): Invoice => ({ ...shapeDesk(DESK).invoices[0], ...more });
const ln = (more: Partial<InvoiceLine> = {}): InvoiceLine => ({ ...inv().lines[0], ...more });

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, answer: Record<string, unknown>;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null; answer = { id: ID, ...DESK };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    asked.push({ method: init?.method ?? "GET", path: url.slice(SF.length + 1), body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    return refuse ? json({ error: refuse[1] }, refuse[0]) : json(answer);
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/finance/invoices${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'invoice.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("who may see them", () => {
  it("answers a holder with the parts the page shows, and nothing else Salesforce sent", async () => {
    answer = { ...DESK, bank: "leak-me", invoices: [{ ...RAW, bank: "leak-me", lines: [{ ...RAW_LINE, went: "leak-me" }] }], classes: [{ ...DESK.classes[0], nights: [{ ...DESK.classes[0].nights[0], present: 7, covered: "leak-me" }] }] };
    const r = await call(live, `${BASE}/api/finance/invoices`, { cookie: await signIn() }), text = await r.text();
    expect(r.status).toBe(200);
    expect(text).not.toContain("leak-me");
    expect((JSON.parse(text) as InvoiceDesk).invoices[0].lines[0]).toEqual(RAW_LINE);
    expect(Object.keys((JSON.parse(text) as InvoiceDesk).classes[0].nights[0]).sort()).toEqual(["again", "date", "happened", "heldOn", "sessionId", "stage", "taught", "week"]);
  });
  it("needs a staff sign-in and the Spending role, which Salesforce decides", async () => {
    expect((await call(live, `${BASE}/api/finance/invoices`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    expect((await call(live, `${BASE}/api/finance/invoices`, { cookie })).status).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "invoice.add", outcome: "denied" });
  });
  it("takes nothing in the address", async () => {
    expect((await call(live, `${BASE}/api/finance/invoices?vendor=Sam`, { cookie: await signIn() })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("never shows an invoice with a part missing: it would look like nothing is wrong", async () => {
    const cookie = await signIn();
    for (const bad of [{ ...RAW, lines: [{ ...RAW_LINE, amount: "41.50" }] }, { ...RAW, lines: [{ ...RAW_LINE, flags: ["something new"] }] }, { ...RAW, flags: ["something new"] }, { ...RAW, total: null }]) {
      answer = { ...DESK, invoices: [bad] };
      expect((await call(live, `${BASE}/api/finance/invoices`, { cookie })).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(500);
    }
  });
});

describe("saving", () => {
  it("adds, changes, checks and records a payment, and logs the step and record only", async () => {
    expect((await send("", SAVE)).status).toBe(200);
    expect(asked[0]).toEqual({ method: "POST", path: "save", body: { ...SAVE, key: KEY } });
    const steps: [string, Record<string, unknown>][] = [
      ["", { ...SAVE, id: ID, seen: SEEN, why: "Read it wrong" }], [`/${ID}/check`, { seen: SEEN, outcome: "hold", name: "Pat Checker", note: "Waiting for week 2" }], [`/${ID}/check`, { seen: SEEN, outcome: "agrees", name: "Pat Checker", note: null }],
      [`/${ID}/paid`, { seen: SEEN, day: "2026-12-22" }], [`/${ID}/paid`, { seen: SEEN, day: null }], [`/${ID}/reopen`, { seen: SEEN, name: "Pat Checker", note: "The wrong class" }], [`/${ID}/remove`, { seen: SEEN }],
    ];
    for (const [path, b] of steps) expect((await send(path, b)).status, path).toBe(200);
    expect(asked[3]).toEqual({ method: "POST", path: "check", body: { id: ID, seen: SEEN, outcome: "agrees", name: "Pat Checker", note: null } });
    expect(asked[4]).toEqual({ method: "POST", path: "paid", body: { id: ID, seen: SEEN, day: "2026-12-22" } });
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual(["add", "change", "hold", "agrees", "paid", "unpaid", "reopen", "remove"].map((a) => [`invoice.${a}`, ID, "ok", null]));
    for (const word of ["41.5", "Sam Sample", "Pat Checker", "week 2", "S-1", "2026-12-22"]) expect(JSON.stringify(rows.map(({ created_at: _at, ...r }) => r))).not.toContain(word);
  });
  it("records a rate, ends one and takes one off", async () => {
    const rate = { vendor: "Sam Sample", rate: 41.5, starts: "2026-01-01", ends: null, source: "A made-up agreement" };
    expect((await send("/rates", rate)).status).toBe(200);
    expect((await send(`/rates/${RATE}/end`, { seen: SEEN, ends: "2026-12-31" })).status).toBe(200);
    expect((await send(`/rates/${RATE}/remove`, { seen: SEEN })).status).toBe(200);
    expect(asked.map((a) => [a.path, a.body])).toEqual([["rate", { ...rate, key: KEY }], ["rate-end", { id: RATE, seen: SEEN, ends: "2026-12-31" }], ["rate-remove", { id: RATE, seen: SEEN }]]);
  });
  it("refuses what doesn't fit, before Salesforce is asked", async () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ approved: true }, "bad_request"], [{ vendor: " " }, "no_name"], [{ vendor: "Sam 123-45-6789" }, "long_number"], [{ number: "" }, "bad_request"], [{ cohort: "everyone" }, "bad_request"], [{ issued: "2026-02-30" }, "bad_date"], [{ issued: "2026-12-30" }, "bad_date"],
      [{ total: "41.50" }, "bad_amount"], [{ total: -1 }, "bad_amount"], [{ total: 41.505 }, "bad_amount"], [{ adjustment: -5 }, "adjust_why"], [{ adjustWhy: "Parking" }, "adjust_why"], [{ adjustment: -5, adjustWhy: "Pay to 0123 4567 8901" }, "long_number"],
      [{ lines: [] }, "bad_request"], [{ lines: Array.from({ length: 21 }, () => LINE) }, "bad_request"], [{ lines: [{ ...LINE, week: 8 }] }, "bad_request"], [{ lines: [{ ...LINE, paid: true }] }, "bad_request"], [{ lines: [{ ...LINE, day: "2027-01-04" }] }, "bad_date"],
      [{ lines: [{ ...LINE, units: 0 }] }, "bad_amount"], [{ id: ID }, "bad_request"], [{ seen: SEEN }, "bad_request"], [{ why: "Because" }, "bad_request"], [{ id: ID, seen: SEEN }, "say_why"],
    ];
    for (const [b, code] of bad) expect(cleanInvoice({ ...SAVE, ...b }, TODAY), JSON.stringify(b)).toEqual({ error: code });
    expect(cleanInvoice(null, TODAY)).toEqual({ error: "bad_request" });
    expect(cleanInvoice({ ...SAVE, adjustment: -5, adjustWhy: "Half an hour less", total: 36.5 }, TODAY)).toHaveProperty("ok");
    for (const [b, code] of [[{ rate: 0 }, "bad_amount"], [{ source: " " }, "bad_request"], [{ ends: "2025-12-31" }, "bad_date"], [{ vendor: null }, "no_name"], [{ key: "x" }, "bad_request"]] as const)
      expect(cleanRate({ vendor: "Sam Sample", rate: 41.5, starts: "2026-01-01", ends: null, source: "A made-up agreement", ...b }), JSON.stringify(b)).toEqual({ error: code });
    expect((await send("", SAVE, { key: null })).status).toBe(400);
    expect((await send("", SAVE, { write: false })).status).toBe(403);
    const check = { seen: SEEN, outcome: "agrees", name: "Pat Checker", note: null };
    for (const [path, b] of [[`/${ID}/check`, { ...check, outcome: "approved" }], [`/${ID}/check`, { ...check, name: "P" }], [`/${ID}/check`, { ...check, note: "Card 4111 1111 1111 1111" }], [`/${ID}/check`, { ...check, id: ID }], ["/nope/check", check],
      [`/${ID}/paid`, { seen: SEEN, day: "2030-01-01" }], [`/${ID}/paid`, { day: "2026-12-22" }], [`/${ID}/remove`, {}], [`/rates/${RATE}/end`, { seen: SEEN, ends: "soon" }]] as [string, Record<string, unknown>][])
      expect((await send(path, b)).status, `${path} ${JSON.stringify(b)}`).toBe(400);
    expect((await send(`/${ID}/approve`, { seen: SEEN })).status).toBe(404);
    expect(asked).toEqual([]);
  });
  it("passes on why Salesforce refused", async () => {
    for (const why of ["not_right", "yours", "exists", "changed", "note_needed"]) {
      refuse = [409, why];
      expect(await send(`/${ID}/check`, { seen: SEEN, outcome: "agrees", name: "Pat Checker", note: null })).toEqual({ status: 409, body: { error: why } });
    }
    expect((await log()).every((r) => r.outcome === "denied")).toBe(true);
  });
});

describe("people under a shared login", () => {
  it("fills in the name of whoever gave their PIN, and puts it in the history where Salesforce has only the login", async () => {
    const cookie = await signIn(), person = "prfAAAAAAAAAAAAAAA", at = Date.parse("2026-12-28T15:20:00Z") / 1000, get = async () => (await call(live, `${BASE}/api/finance/invoices`, { cookie })).json<InvoiceDesk>();
    expect((await get()).signer).toBeNull();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO staff_profiles (id, login_id, login_name, first_name, last_name, name, sign_in, sign_in_key, created_at) VALUES (?, ?, 'Pat Staff', 'Alex', 'Jones', 'Alex Jones', 'Jones', 'jones', 0)").bind(person, USER),
      env.DB.prepare("UPDATE sessions SET profile_id = ?, profile_name = 'Alex Jones' WHERE sf_user_id = ?").bind(person, USER),
      env.DB.prepare("INSERT INTO audit_log (at, sf_user_id, actor_name, action, record_id, outcome) VALUES (?, ?, 'Alex Jones', 'invoice.add', ?, 'ok')").bind(at + 1, USER, ID),
    ]);
    answer = { ...DESK, invoices: [{ ...RAW, history: [{ ...RAW.history[0], by: "Pat Staff" }] }] };
    const d = await get();
    expect([d.signer, d.invoices[0].history[0].by]).toEqual(["Alex Jones", "Alex Jones"]);
    await env.DB.prepare("DELETE FROM staff_profiles").run();
  });
});

describe("where an invoice stands", () => {
  it("goes from to check to paid, and back when a class record is corrected", () => {
    const bad = [ln({ flags: ["open"] })];
    expect([inv(), inv({ outcome: "hold" }), inv({ outcome: "returned" }), inv({ outcome: "agrees" }), inv({ outcome: "agrees", lines: bad }), inv({ outcome: "agrees", paidOn: "2026-12-22", lines: bad }), inv({ outcome: "agrees", lines: [ln({ flags: ["short"] })] })].map(standing))
      .toEqual(["check", "hold", "returned", "pay", "again", "paid", "pay"]);
  });
  it("says what is wrong in words", () => {
    expect(lineText(ln({ heldOn: "2026-12-15" }), "date", "S-1")).toBe("The class record says it was held on Dec 15, 2026.");
    expect([lineText(ln({ also: "S-1" }), "twice", "S-1"), lineText(ln({ also: "S-0" }), "twice", "S-1")]).toEqual(["This invoice already bills for this class.", "Invoice S-0 already bills for this class."]);
    expect([lineText(ln({ approved: 40 }), "rate", "S-1"), lineText(ln({ units: 3, amount: 41.5 }), "sum", "S-1")]).toEqual(["The approved rate is $40.", "Units times the rate is $124.50."]);
    expect(wholeText(inv({ adjustment: -1.5, adjustWhy: "Started late" }), "adjusted")).toBe("$1.50 was taken off: Started late.");
    expect(wholeText(inv({ total: 50 }), "total")).toBe("The lines add up to $41.50, and the invoice says $50.");
  });
  it("takes a long number for what it is", () => {
    expect(["123-45-6789", "0123 4567 8901", "Routing 021000021"].map(hasLongNumber)).toEqual([true, true, true]);
    expect(["Agreement of Jan 5, 2027", "2027-01-05, page 3", "INV 20270105"].map(hasLongNumber)).toEqual([false, false, false]);
  });
  it("waits on Everything waiting by its number, never an amount or who it is from", () => {
    const row = { id: ID, number: "S-1", cohort: "Cohort 9", since: "2026-12-20", total: 41.5, vendor: "Sam Sample" };
    const { items } = cleanTodo({ areas: { invoices: [{ ...row, why: "check" }, { ...row, why: "again" }, { ...row, why: "approve" }] } });
    expect(items.map((x) => [x.title, x.detail, x.href])).toEqual([["Invoice S-1", "Cohort 9: hold it against the class records", invoiceHref(ID)], ["Invoice S-1", "Cohort 9: something on it no longer agrees", invoiceHref(ID)]]);
    expect(JSON.stringify(items)).not.toMatch(/41\.5|Sam/);
  });
});

describe("the sample desk", () => {
  it("finds what Salesforce would, and lets an invoice agree only once nothing is to fix", async () => {
    const mock = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(mock, `${LOCAL}/auth/login?return=/`));
    const get = async () => (await call(mock, `${LOCAL}/api/finance/invoices`, { cookie })).json<InvoiceDesk>();
    const post = async (path: string, b: unknown) => { const r = await call(mock, `${LOCAL}/api/finance/invoices${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": crypto.randomUUID() }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json<InvoiceDesk & { error?: string }>() }; };
    const d = await get(), by = (x: InvoiceDesk, n: string) => x.invoices.find((i) => i.number === n)!;
    expect(Object.fromEntries(d.invoices.map((i) => [i.number, [standing(i), i.lines.map((l) => l.flags.join("+") || "ok")]]))).toEqual({
      "SF-1007": ["paid", ["ok", "ok", "ok"]], "G-12": ["returned", ["no_rate"]], "SF-1008": ["hold", ["cancelled", "ok", "open", "open+date"]], "SF-1009": ["pay", ["ok"]], "SF-1010": ["check", ["ok"]],
    });
    const held = by(d, "SF-1008"), ready = by(d, "SF-1010"), say = (i: Invoice, outcome: string, note: string | null) => post(`/${i.id}/check`, { seen: i.changedOn, outcome, name: "Pat Checker", note });
    expect((await say(held, "agrees", "It is fine")).body.error).toBe("not_right");
    expect((await say(ready, "agrees", null)).status).toBe(200);
    const again = await post("", { ...SAVE, vendor: "Sample Facilitator", number: "SF-1011", cohort: ready.cohortId, lines: [{ ...ready.lines[0] }].map(({ week, again: a, day, units, rate, amount }) => ({ week, again: a, day, units, rate, amount })), issued: ready.issued, total: 40 });
    expect(by(again.body, "SF-1011").lines[0]).toMatchObject({ flags: ["twice"], also: "SF-1010" });
    expect(flagsOf(by(again.body, "SF-1011")).every(isStop)).toBe(true);
  });
});
