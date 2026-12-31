// Running a class, staff side (Seth, Dec 23 2026): Zoom, each week's slides, starting the meeting.
// Salesforce is a fake here; the classes, slides and links are made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { SAMPLE_JPEG } from "../worker/photo-data";
import { cleanDeck, hostLink, shapeRunClass } from "../worker/run-class";
import { TOOLS } from "../worker/agent-tools";
import { canStart, fit, meetingNumber, nextNight, pointsOf, type Deck, type RunClass } from "../src/lib/run-class";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", BASE = "/services/apexrest/wcfapp/v1/run-class";
const K = "a0YWK0000000001AAA", K2 = "a0YWK0000000002AAA", V1 = "a6VWK0000000001AAA", V2 = "a6VWK0000000002AAA", PIC = "068WK0000000001AAA";
const LINK = "https://us02web.zoom.us/s/91234567890?zak=SECRET-HOST-KEY";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG });
const LEAK = { email: "ann@example.org", joinUrl: LINK, createdById: STAFF };

const night = (week: number, date: string) => ({ week, date, at: `${date}T00:00:00.000Z`, opens: `${date}T00:00:00Z`, closes: `${date}T02:30:00Z`, ...LEAK });
const board = (over: Record<string, unknown> = {}) => ({
  asOf: "2027-02-10T15:00:00Z", today: "2027-02-10", ...LEAK, classes: [{ id: K, name: "Class 9", status: "Active", ...LEAK }, { id: "nope" }],
  cohort: { id: K, name: "Class 9", status: "Active", dayTime: "Tuesdays", minutes: 90, ...LEAK },
  zoom: { meeting: "91234567890", people: 9, linked: 8, needs: ["time", "secret"], ...LEAK }, nights: [night(1, "2027-02-09"), night(2, "2027-02-16"), { week: 9 }],
  decks: [{ week: 2, title: "Week two", slides: 12, savedOn: "2027-01-01T00:00:00.000Z", ...LEAK }], ...over,
});
const slide = (over: Record<string, unknown> = {}) => ({ title: "Trail maps", text: "One\n  Under one", notes: "Say hello", picture: PIC, whole: false, hidden: false, ...over });
const deck = (over: Record<string, unknown> = {}) => ({
  week: 2, title: "Week two", version: V2, savedOn: "2027-01-01T00:00:00.000Z", by: "Pat Staff", slides: JSON.stringify([slide(LEAK), slide({ picture: "x" })]),
  earlier: [{ id: V1, on: "2026-12-30T00:00:00.000Z", by: "Pat Staff", slides: 1, ...LEAK }, { id: "x" }], ...LEAK, ...over,
});
let answers: Record<string, (s: { url: URL }) => Response>;
const world = (): Seen[] => outside((u) => {
  if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  return u.pathname.startsWith(`${BASE}/`) ? answers[u.pathname.slice(BASE.length + 1)]?.({ url: u }) : undefined;
});
async function signIn(): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const get = (cookie: string | undefined, path: string) => call(e, `${APP}/api/run-class${path}`, { cookie });
const post = (cookie: string | undefined, path: string, body: unknown, write = true) => call(e, `${APP}/api/run-class${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
const toSf = (seen: Seen[]) => seen.filter((s) => s.url.includes(BASE));
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'run_class%' OR action LIKE 'class_slides%' ORDER BY id").all()).results;

beforeEach(async () => {
  for (const t of ["sessions", "audit_log", "throttle"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = { class: () => json(board()), slides: () => json(deck()), zoom: () => json({ ok: true }), start: () => json({ url: LINK, pass: "445566" }) };
});
afterEach(() => vi.restoreAllMocks());

describe("running a class", () => {
  it("needs a staff sign-in, and a write needs the app's own header", async () => {
    world();
    for (const p of ["", "/slides/1", `/picture/${PIC}`]) expect((await get(undefined, p)).status).toBe(401);
    for (const p of ["/start", "/zoom", "/slides/1"]) expect((await post(undefined, p, { cohort: K })).status).toBe(401);
    const cookie = await signIn();
    for (const p of ["/start", "/zoom", "/slides/1"]) expect((await post(cookie, p, { cohort: K }, false)).status).toBe(403);
  });

  it("opens inside the app only where that is on, as the host, and logs neither the key nor the signature", async () => {
    world();
    const cookie = await signIn(), on = { ...e, ZOOM_IN_APP: "1", ZOOM_SDK_KEY: "made-up-key", ZOOM_SDK_SECRET: "made-up-secret" };
    const room = (env2: typeof e, c: string | undefined, body: unknown) => call(env2, `${APP}/api/run-class/room`, { cookie: c, method: "POST", write: true, body: JSON.stringify(body) });
    expect((await room({ ...e, ZOOM_IN_APP: "0" }, cookie, { cohort: K })).status).toBe(503);
    expect((await room(on, undefined, { cohort: K })).status).toBe(401);
    expect((await room(on, cookie, { cohort: K, role: 1 })).status).toBe(400);
    const r = await (await room(on, cookie, { cohort: K })).json<Record<string, string>>();
    expect(r).toEqual({ key: "made-up-key", signature: expect.any(String), meeting: "91234567890", pass: "445566", name: "Pat Staff", email: "", tk: "", zak: "SECRET-HOST-KEY" });
    answers.start = () => json({ url: LINK, pass: { a: 1 } });
    expect(await (await room(on, cookie, { cohort: K })).json()).toMatchObject({ pass: "", zak: "SECRET-HOST-KEY" });
    answers.start = () => json({ error: "not_tonight" }, 409);
    expect((await room(on, cookie, { cohort: K })).status).toBe(409);
    const kept = await log();
    expect(kept.slice(-2)).toMatchObject([{ action: "run_class.start", record_id: K, outcome: "ok" }, { outcome: "denied" }]);
    expect(JSON.stringify(kept)).not.toMatch(/SECRET|made-up|zoom\.us|445566/);
  });

  it("shows seven weeks, and nothing Salesforce shouldn't have sent", async () => {
    world();
    const res = await get(await signIn(), `?cohort=${K}`), d = await res.json<RunClass>();
    expect(res.status).toBe(200);
    expect(d.nights.map((n) => n.date)).toEqual(["2027-02-09", "2027-02-16", null, null, null, null, null]);
    expect(d.decks[1]).toEqual({ week: 2, title: "Week two", slides: 12, savedOn: "2027-01-01T00:00:00.000Z" });
    expect(d.zoom).toEqual({ meeting: "91234567890", people: 9, linked: 8, needs: ["time"] });
    expect(d.classes).toHaveLength(1);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|SECRET|005WK/);
  });

  it("refuses an answer for another class or another week", async () => {
    world();
    const cookie = await signIn();
    answers.class = () => json(board({ cohort: { id: K2, name: "Other" } }));
    expect((await get(cookie, `?cohort=${K}`)).status).toBe(502);
    expect((await get(cookie, "/slides/3")).status).toBe(502);
    for (const p of ["?cohort=x", "?who=1", "/slides/8", "/slides/0", "/slides/2?version=x", "/picture/069WK0000000001AAA"]) expect((await get(cookie, p)).status, p).toBe(400);
  });

  it("starts tonight's meeting without ever writing the link down", async () => {
    const seen = world(), cookie = await signIn();
    const res = await post(cookie, "/start", { cohort: K });
    expect(await res.json()).toEqual({ url: LINK });
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(toSf(seen)).toHaveLength(1);
    expect(await log()).toEqual([{ action: "run_class.start", record_id: K, outcome: "ok", detail: null }]);
    answers.start = () => json({ url: "https://zoom.us.evil.example/s/1" });
    expect((await post(cookie, "/start", { cohort: K })).status).toBe(502);
    answers.start = () => json({ error: "not_tonight" }, 409);
    const no = await post(cookie, "/start", { cohort: K });
    expect([no.status, await no.json()]).toEqual([409, { error: "not_tonight" }]);
    expect(JSON.stringify(await log())).not.toMatch(/zoom\.us|SECRET/);
  });

  it("only opens Zoom's own start address", () => {
    expect(hostLink(LINK)).toBe(LINK);
    for (const u of [null, "", "http://zoom.us/s/1", "https://zoom.us/j/1", "https://notzoom.us/s/1", "https://a@zoom.us/s/1", "https://zoom.us:444/s/1", "javascript:alert(1)"]) expect(hostLink(u)).toBeNull();
  });

  it("asks Salesforce to set Zoom up, and passes on why not", async () => {
    const seen = world(), cookie = await signIn();
    expect((await post(cookie, "/zoom", { cohort: K, extra: 1 })).status).toBe(400);
    expect((await post(cookie, "/zoom", { cohort: K })).status).toBe(200);
    expect(toSf(seen).map((s) => JSON.parse(s.body!) as unknown)).toEqual([{ cohort: K }]);
    answers.zoom = () => json({ error: "not_ready" }, 409);
    expect(await (await post(cookie, "/zoom", { cohort: K })).json()).toEqual({ error: "not_ready" });
    // A run that hasn't finished: a second one would make a second meeting, so staff are told to wait, not that something broke.
    answers.zoom = () => json({ error: "busy" }, 409);
    const busy = await post(cookie, "/zoom", { cohort: K });
    expect([busy.status, await busy.json()]).toEqual([409, { error: "busy" }]);
    answers.zoom = () => json({ error: "forbidden" }, 403);
    expect((await post(cookie, "/zoom", { cohort: K })).status).toBe(403);
    expect((await log()).map((r) => [r.outcome, r.detail])).toEqual([["ok", null], ["denied", "not_ready"], ["denied", "busy"], ["denied", "forbidden"]]);
  });
});

describe("a week's slides", () => {
  it("reads them, dropping what isn't a slide's", async () => {
    world();
    const d = await (await get(await signIn(), "/slides/2")).json<Deck>();
    expect(d.slides).toEqual([slide(), slide({ picture: null })]);
    expect(d.earlier).toEqual([{ id: V1, on: "2026-12-30T00:00:00.000Z", by: "Pat Staff", slides: 1 }]);
    expect(JSON.stringify(d)).not.toMatch(/example\.org|SECRET/);
  });

  it("saves them, says when someone else got there first, and logs only the week", async () => {
    const seen = world(), cookie = await signIn();
    expect((await post(cookie, "/slides/2", { base: V1, title: " Week two ", slides: [slide()] })).status).toBe(200);
    expect(JSON.parse(toSf(seen)[0].body!)).toEqual({ week: 2, base: V1, title: "Week two", count: 1, slides: JSON.stringify([slide()]) });
    answers.slides = () => json({ error: "changed" }, 409);
    const res = await post(cookie, "/slides/2", { base: V1, title: "", slides: [] });
    expect([res.status, await res.json()]).toEqual([409, { error: "changed" }]);
    expect(await log()).toEqual([
      { action: "class_slides.save", record_id: null, outcome: "ok", detail: "week 2" }, { action: "class_slides.save", record_id: null, outcome: "denied", detail: "week 2: changed" },
    ]);
  });

  it("refuses anything else in a slide, and never cuts one short quietly", () => {
    const ok = { base: null, title: "x", slides: [slide()] };
    expect(cleanDeck(ok, false)).toMatchObject({ base: null, title: "x" });
    for (const bad of [null, { ...ok, more: 1 }, { ...ok, base: "x" }, { ...ok, slides: [slide({ html: "x" })] }, { ...ok, slides: [slide({ picture: "https://x" })] }, { ...ok, slides: "x" }, { ...ok, slides: [null] }])
      expect(cleanDeck(bad, false)).toBe("bad_request");
    for (const long of [{ ...ok, title: "x".repeat(121) }, { ...ok, slides: Array(81).fill(slide()) }, { ...ok, slides: [slide({ notes: "x".repeat(6001) })] }, { ...ok, slides: Array(30).fill(slide({ notes: "x".repeat(5000) })) }])
      expect(cleanDeck(long, false)).toBe("too_long");
  });

  it("takes only a JPEG for a picture, and checks it again on the way out", async () => {
    const seen = world(), cookie = await signIn();
    const send = (body: BodyInit, type = "image/jpeg") => call(e, `${APP}/api/run-class/picture/2`, { cookie, method: "POST", write: true, body, headers: { "Content-Type": type } });
    expect((await send("<svg/>")).status).toBe(400);
    expect((await send(SAMPLE_JPEG(), "image/png")).status).toBe(400);
    expect((await send(new Uint8Array(1_500_001))).status).toBe(413);
    expect(toSf(seen)).toHaveLength(0);
    answers.picture = () => json({ id: PIC });
    expect(await (await send(SAMPLE_JPEG())).json()).toEqual({ id: PIC });
    answers.picture = () => new Response(SAMPLE_JPEG());
    const res = await get(cookie, `/picture/${PIC}`);
    expect([res.status, res.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    answers.picture = () => new Response("<script>1</script>");
    expect((await get(cookie, `/picture/${PIC}`)).status).toBe(404);
  });

  it("is never something an AI agent gets", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/run.?class|slide/i);
  });
});

describe("the page's own rules", () => {
  it("finds tonight's class until it closes, then the next", () => {
    const d = shapeRunClass(board({ today: "2027-02-09" })), t = (s: string) => Date.parse(s);
    expect(nextNight(d, t("2027-02-09T02:00:00Z"))?.week).toBe(1);
    expect(nextNight(d, t("2027-02-09T02:30:00Z"))?.week).toBe(2);
    expect(nextNight(d, t("2027-02-17T00:00:00Z"))).toBeNull();
    expect(canStart(d.nights[0], t("2027-02-09T00:00:00Z"))).toBe(true);
    expect(canStart(d.nights[0], t("2027-02-08T23:59:00Z"))).toBe(false);
  });
  it("lays words out", () => {
    expect(pointsOf("One\n\n  - Two\n\u2022 Three")).toEqual([{ text: "One", under: false }, { text: "Two", under: true }, { text: "Three", under: false }]);
    expect(fit("Short", false).size).toBeGreaterThan(fit("Long words here. ".repeat(40), false).size);
    expect(fit("Long words here. ".repeat(110), true).tooMuch).toBe(true);
    expect(meetingNumber("91234567890")).toBe("912 3456 7890");
    expect(meetingNumber("1234567890")).toBe("123 456 7890");
  });

  it("keeps a picture that is the whole slide, only while there is a picture, and takes slides from a page opened before that", () => {
    const send = (one: unknown) => cleanDeck({ base: null, title: "T", slides: [one] }, false);
    expect(send(slide({ whole: true }))).toMatchObject({ slides: [{ whole: true, picture: PIC, title: "Trail maps" }] });
    expect(send(slide({ whole: true, picture: null }))).toMatchObject({ slides: [{ whole: false, picture: null }] });
    const { whole: _, ...old } = slide();
    expect(send(old)).toMatchObject({ slides: [{ whole: false }] });
    expect(send(slide({ whole: "yes" }))).toBe("bad_request");
  });
});
