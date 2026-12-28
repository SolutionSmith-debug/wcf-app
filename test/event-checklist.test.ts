// The checklist on a large event (A.J. and Seth, Dec 28 2026). Salesforce is a fake here; the list, the people and the event are made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { cleanCheck, shapeList, shapeRows } from "../worker/event-checklist";
import { CHECK_FIELDS, CHECK_KINDS, CHECK_STATES, STATES_OF, cantDecide, dayFrom, doneText, live, pick, tally, undone, type CheckPage } from "../src/lib/event-checklist";
import errorWords from "../src/lib/event-plan-api.ts?raw";
import apexSource from "../salesforce/classes/WCF_AppEventChecklist.cls?raw";
import kindField from "../salesforce/objects/WCF_Event_Check__c/fields/Kind__c.field-meta.xml?raw";
import statusField from "../salesforce/objects/WCF_Event_Check__c/fields/Status__c.field-meta.xml?raw";
import volunteerStaff from "../salesforce/permissionsets/WCF_Volunteer_Staff.permissionset-meta.xml?raw";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com", BASE = "/services/apexrest/wcfeventchecklist/v1";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BIG = "a6PWK0000000001AAA";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
const LEAK = { email: "ann@example.org", createdById: STAFF };

const LIST = {
  version: "test", stops: ["care", "nobody"], functions: [{ id: "run", name: "Running it", usual: "Pat", does: "All of it", ...LEAK }, { id: "care", name: "Safety" }, { id: "bad id!" }],
  gates: [{ id: "A", name: "First", covers: "x", from: -90, to: -30 }, { id: "B", name: "Second", covers: "y", from: -30, to: 0 }, { id: "C", from: "soon" }], measures: [{ id: "net", name: "Left over", ...LEAK }],
  sections: [
    { id: "p1", gate: "A", name: "Part one", hint: "h", release: "r", tasks: [
      { id: "p1-1", name: "One", evidence: "A page", lead: "run", when: "Day -60", days: -60, ...LEAK }, { id: "p1-2", name: "Two", evidence: "A list", lead: "run", also: "care", when: "Weekly" }, { id: "p1-3", name: "No such lead", lead: "zzz" }] },
    { id: "p2", gate: "A", name: "Extra", optional: true, tasks: [{ id: "p2-1", name: "Later", evidence: "z", lead: "care", gate: "B", days: 3 }] },
    { id: "p3", gate: "Z", name: "No such gate", tasks: [] },
  ],
};
const row = (kind: string, key: string, r: Record<string, unknown> = {}) => ({ kind, key, ...r });
const answer = (over: Record<string, unknown> = {}) => ({ large: BIG, today: "2027-03-01", list: LIST, rows: [row("task", "p1-1", { status: "Verified", words: "Page 2", by: "Pat Staff", doneOn: "2027-02-01", ...LEAK }), row("other", "x"), row("task", "no key!")], ...over });

let salesforce: () => Response;
const world = (): Seen[] => outside((u) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/`) ? salesforce() : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string, id = BIG) => call(e, `${APP}/api/event-checklist/${id}`, { cookie });
const post = (cookie: string, path: string, body: unknown, write = true) => call(e, `${APP}/api/event-checklist/${BIG}${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });

beforeEach(async () => {
  salesforce = () => json(answer());
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
});
afterEach(() => { vi.unstubAllGlobals(); });

const TASK = { what: "task", key: "p1-1", status: "Verified", person: null, due: null, words: "Page 2" };

describe("the checklist's routes", () => {
  it("gives the list and the rows, field by field, only for the large event asked about", async () => {
    world();
    expect((await call(e, `${APP}/api/event-checklist/${BIG}`)).status).toBe(401);
    const cookie = await signIn(), r = await get(cookie), d = (await r.json()) as CheckPage;
    expect(r.status).toBe(200);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|createdById/);
    expect(d.list.parts.map((p) => [p.id, p.items.map((i) => i.id)])).toEqual([["p1", ["p1-1", "p1-2"]], ["p2", ["p2-1"]]]);
    expect(d.list.parts[1].items[0]).toMatchObject({ gate: "B", days: 3 });
    expect([d.list.leads.length, d.list.gates.length, d.list.stops]).toEqual([2, 2, ["care"]]);
    expect(d.rows).toHaveLength(1);
    expect((await get(cookie, "nope")).status).toBe(400);
    salesforce = () => json(answer({ large: "a6PWK0000000009AAA" }));
    expect((await get(cookie)).status).toBeGreaterThanOrEqual(500);
  });

  it("sends one change with the fields its kind has, and logs the kind only", async () => {
    const seen = world(), cookie = await signIn();
    for (const b of [TASK, { what: "lead", key: "run", person: "Zelda Private", backup: null }, { what: "gate", key: "final", status: "Hold", person: "Zelda Private", on: "2027-03-01", words: "secret words" }]) {
      expect((await post(cookie, "/save", b)).status).toBe(200);
      expect(JSON.parse(seen.at(-1)!.body!)).toEqual({ large: BIG, ...b });
    }
    expect((await post(cookie, "/remove", { what: "decision", key: "q1" })).status).toBe(200);
    expect((await post(cookie, "/save", TASK, false)).status).toBe(403);
    const log = (await env.DB.prepare("SELECT action, record_id, detail, outcome FROM audit_log WHERE action LIKE 'large_event.check%' ORDER BY id").all()).results;
    expect(log.map((x) => [x.action, x.detail])).toEqual([["large_event.check_task", "change"], ["large_event.check_lead", "change"], ["large_event.check_gate", "change"], ["large_event.check_decision", "remove"]]);
    expect(JSON.stringify(log)).not.toMatch(/Zelda|secret|p1-1/);
  });

  it("refuses what doesn't fit before Salesforce is asked", async () => {
    const bad: [unknown, string][] = [
      [null, "bad_request"], [{ ...TASK, what: "x" }, "bad_request"], [{ ...TASK, key: "a b" }, "bad_request"], [{ ...TASK, by: "Me" }, "bad_request"], [{ ...TASK, doneOn: "2027-01-01" }, "bad_request"],
      [{ ...TASK, status: "Go" }, "bad_status"], [{ ...TASK, status: null }, "bad_status"], [{ ...TASK, due: "2027-02-30" }, "bad_due"], [{ ...TASK, words: "x".repeat(1001) }, "bad_words"], [{ ...TASK, person: "x".repeat(81) }, "bad_person"],
      [{ what: "gate", key: "A", status: "Go", person: "P", on: "soon", words: null }, "bad_day"], [{ what: "decision", key: "q", status: "Open", words: "x", note: "x".repeat(256) }, "bad_note"],
    ];
    for (const [b, error] of bad) expect(cleanCheck(b as Record<string, unknown>), JSON.stringify(b)).toEqual({ error });
    world();
    const cookie = await signIn();
    for (const b of [{ what: "task", key: "p1-1" }, { what: "decision" }, { what: "decision", key: "q", id: "x" }]) expect((await post(cookie, "/remove", b)).status).toBe(400);
  });

  it("passes on Salesforce's reasons, each with its own words", async () => {
    world();
    const cookie = await signIn();
    for (const code of ["no_checklist", "needs_words", "needs_person", "needs_note", "item_blocked", "bad_due", "bad_day", "bad_words"]) {
      salesforce = () => json({ error: code }, code === "item_blocked" ? 409 : 400);
      const r = await post(cookie, "/save", TASK);
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
      expect(errorWords).toContain(`case "${code}":`);
    }
    salesforce = () => json({ error: "forbidden" }, 403);
    expect((await get(cookie)).status).toBe(403);
  });
});

describe("what the checklist works out", () => {
  const page = (rows: Record<string, unknown>[]): CheckPage => ({ today: "2027-03-01", list: shapeList(LIST), rows: shapeRows(rows) }), days = { start: "2027-04-10", end: "2027-04-12" };

  it("counts back from the first day and on from the last", () => {
    expect([dayFrom(days, -10), dayFrom(days, 0), dayFrom(days, 7)]).toEqual(["2027-03-31", "2027-04-10", "2027-04-19"]);
  });
  it("gives an item its own owner and day, or the lead's and the usual one", () => {
    const l = live(page([row("lead", "run", { person: "Pat" }), row("task", "p1-2", { status: "At risk", person: "Bo", due: "2027-02-20" })]), days);
    expect(l.items.map((i) => [i.id, i.owner, i.due, i.late])).toEqual([["p1-1", "Pat", "2027-02-09", true], ["p1-2", "Bo", "2027-02-20", true]]);
    expect(live(page([]), days).items[1]).toMatchObject({ due: null, late: false, owner: null });
  });
  it("leaves an optional part out until it's used", () => {
    expect(live(page([]), days).items).toHaveLength(2);
    const l = live(page([row("section", "p2", { status: "Used" })]), days);
    expect(l.gates.map((g) => g.items.map((i) => i.id))).toEqual([["p1-1", "p1-2"], ["p2-1"]]);
    expect(live(page([row("section", "p1", { status: "Not used" })]), days).items).toHaveLength(0);
  });
  it("counts what isn't needed apart, and a done item is never late", () => {
    const l = live(page([row("task", "p1-1", { status: "Verified" }), row("task", "p1-2", { status: "Not applicable" })]), days), t = tally(l.items);
    expect(t).toEqual({ all: 2, verified: 1, off: 1, risk: 0, blocked: 0, late: 0, left: 0 });
    expect(doneText(t)).toBe("1 of 1 verified, 1 not needed");
  });
  it("allows no go over something blocked, and only a hold over a safety item", () => {
    const at = (rows: Record<string, unknown>[]) => live(page(rows), days).items;
    expect(cantDecide(at([]), ["care"])).toEqual([]);
    expect(cantDecide(at([row("task", "p1-1", { status: "Blocked" })]), ["care"])).toEqual(["Go", "Closed"]);
    const safety = at([row("task", "p1-2", { status: "Blocked" })]), go = (status: string) => shapeRows([row("gate", "A", { status })])[0];
    expect(cantDecide(safety, ["care"])).toEqual(["Go", "Conditional", "Closed"]);
    expect([undone(go("Go"), safety, ["care"]), undone(go("Hold"), safety, ["care"]), undone(null, safety, ["care"])]).toEqual([true, false, false]);
  });
  it("shows what to do next, soonest first, and one lead's work with what they help on", () => {
    const l = live(page([row("task", "p1-2", { status: "Blocked" })]), days).items;
    expect(pick(l, "next", "", "2027-03-01").map((i) => i.id)).toEqual(["p1-1", "p1-2"]);
    expect(pick(l, "late", "", "2027-03-01").map((i) => i.id)).toEqual(["p1-1"]);
    expect(pick(l, "trouble", "care", "2027-03-01").map((i) => i.id)).toEqual(["p1-2"]);
    expect(pick(l, "all", "care", "2027-03-01").map((i) => i.id)).toEqual(["p1-2"]);
  });
});

describe("Salesforce's side of it", () => {
  const names = (xml: string) => [...xml.matchAll(/<fullName>([^<]+)<\/fullName>/g)].map((m) => m[1]).slice(1);
  const quoted = (s: string) => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  it("has the same kinds, fields and choices as the app", () => {
    expect(names(kindField)).toEqual([...CHECK_KINDS]);
    expect(names(statusField).sort()).toEqual([...CHECK_STATES].sort());
    const block = (name: string) => apexSource.slice(apexSource.indexOf(` ${name} = new Map`)).split("\n    };")[0];
    const map = (name: string) => Object.fromEntries([...block(name).matchAll(/'(\w+)' => new List<String>\{([^}]*)\}/g)].map((m) => [m[1], quoted(m[2])]));
    expect(map("FIELDS")).toEqual(CHECK_FIELDS);
    expect(map("STATES")).toEqual(STATES_OF);
  });
  it("is for the event role, and never an agent tool", () => {
    for (const x of ["<apexClass>WCF_AppEventChecklist</apexClass>", "<field>WCF_Event_Check__c.Words__c</field>", "<object>WCF_Event_Check__c</object>"]) expect(volunteerStaff).toContain(x);
    expect(TOOLS.some((t) => /checklist|gate|event_check/i.test(t.name))).toBe(false);
  });
});
