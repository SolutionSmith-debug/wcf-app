// The 3D dog: guided lessons on dog anatomy and first aid, for signed-in staff and, on the development site, dog
// handlers (Seth, Dec 23 2026). No vet has approved the text yet: every screen says so, and handlersMayLook keeps it
// from real handlers.
//
// The 3D app is built somewhere else and never committed here (this repository is public). Its files sit in
// public/dog3d/ on the computer that deploys (gitignored; README "3D dog lessons"). Everything under /dog3d/ passes
// through dogFiles, which asks who is signed in before any file, the model included.

import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { useMock } from "./data";
import { needsProfile, requireSession, type C } from "./guard";
import { handlerInfo } from "./handler-data";
import { loadMember, type MC } from "./member-store";
import { loadSession, now } from "./session";
import { inSandbox } from "./shared-account";
import type { Env, Vars } from "./types";
import type { DogLesson, DogLessons, DogStep } from "../src/lib/dog-lessons";

const LESSON_ID = /^[a-z][a-z0-9-]{0,30}$/;
const isPage = (res: Response) => (res.headers.get("content-type") ?? "").includes("text/html");

const words = (x: unknown, max: number): string => (typeof x === "string" ? x.trim().slice(0, max) : "");

function shapeSteps(raw: unknown): DogStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).flatMap((x: unknown) => {
    const s = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const title = words(s.title, 160), text = words(s.text, 2000);
    if (!title || !text) return [];
    const sources = Array.isArray(s.sources) ? s.sources.slice(0, 10).map((v) => words(v, 300)).filter(Boolean) : [];
    return [{ title, text, note: words(s.note, 600) || null, sources }];
  });
}

/** The lesson list that came with the 3D files, field by field. null: this copy of the app has no 3D files. */
export function shapeLessons(raw: unknown): DogLesson[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).flatMap((x: unknown) => {
    const l = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof l.id !== "string" || !LESSON_ID.test(l.id) || typeof l.title !== "string" || !l.title.trim()) return [];
    return [{ id: l.id, title: words(l.title, 160), steps: shapeSteps(l.steps) }];
  });
}

async function installed(env: Env, url: string): Promise<DogLesson[] | null> {
  const res = await env.ASSETS.fetch(new Request(new URL("/dog3d/lessons.json", url)));
  // A file that isn't there comes back as the app's own page.
  if (!res.ok || isPage(res)) return null;
  try {
    return shapeLessons(await res.json());
  } catch {
    return null;
  }
}

const SAMPLE: DogLesson[] = [
  { id: "sample-one", title: "Sample lesson: parts of the paw", steps: [
    { title: "The pads", text: "Sample text. A paw has several pads.", note: "Sample note.", sources: ["Sample source"] },
    { title: "The nails", text: "Sample text. Each toe has a nail.", note: null, sources: [] },
  ] },
  { id: "sample-two", title: "Sample lesson: how a dog hears", steps: [{ title: "The ear", text: "Sample text. The ear has three parts.", note: null, sources: [] }] },
];

/** What came with this copy of the app. Sample mode lists made-up lessons when nothing did. */
export async function lessonList(env: Env, url: string): Promise<DogLessons> {
  const lessons = (await installed(env, url)) ?? (useMock(env, url) ? SAMPLE : null);
  return { ready: lessons !== null, lessons: lessons ?? [] };
}

/** The staff list also says whether handlers can see the drafts on this copy of the app, so its page says only what is true here. */
export async function staffLessons(env: Env, url: string): Promise<DogLessons> {
  return { ...(await lessonList(env, url)), handlersToo: handlersMayLook(env, url) };
}

/**
 * May handlers see the drafts here? Only where every member is made up: sample data, or a member side that reads a
 * Salesforce sandbox. On WCF's real Salesforce this is false whatever the settings say. Opening the lessons to real
 * handlers means changing this line, after a vet has approved the text.
 */
export const handlersMayLook = (env: Env, url: string): boolean => useMock(env, url) || inSandbox(env.SF_MEMBER_URL);

// The dog is a page and many files, and asking Salesforce "is this a handler?" for each would be slow. A yes is kept in
// this Worker's memory for ten minutes, by session. The session itself is still checked for every file.
const HANDLER_FOR_S = 600;
const handlers = new Map<string, number>();

async function handlerHere(c: MC): Promise<"yes" | "no" | "out" | "down"> {
  const m = await loadMember(c);
  if (typeof m === "string") return "out";
  if (!handlersMayLook(c.env, c.req.url)) return "no";
  if ((handlers.get(m.idHash) ?? 0) > now()) return "yes";
  try {
    const who = await handlerInfo(c.env, m.contactId, useMock(c.env, c.req.url));
    if (!who.handler && !who.approved) return "no";
  } catch {
    return "down";
  }
  if (handlers.size >= 500) handlers.clear();
  handlers.set(m.idHash, now() + HANDLER_FOR_S);
  return "yes";
}

export const dogLessons = new Hono<{ Bindings: Env; Variables: Vars }>();
dogLessons.use("*", requireSession);
dogLessons.get("/", async (c) => c.json(await staffLessons(c.env, c.req.url)));

/** Is this the 3D app's address, however it is spelled? The file server reads "%64og3d" as "dog3d", so this does too. */
export function isDogPath(url: string): boolean {
  let p = new URL(url).pathname;
  for (let i = 0; i < 4 && p.includes("%"); i++) {
    try {
      p = decodeURIComponent(p);
    } catch {
      break;
    }
  }
  return /(^|[/\\])dog3d([/\\]|$)/i.test(p);
}

/**
 * Every file of the 3D app, for staff and (where handlersMayLook) handlers. Anyone else is sent away from its page and
 * refused its files. A handler's page address always carries for=member: the 3D app then shows the crisis lines and
 * leads back to the handler's own list.
 */
export const dogFiles: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c) => {
  const path = c.req.path;
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: "not_found" }, 404);
  const front = path === "/dog3d" || path === "/dog3d/";
  const s = await loadSession(c as C);
  if (s.ok && needsProfile(c.env, s.session)) return front ? c.redirect("/", 302) : c.json({ error: "profile_needed" }, 401);
  let list = "/dog-lessons";
  if (!s.ok) {
    const who = await handlerHere(c as unknown as MC);
    if (who === "out") return front ? c.redirect("/login", 302) : c.json({ error: "unauthenticated" }, 401);
    list = "/member/dog-lessons";
    if (who !== "yes") return front ? c.redirect(list, 302) : c.json({ error: who === "no" ? "not_handler" : "salesforce_unavailable" }, who === "no" ? 403 : 502);
    const q = new URL(c.req.url).searchParams;
    if (front && q.get("for") !== "member") {
      q.set("for", "member");
      return c.redirect(`/dog3d/?${q}`, 302);
    }
  }
  if (path === "/dog3d") return c.redirect(`/dog3d/${new URL(c.req.url).search}`, 302);
  if (front && !(await installed(c.env, c.req.url))) return c.redirect(list, 302);
  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (!front && isPage(res)) return c.json({ error: "not_found" }, 404);
  // Kept by this browser only, and checked with the app (so with the sign-in) each time it is used.
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "private, no-cache");
  return new Response(res.body, { status: res.status, headers });
};
