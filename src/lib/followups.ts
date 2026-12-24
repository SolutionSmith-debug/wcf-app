import { addDays, todayEt } from "./format";
import type { OutreachEntry } from "./types";

/**
 * Follow-ups in plain words. Salesforce keeps its own values ("Pending Outreach", "High-Risk Result"); staff read these.
 * A value that isn't here shows as Salesforce has it.
 */
const REASONS: Record<string, string> = {
  "High-Risk Result": "High-risk result", "Call Request": "Asked for a call", "New Interest": "New interest form",
  "Service Dog Application": "Service dog application", "Website Inquiry": "Website inquiry", "Partnership Inquiry": "Partner inquiry",
  "Volunteer Application": "Volunteer application", "Check-in Follow-up": "Check-in follow-up",
};
const OPEN_STATUSES: Record<string, string> = { "Pending Outreach": "not contacted yet", Contacted: "contacted, not finished", "Unable to Reach": "couldn't reach them yet" };
const CLOSED_STATUSES: Record<string, string> = { Contacted: "reached them", "Unable to Reach": "couldn't reach them", "Follow-up Complete": "done" };

export const HIGH_RISK = "High-Risk Result";
export const reasonWords = (reason: string): string => REASONS[reason] ?? reason;
/**
 * open: a high-risk follow-up stays open after "Contacted"; every other one is finished by it.
 * tried: someone has already logged something on it, such as a message or a voicemail, without reaching them.
 */
export const statusWords = (status: string, open: boolean, tried = false): string =>
  (open && tried && status === "Pending Outreach" ? "not reached yet" : (open ? OPEN_STATUSES : CLOSED_STATUSES)[status]) ?? status.toLowerCase();

/** What can be recorded: the value Salesforce saves, and what staff press. */
export const OUTCOMES = [
  { value: "Contacted", label: "Reached them" },
  { value: "Unable to Reach", label: "Couldn't reach them" },
  { value: "Follow-up Complete", label: "Done" },
] as const;
export const outcomeLabel = (value: string): string => OUTCOMES.find((o) => o.value === value)?.label ?? value;

/** What pressing Save will do. WCF_AppApi, WCF_Outreach and WCF_OutreachRetry decide it: only a high-risk follow-up stays open after "Contacted". */
export function outcomeEffect(value: string, reason: string): string {
  if (value === "Contacted" && reason === HIGH_RISK) return "This follow-up stays open until someone marks it done.";
  if (value === "Unable to Reach") return "This stays open and moves to its own list, Couldn't reach them, where you can see any automatic emails to them.";
  return "This closes the follow-up.";
}

/** Late, by the same rule as WCF_AppApi.overdue: past its date, or with no date, not contacted after 2 days (1 for high-risk). */
export function isLate(o: Pick<OutreachEntry, "open" | "status" | "reason" | "openedOn" | "followUpOn">, now = Date.now(), today = todayEt()): boolean {
  if (!o.open) return false;
  if (o.followUpOn) return o.followUpOn < today;
  const opened = Date.parse(o.openedOn ?? "");
  if (o.status !== "Pending Outreach" || Number.isNaN(opened)) return false;
  return Math.floor((now - opened) / 86_400_000) > (o.reason === HIGH_RISK ? 1 : 2);
}

/** High-risk first, then late, then the oldest. */
export function mostUrgentFirst<T extends OutreachEntry>(list: T[]): T[] {
  const rank = (o: T) => (o.reason === HIGH_RISK ? 0 : isLate(o) ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.openedOn ?? "").localeCompare(b.openedOn ?? ""));
}

/** The last day a follow-up can be put off to. */
export const lastDate = (today: string): string => addDays(today, 366);
