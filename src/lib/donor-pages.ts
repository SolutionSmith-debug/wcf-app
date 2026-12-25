// What donors read about WCF's money and what they can sponsor. Shared by the donor pages (/member/impact, /member/sponsor),
// the staff page that keeps them (/donor-pages) and the Worker.
//
// Seth, Dec 23 2026: "a display that shows where the funds go and how we use them, and also allow donors to sponsor
// specific dogs or events or things." Donors only ever read figures someone published with a note of who approved them, and
// only listings that can be sponsored today, or that they gave to themselves.

import { typedAmount } from "./format";

// ── where the money goes ─────────────────────────────────────────────────────

/** The three ways a charity's spending is counted on its tax return, as Salesforce names them. */
export const PARTS = ["Programs", "Administration", "Fundraising"] as const;
export type Part = (typeof PARTS)[number];
export const PART_NAME: Record<Part, string> = { Programs: "Programs", Administration: "Running WCF", Fundraising: "Raising money" };
/** What each one means, for someone who has never read a tax return. */
export const PART_MEANS: Record<Part, string> = {
  Programs: "Service dogs, the Resiliency Program and events for veterans and first responders.",
  Administration: "What keeps the doors open: accounting, insurance, bank and office costs.",
  Fundraising: "What it costs to raise the money: fundraising events and asking for gifts.",
};

export interface FundLine { label: string; amount: number }
export interface FundPart { part: Part; amount: number; text: string | null; lines: FundLine[] }
export interface FundReport {
  period: string;
  starts: string | null;
  ends: string | null;
  source: string;
  link: string | null;
  parts: FundPart[];
}
export interface MemberImpact { reports: FundReport[] }

export const FUND_MAX = { period: 40, source: 120, link: 255, text: 600, label: 80, lines: 12, money: 99_999_999, approval: 255, approvalMin: 10 } as const;

export const totalOf = (r: Pick<FundReport, "parts">): number => cents(r.parts.reduce((n, p) => n + p.amount, 0));
/** A share as whole percent. Each is rounded by itself, so three of them can add up to 99 or 101. */
export function percentOf(amount: number, total: number): string {
  if (total <= 0) return "0%";
  const p = (amount / total) * 100;
  if (amount > 0 && p < 0.5) return "under 1%";
  // A part that isn't all of the spending never reads "100%", however close it is: that would say the other parts got nothing.
  if (amount < total && p >= 99.5) return "over 99%";
  return `${Math.round(p)}%`;
}
/** What a part's lines leave out, so what is listed never looks like all of it. */
export const restOf = (p: Pick<FundPart, "amount" | "lines">): number => cents(p.amount - p.lines.reduce((n, l) => n + l.amount, 0));
/** Rounded to the cent. The + 0 turns JavaScript's "-0" into 0. */
export const cents = (n: number): number => Math.round(n * 100) / 100 + 0;

// ── sponsorships ─────────────────────────────────────────────────────────────

export const KINDS = ["Dog", "Program", "Event", "Item"] as const;
export type Kind = (typeof KINDS)[number];
export const CARE_STAGES = { Intake: "new to WCF", "In Kennel": "in WCF's care", "In Training": "in training" } as const;
export type DogCareStage = keyof typeof CARE_STAGES;

export interface SponsorDog { sex: "Male" | "Female" | null; breed: string | null; born: string | null; stage: DogCareStage | null }
/** What anyone may read of a listing. */
export interface ListingWords {
  /** SP-0001: goes with the gift, so it is counted for the right dog, program, event or item. */
  code: string;
  kind: Kind;
  title: string;
  story: string | null;
  purpose: string | null;
  fallback: string | null;
  goal: number | null;
  raised: number;
  ends: string | null;
  news: string | null;
  newsOn: string | null;
  photo: boolean;
  dog: SponsorDog | null;
  event: { start: string | null; end: string | null } | null;
}

// Photos and videos of what the gifts pay for (A.J. and Seth, Dec 23 2026). Photos are Salesforce Files. A video is in the
// app's own storage, which has to stay inside Cloudflare's free allowance, so it is short, and its still picture is what
// a page shows until someone presses play.
export const MEDIA_MAX = { photos: 24, videos: 4, caption: 160 } as const;
export const SPONSOR_VIDEO_BYTES = 100 * 1024 * 1024;
export type MediaKind = "photo" | "video";
export interface MediaWords { kind: MediaKind; caption: string; on: string | null }
/** One as a page shows it, whichever side it is on. */
export interface ShownMedia extends MediaWords { key: string; picture: string; video: string | null }

export interface Sponsorship extends ListingWords {
  /** Newest first. Each ref opens that one picture for this donor alone. */
  media: (MediaWords & { ref: string })[];
  /** Names the listing for this donor alone, for its photo. */
  ref: string;
  state: "open" | "funded" | "closed";
  /** This donor's own gifts to it, as charged, refunds taken off. */
  mine: number;
  /** WCF's donation form with the code filled in. null = not taken online yet. */
  give: string | null;
}
/** One monthly gift that is still running, and what it goes to. Only ever the donor's own. */
export interface MonthlyGift {
  /** What was charged last time. */
  amount: number;
  since: string;
  last: string;
  /** All of it so far, refunds taken off. */
  given: number;
  /** The listing it was given for; null = WCF uses it where it is needed. */
  code: string | null;
}
export interface MemberSponsor { listings: Sponsorship[]; monthly: MonthlyGift[] }

/** How far along a goal is. Rounded down, so it never says 100% before it is. Null without a goal. */
export function progress(l: Pick<ListingWords, "goal" | "raised">): { percent: number; left: number } | null {
  if (!l.goal) return null;
  return { percent: Math.min(100, Math.floor((cents(l.raised) / l.goal) * 100 + 1e-9)), left: Math.max(0, cents(l.goal - l.raised)) };
}
/** The last day to give, for a card's "Open until" line: only while a gift can still be made. A closed or fully sponsored card never says it is open. */
export const openUntil = (l: Pick<ListingWords, "ends" | "goal" | "raised">, closed: boolean): string | null =>
  closed || (l.goal !== null && l.raised >= l.goal) ? null : l.ends;
/** What can be given to today, the closest to its goal first, then those without one. */
export const nearest = <T extends Pick<Sponsorship, "goal" | "raised" | "state" | "title">>(ls: T[]): T[] =>
  ls.filter((l) => l.state === "open").sort((a, b) => Number(!!b.goal) - Number(!!a.goal) || (b.goal ? b.raised / b.goal : 0) - (a.goal ? a.raised / a.goal : 0) || a.title.localeCompare(b.title));

export const LISTING_MAX = { title: 80, story: 1500, purpose: 255, fallback: 255, news: 600 } as const;

/** "Female Belgian Malinois, about 14 months old". today: YYYY-MM-DD. */
export function dogLine(d: SponsorDog, today: string): string {
  const who = [d.sex, d.breed].filter(Boolean).join(" ");
  const age = ageOf(d.born, today);
  return [who, age].filter(Boolean).join(", ");
}
function ageOf(born: string | null, today: string): string {
  if (!born) return "";
  const months = (Number(today.slice(0, 4)) - Number(born.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(born.slice(5, 7)) - (today.slice(8) < born.slice(8) ? 1 : 0);
  if (!Number.isFinite(months) || months < 1 || months > 300) return "";
  if (months < 24) return `about ${months} month${months === 1 ? "" : "s"} old`;
  return `about ${Math.floor(months / 12)} years old`;
}

// ── the staff side ───────────────────────────────────────────────────────────

export interface StaffReport extends FundReport {
  id: string;
  version: string;
  status: "Draft" | "Published";
  approval: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
}
export interface StaffFunds { asOf: string | null; reports: StaffReport[] }
export type ReportInput = FundReport;

/** Why a listing can't be sponsored right now. Staff read these; donors never do. */
export const STOPPED = {
  no_dog: "The dog's record is gone from Salesforce.",
  dog_matched: "Someone is matched with this dog now, so no one can sponsor it: the gift would be for that person. Only people who already gave still see it.",
  dog_left: "This dog isn't in WCF's care or training any more, so no one can sponsor it. Only people who already gave still see it.",
  event_off: "This event is over, or the app doesn't show it, so no one can sponsor it. Only people who already gave still see it.",
  ended: "Its last day has passed, so no one can sponsor it. Only people who already gave still see it.",
  funded: "It reached its goal. Donors see it as fully sponsored, with no button.",
} as const;
export type Stopped = keyof typeof STOPPED;
export const isStopped = (x: unknown): x is Stopped => typeof x === "string" && Object.hasOwn(STOPPED, x);

export interface StaffListing extends ListingWords {
  media: (MediaWords & { id: string })[];
  id: string;
  version: string;
  status: "Draft" | "Open" | "Closed";
  stopped: Stopped | null;
  /** Someone has given: what they were told can't change. */
  locked: boolean;
  /** Checks and cash that didn't come through the website. */
  other: number | null;
  dogId: string | null;
  dogName: string | null;
  eventId: string | null;
  eventName: string | null;
  openedAt: string | null;
  openedBy: string | null;
}
export interface DogChoice { id: string; name: string; sex: string | null; breed: string | null; stage: string | null }
export interface EventChoice { id: string; name: string; start: string | null }
export interface StaffSponsors {
  asOf: string | null;
  listings: StaffListing[];
  dogs: DogChoice[];
  events: EventChoice[];
  /** Whether WCF's donation form is ready to take a gift for each kind. Off = donors see how to email instead of a button. */
  forms: { dog: boolean; other: boolean };
}
export interface ListingInput {
  kind: Kind;
  title: string;
  story: string | null;
  purpose: string | null;
  fallback: string | null;
  goal: number | null;
  other: number | null;
  ends: string | null;
  news: string | null;
  dog: string | null;
  event: string | null;
}

/** Where a listing stands, in a word or two for a list. */
export const standing = (l: Pick<StaffListing, "status" | "stopped">): string =>
  l.status === "Draft" ? "Draft" : l.status === "Closed" ? "Closed" : !l.stopped ? "Open to donors" : l.stopped === "funded" ? "Fully sponsored" : "Stopped";

/**
 * What staff read on a listing's Save button and after a save. A closed listing is no draft: Salesforce still sends it, whole, to
 * everyone who gave to it (WCF_MemberDonorPages.visible), so they see a change at once.
 */
export const saveWords = (status: StaffListing["status"] | undefined): { button: string; done: string } =>
  status === "Open" ? { button: "Save changes", done: "Saved. Donors see the change now." }
    : status === "Closed" ? { button: "Save changes", done: "Saved. The people who gave to it see the change now." }
    : { button: "Save draft", done: "Saved. Donors don't see it until you open it." };

/**
 * A listing as the donors who still see it get it, for the staff page's "See it as donors do". One that is closed, or open but stopped
 * by anything except reaching its goal, is the closed card: no goal, no last day, and nothing on where the dog is, as Salesforce
 * sends it to them (WCF_MemberDonorPages.visible). A draft shows as it will look once it is open.
 */
export function asDonorsSee<T extends Pick<StaffListing, "status" | "stopped" | "dog">>(l: T): { l: T; closed: boolean } {
  const closed = l.status === "Closed" || (l.status === "Open" && l.stopped !== null && l.stopped !== "funded");
  return { l: closed && l.dog ? { ...l, dog: { ...l.dog, stage: null } } : l, closed };
}

export interface SponsorTotals {
  /** Everything donors were ever offered, open ones first, the closest to its goal at the top of each group. */
  offered: StaffListing[];
  /** Given toward all of them. */
  given: number;
  byKind: { kind: Kind; given: number }[];
  /** What can be sponsored today, and what its goals still need. */
  open: number;
  left: number;
  /** Open, but something stopped it that staff should look at. Reaching the goal is good news, not a problem. */
  stopped: StaffListing[];
}
/** Sponsorships added up for the Finances page. Drafts are left out: donors never saw them. */
export function sponsorTotals(listings: StaffListing[]): SponsorTotals {
  const add = (xs: number[]) => cents(xs.reduce((n, x) => n + x, 0));
  const share = (l: StaffListing) => (l.goal ? l.raised / l.goal : 0);
  const offered = listings.filter((l) => l.status !== "Draft")
    .sort((a, b) => Number(b.status === "Open") - Number(a.status === "Open") || share(b) - share(a) || b.raised - a.raised || a.title.localeCompare(b.title));
  const open = offered.filter((l) => l.status === "Open" && !l.stopped);
  return {
    offered, given: add(offered.map((l) => l.raised)),
    byKind: KINDS.map((kind) => ({ kind, given: add(offered.filter((l) => l.kind === kind).map((l) => l.raised)) })).filter((k) => k.given > 0),
    open: open.length, left: add(open.map((l) => Math.max(0, (l.goal ?? 0) - l.raised))),
    stopped: offered.filter((l) => l.status === "Open" && l.stopped !== null && l.stopped !== "funded"),
  };
}

/** Every rule Salesforce can stop a change with, in plain words. */
export const REFUSALS = {
  changed: "Someone changed this while you had it open. It now shows how things stand. Check it and try again.",
  same_period: "Figures for those same dates are already published. Take those down first.",
  was_published: "Donors have already read these, so they stay on file. Take them down instead.",
  full: "There are as many of these as the app can keep. Ask a Salesforce admin to clear old drafts.",
  media_full: `That's as many as one sponsorship can hold: ${MEDIA_MAX.photos} photos and ${MEDIA_MAX.videos} videos. Take one off first.`,
  has_gifts: "Someone has already given to this. What their gift pays for, what happens if plans change, and which dog or event it is can't change now. To offer something different, close this one and add another.",
  not_ready: "Fill in what it's about, what a gift pays for and what happens if plans change before you open it.",
  dog_matched: "Someone is matched with that dog, or it isn't in WCF's care any more, so it can't be offered.",
  dog_left: "That dog isn't in WCF's care or training any more, so it can't be offered.",
  dog_listed: "That dog already has an open listing.",
  no_dog: "Choose the dog.",
  event_off: "That event is over, or the app doesn't show it. Check it on App events.",
  ended: "Its last day has passed. Change the last day first.",
  funded: "It has already reached its goal. Raise the goal first.",
} as const;
export type Refusal = keyof typeof REFUSALS;
export const isRefusal = (x: unknown): x is Refusal => typeof x === "string" && Object.hasOwn(REFUSALS, x);

// ── what a form may send, checked the same way in the browser and in the Worker ──

/** One line of plain text. */
export const oneLine = (s: string): string => s.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
/** Plain text that keeps its line breaks, two in a row at most. */
export const prose = (s: string): string =>
  s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

const isMoney = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= FUND_MAX.money && cents(n) === n;
export function isDay(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(`${x}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x;
}
/** A full https address on a public site, with nothing in it that could break out of a page. */
export function isLink(x: string): boolean {
  return x.length <= FUND_MAX.link && /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s"<>]*)?$/.test(x);
}

/** "$330,858" or "12.50" as typed; null when it isn't an amount. Empty is null too: say so where it matters. */
export function readMoney(typed: string): number | null {
  const n = typedAmount(typed);
  if (Number.isNaN(n)) return null;
  return isMoney(n) ? n : null;
}

/** What still needs fixing in a report, in the order of the form. Empty = it can be saved. */
export function reportProblems(r: ReportInput): string[] {
  const out: string[] = [];
  if (!r.period || r.period.length > FUND_MAX.period) out.push("Name the period, like 2025.");
  if (!isDay(r.starts) || !isDay(r.ends)) out.push("Give the first and last day the figures cover.");
  else if (r.ends < r.starts) out.push("The last day is before the first day.");
  if (!r.source || r.source.length > FUND_MAX.source) out.push("Say where the figures come from.");
  if (r.link !== null && !isLink(r.link)) out.push("The link must be a full web address starting with https://.");
  for (const part of PARTS) {
    const p = r.parts.find((x) => x.part === part), name = PART_NAME[part];
    if (!p || !isMoney(p.amount)) {
      out.push(`Type the amount for ${name}. Use 0 if there was none.`);
      continue;
    }
    if ((p.text ?? "").length > FUND_MAX.text) out.push(`Shorten the words about ${name}.`);
    if (p.lines.length > FUND_MAX.lines || p.lines.some((l) => !l.label || l.label.length > FUND_MAX.label || !isMoney(l.amount) || l.amount === 0)) out.push(`Under ${name}, each line needs a name and an amount.`);
    else if (restOf(p) < 0) out.push(`The lines under ${name} add up to more than its total.`);
  }
  if (r.parts.length !== PARTS.length || (out.length === 0 && totalOf(r) <= 0)) out.push("The three amounts can't all be 0.");
  return out;
}

/** What still needs fixing in a listing. open: donors already see it, so nothing they rely on can be blank. */
export function listingProblems(l: ListingInput, open = false): string[] {
  const out: string[] = [];
  if (!l.title || l.title.length > LISTING_MAX.title) out.push("Give it a name donors will see.");
  if (l.kind === "Dog" && !l.dog) out.push("Choose the dog.");
  if ((l.story ?? "").length > LISTING_MAX.story) out.push("Shorten what it's about.");
  if ((l.purpose ?? "").length > LISTING_MAX.purpose) out.push("Shorten what a gift pays for.");
  if ((l.fallback ?? "").length > LISTING_MAX.fallback) out.push("Shorten what happens if plans change.");
  if (open && (!l.story || !l.purpose || !l.fallback)) out.push("Donors can see this now, so what it's about, what a gift pays for and what happens if plans change can't be blank.");
  if (l.goal !== null && (!isMoney(l.goal) || l.goal === 0)) out.push("The goal must be an amount in dollars, or blank.");
  if (l.other !== null && !isMoney(l.other)) out.push("Checks and cash must be an amount in dollars, or blank.");
  if (l.ends !== null && !isDay(l.ends)) out.push("Check the last day.");
  if ((l.news ?? "").length > LISTING_MAX.news) out.push("Shorten the news.");
  return out;
}
