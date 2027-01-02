// The facts grant forms ask for (worker/grant-answers.ts, grant-facts.ts). Salesforce (WCF_AppGrantAnswers) decides who gets them; these tests check what the Worker
// refuses, passes on and logs, and what the page makes of an answer. Every answer here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GRANT_MAX, GRANT_PARTS, GRANT_QUESTIONS, allAsText, bestOf, copied, holdsPrivate, isAnswerKey, isConfirmed, isGap, isOwn, keepFigures, needsCheck, readFigures, rowsOf, toConfirm, yearsShown, type GrantAnswer, type GrantAnswerList,
} from "../src/lib/grant-answers";
import { FED_BY, differences, liveAnswers, liveParts, yearFigures, type GrantFacts, type LiveData } from "../src/lib/grant-live";
import { cleanAnswer } from "../worker/grant-answers";
import { sampleAnswers } from "../worker/grant-answers-sample";
import { allResults, changeWords, gained, gapWords, isMeasured, methodWords, resultsWords, rowWords, shortWords, toBest, type Measured, type ProgramResultsPage, type ResultRow } from "../src/lib/grant-results";
import { cleanFacts, cleanProgramResults, cleanReturns, sampleFacts, sampleProgramResults, sampleReturns } from "../worker/grant-facts";
import { resultsPdf } from "../worker/grant-results-pdf";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/grant-answers`;
const ID = "a3CWK000001GRNTCAA", NEXT = "a3CWK000001GRNUCAA", KEY = "press-0000000000000001", TODAY = "2026-12-31";

const THIS_YEAR = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()).slice(0, 4));

const row = (over: Record<string, unknown> = {}) => ({
  id: ID, key: "focus", part: "org", question: "Fields it works in", answer: "To walk.\nTogether.", short: "To walk.", source: "Sample website", asOf: "2026-12-01", note: "A made-up note.", check: false, confirmed: true,
  changedOn: "2026-12-30T14:00:00.000Z", changedBy: "Sam Staff", saveKey: "leak-me", ...over,
});
const SAVE = { key: "focus", part: "org", question: "Fields it works in", answer: "To walk.", short: null, source: "Sample website", asOf: "2026-12-01", note: null, check: false, confirmed: false, seen: ID };
const FIGURES = { revenue: 1000, programs: 700, fundraising: 100, admin: 100, employees: null };

/** What Salesforce counts, with things in it that must never be passed on. */
const COUNT = { asOf: "x", people: { served: 60, states: 4 }, resiliency: { finished: 20 }, serviceDog: { placements: 3 }, community: { signups: 9 } };
const FACTS = {
  asOf: "2026-12-31T20:00:00.000Z",
  counts: [{ ...COUNT, period: "ytd", veterans: 3 }, { ...COUNT, period: "last-year", veterans: 44, names: ["leak-me"] }, { ...COUNT, period: "all", veterans: 90 }], people: ["leak-me"],
  results: {
    people: 40, started: 55, withDog: 12, start: "2026-03", end: "2026-12", weeks: 17, scores: ["leak-me"],
    areas: [
      { key: "wellbeing", n: 38, improved: 60, start: 40, latest: 52.5 }, { key: "ptsd", n: 40, improved: 70, start: 41.5, latest: 30.2, who: "leak-me" }, { key: "secret", n: 40, improved: 1, start: 1, latest: 1 },
      { key: "anxiety", n: 4, improved: 50, start: 10, latest: 5 }, { key: "regulation", n: 40, improved: 50, start: 7, latest: 5 }, { key: "resilience", n: 40, improved: 50, start: 20 },
    ],
  },
};

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, measured = true, roles = ["WCF_Development"];
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null; measured = true; roles = ["WCF_Development"];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (url === `${SFHOST}/services/apexrest/wcfapp/v1/me`) return json({ track: null, roles, flags: false });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1), body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    asked.push({ method: init?.method ?? "GET", path, body });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "list") return json({ answers: [row(), row({ key: "Made Up" }), row({ key: "mission", part: "work" }), row({ key: "own-press-0000000009", part: "secrets" }), row({ key: "area", part: "work" }), row({ key: "year.2025", part: "money", answer: "{\"revenue\":\"lots\"}" }), { id: "odd" }] });
    if (path === "now") return json(FACTS);
    if (path === "results") return json({ asOf: FACTS.asOf, results: measured ? FACTS.results : null, people: ["leak-me"] });
    if (path.startsWith("earlier")) return json({ answers: [row({ answer: "To stroll." })] });
    return json(path === "off" ? { ok: true } : { answer: row({ ...body, id: NEXT, saveKey: "leak-me" }) });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/grant-answers${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'grant_answer.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading", () => {
  it("passes on the fields it knows, drops a row it can't read, and never shows figures that aren't", async () => {
    const r = await call(live, `${BASE}/api/grant-answers`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as GrantAnswerList;
    expect(asked).toEqual([{ method: "GET", path: "list", body: null }]);
    // A question that came off the list is left out, and one that moved shows in the part it has now.
    expect(d.answers.map((a) => `${a.part} ${a.key}`)).toEqual(["org focus", "org area", "money year.2025"]);
    expect(d.answers[0]).toMatchObject({ id: ID, answer: "To walk.\nTogether.", source: "Sample website", asOf: "2026-12-01", check: false });
    expect(d.answers[2].answer).toBeNull();
    expect(text).not.toContain("leak-me");
  });
  it("gives the earlier versions of one", async () => {
    const r = await call(live, `${BASE}/api/grant-answers/earlier/focus`, { cookie: await signIn() });
    expect(asked[0].path).toBe("earlier?key=focus");
    expect((await r.json<GrantAnswerList>()).answers[0].answer).toBe("To stroll.");
  });
  it("needs a staff sign-in, and is refused when Salesforce says this isn't the Development role", async () => {
    for (const p of ["", "/now", "/results", "/results/pdf", "/returns", "/earlier/focus"]) expect((await call(live, `${BASE}/api/grant-answers${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    for (const p of ["", "/now", "/results", "/results/pdf", "/earlier/focus"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "grant_answer.save", outcome: "denied" });
  });
  it("refuses an odd address before Salesforce is asked", async () => {
    const cookie = await signIn();
    for (const p of ["?all=1", "/now?x=1", "/results?who=1", "/results/pdf?x=1", "/returns?ein=1", "/earlier/nope", "/earlier/focus?x=1"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status, p).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("saving", () => {
  it("adds a version, and logs the record and the step only", async () => {
    const r = await send("", SAVE);
    expect(r).toMatchObject({ status: 200, body: { answer: { id: NEXT, answer: "To walk." } } });
    expect(asked[0]).toMatchObject({ method: "POST", path: "save", body: { ...SAVE, press: KEY } });
    const l = await log();
    expect(l[0]).toMatchObject({ action: "grant_answer.save", outcome: "ok", record_id: NEXT });
    for (const word of ["To walk", "Sample website", "focus"]) expect(JSON.stringify(l)).not.toContain(word);
    expect(JSON.stringify(r.body)).not.toContain("leak-me");
  });
  it("gives a new question a name of its own, the same one when a press is sent twice", async () => {
    const own = { ...SAVE, key: null, seen: null, question: "Do you feed people?" };
    await send("", own);
    await send("", own);
    expect(isOwn(String(asked[0].body!.key))).toBe(true);
    expect(asked[1].body!.key).toBe(asked[0].body!.key);
    expect(asked[0].body!.question).toBe("Do you feed people?");
  });
  it("takes only a question someone added off the list", async () => {
    expect((await send("/off", { key: "own-press-0000000001", seen: ID })).status).toBe(200);
    expect(asked).toEqual([{ method: "POST", path: "off", body: { key: "own-press-0000000001", seen: ID } }]);
    for (const b of [{ key: "focus", seen: ID }, { key: "own-press-0000000001" }, { key: "own-press-0000000001", seen: ID, all: true }]) expect((await send("/off", b)).status).toBe(400);
    expect(asked).toHaveLength(1);
  });
  it("refuses what it doesn't know before Salesforce is asked", async () => {
    expect((await send("", SAVE, { key: null })).status).toBe(400);
    expect((await send("", SAVE, { write: false })).status).toBe(403);
    for (const over of [{ key: "nope" }, { key: "mission" }, { part: "contact" }, { seen: "x" }, { key: null }, { check: "yes" }, { confirmed: "yes" }, { confirmed: true, check: true }, { confirmed: true, answer: null }, { part: "each" }, { owner: USER }, { answer: "x".repeat(GRANT_MAX.text + 1) }]) expect((await send("", { ...SAVE, ...over })).status, JSON.stringify(over)).toBe(400);
    expect(asked).toEqual([]);
  });
  it("says so when someone else changed the answer since", async () => {
    refuse = [409, "changed"];
    expect(await send("", SAVE)).toEqual({ status: 409, body: { error: "answer_changed" } });
    expect((await log())[0]).toMatchObject({ outcome: "error", record_id: ID });
  });
  it("never keeps an answer without its source and its day", () => {
    const go = (over: Record<string, unknown>) => cleanAnswer({ ...SAVE, ...over }, TODAY);
    expect(go({})).toHaveProperty("ok");
    expect(go({ source: null })).toEqual({ error: "source_needed" });
    expect(go({ asOf: null })).toEqual({ error: "source_needed" });
    expect(go({ asOf: "2027-01-01" })).toEqual({ error: "bad_date" });
    expect(go({ asOf: "2026-02-30" })).toEqual({ error: "bad_date" });
    // What is known about a gap can be kept without an answer.
    expect(go({ answer: null, source: null, asOf: null, note: "Two papers disagree." })).toMatchObject({ ok: { answer: null, short: null, note: "Two papers disagree." } });
    expect(go({ key: "exempt-on", part: "org", answer: "soon" })).toEqual({ error: "bad_date" });
    // A question from the list keeps the list's own words.
    expect(go({ question: "Something else" })).toMatchObject({ ok: { question: "Fields it works in" } });
  });
  it("keeps a year's figures as whole numbers, and leaves a blank line blank", () => {
    const go = (answer: string, key = "year.2025") => cleanAnswer({ ...SAVE, key, part: "money", question: "x", answer }, TODAY);
    expect(go(JSON.stringify(FIGURES))).toMatchObject({ ok: { question: "Figures for 2025", answer: "{\"revenue\":1000,\"programs\":700,\"fundraising\":100,\"admin\":100}" } });
    for (const bad of ["1000", "{}", "{\"revenue\":-1}", "{\"revenue\":1.5}", "{\"revenue\":\"1000\"}", "{\"other\":1}"]) expect(go(bad), bad).toEqual({ error: "bad_figures" });
    expect(go(JSON.stringify(FIGURES), "year.2027")).toEqual({ error: "bad_figures" });
  });
  it("never keeps a sign-in, a Social Security number or a bank account", async () => {
    for (const t of ["Password: abc123", "SSN 123-45-6789", "Account number: 12345678", "routing 021000021"]) {
      expect(holdsPrivate(t), t).toBe(true);
      expect(await send("", { ...SAVE, note: t })).toEqual({ status: 400, body: { error: "no_private" } });
    }
    for (const t of ["00-0000000", "555-010-0100", "Our account of the year 2025.", "12 Sample Trail, Sampleton, VT 00000-1234", null]) expect(holdsPrivate(t), String(t)).toBe(false);
    expect(asked).toEqual([]);
  });
});

describe("what staff see", () => {
  const a = (over: Partial<GrantAnswer>) => ({ ...row(), saveKey: undefined, ...over }) as GrantAnswer;
  it("lists every question once, and what people added after them", () => {
    expect(new Set(GRANT_QUESTIONS.map((q) => q.key)).size).toBe(GRANT_QUESTIONS.length);
    for (const q of GRANT_QUESTIONS) expect(isAnswerKey(q.key) && q.key.length <= GRANT_MAX.key && GRANT_PARTS.some((p) => p.key === q.part), q.key).toBe(true);
    const rows = rowsOf([a({}), a({ key: "own-press-0000000001", question: "Do you feed people?" }), a({ key: "year.2025", part: "money" })]);
    expect(rows).toHaveLength(GRANT_QUESTIONS.length + 1);
    expect(rows.at(-1)).toMatchObject({ label: "Do you feed people?", own: true });
    expect(rows.filter((r) => r.a).map((r) => r.key)).toEqual(["focus", "own-press-0000000001"]);
  });
  it("copies a day the way forms want it, and everything else as written", () => {
    expect(copied("date", "2019-03-04")).toBe("03/04/2019");
    expect(copied("line", "2019-03-04")).toBe("2019-03-04");
    expect(copied("text", "One.\n\nTwo.")).toBe("One.\n\nTwo.");
  });
  it("asks about a typed answer again after half a year, unless it never changes", () => {
    const on = (day: string, over: Partial<GrantAnswer> = {}) => isConfirmed(a({ changedOn: `${day}T14:00:00.000Z`, ...over }), TODAY);
    expect([on("2026-07-02"), on("2026-06-01"), on("2026-06-01", { key: "ein" }), on("2024-06-01", { key: "year.2023" }), on(TODAY, { confirmed: false })]).toEqual([true, false, true, true, false]);
    const [name, checked] = rowsOf([a({ key: "legal-name", part: "org", confirmed: false }), a({ key: "ein", part: "org", confirmed: false, check: true })]);
    expect([needsCheck(name), toConfirm(name, TODAY), isGap(name)]).toEqual([false, true, false]);
    // One that has to be checked is in that list only.
    expect([needsCheck(checked), toConfirm(checked, TODAY)]).toEqual([true, false]);
  });
  it("asks only what the one template form asks that fits any form", () => {
    expect(GRANT_PARTS.map((p) => p.key)).toEqual(["org", "contact", "results", "money"]);
    expect(GRANT_QUESTIONS.map((x) => x.key)).toEqual([
      "legal-name", "ein", "tax-status", "exempt-on", "area", "focus",
      "contact-name", "contact-title", "award-to", "phone", "email", "website", "street", "suite", "city", "state", "zip", "mail-address",
      "served", "outcomes", "paper-990", "paper-statements", "related",
    ]);
    // Never about one application.
    for (const k of ["need", "use", "goals", "ask", "cost", "pledged", "sustain", "else"]) expect(isAnswerKey(k), k).toBe(false);
    expect(rowsOf([]).every(isGap)).toBe(true);
  });
  it("shows the last full year and the newest years with figures", () => {
    expect(yearsShown(TODAY, [])).toEqual([2025]);
    expect(yearsShown(TODAY, [2020, 2021, 2022, 2023, 2024, 2026])).toEqual([2025, 2024, 2023, 2022]);
    const f = readFigures(keepFigures(FIGURES))!;
    expect(f).toEqual(FIGURES);
    // Figures from before the page had fewer lines still read.
    expect(readFigures(JSON.stringify({ ...FIGURES, gifts: 600, net: -50 }))).toEqual(FIGURES);
  });
  it("copies everything at once, and says what has to be checked first", () => {
    const rows = rowsOf([a({}), a({ key: "ein", part: "org", answer: "00-0000000", check: true }), a({ key: "phone", part: "contact", answer: null })]);
    const all = allAsText(rows, [{ year: 2025, f: readFigures(keepFigures(FIGURES)), check: false }, { year: 2024, f: null, check: true }]);
    expect(all).toBe("THE ORGANIZATION\n\nTax ID (EIN) (check first)\n00-0000000\n\nFields it works in\nTo walk.\nTogether.\n\n\nMONEY\n\nFigures for 2025\n"
      + "Total revenue: $1,000\nProgram costs: $700\nFundraising costs: $100\nAdministration costs: $100");
    expect(all).not.toContain("made-up note");
  });
});

describe("what updates by itself", () => {
  const a = (over: Partial<GrantAnswer>) => ({ ...row(), saveKey: undefined, ...over }) as GrantAnswer;
  const NONE: LiveData = { facts: null, returns: null }, TWENTY6 = `${THIS_YEAR}-12-31`;
  const facts = (over: Record<string, unknown> = {}): GrantFacts => cleanFacts({ ...FACTS, ...over }, TWENTY6);

  it("passes on totals only, and drops a group that is too small", async () => {
    const r = await call(live, `${BASE}/api/grant-answers/now`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as GrantFacts;
    expect(asked).toEqual([{ method: "GET", path: "now", body: null }]);
    expect(text).not.toContain("leak-me");
    expect(d.counts!.ytd.veterans).toBeNull();
    expect(d.counts!["last-year"]).toMatchObject({ veterans: 44, veteransAtLeast: null, people: { served: 60, states: 4 } });
    expect(d.results!.areas.map((x) => x.key)).toEqual(["ptsd", "wellbeing"]);
    expect(await log()).toEqual([]);
  });
  it("keeps the rest when Salesforce couldn't count one part", () => {
    expect(Object.keys(liveAnswers({ ...NONE, facts: facts({ counts: null }) }, TWENTY6))).toEqual(["outcomes"]);
    expect(Object.keys(liveAnswers({ ...NONE, facts: facts({ results: null }) }, TWENTY6))).toEqual(["served"]);
  });
  it("says each count in words, with where it comes from", () => {
    const l = liveAnswers({ ...NONE, facts: facts() }, TWENTY6);
    expect(l.served).toMatchObject({ answer: "44", day: TWENTY6, note: `60 people were served in ${THIS_YEAR - 1} in all. The others are first responders, or have no branch on their record.` });
    expect(l.outcomes!.answer).toBe(shortWords(facts().results as Measured));
  });
  it("says how many at least when only the others are too few to count, and never both", () => {
    const counts = (last: Record<string, unknown>) => facts({ counts: FACTS.counts.map((c) => (c.period === "last-year" ? { ...c, ...last } : c)) });
    const least = counts({ veterans: null, veteransAtLeast: 56 }), l = liveAnswers({ ...NONE, facts: least }, TWENTY6);
    expect(least.counts!["last-year"]).toMatchObject({ veterans: null, veteransAtLeast: 56 });
    expect(l.served!.answer).toBe("At least 56");
    expect(l.served!.note).toBe(`60 people were served in ${THIS_YEAR - 1} in all. Fewer than 5 of them have no military branch on their record. The exact number could point to someone, so it isn't said.`);
    expect(counts({ veterans: 44, veteransAtLeast: 40 }).counts!["last-year"].veteransAtLeast).toBeNull();
    for (const odd of [4, 0, -1, 7.5, "56", undefined]) expect(liveAnswers({ ...NONE, facts: counts({ veterans: null, veteransAtLeast: odd }) }, TWENTY6).served, String(odd)).toBeUndefined();
  });
  it("links the public tax returns without naming years, because their list of figures runs behind the returns", () => {
    const l = liveAnswers({ ...NONE, returns: { page: "https://x.example", returns: [{ year: 2024, revenue: 800 }] } }, TWENTY6);
    expect(l["paper-990"]!.answer).toBe("The tax returns (Form 990) can be read at https://x.example");
    expect(liveAnswers({ ...NONE, returns: { page: "https://x.example", returns: [] } }, TWENTY6)).toEqual({});
  });
  it("shows what someone typed too, and never as a gap while it is still counting", () => {
    const typed = [a({ key: "served", part: "results", answer: "About 40" })], rows = rowsOf(typed, liveParts(typed, { ...NONE, facts: facts() }, ["returns"], TODAY));
    const by = (k: string) => rows.find((r) => r.key === k)!;
    expect([by("served").a!.answer, bestOf(by("served"))]).toEqual(["About 40", "44"]);
    expect([by("paper-990").waiting, isGap(by("paper-990")), isGap(by("related"))]).toEqual([true, false, true]);
    for (const k of Object.values(FED_BY).flat()) expect(isAnswerKey(k), k).toBe(true);
  });
  it("says where the typed revenue and the public return differ, and picks neither", () => {
    const year = a({ key: "year.2025", part: "money", answer: JSON.stringify({ revenue: 1000, programs: 700 }) }), near = a({ key: "year.2024", part: "money", answer: JSON.stringify({ revenue: 801 }) });
    const returns = { page: "https://x.example", returns: [{ year: 2025, revenue: 1200 }, { year: 2024, revenue: 800 }] };
    expect(differences([year, near], returns)).toEqual({ "year.2025": ["Total revenue: $1,000 here, $1,200 on the public copy of the return."] });
    expect(differences([], returns)).toEqual({});
    // What nobody typed comes from the public copy, and what someone typed stays.
    expect(yearFigures(year, returns.returns[0])).toMatchObject({ fromPublic: false, f: { revenue: 1000, programs: 700, admin: null } });
    expect(yearFigures(a({ key: "year.2025", answer: JSON.stringify({ programs: 700 }) }), returns.returns[0])).toMatchObject({ fromPublic: false, f: { revenue: 1200, programs: 700 } });
    expect(yearFigures(undefined, returns.returns[0])).toMatchObject({ fromPublic: true, f: { revenue: 1200, employees: null } });
    expect(yearFigures(undefined, undefined)).toEqual({ f: null, fromPublic: false });
  });
  it("reads WCF's own public tax returns, and nobody else's", () => {
    const f = (over: Record<string, unknown> = {}) => ({ tax_prd_yr: 2024, totrevenue: 1000, totfuncexpns: 800, ...over });
    const raw = { organization: { ein: 814094917, name: "x" }, filings_with_data: [f(), f({ totrevenue: 1 }), f({ tax_prd_yr: 2023, totrevenue: "lots" }), f({ tax_prd_yr: "2022" })] };
    expect(cleanReturns(raw)).toEqual({ page: "https://projects.propublica.org/nonprofits/organizations/814094917", returns: [{ year: 2024, revenue: 1000 }, { year: 2023, revenue: null }] });
    expect(cleanReturns({ ...raw, organization: { ein: 123456789 } })).toBeNull();
  });
  it("gives the public returns only to the Development role, like everything else on the page", async () => {
    roles = ["WCF_Super_Admin"];
    expect((await call(live, `${BASE}/api/grant-answers/returns`, { cookie: await signIn() })).status).toBe(403);
  });

  it("says the public returns couldn't be read, and doesn't ask again for a while", async () => {
    const cookie = await signIn(), before = vi.mocked(globalThis.fetch).getMockImplementation()!;
    let tries = 0;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (!String(input instanceof Request ? input.url : input).startsWith("https://projects.propublica.org/")) return before(input, init);
      tries++;
      return new Response("busy", { status: 503 });
    });
    for (let i = 0; i < 2; i++) {
      const r = await call(live, `${BASE}/api/grant-answers/returns`, { cookie });
      expect([r.status, await r.json()]).toEqual([502, { error: "returns_unavailable" }]);
    }
    expect(tries).toBe(1);
  });
});

describe("the Resiliency Program's results", () => {
  const r = cleanProgramResults(FACTS, TODAY, false).results as Measured, row2 = (over: Partial<ResultRow> = {}): ResultRow => ({ key: "ptsd", n: 40, start: 41.5, latest: 30.2, improved: 70, ...over });
  /** The words of a PDF, one line for each piece of text. */
  const wordsOf = (b: Uint8Array) => [...new TextDecoder("latin1").decode(b).matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => new TextDecoder("windows-1252").decode(new Uint8Array(m[1].match(/../g)!.map((x) => parseInt(x, 16))))).join("\n");

  it("passes on group figures only, in the website's order, and drops what is too small or off its scale", async () => {
    const res = await call(live, `${BASE}/api/grant-answers/results`, { cookie: await signIn() }), text = await res.text(), d = JSON.parse(text) as ProgramResultsPage;
    expect(asked).toEqual([{ method: "GET", path: "results", body: null }]);
    expect(text).not.toContain("leak-me");
    expect(d.results).toEqual({
      people: 40, started: 55, withDog: 12, start: "2026-03", end: "2026-12", weeks: 17,
      areas: [{ key: "ptsd", n: 40, start: 41.5, latest: 30.2, improved: 70 }, { key: "wellbeing", n: 38, start: 40, latest: 52.5, improved: 60 }],
    });
    expect(await log()).toEqual([]);
    // Everyone but a few has a dog: the number would say how few don't.
    for (const withDog of [4, 37, 40]) expect(cleanProgramResults({ results: { ...FACTS.results, withDog } }, TODAY, false).results!.withDog, String(withDog)).toBeNull();
    expect(cleanProgramResults({ results: { ...FACTS.results, people: 4, start: "2026-03-04", weeks: 0 } }, TODAY, false).results).toMatchObject({ people: null, withDog: null, start: null, weeks: null });
  });
  it("says what got worse like what got better, whichever way a questionnaire counts", () => {
    expect([changeWords(row2()), changeWords(row2({ latest: 42.5 })), changeWords(row2({ latest: 41.5 })), changeWords(row2({ key: "support", start: 4.1, latest: 3.85 }))])
      .toEqual(["11.3 points better", "1 point worse", "No change", "0.25 points worse"]);
    expect([gained(row2()), gained(row2({ key: "wellbeing", start: 40, latest: 52.5 }))]).toEqual([11.3, 12.5]);
    expect([toBest("ptsd", 0), toBest("ptsd", 80), toBest("regulation", 90), toBest("support", 7)]).toEqual([1, 0, 0, 1]);
    expect(rowWords(row2({ latest: 44, improved: 30 }))).toBe("PTSD symptoms, PCL-5: 30% of 40 people improved. Average 41.5 at intake and 44 at the latest check-in (0 to 80, lower is better).");
  });
  it("gives every area in the short version too, and says what the numbers don't show", () => {
    expect(shortWords(r)).toBe("40 people in the Resiliency Program answered the same questionnaires at intake and again later. Of those who answered each one both times, 70% improved on PTSD symptoms and 60% on overall well-being.");
    const { how, limits } = methodWords(r);
    expect(how).toContain("For half of the people, about 4 months or more lay between the two.");
    for (const part of ["not a clinical trial", "no comparison group", "55 people answered at intake", "12 of the 40 people also have a service dog", "not medical or mental health care"]) expect(limits).toContain(part);
    expect([gapWords(1), gapWords(7), gapWords(26)]).toEqual(["about 1 week", "about 7 weeks", "about 6 months"]);
    expect(resultsWords(r)).toBe("40 people in the Resiliency Program answered the same questionnaires at intake and again at a later check-in, between March 2026 and December 2026.\n"
      + "PTSD symptoms, PCL-5: 70% improved. Average 41.5 at intake and 30.2 at the latest check-in (0 to 80, lower is better).\n"
      + "Well-being, WHO-5: 60% of 38 people improved. Average 40 at intake and 52.5 at the latest check-in (0 to 100, higher is better).");
    const all = allResults(r, "December 31, 2026");
    for (const part of [resultsWords(r), how, limits, "PTSD Checklist for DSM-5 (PCL-5)", "https://warriorschoice.org/resiliency-program-results/"]) expect(all).toContain(part);
    // Nothing is said about what isn't known.
    const bare = { ...r, started: null, withDog: null, start: null, end: null, weeks: null };
    expect(allResults(bare, TODAY)).not.toMatch(/null|undefined|NaN|service dog|between/);
  });
  it("makes one page to attach, with the same numbers and the same limits", async () => {
    const res = await call(live, `${BASE}/api/grant-answers/results/pdf`, { cookie: await signIn() });
    expect([res.status, res.headers.get("content-type"), res.headers.get("content-disposition")]).toEqual([200, "application/pdf", "attachment; filename=\"WCF-Resiliency-Program-results.pdf\""]);
    const words = wordsOf(new Uint8Array(await res.arrayBuffer()));
    for (const part of ["Resiliency Program results", "PTSD symptoms", "41.5", "30.2", "11.3 better", "70%", "What the numbers don\u2019t show", "Page 1 of 1"]) expect(words).toContain(part);
    expect(words).not.toMatch(/leak-me|TEST COPY/);
    // The most it can hold: all eight areas, on the test site.
    const most = sampleProgramResults(TODAY).results as Measured, test = wordsOf(resultsPdf(most, TODAY, true));
    expect(most.areas).toHaveLength(8);
    expect(test).toContain("Page 1 of 1");
    expect(test).toContain("TEST COPY");
  });
  it("makes no page when there is nothing to show", async () => {
    measured = false;
    const cookie = await signIn();
    expect(await (await call(live, `${BASE}/api/grant-answers/results`, { cookie })).json()).toMatchObject({ results: null });
    expect((await call(live, `${BASE}/api/grant-answers/results/pdf`, { cookie })).status).toBe(404);
    expect([isMeasured(null), isMeasured({ ...r, people: null }), isMeasured({ ...r, areas: [] }), isMeasured(r)]).toEqual([false, false, false, true]);
  });
});

describe("the sample data", () => {
  it("is a walking club's, and nothing in it is WCF's", () => {
    const all = JSON.stringify(sampleAnswers().answers.map((x) => [x.answer, x.short, x.source, x.note]));
    expect(all).toContain("Walking Club");
    const counted = liveAnswers({ facts: sampleFacts(TODAY), returns: sampleReturns(TODAY) }, TODAY);
    expect(Object.keys(counted)).toEqual(["served", "outcomes", "paper-990"]);
    expect(JSON.stringify(sampleReturns(TODAY))).not.toMatch(/propublica|4094917/);
    expect(all).not.toMatch(/warriors? choice|\bWCF\b|warriorschoice|veteran|\d{2}-(?!0{7})\d{7}/i);
  });
  it("saves a version, keeps the earlier one, and refuses a page that is out of date", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const get = async (path = "") => (await (await call(e, `${LOCAL}/api/grant-answers${path}`, { cookie })).json<GrantAnswerList>()).answers;
    const post = (body: unknown, key: string, path = "") => call(e, `${LOCAL}/api/grant-answers${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) });
    const was = (await get()).find((x) => x.key === "focus")!, body = { ...SAVE, answer: "To walk further.", seen: was.id };
    const first = await (await post(body, "press-0000000000000021")).json<{ answer: GrantAnswer }>();
    expect((await (await post(body, "press-0000000000000021")).json<{ answer: GrantAnswer }>()).answer.id).toBe(first.answer.id);
    expect((await get()).filter((x) => x.key === "focus").map((x) => x.answer)).toEqual(["To walk further."]);
    expect((await get("/earlier/focus")).map((x) => x.id)).toEqual([was.id]);
    expect((await post(body, "press-0000000000000022")).status).toBe(409);
    const own = (await get()).find((x) => isOwn(x.key))!;
    expect((await post({ key: own.key, seen: own.id }, "press-0000000000000023", "/off")).status).toBe(200);
    expect((await get()).some((x) => x.key === own.key)).toBe(false);
  });
});
