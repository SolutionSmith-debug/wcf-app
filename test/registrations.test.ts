// State registrations (worker/registrations.ts). Salesforce (WCF_AppRegistrations) decides who gets them; these tests check what the
// Worker refuses, passes on and logs, and what the page, Home and Everything waiting make of it. Every row here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { byNeed, daysLeft, holdsLogin, isLate, regHref, viewOf, type Registration, type RegistrationDetail, type RegistrationList } from "../src/lib/registrations";
import { MAP_KEY, TILES, countWords, countdown, mapColor } from "../src/lib/reg-map";
import { charityLinks, corporateLinks } from "../src/lib/reg-links";
import { REG_PLACES } from "../src/lib/registrations";
import { cleanFiling } from "../worker/registrations";
import { cleanTodo } from "../worker/todo";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/registrations`;
const REG = "a3AWK000001REGSCAA", FILING = "a3BWK000001FILECAA", KEY = "press-0000000000000001", SEEN = "2026-12-28T14:00:00.123Z";

const row = (over: Record<string, unknown> = {}) => ({
  id: REG, kind: "charity", place: "KS", standing: "good", number: "SAMPLE-1", due: "2027-02-01", next: "Get both signatures", fee: "$25", how: "By mail", signers: "Two officers", review: "no",
  notes: "Line one.\nLine two.", filedOn: "2026-01-05", confirmation: "Sample receipt 1", remind: "due", changedOn: SEEN, changedBy: "Sam Staff", password: "leak-me", ...over,
});
const SAVE = { id: null, kind: "charity", place: "KS", standing: "good", number: "SAMPLE-1", due: "2027-02-01", next: null, fee: "$25", how: null, signers: null, review: null, notes: "A made-up note.", seen: null };
const FILED = { on: "2026-12-01", confirmation: "Sample receipt 2", standing: "good", due: "2027-12-01", next: null };

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1);
    asked.push({ method: init?.method ?? "GET", path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "list") return json({ registrations: [row(), row({ place: "ZZ" }), row({ standing: "great" }), { id: "odd" }] });
    return json({ registration: row(), filings: [{ id: FILING, on: "2026-01-05", confirmation: "Sample receipt 1", dueWas: null, by: "Sam Staff", email: "leak-me" }, { id: "odd" }] });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/registrations${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'registration.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading", () => {
  it("passes on the fields it knows, and drops a row it can't read", async () => {
    const r = await call(live, `${BASE}/api/registrations`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as RegistrationList;
    expect(asked).toEqual([{ method: "GET", path: "list", body: null }]);
    expect(d.registrations).toHaveLength(1);
    expect(d.registrations[0]).toMatchObject({ id: REG, place: "KS", due: "2027-02-01", remind: "due", notes: "Line one.\nLine two." });
    expect(text).not.toContain("leak-me");
  });
  it("gives one place with its filings", async () => {
    const r = await call(live, `${BASE}/api/registrations/${REG}`, { cookie: await signIn() }), text = await r.text();
    expect(asked[0].path).toBe(`one?id=${REG}`);
    expect((JSON.parse(text) as RegistrationDetail).filings).toEqual([{ id: FILING, on: "2026-01-05", confirmation: "Sample receipt 1", dueWas: null, by: "Sam Staff" }]);
    expect(text).not.toContain("leak-me");
  });
  it("needs a staff sign-in, and is refused when Salesforce says this isn't a super admin", async () => {
    for (const p of ["", `/${REG}`]) expect((await call(live, `${BASE}/api/registrations${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    const cookie = await signIn();
    for (const p of ["", `/${REG}`]) expect((await call(live, `${BASE}/api/registrations${p}`, { cookie })).status).toBe(403);
    expect((await send("", SAVE)).status).toBe(403);
    expect((await log())[0]).toMatchObject({ action: "registration.add", outcome: "denied" });
  });
  it("refuses an odd address before Salesforce is asked", async () => {
    const cookie = await signIn();
    for (const p of ["?all=1", "/nope", `/${REG}?x=1`, "/a0XSAMPLE0009301"]) expect((await call(live, `${BASE}/api/registrations${p}`, { cookie })).status, p).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("saving", () => {
  it("adds, changes, records a filing and takes one back, and logs the step and record only", async () => {
    expect((await send("", SAVE)).status).toBe(200);
    expect(asked[0]).toEqual({ method: "POST", path: "save", body: { ...SAVE, key: KEY } });
    expect((await send("", { ...SAVE, id: REG, seen: SEEN })).status).toBe(200);
    expect((await send(`/${REG}/filed`, FILED)).status).toBe(200);
    expect(asked[2]).toEqual({ method: "POST", path: "filed", body: { id: REG, ...FILED, key: KEY } });
    expect((await send(`/${REG}/unfile`, { filing: FILING })).status).toBe(200);
    expect(asked[3].body).toEqual({ id: REG, filing: FILING });
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual(["add", "change", "filed", "unfile"].map((a) => [`registration.${a}`, REG, "ok", null]));
    for (const word of ["SAMPLE-1", "Sample receipt", "made-up note", "$25", "KS"]) expect(JSON.stringify(rows)).not.toContain(word);
  });
  it("refuses what doesn't fit, before Salesforce is asked", async () => {
    const bad: [unknown, string][] = [
      [{ ...SAVE, extra: 1 }, "bad_request"], [{ ...SAVE, password: "x" }, "bad_request"], [{ ...SAVE, kind: "tax" }, "bad_request"], [{ ...SAVE, place: "Kansas" }, "bad_request"],
      [{ ...SAVE, standing: "fine" }, "bad_request"], [{ ...SAVE, review: "perhaps" }, "bad_request"], [{ ...SAVE, number: 7 }, "bad_request"], [{ ...SAVE, notes: "x".repeat(20_000) }, "bad_request"],
      [{ ...SAVE, due: "2027-02-30" }, "bad_date"], [{ ...SAVE, id: REG }, "bad_request"], [{ ...SAVE, seen: SEEN }, "bad_request"],
      [{ ...SAVE, notes: "User name: wcf Password: hunter2" }, "no_logins"], [null, "bad_request"],
    ];
    for (const [b, code] of bad) expect(await send("", b), JSON.stringify(b)?.slice(0, 200)).toEqual({ status: 400, body: { error: code } });
    expect((await send("", SAVE, { key: null })).status).toBe(400);
    expect((await send("", SAVE, { write: false })).status).toBe(403);
    expect((await send(`/${REG}/filed`, { ...FILED, id: REG })).status).toBe(400);
    expect((await send(`/${REG}/unfile`, { filing: "x" })).status).toBe(400);
    expect((await send(`/${REG}/unfile`, { filing: FILING, all: true })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("checks a filing's dates", () => {
    const on = (over: Record<string, unknown>) => cleanFiling({ ...FILED, ...over }, "2026-12-28");
    expect(on({})).toHaveProperty("ok");
    expect(on({ on: "2026-12-29" })).toEqual({ error: "bad_date" });
    expect(on({ on: null })).toEqual({ error: "bad_date" });
    expect(on({ due: null })).toEqual({ error: "next_due" });
    expect(on({ due: "2026-12-01" })).toEqual({ error: "next_due" });
    expect(on({ standing: "waiting", due: null })).toHaveProperty("ok");
    expect(on({ standing: "off" })).toEqual({ error: "bad_request" });
  });
  it("passes on why Salesforce refused", async () => {
    for (const [why, code] of [["exists", "reg_exists"], ["changed", "reg_changed"], ["next_due", "next_due"], ["bad_date", "bad_date"]]) {
      refuse = [400, why];
      expect(await send("", SAVE)).toEqual({ status: 409, body: { error: code } });
    }
  });
});

describe("what staff see", () => {
  const r = (over: Partial<Registration>) => ({ ...row(), password: undefined, remind: null, ...over }) as Registration;
  it("puts what needs someone first, soonest first", () => {
    const rows = [r({ id: "1", due: "2027-09-01" }), r({ id: "2", due: "2027-01-20", remind: "due" }), r({ id: "3", due: "2026-11-01", remind: "due" }), r({ id: "4", standing: "waiting", due: "2026-10-01", remind: "answer" })];
    expect(rows.sort(byNeed).map((x) => x.id)).toEqual(["3", "2", "4", "1"]);
    expect(rows.map(viewOf).slice(0, 2)).toEqual(["now", "now"]);
    expect([isLate(rows[0], "2026-12-28"), isLate(rows[1], "2026-12-28")]).toEqual([true, false]);
    expect(daysLeft("2026-12-28", "2026-12-28")).toMatch(/today/i);
  });
  it("knows a sign-in when it sees one, and leaves ordinary notes alone", () => {
    for (const t of ["Password: abc", "username = wcf", "PW: abc123"]) expect(holdsLogin(t), t).toBe(true);
    for (const t of ["Someone has to set a new password on the state's site.", "The state's login page was down.", null]) expect(holdsLogin(t), String(t)).toBe(false);
  });
  it("reminds on Everything waiting with the place only", () => {
    const d = cleanTodo({ areas: { registrations: [
      { id: REG, place: "KS", kind: "charity", why: "due", due: "2027-02-01", since: null, number: "SAMPLE-1" },
      { id: "a3AWK000001REGTCAA", place: "FL", kind: "corporate", why: "answer", due: null, since: "2026-10-01" }, { id: REG, place: "ZZ" },
    ] } });
    const rows = d.items.filter((x) => x.area === "registrations");
    expect(rows).toHaveLength(2);
    expect(rows.find((x) => x.title === "Kansas")).toMatchObject({ detail: "Charity registration", due: "2027-02-01", href: regHref(REG) });
    expect(rows.find((x) => x.title === "Florida")!.detail).toContain("Corporate filing");
    expect(JSON.stringify(rows)).not.toContain("SAMPLE-1");
  });
});

describe("the sample data", () => {
  it("records a filing, which ends its reminder", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const list = async () => (await (await call(e, `${LOCAL}/api/registrations`, { cookie })).json<RegistrationList>()).registrations;
    const waiting = async () => (await (await call(e, `${LOCAL}/api/todo`, { cookie })).json<{ items: { area: string; href?: string }[] }>()).items.filter((x) => x.area === "registrations").map((x) => x.href);
    const ks = (await list()).find((x) => x.place === "KS")!;
    expect(ks.remind).toBe("due");
    expect(await waiting()).toContain(regHref(ks.id));
    const post = (path: string, body: unknown, key: string) => call(e, `${LOCAL}/api/registrations${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) });
    const filing = { on: "2026-12-01", confirmation: null, standing: "waiting", due: null, next: null };
    const first = await (await post(`/${ks.id}/filed`, filing, "press-0000000000000011")).json<RegistrationDetail>();
    expect(first.registration).toMatchObject({ standing: "waiting", filedOn: "2026-12-01", due: ks.due });
    expect(first.registration.remind).not.toBe("due");
    expect((await (await post(`/${ks.id}/filed`, filing, "press-0000000000000011")).json<RegistrationDetail>()).filings).toHaveLength(1);
    expect((await post("", { ...SAVE, place: "KS" }, "press-0000000000000012")).status).toBe(409);
    expect((await post("", { ...SAVE, id: ks.id, seen: ks.changedOn }, "press-0000000000000013")).status).toBe(409);
  });
});

describe("the map", () => {
  const today = "2026-12-28";
  const place = (over: Record<string, unknown> = {}) => row({ remind: null, due: "2027-07-01", ...over }) as unknown as Registration;

  it("colors a place by what it needs first", () => {
    expect(mapColor(place(), today)).toBe("good");
    expect(mapColor(place({ due: "2027-02-01", remind: "due" }), today)).toBe("soon");
    expect(mapColor(place({ due: "2026-12-27", remind: "due" }), today)).toBe("late");
    expect(mapColor(place({ standing: "fix", due: null }), today)).toBe("late");
    expect(mapColor(place({ standing: "waiting" }), today)).toBe("check");
    expect(mapColor(place({ standing: "confirm" }), today)).toBe("check");
    expect(mapColor(place({ standing: "none", due: null }), today)).toBe("none");
    expect(mapColor(place({ standing: "decide", due: null }), today)).toBe("none");
    expect(mapColor(place({ standing: "off", due: "2026-01-01" }), today)).toBe("off");
    expect(mapColor(undefined, today)).toBe("empty");
    expect(MAP_KEY.map((k) => k.key)).toContain(mapColor(place(), today));
  });

  it("counts down, says late once the date has passed, and counts nothing without a date", () => {
    expect(countdown(place({ due: "2027-01-01" }), today)).toBe(4);
    expect(countWords(4)).toBe("4");
    expect(countWords(countdown(place({ due: "2026-12-18" }), today)!)).toBe("10 late");
    expect(countWords(countdown(place({ due: today }), today)!)).toBe("0");
    for (const r of [undefined, place({ due: null }), place({ standing: "off" }), place({ standing: "waiting" })]) expect(countdown(r, today)).toBeNull();
  });

  it("has one square for every place, and no two in one spot", () => {
    expect(Object.keys(TILES).sort()).toEqual(REG_PLACES.map(([p]) => p).sort());
    expect(new Set(Object.values(TILES).map(String)).size).toBe(REG_PLACES.length);
  });

  it("gives every place at least one link, all of them plain https pages that hold no sign-in", () => {
    for (const [p] of REG_PLACES) {
      const links = [...charityLinks(p), ...corporateLinks(p)];
      expect(links.length, p).toBeGreaterThan(0);
      expect(new Set(charityLinks(p).map((l) => l.href)).size, p).toBe(charityLinks(p).length);
      for (const l of links) {
        const u = new URL(l.href);
        expect(u.protocol, p).toBe("https:");
        expect(u.username + u.password, p).toBe("");
        expect(holdsLogin(l.href), l.href).toBe(false);
      }
    }
  });
});
