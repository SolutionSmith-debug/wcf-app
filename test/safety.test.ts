// Safety roles and score access (A.J.'s review, Dec 21 2026): what the Worker passes on, refuses and logs.
// Salesforce (WCF_AppSafety) decides who may see what; these tests check that the Worker keeps its answers to the
// fields it knows, logs every look at someone's scores without the scores, and never offers an export form.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_JPEG } from "../worker/photo-data";
import { call, cookieFrom, makeEnv } from "./helpers";

const BASE = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1";
const PERSON = "003WK000001SAFEAAA";
const OTHER = "003WK000002SAFEAAA";
const SELF = "003WK000003SAFEAAA";
const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

/** Salesforce's answer for the score viewer, with things that must never get through. */
function scoresAnswer(id: string) {
  return {
    asOf: "2026-12-21T00:00:00Z", person: { id, name: "Ann Example", Email: "leak@example.org" },
    rows: [{
      ref: "AR-0001", wave: "Baseline", on: "2026-11-01", PCL5_Q1__c: 4, Internal_Interpretation__c: "leak note",
      measures: { pcl5: { value: 44, category: "MeetsPTSDCriteria", answers: [4, 4, 3] }, who5: { value: 36, category: null }, made_up: { value: 1 } },
    }],
  };
}

function salesforce(scoresStatus: "ok" | "forbidden" | "own" | "wrong" = "ok") {
  const seen: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    seen.push(url);
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: "https://example--sandbox.sandbox.my.salesforce.com", id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Viewer", active: true });
    if (url.startsWith(`${SF}/scores?`)) {
      const id = new URL(url).searchParams.get("id")!;
      if (scoresStatus === "forbidden") return json({ error: "forbidden" }, 403);
      if (scoresStatus === "own" || id === SELF) return json({ error: "own_record" }, 403);
      return json(scoresAnswer(scoresStatus === "wrong" ? OTHER : id));
    }
    if (url.startsWith(`${SF}/person?`)) {
      const id = new URL(url).searchParams.get("id")!;
      if (id === SELF) return json({ error: "own_record" }, 403);
      return json({ asOf: "x", person: { id, name: "Ann Example", photo: id === PERSON }, tracks: [], outreach: [], canViewScores: true });
    }
    if (url.startsWith(`${SF}/photo?`)) {
      const id = new URL(url).searchParams.get("id")!;
      if (id === SELF) return json({ error: "own_record" }, 403);
      if (id === PERSON) return new Response(SAMPLE_JPEG(), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": PERSON } });
      if (id === OTHER) return json({ error: "not_found" }, 404);
      return new Response(SAMPLE_JPEG(), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": PERSON } });
    }
    if (url === `${SF}/home`) {
      return json({ asOf: "x", tiles: [], work: [], safety: { lead: "Lee Lead", deputy: null, flags: true, scores: "yes", email: "leak@example.org" } });
    }
    if (url === `${SF}/staff`) {
      return json({ staff: [{ id: USER, name: "Sam Viewer", me: true, responder: true, role: "deputy" }, { id: "005WK000000TEST3AA", name: "Kim", me: false, responder: "true", role: "boss", track: "k9" }] });
    }
    throw new Error("unexpected fetch " + url + " " + (init?.method ?? "GET"));
  });
  return seen;
}

async function signIn(): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const cb = await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`);
  return cookieFrom(cb);
}

type LogRow = { action: string; record_id: string | null; outcome: string; detail: string | null; actor_name: string | null };
async function logFor(action: string): Promise<LogRow[]> {
  const r = await env.DB.prepare("SELECT action, record_id, outcome, detail, actor_name FROM audit_log WHERE action = ? AND sf_user_id = ? ORDER BY id")
    .bind(action, USER).all<LogRow>();
  return r.results;
}

afterEach(() => vi.restoreAllMocks());

describe("assessment scores (the approved viewer only)", () => {
  it("passes on totals and categories only, and logs the look without the scores", async () => {
    salesforce();
    const ck = await signIn();
    const res = await call(e, `${BASE}/api/scores/${PERSON}`, { cookie: ck });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json<{ rows: { measures: Record<string, unknown> }[] }>();
    expect(body.rows[0].measures).toEqual({ pcl5: { value: 44, category: "MeetsPTSDCriteria" }, who5: { value: 36, category: null } });
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/leak|PCL5_Q1|answers|made_up|Interpretation/);
    const log = await logFor("scores.view");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ record_id: PERSON, outcome: "ok", actor_name: "Sam Viewer" });
    expect(JSON.stringify(log)).not.toMatch(/44|36|MeetsPTSD/);
  });

  it("has no list, format or export form: any query string is refused before Salesforce is asked", async () => {
    const seen = salesforce();
    const ck = await signIn();
    for (const q of ["?format=csv", "?download=1", "?"]) {
      const res = await call(e, `${BASE}/api/scores/${PERSON}${q}`, { cookie: ck });
      expect(res.status, q).toBe(400);
    }
    expect((await call(e, `${BASE}/api/scores/not-an-id`, { cookie: ck })).status).toBe(400);
    expect(seen.some((u) => u.includes("/scores"))).toBe(false);
  });

  it("refusals are logged as denied, and a staff member's own record says so", async () => {
    salesforce("forbidden");
    let ck = await signIn();
    let res = await call(e, `${BASE}/api/scores/${PERSON}`, { cookie: ck });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    vi.restoreAllMocks();

    salesforce();
    ck = await signIn();
    res = await call(e, `${BASE}/api/scores/${SELF}`, { cookie: ck });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "own_record" });
    const log = await logFor("scores.view");
    expect(log.map((l) => [l.outcome, l.detail])).toEqual(expect.arrayContaining([["denied", "forbidden"], ["denied", "own_record"]]));
  });

  it("an answer about anyone else than the person asked for is never shown", async () => {
    salesforce("wrong");
    const ck = await signIn();
    const res = await call(e, `${BASE}/api/scores/${PERSON}`, { cookie: ck });
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("Ann Example");
  });

  it("needs a signed-in staff session", async () => {
    salesforce();
    expect((await call(e, `${BASE}/api/scores/${PERSON}`)).status).toBe(401);
  });
});

describe("no self-access and safety roles", () => {
  it("a staff member's own participant record is refused and logged", async () => {
    salesforce();
    const ck = await signIn();
    const res = await call(e, `${BASE}/api/person/${SELF}`, { cookie: ck });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "own_record" });
    const log = await logFor("person.view");
    expect(log.at(-1)).toMatchObject({ record_id: SELF, outcome: "denied", detail: "own_record" });
    // Anyone else's page works, and says whether this user may open scores.
    const other = await call(e, `${BASE}/api/person/${PERSON}`, { cookie: ck });
    expect((await other.json<{ canViewScores: boolean }>()).canViewScores).toBe(true);
  });

  it("a person's page has their photo, by the same access rule as the page", async () => {
    salesforce();
    const ck = await signIn();
    expect((await (await call(e, `${BASE}/api/person/${PERSON}`, { cookie: ck })).json<{ person: { photo: boolean } }>()).person.photo).toBe(true);
    expect((await (await call(e, `${BASE}/api/person/${OTHER}`, { cookie: ck })).json<{ person: { photo: boolean } }>()).person.photo).toBe(false);
    const face = (id: string, cookie = ck) => call(e, `${BASE}/api/person/${id}/photo`, { cookie });
    const got = await face(PERSON);
    expect([got.status, got.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(SAMPLE_JPEG());
    expect((await face(OTHER)).status).toBe(404);
    expect((await face(SELF)).status).toBe(403);
    expect((await face("003WK0000000ZZZAAA")).status, "a photo that is somebody else's").toBe(502);
    expect((await face("nope")).status).toBe(400);
    expect((await call(e, `${BASE}/api/person/${PERSON}/photo`)).status, "signed in only").toBe(401);
  });

  it("Home's safety roles: names and yes/no only, anything unclear reads as no", async () => {
    salesforce();
    const ck = await signIn();
    const home = await (await call(e, `${BASE}/api/home`, { cookie: ck })).json<{ safety: unknown }>();
    expect(home.safety).toEqual({ lead: "Lee Lead", deputy: null, flags: true, scores: false });
  });

  it("the staff list says who may take a flagged follow-up", async () => {
    salesforce();
    const ck = await signIn();
    const staff = await (await call(e, `${BASE}/api/staff`, { cookie: ck })).json<{ staff: unknown[] }>();
    expect(staff.staff).toEqual([
      { id: USER, name: "Sam Viewer", me: true, responder: true, role: "deputy", track: null },
      { id: "005WK000000TEST3AA", name: "Kim", me: false, responder: false, role: null, track: "k9" },
    ]);
  });
});
