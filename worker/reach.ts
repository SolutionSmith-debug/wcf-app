// Reaching someone straight from a follow-up (Seth, Dec 23 2026: "we should be able to message the user directly and
// automatically log an outreach"): /api/outreach/:id/*
//
//   GET  /:id/ways      who it is about and which ways are open to them
//   POST /:id/message   {way: "email"|"app", text, key}: send it, and log the try on the follow-up
//   POST /:id/call      {result: "voicemail"|"no_answer", note}: log a call that didn't get through
//   POST /:id/emails    {do: "stop"|"start"}: the automatic emails to someone staff couldn't reach (Salesforce sends those, WCF_OutreachRetry)
//
// Runs as the signed-in staff member through WCF_AppReach: only someone who may work that follow-up sees how to reach the
// person or writes to them. A message or a missed call is a try. It never changes the follow-up's status, so it never closes one.
//
// An email says it is from WCF and nothing about why: a fixed subject, no program, no staff name, and the private words in
// src/lib/reach.ts are refused. A message in the app is read after signing in; its email says only that there is one.
// The order matters: Salesforce keeps the message first, then it goes out, then it is logged. So nothing goes out that
// Salesforce would refuse. Right before an email leaves, claim() writes that down once. So when Salesforce's answer is lost, the same
// press again finishes what wasn't done (sends it, or only logs it), and still never sends twice.
//
// The activity log gets the follow-up, the way and what became of it: never the words, the address or the note. Never an agent tool.
// Text messages (SMS) aren't here: WCF has no texting service.

import { Hono } from "hono";
import { CONTACT_EMAIL } from "../src/legal/links";
import { isTrackKey, type TrackKey } from "../src/lib/tracks";
import { CALL_NOTE_MAX, REACH_MAX, isCallResult, isReachWay, privateWords, type ReachSent, type ReachStop, type ReachWay, type ReachWays } from "../src/lib/reach";
import { accountStatus } from "./accounts";
import { cleanItem, useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { MailUnsure, deliverOnce, sendMail } from "./mail";
import { sampleArrives } from "./member-from-wcf";
import { cleanEmail } from "./member-store";
import { mockEmails, mockReach, mockTried } from "./mock";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { SENT_ONCE, audit, now } from "./session";
import type { Env, Vars, WorkItem } from "./types";

export const reach = new Hono<{ Bindings: Env; Variables: Vars }>();
reach.use("*", requireSession);

const BASE = "/services/apexrest/wcfappreach/v1";
/** Why Salesforce said no to a message, passed on so the page can say it. */
const REFUSED = ["closed", "do_not_contact", "no_email", "email_opt_out", "no_account", "too_many"];

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const text = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const typed = (x: string) => x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim();

interface Facts { personId: string | null; firstName: string | null; phone: string | null; email: string | null; stop: boolean; optedOut: boolean; doNotCall: boolean; sensitive: boolean; track: Exclude<TrackKey, "facilitator"> | null }

async function facts(c: C, id: string): Promise<Facts> {
  const r = obj(mock(c) ? mockReach(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/ways", { id }, undefined, BASE));
  if (typeof r.id !== "string" || r.id.slice(0, 15) !== id.slice(0, 15)) throw new SalesforceError("upstream", "ways answer did not match");
  return {
    personId: typeof r.personId === "string" && validId(c, r.personId) ? r.personId : null, firstName: text(r.firstName, 80), phone: text(r.phone, 40), email: text(r.email, 254),
    stop: r.stop !== null && r.stop !== undefined, optedOut: r.emailStop !== null && r.emailStop !== undefined, doNotCall: r.doNotCall === true, sensitive: r.sensitive !== false,
    // Whose address it goes out from. High-risk and check-in follow-ups are no track's, so those use the info address.
    track: isTrackKey(r.track) && r.track !== "facilitator" ? r.track : null,
  };
}

async function ways(c: C, f: Facts): Promise<ReachWays> {
  const all: ReachStop | null = f.stop ? "do_not_contact" : null;
  // In the sample data the made-up member always has an account, so both sides can be tried.
  const account = f.personId !== null && ((mock(c) && f.personId === "003SAMPLE0000001") || (await accountStatus(c.env, f.personId)).state === "active");
  return {
    firstName: f.firstName, phone: f.phone, email: f.email, stop: f.stop, doNotCall: f.doNotCall, sensitive: f.sensitive,
    emailStop: all ?? (cleanEmail(f.email) === null ? "no_email" : f.optedOut ? "email_opt_out" : null),
    appStop: all ?? (account ? null : "no_account"),
  };
}

function trouble(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.apexCode && REFUSED.includes(e.apexCode)) return c.json({ error: e.apexCode }, 409);
  return handleSfError(c, e);
}
const note = (c: C, action: string, id: string, outcome: "ok" | "denied" | "error", detail: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: id, outcome, detail });
};
const why = (e: unknown) => (e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
const denied = (e: unknown) => (e instanceof SalesforceError && e.code === "forbidden" ? "denied" as const : "error" as const);

reach.get("/:id/ways", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await ways(c, await facts(c, id)));
  } catch (e) {
    return trouble(c, e);
  }
});

reach.post("/:id/message", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id) || !b || Object.keys(b).some((k) => !["way", "text", "key"].includes(k)) || !isReachWay(b.way) || typeof b.text !== "string"
    || typeof b.key !== "string" || !/^[A-Za-z0-9-]{16,40}$/.test(b.key)) return c.json({ error: "bad_request" }, 400);
  const way: ReachWay = b.way, words = typed(b.text), key = b.key;
  if (!words) return c.json({ error: "empty" }, 400);
  if (words.length > REACH_MAX) return c.json({ error: "message_too_long" }, 400);
  try {
    const f = await facts(c, id), open = await ways(c, f);
    const stop = way === "email" ? open.emailStop : open.appStop;
    if (stop) return c.json({ error: stop }, 409);
    const hidden = way === "email" && f.sensitive ? privateWords(words) : [];
    if (hidden.length > 0) return c.json({ error: "private_words", words: hidden }, 400);

    const m = await start(c, id, way, words, key, f);
    if (!m.fresh && m.state !== "Sending") {
      if (m.state !== "Sent" && m.state !== "Held") return c.json({ error: "unsure" }, 409);
      // One in the app goes on: its email may still be owed.
      if (way === "email") return c.json({ way, state: m.state === "Held" ? "held" : "sent", notice: null, logged: true, item: null } satisfies ReachSent);
    }
    const to = cleanEmail(m.email);
    const origin = mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
    let went: "sent" | "outbox" | "failed" = "sent";
    if (way === "email") {
      const before = await claim(c.env, m.id);
      // Another press is sending it right now, or was cut off while it did: whether it went out can't be known.
      if (before === "sending") return c.json({ error: "unsure" }, 409);
      went = before ?? (to ? await deliverOnce(c.env, "outreach", to, { ...email(f.firstName, words), from: f.track ?? "info" }) : "failed");
      if (before === null) await settle(c.env, m.id, went);
    }
    const result = went === "outbox" ? "held" : went;
    const item = await done(c, id, m.id, way, result, words);
    if (result === "failed") {
      await note(c, "outreach.message", id, "error", `${way}, not sent`);
      return c.json({ error: "email_failed" }, 502);
    }
    let notice: ReachSent["notice"] = null;
    if (way === "app") {
      // Not in the app yet if Salesforce couldn't finish it, so no email says it is.
      if (item === null) {
        await note(c, "outreach.message", id, "error", "app, not finished");
        return c.json({ error: "not_finished" }, 502);
      }
      const before = await claim(c.env, m.id);
      const n: Went = before === "sending" ? "sent" : before ?? (to ? await sendMail(c.env, origin, "message", to, "", undefined, f.track ?? "info") : "failed");
      if (before === null) await settle(c.env, m.id, n);
      notice = n === "outbox" ? "held" : n === "sent" ? "sent" : "none";
      if (mock(c) && f.personId) sampleArrives(f.personId, words);
    }
    await note(c, "outreach.message", id, "ok", [way, result === "held" && "held", item === null && "not logged"].filter(Boolean).join(", "));
    return c.json({ way, state: result, notice, logged: item !== null, item } satisfies ReachSent);
  } catch (e) {
    if (e instanceof MailUnsure) {
      // It may have gone. Its turn stays taken, so pressing again never sends a second one.
      await note(c, "outreach.message", id, "error", `${way}, not known if sent`);
      return c.json({ error: "unsure" }, 409);
    }
    await note(c, "outreach.message", id, denied(e), `${way}, ${why(e)}`);
    return trouble(c, e);
  }
});

/** The words staff wrote, in WCF's plain layout. The same lines at the end of every one, so they say nothing about this person. */
function email(firstName: string | null, words: string) {
  return {
    subject: "A message from Warriors Choice Foundation", hello: firstName ? `Hello ${firstName},` : "Hello,", replyTo: CONTACT_EMAIL,
    lead: words,
    after: [
      `To answer, reply to this email or write to ${CONTACT_EMAIL}.`,
      "Please don't send anything urgent by email. In an emergency, call 911. The Veterans Crisis Line is open day and night: call 988 and press 1, or text 838255.",
    ],
  };
}

type Went = "sent" | "outbox" | "failed";
/** Takes this message's one turn to send its email. Null = it is this request's turn; else what became of the earlier turn. */
export async function claim(env: Env, message: string): Promise<"sending" | "sent" | "outbox" | null> {
  const key = SENT_ONCE + message;
  const mine = await env.DB.prepare("INSERT OR IGNORE INTO app_state (key, value, updated_at) VALUES (?, 'sending', ?) RETURNING key").bind(key, now()).first();
  if (mine) return null;
  const had = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(key).first<{ value: string }>();
  return had?.value === "sent" || had?.value === "outbox" ? had.value : "sending";
}
/** Trouble here leaves the turn taken: the email is never sent again, and the person is told to look. */
export async function settle(env: Env, message: string, went: Went): Promise<void> {
  const key = SENT_ONCE + message;
  await (went === "failed" ? env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(key) : env.DB.prepare("UPDATE app_state SET value = ? WHERE key = ?").bind(went, key))
    .run().catch(() => console.error("reach_settle_failed"));
}

/** Asked a second time when the answer is lost: the key makes it the same message. */
async function start(c: C, id: string, way: ReachWay, words: string, key: string, f: Facts): Promise<{ id: string; state: string; fresh: boolean; email: string | null }> {
  if (mock(c)) return sampleStart(id, key, f.optedOut ? null : f.email);
  const ask = () => apex<unknown>(c.env, c.get("session"), "POST", "/start", undefined, { id, way, text: words, key }, BASE);
  const r = obj(await ask().catch((e: unknown) => {
    if (e instanceof SalesforceError && (e.code !== "upstream" || e.apexCode)) throw e;
    return ask();
  }));
  if (typeof r.message !== "string" || !validId(c, r.message) || typeof r.state !== "string") throw new SalesforceError("upstream", "message answer did not match");
  return { id: r.message, state: r.state, fresh: r.fresh === true, email: text(r.email, 254) };
}

/** Logs what became of it. The message has gone by now, so trouble here is said ("not logged") rather than thrown. */
async function done(c: C, id: string, message: string, way: ReachWay, result: "sent" | "held" | "failed", words: string): Promise<WorkItem | null> {
  if (mock(c)) {
    samples.set(message, result === "held" ? "Held" : result === "sent" ? "Sent" : "Failed");
    const what = way === "app" ? "Sent a message in the WCF app" : result === "held" ? "Wrote an email (not delivered: real email is off here)" : "Sent an email";
    return result === "failed" ? null : mockTried(id, `${what}: ${words.replace(/\s+/g, " ")}`);
  }
  for (let tries = 0; tries < 2; tries++) {
    try {
      return cleanItem(obj(await apex<unknown>(c.env, c.get("session"), "POST", "/done", undefined, { message, result }, BASE)).item);
    } catch (e) {
      console.error("reach_done_failed", why(e));
    }
  }
  return null;
}

reach.post("/:id/call", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), raw = b?.note ?? "";
  if (!validId(c, id) || !b || Object.keys(b).some((k) => k !== "result" && k !== "note") || !isCallResult(b.result) || typeof raw !== "string") return c.json({ error: "bad_request" }, 400);
  const said = typed(raw), result = b.result;
  if (said.length > CALL_NOTE_MAX) return c.json({ error: "call_note_too_long" }, 400);
  try {
    const key = saveKey(c);
    const item = mock(c) ? sampleOnce(`call:${id}`, key, () => mockTried(id, `${result === "voicemail" ? "Called, left a voicemail" : "Called, no answer"}${said && `: ${said.replace(/\s+/g, " ")}`}`))
      : cleanItem(obj(await apex<unknown>(c.env, c.get("session"), "POST", "/call", undefined, { id, result, note: said || null, key }, BASE)).item);
    await note(c, "outreach.call", id, "ok", result);
    return c.json({ item });
  } catch (e) {
    await note(c, "outreach.call", id, denied(e), why(e));
    return trouble(c, e);
  }
});

reach.post("/:id/emails", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), what = b?.do;
  if (!validId(c, id) || !b || Object.keys(b).length !== 1 || (what !== "stop" && what !== "start")) return c.json({ error: "bad_request" }, 400);
  try {
    const item = mock(c) ? mockEmails(id, what) : cleanItem(obj(await apex<unknown>(c.env, c.get("session"), "POST", "/emails", undefined, { id, do: what }, BASE)).item);
    await note(c, "outreach.emails", id, "ok", what);
    return c.json({ item });
  } catch (e) {
    await note(c, "outreach.emails", id, denied(e), `${what}, ${why(e)}`);
    return trouble(c, e);
  }
});

// ── sample data (localhost only) ─────────────────────────────────────────────

const samples = new Map<string, string>();
function sampleStart(outreach: string, key: string, address: string | null) {
  const id = `${outreach}:${key}`, had = samples.get(id);
  if (!had) samples.set(id, "Sending");
  return { id, state: had ?? "Sending", fresh: !had || had === "Failed", email: address };
}
