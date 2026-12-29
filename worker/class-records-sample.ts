// Made-up class records for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppClassRecords).
// The classes are the ones in run-class-sample.ts, and their lessons are about planning a hike: none of it is WCF's course material, and
// nobody in it is real. Saves last while the dev server runs.

import { cameOf, nextWeekday, type RecordInput, type Stage } from "../src/lib/class-records";
import { sampleDay } from "./member-events";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

/** Who is asking: their name, and whether they check records (the Class planning role) or only file them. */
export interface SampleWho { name: string; checks: boolean }
interface Step { name: string; on: string; by: string; note: string | null }
interface Row extends RecordInput {
  id: string; cohort: string; week: number; again: number; filedOn: string; filedBy: string; changedBy: string | null; seen: string; deck: { number: string; title: string; on: string } | null;
  counted: Step | null; reviewed: Step | null; back: Step | null; changes: { id: string; what: string; was: string | null; now: string | null; why: string | null; on: string; by: string }[];
}
interface Class { id: string; name: string; status: string; first: number; at: string; people: Record<number, { present: number; part: number; absent: number }>; seats: number }
/** people: what the app's sample attendance says for a week (attendance.ts). */
const CLASSES: Class[] = [
  { id: "a0YSAMPLE000003", name: "Cohort 3", status: "Completed", first: -120, at: "19:00", seats: 6, people: { 1: { present: 6, part: 0, absent: 0 }, 2: { present: 5, part: 1, absent: 0 }, 3: { present: 4, part: 0, absent: 2 } } },
  { id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", status: "Active", first: -16, at: "19:00", seats: 4, people: { 1: { present: 3, part: 0, absent: 2 }, 2: { present: 2, part: 1, absent: 2 }, 3: { present: 2, part: 1, absent: 2 } } },
  { id: "a0YSAMPLE000007", name: "Cohort 7 (sample, starts tonight)", status: "Active", first: 0, at: "19:00", seats: 9, people: {} },
  { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", status: "Planned", first: 25, at: "19:00", seats: 1, people: {} },
  { id: "a0YSAMPLE000006", name: "Cohort 6 (sample)", status: "Planned", first: 95, at: "19:00", seats: 0, people: {} },
];
const find = (id: string): Class => { const c = CLASSES.find((x) => x.id === id); if (!c) throw new SalesforceError("not_found", "no such sample"); return c; };
const dateOf = (c: Class, week: number) => sampleDay(c.first + (week - 1) * 7);
const no = (code: string) => new SalesforceError("upstream", "salesforce 409", code, { error: code });

let made = 9600, tick = 0;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const now = () => new Date(Date.now() + tick++).toISOString();
const ago = (days: number, hour = 14) => `${sampleDay(-days)}T${String(hour).padStart(2, "0")}:05:00.000Z`;

const FACILITATOR = "Sample Facilitator", COUNTS = "Sample Coordinator", REVIEWS = "Sample Manager";
let rows: Row[] | null = null;
function build(): Row[] {
  const row = (cohort: string, week: number, more: Partial<Row> & { covered?: string | null; went?: string | null }, stage: Stage, again = 0): Row => {
    const c = find(cohort), days = -(c.first + (week - 1) * 7), people = c.people[week], at = ago(Math.max(0, days - 1));
    const step = (name: string, late: number): Step => ({ name, on: ago(Math.max(0, days - late), 16), by: name, note: null });
    return {
      id: nextId(), cohort, week, again, filedOn: at, filedBy: FACILITATOR, changedBy: null, seen: at, deck: { number: `V-000000${10 + week}`, title: `Week ${week} (sample)`, on: ago(Math.max(1, days + 6)) },
      counted: stage === "counted" || stage === "done" ? step(COUNTS, 2) : null, reviewed: stage === "done" ? step(REVIEWS, 3) : null, back: null, changes: [],
      happened: "held", heldOn: dateOf(c, week), start: "19:02", end: "20:29", minutes: 82, way: "zoom", expected: people ? people.present + people.part + people.absent : c.seats, present: people ? cameOf(people) : c.seats - 1,
      covered: null, slides: true, materials: null, assignment: "One short walk before next week", feel: "good", went: null, off: null, handoff: false, taught: FACILITATOR, ...more,
    };
  };
  const three = "a0YSAMPLE000003", five = "a0YSAMPLE000005";
  const none = { heldOn: null, start: null, end: null, minutes: null, way: null, expected: null, present: null, slides: false, assignment: null, feel: null, deck: null };
  const back = row(three, 5, { covered: "Reading the weather and when to turn back", went: "Quiet at first, then a good talk about turning back early.", feel: "mixed", minutes: 80, end: "20:27" }, "filed");
  back.back = { name: REVIEWS, on: ago(89, 16), by: REVIEWS, note: "Say which part of the weather lesson was left for next week." };
  const fixed = row(three, 2, { covered: "Reading a trail map: where you are, which way is north, the scale", went: "The map practice took longer than planned, and it was worth it." }, "done");
  fixed.changes = [{ id: nextId(), what: "end", was: "20:59", now: "20:29", why: "Typed the wrong hour", on: ago(111, 15), by: FACILITATOR }];
  return [
    row(three, 1, { covered: "Planning a day hike: picking a trail, what goes in the pack, telling someone where you’re going", went: "Everyone spoke at least once. The packing list got the most questions." }, "done"),
    fixed,
    row(three, 3, { covered: "Weather, first half", went: "Sound trouble for the first ten minutes. Moved on after that.", feel: "mixed", minutes: 70 }, "done"),
    row(three, 4, { ...none, happened: "cancelled", off: "The power was out at the facilitator’s end." }, "done"),
    row(three, 4, { heldOn: sampleDay(-97), start: "18:00", end: "19:25", covered: "Hiking with others: agreeing on a pace", went: "Good energy for a make-up class.", minutes: 80, present: 5 }, "done", 1),
    back,
    row(three, 6, { covered: "First aid on the trail", went: "Too much for one night. Split it next time.", feel: "hard", minutes: 88, end: "20:41", handoff: true }, "counted"),
    row(three, 7, { covered: "Looking back at seven weeks of walks", went: "A strong finish. Several want to keep walking together.", assignment: null, present: 6 }, "done"),
    row(five, 1, { covered: "Planning a day hike: picking a trail and what goes in the pack", went: "A good first night. People were easy with each other by the end." }, "done"),
    row(five, 2, { covered: "Reading a trail map", went: "The scale was hard to explain on a small screen. A paper map would help.", feel: "mixed", present: 4 }, "filed"),
  ];
}
const store = () => (rows ??= build());
const mine = (r: Row, who: string) => r.filedBy === who || r.changedBy === who;
const stageOf = (r: Row): Stage => (r.back ? "back" : r.reviewed ? "done" : r.counted || r.happened === "cancelled" ? "counted" : "filed");

interface Slot { week: number; again: number; sessionId: string; date: string | null; due: string | null; stage: Stage; r: Row | null }
function slots(c: Class): Slot[] {
  const first = dateOf(c, 1), code = `${first.slice(0, 4)}-Q${Math.floor((Number(first.slice(5, 7)) - 1) / 3) + 1}-C0${CLASSES.indexOf(c) + 1}`, today = todayEt(), out: Slot[] = [];
  for (let week = 1; week <= 7; week++) {
    let before: Row | null = null;
    for (let again = 0; again <= 3; again++) {
      const r: Row | null = store().find((x) => x.cohort === c.id && x.week === week && x.again === again) ?? null;
      if (again && !r && (!before || before.happened === "held")) break;
      const date = again ? null : dateOf(c, week), due = date && nextWeekday(date);
      out.push({ week, again, sessionId: `${code}-W0${week}${again ? `-M0${again}` : ""}`, date, due, r, stage: r ? stageOf(r) : again ? "makeup" : date! > today ? "later" : due! < today ? "late" : "due" });
      before = r;
    }
  }
  return out;
}
const lineOf = (c: Class, n: Slot) => ({
  week: n.week, again: n.again, sessionId: n.sessionId, date: n.date, at: n.again ? null : c.at, due: n.due, stage: n.stage, id: n.r?.id ?? null, happened: n.r?.happened ?? null, feel: n.r?.feel ?? null, heldOn: n.r?.heldOn ?? null, minutes: n.r?.minutes ?? null,
});
const told = (c: Class) => ({ id: c.id, name: c.name, status: c.status });

export function sampleBoard(id: string | null) {
  const c = find(id ?? "a0YSAMPLE000005");
  return { classes: CLASSES.map(told), cohort: told(c), nights: slots(c).map((n) => lineOf(c, n)) };
}
export function sampleSummary(id: string) {
  const c = find(id);
  return { cohort: told(c), nights: slots(c).map((n) => ({ ...lineOf(c, n), way: n.r?.way ?? null, expected: n.r?.expected ?? null, present: n.r?.present ?? null, covered: n.r?.covered ?? null, went: n.r?.went ?? null, off: n.r?.off ?? null, taught: n.r?.taught ?? null })) };
}
export function sampleOne(id: string, week: number, again: number, who: SampleWho) {
  const c = find(id), n = slots(c).find((x) => x.week === week && x.again === again);
  if (!n) throw new SalesforceError("not_found", "no such sample");
  const { r } = n, on = r?.heldOn ?? n.date, people = again === 0 && on && on === n.date && on <= todayEt() ? c.people[week] ?? null : null, own = !!r && mine(r, who.name), counter = r?.counted?.by === who.name;
  return {
    cohort: told(c), night: lineOf(c, n), planned: { date: n.date, at: c.at, minutes: 90 },
    app: { on, expected: people ? people.present + people.part + people.absent : c.seats, people, start: people ? "18:51" : null, end: people ? "20:33" : null },
    deck: { number: `V-000000${10 + week}`, title: `Week ${week} (sample)`, on: ago(20) }, record: r && { ...r }, changes: r?.changes ?? [],
    can: {
      file: !r && n.stage !== "later", change: !!r, count: n.stage === "filed" && who.checks && !own, review: n.stage === "counted" && who.checks && !own && !counter, back: !!r && n.stage !== "back" && who.checks && !own,
      why: !who.checks ? "role" : own ? "yours" : counter && n.stage === "counted" ? "counted" : null,
    },
  };
}

const keys = new Map<string, string>();
const rowOf = (id: string, seen?: string): Row => {
  const r = store().find((x) => x.id === id);
  if (!r) throw new SalesforceError("not_found", "no such sample");
  if (seen !== undefined && seen !== r.seen) throw no("changed");
  return r;
};
const answer = (r: Row, who: SampleWho) => { r.seen = now(); return sampleOne(r.cohort, r.week, r.again, who); };
/** The one made-up person in every sample class whose name can't go in a record. */
const NOBODY = /\bjordan\s+reyes\b/i;
const noNames = (...texts: (string | null)[]) => { if (texts.some((t) => t && NOBODY.test(t))) throw no("names_someone"); };

export function sampleFile(cohort: string, week: number, again: number, f: RecordInput, key: string, who: SampleWho) {
  const had = keys.get(key), c = find(cohort), n = slots(c).find((x) => x.week === week && x.again === again);
  if (had) return answer(rowOf(had), who);
  if (!n) throw no("not_needed");
  if (n.r) throw no("exists");
  if (n.stage === "later") throw no("not_yet");
  if (n.date && f.happened !== "cancelled" && f.heldOn !== n.date && !f.off) throw no("say_why");
  noNames(f.covered, f.went, f.off, f.materials, f.assignment);
  const r: Row = { ...f, id: nextId(), cohort, week, again, filedOn: now(), filedBy: who.name, changedBy: null, seen: "", deck: f.slides ? { number: `V-000000${10 + week}`, title: `Week ${week} (sample)`, on: ago(20) } : null, counted: null, reviewed: null, back: null, changes: [] };
  store().push(r);
  keys.set(key, r.id);
  return answer(r, who);
}
const PARTS: (keyof RecordInput)[] = ["happened", "heldOn", "start", "end", "minutes", "way", "expected", "present", "covered", "slides", "materials", "assignment", "feel", "went", "off", "handoff", "taught"];
const said = (v: unknown) => (v === null || v === undefined ? null : String(v));
const checksOff = (r: Row, by: string) => {
  const had = [r.counted && `Attendance checked by ${r.counted.name} on ${r.counted.on.slice(0, 10)}`, r.reviewed && `Reviewed by ${r.reviewed.name} on ${r.reviewed.on.slice(0, 10)}`].filter(Boolean);
  r.counted = r.reviewed = r.back = null;
  return had.length ? [{ id: nextId(), what: "checks", was: had.join(". "), now: null, why: null, on: now(), by }] : [];
};
export function sampleChange(id: string, seen: string, why: string, f: RecordInput, who: SampleWho) {
  const r = rowOf(id, seen), stage = stageOf(r), on = now();
  noNames(why, f.covered, f.went, f.off, f.materials, f.assignment);
  const kept = PARTS.filter((k) => said(r[k]) !== said(f[k])).map((k) => ({ id: nextId(), what: k as string, was: said(r[k]), now: said(f[k]), why, on, by: who.name }));
  if (!kept.length && stage !== "back") throw no("no_change");
  if (f.happened === "held" && store().some((x) => x.cohort === r.cohort && x.week === r.week && x.again === r.again + 1)) throw no("held_again");
  if (!kept.length) kept.push({ id: nextId(), what: "same", was: null, now: null, why, on, by: who.name });
  r.changes = [...checksOff(r, who.name), ...kept, ...r.changes] as Row["changes"];
  Object.assign(r, f, { changedBy: who.name });
  return answer(r, who);
}
export function sampleCheck(id: string, seen: string, step: "count" | "review", name: string, note: string | null, who: SampleWho) {
  if (!who.checks) throw new SalesforceError("forbidden", "no access");
  const r = rowOf(id, seen), c = find(r.cohort), people = r.heldOn === dateOf(c, r.week) ? c.people[r.week] : undefined;
  if (stageOf(r) !== (step === "count" ? "filed" : "counted")) throw no("not_now");
  if (mine(r, who.name)) throw no("yours");
  if (step === "review" && r.counted?.by === who.name) throw no("same_person");
  noNames(note);
  if (step === "count" && !note && (!people || cameOf(people) !== r.present || people.present + people.part + people.absent !== r.expected)) throw no("note_needed");
  r[step === "count" ? "counted" : "reviewed"] = { name, on: now(), by: who.name, note };
  return answer(r, who);
}
export function sampleSendBack(id: string, seen: string, name: string, fix: string, who: SampleWho) {
  if (!who.checks) throw new SalesforceError("forbidden", "no access");
  const r = rowOf(id, seen);
  if (r.back) throw no("not_now");
  if (mine(r, who.name)) throw no("yours");
  noNames(fix);
  r.changes = [{ id: nextId(), what: "back", was: null, now: fix, why: name, on: now(), by: who.name }, ...checksOff(r, who.name), ...r.changes] as Row["changes"];
  r.back = { name, on: now(), by: who.name, note: fix };
  return answer(r, who);
}

/** For the sample invoices (invoices-sample.ts), as WCF_AppClassRecords.forInvoices answers: each class and where the record of each night stands. */
export const sampleNights = (who: string) => CLASSES.map((c) => ({
  id: c.id, name: c.name,
  nights: slots(c).map(({ week, again, date, stage, sessionId, r }) => ({ week, again, date, stage, sessionId: r && sessionId, happened: r?.happened ?? null, heldOn: r?.heldOn ?? null, taught: r?.taught ?? null, mine: !!r && mine(r, who) })),
}));

/** For Home and Everything waiting, as WCF_AppClassRecords.waiting answers. */
export function sampleRecordsWaiting(who: string): Record<string, unknown>[] {
  return CLASSES.flatMap((c) => {
    const all = slots(c), late = all.filter((n) => n.stage === "late"), at = { cohortId: c.id, cohort: c.name };
    return [
      ...all.flatMap((n) => {
        const { r } = n, own = !!r && mine(r, who), why = !r ? null : n.stage === "back" ? (own ? "back" : null) : own ? null : n.stage === "filed" ? "count" : n.stage === "counted" && r.counted?.by !== who ? "review" : null;
        return r && why ? [{ ...at, id: r.id, why, week: n.week, again: n.again, n: 1, due: null, since: (r.back?.on ?? r.filedOn).slice(0, 10) }] : [];
      }),
      ...(late.length ? [{ ...at, id: c.id, why: "late", week: late[0].week, again: 0, n: late.length, due: late[0].due, since: null }] : []),
    ];
  });
}
