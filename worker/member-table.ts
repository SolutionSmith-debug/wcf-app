// A guest's own table at a WCF event, and the card the others at that table may see: /api/member/table (Seth and A.J., Dec 23
// 2026). Data from the Apex class WCF_MemberTable, run by the member service user:
//   GET  /             their tables, at events whose staff have opened seating to guests
//   POST /card         {event: ref, headline, bio, share}: their own words, and whether the table sees them, with their photo
//   GET  /photo/:ref   the photo of someone at their table who chose to show their card
//
// The member side's rules hold: whose table it is comes only from the session, the event and each photo are named by sealed
// refs made for this member alone, and Salesforce checks both again. The others are first name and last initial, and only
// the ones who said yes. Nothing says how many others there are, or that someone chose not to share.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { PLAN_MAX as MAX, type MyCard, type MyTable } from "../src/lib/event-plan";
import { PlanStop, sampleCard, sampleTables } from "./event-plan-sample";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceCall, serviceFetch } from "./member-data";
import { details, isCampaignId, line, list, ymd } from "./member-events";
import { slowDown, type MC } from "./member-store";
import { FILE_TIMEOUT_MS, SAMPLE_JPEG, isPhotoId, picture, pictureFrom } from "./photo-data";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env, MemberVars } from "./types";

const BASE = "/services/apexrest/wcfmembertable/v1", REF_S = 12 * 3600;

/** i: the event. f: for a photo, its File. A ref for one thing never opens as the other. */
interface TableRef { p: "table" | "tablemate"; c: string; i: string; f?: string; x: number }
const refFor = (env: Env, c: string, i: string, f?: string) => seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: f ? "tablemate" : "table", c, i, ...(f ? { f } : {}), x: now() + REF_S } satisfies TableRef));
export async function openTableRef(env: Env, contactId: string, p: TableRef["p"], ref: unknown): Promise<TableRef | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 400 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<TableRef> | null;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<TableRef>;
  } catch {
    return null;
  }
  return r && r.p === p && r.c === contactId && typeof r.x === "number" && r.x >= now() && isCampaignId(r.i) && (p === "table" || isPhotoId(r.f)) ? (r as TableRef) : null;
}

async function shape(env: Env, contactId: string, t: Record<string, unknown>): Promise<MyTable | null> {
  const event = t.event, name = line(t.name, 120), table = line(t.table, MAX.table);
  if (!isCampaignId(event) || !name || !table) return null;
  return {
    ref: await refFor(env, contactId, event), name, start: ymd(t.start), time: line(t.time, 80) || null, place: line(t.place, 120) || null, table,
    seat: typeof t.seat === "number" && Number.isInteger(t.seat) && t.seat > 0 && t.seat <= MAX.seats ? t.seat : null,
    headline: line(t.headline, MAX.headline) || null, bio: details(t.bio, MAX.bio), sharing: t.sharing === "share" || t.sharing === "private" ? t.sharing : "asked",
    people: await Promise.all(list(t.people).slice(0, 100).map(async (p) => ({
      name: line(p.name, 60) || "Guest", headline: line(p.headline, MAX.headline) || null, bio: details(p.bio, MAX.bio), photo: isPhotoId(p.photo) ? await refFor(env, contactId, event, p.photo) : null,
    }))),
  };
}

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member table ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}

/** Their own card: up to MAX of each, and one yes or no. Anything else is refused, a separate answer about the photo included: a page left open from before it became part of the card promised something else. */
export function cleanCard(b: Record<string, unknown> | null): MyCard | null {
  if (!b || Object.keys(b).some((k) => !["event", "headline", "bio", "share"].includes(k)) || typeof b.share !== "boolean") return null;
  if (typeof b.headline !== "string" || b.headline.trim().length > MAX.headline || typeof b.bio !== "string" || b.bio.trim().length > MAX.bio) return null;
  return { headline: line(b.headline, MAX.headline), bio: details(b.bio, MAX.bio) ?? "", share: b.share };
}

export const memberTable = new Hono<{ Bindings: Env; Variables: MemberVars }>();
const mock = (c: MC) => useMock(c.env, c.req.url);
function trouble(c: MC, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof PlanStop) return c.json({ error: "not_found" }, 404);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error("member_table_failed", a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

memberTable.get("/", requireMember, noInput, async (c) => {
  const id = c.get("member").contactId;
  try {
    const raw = mock(c) ? (sampleTables(id) as Record<string, unknown>) : await answer(await serviceFetch(c.env, "/tables", { base: BASE, query: { contact: id } }), id);
    return c.json({ tables: (await Promise.all(list(raw.tables).slice(0, 10).map((t) => shape(c.env, id, t)))).filter((t) => t !== null) });
  } catch (e) {
    return trouble(c, e);
  }
});

memberTable.post("/card", requireMember, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c), card = cleanCard(b), m = c.get("member");
  if (!b || !card) return c.json({ error: "bad_request" }, 400);
  const ref = await openTableRef(c.env, m.contactId, "table", b.event);
  if (!ref) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-write", m.memberId, { free: 20, capS: 3600 });
  if (w) return wait(c, w);
  try {
    const raw = mock(c) ? (sampleCard(m.contactId, ref.i, card) as Record<string, unknown>)
      : await answer(await serviceFetch(c.env, "/card", { base: BASE, body: { contact: m.contactId, event: ref.i, ...card } }), m.contactId);
    const t = list([raw.table])[0], table = t && t.event === ref.i ? await shape(c.env, m.contactId, t) : null;
    if (!table || (table.sharing === "share") !== card.share) throw new SalesforceError("upstream", "card answer did not match");
    await log(c, "member.table_card", m.contactId, "ok", card.share ? "shared with the table" : "kept private"); // never the words
    return c.json({ table });
  } catch (e) {
    return trouble(c, e);
  }
});

memberTable.get("/photo/:ref", requireMember, noInput, async (c) => {
  const id = c.get("member").contactId, r = await openTableRef(c.env, id, "tablemate", c.req.param("ref"));
  if (!r) return c.json({ error: "not_found" }, 404);
  try {
    const bytes = mock(c) ? SAMPLE_JPEG() : await pictureFrom(await serviceCall(c.env, `${BASE}/photo`, { contact: id, event: r.i, photo: r.f! }, undefined, FILE_TIMEOUT_MS), id);
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, e);
  }
});
