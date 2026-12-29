// Finds the totals on a credit card statement from where its words stand on the page. A figure is only taken when the paper is
// clear about it: found once, or part of the one set that adds up to the new balance. Anything else stays blank for the person
// to type, never guessed. Made for American Express statements; another card's work as far as they use the same words.

import { DUE_WITHIN, offBy, type Figure } from "./cards";

/** One piece of text: y counts up from the bottom of its page. */
export interface Cell { page: number; x: number; end: number; y: number; s: string }
export type CardRead = Record<Figure, number | null> & { end: string | null; closing: string | null; due: string | null };

const SAME_LINE = 4, BELOW = 60;
const MONEY = /([-+−–])?\s*\$\s*([-−–])?\s*(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(\s*(?:CR|[-−–]))?(?!\d)/i;
const DAY = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/;
const LABELS: Record<Figure, RegExp> = {
  previous: /^previous balance\b/i, credits: /^payments?\s*(?:\/|and|&)\s*credits?\b/i, charges: /^(?:total )?new charges\b/i, fees: /^(?:new |total )?fees\b(?! and)/i, interest: /^(?:total )?interest charged?\b/i,
  balance: /^new balance\b/i, minimum: /^minimum (?:payment )?(?:amount )?due\b/i,
};

/** Pieces that stand close together are one phrase; a wide gap starts another, as between two columns. */
function phrases(cells: Cell[]): Cell[] {
  const lines: Cell[][] = [];
  for (const c of cells) {
    if (!c.s.trim()) continue;
    const on = lines.find((l) => l[0].page === c.page && Math.abs(l[0].y - c.y) < SAME_LINE);
    if (on) on.push(c);
    else lines.push([c]);
  }
  return lines.sort((a, b) => a[0].page - b[0].page || b[0].y - a[0].y).flatMap((l) => {
    const out: Cell[] = [];
    for (const c of l.sort((a, b) => a.x - b.x)) {
      const last = out[out.length - 1], gap = last ? c.x - last.end : 0;
      if (last && gap < 8) { last.s += (gap > 1 ? " " : "") + c.s; last.end = Math.max(last.end, c.end); }
      else out.push({ ...c, y: l[0].y });
    }
    return out.map((c) => ({ ...c, s: c.s.replace(/\s+/g, " ").trim() }));
  });
}

function moneyIn(s: string): number | null {
  const m = MONEY.exec(s);
  if (!m) return null;
  const n = Number(`${m[3].replace(/,/g, "")}.${m[4]}`), less = (m[1] && m[1] !== "+") || m[2] || m[5];
  return less && n ? -n : n;
}
function dayIn(s: string): string | null {
  const m = DAY.exec(s);
  if (!m) return null;
  const day = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, d = new Date(`${day}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day ? day : null;
}

/** Something found on the paper, and where: the figures of one block stand close together. */
interface Found<T> { v: T; page: number; end: number; y: number }
const words = (s: string) => /\p{L}{3}/u.test(s.replace(/\b(?:CR|USD)\b/gi, ""));

/** What stands with each printed copy of a label: after it, else to its right (one for each column), else under it. In reading order. */
function beside<T>(all: Cell[], label: RegExp, take: (s: string) => T | null): Found<T>[] {
  const out: Found<T>[] = [];
  /** Takes it from this piece, if it is there. */
  const from = (c: Cell, s = c.s): boolean => {
    const v = take(s);
    if (v !== null) out.push({ v, page: c.page, end: c.end, y: c.y });
    return v !== null;
  };
  for (const c of all) {
    const m = label.exec(c.s);
    if (!m || from(c, c.s.slice(m[0].length))) continue;
    // Past another label, a figure belongs to that one.
    const right = all.filter((o) => o.page === c.page && o.y === c.y && o.x > c.x).sort((a, b) => a.x - b.x), stop = right.findIndex((o) => words(o.s));
    if ((stop < 0 ? right : right.slice(0, stop)).filter((o) => from(o)).length) continue;
    const under = all.filter((o) => o.page === c.page && o.y < c.y && c.y - o.y < BELOW && o.x < c.end && o.end > c.x).sort((a, b) => b.y - a.y);
    for (const o of under) if (from(o) || words(o.s)) break;
  }
  return out;
}

const SUMMED = ["previous", "credits", "charges", "fees", "interest"] as const;
type Summed = Record<(typeof SUMMED)[number], number>;
/**
 * The set of figures that adds up to the balance. A statement can print the same names for parts of the account too, and those can add
 * up by chance, so the figures also have to stand together. Null when there is none, or when two sets are about as good.
 */
function addsUp(found: Record<Figure, Found<number>[]>, balance: number): Summed | null {
  let sets: Found<number>[][] = [[]];
  for (const k of SUMMED) sets = sets.flatMap((s) => found[k].slice(0, 6).map((f) => [...s, f]));
  const range = (ns: number[]) => Math.max(...ns) - Math.min(...ns);
  const right = sets.map((s) => ({ v: Object.fromEntries(SUMMED.map((k, i) => [k, s[i].v])) as Summed, apart: range(s.map((f) => f.page)) * 10_000 + range(s.map((f) => f.end)) * 3 + range(s.map((f) => f.y)) }))
    .filter((s) => offBy({ ...s.v, balance }) === 0).sort((a, b) => a.apart - b.apart);
  const best = right[0], other = right.find((s) => SUMMED.some((k) => s.v[k] !== best.v[k]));
  return !best || (other && other.apart < best.apart * 1.5) ? null : best.v;
}

export function readStatement(cells: Cell[], today: string): CardRead {
  const all = phrases(cells), found = {} as Record<Figure, Found<number>[]>;
  for (const [k, label] of Object.entries(LABELS) as [Figure, RegExp][]) found[k] = beside(all, label, moneyIn);
  // Payments are printed with a minus. Here they are a plain amount, taken off.
  found.credits = found.credits.map((f) => ({ ...f, v: Math.abs(f.v) }));
  const only = <T>(fs: Found<T>[]): T | null => (new Set(fs.map((f) => f.v)).size === 1 ? fs[0].v : null);
  // The whole account's balance is printed first, at the top of page one. Parts of it may have a balance of their own further down.
  const balance = found.balance[0]?.v ?? null, set = balance === null ? null : addsUp(found, balance);
  // With all five there and none of them adding up, one was misread, and nothing says which.
  const sure = balance === null || SUMMED.some((k) => !found[k].length), five = Object.fromEntries(SUMMED.map((k) => [k, set ? set[k] : sure ? only(found[k]) : null])) as Record<(typeof SUMMED)[number], number | null>;
  const closing = only(beside(all, /^(?:statement )?closing date\b:?/i, dayIn).filter((f) => f.v <= today));
  const last = closing && new Date(Date.parse(`${closing}T12:00:00Z`) + DUE_WITHIN * 86_400_000).toISOString().slice(0, 10);
  const due = only(beside(all, /^(?:please pay by|payment due(?: date)?)\b:?/i, dayIn).filter((f) => closing && f.v >= closing && f.v <= last!));
  const ends = beside(all, /^account (?:number )?ending(?: in)?\b:?/i, (s) => /^\W*(?:\d{1,2}-)?\d?(\d{4})(?!\d)/.exec(s)?.[1] ?? null);
  const minimum = found.minimum[0]?.v ?? null;
  return { ...five, balance, minimum: minimum !== null && minimum >= 0 ? minimum : null, end: ends[0]?.v ?? null, closing, due };
}
