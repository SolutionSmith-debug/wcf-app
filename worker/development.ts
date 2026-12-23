// Development: gifts, recurring and lapsed donors, shop orders, newsletter sign-ups, the donor map, grants and the
// funder outcome report. Staff only, and only those Salesforce gives the WCF Development permission set: every route
// asks Salesforce (WCF_AppDevelopment) as the signed-in user first, and Salesforce answers 403 to anyone else.
//
//   GET /api/development/overview      gifts this year and last, by month, type and campaign; who gave; recent gifts; recurring; lapsed
//   GET /api/development/signups       newsletter sign-ups by month (counts from Mailchimp, through Salesforce)
//   GET /api/development/shop          the website shop's totals (WCF's add-on on the site, shop.ts)
//   GET /api/development/geography?show=donors|shop&level=state|county&months=12|24
//   GET /api/development/grants        grant pipeline
//   GET /api/development/outcomes?period=ytd|last-year|12m|all   the funder report: counts only
//
// The donor map: Salesforce sends donors by state and by 5-digit ZIP code; here the ZIP codes become counties and are
// dropped, so no ZIP code reaches the browser. A county with fewer than 5 donors or orders says "fewer than 5", never
// the number, and no county shows money. No pins, no addresses.
// Never for marketing: the October 2026 Contact import (Salesforce leaves those people off the lapsed list).

import { Hono } from "hono";
import {
  COUNTY_MIN, STATES, type DevelopmentOverview, type GeoLevel, type GeoMonths, type GeoRow, type GeoShow, type GeographyData,
  type DonorsBlock, type GiftsBlock, type GrantsData, type LapsedBlock, type Money, type OutcomesData, type OutcomesPeriod, type RecurringBlock,
  type RecurringRow, type ShopData, type SignupsData,
} from "../src/lib/development";
import { useMock } from "./data";
import { handleSfError, requireSession, type C } from "./guard";
import { apex, SalesforceError } from "./salesforce";
import type { Env, Vars } from "./types";
import { ShopError, shopConfigured } from "./shop";
import { PAID, fetchOrders, type WooOrder } from "./woo";
import { countyOf } from "./zip-county";

// ── small checks ─────────────────────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lineOrNull = (x: unknown, max: number): string | null => line(x, max) || null;
const ymd = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
const monthKey = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x) ? x : null);
/** A whole number from 0 up. */
const int = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.min(Math.trunc(x), 1e9) : 0);
/** Money, to the cent. */
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : 0);
const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
/** A link into the signed-in user's own org, built here; null in sample data or for anything that isn't an Id. */
const link = (instanceUrl: string, id: unknown): string | null =>
  instanceUrl && typeof id === "string" && SF_ID.test(id) ? new URL(`/${id}`, instanceUrl).href : null;

/** Today in Eastern time (WCF's working day), as Salesforce counts it. */
export const todayEt = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The first day of the month `n` months before `day`'s month. */
export function monthStart(day: string, n: number): string {
  const d = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
}
/** The last `n` months up to `day`'s, oldest first, as YYYY-MM. */
export function monthsTo(day: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => monthStart(day, n - 1 - i).slice(0, 7));
}

// ── Salesforce's answers, field by field ─────────────────────────────────────

const cleanMoney = (x: unknown): Money => {
  const o = obj(x);
  return { amount: num(o.amount), gifts: int(o.gifts), donors: int(o.donors) };
};
const noMoney: Money = { amount: 0, gifts: 0, donors: 0 };

function cleanGifts(x: unknown, sf: string): GiftsBlock {
  const g = obj(x);
  const ok = g.available === true;
  const keyed = <K extends string>(rows: unknown, key: K, max: number) =>
    list(rows).flatMap((r) => {
      const k = line(r[key], 80);
      return k ? [{ ...cleanMoney(r), [key]: k } as Money & Record<K, string>] : [];
    }).slice(0, max);
  return {
    available: ok, truncated: ok && g.truncated === true,
    yearToDate: ok ? cleanMoney(g.yearToDate) : noMoney, lastYearToDate: ok ? cleanMoney(g.lastYearToDate) : noMoney,
    lastYear: ok ? cleanMoney(g.lastYear) : noMoney, recent: ok ? cleanMoney(g.recent) : noMoney, recentDays: int(g.recentDays) || 30,
    months: ok ? list(g.months).flatMap((r) => {
      const month = monthKey(r.month);
      return month ? [{ month, ...cleanMoney(r) }] : [];
    }).sort((a, b) => a.month.localeCompare(b.month)).slice(-24) : [],
    types: ok ? keyed(g.types, "type", 20) : [],
    campaigns: ok ? keyed(g.campaigns, "campaign", 8) : [],
    recentGifts: ok ? list(g.recentGifts).map((r) => ({
      date: ymd(r.date), donor: line(r.donor, 160) || "Unknown donor", donorUrl: link(sf, r.donorId), giftUrl: link(sf, r.id),
      amount: num(r.amount), type: line(r.type, 60) || "Donation", campaign: lineOrNull(r.campaign, 80),
      recurring: r.recurring === true, thanked: r.thanked === true,
    })).slice(0, 50) : [],
    thanksWaiting: ok ? int(g.thanksWaiting) : 0, thanksDays: int(g.thanksDays) || 60,
    unsorted: ok ? { count: int(obj(g.unsorted).count), amount: num(obj(g.unsorted).amount) } : { count: 0, amount: 0 },
  };
}

const SIZES = [0, 50, 100, 250, 500, 1000, 5000];
function cleanDonors(x: unknown, sf: string): DonorsBlock {
  const d = obj(x);
  const ok = d.available === true;
  return {
    available: ok, donors: ok ? int(d.donors) : 0, gifts: ok ? int(d.gifts) : 0, amount: ok ? num(d.amount) : 0,
    fresh: ok ? int(d.fresh) : 0, again: ok ? int(d.again) : 0, typical: ok ? num(d.typical) : 0, largest: ok ? num(d.largest) : 0,
    recurring: ok ? cleanMoney(d.recurring) : noMoney,
    months: ok ? list(d.months).flatMap((r) => {
      const month = monthKey(r.month);
      return month ? [{ month, fresh: int(r.fresh), back: int(r.back) }] : [];
    }).sort((a, b) => a.month.localeCompare(b.month)).slice(-12) : [],
    sizes: ok ? SIZES.map((least) => {
      const r = list(d.sizes).find((s) => s.least === String(least)) ?? {};
      return { least, amount: num(r.amount), gifts: int(r.gifts) };
    }) : [],
    top: ok ? list(d.top).map((r) => ({
      donor: line(r.donor, 160) || "Unknown donor", donorUrl: link(sf, r.donorId), amount: num(r.amount), gifts: int(r.gifts), since: ymd(r.since),
    })).slice(0, 10) : [],
    topAmount: ok ? num(d.topAmount) : 0,
  };
}

function cleanLapsed(x: unknown, sf: string): LapsedBlock {
  const l = obj(x);
  const ok = l.available === true;
  return {
    available: ok, count: ok ? int(l.count) : 0, leftOff: ok ? int(l.leftOff) : 0,
    rows: ok ? list(l.rows).map((r) => ({
      donor: line(r.donor, 160) || "Unknown donor", donorUrl: link(sf, r.donorId), lastGiftOn: ymd(r.lastGiftOn),
      lastGift: num(r.lastGift), priorYear: num(r.priorYear),
    })).slice(0, 50) : [],
    priorDonors: ok ? int(l.priorDonors) : 0, retained: ok ? int(l.retained) : 0, newOrReturning: ok ? int(l.newOrReturning) : 0,
  };
}

const RD_STATUS = ["Active", "Lapsed", "Paused", "Closed"];
function cleanRecurringRows(x: unknown, sf: string): RecurringRow[] {
  return list(x).map((r) => ({
    url: link(sf, r.id), donor: line(r.donor, 160) || "Unknown donor", amount: num(r.amount), schedule: line(r.schedule, 40) || "Monthly",
    status: RD_STATUS.find((s) => s === r.status) ?? "Unknown", reason: lineOrNull(r.reason, 80), failedPayments: int(r.failedPayments),
    lastPaidOn: ymd(r.lastPaidOn), nextOn: ymd(r.nextOn), endedOn: ymd(r.endedOn),
  })).slice(0, 50);
}
function cleanRecurring(x: unknown, sf: string): RecurringBlock {
  const r = obj(x);
  const ok = r.available === true;
  return {
    available: ok, active: ok ? int(r.active) : 0, monthlyValue: ok ? num(r.monthlyValue) : 0, newThisMonth: ok ? int(r.newThisMonth) : 0,
    attention: ok ? cleanRecurringRows(r.attention, sf) : [], ended: ok ? cleanRecurringRows(r.ended, sf) : [], endedDays: int(r.endedDays) || 90,
  };
}

export function cleanOverview(x: unknown, instanceUrl: string): DevelopmentOverview {
  const o = obj(x);
  return {
    asOf: line(o.asOf, 40), today: ymd(o.today),
    gifts: cleanGifts(o.gifts, instanceUrl), donors: cleanDonors(o.donors, instanceUrl), lapsed: cleanLapsed(o.lapsed, instanceUrl), recurring: cleanRecurring(o.recurring, instanceUrl),
  };
}

export function cleanSignups(x: unknown): SignupsData {
  const o = obj(x);
  const ok = o.available === true;
  const count = (v: unknown) => (typeof v === "number" ? int(v) : null);
  return {
    available: ok, asOf: line(o.asOf, 40),
    subscribed: ok ? count(o.subscribed) : null, unsubscribedAll: ok ? count(o.unsubscribedAll) : null, cleaned: ok ? count(o.cleaned) : null,
    signups: ok ? int(o.signups) : 0, added: ok ? int(o.added) : 0, unsubscribes: ok ? int(o.unsubscribes) : 0,
    months: ok ? list(o.months).flatMap((r) => {
      const month = monthKey(r.month);
      return month ? [{ month, signups: int(r.signups), added: int(r.added), unsubscribes: int(r.unsubscribes) }] : [];
    }).sort((a, b) => a.month.localeCompare(b.month)).slice(-24) : [],
  };
}

export function cleanGrants(x: unknown, sf: string): GrantsData {
  const o = obj(x);
  const ok = o.available === true;
  const d = obj(o.deliverables);
  return {
    available: ok, asOf: line(o.asOf, 40), today: ymd(o.today),
    open: ok ? list(o.open).map((r) => ({
      url: link(sf, r.id), name: line(r.name, 120) || "Grant", funder: lineOrNull(r.funder, 120), stage: line(r.stage, 60) || "Unknown",
      requested: num(r.requested), decisionOn: ymd(r.decisionOn), nextDueOn: ymd(r.nextDueOn), renewal: r.renewal === true,
      owner: lineOrNull(r.owner, 120), overdue: r.overdue === true,
    })).slice(0, 300) : [],
    stages: ok ? list(o.stages).flatMap((r) => {
      const stage = line(r.stage, 60);
      return stage ? [{ stage, count: int(r.count), requested: num(r.requested) }] : [];
    }).slice(0, 30) : [],
    awarded: ok ? list(o.awarded).map((r) => ({
      url: link(sf, r.id), name: line(r.name, 120) || "Grant", funder: lineOrNull(r.funder, 120), amount: num(r.amount),
      awardedOn: ymd(r.awardedOn), periodEndsOn: ymd(r.periodEndsOn),
    })).slice(0, 100) : [],
    awardedTotal: ok ? num(o.awardedTotal) : 0, declined: ok ? int(o.declined) : 0,
    ending: ok ? list(o.ending).map((r) => ({
      url: link(sf, r.id), name: line(r.name, 120) || "Grant", funder: lineOrNull(r.funder, 120), amount: num(r.amount), periodEndsOn: ymd(r.periodEndsOn),
    })).slice(0, 50) : [],
    deliverables: {
      available: ok && d.available === true, days: int(d.days) || 90,
      rows: ok && d.available === true ? list(d.rows).map((r) => ({
        url: link(sf, r.id), type: line(r.type, 40) || "Deliverable", dueOn: ymd(r.dueOn), overdue: r.overdue === true,
        grant: lineOrNull(r.grant, 120), funder: lineOrNull(r.funder, 120),
      })).slice(0, 100) : [],
    },
  };
}

export const PERIODS: OutcomesPeriod[] = ["ytd", "last-year", "12m", "all"];
/** Counts only: anything that isn't one of these whole numbers is dropped. */
export function cleanOutcomes(x: unknown, period: OutcomesPeriod): OutcomesData {
  const o = obj(x), r = obj(o.resiliency), s = obj(o.serviceDog), c = obj(o.community), p = obj(o.people);
  return {
    asOf: line(o.asOf, 40), period, from: ymd(o.from), to: ymd(o.to),
    resiliency: {
      intakes: int(r.intakes), classesStarted: int(r.classesStarted), enrolled: int(r.enrolled), finished: int(r.finished),
      checkins: int(r.checkins), checkinPeople: int(r.checkinPeople),
    },
    serviceDog: {
      applications: int(s.applications), placements: int(s.placements), handlers: int(s.handlers),
      activePlacementsNow: int(s.activePlacementsNow), dogsInTrainingNow: int(s.dogsInTrainingNow),
    },
    community: { signups: int(c.signups), people: int(c.people) },
    people: { served: int(p.served), states: int(p.states) },
  };
}

// ── the shop ─────────────────────────────────────────────────────────────────

const RECENT_ORDERS = 10;
const NOT_CONNECTED: Omit<ShopData, "asOf"> = {
  configured: false, available: false, yearToDate: { orders: 0, sales: 0 }, recent: { orders: 0, sales: 0 }, recentDays: 30, months: [],
  waitingToShip: 0, refunds: { orders: 0, amount: 0 }, topProducts: [], recentOrders: [], truncated: false,
};

/** Totals from shaped orders (newest first). Sales are paid orders (processing or completed); refunds are counted apart. */
export function shopSummary(orders: WooOrder[], today: string, truncated: boolean): ShopData {
  const yearStart = `${today.slice(0, 4)}-01-01`, recentFrom = addDays(today, -29);
  const months = new Map(monthsTo(today, 12).map((m) => [m, { month: m, orders: 0, sales: 0 }]));
  const ytd = { orders: 0, sales: 0 }, recent = { orders: 0, sales: 0 }, refunds = { orders: 0, amount: 0 };
  const products = new Map<string, { name: string; quantity: number; sales: number }>();
  let waitingToShip = 0;
  const add = (t: { orders: number; sales: number }, total: number) => { t.orders++; t.sales = Math.round((t.sales + total) * 100) / 100; };
  for (const o of orders) {
    if (o.status === "processing") waitingToShip++;
    if (o.status === "refunded") { refunds.orders++; refunds.amount += o.total; continue; }
    if (o.refunded > 0) { refunds.orders++; refunds.amount += o.refunded; }
    if (!PAID.includes(o.status) || !o.date) continue;
    if (o.date >= yearStart) add(ytd, o.total);
    if (o.date >= recentFrom) add(recent, o.total);
    const m = months.get(o.date.slice(0, 7));
    if (m) add(m, o.total);
    for (const l of o.lines) {
      const p = products.get(l.name) ?? { name: l.name, quantity: 0, sales: 0 };
      p.quantity += l.quantity;
      p.sales = Math.round((p.sales + l.total) * 100) / 100;
      products.set(l.name, p);
    }
  }
  refunds.amount = Math.round(refunds.amount * 100) / 100;
  return {
    configured: true, available: true, asOf: new Date().toISOString(), yearToDate: ytd, recent, recentDays: 30, months: [...months.values()],
    waitingToShip, refunds, topProducts: [...products.values()].sort((a, b) => b.sales - a.sales).slice(0, 8),
    recentOrders: orders.slice(0, RECENT_ORDERS).map(({ number, date, status, items, total, state }) => ({ number, date, status, items, total, state })),
    truncated,
  };
}

// ── the map ──────────────────────────────────────────────────────────────────

const emptyGeo = (show: GeoShow, level: GeoLevel, months: GeoMonths, configured = true): GeographyData => ({
  available: false, asOf: new Date().toISOString(), show, level, months, total: 0, rows: [], abroad: 0, unknown: 0, unplaced: 0, truncated: false, configured,
});

/** County rows from ZIP counts: the ZIP codes stop here. Under COUNTY_MIN shows as null ("fewer than 5"). */
export function countyRows(zips: Iterable<[string, number]>): { rows: GeoRow[]; placed: number } {
  const counts = new Map<string, number>();
  let placed = 0;
  for (const [zip, n] of zips) {
    const fips = /^\d{5}$/.test(zip) ? countyOf(zip) : null;
    if (!fips || n <= 0) continue;
    counts.set(fips, (counts.get(fips) ?? 0) + n);
    placed += n;
  }
  const rows = [...counts].map(([code, n]) => ({ code, count: n >= COUNTY_MIN ? n : null, amount: null }))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.code.localeCompare(b.code));
  return { rows, placed };
}

export function donorGeography(x: unknown, level: GeoLevel, months: GeoMonths): GeographyData {
  const o = obj(x);
  if (o.available !== true) return emptyGeo("donors", level, months);
  const states = list(o.states).flatMap((r) => {
    const code = line(r.state, 2).toUpperCase();
    return STATES[code] ? [{ code, count: int(r.donors), amount: num(r.amount) }] : [];
  }).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const onMap = states.reduce((s, r) => s + r.count, 0);
  const base = {
    available: true, asOf: line(o.asOf, 40), show: "donors" as const, level, months, total: int(o.donors),
    abroad: int(o.abroad), unknown: int(o.unknown), truncated: o.truncated === true, configured: true,
  };
  if (level === "state") return { ...base, rows: states, unplaced: 0 };
  const { rows, placed } = countyRows(list(o.zips).map((r) => [line(r.zip, 5), int(r.donors)] as [string, number]));
  return { ...base, rows, unplaced: Math.max(0, onMap - placed) };
}

export function shopGeography(orders: WooOrder[], level: GeoLevel, months: GeoMonths, truncated: boolean): GeographyData {
  const paid = orders.filter((o) => PAID.includes(o.status));
  const byState = new Map<string, { count: number; amount: number }>();
  const byZip = new Map<string, number>();
  let unknown = 0;
  for (const o of paid) {
    if (!o.state) { unknown++; continue; }
    const s = byState.get(o.state) ?? { count: 0, amount: 0 };
    s.count++;
    s.amount = Math.round((s.amount + o.total) * 100) / 100;
    byState.set(o.state, s);
    if (o.zip) byZip.set(o.zip, (byZip.get(o.zip) ?? 0) + 1);
  }
  const base = {
    available: true, asOf: new Date().toISOString(), show: "shop" as const, level, months, total: paid.length,
    abroad: 0, unknown, truncated, configured: true,
  };
  if (level === "state") {
    const rows = [...byState].map(([code, s]) => ({ code, count: s.count, amount: s.amount })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
    return { ...base, rows, unplaced: 0 };
  }
  const { rows, placed } = countyRows(byZip);
  return { ...base, rows, unplaced: paid.length - unknown - placed };
}

// ── routes ───────────────────────────────────────────────────────────────────

export const development = new Hono<{ Bindings: Env; Variables: Vars }>();
development.use("*", requireSession);

/** The query string, if it holds only these names, each once; null otherwise. */
function params(c: C, allowed: string[]): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [k, v] of new URL(c.req.url).searchParams) {
    if (!allowed.includes(k) || k in out) return null;
    out[k] = v;
  }
  return out;
}
const bad = (c: C) => c.json({ error: "bad_request" }, 400);
/** Salesforce's 403 here means the user doesn't hold the WCF Development permission set. */
function fail(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "forbidden") return c.json({ error: "development_only" }, 403);
  return handleSfError(c, e);
}
const ask = (c: C, path: string, query?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", `/development/${path}`, query);

development.get("/overview", async (c) => {
  if (!params(c, [])) return bad(c);
  if (useMock(c.env, c.req.url)) return c.json(cleanOverview(mockOverview(), ""));
  try {
    return c.json(cleanOverview(await ask(c, "overview"), c.get("session").instanceUrl));
  } catch (e) {
    return fail(c, e);
  }
});

development.get("/signups", async (c) => {
  if (!params(c, [])) return bad(c);
  if (useMock(c.env, c.req.url)) return c.json(cleanSignups(mockSignups()));
  try {
    return c.json(cleanSignups(await ask(c, "signups")));
  } catch (e) {
    return fail(c, e);
  }
});

development.get("/shop", async (c) => {
  if (!params(c, [])) return bad(c);
  const today = todayEt();
  if (useMock(c.env, c.req.url)) return c.json(shopSummary(mockOrders(today), today, false));
  try {
    await ask(c, "access"); // the shop isn't in Salesforce, so ask first whether this person may see it
  } catch (e) {
    return fail(c, e);
  }
  if (!shopConfigured(c.env)) return c.json({ ...NOT_CONNECTED, asOf: new Date().toISOString() });
  try {
    const { orders, truncated } = await fetchOrders(c.env, monthStart(today, 11));
    return c.json(shopSummary(orders, today, truncated));
  } catch (e) {
    if (e instanceof ShopError)
      return c.json({ ...NOT_CONNECTED, configured: true, asOf: new Date().toISOString() });
    throw e;
  }
});

development.get("/geography", async (c) => {
  const q = params(c, ["show", "level", "months"]);
  if (!q) return bad(c);
  const show = (q.show ?? "donors") as GeoShow, level = (q.level ?? "state") as GeoLevel, m = q.months ?? "12";
  if (!["donors", "shop"].includes(show) || !["state", "county"].includes(level) || !["12", "24"].includes(m)) return bad(c);
  const months = Number(m) as GeoMonths;
  const today = todayEt();
  if (useMock(c.env, c.req.url)) {
    return c.json(show === "donors" ? donorGeography(mockGeography(), level, months) : shopGeography(mockOrders(today), level, months, false));
  }
  try {
    if (show === "donors") return c.json(donorGeography(await ask(c, "geography", { months: m }), level, months));
    await ask(c, "access");
  } catch (e) {
    return fail(c, e);
  }
  if (!shopConfigured(c.env)) return c.json(emptyGeo(show, level, months, false));
  try {
    const { orders, truncated } = await fetchOrders(c.env, monthStart(today, months - 1));
    return c.json(shopGeography(orders, level, months, truncated));
  } catch (e) {
    if (e instanceof ShopError)
      return c.json(emptyGeo(show, level, months));
    throw e;
  }
});

development.get("/grants", async (c) => {
  if (!params(c, [])) return bad(c);
  if (useMock(c.env, c.req.url)) return c.json(cleanGrants(mockGrants(todayEt()), ""));
  try {
    return c.json(cleanGrants(await ask(c, "grants"), c.get("session").instanceUrl));
  } catch (e) {
    return fail(c, e);
  }
});

development.get("/outcomes", async (c) => {
  const q = params(c, ["period"]);
  const period = q?.period as OutcomesPeriod | undefined;
  if (!q || !period || !PERIODS.includes(period)) return bad(c);
  if (useMock(c.env, c.req.url)) return c.json(cleanOutcomes(mockOutcomes(period, todayEt()), period));
  try {
    return c.json(cleanOutcomes(await ask(c, "outcomes", { period }), period));
  } catch (e) {
    return fail(c, e);
  }
});

// ── sample data (localhost only; every name and number here is made up) ────

/** Made-up gifts and grants by month since January last year, the same ones the Finances page shows. */
export function sampleGiving(today: string): { month: string; gifts: number; count: number; grants: number }[] {
  return monthsTo(today, 12 + Number(today.slice(5, 7))).map((month, i) => {
    const m = Number(month.slice(5, 7)), thisYear = month.slice(0, 4) === today.slice(0, 4);
    return {
      month, count: 14 + ((i * 5) % 11), grants: m === 5 ? 7500 : m === 9 && thisYear ? 10000 : 0,
      gifts: Math.round((1700 + ((i * 737) % 1300) + (m === 12 ? 4200 : m === 11 ? 2300 : 0)) * (thisYear ? 1.25 : 1)),
    };
  });
}

function mockOverview(): unknown {
  const today = todayEt();
  const all = sampleGiving(today).map((m, i) => ({ month: m.month, amount: m.gifts + m.grants, gifts: m.count + (m.grants > 0 ? 1 : 0), donors: 11 + ((i * 3) % 4) }));
  const months = all.slice(-12);
  const add = (rows: typeof all, donors: number) => ({ amount: rows.reduce((s, m) => s + m.amount, 0), gifts: rows.reduce((s, m) => s + m.gifts, 0), donors });
  const year = today.slice(0, 4), before = String(Number(year) - 1);
  const twelve = add(months, 141), grants = sampleGiving(today).slice(-12).filter((m) => m.grants > 0);
  const granted = grants.reduce((s, m) => s + m.grants, 0);
  const donors = ["Sample Donor", "Jesse Example", "Example Family Foundation", "Robin Placeholder", "Riley Sample", "Morgan Example", "Casey Placeholder", "Lee Example", "Avery Sample", "Sample Hardware Co.", "Drew Placeholder", "Quinn Example", "Jesse Example", "Hayden Sample"];
  const recentGifts = donors.map((donor, i) => ({
    date: addDays(today, -i * 2), donor, amount: [250, 50, 2500, 25, 100, 75, 40, 60, 500, 150, 35, 100, 50, 20][i], type: i === 2 ? "Major Gift" : i === 3 ? "Recurring gift" : "Gift",
    campaign: i % 2 ? "Year-End Appeal" : null, recurring: i === 3, thanked: i % 3 === 0,
  }));
  const top: [string, number, number, number][] = [
    ["Example Family Foundation", granted, grants.length, 900], ["Sample Donor", 2400, 12, 1300], ["Example Lodge 12", 1500, 1, 40], ["Morgan Example", 1150, 3, 700], ["Jesse Example", 900, 9, 500],
    ["Riley Sample", 600, 2, 210], ["Sample Hardware Co.", 500, 1, 95], ["Robin Placeholder", 300, 12, 420], ["Casey Placeholder", 250, 1, 15], ["Lee Example", 240, 4, 330],
  ];
  // How many gifts of each size, and about how much each was. The $1,000 band takes what is left of the total.
  const bands = [[0, twelve.gifts - 150 - grants.length, 24], [50, 48, 58], [100, 56, 118], [250, 24, 270], [500, 14, 560], [1000, 8, 0]].map(([least, gifts, each]) => ({ least, gifts, amount: gifts * each }));
  bands[5].amount = twelve.amount - granted - bands.reduce((s, x) => s + x.amount, 0);
  const sizes = [...bands, { least: 5000, gifts: grants.length, amount: granted }].map((s) => ({ ...s, least: String(s.least) }));
  const fresh = months.map((_, i) => 2 + ((i * 5) % 4));
  return {
    asOf: new Date().toISOString(), today,
    gifts: {
      available: true, truncated: false,
      yearToDate: add(all.filter((m) => m.month >= year), 138), lastYearToDate: add(all.filter((m) => m.month < `${before}${today.slice(4, 7)}`), 126),
      lastYear: add(all.filter((m) => m.month < year), 134), recent: { amount: recentGifts.reduce((s, r) => s + r.amount, 0), gifts: recentGifts.length, donors: new Set(donors).size }, recentDays: 30,
      months,
      types: [
        { type: "Gift", amount: twelve.amount - granted - 6000, gifts: twelve.gifts - grants.length - 97, donors: 101 }, { type: "Grant", amount: granted, gifts: grants.length, donors: 1 },
        { type: "Recurring gift", amount: 3500, gifts: 96, donors: 38 }, { type: "Major Gift", amount: 2500, gifts: 1, donors: 1 },
      ],
      campaigns: [{ campaign: "No campaign", amount: twelve.amount - 14020, gifts: twelve.gifts - 69, donors: 92 }, { campaign: "Year-End Appeal", amount: 10120, gifts: 48, donors: 45 }, { campaign: "Spring Golf Outing", amount: 3900, gifts: 21, donors: 19 }],
      recentGifts,
      thanksWaiting: 9, thanksDays: 60, unsorted: { count: 8, amount: 5250 },
    },
    donors: {
      available: true, ...twelve, fresh: fresh.reduce((s, n) => s + n, 0), again: 46, typical: 50, largest: Math.max(...grants.map((m) => m.grants)), recurring: { amount: 3500, gifts: 96, donors: 38 },
      months: months.map((m, i) => ({ month: m.month, fresh: fresh[i], back: m.donors - fresh[i] })),
      sizes, top: top.map(([donor, amount, gifts, days]) => ({ donor, amount, gifts, since: addDays(today, -days) })), topAmount: top.reduce((s, t) => s + t[1], 0),
    },
    lapsed: {
      available: true, count: 34, leftOff: 4, priorDonors: 126, retained: 92, newOrReturning: 49,
      rows: [
        { donor: "Avery Example", lastGiftOn: addDays(today, -420), lastGift: 500, priorYear: 1200 },
        { donor: "Example Lodge 101", lastGiftOn: addDays(today, -500), lastGift: 750, priorYear: 750 },
        { donor: "Taylor Sample", lastGiftOn: addDays(today, -390), lastGift: 100, priorYear: 300 },
      ],
    },
    recurring: {
      available: true, active: 38, monthlyValue: 1412.5, newThisMonth: 3, endedDays: 90,
      attention: [
        { donor: "Robin Placeholder", amount: 25, schedule: "Monthly", status: "Active", failedPayments: 2, lastPaidOn: addDays(today, -40), nextOn: addDays(today, 5) },
        { donor: "Drew Example", amount: 10, schedule: "Monthly", status: "Lapsed", failedPayments: 0, lastPaidOn: addDays(today, -75) },
      ],
      ended: [{ donor: "Jamie Sample", amount: 20, schedule: "Monthly", status: "Closed", reason: "Card Expired", endedOn: addDays(today, -12) }],
    },
  };
}

function mockSignups(): unknown {
  const months = monthsTo(todayEt(), 12).map((month, i) => ({ month, signups: 6 + ((i * 7) % 13), added: i === 4 ? 40 : 0, unsubscribes: (i * 3) % 5 }));
  return {
    available: true, asOf: new Date().toISOString(), subscribed: 2140, unsubscribedAll: 312, cleaned: 57,
    signups: months.reduce((s, m) => s + m.signups, 0), added: 40, unsubscribes: months.reduce((s, m) => s + m.unsubscribes, 0), months,
  };
}

const SAMPLE_PLACES: [string, string][] = [["FL", "33458"], ["FL", "33477"], ["FL", "34994"], ["GA", "30303"], ["NY", "10001"], ["TX", "78701"], ["FL", "33410"], ["NC", "27601"]];
export function mockOrders(today: string): WooOrder[] {
  const products = [{ name: "Holiday Ornament", price: 25 }, { name: "WCF Challenge Coin", price: 15 }, { name: "WCF T-Shirt", price: 30 }];
  return Array.from({ length: 48 }, (_, i) => {
    const p = products[i % 3], quantity = 1 + (i % 2), [state, zip] = SAMPLE_PLACES[i % SAMPLE_PLACES.length];
    const status = i < 3 ? "processing" : i === 7 ? "refunded" : i === 11 ? "on-hold" : "completed";
    return {
      number: String(5400 - i), date: addDays(today, -i * 7), status, items: quantity, total: p.price * quantity + 6, refunded: i === 9 ? 15 : 0,
      state, zip, lines: [{ name: p.name, quantity, total: p.price * quantity }],
    };
  });
}

function mockGeography(): unknown {
  return {
    available: true, asOf: new Date().toISOString(), donors: 96, abroad: 2, unknown: 4, truncated: false,
    states: [["FL", 42, 14800], ["NY", 9, 2100], ["TX", 7, 1650], ["GA", 6, 980], ["NC", 5, 720], ["CA", 4, 610], ["PA", 3, 300], ["OH", 2, 150], ["VA", 2, 125], ["TN", 1, 50]]
      .map(([state, donors, amount]) => ({ state, donors, amount })),
    zips: [["33458", 12], ["33477", 6], ["34994", 5], ["34996", 3], ["34983", 4], ["33301", 3], ["10001", 5], ["78701", 4], ["30303", 6]]
      .map(([zip, donors]) => ({ zip, donors })),
  };
}

function mockGrants(today: string): unknown {
  return {
    available: true, asOf: new Date().toISOString(), today,
    open: [
      { name: "Example Community Foundation 2027", funder: "Example Community Foundation", stage: "Application Submitted", requested: 25000, decisionOn: addDays(today, 40), nextDueOn: addDays(today, 10), renewal: true, owner: "Sample Staff" },
      { name: "Sample Veterans Fund", funder: "Sample Veterans Fund", stage: "LOI Submitted", requested: 10000, decisionOn: addDays(today, 75), owner: "Sample Staff" },
      { name: "Placeholder Bank Giving", funder: "Placeholder Bank", stage: "Prospecting", requested: 5000, decisionOn: addDays(today, -3), overdue: true },
    ],
    stages: [{ stage: "Prospecting", count: 1, requested: 5000 }, { stage: "LOI Submitted", count: 1, requested: 10000 }, { stage: "Application Submitted", count: 1, requested: 25000 }],
    awarded: [{ name: "Example Family Foundation 2026", funder: "Example Family Foundation", amount: 7500, awardedOn: addDays(today, -60), periodEndsOn: addDays(today, 45) }],
    awardedTotal: 7500, declined: 1,
    ending: [{ name: "Example Family Foundation 2026", funder: "Example Family Foundation", amount: 7500, periodEndsOn: addDays(today, 45) }],
    deliverables: {
      available: true, days: 90,
      rows: [
        { type: "Interim Report", dueOn: addDays(today, -2), overdue: true, grant: "Example Family Foundation 2026", funder: "Example Family Foundation" },
        { type: "Application", dueOn: addDays(today, 10), overdue: false, grant: "Example Community Foundation 2027", funder: "Example Community Foundation" },
      ],
    },
  };
}

function mockOutcomes(period: OutcomesPeriod, today: string): unknown {
  const k = period === "all" ? 3 : period === "ytd" ? 1 : 1.1;
  const n = (x: number) => Math.round(x * k);
  return {
    asOf: new Date().toISOString(), period, to: today,
    from: period === "all" ? null : period === "ytd" ? `${today.slice(0, 4)}-01-01` : period === "12m" ? addDays(today, -364) : `${Number(today.slice(0, 4)) - 1}-01-01`,
    resiliency: { intakes: n(84), classesStarted: n(6), enrolled: n(61), finished: n(44), checkins: n(97), checkinPeople: n(52) },
    serviceDog: { applications: n(23), placements: n(5), handlers: n(5), activePlacementsNow: 14, dogsInTrainingNow: 9 },
    community: { signups: n(212), people: n(160) },
    people: { served: n(131), states: 19 },
  };
}
