// Made-up instructor invoices for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with
// (WCF_AppInvoices). The classes are the ones in class-records-sample.ts. Every name, number, rate and amount is invented: none of it
// is what WCF pays anyone. Changes last while the dev server runs.

import { nightName } from "../src/lib/class-records";
import { isStop, linesTotal, type ClassRate, type InvoiceLine, type InvoiceSave, type InvoiceStep, type LineFlag, type LineInput, type Outcome, type RateSave, type StepKind, type WholeFlag } from "../src/lib/invoices";
import { sum } from "../src/lib/finance";
import { sampleNights } from "./class-records-sample";
import { sampleDay } from "./member-events";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

export type SampleStep = "save" | "check" | "reopen" | "paid" | "remove" | "rate" | "rate-end" | "rate-remove";
interface Row extends Omit<InvoiceSave, "id" | "why" | "seen"> {
  id: string; outcome: Outcome | null; checkedOn: string | null; checkedBy: string | null; checkedNote: string | null; paidOn: string | null; history: InvoiceStep[]; changedOn: string; createdOn: string;
}

let made = 9800, tick = 0;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const now = () => new Date(Date.now() + tick++).toISOString();
const ago = (days: number, hour = 15) => `${sampleDay(-days)}T${hour}:20:00.000Z`;
const no = (code: string) => new SalesforceError("bad_request", "sample", code);

const TEACHES = "Sample Facilitator", GUEST = "Sample Guest", RATE = 40, THREE = "a0YSAMPLE000003", FIVE = "a0YSAMPLE000005";
let rows: Row[] | null = null, rates: ClassRate[] = [];
function build(): Row[] {
  rates = [{ id: nextId(), vendor: TEACHES, rate: RATE, starts: sampleDay(-400), ends: null, source: "The made-up facilitator agreement, signed by Sample Director", addedBy: "Sample Staff", addedOn: ago(130), changedOn: ago(130) }];
  const bill = (week: number, daysAgo: number, again = 0, rate = RATE): LineInput => ({ week, again, day: sampleDay(-daysAgo), units: 1, rate, amount: rate });
  const row = (number: string, issued: number, cohort: string, lines: LineInput[], steps: [StepKind, number, string | null][], more: Partial<Row> = {}): Row => {
    const last = steps.filter(([s]) => s === "agrees" || s === "hold" || s === "returned").at(-1);
    return {
      id: nextId(), vendor: TEACHES, number, issued: sampleDay(-issued), cohort, lines, adjustment: 0, adjustWhy: null, total: linesTotal({ lines, adjustment: 0 }),
      outcome: (last?.[0] as Outcome | undefined) ?? null, checkedOn: last ? ago(last[1]) : null, checkedBy: last ? "Sample Bookkeeper" : null, checkedNote: last?.[2] ?? null, paidOn: null, createdOn: ago(steps[0][1]), changedOn: ago(steps.at(-1)![1]),
      history: steps.map(([step, on, note]) => ({ on: ago(on), by: "Sample Staff", step, name: ["added", "changed", "paid"].includes(step) ? null : "Sample Bookkeeper", note, changes: [] })), ...more,
    };
  };
  return [
    row("SF-1007", 104, THREE, [bill(1, 120), bill(2, 113), bill(3, 106)], [["added", 103, null], ["agrees", 102, null], ["paid", 98, sampleDay(-98)]], { paidOn: sampleDay(-98) }),
    row("G-12", 100, THREE, [bill(3, 106, 0, 55)], [["added", 99, null], ["returned", 99, "Sample Facilitator taught this one"]], { vendor: GUEST }),
    row("SF-1008", 80, THREE, [bill(4, 99), bill(4, 97, 1), bill(5, 92), bill(6, 84)], [["added", 79, null], ["hold", 78, "Waiting for the week 5 and 6 records. Asked about week 4."]]),
    row("SF-1009", 76, THREE, [bill(7, 78)], [["added", 75, null], ["agrees", 74, null]]),
    row("SF-1010", 14, FIVE, [bill(1, 16)], [["added", 2, null]]),
  ];
}
const store = (): Row[] => (rows ??= build());

/** The same rules as WCF_AppInvoices.Desk. */
function told(who: string) {
  const all = store(), classes = sampleNights(who), today = todayEt(), held = new Map<string, string>(), also = new Map<LineInput, string>();
  const nightOf = (i: Row, l: LineInput) => classes.find((c) => c.id === i.cohort)?.nights.find((n) => n.week === l.week && n.again === l.again);
  for (const settled of [true, false]) for (const i of all) {
    if (i.outcome === "returned" || (i.outcome === "agrees") !== settled) continue;
    for (const l of i.lines) { const k = `${i.cohort}|${l.week}|${l.again}`, had = held.get(k); if (had !== undefined) also.set(l, had); else held.set(k, i.number); }
  }
  const invoices = all.map(({ cohort, createdOn: _createdOn, ...i }) => {
    const row = all.find((x) => x.id === i.id)!;
    const lines = i.lines.map((l): InvoiceLine => {
      const n = nightOf(row, l), d = n?.heldOn ?? l.day, approved = rates.find((r) => r.vendor.toLowerCase() === i.vendor.toLowerCase() && r.starts <= d && (!r.ends || r.ends >= d))?.rate ?? null;
      const recorded = !!n?.happened, cancelled = n?.happened === "cancelled", flags: [LineFlag, boolean][] = [
        ["none", !recorded], ["cancelled", cancelled], ["open", recorded && !cancelled && n.stage !== "done"], ["date", recorded && !cancelled && n.heldOn !== l.day], ["short", n?.happened === "part"], ["twice", also.has(l)],
        ["no_rate", approved === null], ["rate", approved !== null && approved !== l.rate], ["units", l.units !== 1], ["sum", sum([l.units * l.rate]) !== l.amount],
      ];
      return { ...l, sessionId: n?.sessionId ?? null, heldOn: n?.heldOn ?? null, stage: n?.stage ?? null, taught: n?.taught ?? null, approved, also: also.get(l) ?? null, flags: flags.filter(([, on]) => on).map(([f]) => f) };
    });
    const flags: WholeFlag[] = [...(linesTotal(i) !== i.total ? ["total" as const] : []), ...(i.adjustment ? ["adjusted" as const] : [])];
    return { ...i, cohortId: cohort, cohort: classes.find((c) => c.id === cohort)?.name ?? "", lines, flags, mine: row.lines.some((l) => nightOf(row, l)?.mine) };
  });
  return { today, invoices, rates, classes: classes.map((c) => ({ ...c, nights: c.nights.map(({ mine: _mine, ...n }) => n) })) };
}
export const sampleInvoices = (who: string) => told(who);
/** For Home and Everything waiting, as WCF_AppInvoices.waiting answers. */
export const sampleInvoicesWaiting = (who: string) => told(who).invoices.flatMap((i) => {
  const why = i.outcome === null ? (i.mine ? null : "check") : i.outcome === "hold" ? "hold" : i.outcome === "agrees" && !i.paidOn ? ([...i.flags, ...i.lines.flatMap((l) => l.flags)].some(isStop) ? "again" : "pay") : null;
  return why ? [{ id: i.id, number: i.number, cohort: i.cohort, why, since: (why === "check" ? store().find((r) => r.id === i.id)!.createdOn : i.checkedOn!).slice(0, 10) }] : [];
});

const keys = new Map<string, string>();
const lineSaid = (l: LineInput | undefined) => (l ? `${nightName(l)}, ${l.day}, ${l.units} at ${l.rate.toFixed(2)}, ${l.amount.toFixed(2)}` : null);
function differences(was: Row, b: InvoiceSave): InvoiceStep["changes"] {
  const text = (v: string | number | null) => (typeof v === "number" ? v.toFixed(2) : v), named = (id: string) => sampleNights("").find((c) => c.id === id)?.name ?? null;
  const parts = (["vendor", "number", "issued", "total", "adjustment", "adjustWhy"] as const).map((k) => ({ what: k === "adjustWhy" ? "adjustment_why" : k, was: text(was[k]), now: text(b[k]) }));
  const lines = Array.from({ length: Math.max(was.lines.length, b.lines.length) }, (_, n) => ({ what: "line", was: lineSaid(was.lines[n]), now: lineSaid(b.lines[n]) }));
  return [...parts, { what: "cohort", was: named(was.cohort), now: named(b.cohort) }, ...lines].filter((x) => x.was !== x.now);
}
function rateFits(r: ClassRate) {
  if (r.ends && r.ends < r.starts) throw no("bad_date");
  if (rates.some((o) => o.id !== r.id && o.vendor.toLowerCase() === r.vendor.toLowerCase() && (!o.ends || o.ends >= r.starts) && (!r.ends || r.ends >= o.starts))) throw no("rate_overlap");
}

export function sampleInvoiceSave(step: SampleStep, body: Record<string, unknown>, who: string): unknown {
  const all = store(), key = typeof body.key === "string" ? body.key : null, had = key ? keys.get(key) : undefined;
  if (had) return { ...told(who), id: had };
  const done = (id: string) => { if (key) keys.set(key, id); return { ...told(who), id }; };
  if (step === "rate") {
    const { vendor, rate, starts, ends, source } = body as unknown as RateSave, r: ClassRate = { id: nextId(), vendor, rate, starts, ends, source, addedBy: who, addedOn: now(), changedOn: now() };
    rateFits(r);
    rates.push(r);
    return done(r.id);
  }
  if (step === "rate-end" || step === "rate-remove") {
    const r = rates.find((x) => x.id === body.id);
    if (!r) throw new SalesforceError("not_found", "sample");
    if (r.changedOn !== body.seen) throw no("changed");
    if (step === "rate-remove") rates = rates.filter((x) => x !== r);
    else { const next = { ...r, ends: body.ends as string | null }; rateFits(next); Object.assign(r, next, { changedOn: now() }); }
    return done(r.id);
  }
  const i = body.id ? all.find((x) => x.id === body.id) : undefined, name = (body.name as string | undefined) ?? null, note = (body.note as string | null | undefined) ?? null;
  if (body.id && !i) throw new SalesforceError("not_found", "sample");
  if (i && body.seen !== i.changedOn) throw no("changed");
  const log = (r: Row, what: StepKind, said: string | null, changes: InvoiceStep["changes"] = []) => { r.changedOn = now(); r.history.push({ on: r.changedOn, by: who, step: what, name, note: said, changes }); };
  const taken = (b: { vendor: string; number: string }) => all.some((x) => x !== i && x.outcome !== "returned" && `${x.vendor}|${x.number}`.toLowerCase() === `${b.vendor}|${b.number}`.toLowerCase());
  const clear = { outcome: null, checkedOn: null, checkedBy: null, checkedNote: null };
  if (step === "save") {
    const { id: _id, seen: _seen, why, key: _key, ...rest } = body as unknown as InvoiceSave & { key: string };
    if (i && (i.outcome === "agrees" || i.outcome === "returned")) throw no("not_now");
    const changes = i ? differences(i, body as unknown as InvoiceSave) : [];
    if (i && !changes.length) throw no("no_change");
    if (taken(rest)) throw no("exists");
    const r: Row = i ?? { ...rest, ...clear, id: nextId(), paidOn: null, history: [], changedOn: "", createdOn: now() };
    if (!i) all.push(r);
    Object.assign(r, rest, clear);
    log(r, i ? "changed" : "added", why, changes);
    return done(r.id);
  }
  const r = i!, settled = r.outcome === "agrees" || r.outcome === "returned";
  if (step === "check") {
    const outcome = body.outcome as Outcome, seen = told(who).invoices.find((x) => x.id === r.id)!, flags = [...seen.flags, ...seen.lines.flatMap((l) => l.flags)];
    if (settled) throw no("not_now");
    if (outcome === "agrees" && seen.mine) throw no("yours");
    if (outcome === "agrees" && flags.some(isStop)) throw no("not_right");
    if (!note && (outcome !== "agrees" || flags.length)) throw no("note_needed");
    log(r, outcome, note);
    Object.assign(r, { outcome, checkedOn: r.changedOn, checkedBy: name, checkedNote: note });
  } else if (step === "reopen") {
    if (!settled || r.paidOn) throw no("not_now");
    if (!note) throw no("note_needed");
    if (taken(r)) throw no("exists");
    log(r, "reopened", note);
    Object.assign(r, clear);
  } else if (step === "paid") {
    const day = body.day as string | null;
    if (r.outcome !== "agrees" || (day === null) === (r.paidOn === null)) throw no("not_now");
    if (day && day < r.issued) throw no("bad_date");
    log(r, day ? "paid" : "unpaid", day);
    r.paidOn = day;
  } else {
    if (r.history.some((h) => h.step !== "added" && h.step !== "changed")) throw no("was_checked");
    rows = all.filter((x) => x !== r);
  }
  return done(r.id);
}
