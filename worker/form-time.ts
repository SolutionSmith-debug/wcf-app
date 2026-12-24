// How long people take on the check-ins and the service dog application (Seth and A.J., Dec 23 2026: "Are we finding people
// just blowing through?"). The member privacy notice says WCF records it.
//
//   POST /api/member/form-time  {form, parts: {<part>: seconds}, done}: the member's page adds the seconds spent since it last sent
//   GET  /api/form-time         staff: the usual time on each form and part, and who went through one very fast
//
// Member side: the Contact comes only from the session, and what is kept is seconds and part names, never an answer. A lost
// send is never an error the member sees. Staff side: as the signed-in staff member through WCF_AppFormTime (the Class
// staff role; canine operations sees the application). Nothing is worked out for fewer than 5 people. Never an agent tool.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, sfAnswer } from "./guard";
import { noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, servicePost } from "./member-data";
import { line, list, sampleDay, ymd } from "./member-events";
import { programOnly } from "./member-me";
import { slowDown, type Limit } from "./member-store";
import { idIn } from "./next-class";
import { apex } from "./salesforce";
import type { Env, MemberVars, Vars } from "./types";
import { SCALES, isWave } from "../src/lib/checkin";
import type { FormTimes } from "../src/lib/class-plan";
import { DOG_FORM, MAX_FORM_PARTS, MAX_SEND_SECONDS, PART, type FormTimeSend } from "../src/lib/form-time";

// ── the member's page ────────────────────────────────────────────────────────

/** A send every page turn and when they leave: plenty for several sittings. */
const LIMIT: Limit = { free: 400, capS: 300 };

export function cleanFormTime(b: Record<string, unknown> | null): FormTimeSend | null {
  if (!b || Object.keys(b).sort().join() !== "done,form,parts" || typeof b.done !== "boolean" || (b.form !== DOG_FORM && !isWave(b.form))) return null;
  if (!b.parts || typeof b.parts !== "object" || Array.isArray(b.parts)) return null;
  const parts = Object.entries(b.parts as Record<string, unknown>);
  if (parts.length > MAX_FORM_PARTS || !parts.every(([k, v]) => PART.test(k) && typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_SEND_SECONDS)) return null;
  return { form: b.form as string, parts: Object.fromEntries(parts) as Record<string, number>, done: b.done };
}

export const formTimeMember = new Hono<{ Bindings: Env; Variables: MemberVars }>();
formTimeMember.post("/", requireMember, noInput, requireAppWrite, async (c) => {
  const v = cleanFormTime(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  // Like the forms themselves: a check-in is for people in a program, and anyone with an account may apply.
  if (v.form !== DOG_FORM) {
    const no = await programOnly(c, async () => undefined);
    if (no) return no;
  }
  const m = c.get("member");
  if (useMock(c.env, c.req.url)) return c.json({ ok: true });
  const w = await slowDown(c.env, "form-time", m.memberId, LIMIT);
  if (w) return wait(c, w);
  try {
    mustBeFor(await servicePost(c.env, "/form-time/add", { contact: m.contactId, ...v }), m.contactId);
    return c.json({ ok: true });
  } catch (e) {
    if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
    console.error("form_time_failed", sfAnswer(e).error);
    return c.json({ error: "salesforce_unavailable" }, 502);
  }
});

// ── staff ────────────────────────────────────────────────────────────────────

const seconds = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 86_400 ? x : null);
export function shapeFormTimes(raw: unknown): FormTimes {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    asOf: line(o.asOf, 40),
    forms: list(o.forms).slice(0, 30).flatMap((f) => {
      const form = line(f.form, 40), people = seconds(f.people);
      if (!form) return [];
      const enough = people !== null && people >= 5;
      return [{
        form, people: enough ? people : null, usual: enough ? seconds(f.usual) : null,
        parts: enough ? list(f.parts).slice(0, MAX_FORM_PARTS).flatMap((p) => { const usual = seconds(p.usual); return typeof p.key === "string" && PART.test(p.key) && usual !== null ? [{ key: p.key, usual }] : []; }) : [],
        quick: enough ? list(f.quick).slice(0, 50).flatMap((p) => { const s = seconds(p.seconds); return idIn(p.personId, true) && s !== null ? [{ personId: p.personId, name: line(p.name, 120) || "Name not shared", seconds: s, on: ymd(p.on) }] : []; }) : [],
      }];
    }),
  };
}

export const formTimeStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
formTimeStaff.get("/", requireSession, async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeFormTimes(useMock(c.env, c.req.url) ? sampleTimes() : await apex<unknown>(c.env, c.get("session"), "GET", "/form-time/all")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

function sampleTimes(): unknown {
  const each: Record<string, number> = { pcl5: 190, who5: 45, cdrisc: 80, cope: 230, ders: 150, mspss: 95, gad7: 55 };
  const scales = SCALES.map((s) => ({ key: s.key, usual: each[s.key] }));
  return {
    asOf: new Date().toISOString(),
    forms: [
      { form: "Baseline", people: 34, usual: 1140, parts: [{ key: "consent", usual: 125 }, { key: "about", usual: 70 }, ...scales, { key: "review", usual: 40 }],
        quick: [{ personId: "003SAMPLE0000005", name: "Tom Okafor", seconds: 205, on: sampleDay(-12) }, { personId: "003SAMPLE0000003", name: "Marcus Bell", seconds: 318, on: sampleDay(-20) }] },
      { form: "30-Day", people: 11, usual: 790, parts: [...scales.map((s) => ({ ...s, usual: Math.round(s.usual * 0.85) })), { key: "review", usual: 30 }], quick: [] },
      { form: "60-Day", people: null, usual: null, parts: [], quick: [] },
      { form: DOG_FORM, people: 9, usual: 2950, parts: [], quick: [] },
    ],
  };
}
