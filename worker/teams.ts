// Resiliency team builder (/api/teams/*): who is on Team Alpha, Bravo or Charlie in a cohort, moved by drag and drop.
//
//   GET  /api/teams/:cohortId        the three teams, who isn't on one yet, and where each person stands in Google Chat
//   POST /api/teams/:cohortId        {moves: [{id, from, to}]}: set Team on those enrollments (all or nothing)
//   POST /api/teams/:cohortId/sync   ask Salesforce to do the Google Chat step now (create missing spaces, add and move people)
//
// Data from WCF_AppTeams as the signed-in staff user, so their own Salesforce access decides what they see and change.
// Salesforce already does the Google side (WCF_TeamChat, Oct 2026): this app never talks to Google and holds no Google
// credential. Never shown or stored here: email addresses, the Chat Status text, scores, notes or flags.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, validId } from "./guard";
import { safeLink } from "./member-data";
import { apex, SalesforceError } from "./salesforce";
import { audit } from "./session";
import { CHAT_STATES, TEAM_NAMES, type ChatState, type Env, type TeamMove, type TeamName, type TeamPerson, type TeamsData, type Vars } from "./types";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const SAMPLE_ID = /^(003|a0X)SAMPLE[0-9]{7}$/;
export const MAX_MOVES = 100;
const MAX_PEOPLE = 200;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || SAMPLE_ID.test(x)) ? x : null);
const teamOf = (x: unknown): TeamName | null => TEAM_NAMES.find((t) => t === x) ?? null;

/** Salesforce's answer, field by field. Space links only ever on Google Chat. */
export function cleanTeams(x: unknown): TeamsData {
  const o = obj(x), c = obj(o.cohort), chat = obj(o.chat);
  const finished = c.finished === true;
  const canEdit = o.canEdit === true && !finished;
  const chatOn = chat.on === true && chat.available === true;
  const teams = TEAM_NAMES.map((name) => {
    const t = list(o.teams).find((r) => r.name === name) ?? {};
    return { name, space: t.space === true, url: t.space === true ? safeLink(t.url, ["chat.google.com", "mail.google.com"], 255) : null };
  });
  const seen = new Set<string>();
  const people: TeamPerson[] = list(o.people).flatMap((p) => {
    const id = idOf(p.id), personId = idOf(p.personId);
    if (!id || !personId || seen.has(id)) return [];
    seen.add(id);
    const team = teamOf(p.team), inClass = p.inClass === true, own = p.own === true;
    return [{
      id, personId, name: line(p.name, 120) || "Unknown person", status: line(p.status, 40), team, inClass, own,
      // Someone who has left can only be taken off their team; nobody moves their own enrollment.
      movable: canEdit && !own && p.movable === true && (inClass || team !== null),
      chat: chatOn ? (CHAT_STATES.find((s) => s === p.chat) ?? null) as ChatState | null : null,
    }];
  }).slice(0, MAX_PEOPLE);
  return {
    asOf: line(o.asOf, 40),
    available: o.available === true,
    cohort: {
      id: idOf(c.id) ?? "", name: line(c.name, 80), status: line(c.status, 40), finished,
      week1: typeof c.week1 === "string" && YMD.test(c.week1) ? c.week1 : null,
      placedAt: typeof c.placedAt === "string" && ISO.test(c.placedAt) ? c.placedAt : null,
      automation: c.automation === true,
    },
    canEdit,
    chat: { available: chat.available === true, on: chatOn },
    teams,
    people,
    ...(typeof o.saved === "number" && Number.isInteger(o.saved) && o.saved >= 0 && o.saved <= MAX_MOVES ? { saved: o.saved } : {}),
  };
}

/**
 * The moves and nothing else: {moves: [{id, from, to}]}, each an enrollment Id with "from" and "to" a team or null,
 * no repeats, at most MAX_MOVES. "from" is the team the page showed, so Salesforce can tell when someone else got there first.
 */
export function cleanMoves(b: Record<string, unknown> | null, ok: (id: string) => boolean): TeamMove[] | null {
  if (!b || Object.keys(b).length !== 1 || !Array.isArray(b.moves)) return null;
  const raw = b.moves as unknown[];
  if (raw.length === 0 || raw.length > MAX_MOVES) return null;
  const seen = new Set<string>();
  const out: TeamMove[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object" || Array.isArray(m)) return null;
    const r = m as Record<string, unknown>;
    const keys = Object.keys(r).sort().join(",");
    if (keys !== "from,id,to" || typeof r.id !== "string" || !ok(r.id) || seen.has(r.id)) return null;
    if ((r.from !== null && !teamOf(r.from)) || (r.to !== null && !teamOf(r.to))) return null;
    seen.add(r.id);
    out.push({ id: r.id, from: teamOf(r.from), to: teamOf(r.to) });
  }
  return out;
}

// ── sample data (localhost only) ─────────────────────────────────────────────

type SamplePerson = { id: string; personId: string; name: string; status: string; team: TeamName | null; chat: ChatState | null; own?: boolean };
const sampleCohorts: Record<string, { name: string; status: string; finished: boolean; week1: string; spaces: TeamName[]; people: SamplePerson[] }> = {};
function sampleDay(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}
function sampleStore() {
  if (Object.keys(sampleCohorts).length) return sampleCohorts;
  const p = (n: number, name: string, team: TeamName | null, chat: ChatState | null, status = "Enrolled", own = false): SamplePerson => ({
    id: `a0XSAMPLE${String(300 + n).padStart(7, "0")}`, personId: n <= 5 ? `003SAMPLE000000${n}` : `003SAMPLE${String(100 + n).padStart(7, "0")}`,
    name, status, team, chat: team ? chat : null, ...(own ? { own } : {}),
  });
  sampleCohorts["a0YSAMPLE000004"] = {
    name: "Cohort 4 (January)", status: "Planned", finished: false, week1: sampleDay(20), spaces: ["Alpha", "Bravo"],
    people: [
      p(1, "Jordan Reyes", "Alpha", "in"), p(3, "Marcus Bell", "Alpha", "invited"), p(4, "Alicia Moreno", "Bravo", "in"),
      p(5, "Tom Okafor", "Bravo", "waiting"), p(11, "Sam Ortiz", null, null), p(12, "Lee Park", null, null), p(13, "Kendra Hayes", null, null),
      p(14, "Owen Brooks", "Charlie", "pending"), p(15, "Priya Shah", null, null), p(16, "Grace Kim", "Alpha", "failed"),
      p(17, "Darnell Price", "Charlie", "in", "Withdrawn"), p(18, "Sample Staff", null, null, "Enrolled", true),
    ],
  };
  sampleCohorts["a0YSAMPLE000003"] = {
    name: "Cohort 3", status: "Completed", finished: true, week1: sampleDay(-120), spaces: ["Alpha", "Bravo", "Charlie"],
    people: [p(2, "Dana Whitfield", "Alpha", "in", "Completed")],
  };
  return sampleCohorts;
}
function mockTeams(cohortId: string, saved?: number): TeamsData | null {
  const c = sampleStore()[cohortId];
  if (!c) return null;
  const order = (s: SamplePerson) => s.name.split(" ").slice(-1)[0];
  return cleanTeams({
    asOf: new Date().toISOString(), available: true,
    cohort: { id: cohortId, name: c.name, status: c.status, finished: c.finished, week1: c.week1, placedAt: null, automation: true },
    canEdit: !c.finished, chat: { available: true, on: true },
    teams: TEAM_NAMES.map((t) => ({ name: t, space: c.spaces.includes(t), url: c.spaces.includes(t) ? `https://chat.google.com/room/SAMPLE${t.toUpperCase()}` : null })),
    people: [...c.people].sort((a, b) => order(a).localeCompare(order(b))).map((s) => ({
      ...s, own: s.own === true, inClass: s.status === "Enrolled" || s.status === "Active",
      movable: !c.finished && !s.own && (s.status === "Enrolled" || s.status === "Active" || s.team !== null),
    })),
    ...(saved === undefined ? {} : { saved }),
  });
}
/** The same checks Salesforce makes, on the sample store. */
function mockSave(cohortId: string, moves: TeamMove[]): TeamsData | "not_found" | "bad_request" | "own_record" | "changed" | "finished" {
  const c = sampleStore()[cohortId];
  if (!c) return "not_found";
  if (c.finished) return "finished";
  const rows = moves.map((m) => c.people.find((p) => p.id === m.id));
  if (rows.some((r) => !r)) return "bad_request";
  for (const [i, r] of rows.entries()) {
    if (r!.own) return "own_record";
    if (r!.status !== "Enrolled" && r!.status !== "Active" && moves[i].to !== null) return "bad_request";
    if (r!.team !== moves[i].from) return "changed";
  }
  let saved = 0;
  rows.forEach((r, i) => {
    if (r!.team === moves[i].to) return;
    saved++;
    r!.team = moves[i].to;
    r!.chat = moves[i].to ? "pending" : null;
  });
  return mockTeams(cohortId, saved)!;
}

// ── routes ───────────────────────────────────────────────────────────────────

/** Salesforce doesn't let this staff member read Team on program enrollments (WCF_AppTeams says so by name). */
const noTeamAccess = (e: unknown) => e instanceof SalesforceError && e.code === "forbidden" && e.apexCode === "no_team_access";

export const teams = new Hono<{ Bindings: Env; Variables: Vars }>();
teams.use("*", requireSession);

teams.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) {
    const d = mockTeams(id);
    return d ? c.json(d) : c.json({ error: "not_found" }, 404);
  }
  try {
    return c.json(cleanTeams(await apex<unknown>(c.env, c.get("session"), "GET", `/teams/${id}`)));
  } catch (e) {
    if (noTeamAccess(e)) return c.json({ error: "no_team_access" }, 403);
    return handleSfError(c, e);
  }
});

teams.post("/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const moves = cleanMoves(await jsonObject(c), (x) => validId(c, x));
  if (!moves) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "teams.save", recordId: id, outcome, detail });

  if (useMock(c.env, c.req.url)) {
    const r = mockSave(id, moves);
    if (typeof r === "string") {
      await log(r === "not_found" || r === "bad_request" ? "error" : "denied", r);
      const status = r === "not_found" ? 404 : r === "own_record" ? 403 : r === "bad_request" ? 400 : 409;
      return c.json(r === "changed" ? { ...mockTeams(id)!, error: r } : { error: r }, status);
    }
    await log("ok", `${r.saved ?? 0} moved`);
    return c.json(r);
  }
  try {
    const data = cleanTeams(await apex<unknown>(c.env, s, "POST", `/teams/${id}`, undefined, { moves }));
    await log("ok", `${data.saved ?? 0} moved`);
    return c.json(data);
  } catch (e) {
    // 409: someone's team changed since the page was opened (the latest teams come back), or the class has finished.
    if (e instanceof SalesforceError && e.message === "salesforce 409") {
      const why = obj(e.body).error === "changed" ? "changed" : "finished";
      await log("denied", why);
      return c.json(why === "changed" ? { ...cleanTeams(e.body), error: why } : { error: why }, 409);
    }
    if (noTeamAccess(e)) {
      await log("denied", "no_team_access");
      return c.json({ error: "no_team_access" }, 403);
    }
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", e instanceof SalesforceError ? (e.message === "own_record" ? e.message : e.code) : "error");
    return handleSfError(c, e);
  }
});

teams.post("/:id/sync", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const body = await c.req.text();
  if (body !== "" && body !== "{}") return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "teams.sync", recordId: id, outcome, detail });
  if (useMock(c.env, c.req.url)) {
    const k = sampleStore()[id];
    if (!k) return c.json({ error: "not_found" }, 404);
    if (k.finished) return c.json({ error: "finished" }, 409);
    await log("ok", "sample");
    return c.json({ queued: true }, 202);
  }
  try {
    await apex<unknown>(c.env, s, "POST", `/teams/${id}/sync`, undefined, {});
    await log("ok");
    return c.json({ queued: true }, 202);
  } catch (e) {
    if (e instanceof SalesforceError && e.message === "salesforce 409") {
      const why = obj(e.body).error === "chat_off" ? "chat_off" : "finished";
      await log("denied", why);
      return c.json({ error: why }, 409);
    }
    if (noTeamAccess(e)) {
      await log("denied", "no_team_access");
      return c.json({ error: "no_team_access" }, 403);
    }
    if (e instanceof SalesforceError && e.message === "salesforce 503") {
      await log("error", "busy");
      return c.json({ error: "busy" }, 503);
    }
    await log("error", e instanceof SalesforceError ? e.code : "error");
    return handleSfError(c, e);
  }
});
