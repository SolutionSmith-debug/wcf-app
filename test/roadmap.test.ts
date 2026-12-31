// The executive roadmap (worker/roadmap.ts). Salesforce (WCF_AppRoadmap) decides who sees which lines; these tests check the rules both
// sides share, how a workbook is read and compared in the browser, and what the Worker refuses, passes on and logs. The workbook and
// every line here are made up: a walking club that doesn't exist.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ROAD, ROAD_KEYS, cleanValue, idsIn, milestoneState, needsLook, nextCode, postLate, relationHeat, relationScore, roadField, sortRows, waitsOn,
  type HeldLine, type HeldLines, type RoadDetail, type RoadItem, type RoadKind, type RoadList, type Values,
} from "../src/lib/roadmap";
import { across, barOf, crosses, inView, lanesOf, quarterMonths, roadYear, yearMonths } from "../src/lib/roadmap-timeline";
import { BookError, compareBook, dayOf, readRoadmap, readTabs, shown } from "../src/lib/roadmap-workbook";
import { TOOLS } from "../worker/agent-tools";
import { cleanBookRows, cleanRoadSave } from "../worker/roadmap";
import { sampleFields, sampleKinds } from "../worker/roadmap-sample";
import apexClass from "../salesforce/classes/WCF_AppRoadmap.cls?raw";
import role from "../salesforce/permissionsets/WCF_Executive_Roadmap.permissionset-meta.xml?raw";
import superAdmin from "../salesforce/permissionsets/WCF_Super_Admin.permissionset-meta.xml?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";
import { zip } from "./zip";

const T = "2027-03-10";
const item = (kind: RoadKind, code: string, values: Values, more: Partial<RoadItem> = {}): RoadItem => ({ id: `a0X${code}`, kind, code, off: false, values, seen: "s", changedOn: null, changedBy: null, ...more });

describe("the rules", () => {
  it("asks each field once, and shows only fields that exist", () => {
    for (const k of ROAD_KEYS) {
      const keys = ROAD[k].fields.map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const q of [...ROAD[k].quick, ...(ROAD[k].later ?? [])]) expect(keys).toContain(q);
      expect(roadField(k, "title")?.required).toBe(true);
      for (const f of ROAD[k].fields) if (f.type === "pick" || f.type === "score") expect(f.options!.length).toBeGreaterThan(1);
    }
  });
  it("says where a milestone stands, and Complete only with the day, the proof and a check", () => {
    const s = (v: Values) => milestoneState(v, T), done = { status: "Complete", done: "2027-03-01", evidence: "https://example.org/x", verified: "2027-03-02" };
    expect(s({ status: "Planned", due: "2027-03-09" })).toBe("late");
    expect(s({ status: "Blocked", due: "2027-03-09" })).toBe("late");
    expect(s({ status: "Blocked", due: "2027-03-10" })).toBe("blocked");
    expect(s({ status: "Awaiting approval", due: "2027-06-01" })).toBe("decision");
    expect(s({ status: "In progress", due: "2027-03-24" })).toBe("soon");
    expect(s({ status: "In progress", due: "2027-03-25" })).toBe("watch");
    expect(s({ status: "Planned" })).toBe("watch");
    expect(s({ status: "Cancelled", due: "2027-01-01" })).toBe("closed");
    expect(s(done)).toBe("done");
    for (const gap of [{ done: null }, { evidence: null }, { evidence: "a folder" }, { verified: null }, { verified: "2027-02-28" }, { verified: "2027-03-11" }]) expect(s({ ...done, ...gap })).toBe("proof");
  });
  it("puts a gate before any score", () => {
    const v = { next: "Call", gate: "Clear", fit: "3", engagement: "3", value: "3", timing: "2", effort: "1" }, h = (more: Values) => relationHeat({ ...v, ...more }, T);
    expect(relationScore(v)).toBe(10);
    expect(relationScore({ ...v, effort: null })).toBeNull();
    expect([h({}), h({ fit: "0" }), h({ fit: "0", engagement: "0" }), h({ next: null }), h({ gate: "Hold" }), h({ gate: "Approval required" })]).toEqual(["pursue", "nurture", "park", "park", "park", "approval"]);
    expect([h({ gate: "Deadline check", due: "2027-03-10" }), h({ gate: "Deadline check", due: "2027-03-09" })]).toEqual(["now", "expired"]);
  });
  it("says what a post is late for", () => {
    const l = (v: Values) => postLate(v, T);
    expect(l({ status: "Planned", due: "2027-03-01" })).toBe("Its day has passed");
    expect(l({ status: "In production", due: "2027-03-20", approval: "2027-03-09" })).toBe("Approval is late");
    expect(l({ status: "Planned", due: "2027-03-30", approval: "2027-03-20", draft: "2027-03-01" })).toBe("Draft is late");
    for (const v of [{ status: "Published", due: "2027-03-01" } as Values, { status: "Hold", due: "2027-03-01" }, { status: "Approved", due: "2027-03-20", approval: "2027-03-09" }, { status: "Planned", due: "2027-04-20", draft: "2027-04-01" }]) expect(l(v)).toBeNull();
  });
  it("puts what needs someone first, and never calls a parked or finished line late", () => {
    const rows = [item("milestone", "M-1", { status: "Planned", due: "2027-09-01" }), item("milestone", "M-2", { status: "Cancelled", due: "2027-01-01" }), item("milestone", "M-3", { status: "Planned", due: "2027-01-01" }), item("milestone", "M-4", { status: "Blocked", due: "2027-09-01" })];
    expect(sortRows(rows, T).map((r) => r.code)).toEqual(["M-3", "M-4", "M-1", "M-2"]);
    expect(rows.map((r) => needsLook(r, T))).toEqual([false, false, true, true]);
    expect(needsLook(item("decision", "D-1", { status: "Open", due: "2027-03-09" }), T)).toBe(true);
    expect(needsLook(item("decision", "D-1", { status: "Decided", due: "2027-03-09" }), T)).toBe(false);
    expect(needsLook(item("relationship", "x", { gate: "Hold", next: "Wait", due: "2027-01-01" }), T)).toBe(false);
    expect(needsLook(item("signal", "x", { priority: "Time-sensitive" }), T)).toBe(true);
    expect(sortRows([item("review", "a", { due: "2027-01-01" }), item("review", "b", { due: "2027-02-01" })], T).map((r) => r.code)).toEqual(["b", "a"]);
  });
  it("knows what a milestone waits on: milestones without proof, open decisions, and IDs nobody has", () => {
    const all = [item("milestone", "M-01", { status: "In progress" }), item("milestone", "M-02", { status: "Complete", done: "2027-01-01", evidence: "https://example.org/x", verified: "2027-01-02" }),
      item("decision", "D-01", { status: "Open" }), item("decision", "D-02", { status: "Decided" }), item("milestone", "M-09", { status: "Planned" }, { off: true })];
    expect(waitsOn({ needs: "m-01, M-02; D-01 and D-02, M-09, SIG-2027-04" }, all, T)).toEqual({ any: true, open: ["m-01", "D-01"], unknown: ["M-09", "SIG-2027-04"] });
    expect(waitsOn({ needs: null }, all, T)).toEqual({ any: false, open: [], unknown: [] });
    expect(idsIn("M-01, M-01 and the 2027 plan")).toEqual(["M-01"]);
  });
  it("gives a new line the next ID the way its kind already counts", () => {
    const all = [item("milestone", "T-01", { lane: "Trail" }), item("milestone", "T-09", { lane: "Trail" }, { off: true }), item("milestone", "G-3", { lane: "Gear" }), item("project", "01", {}), item("project", "12", {}), item("post", "MKT-099", {}), item("review", "2027-03-10-weekly", {}), item("signal", "SIG-20270310-01", {})];
    const n = (k: RoadKind, v: Values = {}) => nextCode(k, v, all, T);
    expect(n("milestone", { lane: "Trail" })).toBe("T-10");
    expect(n("milestone", { lane: "Gear" })).toBe("G-04");
    // A workstream's first milestone never looks like another workstream's.
    expect(n("milestone", { lane: "Training" })).toBe("TR-01");
    expect(n("milestone", { lane: "People" })).toBe("P-01");
    expect(n("milestone")).toBe("M-01");
    expect(n("project")).toBe("13");
    expect(n("post")).toBe("MKT-100");
    expect(n("decision")).toBe("D-01");
    expect(n("signal")).toBe("SIG-20270310-02");
    expect(n("review", { title: "Weekly", due: T })).toBe("2027-03-10-weekly-2");
    expect(n("relationship", { title: "Café Olé & Co." })).toBe("cafe-ole-co");
  });
  it("keeps a value only when it is what the field asks for", () => {
    const c = (k: RoadKind, key: string, v: unknown) => { const r = cleanValue(roadField(k, key)!, v, T); return "ok" in r ? r.ok : `no: ${r.bad}`; };
    expect(c("milestone", "title", "  Mark \u0000 the\ntrail ")).toBe("Mark the trail");
    expect(c("milestone", "next", " One \r\n\r\n\r\n\r\n two\t ")).toBe("One\n\ntwo");
    expect(c("milestone", "next", "   ")).toBeNull();
    expect(c("milestone", "title", "x".repeat(256))).toBe("no: too_long");
    expect(c("milestone", "due", "2027-02-29")).toBe("no: not_a_day");
    expect(c("milestone", "done", "2027-03-11")).toBe("no: future");
    expect(c("milestone", "due", "2027-03-11")).toBe("2027-03-11");
    expect(c("milestone", "status", "complete")).toBe("no: not_a_choice");
    for (const bad of ["http://example.org", "javascript:alert(1)", "https://me:secret@example.org", "https://localhost/x", "example.org"]) expect(c("milestone", "evidence", bad)).toBe("no: not_a_link");
    expect(c("contact", "email", "pat@example.org")).toBe("pat@example.org");
    expect(c("contact", "email", "pat at example")).toBe("no: not_an_email");
    expect(c("project", "progress", "Portal password: walk1234")).toBe("no: login");
    expect(c("milestone", "title", 7)).toBe("no: wrong");
  });
});

// ── a workbook, written by hand ──────────────────────────────────────────────

type Put = string | number | { day: string } | { link: string; text: string } | { formula: string; text?: string } | { bad: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const serial = (day: string) => (Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
function book(tabs: { name: string; rows: (Put | null)[][]; hidden?: true }[]): Record<string, string> {
  const strings: string[] = [], files: Record<string, string> = {}, A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const s = (t: string) => { strings.push(t); return strings.length - 1; };
  tabs.forEach((t, i) => {
    const links: [string, string][] = [];
    const rows = t.rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => {
      const at = `${A[x]}${y + 1}`;
      if (c === null) return "";
      if (typeof c === "number") return `<c r="${at}"><v>${c}</v></c>`;
      if (typeof c === "string") return `<c r="${at}" t="s"><v>${s(c)}</v></c>`;
      if ("day" in c) return `<c r="${at}" s="1"><v>${serial(c.day)}</v></c>`;
      if ("bad" in c) return `<c r="${at}" t="e"><f>X()</f><v>${c.bad}</v></c>`;
      if ("formula" in c) return `<c r="${at}" t="str"><f>${esc(c.formula)}</f><v>${esc(c.text ?? "")}</v></c>`;
      links.push([at, c.link]);
      return `<c r="${at}" t="s"><v>${s(c.text)}</v></c>`;
    }).join("")}</row>`).join("");
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet xmlns:r="r"><sheetData>${rows}</sheetData>${links.length ? `<hyperlinks>${links.map(([at], n) => `<hyperlink ref="${at}" r:id="rId${n + 1}"/>`).join("")}</hyperlinks>` : ""}</worksheet>`;
    if (links.length) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = `<Relationships>${links.map(([, to], n) => `<Relationship Id="rId${n + 1}" Target="${esc(to)}"/>`).join("")}</Relationships>`;
  });
  return {
    ...files,
    "xl/workbook.xml": `<workbook xmlns:r="r"><sheets>${tabs.map((t, i) => `<sheet name="${esc(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"${t.hidden ? ' state="hidden"' : ""}/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${tabs.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
    "xl/sharedStrings.xml": `<sst>${strings.map((t) => `<si><r><t>${esc(t.slice(0, 2))}</t></r><r><t>${esc(t.slice(2))}</t></r></si>`).join("")}</sst>`,
    "xl/styles.xml": `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
  };
}
const HEAD = ["ID", "Deliverable", "Workstream", "Target date", "Status", "Depends on", "Evidence link", "Next action"];
const read = async (tabs: Parameters<typeof book>[0]) => readRoadmap(await readTabs(await zip(book(tabs))), T);

describe("reading a workbook", () => {
  it("knows each tab by its columns, and reads days, links and choices", async () => {
    const b = await read([
      { name: "Anything", rows: [HEAD, ["W-01", "Mark the loop", "Trail", { day: "2027-04-02" }, "Planned", "W-02", { link: "https://example.org/loop", text: "Photo" }, "Buy paint"], ["W-02", "Buy paint & brushes", "Trail", "April 9, 2027", "In progress", null, null, null]] },
      { name: "Who we know", rows: [["Relationship", "Roadmap lane", "Fit", "Engagement", "Value", "Timing", "Effort", "Gate", "One next step"], ["Example Outfitters", "Gear", 3, 2, 3, 1, 0, "Clear", "Ask about tents"]] },
      { name: "Completed", rows: [["ID", "Done"], ["W-00", "Yes"]] }, { name: "Old", hidden: true, rows: [HEAD, ["W-77", "Hidden", "Trail", null, "Planned", null, null, null]] },
    ]);
    expect(b.notes).toEqual([]);
    expect(b.left).toEqual(["Completed"]);
    expect(b.rows).toEqual([
      { kind: "milestone", code: "W-01", values: { title: "Mark the loop", lane: "Trail", due: "2027-04-02", status: "Planned", next: "Buy paint", needs: "W-02", evidence: "https://example.org/loop" } },
      { kind: "milestone", code: "W-02", values: { title: "Buy paint & brushes", lane: "Trail", due: "2027-04-09", status: "In progress", next: null, needs: null, evidence: null } },
      { kind: "relationship", code: "example-outfitters", values: { title: "Example Outfitters", lane: "Gear", gate: "Clear", next: "Ask about tents", fit: "3", engagement: "2", value: "3", timing: "1", effort: "0" } },
    ]);
  });
  it("names what it can't keep, and never guesses", async () => {
    const b = await read([{ name: "Plan", rows: [HEAD,
      ["W-01", "No status", "Trail", null, null, null, null, null], ["W-02", "Odd day", "Trail", "soon", "Planned", null, "in the shared folder", null], ["W-02", "Twice", "Trail", null, "Planned", null, null, null],
      ["", "No ID", "Trail", null, "Planned", null, null, null], ["W-03", { bad: "#REF!" }, "Trail", null, "Planned", null, null, null], ["W-04", "Fine", { bad: "#N/A" }, null, "Planned", null, null, null]] }]);
    expect(b.rows.map((r) => r.code)).toEqual(["W-02", "W-04"]);
    // An empty cell clears a field; one that can't be read leaves it alone.
    expect(b.rows[0].values).not.toHaveProperty("due");
    expect(b.rows[1].values.lane).toBeNull();
    expect(b.notes).toEqual([
      "Plan, row 2: no status, so this row was left out.", 'Plan, row 3: "Target date" isn\'t a full date, so it was left out.', 'Plan, row 3: "Link to the proof" has words but no web address, so it was left out.',
      "Plan, row 4: W-02 is in the workbook twice. The first one counts.", "Plan, row 5: it has no ID, so this row was left out.", "Plan, row 6: no what gets delivered, so this row was left out.",
    ]);
  });
  it("reads the front page's rules and links, and leaves out its counts and its jumps", async () => {
    const b = await read([
      { name: "Dashboard", rows: [["Our roadmap"], ["Name", "Rule"], ["Overdue", 4], ["Go to the plan", { formula: 'HYPERLINK("#gid=5","Open")', text: "Open" }], ["Privacy", "No members' records here."], ["Map folder", { formula: 'HYPERLINK("https://example.org/maps","Open")', text: "Open" }]] },
      { name: "Plan", rows: [HEAD, ["W-01", "Mark the loop", "Trail", null, "Planned", null, null, null]] },
    ]);
    expect(b.rows.filter((r) => r.kind === "guide")).toEqual([
      { kind: "guide", code: "privacy", values: { title: "Privacy", text: "No members' records here.", sourceLink: null } }, { kind: "guide", code: "map-folder", values: { title: "Map folder", text: null, sourceLink: "https://example.org/maps" } },
    ]);
  });
  it("shows a number the way the workbook does", () => {
    expect([shown(1250, '"$"#,##0'), shown(0.85, "0%"), shown(12, "General"), shown(-3.5, "#,##0.00"), shown(serial("2027-04-02"), "m/d/yyyy"), shown(1200, "[$$-409]#,##0")]).toEqual(["$1,250", "85%", "12", "-3.50", "Apr 2, 2027", "$1,200"]);
    const d = (text: string, n: number | null = null) => dayOf({ text, n, link: null });
    expect([d("4/2/2027"), d("2027-04-02"), d("Apr 2, 2027"), d("", serial("2027-04-02")), d("April"), d("2/30/2027"), d("12")]).toEqual(["2027-04-02", "2027-04-02", "2027-04-02", "2027-04-02", null, null, null]);
  });
  it("refuses a file that isn't a workbook it can read", async () => {
    const no = async (b: Uint8Array) => { try { readRoadmap(await readTabs(b), T); return "read"; } catch (e) { return e instanceof BookError ? e.code : String(e); } };
    expect(await no(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toBe("old_format");
    expect(await no(new TextEncoder().encode("hello".repeat(50)))).toBe("bad_file");
    expect(await no(await zip({ "word/document.xml": "<a/>" }))).toBe("bad_file");
    expect(await no(await zip(book([{ name: "Budget", rows: [["Item", "Cost"], ["Tent", 5]] }])))).toBe("no_tabs");
    expect(await no(await zip(book([{ name: "Plan", rows: [HEAD] }]), 900 * 1024 * 1024))).toBe("too_big");
  });
});

describe("comparing a newer workbook", () => {
  const held = (values: Values, sheet: Values | null, more: Partial<HeldLine> = {}): HeldLine => ({ id: "a0X1", kind: "milestone", code: "W-01", off: false, values, sheet, seen: "s", ...more });
  const row = (values: Values, code = "W-01") => ({ kind: "milestone" as const, code, values });
  const base = { title: "Mark the loop", status: "Planned", next: null };

  it("offers only what changed in the workbook, never an edit made in the app", () => {
    const c = compareBook([row(base)], [held({ ...base, status: "Blocked", next: "Call" }, base)]);
    expect([c.changed.length, c.quiet.length, c.same]).toEqual([0, 0, 1]);
  });
  it("offers a change, and says when the app changed the same thing", () => {
    const c = compareBook([row({ ...base, status: "In progress", next: "Paint" })], [held({ ...base, status: "Blocked" }, base)]);
    expect(c.changed[0].differs).toEqual([{ key: "status", was: "Blocked", now: "In progress", clash: true }, { key: "next", was: null, now: "Paint", clash: false }]);
  });
  it("notes what the app already has, so it isn't asked again", () => {
    const c = compareBook([row({ ...base, status: "Blocked" })], [held({ ...base, status: "Blocked" }, base)]);
    expect([c.changed.length, c.quiet.length]).toEqual([0, 1]);
    // A column that is new in the workbook is told apart from one that was empty last time.
    expect(compareBook([row(base)], [held(base, { title: base.title, status: base.status })]).quiet).toHaveLength(1);
  });
  it("finds a line whatever the case of its ID, adds new ones, leaves removed ones off and says what is gone", () => {
    const c = compareBook([row(base, "w-01"), row(base, "W-02"), row(base, "W-03")], [held(base, base), held(base, base, { id: "a0X3", code: "W-03", off: true }), held(base, base, { id: "a0X4", code: "W-04" }), held(base, null, { id: "a0X5", code: "W-05" })]);
    expect([c.same, c.off, c.added.map((a) => a.row.code), c.gone.map((g) => g.code)]).toEqual([1, 1, ["W-02"], ["W-04"]]);
  });
});

// ── the Worker ───────────────────────────────────────────────────────────────

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/roadmap`;
const ID = "a4AWK000001ROADCAA", CHANGE = "a4BWK000001CHNGCAA", KEY = "press-0000000000000001", SEEN = "2027-01-04T14:00:00.123Z";
const line = (over: Record<string, unknown> = {}) => ({
  id: ID, kind: "milestone", code: "W-01", off: false, seen: SEEN, changedOn: SEEN, changedBy: "Sam Staff", secret: "leak-me",
  values: { title: "Mark the loop", status: "Planned", due: "2027-04-02", next: "Line one.\nLine two.", evidence: "javascript:alert(1)", other: "leak-me", quarter: "Q9" }, ...over,
});
const SAVE = { id: ID, kind: "milestone", code: null, values: { status: "In progress" }, note: null, seen: SEEN };
const ADD = { id: null, kind: "milestone", code: "W-02", values: { title: "Buy paint", status: "Planned" }, note: null, seen: null };
const ROW = { id: null, kind: "milestone", code: "W-03", values: { title: "Count the signs", status: "Planned" }, sheet: { title: "Count the signs", status: "Planned", next: null }, seen: null };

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
    if (path === "list") return json({ leadership: false, items: [line(), line({ kind: "budget" }), line({ code: "<b>" }), { id: "odd" }] });
    if (path === "lines") return json({ last: SEEN, lines: [line({ sheet: { title: "Mark the loop", next: null, other: "leak-me" } }), line({ sheet: null })] });
    if (path === "workbook") return json({ done: (body!.rows as { kind: string; code: string }[]).map((r) => ({ kind: r.kind, code: r.code, how: "added", secret: "leak-me" })) });
    return json({ item: line(), history: [
      { id: CHANGE, what: "change", workbook: true, on: SEEN, by: "Sam Staff", note: "A made-up note.", fields: [{ key: "status", was: "Planned", now: "Blocked" }, { key: "other", was: "leak-me", now: null }] }, { id: CHANGE, what: "peeked" }, { id: "odd", what: "add" },
    ] });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/roadmap${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'roadmap.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading from Salesforce", () => {
  it("passes on the fields it knows, and drops a line it can't read", async () => {
    const r = await call(live, `${BASE}/api/roadmap`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as RoadList;
    expect(asked).toEqual([{ method: "GET", path: "list", body: null }]);
    expect(d.leadership).toBe(false);
    expect(d.items).toHaveLength(1);
    // A link that isn't a web address never reaches the page. A choice WCF no longer offers still shows.
    expect(d.items[0].values).toEqual({ title: "Mark the loop", status: "Planned", due: "2027-04-02", next: "Line one.\nLine two.", quarter: "Q9" });
    expect(text).not.toContain("leak-me");
  });
  it("gives one line with every change to it", async () => {
    const r = await call(live, `${BASE}/api/roadmap/${ID}`, { cookie: await signIn() }), text = await r.text();
    expect(asked[0].path).toBe(`one?id=${ID}`);
    expect((JSON.parse(text) as RoadDetail).history).toEqual([{ id: CHANGE, what: "change", workbook: true, on: SEEN, by: "Sam Staff", note: "A made-up note.", fields: [{ key: "status", was: "Planned", now: "Blocked" }] }]);
    expect(text).not.toContain("leak-me");
  });
  it("keeps a cell that was empty last time apart from a column that wasn't there", async () => {
    const d = await (await call(live, `${BASE}/api/roadmap/sheet`, { cookie: await signIn() })).json<HeldLines>();
    expect(d.lines.map((l) => l.sheet)).toEqual([{ title: "Mark the loop", next: null }, null]);
    expect(d.last).toBe(SEEN);
  });
  it("needs a staff sign-in, takes nothing after a question mark, and says no when Salesforce does", async () => {
    for (const p of ["", "/sheet", `/${ID}`]) expect((await call(live, `${BASE}/api/roadmap${p}`)).status).toBe(401);
    const cookie = await signIn();
    for (const p of ["?kind=relationship", "/sheet?all=1", `/${ID}?x=1`, "/not-an-id"]) expect((await call(live, `${BASE}/api/roadmap${p}`, { cookie })).status).toBe(400);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    for (const p of ["", "/sheet", `/${ID}`]) expect((await call(live, `${BASE}/api/roadmap${p}`, { cookie })).status).toBe(403);
    refuse = [404, "not_found"];
    expect((await call(live, `${BASE}/api/roadmap/${ID}`, { cookie })).status).toBe(404);
  });
});

describe("saving", () => {
  it("sends only what changed, and logs the step and the record, never a word of it", async () => {
    expect((await send("", { ...SAVE, note: "A private note." })).status).toBe(200);
    expect((await send("", ADD)).status).toBe(200);
    expect((await send(`/${ID}/off`, { off: true, seen: SEEN })).status).toBe(200);
    expect((await send(`/${ID}/off`, { off: false, seen: SEEN })).status).toBe(200);
    expect((await send("/workbook", { rows: [ROW] }, { key: null })).body).toEqual({ done: [{ kind: "milestone", code: "W-03", how: "added" }] });
    expect(asked.map((a) => a.path)).toEqual(["save", "save", "off", "off", "workbook"]);
    expect(asked[0].body).toEqual({ ...SAVE, note: "A private note.", key: KEY });
    expect(asked[2].body).toEqual({ id: ID, off: true, seen: SEEN, key: KEY });
    expect(asked[4].body).toEqual({ rows: [ROW] });
    const lines = await log();
    expect(lines.map((l) => [l.action, l.record_id, l.outcome])).toEqual([["roadmap.change", ID, "ok"], ["roadmap.add", ID, "ok"], ["roadmap.off", ID, "ok"], ["roadmap.back", ID, "ok"], ["roadmap.workbook", null, "ok"]]);
    for (const word of ["private", "loop", "paint", "signs", "W-0", "In progress"]) expect(JSON.stringify(lines)).not.toContain(word);
  });
  it("refuses anything that isn't on the form, before Salesforce is asked", async () => {
    const no = async (path: string, body: unknown, opts = {}) => (await send(path, body, opts)).status;
    for (const bad of [null, [], {}, { ...SAVE, extra: 1 }, { ...SAVE, kind: "budget" }, { ...SAVE, code: "W-09" }, { ...SAVE, seen: null }, { ...SAVE, id: "../x" }, { ...SAVE, values: { other: "x" } }, { ...SAVE, values: ["x"] }, { ...SAVE, values: { status: 4 } }, { ...SAVE, note: 4 },
      { ...ADD, code: null }, { ...ADD, code: "a b" }, { ...ADD, seen: SEEN }]) expect(await no("", bad)).toBe(400);
    expect(await no("", SAVE, { key: null })).toBe(400);
    expect(await no("", SAVE, { write: false })).toBe(403);
    for (const bad of [{ off: "yes", seen: SEEN }, { off: true }, { off: true, seen: SEEN, note: "x" }]) expect(await no(`/${ID}/off`, bad)).toBe(400);
    for (const rows of [[], [{ ...ROW, extra: 1 }], [ROW, { ...ROW, code: "w-03" }], [{ ...ROW, id: ID }], [{ ...ROW, values: { title: "No status" } }], [{ ...ROW, sheet: { other: "x" } }], Array.from({ length: 26 }, (_, i) => ({ ...ROW, code: `W-${i}` }))]) expect(await no("/workbook", { rows })).toBe(400);
    expect(asked).toEqual([]);
  });
  it("says which box is wrong and why", () => {
    const why = (b: Record<string, unknown>) => cleanRoadSave(b, T);
    expect(why({ ...SAVE, values: { due: "2027-02-30" } })).toEqual({ error: "road_value", field: "due", why: "not_a_day" });
    expect(why({ ...SAVE, values: { title: " " } })).toEqual({ error: "road_value", field: "title", why: "required" });
    expect(why({ ...ADD, values: { title: "x" } })).toEqual({ error: "road_value", field: "status", why: "required" });
    expect(why({ ...SAVE, note: "x".repeat(1001) })).toEqual({ error: "road_value", field: "note", why: "too_long" });
    expect(cleanBookRows({ rows: [ROW] }, T)).toEqual([ROW]);
  });
  it("tells someone when the line changed, went away or is there already", async () => {
    for (const [sf, code] of [["exists", "road_exists"], ["changed", "road_changed"], ["off", "road_off"], ["nothing", "road_nothing"]]) {
      refuse = [409, sf];
      expect(await send("", SAVE)).toEqual({ status: 409, body: { error: code } });
    }
    refuse = null;
    expect(await send("", { ...SAVE, values: {} })).toEqual({ status: 409, body: { error: "road_nothing" } });
    refuse = [403, "forbidden"];
    expect((await send("/workbook", { rows: [ROW] }, { key: null })).status).toBe(403);
    expect((await log()).map((l) => l.outcome)).toEqual(["error", "error", "error", "error", "denied"]);
  });
});

describe("the made-up roadmap", () => {
  const mock = makeEnv({ DEV_MOCK: "1" });
  const post = async (cookie: string, path: string, body: unknown, key: string) => { const r = await call(mock, `${LOCAL}/api/roadmap${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json<RoadDetail & { error?: string }>() }; };
  it("has a line of every kind, with fields that exist", () => {
    expect([...sampleKinds()].sort()).toEqual([...ROAD_KEYS].sort());
    expect(sampleFields()).toBe(true);
  });
  it("can be added to, changed, taken off and put back, with its history", async () => {
    const cookie = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const a = await post(cookie, "", { ...ADD, code: "Z-01" }, "sample-press-000001"), id = a.body.item.id;
    expect([a.status, a.body.history.map((h) => h.what)]).toEqual([200, ["add"]]);
    // The same press again adds nothing.
    expect((await post(cookie, "", { ...ADD, code: "Z-01" }, "sample-press-000001")).body.item.id).toBe(id);
    expect((await post(cookie, "", { ...ADD, code: "z-01" }, "sample-press-000002")).body.error).toBe("road_exists");
    const b = await post(cookie, "", { ...SAVE, id, seen: a.body.item.seen, note: "Paint came" }, "sample-press-000003");
    expect(b.body.history[0]).toMatchObject({ what: "change", note: "Paint came", fields: [{ key: "status", was: "Planned", now: "In progress" }] });
    expect((await post(cookie, "", { ...SAVE, id, seen: a.body.item.seen }, "sample-press-000004")).body.error).toBe("road_changed");
    const c = await post(cookie, `/${id}/off`, { off: true, seen: b.body.item.seen }, "sample-press-000005");
    expect(c.body.item.off).toBe(true);
    expect((await post(cookie, "", { ...SAVE, id, seen: c.body.item.seen }, "sample-press-000006")).body.error).toBe("road_off");
    expect((await post(cookie, `/${id}/off`, { off: false, seen: c.body.item.seen }, "sample-press-000007")).body.history.map((h) => h.what)).toEqual(["back", "off", "change", "add"]);
  });
});

describe("the timeline", () => {
  const m = (code: string, values: Values, more: Partial<RoadItem> = {}) => item("milestone", code, { title: code, lane: "Trails", ...values }, more);
  const span = (r: RoadItem) => { const b = barOf(r); return b && [b.from, b.to]; };
  it("runs a milestone from the start of its quarter to its date, and never makes up a day", () => {
    expect(span(m("A", { quarter: "Q2", due: "2027-06-30" }))).toEqual(["2027-04-01", "2027-06-30"]);
    // Due before its quarter starts, or with no quarter: only its day is known.
    expect(span(m("A", { quarter: "Q3", due: "2027-06-30" }))).toEqual([null, "2027-06-30"]);
    expect(span(m("A", { due: "2027-06-30" }))).toEqual([null, "2027-06-30"]);
    expect(span(m("A", { quarter: "Q2" }))).toBeNull();
    expect(span(item("post", "P", { due: "2027-02-10", draft: "2027-01-27" }))).toEqual(["2027-01-27", "2027-02-10"]);
    expect(span(item("decision", "D", { due: "2027-02-10" }))).toEqual([null, "2027-02-10"]);
  });
  it("shows the year most milestones are due in, and the months around it that something falls in", () => {
    const items = [m("A", { due: "2027-01-15" }), m("B", { due: "2027-12-31" }), m("C", { due: "2026-12-20" }), m("D", { due: "2026-12-21" }, { off: true }), m("E", { due: "2026-12-22" }, { off: true })];
    expect([roadYear(items, "2026-12-31"), roadYear([], "2026-12-31")]).toEqual([2027, 2026]);
    const bars = items.slice(0, 3).map((x) => barOf(x)!), year = yearMonths(bars, 2027, "2027-03-10");
    expect([year[0], year.at(-1), year.length]).toEqual(["2026-12", "2027-12", 13]);
    // A date years away doesn't stretch it.
    expect(yearMonths([barOf(m("F", { due: "2031-01-01" }))!], 2027, "2027-03-10")).toHaveLength(12);
    expect([quarterMonths(2027, "Q1"), quarterMonths(2027, "Q4")]).toEqual([["2027-01", "2027-02", "2027-03"], ["2027-10", "2027-11", "2027-12"]]);
  });
  it("places a day across the months, and stops at the edges", () => {
    const q1 = quarterMonths(2027, "Q1");
    expect([across("2027-01-01", q1), across("2027-03-31", q1, true), across("2027-02-15", q1)]).toEqual([0, 1, 0.5]);
    expect([across("2026-11-01", q1), across("2027-04-01", q1)]).toEqual([0, 1]);
    expect([inView("2027-03-31", q1), inView("2027-04-01", q1)]).toEqual([true, false]);
    const long = { r: m("A", {}), from: "2027-03-20", to: "2027-05-10" };
    expect([crosses(long, q1), crosses(long, quarterMonths(2027, "Q2")), crosses(long, quarterMonths(2027, "Q3"))]).toEqual([true, true, false]);
  });
  it("groups by workstream, the soonest first, and keeps what has no day in sight", () => {
    const lanes = lanesOf([
      m("G-1", { lane: "Gear", due: "2027-06-30" }), m("T-2", { due: "2027-03-31" }), m("T-1", { due: "2027-03-31" }), m("T-3", {}), m("T-4", { due: "2027-01-01" }, { off: true }), m("X", { lane: null, due: "2027-02-01" }),
      item("decision", "D-1", { title: "Pick a color", due: "2027-01-05" }), item("post", "P-1", { title: "Post", due: "2027-01-05" }),
    ], [{ kind: "decision", title: "Decisions" }, { kind: "relationship", title: "Relationships" }]);
    expect(lanes.map((l) => [l.title, l.bars.map((b) => b.r.code), l.undated.map((r) => r.code)])).toEqual([["No workstream", ["X"], []], ["Trails", ["T-1", "T-2"], ["T-3"]], ["Gear", ["G-1"], []], ["Decisions", ["D-1"], []]]);
  });
});

describe("Salesforce and the app agree", () => {
  const set = (name: string) => [...new RegExp(`${name} = new Set<String>\\{([^}]*)\\}`).exec(apexClass)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  it("on the kinds, and on which are leadership's alone", () => {
    expect(set("KINDS")).toEqual([...ROAD_KEYS]);
    expect(set("LEADERSHIP").sort()).toEqual(ROAD_KEYS.filter((k) => ROAD[k].closed).sort());
    for (const k of ROAD_KEYS) expect(ROAD[k].fields.length).toBeLessThanOrEqual(30);
  });
  it("on who may ask: super admins and the role, and no permission set opens the lines themselves", () => {
    for (const p of [role, superAdmin]) expect(p).toContain("<apexClass>WCF_AppRoadmap</apexClass>");
    const all = import.meta.glob("../salesforce/{permissionsets,profiles}/*.xml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const [file, xml] of Object.entries(all)) expect(/WCF_Roadmap_(Item|Change)__c/.test(xml), file).toBe(false);
  });
  it("and no agent ever gets it", () => {
    expect(JSON.stringify(TOOLS.map((t) => [t.name, t.description]))).not.toMatch(/roadmap|milestone/i);
  });
});
