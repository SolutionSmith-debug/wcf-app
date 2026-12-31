// Board review, committee review, the roster and the governance register: /api/board/*.
//
// Runs as the signed-in user through the Apex class WCF_AppBoard ("with sharing", USER_MODE). Salesforce decides who
// holds a board role (the WCF_Board_Secretary, _Chair and _Responder permission sets, or a director whose seat has
// verified board-only access) and enforces every rule in WCF_Board. There is no approve, vote or sign route here:
// review is not authorization, and the board votes in a meeting or by written consent (board-meetings.ts, member-board.ts). When the Secretary issues a packet, this Worker builds the attendee PDF from exactly
// the current revisions, fingerprints it (SHA-256) and Salesforce stores both; the PDF is never changed after.
// The activity log keeps which step happened and on what record, never the words of a note, answer or resolution.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import { packetPdf } from "./board-pdf";
import { STANDARD_REGISTER } from "./board-register";
import { mockBoardGet, mockBoardPost, mockPacket, mockStorePacket } from "./board-mock";
import {
  ACTION_PATHS, APPLIES_TO, AUTHORITIES, CHECKS, CYCLE_KINDS, CYCLE_STATUSES, DISCLOSURE_DISPOSITIONS, DISPOSITIONS, DOC_KINDS, DOC_STATUSES, LANES,
  NOTE_STATUSES, NOTE_TYPES, OFFICES, SEAT_TYPES, SECTIONS, SIGNATURES,
  type AccessCheck, type BoardCycle, type BoardItem, type BoardOverview, type BoardRoles, type CycleHead, type Register, type Roster, type Seat,
} from "./board-types";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfboard/v1";

export const board = new Hono<{ Bindings: Env; Variables: Vars }>();

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{4})$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^a0XSAMPLE[0-9]{7}$/;
const HEX64 = /^[0-9a-f]{64}$/;

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const num = (x: unknown, min: number, max: number): number | null => (typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : null);
const id = (x: unknown): string | null => (typeof x === "string" && (SF_ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const iso = (x: unknown): string | null => {
  if (typeof x !== "string" || !ISO.test(x)) return null;
  const d = new Date(x.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const pick = <T extends string>(x: unknown, from: readonly T[]): T | null => from.find((v) => v === x) ?? null;
/** Links shown to the board open only on https. */
const url = (x: unknown): string | null => {
  const s = str(x, 255);
  if (!s) return null;
  try {
    return new URL(s).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
};

export function shapeRoles(raw: unknown, directorsOpen: boolean): BoardRoles {
  const o = obj(raw) ?? {};
  const director = directorsOpen && o.director === true;
  return {
    secretary: o.secretary === true, chair: o.chair === true, responder: o.responder === true, director,
    seatId: director || o.chair === true ? id(o.seatId) : null, seatName: director || o.chair === true ? str(o.seatName, 80) : null, directorsOpen,
  };
}

function shapeHead(c: Record<string, unknown>): CycleHead | null {
  const cid = id(c.id), packetId = str(c.packetId, 80), kind = pick(c.kind, CYCLE_KINDS), status = pick(c.status, CYCLE_STATUSES);
  if (!cid || !packetId || !kind || !status) return null;
  return {
    id: cid, packetId, kind, committee: str(c.committee, 80), authorityBasis: str(c.authorityBasis, 255), status,
    version: num(c.version, 1, 999) ?? 1, opensAt: iso(c.opensAt), questionsDue: iso(c.questionsDue), answersDue: iso(c.answersDue),
    closesAt: iso(c.closesAt), issuedAt: iso(c.issuedAt), closedAt: iso(c.closedAt),
  };
}

function shapeItem(i: Record<string, unknown>, privy: boolean): BoardItem | null {
  const iid = id(i.id), topic = str(i.topic, 255), lane = pick(i.lane, LANES);
  if (!iid || !topic || !lane) return null;
  return {
    id: iid, code: str(i.code, 10), order: num(i.order, 0, 999), section: pick(i.section, SECTIONS), lane, topic, sponsor: str(i.sponsor, 120),
    neededBy: ymd(i.neededBy), requestedOutcome: str(i.requestedOutcome, 2000), authority: pick(i.authority, AUTHORITIES),
    committeeName: str(i.committeeName, 80), recommendation: str(i.recommendation, 4000), alternatives: str(i.alternatives, 4000),
    impact: str(i.impact, 4000), evidenceUrl: url(i.evidenceUrl), revision: num(i.revision, 0, 999) ?? 0, reopenedUntil: iso(i.reopenedUntil),
    closesAt: iso(i.closesAt), pulled: i.pulled === true, answer: str(i.answer, 8000), answeredOn: iso(i.answeredOn),
    continuesId: id(i.continuesId), continues: str(i.continues, 100), fromRequest: i.fromRequest === true, fromCommittee: i.fromCommittee === true,
    actionPath: pick(i.actionPath, ACTION_PATHS), verifiedBy: str(i.verifiedBy, 120), verifiedOn: ymd(i.verifiedOn), basis: str(i.basis, 255),
    recordUrl: url(i.recordUrl), meetingSummary: str(i.meetingSummary, 255), effectiveAt: iso(i.effectiveAt), disposition: pick(i.disposition, DISPOSITIONS),
    dispositionRevision: num(i.dispositionRevision, 0, 999), dispositionBy: str(i.dispositionBy, 121), dispositionOn: iso(i.dispositionOn),
    recusals: str(i.recusals, 255), owner: str(i.owner, 121), ownerId: id(i.ownerId), dueOn: ymd(i.dueOn),
    completionEvidence: str(i.completionEvidence, 255), completedOn: ymd(i.completedOn), carryForwardOn: ymd(i.carryForwardOn),
    revisions: list(i.revisions, 200).flatMap((v) => {
      const version = num(v.version, 1, 999), text = str(v.text, 32000);
      return version === null || !text ? [] : [{
        version, text, whatChanged: str(v.whatChanged, 255), material: v.material === true, notified: str(v.notified, 255), by: str(v.by, 121), at: iso(v.at),
      }];
    }),
    notes: list(i.notes, 500).flatMap((n) => {
      const nid = id(n.id), type = pick(n.type, NOTE_TYPES), body = str(n.body, 4000), status = pick(n.status, NOTE_STATUSES);
      return !nid || !type || !body || !status ? [] : [{
        id: nid, from: str(n.from, 80), type, body, revision: num(n.revision, 0, 999), enteredBySecretary: n.enteredBySecretary === true, status, at: iso(n.at),
      }];
    }),
    // Conflict disclosures: only ever to the Secretary and Chair, and never details.
    disclosures: privy && Array.isArray(i.disclosures) ? list(i.disclosures, 100).flatMap((d) => {
      const did = id(d.id), disposition = pick(d.disposition, DISCLOSURE_DISPOSITIONS);
      return !did || !disposition ? [] : [{ id: did, from: str(d.from, 80), on: iso(d.on), disposition, enteredBySecretary: d.enteredBySecretary === true }];
    }) : null,
  };
}

export function shapeCycle(raw: unknown, directorsOpen: boolean): BoardCycle {
  const o = obj(raw) ?? {};
  const head = shapeHead(o);
  if (!head) throw new SalesforceError("upstream", "cycle answer without a cycle");
  const roles = shapeRoles(o.roles, directorsOpen);
  const privy = roles.secretary || roles.chair;
  const checks = obj(o.checks) ?? {};
  return {
    ...head,
    chairSummary: str(o.chairSummary, 8000), responder: str(o.responder, 121), responderId: id(o.responderId),
    datesConfirmedBy: str(o.datesConfirmedBy, 121), datesConfirmedOn: iso(o.datesConfirmedOn),
    checks: Object.fromEntries(CHECKS.map((k) => [k, checks[k] === true])) as BoardCycle["checks"],
    chairOk: o.chairOk === true, noticeChannel: str(o.noticeChannel, 120),
    fingerprint: typeof o.fingerprint === "string" && HEX64.test(o.fingerprint) ? o.fingerprint : null,
    hasPacket: o.hasPacket === true, issuedBy: str(o.issuedBy, 121), roles,
    recipients: list(o.recipients, 60).flatMap((r) => {
      const rid = id(r.id), seatId = id(r.seatId), name = str(r.name, 80);
      return !rid || !seatId || !name ? [] : [{
        id: rid, seatId, name, office: pick(r.office, OFFICES), seatType: pick(r.seatType, SEAT_TYPES), voting: r.voting === true,
        noticeSentAt: iso(r.noticeSentAt), openedAt: iso(r.openedAt), accessIssue: privy ? str(r.accessIssue, 255) : null, mine: r.mine === true,
      }];
    }),
    items: list(o.items, 100).flatMap((i) => (shapeItem(i, privy) ? [shapeItem(i, privy)!] : [])),
  };
}

export function shapeOverview(raw: unknown, directorsOpen: boolean): BoardOverview {
  const o = obj(raw) ?? {};
  const roles = shapeRoles(o.roles, directorsOpen);
  return {
    asOf: iso(o.asOf), roles,
    cycles: list(o.cycles, 100).flatMap((c) => (shapeHead(c) ? [shapeHead(c)!] : [])),
    waiting: roles.secretary || roles.chair ? list(o.waiting, 200).flatMap((w) => {
      const wid = id(w.id), topic = str(w.topic, 255);
      return !wid || !topic ? [] : [{
        id: wid, topic, lane: pick(w.lane, LANES), authority: pick(w.authority, AUTHORITIES), fromRequest: w.fromRequest === true,
        fromCommittee: w.fromCommittee === true, createdAt: iso(w.createdAt), revision: num(w.revision, 0, 999) ?? 0,
      }];
    }) : [],
    decisions: list(o.decisions, 300).flatMap((d) => {
      const did = id(d.id), topic = str(d.topic, 255), disposition = pick(d.disposition, DISPOSITIONS);
      return !did || !topic || !disposition ? [] : [{
        id: did, cycleId: id(d.cycleId), packetId: str(d.packetId, 80), kind: pick(d.kind, CYCLE_KINDS), code: str(d.code, 10), topic, disposition,
        actionPath: pick(d.actionPath, ACTION_PATHS), verifiedOn: ymd(d.verifiedOn), effectiveAt: iso(d.effectiveAt), recordUrl: url(d.recordUrl),
        revision: num(d.revision, 0, 999), owner: str(d.owner, 121), ownerIsMe: d.ownerIsMe === true, dueOn: ymd(d.dueOn), completedOn: ymd(d.completedOn),
        completionEvidence: str(d.completionEvidence, 255),
      }];
    }),
  };
}

function shapeSeat(s: Record<string, unknown>): Seat | null {
  const sid = id(s.id), name = str(s.name, 80);
  if (!sid || !name) return null;
  return {
    id: sid, name, seatType: pick(s.seatType, SEAT_TYPES) ?? "Director", voting: s.voting === true, office: pick(s.office, OFFICES) ?? "None",
    committees: str(s.committees, 255), termStart: ymd(s.termStart), termEnd: ymd(s.termEnd), active: s.active === true,
    verifiedBy: str(s.verifiedBy, 121), verifiedOn: ymd(s.verifiedOn), verifiedBasis: str(s.verifiedBasis, 255), email: str(s.email, 80),
    userId: id(s.userId), userName: str(s.userName, 121), accessVerifiedOn: iso(s.accessVerifiedOn),
  };
}

export function shapeRoster(raw: unknown): Roster {
  const o = obj(raw) ?? {};
  return { asOf: iso(o.asOf), seats: list(o.seats, 200).flatMap((s) => (shapeSeat(s) ? [shapeSeat(s)!] : [])) };
}

export function shapeRegister(raw: unknown): Register {
  const o = obj(raw) ?? {};
  return {
    asOf: iso(o.asOf),
    docs: list(o.docs, 300).flatMap((d) => {
      const did = id(d.id), code = str(d.code, 10), title = str(d.title, 80), status = pick(d.status, DOC_STATUSES);
      return !did || !code || !title || !status ? [] : [{
        id: did, code, title, kind: pick(d.kind, DOC_KINDS), area: str(d.area, 80), frequency: str(d.frequency, 80), appliesTo: pick(d.appliesTo, APPLIES_TO),
        revision: str(d.revision, 20), status, approvingAuthority: str(d.approvingAuthority, 120), adoptedByItemId: id(d.adoptedByItemId),
        adoptedBy: str(d.adoptedBy, 100), adoptedOn: ymd(d.adoptedOn), effectiveOn: ymd(d.effectiveOn), nextReviewOn: ymd(d.nextReviewOn),
        ownerRole: str(d.ownerRole, 80), evidenceUrl: url(d.evidenceUrl),
      }];
    }),
    executions: list(o.executions, 3000).flatMap((x) => {
      const xid = id(x.id), docId = id(x.docId), seatId = id(x.seatId), signature = pick(x.signature, SIGNATURES);
      return !xid || !docId || !seatId || !signature ? [] : [{
        id: xid, docId, seatId, revision: str(x.revision, 20), stale: x.stale === true, issuedOn: ymd(x.issuedOn), receivedOn: ymd(x.receivedOn),
        reviewed: x.reviewed === true, acknowledgedOn: ymd(x.acknowledgedOn), signature, signedOn: ymd(x.signedOn), exception: str(x.exception, 255),
        pledge: num(x.pledge, 0, 1e9), followUpOn: ymd(x.followUpOn), evidenceLocation: str(x.evidenceLocation, 255), verifiedBy: str(x.verifiedBy, 121),
        verifiedOn: ymd(x.verifiedOn),
      }];
    }),
    seats: list(o.seats, 200).flatMap((s) => {
      const sid = id(s.id), name = str(s.name, 80);
      return !sid || !name ? [] : [{ id: sid, name, seatType: pick(s.seatType, SEAT_TYPES), office: pick(s.office, OFFICES), voting: s.voting === true }];
    }),
  };
}

function shapeAccess(raw: unknown): AccessCheck {
  const o = obj(raw) ?? {};
  return {
    ok: o.ok === true,
    problems: Array.isArray(o.problems) ? o.problems.slice(0, 200).flatMap((p) => (str(p, 300) ? [str(p, 300)!] : [])) : [],
    user: str(o.user, 121), license: str(o.license, 80), profile: str(o.profile, 80),
  };
}

/** Whatever an operation answers with: the cycle, the overview, the roster or the register. */
export function shapeAnswer(raw: unknown, directorsOpen: boolean) {
  const o = obj(raw) ?? {};
  if (Array.isArray(o.items) && typeof o.packetId === "string") return { cycle: shapeCycle(o, directorsOpen) };
  if (Array.isArray(o.cycles)) return { overview: shapeOverview(o, directorsOpen) };
  if (Array.isArray(o.docs)) return { register: shapeRegister(o) };
  if (Array.isArray(o.seats)) return { roster: shapeRoster(o) };
  return { ok: true as const };
}

// ── input ────────────────────────────────────────────────────────────────────

type Spec =
  | { k: "s"; max: number; re?: RegExp }
  | { k: "d" } | { k: "t" } | { k: "b" } | { k: "id" } | { k: "url" }
  | { k: "n"; min: number; max: number }
  | { k: "enum"; of: readonly string[] }
  | { k: "ids"; max: number };
const S = (max: number, re?: RegExp): Spec => ({ k: "s", max, re });
const D: Spec = { k: "d" }, T: Spec = { k: "t" }, B: Spec = { k: "b" }, I: Spec = { k: "id" }, U: Spec = { k: "url" };
const N = (min: number, max: number): Spec => ({ k: "n", min, max });
const E = (of: readonly string[]): Spec => ({ k: "enum", of });

const PACKET_ID = /^\d{4}-Q[1-4]-[A-Z]{2}\d{2}$/;
const DOC_CODE = /^(D\d{2}|S\d{2}|P-\d{1,3})$/;
const EMAIL = /^[^\s@<>()",;]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;

/** Every operation the app can ask for: its fields, which must be there, and which one names the record (for the activity log). */
export const OPS: Record<string, { need: string[]; fields: Record<string, Spec>; target: string | null; detail?: string }> = {
  cycle: { need: [], target: "id", fields: { id: I, packetId: S(80, PACKET_ID), kind: E(CYCLE_KINDS), committee: S(80), authorityBasis: S(255), opensAt: T,
    questionsDue: T, answersDue: T, closesAt: T, chairSummary: S(8000), responderId: I } },
  "confirm-dates": { need: ["id"], target: "id", fields: { id: I } },
  check: { need: ["id", "check"], target: "id", detail: "check", fields: { id: I, check: E(CHECKS), done: B } },
  "chair-ok": { need: ["id"], target: "id", fields: { id: I } },
  issue: { need: ["id"], target: "id", fields: { id: I, seatIds: { k: "ids", max: 60 } } },
  reissue: { need: ["id"], target: "id", fields: { id: I } },
  close: { need: ["id"], target: "id", fields: { id: I } },
  extend: { need: ["id", "closesAt"], target: "id", fields: { id: I, closesAt: T } },
  recipient: { need: ["id"], target: "id", fields: { id: I, noticeSent: B, accessIssue: S(255), channel: S(120) } },
  item: { need: [], target: "id", fields: { id: I, cycleId: I, section: E(SECTIONS), lane: E(LANES), topic: S(255), sponsor: S(120), neededBy: D,
    requestedOutcome: S(2000), authority: E(AUTHORITIES), committeeName: S(80), recommendation: S(4000), alternatives: S(4000), impact: S(4000),
    evidenceUrl: U, continuesId: I, order: N(0, 999) } },
  "item-cycle": { need: ["id"], target: "id", fields: { id: I, cycleId: I } },
  revision: { need: ["itemId", "text"], target: "itemId", fields: { itemId: I, text: S(32000), whatChanged: S(255), material: B, notified: S(255) } },
  note: { need: ["itemId", "type", "body"], target: "itemId", detail: "type", fields: { itemId: I, type: E(NOTE_TYPES), body: S(4000), seatId: I } },
  "note-status": { need: ["id", "status"], target: "id", detail: "status", fields: { id: I, status: E(NOTE_STATUSES) } },
  answer: { need: ["itemId"], target: "itemId", fields: { itemId: I, text: S(8000) } },
  disclosure: { need: ["itemId"], target: "itemId", fields: { itemId: I, seatId: I } },
  "disclosure-disposition": { need: ["id", "disposition"], target: "id", detail: "disposition", fields: { id: I, disposition: E(DISCLOSURE_DISPOSITIONS) } },
  closeout: { need: ["itemId"], target: "itemId", detail: "disposition", fields: { itemId: I, actionPath: E(ACTION_PATHS), verifiedBy: S(120), verifiedOn: D,
    basis: S(255), recordUrl: U, meetingSummary: S(255), effectiveAt: T, disposition: E(DISPOSITIONS), revision: N(0, 999), recusals: S(255), ownerId: I,
    dueOn: D, carryForwardOn: D } },
  reopen: { need: ["itemId", "until"], target: "itemId", fields: { itemId: I, until: T } },
  complete: { need: ["itemId"], target: "itemId", fields: { itemId: I, evidence: S(255), completedOn: D } },
  opened: { need: ["cycleId"], target: "cycleId", fields: { cycleId: I } },
  seat: { need: [], target: "id", fields: { id: I, name: S(80), seatType: E(SEAT_TYPES), office: E(OFFICES), committees: S(255), termStart: D, termEnd: D,
    active: B, verifiedBasis: S(255), email: S(80, EMAIL), userId: I } },
  "seat-access": { need: ["id"], target: "id", fields: { id: I } },
  "seat-revoke": { need: ["id"], target: "id", fields: { id: I } },
  doc: { need: [], target: "id", detail: "status", fields: { id: I, code: S(10, DOC_CODE), title: S(80), kind: E(DOC_KINDS), area: S(80), frequency: S(80),
    appliesTo: E(APPLIES_TO), revision: S(20), status: E(DOC_STATUSES), approvingAuthority: S(120), adoptedByItemId: I, adoptedOn: D, effectiveOn: D,
    nextReviewOn: D, ownerRole: S(80), evidenceUrl: U } },
  "doc-seed": { need: [], target: null, fields: {} },
  "doc-issue": { need: ["docId", "seatIds"], target: "docId", fields: { docId: I, seatIds: { k: "ids", max: 60 } } },
  execution: { need: ["id"], target: "id", detail: "signature", fields: { id: I, receivedOn: D, reviewed: B, acknowledgedOn: D, signature: E(SIGNATURES),
    signedOn: D, exception: S(255), pledge: N(0, 1e9), followUpOn: D, evidenceLocation: S(255), verified: B } },
};

const validDate = (s: string) => {
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** One operation's body, checked field by field. A null clears a field; anything not in the list is refused. */
export function readOp(op: string, b: Record<string, unknown> | null): Record<string, unknown> | string {
  const spec = OPS[op];
  if (!spec || !b) return "bad_request";
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b)) {
    const f = spec.fields[k];
    if (!f) return "bad_request";
    if (v === null || v === "") {
      if (spec.need.includes(k)) return "missing_fields";
      out[k] = f.k === "b" ? false : null;
      continue;
    }
    switch (f.k) {
      case "s": {
        if (typeof v !== "string" || v.length > f.max) return "bad_request";
        const t = v.trim();
        if (f.re && t && !f.re.test(t)) return `bad_${k === "packetId" ? "packet_id" : k === "code" ? "code" : k}`;
        out[k] = t || null;
        break;
      }
      case "d":
        if (typeof v !== "string" || !YMD.test(v) || !validDate(v)) return "bad_date";
        out[k] = v;
        break;
      case "t": {
        const t = typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(v) ? new Date(v) : null;
        if (!t || Number.isNaN(t.getTime())) return "bad_time";
        out[k] = t.toISOString();
        break;
      }
      case "b":
        if (typeof v !== "boolean") return "bad_request";
        out[k] = v;
        break;
      case "id":
        if (typeof v !== "string" || id(v) === null) return "bad_id";
        out[k] = v;
        break;
      case "url":
        if (typeof v !== "string" || v.length > 255 || url(v) === null) return "bad_url";
        out[k] = v.trim();
        break;
      case "n":
        // At most two decimal places, checked as written: a computer holds 2500.55 x 100 as 250055.00000000003, so multiplying refused real amounts.
        if (typeof v !== "number" || !Number.isFinite(v) || v < f.min || v > f.max || Number(v.toFixed(2)) !== v) return "bad_number";
        out[k] = v;
        break;
      case "enum":
        if (typeof v !== "string" || !f.of.includes(v)) return "bad_request";
        out[k] = v;
        break;
      case "ids":
        if (!Array.isArray(v) || v.length < 1 || v.length > f.max || v.some((x) => typeof x !== "string" || id(x) === null) || new Set(v).size !== v.length) {
          return "bad_id";
        }
        out[k] = v;
        break;
    }
  }
  for (const k of spec.need) if (out[k] === undefined || out[k] === null) return "missing_fields";
  return out;
}

// ── packet ───────────────────────────────────────────────────────────────────

export async function sha256Bytes(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** What Salesforce needs to issue (or reissue) a cycle: the attendee PDF built here from exactly the current revisions. */
export async function packetFor(cy: BoardCycle, again: boolean): Promise<{ pdf: string; fingerprint: string; revisions: Record<string, number> }> {
  const bytes = packetPdf(cy, again ? cy.version + 1 : 1);
  return {
    pdf: toBase64(bytes), fingerprint: await sha256Bytes(bytes),
    revisions: Object.fromEntries(cy.items.map((i) => [i.id, i.revision])),
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

const mock = (c: C) => useMock(c.env, c.req.url);
const sf = <T,>(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) =>
  apex<T>(c.env, c.get("session"), method, path, query, body, BASE);
const open = (c: C) => c.env.BOARD_DIRECTOR_SIGNIN === "1";

/** A refusal by one of Salesforce's rules goes back as its code ("review_closed"), so the app can say why in plain words. */
async function answerError(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode) return c.json({ error: e.apexCode }, 400);
  return handleSfError(c, e);
}

const roleCache = new WeakMap<Request, BoardRoles>();
async function rolesOf(c: C): Promise<BoardRoles> {
  const have = roleCache.get(c.req.raw);
  if (have) return have;
  const r = shapeRoles(mock(c) ? mockBoardGet("me", {}) : await sf(c, "GET", "/me"), open(c));
  roleCache.set(c.req.raw, r);
  return r;
}

board.use("*", requireSession);
// Only someone holding a board role gets further. A director counts only once director sign-in is open.
board.use("*", async (c, next) => {
  if (c.req.path.endsWith("/me")) return next();
  try {
    const r = await rolesOf(c);
    if (!r.secretary && !r.chair && !r.responder && !r.director) return c.json({ error: "no_board_role" }, 403);
  } catch (e) {
    return answerError(c, e);
  }
  return next();
});

const noQuery = (c: C) => new URL(c.req.url).search === "";
const get = async (c: C, route: string, q: Record<string, string> = {}) => (mock(c) ? mockBoardGet(route, q) : sf(c, "GET", `/${route}`, q));

board.get("/me", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await rolesOf(c));
  } catch (e) {
    return answerError(c, e);
  }
});

board.get("/", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeOverview(await get(c, "overview"), open(c)));
  } catch (e) {
    return answerError(c, e);
  }
});

board.get("/cycle/:id", async (c) => {
  const cid = c.req.param("id");
  if (!id(cid) || !noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeCycle(await get(c, "cycle", { id: cid }), open(c)));
  } catch (e) {
    return answerError(c, e);
  }
});

/** The frozen attendee PDF, checked against its fingerprint before it is handed over. */
board.get("/cycle/:id/packet", async (c) => {
  const cid = c.req.param("id");
  if (!id(cid) || !noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    let raw: unknown = mock(c) ? mockPacket(cid) : await sf(c, "GET", "/packet", { id: cid });
    if (mock(c) && raw === null) {
      // A sample cycle that was never issued through the app: make its packet now, as issue would have.
      const cy = shapeCycle(mockBoardGet("cycle", { id: cid }), false);
      const p = await packetFor(cy, false);
      mockStorePacket(cid, p.pdf, p.fingerprint);
      raw = mockPacket(cid);
    }
    const o = obj(raw) ?? {};
    const packetId = str(o.packetId, 80), fingerprint = typeof o.fingerprint === "string" ? o.fingerprint : "";
    if (!packetId || !PACKET_ID.test(packetId) || typeof o.pdf !== "string" || !HEX64.test(fingerprint)) return c.json({ error: "not_found" }, 404);
    const bytes = fromBase64(o.pdf);
    if ((await sha256Bytes(bytes)) !== fingerprint) return c.json({ error: "packet_changed" }, 502);
    const version = num(o.version, 1, 999) ?? 1;
    return new Response(bytes, { headers: {
      "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${packetId}-v${version}.pdf"`, "X-Packet-Fingerprint": fingerprint,
    } });
  } catch (e) {
    return answerError(c, e);
  }
});

board.get("/roster", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeRoster(await get(c, "roster")));
  } catch (e) {
    return answerError(c, e);
  }
});

board.get("/register", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeRegister(await get(c, "register")));
  } catch (e) {
    return answerError(c, e);
  }
});

board.get("/access/:seat", async (c) => {
  const seat = c.req.param("seat");
  if (!id(seat) || !noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeAccess(await get(c, "access", { seat })));
  } catch (e) {
    return answerError(c, e);
  }
});

/** Each press of these adds a record of its own, so it carries a key and is saved once. */
const ONCE = new Set(["note", "disclosure"]);

board.post("/:op", requireAppWrite, async (c) => {
  const op = c.req.param("op");
  if (!OPS[op]) return c.json({ error: "not_found" }, 404);
  const body = readOp(op, await jsonObject(c));
  if (typeof body === "string") return c.json({ error: body }, 400);
  const spec = OPS[op];
  const s = c.get("session");
  const target = spec.target ? (body[spec.target] as string | null | undefined) ?? undefined : undefined;
  const detailOf = (): string | undefined => (spec.detail && typeof body[spec.detail] === "string" ? String(body[spec.detail]) : undefined);
  const log = (outcome: "ok" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `board.${op}`, recordId: target, outcome, detail });
  try {
    let send: Record<string, unknown> = body;
    if (op === "issue" || op === "reissue") {
      const cy = shapeCycle(await get(c, "cycle", { id: String(body.id) }), open(c));
      if (op === "issue" ? cy.status !== "Draft" : cy.status !== "Issued") return c.json({ error: op === "issue" ? "cycle_not_draft" : "not_issued" }, 400);
      if (!cy.items.length) return c.json({ error: "no_items" }, 400);
      send = { ...body, ...(await packetFor(cy, op === "reissue")) };
    }
    if (op === "doc-seed") send = { docs: STANDARD_REGISTER };
    const key = ONCE.has(op) ? saveKey(c) : null;
    const raw = mock(c) ? sampleOnce(`board.${op}`, key, () => mockBoardPost(op, send)) : await sf(c, "POST", `/${op}`, undefined, key ? { ...send, saveKey: key } : send);
    await log("ok", detailOf());
    return c.json(shapeAnswer(raw, open(c)));
  } catch (e) {
    await log("error", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return answerError(c, e);
  }
});
