// Account emails. Neutral on purpose: an email or its preview never names a program, so it can't
// tell someone looking at the phone that the person is in one.
//
// Emails carry a 6-digit code to type, never a one-time link: some mail filters open links first.
//
// One look for every email (Seth, Dec 29 2026: "branded emails with branded buttons"): layout() below. The header and the buttons are pictures,
// because Gmail's dark mode repaints colors and WCF's red has to stay #DB0000: never put red in an email's own styles. They come from the app's
// own address and say nothing about who opened them. A button opens one of the app's own pages and signs nobody in (one goes to a volunteer's
// hours link). An email whose code belongs to the page they asked from has no main button: it would open a second page the code doesn't work on.
// Real sending goes through Google as WCF's info address (google-mail.ts), or Cloudflare's email binding where Google's keys
// aren't set. MAIL_MODE=send reaches the addresses on MAIL_ALLOW; MAIL_MODE=admin reaches WCF's admin mailbox and nobody else.
// Everything else goes to the encrypted outbox that Salesforce admins can read in Systems & Governance.

import { REAL_WCF } from "../src/lib/real-wcf";
import type { SenderKey } from "../src/lib/mail-setup";
import { open, seal } from "./crypto";
import BUTTONS from "./email-buttons.json";
import { GoogleMailError, adminBox, googleMail, mailState, sendByGoogle, senderAddress } from "./google-mail";
import { now } from "./session";
import type { Env, OutboxMail } from "./types";

export type MailKind = "invite" | "board" | "waiting" | "interest" | "held" | "intake" | "signup" | "exists" | "device" | "reset" | "changed" | "passkey" | "reminder" | "news" | "message";

/** A new-device code's one fact: the rough name of the device asking ("Chrome on Windows"), so someone who isn't asking can tell. */
export interface DeviceFacts { device: string }
/** A reminder email's one fact: the day something is due, and whether that day has passed. Never what it is. */
export interface ReminderFacts { dueOn: string; past: boolean }
/** What participants report so far, as the public results page has it: whole percents for a group, or null when it is too small to show. */
export interface ProgramFacts { followUps: number | null; asOf: string | null; improved: { ptsd: number | null; regulation: number | null; wellbeing: number | null } }
/** The daily reminder's one fact: the page that stops it (worker/invite-reminders.ts). */
export interface StopFacts { stop: string }
/** An invitation to WCF's board: who it is for, and the title WCF gives them. */
export interface BoardFacts { person: string; title: string; /** "Chair" or "Secretary": they run the meetings there too. */ runs: string | null }
type Facts = ReminderFacts | DeviceFacts | ProgramFacts | StopFacts | BoardFacts;

const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export const OUTBOX_S = 24 * 3600;

/** The words of every button there is a picture of. A new one: scripts/build-email-pictures.mjs. */
export type ButtonText = keyof typeof BUTTONS;
export interface MailButton { text: ButtonText; url: string }

/**
 * title: the heading; left out = the subject. button: one page to open; under: the small line below it. about: the few words on what the app is.
 * code: the code, and beside it where to type it. last: a page only some people need, as a quiet button after everything else.
 * crisis: the emergency box, for an email that brings someone to WCF for the first time. program: what the program is and what participants report.
 */
interface Copy { subject: string; title?: string; hello?: string; lead: string; steps?: string[]; code?: string; only?: string; button?: MailButton; under?: string; crisis?: boolean; program?: ProgramFacts; about?: string; after: string[]; last?: MailButton }

/**
 * Who to call in an emergency (Seth, Dec 31 2026: the invitations "will contain the emergency wording directing them to the applicable numbers if they
 * are in immediate crisis"). It never says WCF is watching or will answer. A word in [ ] is what someone presses to call or text.
 */
const CRISIS = { title: "In crisis right now?", words: "[Call 988](tel:988) and press 1, or [text 838255](sms:838255), for the Veterans Crisis Line, day or night. If anyone is in immediate danger, [call 911](tel:911)." };
const PRESS = /\[([^\]]+)\]\(([a-z]+:\d+)\)/g;
/** The same words as plain text. */
export const CRISIS_TEXT = `${CRISIS.title} ${CRISIS.words.replace(PRESS, "$1")}`;

/**
 * The reply to the Resiliency interest form alone (Seth, Dec 19 2026: every one carries a short program summary, the improvement numbers and the results
 * page). They have just asked about the program by name, so this one email may name it, but never in its subject or the line a phone shows first.
 */
const PROGRAM = {
  title: "About the Resiliency Program",
  words: "The WCF Resiliency Program is seven weekly live sessions on Zoom: education and peer support for combat veterans and first responders. Participants answer the same short questionnaires at the start and again as they go, so we can see what changes.",
  rows: [["ptsd", "improved on PTSD symptoms"], ["regulation", "improved on managing strong emotions"], ["wellbeing", "improved on overall well-being"]] as const,
  button: { text: "See the program results" as const, url: "https://warriorschoice.org/resiliency-program-results/" },
};
const programRows = (f: ProgramFacts): { pct: number; label: string }[] => PROGRAM.rows.flatMap(([k, label]) => { const pct = f.improved[k]; return pct === null ? [] : [{ pct, label }]; });
const programSays = (f: ProgramFacts): string => {
  const some = [f.followUps === null ? "" : `${f.followUps} with a follow-up`, f.asOf ? `as of ${f.asOf}` : ""].filter(Boolean).join(", ");
  return `What participants report so far${some && ` (${some})`}:`;
};

/** What the app is, for someone who has never seen it. True for everyone with an account, and it names no program. */
const ABOUT = "It's your own place with Warriors Choice Foundation. See what's next for you, read messages from WCF, and find events and ways to help. It opens in the web browser on your phone, tablet or computer, and it's free.";

/** The button to the sign-in page, with what to look at before typing a password there. */
export const signInButton = (origin: string): { button: MailButton; under: string } => ({
  button: { text: "Sign in to WCF", url: `${origin}/member/signin` }, under: `Before you type your password, check that the page is at ${new URL(origin).host}.`,
});

function copy(kind: MailKind, origin: string, code: string, given?: Facts): Copy {
  const facts = given && "dueOn" in given ? given : undefined, device = given && "device" in given ? given.device : null;
  // Where the code goes: a fake page asks for it too, and the real one is easiest to check against the email.
  const host = new URL(origin).host;
  const only = `Type it only at ${host}, on the page where you asked for it. Any other page asking for it is fake.`;
  const ignore = "If you weren't expecting this, you can ignore it. WCF will never ask you to tell anyone this code.";
  const signIn = signInButton(origin);
  const newPassword = { text: "Choose a new password" as const, url: `${origin}/member/reset` };
  const create = {
    steps: ["Open the page to create your account", "Enter this email address and your code", "Choose a password and add a photo of yourself"],
    code,
    only: `Type the code only at ${host}. Any other page asking for it is fake.`,
    button: { text: "Create your account" as const, url: `${origin}/join` },
    under: `You can also type the address yourself: ${host}/join`,
    crisis: true,
  };
  switch (kind) {
    case "invite":
      return {
        subject: "Set up your Warriors Choice Foundation account",
        title: "Create your WCF account",
        // For someone new and for someone WCF has known for years (Seth, Dec 31 2026: "invite all Warrior's Choice participants").
        lead: "Warriors Choice Foundation has a new app, and your account is ready to set up. It takes about two minutes.",
        ...create,
        about: ABOUT,
        after: ["The code works for 7 days. If it runs out, use \"Send the code again\" on that page.", ignore],
      };
    case "board": {
      // To someone on WCF's board, in their own name (Seth, Dec 31 2026: "We should make each of the board members' accounts personalized.").
      const to = given && "person" in given ? given : { person: "", title: "", runs: null };
      return {
        subject: "Your Warriors Choice Foundation board account",
        title: "Your board account is ready",
        hello: to.person ? `Hello ${to.person},` : undefined,
        lead: `Warriors Choice Foundation has a new app, and its board now has its own pages there. Yours are set up for you${to.title ? ` as ${to.title}` : ""}. Creating your account takes about two minutes.`,
        ...create,
        steps: [...create.steps, "Open Board in the menu"],
        about: `On your Board pages you can see the next meeting and join it on Zoom, read the agenda and the items to review, vote when a vote is open, read the minutes, and write to the rest of the board. My record there keeps your own votes, meetings and tasks together.${to.runs ? ` As ${to.runs}, you can also plan and run the board's meetings.` : ""} It opens in the web browser on your phone, tablet or computer.`,
        after: ["The code works for 7 days. If it runs out, use \"Send the code again\" on that page.", "Questions? Email info@warriorschoice.org.", ignore],
      };
    }
    case "interest":
      // The reply to the website's interest form (worker/interest.ts): the invitation, in place of the emailed questionnaire (Seth, Dec 31 2026).
      return {
        subject: "Your next step with Warriors Choice Foundation",
        title: "We're glad you reached out",
        lead: "Thank you for getting in touch with Warriors Choice Foundation. Taking this first step matters. Your next step is to create your WCF account and answer a short set of questions in it. It takes about 15 minutes, and it helps us see how best to support you.",
        ...create,
        steps: [...create.steps, "Answer the questions waiting for you under To do"],
        program: given && "improved" in given ? given : { followUps: null, asOf: null, improved: { ptsd: null, regulation: null, wellbeing: null } },
        after: ["Someone from our team will also reach out to you to talk about the program and answer any questions you have.",
          "The code works for 7 days. If it runs out, use \"Send the code again\" on that page.", ignore],
      };
    case "held":
      // They sent the interest form, and staff have to check whose record it is before an invitation goes out.
      return {
        subject: "We got your form",
        title: "Thank you for reaching out",
        lead: "Thank you for getting in touch with Warriors Choice Foundation. We got your form. Someone at WCF checks your details first, and then gets in touch about your next step. You don't need to do anything right now.",
        crisis: true,
        after: ["Questions? Email info@warriorschoice.org.", "If you weren't expecting this, you can ignore it."],
      };
    case "intake":
      // An account, but the first questions aren't answered yet (worker/intake-reminders.ts).
      return {
        subject: "Your next step is waiting in your WCF account",
        lead: "A short set of questions is waiting for you in your WCF account. It takes about 15 minutes, and your answers help us see how best to support you.",
        steps: ["Sign in with this email address and your password", "Open the questions under To do on your first page"],
        ...signIn,
        crisis: true,
        after: ["If you've already answered them, you can ignore this email.", "Questions? Email info@warriorschoice.org."],
      };
    case "waiting":
      // Once a day to someone invited who has no account yet (Seth, Dec 31 2026: "reminder emails that go out once a day ... until they make the account").
      return {
        subject: "Reminder: set up your Warriors Choice Foundation account",
        title: "Your WCF account is waiting for you",
        lead: "You haven't set up your account in the Warriors Choice Foundation app yet. It takes about two minutes.",
        ...create,
        after: [
          "The code works for 7 days. If it runs out, use \"Send the code again\" on that page.", ignore,
          "We send this once a day until your account is set up. If you'd rather not get it, you can stop these reminders. Your invitation stays open.",
        ],
        last: given && "stop" in given ? { text: "Stop these reminders", url: given.stop } : undefined,
      };
    case "signup":
      return {
        subject: "Your WCF account code",
        lead: "Type this code to finish creating your WCF account.",
        code,
        only,
        after: ["The code works for 15 minutes.", ignore],
      };
    case "exists":
      return {
        subject: "You have something waiting from WCF",
        title: "You already have an account",
        lead: "You already have a WCF account with this email address. Sign in with it and your password. If you don't remember the password, choose \"Forgot your password?\" on that page.",
        ...signIn,
        after: ["If you weren't expecting this, you can ignore it."],
      };
    case "device":
      return {
        subject: "Your WCF sign-in code",
        lead: device ? `Type this code to finish signing in on a new device: ${device}.` : "Type this code to finish signing in on a new device.",
        code,
        only,
        after: ["The code works for 15 minutes.", `If ${device ? "that isn't your device, or " : ""}you aren't signing in right now, don't type the code anywhere: someone may know your password. Choose a new password instead. WCF will never ask you to tell anyone this code.`],
        last: newPassword,
      };
    case "reset":
      return {
        subject: "Your WCF password code",
        lead: "Type this code to choose a new password.",
        code,
        only,
        after: ["The code works for 15 minutes.", ignore],
      };
    case "changed":
      return {
        subject: "Your WCF password was changed",
        lead: "The password for your WCF account was just changed. Every other device was signed out, and any passkeys were removed.",
        after: ["If this was you, there's nothing to do.", "If this wasn't you, choose a new password now, then email info@warriorschoice.org."],
        last: newPassword,
      };
    case "passkey":
      return {
        subject: "A passkey was added to your WCF account",
        lead: "A passkey was just added to your WCF account. The device it's on can now sign in with a face, fingerprint or PIN instead of the password.",
        after: [
          "If this was you, there's nothing to do.",
          "If this wasn't you, choose a new password now. That removes every passkey and signs out every device. Then email info@warriorschoice.org.",
        ],
        last: newPassword,
      };
    case "reminder": {
      // Says only that something is due and when: not the dog, the record or a program.
      const day = facts ? longDate(facts.dueOn) : "soon";
      return {
        subject: "You have a reminder from WCF",
        lead: facts?.past ? `Something in your WCF account was due on ${day}.` : `Something in your WCF account is due on ${day}.`,
        steps: ["Sign in with this email address and your password", "Open My steps to see what it is"],
        ...signIn,
        after: ["If you've already taken care of it, you can ignore this email.", "Questions? Email info@warriorschoice.org."],
      };
    }
    case "news":
      // Someone answered or wrote to them (worker/forum-news.ts). Never says which, or who.
      return {
        subject: "Something new is in your WCF account",
        lead: "Something new has come in to your WCF account since your last visit.",
        steps: ["Sign in with this email address and your password", "Open My steps to see what it is"],
        ...signIn,
        after: ["We won't send another of these until you've been back.", "Don't want them? Sign in, open Community, and switch them off there."],
      };
    case "message":
      // Staff wrote to them in the app (worker/reach.ts). Never what it says, what it's about, or who wrote it.
      return {
        subject: "You have a message from WCF",
        lead: "WCF sent you a message. You can read it in your WCF account.",
        steps: ["Sign in with this email address and your password", "Open \"Messages from WCF\" on your first page"],
        ...signIn,
        after: ["Questions? Email info@warriorschoice.org."],
      };
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function render(kind: MailKind, origin: string, code = "", facts?: Facts): { subject: string; text: string; html: string } {
  return layout(copy(kind, origin, code, facts), origin);
}

/** Where the emails' pictures are (scripts/build-email-pictures.mjs). A new design is a new folder: mail services keep the old ones, and so do sent emails. */
export const PICTURES = "/email/1";

/** Apple's and some other mail apps ask for these when the phone is in dark mode. Gmail makes its own. Neither one touches a picture. */
const STYLE = `:root{color-scheme:light dark;supported-color-schemes:light dark}a{color:inherit}
@media (max-width:480px){.in{padding:24px 20px 28px!important}}
@media (prefers-color-scheme:dark){.page{background:#0D0D0D!important}.card{background:#1C1C1C!important;border-color:#3A3A3A!important}.ink{color:#FFFFFF!important}.soft{color:#C9C9C9!important}.box{background:#2A2A2A!important;border-color:#4A4A4A!important}}`;
const FONT = "font-family:'Proxima Nova',Helvetica,Arial,sans-serif";

function layout(m: Copy, origin: string): { subject: string; text: string; html: string } {
  const title = m.title ?? m.subject.replace(/^WCF app: ./, (x) => x.slice(-1).toUpperCase()), real = `${origin}${REAL_WCF.href}`, hello = m.hello ?? "Hello,";
  const link = (b: MailButton) => `${b.text}: ${b.url}`;
  const text = [
    hello, m.lead, ...(m.steps ? [m.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")] : []),
    ...(m.code ? [`Your code: ${m.code}`] : []), ...(m.only ? [m.only] : []), ...(m.button ? [link(m.button)] : []), ...(m.under ? [m.under] : []),
    ...(m.crisis ? [CRISIS_TEXT] : []),
    ...(m.program ? [`${PROGRAM.title}: ${PROGRAM.words}`, ...(programRows(m.program).length ? [[programSays(m.program), ...programRows(m.program).map((r) => `${r.pct}% ${r.label}`)].join("\n")] : []), link(PROGRAM.button)] : []),
    ...(m.about ? [`About the WCF app: ${m.about}`] : []), ...m.after, ...(m.last ? [link(m.last)] : []), "Warriors Choice Foundation", `${REAL_WCF.label} ${real}`,
  ].join("\n\n");

  // The app's address never breaks across two lines: people are asked to compare it.
  const host = origin && new URL(origin).host;
  const words = (s: string) => { const w = esc(s).replace(/\n/g, "<br>"); return host ? w.replaceAll(host, `<span style="white-space:nowrap">${host}</span>`) : w; };
  const p = (s: string) => `<p class="ink" style="margin:0 0 16px;font-size:17px;line-height:1.5;color:#0D0D0D">${words(s)}</p>`;
  const small = (s: string) => `<p class="soft" style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#4A4A4A">${words(s)}</p>`;
  // With pictures switched off, a button shows its words, bold and underlined, and still works.
  const button = (b: MailButton) => `<p class="ink" style="margin:8px 0 14px;color:#0D0D0D"><a class="ink" href="${esc(b.url)}" style="display:inline-block;color:#0D0D0D;font-size:18px;font-weight:bold;line-height:1.4;text-decoration:underline"><img src="${origin}${PICTURES}/${BUTTONS[b.text].file}.png" width="${BUTTONS[b.text].w}" alt="${esc(b.text)}" style="display:block;width:${BUTTONS[b.text].w}px;max-width:100%;height:auto;border:0"></a></p>`;
  const box = (inside: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td class="box ink" style="padding:16px 18px;background:#F4F4F4;border:1px solid #D0D0D0;color:#0D0D0D">${inside}</td></tr></table>`;
  const program = (f: ProgramFacts) => {
    const rows = programRows(f), line = (s: string, more = "") => `<p style="margin:0 0 10px;font-size:16px;line-height:1.5${more}">${esc(s)}</p>`;
    return `<p style="margin:0 0 6px;font-size:17px;font-weight:bold">${esc(PROGRAM.title)}</p>${line(PROGRAM.words)}${rows.length ? `${line(programSays(f), ";font-weight:bold")}<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 10px">${rows.map((r) =>
      `<tr><td class="ink" style="padding:3px 12px 3px 0;font-size:22px;font-weight:bold;white-space:nowrap;color:#0D0D0D">${r.pct}%</td><td class="ink" style="padding:3px 0;font-size:16px;line-height:1.5;color:#0D0D0D">${esc(r.label)}</td></tr>`).join("")}</table>` : ""}${button(PROGRAM.button)}`;
  };
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(m.subject)}</title><style>${STYLE}</style></head>
<body class="page" style="margin:0;padding:0;background:#EDEDED;${FONT}">
<div style="display:none;max-height:0;overflow:hidden">${esc(m.lead.replace(/\s+/g, " ").slice(0, 140))}${"&#8199;&#847; ".repeat(60)}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#EDEDED"><tr><td align="center" style="padding:20px 10px;${FONT}">
<table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid #D0D0D0">
<tr><td class="ink" align="center" style="padding:0;color:#0D0D0D;font-size:20px;font-weight:bold"><img src="${origin}${PICTURES}/header.png" width="600" alt="Warriors Choice Foundation" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td class="in" align="left" style="padding:32px 36px;${FONT}">
<h1 class="ink" style="margin:0 0 18px;font-size:25px;line-height:1.25;font-weight:bold;color:#0D0D0D">${esc(title)}</h1>
${p(hello)}${p(m.lead)}
${m.steps ? `<ol class="ink" style="margin:0 0 18px;padding-left:26px;font-size:17px;line-height:1.6;color:#0D0D0D">${m.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
${m.code ? box(`<p style="margin:0 0 4px;font-size:15px">Your code</p><p style="margin:0;font-size:36px;line-height:1.2;font-weight:bold;letter-spacing:6px">${m.code}</p>${m.only ? `<p style="margin:8px 0 0;font-size:15px;line-height:1.5">${words(m.only)}</p>` : ""}`) : ""}
${m.button ? button(m.button) : ""}${m.under ? small(m.under) : ""}
${m.crisis ? box(`<p style="margin:0 0 6px;font-size:17px;font-weight:bold">${esc(CRISIS.title)}</p><p style="margin:0;font-size:17px;line-height:1.5">${esc(CRISIS.words).replace(PRESS, '<a class="ink" href="$2" style="color:#0D0D0D;font-weight:bold;text-decoration:underline">$1</a>')}</p>`) : ""}
${m.program ? box(program(m.program)) : ""}
${m.about ? box(`<p style="margin:0 0 6px;font-size:17px;font-weight:bold">About the WCF app</p><p style="margin:0;font-size:16px;line-height:1.5">${esc(m.about)}</p>`) : ""}
${m.after.map(p).join("")}${m.last ? button(m.last) : ""}
</td></tr>
<tr><td class="in" align="left" style="padding:18px 36px 24px;border-top:1px solid #D0D0D0;${FONT}">
<p class="soft" style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#4A4A4A">Warriors Choice Foundation</p>
<p class="soft" style="margin:0;font-size:14px;line-height:1.5;color:#4A4A4A"><a class="soft" href="${esc(real)}" style="display:inline-block;padding:6px 12px;border:1px solid #767676;color:#4A4A4A;font-weight:bold;text-decoration:none">${esc(REAL_WCF.label)}</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: m.subject, text, html };
}

function mayReceive(env: Env, to: string): boolean {
  if (env.MAIL_MODE === "admin") return to !== "" && to === adminBox(env);
  if (env.MAIL_MODE !== "send") return false;
  const list = (env.MAIL_ALLOW ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes("*") || list.includes(to);
}

/**
 * Would an email to this address really go out? Several people are invited at once only where it would: someone whose email is held here has
 * been "invited" for everyone looking, and never hears from WCF.
 */
export async function canReach(env: Env, to: string): Promise<boolean> {
  return mayReceive(env, to) && (googleMail(env) ? (await mailState(env)) !== "ready" : Boolean(env.EMAIL && env.MAIL_FROM));
}

/** Addresses never reach the logs. */
export async function sendMail(env: Env, origin: string, kind: MailKind, to: string, code = "", facts?: Facts, from: SenderKey = "info"): Promise<"sent" | "outbox" | "failed"> {
  return mailOnce(env, origin, kind, to, code, facts, from).catch(notSure);
}
/** The same, but throws MailUnsure when the email may have gone: its code has to keep working then. */
export const mailOnce = (env: Env, origin: string, kind: MailKind, to: string, code = "", facts?: Facts, from: SenderKey = "info"): Promise<"sent" | "outbox" | "failed"> =>
  send(env, kind, to, render(kind, origin, code, facts), from);

/** from: whose address it goes out from (src/lib/mail-setup.ts). Left out = WCF's info address. */
export interface Note { subject: string; hello?: string; lead: string; button?: MailButton; under?: string; after: string[]; from?: SenderKey; replyTo?: string }

/** Any other note, such as one to WCF staff: a subject, a first line, a button if there is a page to open, and the lines after it, in the same layout. */
export async function deliver(env: Env, kind: string, to: string, m: Note): Promise<"sent" | "outbox" | "failed"> {
  return deliverOnce(env, kind, to, m).catch(notSure);
}
/** The same, but throws MailUnsure when the email may have gone: for whoever must never send it twice. */
export async function deliverOnce(env: Env, kind: string, to: string, m: Note): Promise<"sent" | "outbox" | "failed"> {
  return send(env, kind, to, layout({ subject: m.subject, hello: m.hello, lead: m.lead, button: m.button, under: m.under, after: m.after }, env.APP_ORIGIN || (m.button ? new URL(m.button.url).origin : "")), m.from ?? "info", m.replyTo);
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
  if (await canReach(env, to)) {
    const google = googleMail(env);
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
