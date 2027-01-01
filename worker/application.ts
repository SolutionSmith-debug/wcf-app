// /api/member/application/*: a signed-in member's own service dog application.
//
// The rules of member.ts hold here too: the Contact comes only from the session, and nothing in a
// request can name a person, a record or a file. Answers are checked again here before they are sent,
// and Salesforce gets the answers it stored earlier, not ones sent along with "submit".

import { Hono } from "hono";
import { FILE_TYPES, MAX_FILE, cleanAnswers, easternToday, fileSlots, fileType, finalAnswers, problemWith, problems, questionsNamed, shows, type Answers, type FormDef, type Problem } from "../src/lib/form";
import { Refused, applyOpen, newestIn, payingNow, readWindow, salesforceApplications, type Applications, type AppState, type Signed } from "./application-data";
import { getState, setState } from "./app-state";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { deliver } from "./mail";
import { MemberServiceOff, serviceReady } from "./member-data";
import { log, noInput, origin, requireMember, wait } from "./member";
import { slowDown, type MC } from "./member-store";
import { mockApplications, mockPayments } from "./mock-application";
import { audit } from "./session";
import { StripeError, isCheckoutId, stripe, stripeReady, type Payments } from "./stripe";
import type { Env, MemberVars } from "./types";

export const application = new Hono<{ Bindings: Env; Variables: MemberVars }>();

application.use("*", requireMember, noInput, async (c, next) => {
  if (!applyOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

// ── helpers ──────────────────────────────────────────────────────────────────

const mine = (c: MC): Applications => {
  const contactId = c.get("member").contactId;
  return useMock(c.env, c.req.url) ? mockApplications(contactId) : salesforceApplications(c.env, contactId);
};
const payments = (c: MC): Payments | null => (useMock(c.env, c.req.url) ? mockPayments(origin(c)) : stripeReady(c.env) ? stripe(c.env) : null);

/** Generous for a person filling in a long form, and a brake on a script. */
const LIMITS = { save: { free: 1500, capS: 60 }, file: { free: 120, capS: 900 }, submit: { free: 40, capS: 900 }, waiver: { free: 20, capS: 900 } };
const tooMany = (c: MC, kind: keyof typeof LIMITS) => slowDown(c.env, `app-${kind}`, c.get("member").memberId, LIMITS[kind]);

/** The window a button was pressed in. */
const windowOf = async (c: MC) => {
  const b = await jsonObject(c);
  return readWindow(b?.tab, b?.seen);
};

/** What the page gets. No Salesforce or Stripe ids. */
const view = (form: FormDef, s: AppState) => ({
  status: s.status, savedOn: s.savedOn, rev: s.rev, sentOn: s.sentOn, again: s.again, answers: s.status === "draft" ? cleanAnswers(form, s.answers) : {},
  files: s.status === "draft" ? s.files.filter((f) => fileSlots(form).some((q) => q.key === f.slot)) : [],
});

function trouble(c: MC, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: e.message }, 409);
  if (e instanceof StripeError) {
    console.error("stripe_failed", e.message);
    return c.json({ error: "pay_unavailable" }, 502);
  }
  console.error("member_application_failed", sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}
/** Runs a route's work and turns any trouble into a plain answer. */
const doing = (work: (c: MC, apps: Applications) => Promise<Response>) => async (c: MC) => {
  try {
    return await work(c, mine(c));
  } catch (e) {
    return trouble(c, e);
  }
};

// ── reading and saving ───────────────────────────────────────────────────────

application.get("/", doing(async (c, apps) => {
  const [form, s] = await Promise.all([apps.form(), apps.state()]);
  return c.json({ form, me: s.me, canPay: payments(c) !== null, ...view(form, s) });
}));

application.use("*", requireAppWrite);

application.post("/save", doing(async (c, apps) => {
  const w = await tooMany(c, "save");
  if (w) return wait(c, w);
  const b = await jsonObject(c);
  if (!b || typeof b.answers !== "object" || b.answers === null || Array.isArray(b.answers)) return c.json({ error: "bad_request" }, 400);
  const s = await apps.save(cleanAnswers(await apps.form(), b.answers), readWindow(b.tab, b.seen));
  return c.json({ savedOn: s.savedOn, rev: s.rev });
}));

application.post("/file/:slot", doing(async (c, apps) => {
  const w = await tooMany(c, "file");
  if (w) return wait(c, w);
  const form = await apps.form();
  const q = fileSlots(form).find((x) => x.key === c.req.param("slot"));
  if (!q) return c.json({ error: "not_found" }, 404);
  const size = Number(c.req.header("Content-Length") ?? NaN);
  if (!(size > 0)) return c.json({ error: "bad_request" }, 400);
  if (size > MAX_FILE) return c.json({ error: "file_too_big" }, 413);
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data.byteLength > MAX_FILE) return c.json({ error: "file_too_big" }, 413);
  const type = fileType(data);
  if (!type || !FILE_TYPES[q.accept ?? "any"].includes(type)) return c.json({ error: "file_type" }, 400);
  return c.json(view(form, await apps.addFile(q.key, type, data, readWindow(c.req.header("X-WCF-Window"), c.req.header("X-WCF-Seen")))));
}));

application.post("/file/:slot/remove", doing(async (c, apps) => {
  const form = await apps.form();
  const q = fileSlots(form).find((x) => x.key === c.req.param("slot"));
  if (!q) return c.json({ error: "not_found" }, 404);
  return c.json(view(form, await apps.removeFile(q.key, await windowOf(c))));
}));

/** The member's own choice to start over, from a button on the page. */
application.post("/discard", doing(async (c, apps) => {
  const s = await apps.discard(await windowOf(c));
  await log(c, "member.application", c.get("member").contactId, "ok", "draft deleted by the member");
  return c.json(view(await apps.form(), s));
}));

application.post("/waiver", doing(async (c, apps) => {
  const w = await tooMany(c, "waiver");
  if (w) return wait(c, w);
  const code = (await jsonObject(c))?.code;
  if (typeof code !== "string" || !code.trim() || code.length > 32) return c.json({ error: "bad_request" }, 400);
  return c.json({ waiver: await apps.waiver(code.trim()) });
}));

// ── sending ──────────────────────────────────────────────────────────────────

const backTo = (c: MC, how: "back" | "stopped") => `${origin(c)}/member/apply?pay=${how}`;

/** listed = it names no question, so there is nothing they can put right themselves, and it is on staff's list instead. */
interface No { error: "cant_save"; problems: Problem[]; listed?: true }
/** Salesforce wouldn't take it: say which questions it is about, if it said. Nothing has been paid here, so what went wrong only staff can see goes on their list. */
const saying = async <T,>(form: FormDef, answers: Answers, apps: Applications, work: Promise<T>): Promise<T | No> => {
  try {
    return await work;
  } catch (e) {
    if (!(e instanceof Refused) || e.message !== "cant_save") throw e;
    const named = questionsNamed(form, answers, e.questions, "WCF's records couldn't take this answer.");
    if (named.length) return { error: "cant_save", problems: named };
    console.error("application_not_sent");
    const listed = await apps.refused(e.why).then(() => true, (x: unknown) => { console.error("application_not_listed", x instanceof Error ? x.message : ""); return false; });
    return { error: "cant_save", problems: [], ...(listed ? { listed } : {}) };
  }
};
const isNo = (x: unknown): x is No => typeof x === "object" && x !== null && "error" in x;

/**
 * The saved application is complete: with a waiver code it goes in now, otherwise the fee is paid first. Before the card page it is saved
 * once as a trial and taken back (Seth, Dec 28 2026), so whatever would stop it shows before any money moves.
 */
application.post("/submit", doing(async (c, apps) => {
  const w = await tooMany(c, "submit");
  if (w) return wait(c, w);
  const contactId = c.get("member").contactId;
  const from = await windowOf(c);
  const [form, s] = await Promise.all([apps.form(), apps.state()]);
  if (s.status === "submitted") return c.json(view(form, s));
  if (s.status === "paying") return c.json({ error: "paying" }, 409);
  // What goes in is the saved copy. An older window shows something else, so it can't sign for it.
  if (!newestIn(from, s.rev)) return c.json({ error: "changed" }, 409);

  const kept = cleanAnswers(form, s.answers), files = new Set(s.files.map((f) => f.slot));
  const left = problems(form, kept, files, easternToday());
  if (left.length || !s.draftId) return c.json({ error: "incomplete", problems: left }, 400);
  const answers = finalAnswers(form, kept);
  const signed: Signed = {
    answers, ip: c.req.header("CF-Connecting-IP") ?? "", rev: s.rev,
    files: fileSlots(form).filter((q) => files.has(q.key) && shows(form, q, kept)).map((q) => q.key),
  };

  if (answers.waiverCode) {
    const done = await saying(form, kept, apps, apps.submitFree(signed));
    if (isNo(done)) {
      await log(c, "member.application", contactId, "error", "sent with a fee code, but it would not save");
      return c.json(done, 409);
    }
    await log(c, "member.application", contactId, "ok", "sent, fee waived");
    return c.json(view(form, done));
  }
  const pay = payments(c);
  if (!pay) return c.json({ error: "pay_off" }, 503);
  const no = await saying(form, kept, apps, apps.trial(signed));
  if (isNo(no)) {
    await log(c, "member.application", contactId, "error", "would not save, so no card page was opened");
    return c.json(no, 409);
  }
  const cover = answers.coverFee === true;
  const lines = [{ name: form.fee.name, cents: form.fee.cents }, ...(cover ? [{ name: form.fee.coverName, cents: form.fee.coverCents }] : [])];
  // The same draft, saved at the same moment and at the same price, gets the same card page however often the button is pressed.
  const checkout = await pay.create({ lines, reference: s.draftId, backUrl: backTo(c, "back"), stopUrl: backTo(c, "stopped"), onceKey: `wcf-app-${s.draftId}-${s.savedOn}-${lines.reduce((n, l) => n + l.cents, 0)}` });
  if (checkout.status !== "open" || !checkout.url) throw new StripeError("no card page");
  await apps.pay(signed, checkout.id);
  await log(c, "member.application", contactId, "ok", "card page opened");
  return c.json({ status: "paying", url: checkout.url });
}));

/** Where the payment stands. "stuck" = paid, and the application hasn't saved yet; listed = it is on staff's list. */
interface Settled { state: AppState; pay: "sent" | "open" | "closed" | "stuck"; url: string | null; listed?: boolean; cents?: number }

/** Ask Stripe what became of the card page. Paid: the application goes in. Closed unpaid: it is a draft again. */
async function settle(env: Env, apps: Applications, pay: Payments, contactId: string): Promise<Settled> {
  const s = await apps.state();
  if (s.status !== "paying") return { state: s, pay: s.status === "submitted" ? "sent" : "closed", url: null };
  if (!isCheckoutId(s.paymentRef)) throw new StripeError("no card page on the draft");
  const k = await pay.get(s.paymentRef);
  if (k.status === "expired") return { state: await apps.unpay(k.id), pay: "closed", url: null };
  if (!k.paid) return { state: s, pay: "open", url: k.url, cents: k.cents };

  const note = (outcome: "ok" | "error", detail: string) => audit(env, { actorName: "Member", action: "member.application", recordId: contactId, outcome, detail });
  const sent = async (state: AppState): Promise<Settled> => {
    await note("ok", "sent, fee paid");
    return { state, pay: "sent", url: null };
  };
  // From here on the money has moved, so whatever goes wrong the person is told so, and staff are too.
  let why: string | null = null, matches = true;
  try {
    // The amount is the one on the card page this app made for this draft: what they were shown and paid is what is recorded, also when
    // the fee has changed since (Seth, Dec 28 2026). The new fee is for the next card page.
    matches = k.cents > 0 && k.usd && k.live === pay.live && k.reference === s.draftId;
    // The payer's address comes from the card page, not the form: one Salesforce wouldn't take is left off, never in the way.
    const email = k.email && !problemWith({ type: "email", key: "payer", label: "" }, k.email, easternToday()) ? k.email : null;
    if (matches) return await sent(await apps.submitPaid({ ref: k.id, cents: k.cents, charge: k.charge, email }));
    why = "The payment doesn't match the application";
  } catch (e) {
    console.error("paid_application_not_saved", e instanceof Refused ? e.message : sfAnswer(e).error);
    if (e instanceof Refused) why = e.why;
  }
  let state: AppState;
  try {
    state = await apps.stuck(k.id, why);
  } catch (e) {
    console.error("paid_application_not_listed", e instanceof Error ? e.message : "");
    return { state: s, pay: "stuck", url: null, listed: false };   // the timer tries both again
  }
  if (state.status === "submitted") return sent(state);   // it had gone in: only the answer was lost
  if (!s.stuckSince) await note("error", matches ? "fee paid, but the application did not save" : "payment does not match the application");
  return { state, pay: "stuck", url: null, listed: state.stuckSince !== null };
}
const settled = (form: FormDef, r: Settled) => ({ ...view(form, r.state), pay: r.pay, url: r.url, ...(r.pay === "stuck" ? { listed: r.listed === true } : {}), ...(r.pay === "open" && r.cents && r.cents > 0 ? { cents: r.cents } : {}) });

/** Back from the card page, or back another day while the card page is still open. */
application.post("/finish", doing(async (c, apps) => {
  const w = await tooMany(c, "submit");
  if (w) return wait(c, w);
  const pay = payments(c);
  if (!pay) return c.json({ error: "pay_off" }, 503);
  const r = await settle(c.env, apps, pay, c.get("member").contactId);
  return c.json(settled(await apps.form(), r));
}));

/** "I need to change something first": close the card page, then open the draft again. If it was paid after all, the application goes in. */
application.post("/unlock", doing(async (c, apps) => {
  const w = await tooMany(c, "submit");
  if (w) return wait(c, w);
  const pay = payments(c);
  if (!pay) return c.json({ error: "pay_off" }, 503);
  const s = await apps.state();
  if (s.status === "paying" && isCheckoutId(s.paymentRef)) await pay.expire(s.paymentRef);
  const r = await settle(c.env, apps, pay, c.get("member").contactId);
  return c.json(settled(await apps.form(), r));
}));

application.all("*", (c) => c.json({ error: "not_found" }, 404));

/** Every 10 minutes: someone paid and closed the browser before coming back. Their application still goes in. */
export async function settlePayments(env: Env): Promise<void> {
  if (env.MEMBER_APPLY !== "1" || !serviceReady(env) || !stripeReady(env)) return;
  const look = async () => {
    try {
      return await payingNow(env);
    } catch (e) {
      console.error("payments_list_failed", e instanceof Error ? e.message : "");
      return { waiting: [], stuck: [], refused: [] };
    }
  };
  let { waiting, stuck, refused } = await look();
  let again = stuck.length > 0;
  for (const { contactId } of waiting) {
    try {
      const r = await settle(env, salesforceApplications(env, contactId), stripe(env), contactId);
      if (r.pay === "stuck") again = true;
    } catch (e) {
      console.error("payment_settle_failed", e instanceof Error ? e.message : "");
    }
  }
  if (again) ({ stuck, refused } = await look());   // what this round put right is off it now
  await tellStaff(env, stuck, PAID);
  await tellStaff(env, refused, REFUSED);
}

/** Stuck this long, and tried again since: time to tell someone. With the timer that is well inside the hour. */
const TELL_AFTER_MS = 9 * 60_000;
/** What staff hear of. `told` remembers the newest one they were told about. */
interface Trouble { told: string; kind: string; subject: (n: number) => string; lead: (n: number) => string; after: string[]; log: (n: number) => string }
const WHO = "Who it is, and what Salesforce refused, is under Everything waiting.";
const PAID: Trouble = {
  told: "paid_app_stuck_told", kind: "paid-application",
  subject: (n) => (n === 1 ? "a paid application hasn't saved" : `${n} paid applications haven't saved`),
  lead: (n) => `${n === 1 ? "Someone paid the service dog application fee and their application" : `${n} people paid the service dog application fee and their applications`} couldn't be saved. The app tries again every 10 minutes.`,
  after: ["The payment went through, and nothing they typed is lost. They were told not to pay again.", WHO], log: (n) => `told staff about ${n} paid and not saved`,
};
const REFUSED: Trouble = {
  told: "app_refused_told", kind: "refused-application",
  subject: (n) => (n === 1 ? "a service dog application couldn't be sent" : `${n} service dog applications couldn't be sent`),
  lead: (n) => `${n === 1 ? "Someone finished their service dog application and pressed Send, but WCF's records wouldn't take it." : `${n} people finished their service dog applications and pressed Send, but WCF's records wouldn't take them.`}`,
  after: ["No fee was taken, and nothing they typed is lost. They were told it hasn't been sent, and that they can try again later.", WHO], log: (n) => `told staff about ${n} that couldn't be sent`,
};
/** One email for each application that won't save. How many and where to look: never who, never what they answered. */
async function tellStaff(env: Env, stuck: string[], t: Trouble): Promise<void> {
  const told = Date.parse((await getState(env, t.told))?.value ?? "") || 0;
  const fresh = stuck.map((t) => Date.parse(t)).filter((t) => t > told && t <= Date.now() - TELL_AFTER_MS);
  const to = (env.STAFF_ALERT_TO ?? "").trim().toLowerCase();
  if (!fresh.length || !to) return;
  const mailed = await deliver(env, t.kind, to, {
    subject: `WCF app: ${t.subject(stuck.length)}`, from: "admin", lead: t.lead(stuck.length),
    ...(env.APP_ORIGIN ? { button: { text: "Open Everything waiting", url: `${env.APP_ORIGIN}/work` } } : {}), after: t.after,
  });
  if (mailed !== "failed") await setState(env, t.told, new Date(Math.max(...fresh)).toISOString());
  await audit(env, { actorName: "Payments", action: "member.application", outcome: mailed === "failed" ? "error" : "ok", detail: `${t.log(stuck.length)} (email ${mailed})` });
}
