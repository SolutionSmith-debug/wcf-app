// The workbook in the lessons, staff side and shared rules. Salesforce (WCF_AppWorkbook) decides who gets an answer; these
// tests cover what the Worker lets through, what it passes on, what the activity log gets and what it never does. The member
// side's own-record tests are in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { Browser, json, outside, type Seen } from "./member-helpers";
import { TOOLS } from "../worker/agent-tools";
import { readingIn } from "../worker/workbook-data";
import { shapeFront, shapeWhole } from "../worker/workbook";
import { cleanCue, cleanPart, cleanPrompt } from "../worker/workbook-staff";
import { sampleMemberWorkbook, sampleStaffWorkbook } from "../worker/workbook-sample";
import {
  BRANCHES, THOUGHT_TOPICS, byQuestion, bySection, cueWeeks, entryInput, everyWeek, isLesson, lessonsOf, missingOn, promptProblems, saidByLesson, READ_BY,
  partProblems, readingHref, type CueWords, type EntrySaved, type PartWords, type PromptWords, type StaffThought, type WorkbookPage, type WorkbookPrompt,
} from "../src/lib/workbook";
import memberPage from "../src/member/Workbook.tsx?raw";
import notice from "../src/legal/content.tsx?raw";
import apexRules from "../salesforce/classes/WCF_Workbook.cls?raw";
import { draftsOf, forgetDrafts, keepOwnDrafts } from "../src/member/book-drafts";
import { setPageMark } from "../src/lib/page-mark";

const APP = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com", BASE = "/services/apexrest/wcfworkbook/v1";
const Q = "a1WWK0000000Q1AAAA", F = "a1QWK0000000F1AAAA", P = "a1PWK0000000P1AAAA", V = "0123456789abcdef", PERSON = "003WK0000000AAAAAA";
const WORDS: PromptWords = { side: "class", n: 3, section: "Trail words", text: "What does it mean to you?", help: null, shared: true, again: false, carry: false, order: 10 };
const CUE: CueWords = { branch: "Navy", week: 3, cue: "BUOY", meaning: "Rest, then row", use: null, goesWith: "3/4", order: 10 }, C = "a1CWK0000000C1AAAA";
const sfCue = { ...CUE, id: C, version: V, shown: false, createdById: PAT };
const PART: PartWords = { week: 3, title: "Weather and pace", when: "it turns", body: "Slow down.\n\n- One\n- Two", order: 10 }, R = "a1RWK0000000R1AAAA";
const sfPart = { ...PART, id: R, version: V, shown: false, createdById: PAT }, sfLesson = { lesson: "pack-light", week: 1, title: "Pack light", when: null, body: "Less.", order: 500 };
const sfQuestion = { id: Q, side: "class", n: 3, title: "Weather", slide: null, personId: PERSON, person: "Ann Example", text: "secret question", on: "2026-12-20", answered: false, answer: null, answeredBy: null, answeredOn: null, faq: null, createdById: PAT, shared: true };
const sfFaq = { id: F, side: null, question: "What if I miss a week?", answer: "Watch it later.", asked: 2, lastOn: "2026-12-20", ownerId: PAT };
const sfPrompt = { ...WORDS, id: P, version: V, shown: false, answers: 0, used: false, createdById: PAT };

describe("the rules both sides use", () => {
  it("tells members at the top of the workbook, and in the notice, that staff can read what they write, and nowhere that they can't", () => {
    expect(READ_BY).toMatch(/^WCF staff can read what you write here/);
    expect(memberPage.match(/<ReadBy \/>/g)).toHaveLength(3); // the week, under a slide, and the module's whole workbook
    expect(memberPage).not.toMatch(/only you|private|doesn.t read/i);
    expect(notice).toContain("WCF staff can read what you write");
    // Both say what staff do with it, and that words not saved yet stay in the tab.
    expect([READ_BY, notice].map((x) => /to make the lessons/.test(x))).toEqual([true, true]);
    expect(notice.match(/unsaved|haven&rsquo;t saved|not saved yet/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("knows the weeks and the modules", () => {
    expect([lessonsOf("class").length, lessonsOf("dogs").length]).toEqual([7, 20]);
    expect([isLesson("class", 0), isLesson("class", 7), isLesson("dogs", 0), isLesson("dogs", 20), isLesson("class", "3")]).toEqual([false, true, true, false, false]);
  });

  it("groups prompts under their headings, and what people said by lesson and then by question", () => {
    const p = (ref: string, section: string | null): WorkbookPrompt => ({ ref, section, text: ref, help: null, shared: false, again: false, every: false });
    expect(bySection([p("a", "One"), p("b", null), p("c", "One")]).map((s) => [s.section, s.prompts.length])).toEqual([["One", 2], [null, 1]]);
    const t = (n: number, topic: StaffThought["topic"]): StaffThought => ({ id: `${n}`, side: "class", n, title: null, slide: null, personId: null, person: null, text: "x", on: "2026-12-20", kind: topic ? "Thought" : "Answer", topic, asked: null, place: null });
    const g = saidByLesson([t(1, THOUGHT_TOPICS[0]), t(3, THOUGHT_TOPICS[1]), t(3, THOUGHT_TOPICS[0]), t(3, THOUGHT_TOPICS[0]), t(3, null)]);
    expect(g.map((x) => [x.n, x.rows.length])).toEqual([[3, 4], [1, 1]]);
    // Within a lesson: thoughts by topic, notes, then each question in the workbook's order, with everyone's answers together.
    const a = (asked: string, place: number): StaffThought => ({ ...t(3, null), asked, place });
    const all = byQuestion([a("Second", 20), a("First", 10), t(3, THOUGHT_TOPICS[1]), { ...t(3, null), kind: "Note" }, a("Second", 20), t(3, THOUGHT_TOPICS[0]), a("Taken down", null as unknown as number)]);
    expect(all.map((x) => [x.title, x.rows.length])).toEqual([[THOUGHT_TOPICS[0], 1], [THOUGHT_TOPICS[1], 1], ["Notes", 1], ["First", 1], ["Second", 2], ["Taken down", 1]]);
    // Weekly reports fold under the week's own questions; one WCF asked to hear about stays in view.
    expect([{ every: true }, { every: true, shared: true }, {}].map((x) => everyWeek({ ...p("a", null), ...x }))).toEqual([true, false, false]);
  });

  it("knows the same branches as Salesforce, and the weeks a cue goes with", () => {
    const apex = /BRANCHES = new Set<String>\{([^}]*)\}/.exec(apexRules)![1]!.match(/'([^']+)'/g)!.map((x) => x.slice(1, -1));
    expect([...BRANCHES].sort()).toEqual(apex.sort());
    expect(["3", "3/4", "3/5/6", "3/1", "1-6", "1–6", "9"].map(cueWeeks)).toEqual(["Week 3", "Weeks 3 and 4", "Weeks 3, 5 and 6", "Weeks 1 and 3", "Weeks 1 to 6", "Weeks 1 to 6", "9"]);
    expect(cleanCue({ ...CUE })).toEqual(CUE);
    for (const bad of [{ branch: "Pirates" }, { week: 8 }, { week: "3" }, { cue: " " }, { meaning: null }, { cue: "x".repeat(41) }, { order: 0 }]) expect(cleanCue({ ...CUE, ...bad }), JSON.stringify(bad)).toBeNull();
  });

  it("says what a prompt is missing", () => {
    expect(promptProblems(WORDS)).toEqual([]);
    for (const bad of [{ text: " " }, { side: null }, { n: 8 }, { order: 0 }, { order: Number.NaN }, { n: 7, carry: true }, { n: null, carry: true }, { side: "dogs" as const, carry: true }]) expect(promptProblems({ ...WORDS, ...bad }), JSON.stringify(bad)).toHaveLength(1);
    expect(cleanPrompt({ ...WORDS, text: "  What does\nit mean? " })?.text).toBe("What does it mean?");
    for (const bad of [{ shared: "yes" }, { carry: undefined }, { text: "x".repeat(401) }, { n: "3" }, { side: "cats" }]) expect(cleanPrompt({ ...WORDS, ...bad }), JSON.stringify(bad)).toBeNull();
  });
});

describe("the sample keeps the same rules as Salesforce", () => {
  it("gives staff a note under Notes only, and refuses a page that still promised it was private", () => {
    const me = "003SAMPLE0000001", save = { side: "class", n: 5, topic: null, prompt: null, entry: null, slide: null };
    sampleMemberWorkbook("/save", me, { ...save, kind: "Note", text: "zz note zz", shared: true });
    sampleMemberWorkbook("/save", me, { ...save, kind: "Question", text: "zz asked zz", shared: true });
    const staff = JSON.stringify([sampleStaffWorkbook("/questions", null, "Pat"), sampleStaffWorkbook("/said", null, "Pat")]);
    expect(staff).toContain("zz asked zz");
    expect(staff).not.toContain("zz note zz");
    expect(JSON.stringify(sampleStaffWorkbook("/notes", null, "Pat"))).toContain("zz note zz");
    expect(() => sampleMemberWorkbook("/save", me, { ...save, kind: "Note", text: "x", shared: false })).toThrow("changed");
  });
});

describe("what the member's page sends", () => {
  it("names the question when an answer to it is changed, so the change is saved and stays under its question", async () => {
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    expect((await m.go("/api/member/sample")).status).toBe(302);
    const page = await (await m.go("/api/member/workbook/class/3")).json<WorkbookPage>();
    const mine = page.entries.find((x) => x.kind === "Answer" && x.prompt !== null)!;
    expect(page.prompts.map((p) => p.ref)).toContain(mine.prompt);
    // "Change" under an answer saves it this way (Entry in src/member/Workbook.tsx): the kind, the entry and the new words.
    const sent = entryInput("class", 3, { kind: mine.kind, topic: mine.topic, entry: mine, slide: mine.slide, text: "The first mile." });
    const r = await m.post("/api/member/workbook/save", sent);
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    const now = (r.body as unknown as EntrySaved).entry;
    expect([now.text, now.prompt]).toEqual(["The first mile.", mine.prompt]);
    // A note, a question and a thought still go without one, and a new answer names the prompt it was written under.
    expect(entryInput("class", 3, { kind: "Note", text: "x" }).prompt).toBeNull();
    expect(entryInput("class", 3, { kind: "Answer", prompt: page.prompts[0]!, text: "x" }).prompt).toBe(page.prompts[0]!.ref);
    expect((await m.post("/api/member/workbook/save", { ...sent, text: mine.text })).status).toBe(200); // the sample as it was
  });

  it("gives a changed entry back under the ref the page knows it by, so \"Saved.\" has an entry to stand beside", async () => {
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    await m.go("/api/member/sample");
    const page = await (await m.go("/api/member/workbook/class/3")).json<WorkbookPage>();
    // The page keeps each entry, and the message about it, by the entry's ref (Entry and Said in src/member/Workbook.tsx).
    for (const mine of [page.entries.find((x) => x.kind === "Note")!, page.entries.find((x) => x.kind === "Answer" && x.prompt !== null)!]) {
      const r = await m.post("/api/member/workbook/save", entryInput("class", 3, { kind: mine.kind, topic: mine.topic, entry: mine, slide: mine.slide, text: mine.text }));
      expect(r.status, mine.kind).toBe(200);
      expect((r.body as unknown as EntrySaved).entry.ref, mine.kind).toBe(mine.ref);
    }
    // The ref still opens the same entry afterwards.
    const again = await (await m.go("/api/member/workbook/class/3")).json<WorkbookPage>();
    expect(again.entries.map((x) => x.text).sort()).toEqual(page.entries.map((x) => x.text).sort());
  });

  it("lets a member change an answer after WCF took its question down, and still wants a question for a new answer", async () => {
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    await m.go("/api/member/sample");
    const read = async () => (await (await m.go("/api/member/workbook/class/3")).json<WorkbookPage>());
    const before = (await read()).entries.find((x) => x.kind === "Answer" && x.prompt !== null)!;
    type Kept = { id: string; version: string; text: string };
    const kept = () => (sampleStaffWorkbook("/prompts", null, "Pat").prompts as Kept[]).find((p) => p.text === before.asked)!;
    sampleStaffWorkbook("/prompts/hide", { id: kept().id, version: kept().version }, "Pat");
    try {
      // The answer stays in their workbook by the words it was asked in, with no prompt left for the page to name.
      const mine = (await read()).entries.find((x) => x.text === before.text)!;
      expect([mine.kind, mine.prompt, mine.asked]).toEqual(["Answer", null, before.asked]);
      const sent = entryInput("class", 3, { kind: mine.kind, topic: mine.topic, entry: mine, slide: mine.slide, text: "The first mile." });
      expect(sent.prompt).toBeNull();
      const r = await m.post("/api/member/workbook/save", sent);
      expect([r.status, r.body.error]).toEqual([200, undefined]);
      expect((r.body as unknown as EntrySaved).entry.text).toBe("The first mile.");
      expect((await m.post("/api/member/workbook/save", { ...sent, text: before.text })).status).toBe(200);
      // Something new is still refused when the kind and the prompt don't go together.
      const fresh = { side: "class", n: 3, topic: null, entry: null, slide: null, text: "x", shared: true };
      expect((await m.go("/api/member/workbook/save", { body: { ...fresh, kind: "Answer", prompt: null }, headers: { "X-WCF-Save": crypto.randomUUID() } })).status).toBe(400);
      expect((await m.go("/api/member/workbook/save", { body: { ...fresh, kind: "Note", prompt: before.prompt }, headers: { "X-WCF-Save": crypto.randomUUID() } })).status).toBe(400);
      expect((await m.post("/api/member/workbook/save", { ...sent, kind: "Note", prompt: before.prompt })).status).toBe(400);
    } finally {
      sampleStaffWorkbook("/prompts/show", { id: kept().id, version: kept().version }, "Pat");
    }
  });
});

describe("one week of the class workbook", () => {
  it("shows the cues and the branch on their own record, and in Week 7 what they carried forward", async () => {
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    await m.go("/api/member/sample");
    const read = async (at: string) => (await (await m.go(`/api/member/workbook/${at}`)).json<WorkbookPage>());
    const three = await read("class/3");
    expect(three.branches).toEqual(["Coast Guard"]);
    expect(new Set(three.cues.map((c) => c.week))).toEqual(new Set([3, null]));
    expect(three.carried).toEqual([]);
    const seven = await read("class/7");
    expect(seven.carried.map((c) => [c.n, c.text !== null])).toEqual([[1, true], [2, true], [3, false]]);
    expect(await read("dogs/1")).toMatchObject({ cues: [], branches: [], carried: [] });
  });
});

describe("the class workbook to come back to", () => {
  const body = (x: string) => ({ week: 1, title: "Same title", when: null, body: x });
  it("reads what Salesforce holds: nothing without a title or words, and an address of its own for each part", () => {
    const r = readingIn([body("a"), body("b"), { ...body("c"), week: 2 }, { ...body("d"), week: 9 }, { ...body("## Only a heading") }, { ...body("e"), title: "" }, { ...body("f"), lesson: "pack-light" }, { ...body("g"), lesson: "../x" }]);
    expect(r.map((x) => [x.week, x.key])).toEqual([[1, "same-title"], [1, "same-title-2"], [2, "same-title"], [null, "same-title"], [1, "pack-light"], [1, "same-title-3"]]);
    expect(Object.keys(r[0]!).sort()).toEqual(["key", "parts", "title", "week", "when"]);
    expect([readingHref(r[1]!), readingHref(r[3]!)]).toEqual(["/member/class/workbook/1#r-same-title-2", "/member/class/workbook#r-same-title"]);
  });

  const entry = (n: number, on: string, more: object = {}) => ({ id: Q, n, kind: "Note", topic: null, prompt: null, asked: null, slide: null, text: `${n} ${on}`, shared: true, on, answered: false, answer: null, fresh: false, place: null, createdById: PAT, ...more });
  const raw = {
    weeks: [{ n: 1, title: "One" }, { n: 9, title: "Nine" }], reading: [{ ...sfPart }, { ...sfPart, week: null, title: "After" }], missing: 4, carried: [{ n: 2, asked: "Kept?", text: "Yes" }, { n: 8, asked: "x", text: "x" }],
    // The newest first, as Salesforce sends them.
    entries: [entry(1, "2026-12-20"), entry(3, "2026-12-19", { kind: "Question", answered: true, fresh: true, answer: "Because." }), entry(1, "2026-12-18", { kind: "Answer", prompt: P, asked: "Second?", place: 20 }),
      entry(1, "2026-12-17", { kind: "Answer", prompt: P, asked: "First?", place: 10 }), entry(1, "2026-12-16"), entry(0, "2026-12-15"), entry(1, "2026-12-14", { kind: "Diary" })],
  };
  it("gives the front page how much there is in each week, never the words", () => {
    const f = shapeFront(raw);
    expect(f.weeks.map((w) => [w.n, w.title, w.written, w.news])).toEqual([[1, "One", 5, 0], [2, null, 0, 0], [3, null, 1, 1], [4, null, 0, 0], [5, null, 0, 0], [6, null, 0, 0], [7, null, 0, 0]]);
    expect(f.items).toEqual([{ key: "weather-and-pace", week: 3, title: "Weather and pace", when: "it turns" }]);
    expect(f.whole.map((x) => x.title)).toEqual(["After"]);
    expect(f.carried).toEqual([{ n: 2, asked: "Kept?", text: "Yes" }]);
    expect(JSON.stringify(f)).not.toMatch(/Because|Slow down.*Slow down|a1[QPR]WK|005WK/);
    expect(() => shapeFront({ reading: [] })).toThrow(); // an answer that isn't the workbook is trouble, never an empty one
  });

  it("puts what they wrote in the workbook's order on the page to print: each answer where its question is, then the rest by day", () => {
    const w = shapeWhole(raw);
    expect(w.entries.map((e) => [e.n, e.asked ?? e.on])).toEqual([[1, "First?"], [1, "Second?"], [1, "2026-12-16"], [1, "2026-12-20"], [3, "2026-12-19"]]);
    expect(w.entries.at(-1)).toEqual({ n: 3, kind: "Question", topic: null, asked: null, text: "3 2026-12-19", on: "2026-12-19", answered: true, answer: "Because." });
    expect([w.missing, shapeWhole({ ...raw, missing: -2 }).missing]).toEqual([4, 0]);
    expect(JSON.stringify(w)).not.toMatch(/a1[QPR]WK|005WK/);
  });

  it("says what a part is missing, and takes only what can be shown", () => {
    expect(partProblems({ ...PART, title: " ", order: 0 }, [])).toHaveLength(3);
    expect(cleanPart({ ...PART, title: " Weather\nand pace " })).toEqual(PART);
    for (const bad of [{ week: 8 }, { week: "3" }, { week: undefined }, { title: "" }, { title: "x".repeat(101) }, { body: "## Only a heading" }, { body: "x".repeat(8001) }, { order: "10" }]) expect(cleanPart({ ...PART, ...bad }), JSON.stringify(bad).slice(0, 40)).toBeNull();
    expect(cleanPart({ ...PART, week: null, when: null })).toEqual({ ...PART, week: null, when: null });
  });

  it("shows a hidden part in the sample to staff only, and refuses a change from a page that is out of date", () => {
    type Kept = { parts: { id: string; version: string; title: string; shown: boolean }[] };
    const staff = () => (sampleStaffWorkbook("/reading", null, "Pat") as unknown as Kept).parts, mine = () => JSON.stringify(sampleMemberWorkbook("/book", "003SAMPLE0000001", {}));
    const draft = staff().find((p) => !p.shown)!;
    expect(mine()).not.toContain(draft.title);
    const turn = (act: string, p: { id: string; version: string }) => sampleStaffWorkbook(`/reading/${act}`, { parts: [{ id: p.id, version: p.version }] }, "Pat");
    turn("show", draft);
    expect(mine()).toContain(draft.title);
    expect(() => turn("hide", draft)).toThrow();
    turn("hide", staff().find((p) => p.id === draft.id)!);
    expect(mine()).not.toContain(draft.title);
  });
});

describe("words not saved yet", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    forgetDrafts();
  });
  afterEach(() => { forgetDrafts(); setPageMark(null); vi.unstubAllGlobals(); });

  it("stay in this tab for the person who typed them, and go once saved, on sign-out, or when someone else signs in", () => {
    setPageMark("ann");
    draftsOf("class-3").set("all-Note", "half a thought");
    expect(draftsOf("class-3").get("all-Note")).toBe("half a thought");
    expect(draftsOf("class-4").has("all-Note")).toBe(false);
    expect([...kept.values()].join()).toContain("half a thought");
    draftsOf("class-3").delete("all-Note");
    expect(kept.size).toBe(0);
    draftsOf("class-3").set("all-Note", "again");
    setPageMark("bo");
    keepOwnDrafts();
    expect(kept.size).toBe(0);
    expect(draftsOf("class-3").has("all-Note")).toBe(false);
    draftsOf("class-3").set("all-Note", "bo's");
    forgetDrafts();
    expect([kept.size, draftsOf("class-3").has("all-Note")]).toEqual([0, false]);
  });

  it("come back after the page reloads, and a browser that keeps nothing still works", async () => {
    setPageMark("ann");
    kept.set("wcf-workbook-unsaved", JSON.stringify({ who: "ann", words: { "class-3/all-Note": "from before", "class-3/x": 7 } }));
    expect(draftsOf("class-3").get("all-Note")).toBe("from before");
    expect(draftsOf("class-3").has("x")).toBe(false);
    forgetDrafts();
    kept.set("wcf-workbook-unsaved", "{not json");
    expect(draftsOf("class-3").has("all-Note")).toBe(false);
    const no = () => { throw new Error("blocked"); };
    vi.stubGlobal("sessionStorage", { getItem: no, setItem: no, removeItem: no });
    draftsOf("class-3").set("all-Note", "kept in memory");
    expect(draftsOf("class-3").get("all-Note")).toBe("kept in memory");
    expect(forgetDrafts).not.toThrow();
  });
});

describe("removing something from the workbook", () => {
  it("says so where it was, in the list whose button was pressed only, until the next change", async () => {
    const { createElement } = await import("react"), { renderToStaticMarkup } = await import("react-dom/server.edge" as string) as { renderToStaticMarkup: (x: unknown) => string };
    const { Entries } = (await Object.values(import.meta.glob("../src/member/Workbook.tsx"))[0]!()) as { Entries: Parameters<typeof createElement>[0] };
    const e = (ref: string) => ({ ref, kind: "Note", topic: null, prompt: null, asked: null, slide: null, text: `words ${ref}`, on: "2026-12-20", answered: false, answer: null, fresh: false });
    const rows = ["a", "b", "c"].map(e), book = { rows, entries: [rows[0], rows[2]], gone: "b", at: "s2-e-b", msg: { ok: true, text: "Removed." }, busy: false, support: 0, drafts: new Map() };
    const draw = (spot: string, more: object = {}) => renderToStaticMarkup(createElement(Entries, { book: { ...book, ...more }, spot, pick: () => true } as object));
    const here = draw("s2");
    expect(here).not.toContain("words b");
    expect([here.indexOf("words a") < here.indexOf("Removed."), here.indexOf("Removed.") < here.indexOf("words c")]).toEqual([true, true]);
    expect(here.match(/Removed\./g)).toHaveLength(1);
    // A module's page shows the same entry again in its whole workbook.
    expect(draw("all")).not.toMatch(/Removed|words b/);
    expect(draw("s2", { msg: null })).not.toMatch(/Removed|words b/);
  });
});

describe("the staff page", () => {
  let e: ReturnType<typeof makeEnv>, cookie = "", seen: Seen[], answer: (path: string) => Response;
  const get = (p: string) => call(e, `${APP}/api/workbook${p}`, { cookie });
  const post = (p: string, body: unknown, write = true) => call(e, `${APP}/api/workbook${p}`, { cookie, write, method: "POST", body: JSON.stringify(body) });
  const asked = () => seen.filter((s) => s.url.includes(BASE));
  const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'workbook.%'").all()).results;

  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = (p) => {
      if (p === "questions") return json({ sides: ["class", "cats"], questions: [sfQuestion, { ...sfQuestion, id: "nope" }], faqs: [sfFaq], missing: { open: { class: 7, cats: 4 }, done: { class: "9", dogs: 2 } } });
      if (p.startsWith("reading")) return json({ admin: true, parts: [sfPart], lessons: [sfLesson, { ...sfLesson, lesson: "NOT ONE" }], people: 3 });
      if (p.startsWith("cues")) return json({ admin: true, cues: [sfCue], people: 3 });
      if (p === "said" || p.startsWith("said/")) return json({ sides: ["class"], said: [{ ...sfQuestion, kind: "Thought", topic: "What stood out", asked: null }, { ...sfQuestion, kind: "Note", text: "private" }], missing: { class: 12 } });
      if (p === "notes" || p.startsWith("notes/")) return json({ sides: ["class"], notes: [{ ...sfQuestion, kind: "Note", topic: null, asked: null, text: "secret note" }, { ...sfQuestion, kind: "Thought", text: "misplaced" }], missing: { class: 1, dogs: 3 } });
      if (p === "prompts") return json({ sides: ["class"], admin: true, prompts: [sfPrompt] });
      if (p === "answer" || p === "faq/link") return json({ question: { ...sfQuestion, answered: true }, faqs: [sfFaq] });
      if (p.startsWith("faq/")) return json({ id: F, faqs: [sfFaq] });
      return p === "prompts/remove" ? json({ removed: true }) : json(sfPrompt);
    };
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(`${BASE}/`) ? answer(u.pathname.slice(BASE.length + 1)) : undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${new URL(start.headers.get("location")!).searchParams.get("state")!}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs a sign-in, a write needs the app's header, and no list takes a question in its address", async () => {
    for (const p of ["tabs", "questions", "said", "notes", "prompts", "cues", "reading", "said/class/3", "notes/dogs/0"]) {
      expect((await call(e, `${APP}/api/workbook/${p}`)).status).toBe(401);
      expect((await get(`/${p}?person=${PERSON}`)).status).toBe(400);
    }
    expect((await post(`/questions/${Q}/answer`, { answer: "x", change: false }, false)).status).toBe(403);
    expect(asked()).toEqual([]);
  });

  it("passes on questions and thoughts re-shaped, and never a note among them, even if Salesforce sent one", async () => {
    const q = await (await get("/questions")).json<{ sides: string[]; questions: object[]; faqs: object[] }>();
    expect(q.sides).toEqual(["class"]);
    expect(q.questions).toHaveLength(1);
    expect(Object.keys(q.questions[0]!).sort()).toEqual(["answer", "answered", "answeredBy", "answeredOn", "faq", "id", "n", "on", "person", "personId", "side", "slide", "text", "title"]);
    expect(Object.keys(q.faqs[0]!).sort()).toEqual(["answer", "asked", "id", "lastOn", "question", "side"]);
    const s = await (await get("/said")).text();
    expect(s).toContain("What stood out");
    expect(s).not.toMatch(/private|005WK/);
    answer = () => json({ error: "forbidden" }, 403);
    for (const p of ["/tabs", "/questions", "/said", "/notes", "/prompts"]) expect((await get(p)).status).toBe(403);
  });

  it("says how many a list leaves out, for each side, and nothing when Salesforce doesn't say", async () => {
    const missing = async (p: string) => (await (await get(p)).json<{ missing: unknown }>()).missing;
    expect(await missing("/questions")).toEqual({ open: { class: 7, dogs: 0 }, done: { class: 0, dogs: 2 } });
    expect(await missing("/said")).toEqual({ class: 12, dogs: 0 });
    expect(await missing("/notes")).toEqual({ class: 1, dogs: 3 });
    expect([missingOn({ class: 1, dogs: 3 }, null), missingOn({ class: 1, dogs: 3 }, "dogs")]).toEqual([4, 3]);
    answer = () => json({ sides: ["class"], questions: [], said: [], faqs: [] });
    expect([await missing("/questions"), await missing("/said")]).toEqual([{ open: { class: 0, dogs: 0 }, done: { class: 0, dogs: 0 } }, { class: 0, dogs: 0 }]);
  });

  it("says which parts of the page someone gets, and nothing else", async () => {
    answer = () => json({ sides: ["class", "cats"], notes: ["dogs"], admin: "yes", people: 4 });
    expect(await (await get("/tabs")).json()).toEqual({ sides: ["class"], notes: ["dogs"], admin: false });
  });

  it("gives notes on their own, and logs each look without the words or the name", async () => {
    const n = await (await get("/notes")).json<{ notes: { text: string }[] }>();
    expect(n.notes.map((x) => x.text)).toEqual(["secret note"]);
    expect(Object.keys(n.notes[0]!).sort()).toEqual(["asked", "id", "kind", "n", "on", "person", "personId", "place", "side", "slide", "text", "title", "topic"]);
    answer = () => json({ error: "forbidden" }, 403);
    await get("/notes");
    expect(await logged()).toEqual([{ action: "workbook.notes", record_id: null, outcome: "ok", detail: "opened" }, { action: "workbook.notes", record_id: null, outcome: "denied", detail: "opened (forbidden)" }]);
  });

  it("answers a question, or marks it answered in person, and never logs the words", async () => {
    expect((await post(`/questions/${Q}/answer`, { answer: " Secret answer. ", change: false })).status).toBe(200);
    expect((await post(`/questions/${Q}/answer`, { answer: null, change: false })).status).toBe(200);
    expect(asked().map((s) => JSON.parse(s.body!))).toEqual([{ id: Q, answer: "Secret answer.", change: false }, { id: Q, answer: null, change: false }]);
    for (const bad of [{ answer: " ", change: false }, { answer: "x".repeat(2001), change: false }, { answer: "x" }, { answer: "x", change: false, person: PERSON }]) expect((await post(`/questions/${Q}/answer`, bad)).status).toBe(400);
    expect((await post(`/questions/nope/answer`, { answer: "x", change: false })).status).toBe(400);
    expect(asked()).toHaveLength(2);
    const l = await logged();
    expect(l).toEqual([{ action: "workbook.question", record_id: Q, outcome: "ok", detail: "answered" }, { action: "workbook.question", record_id: Q, outcome: "ok", detail: "answered in person" }]);
    expect(JSON.stringify(l)).not.toMatch(/ecret|Ann/);
  });

  it("passes on Salesforce's no: their own question, or one somebody else answered first", async () => {
    for (const code of ["own_record", "answered"]) {
      answer = () => json({ error: code }, 409);
      const r = await post(`/questions/${Q}/answer`, { answer: "x", change: false });
      expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([409, code]);
    }
    expect((await logged()).map((x) => x.outcome)).toEqual(["denied", "denied"]);
  });

  it("keeps the common questions, and puts a member's question with one", async () => {
    const f = { id: null, side: "class", question: " What if\nI miss one? ", answer: null, link: Q };
    expect((await post("/faq", f)).status).toBe(200);
    expect((await post(`/questions/${Q}/faq`, { faq: F })).status).toBe(200);
    expect((await post(`/faq/${F}/remove`, {})).status).toBe(200);
    expect(asked().map((s) => JSON.parse(s.body!))).toEqual([{ ...f, question: "What if I miss one?" }, { id: Q, faq: F }, { id: F }]);
    for (const bad of [{ ...f, question: "" }, { ...f, side: "cats" }, { ...f, link: "x" }, { ...f, contact: PERSON }]) expect((await post("/faq", bad)).status).toBe(400);
    expect(JSON.stringify(await logged())).not.toContain("miss");
  });

  it("saves, shows, hides and deletes a prompt only as it was read", async () => {
    expect((await post("/prompts", { id: null, version: null, ...WORDS })).status).toBe(200);
    for (const act of ["show", "hide", "remove"]) expect((await post(`/prompts/${P}/${act}`, { version: V })).status).toBe(200);
    expect((await post(`/prompts/${P}/burn`, { version: V })).status).toBe(404);
    for (const bad of [{ id: P, version: null }, { shown: true }, { n: 9 }]) expect((await post("/prompts", { id: null, version: null, ...WORDS, ...bad })).status).toBe(400);
    expect(asked()).toHaveLength(4);
    expect((await logged()).map((x) => x.detail)).toEqual(["add", "show", "hide", "remove"]);
  });

  it("reads one week or module alone, and refuses one that isn't there", async () => {
    for (const p of ["/said/class/3", "/notes/dogs/0"]) expect((await get(p)).status, p).toBe(200);
    expect(asked().map((s) => s.url.split(`${BASE}/`)[1])).toEqual(["said/class/3", "notes/dogs/0"]);
    for (const p of ["/said/class/8", "/notes/class/0", "/notes/dogs/20", "/notes/cats/1", "/notes/class/x", "/notes/class/-1"]) expect((await get(p)).status, p).toBe(404);
    expect(asked()).toHaveLength(2);
  });

  it("keeps the branch cues: re-shaped, changed only as they were read, and never in the activity log", async () => {
    expect(await (await get("/cues")).json()).toEqual({ admin: true, cues: [{ ...CUE, id: C, version: V, shown: false }] });
    seen.length = 0;
    expect((await post("/cues", { id: null, version: null, ...CUE, meaning: " Rest,\nthen row " })).status).toBe(200);
    expect((await post("/cues", { id: C, version: V, ...CUE })).status).toBe(200);
    for (const act of ["show", "hide"]) expect((await post(`/cues/${act}`, { branch: "Navy" })).status).toBe(200);
    expect((await post(`/cues/${C}/remove`, { version: V })).status).toBe(200);
    expect(asked().map((s) => [s.url.split(`${BASE}/`)[1], JSON.parse(s.body!)])).toEqual([["cues/save", { id: null, version: null, ...CUE }], ["cues/save", { id: C, version: V, ...CUE }],
      ["cues/show", { branch: "Navy" }], ["cues/hide", { branch: "Navy" }], ["cues/remove", { id: C, version: V }]]);
    for (const [p, bad] of [["/cues", { ...CUE, id: C, version: null }], ["/cues", { ...CUE, id: null, version: null, contact: PERSON }], ["/cues", { ...CUE, id: null, version: null, branch: "Pirates" }],
      ["/cues/show", { branch: "Everyone" }], ["/cues/show", {}], [`/cues/${C}/remove`, {}], ["/cues/nope/remove", { version: V }]] as const) expect((await post(p, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post(`/cues/${C}/burn`, { version: V })).status).toBe(404);
    expect((await post("/cues", { id: null, version: null, ...CUE }, false)).status).toBe(403);
    expect(asked()).toHaveLength(5);
    const l = await logged();
    expect(l.map((x) => x.detail)).toEqual(["add", "edit", "show a branch", "hide a branch", "remove"]);
    expect(JSON.stringify(l)).not.toMatch(/BUOY|Navy|row/);
  });

  it("keeps the reading: re-shaped, changed only as it was read, a week shown in one press, and never its words in the activity log", async () => {
    expect(await (await get("/reading")).json()).toEqual({ admin: true, parts: [{ ...PART, id: R, version: V, shown: false }], lessons: [{ key: "pack-light", week: 1, title: "Pack light", when: null, body: "Less.", order: 500 }] });
    seen.length = 0;
    expect((await post("/reading", { id: null, version: null, ...PART })).status).toBe(200);
    expect((await post("/reading", { id: R, version: V, ...PART, week: null })).status).toBe(200);
    expect((await post("/reading/show", { parts: [{ id: R, version: V }, { id: P, version: V }] })).status).toBe(200);
    expect((await post("/reading/hide", { parts: [{ id: R, version: V }] })).status).toBe(200);
    expect((await post(`/reading/${R}/remove`, { version: V })).status).toBe(200);
    expect(asked().map((s) => [s.url.split(`${BASE}/`)[1], JSON.parse(s.body!)])).toEqual([["reading/save", { id: null, version: null, ...PART }], ["reading/save", { id: R, version: V, ...PART, week: null }],
      ["reading/show", { parts: [{ id: R, version: V }, { id: P, version: V }] }], ["reading/hide", { parts: [{ id: R, version: V }] }], ["reading/remove", { id: R, version: V }]]);
    for (const [p, bad] of [["/reading", { ...PART, id: R, version: null }], ["/reading", { ...PART, id: null, version: null, shown: true }], ["/reading", { ...PART, id: null, version: null, body: "" }], ["/reading/show", { parts: [] }],
      ["/reading/show", { parts: [{ id: R }] }], ["/reading/show", { parts: [{ id: "nope", version: V }] }], ["/reading/show", { week: 3 }], [`/reading/${R}/remove`, {}], ["/reading/nope/remove", { version: V }]] as const) expect((await post(p, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post("/reading/burn", { parts: [{ id: R, version: V }] })).status).toBe(404);
    expect((await post("/reading", { id: null, version: null, ...PART }, false)).status).toBe(403);
    expect(asked()).toHaveLength(5);
    const l = await logged();
    expect(l.map((x) => x.detail)).toEqual(["add", "edit", "show 2 parts", "hide", "remove"]);
    expect(JSON.stringify(l)).not.toMatch(/Weather|Slow down|turns/);
  });

  it("is never an agent tool", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/workbook/i);
  });
});
