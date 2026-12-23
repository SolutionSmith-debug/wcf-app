// Where people drop off: counts that add up, nothing for a small group, and nothing about any one person.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanPathData } from "../worker/path";
import { samplePath } from "../worker/path-mock";
import { DOG_STEPS, KINDS, MIN_GROUP, PATH_LEGS, PATH_STEPS, SPEEDS, WINDOWS, biggestStop, daysText, hoursText, quarterName, type PathData, type Step } from "../src/lib/path";
import { POINTS } from "../src/lib/progress";
import type { TrackKey } from "../src/lib/tracks";
import apexSource from "../salesforce/classes/WCF_AppPath.cls?raw";
import appUser from "../salesforce/permissionsets/WCF_App_User.permissionset-meta.xml?raw";
import agentTools from "../worker/agent-tools.ts?raw";

const APP = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const E = (over: Record<string, string> = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...over });

type Row = Record<string, unknown>;
const step = (key: string, reached: number, waiting: number, stopped: number, over: Row = {}): Row => ({ key, reached, waiting, stopped, waitDays: null, overMonth: null, ...over });
const steps = (): Row[] => [step("interest", 40, 1, 3), step("invited", 36, 6, 10, { waitDays: 12, overMonth: 0 }), step("intake", 20, 4, 2), step("class", 14, 8, 1), step("finished", 5, 0, 0)];
const span = (over: Row = {}): Row => ({ window: "all", total: 40, steps: steps(), legs: [{ key: "intake", n: 18, low: 4, median: 8, high: 15 }], ...over });
const answer = (over: Row = {}): Row => ({
  asOf: "2026-12-23T15:00:00Z", minGroup: 5, testPeople: false,
  path: { available: true, windows: [span()], quarters: [{ starts: "2026-10-01", n: 12, reached: [12, 11, 6, 4, 0] }], noForm: 6 },
  followUps: { available: true, windows: [{ window: "all", kinds: [{ kind: "New Interest", n: 10, buckets: [5, 2, 1, 0, 2], halfHours: 20 }] }] },
  checkIns: { available: true, windows: [{ window: "all", points: [{ point: "d30", asked: 12, done: 9, lapsed: 2, days: 3 }] }] },
  seats: { available: true, openSeats: 3, waiting: 7, classes: [{ name: "Cohort 1", starts: "2027-01-12", state: "planned", capacity: 12, filled: 9, finished: 0, left: 0 }] },
  dogs: { available: true, windows: [], unknownStage: 0 }, ...over,
});
const withSpan = (over: Row) => cleanPathData(answer({ path: { available: true, windows: [span(over)], quarters: [], noForm: 0 } })).path!.windows[0];

describe("where people drop off: re-shaping Salesforce's answer", () => {
  it("keeps only the known fields", () => {
    const d = cleanPathData(answer({
      path: { available: true, people: ["Pat Sample"], quarters: [], noForm: 0, windows: [span({ names: ["Pat Sample"], steps: steps().map((s) => ({ ...s, ids: ["003WK000000TEST1AA"] })) })] },
      followUps: { available: true, windows: [{ window: "all", kinds: [{ kind: "New Interest", n: 10, buckets: [5, 2, 1, 0, 2], halfHours: 20, fastest: "Sam Staff" }, { kind: "High-Risk Result", n: 9, buckets: [9, 0, 0, 0, 0], halfHours: 1 }] }] },
    }));
    const text = JSON.stringify(d);
    for (const never of ["Pat Sample", "003WK", "Sam Staff", "High-Risk", "fastest"]) expect(text).not.toContain(never);
    expect(d.path!.windows.map((w) => w.window)).toEqual(WINDOWS.map((w) => w.key));
    expect(d.path!.windows[0].steps[1]).toEqual({ key: "invited", reached: 36, waiting: 6, stopped: 10, waitDays: 12, overMonth: 0 });
    expect(d.path!.windows[0].legs.find((l) => l.key === "intake")).toEqual({ key: "intake", n: 18, low: 4, median: 8, high: 15 });
    expect(d.followUps!.windows[0].kinds).toEqual([{ kind: "New Interest", n: 10, buckets: [5, 2, 1, 0, 2], halfHours: 20 }]);
  });

  it("drops anything worked out for fewer than 5, whatever Salesforce says", () => {
    expect(withSpan({ total: 4 })).toEqual({ window: "all", total: null, steps: [], legs: [] });
    expect(withSpan({ total: 0 })).toEqual({ window: "all", total: 0, steps: [], legs: [] });
    expect(withSpan({ legs: [{ key: "intake", n: 4, low: 1, median: 2, high: 3 }] }).legs.find((l) => l.key === "intake")).toEqual({ key: "intake", n: null, low: null, median: null, high: null });
    expect(withSpan({ steps: steps().map((s) => ({ ...s, waitDays: 9, overMonth: 1 })) }).steps.map((s) => s.waitDays)).toEqual([null, 9, null, 9, null]);
    const d = cleanPathData(answer({
      path: { available: true, windows: [], noForm: 3, quarters: [{ starts: "2026-10-01", n: 4, reached: [4, 3, 2, 1, 0] }] },
      followUps: { available: true, windows: [{ window: "all", kinds: [{ kind: "Call Request", n: 3, buckets: [3, 0, 0, 0, 0], halfHours: 2 }] }] },
      checkIns: { available: true, windows: [{ window: "all", points: [{ point: "d30", asked: 2, done: 1, lapsed: 0, days: 1 }, { point: "m3", asked: 9, done: 4, lapsed: 0, days: 1 }] }] },
      seats: { available: true, openSeats: 10, waiting: 2, classes: [{ name: "Cohort 1", starts: null, state: "planned", capacity: 12, filled: 2, finished: 0, left: 1 }] },
    }));
    expect(d.path).toMatchObject({ noForm: null, quarters: [{ starts: "2026-10-01", n: null, reached: [] }] });
    expect(d.followUps!.windows[0].kinds).toEqual([{ kind: "Call Request", n: null, buckets: [], halfHours: null }]);
    expect(d.checkIns!.windows[0].points).toEqual([{ point: "d30", asked: null, done: 0, lapsed: 0, days: null }, { point: "m3", asked: 9, done: 4, lapsed: 0, days: null }]);
    // Open seats would give the two people away.
    expect(d.seats).toEqual({ openSeats: null, waiting: null, classes: [{ name: "Cohort 1", starts: null, state: "planned", capacity: 12, filled: null, finished: null, left: null }] });
  });

  it("refuses steps that don't add up", () => {
    const bad = (i: number, over: Row) => steps().map((s, k) => (k === i ? { ...s, ...over } : s));
    for (const s of [bad(1, { stopped: 11 }), bad(0, { reached: 41 }), bad(2, { waiting: -4 }), bad(3, { reached: "14" }), steps().slice(1), []]) expect(() => withSpan({ steps: s })).toThrow();
    for (const over of [{ path: null }, { seats: {} }, { dogs: [] }]) expect(() => cleanPathData(answer(over))).toThrow();
  });

  it("drops figures that can't be right", () => {
    const d = cleanPathData(answer({
      path: { available: true, windows: [], noForm: 0, quarters: [{ starts: "2026-10-01", n: 12, reached: [12, 13, 6, 4, 0] }, { starts: "soon", n: 9, reached: [9, 9, 9, 9, 9] }] },
      followUps: { available: true, windows: [{ window: "all", kinds: [{ kind: "New Interest", n: 10, buckets: [5, 2, 1, 0, 3], halfHours: 20 }] }] },
      checkIns: { available: true, windows: [{ window: "all", points: [{ point: "latest", asked: 9, done: 9 }, { point: "d30", asked: 9, done: 8, lapsed: 2 }] }] },
      seats: { available: true, openSeats: 3, waiting: 7, classes: [{ name: "x\u0000y", state: "running", capacity: 0, filled: 9, finished: 12, left: 0 }, { name: "z", state: "secret" }] },
    }));
    expect(d.path!.quarters).toEqual([{ starts: "2026-10-01", n: null, reached: [] }]);
    expect(d.followUps!.windows[0].kinds[0].n).toBeNull();
    expect(d.checkIns!.windows[0].points).toEqual([{ point: "d30", asked: null, done: 0, lapsed: 0, days: null }]);
    expect(d.seats!.classes).toEqual([{ name: "x y", starts: null, state: "running", capacity: null, filled: 9, finished: null, left: 0 }]);
  });

  it("leaves out the parts Salesforce didn't share", () => {
    const d = cleanPathData(answer({ path: { available: false }, seats: { available: false } }));
    expect(d.path).toBeNull();
    expect(d.seats).toBeNull();
    expect(d.followUps).not.toBeNull();
  });
});

describe("where people drop off: the sample figures and the words", () => {
  const every = (d: PathData) => [...d.path!.windows, ...d.dogs!.windows];

  it("show a track its own parts only, as Salesforce does", () => {
    const parts = (track: TrackKey) => {
      const d = cleanPathData(samplePath(track));
      return { open: (["path", "checkIns", "seats", "dogs"] as const).filter((k) => d[k]), asked: d.followUps!.windows[0].kinds.map((k) => k.kind) };
    };
    expect(parts("resiliency")).toEqual({ open: ["path", "checkIns", "seats"], asked: ["New Interest", "Call Request"] });
    expect(parts("k9")).toEqual({ open: ["dogs"], asked: ["Service Dog Application"] });
  });

  it("follow the same rules as Salesforce's", () => {
    const d = cleanPathData(samplePath());
    expect(every(d)).toHaveLength(8);
    for (const w of every(d)) if (w.total) expect(w.steps).toHaveLength(5);
    expect(d.path!.windows[0].total).toBeGreaterThan(50);
    expect(d.followUps!.windows[0].kinds.map((k) => k.kind)).toEqual(KINDS.map((k) => k.key));
    expect(d.seats!.classes.length).toBeGreaterThan(3);
    expect(biggestStop(d.path!.windows[0].steps)?.key).toBe("invited");
  });

  it("names one biggest stop, or none", () => {
    const s = (...stopped: number[]) => stopped.map((n, i): Step => ({ key: PATH_STEPS[i].key, reached: 9, waiting: 0, stopped: n, waitDays: null, overMonth: null }));
    expect(biggestStop(s(1, 4, 2))?.key).toBe("invited");
    expect(biggestStop(s(3, 3, 1))).toBeNull();
    expect(biggestStop(s(0, 0, 0))).toBeNull();
  });

  it("says days, hours and quarters plainly", () => {
    expect([0, 1, 18, 34, 42, 120].map(daysText)).toEqual(["the same day", "1 day", "18 days", "34 days", "about 6 weeks", "about 4 months"]);
    expect([0, 1, 30, 72].map(hoursText)).toEqual(["under an hour", "1 hour", "30 hours", "3 days"]);
    expect(quarterName("2026-07-01")).toBe("Jul to Sep 2026");
  });
});

describe("where people drop off: Salesforce and the app agree", () => {
  const listed = (name: string) => [...new RegExp(`${name} = new List<String>\\{([^}]*)\\}`).exec(apexSource)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it("on the steps, time spans, kinds, check-ins and the smallest group", () => {
    expect(listed("WINDOWS")).toEqual(WINDOWS.map((w) => w.key));
    expect(listed(" STEPS")).toEqual(PATH_STEPS.map((s) => s.key));
    expect(listed("DOG_STEPS")).toEqual(DOG_STEPS.map((s) => s.key));
    expect(["New Interest", ...listed("KINDS")]).toEqual(KINDS.map((k) => k.key));
    expect(listed("WAVES")).toEqual(POINTS.filter((p) => p.wave).map((p) => p.wave));
    expect(listed("WAVE_KEYS")).toEqual(POINTS.filter((p) => p.wave).map((p) => p.key));
    for (const l of PATH_LEGS) expect(apexSource).toContain(`new Leg('${l.key}'`);
    expect(apexSource).toContain(`MIN_GROUP = ${MIN_GROUP};`);
    expect(SPEEDS).toHaveLength(5);
  });

  it("on what is never read, and who may ask", () => {
    const code = apexSource.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const never of ["High-Risk", "Check-in Follow-up", "_Total__c", "WHO5", "Removal_Reason", "Reason__c FROM WCF_Program_Removal", "WCF_Seat_Offer__c", "SYSTEM_MODE", "without sharing", "@HttpPost"]) expect(code).not.toContain(never);
    expect((code.match(/\bFROM\b/g) ?? []).length).toBe((code.match(/WITH USER_MODE/g) ?? []).length + 1);   // the one other: is this a sandbox?
    expect(appUser).toContain("<apexClass>WCF_AppPath</apexClass>");
    expect(agentTools).not.toContain("/path/steps");
  });
});

describe("where people drop off: the route", () => {
  let reply: () => Response = () => json(answer());
  let cookie = "";
  const world = async () => {
    const seen = outside((u) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.origin === SF && u.pathname === "/services/apexrest/wcfapp/v1/path/steps") return reply();
      return undefined;
    });
    const login = await call(E(), `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${state}`));
    seen.length = 0;
    return seen;
  };
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    reply = () => json(answer());
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs a sign-in and takes no input", async () => {
    const seen = await world();
    expect((await call(E(), `${APP}/api/path`)).status).toBe(401);
    expect((await call(E(), `${APP}/api/path?since=y1`, { cookie })).status).toBe(400);
    expect((await call(E(), `${APP}/api/path/003WK000000TEST1AA`, { cookie })).status).toBe(404);
    expect((await call(E(), `${APP}/api/path`, { method: "POST", write: true, cookie, body: "{}" })).status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("asks Salesforce as the signed-in person", async () => {
    const seen = await world();
    const r = await call(E(), `${APP}/api/path`, { cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect((await r.json()) as PathData).toMatchObject({ minGroup: 5, testPeople: false, path: { noForm: 6 } });
    expect(seen.map((s) => [s.method, s.auth])).toEqual([["GET", "Bearer access-1"]]);
  });

  it("adds made-up figures in a sandbox only", async () => {
    await world();
    const get = async () => (await (await call(E(), `${APP}/api/path`, { cookie })).json()) as PathData;
    expect(await get()).not.toHaveProperty("sample");
    reply = () => json(answer({ testPeople: true }));
    expect((await get()).sample!.path!.windows[0].total).toBeGreaterThan(50);
  });

  it("says so when Salesforce answers something else", async () => {
    await world();
    reply = () => json({ hello: "there" });
    expect((await call(E(), `${APP}/api/path`, { cookie })).status).toBe(502);
    reply = () => json({ error: "server_error" }, 500);
    expect((await call(E(), `${APP}/api/path`, { cookie })).status).toBe(502);
  });
});
