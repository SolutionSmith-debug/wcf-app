// The feeding tracker's routes: what a page may send, what of Salesforce's answer goes on, and what staff get of a handler's.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv, pdfWords } from "./helpers";
import { json, outside } from "./member-helpers";
import { shapeFoods, foodFrom, foodsIn } from "../worker/dog-foods";
import { resetSampleFoods } from "../worker/dog-foods-sample";
import { dayFrom, entryFrom, feedingChange, planFrom, reviewFrom, shapeBook, shapeFeedings, shapeStaffFeeding, suppliesFrom } from "../worker/feeding";
import { feedingPdf } from "../worker/feeding-pdf";
import { resetSampleFeeding } from "../worker/feeding-sample";
import { plusDays } from "../src/lib/dog-health";
import { BLANK_LABEL, type DogFoods } from "../src/lib/dog-foods";
import { BLANK_DAY, BLANK_PLAN, FEEDING_RULES, NO_REVIEW, type FeedingDay, type MemberFeeding, type StaffFeeding, type StaffFeedings } from "../src/lib/feeding";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const DOG = "a0XWK0000000DOGAAA", OTHER = "a0XWK0000000DADAAA", PERSON = "003WK000000TESTAAA";
const NOW = "2026-12-30";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const PLAN = { startsOn: NOW, stage: "Adult working dog", weightLb: 60, factor: 1.6, foodKind: "Dry", complete: true, foodKcalKg: 3600, meals: 2, supplementKcal: 0, rewardKcal: 0 };

describe("what a page may send", () => {
  it("a plan needs its start day and the dog's weight, and every field keeps its own rule", () => {
    expect(planFrom({ startsOn: NOW, weightLb: 60 }, NOW)).toEqual({ ...BLANK_PLAN, startsOn: NOW, weightLb: 60 });
    expect(planFrom({ ...PLAN, food: "  Two\nlines ", weightLb: 60.12345 }, NOW)).toMatchObject({ food: "Two lines", weightLb: 60.123 });
    for (const bad of [
      { startsOn: null }, { startsOn: plusDays(NOW, 1) }, { startsOn: plusDays(NOW, -121) }, { startsOn: "2026-02-30" }, { weightLb: null }, { weightLb: 0 }, { weightLb: "60" }, { weightLb: NaN }, { stage: "Pup" }, { body: 10 }, { body: 4.5 },
      { factor: 0.1 }, { meals: 0 }, { muscle: "Fine" }, { treatOneInMain: "yes" }, { food: "x".repeat(121) }, { vet: 5 }, { vetOn: plusDays(NOW, 1) }, { vetOn: "yes" }, { workload: "Lazy" }, { foodKind: "Treat" }, { complete: "yes" }, { foodRef: "FOOD-1/1" }, { foodRef: "FOOD-00001" }, { foodRef: "FOOD-00001/1", foodKcalKg: null },
      { treatOneRef: "FOOD-00001/1" }, { times: "07:00" }, { times: "17:30,07:00" }, { times: "07:00,07:00" }, { times: "7:00,17:30" }, { times: "07:00,17:30,", meals: 3 }, { handler: PERSON }, { __proto__x: 1 },
    ]) expect(planFrom({ ...PLAN, ...bad }, NOW), JSON.stringify(bad)).toBeNull();
    expect(planFrom({ ...PLAN, foodRef: "FOOD-00012/3", times: "07:00,17:30", workload: "Heavy" }, NOW)).toMatchObject({ foodRef: "FOOD-00012/3", times: "07:00,17:30", workload: "Heavy" });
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
    expect(suppliesFrom({ dogs: 1, days: 30, products: [row] }, NOW)).toMatchObject({ products: [{ source: "main", unit: "g", price: null }] });
    expect(suppliesFrom({ dogs: 1, days: 30, products: [] }, NOW)).toMatchObject({ products: [] });
    for (const bad of [{ dogs: 0 }, { dogs: 1.5 }, { days: 367 }, { products: null }, { products: Array(13).fill(row) }, { products: [{ ...row, source: null }] }, { products: [{ ...row, source: "Main" }] }, { products: [{ ...row, unit: null }] }, { products: [{ ...row, unit: "kg" }] }, { products: [{ ...row, price: -1 }] }, { products: [{ ...row, seller: "x" }] }, { note: "x" }])
      expect(suppliesFrom({ dogs: 1, days: 30, products: [row], ...bad }, NOW), JSON.stringify(bad)).toBeNull();
    // What is at home needs the day it was counted, up to today, and nothing was opened after it.
    const home = { ...row, sealed: 1, left: 200, openedOn: plusDays(NOW, -3), openDays: 14 };
    expect(suppliesFrom({ dogs: 1, days: 30, countedOn: NOW, products: [home] }, NOW)).toMatchObject({ countedOn: NOW, products: [home] });
    for (const bad of [{}, { countedOn: plusDays(NOW, 1) }, { countedOn: plusDays(NOW, -4) }, { countedOn: "today" }]) expect(suppliesFrom({ dogs: 1, days: 30, products: [home], ...bad }, NOW), JSON.stringify(bad)).toBeNull();
  });

  it("the two amounts a day is held against are worked out here, never taken from the page", () => {
    const sent = feedingChange("plan", { copy: `${NOW}/2`, plan: PLAN }, NOW)!;
    // 70 x (60 lb in kg)^0.75 x 1.6
    expect(sent).toMatchObject({ startsOn: NOW, foodKcalKg: 3600, kcal: 1334.54, mainG: 370.7 });
    expect(sent.details).not.toHaveProperty("startsOn");
    expect([sent.copy, (sent.details as { rules: string }).rules]).toEqual([`${NOW}/2`, FEEDING_RULES]);
    // A first plan has no copy before it, and a page from before copies says nothing about one.
    expect([feedingChange("plan", { copy: null, plan: PLAN }, NOW)!.copy, "copy" in feedingChange("plan", { plan: PLAN }, NOW)!]).toEqual([null, false]);
    for (const copy of ["", "2026-12-30", 5, "x/1"]) expect(feedingChange("plan", { copy, plan: PLAN }, NOW), String(copy)).toBeNull();
    // Held back: no amount is saved either.
    expect(feedingChange("plan", { plan: { ...PLAN, rewardKcal: null } }, NOW)).toMatchObject({ kcal: 1334.54, mainG: null });
    expect(feedingChange("plan", { plan: { ...PLAN, kcal: 1 } }, NOW)).toBeNull();
    expect(feedingChange("day/remove", { day: NOW }, NOW)).toEqual({ day: NOW });
    expect(feedingChange("day/remove", { day: plusDays(NOW, 1) }, NOW)).toBeNull();
  });

  it("a feeding is main food by weight or anything else by its calories, never both", () => {
    const e = { key: "abcd-1234", at: "07:05", kind: "main", grams: 180 };
    expect(entryFrom(e)).toEqual({ ...e, name: null, kcal: null, left: null });
    expect(entryFrom({ ...e, kind: "extra", grams: null, kcal: 40, name: "Bites" })).toMatchObject({ kcal: 40, grams: null });
    for (const bad of [{ key: "short" }, { key: null }, { at: "7:05" }, { at: "24:00" }, { kind: "snack" }, { grams: null }, { grams: -1 }, { kcal: 10 }, { kind: "extra" }, { kind: "extra", grams: null, kcal: 10, left: 5 }, { by: "x" }]) expect(entryFrom({ ...e, ...bad }), JSON.stringify(bad)).toBeNull();
    expect(feedingChange("entry", { day: NOW, entry: e }, NOW)).toMatchObject({ day: NOW, entry: { grams: 180 } });
    for (const [what, b] of [["entry", { day: plusDays(NOW, 1), entry: e }], ["entry", { day: NOW, entry: {} }], ["entry/remove", { day: NOW, key: "x" }], ["done", { day: NOW, done: "yes" }], ["ask", {}], ["ask", { copy: null }]] as const) expect(feedingChange(what, b, NOW), what).toBeNull();
    expect([feedingChange("entry/remove", { day: NOW, key: e.key }, NOW), feedingChange("done", { day: NOW, done: true }, NOW), feedingChange("ask", { copy: `${NOW}/1` }, NOW)]).toEqual([{ day: NOW, key: e.key }, { day: NOW, done: true }, { copy: `${NOW}/1` }]);
  });

  it("an answer about a plan names whose it is and which copy, and reviewed names the vet", () => {
    const ok = (x: string) => x === PERSON, a = { handler: PERSON, copy: `${NOW}/1`, decision: "Reviewed", note: null, vet: "Dr. Example", vetOn: NOW, label: true };
    expect(reviewFrom(a, NOW, ok)).toEqual(a);
    expect(reviewFrom({ ...a, handler: null, decision: "On hold", note: "Wait for the label." }, NOW, ok)).toEqual({ handler: null, copy: a.copy, decision: "On hold", note: "Wait for the label.", vet: null, vetOn: null, label: false });
    for (const bad of [{ handler: DOG }, { handler: undefined }, { copy: null }, { decision: "Approved" }, { vet: " " }, { vetOn: plusDays(NOW, 1) }, { vetOn: "x" }, { label: false }, { label: null }, { decision: "Changes needed" }, { note: 5 }, { note: "x".repeat(501) }]) expect(reviewFrom({ ...a, ...bad }, NOW, ok), JSON.stringify(bad)).toBeNull();
  });

  it("a food: every field by its rule, and never dated ahead", () => {
    const label = { ...BLANK_LABEL, product: "Working Dog", kcalKg: 3600, source: "The bag", checkedOn: NOW }, b = { ref: "FOOD-00012", version: 2, was: "Approved", status: "On hold", label };
    expect(foodFrom(b, NOW)).toEqual(b);
    expect(foodFrom({ ref: null, status: "Not checked", label }, NOW)).toMatchObject({ ref: null, version: null, was: null });
    for (const bad of [{ ref: "FOOD-1" }, { ref: null }, { version: 0 }, { was: "Fine" }, { status: "Fine" }, { by: "x" }, { label: null }, { label: { ...label, product: " " } }, { label: { ...label, kind: "Kibble" } }, { label: { ...label, claim: null } }, { label: { ...label, pack: 30 } }, { label: { ...label, kcalKg: 50 } }, { label: { ...label, checkedOn: plusDays(NOW, 1) } }, { label: { ...label, price: 5 } }])
      expect(foodFrom({ ...b, ...bad }, NOW), JSON.stringify(bad)).toBeNull();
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
    expect(shapeBook(null)).toEqual({ plan: null, copy: null, review: NO_REVIEW, earlier: [], days: [], supplies: null });
  });
  const FOOD = { id: OTHER, ref: "FOOD-00012", version: 2, status: "Approved", product: "Working Dog", kind: "Dry", claim: "Adult dogs", kcalKg: 3600, by: "leak", steps: [{ at: "2026-12-01T15:00:00.000Z", by: "Pat Staff", version: 2, status: "Approved", kcalKg: 3600, note: "leak" }, { at: "leak" }] };
  const LOOKED = { ...raw, copy: "2026-12-01/3", review: { id: "leak", state: "Changes needed", askedOn: null, steps: [{ what: "Changes needed", at: "2026-12-03T15:00:00.000Z", by: "Pat Staff", note: "Add the oil.", email: "leak" }, { what: "leak", at: "2026-12-02T15:00:00.000Z" }] } };
  it("a handler reads what WCF wrote about the plan and never who; staff read both", () => {
    const b = shapeBook(LOOKED);
    expect(b).toMatchObject({ copy: "2026-12-01/3", review: { state: "Changes needed", steps: [{ what: "Changes needed", by: null, note: "Add the oil." }] } });
    expect(b.review.steps).toHaveLength(1);
    expect(JSON.stringify(b)).not.toMatch(/leak|Pat Staff/);
    expect(shapeBook(LOOKED, true).review.steps[0].by).toBe("Pat Staff");
    expect(shapeBook({ ...LOOKED, copy: "leak", review: { state: "leak", askedOn: "leak", steps: "leak" } })).toMatchObject({ copy: null, review: NO_REVIEW });
  });
  it("feedings one at a time: whole ones only, with the day's two sums", () => {
    const main = { key: "abcd-1234", at: "07:05", kind: "main", grams: 14000, id: "leak" }, days = [{ day: "2026-12-02", mainG: 28000, open: true, entries: [main, { ...main, key: "abcd-5678" }, { ...main, grams: null }, { kind: "leak" }] }];
    expect(shapeBook({ days }).days[0]).toMatchObject({ mainG: 28000, open: true, entries: [{ grams: 14000 }, { key: "abcd-5678" }] });
    expect(shapeBook({ days: [{ ...days[0], entries: [] }] }).days[0]).toMatchObject({ mainG: null, entries: [] });
  });
  it("a food without its history or record for a handler, and with both for staff", () => {
    expect(foodsIn([FOOD, { ...FOOD, ref: "leak" }, { ...FOOD, kind: "leak" }])).toEqual([{ ...BLANK_LABEL, product: "Working Dog", kcalKg: 3600, ref: "FOOD-00012", version: 2, status: "Approved" }]);
    const f = shapeFoods({ mayChange: true, foods: [FOOD, { ...FOOD, id: "leak" }], by: "leak" });
    expect(f.foods).toMatchObject([{ id: OTHER, steps: [{ by: "Pat Staff", version: 2 }] }]);
    expect([f.foods[0].steps.length, f.ids.get("FOOD-00012"), JSON.stringify(f).includes("leak")]).toEqual([1, OTHER, false]);
  });
  it("the staff list has whose and where it stands, never an amount", () => {
    const r = shapeFeedings({ rows: [{ dogId: DOG, dog: "Luna", handlerId: PERSON, handler: "Ann Example", startsOn: "2026-12-01", state: "On hold", askedOn: "2026-12-02T15:00:00.000Z", amount: true, food: "Recalled", loggedOn: "2026-12-29", mainG: 361, by: "leak" }, { dogId: "leak" }], days: 90 });
    expect(r).toEqual({ rows: [{ dogId: DOG, dog: "Luna", handlerId: PERSON, handler: "Ann Example", own: false, startsOn: "2026-12-01", state: "On hold", askedOn: "2026-12-02T15:00:00.000Z", amount: true, food: "Recalled", loggedOn: "2026-12-29", weighedOn: null }] });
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
    for (const [path, b] of [["plan", { plan: { ...PLAN, startsOn: on, food: "Private food" } }], ["day", { day }], ["day/remove", { day: on }], ["supplies", { supplies: { dogs: 1, days: 30, products: [] } }],
      ["entry", { day: on, entry: { key: "abcd-1234", at: "07:05", kind: "main", grams: 350, name: "Private food" } }], ["entry/remove", { day: on, key: "abcd-1234" }], ["done", { day: on, done: true }]] as const)
      expect((await post(ck, `${DOG}/feeding/${path}`, b)).status, path).toBe(200);
    expect(sent.map((s) => [s.path, (s.body as { dog: string }).dog])).toEqual([["/feeding/plan", DOG], ["/feeding/day", DOG], ["/feeding/day/remove", DOG], ["/feeding/supplies", DOG], ["/feeding/entry", DOG], ["/feeding/entry/remove", DOG], ["/feeding/done", DOG]]);
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual([["dog.feeding_plan", DOG, "ok"], ["dog.feeding_day", DOG, "ok"], ["dog.feeding_day_remove", DOG, "ok"], ["dog.feeding_supplies", DOG, "ok"], ["dog.feeding_entry", DOG, "ok"], ["dog.feeding_entry_remove", DOG, "ok"], ["dog.feeding_done", DOG, "ok"]]);
    expect(JSON.stringify(rows)).not.toMatch(/private|350/i);
  });

  it("refuse what can't be right before Salesforce hears of it, and naming a handler", async () => {
    const ck = await signIn(() => json({}));
    const plan = { ...PLAN, startsOn: today() };
    expect((await post(ck, `${DOG}/feeding/plan`, { plan }, false)).status).toBe(403);
    for (const [path, b] of [["plan", { plan, handler: PERSON }], ["plan", { plan: { ...plan, weightLb: 9999 } }], ["day", { day: { day: plusDays(today(), 1), mainG: 5 } }], ["day/remove", { day: "x" }], ["supplies", {}], ["other", {}], ["ask", { copy: `${today()}/1` }], ["done", { day: today(), done: true, handler: PERSON }],
      ["review", { handler: PERSON, copy: `${today()}/1`, decision: "Reviewed", vet: null, vetOn: null, note: null, label: true }]] as const)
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

describe("a look at a plan, the list of plans and the library", () => {
  const LABEL = { ...BLANK_LABEL, product: "Private product", kcalKg: 3600, source: "The bag", checkedOn: "2026-12-01" };
  it("what staff say goes to that handler's plan, and the log gets the dog and the step only", async () => {
    let answer = () => json({ id: DOG, name: "Luna", mayChange: true, wcf: EMPTY, handlers: [] });
    const ck = await signIn(() => answer()), b = { handler: PERSON, copy: `${today()}/1`, decision: "Changes needed", note: "Private words", vet: null, vetOn: null, label: false };
    expect((await post(ck, `${DOG}/feeding/review`, b)).status).toBe(200);
    expect(sent.at(-1)).toEqual({ path: "/feeding/review", body: { dog: DOG, ...b } });
    for (const code of ["own_record", "changed", "no_amount"]) {
      answer = () => json({ error: code }, 400);
      expect(await (await post(ck, `${DOG}/feeding/review`, b)).json()).toEqual({ error: code });
    }
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual([["dog.feeding_review", DOG, "ok"], ...Array(3).fill(["dog.feeding_review", DOG, "error"])]);
    expect(JSON.stringify(rows)).not.toMatch(/private|WK000000TESTAAA/i);
  });
  it("the list and the library are read as whoever is signed in", async () => {
    const ck = await signIn(() => json({ rows: [], foods: [], mayChange: true }));
    expect(await (await call(E(), `${APP}/api/dogs/feedings`, { cookie: ck })).json()).toEqual({ rows: [] });
    expect(await (await call(E(), `${APP}/api/dogs/foods`, { cookie: ck })).json()).toEqual({ mayChange: true, foods: [] });
    expect(sent.map((s) => s.path)).toEqual(["/feedings", "/foods"]);
    for (const p of ["feedings", "foods"]) expect((await call(E(), `${APP}/api/dogs/${p}`)).status).toBe(401);
  });
  it("a food is saved with what the page showed, and the log gets its record, never its label", async () => {
    const kept = { id: OTHER, ref: "FOOD-00012", version: 1, status: "Approved", ...LABEL, steps: [] };
    const ck = await signIn(() => json({ mayChange: true, foods: [kept] }));
    expect((await post(ck, "foods", { ref: null, status: "Approved", label: LABEL })).status).toBe(200);
    expect((await post(ck, "foods", { ref: "FOOD-00012", version: 1, was: "Approved", status: "Recalled", label: LABEL })).status).toBe(200);
    expect(sent.map((s) => s.body)).toMatchObject([{ ref: null, status: "Approved" }, { ref: "FOOD-00012", version: 1, was: "Approved", status: "Recalled" }]);
    // Refused here: approved without its calories, no write header, a field nobody knows.
    expect(await (await post(ck, "foods", { ref: null, status: "Approved", label: { ...LABEL, kcalKg: null } })).json()).toEqual({ error: "food_not_ready" });
    expect((await post(ck, "foods", { ref: null, status: "Approved", label: LABEL }, false)).status).toBe(403);
    expect((await post(ck, "foods", { ref: null, status: "Approved", label: LABEL, by: "x" })).status).toBe(400);
    expect(sent).toHaveLength(2);
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual([["dog.food_added", OTHER, "ok"], ["dog.food_changed", OTHER, "ok"]]);
    expect(JSON.stringify(rows)).not.toMatch(/private/i);
  });
  it("staff can print WCF's own record, never a handler's", async () => {
    const plan = { startsOn: today(), details: { ...PLAN, food: "WCF food" }, kcal: 1, mainG: 1 };
    const ck = await signIn(() => json({ id: DOG, name: "Luna", mayChange: true, wcf: { ...EMPTY, plans: [plan] }, handlers: [{ personId: PERSON, name: "Ann Example", now: true, ...EMPTY, plans: [{ ...plan, details: { ...PLAN, food: "Ann food" } }] }] }));
    const f = await call(E(), `${APP}/api/dogs/${DOG}/feeding/record/WCF-feeding-30.pdf`, { cookie: ck }), text = pdfWords(new Uint8Array(await f.arrayBuffer())).words;
    expect([f.status, f.headers.get("Content-Type"), f.headers.get("Content-Disposition")]).toEqual([200, "application/pdf", 'attachment; filename="WCF-feeding-30.pdf"']);
    expect(text).toContain("WCF food");
    expect(text).not.toMatch(/Ann/);
    for (const x of ["WCF-feeding-31.pdf", "x"]) expect((await call(E(), `${APP}/api/dogs/${DOG}/feeding/record/${x}`, { cookie: ck })).status).toBe(400);
    expect((await call(E(), `${APP}/api/dogs/${DOG}/feeding/record/WCF-feeding-30.pdf`)).status).toBe(401);
  });
});

describe("the record for a vet visit", () => {
  const day = (n: number, v: Partial<FeedingDay> = {}): FeedingDay => ({ day: plusDays(NOW, -n), ...BLANK_DAY, entries: [], open: false, ...v });
  const plan = { ...BLANK_PLAN, ...PLAN, startsOn: "2026-12-01", stage: "Adult working dog" as const, foodKind: "Dry" as const, food: "Sample food" };
  const text = (o: Partial<Parameters<typeof feedingPdf>[0]["book"]> = {}, span: 7 | 30 | 90 = 30, foods: Parameters<typeof feedingPdf>[0]["foods"] = []) => pdfWords(feedingPdf({ dog: "Luna", keeper: "handler", book: { plan, review: NO_REVIEW, days: [], ...o }, foods }, span, NOW)).words;
  it("has the plan, the log and the weigh-ins of those days only, and leaves blanks blank", () => {
    const days = [day(1, { mainG: 370, extraKcal: 0, targetKcal: 1334.54, foodKcalKg: 3600, stool: 2, weightLb: 60, note: "Day one words" }), day(3, { stool: 3 }), day(20, { weightLb: 61, note: "Day twenty words" })];
    const month = text({ days }), week = text({ days }, 7);
    for (const w of ["Feeding record: Luna", "371 g", "Day one words", "60 lb", "Weigh-ins"]) expect(month, w).toContain(w);
    expect(month).toContain("Day twenty words");
    expect(week).not.toContain("Day twenty words");
    expect(week).toContain("2 of 7");
    expect(text()).toContain("Nothing was logged in these days.");
    expect(text({ plan: null })).toContain("No feeding plan on record.");
  });
  it("shows no amount for a plan that is held, names the vet and nobody at WCF", () => {
    const step = { at: "2026-12-20T15:00:00.000Z", by: "Pat Staff", note: null, vet: "Dr. Example", vetOn: "2026-12-19", kcal: 1334, mainG: 371 };
    const seen = text({ review: { state: "Reviewed", askedOn: null, steps: [{ what: "Reviewed", ...step }] } });
    expect(seen).toContain("Dr. Example");
    expect(seen).not.toContain("Pat Staff");
    const held = text({ review: { state: "On hold", askedOn: null, steps: [{ what: "On hold", ...step }] } });
    expect(held).toContain("No amount");
    expect(held).not.toContain("371 g");
    const food = { ...BLANK_LABEL, product: "Sample food", ref: "FOOD-00001", version: 1, status: "Recalled" as const };
    expect(text({ plan: { ...plan, foodRef: "FOOD-00001/1" } }, 30, [food])).toMatch(/This food was recalled/);
  });
});

describe("sample trackers, on localhost", () => {
  beforeEach(() => { resetSampleFeeding(); resetSampleFoods(); });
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
    // One feeding at a time: the same press twice is one feeding, and the day counts once they say that's everything.
    const e1 = { key: "press-0001", at: "07:05", kind: "main", grams: 180 }, on = { dog: first.ref, day: today() };
    await send("/entry", { ...on, entry: { key: "press-0002", at: "12:00", kind: "extra", kcal: 40 } });
    await send("/entry", { ...on, entry: e1 });
    const [d1] = (await send("/entry", { ...on, entry: e1 })).dogs[0].days;
    expect([d1.entries.map((x) => x.key), d1.mainG, d1.extraKcal, d1.open]).toEqual([["press-0001", "press-0002"], 180, 40, true]);
    expect((await send("/done", { ...on, done: true })).dogs[0].days[0].open).toBe(false);
    expect((await send("/day", { dog: first.ref, day: { day: today(), stool: 2 } })).dogs[0].days[0]).toMatchObject({ mainG: 180, stool: 2, entries: [{ key: "press-0001" }, { key: "press-0002" }] });
    expect(await send("/entry", { dog: first.ref, day: plusDays(today(), -9), entry: e1 })).toEqual({ error: "whole_day" });
    const pdf = await call(e, `${F}/record/${first.ref}/WCF-feeding-30.pdf`, { cookie });
    expect([pdf.status, pdf.headers.get("Content-Type"), (await pdf.text()).slice(0, 5)]).toEqual([200, "application/pdf", "%PDF-"]);
    expect((await call(e, `${F}/record/${first.ref}/WCF-feeding-1.pdf`, { cookie })).status).toBe(404);
  });

  it("asking, answering and a plan that changes afterwards", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), staff = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; "), F = `${LOCAL}/api/member/dog-feeding`, S = `${LOCAL}/api/dogs/a0XSAMPLE0000101/feeding`;
    const read = async () => (await (await call(e, F, { cookie })).json<MemberFeeding>()), staffRead = async () => (await (await call(e, S, { cookie: staff })).json<StaffFeeding>()).handlers[0];
    const send = async (path: string, b: unknown) => (await call(e, `${F}${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) })).json<MemberFeeding & { error?: string }>();
    const answer = async (b: unknown) => (await call(e, `${S}/review`, { cookie: staff, write: true, method: "POST", body: JSON.stringify(b) })).json<StaffFeeding & { error?: string }>();
    const [mine] = (await read()).dogs, theirs = await staffRead();
    expect([mine.review.askedOn !== null, mine.review.steps.every((x) => x.by === null), theirs.review.steps.some((x) => x.by === "Sample Trainer"), mine.copy]).toEqual([true, true, true, theirs.copy]);
    const reviewed = { handler: theirs.personId, copy: theirs.copy, decision: "Reviewed", note: null, vet: "Dr. Sample", vetOn: today(), label: true };
    expect((await answer(reviewed)).handlers[0].review).toMatchObject({ state: "Reviewed", askedOn: null });
    expect((await read()).dogs[0].review).toMatchObject({ state: "Reviewed", steps: [{ what: "Reviewed", by: null, vet: "Dr. Sample" }, {}, {}, {}, {}] });
    // A change to the plan is another copy: the answer goes, and an older page can't answer or save any more.
    const { startsOn: _s, ...details } = mine.plan!, changed = (await send("/plan", { dog: mine.ref, copy: mine.copy, plan: { ...details, startsOn: mine.plan!.startsOn, weightLb: 63 } })).dogs[0];
    expect([changed.review.state, changed.review.steps[0].what, changed.copy === mine.copy]).toEqual([null, "Changed", false]);
    expect(await answer(reviewed)).toEqual({ error: "changed" });
    expect(await send("/plan", { dog: mine.ref, copy: mine.copy, plan: mine.plan })).toEqual({ error: "changed" });
    // A hold stays on the next plan too, until WCF lifts it.
    await answer({ ...reviewed, copy: changed.copy, decision: "On hold", note: "Wait for us.", vet: null, vetOn: null, label: false });
    const next = (await send("/plan", { dog: mine.ref, copy: changed.copy, plan: { ...details, startsOn: today(), weightLb: 63 } })).dogs[0];
    expect(next.review).toMatchObject({ state: "On hold", steps: [{ what: "On hold", note: "Wait for us." }] });
    expect((await send("/ask", { dog: mine.ref, copy: next.copy })).dogs[0].review.askedOn).not.toBeNull();
    const rows = (await (await call(e, `${LOCAL}/api/dogs/feedings`, { cookie: staff })).json<StaffFeedings>()).rows;
    expect(rows.find((x) => x.dogId === "a0XSAMPLE0000101")).toMatchObject({ state: "On hold", startsOn: today() });
  });

  it("the library: a changed label is a new version, an old page can't save over it, and a recall reaches the handler", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), staff = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] }, cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const all = await (await call(e, `${LOCAL}/api/dogs/foods`, { cookie: staff })).json<DogFoods>(), had = all.foods.find((f) => f.ref === "FOOD-00001")!;
    const save = async (b: unknown) => (await call(e, `${LOCAL}/api/dogs/foods`, { cookie: staff, write: true, method: "POST", body: JSON.stringify(b) })).json<DogFoods & { error?: string }>();
    const { ref, version, status, id: _i, steps: _t, ...label } = had, now = (f: DogFoods) => f.foods.find((x) => x.ref === ref)!;
    expect(now(await save({ ref, version, was: status, status, label: { ...label, kcalKg: 3700 } }))).toMatchObject({ version: version + 1, kcalKg: 3700, status: "Approved" });
    expect(await save({ ref, version, was: status, status, label })).toEqual({ error: "food_edited" });
    expect(await save({ ref: null, status: "Not checked", label })).toEqual({ error: "food_twice" });
    expect(now(await save({ ref, version: version + 1, was: status, status: "Recalled", label: { ...label, kcalKg: 3700 } }))).toMatchObject({ version: version + 1, status: "Recalled" });
    const m = await (await call(e, `${LOCAL}/api/member/dog-feeding`, { cookie })).json<MemberFeeding>();
    expect([m.foods.find((f) => f.ref === ref)?.status, m.foods.every((f) => f.status === "Approved" || f.ref === ref), JSON.stringify(m.foods).includes("Sample Trainer")]).toEqual(["Recalled", true, false]);
  });

  it("staff keep WCF's own apart from the handler's, and need a plan before supplies", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`)), F = `${LOCAL}/api/dogs/a0XSAMPLE0009001/feeding`;
    const send = async (path: string, b: unknown) => (await call(e, `${F}${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) })).json<StaffFeeding & { error?: string }>();
    const f = await (await call(e, F, { cookie })).json<StaffFeeding>();
    expect([f.wcf.plan, f.handlers.length, f.handlers[0].now, "supplies" in f.handlers[0]]).toEqual([null, 1, true, false]);
    const supplies = { dogs: 1, days: 30, countedOn: null, products: [] };
    expect(await send("/supplies", { supplies })).toEqual({ error: "no_plan" });
    const after = await send("/plan", { plan: { startsOn: today(), weightLb: 55 } });
    expect([after.wcf.plan?.weightLb, after.handlers[0].plan?.startsOn]).toEqual([55, f.handlers[0].plan?.startsOn]);
    expect((await send("/supplies", { supplies })).wcf.supplies).toEqual(supplies);
  });
});
