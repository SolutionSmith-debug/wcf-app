// Outreach volunteers, for staff: /api/outreach-volunteers (Seth, Dec 31 2026: "high-level volunteers with their own account where they can
// record outreach and task completion without Salesforce", and "Also inquiries staff hand to them"). Data from the Apex class
// WCF_AppOutreachVolunteers, as the signed-in person. Super admins and the Community relations track only: Salesforce decides that on every
// call, and nobody manages their own record.
//
//   GET  /                   everyone named, what they asked WCF to follow up on, and the totals
//   GET  /person/:id         one volunteer (a Contact): their tasks, what they recorded, and where their app account stands
//   GET  /hand/:id           who has this inquiry (a follow-up), or who it could go to, and the words the volunteer would read
//   POST /add                {id}                          names someone as an outreach volunteer
//   POST /end                {id}                          stops it. Their account stays, and nothing is deleted
//   POST /task               {id, title, details, due}     gives them a task
//   POST /hand               {outreach, id, details, due}  hands them an inquiry
//   POST /takeback           {task}                        takes a task from WCF back, an inquiry too
//   POST /handled            {record}                      WCF followed up on what the volunteer asked for
//
// No emails go out from here. The activity log gets whose record and the step: never a task's words, what a volunteer wrote or whose
// inquiry it is. Never an AI agent tool, no export.

import { Hono } from "hono";
import { accountStatus } from "./accounts";
import { useMock } from "./data";
import { mockName } from "./events-mock";
import { list, obj, unreadable } from "./fitness-data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { todayEt } from "./member-data";
import { agreedNow, details, line, ymd } from "./member-events";
import { cleanTask, dueFrom, nothing, shapeEntry, shapeLists, shapeTask, shapeTotals, typed, whole } from "./outreach-data";
import { names, sampleHand, sampleOne, sampleStaff, sampleStaffList } from "./outreach-sample";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { OUTREACH_MAX, type HandOver, type OutreachStaffList, type OutreachVolunteer } from "../src/lib/volunteer-outreach";

names.of = mockName;
const PATH = "/outreach-volunteers";
type Raw = Record<string, unknown>;
const mock = (c: C) => useMock(c.env, c.req.url);
const sf = (c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) => apex<unknown>(c.env, c.get("session"), method, `${PATH}${path}`, query, body);
const plain = (c: C) => !c.req.url.includes("?");
const bad = (c: C) => c.json({ error: "bad_request" }, 400);
const idFrom = (c: C, x: unknown, prefix?: string): x is string => typeof x === "string" && validId(c, x) && (!prefix || x.startsWith(prefix));

/** People with an app account, of these. */
async function withAccounts(env: Env, ids: string[]): Promise<Set<string>> {
  const rows = ids.length ? (await env.DB.prepare("SELECT contact_id FROM members WHERE contact_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{ contact_id: string }>()).results : [];
  return new Set(rows.map((r) => r.contact_id));
}

async function shapeAll(c: C, raw: unknown): Promise<OutreachStaffList> {
  const o = obj(raw);
  if (!Array.isArray(o.people) || !Array.isArray(o.asks)) throw unreadable("the outreach volunteers");
  const people = list(o.people, 2000).flatMap((p) => (idFrom(c, p.personId, "003") ? [{ ...p, personId: p.personId }] : [])) as (Raw & { personId: string })[];
  const open = await withAccounts(c.env, people.map((p) => p.personId));
  return {
    people: people.map((p) => ({
      personId: p.personId, name: line(p.name, 160) || "Name not shared", active: p.active === true, since: ymd(p.since), endedOn: ymd(p.endedOn), own: p.own === true,
      open: whole(p.open), late: whole(p.late), inquiries: whole(p.inquiries), records: whole(p.records), last: ymd(p.last), account: open.has(p.personId),
    })),
    asks: list(o.asks, 200).flatMap((a) => {
      const e = shapeEntry(a);
      return e && idFrom(c, a.personId, "003") ? [{ id: e.id, ...e.entry, personId: a.personId, name: line(a.name, 160) || "Name not shared", own: a.own === true, since: ymd(a.since) }] : [];
    }),
    moreAsks: whole(o.moreAsks), totals: shapeTotals(o.totals),
  };
}
async function shapeOne(c: C, raw: unknown, contactId?: string): Promise<OutreachVolunteer> {
  const o = obj(raw);
  if (!idFrom(c, o.personId, "003") || (contactId && o.personId.slice(0, 15) !== contactId.slice(0, 15))) throw unreadable("the outreach volunteer");
  const n = nothing(o.named) ? null : obj(o.named), { tasks, entries, ...l } = shapeLists(o);
  return {
    personId: o.personId, name: line(o.name, 160) || "Name not shared", email: line(o.email, 254) || null,
    named: n && { active: n.active === true, since: ymd(n.since), endedOn: ymd(n.endedOn) }, agreedOn: agreedNow(o) ? ymd(o.agreedOn) : null, account: await accountStatus(c.env, o.personId), today: todayEt(), ...l,
    tasks: tasks.flatMap((x) => {
      const t = shapeTask(x), q = nothing(x.inquiry) ? null : obj(x.inquiry);
      return t ? [{ ...t, inquiry: q && { name: line(q.name, 160) || null, reason: line(q.reason, 40) || null } }] : [];
    }),
    entries: entries.flatMap((x) => { const e = shapeEntry(x); return e ? [{ id: e.id, ...e.entry, handledBy: line(x.handledBy, 121) || null }] : []; }),
  };
}
function shapeHand(c: C, raw: unknown, id: string): HandOver {
  const o = obj(raw), h = nothing(o.holder) ? null : obj(o.holder);
  if (!Array.isArray(o.volunteers) || typeof o.id !== "string" || o.id.slice(0, 15) !== id.slice(0, 15)) throw unreadable("who has the inquiry");
  return {
    id, stays: o.stays === true, message: o.stays === true ? null : details(o.message, 2000),
    volunteers: list(o.volunteers, 500).flatMap((v) => (idFrom(c, v.personId, "003") ? [{ personId: v.personId, name: line(v.name, 160) || "Name not shared" }] : [])),
    holder: h && idFrom(c, h.task) && idFrom(c, h.personId, "003") ? { task: h.task, personId: h.personId, name: line(h.name, 160) || "An outreach volunteer", since: ymd(h.since), due: ymd(h.due) } : null,
  };
}

export const outreachVolunteers = new Hono<{ Bindings: Env; Variables: Vars }>();
outreachVolunteers.use("*", requireSession);

outreachVolunteers.get("/", async (c) => {
  if (!plain(c)) return bad(c);
  try {
    return c.json(await shapeAll(c, mock(c) ? sampleStaffList() : await sf(c, "GET", "/list")));
  } catch (e) {
    return handleSfError(c, e);
  }
});
outreachVolunteers.get("/person/:id", async (c) => {
  const id = c.req.param("id");
  if (!plain(c) || !idFrom(c, id, "003")) return bad(c);
  try {
    return c.json(await shapeOne(c, mock(c) ? sampleOne(id) : await sf(c, "GET", "/person", { id }), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});
outreachVolunteers.get("/hand/:id", async (c) => {
  const id = c.req.param("id");
  if (!plain(c) || !idFrom(c, id)) return bad(c);
  try {
    return c.json(shapeHand(c, mock(c) ? sampleHand(id) : await sf(c, "GET", "/hand", { id }), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** What Salesforce says no with that staff can act on. */
const REASONS = ["not_named", "with_volunteer", "stays", "task_gone"];
async function change<T>(c: C, step: string, recordId: string, send: () => unknown, read: (raw: unknown) => T | Promise<T>) {
  const s = c.get("session"), log = (outcome: "ok" | "denied" | "error", detail: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.volunteer", recordId, outcome, detail });
  try {
    const now = await read(await send());
    await log("ok", step);
    return c.json(now);
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", `${step}: ${code}`);
    return REASONS.includes(code) ? c.json({ error: code }, 409) : handleSfError(c, e);
  }
}
const only = (b: Raw | null, keys: string[]): b is Raw => !!b && Object.keys(b).every((k) => keys.includes(k));

for (const step of ["add", "end"] as const)
  outreachVolunteers.post(`/${step}`, requireAppWrite, async (c) => {
    const b = await jsonObject(c), id = b?.id;
    if (!only(b, ["id"]) || !idFrom(c, id, "003")) return bad(c);
    return change(c, step === "add" ? "named" : "stopped", id, () => (mock(c) ? sampleStaff[step](id) : sf(c, "POST", `/${step}`, undefined, { id })), (raw) => shapeOne(c, raw, id));
  });

outreachVolunteers.post("/task", requireAppWrite, async (c) => {
  const b = await jsonObject(c), id = b?.id, key = saveKey(c);
  if (!only(b, ["id", "title", "details", "due"]) || !idFrom(c, id, "003") || !key) return bad(c);
  const t = cleanTask(b);
  if (!t) return bad(c);
  return change(c, "task given", id, () => (mock(c) ? sampleOnce("outreach-task", key, () => sampleStaff.task(id, t)) : sf(c, "POST", "/task", undefined, { id, ...t, key })), (raw) => shapeOne(c, raw, id));
});

outreachVolunteers.post("/hand", requireAppWrite, async (c) => {
  const b = await jsonObject(c), id = b?.id, outreach = b?.outreach, key = saveKey(c);
  if (!only(b, ["outreach", "id", "details", "due"]) || !idFrom(c, id, "003") || !idFrom(c, outreach) || !key) return bad(c);
  const more = typed(b.details, OUTREACH_MAX.details, true), due = dueFrom(b.due);
  if (more === false || due === false) return bad(c);
  return change(c, "inquiry handed over", outreach,
    () => (mock(c) ? sampleOnce("outreach-hand", key, () => sampleStaff.hand(outreach, id, more, due)) : sf(c, "POST", "/hand", undefined, { outreach, id, details: more, due, key })), (raw) => shapeHand(c, raw, outreach));
});

outreachVolunteers.post("/takeback", requireAppWrite, async (c) => {
  const b = await jsonObject(c), task = b?.task;
  if (!only(b, ["task"]) || !idFrom(c, task)) return bad(c);
  return change(c, "task taken back", task, () => (mock(c) ? sampleStaff.takeback(task) : sf(c, "POST", "/takeback", undefined, { task })), (raw) => shapeOne(c, raw));
});
outreachVolunteers.post("/handled", requireAppWrite, async (c) => {
  const b = await jsonObject(c), record = b?.record;
  if (!only(b, ["record"]) || !idFrom(c, record)) return bad(c);
  return change(c, "followed up", record, () => (mock(c) ? sampleStaff.handled(record) : sf(c, "POST", "/handled", undefined, { record })), (raw) => shapeOne(c, raw));
});
