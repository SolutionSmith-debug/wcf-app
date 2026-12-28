// A made-up event checklist for local sample-data mode (DEV_MOCK=1 on localhost). The items are invented: WCF's own are in
// Salesforce only. Behaves like WCF_AppEventChecklist closely enough to click through every screen, until the dev server restarts.

import { CHECK_FIELDS, FINAL, cantDecide, live, type CheckRow, type CheckSave, type LiveItem } from "../src/lib/event-checklist";
import { PlanStop, sampleLargeHead } from "./event-plan-sample";
import { sampleDay } from "./member-events";
import { shapeList } from "./event-checklist";

const task = (id: string, name: string, evidence: string, lead: string, days: number | null, also?: string) =>
  ({ id, name, evidence, lead, ...(also ? { also } : {}), when: days === null ? "Weekly" : `Day ${days}`, ...(days === null ? {} : { days }) });
const LIST = {
  version: "sample",
  functions: [
    { id: "boss", name: "Sample sponsor", usual: "Avery Sample", does: "Says yes or no" }, { id: "run", name: "Running it", usual: "Sample Coordinator", does: "Everything on the day" },
    { id: "books", name: "Money", does: "Keeps the numbers" }, { id: "care", name: "Safety", does: "Keeps people safe" },
  ],
  stops: ["care"],
  gates: [
    { id: "A", name: "The idea", covers: "What it is and what it may cost", from: -120, to: -60 }, { id: "B", name: "Tell people", covers: "Invitations and signs", from: -60, to: -14 },
    { id: "C", name: "Ready", covers: "People, food and safety", from: -14, to: 0 }, { id: "D", name: "Wrap up", covers: "Thank-yous and the final numbers", from: 1, to: 21 },
  ],
  measures: [{ id: "net", name: "Left over" }, { id: "revenue", name: "Money in" }, { id: "costs", name: "Money out" }, { id: "people", name: "Guests" }],
  sections: [
    { id: "p1", gate: "A", name: "Sample idea and budget", hint: "Agree on what it is.", release: "One page everyone agrees on.", tasks: [
      task("p1-1", "Write down why", "A sample paragraph in the folder.", "boss", -120), task("p1-2", "Pick the sample ballroom", "The signed page from the hotel.", "run", -90, "boss"), task("p1-3", "Make a sample budget", "The sheet with today's numbers.", "books", -60)] },
    { id: "p2", gate: "B", name: "Sample invitations", hint: "Nothing goes out twice.", release: "Everyone has read the final wording.", tasks: [
      task("p2-1", "Print sample invitations", "A photo of the proof.", "run", -45), task("p2-2", "Count the replies", "The list, updated each week.", "run", null), task("p2-3", "Order sample signs", "The receipt.", "run", -14, "books")] },
    { id: "p3", gate: "C", name: "Sample day of the event", hint: "Walk through it once.", release: "Nothing is left open.", tasks: [
      task("p3-1", "Find a first aid helper", "Their name and phone number.", "care", -10), task("p3-2", "Walk the room", "The checked floor plan.", "run", -1, "care")] },
    { id: "p4", gate: "C", name: "Sample outdoor games", hint: "Only when there are games.", release: "The field is ready.", optional: true, tasks: [task("p4-1", "Mark the field", "A photo of it.", "run", -1)] },
    { id: "p5", gate: "D", name: "Sample thank-yous", hint: "Finish what was started.", release: "Every bill is paid.", tasks: [task("p5-1", "Send thank-you cards", "The list of who got one.", "boss", 7), task("p5-2", "Close the sample budget", "The final sheet.", "books", 14)] },
  ],
};

type Rows = Map<string, CheckRow>;
const all = new Map<string, Rows>(), at = (kind: string, key: string) => `${kind}:${key}`;
const row = (kind: CheckRow["kind"], key: string, r: Partial<CheckRow>): CheckRow => ({ kind, key, status: null, person: null, backup: null, due: null, words: null, note: null, target: null, current: null, on: null, by: null, doneOn: null, ...r });
function rowsOf(id: string): Rows {
  sampleLargeHead(id);
  let m = all.get(id);
  if (m) return m;
  m = new Map();
  all.set(id, m);
  if (id === "a6PSAMPLE000001") {
    const done = (n: number) => ({ status: "Verified", by: "Sample Staff", doneOn: sampleDay(n) });
    for (const r of [
      row("lead", "boss", { person: "Avery Sample", backup: "Devon Madeup" }), row("lead", "run", { person: "Sample Coordinator" }),
      row("task", "p1-1", { ...done(-40), words: "Sample folder, page 1" }), row("task", "p1-2", { ...done(-30), words: "Signed Dec 1, sample folder" }), row("task", "p1-3", { ...done(-20), words: "Budget sheet, tab 2", person: "Blake Example" }),
      row("task", "p2-1", { ...done(-12), words: "Proof 3, approved" }), row("task", "p2-3", { status: "At risk", words: "The print shop is waiting for one logo." }),
      row("task", "p3-1", { status: "Blocked", words: "The helper canceled. Asking two more people." }),
      row("gate", "A", { status: "Go", person: "Avery Sample", on: sampleDay(-19), words: "Sample minutes, item 4", by: "Sample Staff", doneOn: sampleDay(-19) }),
      row("measure", "net", { target: "$8,000" }), row("measure", "people", { target: "60", current: "12 replies", on: sampleDay(-1) }),
      row("decision", "q1", { status: "Open", words: "Do we rent a second tent if it rains?", person: "Sample Coordinator", due: sampleDay(3) }),
      row("about", "about", { words: "Sample folder: Events, Gala Weekend", note: "Pick the backup first aid helper." }),
    ]) m.set(at(r.kind, r.key), r);
  }
  return m;
}
const answer = (id: string) => ({ large: id, rows: [...rowsOf(id).values()] });
export const sampleChecklist = (id: string): unknown => ({ ...answer(id), today: sampleDay(0), list: LIST });

export function sampleCheckSave(id: string, s: CheckSave): unknown {
  const rows = rowsOf(id), had = rows.get(at(s.what, s.key)), today = sampleDay(0), list = shapeList(LIST);
  const known: Record<string, string[]> = {
    task: list.parts.flatMap((p) => p.items.map((i) => i.id)), lead: list.leads.map((l) => l.id), gate: [...list.gates.map((g) => g.id), FINAL], measure: list.measures.map((m) => m.id), section: list.parts.map((p) => p.id), about: ["about"],
  };
  if (s.what !== "decision" && !known[s.what].includes(s.key)) throw new PlanStop("not_found");
  const next = row(s.what, s.key, Object.fromEntries(CHECK_FIELDS[s.what].map((k) => [k, s[k] ?? null])));
  const done = s.what === "task" ? s.status === "Verified" || s.status === "Not applicable" : s.what === "decision" ? s.status === "Settled" : s.what === "gate" && s.status !== "Open";
  if (s.what === "task" && done && !s.words) throw new PlanStop("needs_words");
  if (s.what === "decision" && !s.words) throw new PlanStop("bad_words");
  if (s.what === "decision" && done && !s.note) throw new PlanStop("needs_note");
  if (s.what === "gate" && done) {
    if (!s.person || !s.on) throw new PlanStop("needs_person");
    if (s.on > today) throw new PlanStop("bad_day");
    if ((s.status === "Conditional" || s.status === "Hold") && !s.words) throw new PlanStop("needs_note");
    const l: LiveItem[] = live({ today, list, rows: [...rows.values()] }, sampleLargeHead(id)).items.filter((i) => s.key === FINAL || i.gate === s.key);
    if (cantDecide(l, list.stops).some((d) => d === s.status)) throw new PlanStop("item_blocked");
  }
  const same = had && CHECK_FIELDS[s.what].every((k) => had[k] === next[k]);
  if (done) Object.assign(next, same ? { by: had.by, doneOn: had.doneOn } : { by: "Sample Staff", doneOn: today });
  rows.set(at(s.what, s.key), next);
  return answer(id);
}
export function sampleCheckRemove(id: string, key: string): unknown {
  if (!rowsOf(id).delete(at("decision", key))) throw new PlanStop("not_found");
  return answer(id);
}
/** Whether anything on it was marked done or decided: such a large event is kept. */
export const sampleChecked = (id: string): boolean => [...(all.get(id)?.values() ?? [])].some((r) => r.doneOn !== null);
