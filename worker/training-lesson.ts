// A module's lesson: the slides in order, each with its notes, kept as JSON in the module's Lesson__c field in
// Salesforce (salesforce/README.md, "Lessons"). WCF's training text is never in this repo. Rebuilt here piece by
// piece: only the kinds of block below, only plain text, only https links. Anything else in the field is dropped.

import type { Lesson, LessonBlock, LessonLine, LessonStep } from "./training-types";

const MAX_STEPS = 60, MAX_LINES = 20, MAX_BLOCKS = 80, MAX_ITEMS = 40, MAX_ROWS = 40, MAX_CELLS = 6, MAX_TEXT = 6000;

type Raw = Record<string, unknown>;
const list = (x: unknown, max: number): unknown[] => (Array.isArray(x) ? x.slice(0, max) : []);
const objects = (x: unknown, max: number): Raw[] => list(x, max).filter((i): i is Raw => !!i && typeof i === "object" && !Array.isArray(i));
const text = (x: unknown, max = MAX_TEXT): string => (typeof x === "string" ? x.trim().slice(0, max) : "");
const texts = (x: unknown, max: number): string[] => list(x, max).map((i) => text(i)).filter(Boolean);

function httpsUrl(x: unknown): string | null {
  try {
    const u = new URL(text(x, 500));
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

function shapeBlock(b: Raw): LessonBlock | null {
  const t = text(b.t);
  switch (b.k) {
    case "h": return t ? { kind: "h", small: b.l === 4, text: t.slice(0, 200) } : null;
    case "p": case "call": case "care": return t ? { kind: b.k, text: t } : null;
    case "ul": case "ol": {
      const items = texts(b.items, MAX_ITEMS);
      return items.length ? { kind: b.k, items } : null;
    }
    case "table": {
      const head = list(b.head, MAX_CELLS).map((c) => text(c, 200));
      // Every row gets as many cells as there are headings, so a cell can never slide under the wrong one.
      const rows = list(b.rows, MAX_ROWS).filter(Array.isArray).map((r) => head.map((_, i) => text((r as unknown[])[i])));
      return head.length && rows.length ? { kind: "table", head, rows } : null;
    }
    case "held": {
      const title = text(b.title, 200);
      return title ? { kind: "held", title, text: t, instead: text(b.use) || null } : null;
    }
    case "link": {
      const url = httpsUrl(b.u);
      return t ? { kind: "link", text: t.slice(0, 200), about: text(b.d) || null, url } : null;
    }
    default: return null;
  }
}

function shapeLine(l: Raw): LessonLine | null {
  const t = text(l.t, 1000);
  if (!t) return null;
  const held = l.held === true;
  return { text: t, bold: l.b === true, indent: l.in === true, held, note: text(held ? l.use : l.note, 500) || null };
}

const present = <T>(x: T | null): x is T => x !== null;

function shapeStep(s: Raw): LessonStep | null {
  const title = text(s.title, 200);
  if (!title) return null;
  const slide = typeof s.slide === "number" && Number.isInteger(s.slide) && s.slide > 0 && s.slide <= MAX_STEPS ? s.slide : null;
  return {
    slide, title,
    kicker: text(s.kicker, 120) || null,
    lines: slide === null ? [] : objects(s.lines, MAX_LINES).map(shapeLine).filter(present),
    notes: objects(s.notes, MAX_BLOCKS).map(shapeBlock).filter(present),
  };
}

/** The lesson, or null when the module has none or the field can't be read: the rest of the module still opens. */
export function shapeLesson(field: unknown): Lesson | null {
  if (typeof field !== "string" || !field.trim()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(field);
  } catch {
    console.error("training_lesson_unreadable");
    return null;
  }
  const steps = objects((raw as Raw | null)?.steps, MAX_STEPS).map(shapeStep).filter(present);
  return steps.length ? { steps } : null;
}
