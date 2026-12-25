// A Resiliency participant's primary care doctor (/api/doctor; Seth, Dec 24 2026: their "primary care provider, contact information"
// stored on their profile, "and a way for us to send emails or phone numbers to that person from their profile").
//
//   GET  /:person          the doctor, and every email and call to them
//   POST /:person          {name, clinic, phone, email, permission}: save the details
//   POST /:person/remove   {}: take the details off; the history stays
//   POST /:person/email    {text, key}: write to the doctor
//   POST /:person/call     {result, note}: log a call
//
// Runs as the signed-in staff member through WCF_AppDoctor, which decides who may: the Resiliency track and leadership, never about
// themselves. As in worker/reach.ts, Salesforce keeps an email first, then it goes out, then what became of it is saved, so the
// same press never sends twice. The address is the one Salesforce has, never one from the request.
//
// The signed permission is handled outside the app (Seth): a missing tick is a reminder on the page, not a stop here.
// The activity log gets whose record and the step: never the doctor, the address, the words or a note. Never an agent tool.

import { Hono } from "hono";
import { DOCTOR_LIMITS, DOCTOR_NOTE_MAX, DOCTOR_STATES, DOCTOR_TEXT_MAX, isDoctorCall, type DoctorCall, type DoctorContact, type DoctorInput, type DoctorPanelData, type DoctorSent, type DoctorState } from "../src/lib/doctor";
import { isPhone } from "../src/lib/dog-tag";
import { CONTACT_EMAIL } from "../src/legal/links";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { deliver } from "./mail";
import { cleanEmail } from "./member-store";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const doctor = new Hono<{ Bindings: Env; Variables: Vars }>();
doctor.use("*", requireSession);

/** Why Salesforce said no, passed on so the page can say it. */
const REFUSED = ["do_not_contact", "no_email", "no_doctor", "too_many"];

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const text = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const typed = (x: string) => x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim();
const only = (b: Record<string, unknown>, keys: string[]) => Object.keys(b).every((k) => keys.includes(k));
const isState = (x: unknown): x is DoctorState => typeof x === "string" && Object.hasOwn(DOCTOR_STATES, x);
const isPerson = (c: C, id: string) => validId(c, id) && id.startsWith("003");

const CALLED: Record<DoctorCall, DoctorState> = { reached: "Reached", voicemail: "Voicemail", no_answer: "No answer" };

/** Field by field, and only for the person asked about. */
function shape(raw: unknown, person: string): DoctorPanelData {
  const r = obj(raw), d = r.doctor === null || r.doctor === undefined ? null : obj(r.doctor);
  if (typeof r.personId !== "string" || r.personId.slice(0, 15) !== person.slice(0, 15)) throw new SalesforceError("upstream", "doctor answer did not match");
  return {
    personName: text(r.personName, 120) ?? "this person", stop: r.stop !== false,
    doctor: d && {
      name: text(d.name, DOCTOR_LIMITS.name), clinic: text(d.clinic, DOCTOR_LIMITS.clinic), phone: text(d.phone, DOCTOR_LIMITS.phone), email: text(d.email, DOCTOR_LIMITS.email),
      permission: d.permission === true, permissionOn: text(d.permissionOn, 10), by: text(d.by, 80), on: text(d.on, 40),
    },
    history: (Array.isArray(r.history) ? r.history : []).slice(0, 100).map(obj).flatMap((h): DoctorContact[] =>
      typeof h.id === "string" && isState(h.state) ? [{ id: h.id, state: h.state, text: text(h.text, DOCTOR_TEXT_MAX), doctor: text(h.doctor, 120), on: text(h.on, 40), by: text(h.by, 80) }] : []),
  };
}

/** The details as the page sent them, or what is wrong with them. */
export function cleanDoctor(b: Record<string, unknown> | null): DoctorInput | "bad_request" | "need_who" | "need_way" | "bad_phone" | "bad_email" {
  if (!b || !only(b, ["name", "clinic", "phone", "email", "permission"]) || typeof b.permission !== "boolean") return "bad_request";
  const v: Record<keyof typeof DOCTOR_LIMITS, string | null> = { name: null, clinic: null, phone: null, email: null };
  for (const k of ["name", "clinic", "phone", "email"] as const) {
    const x = b[k] ?? "";
    if (typeof x !== "string" || x.length > DOCTOR_LIMITS[k]) return "bad_request";
    v[k] = typed(x).replace(/\s+/g, " ") || null;
  }
  if (!v.name && !v.clinic) return "need_who";
  if (!v.phone && !v.email) return "need_way";
  if (v.phone && !isPhone(v.phone)) return "bad_phone";
  if (v.email && !(v.email = cleanEmail(v.email))) return "bad_email";
  return { ...v, permission: b.permission };
}

const note = (c: C, step: string, person: string, outcome: "ok" | "denied" | "error", detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `doctor.${step}`, recordId: person, outcome, detail });
};
async function trouble(c: C, step: string, person: string, e: unknown) {
  await note(c, step, person, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
  if (e instanceof SalesforceError && e.apexCode && REFUSED.includes(e.apexCode)) return c.json({ error: e.apexCode }, 409);
  return handleSfError(c, e);
}
const post = (c: C, step: string, body: unknown) => apex<unknown>(c.env, c.get("session"), "POST", `/doctor/${step}`, undefined, body);

doctor.get("/:person", async (c) => {
  const person = c.req.param("person");
  if (!isPerson(c, person) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shape(mock(c) ? samplePanel(person) : await apex<unknown>(c.env, c.get("session"), "GET", "/doctor/of", { id: person }), person));
  } catch (e) {
    return handleSfError(c, e);
  }
});

doctor.post("/:person", requireAppWrite, async (c) => {
  const person = c.req.param("person"), v = cleanDoctor(await jsonObject(c));
  if (!isPerson(c, person)) return c.json({ error: "bad_request" }, 400);
  if (typeof v === "string") return c.json({ error: v }, 400);
  try {
    const d = shape(mock(c) ? sampleSave(person, v) : await post(c, "save", { person, ...v }), person);
    await note(c, "save", person, "ok");
    return c.json(d);
  } catch (e) {
    return trouble(c, "save", person, e);
  }
});

doctor.post("/:person/remove", requireAppWrite, async (c) => {
  const person = c.req.param("person"), b = await jsonObject(c);
  if (!isPerson(c, person) || !b || Object.keys(b).length > 0) return c.json({ error: "bad_request" }, 400);
  try {
    const d = shape(mock(c) ? sampleSave(person, null) : await post(c, "remove", { person }), person);
    await note(c, "remove", person, "ok");
    return c.json(d);
  } catch (e) {
    return trouble(c, "remove", person, e);
  }
});

doctor.post("/:person/call", requireAppWrite, async (c) => {
  const person = c.req.param("person"), b = await jsonObject(c), raw = b?.note ?? "";
  if (!isPerson(c, person) || !b || !only(b, ["result", "note"]) || !isDoctorCall(b.result) || typeof raw !== "string") return c.json({ error: "bad_request" }, 400);
  const said = typed(raw), result = b.result, key = saveKey(c);
  if (said.length > DOCTOR_NOTE_MAX) return c.json({ error: "call_note_too_long" }, 400);
  try {
    const d = shape(mock(c) ? sampleOnce(`doctor:${person}`, key, () => sampleLog(person, CALLED[result], said || null))
      : await post(c, "call", { person, result, note: said || null, key }), person);
    await note(c, "call", person, "ok", result);
    return c.json(d);
  } catch (e) {
    return trouble(c, "call", person, e);
  }
});

doctor.post("/:person/email", requireAppWrite, async (c) => {
  const person = c.req.param("person"), b = await jsonObject(c);
  if (!isPerson(c, person) || !b || !only(b, ["text", "key"]) || typeof b.text !== "string" || typeof b.key !== "string" || !/^[A-Za-z0-9-]{16,40}$/.test(b.key)) return c.json({ error: "bad_request" }, 400);
  const words = typed(b.text), key = b.key;
  if (!words) return c.json({ error: "empty" }, 400);
  if (words.length > DOCTOR_TEXT_MAX) return c.json({ error: "message_too_long" }, 400);
  try {
    const m = obj(mock(c) ? sampleStart(person, key) : await post(c, "start", { person, text: words, key }));
    if (typeof m.personId !== "string" || m.personId.slice(0, 15) !== person.slice(0, 15) || typeof m.message !== "string") throw new SalesforceError("upstream", "doctor email answer did not match");
    if (m.fresh !== true) {
      // The same press again. Whether an unfinished one went out can't be known, so it is never sent a second time.
      if (m.state !== "Sent" && m.state !== "Held") return c.json({ error: "unsure" }, 409);
      return c.json({ state: m.state === "Held" ? "held" : "sent", panel: null } satisfies DoctorSent);
    }
    const to = cleanEmail(m.email);
    const went = to ? await deliver(c.env, "doctor", to, email(text(m.name, DOCTOR_LIMITS.name), words)) : "failed";
    const result = went === "outbox" ? "held" : went;
    const panel = await done(c, person, m.message, key, result, words);
    if (result === "failed") {
      await note(c, "email", person, "error", "not sent");
      return c.json({ error: "email_failed" }, 502);
    }
    await note(c, "email", person, "ok", [result === "held" && "held", panel === null && "not logged"].filter(Boolean).join(", ") || undefined);
    return c.json({ state: result, panel } satisfies DoctorSent);
  } catch (e) {
    return trouble(c, "email", person, e);
  }
});

/** The words staff wrote, in WCF's plain layout. The subject never says whom or what it is about. */
function email(name: string | null, words: string) {
  return {
    subject: "A message from Warriors Choice Foundation", hello: name ? `Hello ${name},` : "Hello,", replyTo: CONTACT_EMAIL, lead: words,
    after: [`To answer, reply to this email or write to ${CONTACT_EMAIL}.`, "If this reached you by mistake, please tell us and delete it."],
  };
}

/** Saves what became of it. The email has gone by now, so trouble here is said (null) rather than thrown. */
async function done(c: C, person: string, message: string, key: string, result: "sent" | "held" | "failed", words: string): Promise<DoctorPanelData | null> {
  if (mock(c)) {
    if (result === "failed") { sampleKeys.delete(`${person}:${key}`); return null; }
    sampleKeys.set(`${person}:${key}`, result === "held" ? "Held" : "Sent");
    return shape(sampleLog(person, result === "held" ? "Held" : "Sent", words), person);
  }
  for (let tries = 0; tries < 2; tries++) {
    try {
      return shape(await post(c, "done", { message, result }), person);
    } catch (e) {
      console.error("doctor_done_failed", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    }
  }
  return null;
}

// ── sample data (localhost only) ─────────────────────────────────────────────

const NAMES: Record<string, string> = { "003SAMPLE0000001": "Jordan Reyes", "003SAMPLE0000002": "Dana Whitfield", "003SAMPLE0000003": "Marcus Bell", "003SAMPLE0000004": "Alicia Moreno", "003SAMPLE0000005": "Tom Okafor" };
const hoursAgo = (n: number) => new Date(Date.now() - n * 3600_000).toISOString();
type Kept = { doctor: DoctorPanelData["doctor"]; history: DoctorContact[] };
const start = (): Map<string, Kept> => new Map([
  ["003SAMPLE0000001", {
    doctor: { name: "Dr. Priya Sample", clinic: "Sample Family Medicine", phone: "(555) 010-0142", email: "office@sample-clinic.example", permission: true, permissionOn: hoursAgo(80).slice(0, 10), by: "Sample Coordinator", on: hoursAgo(80) },
    history: [{ id: "sample-1", state: "Voicemail", text: "Asked the front desk to call back.", doctor: "Dr. Priya Sample", on: hoursAgo(30), by: "Sample Coordinator" }],
  }],
  ["003SAMPLE0000003", { doctor: { name: null, clinic: "Sample VA Clinic", phone: "(555) 010-0177", email: "clinic@sample-va.example", permission: false, permissionOn: null, by: "Sample Staff", on: hoursAgo(50) }, history: [] }],
]);
let kept = start();
const sampleKeys = new Map<string, string>();
export function resetSampleDoctors() { kept = start(); sampleKeys.clear(); }
const sampleOf = (person: string): Kept => kept.get(person) ?? { doctor: null, history: [] };
const samplePanel = (person: string) => ({ personId: person, personName: NAMES[person] ?? "Sample Person", stop: false, ...sampleOf(person) });
function sampleSave(person: string, v: DoctorInput | null) {
  const was = sampleOf(person);
  const on = v?.permission ? (was.doctor?.permission ? was.doctor.permissionOn : hoursAgo(0).slice(0, 10)) : null;
  kept.set(person, { ...was, doctor: v && { ...v, permissionOn: on, by: "Sample Staff", on: hoursAgo(0) } });
  return samplePanel(person);
}
function sampleLog(person: string, state: DoctorState, words: string | null) {
  const was = sampleOf(person);
  kept.set(person, { ...was, history: [{ id: `sample-${crypto.randomUUID()}`, state, text: words, doctor: was.doctor?.name ?? was.doctor?.clinic ?? null, on: hoursAgo(0), by: "Sample Staff" }, ...was.history] });
  return samplePanel(person);
}
function sampleStart(person: string, key: string) {
  const d = sampleOf(person).doctor, had = sampleKeys.get(`${person}:${key}`);
  if (!d?.email) throw new SalesforceError("upstream", "no email", "no_email");
  if (!had) sampleKeys.set(`${person}:${key}`, "Sending");
  return { personId: person, message: "sample", state: had ?? "Sending", fresh: !had, email: d.email, name: d.name };
}
