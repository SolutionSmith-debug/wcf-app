// Finances, "Card statements" (Seth, Dec 29 2026): the totals of WCF's monthly credit card statements, what is owed and when it is
// due. The Spending role only, which Salesforce checks on every call (WCF_AppCards).
//
//   GET  /api/finance/cards               every statement, newest first
//   GET  /api/finance/cards/books         what QuickBooks says was owed on the newest closing dates, or why there is none
//   POST /api/finance/cards               add a statement, or change one (X-WCF-Save: the key of this press)
//   POST /api/finance/cards/:id/paid      {on, amount, seen}: someone paid it. Both null: that was a mistake
//   POST /api/finance/cards/:id/remove    {seen}: added by mistake
//
// It records what people did: nothing here pays, or talks to a card company or a mailbox. The statement itself is read in the
// person's browser and never sent here, only the totals they checked. Every charge is already in QuickBooks, so none of this is added
// to spending. Totals are kept in Salesforce only. What QuickBooks says is shown and never saved. The activity log gets the step and
// the record, never an amount. Never an agent tool, no export.

import { Hono } from "hono";
import {
  CARD_NAME_MAX, DUE_WITHIN, FIGURES, MOST, booksBalance, toCompare, type CardBooks, type CardList, type Figure, type Statement, type StatementSave,
} from "../src/lib/cards";
import { addDays } from "../src/lib/format";
import { sampleBooks, sampleCardSave, sampleCards } from "./cards-sample";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { cardBalances } from "./quickbooks";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const cards = new Hono<{ Bindings: Env; Variables: Vars }>();
cards.use("*", requireSession);
cards.use("*", async (c, next) => (c.req.url.includes("?") ? c.json({ error: "bad_request" }, 400) : next()));

/** Salesforce's reasons, passed on so the page can say them. */
const REASONS: Record<string, string> = { exists: "card_exists", changed: "card_changed", bad_date: "bad_date", bad_due: "bad_due", no_due: "no_due", bad_amount: "bad_amount" };
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const isEnd = (x: unknown): x is string => typeof x === "string" && /^\d{4}$/.test(x);

/** Dollars and whole cents. Only the two balances can be below zero. */
const isAmount = (x: unknown, below: boolean): x is number => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= MOST && Number(x.toFixed(2)) === x && (below || x >= 0);
const below = (f: Figure) => f === "previous" || f === "balance";

export function shapeStatement(x: unknown): Statement | null {
  const o = obj(x), id = rid(o.id), closing = ymd(o.closing), card = line(o.card, CARD_NAME_MAX);
  if (!id || !closing || !card || !isEnd(o.end) || !isAmount(o.balance, true) || typeof o.changedOn !== "string") return null;
  const n = (f: Figure): number | null => (isAmount(o[f], below(f)) ? (o[f] as number) : null);
  return {
    id, card, end: o.end, closing, previous: n("previous"), credits: n("credits"), charges: n("charges"), fees: n("fees"), interest: n("interest"), balance: o.balance, minimum: n("minimum"), due: ymd(o.due),
    paidOn: ymd(o.paidOn), paid: isAmount(o.paid, false) ? o.paid : null, last: o.last === true, remind: o.remind === "pay" || o.remind === "add" ? o.remind : null, changedOn: line(o.changedOn, 30), changedBy: line(o.changedBy, 121) || null,
  };
}
const shapeList = (raw: unknown): CardList => ({ today: todayEt(), statements: list(obj(raw).statements).slice(0, 500).flatMap((s) => shapeStatement(s) ?? []) });
const read = async (c: C): Promise<CardList> => shapeList(mock(c) ? sampleCards() : await apex<unknown>(c.env, c.get("session"), "GET", "/cards/list"));

// ── what the forms may send ──────────────────────────────────────────────────

const has = (b: Record<string, unknown>, keys: readonly string[]) => Object.keys(b).sort().join() === [...keys].sort().join();
const isDay = (x: unknown): x is string => typeof x === "string" && ymd(x) !== null && x === new Date(`${x}T00:00:00Z`).toJSON()?.slice(0, 10);
type Checked<T> = { ok: T } | { error: "bad_request" | "bad_date" | "bad_due" | "no_due" | "bad_amount" };

export function cleanStatement(b: Record<string, unknown> | null, today: string): Checked<StatementSave> {
  if (!b || !has(b, ["id", "card", "end", "closing", "due", "last", "seen", ...FIGURES])) return { error: "bad_request" };
  const id = b.id === null ? null : rid(b.id), seen = b.seen === null ? null : line(b.seen, 30), card = typeof b.card === "string" && b.card.length <= CARD_NAME_MAX ? line(b.card, CARD_NAME_MAX) : "";
  if (b.id === null ? seen !== null : !id || !seen) return { error: "bad_request" };
  // A longer number typed as the card's name is refused too: only its last four digits are ever kept.
  if (!card || /\d[\d\s-]{6,}\d/.test(card) || !isEnd(b.end) || typeof b.last !== "boolean") return { error: "bad_request" };
  if (!isDay(b.closing) || b.closing > today) return { error: "bad_date" };
  if (!isAmount(b.balance, true) || FIGURES.some((f) => b[f] !== null && !isAmount(b[f], below(f)))) return { error: "bad_amount" };
  if (b.due !== null && (!isDay(b.due) || b.due < b.closing || b.due > addDays(b.closing, DUE_WITHIN))) return { error: "bad_due" };
  if (b.balance > 0 && b.due === null) return { error: "no_due" };
  const n = (f: Figure) => b[f] as number | null;
  return { ok: { id, card, end: b.end, closing: b.closing, previous: n("previous"), credits: n("credits"), charges: n("charges"), fees: n("fees"), interest: n("interest"), balance: b.balance, minimum: n("minimum"), due: b.due, last: b.last, seen } };
}

// ── routes ───────────────────────────────────────────────────────────────────

cards.get("/", async (c) => {
  try {
    return c.json(await read(c));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Asked for apart from the list, so a slow QuickBooks never holds up the page. The dates come from Salesforce, never from the request. */
cards.get("/books", async (c) => {
  try {
    const rows = toCompare((await read(c)).statements);
    if (mock(c)) return c.json(sampleBooks(rows));
    const got = await cardBalances(c.env, rows.map((s) => s.closing));
    return c.json((typeof got === "string" ? { state: got } : { state: "ok", days: rows.map((s) => ({ id: s.id, books: booksBalance(got.get(s.closing) ?? [], s.end) })) }) satisfies CardBooks);
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One change in Salesforce, as this person. */
async function change(c: C, step: "save" | "paid" | "remove", body: Record<string, unknown>, what: string) {
  const s = c.get("session"), about = rid(body.id);
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `card.${what}`, recordId, outcome, detail });
  let raw: unknown;
  try {
    raw = mock(c) ? sampleCardSave(step, body) : await apex<unknown>(c.env, s, "POST", `/cards/${step}`, undefined, body);
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS[code];
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, code);
    return why ? c.json({ error: why }, 409) : handleSfError(c, e);
  }
  await log("ok", rid(obj(raw).id));
  return c.json(shapeList(raw));
}

cards.post("/", requireAppWrite, async (c) => {
  const r = cleanStatement(await jsonObject(c), todayEt()), key = saveKey(c);
  if ("error" in r) return c.json({ error: r.error }, 400);
  if (!key) return c.json({ error: "bad_request" }, 400);
  return change(c, "save", { ...r.ok, key }, r.ok.id ? "change" : "add");
});
cards.post("/:id/paid", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), seen = line(b?.seen, 30);
  if (!validId(c, id) || !b || !has(b, ["on", "amount", "seen"]) || !seen || (b.on === null) !== (b.amount === null)) return c.json({ error: "bad_request" }, 400);
  if (b.on !== null && (!isDay(b.on) || b.on > todayEt())) return c.json({ error: "bad_date" }, 400);
  if (b.amount !== null && (!isAmount(b.amount, false) || b.amount === 0)) return c.json({ error: "bad_amount" }, 400);
  return change(c, "paid", { id, on: b.on, amount: b.amount, seen }, b.on === null ? "unpaid" : "paid");
});
cards.post("/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), seen = line(b?.seen, 30);
  if (!validId(c, id) || !b || !has(b, ["seen"]) || !seen) return c.json({ error: "bad_request" }, 400);
  return change(c, "remove", { id, seen }, "remove");
});
