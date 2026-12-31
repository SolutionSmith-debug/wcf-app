// Class records (worker/class-records.ts; Seth and A.J., Dec 29 2026). Salesforce (WCF_AppClassRecords) decides who files and who checks;
// these tests check what the Worker refuses, passes on and logs, and the rules the form shares. Every class and word here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  REC_MAX, STAGES, clockMinutes, clockText, isSessionId, missing, nextWeekday, nightName, partText, sameCount, taughtWeeks, toFile, type Night, type RecordDetail, type RecordInput, type RecordsBoard, type RecordsSummary,
} from "../src/lib/class-records";
import { shapeBoard } from "../worker/class-records";
import { cleanTodo } from "../worker/todo";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TCRECAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/class-records`;
const COHORT = "a0YWK000001CLASSAA", REC = "a3CWK000001RECRDAA", KEY = "press-0000000000000001", SEEN = "2027-01-12T14:00:00.123Z";

const night = (over: Record<string, unknown> = {}) => ({ week: 1, again: 0, sessionId: "2027-Q1-C01-W01", date: "2026-12-01", at: "19:00", due: "2026-12-02", stage: "filed", id: REC, happened: "held", feel: "good", heldOn: "2026-12-01", minutes: 80, ...over });
const FORM: RecordInput = {
  happened: "held", heldOn: "2026-12-01", start: "19:02", end: "20:31", minutes: 80, way: "zoom", expected: 6, present: 5, covered: "The whole of week 1.\nNothing left over.", slides: true, materials: null, assignment: null, feel: "good",
  went: "Good talk at the end", off: null, handoff: false, taught: "Sam Sample",
};
const record = (over: Record<string, unknown> = {}) => ({
  ...FORM, id: REC, filedOn: "2026-12-02T14:00:00.000+0000", filedBy: "Sam Staff", seen: SEEN, deck: { number: "V-00000003", title: "Week 1", on: "2026-11-30T14:00:00.000Z", slides: "leak-me" }, counted: null, reviewed: null, back: null, saveKey: "leak-me", ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  cohort: { id: COHORT, name: "Class A", status: "Active" }, night: night(), planned: { date: "2026-12-01", at: "19:00", minutes: 90 }, app: { on: "2026-12-01", expected: 6, people: { present: 5, part: 1, absent: 0, names: ["leak-me"] }, start: "18:50", end: "20:40" },
  deck: null, record: record(), changes: [{ id: "a3DWK000001CHANGAA", what: "end", was: "20:41", now: "20:31", why: "Read the clock wrong", on: "2026-12-03T14:00:00.000+0000", by: "Sam Staff", email: "leak-me" }, { id: "odd" }],
  can: { file: false, change: true, count: true, review: false, back: true, why: null }, ...over,
});

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, answer: unknown;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null; answer = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1);
    asked.push({ method: init?.method ?? "GET", path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    return json(answer ?? detail());
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const get = async (path: string) => call(live, `${BASE}/api/class-records${path}`, { cookie: await signIn() });
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/class-records${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'class_record.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading", () => {
  it("passes on the fields it knows, and drops a night it can't read", async () => {
    answer = { classes: [{ id: COHORT, name: "Class A", status: "Active", people: 9 }, { id: "odd" }], cohort: { id: COHORT, name: "Class A", status: "Active" }, nights: [night({ note: "leak-me" }), night({ week: 8 }), night({ stage: "paid" }), night({ sessionId: "<b>" })] };
    const text = await (await get(`?cohort=${COHORT}`)).text(), d = JSON.parse(text) as RecordsBoard;
    expect(asked).toEqual([{ method: "GET", path: `list?id=${COHORT}`, body: null }]);
    expect(d.classes).toEqual([{ id: COHORT, name: "Class A", status: "Active" }]);
    expect(d.nights).toEqual([night()]);
    expect(text).not.toContain("leak-me");
  });
  it("gives one night with its history, its times in one form and nobody's name from attendance", async () => {
    const text = await (await get(`/one?cohort=${COHORT}&week=1`)).text(), d = JSON.parse(text) as RecordDetail;
    expect(asked[0].path).toBe(`one?id=${COHORT}&week=1&again=0`);
    expect(d.record).toMatchObject({ id: REC, covered: "The whole of week 1.\nNothing left over.", filedOn: "2026-12-02T14:00:00.000Z", deck: { number: "V-00000003" } });
    expect(d.app).toEqual({ on: "2026-12-01", expected: 6, people: { present: 5, part: 1, absent: 0 }, start: "18:50", end: "20:40" });
    expect(d.changes).toHaveLength(1);
    expect(text).not.toContain("leak-me");
  });
  it("never shows an answer about another class or night", async () => {
    answer = detail({ night: night({ week: 2 }) });
    expect((await get(`/one?cohort=${COHORT}&week=1`)).status).toBe(502);
    answer = { cohort: { id: "a0YWK000001OTHERAA", name: "B" }, nights: [] };
    for (const p of [`?cohort=${COHORT}`, `/summary?cohort=${COHORT}`]) expect((await get(p)).status).toBe(502);
  });
  it("needs a staff sign-in and takes only its own parts of the address", async () => {
    for (const p of ["", `/one?cohort=${COHORT}&week=1`, `/summary?cohort=${COHORT}`]) expect((await call(live, `${BASE}/api/class-records${p}`)).status).toBe(401);
    for (const p of ["?cohort=x", "?user=1", "/one?week=1", `/one?cohort=${COHORT}&week=8`, `/one?cohort=${COHORT}&week=1&again=4`, "/summary", `/summary?cohort=${COHORT}&all=1`]) expect([p, (await get(p)).status]).toEqual([p, 400]);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    expect((await get("")).status).toBe(403);
  });
});

describe("writing", () => {
  const FILE = { cohort: COHORT, week: 1, again: 0, ...FORM }, CHECK = { seen: SEEN, step: "count", name: "Pat Sample", note: null };

  it("files a record with this press's key, and logs the record and the step only", async () => {
    expect((await send("", FILE)).status).toBe(200);
    expect(asked).toEqual([{ method: "POST", path: "file", body: { ...FILE, key: KEY } }]);
    const rows = await log();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "class_record.file", record_id: REC, outcome: "ok" });
    expect(JSON.stringify(rows)).not.toMatch(/week 1|Good talk|Sam Sample/);
  });
  it("corrects, checks and sends back", async () => {
    expect((await send(`/${REC}/change`, { seen: SEEN, why: "Read the clock wrong", ...FORM })).status).toBe(200);
    expect((await send(`/${REC}/check`, CHECK)).status).toBe(200);
    expect((await send(`/${REC}/check`, { ...CHECK, step: "review" })).status).toBe(200);
    expect((await send(`/${REC}/back`, { seen: SEEN, name: "Pat Sample", fix: "Say what was left over" })).status).toBe(200);
    expect(asked.map((a) => a.path)).toEqual(["change", "check", "check", "back"]);
    expect(asked[0].body).toEqual({ id: REC, seen: SEEN, why: "Read the clock wrong", ...FORM });
    expect(asked[3].body).toEqual({ id: REC, seen: SEEN, name: "Pat Sample", fix: "Say what was left over" });
    const rows = await log();
    expect(rows.map((r) => r.action)).toEqual(["class_record.change", "class_record.count", "class_record.review", "class_record.back"]);
    expect(JSON.stringify(rows)).not.toMatch(/clock|Pat Sample|left over/);
  });
  it("refuses anything that isn't the form before Salesforce hears of it", async () => {
    const odd: Record<string, unknown>[] = [
      { happened: "paid" }, { heldOn: "2026-02-30" }, { heldOn: "2099-01-01" }, { start: "7 PM" }, { end: "18:00" }, { minutes: 200 }, { minutes: 80.5 }, { way: "moon" }, { expected: -1 }, { present: 9 }, { covered: null }, { covered: "x".repeat(REC_MAX.covered + 1) },
      { slides: "yes" }, { feel: "great" }, { went: null }, { handoff: 1 }, { taught: "7" }, { rate: 50 }, { again: 4 }, { week: 0 }, { cohort: "x" }, { happened: "part" },
    ];
    for (const o of odd) expect([o, (await send("", { ...FILE, ...o })).status]).toEqual([o, 400]);
    // A cancelled class has nothing but the reason: no counts, no words on how it went.
    expect((await send("", { ...FILE, happened: "cancelled", off: "Power cut" })).status).toBe(400);
    expect((await send("", FILE, { key: null })).status).toBe(400);
    expect((await send("", FILE, { write: false })).status).toBe(403);
    expect((await send(`/${REC}/change`, { seen: SEEN, ...FORM })).status).toBe(400);
    for (const o of [{ step: "approve" }, { step: "pay" }, { name: "" }, { note: "x".repeat(REC_MAX.note + 1) }, { amount: 1 }]) expect((await send(`/${REC}/check`, { ...CHECK, ...o })).status).toBe(400);
    expect((await send(`/${REC}/back`, { seen: SEEN, name: "Pat Sample", fix: " " })).status).toBe(400);
    expect((await send("/odd/check", CHECK)).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("takes a cancelled class with its reason and nothing else", async () => {
    const none = { heldOn: null, start: null, end: null, minutes: null, way: null, expected: null, present: null, covered: null, slides: false, feel: null, went: null };
    expect((await send("", { ...FILE, ...none, happened: "cancelled", off: "Power cut" })).status).toBe(200);
  });
  it("passes on why Salesforce refused, and logs that too", async () => {
    for (const [status, code] of [[409, "yours"], [409, "same_person"], [409, "note_needed"], [400, "names_someone"], [400, "say_why"]] as const) {
      refuse = [status, code];
      expect(await send(`/${REC}/check`, CHECK)).toEqual({ status: 409, body: { error: code } });
    }
    refuse = [403, "forbidden"];
    expect((await send(`/${REC}/check`, CHECK)).status).toBe(403);
    refuse = [409, "something_new"];
    expect((await send(`/${REC}/check`, CHECK)).status).toBe(502);
    expect((await log()).map((r) => r.outcome)).toEqual(["denied", "denied", "denied", "denied", "denied", "denied", "error"]);
  });
});

describe("the rules the form shares", () => {
  it("says what is missing, in the form's order", () => {
    const no = (over: Partial<RecordInput>, planned: string | null = "2026-12-01") => missing({ ...FORM, ...over }, planned, "2026-12-05")?.field ?? null;
    expect(no({})).toBeNull();
    expect([no({ heldOn: null }), no({ start: null }), no({ end: null }), no({ end: "19:02" }), no({ minutes: 90 }), no({ present: 7 }), no({ feel: null }), no({ taught: "A" })]).toEqual(["heldOn", "start", "end", "end", "minutes", "present", "feel", "taught"]);
    expect([no({ heldOn: "2026-12-02" }), no({ heldOn: "2026-12-02", off: "Moved for the holiday" }), no({ heldOn: "2026-12-02" }, null), no({ happened: "part" })]).toEqual(["off", null, null, "off"]);
    // 6:30 AM typed for 6:30 PM: the Worker refuses more than ten hours, so the form has to say which box it is.
    expect(missing({ ...FORM, start: "06:30", end: "20:30", minutes: 840 }, "2026-12-01", "2026-12-05")).toEqual({ field: "end", text: expect.stringContaining("Check AM and PM") });
    expect(no({ start: "06:30", end: "20:30", minutes: 90 })).toBeNull();
  });
  it("is due the next weekday, as in Salesforce", () => {
    expect(["2027-01-11", "2027-01-15", "2027-01-16", "2027-01-17", "2026-12-31"].map(nextWeekday)).toEqual(["2027-01-12", "2027-01-18", "2027-01-18", "2027-01-18", "2027-01-01"]);
  });
  it("counts a week once, and only when it was held in full", () => {
    const n = (week: number, happened: Night["happened"]) => ({ week, happened });
    expect(taughtWeeks([n(1, "held"), n(2, "cancelled"), n(2, "held"), n(3, "part"), n(4, null), n(1, "held")])).toBe(2);
    expect(toFile(shapeBoard({ nights: STAGES.map((stage) => night({ stage })) }).nights).map((x) => x.stage)).toEqual(["due", "late", "back"]);
  });
  it("never takes nothing recorded for nobody came", () => {
    const app = { on: null, expected: 0, people: null, start: null, end: null };
    expect(sameCount({ expected: 0, present: 0 }, app)).toBe(false);
    expect(sameCount({ expected: 6, present: 5 }, { ...app, expected: 6, people: { present: 4, part: 1, absent: 1 } })).toBe(true);
    expect(sameCount({ expected: 6, present: 4 }, { ...app, expected: 6, people: { present: 4, part: 1, absent: 1 } })).toBe(false);
  });
  it("reads well", () => {
    expect([nightName({ week: 3, again: 0 }), nightName({ week: 3, again: 1 }), nightName({ week: 3, again: 2 })]).toEqual(["Week 3", "Week 3, held again", "Week 3, held again (2)"]);
    expect([clockText("00:05"), clockText("12:30"), clockText("19:05"), clockText("7")]).toEqual(["12:05 AM", "12:30 PM", "7:05 PM", ""]);
    expect([clockMinutes("19:02", "20:31"), clockMinutes(null, "20:31")]).toEqual([89, null]);
    expect([partText("slides", "true"), partText("feel", "hard"), partText("off", null), partText("end", "20:31")]).toEqual(["Yes", "Needs work", "nothing", "8:31 PM"]);
    expect(["2027-Q1-C01-W03", "2027-Q1-C01-W03-M01", "2027-Q5-C01-W03", "2027-Q1-C01-W08"].map(isSessionId)).toEqual([true, true, false, false]);
  });
});

describe("Everything waiting", () => {
  it("names the class and what to do, never what a record says", () => {
    const row = (over: Record<string, unknown>) => ({ id: REC, cohortId: COHORT, cohort: "Class A", why: "count", week: 3, again: 0, n: 1, due: null, since: "2026-12-02", went: "SECRET", ...over });
    const { items } = cleanTodo({ areas: { classRecords: [row({}), row({ why: "late", id: COHORT, n: 1, due: "2026-12-02", since: null }), row({ why: "late", id: COHORT, n: 3, due: "2026-12-02", since: null }), row({ why: "pay" }), row({ cohortId: "x" })] } });
    expect(items.map((i) => [i.title, i.href, i.late])).toEqual([
      ["Class A, week 3", `/resiliency/record?cohort=${COHORT}&week=3`, false], ["Class A, week 3", `/resiliency/record?cohort=${COHORT}&week=3`, true], ["Class A", `/resiliency/records?cohort=${COHORT}`, true],
    ]);
    expect(JSON.stringify(items)).not.toContain("SECRET");
  });
});

describe("sample data", () => {
  async function as(track: string) {
    const mock = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: track }), cookie = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const go = async <T>(path: string, body?: unknown) => {
      const r = await call(mock, `${LOCAL}/api/class-records${path}`, body === undefined ? { cookie } : { method: "POST", cookie, write: true, headers: { "X-WCF-Save": crypto.randomUUID() }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json<T>() };
    };
    return go;
  }
  it("walks a record from the class to the two checks", async () => {
    const go = await as(""), five = "a0YSAMPLE000005", b = (await go<RecordsBoard>(`?cohort=${five}`)).body, w3 = b.nights.find((n) => n.week === 3)!;
    expect(["due", "late"]).toContain(w3.stage);
    const f = { ...FORM, heldOn: w3.date, expected: 5, present: 2, off: null }, filed = await go<RecordDetail>("", { cohort: five, week: 3, again: 0, ...f });
    expect(filed.body.record).toMatchObject({ covered: FORM.covered, taught: "Sam Sample" });
    expect(filed.body.can).toMatchObject({ change: true, count: false, back: false, why: "yours" });
    expect((await go("", { cohort: five, week: 3, again: 0, ...f })).body).toEqual({ error: "exists" });
    // Week 2 was filed by somebody else, with another number than the app has.
    const two = (await go<RecordDetail>(`/one?cohort=${five}&week=2`)).body, check = { seen: two.record!.seen, step: "count", name: "Pat Sample", note: null };
    expect((await go(`/${two.record!.id}/check`, check)).body).toEqual({ error: "note_needed" });
    expect((await go<RecordDetail>(`/${two.record!.id}/check`, { ...check, note: "Zoom report: one person called in" })).body.night.stage).toBe("counted");
  });
  it("lets a facilitator file and never check", async () => {
    const go = await as("facilitator"), one = (await go<RecordDetail>("/one?cohort=a0YSAMPLE000003&week=6")).body;
    expect(one.can).toMatchObject({ review: false, count: false, back: false, why: "role" });
    expect((await go(`/${one.record!.id}/check`, { seen: one.record!.seen, step: "review", name: "Pat Sample", note: null })).status).toBe(403);
  });
  it("sums up a finished class", async () => {
    const d = (await (await as(""))<RecordsSummary>("/summary?cohort=a0YSAMPLE000003")).body;
    expect([taughtWeeks(d.nights), d.nights.filter((n) => n.again).length]).toEqual([7, 1]);
  });
});
