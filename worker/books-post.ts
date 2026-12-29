// Stripe to QuickBooks, part 3: writing the entries, and the only file that writes to QuickBooks. BOOKS_WRITE says where:
// "practice" is one of Intuit's practice companies, "real" is WCF's real books, anything else is off. Seth chose this way of
// tracking Stripe on Dec 23 2026, and on Dec 28 said yes to the real books once every practice day matched.
//
// The real books start on Nov 20 2026: every payment before that was entered by hand, so an earlier day would count twice.
// Each company has its own connection, keys and Intuit server (quickbooks.ts), and its own list of accounts.
//
// It can create a journal entry and a transfer, and look things up: it never changes or deletes anything in QuickBooks, not
// even its own entries. If someone deletes or edits one, it stays so.
//
// Never twice: each entry is claimed in D1 first and carries a request id that QuickBooks answers only once. If a send ended
// without an answer, the next run looks for the entry in QuickBooks before sending again. Every run first looks for what is
// already there from its first day on, so a lost or shorter list in D1 can't put the same days in again.
//
// Run by worker/books-page.ts: once a day, and when someone with the Spending role asks.

import { dayAfter, dayOf, etDay, KINDS, type Day, type EntryLine, type Kind, type Payout, type Unsorted } from "./books-sort";
import { readBalance, readLines } from "./books-stripe";
import { mac, randomToken } from "./crypto";
import { serverOf, tid, writesTo } from "./quickbooks";
import { now } from "./session";
import type { Env } from "./types";

/** Midnight Eastern on Nov 20 2026. The last payout before it (Nov 19) emptied Stripe, so the holding account starts at zero. */
export const REAL_FROM = 1_795_150_800;
const MAKES = { activity: "journalentry", payout: "transfer" } as const;
type Makes = keyof typeof MAKES;
const ANSWERS = { activity: "JournalEntry", payout: "Transfer" } as const;
/** One run catches up this many days at most; the next run goes on from there. */
const DAYS = 31;
/** A send with no answer is looked into after this long. */
const STUCK_S = 5 * 60;

/** refused: QuickBooks said no to this entry. key: it turned the key down, so nothing was made. down: no answer, so it isn't known whether it was made. */
export class PostError extends Error {
  constructor(readonly code: "refused" | "down" | "busy" | "setup" | "key", message: string) {
    super(message);
  }
}

/** A key that works now, and the company it is for. */
export interface Access { key: string; company: string }
/** The same with where to send, and what D1 knows the company by. */
interface To extends Access { server: string; ref: string }
type Accounts = Record<Kind | "fees" | "holding" | "bank", string>;
const ACCOUNTS = [...KINDS, "fees", "holding", "bank"] as const;

/**
 * What D1 knows a company by: a keyed hash, never QuickBooks' own number for it. Rows from before Dec 28 2026 hold the
 * number itself and are changed here the first time they are needed.
 */
export async function companyRef(env: Env, company: string): Promise<string> {
  const ref = await mac(env.TOKEN_ENC_KEY, "quickbooks-company", company);
  await env.DB.batch([
    ...["books_entries", "books_unsorted"].map((t) => env.DB.prepare(`UPDATE ${t} SET company_id = ? WHERE company_id = ?`).bind(ref, company)),
    env.DB.prepare("UPDATE app_state SET key = ? WHERE key = ?").bind(LAST_RUN + ref, LAST_RUN + company),
  ]);
  return ref;
}
export const LAST_RUN = "books_last:";

/** BOOKS_ACCOUNTS (practice) or BOOKS_REAL_ACCOUNTS (WCF's real books) is QuickBooks' own id for each account. Every one must be there; holding, bank and fees each on their own. */
export function accountsFrom(env: Env): Accounts {
  let x: Record<string, unknown>;
  try {
    x = JSON.parse((writesTo(env) === "books" ? env.BOOKS_REAL_ACCOUNTS : env.BOOKS_ACCOUNTS) || "null") as Record<string, unknown>;
  } catch {
    x = {};
  }
  const out = {} as Accounts;
  for (const k of ACCOUNTS) {
    const id = x && typeof x === "object" ? x[k] : null;
    if (typeof id !== "string" || !/^\d{1,20}$/.test(id)) throw new PostError("setup", `No account for ${k}`);
    out[k] = id;
  }
  for (const k of ["fees", "holding", "bank"] as const) if (ACCOUNTS.some((o) => o !== k && out[o] === out[k])) throw new PostError("setup", `${k} shares an account`);
  return out;
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.map(obj) : []);
const dollars = (cents: number) => Number((cents / 100).toFixed(2));

/** The only call to QuickBooks: look something up, or create one of MAKES. */
async function books(a: To, what: { look: string } | { make: Makes; body: Obj; requestId: string }): Promise<Obj> {
  const u = new URL(`${a.server}/v3/company/${encodeURIComponent(a.company)}/${"make" in what ? MAKES[what.make] : "query"}`);
  u.searchParams.set("minorversion", "75");
  if ("make" in what) u.searchParams.set("requestid", what.requestId);
  else u.searchParams.set("query", what.look);
  let res: Response;
  try {
    res = await fetch(u.href, {
      method: "make" in what ? "POST" : "GET", headers: { Authorization: `Bearer ${a.key}`, Accept: "application/json", ...("make" in what ? { "Content-Type": "application/json" } : {}) },
      ...("make" in what ? { body: JSON.stringify(what.body) } : {}), redirect: "manual", signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new PostError("down", e instanceof Error ? e.name : "no answer");
  }
  const body = obj(await res.json().catch(() => null));
  // In the log only: the messages below can reach the page.
  if (!res.ok || body.Fault) console.error("books", "make" in what ? what.make : "look", res.status, `intuit_tid ${tid(res)}`);
  // 400 is QuickBooks' own "no" (a closed month, an account switched off). Anything else may not have reached the books.
  if (res.status === 400) throw new PostError("refused", `QuickBooks refused it (${String(list(obj(body.Fault).Error)[0]?.code ?? "").replace(/\D/g, "").slice(0, 10) || 400})`);
  if (res.status === 401) throw new PostError("key", "QuickBooks turned the key down");
  if (!res.ok || body.Fault) throw new PostError("down", `QuickBooks ${res.status}`);
  return body;
}

const docNumber = (day: string) => `STRIPE-${day}`;
const noteFor = (id: string) => `Stripe payout ${id}`;

export function journalEntry(day: string, entry: EntryLine[], to: Accounts): Obj {
  return {
    DocNumber: docNumber(day), TxnDate: day, PrivateNote: "Stripe activity for the day. Made by WCF's app.",
    Line: entry.map((l) => ({ Amount: dollars(l.cents), Description: l.says, DetailType: "JournalEntryLineDetail", JournalEntryLineDetail: { PostingType: l.side, AccountRef: { value: to[l.account] } } })),
  };
}
export function transfer(day: string, p: Payout, to: Accounts): Obj {
  const [from, into] = p.toBank ? [to.holding, to.bank] : [to.bank, to.holding];
  return { TxnDate: day, Amount: dollars(p.cents), FromAccountRef: { value: from }, ToAccountRef: { value: into }, PrivateNote: noteFor(p.id) };
}

/** Looks for an entry that may have been made by a send that got no answer. */
async function find(a: To, kind: Makes, day: string, ref: string): Promise<string | null> {
  // Both values are the app's own: a day, and a Stripe id that was checked when it was read.
  const look = kind === "activity" ? `select * from JournalEntry where DocNumber = '${docNumber(day)}'` : `select * from Transfer where TxnDate = '${day}' maxresults 200`;
  const rows = list(obj((await books(a, { look })).QueryResponse)[ANSWERS[kind]]);
  const hit = rows.find((r) => (kind === "activity" ? r.DocNumber === docNumber(day) : r.PrivateNote === noteFor(ref)));
  return hit ? String(hit.Id) : null;
}

const MOST = 1000;
/** What this app already made in a company from this day on, by document number or note. */
async function alreadyThere(a: To, from: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [kind, by] of [["activity", "DocNumber"], ["payout", "PrivateNote"]] as const) {
    const rows = list(obj((await books(a, { look: `select * from ${ANSWERS[kind]} where TxnDate >= '${from}' maxresults ${MOST}` })).QueryResponse)[ANSWERS[kind]]);
    if (rows.length >= MOST) throw new PostError("setup", "Too many entries to look through");
    for (const r of rows) if (typeof r[by] === "string") out.set(r[by], String(r.Id));
  }
  return out;
}

/** Makes one entry, once. */
async function make(env: Env, a: To, kind: Makes, day: string, ref: string, body: Obj, there: Map<string, string>): Promise<void> {
  const fresh = randomToken().slice(0, 40);
  const mine = await env.DB.prepare("INSERT INTO books_entries (company_id, kind, ref, request_id, state, at) VALUES (?, ?, ?, ?, 'sending', ?) ON CONFLICT DO NOTHING RETURNING request_id")
    .bind(a.ref, kind, ref, fresh, now()).first();
  let requestId = fresh;
  const done = (id: string) => env.DB.prepare("UPDATE books_entries SET state = 'done', quickbooks_id = ?, at = ? WHERE company_id = ? AND kind = ? AND ref = ?").bind(id, now(), a.ref, kind, ref).run();
  if (!mine) {
    const was = await env.DB.prepare("SELECT request_id, state, at FROM books_entries WHERE company_id = ? AND kind = ? AND ref = ?").bind(a.ref, kind, ref).first<{ request_id: string; state: string; at: number }>();
    if (was?.state === "done") return;
    // A refused entry is a new try with a new request id. A send with no answer keeps its own, and only once it is old enough.
    const again = was?.state === "refused" ? fresh : (was?.request_id ?? fresh);
    const took = was && (await env.DB.prepare("UPDATE books_entries SET state = 'sending', request_id = ?, at = ? WHERE company_id = ? AND kind = ? AND ref = ? AND state = ? AND at = ? AND (state = 'refused' OR at < ?) RETURNING ref")
      .bind(again, now(), a.ref, kind, ref, was.state, was.at, now() - STUCK_S).first());
    if (!took) throw new PostError("busy", "another run is sending this one");
    requestId = again;
  }
  try {
    const found = mine ? there.get(kind === "activity" ? docNumber(day) : noteFor(ref)) : await find(a, kind, day, ref);
    if (found) { await done(found); return; }
    const id = obj((await books(a, { make: kind, body, requestId }))[ANSWERS[kind]]).Id;
    if (typeof id !== "string" || !id) throw new PostError("down", "unexpected answer");
    await done(id);
  } catch (e) {
    if (e instanceof PostError && (e.code === "refused" || e.code === "key")) await env.DB.prepare("UPDATE books_entries SET state = 'refused', at = ? WHERE company_id = ? AND kind = ? AND ref = ?").bind(now(), a.ref, kind, ref).run();
    throw e;
  }
}

const TYPES: Record<keyof Accounts, string[]> = {
  ...(Object.fromEntries(KINDS.map((k) => [k, ["Income", "Other Income"]])) as Record<Kind, string[]>),
  fees: ["Expense", "Other Expense", "Cost of Goods Sold"], holding: ["Bank"], bank: ["Bank"],
};
/** Every account exists, is switched on and is the sort of account it should be. Gives back the holding account's balance. */
async function checkAccounts(a: To, to: Accounts): Promise<number> {
  const ids = [...new Set(Object.values(to))].map((i) => `'${i}'`).join(", ");
  const rows = list(obj((await books(a, { look: `select * from Account where Id in (${ids}) maxresults 100` })).QueryResponse).Account);
  for (const k of ACCOUNTS) {
    const r = rows.find((x) => x.Id === to[k]);
    if (!r || r.Active === false || !TYPES[k].includes(String(r.AccountType))) throw new PostError("setup", `The ${k} account isn't right`);
  }
  return Math.round(Number(rows.find((x) => x.Id === to.holding)!.CurrentBalance ?? NaN) * 100);
}

export interface Run {
  /** Days finished in this run, oldest first. */
  days: string[];
  /** The day it stopped at, and why. Nothing from that day on is in the books until it is put right. */
  stopped: { day: string; why: string } | null;
  unsorted: (Unsorted & { day: string })[];
  /** The holding account in QuickBooks less what Stripe holds, in cents. 0 = they agree. Null = couldn't be compared. */
  difference: number | null;
}

/** Puts every finished day that isn't in the books yet into them, oldest first, and stops at the first one it can't. */
export async function runBooks(env: Env, access: Access): Promise<Run> {
  const side = writesTo(env);
  if (!side) throw new PostError("setup", "switched off");
  const a: To = { ...access, server: serverOf(side), ref: await companyRef(env, access.company) };
  const to = accountsFrom(env), from = side === "books" ? REAL_FROM : Number(env.BOOKS_FROM);
  if (!Number.isSafeInteger(from) || from < 1_700_000_000 || from > now()) throw new PostError("setup", "BOOKS_FROM isn't a time");
  await checkAccounts(a, to);
  const last = await env.DB.prepare("SELECT MAX(ref) AS day FROM books_entries WHERE company_id = ? AND kind = 'day'").bind(a.ref).first<{ day: string | null }>();
  const start = last?.day ? dayAfter(last.day) : etDay(from), today = etDay(now());
  // Midnight UTC comes before midnight Eastern, so this asks for a few hours too many; the day check drops them.
  const lines = (await readLines(env, Math.max(from, Date.parse(`${start}T00:00:00Z`) / 1000))).filter((l) => etDay(l.created) >= start);
  // Looked up on every run, not only the first: another copy of the app may have made later days this one has no list of (the move to the live app).
  const there = start < today ? await alreadyThere(a, start) : new Map<string, string>();
  const run: Run = { days: [], stopped: null, unsorted: [], difference: null };
  let day = start;
  for (; day < today && run.days.length < DAYS; day = dayAfter(day)) {
    const d: Day = dayOf(day, lines.filter((l) => etDay(l.created) === day));
    if (!d.ok) { run.stopped = { day, why: d.why }; return run; }
    try {
      if (d.entry.length) await make(env, a, "activity", day, day, journalEntry(day, d.entry, to), there);
      for (const p of d.payouts) await make(env, a, "payout", day, p.id, transfer(day, p, to), there);
    } catch (e) {
      if (!(e instanceof PostError) || e.code === "key") throw e;
      run.stopped = { day, why: e.message };
      return run;
    }
    await env.DB.batch([
      ...d.unsorted.map((u) => env.DB.prepare("INSERT INTO books_unsorted (company_id, day, payment, why) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(a.ref, day, u.payment, u.why)),
      env.DB.prepare("INSERT INTO books_entries (company_id, kind, ref, request_id, state, at) VALUES (?, 'day', ?, '', 'done', ?) ON CONFLICT DO NOTHING").bind(a.ref, day, now()),
    ]);
    run.days.push(day);
    run.unsorted.push(...d.unsorted.map((u) => ({ ...u, day })));
  }
  if (day === today) {
    const waiting = lines.filter((l) => etDay(l.created) >= today).reduce((s, l) => s + l.net, 0);
    const [held, inBooks] = [await readBalance(env), await checkAccounts(a, to)];
    run.difference = Number.isSafeInteger(inBooks) ? inBooks - (held - waiting) : null;
  }
  return run;
}
