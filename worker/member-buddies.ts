// A member's battle buddy: /api/member/buddies/* (Seth and A.J., Dec 24 2026). Data from the Apex class WCF_MemberBuddies, run
// by the member service user:
//   GET  /            who they call once a week, and whether they have this week. {buddy: null} without one
//   POST /talked {}   "We talked this week", once for the whole group
//   POST /undo   {}   takes it back, only by whoever pressed it
//   POST /phone  {phone}   show the buddy this number; null = stop
//
// A buddy shows as classmates do: first name, last initial and photo. A phone number shows only when its owner typed it here
// for this buddy: it is never read from their record, and never shown to staff in the app. The log gets the step only.
//
// The member side's rules hold: the Contact comes only from the session, no route takes anything that names a person, and
// every answer must name the session's own Contact and is re-shaped field by field.

import { Hono } from "hono";
import { sampleMemberBuddies } from "./buddies-sample";
import { useMock } from "./data";
import { day, list, obj, unreadable } from "./donor-data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, memberName, mustBeFor, serviceFetch } from "./member-data";
import { programOnly } from "./member-me";
import { slowDown, type MC } from "./member-store";
import { isPhotoId, withPhotoRefs } from "./photo-data";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { phoneDigits, type Buddy, type MemberBuddies } from "../src/lib/buddies";

export const BUDDIES_BASE = "/services/apexrest/wcfmemberbuddies/v1";

const digits = (x: unknown): string | null => (typeof x === "string" && /^\d{10}$/.test(x) ? phoneDigits(x) : null);

export async function shapeMine(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberBuddies> {
  if (raw.buddy === null) return { buddy: null };
  const b = obj(raw.buddy), week = day(b.week);
  if (!week) throw unreadable("the buddy");
  const people = list(b.people, 5).flatMap((p): Buddy[] => {
    const name = memberName(p);
    return name ? [{ name, photo: isPhotoId(p.photo) ? p.photo : null, phone: digits(p.phone) }] : [];
  });
  if (!people.length) return { buddy: null };
  const lesson = typeof b.lesson === "number" && Number.isInteger(b.lesson) && b.lesson >= 1 && b.lesson <= 7 ? b.lesson : 1;
  return { buddy: { people: await withPhotoRefs(env, contactId, people), week, talked: b.talked === true, byMe: b.talked === true && b.byMe === true, due: b.due === true, lesson, phone: digits(b.phone) } };
}

class Changed extends Error {}
async function ask(c: MC, path: string, body?: Record<string, unknown>): Promise<MemberBuddies> {
  const id = c.get("member").contactId;
  let raw: Record<string, unknown>;
  if (useMock(c.env, c.req.url)) raw = sampleMemberBuddies(path, id, body);
  else {
    const res = await serviceFetch(c.env, path, body ? { base: BUDDIES_BASE, body: { contact: id, ...body } } : { base: BUDDIES_BASE, query: { contact: id } });
    if (res.status === 409) throw new Changed();
    if (!res.ok) throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : res.status === 400 ? "bad_request" : "upstream", `member buddies ${res.status}`);
    raw = mustBeFor(await res.json(), id);
  }
  return shapeMine(c.env, id, raw);
}
function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Changed) return c.json({ error: "buddy_changed" }, 409);
  console.error(`member_buddies_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

export const memberBuddies = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberBuddies.use("*", requireMember, noInput, programOnly);

memberBuddies.get("/", async (c) => {
  try {
    return c.json(await ask(c, "/mine"));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

/** One step, with the page as it stands after it. */
async function act(c: MC, path: string, body: Record<string, unknown>, said: string): Promise<Response> {
  const m = c.get("member"), w = await slowDown(c.env, "member-buddies", m.memberId, { free: 30, capS: 3600 });
  if (w) return wait(c, w);
  try {
    const now = await ask(c, path, body);
    await log(c, "member.buddy", m.contactId, "ok", said); // never who the buddy is, or the number
    return c.json(now);
  } catch (e) {
    return trouble(c, "save", e);
  }
}
const empty = (b: Record<string, unknown> | null): boolean => b !== null && Object.keys(b).length === 0;

memberBuddies.post("/talked", requireAppWrite, async (c) => (empty(await jsonObject(c)) ? act(c, "/talked", {}, "talked this week") : c.json({ error: "bad_request" }, 400)));
memberBuddies.post("/undo", requireAppWrite, async (c) => (empty(await jsonObject(c)) ? act(c, "/undo", {}, "talked taken back") : c.json({ error: "bad_request" }, 400)));
memberBuddies.post("/phone", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).join() !== "phone" || (b.phone !== null && typeof b.phone !== "string")) return c.json({ error: "bad_request" }, 400);
  const phone = b.phone === null ? null : phoneDigits(b.phone);
  if (b.phone !== null && !phone) return c.json({ error: "bad_details" }, 400);
  return act(c, "/phone", { phone }, phone ? "number shown" : "number hidden");
});
