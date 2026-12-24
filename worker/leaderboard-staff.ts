// The staff side of the leaderboard: /api/leaderboard/* (Seth, Dec 24 2026: "Valid proof must be submitted to
// the Warriors Choice team before. Any leaderboard posting is approved").
//
//   GET  /                what waits, oldest first, and what is posted
//   GET  /:id/proof       the picture or video, while the result waits, or the video a posted one shows
//   POST /:id/approve     {}         every member with an account sees it
//   POST /:id/back        {reason}   not posted; the member reads why (BACK_REASONS)
//   POST /:id/down        {}         takes a posted one off
//
// The Apex class WCF_AppLeaderboard decides who gets an answer, as the signed-in person: any admin, never for their own
// result. The proof is deleted as soon as someone decides, except the video of an approved result whose member
// chose to show it. The activity log gets the result's record and the step, and each
// time a proof is opened: never the number, the event or the reason. No AI agent tool reads or writes this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { list, obj, unreadable } from "./fitness-data";
import { SampleStop } from "./fitness-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { listIn } from "./leaderboard";
import { sampleDecide, sampleProof, sampleStaffList } from "./leaderboard-sample";
import { isVideoType } from "./donor-data";
import { serveStored } from "./media";
import { memberName } from "./member-data";
import { dropProof, isProofKey } from "./proof-store";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { takeOps } from "./storage-budget";
import type { Env, Vars } from "./types";
import { isDay } from "../src/lib/donor-pages";
import { eventOf, isBackReason, markOk, type StaffLeaders, type StaffResult } from "../src/lib/leaderboard";

export const leaderboardStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
leaderboardStaff.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

const BASE = "/services/apexrest/wcfleaders/v1";
const okId = (c: C, x: unknown): x is string => typeof x === "string" && (isSfId(x) || (useMock(c.env, c.req.url) && /^a1RSAMPLE\d{6}$/.test(x)));
const iso = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) ? x : null);
const isProofType = (x: unknown): x is string => x === "image/jpeg" || isVideoType(x);

export function shapeResults(raw: unknown): StaffResult[] {
  return list(raw, 5000).flatMap((o): StaffResult[] => {
    const e = eventOf(o.event), on = listIn(o.list);
    if (typeof o.id !== "string" || !e || !on || !markOk(e, o.mark) || !isDay(o.date)) return [];
    const personId = typeof o.member === "string" && (isSfId(o.member) || isSampleId(o.member)) ? o.member : null;
    return [{ id: o.id, name: memberName(o) ?? "No name on record", personId, event: e.key, list: on, mark: o.mark, date: o.date, proof: isProofType(o.type) ? (o.type === "image/jpeg" ? "photo" : "video") : null, shows: o.shows === true, sentOn: iso(o.sentOn) }];
  });
}

class Changed extends Error {}
async function ask(c: C, sample: () => unknown, real: () => Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    return obj(useMock(c.env, c.req.url) ? sample() : await real());
  } catch (e) {
    if (e instanceof SampleStop) throw e.code === "changed" ? new Changed() : new SalesforceError("not_found", e.code);
    if (e instanceof SalesforceError && e.apexCode === "changed") throw new Changed();
    throw e;
  }
}
const trouble = (c: C, e: unknown) => (e instanceof Changed ? c.json({ error: "changed" }, 409) : handleSfError(c, e));
const log = (c: C, recordId: string, detail: string, e?: unknown) => {
  const s = c.get("session"), denied = e instanceof Changed || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found"));
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "fitness.leaderboard", recordId, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail });
};

leaderboardStaff.get("/", async (c) => {
  try {
    const r = await ask(c, sampleStaffList, () => apex(c.env, c.get("session"), "GET", "/list", undefined, undefined, BASE));
    return c.json({ waiting: shapeResults(r.waiting), posted: shapeResults(r.posted), own: typeof r.own === "number" ? r.own : 0 } satisfies StaffLeaders);
  } catch (e) {
    return trouble(c, e);
  }
});

leaderboardStaff.get("/:id/proof", async (c) => {
  const id = c.req.param("id"), range = c.req.header("Range");
  if (!okId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    const p = await ask(c, () => sampleProof(id), () => apex(c.env, c.get("session"), "GET", "/proof", { id }, undefined, BASE));
    if (p.sample instanceof Uint8Array) return new Response(p.sample, { headers: { "Content-Type": "image/svg+xml" } });
    if (!isProofKey(p.key) || !isProofType(p.type)) throw unreadable("the proof");
    if (!c.env.MEDIA) return c.json({ error: "storage_unavailable" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return c.json({ error: "storage_full" }, 507);
    // A player asks for a video in many pieces: one look is one line.
    if (!range || /^bytes=0-/.test(range)) await log(c, id, "proof opened");
    return await serveStored(c.env.MEDIA, p.key, p.type, "leaderboard-proof", range);
  } catch (e) {
    return trouble(c, e);
  }
});

const DID = { approve: "result approved", back: "result sent back", down: "result taken off" } as const;
leaderboardStaff.post("/:id/:act{approve|back|down}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), act = c.req.param("act") as keyof typeof DID, b = await jsonObject(c);
  if (!okId(c, id) || !b || Object.keys(b).join() !== (act === "back" ? "reason" : "")) return c.json({ error: "bad_request" }, 400);
  if (act === "back" && (!isBackReason(b.reason) || b.reason === "off")) return c.json({ error: "bad_request" }, 400);
  const reason = act === "back" ? (b.reason as string) : null;
  try {
    const r = await ask(c, () => sampleDecide(act, id, reason), () => apex(c.env, c.get("session"), "POST", `/${act}`, undefined, { id, reason }, BASE));
    if (r.done !== true) throw unreadable("the answer");
    for (const key of [r.key, ...(Array.isArray(r.old) ? r.old : [])]) await dropProof(c.env, key);
    await log(c, id, DID[act]);
    return c.json({ ok: true });
  } catch (e) {
    await log(c, id, DID[act], e);
    return trouble(c, e);
  }
});
