import { describe, it, expect, beforeEach } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { resetMock } from "../worker/mock";
import { todayEt } from "../src/lib/format";
import { withSteps, type ParticipantsData } from "../src/lib/participants";

const LOCAL = "http://localhost:5173";
const mockEnv = makeEnv({ DEV_MOCK: "1" });

async function signIn(): Promise<string> {
  const r = await call(mockEnv, `${LOCAL}/auth/login?return=/work`);
  expect(r.status).toBe(302);
  expect(r.headers.get("location")).toBe("/work");
  const ck = cookieFrom(r);
  expect(ck.startsWith("wcf_session=")).toBe(true);
  return ck;
}

describe("sample-data mode (localhost only)", () => {
  beforeEach(() => resetMock());

  it("refuses sample data on a real host even when DEV_MOCK=1", async () => {
    const r = await call(mockEnv, "https://app.warriorschoice.org/auth/login");
    // Goes to Salesforce, never a sample session
    expect(r.status).toBe(302);
    expect(r.headers.get("location") ?? "").toContain("/services/oauth2/authorize");
    expect(cookieFrom(r)).toBe("");
  });

  it("serves home, work, person and records outreach", async () => {
    const ck = await signIn();

    const s = await (await call(mockEnv, `${LOCAL}/api/session`, { cookie: ck })).json<{ sampleData: boolean; user: { name: string } }>();
    expect(s.sampleData).toBe(true);

    const home = await (await call(mockEnv, `${LOCAL}/api/home`, { cookie: ck })).json<{ tiles: { key: string; count: number }[]; work: { priority: number }[] }>();
    expect(home.tiles.find((t) => t.key === "risk")?.count).toBe(3);
    expect(home.work[0].priority).toBe(1);

    const work = await (await call(mockEnv, `${LOCAL}/api/work?filter=k9`, { cookie: ck })).json<{ items: { track: string }[] }>();
    expect(work.items.length).toBe(2);
    expect(work.items.every((i) => i.track === "k9")).toBe(true);

    const person = await (await call(mockEnv, `${LOCAL}/api/person/003SAMPLE0000005`, { cookie: ck })).json<{ tracks: { key: string }[] }>();
    expect(person.tracks.map((t) => t.key)).toEqual(["k9", "resiliency"]);

    const upd = await call(mockEnv, `${LOCAL}/api/outreach/a0XSAMPLE000004`, {
      method: "POST", cookie: ck, write: true, body: JSON.stringify({ status: "Contacted", note: "Welcome call done" }),
    });
    expect(upd.status).toBe(200);
    const after = await (await call(mockEnv, `${LOCAL}/api/work?filter=interest`, { cookie: ck })).json<{ items: unknown[] }>();
    expect(after.items.length).toBe(2);
  });

  it("validates input", async () => {
    const ck = await signIn();
    expect((await call(mockEnv, `${LOCAL}/api/work?filter=everything`, { cookie: ck })).status).toBe(400);
    expect((await call(mockEnv, `${LOCAL}/api/person/not-an-id`, { cookie: ck })).status).toBe(400);
    expect((await call(mockEnv, `${LOCAL}/api/person/003SAMPLE0000099`, { cookie: ck })).status).toBe(404);
    const bad = (body: unknown) => call(mockEnv, `${LOCAL}/api/outreach/a0XSAMPLE000004`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body) });
    expect((await bad({ status: "Pending Outreach" })).status).toBe(400);
    expect((await bad({ status: "Contacted", note: "x".repeat(1001) })).status).toBe(400);
    expect((await bad({ status: "Contacted", note: 5 })).status).toBe(400);
    expect((await bad(null)).status).toBe(400);
  });

  it("claims, assigns, sets follow-up dates and filters Mine / Unassigned", async () => {
    const ck = await signIn();
    const post = (path: string, body: unknown) => call(mockEnv, `${LOCAL}${path}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body) });
    type Item = { id: string; mine: boolean; assignedToId: string | null; assignedToName: string | null; followUpOn: string | null; overdue: boolean };

    const staff = await (await call(mockEnv, `${LOCAL}/api/staff`, { cookie: ck })).json<{ staff: { id: string; name: string; me: boolean }[] }>();
    const me = staff.staff.find((m) => m.me)!;
    const other = staff.staff.find((m) => !m.me)!;
    expect(staff.staff.length).toBe(3);

    const home = await (await call(mockEnv, `${LOCAL}/api/home`, { cookie: ck })).json<{ tiles: { key: string; count: number }[] }>();
    expect(home.tiles[0]).toMatchObject({ key: "mine", count: 1 });

    // Claim an unassigned item
    const claimed = await (await post("/api/assign/a0XSAMPLE000004", { userId: me.id })).json<{ item: Item }>();
    expect(claimed.item).toMatchObject({ mine: true, assignedToId: me.id, assignedToName: "Sample Staff" });
    let mine = await (await call(mockEnv, `${LOCAL}/api/work?filter=mine`, { cookie: ck })).json<{ items: Item[] }>();
    expect(mine.items.map((i) => i.id).sort()).toEqual(["a0XSAMPLE000003", "a0XSAMPLE000004"]);

    // Hand it to someone else, then unassign
    const given = await (await post("/api/assign/a0XSAMPLE000004", { userId: other.id })).json<{ item: Item }>();
    expect(given.item).toMatchObject({ mine: false, assignedToId: other.id });
    await post("/api/assign/a0XSAMPLE000004", { userId: null });
    const un = await (await call(mockEnv, `${LOCAL}/api/work?filter=unassigned`, { cookie: ck })).json<{ items: Item[] }>();
    expect(un.items.some((i) => i.id === "a0XSAMPLE000004")).toBe(true);
    expect(un.items.every((i) => i.assignedToId === null)).toBe(true);

    // History lines, newest first
    const person = await (await call(mockEnv, `${LOCAL}/api/person/003SAMPLE0000004`, { cookie: ck })).json<{ outreach: { log: string[] }[] }>();
    expect(person.outreach[0].log.slice(0, 3).map((l) => l.split(" | ")[2])).toEqual(["Unassigned", "Assigned to Sample Coordinator", "Claimed"]);

    // A future follow-up date clears overdue; clearing restores the age rule
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const dated = await (await post("/api/followup/a0XSAMPLE000003", { date: future })).json<{ item: Item }>();
    expect(dated.item).toMatchObject({ followUpOn: future, overdue: false });
    const cleared = await (await post("/api/followup/a0XSAMPLE000003", { date: null })).json<{ item: Item }>();
    expect(cleared.item).toMatchObject({ followUpOn: null, overdue: true });
  });

  it("validates assign and follow-up input", async () => {
    const ck = await signIn();
    const post = (path: string, body: unknown, write = true) => call(mockEnv, `${LOCAL}${path}`, { method: "POST", cookie: ck, write, body: JSON.stringify(body) });
    expect((await post("/api/assign/a0XSAMPLE000004", {})).status).toBe(400);
    expect((await post("/api/assign/a0XSAMPLE000004", { userId: "not an id" })).status).toBe(400);
    expect((await post("/api/assign/a0XSAMPLE000004", { userId: 5 })).status).toBe(400);
    expect((await post("/api/assign/a0XSAMPLE000004", { userId: "005SAMPLE000000099" })).status).toBe(400); // not an app user
    expect((await post("/api/assign/bad-id", { userId: null })).status).toBe(400);
    expect((await post("/api/assign/a0XSAMPLE000004", { userId: null }, false)).status).toBe(403);
    expect((await post("/api/followup/a0XSAMPLE000004", {})).status).toBe(400);
    expect((await post("/api/followup/a0XSAMPLE000004", { date: "2026-02-30" })).status).toBe(400);
    expect((await post("/api/followup/a0XSAMPLE000004", { date: "12/25/2026" })).status).toBe(400);
    expect((await post("/api/followup/a0XSAMPLE000004", { date: "2020-01-01" })).status).toBe(400);
    const far = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
    expect((await post("/api/followup/a0XSAMPLE000004", { date: far })).status).toBe(400);
    expect((await post("/api/followup/a0XSAMPLE000004", { date: null }, false)).status).toBe(403);
  });

  it("lists every participant with where their app account stands, by the rules of a person's own page", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), ck = await signIn(), t = Math.floor(Date.now() / 1000), id = (n: number) => `003SAMPLE000000${n}`;
    const invite = (contact: string, status: string, until: number | null) =>
      e.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, source, status, created_at, code_expires_at) VALUES (?, ?, ?, 'staff', ?, ?, ?)").bind(crypto.randomUUID(), contact, crypto.randomUUID(), status, t, until);
    await e.DB.batch([
      e.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES ('m', ?, 'x', 'x', 1, '1', ?, ?)").bind(id(1), t, t),
      invite(id(1), "used", null), invite(id(2), "sent", t + 60), invite(id(3), "sent", t - 60), invite(id(4), "review", null), invite(id(5), "closed", t + 60),
    ]);
    const got = await (await call(e, `${LOCAL}/api/participants`, { cookie: ck })).json<ParticipantsData>();
    expect(got.accounts).toBe(true);
    expect([1, 2, 3, 4, 5].map((n) => got.people.find((p) => p.personId === id(n))?.account)).toEqual(["active", "invited", "codeOut", "review", "none"]);
    const page = async (n: number) => (await (await call(e, `${LOCAL}/api/person/${id(n)}`, { cookie: ck })).json<{ account: { state: string } }>()).account.state;
    expect(await Promise.all([1, 2, 3, 4, 5].map(page))).toEqual(["active", "invited", "invited", "review", "none"]);
    // Without member accounts the list says nothing about anyone's.
    expect(await (await call(makeEnv({ DEV_MOCK: "1", MEMBER_KEY: undefined }), `${LOCAL}/api/participants`, { cookie: ck })).json()).toMatchObject({ accounts: false });
  });

  it("gives a track the participants its own program has, or none", async () => {
    const ck = await signIn(), as = (track: string) => call(makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: track }), `${LOCAL}/api/participants`, { cookie: ck });
    const res = await (await as("resiliency")).json<ParticipantsData>();
    expect(res.closed).toEqual(["dogs"]);
    expect(JSON.stringify(res.people)).not.toContain("Interview");
    for (const t of ["k9", "community", "facilitator"]) expect((await as(t)).status, t).toBe(403);
    expect((await call(mockEnv, `${LOCAL}/api/participants`)).status).toBe(401);
  });

  it("serves the section pages", async () => {
    const ck = await signIn();
    const get = async <T,>(path: string) => {
      const r = await call(mockEnv, `${LOCAL}${path}`, { cookie: ck });
      expect(r.status).toBe(200);
      return r.json<T>();
    };
    const all = await get<ParticipantsData>("/api/participants");
    expect(all).toMatchObject({ closed: [], more: false });
    expect(all.people.some((p) => p.possibleDuplicate)).toBe(true);
    expect(new Set(withSteps(all.people, todayEt()).map((p) => p.stage)).size).toBeGreaterThan(8);
    const search = (q: unknown, write = true) => call(mockEnv, `${LOCAL}/api/people`, { method: "POST", cookie: ck, write, body: JSON.stringify({ q }) });
    const found = await (await search("okafor")).json<{ people: { name: string }[] }>();
    expect(found.people.map((p) => p.name)).toEqual(["Thomas Okafor", "Tom Okafor"]);
    // Search as you type: names from the first letter, email and phone from the second, what starts with it first.
    type Row = { name: string; by: string; phone: string | null };
    const names = async (q: string) => (await (await search(q)).json<{ people: Row[] }>()).people;
    const d = await names("d");
    expect(d[0].name).toBe("Dana Whitfield");
    expect(d.every((p) => p.by === "name" && p.name.split(" ").some((w) => w.startsWith("D")))).toBe(true);
    expect((await names("tokaf"))[0]).toMatchObject({ name: "Tom Okafor", by: "email", phone: null });
    expect((await names("555010-88"))[0]).toMatchObject({ name: "Dana Whitfield", by: "phone", phone: "(555) 010-8812" });
    // The country's 1 in front, before the number is finished.
    for (const q of ["+1 (555) 010-88", "155501088"]) expect((await names(q)).map((p) => p.name), q).toEqual(["Dana Whitfield"]);
    expect(await names("5")).toEqual([]);
    for (const none of ["", "  ", "-", "x".repeat(81)]) expect((await search(none)).status, none).toBe(400);
    expect((await search("okafor", false)).status).toBe(403);
    expect((await search(5)).status).toBe(400);
    expect((await call(mockEnv, `${LOCAL}/api/people?q=okafor`, { cookie: ck })).status).toBe(404); // no GET: search text never in a URL
    const res = await get<{ cohorts: { risk: unknown[]; checkins: { overdue: boolean }[] }[] }>("/api/resiliency");
    expect(res.cohorts.length).toBe(3);
    expect(res.cohorts[2].checkins[0].overdue).toBe(true);
    const k9 = await get<{ open: { daysWaiting: number | null }[] }>("/api/k9");
    expect(k9.open.length).toBe(3);
    // Admin view gets the app's own activity log (from D1), which already holds this sign-in.
    const sys = await get<{ admin: boolean; appLog: { action: string; actor: string }[]; watch: { feeds: { key: string; state: string }[] } }>("/api/systems");
    expect(sys.admin).toBe(true);
    expect(sys.watch.feeds.find((f) => f.key === "zoom")?.state).toBe("quiet");
    expect(sys.appLog.some((r) => r.action === "login" && r.actor === "Sample Staff")).toBe(true);
    expect((await search("x".repeat(81))).status).toBe(400);
    expect((await call(mockEnv, `${LOCAL}/api/resiliency`)).status).toBe(401);
  });

  it("serves the daily and weekly summaries", async () => {
    const ck = await signIn();
    type Row = { outreachId?: string; name: string; personId: string | null; details?: string | null };
    type B = { available: boolean; count: number; rows: Row[] };
    const get = async (path: string) => {
      const r = await call(mockEnv, `${LOCAL}${path}`, { cookie: ck });
      expect(r.status).toBe(200);
      return r.json<Record<string, B> & { days: number; program: string; skills: unknown }>();
    };
    const daily = await get("/api/summary/resiliency?days=1");
    expect(daily).toMatchObject({ program: "resiliency", days: 1 });
    expect(daily.risk.count).toBe(2);
    expect(daily.current.count + daily.past.count).toBe(3);
    expect((await get("/api/summary/resiliency")).days).toBe(1); // daily unless asked
    // The weekly period moves outreach from "earlier" to "recorded"; nobody is listed twice.
    const weekly = await get("/api/summary/resiliency?days=7");
    expect(daily.updated.rows.map((r) => r.name)).toEqual(["Jordan Reyes"]);
    expect(daily.earlier.rows.map((r) => r.name)).toEqual(["Dana Whitfield", "Marcus Bell"]);
    expect(weekly.updated.rows.map((r) => r.name)).toEqual(["Dana Whitfield", "Marcus Bell", "Jordan Reyes"]);
    // Someone staff couldn't reach is listed whatever the period, high-risk first.
    for (const d of [daily, weekly]) expect(d.unreached.rows.map((r) => r.name)).toEqual(["Marcus Bell", "Jordan Reyes"]);
    expect(weekly.earlier.rows.length).toBe(0);

    const dog = await get("/api/summary/service-dog?days=7");
    expect(dog.waiting.count).toBe(2);
    expect(dog.newApps.count).toBe(1);

    // A website inquiry has no person page, but its follow-up can be recorded from the summary.
    const com = await get("/api/summary/community?days=1");
    const lead = com.waiting.rows.find((r) => r.personId === null)!;
    expect(lead.details).toContain("volunteer");
    expect(com.skills).toBeNull();
    const saved = await call(mockEnv, `${LOCAL}/api/outreach/${lead.outreachId}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ status: "Contacted" }) });
    expect(saved.status).toBe(200);
    const after = await get("/api/summary/community?days=1");
    expect(after.waiting.rows.some((r) => r.outreachId === lead.outreachId)).toBe(false);
    expect(after.updated.rows.some((r) => r.outreachId === lead.outreachId)).toBe(true);

    for (const bad of ["/api/summary/finance", "/api/summary/resiliency?days=30", "/api/summary/resiliency?days=", "/api/summary/community?days=1%20OR"]) {
      expect((await call(mockEnv, `${LOCAL}${bad}`, { cookie: ck })).status).toBe(400);
    }
    expect((await call(mockEnv, `${LOCAL}/api/summary/resiliency`)).status).toBe(401);
  });

  it("blocks writes without the app header or from another origin", async () => {
    const ck = await signIn();
    const body = JSON.stringify({ status: "Contacted" });
    expect((await call(mockEnv, `${LOCAL}/api/outreach/a0XSAMPLE000004`, { method: "POST", cookie: ck, body })).status).toBe(403);
    expect((await call(mockEnv, `${LOCAL}/api/outreach/a0XSAMPLE000004`, { method: "POST", cookie: ck, write: true, body, headers: { Origin: "https://evil.example" } })).status).toBe(403);
  });

  it("requires a session and logs out", async () => {
    expect((await call(mockEnv, `${LOCAL}/api/home`)).status).toBe(401);
    const ck = await signIn();
    expect((await call(mockEnv, `${LOCAL}/api/logout`, { method: "POST", cookie: ck, write: true })).status).toBe(200);
    expect((await call(mockEnv, `${LOCAL}/api/home`, { cookie: ck })).status).toBe(401);
  });

  it("sets security headers", async () => {
    const r = await call(mockEnv, `${LOCAL}/api/home`);
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("allows the dev inline script only on localhost", async () => {
    const local = (await call(mockEnv, `${LOCAL}/api/home`)).headers.get("content-security-policy") ?? "";
    const real = (await call(mockEnv, "https://app.warriorschoice.org/api/home")).headers.get("content-security-policy") ?? "";
    expect(local).toContain("'unsafe-inline'");
    // WebAssembly (the receipt reader) may compile; JavaScript eval stays off.
    // Turnstile (the bot check on join and new password) is the one outside script. Its frame and YouTube's player are the only outside frames.
    expect(real).toContain("script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com;");
    expect(real).toContain("frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com;");
    expect(real).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
});
