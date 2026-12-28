// Picks the tests out of a lab paper's words: the rows of a PDF, or what the text reader saw in a photo. Each row is what stands
// on one line, left to right. The person checks every line before it is saved, so a row that isn't clear is left out, not guessed.

import { LINES_MAX, LINE_TEXT_MAX, UNIT_MAX, type LabLine } from "./labs";
import { UNCLEAR } from "./number-points";

const NUM = /^[<>≤≥]?-?(\d{1,3}(,\d{3})+|\d{1,7})(\.\d{1,5})?$/;
const RANGE = /^(\d{1,7}(?:\.\d{1,5})?)[-–](\d{1,7}(?:\.\d{1,5})?)$/;
const UNIT = /^(%|fl|pg|sec|seconds|ratio|mm\/hr?|[x×*]?10[e^*]?\d{1,2}\/[uµμ]?l|[x×]?10[³⁶⁹]\/[uµμ]?l|[a-zµμ]{1,8}\/[a-z0-9µμ.]{1,8}(\/[a-z0-9.]{1,8}m?2?)?)$/i;
const FLAG = /^\(?(h|l|high|low|hh|ll|normal|abnormal|\*)\)?$/i;
const WORDS = /^(negative|positive|detected|nonreactive|non-reactive|reactive|trace)$/i;
/** Rows about the person, the lab or the page, never a test. */
const NOT_A_TEST = /^(page|phone|fax|tel|name|patient|dob|date|age|sex|gender|collected|received|resulted|reported|ordering|specimen|account|address|clia|mr|collector|fasting|director|doctor|physician|suite|order|accession|test\b|species|breed|owner|weight|client|chip|microchip|males?|females?|over|under)\b/i;

const n = (s: string): number => Number(s.replace(/[<>≤≥,]/g, ""));

interface Row { name: string; nums: string[]; range: [number, number] | null; unit: string | null; word: string | null; flag: "high" | "low" | null; unclear: "result" | "range" | null }
/** named: a name on the line above is waiting for its numbers, so "High" at the start here is the lab's flag and not a name. */
function rowOf(text: string, named: boolean): Row {
  // "3.5 - 5.0" is one range, and "( 3.5-5.0 )" too.
  const t = text.replace(/[()[\]]/g, " ").replace(/(\d)\s+[-–]\s+(\d)/g, "$1-$2").replace(/([<>≤≥])\s+(\d)/g, "$1$2").replace(/\bnot detected\b/gi, "Not_detected").trim().split(/\s+/).filter(Boolean);
  const r: Row = { name: "", nums: [], range: null, unit: null, word: null, flag: null, unclear: null };
  const name: string[] = [];
  let started = false;
  for (const w of t) {
    const range = RANGE.exec(w);
    if (w.includes(UNCLEAR)) { started = true; r.unclear ??= r.nums.length ? "range" : "result"; }
    else if (range) { started = true; r.range ??= [Number(range[1]), Number(range[2])]; }
    else if (NUM.test(w)) { started = true; r.nums.push(w); }
    else if (name.length > 0 && (WORDS.test(w) || w === "Not_detected")) { started = true; r.word ??= w.replace("_", " "); }
    else if (UNIT.test(w) && (started || !/^(ratio|sec|seconds)$/i.test(w))) { started = true; r.unit ??= w; }
    else if ((name.length > 0 || named) && FLAG.test(w)) { started = true; r.flag ??= /^\(?h/i.test(w) ? "high" : /^\(?l/i.test(w) ? "low" : null; }
    else if (!started) name.push(w);
  }
  r.name = name.join(" ").replace(/[\s:.…]+$/, "").replace(/^[^\p{L}\d%]+/u, "").slice(0, LINE_TEXT_MAX);
  return r;
}

const isName = (s: string): boolean => /\p{L}{2}|^[A-Z]\d/u.test(s) && !NOT_A_TEST.test(s);

/** A dropped decimal point: whole numbers on one side, a decimal on the other, and about ten times apart. */
const tenTimes = (small: number, low: number, high: number): boolean => small * 10 >= low / 2 && small * 10 <= high * 2;
function pointLost(result: string, low: number, high: number): "result" | "range" | null {
  const got = n(result), whole = Number.isInteger(low) && Number.isInteger(high);
  if (whole && result.includes(".") && low >= 10 && got < low && tenTimes(got, low, high)) return "range";
  return !whole && !result.includes(".") && got > high && tenTimes(got / 10, low * 10, high * 10) ? "result" : null;
}

/** unclear: given for a picture only. The tests whose result or range couldn't be made out are named in it, and left blank or out. */
export function readLabRows(rows: string[], unclear?: string[]): LabLine[] {
  const out: LabLine[] = [];
  // Some labs print the low number, then the result, then the high number. Their heading says so.
  let middle = false;
  let title = "";
  /** A test whose range is read and whose result is still to come on a line below. */
  let half: (LabLine & { alone: string | null; flag: Row["flag"] }) | null = null;
  const add = (l: LabLine) => {
    if (!isName(l.test) || l.result === null) return;
    const lost = unclear && l.low !== null && l.high !== null ? pointLost(l.result, l.low, l.high) : null;
    if (lost) unclear!.push(lost === "range" ? `${l.test} (range)` : l.test);
    if (lost !== "result") out.push(lost ? { ...l, low: null, high: null } : l);
  };
  const flush = () => { if (half?.alone) add({ ...line(half.test, half.alone, half.unit) }); half = null; };
  const line = (test: string, result: string | null, unit: string | null, low: number | null = null, high: number | null = null): LabLine =>
    ({ test: test.slice(0, LINE_TEXT_MAX), result: result?.slice(0, LINE_TEXT_MAX) ?? null, unit: unit?.slice(0, UNIT_MAX) ?? null, low, high });

  /** A lone number above the result is a limit. The lab's own flag says which one, if the result is on that side of it. */
  const joined = (h: NonNullable<typeof half>, result: string): LabLine => {
    const limit = h.alone === null ? null : n(h.alone), got = n(result);
    return line(h.test, result, h.unit, limit === null ? h.low : h.flag === "low" && got < limit ? limit : null, limit === null ? h.high : h.flag === "high" && got > limit ? limit : null);
  };

  for (const raw of rows) {
    if (/\blow\b.*\b(level|result|value)\b.*\bhigh\b/i.test(raw)) { flush(); middle = true; title = ""; continue; }
    if (/\b(result|value)s?\b.*\b(range|reference|interval|low)\b/i.test(raw)) { flush(); middle = false; title = ""; continue; }
    const r = rowOf(raw, title !== ""), some = r.nums.length > 0 || r.unclear !== null || r.range !== null || r.word !== null;
    if (!some) {
      // The second half of a long name, or the start of one.
      if (half && (half.alone === null || half.flag) && r.name && half.test.length + r.name.length < LINE_TEXT_MAX && !r.unit) half.test = `${half.test} ${r.name}`;
      else if (!half) title = r.name;
      continue;
    }
    if (!r.name) {
      if (half && r.unclear) { unclear?.push(half.test); half = null; title = ""; continue; }
      if (half && r.nums.length === 1 && !r.range) { add(joined(half, r.nums[0])); half = null; title = ""; continue; }
      if (!title) continue;
    }
    flush();
    const test = r.name || title;
    title = "";
    if (!isName(test)) continue;
    if (r.unclear) {
      // Which number is which can't be told when the low one is printed first, so only a clear result in the usual order is kept.
      const keep = r.unclear === "range" && !middle && !r.range;
      if (keep) add(line(test, r.nums[0], r.unit));
      if (keep || r.unit || r.range || r.nums.length) unclear?.push(keep ? `${test} (range)` : test);
      continue;
    }
    if (r.word) { add(line(test, r.word, null)); continue; }
    if (r.range) {
      const result = r.nums[0] ?? null;
      if (result !== null) add(line(test, result, r.unit, ...r.range));
      else half = { ...line(test, null, r.unit, ...r.range), alone: null, flag: null };
    } else if (middle && r.nums.length === 3) add(line(test, r.nums[1], r.unit, n(r.nums[0]), n(r.nums[2])));
    else if (middle && r.nums.length === 2) half = { ...line(test, null, r.unit, n(r.nums[0]), n(r.nums[1])), alone: null, flag: null };
    // One number under such a heading is a limit if the result follows below, and we can't tell which one. Alone, it is the result.
    else if (middle && r.nums.length === 1 && (r.unit || r.flag || /ratio|egfr|\beag\b/i.test(test))) half = { ...line(test, null, r.unit), alone: r.nums[0], flag: r.flag };
    else if (r.nums.length === 3 && n(r.nums[1]) <= n(r.nums[2])) add(line(test, r.nums[0], r.unit, n(r.nums[1]), n(r.nums[2])));
    else if (r.nums.length === 2 && /^[<≤]/.test(r.nums[1])) add(line(test, r.nums[0], r.unit, null, n(r.nums[1])));
    else if (r.nums.length === 2 && /^[>≥]/.test(r.nums[1])) add(line(test, r.nums[0], r.unit, n(r.nums[1]), null));
    else if (r.nums.length === 1 && r.unit) add(line(test, r.nums[0], r.unit));
  }
  flush();
  return out.slice(0, LINES_MAX);
}

/** The day the blood was drawn, if the paper says so plainly. Never the day it was printed or a birthday. */
export function readLabDate(rows: string[], today: string): string | null {
  for (const raw of rows) {
    const m = /\b(?:collected|collection date|date collected|drawn|sampled?)\b\D{0,20}(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))/i.exec(raw);
    if (!m) continue;
    const day = m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${m[4].padStart(2, "0")}-${m[5].padStart(2, "0")}`;
    const d = new Date(`${day}T12:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day && day <= today) return day;
  }
  return null;
}
