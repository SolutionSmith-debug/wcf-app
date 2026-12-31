// Alerts and the super admin "Alerts and reports" settings: the shapes the app passes around and the checks both
// sides share. Used by the Worker (worker/alerts.ts) and the pages. No browser or Worker globals here.
// Salesforce side: WCF_AppAlerts (feed, done) and WCF_AlertSettings (catalogue, locks, settings).

export const ALERT_AREAS = ["Resiliency", "Service dog", "Community", "Systems"] as const;
export type AlertArea = (typeof ALERT_AREAS)[number];

/** Every alert kind, in the order the settings page lists them. Keys match WCF_AlertSettings.KINDS. */
export const ALERT_KINDS = [
  "interest", "intake", "high_risk", "call_request", "lapsed", "removal",
  "dog_app", "dog_checkin", "upload", "quiz",
  "inquiry", "partner", "volunteer", "event_signup", "community_post",
  "form_error", "job_failed", "system_watch",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const isAlertKind = (x: unknown): x is AlertKind => typeof x === "string" && (ALERT_KINDS as readonly string[]).includes(x);

/** One alert's key: kind, record id, Eastern day. Marking done is by key, so the same record on a new day alerts again. */
export const ALERT_KEY = /^([a-z_]{2,20}):([a-zA-Z0-9]{15,18}):(\d{4}-\d{2}-\d{2})$/;
export const MAX_KEYS = 200;
export function isAlertKey(x: unknown): x is string {
  if (typeof x !== "string") return false;
  const m = ALERT_KEY.exec(x);
  return !!m && isAlertKind(m[1]) && isRealDay(m[3]);
}
export function isRealDay(s: string): boolean {
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Where an alert can send you: a person page, or one of these. */
export const ALERT_LINKS = ["/summary/community", "/service-dog/uploads", "/training", "/systems"] as const;

export interface AlertItem {
  key: string;
  kind: AlertKind;
  area: AlertArea;
  title: string;
  name: string;
  /** One plain detail: a stage, a check-in wave, a dog's name, an event. Never a score, answer, note or reason. */
  detail: string | null;
  personId: string | null;
  link: string | null;
  /** The Eastern day it happened (YYYY-MM-DD). */
  on: string;
  at: string | null;
}

export interface AlertFeed {
  asOf: string | null;
  days: number;
  count: number;
  /** How many of the last `days` days' alerts this person already marked done. */
  done: number;
  items: AlertItem[];
  /** The kinds this person gets. */
  kinds: { key: AlertKind; label: string; area: AlertArea }[];
  superAdmin: boolean;
}

/**
 * How many alerts wait beyond the ones on the page. Salesforce counts every one and sends the newest 200
 * (WCF_AppAlerts.MAX_ITEMS), so a long list is cut short: the page says how many are missing, and never says
 * "Nothing waiting" while this is above 0.
 */
export const moreWaiting = (feed: Pick<AlertFeed, "count" | "items">): number => Math.max(0, feed.count - feed.items.length);

/** Salesforce reads this many of a kind at a time, the newest first (WCF_AppAlerts.PER_KIND), and counts only those. */
export const PER_KIND = 50;
/** The kinds that fill their share of the list, so older ones may be waiting that no count includes. The page names them. */
export const fullKinds = (feed: Pick<AlertFeed, "items" | "kinds">): string[] =>
  feed.kinds.filter((k) => feed.items.filter((i) => i.kind === k.key).length >= PER_KIND).map((k) => k.label);

// ── settings (super admins only) ─────────────────────────────────────────────

export type ChatSpace = "urgent" | "systems";
export type ChatChoice = ChatSpace | "off";
export const CHAT_CHOICES: readonly ChatChoice[] = ["urgent", "systems", "off"];
export const CHAT_LABEL: Record<ChatChoice, string> = { urgent: "Safety space", systems: "Systems space", off: "Off" };

export const REPORT_KEYS = ["res.daily", "res.weekly", "dog.daily", "dog.weekly", "cr.daily", "cr.weekly", "cr.alert"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const isReportKey = (x: unknown): x is ReportKey => typeof x === "string" && (REPORT_KEYS as readonly string[]).includes(x);

/** A staff address-book key (WCF_Outreach staff keys), never an address. */
export const STAFF_KEY = /^[a-z][a-z0-9_.-]{0,29}$/;
export const MAX_PEOPLE = 50;
export const MAX_RECIPIENTS = 20;
export const MAX_SECTIONS = 20;
export const SECTION_KEY = /^[a-z_]{2,30}$/;

export interface AlertSettingRow {
  key: AlertKind;
  area: AlertArea;
  label: string;
  about: string;
  /** "" = each person's own Salesforce access; responder = safety responders only; admin = Salesforce admins only. */
  gate: "" | "responder" | "admin";
  /** false: only ever a Google Chat notice (the hourly systems check, community posts to read). */
  inApp: boolean;
  /** High-risk results: always on, for every safety responder. */
  locked: boolean;
  active: boolean;
  audience: "everyone" | "chosen";
  people: { id: string; name: string | null; appUser: boolean }[];
  chat: ChatSpace | null;
  chatDefault: ChatSpace | null;
  chatChoices: ChatChoice[];
  changedBy: string | null;
  changedOn: string | null;
}

export interface ReportSettingRow {
  key: ReportKey;
  label: string;
  schedule: string;
  active: boolean;
  /** false: nothing saved yet, so the email runs exactly as it always has. */
  saved: boolean;
  sections: { key: string; label: string; on: boolean }[];
  recipients: { key: string; name: string; email: string; locked: boolean }[];
  changedBy: string | null;
  changedOn: string | null;
}

export interface AlertSettings {
  asOf: string | null;
  alerts: AlertSettingRow[];
  reports: ReportSettingRow[];
  /** Staff who can use the app (and so can be chosen for an alert). */
  staff: { id: string; name: string }[];
  /** Who the report emails can go to. */
  addressBook: { key: string; name: string; email: string }[];
}

export type AlertSave =
  | { kind: "alert"; key: AlertKind; active: boolean; audience: "everyone" | "chosen"; people: string[]; chat: ChatChoice | null }
  | { kind: "report"; key: ReportKey; active: boolean; hidden: string[]; recipients: string[] };

/** Refusals from WCF_AlertSettings.save, in plain words for the settings page. */
export const SETTING_ERRORS: Record<string, string> = {
  locked: "That one can't be changed: WCF Admin stays on every summary, info@ on every daily summary, and high-risk results stay on for every safety responder.",
  safety_space_only: "High-risk results can only go to the safety space in Google Chat, or nowhere.",
  chat_only: "That one only posts to Google Chat; it isn't an alert in the app.",
  not_app_user: "Only staff who can sign in to the app can be chosen. Ask an admin to add the WCF App permission set first.",
  choose_people: "Choose at least one person, or send it to everyone with access.",
  not_in_address_book: "That person isn't in the staff address book the report emails use.",
  no_recipients: "A report email needs at least one person.",
  bad_request: "Salesforce didn't accept that change. Refresh and try again.",
};
