// The executive roadmap (Seth, Dec 30 2026: "Make this a new tab underneath organization. Make it editable and updatable."): WCF's
// milestones for the year, the decisions they wait on, the numbers to reach, who owns each project, and what to post when. It was a
// workbook with a tab for each. Shared by the Worker (worker/roadmap.ts) and the pages. Each kind's fields are listed once, here: the
// tables, the forms, the checks and the workbook reader all go by this list. What WCF wrote is in Salesforce only (WCF_AppRoadmap).
// No browser or Worker globals here.

import { addDays } from "./format";
import { holdsLogin } from "./registrations";

export const ROAD_KEYS = ["milestone", "decision", "measure", "project", "review", "post", "relationship", "signal", "contact", "guide"] as const;
export type RoadKind = (typeof ROAD_KEYS)[number];
export const isRoadKind = (x: unknown): x is RoadKind => ROAD_KEYS.some((k) => k === x);

/** ids: other lines by their ID ("M-01, M-02"). link: an https address, opened as a button. score: 0 to 3. */
export type RoadType = "text" | "area" | "date" | "pick" | "score" | "ids" | "link" | "email";
export interface RoadField {
  key: string; label: string; type: RoadType; max: number;
  /** How the workbook's column starts, in plain lower-case words. "*" in front: anywhere in it. */
  heads: string[];
  options?: readonly string[]; hint?: string; required?: true;
  /** A day something happened, so never one still to come. */
  past?: true;
}
export interface RoadKindInfo {
  one: string; many: string; tab: string;
  /** Lines have an ID people use ("M-01"), and what a new one starts with. */
  prefix: string | null;
  /** Leadership only (Seth, Dec 30 2026: "Leadership, plus people I pick"; relationships stay with leadership). Keep in step with WCF_AppRoadmap.LEADERSHIP. */
  closed?: true;
  fields: RoadField[];
  /** The few fields people change as work goes on. The rest are under "Change the details". */
  quick: string[];
  /** Not asked when a line is added: they are for afterwards. */
  later?: string[];
  /** The columns that tell a workbook tab is this kind. */
  sheets: string[][];
}

const text = (key: string, label: string, heads: string[], max = 255, more: Partial<RoadField> = {}): RoadField => ({ key, label, type: "text", max, heads, ...more });
const area = (key: string, label: string, heads: string[], more: Partial<RoadField> = {}): RoadField => ({ key, label, type: "area", max: 2000, heads, ...more });
const day = (key: string, label: string, heads: string[], more: Partial<RoadField> = {}): RoadField => ({ key, label, type: "date", max: 10, heads, ...more });
const pick = (key: string, label: string, heads: string[], options: readonly string[], more: Partial<RoadField> = {}): RoadField => ({ key, label, type: "pick", max: 40, heads, options, ...more });
const link = (key: string, label: string, heads: string[], more: Partial<RoadField> = {}): RoadField => ({ key, label, type: "link", max: 1000, heads, ...more });
const ids = (key: string, label: string, heads: string[]): RoadField => ({ key, label, type: "ids", max: 255, heads, hint: "Their IDs, with commas between them." });
const score = (key: string, label: string, hint: string): RoadField => ({ key, label, type: "score", max: 1, heads: [key], options: ["0", "1", "2", "3"], hint });

const LEAD = "Who leads it. Say if it is only proposed.";

export const ROAD: Record<RoadKind, RoadKindInfo> = {
  milestone: {
    one: "milestone", many: "milestones", tab: "Workflow", prefix: "M-", sheets: [["deliverable", "target date"]],
    quick: ["status", "due", "next", "done", "evidence", "verified"], later: ["done", "evidence", "verified"],
    fields: [
      text("title", "What gets delivered", ["deliverable"], 255, { required: true }), text("lane", "Workstream", ["workstream"], 120), pick("quarter", "Quarter", ["window"], ["Q1", "Q2", "Q3", "Q4"]),
      day("due", "Target date", ["target date"]), text("basis", "What the date is based on", ["date basis"]), text("lead", "Lead", ["proposed lead", "lead"], 160, { hint: LEAD }),
      pick("status", "Status", ["status"], ["Planned", "In progress", "Blocked", "Awaiting approval", "Complete", "Cancelled"], { required: true }),
      area("next", "Next action", ["next action"]), area("accept", "What shows it is done", ["acceptance evidence"]), ids("needs", "Waits on", ["depends on"]), area("gate", "Approval or gate", ["approval"]),
      day("done", "Completed on", ["actual completion"], { past: true }), link("evidence", "Link to the proof", ["evidence link"], { hint: "Where someone can see that it is done. It starts with https." }),
      day("verified", "Proof checked on", ["verified on"], { past: true }),
    ],
  },
  decision: {
    one: "decision", many: "decisions", tab: "Decisions", prefix: "D-", sheets: [["decision needed"]],
    quick: ["status", "due", "outcome"], later: ["outcome"],
    fields: [
      text("title", "Decision needed", ["decision needed"], 255, { required: true }), ids("milestones", "Milestones it is about", ["roadmap ids"]), text("lead", "Who decides", ["decision owner"], 160),
      pick("status", "Status", ["status"], ["Open", "Decided", "Deferred", "Closed"], { required: true }), day("due", "Review by", ["review by"]), text("basis", "What the date is based on", ["basis"]),
      area("outcome", "What was decided, and where it is written down", ["outcome"]),
    ],
  },
  measure: {
    one: "measure", many: "measures", tab: "Scorecard", prefix: null, sheets: [["measure", "annual target"]],
    quick: ["actual", "evidence"], later: ["actual"],
    fields: [
      text("title", "Measure", ["measure"], 255, { required: true }), ...["q1", "q2", "q3", "q4"].map((q) => text(q, `${q.toUpperCase()} target`, [q], 40)),
      text("target", "Target for the year", ["annual target"], 40), text("actual", "Verified so far", ["verified actual"], 40, { hint: "Only a number someone has checked." }),
      area("evidence", "Where to check it", ["evidence"]),
    ],
  },
  project: {
    one: "project", many: "projects", tab: "Project ownership", prefix: "P-", sheets: [["project workstream", "accountable lead"], ["project", "owner"]],
    quick: ["progress", "checkpoint", "next"],
    fields: [
      text("title", "Project", ["project"], 255, { required: true }), text("lead", "Lead", ["accountable lead", "owner"], 160, { hint: LEAD }), area("support", "Support and who decides", ["support"]),
      area("progress", "Where it stands", ["verified progress", "status"]), area("checkpoint", "Next checkpoint", ["next checkpoint"]), area("next", "What comes next", ["next deliverable", "next action"]),
      area("docs", "Sheets, documents and proof", ["sheets docs"]), link("source", "Working file", ["open source", "review links"]), link("source2", "Second file", []), text("access", "Who may see its files", ["access"]),
    ],
  },
  review: {
    one: "review", many: "reviews", tab: "Review log", prefix: null, sheets: [["cadence", "leadership decisions"]],
    quick: ["followup", "notes"],
    fields: [
      text("title", "Kind of review", ["cadence"], 120, { required: true, hint: "Weekly, monthly, handoff." }), day("due", "Day of the review", ["review date"], { required: true }), area("changes", "What changed in the work", ["workflow changes"]),
      area("decisions", "What leadership decided", ["leadership decisions"]), area("followup", "Next review and follow-up", ["next review"]), area("notes", "Proof and notes", ["evidence"]),
    ],
  },
  post: {
    one: "post", many: "posts", tab: "Marketing calendar", prefix: "MKT-", sheets: [["publish date", "observance"]],
    quick: ["status", "caption", "asset", "posted"], later: ["asset", "posted"],
    fields: [
      text("title", "Day or campaign", ["observance"], 255, { required: true }), day("due", "Goes out on", ["publish date"]),
      pick("status", "Status", ["status"], ["Planned", "In production", "Awaiting approval", "Approved", "Scheduled", "Published", "Hold", "Cancelled"], { required: true }),
      area("caption", "Caption", ["copy ready caption", "caption"]), day("draft", "Draft due", ["content draft due"]), day("approval", "Approval due", ["approval due"]), text("lane", "Who it is for", ["audience"], 120),
      text("tone", "Tone", ["editorial tone"], 60), text("lead", "Who makes it", ["production owner"], 160), text("clearance", "Who clears it", ["review clearance"]), area("creative", "Picture or video", ["creative deliverable"]),
      area("basis", "How sure the date is", ["date basis"]), link("source", "Where the date comes from", ["date source"]), link("asset", "Approved picture or video", ["approved asset"]), link("posted", "The post itself", ["posted url"]),
    ],
  },
  relationship: {
    one: "relationship", many: "relationships", tab: "Relationship heat map", prefix: null, closed: true, sheets: [["relationship", "fit", "engagement"]],
    quick: ["gate", "next", "due"],
    fields: [
      text("title", "Relationship", ["relationship"], 255, { required: true }), text("lane", "Workstream", ["roadmap lane"], 120), ids("milestones", "Milestones it helps", ["milestone ids"]), text("lead", "Lead", ["proposed lead"], 160, { hint: LEAD }),
      pick("gate", "Gate", ["gate"], ["Clear", "Approval required", "Awaiting decision", "Deadline check", "Hold", "Closed"], { hint: "What has to happen before anyone reaches out." }),
      area("next", "One next step, or why to wait", ["one next step"]), day("due", "Look at it again on", ["review date"]),
      score("fit", "Fit", "How well it fits WCF's work."), score("engagement", "Engagement", "How much they are in touch now."), score("value", "Value", "What it could bring."), score("timing", "Timing", "How good now is."), score("effort", "Effort", "What it takes. This one counts against."),
      area("context", "What is verified", ["verified context"]), area("counterpart", "Who to talk to there, and who decides", ["verified counterpart"]),
      area("role", "Proof of their role", ["role evidence"]), link("roleLink", "Link for the proof", ["role evidence"]), link("sourceLink", "Link to the source", ["source"]),
    ],
  },
  signal: {
    one: "signal", many: "signals", tab: "Digital signals", prefix: "SIG-", closed: true, sheets: [["signal id"]],
    quick: ["status", "priority", "move"],
    fields: [
      text("title", "Who or what it is about", ["relationship or industry"], 255, { required: true, hint: "Use a relationship's own name to show this on its page." }), day("checked", "Checked on", ["checked on"], { past: true }), text("published", "Published or takes effect", ["published"]),
      text("lane", "Workstream", ["roadmap lane"], 120), text("type", "Kind of signal", ["signal type"], 120), pick("status", "How sure it is", ["evidence status"], ["Verified", "Watch"], { required: true }), pick("priority", "Priority", ["priority"], ["Time-sensitive", "Watch", "Context"]),
      area("finding", "What happened", ["verified development"]), area("why", "Why it matters to WCF", ["why it matters"]), area("move", "What to do", ["recommended move"]), link("sourceLink", "Link to the source", ["source"]),
    ],
  },
  contact: {
    one: "private lead", many: "private leads", tab: "Personal Gmail leads", prefix: null, closed: true, sheets: [["organization", "contact", "relationship type"]],
    quick: ["priority", "next"],
    fields: [
      text("title", "Organization", ["organization"], 255, { required: true }), text("person", "Contact", ["contact"], 160), text("type", "Kind of relationship", ["relationship type"], 120), text("priority", "Priority", ["priority"], 60),
      { key: "email", label: "Work email", type: "email", max: 254, heads: ["work email"] }, day("latest", "Last in touch", ["latest evidence"], { past: true }), area("shows", "What was said", ["what the correspondence"]), area("next", "Next step", ["desk next step", "next step"]),
      link("sourceLink", "Where it was said", ["*source"]), link("proofLink", "WCF's own proof", ["*corroboration"]),
    ],
  },
  // The workbook's front page: its rules, and the files leadership works from. Its counts are worked out on the page instead.
  guide: {
    one: "rule or link", many: "rules and links", tab: "Rules and links", prefix: null, closed: true, sheets: [], quick: ["text"],
    fields: [text("title", "What it is about", [], 120, { required: true }), area("text", "The rule", []), link("sourceLink", "Link to the file", [])],
  },
};
export const roadField = (k: RoadKind, key: string): RoadField | undefined => ROAD[k].fields.find((f) => f.key === key);

export type Values = Record<string, string | null>;
export interface RoadItem {
  id: string; kind: RoadKind;
  /** Its ID ("M-01"), or for a kind without IDs the key the workbook's row is found by. */
  code: string;
  /** Taken off the roadmap. Nothing is deleted. */
  off: boolean;
  values: Values;
  /** Which version this is, so nobody saves over a change they haven't seen. */
  seen: string;
  changedOn: string | null; changedBy: string | null;
}
export interface RoadList { today: string; /** Sees the relationships, signals and private leads, and may bring in a workbook. */ leadership: boolean; items: RoadItem[] }
export interface RoadChange { id: string; what: "add" | "change" | "off" | "back"; /** It came in with a workbook. */ workbook: boolean; on: string; by: string | null; note: string | null; fields: { key: string; was: string | null; now: string | null }[] }
export interface RoadDetail { today: string; item: RoadItem; history: RoadChange[] }

/** What a form sends. id null: a new line, with its code. values: only what changed. */
export interface RoadSave { id: string | null; kind: RoadKind; code: string | null; values: Values; note: string | null; seen: string | null }
export const NOTE_MAX = 1000;
/** A row the workbook brings in. sheet: everything the workbook says about it now, so the next one can tell what WCF changed there. */
export interface BookRow { id: string | null; kind: RoadKind; code: string; values: Values; sheet: Values; seen: string | null }
export const BOOK_ROWS = 25;
/** What came of one row: stale = somebody changed it in the app meanwhile, so it was left alone. */
export interface BookDone { kind: RoadKind; code: string; how: "added" | "changed" | "noted" | "stale" }
/** A line as the workbook page compares it. sheet: what the workbook said last time, null = never in one. */
export interface HeldLine { id: string; kind: RoadKind; code: string; off: boolean; values: Values; sheet: Values | null; seen: string }
export interface HeldLines { lines: HeldLine[]; /** When a workbook was last brought in. */ last: string | null }

export const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
export const itemHref = (id: string): string => `/roadmap/${id}`;

// ── checking one value ───────────────────────────────────────────────────────

const isDay = (s: string): boolean => /^20\d{2}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;
/** An https address with nobody's sign-in in it. */
export function safeLink(s: string): string | null {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") ? s : null;
  } catch {
    return null;
  }
}
export type BadValue = "too_long" | "not_a_day" | "future" | "not_a_choice" | "not_a_link" | "not_an_email" | "login" | "wrong";
/** One field as it is kept: null when empty. today: for days that can't be still to come. */
export function cleanValue(f: RoadField, raw: unknown, today: string): { ok: string | null } | { bad: BadValue } {
  if (raw === null || raw === undefined) return { ok: null };
  if (typeof raw !== "string") return { bad: "wrong" };
  // The same tidying as details() and line() in the Worker, or a line read back would look changed.
  const s = f.type === "area"
    // eslint-disable-next-line no-control-regex
    ? raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").replace(/[ \t]+/g, " ").split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim()
    // eslint-disable-next-line no-control-regex
    : raw.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return { ok: null };
  if (s.length > f.max) return { bad: "too_long" };
  if (f.type === "date") return !isDay(s) ? { bad: "not_a_day" } : f.past && s > today ? { bad: "future" } : { ok: s };
  if (f.type === "pick" || f.type === "score") return f.options!.includes(s) ? { ok: s } : { bad: "not_a_choice" };
  if (f.type === "link") return safeLink(s) ? { ok: s } : { bad: "not_a_link" };
  if (f.type === "email") return /^[^\s@<>"]+@[^\s@<>"]+\.[A-Za-z]{2,}$/.test(s) ? { ok: s } : { bad: "not_an_email" };
  return holdsLogin(s) ? { bad: "login" } : { ok: s };
}

// ── where things stand ───────────────────────────────────────────────────────

/** Days ahead that count as soon. The workbook's own number. */
export const SOON_DAYS = 14;
export type StateKey = "late" | "blocked" | "decision" | "proof" | "soon" | "watch" | "done" | "closed";
export const STATE_WORDS: Record<StateKey, string> = { late: "Overdue", blocked: "Blocked", decision: "Awaiting approval", proof: "Needs proof", soon: `Due in ${SOON_DAYS} days`, watch: "On watch", done: "Complete, with proof", closed: "Cancelled" };

/** A milestone's standing, by the workbook's own rules. Complete counts only with a day, a link to the proof, and a day someone checked it. */
export function milestoneState(v: Values, today: string): StateKey {
  if (v.status === "Complete") return v.done && v.evidence?.startsWith("https://") && v.verified && v.verified >= v.done && v.verified <= today ? "done" : "proof";
  if (v.status === "Cancelled") return "closed";
  if (v.due && v.due < today) return "late";
  if (v.status === "Blocked") return "blocked";
  if (v.status === "Awaiting approval") return "decision";
  return v.due && v.due <= addDays(today, SOON_DAYS) ? "soon" : "watch";
}
/** Someone has to look at these today, so they are never folded away. */
export const NEEDS: readonly StateKey[] = ["late", "blocked", "decision", "proof", "soon"];

/** The IDs named in a field, such as "M-01, M-02". */
export const idsIn = (s: string | null | undefined): string[] => [...new Set((s ?? "").match(/[A-Za-z]+(?:-[A-Za-z0-9]+)*-\d+/g) ?? [])];

/** What a milestone still waits on: milestones without proof yet, decisions nobody has made, and IDs that aren't on the roadmap. */
export function waitsOn(v: Values, all: RoadItem[], today: string): { open: string[]; unknown: string[]; any: boolean } {
  const needed = idsIn(v.needs), at = new Map(all.filter((x) => (x.kind === "milestone" || x.kind === "decision") && !x.off).map((x) => [x.code.toUpperCase(), x]));
  const unknown = needed.filter((c) => !at.has(c.toUpperCase()));
  return { any: Boolean(v.needs), unknown, open: needed.filter((c) => { const m = at.get(c.toUpperCase()); return m && (m.kind === "decision" ? !["Decided", "Closed"].includes(m.values.status ?? "") : milestoneState(m.values, today) !== "done"); }) };
}

export type HeatKey = "pursue" | "now" | "nurture" | "approval" | "expired" | "park";
export const HEAT_WORDS: Record<HeatKey, string> = { pursue: "Pursue", now: "Decide now", nurture: "Nurture", approval: "Needs approval first", expired: "Date passed: check it", park: "Park" };
/** Fit, engagement, value and timing, less the effort. Null until all five are given. */
export function relationScore(v: Values): number | null {
  const n = ["fit", "engagement", "value", "timing", "effort"].map((k) => (v[k] === null || v[k] === undefined ? NaN : Number(v[k])));
  return n.some(Number.isNaN) ? null : n[0] + n[1] + n[2] + n[3] - n[4];
}
/** The workbook's own rule: 8 or more is worth pursuing, 5 to 7 worth keeping warm. A gate comes before any score. */
export function relationHeat(v: Values, today: string): HeatKey {
  if (v.gate === "Hold" || v.gate === "Closed" || !v.next) return "park";
  if (v.gate === "Approval required") return "approval";
  if (v.gate === "Deadline check") return v.due && v.due < today ? "expired" : "now";
  const s = relationScore(v) ?? 0;
  return s >= 8 ? "pursue" : s >= 5 ? "nurture" : "park";
}

/** What a post is late for, if anything. */
export function postLate(v: Values, today: string): string | null {
  if (["Published", "Hold", "Cancelled"].includes(v.status ?? "")) return null;
  if (v.due && v.due < today) return "Its day has passed";
  if (["Approved", "Scheduled"].includes(v.status ?? "")) return null;
  if (v.approval && v.approval < today) return "Approval is late";
  return v.status === "Planned" && v.draft && v.draft < today ? "Draft is late" : null;
}
export const decisionLate = (v: Values, today: string): boolean => v.status === "Open" && !!v.due && v.due < today;

/** Someone has to look at this line now. These always show in full, at the top. */
export function needsLook(r: RoadItem, today: string): boolean {
  const v = r.values;
  if (r.kind === "milestone") return NEEDS.includes(milestoneState(v, today));
  if (r.kind === "decision") return decisionLate(v, today);
  if (r.kind === "post") return postLate(v, today) !== null;
  if (r.kind === "signal") return v.priority === "Time-sensitive";
  if (r.kind !== "relationship") return false;
  const h = relationHeat(v, today);
  return h === "now" || h === "expired" || (h !== "park" && !!v.due && v.due < today);
}

/** Soonest first, then by ID. A line without a date comes last. */
export const byDay = (a: RoadItem, b: RoadItem): number => (a.values.due ?? "9999").localeCompare(b.values.due ?? "9999") || byCode(a, b);
export const byCode = (a: RoadItem, b: RoadItem): number => a.code.localeCompare(b.code, "en-US", { numeric: true });
const STATE_ORDER: StateKey[] = ["late", "blocked", "decision", "proof", "soon", "watch", "done", "closed"], HEAT_ORDER: HeatKey[] = ["now", "expired", "pursue", "approval", "nurture", "park"];
/** The order a list of one kind is read in. */
export function sortRows(rows: RoadItem[], today: string): RoadItem[] {
  const at = (r: RoadItem): number =>
    r.kind === "milestone" ? STATE_ORDER.indexOf(milestoneState(r.values, today)) : r.kind === "relationship" ? HEAT_ORDER.indexOf(relationHeat(r.values, today)) * 100 - (relationScore(r.values) ?? 0) : r.kind === "decision" ? (r.values.status === "Open" ? 0 : 1) : 0;
  const back = (key: string) => (a: RoadItem, b: RoadItem) => (b.values[key] ?? "").localeCompare(a.values[key] ?? "") || byCode(a, b);
  const kind = rows[0]?.kind;
  const then = kind === "project" ? byCode : kind === "review" ? back("due") : kind === "signal" ? back("checked") : kind === "contact" ? back("latest") : kind === "milestone" || kind === "decision" || kind === "post" ? byDay : byTitle;
  return [...rows].sort((a, b) => at(a) - at(b) || then(a, b));
}
export const byTitle = (a: RoadItem, b: RoadItem): number => (a.values.title ?? "").localeCompare(b.values.title ?? "");

// ── IDs ──────────────────────────────────────────────────────────────────────

export const slug = (s: string): string => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "") || "line";
/** A kind without IDs is found by its own words. */
export const wordsCode = (k: RoadKind, v: Values): string =>
  slug(k === "review" ? `${v.due ?? ""} ${v.title ?? ""}` : k === "contact" ? `${v.title ?? ""} ${v.person ?? ""}` : v.title ?? "");

/** The ID for a new line: the next number after the others of its kind, or for a milestone after the ones in its workstream. Lines taken off keep theirs. */
export function nextCode(k: RoadKind, v: Values, all: RoadItem[], today: string): string {
  const mine = all.filter((x) => x.kind === k), taken = new Set(mine.map((x) => x.code.toUpperCase()));
  const own = ROAD[k].prefix;
  if (own === null) {
    const base = wordsCode(k, v);
    for (let n = 1; ; n++) { const c = n === 1 ? base : `${base}-${n}`; if (!taken.has(c.toUpperCase())) return c; }
  }
  const split = (c: string) => /^(.*?)(\d+)$/.exec(c);
  /** What most of these start with. */
  const usual = (rows: RoadItem[]): string | undefined => {
    const n = new Map<string, number>();
    for (const x of rows) { const m = split(x.code); if (m) n.set(m[1], (n.get(m[1]) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  // A workstream's first milestone gets letters of its own, so it doesn't look like another workstream's.
  const letters = (v.lane ?? "").toUpperCase().replace(/[^A-Z]/g, ""), used = new Set(mine.map((x) => (split(x.code)?.[1] ?? "").toUpperCase()));
  const fresh = [1, 2, 3].map((n) => `${letters.slice(0, n)}-`).find((p) => p.length > 1 && !used.has(p));
  const prefix = k === "signal" ? `SIG-${today.replace(/-/g, "")}-` : k === "milestone" ? (v.lane ? usual(mine.filter((x) => x.values.lane === v.lane)) ?? fresh : undefined) ?? own : usual(mine) ?? own;
  const nums = mine.flatMap((x) => { const m = split(x.code); return m && m[1].toUpperCase() === prefix.toUpperCase() ? [m[2]] : []; });
  const wide = Math.max(2, ...nums.map((n) => n.length));
  return prefix + String(Math.max(0, ...nums.map(Number)) + 1).padStart(wide, "0");
}
