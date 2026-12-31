// Turning away a flood before it costs anything (Seth, Dec 24 2026: "impervious to DDoS attacks as far as we can be").
//
// Cloudflare absorbs large network attacks before they reach this Worker. This file is for what gets through: requests that
// look ordinary, far too many of them. In order, cheapest first, all before the database or Salesforce is asked anything:
//   1. One network: NET_LIMIT. Wide enough for a whole class, an office or an event on one connection.
//   2. Anyone not signed in: DOOR_LIMIT for one network, then DOOR_ALL_LIMIT for everyone together, so a flood of strangers
//      may close sign-in for a minute but never the app for people already in it. Each area (sign-in, a dog's emergency
//      page, hours links, stopping reminders, agents) has its own count, so one being flooded doesn't close the others.
//   3. One signed-in person: PERSON_LIMIT, and a slower pace after a very large day (member-store.ts).
// Our own cookies are signed (crypto.ts signedToken), so a made-up one counts as a stranger's.
//
// The counts are Cloudflare's rate limiting binding: kept near the visitor, about right rather than exact, nothing written
// to D1. A network is scrambled one way before it is a key, as the privacy notice says. If a count can't be read, people get in.
// What can only be done on WCF's own web address (Cloudflare's own rules) is in the README, "Floods of traffic".

import type { Context, MiddlewareHandler } from "hono";
import { useMock } from "./data";
import { setState } from "./app-state";
import { FLOOD_SEEN, under } from "./counter";
import { mac } from "./crypto";
import { network } from "./member";
import { hasMemberCookie, type MC } from "./member-store";
import { hasStaffCookie } from "./session";
import type { Env, Vars } from "./types";

type C = Context<{ Bindings: Env; Variables: Vars }>;

const WAIT_S = 60;

/** Which count a stranger's request goes on, or null for the pages and files anyone may load. */
export function doorOf(path: string): string | null {
  if (path.startsWith("/api/tag/")) return "tag";
  if (path.startsWith("/api/hours-link/")) return "hours";
  if (path === "/api/stop-reminders") return "stop";
  if (path === "/mcp" || path.startsWith("/mcp/") || path.startsWith("/oauth/") || path.startsWith("/.well-known/")) return "agents";
  if (path.startsWith("/api/") || path.startsWith("/auth/")) return "signin";
  return null;
}

let noted = 0;
/** Leave word for the hourly check, at most once a minute from each copy of the Worker. */
function note(c: C): void {
  const t = Date.now();
  if (t - noted < WAIT_S * 1000) return;
  noted = t;
  console.warn("flood_turned_away");
  c.executionCtx.waitUntil(setState(c.env, FLOOD_SEEN, "1").catch(() => undefined));
}

/** A person who opened a page reads this, so it has the crisis lines. */
const PAGE = "WCF's app is getting far more visits than usual. Wait a minute, then reload this page.\n\n"
  + "If you are in crisis: call 988 and press 1, text 838255, or call 911. Those lines don't use this app.\n";

function turnAway(c: C, page: boolean) {
  note(c);
  c.header("Retry-After", String(WAIT_S));
  c.header("Cache-Control", "no-store");
  return page ? c.text(PAGE, 429) : c.json({ error: "busy", seconds: WAIT_S }, 429);
}

export const floodGate: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  // Cloudflare always says where a request came from. Without that this is a test or someone's own computer.
  if (!c.req.header("CF-Connecting-IP") || useMock(c.env, c.req.url)) return next();
  const net = await mac(c.env.TOKEN_ENC_KEY, "flood", network(c as unknown as MC)), door = doorOf(c.req.path), page = door === null;
  if (!(await under(c.env.NET_LIMIT, `${page ? "page" : "api"} ${net}`))) return turnAway(c, page);
  if (door && !(await hasStaffCookie(c)) && !(await hasMemberCookie(c as unknown as MC))) {
    if (!(await under(c.env.DOOR_LIMIT, `${door} ${net}`))) return turnAway(c, false);
    if (!(await under(c.env.DOOR_ALL_LIMIT, door))) return turnAway(c, false);
  }
  return next();
};
