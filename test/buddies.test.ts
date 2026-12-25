// Battle buddies, staff side, and the Mission Brief's running order (Seth and A.J., Dec 24 2026).
// Salesforce is a fake here; the class and the people are made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { cleanGroups } from "../worker/buddies";
import { briefOrder, clock, mondayOf, phoneDigits, phoneShown, suggestGroups, talkedLately, type BuddyPerson, type StaffBuddies } from "../src/lib/buddies";
import classStaff from "../salesforce/permissionsets/WCF_Class_Staff.permissionset-meta.xml?raw";
import memberService from "../salesforce/permissionsets/WCF_Member_Service.permissionset-meta.xml?raw";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfapp/v1/buddies";
const K = "a0YWK0000000001AAA", K2 = "a0YWK0000000002AAA", P = [1, 2, 3, 4].map((n) => `a0XWK000000000${n}AAA`), G = `${K}-20261201-0123456789ab`;
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
const LEAK = { email: "ann@example.org", phone: "3525550100", createdById: STAFF };

const board = (over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-24T15:00:00Z", week: "2026-12-21", ...LEAK, cohort: { id: K, name: "Class 9", finished: false, starts: "2026-12-01", ...LEAK },
  people: [...P.map((id, i) => ({ id, name: `Person ${i + 1}`, team: i ? "Bravo" : null, own: i === 3, group: i < 2 ? G : i === 2 ? "made-up" : null, ...LEAK })), { id: "x", name: "No one" }],
  groups: [{ id: G, since: "2026-12-01", talked: ["2026-12-14", "junk"], pressedBy: "Person 1", ...LEAK }, { id: "bad", since: "2026-12-01", talked: [] }], ...over,
});
let answers: Record<string, () => Response>;
const world = (): Seen[] => outside((u) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)]?.() : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string | undefined, path: string) => call(e, `${APP}/api/buddies${path}`, { cookie });
const post = (cookie: string | undefined, path: string, body: unknown, write = true) => call(e, `${APP}/api/buddies${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const toSf = (seen: Seen[]) => seen.filter((s) => s.url.includes(BASE));

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = { class: () => json(board()), pair: () => json(board()), split: () => json(board()) };
});
afterEach(() => vi.restoreAllMocks());

describe("pairing people in a class", () => {
  it("needs a staff sign-in, and a write needs the app's own header", async () => {
    world();
    expect((await get(undefined, `?cohort=${K}`)).status).toBe(401);
    for (const p of ["/pair", "/split"]) expect((await post(undefined, p, {})).status).toBe(401);
    const cookie = await signIn();
    for (const p of ["/pair", "/split"]) expect((await post(cookie, p, {}, false)).status).toBe(403);
  });

  it("shows who is with whom and whether they talked, and nothing else", async () => {
    world();
    const d = await (await get(await signIn(), `?cohort=${K}`)).json<StaffBuddies>();
    expect(d.groups).toEqual([{ id: G, since: "2026-12-01", talked: ["2026-12-14"] }]);
    expect(d.people.map((p) => p.group)).toEqual([G, G, null, null]);
    expect(Object.keys(d.people[0]).sort()).toEqual(["group", "id", "name", "own", "team"]);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|5550100|pressedBy|005WK/);
  });

  it("refuses another class's answer and a request it doesn't know", async () => {
    world();
    const cookie = await signIn();
    for (const p of ["", "?cohort=x", `?cohort=${K}&who=1`]) expect((await get(cookie, p)).status, p).toBe(400);
    answers.class = () => json(board({ cohort: { id: K2 } }));
    expect((await get(cookie, `?cohort=${K}`)).status).toBe(502);
  });

  it("pairs and splits, says why not, and logs the class and the step only", async () => {
    const seen = world(), cookie = await signIn();
    for (const bad of [{ cohort: K }, { cohort: K, groups: [] }, { cohort: K, groups: [[P[0]]] }, { cohort: K, groups: [P] }, { cohort: K, groups: [[P[0], P[0]]] }, { cohort: K, groups: [[P[0], P[1]]], who: 1 }, { cohort: "x", groups: [[P[0], P[1]]] }])
      expect((await post(cookie, "/pair", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post(cookie, "/split", { cohort: K, group: "x" })).status).toBe(400);
    expect(toSf(seen)).toHaveLength(0);
    expect((await post(cookie, "/pair", { cohort: K, groups: [[P[0], P[1]]] })).status).toBe(200);
    expect((await post(cookie, "/split", { cohort: K, group: G })).status).toBe(200);
    expect(toSf(seen).map((s) => JSON.parse(s.body!) as unknown)).toEqual([{ cohort: K, groups: [[P[0], P[1]]] }, { cohort: K, group: G }]);
    for (const why of ["changed", "own_record", "class_over"]) {
      answers.pair = () => json({ error: why }, 409);
      expect(await (await post(cookie, "/pair", { cohort: K, groups: [[P[0], P[1]]] })).json()).toEqual({ error: why });
    }
    const rows = (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'buddies%' ORDER BY id").all()).results;
    expect(rows.slice(0, 3)).toEqual([
      { action: "buddies.pair", record_id: K, outcome: "ok", detail: "1 group" }, { action: "buddies.split", record_id: K, outcome: "ok", detail: null },
      { action: "buddies.pair", record_id: K, outcome: "denied", detail: "1 group: changed" },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/a0XWK|Person|0123456789ab/);
  });

  it("never lets one person into two groups, whichever length their Id is", () => {
    expect(cleanGroups([[P[0], P[1]], [P[0].slice(0, 15), P[2]]], false)).toBeNull();
    expect(cleanGroups([[P[0], P[1], P[2]]], false)).toEqual([[P[0], P[1], P[2]]]);
    expect(cleanGroups([["a0XSAMPLE0000001", "a0XSAMPLE0000002"]], false)).toBeNull();
    // Sample ids that differ only in the 16th character are still two people.
    expect(cleanGroups([["a0XSAMPLE0004701", "a0XSAMPLE0004702"]], true)).toEqual([["a0XSAMPLE0004701", "a0XSAMPLE0004702"]]);
    expect(cleanGroups([["a0XSAMPLE0004701", "a0XSAMPLE0004701"]], true)).toBeNull();
  });

  it("isn't offered to AI agents, and no role opens a shared number", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/budd|mission/i);
    expect(classStaff).toContain("<apexClass>WCF_AppBuddies</apexClass>");
    expect(memberService).toContain("<apexClass>WCF_MemberBuddies</apexClass>");
    const sets = Object.values(import.meta.glob("../salesforce/permissionsets/*.xml", { query: "?raw", import: "default", eager: true })) as string[];
    expect(sets.filter((x) => /Buddy_Phone|WCF_Buddy_Call__c/.test(x))).toEqual([]);
  });
});

describe("how a pair is doing", () => {
  const g = (since: string, ...talked: string[]) => ({ id: G, since, talked });
  it("counts finished weeks since the class and the pair began, and this week apart", () => {
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
    expect(talkedLately(g("2026-11-01", "2026-12-21", "2026-12-14", "2026-12-07"), "2026-12-21", "2026-11-03")).toEqual({ thisWeek: true, of: 4, count: 2, behind: true });
    expect(talkedLately(g("2026-11-01", "2026-12-14", "2026-12-07", "2026-11-30"), "2026-12-21", "2026-11-03")).toEqual({ thisWeek: false, of: 4, count: 3, behind: false });
    // Paired last week, or a class that hasn't started: nobody is behind.
    expect(talkedLately(g("2026-12-15"), "2026-12-21", "2026-11-03")).toEqual({ thisWeek: false, of: 1, count: 0, behind: false });
    expect(talkedLately(g("2026-11-01"), "2026-12-21", "2027-01-12")).toEqual({ thisWeek: false, of: 0, count: 0, behind: false });
    expect(talkedLately(g("2026-11-01"), "2026-12-21", null).of).toBe(0);
  });
});

describe("suggested pairs", () => {
  const p = (id: string, team: string | null = null, over: Partial<BuddyPerson> = {}): BuddyPerson => ({ id, name: id, team, own: false, group: null, ...over });
  const ids = (people: BuddyPerson[]) => suggestGroups(people).map((g) => g.map((x) => x.id).join(""));
  it("keeps a team together, leaves nobody out, and never touches a pair or the person signed in", () => {
    expect(ids([p("a", "Alpha"), p("b", "Bravo"), p("c", "Alpha"), p("d", "Bravo")])).toEqual(["ac", "bd"]);
    expect(ids([p("a", "Alpha"), p("b", "Bravo"), p("c", "Alpha"), p("d", "Bravo"), p("e", "Bravo")])).toEqual(["ac", "bde"]);
    expect(ids([p("a"), p("b"), p("c")])).toEqual(["abc"]);
    expect(ids([p("a", "Alpha"), p("b", "Bravo"), p("c", "Charlie")])).toEqual(["abc"]);
    expect(ids([p("a"), p("b", null, { own: true }), p("c", null, { group: G }), p("d")])).toEqual(["ad"]);
    expect(ids([p("a")])).toEqual([]);
    for (let n = 2; n < 40; n++) {
      const all = Array.from({ length: n }, (_, i) => p(`p${i}`, ["Alpha", "Bravo", "Charlie", null][(i * 7) % 4])), out = suggestGroups(all);
      expect(new Set(out.flat().map((x) => x.id)).size).toBe(n);
      expect(out.every((g) => g.length === 2 || g.length === 3)).toBe(true);
      expect(out.filter((g) => g.length === 3).length).toBe(n % 2);
    }
  });
});

describe("the Mission Brief", () => {
  const people = "abcdefgh".split("").map((id) => ({ id }));
  it("starts with the people who didn't offer, and leaves out whoever isn't there", () => {
    for (let i = 0; i < 30; i++) {
      const order = briefOrder(people, new Set(["b", "e", "h"]), new Set(["h", "c"])).map((x) => x.id);
      expect([...order.slice(0, 4)].sort()).toEqual(["a", "d", "f", "g"]);
      expect([...order.slice(4)].sort()).toEqual(["b", "e"]);
    }
    expect(briefOrder(people, new Set(), new Set("abcdefgh".split("")))).toEqual([]);
    expect(people.map((x) => x.id).join("")).toBe("abcdefgh");
  });
  it("writes the time as a clock does", () => {
    expect([180, 125, 30, 9, 0].map(clock)).toEqual(["3:00", "2:05", "0:30", "0:09", "0:00"]);
  });
});

describe("a phone number someone shows their buddy", () => {
  it("is ten US digits however it is typed", () => {
    for (const s of ["3525550100", "352-555-0100", "(352) 555-0100", "+1 352.555.0100", " 1 352 555 0100 "]) expect(phoneDigits(s), s).toBe("3525550100");
    for (const s of ["", "555-0100", "052-555-0100", "352-155-0100", "352-555-0100 x2", "call me", "+44 20 7946 0958"]) expect(phoneDigits(s), s).toBeNull();
    expect(phoneShown("3525550100")).toBe("(352) 555-0100");
  });
});
