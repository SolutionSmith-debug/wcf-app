// The facts grant forms ask an organization for most, kept up to date in one place (Seth, Dec 31 2026: "displayed in a generic fashion so
// someone filling out can easily copy", then "we don't need the grant tab to be filling out any. We just need the information that is most
// generically found on these grants ... stored there and constantly updating"). Nothing here is about one application. Shared by the
// Worker (worker/grant-answers.ts) and the page. Only the questions are here: WCF's answers are in Salesforce (WCF_Grant_Answer__c), never
// in this repo, and the ones that update by themselves are put together in grant-live.ts. No browser or Worker globals.

import { holdsLogin } from "./registrations";

export const GRANT_PARTS = [
  { key: "org", title: "The organization", hint: null },
  { key: "contact", title: "Address and contacts", hint: null },
  { key: "work", title: "Mission and programs", hint: null },
  { key: "results", title: "People served and results", hint: "Counts and group results only. Never a story or a detail about one person WCF serves." },
  { key: "money", title: "Money", hint: null },
  { key: "people", title: "Board and team", hint: null },
  { key: "papers", title: "Papers forms ask for", hint: "Where each one is kept, so it can be attached. The papers themselves aren't in the app." },
] as const;
export type GrantPart = (typeof GRANT_PARTS)[number]["key"];
export const isGrantPart = (x: unknown): x is GrantPart => GRANT_PARTS.some((p) => p.key === x);

/** line: one short answer. text: a paragraph or more, which can have a shorter version. date: a day, copied as MM/DD/YYYY. */
export type AnswerKind = "line" | "text" | "date";
export interface GrantQuestion {
  key: string; part: GrantPart; label: string; kind: AnswerKind;
  /** What forms mean by it. */
  hint?: string;
  /** It never goes out of date, so it is enough that someone says it is right once. */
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
    ["served", "line", "Veterans served last year"],
    ["outcomes", "text", "Results that can be measured"],
    ["measured", "text", "How results are measured"],
    ["demographics", "text", "Who the people served are", "Totals by age, branch or gender, and nothing for a group under 5."],
  ]),
  ...q("money", [
    ["budget", "line", "This year's budget"],
    ["sources", "text", "Where the money comes from"],
    ["funders", "text", "Other funders and amounts", "Grants won in the last 12 months."],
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
  /** Whoever saved this version said that it is right. When and who are changedOn and changedBy. */
  confirmed: boolean;
  changedOn: string; changedBy: string | null;
}
export interface GrantAnswerList { today: string; answers: GrantAnswer[] }
/** key null: a question of someone's own. seen: the version on the screen, or null when there was none. */
export interface GrantAnswerSave extends Pick<GrantAnswer, "part" | "question" | "answer" | "short" | "source" | "asOf" | "note" | "check" | "confirmed"> { key: string | null; seen: string | null }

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

/** A typed answer is asked about again after this many days, unless it never changes. */
export const CONFIRM_DAYS = 183;
const daysOld = (day: string, today: string): number => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
/** Someone said it is right, and not too long ago. A tax return that was filed doesn't change either. */
export const isConfirmed = (a: GrantAnswer, today: string): boolean => a.confirmed && (!!questionOf(a.key)?.lasts || yearOf(a.key) !== null || daysOld(a.changedOn, today) <= CONFIRM_DAYS);

/** An answer that updates by itself. day: the day it was counted or read. */
export interface LiveAnswer { answer: string; source: string; day: string; note: string | null }
/** waiting: the questions still being counted. off: how two sources differ, by question. */
export interface LiveParts { live: Partial<Record<string, LiveAnswer>>; waiting: readonly string[]; off: Partial<Record<string, string[]>> }
const NOTHING_LIVE: LiveParts = { live: {}, waiting: [], off: {} };

/** One line of the page: a question, with what someone typed (a) and what updates by itself (live). */
export interface GrantRow {
  key: string; part: GrantPart; label: string; kind: AnswerKind; hint: string | null; own: boolean;
  a: GrantAnswer | null; live: LiveAnswer | null; waiting: boolean; off: string[];
}
/** Every question in the page's order: the ones forms ask, then the ones people added. */
export function rowsOf(answers: GrantAnswer[], { live, waiting, off }: LiveParts = NOTHING_LIVE): GrantRow[] {
  const have = new Map(answers.map((a) => [a.key, a]));
  return [
    ...GRANT_QUESTIONS.map((x) => ({
      key: x.key, part: x.part, label: x.label, kind: x.kind, hint: x.hint ?? null, own: false,
      a: have.get(x.key) ?? null, live: live[x.key] ?? null, waiting: !live[x.key] && waiting.includes(x.key), off: off[x.key] ?? [],
    })),
    ...answers.filter((a) => !BY_KEY.has(a.key) && yearOf(a.key) === null).sort((a, b) => a.question.localeCompare(b.question))
      .map((a) => ({ key: a.key, part: a.part, label: a.question, kind: "text" as const, hint: null, own: true, a, live: null, waiting: false, off: [] })),
  ];
}
/** Nobody has answered it, and nothing counts it. */
export const isGap = (r: GrantRow): boolean => !r.a?.answer && !r.live && !r.waiting;
/** Not safe to use as it is: someone said to check it, or two sources differ. */
export const needsCheck = (r: GrantRow): boolean => r.off.length > 0 || (!!r.a?.answer && r.a.check);
/** Typed, and nobody has said lately that it is still right. */
export const toConfirm = (r: GrantRow, today: string): boolean => !!r.a?.answer && !needsCheck(r) && !isConfirmed(r.a, today);
/** The answer that updates by itself where there is one, else what someone typed. */
export const bestOf = (r: GrantRow): string | null => r.live?.answer ?? (r.a?.answer ? copied(r.kind, r.a.answer) : null);

/** One year of money. check: someone has to look at it before it is used. */
export interface YearMoney { year: number; f: YearFigures | null; check: boolean }
/** Every answer as plain text. One that has to be checked first says so. */
export function allAsText(rows: GrantRow[], years: YearMoney[]): string {
  const said = (label: string, check: boolean, text: string) => `${label}${check ? " (check first)" : ""}\n${text}`;
  const lines = (f: YearFigures) => YEAR_LINES.flatMap(({ key, label }) => (f[key] === null ? [] : [`${label}: ${key === "employees" ? f[key] : dollars(f[key])}`])).join("\n");
  const money = years.flatMap(({ year, f, check }) => (f ? [said(`Figures for ${year}`, check, lines(f))] : []));
  return GRANT_PARTS.flatMap((p) => {
    const mine = [...(p.key === "money" ? money : []), ...rows.flatMap((r) => { const t = r.part === p.key ? bestOf(r) : null; return t ? [said(r.label, needsCheck(r), t)] : []; })];
    return mine.length ? [`${p.title.toUpperCase()}\n\n${mine.join("\n\n")}`] : [];
  }).join("\n\n\n");
}
export const dollars = (n: number): string => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
