// "Feedback" on the member side: /api/member/feedback (Seth, Dec 29 2026: "for all users"), so every account has it, volunteers and
// donors too. Data from the Apex class WCF_MemberFeedback, run by the member service user:
//   GET  /   what they sent, newest first, and where each one stands
//   POST /   {kind, about, text}
//
// WCF's admins read it with the member's name, and the page and the privacy notice say so. The Contact comes only from the session, and
// every answer must name that same Contact. The member never sees who at WCF is on it. A watch phrase only shows the writer the crisis
// lines: nothing is kept about it. The activity log gets "feedback sent" and the record: never the words, the page or the kind. No AI
// agent tool reads this, and none may be added.

import { Hono } from "hono";
import type { MemberFeedback } from "../src/lib/feedback";
import { useMock } from "./data";
import { cleanFeedback, deviceFor, shapeSent } from "./feedback";
import { sampleMemberMine, sampleMemberSend } from "./feedback-sample";
import { list, obj, unreadable } from "./fitness-data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch } from "./member-data";
import { slowDown, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";

export const FEEDBACK_BASE = "/services/apexrest/wcfmemberfeedback/v1";

class Enough extends Error {}
async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.ok) return mustBeFor(await res.json(), contactId);
  const why = obj(await res.json().catch(() => null)).error;
  if (res.status === 409 && why === "enough") throw new Enough();
  throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : res.status === 400 ? "bad_request" : "upstream", `member feedback ${res.status}`);
}
function shape(raw: Record<string, unknown>): MemberFeedback {
  if (!Array.isArray(raw.mine)) throw unreadable("the feedback");
  return { mine: list(raw.mine, 100).flatMap((x) => shapeSent(x)?.sent ?? []), more: typeof raw.more === "number" && raw.more > 0 ? Math.floor(raw.more) : 0, support: raw.support === true };
}

export const memberFeedback = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberFeedback.use("*", requireMember, noInput);
const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Enough) return c.json({ error: "enough" }, 409);
  console.error(`member_feedback_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

memberFeedback.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(shape(mock(c) ? sampleMemberMine(id) : await answer(await serviceFetch(c.env, "/mine", { base: FEEDBACK_BASE, query: { contact: id } }), id)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

memberFeedback.post("/", requireAppWrite, async (c) => {
  const f = cleanFeedback(await jsonObject(c)), m = c.get("member");
  if (!f) return c.json({ error: "bad_request" }, 400);
  const w = await slowDown(c.env, "member-feedback", m.memberId, { free: 12, capS: 3600, quietS: 6 * 3600 });
  if (w) return wait(c, w);
  const body = { ...f, device: deviceFor(f.kind, c.req.header("User-Agent")) }, key = saveKey(c);
  try {
    const raw = mock(c) ? sampleOnce(`feedback:${m.contactId}`, key, () => sampleMemberSend(m.contactId, body))
      : await answer(await serviceFetch(c.env, "/send", { base: FEEDBACK_BASE, body: { contact: m.contactId, ...body, saveKey: key } }), m.contactId);
    const now = shape(raw);
    await log(c, "member.feedback", m.contactId, "ok", "feedback sent");
    return c.json(now);
  } catch (e) {
    return trouble(c, "send", e);
  }
});
