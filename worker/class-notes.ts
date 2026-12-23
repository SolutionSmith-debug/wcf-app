// Facilitators' notes on how each person did in a class (/api/class-notes; Seth, Dec 23 2026: whoever runs a class "will be
// able to do notes at the end ... on different people").
//
//   GET  /:cohort         everyone in the class or who left it, with their notes from this class and earlier ones
//   POST /:cohort         {person, tookPart, text}: add a note
//   POST /:cohort/remove  {note}: take one off the app (Salesforce keeps it, marked Removed)
//
// Runs as the signed-in staff member through WCF_AppClassNotes (the Class staff role). Nobody sees or writes notes about
// themselves, and the person never sees one in the app. The activity log says whose record got a note or which one came
// off: never the words or the choice. Never an agent tool, no export.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { details, line, list, sampleDay, ymd } from "./member-events";
import { idIn } from "./next-class";
import { apex, SalesforceError } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { CLASS_NOTE_MAX, type ClassNote, type ClassNoteInput, type ClassNotePerson, type ClassNotes } from "../src/lib/class-plan";

export const classNotes = new Hono<{ Bindings: Env; Variables: Vars }>();
classNotes.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/g;

/** A note as the page sent it, or why not. Salesforce checks the choice against its own list. */
export function cleanClassNote(cohort: string, b: Record<string, unknown> | null, sample: boolean): ClassNoteInput | "bad_request" | "empty" {
  if (!b || Object.keys(b).some((k) => !["person", "tookPart", "text"].includes(k)) || !idIn(b.person, sample) || !b.person.startsWith("003")) return "bad_request";
  const part = b.tookPart ?? null, raw = b.text ?? "";
  if ((part !== null && (typeof part !== "string" || !part || part.length > 80)) || typeof raw !== "string") return "bad_request";
  const text = raw.replace(/\r\n?/g, "\n").replace(CONTROL, " ").trim();
  if (text.length > CLASS_NOTE_MAX) return "bad_request";
  return part === null && !text ? "empty" : { cohort, person: b.person, tookPart: part, text: text || null };
}

/** Field by field. Nothing about notes on the staff member's own row, whatever Salesforce sent. */
export function shapeClassNotes(raw: unknown, asked: string): ClassNotes {
  const o = obj(raw), k = obj(o.cohort);
  if (!idIn(k.id, true) || k.id.slice(0, 15) !== asked.slice(0, 15)) throw new SalesforceError("upstream", "class notes answer did not match");
  const note = (n: Record<string, unknown>): ClassNote | null => idIn(n.id, true)
    ? { id: n.id, tookPart: line(n.tookPart, 80) || null, text: details(n.text, CLASS_NOTE_MAX), here: n.here === true, cohort: line(n.cohort, 80) || null, on: ymd(n.on), by: line(n.by, 80) || null } : null;
  return {
    cohort: { id: k.id, name: line(k.name, 80), status: line(k.status, 40), start: ymd(k.start) },
    people: list(o.people).slice(0, 200).flatMap((p): ClassNotePerson[] => idIn(p.personId, true)
      ? [{ personId: p.personId, name: line(p.name, 120) || "Name not shared", left: p.left === true, own: p.own === true, notes: p.own === true ? [] : list(p.notes).slice(0, 100).map(note).filter((n) => n !== null) }] : []),
    choices: Array.isArray(o.choices) ? o.choices.slice(0, 20).map((x) => line(x, 80)).filter(Boolean) : [],
  };
}

classNotes.get("/:cohort", async (c) => {
  const id = c.req.param("cohort");
  if (!idIn(id, mock(c)) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeClassNotes(mock(c) ? sampleNotes(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/class-notes/list", { id }), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

async function write(c: C, cohort: string, step: "add" | "remove", record: string, body: unknown, sample: () => unknown) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `class_note.${step}`, recordId: record, outcome, detail });
  try {
    const d = shapeClassNotes(mock(c) ? sample() : await apex<unknown>(c.env, s, "POST", `/class-notes/${step}`, undefined, body), cohort);
    await log("ok");
    return c.json(d);
  } catch (e) {
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", e instanceof SalesforceError ? e.code : "error");
    return handleSfError(c, e);
  }
}
classNotes.post("/:cohort", requireAppWrite, async (c) => {
  const id = c.req.param("cohort");
  if (!idIn(id, mock(c))) return c.json({ error: "bad_request" }, 400);
  const v = cleanClassNote(id, await jsonObject(c), mock(c));
  return typeof v === "string" ? c.json({ error: v }, 400) : write(c, id, "add", v.person, v, () => sampleAdd(v));
});
classNotes.post("/:cohort/remove", requireAppWrite, async (c) => {
  const id = c.req.param("cohort"), b = await jsonObject(c), note = b?.note;
  if (!idIn(id, mock(c)) || !b || Object.keys(b).length !== 1 || !idIn(note, mock(c))) return c.json({ error: "bad_request" }, 400);
  return write(c, id, "remove", note, { cohort: id, note }, () => sampleRemove(id, note));
});

// ── sample data (localhost only) ─────────────────────────────────────────────

type SampleNote = ClassNote & { person: string; from: string };
const CHOICES = ["Took a strong part", "Took part", "Needs more support to take part"];
const CLASSES: Record<string, { name: string; status: string; start: number; people: [string, string, boolean?][] }> = {
  a0YSAMPLE000005: { name: "Cohort 5 (sample, in progress)", status: "Active", start: -16, people: [["003SAMPLE0000003", "Marcus Bell"], ["003SAMPLE0000005", "Tom Okafor"], ["003SAMPLE0000001", "Jordan Reyes"], ["003SAMPLE0000002", "Dana Whitfield"]] },
  a0YSAMPLE000003: { name: "Cohort 3", status: "Completed", start: -120, people: [["003SAMPLE0000004", "Alicia Moreno", true], ["003SAMPLE0000002", "Dana Whitfield"]] },
  a0YSAMPLE000004: { name: "Cohort 4 (January)", status: "Planned", start: 25, people: [["003SAMPLE0000001", "Jordan Reyes"]] },
};
let notes: SampleNote[] | null = null;
const store = (): SampleNote[] => (notes ??= [
  { id: "a0XSAMPLE0008001", person: "003SAMPLE0000002", from: "a0YSAMPLE000003", tookPart: CHOICES[0], text: "Spoke up early in every session and drew quieter people in. Would make a good peer helper.", here: false, cohort: null, on: sampleDay(-68), by: "Sample Coordinator" },
  { id: "a0XSAMPLE0008002", person: "003SAMPLE0000003", from: "a0YSAMPLE000005", tookPart: CHOICES[2], text: "Prefers the chat to speaking. Ask for a thought by name, and give a minute.", here: false, cohort: null, on: sampleDay(-2), by: "Sample Staff" },
]);
function sampleNotes(id: string): unknown {
  const k = CLASSES[id];
  if (!k) throw new SalesforceError("not_found", "not found");
  return {
    cohort: { id, name: k.name, status: k.status, start: sampleDay(k.start) }, choices: CHOICES,
    people: k.people.map(([personId, name, left]) => ({ personId, name, left: left === true, own: false, notes: store().filter((n) => n.person === personId).map((n) => ({ ...n, here: n.from === id, cohort: CLASSES[n.from].name })) })),
  };
}
function sampleAdd(v: ClassNoteInput): unknown {
  if (!CLASSES[v.cohort]?.people.some(([p]) => p === v.person)) throw new SalesforceError("not_found", "not found");
  store().unshift({ id: `a0XSAMPLE${String(8100 + store().length).padStart(7, "0")}`, person: v.person, from: v.cohort, tookPart: v.tookPart, text: v.text, here: true, cohort: null, on: sampleDay(0), by: "Sample Staff" });
  return sampleNotes(v.cohort);
}
function sampleRemove(cohort: string, note: string): unknown {
  if (!store().some((n) => n.id === note)) throw new SalesforceError("not_found", "not found");
  notes = store().filter((n) => n.id !== note);
  return sampleNotes(cohort);
}
