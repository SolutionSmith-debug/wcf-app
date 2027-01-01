// Whose hours, meeting or call something is, when several people share one staff login (staff-people.ts). Salesforce keeps a code made
// from who signed in, which names nobody, and the login: "Salesforce does not need to record the different login pins in the app. That
// is just for the app" (Seth, Dec 29 2026). Here the code becomes a person again. The browser gets the same ids as in Team chat: a
// profile's, or a login's when nobody is under it. Never the code.

import type { TrackKey } from "../src/lib/tracks";
import { sha256Hex } from "./crypto";
import { profilesOn } from "./guard";
import { everyoneIn, type Person } from "./staff-people";
import type { Env, StaffSession } from "./types";

/** What Salesforce keeps for one person: the same every time, and nothing in it says who. */
export const scheduleKey = async (id: string): Promise<string> => (await sha256Hex(`wcf-schedule\n${id}`)).slice(0, 32);
export interface Login { id: string; name: string; track: TrackKey | null }
export interface Someone { id: string; name: string; login: string; track: TrackKey | null }

export class SchedulePeople {
  private keys = new Map<string, Person>();
  private constructor(private staff: Person[]) {}
  static async open(env: Env): Promise<SchedulePeople> {
    const p = new SchedulePeople(profilesOn(env) ? await everyoneIn(env) : []);
    await Promise.all(p.staff.map(async (x) => p.keys.set(await scheduleKey(x.id), x)));
    return p;
  }
  static meOf = (s: StaffSession): string => s.profileId ?? s.sfUserId;

  private under(login: string): Person[] { return this.staff.filter((p) => p.active === 1 && p.login_id === login); }

  /** Everyone in the Team Room: a login with people under it is those people. */
  everyone(logins: Login[]): Someone[] {
    return logins.flatMap((l): Someone[] => {
      const them = this.under(l.id);
      return them.length ? them.map((p) => ({ id: p.id, name: p.name, login: l.id, track: l.track })) : [{ id: l.id, name: l.name, login: l.id, track: l.track }];
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  /** Who a code is, also someone who has left. null: a login's own code from before there were people under it, or nobody the app knows. */
  async of(key: unknown, login: unknown, loginName: string | null): Promise<{ id: string; name: string } | null> {
    if (typeof key !== "string") return null;
    const p = this.keys.get(key);
    if (p) return { id: p.id, name: p.name };
    return typeof login === "string" && loginName && key === (await scheduleKey(login)) ? { id: login, name: loginName } : null;
  }
  /** What a member sees once a time is set: a first name, or null when the app doesn't know whose the call is. */
  async first(key: unknown, login: unknown, loginFirst: string | null): Promise<string | null> {
    if (typeof key !== "string") return null;
    const p = this.keys.get(key);
    if (p) return p.first_name;
    return typeof login === "string" && this.under(login).length === 0 && key === (await scheduleKey(login)) ? loginFirst : null;
  }
  /** Whether a code is somebody who is still here. */
  here(key: unknown): boolean {
    const p = typeof key === "string" ? this.keys.get(key) : undefined;
    return !p || p.active === 1;
  }
  /** What to send Salesforce for someone a page picked. A profile's login, or the login itself while nobody is under it. */
  async pick(id: string): Promise<{ key: string; login: string } | null> {
    const p = this.staff.find((x) => x.id === id);
    if (p ? p.active !== 1 : id.startsWith("prf") || this.under(id).length > 0) return null;
    return { key: await scheduleKey(id), login: p ? p.login_id : id };
  }
}
