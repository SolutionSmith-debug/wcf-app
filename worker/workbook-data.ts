// What both sides of the workbook in the lessons share: its switch, and reading a lesson, a slide, a cue and WCF's reading out of an answer.

import { useMock } from "./data";
import { line, list, obj } from "./donor-data";
import type { Env } from "./types";
import { LESSON_KEY } from "../src/lib/checkin";
import { readParts, slugOf } from "../src/lib/plain-text";
import { WORKBOOK_MAX, isBranch, isLesson, isSide, type Reading, type Side, type WorkbookCue } from "../src/lib/workbook";

/**
 * Off = nobody can write in a lesson: the boxes aren't shown, and the member routes answer 503. Set MEMBER_WORKBOOK to "1"
 * only once WCF_Workbook, WCF_MemberWorkbook, WCF_AppWorkbook and their objects are in that org. Staff can write prompts
 * before then. Always on with sample data on localhost.
 */
export const workbookOpen = (env: Env, url: string): boolean => useMock(env, url) || env.MEMBER_WORKBOOK === "1";

export function lessonIn(o: Record<string, unknown>): { side: Side; n: number } | null {
  return isSide(o.side) && isLesson(o.side, o.n) ? { side: o.side, n: o.n } : null;
}
/** One service branch cue. A week that isn't one reads as the branch's full list. */
export function cueIn(x: unknown): WorkbookCue | null {
  const o = obj(x), cue = line(o.cue, WORKBOOK_MAX.cue), meaning = line(o.meaning, WORKBOOK_MAX.meaning);
  return isBranch(o.branch) && cue && meaning ? { branch: o.branch, week: isLesson("class", o.week) ? o.week : null, cue, meaning, use: line(o.use, WORKBOOK_MAX.use), goesWith: line(o.goesWith, WORKBOOK_MAX.goesWith) } : null;
}
export function slideIn(x: unknown): { n: number; title: string } | null {
  const o = obj(x);
  return typeof o.n === "number" && Number.isInteger(o.n) && o.n >= 1 && o.n <= 200 ? { n: o.n, title: line(o.title, WORKBOOK_MAX.slide) ?? "" } : null;
}
/** As a question names the lesson it stands under (WCF_Workbook_Prompt__c.Lesson__c): a short lesson from the Check-in page by its name, a part of the reading by its own title. */
export const lessonValue = (name: string): string => `lesson.${name}`;
type Named = Reading & { value: string };
/** One whose words can't be read is left out. Two with one title in the same week get different names, so each has its own address. */
function readAll(x: unknown): Named[] {
  const used = new Set<string>();
  return list(x, 300).flatMap((o): Named[] => {
    const title = line(o.title, WORKBOOK_MAX.title), parts = typeof o.body === "string" ? readParts(o.body.slice(0, WORKBOOK_MAX.body)) : [];
    if (!title || !parts.length) return [];
    const short = typeof o.lesson === "string" && LESSON_KEY.test(o.lesson) ? o.lesson : null;
    const week = isLesson("class", o.week) ? o.week : null, name = short ?? slugOf(title);
    let key = name;
    for (let i = 2; used.has(`${week}/${key}`); i++) key = `${name}-${i}`;
    used.add(`${week}/${key}`);
    return [{ key, week, title, when: line(o.when, WORKBOOK_MAX.when), parts, value: short ? lessonValue(short) : title }];
  });
}
/** What there is to read. */
export const readingIn = (x: unknown): Reading[] => readAll(x).map(({ value: _value, ...r }) => r);
/**
 * Which lesson of a week something stands under, as the key the page knows that lesson by. named: a question, by the value WCF chose for it.
 * titled: a note, by the title its lesson had when it was written. Null = nothing that members see in that week has that name, so it stands
 * with the guided reflections or the notes. The value itself never leaves the Worker on the member side.
 */
export function lessonKeys(x: unknown): { named: (week: unknown, value: unknown) => string | null; titled: (week: unknown, title: unknown) => string | null } {
  const named = new Map<string, string>(), titled = new Map<string, string>();
  for (const r of readAll(x)) {
    if (r.week === null) continue;
    // The first of two with one name, as on the page.
    if (!named.has(`${r.week}\n${r.value}`)) named.set(`${r.week}\n${r.value}`, r.key);
    if (!titled.has(`${r.week}\n${r.title}`)) titled.set(`${r.week}\n${r.title}`, r.key);
  }
  const find = (from: Map<string, string>) => (week: unknown, name: unknown): string | null => {
    const v = line(name, WORKBOOK_MAX.title);
    return v && isLesson("class", week) ? from.get(`${week}\n${v}`) ?? null : null;
  };
  return { named: find(named), titled: find(titled) };
}
