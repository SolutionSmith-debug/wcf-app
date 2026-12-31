// The feeding tracker's routes: what a page may send, what of Salesforce's answer goes on, and what staff get of a handler's.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { dayFrom, feedingChange, planFrom, shapeBook, shapeStaffFeeding, suppliesFrom } from "../worker/feeding";
import { resetSampleFeeding } from "../worker/feeding-sample";
import { plusDays } from "../src/lib/dog-health";
import { BLANK_PLAN, type MemberFeeding, type StaffFeeding } from "../src/lib/feeding";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const DOG = "a0XWK0000000DOGAAA", OTHER = "a0XWK0000000DADAAA", PERSON = "003WK000000TESTAAA";
const NOW = "2026-12-30";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const PLAN = { startsOn: NOW, stage: "Adult working dog", weightLb: 60, factor: 1.6, foodKcalKg: 3600, meals: 2, supplementKcal: 0, rewardKcal: 0 };

describe("what a page may send", () => {
  it("a plan needs its start day and the dog's weight, and every field keeps its own rule", () => {
    expect(planFrom({ startsOn: NOW, weightLb: 60 }, NOW)).toEqual({ ...BLANK_PLAN, startsOn: NOW, weightLb: 60 });
    expect(planFrom({ ...PLAN, food: "  Two\nlines ", weightLb: 60.12345 }, NOW)).toMatchObject({ food: "Two lines", weightLb: 60.123 });
    for (const bad of [
      { startsOn: null }, { startsOn: plusDays(NOW, 1) }, { startsOn: plusDays(NOW, -121) }, { startsOn: "2026-02-30" }, { weightLb: null }, { weightLb: 0 }, { weightLb: "60" }, { weightLb: NaN }, { stage: "Pup" }, { body: 10 }, { body: 4.5 },
      { factor: 0.1 }, { meals: 0 }, { muscle: "Fine" }, { treatOneInMain: "yes" }, { food: "x".repeat(121) }, { vet: 5 }, { vetOn: plusDays(NOW, 1) }, { vetOn: "yes" }, { handler: PERSON }, { __proto__x: 1 },
    ]) expect(planFrom({ ...PLAN, ...bad }, NOW), JSON.stringify(bad)).toBeNull();
    for (const bad of [null, [], "plan", 5]) expect(planFrom(bad, NOW)).toBeNull();
    expect(planFrom(JSON.parse('{"startsOn":"2026-12-30","weightLb":60,"__proto__":{"x":1}}'), NOW)).toBeNull();
    expect(planFrom({ ...PLAN, constructor: 1 }, NOW)).toBeNull();
  });

  it("a day needs something on it, up to today, and can't bring its own target", () => {
    expect(dayFrom({ day: NOW, mainG: 0 }, NOW)).toMatchObject({ day: NOW, mainG: 0, water: null });
    expect(dayFrom({ day: NOW, mainG: 0 }, NOW)).not.toHaveProperty("targetKcal");
    for (const bad of [{}, { note: "  " }, { mainG: null }, { mainG: 10, targetKcal: 1000 }, { mainG: 10, foodKcalKg: 3600 }, { stool: 0 }, { stool: 8 }, { activityMin: 1441 }, { water: "yes" }, { note: "x".repeat(501) }, { mainG: 5, by: "x" }])
      expect(dayFrom({ day: NOW, ...bad }, NOW), JSON.stringify(bad)).toBeNull();
    for (const day of [plusDays(NOW, 1), plusDays(NOW, -121), null, undefined, 5]) expect(dayFrom({ day, mainG: 10 }, NOW), String(day)).toBeNull();
    expect(dayFrom({ day: plusDays(NOW, -120), mainG: 10 }, NOW)).not.toBeNull();
  });

  it("supplies: whole numbers of dogs and days, twelve products at most, each with a source and a unit from the lists", () => {
    const row = { source: "main", unit: "g" };
    expect(suppliesFrom({ dogs: 1, days: 30, products: [row] })).toMatchObject({ products: [{ source: "main", unit: "g", price: null }] });
    expect(suppliesFrom({ dogs: 1, days: 30, products: [] })).toMatchObject({ products: [] });
    for (const bad of [{ dogs: 0 }, { dogs: 1.5 }, { days: 367 }, { products: null }, { products: Array(13).fill(row) }, { products: [{ ...row, source: null }] }, { products: [{ ...row, source: "Main" }] }, { products: [{ ...row, unit: null }] }, { products: [{ ...row, unit: "kg" }] }, { products: [{ ...row, price: -1 }] }, { products: [{ ...row, seller: "x" }] }, { note: "x" }])
      expect(suppliesFrom({ dogs: 1, days: 30, products: [row], ...bad }), JSON.stringify(bad)).toBeNull();
  });

  it("the two amounts a day is held against are worked out here, never taken from the page", () => {
    const sent = feedingChange("plan", { plan: PLAN }, NOW)!;
    // 70 x (60 lb in kg)^0.75 x 1.6
    expect(sent).toMatchObject({ startsOn: NOW, foodKcalKg: 3600, kcal: 1334.54, mainG: 370.7 });
    expect(sent.details).not.toHaveProperty("startsOn");
    // Held back: no amount is saved either.
    expect(feedingChange("plan", { plan: { ...PLAN, rewardKcal: null } }, NOW)).toMatchObject({ kcal: 1334.54, mainG: null });
    expect(feedingChange("plan", { plan: { ...PLAN, kcal: 1 } }, NOW)).toBeNull();
    expect(feedingChange("day/remove", { day: NOW }, NOW)).toEqual({ day: NOW });
    expect(feedingChange("day/remove", { day: plusDays(NOW, 1) }, NOW)).toBeNull();
  });
});

describe("what goes on from Salesforce", () => {
  const raw = {
    plans: [{ id: "leak", startsOn: "2026-12-01", details: { ...PLAN, weightLb: 6000, food: "Sample food", secret: "leak" }, kcal: 1300, mainG: 361 }, { startsOn: "bad" }, { startsOn: "2026-10-01", details: { food: "Older food" }, kcal: 1200, mainG: null, by: "leak" }],
    days: [{ id: "leak", day: "2026-12-02", mainG: 350, stool: 99, appetite: "leak", note: "Fine", targetKcal: 1300, foodKcalKg: 3600, by: "leak" }, { day: "leak" }],
    supplies: { dogs: 1, days: 30, products: [{ source: "main", unit: "g", price: 60, seller: "leak" }], by: "leak" },
  };
  it("known fields only, and a value that breaks its rule is left blank", () => {
    const b = shapeBook(raw);
    expect(JSON.stringify(b)).not.toContain("leak");
    expect(b.plan).toMatchObject({ startsOn: "2026-12-01", weightLb: null, food: "Sample food", meals: 2 });
    expect(b.earlier).toEqual([{ startsOn: "2026-10-01", food: "Older food", kcal: 1200, mainG: null }]);
    expect(b.days).toHaveLength(1);
    expect(b.days[0]).toMatchObject({ day: "2026-12-02", mainG: 350, stool: null, appetite: null, note: "Fine", targetKcal: 1300 });
    expect(shapeBook(null)).toEqual({ plan: null, earlier: [], days: [], supplies: null });
  });
  it("staff never get what a handler pays, even if Salesforce sent it", () => {
    const f = shapeStaffFeeding({ id: DOG, name: "Luna", mayChange: true, wcf: raw, handlers: [{ personId: PERSON, name: "Ann Example", now: true, email: "leak", ...raw }, { personId: "leak", ...raw }] });
    expect(f.wcf.supplies?.products[0].price).toBe(60);
    expect(f.handlers).toHaveLength(1);
    expect(f.handlers[0]).not.toHaveProperty("supplies");
    expect(f.handlers[0].days[0].note).toBe("Fine");
    expect(JSON.stringify(f)).not.toContain("leak");
    expect(() => shapeStaffFeeding({ name: "Luna" })).toThrow();
  });
});

let sent: { path: string; body: unknown }[] = [];
async function signIn(answer: () => Response) {
  sent = [];
  outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (!u.pathname.includes("/wcfappdogs/v1/")) return json({ error: "unexpected" }, 500);
    sent.push({ path: u.pathname.split("/v1")[1] + u.search, body: init?.body ? JSON.parse(String(init.body)) : null });
    return answer();
  });
  const E = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG }), start = await call(E, `${APP}/auth/login`), state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(E, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const E = () => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const post = (cookie: string, path: string, b: unknown, write = true) => call(E(), `${APP}/api/dogs/${path}`, { cookie, write, method: "POST", body: JSON.stringify(b) });
const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'dog.%' ORDER BY id").all<Record<string, unknown>>()).results;
const EMPTY = { plans: [], days: [], supplies: null };
afterEach(async () => { vi.restoreAllMocks(); await env.DB.prepare("DELETE FROM audit_log").run(); });

describe("the staff routes", () => {
  it("answer for the dog asked for only, and need a sign-in", async () => {
    let answer: unknown = { id: DOG, name: "Luna", mayChange: true, wcf: EMPTY, handlers: [] };
    const ck = await signIn(() => json(answer));
    expect(await (await call(E(), `${APP}/api/dogs/${DOG}/feeding`, { cookie: ck })).json()).toMatchObject({ id: DOG, mayChange: true, handlers: [] });
    expect(sent).toEqual([{ path: `/feeding?id=${DOG}`, body: null }]);
    answer = { id: OTHER, name: "Duke", wcf: EMPTY, handlers: [] };
    expect((await call(E(), `${APP}/api/dogs/${DOG}/feeding`, { cookie: ck })).status).toBe(502);
    expect((await call(E(), `${APP}/api/dogs/not-an-id/feeding`, { cookie: ck })).status).toBe(400);
    expect((await call(E(), `${APP}/api/dogs/${DOG}/feeding`)).status).toBe(401);
  });

  it("send each change on for that dog, and log the step and the dog only", async () => {
    const ck = await signIn(() => json({ id: DOG, name: "Luna", mayChange: true, wcf: EMPTY, handlers: [] }));
    const on = today(), day = { day: on, mainG: 350, note: "private words" };
    for (const [path, b] of [["plan", { plan: { ...PLAN, startsOn: on, food: "Private food" } }], ["day", { day }], ["day/remove", { day: on }], ["supplies", { supplies: { dogs: 1, days: 30, products: [] } }]] as const)
      expect((await post(ck, `${DOG}/feeding/${path}`, b)).status, path).toBe(200);
    expect(sent.map((s) => [s.path, (s.body as { dog: string }).dog])).toEqual([["/feeding/plan", DOG], ["/feeding/day", DOG], ["/feeding/day/remove", DOG], ["/feeding/supplies", DOG]]);
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual([["dog.feeding_plan", DOG, "ok"], ["dog.feeding_day", DOG, "ok"], ["dog.feeding_day_remove", DOG, "ok"], ["dog.feeding_supplies", DOG, "ok"]]);
    expect(JSON.stringify(rows)).not.toMatch(/private|350/i);
  });

  it("refuse what can't be right before Salesforce hears of it, and naming a handler", async () => {
    const ck = await signIn(() => json({}));
    const plan = { ...PLAN, startsOn: today() };
    expect((await post(ck, `${DOG}/feeding/plan`, { plan }, false)).status).toBe(403);
    for (const [path, b] of [["plan", { plan, handler: PERSON }], ["plan", { plan: { ...plan, weightLb: 9999 } }], ["day", { day: { day: plusDays(today(), 1), mainG: 5 } }], ["day/remove", { day: "x" }], ["supplies", {}], ["other", {}]] as const)
      expect((await post(ck, `${DOG}/feeding/${path}`, b)).status, `${path} ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(400);
    expect(sent).toEqual([]);
  });

  it("say why when there is no plan yet, and log a refusal as one", async () => {
    let answer = () => json({ error: "no_plan" }, 400);
    const ck = await signIn(() => answer()), supplies = { supplies: { dogs: 1, days: 30, products: [] } };
    expect(await (await post(ck, `${DOG}/feeding/supplies`, supplies)).json()).toEqual({ error: "no_plan" });
    answer = () => json({ error: "forbidden" }, 403);
    expect((await post(ck, `${DOG}/feeding/supplies`, supplies)).status).toBe(403);
    expect((await logged()).map((r) => r.outcome)).toEqual(["error", "denied"]);
  });
});

describe("sample trackers, on localhost", () => {
  beforeEach(resetSampleFeeding);
  it("a handler's day is held against the plan in force on it, and staff read it without the prices", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; "), F = `${LOCAL}/api/member/dog-feeding`;
    const send = async (path: string, b: unknown) => (await call(e, `${F}${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) })).json<MemberFeeding & { error?: string }>();
    const first = (await (await call(e, F, { cookie })).json<MemberFeeding>()).dogs[0], had = first.days.length;
    expect(first.plan?.food).toMatch(/^Sample/);
    expect(first.supplies?.products.length).toBeGreaterThan(0);
    const day = { day: today(), mainG: 350, extraKcal: 80 };
    const one = (await send("/day", { dog: first.ref, day })).dogs[0];
    expect(one.days).toHaveLength(had + 1);
    expect(one.days[0]).toMatchObject({ ...day, foodKcalKg: 3600 });
    // The same day again puts that line right, never a second one.
    expect((await send("/day", { dog: first.ref, day: { ...day, mainG: 300 } })).dogs[0].days.filter((d) => d.day === today()).map((d) => d.mainG)).toEqual([300]);
    const planned = (await send("/plan", { dog: first.ref, plan: { startsOn: today(), weightLb: 60, factor: 1.6, foodKcalKg: 3500 } })).dogs[0];
    expect([planned.plan?.startsOn, planned.earlier.length, planned.days[0].foodKcalKg, planned.days[1].foodKcalKg]).toEqual([today(), first.earlier.length + 1, 3500, 3600]);
    expect((await send("/day/remove", { dog: first.ref, day: today() })).dogs[0].days).toHaveLength(had);
  });

  it("staff keep WCF's own apart from the handler's, and need a plan before supplies", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`)), F = `${LOCAL}/api/dogs/a0XSAMPLE0009001/feeding`;
    const send = async (path: string, b: unknown) => (await call(e, `${F}${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) })).json<StaffFeeding & { error?: string }>();
    const f = await (await call(e, F, { cookie })).json<StaffFeeding>();
    expect([f.wcf.plan, f.handlers.length, f.handlers[0].now, "supplies" in f.handlers[0]]).toEqual([null, 1, true, false]);
    const supplies = { dogs: 1, days: 30, products: [] };
    expect(await send("/supplies", { supplies })).toEqual({ error: "no_plan" });
    const after = await send("/plan", { plan: { startsOn: today(), weightLb: 55 } });
    expect([after.wcf.plan?.weightLb, after.handlers[0].plan?.startsOn]).toEqual([55, f.handlers[0].plan?.startsOn]);
    expect((await send("/supplies", { supplies })).wcf.supplies).toEqual(supplies);
  });
});
