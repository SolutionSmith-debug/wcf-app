// The staff page "Member fitness": /api/fitness/* (Seth and A.J., Dec 23 2026).
//
//   GET  /items                        every workout, challenge, recipe, lifting program and exercise, drafts included (any admin)
//   POST /items                        a new one, or {id, version, ...} to change one
//   POST /items/:id/show | hide | remove   {version}
//   GET  /shared                       members who turned sharing on: days and minutes a week (Shared workout logs role)
//
// The Apex class WCF_AppFitness decides who gets an answer, as the signed-in person. Shared logs hold no note, no kind of
// workout and nobody who doesn't share (Seth, Dec 23 2026: "chosen staff see days and minutes, never the member's
// notes"). The browser gets weeks, never single days. The activity log gets which item was changed and how, and each look
// at the shared logs, without the numbers. No AI agent tool reads or writes any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { line } from "./donor-data";
import { activityList, list, obj, shapeItem, unreadable, wholeIn } from "./fitness-data";
import { SampleStop, sampleStaffChange, sampleStaffItems, sampleShared } from "./fitness-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { isDay, oneLine } from "../src/lib/donor-pages";
import {
  EFFORTS, FITNESS_KINDS, GOAL_TYPES, MINUTES_MAX, SHARED_WEEKS, SHARE_TERMS, areaOf, fitnessWeeks, isFitnessRefusal, itemProblems, sharedChange, sharedFrom,
  type FitnessRefusal, type FitnessWords, type SharedLog, type SharedLogs, type StaffFitness, type StaffFitnessItem,
} from "../src/lib/fitness";
import { tidyPlan } from "../src/lib/lifting";

export const fitnessStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
fitnessStaff.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

const BASE = "/services/apexrest/wcffitness/v1";
/** A long lifting program is the biggest thing saved here (PLAN_MAX), and its lines grow a little as JSON. */
const BODY_LIMIT = 160_000;
const isId = (x: unknown): x is string => typeof x === "string" && isSfId(x);
const isVersion = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9]{8,64}$/.test(x);
const iso = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(x) ? x : null);

export function shapeStaffItem(raw: unknown): StaffFitnessItem {
  const o = obj(raw), i = shapeItem(o);
  if (!i || !isId(o.id) || !isVersion(o.version)) throw unreadable("a fitness item");
  return { ...i, id: o.id, version: o.version, shown: o.shown === true, shownOn: iso(o.shownOn), shownBy: line(o.shownBy, 121), used: o.used === true };
}

/** One member who shares, added up by week. Weeks before they shared are left out, not shown as empty. */
export function shapeShared(raw: unknown): SharedLogs {
  const o = obj(raw), today = o.today;
  if (!isDay(today)) throw unreadable("the shared logs");
  return {
    people: list(o.people, 5000).flatMap((p): SharedLog[] => {
      const name = line(p.name, 121), since = p.since;
      if (typeof p.id !== "string" || !(isSfId(p.id) || isSampleId(p.id)) || !name || !isDay(since)) return [];
      const days = list(p.days, 1000).flatMap((d) => {
        const minutes = wholeIn(d.minutes, MINUTES_MAX);
        return isDay(d.date) && d.date >= since && d.date <= today && minutes ? [{ date: d.date, minutes }] : [];
      });
      const lastOn = days.reduce<string | null>((a, d) => (a === null || d.date > a ? d.date : a), null);
      const weeks = fitnessWeeks(days, today, SHARED_WEEKS).filter((w) => w.start >= sharedFrom(since));
      return [{ id: p.id, name, since, lastOn, weeks, change: sharedChange({ since, lastOn, weeks }, today) }];
    }),
  };
}

const text = (x: unknown): string | null | undefined => (x === null ? null : typeof x === "string" ? oneLine(x) || null : undefined);
const number = (x: unknown): number | null | undefined => (x === null || typeof x === "number" ? x : undefined);
const rows = (x: unknown): string[] | undefined => (Array.isArray(x) && x.length <= 100 && x.every((s) => typeof s === "string") ? x.map(oneLine).filter(Boolean) : undefined);
const KEYS = ["kind", "title", "about", "activity", "minutes", "level", "needs", "steps", "serves", "goalType", "goal", "starts", "ends", "plan", "watch", "swap", "video", "also"];

/** What was typed, tidied and checked. Null when it can't be saved. */
export function cleanItem(b: Record<string, unknown>): FitnessWords | null {
  const kind = FITNESS_KINDS.find((k) => k === b.kind), title = text(b.title), about = text(b.about), activity = text(b.activity), needs = rows(b.needs), steps = rows(b.steps);
  const minutes = number(b.minutes), serves = number(b.serves), goal = number(b.goal), level = b.level === null ? null : EFFORTS.find((l) => l === b.level);
  // A page from before lifting programs doesn't send these five.
  const watch = rows(b.watch ?? []), also = rows(b.also ?? []), swap = text(b.swap ?? null), video = text(b.video ?? null), plan = b.plan === undefined || b.plan === null ? null : typeof b.plan === "string" ? tidyPlan(b.plan) : undefined;
  const goalType = b.goalType === null ? null : GOAL_TYPES.find((g) => g === b.goalType), starts = b.starts === null || isDay(b.starts) ? b.starts : undefined, ends = b.ends === null || isDay(b.ends) ? b.ends : undefined;
  if (!kind || !title || !about || activity === undefined || !needs || !steps || minutes === undefined || serves === undefined || goal === undefined || level === undefined || goalType === undefined || starts === undefined || ends === undefined ||
    !watch || !also || swap === undefined || video === undefined || plan === undefined) return null;
  const c = kind === "Challenge", w = kind === "Workout", r = kind === "Recipe", p = kind === "Program", x = kind === "Exercise";
  // Only what belongs to its kind is kept.
  const i: FitnessWords = {
    kind, title, about, activity: x ? areaOf(activity) : r ? null : activity, minutes: c || x ? null : minutes, level: w || p ? level : null, needs: c ? [] : needs, steps: c ? [] : steps, serves: r ? serves : null,
    goalType: c ? goalType : null, goal: c ? goal : null, starts: c ? starts : null, ends: c ? ends : null,
    plan: p ? plan : null, watch: x ? watch : [], swap: x ? swap : null, video: x ? video : null, also: x ? also : [],
  };
  return itemProblems(i).length ? null : i;
}

// ── Salesforce, or the sample ────────────────────────────────────────────────

class Refused extends Error {
  constructor(readonly code: FitnessRefusal) {
    super(code);
  }
}
async function ask(c: C, sample: () => unknown, real: () => Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    return obj(useMock(c.env, c.req.url) ? sample() : await real());
  } catch (e) {
    if (e instanceof SampleStop) throw isFitnessRefusal(e.code) ? new Refused(e.code) : new SalesforceError("not_found", e.code);
    if (e instanceof SalesforceError && isFitnessRefusal(e.apexCode)) throw new Refused(e.apexCode);
    throw e;
  }
}
const trouble = (c: C, e: unknown) => (e instanceof Refused ? c.json({ error: e.code }, 409) : handleSfError(c, e));
const log = (c: C, action: string, recordId: string | null, detail: string, e?: unknown) => {
  const s = c.get("session");
  const denied = e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found"));
  const why = e === undefined ? "" : ` (${e instanceof Refused || e instanceof SalesforceError ? e.code : "error"})`;
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: detail + why });
};

fitnessStaff.get("/items", async (c) => {
  try {
    const r = await ask(c, sampleStaffItems, () => apex(c.env, c.get("session"), "GET", "/items", undefined, undefined, BASE));
    return c.json({ activities: activityList(r.activities), items: list(r.items, 400).map(shapeStaffItem) } satisfies StaffFitness);
  } catch (e) {
    return trouble(c, e);
  }
});

async function change(c: C, id: string | null, what: string, path: string, data: Record<string, unknown>) {
  try {
    const r = await ask(c, () => sampleStaffChange(path, data, c.get("session").displayName), () => apex(c.env, c.get("session"), "POST", path, undefined, data, BASE));
    const now = path === "/remove" ? null : shapeStaffItem(r);
    await log(c, "fitness.item", id ?? now?.id ?? null, what);
    return c.json(now ?? { ok: true });
  } catch (e) {
    await log(c, "fitness.item", id, what, e);
    return trouble(c, e);
  }
}

fitnessStaff.post("/items", requireAppWrite, async (c) => {
  const b = Number(c.req.header("Content-Length") ?? 0) > BODY_LIMIT ? null : await jsonObject(c);
  const fresh = b?.id === null && b.version === null;
  if (!b || !Object.keys(b).every((k) => k === "id" || k === "version" || KEYS.includes(k)) || !(fresh || (isId(b.id) && isVersion(b.version)))) return c.json({ error: "bad_request" }, 400);
  const i = cleanItem(b);
  if (!i) return c.json({ error: "rejected" }, 400);
  return change(c, fresh ? null : (b.id as string), `${fresh ? "add" : "edit"} ${i.kind.toLowerCase()}`, "/save", { id: b.id, version: b.version, ...i });
});

fitnessStaff.post("/items/:id/:act{show|hide|remove}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), act = c.req.param("act"), b = await jsonObject(c);
  if (!isId(id) || !b || Object.keys(b).join() !== "version" || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  return change(c, id, act, `/${act}`, { id, version: b.version });
});

fitnessStaff.get("/shared", async (c) => {
  try {
    const r = shapeShared(await ask(c, sampleShared, () => apex(c.env, c.get("session"), "GET", "/shared", { version: SHARE_TERMS.version }, undefined, BASE)));
    await log(c, "fitness.shared", null, "looked at shared workout logs");
    return c.json(r);
  } catch (e) {
    await log(c, "fitness.shared", null, "looked at shared workout logs", e);
    return trouble(c, e);
  }
});
