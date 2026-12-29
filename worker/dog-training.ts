// One dog's training record for staff (GET /api/dogs/:id/training, dogs.ts): Salesforce's answer shaped field by field, and an
// invented one for localhost. Staff see every result, not only the passes a handler's own PDF lists. Never an evaluator's name,
// a score or a summary: those stay in Salesforce, one press away.

import { etToday } from "./handler-data";
import { isSampleId, isSfId } from "./guard";
import { oneLine } from "./labs-in";
import { SAMPLE_LEVELS } from "./practice-sample";
import { SalesforceError } from "./salesforce";
import { shapeWhere } from "./training-weather";
import { plusDays } from "../src/lib/dog-health";
import type { DogTraining } from "../src/lib/dog-training";
import { NOTE_MAX, isDay } from "../src/lib/handler";
import { MINUTES_MAX, SKILLS_MAX, SKILL_MAX_LEN, isPercent } from "../src/lib/practice";

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown, max: number): Obj[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
/** null when Salesforce left the part out, because this person may not read it. */
const part = <T>(x: unknown, max: number, one: (o: Obj) => T[]): T[] | null => (Array.isArray(x) ? list(x, max).flatMap(one) : null);
const day = (x: unknown): string | null => (isDay(x) ? x : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.round(x) : 0);
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);

export function shapeDogTraining(raw: unknown, instanceUrl: string): DogTraining {
  const o = obj(raw), dogId = idOf(o.dogId), logged = obj(o.logged);
  if (!dogId) throw new SalesforceError("upstream", "no dog in the answer");
  const record = (object: string, id: string) => (isSfId(id) ? new URL(`/lightning/r/${object}/${id}/view`, instanceUrl).href : null);
  return {
    dogId,
    evaluations: part(o.evaluations, 100, (e) => {
      const id = idOf(e.id);
      return id ? [{ id, kind: oneLine(e.kind, 80), test: oneLine(e.test, 120), result: oneLine(e.result, 40), conditions: oneLine(e.conditions, 1000), on: day(e.on), until: day(e.until), url: record("Evaluation__c", id) }] : [];
    }),
    courses: part(o.courses, 200, (t) => {
      const id = idOf(t.id), hours = typeof t.hours === "number" && Number.isFinite(t.hours) && t.hours >= 0 ? t.hours : null;
      return id ? [{ id, kind: oneLine(t.kind, 80), earned: oneLine(t.earned, 255), earnedOn: day(t.earnedOn), until: day(t.until), startedOn: day(t.startedOn), endedOn: day(t.endedOn), hours, url: record("Training_Record__c", id) }] : [];
    }),
    handlers: part(o.handlers, 5, (h) => {
      const personId = idOf(h.personId);
      return personId ? [{
        personId, name: oneLine(h.name, 120) ?? "Handler",
        modules: list(h.modules, 20).flatMap((m) => {
          const title = oneLine(m.title, 200);
          return typeof m.n === "number" && Number.isInteger(m.n) && m.n >= 0 && title ? [{ n: m.n, title, passedOn: day(m.passedOn), signedOn: day(m.signedOn) }] : [];
        }),
      }] : [];
    }),
    levels: list(o.levels, 200).flatMap((l) => {
      const skill = oneLine(l.skill, SKILL_MAX_LEN), on = day(l.on);
      return skill && on && isPercent(l.percent) ? [{ skill, percent: l.percent, on, handlerName: oneLine(l.handlerName, 120) }] : [];
    }).sort((a, b) => b.percent - a.percent || a.skill.localeCompare(b.skill)),
    logged: { sessions: count(logged.sessions), minutes: count(logged.minutes), first: day(logged.first), last: day(logged.last) },
    sessions: list(o.sessions, 300).flatMap((s) => {
      const id = idOf(s.id), on = day(s.on), minutes = count(s.minutes);
      return id && on && minutes && minutes <= MINUTES_MAX ? [{
        id, on, minutes, note: oneLine(s.note, NOTE_MAX), handlerName: oneLine(s.handlerName, 120), where: shapeWhere(s.where),
        skills: (Array.isArray(s.skills) ? s.skills : []).flatMap((k) => oneLine(k, SKILL_MAX_LEN) ?? []).slice(0, SKILLS_MAX),
      }] : [];
    }),
  };
}

/** Localhost only. A dog with a handler has a record; the others show how an empty one reads. */
export function mockDogTraining(dogId: string, handler: { id: string; name: string } | null): Obj {
  const ago = (n: number) => plusDays(etToday(), -n), id = (n: number) => `a0XSAMPLE${String(n).padStart(7, "0")}`;
  if (!handler) return { dogId, evaluations: [], courses: [], handlers: [], levels: [], logged: {}, sessions: [] };
  const by = { handlerName: handler.name };
  const skills = [["Heel", "Settle"], ["Recall", "Leave it"], ["Public places", "Heel"], ["Place", "Stay or wait"]];
  const sessions = Array.from({ length: 16 }, (_, k) => ({
    id: id(9800 + k), on: ago(1 + k * 3), minutes: 15 + (k % 4) * 10, skills: skills[k % 4], ...by,
    note: k === 0 ? "Calm at the hardware store." : k === 1 ? "Came back every time but one, when a squirrel ran past." : null,
    where: k ? null : { time: "14:05", zone: "America/New_York", place: "Near Sampletown, FL", name: "Sample hardware store", weather: { tempF: 72, humidity: 64, dewF: 59, pressure: 30.05, windMph: 8, windFrom: "ESE", sky: "Partly Cloudy", station: "Sample Airport", miles: 3, at: `${ago(1)}T18:53:00.000Z` } },
  }));
  return {
    dogId,
    evaluations: [
      { id: id(9850), kind: "Public Access Test", test: "Sample public access test", result: "Pass", on: ago(130), until: plusDays(etToday(), 235) },
      { id: id(9851), kind: "Public Access Test", test: "Sample public access test", result: "Conditional Pass", conditions: "Sample condition: test again in a busy store.", on: ago(190) },
      { id: id(9852), kind: "Temperament", result: "Pass", on: ago(400) },
    ],
    courses: [
      { id: id(9860), kind: "Task Training", startedOn: ago(300), endedOn: ago(150), hours: 120 },
      { id: id(9861), kind: "Obedience", earned: "Sample obedience certificate", earnedOn: ago(310), startedOn: ago(380), endedOn: ago(310), hours: 42.5 },
    ],
    handlers: [{ personId: handler.id, name: handler.name, modules: [{ n: 0, title: "Safety first (sample)", passedOn: ago(110), signedOn: ago(110) }, { n: 1, title: "Leash and heel (sample)", passedOn: ago(80) }] }],
    levels: SAMPLE_LEVELS.map(([skill, percent, back]) => ({ skill, percent, on: ago(back), ...by })),
    logged: { sessions: sessions.length, minutes: sessions.reduce((n, s) => n + s.minutes, 0), first: sessions[sessions.length - 1].on, last: sessions[0].on },
    sessions,
  };
}
