// Keeping some of Salesforce's daily calls back (Seth, Dec 24 2026). Everything WCF does shares one daily number of calls into
// Salesforce: this app, the website's forms, the reports. If it runs out, safety notices stop too. So every 5 minutes the app
// asks how much is used, and near the end members' pages stop reading and say to try again. Staff, safety notices, a dog's
// emergency page and anything a member sends or saves keep going.
//
// Salesforce says it in a header (Sforce-Limit-Info) on its own REST answers, but not on answers from our Apex classes
// (checked in LetterFix, Dec 24 2026), hence one small call of its own.

import { setState } from "./app-state";
import { KEEP_FROM, SF_USED, serviceCall, serviceReady } from "./member-data";
import { API_VERSION } from "./salesforce";
import type { Env } from "./types";

/** app_state: the last time members' reads were held. The hourly check (watch.ts) reads it. */
export const SF_HELD = "sf_calls_held";

/** "api-usage=10018/100000" as a share, or null when Salesforce didn't say. */
export function shareUsed(header: string | null): number | null {
  const m = /(?:^|[;,\s])api-usage=(\d{1,12})\/(\d{1,12})/.exec(header ?? "");
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
}

/** Every 5 minutes (index.ts). */
export async function lookAtRoom(env: Env): Promise<void> {
  if (!serviceReady(env)) return;
  const res = await serviceCall(env, `/services/data/${API_VERSION}/`, {}, undefined, 10_000, true);
  const used = shareUsed(res.headers.get("Sforce-Limit-Info"));
  await res.body?.cancel();
  if (used === null) return;
  await setState(env, SF_USED, String(Math.floor(used * 100)));
  if (used * 100 >= KEEP_FROM) await setState(env, SF_HELD, "1");
}
