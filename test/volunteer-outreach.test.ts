// Outreach volunteers (Seth, Dec 31 2026): the rules both sides share, a volunteer's work reaching staff, and what staff get from
// Salesforce. That a volunteer can't reach anyone else's is in member-isolation.test.ts. Everyone here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { APP, Browser, SF_SERVICE, json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { resetOutreachSample } from "../worker/outreach-sample";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { memberSteps } from "../src/lib/steps";
import { todayEt } from "../src/lib/format";
import {
  HAND_REASONS, OUTREACH_HOW, OUTREACH_KINDS, OUTREACH_MAX, OUTREACH_RESULTS, canHand, dayFrom, dayOk, dueOk, inputFrom, outreachProblems, sayCount,
  type HandOver, type MyOutreach, type OutreachDraft, type OutreachStaffList, type OutreachVolunteer,
} from "../src/lib/volunteer-outreach";
import rules from "../salesforce/classes/WCF_OutreachVolunteers.cls?raw";

const LOCAL = "http://localhost:5173", T = todayEt(), RILEY = "003SAMPLE0000009", AVERY = "003SAMPLE0000101", FREE = "a0XSAMPLE000006", HANDED = "a0XSAMPLE000008";
const ENTRY = { day: T, how: "person", kind: "business", who: "Pine Street Books", people: 3, result: "interested", notes: "SECRETWORD about flyers", wants: false, reach: null };
const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action IN ('member.outreach', 'outreach.volunteer') ORDER BY id").all<{ action: string; record_id: string; outcome: string; detail: string | null }>()).results;

beforeEach(async () => {
  resetOutreachSample();
  for (const t of ["sessions", "members", "member_sessions", "oauth_states", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
});
afterEach(() => vi.restoreAllMocks());

describe("the rules both sides share", () => {
  it("are Salesforce's own", () => {
    const set = (name: string) => [...new RegExp(`Set<String> ${name} = new Set<String>\\{([^}]+)\\}`).exec(rules)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(set("HOW")).toEqual(OUTREACH_HOW.map((o) => o.key));
    expect(set("KINDS")).toEqual(OUTREACH_KINDS.map((o) => o.key));
    expect(set("RESULTS")).toEqual(OUTREACH_RESULTS.map((o) => o.key));
    const max = (name: string) => Number(new RegExp(`\\b${name} = (\\d+)`).exec(rules)![1]);
    expect({ title: max("TITLE_MAX"), details: max("DETAILS_MAX"), who: max("WHO_MAX"), notes: max("NOTES_MAX"), reach: max("REACH_MAX"), note: max("NOTE_MAX"), people: max("PEOPLE_MAX"), backDays: max("BACK_DAYS"), aheadDays: max("AHEAD_DAYS") })
      .toEqual({ ...OUTREACH_MAX, entries: undefined, done: undefined });
  });

  it("only a website, partner or volunteer inquiry can be handed over", () => {
    expect([...HAND_REASONS]).toEqual(["Website Inquiry", "Partnership Inquiry", "Volunteer Application"]);
    for (const no of ["High-Risk Assessment", "New Interest", "Requested a Call", "", "website inquiry"]) expect(canHand(no), no).toBe(false);
  });

  it("a day they reached out is one of the last 60, and a due day is from today on", () => {
    for (const [day, ok] of [["2026-12-31", true], ["2027-01-01", false], ["2026-11-01", true], ["2026-10-31", false], ["2026-02-30", false], ["", false], [null, false]] as const) expect(dayOk(day, "2026-12-31"), String(day)).toBe(ok);
    for (const [day, ok] of [["2026-12-31", true], ["2026-12-30", false], ["2028-01-01", true], ["2028-01-02", false], ["soon", false]] as const) expect(dueOk(day, "2026-12-31"), day).toBe(ok);
  });

  it("the form says what is missing beside each part, and sends no contact for WCF unless asked to", () => {
    const blank: OutreachDraft = { day: T, how: null, kind: null, who: " ", people: "", result: null, notes: "", wants: true, reach: "", next: "" };
    expect(Object.keys(outreachProblems(blank, T)).sort()).toEqual(["how", "kind", "reach", "result", "who"]);
    const full: OutreachDraft = { ...blank, how: "call", kind: "veterans", who: " Post 9 ", people: "12", result: "shared", wants: false, reach: "typed, then unticked" };
    expect(outreachProblems(full, T)).toEqual({});
    expect(inputFrom(full)).toEqual({ day: T, how: "call", kind: "veterans", who: "Post 9", people: 12, result: "shared", notes: null, wants: false, reach: null });
    for (const people of ["0", "5001", "1.5", "-3", "ten"]) expect(outreachProblems({ ...full, people }, T), people).toHaveProperty("people");
    expect(outreachProblems({ ...full, next: dayFrom(T, -1) }, T)).toHaveProperty("next");
    expect([sayCount({ records: 1, people: 1 }), sayCount({ records: 0, people: 0 }), sayCount({ records: 1200, people: 3400 })]).toEqual(["1 time, about 1 person", "0 times", "1,200 times, about 3,400 people"]);
  });

  it("is a line under To do only for someone named, due with the first task", () => {
    const task = (due: string | null) => ({ ref: "r", title: "t", details: null, due, fromWcf: true, since: null, inquiry: null });
    const step = (o: Pick<MyOutreach, "named" | "agreed" | "tasks">) => memberSteps({ outreach: o }, "2026-12-31").find((s) => s.kind === "outreach");
    expect(step({ named: false, agreed: false, tasks: [] })).toBeUndefined();
    expect(step({ named: true, agreed: true, tasks: [] })).toBeUndefined();
    expect(step({ named: true, agreed: false, tasks: [] })).toEqual({ kind: "outreach", due: null, agreed: false, count: 0, late: 0 });
    expect(step({ named: true, agreed: true, tasks: [task(null), task("2027-01-04"), task("2026-12-30")] })).toEqual({ kind: "outreach", due: "2026-12-30", agreed: true, count: 3, late: 1 });
  });

  it("is never an AI agent's tool", () => {
    expect(JSON.stringify(TOOLS.map((t) => [t.name, t.description]))).not.toMatch(/outreach.volunteer|hand.*volunteer/i);
  });
});

describe("from the volunteer to staff and back (sample data)", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  let v: Browser, ck = "";
  const mine = async () => (await v.go("/api/member/outreach")).json<MyOutreach>();
  const act = async (step: string, body: unknown) => { const r = await v.post(`/api/member/outreach/${step}`, body); return { status: r.status, body: r.body as unknown as MyOutreach & { error?: string } }; };
  const get = async <X>(p = "") => (await call(e, `${LOCAL}/api/outreach-volunteers${p}`, { cookie: ck })).json<X>();
  let n = 0;
  const post = async (p: string, body: unknown) => {
    const r = await call(e, `${LOCAL}/api/outreach-volunteers${p}`, { method: "POST", cookie: ck, write: true, headers: { "X-WCF-Save": `outreach-test-key-${String(++n).padStart(6, "0")}` }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json<OutreachVolunteer & HandOver & { error?: string }>() };
  };
  beforeEach(async () => {
    v = new Browser(e, LOCAL);
    await v.go("/api/member/sample/supporter");
    ck = cookieFrom(await call(e, `${LOCAL}/auth/login`));
  });

  it("the page is on their menu only while staff have them named, and stopping it closes the page", async () => {
    expect(await (await v.go("/api/member/me")).json()).toMatchObject({ outreach: true, program: false });
    expect((await mine()).tasks).toHaveLength(3);
    expect((await post("/end", { id: RILEY })).body).toMatchObject({ named: { active: false, endedOn: T }, tasks: [expect.anything(), expect.anything()] });
    expect(await (await v.go("/api/member/me")).json()).toMatchObject({ outreach: false });
    expect(await mine()).toMatchObject({ named: false, tasks: [], entries: [], totals: { year: { records: 0 } } });
    expect(await act("save", ENTRY)).toMatchObject({ status: 403, body: { error: "not_named" } });
    expect((await post("/add", { id: RILEY })).body.named).toMatchObject({ active: true, since: T });
    // The inquiry went back to staff for good; the rest is where they left it.
    expect((await mine()).tasks.map((t) => t.title)).not.toContain("Answer a website inquiry");
  });

  it("what they record is on their page and on staff's, with their own totals", async () => {
    const before = await mine(), after = (await act("save", { ...ENTRY, next: dayFrom(T, 7) })).body;
    expect(after.entries[0]).toMatchObject({ who: "Pine Street Books", people: 3, day: T, handledOn: null });
    expect(after.totals.month.people).toBe(before.totals.month.people + 3);
    expect(after.tasks.map((t) => t.title)).toContain("Go back to Pine Street Books");
    expect((await get<OutreachVolunteer>(`/person/${RILEY}`)).entries[0]).toMatchObject({ who: "Pine Street Books", notes: ENTRY.notes });
    // Changed, then taken off.
    const ref = after.entries[0].ref;
    expect((await act("save", { ref, ...ENTRY, result: "later" })).body.entries[0].result).toBe("later");
    expect((await act("remove", { ref })).body.entries.map((x) => x.who)).not.toContain("Pine Street Books");
    expect((await act("remove", { ref })).status).toBe(404);
  });

  it("what they ask WCF to follow up on waits for staff until one of them marks it, and then stays as it was", async () => {
    const w = (await act("save", { ...ENTRY, wants: true, reach: "Sam at the counter" })).body.entries[0];
    const ask = (await get<OutreachStaffList>()).asks.find((a) => a.who === "Pine Street Books")!;
    expect(ask).toMatchObject({ personId: RILEY, name: "Riley Sample", reach: "Sam at the counter" });
    const todo = JSON.stringify(await (await call(e, `${LOCAL}/api/todo`, { cookie: ck })).json());
    expect(todo).toContain("volunteerOutreach");
    expect(todo, "Everything waiting never gets the words").not.toMatch(/Pine Street|SECRETWORD|Sam at the counter/);
    expect((await post("/handled", { record: ask.id })).status).toBe(200);
    expect((await get<OutreachStaffList>()).asks.map((a) => a.id)).not.toContain(ask.id);
    const seen = (await mine()).entries.find((x) => x.ref === w.ref || x.who === "Pine Street Books")!;
    expect(seen.handledOn).toBe(T);
    expect(JSON.stringify(seen), "never who at WCF").not.toContain("Sample Staff");
    expect(await act("remove", { ref: seen.ref })).toMatchObject({ status: 409, body: { error: "handled" } });
  });

  it("an inquiry staff hand over shows how to reach the person, and nothing more once it is taken back", async () => {
    const hand = await get<HandOver>(`/hand/${FREE}`);
    expect(hand).toMatchObject({ stays: false, holder: null });
    expect(hand.message, "staff read the words first").toBeTruthy();
    expect(hand.volunteers.map((x) => x.personId)).toContain(RILEY);
    const body = { outreach: FREE, id: RILEY, details: "Ask about March.", due: dayFrom(T, 2) };
    const holder = (await post("/hand", body)).body.holder!;
    expect(holder).toMatchObject({ personId: RILEY, name: "Riley Sample" });
    expect((await post("/hand", { ...body, id: AVERY })).body.error, "one at a time").toBe("with_volunteer");
    const got = (await mine()).tasks.find((t) => t.details === "Ask about March.")!;
    expect(got.inquiry!.message, "the same words staff saw").toBe(hand.message);
    expect(got.inquiry).toMatchObject({ reason: "Partnership Inquiry", name: "Riverside VFW Post" });
    expect(got.inquiry!.phone ?? got.inquiry!.email).toBeTruthy();
    expect(JSON.stringify(await (await call(e, `${LOCAL}/api/work`, { cookie: ck })).json())).toContain('"withVolunteer":"Riley Sample"');
    expect((await post("/takeback", { task: holder.task })).status).toBe(200);
    expect(JSON.stringify(await mine())).not.toContain("Riverside VFW");
    expect(await act("back", { ref: got.ref, note: null })).toMatchObject({ status: 409, body: { error: "task_gone" } });
  });

  it("a volunteer can give an inquiry back, and can't take off a task from WCF", async () => {
    const t = (await mine()).tasks, inquiry = t.find((x) => x.inquiry)!, wcf = t.find((x) => x.fromWcf && !x.inquiry)!, own = t.find((x) => !x.fromWcf)!;
    expect(await act("drop", { ref: wcf.ref })).toMatchObject({ status: 409, body: { error: "from_wcf" } });
    expect((await act("drop", { ref: own.ref })).body.tasks).toHaveLength(2);
    expect((await act("back", { ref: inquiry.ref, note: "They want a call in Spanish." })).body.tasks).toHaveLength(1);
    expect((await get<HandOver>(`/hand/${HANDED}`)).holder).toBeNull();
    expect((await act("done", { ref: wcf.ref, done: true, note: "Dropped off" })).body).toMatchObject({ tasks: [], done: [{ title: "Bring flyers to the library", note: "Dropped off" }, {}, {}] });
  });

  it("someone new to it agrees to the volunteer policies first, by the version on the page", async () => {
    await post("/end", { id: RILEY });
    resetOutreachSample();
    expect((await get<OutreachVolunteer>("/person/003SAMPLE0000103"))).toMatchObject({ agreedOn: null, named: { active: true } });
    for (const agree of ["2020-01-01", true, null]) expect((await act("agree", { agree })).status, String(agree)).toBe(400);
    expect((await act("agree", { agree: VOLUNTEER_TERMS.version })).body.agreed).toBe(true);
  });

  it("a watch phrase only shows the writer the crisis lines", async () => {
    expect((await act("save", { ...ENTRY, notes: "a sample watch phrase in it" })).body.support).toBe(true);
    expect((await mine()).support).toBe(false);
    expect(JSON.stringify(await get(`/person/${RILEY}`))).not.toContain("support");
    expect(JSON.stringify(await logged())).not.toMatch(/watch|support/);
  });

  it("the activity log gets whose page and the step, never the words", async () => {
    const t = (await mine()).tasks;
    await act("save", { ...ENTRY, task: t.find((x) => x.inquiry)!.ref, finish: true });
    await act("task", { title: "SECRETWORD task", details: null, due: null });
    await post("/task", { id: AVERY, title: "SECRETWORD task", details: "SECRETWORD", due: null });
    await post("/hand", { outreach: FREE, id: RILEY, details: "SECRETWORD", due: null });
    await post("/hand", { outreach: FREE, id: AVERY, details: null, due: null });
    const log = await logged();
    expect(log.map((l) => [l.action, l.record_id, l.outcome, l.detail])).toEqual([
      ["member.outreach", RILEY, "ok", "outreach recorded, task done"], ["member.outreach", RILEY, "ok", "task added"], ["outreach.volunteer", AVERY, "ok", "task given"],
      ["outreach.volunteer", FREE, "ok", "inquiry handed over"], ["outreach.volunteer", FREE, "error", "inquiry handed over: with_volunteer"],
    ]);
    expect(JSON.stringify(log)).not.toMatch(/SECRETWORD|Pine Street|Riley Sample|Avery|Priya|Riverside/);
  });

  it("refuses anything it doesn't know", async () => {
    const key = (await mine()).tasks[0].ref;
    for (const [step, b] of [
      ["save", {}], ["save", { ...ENTRY, how: "telepathy" }], ["save", { ...ENTRY, people: 0 }], ["save", { ...ENTRY, day: dayFrom(T, 1) }], ["save", { ...ENTRY, wants: true }], ["save", { ...ENTRY, reach: "x" }], ["save", { ...ENTRY, finish: true }],
      ["save", { ...ENTRY, who: "x".repeat(121) }], ["save", { ...ENTRY, next: dayFrom(T, -1) }], ["save", { ...ENTRY, contact: AVERY }], ["task", { title: "" }], ["task", { title: "x", due: "soon" }], ["task", { title: "x", id: AVERY }],
      ["done", { ref: key }], ["done", { ref: key, done: false, note: "x" }], ["drop", { ref: key, id: AVERY }], ["back", { ref: key, note: 5 }],
    ] as const) expect((await act(step, b)).status, `${step} ${JSON.stringify(b)}`).toBe(400);
    for (const [p, b] of [["/add", { id: "701SAMPLE0000001" }], ["/add", { id: RILEY, name: "x" }], ["/task", { id: RILEY, title: "" }], ["/task", { id: RILEY, title: "x", due: "2020-01-01" }], ["/hand", { outreach: FREE }], ["/hand", { outreach: "x", id: RILEY }], ["/takeback", {}], ["/handled", { record: "x" }]] as const)
      expect((await post(p, b)).status, `${p} ${JSON.stringify(b)}`).toBe(400);
    for (const p of ["?x=1", "/person/nope", "/hand/nope", `/person/${RILEY}?x=1`]) expect((await call(e, `${LOCAL}/api/outreach-volunteers${p}`, { cookie: ck })).status, p).toBe(400);
    expect((await call(e, `${LOCAL}/api/outreach-volunteers`)).status).toBe(401);
    expect((await call(e, `${LOCAL}/api/outreach-volunteers/end`, { method: "POST", cookie: ck, body: JSON.stringify({ id: RILEY }) })).status, "no app header").toBe(403);
    expect((await get<OutreachStaffList>()).people.find((p) => p.personId === RILEY)!.active).toBe(true);
  });
});

describe("what staff get from Salesforce", () => {
  const ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA", SF = SF_SERVICE.SF_MEMBER_URL, BASE = "/services/apexrest/wcfapp/v1/outreach-volunteers";
  const V = "003WK0000000VOLAAA", TASK = "a1TWK0000000001AAA", REC = "a1EWK0000000001AAA", OUT = "a0XWK0000000001AAA";
  const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, ...SF_SERVICE });
  const LEAK = { phone: "(555) 010-9999", score: 27, createdById: PAT, program: "Resiliency LEAK" };
  const entry = { id: REC, day: "2026-12-20", how: "call", kind: "veterans", who: "Post 9", people: 4, result: "later", notes: null, wants: true, reach: "Lee", handledOn: null, task: null, inquiry: false, ...LEAK };
  const one = (over: Record<string, unknown> = {}) => ({
    personId: V, name: "Vic Volunteer", email: "vic@example.org", named: { active: true, since: "2026-12-01", endedOn: null, by: "LEAK" }, agreedVersion: VOLUNTEER_TERMS.version, agreedOn: "2026-12-02", ...LEAK,
    tasks: [{ id: TASK, title: "Answer a website inquiry", details: null, due: null, fromWcf: true, since: "2026-12-20", inquiry: { name: "Quinn Example", reason: "Website Inquiry", ...LEAK } }, { id: "bad", title: "x" }],
    done: [], moreDone: 0, entries: [{ ...entry, handledBy: null }, { ...entry, how: "telepathy" }], moreEntries: 0, totals: { month: { records: 1, people: 4 }, year: { records: 1, people: 4 } }, ...over,
  });
  let ck = "", answer: (path: string, body: Record<string, unknown> | null) => Response;
  const world = async (): Promise<Seen[]> => {
    const seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "a", refresh_token: "r", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(BASE) ? answer(u.pathname.slice(BASE.length), init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null) : undefined;
    });
    const state = new URL((await call(e, `${APP}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
    ck = cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
    seen.length = 0;
    return seen;
  };
  const get = (p = "") => call(e, `${APP}/api/outreach-volunteers${p}`, { cookie: ck });
  const post = (p: string, body: unknown, key: string | null = "outreach-test-key-9999") => call(e, `${APP}/api/outreach-volunteers${p}`, { method: "POST", cookie: ck, write: true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });

  it("only what the page needs, field by field", async () => {
    answer = (p) => json(p === "/list" ? { people: [{ personId: V, name: "Vic Volunteer", active: true, since: "2026-12-01", endedOn: null, own: false, open: 2, late: 1, inquiries: 1, records: 3, last: "2026-12-20", ...LEAK }, { personId: "x", name: "No" }], asks: [{ ...entry, personId: V, name: "Vic Volunteer", since: "2026-12-20" }], moreAsks: 2, totals: {} } : one());
    await world();
    const all = await (await get()).json<OutreachStaffList>();
    expect(all.people).toEqual([{ personId: V, name: "Vic Volunteer", active: true, since: "2026-12-01", endedOn: null, own: false, open: 2, late: 1, inquiries: 1, records: 3, last: "2026-12-20", account: false }]);
    expect(all).toMatchObject({ asks: [{ id: REC, who: "Post 9", personId: V }], moreAsks: 2, totals: { month: { records: 0, people: 0 } } });
    const p = await (await get(`/person/${V}`)).json<OutreachVolunteer>();
    expect(p.tasks).toHaveLength(1);
    expect(p.entries).toHaveLength(1);
    expect(p.tasks[0].inquiry).toEqual({ name: "Quinn Example", reason: "Website Inquiry" });
    expect(JSON.stringify([all, p])).not.toMatch(/LEAK|9999|005WK|score/);
  });

  it("an answer about someone else, or one it can't read, is never shown", async () => {
    answer = () => json(one({ personId: "003WK0000000OTHAAA" }));
    await world();
    expect((await get(`/person/${V}`)).status).toBe(502);
    answer = () => json({ id: "a0XWK0000000002AAA", stays: false, volunteers: [], holder: null });
    expect((await get(`/hand/${OUT}`)).status).toBe(502);
    answer = () => json({ id: OUT, stays: true, message: "LEAK", volunteers: [], holder: null });
    expect(await (await get(`/hand/${OUT}`)).json(), "no words for one that stays with staff").toEqual({ id: OUT, stays: true, message: null, volunteers: [], holder: null });
    for (const bad of [{}, { people: "x", asks: [] }, one({ tasks: null })]) { answer = () => json(bad); expect((await get()).status).toBe(502); }
  });

  it("someone Salesforce turns away gets nothing, and it is logged", async () => {
    answer = () => json({ error: "forbidden" }, 403);
    await world();
    expect((await get()).status).toBe(403);
    expect((await post("/add", { id: V })).status).toBe(403);
    expect(await logged()).toEqual([{ action: "outreach.volunteer", record_id: V, outcome: "denied", detail: "named: forbidden" }]);
  });

  it("sends a task and an inquiry once, by the page's key, and passes on why one can't go", async () => {
    answer = (p) => json(p === "/hand" ? { id: OUT, stays: false, volunteers: [], holder: { task: TASK, personId: V, name: "Vic Volunteer", since: "2026-12-31", due: null } } : one());
    const seen = await world();
    expect((await post("/task", { id: V, title: " Call  Post 9 ", details: "", due: null }, null)).status, "no key").toBe(400);
    expect((await post("/task", { id: V, title: " Call  Post 9 ", details: "", due: null })).status).toBe(200);
    expect((await post("/hand", { outreach: OUT, id: V, details: "x", due: null })).status).toBe(200);
    expect(seen.map((s) => JSON.parse(s.body!) as unknown)).toEqual([
      { id: V, title: "Call Post 9", details: null, due: null, key: "outreach-test-key-9999" }, { outreach: OUT, id: V, details: "x", due: null, key: "outreach-test-key-9999" },
    ]);
    for (const why of ["stays", "with_volunteer", "not_named", "task_gone"]) {
      answer = () => json({ error: why }, 409);
      const r = await post("/hand", { outreach: OUT, id: V, details: null, due: null });
      expect([r.status, await r.json()], why).toEqual([409, { error: why }]);
    }
  });
});
