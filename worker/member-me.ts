// Who the signed-in person is to WCF: their first name, and whether WCF has them in a program (the Apex class
// WCF_MemberEvents, /me). Anyone can have an account now, as a volunteer or a donor (Seth, Dec 23 2026), so program
// pages and the routes behind them are only for people in one. In a file of its own so member.ts can use it too.

import { createMiddleware } from "hono/factory";
import { useMock } from "./data";
import { sfAnswer } from "./guard";
import { memberChecks } from "./knowledge";
import { sampleStarted } from "./mock-application";
import { MemberServiceOff, memberHome, mustBeFor, serviceFetch } from "./member-data";
import { sampleNamed } from "./outreach-sample";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import type { MemberMe, MemberPlace } from "../src/lib/member-events";

export const EVENTS_BASE = "/services/apexrest/wcfmemberevents/v1";

/** The sample supporter (GET /api/member/sample/supporter) and any account made with sample data. Every other sample person is in a program. */
export const isSampleSupporter = (contactId: string): boolean => /^003SAMPLE[0-9]{6}9$/.test(contactId);
/** Someone in no program whom WCF asked to apply for a service dog (GET /api/member/sample/applicant). */
export const SAMPLE_APPLICANT = "003SAMPLE0000019";

export async function memberMe(env: Env, contactId: string, mock: boolean): Promise<MemberMe> {
  if (mock) return { firstName: isSampleSupporter(contactId) ? "Riley" : "Jordan", program: !isSampleSupporter(contactId), outreach: sampleNamed(contactId), application: sampleStarted(contactId) ? "started" : contactId === SAMPLE_APPLICANT ? "asked" : null };
  const res = await serviceFetch(env, "/me", { base: EVENTS_BASE, query: { contact: contactId } });
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member me ${res.status}`);
  const r = mustBeFor(await res.json(), contactId);
  if (typeof r.program !== "boolean") throw new SalesforceError("upstream", "me answer without program");
  return { firstName: typeof r.firstName === "string" && r.firstName.trim() ? r.firstName.trim().slice(0, 80) : null, program: r.program, outreach: r.outreach === true, application: r.application === "started" || r.application === "asked" ? r.application : null };
}

/**
 * Where they are in the Resiliency Program, so their menu leaves out pages that would be empty for them. Read from the
 * answers My steps and the weekly checks already give. Salesforce lists the Resiliency steps for everybody: someone is
 * in that program once a step is done (the interest form is the first).
 */
export async function memberPlace(env: Env, contactId: string, mock: boolean): Promise<MemberPlace> {
  const [home, checks] = await Promise.all([memberHome(env, contactId, mock), memberChecks(env, contactId, mock)]);
  const track = home.tracks.find((t) => t.key === "resiliency");
  return {
    resiliency: track?.steps.some((s) => s.done) === true,
    finished: track?.stage === "finished",
    checks: checks.total > 0 && (!checks.finished || checks.weeks.some((w) => w.open && !w.done)),
  };
}

/**
 * After requireMember: only for someone WCF has in a program. The intake check-in opens for anyone with no records yet,
 * so without this a volunteer's account could start one; the same goes for asking for a call about a class.
 */
export const programOnly = createMiddleware<{ Bindings: Env; Variables: MemberVars }>(async (c, next) => {
  try {
    const me = await memberMe(c.env, c.get("member").contactId, useMock(c.env, c.req.url));
    if (!me.program) return c.json({ error: "not_in_program" }, 404);
  } catch (e) {
    if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
    console.error("member_me_failed", sfAnswer(e).error);
    return c.json({ error: "salesforce_unavailable" }, 502);
  }
  await next();
});
