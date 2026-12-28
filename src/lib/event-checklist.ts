// The checklist on a large event (A.J. and Seth, Dec 28 2026): every item with who owns it, the day it's due and what shows it's
// done, the go or no-go decisions, and a summary to print. The items, the parts and the gates are WCF's own and live in Salesforce
// only (static resource WCF_EventChecklist), never in this repo. The sample one is invented.
import { addDays } from "./format";

export const ITEM_STATES = ["Not started", "At risk", "Blocked", "Verified", "Not applicable"] as const;
export type ItemState = (typeof ITEM_STATES)[number];
export const DECISIONS = ["Open", "Go", "Conditional", "Hold", "Closed"] as const;
export type Decision = (typeof DECISIONS)[number];
export const QUESTION_STATES = ["Open", "Settled"] as const;
export const PART_STATES = ["Used", "Not used"] as const;
export const CHECK_STATES: readonly string[] = [...new Set([...ITEM_STATES, ...DECISIONS, ...QUESTION_STATES, ...PART_STATES])];
export const CHECK_MAX = { person: 80, words: 1000, note: 255, value: 80 } as const;
/** The decision about the whole event, beside one for each gate. */
export const FINAL = "final";

export const CHECK_KINDS = ["task", "lead", "gate", "measure", "decision", "section", "about"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export interface CheckItem { id: string; name: string; evidence: string; lead: string; also: string | null; when: string; days: number | null; gate: string }
export interface CheckPart { id: string; name: string; hint: string; release: string; optional: boolean; items: CheckItem[] }
export interface CheckLead { id: string; name: string; usual: string | null; does: string }
export interface CheckGate { id: string; name: string; covers: string; from: number; to: number }
export interface Checklist {
  version: string; leads: CheckLead[]; gates: CheckGate[]; measures: { id: string; name: string }[]; parts: CheckPart[];
  /** Leads whose blocked items nobody can go ahead over. */
  stops: string[];
}
/** What staff wrote about one thing on the list. key: which one. */
export interface CheckRow {
  kind: CheckKind; key: string; status: string | null; person: string | null; backup: string | null; due: string | null; words: string | null; note: string | null;
  target: string | null; current: string | null; on: string | null;
  /** Who saved it as done or decided, and the day. Salesforce fills these in. */
  by: string | null; doneOn: string | null;
}
export interface CheckPage { today: string; list: Checklist; rows: CheckRow[] }
/** One change: the fields its kind has, all of them each time. */
export type CheckSave = { what: CheckKind; key: string } & Partial<Record<"status" | "person" | "backup" | "due" | "words" | "note" | "target" | "current" | "on", string | null>>;

/** What each kind holds. The Worker and Salesforce both refuse anything else (a test compares them). */
export const CHECK_FIELDS: Record<CheckKind, readonly (keyof Omit<CheckSave, "what" | "key">)[]> = {
  task: ["status", "person", "due", "words"],
  lead: ["person", "backup"],
  gate: ["status", "person", "on", "words"],
  measure: ["target", "current", "on"],
  decision: ["status", "words", "person", "due", "note"],
  section: ["status", "words"],
  about: ["words", "note"],
};
export const STATES_OF: Partial<Record<CheckKind, readonly string[]>> = { task: ITEM_STATES, gate: DECISIONS, decision: QUESTION_STATES, section: PART_STATES };

export interface Days { start: string; end: string }
/** Before the event counts back from the first day; after it, on from the last. */
export const dayFrom = (d: Days, days: number): string => (days > 0 ? addDays(d.end, days) : addDays(d.start, days));

export interface LiveItem extends CheckItem { state: ItemState; owner: string | null; ownOwner: string | null; due: string | null; ownDue: string | null; words: string | null; by: string | null; doneOn: string | null; late: boolean; part: string }
export interface LivePart extends Omit<CheckPart, "items"> { used: boolean; words: string | null; items: LiveItem[] }
export interface LiveGate extends CheckGate { opens: string; closes: string; items: LiveItem[]; row: CheckRow | null }

export const rowOf = (rows: CheckRow[], kind: CheckKind, key: string): CheckRow | null => rows.find((r) => r.kind === kind && r.key === key) ?? null;
export const isDone = (i: { state: ItemState }): boolean => i.state === "Verified" || i.state === "Not applicable";

/** The list with what staff wrote on it: an item's owner is whoever is named on it, or else whoever leads that work. */
export function live(p: CheckPage, d: Days): { parts: LivePart[]; items: LiveItem[]; gates: LiveGate[] } {
  const parts = p.list.parts.map((s): LivePart => {
    const own = rowOf(p.rows, "section", s.id), used = own?.status ? own.status === "Used" : !s.optional;
    return {
      ...s, used, words: own?.words ?? null,
      items: s.items.map((t) => {
        const r = rowOf(p.rows, "task", t.id), state = ITEM_STATES.find((x) => x === r?.status) ?? "Not started";
        const due = r?.due ?? (t.days === null ? null : dayFrom(d, t.days));
        return { ...t, part: s.id, state, owner: r?.person ?? rowOf(p.rows, "lead", t.lead)?.person ?? null, ownOwner: r?.person ?? null, due, ownDue: r?.due ?? null, words: r?.words ?? null, by: r?.by ?? null, doneOn: r?.doneOn ?? null, late: due !== null && due < p.today && !isDone({ state }) };
      }),
    };
  });
  const items = parts.filter((s) => s.used).flatMap((s) => s.items);
  return { parts, items, gates: p.list.gates.map((g) => ({ ...g, opens: dayFrom(d, g.from), closes: dayFrom(d, g.to), items: items.filter((i) => i.gate === g.id), row: rowOf(p.rows, "gate", g.id) })) };
}

export interface Tally { all: number; verified: number; off: number; risk: number; blocked: number; late: number; left: number }
export const tally = (l: LiveItem[]): Tally => ({
  all: l.length, verified: l.filter((i) => i.state === "Verified").length, off: l.filter((i) => i.state === "Not applicable").length, risk: l.filter((i) => i.state === "At risk").length,
  blocked: l.filter((i) => i.state === "Blocked").length, late: l.filter((i) => i.late).length, left: l.filter((i) => !isDone(i)).length,
});
/** "12 of 27 verified, 2 not needed". */
export const doneText = (t: Tally): string => `${t.verified} of ${t.all - t.off} verified${t.off ? `, ${t.off} not needed` : ""}`;

/** What can't be decided while something is blocked: no Go at all, and only Hold when it is a safety or legal item. */
export function cantDecide(l: LiveItem[], stops: string[]): Decision[] {
  const blocked = l.filter((i) => i.state === "Blocked");
  if (blocked.length === 0) return [];
  return blocked.some((i) => stops.includes(i.lead) || (i.also !== null && stops.includes(i.also))) ? ["Go", "Conditional", "Closed"] : ["Go", "Closed"];
}
/** It was a go, and something in it has been blocked since. */
export const undone = (row: CheckRow | null, l: LiveItem[], stops: string[]): boolean => cantDecide(l, stops).some((d) => d === row?.status);

export const SHOWS = ["next", "trouble", "late", "all"] as const;
export type Show = (typeof SHOWS)[number];
/** next: due in the next two weeks, late, or in trouble. The soonest first; what has no day comes last. */
export function pick(l: LiveItem[], show: Show, lead: string, today: string): LiveItem[] {
  const soon = addDays(today, 14), mine = l.filter((i) => !lead || i.lead === lead || i.also === lead);
  if (show === "all") return mine;
  return mine.filter((i) => !isDone(i) && (show === "trouble" ? i.state === "Blocked" || i.state === "At risk" : show === "late" ? i.late : i.late || i.state !== "Not started" || (i.due !== null && i.due <= soon)))
    .sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || a.id.localeCompare(b.id));
}
