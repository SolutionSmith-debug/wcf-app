// The 3D dog: guided lessons on dog anatomy and first aid, for signed-in staff only. No vet has approved the text yet,
// so no member account reaches it, and it says so on every screen.
//
// The 3D app is built somewhere else and never committed here (this repository is public). Its files sit in
// public/dog3d/ on the computer that deploys (gitignored; README "3D dog lessons"). Everything under /dog3d/ passes
// through dogFiles, which asks for a staff sign-in before any file, the model included.

import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { useMock } from "./data";
import { requireSession, type C } from "./guard";
import { loadSession } from "./session";
import type { Env, Vars } from "./types";
import type { DogLesson, DogLessons } from "../src/lib/dog-lessons";

const LESSON_ID = /^[a-z][a-z0-9-]{0,30}$/;
const isPage = (res: Response) => (res.headers.get("content-type") ?? "").includes("text/html");

/** The lesson list that came with the 3D files, field by field. null: this copy of the app has no 3D files. */
export function shapeLessons(raw: unknown): DogLesson[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).flatMap((x: unknown) => {
    const l = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof l.id !== "string" || !LESSON_ID.test(l.id) || typeof l.title !== "string" || !l.title.trim()) return [];
    const steps = typeof l.steps === "number" && Number.isInteger(l.steps) && l.steps > 0 && l.steps < 100 ? l.steps : null;
    return [{ id: l.id, title: l.title.trim().slice(0, 160), steps }];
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
  { id: "sample-one", title: "Sample lesson: parts of the paw", steps: 4 },
  { id: "sample-two", title: "Sample lesson: how a dog hears", steps: 6 },
];

export const dogLessons = new Hono<{ Bindings: Env; Variables: Vars }>();
dogLessons.use("*", requireSession);
dogLessons.get("/", async (c) => {
  const lessons = (await installed(c.env, c.req.url)) ?? (useMock(c.env, c.req.url) ? SAMPLE : null);
  return c.json({ ready: lessons !== null, lessons: lessons ?? [] } satisfies DogLessons);
});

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

/** Every file of the 3D app. A stranger or a member is sent to the staff sign-in, or refused. */
export const dogFiles: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c) => {
  const path = c.req.path;
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: "not_found" }, 404);
  const front = path === "/dog3d" || path === "/dog3d/";
  const s = await loadSession(c as C);
  if (!s.ok) return front ? c.redirect("/login", 302) : c.json({ error: "unauthenticated" }, 401);
  if (path === "/dog3d") return c.redirect(`/dog3d/${new URL(c.req.url).search}`, 302);
  if (front && !(await installed(c.env, c.req.url))) return c.redirect("/dog-lessons", 302);
  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (!front && isPage(res)) return c.json({ error: "not_found" }, 404);
  // Kept by this browser only, and checked with the app (so with the sign-in) each time it is used.
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "private, no-cache");
  return new Response(res.body, { status: res.status, headers });
};
