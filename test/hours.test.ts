// Volunteer hours for work outside an event: staff approving them (hours-staff.ts) and a volunteer's own link
// (hours-link.ts). A signed-in member's side is in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv, pdfWords } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, SF_SERVICE, json, mails, outside } from "./member-helpers";
import { ENTRY, HOURS_PATH, WAIT_A, WAIT_B, hf, hoursFake, resetHours } from "./hours-fake";
import { makeHoursLink, readHoursToken } from "../worker/hours-link";
import { resetHoursMock } from "../worker/hours-mock";
import { resetEventsMock } from "../worker/events-mock";
import { makePass } from "../worker/event-pass";
import { seal } from "../worker/crypto";
import { now } from "../worker/session";
import { TOOLS } from "../worker/agent-tools";
import type { HoursLog } from "../src/lib/events-types";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { LINK_DAYS, NO_MAIL_TEXT, STAFF_BACK_DAYS, WORK_KINDS, WORK_PLACES, checkEntry, cleanSignature, hoursIn, hoursWereSent, linkToken, periodDays, type ApprovedHours, type HoursToApprove, type MyHours, type VolunteerHoursPerson, type WorkEntry } from "../src/lib/volunteer-hours";
import kindField from "../salesforce/objects/GW_Volunteers__Volunteer_Hours__c/fields/Work_Kind__c.field-meta.xml?raw";
import placeField from "../salesforce/objects/GW_Volunteers__Volunteer_Hours__c/fields/Work_Place__c.field-meta.xml?raw";

const SIGN = "Robin Sample";
const LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA", SF = SF_SERVICE.SF_MEMBER_URL;
const BASE = "/services/apexrest/wcfhours/v1/";
const E = () => makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, ...SF_SERVICE });
const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'volunteer.%' OR action = 'member.hours' ORDER BY id").all<{ action: string; record_id: string; outcome: string; detail: string | null }>()).results;

beforeEach(async () => {
  resetHours();
  resetEventsMock();
  resetHoursMock();
  for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
});
afterEach(() => vi.restoreAllMocks());

describe("an entry and a period", () => {
  it("the app's lists are Salesforce's own", () => {
    const values = (xml: string) => [...xml.matchAll(/<value>\s*<fullName>([^<]+)<\/fullName>/g)].map((m) => m[1]);
    expect(values(kindField)).toEqual([...WORK_KINDS]);
    expect(values(placeField)).toEqual([...WORK_PLACES]);
  });
  it("staff can still approve an entry that got older while it waited", () => {
    const old = { ...ENTRY, day: new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10) };
    expect(checkEntry(old)).toBe("bad_day");
    expect(checkEntry(old, STAFF_BACK_DAYS)).toMatchObject({ day: old.day });
  });
  it("a signature is a name, not a mark", () => {
    expect(cleanSignature("  Jo \n  Sample ")).toBe("Jo Sample");
    expect(cleanSignature("Zoë O’Example-Sample")).toBe("Zoë O’Example-Sample");
    for (const bad of ["", " ", "x", "-", "12", null, 7, "a".repeat(81)]) expect(cleanSignature(bad), String(bad)).toBeNull();
  });
  it("covers all, a year, or two days and all between", () => {
    const rows = ["2026-01-01", "2025-12-31", null, "2026-12-31"].map((day): ApprovedHours => ({ day, hours: 1, event: "E", kind: null, place: null, details: null }));
    expect(hoursIn(rows, "2026").map((r) => r.day)).toEqual(["2026-01-01", "2026-12-31"]);
    expect(hoursIn(rows, "all")).toHaveLength(4);
    expect(hoursIn(rows, "2025-12-31_2026-01-01")).toHaveLength(2);
    for (const bad of ["", "26", "2026-02-30_2026-03-01", "2026-03-01_2026-02-01", "2026-01-01_2026-01-02_2026-01-03", null]) expect(periodDays(bad), String(bad)).toBeNull();
  });
});

describe("a volunteer's own link", () => {
  const link = async (e = E(), who = CONTACT_A) => (await makeHoursLink(e, APP, who)).url.split("#")[1];
  const world = () => outside((u, init) => (u.pathname.startsWith(HOURS_PATH) ? hoursFake(u, init) : undefined));

  it("is sealed, ends, and no other sealed value works as one", async () => {
    const e = E(), { url, until } = await makeHoursLink(e, APP, CONTACT_A), token = url.split("#")[1];
    expect(url.startsWith(`${APP}/hours#WCFH1.`)).toBe(true);
    expect(url).not.toContain(CONTACT_A);
    expect(until - now()).toBe(LINK_DAYS * 86400);
    expect(await readHoursToken(e, token)).toBe(CONTACT_A);
    const sealed = async (o: unknown) => "WCFH1." + (await seal(e.TOKEN_ENC_KEY, JSON.stringify(o)));
    expect(await readHoursToken(e, await sealed({ p: "hours-link", c: CONTACT_A, x: now() - 1 }))).toBe("ended");
    for (const bad of [await sealed({ p: "hours", c: CONTACT_A, i: WAIT_A }), await sealed({ p: "hours-link", c: "001WK0000000AAAAAA", x: now() + 9 }), await sealed({ p: "hours-link", c: CONTACT_A }),
      (await makePass(e.TOKEN_ENC_KEY, CONTACT_A)).replace("WCFP1", "WCFH1"), token.slice(0, -3) + "AAA", CONTACT_A, "", null, "WCFH1." + "A".repeat(500)])
      expect(await readHoursToken(e, bad), String(bad).slice(0, 30)).toBeNull();
  });

  it("reads a link an email program mangled as one that doesn't work, never as a page that won't open", () => {
    expect(linkToken("#WCFH1.abc_DEF-123")).toBe("WCFH1.abc_DEF-123");
    expect(linkToken("#WCFH1.abc%2D123")).toBe("WCFH1.abc-123");
    // A stray % or half a character can't be read as an address at all: no token, so the page says the link doesn't work.
    for (const bad of ["#WCFH1.abc%", "#WCFH1.abc%E2%80", "#%zz"]) expect(linkToken(bad)).toBe("");
    expect(linkToken("")).toBe("");
  });

  it("opens that person's hours and certificate, and signs nobody in", async () => {
    const seen = world(), e = E(), b = new Browser(e), token = await link(e);
    const r = await b.post("/api/hours-link/open", { token });
    expect(r.body).toMatchObject({ firstName: "Ann", waiting: [{ details: "ANN'S WORK" }] });
    expect(JSON.stringify(r.body)).not.toMatch(/a1HWK|003WK|Example|@|BEA/);
    expect(b.jar.size).toBe(0);
    expect((await b.go("/api/member/hours")).status).toBe(401);
    expect((await b.post("/api/hours-link/log", { token, ...ENTRY, agree: VOLUNTEER_TERMS.version })).status).toBe(200);
    expect(hf.sent.at(-1)).toMatchObject({ contact: CONTACT_A, details: "Wrote posts" });
    const pdf = await b.go("/api/hours-link/certificate", { body: { token, period: "2026" } });
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("cache-control")).toContain("no-store");
    expect(pdfWords(new Uint8Array(await pdf.arrayBuffer())).words).toContain("3 hours of volunteer service");
    // Who signed is on the certificate, and nowhere on the page.
    const all = await b.go("/api/hours-link/certificate", { body: { token, period: "all" } });
    expect(pdfWords(new Uint8Array(await all.arrayBuffer())).words).toMatch(/Robin Sample For Warriors Choice Foundation, December 24, 2026 Signed for 4\.25 hours of the 7\.25/);
    expect(JSON.stringify(r.body)).not.toMatch(/Robin|signed/i);
    // The token is in no address the Worker called.
    expect(seen.some((s) => s.url.includes("WCFH1"))).toBe(false);
    expect((await logged()).map((l) => l.detail)).toEqual(["sent, link, agreed to the volunteer policies"]);
  });

  it("knows the hours were sent when the answer was lost, so nobody is told to send them again", async () => {
    world();
    const e = E(), b = new Browser(e), token = await link(e);
    const open = async () => (await b.post("/api/hours-link/open", { token })).body as unknown as MyHours;
    const sent = checkEntry(ENTRY) as WorkEntry, before = await open();
    // Nothing was saved: the list is as it was, so the page says it didn't go.
    expect(hoursWereSent(before, before, sent)).toBe(false);
    // Salesforce kept them and the answer never came: read again, they are waiting.
    await b.post("/api/hours-link/log", { token, ...ENTRY, agree: VOLUNTEER_TERMS.version });
    const after = await open();
    expect(after.waiting.map((w) => w.details)).toEqual(["ANN'S WORK", "Wrote posts"]);
    expect(hoursWereSent(before, after, sent)).toBe(true);
    // Never for other work, other hours or another day, and never for hours that were waiting before the press.
    expect(hoursWereSent(before, after, { ...sent, details: "Wrote letters" })).toBe(false);
    expect(hoursWereSent(before, after, { ...sent, hours: 3 })).toBe(false);
    expect(hoursWereSent(before, after, { ...sent, kind: "Office and admin work" })).toBe(false);
    expect(hoursWereSent(before, after, { ...sent, day: "2026-01-01" })).toBe(false);
    expect(hoursWereSent(after, after, sent)).toBe(false);
  });

  it("names nobody else, and does nothing without a good token", async () => {
    const seen = world(), e = E(), b = new Browser(e), token = await link(e), other = await link(e, CONTACT_B);
    for (const k of ["contact", "contactId", "id"]) for (const p of ["open", "log", "undo", "certificate"])
      expect((await b.post(`/api/hours-link/${p}`, { token, ...(p === "log" ? ENTRY : p === "certificate" ? { period: "all" } : {}), [k]: CONTACT_B })).status, `${p} ${k}`).toBe(400);
    const ref = ((await b.post("/api/hours-link/open", { token: other })).body as unknown as { waiting: { ref: string }[] }).waiting[0].ref;
    expect((await b.post("/api/hours-link/undo", { token, ref })).status, "someone else's entry").toBe(404);
    expect(hf.people[CONTACT_B].waiting.map((w) => w.id)).toEqual([WAIT_B]);
    const before = seen.length;
    for (const p of ["open", "log", "undo", "certificate"]) expect(await b.post(`/api/hours-link/${p}`, { token: "WCFH1.nope" }), p).toEqual({ status: 404, body: { error: "bad_link" } });
    expect((await b.go("/api/hours-link/open", { body: { token }, write: false })).status).toBe(403);
    expect((await b.go(`/api/hours-link/open?token=${token}`)).status).toBe(404);
    expect(seen).toHaveLength(before);
  });
});

describe("staff approving hours (sample data)", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  let ck = "";
  const get = (p = "") => call(e, `${LOCAL}/api/volunteer-hours${p}`, { cookie: ck });
  const post = async (p: string, body: unknown) => { const r = await call(e, `${LOCAL}/api/volunteer-hours${p}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body) }); return { status: r.status, body: await r.json<HoursToApprove & { told: string | null; error?: string; url: string }>() }; };
  beforeEach(async () => { ck = cookieFrom(await call(e, `${LOCAL}/auth/login`)); });

  it("a volunteer's hours go from their page to the log and the certificate", async () => {
    const { waiting } = await (await get()).json<HoursToApprove>(), one = waiting[0];
    expect(waiting).toHaveLength(3);
    const { day, kind, place, details } = one;
    const yes = await post(`/${one.id}/approve`, { day, hours: 3.5, kind, place, details, tell: true, signature: SIGN });
    expect(yes.body).toMatchObject({ told: "outbox" });
    expect(yes.body.waiting).toHaveLength(2);
    expect((await post(`/${one.id}/approve`, { day, hours: 3.5, kind, place, details, tell: false, signature: SIGN })).body.error).toBe("not_waiting");
    const log = await (await call(e, `${LOCAL}/api/volunteers/hours`, { cookie: ck })).json<HoursLog>();
    expect(log.rows.find((r) => r.personId === one.personId && r.event === kind)).toMatchObject({ eventId: null, hours: 3.5, method: "Logged" });
    const pdf = await get(`/person/${one.personId}/certificate/all.pdf`);
    expect(pdfWords(new Uint8Array(await pdf.arrayBuffer())).words).toContain(details);
    const mail = (await mails(e)).find((m) => m.subject === "Your volunteer hours are approved")!;
    expect(mail.text).toContain("/hours#WCFH1.");
    expect(mail.text + mail.subject).not.toMatch(/3\.5|food pantry|Casey|Resiliency/i);
    expect((await logged()).map((l) => [l.action, l.record_id, l.detail])).toEqual([["volunteer.work", one.personId, "approved"], ["volunteer.link", one.personId, "approved, emailed"], ["volunteer.work", one.id, "not_waiting"], ["volunteer.certificate", one.personId, null]]);
  });

  it("whoever approves signs, by their own name or the one typed on a shared sign-in", async () => {
    const list = await (await get()).json<HoursToApprove>(), { id, personId, day, hours, kind, place, details } = list.waiting.find((w) => w.personId === "003SAMPLE0000105")!, entry = { day, hours, kind, place, details, tell: false };
    expect(list.signer).toBe("Sample Staff");
    const shared = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: "community" });
    expect((await (await call(shared, `${LOCAL}/api/volunteer-hours`, { cookie: ck })).json<HoursToApprove>()).signer).toBeNull();
    for (const signature of [undefined, "", "-"]) expect((await post(`/${id}/approve`, { ...entry, signature })).body.error).toBe("bad_signature");
    expect((await post(`/${id}/approve`, { ...entry, signature: " Robin  Sample " })).status).toBe(200);
    const words = async () => pdfWords(new Uint8Array(await (await get(`/person/${personId}/certificate/all.pdf`)).arrayBuffer())).words;
    const before = await words(), p = await (await get(`/person/${personId}`)).json<VolunteerHoursPerson>();
    expect(before).toContain("Robin Sample For Warriors Choice Foundation");
    expect(p.unsigned.entries).toBeGreaterThan(0);
    expect(before).toMatch(new RegExp(`Signed for ${hours} hours of the`));
    // The rest is signed for by someone else: two names, each with their own hours, and the first one stays.
    expect((await post("/sign", { contactId: personId, signature: "x" })).body.error).toBe("bad_signature");
    expect((await post("/sign", { contactId: personId, signature: "Jo Sample", id })).status).toBe(400);
    expect((await post("/sign", { contactId: personId, signature: "Jo Sample" })).body).toMatchObject({ unsigned: { entries: 0, hours: 0 } });
    const after = await words();
    for (const who of ["Robin Sample For", "Jo Sample For"]) expect(after).toContain(who);
    expect(JSON.stringify(await (await get(`/person/${personId}`)).json())).not.toContain("Robin");
    const log = await logged();
    expect(log.map((l) => l.detail)).toContain("signed for");
    expect(JSON.stringify(log)).not.toMatch(/Robin|Jo Sample/);
  });

  it("not counting, adding, and making a link", async () => {
    const { waiting } = await (await get()).json<HoursToApprove>();
    expect((await post(`/${waiting[1].id}/decline`, {})).body.waiting).toHaveLength(2);
    expect((await post("/add", { contactId: "003SAMPLE0000101", ...ENTRY, tell: false, signature: SIGN })).body).toMatchObject({ told: null });
    const made = await post("/link", { contactId: "003SAMPLE0000101", email: false });
    expect(await readHoursToken(e, new URL(made.body.url).hash.slice(1))).toBe("003SAMPLE0000101");
    const p = await (await get("/person/003SAMPLE0000101")).text();
    expect(JSON.parse(p)).toMatchObject({ hasEmail: true });
    expect(p, "never the address").not.toContain("@");
  });

  it("someone who asked not to be emailed isn't, and staff read that instead of a missing address", async () => {
    const who = "003SAMPLE0000106";
    expect(await (await get(`/person/${who}`)).json()).toMatchObject({ hasEmail: false, noMail: "asked" });
    expect((await post("/link", { contactId: who, email: true })).body).toEqual({ told: "asked" });
    expect((await post("/add", { contactId: who, ...ENTRY, tell: true, signature: SIGN })).body).toMatchObject({ told: "asked" });
    expect((await post("/link", { contactId: who, email: false })).body.url, "staff can still copy the link").toContain("/hours#WCFH1.");
    expect((await logged()).map((l) => l.detail)).toEqual(["not to be emailed", "added", "not to be emailed", "made"]);
    expect(NO_MAIL_TEXT.asked).toBe("They asked not to be emailed.");
  });

  it("refuses anything it doesn't know", async () => {
    const id = (await (await get()).json<HoursToApprove>()).waiting[0].id;
    for (const [p, b] of [[`/${id}/approve`, { ...ENTRY }], [`/${id}/approve`, { ...ENTRY, tell: true, signature: SIGN, status: "Completed" }], [`/${id}/decline`, { why: "x" }], ["/nope/approve", { ...ENTRY, tell: false, signature: SIGN }],
      ["/add", { contactId: "701SAMPLE0000001", ...ENTRY, tell: false, signature: SIGN }], ["/link", { contactId: "003SAMPLE0000101" }], ["/link", { contactId: "x", email: true }]] as const)
      expect((await post(p, b)).status, `${p} ${JSON.stringify(b)}`).toBe(400);
    for (const p of ["?x=1", "/person/nope", "/person/003SAMPLE0000101/certificate/nope.pdf"]) expect((await get(p)).status, p).toBe(400);
    expect((await call(e, `${LOCAL}/api/volunteer-hours`)).status).toBe(401);
    expect((await call(e, `${LOCAL}/api/volunteer-hours/link`, { method: "POST", cookie: ck, body: "{}" })).status, "no app header").toBe(403);
  });
});

describe("staff approving hours (Salesforce)", () => {
  let ck = "", answer: (path: string, body: Record<string, unknown> | null) => Response;
  const e = E();
  const world = async () => {
    const seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "a", refresh_token: "r", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(BASE) ? answer(u.pathname.slice(BASE.length), init?.body ? JSON.parse(String(init.body)) : null) : undefined;
    });
    const state = new URL((await call(e, `${APP}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
    ck = cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
    seen.length = 0;
    return seen;
  };
  const get = (p = "") => call(e, `${APP}/api/volunteer-hours${p}`, { cookie: ck });
  const approve = (tell = false) => call(e, `${APP}/api/volunteer-hours/${WAIT_A}/approve`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ ...ENTRY, tell, signature: SIGN }) });

  it("passes on only what the page needs, as the signed-in person", async () => {
    answer = () => json({ waiting: [{ id: WAIT_A, personId: CONTACT_A, name: "Ann Example", ...ENTRY, sentOn: "2026-12-22", own: false, email: "leak@example.org" }, { id: "bad", personId: CONTACT_B, ...ENTRY }, { id: WAIT_B, personId: CONTACT_B, ...ENTRY, kind: "LEAK" }] });
    const seen = await world();
    const raw = await (await get()).text();
    expect((JSON.parse(raw) as HoursToApprove).waiting).toEqual([{ id: WAIT_A, personId: CONTACT_A, name: "Ann Example", ...ENTRY, sentOn: "2026-12-22", own: false }]);
    expect(raw).not.toMatch(/leak/i);
    expect(seen.map((s) => s.auth)).toEqual(["Bearer a"]);
    answer = (p) => (p === "person" ? json({ personId: CONTACT_A, name: "Ann Example", email: "ann@example.org", approved: [], more: false }) : json({}, 404));
    expect(await (await get(`/person/${CONTACT_A}`)).text()).not.toContain("ann@");
    expect((await get(`/person/${CONTACT_B}`)).status, "an answer about someone else").toBe(502);
  });

  it("Salesforce's no reaches staff, and the log says whose record without the hours", async () => {
    await world();
    for (const [status, code, want] of [[403, "own_record", 403], [403, "forbidden", 403], [400, "not_waiting", 400], [400, "duplicate", 400]] as const) {
      answer = () => json({ error: code }, status);
      const r = await approve();
      expect([r.status, (await r.json<{ error: string }>()).error], code).toEqual([want, code]);
    }
    const rows = await logged();
    expect(rows.map((l) => l.detail)).toEqual(["own_record", "forbidden", "not_waiting", "duplicate"]);
    expect(rows.every((l) => l.outcome === "denied")).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/Wrote posts|2\.5|Marketing/);
  });

  it("the hours stay approved when the email can't go", async () => {
    answer = (p) => (p === "approve" ? json({ personId: CONTACT_A }) : p === "waiting" ? json({ waiting: [], more: false }) : json({ personId: CONTACT_A, name: "Ann Example", email: null, approved: [], more: false }));
    await world();
    expect(await (await approve(true)).json()).toMatchObject({ waiting: [], told: "no_email" });
    const usual = answer;
    answer = (p, b) => (p === "person" ? json({ error: "server_error" }, 500) : usual(p, b));
    expect(await (await approve(true)).json()).toMatchObject({ told: "failed" });
    // Salesforce's reason wins, even beside an address.
    for (const [noMail, told] of [["asked", "asked"], ["record", "record"], ["constructor", "outbox"]]) {
      answer = (p, b) => (p === "person" ? json({ personId: CONTACT_A, name: "Ann Example", email: "ann@example.org", noMail, approved: [], more: false }) : usual(p, b));
      expect(await (await approve(true)).json(), noMail).toMatchObject({ told });
    }
  });

  it("is never something an agent can use", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/volunteer-hours|service.hours|hours-link/i);
  });
});
