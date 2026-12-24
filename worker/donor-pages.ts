// The staff side of the two donor pages: /api/donor-pages/*. The page is "Donor pages" (Seth, Dec 23 2026: show donors
// "where the funds go and how we use them" and let them "sponsor specific dogs or events or things").
//
//   GET  /funds                        every report, drafts included
//   POST /funds                        a new one, or {id, version, ...} to change a draft
//   POST /funds/:id/publish            {version, approval}   donors read it from now on; approval says who approved the figures
//   POST /funds/:id/takedown | remove  {version}
//   GET  /sponsors                     every listing, and the dogs and events to choose from
//   POST /sponsors                     a new one, or {id, version, ...} to change one
//   POST /sponsors/:id/open | close    {version}
//   GET  /sponsors/:id/photo[?v=n]     its photo; POST puts a new one in its place (the body is the JPEG)
//   POST /sponsors/:id/photo/remove
//   …/media                            photos and videos of what the gifts pay for: donor-media.ts
//
// Finances > Use of funds reads the two lists too (Seth, Dec 23 2026: "that tracker built in for the super admin in the
// money management"). The Apex class WCF_AppDonorPages decides everything, as the signed-in person: only super admins and
// holders of the Donor pages role (permission set WCF_Donor_Pages) get an answer. It shows staff no donor: only totals.
//
// The activity log gets which report or listing was changed and how: never the words or the amounts. No AI agent tool
// reads or writes any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { formsReady, list, line, money, obj, shapeMedia, shapeReport, shapeWords, unreadable } from "./donor-data";
import { SampleStop, sampleFunds, sampleListingChange, samplePhoto, samplePhotoChange, sampleReportChange, sampleSponsors } from "./donor-pages-sample";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { cleanJpeg } from "./jpeg";
import { checkPhoto } from "./photo-data";
import { SalesforceError, apex, apexFile } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  FUND_MAX, KINDS, MEDIA_MAX, PARTS, isDay, isRefusal, isStopped, listingProblems, oneLine, prose, reportProblems,
  type FundPart, type ListingInput, type Refusal, type ReportInput, type StaffFunds, type StaffListing, type StaffReport, type StaffSponsors,
} from "../src/lib/donor-pages";
import { PHOTO_MAX_BYTES } from "../src/lib/photo";

export const donorPages = new Hono<{ Bindings: Env; Variables: Vars }>();
donorPages.use("*", requireSession, async (c, next) => {
  const u = new URL(c.req.url);
  // The picture's address takes a number, so a new picture isn't mistaken for the last one.
  if (u.search !== "" && !(u.pathname.endsWith("/photo") && /^\?v=\d{1,15}$/.test(u.search))) return c.json({ error: "bad_request" }, 400);
  await next();
});

export const BASE = "/services/apexrest/wcfdonorpages/v1";
const BODY_LIMIT = 40_000;

// ── shaping Salesforce's answers, field by field ─────────────────────────────

const iso = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(x) ? x : null);
export const isId = (x: unknown): x is string => typeof x === "string" && isSfId(x);
const isVersion = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9]{8,64}$/.test(x);

export function shapeStaffReport(x: unknown): StaffReport {
  const o = obj(x), r = shapeReport(o);
  const status = o.status === "Draft" || o.status === "Published" ? o.status : null;
  if (!r || !status || !isId(o.id) || !isVersion(o.version)) throw unreadable("a report");
  return { ...r, id: o.id, version: o.version, status, approval: line(o.approval, FUND_MAX.approval), publishedAt: iso(o.publishedAt), publishedBy: line(o.publishedBy, 121) };
}
export function shapeFunds(x: unknown): StaffFunds {
  const o = obj(x);
  return { asOf: iso(o.asOf), reports: list(o.reports, 50).map(shapeStaffReport) };
}

export function shapeStaffListing(x: unknown): StaffListing {
  const o = obj(x), w = shapeWords(o);
  const status = o.status === "Draft" || o.status === "Open" || o.status === "Closed" ? o.status : null;
  if (!w || !status || !isId(o.id) || !isVersion(o.version)) throw unreadable("a listing");
  return {
    ...w, id: o.id, version: o.version, status, stopped: isStopped(o.stopped) ? o.stopped : null, locked: o.locked === true, other: money(o.other),
    dogId: isId(o.dogId) ? o.dogId : null, dogName: line(o.dogName, 120), eventId: isId(o.eventId) ? o.eventId : null, eventName: line(o.eventName, 120),
    openedAt: iso(o.openedAt), openedBy: line(o.openedBy, 121),
    media: list(o.media, MEDIA_MAX.photos + MEDIA_MAX.videos).flatMap((x) => {
      const m = shapeMedia(x);
      return m && isId(x.id) ? [{ ...m, id: x.id }] : [];
    }),
  };
}
export function shapeSponsors(x: unknown, forms: StaffSponsors["forms"]): StaffSponsors {
  const o = obj(x);
  return {
    asOf: iso(o.asOf), listings: list(o.listings, 200).map(shapeStaffListing), forms,
    dogs: list(o.dogs, 200).flatMap((d) => {
      const name = line(d.name, 120);
      return isId(d.id) && name ? [{ id: d.id, name, sex: line(d.sex, 20), breed: line(d.breed, 60), stage: line(d.stage, 40) }] : [];
    }),
    events: list(o.events, 50).flatMap((e) => {
      const name = line(e.name, 120);
      return isId(e.id) && name ? [{ id: e.id, name, start: isDay(e.start) ? e.start : null }] : [];
    }),
  };
}

// ── what the page may send ───────────────────────────────────────────────────

const only = (b: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(b).every((k) => keys.includes(k));
const words = (x: unknown, tidy: (s: string) => string): string | null | undefined => (x === null ? null : typeof x === "string" ? tidy(x) || null : undefined);
const amount = (x: unknown): number | null | undefined => (x === null ? null : typeof x === "number" ? x : undefined);

/** A report as typed, tidied and checked. Null when it can't be saved. */
export function cleanReport(b: Record<string, unknown>): ReportInput | null {
  if (typeof b.period !== "string" || typeof b.source !== "string" || !isDay(b.starts) || !isDay(b.ends) || !Array.isArray(b.parts) || b.parts.length !== PARTS.length) return null;
  const link = words(b.link, oneLine);
  const parts = b.parts.map(obj).flatMap((p): FundPart[] => {
    const part = PARTS.find((x) => x === p.part), t = words(p.text, prose);
    if (!part || !only(p, ["part", "amount", "text", "lines"]) || typeof p.amount !== "number" || t === undefined || !Array.isArray(p.lines)) return [];
    const rows = p.lines.map(obj);
    if (!rows.every((l) => only(l, ["label", "amount"]) && typeof l.label === "string" && typeof l.amount === "number")) return [];
    return [{ part, amount: p.amount, text: t, lines: rows.map((l) => ({ label: oneLine(l.label as string), amount: l.amount as number })) }];
  });
  if (link === undefined || new Set(parts.map((p) => p.part)).size !== PARTS.length) return null;
  const r: ReportInput = { period: oneLine(b.period), starts: b.starts, ends: b.ends, source: oneLine(b.source), link, parts };
  return reportProblems(r).length ? null : r;
}

/** A listing as typed, tidied and checked. Null when it can't be saved. */
export function cleanListing(b: Record<string, unknown>): ListingInput | null {
  const kind = KINDS.find((k) => k === b.kind);
  const story = words(b.story, prose), purpose = words(b.purpose, oneLine), fallback = words(b.fallback, oneLine), news = words(b.news, prose);
  const goal = amount(b.goal), other = amount(b.other);
  if (!kind || typeof b.title !== "string" || story === undefined || purpose === undefined || fallback === undefined || news === undefined || goal === undefined || other === undefined) return null;
  if ((b.ends !== null && !isDay(b.ends)) || (b.dog !== null && !isId(b.dog)) || (b.event !== null && !isId(b.event))) return null;
  // A dog on an event's listing, or the other way round, is a mix-up, not something to drop quietly.
  if ((b.dog !== null && kind !== "Dog") || (b.event !== null && kind !== "Event")) return null;
  const l: ListingInput = { kind, title: oneLine(b.title), story, purpose, fallback, goal, other, ends: b.ends, news, dog: b.dog, event: b.event };
  return listingProblems(l).length ? null : l;
}

async function readBody(c: C): Promise<Record<string, unknown> | null> {
  return Number(c.req.header("Content-Length") ?? 0) > BODY_LIMIT ? null : jsonObject(c);
}
/** {id, version} of what is being changed; both null for something new. Undefined when they don't make sense. */
function target(b: Record<string, unknown>): { id: string | null; version: string | null } | undefined {
  if (b.id === null && b.version === null) return { id: null, version: null };
  return isId(b.id) && isVersion(b.version) ? { id: b.id, version: b.version } : undefined;
}

// ── Salesforce, or the sample figures on localhost ───────────────────────────

/** Salesforce said no, for a reason staff can act on. */
class Refused extends Error {
  constructor(readonly code: Refusal | "rejected") {
    super(code);
  }
}
const mock = (c: C) => useMock(c.env, c.req.url);

/** Runs one call, with Salesforce's refusals (or the sample's) turned into ones the page can word. */
export async function ask<T>(c: C, sample: () => unknown, real: () => Promise<T>): Promise<T> {
  try {
    return mock(c) ? (sample() as T) : await real();
  } catch (e) {
    if (e instanceof SampleStop) throw isRefusal(e.code) ? new Refused(e.code) : new SalesforceError("not_found", e.code);
    if (e instanceof SalesforceError && isRefusal(e.apexCode)) throw new Refused(e.apexCode);
    throw e;
  }
}
const get = (c: C, path: string, sample: () => unknown) => ask<unknown>(c, sample, () => apex(c.env, c.get("session"), "GET", path, undefined, undefined, BASE));
const post = (c: C, path: string, data: Record<string, unknown>) =>
  ask<unknown>(c, () => (path.startsWith("/funds") ? sampleReportChange : sampleListingChange)(path, data, c.get("session").displayName),
    () => apex(c.env, c.get("session"), "POST", path, undefined, data, BASE));

export const trouble = (c: C, e: unknown) => (e instanceof Refused ? c.json({ error: e.code }, e.code === "rejected" ? 400 : 409) : handleSfError(c, e));

export const log = (c: C, action: string, recordId: string | null, detail: string, e?: unknown) => {
  const s = c.get("session");
  const denied = e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found"));
  const why = e === undefined ? "" : ` (${e instanceof Refused || e instanceof SalesforceError ? e.code : "error"})`;
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: detail + why });
};

/** Makes one change, writes down that it happened, and answers with the record as it now stands. */
async function change(c: C, action: string, id: string | null, what: string, path: string, data: Record<string, unknown>, shape: (r: Record<string, unknown>) => { id?: string }) {
  try {
    const r = shape(obj(await post(c, path, data)));
    await log(c, action, id ?? r.id ?? null, what);
    return c.json(r);
  } catch (e) {
    await log(c, action, id, what, e);
    return trouble(c, e);
  }
}

// ── where the money goes ─────────────────────────────────────────────────────

const aReport = (r: Record<string, unknown>) => shapeStaffReport(r.report);
const aListing = (r: Record<string, unknown>) => shapeStaffListing(r.listing);

donorPages.get("/funds", async (c) => {
  try {
    return c.json(shapeFunds(await get(c, "/funds", sampleFunds)));
  } catch (e) {
    return trouble(c, e);
  }
});

donorPages.post("/funds", requireAppWrite, async (c) => {
  const b = await readBody(c), t = b && target(b);
  if (!b || !t || !only(b, ["id", "version", "period", "starts", "ends", "source", "link", "parts"])) return c.json({ error: "bad_request" }, 400);
  const r = cleanReport(b);
  return r ? change(c, "donorpages.funds", t.id, t.id ? "edit" : "add", "/funds/save", { ...t, ...r }, aReport) : c.json({ error: "rejected" }, 400);
});

donorPages.post("/funds/:id/:act{publish|takedown|remove}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), act = c.req.param("act"), b = await readBody(c);
  if (!isId(id) || !b || !isVersion(b.version) || !only(b, act === "publish" ? ["version", "approval"] : ["version"])) return c.json({ error: "bad_request" }, 400);
  if (act !== "publish") return change(c, "donorpages.funds", id, act, `/funds/${act}`, { id, version: b.version }, act === "remove" ? () => ({}) : aReport);
  const approval = typeof b.approval === "string" ? oneLine(b.approval) : "";
  if (approval.length < FUND_MAX.approvalMin || approval.length > FUND_MAX.approval) return c.json({ error: "bad_approval" }, 400);
  return change(c, "donorpages.funds", id, act, "/funds/publish", { id, version: b.version, approval }, aReport);
});

// ── sponsorships ─────────────────────────────────────────────────────────────

donorPages.get("/sponsors", async (c) => {
  try {
    return c.json(shapeSponsors(await get(c, "/sponsors", sampleSponsors), formsReady(c.env)));
  } catch (e) {
    return trouble(c, e);
  }
});

donorPages.post("/sponsors", requireAppWrite, async (c) => {
  const b = await readBody(c), t = b && target(b);
  if (!b || !t || !only(b, ["id", "version", "kind", "title", "story", "purpose", "fallback", "goal", "other", "ends", "news", "dog", "event"])) return c.json({ error: "bad_request" }, 400);
  const l = cleanListing(b);
  return l ? change(c, "donorpages.listing", t.id, t.id ? "edit" : "add", "/sponsors/save", { ...t, ...l }, aListing) : c.json({ error: "rejected" }, 400);
});

donorPages.post("/sponsors/:id/:act{open|close}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), act = c.req.param("act"), b = await readBody(c);
  if (!isId(id) || !b || !isVersion(b.version) || !only(b, ["version"])) return c.json({ error: "bad_request" }, 400);
  return change(c, "donorpages.listing", id, act, `/sponsors/${act}`, { id, version: b.version }, aListing);
});

/** A picture as Salesforce holds it, taken apart again here before anyone sees it. */
export async function picture(c: C, path: "/photo" | "/media", id: string, sample: () => Uint8Array | null): Promise<Response> {
  if (!isId(id)) return c.json({ error: "bad_request" }, 400);
  try {
    const raw = await ask<Uint8Array | null>(c, sample, async () => new Uint8Array(await (await apexFile(c.env, c.get("session"), "GET", path, { id }, BASE)).arrayBuffer()));
    const bytes = raw && raw.length <= PHOTO_MAX_BYTES ? cleanJpeg(raw)?.bytes : null;
    if (!bytes) return c.json({ error: "not_found" }, 404);
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo.jpg"', "Content-Length": String(bytes.length) } });
  } catch (e) {
    return trouble(c, e);
  }
}
donorPages.get("/sponsors/:id/photo", (c) => picture(c, "/photo", c.req.param("id"), () => samplePhoto(c.req.param("id"))));

async function savePhoto(c: C, id: string, jpeg: Uint8Array | null) {
  const what = jpeg ? "photo" : "photo removed";
  try {
    await ask(c, () => samplePhotoChange(id, jpeg), async () => { await (await apexFile(c.env, c.get("session"), "POST", jpeg ? "/photo" : "/photo/remove", { id }, BASE, jpeg ?? new Uint8Array())).body?.cancel(); });
    await log(c, "donorpages.listing", id, what);
    return c.json({ photo: jpeg !== null });
  } catch (e) {
    await log(c, "donorpages.listing", id, what, e);
    return trouble(c, e);
  }
}

donorPages.post("/sponsors/:id/photo", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!isId(id)) return c.json({ error: "bad_request" }, 400);
  if ((c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase() !== "image/jpeg") return c.json({ error: "bad_file" }, 400);
  if (Number(c.req.header("Content-Length") ?? 0) > PHOTO_MAX_BYTES) return c.json({ error: "too_big" }, 413);
  const jpeg = checkPhoto(new Uint8Array(await c.req.arrayBuffer()));
  return typeof jpeg === "string" ? c.json({ error: jpeg }, jpeg === "too_big" ? 413 : 400) : savePhoto(c, id, jpeg);
});
donorPages.post("/sponsors/:id/photo/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  return isId(id) ? savePhoto(c, id, null) : c.json({ error: "bad_request" }, 400);
});
