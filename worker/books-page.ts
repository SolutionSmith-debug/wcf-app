// Stripe to QuickBooks, part 4: when it runs, and the page about it (Finances, "Stripe to QuickBooks"). Spending role only.
// PRACTICE ONLY: books-post.ts decides that, and everything here is closed while it is off.
//
//   GET  /api/finance/stripe        how far the books are, the last run, and the payments nobody could place
//   POST /api/finance/stripe/run    puts in the days that are over now, instead of waiting for tonight
//   POST /api/finance/stripe/done   {day, payment}: someone has sorted that payment in QuickBooks, so take it off the list
//   POST /api/finance/stripe/connect, /disconnect   the practice company's own connection (quickbooks.ts)
//
// It runs by itself once a day. D1 keeps days, Stripe's ids and reasons, never an amount or a name.

import { Hono } from "hono";
import type { LastRun, StripeBooks, Trouble } from "../src/lib/stripe-books";
import { booksWriteOn, PostError, runBooks, type Run } from "./books-post";
import { StripeReadError } from "./books-stripe";
import { getState, setState } from "./chat";
import { useMock } from "./data";
import { todayEt } from "./development";
import { handleSfError, jsonObject, requireAppWrite, requireSession } from "./guard";
import { accessKey, BooksError, connect, connectedTo, disconnect, holdsSpending } from "./quickbooks";
import { audit, now } from "./session";
import type { Env, Vars } from "./types";

const LAST = "books_last:";
const LOCK = "books_running";
/** A run that died without letting go is forgotten after this long. */
const LOCK_S = 10 * 60;

/** One run at a time. Two at once would still make each entry once, but one of them would say it had stopped. */
async function take(env: Env): Promise<boolean> {
  const t = now();
  return (await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?1, '1', ?2) ON CONFLICT (key) DO UPDATE SET value = '1', updated_at = ?2 WHERE value = '0' OR updated_at < ?3 RETURNING key")
    .bind(LOCK, t, t - LOCK_S).first()) !== null;
}

/** QuickBooks can turn a key down before its hour is up: swap it once and go on from the day it had reached. */
async function runOnce(env: Env): Promise<Run> {
  const a = await accessKey(env, "practice");
  try {
    return await runBooks(env, a);
  } catch (e) {
    if (!(e instanceof PostError) || e.code !== "key") throw e;
    return runBooks(env, await accessKey(env, "practice", a.key));
  }
}

function troubleOf(e: unknown): Trouble {
  if (e instanceof StripeReadError) return "stripe";
  if (e instanceof BooksError) return e.code === "lapsed" ? "lapsed" : "quickbooks";
  if (e instanceof PostError) return e.code === "setup" ? "setup" : e.code === "key" ? "lapsed" : "quickbooks";
  throw e;
}

const daysIn = async (env: Env, company: string): Promise<number> =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM books_entries WHERE company_id = ? AND kind = 'day'").bind(company).first<{ n: number }>())!.n;

/** Runs, and keeps what happened for the page. False = another run is still going. */
async function runNow(env: Env, company: string): Promise<LastRun | false> {
  if (!(await take(env))) return false;
  try {
    const before = await daysIn(env, company);
    const last: LastRun = { at: new Date().toISOString(), added: 0, stopped: null, trouble: null, agrees: null };
    try {
      const run = await runOnce(env);
      Object.assign(last, { stopped: run.stopped, agrees: run.difference === null ? null : run.difference === 0 });
    } catch (e) {
      last.trouble = troubleOf(e);
      console.error("books", last.trouble, e instanceof Error ? e.message : "");
    }
    // Counted from what was kept, because a run can add days and then not finish.
    last.added = (await daysIn(env, company)) - before;
    await setState(env, LAST + company, JSON.stringify(last));
    return last;
  } finally {
    await setState(env, LOCK, "0");
  }
}

/** The daily run. Quiet while it is off or nobody has connected QuickBooks. */
export async function booksDaily(env: Env): Promise<void> {
  if (!booksWriteOn(env)) return;
  const to = await connectedTo(env, "practice");
  if (to && !to.lapsed) await runNow(env, to.id);
}

async function page(env: Env): Promise<StripeBooks> {
  if (!booksWriteOn(env)) return { state: "off" };
  const to = await connectedTo(env, "practice");
  if (!to || to.lapsed) return { state: "connect", lapsed: Boolean(to) };
  const [last, through, left] = await Promise.all([
    getState(env, LAST + to.id),
    env.DB.prepare("SELECT MAX(ref) AS day FROM books_entries WHERE company_id = ? AND kind = 'day'").bind(to.id).first<{ day: string | null }>(),
    env.DB.prepare("SELECT day, payment, why FROM books_unsorted WHERE company_id = ? AND done_at IS NULL ORDER BY day, payment LIMIT 500").bind(to.id).all<{ day: string; payment: string; why: string }>(),
  ]);
  return {
    state: "on", company: to.name, last: last ? (JSON.parse(last.value) as LastRun) : null, through: through?.day ?? null, unsorted: left.results,
    stripe: `https://dashboard.stripe.com/${env.BOOKS_STRIPE_KEY!.startsWith("rk_test_") ? "test/" : ""}payments/`,
  };
}

export const stripeBooks = new Hono<{ Bindings: Env; Variables: Vars }>();
stripeBooks.use("*", requireSession);
stripeBooks.use("*", async (c, next) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return next();
  try {
    if (!(await holdsSpending(c.env, c.get("session")))) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});

stripeBooks.get("/", async (c) => c.json(useMock(c.env, c.req.url) ? mockPage() : await page(c.env)));

stripeBooks.post("/run", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url)) { mockRan = new Date().toISOString(); return c.json(mockPage()); }
  const to = booksWriteOn(c.env) ? await connectedTo(c.env, "practice") : null;
  if (!to || to.lapsed) return c.json({ error: "not_set_up" }, 409);
  const ran = await runNow(c.env, to.id);
  if (!ran) return c.json({ error: "busy" }, 409);
  const s = c.get("session");
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "books.run", outcome: ran.trouble ? "error" : "ok", detail: ran.trouble ?? undefined });
  return c.json(await page(c.env));
});

stripeBooks.post("/done", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const day = b?.day, payment = b?.payment;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof payment !== "string" || !/^[a-z]{2}_[A-Za-z0-9]{1,100}$/.test(payment)) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) { mockDone.add(payment); return c.json(mockPage()); }
  const to = booksWriteOn(c.env) ? await connectedTo(c.env, "practice") : null;
  if (!to) return c.json({ error: "not_set_up" }, 409);
  const hit = await c.env.DB.prepare("UPDATE books_unsorted SET done_at = ? WHERE company_id = ? AND day = ? AND payment = ? AND done_at IS NULL RETURNING payment").bind(now(), to.id, day, payment).first();
  if (!hit) return c.json({ error: "not_found" }, 404);
  const s = c.get("session");
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "books.sorted", outcome: "ok" });
  return c.json(await page(c.env));
});

stripeBooks.post("/connect", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url)) { mockOn = true; return c.json({ url: "/finance/stripe" }); }
  return booksWriteOn(c.env) ? connect(c, "practice") : c.json({ error: "not_set_up" }, 409);
});

stripeBooks.post("/disconnect", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url)) { mockOn = false; return c.json(mockPage()); }
  await disconnect(c, "practice");
  return c.json(await page(c.env));
});

// ── sample data (localhost only; every payment here is made up) ──────────────

let mockOn = true;
let mockRan: string | null = null;
const mockDone = new Set<string>();
function mockPage(): StripeBooks {
  if (!mockOn) return { state: "connect", lapsed: false };
  const ago = (n: number) => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const left = [
    { day: ago(9), payment: "ch_sample1", why: "A ticket and a gift in one payment" }, { day: ago(6), payment: "ch_sample2", why: "It has no description" },
    { day: ago(2), payment: "ch_sample3", why: "Form 99 isn't on the list of paid forms" },
  ];
  return {
    state: "on", company: "Sample Company", through: ago(1), stripe: "https://dashboard.stripe.com/test/payments/", unsorted: left.filter((x) => !mockDone.has(x.payment)),
    last: { at: mockRan ?? `${todayEt()}T09:00:00.000Z`, added: mockRan ? 0 : 1, stopped: null, trouble: null, agrees: true },
  };
}
