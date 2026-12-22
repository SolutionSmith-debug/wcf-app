// Systems & Governance for Salesforce admins (Seth, Dec 21 2026): limits and storage meters, and the quarterly
// access review (who holds which permission set). Shared by the Worker (worker/governance.ts) and the Systems page.
// Salesforce answers both only for users with "View Setup and Configuration" (Apex class WCF_AppGovernance).

import type { StorageUse } from "./handler";

/** Salesforce org limits shown, in this order, with what each one covers. */
export const SF_LIMITS = {
  DailyApiRequests: {
    label: "Salesforce API calls, last 24 hours", unit: "count",
    hint: "This app, FormAssembly and other connected tools all use these. If they run out, those tools stop until the count rolls back down.",
  },
  DataStorageMB: {
    label: "Salesforce data storage", unit: "mb",
    hint: "Records: people, assessments, outreach and the rest. When it's full, Salesforce stops saving new records.",
  },
  FileStorageMB: {
    label: "Salesforce file storage", unit: "mb",
    hint: "Files: receipts, dog records, member photos and attachments. When it's full, new files are refused.",
  },
  DailyAsyncApexExecutions: {
    label: "Background Apex runs, last 24 hours", unit: "count",
    hint: "Scheduled reports, reminders and queued jobs.",
  },
  SingleEmail: {
    label: "Emails sent from Apex today", unit: "count",
    hint: "Reports, reminders and outreach emails sent by Salesforce code. The day runs on Greenwich time.",
  },
  DailyWorkflowEmails: {
    label: "Flow email alerts, daily limit", unit: "count",
    hint: "Email alerts sent by flows.",
  },
} as const;
export type SfLimitKey = keyof typeof SF_LIMITS;
export const SF_LIMIT_KEYS = Object.keys(SF_LIMITS) as SfLimitKey[];

/** The app's own database (Cloudflare D1): the most one database may hold on Cloudflare's free plan (Dec 2026). */
export const D1_FREE_BYTES = 500e6;

export interface HealthData {
  asOf: string;
  salesforce: { available: boolean; rows: { key: SfLimitKey; used: number; max: number }[] };
  /** Dog handlers' photos and videos (Cloudflare R2), the same numbers as the Handler uploads page. Null when storage isn't set up. */
  media: StorageUse | null;
  /** The app's database size. Null when Cloudflare didn't say. */
  database: { bytes: number; maxBytes: number } | null;
}

export type Level = "ok" | "near" | "high";
/** Filling up from 75%, near the limit from 90%. */
export function levelOf(used: number, max: number): Level {
  if (!(max > 0)) return "ok";
  const r = used / max;
  return r >= 0.9 ? "high" : r >= 0.75 ? "near" : "ok";
}

// ── access review ────────────────────────────────────────────────────────────

export const REASONS = {
  modifyAll: "Modify all data",
  viewAll: "View all data",
  manageUsers: "Manage users",
  viewSetup: "Setup (and this page)",
  scores: "Assessment scores",
  safety: "High-risk follow-ups",
  spending: "What staff cost",
  approvals: "Approvals queue",
  access: "Staff access (super admin)",
} as const;
export type Reason = keyof typeof REASONS;

export const FLAGS = {
  inactive: "User switched off",
  stale: "No sign-in for 90 days",
  never: "Never signed in",
} as const;
export type Flag = keyof typeof FLAGS;

export interface AccessHolder {
  userId: string;
  name: string;
  profile: string | null;
  active: boolean;
  lastLogin: string | null;
  /** Salesforce user type when it isn't an ordinary staff user (a website guest, a partner). */
  type: string | null;
  /** When this assignment ends by itself, if it does. */
  expires: string | null;
  flags: Flag[];
  /** The user in Salesforce Setup, where their permission sets are changed. */
  url: string | null;
}

export interface AccessGrant {
  id: string;
  kind: "set" | "group" | "profile";
  /** API name (permission sets and groups). */
  name: string | null;
  label: string;
  /** One of the app's own permission sets (WCF_...). */
  wcf: boolean;
  /** Why it matters: admin powers or a WCF safety, score, spending or approvals permission. Empty for the rest. */
  sensitive: Reason[];
  holders: AccessHolder[];
  /** The permission set, group or profile in Salesforce Setup. */
  url: string | null;
}

export interface AccessReviewRow {
  on: string | null;
  by: string | null;
  quarter: string;
  people: number;
  flagged: number;
  note: string | null;
}

export interface AccessData {
  asOf: string;
  /** This quarter in Eastern time, like "2026-Q4", and its last day. */
  quarter: string;
  dueBy: string;
  staleDays: number;
  /** Active users on the list, and users on it with a flag. */
  people: number;
  flagged: number;
  grants: AccessGrant[];
  /** This quarter's latest review, if one was recorded. */
  done: AccessReviewRow | null;
  /** The last 8 reviews, newest first. */
  history: AccessReviewRow[];
}

export const NOTE_MAX = 1000;

/** "Q4 2026" from "2026-Q4". */
export function quarterLabel(q: string): string {
  const m = /^(\d{4})-Q([1-4])$/.exec(q);
  return m ? `Q${m[2]} ${m[1]}` : q;
}
