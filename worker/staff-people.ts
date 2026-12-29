// Who is under each staff login, in the app's own database (Seth, Dec 29 2026: "Salesforce does not need to record the different login
// pins in the app. That is just for the app"). The screens and their routes are in staff-profiles.ts.

import { NAME_MAX, plainName } from "../src/lib/staff-profiles";
import { now } from "./session";
import type { Env, StaffSession } from "./types";

export interface Person {
  id: string; login_id: string; login_name: string; first_name: string; last_name: string; name: string; sign_in: string; contact_id: string | null; active: number;
}
/** A reason the page has words for. */
export class ProfileRefusal extends Error {
  constructor(public readonly code: string) { super(code); }
}
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
/** Shaped like a Salesforce Id, so it fits wherever a person's Id goes, but no Salesforce record starts with "prf". */
function newId(): string {
  let out = "prf";
  while (out.length < 18) for (const n of crypto.getRandomValues(new Uint8Array(24))) if (n < LETTERS.length * 4 && out.length < 18) out += LETTERS[n % LETTERS.length];
  return out;
}
export const isProfileId = (x: unknown): x is string => typeof x === "string" && /^prf[A-Za-z0-9]{15}$/.test(x);

export const everyoneIn = async (env: Env): Promise<Person[]> => (await env.DB.prepare("SELECT * FROM staff_profiles ORDER BY name COLLATE NOCASE, id").all<Person>()).results;
export const underLogin = async (env: Env, login: string): Promise<Person[]> => (await everyoneIn(env)).filter((p) => p.login_id === login && p.active === 1);
export const personById = (env: Env, id: string) => env.DB.prepare("SELECT * FROM staff_profiles WHERE id = ?").bind(id).first<Person>();

/** One line, single spaces, starting with a letter. */
export function nameWord(x: unknown): string {
  const t = typeof x === "string" ? x.trim().replace(/\s+/g, " ") : "";
  if (t.length > NAME_MAX || !/^\p{L}[\p{L}\p{M}\p{N}'\u2019. -]*$/u.test(t)) throw new ProfileRefusal("bad_name");
  return t;
}
export interface Typed { first: string; last: string; signIn: string; contact: string | null }
/** Adds someone (was: null) or changes them. Nobody moves to another login: what they did under this one keeps its name. */
export async function keepPerson(env: Env, was: Person | null, login: { id: string; name: string }, t: Typed): Promise<Person> {
  const first = nameWord(t.first), last = nameWord(t.last), signIn = nameWord(t.signIn), name = `${first} ${last}`, others = (await everyoneIn(env)).filter((p) => p.login_id === login.id && p.id !== was?.id);
  // The name is what everyone reads on what they did, so two people under one login never share it.
  if (others.some((p) => plainName(p.name) === plainName(name))) throw new ProfileRefusal("same_name");
  if (others.some((p) => plainName(p.sign_in) === plainName(signIn))) throw new ProfileRefusal("taken");
  const id = was?.id ?? newId();
  try {
    await env.DB.prepare(
      `INSERT INTO staff_profiles (id, login_id, login_name, first_name, last_name, name, sign_in, sign_in_key, contact_id, active, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10)
       ON CONFLICT (id) DO UPDATE SET login_name = ?3, first_name = ?4, last_name = ?5, name = ?6, sign_in = ?7, sign_in_key = ?8, contact_id = ?9`,
    ).bind(id, login.id, login.name, first, last, name, signIn, plainName(signIn), t.contact, now()).run();
  } catch (e) {
    if (e instanceof Error && /UNIQUE/i.test(e.message)) throw new ProfileRefusal("taken");   // two super admins at the same moment
    throw e;
  }
  return (await personById(env, id))!;
}
export async function turnPerson(env: Env, id: string, on: boolean): Promise<Person | null> {
  await env.DB.prepare("UPDATE staff_profiles SET active = ? WHERE id = ?").bind(on ? 1 : 0, id).run();
  return personById(env, id);
}

/** Whose time an entry is (staff_time). One from before there were profiles is the login's: somebody's own only while they are alone on it. */
export async function timeOf(env: Env, s: StaffSession, ids: string[]): Promise<Map<string, boolean>> {
  if (!s.profileId) return new Map(ids.map((i) => [i, true]));
  const rows = (await env.DB.prepare("SELECT entry_id, profile_id FROM staff_time WHERE entry_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{ entry_id: string; profile_id: string }>()).results;
  const by = new Map(rows.map((r) => [r.entry_id, r.profile_id])), alone = rows.length < ids.length && (await underLogin(env, s.sfUserId)).length === 1;
  return new Map(ids.map((i) => [i, by.has(i) ? by.get(i) === s.profileId : alone]));
}
export async function keepTime(env: Env, s: StaffSession, entry: string): Promise<void> {
  if (s.profileId) await env.DB.prepare("INSERT OR IGNORE INTO staff_time (entry_id, login_id, profile_id) VALUES (?, ?, ?)").bind(entry, s.sfUserId, s.profileId).run();
}
