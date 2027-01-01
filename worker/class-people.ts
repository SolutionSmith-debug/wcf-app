// The class dashboard: the people in a Resiliency class, for whoever runs it (/api/class-people; Seth and A.J., Dec 28 2026).
//
//   GET /?cohort=      a class that is planned or running (the one that meets next, if none is named) and a line on each person
//   GET /person/:id    one of them: class nights, what they asked and wrote in the workbook, class notes
//   GET /intake/:id    that person's newest intake: totals and categories only
//   GET /checkins/:id  every check-in they have done, totals and categories
//   GET /answers/:id   what they answered on their newest intake
//
// :id is the person's place in the class, never a Contact. Runs as the signed-in staff member through WCF_AppClassPeople, which
// alone decides who may see what: scores are for the Class facilitator and Resiliency tracks and the approved score viewer; contact
// details, the intake's answers and where a high-risk follow-up stands are for those two tracks only (Seth, Dec 28 2026). Never someone's own record.
// Each look at a person, at scores and at answers goes in the activity log: whose record and how it went, never a
// score, an answer or a word anyone wrote. Read only. Never an agent tool, no export.

import { Hono } from "hono";
import { cleanScores, useMock } from "./data";
import { handleSfError, requireSession, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { idIn } from "./next-class";
import { sampleAnswers, sampleCheckins, samplePeople, samplePerson, sampleIntake } from "./class-people-sample";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { PART_KEYS } from "../src/lib/class-people";
import type { AnsweredPart, AskedQuestion, ClassContact, IntakeAnswers, RiskFollowUp, ClassPeople, ClassPerson, ClassPersonPage, ClassWeek, StaffNote, WrittenEntry } from "../src/lib/class-people";
import { CELL_STATES } from "../src/lib/attendance-types";
import { CLASS_NOTE_MAX } from "../src/lib/class-plan";
import { ENTRY_KINDS, WORKBOOK_MAX } from "../src/lib/workbook";
import type { ScoresData } from "../src/lib/types";

export const classPeople = new Hono<{ Bindings: Env; Variables: Vars }>();
classPeople.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const same = (a: unknown, b: string): boolean => idIn(a, true) && a.slice(0, 15) === b.slice(0, 15);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e5 ? x : 0);
const countOrNull = (x: unknown): number | null => (typeof x === "number" ? count(x) : null);
const names = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 5).map((v) => line(v, 120)).filter(Boolean) : []);
const klass = (x: unknown) => { const k = obj(x); return idIn(k.id, true) ? { id: k.id, name: line(k.name, 80) } : null; };
const oneOf = <T extends string>(all: readonly T[], x: unknown): T | null => (all as readonly unknown[]).includes(x) ? (x as T) : null;

// ── shaping what comes back, field by field ──────────────────────────────────

const shapeLine = (p: Record<string, unknown>): ClassPerson[] => {
  if (!idIn(p.id, true)) return [];
  const own = p.own === true, blank = { team: null, buddies: [], attended: null, madeUp: null, missed: null, intakeOn: null, asked: 0, waiting: 0, wrote: 0, notes: 0, highRisk: false };
  // Nothing about the staff member's own row, whatever Salesforce sent.
  return [{ id: p.id, name: line(p.name, 120) || "Name not shared", own, ...(own ? blank : {
    team: line(p.team, 40) || null, buddies: names(p.buddies), attended: countOrNull(p.attended), madeUp: countOrNull(p.madeUp), missed: countOrNull(p.missed),
    intakeOn: ymd(p.intakeOn), asked: count(p.asked), waiting: count(p.waiting), wrote: count(p.wrote), notes: count(p.notes), highRisk: p.highRisk === true,
  }) }];
};
export function shapePeople(raw: unknown, asked: string | null): ClassPeople {
  const o = obj(raw), cohort = klass(o.cohort);
  if (asked && !same(cohort?.id, asked)) throw new SalesforceError("upstream", "class people answer did not match");
  return { asOf: line(o.asOf, 40), classes: list(o.classes).slice(0, 20).flatMap((k) => klass(k) ?? []), cohort, people: list(o.people).slice(0, 200).flatMap(shapeLine), attendance: o.attendance === true, scores: o.scores === true };
}

const contact = (x: unknown): ClassContact | null => {
  if (!x) return null;
  const o = obj(x);
  return { phone: line(o.phone, 40) || null, email: line(o.email, 120) || null, stop: o.stop === true, noEmail: o.noEmail === true, noCalls: o.noCalls === true };
};
const followUp = (o: Record<string, unknown>): RiskFollowUp[] => (idIn(o.id, true)
  ? [{ id: o.id, status: line(o.status, 40), open: o.open === true, openedOn: ymd(o.openedOn), updatedOn: ymd(o.updatedOn), with: line(o.with, 80) || null }] : []);

export function shapePerson(raw: unknown, asked: string): ClassPersonPage {
  const o = obj(raw), cohort = klass(o.cohort);
  if (!same(o.id, asked) || !cohort) throw new SalesforceError("upstream", "class person answer did not match");
  const base = (e: Record<string, unknown>) => ({ id: e.id as string, n: count(e.n), title: line(e.title, 120) || null, text: details(e.text, WORKBOOK_MAX.text) ?? "", on: ymd(e.on) });
  const rows = (x: unknown, max: number) => list(x).slice(0, max).filter((e) => idIn(e.id, true));
  return {
    asOf: line(o.asOf, 40), id: asked, name: line(o.name, 120) || "Name not shared", team: line(o.team, 40) || null, buddies: names(o.buddies), cohort,
    weeks: Array.isArray(o.weeks) ? list(o.weeks).slice(0, 7).flatMap((w): ClassWeek[] => {
      const state = oneOf(CELL_STATES, w.state), week = count(w.week);
      return state && week >= 1 && week <= 7 ? [{ week, state, makeup: oneOf(["done", "open", "closed"] as const, w.makeup) }] : [];
    }) : null,
    intakeOn: ymd(o.intakeOn), scores: o.scores === true, answers: o.answers === true, contact: contact(o.contact),
    followUps: Array.isArray(o.followUps) ? list(o.followUps).slice(0, 20).flatMap(followUp) : null,
    questions: rows(o.questions, 300).map((e): AskedQuestion => ({ ...base(e), answered: e.answered === true, answer: details(e.answer, WORKBOOK_MAX.answer) })),
    written: rows(o.written, 300).flatMap((e): WrittenEntry[] => {
      const kind = oneOf(ENTRY_KINDS, e.kind);
      return kind && kind !== "Question" ? [{ ...base(e), kind, topic: line(e.topic, 60) || null, asked: details(e.asked, WORKBOOK_MAX.prompt) }] : [];
    }),
    more: o.more === true,
    notes: rows(o.notes, 100).map((n): StaffNote => ({ id: n.id as string, tookPart: line(n.tookPart, 80) || null, text: details(n.text, CLASS_NOTE_MAX), by: line(n.by, 80) || null, on: ymd(n.on), from: line(n.from, 80) || null })),
  };
}

/** Every check-in someone has done: totals and categories. */
export function shapeCheckins(raw: unknown, asked: string): ScoresData {
  const o = obj(raw), person = obj(o.person);
  if (!same(o.id, asked) || !idIn(person.id, true)) throw new SalesforceError("upstream", "intake for another record");
  return cleanScores(raw, person.id);
}
/** One person's intake: the newest starting check-in and nothing after it, whatever Salesforce sent. */
export function shapeIntake(raw: unknown, asked: string): ScoresData {
  const d = shapeCheckins(raw, asked);
  return { ...d, rows: d.rows.filter((r) => r.wave === "Baseline").slice(0, 1) };
}
/** What they answered. The record it belongs to stays here, for the activity log. */
export function shapeAnswers(raw: unknown, asked: string): { of: string; body: IntakeAnswers } {
  const o = obj(raw), who = obj(o.person);
  if (!same(o.id, asked) || !idIn(who.id, true)) throw new SalesforceError("upstream", "answers for another record");
  const parts = list(o.parts).slice(0, PART_KEYS.length).flatMap((p): AnsweredPart[] => {
    const key = oneOf(PART_KEYS, p.key);
    return key ? [{ key, title: line(p.title, 120) || null, ask: details(p.ask, 1000), items: list(p.items).slice(0, 40).map((i) => ({
      n: count(i.n), text: details(i.text, 500), value: countOrNull(i.value), label: line(i.label, 120) || null,
    })) }] : [];
  });
  return { of: who.id, body: { asOf: line(o.asOf, 40), name: line(who.name, 120) || "Name not shared", parts } };
}

// ── the routes ───────────────────────────────────────────────────────────────

const sf = (c: C, path: string, query?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", `/class-people${path}`, query);

classPeople.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("cohort");
  if ([...q.keys()].some((k) => k !== "cohort") || q.getAll("cohort").length > 1 || (id !== null && !idIn(id, mock(c)))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapePeople(mock(c) ? samplePeople(id) : await sf(c, "/class", id ? { id } : undefined), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Opens one person's page or scores, and writes down whose and how it went. No query string at all, so there is no other form of either. */
async function look(c: C, action: "class_people.view" | "class_intake.view" | "class_checkins.view" | "class_answers.view", go: (id: string) => Promise<{ of: unknown; body: unknown }>): Promise<Response> {
  const id = c.req.param("id") ?? "", s = c.get("session");
  if (!idIn(id, mock(c)) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const log = (outcome: "ok" | "denied" | "error", record: string, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: record, outcome, detail });
  try {
    const { of, body } = await go(id);
    await log("ok", idIn(of, true) ? of : id);
    return c.json(body as object);
  } catch (e) {
    const no = e instanceof SalesforceError && e.code === "forbidden";
    await log(no ? "denied" : "error", id, e instanceof SalesforceError ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error");
    return handleSfError(c, e);
  }
}
classPeople.get("/person/:id", (c) => look(c, "class_people.view", async (id) => {
  const raw = mock(c) ? samplePerson(id) : await sf(c, "/person", { id });
  return { of: obj(raw).personId, body: shapePerson(raw, id) };
}));
classPeople.get("/intake/:id", (c) => look(c, "class_intake.view", async (id) => {
  const body = shapeIntake(mock(c) ? sampleIntake(id) : await sf(c, "/intake", { id }), id);
  return { of: body.person.id, body };
}));
classPeople.get("/checkins/:id", (c) => look(c, "class_checkins.view", async (id) => {
  const body = shapeCheckins(mock(c) ? sampleCheckins(id) : await sf(c, "/checkins", { id }), id);
  return { of: body.person.id, body };
}));
classPeople.get("/answers/:id", (c) => look(c, "class_answers.view", async (id) => shapeAnswers(mock(c) ? sampleAnswers(id) : await sf(c, "/answers", { id }), id)));
