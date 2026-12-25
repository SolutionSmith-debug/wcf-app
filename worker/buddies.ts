// Battle buddies in a Resiliency class, staff side (/api/buddies; Seth and A.J., Dec 24 2026): who calls whom once a week.
//
//   GET  /?cohort=<class>             everyone in the class, their groups, and whether each group talked in the last weeks
//   POST /pair    {cohort, groups}    puts people in groups of 2 or 3, all or nothing
//   POST /split   {cohort, group}     takes one group apart
//
// Runs as the signed-in staff member through WCF_AppBuddies (the Class planning role). Staff see that a group talked: never
// who pressed the button, what was said, or a number someone shared. The timed Mission Brief on the class page uses the same
// list of names and saves nothing. The log gets the class and the step, never who is with whom. Never an agent tool.

import { Hono } from "hono";
import { useMock } from "./data";
import { sampleBuddies, samplePair, sampleSplit } from "./buddies-sample";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { line, list, ymd } from "./member-events";
import { step } from "./run-class";
import { apex, SalesforceError } from "./salesforce";
import type { Env, Vars } from "./types";
import type { StaffBuddies } from "../src/lib/buddies";

export const buddies = new Hono<{ Bindings: Env; Variables: Vars }>();
buddies.use("*", requireSession);

const PEOPLE_MAX = 200;
const REFUSED = ["changed", "own_record", "class_over"];
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SAMPLE = /^(a0Y|a0X)SAMPLE[0-9]{6,7}$/;
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && SAMPLE.test(x)));
const GROUP = /^[A-Za-z0-9]{18}-\d{8}-[0-9a-f]{12}$/;
const groupIn = (x: unknown): x is string => typeof x === "string" && GROUP.test(x);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();

export function shapeBuddies(raw: unknown, cohort: string): StaffBuddies {
  const o = obj(raw), k = obj(o.cohort), week = ymd(o.week);
  if (!week || !idIn(k.id, true) || k.id.slice(0, 15) !== cohort.slice(0, 15)) throw new SalesforceError("upstream", "answer was for another class");
  const groups = list(o.groups).slice(0, PEOPLE_MAX).flatMap((g) => {
    const since = ymd(g.since);
    return groupIn(g.id) && since ? [{ id: g.id, since, talked: (Array.isArray(g.talked) ? g.talked : []).slice(0, 10).flatMap((d: unknown) => ymd(d) ?? []) }] : [];
  });
  return {
    asOf: line(o.asOf, 40), week, cohort: { id: k.id, name: line(k.name, 80), finished: k.finished === true, starts: ymd(k.starts) },
    people: list(o.people).slice(0, PEOPLE_MAX).flatMap((p) => (idIn(p.id, true)
      ? [{ id: p.id, name: line(p.name, 121) || "No name", team: line(p.team, 20) || null, own: p.own === true, group: groups.find((g) => g.id === p.group)?.id ?? null }] : [])),
    groups,
  };
}

/** Groups of 2 or 3 people, nobody twice; or null. */
export function cleanGroups(x: unknown, sample: boolean): string[][] | null {
  if (!Array.isArray(x) || !x.length || x.length > PEOPLE_MAX / 2) return null;
  const all = x as unknown[];
  if (!all.every((g): g is string[] => Array.isArray(g) && (g.length === 2 || g.length === 3) && g.every((id) => idIn(id, sample)))) return null;
  // Sample ids are not Salesforce's: their first 15 characters can be the same for two people.
  const ids = all.flat().map((id) => (sample ? id : id.slice(0, 15)));
  return new Set(ids).size === ids.length ? all : null;
}

buddies.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("cohort");
  if ([...q.keys()].join() !== "cohort" || !idIn(id, mock(c))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeBuddies(mock(c) ? sampleBuddies(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/buddies/class", { id }), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

buddies.post("/pair", requireAppWrite, async (c) => {
  const b = await jsonObject(c), groups = only(b, ["cohort", "groups"]) ? cleanGroups(b.groups, mock(c)) : null, id = b?.cohort;
  if (!groups || !idIn(id, mock(c))) return c.json({ error: "bad_request" }, 400);
  return step(c, "buddies.pair", { record: id, detail: `${groups.length} ${groups.length === 1 ? "group" : "groups"}` }, async () =>
    c.json(shapeBuddies(mock(c) ? samplePair(id, groups) : await apex<unknown>(c.env, c.get("session"), "POST", "/buddies/pair", undefined, { cohort: id, groups }), id)), REFUSED);
});

buddies.post("/split", requireAppWrite, async (c) => {
  const b = await jsonObject(c), id = b?.cohort, group = b?.group;
  if (!only(b, ["cohort", "group"]) || !idIn(id, mock(c)) || !groupIn(group)) return c.json({ error: "bad_request" }, 400);
  return step(c, "buddies.split", { record: id }, async () =>
    c.json(shapeBuddies(mock(c) ? sampleSplit(id, group) : await apex<unknown>(c.env, c.get("session"), "POST", "/buddies/split", undefined, { cohort: id, group }), id)), REFUSED);
});
