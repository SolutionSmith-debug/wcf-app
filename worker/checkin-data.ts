// Salesforce for Resiliency check-ins taken in the app (Apex class WCF_MemberCheckin, run by the member
// service user). Answers so far are kept in Salesforce as a draft, never here. Handing in turns the draft
// into the same Assessment Result the website forms write, so scoring, the high-risk alert and staff
// reports work as they do today (see salesforce/README.md).
//
// The member-side rules hold: the Contact comes only from the session, every answer must name that same
// Contact, and what Salesforce sends is re-shaped field by field. The wording comes from Salesforce
// because the questionnaires are licensed; anything missing or out of shape and no check-in is offered.

import { mockCheckin, mockSaveCheckin } from "./checkin-mock";
import { isRecordId, serviceCall } from "./member-data";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";
import {
  BASELINE, MAX_STEP, SCALES, cleanAnswers, cleanIntake, isWave, waveLabel,
  type Answers, type CheckinConsent, type CheckinSave, type CheckinSaved, type CheckinSection, type Intake, type MemberCheckin,
} from "../src/lib/checkin";

export const CHECKIN_BASE = "/services/apexrest/wcfmembercheckin/v1";

/** Salesforce said no for a reason the member can act on: the check-in isn't open any more, or it didn't take the answers. */
export class CheckinRefused extends Error {
  constructor(readonly code: "not_open" | "bad_answers") {
    super(code);
  }
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Salesforce's answer, refused unless it names the signed-in member. */
function own(raw: unknown, contactId: string): Record<string, unknown> {
  const o = obj(raw);
  if (!isRecordId(o.contactId) || o.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return o;
}

async function call(env: Env, path: string, query: Record<string, string>, body?: Record<string, unknown>): Promise<unknown> {
  const res = await serviceCall(env, CHECKIN_BASE + path, query, body ? { type: "application/json", data: JSON.stringify(body) } : undefined);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409) throw new CheckinRefused("not_open");
  if (res.status === 400 && body) {
    const why = obj(await res.json().catch(() => null)).error;
    if (why === "bad_answers") throw new CheckinRefused("bad_answers");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member checkin ${res.status}`);
  return res.json();
}

/** One read of the signed-in member's own check-ins (checkin-past.ts). */
export const ownCheckin = async (env: Env, path: string, contactId: string): Promise<Record<string, unknown>> =>
  own(await call(env, path, { contact: contactId }), contactId);

// ── the form ─────────────────────────────────────────────────────────────────

/** Wording problems: the form is not offered at all rather than shown half-worded. */
class Unworded extends Error {}

/** Plain text from Salesforce: trimmed, no control characters except new lines, and not too long. */
function words(x: unknown, max: number): string {
  if (typeof x !== "string") throw new Unworded();
  const t = x.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
  if (!t || t.length > max) throw new Unworded();
  return t;
}
const maybeWords = (x: unknown, max: number): string | null => (x === null || x === undefined || x === "" ? null : words(x, max));
function paragraphs(x: unknown): string[] {
  if (!Array.isArray(x) || x.length < 1 || x.length > 12) throw new Unworded();
  return x.map((p) => words(p, 3000));
}

/** Exactly the seven parts, in order, each with every answer choice and every question. */
function shapeSections(x: unknown): CheckinSection[] {
  if (!Array.isArray(x) || x.length !== SCALES.length) throw new Unworded();
  return SCALES.map((s, i) => {
    const r = obj(x[i]);
    if (r.key !== s.key || !Array.isArray(r.choices) || !Array.isArray(r.items) || r.items.length !== s.items || r.choices.length !== s.high - s.low + 1) throw new Unworded();
    const choices = r.choices.map((c, k) => {
      const o = obj(c);
      if (o.value !== s.low + k) throw new Unworded();
      return { value: s.low + k, label: words(o.label, 120) };
    });
    return {
      key: s.key, title: words(r.title, 120), about: maybeWords(r.about, 600), ask: words(r.ask, 600),
      choices, items: r.items.map((q) => words(q, 600)),
    };
  });
}

function shapeConsent(x: unknown): CheckinConsent {
  const r = obj(x);
  if (!Array.isArray(r.branches) || r.branches.length > 30 || typeof r.needPhone !== "boolean") throw new Unworded();
  const branches = [...new Set(r.branches.flatMap((b) => {
    const t = typeof b === "string" ? b.trim() : "";
    return t && t.length <= 80 && cleanIntake({ branches: [t] }) ? [t] : [];
  }))];
  return {
    title: words(r.title, 200), paragraphs: paragraphs(r.paragraphs), agree: words(r.agree, 600),
    researchTitle: words(r.researchTitle, 200), research: paragraphs(r.research),
    researchYes: words(r.researchYes, 600), researchNo: words(r.researchNo, 600),
    veteran: words(r.veteran, 200), branch: words(r.branch, 200), phone: words(r.phone, 200),
    privacy: maybeWords(r.privacy, 1500), branches, needPhone: r.needPhone,
  };
}

/** Their saved answers. Anything that doesn't fit is dropped and they start that part again, never shown broken. */
function shapeDraft(x: unknown, intake: boolean, consent: CheckinConsent | null): { step: number; answers: Answers; intake: Intake | null } | null {
  if (x === null || x === undefined) return null;
  const r = obj(x);
  const answers = cleanAnswers(r.answers);
  if (!answers) return null;
  const step = typeof r.step === "number" && Number.isInteger(r.step) && r.step >= 0 && r.step <= MAX_STEP ? r.step : 0;
  let i: Intake | null = null;
  if (intake) {
    i = cleanIntake(r.intake);
    if (i) i = { ...i, branches: i.branches.filter((b) => consent?.branches.includes(b)) };
  }
  return { step, answers, intake: i };
}

/** Only a plain true from Salesforce. Anything else is left out, and the member gets the usual thanks, crisis lines included. */
const support = (raw: Record<string, unknown>): { support?: true } => (raw.support === true ? { support: true } : {});

/** Field by field: the state, which check-in, its wording, and the member's own saved answers. */
export function shapeCheckin(raw: Record<string, unknown>): MemberCheckin {
  const state = raw.state;
  if (state === "none" || state === "unavailable") return { state };
  if ((state !== "open" && state !== "received") || !isWave(raw.wave)) throw new SalesforceError("upstream", "check-in answer out of shape");
  const wave = raw.wave, label = waveLabel(wave);
  if (state === "received") return { state, wave, label, ...support(raw) };
  const intake = wave === BASELINE;
  try {
    const sections = shapeSections(raw.sections);
    const consent = intake ? shapeConsent(raw.consent) : null;
    return {
      state, wave, label, due: typeof raw.due === "string" && YMD.test(raw.due) ? raw.due : null, intake,
      sections, consent, draft: shapeDraft(raw.draft, intake, consent),
    };
  } catch (e) {
    if (!(e instanceof Unworded)) throw e;
    console.error("member_checkin_unworded");
    return { state: "unavailable" };
  }
}

/** The check-in open for the signed-in member now, if any. */
export async function memberCheckin(env: Env, contactId: string, mock: boolean): Promise<MemberCheckin> {
  return shapeCheckin(mock ? mockCheckin(contactId) : own(await call(env, "/form", { contact: contactId }), contactId));
}

// ── saving ───────────────────────────────────────────────────────────────────

/**
 * Keeps the answers so far ("draft") or hands the check-in in ("submit"). Salesforce checks the wave is the one open
 * for this member now, the intake is complete before it is handed in, and the branches are on its list.
 */
export async function saveCheckin(env: Env, contactId: string, kind: "draft" | "submit", v: CheckinSave, mock: boolean): Promise<CheckinSaved> {
  const body: Record<string, unknown> = { contact: contactId, wave: v.wave, step: v.step, answers: v.answers };
  if (v.wave === BASELINE) body.intake = v.intake;
  const raw = mock ? mockSaveCheckin(contactId, kind, v) : own(await call(env, `/${kind}`, {}, body), contactId);
  const want = kind === "submit" ? "received" : "open";
  if (raw.ok !== true || raw.state !== want) throw new SalesforceError("upstream", "check-in save answer did not match");
  return { state: want, ...(kind === "submit" ? support(raw) : {}) };
}
