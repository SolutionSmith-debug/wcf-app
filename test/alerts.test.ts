// Alerts and the super admin "Alerts and reports" settings: shaping, input checks, and the routes as the signed-in user.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { keysFrom, saveFrom, shapeFeed, shapeSettings } from "../worker/alerts";
import { PER_KIND, fullKinds, isAlertKey, moreWaiting } from "../src/lib/alerts";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const OTHER = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const PERSON = "003WK0000000AAAAAA";
const OUTREACH = "a0XWK0000000AAAAAA";
const KEY = `interest:${PERSON}:2026-12-21`;

const item = (over: Record<string, unknown> = {}) => ({
  key: KEY, kind: "interest", area: "Resiliency", title: "New interest form", name: "Ann Example", detail: null,
  personId: PERSON, link: `/person/${PERSON}`, on: "2026-12-21", at: "2026-12-21T14:00:00Z", ...over,
});

describe("alert keys and shaping", () => {
  it("takes only well-formed keys of known kinds on real days", () => {
    expect(isAlertKey(KEY)).toBe(true);
    for (const bad of [`nope:${PERSON}:2026-12-21`, `interest:${PERSON}:2026-02-30`, `interest:not-an-id:2026-12-21`, `interest:${PERSON}`, 7, null])
      expect(isAlertKey(bad)).toBe(false);
    expect(keysFrom({ keys: [KEY, KEY] })).toEqual([KEY]);
    for (const b of [null, {}, { keys: [] }, { keys: KEY }, { keys: [KEY], userId: STAFF }, { keys: Array(201).fill(KEY) }, { keys: [KEY, "x"] }])
      expect(keysFrom(b as Record<string, unknown> | null)).toBeNull();
  });

  it("re-shapes the feed field by field and keeps links to the app's own pages", () => {
    const f = shapeFeed({
      asOf: "2026-12-21T22:00:00Z", days: 14, count: 3, done: 1, superAdmin: true, extra: "x",
      items: [
        item({ score: 27, note: "leak" }),
        item({ key: `inquiry:${OUTREACH}:2026-12-20`, kind: "inquiry", area: "Community", title: "Website inquiry", personId: null, link: "https://evil.example/x" }),
        item({ key: `lapsed:${OUTREACH}:2026-12-20`, kind: "interest" }),        // key and kind disagree
        item({ link: "/person/003WK0000000BBBBBB" }),                              // someone else's page
        item({ area: "Payroll" }),
      ],
      kinds: [{ key: "interest", label: "New interest form", area: "Resiliency" }, { key: "nope", label: "x", area: "Resiliency" }],
    });
    expect(f.items).toHaveLength(3);
    expect(f.items[0]).toEqual(item());
    expect(f.items[1].link).toBeNull();
    expect(f.items[2].link).toBeNull();
    expect(f.kinds).toEqual([{ key: "interest", label: "New interest form", area: "Resiliency" }]);
    expect(JSON.stringify(f)).not.toMatch(/extra|score|leak|evil/);
    expect(shapeFeed(null)).toMatchObject({ items: [], count: 0, superAdmin: false });
  });

  it("knows how many alerts wait beyond the 200 the page is sent, so the page can say so", () => {
    // Salesforce counts every alert that is waiting and sends the newest 200 (WCF_AppAlerts.MAX_ITEMS).
    const sent = Array.from({ length: 200 }, (_, n) => item({ key: `interest:003WK0000000A${String(n).padStart(3, "0")}AA:2026-12-21`, personId: null, link: null }));
    const f = shapeFeed({ asOf: "2026-12-21T22:00:00Z", days: 14, count: 312, done: 0, items: sent, kinds: [], superAdmin: false });
    expect(f.items).toHaveLength(200);
    expect(f.count).toBe(312);
    expect(moreWaiting(f)).toBe(112);
    // Nothing is missing when the whole list came, or when the count is behind the list.
    expect(moreWaiting({ count: 3, items: f.items.slice(0, 3) })).toBe(0);
    expect(moreWaiting({ count: 0, items: f.items.slice(0, 3) })).toBe(0);
  });

  it("names the kinds that fill their share of the list, because no count says how many of those are older", () => {
    // Salesforce reads the newest PER_KIND of a kind and counts only what it read (WCF_AppAlerts.PER_KIND).
    const some = (kind: string, n: number) => Array.from({ length: n }, (_, i) => item({ key: `${kind}:003WK0000000B${String(i).padStart(3, "0")}AA:2026-12-21`, kind, personId: null, link: null }));
    const kinds = [{ key: "interest", label: "New interest form", area: "Resiliency" }, { key: "inquiry", label: "New inquiry", area: "Community" }];
    const feed = (n: number) => shapeFeed({ asOf: "2026-12-21T22:00:00Z", days: 14, count: n + 3, done: 0, items: [...some("interest", n), ...some("inquiry", 3)], kinds, superAdmin: false });
    expect(PER_KIND).toBe(50);
    expect(fullKinds(feed(PER_KIND))).toEqual(["New interest form"]);
    expect(moreWaiting(feed(PER_KIND))).toBe(0);
    expect(fullKinds(feed(PER_KIND - 1))).toEqual([]);
  });

  it("re-shapes the settings page and drops anything that isn't an address-book entry", () => {
    const s = shapeSettings({
      asOf: "2026-12-21T22:00:00Z",
      alerts: [{ key: "high_risk", area: "Resiliency", label: "High-risk result", about: "x", gate: "responder", inApp: true, locked: true, active: true,
        audience: "everyone", people: [], chat: "urgent", chatDefault: "urgent", chatChoices: ["urgent", "off", "evil"], changedBy: null, changedOn: null },
        { key: "nope", area: "Resiliency", label: "x" }],
      reports: [{ key: "res.daily", label: "Resiliency daily summary", schedule: "Mornings", active: true, saved: false,
        sections: [{ key: "history", label: "Outreach", on: false }, { key: "Bad Key", label: "x" }],
        recipients: [{ key: "admin", name: "WCF Admin", email: "admin@example.org", locked: true }, { key: "x", name: "No address", email: "not an address" }] }],
      staff: [{ id: STAFF, name: "Pat Staff", email: "leak@example.org" }],
      addressBook: [{ key: "admin", name: "WCF Admin", email: "admin@example.org", locked: true }],
    });
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0].chatChoices).toEqual(["urgent", "off"]);
    expect(s.reports[0].sections).toEqual([{ key: "history", label: "Outreach", on: false }]);
    expect(s.reports[0].recipients).toEqual([{ key: "admin", name: "WCF Admin", email: "admin@example.org", locked: true }]);
    expect(s.staff).toEqual([{ id: STAFF, name: "Pat Staff" }]);
    expect(s.addressBook).toEqual([{ key: "admin", name: "WCF Admin", email: "admin@example.org" }]);
  });

  it("takes one setting change exactly as the page sends it", () => {
    expect(saveFrom({ kind: "alert", key: "interest", active: true, audience: "chosen", people: [STAFF, STAFF], chat: "off" }))
      .toEqual({ kind: "alert", key: "interest", active: true, audience: "chosen", people: [STAFF], chat: "off" });
    expect(saveFrom({ kind: "report", key: "res.daily", active: false, hidden: ["history"], recipients: ["admin", "info"] }))
      .toEqual({ kind: "report", key: "res.daily", active: false, hidden: ["history"], recipients: ["admin", "info"] });
    for (const b of [
      { kind: "alert", key: "interest", active: "yes", audience: "everyone" },
      { kind: "alert", key: "nope", active: true, audience: "everyone" },
      { kind: "alert", key: "interest", active: true, audience: "all" },
      { kind: "alert", key: "interest", active: true, audience: "everyone", chat: "everyone" },
      { kind: "alert", key: "interest", active: true, audience: "chosen", people: ["not-an-id"] },
      { kind: "alert", key: "interest", active: true, audience: "everyone", recipients: ["admin"] },
      { kind: "report", key: "res.daily", active: true, recipients: ["someone@example.org"] },
      { kind: "report", key: "res.daily", active: true, recipients: ["admin"], people: [STAFF] },
      { kind: "report", key: "nope", active: true },
      { kind: "user", key: "interest", active: true },
    ]) expect(saveFrom(b)).toBeNull();
  });
});

describe("alert routes, as the signed-in user", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let posted: { path: string; body: unknown }[] = [];
  let settingsAnswer: { status: number; body: unknown } = { status: 200, body: {} };
  function salesforce(feed: unknown = { asOf: "2026-12-21T22:00:00Z", days: 14, count: 1, done: 0, items: [item()], kinds: [], superAdmin: false }) {
    posted = [];
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname === "/services/apexrest/wcfalerts/v1/feed") return json(feed);
      if (u.pathname === "/services/apexrest/wcfalerts/v1/done" || u.pathname === "/services/apexrest/wcfalerts/v1/undone") {
        posted.push({ path: u.pathname, body: JSON.parse(String(init?.body)) });
        return json({ ok: true, done: 1 });
      }
      if (u.pathname === "/services/apexrest/wcfalerts/v1/settings") {
        if (init?.method === "POST") posted.push({ path: u.pathname, body: JSON.parse(String(init?.body)) });
        return json(settingsAnswer.body, settingsAnswer.status);
      }
      return undefined;
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    settingsAnswer = { status: 200, body: { asOf: "2026-12-21T22:00:00Z", alerts: [], reports: [], staff: [], addressBook: [] } };
  });
  afterEach(() => vi.restoreAllMocks());

  it("reads the feed as the user and passes marking done straight through", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/alerts`, { cookie });
    expect(r.status).toBe(200);
    expect((await r.json<{ items: unknown[] }>()).items).toEqual([item()]);
    expect((await call(e, `${APP}/api/alerts?user=${OTHER}`, { cookie })).status).toBe(400);
    const done = await call(e, `${APP}/api/alerts/done`, { cookie, method: "POST", write: true, body: JSON.stringify({ keys: [KEY] }) });
    expect(await done.json()).toEqual({ ok: true, done: 1 });
    await call(e, `${APP}/api/alerts/undone`, { cookie, method: "POST", write: true, body: JSON.stringify({ keys: [KEY] }) });
    expect(posted).toEqual([{ path: "/services/apexrest/wcfalerts/v1/done", body: { keys: [KEY] } }, { path: "/services/apexrest/wcfalerts/v1/undone", body: { keys: [KEY] } }]);
    expect(seen.filter((s) => s.url.includes("/wcfalerts/")).every((s) => s.auth === "Bearer access-1")).toBe(true);
  });

  it("refuses bad keys, cross-site writes and anyone not signed in", async () => {
    salesforce();
    const cookie = await staff();
    const done = (body: unknown, write = true) => call(e, `${APP}/api/alerts/done`, { cookie, method: "POST", write, body: JSON.stringify(body) });
    for (const b of [{ keys: ["x"] }, { keys: [KEY], owner: STAFF }, [KEY], {}]) expect((await done(b)).status).toBe(400);
    expect((await done({ keys: [KEY] }, false)).status).toBe(403);
    expect(posted).toEqual([]);
    for (const p of ["", "/settings"]) expect((await call(e, `${APP}/api/alerts${p}`)).status).toBe(401);
  });

  it("passes the settings refusal through in plain words and logs which setting, without names", async () => {
    salesforce();
    const cookie = await staff();
    const save = (body: unknown) => call(e, `${APP}/api/alerts/settings`, { cookie, method: "POST", write: true, body: JSON.stringify(body) });
    settingsAnswer = { status: 400, body: { error: "locked" } };
    const r = await save({ kind: "report", key: "res.daily", active: true, hidden: [], recipients: ["info"] });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: "locked" });
    settingsAnswer = { status: 200, body: { asOf: "2026-12-21T22:00:00Z", alerts: [], reports: [], staff: [], addressBook: [] } };
    expect((await save({ kind: "alert", key: "interest", active: true, audience: "chosen", people: [OTHER] })).status).toBe(200);
    settingsAnswer = { status: 403, body: { error: "forbidden" } };
    expect((await save({ kind: "alert", key: "interest", active: false, audience: "everyone" })).status).toBe(403);
    expect((await save({ kind: "alert", key: "interest", active: true, audience: "everyone", extra: 1 })).status).toBe(400);
    expect(posted.map((p) => p.body)).toEqual([
      { kind: "report", key: "res.daily", active: true, hidden: [], recipients: ["info"] },
      { kind: "alert", key: "interest", active: true, audience: "chosen", people: [OTHER], chat: null },
      { kind: "alert", key: "interest", active: false, audience: "everyone", people: [], chat: null },
    ]);
    const log = await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action = 'alerts.settings' ORDER BY id").all();
    expect(log.results).toEqual([
      { action: "alerts.settings", outcome: "denied", detail: "report res.daily: on (locked)" },
      { action: "alerts.settings", outcome: "ok", detail: "alert interest: on" },
      { action: "alerts.settings", outcome: "denied", detail: "alert interest: off" },
    ]);
    expect(JSON.stringify(log.results)).not.toContain(OTHER);
  });

  it("works with sample data on localhost: mark done, undo, and the locks", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const feed = await (await call(m, `${LOCAL}/api/alerts`, { cookie })).json<{ items: { key: string }[]; count: number }>();
    expect(feed.items.length).toBeGreaterThan(3);
    const key = feed.items[0].key;
    await call(m, `${LOCAL}/api/alerts/done`, { cookie, method: "POST", write: true, body: JSON.stringify({ keys: [key] }) });
    const after = await (await call(m, `${LOCAL}/api/alerts`, { cookie })).json<{ items: { key: string }[]; done: number }>();
    expect(after.items.map((i) => i.key)).not.toContain(key);
    expect(after.done).toBe(1);
    await call(m, `${LOCAL}/api/alerts/undone`, { cookie, method: "POST", write: true, body: JSON.stringify({ keys: [key] }) });
    const save = (body: unknown) => call(m, `${LOCAL}/api/alerts/settings`, { cookie, method: "POST", write: true, body: JSON.stringify(body) });
    expect((await (await save({ kind: "alert", key: "high_risk", active: false, audience: "everyone" })).json<{ error: string }>()).error).toBe("locked");
    expect((await (await save({ kind: "report", key: "dog.daily", active: true, recipients: ["admin"] })).json<{ error: string }>()).error).toBe("locked");
    const ok = await save({ kind: "report", key: "dog.daily", active: false, hidden: ["history"], recipients: ["admin", "info"] });
    const s = await ok.json<{ reports: { key: string; active: boolean; saved: boolean }[] }>();
    expect(s.reports.find((r) => r.key === "dog.daily")).toMatchObject({ active: false, saved: true });
  });
});
