// A volunteer's own link for logging hours, for people without an app account (Seth, Dec 23 2026: staff "will be able to
// send out a link, have the person do it, and then approve it"). /hours#<token> opens the page; the token is after the #,
// so it never reaches a server log or another website, and the page sends it in the body of each call here.
//
//   POST /api/hours-link/open         {token}: this person's hours
//   POST /api/hours-link/log          {token, day, hours, kind, place, details, agree?}
//   POST /api/hours-link/undo         {token, ref}
//   POST /api/hours-link/certificate  {token, period}: the PDF
//
// The token is the Contact Id and an end date, sealed with the app's key, so it shows neither and can't be made up or
// changed. It opens nothing else: it never signs anyone in, and the page shows a first name, these hours and the
// certificate only. Whoever holds the link can use it until it ends, so nothing sent through it counts until staff approve it.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { jsonObject, requireAppWrite } from "./guard";
import { sendCertificate, sendHours, showHours, undoHours } from "./hours";
import { network, noInput, wait } from "./member";
import { slowDown, type Limit, type MC } from "./member-store";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import { LINK_DAYS } from "../src/lib/volunteer-hours";

const PREFIX = "WCFH1.";
const CONTACT = /^(003[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?|003SAMPLE[0-9]{7})$/;

/** The page's address for one volunteer, and the last day it works (Unix seconds). */
export async function makeHoursLink(env: Env, origin: string, contactId: string): Promise<{ url: string; until: number }> {
  if (!CONTACT.test(contactId)) throw new Error("not a contact id");
  const until = now() + LINK_DAYS * 86400;
  return { url: `${origin}/hours#${PREFIX}${await seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "hours-link", c: contactId, x: until }))}`, until };
}

/** The Contact a token was made for; "ended" when its time is up; null for anything that isn't one of ours. */
export async function readHoursToken(env: Env, token: unknown): Promise<string | "ended" | null> {
  if (typeof token !== "string" || token.length > 400 || !token.startsWith(PREFIX)) return null;
  const body = token.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]{20,}$/.test(body)) return null;
  try {
    const r = JSON.parse(await open(env.TOKEN_ENC_KEY, body)) as { p?: unknown; c?: unknown; x?: unknown };
    if (r.p !== "hours-link" || typeof r.c !== "string" || !CONTACT.test(r.c) || typeof r.x !== "number") return null;
    return r.x >= now() ? r.c : "ended";
  } catch {
    return null;
  }
}

/** Every call from one network, a bad token included. An office can share one. */
const LINK_LIMIT: Limit = { free: 300, capS: 300 };

export const hoursLink = new Hono<{ Bindings: Env; Variables: MemberVars }>();

const step = (path: string, run: (c: MC, contactId: string, rest: Record<string, unknown>) => Promise<Response>) =>
  hoursLink.post(path, requireAppWrite, noInput, async (c) => {
    const w = await slowDown(c.env, "hours-link", network(c), LINK_LIMIT);
    if (w) return wait(c, w);
    const { token, ...rest } = (await jsonObject(c)) ?? {};
    const who = await readHoursToken(c.env, token);
    if (who === null || who === "ended") return c.json({ error: who === "ended" ? "link_ended" : "bad_link" }, 404);
    return run(c, who, rest);
  });

const only = (o: Record<string, unknown>, ...keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
step("/open", async (c, id, rest) => (only(rest) ? showHours(c, id) : c.json({ error: "bad_request" }, 400)));
step("/log", (c, id, rest) => sendHours(c, id, rest, "link"));
step("/undo", (c, id, rest) => undoHours(c, id, rest, "link"));
step("/certificate", async (c, id, rest) => (only(rest, "period") ? sendCertificate(c, id, rest.period) : c.json({ error: "bad_request" }, 400)));
