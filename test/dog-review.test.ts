// Reviewing one service dog application: health answers only on request, the contact log's rules, and what the activity log keeps.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanHealth, cleanReview } from "../worker/dog-review";
import { cleanK9 } from "../worker/data";
import { agentK9 } from "../worker/agent-tools";
import { countReferences, healthFilesText, referenceText, type DogHealth } from "../src/lib/dog-review";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const PROGRAM = "a3SWK000000TESTAAA", OTHER = "a3SWK000000OTHERAA";
const REF = (n: number) => `a2RWK00000TEST${n}AAA`, DOC = (n: number) => `069WK00000TEST${n}AAA`;
const SECRET = "zz private health answer", NOTE = "Said something in confidence";
const E = () => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

const review = (over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-23T15:00:00Z", id: PROGRAM, ref: "PROG-00001", personId: "003WK000000TESTAAA", name: "Pat Sample", stage: "Application Submitted",
  submittedOn: "2026-12-23", feePaid: true, feeWaived: false, healthAvailable: true, referencesAvailable: true, logAvailable: true, canLog: true,
  sections: [{ title: "Your service", rows: [{ label: "Unit", type: "text", value: "Sample unit" }, { label: "Born", type: "date", value: "1985-04-12" }, { label: "Empty", type: "text", value: " " }] }],
  dogs: [{ name: "Rex", breed: "Lab", age: "4", weight: "60", temperament: null }],
  references: [1, 2, 3].map((n) => ({
    id: REF(n), name: `Ref ${n}`, relationship: "Friend", phone: "555-010-0122", email: "ref@example.com", years: "9", last: "Last week", status: n === 1 ? "Confirmed" : null,
    log: n === 1 ? [{ id: `a1CWK00000TEST1AAA`, on: "2026-12-22", method: "Phone", outcome: "Confirmed", note: NOTE, by: "Pat Staff" }, { id: "bad", on: "x", method: "Fax", outcome: "Confirmed" }] : [],
  })),
  files: [1, 2, 3].map((n) => ({ id: DOC(n), title: `Reference ${n} letter`, type: "pdf", size: 1000 })),
  healthFiles: 2, health: SECRET, signatureIp: "203.0.113.7", ...over,
});

let sent: { url: string; body: unknown }[] = [];
async function signIn(answer: (path: string) => Response) {
  sent = [];
  outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname.includes("/dog-review/")) {
      sent.push({ url: u.pathname + u.search, body: init?.body ? JSON.parse(String(init.body)) : null });
      return answer(u.pathname);
    }
    return json({ error: "unexpected" }, 500);
  });
  const start = await call(E(), `${APP}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const logRows = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'k9.%' ORDER BY id").all<Record<string, unknown>>()).results;
const get = (ck: string, path: string) => call(E(), `${APP}/api/dog-review/${path}`, { cookie: ck });
const post = (ck: string, ref: string, b: unknown, write = true) => call(E(), `${APP}/api/dog-review/references/${ref}/contacts`, { cookie: ck, write, method: "POST", body: JSON.stringify(b) });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const entry = (over: Record<string, unknown> = {}) => ({ on: today(), method: "Phone", outcome: "No answer", note: "", ...over });

afterEach(async () => { vi.restoreAllMocks(); await env.DB.prepare("DELETE FROM audit_log").run(); });

describe("application review: re-shaping Salesforce's answer", () => {
  it("keeps only the known fields", () => {
    const d = cleanReview(review(), SF), t = JSON.stringify(d);
    expect(t).not.toContain(SECRET);
    expect(t).not.toContain("203.0.113.7");
    expect(d.sections).toEqual([{ title: "Your service", rows: [{ label: "Unit", value: "Sample unit", kind: "text" }, { label: "Born", value: "1985-04-12", kind: "date" }] }]);
    expect(d.references[0].log).toHaveLength(1);
    expect(d.references[1].letter).toMatchObject({ title: "Reference 2 letter", url: `${SF}/lightning/r/ContentDocument/${DOC(2)}/view` });
  });

  it("doesn't guess whose letter it is once a reference is missing", () => {
    const all = review(), d = cleanReview({ ...all, references: all.references.slice(1) }, SF);
    expect(d.references.map((r) => r.letter)).toEqual([null, null]);
    expect(d.files).toHaveLength(3);
  });

  it("shows no status, log or form without access to the log", () => {
    const d = cleanReview(review({ logAvailable: false }), SF);
    expect(d.canLog).toBe(false);
    expect(d.references[0]).toMatchObject({ status: null, log: [] });
    expect(JSON.stringify(d)).not.toContain(NOTE);
  });

  it("words how far contacting references has got", () => {
    const d = cleanReview(review(), SF);
    expect(countReferences(d.references)).toEqual({ total: 3, tried: 1, confirmed: 1, concern: 0 });
    expect(referenceText({ total: 3, tried: 1, confirmed: 1, concern: 0 })).toBe("1 of 3 confirmed");
    expect(referenceText({ total: 3, tried: 0, confirmed: 0, concern: 0 })).toBe("Not contacted yet");
    expect(referenceText(null)).toBe("–");
  });

  it("puts the counts on the board, and never in what an agent gets", () => {
    const board = (references: unknown) => cleanK9({ available: true, open: [{ id: PROGRAM, name: "Pat", stage: "Interview", references }] });
    expect(board({ total: 3, tried: 2, confirmed: 1, concern: 1 }).open[0].references).toEqual({ total: 3, tried: 2, confirmed: 1, concern: 1 });
    expect(board(null).open[0].references).toBeNull();
    expect(JSON.stringify(agentK9(board({ total: 3, tried: 2, confirmed: 1, concern: 1 })))).not.toMatch(/references|concern|tried/);
  });
});

describe("application review: routes", () => {
  it("needs a sign-in", async () => {
    expect((await call(E(), `${APP}/api/dog-review/${PROGRAM}`)).status).toBe(401);
    expect((await call(E(), `${APP}/api/dog-review/${PROGRAM}/health`)).status).toBe(401);
    expect((await call(E(), `${APP}/api/dog-review/references/${REF(1)}/contacts`, { method: "POST", write: true, body: "{}" })).status).toBe(401);
  });

  it("opens an application without its health answers, and logs that it was opened", async () => {
    const ck = await signIn(() => json(review()));
    const r = await get(ck, PROGRAM);
    expect(r.status).toBe(200);
    expect(await r.text()).not.toContain(SECRET);
    expect(sent.map((s) => s.url)).toEqual([`/services/apexrest/wcfapp/v1/dog-review/one?id=${PROGRAM}`]);
    expect(await logRows()).toEqual([{ action: "k9.review", record_id: PROGRAM, outcome: "ok", detail: null }]);
  });

  it("logs each opening of the health answers, without the answers", async () => {
    const ck = await signIn(() => json({ id: PROGRAM, sections: [{ title: "Your health", rows: [{ label: "Disability", type: "long", value: SECRET }] }] }));
    const r = await get(ck, `${PROGRAM}/health`);
    expect((await r.json<ReturnType<typeof cleanHealth>>()).sections[0].rows[0].value).toBe(SECRET);
    expect(await logRows()).toEqual([{ action: "k9.health", record_id: PROGRAM, outcome: "ok", detail: null }]);
  });

  it("keeps the two health files with the health answers, and logs each time one is opened", async () => {
    const LETTER = DOC(8), files = [{ id: LETTER, title: "Provider's Letter", type: "pdf", size: 72_000 }];
    let may = true;
    const ck = await signIn((p) => {
      if (p.endsWith("/one")) return json(review());
      if (!may) return json({ error: "no_health_access" }, 403);
      return json(p.endsWith("/health-file") ? { id: PROGRAM, file: LETTER } : { id: PROGRAM, sections: [], files });
    });
    // The page says only that they are there.
    expect(await (await get(ck, PROGRAM)).json()).toMatchObject({ healthFiles: 2, files: [{ title: "Reference 1 letter" }, { title: "Reference 2 letter" }, { title: "Reference 3 letter" }] });
    // With the answers, their links go to the app and not straight to Salesforce, where nothing would be logged.
    const h = await (await get(ck, `${PROGRAM}/health`)).json<DogHealth>();
    expect(h.files).toEqual([{ id: LETTER, title: "Provider's Letter", type: "PDF", size: 72_000, url: `/api/dog-review/${PROGRAM}/health-file/${LETTER}` }]);
    expect(JSON.stringify(h)).not.toContain("salesforce.com");
    const r = await call(E(), `${APP}${h.files[0].url}`, { cookie: ck });
    expect([r.status, r.headers.get("location")]).toEqual([302, `${SF}/lightning/r/ContentDocument/${LETTER}/view`]);
    expect(sent.at(-1)!.url).toBe(`/services/apexrest/wcfapp/v1/dog-review/health-file?id=${PROGRAM}&file=${LETTER}`);
    may = false;
    const no = await get(ck, `${PROGRAM}/health-file/${LETTER}`);
    expect([no.status, no.headers.get("location"), await no.json()]).toEqual([403, null, { error: "no_health_access" }]);
    expect((await get(ck, `${PROGRAM}/health-file/${PROGRAM}`)).status).toBe(400);
    // Which file, and its name, stay out of the log.
    expect((await logRows()).map((x) => [x.action, x.record_id, x.outcome, x.detail])).toEqual([["k9.review", PROGRAM, "ok", null], ["k9.health", PROGRAM, "ok", null],
      ["k9.health", PROGRAM, "ok", "file"], ["k9.health", PROGRAM, "denied", "no_health_access"]]);
  });

  it("refuses to send anyone on to a file Salesforce didn't answer for", async () => {
    const ck = await signIn(() => json({ id: PROGRAM, file: DOC(9) }));
    expect((await get(ck, `${PROGRAM}/health-file/${DOC(8)}`)).status).toBe(502);
  });

  it("says where the health files are, to a reviewer and to everyone else", () => {
    expect(healthFilesText(0, true)).toBeNull();
    expect(healthFilesText(2, true)).toBe("Two more files are with the health answers, at the end of this page.");
    expect(healthFilesText(2, false)).toBe("Two more files are with the health answers, which only the people who review applications can open.");
    expect(healthFilesText(1, false)).toBe("One more file is with the health answers, which only the people who review applications can open.");
  });

  it("says plainly when health answers aren't theirs to see, or the application is their own", async () => {
    let ck = await signIn(() => json({ error: "no_health_access" }, 403));
    let r = await get(ck, `${PROGRAM}/health`);
    expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([403, "no_health_access"]);
    vi.restoreAllMocks();
    ck = await signIn(() => json({ error: "own_record" }, 403));
    r = await get(ck, `${PROGRAM}/health`);
    expect((await r.json<{ error: string }>()).error).toBe("own_record");
    expect((await logRows()).map((x) => [x.outcome, x.detail])).toEqual([["denied", "no_health_access"], ["denied", "own_record"]]);
  });

  it("refuses an answer about another application", async () => {
    const ck = await signIn((p) => json(p.endsWith("/health") ? { id: OTHER, sections: [{ title: "x", rows: [{ label: "x", value: SECRET }] }] } : review({ id: OTHER })));
    for (const path of [PROGRAM, `${PROGRAM}/health`]) {
      const r = await get(ck, path);
      expect(r.status).toBe(502);
      expect(await r.text()).not.toContain(SECRET);
    }
    expect((await get(ck, "not-an-id")).status).toBe(400);
  });

  it("records a contact, and keeps the note and outcome out of the activity log", async () => {
    const ck = await signIn(() => json(review()));
    const r = await post(ck, REF(1), entry({ outcome: "Concern to discuss", note: ` ${NOTE} ` }));
    expect(r.status).toBe(200);
    expect(sent[0]).toEqual({ url: "/services/apexrest/wcfapp/v1/dog-review/contact", body: { referenceId: REF(1), on: today(), method: "Phone", outcome: "Concern to discuss", note: NOTE } });
    expect(await logRows()).toEqual([{ action: "k9.reference", record_id: REF(1), outcome: "ok", detail: null }]);
  });

  it("refuses what doesn't fit before Salesforce is asked", async () => {
    const ck = await signIn(() => json(review()));
    const code = async (b: unknown, write = true) => { const r = await post(ck, REF(1), b, write); return [r.status, (await r.json<{ error: string }>()).error]; };
    expect(await code(entry({ on: "2099-01-01" }))).toEqual([400, "bad_contact_day"]);
    expect(await code(entry({ on: "2020-01-01" }))).toEqual([400, "bad_contact_day"]);
    expect(await code(entry({ on: "2026-02-31" }))).toEqual([400, "bad_contact_day"]);
    expect(await code(entry({ method: "Fax" }))).toEqual([400, "bad_request"]);
    expect(await code(entry({ outcome: "Fine" }))).toEqual([400, "bad_request"]);
    expect(await code(entry({ outcome: "Concern to discuss", note: "  " }))).toEqual([400, "note_needed"]);
    expect(await code(entry({ note: "x".repeat(1001) }))).toEqual([400, "note_too_long"]);
    expect(await code({ ...entry(), referenceId: REF(2) })).toEqual([400, "bad_request"]);
    expect((await code(entry(), false))[0]).toBe(403);
    expect(sent).toEqual([]);
  });

  it("works with sample data on localhost", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const ck = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const d = await (await call(e, `${LOCAL}/api/dog-review/a0ZSAMPLE000002`, { cookie: ck })).json<ReturnType<typeof cleanReview>>();
    expect(d.references.map((r) => r.status)).toEqual([null, null, null]);
    const r = await call(e, `${LOCAL}/api/dog-review/references/${d.references[0].id}/contacts`, { cookie: ck, write: true, method: "POST", body: JSON.stringify(entry({ outcome: "Confirmed" })) });
    expect((await r.json<ReturnType<typeof cleanReview>>()).references[0].status).toBe("Confirmed");
  });
});
