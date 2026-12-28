// State registrations (/api/registrations; Seth, Dec 28 2026): a list of every place where WCF registers to ask for gifts, or files to
// keep the corporation in good standing. Super admins only, which Salesforce checks (WCF_AppRegistrations).
//
//   GET  /                    every place
//   GET  /:id                 one place, with its filings
//   POST /                    add a place, or change one (X-WCF-Save: the key of this press)
//   POST /:id/filed           someone filed it (the same header)
//   POST /:id/unfile {filing} a filing recorded by mistake
//
// It records what people did. Nothing here files, signs or pays, and nothing talks to a state. Records live in Salesforce only. There is
// no field for a user name or password, and text that holds one is refused. The activity log gets the step and the record, never a
// number, a note or an answer. Never an agent tool, no export.

import { Hono } from "hono";
import {
  REG_MAX as MAX, holdsLogin, isPlace, isRegKind, isReview, isStanding, type Filing, type FilingSave, type Registration, type RegistrationDetail, type RegistrationSave,
} from "../src/lib/registrations";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { sampleRegistration, sampleRegistrations, sampleRegistrationSave } from "./registrations-sample";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const registrations = new Hono<{ Bindings: Env; Variables: Vars }>();
registrations.use("*", requireSession);

const PATH = "/registrations";
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS: Record<string, string> = { exists: "reg_exists", changed: "reg_changed", next_due: "next_due", bad_date: "bad_date" };
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const say = (x: unknown, max: number): string | null => line(x, max) || null;

export function shapeRegistration(x: unknown): Registration | null {
  const o = obj(x), id = rid(o.id);
  if (!id || !isRegKind(o.kind) || !isPlace(o.place) || !isStanding(o.standing) || typeof o.changedOn !== "string") return null;
  return {
    id, kind: o.kind, place: o.place, standing: o.standing, number: say(o.number, MAX.number), due: ymd(o.due), next: say(o.next, MAX.next), fee: say(o.fee, MAX.fee), how: say(o.how, MAX.how),
    signers: say(o.signers, MAX.signers), review: isReview(o.review) ? o.review : null, notes: details(o.notes, MAX.notes), filedOn: ymd(o.filedOn), confirmation: say(o.confirmation, MAX.confirmation),
    remind: o.remind === "due" || o.remind === "answer" ? o.remind : null, changedOn: line(o.changedOn, 30), changedBy: say(o.changedBy, 121),
  };
}
function shapeDetail(raw: unknown): RegistrationDetail {
  const o = obj(raw), registration = shapeRegistration(o.registration);
  if (!registration) throw new SalesforceError("upstream", "no registration in the answer");
  const filings = list(o.filings).flatMap((f): Filing[] => {
    const id = rid(f.id), on = ymd(f.on);
    return id && on ? [{ id, on, confirmation: say(f.confirmation, MAX.confirmation), dueWas: ymd(f.dueWas), by: say(f.by, 121) }] : [];
  });
  return { today: todayEt(), registration, filings };
}

// ── what the forms may send ──────────────────────────────────────────────────

const has = (b: Record<string, unknown>, keys: string[]) => Object.keys(b).sort().join() === [...keys].sort().join();
const BAD = Symbol("bad");
type Bad = typeof BAD;
/** Words within their limit, null for none, BAD for anything else. */
const words = (x: unknown, max: number, long = false): string | null | Bad =>
  x === null ? null : typeof x !== "string" || x.length > max ? BAD : (long ? details(x, max) : line(x, max)) || null;
const day = (x: unknown): string | null | Bad => (x === null ? null : ymd(x) && x === new Date(`${x as string}T00:00:00Z`).toJSON()?.slice(0, 10) ? (x as string) : BAD);
type Checked<T> = { ok: T } | { error: "bad_request" | "bad_date" | "no_logins" | "next_due" };

export function cleanSave(b: Record<string, unknown> | null): Checked<RegistrationSave> {
  if (!b || !has(b, ["id", "kind", "place", "standing", "number", "due", "next", "fee", "how", "signers", "review", "notes", "seen"])) return { error: "bad_request" };
  if (!isRegKind(b.kind) || !isPlace(b.place) || !isStanding(b.standing) || (b.review !== null && !isReview(b.review))) return { error: "bad_request" };
  const id = b.id === null ? null : rid(b.id), seen = b.seen === null ? null : line(b.seen, 30);
  if ((b.id !== null && (!id || !seen)) || (b.id === null && seen)) return { error: "bad_request" };
  const due = day(b.due);
  if (due === BAD) return { error: "bad_date" };
  const number = words(b.number, MAX.number), next = words(b.next, MAX.next), fee = words(b.fee, MAX.fee), how = words(b.how, MAX.how), signers = words(b.signers, MAX.signers), notes = words(b.notes, MAX.notes, true);
  if (number === BAD || next === BAD || fee === BAD || how === BAD || signers === BAD || notes === BAD) return { error: "bad_request" };
  if ([number, next, fee, how, signers, notes].some(holdsLogin)) return { error: "no_logins" };
  return { ok: { id, kind: b.kind, place: b.place, standing: b.standing, number, due, next, fee, how, signers, review: b.review, notes, seen } };
}
export function cleanFiling(b: Record<string, unknown> | null, today: string): Checked<FilingSave> {
  if (!b || !has(b, ["on", "confirmation", "standing", "due", "next"]) || (b.standing !== "waiting" && b.standing !== "good")) return { error: "bad_request" };
  const on = day(b.on), due = day(b.due), confirmation = words(b.confirmation, MAX.confirmation), next = words(b.next, MAX.next);
  if (on === BAD || due === BAD || on === null || on > today) return { error: "bad_date" };
  if (confirmation === BAD || next === BAD) return { error: "bad_request" };
  if (b.standing === "good" && (due === null || due <= on)) return { error: "next_due" };
  return [confirmation, next].some(holdsLogin) ? { error: "no_logins" } : { ok: { on, confirmation, standing: b.standing, due, next } };
}

// ── routes ───────────────────────────────────────────────────────────────────

registrations.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const raw = mock(c) ? sampleRegistrations() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/list`);
    return c.json({ today: todayEt(), registrations: list(obj(raw).registrations).slice(0, 200).flatMap((r) => shapeRegistration(r) ?? []) });
  } catch (e) {
    return handleSfError(c, e);
  }
});
registrations.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeDetail(mock(c) ? sampleRegistration(id) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/one`, { id })));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One change in Salesforce, as this person. */
async function change(c: C, step: "save" | "filed" | "unfile", body: Record<string, unknown>, what: string) {
  const s = c.get("session"), about = rid(body.id);
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `registration.${what}`, recordId, outcome, detail });
  let d: RegistrationDetail;
  try {
    d = shapeDetail(mock(c) ? sampleRegistrationSave(step, body) : await apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, body));
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS[code];
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, code);
    return why ? c.json({ error: why }, 409) : handleSfError(c, e);
  }
  await log("ok", d.registration.id);
  return c.json(d);
}

registrations.post("/", requireAppWrite, async (c) => {
  const r = cleanSave(await jsonObject(c)), key = saveKey(c);
  if ("error" in r) return c.json({ error: r.error }, 400);
  if (!key) return c.json({ error: "bad_request" }, 400);
  return change(c, "save", { ...r.ok, key }, r.ok.id ? "change" : "add");
});
registrations.post("/:id/filed", requireAppWrite, async (c) => {
  const id = c.req.param("id"), r = cleanFiling(await jsonObject(c), todayEt()), key = saveKey(c);
  if (!validId(c, id) || !key) return c.json({ error: "bad_request" }, 400);
  return "error" in r ? c.json({ error: r.error }, 400) : change(c, "filed", { id, ...r.ok, key }, "filed");
});
registrations.post("/:id/unfile", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), filing = rid(b?.filing);
  if (!validId(c, id) || !filing || !has(b!, ["filing"])) return c.json({ error: "bad_request" }, 400);
  return change(c, "unfile", { id, filing }, "unfile");
});
