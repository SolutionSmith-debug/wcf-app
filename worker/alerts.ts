// Alerts: /api/alerts/*. Seth, Dec 21 2026: "the daily reports should show up as alerts because all of the information
// will be available in a holistic manner for the back-end office staff", and super admins adjust the report emails and
// who gets them. Runs as the signed-in staff user through the Apex class WCF_AppAlerts ("with sharing", USER_MODE), so
// an alert only ever shows a record the person can read in Salesforce; high-risk results reach safety responders only
// and nobody gets an alert about their own participant record. The settings belong to WCF_Alerts_Admin holders only
// (WCF_AlertSettings); changes are written to the activity log as "which setting", never names or addresses.

import { Hono } from "hono";
import {
  ALERT_AREAS, ALERT_LINKS, CHAT_CHOICES, MAX_KEYS, MAX_PEOPLE, MAX_RECIPIENTS, MAX_SECTIONS, SECTION_KEY, SETTING_ERRORS, STAFF_KEY,
  isAlertKey, isAlertKind, isRealDay, isReportKey,
  type AlertArea, type AlertFeed, type AlertItem, type AlertSave, type AlertSettingRow, type AlertSettings, type ChatChoice, type ChatSpace,
  type ReportSettingRow,
} from "../src/lib/alerts";
import { mockMyTrack } from "./my-track";
import { mockAlertSave, mockAlertSettings, mockAlerts, mockMarkAlerts } from "./alerts-mock";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfalerts/v1";

export const alerts = new Hono<{ Bindings: Env; Variables: Vars }>();
alerts.use("*", requireSession);

// ── shaping: field by field, nothing Salesforce sends goes through as is ─────

const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^(003|005|a0X)SAMPLE[0-9]{7,9}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const EMAIL = /^[^\s@<>"']{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i;

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const int = (x: unknown, min: number, max: number): number | null =>
  (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const id = (x: unknown): string | null => (typeof x === "string" && (ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const area = (x: unknown): AlertArea | null => ALERT_AREAS.find((a) => a === x) ?? null;
const chat = (x: unknown): ChatSpace | null => (x === "urgent" || x === "systems" ? x : null);

export function shapeItem(r: Record<string, unknown>): AlertItem | null {
  const key = typeof r.key === "string" && isAlertKey(r.key) ? r.key : null;
  const kind = isAlertKind(r.kind) ? r.kind : null;
  const a = area(r.area), title = str(r.title, 80), on = typeof r.on === "string" && isRealDay(r.on) ? r.on : null;
  if (!key || !kind || !a || !title || !on || !key.startsWith(`${kind}:`)) return null;
  const personId = id(r.personId);
  // Only a person page for this alert's own person, the application it is about, or one of the app's fixed pages.
  const link = typeof r.link === "string" && ((personId && r.link === `/person/${personId}`) || (kind === "dog_app" && r.link === `/service-dog/application/${key.split(":")[1]}`) || (ALERT_LINKS as readonly string[]).includes(r.link))
    ? r.link : null;
  return { key, kind, area: a, title, name: str(r.name, 121) ?? "Unknown person", detail: str(r.detail, 120), personId, link, on, at: iso(r.at) };
}

export function shapeFeed(raw: unknown): AlertFeed {
  const o = obj(raw) ?? {};
  const items = list(o.items, 200).flatMap((r) => (shapeItem(r) ? [shapeItem(r)!] : []));
  return {
    asOf: iso(o.asOf),
    days: int(o.days, 1, 60) ?? 14,
    count: Math.max(int(o.count, 0, 100000) ?? 0, items.length),
    done: int(o.done, 0, 100000) ?? 0,
    items,
    kinds: list(o.kinds, 40).flatMap((k) => {
      const key = isAlertKind(k.key) ? k.key : null, label = str(k.label, 80), a = area(k.area);
      return key && label && a ? [{ key, label, area: a }] : [];
    }),
    superAdmin: o.superAdmin === true,
  };
}

function shapeAlertRow(r: Record<string, unknown>): AlertSettingRow | null {
  const key = isAlertKind(r.key) ? r.key : null, a = area(r.area), label = str(r.label, 80);
  if (!key || !a || !label) return null;
  const gate = r.gate === "responder" || r.gate === "admin" ? r.gate : "";
  const choices = Array.isArray(r.chatChoices) ? CHAT_CHOICES.filter((c) => (r.chatChoices as unknown[]).includes(c)) : [];
  return {
    key, area: a, label, about: str(r.about, 300) ?? "", gate, inApp: r.inApp !== false, locked: r.locked === true,
    active: r.active !== false, audience: r.audience === "chosen" ? "chosen" : "everyone",
    people: list(r.people, MAX_PEOPLE).flatMap((p) => (id(p.id) ? [{ id: id(p.id)!, name: str(p.name, 121), appUser: p.appUser === true }] : [])),
    chat: chat(r.chat), chatDefault: chat(r.chatDefault), chatChoices: choices.length ? [...choices] : ["off"],
    changedBy: str(r.changedBy, 121), changedOn: iso(r.changedOn),
  };
}

function shapeReportRow(r: Record<string, unknown>): ReportSettingRow | null {
  const key = isReportKey(r.key) ? r.key : null, label = str(r.label, 80);
  if (!key || !label) return null;
  return {
    key, label, schedule: str(r.schedule, 160) ?? "", active: r.active !== false, saved: r.saved === true,
    sections: list(r.sections, MAX_SECTIONS).flatMap((s) => {
      const k = typeof s.key === "string" && SECTION_KEY.test(s.key) ? s.key : null, l = str(s.label, 80);
      return k && l ? [{ key: k, label: l, on: s.on !== false }] : [];
    }),
    recipients: list(r.recipients, MAX_RECIPIENTS + 5).flatMap((p) => person(p, true)),
    changedBy: str(r.changedBy, 121), changedOn: iso(r.changedOn),
  };
}

function person(p: Record<string, unknown>, withLock: boolean): { key: string; name: string; email: string; locked: boolean }[] {
  const key = typeof p.key === "string" && STAFF_KEY.test(p.key) ? p.key : null;
  const email = typeof p.email === "string" && EMAIL.test(p.email) ? p.email : null;
  if (!key || !email) return [];
  return [{ key, name: str(p.name, 121) ?? key, email, locked: withLock && p.locked === true }];
}

export function shapeSettings(raw: unknown): AlertSettings {
  const o = obj(raw) ?? {};
  return {
    asOf: iso(o.asOf),
    alerts: list(o.alerts, 40).flatMap((r) => (shapeAlertRow(r) ? [shapeAlertRow(r)!] : [])),
    reports: list(o.reports, 20).flatMap((r) => (shapeReportRow(r) ? [shapeReportRow(r)!] : [])),
    staff: list(o.staff, 500).flatMap((s) => (id(s.id) && str(s.name, 121) ? [{ id: id(s.id)!, name: str(s.name, 121)! }] : [])),
    addressBook: list(o.addressBook, 100).flatMap((p) => person(p, false).map(({ key, name, email }) => ({ key, name, email }))),
  };
}

// ── input checks ─────────────────────────────────────────────────────────────

/** A list of alert keys, or null when it isn't one. */
export function keysFrom(b: Record<string, unknown> | null): string[] | null {
  if (!b || Object.keys(b).length !== 1 || !Array.isArray(b.keys)) return null;
  const k = b.keys as unknown[];
  if (k.length < 1 || k.length > MAX_KEYS || !k.every(isAlertKey)) return null;
  return [...new Set(k as string[])];
}

const strings = (x: unknown, max: number, re: RegExp): string[] | null =>
  (x === undefined ? [] : Array.isArray(x) && x.length <= max && x.every((s) => typeof s === "string" && re.test(s)) ? [...new Set(x as string[])] : null);

/** One setting change, exactly as the settings page sends it; anything else is refused. */
export function saveFrom(b: Record<string, unknown> | null): AlertSave | null {
  if (!b || typeof b.active !== "boolean") return null;
  if (b.kind === "alert") {
    const allowed = new Set(["kind", "key", "active", "audience", "people", "chat"]);
    if (!Object.keys(b).every((k) => allowed.has(k)) || !isAlertKind(b.key)) return null;
    if (b.audience !== "everyone" && b.audience !== "chosen") return null;
    const people = strings(b.people, MAX_PEOPLE, ID);
    const c = b.chat === undefined || b.chat === null ? null : (CHAT_CHOICES as readonly unknown[]).includes(b.chat) ? (b.chat as ChatChoice) : undefined;
    if (!people || c === undefined) return null;
    return { kind: "alert", key: b.key, active: b.active, audience: b.audience, people, chat: c };
  }
  if (b.kind === "report") {
    const allowed = new Set(["kind", "key", "active", "hidden", "recipients"]);
    if (!Object.keys(b).every((k) => allowed.has(k)) || !isReportKey(b.key)) return null;
    const hidden = strings(b.hidden, MAX_SECTIONS, SECTION_KEY), recipients = strings(b.recipients, MAX_RECIPIENTS, STAFF_KEY);
    if (!hidden || !recipients) return null;
    return { kind: "report", key: b.key, active: b.active, hidden, recipients };
  }
  return null;
}

// ── routes ───────────────────────────────────────────────────────────────────

const mock = (c: C) => useMock(c.env, c.req.url);
const sf = <T,>(c: C, method: "GET" | "POST", path: string, body?: unknown) => apex<T>(c.env, c.get("session"), method, path, undefined, body, BASE);
const noQuery = (c: C) => new URL(c.req.url).search === "";

/** This person's alerts: each thing the daily report emails list, newest first, until they mark it done. */
alerts.get("/", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeFeed(mock(c) ? mockAlerts(mockMyTrack(c.env).track) : await sf(c, "GET", "/feed")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

for (const what of ["done", "undone"] as const) {
  alerts.post(`/${what}`, requireAppWrite, async (c) => {
    const keys = keysFrom(await jsonObject(c));
    if (!keys) return c.json({ error: "bad_request" }, 400);
    try {
      if (mock(c)) return c.json({ ok: true, done: mockMarkAlerts(keys, what === "done") });
      const r = obj(await sf(c, "POST", `/${what}`, { keys })) ?? {};
      return c.json({ ok: true, done: int(r.done, 0, 100000) ?? 0 });
    } catch (e) {
      return handleSfError(c, e);
    }
  });
}

/** The Alerts and reports page. Super admins only (Salesforce answers 403 to anyone else). */
alerts.get("/settings", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeSettings(mock(c) ? mockAlertSettings() : await sf(c, "GET", "/settings")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

alerts.post("/settings", requireAppWrite, async (c) => {
  const save = saveFrom(await jsonObject(c));
  if (!save) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const what = `${save.kind} ${save.key}: ${save.active ? "on" : "off"}`;
  const log = (outcome: "ok" | "denied" | "error", detail: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "alerts.settings", outcome, detail });
  try {
    const raw = mock(c) ? mockAlertSave(save) : await sf(c, "POST", "/settings", save);
    if (typeof raw === "string") {
      await log("denied", `${what} (${raw})`);
      return c.json({ error: raw, message: SETTING_ERRORS[raw] ?? SETTING_ERRORS.bad_request }, 400);
    }
    await log("ok", what);
    return c.json(shapeSettings(raw));
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "bad_request") {
      const code = e.apexCode && e.apexCode in SETTING_ERRORS ? e.apexCode : "bad_request";
      await log("denied", `${what} (${code})`);
      return c.json({ error: code, message: SETTING_ERRORS[code] }, 400);
    }
    if (e instanceof SalesforceError && e.code === "forbidden") await log("denied", what);
    return handleSfError(c, e);
  }
});
