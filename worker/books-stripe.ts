// Stripe to QuickBooks, part 2: reading WCF's Stripe account. GET only, with a restricted key that WCF limits to reading
// (an ordinary secret key is refused). Who paid is never kept or passed on: only amounts, dates, ids and the marks that say
// what a payment was for (worker/books-sort.ts).

import { sortPayment, type Line, type Marks, type Sorted } from "./books-sort";
import type { Env } from "./types";

const API = "https://api.stripe.com/v1/";
const VERSION = "2026-12-16.endive";
const PAGES = 40;

export class StripeReadError extends Error {}

/** A restricted key only: Stripe itself then refuses anything WCF didn't tick. */
export const stripeBooksReady = (env: Env): boolean => /^rk_(test|live)_[A-Za-z0-9]{10,250}$/.test(env.BOOKS_STRIPE_KEY ?? "");

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const idOf = (x: unknown): string => str(typeof x === "string" ? x : obj(x).id);
const cents = (x: unknown): number => (typeof x === "number" ? x : NaN);

async function get(env: Env, path: string, params: Record<string, string> = {}): Promise<Obj> {
  if (!stripeBooksReady(env)) throw new StripeReadError("no key");
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(u.href, { method: "GET", headers: { Authorization: `Bearer ${env.BOOKS_STRIPE_KEY}`, "Stripe-Version": VERSION }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new StripeReadError(e instanceof Error ? e.name : "no answer");
  }
  const body = obj(await res.json().catch(() => null));
  if (!res.ok || !Object.keys(body).length) throw new StripeReadError(`${path.split("/")[0]} ${res.status}`);
  return body;
}

const none = (): Marks => ({ createdBy: [], appDraft: false, texts: [] });
function marksOn(x: unknown, into: Marks): Marks {
  const o = obj(x), meta = obj(o.metadata), text = str(o.description).trim().slice(0, 300);
  if (str(meta.created_by)) into.createdBy.push(str(meta.created_by).slice(0, 300));
  if (str(meta.app_draft)) into.appDraft = true;
  if (text) into.texts.push(text);
  return into;
}

/**
 * What a charge was for. A monthly payment's own charge only says "Subscription update", so a charge that can't be placed is
 * looked up further: its payment, then the invoice behind it, which carries what the form wrote on the subscription.
 */
async function sortCharge(env: Env, charge: Obj): Promise<Sorted> {
  const marks = marksOn(charge, none());
  let sorted = sortPayment(marks);
  const intent = idOf(charge.payment_intent);
  if (sorted.kind !== "unsorted" || !/^pi_[A-Za-z0-9]+$/.test(intent)) return sorted;
  sorted = sortPayment(marksOn(await get(env, `payment_intents/${intent}`), marks));
  if (sorted.kind !== "unsorted") return sorted;
  const paid = await get(env, "invoice_payments", { "payment[type]": "payment_intent", "payment[payment_intent]": intent, limit: "1", "expand[]": "data.invoice" });
  const invoice = obj(obj((Array.isArray(paid.data) ? paid.data : [])[0]).invoice);
  if (!Object.keys(invoice).length) return sorted;
  marksOn(invoice, marks);
  marksOn(obj(obj(invoice.parent).subscription_details), marks);
  const lines = obj(invoice.lines).data;
  for (const l of Array.isArray(lines) ? lines.slice(0, 20) : []) marksOn(l, marks);
  return sortPayment(marks);
}

/** The charge behind a balance line: itself, or the one a refund or dispute is about. Null = there isn't one. */
async function chargeOf(env: Env, source: Obj): Promise<Obj | null> {
  if (source.object === "charge") return source;
  const id = source.object === "refund" || source.object === "dispute" ? idOf(source.charge) : "";
  return /^(ch|py)_[A-Za-z0-9]+$/.test(id) ? get(env, `charges/${id}`) : null;
}

const WITH_PAYMENT = ["charge", "payment", "refund", "payment_refund", "payment_failure_refund", "refund_failure", "payment_reversal", "adjustment"];

/** Every line of the Stripe balance since a moment, oldest first, each payment already sorted. */
export async function readLines(env: Env, since: number): Promise<Line[]> {
  const raw: Obj[] = [];
  for (let page = 0, after = ""; ; page++) {
    if (page === PAGES) throw new StripeReadError("too many lines");
    const got = await get(env, "balance_transactions", { "created[gte]": String(since), limit: "100", "expand[]": "data.source", ...(after ? { starting_after: after } : {}) });
    const rows = Array.isArray(got.data) ? got.data.map(obj) : null;
    if (!rows) throw new StripeReadError("unexpected answer");
    raw.push(...rows);
    if (got.has_more !== true) break;
    after = str(rows.at(-1)?.id);
    if (!after) throw new StripeReadError("unexpected answer");
  }
  const seen = new Map<string, Sorted>(), out: Line[] = [];
  for (const r of raw.reverse()) {
    const id = str(r.id), type = str(r.type);
    if (!/^txn_[A-Za-z0-9_]+$/.test(id) || !type || typeof r.created !== "number") throw new StripeReadError("unexpected answer");
    const charge = WITH_PAYMENT.includes(type) ? await chargeOf(env, obj(r.source)) : null;
    let payment: Line["payment"] = null;
    if (charge) {
      const cid = idOf(charge);
      if (!seen.has(cid)) seen.set(cid, await sortCharge(env, charge));
      payment = { id: cid, sorted: seen.get(cid)! };
    }
    out.push({ id, type, created: r.created, amount: cents(r.amount), fee: cents(r.fee), net: cents(r.net), currency: str(r.currency), payment });
  }
  return out;
}

/** What Stripe is holding for WCF now, in cents: ready to pay out, and still settling. */
export async function readBalance(env: Env): Promise<number> {
  const b = await get(env, "balance");
  const usd = (x: unknown) => (Array.isArray(x) ? x.map(obj) : []).filter((a) => a.currency === "usd").reduce((s, a) => s + cents(a.amount), 0);
  const all = usd(b.available) + usd(b.pending);
  if (!Number.isSafeInteger(all)) throw new StripeReadError("unexpected answer");
  return all;
}
