// "Outreach" on the member side: /api/member/outreach (Seth, Dec 31 2026: "high-level volunteers with their own account where they can
// record outreach and task completion without Salesforce"). Data from the Apex class WCF_MemberOutreach, run by the member service user:
//   GET  /         their open tasks, what they finished, what they recorded and the totals. {named: false} for everyone staff haven't named
//   POST /agree    {agree}        the volunteer policies, by the version the page showed
//   POST /save     {ref?, day, how, kind, who, people, result, notes, wants, reach, task?, finish?, next?}   a new record, or one of theirs changed
//   POST /remove   {ref}          takes a record off
//   POST /task     {title, details, due}
//   POST /done     {ref, done, note}
//   POST /drop     {ref}          takes a task of their own off
//   POST /back     {ref, note}    gives an inquiry back to WCF
//
// The Contact comes only from the session, and every answer must name that same Contact. Tasks and records are sealed refs made for this
// member (worker/forum-refs.ts), so nobody can name someone else's. Salesforce decides again on every call whether they are named, whether
// they agreed to the policies in force, and whether an inquiry is still theirs to see. A person's phone, email and message are in the
// answer only while it is. The page never gets a Salesforce Id, who at WCF is on something, or another volunteer.
//
// The activity log gets the step and whose page it was: never the words, whom they met or whose inquiry it is. A watch phrase only shows
// the writer the crisis lines. Never an AI agent tool, no export.

import { Hono } from "hono";
import { useMock } from "./data";
import { idIn, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { agreedNow, details, line, termsFor, ymd } from "./member-events";
import { slowDown, type MC } from "./member-store";
import { cleanEntry, cleanTask, dueFrom, nothing, shapeEntry, shapeLists, shapeTask, typed } from "./outreach-data";
import { sampleMine, sampleVolunteer } from "./outreach-sample";
import { obj } from "./fitness-data";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { OUTREACH_MAX, canHand, type HandedInquiry, type MyOutreach } from "../src/lib/volunteer-outreach";

export const OUTREACH_BASE = "/services/apexrest/wcfmemberoutreach/v1";
type Step = "agree" | "save" | "remove" | "task" | "done" | "drop" | "back";
type Raw = Record<string, unknown>;

const NONE = { records: 0, people: 0 };
const empty = (named: boolean): MyOutreach => ({ named, agreed: false, today: todayEt(), tasks: [], done: [], moreDone: 0, entries: [], moreEntries: 0, totals: { month: NONE, year: NONE }, support: false });

async function answer(res: Response, contactId: string): Promise<Raw> {
  if (res.ok) return mustBeFor(await res.json(), contactId);
  const why = obj(await res.json().catch(() => null)).error;
  throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : res.status === 400 ? "bad_request" : "upstream", `member outreach ${res.status}`, typeof why === "string" ? why : null);
}

function shapeInquiry(x: unknown): HandedInquiry | null {
  const o = obj(x), reason = line(o.reason, 40), name = line(o.name, 160);
  if (!canHand(reason) || !name) return null;
  const noCall = o.noCall === true, noEmail = o.noEmail === true;
  return { reason, name, phone: noCall ? null : line(o.phone, 40) || null, email: noEmail ? null : line(o.email, 254) || null, noCall, noEmail, message: details(o.message, 2000), on: ymd(o.on) };
}
async function shape(env: Env, contactId: string, raw: Raw): Promise<MyOutreach> {
  // Two checks for the same thing: Salesforce sends nothing more until they agree, and an answer about another version is a no here too.
  if (raw.agreed !== true || !agreedNow(raw)) return empty(true);
  const { tasks, entries, done, ...l } = shapeLists(raw);
  const mine = await Promise.all(tasks.map(async (o) => {
    const t = shapeTask(o), inquiry = nothing(o.inquiry) ? null : shapeInquiry(o.inquiry);
    // An inquiry that can't be read is left out whole, never shown without saying whose it is.
    if (!t || (!inquiry && !nothing(o.inquiry))) return [];
    const { id, ...rest } = t;
    return [{ ref: await refTo(env, contactId, "votask", id), ...rest, inquiry }];
  }));
  const own = await Promise.all(entries.map(async (o) => { const e = shapeEntry(o); return e ? [{ ref: await refTo(env, contactId, "vorec", e.id), ...e.entry }] : []; }));
  const over = await Promise.all(done.map(async ({ id, ...d }) => ({ ref: await refTo(env, contactId, "votask", id), ...d })));
  return { named: true, agreed: true, today: todayEt(), ...l, tasks: mine.flat(), entries: own.flat(), done: over, support: raw.support === true };
}

export const memberOutreach = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberOutreach.use("*", requireMember, noInput);
const mock = (c: MC) => useMock(c.env, c.req.url);

/** Why Salesforce said no, when the page has words for it. */
const REASONS = ["agree_first", "task_gone", "handled", "enough", "too_many", "from_wcf"];
function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  const why = e instanceof SalesforceError ? e.apexCode : null;
  if (why === "not_named") return c.json({ error: "not_named" }, 403);
  if (why && REASONS.includes(why)) return c.json({ error: why }, 409);
  const a = sfAnswer(e);
  if (a.status === 404 || a.status === 400) return c.json({ error: a.status === 404 ? "not_found" : "bad_request" }, a.status);
  console.error(`member_outreach_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

memberOutreach.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shape(c.env, id, mock(c) ? sampleMine(id) : await answer(await serviceFetch(c.env, "/mine", { base: OUTREACH_BASE, query: { contact: id, terms: VOLUNTEER_TERMS.version } }), id)));
  } catch (e) {
    // Not named isn't trouble: it is everyone else with an account.
    if (e instanceof SalesforceError && e.apexCode === "not_named") return c.json(empty(false));
    return trouble(c, "read", e);
  }
});

/** One write: checked, slowed down, sent, answered with the page as it now stands. body = what Salesforce gets besides the Contact and the policies' version. */
async function write(c: MC, step: Step, said: string, body: Raw, sample: (contact: string) => Raw) {
  const m = c.get("member"), key = step === "save" || step === "task" ? saveKey(c) : null;
  const w = await slowDown(c.env, "member-outreach", m.memberId, { free: 60, capS: 900, quietS: 3600 });
  if (w) return wait(c, w);
  try {
    const raw = mock(c) ? sampleOnce(`outreach:${step}:${m.contactId}`, key, () => sample(m.contactId))
      : await answer(await serviceFetch(c.env, `/${step}`, { base: OUTREACH_BASE, body: { contact: m.contactId, ...termsFor(step === "agree"), ...body, ...(key ? { saveKey: key } : {}) } }), m.contactId);
    const now = await shape(c.env, m.contactId, raw);
    await log(c, "member.outreach", m.contactId, "ok", said);
    return c.json(now);
  } catch (e) {
    return trouble(c, step, e);
  }
}
const only = (b: Raw | null, keys: string[]): b is Raw => !!b && Object.keys(b).every((k) => keys.includes(k));
const bad = (c: MC) => c.json({ error: "bad_request" }, 400);
/** What a ref names, or null: someone else's, a made-up one and an old one all read the same. */
const at = (c: MC, kind: "votask" | "vorec", ref: unknown) => idIn(c.env, c.get("member").contactId, kind, ref);
const gone = (c: MC) => c.json({ error: "not_found" }, 404);

memberOutreach.post("/agree", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["agree"]) || b.agree !== VOLUNTEER_TERMS.version) return bad(c);
  return write(c, "agree", "agreed to the volunteer policies", {}, sampleVolunteer.agree);
});

memberOutreach.post("/save", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["ref", "day", "how", "kind", "who", "people", "result", "notes", "wants", "reach", "task", "finish", "next"])) return bad(c);
  const e = cleanEntry(b), next = dueFrom(b.next), finish = b.finish ?? false;
  if (!e || next === false || typeof finish !== "boolean") return bad(c);
  if (!nothing(b.ref)) {
    if (!nothing(b.task) || finish || next) return bad(c);
    const id = await at(c, "vorec", b.ref);
    return id ? write(c, "save", "record changed", { id, ...e }, (who) => sampleVolunteer.save(who, id, e, { task: null, finish: false, next: null })) : gone(c);
  }
  const task = nothing(b.task) ? null : await at(c, "votask", b.task);
  if (!nothing(b.task) && !task) return gone(c);
  if (finish && !task) return bad(c);
  return write(c, "save", finish ? "outreach recorded, task done" : "outreach recorded", { ...e, ...(task ? { task, finish } : {}), ...(next ? { next } : {}) }, (who) => sampleVolunteer.save(who, null, e, { task, finish, next }));
});

memberOutreach.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["ref"])) return bad(c);
  const id = await at(c, "vorec", b.ref);
  return id ? write(c, "remove", "record taken off", { id }, (who) => sampleVolunteer.remove(who, id)) : gone(c);
});

memberOutreach.post("/task", requireAppWrite, async (c) => {
  const b = await jsonObject(c), t = only(b, ["title", "details", "due"]) ? cleanTask(b) : null;
  return t ? write(c, "task", "task added", { ...t }, (who) => sampleVolunteer.task(who, t)) : bad(c);
});

memberOutreach.post("/done", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["ref", "done", "note"]) || typeof b.done !== "boolean") return bad(c);
  const note = typed(b.note, OUTREACH_MAX.note, true), done = b.done;
  if (note === false || (!done && note)) return bad(c);
  const id = await at(c, "votask", b.ref);
  return id ? write(c, "done", done ? "task done" : "task opened again", { id, done, note }, (who) => sampleVolunteer.done(who, id, done, note)) : gone(c);
});

memberOutreach.post("/drop", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["ref"])) return bad(c);
  const id = await at(c, "votask", b.ref);
  return id ? write(c, "drop", "task taken off", { id }, (who) => sampleVolunteer.drop(who, id)) : gone(c);
});

memberOutreach.post("/back", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["ref", "note"])) return bad(c);
  const note = typed(b.note, OUTREACH_MAX.note, true);
  if (note === false) return bad(c);
  const id = await at(c, "votask", b.ref);
  return id ? write(c, "back", "inquiry given back", { id, note }, (who) => sampleVolunteer.back(who, id, note)) : gone(c);
});
