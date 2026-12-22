// The website (WordPress at warriorschoice.org) for the Website events page. The Worker signs in to WordPress with
// an application password that belongs to one WordPress user set up for the app (WP_USER, WP_APP_PASSWORD: Worker
// secrets that WCF's admin sets; nobody else ever sees them). Only fixed addresses are called: the three event
// blocks named in the settings, the media library, and the host's "clear the page cache" button.
//
// Until the app goes live (Seth, Dec 21 2026) every event block it writes must be private or a draft in WordPress,
// so nothing it does can reach a visitor. WP_EVENTS_LIVE = "1" lifts that for the upcoming and past lists only; the
// held-back list is always private.

import { EVENT_LISTS, type EventList, type SiteImage } from "../src/lib/website-events";
import type { Env } from "./types";

const TIMEOUT_MS = 20_000;

export class WordPressError extends Error {
  constructor(readonly code: "wp_refused" | "wp_missing" | "wp_unavailable" | "wp_public_block" | "wp_filtered", message: string) {
    super(message);
  }
}

export interface WpConfig {
  /** https://warriorschoice.org (no trailing slash). */
  site: string;
  auth: string;
  blocks: Record<EventList, number>;
  live: boolean;
}

const BLOCK_ID = /^[1-9]\d{0,8}$/;

/** The website settings, or null when they aren't all set. */
export function wpConfig(env: Env): WpConfig | null {
  const site = (env.WP_SITE ?? "").trim().replace(/\/+$/, "");
  const ids = [env.WP_EVENTS_UPCOMING, env.WP_EVENTS_PAST, env.WP_EVENTS_HELD].map((x) => (x ?? "").trim());
  if (!site || !env.WP_USER || !env.WP_APP_PASSWORD || !ids.every((x) => BLOCK_ID.test(x))) return null;
  if (new Set(ids).size !== 3) return null;
  try {
    const u = new URL(site);
    if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/" || u.search || u.hash) return null;
  } catch {
    return null;
  }
  return {
    site,
    auth: `Basic ${btoa(`${env.WP_USER}:${env.WP_APP_PASSWORD}`)}`,
    blocks: { upcoming: Number(ids[0]), past: Number(ids[1]), held: Number(ids[2]) },
    live: env.WP_EVENTS_LIVE === "1",
  };
}

/** Only the website named in the settings, only over https, never following a redirect with the password. */
async function wp(cfg: WpConfig, method: "GET" | "POST", path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
  const res = await fetch(`${cfg.site}/wp-json${path}`, {
    method,
    headers: { Authorization: cfg.auth, Accept: "application/json", ...headers },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) throw new WordPressError("wp_refused", `wordpress ${res.status}`);
  if (res.status === 404) throw new WordPressError("wp_missing", `wordpress ${res.status}`);
  if (!res.ok) throw new WordPressError("wp_unavailable", `wordpress ${res.status}`);
  return res;
}

export interface Block {
  id: number;
  status: string;
  raw: string;
}

function okStatus(cfg: WpConfig, list: EventList, status: string): boolean {
  if (status === "private" || status === "draft") return true;
  return cfg.live && list !== "held" && status === "publish";
}

/** One event block's HTML as stored (not as shown). */
export async function readBlock(cfg: WpConfig, list: EventList): Promise<Block> {
  const id = cfg.blocks[list];
  const res = await wp(cfg, "GET", `/wp/v2/ux-blocks/${id}?context=edit&_fields=id,status,content`);
  const j = (await res.json().catch(() => null)) as { id?: unknown; status?: unknown; content?: { raw?: unknown } } | null;
  if (!j || j.id !== id || typeof j.status !== "string" || typeof j.content?.raw !== "string") {
    throw new WordPressError("wp_unavailable", "block answer without its content");
  }
  if (!okStatus(cfg, list, j.status)) throw new WordPressError("wp_public_block", `${list} block is ${j.status}`);
  return { id, status: j.status, raw: j.content.raw };
}

export async function readBlocks(cfg: WpConfig): Promise<Record<EventList, Block>> {
  const got = await Promise.all(EVENT_LISTS.map((l) => readBlock(cfg, l)));
  return { upcoming: got[0], past: got[1], held: got[2] };
}

/**
 * Save a block's HTML. WordPress may strip scripts from what some users save; the answer is checked, and if
 * WordPress changed anything the block is put back as it was and nothing is left half done.
 */
export async function writeBlock(cfg: WpConfig, list: EventList, before: string, raw: string): Promise<void> {
  const id = cfg.blocks[list];
  const send = async (content: string) => {
    const res = await wp(cfg, "POST", `/wp/v2/ux-blocks/${id}?context=edit&_fields=id,status,content`, JSON.stringify({ content }), {
      "Content-Type": "application/json",
    });
    return (await res.json().catch(() => null)) as { id?: unknown; status?: unknown; content?: { raw?: unknown } } | null;
  };
  const j = await send(raw);
  if (j?.id === id && j.content?.raw === raw) return;
  await send(before).catch(() => undefined);
  throw new WordPressError("wp_filtered", "WordPress changed what was saved");
}

/** Ask the host to clear its page cache, so visitors see the change now. False when it didn't. */
export async function flushCache(cfg: WpConfig): Promise<boolean> {
  try {
    await wp(cfg, "POST", "/wpaas/v1/flush-cache");
    return true;
  } catch {
    return false;
  }
}

// ── pictures ─────────────────────────────────────────────────────────────────

const str = (x: unknown) => (typeof x === "string" ? x : "");

/** The website's newest pictures, to choose from. Only addresses on the website itself. */
export async function recentImages(cfg: WpConfig): Promise<SiteImage[]> {
  const res = await wp(cfg, "GET", "/wp/v2/media?media_type=image&per_page=40&orderby=date&order=desc&_fields=id,source_url,alt_text,media_details");
  const rows = (await res.json().catch(() => [])) as unknown;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 40).flatMap((r): SiteImage[] => shapeImage(cfg, r));
}

function shapeImage(cfg: WpConfig, r: unknown): SiteImage[] {
  if (!r || typeof r !== "object") return [];
  const o = r as Record<string, unknown>;
  const uploads = `${cfg.site}/wp-content/uploads/`;
  const ok = (u: string) => u.startsWith(uploads) && /^[A-Za-z0-9\-._~%/:]+$/.test(u) && !u.includes("..") && /\.(jpe?g|png|webp|gif)$/i.test(u);
  const url = str(o.source_url);
  const id = typeof o.id === "number" && Number.isInteger(o.id) && o.id > 0 ? o.id : 0;
  if (!id || !ok(url)) return [];
  const sizes = (o.media_details as { sizes?: Record<string, { source_url?: unknown }> } | undefined)?.sizes ?? {};
  const thumb = [sizes.medium?.source_url, sizes.thumbnail?.source_url].map(str).find(ok) ?? url;
  return [{ id, url, thumb, alt: str(o.alt_text).slice(0, 200) }];
}

/** Add a picture to the website's media library. The bytes have already been checked and cleaned. */
export async function uploadImage(cfg: WpConfig, bytes: Uint8Array, type: "image/jpeg" | "image/png", name: string, alt: string): Promise<SiteImage> {
  const res = await wp(cfg, "POST", "/wp/v2/media?_fields=id,source_url,alt_text,media_details", bytes, {
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${name}"`,
  });
  const got = shapeImage(cfg, await res.json().catch(() => null));
  if (!got.length) throw new WordPressError("wp_unavailable", "upload answer without a picture");
  if (alt) {
    await wp(cfg, "POST", `/wp/v2/media/${got[0].id}`, JSON.stringify({ alt_text: alt }), { "Content-Type": "application/json" }).catch(() => undefined);
    got[0].alt = alt;
  }
  return got[0];
}
