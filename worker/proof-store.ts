// Proof for the leaderboards, kept in the app's storage (R2) until WCF decides, or while a member shows the video of a posted result (leaderboard.ts,
// leaderboard-staff.ts). It counts against the same free allowance as every other file (storage-budget.ts).

import { obj } from "./donor-data";
import { serviceFetch } from "./member-data";
import { now } from "./session";
import { released } from "./storage-budget";
import type { Env } from "./types";
import { SHOWN_VIDEO_BYTES } from "../src/lib/leaderboard";

export const LEADER_BASE = "/services/apexrest/wcfmemberleaders/v1";
const KEY = /^proof\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export const newProofKey = (): string => `proof/${crypto.randomUUID()}`;
export const isProofKey = (x: unknown): x is string => typeof x === "string" && KEY.test(x);

/** Deletes a proof file. Salesforce has already forgotten it, so nobody can open it: one that won't go now goes in the daily run. */
export async function dropProof(env: Env, key: unknown): Promise<void> {
  if (!isProofKey(key) || !env.MEDIA) return;
  try {
    await env.MEDIA.delete(key);
    await released(env, key);
  } catch (e) {
    console.error("proof_delete_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
  }
}

/** Whether one more video to show fits in the share of the storage these may take. Every proof counts, waiting ones too. */
export async function roomToShow(env: Env, bytes: number): Promise<boolean> {
  const r = await env.DB.prepare("SELECT (SELECT COALESCE(SUM(bytes), 0) FROM media_objects WHERE key LIKE 'proof/%') + (SELECT COALESCE(SUM(bytes), 0) FROM media_reserved WHERE key LIKE 'proof/%' AND expires_at > ?) AS n")
    .bind(now()).first<{ n: number }>();
  return (r?.n ?? 0) + bytes <= SHOWN_VIDEO_BYTES;
}

const DAY_S = 86_400;
/** Daily: deletes proof files no result names any more. Only when Salesforce answers in full, and never one from the last day. */
export async function sweepProofs(env: Env): Promise<void> {
  if (env.MEMBER_FITNESS !== "1" || !env.MEDIA) return;
  const old = (await env.DB.prepare("SELECT key FROM media_objects WHERE key LIKE 'proof/%' AND at < ? LIMIT 500").bind(now() - DAY_S).all<{ key: string }>()).results;
  if (old.length === 0) return;
  const res = await serviceFetch(env, "/proofs", { base: LEADER_BASE, query: {} });
  const keys = res.ok ? obj(await res.json()).keys : null;
  // 10,000 is the most Salesforce lists: a full list may be missing some.
  if (!Array.isArray(keys) || keys.length >= 10_000 || !keys.every(isProofKey)) throw new Error("the waiting proofs could not be read");
  const waiting = new Set<string>(keys);
  for (const { key } of old) if (!waiting.has(key)) await dropProof(env, key);
}
