// Giving histories and donor thank-yous: the shapes the Worker sends (worker/giving.ts) and the few rules both sides
// share. What counts as a gift is decided in Salesforce (WCF_Giving), never here.

/** One amount a donor gave, or goods they donated. */
export interface GivingGift {
  /** YYYY-MM-DD the money came in. */
  on: string;
  /** "Gift", "Recurring gift", "Major Gift", "In-Kind Gift" ... */
  kind: string;
  /** What WCF kept, after any refund. 0 for goods: the donor values those, not WCF. */
  amount: number;
  refunded: number;
  /** Part gift, part purchase (a dinner ticket, say): value is what they got in return. */
  part: boolean;
  value: number;
  goods: boolean;
  description: string | null;
}

export interface GivingHistory {
  name: string;
  address: string[];
  /** YYYY-MM-DD, Eastern. */
  today: string;
  gifts: GivingGift[];
}

/** One year of a donor's giving, in the three groups the page and the PDF show. */
export interface GivingYear {
  year: number;
  /** Whole gifts of money. */
  full: GivingGift[];
  fullTotal: number;
  part: GivingGift[];
  partPaid: number;
  partValue: number;
  goods: GivingGift[];
  /** Whole gifts plus the gift part of part gifts. */
  total: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: GivingGift[], of: (g: GivingGift) => number) => cents(xs.reduce((t, g) => t + of(g), 0));
export const yearOf = (ymd: string): number => Number(ymd.slice(0, 4));

export function givingYear(gifts: GivingGift[], year: number): GivingYear {
  const mine = gifts.filter((g) => yearOf(g.on) === year).sort((a, b) => a.on.localeCompare(b.on));
  const goods = mine.filter((g) => g.goods), part = mine.filter((g) => !g.goods && g.part), full = mine.filter((g) => !g.goods && !g.part);
  const fullTotal = sum(full, (g) => g.amount), partPaid = sum(part, (g) => g.amount), partValue = sum(part, (g) => Math.min(g.value, g.amount));
  return { year, full, fullTotal, part, partPaid, partValue, goods, total: cents(fullTotal + partPaid - partValue) };
}

/** The years with something in them, newest first. */
export const givingYears = (gifts: GivingGift[]): number[] => [...new Set(gifts.map((g) => yearOf(g.on)))].sort((a, b) => b - a);

export const historyFile = (year: number): string => `WCF-Giving-History-${year}.pdf`;

/** Always with cents: these are figures for someone's taxes. */
export const exact = (n: number): string => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The words on the yearly PDF. TAX and FLORIDA are the ones on WCF's receipts (Salesforce: WCF_Thanks, WCF_DonationReceipt);
// a test checks they are the same. TAX came from WCF's attorney: change it only when WCF says so, in all three places.
export const TAX = "Please keep this written acknowledgment of your donation for your tax records. The IRS will no longer accept your canceled check as proof of any donation of $250 or more. "
  + "Changes in tax law also require us to estimate the value of goods or services, if any, that have been rendered to you in return for your contribution and to remind you that your contribution "
  + "is deductible only to the extent that it exceeds what we have provided. For your records, our Federal Tax-Exemption number is 81-4094917.";
export const FLORIDA = "Warriors Choice Foundation, Inc., Florida registration number CH59368. A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED "
  + "FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE (800-435-7352) WITHIN THE STATE OR AT WWW.FDACS.GOV. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.";
/** Where donors write about their gifts (the address on WCF's receipts). */
export const GIVING_EMAIL = "communityrelations@warriorschoice.org";
export const NO_GOODS = "No goods or services were provided in return for these gifts.";

// ── staff ────────────────────────────────────────────────────────────────────

export const ANSWERS = ["Gift", "Part gift", "Not a gift"] as const;
export type GiftAnswer = (typeof ANSWERS)[number];
export type GiftProblem = "no_amount" | "not_paid" | "refunded" | "disputed" | "unconfirmed";
export const PROBLEMS: readonly GiftProblem[] = ["no_amount", "not_paid", "refunded", "disputed", "unconfirmed"];

/** One payment as staff see it, with what the app takes it to be. */
export interface GiftRecord {
  id: string;
  /** Opens it in Salesforce. */
  url: string | null;
  record: string;
  donorId: string | null;
  donor: string;
  org: boolean;
  on: string;
  kind: string;
  amount: number;
  refunded: number;
  value: number;
  goods: boolean;
  description: string | null;
  campaign: string | null;
  /** null: nobody has said yet, and the record doesn't make it plain. */
  what: GiftAnswer | null;
  /** Staff said so (it isn't the app's own reading of the record). */
  answered: boolean;
  /** Waits for staff before the donor sees it. */
  asks: boolean;
  problem: GiftProblem | null;
}

export interface DonorRow { id: string; name: string; org: boolean; gifts: number; total: number; waiting: number }
/** missing: how many more there are than one answer holds. */
export interface DonorsData { asOf: string; today: string; year: number; donors: DonorRow[]; toCheck: GiftRecord[]; truncated: boolean; missing: { toCheck: number; donors: number } }
export interface DonorData extends GivingHistory { id: string; org: boolean; asOf: string; url: string | null; records: GiftRecord[]; truncated: boolean; missing: number; firstName: string | null; cantEmail: CantEmail | null; /** Newest first. */ thankable: ThankableGift[] }

/** A gift that a thank-you email can name. One paid in parts is here once for each part. */
export interface ThankableGift {
  id: string;
  on: string;
  /** The part that was a gift. 0 for goods. */
  amount: number;
  goods: boolean;
  /** The sentence the email opens with. Salesforce writes it (WCF_Thanks.says) and nobody types it. */
  says: string;
  /** The day someone was last thanked for it. */
  thankedOn: string | null;
}
export interface GiftNamed { gift: string; says: string }
export const SAYS_MAX = 250;
/** Closes an email that names a gift: the same as WCF_Thanks.NOT_A_RECEIPT. */
export const NOT_A_RECEIPT = "This is a thank-you note, not a tax receipt.";

/** A donor that matches what someone typed, with the latest gift to thank them for. by: what matched. */
export interface FoundDonor {
  id: string; name: string; org: boolean; place: string | null; by: (typeof FOUND_BY)[number];
  last: { on: string; amount: number; goods: boolean } | null;
  /** Payments nobody has sorted yet. */
  waiting: number;
  cantEmail: CantEmail | null;
}
export const FOUND_BY = ["name", "email", "phone"] as const;
export interface FoundDonors { people: FoundDonor[] }

/** Why a donor can't be written to from the app. Salesforce decides (WCF_Thanks.cantEmail) and says it again when Send is pressed. */
export const CANT_EMAIL = ["no_contact", "do_not_contact", "imported", "no_email", "opted_out", "no_gift"] as const;
export type CantEmail = (typeof CANT_EMAIL)[number];
export const CANT_EMAIL_TEXT: Record<CantEmail, string> = {
  no_contact: "An organization gave this and no person is named on it, so there is nobody to email from here.",
  do_not_contact: "Marked do not contact in Salesforce, so they can’t be emailed.",
  imported: "This contact came from the October 2026 import, which is never used for outreach, so they can’t be emailed.",
  no_email: "No email address in Salesforce. Add one there, then refresh this page.",
  opted_out: "They opted out of email. A call or a card is fine.",
  no_gift: "Nothing here counts as a gift yet, so there is nothing to thank them for.",
};

export const THANKS_KINDS = ["Gift to mail", "Email", "Personal thank-you"] as const;
export type ThanksKind = (typeof THANKS_KINDS)[number];
/** What staff read. "Gift to mail" is the value Salesforce keeps, but on these pages a gift is what the donor gave. */
export const THANKS_KIND_TEXT: Record<ThanksKind, string> = { "Gift to mail": "Item to mail", Email: "Thank-you email", "Personal thank-you": "Personal thank-you" };
export const THANKS_WHENS = ["First gift", "One gift", "Year total"] as const;
export type ThanksWhen = (typeof THANKS_WHENS)[number];
export const SKIP_REASONS = ["Already thanked", "No address", "Donor asked us not to", "Not a gift", "Other"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

interface ThanksBase {
  id: string;
  kind: ThanksKind;
  donorId: string | null;
  donor: string;
  org: boolean;
  /** The person at an organization. */
  attention: string | null;
  item: string | null;
  /** "One gift of $500.00" */
  reason: string | null;
  byHand: boolean;
  /** Why an email didn't go by itself. */
  problem: string | null;
  /** YYYY-MM-DD it was added. */
  on: string;
}
export interface ThanksToDo extends ThanksBase {
  failed: boolean;
  address: string[];
  /** How an email to them would greet them. */
  firstName: string | null;
  cantEmail: CantEmail | null;
  giftOn: string | null;
  /** The gift it is about. null for a year's total, which is about several. */
  giftId: string | null;
  /** The gift was given back, or turned out not to be one. */
  warning: boolean;
}
export interface ThanksSettled extends ThanksBase { skipped: boolean; doneOn: string | null; doneBy: string | null; tracking: string | null; skipReason: SkipReason | null; /** Of an email someone here wrote. */ subject: string | null }
export interface ThanksData { asOf: string; settledDays: number; toDo: ThanksToDo[]; settled: ThanksSettled[]; missing: { mail: number; own: number; settled: number } }

export interface ThanksRule {
  id: string;
  name: string;
  kind: ThanksKind;
  when: ThanksWhen;
  minimum: number;
  item: string | null;
  itemCost: number | null;
  /** null: THANKS_SUBJECT. */
  subject: string | null;
  message: string | null;
  active: boolean;
  since: string | null;
  checkedAt: string | null;
}
export interface RulesData { asOf: string; today: string; canChange: boolean; rules: ThanksRule[] }
export type RuleInput = Pick<ThanksRule, "name" | "kind" | "when" | "minimum" | "item" | "itemCost" | "subject" | "message" | "active"> & { id?: string };

/** An email staff wrote and saved to use again. Using one copies its words, so changing it later never changes a rule. */
export interface SavedThanks { id: string; name: string; subject: string; message: string }
export interface SavedData { saved: SavedThanks[] }
export interface Note extends Partial<GiftNamed> { donor: string; thanks: string | null; subject: string; message: string }
/** The subject when a rule has none of its own (WCF_Thanks.SUBJECT). */
export const THANKS_SUBJECT = "Thank you from Warriors Choice Foundation";
/** How the emails open: the same as WCF_Thanks.greeting. */
export const greeting = (firstName: string | null): string => (firstName?.trim() ? `Dear ${firstName.trim()},` : "Hello,");

export const RULE_MAX = { name: 80, item: 120, subject: 100, message: 2000, money: 1_000_000 };

/**
 * IRS limits for a thank-you item with WCF's name or logo on it: at or under this cost, for a gift of at least this much, it
 * doesn't lower what the donor can deduct (Rev. Proc. 2025-32 for 2026, 2026-35 for 2027). New figures come out every fall.
 */
export const TOKEN_ITEM: Record<number, { cost: number; gift: number }> = { 2026: { cost: 13.9, gift: 69.5 }, 2027: { cost: 14.33, gift: 71.65 } };

/** "One gift of $250 or more", "First gift", "$1,000 or more in a calendar year" */
export function ruleWhen(r: Pick<ThanksRule, "when" | "minimum">): string {
  const least = r.minimum.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(r.minimum) ? 0 : 2 });
  if (r.when === "Year total") return `${least} or more in a calendar year`;
  if (r.when === "First gift") return r.minimum > 0 ? `First gift, of ${least} or more` : "First gift";
  return r.minimum > 0 ? `One gift of ${least} or more` : "Every gift";
}
