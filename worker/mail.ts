// Account emails. Neutral on purpose: an email or its preview never names a program, so it can't
// tell someone looking at the phone that the person is in one.
//
// Emails carry a 6-digit code to type, never a one-time link: some mail filters open links first.
// Real sending goes through Google as WCF's info address (google-mail.ts), or Cloudflare's email binding where Google's keys
// aren't set. MAIL_MODE=send reaches the addresses on MAIL_ALLOW; MAIL_MODE=admin reaches WCF's admin mailbox and nobody else.
// Everything else goes to the encrypted outbox that Salesforce admins can read in Systems & Governance.

import type { SenderKey } from "../src/lib/mail-setup";
import { open, seal } from "./crypto";
import { GoogleMailError, adminBox, googleMail, mailState, sendByGoogle, senderAddress } from "./google-mail";
import { now } from "./session";
import type { Env, OutboxMail } from "./types";

export type MailKind = "invite" | "signup" | "exists" | "device" | "reset" | "changed" | "passkey" | "reminder" | "news" | "message";

/** A new-device code's one fact: the rough name of the device asking ("Chrome on Windows"), so someone who isn't asking can tell. */
export interface DeviceFacts { device: string }
/** A reminder email's one fact: the day something is due, and whether that day has passed. Never what it is. */
export interface ReminderFacts { dueOn: string; past: boolean }

const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export const OUTBOX_S = 24 * 3600;

/** button: one page to open. Only for something that signs nobody in (a volunteer's hours link). */
interface Copy { subject: string; hello?: string; lead: string; steps?: string[]; code?: string; button?: { text: string; url: string }; after: string[] }

function copy(kind: MailKind, origin: string, code: string, given?: ReminderFacts | DeviceFacts): Copy {
  const facts = given && "dueOn" in given ? given : undefined, device = given && "device" in given ? given.device : null;
  // Where the code goes: a fake page asks for it too, and the real one is easiest to check against the email.
  const only = `Type it only at ${new URL(origin).host}, on the page where you asked for it. Any other page asking for it is fake.`;
  const ignore = "If you weren't expecting this, you can ignore it. WCF will never ask you to tell anyone this code.";
  switch (kind) {
    case "invite":
      return {
        subject: "You have something waiting from WCF",
        lead: "Create your WCF account to continue. It takes about two minutes.",
        steps: [`Go to ${origin}/join`, "Enter this email address and the code below", "Choose a password and add a photo of yourself"],
        code,
        after: [`Type the code only at ${new URL(origin).host}. Any other page asking for it is fake.`, "The code works for 7 days. If it runs out, use \"Send the code again\" on that page.", ignore],
      };
    case "signup":
      return {
        subject: "Your WCF account code",
        lead: "Type this code to finish creating your WCF account.",
        code,
        after: [only, "The code works for 15 minutes.", ignore],
      };
    case "exists":
      return {
        subject: "You have something waiting from WCF",
        lead: "You already have a WCF account with this email address.",
        steps: [`Go to ${origin}/member/signin`, "Sign in with this email address and your password", "If you don't remember the password, choose \"Forgot your password?\""],
        after: ["If you weren't expecting this, you can ignore it."],
      };
    case "device":
      return {
        subject: "Your WCF sign-in code",
        lead: device ? `Type this code to finish signing in on a new device: ${device}.` : "Type this code to finish signing in on a new device.",
        code,
        after: [only, "The code works for 15 minutes.", `If ${device ? "that isn't your device, or " : ""}you aren't signing in right now, don't type the code anywhere: someone may know your password. Change it at ${origin}/member/reset. WCF will never ask you to tell anyone this code.`],
      };
    case "reset":
      return {
        subject: "Your WCF password code",
        lead: "Type this code to choose a new password.",
        code,
        after: [only, "The code works for 15 minutes.", ignore],
      };
    case "changed":
      return {
        subject: "Your WCF password was changed",
        lead: "The password for your WCF account was just changed. Every other device was signed out, and any passkeys were removed.",
        after: [`If this wasn't you, choose a new password at ${origin}/member/reset and email info@warriorschoice.org.`],
      };
    case "passkey":
      return {
        subject: "A passkey was added to your WCF account",
        lead: "A passkey was just added to your WCF account. The device it's on can now sign in with a face, fingerprint or PIN instead of the password.",
        after: [
          "If this was you, there's nothing to do.",
          `If this wasn't you, choose a new password at ${origin}/member/reset. That removes every passkey and signs out every device. Then email info@warriorschoice.org.`,
        ],
      };
    case "reminder": {
      // Says only that something is due and when: not the dog, the record or a program.
      const day = facts ? longDate(facts.dueOn) : "soon";
      return {
        subject: "You have a reminder from WCF",
        lead: facts?.past ? `Something in your WCF account was due on ${day}.` : `Something in your WCF account is due on ${day}.`,
        steps: [`Go to ${origin}/member/signin`, "Sign in with this email address and your password", "Open My steps to see what it is"],
        after: ["If you've already taken care of it, you can ignore this email.", "Questions? Email info@warriorschoice.org."],
      };
    }
    case "news":
      // Someone answered or wrote to them (worker/forum-news.ts). Never says which, or who.
      return {
        subject: "Something new is in your WCF account",
        lead: "Something new has come in to your WCF account since your last visit.",
        steps: [`Go to ${origin}/member/signin`, "Sign in with this email address and your password", "Open My steps to see what it is"],
        after: ["We won't send another of these until you've been back.", "Don't want them? Sign in, open Community, and switch them off there."],
      };
    case "message":
      // Staff wrote to them in the app (worker/reach.ts). Never what it says, what it's about, or who wrote it.
      return {
        subject: "You have a message from WCF",
        lead: "WCF sent you a message. You can read it in your WCF account.",
        steps: [`Go to ${origin}/member/signin`, "Sign in with this email address and your password", "Open \"Messages from WCF\" on your first page"],
        after: ["Questions? Email info@warriorschoice.org."],
      };
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function render(kind: MailKind, origin: string, code = "", facts?: ReminderFacts | DeviceFacts): { subject: string; text: string; html: string } {
  return layout(copy(kind, origin, code, facts));
}

function layout(m: Copy): { subject: string; text: string; html: string } {
  const text = [
    m.hello ?? "Hello,", m.lead, ...(m.steps ? [m.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")] : []),
    ...(m.code ? [`Your code: ${m.code}`] : []), ...(m.button ? [`${m.button.text}: ${m.button.url}`] : []), ...m.after, "Warriors Choice Foundation",
  ].join("\n\n");
  const p = (s: string) => `<p style="margin:0 0 16px;font-size:17px;line-height:1.5">${esc(s).replace(/\n/g, "<br>")}</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.subject)}</title></head>
<body style="margin:0;background:#FFFFFF;color:#0D0D0D;font-family:'Proxima Nova',Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td align="left">
<p style="margin:0 0 10px;font-size:20px;font-weight:bold">Warriors Choice Foundation</p>
<div style="height:5px;width:72px;background:#DB0000;margin:0 0 22px;font-size:0;line-height:0">&nbsp;</div>
${p(m.hello ?? "Hello,")}${p(m.lead)}
${m.steps ? `<ol style="margin:0 0 16px;padding-left:24px;font-size:17px;line-height:1.6">${m.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
${m.code ? `<p style="margin:0 0 16px;font-size:15px">Your code</p><p style="margin:0 0 20px;font-size:36px;font-weight:bold;letter-spacing:6px">${m.code}</p>` : ""}
${m.button ? `<p style="margin:0 0 20px"><a href="${esc(m.button.url)}" style="display:inline-block;background:#DB0000;color:#FFFFFF;font-size:17px;font-weight:bold;text-decoration:none;padding:13px 22px;border-radius:4px">${esc(m.button.text)}</a></p>` : ""}
${m.after.map(p).join("")}
</td></tr></table></td></tr></table></body></html>`;
  return { subject: m.subject, text, html };
}

function mayReceive(env: Env, to: string): boolean {
  if (env.MAIL_MODE === "admin") return to !== "" && to === adminBox(env);
  if (env.MAIL_MODE !== "send") return false;
  const list = (env.MAIL_ALLOW ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes("*") || list.includes(to);
}

/** Addresses never reach the logs. */
export async function sendMail(env: Env, origin: string, kind: MailKind, to: string, code = "", facts?: ReminderFacts | DeviceFacts, from: SenderKey = "info"): Promise<"sent" | "outbox" | "failed"> {
  return send(env, kind, to, render(kind, origin, code, facts), from).catch(notSure);
}

/** from: whose address it goes out from (src/lib/mail-setup.ts). Left out = WCF's info address. */
interface Note { subject: string; hello?: string; lead: string; button?: { text: string; url: string }; after: string[]; from?: SenderKey; replyTo?: string }

/** Any other note, such as one to WCF staff: a subject, a first line, a button if there is a page to open, and the lines after it, in the same plain layout. */
export async function deliver(env: Env, kind: string, to: string, m: Note): Promise<"sent" | "outbox" | "failed"> {
  return deliverOnce(env, kind, to, m).catch(notSure);
}
/** The same, but throws MailUnsure when the email may have gone: for whoever must never send it twice. */
export async function deliverOnce(env: Env, kind: string, to: string, m: Note): Promise<"sent" | "outbox" | "failed"> {
  return send(env, kind, to, layout({ subject: m.subject, hello: m.hello, lead: m.lead, button: m.button, after: m.after }), m.from ?? "info", m.replyTo);
}
/** The mail service never said whether it took the email. */
export class MailUnsure extends Error {}
function notSure(e: unknown): "failed" {
  if (e instanceof MailUnsure) return "failed";
  throw e;
}

/** Waits before asking again when the mail service says too many are going out at once. That refusal is certain, so asking again can't send twice. */
const BUSY_WAITS_MS = [400, 900, 1800, 3000];

async function send(env: Env, kind: string, to: string, m: { subject: string; text: string; html: string }, sender: SenderKey, replyTo?: string): Promise<"sent" | "outbox" | "failed"> {
  // Google's keys are in but nobody has connected it yet: held like everything else, not lost.
  const google = googleMail(env), ready = google ? (await mailState(env)) !== "ready" : Boolean(env.EMAIL && env.MAIL_FROM);
  if (mayReceive(env, to) && ready) {
    for (let tries = 0; ; tries++) {
      try {
        if (google) await sendByGoogle(env, { from: senderAddress(env, sender), to, subject: m.subject, text: m.text, html: m.html });
        else await env.EMAIL!.send({ from: { email: env.MAIL_FROM!, name: "Warriors Choice Foundation" }, to, subject: m.subject, text: m.text, html: m.html, ...(replyTo ? { replyTo } : {}) });
        return "sent";
      } catch (e) {
        const code = (e as { code?: string }).code ?? "unknown";
        if ((code === "E_RATE_LIMIT_EXCEEDED" || code === "busy") && tries < BUSY_WAITS_MS.length) {
          // Spread out, so everyone who was refused together doesn't come back together.
          await new Promise((r) => setTimeout(r, BUSY_WAITS_MS[tries] * (0.5 + Math.random())));
          continue;
        }
        console.error("mail_failed", kind, code, e instanceof GoogleMailError ? e.message : "");
        if (code === "unsure") throw new MailUnsure();
        return "failed";
      }
    }
  }
  const sealed = await seal(env.TOKEN_ENC_KEY, JSON.stringify({ to, subject: m.subject, text: m.text }));
  await env.DB.prepare("INSERT INTO outbox (at, kind, mail_enc) VALUES (?, ?, ?)").bind(now(), kind, sealed).run();
  return "outbox";
}

/** The latest held emails, newest first. The caller has already checked for a Salesforce admin. */
export async function readOutbox(env: Env): Promise<OutboxMail[]> {
  const rows = await env.DB.prepare("SELECT id, at, mail_enc FROM outbox WHERE at > ? ORDER BY id DESC LIMIT 20").bind(now() - OUTBOX_S)
    .all<{ id: number; at: number; mail_enc: string }>();
  const out: OutboxMail[] = [];
  for (const r of rows.results) {
    try {
      const m = JSON.parse(await open(env.TOKEN_ENC_KEY, r.mail_enc)) as { to: string; subject: string; text: string };
      out.push({ id: r.id, at: new Date(r.at * 1000).toISOString(), to: m.to, subject: m.subject, text: m.text });
    } catch {
      /* written under an older key */
    }
  }
  return out;
}
