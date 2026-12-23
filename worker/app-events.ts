// App events for staff: /api/app-events. Which WCF events the app shows to volunteers, donors and program members, and
// what it says about them (Seth, Dec 23 2026: "This will allow us to promote different events on the app").
//
//   GET  /       may this person manage them, and every upcoming event, in the app or not
//   POST /save   {id?, event}: change one, or add one
//
// Events are Campaigns in Salesforce, read and saved as the signed-in staff member through the Apex class WCF_AppPromote,
// so only people Salesforce allows (permission set WCF_Website_Events) can change anything. An invite-only event (marked
// Private there) is never in the list. Pictures come from the website's own media library, picked with the same tool as
// the Website events page. The activity log says who changed which event and how it's listed, never the text.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { buttonOf, details, isCampaignId, kindOf, line, list, pictureSite, pictureUrl, sampleDay, SAMPLE_FACTS, SAMPLE_SITE, ymd } from "./member-events";
import { todayEt } from "./member-data";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { addDays, isDay, plain, safeUrl } from "./website-events";
import { wpConfig } from "./wordpress";
import { APP_EVENT_LIMITS as MAX, LISTINGS, type AppEvent, type AppEventInput, type AppEventsData } from "../src/lib/member-events";

const BASE = "/services/apexrest/wcfpromote/v1";
const LAST_DAYS = 60, AHEAD_DAYS = 3 * 366;

export const appEvents = new Hono<{ Bindings: Env; Variables: Vars }>();
appEvents.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);

/** One event, field by field. */
function shape(x: Record<string, unknown>, site: string | null): AppEvent | null {
  const kind = kindOf(x.kind), title = line(x.title, 120), date = ymd(x.date);
  if (!isCampaignId(x.id) || !kind || !title || !date) return null;
  const link = typeof x.link === "string" ? safeUrl(x.link) : null;
  return {
    id: x.id, kind, name: line(x.name, 120) || title, title, date, endDate: ymd(x.endDate), time: line(x.time, MAX.time), place: line(x.place, MAX.place), address: line(x.address, MAX.address),
    cost: line(x.cost, MAX.cost), who: line(x.who, MAX.who), bring: line(x.bring, MAX.bring), know: details(x.know, MAX.know) ?? "", details: details(x.details) ?? "",
    link: link ?? "", button: link ? buttonOf(x.button) ?? "Learn more" : null, image: pictureUrl(site, x.image) ?? "",
    listing: LISTINGS.find((l) => l === x.listing) ?? "Hidden",
    signUps: typeof x.signUps === "number" && Number.isInteger(x.signUps) && x.signUps >= 0 ? Math.min(x.signUps, 100_000) : null,
  };
}

type InputError = "bad_kind" | "bad_title" | "bad_date" | "bad_time" | "bad_place" | "bad_address" | "bad_cost" | "bad_who" | "bad_bring" | "bad_know" | "bad_details" | "bad_link" | "bad_button" | "bad_image" | "bad_listing" | "bad_request";
const FIELDS = ["kind", "title", "date", "endDate", "time", "place", "address", "cost", "who", "bring", "know", "details", "link", "button", "image", "listing"];

/** What the form sent, checked again: Salesforce checks it once more. */
export function cleanAppEvent(raw: unknown, site: string | null, today: string): { ok: true; value: AppEventInput } | { ok: false; error: InputError } {
  const no = (error: InputError) => ({ ok: false as const, error });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("bad_request");
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).some((k) => !FIELDS.includes(k))) return no("bad_request");
  const kind = kindOf(o.kind);
  if (!kind) return no("bad_kind");
  const title = plain(o.title, MAX.title);
  if (!title) return no("bad_title");
  if (!isDay(o.date) || o.date > addDays(today, AHEAD_DAYS)) return no("bad_date");
  const endDate = o.endDate === null || o.endDate === "" || o.endDate === o.date ? null : o.endDate;
  if (endDate !== null && (!isDay(endDate) || endDate < o.date || endDate > addDays(o.date, LAST_DAYS))) return no("bad_date");
  if ((endDate ?? o.date) < today) return no("bad_date");
  // One line each, and blank is fine.
  const one = { time: "", place: "", address: "", cost: "", who: "", bring: "" };
  for (const k of ["time", "place", "address", "cost", "who", "bring"] as const) {
    const t = o[k] === "" || o[k] === null ? "" : plain(o[k], MAX[k]);
    if (t === null) return no(`bad_${k}`);
    one[k] = t;
  }
  for (const k of ["details", "know"] as const) {
    const t = o[k];
    if (typeof t !== "string" || t.replace(/\r\n?/g, "\n").trim().length > MAX[k]) return no(`bad_${k}`);
  }
  let link = "";
  if (o.link !== "" && o.link !== null) {
    const u = typeof o.link === "string" && o.link.length <= MAX.url ? safeUrl(o.link) : null;
    if (!u || u.length > MAX.url) return no("bad_link");
    link = u;
  }
  const button = link ? buttonOf(o.button) : null;
  if (link && !button) return no("bad_button");
  let image = "";
  if (o.image !== "" && o.image !== null) {
    const u = pictureUrl(site, o.image);
    if (!u || u.length > MAX.url) return no("bad_image");
    image = u;
  }
  const listing = LISTINGS.find((l) => l === o.listing);
  if (!listing) return no("bad_listing");
  return { ok: true, value: { kind, title, date: o.date, endDate, ...one, know: details(o.know, MAX.know) ?? "", details: details(o.details) ?? "", link, button, image, listing } };
}

appEvents.get("/", async (c) => {
  const site = pictureSite(c.env, mock(c));
  const out = (canManage: boolean, rows: Record<string, unknown>[]): AppEventsData => ({
    canManage, events: rows.slice(0, 100).map((x) => shape(x, site)).filter((x) => x !== null), today: todayEt(), pictures: mock(c) || wpConfig(c.env) !== null,
  });
  if (mock(c)) return c.json(out(true, sampleList()));
  try {
    const r = await apex<Record<string, unknown>>(c.env, c.get("session"), "GET", "/events", undefined, undefined, BASE);
    return c.json(out(r?.canManage === true, r?.canManage === true ? list(r.events) : []));
  } catch (e) {
    // Staff without the permission set may not even call the class: that is a plain "no".
    if (e instanceof SalesforceError && e.code === "forbidden") return c.json(out(false, []));
    return handleSfError(c, e);
  }
});

appEvents.post("/save", requireAppWrite, async (c) => {
  const b = await jsonObject(c), s = c.get("session"), site = pictureSite(c.env, mock(c));
  if (!b || Object.keys(b).some((k) => k !== "id" && k !== "event")) return c.json({ error: "bad_request" }, 400);
  const id = b.id === null || b.id === undefined ? null : b.id;
  if (id !== null && !isCampaignId(id)) return c.json({ error: "bad_request" }, 400);
  const v = cleanAppEvent(b.event, site, todayEt());
  if (!v.ok) return c.json({ error: v.error }, 400);
  const record = (outcome: "ok" | "denied" | "error", recordId: string | null) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "app-events.save", recordId, outcome, detail: `${id ? "changed" : "added"}, ${v.value.listing}` });
  try {
    const blank = (x: string | null) => x || null;
    const e = v.value;
    const raw = mock(c) ? sampleSave(id, e) : (await apex<{ event?: Record<string, unknown> }>(c.env, s, "POST", "/event", undefined, {
      id, kind: e.kind, title: e.title, date: e.date, endDate: e.endDate, time: blank(e.time), place: blank(e.place), address: blank(e.address),
      cost: blank(e.cost), who: blank(e.who), bring: blank(e.bring), know: blank(e.know), details: blank(e.details),
      link: blank(e.link), button: e.button, image: blank(e.image), listing: e.listing,
    }, BASE))?.event;
    const saved = raw ? shape(raw, site) : null;
    if (!saved || (id !== null && saved.id.slice(0, 15) !== id.slice(0, 15))) throw new SalesforceError("upstream", "save answer did not match");
    await record("ok", saved.id);
    return c.json({ event: saved });
  } catch (e) {
    await record(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", id);
    return handleSfError(c, e);
  }
});

// ── sample events for localhost. All made up, and kept until the dev server restarts ─────────────

let sample: Record<string, unknown>[] | null = null;
function sampleList(): Record<string, unknown>[] {
  const none = { endDate: null, time: null, place: null, details: null, link: null, button: null, image: null };
  sample ??= ([
    { ...none, id: "701SAMPLE000001AAA", kind: "volunteer", name: "Sample Food Pantry - sign-up", title: "Sample Food Pantry", date: sampleDay(18), time: "1 to 4 PM", place: "Sample Community Hall, Jupiter",
      details: "Packing and handing out groceries. Wear closed shoes.\nNo experience needed.", listing: "Show", signUps: 3 },
    { ...none, id: "701SAMPLE000003AAA", kind: "event", name: "Sample Family Cookout - sign-up", title: "Sample Family Cookout", date: sampleDay(32), time: "11 AM to 2 PM", place: "Sample Park, Jupiter",
      details: "Bring the kids and a chair. Food and drinks are on us.", listing: "Show", signUps: 1 },
    { ...none, id: "701SAMPLE000005AAA", kind: "event", name: "Sample Partner Breakfast", title: "Sample Partner Breakfast", date: sampleDay(39), listing: "Hidden", signUps: 0 },
    { ...none, id: "701SAMPLE000002AAA", kind: "volunteer", name: "Sample Holiday Meals - sign-up", title: "Sample Holiday Meals", date: sampleDay(46), time: "Noon to 4 PM", place: "Sample Park, Jupiter",
      details: "Serving a holiday meal.", listing: "Show", signUps: 0 },
    { ...none, id: "701SAMPLE000004AAA", kind: "fundraiser", name: "Sample Benefit Dinner", title: "Sample Benefit Dinner", date: sampleDay(60), time: "6 to 9 PM", place: "Sample Ballroom, West Palm Beach",
      details: "Dinner and an auction. Every ticket helps train a service dog.", link: "https://tickets.example.org/sample-dinner", button: "Get tickets",
      image: `${SAMPLE_SITE}/wp-content/uploads/2026/01/sample-dinner.jpg`, listing: "Featured", signUps: 0 },
  ]).map((x) => ({ ...x, ...SAMPLE_FACTS[x.id] }));
  return [...sample].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
function sampleSave(id: string | null, e: AppEventInput): Record<string, unknown> {
  const rows = sampleList(), old = rows.find((x) => x.id === id);
  if (id && !old) throw new SalesforceError("not_found", "not found");
  const next = { ...old, ...e, kind: old?.kind ?? e.kind, id: old?.id ?? `701SAMPLE0001${String(rows.length).padStart(2, "0")}AAA`, name: old?.name ?? e.title, signUps: old?.signUps ?? 0 };
  sample = [...rows.filter((x) => x !== old), next];
  return next;
}
