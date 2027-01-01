// The member (participant) side: /api/member/*.
//
// Members are not Salesforce users, so Salesforce can't keep one member's record from another.
// This file has to. The rules:
//  - The Contact comes only from the signed-in session, which got it from the invitation. No
//    member route takes a record id, and data routes refuse any input at all.
//  - A member cookie opens nothing on the staff side, and a staff cookie opens nothing here.
//  - What Salesforce sends back is checked against the session's Contact before it is shown.
//  - Sign-in answers never say whether an address has an account.

import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { PAGE_MARK } from "../src/lib/page-mark";
import { open, sameHex } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer, troubleName } from "./guard";
import { sendMail, type MailKind } from "./mail";
import { under } from "./counter";
import {
  CODE_LIMIT, DAY_MAX, MAIL_ALL_LIMIT, MAIL_LIMIT, MEMBER_ABSOLUTE_S, MEMBER_IDLE_S, NETWORK_LIMIT, PASSWORD_ALL_LIMIT, PASSWORD_LIMIT,
  alreadyJoined, checkCode, checkInvite, cleanEmail, clearSlowDown, countDay, createMemberSession, dropCookie, emailMac, endEverywhere, endMemberSession,
  keepCode, keepInvite, knownDevice, loadMember, memberKey, openAccount, pageMark, pendingCode, rememberDevice, renewInvite, slowDown,
  labelOf, startCode, tidyDevices, uncount, useCode, type MC,
} from "./member-store";
import {
  MemberRefused, MemberServiceOff, askForCall, classCalendar, memberCall, memberClass, memberClassmates, memberCourse, memberGraduates, memberHome, memberPhone, memberRoom, rateSession, savePhone,
  zoomTested,
} from "./member-data";
import { fromWcf, isMessageTime, readFromWcf } from "./member-from-wcf";
import { MAKEUP_WEEKS, emailMakeupLink, memberAttendance } from "./member-attendance";
import { SAMPLE_APPLICANT, programOnly } from "./member-me";
import { certificatePdf } from "./certificate-pdf";
import { givingFile, memberGiving, pdfYear } from "./giving";
import { SAMPLE_APPROVED, SAMPLE_GRADUATE, SAMPLE_NEW } from "./mock";
import { cleanAddress, memberCertificate, memberProgress, saveBinderAddress } from "./postclass";
import { MAX_MODULE, TrainingNo, cleanAnswers, cleanName, cleanVersion, memberModule, memberTraining, memberTrainingFile, signAck, submitQuiz } from "./training";
import { CheckNo, cleanLetters, isVersion, memberCheck, memberChecks, sendCheck, weekNumber } from "./knowledge";
import { breachProblem, hashPassword, localProblem, verifyPassword, wastePasswordCheck } from "./password";
import { PHOTO_CHANGE_LIMIT, PhotoRefused, photoField, savePhoto } from "./photo-data";
import { botCheck, type BotNo } from "./turnstile";
import { audit, now } from "./session";
import { isShared, notShared } from "./shared-account";
import { CALL_ABOUT, CALL_WHEN, NOTICE_VERSION, type Env, type MemberVars, type Rating } from "./types";
import { versionShown } from "../src/legal/version";
import { ASK_NOTE_MAX, ownPhone } from "../src/lib/call";
import { prose } from "../src/lib/donor-pages";
import { applyOpen } from "./application-data";
import { SAMPLE_BOARD } from "./board-meetings-sample";
import { boardAccountsOpen } from "./board-open";
import { tagOpen } from "./dog-tag-open";
import { bookingOpen } from "./booking-open";
import { fitnessOpen } from "./fitness-data";
import { foodOpen, labsOpen } from "./health-open";
import { workbookOpen } from "./workbook-data";
import { handlersMayLook } from "./dog-lessons";
import { shopOpen } from "./shop";
import { communityOpen } from "./forum-switch";

export const member = new Hono<{ Bindings: Env; Variables: MemberVars }>();

// ── gates ────────────────────────────────────────────────────────────────────

member.use("*", async (c, next) => {
  if (!c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  await next();
});

export const requireMember = createMiddleware<{ Bindings: Env; Variables: MemberVars }>(async (c, next) => {
  const m = await loadMember(c);
  if (typeof m === "string") {
    dropCookie(c, "member");
    return c.json({ error: m === "none" ? "unauthenticated" : m }, 401);
  }
  // A page someone else left open, after this member signed in on the same browser. Only that page is refused: this sign-in stays.
  const mark = c.req.header(PAGE_MARK);
  if (mark !== undefined && !sameHex(mark, await pageMark(c.env, m.memberId))) return c.json({ error: "someone_else" }, 401);
  // One account asking for far too much (flood.ts; sample data on your own computer is never counted, as there). After a very large day each request weighs more, so it slows and never stops.
  const heavy = m.today >= DAY_MAX && !isShared(c.env, m.contactId);
  if (!useMock(c.env, c.req.url) && !(await under(c.env.PERSON_LIMIT, `member ${m.memberId}`, heavy ? 100 : 1))) return wait(c, 60);
  c.executionCtx.waitUntil(countDay(c.env, m.countKey).catch(() => undefined));
  c.set("member", m);
  await next();
});

/** Data routes answer "my own record" and nothing else, so a request that asks for anything more is refused. */
export const noInput = createMiddleware(async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

// ── helpers ──────────────────────────────────────────────────────────────────

/** The caller's network. An IPv6 home has a whole /64 to itself, so only that part counts. */
export function network(c: MC): string {
  const ip = c.req.header("CF-Connecting-IP") ?? "local";
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const left = head.split(":").filter(Boolean), right = (tail ?? "").split(":").filter(Boolean);
  const all = ip.includes("::") ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}
/** One address as tried from one network. */
export const from = (c: MC, eMac: string) => `${eMac} ${network(c)}`;
/** Before sending an email that anyone who knows the address could ask for. */
export const mailWait = async (c: MC, eMac: string) =>
  (await slowDown(c.env, "mail", from(c, eMac), MAIL_LIMIT)) || (await slowDown(c.env, "mail-all", eMac, MAIL_ALL_LIMIT));
export const wait = (c: MC, seconds: number) => {
  c.header("Retry-After", String(seconds));
  return c.json({ error: "slow_down", seconds }, 429);
};
/** The bot check said no, or couldn't be asked. Either way nothing was looked up or sent. */
export const botNo = (c: MC, why: BotNo) => c.json({ error: why }, why === "bot_check" ? 400 : 503);
export const origin = (c: MC): string => (useMock(c.env, c.req.url) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN);
export const sixDigitCode = (x: unknown): string | null => {
  const s = typeof x === "string" ? x.replace(/[\s-]/g, "") : "";
  return /^\d{6}$/.test(s) ? s : null;
};
/** Emails go out after the answer, so the answer takes as long whether or not there is one to send. */
export const mailLater = (c: MC, kind: MailKind, to: string, code = "") =>
  c.executionCtx.waitUntil(sendMail(c.env, origin(c), kind, to, code, kind === "device" ? { device: labelOf(c) } : undefined));
export const log = (c: MC, action: string, contactId: string, outcome: "ok" | "denied" | "error", detail?: string) =>
  audit(c.env, { actorName: "Member", action, recordId: contactId, outcome, detail });

interface MemberRow { id: string; contact_id: string; pw_hash: string }
const memberBy = (env: Env, col: "id" | "email_mac", value: string) =>
  env.DB.prepare(`SELECT id, contact_id, pw_hash FROM members WHERE ${col} = ?`).bind(value).first<MemberRow>();

// ── sign-in ──────────────────────────────────────────────────────────────────

member.post("/signin", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const email = cleanEmail(b?.email), pw = b?.password;
  if (!email || typeof pw !== "string" || pw.length < 1 || pw.length > 600) return c.json({ error: "bad_signin" }, 400);

  const net = network(c), eMac = await emailMac(c.env, email);
  const who = await memberBy(c.env, "email_mac", eMac);
  const device = who ? await knownDevice(c, who.id) : null;
  const known = device !== null;
  // A known device has its own count, so a stranger guessing at this address can't slow its owner down.
  const [kind, key] = known ? ["password-known", eMac] : ["password", from(c, eMac)];
  const w = (await slowDown(c.env, "network", net, NETWORK_LIMIT)) || (await slowDown(c.env, kind, key, PASSWORD_LIMIT))
    || (known ? 0 : await slowDown(c.env, "password-all", eMac, PASSWORD_ALL_LIMIT));
  if (w) return wait(c, w);

  let right = false;
  if (who) right = await verifyPassword(memberKey(c.env), pw, who.pw_hash);
  else await wastePasswordCheck(memberKey(c.env), pw);
  if (!who || !right) {
    // After the answer, so a real address doesn't take longer than an unknown one.
    if (who) c.executionCtx.waitUntil(log(c, "member.signin", who.contact_id, "denied", "wrong password"));
    return c.json({ error: "bad_signin" }, 400);
  }
  await clearSlowDown(c.env, kind, key);
  await uncount(c.env, "network", net);
  // A right password isn't a guess at the address either. Left counted, a device that is never remembered (the shared
  // account, a library computer) was told to wait after its 100th sign-in, with no wrong password typed.
  if (!known) await uncount(c.env, "password-all", eMac);

  if (known) {
    await createMemberSession(c, who.id, device);
    await log(c, "member.signin", who.contact_id, "ok");
    return c.json({ next: "home" });
  }
  // The one made-up account people share: no code, and the browser isn't remembered.
  if (isShared(c.env, who.contact_id)) {
    await createMemberSession(c, who.id, null);
    await log(c, "member.signin", who.contact_id, "ok", "shared account");
    return c.json({ next: "home" });
  }
  // Its own count: only someone with the password gets here, so strangers can't use it up.
  const mw = await slowDown(c.env, "mail-signin", eMac, MAIL_LIMIT);
  if (mw) return wait(c, mw);
  mailLater(c, "device", email, await startCode(c, "device", who.id, email));
  return c.json({ next: "code" });
});

/** The emailed code for a new device. `shared` = a library or borrowed computer: don't remember it. */
member.post("/code", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const code = sixDigitCode(b?.code);
  if (!code) return c.json({ error: "bad_code" }, 400);
  const pending = await pendingCode(c);
  if (!pending || pending.purpose !== "device") return c.json({ error: "code_expired" }, 400);
  const w = await slowDown(c.env, "code", from(c, pending.email_mac), CODE_LIMIT);
  if (w) return wait(c, w);

  const row = await checkCode(c, "device", code);
  if (row === "gone") return c.json({ error: "code_expired" }, 400);
  if (row === "wrong") return c.json({ error: "bad_code" }, 400);
  const who = await memberBy(c.env, "id", row.member_id!);
  if (!who || !(await useCode(c, row))) return c.json({ error: "code_expired" }, 400);
  await clearSlowDown(c.env, "code", from(c, row.email_mac));
  await clearSlowDown(c.env, "mail-signin", row.email_mac);
  await createMemberSession(c, who.id, b?.shared !== true ? await rememberDevice(c, who.id) : null);
  await log(c, "member.signin", who.contact_id, "ok", b?.shared === true ? "new device, not remembered" : "new device");
  return c.json({ next: "home" });
});

/** Send the code again, to the same address, for the same browser. */
member.post("/code/resend", requireAppWrite, async (c) => {
  const p = await pendingCode(c);
  // Once the 15 minutes are over nothing is waiting in this browser, so there is no address to send to. That has its own
  // word: the page reads "code_expired" as "choose Send the code again", which is the button that asked.
  // Signing up sends its code again from its own page (signup.ts), with its own checks.
  if (!p || (p.purpose !== "device" && p.purpose !== "reset")) return c.json({ error: "signin_again" }, 400);
  const w = p.purpose === "device" ? await slowDown(c.env, "mail-signin", p.email_mac, MAIL_LIMIT) : await mailWait(c, p.email_mac);
  if (w) return wait(c, w);
  const email = await open(c.env.TOKEN_ENC_KEY, p.email_enc);
  const code = await startCode(c, p.purpose, p.member_id, email);
  if (p.member_id) mailLater(c, p.purpose, email, code);
  return c.json({ ok: true });
});

// ── password reset ───────────────────────────────────────────────────────────

/** Always the same answer. An address without an account gets no email. */
member.post("/reset", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const email = cleanEmail(b?.email);
  if (!email) return c.json({ error: "bad_email" }, 400);
  const eMac = await emailMac(c.env, email);
  const nw = await slowDown(c.env, "network", network(c), NETWORK_LIMIT);
  if (nw) return wait(c, nw);
  const bot = await botCheck(c, "reset", b?.botToken, origin(c));
  if (bot) return botNo(c, bot);
  const w = await mailWait(c, eMac);
  if (w) return wait(c, w);
  const who = await memberBy(c.env, "email_mac", eMac);
  const code = await startCode(c, "reset", who?.id ?? null, email);
  if (who) mailLater(c, "reset", email, code);
  return c.json({ ok: true });
});

member.post("/reset/finish", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const code = sixDigitCode(b?.code), pw = b?.password;
  if (!code) return c.json({ error: "bad_code" }, 400);
  if (typeof pw !== "string") return c.json({ error: "password_short" }, 400);
  const pending = await pendingCode(c);
  if (!pending || pending.purpose !== "reset") return c.json({ error: "code_expired" }, 400);
  const email = await open(c.env.TOKEN_ENC_KEY, pending.email_enc);
  const local = localProblem(pw, email);
  if (local) return c.json({ error: local }, 400);
  const w = await slowDown(c.env, "code", from(c, pending.email_mac), CODE_LIMIT);
  if (w) return wait(c, w);

  const row = await checkCode(c, "reset", code);
  if (row === "gone") return c.json({ error: "code_expired" }, 400);
  if (row === "wrong") return c.json({ error: "bad_code" }, 400);
  await clearSlowDown(c.env, "code", from(c, row.email_mac));
  const breach = await breachProblem(pw);
  if (breach) {
    await keepCode(c.env, row);
    return c.json({ error: breach }, 400);
  }
  const who = await memberBy(c.env, "id", row.member_id!);
  if (!who || !(await useCode(c, row))) return c.json({ error: "code_expired" }, 400);
  // A new password ends every session, forgets every device and removes every passkey: whoever knew the old one is out.
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE members SET pw_hash = ?, pw_changed_at = ? WHERE id = ?").bind(await hashPassword(memberKey(c.env), pw), now(), who.id),
    ...endEverywhere(c.env, who.id),
  ]);
  for (const k of ["password", "mail"]) await clearSlowDown(c.env, k, from(c, row.email_mac));
  for (const k of ["password-known", "password-all", "mail-all", "mail-signin"]) await clearSlowDown(c.env, k, row.email_mac);
  await createMemberSession(c, who.id, b?.shared !== true ? await rememberDevice(c, who.id) : null);
  await log(c, "member.reset", who.contact_id, "ok");
  mailLater(c, "changed", email);
  return c.json({ next: "home" });
});

// ── creating an account from an invitation ───────────────────────────────────

/**
 * The photo is part of the form (Seth, Dec 23 2026: no account without one). It goes on the Contact before the account
 * opens, so when Salesforce can't take it there is no account yet and the same code still works.
 */
member.post("/join", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const email = cleanEmail(b?.email), code = sixDigitCode(b?.code), pw = b?.password;
  if (!email) return c.json({ error: "bad_email" }, 400);
  if (!code) return c.json({ error: "bad_invite" }, 400);
  if (b?.accept !== true) return c.json({ error: "accept_required" }, 400);
  if (typeof pw !== "string") return c.json({ error: "password_short" }, 400);
  const local = localProblem(pw, email);
  if (local) return c.json({ error: local }, 400);

  const eMac = await emailMac(c.env, email), net = network(c);
  const nw = await slowDown(c.env, "network", net, NETWORK_LIMIT);
  if (nw) return wait(c, nw);
  const jpeg = photoField(b?.photo);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, 400);
  const bot = await botCheck(c, "join", b?.botToken, origin(c));
  if (bot) return botNo(c, bot);
  const w = await slowDown(c.env, "invite", from(c, eMac), CODE_LIMIT);
  if (w) return wait(c, w);
  // One answer whether the code is wrong, run out, or there was never an invitation.
  const inv = await checkInvite(c.env, email, code);
  if (!inv) return c.json({ error: "bad_invite" }, 400);
  await clearSlowDown(c.env, "invite", from(c, eMac));
  await uncount(c.env, "network", net);

  const breach = await breachProblem(pw);
  if (breach) {
    await keepInvite(c.env, inv.id);
    return c.json({ error: breach }, 400);
  }
  if (await alreadyJoined(c.env, inv.id)) return c.json({ error: "already_joined" }, 409);
  const hash = await hashPassword(memberKey(c.env), pw);
  const photoWait = await slowDown(c.env, "member-photo", inv.id, PHOTO_CHANGE_LIMIT);
  if (photoWait) {
    await keepInvite(c.env, inv.id);
    return wait(c, photoWait);
  }
  try {
    await savePhoto(c.env, inv.contactId, jpeg, useMock(c.env, c.req.url));
  } catch (e) {
    await keepInvite(c.env, inv.id);
    await log(c, "member.photo", inv.contactId, "error", "added");
    if (e instanceof PhotoRefused) return c.json({ error: e.code === "bad_file" || e.code === "too_big" ? e.code : "rejected" }, 400);
    console.error("member_join_photo_failed", e instanceof MemberServiceOff ? "not_connected" : troubleName(e));
    return c.json({ error: "photo_unsaved" }, 503);
  }
  await log(c, "member.photo", inv.contactId, "ok", "added");
  const id = await openAccount(c.env, inv.id, hash, versionShown(b?.notices));
  if (!id) return c.json({ error: "already_joined" }, 409);
  await clearSlowDown(c.env, "mail", from(c, eMac));
  // The code proved the address, so this browser counts as known unless it's a shared one.
  await createMemberSession(c, id, b?.shared !== true ? await rememberDevice(c, id) : null);
  await log(c, "member.join", inv.contactId, "ok");
  return c.json({ next: "home" });
});

/** Always the same answer. Only an address with a live invitation gets an email. */
member.post("/join/resend", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const email = cleanEmail(b?.email);
  if (!email) return c.json({ error: "bad_email" }, 400);
  const nw = await slowDown(c.env, "network", network(c), NETWORK_LIMIT);
  if (nw) return wait(c, nw);
  const bot = await botCheck(c, "join", b?.botToken, origin(c));
  if (bot) return botNo(c, bot);
  const w = await mailWait(c, await emailMac(c.env, email));
  if (w) return wait(c, w);
  const site = origin(c);
  c.executionCtx.waitUntil((async () => {
    const code = await renewInvite(c.env, email);
    if (code) await sendMail(c.env, site, "invite", email, code);
  })());
  return c.json({ ok: true });
});

// ── sample account (localhost with sample data only) ─────────────────────────

/** Signs in a made-up member so the pages can be looked at and checked for accessibility. */
const sampleSignIn = (id: string, contactId: string, email: string) => async (c: MC) => {
  if (!useMock(c.env, c.req.url)) return c.json({ error: "not_found" }, 404);
  const t = now();
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES (?, ?, ?, 'none', 0, ?, ?, ?)",
  ).bind(id, contactId, await emailMac(c.env, email), NOTICE_VERSION, t, t).run();
  await createMemberSession(c, id, null);
  return c.redirect("/member", 302);
};
member.get("/sample", sampleSignIn("sample", "003SAMPLE0000001", "sample.member@example.org"));
/** Someone waiting for a class, with a place held for them (class-dates.ts). */
member.get("/sample/waiting", sampleSignIn("sample-waiting", "003SAMPLE0000002", "sample.waiting@example.org"));
/** Someone new: an account, the intake still to do, no class yet. */
member.get("/sample/new", sampleSignIn("sample-new", SAMPLE_NEW, "sample.new@example.org"));
/** Someone whose service dog application is approved, with no dog yet. */
member.get("/sample/approved", sampleSignIn("sample-approved", SAMPLE_APPROVED, "sample.approved@example.org"));
/** Someone who has finished the course. */
member.get("/sample/graduate", sampleSignIn("sample-graduate", SAMPLE_GRADUATE, "sample.graduate@example.org"));
/** A volunteer or donor who isn't in a program (member-me.ts). */
member.get("/sample/supporter", sampleSignIn("sample-supporter", "003SAMPLE0000009", "sample.supporter@example.org"));
/** Someone in no program whom WCF asked to apply for a service dog: the application is in their menu and first on their Home. */
member.get("/sample/applicant", sampleSignIn("sample-applicant", SAMPLE_APPLICANT, "sample.applicant@example.org"));
/** Four people on a made-up board (board-meetings-sample.ts): three directors, and a trustee who doesn't vote. */
SAMPLE_BOARD.forEach((contactId, k) => member.get(`/sample/board/${k + 1}`, sampleSignIn(`sample-board-${k + 1}`, contactId, `sample.board.${k + 1}@example.org`)));

// ── signed in ────────────────────────────────────────────────────────────────

/**
 * How many quiet seconds this sign-in has left. The page counts down from this answer and offers "Stay signed in" until it
 * ends. The time a sign-in was last used is noted once a minute at most, so its 30 minutes can have begun up to a minute
 * before this call. Told the whole 30 minutes every time, the page went on offering "Stay signed in" for up to a minute
 * after the sign-in had ended, and pressing it signed the member out instead. Saying what is really left costs no write.
 */
const quietLeft = (seenAt: number): number => Math.max(1, MEMBER_IDLE_S - Math.max(0, now() - seenAt));

member.get("/session", requireMember, noInput, async (c) =>
  c.json({
    page: await pageMark(c.env, c.get("member").memberId),
    idleSeconds: quietLeft(c.get("member").seenAt), expiresAt: c.get("member").createdAt + MEMBER_ABSOLUTE_S, sampleData: useMock(c.env, c.req.url),
    noticesChanged: c.get("member").noticeVersion !== NOTICE_VERSION, notices: NOTICE_VERSION, applyOpen: applyOpen(c.env, c.req.url),
    communityOpen: communityOpen(c.env, c.req.url), fitnessOpen: fitnessOpen(c.env, c.req.url), labsOpen: labsOpen(c.env, c.req.url), foodOpen: foodOpen(c.env, c.req.url), workbookOpen: workbookOpen(c.env, c.req.url), dogLessonsOpen: handlersMayLook(c.env, c.req.url), shopOpen: shopOpen(c.env, c.req.url), tagOpen: tagOpen(c.env, c.req.url), boardOpen: boardAccountsOpen(c.env, c.req.url), bookingOpen: bookingOpen(c.env, c.req.url),
    sharedAccount: isShared(c.env, c.get("member").contactId),
  }));

/**
 * The terms or privacy notice changed since this member last accepted them, and they have now read the new ones. The page says
 * which version it asked about: when they changed again since then, nothing is recorded and the page asks again.
 */
member.post("/notices", requireMember, requireAppWrite, noInput, async (c) => {
  if ((await jsonObject(c))?.notices !== NOTICE_VERSION) return c.json({ error: "notices_changed" }, 409);
  await c.env.DB.prepare("UPDATE members SET notice_version = ? WHERE id = ?").bind(NOTICE_VERSION, c.get("member").memberId).run();
  await log(c, "member.notices", c.get("member").contactId, "ok", NOTICE_VERSION);
  return c.json({ ok: true });
});

/** One read from Salesforce for the signed-in member. A member can't fix a Salesforce permission, so every kind of trouble reads the same to them. */
async function read(c: MC, what: string, get: (contactId: string, mock: boolean) => Promise<unknown>) {
  try {
    return c.json(await get(c.get("member").contactId, useMock(c.env, c.req.url)));
  } catch (e) {
    return trouble(c, what, e);
  }
}
function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof MemberRefused) return c.json({ error: e.code }, 409);
  console.error(`member_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** A member's own writes: a few a day is plenty, and a stuck button can't flood staff. */
const WRITE_LIMIT = { free: 20, capS: 3600 };
const oneOf = <T extends string>(x: unknown, list: readonly T[]): T | null => (typeof x === "string" && (list as readonly string[]).includes(x) ? (x as T) : null);

member.get("/home", requireMember, noInput, (c) => read(c, "home", (id, mock) => memberHome(c.env, id, mock)));
/** Their own class: dates, meeting time, their Zoom link, their team, their check-ins. */
member.get("/class", requireMember, noInput, (c) => read(c, "class", (id, mock) => memberClass(c.env, id, mock)));
/** What opens tonight's class inside the app: their own Zoom registration, signed for that meeting. Off unless ZOOM_IN_APP is "1". */
member.get("/class-call", requireMember, noInput, programOnly, (c) => read(c, "class_call", (id, mock) => memberRoom(c.env, id, mock)));
/** Their own attendance: the sessions they were at, joined part of or missed, and where a make-up stands. Never anyone else's. */
member.get("/attendance", requireMember, noInput, (c) => read(c, "attendance", (id, mock) => memberAttendance(c.env, id, mock)));
/** What WCF wrote to them in the app. One way: they answer by email or by asking for a call. */
member.get("/from-wcf", requireMember, noInput, (c) => read(c, "from_wcf", (id, mock) => fromWcf(c.env, id, mock)));
/** They were shown everything up to this time. The shared test account leaves a message new for the next person to see. */
member.post("/from-wcf/read", requireMember, notShared, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c), to = b?.to;
  if (!b || Object.keys(b).length !== 1 || !isMessageTime(to)) return c.json({ error: "bad_request" }, 400);
  return read(c, "from_wcf_read", (id, mock) => readFromWcf(c.env, id, to, mock));
});
/** Each one is an email to the member with a copy to WCF, so asking over and over slows down soon. */
const LINK_LIMIT = { free: 2, capS: 6 * 3600 };
/** "Email me my link": their own open make-up, emailed again. The link itself never comes to the app. */
member.post("/makeup-link", requireMember, notShared, requireAppWrite, noInput, programOnly, async (c) => {
  const b = await jsonObject(c), week = b?.week;
  if (!b || Object.keys(b).length !== 1 || typeof week !== "number" || !Number.isInteger(week) || week < 1 || week > MAKEUP_WEEKS) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "makeup-link", m.memberId, LINK_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await emailMakeupLink(c.env, m.contactId, week, useMock(c.env, c.req.url));
    await log(c, "member.makeup-link", m.contactId, "ok", `week ${week}`);
    return c.json(r);
  } catch (e) {
    return trouble(c, "makeup_link", e);
  }
});
/** The rest of their own class, by first name and last initial. */
member.get("/classmates", requireMember, noInput, (c) => read(c, "classmates", (id, mock) => memberClassmates(c.env, id, mock)));
/** Everyone else who has finished, once they have. */
member.get("/graduates", requireMember, noInput, (c) => read(c, "graduates", (id, mock) => memberGraduates(c.env, id, mock)));
/** The seven weeks and the workbook. The same for everyone in a program. */
member.get("/course", requireMember, noInput, programOnly, (c) => read(c, "course", (_id, mock) => memberCourse(c.env, mock)));

/** Their remaining class dates as a calendar file. No program name, no topics, no Zoom link: it points back to My class. */
member.get("/class.ics", requireMember, noInput, async (c) => {
  try {
    const ics = await classCalendar(c.env, c.get("member").contactId, useMock(c.env, c.req.url), origin(c));
    if (!ics) return c.json({ error: "no_sessions" }, 404);
    return c.body(ics, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="wcf-class.ics"' });
  } catch (e) {
    return trouble(c, "calendar", e);
  }
});

/** "Ask WCF to call me": whether a request is waiting. */
member.get("/call", requireMember, noInput, programOnly, (c) => read(c, "call", (id, mock) => memberCall(c.env, id, mock)));

/**
 * Opens a call request for staff (My Work, "Asked for a call"): two fixed choices, a note if they want to say why, and a phone number to
 * add or use instead. Not crisis care: the page shows the crisis lines above the box, and again when the note has a watch phrase in it.
 * The log gets the step only, never the note, that a phrase was in it, or the number.
 */
member.post("/call", requireMember, notShared, requireAppWrite, noInput, programOnly, async (c) => {
  const b = await jsonObject(c);
  const about = oneOf(b?.about, CALL_ABOUT), when = oneOf(b?.when, CALL_WHEN);
  if (!b || !about || !when || Object.keys(b).some((k) => !["about", "when", "note", "phone"].includes(k))) return c.json({ error: "bad_request" }, 400);
  if (b.note !== undefined && (typeof b.note !== "string" || b.note.length > ASK_NOTE_MAX)) return c.json({ error: "bad_request" }, 400);
  const note = prose(b.note ?? ""), phone = b.phone === undefined ? null : phoneIn(b.phone);
  if (b.phone !== undefined && !phone) return c.json({ error: "own_phone" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await askForCall(c.env, m.contactId, { about, when, ...(note ? { note } : {}), ...(phone ? { phone } : {}) }, useMock(c.env, c.req.url));
    await log(c, "member.call", m.contactId, "ok", r.created ? "asked for a call" : "already waiting");
    if (phone) await log(c, "member.phone", m.contactId, "ok", "saved a phone number");
    return c.json(r);
  } catch (e) {
    return trouble(c, "call", e);
  }
});

const phoneIn = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 ? ownPhone(x) : null);
/** The member's own phone number, on their Contact: its last four digits, and a new one. Every account has it, in a program or not. */
member.get("/phone", requireMember, noInput, (c) => read(c, "phone", (id, mock) => memberPhone(c.env, id, mock)));
member.post("/phone", requireMember, notShared, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).length !== 1 || !("phone" in b)) return c.json({ error: "bad_request" }, 400);
  const phone = phoneIn(b.phone);
  if (!phone) return c.json({ error: "own_phone" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await savePhone(c.env, m.contactId, phone, useMock(c.env, c.req.url));
    await log(c, "member.phone", m.contactId, "ok", "saved a phone number");
    return c.json(r);
  } catch (e) {
    return trouble(c, "phone", e);
  }
});

/** One tap: how a session of their own class went, 1 Poor to 5 Excellent. Kept without their name (see raterKey). */
member.post("/rate", requireMember, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  const week = b?.week, rating = b?.rating;
  if (!b || Object.keys(b).length !== 2 || typeof week !== "number" || !Number.isInteger(week) || week < 1 || week > 7
    || !(rating === 1 || rating === 2 || rating === 3 || rating === 4 || rating === 5)) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await rateSession(c.env, m.contactId, week, rating as Rating, useMock(c.env, c.req.url));
    await log(c, "member.rate", m.contactId, "ok"); // never the rating itself
    return c.json(r);
  } catch (e) {
    return trouble(c, "rate", e);
  }
});

/**
 * "Test your Zoom": they joined Zoom's own test meeting and it worked. Stamped on their own class, so staff can see
 * before the first night who might need help. Nothing to send: the Contact is the session's, the day is today.
 */
member.post("/zoom-tested", requireMember, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).length !== 0) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await zoomTested(c.env, m.contactId, useMock(c.env, c.req.url));
    await log(c, "member.zoom-tested", m.contactId, "ok");
    return c.json(r);
  } catch (e) {
    return trouble(c, "zoom_tested", e);
  }
});

// ── after the course (postclass.ts) ──
/** Their certificate once WCF has issued it, and where their printed binder stands. */
member.get("/certificate", requireMember, noInput, (c) => read(c, "certificate", (id, mock) => memberCertificate(c.env, id, mock)));
/** Each later check-in against the start: the areas that improved, or a supportive line. Never a score or a decline. */
member.get("/progress", requireMember, noInput, (c) => read(c, "progress", (id, mock) => memberProgress(c.env, id, mock)));

/** The certificate itself, as a PDF built here from their own certificate details. */
member.get("/certificate.pdf", requireMember, noInput, async (c) => {
  try {
    const { certificate } = await memberCertificate(c.env, c.get("member").contactId, useMock(c.env, c.req.url));
    if (!certificate) return c.json({ error: "not_found" }, 404);
    return new Response(certificatePdf(certificate), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="WCF-Certificate-of-Recognition.pdf"' },
    });
  } catch (e) {
    return trouble(c, "certificate_pdf", e);
  }
});

// ── their own gifts (giving.ts) ──
/** What they have given WCF, year by year. Only what WCF is sure is a gift. */
member.get("/giving", requireMember, noInput, (c) => read(c, "giving", (id, mock) => memberGiving(c.env, id, mock)));
/** One year of it as a PDF for their taxes. The year is the only thing a request can say, never whose. */
member.get("/giving/:file", requireMember, noInput, async (c) => {
  const year = pdfYear(c.req.param("file"));
  if (!year) return c.json({ error: "bad_request" }, 400);
  try {
    return givingFile(await memberGiving(c.env, c.get("member").contactId, useMock(c.env, c.req.url)), year) ?? c.json({ error: "no_gifts" }, 404);
  } catch (e) {
    return trouble(c, "giving_pdf", e);
  }
});

/** Confirm or correct the mailing address for their binder. Only their own form fields; the Contact is the session's. */
member.post("/binder-address", requireMember, requireAppWrite, noInput, async (c) => {
  const a = cleanAddress(await jsonObject(c));
  if ("error" in a) return c.json({ error: a.error }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await saveBinderAddress(c.env, m.contactId, a.address, useMock(c.env, c.req.url));
    if (r === "no_binder") return c.json({ error: "no_binder" }, 409);
    await log(c, "member.binder-address", m.contactId, "ok"); // never the address itself
    return c.json(r);
  } catch (e) {
    await log(c, "member.binder-address", m.contactId, "error");
    return trouble(c, "binder_address", e);
  }
});

// ── handler training ─────────────────────────────────────────────────────────
// A module's number is the only thing a member names, never a record: whose training it is still comes
// from the session alone, and Salesforce decides whether that person may see the module at all.

const moduleNumber = (c: MC): number | null => {
  const s = c.req.param("n") ?? "";
  return /^\d{1,2}$/.test(s) && Number(s) <= MAX_MODULE ? Number(s) : null;
};
const QUIZ_BODY_LIMIT = 64_000;

/** A refusal Salesforce meant (wait before trying again, an answer missing) reaches the member as it is. Any other trouble reads the same. */
function trainingTrouble(c: MC, what: string, e: unknown) {
  if (e instanceof TrainingNo) return c.json({ error: e.code, ...e.extra }, e.status);
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** Every module and where they stand. Only someone matched with a dog has any. */
member.get("/training", requireMember, noInput, (c) => read(c, "training", (id, mock) => memberTraining(c.env, id, mock)));

/** One module: its files, the quiz without its answers, their own tries, and the right answers once they pass. */
member.get("/training/:n", requireMember, noInput, async (c) => {
  const n = moduleNumber(c);
  if (n === null) return c.json({ error: "not_found" }, 404);
  try {
    return c.json(await memberModule(c.env, c.get("member").contactId, n, useMock(c.env, c.req.url)));
  } catch (e) {
    return trainingTrouble(c, "module", e);
  }
});

/** One of an open module's files, by its place in the module's list. */
member.get("/training/:n/file/:f", requireMember, noInput, async (c) => {
  const n = moduleNumber(c), f = c.req.param("f");
  if (n === null || !/^\d$/.test(f)) return c.json({ error: "not_found" }, 404);
  try {
    return await memberTrainingFile(c.env, c.get("member").contactId, n, Number(f), useMock(c.env, c.req.url));
  } catch (e) {
    return trainingTrouble(c, "file", e);
  }
});

/** A finished quiz. Salesforce marks it and says whether it can be taken now at all. Scores never go in the activity log. */
member.post("/training/:n/quiz", requireMember, requireAppWrite, async (c) => {
  const n = moduleNumber(c);
  if (n === null) return c.json({ error: "not_found" }, 404);
  if (Number(c.req.header("Content-Length") ?? "0") > QUIZ_BODY_LIMIT) return c.json({ error: "too_long" }, 413);
  const answers = cleanAnswers((await jsonObject(c))?.answers);
  if (!answers) return c.json({ error: "bad_answer" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const t = await submitQuiz(c.env, m.contactId, n, answers, useMock(c.env, c.req.url));
    await log(c, "member.quiz", m.contactId, "ok", `module ${n}`);
    return c.json({ try: t });
  } catch (e) {
    await log(c, "member.quiz", m.contactId, e instanceof TrainingNo ? "denied" : "error", `module ${n}`);
    return trainingTrouble(c, "quiz", e);
  }
});

/** Sign a module's acknowledgment by typing their name, for the version they read. */
member.post("/training/:n/ack", requireMember, requireAppWrite, async (c) => {
  const n = moduleNumber(c);
  if (n === null) return c.json({ error: "not_found" }, 404);
  const b = await jsonObject(c);
  const name = cleanName(b?.name), version = cleanVersion(b?.version);
  if (!name) return c.json({ error: "bad_name" }, 400);
  if (!version) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await signAck(c.env, m.contactId, n, name, version, useMock(c.env, c.req.url));
    await log(c, "member.ack", m.contactId, "ok", `module ${n} version ${version}`);
    return c.json(r);
  } catch (e) {
    await log(c, "member.ack", m.contactId, e instanceof TrainingNo ? "denied" : "error", `module ${n}`);
    return trainingTrouble(c, "ack", e);
  }
});

// ── Resiliency weekly checks ─────────────────────────────────────────────────
// A week's number is the only thing a member names, never a record: whose checks they are still comes from the
// session alone, and Salesforce decides which class is theirs and whether the week is open.

const CHECK_BODY_LIMIT = 4_000;

/** A refusal Salesforce meant (not open yet, an answer missing) reaches the member as it is. Any other trouble reads the same. */
function checkTrouble(c: MC, what: string, e: unknown) {
  if (e instanceof CheckNo) return c.json({ error: e.code }, e.status);
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** Every week of their class and which are done. Seth, Dec 21 2026: required to finish the course. */
member.get("/checks", requireMember, noInput, (c) => read(c, "checks", (id, mock) => memberChecks(c.env, id, mock)));

/** One week: the questions while it is open (never the answers), and their latest try with every answer and why. */
member.get("/checks/:week", requireMember, noInput, async (c) => {
  const w = weekNumber(c.req.param("week"));
  if (w === null) return c.json({ error: "not_found" }, 404);
  try {
    return c.json(await memberCheck(c.env, c.get("member").contactId, w, useMock(c.env, c.req.url)));
  } catch (e) {
    return checkTrouble(c, "check", e);
  }
});

/** A finished check. Salesforce marks it; any score counts as done. Counts never go in the activity log. */
member.post("/checks/:week", requireMember, requireAppWrite, async (c) => {
  const w = weekNumber(c.req.param("week"));
  if (w === null) return c.json({ error: "not_found" }, 404);
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  // Read as text first, so a long body is refused whether or not it says how long it is.
  const text = await c.req.text();
  if (text.length > CHECK_BODY_LIMIT) return c.json({ error: "too_long" }, 413);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const sent = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const answers = cleanLetters(sent.answers);
  if (!answers) return c.json({ error: "bad_answer" }, 400);
  // Without the questions it answers (a page from before staff could change them), it can't be marked fairly: load it again.
  if (!isVersion(sent.version)) return c.json({ error: "changed" }, 409);
  const m = c.get("member");
  try {
    const r = await sendCheck(c.env, m.contactId, w, sent.version, answers, useMock(c.env, c.req.url));
    await log(c, "member.check", m.contactId, "ok", `week ${w}`);
    return c.json(r);
  } catch (e) {
    await log(c, "member.check", m.contactId, e instanceof CheckNo ? "denied" : "error", `week ${w}`);
    return checkTrouble(c, "check_send", e);
  }
});

member.post("/signout", requireAppWrite, async (c) => {
  const m = await loadMember(c);
  if (typeof m !== "string") {
    await endMemberSession(c.env, m.idHash);
    await log(c, "member.signout", m.contactId, "ok");
  }
  dropCookie(c, "member");
  return c.json({ ok: true });
});

/** A lost phone: sign out every browser, remove every passkey, and ask for a code everywhere next time. */
member.post("/signout-everywhere", requireMember, notShared, requireAppWrite, async (c) => {
  const m = c.get("member");
  await c.env.DB.batch(endEverywhere(c.env, m.memberId));
  await log(c, "member.signout", m.contactId, "ok", "everywhere");
  dropCookie(c, "member");
  await tidyDevices(c);
  return c.json({ ok: true });
});
