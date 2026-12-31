// What updates by itself on Development > Grants (src/lib/grant-live.ts puts it into words):
//   GET /api/grant-answers/now       counted from WCF's own records right now (Apex WCF_GrantFacts), the Development role
//   GET /api/grant-answers/returns   WCF's tax returns as the public can read them, from ProPublica's Nonprofit Explorer
//
// Totals only: a number, a group's name or a director's name and office is passed on, and anything else Salesforce sends is dropped.
// ProPublica is asked for WCF's own public record by its tax ID and hears nothing else, never who asked. Their answer is kept for a day in
// Cloudflare's cache and nowhere else. Nothing here is logged, because no record is read or changed. Never an agent tool.

import type { OutcomesData } from "../src/lib/development";
import { FACT_PERIODS, RESULT_AREAS, type GrantFacts, type PublicReturn, type PublicReturns, type ResultArea, type Split } from "../src/lib/grant-live";
import { cleanOutcomes, sampleOutcomes } from "./development";
import { line, list } from "./member-events";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const whole = (x: unknown, min = 0, max = 1e9): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);

/** A group under 5 never leaves Salesforce. One that did is dropped here, with everything beside it. */
function cleanSplit(x: unknown): Split | null {
  const o = obj(x), known = whole(o.known, 5), groups = list(o.groups).slice(0, 12).map((g) => ({ name: line(g.name, 40), n: whole(g.n, 5) }));
  return known !== null && groups.length > 0 && groups.every((g): g is { name: string; n: number } => !!g.name && g.n !== null) ? { known, groups } : null;
}

export function cleanFacts(raw: unknown, today: string): GrantFacts {
  const o = obj(raw), p = obj(o.people), r = obj(o.results), year = Number(today.slice(0, 4));
  const of = (period: string) => list(p.counts).find((c) => c.period === period);
  const counts = FACT_PERIODS.map((k) => [k, of(k)] as const);
  return {
    asOf: line(o.asOf, 40), today,
    people: counts.every(([, c]) => c) ? {
      counts: Object.fromEntries(counts.map(([k, c]) => { const v = whole(c!.veterans); return [k, { ...cleanOutcomes(c, k), veterans: v !== null && (v === 0 || v >= 5) ? v : null }]; })) as Record<(typeof FACT_PERIODS)[number], OutcomesData & { veterans: number | null }>,
      served: whole(p.served) ?? 0, branch: cleanSplit(p.branch), gender: cleanSplit(p.gender), age: cleanSplit(p.age),
    } : null,
    volunteers: Array.isArray(o.volunteers) ? list(o.volunteers).flatMap((v) => {
      const y = whole(v.year, year - 1, year), people = whole(v.people), hours = typeof v.hours === "number" && v.hours >= 0 && v.hours < 1e7 ? Math.round(v.hours * 4) / 4 : null;
      return y !== null && people !== null && hours !== null ? [{ year: y, people, hours }] : [];
    }) : null,
    board: Array.isArray(o.board) ? list(o.board).slice(0, 60).flatMap((b) => { const name = line(b.name, 80); return name ? [{ name, office: line(b.office, 40) || null }] : []; }) : null,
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
  const money = (x: unknown) => whole(x, -1e9);
  const returns = list(o.filings_with_data).flatMap((f): PublicReturn[] => {
    const year = whole(f.tax_prd_yr, 2000, 2100), assets = money(f.totassetsend), owed = money(f.totliabend);
    return year === null ? [] : [{ year, revenue: money(f.totrevenue), gifts: money(f.totcntrbgfts), spent: money(f.totfuncexpns), net: assets === null || owed === null ? null : assets - owed }];
  });
  // Two returns for one year: the first is the newer one.
  const one = returns.filter((r, i) => returns.findIndex((x) => x.year === r.year) === i).sort((a, b) => b.year - a.year).slice(0, MOST_YEARS);
  return { ntee: typeof org.ntee_code === "string" && /^[A-Z]\d{2}[A-Z0-9]?$/.test(org.ntee_code) ? org.ntee_code : null, page: PAGE, returns: one };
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
  await caches.default.put(key, Response.json(found ? { organization: { ein: EIN, ntee_code: found.ntee }, filings_with_data: list(o.filings_with_data).slice(0, 20) } : {}, { headers: { "Cache-Control": `max-age=${found ? DAY_S : 600}` } }));
  return found;
}

// ── sample data (localhost only; every number and name here is made up) ──────

export const sampleFacts = (today: string): GrantFacts => cleanFacts({
  asOf: new Date().toISOString(),
  people: {
    counts: FACT_PERIODS.map((k) => ({ ...(sampleOutcomes(k, today) as object), period: k, veterans: k === "all" ? 300 : 96 })), served: 393,
    branch: { known: 351, groups: [{ name: "Army", n: 140 }, { name: "Marines", n: 72 }, { name: "Navy", n: 41 }, { name: "Air Force", n: 32 }, { name: "More than one branch", n: 15 }, { name: "First Responder", n: 44 }, { name: "Others", n: 7 }] },
    gender: { known: 380, groups: [{ name: "Male", n: 268 }, { name: "Female", n: 112 }] },
    age: { known: 290, groups: [{ name: "35 to 44", n: 104 }, { name: "45 to 54", n: 81 }, { name: "18 to 34", n: 60 }, { name: "55 to 64", n: 33 }, { name: "Others", n: 12 }] },
  },
  volunteers: [{ year: Number(today.slice(0, 4)), people: 38, hours: 512.5 }, { year: Number(today.slice(0, 4)) - 1, people: 31, hours: 440 }],
  board: [{ name: "Ada Sample", office: "President" }, { name: "Ben Sample", office: "Treasurer" }, { name: "Dee Sample", office: null }],
  results: { people: 64, areas: [{ key: "ptsd", n: 64, improved: 72 }, { key: "regulation", n: 61, improved: 66 }, { key: "wellbeing", n: 63, improved: 70 }] },
}, today);
export const sampleReturns = (today: string): PublicReturns => {
  const last = Number(today.slice(0, 4)) - 1;
  return { ntee: "N62", page: "https://returns.example/sample-walking-club", returns: [
    { year: last - 1, revenue: 39900, gifts: 30100, spent: 41900, net: -300 }, { year: last - 2, revenue: 35200, gifts: 27400, spent: 33000, net: 1000 },
  ] };
};
