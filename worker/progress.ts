// Participant progress for staff: how check-in scores change on average, for everyone and by cohort (Seth, Dec 23 2026).
//
//   GET /api/progress     every group average the page draws, in one answer; no parameters
//
// Salesforce (WCF_AppProgress) decides who may see it (permission set WCF_Participant_Progress, or the score viewer),
// adds the scores up and leaves out any group under 5 people, so no person's score ever reaches this Worker. The answer
// is built again here field by field, and anything under 5 people is dropped a second time. Never an agent tool.
// Each look goes in the activity log, without a figure.

import { Hono } from "hono";
import {
  AREAS, MIN_GROUP, POINTS, type AreaKey, type Cell, type Group, type PointKey, type ProgressData, type Turnout,
} from "../src/lib/progress";
import { useMock } from "./data";
import { handleSfError, requireSession } from "./guard";
import { sampleProgress } from "./progress-mock";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const count = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1_000_000 ? x : null);
/** How many people: 0, or enough to say. */
const enough = (x: unknown): number | null => { const n = count(x); return n === 0 || (n !== null && n >= MIN_GROUP) ? n : null; };

function cleanGroup(x: Record<string, unknown>): Group[] {
  const { id, kind } = x;
  if (typeof id !== "string") return [];
  const cohort = kind === "cohort" && /^[A-Za-z0-9]{15,18}$/.test(id);
  if (!cohort && !((kind === "all" || kind === "dog" || kind === "nodog") && id === kind)) return [];
  return [{
    id, kind, name: line(x.name, 80) || "Cohort", starts: typeof x.starts === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.starts) ? x.starts : null,
    finished: x.finished === true, started: enough(x.started), later: enough(x.later),
  }];
}

/** One average, or "too few" for anything that isn't a sound figure for at least MIN_GROUP people. */
function cleanCell(x: Record<string, unknown>): Cell | null {
  const a = AREAS.find((i) => i.key === x.area), p = POINTS.find((i) => i.key === x.point);
  if (!a || !p || typeof x.group !== "string") return null;
  const at = { group: x.group, area: a.key as AreaKey, point: p.key as PointKey };
  const score = (v: unknown): number | null => (typeof v === "number" && v >= a.min && v <= a.max ? Number(v.toFixed(a.digits)) : null);
  const n = count(x.n), start = score(x.start), now = score(x.now), better = count(x.better);
  if (x.few !== false || n === null || n < MIN_GROUP || start === null || now === null || better === null || better > n) return { ...at, few: true };
  return { ...at, few: false, n, start, now, better };
}

export function cleanProgress(x: unknown): ProgressData {
  const o = obj(x);
  if (!Array.isArray(o.groups) || !Array.isArray(o.cells)) throw new SalesforceError("upstream", "progress: unexpected answer");
  const groups = list(o.groups, 250).flatMap(cleanGroup).filter((g, i, all) => all.findIndex((h) => h.id === g.id) === i);
  const known = new Set(groups.map((g) => g.id));
  const cells = new Map<string, Cell>();
  for (const raw of list(o.cells, 20_000)) {
    const c = cleanCell(raw);
    if (c && known.has(c.group)) cells.set(`${c.group}|${c.area}|${c.point}`, c);
  }
  // With a dog and without one add up to everyone: one is never given without the other.
  for (const a of AREAS) for (const p of POINTS) {
    const pair = ["dog", "nodog"].map((g) => cells.get(`${g}|${a.key}|${p.key}`));
    if (pair.some((c) => !c || c.few)) for (const c of pair) if (c) cells.set(`${c.group}|${a.key}|${p.key}`, { group: c.group, area: a.key, point: p.key, few: true });
  }
  const turnout = list(o.turnout, 5000).flatMap((t): Turnout[] => {
    const p = POINTS.find((i) => i.key === t.point), sent = count(t.sent), done = count(t.done);
    return p && p.key !== "latest" && typeof t.group === "string" && known.has(t.group) && sent && done !== null && done <= sent
      ? [{ group: t.group, point: p.key, sent, done }] : [];
  });
  return {
    asOf: typeof o.asOf === "string" && !Number.isNaN(Date.parse(o.asOf)) ? o.asOf : new Date().toISOString(),
    minGroup: MIN_GROUP, testPeople: o.testPeople === true, groups, cells: [...cells.values()], turnout,
  };
}

export const progress = new Hono<{ Bindings: Env; Variables: Vars }>();
progress.use("*", requireSession);

progress.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error") => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "progress.view", outcome });
  try {
    const d = cleanProgress(useMock(c.env, c.req.url) ? sampleProgress() : await apex<unknown>(c.env, s, "GET", "/progress/averages"));
    // A sandbox has too few test people to fill the page, so it also gets the made-up figures to show it with.
    if (d.testPeople) d.sample = cleanProgress(sampleProgress());
    await log("ok");
    return c.json(d);
  } catch (e) {
    const denied = e instanceof SalesforceError && e.code === "forbidden";
    await log(denied ? "denied" : "error");
    return denied ? c.json({ error: "progress_only" }, 403) : handleSfError(c, e);
  }
});
