// The answers on Development > Grants that update by themselves (Seth, Dec 31 2026: "stored there and constantly updating"): put together each
// time the page opens from what WCF already holds, by the rules those numbers already have, and never saved. The Worker passes on the counts
// (worker/grant-facts.ts); the words are made here. Where a typed answer and a counted one differ, the page shows both and says so: nobody's
// number is ever picked for them. No browser or Worker globals.

import type { GrantsData, OutcomesData } from "./development";
import { SOURCES, periodMonths, totals, type Received, type Source } from "./finance";
import { YEAR_LINES, dollars, readFigures, yearKey, yearOf, type GrantAnswer, type LiveAnswer, type LiveParts, type YearFigures, type YearLine } from "./grant-answers";
import { fullDay } from "./format";

export const FACT_PERIODS = ["ytd", "last-year", "all"] as const;
export type FactPeriod = (typeof FACT_PERIODS)[number];
/** Groups of 5 or more, largest first, with the smaller ones together as Others. known: everyone it is recorded for. */
export interface Split { known: number; groups: { name: string; n: number }[] }
export const RESULT_AREAS = {
  ptsd: "PTSD symptoms", anxiety: "worry and tension", regulation: "managing strong emotions", wellbeing: "overall well-being", resilience: "resilience",
  support: "feeling supported by family and friends", copingHealthy: "healthy ways of coping", copingUnhealthy: "relying less on unhealthy ways of coping",
} as const;
export type ResultArea = keyof typeof RESULT_AREAS;
/** Counted in Salesforce when the page opened (WCF_GrantFacts). A part that couldn't be counted is null. */
export interface GrantFacts {
  asOf: string; today: string;
  /** veterans: people with a military branch on their record; null when a group is too small to say. */
  people: { counts: Record<FactPeriod, OutcomesData & { veterans: number | null }>; served: number; branch: Split | null; gender: Split | null; age: Split | null } | null;
  volunteers: { year: number; people: number; hours: number }[] | null;
  board: { name: string; office: string | null }[] | null;
  results: { people: number | null; areas: { key: ResultArea; n: number; improved: number }[] } | null;
}
/** WCF's tax returns as the public can read them. */
export interface PublicReturn { year: number; revenue: number | null; gifts: number | null; spent: number | null; net: number | null }
export interface PublicReturns { ntee: string | null; page: string; returns: PublicReturn[] }

/** Which question each source answers, so the page can say "Counting" while it is still being read. */
export const FED_BY = {
  facts: ["served", "outcomes", "demographics", "volunteers", "board"], returns: ["ntee", "paper-990"], received: ["sources"], won: ["funders"],
} as const;
export type LiveSource = keyof typeof FED_BY;
export interface LiveData { facts: GrantFacts | null; returns: PublicReturns | null; received: Received | null; won: GrantsData | null }

const n = (x: number): string => x.toLocaleString("en-US");
const some = (x: number, one: string, many = `${one}s`): string => `${n(x)} ${x === 1 ? one : many}`;
const share = (x: number, of: number): string => `${Math.round((100 * x) / of)}%`;
const listed = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

const GROUP_NAMES: Record<string, string> = { Marines: "Marine Corps", "First Responder": "First responders", Others: "All others" };
/** In their own order where they have one (ages), with everyone else last. */
const inOrder = (s: Split): Split["groups"] => [...s.groups].sort((a, b) => Number(a.name === "Others") - Number(b.name === "Others") || (/\d/.test(a.name + b.name) ? a.name.localeCompare(b.name) : b.n - a.n));
const splitLine = (label: string, s: Split | null, served: number): string[] =>
  s ? [`${label}, known for ${n(s.known)} of ${n(served)}: ${inOrder(s).map((g) => `${GROUP_NAMES[g.name] ?? g.name}: ${n(g.n)} (${share(g.n, s.known)})`).join("; ")}.`] : [];

const SOURCE_NAMES: Record<Exclude<Source, "unsorted">, string> = { gifts: "gifts", grants: "grants", events: "events", shop: "website shop", fees: "program fees" };
/** What came in over some months, as amounts and shares. Null when nothing did. */
function moneyLine(when: string, r: Received, months: string[]): string | null {
  const got = totals(r.rows, months), kept = SOURCES.flatMap((s) => (s === "unsorted" ? [] : got.filter((t) => t.name === s && t.amount > 0).map((t) => ({ name: SOURCE_NAMES[s], amount: t.amount }))));
  const all = kept.reduce((t, x) => t + x.amount, 0);
  return all > 0 ? `${when}: ${dollars(Math.round(all))} in all. ${kept.map((x) => `${x.name[0].toUpperCase()}${x.name.slice(1)} ${dollars(Math.round(x.amount))} (${share(x.amount, all)})`).join(", ")}.` : null;
}

/** The answers that update by themselves, by question. One that can't be said is left out, never filled in. */
export function liveAnswers({ facts, returns, received, won }: LiveData, today: string): Partial<Record<string, LiveAnswer>> {
  const out: Partial<Record<string, LiveAnswer>> = {}, year = Number(today.slice(0, 4)), last = year - 1;
  const put = (key: string, answer: string | null | undefined, source: string, note: string | null = null) => { if (answer) out[key] = { answer, source, day: today, note }; };

  const p = facts?.people;
  if (p) {
    const c = p.counts["last-year"], all = c.people.served;
    if (c.veterans) put("served", n(c.veterans), "Salesforce: people served last year with a military branch on their record",
      `${some(all, "person was", "people were")} served in ${last} in all. The others are first responders, or have no branch on their record.`);
    const lines = [...splitLine("Branch or service", p.branch, p.served), ...splitLine("Gender", p.gender, p.served), ...splitLine("Age today", p.age, p.served)];
    if (lines.length) put("demographics", [`${some(p.served, "person", "people")} served so far.`, ...lines].join("\n"), "Salesforce: everyone served in a program", "A group of fewer than 5 is counted under All others.");
  }
  const r = facts?.results;
  if (r?.areas.length && r.people) put("outcomes", [`${n(r.people)} people have answered a check-in after their first one. Comparing their latest answers with their first:`,
    ...(Object.keys(RESULT_AREAS) as ResultArea[]).flatMap((k) => r.areas.filter((a) => a.key === k).map((a) => `${a.improved}% improved on ${RESULT_AREAS[k]}`))].join("\n"),
    "Participants' check-ins, the same results as on the website");
  const v = facts?.volunteers?.filter((x) => x.people > 0) ?? [];
  if (v.length) put("volunteers", [...v].sort((a, b) => a.year - b.year).map((x) => `${x.year === year ? `So far in ${year}` : x.year}: ${some(x.people, "volunteer")}, ${some(x.hours, "hour")}`).join("\n"), "Salesforce: hours checked in or approved");
  if (facts?.board?.length) put("board", facts.board.map((b) => (b.office ? `${b.name}, ${b.office}` : b.name)).join("\n"), "The directors in office on the Board page");

  if (returns) {
    put("ntee", returns.ntee, "The IRS list, as ProPublica shows it");
    const years = returns.returns.map((x) => String(x.year)).sort().reverse();
    if (years.length) put("paper-990", `The tax returns for ${listed(years)} can be read at ${returns.page}`, "ProPublica Nonprofit Explorer");
  }
  if (received) {
    const waiting = totals(received.rows, [...periodMonths(received.today, String(last)), ...periodMonths(received.today, String(year))]).find((t) => t.name === "unsorted");
    const notes = [
      waiting && waiting.amount > 0 ? `${dollars(Math.round(waiting.amount))} is still to be sorted under Giving histories and isn't in these numbers.` : "",
      received.shop === "ok" ? "" : received.shop === "short" ? "Some of the website shop's orders are missing." : "The website shop's sales aren't in these numbers.",
      received.truncated ? "Salesforce had more payments than could be read, so these are too low." : "",
    ].filter(Boolean).join(" ");
    put("sources", [moneyLine(String(last), received, periodMonths(received.today, String(last))), moneyLine(`So far in ${year}`, received, periodMonths(received.today, String(year)))].filter(Boolean).join("\n"),
      "Money received, as on the Finances page", notes || null);
  }
  if (won?.available && won.awarded.length) put("funders", won.awarded.map((g) => `${g.funder && !g.name.startsWith(g.funder) ? `${g.funder}: ` : ""}${g.name}, ${dollars(Math.round(g.amount))}, ${fullDay(g.awardedOn)}`).join("\n"), "Grants won, as in Asked for and won");
  return out;
}

// ── money by year ────────────────────────────────────────────────────────────

const PUBLIC_LINES = ["revenue", "gifts", "spent", "net"] as const satisfies readonly YearLine[];
/** A year's figures: what someone typed, and the public copy of the return for any line nobody typed. fromPublic: nobody typed this year at all. */
export function yearFigures(a: GrantAnswer | undefined, pub: PublicReturn | undefined): { f: YearFigures | null; fromPublic: boolean } {
  const typed = readFigures(a?.answer ?? null);
  if (!pub) return { f: typed, fromPublic: false };
  const f = Object.fromEntries(YEAR_LINES.map(({ key }) => [key, typed?.[key] ?? ((PUBLIC_LINES as readonly string[]).includes(key) ? pub[key as (typeof PUBLIC_LINES)[number]] : null)])) as YearFigures;
  return Object.values(f).some((x) => x !== null) ? { f, fromPublic: !typed } : { f: null, fromPublic: false };
}

// ── two sources that differ ──────────────────────────────────────────────────

/** The parts of a name that say who it is: small words, titles and middle initials left out. */
const nameParts = (name: string): string[] => name.toLowerCase().replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !["dr", "mr", "mrs", "ms", "jr", "sr", "ii", "iii"].includes(w));

/** Where what someone typed and what WCF or the public has elsewhere aren't the same, in words, by question. */
export function differences(answers: GrantAnswer[], { facts, returns, received }: LiveData, today: string): Partial<Record<string, string[]>> {
  const out: Partial<Record<string, string[]>> = {}, by = new Map(answers.map((a) => [a.key, a]));
  const say = (key: string, words: string) => (out[key] ??= []).push(words);
  for (const pub of returns?.returns ?? []) {
    const f = readFigures(by.get(yearKey(pub.year))?.answer ?? null);
    if (f) for (const k of PUBLIC_LINES) {
      const typed = f[k], theirs = pub[k];
      if (typed !== null && theirs !== null && Math.abs(typed - theirs) > 1) say(yearKey(pub.year), `${YEAR_LINES.find((l) => l.key === k)!.label}: ${dollars(typed)} here, ${dollars(theirs)} on the public copy of the return.`);
    }
  }
  const last = Number(today.slice(0, 4)) - 1, filed = yearFigures(by.get(yearKey(last)), returns?.returns.find((r) => r.year === last)).f?.gifts ?? null;
  if (received && filed !== null && !received.truncated) {
    const got = totals(received.rows, periodMonths(received.today, String(last))).filter((t) => t.name === "gifts" || t.name === "grants").reduce((s, t) => s + t.amount, 0);
    if (got > 0 && Math.abs(got - filed) > Math.max(got, filed) * 0.05)
      say(yearKey(last), `Gifts and grants: ${dollars(filed)} on the return, ${dollars(Math.round(got))} in Salesforce. A return can also count event gifts and donated goods.`);
  }
  const typedBoard = by.get("board")?.answer;
  if (typedBoard && facts?.board?.length) {
    const here = new Set(nameParts(typedBoard)), missing = facts.board.filter((b) => !nameParts(b.name).every((w) => here.has(w))).map((b) => b.name);
    if (missing.length) say("board", `The typed list doesn't have ${listed(missing)}, who ${missing.length === 1 ? "is" : "are"} on the Board page.`);
    const lines = typedBoard.split("\n").filter((l) => l.trim()).length;
    if (!missing.length && lines > facts.board.length) say("board", `The typed list has ${some(lines, "line")}, and the Board page has ${some(facts.board.length, "director")}.`);
  }
  return out;
}

/** Everything the page adds to the typed answers. reading: the sources that haven't answered yet. */
export const liveParts = (answers: GrantAnswer[], d: LiveData, reading: LiveSource[], today: string): LiveParts =>
  ({ live: liveAnswers(d, today), waiting: reading.flatMap((s) => [...FED_BY[s]]), off: differences(answers, d, today) });
/** The years someone typed and the ones on the public copy. */
export const yearsKept = (answers: GrantAnswer[], returns: PublicReturns | null): number[] => [...answers.flatMap((a) => { const y = yearOf(a.key); return y !== null && a.answer ? [y] : []; }), ...(returns?.returns.map((r) => r.year) ?? [])];
