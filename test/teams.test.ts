// Resiliency team builder: shaping Salesforce's answer, checking the moves, and the staff routes.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanMoves, cleanTeams } from "../worker/teams";
import { isSfId } from "../worker/guard";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const COHORT = "a1OWK0000000AAAAAA";
const E1 = "a1PWK0000000AAAAAA";
const E2 = "a1PWK0000000BBBBBB";
const P1 = "003WK0000000AAAAAA";
const P2 = "003WK0000000BBBBBB";

function board(over: Record<string, unknown> = {}) {
  return {
    asOf: "2026-12-22T01:00:00.000Z", available: true,
    cohort: { id: COHORT, name: "Cohort 9", status: "Planned", finished: false, week1: "2027-01-11", placedAt: null, automation: true },
    canEdit: true, chat: { available: true, on: true },
    teams: [{ name: "Alpha", space: true, url: "https://chat.google.com/room/AAA" }, { name: "Bravo", space: false, url: null }, { name: "Charlie", space: false, url: null }],
    people: [
      { id: E1, personId: P1, name: "Ann Example", status: "Enrolled", team: "Alpha", inClass: true, own: false, movable: true, chat: "in" },
      { id: E2, personId: P2, name: "Ben Example", status: "Enrolled", team: null, inClass: true, own: false, movable: true, chat: null },
    ],
    ...over,
  };
}

describe("shaping and checking", () => {
  it("re-shapes the board field by field and keeps Google links on Google Chat", () => {
    const d = cleanTeams(board({
      extra: "x",
      teams: [{ name: "Alpha", space: true, url: "https://evil.example/room" }, { name: "Delta", space: true, url: "https://chat.google.com/room/D" }],
      people: [
        { id: E1, personId: P1, name: "Ann  Example\n", status: "Enrolled", team: "Alpha", inClass: true, own: false, movable: true, chat: "in", email: "ann@example.org", score: 61 },
        { id: E1, personId: P1, name: "Ann again", team: "Bravo", inClass: true, movable: true },
        { id: "bad", personId: P2, name: "No id" },
        { id: E2, personId: P2, name: "Ben Example", status: "Withdrawn", team: null, inClass: false, own: false, movable: true, chat: "gone" },
      ],
    }));
    expect(d.teams).toEqual([{ name: "Alpha", space: true, url: null }, { name: "Bravo", space: false, url: null }, { name: "Charlie", space: false, url: null }]);
    expect(d.people).toEqual([
      { id: E1, personId: P1, name: "Ann Example", status: "Enrolled", team: "Alpha", inClass: true, own: false, movable: true, chat: "in" },
      { id: E2, personId: P2, name: "Ben Example", status: "Withdrawn", team: null, inClass: false, own: false, movable: false, chat: null },
    ]);
    expect(JSON.stringify(d)).not.toMatch(/extra|email|score|@|Delta/);
  });

  it("never offers a move on a finished class, on someone's own enrollment, or chat states while the sync is off", () => {
    const own = cleanTeams(board({ people: [{ ...board().people[0], own: true }] }));
    expect(own.people[0].movable).toBe(false);
    const done = cleanTeams(board({ canEdit: true, cohort: { ...board().cohort, finished: true } }));
    expect([done.canEdit, done.people.every((p) => !p.movable)]).toEqual([false, true]);
    const off = cleanTeams(board({ chat: { available: true, on: false } }));
    expect([off.chat.on, off.people[0].chat]).toEqual([false, null]);
    expect(cleanTeams(null)).toMatchObject({ available: false, canEdit: false, people: [] });
  });

  it("takes moves and nothing else", () => {
    const ok = (id: string) => isSfId(id);
    expect(cleanMoves({ moves: [{ id: E1, from: "Alpha", to: "Bravo" }, { id: E2, from: null, to: null }] }, ok))
      .toEqual([{ id: E1, from: "Alpha", to: "Bravo" }, { id: E2, from: null, to: null }]);
    const bad: unknown[] = [
      null, {}, { moves: [] }, { moves: "x" }, { moves: [{ id: E1, from: "Alpha", to: "Bravo" }], contact: P1 },
      { moves: [{ id: E1, from: "Alpha", to: "Delta" }] }, { moves: [{ id: E1, to: "Bravo" }] },
      { moves: [{ id: E1, from: "Alpha", to: "Bravo", contact: P1 }] }, { moves: [{ id: "nope", from: null, to: "Alpha" }] },
      { moves: [{ id: E1, from: null, to: "Alpha" }, { id: E1, from: null, to: "Bravo" }] },
      { moves: Array.from({ length: 101 }, (_, i) => ({ id: `a1PWK0000000${String(i).padStart(3, "0")}AAA`, from: null, to: "Alpha" })) },
    ];
    for (const b of bad) expect(cleanMoves(b as Record<string, unknown> | null, ok)).toBeNull();
  });
});

describe("staff: the team builder routes", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let posted: { path: string; body: unknown }[] = [];
  let answer: { status: number; body: unknown } = { status: 200, body: board() };
  let getAnswer: { status: number; body: unknown } | null = null;
  function salesforce() {
    posted = [];
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname.startsWith("/services/apexrest/wcfapp/v1/teams/")) {
        if ((init?.method ?? "GET") === "GET") return getAnswer ? json(getAnswer.body, getAnswer.status) : json(board());
        posted.push({ path: u.pathname, body: JSON.parse(String(init?.body)) });
        return json(answer.body, answer.status);
      }
      return undefined;
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'teams.%' ORDER BY id").all()).results;
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    answer = { status: 200, body: board() };
  });
  afterEach(() => vi.restoreAllMocks());

  it("reads the board and saves moves as the signed-in user, and logs the save without names", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/teams/${COHORT}`, { cookie });
    expect(r.status).toBe(200);
    expect((await r.json<{ people: unknown[] }>()).people).toHaveLength(2);
    answer = { status: 200, body: board({ saved: 1 }) };
    const moves = [{ id: E2, from: null, to: "Bravo" }];
    const s = await call(e, `${APP}/api/teams/${COHORT}`, { cookie, method: "POST", write: true, body: JSON.stringify({ moves }) });
    expect(s.status).toBe(200);
    expect((await s.json<{ saved: number }>()).saved).toBe(1);
    expect(posted).toEqual([{ path: `/services/apexrest/wcfapp/v1/teams/${COHORT}`, body: { moves } }]);
    expect(seen.filter((x) => x.url.includes("/teams/")).every((x) => x.auth === "Bearer access-1")).toBe(true);
    expect(await log()).toEqual([{ action: "teams.save", record_id: COHORT, outcome: "ok", detail: "1 moved" }]);
  });

  it("hands back the latest teams when someone else changed them, and says when the class has finished", async () => {
    salesforce();
    const cookie = await staff();
    const post = () => call(e, `${APP}/api/teams/${COHORT}`, { cookie, method: "POST", write: true, body: JSON.stringify({ moves: [{ id: E1, from: "Alpha", to: "Charlie" }] }) });
    answer = { status: 409, body: { ...board(), error: "changed", secret: "x" } };
    const r = await post();
    const b = await r.json<{ error: string; people: unknown[] }>();
    expect([r.status, b.error, b.people.length]).toEqual([409, "changed", 2]);
    expect(JSON.stringify(b)).not.toContain("secret");
    answer = { status: 409, body: { error: "finished" } };
    const f = await post();
    expect([f.status, await f.json()]).toEqual([409, { error: "finished" }]);
    expect((await log()).map((x) => [x.outcome, x.detail])).toEqual([["denied", "changed"], ["denied", "finished"]]);
  });

  it("says when Salesforce doesn't let this person read teams", async () => {
    salesforce();
    const cookie = await staff();
    getAnswer = { status: 403, body: { error: "no_team_access" } };
    answer = { status: 403, body: { error: "no_team_access" } };
    try {
      const g = await call(e, `${APP}/api/teams/${COHORT}`, { cookie });
      expect(g.status).toBe(403);
      expect(await g.json()).toEqual({ error: "no_team_access" });
      const p = await call(e, `${APP}/api/teams/${COHORT}`, { cookie, method: "POST", write: true, body: JSON.stringify({ moves: [{ id: E1, from: "Alpha", to: "Bravo" }] }) });
      expect(p.status).toBe(403);
      expect(await p.json()).toEqual({ error: "no_team_access" });
      const sy = await call(e, `${APP}/api/teams/${COHORT}/sync`, { cookie, method: "POST", write: true, body: "{}" });
      expect(await sy.json()).toEqual({ error: "no_team_access" });
      // Any other refusal stays the plain "forbidden".
      getAnswer = { status: 403, body: { error: "forbidden" } };
      expect(await (await call(e, `${APP}/api/teams/${COHORT}`, { cookie })).json()).toEqual({ error: "forbidden" });
    } finally {
      getAnswer = null;
      answer = { status: 200, body: board() };
    }
  });

  it("refuses anything but moves, needs the app header, and needs staff sign-in", async () => {
    salesforce();
    const cookie = await staff();
    const post = (body: unknown, write = true, path = COHORT) => call(e, `${APP}/api/teams/${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
    for (const body of [{}, { moves: [{ id: E1, from: "Alpha", to: "Delta" }] }, { moves: [{ id: E1, from: "Alpha", to: "Bravo" }], contact: P1 }]) {
      expect((await post(body)).status).toBe(400);
    }
    expect((await post({ moves: [{ id: E1, from: "Alpha", to: "Bravo" }] }, true, "x")).status).toBe(400);
    expect((await post({ moves: [{ id: E1, from: "Alpha", to: "Bravo" }] }, false)).status).toBe(403);
    expect((await call(e, `${APP}/api/teams/${COHORT}?format=csv`, { cookie })).status).toBe(400);
    expect(posted).toEqual([]);
    expect((await call(e, `${APP}/api/teams/${COHORT}`)).status).toBe(401);
    expect((await call(e, `${APP}/api/teams/${COHORT}/sync`, { method: "POST", write: true })).status).toBe(401);
  });

  it("asks Salesforce for the Google Chat step and passes on 'switched off'", async () => {
    salesforce();
    const cookie = await staff();
    const sync = (body?: string) => call(e, `${APP}/api/teams/${COHORT}/sync`, { cookie, method: "POST", write: true, body });
    answer = { status: 202, body: { queued: true } };
    const r = await sync();
    expect([r.status, await r.json()]).toEqual([202, { queued: true }]);
    expect(posted).toEqual([{ path: `/services/apexrest/wcfapp/v1/teams/${COHORT}/sync`, body: {} }]);
    answer = { status: 409, body: { error: "chat_off" } };
    const off = await sync();
    expect([off.status, await off.json()]).toEqual([409, { error: "chat_off" }]);
    expect((await sync(JSON.stringify({ cohort: COHORT }))).status).toBe(400);
    expect((await log()).map((x) => [x.action, x.outcome, x.detail])).toEqual([["teams.sync", "ok", null], ["teams.sync", "denied", "chat_off"]]);
  });

  it("works with sample data on localhost: move, own enrollment, a stale move, finished class", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    type B = { people: { id: string; name: string; team: string | null; own: boolean; inClass: boolean; movable: boolean }[]; saved?: number; error?: string; canEdit: boolean };
    const get = async (id: string) => (await call(m, `${LOCAL}/api/teams/${id}`, { cookie })).json<B>();
    const post = (id: string, moves: unknown[]) => call(m, `${LOCAL}/api/teams/${id}`, { cookie, method: "POST", write: true, body: JSON.stringify({ moves }) });
    const b = await get("a0YSAMPLE000004");
    const free = b.people.find((p) => p.team === null && p.inClass && p.movable)!;
    const r = await post("a0YSAMPLE000004", [{ id: free.id, from: null, to: "Charlie" }]);
    const after = await r.json<B>();
    expect([r.status, after.saved, after.people.find((p) => p.id === free.id)!.team]).toEqual([200, 1, "Charlie"]);
    const stale = await post("a0YSAMPLE000004", [{ id: free.id, from: null, to: "Alpha" }]);
    expect([stale.status, (await stale.json<B>()).error]).toEqual([409, "changed"]);
    const me = b.people.find((p) => p.own)!;
    expect(me.movable).toBe(false);
    expect((await post("a0YSAMPLE000004", [{ id: me.id, from: null, to: "Alpha" }])).status).toBe(403);
    expect((await get("a0YSAMPLE000003")).canEdit).toBe(false);
    expect((await post("a0YSAMPLE000003", [{ id: "a0XSAMPLE0000302", from: "Alpha", to: "Bravo" }])).status).toBe(409);
    expect((await call(m, `${LOCAL}/api/teams/a0YSAMPLE000009`, { cookie })).status).toBe(404);
    expect((await call(m, `${LOCAL}/api/teams/a0YSAMPLE000004/sync`, { cookie, method: "POST", write: true })).status).toBe(202);
  });
});
