// /api/member/application/*: a signed-in member's own service dog application.
//
// The rules of member.ts hold here too: the Contact comes only from the session, and nothing in a
// request can name a person, a record or a file. Answers are checked again here before they are sent,
// and Salesforce gets the answers it stored earlier, not ones sent along with "submit".

import { Hono } from "hono";
import { FILE_TYPES, MAX_FILE, cleanAnswers, easternToday, fileSlots, fileType, finalAnswers, problems, shows, type FormDef } from "../src/lib/form";
import { Refused, applyOpen, payingNow, salesforceApplications, type Applications, type AppState, type Signed } from "./application-data";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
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

/** What the page gets. No Salesforce or Stripe ids. */
const view = (form: FormDef, s: AppState) => ({
  status: s.status, savedOn: s.savedOn, sentOn: s.sentOn, answers: s.status === "draft" ? cleanAnswers(form, s.answers) : {},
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
  const s = await apps.save(cleanAnswers(await apps.form(), b.answers));
  return c.json({ savedOn: s.savedOn });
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
  return c.json(view(form, await apps.addFile(q.key, type, data)));
}));

application.post("/file/:slot/remove", doing(async (c, apps) => {
  const form = await apps.form();
  const q = fileSlots(form).find((x) => x.key === c.req.param("slot"));
  if (!q) return c.json({ error: "not_found" }, 404);
  return c.json(view(form, await apps.removeFile(q.key)));
}));

/** The member's own choice to start over, from a button on the page. */
application.post("/discard", doing(async (c, apps) => {
  const s = await apps.discard();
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

/** The saved application is complete: with a waiver code it goes in now, otherwise the fee is paid first. */
application.post("/submit", doing(async (c, apps) => {
  const w = await tooMany(c, "submit");
  if (w) return wait(c, w);
  const contactId = c.get("member").contactId;
  const [form, s] = await Promise.all([apps.form(), apps.state()]);
  if (s.status === "submitted") return c.json(view(form, s));
  if (s.status === "paying") return c.json({ error: "paying" }, 409);

  const kept = cleanAnswers(form, s.answers), files = new Set(s.files.map((f) => f.slot));
  const left = problems(form, kept, files, easternToday());
  if (left.length || !s.draftId) return c.json({ error: "incomplete", problems: left }, 400);
  const answers = finalAnswers(form, kept);
  const signed: Signed = {
    answers, ip: c.req.header("CF-Connecting-IP") ?? "",
    files: fileSlots(form).filter((q) => files.has(q.key) && shows(form, q, kept)).map((q) => q.key),
  };

  if (answers.waiverCode) {
    const done = await apps.submitFree(signed);
    await log(c, "member.application", contactId, "ok", "sent, fee waived");
    return c.json(view(form, done));
  }
  const pay = payments(c);
  if (!pay) return c.json({ error: "pay_off" }, 503);
  const cover = answers.coverFee === true;
  const lines = [{ name: form.fee.name, cents: form.fee.cents }, ...(cover ? [{ name: form.fee.coverName, cents: form.fee.coverCents }] : [])];
  // The same draft, saved at the same moment, gets the same card page however often the button is pressed.
  const checkout = await pay.create({ lines, reference: s.draftId, backUrl: backTo(c, "back"), stopUrl: backTo(c, "stopped"), onceKey: `wcf-app-${s.draftId}-${s.savedOn}-${cover ? 1 : 0}` });
  if (checkout.status !== "open" || !checkout.url) throw new StripeError("no card page");
  await apps.pay(signed, checkout.id);
  await log(c, "member.application", contactId, "ok", "card page opened");
  return c.json({ status: "paying", url: checkout.url });
}));

/** Ask Stripe what became of the card page. Paid: the application goes in. Closed unpaid: it is a draft again. */
async function settle(env: Env, apps: Applications, pay: Payments, contactId: string): Promise<{ state: AppState; pay: "sent" | "open" | "closed"; url: string | null }> {
  const s = await apps.state();
  if (s.status !== "paying") return { state: s, pay: s.status === "submitted" ? "sent" : "closed", url: null };
  if (!isCheckoutId(s.paymentRef)) throw new StripeError("no card page on the draft");
  const k = await pay.get(s.paymentRef);
  if (k.status === "expired") return { state: await apps.unpay(k.id), pay: "closed", url: null };
  if (!k.paid) return { state: s, pay: "open", url: k.url };

  const { cents, coverCents } = (await apps.form()).fee;
  const cover = (s.answers as { coverFee?: unknown } | null)?.coverFee === true;
  if (k.cents !== cents + (cover ? coverCents : 0) || !k.usd || k.live !== pay.live || k.reference !== s.draftId) {
    console.error("payment_does_not_match_draft");
    await audit(env, { actorName: "Member", action: "member.application", recordId: contactId, outcome: "error", detail: "payment does not match the application" });
    throw new StripeError("payment does not match");
  }
  const done = await apps.submitPaid({ ref: k.id, cents: k.cents, charge: k.charge, email: k.email });
  await audit(env, { actorName: "Member", action: "member.application", recordId: contactId, outcome: "ok", detail: "sent, fee paid" });
  return { state: done, pay: "sent", url: null };
}

/** Back from the card page, or back another day while the card page is still open. */
application.post("/finish", doing(async (c, apps) => {
  const w = await tooMany(c, "submit");
  if (w) return wait(c, w);
  const pay = payments(c);
  if (!pay) return c.json({ error: "pay_off" }, 503);
  const r = await settle(c.env, apps, pay, c.get("member").contactId);
  return c.json({ ...view(await apps.form(), r.state), pay: r.pay, url: r.url });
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
  return c.json({ ...view(await apps.form(), r.state), pay: r.pay, url: r.url });
}));

application.all("*", (c) => c.json({ error: "not_found" }, 404));

/** Every 10 minutes: someone paid and closed the browser before coming back. Their application still goes in. */
export async function settlePayments(env: Env): Promise<void> {
  if (env.MEMBER_APPLY !== "1" || !serviceReady(env) || !stripeReady(env)) return;
  let waiting: Awaited<ReturnType<typeof payingNow>> = [];
  try {
    waiting = await payingNow(env);
  } catch (e) {
    console.error("payments_list_failed", e instanceof Error ? e.message : "");
  }
  for (const { contactId } of waiting) {
    try {
      await settle(env, salesforceApplications(env, contactId), stripe(env), contactId);
    } catch (e) {
      console.error("payment_settle_failed", e instanceof Error ? e.message : "");
    }
  }
}
