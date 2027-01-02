// Staff tools: /api/tools/*. Every Salesforce call runs AS THE SIGNED-IN STAFF USER through the Apex class
// WCF_AppTools, so their own profile, permission sets and sharing decide what they see and change.
//
//   POST /find                 {q}  the quick search key (/ or Ctrl+K): people, cohorts, dogs and events by name
//   GET  /since                     "since you were last here": what changed in Salesforce since the user's last visit
//   POST /since/seen                start "since" from now
//   GET  /timeline/:id              one person's timeline (Salesforce, plus their app account from D1)
//   GET  /k9-stage                  may this user move service dog applicants, and from and to which stages
//   POST /k9-stage/:id         {stage, reason, why when closing}  move or close one application; answers the Service Dog page
//   POST /address-check/:id         a ready-to-mail binder's address, checked with USPS (nothing is saved)
//
// Every answer is re-shaped field by field. The activity log gets stage moves and address checks: who, which record,
// the stage or USPS's verdict. Never the reason typed, never the address.

import { Hono } from "hono";
import { accountStatus } from "./accounts";
import { SEARCHABLE, cleanK9, cleanSearch, useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { mockK9, mockMoveStage, mockPerson, mockSearch } from "./mock";
import { mockMyTrack, myTrack } from "./my-track";
import { apex, OWN_RECORD, SalesforceError } from "./salesforce";
import { audit, now } from "./session";
import {
  CLOSED, CLOSE_WHY, SINCE_KEYS, STAGE_FROM, STAGE_TO, TIMELINE_KINDS, TIMELINE_PAGES,
  type AddressCheck, type FindData, type SinceData, type SinceItem, type SinceKey, type StageRules, type TimelineData, type TimelineEvent,
} from "./tools-types";
import { checkAddress, UspsError, verdictFrom, type PlainAddress } from "./usps";
import type { AccountStatus, Env, StaffSession, Vars } from "./types";
import { mayTake, sinceLine, type TrackKey } from "../src/lib/tracks";

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^(003|a0[A-Z])SAMPLE[0-9]{6,7}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const AT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const idOf = (x: unknown): string | null => (typeof x === "string" && (SF_ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
/** Printable text on one line: no control characters, spaces collapsed. */
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lineOrNull = (x: unknown, max: number): string | null => line(x, max) || null;
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? Math.min(x, 100_000) : 0);
const known = (x: unknown, allowed: readonly string[]): string[] =>
  Array.isArray(x) ? [...new Set(x.filter((h): h is string => typeof h === "string" && allowed.includes(h)))] : [];

/** "Since" looks back at most this far; Salesforce allows a day more. */
export const SINCE_MAX_S = 30 * 86_400;
/** With no earlier visit on record: the last day. */
const SINCE_FIRST_S = 86_400;

// ── shaping Salesforce's answers ─────────────────────────────────────────────

export function cleanFind(x: unknown, instanceUrl: string): FindData {
  const o = obj(x);
  return {
    query: line(o.query, 80),
    people: cleanSearch({ people: o.people }).people.slice(0, 8),
    cohorts: list(o.cohorts).flatMap((c) => {
      const id = idOf(c.id), name = line(c.name, 120);
      return id && name ? [{ id, name, status: lineOrNull(c.status, 40), start: ymd(c.start) }] : [];
    }).slice(0, 8),
    dogs: list(o.dogs).flatMap((d) => {
      const id = idOf(d.id), name = line(d.name, 80);
      if (!id || !name) return [];
      const handlerId = idOf(d.handlerId);
      return [{
        id, name, handlerId, handlerName: handlerId ? line(d.handlerName, 160) || "Unknown person" : null,
        salesforceUrl: handlerId ? null : `${instanceUrl}/lightning/r/Dog__c/${encodeURIComponent(id)}/view`,
      }];
    }).slice(0, 8),
    events: list(o.events).flatMap((c) => {
      const id = idOf(c.id), name = line(c.name, 120);
      return id && name ? [{ id, name, start: ymd(c.start) }] : [];
    }).slice(0, 8),
    hidden: known(o.hidden, ["cohorts", "dogs", "handlers", "events"]),
  };
}

/** Labels and links are the app's own; Salesforce sends only keys, counts and a few names. */
export const SINCE: Record<SinceKey, { label: string; href: string }> = {
  work: { label: "New follow-ups", href: "/work?filter=all" },
  updated: { label: "Follow-ups updated by someone else", href: "/work?filter=all" },
  interest: { label: "New Resiliency interest forms", href: "/people" },
  intake: { label: "Intake check-ins handed in", href: "/people" },
  checkins: { label: "Later check-ins handed in", href: "/resiliency" },
  apps: { label: "Service dog applications submitted", href: "/service-dog" },
  stages: { label: "Service dog applicants moved by someone else", href: "/service-dog" },
  certificates: { label: "Certificates sent", href: "/resiliency" },
  binders: { label: "Binders ready to mail", href: "/resiliency" },
  formErrors: { label: "New form problems", href: "/systems" },
};

export function cleanSince(x: unknown, since: number, first: boolean, capped: boolean): SinceData {
  const o = obj(x);
  const byKey = new Map<SinceKey, SinceItem>();
  for (const i of list(o.items)) {
    const key = SINCE_KEYS.find((k) => k === i.key);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      key, ...SINCE[key], count: count(i.count),
      rows: list(i.rows).slice(0, 5).map((r) => ({ personId: idOf(r.personId), name: line(r.name, 160) || "Unknown person", note: lineOrNull(r.note, 200) })),
    });
  }
  return {
    since: new Date(since * 1000).toISOString(), first, capped,
    items: SINCE_KEYS.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])),
    hidden: known(o.hidden, SINCE_KEYS),
  };
}

const TIMELINE_HIDDEN = ["interest", "checkins", "due", "class", "certificate", "dog", "placements", "sessions", "removals", "outreach", "emails", "events", "hours", "gifts"];

/** Newest first. A day ("2026-12-21") sorts just after that day's times, as in WCF_AppTools. */
const newestFirst = (a: TimelineEvent, b: TimelineEvent) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);

export function cleanTimeline(x: unknown, id: string): TimelineData {
  const o = obj(x), p = obj(o.person);
  // Salesforce must have answered for the person asked about. It answers with the long id, also when the address held the short one
  // (15 characters) that Salesforce reports print: the same id, or its 15-character form.
  const answered = p.id === id ? id : idOf(p.id);
  if (!answered || answered.slice(0, 15) !== id.slice(0, 15)) throw new SalesforceError("upstream", "timeline for another record");
  return {
    asOf: line(o.asOf, 40), today: ymd(o.today),
    person: { id: answered, name: line(p.name, 160) || "Unknown person" },
    current: list(o.current).flatMap((c) => {
      const label = line(c.label, 40), value = line(c.value, 80);
      return label && value ? [{ label, value }] : [];
    }).slice(0, 6),
    events: list(o.events).flatMap((e): TimelineEvent[] => {
      const at = typeof e.at === "string" && AT.test(e.at) ? e.at : null;
      const kind = TIMELINE_KINDS.find((k) => k === e.kind);
      const title = line(e.title, 200);
      if (!at || !kind || !title) return [];
      const page = TIMELINE_PAGES.find((p) => p === e.page), pageId = idOf(e.pageId);
      return [{ at, kind, title, detail: lineOrNull(e.detail, 500), by: lineOrNull(e.by, 120), upcoming: e.upcoming === true, cohortId: idOf(e.cohortId), opens: page && pageId ? { page, id: pageId } : null }];
    }).slice(0, 300).sort(newestFirst),
    hidden: known(o.hidden, TIMELINE_HIDDEN),
  };
}

/** UTC ISO time as Eastern local "YYYY-MM-DDTHH:MM" (WCF's working day), like the Apex side. */
export function eastern(isoTime: string | null): string | null {
  if (!isoTime) return null;
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The person's app account, from the app's own records (no Salesforce data). */
export function accountEvents(a: AccountStatus): TimelineEvent[] {
  const ev = (at: string | null, title: string): TimelineEvent[] =>
    at ? [{ at, kind: "account", title, detail: null, by: null, upcoming: false, cohortId: null, opens: null }] : [];
  if (a.state === "active") return [...ev(eastern(a.since), "Made an account in the WCF app"), ...ev(eastern(a.lastSignIn), "Last signed in to the WCF app")];
  if (a.state === "invited") return ev(eastern(a.since), "Invited to make an account in the WCF app");
  if (a.state === "review") return ev(eastern(a.since), "App invitation waiting for staff to check");
  return [];
}

export function cleanRules(x: unknown): StageRules {
  const o = obj(x);
  const from = Array.isArray(o.from) ? STAGE_FROM.filter((s) => (o.from as unknown[]).includes(s)) : [];
  const to = Array.isArray(o.to) ? STAGE_TO.filter((s) => (o.to as unknown[]).includes(s)) : [];
  return { canMove: o.canMove === true && from.length > 0 && to.length > 0, from, to };
}

const STATE = /^[A-Z]{2}$/;
/** The binder address Salesforce holds, kept only if complete enough to check. */
function cleanBinderAddress(x: unknown, id: string): PlainAddress | null {
  const o = obj(x);
  if (o.enrollmentId !== id) throw new SalesforceError("upstream", "address for another record");
  const a: PlainAddress = {
    street: line(o.street, 120), street2: line(o.street2, 60), city: line(o.city, 60),
    state: line(o.state, 2).toUpperCase(), postal: line(o.postal, 10),
  };
  if (!a.street || !a.city || !STATE.test(a.state) || !/^\d{5}(-\d{4})?$/.test(a.postal)) return null;
  return a;
}

// ── sample data (localhost only) ─────────────────────────────────────────────

const SAMPLE_COHORTS = [
  { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", status: "Planned", start: null },
  { id: "a0YSAMPLE000003", name: "Cohort 3", status: "Completed", start: null },
];
const SAMPLE_DOGS = [
  { id: "a0XSAMPLE0000102", name: "Sample Rex", handlerId: "003SAMPLE0000002", handlerName: "Dana Whitfield" },
  { id: "a0XSAMPLE0000101", name: "Sample Belle", handlerId: "003SAMPLE0000001", handlerName: "Jordan Reyes" },
  { id: "a0XSAMPLE0009003", name: "Sample Scout", handlerId: null, handlerName: null },
];
const SAMPLE_EVENTS = [{ id: "701SAMPLE000006AAA", name: "Sample Park Cleanup", start: "2026-11-14" }];
function mockFind(q: string): FindData {
  const t = q.toLowerCase();
  const holds = (name: string) => (t.length === 1 ? name.toLowerCase().startsWith(t) : name.toLowerCase().includes(t));
  // Sample people have made-up ids that the check on real ones drops, so they are added after it.
  return { ...cleanFind({
    query: q,
    cohorts: SAMPLE_COHORTS.filter((c) => holds(c.name)), dogs: SAMPLE_DOGS.filter((d) => holds(d.name)), events: SAMPLE_EVENTS.filter((d) => holds(d.name)), hidden: [],
  }, "https://example.invalid"), people: mockSearch(q).people.slice(0, 8) };
}

/** Only the lines that are this track's news. On no track: all of them. */
function forTrack(d: SinceData, track: TrackKey | null): SinceData {
  return { ...d, items: d.items.filter((i) => sinceLine(track, i.key)), hidden: d.hidden.filter((k) => sinceLine(track, k)) };
}

function mockSince(since: number, first: boolean, capped: boolean, track: TrackKey | null): SinceData {
  const opened = [
    { personId: "003SAMPLE0000004", name: "Alicia Moreno", note: "New Interest" },
    { personId: null, name: "A website or partner inquiry", note: "Website Inquiry" },
  ].filter((r) => mayTake(track, r.note));
  const updated = !track || track === "resiliency" ? [{ personId: "003SAMPLE0000002", name: "Dana Whitfield", note: "Contacted by Sample Coordinator" }] : [];
  return cleanSince({
    items: [
      { key: "work", count: opened.length, rows: opened },
      { key: "updated", count: updated.length, rows: updated },
      { key: "interest", count: 1 }, { key: "intake", count: 0 }, { key: "checkins", count: 1 }, { key: "apps", count: 1 },
      { key: "stages", count: 0 }, { key: "certificates", count: 0 }, { key: "binders", count: 1 }, { key: "formErrors", count: 1 },
    ],
    hidden: [],
  }, since, first, capped);
}

const SAMPLE_STAMP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) \| ([^|]+) \| (.+)$/;
function mockTimeline(id: string): TimelineData {
  const p = mockPerson(id);
  const events: Record<string, unknown>[] = [];
  for (const t of p.tracks) {
    for (const s of t.steps) {
      if (!s.date) continue;
      const kind = t.key === "k9" ? "dog" : /check-in/i.test(s.label) ? "checkin" : /cohort|course/i.test(s.label) ? "class" : "form";
      events.push({ at: s.date, kind, title: s.label, detail: s.note || null });
    }
  }
  if (id.endsWith("2")) {
    events.push({ at: new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10), kind: "checkin", title: "3-Month check-in due", detail: "Invited", upcoming: true });
    events.push({ at: new Date(Date.now() - 100 * 86_400_000).toISOString().slice(0, 10), kind: "class", title: "Placed in Cohort 3", detail: "Completed", cohortId: "a0YSAMPLE000003" });
  }
  for (const o of p.outreach) {
    // The log's own opening line is part of the opening, as in WCF_AppTools.
    const first = `Opened: ${o.reason}`;
    const why = o.log.map((l) => SAMPLE_STAMP.exec(l)?.[4] ?? "").find((x) => x.startsWith(first))?.slice(first.length).trim().replace(/^\(|\)$/g, "");
    events.push({ at: eastern(o.openedOn), kind: "outreach", title: `Follow-up opened: ${o.reason}`, detail: why ? `${o.ref}: ${why}` : o.ref });
    for (const l of o.log) {
      const m = SAMPLE_STAMP.exec(l);
      if (m && !m[4].startsWith(first)) events.push({ at: eastern(`${m[1]}T${m[2]}:00Z`), kind: "outreach", title: m[4], detail: o.reason, by: m[3] });
    }
  }
  events.push({ at: eastern(new Date(Date.now() - 3 * 86_400_000).toISOString()), kind: "email", title: "Email sent: Your next step with Warriors Choice" });
  // Community side: events, volunteer hours and gifts for one sample person (the sample staff member holds WCF_Development).
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const gives = id.endsWith("4");
  if (gives) {
    events.push(
      { at: day(-12), kind: "volunteer", title: "Sample Park Cleanup", detail: "Signed up", upcoming: true, page: "event", pageId: "701SAMPLE000006AAA" },
      { at: day(1), kind: "volunteer", title: "Signed up for Sample Park Cleanup", page: "event", pageId: "701SAMPLE000006AAA" },
      { at: day(41), kind: "volunteer", title: "Volunteered 3.5 hours", detail: "Sample Fall Pantry" },
      { at: day(96), kind: "volunteer", title: "Volunteered 2 hours", detail: "Sample Dog Walk" },
      { at: day(25), kind: "gift", title: "Gave $50" },
      { at: day(60), kind: "gift", title: "Gave $100 of a $250 payment", detail: "Sample Golf Day" },
      { at: day(75), kind: "gift", title: "Paid $40, not a gift", detail: "Sample Dinner" },
    );
  }
  const k9 = mockK9().open.find((a) => a.personId === id);
  if (k9) events.push({ at: day(30), kind: "dog", title: "Service dog application started", page: "application", pageId: k9.id });
  const dog = SAMPLE_DOGS.find((d) => d.handlerId === id);
  if (dog) events.push({ at: day(20), kind: "dog", title: `Matched with ${dog.name}`, detail: "Active", page: "dog", pageId: dog.id });
  return cleanTimeline({
    asOf: new Date().toISOString(), today: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }),
    person: { id, name: p.person.name },
    current: [
      ...(k9 ? [{ label: "Service dog", value: k9.stage }] : []),
      ...(p.tracks.find((t) => t.key === "resiliency" && t.current !== "Not started") ? [{ label: "Resiliency", value: p.tracks.find((t) => t.key === "resiliency")!.current }] : []),
      ...(gives ? [{ label: "Volunteered", value: "5.5 hours in all" }, { label: "Given", value: "$150 in 2 gifts" }] : []),
    ],
    events, hidden: [],
  }, id);
}

/** Sample binders ready to mail (worker/postclass.ts), judged by the same rules as a real USPS answer. */
function mockAddressCheck(id: string): AddressCheck | "not_found" | "bad_state" {
  if (id === "a0XSAMPLE0000102") {
    const a: PlainAddress = { street: "100 Sample Ln", street2: "", city: "Jupiter", state: "FL", postal: "33458" };
    return verdictFrom(a, {
      address: { streetAddress: "100 SAMPLE LN", city: "JUPITER", state: "FL", ZIPCode: "33458", ZIPPlus4: "1234" },
      additionalInfo: { DPVConfirmation: "Y", vacant: "N", business: "N", DPVCMRA: "N" },
    });
  }
  if (id === "a0XSAMPLE0000101" || id === "a0XSAMPLE0000103") return "bad_state";
  return "not_found";
}

// ── routes ───────────────────────────────────────────────────────────────────

export const tools = new Hono<{ Bindings: Env; Variables: Vars }>();
tools.use("*", requireSession);

const logAs = (s: StaffSession) => ({ sfUserId: s.sfUserId, actorName: s.displayName });

tools.post("/find", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || typeof b.q !== "string" || Object.keys(b).length !== 1) return c.json({ error: "bad_query" }, 400);
  const q = b.q.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (!SEARCHABLE.test(q) || q.length > 80) return c.json({ error: "bad_query" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(mockFind(q));
  const s = c.get("session");
  try {
    return c.json(cleanFind(await apex<unknown>(c.env, s, "POST", "/tools/find", undefined, { q }), s.instanceUrl));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Where "since" starts for this session: the last visit before this sign-in, or "Mark as seen". */
async function sinceStart(c: C): Promise<{ since: number; first: boolean; capped: boolean }> {
  const t = now();
  const row = await c.env.DB.prepare("SELECT since_at FROM sessions WHERE id_hash = ?").bind(c.get("session").idHash).first<{ since_at: number | null }>();
  const at = row?.since_at ?? null;
  if (at === null) return { since: t - SINCE_FIRST_S, first: true, capped: false };
  if (t - at > SINCE_MAX_S) return { since: t - SINCE_MAX_S, first: false, capped: true };
  // Salesforce's clock may run a little behind this one.
  return { since: Math.min(at, t - 60), first: false, capped: false };
}

tools.get("/since", async (c) => {
  const { since, first, capped } = await sinceStart(c);
  if (useMock(c.env, c.req.url)) {
    const { track } = mockMyTrack(c.env);
    return c.json(forTrack(mockSince(since, first, capped, track), track));
  }
  try {
    const at = new Date(since * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const [answer, mine] = await Promise.all([apex<unknown>(c.env, c.get("session"), "GET", "/tools/since", { at }), myTrack(c)]);
    return c.json(forTrack(cleanSince(answer, since, first, capped), mine.track));
  } catch (e) {
    return handleSfError(c, e);
  }
});

tools.post("/since/seen", requireAppWrite, async (c) => {
  await c.env.DB.prepare("UPDATE sessions SET since_at = ? WHERE id_hash = ?").bind(now(), c.get("session").idHash).run();
  return c.json({ ok: true });
});

tools.get("/timeline/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  try {
    const data = useMock(c.env, c.req.url) ? mockTimeline(id) : cleanTimeline(await apex<unknown>(c.env, s, "GET", "/tools/timeline", { id }), id);
    // Salesforce answered first: the app account is added only for a person this user may see. It is kept under the long id.
    data.events = [...data.events, ...accountEvents(await accountStatus(c.env, data.person.id))].sort(newestFirst).slice(0, 300);
    return c.json(data);
  } catch (e) {
    if (e instanceof SalesforceError && e.message === OWN_RECORD) {
      await audit(c.env, { ...logAs(s), action: "timeline.view", recordId: id, outcome: "denied", detail: OWN_RECORD });
    }
    return handleSfError(c, e);
  }
});

tools.get("/k9-stage", async (c) => {
  if (useMock(c.env, c.req.url)) return c.json(cleanRules({ canMove: true, from: STAGE_FROM, to: STAGE_TO }));
  try {
    return c.json(cleanRules(await apex<unknown>(c.env, c.get("session"), "GET", "/tools/stage")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

export const REASON_MIN = 3;
export const REASON_MAX = 500;

/** Move one applicant. The reason goes to Salesforce (a completed Task on their Contact), never to the activity log. */
tools.post("/k9-stage/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const b = await jsonObject(c);
  const stage = STAGE_TO.find((x) => x === b?.stage);
  const reason = line(b?.reason, 1000);
  const why = CLOSE_WHY.find((x) => x === b?.why);
  // Closing says why, and only closing does.
  if (!b || Object.keys(b).some((k) => k !== "stage" && k !== "reason" && k !== "why") || !stage || (stage === CLOSED ? !why : b.why !== undefined)) return c.json({ error: "bad_request" }, 400);
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) return c.json({ error: "bad_reason" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail: string) => audit(c.env, { ...logAs(s), action: "k9.stage", recordId: id, outcome, detail });
  if (useMock(c.env, c.req.url)) {
    const r = mockMoveStage(id, stage, why ?? null);
    if (r === "not_found") return c.json({ error: "not_found" }, 404);
    if (r === "bad_state") return c.json({ error: "bad_state" }, 409);
    await log("ok", stage);
    return c.json(r);
  }
  try {
    const data = cleanK9(await apex<unknown>(c.env, s, "POST", "/tools/stage", undefined, { id, stage, reason, ...(why ? { why } : {}) }));
    await log("ok", stage);
    return c.json(data);
  } catch (e) {
    const sf = e instanceof SalesforceError;
    await log(sf && e.code === "forbidden" ? "denied" : "error", sf ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error");
    // Salesforce answers 409 when this step doesn't fit where the application is now (someone else moved it), or is refused with its own reason.
    if (sf && e.code === "upstream" && e.message.endsWith("409")) {
      return c.json({ error: e.apexCode === "removed" || e.apexCode === "would_email" ? e.apexCode : "bad_state" }, 409);
    }
    return handleSfError(c, e);
  }
});

/** Check a ready-to-mail binder's address with USPS. Read only: staff fix the Contact in Salesforce if needed. */
tools.post("/address-check/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail: string) => audit(c.env, { ...logAs(s), action: "address.check", recordId: id, outcome, detail });
  if (useMock(c.env, c.req.url)) {
    const r = mockAddressCheck(id);
    if (r === "not_found") return c.json({ error: "not_found" }, 404);
    if (r === "bad_state") return c.json({ error: "bad_state" }, 409);
    await log("ok", r.verdict);
    return c.json(r);
  }
  if (!c.env.USPS_CLIENT_ID || !c.env.USPS_CLIENT_SECRET) return c.json({ error: "usps_not_set_up" }, 503);
  let a: PlainAddress | null;
  try {
    a = cleanBinderAddress(await apex<unknown>(c.env, s, "GET", "/tools/address", { id }), id);
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "upstream" && e.message.endsWith("409")) return c.json({ error: "bad_state" }, 409);
    if (e instanceof SalesforceError && e.message === OWN_RECORD) await log("denied", OWN_RECORD);
    return handleSfError(c, e);
  }
  if (!a) return c.json({ error: "address_incomplete" }, 400);
  try {
    const r = await checkAddress(c.env, a);
    await log("ok", r.verdict);
    return c.json(r);
  } catch (e) {
    if (e instanceof UspsError) {
      await log("error", `usps ${e.code}`);
      if (e.code === "not_set_up") return c.json({ error: "usps_not_set_up" }, 503);
      return c.json({ error: e.code === "busy" ? "usps_busy" : "usps_unavailable" }, e.code === "busy" ? 503 : 502);
    }
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      await log("error", "usps timeout");
      return c.json({ error: "usps_unavailable" }, 504);
    }
    throw e;
  }
});
