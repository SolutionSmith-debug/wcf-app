// Planning classes, staff side (Seth and A.J., Dec 23 2026): the next class, facilitators' notes and time on forms.
// Salesforce is a fake here; every person, class and note is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { cleanChange, cleanRule, shapeMissedBoard, shapeNextClass } from "../worker/next-class";
import { cleanClassNote } from "../worker/class-notes";
import { cleanFormTime, shapeFormTimes } from "../worker/form-time";
import { TOOLS } from "../worker/agent-tools";
import { howLong, missWords, nextInLine, type ClassNotes, type NextClass, type NextPerson, weekList } from "../src/lib/class-plan";
import { datesPanel, datesProblem, monthsOn } from "../src/lib/class-dates";
import { shapeDates } from "../worker/class-dates";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfapp/v1";
const K = "a0YWK0000000001AAA", K2 = "a0YWK0000000002AAA", ANN = "003WK0000000ANNAAA", BO = "003WK00000000BOAAA", SEAT = "a0XWK0000000001AAA", OFFER = "a5OWK0000000001AAA", NOTE = "a5NWK0000000001AAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
/** Things Salesforce should never send on, to prove the app drops them. */
const LEAK = { email: "ann@example.org", phone: "555-010-0000", score: 27, flag: "LEAK", createdById: STAFF };

const person = (over: Record<string, unknown> = {}) => ({ ref: SEAT, state: "enrolled", personId: ANN, name: "Ann Example", since: "2026-11-01", from: null, to: null, fits: null, own: false, before: false, ...LEAK, ...over });
const board = (over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-23T15:00:00Z", today: "2026-12-23", ...LEAK, classes: [{ id: K, name: "Class 9", start: "2027-02-02", ...LEAK }, { id: "nope", name: "x" }],
  cohort: { id: K, name: "Class 9", start: "2027-02-02", dayTime: "Tuesdays, 7 PM", capacity: 12, offering: true, ...LEAK },
  expected: [person(), person({ ref: OFFER, state: "held", personId: BO, name: "Bo Example", from: "2027-01-01", to: "2027-03-01", fits: true }), person({ ref: null }), person({ state: "secret" }), person({ personId: "x" })],
  waiting: [person({ ref: null, state: "waiting", before: true }), person({ state: "enrolled" })], waitingTotal: 1,
  missed: [{ enrollment: SEAT, personId: ANN, name: "Ann Example", cohortId: K2, cohort: "Class 8", weeks: [1, 3, 9, "4"], open: [5], atLimit: true, canMove: true, last: "LEAK 2027", week1: false, flagged: true, keep: false, reason: "LEAK" }, { enrollment: "x" }],
  rule: { misses: 2, inARow: false }, canSetRule: true, ...over,
});
/** What /missed, /keep, /roll and /rule answer: the same, without the seats. */
const missedOnly = () => { const b = board() as Record<string, unknown>; return { asOf: b.asOf, missed: b.missed, rule: b.rule, canSetRule: b.canSetRule, waiting: "LEAK" }; };
const notes = (over: Record<string, unknown> = {}) => ({
  cohort: { id: K, name: "Class 9", status: "Active", start: "2027-02-02", ...LEAK }, choices: ["Took part", "Took a strong part"], ...LEAK,
  people: [
    { personId: ANN, name: "Ann Example", left: false, own: false, ...LEAK, notes: [{ id: NOTE, tookPart: "Took part", text: "Spoke up early.", here: true, cohort: "Class 9", on: "2027-02-10", by: "Pat Staff", ...LEAK }, { id: "x" }] },
    { personId: BO, name: "Bo Example", left: true, own: true, notes: [{ id: NOTE, text: "About the reader" }] }, { personId: "x" },
  ], ...over,
});
let answers: Record<string, () => Response>;
const world = (): Seen[] => outside((u) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)]?.() : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string | undefined, path: string) => call(e, `${APP}/api${path}`, { cookie });
const post = (cookie: string | undefined, path: string, body: unknown, write = true) => call(e, `${APP}/api${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const sent = (seen: Seen[]) => seen.filter((s) => s.method === "POST" && s.url.includes(BASE)).map((s) => [new URL(s.url).pathname.slice(BASE.length), JSON.parse(s.body!) as unknown]);
const log = async (like: string) => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE ?1 ORDER BY id").bind(like).all()).results;
const move = (over: Record<string, unknown> = {}) => ({ cohort: K, out: SEAT, person: BO, reason: "Free that month", ...over });

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = Object.fromEntries(["list", "change", "confirm", "missed", "keep", "roll", "rule"].map((s) => [`next-class/${s}`, () => json(["list", "change", "confirm"].includes(s) ? board() : missedOnly())]));
  for (const s of ["list", "add", "remove"]) answers[`class-notes/${s}`] = () => json(notes());
  answers["form-time/all"] = () => json({ asOf: "2026-12-23T15:00:00Z", forms: [] });
});
afterEach(() => vi.restoreAllMocks());

describe("the next class", () => {
  it("comes through field by field, asked as the staff member", async () => {
    const seen = world(), cookie = await signIn();
    const raw = await (await get(cookie, `/next-class?id=${K}`)).text(), d = JSON.parse(raw) as NextClass;
    expect(d.classes).toEqual([{ id: K, name: "Class 9", start: "2027-02-02" }]);
    expect(d.expected.map((p) => [p.name, p.state, p.ref, p.fits])).toEqual([["Ann Example", "enrolled", SEAT, null], ["Bo Example", "held", OFFER, true]]);
    expect(Object.keys(d.expected[0]).sort()).toEqual(["before", "fits", "from", "name", "own", "personId", "ref", "since", "state", "to"]);
    expect(d.waiting).toHaveLength(1);
    expect(d.missed).toEqual([{ enrollment: SEAT, personId: ANN, name: "Ann Example", cohortId: K2, cohort: "Class 8", weeks: [1, 3], open: [5], atLimit: true, canMove: true, week1: false, flagged: true, keep: false }]);
    expect(raw).not.toMatch(/LEAK|example\.org|555-010|005WK|score/);
    const asked = seen.filter((s) => s.url.includes("next-class"));
    expect(asked.map((s) => [new URL(s.url).search, s.auth])).toEqual([[`?id=${K}`, "Bearer access-1"]]);
    expect(shapeNextClass(board({ cohort: null })).cohort).toBeNull();
    expect(() => shapeNextClass({})).toThrow();
  });

  it("sends each step as checked, and logs the step and the record, never a name or the reason", async () => {
    const seen = world(), cookie = await signIn();
    for (const [step, body] of [["change", move()], ["change", move({ person: null, reason: null })], ["confirm", { offer: OFFER }], ["keep", { enrollment: SEAT, keep: true }], ["roll", { enrollment: SEAT }], ["rule", { misses: 2, inARow: true }]] as const)
      expect((await post(cookie, `/next-class/${step}`, body)).status, step).toBe(200);
    expect(sent(seen)).toEqual([["/next-class/change", move()], ["/next-class/change", move({ person: null, reason: null })], ["/next-class/confirm", { offer: OFFER }],
      ["/next-class/keep", { enrollment: SEAT, keep: true }], ["/next-class/roll", { enrollment: SEAT }], ["/next-class/rule", { misses: 2, inARow: true }]]);
    const rows = await log("next_class%");
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([["next_class.change", BO, "ok", null], ["next_class.change", SEAT, "ok", null], ["next_class.confirm", OFFER, "ok", null],
      ["next_class.keep", SEAT, "ok", null], ["next_class.roll", SEAT, "ok", null], ["next_class.rule", null, "ok", null]]);
    expect(JSON.stringify(rows)).not.toMatch(/Free that month|Example/);
  });

  it("refuses a bad step before Salesforce is asked", async () => {
    const seen = world(), cookie = await signIn();
    for (const b of [move({ cohort: "x" }), move({ out: null, person: null }), move({ person: K }), move({ reason: "x".repeat(256) }), move({ reason: 5 }), { cohort: K, out: SEAT }, { ...move(), by: ANN }, [], "x"])
      expect((await post(cookie, "/next-class/change", b)).status, JSON.stringify(b)).toBe(400);
    for (const [step, b] of [["confirm", {}], ["confirm", { offer: "x" }], ["keep", { enrollment: SEAT }], ["keep", { enrollment: SEAT, keep: "yes" }], ["roll", { enrollment: SEAT, to: K }], ["rule", { misses: 0, inARow: false }], ["rule", { misses: 7, inARow: false }], ["rule", { on: true, misses: 2, inARow: false }]] as const)
      expect((await post(cookie, `/next-class/${step}`, b)).status, `${step} ${JSON.stringify(b)}`).toBe(400);
    for (const q of ["?id=x", `?cohort=${K}`, `?id=${K}&x=1`]) expect((await get(cookie, `/next-class${q}`)).status, q).toBe(400);
    expect(seen.some((s) => s.url.includes(BASE))).toBe(false);
    // Sample ids are for sample data only.
    expect(cleanChange({ cohort: K, out: null, person: "003SAMPLE0000001", reason: null }, false)).toBeNull();
    expect(cleanRule({ misses: 1.5, inARow: false })).toBeNull();
  });

  it("gives whoever runs a class the missed sessions alone, and never reads a broken answer as nobody", async () => {
    const seen = world(), cookie = await signIn();
    answers["next-class/list"] = () => json({ error: "forbidden" }, 403);
    const r = await get(cookie, "/next-class/missed"), d = (await r.json()) as Record<string, unknown>;
    expect([r.status, Object.keys(d).sort()]).toEqual([200, ["asOf", "canSetRule", "missed", "rule"]]);
    expect(d).toMatchObject({ missed: [{ enrollment: SEAT, flagged: true }], rule: { misses: 2, inARow: false } });
    expect(JSON.stringify(d)).not.toMatch(/LEAK|example\.org|555-010/);
    // Keeping someone answers with the same short list, never who is waiting.
    expect(Object.keys((await (await post(cookie, "/next-class/keep", { enrollment: SEAT, keep: true })).json()) as object).sort()).toEqual(["asOf", "canSetRule", "missed", "rule"]);
    expect((await get(cookie, "/next-class/missed?id=x")).status).toBe(400);
    expect(() => shapeMissedBoard({ rule: {} })).toThrow();
    expect(sent(seen)).toEqual([["/next-class/keep", { enrollment: SEAT, keep: true }]]);
    expect([weekList([1]), weekList([1, 3]), weekList([1, 3, 4])]).toEqual(["week 1", "weeks 1 and 3", "weeks 1, 3 and 4"]);
  });

  it("says why a step no longer fits, and nobody without the role gets in", async () => {
    world();
    const cookie = await signIn();
    for (const why of ["needs_reason", "full", "not_offering", "not_available", "changed"]) {
      answers["next-class/change"] = () => json({ error: why }, 409);
      const r = await post(cookie, "/next-class/change", move());
      expect([r.status, await r.json()]).toEqual([409, { error: why }]);
    }
    answers["next-class/change"] = () => json({ error: "something_new" }, 409);
    expect(await (await post(cookie, "/next-class/change", move())).json()).toEqual({ error: "changed" });
    answers["next-class/change"] = () => json({ error: "own_record" }, 403);
    expect(await (await post(cookie, "/next-class/change", move())).json()).toEqual({ error: "own_record" });
    expect((await log("next_class%")).at(-1)).toMatchObject({ outcome: "denied" });
    answers["next-class/list"] = answers["class-notes/list"] = answers["form-time/all"] = () => json({ error: "forbidden" }, 403);
    for (const p of ["/next-class", `/class-notes/${K}`, "/form-time"]) {
      const r = await get(cookie, p);
      expect([r.status, await r.json()], p).toEqual([403, { error: "forbidden" }]);
    }
  });

  it("needs a signed-in member of staff and a same-site request, and is never an agent tool", async () => {
    const seen = world(), cookie = await signIn();
    for (const p of ["/next-class", "/next-class/missed", `/class-notes/${K}`, "/form-time"]) expect((await get(undefined, p)).status, p).toBe(401);
    for (const [p, b] of [["/next-class/change", move()], ["/next-class/roll", { enrollment: SEAT }], [`/class-notes/${K}`, { person: ANN, tookPart: null, text: "x" }]] as const) {
      expect((await post(undefined, p, b)).status, p).toBe(401);
      expect((await post(cookie, p, b, false)).status, p).toBe(403);
    }
    expect(seen.some((s) => s.url.includes(BASE))).toBe(false);
    expect(JSON.stringify(TOOLS)).not.toMatch(/next.?class|class.?note|form.?time/i);
  });

  it("knows who is next in line, and words the rule", () => {
    const w = (over: Partial<NextPerson>): NextPerson => ({ ref: null, state: "waiting", personId: ANN, name: "Ann", since: null, from: null, to: null, fits: null, own: false, before: false, ...over });
    expect(nextInLine([w({ before: true }), w({ fits: false }), w({ personId: BO, fits: true }), w({})])?.personId).toBe(BO);
    expect(nextInLine([])).toBeNull();
    expect([missWords({ misses: 2, inARow: false }), missWords({ misses: 2, inARow: true }), missWords({ misses: 1, inARow: true })]).toEqual(["2 sessions", "2 sessions in a row", "1 session"]);
  });
});

describe("class notes", () => {
  it("show each person's notes field by field, and never a staff member's own", async () => {
    world();
    const cookie = await signIn(), raw = await (await get(cookie, `/class-notes/${K}`)).text();
    expect((JSON.parse(raw) as ClassNotes).people).toEqual([
      { personId: ANN, name: "Ann Example", left: false, own: false, notes: [{ id: NOTE, tookPart: "Took part", text: "Spoke up early.", here: true, cohort: "Class 9", on: "2027-02-10", by: "Pat Staff" }] },
      { personId: BO, name: "Bo Example", left: true, own: true, notes: [] },
    ]);
    expect(raw).not.toMatch(/LEAK|example\.org|About the reader/);
    answers["class-notes/list"] = () => json(notes({ cohort: { id: K2, name: "Other" } }));
    expect((await get(cookie, `/class-notes/${K}`)).status).toBe(502);
  });

  it("are added and removed, and the log never gets the words or the choice", async () => {
    const seen = world(), cookie = await signIn();
    expect((await post(cookie, `/class-notes/${K}`, { person: ANN, tookPart: "Took part", text: " Two\r\nlines " })).status).toBe(200);
    expect((await post(cookie, `/class-notes/${K}/remove`, { note: NOTE })).status).toBe(200);
    expect(sent(seen)).toEqual([["/class-notes/add", { cohort: K, person: ANN, tookPart: "Took part", text: "Two\nlines" }], ["/class-notes/remove", { cohort: K, note: NOTE }]]);
    expect(await log("class_note%")).toEqual([{ action: "class_note.add", record_id: ANN, outcome: "ok", detail: null }, { action: "class_note.remove", record_id: NOTE, outcome: "ok", detail: null }]);
    for (const b of [{ person: K, text: "x" }, { person: ANN, text: "x".repeat(1001) }, { person: ANN, text: 5 }, { person: ANN, tookPart: ["a"] }, { person: ANN, text: "x", by: "me" }]) expect(cleanClassNote(K, b, false), JSON.stringify(b)).toBe("bad_request");
    expect(await (await post(cookie, `/class-notes/${K}`, { person: ANN, tookPart: null, text: "  " })).json()).toEqual({ error: "empty" });
    expect((await post(cookie, `/class-notes/${K}/remove`, { note: "x" })).status).toBe(400);
  });
});

describe("time on forms", () => {
  it("shows nothing worked out for under 5 people, whatever Salesforce sent", () => {
    const f = (people: number | null) => ({ form: "Baseline", people, usual: 900, parts: [{ key: "pcl5", usual: 200 }, { key: "bad key", usual: 5 }], quick: [{ personId: ANN, name: "Ann Example", seconds: 100, on: "2026-12-20", answers: "LEAK" }], ...LEAK });
    const d = shapeFormTimes({ asOf: "x", forms: [f(5), f(4), f(null)] });
    expect(d.forms[0]).toEqual({ form: "Baseline", people: 5, usual: 900, parts: [{ key: "pcl5", usual: 200 }], quick: [{ personId: ANN, name: "Ann Example", seconds: 100, on: "2026-12-20" }] });
    for (const x of d.forms.slice(1)) expect(x).toEqual({ form: "Baseline", people: null, usual: null, parts: [], quick: [] });
  });

  it("takes only seconds and part names from a member's page", () => {
    const ok = { form: "Baseline", parts: { pcl5: 42 }, done: false };
    expect(cleanFormTime(ok)).toEqual(ok);
    expect(cleanFormTime({ ...ok, form: "Service dog application", parts: {}, done: true })).not.toBeNull();
    for (const b of [{ ...ok, form: "Pay/roll" }, { ...ok, parts: { pcl5: 0 } }, { ...ok, parts: { pcl5: 3601 } }, { ...ok, parts: { pcl5: 1.5 } }, { ...ok, parts: { "a b": 5 } }, { ...ok, parts: [5] }, { ...ok, done: 1 }, { ...ok, answers: {} },
      { ...ok, parts: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`p${i}`, 1])) }, null]) expect(cleanFormTime(b as Record<string, unknown>), JSON.stringify(b)).toBeNull();
    expect([45, 60, 190, 3000, 3900, 3600].map(howLong)).toEqual(["45 sec", "1 min", "3 min 10 sec", "50 min", "1 hr 5 min", "1 hr"]);
  });
});

describe("dates a member can pick", () => {
  it("start today or later, run forward and stay within 18 months", () => {
    const t = "2026-12-23";
    expect(datesProblem("2026-12-23", "2027-03-01", t)).toBeNull();
    expect(datesProblem("2027-01-05", "2028-06-23", t)).toBeNull();
    for (const [a, b] of [["", ""], ["2027-01-05", ""], ["2026-12-22", "2027-01-05"], ["2027-02-01", "2027-01-01"], ["2027-01-05", "2028-06-24"]]) expect(datesProblem(a, b, t), `${a} ${b}`).not.toBeNull();
    expect([monthsOn("2026-08-31", 18), monthsOn("2027-01-31", 1)]).toEqual(["2028-02-29", "2027-02-28"]);
  });

  it("show no empty \"Your place\" box for a place in a class whose first day isn't set yet", () => {
    const from = (x: Record<string, unknown>) => shapeDates({ contactId: "003000000000001AAA", from: null, to: null, start: null, dayTime: null, classes: [], ...x });
    // WCF_MemberClassDates says "booked" for a seat in a planned class with no first day: no day to show, nothing to answer.
    const noDay = from({ state: "booked", dayTime: "Tuesdays, 7:00 to 8:30 PM ET" });
    expect([noDay.state, noDay.start]).toEqual(["booked", null]);
    expect(datesPanel(noDay)).toBe(false);
    // Everything that has something to say or pick still shows, and a running class or nothing to pick still doesn't.
    expect(datesPanel(from({ state: "booked", start: "2027-02-02" }))).toBe(true);
    expect(["early", "waiting", "offered"].map((state) => datesPanel(from({ state, start: state === "offered" ? "2027-02-02" : null })))).toEqual([true, true, true]);
    expect(["none", "running"].map((state) => datesPanel(from({ state })))).toEqual([false, false]);
  });
});
