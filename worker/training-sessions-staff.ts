// One-on-one training, the trainers' side (/api/training-sessions; Seth, Dec 24 2026). The shared lessons stay general: what is particular to one
// dog comes from these sessions, as notes in that handler's account.
//
//   GET  /                everything open, the latest finished ones, and who can take a session
//   GET  /:id             one session with its notes, and what was shared before about the same dog
//   POST /:id/schedule    {rev, startsAt, minutes, trainer, link}: set it, or change what was set
//   POST /:id/notes       {rev, rough, workedOn, howItWent, practiceNext, watchFor, share}: save a draft, or share with the handler
//   POST /:id/cancel      {rev}
//
// Runs as the signed-in staff member through WCF_AppTrainingSessions (the Handler training role). Nobody sees or works on their own.
// The trainer pastes a Zoom link that joins a meeting; one that starts it as the host is refused, because the handler gets the link.
//
// Emails say a meeting has a time, moved or is off, or that something new is in the account: never the dog, a program, a trainer or a word of
// the notes. Whom WCF may write to comes from Salesforce, and that address never goes to the browser. The activity log gets the session and
// the step only. Never an agent tool, no export.

import { Hono } from "hono";
import { CONTACT_EMAIL } from "../src/legal/links";
import {
  ASK_MAX, PART_KEYS, PART_MAX, ROUGH_MAX, SESSION_DAYS, SESSION_LENGTHS, SESSION_TIMES, TOPICS_MAX, zoomLink,
  type SessionParts, type SessionTold, type StaffSession, type StaffSessionDetail, type StaffSessions, type StaffSessionSaved, type StaffSessionStatus,
} from "../src/lib/training-sessions";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { deliver } from "./mail";
import { details, line, list } from "./member-events";
import { cleanEmail } from "./member-store";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { among, isoTime, minutesOf, words } from "./training-sessions";
import { sampleList, sampleOne, sampleSave } from "./training-sessions-sample";
import type { Env, Vars } from "./types";

export const trainingSessionsStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
trainingSessionsStaff.use("*", requireSession);

const PATH = "/training-sessions";
const STATUSES: StaffSessionStatus[] = ["Asked", "Scheduled", "Done", "Cancelled"];
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["changed", "closed", "not_yet", "already_shared", "bad_time", "bad_link", "bad_trainer", "empty"];

const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && /^(003|005|a0X)SAMPLE[0-9]{7}$/.test(x)));
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

const parts = (o: Record<string, unknown>): SessionParts => ({
  workedOn: details(o.workedOn, PART_MAX), howItWent: details(o.howItWent, PART_MAX), practiceNext: details(o.practiceNext, PART_MAX), watchFor: details(o.watchFor, PART_MAX),
});
function shapeRow(o: Record<string, unknown>): StaffSession | null {
  const status = STATUSES.find((s) => s === o.status);
  if (!idIn(o.id, true) || !idIn(o.personId, true) || !status) return null;
  return {
    id: o.id, personId: o.personId, person: line(o.person, 121) || "Handler", dog: line(o.dog, 80) || null, status, topics: words(o.topics).slice(0, TOPICS_MAX), ask: details(o.ask, ASK_MAX),
    days: among(o.days, SESSION_DAYS), times: among(o.times, SESSION_TIMES), newTime: o.newTime === true, askedOn: isoTime(o.askedOn), trainerId: idIn(o.trainerId, true) ? o.trainerId : null,
    trainer: line(o.trainer, 121) || null, startsAt: isoTime(o.startsAt), minutes: minutesOf(o.minutes), link: zoomLink(o.link), sharedOn: isoTime(o.sharedOn), seenOn: isoTime(o.seenOn),
  };
}
export function shapeSessions(raw: unknown): StaffSessions {
  const o = obj(raw);
  return {
    sessions: list(o.sessions).slice(0, 700).flatMap((s) => shapeRow(s) ?? []),
    trainers: list(o.trainers).slice(0, 100).flatMap((t) => (idIn(t.id, true) && line(t.name, 121) ? [{ id: t.id, name: line(t.name, 121), me: t.me === true }] : [])),
  };
}
export function shapeSession(raw: unknown, asked: string): StaffSessionDetail {
  const o = obj(raw), row = shapeRow(o);
  if (!row || row.id.slice(0, 15) !== asked.slice(0, 15) || typeof o.rev !== "string" || !/^[0-9a-f]{32}$/.test(o.rev)) throw new SalesforceError("upstream", "session answer did not match");
  return {
    ...row, ...parts(o), rough: details(o.rough, ROUGH_MAX), rev: o.rev,
    earlier: list(o.earlier).slice(0, 5).flatMap((e) => (idIn(e.id, true) ? [{ id: e.id, startsAt: isoTime(e.startsAt), ...parts(e) }] : [])),
  };
}

const reason = (e: unknown): string | null => (e instanceof No ? e.code : e instanceof SalesforceError && e.apexCode && REASONS.includes(e.apexCode) ? e.apexCode : null);
class No extends Error { constructor(public code: string) { super(code); } }
const read = async (c: C, id: string) => shapeSession(mock(c) ? sampleOne(id) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/one`, { id }), id);

trainingSessionsStaff.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeSessions(mock(c) ? sampleList() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/list`)));
  } catch (e) {
    return handleSfError(c, e);
  }
});
trainingSessionsStaff.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!idIn(id, mock(c)) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await read(c, id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One change, then the handler's email if there is something to tell them. */
async function save(c: C, id: string, step: "schedule" | "notes" | "cancel", body: Record<string, unknown>) {
  const s = c.get("session");
  const log = (what: string, outcome: "ok" | "denied" | "error", detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `training_session.${what}`, recordId: id, outcome, detail });
  const what = step === "notes" ? (body.share ? "share" : "draft") : step;
  let before: StaffSessionDetail | undefined, raw: Record<string, unknown> | null = null, now: StaffSessionDetail;
  try {
    before = await read(c, id);
    raw = obj(mock(c) ? sampleSave(id, step, body, (code) => new No(code)) : await apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, { id, ...body }));
    now = shapeSession(raw, id);
  } catch (e) {
    // No answer isn't a no. Salesforce may have saved the change and only its answer was lost on the way: if the session
    // now reads the way this change leaves it, it went through, and the trainer isn't told that nothing was saved.
    const after = before && noAnswer(e) ? await read(c, id).catch(() => null) : null;
    if (!before || !after || !wentThrough(step, body, before, after)) {
      const why = reason(e);
      await log(what, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", why ?? (e instanceof SalesforceError ? e.code : "error"));
      return why ? c.json({ error: why === "closed" ? "session_closed" : why === "empty" ? "no_notes" : why }, 409) : handleSfError(c, e);
    }
    raw = null;
    now = after;
  }
  await log(what, "ok");
  // Saved by now, so trouble with the email is told as that and never as a failed save.
  const news = newsFor(before, now, mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN);
  let told: SessionTold = null;
  if (news && !raw) {
    // The handler's address comes with Salesforce's answer. That answer was lost, so nothing can be sent: the trainer is told to let them know.
    told = "failed";
  } else if (news && raw) {
    const to = cleanEmail(raw.email);
    const went = to ? await deliver(c.env, "session", to, { ...news, from: "k9" }).catch(() => "failed" as const) : null;
    told = went === null ? "none" : went === "outbox" ? "held" : went;
  }
  return c.json({ session: now, told } satisfies StaffSessionSaved);
}

/** Salesforce didn't say no: no answer came at all (it took too long, or the line dropped), or one that says nothing about the change. */
const noAnswer = (e: unknown): boolean => !(e instanceof No) && (!(e instanceof SalesforceError) || (e.code === "upstream" && !e.apexCode));

/**
 * Whether the session now reads the way this change leaves it, and didn't before. Then the change was saved, whatever became
 * of the answer. Every part the step sets has to be exactly what was asked, so another trainer's change is never taken for this one.
 */
function wentThrough(step: "schedule" | "notes" | "cancel", body: Record<string, unknown>, before: StaffSessionDetail, now: StaffSessionDetail): boolean {
  if (step === "cancel") return before.status !== "Cancelled" && now.status === "Cancelled";
  const set: [keyof StaffSessionDetail, unknown][] = step === "schedule"
    ? [["startsAt", body.startsAt], ["minutes", body.minutes], ["trainerId", body.trainer], ["link", body.link]]
    : (["rough", ...PART_KEYS] as const).map((k) => [k, body[k] ?? null]);
  const status = step === "schedule" ? "Scheduled" : body.share ? "Done" : before.status;
  return now.status === status && set.every(([k, asked]) => now[k] === asked) && (before.status !== status || set.some(([k]) => before[k] !== now[k]));
}

/** "Tuesday, January 5 at 6:30 PM Eastern time". */
const whenText = (iso: string) => {
  const d = new Date(iso), tz = { timeZone: "America/New_York" } as const;
  return `${d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "long", day: "numeric" })} at ${d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" })} Eastern time`;
};
/** What to tell the handler, if anything. Neutral: someone who sees the phone learns that there is a meeting with WCF, and nothing about what. */
export function newsFor(before: StaffSession, now: StaffSession, origin: string): { subject: string; lead: string; after: string[] } | null {
  const see = `Go to ${origin}/member/signin and sign in`, ask = `Questions? Email ${CONTACT_EMAIL}.`;
  if (now.status === "Scheduled" && now.startsAt && (before.status !== "Scheduled" || before.startsAt !== now.startsAt)) {
    const moved = before.status === "Scheduled";
    return { subject: moved ? "Your meeting with WCF has a new time" : "Your meeting with WCF has a time", lead: `Your meeting with WCF is on ${whenText(now.startsAt)}. It's on Zoom.`,
      after: [`${see} to get the link to join. If the time doesn't work, you can ask for another one there.`, ask] };
  }
  if (now.status === "Cancelled" && before.status !== "Cancelled") return { subject: "Your meeting with WCF is off", lead: "The meeting you asked WCF for isn't going ahead.", after: [`${see} if you'd like to ask for another one.`, ask] };
  // Notes put right after they were shared don't send a second email: My steps shows them as new again.
  if (now.status === "Done" && before.status !== "Done") return { subject: "Something new is in your WCF account", lead: "WCF added something for you to read.", after: [`${see}. My steps shows you what it is.`, ask] };
  return null;
}

const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join() && typeof b.rev === "string" && /^[0-9a-f]{32}$/.test(b.rev);
const MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/;

trainingSessionsStaff.post("/:id/schedule", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!idIn(id, mock(c)) || !only(b, ["rev", "startsAt", "minutes", "trainer", "link"]) || !idIn(b.trainer, mock(c)) || !(SESSION_LENGTHS as readonly unknown[]).includes(b.minutes)) return c.json({ error: "bad_request" }, 400);
  if (typeof b.startsAt !== "string" || !MINUTE.test(b.startsAt) || !(Date.parse(b.startsAt) > Date.now())) return c.json({ error: "bad_time" }, 400);
  const link = zoomLink(b.link);
  if (!link) return c.json({ error: "bad_link" }, 400);
  return save(c, id, "schedule", { rev: b.rev, startsAt: b.startsAt, minutes: b.minutes, trainer: b.trainer, link });
});
trainingSessionsStaff.post("/:id/notes", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!idIn(id, mock(c)) || !only(b, ["rev", "rough", "share", ...PART_KEYS]) || typeof b.share !== "boolean") return c.json({ error: "bad_request" }, 400);
  const out: Record<string, unknown> = { rev: b.rev, share: b.share };
  for (const k of ["rough", ...PART_KEYS]) {
    const v = b[k] ?? "", max = k === "rough" ? ROUGH_MAX : PART_MAX;
    if (typeof v !== "string" || v.length > max) return c.json({ error: "bad_request" }, 400);
    out[k] = details(v, max);
  }
  if (b.share && PART_KEYS.every((k) => out[k] === null)) return c.json({ error: "no_notes" }, 400);
  return save(c, id, "notes", out);
});
trainingSessionsStaff.post("/:id/cancel", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  return idIn(id, mock(c)) && only(b, ["rev"]) ? save(c, id, "cancel", { rev: b.rev }) : c.json({ error: "bad_request" }, 400);
});
