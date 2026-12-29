// Stripe to QuickBooks: every payment placed by its surest mark or left for a person, each day one balanced entry, nothing
// made twice, only the company that is switched on ever written to, and no name or address on the way. All data here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { dayAfter, dayOf, etDay, sortPayment, type Day, type Line, type Marks, type Sorted } from "../worker/books-sort";
import { accountsFrom, companyRef, REAL_FROM, runBooks, type PostError } from "../worker/books-post";
import { readLines, stripeBooksReady } from "../worker/books-stripe";
import { writesTo } from "../worker/quickbooks";
import { now } from "../worker/session";

/** Shaped like a Stripe key without looking like one to the secret scanner. */
const unitKey = (kind: string, mode: string) => [kind, mode, "unit".repeat(4)].join("_");
const marks = (m: Partial<Marks>): Marks => ({ createdBy: [], appDraft: false, texts: [], ...m });
const form = (n: number) => `FormAssembly - Stripe - Reference: Form ${n} / Conn. 1 / Resp. 2`;

describe("what a payment was for", () => {
  it("goes by the form it came from, whatever the description says", () => {
    const kinds = Object.fromEntries([9, 10, 12, 17, 24, 25, 35].map((n) => [n, sortPayment(marks({ createdBy: [form(n)], texts: ["Order 5"] })).kind]));
    expect(kinds).toEqual({ 9: "puppy", 10: "gift", 12: "dogFee", 17: "dogFee", 24: "dogFee", 25: "event", 35: "dogFee" });
  });
  it("then by the app's own mark, the shop's order number, and the descriptions it knows", () => {
    expect(sortPayment(marks({ appDraft: true }))).toEqual({ kind: "dogFee" });
    expect(sortPayment(marks({ texts: ["Warriors Choice Foundation - Order 1234"] }))).toEqual({ kind: "store", order: "1234" });
    const by = (t: string) => sortPayment(marks({ texts: [t] })).kind;
    expect(["WCF Service Dog Application Fee", "Charitable donation to WCF", "Fairways foursome", "Sample Gala table", "K9 Training Portal"].map(by)).toEqual(["dogFee", "gift", "event", "event", "training"]);
  });
  it("leaves the rest for a person, with a reason, and never guesses", () => {
    const why = (m: Partial<Marks>) => { const s = sortPayment(marks(m)); return [s.kind, s.why]; };
    expect(why({})).toEqual(["unsorted", "It has no description"]);
    expect(why({ texts: ["Subscription update"] })).toEqual(["unsorted", "Its description isn't one the app knows"]);
    expect(why({ texts: ["Dog of Honor Gala ticket"] })).toEqual(["unsorted", "A ticket and a gift in one payment"]);
    expect(why({ texts: ["Charitable donation", "Gala"] })).toEqual(["unsorted", "Its descriptions don't agree"]);
    expect(why({ createdBy: [form(99)], texts: ["Gala"] })).toEqual(["unsorted", "Form 99 isn't on the list of paid forms"]);
    expect(why({ createdBy: [form(9), form(10)] })).toEqual(["unsorted", "It names more than one form"]);
    // Somebody else's mark isn't FormAssembly's, and an order number has to be the shop's own wording.
    expect(why({ createdBy: ["Form 9"] })[0]).toBe("unsorted");
    expect(why({ texts: ["Refund for Order 12"] })[0]).toBe("unsorted");
    expect(why({ createdBy: ["FormAssembly Form constructor"] })[0]).toBe("unsorted");
  });
});

let n = 0;
const line = (type: string, amount: number, fee = 0, sorted: Sorted | null = null, more: Partial<Line> = {}): Line =>
  ({ id: `txn_${++n}`, type, created: 0, amount, fee, net: amount - fee, currency: "usd", payment: sorted ? { id: `ch_${n}`, sorted } : null, ...more });
const good = (d: Day) => { if (!d.ok) throw new Error(d.why); return d; };
const sum = (d: ReturnType<typeof good>, side: string) => d.entry.filter((e) => e.side === side).reduce((s, e) => s + e.cents, 0);

describe("one day's entry", () => {
  it("records what people paid, the refunds and the fees, and the payout as a transfer", () => {
    const d = good(dayOf("2026-12-01", [
      line("charge", 35000, 1045, { kind: "dogFee" }), line("charge", 2500, 103, { kind: "store", order: "1001" }), line("payment", 1500, 74, { kind: "store", order: "1002" }),
      line("charge", 10000, 320, { kind: "gift" }), line("refund", -2500, 0, { kind: "store", order: "1001" }), line("stripe_fee", -200), line("payout", -40000, 600),
      line("advance", 40000), line("advance_funding", -40000),
    ]));
    expect(d.entry).toEqual([
      { side: "Debit", account: "holding", cents: 44158, says: "Added to the Stripe balance" },
      { side: "Credit", account: "gift", cents: 10000, says: "Donations, 1 payment" },
      { side: "Credit", account: "dogFee", cents: 35000, says: "Service dog application fees, 1 payment" },
      { side: "Credit", account: "store", cents: 4000, says: "Store sales, 2 payments (orders 1001, 1002)" },
      { side: "Debit", account: "store", cents: 2500, says: "Store sales, 1 refund or returned payment" },
      { side: "Debit", account: "fees", cents: 2342, says: "Stripe fees" },
    ]);
    expect(sum(d, "Debit")).toBe(sum(d, "Credit"));
    expect(d.payouts).toEqual([{ id: expect.any(String), toBank: true, cents: 40000 }]);
  });

  it("handles a day that only gives money back, a payout that failed, and a day with nothing", () => {
    const d = good(dayOf("2026-12-02", [line("adjustment", -5000, 1500, { kind: "event" }), line("payout_failure", 9000)]));
    expect(d.entry).toEqual([
      { side: "Credit", account: "holding", cents: 6500, says: "Added to the Stripe balance" },
      { side: "Debit", account: "event", cents: 5000, says: "Event payments, 1 refund or returned payment" },
      { side: "Debit", account: "fees", cents: 1500, says: "Stripe fees" },
    ]);
    expect(d.payouts).toMatchObject([{ toBank: false, cents: 9000 }]);
    expect(dayOf("2026-12-03", [])).toEqual({ day: "2026-12-03", ok: true, entry: [], payouts: [], unsorted: [] });
  });

  it("puts what nobody can place in its own account and lists it", () => {
    const d = good(dayOf("2026-12-01", [line("charge", 700, 50, { kind: "unsorted", why: "It has no description" })]));
    expect(d.entry[1]).toMatchObject({ account: "unsorted", cents: 700 });
    expect(d.unsorted).toEqual([{ payment: expect.stringMatching(/^ch_/), cents: 700, why: "It has no description" }]);
  });

  it("holds the whole day back rather than leave something out", () => {
    const ok = line("charge", 1000, 59, { kind: "gift" });
    for (const [bad, why] of [
      [line("topup", 5000), /doesn't know: topup/], [line("charge", 1000, 0, { kind: "gift" }, { currency: "eur" }), /another currency/], [line("charge", 1000, 0, { kind: "gift" }, { net: 999 }), /doesn't add up/],
      [line("charge", NaN, 0, { kind: "gift" }), /doesn't add up/], [line("adjustment", -100), /no payment behind it/], [line("advance", 100, 5), /advance with a fee/],
    ] as const) expect(dayOf("2026-12-01", [ok, bad])).toMatchObject({ ok: false, why: expect.stringMatching(why) });
  });

  it("uses Eastern days, across the clock change and the year's end", () => {
    expect(etDay(Date.parse("2026-12-02T04:59:00Z") / 1000)).toBe("2026-12-01");
    expect(etDay(Date.parse("2026-07-02T04:01:00Z") / 1000)).toBe("2026-07-02");
    expect([dayAfter("2026-12-31"), dayAfter("2026-03-07"), dayAfter("2026-10-31")]).toEqual(["2027-01-01", "2026-03-08", "2026-11-01"]);
  });
});

const PRACTICE = "https://sandbox-quickbooks.api.intuit.com", REAL = "https://quickbooks.api.intuit.com", COMPANY = "9130000000000009";
const ACCOUNTS = { gift: "1", puppy: "2", dogFee: "3", store: "4", event: "5", training: "6", unsorted: "7", fees: "8", holding: "9", bank: "10" };
const access = { key: "qb-key", company: COMPANY };
/** Noon Eastern, so many days ago. */
const ago = (days: number) => Date.parse(`${dayAfter(etDay(now()), -days)}T17:00:00Z`) / 1000;
const dayAgo = (days: number) => etDay(ago(days));

describe("putting days into the books", () => {
  type Row = Record<string, unknown>;
  let stripe: Row[] = [], more: Record<string, Row> = {}, made: { what: string; body: Row; requestId: string }[] = [], answer: (what: string) => "ok" | "refuse" | "lost" | "never", types: Record<string, string>, held: number, seen: Seen[];
  const on = (over = {}) => makeEnv({ DEV_MOCK: "0", BOOKS_WRITE: "practice", QBO_TEST_CLIENT_ID: "t-id", QBO_TEST_CLIENT_SECRET: "t-secret", BOOKS_STRIPE_KEY: unitKey("rk", "test"), BOOKS_ACCOUNTS: JSON.stringify(ACCOUNTS), BOOKS_FROM: String(ago(3) - 60), ...over });
  const charge = (id: string, description: string | null, metadata: Row = {}, extra: Row = {}) =>
    ({ id, object: "charge", description, metadata, billing_details: { name: "Robin Sample", email: "robin@example.org" }, receipt_email: "robin@example.org", ...extra });
  const txn = (id: string, type: string, created: number, amount: number, fee: number, source: unknown) => ({ id: `txn_${id}`, type, created, amount, fee, net: amount - fee, currency: "usd", source });
  const holding = () => {
    let c = 0;
    for (const m of made) {
      if (m.what === "transfer") c += (Number(m.body.Amount) * 100) * ((m.body.ToAccountRef as Row).value === ACCOUNTS.holding ? 1 : -1);
      else for (const l of m.body.Line as Row[]) { const d = l.JournalEntryLineDetail as { PostingType: string; AccountRef: Row }; if (d.AccountRef.value === ACCOUNTS.holding) c += Number(l.Amount) * 100 * (d.PostingType === "Debit" ? 1 : -1); }
    }
    return Math.round(c) / 100;
  };
  const world = () => outside((u, init) => {
    if (u.origin === "https://api.stripe.com") {
      const path = u.pathname.slice(4);
      if (path === "balance") return json({ available: [{ amount: held, currency: "usd" }, { amount: 5, currency: "eur" }], pending: [{ amount: 0, currency: "usd" }] });
      if (path === "balance_transactions") {
        const rows = stripe.filter((t) => Number(t.created) >= Number(u.searchParams.get("created[gte]"))).sort((a, b) => Number(b.created) - Number(a.created));
        const at = rows.findIndex((r) => r.id === u.searchParams.get("starting_after")) + 1;
        return json({ data: rows.slice(at, at + 2), has_more: rows.length > at + 2 }); // two to a page, so paging is always tried
      }
      const hit = more[path === "invoice_payments" ? `ip/${u.searchParams.get("payment[payment_intent]")}` : path];
      return hit ? json(hit) : json({ error: {} }, 404);
    }
    if ((u.origin === PRACTICE || u.origin === REAL) && u.pathname.startsWith(`/v3/company/${COMPANY}/`)) {
      const what = u.pathname.split("/").at(-1)!;
      if (what === "query") {
        const q = u.searchParams.get("query")!;
        const rows = (w: string, name: string) => json({ QueryResponse: { [name]: made.flatMap((m, i) => (m.what === w ? [{ Id: String(100 + i), ...m.body }] : [])).filter((m: Row) => !q.includes("DocNumber") || q.includes(`'${String(m.DocNumber)}'`)) } });
        if (q.includes("from Account")) return json({ QueryResponse: { Account: Object.entries(ACCOUNTS).map(([k, Id]) => ({ Id, Active: true, AccountType: types[k] ?? "Income", CurrentBalance: Id === ACCOUNTS.holding ? holding() : 0 })) } });
        return q.includes("from JournalEntry") ? rows("journalentry", "JournalEntry") : rows("transfer", "Transfer");
      }
      const requestId = u.searchParams.get("requestid")!, how = answer(what);
      if (how === "refuse") return new Response(JSON.stringify({ Fault: { Error: [{ code: "6210", Message: "closed" }] } }), { status: 400, headers: { intuit_tid: "1-example-tid" } });
      if (how === "never") return json({}, 503);
      if (!made.some((m) => m.requestId === requestId)) made.push({ what, body: JSON.parse(String(init?.body)) as Row, requestId });
      if (how === "lost") return json({}, 504);
      return json({ [what === "transfer" ? "Transfer" : "JournalEntry"]: { Id: String(100 + made.findIndex((m) => m.requestId === requestId)) } });
    }
    return undefined;
  });
  /** WCF's real books switched on. The practice settings are still there, as they will be on the site. */
  const real = (over = {}) => on({ BOOKS_WRITE: "real", QBO_CLIENT_ID: "real-id", QBO_CLIENT_SECRET: "real-secret", BOOKS_STRIPE_KEY: unitKey("rk", "live"), BOOKS_ACCOUNTS: "{}", BOOKS_FROM: "", BOOKS_REAL_ACCOUNTS: JSON.stringify(ACCOUNTS), ...over });
  const older = () => env.DB.exec("UPDATE books_entries SET at = at - 1000 WHERE state = 'sending'");

  beforeEach(async () => {
    for (const t of ["books_entries", "books_unsorted", "app_state"]) await env.DB.exec(`DELETE FROM ${t}`);
    made = []; more = {}; answer = () => "ok"; types = { fees: "Expense", holding: "Bank", bank: "Bank" };
    stripe = [
      txn("a", "charge", ago(3), 35000, 1045, charge("ch_a", "WCF Service Dog Application Fee")),
      txn("b", "charge", ago(3) + 5, 2500, 103, charge("ch_b", "Warriors Choice Foundation - Order 1001")),
      txn("c", "payout", ago(3) + 9, -36352, 0, { id: "po_1", object: "payout" }),
      txn("d", "charge", ago(1), 1000, 59, charge("ch_d", null, { created_by: form(9) })),
      txn("e", "charge", now(), 4000, 146, charge("ch_e", "Gala")),
    ];
    held = 1000 - 59 + 4000 - 146;
    seen = world();
  });
  afterEach(() => vi.restoreAllMocks());

  it("puts in each finished day once, leaves today for tomorrow, and agrees with Stripe", async () => {
    const e = on();
    expect(await runBooks(e, access)).toEqual({ days: [dayAgo(3), dayAgo(2), dayAgo(1)], stopped: null, unsorted: [], difference: 0 });
    expect(made.map((m) => [m.what, m.body.TxnDate])).toEqual([["journalentry", dayAgo(3)], ["transfer", dayAgo(3)], ["journalentry", dayAgo(1)]]);
    expect(made[0].body).toMatchObject({ DocNumber: `STRIPE-${dayAgo(3)}` });
    expect(made[0].body.Line).toContainEqual({ Amount: 350, Description: "Service dog application fees, 1 payment", DetailType: "JournalEntryLineDetail", JournalEntryLineDetail: { PostingType: "Credit", AccountRef: { value: "3" } } });
    expect(made[1].body).toEqual({ TxnDate: dayAgo(3), Amount: 363.52, FromAccountRef: { value: "9" }, ToAccountRef: { value: "10" }, PrivateNote: "Stripe payout txn_c" });
    expect(await runBooks(e, access)).toEqual({ days: [], stopped: null, unsorted: [], difference: 0 });
    expect(made).toHaveLength(3);
  });

  it("only reads Stripe, only writes to the practice server, and never sends a name or address", async () => {
    await runBooks(on(), access);
    expect(seen.filter((s) => s.url.includes("stripe.com")).every((s) => s.method === "GET")).toBe(true);
    const writes = seen.filter((s) => s.method !== "GET");
    expect(writes.length).toBe(3);
    for (const w of writes) expect(w.url).toMatch(/^https:\/\/sandbox-quickbooks\.api\.intuit\.com\/v3\/company\/\d+\/(journalentry|transfer)\?/);
    expect(seen.some((s) => new URL(s.url).hostname === "quickbooks.api.intuit.com")).toBe(false);
    expect(JSON.stringify([made, (await env.DB.prepare("SELECT * FROM books_entries").all()).results])).not.toMatch(/robin|sample|@/i);
  });

  it("writes to WCF's real books only when they are switched on, on their own accounts, and to nothing else", async () => {
    // As if the days before had gone in, so this test doesn't grow with the calendar.
    await env.DB.prepare("INSERT INTO books_entries (company_id, kind, ref, request_id, state, at) VALUES (?, 'day', ?, '', 'done', 1)").bind(await companyRef(real(), COMPANY), dayAgo(4)).run();
    expect(writesTo(real())).toBe("books");
    expect(await runBooks(real(), access)).toEqual({ days: [dayAgo(3), dayAgo(2), dayAgo(1)], stopped: null, unsorted: [], difference: 0 });
    const toIntuit = seen.filter((s) => s.url.includes("intuit.com"));
    expect(toIntuit.every((s) => s.url.startsWith(`${REAL}/v3/company/${COMPANY}/`))).toBe(true);
    expect(toIntuit.filter((s) => s.method !== "GET").map((s) => new URL(s.url).pathname.split("/").at(-1))).toEqual(["journalentry", "transfer", "journalentry"]);
    expect(made).toHaveLength(3);
  });

  it("starts the real books on Nov 20 2026, whatever the settings say: earlier payments were entered by hand", async () => {
    expect([etDay(REAL_FROM), etDay(REAL_FROM - 1)]).toEqual(["2026-11-20", "2026-11-19"]);
    stripe = [txn("old", "charge", REAL_FROM - 1, 5000, 175, charge("ch_old", "Gala")), txn("new", "charge", REAL_FROM, 1000, 59, charge("ch_new", "Gala"))];
    const r = await runBooks(real({ BOOKS_FROM: "1700000001" }), access);
    expect(r.days[0]).toBe("2026-11-20");
    expect(made.map((m) => [m.body.TxnDate, (m.body.Line as Row[]).length])).toEqual([["2026-11-20", 3]]);
  });

  it("never gives the real books Stripe's test payments, or runs them on the practice keys or accounts", async () => {
    for (const over of [{ BOOKS_STRIPE_KEY: unitKey("rk", "test") }, { BOOKS_STRIPE_KEY: unitKey("sk", "live") }, { QBO_CLIENT_ID: undefined }, { QBO_CLIENT_SECRET: undefined }]) {
      expect(writesTo(real(over))).toBeNull();
      await expect(runBooks(real(over), access)).rejects.toMatchObject({ code: "setup" });
    }
    await expect(runBooks(real({ BOOKS_REAL_ACCOUNTS: "", BOOKS_ACCOUNTS: JSON.stringify(ACCOUNTS) }), access)).rejects.toMatchObject({ code: "setup" });
    expect(seen).toHaveLength(0);
  });

  it("makes nothing twice even if the app has lost its own list", async () => {
    await runBooks(on(), access);
    await env.DB.exec("DELETE FROM books_entries");
    expect(await runBooks(on(), access)).toMatchObject({ days: [dayAgo(3), dayAgo(2), dayAgo(1)], stopped: null, difference: 0 });
    expect(made).toHaveLength(3);
  });

  it("makes nothing twice when its own list stops partway, as after moving to another copy of the app", async () => {
    await runBooks(on(), access);
    await env.DB.prepare("DELETE FROM books_entries WHERE ref != ?").bind(dayAgo(3)).run();
    expect(await runBooks(on(), access)).toMatchObject({ days: [dayAgo(2), dayAgo(1)], stopped: null, difference: 0 });
    expect(made).toHaveLength(3);
  });

  it("keeps a hash in place of QuickBooks' number for the company, and moves older rows over to it", async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO books_entries (company_id, kind, ref, request_id, state, at) VALUES (?, 'day', ?, '', 'done', 1)").bind(COMPANY, dayAgo(2)),
      env.DB.prepare("INSERT INTO books_unsorted (company_id, day, payment, why) VALUES (?, '2026-11-06', 'ch_old', 'It has no description')").bind(COMPANY),
      env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?, '{}', 1)").bind(`books_last:${COMPANY}`),
    ]);
    expect((await runBooks(on(), access)).days).toEqual([dayAgo(1)]);
    const kept = JSON.stringify((await env.DB.batch(["books_entries", "books_unsorted", "app_state"].map((t) => env.DB.prepare(`SELECT * FROM ${t}`)))).map((r) => r.results));
    expect(kept).toContain("ch_old");
    expect(kept).toContain(`books_last:${await companyRef(on(), COMPANY)}`);
    expect(kept).not.toContain(COMPANY);
  });

  it("is off unless it is switched to one of the two with a read-only Stripe key", async () => {
    for (const over of [{ BOOKS_WRITE: "real" }, { BOOKS_WRITE: "books" }, { BOOKS_WRITE: undefined }, { BOOKS_WRITE: "1" }, { BOOKS_WRITE: "live" }, { QBO_TEST_CLIENT_ID: undefined }, { QBO_TEST_CLIENT_SECRET: undefined, QBO_CLIENT_ID: "real", QBO_CLIENT_SECRET: "real" }, { BOOKS_STRIPE_KEY: undefined }, { BOOKS_STRIPE_KEY: unitKey("sk", "live") }]) {
      expect(writesTo(on(over))).toBeNull();
      await expect(runBooks(on(over), access)).rejects.toMatchObject({ code: "setup" });
    }
    expect(stripeBooksReady(on())).toBe(true);
    expect(seen).toHaveLength(0);
  });

  it("won't start with an account missing, shared, switched to the wrong kind, or a start that isn't a time", async () => {
    const bad = (a: Record<string, unknown>) => on({ BOOKS_ACCOUNTS: JSON.stringify({ ...ACCOUNTS, ...a }) });
    for (const e of [bad({ puppy: undefined }), bad({ bank: "9" }), bad({ fees: "1" }), bad({ store: "4' or" }), on({ BOOKS_ACCOUNTS: "no" }), on({ BOOKS_ACCOUNTS: undefined })]) expect(() => accountsFrom(e)).toThrow();
    for (const BOOKS_FROM of [undefined, "0", "soon", String(now() + 999)]) await expect(runBooks(on({ BOOKS_FROM }), access)).rejects.toMatchObject({ code: "setup" });
    types.holding = "Expense";
    await expect(runBooks(on(), access)).rejects.toMatchObject({ code: "setup", message: "The holding account isn't right" });
    expect(made).toHaveLength(0);
  });

  it("finds an entry whose answer was lost instead of making it again", async () => {
    for (const lost of ["journalentry", "transfer"]) {
      await env.DB.exec("DELETE FROM books_entries");
      made = [];
      let once = true;
      answer = (w) => (w === lost && once ? ((once = false), "lost") : "ok");
      expect((await runBooks(on(), access)).stopped).toEqual({ day: dayAgo(3), why: "QuickBooks 504" });
      // Too soon: the first send may still be on its way.
      expect((await runBooks(on(), access)).stopped?.why).toMatch(/another run/);
      await older();
      expect(await runBooks(on(), access)).toMatchObject({ days: [dayAgo(3), dayAgo(2), dayAgo(1)], stopped: null, difference: 0 });
      expect(made).toHaveLength(3);
    }
  });

  it("sends again, under the same request id, when the first send never arrived", async () => {
    let once = true;
    answer = () => (once ? ((once = false), "never") : "ok");
    await runBooks(on(), access);
    const first = new URL(seen.find((s) => s.method === "POST")!.url).searchParams.get("requestid");
    await older();
    expect((await runBooks(on(), access)).stopped).toBeNull();
    expect(made[0].requestId).toBe(first);
    expect(made).toHaveLength(3);
  });

  it("stops at a day QuickBooks refuses, and goes on from there with a new request once it is put right", async () => {
    answer = () => "refuse";
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runBooks(on(), access)).toEqual({ days: [], stopped: { day: dayAgo(3), why: "QuickBooks refused it (6210)" }, unsorted: [], difference: null });
    expect(said.mock.calls).toEqual([["books", "activity", 400, "intuit_tid 1-example-tid"]]); // Intuit's number, for its support
    answer = () => "ok";
    expect((await runBooks(on(), access)).stopped).toBeNull();
    const ids = seen.filter((s) => s.method === "POST" && s.url.includes("journalentry")).map((s) => new URL(s.url).searchParams.get("requestid"));
    expect(new Set(ids).size).toBe(ids.length);
    expect(made).toHaveLength(3);
  });

  it("two runs at once make each entry once", async () => {
    const both = await Promise.all([runBooks(on(), access), runBooks(on(), access)]);
    expect(made).toHaveLength(3);
    expect(both.some((r) => r.stopped === null)).toBe(true);
  });

  it("stops at a day with a line it doesn't know and puts in nothing from then on", async () => {
    stripe.push(txn("x", "topup", ago(1), 100, 0, { id: "tu_1", object: "topup" }));
    expect(await runBooks(on(), access)).toMatchObject({ days: [dayAgo(3), dayAgo(2)], stopped: { day: dayAgo(1) }, difference: null });
    expect(made).toHaveLength(2);
  });

  it("says when the books and Stripe don't agree", async () => {
    held += 500;
    expect((await runBooks(on(), access)).difference).toBe(-500);
  });

  it("looks behind a monthly payment for the form that started it, and behind a refund for its payment", async () => {
    stripe = [
      txn("m", "charge", ago(2), 1500, 74, charge("ch_m", "Subscription update", {}, { payment_intent: "pi_m" })),
      txn("p", "charge", ago(2) + 1, 1500, 74, charge("ch_p", "Subscription update", {}, { payment_intent: "pi_p" })),
      txn("r", "refund", ago(1), -2500, 0, { id: "re_1", object: "refund", charge: "ch_b" }),
      txn("q", "adjustment", ago(1) + 1, -1000, 1500, { id: "dp_1", object: "dispute", charge: "ch_z" }),
      txn("z", "charge", ago(1) + 2, 800, 53, charge("ch_y", null, {}, { payment_intent: "pi_y" })),
    ];
    const bill = (metadata: Row, text: string) => ({ data: [{ invoice: { id: "in_1", description: null, parent: { subscription_details: { metadata } }, lines: { data: [{ description: text, metadata: {} }] } } }] });
    more = {
      "payment_intents/pi_m": { id: "pi_m", description: "Subscription update", metadata: {} }, "ip/pi_m": bill({ created_by: form(10) }, "1 x Monthly"),
      "payment_intents/pi_p": { id: "pi_p", description: null, metadata: {} }, "ip/pi_p": bill({}, "1 x K9 Training Portal (at $15.00 / month)"),
      "charges/ch_b": charge("ch_b", "Warriors Choice Foundation - Order 1001"), "charges/ch_z": charge("ch_z", "Gala"),
      "payment_intents/pi_y": { id: "pi_y", description: null, metadata: {} }, "ip/pi_y": { data: [] },
    };
    const lines = await readLines(on(), ago(3));
    expect(lines.map((l) => [l.id, l.payment?.id, l.payment?.sorted.kind])).toEqual([["txn_m", "ch_m", "gift"], ["txn_p", "ch_p", "training"], ["txn_r", "ch_b", "store"], ["txn_q", "ch_z", "event"], ["txn_z", "ch_y", "unsorted"]]);
    expect((await runBooks(on(), access)).unsorted).toEqual([{ day: dayAgo(1), payment: "ch_y", cents: 800, why: "It has no description" }]);
  });

  it("stops without writing when Stripe doesn't answer properly", async () => {
    stripe = [{ id: "txn_a", type: "charge", created: "soon" }];
    stripe[0].created = ago(3); stripe[0].id = "nonsense";
    await expect(runBooks(on(), access)).rejects.toThrow("unexpected answer");
    await expect(runBooks(on(), access).catch((e: PostError) => e.message)).resolves.toBe("unexpected answer");
    expect(made).toHaveLength(0);
  });
});
