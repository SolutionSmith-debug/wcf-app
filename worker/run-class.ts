// Running a Resiliency class (/api/run-class; Seth, Dec 23 2026: the instructor who holds the meetings "can quickly and
// easily set up the Zoom, edit their uploaded slides for each week, all that").
//
//   GET  /[?cohort=<class>]        one class: its seven nights, where its Zoom stands, and each week's slides at a glance
//   POST /zoom    {cohort}         set up the class's Zoom meeting, or give everyone still without a link theirs
//   POST /start   {cohort}         a fresh link that opens tonight's meeting as its host
//   POST /room    {cohort}         the same, to open inside the app (class-call.ts; off unless ZOOM_IN_APP is "1")
//   GET  /slides/:week[?version=]  one week's slides, with speaker notes, and its earlier saves
//   POST /slides/:week             {base, title, slides}: save them. base = the save they were changed from
//   POST /picture/:week            a picture for a slide (a JPEG, already made smaller by the browser)
//   GET  /picture/:id              that picture
//
// Runs as the signed-in staff member through WCF_AppRunClass (the Class planning role). Zoom is called by Salesforce,
// never from here, so no Zoom key is in this app. The host link lets whoever holds it run the meeting: it is fetched only
// when "Start" is pressed on a class night, goes straight to Zoom, and is never logged or kept. Slides are WCF's course
// material: in Salesforce only. The log gets the class or the week and the step. Never an agent tool.

import { Hono } from "hono";
import { callOpen, roomFor } from "./class-call";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { cleanJpeg } from "./jpeg";
import { details, line, list, ymd } from "./member-events";
import { refusal } from "./next-class";
import { sampleBoard, sampleDeck, samplePicture, samplePictureSave, sampleSave, sampleStart, sampleZoom } from "./run-class-sample";
import { APEX_BASE, apex, apexFile, SalesforceError } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  DECK_MAX, DECK_TITLE_MAX, NOTES_MAX, PICTURE_MAX, PICTURE_SIDE, SLIDES_MAX, TEXT_MAX, TITLE_MAX, WEEKS, ZOOM_NEEDS,
  type Deck, type DeckInput, type DeckSave, type RunClass, type Slide,
} from "../src/lib/run-class";

export const runClass = new Hono<{ Bindings: Env; Variables: Vars }>();
runClass.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const count = (x: unknown, max: number): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max ? x : 0);
const SAMPLE = /^(a0Y|a0X|068)SAMPLE[0-9]{6,7}$/;
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && SAMPLE.test(x)));
const pictureIn = (x: unknown, sample: boolean): x is string => idIn(x, sample) && x.startsWith("068");
const weekIn = (x: string): number | null => (/^[1-7]$/.test(x) ? Number(x) : null);
const same = (a: string, b: string) => a.slice(0, 15) === b.slice(0, 15);

// ── shaping what comes back ──────────────────────────────────────────────────

export function shapeRunClass(raw: unknown): RunClass {
  const o = obj(raw), k = obj(o.cohort), z = obj(o.zoom), today = ymd(o.today);
  if (!today) throw new SalesforceError("upstream", "class answer without a day");
  const week = (x: Record<string, unknown>) => { const w = count(x.week, WEEKS); return w >= 1 ? w : null; };
  const nights = new Map(list(o.nights).flatMap((n) => { const w = week(n); return w ? [[w, n] as const] : []; }));
  const decks = new Map(list(o.decks).flatMap((d) => { const w = week(d); return w ? [[w, d] as const] : []; }));
  const weeks = Array.from({ length: WEEKS }, (_, i) => i + 1);
  return {
    asOf: line(o.asOf, 40), today,
    classes: list(o.classes).slice(0, 20).flatMap((c) => (idIn(c.id, true) ? [{ id: c.id, name: line(c.name, 80), status: line(c.status, 40) }] : [])),
    cohort: idIn(k.id, true) ? { id: k.id, name: line(k.name, 80), status: line(k.status, 40), dayTime: line(k.dayTime, 80) || null, minutes: count(k.minutes, 600) || null } : null,
    zoom: {
      meeting: typeof z.meeting === "string" && /^\d{9,12}$/.test(z.meeting) ? z.meeting : null, people: count(z.people, 500), linked: count(z.linked, 500),
      needs: ZOOM_NEEDS.filter((n) => Array.isArray(z.needs) && z.needs.includes(n)),
    },
    nights: weeks.map((w) => { const n = nights.get(w) ?? {}; return { week: w, date: ymd(n.date), at: iso(n.at), opens: iso(n.opens), closes: iso(n.closes) }; }),
    decks: weeks.map((w) => { const d = decks.get(w) ?? {}; return { week: w, title: line(d.title, DECK_TITLE_MAX), slides: count(d.slides, SLIDES_MAX), savedOn: iso(d.savedOn) }; }),
  };
}

const slideOut = (s: Record<string, unknown>): Slide => ({
  title: line(s.title, TITLE_MAX), text: lines(s.text, TEXT_MAX), notes: details(s.notes, NOTES_MAX) ?? "", picture: pictureIn(s.picture, true) ? s.picture : null,
  whole: s.whole === true && pictureIn(s.picture, true), hidden: s.hidden === true,
});
/** Words over several lines. The spaces a line starts with mean something here, so they stay. */
function lines(x: unknown, max: number): string {
  return typeof x === "string" ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "").slice(0, max) : "";
}
export function shapeDeck(raw: unknown, week: number): Deck {
  const o = obj(raw);
  if (o.week !== week) throw new SalesforceError("upstream", "slides were for another week");
  let slides: unknown = o.slides;
  if (typeof slides === "string") try { slides = JSON.parse(slides) as unknown; } catch { throw new SalesforceError("upstream", "slides could not be read"); }
  const save = (s: Record<string, unknown>): DeckSave[] => (idIn(s.id, true) ? [{ id: s.id, on: iso(s.on), by: line(s.by, 80) || null, slides: count(s.slides, SLIDES_MAX) }] : []);
  return {
    week, title: line(o.title, DECK_TITLE_MAX), version: idIn(o.version, true) ? o.version : null, savedOn: iso(o.savedOn), by: line(o.by, 80) || null,
    slides: list(slides).slice(0, SLIDES_MAX).map(slideOut), earlier: list(o.earlier).slice(0, 30).flatMap(save),
  };
}

// ── checking what comes in ───────────────────────────────────────────────────

const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
/** The slides as the page sent them, or why not. Nothing is cut short quietly: too long is refused. */
export function cleanDeck(b: Record<string, unknown> | null, sample: boolean): DeckInput | "bad_request" | "too_long" {
  if (!only(b, ["base", "title", "slides"]) || (b.base !== null && !idIn(b.base, sample)) || typeof b.title !== "string" || !Array.isArray(b.slides)) return "bad_request";
  if (b.title.length > DECK_TITLE_MAX || b.slides.length > SLIDES_MAX) return "too_long";
  const slides: Slide[] = [];
  for (const raw of b.slides as unknown[]) {
    const s = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    // A page opened before "whole" was added doesn't send it.
    if (!s || !only({ whole: false, ...s }, ["title", "text", "notes", "picture", "whole", "hidden"]) || (s.whole !== undefined && typeof s.whole !== "boolean") || typeof s.title !== "string" || typeof s.text !== "string" || typeof s.notes !== "string"
      || typeof s.hidden !== "boolean" || (s.picture !== null && !pictureIn(s.picture, sample))) return "bad_request";
    if (s.title.length > TITLE_MAX || s.text.length > TEXT_MAX || s.notes.length > NOTES_MAX) return "too_long";
    slides.push(slideOut(s));
  }
  return JSON.stringify(slides).length > DECK_MAX ? "too_long" : { base: b.base, title: line(b.title, DECK_TITLE_MAX), slides };
}

/** Only Zoom's own address for starting a meeting is ever handed to the browser. */
export function hostLink(x: unknown): string | null {
  if (typeof x !== "string" || x.length > 4000) return null;
  try {
    const u = new URL(x);
    return u.protocol === "https:" && (u.hostname === "zoom.us" || u.hostname.endsWith(".zoom.us")) && !u.port && !u.username && !u.password && u.pathname.startsWith("/s/") ? u.href : null;
  } catch {
    return null;
  }
}

// ── routes ───────────────────────────────────────────────────────────────────

const REFUSED = ["changed", "not_tonight", "no_meeting", "zoom_missing", "zoom_down", "not_ready", "already", "busy", "class_over"];

/** One step that changes something or opens the meeting: logged either way, never with what was written or the link. Battle buddies use it too. */
export async function step(c: C, action: string, what: { record?: string; detail?: string }, go: () => Promise<Response>, refused = REFUSED): Promise<Response> {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", why?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: what.record, outcome, detail: [what.detail, why].filter(Boolean).join(": ") || undefined });
  try {
    const r = await go();
    await log("ok");
    return r;
  } catch (e) {
    const no = refusal(e, refused);
    await log(no || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", no ?? (e instanceof SalesforceError ? e.code : "error"));
    return no ? c.json({ error: no }, 409) : handleSfError(c, e);
  }
}
const sf = (c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown, ms?: number) =>
  apex<unknown>(c.env, c.get("session"), method, `/run-class${path}`, query, body, APEX_BASE, ms);
/** Salesforce waits for Zoom before it answers these two. */
const ZOOM_MS = 40_000;

runClass.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("cohort");
  if ([...q.keys()].some((k) => k !== "cohort") || (id !== null && !idIn(id, mock(c)))) return c.json({ error: "bad_request" }, 400);
  try {
    const d = shapeRunClass(mock(c) ? sampleBoard(id) : await sf(c, "GET", "/class", id ? { id } : undefined));
    if (id && (!d.cohort || !same(d.cohort.id, id))) throw new SalesforceError("upstream", "answer was for another class");
    return c.json({ ...d, ...(callOpen(c.env) ? { callOpen: true } : {}) });
  } catch (e) {
    return handleSfError(c, e);
  }
});

const cohortOf = async (c: C): Promise<string | null> => { const b = await jsonObject(c); return only(b, ["cohort"]) && idIn(b.cohort, mock(c)) ? b.cohort : null; };

runClass.post("/zoom", requireAppWrite, async (c) => {
  const id = await cohortOf(c);
  if (!id) return c.json({ error: "bad_request" }, 400);
  return step(c, "run_class.zoom", { record: id }, async () => {
    if (mock(c)) sampleZoom(id); else await sf(c, "POST", "/zoom", undefined, { cohort: id });
    return c.json({ ok: true });
  });
});

runClass.post("/start", requireAppWrite, async (c) => {
  const id = await cohortOf(c);
  if (!id) return c.json({ error: "bad_request" }, 400);
  return step(c, "run_class.start", { record: id }, async () => {
    const url = hostLink(obj(mock(c) ? sampleStart(id) : await sf(c, "POST", "/start", undefined, { cohort: id }, ZOOM_MS)).url);
    if (!url) throw new SalesforceError("upstream", "no host link");
    return c.json({ url });
  });
});

/** The same, to open inside the app beside the slides (class-call.ts): the host's own key goes to their browser for this call and is never kept or logged. */
runClass.post("/room", requireAppWrite, async (c) => {
  if (!callOpen(c.env)) return c.json({ error: "not_connected" }, 503);
  const id = await cohortOf(c);
  if (!id) return c.json({ error: "bad_request" }, 400);
  return step(c, "run_class.start", { record: id, detail: "in the app" }, async () => {
    const said = obj(mock(c) ? sampleStart(id) : await sf(c, "POST", "/start", undefined, { cohort: id }, ZOOM_MS)), url = hostLink(said.url);
    // Zoom's host link leaves the meeting's passcode out, and its screen asks for one even with the host's key (Dec 31 2026).
    const pass = typeof said.pass === "string" && /^[\x21-\x7e]{1,64}$/.test(said.pass) ? said.pass : "";
    const room = url && await roomFor(c.env, url, "host", { name: c.get("session").displayName, email: "" }, pass);
    if (!room) throw new SalesforceError("upstream", "no host link");
    return c.json(room);
  });
});

runClass.get("/slides/:week", async (c) => {
  const week = weekIn(c.req.param("week")), q = new URL(c.req.url).searchParams, version = q.get("version");
  if (!week || [...q.keys()].some((k) => k !== "version") || (version !== null && !idIn(version, mock(c)))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeDeck(mock(c) ? sampleDeck(week, version) : await sf(c, "GET", "/slides", { week: String(week), ...(version ? { version } : {}) }), week));
  } catch (e) {
    return handleSfError(c, e);
  }
});

runClass.post("/slides/:week", requireAppWrite, async (c) => {
  const week = weekIn(c.req.param("week"));
  const v = week ? cleanDeck(await jsonObject(c), mock(c)) : "bad_request";
  if (!week || typeof v === "string") return c.json({ error: v }, 400);
  return step(c, "class_slides.save", { detail: `week ${week}` }, async () => {
    const body = { week, base: v.base, title: v.title, count: v.slides.length, slides: JSON.stringify(v.slides) };
    return c.json(shapeDeck(mock(c) ? sampleSave(week, v, c.get("session").displayName) : await sf(c, "POST", "/slides", undefined, body), week));
  });
});

runClass.post("/picture/:week", requireAppWrite, async (c) => {
  const week = weekIn(c.req.param("week"));
  if (!week) return c.json({ error: "bad_request" }, 400);
  if ((c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase() !== "image/jpeg") return c.json({ error: "bad_file" }, 400);
  if (Number(c.req.header("Content-Length") ?? 0) > PICTURE_MAX) return c.json({ error: "too_big" }, 413);
  const raw = new Uint8Array(await c.req.arrayBuffer());
  if (raw.length > PICTURE_MAX) return c.json({ error: "too_big" }, 413);
  const jpeg = cleanJpeg(raw);
  if (!jpeg || jpeg.width > PICTURE_SIDE || jpeg.height > PICTURE_SIDE) return c.json({ error: "bad_file" }, 400);
  return step(c, "class_slides.picture", { detail: `week ${week}` }, async () => {
    const r = obj(mock(c) ? samplePictureSave(jpeg.bytes) : await (await apexFile(c.env, c.get("session"), "POST", "/run-class/picture", { week: String(week) }, APEX_BASE, jpeg.bytes)).json());
    if (!pictureIn(r.id, mock(c))) throw new SalesforceError("upstream", "picture not saved");
    return c.json({ id: r.id });
  });
});

/** The picture as Salesforce holds it, taken apart again before anyone sees it. */
runClass.get("/picture/:id", async (c) => {
  const id = c.req.param("id");
  if (!pictureIn(id, mock(c)) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const raw = mock(c) ? samplePicture(id) : new Uint8Array(await (await apexFile(c.env, c.get("session"), "GET", "/run-class/picture", { id }, APEX_BASE)).arrayBuffer());
    const bytes = raw && raw.length <= PICTURE_MAX ? cleanJpeg(raw)?.bytes : null;
    if (!bytes) return c.json({ error: "not_found" }, 404);
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="slide.jpg"', "Content-Length": String(bytes.length) } });
  } catch (e) {
    return handleSfError(c, e);
  }
});
