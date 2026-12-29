// Systems & Governance for Salesforce admins: limits and storage meters, and the quarterly access review.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanAccess, cleanLimits, reviewNote } from "../worker/governance";
import { byPerson, type AccessData, type AccessGrant, type HealthData } from "../src/lib/governance";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const OTHER = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const PS = "0PSWK0000000AAAAAA";
const PROFILE = "00eWK0000000AAAAAA";

const sfAccess = (extra: Record<string, unknown> = {}) => ({
  asOf: "2026-12-22T01:00:00.000Z", quarter: "2026-Q4", dueBy: "2026-12-31", staleDays: 90, people: 2, flagged: 1,
  grants: [
    { id: PROFILE, kind: "profile", name: "System Administrator", label: "System Administrator", wcf: false, sensitive: ["modifyAll", "viewSetup"],
      holders: [{ userId: STAFF, name: "Pat Staff", profile: "System Administrator", active: true, lastLogin: "2026-12-21T15:00:00.000Z", type: "Standard", expires: null, flags: [] }] },
    { id: PS, kind: "set", name: "WCF_Score_Viewer", label: "WCF Score Viewer", wcf: true, sensitive: ["scores"],
      holders: [{ userId: OTHER, name: "Lee Other", profile: "Standard User", active: true, lastLogin: null, type: "Standard", expires: "2027-01-31T05:00:00.000Z", flags: ["never"] }] },
  ],
  done: null, history: [], ...extra,
});

describe("shaping Salesforce's answers", () => {
  it("keeps only the known limits, as whole numbers, in a fixed order", () => {
    const l = cleanLimits({ available: true, rows: [
      { key: "FileStorageMB", used: 12.4, max: 1024 }, { key: "DailyApiRequests", used: 500, max: 115000, extra: "x" },
      { key: "DailyApiRequests", used: 1, max: 1 }, { key: "Secret", used: 1, max: 2 }, { key: "SingleEmail", used: -4, max: "5000" },
    ] });
    expect(l).toEqual({ available: true, rows: [
      { key: "DailyApiRequests", used: 500, max: 115000 }, { key: "FileStorageMB", used: 12, max: 1024 }, { key: "SingleEmail", used: 0, max: 0 },
    ] });
    expect(cleanLimits(null)).toEqual({ available: false, rows: [] });
  });

  it("re-shapes the access review field by field and builds every link from an Id in the user's own org", () => {
    const raw = sfAccess();
    (raw.grants[1].holders as Record<string, unknown>[]).push(
      { userId: "not-an-id", name: "Bad" },
      { userId: "003WK0000000AAAAAA", name: "A Contact" },
      { userId: "005WK000000TEST3AA", name: "Guest\nUser", active: true, type: "Guest", flags: ["never", "never", "hacked"], email: "x@example.org", username: "u" },
    );
    raw.grants.push({ id: "001WK0000000AAAAAA", kind: "set", name: "X", label: "Wrong prefix", wcf: false, sensitive: [], holders: [] });
    raw.grants.push({ id: PS, kind: "role", name: "X", label: "Unknown kind", wcf: false, sensitive: [], holders: [] } as never);
    const d = cleanAccess({ ...raw, done: { on: "2026-12-22T01:00:00.000Z", by: "Pat Staff", quarter: "2026-Q4", people: 2, flagged: 1, note: "Took\u0007 one off\nfor now" } }, SF);
    expect(d.grants.map((g) => g.label)).toEqual(["System Administrator", "WCF Score Viewer"]);
    expect(d.grants[0].name).toBeNull();
    expect(d.grants[0].url).toBe(`${SF}/lightning/setup/EnhancedProfiles/page?address=%2F${PROFILE}`);
    expect(d.grants[1].url).toBe(`${SF}/lightning/setup/PermSets/page?address=%2F${PS}`);
    const holders = d.grants[1].holders;
    expect(holders.map((h) => h.name)).toEqual(["Lee Other", "Guest User"]);
    expect(holders[0]).toEqual({
      userId: OTHER, name: "Lee Other", profile: "Standard User", active: true, lastLogin: null, type: null, expires: "2027-01-31T05:00:00.000Z",
      flags: ["never"], url: `${SF}/lightning/setup/ManageUsers/page?address=${encodeURIComponent(`/${OTHER}?noredirect=1&isUserEntityOverride=1`)}`,
    });
    expect(holders[1].type).toBe("Guest");
    expect(holders[1].flags).toEqual(["never"]);
    expect(JSON.stringify(d)).not.toMatch(/x@example\.org|username|hacked/);
    expect(d.done).toEqual({ on: "2026-12-22T01:00:00.000Z", by: "Pat Staff", quarter: "2026-Q4", people: 2, flagged: 1, note: "Took one off\nfor now" });
    expect(cleanAccess({ quarter: "2026-Q5", dueBy: "soon", grants: "x", history: [{ quarter: "nope" }] }, SF))
      .toMatchObject({ quarter: "", dueBy: "", grants: [], history: [], done: null, staleDays: 90 });
  });

  it("puts each person in the review once, with everything they hold", () => {
    const who = (n: number, name: string, extra = {}) => ({ userId: `005WK00000TEST${n}`, name, profile: "Standard User", active: true, lastLogin: "2026-12-21T15:00:00.000Z", type: null, expires: null, flags: [], url: null, ...extra });
    const [lee, pat, sam] = [who(1, "Lee"), who(2, "Pat"), who(3, "Sam", { flags: ["stale"] })];
    const site = who(4, "Site", { type: "Guest", lastLogin: null, flags: ["never"] });
    const bad = who(5, "Open site", { type: "Guest", lastLogin: null, flags: ["never"] });
    const partner = who(6, "Partner", { type: "PowerPartner", lastLogin: null, flags: ["never"] });
    const g = (kind: AccessGrant["kind"], name: string | null, label: string, sensitive: AccessGrant["sensitive"], holders: unknown[]) =>
      ({ id: label, kind, name, label, wcf: false, sensitive, holders, url: null }) as AccessGrant;
    const people = byPerson([
      g("profile", null, "Standard User", ["viewSetup"], [lee, pat, sam]),
      g("set", "WCF_Score_Viewer", "WCF Score Viewer", ["scores"], [{ ...pat, expires: "2027-01-31T05:00:00.000Z" }]),
      g("set", "Data", "Data loader", ["viewSetup", "viewAll", "modifyAll"], [pat, bad]),
      g("group", "WCF_Community_Track", "Track", [], [lee]),
      g("set", "Other", "Some package", [], [pat, site, partner]),
    ]);
    expect(people.map((p) => [p.name, p.group])).toEqual([
      ["Lee", "everyday"], ["Open site", "check"], ["Partner", "check"], ["Pat", "private"], ["Sam", "check"], ["Site", "system"],
    ]);
    const p = people.find((x) => x.name === "Pat")!;
    expect(p.reasons).toEqual(["modifyAll", "viewAll", "scores"]);
    expect(p.sensitive.map((i) => [i.label, i.reasons, i.expires])).toEqual([
      ["Score viewer", ["scores"], "2027-01-31T05:00:00.000Z"], ["Data loader", ["modifyAll", "viewAll"], null],
    ]);
    expect(p.other.map((i) => i.label)).toEqual(["Some package"]);
    expect(people[0].other.map((i) => i.label)).toEqual(["Community relations track"]);
  });

  it("takes a review note and nothing else", () => {
    expect(reviewNote({})).toEqual({ note: "" });
    expect(reviewNote({ note: "  Took X off\r\nthe score viewer\u0000 " })).toEqual({ note: "Took X off\nthe score viewer" });
    expect(reviewNote({ note: null })).toEqual({ note: "" });
    expect(reviewNote({ note: "x".repeat(1001) })).toEqual({ error: "note_too_long" });
    for (const b of [null, { note: 5 }, { note: "ok", userId: STAFF }, { quarter: "2026-Q1" }]) expect(reviewNote(b as never)).toEqual({ error: "bad_request" });
  });
});

describe("staff: limits, storage and the access review", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let posted: unknown[] = [];
  let answer = 200;
  function salesforce() {
    posted = [];
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (answer !== 200 && u.pathname.startsWith("/services/apexrest/wcfapp/v1/governance/")) return json({ error: "forbidden" }, answer);
      if (u.pathname === "/services/apexrest/wcfapp/v1/governance/limits")
        return json({ asOf: "x", available: true, rows: [{ key: "DailyApiRequests", used: 90000, max: 100000 }, { key: "DataStorageMB", used: 100, max: 1024 }] });
      if (u.pathname === "/services/apexrest/wcfapp/v1/governance/access") {
        if (init?.method === "POST") {
          posted.push(JSON.parse(String(init.body)));
          return json(sfAccess({ done: { on: "2026-12-22T01:00:00.000Z", by: "Pat Staff", quarter: "2026-Q4", people: 2, flagged: 1, note: "Took Lee off" } }));
        }
        return json(sfAccess());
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
    answer = 200;
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks Salesforce as the signed-in user, then adds the app's own storage", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/governance/health`, { cookie });
    expect(r.status).toBe(200);
    const d = await r.json<HealthData>();
    expect(d.salesforce.rows).toEqual([{ key: "DailyApiRequests", used: 90000, max: 100000 }, { key: "DataStorageMB", used: 100, max: 1024 }]);
    expect(d.media).toMatchObject({ storedBytes: 0, stopBytes: 9e9 });
    expect(d.database === null || (d.database.bytes > 0 && d.database.maxBytes === 500e6)).toBe(true);
    expect(seen.filter((s) => s.url.includes("/governance/")).every((s) => s.auth === "Bearer access-1" && s.method === "GET")).toBe(true);
    expect((await call(e, `${APP}/api/governance/health?x=1`, { cookie })).status).toBe(400);
  });

  it("shows nothing, not even the app's own storage, when Salesforce says no", async () => {
    salesforce();
    const cookie = await staff();
    answer = 403;
    for (const p of ["health", "access"]) {
      const r = await call(e, `${APP}/api/governance/${p}`, { cookie });
      expect([r.status, await r.json()]).toEqual([403, { error: "forbidden" }]);
    }
    const r = await call(e, `${APP}/api/governance/access`, { cookie, method: "POST", write: true, body: "{}" });
    expect(r.status).toBe(403);
    const log = await env.DB.prepare("SELECT action, outcome FROM audit_log WHERE action = 'access.review'").all();
    expect(log.results).toEqual([{ action: "access.review", outcome: "denied" }]);
  });

  it("lists who holds what, records a review with only the note, and logs counts, not names or the note", async () => {
    salesforce();
    const cookie = await staff();
    const list = await (await call(e, `${APP}/api/governance/access`, { cookie })).json<AccessData>();
    expect(list.grants.map((g) => g.holders.map((h) => h.name))).toEqual([["Pat Staff"], ["Lee Other"]]);
    expect(list.done).toBeNull();
    const post = (body: unknown, write = true) => call(e, `${APP}/api/governance/access`, { cookie, method: "POST", write, body: JSON.stringify(body) });
    expect((await post({ note: "x" }, false)).status).toBe(403);
    for (const body of [{ note: 1 }, { note: "x", userId: OTHER }, ["x"]]) expect((await post(body)).status).toBe(400);
    expect(await (await post({ note: "y".repeat(1001) })).json()).toEqual({ error: "note_too_long" });
    expect(posted).toEqual([]);
    const r = await post({ note: " Took Lee off " });
    expect(r.status).toBe(200);
    expect((await r.json<AccessData>()).done?.note).toBe("Took Lee off");
    expect(posted).toEqual([{ note: "Took Lee off" }]);
    await post({});
    expect(posted[1]).toEqual({});
    const log = await env.DB.prepare("SELECT action, outcome, detail, record_id FROM audit_log WHERE action = 'access.review'").all();
    expect(log.results).toEqual([
      { action: "access.review", outcome: "ok", detail: "2 people, 1 flagged", record_id: null },
      { action: "access.review", outcome: "ok", detail: "2 people, 1 flagged", record_id: null },
    ]);
    expect(JSON.stringify(log.results)).not.toMatch(/Lee|Took/);
  });

  it("passes the key of the press on, so Salesforce can tell a second try from a second review", async () => {
    salesforce();
    const cookie = await staff();
    const post = (key: string) => call(e, `${APP}/api/governance/access`, { cookie, method: "POST", write: true, headers: { "X-WCF-Save": key }, body: "{}" });
    expect((await post("press-0000000000000001")).status).toBe(200);
    expect((await post("not a key")).status).toBe(200);
    expect(posted).toEqual([{ key: "press-0000000000000001" }, {}]);
  });

  it("needs staff sign-in", async () => {
    for (const p of ["health", "access"]) expect((await call(e, `${APP}/api/governance/${p}`)).status).toBe(401);
    expect((await call(e, `${APP}/api/governance/access`, { method: "POST", write: true, body: "{}" })).status).toBe(401);
  });

  it("works with sample data on localhost", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const h = await (await call(m, `${LOCAL}/api/governance/health`, { cookie })).json<HealthData>();
    expect(h.salesforce.rows.length).toBe(6);
    const before = await (await call(m, `${LOCAL}/api/governance/access`, { cookie })).json<AccessData>();
    expect(before.grants[0].sensitive.length).toBeGreaterThan(0);
    const after = await (await call(m, `${LOCAL}/api/governance/access`, { cookie, method: "POST", write: true, body: JSON.stringify({ note: "Sample" }) })).json<AccessData>();
    expect(after.done?.note).toBe("Sample");
    expect(after.history[0].quarter).toBe(after.quarter);
    const again = async (key: string) => (await (await call(m, `${LOCAL}/api/governance/access`, { cookie, method: "POST", write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify({ note: "Sample twice" }) })).json<AccessData>())
      .history.filter((h) => h.note === "Sample twice").length;
    expect([await again("press-0000000000000001"), await again("press-0000000000000001"), await again("press-0000000000000002")]).toEqual([1, 1, 2]);
  });
});
