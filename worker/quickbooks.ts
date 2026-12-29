// Finances, "Spending" (Seth, Dec 23 2026): what WCF's QuickBooks Online books say was spent. Only staff Salesforce gives
// the WCF Spending Admin permission set.
//
//   GET  /api/finance/books              spending by month and account since January 1 of last year, or why there is none
//   POST /api/finance/books/connect      {url}: Intuit's own page, where someone who may connect the company says yes
//   GET  /auth/quickbooks                Intuit sends them back here
//   POST /api/finance/books/disconnect   gives the keys back to Intuit and forgets them
//
// This file only reads, by our own rule: Intuit has no read-only permission, so read() below is its only call to QuickBooks
// and it can only GET the three things in READS: the Profit and Loss report, the Balance Sheet, for what is owed on WCF's credit
// cards (cardBalances, for worker/cards.ts), and the company's name. A test holds that line.
//
// Two connections, each with its own keys, row and Intuit server: "books" is WCF's real company, "practice" is one of
// Intuit's practice companies. books-post.ts is the only file that writes, and only to the one writesTo() names.
//
// Nothing QuickBooks says is saved. What leaves here is account names and monthly totals: never a bill, a payee, a donor or
// one payment. The connection's keys are in D1, encrypted (migrations/0010). The activity log gets connect and disconnect.

import { Hono } from "hono";
import type { Books, BooksAnswer, BooksRow } from "../src/lib/books";
import { open, randomToken, seal, sha256Hex } from "./crypto";
import { useMock } from "./data";
import { todayEt } from "./development";
import { handleSfError, needsProfile, requireAppWrite, requireSession, type C } from "./guard";
import { stripeBooksReady } from "./books-stripe";
import { apex } from "./salesforce";
import { audit, loadSession, now } from "./session";
import type { Env, StaffSession, Vars } from "./types";

const AUTHORIZE = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const API = { production: "https://quickbooks.api.intuit.com", sandbox: "https://sandbox-quickbooks.api.intuit.com" };
const READS = { profitAndLoss: "reports/ProfitAndLoss", balanceSheet: "reports/BalanceSheet", company: "companyinfo" } as const;
/** The two connections: which Intuit server, which saved row, and the page it is made on. */
export type Which = "books" | "practice";
const ABOUT = {
  books: { api: API.production, table: "quickbooks_link", page: "/finance/spending" },
  practice: { api: API.sandbox, table: "quickbooks_practice_link", page: "/finance/stripe" },
} as const;
const TIMEOUT_MS = 15_000;
/** The page's figures are kept in this Worker's memory this long, so moving around the page doesn't ask again. */
const FRESH_MS = 5 * 60_000;

/** lapsed: the connection no longer works and someone has to connect again. down: QuickBooks didn't answer. */
export class BooksError extends Error {
  constructor(readonly code: "lapsed" | "down", message: string) {
    super(message);
  }
}

const appKeys = (env: Env, w: Which) => (w === "books" ? { id: env.QBO_CLIENT_ID, secret: env.QBO_CLIENT_SECRET } : { id: env.QBO_TEST_CLIENT_ID, secret: env.QBO_TEST_CLIENT_SECRET });
export const booksConfigured = (env: Env, w: Which): boolean => Boolean(appKeys(env, w).id && appKeys(env, w).secret);

/**
 * Which company Stripe entries go to (books-post.ts), or null for none. BOOKS_WRITE is "practice", or "real" for WCF's real
 * books (Seth's separate yes, Dec 28 2026). The real books take Stripe's live payments only, never its test ones.
 */
export function writesTo(env: Env): Which | null {
  const w = env.BOOKS_WRITE === "practice" ? "practice" : env.BOOKS_WRITE === "real" ? "books" : null;
  if (!w || !booksConfigured(env, w) || !stripeBooksReady(env)) return null;
  return w === "books" && !env.BOOKS_STRIPE_KEY!.startsWith("rk_live_") ? null : w;
}
export const serverOf = (w: Which): string => ABOUT[w].api;

// ── the connection ───────────────────────────────────────────────────────────

interface Link { company_id: string; company_name: string; access_enc: string; refresh_enc: string; access_until: number; lapsed: number }
/**
 * The saved connection. QuickBooks' number for the company is kept encrypted like the keys (Intuit's security rules ask for
 * it). A row from before that still holds the number itself, until its keys are next renewed.
 */
async function link(env: Env, w: Which): Promise<Link | null> {
  const l = await env.DB.prepare(`SELECT company_id, company_name, access_enc, refresh_enc, access_until, lapsed FROM ${ABOUT[w].table} WHERE id = 1`).first<Link>();
  if (!l || /^\d{5,25}$/.test(l.company_id)) return l;
  // Unreadable only if the app's own key for it changed. The keys are then unreadable too, so someone has to connect again.
  return open(env.TOKEN_ENC_KEY, l.company_id).then((company_id) => ({ ...l, company_id }), () => ({ ...l, company_id: "", lapsed: 1 }));
}

/** Which company the app is connected to, for the page about Stripe entries. Never its keys. */
export async function connectedTo(env: Env, w: Which): Promise<{ id: string; name: string; lapsed: boolean } | null> {
  const l = await link(env, w);
  return l && { id: l.company_id, name: l.company_name, lapsed: l.lapsed === 1 };
}

/** Intuit's own number for an answer, kept in the Worker's error log: Intuit's support asks for it when a call fails. */
export const tid = (res: Response): string => /^[\w-]{1,80}$/.exec(res.headers.get("intuit_tid") ?? "")?.[0] ?? "none";

interface Keys { access: string; refresh: string; accessFor: number }
const basic = (env: Env, w: Which) => `Basic ${btoa(`${appKeys(env, w).id}:${appKeys(env, w).secret}`)}`;

/** One call to Intuit's sign-in server. */
async function keysFor(env: Env, w: Which, form: Record<string, string>): Promise<Keys> {
  let res: Response;
  try {
    res = await fetch(TOKEN, {
      method: "POST", headers: { Authorization: basic(env, w), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new BooksError("down", e instanceof Error ? e.name : "no answer");
  }
  const o = obj(await res.json().catch(() => null));
  // 400 invalid_grant: the key was used up, revoked or left alone too long. 401: the app's own keys were changed.
  if (res.status === 400 || res.status === 401) throw new BooksError("lapsed", `sign-in ${res.status}, intuit_tid ${tid(res)}`);
  if (!res.ok || typeof o.access_token !== "string" || typeof o.refresh_token !== "string" || !o.access_token || !o.refresh_token) throw new BooksError("down", `sign-in ${res.status}, intuit_tid ${tid(res)}`);
  return { access: o.access_token, refresh: o.refresh_token, accessFor: typeof o.expires_in === "number" && o.expires_in > 120 ? Math.min(o.expires_in, 3600) : 600 };
}

/** A kept key, readable again. If the app's own key for them has changed they can't be, so someone has to connect again. */
async function unsealed(env: Env, sealed: string): Promise<string> {
  try {
    return await open(env.TOKEN_ENC_KEY, sealed);
  } catch {
    throw new BooksError("lapsed", "keys unreadable");
  }
}

const RENEW_S = 20;
/**
 * A key that works now. Intuit replaces the refresh key as it is used and the newest one must be kept, so only one request
 * at a time may swap them: the rest wait for what it saves.
 */
export async function accessKey(env: Env, w: Which, stale?: string): Promise<{ key: string; company: string }> {
  for (let i = 0; i < 25; i++) {
    const l = await link(env, w);
    if (!l || l.lapsed) throw new BooksError("lapsed", "not connected");
    const key = await unsealed(env, l.access_enc);
    if (l.access_until > now() + 60 && key !== stale) return { key, company: l.company_id };
    const mine = await env.DB.prepare(`UPDATE ${ABOUT[w].table} SET renewing_until = ? WHERE id = 1 AND renewing_until < ? AND refresh_enc = ? RETURNING id`)
      .bind(now() + RENEW_S, now(), l.refresh_enc).first();
    if (mine) {
      try {
        const k = await keysFor(env, w, { grant_type: "refresh_token", refresh_token: await unsealed(env, l.refresh_enc) });
        await env.DB.prepare(`UPDATE ${ABOUT[w].table} SET company_id = ?, access_enc = ?, refresh_enc = ?, access_until = ?, renewing_until = 0 WHERE id = 1 AND refresh_enc = ?`)
          .bind(await seal(env.TOKEN_ENC_KEY, l.company_id), await seal(env.TOKEN_ENC_KEY, k.access), await seal(env.TOKEN_ENC_KEY, k.refresh), now() + k.accessFor, l.refresh_enc).run();
        return { key: k.access, company: l.company_id };
      } catch (e) {
        await env.DB.prepare(`UPDATE ${ABOUT[w].table} SET renewing_until = 0, lapsed = ? WHERE id = 1 AND refresh_enc = ?`)
          .bind(e instanceof BooksError && e.code === "lapsed" ? 1 : 0, l.refresh_enc).run();
        throw e;
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new BooksError("down", "keys busy");
}

/** The only call to QuickBooks itself: always GET, and only what READS names. */
async function read(w: Which, what: keyof typeof READS, key: string, company: string, params: Record<string, string> = {}): Promise<unknown> {
  const u = new URL(`${ABOUT[w].api}/v3/company/${encodeURIComponent(company)}/${READS[what]}${what === "company" ? `/${encodeURIComponent(company)}` : ""}`);
  for (const [k, v] of Object.entries({ ...params, minorversion: "75" })) u.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(u.href, { method: "GET", headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new BooksError("down", e instanceof Error ? e.name : "no answer");
  }
  if (res.status === 401 || res.status === 403) throw new BooksError("lapsed", `books ${res.status}, intuit_tid ${tid(res)}`);
  const body = res.ok ? await res.json().catch(() => null) : null;
  if (!body) throw new BooksError("down", `books ${res.status}, intuit_tid ${tid(res)}`);
  return body;
}

// ── shaping the report ───────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.map(obj) : []);
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const cents = (n: number) => Math.round(n * 100) / 100;
/** An amount as QuickBooks writes it: "1234.50", "-20.00", or nothing at all. */
function amount(x: unknown): number {
  const n = typeof x === "string" ? Number(x.replace(/,/g, "")) : typeof x === "number" ? x : 0;
  return Number.isFinite(n) ? cents(n) : 0;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Which month a column is for: from its own start date, or failing that its title ("Dec 1 - Dec 23 2026"). */
function monthOf(col: Obj): string | null {
  const start = list(col.MetaData).find((m) => m.Name === "StartDate")?.Value;
  if (typeof start === "string" && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(start)) return start.slice(0, 7);
  const t = /^([A-Za-z]{3})\b.*\b(20\d{2})$/.exec(text(col.ColTitle, 60));
  const m = t ? MONTHS.findIndex((x) => x.toLowerCase() === t[1].toLowerCase()) : -1;
  return m < 0 ? null : `${t![2]}-${String(m + 1).padStart(2, "0")}`;
}

const SPENDING = ["COGS", "Expenses", "OtherExpenses"], INCOME = ["Income", "OtherIncome"];
const TITLES: Record<string, string> = { "Cost of Goods Sold": "COGS", Expenses: "Expenses", Expense: "Expenses", "Other Expenses": "OtherExpenses", "Other Expense": "OtherExpenses", Income: "Income", "Other Income": "OtherIncome", "Net Income": "NetIncome" };
const cells = (row: unknown): Obj[] => list(obj(row).ColData);
const groupOf = (r: Obj): string => text(r.group, 40) || (TITLES[text(cells(r.Header)[0]?.value ?? cells(r.Summary)[0]?.value, 60)] ?? "");
/** An account's own name, without the number some books put in front of it. Spending accounts are numbered from 400 up, so a year stays: "2025 Gala" and "2026 Gala" are two accounts. */
const accountName = (x: unknown): string => text(x, 100).replace(/^[4-9]\d{2,6}(\.\d+)?\s*[·:-]?\s+(?=\S)/, "");

/** A row's amounts, one per column. An account with accounts under it uses QuickBooks' own total for the lot. */
function amounts(r: Obj, width: number): number[] {
  const own = cells(r.Summary).length ? cells(r.Summary) : cells(r).length ? cells(r) : null;
  if (own) return Array.from({ length: width }, (_, i) => amount(own[i]?.value));
  const head = cells(r.Header), kids = list(obj(r.Rows).Row).map((k) => amounts(k, width));
  return Array.from({ length: width }, (_, i) => cents(amount(head[i]?.value) + kids.reduce((s, k) => s + k[i], 0)));
}

export type Shaped = Pick<Books, "basis" | "spent" | "income" | "addsUp">;
/** QuickBooks' Profit and Loss by month: spending by account, income in all, and whether the two leave what it says is left. */
export function shapeReport(x: unknown): Shaped {
  const r = obj(x), cols = list(obj(r.Columns).Column).slice(0, 60), months = cols.map(monthOf);
  const spent = new Map<string, BooksRow>(), income = new Map<string, number>(), left = new Map<string, number>();
  const each = (row: Obj, add: (month: string, n: number) => void) => amounts(row, cols.length).forEach((n, i) => { const m = months[i]; if (m && n !== 0) add(m, n); });
  for (const g of list(obj(r.Rows).Row)) {
    const group = groupOf(g);
    if (INCOME.includes(group)) each(g, (m, n) => income.set(m, cents((income.get(m) ?? 0) + n)));
    if (group === "NetIncome") each(g, (m, n) => left.set(m, n));
    if (!SPENDING.includes(group)) continue;
    for (const a of list(obj(g.Rows).Row).slice(0, 500)) {
      const name = accountName((cells(a.Header)[0] ?? cells(a)[0])?.value) || "No name";
      each(a, (month, n) => { const k = `${name}|${month}`; spent.set(k, { month, name, amount: cents((spent.get(k)?.amount ?? 0) + n) }); });
    }
  }
  const rows = [...spent.values()], known = [...new Set(months)].filter((m) => m !== null);
  const addsUp = known.every((m) => Math.abs((income.get(m) ?? 0) - rows.reduce((s, a) => (a.month === m ? s + a.amount : s), 0) - (left.get(m) ?? 0)) < 0.02);
  const basis = text(obj(r.Header).ReportBasis, 20).toLowerCase();
  return { basis: basis === "cash" || basis === "accrual" ? basis : null, spent: rows, income: [...income].map(([month, n]) => ({ month, amount: n })), addsUp };
}

// ── reading ──────────────────────────────────────────────────────────────────

let kept: { company: string; today: string; until: number; books: Books } | null = null;
const keptCards = new Map<string, { until: number; accounts: CardAccount[] }>();
/** Tests, and a new or ended connection: forget the figures in memory. */
export function forgetBooks(): void {
  kept = null;
  keptCards.clear();
}

/** One report from WCF's books. */
async function report(env: Env, what: "profitAndLoss" | "balanceSheet", params: Record<string, string>, stale?: string): Promise<unknown> {
  const { key, company } = await accessKey(env, "books", stale);
  try {
    return await read("books", what, key, company, params);
  } catch (e) {
    // A key can stop working before its hour is up. Swap it once; if that doesn't help, someone has to connect again.
    if (stale || !(e instanceof BooksError) || e.code !== "lapsed") throw e;
    return report(env, what, params, key);
  }
}

async function readBooks(env: Env, l: Link, today: string): Promise<Books> {
  if (kept && kept.company === l.company_id && kept.today === today && kept.until > Date.now()) return kept.books;
  const from = `${Number(today.slice(0, 4)) - 1}-01-01`;
  const books: Books = { company: l.company_name, asOf: new Date().toISOString(), today, from, ...shapeReport(await report(env, "profitAndLoss", { start_date: from, end_date: today, summarize_column_by: "Month" })) };
  kept = { company: l.company_id, today, until: Date.now() + FRESH_MS, books };
  return books;
}

export interface CardAccount { name: string; balance: number }
/** The credit card accounts on a Balance Sheet, wherever they sit in it. Nothing else on the report is looked at. */
export function shapeCards(x: unknown): CardAccount[] {
  const out: CardAccount[] = [];
  const walk = (rows: unknown, inCards: boolean, deep: number): void => {
    for (const r of list(obj(rows).Row).slice(0, 500)) {
      const head = text(cells(r.Header)[0]?.value, 100), own = cells(r), cardRows = inCards || groupOf(r) === "CreditCards" || /^credit cards?$/i.test(head);
      if (inCards && own.length > 1) out.push({ name: text(own[0].value, 100), balance: amount(own[own.length - 1].value) });
      else if (deep < 10) walk(r.Rows, cardRows, deep + 1);
    }
  };
  walk(obj(x).Rows, false, 0);
  return out;
}

/**
 * What the books say was owed on WCF's credit cards at the end of each of these days, or why there is no answer. The accounts' names
 * and balances only, for worker/cards.ts, which has asked Salesforce who may see them.
 */
export async function cardBalances(env: Env, days: string[]): Promise<Map<string, CardAccount[]> | "off" | "lapsed" | "down"> {
  const l = booksConfigured(env, "books") ? await link(env, "books") : null;
  if (!l) return "off";
  if (l.lapsed) return "lapsed";
  const out = new Map<string, CardAccount[]>();
  try {
    for (const day of new Set(days)) {
      const k = `${l.company_id}|${day}`, had = keptCards.get(k);
      const accounts = had && had.until > Date.now() ? had.accounts : shapeCards(await report(env, "balanceSheet", { start_date: day, end_date: day }));
      if (keptCards.size > 50) keptCards.clear();
      keptCards.set(k, had && had.until > Date.now() ? had : { until: Date.now() + FRESH_MS, accounts });
      out.set(day, accounts);
    }
    return out;
  } catch (e) {
    if (!(e instanceof BooksError)) throw e;
    console.error("quickbooks", e.code, e.message);
    return e.code;
  }
}

// ── routes ───────────────────────────────────────────────────────────────────

/** Salesforce says who holds the Spending role. An Apex answer already carries it: WCF_AppTime's own-time call, for today. */
export async function holdsSpending(env: Env, s: StaffSession): Promise<boolean> {
  const today = todayEt();
  return obj(await apex<unknown>(env, s, "GET", "/mine", { from: today, to: today }, undefined, "/services/apexrest/wcfapptime/v1")).spendingAdmin === true;
}
const log = (c: C, s: StaffSession, action: string, outcome: "ok" | "denied" | "error", detail?: string) =>
  audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, outcome, detail });
/** What the activity log adds: only the practice connection needs telling apart. */
const noteOf = (w: Which) => (w === "practice" ? "practice" : undefined);
const callbackUrl = (c: C) => new URL("/auth/quickbooks", c.req.url).toString();

export const books = new Hono<{ Bindings: Env; Variables: Vars }>();
books.use("*", requireSession);
books.use("*", async (c, next) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return next();
  try {
    if (!(await holdsSpending(c.env, c.get("session")))) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});

books.get("/", async (c) => {
  if (useMock(c.env, c.req.url)) return c.json(mockAnswer());
  if (!booksConfigured(c.env, "books")) return c.json({ state: "off" } satisfies BooksAnswer);
  const l = await link(c.env, "books"), adds = writesTo(c.env) === "books" ? ({ adds: true } as const) : {};
  if (!l) return c.json({ state: "ready", ...adds } satisfies BooksAnswer);
  try {
    if (l.lapsed) throw new BooksError("lapsed", "lapsed");
    return c.json({ state: "ok", books: await readBooks(c.env, l, todayEt()), ...adds } satisfies BooksAnswer);
  } catch (e) {
    if (!(e instanceof BooksError)) throw e;
    console.error("quickbooks", e.code, e.message);
    return c.json({ state: e.code, company: l.company_name, ...adds } satisfies BooksAnswer);
  }
});

books.post("/connect", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url)) { mockOn = true; return c.json({ url: "/finance/spending" }); }
  return connect(c, "books");
});

books.post("/disconnect", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url)) { mockOn = false; return c.json({ ok: true }); }
  await disconnect(c, "books");
  return c.json({ ok: true });
});

/** Intuit's own page for one of the two connections. Behind the Spending role on both pages that offer it. */
export async function connect(c: C, w: Which): Promise<Response> {
  if (!booksConfigured(c.env, w)) return c.json({ error: "not_set_up" }, 409);
  const state = randomToken(), s = c.get("session");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM quickbooks_states WHERE session_hash = ? OR created_at < ?").bind(s.idHash, now() - 600),
    c.env.DB.prepare("INSERT INTO quickbooks_states (state_hash, session_hash, created_at, link) VALUES (?, ?, ?, ?)").bind(await sha256Hex(state), s.idHash, now(), w),
  ]);
  const u = new URL(AUTHORIZE);
  u.search = new URLSearchParams({ client_id: appKeys(c.env, w).id!, response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: callbackUrl(c), state }).toString();
  return c.json({ url: u.href });
}

export async function disconnect(c: C, w: Which): Promise<void> {
  const l = await link(c.env, w);
  if (w === "books") forgetBooks();
  if (!l) return;
  // Forget the keys here first: whatever Intuit answers, this app can no longer reach the books.
  await c.env.DB.prepare(`DELETE FROM ${ABOUT[w].table} WHERE id = 1`).run();
  await giveBack(c.env, w, l.refresh_enc);
  await log(c, c.get("session"), "quickbooks.disconnect", "ok", noteOf(w));
}

/** Tells Intuit the keys are finished with. If it doesn't answer, they run out on their own. */
async function giveBack(env: Env, w: Which, sealed: string): Promise<void> {
  try {
    const token = await unsealed(env, sealed);
    await fetch(REVOKE, {
      method: "POST", headers: { Authorization: basic(env, w), Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ token }), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    console.error("quickbooks", "revoke");
  }
}

/** Intuit's answer. The same signed-in browser that asked, the one-time value, and the role again, before any key is kept. */
export async function quickbooksCallback(c: C): Promise<Response> {
  let w: Which = "books"; // until the one-time value says which was asked for
  const back = (said: string) => c.redirect(`${ABOUT[w].page}?quickbooks=${said}`, 302);
  const signedIn = await loadSession(c);
  if (!signedIn.ok || needsProfile(c.env, signedIn.session)) return c.redirect("/login?error=expired", 302);
  const s = signedIn.session, q = (k: string) => c.req.query(k) ?? "";
  if (useMock(c.env, c.req.url)) return back("failed");
  const state = q("state"), code = q("code"), company = q("realmId");
  const asked = state && state.length <= 100
    ? await c.env.DB.prepare("DELETE FROM quickbooks_states WHERE state_hash = ? RETURNING session_hash, created_at, link").bind(await sha256Hex(state)).first<{ session_hash: string; created_at: number; link: string }>()
    : null;
  if (asked?.link === "practice") w = "practice";
  if (!asked || asked.session_hash !== s.idHash || now() - asked.created_at > 600) return back("expired");
  if (q("error")) return back("cancelled");
  if (!booksConfigured(c.env, w) || !code || code.length > 2000 || !/^\d{5,25}$/.test(company)) return back("failed");
  try {
    if (!(await holdsSpending(c.env, s))) {
      await log(c, s, "quickbooks.connect", "denied", noteOf(w));
      return back("failed");
    }
    const k = await keysFor(c.env, w, { grant_type: "authorization_code", code, redirect_uri: callbackUrl(c) });
    const name = text(obj(obj(await read(w, "company", k.access, company)).CompanyInfo).CompanyName, 100) || "Your QuickBooks company";
    await c.env.DB.prepare(
      `INSERT INTO ${ABOUT[w].table} (id, company_id, company_name, access_enc, refresh_enc, access_until, connected_at) VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET company_id = excluded.company_id, company_name = excluded.company_name, access_enc = excluded.access_enc,
         refresh_enc = excluded.refresh_enc, access_until = excluded.access_until, connected_at = excluded.connected_at, renewing_until = 0, lapsed = 0`,
    ).bind(await seal(c.env.TOKEN_ENC_KEY, company), name, await seal(c.env.TOKEN_ENC_KEY, k.access), await seal(c.env.TOKEN_ENC_KEY, k.refresh), now() + k.accessFor, now()).run();
    if (w === "books") forgetBooks();
    await log(c, s, "quickbooks.connect", "ok", noteOf(w));
    return back("connected");
  } catch (e) {
    if (e instanceof BooksError) console.error("quickbooks", "connect", e.code, e.message);
    await log(c, s, "quickbooks.connect", "error", [noteOf(w), e instanceof BooksError ? e.code : "error"].filter(Boolean).join(" "));
    return back("failed");
  }
}

// ── sample data (localhost only; every figure and account here is made up) ───

let mockOn = true;
function mockAnswer(): BooksAnswer {
  if (!mockOn) return { state: "ready" };
  const today = todayEt(), y = Number(today.slice(0, 4)), last = Number(today.slice(5, 7));
  const spent: BooksRow[] = [], income: Books["income"] = [];
  const names: [string, (i: number, m: number) => number][] = [
    ["Pay and payroll taxes", () => 2100], ["Contract trainers", (i) => 640 + ((i * 7) % 5) * 60], ["Event costs", (_, m) => (m === 4 ? 3900 : m === 10 ? 2800 : m === 3 || m === 9 ? 600 : 0)],
    ["Dog food and gear", (i) => 310 + ((i * 3) % 4) * 45], ["Vet care", (i) => ((i * 5) % 7) * 95], ["Insurance", (_, m) => (m % 3 === 1 ? 780 : 0)], ["Office and software", () => 185],
    ["Accounting and legal", (_, m) => (m === 2 ? 1500 : 150)], ["Travel", (i) => ((i * 3) % 5) * 70], ["Printing and mail", (_, m) => (m >= 10 ? 420 : 60)], ["Bank and card fees", (i) => 48 + (i % 3) * 6.5],
    ["Uncategorized Expense", (i) => (i > 12 && i % 3 === 0 ? 260 + i * 10 : 0)],
  ];
  for (let i = 0; i < 12 + last; i++) {
    const m = (i % 12) + 1, month = `${y - 1 + Math.floor(i / 12)}-${String(m).padStart(2, "0")}`;
    // The books run behind, so the newest month is only partly in, as in real life.
    const part = (i < 12 ? 0.8 : 1) * (i === 11 + last ? 0.2 : 1);
    for (const [name, f] of names) { const n = cents(f(i, m) * part); if (n) spent.push({ month, name, amount: n }); }
    income.push({ month, amount: cents((m === 4 ? 13600 : m === 10 ? 10100 : m === 9 ? 13900 : 3900 + ((i * 11) % 6) * 540) * part) });
  }
  return { state: "ok", books: { company: "Sample Company", asOf: new Date().toISOString(), today, from: `${y - 1}-01-01`, basis: "cash", spent, income, addsUp: true } };
}
