// Resiliency check-ins: /api/member/checkin. The intake (Baseline) and every follow-up, taken in the app.
//
//   GET  /api/member/checkin         the check-in open for the signed-in member now, its wording, their saved answers
//   GET  /api/member/checkin/past    their past check-ins with the results letters they were emailed, and the course lessons
//   POST /api/member/checkin/draft   keep the answers so far (in Salesforce, never here)
//   POST /api/member/checkin/submit  hand it in: Salesforce turns it into an Assessment Result
//
// The Contact comes only from the session. A request names nothing but the check-in it is for (the wave),
// which Salesforce checks is the one open for this member. Answers are bounds-checked here and again there.
// The audit log records that a check-in was saved or handed in, and which one: never an answer or a score, or that the
// support words were shown.

import { Hono } from "hono";
import { CheckinRefused, memberCheckin, saveCheckin } from "./checkin-data";
import { pastCheckins } from "./checkin-past";
import { useMock } from "./data";
import { requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { notShared } from "./shared-account";
import { MemberServiceOff } from "./member-data";
import { programOnly } from "./member-me";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import type { Env, MemberVars } from "./types";
import { BASELINE, MAX_STEP, cleanAnswers, cleanIntake, isWave, phoneOk, type CheckinSave } from "../src/lib/checkin";

export const checkin = new Hono<{ Bindings: Env; Variables: MemberVars }>();
checkin.use("*", requireMember, noInput, programOnly);

/** Saving on every page turn: plenty for several sittings, not enough to hammer Salesforce. */
const DRAFT_LIMIT: Limit = { free: 150, capS: 300, quietS: NIGHT_S };
const SUBMIT_LIMIT: Limit = { free: 10, capS: 600 };
/** A whole check-in is about 2 KB as JSON. */
const MAX_BODY = 16_000;

const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof CheckinRefused) return c.json({ error: e.code }, e.code === "not_open" ? 409 : 400);
  console.error(`checkin_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** The body as one save, or null. Only these keys; a follow-up has no intake. */
async function body(c: MC): Promise<CheckinSave | null> {
  const len = Number(c.req.header("Content-Length") ?? "0");
  if (len > MAX_BODY) return null;
  let b: unknown;
  try {
    const t = await c.req.text();
    if (t.length > MAX_BODY) return null;
    b = JSON.parse(t);
  } catch {
    return null;
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const o = b as Record<string, unknown>;
  if (Object.keys(o).some((k) => !["wave", "step", "answers", "intake"].includes(k))) return null;
  if (!isWave(o.wave)) return null;
  const step = o.step ?? 0;
  if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > MAX_STEP) return null;
  const answers = cleanAnswers(o.answers);
  if (!answers) return null;
  const intake = o.wave === BASELINE ? cleanIntake(o.intake) : o.intake === undefined || o.intake === null ? null : undefined;
  if (intake === undefined || (o.wave === BASELINE && !intake)) return null;
  return { wave: o.wave, step, answers, intake };
}

checkin.get("/", noInput, async (c) => {
  try {
    return c.json(await memberCheckin(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

checkin.get("/past", noInput, async (c) => {
  try {
    return c.json(await pastCheckins(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "past", e);
  }
});

for (const kind of ["draft", "submit"] as const) {
  checkin.post(`/${kind}`, notShared, requireAppWrite, noInput, async (c) => {
    const sent = await body(c);
    if (!sent) return c.json({ error: "bad_request" }, 400);
    // A draft keeps a phone number only once it is one. Salesforce checks the number on a draft too and refuses all of it, so
    // while the box held half a number nothing was saved, and "Save and finish later" said to try again in a minute.
    const v = kind === "draft" && sent.intake?.phone && !phoneOk(sent.intake.phone) ? { ...sent, intake: { ...sent.intake, phone: null } } : sent;
    const m = c.get("member");
    // Sample data (localhost only) keeps nothing, so there's nothing to slow down, and checks can run it again and again.
    const w = mock(c) ? 0 : await slowDown(c.env, `checkin-${kind}`, m.memberId, kind === "submit" ? SUBMIT_LIMIT : DRAFT_LIMIT);
    if (w) return wait(c, w);
    try {
      const r = await saveCheckin(c.env, m.contactId, kind, v, mock(c));
      await log(c, `member.checkin.${kind}`, m.contactId, "ok", v.wave);
      return c.json(r);
    } catch (e) {
      if (e instanceof CheckinRefused) await log(c, `member.checkin.${kind}`, m.contactId, "denied", `${v.wave}: ${e.code}`);
      return trouble(c, kind, e);
    }
  });
}
