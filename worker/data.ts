// The data layer. Salesforce (via the WCF_AppApi Apex REST class) in every real
// environment; built-in sample data only on localhost with DEV_MOCK=1.
//
// Everything coming back from Salesforce is re-shaped field by field into the typed
// contract (types.ts), so an extra or renamed Salesforce field can never leak through
// to the browser by accident.

import { pictureFrom } from "./photo-data";
import { APEX_BASE, apex, apexFile, SalesforceError } from "./salesforce";
import { isTrackKey, type TrackKey } from "../src/lib/tracks";
import { TRYING_WHY, type Trying } from "../src/lib/trying";
import { mockAssign, mockFollowUp, mockHome, mockIntake, mockK9, mockPerson, mockPersonPhoto, mockResiliency, mockScores, mockSearch, mockStaff, mockSummary, mockSystems, mockUpdateOutreach, mockWork } from "./mock";
import { sampleOnce } from "./save-key";
import type {
  Block, CheckinRow, Cohort, DogApp, Env, HomeData, IntakeData, K9Data, OutreachEntry, OutreachStatus, PersonData, PersonRow,
  PersonTrack, ResiliencyData, RiskRow, SafetyInfo, ScoreRow, ScoresData, ScoreValue, SearchData, SearchRow, StaffData, StaffMember, StaffSession, SumCheckin, SumChange, SumCohort,
  SumDogApp, SumDogCheckin, SumEvent, SummaryData, SummaryDays, SummaryProgram, SumOutreach, SumPerson, SumSignup, SumSkills,
  SystemsData, Tile, Track, TrackStep,
  WorkData, WorkFilter, WorkItem,
} from "./types";
import { SCORE_MEASURES } from "./types";

export interface DataSource {
  home(): Promise<HomeData>;
  work(filter: WorkFilter): Promise<WorkData>;
  person(contactId: string): Promise<PersonData>;
  /** Their profile photo, for whoever may open their page. Null when there is none. */
  personPhoto(contactId: string): Promise<Uint8Array | null>;
  updateOutreach(outreachId: string, status: OutreachStatus, note: string, key?: string | null): Promise<WorkItem>;
  staff(): Promise<StaffData>;
  /** userId null = unassign. */
  assign(outreachId: string, userId: string | null): Promise<WorkItem>;
  /** date YYYY-MM-DD, or null to clear. */
  followUp(outreachId: string, date: string | null): Promise<WorkItem>;
  intake(): Promise<IntakeData>;
  search(q: string): Promise<SearchData>;
  resiliency(): Promise<ResiliencyData>;
  k9(): Promise<K9Data>;
  /** Daily (1) or weekly (7) summary: the staff report emails as a page. */
  summary(program: SummaryProgram, days: SummaryDays): Promise<SummaryData>;
  /** Salesforce part of Systems & Governance (appLog is added by the Worker for admins). */
  systems(): Promise<SystemsData>;
  /** One person's assessment scores: the approved score viewer only; Salesforce refuses everyone else. */
  scores(contactId: string): Promise<ScoresData>;
}

export function isLocalhost(url: string): boolean {
  const h = new URL(url).hostname;
  return h === "localhost" || h === "127.0.0.1";
}

export function useMock(env: Env, reqUrl: string): boolean {
  return env.DEV_MOCK === "1" && isLocalhost(reqUrl);
}

export function salesforceSource(env: Env, s: StaffSession): DataSource {
  return {
    async home() {
      return cleanHome(await apex<unknown>(env, s, "GET", "/home"));
    },
    async work(filter) {
      return cleanWork(await apex<unknown>(env, s, "GET", "/work", { filter }));
    },
    async person(contactId) {
      return cleanPerson(await apex<unknown>(env, s, "GET", "/person", { id: contactId }), s.instanceUrl);
    },
    async personPhoto(contactId) {
      try {
        return await pictureFrom(await apexFile(env, s, "GET", "/photo", { id: contactId }, APEX_BASE), contactId);
      } catch (e) {
        if (e instanceof SalesforceError && e.code === "not_found") return null;
        throw e;
      }
    },
    async updateOutreach(outreachId, status, note, key = null) {
      const r = await apex<unknown>(env, s, "POST", "/outreach", undefined, { id: outreachId, status, note, key });
      return cleanItem(obj(r).item);
    },
    async staff() {
      return cleanStaff(await apex<unknown>(env, s, "GET", "/staff"));
    },
    async assign(outreachId, userId) {
      const r = await apex<unknown>(env, s, "POST", "/assign", undefined, { id: outreachId, userId });
      return cleanItem(obj(r).item);
    },
    async followUp(outreachId, date) {
      const r = await apex<unknown>(env, s, "POST", "/followup", undefined, { id: outreachId, date });
      return cleanItem(obj(r).item);
    },
    async intake() {
      return cleanIntake(await apex<unknown>(env, s, "GET", "/intake"));
    },
    async search(q) {
      return cleanSearch(await apex<unknown>(env, s, "POST", "/people", undefined, { q }));
    },
    async resiliency() {
      return cleanResiliency(await apex<unknown>(env, s, "GET", "/resiliency"));
    },
    async k9() {
      return cleanK9(await apex<unknown>(env, s, "GET", "/k9"));
    },
    async summary(program, days) {
      return cleanSummary(await apex<unknown>(env, s, "GET", "/summary", { program, days: String(days) }), program, days, s.instanceUrl);
    },
    async systems() {
      return cleanSystems(await apex<unknown>(env, s, "GET", "/systems"));
    },
    async scores(contactId) {
      return cleanScores(await apex<unknown>(env, s, "GET", "/scores", { id: contactId }), contactId);
    },
  };
}

export function mockSource(track: TrackKey | null = null): DataSource {
  return {
    home: async () => mockHome(track),
    work: async (f) => mockWork(f, track),
    person: async (id) => mockPerson(id, track),
    personPhoto: async (id) => mockPersonPhoto(id),
    updateOutreach: async (id, st, note, key = null) => sampleOnce(`outreach:${id}`, key, () => mockUpdateOutreach(id, st, note)),
    staff: async () => mockStaff(),
    assign: async (id, userId) => mockAssign(id, userId),
    followUp: async (id, date) => mockFollowUp(id, date),
    intake: async () => mockIntake(),
    search: async (q) => mockSearch(q),
    resiliency: async () => mockResiliency(track),
    k9: async () => mockK9(),
    summary: async (program, days) => mockSummary(program, days),
    systems: async () => mockSystems(),
    scores: async (id) => cleanScores(mockScores(id), id),
  };
}

// ── shape guards ─────────────────────────────────────────────────────────────

function obj(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
}
function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : [];
}
function str(x: unknown, max = 500): string {
  return typeof x === "string" ? x.slice(0, max) : "";
}
function strOrNull(x: unknown, max = 500): string | null {
  return typeof x === "string" && x !== "" ? x.slice(0, max) : null;
}
function num(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) ? x : 0;
}
const YMD = /^\d{4}-\d{2}-\d{2}$/;
function ymdOrNull(x: unknown): string | null {
  return typeof x === "string" && YMD.test(x) ? x : null;
}
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
function idOrNull(x: unknown): string | null {
  return typeof x === "string" && ID.test(x) ? x : null;
}
const TRACKS: Track[] = ["resiliency", "k9", "community"];
function track(x: unknown): Track {
  return TRACKS.includes(x as Track) ? (x as Track) : "community";
}

export function cleanItem(x: unknown): WorkItem {
  const o = obj(x);
  const p = num(o.priority);
  return {
    id: str(o.id, 18),
    ref: str(o.ref, 40),
    reason: str(o.reason, 80),
    track: track(o.track),
    status: str(o.status, 40),
    priority: p === 1 || p === 2 ? p : 3,
    personId: strOrNull(o.personId, 18),
    personName: str(o.personName, 160) || "Unknown person",
    openedOn: strOrNull(o.openedOn, 40),
    lastUpdateOn: strOrNull(o.lastUpdateOn, 40),
    lastUpdateBy: strOrNull(o.lastUpdateBy, 80),
    ageDays: Math.max(0, Math.floor(num(o.ageDays))),
    overdue: o.overdue === true,
    nextAction: str(o.nextAction, 200),
    assignedToId: idOrNull(o.assignedToId),
    assignedToName: strOrNull(o.assignedToName, 120),
    mine: o.mine === true,
    followUpOn: ymdOrNull(o.followUpOn),
    phone: strOrNull(o.phone, 40),
    email: strOrNull(o.email, 254),
    trying: cleanTrying(o.trying),
    withVolunteer: strOrNull(o.withVolunteer, 160),
  };
}

/** Where someone staff couldn't reach stands (WCF_OutreachRetry.trying). Anything else reads as "not in that group". */
export function cleanTrying(x: unknown): Trying | null {
  const o = obj(x), state = o.state;
  if (state !== "emailing" && state !== "stopped" && state !== "decide") return null;
  const few = (v: unknown, least: number) => Math.min(99, Math.max(least, Math.floor(num(v))));
  return {
    state, why: TRYING_WHY.find((w) => w === o.why) ?? null, since: strOrNull(o.since, 40), sent: few(o.sent, 0), most: few(o.most, 1), days: few(o.days, 1),
    on: o.on === true, lastOn: ymdOrNull(o.lastOn), nextOn: ymdOrNull(o.nextOn),
  };
}

function cleanMember(x: unknown): StaffMember {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", name: str(o.name, 120) || "Unknown", me: o.me === true,
    responder: o.responder === true, role: o.role === "lead" || o.role === "deputy" ? o.role : null, track: isTrackKey(o.track) ? o.track : null,
  };
}

export function cleanStaff(x: unknown): StaffData {
  return { staff: arr(obj(x).staff).slice(0, 500).map(cleanMember).filter((m) => m.id !== "") };
}

function cleanTile(x: unknown): Tile {
  const o = obj(x);
  return { key: str(o.key, 40), label: str(o.label, 80), count: Math.max(0, Math.floor(num(o.count))), hint: str(o.hint, 200), filter: str(o.filter, 20) || "all" };
}

/** Anything missing reads as "no": no flags, no scores. */
export function cleanSafety(x: unknown): SafetyInfo {
  const o = obj(x);
  return { lead: strOrNull(o.lead, 120), deputy: strOrNull(o.deputy, 120), flags: o.flags === true, scores: o.scores === true };
}

export function cleanHome(x: unknown): HomeData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), tiles: arr(o.tiles).slice(0, 12).map(cleanTile), work: arr(o.work).slice(0, 50).map(cleanItem),
    safety: cleanSafety(o.safety),
  };
}

// ── scores (the approved score viewer only) ─────────────────────────────────

function cleanScoreValue(x: unknown): ScoreValue | null {
  const o = obj(x);
  const value = typeof o.value === "number" && Number.isFinite(o.value) ? Math.round(o.value * 1000) / 1000 : null;
  const category = strOrNull(o.category, 60);
  return value === null && category === null ? null : { value, category };
}

/**
 * Field by field: the measures this app knows, a number and Salesforce's category each, and nothing else.
 * An answer from Salesforce about anyone other than the person asked for is refused.
 */
export function cleanScores(x: unknown, askedFor: string): ScoresData {
  const o = obj(x);
  const p = obj(o.person);
  // Only ever the person asked for (already checked by the route): the same id, or its 15-character form.
  const id = p.id === askedFor ? askedFor : idOrNull(p.id) ?? "";
  if (!id || (id !== askedFor && id.slice(0, 15) !== askedFor.slice(0, 15))) throw new SalesforceError("upstream", "scores for another record");
  const rows: ScoreRow[] = arr(o.rows).slice(0, 24).map((r) => {
    const m = obj(obj(r).measures);
    const measures: ScoreRow["measures"] = {};
    for (const [key] of SCORE_MEASURES) {
      const v = cleanScoreValue(m[key]);
      if (v) measures[key] = v;
    }
    return { ref: str(obj(r).ref, 20), wave: str(obj(r).wave, 40), on: ymdOrNull(obj(r).on), measures };
  });
  return { asOf: str(o.asOf, 40), person: { id, name: str(p.name, 160) || "Unknown person" }, rows };
}

export function cleanWork(x: unknown): WorkData {
  const o = obj(x);
  const rows = arr(o.items), items = rows.slice(0, 500).map(cleanItem);
  return { asOf: str(o.asOf, 40), items, more: count(o.more) + rows.length - items.length };
}

function cleanStep(x: unknown): TrackStep {
  const o = obj(x);
  return { label: str(o.label, 120), done: o.done === true, date: strOrNull(o.date, 10), note: str(o.note, 120) };
}

function cleanTrack(x: unknown): PersonTrack {
  const o = obj(x);
  return { key: track(o.key), label: str(o.label, 80), current: str(o.current, 120), steps: arr(o.steps).slice(0, 20).map(cleanStep) };
}

function cleanOutreach(x: unknown): OutreachEntry {
  const o = obj(x);
  return {
    id: str(o.id, 18),
    ref: str(o.ref, 40),
    reason: str(o.reason, 80),
    status: str(o.status, 40),
    openedOn: strOrNull(o.openedOn, 40),
    lastUpdateOn: strOrNull(o.lastUpdateOn, 40),
    lastUpdateBy: strOrNull(o.lastUpdateBy, 80),
    log: arr(o.log).slice(0, 200).map((l) => str(l, 1200)),
    open: o.open === true,
    trying: cleanTrying(o.trying),
    withVolunteer: strOrNull(o.withVolunteer, 160),
    assignedToId: idOrNull(o.assignedToId),
    assignedToName: strOrNull(o.assignedToName, 120),
    followUpOn: ymdOrNull(o.followUpOn),
    memberNote: strOrNull(o.memberNote, 4000),
  };
}

export function cleanPerson(x: unknown, instanceUrl: string): PersonData {
  const o = obj(x);
  const p = obj(o.person);
  const id = str(p.id, 18);
  return {
    asOf: str(o.asOf, 40),
    person: {
      id,
      name: str(p.name, 160) || "Unknown person",
      email: strOrNull(p.email, 200),
      phone: strOrNull(p.phone, 40),
      city: strOrNull(p.city, 80),
      state: strOrNull(p.state, 40),
      photo: p.photo === true,
    },
    tracks: arr(o.tracks).slice(0, 4).map(cleanTrack),
    outreach: arr(o.outreach).slice(0, 50).map(cleanOutreach),
    // Built here, not taken from the response, so the link can only point at the user's own org.
    salesforceUrl: `${instanceUrl}/lightning/r/Contact/${encodeURIComponent(id)}/view`,
    canViewScores: o.canViewScores === true,
  };
}

// ── section pages ────────────────────────────────────────────────────────────

function intOrNull(x: unknown): number | null {
  return typeof x === "number" && Number.isFinite(x) ? Math.trunc(x) : null;
}
function cleanBlock<T>(x: unknown, row: (r: unknown) => T, max = 300): Block<T> {
  const o = obj(x);
  const rows = o.available === true ? arr(o.rows).slice(0, max).map(row) : [];
  return { available: o.available === true, count: rows.length, rows };
}
function cleanPersonRow(x: unknown): PersonRow {
  const o = obj(x);
  const r: PersonRow = {
    personId: idOrNull(o.personId) ?? "", name: str(o.name, 160) || "Unknown person", status: str(o.status, 60),
    date: ymdOrNull(o.date), days: intOrNull(o.days),
  };
  if (typeof o.possibleDuplicate === "boolean") r.possibleDuplicate = o.possibleDuplicate;
  return r;
}

export function cleanIntake(x: unknown): IntakeData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), recentDays: intOrNull(o.recentDays) ?? 14,
    newInterest: cleanBlock(o.newInterest, cleanPersonRow), invited: cleanBlock(o.invited, cleanPersonRow),
    awaitingCohort: cleanBlock(o.awaitingCohort, cleanPersonRow), newIntake: cleanBlock(o.newIntake, cleanPersonRow),
    ...(o.interested === undefined ? {} : { interested: cleanBlock(o.interested, cleanPersonRow) }),
    ...(o.assessed === undefined ? {} : { assessed: cleanBlock(o.assessed, cleanPersonRow) }),
  };
}

/** Search text needs one letter or number to look for. */
export const SEARCHABLE = /[\p{L}\p{N}]/u;

export function cleanSearch(x: unknown): SearchData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), query: str(o.query, 80),
    people: arr(o.people).slice(0, 25).map((p) => {
      const r = obj(p);
      const by: SearchRow["by"] = r.by === "email" || r.by === "phone" ? r.by : "name";
      return { id: idOrNull(r.id) ?? "", name: str(r.name, 160) || "Unknown person", email: strOrNull(r.email, 200), place: strOrNull(r.place, 120), status: strOrNull(r.status, 60), by, phone: by === "phone" ? strOrNull(r.phone, 40) : null };
    }).filter((p) => p.id !== ""),
  };
}

function cleanRisk(x: unknown): RiskRow {
  const o = obj(x);
  return {
    outreachId: idOrNull(o.outreachId) ?? "", ref: str(o.ref, 40), personId: idOrNull(o.personId), name: str(o.name, 160) || "Unknown person",
    status: str(o.status, 40), openedOn: strOrNull(o.openedOn, 40), owner: strOrNull(o.owner, 120),
  };
}
function cleanCheckin(x: unknown): CheckinRow {
  const o = obj(x);
  return { personId: idOrNull(o.personId) ?? "", name: str(o.name, 160) || "Unknown person", wave: str(o.wave, 40), status: str(o.status, 40), due: ymdOrNull(o.due), overdue: o.overdue === true };
}
function cleanCohort(x: unknown): Cohort {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", name: str(o.name, 120), status: str(o.status, 40), type: strOrNull(o.type, 40),
    start: ymdOrNull(o.start), end: ymdOrNull(o.end), capacity: intOrNull(o.capacity), finished: o.finished === true,
    enrolled: Math.max(0, intOrNull(o.enrolled) ?? 0), lapsed: Math.max(0, intOrNull(o.lapsed) ?? 0), closedRisk: Math.max(0, intOrNull(o.closedRisk) ?? 0),
    people: arr(o.people).slice(0, 200).map((p) => {
      const r = obj(p);
      return { personId: idOrNull(r.personId) ?? "", name: str(r.name, 160) || "Unknown person", status: str(r.status, 40), zoomTestedOn: ymdOrNull(r.zoomTestedOn) };
    }),
    checkins: arr(o.checkins).slice(0, 500).map(cleanCheckin),
    risk: arr(o.risk).slice(0, 200).map(cleanRisk),
    ratings: cleanRatings(o.ratings),
  };
}

/** Per week: the average one-tap rating (1 to 5, one decimal) and how many. Never who. */
function cleanRatings(x: unknown): Cohort["ratings"] {
  const seen = new Set<number>();
  return arr(x).slice(0, 12).flatMap((r) => {
    const o = obj(r);
    const week = intOrNull(o.week), count = intOrNull(o.count);
    const avg = typeof o.average === "number" && Number.isFinite(o.average) ? Math.round(o.average * 10) / 10 : null;
    if (week === null || week < 1 || week > 12 || seen.has(week) || count === null || count < 1 || avg === null || avg < 1 || avg > 5) return [];
    seen.add(week);
    return [{ week, average: avg, count }];
  }).sort((a, b) => a.week - b.week);
}

export function cleanResiliency(x: unknown): ResiliencyData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), available: o.available === true, rosters: o.rosters === true, zoomTests: o.zoomTests === true, checkins: o.checkins === true,
    riskAvailable: o.riskAvailable === true, ratingsAvailable: o.ratingsAvailable === true,
    cohorts: arr(o.cohorts).slice(0, 50).map(cleanCohort).filter((c) => c.id !== ""),
    riskNoCohort: arr(o.riskNoCohort).slice(0, 200).map(cleanRisk),
  };
}

function cleanDogApp(x: unknown): DogApp {
  const o = obj(x), refs = obj(o.references);
  const n = (v: unknown) => Math.max(0, intOrNull(v) ?? 0);
  return {
    id: idOrNull(o.id) ?? "", ref: str(o.ref, 40), personId: idOrNull(o.personId), name: str(o.name, 160) || "Unknown person",
    stage: str(o.stage, 60), submittedOn: ymdOrNull(o.submittedOn), daysWaiting: intOrNull(o.daysWaiting),
    feePaid: o.feePaid === true, feeWaived: o.feeWaived === true, outreachStatus: strOrNull(o.outreachStatus, 40), owner: strOrNull(o.owner, 120),
    references: refs.total === undefined ? null : { total: n(refs.total), tried: n(refs.tried), confirmed: n(refs.confirmed), concern: n(refs.concern) },
  };
}

export function cleanK9(x: unknown): K9Data {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), available: o.available === true, outreachAvailable: o.outreachAvailable === true,
    total: Math.max(0, intOrNull(o.total) ?? 0),
    stages: arr(o.stages).slice(0, 30).map((s) => {
      const r = obj(s);
      return { stage: str(r.stage, 60), count: Math.max(0, intOrNull(r.count) ?? 0), closed: r.closed === true };
    }),
    open: arr(o.open).slice(0, 1000).map(cleanDogApp).filter((a) => a.id !== ""),
  };
}

export function cleanSystems(x: unknown): SystemsData {
  const o = obj(x);
  const admin = o.admin === true;
  return {
    asOf: str(o.asOf, 40), admin,
    formErrors: cleanBlock(o.formErrors, (f) => {
      const r = obj(f);
      return { id: idOrNull(r.id) ?? "", ref: str(r.ref, 40), receivedOn: strOrNull(r.receivedOn, 40), form: strOrNull(r.form, 120), responseId: strOrNull(r.responseId, 40), error: strOrNull(r.error, 300) };
    }, 100),
    failedJobs: admin ? cleanBlock(o.failedJobs, (j) => {
      const r = obj(j);
      return { id: idOrNull(r.id) ?? "", type: str(r.type, 40), className: strOrNull(r.className, 120), completedOn: strOrNull(r.completedOn, 40), error: strOrNull(r.error, 200) };
    }, 50) : null,
    scheduledJobs: admin ? cleanBlock(o.scheduledJobs, (j) => {
      const r = obj(j);
      return { name: str(r.name, 120), kind: r.kind === "Flow" ? "Flow" as const : "Apex" as const, state: str(r.state, 40), next: strOrNull(r.next, 40), previous: strOrNull(r.previous, 40) };
    }, 100) : null,
    appLog: null,
  };
}

// ── summaries ────────────────────────────────────────────────────────────────

const count = (x: unknown): number => Math.max(0, intOrNull(x) ?? 0);
const personName = (x: unknown): string => str(x, 160) || "Unknown person";

function cleanLast(o: Record<string, unknown>) {
  return { outreachStatus: strOrNull(o.outreachStatus, 40), outreachBy: strOrNull(o.outreachBy, 80), outreachOn: ymdOrNull(o.outreachOn) };
}
function cleanSumPerson(x: unknown): SumPerson {
  const o = obj(x);
  return {
    personId: idOrNull(o.personId), name: personName(o.name), phone: strOrNull(o.phone, 40), email: strOrNull(o.email, 200),
    label: strOrNull(o.label, 120), on: ymdOrNull(o.on), days: intOrNull(o.days),
    possibleDuplicate: o.possibleDuplicate === true, remindersDone: o.remindersDone === true, ...cleanLast(o),
  };
}
function cleanSumOutreach(x: unknown, instanceUrl: string): SumOutreach {
  const o = obj(x);
  const lead = idOrNull(o.leadId);
  return {
    ...cleanSumPerson(x),
    outreachId: idOrNull(o.outreachId) ?? "", ref: str(o.ref, 40), reason: str(o.reason, 80), owner: strOrNull(o.owner, 120),
    overdue: o.overdue === true, open: o.open === true, details: strOrNull(o.details, 300), trying: cleanTrying(o.trying),
    // Built here from the Id, so the link can only point at the user's own org.
    leadUrl: lead ? `${instanceUrl}/lightning/r/Lead/${encodeURIComponent(lead)}/view` : null,
  };
}
function cleanSumCohort(x: unknown): SumCohort {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", name: str(o.name, 120), status: str(o.status, 40), type: strOrNull(o.type, 40), start: ymdOrNull(o.start),
    end: ymdOrNull(o.end), capacity: intOrNull(o.capacity), finished: o.finished === true, enrolled: count(o.enrolled), lapsed: count(o.lapsed),
    closedRisk: count(o.closedRisk), openRisk: count(o.openRisk), checkins: count(o.checkins),
  };
}
function cleanSumCheckin(x: unknown): SumCheckin {
  const o = obj(x);
  return { personId: idOrNull(o.personId), name: personName(o.name), cohort: str(o.cohort, 120), wave: str(o.wave, 40), status: str(o.status, 40), due: ymdOrNull(o.due), overdue: o.overdue === true };
}
function cleanSumChange(x: unknown): SumChange {
  const o = obj(x);
  return { id: idOrNull(o.id) ?? "", personId: idOrNull(o.personId), name: personName(o.name), change: str(o.change, 80), on: ymdOrNull(o.on), by: strOrNull(o.by, 120) };
}
function cleanSumDogApp(x: unknown): SumDogApp {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", ref: str(o.ref, 40), personId: idOrNull(o.personId), name: personName(o.name), stage: str(o.stage, 60),
    submittedOn: ymdOrNull(o.submittedOn), days: intOrNull(o.days), fee: str(o.fee, 20), flags: o.flags === null ? null : count(o.flags),
    resiliency: strOrNull(o.resiliency, 80), resiliencyDone: typeof o.resiliencyDone === "boolean" ? o.resiliencyDone : null,
    cohort: strOrNull(o.cohort, 120), ...cleanLast(o),
  };
}
function cleanSumDogCheckin(x: unknown): SumDogCheckin {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", dog: str(o.dog, 120) || "Unnamed dog", personId: idOrNull(o.personId), name: personName(o.name), phone: strOrNull(o.phone, 40),
    email: strOrNull(o.email, 200), checkIn: str(o.checkIn, 40), on: ymdOrNull(o.on), reminders: count(o.reminders), flagged: o.flagged === true,
  };
}
function cleanSumSignup(x: unknown): SumSignup {
  const o = obj(x);
  return { id: idOrNull(o.id) ?? "", event: str(o.event, 120), personId: idOrNull(o.personId), name: personName(o.name), phone: strOrNull(o.phone, 40), email: strOrNull(o.email, 200), status: str(o.status, 40), on: ymdOrNull(o.on) };
}
function cleanSumEvent(x: unknown): SumEvent {
  const o = obj(x);
  return { id: idOrNull(o.id) ?? "", name: str(o.name, 120), start: ymdOrNull(o.start), end: ymdOrNull(o.end), past: o.past === true, confirmed: count(o.confirmed), total: count(o.total) };
}
function cleanSkills(x: unknown): SumSkills | null {
  if (x === null || x === undefined) return null;
  const o = obj(x);
  return {
    available: o.available === true, total: count(o.total),
    groups: arr(o.groups).slice(0, 20).map((g) => {
      const r = obj(g);
      return {
        name: str(r.name, 80), people: count(r.people),
        skills: arr(r.skills).slice(0, 100).map((k) => ({ skill: str(obj(k).skill, 120), count: count(obj(k).count) })),
      };
    }),
  };
}

export function cleanSummary(x: unknown, program: SummaryProgram, days: SummaryDays, instanceUrl: string): SummaryData {
  const o = obj(x);
  const out = (k: string) => cleanBlock(o[k], (r) => cleanSumOutreach(r, instanceUrl));
  const base = {
    asOf: str(o.asOf, 40), days, since: ymdOrNull(o.since), updated: out("updated"), earlier: out("earlier"), unreached: out("unreached"),
    formErrors: cleanBlock(o.formErrors, (f) => {
      const r = obj(f);
      return { id: idOrNull(r.id) ?? "", ref: str(r.ref, 40), receivedOn: strOrNull(r.receivedOn, 40), form: strOrNull(r.form, 120), status: strOrNull(r.status, 40) };
    }, 25),
    orphanFiles: o.orphanFiles === null ? null : count(o.orphanFiles),
  };
  if (program === "resiliency") {
    return {
      ...base, program, risk: out("risk"), notContacted: out("notContacted"),
      newInterest: cleanBlock(o.newInterest, cleanSumPerson), newIntake: cleanBlock(o.newIntake, cleanSumPerson),
      invited: cleanBlock(o.invited, cleanSumPerson), awaiting: cleanBlock(o.awaiting, cleanSumPerson),
      current: cleanBlock(o.current, cleanSumCohort, 50), past: cleanBlock(o.past, cleanSumCohort, 50),
      checkins: cleanBlock(o.checkins, cleanSumCheckin, 500), changes: cleanBlock(o.changes, cleanSumChange, 100),
      newlyLapsed: o.newlyLapsed === null ? null : count(o.newlyLapsed),
    };
  }
  if (program === "service-dog") {
    return {
      ...base, program, newApps: cleanBlock(o.newApps, cleanSumDogApp, 1000), waiting: out("waiting"), open: cleanBlock(o.open, cleanSumDogApp, 1000),
      stages: arr(o.stages).slice(0, 30).map((s) => {
        const r = obj(s);
        return { stage: str(r.stage, 60), count: count(r.count), closed: r.closed === true };
      }),
      dogDone: cleanBlock(o.dogDone, cleanSumDogCheckin), dogWaiting: cleanBlock(o.dogWaiting, cleanSumDogCheckin),
      dogOverdue: cleanBlock(o.dogOverdue, cleanSumDogCheckin), dogNotSent: cleanBlock(o.dogNotSent, cleanSumDogCheckin),
      dogUpcoming: cleanBlock(o.dogUpcoming, cleanSumDogCheckin), dogReminderMax: count(o.dogReminderMax),
    };
  }
  return {
    ...base, program, received: out("received"), waiting: out("waiting"), signups: cleanBlock(o.signups, cleanSumSignup),
    events: cleanBlock(o.events, cleanSumEvent, 50), skills: cleanSkills(o.skills),
  };
}
