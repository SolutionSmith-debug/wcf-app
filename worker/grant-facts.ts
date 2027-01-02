// What updates by itself on Development > Grants (src/lib/grant-live.ts and grant-results.ts put it into words):
//   GET /api/grant-answers/now       counted from WCF's own records right now (Apex WCF_GrantFacts), the Development role
//   GET /api/grant-answers/results   the Resiliency Program's check-in results alone, and as a one-page PDF (grant-results-pdf.ts)
//   GET /api/grant-answers/returns   WCF's tax returns as the public can read them, from ProPublica's Nonprofit Explorer
//
// Totals only: a number is passed on, and anything else Salesforce sends is dropped.
// ProPublica is asked for WCF's own public record by its tax ID and hears nothing else, never who asked. Their answer is kept for a day in
// Cloudflare's cache and nowhere else. Nothing here is logged, because no record is read or changed. Never an agent tool.

import { FACT_PERIODS, type GrantFacts, type PublicReturn, type PublicReturns } from "../src/lib/grant-live";
import { RESULT_AREAS, resultArea, type ProgramResults, type ProgramResultsPage, type ResultArea, type ResultRow } from "../src/lib/grant-results";
import { cleanOutcomes, sampleOutcomes } from "./development";
import { line, list } from "./member-events";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const whole = (x: unknown, min = 0, max = 1e9): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);

/** The check-in results. A figure for fewer than 5 people, or one off its scale, is dropped here whatever Salesforce says. */
function cleanResults(raw: unknown): ProgramResults {
  const r = obj(raw), people = whole(r.people, 5), dog = whole(r.withDog, 5);
  const month = (x: unknown): string | null => (typeof x === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(x) ? x : null);
  const areas = list(r.areas).flatMap((a): ResultRow[] => {
    if (typeof a.key !== "string" || !Object.hasOwn(RESULT_AREAS, a.key)) return [];
    const key = a.key as ResultArea, { min, max } = resultArea(key), n = whole(a.n, 5), improved = whole(a.improved, 0, 100);
    const on = (x: unknown): number | null => (typeof x === "number" && x >= min && x <= max ? x : null), start = on(a.start), latest = on(a.latest);
    return n === null || improved === null || start === null || latest === null ? [] : [{ key, n, start, latest, improved }];
  });
  return {
    people, started: whole(r.started, 5), withDog: dog !== null && people !== null && people - dog >= 5 ? dog : null, start: month(r.start), end: month(r.end), weeks: whole(r.weeks, 1, 520),
    areas: (Object.keys(RESULT_AREAS) as ResultArea[]).flatMap((k) => areas.find((a) => a.key === k) ?? []),
  };
}
export function cleanProgramResults(raw: unknown, today: string, practice: boolean): ProgramResultsPage {
  const o = obj(raw);
  return { asOf: line(o.asOf, 40), today, practice, results: o.results ? cleanResults(o.results) : null };
}

export function cleanFacts(raw: unknown, today: string): GrantFacts {
  const o = obj(raw), counts = FACT_PERIODS.map((k) => [k, list(o.counts).find((c) => c.period === k)] as const);
  return {
    asOf: line(o.asOf, 40), today,
    // A group under 5 never leaves Salesforce. One that did is dropped here.
    counts: counts.every(([, c]) => c) ? Object.fromEntries(counts.map(([k, c]) => {
      const v = whole(c!.veterans), said = v !== null && (v === 0 || v >= 5) ? v : null;
      return [k, { ...cleanOutcomes(c, k), veterans: said, veteransAtLeast: said === null ? whole(c!.veteransAtLeast, 5) : null }];
    })) as NonNullable<GrantFacts["counts"]> : null,
    results: o.results ? cleanResults(o.results) : null,
  };
}

// ── the public tax returns ───────────────────────────────────────────────────

/** WCF's tax ID, which its receipts and the IRS print too. */
const EIN = "814094917", SITE = "https://projects.propublica.org/nonprofits", PAGE = `${SITE}/organizations/${EIN}`;
const DAY_S = 86_400, MOST_YEARS = 6;

/** From their answer to ours. Null when it isn't about WCF. */
export function cleanReturns(raw: unknown): PublicReturns | null {
  const o = obj(raw), org = obj(o.organization);
  if (String(org.ein) !== EIN) return null;
  const returns = list(o.filings_with_data).flatMap((f): PublicReturn[] => {
    const year = whole(f.tax_prd_yr, 2000, 2100);
    return year === null ? [] : [{ year, revenue: whole(f.totrevenue) }];
  });
  // Two returns for one year: the first is the newer one.
  const one = returns.filter((r, i) => returns.findIndex((x) => x.year === r.year) === i).sort((a, b) => b.year - a.year).slice(0, MOST_YEARS);
  return { page: PAGE, returns: one };
}

/** Null when they didn't answer. That is remembered for ten minutes, so a page that is opened again and again doesn't keep asking. */
export async function publicReturns(): Promise<PublicReturns | null> {
  const key = new Request(`https://grant-returns.invalid/${EIN}`), kept = await caches.default.match(key);
  if (kept) return cleanReturns(await kept.json());
  let said: unknown = {};
  try {
    const res = await fetch(`${SITE}/api/v2/organizations/${EIN}.json`, { headers: { Accept: "application/json", "User-Agent": "NonprofitLookup/1.0" }, signal: AbortSignal.timeout(8000) });
    if (res.ok) said = await res.json(); else console.error("grant_returns_failed", res.status);
  } catch (e) {
    console.error("grant_returns_failed", e instanceof Error ? e.name : "error");
  }
  const found = cleanReturns(said), o = obj(said);
  // Kept as they sent it, cut down to what is read here, so the same checks run on it again.
  await caches.default.put(key, Response.json(found ? { organization: { ein: EIN }, filings_with_data: list(o.filings_with_data).slice(0, 20) } : {}, { headers: { "Cache-Control": `max-age=${found ? DAY_S : 600}` } }));
  return found;
}

// ── sample data (localhost only; every number and name here is made up) ──────

const SAMPLE_RESULTS = {
  people: 64, started: 90, withDog: 12, start: "2025-02", end: "2026-11", weeks: 26,
  areas: [
    { key: "ptsd", n: 64, improved: 72, start: 44, latest: 35.5 }, { key: "wellbeing", n: 63, improved: 70, start: 38.5, latest: 52.3 }, { key: "regulation", n: 61, improved: 66, start: 47.2, latest: 40.1 },
    { key: "resilience", n: 64, improved: 61, start: 22.4, latest: 26 }, { key: "support", n: 64, improved: 55, start: 4.1, latest: 4.65 }, { key: "copingHealthy", n: 60, improved: 48, start: 2.5, latest: 2.44 },
    { key: "copingUnhealthy", n: 60, improved: 63, start: 2.1, latest: 1.84 }, { key: "anxiety", n: 21, improved: 62, start: 11.3, latest: 8 },
  ],
};
export const sampleProgramResults = (today: string): ProgramResultsPage => cleanProgramResults({ asOf: new Date().toISOString(), results: SAMPLE_RESULTS }, today, true);
export const sampleFacts = (today: string): GrantFacts => cleanFacts({
  asOf: new Date().toISOString(),
  counts: FACT_PERIODS.map((k) => ({ ...(sampleOutcomes(k, today) as object), period: k, ...(k === "ytd" ? { veterans: null, veteransAtLeast: 127 } : { veterans: k === "all" ? 300 : 96 }) })),
  results: SAMPLE_RESULTS,
}, today);
export const sampleReturns = (today: string): PublicReturns => {
  const last = Number(today.slice(0, 4)) - 1;
  return { page: "https://returns.example/sample-walking-club", returns: [{ year: last - 1, revenue: 40700 }, { year: last - 2, revenue: 35200 }] };
};
