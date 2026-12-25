// A photo or video is finished in the app's storage and then recorded in Salesforce. When the answer to that is lost, nobody
// knows whether the record is there. Deleting the file then would leave a record of a video that is gone, so it is kept and
// written down here, and the daily run asks Salesforce about it: a file no record names is deleted then, never on a guess.

import { HANDLER_BASE } from "./handler-data";
import { serviceFetch } from "./member-data";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import { released } from "./storage-budget";
import type { Env } from "./types";

const MARK = "media_unsure:";
const DAY_S = 86_400;

/** True when Salesforce may have saved it all the same: it didn't answer, or the answer was no use. A plain refusal saved nothing. */
export const maybeSaved = (e: unknown): boolean =>
  e instanceof SalesforceError ? e.code === "upstream" && !e.apexCode : e instanceof TypeError || e instanceof DOMException;

/** Keep this file for now, and have the daily run ask about it. */
export async function askLater(env: Env, key: string): Promise<void> {
  await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, '1', ?)").bind(MARK + key, now()).run()
    .catch((e: unknown) => console.error("media_unsure_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown"));
}

/** Daily: settles the files from more than a day ago. Without a clear answer about a file, it stays and is asked about again tomorrow. */
export async function settleUnsure(env: Env): Promise<void> {
  if (!env.MEDIA) return;
  const rows = (await env.DB.prepare("SELECT key FROM app_state WHERE key LIKE ? AND updated_at < ? LIMIT 50").bind(`${MARK}%`, now() - DAY_S).all<{ key: string }>()).results;
  for (const row of rows) {
    const key = row.key.slice(MARK.length);
    const res = await serviceFetch(env, "/stored", { base: HANDLER_BASE, query: { key } });
    const said = res.ok ? ((await res.json()) as { key?: unknown; named?: unknown } | null) : null;
    if (said?.key !== key || typeof said.named !== "boolean") throw new Error("a kept file could not be checked");
    if (!said.named) {
      await env.MEDIA.delete(key);
      await released(env, key);
    }
    await env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(row.key).run();
  }
}
