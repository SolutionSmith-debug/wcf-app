// Event sign-ups for staff: /api/event-signups. Who signed up for which WCF events, and notes on how it went (Seth, Dec 23
// 2026: "a back office tracker for who signed up for which events. And we should be able to add notes to their accounts from
// those events. Say they did a very good job or a bad job, or we need to prioritize them for certain types of events").
//
//   GET  /                 every event from the last year on, with its counts
//   GET  /event/:id        one event and everyone on its list
//   GET  /person/:id       one person's events, volunteer agreement and notes
//   POST /people           {q, type}: people who signed up in the last two years, by name and by the kind of event to ask them for
//   POST /notes            {personId, eventId, rating, types, text}: add a note
//   POST /notes/:id/remove take a note off the app (Salesforce keeps it, marked Removed)
//
// Runs as the signed-in staff member through the Apex class WCF_AppEventSignups ("with sharing", USER_MODE), so only people
// with the WCF_Volunteer_Staff permission set see or change anything. Nobody sees notes about themselves, and the person a
// note is about never sees it in the app. Every answer is re-shaped field by field: no email, phone, program or health detail.
// The activity log says whose record got a note or lost one, never the rating, the kinds of event or the words. Never an agent tool.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { details, isCampaignId, kindOf, line, list, sampleDay, ymd } from "./member-events";
import { todayEt } from "./member-data";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  NOTE_MAX, SIGNUP_STATES, type EventCounts, type EventNote, type NoteFacts, type NoteInput, type PersonEvent, type PersonSignups, type SignupEvent, type SignupEvents,
  type SignupPerson, type SignupState, type TrackedEvent, type TrackedPeople, type TrackedPerson,
} from "../src/lib/event-signups";

const BASE = "/services/apexrest/wcfeventsignups/v1";

export const eventSignups = new Hono<{ Bindings: Env; Variables: Vars }>();
eventSignups.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);

// ── checking what comes in ───────────────────────────────────────────────────

const SAMPLE_PERSON = /^003SAMPLE[0-9]{7}$/, SAMPLE_NOTE = /^a5NSAMPLE[0-9]{7}$/;
const personId = (c: C, x: unknown): x is string => typeof x === "string" && ((isSfId(x) && x.startsWith("003")) || (mock(c) && SAMPLE_PERSON.test(x)));
const noteId = (c: C, x: unknown): boolean => typeof x === "string" && (isSfId(x) || (mock(c) && SAMPLE_NOTE.test(x)));
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/g;

type Bad = { error: "bad_request" | "bad_text" | "empty" };
/** A note as the form sent it. Salesforce checks the rating and the kinds of event against its own lists. */
export function cleanNote(b: Record<string, unknown> | null, okPerson: (x: unknown) => x is string): NoteInput | Bad {
  const no: Bad = { error: "bad_request" };
  if (!b || Object.keys(b).some((k) => !["personId", "eventId", "rating", "types", "text"].includes(k)) || !okPerson(b.personId)) return no;
  const eventId = b.eventId ?? null, rating = b.rating ?? null, types = b.types ?? [], raw = b.text ?? "";
  if (eventId !== null && !isCampaignId(eventId)) return no;
  if (rating !== null && (typeof rating !== "string" || !rating || rating.length > 40)) return no;
  if (!Array.isArray(types) || types.length > 30 || new Set(types).size !== types.length || !types.every((t): t is string => typeof t === "string" && t.length > 0 && t.length <= 80 && !t.includes(";"))) return no;
  if (typeof raw !== "string") return no;
  const text = raw.replace(/\r\n?/g, "\n").replace(CONTROL, " ").trim();
  if (text.length > NOTE_MAX) return { error: "bad_text" };
  if (rating === null && types.length === 0 && !text) return { error: "empty" };
  return { personId: b.personId, eventId, rating, types, text };
}

// ── shaping what comes back ──────────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const int = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
const hoursOf = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1e6 ? Math.round(x * 100) / 100 : 0);
/** Hours on one event: null when nobody recorded that they were there. */
const hoursOrNull = (x: unknown): number | null => (typeof x === "number" ? hoursOf(x) : null);
const words = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 50).map((t) => line(t, 80)).filter(Boolean) : []);
const stateOf = (x: unknown): SignupState | null => SIGNUP_STATES.find((s) => s === x) ?? null;
const idOf = (x: unknown, prefix: string): string | null => (typeof x === "string" && x.startsWith(prefix) && (isSfId(x) || /SAMPLE/.test(x)) ? x : null);

const choicesOf = (o: Record<string, unknown>) => ({ ratings: words(o.ratings), types: words(o.types) });
/** Nothing about notes on the staff member's own row, whatever Salesforce sent. */
const factsOf = (o: Record<string, unknown>): NoteFacts =>
  (o.own === true ? { notes: 0, great: 0, problems: 0, types: [] } : { notes: int(o.notes), great: int(o.great), problems: int(o.problems), types: words(o.types) });

function shapeEvent(o: Record<string, unknown>): TrackedEvent | null {
  const kind = kindOf(o.kind), name = line(o.name, 120), start = ymd(o.start);
  return isCampaignId(o.id) && kind && name && start ? { id: o.id, kind, name, start, end: ymd(o.end) } : null;
}
function shapeCounts(o: Record<string, unknown>): EventCounts | null {
  const e = shapeEvent(o);
  return e && { ...e, signedUp: int(o.signedUp), came: int(o.came), noShow: int(o.noShow), canceled: int(o.canceled), hours: hoursOf(o.hours) };
}
function shapeSignup(o: Record<string, unknown>): SignupPerson | null {
  const id = idOf(o.personId, "003"), state = stateOf(o.state);
  return id && state ? { personId: id, name: line(o.name, 120) || "Name not shared", state, since: ymd(o.since), hours: hoursOrNull(o.hours), agreedOn: ymd(o.agreedOn), own: o.own === true, ...factsOf(o) } : null;
}
function shapeTracked(o: Record<string, unknown>): TrackedPerson | null {
  const id = idOf(o.personId, "003");
  return id ? { personId: id, name: line(o.name, 120) || "Name not shared", events: int(o.events), came: int(o.came), hours: hoursOf(o.hours), last: line(o.last, 120) || null, lastDay: ymd(o.lastDay), own: o.own === true, ...factsOf(o) } : null;
}
function shapePersonEvent(o: Record<string, unknown>): PersonEvent | null {
  const e = shapeEvent(o), state = stateOf(o.state);
  return e && state ? { id: e.id, kind: e.kind, name: e.name, start: e.start, state, since: ymd(o.since), hours: hoursOrNull(o.hours) } : null;
}
function shapeNote(o: Record<string, unknown>): EventNote | null {
  return typeof o.id === "string" && (isSfId(o.id) || SAMPLE_NOTE.test(o.id))
    ? { id: o.id, eventId: isCampaignId(o.eventId) ? o.eventId : null, rating: line(o.rating, 40) || null, types: words(o.types), text: details(o.text), on: ymd(o.on), by: line(o.by, 80) || null } : null;
}
/** One person's page. for = who was asked about: an answer about anyone else is refused. */
export function shapePerson(raw: unknown, asked?: string): PersonSignups {
  const o = obj(raw), id = idOf(o.personId, "003");
  if (!id || (asked && id.slice(0, 15) !== asked.slice(0, 15))) throw new SalesforceError("upstream", "sign-ups answer did not match");
  return {
    personId: id, name: line(o.name, 120) || "Name not shared", hours: hoursOf(o.hours), agreedOn: ymd(o.agreedOn), agreedVersion: line(o.agreedVersion, 20) || null,
    events: list(o.events).slice(0, 200).map(shapePersonEvent).filter((x) => x !== null), notes: list(o.notes).slice(0, 100).map(shapeNote).filter((x) => x !== null), ...choicesOf(o),
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

/** What WCF_AppEventSignups may answer with that the pages have words for. */
const KNOWN = ["not_on_event", "bad_rating", "bad_type", "bad_text", "empty"];
function fail(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode && KNOWN.includes(e.apexCode)) return c.json({ error: e.apexCode }, 400);
  return handleSfError(c, e);
}
const ask = (c: C, path: string, query?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", path, query, undefined, BASE);
const tell = (c: C, path: string, body: unknown) => apex<unknown>(c.env, c.get("session"), "POST", path, undefined, body, BASE);

eventSignups.get("/", async (c) => {
  const out = (canSee: boolean, raw: unknown): SignupEvents =>
    ({ canSee, today: todayEt(), events: list(obj(raw).events).slice(0, 200).map(shapeCounts).filter((x) => x !== null) });
  try {
    return c.json(out(true, mock(c) ? sampleEvents() : await ask(c, "/events")));
  } catch (e) {
    // Staff without the permission set may not even call the class: that is a plain "no".
    if (e instanceof SalesforceError && e.code === "forbidden") return c.json(out(false, null));
    return handleSfError(c, e);
  }
});

eventSignups.get("/event/:id", async (c) => {
  const id = c.req.param("id");
  if (!isCampaignId(id)) return c.json({ error: "bad_request" }, 400);
  try {
    const o = obj(mock(c) ? sampleEvent(id) : await ask(c, "/event", { id })), event = shapeEvent(obj(o.event));
    if (!event || event.id.slice(0, 15) !== id.slice(0, 15)) throw new SalesforceError("upstream", "event answer did not match");
    return c.json({ today: todayEt(), event, people: list(o.people).slice(0, 1000).map(shapeSignup).filter((x) => x !== null), more: o.more === true, ...choicesOf(o) } satisfies SignupEvent);
  } catch (e) {
    return fail(c, e);
  }
});

/** A POST so that a name someone searched for is never in a web address or a log. */
eventSignups.post("/people", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => k !== "q" && k !== "type") || (b.q !== undefined && typeof b.q !== "string") || (b.type !== undefined && b.type !== null && typeof b.type !== "string"))
    return c.json({ error: "bad_request" }, 400);
  const q = line(b.q, 60), type = line(b.type, 80) || null;
  try {
    const o = obj(mock(c) ? samplePeople(q, type) : await tell(c, "/people", { q: q || null, type }));
    return c.json({ people: list(o.people).slice(0, 200).map(shapeTracked).filter((x) => x !== null), more: o.more === true, types: words(o.types) } satisfies TrackedPeople);
  } catch (e) {
    return fail(c, e);
  }
});

eventSignups.get("/person/:id", async (c) => {
  const id = c.req.param("id");
  if (!personId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapePerson(mock(c) ? samplePerson(id) : await ask(c, "/person", { id }), id));
  } catch (e) {
    return fail(c, e);
  }
});

async function record(c: C, action: "event_note.add" | "event_note.remove", id: string | null, e?: unknown): Promise<void> {
  const s = c.get("session"), denied = e instanceof SalesforceError && e.code === "forbidden";
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: id, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: denied && (e as Error).message === OWN_RECORD ? OWN_RECORD : null });
}

eventSignups.post("/notes", requireAppWrite, async (c) => {
  const n = cleanNote(await jsonObject(c), (x): x is string => personId(c, x));
  if ("error" in n) return c.json({ error: n.error }, 400);
  try {
    const p = shapePerson(mock(c) ? sampleAdd(n) : await tell(c, "/note", { contactId: n.personId, eventId: n.eventId, rating: n.rating, types: n.types, text: n.text || null }), n.personId);
    await record(c, "event_note.add", p.personId);
    return c.json(p);
  } catch (e) {
    await record(c, "event_note.add", n.personId, e);
    return fail(c, e);
  }
});

eventSignups.post("/notes/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!noteId(c, id) || !b || Object.keys(b).length > 0) return c.json({ error: "bad_request" }, 400);
  try {
    const p = shapePerson(mock(c) ? sampleRemove(id) : await tell(c, "/remove", { noteId: id }));
    await record(c, "event_note.remove", p.personId);
    return c.json(p);
  } catch (e) {
    await record(c, "event_note.remove", null, e);
    return fail(c, e);
  }
});

// ── sample data for localhost. All made up, and kept until the dev server restarts ─────────────

const RATINGS = ["Great job", "Good job", "Had problems"];
const TYPES = ["Food and meals", "Fundraisers and galas", "Golf and sports", "Service dog events", "Community outreach", "Setup and logistics"];
/** Days from today to the made-up gala weekend: a Friday (0), Saturday (1) or Sunday (2) at least five weeks away. */
const galaDay = (n: number) => 35 + ((5 - new Date(`${sampleDay(35)}T12:00:00Z`).getUTCDay() + 7) % 7) + n;
export const SAMPLE_EVENTS = [
  { id: "701SAMPLE000012AAA", kind: "event", name: "Sample Welcome Reception", get days() { return galaDay(0); } }, { id: "701SAMPLE000013AAA", kind: "fundraiser", name: "Sample Gala Dinner", get days() { return galaDay(1); } },
  { id: "701SAMPLE000014AAA", kind: "event", name: "Sample Farewell Breakfast", get days() { return galaDay(2); } },
  { id: "701SAMPLE000011AAA", kind: "volunteer", name: "Sample Pantry Day", days: 0 }, { id: "701SAMPLE000008AAA", kind: "event", name: "Sample Thank-You Dinner", days: 0 },
  { id: "701SAMPLE000004AAA", kind: "fundraiser", name: "Sample Benefit Dinner", days: 60 }, { id: "701SAMPLE000002AAA", kind: "volunteer", name: "Sample Holiday Meals", days: 46 },
  { id: "701SAMPLE000005AAA", kind: "event", name: "Sample Partner Breakfast", days: 39 }, { id: "701SAMPLE000003AAA", kind: "event", name: "Sample Family Cookout", days: 32 }, { id: "701SAMPLE000001AAA", kind: "volunteer", name: "Sample Food Pantry", days: 18 },
  { id: "701SAMPLE000006AAA", kind: "volunteer", name: "Sample Park Cleanup", days: -12 }, { id: "701SAMPLE000007AAA", kind: "event", name: "Sample Golf Morning", days: -58 },
];
export const SAMPLE_PEOPLE = [
  { id: "003SAMPLE0000101", name: "Avery Sample", hours: 14.5, agreed: -20 }, { id: "003SAMPLE0000102", name: "Blake Example", hours: 6, agreed: -9 },
  { id: "003SAMPLE0000103", name: "Casey Testperson", hours: 0, agreed: null }, { id: "003SAMPLE0000104", name: "Devon Madeup", hours: 22, agreed: -64 },
  { id: "003SAMPLE0000107", name: "Gray Sample", hours: 0, agreed: null }, { id: "003SAMPLE0000108", name: "Harper Example", hours: 0, agreed: null },
  { id: "003SAMPLE0000109", name: "Indigo Testperson", hours: 0, agreed: null }, { id: "003SAMPLE0000004", name: "Alicia Moreno", hours: 5.5, agreed: -41 }, { id: "003SAMPLE0000199", name: "Sample Staff", hours: 2, agreed: -30 },
];
const OWN = "003SAMPLE0000199";
export type SampleRow = { e: string; p: string; state: SignupState; hours?: number; since: number };
export const SAMPLE_SIGNUPS: SampleRow[] = [
  ...["101", "102", "103"].map((n): SampleRow => ({ e: "701SAMPLE000011AAA", p: `003SAMPLE0000${n}`, state: "signed_up", since: -4 })),
  ...["101", "102", "104", "107", "108", "109"].map((n, i): SampleRow => ({ e: "701SAMPLE000008AAA", p: `003SAMPLE0000${n}`, state: "signed_up", since: -20 + i })),
  ...["101", "102", "104", "107", "108", "109"].map((n, i): SampleRow => ({ e: "701SAMPLE000013AAA", p: `003SAMPLE0000${n}`, state: "signed_up", since: -14 + i })),
  ...["102", "104", "108"].map((n, i): SampleRow => ({ e: "701SAMPLE000012AAA", p: `003SAMPLE0000${n}`, state: "signed_up", since: -10 + i })),
  ...["104", "107"].map((n, i): SampleRow => ({ e: "701SAMPLE000014AAA", p: `003SAMPLE0000${n}`, state: "signed_up", since: -9 + i })),
  { e: "701SAMPLE000008AAA", p: "003SAMPLE0000004", state: "canceled", since: -18 },
  { e: "701SAMPLE000001AAA", p: "003SAMPLE0000101", state: "signed_up", since: -3 }, { e: "701SAMPLE000001AAA", p: "003SAMPLE0000102", state: "signed_up", since: -2 },
  { e: "701SAMPLE000001AAA", p: "003SAMPLE0000103", state: "canceled", since: -6 }, { e: "701SAMPLE000001AAA", p: OWN, state: "signed_up", since: -1 },
  { e: "701SAMPLE000003AAA", p: "003SAMPLE0000004", state: "signed_up", since: -1 }, { e: "701SAMPLE000003AAA", p: "003SAMPLE0000103", state: "invited", since: -8 },
  { e: "701SAMPLE000006AAA", p: "003SAMPLE0000101", state: "came", hours: 3, since: -20 }, { e: "701SAMPLE000006AAA", p: "003SAMPLE0000104", state: "came", hours: 3.5, since: -19 },
  { e: "701SAMPLE000006AAA", p: "003SAMPLE0000103", state: "no_show", since: -15 },
  { e: "701SAMPLE000007AAA", p: "003SAMPLE0000104", state: "came", hours: 5, since: -70 }, { e: "701SAMPLE000007AAA", p: "003SAMPLE0000102", state: "came", hours: 4, since: -66 },
];
type SampleNote = { id: string; p: string; e: string | null; rating: string | null; types: string[]; text: string | null; on: string; by: string };
let sampleNotes: SampleNote[] | null = null;
let noteSeq = 10;
const notesNow = (): SampleNote[] => (sampleNotes ??= [
  { id: "a5NSAMPLE0000001", p: "003SAMPLE0000104", e: "701SAMPLE000007AAA", rating: "Great job", types: ["Golf and sports", "Fundraisers and galas"], text: "Ran registration alone for two hours and kept the line moving. Ask first for the next one.", on: sampleDay(-57), by: "Sample Coordinator" },
  { id: "a5NSAMPLE0000002", p: "003SAMPLE0000101", e: "701SAMPLE000006AAA", rating: "Great job", types: ["Setup and logistics"], text: null, on: sampleDay(-11), by: "Sample Coordinator" },
  { id: "a5NSAMPLE0000003", p: "003SAMPLE0000103", e: "701SAMPLE000006AAA", rating: "Had problems", types: [], text: "Didn't come and didn't call. Second time.", on: sampleDay(-11), by: "Sample Trainer" },
  { id: "a5NSAMPLE0000004", p: "003SAMPLE0000004", e: null, rating: "Good job", types: ["Food and meals"], text: "Good with families in line at the pantry.", on: sampleDay(-39), by: "Sample Coordinator" },
]);
const missing = () => new SalesforceError("not_found", "not found");
const sampleFacts = (p: string) => {
  const ns = p === OWN ? [] : notesNow().filter((n) => n.p === p);
  return { notes: ns.length, great: ns.filter((n) => n.rating === RATINGS[0]).length, problems: ns.filter((n) => n.rating === RATINGS[2]).length, types: TYPES.filter((t) => ns.some((n) => n.types.includes(t))) };
};
export const sampleEv = (e: (typeof SAMPLE_EVENTS)[number]) => ({ id: e.id, kind: e.kind, name: e.name, start: sampleDay(e.days), end: null });
function sampleEvents() {
  return { events: [...SAMPLE_EVENTS].sort((a, b) => b.days - a.days).map((e) => {
    const rows = SAMPLE_SIGNUPS.filter((s) => s.e === e.id), n = (...st: SignupState[]) => rows.filter((s) => st.includes(s.state)).length;
    return { ...sampleEv(e), signedUp: n("signed_up", "came", "no_show"), came: n("came"), noShow: n("no_show"), canceled: n("canceled"), hours: rows.reduce((a, s) => a + (s.hours ?? 0), 0) };
  }) };
}
function sampleEvent(id: string) {
  const e = SAMPLE_EVENTS.find((x) => x.id === id);
  if (!e) throw missing();
  return { event: sampleEv(e), ratings: RATINGS, types: TYPES, people: SAMPLE_SIGNUPS.filter((s) => s.e === id).map((s) => {
    const p = SAMPLE_PEOPLE.find((x) => x.id === s.p)!;
    return { personId: p.id, name: p.name, state: s.state, since: sampleDay(s.since), hours: s.hours ?? null, agreedOn: p.agreed === null ? null : sampleDay(p.agreed), own: p.id === OWN, ...sampleFacts(p.id) };
  }) };
}
function samplePeople(q: string, type: string | null) {
  const t = q.toLowerCase(), named = (n: string) => (t.length === 1 ? n.split(" ").some((w) => w.startsWith(t)) : n.includes(t));
  const last = (p: string) => SAMPLE_SIGNUPS.filter((s) => s.p === p && s.state !== "canceled" && s.state !== "invited").map((s) => SAMPLE_EVENTS.find((e) => e.id === s.e)!).sort((a, b) => b.days - a.days);
  const rows = SAMPLE_PEOPLE.map((p) => ({ personId: p.id, name: p.name, events: last(p.id).length, came: SAMPLE_SIGNUPS.filter((s) => s.p === p.id && s.state === "came").length, hours: p.hours,
    last: last(p.id)[0]?.name ?? null, lastDay: last(p.id)[0] ? sampleDay(last(p.id)[0].days) : null, own: p.id === OWN, ...sampleFacts(p.id) }));
  return { types: TYPES, people: rows.filter((p) => named(p.name.toLowerCase()) && (!type || p.types.includes(type)))
    .sort((a, b) => (type ? b.great - a.great : 0) || String(b.lastDay).localeCompare(String(a.lastDay))) };
}
function samplePerson(id: string) {
  if (id === OWN) throw new SalesforceError("forbidden", OWN_RECORD);
  const p = SAMPLE_PEOPLE.find((x) => x.id === id);
  if (!p) throw missing();
  return {
    personId: id, name: p.name, hours: p.hours, agreedOn: p.agreed === null ? null : sampleDay(p.agreed), agreedVersion: p.agreed === null ? null : "2026-12-23", ratings: RATINGS, types: TYPES,
    events: SAMPLE_SIGNUPS.filter((s) => s.p === id).map((s) => ({ ...sampleEv(SAMPLE_EVENTS.find((e) => e.id === s.e)!), state: s.state, since: sampleDay(s.since), hours: s.hours ?? null }))
      .sort((a, b) => b.start.localeCompare(a.start)),
    notes: notesNow().filter((n) => n.p === id).map((n) => ({ id: n.id, eventId: n.e, rating: n.rating, types: n.types, text: n.text, on: n.on, by: n.by })),
  };
}
function sampleAdd(n: NoteInput) {
  if (n.personId === OWN) throw new SalesforceError("forbidden", OWN_RECORD);
  if (n.eventId && !SAMPLE_SIGNUPS.some((s) => s.e === n.eventId && s.p === n.personId)) throw new SalesforceError("bad_request", "rejected", "not_on_event");
  notesNow().unshift({ id: `a5NSAMPLE${String(++noteSeq).padStart(7, "0")}`, p: n.personId, e: n.eventId, rating: n.rating, types: n.types, text: n.text || null, on: sampleDay(0), by: "Sample Staff" });
  return samplePerson(n.personId);
}
function sampleRemove(id: string) {
  const n = notesNow().find((x) => x.id === id);
  if (!n) throw missing();
  sampleNotes = notesNow().filter((x) => x !== n);
  return samplePerson(n.p);
}
