// A member's service dog application, kept in Salesforce by the Apex class WCF_MemberApplication.
// Every call names the Contact of the signed-in session, and every answer has to be about that same Contact.

import { MAX_FILE, type Answers, type FileType, type FormDef } from "../src/lib/form";
import { APPLY_BASE, isRecordId, serviceCall } from "./member-data";
import { useMock } from "./data";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";

export interface AppState {
  status: "none" | "draft" | "paying" | "submitted";
  answers: unknown;
  files: { slot: string; size: number; type: string }[];
  draftId: string | null;
  paymentRef: string | null;
  /** Paid, and it wouldn't save: since when. Staff have it on their list. */
  stuckSince: string | null;
  savedOn: string | null;
  /** Marks the newest saved copy, so an older window can't save over it. */
  rev: string | null;
  sentOn: string | null;
  /** WCF has an application from them on an old form and asked for a new one. */
  again: boolean;
  me: { firstName: string; lastName: string; email: string; phone: string };
}
/** rev: the copy that was checked. Salesforce refuses when a newer one was saved meanwhile. */
export interface Signed { answers: Answers; files: string[]; ip: string; rev: string | null }
/** Which open window a change comes from, and the newest copy it knew. No window: a page from before this. */
export interface AppWindow { tab: string | null; seen: string | null }
export interface Payment { ref: string; cents: number; charge: string | null; email: string | null }
export type WaiverAnswer = "valid" | "invalid" | "used" | "expired" | "limit" | "blank";

/** The application is open here: switched on for this deployment, or sample data on localhost. */
export const applyOpen = (env: Env, url: string): boolean => useMock(env, url) || env.MEMBER_APPLY === "1";

/** Salesforce said no for a reason the person can act on, such as "already" or "waiver_refused". */
export class Refused extends Error {
  /** For "cant_save": the questions it is about, and what Salesforce refused, in words for staff. Never an answer. */
  constructor(code: string, readonly questions: string[] = [], readonly why: string | null = null) { super(code); }
}

export interface Applications {
  form(): Promise<FormDef>;
  state(): Promise<AppState>;
  save(answers: Answers, w: AppWindow): Promise<AppState>;
  addFile(slot: string, type: FileType, data: Uint8Array, w: AppWindow): Promise<AppState>;
  removeFile(slot: string, w: AppWindow): Promise<AppState>;
  discard(w: AppWindow): Promise<AppState>;
  waiver(code: string): Promise<WaiverAnswer>;
  /** Save the whole application and take it back again. Throws Refused when it wouldn't go in. */
  trial(s: Signed): Promise<void>;
  /** Paid, and it wouldn't save: put it on staff's list until it does. */
  stuck(ref: string, why: string | null): Promise<AppState>;
  /** Not sent, over nothing they can put right: put it on staff's list too. */
  refused(why: string | null): Promise<AppState>;
  pay(s: Signed, ref: string): Promise<AppState>;
  unpay(ref: string): Promise<AppState>;
  submitFree(s: Signed): Promise<AppState>;
  submitPaid(p: Payment): Promise<AppState>;
}

const REASONS = new Set(["already", "paying", "changed", "no_draft", "fee_due", "waiver_refused", "payment_mismatch", "incomplete", "too_long", "file_too_big", "cant_save"]);
const WAIVER = new Set<string>(["valid", "invalid", "used", "expired", "limit", "blank"]);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const str = (x: unknown, max: number): string => (typeof x === "string" ? x.slice(0, max) : "");
const when = (x: unknown): string | null => (typeof x === "string" && !Number.isNaN(Date.parse(x)) ? x : null);
const isRev = (x: unknown): x is string => typeof x === "string" && /^[a-z0-9-]{1,40}\.\d{1,16}$/.test(x);
export const readWindow = (tab: unknown, seen: unknown): AppWindow =>
  typeof tab === "string" && /^[a-z0-9-]{16,40}$/.test(tab) ? { tab, seen: isRev(seen) ? seen : null } : { tab: null, seen: null };
/** Whether this window has the newest copy: the one it saw, or one it saved itself. The same rule as WCF_MemberApplication.Window. */
export const newestIn = (w: AppWindow, rev: string | null): boolean => w.tab === null || rev === w.seen || rev?.startsWith(`${w.tab}.`) === true;
const isId = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9]{18}$/.test(x);

async function answer(res: Response): Promise<unknown> {
  if (res.ok) return res.json();
  const no = obj(await res.json().catch(() => null)), code = no.error;
  if (typeof code === "string" && REASONS.has(code)) {
    throw new Refused(code, (Array.isArray(no.questions) ? no.questions : []).filter((k): k is string => typeof k === "string").slice(0, 20), str(no.why, 255) || null);
  }
  throw new SalesforceError(res.status === 403 ? "forbidden" : res.status === 404 ? "not_found" : "upstream", `member application ${res.status}`);
}

/** The answer re-shaped field by field, or an error when it is about anyone but this Contact. */
export function readState(raw: unknown, contactId: string): AppState {
  const r = obj(raw), me = obj(r.me);
  if (!isRecordId(r.contactId) || r.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  const status = r.status;
  if (status !== "none" && status !== "draft" && status !== "paying" && status !== "submitted") throw new SalesforceError("upstream", "unknown status");
  return {
    status, answers: r.answers,
    files: (Array.isArray(r.files) ? r.files : []).map(obj).slice(0, 30).map((f) => ({ slot: str(f.slot, 40), size: typeof f.size === "number" ? f.size : 0, type: str(f.type, 8) })),
    draftId: isId(r.draftId) ? r.draftId : null,
    paymentRef: typeof r.paymentRef === "string" ? r.paymentRef : null,
    stuckSince: when(r.stuckSince), savedOn: when(r.savedOn), rev: isRev(r.rev) ? r.rev : null, sentOn: when(r.sentOn), again: r.again === true,
    me: { firstName: str(me.firstName, 80), lastName: str(me.lastName, 80), email: str(me.email, 80), phone: str(me.phone, 40) },
  };
}

// The questions are the same for everyone and change rarely, so each running copy of the app keeps them for a few minutes.
const FORM_KEEP_MS = 5 * 60_000;
let saved: { at: number; form: FormDef } | null = null;
export const forgetForm = () => { saved = null; };

function readForm(raw: unknown): FormDef {
  const f = obj(raw), fee = obj(f.fee);
  const cents = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 1_000_000;
  const good = typeof f.version === "string" && typeof f.title === "string" && cents(fee.cents) && Number(fee.cents) >= 50 && cents(fee.coverCents) && typeof fee.name === "string" && typeof fee.coverName === "string"
    && Array.isArray(f.sections) && f.sections.length > 0 && f.sections.every((s) => typeof obj(s).key === "string" && Array.isArray(obj(s).items));
  if (!good) throw new SalesforceError("upstream", "the form's questions could not be read");
  return raw as FormDef;
}

/** Room for a slow upload, and for submitting, which runs WCF's own automation in Salesforce. */
const LONG_MS = 60_000;

export function salesforceApplications(env: Env, contactId: string): Applications {
  const post = async (op: string, body: Record<string, unknown> = {}, timeoutMs?: number) =>
    answer(await serviceCall(env, `${APPLY_BASE}/${op}`, {}, { type: "application/json", data: JSON.stringify({ ...body, contact: contactId }) }, timeoutMs));
  const change = async (op: string, body?: Record<string, unknown>, timeoutMs?: number) => readState(await post(op, body, timeoutMs), contactId);
  return {
    async form() {
      if (saved && Date.now() - saved.at < FORM_KEEP_MS) return saved.form;
      const form = readForm(await answer(await serviceCall(env, `${APPLY_BASE}/form`)));
      saved = { at: Date.now(), form };
      return form;
    },
    state: async () => readState(await answer(await serviceCall(env, `${APPLY_BASE}/state`, { contact: contactId })), contactId),
    save: (answers, w) => change("save", { answers, ...w }),
    async addFile(slot, type, data, w) {
      if (data.byteLength > MAX_FILE) throw new Refused("file_too_big");
      const res = await serviceCall(env, `${APPLY_BASE}/file`, { contact: contactId, slot, type, ...(w.tab ? { tab: w.tab } : {}), ...(w.seen ? { seen: w.seen } : {}) }, { type: "application/octet-stream", data }, LONG_MS);
      return readState(await answer(res), contactId);
    },
    removeFile: (slot, w) => change("remove", { slot, ...w }),
    discard: (w) => change("discard", { ...w }),
    async waiver(code) {
      const r = obj(await post("waiver", { code }));
      if (r.contactId !== contactId || typeof r.waiver !== "string" || !WAIVER.has(r.waiver)) throw new SalesforceError("upstream", "waiver answer");
      return r.waiver as WaiverAnswer;
    },
    async trial(s) { await change("try", { ...s }, LONG_MS); },
    stuck: (ref, why) => change("stuck", { ref, why }),
    refused: (why) => change("refused", { why }),
    pay: (s, ref) => change("pay", { ...s, ref }),
    unpay: (ref) => change("unpay", { ref }),
    submitFree: (s) => change("submit", { ...s }, LONG_MS),
    submitPaid: (payment) => change("submit", { payment }, LONG_MS),
  };
}

/** Applications waiting on a card payment for about 10 minutes or more (Ids only), since when each stuck one has been paid and not saved, and since when each refused one couldn't be sent. */
export async function payingNow(env: Env): Promise<{ waiting: { contactId: string; ref: string }[]; stuck: string[]; refused: string[] }> {
  const { items, stuck, refused } = obj(await answer(await serviceCall(env, `${APPLY_BASE}/paying`)));
  const times = (x: unknown) => (Array.isArray(x) ? x : []).flatMap((t) => when(t) ?? []);
  return {
    waiting: (Array.isArray(items) ? items : []).map(obj).flatMap((i) => (isRecordId(i.contactId) && typeof i.ref === "string" ? [{ contactId: i.contactId, ref: i.ref }] : [])),
    stuck: times(stuck), refused: times(refused),
  };
}
