// What updates by itself on Development > Grants (src/lib/grant-live.ts puts it into words):
//   GET /api/grant-answers/now       counted from WCF's own records right now (Apex WCF_GrantFacts), the Development role
//   GET /api/grant-answers/returns   WCF's tax returns as the public can read them, from ProPublica's Nonprofit Explorer
//
// Totals only: a number is passed on, and anything else Salesforce sends is dropped.
// ProPublica is asked for WCF's own public record by its tax ID and hears nothing else, never who asked. Their answer is kept for a day in
// Cloudflare's cache and nowhere else. Nothing here is logged, because no record is read or changed. Never an agent tool.

import type { OutcomesData } from "../src/lib/development";
import { FACT_PERIODS, RESULT_AREAS, type FactPeriod, type GrantFacts, type PublicReturn, type PublicReturns, type ResultArea } from "../src/lib/grant-live";
import { cleanOutcomes, sampleOutcomes } from "./development";
import { line, list } from "./member-events";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const whole = (x: unknown, min = 0, max = 1e9): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);

export function cleanFacts(raw: unknown, today: string): GrantFacts {
  const o = obj(raw), r = obj(o.results), counts = FACT_PERIODS.map((k) => [k, list(o.counts).find((c) => c.period === k)] as const);
  return {
    asOf: line(o.asOf, 40), today,
    // A group under 5 never leaves Salesforce. One that did is dropped here.
    counts: counts.every(([, c]) => c) ? Object.fromEntries(counts.map(([k, c]) => {
      const v = whole(c!.veterans);
      return [k, { ...cleanOutcomes(c, k), veterans: v !== null && (v === 0 || v >= 5) ? v : null }];
    })) as Record<FactPeriod, OutcomesData & { veterans: number | null }> : null,
    results: o.results ? {
      people: whole(r.people, 5),
      areas: list(r.areas).flatMap((a) => { const n = whole(a.n, 5), improved = whole(a.improved, 0, 100); return typeof a.key === "string" && Object.hasOwn(RESULT_AREAS, a.key) && n !== null && improved !== null ? [{ key: a.key as ResultArea, n, improved }] : []; }),
    } : null,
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

export const sampleFacts = (today: string): GrantFacts => cleanFacts({
  asOf: new Date().toISOString(),
  counts: FACT_PERIODS.map((k) => ({ ...(sampleOutcomes(k, today) as object), period: k, veterans: k === "all" ? 300 : 96 })),
  results: { people: 64, areas: [{ key: "ptsd", n: 64, improved: 72 }, { key: "regulation", n: 61, improved: 66 }, { key: "wellbeing", n: 63, improved: 70 }] },
}, today);
export const sampleReturns = (today: string): PublicReturns => {
  const last = Number(today.slice(0, 4)) - 1;
  return { page: "https://returns.example/sample-walking-club", returns: [{ year: last - 1, revenue: 40700 }, { year: last - 2, revenue: 35200 }] };
};
