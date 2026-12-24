// Volunteer hours for work outside an event, for staff: /api/volunteer-hours/*. Super admins and community relations
// only (Seth, Dec 23 2026: "a super admin or someone in like the community relations management"). Salesforce decides
// that (Apex WCF_AppHours, as the signed-in person), and nobody decides, adds or changes their own hours.
//
//   GET  /                                 entries waiting, longest wait first
//   POST /:id/approve                      {day, hours, kind, place, details, tell}: approve, as sent or as changed here
//   POST /:id/decline                      not counted. The volunteer is told only that
//   POST /add                              {contactId, day, hours, kind, place, details, tell}: hours staff enter, already approved
//   GET  /person/:id                       one volunteer's approved hours, for their link and certificate
//   GET  /person/:id/certificate/:file     the certificate as a PDF ("all.pdf", "2026.pdf")
//   POST /link                             {contactId, email}: the volunteer's own link, to copy or have emailed
//
// tell = email the volunteer that hours were approved, with a link to their hours and certificate. An email address comes
// from Salesforce, is used here and never goes to the browser. The activity log gets whose record and the step, never
// the hours, the day or what was done.

import { Hono } from "hono";
import { useMock } from "./data";
import { okId } from "./events-staff";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { certificateFile, isHoursId, periodOf, shapeApproved, shapeEntry } from "./hours";
import { makeHoursLink } from "./hours-link";
import { mockAddWork, mockDecide, mockHoursPerson, mockWaiting } from "./hours-mock";
import { deliver } from "./mail";
import { todayEt } from "./member-data";
import { line, list, ymd } from "./member-events";
import { cleanEmail } from "./member-store";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { CONTACT_EMAIL } from "../src/legal/links";
import { LINK_DAYS, STAFF_BACK_DAYS, checkEntry, periodDays, type HoursToApprove, type VolunteerHoursPerson, type WorkEntry } from "../src/lib/volunteer-hours";

const BASE = "/services/apexrest/wcfhours/v1";
const mock = (c: C) => useMock(c.env, c.req.url);
const sf = <T,>(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) => apex<T>(c.env, c.get("session"), method, path, query, body, BASE);
const noQuery = (c: C) => new URL(c.req.url).search === "";
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const isPerson = (x: unknown): x is string => typeof x === "string" && x.startsWith("003") && (isSfId(x) || /^003SAMPLE\d{7}$/.test(x));
const bad = (c: C, error = "bad_request") => c.json({ error }, 400);

function log(c: C, action: string, recordId: string | null, outcome: "ok" | "error" | "denied", detail?: string) {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
}

export function shapeWaiting(raw: unknown): HoursToApprove {
  const o = obj(raw);
  return {
    today: todayEt(), more: o.more === true,
    waiting: list(o.waiting).slice(0, 200).flatMap((r) => {
      const e = shapeEntry(r);
      return e && isHoursId(r.id) && isPerson(r.personId) ? [{ id: r.id, personId: r.personId, name: line(r.name, 120) || "Name not shared", ...e, sentOn: ymd(r.sentOn), own: r.own === true }] : [];
    }),
  };
}

interface Person { view: VolunteerHoursPerson; email: string | null }
async function person(c: C, id: string): Promise<Person> {
  const r = obj(mock(c) ? mockHoursPerson(id) : await sf(c, "GET", "/person", { id }));
  if (!isPerson(r.personId) || r.personId.slice(0, 15) !== id.slice(0, 15)) throw new SalesforceError(mock(c) ? "not_found" : "upstream", "hours person did not match");
  const email = cleanEmail(r.email), name = line(r.name, 120);
  return { email, view: { personId: r.personId, name: name || "Name not shared", hasEmail: email !== null, approved: shapeApproved(r.approved), more: r.more === true } };
}

/** Reasons WCF_AppHours gives for saying no that staff can act on. */
const REASONS = ["not_waiting", "duplicate", "bad_day", "bad_hours", "bad_kind", "bad_place", "bad_details"];

type Told = "sent" | "outbox" | "failed" | "no_email" | null;
/** Emails the volunteer a link of their own. Says nothing about the hours, a program or an event. */
async function email(c: C, id: string, kind: "approved" | "link"): Promise<Told> {
  try {
    const p = await person(c, id);
    if (!p.email) return "no_email";
    const { url } = await makeHoursLink(c.env, origin(c), id);
    const after = [`The link is yours alone and works for ${LINK_DAYS} days, so please don't pass it on.`, `Questions? Email ${CONTACT_EMAIL}.`];
    return await deliver(c.env, "hours", p.email, kind === "approved"
      ? { subject: "Your volunteer hours are approved", lead: "Thank you for your time. WCF approved your volunteer hours, and your certificate is ready for you or your employer.", button: { text: "Get your certificate", url }, after }
      : { subject: "Log your volunteer hours with WCF", lead: "Thank you for volunteering. Use this page to tell WCF about your hours. Once they're approved, you can download a certificate for yourself or your employer.", button: { text: "Log your hours", url }, after });
  } catch (e) {
    // The hours are saved either way: say the email didn't go, never that the approval failed.
    console.error("hours_email_failed", e instanceof SalesforceError ? e.code : e instanceof Error ? e.name : "error");
    return "failed";
  }
}
const origin = (c: C): string => (mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN);

/** One write, its line in the activity log, the email if asked for, and the waiting list as it now stands. */
async function change(c: C, step: string, recordId: string, tell: boolean, write: () => Promise<unknown>) {
  try {
    const r = await write();
    if (typeof r === "string") {
      await log(c, "volunteer.work", recordId, "denied", r);
      return c.json({ error: r }, r === "not_found" ? 404 : 400);
    }
    const who = obj(r).personId;
    if (!isPerson(who)) throw new SalesforceError("upstream", "hours answer without a person");
    await log(c, "volunteer.work", who, "ok", step);
    const told = tell ? await email(c, who, "approved") : null;
    if (told) await log(c, "volunteer.link", who, told === "failed" ? "error" : "ok", told === "no_email" ? "no email address" : "approved, emailed");
    return c.json({ ...(await waiting(c)), told });
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? (e.message === "own_record" ? "own_record" : e.code) : "error";
    await log(c, "volunteer.work", recordId, ["own_record", "forbidden", ...REASONS].includes(code) ? "denied" : "error", code);
    if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode && REASONS.includes(e.apexCode)) return bad(c, e.apexCode);
    return handleSfError(c, e);
  }
}
const waiting = async (c: C) => shapeWaiting(mock(c) ? mockWaiting() : await sf(c, "GET", "/waiting"));

const FIELDS = ["day", "hours", "kind", "place", "details", "tell"];
function entry(b: Record<string, unknown> | null, more: string[] = []): { e: WorkEntry; tell: boolean } | string {
  if (!b || typeof b.tell !== "boolean" || Object.keys(b).some((k) => !FIELDS.includes(k) && !more.includes(k))) return "bad_request";
  const e = checkEntry(b, STAFF_BACK_DAYS);
  return typeof e === "string" ? e : { e, tell: b.tell };
}

export const hoursStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
hoursStaff.use("*", requireSession);

hoursStaff.get("/", async (c) => {
  if (!noQuery(c)) return bad(c);
  try {
    return c.json(await waiting(c));
  } catch (e) {
    return handleSfError(c, e);
  }
});

hoursStaff.post("/add", requireAppWrite, async (c) => {
  const b = await jsonObject(c), v = entry(b, ["contactId"]);
  if (!okId(c, b?.contactId, "003")) return bad(c);
  if (typeof v === "string") return bad(c, v);
  const contactId = b!.contactId as string;
  return change(c, "added", contactId, v.tell, async () => (mock(c) ? mockAddWork(contactId, v.e) : sf(c, "POST", "/add", undefined, { contactId, ...v.e })));
});

/** email false: the link comes back for staff to copy. true: it is emailed, and the answer says only how that went. */
hoursStaff.post("/link", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !okId(c, b.contactId, "003") || typeof b.email !== "boolean" || Object.keys(b).length !== 2) return bad(c);
  try {
    const p = await person(c, b.contactId);
    if (b.email) {
      const told = await email(c, p.view.personId, "link");
      await log(c, "volunteer.link", p.view.personId, told === "failed" ? "error" : "ok", told === "no_email" ? "no email address" : "emailed");
      return c.json({ told });
    }
    const { url, until } = await makeHoursLink(c.env, origin(c), p.view.personId);
    await log(c, "volunteer.link", p.view.personId, "ok", "made");
    return c.json({ url, until: new Date(until * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) });
  } catch (e) {
    return handleSfError(c, e);
  }
});

hoursStaff.get("/person/:id", async (c) => {
  const id = c.req.param("id");
  if (!okId(c, id, "003") || !noQuery(c)) return bad(c);
  try {
    return c.json((await person(c, id)).view);
  } catch (e) {
    return handleSfError(c, e);
  }
});

hoursStaff.get("/person/:id/certificate/:file", async (c) => {
  const id = c.req.param("id"), period = periodOf(c.req.param("file"));
  if (!okId(c, id, "003") || !periodDays(period) || !noQuery(c)) return bad(c);
  try {
    const { view } = await person(c, id), file = certificateFile(view.name, view.approved, period, view.more);
    if (!file) return c.json({ error: "no_hours" }, 404);
    await log(c, "volunteer.certificate", view.personId, "ok");
    return file;
  } catch (e) {
    return handleSfError(c, e);
  }
});

for (const step of ["approve", "decline"] as const) {
  hoursStaff.post(`/:id/${step}`, requireAppWrite, async (c) => {
    const id = c.req.param("id"), b = await jsonObject(c);
    if (!isHoursId(id) || !b) return bad(c);
    if (step === "decline") {
      if (Object.keys(b).length) return bad(c);
      return change(c, "not counted", id, false, async () => (mock(c) ? mockDecide(id, null) : sf(c, "POST", "/decline", undefined, { id })));
    }
    const v = entry(b);
    if (typeof v === "string") return bad(c, v);
    return change(c, "approved", id, v.tell, async () => (mock(c) ? mockDecide(id, v.e) : sf(c, "POST", "/approve", undefined, { id, ...v.e })));
  });
}
