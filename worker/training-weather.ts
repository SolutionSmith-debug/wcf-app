// Where a handler trained and the weather there, for the practice log (Seth and A.J., Dec 28 2026).
//
// Two free public services, both asked by the Worker so neither sees who the member is: the Census Bureau turns a typed
// street address into a point, and the National Weather Service gives the nearest station's own reading. A ZIP code goes to
// neither: zip.ts has its point. What was found is sealed for this member, so the save can't carry weather anyone typed.
// A value a station didn't report stays empty. Nothing here is logged.

import { open, seal } from "./crypto";
import { cleanZip, zipPoint, type Point } from "./zip";
import type { Env } from "./types";
import { WEATHER_DAYS, isTime, type NoWeather, type PracticeWhere, type Weather, type WhereFound } from "../src/lib/training-weather";
import { isDay } from "../src/lib/handler";

export const NWS = "https://api.weather.gov";
export const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const TIMEOUT_MS = 6000;
/** A reading further than this from the start, or a station further than this from the place, doesn't describe the training. */
const NEAR_MS = 60 * 60_000, NEAR_MILES = 50;
const STATIONS = 3;
/** Readings come out late, sometimes by more than an hour (seen Dec 28 2026). */
const LATE_MS = 3 * 60 * 60_000;
/** Long enough to finish the form, even after a break. */
const TOKEN_S = 12 * 3600;

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const within = (x: number | null, min: number, max: number): number | null => (x !== null && x >= min && x <= max ? x : null);
const tenth = (x: number) => Math.round(x * 10) / 10;

export class PlaceNo extends Error {
  constructor(public code: "place_not_found" | "place_down" | "not_yet_time") { super(code); }
}

/** The service's answer, or null when it says there is nothing there. Anything else that isn't an answer throws. */
async function ask(url: string): Promise<Obj | null> {
  const res = await fetch(url, { headers: { Accept: "application/geo+json, application/json", "User-Agent": "dog-training-log/1.0" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`http_${res.status}`);
  return obj(await res.json());
}

export function milesBetween(a: Point, b: Point): number {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** The moment a clock in that zone read this day and time. In the hour a spring clock change skips, the time after it. */
export function momentOf(date: string, time: string, zone: string): number {
  const want = Date.parse(`${date}T${time}:00Z`);
  const reads = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(t).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  let t = want;
  for (let i = 0; i < 2; i++) t += want - reads(t);
  return t;
}

/** A typed address as a point and the address the Census has for it. */
async function findAddress(typed: string): Promise<{ at: Point; label: string }> {
  let r: Obj | null;
  try {
    r = await ask(`${CENSUS}?${new URLSearchParams({ address: typed, benchmark: "Public_AR_Current", format: "json" })}`);
  } catch (e) {
    // Dec 30 2026: it answered other computers at once and the test site never. The address is never logged, only what went wrong.
    console.error("census", e instanceof Error ? (e.message.startsWith("http_") ? e.message : e.name) : "error");
    // The ZIP code at the end of what they typed is still a place, and the label says that is all it is.
    const zip = /\b(\d{5})(?:-\d{4})?\s*$/.exec(typed)?.[1], z = zip ? zipPoint(zip) : null;
    if (z) return { at: z, label: `ZIP code ${zip}` };
    throw new PlaceNo("place_down");
  }
  const found = obj(r?.result).addressMatches;
  const m = obj(Array.isArray(found) ? found[0] : null), c = obj(m.coordinates);
  const lat = within(num(c.y), -90, 90), lng = within(num(c.x), -180, 180), label = str(m.matchedAddress, 150);
  if (lat === null || lng === null || !label) throw new PlaceNo("place_not_found");
  return { at: { lat, lng }, label };
}

const unit = (v: Obj) => (typeof v.unitCode === "string" ? v.unitCode.replace(/^.*:/, "") : "");
function fahrenheit(x: unknown): number | null {
  const v = obj(x), n = num(v.value);
  if (n === null) return null;
  return within(unit(v) === "degC" ? tenth(n * 1.8 + 32) : unit(v) === "degF" ? tenth(n) : null, -100, 150);
}
function mph(x: unknown): number | null {
  const v = obj(x), n = num(v.value);
  if (n === null) return null;
  return within(unit(v) === "km_h-1" ? Math.round(n / 1.609344) : unit(v) === "m_s-1" ? Math.round(n * 2.236936) : null, 0, 250);
}
function inches(x: unknown): number | null {
  const v = obj(x), n = num(v.value);
  if (n === null) return null;
  return within(unit(v) === "Pa" ? Math.round((n / 3386.389) * 100) / 100 : unit(v) === "hPa" ? Math.round((n / 33.86389) * 100) / 100 : null, 15, 35);
}
const FROM = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** One reading, or null without at least a temperature: that station has nothing useful to say. */
export function shapeReading(raw: unknown, station: string, miles: number | null): Weather | null {
  const p = obj(raw), at = typeof p.timestamp === "string" ? Date.parse(p.timestamp) : NaN, tempF = fahrenheit(p.temperature);
  if (Number.isNaN(at) || tempF === null) return null;
  const humidity = within(num(obj(p.relativeHumidity).value), 0, 101), windMph = mph(p.windSpeed), dir = within(num(obj(p.windDirection).value), 0, 360);
  return {
    tempF, humidity: humidity === null ? null : Math.min(100, Math.round(humidity)), dewF: fahrenheit(p.dewpoint), pressure: inches(p.barometricPressure),
    windMph, windFrom: windMph && dir !== null ? FROM[Math.round(dir / 22.5) % 16] : null, sky: str(p.textDescription, 80), station, miles, at: new Date(at).toISOString(),
  };
}

/** The nearest station's reading closest to that moment, trying a few stations: small ones miss readings. */
async function reading(area: Obj, at: Point, when: number): Promise<Weather | null> {
  const wfo = area.gridId, x = num(area.gridX), y = num(area.gridY);
  if (typeof wfo !== "string" || !/^[A-Z]{3}$/.test(wfo) || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  const r = await ask(`${NWS}/gridpoints/${wfo}/${x},${y}/stations`);
  const near = (Array.isArray(r?.features) ? r.features : []).flatMap((f) => {
    const p = obj(obj(f).properties), g = obj(obj(f).geometry).coordinates, id = p.stationIdentifier;
    const lng = Array.isArray(g) ? num(g[0]) : null, lat = Array.isArray(g) ? num(g[1]) : null;
    if (typeof id !== "string" || !/^[A-Z0-9]{3,10}$/.test(id) || lat === null || lng === null) return [];
    const miles = tenth(milesBetween(at, { lat, lng }));
    return miles <= NEAR_MILES ? [{ id, name: `${str(p.name, 90) ?? "Weather station"} (${id})`, miles }] : [];
  }).sort((a, b) => a.miles - b.miles).slice(0, STATIONS);
  const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
  let failed = false;
  for (const s of near) {
    let o: Obj | null;
    try {
      o = await ask(`${NWS}/stations/${s.id}/observations?${new URLSearchParams({ start: iso(when - NEAR_MS), end: iso(Math.min(when + NEAR_MS, Date.now())) })}`);
    } catch {
      failed = true;
      continue;
    }
    const all = (Array.isArray(o?.features) ? o.features : []).map((f) => shapeReading(obj(f).properties, s.name, s.miles))
      .filter((w): w is Weather => !!w && Math.abs(Date.parse(w.at) - when) <= NEAR_MS)
      // A whole reading before one with gaps, then the closest in time.
      .sort((a, b) => gaps(a) - gaps(b) || Math.abs(Date.parse(a.at) - when) - Math.abs(Date.parse(b.at) - when));
    if (all[0]) return all[0];
  }
  if (failed) throw new Error("stations");
  return null;
}
const gaps = (w: Weather) => [w.humidity, w.dewF, w.pressure].filter((x) => x === null).length;

export interface WhereAsked { date: string; time: string; typed: string | null; at: Point | null }
interface Sealed { p: "tw"; c: string; d: string; w: PracticeWhere; la: number; ln: number; x: number }

/** What the save sends to Salesforce: the place, the point, and the weather. */
export interface WhereSaved extends PracticeWhere { lat: number; lng: number }

/** Finds the place and its weather, and seals both for this member and this day. */
export async function findWhere(env: Env, contactId: string, q: WhereAsked, mock: boolean): Promise<WhereFound> {
  let at: Point, label: string | null = null;
  if (q.at) at = q.at;
  else {
    const zip = cleanZip(q.typed);
    if (zip) {
      const z = zipPoint(zip);
      if (!z) throw new PlaceNo("place_not_found");
      [at, label] = [z, `ZIP code ${zip}`];
    } else ({ at, label } = mock ? sampleAddress(q.typed!) : await findAddress(q.typed!));
  }
  // The weather service wants no more than 4 decimals, and no zeros at the end.
  at = { lat: Math.round(at.lat * 1000) / 1000, lng: Math.round(at.lng * 1000) / 1000 };
  let area: Obj = {}, why: NoWeather | null = null, weather: Weather | null = null;
  try {
    const got = mock ? SAMPLE_AREA : await ask(`${NWS}/points/${at.lat},${at.lng}`);
    if (got) area = obj(got.properties); else why = "none";
  } catch {
    why = "down";
  }
  const zone = typeof area.timeZone === "string" && isZone(area.timeZone) ? area.timeZone : null;
  const town = obj(obj(area.relativeLocation).properties), city = str(town.city, 80), state = str(town.state, 2);
  label ??= city && state ? `Near ${city}, ${state}` : `${at.lat}, ${at.lng}`;
  const when = momentOf(q.date, q.time, zone ?? "America/New_York");
  if (zone && when > Date.now() + 5 * 60_000) throw new PlaceNo("not_yet_time");
  if (when < Date.now() - WEATHER_DAYS * 86_400_000) why = "old";
  else if (!why && !zone) why = "none";
  else if (!why) {
    try {
      weather = mock ? sampleWeather(when) : await reading(area, at, when);
      if (!weather) why = when > Date.now() - LATE_MS ? "soon" : "none";
    } catch {
      why = "down";
    }
  }
  const where: PracticeWhere = { time: q.time, zone, place: label, name: null, weather };
  const token = await seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "tw", c: contactId, d: q.date, w: where, la: at.lat, ln: at.lng, x: Date.now() + TOKEN_S * 1000 } satisfies Sealed));
  return { where, why, token };
}

/** What a token holds, only for the member and the day it was made for. */
export async function openWhere(env: Env, contactId: string, date: string, token: unknown): Promise<WhereSaved | null> {
  if (typeof token !== "string" || token.length > 3000) return null;
  try {
    const t = JSON.parse(await open(env.TOKEN_ENC_KEY, token)) as Sealed;
    return t.p === "tw" && t.c === contactId && t.d === date && t.x > Date.now() ? { ...t.w, lat: t.la, lng: t.ln } : null;
  } catch {
    return null;
  }
}

function isZone(z: string): boolean {
  try {
    return z.length <= 40 && !!new Intl.DateTimeFormat("en-US", { timeZone: z });
  } catch {
    return false;
  }
}

/** Salesforce's fields for one practice, shaped again. Null when the handler added no place. */
export function shapeWhere(raw: unknown): PracticeWhere | null {
  const r = obj(raw), place = str(r.place, 200);
  if (!place || !isTime(r.time)) return null;
  const w = obj(r.weather), at = typeof w.at === "string" ? Date.parse(w.at) : NaN, station = str(w.station, 120);
  return {
    time: r.time, zone: typeof r.zone === "string" && isZone(r.zone) ? r.zone : null, place, name: str(r.name, 80),
    weather: station && !Number.isNaN(at) ? {
      tempF: within(num(w.tempF), -100, 150), humidity: within(num(w.humidity), 0, 100), dewF: within(num(w.dewF), -100, 150), pressure: within(num(w.pressure), 15, 35),
      windMph: within(num(w.windMph), 0, 250), windFrom: typeof w.windFrom === "string" && FROM.includes(w.windFrom) ? w.windFrom : null, sky: str(w.sky, 80),
      station, miles: within(num(w.miles), 0, 100), at: new Date(at).toISOString(),
    } : null,
  };
}

/** A point the browser gave: numbers only, on the globe. */
export function cleanPoint(lat: unknown, lng: unknown): Point | null {
  const la = within(num(lat), -90, 90), ln = within(num(lng), -180, 180);
  return la === null || ln === null ? null : { lat: la, lng: ln };
}
export const isAsked = (date: unknown, time: unknown): boolean => isDay(date) && isTime(time);

// ── sample data (DEV_MOCK=1 on localhost only): made up, never a real place's weather ──

const SAMPLE_AREA: Obj = { properties: { timeZone: "America/New_York", relativeLocation: { properties: { city: "Sampletown", state: "FL" } } } };
function sampleAddress(typed: string): { at: Point; label: string } {
  if (/nowhere/i.test(typed)) throw new PlaceNo("place_not_found");
  return { at: { lat: 26.9, lng: -80.1 }, label: "100 EXAMPLE ST, SAMPLETOWN, FL, 33458" };
}
export const sampleWeather = (when: number): Weather => ({
  tempF: 72.3, humidity: 64, dewF: 59.4, pressure: 30.05, windMph: 8, windFrom: "ESE", sky: "Partly Cloudy", station: "Sample Airport (KSMP)", miles: 3.2, at: new Date(when + 7 * 60_000).toISOString(),
});
