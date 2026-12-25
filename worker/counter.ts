// One look at a flood count (flood.ts has the whole picture). On its own, so the sign-in checks can use it.

import type { Counter } from "./types";

/** app_state: the last time a flood was turned away. The hourly check (watch.ts) reads it. */
export const FLOOD_SEEN = "flood_seen";

/** False = over the count. A missing or broken counter never keeps anyone out. */
export async function under(counter: Counter | undefined, key: string, weight = 1): Promise<boolean> {
  if (!counter) return true;
  try {
    return (await counter.limit(weight === 1 ? { key } : { key, delta: weight })).success;
  } catch (e) {
    console.error("flood_count_failed", e instanceof Error ? e.message : "unknown");
    return true;
  }
}
