// What both sides of the workbook in the lessons share: its switch, and reading a lesson and a slide out of an answer.

import { useMock } from "./data";
import { line, obj } from "./donor-data";
import type { Env } from "./types";
import { WORKBOOK_MAX, isLesson, isSide, type Side } from "../src/lib/workbook";

/**
 * Off = nobody can write in a lesson: the boxes aren't shown, and the member routes answer 503. Set MEMBER_WORKBOOK to "1"
 * only once WCF_Workbook, WCF_MemberWorkbook, WCF_AppWorkbook and their objects are in that org. Staff can write prompts
 * before then. Always on with sample data on localhost.
 */
export const workbookOpen = (env: Env, url: string): boolean => useMock(env, url) || env.MEMBER_WORKBOOK === "1";

export function lessonIn(o: Record<string, unknown>): { side: Side; n: number } | null {
  return isSide(o.side) && isLesson(o.side, o.n) ? { side: o.side, n: o.n } : null;
}
export function slideIn(x: unknown): { n: number; title: string } | null {
  const o = obj(x);
  return typeof o.n === "number" && Number.isInteger(o.n) && o.n >= 1 && o.n <= 200 ? { n: o.n, title: line(o.title, WORKBOOK_MAX.slide) ?? "" } : null;
}
