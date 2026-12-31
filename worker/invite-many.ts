// Inviting several people at once (Seth, Dec 31 2026: "we will invite all Warrior's Choice participants to make the applicable account", "We will
// send out all invites at the same time").
//
//   POST /api/accounts/invite-many {people: [Contact Id]}   a few at a time (INVITE_BATCH); the page sends the next few when these are done
//
// Everyone is checked again the moment before their email goes: Salesforce says whether they are a participant, may be emailed and are the only one
// with that address (WCF_AppInvites), and the app whether they already have an account or an invitation. So pressing it twice, or two people pressing
// at once, sends nobody two (firstInvite). Nobody is invited at an address the app can't really email yet. Each person gets an answer of their own.
//
// For admins and the Resiliency track, which Salesforce decides. Never an agent tool. The activity log gets whose record and the step: never an address.

import { INVITE_BATCH, type InviteResult, type InviteWhy } from "../src/lib/invites";
import { useMock } from "./data";
import { handleSfError, jsonObject, validId, type C } from "./guard";
import { MailUnsure, canReach, mailOnce } from "./mail";
import { cleanEmail, emailMac, firstInvite, inviteNotSent, INVITE_S } from "./member-store";
import { mockInvitees } from "./mock";
import { SalesforceError, apex } from "./salesforce";
import { audit, now } from "./session";
import { inSandbox } from "./shared-account";
import type { Env } from "./types";

interface Invitee { id: string; own: boolean; name: string; email: string | null; stop: "do_not_contact" | "email_opt_out" | null; participant: boolean; sameEmail: number }
/** One person as Salesforce describes them. Anything odd counts against sending. */
function shape(x: unknown): Invitee | null {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (typeof o.id !== "string") return null;
  return {
    id: o.id, own: o.own === true, name: typeof o.name === "string" ? o.name.slice(0, 121) : "", email: cleanEmail(o.email),
    stop: o.stop === null || o.stop === undefined ? null : o.stop === "email_opt_out" ? "email_opt_out" : "do_not_contact",
    participant: o.participant === true, sameEmail: typeof o.sameEmail === "number" ? o.sameEmail : 99,
  };
}

/** What the app itself knows against inviting them now. */
async function known(env: Env, id: string, eMac: string): Promise<InviteWhy | null> {
  const taken = (await env.DB.prepare("SELECT contact_id FROM members WHERE contact_id = ? OR email_mac = ?").bind(id, eMac).all<{ contact_id: string }>()).results;
  if (taken.length) return taken.some((m) => m.contact_id === id) ? "has_account" : "email_in_use";
  const open = (await env.DB.prepare("SELECT contact_id, status, reason, created_at FROM member_invites WHERE (contact_id = ? OR email_mac = ?) AND status IN ('sent', 'review')")
    .bind(id, eMac).all<{ contact_id: string; status: string; reason: string | null; created_at: number }>()).results;
  if (open.some((i) => i.contact_id === id && i.status === "sent" && i.created_at > now() - INVITE_S)) return "already_invited";
  if (open.some((i) => i.contact_id !== id && i.status === "sent")) return "email_in_use";
  // One whose email didn't go out is simply tried again.
  return open.some((i) => i.status === "review" && !(i.contact_id === id && i.reason === "email_failed")) ? "review" : null;
}

async function inviteOne(c: C, p: Invitee, origin: string, practice: boolean): Promise<InviteResult["said"]> {
  const env = c.env;
  if (p.own) return "own_record";
  if (!p.participant) return "not_participant";
  if (p.stop) return p.stop;
  if (!p.email) return "no_email";
  const why = await known(env, p.id, await emailMac(env, p.email));
  if (why) return why;
  if (p.sameEmail !== 1) return "same_email";
  if (!practice && !(await canReach(env, p.email))) return "not_yet";
  const made = await firstInvite(env, p.id, p.email);
  if (!made) return (await known(env, p.id, await emailMac(env, p.email))) ?? "already_invited";
  let sent: Awaited<ReturnType<typeof mailOnce>>;
  try {
    sent = await mailOnce(env, origin, "invite", p.email, made.code);
  } catch (e) {
    // It may be in their inbox, so the code in it keeps working.
    if (e instanceof MailUnsure) return "unsure";
    throw e;
  }
  if (sent !== "failed") return sent === "outbox" ? "held" : "sent";
  await inviteNotSent(env, made.id);
  return "email_failed";
}

export async function inviteMany(c: C): Promise<Response> {
  const b = await jsonObject(c), ids = b?.people, s = c.get("session");
  if (!b || Object.keys(b).length !== 1 || !Array.isArray(ids) || ids.length === 0 || ids.length > INVITE_BATCH || !ids.every((x): x is string => typeof x === "string" && validId(c, x)) || new Set(ids).size !== ids.length)
    return c.json({ error: "bad_request" }, 400);
  const mock = useMock(c.env, c.req.url), origin = mock || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
  // Under a shared login the app keeps someone's own record closed to them, so it isn't even asked about (own-record.ts).
  const own = (id: string) => s.ownContact !== null && s.ownContact !== undefined && id.slice(0, 15) === s.ownContact.slice(0, 15);
  const asked = ids.filter((id) => !own(id));
  let people = new Map<string, Invitee>();
  try {
    const raw = !asked.length ? { people: [] } : mock ? mockInvitees(asked) : await apex<{ people?: unknown }>(c.env, s, "POST", "/invites/check", undefined, { ids: asked });
    if (!Array.isArray(raw?.people)) throw new SalesforceError("upstream", "could not read who may be invited");
    people = new Map(raw.people.flatMap((x) => { const p = shape(x); return p ? [[p.id.slice(0, 15), p] as const] : []; }));
  } catch (e) {
    return handleSfError(c, e);
  }
  // Where everyone is made up, a held email is what should happen. Anywhere else it would be an invitation nobody gets.
  const practice = mock || inSandbox(c.env.SF_MEMBER_URL), results: InviteResult[] = [];
  for (const id of ids) {
    const p = people.get(id.slice(0, 15));
    let said: InviteResult["said"];
    try {
      said = own(id) ? "own_record" : p ? await inviteOne(c, p, origin, practice) : "not_found";
    } catch (e) {
      // One person's trouble is not everyone's, and the ones already sent have to be said.
      console.error("invite_many_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
      said = "error";
    }
    const went = said === "sent" || said === "held";
    if (went || said === "unsure" || said === "email_failed" || said === "error")
      await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.invite", recordId: id, outcome: went ? "ok" : "error", detail: said === "email_failed" ? "email not sent" : said === "unsure" ? "email may not have gone" : "several at once" });
    results.push({ id, said });
  }
  return c.json({ results });
}
