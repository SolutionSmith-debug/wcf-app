// Google Chat notices for urgent follow-ups (research doc item 1, Dec 21 2026) and for the member community (Dec 29 2026).
//
// Seth, Dec 21 2026: high-risk and call-request notices go to a small safety-only Chat space (the safety lead, the deputy
// and responders), not an all-staff one. Every minute the Worker asks Salesforce (WCF_ChatAlerts, as the member service
// user) for open High-Risk Result and Call Request follow-ups opened since its last look, and posts one short notice per
// space: how many, which safety ROLE each went to, and a link to the app. Never a name, an answer, a score or a record Id:
// Chat keeps messages outside WCF's own systems, and anyone added to the space later reads its history.
//
// Seth, Dec 29 2026: "Let's add the Google Chat alert", for community posts that match a watch phrase or that a member
// reports, and for reported private messages. It says how many of each, so a moderator opens the app: never the words,
// the phrase, the reason, the space or who. Every one still waiting comes with each answer, and each is announced once.
//
// Dec 31 2026: someone writing on Facebook or Instagram whose words match the watch list (worker/social-hook.ts). How many, never the
// words or who. It goes where high-risk notices go, and once for each time it happens.
//
// Which space each alert kind goes to is a super admin setting kept in Salesforce (the dashboard alerts' settings);
// Salesforce sends it with each item. A high-risk notice only ever goes to the safety space, or nowhere.
//
// Delivery is a Chat incoming webhook: one secret address per space (wrangler secret put CHAT_URGENT_WEBHOOK), one-way,
// posted under the webhook's own name. The address is never logged. D1 keeps only a one-way hash of each item announced,
// for 8 days, so nothing is announced twice.

import { dropState, getState, setState } from "./app-state";
import { mac } from "./crypto";
import { ALERTS_BASE, serviceFetch, serviceReady } from "./member-data";
import { SalesforceError } from "./salesforce";
import { audit, now } from "./session";
import { inSandbox } from "./shared-account";
import type { Env } from "./types";
export { dropState, getState, setState } from "./app-state";

export type ChatSpace = "urgent" | "systems";
/** The kinds a super admin picks a space for. community_post covers all three of the community's. */
export type AlertKind = "high_risk" | "call_request" | "community_post" | "system_watch";
const COMMUNITY = ["post_flagged", "post_reported", "message_reported"] as const;
export type CommunityKind = (typeof COMMUNITY)[number];
export type UrgentKind = "high_risk" | "call_request" | "social_urgent" | CommunityKind;

const BASE = ALERTS_BASE;
/** Until a super admin chooses otherwise (in Salesforce). */
const DEFAULT_SPACE: Record<AlertKind, ChatSpace> = { high_risk: "urgent", call_request: "urgent", community_post: "urgent", system_watch: "systems" };

const CURSOR = "chat_cursor";
/** While a rush is read page by page: the last item read, which the next page starts after. */
const AFTER = "chat_after";
/** Set once the community was looked at on a Salesforce sandbox, whose made-up posts share the real safety space. */
const COMMUNITY_SEEN = "chat_community_seen";
/** The same for Facebook and Instagram messages. */
const SOCIAL_SEEN = "chat_social_seen";
/** Last look that finished: Salesforce answered and every notice due was posted. */
export const CHAT_OK = "chat_ok";
/** Last notice posted. */
export const CHAT_SENT = "chat_sent";
/** When posting started failing; gone once one gets through. */
export const CHAT_FAILING = "chat_failing";
/** Look back a little each time: a record can become visible just after a newer one. Repeats are skipped. */
const OVERLAP_S = 600;
/** WCF_ChatAlerts' page size. */
const PAGE = 50;
/** The most community items one answer can hold (WCF_ChatAlerts: 100 of each query). */
const COMMUNITY_MAX = 200;
/** Hashes of announced items are kept a little longer than Salesforce looks back (8 days). */
const KEEP_S = 9 * 86400;
const POST_TIMEOUT_MS = 10_000;

// ── where a notice goes ──────────────────────────────────────────────────────

/**
 * The space for an alert kind. `chosen` is what Salesforce sent: undefined = no setting (use the default), null or anything
 * else = no Chat notice. High-risk only ever goes to the safety space.
 */
export function chatSpaceFor(kind: AlertKind, chosen?: unknown): ChatSpace | null {
  const s = chosen === undefined ? DEFAULT_SPACE[kind] : chosen === "urgent" || chosen === "systems" ? chosen : null;
  if (kind === "high_risk" && s !== "urgent") return null;
  return s;
}

/** The webhook address for a space, only if it is a real Google Chat one. Never logged: it holds the space's token. */
export function webhookFor(env: Env, space: ChatSpace): URL | null {
  const raw = (space === "urgent" ? env.CHAT_URGENT_WEBHOOK : env.CHAT_SYSTEMS_WEBHOOK)?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.hostname !== "chat.googleapis.com" || u.port || u.username || u.password) return null;
    if (!/^\/v1\/spaces\/[A-Za-z0-9_-]{1,64}\/messages$/.test(u.pathname)) return null;
    if (!u.searchParams.get("key") || !u.searchParams.get("token")) return null;
    return u;
  } catch {
    return null;
  }
}

/** Whether any Chat space is set up. */
export const chatOn = (env: Env): boolean => Boolean(webhookFor(env, "urgent") || webhookFor(env, "systems"));

/** Post one plain message. True when Google took it. */
export async function postChat(env: Env, space: ChatSpace, text: string): Promise<boolean> {
  const u = webhookFor(env, space);
  if (!u) return false;
  try {
    const res = await fetch(u, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ text: text.slice(0, 4000) }),
      redirect: "manual",
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    });
    if (!res.ok) console.error("chat_post_failed", space, res.status);
    return res.ok;
  } catch (e) {
    console.error("chat_post_failed", space, e instanceof Error ? e.name : "unknown");
    return false;
  }
}

// ── the notice ───────────────────────────────────────────────────────────────

export interface UrgentItem { key: string; kind: UrgentKind; openedOn: string; routed: "lead" | "deputy" | null; space: ChatSpace | null }

const many = (n: number, one: string, more = one + "s") => `${n} ${n === 1 ? one : more}`;

function routedLine(items: UrgentItem[]): string {
  const lead = items.filter((i) => i.routed === "lead").length;
  const deputy = items.filter((i) => i.routed === "deputy").length;
  const none = items.length - lead - deputy;
  const it = items.length === 1 ? "It" : "They";
  if (lead === items.length) return `${it} went to the safety lead.`;
  if (deputy === items.length) return `${it} went to the safety deputy.`;
  if (none === items.length) return `${it} didn't go to the safety lead or deputy, so ${items.length === 1 ? "it is" : "they are"} waiting for any responder.`;
  const parts = [lead && `${lead} to the safety lead`, deputy && `${deputy} to the safety deputy`, none && `${none} waiting for any responder`].filter(Boolean);
  return `Sent ${parts.join(", ")}.`;
}

/**
 * The words posted in the space: counts, safety roles and links only. High-risk notices ping everyone in the (small,
 * safety-only) space so the lead and deputy are told on their phones, and so do community posts, because nobody is
 * watching the community; a call request alone doesn't. test = a copy of the app on a Salesforce sandbox: every
 * notice says so and pings nobody, because it goes to the same space and nobody in it is real.
 */
export function urgentText(items: UrgentItem[], origin: string, test = false): string {
  const risk = items.filter((i) => i.kind === "high_risk");
  const calls = items.filter((i) => i.kind === "call_request");
  const lines: string[] = [];
  if (risk.length) {
    lines.push(`${test ? "Test site: " : "<users/all> "}*${many(risk.length, "new urgent follow-up")}* in the WCF app. ${routedLine(risk)}`);
    lines.push(`<${origin}/work?filter=risk|Open urgent follow-ups>`);
  }
  if (calls.length) {
    lines.push(`${test ? "Test site: " : ""}*${many(calls.length, "new call request")}* in the WCF app: a member asked WCF to call them.`);
    lines.push(`<${origin}/work?filter=calls|Open call requests>`);
  }
  const social = items.filter((i) => i.kind === "social_urgent").length;
  if (social) {
    lines.push(`${test ? "Test site: " : risk.length ? "" : "<users/all> "}*${many(social, "message")} on Facebook or Instagram* matched a watch phrase. A safety responder needs to read ${social === 1 ? "it" : "them"} now.`);
    lines.push(`<${origin}/social|Open Social messages>`);
  }
  const posts = communityCounts(items);
  if (posts.length) {
    lines.push(`${test ? "Test site: " : risk.length || social ? "" : "<users/all> "}*Member community:* ${posts.join(", ")}. A moderator needs to read ${posts.length === 1 && posts[0].startsWith("1 ") ? "it" : "them"}.`);
    lines.push(`<${origin}/member-community|Open Member community>`);
  }
  return lines.join("\n");
}

/** "2 posts matched a watch phrase", "1 post was reported": how many of each, nothing else. */
function communityCounts(items: UrgentItem[]): string[] {
  const n = (k: CommunityKind) => items.filter((i) => i.kind === k).length;
  const were = (c: number) => (c === 1 ? "was" : "were");
  const flagged = n("post_flagged"), reported = n("post_reported"), messages = n("message_reported");
  return [
    flagged && `${many(flagged, "post")} matched a watch phrase`,
    reported && `${many(reported, "post")} ${were(reported)} reported`,
    messages && `${many(messages, "private message")} ${were(messages)} reported`,
  ].filter((x): x is string => Boolean(x));
}

// ── every minute ─────────────────────────────────────────────────────────────

/** A GET from WCF_ChatAlerts as the service user. */
export async function alertsGet(env: Env, path: string, query: Record<string, string> = {}): Promise<unknown> {
  const res = await serviceFetch(env, path, { base: BASE, query });
  if (!res.ok) throw new SalesforceError(res.status === 403 || res.status === 404 ? "forbidden" : "upstream", `chat alerts ${res.status}`);
  return res.json();
}

function cleanItem(x: unknown): UrgentItem | null {
  const r = (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Record<string, unknown>;
  const community = (COMMUNITY as readonly unknown[]).includes(r.kind), social = r.kind === "social_urgent";
  if (r.kind !== "high_risk" && r.kind !== "call_request" && !community && !social) return null;
  // Someone can write again after a responder looked: the time is part of a social message's key.
  if (typeof r.key !== "string" || !(social ? /^[A-Za-z0-9]{18}-\d{13}$/ : /^[A-Za-z0-9]{18}$/).test(r.key)) return null;
  if (typeof r.openedOn !== "string" || Number.isNaN(Date.parse(r.openedOn))) return null;
  return {
    key: r.key, kind: r.kind as UrgentKind, openedOn: r.openedOn,
    routed: r.routed === "lead" || r.routed === "deputy" ? r.routed : null,
    space: chatSpaceFor(community ? "community_post" : social ? "high_risk" : r.kind as AlertKind, "space" in r ? r.space : undefined),
  };
}

const iso = (s: number) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Look for new urgent follow-ups and post a notice for them. Does nothing until a Chat space and the service user are set up. */
export async function pollUrgent(env: Env): Promise<void> {
  if (!chatOn(env) || !serviceReady(env)) {
    // Switched off: forget the place, so switching on later doesn't announce everything in between.
    await dropState(env, CURSOR, AFTER, COMMUNITY_SEEN, SOCIAL_SEEN);
    return;
  }
  const t = now();
  const cursor = await getState(env, CURSOR), after = (await getState(env, AFTER))?.value ?? null;
  if (!cursor) {
    await setState(env, CURSOR, String(t), t);
    await setState(env, CHAT_OK, String(t), t);
    return;
  }

  let answer: unknown;
  try {
    answer = await alertsGet(env, "/urgent", { since: iso(Math.max(0, Number(cursor.value) - (after ? 0 : OVERLAP_S))), ...(after ? { after } : {}) });
  } catch (e) {
    console.error("chat_poll_failed", e instanceof Error ? e.message : "unknown");
    return; // the place hasn't moved, so the next run asks again
  }
  const raw = (answer as { items?: unknown } | null)?.items;
  const rows = Array.isArray(raw) ? raw : [];
  const items: (UrgentItem & { mac: string })[] = [];
  const addNew = async (r: UrgentItem) => {
    const m = await mac(env.TOKEN_ENC_KEY, "chat-alert", r.key);
    if (!(await env.DB.prepare("SELECT 1 FROM chat_seen WHERE key_mac = ?").bind(m).first())) items.push({ ...r, mac: m });
  };
  let last = Number(cursor.value), read = after;
  for (const x of rows) {
    const r = cleanItem(x);
    if (!r) { console.error("chat_row_skipped"); continue; }
    last = Math.floor(Date.parse(r.openedOn) / 1000);
    read = r.key;
    await addNew(r);
  }
  // The community's and the social messages come whole each time and have no place to keep, so they never move the one above.
  // On a sandbox the first look only remembers what is waiting: made-up posts must not reach the real safety space at once.
  const test = inSandbox(env.SF_MEMBER_URL), looked: string[] = [];
  for (const [name, seen] of [["community", COMMUNITY_SEEN], ["social", SOCIAL_SEEN]] as const) {
    const whole = (answer as Record<string, unknown> | null)?.[name];
    if (!Array.isArray(whole)) continue;
    const firstLook = test && !(await getState(env, seen));
    if (firstLook) looked.push(seen);
    for (const x of whole.slice(0, COMMUNITY_MAX)) {
      const r = cleanItem(x);
      if (r) await addNew(firstLook ? { ...r, space: null } : r); else console.error("chat_row_skipped");
    }
  }

  // One notice per space. An item whose space is off (or not set up here) is remembered without a notice.
  const bySpace = new Map<ChatSpace, typeof items>();
  const quiet: typeof items = [];
  for (const i of items) {
    if (i.space && webhookFor(env, i.space)) bySpace.set(i.space, [...(bySpace.get(i.space) ?? []), i]);
    else quiet.push(i);
  }
  const failing = await getState(env, CHAT_FAILING);
  let allPosted = true;
  for (const [space, list] of bySpace) {
    const ok = await postChat(env, space, urgentText(list, env.APP_ORIGIN ?? "", test));
    const what = `${space === "urgent" ? "safety" : "systems"} space: ${[
      list.some((i) => i.kind === "high_risk") && many(list.filter((i) => i.kind === "high_risk").length, "urgent follow-up"),
      list.some((i) => i.kind === "call_request") && many(list.filter((i) => i.kind === "call_request").length, "call request"),
      list.some((i) => i.kind === "social_urgent") && many(list.filter((i) => i.kind === "social_urgent").length, "social message"),
      ...communityCounts(list),
    ].filter(Boolean).join(", ")}`;
    if (ok) {
      await remember(env, list, t);
      await setState(env, CHAT_SENT, String(t), t);
      await audit(env, { actorName: "Google Chat", action: "chat.notice", outcome: "ok", detail: what });
    } else {
      allPosted = false;
      // One line in the activity log when it starts failing, not one a minute.
      if (!failing) await audit(env, { actorName: "Google Chat", action: "chat.notice", outcome: "error", detail: what });
    }
  }
  await remember(env, quiet, t);
  for (const seen of looked) await setState(env, seen, String(t), t);

  if (!allPosted) {
    if (!failing) await setState(env, CHAT_FAILING, String(t), t);
    return; // try again next minute; what did get through is remembered
  }
  if (failing) await dropState(env, CHAT_FAILING);
  // A full page means more are waiting: the next look starts right after the last one read, with no look-back. The time
  // alone won't do: an import can open more than a page in one second, and the same page would come back forever.
  // Otherwise everything up to now has been seen; the look-back covers late saves.
  const more = rows.length >= PAGE && read !== null;
  await setState(env, CURSOR, String(more ? last : Math.max(last, t, Number(cursor.value))), t);
  await (more ? setState(env, AFTER, read!, t) : dropState(env, AFTER));
  await setState(env, CHAT_OK, String(t), t);
}

async function remember(env: Env, list: { mac: string }[], t: number): Promise<void> {
  for (let i = 0; i < list.length; i += 50) {
    await env.DB.batch(list.slice(i, i + 50).map((x) => env.DB.prepare("INSERT OR IGNORE INTO chat_seen (key_mac, at) VALUES (?, ?)").bind(x.mac, t)));
  }
}

/** Daily: forget announced items once Salesforce no longer looks back that far. */
export async function chatDaily(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM chat_seen WHERE at < ?").bind(now() - KEEP_S).run();
}
