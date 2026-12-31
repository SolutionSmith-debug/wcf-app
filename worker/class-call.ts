// The Zoom class inside the app: a page of ours frames Zoom's own web screen (its Meeting SDK, public/zoom-room/).
//
// OFF unless ZOOM_IN_APP is "1" and both ZOOM_SDK_KEY and ZOOM_SDK_SECRET (Worker secrets) are set. Nobody at WCF has approved it for real members: it is
// tried on the dev site first, and the member notices don't describe it yet. "Join on Zoom" in its own tab always stays.
//
// What leaves here: a signature for one meeting that ends in two hours, and what was already in that person's own Zoom link. The
// secret stays here, nothing is saved, and the log never gets a link, a key or a signature.

import type { CallRoom } from "../src/lib/class-call";
import { b64url } from "./crypto";
import type { Env } from "./types";

export const callOpen = (env: Env): boolean => env.ZOOM_IN_APP === "1" && !!env.ZOOM_SDK_KEY && !!env.ZOOM_SDK_SECRET;

/** The framed page and Zoom's files under it. */
export const isRoom = (path: string): boolean => path.startsWith("/zoom-room/");
/** The room's own rules: it may talk to Zoom and run Zoom's code (served by us), and only our own pages may frame it. */
export const ROOM_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; connect-src 'self' https://zoom.us https://*.zoom.us wss://*.zoom.us; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.zoom.us; media-src 'self' blob:; font-src 'self' data:; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'";
/** Pages that may hold a call: the browser still asks before it opens a camera or a microphone. */
export const callPage = (path: string): boolean => isRoom(path) || path.startsWith("/member") || path === "/resiliency/present" || path.startsWith("/board/meeting/");

const enc = new TextEncoder();
const part = (o: object) => b64url(enc.encode(JSON.stringify(o)));
const LASTS_S = 2 * 3600;

/** Zoom's signature for one meeting (HS256). role: 1 = host, 0 = someone in the class. */
export async function signRoom(key: string, secret: string, meeting: string, role: 0 | 1, at = Math.floor(Date.now() / 1000)): Promise<string> {
  // Half a minute back, so a clock that differs from Zoom's a little doesn't make it "not valid yet".
  const iat = at - 30, exp = at + LASTS_S;
  const said = `${part({ alg: "HS256", typ: "JWT" })}.${part({ appKey: key, sdkKey: key, mn: meeting, role, iat, exp, tokenExp: exp })}`;
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${said}.${b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(said))))}`;
}

/** The room for someone's own Zoom link (already checked to be Zoom's): /w/ or /j/ for a member with a registration, /s/ for the host with a key. null = that link can't open one. */
export async function roomFor(env: Env, link: string, as: "member" | "host", who: { name: string; email: string }, pass = ""): Promise<CallRoom | null> {
  if (!callOpen(env)) return null;
  const u = new URL(link), m = (as === "host" ? /^\/s\/(\d{9,12})$/ : /^\/[wj]\/(\d{9,12})$/).exec(u.pathname);
  const tk = u.searchParams.get("tk") ?? "", zak = u.searchParams.get("zak") ?? "";
  if (!m || !(as === "host" ? zak : tk)) return null;
  return {
    key: env.ZOOM_SDK_KEY!, signature: await signRoom(env.ZOOM_SDK_KEY!, env.ZOOM_SDK_SECRET!, m[1], as === "host" ? 1 : 0),
    meeting: m[1], pass: pass || (u.searchParams.get("pwd") ?? ""), ...who, tk: as === "host" ? "" : tk, zak: as === "host" ? zak : "",
  };
}
/** The room for a meeting nobody registers for, such as the board's (member-board.ts): Zoom's join link and its passcode, for someone who isn't the host. */
export async function guestRoom(env: Env, link: string, who: { name: string; email: string }, pass: string): Promise<CallRoom | null> {
  const m = callOpen(env) ? /^\/j\/(\d{9,12})$/.exec(new URL(link).pathname) : null;
  return m && { key: env.ZOOM_SDK_KEY!, signature: await signRoom(env.ZOOM_SDK_KEY!, env.ZOOM_SDK_SECRET!, m[1], 0), meeting: m[1], pass, ...who, tk: "", zak: "" };
}
