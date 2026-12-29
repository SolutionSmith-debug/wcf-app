// Puts the person's name where Salesforce has only the shared login's (Seth, Dec 29 2026: profiles are "logged everywhere", and "Salesforce
// does not need to record the different login pins"). Salesforce says "Community Relations, 2:14 PM"; the app's activity log says who was
// using that login then, on that record. requireSession (guard.ts) runs this on every staff answer; Team chat has its own way.
//
// It never guesses. The name changes only when one person fits: the same record at that time, or nobody else on the login doing anything
// around then. With only a day to go by, the record has to match too. Otherwise the login's name stays, which is still true.

import type { C } from "./guard";
import { everyoneIn } from "./staff-people";
import type { Env } from "./types";

/** What a line about a change is called in the answers: by, doneBy, approvedBy… */
const BY = /^(by|[a-z][A-Za-z]*By)$/;
const TIMES = ["on", "at", "savedOn", "doneOn", "createdOn"];
/** A follow-up's own history (WCF_Outreach.stamp): "2026-12-29 1:49 PM EST | name | what". */
const LINE = /^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2}) (AM|PM) (EST|EDT) \| ([^|]+) \| /;
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
/** Salesforce saves a moment before the app logs it. */
const BEFORE_S = 5, AFTER_S = 45, MOST = 400;
/** Looking isn't changing, so these never say who made a change. */
const LOOKS = "action NOT LIKE '%view' AND action NOT LIKE '%.seen' AND action NOT LIKE 'profile.%' AND action NOT LIKE 'agent.%' AND action NOT IN ('login', 'logout', 'checks.scores', 'checks.answers', 'k9.health', 'forum.writer', 'fitness.shared', 'workbook.notes', 'training.open')";

interface Spot { login: string; from: number; to: number; /** The records it is about, the nearest first. */ ids: string[][]; day: boolean; put: (name: string) => void }
type Obj = Record<string, unknown>;

function etDays(day: string): [number, number] {
  const noon = Date.parse(`${day}T12:00:00Z`) / 1000, off = 12 - Number(new Date(noon * 1000).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }));
  const start = noon - 43_200 + off * 3600;
  return [start, start + 86_399];
}
function when(o: Obj, key: string): { from: number; to: number; day: boolean } | null {
  const own = key === "by" ? [] : [`${key.slice(0, -2)}On`, `${key.slice(0, -2)}At`];
  for (const k of [...own, ...TIMES]) {
    const v = o[k];
    if (typeof v !== "string") continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [from, to] = etDays(v); return { from, to, day: true }; }
    const t = /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) / 1000 : NaN;
    if (!Number.isNaN(t)) return { from: Math.floor(t) - BEFORE_S, to: Math.floor(t) + AFTER_S, day: false };
  }
  return null;
}

/** about: the records the page's own address names. */
export function findSpots(root: unknown, logins: Map<string, string>, about: string[] = []): Spot[] {
  const out: Spot[] = [];
  const walk = (x: unknown, above: string[][]): void => {
    if (!x || typeof x !== "object" || out.length >= MOST) return;
    if (Array.isArray(x)) {
      x.forEach((v, i) => {
        const m = typeof v === "string" ? LINE.exec(v) : null, login = m && logins.get(m[6].trim());
        if (m && login) {
          const at = Date.parse(`${m[1]}T${String((Number(m[2]) % 12) + (m[4] === "PM" ? 12 : 0)).padStart(2, "0")}:${m[3]}:00Z`) / 1000 + (m[5] === "EST" ? 5 : 4) * 3600;
          out.push({ login, from: at, to: at + 59 + AFTER_S, ids: above, day: false, put: (name) => { x[i] = (v as string).replace(`| ${m[6]} |`, () => `| ${name} |`); } });
        } else walk(v, above);
      });
      return;
    }
    const o = x as Obj, here = Object.values(o).filter((v): v is string => typeof v === "string" && ID.test(v) && /\d/.test(v)), ids = here.length ? [here, ...above] : above;
    for (const [k, v] of Object.entries(o)) {
      const login = typeof v === "string" && BY.test(k) ? logins.get(v) : undefined, t = login && when(o, k);
      if (login && t) out.push({ login, ...t, ids, put: (name) => { o[k] = name; } });
      else walk(v, ids);
    }
  };
  walk(root, about.length ? [about] : []);
  return out;
}

interface Hit { k: number; actor_name: string; record_id: string | null }
export async function nameSpots(env: Env, spots: Spot[], shared: Set<string>): Promise<boolean> {
  if (!spots.length) return false;
  const asked = JSON.stringify(spots.map((s) => ({ l: s.login, f: s.from, t: s.to, r: s.day ? s.ids.flat() : null })));
  const hits = (await env.DB.prepare(
    `SELECT DISTINCT j.key AS k, a.actor_name, a.record_id FROM json_each(?) j CROSS JOIN audit_log a
     WHERE a.sf_user_id = json_extract(j.value, '$.l') AND a.at BETWEEN json_extract(j.value, '$.f') AND json_extract(j.value, '$.t') AND a.outcome = 'ok' AND ${LOOKS}
       AND (json_extract(j.value, '$.r') IS NULL OR a.record_id IN (SELECT value FROM json_each(json_extract(j.value, '$.r')))) LIMIT 5000`,
  ).bind(asked).all<Hit>()).results;
  let any = false;
  spots.forEach((s, i) => {
    const mine = hits.filter((h) => h.k === i), one = (hs: Hit[]): string | null => { const n = new Set(hs.map((h) => h.actor_name)); return n.size === 1 ? [...n][0] : null; };
    const near = s.ids.map((ids) => mine.filter((h) => h.record_id !== null && ids.includes(h.record_id))).find((hs) => hs.length);
    const who = near ? one(near) : s.day ? null : one(mine);
    if (who && !shared.has(who)) { s.put(who); any = true; }
  });
  return any;
}

/** After a staff route has answered. */
export async function putNames(c: C): Promise<void> {
  const res = c.res;
  if (res.status !== 200 || !res.headers.get("Content-Type")?.startsWith("application/json") || c.req.path.startsWith("/api/team-chat")) return;
  try {
    const staff = await everyoneIn(c.env), logins = new Map(staff.map((p) => [p.login_name, p.login_id]));
    const text = await res.clone().text();
    if (![...logins.keys()].some((n) => text.includes(JSON.stringify(n).slice(1, -1)))) return;
    const body: unknown = JSON.parse(text);
    if (!(await nameSpots(c.env, findSpots(body, logins, c.req.path.split("/").filter((x) => ID.test(x) && /\d/.test(x))), new Set(logins.keys())))) return;
    c.res = new Response(JSON.stringify(body), { status: 200, headers: res.headers });
  } catch (e) {
    // The page still has the login's name.
    console.error("staff_names", e instanceof Error ? e.message : "error");
  }
}
