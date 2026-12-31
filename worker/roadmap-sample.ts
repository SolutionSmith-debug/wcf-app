// A made-up executive roadmap for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppRoadmap).
// A walking club that doesn't exist: no line, name, date or number here is about WCF or anyone it knows.

import { addDays } from "../src/lib/format";
import { ROAD, type BookRow, type RoadKind, type RoadSave, type Values } from "../src/lib/roadmap";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

type Change = { id: string; what: "add" | "change" | "off" | "back"; workbook: boolean; on: string; by: string; note: string | null; fields: { key: string; was: string | null; now: string | null }[] };
interface Row { id: string; kind: RoadKind; code: string; off: boolean; values: Values; sheet: Values | null; seen: string; history: Change[] }

let rows: Row[] | null = null, made = 9500, tick = 0;
const keys = new Map<string, string>();
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
/** Never the same twice, so a version is told apart from the one before. */
const now = () => new Date(Date.now() + tick++).toISOString();

function build(): Row[] {
  const t = todayEt(), d = (n: number) => addDays(t, n), year = Number(d(60).slice(0, 4));
  const row = (kind: RoadKind, code: string, values: Values): Row => {
    const on = now();
    return { id: nextId(), kind, code, off: false, values, sheet: { ...values }, seen: on, history: [{ id: nextId(), what: "add", workbook: true, on, by: "Sample Staff", note: null, fields: [] }] };
  };
  const m = (code: string, lane: string, quarter: string, title: string, due: number | null, status: string, more: Values = {}) =>
    row("milestone", code, { title, lane, quarter, due: due === null ? null : d(due), status, lead: "Sample Lead (proposed)", next: "Agree who does it and by when", accept: "A link anyone on the team can open", basis: "Planning date", ...more });
  const p = (code: string, title: string, due: number, status: string, more: Values = {}) =>
    row("post", code, { title, due: d(due), draft: d(due - 14), approval: d(due - 5), status, lane: "Members", tone: "Warm", lead: "Sample Team", creative: "One photo of the trail", caption: `${title}. Come and walk with us.`, ...more });
  const r = (title: string, gate: string | null, scores: string, more: Values = {}) =>
    row("relationship", title.toLowerCase().replace(/[^a-z]+/g, "-"), { title, lane: "Gear", gate, fit: scores[0], engagement: scores[1], value: scores[2], timing: scores[3], effort: scores[4], lead: "Sample Lead", next: "Ask what they need from us", due: d(30), context: "They lent us two tents last summer.", milestones: "M-02", ...more });
  return [
    m("M-01", "Trail", "Q1", "Print the trail map", -6, "In progress", { next: "Call the printer about the proof" }),
    m("M-02", "Gear", "Q1", "Buy ten first aid kits", 9, "Planned", { needs: "M-01, D-01" }),
    m("M-03", "Trail", "Q1", "Mark the north loop", 40, "Blocked", { gate: "The landowner has to say yes in writing", next: "Wait for the landowner's letter" }),
    m("M-04", "People", "Q1", "Train six walk leaders", 25, "Awaiting approval", { gate: "Leadership approves the budget" }),
    m("M-05", "People", "Q2", "Write the leader's handbook", 70, "Complete", { done: d(-3), evidence: null }),
    m("M-06", "Gear", "Q2", "Set up the gear shelf", 95, "Complete", { done: d(-12), evidence: "https://example.org/gear-shelf", verified: d(-10) }),
    m("M-07", "Trail", "Q3", "Open the south loop", 190, "Planned", { needs: "M-03" }),
    m("M-08", "People", "Q3", "Hold the summer walk week", 215, "Planned", { needs: "M-04, M-05" }),
    m("M-09", "Gear", "Q4", "Count and repair all gear", 300, "Planned", { needs: "M-06" }),
    m("M-10", "Trail", "Q4", "Publish next year's walks", 330, "Planned"),
    m("M-11", "People", "Q2", "Survey every member", null, "Cancelled"),
    row("decision", "D-01", { title: "Which first aid kit do we standardize on?", milestones: "M-02", lead: "Sample Director", status: "Open", due: d(-2), basis: "Before the kits are ordered" }),
    row("decision", "D-02", { title: "Do we walk in the winter?", milestones: "M-10", lead: "Sample Director", status: "Decided", due: d(-30), outcome: "Yes, below 1,000 feet only.\nWritten down in the May notes." }),
    row("measure", "members-who-walked", { title: "Members who walked", q1: "40", q2: "60", q3: "80", q4: "40", target: "220", actual: "12", evidence: "The sign-in sheet for each walk" }),
    row("measure", "miles-marked", { title: "Miles marked", q1: "2", q2: "3", q3: "4", q4: "1", target: "10", actual: null, evidence: "The trail map" }),
    row("project", "P-01", { title: "Trail map", lead: "Sample Lead", support: "Sample Team draws, Sample Director decides", progress: "North loop drawn and checked", checkpoint: "Printer's proof", next: "Approve the proof", docs: "Map draft and the route list", source: "https://example.org/trail-map", access: "Everyone on the team" }),
    row("project", "P-02", { title: "Walk leader training", lead: "Sample Lead (proposed)", progress: "Outline only", next: "Pick the first six people" }),
    row("review", "last-weekly", { title: "Weekly", due: d(-4), changes: "The map went to the printer", decisions: "Keep the north loop closed until the letter comes", followup: "Ask the landowner again on Friday", notes: "Eleven people walked" }),
    row("review", "next-weekly", { title: "Weekly", due: d(3) }),
    p("MKT-001", "First walk of the year", -20, "Published", { posted: "https://example.org/first-walk" }),
    p("MKT-002", "Boots and socks day", 3, "Planned"),
    p("MKT-003", "Leap over a puddle day", 12, "Approved", { asset: "https://example.org/puddle" }),
    p("MKT-004", "Spring trail opening", 60, "Planned", { source: "https://example.org/spring" }),
    p("MKT-005", "Summer walk week", 215, "Hold", { basis: "Waits for M-08" }),
    r("Example Outfitters", "Clear", "33321"), r("Sample Printing Company", "Deadline check", "22211", { due: d(-1) }), r("Fictional Land Trust", "Approval required", "31322", { milestones: "M-03" }),
    r("Pretend Coffee Roasters", "Clear", "21211"), r("Made-Up Bus Line", "Hold", "11013"),
    row("signal", `SIG-${year}-01`, { title: "Example Outfitters", checked: d(-2), published: "Their spring newsletter", lane: "Gear", type: "Program change", status: "Verified", priority: "Time-sensitive", finding: "They now give one free kit for every ten bought.", why: "We need ten kits.", move: "Ask before M-02 is due.", sourceLink: "https://example.org/newsletter" }),
    row("contact", "sample-hiking-league-pat-sample", { title: "Sample Hiking League", person: "Pat Sample", type: "Partner", priority: "High", email: "pat@example.org", latest: d(-9), shows: "They asked to share a walk in the fall.", next: "Answer with two dates", sourceLink: "https://example.org/letter" }),
    row("guide", "privacy", { title: "Privacy", text: "No members' records here." }),
    row("guide", "map-folder", { title: "Map folder", sourceLink: "https://example.org/maps" }),
  ];
}
const store = (): Row[] => (rows ??= build());
const told = ({ history, sheet: _sheet, ...r }: Row) => ({ ...r, changedOn: history[0]?.on ?? null, changedBy: history[0]?.by ?? null });
const find = (id: unknown): Row => {
  const r = store().find((x) => x.id === id);
  if (!r) throw new SalesforceError("not_found", "sample");
  return r;
};
const no = (code: string) => new SalesforceError("bad_request", "sample", code);

export const sampleRoadList = () => ({ leadership: true, items: store().map(told) });
export const sampleRoadOne = (id: unknown) => { const r = find(id); return { item: told(r), history: r.history }; };
export const sampleRoadLines = () => ({ lines: store().map(({ history: _history, ...r }) => r), last: store().flatMap((r) => r.history).filter((h) => h.workbook).map((h) => h.on).sort().at(-1) ?? null });

/** Puts these fields on the line and says what each said before. */
function apply(r: Row, put: Values): Change["fields"] {
  const fields = Object.entries(put).flatMap(([key, v]) => ((r.values[key] ?? null) === v ? [] : [{ key, was: r.values[key] ?? null, now: v }]));
  r.values = { ...r.values, ...put };
  return fields;
}
const note = (r: Row, what: Change["what"], by: string, workbook: boolean, fields: Change["fields"] = [], words: string | null = null) => {
  r.seen = now();
  r.history.unshift({ id: nextId(), what, workbook, on: r.seen, by, note: words, fields });
};
const taken = (kind: RoadKind, code: string) => store().some((x) => x.kind === kind && x.code.toUpperCase() === code.toUpperCase());

export function sampleRoadWrite(step: "save" | "off", body: Record<string, unknown>, by: string): unknown {
  const key = String(body.key), had = keys.get(key);
  if (had) return sampleRoadOne(had);
  let r: Row;
  if (step === "off") {
    r = find(body.id);
    if (body.seen !== r.seen) throw no("changed");
    r.off = body.off === true;
    note(r, r.off ? "off" : "back", by, false);
  } else {
    const s = body as unknown as RoadSave;
    if (s.id) {
      r = find(s.id);
      if (s.seen !== r.seen) throw no("changed");
      if (r.off) throw no("off");
      const fields = apply(r, s.values);
      if (!fields.length && !s.note) throw no("nothing");
      note(r, "change", by, false, fields, s.note);
    } else {
      if (taken(s.kind, s.code!)) throw no("exists");
      r = { id: nextId(), kind: s.kind, code: s.code!, off: false, values: s.values, sheet: null, seen: "", history: [] };
      note(r, "add", by, false, [], s.note);
      store().push(r);
    }
  }
  keys.set(key, r.id);
  return sampleRoadOne(r.id);
}
export function sampleRoadBook(sent: BookRow[], by: string): unknown {
  return { done: sent.map((s) => {
    const say = (how: string) => ({ kind: s.kind, code: s.code, how });
    if (!s.id) {
      if (taken(s.kind, s.code)) return say("stale");
      const r: Row = { id: nextId(), kind: s.kind, code: s.code, off: false, values: s.values, sheet: s.sheet, seen: "", history: [] };
      note(r, "add", by, true);
      store().push(r);
      return say("added");
    }
    const r = store().find((x) => x.id === s.id);
    if (!r || r.off || r.seen !== s.seen) return say("stale");
    const fields = apply(r, s.values);
    r.sheet = s.sheet;
    if (fields.length) note(r, "change", by, true, fields); else r.seen = now();
    return say(fields.length ? "changed" : "noted");
  }) };
}
/** Kinds the made-up roadmap has a line of: a test checks that it is every kind. */
export const sampleKinds = () => new Set(store().map((r) => r.kind));
export const sampleFields = () => store().every((r) => Object.keys(r.values).every((k) => ROAD[r.kind].fields.some((f) => f.key === k)));
