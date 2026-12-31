// Participant progress: group averages only, never a small group, and only for staff Salesforce lets in.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanProgress } from "../worker/progress";
import { sampleProgress } from "../worker/progress-mock";
import { AREAS, MIN_GROUP, POINTS, area, gain, gainText, lookup, shown, toward, type Cell, type Shown } from "../src/lib/progress";
import { domainFor, levelFor } from "../src/components/charts/scale";
import apexSource from "../salesforce/classes/WCF_AppProgress.cls?raw";

const APP = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const COHORT = "a0YWK000000TEST1AA";
const E = (over: Record<string, string> = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...over });

const group = (over: Record<string, unknown> = {}) => ({ id: COHORT, kind: "cohort", name: "Cohort 1", starts: "2026-03-02", finished: true, started: 12, later: 9, ...over });
const cell = (over: Record<string, unknown> = {}) => ({ group: COHORT, area: "pcl5", point: "d30", few: false, n: 9, start: 46, now: 31, better: 8, ...over });
const answer = (over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-23T15:00:00.000Z", minGroup: 5, testPeople: false,
  groups: [group({ id: "all", kind: "all", name: "Everyone", starts: null }), group()], cells: [cell()], turnout: [{ group: COHORT, point: "d30", sent: 12, done: 9 }], ...over,
});
const one = (over: Record<string, unknown>): Cell | undefined => cleanProgress(answer({ cells: [cell(over)] })).cells[0];

describe("participant progress: re-shaping Salesforce's answer", () => {
  it("keeps only the known fields", () => {
    const d = cleanProgress(answer({
      cells: [cell({ people: [{ name: "Pat Sample", id: "003WK000000TEST1AA", pcl5: 71 }], lowest: 3 })], groups: [group({ members: ["Pat Sample"] })], names: ["Pat Sample"],
    }));
    expect(d.cells).toEqual([{ group: COHORT, area: "pcl5", point: "d30", few: false, n: 9, start: 46, now: 31, better: 8 }]);
    expect(d.groups).toEqual([group()]);
    for (const never of ["Pat Sample", "003WK", "71", "lowest"]) expect(JSON.stringify(d)).not.toContain(never);
  });

  it("drops any figure for fewer than 5 people, whatever Salesforce says", () => {
    for (const n of [0, 1, 4, 4.5, -5, "9", null]) expect(one({ n, better: 0 })).toEqual({ group: COHORT, area: "pcl5", point: "d30", few: true });
    expect(one({ n: 5, better: 5 })).toMatchObject({ few: false, n: 5 });
    expect(one({ few: true })).toEqual({ group: COHORT, area: "pcl5", point: "d30", few: true });
    const g = cleanProgress(answer({ groups: [group({ started: 4, later: 1 })] })).groups[0];
    expect(g).toMatchObject({ started: null, later: null });
    expect(cleanProgress(answer({ groups: [group({ started: 0, later: 0 })] })).groups[0]).toMatchObject({ started: 0, later: 0 });
  });

  it("drops figures that can't be right, unknown areas, points and groups", () => {
    for (const bad of [{ start: 81 }, { now: -1 }, { start: "46" }, { better: 10 }, { better: null }]) expect(one(bad)).toMatchObject({ few: true });
    for (const bad of [{ area: "answers" }, { point: "d45" }, { group: "a0YWK000000OTHER1AA" }, { group: null }]) expect(one(bad)).toBeUndefined();
    expect(cleanProgress(answer({ groups: [group({ id: "<b>" }), group({ id: "dog", kind: "all" }), group({ kind: "person" })] })).groups).toEqual([]);
    expect(one({ area: "cope", start: 0.1234, now: 0.56 })).toMatchObject({ start: 0.1, now: 0.6 });
    expect(cleanProgress(answer({ turnout: [{ group: COHORT, point: "latest", sent: 3, done: 1 }, { group: COHORT, point: "d30", sent: 3, done: 4 }] })).turnout).toEqual([]);
  });

  it("never gives one side of with and without a dog alone", () => {
    const groups = [group({ id: "dog", kind: "dog" }), group({ id: "nodog", kind: "nodog" })];
    const both = cleanProgress(answer({ groups, cells: [cell({ group: "dog" }), cell({ group: "nodog" })] }));
    expect(both.cells.every((c) => !c.few)).toBe(true);
    for (const cells of [[cell({ group: "dog" })], [cell({ group: "dog" }), cell({ group: "nodog", n: 4, better: 1 })]])
      expect(cleanProgress(answer({ groups, cells })).cells.every((c) => c.few)).toBe(true);
  });

  it("refuses an answer that isn't one", () => {
    for (const x of [null, "x", {}, { groups: [] }, { cells: [] }]) expect(() => cleanProgress(x)).toThrow();
  });
});

describe("participant progress: reading the numbers", () => {
  const c = (start: number, now: number): Shown => ({ group: "all", area: "pcl5", point: "latest", few: false, n: 9, start, now, better: 5 });
  it("counts better as up, whichever way the questionnaire counts", () => {
    expect(gain(area("pcl5"), c(46, 31))).toBe(15);
    expect(gain(area("who5"), c(36, 31))).toBe(-5);
    expect(gain(area("cope"), c(-0.2, 0.4))).toBe(0.6);
    expect(gainText(area("pcl5"), 1)).toBe("1 point better");
    expect(gainText(area("mspss"), -0.2)).toBe("0.2 points worse");
    expect(gainText(area("pcl5"), 0)).toBe("no change");
    expect(toward(area("pcl5"), 0)).toBe(1);
    expect(toward(area("ders"), 90)).toBe(0);
    expect(toward(area("cope"), 0)).toBe(0.5);
  });

  it("uses the same areas, directions, decimals and check-ins as Salesforce", () => {
    const sf = [...apexSource.matchAll(/new Area\('(\w+)', '\w+', (true|false), (\d)\)/g)].map((m) => [m[1], m[2] === "true", Number(m[3])]);
    expect(sf).toEqual(AREAS.map((a) => [a.key, a.higherIsBetter, a.digits]));
    const names = (k: string) => [...(new RegExp(`${k} = new List<String>\\{([^}]*)\\}`).exec(apexSource)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(names("WAVES")).toEqual(POINTS.flatMap((p) => p.wave ?? []));
    expect(names("WAVE_KEYS")).toEqual(POINTS.filter((p) => p.wave).map((p) => p.key));
    expect(apexSource).toContain(`MIN_GROUP = ${MIN_GROUP};`);
  });

  it("has sample data that follows the rules", () => {
    const d = cleanProgress(sampleProgress()), at = lookup(d);
    expect(d.cells.filter((x) => !x.few).length).toBeGreaterThan(100);
    // People left out of the cohorts at a point add up to nobody, or to at least 5: nobody can be worked out.
    for (const a of AREAS) for (const p of POINTS) {
      const all = at("all", a.key, p.key);
      if (!shown(all)) continue;
      const left = d.groups.filter((g) => g.kind === "cohort").reduce((n, g) => { const x = at(g.id, a.key, p.key); return shown(x) ? n - x.n : n; }, all.n);
      expect(left === 0 || left >= MIN_GROUP).toBe(true);
    }
  });
});

describe("shared chart parts", () => {
  it("puts round steps inside the axis", () => {
    expect(domainFor([26, 54], { limits: [0, 80], least: 1 }).ticks).toEqual([30, 40, 50]);
    expect(domainFor([0, 18_400], { zero: true })).toEqual({ min: 0, max: 20_000, ticks: [0, 5000, 10_000, 15_000, 20_000] });
    expect(domainFor([], {}).ticks).toEqual([]);
    expect(domainFor([0, 2], { zero: true, least: 1 }).ticks).toEqual([0, 1, 2]);
    const flat = domainFor([5, 5], { limits: [0, 21], least: 1 });
    expect(flat.max).toBeGreaterThan(flat.min);
  });
  it("shades by cut-offs", () => {
    expect([-1, 0, 0.01, 0.04, 0.08, 0.13, 0.5].map((v) => levelFor(v, [0.04, 0.08, 0.13, 0.19]))).toEqual([0, 0, 1, 2, 3, 4, 5]);
  });
});

describe("participant progress: route", () => {
  let reply: () => Response = () => json(answer());
  let cookie = "";
  const world = async () => {
    const seen = outside((u) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.origin === SF && u.pathname === "/services/apexrest/wcfapp/v1/progress/averages") return reply();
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
  const lastLog = () => env.DB.prepare("SELECT action, outcome, record_id, detail FROM audit_log ORDER BY id DESC LIMIT 1").first();

  it("needs a sign-in and takes no input", async () => {
    const seen = await world();
    expect((await call(E(), `${APP}/api/progress`)).status).toBe(401);
    expect((await call(E(), `${APP}/api/progress?cohort=${COHORT}`, { cookie })).status).toBe(400);
    expect((await call(E(), `${APP}/api/progress/${COHORT}`, { cookie })).status).toBe(404);
    expect((await call(E(), `${APP}/api/progress`, { method: "POST", write: true, cookie, body: "{}" })).status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("gives the averages and logs the look, without a figure", async () => {
    await world();
    const r = await call(E(), `${APP}/api/progress`, { cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(((await r.json()) as { cells: Cell[] }).cells).toHaveLength(1);
    expect(await lastLog()).toEqual({ action: "progress.view", outcome: "ok", record_id: null, detail: null });
  });

  it("adds made-up figures in a sandbox only", async () => {
    await world();
    const get = async () => (await (await call(E(), `${APP}/api/progress`, { cookie })).json()) as { testPeople: boolean; sample?: { cells: Cell[] } };
    expect(await get()).not.toHaveProperty("sample");
    reply = () => json(answer({ testPeople: true }));
    expect((await get()).sample!.cells.length).toBeGreaterThan(100);
  });

  it("turns away staff Salesforce doesn't let in", async () => {
    await world();
    reply = () => json({ error: "not_allowed" }, 403);
    const r = await call(E(), `${APP}/api/progress`, { cookie });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "progress_only" });
    expect(await lastLog()).toMatchObject({ action: "progress.view", outcome: "denied" });
  });

  it("says so when Salesforce answers something else", async () => {
    await world();
    reply = () => json({ hello: "there" });
    expect((await call(E(), `${APP}/api/progress`, { cookie })).status).toBe(502);
    reply = () => json({ error: "server_error" }, 500);
    expect((await call(E(), `${APP}/api/progress`, { cookie })).status).toBe(502);
    expect(await lastLog()).toMatchObject({ outcome: "error" });
  });
});
