// The answers on Development > Grants that update by themselves (Seth, Dec 31 2026: "stored there and constantly updating"): put together each
// time the page opens from what WCF already holds, by the rules those numbers already have, and never saved. The Worker passes on the counts
// (worker/grant-facts.ts); the words are made here. Where a typed figure and the public copy of a tax return differ, the page shows both and
// says so: nobody's number is ever picked for them. No browser or Worker globals.

import type { OutcomesData } from "./development";
import { YEAR_LINES, dollars, readFigures, yearKey, yearOf, type GrantAnswer, type LiveAnswer, type LiveParts, type YearFigures } from "./grant-answers";
import { isMeasured, shortWords, type ProgramResults } from "./grant-results";

export const FACT_PERIODS = ["ytd", "last-year", "all"] as const;
export type FactPeriod = (typeof FACT_PERIODS)[number];
/** Counted in Salesforce when the page opened (WCF_GrantFacts). A part that couldn't be counted is null. */
export interface GrantFacts {
  asOf: string; today: string;
  /** veterans: people with a military branch on their record; null when a group is too small to say. veteransAtLeast: what can still be said when only the others are. */
  counts: Record<FactPeriod, OutcomesData & { veterans: number | null; veteransAtLeast: number | null }> | null;
  results: ProgramResults | null;
}
/** WCF's tax returns as the public can read them. */
export interface PublicReturn { year: number; revenue: number | null }
export interface PublicReturns { page: string; returns: PublicReturn[] }

/** Which question each source answers, so the page can say "Counting" while it is still being read. */
export const FED_BY = { facts: ["served", "outcomes"], returns: ["paper-990"] } as const;
export type LiveSource = keyof typeof FED_BY;
export interface LiveData { facts: GrantFacts | null; returns: PublicReturns | null }

const n = (x: number): string => x.toLocaleString("en-US");

/** The answers that update by themselves, by question. One that can't be said is left out, never filled in. */
export function liveAnswers({ facts, returns }: LiveData, today: string): Partial<Record<string, LiveAnswer>> {
  const out: Partial<Record<string, LiveAnswer>> = {};
  const put = (key: string, answer: string, source: string, note: string | null = null) => { out[key] = { answer, source, day: today, note }; };

  const last = facts?.counts?.["last-year"];
  const veterans = last?.veterans ? n(last.veterans) : last?.veteransAtLeast ? `At least ${n(last.veteransAtLeast)}` : null;
  if (last && veterans) put("served", veterans, "Salesforce: people served last year with a military branch on their record",
    `${last.people.served === 1 ? "1 person was" : `${n(last.people.served)} people were`} served in ${Number(today.slice(0, 4)) - 1} in all. ${last.veterans
      ? "The others are first responders, or have no branch on their record."
      : "Fewer than 5 of them have no military branch on their record. The exact number could point to someone, so it isn't said."}`);
  const r = facts?.results;
  if (isMeasured(r)) put("outcomes", shortWords(r), "Participants' check-ins, the same results as on the website", "Each score, how it is measured and a one-page PDF are on the Resiliency results tab.");
  // No years named: their list of figures runs months behind the returns themselves, so "the last three" from it would leave out the newest.
  if (returns?.returns.length) put("paper-990", `The tax returns (Form 990) can be read at ${returns.page}`, "ProPublica Nonprofit Explorer");
  return out;
}

// ── money by year ────────────────────────────────────────────────────────────

/** A year's figures: what someone typed, and the revenue from the public copy of the return when nobody typed that. fromPublic: nobody typed this year at all. */
export function yearFigures(a: GrantAnswer | undefined, pub: PublicReturn | undefined): { f: YearFigures | null; fromPublic: boolean } {
  const typed = readFigures(a?.answer ?? null), revenue = pub?.revenue ?? null;
  if (typed) return { f: { ...typed, revenue: typed.revenue ?? revenue }, fromPublic: false };
  return revenue === null ? { f: null, fromPublic: false } : { f: { revenue, programs: null, fundraising: null, admin: null, employees: null }, fromPublic: true };
}

/** Where the revenue someone typed and the public copy of the return aren't the same, in words, by question. */
export function differences(answers: GrantAnswer[], returns: PublicReturns | null): Partial<Record<string, string[]>> {
  const out: Partial<Record<string, string[]>> = {};
  for (const { year, revenue } of returns?.returns ?? []) {
    const typed = readFigures(answers.find((a) => a.key === yearKey(year))?.answer ?? null)?.revenue ?? null;
    if (typed !== null && revenue !== null && Math.abs(typed - revenue) > 1) out[yearKey(year)] = [`${YEAR_LINES[0].label}: ${dollars(typed)} here, ${dollars(revenue)} on the public copy of the return.`];
  }
  return out;
}

/** Everything the page adds to the typed answers. reading: the sources that haven't answered yet. */
export const liveParts = (answers: GrantAnswer[], d: LiveData, reading: LiveSource[], today: string): LiveParts =>
  ({ live: liveAnswers(d, today), waiting: reading.flatMap((s) => [...FED_BY[s]]), off: differences(answers, d.returns) });
/** The years someone typed and the ones on the public copy. */
export const yearsKept = (answers: GrantAnswer[], returns: PublicReturns | null): number[] => [...answers.flatMap((a) => { const y = yearOf(a.key); return y !== null && a.answer ? [y] : []; }), ...(returns?.returns.map((r) => r.year) ?? [])];
