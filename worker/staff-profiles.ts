// The people under a shared staff login (Seth, Dec 29 2026: people "log in with different Salesforce users", and then "a separate screen
// where each individual signs in with a profile underneath that, so we can track individual usage").
//
//   /api/profile          right after "Log in with Salesforce", before anything else opens
//     GET  /              which login this is, and whether anyone is set up under it. Never the names: a wrong one is just wrong
//     POST /signin        {name, pin}
//     POST /pin           {name, secret, pin}   set a PIN with the start code, or change it with the PIN they have. Signs them in
//     POST /first         {first, last, pin}    a super admin's own login with nobody set up: makes their own profile
//     POST /leave         {}                    "Switch person": the Salesforce sign-in stays, the next person gives their PIN
//   /api/staff-profiles   super admins (Salesforce says who is one, on every call)
//     GET  /              every login and everyone under it, and whether each has a PIN
//     POST /              {id, login, first, last, signIn, contact}   add or change someone. A new one comes with a start code
//     POST /:id/start     {}                    a new start code. The old PIN stops working and they are signed out
//     POST /:id/active    {active}              turn someone off, or on again with a new start code
//
// All of it is in the app's own database (staff-people.ts): Salesforce only ever sees the login (Seth, Dec 29 2026: "That is just for
// the app"). A profile opens nothing: the login's permission sets decide that, and a PIN is no use without the login. Wrong tries slow down, never lock out.
// The activity log gets the person and the step: never a PIN, a code or a name that was typed. Never an agent tool.

import { Hono } from "hono";
import { NAME_MAX, START_DAYS, START_LENGTH, digitsOnly, pinProblem, plainName, type PinState, type ProfileGate, type ProfileSaved, type ProfilesData, type ProfileLogin, type StaffProfile } from "../src/lib/staff-profiles";
import { endGrant } from "./agent-store";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, profilesOn, requireAppWrite, requireLogin, requireSession, validId, type C } from "./guard";
import { NIGHT_S, clearSlowDown, memberKey, slowDown, uncount, type Limit } from "./member-store";
import { hashPassword, verifyPassword, wastePasswordCheck } from "./password";
import { SalesforceError } from "./salesforce";
import { audit, now, visitUpsert } from "./session";
import { backFor, staffMark } from "./staff-back";
import { mockStaff } from "./mock";
import { staffLogins } from "./staff-access";
import { ProfileRefusal, everyoneIn, isProfileId, keepPerson, personById, turnPerson, underLogin, type Person } from "./staff-people";
import type { Env, StaffSession, Vars } from "./types";

type App = { Bindings: Env; Variables: Vars };
/** One person's name under one login, and everyone's under it together. */
const PIN_LIMIT: Limit = { free: 5, capS: 900, quietS: NIGHT_S };
const LOGIN_LIMIT: Limit = { free: 40, capS: 60, quietS: NIGHT_S };

const id = (x: unknown): x is string => typeof x === "string" && isSfId(x);
const isPersonId = (c: C, x: unknown): boolean => typeof x === "string" && x.startsWith("003") && validId(c, x);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
const short = (x: unknown, max: number): string | null => (typeof x === "string" && x.length <= max * 4 && x.trim().length > 0 && x.trim().length <= max ? x.trim() : null);

/** Every login with the app, as Salesforce lists them for a super admin. Anyone else is refused there. */
async function loginsFor(c: C): Promise<ProfileLogin[]> {
  return useMock(c.env, c.req.url) ? mockStaff().staff.map((l) => ({ id: l.id, name: l.name, track: l.track })) : staffLogins(c);
}
async function isSuper(c: C): Promise<boolean> {
  try {
    await loginsFor(c);
    return true;
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "forbidden") return false;
    throw e;
  }
}
/** A reason the page has words for, or the usual answer for trouble. */
const trouble = (c: C, e: unknown): Response | Promise<Response> =>
  e instanceof ProfileRefusal ? c.json({ error: e.code }, e.code === "bad_name" ? 400 : 409) : handleSfError(c, e);
const log = (c: C, action: string, outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
};

// ── PINs ─────────────────────────────────────────────────────────────────────

interface PinRow { profile_id: string; login_id: string; pin_hash: string | null; start_hash: string | null; start_expires: number | null }
const pinOf = (env: Env, profile: string) => env.DB.prepare("SELECT * FROM staff_pins WHERE profile_id = ?").bind(profile).first<PinRow>();
const stateOf = (r: PinRow | undefined): PinState => (!r ? "none" : r.pin_hash ? "set" : !r.start_hash ? "none" : (r.start_expires ?? 0) > now() ? "start" : "expired");

/** The scrambled form also holds whose it is, so one copied to another row never opens it. */
const scramble = (env: Env, kind: "pin" | "start", profile: string, digits: string) => hashPassword(memberKey(env), `${kind} ${profile} ${digits}`);
const matches = (env: Env, kind: "pin" | "start", profile: string, digits: string, stored: string) => verifyPassword(memberKey(env), `${kind} ${profile} ${digits}`, stored);

async function keepPin(env: Env, profile: string, login: string, pin: string): Promise<void> {
  const hash = await scramble(env, "pin", profile, pin);
  await env.DB.prepare(
    `INSERT INTO staff_pins (profile_id, login_id, pin_hash, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (profile_id) DO UPDATE SET login_id = ?2, pin_hash = ?3, start_hash = NULL, start_expires = NULL, updated_at = ?4`,
  ).bind(profile, login, hash, now()).run();
}
function startCode(): string {
  // Numbers past the last full round are drawn again, so every code is as likely as any other.
  const top = 10 ** START_LENGTH, round = Math.floor(2 ** 32 / top) * top, n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= round);
  return String(n[0] % top).padStart(START_LENGTH, "0");
}
/** A new start code: the old PIN stops, and so does whatever they had open. */
async function giveStart(env: Env, profile: string, login: string): Promise<string> {
  const code = startCode(), hash = await scramble(env, "start", profile, code);
  await env.DB.prepare(
    `INSERT INTO staff_pins (profile_id, login_id, start_hash, start_expires, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (profile_id) DO UPDATE SET login_id = ?2, pin_hash = NULL, start_hash = ?3, start_expires = ?4, updated_at = ?5`,
  ).bind(profile, login, hash, now() + START_DAYS * 86400, now()).run();
  await endFor(env, profile);
  return code;
}
/** Whatever this person has open goes back to the PIN screen, and their AI agents stop. except: the browser they are changing it in. */
async function endFor(env: Env, profile: string, except = ""): Promise<void> {
  await env.DB.prepare("UPDATE sessions SET profile_id = NULL, profile_name = NULL, return_to = NULL WHERE profile_id = ? AND id_hash <> ?").bind(profile, except).run();
  const mine = await env.DB.prepare("SELECT id FROM agent_grants WHERE profile_id = ?").bind(profile).all<{ id: string }>();
  for (const g of mine.results) await endGrant(env, g.id);
}

// ── the screen after Salesforce ──────────────────────────────────────────────

export const profileGate = new Hono<App>();
profileGate.use("*", requireLogin);
profileGate.use("*", async (c, next) => {
  if (!profilesOn(c.env) || !c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  await next();
});

/** Nobody under this login can sign in: no PIN, and no start code still good. */
async function nobody(env: Env, login: string): Promise<boolean> {
  return !(await env.DB.prepare("SELECT 1 FROM staff_pins WHERE login_id = ? AND (pin_hash IS NOT NULL OR start_expires > ?) LIMIT 1").bind(login, now()).first());
}

/** From now on this session is theirs. Gives the page to go to and the mark that page sends. */
async function enter(c: C, who: Person): Promise<{ next: string; page: string }> {
  const s = c.get("session"), t = now(), env = c.env;
  const seen = await env.DB.prepare("SELECT last_seen_at FROM staff_visits WHERE sf_user_id = ?").bind(who.id).first<{ last_seen_at: number }>();
  const kept = await env.DB.prepare("SELECT return_to FROM sessions WHERE id_hash = ?").bind(s.idHash).first<{ return_to: string | null }>();
  await env.DB.batch([
    env.DB.prepare("UPDATE sessions SET profile_id = ?, profile_name = ?, return_to = NULL, since_at = ? WHERE id_hash = ?").bind(who.id, who.name, seen?.last_seen_at ?? null, s.idHash),
    visitUpsert(env, who.id, t),
  ]);
  const now_: StaffSession = { ...s, profileId: who.id, ownContact: who.contact_id, displayName: who.name };
  c.set("session", now_);
  await log(c, "profile.signin", "ok", who.id);
  return { next: await backFor(env, kept?.return_to ?? "/", now_), page: await staffMark(env, now_) };
}

/** Counts a try before it is checked. Seconds to wait, or 0. */
async function counted(c: C, name: string): Promise<number> {
  const login = c.get("session").sfUserId;
  return (await slowDown(c.env, "staff-pin", `${login} ${name}`, PIN_LIMIT)) || (await slowDown(c.env, "staff-login", login, LOGIN_LIMIT));
}
async function right(c: C, name: string): Promise<void> {
  const login = c.get("session").sfUserId;
  await clearSlowDown(c.env, "staff-pin", `${login} ${name}`);
  await uncount(c.env, "staff-login", login);
}
const slow = (c: C, seconds: number) => c.json({ error: "slow_down", seconds }, 429, { "Retry-After": String(seconds) });

/** The person with that sign-in name whose PIN (or, with start, whose start code) this is. Takes as long when there is nobody. */
async function whoIs(c: C, name: string, secret: string, start: boolean): Promise<Person | null> {
  const s = c.get("session"), p = (await underLogin(c.env, s.sfUserId)).find((x) => plainName(x.sign_in) === name) ?? null;
  const row = p && (await pinOf(c.env, p.id));
  const stored = !row || row.login_id !== s.sfUserId ? null : row.pin_hash ? { kind: "pin" as const, hash: row.pin_hash }
    : start && row.start_hash && (row.start_expires ?? 0) > now() ? { kind: "start" as const, hash: row.start_hash } : null;
  if (!p || !stored) {
    await wastePasswordCheck(memberKey(c.env), secret);
    return null;
  }
  return (await matches(c.env, stored.kind, p.id, secret, stored.hash)) ? p : null;
}
const wrong = async (c: C) => {
  await log(c, "profile.signin", "denied", null, "wrong name or number");
  return c.json({ error: "wrong_pin" }, 403);
};

profileGate.get("/", async (c) => {
  const s = c.get("session");
  try {
    const none = await nobody(c.env, s.sfUserId);
    return c.json({ login: s.loginName ?? s.displayName, first: none && (await isSuper(c)), empty: (await underLogin(c.env, s.sfUserId)).length === 0 } satisfies ProfileGate);
  } catch (e) {
    return handleSfError(c, e);
  }
});

profileGate.post("/signin", requireAppWrite, async (c) => {
  const b = await jsonObject(c), name = short(b?.name, NAME_MAX), pin = typeof b?.pin === "string" ? digitsOnly(b.pin) : "";
  if (!only(b, ["name", "pin"]) || !name || !pin || pin.length > 20) return c.json({ error: "wrong_pin" }, 403);
  const typed = plainName(name), wait = await counted(c, typed);
  if (wait) return slow(c, wait);
  try {
    const who = await whoIs(c, typed, pin, false);
    if (!who) return wrong(c);
    await right(c, typed);
    return c.json(await enter(c, who));
  } catch (e) {
    return handleSfError(c, e);
  }
});

profileGate.post("/pin", requireAppWrite, async (c) => {
  const b = await jsonObject(c), name = short(b?.name, NAME_MAX), secret = typeof b?.secret === "string" ? digitsOnly(b.secret) : "", pin = typeof b?.pin === "string" ? digitsOnly(b.pin) : "";
  if (!only(b, ["name", "secret", "pin"]) || !name || !secret || secret.length > 20) return c.json({ error: "wrong_pin" }, 403);
  const bad = pinProblem(pin) ?? (secret === pin ? "pin_same" : null);
  if (bad) return c.json({ error: bad }, 400);
  const typed = plainName(name), wait = await counted(c, typed);
  if (wait) return slow(c, wait);
  try {
    const who = await whoIs(c, typed, secret, true);
    if (!who) return wrong(c);
    await keepPin(c.env, who.id, c.get("session").sfUserId, pin);
    await endFor(c.env, who.id, c.get("session").idHash);
    await right(c, typed);
    const in_ = await enter(c, who);
    await log(c, "profile.pin", "ok", who.id);
    return c.json(in_);
  } catch (e) {
    return handleSfError(c, e);
  }
});

profileGate.post("/first", requireAppWrite, async (c) => {
  const b = await jsonObject(c), first = short(b?.first, NAME_MAX), last = short(b?.last, NAME_MAX), pin = typeof b?.pin === "string" ? digitsOnly(b.pin) : "";
  if (!only(b, ["first", "last", "pin"]) || !first || !last) return c.json({ error: "bad_name" }, 400);
  const bad = pinProblem(pin);
  if (bad) return c.json({ error: bad }, 400);
  const s = c.get("session");
  try {
    if (!(await nobody(c.env, s.sfUserId)) || !(await isSuper(c))) {
      await log(c, "profile.first", "denied", null);
      return c.json({ error: "not_first" }, 409);
    }
    // Every PIN here is gone, or none was ever set: the same name picks their own profile up again. Any other name can't get in.
    const people = await underLogin(c.env, s.sfUserId), had = people.find((p) => plainName(p.name) === plainName(`${first} ${last}`));
    if (people.length && !had) return c.json({ error: "not_first" }, 409);
    const who = had ?? (await keepPerson(c.env, null, { id: s.sfUserId, name: s.loginName ?? s.displayName }, { first, last, signIn: last, contact: null }));
    await keepPin(c.env, who.id, s.sfUserId, pin);
    const in_ = await enter(c, who);
    await log(c, "profile.first", "ok", who.id);
    return c.json(in_);
  } catch (e) {
    return trouble(c, e);
  }
});

profileGate.post("/leave", requireAppWrite, async (c) => {
  const s = c.get("session");
  if (s.profileId) {
    await c.env.DB.prepare("UPDATE sessions SET profile_id = NULL, profile_name = NULL, return_to = NULL WHERE id_hash = ?").bind(s.idHash).run();
    await log(c, "profile.leave", "ok", s.profileId);
  }
  return c.json({ ok: true });
});

// ── the super admins' page ───────────────────────────────────────────────────

export const staffProfiles = new Hono<App>();
staffProfiles.use("*", requireSession);
staffProfiles.use("*", async (c, next) => {
  if (!c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  await next();
});

const told = (c: C, p: Person, pin: PinState): StaffProfile => ({
  id: p.id, name: p.name, first: p.first_name, last: p.last_name, signIn: p.sign_in, active: p.active === 1, login: p.login_id, loginName: p.login_name,
  contactId: p.contact_id, me: p.id === c.get("session").profileId, pin,
});
async function pins(env: Env): Promise<Map<string, PinRow>> {
  const r = await env.DB.prepare("SELECT * FROM staff_pins").all<PinRow>();
  return new Map(r.results.map((x) => [x.profile_id, x]));
}
async function everyone(c: C): Promise<ProfilesData> {
  // Salesforce first: it is what says whether this person may see any of it.
  const logins = await loginsFor(c), rows = await pins(c.env);
  return { on: profilesOn(c.env), logins, people: (await everyoneIn(c.env)).map((p) => told(c, p, stateOf(rows.get(p.id)))) };
}
const refused = async (c: C, e: unknown, action: string, about: string | null) => {
  await log(c, action, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, e instanceof ProfileRefusal || e instanceof SalesforceError ? e.code : "error");
  return trouble(c, e);
};

staffProfiles.get("/", async (c) => {
  try {
    return c.json(await everyone(c));
  } catch (e) {
    return trouble(c, e);
  }
});

staffProfiles.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["id", "login", "first", "last", "signIn", "contact"]) || !id(b.login) || (b.id !== null && !isProfileId(b.id)) || (b.contact !== null && !isPersonId(c, b.contact))) return c.json({ error: "bad_request" }, 400);
  const first = short(b.first, NAME_MAX), last = short(b.last, NAME_MAX), signIn = short(b.signIn, NAME_MAX);
  if (!first || !last || !signIn) return c.json({ error: "bad_name" }, 400);
  const action = b.id === null ? "profile.add" : "profile.change";
  try {
    const login = (await loginsFor(c)).find((l) => l.id === b.login), was = b.id === null ? null : await personById(c.env, b.id as string);
    if (b.id !== null && !was) return c.json({ error: "not_found" }, 404);
    if (!login && !was) throw new ProfileRefusal("no_login");
    if (was && was.login_id !== b.login) return c.json({ error: "bad_request" }, 400);
    // Nobody opens their own record by unlinking it.
    if (was && was.id === c.get("session").profileId && was.contact_id !== b.contact) throw new ProfileRefusal("own_profile");
    const p = await keepPerson(c.env, was, login ?? { id: was!.login_id, name: was!.login_name }, { first, last, signIn, contact: b.contact as string | null });
    await log(c, action, "ok", p.id);
    if (b.id === null) return c.json({ person: told(c, p, "start"), start: await giveStart(c.env, p.id, p.login_id) } satisfies ProfileSaved);
    // Their new name shows on what they do from now on, also where they are signed in already.
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE sessions SET profile_name = ? WHERE profile_id = ?").bind(p.name, p.id),
      c.env.DB.prepare("UPDATE agent_grants SET display_name = ? WHERE profile_id = ?").bind(p.name, p.id),
    ]);
    return c.json({ person: told(c, p, stateOf((await pinOf(c.env, p.id)) ?? undefined)), start: null } satisfies ProfileSaved);
  } catch (e) {
    return refused(c, e, action, isProfileId(b.id) ? b.id : null);
  }
});

staffProfiles.post("/:id/start", requireAppWrite, async (c) => {
  const about = c.req.param("id");
  if (!isProfileId(about) || !only(await jsonObject(c), [])) return c.json({ error: "bad_request" }, 400);
  try {
    const p = (await everyone(c)).people.find((x) => x.id === about);
    if (!p || !p.active) return c.json({ error: "not_found" }, 404);
    if (p.me) return c.json({ error: "own_profile" }, 409);
    const start = await giveStart(c.env, p.id, p.login);
    await log(c, "profile.start_code", "ok", p.id);
    return c.json({ person: { ...p, pin: "start" }, start } satisfies ProfileSaved);
  } catch (e) {
    return refused(c, e, "profile.start_code", about);
  }
});

staffProfiles.post("/:id/active", requireAppWrite, async (c) => {
  const about = c.req.param("id"), b = await jsonObject(c);
  if (!isProfileId(about) || !only(b, ["active"]) || typeof b.active !== "boolean") return c.json({ error: "bad_request" }, 400);
  const action = b.active ? "profile.on" : "profile.off";
  try {
    await loginsFor(c);   // super admins only
    if (about === c.get("session").profileId) throw new ProfileRefusal("own_profile");
    const p = await turnPerson(c.env, about, b.active);
    if (!p) return c.json({ error: "not_found" }, 404);
    await log(c, action, "ok", p.id);
    if (b.active) return c.json({ person: told(c, p, "start"), start: await giveStart(c.env, p.id, p.login_id) } satisfies ProfileSaved);
    await c.env.DB.prepare("DELETE FROM staff_pins WHERE profile_id = ?").bind(p.id).run();
    await endFor(c.env, p.id);
    return c.json({ person: told(c, p, "none"), start: null } satisfies ProfileSaved);
  } catch (e) {
    return refused(c, e, action, about);
  }
});
