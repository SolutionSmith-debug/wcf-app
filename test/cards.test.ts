// Card statements (Finances; worker/cards.ts). Salesforce (WCF_AppCards) decides who gets them; these tests check what the Worker
// refuses, passes on and logs, how a statement is read, and how it is set against QuickBooks. Every card and figure is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readStatement, type Cell } from "../src/lib/card-read";
import { booksBalance, cardsOf, costByMonth, leftOf, offBy, toCompare, type CardBooks, type CardList, type Statement } from "../src/lib/cards";
import { cleanStatement, shapeStatement } from "../worker/cards";
import { shapeCards } from "../worker/quickbooks";
import { cleanTodo } from "../worker/todo";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TCARDAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/cards`;
const ID = "a3CWK000001CARDCAA", KEY = "press-0000000000000001", SEEN = "2026-12-28T14:00:00.123Z", TODAY = "2026-12-29";

const row = (over: Record<string, unknown> = {}) => ({
  id: ID, card: "Sample Card", end: "1234", closing: "2026-12-10", previous: 500, credits: 300, charges: 120.5, fees: 0, interest: 4.25, balance: 324.75, minimum: 40, due: "2027-01-04",
  paidOn: null, paid: null, last: false, remind: "pay", changedOn: SEEN, changedBy: "Sam Staff", number: "leak-me", ...over,
});
const s = (over: Record<string, unknown> = {}) => shapeStatement(row(over)) as Statement;
const SAVE = { id: null, card: "Sample Card", end: "1234", closing: "2026-12-10", previous: 500, credits: 300, charges: 120.5, fees: 0, interest: 4.25, balance: 324.75, minimum: 40, due: "2027-01-04", last: false, seen: null };

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    asked.push({ method: init?.method ?? "GET", path: url.slice(SF.length + 1), body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    return json({ id: ID, statements: [row(), row({ end: "378200000001234" }), row({ balance: "324.75" }), { id: "odd" }] });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/finance/cards${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'card.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading the list", () => {
  it("passes on the fields it knows, and drops a row it can't read", async () => {
    const text = await (await call(live, `${BASE}/api/finance/cards`, { cookie: await signIn() })).text(), d = JSON.parse(text) as CardList;
    expect(asked).toEqual([{ method: "GET", path: "list", body: null }]);
    expect(d.statements).toHaveLength(1);
    expect(d.statements[0]).toMatchObject({ id: ID, end: "1234", balance: 324.75, due: "2027-01-04", remind: "pay" });
    expect(text).not.toContain("leak-me");
  });
  it("needs a staff sign-in and the Spending role, which Salesforce decides", async () => {
    for (const p of ["", "/books"]) expect((await call(live, `${BASE}/api/finance/cards${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    for (const p of ["", "/books"]) expect((await call(live, `${BASE}/api/finance/cards${p}`, { cookie })).status, p).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "card.add", outcome: "denied" });
  });
  it("takes nothing in the address", async () => {
    const cookie = await signIn();
    for (const p of ["?all=1", "/books?day=2026-12-10"]) expect((await call(live, `${BASE}/api/finance/cards${p}`, { cookie })).status, p).toBe(400);
    expect(asked).toEqual([]);
  });
  it("says so when QuickBooks isn't connected", async () => {
    expect(await (await call(live, `${BASE}/api/finance/cards/books`, { cookie: await signIn() })).json()).toEqual({ state: "off" });
  });
});

describe("saving", () => {
  it("adds, changes, records a payment and takes one off, and logs the step and record only", async () => {
    expect((await send("", SAVE)).status).toBe(200);
    expect(asked[0]).toEqual({ method: "POST", path: "save", body: { ...SAVE, key: KEY } });
    expect((await send("", { ...SAVE, id: ID, seen: SEEN })).status).toBe(200);
    expect((await send(`/${ID}/paid`, { on: "2026-12-20", amount: 324.75, seen: SEEN })).status).toBe(200);
    expect(asked[2]).toEqual({ method: "POST", path: "paid", body: { id: ID, on: "2026-12-20", amount: 324.75, seen: SEEN } });
    expect((await send(`/${ID}/paid`, { on: null, amount: null, seen: SEEN })).status).toBe(200);
    expect((await send(`/${ID}/remove`, { seen: SEEN })).status).toBe(200);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual(["add", "change", "paid", "unpaid", "remove"].map((a) => [`card.${a}`, ID, "ok", null]));
    for (const word of ["324.75", "Sample Card", "1234", "2026-12-20"]) expect(JSON.stringify(rows.map(({ created_at: _at, ...r }) => r))).not.toContain(word);
  });
  it("refuses what doesn't fit, before Salesforce is asked", async () => {
    const bad: [Record<string, unknown> | null, string][] = [
      [{ extra: 1 }, "bad_request"], [{ card: " " }, "bad_request"], [{ card: "Card 3782 000000 01234" }, "bad_request"], [{ end: "378200000001234" }, "bad_request"], [{ end: 1234 }, "bad_request"], [{ last: "no" }, "bad_request"],
      [{ id: ID }, "bad_request"], [{ seen: SEEN }, "bad_request"], [{ closing: "2026-02-30" }, "bad_date"], [{ closing: "2030-01-01" }, "bad_date"], [{ balance: null }, "bad_amount"], [{ balance: "324.75" }, "bad_amount"],
      [{ fees: -1 }, "bad_amount"], [{ interest: 1.005 }, "bad_amount"], [{ charges: 1e9 }, "bad_amount"], [{ due: "2026-12-01" }, "bad_due"], [{ due: "2027-06-01" }, "bad_due"], [{ due: null }, "no_due"],
    ];
    for (const [b, code] of bad) expect(cleanStatement({ ...SAVE, ...b }, TODAY), JSON.stringify(b)).toEqual({ error: code });
    expect(cleanStatement(null, TODAY)).toEqual({ error: "bad_request" });
    expect(cleanStatement({ ...SAVE, balance: -12.5, due: null, fees: null }, TODAY)).toHaveProperty("ok");
    expect((await send("", { ...SAVE, extra: 1 })).status).toBe(400);
    expect((await send("", SAVE, { key: null })).status).toBe(400);
    expect((await send("", SAVE, { write: false })).status).toBe(403);
    for (const b of [{ on: "2026-12-20", amount: null, seen: SEEN }, { on: "2030-01-01", amount: 5, seen: SEEN }, { on: "2026-12-20", amount: 0, seen: SEEN }, { on: "2026-12-20", amount: 5 }, { on: "2026-12-20", amount: 5, seen: SEEN, id: ID }])
      expect((await send(`/${ID}/paid`, b)).status, JSON.stringify(b)).toBe(400);
    expect((await send(`/${ID}/remove`, {})).status).toBe(400);
    expect((await send("/nope/remove", { seen: SEEN })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("passes on why Salesforce refused", async () => {
    for (const [why, code] of [["exists", "card_exists"], ["changed", "card_changed"], ["bad_due", "bad_due"]]) {
      refuse = [409, why];
      expect(await send("", SAVE)).toEqual({ status: 409, body: { error: code } });
    }
  });
});

describe("the sums", () => {
  it("checks the figures against the new balance", () => {
    expect(offBy(s())).toBe(0);
    expect(offBy(s({ fees: 10 }))).toBe(10);
    expect(offBy(s({ fees: null }))).toBeNull();
    expect([leftOf(s()), leftOf(s({ paid: 300, paidOn: "2026-12-20" })), leftOf(s({ paid: 400, paidOn: "2026-12-20" }))]).toEqual([324.75, 24.75, 0]);
  });
  it("goes by each card's newest statement, and adds up interest and fees by month", () => {
    const all = [s(), s({ id: "a3CWK000001CARECAA", closing: "2026-11-10", card: "Old name", fees: 95 }), s({ id: "a3CWK000001CARFCAA", end: "9876", card: "Another", closing: "2026-11-02", interest: null, fees: 5 })];
    expect(cardsOf(all).map((c) => [c.name, c.end, c.newest.closing])).toEqual([["Another", "9876", "2026-11-02"], ["Sample Card", "1234", "2026-12-10"]]);
    expect(costByMonth(all, ["2026-11", "2026-12"])).toEqual([{ month: "2026-11", interest: 4.25, fees: 100 }, { month: "2026-12", interest: 4.25, fees: 0 }]);
    expect(toCompare(Array.from({ length: 9 }, (_, i) => s({ id: `a3CWK00000${i}CARDCAA`, closing: `2026-0${9 - i}-10` })))).toHaveLength(3);
  });
  it("reminds on Everything waiting with the card only", () => {
    const d = cleanTodo({ areas: { cards: [{ id: ID, card: "Sample Card", end: "1234", why: "pay", due: "2027-01-04", since: null, balance: 324.75 }, { id: "a3CWK000001CARECAA", card: "Another", end: "9876", why: "add", due: null, since: "2026-12-05" }, { id: ID, end: "12" }] } });
    expect(d.items.map((x) => [x.title, x.due, x.since, x.href])).toEqual([["Sample Card, ending 1234", "2027-01-04", null, "/finance/cards"], ["Another, ending 9876", null, "2026-12-05", "/finance/cards"]]);
    expect(JSON.stringify(d.items)).not.toContain("324");
  });
});

// ── reading a statement ──────────────────────────────────────────────────────

/** Text laid out by hand: [x, y, words] on a page. */
const page = (n: number, bits: [number, number, string][]): Cell[] => bits.map(([x, y, w]) => ({ page: n, x, y, s: w, end: x + w.length * 5 }));
const TOP: [number, number, string][] = [[40, 760, "Sample Business Card"], [400, 760, "Closing Date 12/10/26"], [400, 748, "Next Closing Date 01/10/27"], [40, 748, "Account Ending 4-21234"]];
const side = (y: number, rows: [string, string][]): [number, number, string][] => rows.flatMap(([a, b], i): [number, number, string][] => [[320, y - i * 14, a], [500, y - i * 14, b]]);

describe("reading a statement's words", () => {
  const whole = { previous: 500, credits: 300, charges: 120.5, fees: 0, interest: 4.25, balance: 324.75, minimum: 40, end: "1234", closing: "2026-12-10", due: "2027-01-04" };
  const SUMMARY: [string, string][] = [["Previous Balance", "$500.00"], ["Payments/Credits", "-$300.00"], ["New Charges", "+$120.50"], ["Fees", "+$0.00"], ["Interest Charged", "+$4.25"]];

  it("takes figures to the right of their names, and under them", () => {
    const cells = page(1, [...TOP, [40, 700, "New Balance"], [160, 700, "$324.75"], [40, 680, "Minimum Payment Due"], [160, 680, "$40.00"], [40, 640, "Payment Due Date"], [44, 626, "01/04/27"], ...side(700, SUMMARY)]);
    expect(readStatement(cells, TODAY)).toEqual(whole);
  });
  it("takes them on the same line, and in pieces", () => {
    const cells = page(1, [...TOP, [40, 700, "New"], [58, 700, "Balance"], [96, 700, "$324.75"], [40, 680, "Minimum Payment Due: $40.00"], [40, 640, "Payment Due Date 01/04/2027"], ...side(700, SUMMARY)]);
    expect(readStatement(cells, TODAY)).toEqual(whole);
  });
  it("tells the whole account from its parts by which figures add up to the balance", () => {
    const part = (y: number, r: string[]) => side(y, [["Previous Balance", r[0]], ["Payments/Credits", r[1]], ["New Charges", r[2]], ["Fees", r[3]], ["Interest Charged", r[4]], ["New Balance", r[5]]]);
    const cells = page(1, [...TOP, [40, 700, "New Balance $324.75"], [40, 680, "Minimum Payment Due $40.00"], [40, 660, "Payment Due Date 01/04/27"],
      ...part(700, ["$200.00", "-$200.00", "+$100.50", "+$0.00", "+$0.00", "$100.50"]), ...part(560, ["$300.00", "-$100.00", "+$20.00", "+$0.00", "+$4.25", "$224.25"]), ...part(420, ["$500.00", "-$300.00", "+$120.50", "+$0.00", "+$4.25", "$324.75"])]);
    expect(readStatement(cells, TODAY)).toEqual(whole);
  });
  it("follows one column when the parts and the total stand side by side", () => {
    const cols: [string, string[]][] = [["Previous Balance", ["$200.00", "$300.00", "$500.00"]], ["Payments/Credits", ["-$200.00", "-$100.00", "-$300.00"]], ["New Charges", ["+$100.50", "+$20.00", "+$120.50"]], ["Fees", ["$0.00", "$0.00", "$0.00"]],
      ["Interest Charged", ["$0.00", "+$4.25", "+$4.25"]]];
    const cells = page(1, [...TOP, [40, 700, "New Balance $324.75"], [40, 680, "Minimum Payment Due $40.00"], [40, 660, "Payment Due Date 01/04/27"],
      ...cols.flatMap(([name, v], i): [number, number, string][] => [[40, 600 - i * 14, name], ...v.map((x, k): [number, number, string] => [300 + k * 100 - x.length * 5, 600 - i * 14, x])])]);
    expect(readStatement(cells, TODAY)).toEqual(whole);
  });
  it("leaves blank what isn't clear, and never guesses", () => {
    // Two sets add up, and neither stands closer together: 120.50 with no fee, and 81.50 with one of 39.00.
    const two = page(1, [...TOP, [40, 700, "New Balance $324.75"], ...side(700, SUMMARY.slice(0, 2)), ...side(672, [["New Charges", "$120.50"], ["New Charges", "$81.50"], ["Fees", "$0.00"], ["Fees", "$39.00"], ["Interest Charged", "$4.25"]])]);
    expect(readStatement(two, TODAY)).toMatchObject({ charges: null, fees: null, balance: 324.75, due: null, minimum: null });
    const wrong = page(1, [...TOP, [40, 700, "New Balance $324.75"], ...side(700, [...SUMMARY.slice(0, 4), ["Interest Charged", "$42.50"]])]);
    expect(readStatement(wrong, TODAY)).toMatchObject({ previous: null, credits: null, charges: null, fees: null, interest: null, balance: 324.75 });
    const some = page(1, [...TOP, [40, 700, "New Balance $324.75"], ...side(700, SUMMARY.slice(0, 3))]);
    expect(readStatement(some, TODAY)).toMatchObject({ previous: 500, credits: 300, charges: 120.5, fees: null, interest: null });
    const later = page(1, [[400, 760, "Closing Date 12/10/27"], [40, 700, "Payment Due Date 01/04/28"], [40, 660, "Account Ending 12"]]);
    expect(readStatement(later, TODAY)).toMatchObject({ closing: null, due: null, end: null, balance: null });
    expect(Object.values(readStatement(page(1, [[40, 700, "A letter about something else"], [40, 680, "It cost $20.00"]]), TODAY)).every((x) => x === null)).toBe(true);
  });
  it("doesn't take the figure of the name in between", () => {
    const cells = page(1, [...TOP, [40, 700, "Fees"], [40, 686, "Interest Charged"], [40, 672, "$4.25"]]);
    expect(readStatement(cells, TODAY)).toMatchObject({ fees: null, interest: 4.25 });
  });
  it("reads a balance the card company owes", () => {
    for (const w of ["-$12.00", "$12.00 CR", "- $ 12.00", "$12.00-"]) expect(readStatement(page(1, [[40, 700, "New Balance"], [160, 700, w]]), TODAY).balance, w).toBe(-12);
  });
});

// ── QuickBooks ───────────────────────────────────────────────────────────────

const line = (...v: string[]) => ({ ColData: v.map((value) => ({ value })) });
const SHEET = { Rows: { Row: [
  { Header: line("ASSETS", ""), Rows: { Row: [{ ...line("Sample Bank (1234)", "9000.00"), type: "Data" }] }, Summary: line("TOTAL ASSETS", "9000.00"), group: "TotalAssets" },
  { Header: line("LIABILITIES AND EQUITY", ""), Rows: { Row: [{ Header: line("Liabilities", ""), Rows: { Row: [{ Header: line("Current Liabilities", ""), Rows: { Row: [
    { Header: line("Credit Cards", ""), Rows: { Row: [{ ...line("Sample Card (1234)", "1,324.75"), type: "Data" }, { ...line("Other Card 51111", "-20.00"), type: "Data" }] }, Summary: line("Total Credit Cards", "1304.75"), group: "CreditCards" },
  ] } }] } }] }, group: "TotalLiabilitiesAndEquity" },
] } };

describe("set against QuickBooks", () => {
  it("finds the credit card accounts and nothing else", () => {
    expect(shapeCards(SHEET)).toEqual([{ name: "Sample Card (1234)", balance: 1324.75 }, { name: "Other Card 51111", balance: -20 }]);
    for (const x of [null, [], "no", { Rows: { Row: "no" } }]) expect(shapeCards(x)).toEqual([]);
  });
  it("matches a card by its last four digits, and never guesses between two", () => {
    const found = shapeCards(SHEET);
    expect([booksBalance(found, "1234"), booksBalance(found, "1111"), booksBalance(found, "5111"), booksBalance(found, "9999")]).toEqual([1324.75, -20, null, null]);
    expect(booksBalance([...found, { name: "Old card 1234", balance: 1 }], "1234")).toBeNull();
  });
});

describe("the sample data", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  it("ends the reminder once a payment is recorded, and adds a statement once", async () => {
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const list = async () => (await (await call(e, `${LOCAL}/api/finance/cards`, { cookie })).json<CardList>()).statements;
    const waiting = async () => (await (await call(e, `${LOCAL}/api/todo`, { cookie })).json<{ items: { area: string; title: string }[] }>()).items.filter((x) => x.area === "cards").map((x) => x.title);
    const post = (path: string, body: unknown, key: string) => call(e, `${LOCAL}/api/finance/cards${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) });
    const all = await list(), pay = all.find((x) => x.remind === "pay")!;
    expect(all.every((x) => offBy(x) === 0)).toBe(true);
    expect(all.map((x) => x.remind).filter(Boolean).sort()).toEqual(["add", "pay"]);
    expect(await waiting()).toHaveLength(2);
    expect((await post(`/${pay.id}/paid`, { on: pay.closing, amount: pay.balance, seen: pay.changedOn }, "press-0000000000000011")).status).toBe(200);
    expect(await waiting()).toHaveLength(1);
    expect((await post(`/${pay.id}/remove`, { seen: pay.changedOn }, "press-0000000000000012")).status).toBe(409);
    const first = { ...SAVE, end: "5555", closing: pay.closing, due: pay.due };
    for (let i = 0; i < 2; i++) expect((await (await post("", first, "press-0000000000000013")).json<CardList>()).statements.filter((x) => x.end === "5555")).toHaveLength(1);
    expect((await post("", first, "press-0000000000000014")).status).toBe(409);
    const books = await (await call(e, `${LOCAL}/api/finance/cards/books`, { cookie })).json<CardBooks>();
    expect(books.state === "ok" && books.days.length).toBe(7);
  });
});
