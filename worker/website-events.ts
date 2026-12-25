// Website events: reading and rewriting the event lists inside the website's WordPress blocks, and checking what
// staff send. No network here (see wordpress.ts and website-events-routes.ts), so all of it is tested on its own.
//
// Each list is a JavaScript array in a block's HTML, the way the website has always kept it:
//     const allEvents = [ { date: "2027-03-24", time: "1PM - 4PM", title: "...", ... }, ... ]
// People wrote those arrays by hand (single or double quotes, comments, trailing commas), so the reader takes any
// plain JavaScript values and nothing that runs. The first time the app saves a list it marks it:
//     const allEvents = /*wcf-events*/[ ...JSON... ]/*/wcf-events*/
// and after that only the part between the marks ever changes. Everything else in the block stays as it was.
//
// The website puts these values into its page as HTML (innerHTML), so text staff type is HTML-escaped before it is
// stored and links must be plain https addresses with nothing that could end an attribute. An event the app did not
// change is written back exactly as it was read.

import { EVENT_LIMITS, LINK_BUTTON, SIGNUP_BUTTON, mapUrlFor, type EventInput, type EventList, type SiteEvent } from "../src/lib/website-events";

export const MARK_START = "/*wcf-events*/";
export const MARK_END = "/*/wcf-events*/";
const MAX_BLOCK = 400_000;

export class EventsFormatError extends Error {}

// ── a reader for plain JavaScript values ─────────────────────────────────────

type Value = string | number | boolean | null | Value[] | { [k: string]: Value };

class Reader {
  i: number;
  depth = 0;
  constructor(readonly s: string, at: number) {
    this.i = at;
  }
  fail(why: string): never {
    throw new EventsFormatError(`${why} at ${this.i}`);
  }
  skip(): void {
    const s = this.s;
    for (;;) {
      const c = s[this.i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\u00a0" || c === "\ufeff") this.i++;
      else if (c === "/" && s[this.i + 1] === "/") {
        const n = s.indexOf("\n", this.i);
        this.i = n < 0 ? s.length : n + 1;
      } else if (c === "/" && s[this.i + 1] === "*") {
        const n = s.indexOf("*/", this.i + 2);
        if (n < 0) this.fail("unclosed comment");
        this.i = n + 2;
      } else return;
    }
  }
  value(): Value {
    this.skip();
    const c = this.s[this.i];
    if (c === "[") return this.array();
    if (c === "{") return this.object();
    if (c === '"' || c === "'" || c === "`") return this.string();
    if (c === "-" || (c >= "0" && c <= "9")) return this.number();
    const w = /^[A-Za-z_$][\w$]*/.exec(this.s.slice(this.i, this.i + 40))?.[0];
    if (w === "true" || w === "false" || w === "null" || w === "undefined") {
      this.i += w.length;
      return w === "true" ? true : w === "false" ? false : null;
    }
    return this.fail("not a plain value");
  }
  array(): Value[] {
    if (++this.depth > 6) this.fail("too deep");
    this.i++; // [
    const out: Value[] = [];
    for (;;) {
      this.skip();
      if (this.s[this.i] === "]") {
        this.i++;
        break;
      }
      out.push(this.value());
      if (out.length > 1000) this.fail("too long");
      this.skip();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] !== "]") this.fail("expected , or ]");
    }
    this.depth--;
    return out;
  }
  object(): { [k: string]: Value } {
    if (++this.depth > 6) this.fail("too deep");
    this.i++; // {
    const out: { [k: string]: Value } = {};
    for (;;) {
      this.skip();
      if (this.s[this.i] === "}") {
        this.i++;
        break;
      }
      let key: string;
      const c = this.s[this.i];
      if (c === '"' || c === "'") key = this.string();
      else {
        const m = /^[A-Za-z_$][\w$]*/.exec(this.s.slice(this.i, this.i + 80));
        if (!m) this.fail("bad key");
        key = m[0];
        this.i += key.length;
      }
      this.skip();
      if (this.s[this.i] !== ":") this.fail("expected :");
      this.i++;
      if (key === "__proto__" || key === "constructor" || key === "prototype") this.fail("bad key");
      out[key] = this.value();
      this.skip();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] !== "}") this.fail("expected , or }");
    }
    this.depth--;
    return out;
  }
  string(): string {
    const q = this.s[this.i++];
    let out = "";
    for (;;) {
      if (this.i >= this.s.length) this.fail("unclosed string");
      const c = this.s[this.i++];
      if (c === q) return out;
      if (q === "`" && c === "$" && this.s[this.i] === "{") this.fail("template code");
      if (c === "\\") {
        const e = this.s[this.i++];
        if (e === "n") out += "\n";
        else if (e === "t") out += "\t";
        else if (e === "r") out += "\r";
        else if (e === "b") out += "\b";
        else if (e === "f") out += "\f";
        else if (e === "v") out += "\v";
        else if (e === "0" && !/[0-9]/.test(this.s[this.i] ?? "")) out += "\0";
        else if (e === "x") {
          const h = this.s.slice(this.i, this.i + 2);
          if (!/^[0-9a-fA-F]{2}$/.test(h)) this.fail("bad escape");
          out += String.fromCharCode(parseInt(h, 16));
          this.i += 2;
        } else if (e === "u") {
          if (this.s[this.i] === "{") {
            const end = this.s.indexOf("}", this.i);
            const h = this.s.slice(this.i + 1, end);
            if (end < 0 || !/^[0-9a-fA-F]{1,6}$/.test(h) || parseInt(h, 16) > 0x10ffff) this.fail("bad escape");
            out += String.fromCodePoint(parseInt(h, 16));
            this.i = end + 1;
          } else {
            const h = this.s.slice(this.i, this.i + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(h)) this.fail("bad escape");
            out += String.fromCharCode(parseInt(h, 16));
            this.i += 4;
          }
        } else if (e === "\r") {
          if (this.s[this.i] === "\n") this.i++; // line continuation
        } else if (e === "\n" || e === "\u2028" || e === "\u2029") {
          // line continuation
        } else if (e === undefined) this.fail("unclosed string");
        else if (/[1-9]/.test(e)) this.fail("bad escape");
        else out += e;
      } else if ((c === "\n" || c === "\r") && q !== "`") this.fail("newline in string");
      else out += c;
      if (out.length > 20_000) this.fail("string too long");
    }
  }
  number(): number {
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.s.slice(this.i, this.i + 40));
    if (!m) this.fail("bad number");
    this.i += m[0].length;
    return Number(m[0]);
  }
}

// ── finding a list in a block ────────────────────────────────────────────────

export interface Located {
  /** The array's text runs from start to end. */
  start: number;
  end: number;
  /** Already between the app's marks. */
  marked: boolean;
  items: Value[];
}

function count(s: string, part: string): number {
  let n = 0;
  for (let i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + part.length)) n++;
  return n;
}

/** The event list in a block's HTML. Throws EventsFormatError when there isn't exactly one the app understands. */
export function locate(raw: string): Located {
  if (typeof raw !== "string" || raw.length > MAX_BLOCK) throw new EventsFormatError("block missing or too big");
  let at: number;
  let marked = false;
  const marks = count(raw, MARK_START);
  if (marks > 1 || count(raw, MARK_END) > 1) throw new EventsFormatError("more than one marked list");
  if (marks === 1) {
    at = raw.indexOf(MARK_START) + MARK_START.length;
    marked = true;
  } else {
    const found = [...raw.matchAll(/\ballEvents\s*=\s*\[/g)];
    if (found.length !== 1) throw new EventsFormatError(found.length ? "more than one list" : "no list");
    at = found[0].index! + found[0][0].length - 1;
  }
  const r = new Reader(raw, at);
  r.skip();
  if (raw[r.i] !== "[") throw new EventsFormatError("list is not an array");
  const start = r.i;
  const items = r.array();
  const end = r.i;
  if (marked && !raw.startsWith(MARK_END, end)) throw new EventsFormatError("end mark missing");
  if (!marked && count(raw, MARK_END) > 0) throw new EventsFormatError("stray end mark");
  return { start, end, marked, items };
}

/** The block's HTML with the list replaced and marked. Everything outside the list is kept as it was. */
export function replaceList(raw: string, at: Located, json: string): string {
  if (at.marked) return raw.slice(0, at.start) + json + raw.slice(at.end);
  return raw.slice(0, at.start) + MARK_START + json + MARK_END + raw.slice(at.end);
}

// ── stored events ────────────────────────────────────────────────────────────

/** One event as the website stores it (its keys, its values), with the app's handle. */
export interface Stored {
  id: string;
  fields: Record<string, string>;
}

/** The website's own keys, in the order the app writes them. Any other text key someone added is kept after these. */
const KEYS = ["wcfId", "date", "time", "title", "description", "ticketLink", "promoImageUrl", "googleMapsEmbedUrl", "locationName", "buttonText"] as const;
const OTHER_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

/** A handle for an event the app hasn't saved yet: the same answer each time the same list is read. */
async function derivedId(list: EventList, index: number, f: Record<string, string>): Promise<string> {
  const data = new TextEncoder().encode(`${list}|${index}|${f.date ?? ""}|${f.title ?? ""}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return "w" + [...h.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ID = /^[a-z][a-z0-9]{6,20}$/;

/** The events in a located list. Only objects of text, numbers and true/false are events; anything else stops the app. */
export async function storedEvents(list: EventList, at: Located): Promise<Stored[]> {
  const max = list === "past" ? EVENT_LIMITS.pastEvents : EVENT_LIMITS.events;
  if (at.items.length > max) throw new EventsFormatError("too many events");
  const out: Stored[] = [];
  const seen = new Set<string>();
  for (let n = 0; n < at.items.length; n++) {
    const item = at.items[n];
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new EventsFormatError("an event is not an object");
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(item)) {
      if (!OTHER_KEY.test(k)) throw new EventsFormatError("odd key");
      if (typeof v === "string") fields[k] = v;
      else if (typeof v === "number" || typeof v === "boolean") fields[k] = String(v);
      else if (v !== null) throw new EventsFormatError("an event holds more than text");
    }
    let id = typeof fields.wcfId === "string" && ID.test(fields.wcfId) ? fields.wcfId : await derivedId(list, n, fields);
    if (seen.has(id)) id = await derivedId(list, n, { ...fields, title: `${fields.title ?? ""}#${n}` });
    seen.add(id);
    out.push({ id, fields });
  }
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The list as JSON the website runs as JavaScript, with the app's handle on every event. Sorted by date. */
export function listJson(list: EventList, events: Stored[]): string {
  const sorted = [...events].sort((a, b) => {
    const x = DATE.test(a.fields.date ?? "") ? a.fields.date : "9999-99-99";
    const y = DATE.test(b.fields.date ?? "") ? b.fields.date : "9999-99-99";
    return list === "past" ? (x < y ? 1 : x > y ? -1 : 0) : x < y ? -1 : x > y ? 1 : 0;
  });
  const rows = sorted.map((e) => {
    const o: Record<string, string> = { wcfId: e.id };
    for (const k of KEYS) if (k !== "wcfId" && k in e.fields) o[k] = e.fields[k];
    for (const [k, v] of Object.entries(e.fields)) if (!(k in o) && k !== "wcfId") o[k] = v;
    return o;
  });
  // JSON is JavaScript. "<" and ">" never appear as themselves, so nothing in it can end the page's <script>.
  const text = JSON.stringify(rows, null, 2)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return text;
}

// ── HTML text ────────────────────────────────────────────────────────────────

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", trade: "™", copy: "©", reg: "®", ndash: "–", mdash: "—",
  hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", bull: "•",
};

/** Text as a visitor reads it, for editing. */
export function unescapeHtml(s: string): string {
  return s.replace(/&(#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/g, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] ?? m;
  });
}

// ── for the staff page ───────────────────────────────────────────────────────

const CAMPAIGN_ID = /^701[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/;

/** The campaign behind the website's own volunteer sign-up link, if that's what the button is. */
export function campaignFromLink(link: string, site: string | null): string | null {
  if (!site) return null;
  try {
    const u = new URL(link);
    if (u.origin !== new URL(site).origin || u.pathname.replace(/\/+$/, "") !== "/volunteer-sign-up") return null;
    const id = u.searchParams.get("wcf_event") ?? "";
    return CAMPAIGN_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function signupLink(site: string, campaignId: string): string {
  return `${site.replace(/\/+$/, "")}/volunteer-sign-up/?wcf_event=${campaignId}`;
}

const cut = (s: string | undefined, max: number) => (s ?? "").slice(0, max);

/** One event as the staff page shows it: text as visitors read it. */
export function forStaff(e: Stored, site: string | null): SiteEvent {
  const f = e.fields;
  const link = cut(f.ticketLink, EVENT_LIMITS.url);
  return {
    id: e.id,
    date: DATE.test(f.date ?? "") ? f.date : "",
    time: cut(unescapeHtml(f.time ?? ""), 300),
    title: cut(unescapeHtml(f.title ?? ""), 300),
    description: cut(unescapeHtml(f.description ?? ""), 4000),
    place: cut(unescapeHtml(f.locationName ?? ""), 300),
    image: safeUrl(f.promoImageUrl ?? "") ?? "",
    mapUrl: safeUrl(f.googleMapsEmbedUrl ?? "") ?? "",
    link: safeUrl(link) ?? "",
    buttonText: cut(unescapeHtml(f.buttonText ?? ""), 100),
    campaignId: campaignFromLink(link, site),
  };
}

// ── checking what staff send ─────────────────────────────────────────────────

/** A plain https address with nothing that could end an HTML attribute or a script. Null otherwise. */
export function safeUrl(s: string): string | null {
  if (typeof s !== "string" || s.length > EVENT_LIMITS.url) return null;
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:[/?#][A-Za-z0-9\-._~%!$&()*+,;=:@/?#[\]]*)?$/.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) return null;
  } catch {
    return null;
  }
  return s;
}

/** One line of plain text: no control characters, single spaces, trimmed. */
export function plain(x: unknown, max: number): string | null {
  if (typeof x !== "string") return null;
  const s = x.replace(/[\u0000-\u001F\u007F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  return s && s.length <= max ? s : null;
}

/** A real calendar day. */
export function isDay(d: unknown): d is string {
  if (typeof d !== "string" || !DATE.test(d)) return false;
  const t = Date.parse(`${d}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export type InputError =
  | "bad_title" | "bad_date" | "bad_time" | "bad_place" | "bad_description" | "bad_image" | "bad_map" | "bad_link"
  | "bad_button" | "bad_campaign";

/** What staff sent, checked field by field. The site's own address decides which pictures may be used. */
export function cleanInput(raw: unknown, site: string, today: string): { ok: true; value: EventInput } | { ok: false; error: InputError } {
  const b = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const title = plain(b.title, EVENT_LIMITS.title);
  if (!title) return { ok: false, error: "bad_title" };
  const date = b.date;
  if (!isDay(date) || date < addDays(today, -3650) || date > addDays(today, 3 * 366)) return { ok: false, error: "bad_date" };
  const time = plain(b.time, EVENT_LIMITS.time);
  if (!time) return { ok: false, error: "bad_time" };
  const place = plain(b.place, EVENT_LIMITS.place);
  if (!place) return { ok: false, error: "bad_place" };
  const description = plain(b.description, EVENT_LIMITS.description);
  if (!description) return { ok: false, error: "bad_description" };

  // Pictures come from the website's own media library.
  const image = typeof b.image === "string" ? safeUrl(b.image) : null;
  const uploads = `${site.replace(/\/+$/, "")}/wp-content/uploads/`;
  if (!image || !image.startsWith(uploads) || !/\.(jpe?g|png|webp|gif)$/i.test(image) || image.includes("..") || /[?#]/.test(image)) {
    return { ok: false, error: "bad_image" };
  }

  let mapUrl = "";
  const mapAddress = b.mapAddress === undefined || b.mapAddress === "" ? "" : plain(b.mapAddress, EVENT_LIMITS.mapAddress);
  if (mapAddress === null) return { ok: false, error: "bad_map" };
  if (mapAddress) {
    // The map the app builds passes the same check as any other link, so the app always knows it again.
    const built = safeUrl(mapUrlFor(mapAddress));
    if (!built) return { ok: false, error: "bad_map" };
    mapUrl = built;
  } else if (typeof b.mapUrl === "string" && b.mapUrl !== "") {
    const m = safeUrl(b.mapUrl);
    if (!m || !/^https:\/\/(www\.)?google\.com\/maps[/?]/.test(m)) return { ok: false, error: "bad_map" };
    mapUrl = m;
  }

  const button = b.button;
  let link = "";
  let buttonText: string;
  let campaign: EventInput["campaign"] = null;
  if (button === "signup") {
    buttonText = SIGNUP_BUTTON;
    const c = b.campaign && typeof b.campaign === "object" && !Array.isArray(b.campaign) ? (b.campaign as Record<string, unknown>) : null;
    if (c?.kind === "existing" && typeof c.id === "string" && CAMPAIGN_ID.test(c.id)) campaign = { kind: "existing", id: c.id };
    else if (c?.kind === "new") {
      // An empty name means "use the event's title and date".
      const name = c.name === undefined || c.name === "" ? "" : plain(c.name, EVENT_LIMITS.campaignName);
      if (name === null) return { ok: false, error: "bad_campaign" };
      campaign = { kind: "new", name };
    } else return { ok: false, error: "bad_campaign" };
  } else if (button === "link") {
    const l = typeof b.link === "string" ? safeUrl(b.link.trim()) : null;
    if (!l) return { ok: false, error: "bad_link" };
    link = l;
    const t = b.buttonText === undefined || b.buttonText === "" ? LINK_BUTTON : plain(b.buttonText, EVENT_LIMITS.buttonText);
    if (!t) return { ok: false, error: "bad_button" };
    buttonText = t;
  } else return { ok: false, error: "bad_button" };

  return {
    ok: true,
    value: { date, time, title, description, place, image, mapAddress: mapAddress ?? "", mapUrl, button, link, buttonText, campaign },
  };
}

/** The website's fields for a checked event. Text is HTML-escaped: the website shows it as HTML. */
export function storedFields(v: EventInput, link: string, keep: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  // Keys someone added by hand that the app doesn't use are kept.
  for (const [k, val] of Object.entries(keep)) if (!(KEYS as readonly string[]).includes(k)) out[k] = val;
  return {
    ...out,
    date: v.date,
    time: escapeHtml(v.time),
    title: escapeHtml(v.title),
    description: escapeHtml(v.description),
    ticketLink: link,
    promoImageUrl: v.image,
    googleMapsEmbedUrl: v.mapUrl,
    locationName: escapeHtml(v.place),
    buttonText: escapeHtml(v.buttonText),
  };
}

/** A fresh handle for a new event. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return "e" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** A short fingerprint of the three lists as they stand. */
export async function versionOf(parts: string[]): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("\u0000"))));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
