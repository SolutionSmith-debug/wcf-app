// Made-up classes for setting one up (/api/class-setup) in sample data: the same ones Run a class and Next class show. The
// same checks Salesforce makes, on the sample. Changes last while the dev server runs.

import { sampleDay } from "./member-events";
import { sampleTime } from "./next-class";
import { CLASSES } from "./run-class-sample";
import { SalesforceError } from "./salesforce";
import { FIRST_WORD_DAYS, clockWords, daysBetween, timesProblem, type ClassAbout, type ClassTimes, type ClassType, type SeatMode } from "../src/lib/class-setup";
import { addDays } from "../src/lib/format";

interface Row { id: string; name: string; type: ClassType; status: string; capacity: number; first: number; time: string | null; teacher: string | null; seats: SeatMode; emails: boolean; held: number; waiting: number; mine: boolean; dates?: string[]; minutes: number; dayTime?: string; notice: number }
const TEACHERS: Record<string, string> = { "003SAMPLE0000901": "Robin Vale", "003SAMPLE0000902": "Casey Lindqvist" };
const row = (id: string, name: string, first: number, more: Partial<Row>): Row => ({ id, name, first, type: "Veteran", status: "Planned", capacity: 15, time: "19:00", teacher: "003SAMPLE0000901", seats: "closed", emails: false, held: 0, waiting: 0, mine: false, minutes: 90, notice: 0, ...more });
const ROWS: Row[] = [
  row("a0YSAMPLE000005", "Cohort 5 (sample, in progress)", -16, { status: "Active", emails: true, seats: "auto", time: "18:00" }),
  row("a0YSAMPLE000007", "Cohort 7 (sample, starts tonight)", 0, { status: "Active", emails: true, teacher: "003SAMPLE0000902" }),
  row("a0YSAMPLE000004", "Cohort 4 (January)", 25, { capacity: 8, seats: "offer", held: 2, waiting: 4 }),
  row("a0YSAMPLE000008", "Cohort 8 (sample, next week)", 6, { capacity: 6, waiting: 6 }),
  row("a0YSAMPLE000006", "Cohort 6 (sample)", 95, { time: null, teacher: null, waiting: 5, mine: true }),
];
/** The people waiting, longest first. Every sample class picks from the same ones. */
const LINE = ["Darnell Price", "Morgan Ellis", "Casey Lin", "Terry Vance", "Nadia Flores", "Ben Okafor"].map((name, i) => ({ id: `003SAMPLE000043${i}`, name, since: () => sampleDay(-92 + 11 * i) }));
const placed = new Set<string>();
let made = 100;
const refuse = (error: string) => new SalesforceError("upstream", "salesforce 409", null, { error });
const datesOf = (r: Row): string[] => r.dates ?? Array.from({ length: 7 }, (_, i) => sampleDay(r.first + 7 * i));
/** Who is in it and where its Zoom stands are what Run a class shows. */
const run = (id: string) => CLASSES.find((c) => c.id === id);
function stamp(r: Row): string {
  let h = 5381;
  for (const ch of JSON.stringify([r.id, r.name, r.type, r.status, r.capacity, r.time, r.minutes, r.teacher, r.seats, r.emails, datesOf(r)])) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(16, "0");
}
const days = (d: string) => sampleTime(d).split(",")[0];
const endOf = (time: string, minutes: number) => { const [h, m] = time.split(":").map(Number), t = h * 60 + m + minutes; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
const dayTime = (r: Row) => r.time && `${days(datesOf(r)[0])}, ${clockWords(r.time)} to ${clockWords(endOf(r.time, r.minutes))} Eastern`;

function out(r: Row) {
  const z = run(r.id), people = z?.people ?? 0;
  return {
    id: r.id, name: r.name, status: r.status, type: r.type, capacity: r.capacity, dates: datesOf(r), time: r.time, minutes: r.minutes, teacher: r.teacher && { id: r.teacher, name: TEACHERS[r.teacher] ?? "Sample Person" },
    dayTime: dayTime(r), seats: r.seats, emails: r.emails, zoom: !!z?.meeting, people, held: people + r.held,
  };
}
export function sampleSetup(id: string | null) {
  const r = id ? ROWS.find((x) => x.id === id) : null, z = r && run(r.id);
  if (id && !r) throw new SalesforceError("not_found", "no such sample");
  return {
    asOf: new Date().toISOString(), today: sampleDay(0), firstNotices: true, classes: ROWS.filter((x) => x.status !== "Completed").sort((a, b) => (datesOf(a)[0] < datesOf(b)[0] ? -1 : 1)).map(out),
    teachers: Object.entries(TEACHERS).map(([k, name]) => ({ id: k, name })), usual: { time: "19:00", minutes: 90, capacity: 15, teacher: "003SAMPLE0000901" },
    cohort: r && { ...out(r), stamp: stamp(r), linked: z?.linked ?? 0, list: true, notice: r.notice > Date.now() ? new Date(r.notice).toISOString() : null, waiting: r.status === "Planned" ? r.waiting : 0, canRemove: removable(r) },
  };
}
const early = (r: Row): boolean => sampleDay(0) < addDays(datesOf(r)[0], -FIRST_WORD_DAYS);
const lineFor = (r: Row) => LINE.filter((p) => !placed.has(p.id)).slice(0, r.waiting);
export function sampleWaiting(id: string) {
  const r = ROWS.find((x) => x.id === id);
  if (!r) throw new SalesforceError("not_found", "no such sample");
  const line = r.status === "Planned" && r.time ? lineFor(r) : [], open = Math.max(0, r.capacity - out(r).held);
  return { cohort: id, people: line.slice(0, open).map((p) => ({ id: p.id, name: p.name, since: p.since() })), others: Math.max(0, line.length - open), noEmail: 1 };
}
export function samplePlace(b: { cohort: string; stamp: string; person: string }) {
  const r = ROWS.find((x) => x.id === b.cohort), z = r && run(r.id);
  if (!r || !z) throw new SalesforceError("not_found", "no such sample");
  if (b.stamp !== stamp(r)) throw refuse("changed");
  if (r.status !== "Planned") throw refuse("started");
  if (!r.time) throw refuse("not_ready");
  if (early(r)) throw refuse("too_early");
  if (!sampleWaiting(r.id).people.some((p) => p.id === b.person)) throw refuse("not_waiting");
  placed.add(b.person);
  r.waiting--;
  z.people++;
  if (z.meeting) z.linked++;
  return { placed: b.person };
}
const removable = (r: Row) => r.mine && r.status === "Planned" && !r.emails && !run(r.id)?.meeting && !run(r.id)?.people && !r.held;

export function sampleStep(name: string, b: Record<string, unknown>) {
  const v = b as unknown as ClassAbout & ClassTimes & { cohort: string; stamp: string; tell: boolean; offer: boolean; on: boolean };
  const taken = (id?: string) => ROWS.some((x) => x.name.toLowerCase() === v.name.toLowerCase() && x.id !== id);
  if (name === "create") {
    if (taken()) throw refuse("name_taken");
    const id = `a0YSAMPLE${String(made++).padStart(6, "0")}`, first = daysBetween(sampleDay(0), v.dates[0]);
    const r = row(id, v.name, first, { type: v.type, capacity: v.capacity, teacher: v.teacher, dates: v.dates, time: v.time, minutes: v.minutes, waiting: 5, mine: true });
    ROWS.push(r);
    CLASSES.push({ id, name: v.name, status: "Planned", dayTime: dayTime(r), first, atTime: true, meeting: null, people: 0, linked: 0 });
    return sampleSetup(id);
  }
  const r = ROWS.find((x) => x.id === v.cohort), z = r && run(r.id);
  if (!r) throw new SalesforceError("not_found", "no such sample");
  if (name !== "quiet" && v.stamp !== stamp(r)) throw refuse("changed");
  const people = z?.people ?? 0, today = sampleDay(0), was = datesOf(r);
  if (name === "details") {
    if (taken(r.id)) throw refuse("name_taken");
    if (v.capacity < people + r.held) throw refuse("seats_taken");
    if (!v.teacher && r.emails) throw refuse("needs_teacher");
    Object.assign(r, { name: v.name, type: v.type, capacity: v.capacity, teacher: v.teacher });
    if (z) z.name = v.name;
  } else if (name === "schedule") {
    if (was.some((d, i) => d < today && d !== v.dates[i]) || (was[0] < today && (v.time !== r.time || v.minutes !== r.minutes))) throw refuse("begun");
    const no = timesProblem(v, today, was, !!z?.meeting);
    if (no) throw refuse(no);
    if (people && !v.tell) throw refuse("tell_people");
    Object.assign(r, { dates: v.dates, time: v.time, minutes: v.minutes, notice: people ? Date.now() + 30 * 60_000 : 0 });
    if (z) Object.assign(z, { first: daysBetween(today, v.dates[0]), atTime: true, dayTime: dayTime(r) });
  } else if (name === "quiet") {
    if (!r.notice) throw refuse("no_notice");
    r.notice = 0;
  } else if (name === "seats") {
    if (r.status !== "Planned") throw refuse("started");
    if (v.offer && !r.time) throw refuse("not_ready");
    if (v.offer && early(r)) throw refuse("too_early");
    r.seats = v.offer ? "offer" : "closed";
    if (v.offer) { const n = Math.min(r.waiting, Math.max(0, r.capacity - people - r.held)); r.held += n; r.waiting -= n; }
  } else if (name === "emails") {
    if (v.on && !r.teacher) throw refuse("needs_teacher");
    if (v.on && !r.time) throw refuse("not_ready");
    r.emails = v.on;
    if (v.on && z) { z.meeting ??= `9120000${r.id.slice(-4)}`; z.linked = z.people; }
  } else if (name === "start") {
    if (r.status !== "Planned") throw refuse("started");
    if (was[0] > today) throw refuse("not_yet");
    r.status = "Active";
    if (z) z.status = "Active";
  } else {
    if (!removable(r)) throw refuse("in_use");
    ROWS.splice(ROWS.indexOf(r), 1);
    if (z) CLASSES.splice(CLASSES.indexOf(z), 1);
    return sampleSetup(null);
  }
  return sampleSetup(r.id);
}
