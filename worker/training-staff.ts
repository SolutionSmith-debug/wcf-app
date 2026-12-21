// Handler training for staff: /api/training/*. Written answers waiting to be marked, every handler's
// modules, marking, and opening a module early. Runs as the signed-in staff user through the Apex class
// WCF_AppTraining ("with sharing", USER_MODE), so only people with the WCF_Training_Staff permission set
// see anything. Marks are never written to the app's activity log.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { mockMark, mockOpen, mockOverview, mockTryDetail } from "./training-mock";
import { MAX_MODULE } from "./training";
import type { Env, Vars } from "./types";
import type { ModuleState, TrainingHandler, TrainingOverview, TrainingTryDetail, TrainingTryRow } from "./training-types";

const BASE = "/services/apexrest/wcftrain/v1";

export const trainingStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
trainingStaff.use("*", requireSession);

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
/** The made-up ids of the local sample data (worker/training-mock.ts). */
const SAMPLE_ID = /^(003|a0X)SAMPLE[0-9]{7}$/;
const STATES: ModuleState[] = ["locked", "open", "waiting", "done"];
const STATUSES = ["To mark", "Passed", "Not passed"];

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const int = (x: unknown, min: number, max: number): number | null =>
  (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const id = (x: unknown): string | null => (typeof x === "string" && (ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);

export function shapeTryRow(r: Record<string, unknown>): TrainingTryRow | null {
  const tid = id(r.id), personId = id(r.personId), status = STATUSES.find((s) => s === r.status);
  if (!tid || !personId || !status) return null;
  return {
    id: tid, personId, status,
    ref: str(r.ref, 20), personName: str(r.personName, 121),
    module: int(r.module, 0, MAX_MODULE), moduleTitle: str(r.moduleTitle, 80),
    submittedAt: iso(r.submittedAt), written: int(r.written, 0, 2) ?? 0,
  };
}

function shapeHandler(h: Record<string, unknown>): TrainingHandler | null {
  const personId = id(h.personId);
  if (!personId) return null;
  return {
    personId, personName: str(h.personName, 121), dogName: str(h.dogName, 80), placement: str(h.placement, 40),
    done: int(h.done, 0, 99) ?? 0,
    modules: list(h.modules, MAX_MODULE + 1).flatMap((m) => {
      const number = int(m.number, 0, MAX_MODULE), state = STATES.find((s) => s === m.state);
      return number === null || !state ? [] : [{
        number, state, tries: int(m.tries, 0, 9999) ?? 0, openedEarly: m.openedEarly === true,
        lockedBy: state === "locked" ? int(m.lockedBy, 0, MAX_MODULE) : null, ackNeeded: m.ackNeeded === true, ackSigned: m.ackSigned === true,
      }];
    }),
  };
}

export function shapeOverview(raw: unknown): TrainingOverview {
  const o = obj(raw) ?? {};
  return {
    asOf: iso(o.asOf),
    toMark: list(o.toMark, 200).flatMap((r) => (shapeTryRow(r) ? [shapeTryRow(r)!] : [])),
    modules: list(o.modules, MAX_MODULE + 1).flatMap((m) => {
      const number = int(m.number, 0, MAX_MODULE), title = str(m.title, 80);
      return number === null || !title ? [] : [{ number, title }];
    }),
    handlers: list(o.handlers, 500).flatMap((h) => (shapeHandler(h) ? [shapeHandler(h)!] : [])),
  };
}

export function shapeTryDetail(raw: unknown): TrainingTryDetail {
  const o = obj(raw) ?? {};
  const row = shapeTryRow(o);
  if (!row) throw new SalesforceError("upstream", "try answer without a try");
  return {
    ...row,
    points: int(o.points, 0, 999) ?? 0, possible: int(o.possible, 0, 999) ?? 0, needed: int(o.needed, 0, 999) ?? 0,
    autoPoints: int(o.autoPoints, 0, 999) ?? 0,
    writtenAnswers: list(o.writtenAnswers, 2).flatMap((w) => {
      const slot = w.slot === 1 || w.slot === 2 ? w.slot : null, n = int(w.n, 1, 999);
      return slot === null || n === null ? [] : [{
        slot, n, section: str(w.section, 255), stem: str(w.stem, 1000), guide: str(w.guide, 4000), answer: str(w.answer, 4000),
        points: int(w.points, 0, 99), max: int(w.max, 0, 99) ?? 0,
      }];
    }),
    canMark: o.canMark === true,
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

const mock = (c: C) => useMock(c.env, c.req.url);
const sf = <T,>(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) =>
  apex<T>(c.env, c.get("session"), method, path, query, body, BASE);
const noQuery = (c: C) => new URL(c.req.url).search === "";

/** Written answers waiting to be marked, and every handler's modules. */
trainingStaff.get("/", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeOverview(mock(c) ? mockOverview() : await sf(c, "GET", "/overview")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One try, with the written answers and the marking guide. */
trainingStaff.get("/try/:id", async (c) => {
  const tid = c.req.param("id");
  if (!validId(c, tid) || !noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    if (mock(c)) {
      const d = mockTryDetail(tid);
      return d ? c.json(shapeTryDetail(d)) : c.json({ error: "not_found" }, 404);
    }
    return c.json(shapeTryDetail(await sf(c, "GET", "/try", { id: tid })));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Points for the written answers, in order. Salesforce checks each against what the question is worth and works out the result. */
trainingStaff.post("/try/:id/mark", requireAppWrite, async (c) => {
  const tid = c.req.param("id");
  if (!validId(c, tid)) return c.json({ error: "bad_request" }, 400);
  const b = await jsonObject(c);
  const points = b?.points;
  if (!Array.isArray(points) || points.length < 1 || points.length > 2 || !points.every((p) => int(p, 0, 99) !== null)) {
    return c.json({ error: "bad_points" }, 400);
  }
  const s = c.get("session");
  const log = (outcome: "ok" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "training.mark", recordId: tid, outcome, detail });
  try {
    if (mock(c)) {
      const r = mockMark(tid, points as number[]);
      if (r === "not_found") return c.json({ error: "not_found" }, 404);
      if (r === "bad_points") return c.json({ error: "bad_points" }, 400);
      await log("ok");
      return c.json(shapeTryDetail(r));
    }
    const d = shapeTryDetail(await sf(c, "POST", "/mark", undefined, { id: tid, points }));
    await log("ok");
    return c.json(d);
  } catch (e) {
    await log("error", e instanceof SalesforceError ? e.code : "error");
    return handleSfError(c, e);
  }
});

/** Open a module for one handler before its usual turn. Module 0 (safety) always comes first, so it can't be skipped. */
trainingStaff.post("/open", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const contactId = typeof b?.contactId === "string" ? b.contactId : "";
  const n = int(b?.n, 1, MAX_MODULE);
  if (!validId(c, contactId) || !contactId.startsWith("003") || n === null) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "error", detail: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "training.open", recordId: contactId, outcome, detail });
  try {
    if (mock(c)) {
      if (mockOpen(contactId, n) !== "ok") return c.json({ error: "not_found" }, 404);
    } else {
      await sf(c, "POST", "/open", undefined, { contactId, n });
    }
    await log("ok", `module ${n}`);
    return c.json({ ok: true });
  } catch (e) {
    await log("error", e instanceof SalesforceError ? e.code : "error");
    return handleSfError(c, e);
  }
});
