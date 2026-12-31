// Reads WCF's roadmap workbook (.xlsx) in the browser, and works out what is different from the app (Seth, Dec 30 2026: "editable and
// updatable"). The file itself is never sent anywhere: only the rows someone ticks are. An .xlsx is a zip of XML files, so it shares the
// PowerPoint reader's zip and XML parts. Everything here treats the file as untrusted: sizes are capped before anything is unpacked, no
// formula is ever run (the answer the workbook already worked out is read instead), and a value the app can't keep is named, never guessed.

import { FILE_MAX, PptxError, Zip, parseXml } from "./pptx";
import {
  CODE, ROAD, ROAD_KEYS, cleanValue, safeLink, wordsCode, type BadValue, type HeldLine, type RoadField, type RoadKind, type Values,
} from "./roadmap";

export type BookNo = "too_big" | "old_format" | "bad_file" | "no_tabs";
export class BookError extends Error { constructor(public readonly code: BookNo) { super(code); } }

const PART_MAX = 40 * 1024 * 1024, ROWS_MAX = 5000, COLS_MAX = 60, TABS_MAX = 60, NOTES_MOST = 200;

type Node = ReturnType<typeof parseXml>;
export interface Cell { text: string; /** The number under it, for days. */ n: number | null; link: string | null; /** It only jumps to another tab of the same workbook. */ inside?: true }
export interface Tab { name: string; /** rows[0] is the workbook's first row. */ rows: Map<number, Cell>[]; }

const kid = (n: Node, name: string): Node | undefined => n.kids.find((k) => k.name === name);
function* deep(n: Node): Generator<Node> { for (const k of n.kids) { yield k; yield* deep(k); } }
const find = (n: Node, name: string): Node[] => [...deep(n)].filter((x) => x.name === name);

const col = (ref: string): number => [...ref.replace(/[^A-Z]/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
/** Day 1 of a workbook is Jan 1 1900, counted as if 1900 had a leap day. */
const ymdOf = (n: number): string => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const long = (ymd: string): string => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const BUILT_IN: Record<number, string> = { 9: "0%", 10: "0.00%", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 22: "m/d/yyyy h:mm", 3: "#,##0", 4: "#,##0.00", 5: "$#,##0", 6: "$#,##0", 7: "$#,##0.00", 8: "$#,##0.00", 37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00" };

/** A number the way the workbook shows it: a day, $1,250, 85%, 12. */
export function shown(n: number, format: string): string {
  const f = format.split(";")[0].replace(/"([^"]*)"/g, (_, w: string) => (w.includes("$") ? "$" : "")).replace(/\\(.)/g, "$1").replace(/\[\$\$[^\]]*\]/g, "$").replace(/\[[^\]]*\]/g, "");
  if (/[dy]/i.test(f) && !/general/i.test(f)) return n > 0 && n < 73_000 ? long(ymdOf(n)) : String(n);
  const places = /\.(0+)/.exec(f)?.[1].length ?? 0, percent = f.includes("%"), v = Number((percent ? n * 100 : n).toPrecision(12));
  if (!/[0#]/.test(f)) return String(v);
  const words = Math.abs(v).toLocaleString("en-US", { useGrouping: f.includes(","), minimumFractionDigits: places, maximumFractionDigits: places });
  return `${v < 0 ? "-" : ""}${f.includes("$") ? "$" : ""}${words}${percent ? "%" : ""}`;
}

/** What a cell says as a day, or null. A day someone typed as words counts too. */
export function dayOf(c: Cell): string | null {
  if (c.n !== null && c.n > 36_525 && c.n < 73_050) return ymdOf(c.n);
  const t = c.text.trim(), iso = /^(20\d{2})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(t), us = /^(\d{1,2})\/(\d{1,2})\/(20\d{2})$/.exec(t), words = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})$/.exec(t);
  const month = words ? MONTHS.indexOf(words[1].slice(0, 3).toLowerCase()) + 1 : 0;
  const [y, m = "", d = ""] = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3], us[1], us[2]] : words && month ? [words[3], String(month), words[2]] : [];
  if (!y) return null;
  const s = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s ? s : null;
}

/** Every tab that isn't hidden, cell by cell. */
export async function readTabs(bytes: Uint8Array): Promise<Tab[]> {
  if (bytes.length > FILE_MAX) throw new BookError("too_big");
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new BookError("old_format");
  try {
    const zip = new Zip(bytes);
    const part = async (name: string): Promise<Node | null> => {
      if (!zip.has(name)) return null;
      const b = await zip.read(name, PART_MAX);
      if (!b) throw new BookError("too_big");
      return parseXml(new TextDecoder().decode(b));
    };
    const book = await part("xl/workbook.xml");
    if (!book) throw new BookError("bad_file");
    const targets = new Map(find((await part("xl/_rels/workbook.xml.rels")) ?? book, "Relationship").map((r) => [r.at.Id, r.at.Target]));
    const later = /^(1|true)$/.test(find(book, "workbookPr")[0]?.at.date1904 ?? "") ? 1462 : 0;
    const strings = ((await part("xl/sharedStrings.xml"))?.kids[0]?.kids ?? []).filter((s) => s.name === "si").map(words);
    const styles = await part("xl/styles.xml"), own = new Map(styles ? find(styles, "numFmt").map((f) => [Number(f.at.numFmtId), f.at.formatCode ?? ""]) : []);
    const formats = (styles ? find(styles, "cellXfs")[0]?.kids ?? [] : []).map((x) => own.get(Number(x.at.numFmtId)) ?? BUILT_IN[Number(x.at.numFmtId)] ?? "General");
    const out: Tab[] = [];
    for (const s of find(book, "sheet").slice(0, TABS_MAX)) {
      if (s.at.state && s.at.state !== "visible") continue;
      const target = targets.get(s.at["r:id"]);
      if (!target) continue;
      const at = target.startsWith("/") ? target.slice(1) : `xl/${target}`, sheet = await part(at);
      if (!sheet) continue;
      const rels = await part(at.replace(/([^/]+)$/, "_rels/$1.rels")), to = new Map(rels ? find(rels, "Relationship").map((r) => [r.at.Id, r.at.Target]) : []);
      // The part of a link after its # is kept apart from the address.
      const links = new Map(find(sheet, "hyperlink").flatMap((h) => { const u = to.get(h.at["r:id"]); return u ? [[h.at.ref, h.at.location ? `${u}#${h.at.location}` : u] as const] : []; }));
      const rows: Map<number, Cell>[] = [];
      // A formula used again right below is written once, and the other cells only name it.
      const shared = new Map(find(sheet, "f").flatMap((f) => (f.at.si && f.text ? [[f.at.si, f.text] as const] : [])));
      for (const r of find(sheet, "row")) {
        const i = Number(r.at.r) - 1;
        if (!(i >= 0 && i < ROWS_MAX)) continue;
        const cells = new Map<number, Cell>();
        for (const c of r.kids) {
          if (c.name !== "c") continue;
          const k = col(c.at.r ?? ""), cell = k >= 0 && k < COLS_MAX ? readCell(c, strings, formats, later, shared, links.get(c.at.r)) : null;
          if (cell) cells.set(k, cell);
        }
        rows[i] = cells;
      }
      out.push({ name: s.at.name ?? "", rows: Array.from(rows, (r) => r ?? new Map()) });
    }
    return out;
  } catch (e) {
    throw e instanceof PptxError ? new BookError(e.code === "too_big" ? "too_big" : "bad_file") : e;
  }
}
/** The words of a string, without the reading aid some languages have over them. */
const words = (n: Node): string => n.kids.map((k) => (k.name === "t" ? k.text : k.name === "r" ? words(k) : "")).join("");

function readCell(c: Node, strings: string[], formats: string[], later: number, shared: Map<string, string>, linked: string | undefined): Cell | null {
  const v = kid(c, "v")?.text ?? "", f = kid(c, "f"), made = /^\s*HYPERLINK\(\s*"((?:[^"]|"")*)"/i.exec(f?.text || shared.get(f?.at.si ?? "") || "")?.[1].replace(/""/g, '"');
  let text = "", n: number | null = null;
  if (c.at.t === "s") text = strings[Number(v)] ?? "";
  else if (c.at.t === "inlineStr") text = words(kid(c, "is") ?? c);
  else if (c.at.t === "str") text = v;
  else if (c.at.t !== "e" && v !== "" && Number.isFinite(Number(v))) {
    const format = formats[Number(c.at.s ?? 0)] ?? "General", isDate = /[dy]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]/g, "")) && !/general/i.test(format);
    n = Number(v) + (isDate ? later : 0);
    text = c.at.t === "b" ? (n ? "Yes" : "No") : shown(n, format);
  }
  text = text.trim();
  // An answer the workbook couldn't work out is no answer.
  if (/^#(REF|N\/A|VALUE|NAME|DIV\/0|NUM|NULL|ERROR)[!?]?$/i.test(text)) text = "";
  const link = [made, linked, text].map((u) => (u ? safeLink(u) : null)).find((u) => u) ?? null;
  return text || link ? { text, n, link, ...(made?.startsWith("#") ? { inside: true } : {}) } : null;
}

// ── rows of the roadmap ──────────────────────────────────────────────────────

export interface ReadRow { kind: RoadKind; code: string; /** Every field this workbook has a column for. */ values: Values }
export interface ReadBook { rows: ReadRow[]; /** What couldn't be kept, in plain words. */ notes: string[]; /** Tabs that aren't part of the roadmap here. */ left: string[] }

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const fits = (head: string, want: string): boolean => (want.startsWith("*") ? head.includes(want.slice(1)) : head === want || head.startsWith(`${want} `));
const WHY: Record<BadValue, string> = {
  too_long: "is too long to keep", not_a_day: "isn't a full date", future: "is a day still to come", not_a_choice: "isn't one of the choices", not_a_link: "isn't a web address that starts with https",
  not_an_email: "isn't an email address", login: "looks like a user name or password", wrong: "can't be read",
};

export function readRoadmap(tabs: Tab[], today: string): ReadBook {
  const rows: ReadRow[] = [], notes: string[] = [], left: string[] = [], seen = new Set<string>();
  const say = (s: string) => { if (notes.length < NOTES_MOST) notes.push(s); };
  for (const tab of tabs) {
    if (plain(tab.name) === "dashboard") { rows.push(...frontPage(tab, today)); continue; }
    const heads = new Map([...(tab.rows[0] ?? new Map<number, Cell>())].map(([k, c]) => [k, plain(c.text)] as const));
    const has = (want: string) => [...heads.values()].some((h) => fits(h, want));
    const kind = ROAD_KEYS.find((k) => ROAD[k].sheets.some((need) => need.every(has)));
    if (!kind) { left.push(tab.name); continue; }
    const info = ROAD[kind];
    // The first column that fits a field, going by its own order of names, and never one another field of the same type has.
    const columns = info.fields.flatMap((f) => { const want = f.heads.find(has), k = want === undefined ? undefined : [...heads].find(([, h]) => fits(h, want))?.[0]; return k === undefined ? [] : [{ f, k }]; });
    // A second link can stand in the unnamed column beside the first.
    const second = info.fields.find((f) => f.key === "source2"), beside = columns.find((c) => c.f.key === "source")?.k;
    if (second && beside !== undefined && !heads.get(beside + 1)) columns.push({ f: second, k: beside + 1 });
    const linked = new Set(columns.filter((c) => c.f.type === "link").map((c) => c.k)), idAt = info.prefix === null ? undefined : [...heads].find(([, h]) => h === "id" || h.endsWith(" id"))?.[0];
    tab.rows.slice(1).forEach((cells, i) => {
      const titleAt = columns.find((c) => c.f.key === "title")?.k, title = titleAt === undefined ? "" : cells.get(titleAt)?.text ?? "";
      const id = idAt === undefined ? "" : cells.get(idAt)?.text ?? "";
      if (!title && !id) return;
      const where = `${tab.name}, row ${i + 2}`;
      if (!title) return say(`${where}: no ${info.fields[0].label.toLowerCase()}, so this row was left out.`);
      const values: Values = {};
      for (const { f, k } of columns) {
        const c = cells.get(k), raw = value(f, c, linked.has(k)), r = cleanValue(f, raw, today);
        if ("ok" in r) { values[f.key] = r.ok; if (f.type === "link" && !r.ok && c?.text && !info.fields.some((x) => x.type !== "link" && columns.some((y) => y.f === x && y.k === k))) say(`${where}: "${f.label}" has words but no web address, so it was left out.`); }
        else say(`${where}: "${f.label}" ${WHY[r.bad]}, so it was left out.`);
      }
      const missing = info.fields.find((f) => f.required && !values[f.key]);
      if (missing) return say(`${where}: no ${missing.label.toLowerCase()}, so this row was left out.`);
      let code = info.prefix === null ? wordsCode(kind, values) : id.trim();
      if (!CODE.test(code)) return say(`${where}: ${code ? "its ID can't be used" : "it has no ID"}, so this row was left out.`);
      if (info.prefix === null) { const base = code; for (let n = 2; seen.has(`${kind}:${code}`.toLowerCase()); n++) code = `${base}-${n}`; }
      if (seen.has(`${kind}:${code}`.toLowerCase())) return say(`${where}: ${code} is in the workbook twice. The first one counts.`);
      seen.add(`${kind}:${code}`.toLowerCase());
      rows.push({ kind, code, values });
    });
  }
  if (!rows.length) throw new BookError("no_tabs");
  return { rows, notes, left };
}
/** The front page has a name in the first column and a rule or a link in the second. Its counts, and its jumps to other tabs, are the app's own job. */
function frontPage(tab: Tab, today: string): ReadRow[] {
  const met = new Set<string>();
  return tab.rows.slice(2).flatMap((cells): ReadRow[] => {
    const name = cells.get(0)?.text ?? "", c = cells.get(1);
    if (!name || !c || c.n !== null || c.inside) return [];
    const values: Values = {};
    for (const [k, raw] of [["title", name], ["text", c.link ? null : c.text], ["sourceLink", c.link]] as const) {
      const r = cleanValue(ROAD.guide.fields.find((f) => f.key === k)!, raw, today);
      if (!("ok" in r)) return [];
      values[k] = r.ok;
    }
    const code = wordsCode("guide", values);
    if (!values.title || met.has(code)) return [];
    met.add(code);
    return [{ kind: "guide", code, values }];
  });
}
/** What a cell gives one field. A cell that is only an address belongs to the link beside it, not to the words. */
function value(f: RoadField, c: Cell | undefined, hasLink: boolean): string | null {
  if (!c) return null;
  if (f.type === "link") return c.link;
  if (f.type === "date") return dayOf(c) ?? (c.text || null);
  if (f.type === "score") return c.n !== null ? String(c.n) : c.text || null;
  return hasLink && safeLink(c.text) ? null : c.text || null;
}

// ── what is different ────────────────────────────────────────────────────────

/** clash: someone changed it in the app too, so a person picks. */
export interface Difference { key: string; was: string | null; now: string | null; clash: boolean }
export interface Compared {
  row: ReadRow; held: HeldLine | null; differs: Difference[];
  /** The workbook says something else than last time, whether or not the app already has it. */
  moved: boolean;
}
export interface Comparison { added: Compared[]; changed: Compared[]; /** Nothing to ask, but what the workbook says now has to be noted. */ quiet: Compared[]; same: number; /** Taken off in the app: they stay off. */ off: number; /** From an earlier workbook and not in this one: they stay as they are. */ gone: HeldLine[] }

const key = (k: RoadKind, code: string): string => `${k}:${code}`.toLowerCase();

/**
 * Three things are held side by side for every field: what the workbook said last time, what the app says, and what the workbook says
 * now. Only what changed in the workbook is offered, so an edit made in the app is never undone by an older copy.
 */
export function compareBook(rows: ReadRow[], held: HeldLine[]): Comparison {
  const at = new Map(held.map((h) => [key(h.kind, h.code), h])), met = new Set<string>();
  const out: Comparison = { added: [], changed: [], quiet: [], same: 0, off: 0, gone: [] };
  for (const row of rows) {
    const h = at.get(key(row.kind, row.code)) ?? null;
    if (!h) { out.added.push({ row, held: null, moved: true, differs: Object.entries(row.values).flatMap(([k, now]) => (now === null ? [] : [{ key: k, was: null, now, clash: false }])) }); continue; }
    met.add(h.id);
    if (h.off) { out.off++; continue; }
    const differs: Difference[] = [];
    let moved = h.sheet === null;
    for (const [k, now] of Object.entries(row.values)) {
      const app = h.values[k] ?? null, before = h.sheet && k in h.sheet ? h.sheet[k] ?? null : undefined;
      if (before !== now) moved = true;
      if (now === app || before === now) continue;
      differs.push({ key: k, was: app, now, clash: before === undefined ? app !== null : app !== before });
    }
    if (differs.length) out.changed.push({ row, held: h, differs, moved });
    else if (moved) out.quiet.push({ row, held: h, differs, moved });
    else out.same++;
  }
  out.gone = held.filter((h) => h.sheet && !h.off && !met.has(h.id));
  return out;
}
