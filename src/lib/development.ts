// The Development and Donor Geography pages: data shared by the Worker (worker/development.ts) and the pages, so both
// read the same shapes. Types and plain lists only (the Worker has no DOM).
//
// Never in any of these: a street address, a ZIP code, an email address, a phone number, a shop customer's name,
// a participant's name or anything about their program records. Donor names appear only on the Development page,
// to staff holding the WCF Development permission set in Salesforce.

/** Counties with fewer donors or orders than this show as "fewer than 5", never the number. */
export const COUNTY_MIN = 5;

/** What WCF_AppDevelopment calls money that isn't on a campaign. */
export const NO_CAMPAIGN = "No campaign";

export interface Money { amount: number; gifts: number; donors: number }

export interface GiftRow {
  date: string | null; donor: string; donorUrl: string | null; giftUrl: string | null;
  amount: number; type: string; campaign: string | null; recurring: boolean;
}
export interface GiftsBlock {
  available: boolean; truncated: boolean;
  yearToDate: Money; lastYearToDate: Money; lastYear: Money; recent: Money; recentDays: number;
  months: (Money & { month: string })[]; types: (Money & { type: string })[]; campaigns: (Money & { campaign: string })[];
  recentGifts: GiftRow[];
  /** How many wait on the Thank-yous list. null when Salesforce didn't say. */
  thanksToDo: number | null;
  /** Payments to sort: every one nobody has said is a gift or not, whatever its year. They are in none of these totals. */
  unsorted: { count: number; amount: number };
}
/** Who gave in the last 12 months. */
export interface DonorsBlock {
  available: boolean;
  donors: number; gifts: number; amount: number;
  /** Donors whose first gift ever came in these 12 months; donors who gave more than once in them. */
  fresh: number; again: number;
  /** The middle gift, and the largest one. */
  typical: number; largest: number;
  recurring: Money;
  months: { month: string; fresh: number; back: number }[];
  /** Gifts by size: least is the smallest amount in the band. */
  sizes: { least: number; amount: number; gifts: number }[];
  /** The ten donors who gave the most, and what they gave together. */
  top: { donor: string; donorUrl: string | null; amount: number; gifts: number; since: string | null }[];
  topAmount: number;
}
export interface LapsedRow { donor: string; donorUrl: string | null; lastGiftOn: string | null; lastGift: number; priorYear: number }
export interface LapsedBlock {
  available: boolean;
  /** Donors who gave 13-24 months ago and not in the last 12 months. */
  count: number;
  /** How many of them are left off the list: October 2026 import, deceased, do not contact. */
  leftOff: number;
  /** Not in count: donors with a payment from the last 12 months that nobody has sorted yet. */
  waiting: number;
  rows: LapsedRow[];
  priorDonors: number; retained: number; newOrReturning: number;
}
export interface RecurringRow {
  url: string | null; donor: string; amount: number; schedule: string; status: string; reason: string | null;
  failedPayments: number; lastPaidOn: string | null; nextOn: string | null; endedOn: string | null;
}
export interface RecurringBlock {
  available: boolean; active: number; monthlyValue: number; newThisMonth: number;
  attention: RecurringRow[]; ended: RecurringRow[]; endedDays: number;
}
export interface DevelopmentOverview { asOf: string; today: string | null; gifts: GiftsBlock; donors: DonorsBlock; lapsed: LapsedBlock; recurring: RecurringBlock }

export interface SignupsData {
  available: boolean; asOf: string;
  subscribed: number | null; unsubscribedAll: number | null; cleaned: number | null;
  /** Last 12 months, from Mailchimp's daily list totals: subscribes, people added another way (imports), unsubscribes. */
  signups: number; added: number; unsubscribes: number;
  months: { month: string; signups: number; added: number; unsubscribes: number }[];
}

export interface ShopData {
  /** configured: the shop's read-only key is set. available: the shop answered. */
  configured: boolean; available: boolean; asOf: string;
  yearToDate: { orders: number; sales: number }; recent: { orders: number; sales: number }; recentDays: number;
  months: { month: string; orders: number; sales: number }[];
  waitingToShip: number; refunds: { orders: number; amount: number };
  topProducts: { name: string; quantity: number; sales: number }[];
  truncated: boolean;
}

export type GeoShow = "donors" | "shop";
export type GeoLevel = "state" | "county";
export type GeoMonths = 12 | 24;
export interface GeoRow {
  /** A state's 2-letter code, or a county's 5-digit FIPS code. */
  code: string;
  /** Donors (or orders). null = fewer than COUNTY_MIN, not shown. */
  count: number | null;
  /** Given (or spent), by state only. */
  amount: number | null;
}
export interface GeographyData {
  available: boolean; asOf: string; show: GeoShow; level: GeoLevel; months: GeoMonths;
  /** Everyone counted, including those not on the map. */
  total: number; rows: GeoRow[];
  /** Outside the U.S., no usable state, or (county view) no ZIP code that places them in a county. */
  abroad: number; unknown: number; unplaced: number;
  truncated: boolean; configured: boolean;
}

export interface GrantRow {
  url: string | null; name: string; funder: string | null; stage: string; requested: number;
  decisionOn: string | null; nextDueOn: string | null; renewal: boolean; owner: string | null; overdue: boolean;
}
export interface GrantsData {
  available: boolean; asOf: string; today: string | null;
  open: GrantRow[]; stages: { stage: string; count: number; requested: number }[];
  awarded: { url: string | null; name: string; funder: string | null; amount: number; awardedOn: string | null; periodEndsOn: string | null }[];
  awardedTotal: number; declined: number;
  ending: { url: string | null; name: string; funder: string | null; amount: number; periodEndsOn: string | null }[];
  deliverables: {
    available: boolean; days: number;
    rows: { url: string | null; type: string; dueOn: string | null; overdue: boolean; grant: string | null; funder: string | null }[];
  };
}

export type OutcomesPeriod = "ytd" | "last-year" | "12m" | "all";
export const OUTCOME_PERIODS: { key: OutcomesPeriod; label: string }[] = [
  { key: "ytd", label: "This year" },
  { key: "12m", label: "Last 12 months" },
  { key: "last-year", label: "Last year" },
  { key: "all", label: "All time" },
];
/** The funder report: whole-number counts only. */
export interface OutcomesData {
  asOf: string; period: OutcomesPeriod; from: string | null; to: string | null;
  resiliency: { intakes: number; classesStarted: number; enrolled: number; finished: number; checkins: number; checkinPeople: number };
  serviceDog: { applications: number; placements: number; handlers: number; activePlacementsNow: number; dogsInTrainingNow: number };
  community: { signups: number; people: number };
  people: { served: number; states: number };
}

/** States, DC and territories, by 2-letter code, with the FIPS code the map uses. */
export const STATES: Record<string, { name: string; fips: string }> = {
  AL: { name: "Alabama", fips: "01" }, AK: { name: "Alaska", fips: "02" }, AZ: { name: "Arizona", fips: "04" },
  AR: { name: "Arkansas", fips: "05" }, CA: { name: "California", fips: "06" }, CO: { name: "Colorado", fips: "08" },
  CT: { name: "Connecticut", fips: "09" }, DE: { name: "Delaware", fips: "10" }, DC: { name: "District of Columbia", fips: "11" },
  FL: { name: "Florida", fips: "12" }, GA: { name: "Georgia", fips: "13" }, HI: { name: "Hawaii", fips: "15" },
  ID: { name: "Idaho", fips: "16" }, IL: { name: "Illinois", fips: "17" }, IN: { name: "Indiana", fips: "18" },
  IA: { name: "Iowa", fips: "19" }, KS: { name: "Kansas", fips: "20" }, KY: { name: "Kentucky", fips: "21" },
  LA: { name: "Louisiana", fips: "22" }, ME: { name: "Maine", fips: "23" }, MD: { name: "Maryland", fips: "24" },
  MA: { name: "Massachusetts", fips: "25" }, MI: { name: "Michigan", fips: "26" }, MN: { name: "Minnesota", fips: "27" },
  MS: { name: "Mississippi", fips: "28" }, MO: { name: "Missouri", fips: "29" }, MT: { name: "Montana", fips: "30" },
  NE: { name: "Nebraska", fips: "31" }, NV: { name: "Nevada", fips: "32" }, NH: { name: "New Hampshire", fips: "33" },
  NJ: { name: "New Jersey", fips: "34" }, NM: { name: "New Mexico", fips: "35" }, NY: { name: "New York", fips: "36" },
  NC: { name: "North Carolina", fips: "37" }, ND: { name: "North Dakota", fips: "38" }, OH: { name: "Ohio", fips: "39" },
  OK: { name: "Oklahoma", fips: "40" }, OR: { name: "Oregon", fips: "41" }, PA: { name: "Pennsylvania", fips: "42" },
  RI: { name: "Rhode Island", fips: "44" }, SC: { name: "South Carolina", fips: "45" }, SD: { name: "South Dakota", fips: "46" },
  TN: { name: "Tennessee", fips: "47" }, TX: { name: "Texas", fips: "48" }, UT: { name: "Utah", fips: "49" },
  VT: { name: "Vermont", fips: "50" }, VA: { name: "Virginia", fips: "51" }, WA: { name: "Washington", fips: "53" },
  WV: { name: "West Virginia", fips: "54" }, WI: { name: "Wisconsin", fips: "55" }, WY: { name: "Wyoming", fips: "56" },
  AS: { name: "American Samoa", fips: "60" }, GU: { name: "Guam", fips: "66" }, MP: { name: "Northern Mariana Islands", fips: "69" },
  PR: { name: "Puerto Rico", fips: "72" }, VI: { name: "U.S. Virgin Islands", fips: "78" },
  AA: { name: "Armed Forces Americas", fips: "" }, AE: { name: "Armed Forces Europe", fips: "" }, AP: { name: "Armed Forces Pacific", fips: "" },
};
