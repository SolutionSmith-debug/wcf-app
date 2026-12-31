// Lab papers for dogs and people, DNA reports and the dog food guide: reading a paper, the ranges, what comes in and goes out, who
// may look, and what the barcode lookup asks for. Every paper, number and person here is made up.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside as fetchFake } from "./member-helpers";
import { dnaProblem, markerRows } from "../src/lib/dog-dna";
import { AGES, FOOD_SOURCES, dryMatter, labelProblem, meets, productCode } from "../src/lib/dog-food";
import { published, unitOf } from "../src/lib/lab-ranges";
import { readLabDate, readLabRows } from "../src/lib/lab-read";
import { UNCLEAR, withPoints, type Grey } from "../src/lib/number-points";
import { dotAt, earlier, lineProblem, outside, plainNumber, rangeText, sideOf, type LabLine } from "../src/lib/labs";
import { shapeFood } from "../worker/dog-food";
import { dnaFrom, linesFrom, linesIn } from "../worker/labs-in";
import { shapePeopleLabs, shapePersonLabs } from "../worker/labs-staff";
import agentTools from "../worker/agent-tools.ts?raw";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const PERSON = "003WK000000TESTAAA", PAPER = "a5BWK0000000B1AAAA";
const line = (test: string, result: string | null, unit: string | null = null, low: number | null = null, high: number | null = null): LabLine => ({ test, result, unit, low, high });

describe("reading a lab paper", () => {
  it("result, then range, then unit, whatever the order, leaving out what isn't a test", () => {
    expect(readLabRows([
      "Patient: Sample Person DOB 01/02/1980", "Test Result Flag Reference Range Units",
      "Glucose 104 H 65-99 mg/dL", "Sodium 140 135 - 146 mmol/L", "LDL Cholesterol 120 High <100 mg/dL", "HDL Cholesterol 50 > 40 mg/dL",
      "Heartworm Negative", "WBC 6.0 x10^3/uL 4.0-11.0", "Vitamin D (30-100) 25 ng/mL", "Page 1 of 3", "Phone 555 010 0000",
    ])).toEqual([
      line("Glucose", "104", "mg/dL", 65, 99), line("Sodium", "140", "mmol/L", 135, 146), line("LDL Cholesterol", "120", "mg/dL", null, 100), line("HDL Cholesterol", "50", "mg/dL", 40, null),
      line("Heartworm", "Negative"), line("WBC", "6.0", "x10^3/uL", 4, 11), line("Vitamin D", "25", "ng/mL", 30, 100),
    ]);
  });
  it("the low number, the result, then the high number, when the heading says so", () => {
    expect(readLabRows(["Test Low Result High Units", "Calcium 8.6 9.4 10.2 mg/dL"])).toEqual([line("Calcium", "9.4", "mg/dL", 8.6, 10.2)]);
  });
  it("a name on the line above its numbers", () => {
    expect(readLabRows(["Alkaline Phosphatase", "70 30-120 U/L"])).toEqual([line("Alkaline Phosphatase", "70", "U/L", 30, 120)]);
  });
  it("only the day the blood was drawn, never a birthday or a day to come", () => {
    expect(readLabDate(["DOB: 01/02/1980", "Reported 12/05/2026", "Collected: 12/01/2026 08:00"], "2026-12-28")).toBe("2026-12-01");
    expect(readLabDate(["DOB: 01/02/1980", "Reported 12/05/2026"], "2026-12-28")).toBeNull();
    expect(readLabDate(["Collected: 12/30/2026"], "2026-12-28")).toBeNull();
    expect(readLabDate(["Collected: 02/30/2026"], "2026-12-28")).toBeNull();
  });
});

describe("a picture of a paper", () => {
  /** Black on white: "#" is 10 wide and 20 high, "." is a 3 by 3 point on the line, "-" a dash, "'" a speck of dust, "o" a mark up high. */
  const print = (text: string): [Grey, { x0: number; y0: number; x1: number; y1: number }] => {
    const width = text.length * 16 + 10, height = 30, data = new Uint8Array(width * height).fill(240);
    const ink = (x: number, y: number, w: number, h: number) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data[j * width + i] = 20; };
    [...text].forEach((c, i) => {
      const x = 5 + i * 16;
      if (c === "#") ink(x, 5, 10, 20);
      if (c === ".") ink(x + 3, 22, 3, 3);
      if (c === "o") ink(x + 3, 6, 3, 3);
      if (c === "-") ink(x, 14, 8, 2);
      if (c === "'") ink(x + 3, 24, 1, 1);
    });
    return [{ width, height, data }, { x0: 4, y0: 4, x1: width - 4, y1: 26 }];
  };
  const check = (read: string, printed: string) => { const [g, box] = print(printed); return withPoints(read, box, g); };
  it("puts back a decimal point that is there in the print, and leaves a right number alone", () => {
    expect([check("35", "#.#"), check("132-171", "##.#-##.#"), check("0.4-45", "#.#-#.#"), check("<35", "##.#")]).toEqual(["3.5", "13.2-17.1", "0.4-4.5", "<3.5"]);
    expect([check("3.5", "#.#"), check("135", "###"), check("88", "#'#"), check("88", "#o#"), check("B12", "#.##"), check("mg/dL", "#.#")]).toEqual(["3.5", "135", "88", "88", "B12", "mg/dL"]);
  });
  it("never guesses: a number that doesn't match its print is not clear", () => {
    expect([check("3.5", "##"), check("355", "#.#"), check("06-13", "##-##"), check("35", "#..#")]).toEqual(Array(4).fill(UNCLEAR));
  });
  it("names what wasn't clear and never fills it in", () => {
    const unclear: string[] = [];
    expect(readLabRows(["Test Result Units Range", `Potassium 5.6 mmol/L ${UNCLEAR} - 5.3`, `Calcium ${UNCLEAR} mg/dL 8.6-10.3`, "Sodium 140 mmol/L 135-146", `Page ${UNCLEAR}`], unclear)).toEqual([line("Potassium", "5.6", "mmol/L"), line("Sodium", "140", "mmol/L", 135, 146)]);
    expect(unclear).toEqual(["Potassium (range)", "Calcium"]);
  });
  it("doubts a range or a result ten times off in a picture, and never in a PDF's own words", () => {
    const rows = ["Potassium 5.6 mmol/L 35-53", "Creatinine 9 mg/dL 0.6-1.3", "Glucose 40 mg/dL 70-99", "Hemoglobin 15.1 g/dL 13.2-17.1"], unclear: string[] = [];
    expect(readLabRows(rows, unclear)).toEqual([line("Potassium", "5.6", "mmol/L"), line("Glucose", "40", "mg/dL", 70, 99), line("Hemoglobin", "15.1", "g/dL", 13.2, 17.1)]);
    expect(unclear).toEqual(["Potassium (range)", "Creatinine"]);
    expect(readLabRows(rows)).toHaveLength(4);
  });
});

describe("a result and its range", () => {
  it("is only placed by the range on its own paper, and only when it is a plain number", () => {
    expect([sideOf(line("a", "5", null, 1, 5)), sideOf(line("a", "5.1", null, 1, 5)), sideOf(line("a", "0.9", null, 1, 5)), sideOf(line("a", "3")), sideOf(line("a", "<1", null, 1, 5))]).toEqual(["in", "above", "below", null, null]);
    expect([plainNumber("1,250.5"), plainNumber("12,50"), plainNumber("Negative")]).toEqual([1250.5, null, null]);
    expect(outside([line("a", "9", null, 1, 5), line("b", "3", null, 1, 5), line("c", "Positive")]).map((l) => l.test)).toEqual(["a"]);
    expect([dotAt(line("a", "1", null, 1, 5)), dotAt(line("a", "5", null, 1, 5)), dotAt(line("a", "5000", null, 1, 5)), dotAt(line("a", "3", null, null, 5))]).toEqual([25, 75, 98, null]);
    expect([rangeText(1, 5, "%"), rangeText(null, 100, "mg/dL"), rangeText(40, null, null), rangeText(null, null, "x")]).toEqual(["1 to 5%", "Up to 100 mg/dL", "40 or more", null]);
  });
  it("is compared with the latest earlier paper in the same unit", () => {
    const papers = [{ date: "2026-01-01", lines: [line("GLUCOSE", "80", "mg/dL")] }, { date: "2026-06-01", lines: [line("Glucose", "5", "mmol/L")] }, { date: "2026-12-01", lines: [line("Glucose", "90", "mg/dL")] }];
    expect(earlier(papers, "2026-12-01", line("Glucose", "90", "mg/dL"))).toEqual({ date: "2026-01-01", result: "80" });
    expect(earlier(papers, "2026-01-01", line("Glucose", "80", "mg/dL"))).toBeNull();
  });
  it("gets a published range only in the paper's own unit", () => {
    expect(published("dog", { test: "Glucose", unit: "mg/dL" })).toBe("76 to 119 mg/dL");
    expect(published("person", { test: "Glucose, fasting", unit: "mg/dL" })).toBe("70 to 99 mg/dL");
    // Not knowing whether they had eaten, a plain glucose gets none.
    expect(published("person", { test: "Glucose", unit: "mg/dL" })).toBeNull();
    expect([published("dog", { test: "Glucose", unit: "mmol/L" }), published("dog", { test: "Glucose", unit: null }), published("dog", { test: "AST", unit: "U/L" })]).toEqual([null, null, null]);
    expect(published("person", { test: "Sodium", unit: "mmol/L" })).toBe("136 to 145 mEq/L");
    expect(published("dog", { test: "Calcium", unit: "mmol/L" })).toBeNull();
    expect(["K/µL", "10^3/uL", "x10³/μL", "10^9/L", "Thousand/uL"].map(unitOf)).toEqual(Array(5).fill("k/ul"));
  });
});

describe("what comes in", () => {
  it("lab lines: whole, in bounds, nothing extra", () => {
    const ok = line("ALT", "40", "U/L", 10, 100);
    expect(linesFrom([ok])).toEqual([ok]);
    expect(linesFrom([])).toEqual([]);
    for (const bad of [{ ...ok, test: "" }, { ...ok, x: 1 }, { ...ok, low: "10" }, { ...ok, low: 200 }, { ...ok, high: Infinity }, { ...ok, result: "x".repeat(81) }, { test: "ALT" }]) expect(linesFrom([bad]), JSON.stringify(bad)).toBeNull();
    expect(linesFrom(Array(121).fill(ok))).toBeNull();
    expect(linesFrom([], 1)).toBeNull();
    expect(linesIn([{ test: " Heartworm\n", result: "Negative", normal: "leak" }, { test: "" }, "no"])).toEqual([line("Heartworm", "Negative")]);
    expect(linesIn(Array.from({ length: 200 }, () => ({ test: "a" })))).toHaveLength(120);
    expect(lineProblem([line("ALT", "40", null, 5, 1)])).toContain("ALT");
  });
  it("a DNA report: known answers only, nothing twice, never more than a whole dog", () => {
    const ok = { testedOn: "2026-03-10", lab: null, reportNumber: null, breeds: [{ name: "A", percent: 60 }], markers: [{ name: "M 1", result: "Clear" as const }], inbreeding: 5.126, father: "Confirmed", mother: "Not tested" };
    expect(dnaFrom(ok, "2026-12-28")).toMatchObject({ inbreeding: 5.13, father: "Confirmed" });
    for (const bad of [{ breeds: [{ name: "A", percent: 60 }, { name: "B", percent: 60 }] }, { markers: [{ name: "M 1", result: "Clear" }, { name: "m1", result: "Carrier" }] }, { breeds: [{ name: "A|B", percent: 1 }] }, { testedOn: "2027-01-01" }, { mother: null }])
      expect(dnaFrom({ ...ok, ...bad }, "2026-12-28"), JSON.stringify(bad)).toBeNull();
    expect(dnaProblem({ breeds: [], markers: [] })).toBeTruthy();
    expect(markerRows([{ name: "M 1", result: "Clear" }], [{ name: "m1", result: "Carrier" }, { name: "M 2", result: "Clear" }], null)).toEqual([
      { name: "M 1", own: "Clear", sire: "Carrier", dam: null }, { name: "M 2", own: null, sire: "Clear", dam: null },
    ]);
  });
});

describe("the dog food guide", () => {
  it("works out a label with the water taken out", () => {
    expect([dryMatter(26, 10), dryMatter(10, 78)]).toEqual([28.9, 45.5]);
    expect([meets("protein", 22.5), meets("protein", 18), meets("protein", 17.9), meets("fat", 5.5)]).toEqual(["both", "adult", "neither", "adult"]);
    expect([labelProblem(26, 16, 10), !!labelProblem(26, 16, null), !!labelProblem(60, 50, 10), !!labelProblem(1, 1, 100)]).toEqual([null, true, true, true]);
    expect(AGES.length).toBeGreaterThan(3);
    expect(FOOD_SOURCES.every((s) => s.url.startsWith("https://"))).toBe(true);
  });
  it("takes a real product code only", () => {
    expect(["012345678905", "0 12345 67890 5", "4006381333931", "96385074"].map(productCode)).toEqual(["012345678905", "012345678905", "4006381333931", "96385074"]);
    expect(["012345678904", "12345", "abc", "0123456789051234"].map(productCode)).toEqual([null, null, null, null]);
  });
  it("keeps the known parts of an answer, and only numbers that are percents", () => {
    const f = shapeFood("012345678905", { product: { product_name: "Made-up Food", brands: "Made-up", ingredients_text: "Chicken,\nrice", creator: "leak", nutriments: { "crude-protein_100g": 26, "crude-fat_100g": 260, "moisture_100g": "10" } } })!;
    expect(f).toMatchObject({ name: "Made-up Food", ingredients: "Chicken, rice", protein: 26, fat: null, url: "https://world.openpetfoodfacts.org/product/012345678905" });
    expect(JSON.stringify(f)).not.toContain("leak");
    expect(shapeFood("012345678905", { product: { brands: "x" } })).toBeNull();
    expect(shapeFood("012345678905", null)).toBeNull();
  });
});

const E = () => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, DOG_FOOD: "1" });
let asked: { url: string; headers: Record<string, string> }[] = [];
async function signIn(answer: (u: URL) => Response) {
  asked = [];
  fetchFake((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    asked.push({ url: u.href, headers: Object.fromEntries(new Headers(init?.headers)) });
    return answer(u);
  });
  const start = await call(E(), `${APP}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const looks = async () => (await env.DB.prepare("SELECT record_id, outcome, detail FROM audit_log WHERE action = 'labs.view' ORDER BY id").all<Record<string, unknown>>()).results;
afterEach(async () => { vi.restoreAllMocks(); await env.DB.prepare("DELETE FROM audit_log").run(); });

describe("the staff page Blood work", () => {
  const person = { id: PERSON, name: "Ann Example", email: "leak", reports: [{ id: PAPER, date: "2026-12-01", lab: "Made-up Lab", lines: [{ ...line("Glucose", "104", "mg/dL", 65, 99), by: "leak" }] }, { id: "leak", date: "2026-12-01", lines: [] }] };
  it("keeps the known fields only", () => {
    expect(shapePeopleLabs({ people: [{ id: PERSON, name: "Ann Example", reports: 2, tests: 9, outside: 1, lastOn: "2026-12-01", results: "leak" }, { id: "leak", name: "x" }] })).toEqual({ people: [{ id: PERSON, name: "Ann Example", reports: 2, tests: 9, outside: 1, lastOn: "2026-12-01" }] });
    expect(JSON.stringify(shapePersonLabs(person, PERSON))).not.toContain("leak");
    expect(() => shapePersonLabs({ ...person, id: "003WK000000OTHERAA" }, PERSON)).toThrow();
  });
  it("logs whose it was at each look, a refused one too, and never a result", async () => {
    let no = false;
    const ck = await signIn((u) => (no ? json({ error: "forbidden" }, 403) : json(u.pathname.endsWith("/people") ? { people: [] } : person)));
    expect((await call(E(), `${APP}/api/labs`)).status).toBe(401);
    expect((await call(E(), `${APP}/api/labs`, { cookie: ck })).status).toBe(200);
    expect((await call(E(), `${APP}/api/labs/${PERSON}`, { cookie: ck })).status).toBe(200);
    no = true;
    expect((await call(E(), `${APP}/api/labs/${PERSON}`, { cookie: ck })).status).toBe(403);
    expect((await call(E(), `${APP}/api/labs/nobody`, { cookie: ck })).status).toBe(400);
    expect((await call(E(), `${APP}/api/labs?x=1`, { cookie: ck })).status).toBe(400);
    expect(asked).toHaveLength(3);
    const rows = await looks();
    expect(rows.map((r) => [r.record_id, r.outcome])).toEqual([[null, "ok"], [PERSON, "ok"], [PERSON, "denied"]]);
    expect(JSON.stringify(rows)).not.toMatch(/Glucose|104|Ann|Made-up|2026-12-01/);
  });
  it("can't be changed from the staff side, and no AI agent tool reads it", async () => {
    const ck = await signIn(() => json(person));
    for (const method of ["POST", "PUT", "DELETE"]) expect((await call(E(), `${APP}/api/labs/${PERSON}`, { cookie: ck, write: true, method, body: "{}" })).status).toBeGreaterThanOrEqual(400);
    expect(asked).toEqual([]);
    expect(agentTools).not.toMatch(/labs|dna|dog-food|handbook|feeding/i);
  });
});

describe("a food by its barcode", () => {
  const food = (cookie: string, body: unknown) => call(E(), `${APP}/api/dog-food`, { cookie, write: true, method: "POST", body: JSON.stringify(body) });
  it("asks Open Pet Food Facts for the number and nothing else, once", async () => {
    const ck = await signIn(() => json({ product: { product_name: "Made-up Food", nutriments: {} } }));
    for (const bad of [{ code: "012345678904" }, { code: "4006381333931", dog: "Ranger" }, {}, { code: 5 }]) expect((await food(ck, bad)).status).toBe(400);
    expect(asked).toEqual([]);
    expect(await (await food(ck, { code: "4006381333931" })).json()).toMatchObject({ food: { name: "Made-up Food" } });
    expect((await food(ck, { code: "4006381333931" })).status).toBe(200);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toMatch(/^https:\/\/world\.openpetfoodfacts\.org\/api\/v2\/product\/4006381333931\.json\?fields=[a-z_,]+$/);
    expect(Object.keys(asked[0].headers).sort()).toEqual(["accept", "user-agent"]);
    expect(JSON.stringify(asked[0])).not.toMatch(/wcf|warrior|Pat|@/i);
  });
  it("says not found, busy and out of order apart", async () => {
    let status = 404;
    const ck = await signIn(() => json({}, status));
    expect(await (await food(ck, { code: "96385074" })).json()).toEqual({ food: null });
    status = 429;
    expect(await (await food(ck, { code: "036000291452" })).json()).toEqual({ error: "food_busy" });
    status = 500;
    expect(await (await food(ck, { code: "036000291452" })).json()).toEqual({ error: "food_unavailable" });
  });
});

describe("sample data, on localhost", () => {
  it("a member adds a blood test and takes it off, and staff read the made-up people", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    type R = { reports: { ref: string; date: string; lines: LabLine[] }[] };
    const send = async (path: string, b: unknown) => (await call(e, `${LOCAL}/api/member/labs${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) })).json<R>();
    const first = await (await call(e, `${LOCAL}/api/member/labs`, { cookie })).json<R>();
    const more = await send("", { date: "2026-12-15", lab: null, lines: [line("Iron", "90", "µg/dL", 50, 150)] });
    expect(more.reports.length).toBe(first.reports.length + 1);
    expect((await send("/remove", { report: more.reports.find((r) => r.date === "2026-12-15")!.ref })).reports.length).toBe(first.reports.length);
    const staff = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const all = await (await call(e, `${LOCAL}/api/labs`, { cookie: staff })).json<{ people: { id: string }[] }>();
    expect(all.people.length).toBeGreaterThan(1);
    expect((await call(e, `${LOCAL}/api/labs/${all.people[0].id}`, { cookie: staff })).status).toBe(200);
  });
});
