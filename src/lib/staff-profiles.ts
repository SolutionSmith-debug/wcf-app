// The people under a shared staff login (Seth, Dec 29 2026: "a separate screen where each individual signs in with a profile
// underneath that"). Shared by the pages and the Worker (worker/staff-profiles.ts).

import type { TrackKey } from "./tracks";

export const PIN_LENGTH = 6;
export const START_LENGTH = 8;
/** How long a start code works. */
export const START_DAYS = 7;
/** Longest first name, last name or sign-in name. */
export const NAME_MAX = 38;

export type PinState = "set" | "start" | "expired" | "none";
export interface StaffProfile {
  id: string; name: string; first: string; last: string; signIn: string; active: boolean; login: string; loginName: string;
  contactId: string | null; me: boolean; pin: PinState;
}
export interface ProfileLogin { id: string; name: string; track: TrackKey | null }
export interface ProfilesData { on: boolean; logins: ProfileLogin[]; people: StaffProfile[] }
export interface ProfileInput { id: string | null; login: string; first: string; last: string; signIn: string; contact: string | null }
/** start: the one-time code to give them. It is shown this once and kept nowhere. */
export interface ProfileSaved { person: StaffProfile; start: string | null }
/** The screen after "Log in with Salesforce". first: a super admin's login with nobody set up, so they can make their own. */
export interface ProfileGate { login: string; first: boolean; empty: boolean }

/** What is wrong with a new PIN, or null. The easy ones are what anyone would try first. */
export function pinProblem(pin: string): "pin_digits" | "pin_easy" | null {
  if (!/^\d{6}$/.test(pin)) return "pin_digits";
  const d = [...pin].map(Number), step = (n: number) => d.every((x, i) => i === 0 || x === (d[i - 1] + n + 10) % 10);
  const repeats = pin.slice(0, 3) === pin.slice(3) || pin.slice(0, 2).repeat(3) === pin;
  return step(0) || step(1) || step(9) || repeats || new Set(d).size < 3 ? "pin_easy" : null;
}
export const digitsOnly = (s: string): string => s.replace(/[\s-]/g, "");
/** The way a typed sign-in name is compared: letter case and extra spaces don't count, nor which apostrophe a phone types. */
export const plainName = (s: string): string => s.normalize("NFC").replace(/\u2019/g, "'").trim().replace(/\s+/g, " ").toLowerCase();

const WORDS: Record<string, string> = {
  wrong_pin: "That name and number don't match. Check both and try again. If this is your first time, or you forgot your PIN, use the start code from a WCF super admin.",
  pin_digits: `A PIN is ${PIN_LENGTH} digits.`,
  pin_easy: "That PIN is easy to guess. Pick one without repeats or numbers in a row.",
  pin_same: "Pick a PIN that isn't the one you have now.",
  bad_name: `Type a first and last name, starting with a letter, up to ${NAME_MAX} letters each.`,
  same_name: "Someone under this login already has that name. Add a middle initial to tell them apart.",
  taken: "Someone under this login already signs in with that name. Try the last name and first initial, like Smith A.",
  no_login: "That login can't use the app any more. Refresh the page.",
  own_profile: "That's your own profile. Another super admin has to change it.",
  not_first: "Someone is already set up under this login. Ask another WCF super admin for a start code.",
  not_set_up: "Profiles aren't set up here yet. Tell a WCF super admin.",
  forbidden: "Only a WCF super admin can do that.",
  not_found: "That profile is gone. Refresh the page.",
  salesforce_unavailable: "Salesforce didn't answer. Try again in a moment.",
};
/** In words, for the page. wait: seconds until the next try. */
export function profileWords(code: string, wait?: unknown): string {
  if (code === "slow_down" || code === "busy") {
    const s = typeof wait === "number" && wait > 0 ? wait : 60;
    return `Too many tries. Wait ${s < 90 ? `${Math.ceil(s)} seconds` : `${Math.ceil(s / 60)} minutes`}, then try again.`;
  }
  return WORDS[code] ?? "That didn't work. Try again in a moment.";
}
export const PIN_WORDS: Record<PinState, string> = { set: "PIN set", start: "Waiting for them to set a PIN", expired: "Start code ran out", none: "No PIN yet" };
