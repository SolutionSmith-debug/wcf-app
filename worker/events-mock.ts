// Made-up events, volunteers and hours for local sample-data mode (DEV_MOCK=1 on localhost). Nobody here is real.
// Behaves like WCF_AppEvents closely enough to click through every screen; nothing is saved anywhere.

import { SAMPLE_TYPES, samplePeople } from "./event-signups";
import { mockNewPerson, mockSame, mockSearch } from "./mock";
import type { CheckInMethod, EventDetail, EventPerson, EventsList, EventSummary, HoursLog, VolunteerOptions } from "../src/lib/events-types";
import type { WorkEntry } from "../src/lib/volunteer-hours";

type Ev = { id: string; name: string; offset: number | null; about: string; skills: string[]; shiftHours: number | null };
/** Roughly where, as Salesforce sends it to the Worker: worker/volunteer-map.ts turns it into an area. */
type Place = { zip?: string; state?: string; ac?: string; abroad?: boolean };
type Person = { id: string; first: string; last: string; skills: string[]; availability: string[]; status: string | null; hours: number; lastDay: string | null; place?: Place };
type Signup = { eventId: string; contactId: string; status: string };
type Hours = { id: string; eventId: string; contactId: string; day: string; hours: number | null; inAt: string | null; outAt: string | null; method: CheckInMethod; createdAt: number; work?: WorkEntry; signedBy?: string; signedOn?: string };

const EVENTS: Ev[] = [
  { id: "701SAMPLE000011AAA", name: "Sample Pantry Day", offset: 0, about: "Sample event, 12-3 PM, sample community center.", skills: ["Event Support and Logistics"], shiftHours: 3 },
  { id: "701SAMPLE000012AAA", name: "Sample Meals Day", offset: 12, about: "Sample event, 10 AM-2 PM, sample park.", skills: [], shiftHours: null },
  { id: "701SAMPLE000006AAA", name: "Sample Park Cleanup", offset: -12, about: "Sample event, 9 AM-noon.", skills: [], shiftHours: null },
  { id: "701SAMPLE000001AAA", name: "Sample Food Pantry", offset: 18, about: "Sample event, 1-4 PM, sample community hall.", skills: [], shiftHours: 3 },
  { id: "701SAMPLE000002AAA", name: "Sample Holiday Meals", offset: 46, about: "Sample event, noon-4 PM, sample park.", skills: [], shiftHours: null },
  { id: "701SAMPLE000014AAA", name: "Sample General Volunteering", offset: null, about: "Open-ended sample volunteering.", skills: [], shiftHours: null },
];

const SKILL_GROUPS: Record<string, string> = {
  "K9 Training & Support": "K9 and Peer Support", "Mentoring and Peer Support": "K9 and Peer Support", "Driving and Transport": "Events and Logistics",
  "Event Planning": "Events and Logistics", "Event Support and Logistics": "Events and Logistics", "Grant Writing": "Fundraising and Partnerships",
  "Donor Outreach and Stewardship": "Fundraising and Partnerships", "Social Media and Outreach": "Marketing and Creative",
  "Graphic Design, Photo, and Video": "Marketing and Creative", "Writing and Editing": "Marketing and Creative",
  "Technology and Websites": "Tech and Operations", "Admin and Data Entry": "Tech and Operations", "Licensed Professional Services": "Professional Services",
  "Other": "Other",
};
const GROUPS = ["K9 and Peer Support", "Events and Logistics", "Fundraising and Partnerships", "Marketing and Creative", "Tech and Operations", "Professional Services", "Other"];
const AVAILABILITY = ["Weekdays", "Weekends", "Morning", "Afternoon", "Evening"];

const PEOPLE: Person[] = [
  { id: "003SAMPLE0000101", first: "Avery", last: "Sample", skills: ["Event Planning", "Grant Writing"], availability: ["Weekends"], status: "Active", hours: 14.5, lastDay: null, place: { zip: "33458", state: "FL", ac: "561" } },
  { id: "003SAMPLE0000102", first: "Blake", last: "Example", skills: ["Event Support and Logistics", "Driving and Transport"], availability: ["Weekdays", "Morning"], status: "Active", hours: 6, lastDay: null, place: { ac: "561" } },
  { id: "003SAMPLE0000103", first: "Casey", last: "Testperson", skills: ["Social Media and Outreach"], availability: ["Evening"], status: "New Sign Up", hours: 0, lastDay: null, place: { ac: "954" } },
  { id: "003SAMPLE0000104", first: "Devon", last: "Madeup", skills: ["K9 Training & Support", "Mentoring and Peer Support"], availability: ["Weekends", "Afternoon"], status: "Active", hours: 22, lastDay: null, place: { ac: "772" } },
  { id: "003SAMPLE0000105", first: "Emery", last: "Fictional", skills: ["Technology and Websites", "Admin and Data Entry"], availability: [], status: null, hours: 3, lastDay: null, place: { state: "Georgia" } },
  { id: "003SAMPLE0000106", first: "Finley", last: "Placeholder", skills: [], availability: ["Weekdays"], status: "Active", hours: 0, lastDay: null },
  ...([
    ["Gray", { ac: "561" }, ["Event Support and Logistics"]],
    ["Harper", { zip: "33411", state: "FL", ac: "561" }, ["Event Support and Logistics", "Social Media and Outreach"]],
    ["Indigo", { ac: "728" }, ["Admin and Data Entry"]],
    ["Jules", { zip: "33401", state: "FL" }, ["Licensed Professional Services"]],
    ["Kai", { ac: "561" }, ["K9 Training & Support", "Event Support and Logistics"]],
    ["Lane", { ac: "561" }, ["Other"]],
    ["Marlow", { ac: "561" }, ["Driving and Transport", "Technology and Websites"]],
    ["Noel", { zip: "33301", state: "FL", ac: "954" }, ["Event Support and Logistics", "Mentoring and Peer Support"]],
    ["Oakley", { ac: "754" }, ["Graphic Design, Photo, and Video"]],
    ["Parker", { ac: "954" }, ["Technology and Websites"]],
    ["Quinn", { ac: "305" }, ["Event Planning", "Social Media and Outreach"]],
    ["Reese", { ac: "786" }, ["Licensed Professional Services"]],
    ["Sage", { ac: "772" }, ["Event Support and Logistics"]],
    ["Tatum", { zip: "34994", state: "FL" }, ["Admin and Data Entry", "Other"]],
    ["Umber", { zip: "32801", state: "FL", ac: "407" }, ["K9 Training & Support"]],
    ["Vale", { zip: "33602", state: "FL", ac: "813" }, ["Mentoring and Peer Support", "Event Support and Logistics"]],
    ["Wren", { zip: "33701", state: "FL", ac: "727" }, ["Technology and Websites"]],
    ["Xen", { zip: "32202", state: "FL", ac: "904" }, ["Licensed Professional Services", "Event Support and Logistics"]],
    ["Yael", { zip: "32301", state: "FL", ac: "850" }, ["K9 Training & Support"]],
    ["Zion", { state: "FL" }, ["Other"]],
    ["Arden", { zip: "22301", state: "VA", ac: "703" }, ["Technology and Websites", "Admin and Data Entry"]],
    ["Briar", { ac: "757" }, ["K9 Training & Support"]],
    ["Cedar", { zip: "30301", state: "GA" }, ["Social Media and Outreach"]],
    ["Dale", { ac: "914" }, ["Licensed Professional Services"]],
    ["Ellis", { ac: "210" }, ["Event Support and Logistics"]],
    ["Fern", { ac: "619" }, ["Graphic Design, Photo, and Video"]],
    ["Glen", {}, ["Other"]],
    ["Hollis", { ac: "973" }, ["Event Support and Logistics"]],
    ["Ivory", { ac: "617" }, ["Admin and Data Entry"]],
  ] as [string, Place, string[]][]).map(([first, place, skills], i): Person => ({
    id: `003SAMPLE${String(107 + i).padStart(7, "0")}`, first, last: ["Sample", "Example", "Testperson", "Madeup", "Fictional"][i % 5], skills, availability: [], status: "Active", hours: 0, lastDay: null, place,
  })),
];

let signups: Signup[] = [];
let hours: Hours[] = [];
let walkIns: Person[] = [];
let seq = 0;

function todayEt(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const startOf = (e: Ev) => (e.offset === null ? null : addDays(todayEt(), e.offset));

export function resetEventsMock(): void {
  seq = 0;
  walkIns = [];
  signups = [
    { eventId: "701SAMPLE000011AAA", contactId: "003SAMPLE0000101", status: "Confirmed" },
    { eventId: "701SAMPLE000011AAA", contactId: "003SAMPLE0000102", status: "Confirmed" },
    { eventId: "701SAMPLE000011AAA", contactId: "003SAMPLE0000103", status: "Confirmed" },
    { eventId: "701SAMPLE000011AAA", contactId: "003SAMPLE0000106", status: "Canceled" },
    { eventId: "701SAMPLE000012AAA", contactId: "003SAMPLE0000104", status: "Confirmed" },
    { eventId: "701SAMPLE000001AAA", contactId: "003SAMPLE0000101", status: "Confirmed" },
    { eventId: "701SAMPLE000001AAA", contactId: "003SAMPLE0000102", status: "Confirmed" },
    { eventId: "701SAMPLE000006AAA", contactId: "003SAMPLE0000101", status: "Completed" },
    { eventId: "701SAMPLE000006AAA", contactId: "003SAMPLE0000104", status: "Completed" },
  ];
  const past = addDays(todayEt(), -12);
  hours = [
    { id: "a1HSAMPLE0000001", eventId: "701SAMPLE000006AAA", contactId: "003SAMPLE0000101", day: past, hours: 3, inAt: null, outAt: null, method: "Tap", createdAt: 1 },
    { id: "a1HSAMPLE0000002", eventId: "701SAMPLE000006AAA", contactId: "003SAMPLE0000104", day: past, hours: null, inAt: null, outAt: null, method: "Tap", createdAt: 2 },
    { id: "a1HSAMPLE0000003", eventId: "701SAMPLE000014AAA", contactId: "003SAMPLE0000105", day: addDays(todayEt(), -20), hours: 3, inAt: null, outAt: null, method: "Entered", createdAt: 3 },
  ];
}
resetEventsMock();

const everyone = () => [...PEOPLE, ...walkIns];
/** Someone from the main sample set (found with "Find a person"), who can be checked in as a walk-in. */
function fromSearch(id: string): Person | null {
  const p = mockSearch("").people.find((x) => x.id === id);
  if (!p) return null;
  const [first, ...rest] = p.name.split(" ");
  return { id, first, last: rest.join(" ") || first, skills: [], availability: [], status: null, hours: 0, lastDay: null };
}
const personOf = (id: string) => everyone().find((p) => p.id === id) ?? fromSearch(id);
const nameOf = (p: Person) => `${p.first} ${p.last}`;
const findEv = (id: string) => EVENTS.find((e) => e.id === id) ?? null;

function openNow(e: Ev): boolean {
  const s = startOf(e);
  if (!s) return true;
  const t = todayEt();
  return t >= addDays(s, -1) && t <= addDays(s, 1);
}

function summary(e: Ev): EventSummary {
  const hs = hours.filter((h) => h.eventId === e.id);
  return {
    id: e.id, name: e.name, start: startOf(e), end: startOf(e), active: true, open: openNow(e),
    signedUp: signups.filter((s) => s.eventId === e.id && !["Canceled", "Sent", "Prospect"].includes(s.status)).length,
    checkedIn: new Set(hs.map((h) => h.contactId)).size,
    hours: hs.reduce((n, h) => n + (h.hours ?? 0), 0),
    hoursToFill: hs.filter((h) => h.hours === null).length,
  };
}

export function mockEvents(): EventsList {
  const t = todayEt();
  const evs = EVENTS.filter((e) => { const s = startOf(e); return s === null || (s >= addDays(t, -14) && s <= addDays(t, 60)); })
    .sort((a, b) => (startOf(a) ?? "9999").localeCompare(startOf(b) ?? "9999"));
  return { asOf: new Date().toISOString(), today: t, events: evs.map(summary) };
}

/** The sample volunteers with an agreement saved: the same ones as on Event sign-ups (worker/event-signups.ts). */
const AGREED = new Set(["003SAMPLE0000101", "003SAMPLE0000102", "003SAMPLE0000104", "003SAMPLE0000004"]);

function row(e: Ev, contactId: string): EventPerson {
  const p = personOf(contactId);
  const s = signups.find((x) => x.eventId === e.id && x.contactId === contactId) ?? null;
  const h = hours.find((x) => x.eventId === e.id && x.contactId === contactId) ?? null;
  return {
    contactId, name: p ? nameOf(p) : "Unknown", signup: s?.status ?? null, came: !!h,
    checkedInAt: h?.inAt ?? null, checkedOutAt: h?.outAt ?? null, hours: h?.hours ?? null, method: h?.method ?? null, own: false,
    agreed: AGREED.has(contactId),
  };
}

export function mockEvent(id: string, last: string | null = null): EventDetail | null {
  const e = findEv(id);
  if (!e) return null;
  const ids = new Set([...signups.filter((s) => s.eventId === id).map((s) => s.contactId), ...hours.filter((h) => h.eventId === id).map((h) => h.contactId)]);
  const people = [...ids].map((c) => row(e, c)).sort((a, b) => {
    const pa = personOf(a.contactId), pb = personOf(b.contactId);
    return `${pa?.last} ${pa?.first}`.localeCompare(`${pb?.last} ${pb?.first}`);
  });
  return {
    asOf: new Date().toISOString(), today: todayEt(),
    event: { ...summary(e), about: e.about, skills: e.skills, shiftHours: e.shiftHours },
    people, last: last ? people.find((p) => p.contactId === last) ?? null : null,
  };
}

export type MockAnswer = EventDetail | { status: 400 | 404; error: string };

function setSignup(eventId: string, contactId: string, status: string, add: boolean) {
  const s = signups.find((x) => x.eventId === eventId && x.contactId === contactId);
  if (s) s.status = status;
  else if (add) signups.push({ eventId, contactId, status });
}

function checkIn(e: Ev, contactId: string, method: CheckInMethod) {
  if (hours.some((h) => h.eventId === e.id && h.contactId === contactId)) return;
  hours.push({ id: `a1HSAMPLE${String(++seq + 100).padStart(7, "0")}`, eventId: e.id, contactId, day: todayEt(), hours: null,
    inAt: new Date().toISOString(), outAt: null, method, createdAt: Date.now() });
  setSignup(e.id, contactId, "Completed", true);
}

export function mockEventWrite(kind: "checkin" | "undo" | "checkout" | "hours", eventId: string, contactId: string, extra: { method?: CheckInMethod; hours?: number } = {}): MockAnswer {
  const e = findEv(eventId);
  if (!e || !personOf(contactId)) return { status: 404, error: "not_found" };
  const h = hours.find((x) => x.eventId === eventId && x.contactId === contactId);
  if (kind === "checkin") {
    if (!openNow(e)) return { status: 400, error: "not_open" };
    checkIn(e, contactId, extra.method ?? "Tap");
  } else if (kind === "undo") {
    if (!h || !h.inAt || Date.parse(h.inAt) < Date.now() - 12 * 3600_000) return { status: 400, error: "cannot_undo" };
    hours = hours.filter((x) => x !== h);
    setSignup(eventId, contactId, "Confirmed", false);
  } else if (kind === "checkout") {
    if (!h || !h.inAt) return { status: 400, error: "not_checked_in" };
    if (!h.outAt) {
      h.outAt = new Date().toISOString();
      if (h.hours === null) h.hours = Math.min(16, Math.max(1, Math.round((Date.parse(h.outAt) - Date.parse(h.inAt)) / 900_000)) * 0.25);
    }
  } else {
    if (!h) return { status: 400, error: "not_checked_in" };
    h.hours = extra.hours ?? h.hours;
  }
  return mockEvent(eventId, contactId)!;
}

export function mockHoursAll(eventId: string, each: number): MockAnswer {
  if (!findEv(eventId)) return { status: 404, error: "not_found" };
  let n = 0;
  for (const h of hours) if (h.eventId === eventId && h.hours === null) { h.hours = each; n++; }
  return { ...mockEvent(eventId)!, updated: n };
}

export function mockWalkIn(eventId: string, w: { firstName: string; lastName: string; email: string | null; phone: string | null }): MockAnswer {
  const e = findEv(eventId);
  if (!e) return { status: 404, error: "not_found" };
  if (!openNow(e)) return { status: 400, error: "not_open" };
  // The sample people have no email on file, so "taken@example.org" stands in for an address someone else already uses.
  if (w.email === "taken@example.org") return { status: 400, error: "ambiguous" };
  const p: Person = { id: `003SAMPLE${String(200 + ++seq).padStart(7, "0")}`, first: w.firstName, last: w.lastName, skills: [], availability: [], status: null, hours: 0, lastDay: null };
  walkIns.push(p);
  checkIn(e, p.id, "Walk-in");
  return mockEvent(eventId, p.id)!;
}

export function mockAddPerson(w: { firstName: string; lastName: string; email: string | null; phone: string | null; volunteer: boolean; not: string[] }) {
  const name = `${w.firstName} ${w.lastName}`;
  const same = mockSame(name, w.email, w.phone).filter((p) => !w.not.includes(p.id) && (p.by !== "name" || w.not.length === 0));
  if (same.length) return { same };
  const id = `003SAMPLE${String(200 + ++seq).padStart(7, "0")}`;
  mockNewPerson(id, { name, email: w.email ?? "", phone: w.phone ?? "" });
  if (w.volunteer) walkIns.push({ id, first: w.firstName, last: w.lastName, skills: [], availability: [], status: "Active", hours: 0, lastDay: null });
  return { added: id };
}

export function mockAddHours(contactId: string, eventId: string, day: string, h: number): HoursLog | { status: 400 | 404; error: string } {
  const e = findEv(eventId);
  if (!e || !personOf(contactId)) return { status: 404, error: "not_found" };
  if (day > todayEt() || day < addDays(todayEt(), -365)) return { status: 400, error: "bad_day" };
  hours.push({ id: `a1HSAMPLE${String(++seq + 100).padStart(7, "0")}`, eventId, contactId, day, hours: h, inAt: null, outAt: null, method: "Entered", createdAt: Date.now() });
  setSignup(eventId, contactId, "Completed", true);
  return mockLog();
}

/** Approved work outside an event (hours-mock.ts), so it counts in the log like any other hours. */
export function mockOutsideHours(contactId: string, work: WorkEntry, method: "Logged" | "Entered", signedBy: string): void {
  hours.push({ id: `a1HSAMPLE${String(++seq + 100).padStart(7, "0")}`, eventId: "", contactId, day: work.day, hours: work.hours, inAt: null, outAt: null, method, createdAt: Date.now(), work, signedBy, signedOn: todayEt() });
}
/** Signs for one person's hours that nobody has signed for. */
export function mockSignHours(contactId: string, signedBy: string): void {
  for (const h of hours) if (h.contactId === contactId && h.hours !== null && !h.signedBy) Object.assign(h, { signedBy, signedOn: todayEt() });
}
export const mockName = (id: string): string | null => { const p = personOf(id); return p ? nameOf(p) : null; };
/** One person's hours, newest first, as WCF_MemberHours sends them. */
export const mockPersonHours = (id: string): Record<string, unknown>[] =>
  hours.filter((h) => h.contactId === id && h.hours !== null).sort((a, b) => b.day.localeCompare(a.day))
    .map((h) => ({ event: findEv(h.eventId)?.name ?? null, ...h.work, day: h.day, hours: h.hours, signedBy: h.signedBy ?? null, signedOn: h.signedOn ?? null }));

export function mockLog(): HoursLog {
  const t = todayEt(), yearAgo = addDays(t, -365), monthAgo = addDays(t, -30), since = addDays(t, -90);
  const done = hours.filter((h) => h.day >= yearAgo && h.day <= t);
  const byPerson = new Map<string, number>();
  for (const h of done) byPerson.set(h.contactId, (byPerson.get(h.contactId) ?? 0) + (h.hours ?? 0));
  return {
    asOf: new Date().toISOString(), today: t,
    totals: {
      hoursYear: done.reduce((n, h) => n + (h.hours ?? 0), 0),
      hoursMonth: done.filter((h) => h.day >= monthAgo).reduce((n, h) => n + (h.hours ?? 0), 0),
      volunteersYear: byPerson.size, hoursToFill: done.filter((h) => h.hours === null).length,
    },
    top: [...byPerson.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([id, n]) => ({ personId: id, name: personOf(id) ? nameOf(personOf(id)!) : null, hours: n })),
    rows: hours.filter((h) => h.day >= since).sort((a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt).map((h) => ({
      id: h.id, personId: h.contactId, name: personOf(h.contactId) ? nameOf(personOf(h.contactId)!) : null,
      eventId: h.work ? null : h.eventId, event: h.work?.kind ?? findEv(h.eventId)?.name ?? null, day: h.day, hours: h.hours, method: h.method,
    })),
    events: EVENTS.filter((e) => { const s = startOf(e); return s === null || (s <= t && s >= yearAgo); })
      .map((e) => ({ id: e.id, name: e.name, start: startOf(e) })),
  };
}

export function mockOptions(): VolunteerOptions {
  return { skills: Object.entries(SKILL_GROUPS).map(([skill, group]) => ({ skill, group })), groups: GROUPS, availability: AVAILABILITY };
}

const isVolunteer = (p: Person) => p.status !== "Inactive" && (p.skills.length > 0 || p.status === "Active" || p.hours > 0);
const groupsOf = (p: Person) => GROUPS.filter((x) => p.skills.some((s) => SKILL_GROUPS[s] === x));

/** As Salesforce answers: rough places included, no names. The route turns places into areas. */
export function mockMap() {
  const all = everyone().filter(isVolunteer);
  return { asOf: new Date().toISOString(), rows: all.map((p) => ({ skills: p.skills, groups: groupsOf(p), place: p.place ?? {} })), more: false, options: mockOptions() };
}

export const mockVolunteer = (id: string) => {
  const p = everyone().find((x) => x.id === id);
  return p ? { id, name: nameOf(p), hours: p.hours } : null;
};

/** As Salesforce answers, everyone found and their rough places; the route turns places into areas and cuts the list. */
export function mockPeople({ q, type, skills, groups, availability }: { q: string | null; type: string | null; skills: string[]; groups: string[]; availability: string[] }) {
  const wantS = new Set(skills), wantG = new Set(groups), wantA = new Set(availability), t = q?.toLowerCase() ?? "";
  const named = (n: string) => (t.length === 1 ? n.toLowerCase().split(" ").some((w) => w.startsWith(t)) : n.toLowerCase().includes(t));
  const onEvents = new Map(samplePeople().map((p) => [p.id, p]));
  const volunteers = everyone().filter((p) => isVolunteer(p) || (t && p.status === "Inactive"));
  const only = [...onEvents.values()].filter((p) => !everyone().some((v) => v.id === p.id)).map((p): Person => {
    const [first, ...rest] = p.name.split(" ");
    return { id: p.id, first, last: rest.join(" "), skills: [], availability: [], status: null, hours: p.hours, lastDay: null };
  });
  const people = [...volunteers, ...only].flatMap((p) => {
    const g = groupsOf(p), e = onEvents.get(p.id);
    const hitS = p.skills.filter((s) => wantS.has(s)).length, hitG = g.filter((x) => wantG.has(x)).length;
    if (!named(nameOf(p)) || (wantS.size + wantG.size > 0 && hitS + hitG === 0)) return [];
    if (wantA.size > 0 && p.availability.length > 0 && !p.availability.some((a) => wantA.has(a))) return [];
    if (type && (!e || e.own || !e.types.includes(type))) return [];
    const total = p.hours + hours.filter((h) => h.contactId === p.id).reduce((n, h) => n + (h.hours ?? 0), 0);
    return [{ events: 0, came: 0, lastEvent: null, lastEventDay: null, own: false, notes: 0, great: 0, problems: 0, types: [], ...e,
      id: p.id, name: nameOf(p), skills: p.skills, groups: g, availability: p.availability, status: p.status, hours: total,
      lastDay: hours.filter((h) => h.contactId === p.id).map((h) => h.day).sort().pop() ?? p.lastDay, matched: hitS, matchedGroups: hitG, place: p.place ?? {} }];
  }).sort((a, b) => (type ? Math.sign(b.great) - Math.sign(a.great) : 0) || b.matched - a.matched || b.matchedGroups - a.matchedGroups || b.hours - a.hours || a.name.localeCompare(b.name));
  return { asOf: new Date().toISOString(), total: people.length, shown: people.length, more: false, people, options: mockOptions(), types: SAMPLE_TYPES };
}
