// Small notes the app keeps for itself in D1 (app_state): a cursor, a last time. Never anything about a person.

import { now } from "./session";
import type { Env } from "./types";

export async function getState(env: Env, key: string): Promise<{ value: string; at: number } | null> {
  const r = await env.DB.prepare("SELECT value, updated_at FROM app_state WHERE key = ?").bind(key).first<{ value: string; updated_at: number }>();
  return r ? { value: r.value, at: r.updated_at } : null;
}
export async function setState(env: Env, key: string, value: string, t = now()): Promise<void> {
  await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, updated_at = ?3")
    .bind(key, value, t).run();
}
export async function dropState(env: Env, ...keys: string[]): Promise<void> {
  for (const k of keys) await env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(k).run();
}
