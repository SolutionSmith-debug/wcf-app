// The facts grant forms ask for (worker/grant-answers.ts, grant-facts.ts). Salesforce (WCF_AppGrantAnswers) decides who gets them; these tests check what the Worker
// refuses, passes on and logs, and what the page makes of an answer. Every answer here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GRANT_MAX, GRANT_PARTS, GRANT_QUESTIONS, allAsText, bestOf, copied, holdsPrivate, isAnswerKey, isConfirmed, isGap, isOwn, keepFigures, needsCheck, programShare, readFigures, rowsOf, toConfirm, yearsShown, type GrantAnswer, type GrantAnswerList,
} from "../src/lib/grant-answers";
import { FED_BY, differences, liveAnswers, liveParts, yearFigures, type GrantFacts, type LiveData } from "../src/lib/grant-live";
import type { Received } from "../src/lib/finance";
import { cleanAnswer } from "../worker/grant-answers";
import { sampleAnswers } from "../worker/grant-answers-sample";
import { cleanFacts, cleanReturns, sampleFacts, sampleReturns } from "../worker/grant-facts";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/grant-answers`;
const ID = "a3CWK000001GRNTCAA", NEXT = "a3CWK000001GRNUCAA", KEY = "press-0000000000000001", TODAY = "2026-12-31";

const THIS_YEAR = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()).slice(0, 4));

const row = (over: Record<string, unknown> = {}) => ({
  id: ID, key: "mission", part: "work", question: "Mission", answer: "To walk.\nTogether.", short: "To walk.", source: "Sample website", asOf: "2026-12-01", note: "A made-up note.", check: false, confirmed: true,
  changedOn: "2026-12-30T14:00:00.000Z", changedBy: "Sam Staff", saveKey: "leak-me", ...over,
});
const SAVE = { key: "mission", part: "work", question: "Mission", answer: "To walk.", short: null, source: "Sample website", asOf: "2026-12-01", note: null, check: false, confirmed: false, seen: ID };
const FIGURES = { revenue: 1000, gifts: 600, spent: 900, programs: 700, admin: 100, fundraising: 100, net: -50, employees: null };

/** What Salesforce counts, with things in it that must never be passed on. */
const COUNT = { asOf: "x", people: { served: 60, states: 4 }, resiliency: { finished: 20 }, serviceDog: { placements: 3 }, community: { signups: 9 } };
const FACTS = {
  asOf: "2026-12-31T20:00:00.000Z",
  people: {
    counts: [{ ...COUNT, period: "ytd", veterans: 3 }, { ...COUNT, period: "last-year", veterans: 44, names: ["leak-me"] }, { ...COUNT, period: "all", veterans: 90 }], served: 120, people: ["leak-me"],
    branch: { known: 100, groups: [{ name: "Marines", n: 30 }, { name: "Army", n: 60, id: "leak-me" }, { name: "Others", n: 10 }] }, gender: { known: 100, groups: [{ name: "Female", n: 4 }, { name: "Male", n: 96 }] }, age: null,
  },
  volunteers: [{ year: THIS_YEAR, people: 1, hours: 2.5 }, { year: THIS_YEAR - 1, people: 12, hours: 1300 }, { year: 1999, people: 1, hours: 1 }],
  board: [{ name: "Ada Q. Sample", office: "Treasurer", email: "leak-me" }, { name: "Ben Sample", office: null }],
  results: { people: 40, scores: ["leak-me"], areas: [{ key: "ptsd", n: 40, improved: 70, start: 41.5 }, { key: "secret", n: 40, improved: 1 }, { key: "anxiety", n: 4, improved: 50 }] },
};

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1), body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    asked.push({ method: init?.method ?? "GET", path, body });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "list") return json({ answers: [row(), row({ key: "Made Up" }), row({ part: "secrets" }), row({ key: "year.2025", part: "money", answer: "{\"revenue\":\"lots\"}" }), { id: "odd" }] });
    if (path === "now") return json(FACTS);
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
    expect(d.answers.map((a) => a.key)).toEqual(["mission", "year.2025"]);
    expect(d.answers[0]).toMatchObject({ id: ID, answer: "To walk.\nTogether.", source: "Sample website", asOf: "2026-12-01", check: false });
    expect(d.answers[1].answer).toBeNull();
    expect(text).not.toContain("leak-me");
  });
  it("gives the earlier versions of one", async () => {
    const r = await call(live, `${BASE}/api/grant-answers/earlier/mission`, { cookie: await signIn() });
    expect(asked[0].path).toBe("earlier?key=mission");
    expect((await r.json<GrantAnswerList>()).answers[0].answer).toBe("To stroll.");
  });
  it("needs a staff sign-in, and is refused when Salesforce says this isn't the Development role", async () => {
    for (const p of ["", "/now", "/returns", "/earlier/mission"]) expect((await call(live, `${BASE}/api/grant-answers${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    for (const p of ["", "/now", "/earlier/mission"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "grant_answer.save", outcome: "denied" });
  });
  it("refuses an odd address before Salesforce is asked", async () => {
    const cookie = await signIn();
    for (const p of ["?all=1", "/now?x=1", "/returns?ein=1", "/earlier/nope", "/earlier/mission?x=1"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status, p).toBe(400);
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
    for (const word of ["To walk", "Sample website", "mission"]) expect(JSON.stringify(l)).not.toContain(word);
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
    for (const b of [{ key: "mission", seen: ID }, { key: "own-press-0000000001" }, { key: "own-press-0000000001", seen: ID, all: true }]) expect((await send("/off", b)).status).toBe(400);
    expect(asked).toHaveLength(1);
  });
  it("refuses what it doesn't know before Salesforce is asked", async () => {
    expect((await send("", SAVE, { key: null })).status).toBe(400);
    expect((await send("", SAVE, { write: false })).status).toBe(403);
    for (const over of [{ key: "nope" }, { part: "org" }, { seen: "x" }, { key: null }, { check: "yes" }, { confirmed: "yes" }, { confirmed: true, check: true }, { confirmed: true, answer: null }, { part: "each" }, { owner: USER }, { answer: "x".repeat(GRANT_MAX.text + 1) }]) expect((await send("", { ...SAVE, ...over })).status, JSON.stringify(over)).toBe(400);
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
    expect(go({ question: "Something else" })).toMatchObject({ ok: { question: "Mission" } });
  });
  it("keeps a year's figures as whole numbers, and leaves a blank line blank", () => {
    const go = (answer: string, key = "year.2025") => cleanAnswer({ ...SAVE, key, part: "money", question: "x", answer }, TODAY);
    expect(go(JSON.stringify(FIGURES))).toMatchObject({ ok: { question: "Figures for 2025", answer: "{\"revenue\":1000,\"gifts\":600,\"spent\":900,\"programs\":700,\"admin\":100,\"fundraising\":100,\"net\":-50}" } });
    for (const bad of ["1000", "{}", "{\"revenue\":-1}", "{\"revenue\":1.5}", "{\"revenue\":\"1000\"}", "{\"other\":1,\"revenue\":2}"]) expect(go(bad), bad).toEqual({ error: "bad_figures" });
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
    expect(rows.filter((r) => r.a).map((r) => r.key)).toEqual(["mission", "own-press-0000000001"]);
  });
  it("copies a day the way forms want it, and everything else as written", () => {
    expect(copied("date", "2019-03-04")).toBe("03/04/2019");
    expect(copied("line", "2019-03-04")).toBe("2019-03-04");
    expect(copied("text", "One.\n\nTwo.")).toBe("One.\n\nTwo.");
  });
  it("asks about a typed answer again after half a year, unless it never changes", () => {
    const on = (day: string, over: Partial<GrantAnswer> = {}) => isConfirmed(a({ changedOn: `${day}T14:00:00.000Z`, ...over }), TODAY);
    expect([on("2026-07-02"), on("2026-06-01"), on("2026-06-01", { key: "ein" }), on("2024-06-01", { key: "year.2023" }), on(TODAY, { confirmed: false })]).toEqual([true, false, true, true, false]);
    const [name, checked] = rowsOf([a({ key: "legal-name", part: "org", confirmed: false }), a({ key: "other-names", part: "org", confirmed: false, check: true })]);
    expect([needsCheck(name), toConfirm(name, TODAY), isGap(name)]).toEqual([false, true, false]);
    // One that has to be checked is in that list only.
    expect([needsCheck(checked), toConfirm(checked, TODAY)]).toEqual([true, false]);
  });
  it("asks nothing about one application", () => {
    expect(GRANT_PARTS.map((p) => p.key)).toEqual(["org", "contact", "work", "results", "money", "people", "papers"]);
    for (const k of ["need", "use", "goals", "ask", "cost", "pledged", "sustain", "else"]) expect(isAnswerKey(k), k).toBe(false);
    expect(rowsOf([]).every(isGap)).toBe(true);
  });
  it("shows the last full year and the newest years with figures", () => {
    expect(yearsShown(TODAY, [])).toEqual([2025]);
    expect(yearsShown(TODAY, [2020, 2021, 2022, 2023, 2024, 2026])).toEqual([2025, 2024, 2023, 2022]);
    const f = readFigures(keepFigures(FIGURES))!;
    expect(f).toEqual(FIGURES);
    expect(programShare(f)).toBe(78);
    expect(programShare({ ...f, programs: null })).toBeNull();
  });
  it("copies everything at once, and says what has to be checked first", () => {
    const rows = rowsOf([a({}), a({ key: "ein", part: "org", answer: "00-0000000", check: true }), a({ key: "phone", part: "contact", answer: null })]);
    const all = allAsText(rows, [{ year: 2025, f: readFigures(keepFigures(FIGURES)), check: false }, { year: 2024, f: null, check: true }]);
    expect(all).toBe("THE ORGANIZATION\n\nTax ID (EIN) (check first)\n00-0000000\n\n\nMISSION AND PROGRAMS\n\nMission\nTo walk.\nTogether.\n\n\nMONEY\n\nFigures for 2025\n"
      + "Total revenue: $1,000\nGifts and grants received: $600\nTotal spending: $900\nProgram costs: $700\nAdministration costs: $100\nFundraising costs: $100\nNet assets at year end: -$50");
    expect(all).not.toContain("made-up note");
  });
});

describe("what updates by itself", () => {
  const a = (over: Partial<GrantAnswer>) => ({ ...row(), saveKey: undefined, ...over }) as GrantAnswer;
  const NONE: LiveData = { facts: null, returns: null, received: null, won: null }, TWENTY6 = `${THIS_YEAR}-12-31`;
  const facts = (over: Record<string, unknown> = {}): GrantFacts => cleanFacts({ ...FACTS, ...over }, TWENTY6);
  const received = (over: Partial<Received> = {}): Received => ({
    asOf: "x", today: TODAY, from: "2025-01-01", truncated: false, campaigns: [], notCounted: [], lastYearToDate: {}, shop: "ok", canSort: true,
    rows: [{ month: "2025-03", name: "gifts", amount: 600.4, count: 3 }, { month: "2025-05", name: "grants", amount: 300, count: 1 }, { month: "2025-06", name: "shop", amount: 100, count: 4 }, { month: "2026-02", name: "gifts", amount: 50, count: 1 }, { month: "2026-02", name: "unsorted", amount: 75, count: 1 }], ...over,
  });

  it("passes on totals only, and drops a group that is too small", async () => {
    const r = await call(live, `${BASE}/api/grant-answers/now`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as GrantFacts;
    expect(asked).toEqual([{ method: "GET", path: "now", body: null }]);
    expect(text).not.toContain("leak-me");
    expect(d.people!.counts.ytd.veterans).toBeNull();
    expect(d.people!.counts["last-year"]).toMatchObject({ veterans: 44, people: { served: 60, states: 4 } });
    expect(d.people!.branch!.groups).toHaveLength(3);
    expect(d.people!.gender).toBeNull();
    expect(d.volunteers).toHaveLength(2);
    expect(d.board![0]).toEqual({ name: "Ada Q. Sample", office: "Treasurer" });
    expect(d.results!.areas).toEqual([{ key: "ptsd", n: 40, improved: 70 }]);
    expect(await log()).toEqual([]);
  });
  it("keeps the rest when Salesforce couldn't count one part", () => {
    const d = facts({ people: null, volunteers: null, results: null });
    expect([d.people, d.volunteers, d.results, d.board!.length]).toEqual([null, null, null, 2]);
    expect(Object.keys(liveAnswers({ ...NONE, facts: d }, TWENTY6))).toEqual(["board"]);
  });
  it("says each count in words, with where it comes from", () => {
    const l = liveAnswers({ ...NONE, facts: facts() }, TWENTY6);
    expect(l.served).toMatchObject({ answer: "44", day: TWENTY6, note: `60 people were served in ${THIS_YEAR - 1} in all. The others are first responders, or have no branch on their record.` });
    expect(l.demographics!.answer).toBe("120 people served so far.\nBranch or service, known for 100 of 120: Army: 60 (60%); Marine Corps: 30 (30%); All others: 10 (10%).");
    expect(l.volunteers!.answer).toBe(`${THIS_YEAR - 1}: 12 volunteers, 1,300 hours\nSo far in ${THIS_YEAR}: 1 volunteer, 2.5 hours`);
    expect(l.board!.answer).toBe("Ada Q. Sample, Treasurer\nBen Sample");
    expect(l.outcomes!.answer).toBe("40 people have answered a check-in after their first one. Comparing their latest answers with their first:\n70% improved on PTSD symptoms");
  });
  it("adds up what came in, and says what isn't in it", () => {
    const l = liveAnswers({ ...NONE, received: received({ shop: "off" }) }, TODAY).sources!;
    expect(l.answer).toBe("2025: $1,000 in all. Gifts $600 (60%), Grants $300 (30%), Website shop $100 (10%).\nSo far in 2026: $50 in all. Gifts $50 (100%).");
    expect(l.note).toBe("$75 is still to be sorted under Giving histories and isn't in these numbers. The website shop's sales aren't in these numbers.");
    expect(liveAnswers({ ...NONE, received: received({ rows: [] }) }, TODAY).sources).toBeUndefined();
  });
  it("shows what someone typed too, and never as a gap while it is still counting", () => {
    const parts = liveParts([a({ key: "board", part: "people", answer: "Ada Sample" })], { ...NONE, facts: facts() }, ["received"], TODAY), rows = rowsOf([a({ key: "board", part: "people", answer: "Ada Sample" })], parts);
    const by = (k: string) => rows.find((r) => r.key === k)!;
    expect([by("board").a!.answer, bestOf(by("board"))]).toEqual(["Ada Sample", "Ada Q. Sample, Treasurer\nBen Sample"]);
    expect([by("sources").waiting, isGap(by("sources")), isGap(by("funders"))]).toEqual([true, false, true]);
    for (const k of Object.values(FED_BY).flat()) expect(isAnswerKey(k), k).toBe(true);
  });
  it("says where two sources differ, and picks neither", () => {
    const year = a({ key: "year.2025", part: "money", answer: JSON.stringify({ revenue: 1000, gifts: 600, net: -50 }) });
    const returns = { ntee: null, page: "https://x.example", returns: [{ year: 2025, revenue: 1200, gifts: 600, spent: 900, net: -51 }] };
    const off = differences([year, a({ key: "board", part: "people", answer: "Ada Sample, Treasurer" })], { facts: facts(), returns, received: received(), won: null }, TODAY);
    expect(off["year.2025"]).toEqual(["Total revenue: $1,000 here, $1,200 on the public copy of the return.", "Gifts and grants: $600 on the return, $900 in Salesforce. A return can also count event gifts and donated goods."]);
    // A middle initial is not another person.
    expect(off.board).toEqual(["The typed list doesn't have Ben Sample, who is on the Board page."]);
    expect(needsCheck(rowsOf([], { live: {}, waiting: [], off }).find((r) => r.key === "board")!)).toBe(true);
    expect(differences([], { facts: facts(), returns, received: null, won: null }, TODAY)).toEqual({});
    // What nobody typed comes from the public copy, and what someone typed stays.
    expect(yearFigures(year, returns.returns[0])).toMatchObject({ fromPublic: false, f: { revenue: 1000, spent: 900, programs: null, net: -50 } });
    expect(yearFigures(undefined, returns.returns[0])).toMatchObject({ fromPublic: true, f: { revenue: 1200, employees: null } });
    expect(yearFigures(undefined, undefined)).toEqual({ f: null, fromPublic: false });
  });
  it("reads WCF's own public tax returns, and nobody else's", () => {
    const f = (over: Record<string, unknown> = {}) => ({ tax_prd_yr: 2024, totrevenue: 1000, totcntrbgfts: 900, totfuncexpns: 800, totassetsend: 500, totliabend: 200, ...over });
    const raw = { organization: { ein: 814094917, ntee_code: "W30", name: "x" }, filings_with_data: [f(), f({ totrevenue: 1 }), f({ tax_prd_yr: 2023, totliabend: null }), f({ tax_prd_yr: "2022" })] };
    expect(cleanReturns(raw)).toEqual({ ntee: "W30", page: "https://projects.propublica.org/nonprofits/organizations/814094917", returns: [
      { year: 2024, revenue: 1000, gifts: 900, spent: 800, net: 300 }, { year: 2023, revenue: 1000, gifts: 900, spent: 800, net: null },
    ] });
    expect(cleanReturns({ ...raw, organization: { ein: 123456789, ntee_code: "W30" } })).toBeNull();
    expect(cleanReturns({ ...raw, organization: { ein: 814094917, ntee_code: "<b>" } })!.ntee).toBeNull();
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

describe("the sample data", () => {
  it("is a walking club's, and nothing in it is WCF's", () => {
    const all = JSON.stringify(sampleAnswers().answers.map((x) => [x.answer, x.short, x.source, x.note]));
    expect(all).toContain("Walking Club");
    const counted = liveAnswers({ facts: sampleFacts(TODAY), returns: sampleReturns(TODAY), received: null, won: null }, TODAY);
    expect(Object.keys(counted)).toEqual(["served", "demographics", "outcomes", "volunteers", "board", "ntee", "paper-990"]);
    expect(JSON.stringify(sampleReturns(TODAY))).not.toMatch(/propublica|4094917/);
    expect(all).not.toMatch(/warriors? choice|\bWCF\b|warriorschoice|veteran|\d{2}-(?!0{7})\d{7}/i);
  });
  it("saves a version, keeps the earlier one, and refuses a page that is out of date", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const get = async (path = "") => (await (await call(e, `${LOCAL}/api/grant-answers${path}`, { cookie })).json<GrantAnswerList>()).answers;
    const post = (body: unknown, key: string, path = "") => call(e, `${LOCAL}/api/grant-answers${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) });
    const was = (await get()).find((x) => x.key === "mission")!, body = { ...SAVE, answer: "To walk further.", seen: was.id };
    const first = await (await post(body, "press-0000000000000021")).json<{ answer: GrantAnswer }>();
    expect((await (await post(body, "press-0000000000000021")).json<{ answer: GrantAnswer }>()).answer.id).toBe(first.answer.id);
    expect((await get()).filter((x) => x.key === "mission").map((x) => x.answer)).toEqual(["To walk further."]);
    expect((await get("/earlier/mission")).map((x) => x.id)).toEqual([was.id]);
    expect((await post(body, "press-0000000000000022")).status).toBe(409);
    const own = (await get()).find((x) => isOwn(x.key))!;
    expect((await post({ key: own.key, seen: own.id }, "press-0000000000000023", "/off")).status).toBe(200);
    expect((await get()).some((x) => x.key === own.key)).toBe(false);
  });
});
