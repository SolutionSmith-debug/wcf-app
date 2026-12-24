// "Ads and website results" (Seth and A.J., Dec 24 2026): Meta ads, Google Ads, the Google Ad Grant and Google Analytics on
// one page, for super admins and the community relations track.
//
//   GET /api/marketing?period=30d|90d|12m
//
// This only reads. Each company holds that line too: the Google service account is added as a view-only user, and the Meta
// token has ads_read alone. Google takes its report requests as POST, so ask() below only ever calls the addresses that
// reports() builds: three report addresses. A test holds that.
//
// Totals and campaign names only. Never a person, a page address (some pages are unlisted) or a card. Nothing is saved; the
// answers are kept in this Worker's memory for a few minutes. One source failing never hides the others.

import { Hono } from "hono";
import { SPANS, type AdCampaign, type AdFigures, type AdMonth, type Ads, type Block, type MarketingData, type Site, type Span } from "../src/lib/marketing";
import { b64ToBytes, b64url } from "./crypto";
import { useMock } from "./data";
import { addDays, monthStart, monthsTo, todayEt } from "./development";
import { handleSfError, requireSession } from "./guard";
import { cleanMyTrack, mockMyTrack } from "./my-track";
import { apex } from "./salesforce";
import type { MyTrack } from "../src/lib/tracks";
import type { Env, StaffSession, Vars } from "./types";

const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const SCOPE = { site: "https://www.googleapis.com/auth/analytics.readonly", ads: "https://www.googleapis.com/auth/adwords" } as const;
const TIMEOUT_MS = 12_000;
const FRESH_MS = 10 * 60_000;

/** refused: the source doesn't let the app in, so someone has to fix the access. down: no usable answer. */
class SourceError extends Error {
  constructor(readonly code: "refused" | "down", message: string) {
    super(message);
  }
}

// ── small checks ─────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.map(obj) : []);
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** These companies send most numbers as text. */
function num(x: unknown): number {
  const n = typeof x === "string" && x.trim() ? Number(x) : typeof x === "number" ? x : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}
const whole = (x: unknown) => Math.round(num(x));
const cents = (n: number) => Math.round(n * 100) / 100;
/** An account number as people paste it: "123-456-7890" and "act_123" are fine. */
const digits = (x: string | undefined): string | null => /^(?:act_)?(\d{5,20})$/.exec((x ?? "").replace(/[\s-]/g, ""))?.[1] ?? null;

// ── asking ───────────────────────────────────────────────────────────────────

const reports = {
  site: (property: string) => `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`,
  googleAds: (account: string) => `https://googleads.googleapis.com/v26/customers/${account}/googleAds:search`,
  meta: (account: string) => `https://graph.facebook.com/v27.0/act_${account}/insights`,
};

/** The only call to any of the reports. The key goes in a header, never in the address. */
async function ask(url: string, key: string, body?: unknown, headers: Record<string, string> = {}): Promise<Obj> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    });
  } catch (e) {
    throw new SourceError("down", e instanceof Error ? e.name : "no answer");
  }
  const o = obj(await res.json().catch(() => null));
  if (res.ok) return o;
  // Meta answers 400 for nearly everything and says which in a code: 190 the token, 10 and 200 to 299 the permission.
  const code = num(obj(o.error).code);
  const refused = res.status === 401 || res.status === 403 || (res.status === 400 && (code === 190 || code === 10 || (code >= 200 && code < 300)));
  throw new SourceError(refused ? "refused" : "down", `answered ${res.status}, code ${code}`);
}

const keys = new Map<string, { key: string; until: number }>();
/** A one-hour key for one Google service, signed for with the service account's own key. */
async function googleKey(env: Env, scope: string): Promise<string> {
  const had = keys.get(scope);
  if (had && had.until > Date.now()) return had.key;
  let signed: string;
  try {
    const file = obj(JSON.parse(env.GOOGLE_REPORTS_KEY ?? ""));
    const pem = String(file.private_key).replace(/-----[^-]+-----|\s/g, "");
    const signer = await crypto.subtle.importKey("pkcs8", b64ToBytes(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const part = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o))), at = Math.floor(Date.now() / 1000);
    const claim = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: String(file.client_email), scope, aud: GOOGLE_TOKEN, iat: at, exp: at + 3600 })}`;
    signed = `${claim}.${b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signer, new TextEncoder().encode(claim))))}`;
  } catch {
    throw new SourceError("refused", "the Google key can't be read"); // never the reason: it could quote the key
  }
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signed }).toString(),
    });
  } catch (e) {
    throw new SourceError("down", e instanceof Error ? e.name : "no answer");
  }
  const key = obj(await res.json().catch(() => null)).access_token;
  if (!res.ok || typeof key !== "string" || !key) throw new SourceError(res.status === 400 || res.status === 401 ? "refused" : "down", `sign-in ${res.status}`);
  keys.set(scope, { key, until: Date.now() + 50 * 60_000 });
  return key;
}

// ── each source ──────────────────────────────────────────────────────────────

interface Dates { from: string; to: string; yearFrom: string; months: string[] }
function datesFor(period: Span, today: string): Dates {
  const yearFrom = monthStart(today, 11);
  return { from: period === "12m" ? yearFrom : addDays(today, period === "90d" ? -89 : -29), to: today, yearFrom, months: monthsTo(today, 12) };
}
const monthIn = (d: Dates, x: unknown): string | null => { const m = String(x ?? "").slice(0, 7); return d.months.includes(m) ? m : null; };

async function readGoogleAds(env: Env, account: string, d: Dates): Promise<Ads> {
  const key = await googleKey(env, SCOPE.ads), manager = digits(env.GOOGLE_ADS_MANAGER);
  const rows = async (query: string) => list((await ask(reports.googleAds(account), key, { query }, manager ? { "login-customer-id": manager } : {})).results);
  const what = "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions";
  const during = (from: string) => `segments.date BETWEEN '${from}' AND '${d.to}'`;
  const figures = (r: Obj): AdFigures => {
    const m = obj(r.metrics);
    return { spend: cents(num(m.costMicros) / 1e6), views: whole(m.impressions), clicks: whole(m.clicks), results: Math.round(num(m.conversions) * 10) / 10 };
  };
  const [total, months, campaigns] = await Promise.all([
    rows(`SELECT ${what} FROM customer WHERE ${during(d.from)}`),
    rows(`SELECT segments.month, ${what} FROM customer WHERE ${during(d.yearFrom)}`),
    rows(`SELECT campaign.name, ${what} FROM campaign WHERE ${during(d.from)} AND metrics.impressions > 0 ORDER BY metrics.cost_micros DESC LIMIT 50`),
  ]);
  return {
    total: figures(total[0] ?? {}),
    months: months.flatMap((r): AdMonth[] => { const month = monthIn(d, obj(r.segments).month); return month ? [{ month, ...figures(r) }] : []; }),
    campaigns: campaigns.slice(0, 50).map((r): AdCampaign => ({ name: text(obj(r.campaign).name, 120) || "No name", ...figures(r) })),
  };
}

async function readMeta(env: Env, account: string, d: Dates): Promise<Ads> {
  const rows = async (from: string, more: Record<string, string>) => {
    const u = new URL(reports.meta(account));
    u.search = new URLSearchParams({ time_range: JSON.stringify({ since: from, until: d.to }), limit: "50", ...more }).toString();
    return list((await ask(u.href, env.META_ADS_TOKEN!)).data);
  };
  const what = "spend,impressions,inline_link_clicks";
  // Meta counts a "result" differently for every kind of ad, so none is shown.
  const figures = (r: Obj): AdFigures => ({ spend: cents(num(r.spend)), views: whole(r.impressions), clicks: whole(r.inline_link_clicks), results: null });
  const [total, months, campaigns] = await Promise.all([
    rows(d.from, { level: "account", fields: what }),
    rows(d.yearFrom, { level: "account", fields: what, time_increment: "monthly" }),
    rows(d.from, { level: "campaign", fields: `campaign_name,${what}`, sort: "spend_descending" }),
  ]);
  return {
    total: figures(total[0] ?? {}),
    months: months.flatMap((r): AdMonth[] => { const month = monthIn(d, r.date_start); return month ? [{ month, ...figures(r) }] : []; }),
    campaigns: campaigns.slice(0, 50).map((r): AdCampaign => ({ name: text(r.campaign_name, 120) || "No name", ...figures(r) })),
  };
}

async function readSite(env: Env, property: string, d: Dates): Promise<Site> {
  const metrics = [{ name: "sessions" }, { name: "activeUsers" }];
  const range = (startDate: string) => ({ dateRanges: [{ startDate, endDate: d.to }] });
  const o = await ask(reports.site(property), await googleKey(env, SCOPE.site), { requests: [
    { ...range(d.from), metrics },
    { ...range(d.yearFrom), metrics, dimensions: [{ name: "yearMonth" }] },
    { ...range(d.from), metrics: metrics.slice(0, 1), dimensions: [{ name: "sessionDefaultChannelGroup" }], orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: "12" },
  ] });
  const got = list(o.reports);
  if (got.length !== 3) throw new SourceError("down", "a report is missing");
  const [total, months, channels] = got.map((r) => list(r.rows).map((x) => ({ name: list(x.dimensionValues)[0]?.value, n: list(x.metricValues).map((v) => whole(v.value)) })));
  return {
    total: { visits: total[0]?.n[0] ?? 0, visitors: total[0]?.n[1] ?? 0 },
    months: months.flatMap((r) => { const month = monthIn(d, String(r.name).replace(/^(\d{4})(\d{2})$/, "$1-$2")); return month ? [{ month, visits: r.n[0] ?? 0, visitors: r.n[1] ?? 0 }] : []; }),
    channels: channels.map((r) => ({ name: text(r.name, 60) || "Unassigned", visits: r.n[0] ?? 0 })),
  };
}

const kept = new Map<string, { until: number; value: unknown }>();
/** Tests: forget what is in memory. */
export function forgetMarketing(): void {
  kept.clear();
  keys.clear();
}

async function block<T extends object>(name: string, about: string, account: string | null, read: (account: string) => Promise<T>): Promise<Block<T>> {
  if (!account) return { state: "off" };
  const id = `${name}|${account}|${about}`, had = kept.get(id);
  if (had && had.until > Date.now()) return { state: "ok", ...(had.value as T) };
  try {
    const value = await read(account);
    if (kept.size > 40) kept.clear();
    kept.set(id, { until: Date.now() + FRESH_MS, value });
    return { state: "ok", ...value };
  } catch (e) {
    if (!(e instanceof SourceError)) throw e;
    console.error("marketing", name, e.code, e.message);
    return { state: e.code };
  }
}

// ── the route ────────────────────────────────────────────────────────────────

const maySee = (m: MyTrack) => m.track === "community" || m.roles.includes("WCF_Super_Admin");
/** Salesforce says, for this request: no answer means no, never "show it anyway" as the menu does. */
const holds = async (env: Env, s: StaffSession) => maySee(cleanMyTrack(await apex<unknown>(env, s, "GET", "/me")));

export const marketing = new Hono<{ Bindings: Env; Variables: Vars }>();
marketing.use("*", requireSession);
marketing.get("/", async (c) => {
  const mock = useMock(c.env, c.req.url);
  try {
    if (!(mock ? maySee(mockMyTrack(c.env)) : await holds(c.env, c.get("session")))) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  const period = SPANS.find((s) => s.key === (c.req.query("period") ?? "30d"))?.key;
  if (!period) return c.json({ error: "bad_request" }, 400);
  const today = todayEt(), d = datesFor(period, today), about = `${period}|${today}`, env = c.env;
  const google = (x: string | undefined) => (env.GOOGLE_REPORTS_KEY ? digits(x) : null);
  const top = { asOf: new Date().toISOString(), today, period, months: d.months };
  if (mock) return c.json({ ...top, ...sample(d, period) } satisfies MarketingData);
  const [meta, paidGoogle, grant, site] = await Promise.all([
    block("meta", about, env.META_ADS_TOKEN ? digits(env.META_ADS_ACCOUNT) : null, (a) => readMeta(env, a, d)),
    block("google", about, google(env.GOOGLE_ADS_ACCOUNT), (a) => readGoogleAds(env, a, d)),
    block("grant", about, google(env.GOOGLE_GRANT_ACCOUNT), (a) => readGoogleAds(env, a, d)),
    block("site", about, google(env.GA_PROPERTY), (a) => readSite(env, a, d)),
  ]);
  return c.json({ ...top, meta, google: paidGoogle, grant, site } satisfies MarketingData);
});

// ── sample data (localhost only; every figure and campaign here is made up) ──

function sample(d: Dates, period: Span): Pick<MarketingData, "meta" | "google" | "grant" | "site"> {
  const share = period === "12m" ? 11 : period === "90d" ? 3 : 1;
  const ads = (base: number, perClick: number, rate: number, counts: boolean, names: [string, number][]): Block<Ads> => {
    const of = (spend: number): AdFigures => { const clicks = Math.round(spend / perClick); return { spend: cents(spend), clicks, views: Math.round(clicks / rate), results: counts ? Math.round(clicks * 0.04) : null }; };
    return {
      state: "ok", total: of(base * share),
      months: d.months.map((month, i) => ({ month, ...of(base * (0.7 + ((i * 5) % 7) / 10) * (i === 11 ? 0.75 : 1)) })),
      campaigns: names.map(([name, part]) => ({ name, ...of(base * share * part) })),
    };
  };
  const visits = (i: number) => Math.round(2100 + ((i * 7) % 5) * 260 + i * 45), now = visits(11) * share;
  return {
    meta: ads(420, 0.84, 0.014, false, [["Sample: Holiday giving", 0.5], ["Sample: Volunteer day", 0.3], ["Sample: Newsletter sign-up", 0.2]]),
    google: ads(260, 1.9, 0.041, true, [["Sample: Charity golf day", 0.65], ["Sample: Shop", 0.35]]),
    grant: ads(3150, 2.6, 0.062, true, [["Sample: Service dogs for veterans", 0.55], ["Sample: Resiliency program", 0.3], ["Sample: Ways to help", 0.15]]),
    site: {
      state: "ok", total: { visits: now, visitors: Math.round(now * 0.74) },
      months: d.months.map((month, i) => ({ month, visits: visits(i), visitors: Math.round(visits(i) * 0.76) })),
      channels: ([["Paid Search", 0.34], ["Direct", 0.24], ["Organic Search", 0.21], ["Organic Social", 0.12], ["Email", 0.06], ["Referral", 0.03]] as const).map(([name, part]) => ({ name, visits: Math.round(now * part) })),
    },
  };
}
