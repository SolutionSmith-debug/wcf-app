// The data layer. Salesforce (via the WCF_AppApi Apex REST class) in every real
// environment; built-in sample data only on localhost with DEV_MOCK=1.
//
// Everything coming back from Salesforce is re-shaped field by field into the typed
// contract (types.ts), so an extra or renamed Salesforce field can never leak through
// to the browser by accident.

import { apex } from "./salesforce";
import { mockAssign, mockFollowUp, mockHome, mockIntake, mockK9, mockPerson, mockResiliency, mockSearch, mockStaff, mockSystems, mockUpdateOutreach, mockWork } from "./mock";
import type {
  Block, CheckinRow, Cohort, DogApp, Env, HomeData, IntakeData, K9Data, OutreachEntry, OutreachStatus, PersonData, PersonRow,
  PersonTrack, ResiliencyData, RiskRow, SearchData, StaffData, StaffMember, StaffSession, SystemsData, Tile, Track, TrackStep,
  WorkData, WorkFilter, WorkItem,
} from "./types";

export interface DataSource {
  home(): Promise<HomeData>;
  work(filter: WorkFilter): Promise<WorkData>;
  person(contactId: string): Promise<PersonData>;
  updateOutreach(outreachId: string, status: OutreachStatus, note: string): Promise<WorkItem>;
  staff(): Promise<StaffData>;
  /** userId null = unassign. */
  assign(outreachId: string, userId: string | null): Promise<WorkItem>;
  /** date YYYY-MM-DD, or null to clear. */
  followUp(outreachId: string, date: string | null): Promise<WorkItem>;
  intake(): Promise<IntakeData>;
  search(q: string): Promise<SearchData>;
  resiliency(): Promise<ResiliencyData>;
  k9(): Promise<K9Data>;
  /** Salesforce part of Systems & Governance (appLog is added by the Worker for admins). */
  systems(): Promise<SystemsData>;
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
    async updateOutreach(outreachId, status, note) {
      const r = await apex<unknown>(env, s, "POST", "/outreach", undefined, { id: outreachId, status, note });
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
    async systems() {
      return cleanSystems(await apex<unknown>(env, s, "GET", "/systems"));
    },
  };
}

export function mockSource(): DataSource {
  return {
    home: async () => mockHome(),
    work: async (f) => mockWork(f),
    person: async (id) => mockPerson(id),
    updateOutreach: async (id, st, note) => mockUpdateOutreach(id, st, note),
    staff: async () => mockStaff(),
    assign: async (id, userId) => mockAssign(id, userId),
    followUp: async (id, date) => mockFollowUp(id, date),
    intake: async () => mockIntake(),
    search: async (q) => mockSearch(q),
    resiliency: async () => mockResiliency(),
    k9: async () => mockK9(),
    systems: async () => mockSystems(),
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
  };
}

function cleanMember(x: unknown): StaffMember {
  const o = obj(x);
  return { id: idOrNull(o.id) ?? "", name: str(o.name, 120) || "Unknown", me: o.me === true };
}

export function cleanStaff(x: unknown): StaffData {
  return { staff: arr(obj(x).staff).slice(0, 500).map(cleanMember).filter((m) => m.id !== "") };
}

function cleanTile(x: unknown): Tile {
  const o = obj(x);
  return { key: str(o.key, 40), label: str(o.label, 80), count: Math.max(0, Math.floor(num(o.count))), hint: str(o.hint, 200), filter: str(o.filter, 20) || "all" };
}

export function cleanHome(x: unknown): HomeData {
  const o = obj(x);
  return { asOf: str(o.asOf, 40), tiles: arr(o.tiles).slice(0, 12).map(cleanTile), work: arr(o.work).slice(0, 50).map(cleanItem) };
}

export function cleanWork(x: unknown): WorkData {
  const o = obj(x);
  return { asOf: str(o.asOf, 40), items: arr(o.items).slice(0, 500).map(cleanItem) };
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
    assignedToId: idOrNull(o.assignedToId),
    assignedToName: strOrNull(o.assignedToName, 120),
    followUpOn: ymdOrNull(o.followUpOn),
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
    },
    tracks: arr(o.tracks).slice(0, 4).map(cleanTrack),
    outreach: arr(o.outreach).slice(0, 50).map(cleanOutreach),
    // Built here, not taken from the response, so the link can only point at the user's own org.
    salesforceUrl: `${instanceUrl}/lightning/r/Contact/${encodeURIComponent(id)}/view`,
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
  };
}

export function cleanSearch(x: unknown): SearchData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), query: str(o.query, 80),
    people: arr(o.people).slice(0, 25).map((p) => {
      const r = obj(p);
      return { id: idOrNull(r.id) ?? "", name: str(r.name, 160) || "Unknown person", email: strOrNull(r.email, 200), place: strOrNull(r.place, 120), status: strOrNull(r.status, 60) };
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
      return { personId: idOrNull(r.personId) ?? "", name: str(r.name, 160) || "Unknown person", status: str(r.status, 40) };
    }),
    checkins: arr(o.checkins).slice(0, 500).map(cleanCheckin),
    risk: arr(o.risk).slice(0, 200).map(cleanRisk),
  };
}

export function cleanResiliency(x: unknown): ResiliencyData {
  const o = obj(x);
  return {
    asOf: str(o.asOf, 40), available: o.available === true, rosters: o.rosters === true, checkins: o.checkins === true,
    riskAvailable: o.riskAvailable === true,
    cohorts: arr(o.cohorts).slice(0, 50).map(cleanCohort).filter((c) => c.id !== ""),
    riskNoCohort: arr(o.riskNoCohort).slice(0, 200).map(cleanRisk),
  };
}

function cleanDogApp(x: unknown): DogApp {
  const o = obj(x);
  return {
    id: idOrNull(o.id) ?? "", ref: str(o.ref, 40), personId: idOrNull(o.personId), name: str(o.name, 160) || "Unknown person",
    stage: str(o.stage, 60), submittedOn: ymdOrNull(o.submittedOn), daysWaiting: intOrNull(o.daysWaiting),
    feePaid: o.feePaid === true, feeWaived: o.feeWaived === true, outreachStatus: strOrNull(o.outreachStatus, 40), owner: strOrNull(o.owner, 120),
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
