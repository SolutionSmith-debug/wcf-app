// The service dog application: the shared answer rules, saving, uploads, the fee and sending.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanAnswers, fileType, finalAnswers, problemWith, problems, shows } from "../src/lib/form";
import { createInvite } from "../worker/member-store";
import { forgetForm } from "../worker/application-data";
import { settlePayments } from "../worker/application";
import { readOutbox } from "../worker/mail";
import { call, makeEnv } from "./helpers";
import { DRAFT_ID, FORM, FakeSalesforce, FakeStripe, GOOD, JPG, PDF, SF } from "./application-helpers";
import { APP, Browser, CONTACT_A, GOOD_PHOTO, GOOD_PW, json, outside } from "./member-helpers";
import type { Env } from "../worker/types";

const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret", STRIPE_KEY: "sk_test_unit", MEMBER_APPLY: "1" });
const P = "/api/member/application";
let sf: FakeSalesforce, st: FakeStripe;

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  sf = new FakeSalesforce(); st = new FakeStripe();
  forgetForm();
  outside((u, init) => sf.answer(u, init) ?? st.answer(u, init));
});
afterEach(() => vi.restoreAllMocks());

async function member(over: Partial<Env> = {}): Promise<Browser> {
  const b = new Browser({ ...e, ...over });
  const code = await createInvite(e, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
  expect((await b.post("/api/member/join", { email: "ann@example.org", code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  return b;
}
const cookie = (b: Browser) => [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ");
const upload = async (b: Browser, slot: string, data: Uint8Array, length = data.byteLength) => {
  const r = await call(e, `${APP}${P}/file/${slot}`, { method: "POST", write: true, cookie: cookie(b), body: data, headers: { "content-type": "application/octet-stream", "Content-Length": String(length) } });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
};
/** A finished draft, ready to send. */
const ready = (answers: Record<string, unknown> = GOOD) => Object.assign(sf.of(CONTACT_A), { status: "draft", answers, files: [{ slot: "dd214", size: 9, type: "pdf" }] });

describe("switched off", () => {
  it("is closed, and says so, until MEMBER_APPLY is \"1\" on that deployment", async () => {
    const b = await member({ MEMBER_APPLY: undefined });
    expect(await (await b.go("/api/member/session")).json()).toMatchObject({ applyOpen: false });
    const shut = { status: 503, body: { error: "not_connected" } };
    expect([(await b.go(P)).status]).toEqual([503]);
    for (const p of ["save", "file/dd214", "file/dd214/remove", "discard", "waiver", "submit", "finish", "unlock"]) expect(await b.post(`${P}/${p}`, { answers: GOOD }), p).toEqual(shut);
    ready();
    await settlePayments({ ...e, MEMBER_APPLY: undefined });
    expect(sf.calls).toHaveLength(0);
  });
});

describe("the answer rules", () => {
  const none = new Set<string>(), today = "2026-12-21";
  it("keeps only answers to questions on the form, in the right shape", () => {
    expect(cleanAnswers(FORM, { name: "  A very long name", pets: "Maybe", tasks: ["y", "z"], certify: "yes", dd214: "x", evil: 1, _sign: {}, weight: "12\u0000", dogs: [{ name: "Rex", x: "y" }, {}, { name: "Third" }] }))
      .toEqual({ name: "  A very l", tasks: ["y"], weight: "12 ", dogs: [{ name: "Rex" }, {}] });
    expect(cleanAnswers(FORM, null)).toEqual({});
    expect(cleanAnswers(FORM, Object.create({ name: "inherited" }))).toEqual({});
  });
  it("a hidden question hides what hangs on it, is not required, and is not sent", () => {
    const why = FORM.sections[0].items.find((i) => i.type !== "note" && i.key === "why")!;
    const hidden = { pets: "No", bites: "Yes", why: "old answer" };
    expect(shows(FORM, why, { pets: "Yes", bites: "Yes" })).toBe(true);
    expect(shows(FORM, why, hidden)).toBe(false);
    expect(finalAnswers(FORM, { ...GOOD, ...hidden })).toEqual(GOOD);
    expect(problems(FORM, { ...GOOD, pets: "Yes", bites: "Yes" }, new Set(["dd214"]), today).map((p) => p.key)).toEqual(["why"]);
  });
  it("finds what is missing or wrong", () => {
    const left = problems(FORM, { ...GOOD, dob: "2027-01-01", weight: "601", pets: "Yes", dogs: [{ name: " " }] }, none, today).map((p) => p.key);
    expect(left).toEqual(["dogs.0.name", "dob", "weight", "dd214"]);
    expect(problems(FORM, { ...GOOD, dob: "2026-02-30" }, new Set(["dd214"]), today).map((p) => p.key)).toEqual(["dob"]);
    expect(problems(FORM, GOOD, new Set(["dd214"]), today)).toEqual([]);
  });
  it("refuses an email address Salesforce would refuse, before any fee is paid", () => {
    // Salesforce checks an email field when the application is created, which is after the card was charged.
    const q = { type: "email" as const, key: "relativeEmail", label: "Email" };
    for (const ok of ["name@example.com", "First.Last+dog@mail.example.org", "o'brien_1@example-two.co"]) expect(problemWith(q, ok, today), ok).toBeNull();
    for (const bad of ["name@example.com,", "name@example.com.", "<name@example.com>", "name@example..com", "name@exam_ple.com", "jos\u00e9@example.com", ".name@example.com", "na..me@example.com", "name@-example.com", "name@example.c0m;"])
      expect(problemWith(q, bad, today) ?? "accepted", bad).toMatch(/full email address/);
  });
  it("knows a file by its contents", () => {
    const zip = (s: string) => new Uint8Array([0x50, 0x4b, 3, 4, ...new TextEncoder().encode(s)]);
    expect([PDF, JPG, zip("word/document.xml"), zip("xl/workbook.xml"), zip("word/document.xml vbaProject.bin"), new TextEncoder().encode("<html>")].map(fileType)).toEqual(["pdf", "jpg", "docx", null, null, null]);
  });
});

describe("filling it in", () => {
  it("opens with the questions and that person's draft, and nothing staff wrote", async () => {
    ready();
    const b = await member();
    expect(await (await b.go("/api/member/session")).json()).toMatchObject({ applyOpen: true });
    const r = await (await b.go(P)).json<Record<string, unknown>>();
    expect(r).toMatchObject({ status: "draft", answers: GOOD, canPay: true, form: { version: "t1" }, files: [{ slot: "dd214", size: 9, type: "pdf" }], me: { lastName: "Example", phone: "" } });
    expect(JSON.stringify(r)).not.toMatch(/leak|a0XWK|_sign|003WK0000000AAAAAA"?,"?contactId/);
  });
  it("says so when WCF needs a new one from someone who applied on an old form", async () => {
    const b = await member();
    expect((await (await b.go(P)).json<Record<string, unknown>>()).again).toBe(false);
    sf.of(CONTACT_A).again = true;
    expect(await (await b.go(P)).json()).toMatchObject({ status: "none", again: true, sentOn: null });
  });
  it("saves cleaned answers", async () => {
    const b = await member();
    expect(await b.post(`${P}/save`, { answers: { name: "Ann", evil: "x" } })).toEqual({ status: 200, body: { savedOn: "2026-12-21T20:00:00Z", rev: "page.1" } });
    expect(sf.calls.at(-1)).toMatchObject({ op: "save", contact: CONTACT_A, body: { answers: { name: "Ann" } } });
    for (const bad of [{}, { answers: null }, { answers: [] }, { answers: "x" }]) expect((await b.post(`${P}/save`, bad)).status).toBe(400);
  });
  it("takes the kinds of file each question asks for, by their contents", async () => {
    const b = await member();
    expect((await upload(b, "dd214", PDF)).body).toMatchObject({ files: [{ slot: "dd214", type: "pdf" }] });
    expect(await upload(b, "photo", PDF)).toEqual({ status: 400, body: { error: "file_type" } });
    expect(await upload(b, "dd214", new TextEncoder().encode("MZ program"))).toEqual({ status: 400, body: { error: "file_type" } });
    expect((await upload(b, "name", PDF)).status).toBe(404);
    expect((await upload(b, "nothing", PDF)).status).toBe(404);
    expect((await upload(b, "dd214", PDF, 5_000_000)).status).toBe(413);
    expect(sf.calls.filter((x) => x.op === "file")).toHaveLength(1);
    expect((await b.post(`${P}/file/dd214/remove`)).body).toMatchObject({ files: [] });
  });
  it("needs the app's own header on every write", async () => {
    const b = await member();
    for (const p of ["save", "file/dd214", "file/dd214/remove", "discard", "waiver", "submit", "finish", "unlock"]) expect((await b.go(`${P}/${p}`, { method: "POST", body: {}, write: false })).status, p).toBe(403);
    expect(sf.calls).toHaveLength(0);
  });
  it("checks a waiver code", async () => {
    const b = await member();
    sf.waiver = "used";
    expect((await b.post(`${P}/waiver`, { code: " ABC " })).body).toEqual({ waiver: "used" });
    expect(sf.calls.at(-1)?.body).toMatchObject({ code: "ABC" });
    expect((await b.post(`${P}/waiver`, { code: "x".repeat(33) })).status).toBe(400);
  });
});

describe("the same application in two windows", () => {
  const ONE = "11111111-aaaa-4aaa-8aaa-111111111111", TWO = "22222222-bbbb-4bbb-8bbb-222222222222";
  const changed = { status: 409, body: { error: "changed" } };
  it("the newest saved copy wins, and the older window saves nothing until it is loaded again", async () => {
    const b = await member();
    ready();
    const save = (tab: string, seen: unknown, name: string) => b.post(`${P}/save`, { tab, seen, answers: { ...GOOD, name } });
    const start = (await (await b.go(P)).json<{ rev: string | null }>()).rev;
    const first = await save(ONE, start, "First");
    expect(first).toMatchObject({ status: 200, body: { rev: `${ONE}.1` } });
    // Opened before that save: it is the older one now, whatever it does.
    expect(await save(TWO, start, "Old")).toEqual(changed);
    for (const p of ["file/dd214/remove", "discard", "submit"]) expect(await b.post(`${P}/${p}`, { tab: TWO, seen: start }), p).toEqual(changed);
    const put = await call(e, `${APP}${P}/file/dd214`, { method: "POST", write: true, cookie: cookie(b), body: PDF, headers: { "content-type": "application/octet-stream", "Content-Length": String(PDF.byteLength), "X-WCF-Window": TWO, "X-WCF-Seen": "" } });
    expect([put.status, await put.json()]).toEqual([409, { error: "changed" }]);
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "draft", answers: { name: "First" }, files: [{ slot: "dd214" }] });
    expect(sf.calls.some((x) => x.op === "try" || x.op === "pay")).toBe(false);
    expect(st.seen).toHaveLength(0);
    // Loaded again, it is the newest, and the first one is the older.
    const now = (await (await b.go(P)).json<{ rev: string }>()).rev;
    expect(await save(TWO, now, "Second")).toMatchObject({ status: 200 });
    expect(await save(ONE, first.body.rev, "Late")).toEqual(changed);
    expect(sf.of(CONTACT_A).answers).toMatchObject({ name: "Second" });
  });
  it("a window whose last answer was lost carries on: the newest copy is its own", async () => {
    const b = await member();
    ready();
    for (const name of ["One", "Two"]) expect((await b.post(`${P}/save`, { tab: ONE, seen: null, answers: { ...GOOD, name } })).status).toBe(200);
    expect((await b.post(`${P}/submit`, { tab: ONE, seen: null })).body).toMatchObject({ status: "paying" });
  });
  it("a copy saved while the application is being signed isn't lost under it", async () => {
    const b = await member();
    ready();
    vi.restoreAllMocks();
    outside((u, init) => {
      if (u.pathname.endsWith("/try")) Object.assign(sf.of(CONTACT_A), { rev: `${TWO}.9`, answers: { ...GOOD, name: "Newer" } });
      return sf.answer(u, init) ?? st.answer(u, init);
    });
    expect(await b.post(`${P}/submit`, { tab: ONE, seen: null })).toEqual(changed);
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "draft", answers: { name: "Newer" } });
  });
});

describe("sending it", () => {
  it("says what is missing and sends nothing", async () => {
    const b = await member();
    ready({ name: "Ann" });
    const r = await b.post(`${P}/submit`);
    expect(r.status).toBe(400);
    expect((r.body.problems as { key: string }[]).map((p) => p.key)).toEqual(["pets", "certify", "signedName"]);
    expect(st.seen).toHaveLength(0);
    expect(sf.calls.some((x) => x.op === "submit" || x.op === "pay")).toBe(false);
  });
  it("with a waiver code goes in at once, signed, with only the files that belong", async () => {
    const b = await member();
    ready({ ...GOOD, waiverCode: "FREE", bites: "Yes" }).files.push({ slot: "petFile", size: 5, type: "pdf" });
    expect((await b.post(`${P}/submit`, { answers: { name: "Forged" }, files: ["petFile"], ip: "1.1.1.1" })).body).toMatchObject({ status: "submitted", answers: {} });
    expect(sf.of(CONTACT_A).sent).toEqual({ contact: CONTACT_A, answers: { ...GOOD, waiverCode: "FREE" }, files: ["dd214"], ip: "203.0.113.7", rev: null });
    expect(st.seen).toHaveLength(0);
  });
  it("with a refused code stays a draft", async () => {
    const b = await member();
    ready({ ...GOOD, waiverCode: "NOPE" });
    sf.waiver = "invalid";
    expect(await b.post(`${P}/submit`)).toEqual({ status: 409, body: { error: "waiver_refused" } });
    expect(sf.of(CONTACT_A).status).toBe("draft");
  });
  it("without one, pays first: the right amount, and nothing about the person", async () => {
    const b = await member();
    ready({ ...GOOD, coverFee: true });
    const r = await b.post(`${P}/submit`);
    expect(r.body).toEqual({ status: "paying", url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//) });
    const [made] = st.seen;
    expect(Object.fromEntries(made.form!)).toEqual({
      mode: "payment", submit_type: "pay", client_reference_id: DRAFT_ID, "payment_intent_data[metadata][app_draft]": DRAFT_ID,
      success_url: `${APP}/member/apply?pay=back`, cancel_url: `${APP}/member/apply?pay=stopped`,
      // Cards only, phone wallets included: a bank payment could come good days later, or not at all.
      "allowed_payment_method_types[0]": "card", "wallet_options[link][display]": "never",
      "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": "35000", "line_items[0][price_data][product_data][name]": "Test fee",
      "line_items[1][quantity]": "1", "line_items[1][price_data][currency]": "usd", "line_items[1][price_data][unit_amount]": "1079", "line_items[1][price_data][product_data][name]": "Test card fee",
    });
    expect(made.key).toContain(DRAFT_ID);
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "paying", ref: "cs_test_000000000001" });
    // Not paid yet: nothing goes in, and the card page can be opened again.
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "paying", pay: "open", url: r.body.url, answers: {} });
    expect((await b.post(`${P}/save`, { answers: GOOD })).body).toEqual({ error: "paying" });
    expect((await b.post(`${P}/submit`)).body).toEqual({ error: "paying" });
    st.pay("cs_test_000000000001");
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "submitted", pay: "sent", url: null });
    expect(sf.of(CONTACT_A).sent).toEqual({ contact: CONTACT_A, payment: { ref: "cs_test_000000000001", cents: 36079, charge: "ch_1", email: "payer@example.org" } });
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "submitted", pay: "sent" });
    const log = JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results);
    expect(log).toContain("sent, fee paid");
    expect(log).not.toMatch(/Ann|example\.org|cs_test|ch_1/);
  });
  it.each([["nothing", { amount_total: 0 }], ["a live charge", { livemode: true }], ["someone else's draft", { client_reference_id: "a0XWK0000000OTHER1" }], ["another currency", { currency: "cad" }]])(
    "does not send it on a payment for %s", async (_n, over) => {
      const b = await member();
      ready();
      await b.post(`${P}/submit`);
      st.pay("cs_test_000000000001", over);
      expect(await b.post(`${P}/finish`)).toMatchObject({ status: 200, body: { status: "paying", pay: "stuck", listed: true } });
      expect(sf.of(CONTACT_A).why).toBe("The payment doesn't match the application");
      expect(sf.calls.some((x) => x.op === "submit")).toBe(false);
    });
  it("the fee changes while someone pays: what they were shown and paid is recorded, and the next person pays the new one", async () => {
    const b = await member();
    ready({ ...GOOD, coverFee: true });
    await b.post(`${P}/submit`);
    const was = { ...FORM.fee };
    try {
      Object.assign(FORM.fee, { cents: 40000, coverCents: 1229 });
      forgetForm();
      // Not paid yet: the page names what the card page asks, not the new fee.
      expect((await b.post(`${P}/finish`)).body).toMatchObject({ pay: "open", cents: 36079 });
      st.pay("cs_test_000000000001");
      expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "submitted", pay: "sent" });
      expect(sf.of(CONTACT_A).sent).toMatchObject({ payment: { cents: 36079 } });
      ready();
      await b.post(`${P}/submit`);
      expect(st.sessions.get("cs_test_000000000002")).toMatchObject({ amount_total: 40000 });
      // Never the same press as at the old price: Stripe refuses one key for two amounts.
      const keys = st.seen.filter((x) => x.form && x.key).map((x) => x.key!);
      expect(keys.map((k) => k.split("-").at(-1))).toEqual(["36079", "40000"]);
    } finally {
      Object.assign(FORM.fee, was);
      forgetForm();
    }
  });
  it("shows what Salesforce would refuse before the card page, and names the question", async () => {
    const b = await member();
    ready({ ...GOOD, pets: "Yes", dogs: [{ name: "Rex" }, { name: "Max" }] });
    sf.refuses = { error: "cant_save", questions: ["name", "dogs.1.name", "why", "somethingElse"], why: "Invalid email address: Test Field" };
    const r = await b.post(`${P}/submit`);
    expect(r.status).toBe(409);
    // "why" is hidden for these answers and the last one isn't on the form: neither is named.
    expect(r.body).toEqual({ error: "cant_save", problems: [{ section: "a", key: "name", label: "Name", text: expect.any(String) }, { section: "a", key: "dogs.1.name", label: "Dog 2: Name", text: expect.any(String) }] });
    expect(st.seen).toHaveLength(0);
    expect(sf.of(CONTACT_A).status).toBe("draft");
    expect(sf.calls.filter((x) => ["try", "pay"].includes(x.op))).toEqual([{ op: "try", contact: CONTACT_A, body: { contact: CONTACT_A, answers: { ...GOOD, pets: "Yes", dogs: [{ name: "Rex" }, { name: "Max" }] }, files: ["dd214"], ip: "203.0.113.7", rev: null } }]);
    // With a waiver code it is refused the same way.
    ready({ ...GOOD, waiverCode: "FREE" });
    expect(await b.post(`${P}/submit`)).toMatchObject({ status: 409, body: { error: "cant_save", problems: [{ key: "name" }] } });
    // Fixed: the card page opens.
    sf.refuses = null;
    ready();
    expect((await b.post(`${P}/submit`)).body).toMatchObject({ status: "paying" });
  });
  it("with a fee code and refused over no question: they are told, it is logged, and staff get one email that names nobody", async () => {
    const mails = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox WHERE kind = 'refused-application'").first<{ n: number }>())!.n;
    const staff = { ...e, STAFF_ALERT_TO: "admin@example.org" };
    const b = await member();
    ready({ ...GOOD, waiverCode: "FREE" });
    sf.refuses = { error: "cant_save", questions: ["somethingElse"], why: "Test trigger: no access to Test Object" };
    expect(await b.post(`${P}/submit`)).toEqual({ status: 409, body: { error: "cant_save", problems: [], listed: true } });
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "draft", why: "Test trigger: no access to Test Object" });
    // Still theirs to change and send.
    expect((await b.go(P).then((r) => r.json<{ status: string; answers: unknown }>()))).toMatchObject({ status: "draft", answers: { name: "Ann" } });
    sf.of(CONTACT_A).stuck = new Date(Date.now() - 12 * 60_000).toISOString();
    await settlePayments(staff);
    await settlePayments(staff);
    expect(await mails()).toBe(1);
    const held = (await readOutbox(staff)).find((m) => m.subject.includes("couldn't be sent"))!;
    expect(held).toMatchObject({ to: "admin@example.org", subject: "WCF app: a service dog application couldn't be sent" });
    expect(held.text).toContain("No fee was taken");
    expect(held.text).not.toMatch(/Ann|003WK|FREE|Test trigger|Test Object/);
    const log = JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results);
    expect(log.match(/sent with a fee code, but it would not save/g)).toHaveLength(1);
    expect(log).not.toMatch(/Test trigger|FREE/);
    // Put right: it goes in, and it is off the list.
    sf.refuses = null;
    expect((await b.post(`${P}/submit`)).body).toMatchObject({ status: "submitted" });
    expect(sf.of(CONTACT_A).stuck).toBeNull();
  });
  it("refused over no question before the card page: nothing is charged, and staff hear of it the same way", async () => {
    const b = await member();
    ready();
    sf.refuses = { error: "cant_save", questions: [], why: "Test refusal" };
    expect(await b.post(`${P}/submit`)).toEqual({ status: 409, body: { error: "cant_save", problems: [], listed: true } });
    expect(st.seen).toHaveLength(0);
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "draft", why: "Test refusal" });
    // When it can't be put on staff's list, they aren't told it was.
    vi.restoreAllMocks();
    outside((u, init) => (u.pathname.endsWith("/refused") ? json({ error: "server_error" }, 500) : sf.answer(u, init) ?? st.answer(u, init)));
    expect(await b.post(`${P}/submit`)).toEqual({ status: 409, body: { error: "cant_save", problems: [] } });
  });
  it("a trial Salesforce doesn't answer opens no card page either", async () => {
    const b = await member();
    ready();
    vi.restoreAllMocks();
    outside((u, init) => (u.pathname.endsWith("/try") ? json({ error: "server_error" }, 500) : sf.answer(u, init) ?? st.answer(u, init)));
    expect(await b.post(`${P}/submit`)).toEqual({ status: 502, body: { error: "salesforce_unavailable" } });
    expect(st.seen).toHaveLength(0);
  });
  it("paid and it won't save: they are told, staff get one email that names nobody, and it goes in once it can", async () => {
    const mails = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox WHERE kind = 'paid-application'").first<{ n: number }>())!.n;
    const staff = { ...e, STAFF_ALERT_TO: "admin@example.org" };
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    st.pay("cs_test_000000000001");
    Object.assign(sf, { refuses: { error: "cant_save", questions: ["name"], why: "Invalid email address: Test Field" }, refusesTrial: false });
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "paying", pay: "stuck", listed: true, answers: {} });
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "paying", why: "Invalid email address: Test Field" });
    // Just now: the next round may still put it right.
    await settlePayments(staff);
    expect(await mails()).toBe(0);
    sf.of(CONTACT_A).stuck = new Date(Date.now() - 12 * 60_000).toISOString();
    await settlePayments(staff);
    await settlePayments(staff);
    expect(await mails()).toBe(1);
    const held = (await readOutbox(staff)).find((m) => m.subject.includes("paid application"))!;
    expect(held).toMatchObject({ to: "admin@example.org", subject: "WCF app: a paid application hasn't saved" });
    expect(held.text).toContain(`${APP}/work`);
    expect(held.text).not.toMatch(/Ann|003WK|cs_test|350|Invalid email|Test Field/);
    // Someone else's, later, is a new email.
    Object.assign(sf.of("003WK0000000BBBBBB"), { status: "paying", answers: GOOD, ref: "cs_test_000000000099", stuck: new Date(Date.now() - 10 * 60_000).toISOString() });
    await settlePayments(staff);
    expect(await mails()).toBe(2);
    sf.refuses = null;
    await settlePayments(staff);
    expect(sf.of(CONTACT_A)).toMatchObject({ status: "submitted", stuck: null });
    expect(await mails()).toBe(2);
    const log = JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results);
    expect(log.match(/fee paid, but the application did not save/g)).toHaveLength(1);
    expect(log).not.toMatch(/Invalid email|cs_test|example\.org/);
  });
  it("it went in and only the answer was lost: it reads as sent", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    st.pay("cs_test_000000000001");
    vi.restoreAllMocks();
    outside((u, init) => {
      const r = sf.answer(u, init) ?? st.answer(u, init);
      return u.pathname.endsWith("/submit") ? new Response("late", { status: 504 }) : r;
    });
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "submitted", pay: "sent" });
  });
  it("paid, and Salesforce is down altogether: says it is paid, and doesn't claim staff know", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    st.pay("cs_test_000000000001");
    vi.restoreAllMocks();
    outside((u, init) => (/\/(submit|stuck)$/.test(u.pathname) ? new Response("no", { status: 503 }) : sf.answer(u, init) ?? st.answer(u, init)));
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ status: "paying", pay: "stuck", listed: false });
  });
  it("leaves off a payer's address Salesforce wouldn't take, rather than lose the application over it", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    st.pay("cs_test_000000000001", { customer_details: { email: "jos\u00e9@example.org" } });
    expect((await b.post(`${P}/finish`)).body).toMatchObject({ pay: "sent" });
    expect(sf.of(CONTACT_A).sent).toMatchObject({ payment: { email: null } });
  });
  it("going back to change something closes the card page first", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    expect((await b.post(`${P}/unlock`)).body).toMatchObject({ status: "draft", pay: "closed", answers: GOOD });
    expect(st.sessions.get("cs_test_000000000001")).toMatchObject({ status: "expired" });
  });
  it("if it was paid after all, it goes in instead of opening again", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    st.pay("cs_test_000000000001");
    expect((await b.post(`${P}/unlock`)).body).toMatchObject({ status: "submitted", pay: "sent" });
  });
  it("someone who paid and never came back is still sent, by the timer", async () => {
    const b = await member();
    ready();
    await b.post(`${P}/submit`);
    await settlePayments(e);
    expect(sf.of(CONTACT_A).status).toBe("paying");
    st.pay("cs_test_000000000001");
    await settlePayments({ ...e, STRIPE_KEY: undefined });
    expect(sf.of(CONTACT_A).status).toBe("paying");
    await settlePayments(e);
    expect(sf.of(CONTACT_A).status).toBe("submitted");
  });
  it.each([["no key", undefined], ["a live key where live charges are off", "sk_live_unit"]])("takes no payment with %s", async (_n, STRIPE_KEY) => {
    const b = await member({ STRIPE_KEY });
    ready();
    expect(await (await b.go(P)).json()).toMatchObject({ canPay: false });
    expect(await b.post(`${P}/submit`)).toEqual({ status: 503, body: { error: "pay_off" } });
    expect(st.seen).toHaveLength(0);
    expect(sf.of(CONTACT_A).status).toBe("draft");
  });
  it("says so plainly when Salesforce or Stripe is down", async () => {
    const b = await member();
    ready();
    vi.restoreAllMocks();
    outside((u, init) => (u.hostname === "api.stripe.com" ? new Response("no", { status: 500 }) : sf.answer(u, init)));
    expect(await b.post(`${P}/submit`)).toEqual({ status: 502, body: { error: "pay_unavailable" } });
    expect(sf.of(CONTACT_A).status).toBe("draft");
    vi.restoreAllMocks();
    outside(() => new Response("no", { status: 500 }));
    expect((await b.go(P)).status).toBe(502);
  });
});
