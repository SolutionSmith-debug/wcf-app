// Documents that staff add and change, for one dog or for a program (/api/documents; Seth, Dec 31 2026: "Add and edit documents from the
// back office side for dogs and other programs", "Sync docs in salesforce for dogs").
//
//   GET  /:place                     a program's documents (resiliency, k9, community), every dog's (dogs), or one dog's (its Id), with
//                                    the shots and vet visits Salesforce has for it
//   GET  /:place/file/:doc/:version? the file itself; without a version, the newest
//   POST /:place/add                 a form: the file, with name, kind, on, until, note (X-WCF-Save: the key of this press)
//   POST /:place/newer               a form: the file, with doc and seen. Earlier versions stay
//   POST /:place/save                {doc, seen, name, kind, on, until, note}
//   POST /:place/off, /back          {doc}: taken off, and put back. The file itself is never deleted here
//
// Each document is a Salesforce File and the app keeps no copy, so a dog's documents are the same here and in Salesforce. Runs as the
// signed-in staff member through the Apex class WCF_AppDocuments, which decides who may see and change what. A file is known by its first
// bytes, never by its name; one with macros is refused, and where a photo was taken is left out. The activity log gets the step and the
// document: never its name, its kind or a note. Never an agent tool.

import { Hono } from "hono";
import { DOC_NAME_MAX, DOC_NOTE_MAX, FILE_TYPES, MAX_FILE, isDocTab, kindsFor, type DocDetails, type DocList, type DocVersion, type DogRecord, type FileType, type StaffDoc } from "../src/lib/documents";
import { useMock } from "./data";
import { sampleDocuments, sampleDocumentChange, sampleDocumentFile } from "./documents-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { docUrl } from "./handler-staff";
import { cleanJpeg } from "./jpeg";
import { fileHeaders, sniff } from "./media";
import { line, list, ymd } from "./member-events";
import { cleanPng } from "./png";
import { SalesforceError, apex, apexFile } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const DOCS_BASE = "/services/apexrest/wcfappdocs/v1";
export const documents = new Hono<{ Bindings: Env; Variables: Vars }>();
documents.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SAMPLE_FILE = /^06[89]SAMPLE[0-9]{7}$/;
const docId = (c: C, x: unknown): string | null => (typeof x === "string" && ((isSfId(x) && x.startsWith("069")) || (mock(c) && SAMPLE_FILE.test(x))) ? x : null);
const versionId = (c: C, x: unknown): string | null => (typeof x === "string" && ((isSfId(x) && x.startsWith("068")) || (mock(c) && SAMPLE_FILE.test(x))) ? x : null);
/** Where a document belongs: a tab of the Documents page, or one dog. */
function placeOf(c: C): string | null {
  const p = c.req.param("place") ?? "";
  return isDocTab(p) || isSfId(p) || (mock(c) && isSampleId(p)) ? p : null;
}

// ── Salesforce's answer ──────────────────────────────────────────────────────

const words = (x: unknown, max: number): string | null => line(x, max) || null;
const moment = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) ? x : null);
const fileId = (x: unknown, start: "068" | "069"): string | null => (typeof x === "string" && x.startsWith(start) && (isSfId(x) || SAMPLE_FILE.test(x)) ? x : null);
const recordId = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);

function version(o: Record<string, unknown>): DocVersion | null {
  const id = fileId(o.version, "068");
  if (!id) return null;
  return {
    version: id, type: typeof o.type === "string" && /^[a-z0-9]{1,12}$/.test(o.type) ? o.type : null, size: typeof o.size === "number" && Number.isFinite(o.size) && o.size >= 0 ? Math.round(o.size) : null,
    addedAt: moment(o.addedAt), addedBy: words(o.addedBy, 121),
  };
}
function shapeDoc(o: Record<string, unknown>, instanceUrl: string): StaffDoc | null {
  const doc = fileId(o.doc, "069"), v = version(o);
  if (!doc || !v || typeof o.seen !== "string" || !/^[0-9a-f]{24}$/.test(o.seen)) return null;
  return {
    ...v, doc, name: words(o.name, DOC_NAME_MAX) ?? "No name", dogId: recordId(o.dogId), dogName: words(o.dogName, 80), under: words(o.under, 40), kind: words(o.kind, 60), on: ymd(o.on), until: ymd(o.until),
    note: words(o.note, DOC_NOTE_MAX), earlier: list(o.earlier).flatMap((e) => version(e) ?? []), seen: o.seen, offAt: moment(o.offAt), offBy: words(o.offBy, 121), fileUrl: docUrl(doc, instanceUrl),
  };
}
const shapeRecords = (x: unknown): DogRecord[] | null => (Array.isArray(x) ? list(x).flatMap((r) => { const id = recordId(r.id); return id ? [{ id, what: words(r.what, 255), on: ymd(r.on), due: ymd(r.due) }] : []; }) : null);

export function shapeDocuments(raw: unknown, place: string, instanceUrl: string): DocList {
  const o = obj(raw);
  // Never a list of something else than what was asked for.
  if (typeof o.place !== "string" || o.place.slice(0, 15) !== place.slice(0, 15)) throw new SalesforceError("upstream", "documents answer did not match");
  const docs = (x: unknown) => list(x).slice(0, 5000).flatMap((d) => shapeDoc(d, instanceUrl) ?? []).sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? "") || a.name.localeCompare(b.name));
  return { place, mayChange: o.mayChange === true, documents: docs(o.documents), off: docs(o.off), shots: shapeRecords(o.shots), visits: shapeRecords(o.visits) };
}

// ── what may come in ─────────────────────────────────────────────────────────

const real = (x: string): boolean => !!ymd(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`)) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x && x >= "1990-01-01" && x < "2100-01-01";
/** What staff said about it, or why not. */
export function cleanDetails(place: string, b: Record<string, unknown>): DocDetails | { error: "bad_request" | "bad_name" | "bad_date" } {
  const short = (x: unknown, max: number): string | null | undefined => (x === null || x === undefined ? null : typeof x === "string" && x.length <= max ? line(x, max) || null : undefined);
  const name = short(b.name, DOC_NAME_MAX), note = short(b.note, DOC_NOTE_MAX), kind = kindsFor(place).find((k) => k === b.kind);
  if (!name) return { error: "bad_name" };
  if (!kind || note === undefined) return { error: "bad_request" };
  const days = [b.on, b.until].map((d) => (d === null || d === undefined || d === "" ? null : typeof d === "string" && real(d) ? d : undefined));
  return days.includes(undefined) ? { error: "bad_date" } : { name, kind, on: days[0]!, until: days[1]!, note };
}

/** What a file is, from what is in it. The endings only tell Word, Excel and PowerPoint apart, and each has to hold its own parts. */
export function fileKind(bytes: Uint8Array, fileName: string): FileType | null {
  const mime = sniff(bytes.subarray(0, 64)), plain = Object.entries(FILE_TYPES).find(([, t]) => t.mime === mime)?.[0];
  if (plain) return plain as FileType;
  const end = /\.(docx|xlsx|pptx)$/i.exec(fileName)?.[1].toLowerCase();
  if (!end || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) return null;
  // The names of the parts of a zip file are written in it as they are.
  const text = new TextDecoder("latin1").decode(bytes), part = { docx: "word/document", xlsx: "xl/workbook", pptx: "ppt/presentation" }[end]!;
  return text.includes("[Content_Types].xml") && text.includes(part) && !/vbaProject|macrosheets\//i.test(text) ? (end as FileType) : null;
}

interface Sent { fields: Record<string, unknown>; bytes: Uint8Array; type: FileType }
/** A form with one file, checked. */
async function readForm(c: C, names: string[]): Promise<Sent | { error: string; status: 400 | 413 }> {
  const no = (error: string, status: 400 | 413 = 400) => ({ error, status }), len = Number(c.req.header("Content-Length"));
  if (!Number.isFinite(len) || len <= 0 || !(c.req.header("Content-Type") ?? "").startsWith("multipart/form-data")) return no("bad_request");
  if (len > MAX_FILE + 64_000) return no("too_big", 413);
  let form: FormData;
  try {
    form = await c.req.raw.formData();
  } catch {
    return no("bad_request");
  }
  const fields: Record<string, unknown> = {};
  let file: File | null = null;
  for (const [k, v] of form.entries() as Iterable<[string, File | string]>) {
    if (k === "file" && typeof v !== "string" && !file) file = v;
    else if (typeof v === "string" && names.includes(k) && !Object.hasOwn(fields, k)) fields[k] = v;
    else return no("bad_request");
  }
  if (!file || file.size === 0) return no("no_file");
  if (file.size > MAX_FILE) return no("too_big", 413);
  let bytes = new Uint8Array(await file.arrayBuffer());
  const type = fileKind(bytes, file.name);
  if (type === "jpg" || type === "png") {
    const clean = type === "jpg" ? cleanJpeg(bytes) : cleanPng(bytes);
    if (!clean) return no("bad_file");
    bytes = new Uint8Array(clean.bytes);
  }
  return type ? { fields, bytes, type } : no("bad_file");
}

// ── routes ───────────────────────────────────────────────────────────────────

const bad = (c: C, error = "bad_request") => c.json({ error }, 400);
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS: Record<string, string> = { changed: "doc_changed", elsewhere: "doc_elsewhere", bad_name: "bad_name", bad_date: "bad_date", too_big: "too_big", no_file: "no_file", bad_file: "bad_file" };

documents.get("/:place", async (c) => {
  const place = placeOf(c);
  if (!place || c.req.url.includes("?")) return bad(c);
  try {
    const s = c.get("session");
    return c.json(shapeDocuments(mock(c) ? sampleDocuments(place) : await apex<unknown>(c.env, s, "GET", isDocTab(place) ? "/list" : "/dog", { place }, undefined, DOCS_BASE), place, s.instanceUrl));
  } catch (e) {
    return handleSfError(c, e);
  }
});

documents.get("/:place/file/:doc/:version?", async (c) => {
  const place = placeOf(c), doc = docId(c, c.req.param("doc")), v = c.req.param("version"), which = v === undefined ? undefined : versionId(c, v);
  if (!place || place === "dogs" || !doc || which === null || c.req.url.includes("?")) return bad(c);
  // Something the app doesn't open, or too big to pass through: on to the same file in Salesforce.
  const there = () => { const url = docUrl(doc, c.get("session").instanceUrl); return url ? c.redirect(url, 302) : c.json({ error: "opens_in_salesforce" }, 415); };
  try {
    let bytes: Uint8Array, name: string, end: string;
    if (mock(c)) ({ bytes, name, type: end } = sampleDocumentFile(place, doc, which));
    else {
      const res = await apexFile(c.env, c.get("session"), "GET", "/file", { place, doc, ...(which ? { version: which } : {}) }, DOCS_BASE);
      if (res.headers.get("X-WCF-Contact")?.slice(0, 15) !== doc.slice(0, 15)) {
        await res.body?.cancel();
        throw new SalesforceError("upstream", "file answer did not match");
      }
      bytes = new Uint8Array(await res.arrayBuffer());
      name = titleIn(res.headers.get("X-WCF-Name"));
      end = res.headers.get("X-WCF-Type") ?? "";
    }
    const type = fileKind(bytes, `x.${end}`);
    return type ? new Response(new Uint8Array(bytes), { headers: fileHeaders(FILE_TYPES[type].mime, name) }) : there();
  } catch (e) {
    if (e instanceof SalesforceError && e.apexCode === "too_big") return there();
    return handleSfError(c, e);
  }
});
/** The document's name as a header carries it. */
function titleIn(x: string | null): string {
  try {
    return line(decodeURIComponent((x ?? "").replace(/\+/g, " ")), 100) || "document";
  } catch {
    return "document";
  }
}

type Step = "add" | "newer" | "save" | "off" | "back";
/** One change in Salesforce, as this person. The answer is the whole list again. */
async function change(c: C, step: Step, place: string, doc: string | null, run: () => Promise<unknown>) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `document.${step}`, recordId, outcome, detail });
  try {
    const raw = await run(), answer = shapeDocuments(raw, place, s.instanceUrl);
    await log("ok", fileId(obj(raw).doc, "069") ?? doc);
    return c.json(answer);
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS[code];
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", doc, code);
    return why ? c.json({ error: why }, why.startsWith("doc_") ? 409 : 400) : handleSfError(c, e);
  }
}
const call = (c: C, step: Step, body: Record<string, unknown>) => (mock(c) ? sampleDocumentChange(step, body) : apex<unknown>(c.env, c.get("session"), "POST", `/${step}`, undefined, body, DOCS_BASE));
/** The details go beside the file, and nothing that is empty. */
const callFile = async (c: C, step: "add" | "newer", q: Record<string, string | null>, f: Sent): Promise<unknown> => {
  const query: Record<string, string> = { type: f.type };
  for (const [k, v] of Object.entries(q)) if (v) query[k] = v;
  return mock(c) ? sampleDocumentChange(step, query, f.bytes) : (await apexFile(c.env, c.get("session"), "POST", `/${step}`, query, DOCS_BASE, f.bytes)).json();
};
/** A document goes on one dog, or in a program. */
const onePlace = (c: C): string | null => { const p = placeOf(c); return p === "dogs" ? null : p; };
const seenIn = (x: unknown): string | null => (typeof x === "string" && /^[0-9a-f]{24}$/.test(x) ? x : null);

documents.post("/:place/add", requireAppWrite, async (c) => {
  const place = onePlace(c), key = saveKey(c);
  if (!place || !key) return bad(c);
  const f = await readForm(c, ["name", "kind", "on", "until", "note"]);
  if ("error" in f) return c.json({ error: f.error }, f.status);
  const d = cleanDetails(place, f.fields);
  return "error" in d ? bad(c, d.error) : change(c, "add", place, null, () => callFile(c, "add", { place, key, ...d }, f));
});
documents.post("/:place/newer", requireAppWrite, async (c) => {
  const place = onePlace(c);
  if (!place) return bad(c);
  const f = await readForm(c, ["doc", "seen"]);
  if ("error" in f) return c.json({ error: f.error }, f.status);
  const doc = docId(c, f.fields.doc), seen = seenIn(f.fields.seen);
  return doc && seen ? change(c, "newer", place, doc, () => callFile(c, "newer", { place, doc, seen }, f)) : bad(c);
});
documents.post("/:place/save", requireAppWrite, async (c) => {
  const place = onePlace(c), b = await jsonObject(c), doc = docId(c, b?.doc), seen = seenIn(b?.seen);
  if (!place || !b || !doc || !seen || Object.keys(b).sort().join() !== "doc,kind,name,note,on,seen,until") return bad(c);
  const d = cleanDetails(place, b);
  return "error" in d ? bad(c, d.error) : change(c, "save", place, doc, () => call(c, "save", { place, doc, seen, ...d }));
});
for (const step of ["off", "back"] as const) {
  documents.post(`/:place/${step}`, requireAppWrite, async (c) => {
    const place = onePlace(c), b = await jsonObject(c), doc = docId(c, b?.doc);
    return place && b && doc && Object.keys(b).length === 1 ? change(c, step, place, doc, async () => call(c, step, { place, doc })) : bad(c);
  });
}
