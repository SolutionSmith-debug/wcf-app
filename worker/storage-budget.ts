// App storage budget. Dog handlers' training photos and videos live in Cloudflare R2, and the card on file
// must never be charged for them (Seth, Dec 21 2026). Cloudflare can't cap R2 spending (its spending limits
// cover Workers and Durable Objects only, Dec 2026), so the app keeps itself inside the free allowance and
// refuses new uploads before the line.
//
// Free every month (R2 Standard): 10 GB-month stored, 1 million class A operations (writes, lists) and
// 10 million class B operations (reads). Downloads are free.
//
// Stored space is billed on each day's peak, averaged over the month, so keeping the total under STOP_BYTES at
// all times keeps it free. Finished files are rows in media_objects. An upload under way holds room for its full
// size until it finishes, is thrown away, or the hold expires (RESERVE_S: longer than the bucket's rule that
// clears unfinished uploads after a day). A daily check lists the bucket and corrects the rows.
//
// Operations are counted per calendar month (UTC) and stop below half the free amount: Cloudflare's billing month
// need not start on the 1st, and any billing month overlaps at most two calendar months.

import { deliver } from "./mail";
import { now } from "./session";
import type { Env } from "./types";
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, type StorageUse } from "../src/lib/handler";

/** "GB" read as 10^9 bytes, the smaller of the two readings. */
export const FREE_BYTES = 10e9;
export const STOP_BYTES = 9e9;
export const WARN_BYTES = 7.5e9;
export const FREE_WRITES = 1_000_000;
export const STOP_WRITES = 450_000;
export const FREE_READS = 10_000_000;
export const STOP_READS = 4_500_000;
/** Operations count as "near" from this share of the stop line. */
const WARN_SHARE = 2 / 3;
export const RESERVE_S = 2 * 86_400;
const ALERT_KEY = "media_alert";

/**
 * The free allowance is for the whole Cloudflare account, and two copies of the app use it: the development site and the live
 * app, each with its own bucket and its own counts. MEDIA_SHARE is this copy's part in percent, so the two together stay under
 * the lines above. Unset = all of it; anything that isn't 1 to 100 = the smallest part, never more than was meant.
 */
function lines(env: Env): { bytes: number; warn: number; writes: number; reads: number } {
  const set = (env.MEDIA_SHARE ?? "").trim(), n = /^\d{1,3}$/.test(set) ? Number(set) : 0;
  const pct = set === "" ? 100 : n >= 1 && n <= 100 ? n : 1;
  const part = (whole: number) => Math.floor((whole * pct) / 100);
  return { bytes: part(STOP_BYTES), warn: part(WARN_BYTES), writes: part(STOP_WRITES), reads: part(STOP_READS) };
}

export const monthOf = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 7);

/** Hold room for an upload before it starts. False when it would pass the stop line. */
export async function reserve(env: Env, key: string, bytes: number): Promise<boolean> {
  const t = now();
  const r = await env.DB.prepare(
    `INSERT INTO media_reserved (key, bytes, expires_at)
     SELECT ?1, ?2, ?3
     WHERE (SELECT COALESCE(SUM(bytes), 0) FROM media_objects)
         + (SELECT COALESCE(SUM(bytes), 0) FROM media_reserved WHERE expires_at > ?4) + ?2 <= ?5`,
  ).bind(key, bytes, t + RESERVE_S, t, lines(env).bytes).run();
  return r.meta.changes === 1;
}

/** The upload finished: the file now counts at its real size. */
export async function stored(env: Env, key: string, bytes: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM media_reserved WHERE key = ?").bind(key),
    env.DB.prepare("INSERT OR REPLACE INTO media_objects (key, bytes, at) VALUES (?, ?, ?)").bind(key, bytes, now()),
  ]);
}

/** The member stopped an upload: give its room back. A finished file keeps counting until it is deleted. */
export async function unreserve(env: Env, key: string): Promise<void> {
  await env.DB.prepare("DELETE FROM media_reserved WHERE key = ?").bind(key).run();
}

/** The upload was thrown away, or the file deleted. */
export async function released(env: Env, key: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM media_reserved WHERE key = ?").bind(key),
    env.DB.prepare("DELETE FROM media_objects WHERE key = ?").bind(key),
  ]);
}

const DROP = "media_drop:";
/**
 * Delete a file whose record is already gone. It is written down first, so one that won't go now is tried again by the daily
 * run and never sits in storage with nothing pointing at it. False when that is still to come.
 */
export async function dropFile(env: Env, key: string): Promise<boolean> {
  await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, '1', ?)").bind(DROP + key, now()).run();
  try {
    if (!env.MEDIA) return false;
    await env.MEDIA.delete(key);
    await released(env, key);
    await env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(DROP + key).run();
    return true;
  } catch (e) {
    console.error("storage_delete_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    return false;
  }
}

/**
 * Count storage operations before making them. False, with nothing counted, when they would pass this month's
 * stop line. moreWrites: writes that must still fit afterwards (the rest of an upload).
 */
export async function takeOps(env: Env, writes: number, reads: number, moreWrites = 0): Promise<boolean> {
  const line = lines(env);
  const r = await env.DB.prepare(
    `INSERT INTO media_ops (month, class_a, class_b, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (month) DO UPDATE SET class_a = class_a + ?2, class_b = class_b + ?3, updated_at = ?4
     WHERE class_a + ?2 + ?5 <= ?6 AND class_b + ?3 <= ?7`,
  ).bind(monthOf(), writes, reads, now(), moreWrites, line.writes, line.reads).run();
  return r.meta.changes === 1;
}

/** Where storage stands now. */
export async function storageUse(env: Env): Promise<StorageUse> {
  const t = now();
  const month = monthOf();
  const [s, r, o] = await env.DB.batch<Record<string, number>>([
    env.DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS n, COUNT(*) AS c FROM media_objects"),
    env.DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM media_reserved WHERE expires_at > ?").bind(t),
    env.DB.prepare("SELECT class_a AS a, class_b AS b FROM media_ops WHERE month = ?").bind(month),
  ]);
  const storedBytes = s.results[0]?.n ?? 0, reservedBytes = r.results[0]?.n ?? 0;
  const writes = o.results[0]?.a ?? 0, reads = o.results[0]?.b ?? 0;
  const used = storedBytes + reservedBytes, line = lines(env);
  const level: StorageUse["level"] =
    used + MAX_VIDEO_BYTES > line.bytes || writes >= line.writes || reads >= line.reads ? "full"
    : used >= line.warn || writes >= line.writes * WARN_SHARE || reads >= line.reads * WARN_SHARE ? "near"
    : "ok";
  return {
    storedBytes, reservedBytes, files: s.results[0]?.c ?? 0, freeBytes: FREE_BYTES, stopBytes: line.bytes,
    month, writes, reads, freeWrites: FREE_WRITES, stopWrites: line.writes, freeReads: FREE_READS, stopReads: line.reads, level,
  };
}

/** Whether a handler can send a photo right now. The page says so before they pick a file. */
export function roomForPhoto(u: StorageUse): boolean {
  return u.storedBytes + u.reservedBytes + MAX_PHOTO_BYTES <= u.stopBytes && u.writes + 10 <= u.stopWrites && u.reads + 10 <= u.stopReads;
}

const RANK = { ok: 0, near: 1, full: 2 } as const;

/**
 * Email the WCF admin address once when storage gets near the line, and once more when it is full. Coming back
 * down is noted without an email, so the next rise sends one again.
 */
export async function checkStorageAlert(env: Env): Promise<void> {
  try {
    const u = await storageUse(env);
    const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(ALERT_KEY).first<{ value: string }>();
    const last: StorageUse["level"] = row?.value === "near" || row?.value === "full" ? row.value : "ok";
    if (u.level === last) return;
    // Only one request moves the level, so two uploads finishing together send one email.
    const moved = await env.DB.prepare(
      `INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = ?2, updated_at = ?3 WHERE value = ?4`,
    ).bind(ALERT_KEY, u.level, now(), last).run();
    if (moved.meta.changes !== 1 || RANK[u.level] <= RANK[last]) return;
    const to = (env.STAFF_ALERT_TO ?? "").trim().toLowerCase();
    if (!to) {
      console.warn("storage_alert_no_address", u.level);
      return;
    }
    await deliver(env, "storage", to, { ...alertMail(u), ...(env.APP_ORIGIN ? { button: { text: "See photos and videos", url: `${env.APP_ORIGIN}/service-dog/uploads?show=media` } } : {}), from: "admin" });
  } catch (e) {
    console.error("storage_alert_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
  }
}

const gb = (n: number) => (n / 1e9).toFixed(1);
const count = (n: number) => n.toLocaleString("en-US");

export function alertMail(u: StorageUse): { subject: string; lead: string; after: string[] } {
  const full = u.level === "full";
  return {
    subject: full ? "WCF app: photo and video storage is full" : "WCF app: photo and video storage is filling up",
    lead: `Dog handlers' training photos and videos in the WCF app now use ${gb(u.storedBytes + u.reservedBytes)} GB of the ${gb(u.freeBytes)} GB that Cloudflare stores for free.`,
    after: [
      full
        ? `The app stops taking new photos and videos before ${gb(u.stopBytes)} GB, so the card on file isn't charged. Long videos may already be refused.`
        : `The app stops taking new photos and videos at ${gb(u.stopBytes)} GB, so the card on file isn't charged.`,
      `This month the app has made ${count(u.writes)} storage writes (it stops at ${count(u.stopWrites)}) and ${count(u.reads)} reads (it stops at ${count(u.stopReads)}).`,
      "Receipts and dog records aren't affected: they're kept in Salesforce.",
      "To make room, delete videos you no longer need on the Handler uploads page: choose Photos and videos, and the largest come first. The numbers are there too.",
    ],
  };
}

/** Count without a limit: the daily check has to run. */
async function countWrites(env: Env, writes: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO media_ops (month, class_a, class_b, updated_at) VALUES (?1, ?2, 0, ?3)
     ON CONFLICT (month) DO UPDATE SET class_a = class_a + ?2, updated_at = ?3`,
  ).bind(monthOf(), writes, now()).run();
}

/**
 * Daily: list the bucket and correct the rows, so files added or removed outside the app still count, then
 * drop expired holds and old monthly counts, and send an alert if one is due.
 */
export async function storageDaily(env: Env): Promise<void> {
  const bucket = env.MEDIA;
  if (bucket) {
    const due = (await env.DB.prepare("SELECT key FROM app_state WHERE key LIKE 'media_drop:%' LIMIT 200").all<{ key: string }>()).results;
    for (const { key } of due) await dropFile(env, key.slice(DROP.length));
    const started = now();
    const listed = new Map<string, number>();
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await bucket.list({ cursor, limit: 1000 });
      pages++;
      for (const o of page.objects) listed.set(o.key, o.size);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor && pages < 100);
    await countWrites(env, pages);
    if (cursor) {
      console.error("storage_list_too_long", pages);
    } else {
      const rows = (await env.DB.prepare("SELECT key, bytes, at FROM media_objects").all<{ key: string; bytes: number; at: number }>()).results;
      const known = new Map(rows.map((r) => [r.key, r]));
      const fix: D1PreparedStatement[] = [];
      for (const [key, bytes] of listed) {
        const r = known.get(key);
        if (!r || r.bytes !== bytes) fix.push(env.DB.prepare("INSERT OR REPLACE INTO media_objects (key, bytes, at) VALUES (?, ?, ?)").bind(key, bytes, r?.at ?? started));
      }
      // A row written after the list began may be a file that finished meanwhile: leave it for tomorrow.
      for (const r of rows) if (!listed.has(r.key) && r.at < started) fix.push(env.DB.prepare("DELETE FROM media_objects WHERE key = ? AND at < ?").bind(r.key, started));
      for (let i = 0; i < fix.length; i += 50) await env.DB.batch(fix.slice(i, i + 50));
      if (fix.length) console.warn("storage_rows_corrected", fix.length);
    }
  }
  const oldest = new Date();
  oldest.setUTCMonth(oldest.getUTCMonth() - 13);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM media_reserved WHERE expires_at <= ?").bind(now()),
    env.DB.prepare("DELETE FROM media_ops WHERE month < ?").bind(monthOf(oldest.getTime())),
  ]);
  await checkStorageAlert(env);
}
