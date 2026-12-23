// Staff access: super admins give and take away the app's own roles. Salesforce (WCF_AppAccess) has the last word on
// every rule; these tests cover what the Worker lets through, what it does afterwards and what it never does.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { seal } from "../worker/crypto";
import { readOutbox } from "../worker/mail";
import { checkChange, cleanStaffAccess } from "../worker/staff-access";
import { REFUSALS, ROLE_NAMES, cleanReason, roleInfo, whyNot, type StaffAccessData } from "../src/lib/staff-access";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const BOSS = "005WK000000TEST1AA";
const LEE = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const CHANGE = "a3CWK0000000AAAAAA";
const WHY = "Covers event check-in this winter.";
const BASE = "/services/apexrest/wcfappaccess/v1";

const sfOverview = (roles: string[] = ["WCF_App_User"]) => ({
  asOf: "2026-12-22T18:00:00Z", me: BOSS, roles: ROLE_NAMES.map((name) => ({ name, ready: name !== "WCF_Board_Chair" })),
  people: [
    { userId: BOSS, name: "Pat Boss", title: null, profile: "Standard User", active: true, lastLogin: "2026-12-22T17:00:00Z", sfAdmin: false, roles: [{ name: "WCF_App_User", via: null }, { name: "WCF_Super_Admin", via: null }] },
    { userId: LEE, name: "Lee Other", title: "Events", profile: "Standard User", active: true, lastLogin: null, sfAdmin: false, roles: roles.map((name) => ({ name, via: null })) },
  ],
  changes: [{ ref: "ACH-0001", on: "2026-12-22T18:00:00Z", by: "Pat Boss", userId: LEE, person: "Lee Other", role: "WCF_Volunteer_Staff", give: true, reason: WHY, status: "Done", result: null }],
});

describe("shaping and checking", () => {
  it("keeps only listed roles, real users and known fields", () => {
    const raw = sfOverview();
    (raw.people[1] as Record<string, unknown>).email = "lee@example.org";
    raw.people[1].roles.push({ name: "WCF_Member_Service", via: null }, { name: "constructor", via: null });
    raw.people.push({ ...raw.people[1], userId: "003WK0000000AAAAAA", name: "A Contact" });
    raw.changes.push({ ...raw.changes[0], ref: "ACH-0002", role: "SomethingElse" }, { ...raw.changes[0], ref: "ACH-0003", status: "Odd" });
    const d = cleanStaffAccess(raw);
    expect(d.people.map((p) => p.name)).toEqual(["Pat Boss", "Lee Other"]);
    expect(d.people[1].roles).toEqual([{ name: "WCF_App_User", via: null }]);
    expect(d.notReady).toEqual(["WCF_Board_Chair"]);
    expect(d.changes.map((c) => [c.ref, c.role])).toEqual([["ACH-0001", "WCF_Volunteer_Staff"], ["ACH-0002", null]]);
    expect(JSON.stringify(d)).not.toContain("example.org");
    expect(cleanStaffAccess(null)).toMatchObject({ me: "", people: [], changes: [], notReady: ROLE_NAMES });
  });

  it("takes one change with exactly its own fields", () => {
    const ok = (id: string) => id === LEE;
    const good = { userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: ` ${WHY}\n` };
    expect(checkChange(good, ok)).toEqual({ ...good, reason: WHY });
    for (const bad of [null, {}, { ...good, by: BOSS }, { ...good, userId: "x" }, { ...good, role: "WCF_Member_Service" }, { ...good, role: "toString" }, { ...good, give: "true" }, { ...good, give: undefined }])
      expect(checkChange(bad as Record<string, unknown> | null, ok)).toBe("bad_request");
    for (const reason of [undefined, 7, "", "too short", "x".repeat(501), "         \n\n        "]) expect(checkChange({ ...good, reason }, ok)).toBe("bad_reason");
    expect(cleanReason("Because\u0000 of  this")).toBe("Because of this");
  });

  it("explains each rule before asking, in the order Salesforce checks them", () => {
    const d: StaffAccessData = cleanStaffAccess(sfOverview());
    const [boss, lee] = d.people;
    expect(whyNot(d, boss, "WCF_Score_Viewer", true)).toBe("own_access");
    expect(whyNot(d, boss, "WCF_Super_Admin", false)).toBe("own_access");
    expect(whyNot(d, lee, "WCF_Score_Viewer", true)).toBeNull();
    expect(whyNot(d, lee, "WCF_Score_Viewer", false)).toBe("no_change");
    expect(whyNot(d, lee, "WCF_Board_Chair", true)).toBe("role_missing");
    expect(whyNot(d, { ...lee, roles: [] }, "WCF_Score_Viewer", true)).toBe("needs_app");
    expect(whyNot(d, { ...lee, roles: [] }, "WCF_App_User", true)).toBeNull();
    expect(whyNot(d, { ...lee, active: false }, "WCF_Score_Viewer", true)).toBe("person_off");
    expect(whyNot(d, { ...lee, roles: [{ name: "WCF_App_User", via: "Staff bundle" }] }, "WCF_App_User", false)).toBe("via_group");
    const deputy = { ...lee, roles: [...lee.roles, { name: "WCF_Safety_Deputy" as const, via: null }] };
    const d2 = { ...d, people: [boss, deputy, { ...lee, userId: "005WK000000TEST3AA" }] };
    expect(whyNot(d2, deputy, "WCF_Safety_Lead", true)).toBe("role_conflict");
    expect(whyNot(d2, d2.people[2], "WCF_Safety_Deputy", true)).toBe("one_person");
  });
});

describe("as the signed-in person", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  /** What Salesforce answers for each step; the default is a change that works. */
  let answer: { request?: () => Response; apply?: () => Response; access?: () => Response };
  let seen: Seen[];

  beforeEach(async () => {
    e = makeEnv({ STAFF_ALERT_TO: "admin@example.org" });
    await env.DB.batch(["sessions", "audit_log", "outbox"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = {};
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${BOSS}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: BOSS, organization_id: ORG, display_name: "Pat Boss", active: true });
      if (u.pathname.endsWith("/revoke")) return new Response("");
      if (u.pathname === `${BASE}/request`) return answer.request?.() ?? json({ changeId: CHANGE });
      if (u.pathname === `${BASE}/apply`) return answer.apply?.() ?? json({ ok: true, also: [] });
      if (u.pathname === `${BASE}/access`) return answer.access?.() ?? json(sfOverview(["WCF_App_User", "WCF_Volunteer_Staff"]));
      return undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const change = (over: Record<string, unknown> = {}, init: { write?: boolean; headers?: Record<string, string> } = {}) =>
    call(e, `${APP}/api/staff-access`, { method: "POST", write: init.write ?? true, cookie, headers: init.headers, body: JSON.stringify({ userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: WHY, ...over }) });
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'access.%' ORDER BY id").all()).results;
  const apexCalls = () => seen.filter((s) => s.url.includes("wcfappaccess")).map((s) => new URL(s.url).pathname.split("/").pop());

  it("writes the change down first, makes it second, then shows how things stand", async () => {
    const r = await change();
    expect(r.status).toBe(200);
    const b = await r.json<{ also: string[]; data: StaffAccessData }>();
    expect(b.also).toEqual([]);
    expect(b.data.people[1].roles.map((h) => h.name)).toEqual(["WCF_App_User", "WCF_Volunteer_Staff"]);
    expect(apexCalls()).toEqual(["request", "apply", "access"]);
    expect(JSON.parse(seen[0].body!)).toEqual({ userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: WHY });
    expect(JSON.parse(seen[1].body!)).toEqual({ changeId: CHANGE });
    // The app's own log: who, for whom, which role. Never the reason.
    expect(await logs()).toEqual([{ action: "access.give", record_id: LEE, outcome: "ok", detail: "Event check-in and volunteers" }]);
    expect(await readOutbox(e)).toEqual([]);   // an ordinary role: no email
  });

  it("never asks Salesforce to change the signed-in person's own access", async () => {
    for (const over of [{ userId: BOSS, role: "WCF_Score_Viewer" }, { userId: BOSS, role: "WCF_Super_Admin", give: false }]) {
      const r = await change(over);
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "own_access" });
    }
    expect(apexCalls()).toEqual([]);
    expect((await logs()).map((l) => l.outcome)).toEqual(["denied", "denied"]);
  });

  it("passes on Salesforce's refusals in the page's words, and never makes a change it refused to write down", async () => {
    answer.request = () => json({ error: "one_person" }, 409);
    let r = await change({ role: "WCF_Safety_Lead" });
    expect([r.status, await r.json()]).toEqual([409, { error: "one_person" }]);
    expect(apexCalls()).toEqual(["request"]);
    answer.request = () => json({ error: "forbidden" }, 403);
    r = await change();
    expect([r.status, await r.json()]).toEqual([403, { error: "forbidden" }]);
    answer.request = undefined;
    answer.apply = () => json({ error: "own_access" }, 409);
    r = await change();
    expect([r.status, await r.json()]).toEqual([409, { error: "own_access" }]);
    answer.apply = () => json({ error: "something_new" }, 409);
    r = await change();
    expect([r.status, await r.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
    expect((await logs()).map((l) => l.outcome)).toEqual(["denied", "denied", "denied", "error"]);
    expect(await readOutbox(e)).toEqual([]);
  });

  it("refuses a super admin list to everyone else", async () => {
    answer.access = () => json({ error: "forbidden" }, 403);
    expect((await call(e, `${APP}/api/staff-access`, { cookie })).status).toBe(403);
    expect((await call(e, `${APP}/api/staff-access`)).status).toBe(401);
    expect((await call(e, `${APP}/api/staff-access?as=${LEE}`, { cookie })).status).toBe(400);
  });

  it("needs the app's own page to make a change", async () => {
    expect((await change({}, { write: false })).status).toBe(403);
    expect((await change({}, { headers: { Origin: "https://evil.example" } })).status).toBe(403);
    expect((await change({ role: "WCF_Member_Service" })).status).toBe(400);
    expect((await change({ userId: LEE.slice(0, 15) })).status).toBe(400);
    expect((await change({ reason: "short" })).status).toBe(400);
    expect(apexCalls()).toEqual([]);
  });

  it("tells WCF's admin mailbox about a private role, without the reason", async () => {
    expect((await change({ role: "WCF_Score_Viewer" })).status).toBe(200);
    const [m] = await readOutbox(e);
    expect(m.to).toBe("admin@example.org");
    expect(m.text).toContain("Pat Boss gave this role to Lee Other: Score viewer.");
    expect(m.text).not.toContain(WHY);
  });

  it("signs a person out of the app and ends their agents when app sign-in is taken away", async () => {
    const key = e.TOKEN_ENC_KEY;
    const t = Math.floor(Date.now() / 1000);
    const session = async (hash: string, user: string) => env.DB.prepare(
      "INSERT INTO sessions (id_hash, sf_user_id, sf_org_id, display_name, instance_url, access_enc, refresh_enc, created_at, last_seen_at) VALUES (?, ?, ?, 'X', ?, ?, ?, ?, ?)",
    ).bind(hash, user, ORG, SF, await seal(key, "lee-access"), await seal(key, "lee-refresh"), t, t).run();
    await session("lee-1", LEE);
    await session("lee-2", LEE);
    await session("other", "005WK000000TEST9AA");
    answer.apply = () => json({ ok: true, also: ["WCF_Score_Viewer", "WCF_Member_Service"] });
    const r = await change({ role: "WCF_App_User", give: false });
    expect(await r.json()).toMatchObject({ ok: true, also: ["WCF_Score_Viewer"] });
    const left = (await env.DB.prepare("SELECT id_hash, sf_user_id FROM sessions ORDER BY sf_user_id").all<{ id_hash: string; sf_user_id: string }>()).results;
    expect(left.map((x) => x.sf_user_id)).toEqual([BOSS, "005WK000000TEST9AA"]);
    expect(seen.filter((s) => s.url.endsWith("/revoke")).length).toBe(2);
    expect((await logs())[0]).toMatchObject({ action: "access.take", outcome: "ok", detail: "App sign-in (and 1 more)" });
    expect((await readOutbox(e))[0].text).toContain("took away this role from Lee Other: Score viewer.");
  });

  it("says a finished change is done even when the page can't be read again", async () => {
    answer.access = () => new Response("", { status: 500 });
    const r = await change({ role: "WCF_Score_Viewer" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, also: [], data: null }]);
    expect((await logs())[0]).toMatchObject({ outcome: "ok" });
  });
});

describe("sample data (localhost)", () => {
  it("follows the same rules", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const post = async (userId: string, role: string, give: boolean) => {
      const r = await call(e, `${LOCAL}/api/staff-access`, { method: "POST", write: true, cookie, body: JSON.stringify({ userId, role, give, reason: WHY }) });
      return r.json<{ error?: string; also?: string[]; data?: StaffAccessData }>();
    };
    const dana = "005SAMPLE000000002", riley = "005SAMPLE000000003", jordan = "005SAMPLE000000005", me = "005SAMPLE000000001";
    expect((await post(me, "WCF_Score_Viewer", true)).error).toBe("own_access");
    expect((await post(jordan, "WCF_Development", true)).error).toBe("needs_app");
    expect((await post(riley, "WCF_Safety_Deputy", true)).error).toBe("one_person");
    expect((await post(dana, "WCF_Safety_Lead", true)).error).toBe("role_conflict");
    const given = await post(riley, "WCF_Development", true);
    expect(given.data!.people.find((p) => p.userId === riley)!.roles.map((h) => h.name)).toContain("WCF_Development");
    expect((await post(dana, "WCF_App_User", false)).also).toEqual(["WCF_Safety_Deputy", "WCF_Score_Viewer"]);
  });
});

describe("kept in step with Salesforce", () => {
  it("has one plain title and refusal for everything the Apex class knows", async () => {
    const apex = (await import("../salesforce/classes/WCF_AppAccess.cls?raw")).default;
    const block = /List<String> ROLES = new List<String>\{([\s\S]*?)\};/.exec(apex)![1].replace(/\bAPP\b/, "'WCF_App_User'").replace(/\bPERM\b/, "'WCF_Super_Admin'");
    expect([...block.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()).toEqual([...ROLE_NAMES].sort());
    expect(new Set(ROLE_NAMES.map((r) => roleInfo(r).title)).size).toBe(ROLE_NAMES.length);
    for (const m of apex.matchAll(/(?:return|fail\(409,) '([a-z_]+)'/g)) expect(Object.keys(REFUSALS)).toContain(m[1]);
  });

  it("knows every permission set in the repo: on the page, or left off for a reason", () => {
    const leftOff = [
      "WCF_Member_Service", "WCF_Alert_Service", // the integration user's own
      "WCF_Board_Director", // directors aren't staff, and their sign-in is off
      "WCF_Donation_Tracker", "WCF_Donation_Forms", // records in Salesforce itself, nothing in the app
    ];
    const files = Object.keys(import.meta.glob("../salesforce/permissionsets/*.permissionset-meta.xml")).map((f) => /([^/]+)\.permissionset/.exec(f)![1]);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => !(ROLE_NAMES as readonly string[]).includes(f) && !leftOff.includes(f))).toEqual([]);
  });
});
