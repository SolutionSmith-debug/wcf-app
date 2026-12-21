// Salesforce for the member side. Members have no Salesforce login, so these calls run as one
// limited Salesforce user (client credentials) that can run the Apex classes WCF_MemberApi and
// WCF_MemberApplication and nothing else: it has no access to any object, so its key opens no records on its own.

import { open, seal } from "./crypto";
import { mockMemberHome } from "./mock";
import { SalesforceError, isSalesforceHost } from "./salesforce";
import { now } from "./session";
import type { Env, MemberHome } from "./types";

const BASE = "/services/apexrest/wcfmember/v1";
export const APPLY_BASE = "/services/apexrest/wcfmemberapply/v1";
const TIMEOUT_MS = 15_000;
const TOKEN_KEY = "service_token";

/** The Salesforce user for the member side isn't set up on this deployment. */
export class MemberServiceOff extends Error {}

export const serviceReady = (env: Env): boolean => Boolean(env.SF_MEMBER_URL && env.SF_MEMBER_CLIENT_ID && env.SF_MEMBER_CLIENT_SECRET);

async function newToken(env: Env): Promise<string> {
  const res = await fetch(new URL("/services/oauth2/token", env.SF_MEMBER_URL), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.SF_MEMBER_CLIENT_ID!, client_secret: env.SF_MEMBER_CLIENT_SECRET! }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new SalesforceError("upstream", `service sign-in ${res.status}`);
  const token = ((await res.json()) as { access_token?: unknown }).access_token;
  if (typeof token !== "string" || !token) throw new SalesforceError("upstream", "service sign-in gave no token");
  await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(TOKEN_KEY, await seal(env.TOKEN_ENC_KEY, token), now()).run();
  return token;
}

async function savedToken(env: Env): Promise<string | null> {
  const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(TOKEN_KEY).first<{ value: string }>();
  try {
    return row ? await open(env.TOKEN_ENC_KEY, row.value) : null;
  } catch {
    return null;
  }
}

/** One call as the service user, with one fresh sign-in if the saved one has ended. */
export async function serviceCall(env: Env, path: string, query: Record<string, string> = {}, body?: { type: string; data: string | Uint8Array }, timeoutMs = TIMEOUT_MS): Promise<Response> {
  if (!serviceReady(env)) throw new MemberServiceOff();
  if (!isSalesforceHost(env.SF_MEMBER_URL!)) throw new SalesforceError("upstream", "bad member service address");
  const u = new URL(path, env.SF_MEMBER_URL);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const go = (t: string) => fetch(u, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json", ...(body ? { "Content-Type": body.type } : {}) },
    body: body?.data,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const saved = await savedToken(env);
  let res = await go(saved ?? (await newToken(env)));
  if (res.status === 401 && saved) res = await go(await newToken(env));
  return res;
}

/** GET from WCF_MemberApi. */
export async function serviceGet(env: Env, path: string, query: Record<string, string>): Promise<unknown> {
  const res = await serviceCall(env, BASE + path, query);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member service ${res.status}`);
  return res.json();
}

export const isRecordId = (x: unknown): x is string => typeof x === "string" && /^003[A-Za-z0-9]{15}$/.test(x);
const TRACK_LABEL = { resiliency: "Resiliency Program", k9: "Service Dog Program" } as const;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object") : []);

/** The signed-in member's own steps. contactId comes from the session and is checked again on the answer. */
export async function memberHome(env: Env, contactId: string, mock: boolean): Promise<MemberHome> {
  if (mock) return mockMemberHome(contactId);
  const raw = (await serviceGet(env, "/home", { contact: contactId })) as Record<string, unknown> | null;
  if (!raw || !isRecordId(raw.contactId) || raw.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return {
    firstName: typeof raw.firstName === "string" && raw.firstName ? raw.firstName.slice(0, 80) : null,
    tracks: list(raw.tracks).flatMap((t) => (t.key === "resiliency" || t.key === "k9" ? [{
      key: t.key,
      label: TRACK_LABEL[t.key],
      steps: list(t.steps).slice(0, 12).map((s) => ({
        label: typeof s.label === "string" ? s.label.slice(0, 80) : "",
        done: s.done === true,
        date: typeof s.date === "string" && YMD.test(s.date) ? s.date : null,
      })),
    }] : [])),
  };
}
