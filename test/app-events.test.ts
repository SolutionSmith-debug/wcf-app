// App events (Seth, Dec 23 2026: "promote different events on the app"): which events the app shows, set by staff
// Salesforce allows. Salesforce is a fake here; every event is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { cleanAppEvent } from "../worker/app-events";
import { addDays } from "../worker/website-events";
import { todayEt } from "../worker/member-data";
import type { AppEventsData } from "../src/lib/member-events";

const BASE = "https://app.warriorschoice.org", SITE = "https://site.example.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA";
const EVENTS = "/services/apexrest/wcfpromote/v1/events", SAVE = "/services/apexrest/wcfpromote/v1/event";
const EV = "701WK00000EVENT1AA";
const TODAY = todayEt();
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: BASE, SF_ORG_ID: ORG, WP_SITE: SITE });

/** An event as Salesforce sends it, with things it should never send on. */
const sf = (over: Record<string, unknown> = {}) => ({
  id: EV, kind: "volunteer", name: "Pantry - sign-up", title: "Pantry Day", date: addDays(TODAY, 20), endDate: null, time: "1 to 4 PM", place: "Sample Hall", address: "1 Sample Way, Jupiter, FL 33458",
  cost: "Free", who: "Anyone 16 or older", bring: null, know: "Park behind.\r\nCheck in inside.\u0007", details: "Wear closed shoes.",
  link: null, button: null, image: null, listing: "Show", signUps: 7, ownerId: STAFF, attendees: ["Bo Example"], ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  kind: "volunteer", title: "Pantry Day", date: addDays(TODAY, 20), endDate: null, time: "1 to 4 PM", place: "Sample Hall", address: "", cost: "", who: "", bring: "", know: "", details: "Wear closed shoes.", link: "", button: null, image: "", listing: "Show", ...over,
});
let list: () => Response, save: (b: Record<string, unknown>) => Response;
const world = (): Seen[] => outside((u, init) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  if (u.pathname === EVENTS) return list();
  if (u.pathname === SAVE && init?.method === "POST") return save(JSON.parse(String(init.body)) as Record<string, unknown>);
  return undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const post = (cookie: string, body: unknown, write = true) => call(e, `${BASE}/api/app-events/save`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const log = async () => (await env.DB.prepare("SELECT record_id, outcome, detail FROM audit_log WHERE action = 'app-events.save' ORDER BY id").all()).results;

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  list = () => json({ canManage: true, events: [sf(), sf({ id: "701WK00000EVENT2AA", title: "Dinner", kind: "fundraiser", link: "javascript:alert(1)", button: "Get tickets", image: "https://evil.example/wp-content/uploads/a.jpg", listing: "Secret", signUps: -1 }), sf({ id: "x" }), sf({ title: "" })] });
  save = (b) => json({ event: sf({ ...b, id: b.id ?? EV }) });
});
afterEach(() => vi.restoreAllMocks());

describe("App events", () => {
  it("lists upcoming events for staff who may manage them, field by field", async () => {
    const seen = world();
    const d = await (await call(e, `${BASE}/api/app-events`, { cookie: await signIn() })).json<AppEventsData>();
    expect(d).toMatchObject({ canManage: true, today: TODAY, pictures: false });
    expect(d.events).toHaveLength(2);
    expect(Object.keys(d.events[0]).sort()).toEqual(["address", "bring", "button", "cost", "date", "details", "endDate", "id", "image", "kind", "know", "link", "listing", "name", "place", "signUps", "time", "title", "who"]);
    expect(d.events[0]).toMatchObject({ id: EV, title: "Pantry Day", name: "Pantry - sign-up", listing: "Show", signUps: 7, address: "1 Sample Way, Jupiter, FL 33458", cost: "Free", who: "Anyone 16 or older", bring: "", know: "Park behind.\nCheck in inside." });
    // What doesn't belong is dropped: a script link, a picture from elsewhere, a listing the app doesn't know (never shown).
    expect(d.events[1]).toMatchObject({ link: "", button: null, image: "", listing: "Hidden", signUps: null });
    // Asked as the staff member, not the member service user.
    expect(seen.find((s) => s.url.includes(EVENTS))!.auth).toBe("Bearer access-1");
  });

  it("says a plain no to staff without the permission, and shows them nothing", async () => {
    world();
    const cookie = await signIn();
    for (const no of [() => json({ canManage: false, events: [sf()] }), () => json([{ errorCode: "FORBIDDEN" }], 403)]) {
      list = no;
      const r = await call(e, `${BASE}/api/app-events`, { cookie });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ canManage: false, events: [] });
    }
    save = () => json([{ errorCode: "FORBIDDEN" }], 403);
    expect((await post(cookie, { id: null, event: input() })).status).toBe(403);
    expect(await log()).toEqual([{ record_id: null, outcome: "denied", detail: "added, Show" }]);
  });

  it("saves only checked fields, and the activity log never has the text", async () => {
    const seen = world();
    const cookie = await signIn();
    const r = await post(cookie, { id: null, event: input({ address: " 1  Sample Way ", cost: "$75 a seat", know: "Free parking.\r\n\r\n\r\nDogs stay home. ", title: "  Benefit   Dinner ", kind: "fundraiser", listing: "Featured", link: "https://tickets.example.org/dinner", button: "Get tickets", image: `${SITE}/wp-content/uploads/2027/01/dinner.jpg` }) });
    expect(r.status).toBe(200);
    expect((await r.json<{ event: Record<string, unknown> }>()).event).toMatchObject({ id: EV, title: "Benefit Dinner", listing: "Featured" });
    expect((await post(cookie, { id: EV, event: input({ listing: "Hidden", time: "", place: "" }) })).status).toBe(200);
    const sent = seen.filter((s) => s.url.endsWith(SAVE)).map((s) => JSON.parse(s.body!) as Record<string, unknown>);
    expect(sent[0]).toEqual({ id: null, kind: "fundraiser", title: "Benefit Dinner", date: addDays(TODAY, 20), endDate: null, time: "1 to 4 PM", place: "Sample Hall",
      address: "1 Sample Way", cost: "$75 a seat", who: null, bring: null, know: "Free parking.\n\nDogs stay home.", details: "Wear closed shoes.",
      link: "https://tickets.example.org/dinner", button: "Get tickets", image: `${SITE}/wp-content/uploads/2027/01/dinner.jpg`, listing: "Featured" });
    expect(sent[1]).toMatchObject({ id: EV, time: null, place: null, listing: "Hidden" });
    expect(await log()).toEqual([{ record_id: EV, outcome: "ok", detail: "added, Featured" }, { record_id: EV, outcome: "ok", detail: "changed, Hidden" }]);
    // An answer about another event isn't taken as done.
    save = () => json({ event: sf({ id: "701WK0000OTHER1AAA" }) });
    expect((await post(cookie, { id: EV, event: input() })).status).toBe(502);
  });

  it("refuses what the app can't show safely, before Salesforce is asked", async () => {
    const seen = world();
    const cookie = await signIn();
    for (const [over, error] of [
      [{ kind: "party" }, "bad_kind"], [{ title: "" }, "bad_title"], [{ title: "x".repeat(200) }, "bad_title"], [{ date: "2027-02-30" }, "bad_date"], [{ date: addDays(TODAY, -1) }, "bad_date"],
      [{ endDate: addDays(TODAY, 19) }, "bad_date"], [{ endDate: addDays(TODAY, 200) }, "bad_date"], [{ time: "x".repeat(200) }, "bad_time"], [{ place: 7 }, "bad_place"], [{ address: "x".repeat(161) }, "bad_address"], [{ cost: undefined }, "bad_cost"], [{ who: ["all"] }, "bad_who"], [{ bring: "x".repeat(256) }, "bad_bring"], [{ know: "x".repeat(501) }, "bad_know"], [{ know: null }, "bad_know"], [{ details: "x".repeat(5000) }, "bad_details"],
      [{ link: "javascript:alert(1)", button: "Learn more" }, "bad_link"], [{ link: "https://tickets.example.org/", button: "Buy now!!" }, "bad_button"],
      [{ image: "https://evil.example/wp-content/uploads/a.jpg" }, "bad_image"], [{ image: `${SITE}/wp-content/uploads/../../x.jpg` }, "bad_image"], [{ image: `${SITE}/wp-content/uploads/a.svg` }, "bad_image"],
      [{ listing: "Private" }, "bad_listing"], [{ owner: STAFF }, "bad_request"],
    ] as const) {
      const r = await post(cookie, { id: null, event: input(over) });
      expect([r.status, await r.json()], JSON.stringify(over)).toEqual([400, { error }]);
    }
    for (const body of [{ id: "003WK0000000AAAAAA", event: input() }, { id: EV }, { id: EV, event: input(), contact: "x" }, [], "x"]) expect((await post(cookie, body)).status, JSON.stringify(body)).toBe(400);
    expect((await post(cookie, { id: null, event: input() }, false)).status).toBe(403);
    expect((await post("", { id: null, event: input() })).status).toBe(401);
    expect((await call(e, `${BASE}/api/app-events`)).status).toBe(401);
    expect(seen.some((s) => s.url.includes("wcfpromote"))).toBe(false);
  });

  it("an event under way can still be changed", () => {
    expect(cleanAppEvent(input({ date: addDays(TODAY, -1), endDate: addDays(TODAY, 1) }), SITE, TODAY).ok).toBe(true);
  });
});
