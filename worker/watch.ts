// The Systems watchdog (research doc, Dec 21 2026). Every hour: is each feed into Salesforce still arriving, and are the
// app's own timers still running? When one goes quiet or wrong, WCF's admin mailbox (STAFF_ALERT_TO) is told once, and the
// systems Chat space too if it is set up; again when it is back to normal. The Zoom attendance feed stopped on Nov 9 2026
// and nobody knew for weeks: this says so the day after the next class.
//
// Salesforce decides each of its feeds' state (WCF_ChatAlerts.feeds; the "quiet after" numbers are there). This file adds
// the app's own timers, words each one for staff, keeps the last look in D1 (labels, states, times and job names only:
// nothing about any person) and alerts on a change. Systems & Governance shows the last look to admins.

import { CHAT_FAILING, CHAT_OK, CHAT_SENT, alertsGet, chatOn, chatSpaceFor, dropState, getState, postChat, setState, webhookFor, type ChatSpace } from "./chat";
import { deliver } from "./mail";
import { FLOOD_SEEN } from "./counter";
import { ALERTS_BASE, SF_USED, serviceFetch, serviceReady } from "./member-data";
import { SF_HELD } from "./sf-room";
import { META_REFUSED, SKIPPED, heldNow, socialOn, stillSent } from "./social-meta";
import { audit, now } from "./session";
import { FEED_STATES, type Env, type FeedState, type WatchData, type WatchFeed } from "./types";

const STATE = "watch_state";
/** The last time Salesforce answered the hourly check. */
const SF_OK = "watch_sf_ok";
/** Set by the daily clean-up run. */
export const DAILY_RAN = "daily_ran";
/** The interest-form timer moves this row each time it finishes a look (worker/interest.ts). */
const INTEREST_CURSOR = "interest_cursor";

const HOUR = 3600;
/** Salesforce may miss an hourly check or two before that counts as a problem. */
const SF_GRACE_S = 3 * HOUR;
/** The every-minute timers count as stopped after this long. */
const MINUTE_TIMER_GRACE_S = 15 * 60;
const DAILY_GRACE_S = 26 * HOUR;
/** A scheduled job that disappears is reported for this long, then forgotten (someone may have retired it on purpose). Staff are told that, never "back to normal". */
const JOB_MEMORY_S = 14 * 86400;

/** Salesforce's feeds, in the order they show. */
const SF_FEEDS = ["zoom", "interest", "checkins", "checkins_waiting", "dog_apps", "form_errors", "jobs", "failed_jobs"] as const;
type SfKey = (typeof SF_FEEDS)[number];
export const LABELS: Record<string, string> = {
  zoom: "Zoom attendance", interest: "Resiliency interest form", checkins: "Check-ins", checkins_waiting: "Check-ins not saved yet", dog_apps: "Service dog applications",
  form_errors: "Form errors", jobs: "Scheduled jobs", failed_jobs: "Background jobs",
  salesforce: "Salesforce link", app_chat: "Google Chat notices", app_interest: "Account invitations from interest forms", app_daily: "App daily clean-up",
  app_social: "Facebook and Instagram messages", app_flood: "Unusual traffic", app_sf_room: "Salesforce calls for today",
};

interface SfFeed { key: SfKey; state: FeedState; last: string | null; date: string | null; count: number | null; names: string[] }
/** told: the feeds someone has been told are quiet or wrong. A look saved before this was kept has none: then it is the ones that were. */
interface Saved { checkedAt: number; feeds: WatchFeed[]; jobsSeen: Record<string, number>; told?: string[] }

const bad = (s: FeedState | undefined) => s === "quiet" || s === "problem";
const many = (n: number, one: string, more = one + "s") => `${n} ${n === 1 ? one : more}`;

/** "Dec 18, 7:42 PM" in Eastern time (WCF's working day). */
export function etTime(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function etDay(ymd: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "a recent day";
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
const isoOf = (s: number) => new Date(s * 1000).toISOString();

function cleanName(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const s = x.replace(/[\u0000-\u001F\u007F<>|*_~`]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return s || null;
}

function cleanFeed(x: unknown): SfFeed | null {
  const r = (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Record<string, unknown>;
  if (!(SF_FEEDS as readonly string[]).includes(r.key as string)) return null;
  const state = (FEED_STATES as readonly string[]).includes(r.state as string) ? (r.state as FeedState) : "unknown";
  const last = typeof r.last === "string" && !Number.isNaN(Date.parse(r.last)) ? r.last : null;
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
  const count = typeof r.count === "number" && Number.isFinite(r.count) && r.count >= 0 ? Math.floor(r.count) : null;
  const names = Array.isArray(r.names) ? r.names.map(cleanName).filter((n): n is string => n !== null).slice(0, 20) : [];
  return { key: r.key as SfKey, state, last, date, count, names };
}

/** Words for one of Salesforce's feeds. Never anything about a person: times, counts, a class date and job names. */
function sfDetail(f: SfFeed): string {
  const last = etTime(f.last);
  if (f.state === "unknown") return "Couldn't be checked here.";
  switch (f.key) {
    case "zoom":
      if (f.state === "problem") return `${many(f.count ?? 0, "Zoom event")} have waited too long to be processed.`;
      if (f.state === "quiet") return `A class met on ${etDay(f.date)}, but nothing has come from Zoom since ${last || "the feed was set up"}.`;
      if (f.state === "idle") return `No class met in the last week, so nothing was expected.${last ? ` Last Zoom event ${last}.` : ""}`;
      return `Last Zoom event ${last}.`;
    case "interest":
      return f.state === "quiet" ? `No new interest form since ${last || "records began"}.` : `Last form ${last}.`;
    case "checkins":
      if (f.state === "quiet") return `Check-ins were due lately, but none has come in since ${last || "records began"}.`;
      if (f.state === "idle") return `No check-ins were due lately.${last ? ` Last one ${last}.` : ""}`;
      return `Last check-in ${last}.`;
    case "checkins_waiting":
      if (f.state !== "problem") return "Every check-in handed in on the app was saved.";
      return `${many(f.count ?? 0, "check-in")} handed in on the app ${f.count === 1 ? "isn't" : "aren't"} saved yet${last ? `, the oldest from ${last}` : ""}. Until then there is no result and no high-risk alert. The app hands ${f.count === 1 ? "it" : "them"} in again every hour.`;
    case "dog_apps":
      return f.state === "quiet" ? `No new application since ${last || "records began"}.` : `Last application ${last}.`;
    case "form_errors":
      return f.state === "problem" ? `${many(f.count ?? 0, "new form error")} in the last day. See Open form errors.` : "None in the last day.";
    case "jobs":
      return f.state === "problem" ? `Late, paused or in error: ${f.names.join(", ") || "see Scheduled jobs"}.` : `${many(f.count ?? 0, "job")} scheduled, all on time.`;
    case "failed_jobs":
      return f.state === "problem" ? `${many(f.count ?? 0, "job")} failed in the last day${f.names.length ? `: ${f.names.join(", ")}` : ""}.` : "None failed in the last day.";
  }
}

const feed = (key: string, state: FeedState, detail: string, last: string | null = null): WatchFeed => ({ key, label: LABELS[key] ?? key, state, last, detail });

/** The app's own timers, from D1. */
async function ownFeeds(env: Env, t: number): Promise<WatchFeed[]> {
  const out: WatchFeed[] = [];
  // Google Chat notices for urgent follow-ups (worker/chat.ts).
  if (!chatOn(env)) {
    out.push(feed("app_chat", "idle", "Not set up yet: add the safety space's webhook to turn notices on."));
  } else {
    const [failing, ok, sent] = await Promise.all([getState(env, CHAT_FAILING), getState(env, CHAT_OK), getState(env, CHAT_SENT)]);
    const lastSent = sent ? ` Last notice ${etTime(isoOf(sent.at))}.` : "";
    if (failing) out.push(feed("app_chat", "problem", `Posting to Google Chat has failed since ${etTime(isoOf(failing.at))}. Check the webhook address.`, ok ? isoOf(ok.at) : null));
    else if (!serviceReady(env)) out.push(feed("app_chat", "problem", "The member service user isn't set up here, so new follow-ups can't be looked up."));
    else if (!ok || t - ok.at > MINUTE_TIMER_GRACE_S) out.push(feed("app_chat", "problem", `No finished look for new follow-ups since ${ok ? etTime(isoOf(ok.at)) : "it was switched on"}.`, ok ? isoOf(ok.at) : null));
    else out.push(feed("app_chat", "ok", `Looking every minute.${lastSent}`, isoOf(ok.at)));
  }
  // Account invitations from new interest forms (worker/interest.ts).
  if (env.INTEREST_INVITES !== "1") {
    out.push(feed("app_interest", "idle", "Switched off."));
  } else {
    const c = await getState(env, INTEREST_CURSOR);
    if (!c || t - c.at > MINUTE_TIMER_GRACE_S) out.push(feed("app_interest", "problem", `No finished look for new forms since ${c ? etTime(isoOf(c.at)) : "it was switched on"}.`, c ? isoOf(c.at) : null));
    else out.push(feed("app_interest", "ok", "Looking every minute.", isoOf(c.at)));
  }
  // Facebook and Instagram messages (worker/social-hook.ts). A quiet day is normal, so it is asked, not guessed, whether they still come.
  if (socialOn(env)) {
    const comes = await stillSent(env), [refused, held, skipped] = await Promise.all([getState(env, META_REFUSED), heldNow(env), getState(env, SKIPPED)]);
    out.push(comes === false
      ? feed("app_social", "problem", "Meta has stopped sending the Page's messages here. Subscribe the Page again in the Meta app, under Messenger > webhooks, and read what came in since then in Meta Business Suite.")
      : held && t - held.since > MINUTE_TIMER_GRACE_S
      ? feed("app_social", "problem", `Salesforce hasn't taken ${held.n === 1 ? "a message" : `${held.n} messages`} since ${etTime(isoOf(held.since))}. The app tries again every minute. Until then, read them in Meta Business Suite.`, isoOf(held.since))
      : skipped && t - skipped.at < 86_400
      ? feed("app_social", "problem", `A message couldn't be saved in Salesforce, last ${etTime(isoOf(skipped.at))}, and the app won't try it again. Look for it in Meta Business Suite.`, isoOf(skipped.at))
      : refused
      ? feed("app_social", "problem", `Meta has refused the app's answers since ${etTime(isoOf(refused.at))}. The key may have ended or a permission may be gone: make a new key in Meta and save it in Cloudflare. Staff can still answer in Meta Business Suite.`, isoOf(refused.at))
      : feed("app_social", "ok", "Messages are saved, and Meta hasn't refused an answer."));
  }
  // The daily clean-up (sessions, codes, storage count).
  const d = await getState(env, DAILY_RAN);
  if (!d) out.push(feed("app_daily", "unknown", "Hasn't run since this check was added."));
  else if (t - d.at > DAILY_GRACE_S) out.push(feed("app_daily", "problem", `Last ran ${etTime(isoOf(d.at))}.`, isoOf(d.at)));
  else out.push(feed("app_daily", "ok", `Last ran ${etTime(isoOf(d.at))}.`, isoOf(d.at)));
  // Floods turned away (worker/flood.ts), and members' pages held to keep Salesforce calls back (worker/sf-room.ts).
  const [flood, held, used] = await Promise.all([getState(env, FLOOD_SEEN), getState(env, SF_HELD), getState(env, SF_USED)]);
  const lately = (s: { at: number } | null) => s !== null && t - s.at <= HOUR + 600;
  out.push(lately(flood)
    ? feed("app_flood", "problem", `Far more requests than usual were turned away, last at ${etTime(isoOf(flood!.at))}. Look at the Worker's traffic in Cloudflare.`, isoOf(flood!.at))
    : feed("app_flood", "ok", "Nothing turned away in the last hour."));
  out.push(lately(held)
    ? feed("app_sf_room", "problem", `Over 90% of today's Salesforce calls were used at ${etTime(isoOf(held!.at))}, so members' pages paused to keep staff and safety notices working.`, isoOf(held!.at))
    : !lately(used) ? feed("app_sf_room", "unknown", "Salesforce hasn't said lately how many are used.")
    : feed("app_sf_room", "ok", `${used!.value}% used.`, isoOf(used!.at)));
  return out;
}

async function loadSaved(env: Env): Promise<Saved | null> {
  const r = await getState(env, STATE);
  if (!r) return null;
  try {
    const s = JSON.parse(r.value) as Saved;
    return Array.isArray(s.feeds) ? { checkedAt: s.checkedAt ?? r.at, feeds: s.feeds, jobsSeen: s.jobsSeen ?? {}, told: Array.isArray(s.told) ? s.told : undefined } : null;
  } catch {
    return null;
  }
}

/** Check-ins that were handed in and never saved go in again (WCF_CheckinProcessor.again). Only Salesforce knows whose they are. */
async function handInAgain(env: Env): Promise<void> {
  try {
    const res = await serviceFetch(env, "/checkins-again", { method: "POST", base: ALERTS_BASE, body: {} });
    if (!res.ok) console.error("checkins_again_failed", res.status);
  } catch (e) {
    console.error("checkins_again_failed", e instanceof Error ? e.name : "unknown");
  }
}

/** The hourly look. */
export async function runWatch(env: Env): Promise<void> {
  const t = now();
  const prev = await loadSaved(env);
  const prevBy = new Map((prev?.feeds ?? []).map((f) => [f.key, f]));
  const feeds: WatchFeed[] = [];
  let jobsSeen = { ...(prev?.jobsSeen ?? {}) };
  /** Jobs that never came back, dropped by this look. */
  let dropped: string[] = [];
  let watchSpace: ChatSpace | null = chatSpaceFor("system_watch");

  // Salesforce's feeds, through the member service user.
  if (!serviceReady(env)) {
    feeds.push(feed("salesforce", "idle", "The member service user isn't set up here, so Salesforce's feeds can't be checked."));
  } else {
    let answer: Record<string, unknown> | null = null;
    try {
      answer = (await alertsGet(env, "/feeds")) as Record<string, unknown>;
    } catch (e) {
      console.error("watch_feeds_failed", e instanceof Error ? e.message : "unknown");
    }
    if (answer && Array.isArray(answer.feeds)) {
      await setState(env, SF_OK, String(t), t);
      feeds.push(feed("salesforce", "ok", "Answered the hourly check.", isoOf(t)));
      if ("space" in answer) watchSpace = chatSpaceFor("system_watch", answer.space);
      const got = new Map<SfKey, SfFeed>();
      for (const x of answer.feeds) { const f = cleanFeed(x); if (f) got.set(f.key, f); }
      for (const k of SF_FEEDS) {
        const f = got.get(k) ?? { key: k, state: "unknown" as FeedState, last: null, date: null, count: null, names: [] };
        let wf = feed(k, f.state, sfDetail(f), f.last);
        if (k === "jobs" && Array.isArray(answer.jobs)) {
          // A scheduled job that has gone (aborted or deleted) is a problem too, for two weeks.
          const now_ = new Set(answer.jobs.map(cleanName).filter((n): n is string => n !== null));
          for (const n of now_) jobsSeen[n] = t;
          const gone = Object.keys(jobsSeen).filter((n) => !now_.has(n) && t - jobsSeen[n] <= JOB_MEMORY_S);
          dropped = Object.keys(jobsSeen).filter((n) => t - jobsSeen[n] > JOB_MEMORY_S);
          if (gone.length) wf = feed(k, "problem", `${wf.state === "problem" ? wf.detail + " " : ""}No longer scheduled: ${gone.slice(0, 10).join(", ")}.`, f.last);
        }
        feeds.push(wf);
      }
      if ((got.get("checkins_waiting")?.count ?? 0) > 0) await handInAgain(env);
    } else {
      const ok = await getState(env, SF_OK);
      const down = !ok || t - ok.at > SF_GRACE_S;
      feeds.push(feed("salesforce", down ? "problem" : "ok",
        down ? `Salesforce hasn't answered the hourly check since ${ok ? etTime(isoOf(ok.at)) : "it started"}.` : "Missed one hourly check; trying again next hour.",
        ok ? isoOf(ok.at) : null));
      // Keep the last known state of each feed rather than calling them all unknown.
      for (const k of SF_FEEDS) feeds.push(prevBy.get(k) ?? feed(k, "unknown", "Not checked yet."));
    }
  }
  feeds.push(...(await ownFeeds(env, t)));

  // Tell someone about each change: newly quiet or wrong, and back to normal. A change counts from what staff last heard, not from
  // the last look: when the email couldn't be sent, the look was still saved, and the next hour found nothing new to say, ever.
  const told = new Set(prev?.told ?? (prev?.feeds ?? []).filter((f) => bad(f.state)).map((f) => f.key));
  const newlyBad = feeds.filter((f) => bad(f.state) && !told.has(f.key));
  // "Back to normal" only for what someone was told had gone wrong.
  const well = feeds.filter((f) => (f.state === "ok" || f.state === "idle") && told.has(f.key));
  // A job that never came back is no recovery, even when the jobs that are left all run on time.
  const recovered = well.filter((f) => f.key !== "jobs" || !dropped.length);
  const save = () => setState(env, STATE, JSON.stringify({ checkedAt: t, feeds, jobsSeen, told: [...told] } satisfies Saved), t);
  // The look is saved first, for the Systems page. Who was told is saved only once the message has gone out.
  await save();
  if (!newlyBad.length && !recovered.length && !dropped.length) return;
  if (!(await tell(env, newlyBad, recovered, dropped, watchSpace))) return;
  for (const f of newlyBad) told.add(f.key);
  for (const f of well) told.delete(f.key);
  jobsSeen = Object.fromEntries(Object.entries(jobsSeen).filter(([n]) => !dropped.includes(n)));
  await save();
}

/**
 * One email to the admin mailbox, and one message in the systems space when it is set up. Labels and details only.
 * Answers whether it got anywhere. False only when something was tried and nothing went out, so the next hour tries again.
 */
async function tell(env: Env, newlyBad: WatchFeed[], recovered: WatchFeed[], dropped: string[], space: ChatSpace | null): Promise<boolean> {
  const origin = env.APP_ORIGIN ?? "";
  const subject = newlyBad.length
    ? `WCF app: ${newlyBad.length === 1 ? `${newlyBad[0].label} needs a look` : `${newlyBad.length} things need a look`}`
    : dropped.length ? `WCF app: ${dropped.length === 1 ? "a scheduled job" : `${dropped.length} scheduled jobs`} never came back`
    : `WCF app: ${recovered.length === 1 ? `${recovered[0].label} is back to normal` : `${recovered.length} things are back to normal`}`;
  const lines = [
    ...newlyBad.map((f) => `${f.label}: ${f.detail}`),
    ...(dropped.length ? [`Not scheduled for two weeks, so this check stops looking for ${dropped.length === 1 ? "it" : "them"}: ${dropped.slice(0, 10).join(", ")}${dropped.length > 10 ? ` and ${dropped.length - 10} more` : ""}. If WCF still needs ${dropped.length === 1 ? "it, schedule it" : "one, schedule it"} again in Salesforce.`] : []),
    ...(recovered.length ? [`Back to normal: ${recovered.map((f) => f.label).join(", ")}.`] : []),
  ];
  const lead = newlyBad.length || dropped.length ? "The app's hourly check found something that has stopped or gone wrong." : "The app's hourly check found these working again.";
  const to = (env.STAFF_ALERT_TO ?? "").trim().toLowerCase();
  let mailed = "no address";
  if (to) mailed = await deliver(env, "watch", to, { subject, from: "admin", lead: [lead, ...lines].join("\n\n"), ...(origin ? { button: { text: "Open Systems", url: `${origin}/systems?tab=feeds` } } : {}), after: [] });
  let posted = false;
  const chat = !!space && !!webhookFor(env, space);
  if (space && chat) {
    posted = await postChat(env, space, [`*${subject.replace(/^WCF app: /, "")}*`, ...lines, ...(origin ? [`<${origin}/systems?tab=feeds|Open Systems & Governance>`] : [])].join("\n"));
  }
  await audit(env, {
    actorName: "Watchdog", action: "watch.alert", outcome: mailed === "failed" ? "error" : "ok",
    detail: `${[...newlyBad.map((f) => `${f.label}: ${f.state}`), ...dropped.map((n) => `${n}: dropped`), ...recovered.map((f) => `${f.label}: back`)].join("; ")} (email ${mailed}${space ? `, chat ${posted ? "posted" : "not posted"}` : ""})`,
  });
  // A held email counts: admins read those on Systems. With no address and no space there is nowhere to try again.
  return mailed === "sent" || mailed === "outbox" || posted || (!to && !chat);
}

/** For Systems & Governance (admins): the last look, and whether Chat notices are set up. */
export async function readWatch(env: Env): Promise<WatchData> {
  const [s, sent, failing] = await Promise.all([loadSaved(env), getState(env, CHAT_SENT), getState(env, CHAT_FAILING)]);
  return {
    checkedAt: s ? isoOf(s.checkedAt) : null,
    feeds: (s?.feeds ?? []).map((f) => ({ key: f.key, label: f.label, state: f.state, last: f.last, detail: f.detail })),
    chat: { urgent: Boolean(webhookFor(env, "urgent")), systems: Boolean(webhookFor(env, "systems")), lastSent: sent ? isoOf(sent.at) : null, failingSince: failing ? isoOf(failing.at) : null },
  };
}

/** Sample-data mode (localhost only). */
export function mockWatch(): WatchData {
  const h = (n: number) => new Date(Date.now() - n * 3600_000).toISOString();
  return {
    checkedAt: h(0.2),
    feeds: [
      { key: "salesforce", label: LABELS.salesforce, state: "ok", last: h(0.2), detail: "Answered the hourly check." },
      { key: "zoom", label: LABELS.zoom, state: "quiet", last: "2026-11-10T01:02:00.000Z", detail: "A class met on Thu, Dec 18, but nothing has come from Zoom since Nov 9, 8:02 PM." },
      { key: "interest", label: LABELS.interest, state: "ok", last: h(30), detail: "Last form Dec 20, 2:15 PM." },
      { key: "checkins", label: LABELS.checkins, state: "idle", last: h(24 * 9), detail: "No check-ins were due lately." },
      { key: "checkins_waiting", label: LABELS.checkins_waiting, state: "ok", last: null, detail: "Every check-in handed in on the app was saved." },
      { key: "jobs", label: LABELS.jobs, state: "ok", last: null, detail: "6 jobs scheduled, all on time." },
      { key: "app_chat", label: LABELS.app_chat, state: "idle", last: null, detail: "Not set up yet: add the safety space's webhook to turn notices on." },
    ],
    chat: { urgent: false, systems: false, lastSent: null, failingSince: null },
  };
}

/** The daily run marks itself, so the watchdog can tell if it stops. */
export const markDaily = (env: Env): Promise<void> => setState(env, DAILY_RAN, "1");
/** Forget everything (tests). */
export const resetWatch = (env: Env): Promise<void> => dropState(env, STATE, SF_OK, DAILY_RAN);
