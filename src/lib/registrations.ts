// State registrations: where WCF is registered to ask for gifts, and the filings that keep the corporation in good standing (Seth,
// Dec 28 2026). Shared by the Worker (worker/registrations.ts) and the pages. The page records what people filed: it files, signs and
// pays nothing. Salesforce (WCF_AppRegistrations) decides who sees it and when a place needs someone. No browser or Worker globals here.

import { US_STATES } from "./us-states";

export const REG_KINDS = ["charity", "corporate"] as const;
export type RegKind = (typeof REG_KINDS)[number];
export const isRegKind = (x: unknown): x is RegKind => REG_KINDS.some((k) => k === x);

/** The fifty states and DC. */
export const REG_PLACES: [string, string][] = US_STATES.slice(0, 51);
export const placeName = (code: string): string => REG_PLACES.find(([c]) => c === code)?.[1] ?? code;
export const isPlace = (x: unknown): x is string => REG_PLACES.some(([c]) => c === x);

export const STANDINGS = [
  { value: "good", label: "In good standing" },
  { value: "waiting", label: "Filed, no answer yet" },
  { value: "confirm", label: "Check with the state" },
  { value: "fix", label: "Fix now" },
  { value: "none", label: "Not registered" },
  { value: "decide", label: "Decide if it applies" },
  { value: "off", label: "Not needed" },
] as const;
export type Standing = (typeof STANDINGS)[number]["value"];
export const isStanding = (x: unknown): x is Standing => STANDINGS.some((s) => s.value === x);
export const standingLabel = (s: Standing): string => STANDINGS.find((x) => x.value === s)!.label;

/** Whether the state wants a review or audit by an accountant. null = nobody has checked. */
export const REVIEWS = [
  { value: "no", label: "Not needed" },
  { value: "maybe", label: "May be needed" },
  { value: "likely", label: "Likely needed" },
  { value: "yes", label: "Needed" },
] as const;
export type Review = (typeof REVIEWS)[number]["value"];
export const isReview = (x: unknown): x is Review => REVIEWS.some((r) => r.value === x);
export const reviewLabel = (r: Review | null): string => REVIEWS.find((x) => x.value === r)?.label ?? "Not checked";

export const REG_MAX = { number: 80, next: 255, fee: 120, how: 160, signers: 160, notes: 2000, confirmation: 160 } as const;
/** Reminders start this many days before a due date. Keep in step with WCF_AppRegistrations.REMIND_DAYS. */
export const REMIND_DAYS = 60;

export interface Registration {
  id: string; kind: RegKind; place: string; standing: Standing; number: string | null; due: string | null; next: string | null; fee: string | null; how: string | null; signers: string | null;
  review: Review | null; notes: string | null;
  /** The newest filing on record. */
  filedOn: string | null; confirmation: string | null;
  /** Salesforce's own word on why it needs someone now: its date is near or past, or the state hasn't answered. */
  remind: "due" | "answer" | null;
  changedOn: string; changedBy: string | null;
}
export interface Filing { id: string; on: string; confirmation: string | null; dueWas: string | null; by: string | null }
export interface RegistrationList { today: string; registrations: Registration[] }
export interface RegistrationDetail { today: string; registration: Registration; filings: Filing[] }

/** What the form sends. id null: a new place. seen: the version on the screen when it was opened. */
export interface RegistrationSave extends Pick<Registration, "kind" | "place" | "standing" | "number" | "due" | "next" | "fee" | "how" | "signers" | "review" | "notes"> { id: string | null; seen: string | null }
export interface FilingSave { on: string; confirmation: string | null; standing: "waiting" | "good"; due: string | null; next: string | null }

/** Sign-in details typed as "Password: ..." or "User name = ...". They belong in a password manager, never here. */
export const holdsLogin = (text: string | null): boolean => !!text && /\b(pass ?word|pass ?code|pwd|pw|user ?name|user ?id|log-?in|pin)\s*(is\b|[:=])\s*\S/i.test(text);

/** Days from today to a date: below 0 once it has passed. */
export const daysUntil = (due: string, today: string): number => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
/** "35 days left", "Due today", "181 days late". */
export function daysLeft(due: string, today: string): string {
  const n = daysUntil(due, today), some = (x: number) => `${x.toLocaleString("en-US")} ${x === 1 ? "day" : "days"}`;
  return n === 0 ? "Due today" : n > 0 ? `${some(n)} left` : `${some(-n)} late`;
}
export const isLate = (r: Registration, today: string): boolean => r.remind === "due" && r.due !== null && r.due < today;

export const REG_VIEWS = [
  { key: "all", label: "Everything" },
  { key: "now", label: "Needs someone" },
  { key: "waiting", label: "Filed, no answer yet" },
  { key: "good", label: "In good standing" },
  { key: "off", label: "Not needed" },
] as const;
export type RegView = (typeof REG_VIEWS)[number]["key"];
/** Every place is in one of these: what needs someone first, whatever its standing says. */
export function viewOf(r: Registration): Exclude<RegView, "all"> {
  if (r.standing === "off") return "off";
  if (r.remind || (r.standing !== "good" && r.standing !== "waiting")) return "now";
  return r.standing;
}
const RANK = { now: 0, waiting: 1, good: 1, off: 2 } as const;
/** The date a place is sorted by. One that waits for an answer has no date of its own to keep, so it comes after those that do. */
const sortDay = (r: Registration): string => (r.standing === "waiting" && r.remind !== "due" ? "9998" : r.due ?? "9999");
/** What needs someone first, each part by the soonest date, places without a date after those with one. */
export const byNeed = (a: Registration, b: Registration): number =>
  RANK[viewOf(a)] - RANK[viewOf(b)] || sortDay(a).localeCompare(sortDay(b)) || placeName(a.place).localeCompare(placeName(b.place));

export const regHref = (id: string): string => `/state-registrations/${id}`;
