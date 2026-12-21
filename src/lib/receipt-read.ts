// Reading a receipt's text: fixed rules, no AI. Given the words on a receipt (from a PDF, or from
// text recognition on a photo), find the total, the date, the store and a likely category.
// It is a first guess for the handler to check, so when a rule isn't sure it leaves the field empty.

import type { ReceiptGuess } from "./handler";

const MONEY = /(?:^|[^\d.,/-])[$S]?\s?(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d{2})(?!\d|[.,/-]\d)/g;

/** Dollar amounts on one line, in order. "S" is how text recognition often reads "$". */
export function amountsIn(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(MONEY)) {
    const n = Number(`${m[1].replace(/,/g, "")}.${m[2]}`);
    if (Number.isFinite(n) && n > 0 && n < 100_000) out.push(n);
  }
  return out;
}

const NOT_TOTAL = /sub\s*-?\s*total|total\s*(savings|saved|discount|items?|qty|quantity|tax|before)|tax\s*total|you\s*saved|savings|items?\s*sold|change\s*due|\bchange\b|tendered|cash\s*back|points|rewards?|balance\s*(remaining|left)|gift\s*card\s*bal/i;
const TOTAL_RULES: [RegExp, number][] = [
  [/grand\s*total|amount\s*due|balance\s*due|total\s*due|order\s*total|total\s*amount|amount\s*paid|total\s*paid|total\s*charged|you\s*paid|payment\s*total|invoice\s*total/i, 3],
  [/\btotal\b/i, 2],
  [/\b(visa|master\s*card|mastercard|amex|american\s*express|discover|debit|credit|card\s*(charge|payment|sale)|purchase)\b/i, 1],
];

/** The amount paid: the best "total" line (or the line under it), else the biggest amount on the receipt. */
export function findTotal(lines: string[]): number | undefined {
  let best: { score: number; amount: number } | undefined;
  lines.forEach((line, i) => {
    if (NOT_TOTAL.test(line)) return;
    const rule = TOTAL_RULES.find(([re]) => re.test(line));
    if (!rule) return;
    let amts = amountsIn(line);
    if (!amts.length && i + 1 < lines.length && !NOT_TOTAL.test(lines[i + 1])) amts = amountsIn(lines[i + 1]);
    if (!amts.length) return;
    const amount = amts[amts.length - 1];
    if (!best || rule[1] > best.score || (rule[1] === best.score && amount > best.amount)) best = { score: rule[1], amount };
  });
  if (best) return best.amount;
  const all = lines.filter((l) => !NOT_TOTAL.test(l)).flatMap(amountsIn);
  return all.length ? Math.max(...all) : undefined;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";

function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = Date.parse(`${s}T12:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : s;
}

/** The receipt's date: the first real date from about three years ago up to tomorrow. today is YYYY-MM-DD. */
export function findDate(text: string, today: string): string | undefined {
  const t0 = Date.parse(`${today}T12:00:00Z`);
  const ok = (s: string | null) => {
    if (!s) return false;
    const t = Date.parse(`${s}T12:00:00Z`);
    return t <= t0 + 86_400_000 && t >= t0 - 3 * 366 * 86_400_000;
  };
  const found: { at: number; day: string }[] = [];
  const add = (at: number, s: string | null) => { if (s && ok(s)) found.push({ at, day: s }); };
  for (const m of text.matchAll(/\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\b/g)) add(m.index ?? 0, ymd(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) add(m.index ?? 0, ymd(+m[3], +m[1], +m[2]));
  for (const m of text.matchAll(new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"))) add(m.index ?? 0, ymd(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})\\s+${MON},?\\s+(\\d{4})\\b`, "gi"))) add(m.index ?? 0, ymd(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]));
  found.sort((a, b) => a.at - b.at);
  return found[0]?.day;
}

const BRANDS: [RegExp, string][] = [
  [/pet\s*smart/i, "PetSmart"], [/petco/i, "Petco"], [/chewy/i, "Chewy"], [/tractor\s*supply/i, "Tractor Supply"],
  [/pet\s*supplies\s*plus/i, "Pet Supplies Plus"], [/petland/i, "Petland"], [/pet\s*supermarket/i, "Pet Supermarket"],
  [/wal\s*-?\s*mart/i, "Walmart"], [/target/i, "Target"], [/costco/i, "Costco"], [/sam'?s\s*club/i, "Sam's Club"], [/amazon/i, "Amazon"],
  [/banfield/i, "Banfield Pet Hospital"], [/\bvca\b/i, "VCA Animal Hospital"], [/blue\s*pearl/i, "BluePearl"],
  [/home\s*depot/i, "The Home Depot"], [/lowe'?s/i, "Lowe's"], [/kroger/i, "Kroger"], [/publix/i, "Publix"], [/meijer/i, "Meijer"],
  [/walgreens/i, "Walgreens"], [/\bcvs\b/i, "CVS"], [/rural\s*king/i, "Rural King"], [/atwoods/i, "Atwoods"], [/h-?e-?b\b/i, "H-E-B"],
];
const NOT_NAME = /receipt|welcome|thank|store\s*#|order|invoice|customer|copy|cashier|register|terminal|trans|date|time|phone|tel\b|www\.|\.com|@|http/i;
const ADDRESS = /\d+\s+[\w.]+(\s+[\w.]+)*\s+(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|hwy|highway|ln|lane|way|pkwy|parkway|ct|court|pl|place|suite|ste)\b/i;
const PHONE = /\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/;

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])([a-z']*)/g, (_, a: string, b: string) => a.toUpperCase() + b);

/** The store: a well-known name anywhere near the top, else the first line up there that looks like a name. */
export function findVendor(lines: string[]): string | undefined {
  const top = lines.slice(0, 8);
  for (const [re, name] of BRANDS) if (top.some((l) => re.test(l))) return name;
  for (const raw of lines.slice(0, 6)) {
    const l = raw.replace(/[^A-Za-z0-9&'.,\- ]/g, " ").replace(/\s+/g, " ").trim();
    const letters = (l.match(/[A-Za-z]/g) ?? []).length;
    if (letters < 3 || letters / l.length < 0.6 || NOT_NAME.test(l) || ADDRESS.test(l) || PHONE.test(l) || amountsIn(l).length) continue;
    const name = l === l.toUpperCase() ? titleCase(l) : l;
    return name.slice(0, 80);
  }
  return undefined;
}

const CATEGORY_RULES: [RegExp, string][] = [
  [/veterinar|animal\s*(hospital|clinic)|vet\s*clinic|\bdvm\b|banfield|\bvca\b|bluepearl|exam\s*fee|office\s*visit|vaccin|rabies|dhpp|bordetella|spay|neuter/i, "Vet care"],
  [/pharmacy|\brx\b|prescription|heartworm|heartgard|nexgard|simparica|bravecto|frontline|apoquel|carprofen|rimadyl|flea|\btick\b|dewormer|medication/i, "Medicine"],
  [/groom/i, "Grooming"],
  [/boarding|day\s*care|pet\s*sitting|dog\s*walk/i, "Boarding"],
  [/obedience|\btrainer\b|training\s*(class|session|lesson)/i, "Training"],
  [/dog\s*food|kibble|purina|pedigree|blue\s*buffalo|hill'?s|royal\s*canin|iams|eukanuba|taste\s*of\s*the\s*wild|orijen|\btreats?\b|\bchews?\b/i, "Food"],
  [/leash|collar|harness|\bvest\b|crate|kennel|dog\s*bed|\bbowl\b|\btoys?\b|muzzle|\bpatch(es)?\b/i, "Gear"],
];

export function findCategory(text: string): string | undefined {
  return CATEGORY_RULES.find(([re]) => re.test(text))?.[1];
}

/** Everything the rules can find in a receipt's text. */
export function guessReceipt(text: string, today: string): ReceiptGuess {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const g: ReceiptGuess = {};
  const amount = findTotal(lines);
  if (amount !== undefined) g.amount = amount;
  const date = findDate(text, today);
  if (date) g.date = date;
  const vendor = findVendor(lines);
  if (vendor) g.vendor = vendor;
  const category = findCategory(text);
  if (category) g.category = category;
  return g;
}
