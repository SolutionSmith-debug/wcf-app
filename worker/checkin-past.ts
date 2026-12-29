// Past check-ins on the member's Check-in page (Seth, Dec 29 2026): the results letter WCF emailed them for each one, and a
// short lesson on each thing the course teaches, which each area of a letter links to.
//
//   GET /api/member/checkin/past
//
// The letter is the person's own, word for word, and nothing else about a result comes with it. It is read as plain text: the
// only marks understood are a heading on its own line and a list, so nothing in it can become a link or a tag. The last part,
// "What happens next", is left out: it says who will call within days of that check-in, and those days are over.
// The lessons are WCF's course material, so their words are in Salesforce only (WCF_Form_Text__c, keys lesson.<name>.…).

import { mockPast } from "./checkin-mock";
import { ownCheckin } from "./checkin-data";
import { AREAS } from "./postclass";
import type { Env } from "./types";
import { LESSON_KEY, isWave, waveLabel, type CourseLesson, type PastCheckins, type TextBlock, type TextPart } from "../src/lib/checkin";

const MAX_LETTER = 30_000, MAX_LESSON = 8_000;
const rows = (x: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []) as Record<string, unknown>[];
const ymd = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

/** Lines without control characters, and without the ** and __ that made words bold in the email. */
const lines = (x: string): string[] => x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").split("\n").map((l) => l.trim());
const plain = (l: string): string => l.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
const BULLET = /^(?:[-•]|\*(?!\*))\s+/;

/** Paragraphs and lists. A blank line ends either one. */
export function blocks(x: string[]): TextBlock[] {
  const out: TextBlock[] = [];
  let open: TextBlock | null = null;
  for (const l of x) {
    const t = plain(l.replace(BULLET, ""));
    if (!t) { open = null; continue; }
    if (BULLET.test(l)) {
      if (open && "list" in open) open.list.push(t);
      else out.push((open = { list: [t] }));
    } else if (open && "p" in open) open.p += ` ${t}`;
    else out.push((open = { p: t }));
  }
  return out;
}

/** A heading: a whole line in bold, or one that starts with #. */
function heading(l: string): string | null {
  const m = /^#{1,4}\s+(.+)$/.exec(l) ?? /^\*\*([^*]+)\*\*:?$/.exec(l);
  const t = m ? plain(m[1]).replace(/:$/, "") : "";
  return t && t.length <= 80 ? t : null;
}
const NEXT = /^what happens next\b/i;

/** Text split at its headings. A heading with nothing under it is left out. */
function parts(text: string): TextPart[] {
  const out: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  for (const l of lines(text)) {
    const h = heading(l);
    if (h) out.push({ title: h, lines: [] });
    else out[out.length - 1].lines.push(l);
  }
  return out.map((p) => ({ title: p.title, area: AREAS.find((a) => a.toLowerCase() === p.title?.toLowerCase()) ?? null, blocks: blocks(p.lines) })).filter((p) => p.blocks.length > 0);
}

export function letterParts(text: string): { parts: TextPart[]; shortened: boolean } {
  const all = parts(text.slice(0, MAX_LETTER)), kept = all.filter((p) => !p.title || !NEXT.test(p.title));
  return { parts: kept, shortened: kept.length < all.length };
}

/** One lesson, or nothing when a part of it isn't right: never one shown half-worded. */
function lesson(r: Record<string, unknown>): CourseLesson[] {
  const { key, title, body } = r;
  const week = typeof r.week === "string" && /^[1-7]$/.test(r.week.trim()) ? Number(r.week) : 0;
  if (typeof key !== "string" || !LESSON_KEY.test(key) || !week || typeof title !== "string" || typeof body !== "string" || typeof r.areas !== "string") return [];
  const named = r.areas.split(",").map((a) => a.trim());
  const name = plain(title).slice(0, 100), text = parts(body.slice(0, MAX_LESSON));
  return name && text.length > 0 ? [{ key, title: name, week, areas: AREAS.filter((a) => named.includes(a)), parts: text }] : [];
}

/** Field by field: which check-in, its day and its letter. Nothing else Salesforce might send gets through. */
export function shapePast(raw: Record<string, unknown>): PastCheckins {
  return {
    checkins: rows(raw.letters, 24).flatMap((r) => {
      if (!isWave(r.wave)) return [];
      const l = typeof r.text === "string" ? letterParts(r.text) : null;
      const has = l !== null && l.parts.length > 0;
      return [{ label: waveLabel(r.wave), on: ymd(r.on), parts: has ? l.parts : null, shortened: has && l.shortened }];
    }),
    lessons: rows(raw.lessons, 60).flatMap(lesson).sort((a, b) => a.week - b.week || a.title.localeCompare(b.title)),
  };
}

export async function pastCheckins(env: Env, contactId: string, mock: boolean): Promise<PastCheckins> {
  return shapePast(mock ? mockPast(contactId) : await ownCheckin(env, "/past", contactId));
}
