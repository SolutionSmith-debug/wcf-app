// The signed-in person's track, for laying out their menu (src/lib/tracks.ts). Asked of Salesforce as that person
// (WCF_AppApi GET /me). myTrack only lays out the app: every page's own answer from Salesforce decides access. Where the app's own
// list has no such answer, trackNow asks who this is for that one request, and no answer means no.

import { createMiddleware } from "hono/factory";
import { useMock } from "./data";
import { handleSfError, type C } from "./guard";
import { apex } from "./salesforce";
import type { Env, Vars } from "./types";
import { MENU_ROLES, NO_TRACK, isTrackKey, type MyTrack } from "../src/lib/tracks";

const KEEP_MS = 5 * 60_000;
/** A slow Salesforce never holds up opening the app: after this the whole menu shows, as it does for leadership. */
const WAIT_MS = 2_500;
/** Salesforce didn't say who this is, which the pages treat differently from leadership (src/lib/page-access.ts). */
const NOT_SAID: MyTrack = { ...NO_TRACK, unread: true };
const kept = new Map<string, { at: number; value: MyTrack }>();

export function cleanMyTrack(x: unknown): MyTrack {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const roles = Array.isArray(o.roles) ? o.roles : [];
  return { track: isTrackKey(o.track) ? o.track : null, roles: MENU_ROLES.filter((r) => roles.includes(r)), flags: o.flags === true };
}

export async function myTrack(c: C): Promise<MyTrack> {
  const s = c.get("session");
  const key = `${s.sfOrgId}:${s.sfUserId}`;
  const had = kept.get(key);
  if (had && Date.now() - had.at < KEEP_MS) return had.value;
  // Salesforce saying no, or being down, is for the page that follows to say in its own words.
  const asked = apex<unknown>(c.env, s, "GET", "/me").then((answer) => {
    const value = cleanMyTrack(answer);
    if (kept.size > 500) kept.clear();
    kept.set(key, { at: Date.now(), value });
    return value;
  }).catch(() => NOT_SAID);
  // A late answer still finishes and is kept for the next page.
  c.executionCtx.waitUntil(asked);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<MyTrack>((r) => { timer = setTimeout(() => r(NOT_SAID), WAIT_MS); });
  try {
    return await Promise.race([asked, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Who this is, asked of Salesforce for this request and never from what was kept. It throws when Salesforce refuses or doesn't answer. */
export const trackNow = async (c: C): Promise<MyTrack> =>
  useMock(c.env, c.req.url) ? mockMyTrack(c.env) : cleanMyTrack(await apex<unknown>(c.env, c.get("session"), "GET", "/me"));

/** For a route whose answer doesn't come from Salesforce: only for whoever `may`. */
export const onlyFor = (may: (m: MyTrack) => boolean) => createMiddleware<{ Bindings: Env; Variables: Vars }>(async (c, next) => {
  try {
    if (!may(await trackNow(c))) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});

/** Sample data: leadership, or the track named in DEV_MOCK_TRACK. */
export function mockMyTrack(env: Env): MyTrack {
  return isTrackKey(env.DEV_MOCK_TRACK) ? { ...NO_TRACK, track: env.DEV_MOCK_TRACK } : { ...NO_TRACK, roles: ["WCF_Fitness_Viewer", "WCF_Lab_Viewer", "WCF_Donor_Pages", "WCF_Executive_Roadmap", "WCF_Development", "WCF_Spending_Admin", "WCF_Store_Orders", "WCF_Shop_Manager", "WCF_Board_Secretary", "WCF_Super_Admin"], flags: true };
}

/** Their track was just changed on the Staff access page. */
export function forgetMyTrack(sfUserId: string): void {
  for (const k of kept.keys()) if (k.endsWith(`:${sfUserId}`)) kept.delete(k);
}
