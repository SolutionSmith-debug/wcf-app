// "Blood work" on the member side: /api/member/labs (Seth and A.J., Dec 28 2026). Data from the Apex class WCF_MemberLabs, run by the
// member service user:
//   GET  /         their own blood tests, newest first
//   POST /         {date, lab, lines}     one paper's lines, checked by the member
//   POST /remove   {report: ref}          gone for good
//
// OFF unless MEMBER_LABS is "1". For people in a program. The paper is read on the member's own device and never sent here: only the
// lines they checked are. Staff with the Blood work role see all of it (Seth, Dec 28 2026; worker/labs-staff.ts), and the page and
// the privacy notice say so before anything is added. Other members never do.
//
// The Contact comes only from the session, a paper is named by a sealed ref made for this member alone, and every answer must name
// the session's own Contact. The activity log gets "blood test saved" and "blood test removed": never the day, the lab, a test or a
// result. No AI agent tool reads or writes this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { list, obj, unreadable } from "./fitness-data";
import { idIn, isId, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { labsOpen } from "./health-open";
import { linesFrom, linesIn, oneLine } from "./labs-in";
import { LabStop, sampleMemberLabs } from "./labs-sample";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { programOnly } from "./member-me";
import { slowDown, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";
import { isDay } from "../src/lib/handler";
import { LAB_BACK_YEARS, LAB_NAME_MAX, type LabReport, type MemberLabs } from "../src/lib/labs";

export const LABS_BASE = "/services/apexrest/wcfmemberlabs/v1";

/** One paper, in the shape both sides show. Null when it can't be read. */
export function paperIn(x: Record<string, unknown>): { id: string; date: string; lab: string | null; lines: LabReport["lines"] } | null {
  return isId(x.id) && isDay(x.date) ? { id: x.id, date: x.date, lab: oneLine(x.lab, LAB_NAME_MAX), lines: linesIn(x.lines) } : null;
}
export async function shapeLabs(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberLabs> {
  if (!Array.isArray(raw.reports)) throw unreadable("the blood tests");
  return {
    reports: await Promise.all(list(raw.reports, 200).flatMap((r) => paperIn(r) ?? []).map(async ({ id, ...p }) => ({ ref: await refTo(env, contactId, "lab", id), ...p }))),
  };
}

class Full extends Error {}
function refuse(status: number, code: unknown): never {
  if (status === 409 && code === "full") throw new Full();
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member labs ${status}`);
}
async function ask(env: Env, mock: boolean, path: string, contactId: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (mock) {
    try {
      return sampleMemberLabs(path, contactId, body ?? {});
    } catch (e) {
      if (e instanceof LabStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(env, path, body ? { base: LABS_BASE, body: { contact: contactId, ...body } } : { base: LABS_BASE, query: { contact: contactId } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  return mustBeFor(await res.json(), contactId);
}

export const labs = new Hono<{ Bindings: Env; Variables: MemberVars }>();
labs.use("*", requireMember, noInput, async (c, next) => {
  if (!labsOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
}, programOnly);

const mock = (c: MC) => useMock(c.env, c.req.url);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
const slow = (c: MC) => slowDown(c.env, "member-labs", c.get("member").memberId, { free: 40, capS: 3600, quietS: 6 * 3600 });

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Full) return c.json({ error: "labs_full" }, 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_labs_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

labs.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeLabs(c.env, id, await ask(c.env, mock(c), "/mine", id)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

labs.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["date", "lab", "lines"])) return c.json({ error: "bad_request" }, 400);
  const today = todayEt(), first = `${Number(today.slice(0, 4)) - LAB_BACK_YEARS}${today.slice(4)}`, lines = linesFrom(b.lines, 1);
  if (!isDay(b.date) || b.date > today || b.date <= first || !lines || !(b.lab === null || (typeof b.lab === "string" && b.lab.length <= LAB_NAME_MAX))) return c.json({ error: "bad_details" }, 400);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    const key = saveKey(c), save = () => ask(c.env, mock(c), "/save", m.contactId, { date: b.date, lab: oneLine(b.lab, LAB_NAME_MAX), lines, saveKey: key });
    const now = await shapeLabs(c.env, m.contactId, await (mock(c) ? sampleOnce(`lab:${m.contactId}`, key, save) : save()));
    await log(c, "member.labs", m.contactId, "ok", "blood test saved"); // never the day, the lab, a test or a result
    return c.json(now);
  } catch (e) {
    return trouble(c, "save", e);
  }
});

labs.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["report"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "lab", b.report);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    const now = await shapeLabs(c.env, m.contactId, await ask(c.env, mock(c), "/remove", m.contactId, { report: id }));
    await log(c, "member.labs", m.contactId, "ok", "blood test removed");
    return c.json(now);
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

