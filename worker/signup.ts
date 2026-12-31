// Creating a volunteer or donor account without an invitation: /api/member/signup.
//
// Seth, Dec 23 2026: volunteers and donors get accounts too, and anyone can create one "after an emailed code".
//   GET  /         {open}: whether this app takes sign-ups
//   POST /start    {email, botToken}: email a code. The answer is the same for every address
//   POST /finish   {code, first, last, password, photo, accept, notices, shared}: check the code, find or make the Contact, open the account
//
// The code proves the address is theirs, not who they are: people share one. So Salesforce decides which Contact it can
// be (Apex WCF_MemberSignup): a new one, or the single Contact with that address and name that is in no program. In any
// other case nothing opens, and a person at WCF looks first (Participants > Accounts to approve). The page then says
// only that WCF will finish the account, never why. An account that opens is the same as any other member account.
//
// Off unless SUPPORTER_SIGNUP is "1" and the member Salesforce connection is up. While real email is on, it also needs
// the bot check: this is the one place where anyone can have an email sent to any address.

import { Hono } from "hono";
import { open, sha256Hex } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, troubleName } from "./guard";
import { isRecordId, serviceFetch, serviceReady } from "./member-data";
import { botNo, from, log, mailLater, mailWait, network, noInput, origin, sixDigitCode, wait } from "./member";
import {
  CODE_LIMIT, NETWORK_LIMIT, alreadyJoined, askStaff, checkCode, claimCode, cleanEmail, clearSlowDown, createMemberSession, emailMac, keepCode, liveInvite,
  memberKey, newInvite, openAccount, pendingCode, releaseCode, rememberDevice, slowDown, startCode, uncount, useCode, waitsForStaff, type Limit,
} from "./member-store";
import { breachProblem, hashPassword, localProblem } from "./password";
import { MemberServiceOff, PHOTO_CHANGE_LIMIT, PhotoRefused, photoField, savePhoto } from "./photo-data";
import type { ReviewReason } from "./interest";
import { audit } from "./session";
import { SalesforceError } from "./salesforce";
import { botCheck, botSiteKey } from "./turnstile";
import type { Env, MemberVars } from "./types";
import { versionShown } from "../src/legal/version";

const BASE = "/services/apexrest/wcfmembersignup/v1";
/** Codes to one address from everywhere. Tighter than a password reset, because here the address may be a stranger's. */
const SIGNUP_MAIL_LIMIT: Limit = { free: 8, capS: 3600 };
const FIELDS = ["code", "first", "last", "password", "photo", "accept", "notices", "shared"];
const REASONS: readonly ReviewReason[] = ["same_email", "has_records", "other_name"];

export function signupOpen(env: Env, url: string): boolean {
  if (useMock(env, url)) return true;
  return env.SUPPORTER_SIGNUP === "1" && Boolean(env.MEMBER_KEY) && serviceReady(env) && (env.MAIL_MODE !== "send" || botSiteKey(env, url) !== null);
}

/** Salesforce keeps 80 characters of an address, and WCF_MemberSignup takes these. */
const signupEmail = (x: unknown): string | null => {
  const e = cleanEmail(x);
  return e && e.length <= 80 && /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(e) ? e : null;
};
/** Letters, spaces and what names have in them. No digits, links or markup end up in a Contact's name. */
export function personName(x: unknown, max: number): string | null {
  if (typeof x !== "string" || x.length > 400) return null;
  const s = x.normalize("NFC").replace(/\s+/g, " ").trim();
  return s.length <= max && /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(s) ? s : null;
}

export const signup = new Hono<{ Bindings: Env; Variables: MemberVars }>();

signup.get("/", noInput, (c) => c.json({ open: signupOpen(c.env, c.req.url) }));

/** Always the same answer. An address that already has an account gets a note on how to sign in instead of a code. */
signup.post("/start", requireAppWrite, noInput, async (c) => {
  if (!signupOpen(c.env, c.req.url)) return c.json({ error: "not_open" }, 503);
  const b = await jsonObject(c);
  const email = signupEmail(b?.email);
  if (!email) return c.json({ error: "bad_email" }, 400);
  const nw = await slowDown(c.env, "network", network(c), NETWORK_LIMIT);
  if (nw) return wait(c, nw);
  const bot = await botCheck(c, "signup", b?.botToken, origin(c));
  if (bot) return botNo(c, bot);
  const eMac = await emailMac(c.env, email);
  const w = (await mailWait(c, eMac)) || (await slowDown(c.env, "mail-signup", eMac, SIGNUP_MAIL_LIMIT));
  if (w) return wait(c, w);
  const code = await startCode(c, "signup", null, email);
  if (await hasAccount(c.env, "email_mac", eMac)) mailLater(c, "exists", email);
  else mailLater(c, "signup", email, code);
  return c.json({ ok: true });
});

/** The photo is saved before the account opens, as for an invitation: when Salesforce can't take it, the same code still works. */
signup.post("/finish", requireAppWrite, noInput, async (c) => {
  if (!signupOpen(c.env, c.req.url)) return c.json({ error: "not_open" }, 503);
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !FIELDS.includes(k))) return c.json({ error: "bad_request" }, 400);
  const code = sixDigitCode(b.code), pw = b.password, first = personName(b.first, 40), last = personName(b.last, 80);
  if (!code) return c.json({ error: "bad_code" }, 400);
  if (!first || !last) return c.json({ error: "bad_name" }, 400);
  if (b.accept !== true) return c.json({ error: "accept_required" }, 400);
  if (typeof pw !== "string") return c.json({ error: "password_short" }, 400);
  const pending = await pendingCode(c);
  if (!pending || pending.purpose !== "signup") return c.json({ error: "code_expired" }, 400);
  const email = await open(c.env.TOKEN_ENC_KEY, pending.email_enc), eMac = pending.email_mac;
  const local = localProblem(pw, email);
  if (local) return c.json({ error: local }, 400);
  const jpeg = photoField(b.photo);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, 400);
  const w = await slowDown(c.env, "code", from(c, eMac), CODE_LIMIT);
  if (w) return wait(c, w);

  const row = await checkCode(c, "signup", code);
  if (row === "gone") return c.json({ error: "code_expired" }, 400);
  if (row === "wrong") return c.json({ error: "bad_code" }, 400);
  await clearSlowDown(c.env, "code", from(c, eMac));
  const breach = await breachProblem(pw);
  if (breach) {
    await keepCode(c.env, row);
    return c.json({ error: breach }, 400);
  }
  // From here on it's their address, so the page may say so.
  if (await hasAccount(c.env, "email_mac", eMac)) {
    await useCode(c, row);
    return c.json({ error: "already_joined" }, 409);
  }
  if (!(await claimCode(c.env, row))) return c.json({ error: "code_expired" }, 400);

  const mock = useMock(c.env, c.req.url);
  try {
    const who = await whose(c.env, email, eMac, first, last, mock);
    if (!who) {
      await useCode(c, row);
      await clearSlowDown(c.env, "mail", from(c, eMac));
      return c.json({ next: "review" });
    }
    const pwait = await slowDown(c.env, "member-photo", who.inviteId, PHOTO_CHANGE_LIMIT);
    if (pwait) {
      await releaseCode(c.env, row);
      return wait(c, pwait);
    }
    try {
      await savePhoto(c.env, who.contactId, jpeg, mock);
    } catch (e) {
      await releaseCode(c.env, row);
      await log(c, "member.photo", who.contactId, "error", "added");
      if (e instanceof PhotoRefused) return c.json({ error: e.code === "bad_file" || e.code === "too_big" ? e.code : "rejected" }, 400);
      console.error("member_signup_photo_failed", e instanceof MemberServiceOff ? "not_connected" : troubleName(e));
      return c.json({ error: "photo_unsaved" }, 503);
    }
    await log(c, "member.photo", who.contactId, "ok", "added");
    const id = await openAccount(c.env, who.inviteId, await hashPassword(memberKey(c.env), pw), versionShown(b.notices));
    await useCode(c, row);
    if (!id) return c.json({ error: "already_joined" }, 409);
    await clearSlowDown(c.env, "mail", from(c, eMac));
    await uncount(c.env, "network", network(c));
    // The code proved the address, so this browser counts as known unless it's a shared one.
    await createMemberSession(c, id, b.shared !== true ? await rememberDevice(c, id) : null);
    await log(c, "member.join", who.contactId, "ok", who.how);
    return c.json({ next: "home" });
  } catch (e) {
    // Salesforce didn't answer. Nothing is half done that trying again doesn't finish.
    await releaseCode(c.env, row);
    console.error("member_signup_failed", e instanceof MemberServiceOff ? "not_connected" : troubleName(e));
    return c.json({ error: "signup_unfinished" }, 503);
  }
});

const hasAccount = async (env: Env, col: "email_mac" | "contact_id", value: string): Promise<boolean> =>
  (await env.DB.prepare(`SELECT 1 FROM members WHERE ${col} = ?`).bind(value).first()) !== null;

interface Whose { inviteId: string; contactId: string; how: "invited" | "signed up, new" | "signed up, matched" }

/** The one Contact this account may open, as an invitation ready to be used. Null = a person at WCF has to look first. */
async function whose(env: Env, email: string, eMac: string, first: string, last: string, mock: boolean): Promise<Whose | null> {
  // WCF already invited this address (or a sign-up stopped halfway): the invitation names the Contact, and Salesforce
  // says whether the name is theirs, so someone who shares the address doesn't open the invited person's record.
  const inv = await liveInvite(env, eMac);
  if (inv && (await alreadyJoined(env, inv.id))) return null;
  const waiting = await waitsForStaff(env, eMac);
  if (!inv && waiting) return null;

  const a: Placed = mock ? { result: inv ? "matched" : "new", reason: null, contactId: inv?.contactId ?? (await sampleContact(eMac)) } : await place(env, email, first, last, inv?.contactId);
  const ask = async (reason: ReviewReason): Promise<null> => {
    if (waiting) return null;
    await askStaff(env, a.contactId, eMac, reason, `${first} ${last}`);
    await audit(env, { actorName: "Sign-up page", action: "account.review", recordId: a.contactId, outcome: "ok", detail: reason });
    return null;
  };
  if (a.result === "review") return ask(a.reason ?? "same_email");
  if (inv) {
    if (a.contactId.slice(0, 15) !== inv.contactId.slice(0, 15)) throw new SalesforceError("upstream", "signup answer for another record");
    return { inviteId: inv.id, contactId: inv.contactId, how: "invited" };
  }
  if (await hasAccount(env, "contact_id", a.contactId)) return ask("has_account");
  const made = await newInvite(env, { contactId: a.contactId, email, source: "signup" });
  return made ? { inviteId: made.id, contactId: a.contactId, how: a.result === "new" ? "signed up, new" : "signed up, matched" } : ask("email_in_use");
}

interface Placed { result: "new" | "matched" | "review"; reason: ReviewReason | null; contactId: string }

async function place(env: Env, email: string, first: string, last: string, invited?: string): Promise<Placed> {
  const res = await serviceFetch(env, "/account", { base: BASE, body: { email, first, last, ...(invited ? { invited } : {}) } });
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member signup ${res.status}`);
  const r = (await res.json()) as Record<string, unknown> | null;
  const result = (["new", "matched", "review"] as const).find((x) => x === r?.result);
  if (!r || !result || !isRecordId(r.contactId)) throw new SalesforceError("upstream", "signup answer without a record");
  return { result, reason: REASONS.find((x) => x === r.reason) ?? null, contactId: r.contactId };
}

/** A made-up Contact for sample data on localhost, the same one each time for an address (member-me.ts: isSampleSupporter). */
async function sampleContact(eMac: string): Promise<string> {
  return `003SAMPLE${String(parseInt((await sha256Hex(eMac)).slice(0, 8), 16) % 1_000_000).padStart(6, "0")}9`;
}
