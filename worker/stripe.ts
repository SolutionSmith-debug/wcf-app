// Stripe Checkout for the application fee. The card page is Stripe's own: no card details ever
// reach this app. Stripe is told the fee's name and amount and our draft's id, nothing about the person.

import type { Env } from "./types";

const API = "https://api.stripe.com/v1/checkout/sessions";
const VERSION = "2026-12-16.endive";

export interface Checkout {
  id: string;
  status: "open" | "complete" | "expired";
  paid: boolean;
  /** Where the person pays. Only while open. */
  url: string | null;
  cents: number;
  usd: boolean;
  live: boolean;
  reference: string | null;
  charge: string | null;
  email: string | null;
}
export interface NewCheckout { lines: { name: string; cents: number }[]; reference: string; backUrl: string; stopUrl: string; onceKey: string }

export interface Payments {
  create(p: NewCheckout): Promise<Checkout>;
  get(id: string): Promise<Checkout>;
  /** Close the card page so it can't be paid any more. False = too late, it is already paid or closed. */
  expire(id: string): Promise<boolean>;
  live: boolean;
}

export class StripeError extends Error {}

const isLive = (env: Env) => env.STRIPE_LIVE === "1";
/** A live key only counts where live charges were switched on, and a test key only where they weren't. */
export const stripeReady = (env: Env): boolean => new RegExp(`^(sk|rk)_${isLive(env) ? "live" : "test"}_`).test(env.STRIPE_KEY ?? "");
export const isCheckoutId = (x: unknown): x is string => typeof x === "string" && /^cs_[A-Za-z0-9_]{10,250}$/.test(x);

function clean(x: unknown): Checkout {
  const s = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (!isCheckoutId(s.id) || (s.status !== "open" && s.status !== "complete" && s.status !== "expired")) throw new StripeError("unexpected answer");
  const intent = (s.payment_intent && typeof s.payment_intent === "object" ? s.payment_intent : {}) as Record<string, unknown>;
  const who = (s.customer_details && typeof s.customer_details === "object" ? s.customer_details : {}) as Record<string, unknown>;
  let url: string | null = null;
  if (typeof s.url === "string") {
    const u = new URL(s.url);
    if (u.protocol === "https:" && u.hostname.endsWith(".stripe.com")) url = u.href;
  }
  return {
    id: s.id, status: s.status, paid: s.payment_status === "paid", url,
    cents: typeof s.amount_total === "number" ? s.amount_total : -1, usd: s.currency === "usd", live: s.livemode === true,
    reference: typeof s.client_reference_id === "string" ? s.client_reference_id : null,
    charge: typeof intent.latest_charge === "string" ? intent.latest_charge : null,
    email: typeof who.email === "string" && who.email.length <= 80 ? who.email : null,
  };
}

export function stripe(env: Env): Payments {
  const call = async (url: string, form?: URLSearchParams, onceKey?: string) => {
    const res = await fetch(url, {
      method: form ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${env.STRIPE_KEY}`, "Stripe-Version": VERSION,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(onceKey ? { "Idempotency-Key": onceKey } : {}),
      },
      body: form?.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => null)) as unknown };
  };
  const must = (r: { ok: boolean; status: number; body: unknown }) => {
    if (r.ok) return clean(r.body);
    const code = (r.body as { error?: { type?: unknown } } | null)?.error?.type;
    throw new StripeError(`${r.status} ${typeof code === "string" ? code : ""}`);
  };
  return {
    live: isLive(env),
    async create(p) {
      const f = new URLSearchParams({ mode: "payment", submit_type: "pay", success_url: p.backUrl, cancel_url: p.stopUrl, client_reference_id: p.reference, "payment_intent_data[metadata][app_draft]": p.reference,
        // Cards only (Seth, Dec 28 2026), so a payment works or fails at once. Apple Pay and Google Pay pay with a card and stay; Link can pay from a bank account, so it goes.
        // This API version refuses payment_method_types (Stripe's changelog, Sept 30 2026): this is what replaced it.
        "allowed_payment_method_types[0]": "card", "wallet_options[link][display]": "never" });
      p.lines.forEach((l, i) => {
        f.set(`line_items[${i}][quantity]`, "1");
        f.set(`line_items[${i}][price_data][currency]`, "usd");
        f.set(`line_items[${i}][price_data][unit_amount]`, String(l.cents));
        f.set(`line_items[${i}][price_data][product_data][name]`, l.name);
      });
      return must(await call(API, f, p.onceKey));
    },
    get: async (id) => must(await call(`${API}/${encodeURIComponent(id)}?expand[]=payment_intent`)),
    expire: async (id) => (await call(`${API}/${encodeURIComponent(id)}/expire`, new URLSearchParams())).ok,
  };
}
