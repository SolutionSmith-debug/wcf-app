// The data layer. Salesforce (via the WCF_AppApi Apex REST class) in every real
// environment; built-in sample data only on localhost with DEV_MOCK=1.
//
// Everything coming back from Salesforce is re-shaped field by field into the typed
// contract (types.ts), so an extra or renamed Salesforce field can never leak through
// to the browser by accident.

import { apex } from "./salesforce";
import { mockAssign, mockFollowUp, mockHome, mockPerson, mockStaff, mockUpdateOutreach, mockWork } from "./mock";
import type {
  Env, HomeData, OutreachEntry, OutreachStatus, PersonData, PersonTrack, StaffData, StaffMember, StaffSession,
  Tile, Track, TrackStep, WorkData, WorkFilter, WorkItem,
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
