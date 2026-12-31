// Where a handler trained and the weather there (worker/training-weather.ts): what is asked of the two outside services, what
// is made of their answers, and that nobody can hand in weather of their own.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, CONTACT_A, SF_SERVICE, json, type Browser } from "./member-helpers";
import { fake, member, resetFake, salesforce } from "./handler-fake";
import { momentOf, openWhere, shapeReading, shapeWhere } from "../worker/training-weather";
import { clock, measuredText, weatherText, type Weather, type WhereFound } from "../src/lib/training-weather";
import { historyAsk, historyFile } from "../src/lib/practice";

const NOW = Date.parse("2026-12-28T20:00:00Z"); // 3 PM in Florida
const DAY = "2026-12-28";
const v = (value: number | null, unit: string) => ({ unitCode: `wmoUnit:${unit}`, value, qualityControl: "V" });
const obs = (at: string, over: Record<string, unknown> = {}) => ({ properties: {
  timestamp: at, temperature: v(21, "degC"), dewpoint: v(18, "degC"), relativeHumidity: v(83.1, "percent"), barometricPressure: v(101520, "Pa"), windSpeed: v(7.4, "km_h-1"), windDirection: v(140, "degree_(angle)"), textDescription: "Light Drizzle", ...over,
} });
const station = (id: string, lat: number) => ({ properties: { stationIdentifier: id, name: `${id} Airport` }, geometry: { coordinates: [-80.1, lat] } });

let e: ReturnType<typeof makeEnv>, a: Browser, dog: string, seen: ReturnType<typeof salesforce>;
let readings: Record<string, unknown>, points: () => Response, stations: unknown[], census: unknown;

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  resetFake();
  readings = { KAAA: [obs("2026-12-28T18:53:00+00:00")] };
  stations = [station("KBBB", 27.3), station("KAAA", 27)];
  points = () => json({ properties: { gridId: "MFL", gridX: 108, gridY: 101, timeZone: "America/New_York", relativeLocation: { properties: { city: "Sampletown", state: "FL" } } } });
  census = [{ matchedAddress: "100 EXAMPLE ST, SAMPLETOWN, FL, 33458", coordinates: { x: -80.12345678, y: 26.98765432 } }];
  seen = salesforce((u) => {
    if (u.hostname === "geocoding.geo.census.gov") return census === "down" ? new Response("", { status: 503 }) : json({ result: { addressMatches: census } });
    if (u.hostname !== "api.weather.gov") return undefined;
    if (u.pathname.startsWith("/points/")) return points();
    if (u.pathname === "/gridpoints/MFL/108,101/stations") return json({ features: stations });
    const id = u.pathname.split("/")[2], r = readings[id];
    return r === "down" ? new Response("", { status: 500 }) : json({ features: r ?? [] });
  });
  e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE });
  a = await member(e, CONTACT_A, "ann@example.org");
  dog = (await (await a.go("/api/member/handler")).json<{ dogs: { ref: string }[] }>()).dogs[0].ref;
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const look = (over: Record<string, unknown> = {}) => a.post("/api/member/handler/practice/weather", { date: DAY, time: "14:05", place: "33458", ...over });
const found = async (over: Record<string, unknown> = {}) => { const r = await look(over); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as unknown as WhereFound; };
const outsideCalls = () => seen.filter((s) => /weather\.gov|census\.gov/.test(s.url)).map((s) => s.url);
const WEATHER: Weather = { tempF: 69.8, humidity: 83, dewF: 64.4, pressure: 29.98, windMph: 5, windFrom: "SE", sky: "Light Drizzle", station: "KAAA Airport (KAAA)", miles: 0, at: "2026-12-28T18:53:00.000Z" };

describe("looking up a place and its weather", () => {
  it("gives the nearest station's reading, and the save keeps exactly that", async () => {
    const f = await found({ place: undefined, lat: 27, lng: -80.1 });
    expect(f.where).toEqual({ time: "14:05", zone: "America/New_York", place: "Near Sampletown, FL", name: null, weather: WEATHER });
    expect(f.why).toBeNull();
    const r = await a.post("/api/member/handler/practice", { dog, date: DAY, minutes: 20, skills: ["Sit"], note: "Good focus", where: f.token, placeName: " Hardware store " });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const kept = { ...f.where, name: "Hardware store" };
    expect(fake.sessions[0].where).toEqual({ ...kept, lat: 27, lng: -80.1 });
    // The page gets the place back, never the exact point.
    expect((r.body.session as { where: unknown }).where).toEqual(kept);
    const audit = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'handler.practice%'").all();
    expect(JSON.stringify(audit.results)).not.toMatch(/Sampletown|Hardware|27/);
  });

  it("sends the services a point or an address only, never who asked", async () => {
    await found({ place: "100 Example St, Sampletown FL" });
    const [first, second] = outsideCalls();
    expect(new URL(first).searchParams.get("address")).toBe("100 Example St, Sampletown FL");
    expect(second).toBe("https://api.weather.gov/points/26.988,-80.123");
    for (const c of vi.mocked(fetch).mock.calls.filter(([u]) => /weather\.gov|census\.gov/.test(String(u)))) {
      expect(Object.keys((c[1]?.headers ?? {}) as object).sort()).toEqual(["Accept", "User-Agent"]);
    }
    expect(outsideCalls().join(" ")).not.toMatch(/ann|003WK/i);
  });

  it("a ZIP code goes to neither service", async () => {
    expect((await found()).where.place).toBe("ZIP code 33458");
    expect(outsideCalls().join(" ")).not.toMatch(/census|33458/);
  });

  it("tries the next station when one has nothing for that hour, and prefers a whole reading", async () => {
    readings = { KAAA: "down", KBBB: [obs("2026-12-28T19:04:00+00:00", { barometricPressure: v(null, "Pa") }), obs("2026-12-28T18:40:00+00:00")] };
    expect((await found({ place: undefined, lat: 27, lng: -80.1 })).where.weather).toMatchObject({ station: "KBBB Airport (KBBB)", at: "2026-12-28T18:40:00.000Z" });
  });

  it("says why there is none, and still lets the place be saved", async () => {
    readings = {};
    expect(await found()).toMatchObject({ why: "soon", where: { weather: null } });
    expect((await found({ time: "08:00" })).why).toBe("none");
    // A reading from another hour is never passed off as this one.
    readings = { KAAA: [obs("2026-12-28T11:30:00+00:00")] };
    expect((await found({ time: "08:00" })).why).toBe("none");
    readings = { KAAA: "down" };
    expect((await found()).why).toBe("down");
    expect((await found({ date: "2026-12-10" })).why).toBe("old");
    points = () => new Response("", { status: 404 });
    expect(await found({ place: undefined, lat: 51.5, lng: -0.12 })).toMatchObject({ why: "none", where: { zone: null, place: "51.5, -0.12" } });
    points = () => new Response("", { status: 500 });
    const f = await found();
    expect(f.why).toBe("down");
    expect((await a.post("/api/member/handler/practice", { dog, date: DAY, minutes: 20, skills: ["Sit"], note: "Good focus", where: f.token })).status).toBe(200);
    expect(fake.sessions[0].where).toMatchObject({ place: "ZIP code 33458", weather: null });
  });

  it("refuses a place it can't find, a time still to come, and anything it wasn't asked for", async () => {
    census = [];
    expect((await look({ place: "the usual spot" })).body).toEqual({ error: "place_not_found" });
    census = "down";
    expect(await look({ place: "100 Example St" })).toEqual({ status: 502, body: { error: "place_down" } });
    // With a ZIP code at the end it goes by that, and says so. A house number is never taken for one.
    expect((await found({ place: "100 Example St, Jupiter, FL 33458-1234 " })).where).toMatchObject({ place: "ZIP code 33458", weather: { station: "KAAA Airport (KAAA)" } });
    expect((await look({ place: "33458 Example St" })).body).toEqual({ error: "place_down" });
    expect((await look({ place: "00000" })).body).toEqual({ error: "place_not_found" });
    expect((await look({ time: "18:00" })).body).toEqual({ error: "not_yet_time" });
    for (const bad of [{ time: "25:00" }, { time: "" }, { date: "2026-12-29" }, { date: "2026-11-01" }, { place: "" }, { place: "x".repeat(151) }, { lat: 27, lng: -80 }, { place: undefined, lat: 91, lng: 0 }, { place: undefined, lat: "27", lng: -80 }])
      expect((await look(bad)).body, JSON.stringify(bad)).toEqual({ error: "bad_place" });
    expect((await look({ tempF: 70 })).body).toEqual({ error: "bad_request" });
  });

  it("weather can't be typed, changed, or used a day later", async () => {
    const f = await found(), save = (over: Record<string, unknown>) => a.post("/api/member/handler/practice", { dog, date: DAY, minutes: 20, skills: ["Sit"], note: "Good focus", ...over });
    for (const where of [f.where, { ...f }, "x", f.token.slice(0, -4) + "AAAA"]) expect((await save({ where })).body).toEqual({ error: "place_again" });
    expect((await save({})).body).toEqual({ error: "bad_details" });
    expect((await save({ placeName: "Park" })).body).toEqual({ error: "bad_details" });
    expect((await save({ where: f.token, placeName: "x".repeat(81) })).body).toEqual({ error: "bad_details" });
    expect(await openWhere(e, CONTACT_A, DAY, f.token)).not.toBeNull();
    vi.setSystemTime(NOW + 13 * 3600_000);
    expect(await openWhere(e, CONTACT_A, DAY, f.token)).toBeNull();
    expect(fake.sessions).toHaveLength(0);
  });
});

describe("reading the numbers", () => {
  it("turns the service's units into the ones people here use, and leaves out what it can't read", () => {
    expect(shapeReading(obs("2026-12-28T18:53:00+00:00").properties, "KAAA Airport (KAAA)", 0)).toEqual(WEATHER);
    expect(shapeReading(obs("2026-12-28T18:53:00Z", { temperature: v(null, "degC") }).properties, "S", 1)).toBeNull();
    const odd = shapeReading(obs("2026-12-28T18:53:00Z", { dewpoint: v(18, "kelvin"), windSpeed: v(0, "km_h-1"), barometricPressure: v(1, "Pa"), relativeHumidity: v(100.4, "percent") }).properties, "S", 1)!;
    expect(odd).toMatchObject({ dewF: null, windMph: 0, windFrom: null, pressure: null, humidity: 100 });
    expect(weatherText(odd)).toBe("70°F, humidity 100%, wind calm, Light Drizzle");
  });

  it("reads well", () => {
    expect(weatherText(WEATHER)).toBe("70°F, humidity 83%, dew point 64°F, pressure 29.98 inHg, wind 5 mph from the SE, Light Drizzle");
    expect(measuredText(WEATHER, "America/New_York")).toBe("Measured at KAAA Airport (KAAA), less than a mile away, at 1:53 PM EST");
    expect(measuredText({ ...WEATHER, miles: 1.2 }, "America/Denver")).toContain("1 mile away, at 11:53 AM MST");
    expect(["00:05", "12:00", "14:05"].map(clock)).toEqual(["12:05 AM", "12:00 PM", "2:05 PM"]);
  });

  it("knows what time it was there, also around a clock change", () => {
    const at = (d: string, t: string, z: string) => new Date(momentOf(d, t, z)).toISOString().slice(0, 16);
    expect(at("2026-12-28", "14:05", "America/New_York")).toBe("2026-12-28T19:05");
    expect(at("2026-07-01", "14:05", "America/Phoenix")).toBe("2026-07-01T21:05");
    expect(at("2026-03-08", "01:30", "America/New_York")).toBe("2026-03-08T06:30");
    expect(at("2026-03-08", "03:30", "America/New_York")).toBe("2026-03-08T07:30");
    expect(at("2026-11-01", "20:00", "Pacific/Honolulu")).toBe("2026-11-02T06:00");
  });

  it("shapes what Salesforce sends back, and shows nothing for a practice without a place", () => {
    const raw = { time: "14:05", zone: "America/New_York", place: "Near Sampletown, FL", name: null, weather: { ...WEATHER, staffNote: "leak" }, lat: 27 };
    expect(shapeWhere(raw)).toEqual({ time: "14:05", zone: "America/New_York", place: "Near Sampletown, FL", name: null, weather: WEATHER });
    expect(shapeWhere({ ...raw, zone: "Nowhere/Here", weather: null })).toMatchObject({ zone: null, weather: null });
    for (const none of [null, undefined, {}, { ...raw, place: "" }, { ...raw, time: "9" }]) expect(shapeWhere(none)).toBeNull();
  });
});

describe("the training history's address", () => {
  it("holds the days and whether notes go in", () => {
    const h = { from: "2026-01-01", to: "2026-12-28", notes: true };
    expect(historyAsk(historyFile(h), DAY)).toEqual(h);
    expect(historyAsk(historyFile({ ...h, notes: false }), DAY)).toEqual({ ...h, notes: false });
    expect(historyAsk(historyFile(h), "2026-12-27")).toBeNull();
  });
});
