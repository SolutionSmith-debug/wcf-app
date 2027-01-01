// Who has an app account, told to Salesforce: the day it was made, on the person's own record (Contact.App_Account_On__c).
//
// Salesforce sends two emails of its own about the Resiliency intake to people who apply for a service dog. Since the intake is answered
// in the app (Seth, Dec 31 2026: "Yes, in the app"), those open the app for anyone who has an account, and the old link for nobody else.
//
// Every minute this looks for accounts made since the last one it told Salesforce about. Nothing new = no call. The first run
// covers the accounts that were there before. A call that fails leaves the place where it was, so the next minute tries again.

import { etToday } from "./handler-data";
import { servicePost, serviceReady } from "./member-data";
import { now } from "./session";
import type { Env } from "./types";

/** The last account told: when it was made, and its id. */
const PLACE = "account_marks";
/** WCF_MemberApi takes this many at a time. */
const PAGE = 50;
/** An account this fresh waits for the next look: one made in the same second could still be on its way into the table. */
const SETTLE_S = 10;

export async function markAccounts(env: Env): Promise<{ told: number } | null> {
  if (!serviceReady(env)) return null;
  const saved = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(PLACE).first<{ value: string }>();
  const [at, id = ""] = (saved?.value ?? "0|").split("|");
  const { results } = await env.DB.prepare(
    "SELECT id, contact_id, created_at FROM members WHERE (created_at > ?1 OR (created_at = ?1 AND id > ?2)) AND created_at <= ?3 ORDER BY created_at, id LIMIT ?4",
  ).bind(Number(at) || 0, id, now() - SETTLE_S, PAGE).all<{ id: string; contact_id: string; created_at: number }>();
  if (!results.length) return { told: 0 };
  const answer = await servicePost(env, "/accounts", { accounts: results.map((m) => ({ contact: m.contact_id, on: etToday(m.created_at * 1000) })) });
  // One that wouldn't save keeps the old emails. It must not hold up everyone after it.
  const left = (answer as { left?: unknown } | null)?.left;
  if (typeof left === "number" && left > 0) console.error("account_marks_left", left);
  const last = results[results.length - 1];
  await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(PLACE, `${last.created_at}|${last.id}`, now()).run();
  return { told: results.length };
}
