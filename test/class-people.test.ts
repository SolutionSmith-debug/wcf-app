// The class dashboard (Seth and A.J., Dec 28 2026): the people in a class for whoever runs it, and their intake scores.
// Salesforce is a fake here; every person, word and score is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { addedText, nightsText, weekText, type ClassPeople, type ClassPersonPage, type IntakeAnswers } from "../src/lib/class-people";
import type { ScoresData } from "../src/lib/types";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfapp/v1/class-people/";
const K = "a0YWK0000000001AAA", K2 = "a0YWK0000000002AAA", E1 = "a0XWK0000000001AAA", E2 = "a0XWK0000000002AAA", P1 = "003WK0000000001AAA", Q = "a6WWK0000000001AAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
const LEAK = { email: "ann@example.org", phone: "555-0100", highRisk: true, createdById: STAFF };

const board = (over = {}) => ({
  asOf: "2027-02-10T15:00:00Z", ...LEAK, classes: [{ id: K, name: "Class 9", ...LEAK }, { id: "nope" }], cohort: { id: K, name: "Class 9" }, attendance: true, scores: true,
  people: [
    { id: E1, name: "Ann Lee", own: false, team: "Alpha", buddies: ["Bo Ray"], attended: 2, madeUp: 1, missed: 0, intakeOn: "2027-01-02", asked: 2, waiting: 1, wrote: 3, notes: 1, pcl5: 44, ...LEAK },
    { id: E2, name: "Pat Staff", own: true, team: "Bravo", asked: 4, intakeOn: "2027-01-02", ...LEAK }, { id: "x" },
  ], ...over,
});
const person = (over = {}) => ({
  asOf: "x", id: E1, personId: P1, name: "Ann Lee", team: "Alpha", buddies: ["Bo Ray"], cohort: { id: K, name: "Class 9" }, intakeOn: "2027-01-02", scores: true, more: false, ...LEAK,
  weeks: [{ week: 1, state: "present", makeup: null, minutes: 80 }, { week: 2, state: "absent", makeup: "open", why: "secret" }, { week: 9, state: "present" }, { week: 3, state: "else" }],
  questions: [{ id: Q, n: 1, title: "One", text: "Is this right?", on: "2027-01-10", answered: true, answer: "Yes", answeredBy: "Sam Secret", ...LEAK }],
  written: [{ id: Q, n: 2, title: "Two", text: "A note", on: "2027-01-11", kind: "Note", topic: null, asked: null, ...LEAK }, { id: Q, n: 2, text: "x", kind: "Question" }],
  notes: [{ id: Q, tookPart: "Took part", text: "Good", by: "Sam Staff", on: "2027-01-12", from: null, ...LEAK }], ...over,
});
const score = (wave: string, value: number) => ({ ref: `AR-${value}`, wave, on: "2027-01-02", measures: { pcl5: { value, category: "Low", answers: [1, 2] }, phq: { value: 3 } } });
const intake = (over = {}) => ({ asOf: "x", id: E1, person: { id: P1, name: "Ann Lee" }, rows: [score("Course Completion", 11), score("Baseline", 21), score("Baseline", 33)], ...over });

const said = (over = {}) => ({ asOf: "x", id: E1, person: { id: P1, name: "Ann Lee", ...LEAK }, parts: [
  { key: "pcl5", title: "Part A", ask: "How much?", items: [{ n: 1, text: "First", value: 3, label: "A lot", secret: 1 }, { n: 2, text: null, value: null, label: null }], ...LEAK }, { key: "else", items: [] },
], ...over });

let answers: Record<string, () => Response>;
const world = (): Seen[] => outside((u) => {
  if (u.pathname.endsWith("/token")) return json({ access_token: "a", refresh_token: "r", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.pathname.startsWith("/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(BASE) ? answers[u.pathname.slice(BASE.length)]?.() : undefined;
});
async function signIn(): Promise<string> {
  const state = new URL((await call(e, `${APP}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const get = (cookie: string | undefined, path: string) => call(e, `${APP}/api/class-people${path}`, { cookie });
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'class_%' ORDER BY id").all()).results;

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = { class: () => json(board()), person: () => json(person()), intake: () => json(intake()), checkins: () => json(intake()), answers: () => json(said()) };
});
afterEach(() => vi.restoreAllMocks());

describe("the class dashboard", () => {
  it("needs a staff sign-in, and takes nothing but one id", async () => {
    const seen = world();
    for (const p of ["", `/person/${E1}`, `/intake/${E1}`, `/checkins/${E1}`, `/answers/${E1}`]) expect((await get(undefined, p)).status).toBe(401);
    const cookie = await signIn();
    for (const p of ["?cohort=x", `?cohort=${K}&format=csv`, "/person/x", `/person/${E1}?all=1`, `/intake/${E1}?format=csv`, "/intake/1", `/checkins/${E1}?format=csv`, `/answers/${E1}?all=1`, "/answers/x"]) expect([p, (await get(cookie, p)).status]).toEqual([p, 400]);
    expect(seen.filter((s) => s.url.includes(BASE))).toEqual([]);
  });

  it("shows a line on each person, nothing Salesforce shouldn't have sent, and nothing on their own row", async () => {
    world();
    const res = await get(await signIn(), `?cohort=${K}`), d = await res.json<ClassPeople>();
    expect(res.status).toBe(200);
    expect(d.classes).toEqual([{ id: K, name: "Class 9" }]);
    expect(d.people[0]).toEqual({ id: E1, name: "Ann Lee", own: false, team: "Alpha", buddies: ["Bo Ray"], attended: 2, madeUp: 1, missed: 0, intakeOn: "2027-01-02", asked: 2, waiting: 1, wrote: 3, notes: 1, highRisk: true });
    expect(d.people[1]).toMatchObject({ own: true, team: null, intakeOn: null, asked: 0, highRisk: false });
    expect(d.people).toHaveLength(2);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|555-0100|pcl5|005WK/);
  });

  it("shows one person, and writes down whose page was opened but not what it says", async () => {
    world();
    const d = await (await get(await signIn(), `/person/${E1}`)).json<ClassPersonPage>();
    expect(d.weeks).toEqual([{ week: 1, state: "present", makeup: null }, { week: 2, state: "absent", makeup: "open" }]);
    expect(d.questions).toEqual([{ id: Q, n: 1, title: "One", text: "Is this right?", on: "2027-01-10", answered: true, answer: "Yes" }]);
    expect(d.written.map((w) => w.kind)).toEqual(["Note"]);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|555-0100|Secret|secret|highRisk|003WK/);
    expect(await log()).toEqual([{ action: "class_people.view", record_id: P1, outcome: "ok", detail: null }]);
  });

  it("shows contact details and high-risk follow-ups only when Salesforce gave them, and never a follow-up's notes", async () => {
    world();
    const cookie = await signIn(), read = async () => (await get(cookie, `/person/${E1}`)).json<ClassPersonPage>();
    expect(await read()).toMatchObject({ contact: null, followUps: null, answers: false });
    answers.person = () => json(person({
      answers: true, contact: { phone: "555-0100", email: "ann@example.org", stop: false, noEmail: true, noCalls: false, street: "1 Secret St" },
      followUps: [{ id: Q, status: "Contacted", open: true, openedOn: "2027-01-03", updatedOn: "2027-01-04", with: "Sam Lead", log: "Secret words" }, { id: "x" }],
    }));
    const d = await read();
    expect(d.contact).toEqual({ phone: "555-0100", email: "ann@example.org", stop: false, noEmail: true, noCalls: false });
    expect(d.followUps).toEqual([{ id: Q, status: "Contacted", open: true, openedOn: "2027-01-03", updatedOn: "2027-01-04", with: "Sam Lead" }]);
    expect(d.answers).toBe(true);
    expect(JSON.stringify(await env.DB.prepare("SELECT * FROM audit_log").all())).not.toMatch(/555-0100|ann@example|Contacted/);
  });

  it("refuses an answer for another class or person", async () => {
    world();
    const cookie = await signIn();
    answers = { class: () => json(board({ cohort: { id: K2, name: "Other" } })), person: () => json(person({ id: E2 })), intake: () => json(intake({ id: E2 })), checkins: () => json(intake({ id: E2 })), answers: () => json(said({ id: E2 })) };
    for (const p of [`?cohort=${K}`, `/person/${E1}`, `/intake/${E1}`, `/checkins/${E1}`, `/answers/${E1}`]) {
      const r = await get(cookie, p);
      expect([p, r.status >= 500]).toEqual([p, true]);
      expect(await r.text()).not.toMatch(/Ann|pcl5/);
    }
  });
});

describe("intake scores", () => {
  it("are the newest intake's totals only, and each look is logged without them", async () => {
    world();
    const d = await (await get(await signIn(), `/intake/${E1}`)).json<ScoresData>();
    expect(d.rows).toEqual([{ ref: "AR-21", wave: "Baseline", on: "2027-01-02", measures: { pcl5: { value: 21, category: "Low" } } }]);
    expect(await log()).toEqual([{ action: "class_intake.view", record_id: P1, outcome: "ok", detail: null }]);
  });

  it("and every check-in and the intake's answers, for whoever Salesforce lets see them, are logged apart", async () => {
    world();
    const cookie = await signIn();
    const all = await (await get(cookie, `/checkins/${E1}`)).json<ScoresData>();
    expect(all.rows.map((r) => r.wave)).toEqual(["Course Completion", "Baseline", "Baseline"]);
    const text = await (await get(cookie, `/answers/${E1}`)).text();
    expect((JSON.parse(text) as IntakeAnswers).parts).toEqual([{ key: "pcl5", title: "Part A", ask: "How much?", items: [{ n: 1, text: "First", value: 3, label: "A lot" }, { n: 2, text: null, value: null, label: null }] }]);
    expect(text).not.toMatch(/example\.org|555-0100|secret|003WK/);
    answers.answers = () => json({ error: "forbidden" }, 403);
    expect((await get(cookie, `/answers/${E1}`)).status).toBe(403);
    expect(await log()).toEqual([
      { action: "class_checkins.view", record_id: P1, outcome: "ok", detail: null }, { action: "class_answers.view", record_id: P1, outcome: "ok", detail: null },
      { action: "class_answers.view", record_id: E1, outcome: "denied", detail: "forbidden" },
    ]);
  });

  it("log a refusal too, and say when it is their own record", async () => {
    world();
    const cookie = await signIn();
    answers.intake = () => json({ error: "forbidden" }, 403);
    expect((await get(cookie, `/intake/${E1}`)).status).toBe(403);
    answers.intake = () => json({ error: "own_record" }, 403);
    const own = await get(cookie, `/intake/${E1}`);
    expect([own.status, (await own.json<{ error: string }>()).error]).toEqual([403, "own_record"]);
    expect(await log()).toEqual([
      { action: "class_intake.view", record_id: E1, outcome: "denied", detail: "forbidden" }, { action: "class_intake.view", record_id: E1, outcome: "denied", detail: "own_record" },
    ]);
  });

  it("never reach an AI agent", () => expect(JSON.stringify(TOOLS)).not.toMatch(/class.people|intake score|class dashboard/i));
});

describe("in plain words", () => {
  it("says where someone stands", () => {
    expect(nightsText({ attended: 2, madeUp: 1, missed: 0 })).toBe("Came to 2, made up 1");
    expect(nightsText({ attended: 0, madeUp: 0, missed: 0 })).toBeNull();
    expect(nightsText({ attended: null, madeUp: null, missed: null })).toBeNull();
    expect(addedText({ asked: 1, wrote: 2, notes: 0 })).toBe("1 question, 2 workbook entries");
    expect(weekText({ week: 1, state: "absent", makeup: "done" })).toBe("Missed, made up");
  });
  it("shows a made-up class in sample mode", async () => {
    const mock = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: "facilitator" }), cookie = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const at = (p: string) => call(mock, `${LOCAL}/api/class-people${p}`, { cookie });
    const d = await (await at("")).json<ClassPeople>();
    expect(d.people.length).toBeGreaterThan(3);
    for (const p of d.people) expect([p.name, (await at(`/person/${p.id}`)).status, (await at(`/intake/${p.id}`)).status, (await at(`/checkins/${p.id}`)).status, (await at(`/answers/${p.id}`)).status]).toEqual([p.name, 200, 200, 200, 200]);
  });
});
