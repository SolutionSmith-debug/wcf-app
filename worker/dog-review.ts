// Reviewing one service dog application. /api/dog-review/*.
//
//   GET  /:id                        the answers (never health), the references with their contact log, and the files
//   GET  /:id/health                 the health and disability answers and the two health files, only when the reviewer asks for them
//   GET  /:id/health-file/:file      on to one of those files in Salesforce, once Salesforce says they may, each time logged
//   POST /references/:id/contacts    {on, method, outcome, note}  record one contact with a reference
//
// Runs as the signed-in staff user through the Apex class WCF_AppDogReview, so their permission sets decide what comes
// back. Every opening is in the activity log with the application's Id: never an answer, a name, a note or an outcome.
// AI agents have no tool for any of this.

import { Hono } from "hono";
import {
  CONTACT_DAYS_BACK, CONTACT_METHODS, CONTACT_NOTE_MAX, NEEDS_NOTE, OUTCOME_LIST,
  type AnswerKind, type AnswerSection, type DogHealth, type DogReview, type ReferenceContact, type ReviewFile, type ReviewReference,
} from "../src/lib/dog-review";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { etToday } from "./handler-data";
import { mockDogContact, mockDogHealth, mockDogReview } from "./dog-review-mock";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null);
/** Longer text keeps its line breaks. */
const text = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max) || null : null);
const isDay = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`))
  && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;
const idOf = (x: unknown): string | null => (typeof x === "string" && isSfId(x) ? x : null);
const DOC_ID = /^069[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
const KINDS: Record<string, AnswerKind> = { date: "date", tel: "tel", email: "email" };

function cleanSections(x: unknown): AnswerSection[] {
  return list(x).slice(0, 40).flatMap((s) => {
    const title = line(s.title, 120);
    const rows = list(s.rows).slice(0, 100).flatMap((r) => {
      const label = line(r.label, 600), value = text(r.value, 40_000);
      const kind = typeof r.type === "string" ? KINDS[r.type] ?? "text" : "text";
      return label && value ? [{ label, value, kind: kind === "date" && !isDay(value) ? "text" as const : kind }] : [];
    });
    return title && rows.length ? [{ title, rows }] : [];
  });
}

function cleanFile(f: Record<string, unknown>, instanceUrl: string | null): ReviewFile | null {
  const id = typeof f.id === "string" && DOC_ID.test(f.id) ? f.id : null;
  if (!id) return null;
  return {
    id, title: line(f.title, 200) ?? "File", type: line(f.type, 10)?.toUpperCase() ?? null,
    size: typeof f.size === "number" && f.size > 0 ? Math.round(f.size) : 0,
    url: instanceUrl ? fileUrl(id, instanceUrl) : null,
  };
}

function cleanContact(x: Record<string, unknown>): ReferenceContact | null {
  const id = idOf(x.id), method = CONTACT_METHODS.find((m) => m === x.method), outcome = OUTCOME_LIST.find((o) => o === x.outcome);
  return id && method && outcome && isDay(x.on) ? { id, on: x.on, method, outcome, note: text(x.note, CONTACT_NOTE_MAX * 2), by: line(x.by, 120) } : null;
}

export function cleanReview(x: unknown, instanceUrl: string | null): DogReview {
  const o = obj(x);
  const files = list(o.files).slice(0, 100).flatMap((f) => cleanFile(f, instanceUrl) ?? []);
  const people = list(o.references).slice(0, 20).filter((r) => idOf(r.id));
  // "Reference 2 letter" is the second person only while all three are there, in the order they were sent.
  const letterOf = (n: number) => (people.length === 3 ? files.filter((f) => f.title === `Reference ${n + 1} letter`) : []);
  const logAvailable = o.logAvailable === true;
  const references: ReviewReference[] = people.map((r, n) => ({
    id: idOf(r.id)!, name: line(r.name, 120) ?? "No name given", relationship: line(r.relationship, 120), phone: line(r.phone, 40), email: line(r.email, 120),
    years: line(r.years, 10), last: line(r.last, 120), status: logAvailable ? OUTCOME_LIST.find((s) => s === r.status) ?? null : null,
    log: logAvailable ? list(r.log).slice(0, 300).flatMap((c) => cleanContact(c) ?? []) : [],
    letter: letterOf(n).length === 1 ? letterOf(n)[0] : null,
  }));
  return {
    asOf: line(o.asOf, 40) ?? "", id: idOf(o.id) ?? "", ref: line(o.ref, 40) ?? "", personId: idOf(o.personId), name: line(o.name, 160) ?? "Unknown person",
    stage: line(o.stage, 60) ?? "(no stage)", submittedOn: isDay(o.submittedOn) ? o.submittedOn : null, feePaid: o.feePaid === true, feeWaived: o.feeWaived === true,
    sections: cleanSections(o.sections),
    dogs: list(o.dogs).slice(0, 20).map((d) => ({
      name: line(d.name, 80) ?? "Dog", breed: line(d.breed, 120), age: line(d.age, 40), weight: line(d.weight, 20), temperament: text(d.temperament, 4000),
    })),
    healthAvailable: o.healthAvailable === true, referencesAvailable: o.referencesAvailable === true, references, logAvailable,
    canLog: logAvailable && o.canLog === true, files,
    healthFiles: typeof o.healthFiles === "number" && o.healthFiles > 0 ? Math.min(100, Math.floor(o.healthFiles)) : 0,
  };
}

/** The files link to the app, never to Salesforce, so that opening one is logged. */
export function cleanHealth(x: unknown): DogHealth {
  const o = obj(x), id = idOf(o.id) ?? "";
  const files = list(o.files).slice(0, 20).flatMap((f) => cleanFile(f, null) ?? []);
  return { id, sections: cleanSections(o.sections), files: files.map((f) => ({ ...f, url: `/api/dog-review/${id}/health-file/${f.id}` })) };
}
const fileUrl = (id: string, instanceUrl: string) => new URL(`/lightning/r/ContentDocument/${id}/view`, instanceUrl).href;

// ── routes ───────────────────────────────────────────────────────────────────

export const dogReview = new Hono<{ Bindings: Env; Variables: Vars }>();
dogReview.use("*", requireSession);

type Outcome = "ok" | "denied" | "error";
const logger = (c: C, action: string, recordId: string) => {
  const s = c.get("session");
  return (outcome: Outcome, detail: string | null = null) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
};
async function refused(c: C, e: unknown, log: ReturnType<typeof logger>) {
  if (e instanceof SalesforceError) await log(e.code === "forbidden" ? "denied" : "error", e.message === OWN_RECORD ? OWN_RECORD : e.code);
  return handleSfError(c, e);
}
/** Health answers and files: refused for anyone without that role, and the try is logged. */
async function noHealth(c: C, e: unknown, log: ReturnType<typeof logger>) {
  if (!(e instanceof SalesforceError && e.code === "forbidden" && e.message !== OWN_RECORD)) return refused(c, e, log);
  await log("denied", "no_health_access");
  return c.json({ error: "no_health_access" }, 403);
}
/** Salesforce must answer for the application that was asked for. */
function same(a: string, b: string): void {
  if (a.slice(0, 15) !== b.slice(0, 15)) throw new SalesforceError("upstream", "answered for another record");
}

dogReview.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const log = logger(c, "k9.review", id);
  if (useMock(c.env, c.req.url)) {
    const m = mockDogReview(id);
    return m ? c.json(m) : c.json({ error: "not_found" }, 404);
  }
  const s = c.get("session");
  try {
    const d = cleanReview(await apex<unknown>(c.env, s, "GET", "/dog-review/one", { id }), s.instanceUrl);
    same(d.id, id);
    await log("ok");
    return c.json(d);
  } catch (e) {
    return refused(c, e, log);
  }
});

dogReview.get("/:id/health", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const log = logger(c, "k9.health", id);
  if (useMock(c.env, c.req.url)) {
    const m = mockDogHealth(id);
    if (m) await log("ok");
    return m ? c.json(m) : c.json({ error: "not_found" }, 404);
  }
  try {
    const d = cleanHealth(await apex<unknown>(c.env, c.get("session"), "GET", "/dog-review/health", { id }));
    same(d.id, id);
    await log("ok");
    return c.json(d);
  } catch (e) {
    return noHealth(c, e, log);
  }
});

dogReview.get("/:id/health-file/:file", async (c) => {
  const id = c.req.param("id"), file = c.req.param("file");
  if (!validId(c, id) || !DOC_ID.test(file)) return c.json({ error: "bad_request" }, 400);
  const log = logger(c, "k9.health", id);
  if (useMock(c.env, c.req.url)) return c.json({ error: "not_found" }, 404); // the sample files are only names
  const s = c.get("session");
  try {
    const o = obj(await apex<unknown>(c.env, s, "GET", "/dog-review/health-file", { id, file }));
    same(idOf(o.id) ?? "", id);
    same(idOf(o.file) ?? "", file);
    await log("ok", "file"); // never which one
    return c.redirect(fileUrl(file, s.instanceUrl), 302);
  } catch (e) {
    return noHealth(c, e, log);
  }
});

dogReview.post("/references/:id/contacts", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !["on", "method", "outcome", "note"].includes(k))) return c.json({ error: "bad_request" }, 400);
  const method = CONTACT_METHODS.find((m) => m === b.method), outcome = OUTCOME_LIST.find((o) => o === b.outcome);
  if (!method || !outcome || (b.note !== undefined && typeof b.note !== "string")) return c.json({ error: "bad_request" }, 400);
  const today = etToday(), first = new Date(Date.parse(`${today}T12:00:00Z`) - CONTACT_DAYS_BACK * 86_400_000).toISOString().slice(0, 10);
  if (!isDay(b.on) || b.on > today || b.on < first) return c.json({ error: "bad_contact_day" }, 400);
  if (typeof b.note === "string" && b.note.length > CONTACT_NOTE_MAX) return c.json({ error: "note_too_long" }, 400);
  const note = text(b.note, CONTACT_NOTE_MAX) ?? "";
  if (outcome === NEEDS_NOTE && !note) return c.json({ error: "note_needed" }, 400);
  const log = logger(c, "k9.reference", id);
  const entry = { on: b.on, method, outcome, note };
  if (useMock(c.env, c.req.url)) {
    const m = mockDogContact(id, entry);
    if (m) await log("ok");
    return m ? c.json(m) : c.json({ error: "not_found" }, 404);
  }
  const s = c.get("session");
  try {
    const d = cleanReview(await apex<unknown>(c.env, s, "POST", "/dog-review/contact", undefined, { referenceId: id, ...entry }), s.instanceUrl);
    await log("ok");
    return c.json(d);
  } catch (e) {
    return refused(c, e, log);
  }
});
