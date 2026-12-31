// Outreach volunteers (Seth, Dec 31 2026): what the volunteer's page (worker/member-outreach.ts) and the staff pages
// (worker/outreach-volunteers.ts) share. Every form is checked here before Salesforce sees it, and every answer is put together field by
// field. The rules themselves are the Apex class WCF_OutreachVolunteers.

import { list, obj, unreadable } from "./fitness-data";
import { isId } from "./forum-refs";
import { todayEt } from "./member-data";
import { details, line, ymd } from "./member-events";
import {
  OUTREACH_HOW, OUTREACH_KINDS, OUTREACH_MAX, OUTREACH_RESULTS, dayOk, dueOk,
  type OutreachCount, type OutreachEntry, type OutreachInput, type OutreachTotals, type TaskInput,
} from "../src/lib/volunteer-outreach";

const keyIn = <K extends string>(all: readonly { key: K }[], x: unknown): K | null => all.find((o) => o.key === x)?.key ?? null;
export const nothing = (x: unknown): boolean => x === undefined || x === null || (typeof x === "string" && !x.trim());
/** Text someone typed: null when there is none, false when it isn't text or is too long. */
export function typed(x: unknown, max: number, lines = false): string | null | false {
  if (nothing(x)) return null;
  if (typeof x !== "string" || x.length > max) return false;
  return (lines ? details(x, max) : line(x, max)) || null;
}
export const dueFrom = (x: unknown): string | null | false => (nothing(x) ? null : dueOk(x, todayEt()) ? x : false);

/** One record as the form sends it, or null. */
export function cleanEntry(b: Record<string, unknown>): OutreachInput | null {
  const how = keyIn(OUTREACH_HOW, b.how), kind = keyIn(OUTREACH_KINDS, b.kind), result = keyIn(OUTREACH_RESULTS, b.result);
  const who = typed(b.who, OUTREACH_MAX.who), notes = typed(b.notes, OUTREACH_MAX.notes, true), reach = typed(b.reach, OUTREACH_MAX.reach), people = b.people ?? null;
  if (!how || !kind || !result || !who || notes === false || reach === false || !dayOk(b.day, todayEt()) || typeof b.wants !== "boolean" || b.wants !== (reach !== null)) return null;
  if (people !== null && !(Number.isInteger(people) && (people as number) >= 1 && (people as number) <= OUTREACH_MAX.people)) return null;
  return { day: b.day, how, kind, who, people: people as number | null, result, notes, wants: b.wants, reach };
}
export function cleanTask(b: Record<string, unknown>): TaskInput | null {
  const title = typed(b.title, OUTREACH_MAX.title), more = typed(b.details, OUTREACH_MAX.details, true), due = dueFrom(b.due);
  return title && more !== false && due !== false ? { title, details: more, due } : null;
}

export const whole = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const counted = (x: unknown): OutreachCount => { const o = obj(x); return { records: whole(o.records), people: whole(o.people) }; };
export const shapeTotals = (x: unknown): OutreachTotals => { const o = obj(x); return { month: counted(o.month), year: counted(o.year) }; };

export function shapeEntry(o: Record<string, unknown>): { id: string; entry: OutreachEntry } | null {
  const how = keyIn(OUTREACH_HOW, o.how), kind = keyIn(OUTREACH_KINDS, o.kind), result = keyIn(OUTREACH_RESULTS, o.result), day = ymd(o.day), who = line(o.who, OUTREACH_MAX.who);
  if (!isId(o.id) || !how || !kind || !result || !day || !who) return null;
  return {
    id: o.id,
    entry: {
      day, how, kind, who, people: whole(o.people) || null, result, notes: details(o.notes, OUTREACH_MAX.notes), wants: o.wants === true, reach: line(o.reach, OUTREACH_MAX.reach) || null,
      handledOn: ymd(o.handledOn), task: line(o.task, OUTREACH_MAX.title) || null, inquiry: o.inquiry === true,
    },
  };
}
export interface RawTask { id: string; title: string; details: string | null; due: string | null; fromWcf: boolean; since: string | null }
export function shapeTask(o: Record<string, unknown>): RawTask | null {
  const title = line(o.title, OUTREACH_MAX.title);
  return isId(o.id) && title ? { id: o.id, title, details: details(o.details, OUTREACH_MAX.details), due: ymd(o.due), fromWcf: o.fromWcf === true, since: ymd(o.since) } : null;
}
export interface RawDone { id: string; title: string; fromWcf: boolean; inquiry: boolean; doneOn: string; note: string | null }
export function shapeDone(o: Record<string, unknown>): RawDone | null {
  const title = line(o.title, OUTREACH_MAX.title), doneOn = ymd(o.doneOn);
  return isId(o.id) && title && doneOn ? { id: o.id, title, fromWcf: o.fromWcf === true, inquiry: o.inquiry === true, doneOn, note: details(o.note, OUTREACH_MAX.note) } : null;
}
/** The lists every answer about one volunteer carries. */
export function shapeLists(raw: Record<string, unknown>) {
  if (![raw.tasks, raw.done, raw.entries].every(Array.isArray)) throw unreadable("the outreach");
  return { tasks: list(raw.tasks, 200), done: list(raw.done, 60).flatMap((x) => shapeDone(x) ?? []), moreDone: whole(raw.moreDone), entries: list(raw.entries, 200), moreEntries: whole(raw.moreEntries), totals: shapeTotals(raw.totals) };
}
