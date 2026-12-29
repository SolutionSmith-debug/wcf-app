// Finances, "Spending" (QuickBooks): only the Spending role, a connection only the browser that asked can finish, keys kept
// encrypted and swapped one request at a time, nothing but GET sent to QuickBooks from here, and totals only on the way out.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { forgetBooks, shapeReport } from "../worker/quickbooks";
import { accounts, againstLastYear, bookMonths, finishedThrough, inMonth, isUnsorted, notCompared, restByMonth, type Books, type BooksAnswer } from "../src/lib/books";
import { sum } from "../src/lib/finance";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const QB = "https://quickbooks.api.intuit.com";
const COMPANY = "9130000000000001";

const line = (...v: string[]) => ({ ColData: v.map((value) => ({ value })) });
const col = (title: string, start?: string) => ({ ColTitle: title, ColType: "Money", MetaData: start ? [{ Name: "StartDate", Value: start }, { Name: "EndDate", Value: start }] : [] });
/** A made-up report, laid out the way QuickBooks lays one out. */
const report = (net = ["5.00", "-60.00", "-55.00"]) => ({
  Header: { ReportName: "ProfitAndLoss", ReportBasis: "Cash", Currency: "USD" },
  Columns: { Column: [col(""), col("Nov 2026", "2026-11-01"), col("Dec 1 - Dec 23 2026"), col("Total")] },
  Rows: { Row: [
    { Header: line("Income", "", "", ""), Rows: { Row: [{ ...line("400 Gifts", "1200.00", "100.00", "1300.00"), type: "Data" }] }, Summary: line("Total Income", "1200.00", "100.00", "1300.00"), type: "Section", group: "Income" },
    { Header: line("Cost of Goods Sold", "", "", ""), Rows: { Row: [{ ...line("503 Trainers", "300.00", "", "300.00"), type: "Data" }] }, Summary: line("Total Cost of Goods Sold", "300.00", "", "300.00"), type: "Section", group: "COGS" },
    { Summary: line("Gross Profit", "900.00", "100.00", "1000.00"), type: "Section", group: "GrossProfit" },
    { Header: line("Expenses", "", "", ""), Rows: { Row: [
      { Header: line("609 Payroll", "500.00", "", "500.00"), Rows: { Row: [{ ...line("Taxes", "95.00", "10.00", "105.00"), type: "Data" }] }, Summary: line("Total 609 Payroll", "595.00", "10.00", "605.00"), type: "Section" },
      { ...line("815 Office G&A", "300.00", "-50.00", "250.00"), type: "Data" },
      { ...line("Uncategorized Expense", "", "200.00", "200.00"), type: "Data" },
    ] }, Summary: line("Total Expenses", "895.00", "160.00", "1055.00"), type: "Section", group: "Expenses" },
    { Summary: line("Net Income", ...net), type: "Section", group: "NetIncome" },
  ] },
});

describe("shaping the report", () => {
  it("keeps spending by account and month, with an account's own total for what is under it", () => {
    const d = shapeReport(report());
    expect(d.spent).toEqual([
      { month: "2026-11", name: "Trainers", amount: 300 }, { month: "2026-11", name: "Payroll", amount: 595 }, { month: "2026-12", name: "Payroll", amount: 10 },
      { month: "2026-11", name: "Office G&A", amount: 300 }, { month: "2026-12", name: "Office G&A", amount: -50 }, { month: "2026-12", name: "Uncategorized Expense", amount: 200 },
    ]);
    expect(d.income).toEqual([{ month: "2026-11", amount: 1200 }, { month: "2026-12", amount: 100 }]);
    expect(d).toMatchObject({ basis: "cash", addsUp: true });
  });

  it("takes an account's number off, and keeps a number that is part of its name", () => {
    const names = ["503 Trainers", "600.01 Advertising", "6100 · Rent", "2025 Gala", "2026 Gala", "1099 Contractors"];
    const r = report();
    r.Rows.Row[1].Rows!.Row = names.map((n) => ({ ...line(n, "10.00", "", "10.00"), type: "Data" }));
    const got = new Set(shapeReport(r).spent.map((s) => s.name));
    for (const n of ["Trainers", "Advertising", "Rent", "2025 Gala", "2026 Gala", "1099 Contractors"]) expect(got).toContain(n);
  });

  it("notices when what it read isn't what QuickBooks says is left", () => {
    expect(shapeReport(report(["6.00", "-60.00", "-54.00"])).addsUp).toBe(false);
  });

  it("finds the groups by their titles if QuickBooks doesn't mark them, and adds up accounts that come without a total", () => {
    const r = report();
    for (const g of r.Rows.Row as Record<string, unknown>[]) delete g.group;
    delete (r.Rows.Row[3].Rows!.Row[0] as Record<string, unknown>).Summary;
    expect(shapeReport(r)).toEqual(shapeReport(report()));
  });

  it("gives nothing for nonsense", () => {
    for (const x of [null, [], "no", { Rows: { Row: "no" } }]) expect(shapeReport(x)).toEqual({ basis: null, spent: [], income: [], addsUp: true });
  });
});

describe("the page's sums", () => {
  const { spent, income } = shapeReport(report());
  it("puts accounts biggest first, and what nobody has sorted last", () => {
    expect(accounts(spent, ["2026-11", "2026-12"])).toEqual([
      { name: "Payroll", amount: 605, unsorted: false }, { name: "Trainers", amount: 300, unsorted: false }, { name: "Office G&A", amount: 250, unsorted: false }, { name: "Uncategorized Expense", amount: 200, unsorted: true },
    ]);
    expect(accounts(spent, ["2026-10"])).toEqual([]);
    expect(inMonth(spent, "2026-12")).toBe(160);
    expect(["Uncategorized Expense", "Ask My Accountant", "Travel"].map(isUnsorted)).toEqual([true, true, false]);
  });
  it("keeps a month's columns adding up to its total when an account comes to nothing over the period", () => {
    // 400 went to Travel in November and was moved out of it in December: nothing over both months, and still in each.
    const rows = [...spent, { month: "2026-11", name: "Travel", amount: 400 }, { month: "2026-12", name: "Travel", amount: -400 }, { month: "2026-12", name: "Supplies", amount: 30 }];
    const months = ["2026-11", "2026-12"], own = ["Payroll", "Trainers", "Office G&A", "Uncategorized Expense"];
    const rest = restByMonth(rows, months, own);
    expect(rest && [...rest]).toEqual([["2026-11", 400], ["2026-12", -370]]);
    for (const m of months) expect(sum([...own.map((name) => inMonth(rows.filter((r) => r.name === name), m)), rest!.get(m)!])).toBe(inMonth(rows, m));
    // With nothing but that account outside the columns, the column is still there.
    expect(restByMonth(rows.filter((r) => r.name !== "Supplies"), months, own)).toEqual(new Map([["2026-11", 400], ["2026-12", -400]]));
    expect(restByMonth(spent, months, own)).toBeNull();
  });
  it("starts at the first month with anything in the books", () => {
    expect(bookMonths({ spent, income, today: "2026-12-23" }, "12m")).toEqual(["2026-11", "2026-12"]);
    expect(bookMonths({ spent, income, today: "2026-12-23" }, "2025")).toEqual([]);
  });
  it("compares this year with last over finished months only", () => {
    const year = (y: number, each: number, upTo = 12) => Array.from({ length: upTo }, (_, i) => ({ month: `${y}-${String(i + 1).padStart(2, "0")}`, name: "Rent", amount: each }));
    const d = { spent: [...year(2025, 100), ...year(2026, 150, 10), { month: "2026-11", name: "Rent", amount: 60 }], income: [], today: "2026-12-23" };
    expect(finishedThrough(d)).toBe("2026-10"); // November has under 60% of a usual month, and December isn't over
    expect(againstLastYear(d)).toEqual({ through: "2026-10", now: 1500, before: 1000 });
    // A November as big as any other counts only if December shows that the books are being kept up.
    const kept = (december: number, today = "2026-12-23") => finishedThrough({ spent: [...year(2025, 100), ...year(2026, 150, 11), { month: "2026-12", name: "Rent", amount: december }], income: [], today });
    expect(kept(90)).toBe("2026-11");
    expect(kept(5)).toBe("2026-10"); // hardly anything in three weeks: entering stopped somewhere in November
    expect(kept(90, "2026-12-08")).toBe("2026-10"); // too early in the month to tell
    expect(againstLastYear({ ...d, today: "2026-01-20" })).toBeNull();
    expect(againstLastYear({ ...d, spent: year(2026, 150, 11) })).toBeNull();
    expect(finishedThrough({ spent: [], income: [], today: "2026-12-23" })).toBeNull();
    // In January last year is all there: what is missing is a finished month of this year, and the page must not say otherwise.
    expect(notCompared({ ...d, today: "2026-01-20" })).toBe("early");
    expect(notCompared({ ...d, spent: year(2026, 150, 11) })).toBe("none");
    expect(notCompared({ spent: [], income: [], today: "2026-12-23" })).toBe("none");
    expect(notCompared(d)).toBeNull();
  });
});

describe("the connection", () => {
  const keys = { QBO_CLIENT_ID: "qb-id", QBO_CLIENT_SECRET: "qb-secret" };
  let spending = true, books = 200, signIn = 200, n = 0, slow = 0;
  const world = (): Seen[] => outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname === "/services/apexrest/wcfapp/v1/cards/list") return spending ? json({ statements: ["2026-12-10", "2026-11-10"].map((closing, i) => ({ id: `a3CWK00000${i}CARDCAA`, card: "Sample Card", end: "1234", closing, balance: 250, last: false, changedOn: "2026-12-11T00:00:00.000Z" })) }) : json({ error: "forbidden" }, 403);
    if (u.pathname === "/services/apexrest/wcfapptime/v1/mine") return json({ spendingAdmin: spending, entries: [] });
    if (u.href === "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer") {
      const answer = signIn === 200 ? json({ access_token: `qb-access-${++n}`, refresh_token: `qb-refresh-${n}`, expires_in: 3600 }) : json({ error: "invalid_grant" }, signIn);
      return new Promise<Response>((done) => setTimeout(() => done(answer), slow));
    }
    if (u.href === "https://developer.api.intuit.com/v2/oauth2/tokens/revoke") return json({});
    if (u.origin === QB) {
      const works = new Headers(init?.headers).get("authorization") === `Bearer qb-access-${n}`;
      if (!works || books !== 200) return new Response('{"Fault":{}}', { status: works ? books : 401, headers: { intuit_tid: "1-example-tid" } });
      if (u.pathname.includes("/companyinfo/")) return json({ CompanyInfo: { CompanyName: "Example Foundation", Email: { Address: "books@example.org" }, CompanyAddr: { Line1: "1 Example St" } } });
      if (u.pathname.endsWith("/BalanceSheet")) return json({ Rows: { Row: [{ Header: line("Credit Cards", ""), group: "CreditCards", Rows: { Row: [line("Sample Card (1234)", "250.00"), line("Private Card (5678)", "77.00")] } }] } });
      return json(report());
    }
    return undefined;
  });
  const on = (over = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...keys, ...over });
  async function staff(e: ReturnType<typeof makeEnv>): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  const ask = async (e: ReturnType<typeof makeEnv>, cookie: string) => {
    const r = await call(e, `${APP}/api/finance/books/connect`, { method: "POST", cookie, write: true });
    return new URL((await r.json<{ url: string }>()).url);
  };
  const finish = (e: ReturnType<typeof makeEnv>, cookie: string, state: string, more = `&code=c1&realmId=${COMPANY}`) =>
    call(e, `${APP}/auth/quickbooks?state=${state}${more}`, { cookie }).then((r) => r.headers.get("location"));
  async function connected(e = on()) {
    const cookie = await staff(e);
    expect(await finish(e, cookie, (await ask(e, cookie)).searchParams.get("state")!)).toBe("/finance/spending?quickbooks=connected");
    return { e, cookie };
  }
  const read = async (e: ReturnType<typeof makeEnv>, cookie: string) => (await call(e, `${APP}/api/finance/books`, { cookie })).json<BooksAnswer>();
  const row = () => env.DB.prepare("SELECT * FROM quickbooks_link").first<Record<string, unknown>>();
  const toIntuit = (seen: Seen[]) => seen.filter((s) => /intuit\.com/.test(s.url));

  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log", "quickbooks_link", "quickbooks_states"]) await env.DB.exec(`DELETE FROM ${t}`);
    forgetBooks();
    spending = true; books = signIn = 200; n = slow = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("is closed to everyone without the Spending role, and QuickBooks is never asked for them", async () => {
    const seen = world(), { e, cookie } = await connected();
    expect((await call(e, `${APP}/api/finance/books`)).status).toBe(401);
    spending = false;
    const before = toIntuit(seen).length;
    for (const [path, method] of [["", "GET"], ["/connect", "POST"], ["/disconnect", "POST"]]) {
      const r = await call(e, `${APP}/api/finance/books${path}`, { method, cookie, write: true });
      expect([r.status, await r.json()]).toEqual([403, { error: "forbidden" }]);
    }
    expect(toIntuit(seen)).toHaveLength(before);
    expect(await row()).not.toBeNull();
  });

  it("says when there are no keys, and when nobody has connected yet", async () => {
    world();
    const off = on({ QBO_CLIENT_SECRET: "" }), cookie = await staff(off);
    expect(await read(off, cookie)).toEqual({ state: "off" });
    expect((await call(off, `${APP}/api/finance/books/connect`, { method: "POST", cookie, write: true })).status).toBe(409);
    expect(await read(on(), cookie)).toEqual({ state: "ready" });
  });

  it("says when the same connection also adds Stripe payments to these books", async () => {
    world();
    const live = on({ BOOKS_WRITE: "real", BOOKS_STRIPE_KEY: ["rk", "live", "unit".repeat(4)].join("_") }), cookie = await staff(live);
    expect(await read(live, cookie)).toEqual({ state: "ready", adds: true });
    expect(await read((await connected(live)).e, cookie)).toMatchObject({ state: "ok", adds: true });
    expect(await read(on({ BOOKS_WRITE: "practice", QBO_TEST_CLIENT_ID: "t", QBO_TEST_CLIENT_SECRET: "t", BOOKS_STRIPE_KEY: ["rk", "test", "unit".repeat(4)].join("_") }), cookie)).not.toHaveProperty("adds");
  });

  it("connects through Intuit's page, and keeps the keys encrypted", async () => {
    const seen = world(), e = on(), cookie = await staff(e), u = await ask(e, cookie);
    expect(u.origin + u.pathname).toBe("https://appcenter.intuit.com/connect/oauth2");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: "qb-id", response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: `${APP}/auth/quickbooks` });
    expect(await finish(e, cookie, u.searchParams.get("state")!)).toBe("/finance/spending?quickbooks=connected");
    const kept = JSON.stringify(await row());
    expect(kept).toContain("Example Foundation");
    expect(kept).not.toMatch(new RegExp(`${COMPANY}|qb-access|qb-refresh|qb-secret|books@example|Example St`));
    expect(JSON.stringify((await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action LIKE 'quickbooks%'").all()).results)).toBe('[{"action":"quickbooks.connect","outcome":"ok","detail":null}]');
    expect(seen.find((s) => s.url.includes("tokens/bearer"))!.body).toContain("grant_type=authorization_code");
  });

  it("only finishes for the browser that asked, once, with the role, and not on a refusal", async () => {
    world();
    const e = on(), cookie = await staff(e), other = await staff(e);
    const state = async () => (await ask(e, cookie)).searchParams.get("state")!;
    expect(await finish(e, other, await state())).toBe("/finance/spending?quickbooks=expired");
    const used = await state();
    expect(await finish(e, cookie, used, "&error=access_denied")).toBe("/finance/spending?quickbooks=cancelled");
    expect(await finish(e, cookie, used)).toBe("/finance/spending?quickbooks=expired");
    expect(await finish(e, cookie, "made-up")).toBe("/finance/spending?quickbooks=expired");
    expect(await finish(e, cookie, await state(), "&code=c1&realmId=../x")).toBe("/finance/spending?quickbooks=failed");
    expect(await finish(e, "", await state())).toBe("/login?error=expired");
    const s = await state();
    await env.DB.exec("UPDATE quickbooks_states SET created_at = created_at - 700");
    expect(await finish(e, cookie, s)).toBe("/finance/spending?quickbooks=expired");
    const t = await state();
    spending = false;
    expect(await finish(e, cookie, t)).toBe("/finance/spending?quickbooks=failed");
    expect(await row()).toBeNull();
    expect((await call(e, `${APP}/api/finance/books/connect`, { method: "POST", cookie })).status).toBe(403);
  });

  it("gives account names and totals only, and never sends QuickBooks anything but a GET for the report", async () => {
    const seen = world(), { e, cookie } = await connected();
    const a = await read(e, cookie);
    expect(a.state).toBe("ok");
    const b = (a as { books: Books }).books;
    expect(b).toMatchObject({ company: "Example Foundation", basis: "cash", addsUp: true });
    expect(b.spent.map((r) => r.name)).toContain("Payroll");
    expect(JSON.stringify(a)).not.toMatch(new RegExp(`qb-|${COMPANY}|books@|Example St`));
    const asked = seen.filter((s) => s.url.startsWith(QB));
    expect(asked).toHaveLength(2);
    for (const s of asked) {
      expect(s.method).toBe("GET");
      expect(new URL(s.url).pathname).toMatch(new RegExp(`^/v3/company/${COMPANY}/(reports/ProfitAndLoss|companyinfo/${COMPANY})$`));
    }
    await read(e, cookie);
    expect(seen.filter((s) => s.url.startsWith(QB))).toHaveLength(2); // still fresh, so not asked again
    expect((await call(e, `${APP}/api/finance/books?company=1`, { cookie })).status).toBe(400);
  });

  it("sets card statements against the Balance Sheet: GET only, the statements' own days, and no other account", async () => {
    const seen = world(), { e, cookie } = await connected(), get = async () => (await call(e, `${APP}/api/finance/cards/books`, { cookie })).json();
    const all = { state: "ok", days: [{ id: "a3CWK000000CARDCAA", books: 250 }, { id: "a3CWK000001CARDCAA", books: 250 }] };
    expect(await get()).toEqual(all);
    const sheets = () => seen.filter((s) => s.url.includes("/BalanceSheet")), first = sheets();
    expect(first.map((s) => [s.method, new URL(s.url).searchParams.get("end_date")])).toEqual([["GET", "2026-12-10"], ["GET", "2026-11-10"]]);
    expect(await get()).toEqual(all);
    expect(sheets()).toHaveLength(2); // still fresh, so not asked again
    forgetBooks();
    books = 503;
    expect(await get()).toEqual({ state: "down" });
    spending = false;
    const before = toIntuit(seen).length;
    expect(await get()).toEqual({ error: "forbidden" });
    expect(toIntuit(seen)).toHaveLength(before);
  });

  it("swaps the keys once when they run out, however many ask at the same time", async () => {
    const seen = world(), { e, cookie } = await connected();
    await env.DB.exec("UPDATE quickbooks_link SET access_until = 0");
    slow = 150;
    const all = await Promise.all([read(e, cookie), read(e, cookie), read(e, cookie)]);
    expect(all.map((a) => a.state)).toEqual(["ok", "ok", "ok"]);
    const swaps = seen.filter((s) => s.body?.includes("grant_type=refresh_token"));
    expect(swaps).toHaveLength(1);
    expect(swaps[0].body).toContain("qb-refresh-1");
    // The newest key is the one kept: the next swap uses it.
    await env.DB.exec("UPDATE quickbooks_link SET access_until = 0");
    forgetBooks();
    await read(e, cookie);
    expect(seen.filter((s) => s.body?.includes("grant_type=refresh_token")).at(-1)!.body).toContain("qb-refresh-2");
  });

  it("still reads a connection saved before the company's number was encrypted, and encrypts it when the keys are next swapped", async () => {
    const seen = world(), { e, cookie } = await connected();
    await env.DB.prepare("UPDATE quickbooks_link SET company_id = ?, access_until = 0").bind(COMPANY).run();
    expect((await read(e, cookie)).state).toBe("ok");
    expect(seen.at(-1)!.url).toContain(`/v3/company/${COMPANY}/`);
    expect(JSON.stringify(await row())).not.toContain(COMPANY);
    forgetBooks();
    expect((await read(e, cookie)).state).toBe("ok");
    expect(seen.at(-1)!.url).toContain(`/v3/company/${COMPANY}/`);
  });

  it("tells the browser not to keep the money pages", async () => {
    for (const path of ["/finance", "/finance/spending", "/finance/cards"]) expect((await call(on(), `${APP}${path}`)).headers.get("Cache-Control")).toBe("no-store");
  });

  it("tries a fresh key once when QuickBooks turns one down early", async () => {
    world();
    const { e, cookie } = await connected();
    n = 5; // the key it holds is no longer the one QuickBooks takes
    expect((await read(e, cookie)).state).toBe("ok");
  });

  it("says when the connection has lapsed or QuickBooks is down, and connecting again brings it back", async () => {
    const seen = world(), { e, cookie } = await connected();
    books = 503;
    expect(await read(e, cookie)).toEqual({ state: "down", company: "Example Foundation" });
    books = 200;
    await env.DB.exec("UPDATE quickbooks_link SET access_until = 0");
    signIn = 503;
    expect((await read(e, cookie)).state).toBe("down");
    signIn = 400;
    expect(await read(e, cookie)).toEqual({ state: "lapsed", company: "Example Foundation" });
    const before = toIntuit(seen).length;
    expect((await read(e, cookie)).state).toBe("lapsed");
    expect(toIntuit(seen)).toHaveLength(before); // a dead key isn't tried over and over
    signIn = 200;
    await finish(e, cookie, (await ask(e, cookie)).searchParams.get("state")!);
    expect((await read(e, cookie)).state).toBe("ok");
  });

  it("keeps Intuit's number for a failed call in the error log, and never a key", async () => {
    world();
    const { e, cookie } = await connected(), said = vi.spyOn(console, "error").mockImplementation(() => {});
    books = 503;
    await read(e, cookie);
    expect(said.mock.calls).toEqual([["quickbooks", "down", "books 503, intuit_tid 1-example-tid"]]);
    signIn = 400;
    expect(await finish(e, cookie, (await ask(e, cookie)).searchParams.get("state")!)).toBe("/finance/spending?quickbooks=failed");
    expect(said.mock.calls[1]).toEqual(["quickbooks", "connect", "lapsed", "sign-in 400, intuit_tid none"]);
  });

  it("disconnects: the keys go back to Intuit and are forgotten here", async () => {
    const seen = world(), { e, cookie } = await connected();
    await read(e, cookie);
    expect((await call(e, `${APP}/api/finance/books/disconnect`, { method: "POST", cookie, write: true })).status).toBe(200);
    expect(seen.find((s) => s.url.endsWith("/tokens/revoke"))!.body).toBe('{"token":"qb-refresh-1"}');
    expect(await row()).toBeNull();
    expect(await read(e, cookie)).toEqual({ state: "ready" });
  });

  it("asks to connect again when the app's own key has changed, and can still disconnect", async () => {
    world();
    const { cookie } = await connected();
    await env.DB.exec("UPDATE quickbooks_link SET company_id = 'AAAA', access_enc = 'AAAA', refresh_enc = 'AAAA'");
    expect((await read(on(), cookie)).state).toBe("lapsed");
    expect((await call(on(), `${APP}/api/finance/books/disconnect`, { method: "POST", cookie, write: true })).status).toBe(200);
    expect(await row()).toBeNull();
  });

  it("has made-up figures on localhost only", async () => {
    const seen = world(), m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const a = await (await call(m, `${LOCAL}/api/finance/books`, { cookie })).json<BooksAnswer>();
    expect(a).toMatchObject({ state: "ok", books: { company: "Sample Company", addsUp: true } });
    expect(toIntuit(seen)).toHaveLength(0);
  });
});
