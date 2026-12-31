// Answers to copy (worker/grant-answers.ts). Salesforce (WCF_AppGrantAnswers) decides who gets them; these tests check what the Worker
// refuses, passes on and logs, and what the page makes of an answer. Every answer here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GRANT_MAX, GRANT_PARTS, GRANT_QUESTIONS, allAsText, copied, holdsPrivate, isAnswerKey, isGap, isOwn, isStale, keepFigures, needsCheck, programShare, readFigures, rowsOf, yearsShown, type GrantAnswer, type GrantAnswerList,
} from "../src/lib/grant-answers";
import { cleanAnswer } from "../worker/grant-answers";
import { sampleAnswers } from "../worker/grant-answers-sample";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/grant-answers`;
const ID = "a3CWK000001GRNTCAA", NEXT = "a3CWK000001GRNUCAA", KEY = "press-0000000000000001", TODAY = "2026-12-31";

const row = (over: Record<string, unknown> = {}) => ({
  id: ID, key: "mission", part: "work", question: "Mission", answer: "To walk.\nTogether.", short: "To walk.", source: "Sample website", asOf: "2026-12-01", note: "A made-up note.", check: false,
  changedOn: "2026-12-30T14:00:00.000Z", changedBy: "Sam Staff", saveKey: "leak-me", ...over,
});
const SAVE = { key: "mission", part: "work", question: "Mission", answer: "To walk.", short: null, source: "Sample website", asOf: "2026-12-01", note: null, check: false, seen: ID };
const FIGURES = { revenue: 1000, gifts: 600, spent: 900, programs: 700, admin: 100, fundraising: 100, net: -50, employees: null };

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
    for (const p of ["", "/earlier/mission"]) expect((await call(live, `${BASE}/api/grant-answers${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    for (const p of ["", "/earlier/mission"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "grant_answer.save", outcome: "denied" });
  });
  it("refuses an odd address before Salesforce is asked", async () => {
    const cookie = await signIn();
    for (const p of ["?all=1", "/earlier/nope", "/earlier/mission?x=1"]) expect((await call(live, `${BASE}/api/grant-answers${p}`, { cookie })).status, p).toBe(400);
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
    for (const over of [{ key: "nope" }, { part: "org" }, { seen: "x" }, { key: null }, { check: "yes" }, { owner: USER }, { answer: "x".repeat(GRANT_MAX.text + 1) }]) expect((await send("", { ...SAVE, ...over })).status, JSON.stringify(over)).toBe(400);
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
  it("asks for another look after a year, unless the answer never changes", () => {
    expect([isStale(a({ asOf: "2025-12-31" }), TODAY), isStale(a({ asOf: "2025-12-30" }), TODAY), isStale(a({ key: "ein", asOf: "2019-01-01" }), TODAY)]).toEqual([false, true, false]);
    const [r] = rowsOf([a({ key: "legal-name", part: "org", check: true })]);
    expect(needsCheck(r, TODAY)).toBe(true);
    expect(isGap(r)).toBe(false);
    // What is written fresh for each grant is never a gap.
    expect(rowsOf([]).filter((x) => !isGap(x)).every((x) => x.part === "each")).toBe(true);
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
    const all = allAsText([a({}), a({ key: "ein", part: "org", answer: "00-0000000", check: true }), a({ key: "phone", part: "contact", answer: null }), a({ key: "year.2025", part: "money", answer: keepFigures(FIGURES) })], TODAY);
    expect(all).toBe("THE ORGANIZATION\n\nTax ID (EIN) (check first)\n00-0000000\n\n\nMISSION AND PROGRAMS\n\nMission\nTo walk.\nTogether.\n\n\nMONEY\n\nFigures for 2025\n"
      + "Total revenue: $1,000\nGifts and grants received: $600\nTotal spending: $900\nProgram costs: $700\nAdministration costs: $100\nFundraising costs: $100\nNet assets at year end: -$50");
    expect(all).not.toContain("made-up note");
  });
});

describe("the sample data", () => {
  it("is a walking club's, and nothing in it is WCF's", () => {
    const all = JSON.stringify(sampleAnswers().answers.map((x) => [x.answer, x.short, x.source, x.note]));
    expect(all).toContain("Walking Club");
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
