// Weekly checks for staff: the Resiliency questions and participants' scores. Salesforce (WCF_AppWeeklyChecks) decides
// who may see and change them; these tests cover what the Worker lets through, what it passes on, what it writes in the
// activity log and what it never does.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { cleanDraft, shapeQuestions, shapeScores, shapeTries, shapeWeek } from "../worker/weekly-checks";
import { MAX_QUESTIONS, problemsIn, tidy, weekSummary, type StaffQuestions, type StaffWeek, type PersonTries, type StaffScores } from "../src/lib/weekly-checks";
import { roleInfo } from "../src/lib/staff-access";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const PAT = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const BASE = "/services/apexrest/wcfweeklychecks/v1";
const Q1 = "a0QWK0000000Q1AAAA", Q2 = "a0QWK0000000Q2AAAA";
const COHORT = "a1OWK0000000C1AAAA", OTHER = "a1OWK0000000C2AAAA";
const ENROLL = "a1PWK0000000E1AAAA", OWN = "a1PWK0000000E2AAAA";
const PERSON = "003WK0000000AAAAAA", ME = "003WK0000000BBBBBB";
const V1 = "0123456789abcdef", V2 = "fedcba9876543210", VW = "00112233445566ff";
const WORDS = "What does a steady routine help with?";
const DRAFT = { type: "mc", stem: WORDS, choices: ["Sleep", "Weather"], right: "A", why: "Routine steadies sleep." };

const sfQuestion = (id = Q1, n = 1, over: Record<string, unknown> = {}) => ({
  id, n, type: "mc", stem: `Question ${n}`, choices: [{ key: "A", text: "Yes" }, { key: "B", text: "No" }], right: "A", why: "Because.", version: V1,
  changedAt: "2026-12-22T15:00:00.000Z", changedBy: "Pat Staff", createdById: PAT, ...over,
});
const sfWeek = (over: Record<string, unknown> = {}) => ({
  week: 1, title: "Understanding Resilience", shown: true, version: VW, approvedAt: null, approvedBy: null, changed: false, moduleId: "a0PWK0000000M1AAA",
  questions: [sfQuestion(), sfQuestion(Q2, 2, { version: V2 })], removed: [], ...over,
});
const sfScores = (id = COHORT) => ({
  asOf: "2026-12-23T15:00:00.000Z", classes: [{ id: COHORT, name: "Cohort 5", status: "Active", start: "2026-12-01", seats: 12 }, { id: OTHER, name: "Cohort 4", status: "Completed", start: null }],
  picked: {
    id, name: "Cohort 5", status: "Active", start: "2026-12-01", required: true,
    weeks: [{ week: 1, title: "Understanding Resilience", shown: true, opensOn: "2026-12-01" }],
    people: [
      { enrollment: ENROLL, personId: PERSON, name: "Alex Sample", status: "Active", own: false, email: "alex@example.org", gad: 14,
        marks: [{ week: 1, tries: 2, last: { at: "2026-12-10T15:00:00.000Z", right: 4, total: 4 }, first: { at: "2026-12-09T15:00:00.000Z", right: 2, total: 4 } }] },
      { enrollment: OWN, personId: ME, name: "Pat Staff", status: "Active", own: true, marks: [{ week: 1, tries: 1, last: { right: 1, total: 4 }, first: { right: 1, total: 4 } }] },
    ],
  },
});
const sfTries = (enrollment = ENROLL, week = 1) => ({
  enrollment, personId: PERSON, name: "Alex Sample", week,
  tries: [{ at: "2026-12-10T15:00:00.000Z", right: 1, total: 1, status: "Done", review: [{ n: 1, type: "mc", stem: WORDS, choices: [{ key: "A", text: "Sleep" }, { key: "B", text: "Weather" }], yours: "A", right: "A", correct: true, why: "Because." }] }],
});

describe("a question as it is typed", () => {
  it("is tidied, and every problem is said in plain words", () => {
    expect(tidy({ type: "mc", stem: "  Two\r\nlines ", choices: [" a ", "b\u0000c", "", " "], right: "A", why: " x " })).toEqual({ type: "mc", stem: "Two\nlines", choices: ["a", "b c"], right: "A", why: "x" });
    expect(tidy({ type: "tf", stem: "s", choices: ["left", "over"], right: "B", why: "w" }).choices).toEqual([]);
    const ok = { type: "mc" as const, stem: "s", choices: ["a", "b"], right: "B" as const, why: "w" };
    expect(problemsIn(ok)).toEqual({});
    expect(Object.keys(problemsIn({ ...ok, stem: "", why: "" })).sort()).toEqual(["stem", "why"]);
    expect(Object.keys(problemsIn({ ...ok, choices: ["a"] }))).toContain("choices");
    expect(Object.keys(problemsIn({ ...ok, choices: ["a", "", "c"] }))).toContain("choices");
    expect(Object.keys(problemsIn({ ...ok, choices: ["same", "Same"] }))).toContain("choices");
    expect(Object.keys(problemsIn({ ...ok, right: "C" }))).toContain("right");
    expect(Object.keys(problemsIn({ ...ok, type: "tf", choices: [], right: "C" }))).toContain("right");
    expect(Object.keys(problemsIn({ ...ok, stem: "x".repeat(1001) }))).toEqual(["stem"]);
  });

  it("is refused when it isn't a whole question", () => {
    expect(cleanDraft(DRAFT)).toEqual(DRAFT);
    for (const bad of [{}, { ...DRAFT, type: "short" }, { ...DRAFT, right: "E" }, { ...DRAFT, right: 1 }, { ...DRAFT, choices: "Sleep" }, { ...DRAFT, choices: [1, 2] }, { ...DRAFT, choices: ["a", "b", "c", "d", "e"] },
      { ...DRAFT, stem: null }, { ...DRAFT, why: undefined }, { ...DRAFT, why: "   " }]) expect(cleanDraft(bad as Record<string, unknown>), JSON.stringify(bad)).toBeNull();
  });
});

describe("shaping Salesforce's answers", () => {
  it("keeps only the known fields, and never quietly drops a question", () => {
    const w = shapeWeek(sfWeek({ approvedAt: "2026-12-22T15:00:00.000Z", approvedBy: "Pat Staff", changed: true }));
    expect(Object.keys(w).sort()).toEqual(["approvedAt", "approvedBy", "changed", "questions", "removed", "shown", "title", "version", "week"]);
    expect(w.questions.map((q) => [q.id, q.version])).toEqual([[Q1, V1], [Q2, V2]]);
    expect(Object.keys(w.questions[0])).not.toContain("createdById");
    // "Changed since approved" means nothing on a week nobody approved.
    expect(shapeWeek(sfWeek({ changed: true, approvedBy: "Pat Staff" }))).toMatchObject({ changed: false, approvedBy: null });
    expect(() => shapeWeek(sfWeek({ questions: [sfQuestion(), sfQuestion(Q2, 2, { version: "nope" })] }))).toThrow();
    expect(() => shapeWeek(sfWeek({ version: null }))).toThrow();
    expect(shapeQuestions({ weeks: [sfWeek({ week: 2 }), sfWeek()] }).weeks.map((x) => x.week)).toEqual([1, 2]);
  });

  it("keeps scores to the class asked for, with nothing about the signed-in person's own", () => {
    const d = shapeScores(sfScores(), COHORT);
    expect(d.picked!.people[0]).toEqual({ enrollmentId: ENROLL, personId: PERSON, name: "Alex Sample", status: "Active", own: false,
      marks: [{ week: 1, tries: 2, last: { at: "2026-12-10T15:00:00.000Z", right: 4, total: 4 }, first: { at: "2026-12-09T15:00:00.000Z", right: 2, total: 4 } }] });
    expect(d.picked!.people[1]).toMatchObject({ own: true, marks: [] });
    expect(JSON.stringify(d)).not.toMatch(/example\.org|gad|seats/);
    expect(() => shapeScores(sfScores(OTHER), COHORT)).toThrow();
    expect(() => shapeScores({ ...sfScores(), picked: null }, COHORT)).toThrow();
    expect(shapeScores({ classes: [], picked: null }, null)).toEqual({ asOf: null, classes: [], picked: null });
    expect(() => shapeTries(sfTries(OWN), { enrollmentId: ENROLL, week: 1 })).toThrow();
    expect(() => shapeTries(sfTries(ENROLL, 2), { enrollmentId: ENROLL, week: 1 })).toThrow();
  });

  it("averages first tries, because a second try has seen the answers", () => {
    const people = shapeScores(sfScores(), COHORT).picked!.people;
    expect(weekSummary(people.filter((p) => !p.own), 1)).toEqual({ done: 1, firstTryPercent: 50 });
    expect(weekSummary(people, 2)).toEqual({ done: 0, firstTryPercent: null });
  });
});

describe("as the signed-in person", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  let answer: (path: string, u: URL) => Response;
  let seen: Seen[];

  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = (p, u) => {
      if (p === "questions") return json({ asOf: "2026-12-23T15:00:00.000Z", editor: true, weeks: [sfWeek()] });
      if (p === "scores") return json(sfScores(u.searchParams.get("cohort") ?? COHORT));
      if (p === "tries") return json(sfTries(u.searchParams.get("enrollment")!, Number(u.searchParams.get("week"))));
      return json({ week: sfWeek() });
    };
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname.startsWith(`${BASE}/`)) return answer(u.pathname.slice(BASE.length + 1), u);
      return undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const get = (path: string) => call(e, `${APP}/api/weekly-checks${path}`, { cookie });
  const post = (path: string, body: unknown, init: { write?: boolean; cookie?: string } = {}) =>
    call(e, `${APP}/api/weekly-checks${path}`, { method: "POST", write: init.write ?? true, cookie: init.cookie ?? cookie, body: JSON.stringify(body) });
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'checks.%' ORDER BY id").all()).results;

  it("reads questions, scores and answers as that person, and logs which record but never what it says", async () => {
    const q = await (await get("/questions")).json<StaffQuestions>();
    expect(q.weeks[0].questions).toHaveLength(2);
    expect(q.editor).toBe(true);
    expect((await (await get("/scores")).json<StaffScores>()).picked?.id).toBe(COHORT);
    expect((await get(`/scores/${OTHER}`)).status).toBe(200);
    const t = await (await get(`/tries/${ENROLL}/1`)).json<PersonTries>();
    expect([t.name, t.tries[0].right, t.tries[0].review[0].yours]).toEqual(["Alex Sample", 1, "A"]);
    expect(seen.every((s) => s.auth === "Bearer tok")).toBe(true);
    expect(seen.map((s) => s.url.replace(`${SF}${BASE}`, ""))).toEqual(["/questions", "/scores", `/scores?cohort=${OTHER}`, `/tries?enrollment=${ENROLL}&week=1`]);
    expect(await logs()).toEqual([
      { action: "checks.scores", record_id: COHORT, outcome: "ok", detail: "class" },
      { action: "checks.scores", record_id: OTHER, outcome: "ok", detail: "class" },
      { action: "checks.answers", record_id: ENROLL, outcome: "ok", detail: "week 1" },
    ]);
  });

  it("sends a change with exactly its own fields, and logs it without the words", async () => {
    expect((await post("/question", { week: 1, ...DRAFT, stem: `  ${WORDS} ` })).status).toBe(200);
    expect((await post(`/question/${Q1}`, { version: V1, ...DRAFT })).status).toBe(200);
    expect((await post(`/question/${Q1}/remove`, { version: V1 })).status).toBe(200);
    expect((await post(`/question/${Q1}/restore`, { version: V1 })).status).toBe(200);
    expect((await post("/week/1/approve", { version: VW })).status).toBe(200);
    const r = await post("/week/1/hide", {});
    expect((await r.json<{ week: StaffWeek }>()).week.version).toBe(VW);
    expect(seen.map((s) => [s.url.split("/").pop(), JSON.parse(s.body!)])).toEqual([
      ["save", { week: 1, ...DRAFT }], ["save", { id: Q1, version: V1, ...DRAFT }], ["remove", { id: Q1, version: V1 }], ["restore", { id: Q1, version: V1 }],
      ["approve", { week: 1, version: VW }], ["hide", { week: 1 }],
    ]);
    const l = await logs();
    expect(l.map((x) => [x.action, x.record_id, x.detail])).toEqual([
      ["checks.question", null, "add week 1"], ["checks.question", Q1, "edit week 1"], ["checks.question", Q1, "remove week 1"], ["checks.question", Q1, "restore week 1"],
      ["checks.week", null, "approve week 1"], ["checks.week", null, "hide week 1"],
    ]);
    expect(JSON.stringify(l)).not.toMatch(/routine|Sleep|steadies/i);
  });

  it("refuses anything odd before Salesforce is asked", async () => {
    for (const p of ["/scores/x", "/scores/005", "/tries/x/1", `/tries/${ENROLL}/0`, `/tries/${ENROLL}/8`, `/tries/${ENROLL}/01`, "/questions?week=1", `/scores?cohort=${COHORT}`]) expect((await get(p)).status, p).toBe(400);
    const bad: [string, unknown][] = [
      ["/question", { ...DRAFT }], ["/question", { week: 8, ...DRAFT }], ["/question", { week: "1", ...DRAFT }], ["/question", { week: 1, ...DRAFT, id: Q1 }], ["/question", { week: 1, ...DRAFT, active: true }],
      ["/question/x", { version: V1, ...DRAFT }], [`/question/${Q1}`, DRAFT], [`/question/${Q1}`, { version: "v1", ...DRAFT }], [`/question/${Q1}`, { version: V1, week: 2, ...DRAFT }],
      [`/question/${Q1}/remove`, {}], [`/question/${Q1}/remove`, { version: V1, delete: true }], ["/week/1/approve", {}], ["/week/8/approve", { version: VW }], ["/week/1/approve", { version: VW, by: PAT }], ["/week/1/hide", { version: VW }],
      ["/week/1/hide", []], ["/question", "text"],
    ];
    for (const [p, b] of bad) {
      const r = await post(p, b);
      expect([p, r.status, await r.json()], JSON.stringify(b)).toEqual([p, 400, { error: "bad_request" }]);
    }
    const words = await post("/question", { week: 1, ...DRAFT, right: "C" });
    expect([words.status, await words.json()]).toEqual([400, { error: "bad_question" }]);
    expect((await post("/question", { week: 1, ...DRAFT, stem: "x".repeat(25_000) })).status).toBe(400);
    expect((await post("/week/1/hide", {}, { write: false })).status).toBe(403);
    expect((await post("/week/1/hide", {}, { cookie: "" })).status).toBe(401);
    expect((await call(e, `${APP}/api/weekly-checks/questions`)).status).toBe(401);
    expect(seen).toEqual([]);
    expect(await logs()).toEqual([]);
  });

  it("tells the page when someone is an admin without the role, who may only read and approve", async () => {
    for (const said of [false, undefined, "true"]) {
      answer = () => json({ asOf: null, editor: said, weeks: [sfWeek()] });
      expect(await (await get("/questions")).json()).toMatchObject({ editor: false, weeks: [{ week: 1 }] });
    }
  });

  it("passes on what Salesforce refuses: the role, their own record, and a question someone else changed", async () => {
    answer = () => json({ error: "forbidden" }, 403);
    for (const p of ["/questions", "/scores", `/tries/${ENROLL}/1`]) {
      const r = await get(p);
      expect([p, r.status, await r.json()]).toEqual([p, 403, { error: "forbidden" }]);
    }
    answer = () => json({ error: "own_record" }, 403);
    const own = await get(`/tries/${OWN}/1`);
    expect([own.status, await own.json()]).toEqual([403, { error: "own_record" }]);
    for (const code of ["changed", "full", "last_question", "no_questions"]) {
      answer = () => json({ error: code }, 409);
      const r = await post(`/question/${Q1}/remove`, { version: V1 });
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
    answer = () => json({ error: "bad_question" }, 400);
    expect(await (await post(`/question/${Q1}`, { version: V1, ...DRAFT })).json()).toEqual({ error: "bad_question" });
    answer = () => json({ error: "server_error" }, 500);
    expect((await get("/scores")).status).toBe(502);
    // Another person's answers instead of the ones asked for: nothing is shown.
    answer = () => json(sfTries(OWN));
    expect((await get(`/tries/${ENROLL}/1`)).status).toBe(502);
    const l = await logs();
    expect(l.filter((x) => x.outcome === "ok")).toEqual([]);
    expect(l).toContainEqual({ action: "checks.answers", record_id: OWN, outcome: "denied", detail: "week 1 (own_record)" });
    expect(l).toContainEqual({ action: "checks.question", record_id: Q1, outcome: "denied", detail: "remove (changed)" });
  });
});

describe("what never reaches it", () => {
  it("no AI agent tool, and no way for a member's session in", async () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/weekly.?check|quiz/i);
    const e = makeEnv();
    expect((await call(e, `${APP}/api/weekly-checks/questions`, { cookie: "wcf_member=abc" })).status).toBe(401);
  });

  it("the role says it shows scores, and is treated as a private one", () => {
    expect(roleInfo("WCF_Weekly_Checks_Staff")).toMatchObject({ title: "Weekly checks", sensitive: true });
    expect(roleInfo("WCF_Weekly_Checks_Staff").what).toMatch(/scores and answers/);
  });
});

describe("sample questions (localhost only)", () => {
  const e = () => makeEnv({ DEV_MOCK: "1" });
  const signIn = async () => cookieFrom(await call(e(), `${LOCAL}/auth/login`));
  const go = async (cookie: string, path: string, body?: unknown) => {
    const r = await call(e(), `${LOCAL}/api/weekly-checks${path}`, { cookie, ...(body === undefined ? {} : { method: "POST", write: true, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json<Record<string, never>>() };
  };
  const week = async (cookie: string, n: number) => ((await go(cookie, "/questions")).body as unknown as StaffQuestions).weeks[n - 1];

  it("adds, changes, removes and puts back a question, and keeps past answers as they were", async () => {
    const c = await signIn();
    const before = await week(c, 2);
    const tries = (await go(c, "/tries/a1PSAMPLE000002/2")).body as unknown as PersonTries;
    const q = before.questions[0];
    const changed = { type: "tf", stem: "Changed in the test.", choices: [], right: "B", why: "Test." };
    const r = await go(c, `/question/${q.id}`, { version: q.version, ...changed });
    const now = (r.body as unknown as { week: StaffWeek }).week;
    expect(now.questions[0]).toMatchObject({ stem: "Changed in the test.", right: "B", choices: [{ key: "A", text: "True" }, { key: "B", text: "False" }] });
    expect(now.version).not.toBe(before.version);
    // Alex's try still shows the question Alex was asked.
    expect(((await go(c, "/tries/a1PSAMPLE000002/2")).body as unknown as PersonTries).tries[0].review[0].stem).toBe(tries.tries[0].review[0].stem);
    // Someone still holding the old question can't write over the new one, or approve a week they didn't read.
    expect(await go(c, `/question/${q.id}`, { version: q.version, ...changed })).toEqual({ status: 409, body: { error: "changed" } });
    expect(await go(c, "/week/2/approve", { version: before.version })).toEqual({ status: 409, body: { error: "changed" } });
    expect(((await go(c, "/week/2/approve", { version: now.version })).body as unknown as { week: StaffWeek }).week).toMatchObject({ shown: true, changed: false, approvedBy: "Sample Staff" });

    const gone = ((await go(c, `/question/${q.id}/remove`, { version: now.questions[0].version })).body as unknown as { week: StaffWeek }).week;
    expect(gone.changed).toBe(true);
    expect([gone.questions.length, gone.removed.map((x) => x.id)]).toEqual([before.questions.length - 1, [q.id]]);
    const back = ((await go(c, `/question/${q.id}/restore`, { version: gone.removed[0].version })).body as unknown as { week: StaffWeek }).week;
    expect([back.version, back.changed, back.removed]).toEqual([now.version, false, []]);
  });

  it("stops at ten questions, and never leaves a week members see without any", async () => {
    const c = await signIn();
    let w = await week(c, 3);
    while (w.questions.length < MAX_QUESTIONS) w = ((await go(c, "/question", { week: 3, ...DRAFT })).body as unknown as { week: StaffWeek }).week;
    expect(await go(c, "/question", { week: 3, ...DRAFT })).toEqual({ status: 409, body: { error: "full" } });
    expect(new Set(w.questions.map((q) => q.n)).size).toBe(MAX_QUESTIONS);
    while (w.questions.length > 1) w = ((await go(c, `/question/${w.questions[0].id}/remove`, { version: w.questions[0].version })).body as unknown as { week: StaffWeek }).week;
    const last = w.questions[0];
    expect(await go(c, `/question/${last.id}/remove`, { version: last.version })).toEqual({ status: 409, body: { error: "last_question" } });
    expect((await go(c, "/week/3/hide", {})).status).toBe(200);
    const none = ((await go(c, `/question/${last.id}/remove`, { version: last.version })).body as unknown as { week: StaffWeek }).week;
    expect(await go(c, "/week/3/approve", { version: none.version })).toEqual({ status: 409, body: { error: "no_questions" } });
  });

  it("shows a class's scores, and nothing about the signed-in person's own", async () => {
    const c = await signIn();
    const d = (await go(c, "/scores")).body as unknown as StaffScores;
    expect(d.picked!.people.filter((p) => p.own).map((p) => p.marks)).toEqual([[]]);
    const own = d.picked!.people.find((p) => p.own)!;
    expect(await go(c, `/tries/${own.enrollmentId}/1`)).toEqual({ status: 403, body: { error: "own_record" } });
    expect((await go(c, "/scores/a0YSAMPLE000099")).status).toBe(404);
  });
});
