// Website events for staff: /api/website-events/*. Post an event to the website, change it, take it down, move it to
// past events and back (Seth, Dec 21 2026). The website's lists live in WordPress (worker/wordpress.ts); volunteer
// events also have a Salesforce sign-up campaign, created and opened or closed as the signed-in staff member through
// the Apex class WCF_AppSiteEvents, so only people Salesforce allows (permission set WCF_Website_Events) can change
// anything. A campaign is open (Active) exactly while its event is on the website's upcoming list.
//
// Every change carries the version of the lists it was made from; if the website changed in between, nothing is
// written and the page reloads. Changes are written to the app's activity log (who, what, which list), never the text.

import { Hono } from "hono";
import {
  EVENT_LIMITS, EVENT_LISTS, campaignNameFor, type EventInput, type EventList, type SignupCampaign, type SiteEvent, type SiteImage, type WebsiteEventsData,
} from "../src/lib/website-events";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, requireSession, sfAnswer, type C } from "./guard";
import { cleanJpeg } from "./jpeg";
import { cleanPng } from "./png";
import { SalesforceError, apex } from "./salesforce";
import { audit, clearCookie, destroyByHash } from "./session";
import type { Env, Vars } from "./types";
import {
  EventsFormatError, cleanInput, forStaff, isDay, listJson, locate, newId, plain, replaceList, signupLink, storedEvents, storedFields, versionOf,
  type Located, type Stored,
} from "./website-events";
import { mockSignups, mockSite } from "./website-events-mock";
import { WordPressError, flushCache, readBlocks, recentImages, uploadImage, wpConfig, writeBlock } from "./wordpress";

/** The website, as the routes use it (WordPress, or the sample site). */
export interface Site {
  site: string;
  mode: "test" | "live";
  read(): Promise<Record<EventList, string>>;
  write(list: EventList, before: string, raw: string): Promise<void>;
  flush(): Promise<boolean>;
  images(): Promise<SiteImage[]>;
  upload(bytes: Uint8Array, type: "image/jpeg" | "image/png", name: string, alt: string): Promise<SiteImage>;
}

/** Salesforce sign-up campaigns, as the signed-in staff member. */
export interface Signups {
  overview(): Promise<{ canManage: boolean; available: boolean; rows: SignupCampaign[] }>;
  access(): Promise<boolean>;
  get(id: string): Promise<SignupCampaign>;
  create(name: string, date: string, description: string, active: boolean): Promise<SignupCampaign>;
  setActive(id: string, active: boolean): Promise<SignupCampaign>;
}

const BASE = "/services/apexrest/wcfsite/v1";
const CAMPAIGN_ID = /^701[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const websiteEvents = new Hono<{ Bindings: Env; Variables: Vars }>();
websiteEvents.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const todayEt = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function site(c: C): Site | null {
  if (mock(c)) return mockSite();
  const cfg = wpConfig(c.env);
  if (!cfg) return null;
  return {
    site: cfg.site,
    mode: cfg.live ? "live" : "test",
    read: async () => {
      const b = await readBlocks(cfg);
      return { upcoming: b.upcoming.raw, past: b.past.raw, held: b.held.raw };
    },
    write: (list, before, raw) => writeBlock(cfg, list, before, raw),
    flush: () => flushCache(cfg),
    images: () => recentImages(cfg),
    upload: (bytes, type, name, alt) => uploadImage(cfg, bytes, type, name, alt),
  };
}

function shapeCampaign(x: unknown): SignupCampaign | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" && CAMPAIGN_ID.test(o.id) ? o.id : null;
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 80) : null;
  if (!id || !name) return null;
  return { id, name, startDate: typeof o.startDate === "string" && YMD.test(o.startDate) ? o.startDate : null, active: o.active === true };
}

function signups(c: C): Signups {
  if (mock(c)) return mockSignups();
  const call = <T,>(method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) =>
    apex<T>(c.env, c.get("session"), method, path, query, body, BASE);
  const one = (x: unknown) => {
    const got = shapeCampaign(x);
    if (!got) throw new SalesforceError("upstream", "campaign answer without a campaign");
    return got;
  };
  // Staff without the WCF Website Events permission set may not even call the class: that is a plain "no".
  const refused = (e: unknown) => e instanceof SalesforceError && e.code === "forbidden";
  return {
    async overview() {
      let o: Record<string, unknown>;
      try {
        o = await call<Record<string, unknown>>("GET", "/overview");
      } catch (e) {
        if (refused(e)) return { canManage: false, available: false, rows: [] };
        throw e;
      }
      const rows = Array.isArray(o?.campaigns) ? o.campaigns.slice(0, 200).flatMap((r) => (shapeCampaign(r) ? [shapeCampaign(r)!] : [])) : [];
      return { canManage: o?.canManage === true, available: o?.available === true, rows };
    },
    async access() {
      try {
        const o = await call<Record<string, unknown>>("GET", "/access");
        return o?.canManage === true;
      } catch (e) {
        if (refused(e)) return false;
        throw e;
      }
    },
    get: async (id) => one(await call("GET", "/campaign", { id })),
    create: async (name, date, description, active) => one(await call("POST", "/campaign", undefined, { name, startDate: date, description, active })),
    setActive: async (id, active) => one(await call("POST", "/campaign/active", undefined, { id, active })),
  };
}

// ── reading ──────────────────────────────────────────────────────────────────

interface Loaded {
  raws: Record<EventList, string>;
  at: Record<EventList, Located>;
  events: Record<EventList, Stored[]>;
  version: string;
}

async function load(s: Site): Promise<Loaded> {
  const raws = await s.read();
  const at = {} as Record<EventList, Located>;
  const events = {} as Record<EventList, Stored[]>;
  for (const l of EVENT_LISTS) {
    at[l] = locate(raws[l]);
    events[l] = await storedEvents(l, at[l]);
  }
  return { raws, at, events, version: await versionOf(EVENT_LISTS.map((l) => raws[l])) };
}

function shape(s: Site, l: Loaded, overview: Awaited<ReturnType<Signups["overview"]>>, flushed?: boolean): WebsiteEventsData {
  const lists = {} as Record<EventList, SiteEvent[]>;
  for (const name of EVENT_LISTS) {
    // Events held back may be unannounced: only people who can post events see them.
    lists[name] = name === "held" && !overview.canManage ? [] : l.events[name].map((e) => forStaff(e, s.site));
  }
  return {
    mode: s.mode, site: s.site, canManage: overview.canManage, version: l.version, lists,
    campaigns: { available: overview.available && overview.canManage, rows: overview.canManage ? overview.rows : [] },
    today: todayEt(), ...(flushed === undefined ? {} : { flushed }),
  };
}

function notSetUp(overview: Awaited<ReturnType<Signups["overview"]>>): WebsiteEventsData {
  return {
    mode: "off", site: null, canManage: overview.canManage, version: "", lists: { upcoming: [], past: [], held: [] },
    campaigns: { available: false, rows: [] }, today: todayEt(),
  };
}

// ── answers when something goes wrong ────────────────────────────────────────

async function trouble(c: C, e: unknown) {
  if (e instanceof WordPressError) {
    console.error("website_events_wordpress", e.code, e.message);
    const status = e.code === "wp_public_block" || e.code === "wp_filtered" ? 409 : 502;
    return c.json({ error: e.code.replace("wp_", "website_") }, status);
  }
  if (e instanceof EventsFormatError) {
    console.error("website_events_format", e.message);
    return c.json({ error: "website_format" }, 409);
  }
  if (e instanceof SalesforceError && e.code === "auth") {
    await destroyByHash(c.env, c.get("session").idHash);
    clearCookie(c);
    return c.json({ error: "signin_required" }, 401);
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") && !(e instanceof SalesforceError)) {
    return c.json({ error: "website_unavailable" }, 504);
  }
  const a = sfAnswer(e);
  return c.json({ error: a.error }, a.status);
}

const log = (c: C, action: string, outcome: "ok" | "error" | "denied", detail: string, recordId?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail: detail.slice(0, 200) });
};

/** Checks every change needs: set up, allowed by Salesforce, and made from the lists as they stand. */
async function ready(c: C, version: unknown): Promise<{ s: Site; sf: Signups; l: Loaded } | Response> {
  const s = site(c);
  if (!s) return c.json({ error: "website_not_set_up" }, 503);
  const sf = signups(c);
  if (!(await sf.access())) return c.json({ error: "forbidden" }, 403);
  const l = await load(s);
  if (typeof version !== "string" || version !== l.version) return c.json({ error: "changed" }, 409);
  return { s, sf, l };
}

async function save(s: Site, l: Loaded, list: EventList, events: Stored[]): Promise<string> {
  const raw = replaceList(l.raws[list], l.at[list], listJson(list, events));
  await s.write(list, l.raws[list], raw);
  return raw;
}

/** The lists as they now stand, and the cache cleared when visitors could see the change. */
async function after(c: C, s: Site, sf: Signups, visible: boolean) {
  const flushed = visible && s.mode === "live" ? await s.flush() : undefined;
  const [l, o] = await Promise.all([load(s), sf.overview()]);
  return c.json(shape(s, l, o, flushed));
}

const isList = (x: unknown): x is EventList => typeof x === "string" && (EVENT_LISTS as readonly string[]).includes(x);
const where = (l: Loaded, id: unknown): { list: EventList; event: Stored } | null => {
  if (typeof id !== "string") return null;
  for (const list of EVENT_LISTS) {
    const event = l.events[list].find((e) => e.id === id);
    if (event) return { list, event };
  }
  return null;
};

/** Open the campaign while its event is on the upcoming list, close it otherwise. Salesforce first: if it refuses, nothing changes. */
async function syncCampaign(sf: Signups, campaignId: string | null, active: boolean): Promise<void> {
  if (!campaignId) return;
  let now: SignupCampaign;
  try {
    now = await sf.get(campaignId);
  } catch (e) {
    // A link to a campaign this org doesn't have (or this person can't see) never stops an event moving.
    if (e instanceof SalesforceError && e.code === "not_found") return;
    throw e;
  }
  if (now.active !== active) await sf.setActive(campaignId, active);
}

/**
 * Whether an event's sign-up campaign should be open: the event is on the upcoming list, or another event still on it
 * links to the same campaign (the same event listed twice, say). That one's sign-ups must not shut with this one.
 */
const openFor = (l: Loaded, site: string, campaignId: string | null, eventId: string | undefined, upcoming: boolean): boolean =>
  upcoming || (campaignId !== null && l.events.upcoming.some((e) => e.id !== eventId && forStaff(e, site).campaignId === campaignId));

// ── routes ───────────────────────────────────────────────────────────────────

websiteEvents.get("/", async (c) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  try {
    const sf = signups(c);
    const s = site(c);
    if (!s) return c.json(notSetUp(await sf.overview()));
    const [l, o] = await Promise.all([load(s), sf.overview()]);
    return c.json(shape(s, l, o));
  } catch (e) {
    return trouble(c, e);
  }
});

/**
 * Add an event, or change one. Body: { version, list, id?, event }. With an id, the event is changed where it is
 * (list says where that is); without one it is added to list. The upcoming list takes only events from today on.
 */
websiteEvents.post("/save", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !isList(b.list) || (b.id !== undefined && typeof b.id !== "string")) return c.json({ error: "bad_request" }, 400);
  const list = b.list;
  try {
    const r = await ready(c, b.version);
    if (r instanceof Response) return r;
    const { s, sf, l } = r;
    const today = todayEt();
    const checked = cleanInput(b.event, s.site, today);
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const v: EventInput = checked.value;
    if (list === "upcoming" && v.date < today) return c.json({ error: "date_passed" }, 400);

    const old = b.id === undefined ? null : where(l, b.id);
    if (b.id !== undefined && (!old || old.list !== list)) return c.json({ error: "changed" }, 409);
    // A full list is refused here, before a sign-up campaign is made or opened for an event that can't be added.
    if (!old && l.events[list].length >= (list === "past" ? EVENT_LIMITS.pastEvents : EVENT_LIMITS.events)) return c.json({ error: "too_many" }, 400);

    // The button: a sign-up campaign in Salesforce (made or checked first), or a web address.
    let link = v.link;
    let campaignId: string | null = null;
    if (v.button === "signup") {
      const camp = v.campaign!;
      if (camp.kind === "existing") {
        if (!CAMPAIGN_ID.test(camp.id)) return c.json({ error: "bad_campaign" }, 400);
        try {
          campaignId = (await sf.get(camp.id)).id;
        } catch (e) {
          if (!(e instanceof SalesforceError && e.code === "not_found")) throw e;
          // A campaign this org doesn't have (or this person can't see): the event keeps the link it already has,
          // as it does when it moves, so it can still be changed. A newly picked campaign has to be there.
          if (!old || forStaff(old.event, s.site).campaignId !== camp.id) return c.json({ error: "bad_campaign" }, 400);
          campaignId = camp.id;
        }
        await syncCampaign(sf, campaignId, openFor(l, s.site, campaignId, old?.event.id, list === "upcoming"));
      } else {
        const description = `${v.date}, ${v.time}, ${v.place}`.slice(0, 1000);
        campaignId = (await sf.create(camp.name || campaignNameFor(v.title, v.date), v.date, description, list === "upcoming")).id;
        await log(c, "site-events.campaign", "ok", "new sign-up campaign", campaignId);
      }
      link = signupLink(s.site, campaignId);
    }

    const id = old?.event.id ?? newId();
    const event: Stored = { id, fields: storedFields(v, link, old?.event.fields) };
    const events = old ? l.events[list].map((e) => (e.id === id ? event : e)) : [...l.events[list], event];
    try {
      await save(s, l, list, events);
    } catch (e) {
      await log(c, "site-events.save", "error", `${list} ${old ? "change" : "new"}`, id);
      // A campaign made for this event is kept; send it back so trying again uses it rather than making another.
      if (campaignId && v.campaign?.kind === "new") {
        const t = await trouble(c, e);
        const body = (await t.clone().json()) as Record<string, unknown>;
        return c.json({ ...body, campaignId }, t.status as 409);
      }
      throw e;
    }
    await log(c, "site-events.save", "ok", `${list} ${old ? "change" : "new"}`, id);
    return await after(c, s, sf, list !== "held");
  } catch (e) {
    return trouble(c, e);
  }
});

/** Move an event between lists: post (held to upcoming), take down (to held), archive (upcoming to past), bring back. */
websiteEvents.post("/move", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !isList(b.to) || typeof b.id !== "string") return c.json({ error: "bad_request" }, 400);
  const to = b.to;
  try {
    const r = await ready(c, b.version);
    if (r instanceof Response) return r;
    const { s, sf, l } = r;
    const found = where(l, b.id);
    if (!found || found.list === to) return c.json({ error: "changed" }, 409);
    const from = found.list;
    const date = found.event.fields.date ?? "";
    if (to === "upcoming" && (!isDay(date) || date < todayEt())) return c.json({ error: "date_passed" }, 400);
    // A list one event longer than the app reads (storedEvents) would stop every later read of the website's lists.
    if (l.events[to].length >= (to === "past" ? EVENT_LIMITS.pastEvents : EVENT_LIMITS.events)) return c.json({ error: "too_many" }, 400);

    const campaignId = forStaff(found.event, s.site).campaignId;
    await syncCampaign(sf, campaignId, openFor(l, s.site, campaignId, found.event.id, to === "upcoming"));

    // Add to the new list first, then take it off the old one: if the second step fails, the first is undone,
    // so an event is never lost between lists.
    let added: string;
    try {
      added = await save(s, l, to, [...l.events[to], found.event]);
    } catch (e) {
      // Nothing moved, so the sign-up campaign goes back too: an event still on the website keeps its sign-ups open.
      await syncCampaign(sf, campaignId, openFor(l, s.site, campaignId, found.event.id, from === "upcoming")).catch(() => undefined);
      await log(c, "site-events.move", "error", `${from} to ${to}`, found.event.id);
      throw e;
    }
    try {
      await save(s, l, from, l.events[from].filter((e) => e.id !== found.event.id));
    } catch (e) {
      await s.write(to, added, l.raws[to]).catch(() => undefined);
      await syncCampaign(sf, campaignId, openFor(l, s.site, campaignId, found.event.id, from === "upcoming")).catch(() => undefined);
      await log(c, "site-events.move", "error", `${from} to ${to}`, found.event.id);
      throw e;
    }
    await log(c, "site-events.move", "ok", `${from} to ${to}`, found.event.id);
    return await after(c, s, sf, from !== "held" || to !== "held");
  } catch (e) {
    return trouble(c, e);
  }
});

/** Delete an event for good. Only from the held-back list, so an event comes off the website first. */
websiteEvents.post("/delete", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || typeof b.id !== "string") return c.json({ error: "bad_request" }, 400);
  try {
    const r = await ready(c, b.version);
    if (r instanceof Response) return r;
    const { s, sf, l } = r;
    const found = where(l, b.id);
    if (!found) return c.json({ error: "changed" }, 409);
    if (found.list !== "held") return c.json({ error: "take_down_first" }, 400);
    await save(s, l, "held", l.events.held.filter((e) => e.id !== found.event.id));
    await log(c, "site-events.delete", "ok", "held", found.event.id);
    return await after(c, s, sf, false);
  } catch (e) {
    return trouble(c, e);
  }
});

/** The website's newest pictures, to put on an event. */
websiteEvents.get("/images", async (c) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  try {
    const s = site(c);
    if (!s) return c.json({ error: "website_not_set_up" }, 503);
    if (!(await signups(c).access())) return c.json({ error: "forbidden" }, 403);
    return c.json({ images: await s.images() });
  } catch (e) {
    return trouble(c, e);
  }
});

const MAX_IMAGE = 5_000_000;

/** Add a picture to the website's media library: a JPEG or PNG, taken apart and rebuilt without hidden details. */
websiteEvents.post("/images", requireAppWrite, async (c) => {
  const len = Number(c.req.header("Content-Length"));
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "bad_request" }, 400);
  if (len > MAX_IMAGE + 64_000) return c.json({ error: "too_big" }, 413);
  if (!(c.req.header("Content-Type") ?? "").startsWith("multipart/form-data")) return c.json({ error: "bad_request" }, 400);
  try {
    const s = site(c);
    if (!s) return c.json({ error: "website_not_set_up" }, 503);
    if (!(await signups(c).access())) return c.json({ error: "forbidden" }, 403);
    let form: FormData;
    try {
      form = await c.req.raw.formData();
    } catch {
      return c.json({ error: "bad_request" }, 400);
    }
    const file = form.get("file") as unknown as File | string | null;
    if (!file || typeof file === "string" || file.size === 0) return c.json({ error: "no_file" }, 400);
    if (file.size > MAX_IMAGE) return c.json({ error: "too_big" }, 413);
    const altRaw = form.get("alt");
    const alt = typeof altRaw === "string" && altRaw.trim() ? plain(altRaw, 200) : "";
    if (alt === null) return c.json({ error: "bad_alt" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 ? cleanJpeg(bytes) : null;
    const png = !jpeg && bytes[0] === 0x89 ? cleanPng(bytes) : null;
    const pic = jpeg ?? png;
    if (!pic) return c.json({ error: "bad_file" }, 400);
    if (pic.width < 400 || pic.height < 200 || pic.width > 8000 || pic.height > 8000) return c.json({ error: "bad_size" }, 400);
    const name = `event-${todayEt()}-${newId().slice(1, 7)}.${jpeg ? "jpg" : "png"}`;
    const img = await s.upload(pic.bytes, jpeg ? "image/jpeg" : "image/png", name, alt);
    await log(c, "site-events.image", "ok", `${jpeg ? "jpeg" : "png"} ${pic.width}x${pic.height}`);
    return c.json({ image: img });
  } catch (e) {
    await log(c, "site-events.image", "error", e instanceof WordPressError ? e.code : "error");
    return trouble(c, e);
  }
});
