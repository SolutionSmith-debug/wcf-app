// Answers to copy: what grant forms ask an organization for, kept once so whoever fills in a form can copy each answer (Seth, Dec 31
// 2026: "displayed in a generic fashion so someone filling out can easily copy"). Shared by the Worker (worker/grant-answers.ts) and the
// page. Only the questions are here. WCF's answers are in Salesforce (WCF_Grant_Answer__c), never in this repo. No browser or Worker globals.

import { holdsLogin } from "./registrations";

export const GRANT_PARTS = [
  { key: "org", title: "The organization", hint: null },
  { key: "contact", title: "Address and contacts", hint: null },
  { key: "work", title: "Mission and programs", hint: null },
  { key: "results", title: "People served and results", hint: "Counts and group results only. Never a story or a detail about one person WCF serves." },
  { key: "money", title: "Money", hint: null },
  { key: "people", title: "Board and team", hint: null },
  { key: "papers", title: "Papers forms ask for", hint: "Where each one is kept, so it can be attached. The papers themselves aren't in the app." },
  { key: "each", title: "Different for each grant", hint: "Most forms ask these too. Write them fresh each time. A starting point can be kept here." },
] as const;
export type GrantPart = (typeof GRANT_PARTS)[number]["key"];
export const isGrantPart = (x: unknown): x is GrantPart => GRANT_PARTS.some((p) => p.key === x);

/** line: one short answer. text: a paragraph or more, which can have a shorter version. date: a day, copied as MM/DD/YYYY. */
export type AnswerKind = "line" | "text" | "date";
export interface GrantQuestion {
  key: string; part: GrantPart; label: string; kind: AnswerKind;
  /** What forms mean by it. */
  hint?: string;
  /** It never goes out of date, so nobody is asked to look at it again after a year. */
  lasts?: true;
}

const q = (part: GrantPart, rows: [key: string, kind: AnswerKind, label: string, hint?: string, lasts?: true][]): GrantQuestion[] =>
  rows.map(([key, kind, label, hint, lasts]) => ({ key, part, kind, label, ...(hint ? { hint } : {}), ...(lasts ? { lasts } : {}) }));

export const GRANT_QUESTIONS: GrantQuestion[] = [
  ...q("org", [
    ["legal-name", "line", "Legal name", "Exactly as the IRS has it.", true],
    ["other-names", "line", "Other names used", "Also called DBA or trade name."],
    ["ein", "line", "Tax ID (EIN)", undefined, true],
    ["tax-status", "line", "Tax status", "Most forms ask which kind of 501(c).", true],
    ["exempt-on", "date", "Date of the IRS tax-exempt letter", "Also asked as the date the exemption was received.", true],
    ["formed-on", "date", "Date it was formed", undefined, true],
    ["formed-as", "line", "Kind of organization and state", undefined, true],
    ["fiscal-year", "line", "Fiscal year ends", undefined, true],
    ["charity-number", "line", "State charity registration number"],
    ["uei", "line", "SAM.gov number (UEI)", "Federal grants need one, and so do some foundations."],
    ["ntee", "line", "IRS activity code (NTEE)"],
  ]),
  ...q("contact", [
    ["street", "line", "Street address"],
    ["suite", "line", "Suite or line 2"],
    ["city", "line", "City"],
    ["state", "line", "State"],
    ["zip", "line", "ZIP code"],
    ["county", "line", "County"],
    ["address", "line", "Whole address on one line"],
    ["mail-address", "line", "Where checks are mailed", "Only if it isn't the address above."],
    ["phone", "line", "Phone"],
    ["email", "line", "Email"],
    ["website", "line", "Website"],
    ["social", "text", "Social media pages"],
    ["contact-name", "line", "Contact person", "Who the funder calls or writes to about the application."],
    ["contact-title", "line", "Contact person's title"],
    ["contact-email", "line", "Contact person's email"],
    ["contact-phone", "line", "Contact person's phone"],
    ["signer", "line", "Who signs for the organization", "Name and title."],
  ]),
  ...q("work", [
    ["mission", "text", "Mission"],
    ["about", "text", "What the organization does", "A paragraph for \"Describe your organization\"."],
    ["history", "text", "History"],
    ["programs", "text", "Programs"],
    ["who", "text", "Who it serves"],
    ["area", "line", "Area it serves", "Community, regional, statewide, national or international."],
    ["focus", "text", "Fields it works in", "Such as service dogs, mental health, suicide prevention or family support. Forms ask for the closest one or two."],
    ["different", "text", "What sets it apart"],
    ["partners", "text", "Partner organizations"],
  ]),
  ...q("results", [
    ["served", "line", "Veterans served last year", "Most funders accept a range."],
    ["outcomes", "text", "Results that can be measured"],
    ["measured", "text", "How results are measured"],
    ["demographics", "text", "Who the people served are", "Totals by age, branch or gender, and nothing for a group under 5."],
  ]),
  ...q("money", [
    ["budget", "line", "This year's budget"],
    ["sources", "text", "Where the money comes from", "Gifts, grants, events and sales, as shares of the whole."],
    ["funders", "text", "Other funders and amounts"],
    ["related", "text", "Business with board members or staff", "Forms ask about payments beyond normal business, to them or their families."],
    ["review", "line", "Audit or CPA review"],
  ]),
  ...q("people", [
    ["director", "line", "Executive director"],
    ["director-bio", "text", "Executive director's background"],
    ["board", "text", "Board members", "Names and titles."],
    ["board-gives", "line", "Board members who give", "Often asked as a percentage."],
    ["staff", "line", "Paid staff", "Full time and part time."],
    ["volunteers", "line", "Volunteers last year"],
    ["policies", "text", "Written policies", "Conflict of interest, whistleblower, keeping records."],
  ]),
  ...q("papers", [
    ["paper-irs", "text", "IRS tax-exempt letter"],
    ["paper-w9", "text", "W-9"],
    ["paper-990", "text", "Last three tax returns (Form 990)", "Some forms ask for a web address where they can be read."],
    ["paper-statements", "text", "Financial statements"],
    ["paper-budget", "text", "Budget for this year"],
    ["paper-board", "text", "Board list"],
    ["paper-insurance", "text", "Proof of insurance"],
    ["paper-registration", "text", "State charity registration"],
    ["paper-report", "text", "Annual report or results page"],
    ["paper-logo", "text", "Logo files"],
  ]),
  ...q("each", [
    ["need", "text", "Why this is needed"],
    ["use", "text", "What the money will pay for", "Who, what and by when."],
    ["goals", "text", "Goals for this project"],
    ["ask", "line", "Amount asked for"],
    ["cost", "line", "What the whole project costs"],
    ["pledged", "line", "Already given or pledged toward it"],
    ["sustain", "text", "How it goes on after the grant"],
    ["else", "text", "Anything else to consider"],
  ]),
];
const BY_KEY = new Map(GRANT_QUESTIONS.map((x) => [x.key, x]));
export const questionOf = (key: string): GrantQuestion | undefined => BY_KEY.get(key);

export const GRANT_MAX = { key: 40, question: 160, line: 255, text: 5000, short: 600, source: 255, note: 600, own: 40 } as const;
const OWN = /^own-[a-z0-9-]{8,30}$/, YEAR = /^year\.(20\d{2})$/;
/** A question someone added themselves. */
export const isOwn = (key: string): boolean => OWN.test(key);
export const yearOf = (key: string): number | null => { const m = YEAR.exec(key); return m ? Number(m[1]) : null; };
export const yearKey = (year: number): string => `year.${year}`;
export const isAnswerKey = (x: unknown): x is string => typeof x === "string" && (BY_KEY.has(x) || OWN.test(x) || YEAR.test(x));

// ── money by year ────────────────────────────────────────────────────────────

export const YEAR_LINES = [
  { key: "revenue", label: "Total revenue" },
  { key: "gifts", label: "Gifts and grants received" },
  { key: "spent", label: "Total spending" },
  { key: "programs", label: "Program costs" },
  { key: "admin", label: "Administration costs" },
  { key: "fundraising", label: "Fundraising costs" },
  { key: "net", label: "Net assets at year end" },
  { key: "employees", label: "Paid employees" },
] as const;
export type YearLine = (typeof YEAR_LINES)[number]["key"];
export type YearFigures = Record<YearLine, number | null>;
const MOST = 1_000_000_000;

/** A year's figures from what is kept, or null when it isn't figures. A line nobody typed stays blank and is never a zero. */
export function readFigures(answer: string | null): YearFigures | null {
  let raw: unknown;
  try { raw = JSON.parse(answer ?? ""); } catch { return null; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>, out = {} as YearFigures;
  for (const { key } of YEAR_LINES) {
    const n = o[key] ?? null;
    if (n !== null && (typeof n !== "number" || !Number.isInteger(n) || Math.abs(n) > MOST || (n < 0 && key !== "net"))) return null;
    out[key] = n as number | null;
  }
  return Object.keys(o).every((k) => YEAR_LINES.some((l) => l.key === k)) && Object.values(out).some((n) => n !== null) ? out : null;
}
export const keepFigures = (f: YearFigures): string => JSON.stringify(Object.fromEntries(YEAR_LINES.flatMap(({ key }) => (f[key] === null ? [] : [[key, f[key]]]))));
/** Of what was spent, the share that went to programs, in whole percents. Null unless both numbers are there. */
export const programShare = (f: YearFigures): number | null => (f.programs !== null && f.spent !== null && f.spent > 0 && f.programs <= f.spent ? Math.round((100 * f.programs) / f.spent) : null);
/** The years the table shows, newest first: the last full year always, then the newest ones with figures, four at most. */
export function yearsShown(today: string, kept: number[]): number[] {
  const last = Number(today.slice(0, 4)) - 1;
  return [...new Set([last, ...kept.filter((y) => y <= last)])].sort((a, b) => b - a).slice(0, 4);
}

// ── an answer ────────────────────────────────────────────────────────────────

export interface GrantAnswer {
  /** This version of the answer. Each save is a new one, and the earlier ones are kept. */
  id: string; key: string; part: GrantPart; question: string;
  answer: string | null; short: string | null; source: string | null; asOf: string | null;
  /** For whoever fills in a form. Never copied. */
  note: string | null;
  /** Someone has to look at it before it is used. */
  check: boolean;
  changedOn: string; changedBy: string | null;
}
export interface GrantAnswerList { today: string; answers: GrantAnswer[] }
/** key null: a question of someone's own. seen: the version on the screen, or null when there was none. */
export interface GrantAnswerSave extends Pick<GrantAnswer, "part" | "question" | "answer" | "short" | "source" | "asOf" | "note" | "check"> { key: string | null; seen: string | null }

/** A sign-in, a Social Security number, or a bank account: grant answers never hold one. */
export const holdsPrivate = (t: string | null): boolean =>
  holdsLogin(t) || (!!t && (/\b\d{3}-\d{2}-\d{4}\b/.test(t) || /\b(routing|account|acct)\.?\s*(number|no\.?|#)?\s*(is\b|[:=#])?\s*\d{6,}/i.test(t)));

/** What a Copy button puts on the clipboard: a day the way forms want it typed, everything else as written. */
export function copied(kind: AnswerKind, answer: string): string {
  const d = kind === "date" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(answer) : null;
  return d ? `${d[2]}/${d[3]}/${d[1]}` : answer;
}
/** Characters the way a form counts them. */
export const lengthOf = (t: string): number => [...t].length;

const STALE_DAYS = 365;
const daysOld = (asOf: string, today: string): number => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000);
/** Over a year old, for an answer that can change. */
export const isStale = (a: GrantAnswer, today: string): boolean => !questionOf(a.key)?.lasts && yearOf(a.key) === null && a.answer !== null && a.asOf !== null && daysOld(a.asOf, today) > STALE_DAYS;

/** One line of the page: a question, with its answer when there is one. */
export interface GrantRow { key: string; part: GrantPart; label: string; kind: AnswerKind; hint: string | null; own: boolean; a: GrantAnswer | null }
/** Every question in the page's order: the ones forms ask, then the ones people added. */
export function rowsOf(answers: GrantAnswer[]): GrantRow[] {
  const have = new Map(answers.map((a) => [a.key, a]));
  return [
    ...GRANT_QUESTIONS.map((x) => ({ key: x.key, part: x.part, label: x.label, kind: x.kind, hint: x.hint ?? null, own: false, a: have.get(x.key) ?? null })),
    ...answers.filter((a) => !BY_KEY.has(a.key) && yearOf(a.key) === null).sort((a, b) => a.question.localeCompare(b.question))
      .map((a) => ({ key: a.key, part: a.part, label: a.question, kind: "text" as const, hint: null, own: true, a })),
  ];
}
/** Nobody has answered it yet. What changes with each grant is never a gap. */
export const isGap = (r: GrantRow): boolean => !r.a?.answer && r.part !== "each";
export const needsCheck = (r: GrantRow, today: string): boolean => !!r.a?.answer && (r.a.check || isStale(r.a, today));

/** Every answer as plain text, for a form that is a document. One that has to be checked first says so. */
export function allAsText(answers: GrantAnswer[], today: string): string {
  const rows = rowsOf(answers), said = (label: string, check: boolean, text: string) => `${label}${check ? " (check first)" : ""}\n${text}`;
  const years = answers.flatMap((a) => { const y = yearOf(a.key), f = y === null ? null : readFigures(a.answer); return y !== null && f ? [{ y, f, check: a.check }] : []; }).sort((a, b) => b.y - a.y)
    .map(({ y, f, check }) => said(`Figures for ${y}`, check, YEAR_LINES.flatMap(({ key, label }) => (f[key] === null ? [] : [`${label}: ${key === "employees" ? f[key] : dollars(f[key])}`])).join("\n")));
  return GRANT_PARTS.flatMap((p) => {
    const mine = [...(p.key === "money" ? years : []), ...rows.filter((r) => r.part === p.key && r.a?.answer).map((r) => said(r.label, needsCheck(r, today), copied(r.kind, r.a!.answer!)))];
    return mine.length ? [`${p.title.toUpperCase()}\n\n${mine.join("\n\n")}`] : [];
  }).join("\n\n\n");
}
const dollars = (n: number): string => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
