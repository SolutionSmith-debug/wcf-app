// The leaderboard: its rules, that Salesforce's copy of them agrees, and the staff side, where a person looks at
// the proof before anything is posted. The member's own-record tests are in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MEMBER_APEX from "../salesforce/classes/WCF_MemberLeaderboard.cls?raw";
import APEX from "../salesforce/classes/WCF_Leaderboard.cls?raw";
import STAFF_APEX from "../salesforce/classes/WCF_AppLeaderboard.cls?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { LEADER_BASE, leaderFake, lf, resetLeaders } from "./leader-fake";
import { json, outside, type Seen } from "./member-helpers";
import { itemProblems } from "../src/lib/fitness";
import { BACK_REASONS, LEADER_BACK_DAYS, LEADER_EVENTS, LEADER_LISTS, backReason, clock, eventNamed, eventOf, markOk, markText, placed, staffBoardHref, staffBoardOf, type MemberLeaders, type MyResult, type StaffLeaders } from "../src/lib/leaderboard";
import { TOOLS } from "../worker/agent-tools";
import { sweepProofs } from "../worker/proof-store";
import { SERVICE_WORKOUTS } from "../worker/service-workouts";
import { now } from "../worker/session";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com", BASE = "/services/apexrest/wcfleaders/v1";
const R1 = "a5RWK0000000R1AAAA", PERSON = "003WK0000000ANNAAA", KEY = "proof/0123abcd-0123-4abc-8def-0123456789ab";

describe("the rules", () => {
  it("ranks a time by the lowest and everything else by the highest, and the same result shares a place", () => {
    const rows = [{ mark: 400, date: "2026-12-03" }, { mark: 380, date: "2026-12-02" }, { mark: 400, date: "2026-12-01" }, { mark: 420, date: "2026-12-01" }];
    expect(placed(eventOf("run1")!, rows).map((r) => [r.place, r.mark, r.date.slice(8)])).toEqual([[1, 380, "02"], [2, 400, "01"], [2, 400, "03"], [4, 420, "01"]]);
    expect(placed(eventOf("squat")!, rows).map((r) => [r.place, r.mark])).toEqual([[1, 420], [2, 400], [2, 400], [4, 380]]);
  });

  it("writes results the way people say them", () => {
    expect([clock(59), clock(425), clock(3600), clock(3729)]).toEqual(["0:59", "7:05", "1:00:00", "1:02:09"]);
    expect([markText(eventOf("squat")!, 1005), markText(eventOf("aft")!, 1), markText(eventOf("run1")!, 431)]).toEqual(["1,005 lb", "1 point", "7:11"]);
    expect([80, 81, 0, 1.5, "80"].map((x) => markOk(eventOf("hpa")!, x))).toEqual([true, false, false, false, false]);
  });

  it("Salesforce has the same events, limits, lists, days and reasons", () => {
    const apex = [...APEX.matchAll(/'(\w+)' => new List<Object>\{ '(\w+)', (\d+), (\d+) \}/g)].map((m) => [m[1], m[2], Number(m[3]), Number(m[4])]);
    expect(apex).toEqual(LEADER_EVENTS.map((e) => [e.key, e.measure, e.least, e.most]));
    expect(LEADER_EVENTS.filter((e) => e.proof === "video").map((e) => e.measure)).toEqual(Array(7).fill("pounds"));
    const words = (text: string, name: string) => [...text.match(new RegExp(`${name} = new Set<String>\\{([^}]*)\\}`))![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(words(APEX, "LISTS")).toEqual([...LEADER_LISTS]);
    expect(Number(APEX.match(/BACK_DAYS = (\d+)/)![1])).toBe(LEADER_BACK_DAYS);
    expect([...words(STAFF_APEX, "REASONS"), "off"].sort()).toEqual(Object.keys(BACK_REASONS).sort());
    expect(MEMBER_APEX).toContain("allowed(cid);");
  });

  it("names a source and a day for every service test and for Murph", () => {
    for (const e of LEADER_EVENTS.filter((x) => x.group === "Murph" || x.group === "Military fitness tests")) expect(e.source, e.key).toMatchObject({ url: expect.stringMatching(/^https:\/\//), checked: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it("has a workout card for each test that can be saved as it is, with its source and that it isn't official", () => {
    expect(SERVICE_WORKOUTS).toHaveLength(8);
    for (const w of SERVICE_WORKOUTS) {
      expect(itemProblems(w), w.title).toEqual([]);
      expect(w.steps.at(-1), w.title).toMatch(/^Source: .+ Checked /);
      if (w.title !== "Murph") expect(w.about, w.title).toContain("not an official score");
    }
  });

  it("knows which WCF workouts and exercise pages have a leaderboard, by their whole name", () => {
    expect(SERVICE_WORKOUTS.map((w) => eventNamed(w.title)?.key)).toEqual(["murph", "usmcpft", "usmccft", "aft", "prt", "pfra", "hpa", "uscgpft"]);
    expect(["Back squat", "Bench press", "Deadlift"].map((x) => eventNamed(x)?.key)).toEqual(["squat", "bench", "deadlift"]);
    for (const other of ["Squat", "Goblet squat", "Front squat", "Romanian deadlift", "Dumbbell bench press", "Easy run", ""]) expect(eventNamed(other), other).toBeUndefined();
  });

  it("opens the staff leaderboard at the exercise and list in the address, or at the first", () => {
    const at = (event: string | null, list: string | null) => { const b = staffBoardOf(event, list); return [b.e.key, b.list]; };
    expect(staffBoardHref("run1", "Men")).toBe("/fitness?tab=leaderboard&event=run1&list=men");
    for (const e of LEADER_EVENTS) for (const l of LEADER_LISTS) { const q = new URL(staffBoardHref(e.key, l), LOCAL).searchParams; expect(at(q.get("event"), q.get("list"))).toEqual([e.key, l]); }
    expect([at(null, null), at("curl", "everyone"), at("bench", null)]).toEqual([["squat", "Women"], ["squat", "Women"], ["bench", "Women"]]);
  });

  it("no agent has a tool for it", () => expect(JSON.stringify(TOOLS)).not.toMatch(/leader ?board/i));

  it("says why the last one came back, also while an earlier one is up", () => {
    const one = (state: MyResult["state"], reason: MyResult["reason"] = null): MyResult => ({ ref: "r", event: "run3", list: "Men", mark: 1769, date: "2026-12-31", state, shows: false, reason });
    expect(backReason([one("back", "number"), one("posted")])).toBe("number");
    expect(backReason([one("back", "unclear"), one("back", "rules")])).toBe("unclear");
    for (const own of [[], [one("posted"), one("back", "number")], [one("waiting"), one("back", "number")]]) expect(backReason(own)).toBeNull();
    // Salesforce gives them newest first, which is what this goes by.
    expect(MEMBER_APEX).toMatch(/ORDER BY Sent_At__c DESC/);
  });
});

describe("staff check the proof before anything is posted", () => {
  let e: ReturnType<typeof makeEnv>, cookie = "", seen: Seen[], answer: (path: string) => Response;
  const get = (p: string, headers: Record<string, string> = {}) => call(e, `${APP}/api/leaderboard${p}`, { cookie, headers });
  const post = (p: string, body: unknown, o: { cookie?: string; write?: boolean } = {}) => call(e, `${APP}/api/leaderboard${p}`, { cookie: o.cookie ?? cookie, write: o.write ?? true, method: "POST", body: JSON.stringify(body) });
  const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'fitness.%' ORDER BY id").all()).results.map((x) => Object.values(x));
  const row = { id: R1, first: "Ann", initial: "E", member: PERSON, event: "squat", list: "Women", mark: 205, date: "2026-12-20", type: "video/mp4", sentOn: "2026-12-21T15:00:00Z", lastName: "Leak", proofKey: KEY };

  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log", "media_objects", "media_reserved", "media_ops"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    await e.MEDIA!.put(KEY, new TextEncoder().encode("0123456789"));
    answer = (p) => (p === "list" ? json({ waiting: [row, { ...row, event: "curl" }], posted: [{ ...row, member: null, type: null }], own: 1 }) : p === "proof" ? json({ key: KEY, type: "video/mp4" }) : json({ done: true, key: KEY }));
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(`${BASE}/`) ? answer(u.pathname.slice(BASE.length + 1)) : undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${new URL(start.headers.get("location")!).searchParams.get("state")!}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("lists what waits and what is posted, re-shaped, without where the proof is", async () => {
    const text = await (await get("")).text(), r = JSON.parse(text) as StaffLeaders;
    expect(r.waiting).toEqual([{ id: R1, name: "Ann E.", personId: PERSON, event: "squat", list: "Women", mark: 205, date: "2026-12-20", proof: "video", shows: false, sentOn: "2026-12-21T15:00:00Z" }]);
    expect(r.posted[0]).toMatchObject({ personId: null, proof: null });
    expect(r.own).toBe(1);
    expect(text).not.toMatch(/Leak|proof\//);
  });

  it("opens the proof for one waiting result, in pieces too, and one look is one line", async () => {
    const r = await get(`/${R1}/proof`);
    expect([r.status, r.headers.get("Content-Type"), await r.text()]).toEqual([200, "video/mp4", "0123456789"]);
    expect(r.headers.get("Cache-Control")).toMatch(/no-store|private/);
    const some = await get(`/${R1}/proof`, { Range: "bytes=4-6" });
    expect([some.status, await some.text()]).toEqual([206, "456"]);
    expect(await logged()).toEqual([["fitness.leaderboard", R1, "ok", "proof opened"]]);
    answer = () => json({ key: "sponsor/0123abcd-0123-4abc-8def-0123456789ab", type: "video/mp4" });
    expect((await get(`/${R1}/proof`)).status).toBe(502);
  });

  it("a decision deletes the proof, and the log never says the event, the number or the reason", async () => {
    for (const [act, body] of [["approve", {}], ["back", { reason: "unclear" }], ["down", {}]] as const) {
      await e.MEDIA!.put(KEY, "x");
      expect((await post(`/${R1}/${act}`, body)).status, act).toBe(200);
      expect(await e.MEDIA!.head(KEY), act).toBeNull();
    }
    expect(seen.map((s) => JSON.parse(s.body!))).toEqual([{ id: R1, reason: null }, { id: R1, reason: "unclear" }, { id: R1, reason: null }]);
    expect(await logged()).toEqual([["fitness.leaderboard", R1, "ok", "result approved"], ["fitness.leaderboard", R1, "ok", "result sent back"], ["fitness.leaderboard", R1, "ok", "result taken off"]]);
  });

  it("keeps the video its member shows, and deletes the one it takes the place of", async () => {
    const old = KEY.replace("ab", "cd");
    await e.MEDIA!.put(old, "x");
    answer = () => json({ done: true, key: null, old: [old, "sponsor/x", null] });
    expect((await post(`/${R1}/approve`, {})).status).toBe(200);
    expect([await e.MEDIA!.head(KEY), await e.MEDIA!.head(old)].map(Boolean)).toEqual([true, false]);
  });

  it("keeps the proof when Salesforce says no, for someone who isn't an admin or a result that changed", async () => {
    for (const [status, error] of [[403, "forbidden"], [404, "not_found"], [409, "changed"]] as const) {
      answer = () => json({ error }, status);
      const r = await post(`/${R1}/approve`, {});
      expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([status, error]);
    }
    expect(await e.MEDIA!.head(KEY)).not.toBeNull();
    expect((await logged()).map((x) => x[2])).toEqual(["denied", "denied", "denied"]);
  });

  it("refuses anything odd before Salesforce is asked", async () => {
    expect((await get("", {})).status).toBe(200);
    seen.length = 0;
    for (const [p, b] of [[`/${R1}/approve`, { reason: "unclear" }], [`/${R1}/back`, {}], [`/${R1}/back`, { reason: "ugly" }], [`/${R1}/back`, { reason: "off" }], ["/nope/approve", {}]] as const) expect((await post(p, b)).status, p).toBe(400);
    expect((await get("?all=1")).status).toBe(400);
    expect((await get("/nope/proof")).status).toBe(400);
    expect((await post(`/${R1}/burn`, {})).status).toBe(404);
    expect((await post(`/${R1}/approve`, {}, { write: false })).status).toBe(403);
    expect((await post(`/${R1}/approve`, {}, { cookie: "" })).status).toBe(401);
    expect(seen).toEqual([]);
  });
});

describe("the daily clean-up of proof", () => {
  const e = makeEnv({ MEMBER_FITNESS: "1", DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" });
  const other = KEY.replace("ab", "cd"), fresh = KEY.replace("ab", "ef");
  let up = true;
  beforeEach(async () => {
    resetLeaders();
    up = true;
    await env.DB.prepare("DELETE FROM media_objects").run();
    for (const [k, age] of [[KEY, 3], [other, 3], [fresh, 0]] as const) {
      await e.MEDIA!.put(k, "x");
      await env.DB.prepare("INSERT INTO media_objects (key, bytes, at) VALUES (?, 1, ?)").bind(k, now() - age * 86_400).run();
    }
    lf.rows = [{ id: R1, member: PERSON, event: "run1", list: "Women", mark: 400, date: "2026-12-20", state: "Waiting", reason: null, key: KEY }];
    outside((u, init) => (u.pathname.endsWith("/token") ? json({ access_token: "tok", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` }) : u.pathname.startsWith(LEADER_BASE) ? (up ? leaderFake(u, init) : json({ error: "x" }, 500)) : undefined));
  });
  afterEach(() => vi.restoreAllMocks());
  const left = async () => (await e.MEDIA!.list({ prefix: "proof/" })).objects.map((o) => o.key).sort();

  it("deletes only a file no waiting result names, and never one from the last day", async () => {
    await sweepProofs(e);
    expect(await left()).toEqual([KEY, fresh].sort());
  });
  it("deletes nothing when Salesforce can't say what waits", async () => {
    up = false;
    await expect(sweepProofs(e)).rejects.toThrow();
    expect(await left()).toHaveLength(3);
  });
});

describe("sample data on localhost", () => {
  it("a result staff approve shows to the member's side, and it leaves the waiting list", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const jar = (r: Response) => (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const member = jar(await call(e, `${LOCAL}/api/member/sample/graduate`)), staff = jar(await call(e, `${LOCAL}/auth/login`));
    const list = async () => (await call(e, `${LOCAL}/api/leaderboard`, { cookie: staff })).json<StaffLeaders>();
    const run = (await list()).waiting.find((r) => r.event === "run1")!;
    const top = async () => (await (await call(e, `${LOCAL}/api/member/leaderboard`, { cookie: member })).json<MemberLeaders>()).boards.find((b) => b.event === "run1" && b.list === "Women")!.rows[0].mark;
    expect(await top()).not.toBe(run.mark);
    expect((await call(e, `${LOCAL}/api/leaderboard/${run.id}/proof`, { cookie: staff })).status).toBe(200);
    expect((await call(e, `${LOCAL}/api/leaderboard/${run.id}/approve`, { cookie: staff, write: true, method: "POST", body: "{}" })).status).toBe(200);
    expect(await top()).toBe(run.mark);
    expect((await list()).waiting.map((r) => r.id)).not.toContain(run.id);
    // Someone in a class and a volunteer see the same one, the result just approved included.
    for (const who of ["sample", "sample/supporter"]) {
      const theirs = await (await call(e, `${LOCAL}/api/member/leaderboard`, { cookie: jar(await call(e, `${LOCAL}/api/member/${who}`)) })).json<MemberLeaders>();
      expect(theirs.open, who).toBe(true);
      expect(theirs.boards.find((b) => b.event === "run1" && b.list === "Women")!.rows[0], who).toMatchObject({ name: "Dana W.", mark: run.mark });
    }
  });
});
