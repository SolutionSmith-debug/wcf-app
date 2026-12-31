// Giving histories and donor thank-yous: only what WCF is sure is a gift, the three groups kept apart in the PDF, every
// answer shaped field by field, every write bounds-checked, and nothing about a donor in the activity log.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv, pdfWords } from "./helpers";
import { json, outside } from "./member-helpers";
import { FLORIDA, NOT_A_RECEIPT, NO_GOODS, TAX, THANKS_SUBJECT, TOKEN_ITEM, givingYear, givingYears, ruleWhen } from "../src/lib/giving";
import { checkAdd, checkAnswer, checkFind, checkNote, checkRule, checkSample, checkSaved, checkStep, cleanDonor, cleanDonors, cleanFound, cleanRules, cleanSaved, cleanThanks, givingFile, pdfYear, shapeHistory } from "../worker/giving";
import { givingPdf } from "../worker/giving-pdf";
import { resetGivingMock } from "../worker/giving-mock";
import type { DevelopmentOverview } from "../src/lib/development";
import type { DonorData, DonorsData, FoundDonors, RulesData, SavedData, ThanksData } from "../src/lib/giving";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const DONOR = "003WK0000000AAAAAA", OTHER = "003WK0000000BBBBBB", GIFT = "006WK0000000AAAAAA", THANK = "a0XWK0000000AAAAAA", RULE = "a0YWK0000000AAAAAA";

/** Gifts as Salesforce sends them, with things it should never send. */
const sfGifts = [
  { on: "2025-06-11", kind: "Gift", amount: 75, refunded: 0, part: false, value: 0, goods: false, id: GIFT, campaign: "Secret campaign" },
  { on: "2026-03-05", kind: "Major Gift", amount: 60, refunded: 40, part: false, value: 0, goods: false },
  { on: "2026-02-01", kind: "Recurring gift", amount: 25.1, refunded: 0, part: false, value: 0, goods: false },
  { on: "2026-04-01", kind: "Gift", amount: 500, refunded: 0, part: true, value: 120.5, goods: false },
  { on: "2026-05-01", kind: "In-Kind Gift", amount: 900, refunded: 0, part: false, value: 0, goods: true, description: "Two dog crates\u0007" },
  { on: "last week", kind: "Gift", amount: 10 }, { on: "2026-06-01", kind: "Gift", amount: -5 }, { on: "2026-06-01", kind: "Gift", amount: "9" }, "x", null,
];
const sfHistory = { name: "Ann Donor", address: ["1 Ann St", "", 5, "Jupiter, FL 33458"], gifts: sfGifts, email: "leak@example.org" };
const words = (pdf: Uint8Array) => pdfWords(pdf).words;

describe("a year of giving", () => {
  const h = shapeHistory(sfHistory, "2026-12-23");

  it("keeps only real gifts, field by field, and never a record Id or a campaign", () => {
    expect(h.address).toEqual(["1 Ann St", "Jupiter, FL 33458"]);
    expect(h.gifts).toHaveLength(5);
    expect(h.gifts[4]).toEqual({ on: "2026-05-01", kind: "In-Kind Gift", amount: 0, refunded: 0, part: false, value: 0, goods: true, description: "Two dog crates" });
    expect(JSON.stringify(h)).not.toMatch(/Secret|leak|006WK/);
  });

  it("keeps whole gifts, part gifts and goods apart, and leaves the value received out of the total", () => {
    expect(givingYears(h.gifts)).toEqual([2026, 2025]);
    const y = givingYear(h.gifts, 2026);
    expect(y.full.map((g) => g.on)).toEqual(["2026-02-01", "2026-03-05"]);
    expect(y).toMatchObject({ fullTotal: 85.1, partPaid: 500, partValue: 120.5, total: 464.6 });
    expect(y.goods).toHaveLength(1);
    // What the donor got can never be worth more than they paid.
    expect(givingYear(shapeHistory({ gifts: [{ on: "2026-01-01", amount: 50, part: true, value: 80 }] }, "2026-12-23").gifts, 2026).total).toBe(0);
  });

  it("puts all three on the PDF with the figures, and says nothing was given in return only for the whole gifts", () => {
    const t = words(givingPdf(h, 2026));
    for (const s of ["Giving history, 2026", "Ann Donor", "Jupiter, FL 33458", "March 5, 2026", "Major Gift (after $40.00 was returned)", "$85.10", "$500.00", "$120.50", "$379.50", "Two dog crates", NO_GOODS, "January 1 to December 23, 2026", "81-4094917"]) expect(t).toContain(s);
    expect(t).not.toContain("$900"); // WCF never prices donated goods
    expect(t).not.toContain("June 11, 2025");
    expect(t.split(NO_GOODS)).toHaveLength(2);
    // Only part gifts: the "nothing in return" line would be wrong, so it isn't there.
    expect(words(givingPdf({ ...h, gifts: h.gifts.filter((g) => g.part) }, 2026))).not.toContain(NO_GOODS);
    // A year that is over covers all of it.
    expect(words(givingPdf(h, 2025))).toContain("January 1 to December 31, 2025");
  });

  it("runs onto more pages without losing a gift, and copes with names a PDF font can't draw", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ on: `2026-${String((i % 12) + 1).padStart(2, "0")}-10`, kind: "Recurring gift", amount: 10 + i }));
    const pdf = givingPdf(shapeHistory({ name: "Zoë 山田 (Ann) \\ Donor", gifts: many }, "2026-12-23"), 2026);
    const { words: t, pages } = pdfWords(pdf);
    expect(pages).toBeGreaterThan(2);
    for (let i = 0; i < 120; i++) expect(t).toContain(`$${10 + i}.00`);
    expect(t).toContain("$8,340.00");
  });

  it("makes a file only for a year with gifts, and reads the year from the file name alone", () => {
    expect(givingFile(h, 2024)).toBeNull();
    expect(givingFile(h, 2025)!.headers.get("Content-Disposition")).toBe('attachment; filename="WCF-Giving-History-2025.pdf"');
    expect(pdfYear("2026.pdf")).toBe(2026);
    for (const f of ["2026", "1999.pdf", "2026.pdf.exe", "../2026.pdf", "2026.PDF"]) expect(pdfYear(f)).toBeNull();
  });

  it("says the same tax and Florida wording as the emails Salesforce sends", async () => {
    // Apex joins the pieces with + on new lines; put them back together.
    const flat = (s: string) => s.replace(/'\s*\+\s*'/g, "").replace(/\\'/g, "'");
    const thanks = flat((await import("../salesforce/classes/WCF_Thanks.cls?raw")).default);
    const receipt = flat((await import("../salesforce/classes/WCF_DonationReceipt.cls?raw")).default);
    for (const s of [thanks, receipt]) { expect(s).toContain(TAX); expect(s).toContain(FLORIDA); }
  });

  it("describes rules in plain words and has the IRS figures for the year", () => {
    expect(ruleWhen({ when: "One gift", minimum: 250 })).toBe("One gift of $250 or more");
    expect(ruleWhen({ when: "First gift", minimum: 0 })).toBe("First gift");
    expect(ruleWhen({ when: "Year total", minimum: 1000 })).toBe("$1,000 or more in a calendar year");
    expect(TOKEN_ITEM[2026]).toEqual({ cost: 13.9, gift: 69.5 });
  });
});

describe("Salesforce's answers for staff, field by field", () => {
  const rec = { id: GIFT, record: "Ann Donor Gala", donorId: DONOR, donor: "Ann Donor", org: false, on: "2026-03-05", kind: "Gift", amount: 100, refunded: 0, value: 0, goods: false, what: "check", asks: true, answered: false, problem: "weird", notes: "private", email: "leak@example.org" };

  it("keeps the donor list, and shows an unanswered payment as unanswered", () => {
    const d = cleanDonors({ donors: [{ id: DONOR, name: "Ann", total: 10.005, gifts: 2.5, waiting: 1, phone: "555" }, { id: "javascript:1", name: "X" }], toCheck: [rec, { ...rec, id: "nope" }] }, 2026, SF);
    expect(d.donors).toEqual([{ id: DONOR, name: "Ann", org: false, gifts: 0, total: 10.01, waiting: 1 }]);
    expect(d.toCheck).toHaveLength(1);
    expect(d.toCheck[0]).toMatchObject({ what: null, asks: true, problem: null, url: `${SF}/${GIFT}` });
    expect(JSON.stringify(d)).not.toMatch(/private|leak|555|javascript/);
  });

  it("says how many each list leaves out, and nothing is missing when Salesforce doesn't say", () => {
    const row = { id: THANK, kind: "Gift to mail", status: "To do", donorId: DONOR, donor: "Ann", on: "2026-12-20" };
    const d = cleanDonors({ donors: [{ id: DONOR, name: "Ann" }], donorCount: 4, toCheck: [rec], toCheckCount: 13 }, 2026, SF);
    expect(d.missing).toEqual({ toCheck: 12, donors: 3 });
    expect(cleanDonors({ donors: [{ id: DONOR, name: "Ann" }], toCheck: [rec], toCheckCount: "13" }, 2026, SF).missing).toEqual({ toCheck: 0, donors: 0 });
    expect(cleanDonor({ ...sfHistory, id: DONOR, records: [rec], recordCount: 2 }, DONOR, SF)!.missing).toBe(1);
    const t = cleanThanks({ toDo: [row, { ...row, kind: "Email", status: "Could not send" }], settled: [{ ...row, status: "Done" }], mailCount: 6, ownCount: 1, settledCount: 9 });
    expect(t.missing).toEqual({ mail: 5, own: 0, settled: 8 });
    expect(cleanThanks({ toDo: [row], settled: [] }).missing).toEqual({ mail: 0, own: 0, settled: 0 });
  });

  it("refuses an answer about a different donor", () => {
    expect(cleanDonor({ id: OTHER, name: "Bo" }, DONOR, SF)).toBeNull();
    expect(cleanDonor({ name: "Bo" }, DONOR, SF)).toBeNull();
    expect(cleanDonor({ ...sfHistory, id: DONOR, records: [rec] }, DONOR.slice(0, 15), SF)).toMatchObject({ id: DONOR, name: "Ann Donor", url: `${SF}/${DONOR}` });
  });

  it("keeps a donor search to who they are, their latest gift and why they can't be emailed", () => {
    const row = { id: DONOR, name: "Ann Donor", org: false, place: "Jupiter, FL", by: "email", last: { on: "2026-03-05", amount: 100, goods: false, record: "Private" }, waiting: 2, cantEmail: "opted_out", email: "leak@example.org", phone: "555" };
    const d = cleanFound({ people: [row, { ...row, id: OTHER, by: "guess", last: { on: "2026-03-05", amount: 900, goods: true }, cantEmail: "because", waiting: "2" }, { ...row, last: { on: "2026-03-05", amount: 0 } }, { ...row, id: "x" }, null] });
    expect(d.people).toEqual([
      { id: DONOR, name: "Ann Donor", org: false, place: "Jupiter, FL", by: "email", last: { on: "2026-03-05", amount: 100, goods: false }, waiting: 2, cantEmail: "opted_out" },
      { id: OTHER, name: "Ann Donor", org: false, place: "Jupiter, FL", by: "name", last: { on: "2026-03-05", amount: 0, goods: true }, waiting: 0, cantEmail: null },
      { id: DONOR, name: "Ann Donor", org: false, place: "Jupiter, FL", by: "email", last: null, waiting: 2, cantEmail: "opted_out" },
    ]);
    expect(cleanFound(null)).toEqual({ people: [] });
  });

  it("keeps the gifts an email can name, each with Salesforce's own sentence", () => {
    const g = { id: GIFT, on: "2026-03-05", amount: 100, goods: false, says: "Thank you for your gift of $100.00 on March 5, 2026.", thankedOn: null };
    const d = cleanDonor({ ...sfHistory, id: DONOR, records: [], thankable: [{ ...g, campaign: "Private" }, { ...g, says: "" }, { ...g, amount: 0 }, { ...g, id: "x" }, { ...g, amount: 900, goods: true, thankedOn: "2026-03-06" }] }, DONOR, SF)!;
    expect(d.thankable).toEqual([g, { ...g, amount: 0, goods: true, thankedOn: "2026-03-06" }]);
    const row = { id: THANK, kind: "Personal thank-you", status: "To do", donorId: DONOR, donor: "Ann", on: "2026-12-20" };
    expect(cleanThanks({ toDo: [{ ...row, giftId: GIFT }, { ...row, giftId: "x" }], settled: [] }).toDo.map((x) => x.giftId)).toEqual([GIFT, null]);
  });

  it("keeps thank-yous and rules to the kinds the app knows", () => {
    const row = { id: THANK, kind: "Gift to mail", status: "Could not send", donorId: DONOR, donor: "Ann", item: "Coin", reason: "One gift of $250.00", on: "2026-12-20", address: ["1 Ann St"], giftOn: "2026-12-19", warning: true, email: "leak@example.org" };
    const t = cleanThanks({ toDo: [row, { ...row, kind: "Cash" }], settled: [{ ...row, status: "Skipped", skipReason: "Because", doneBy: "Pat" }] });
    expect(t.toDo).toHaveLength(1);
    expect(t.toDo[0]).toMatchObject({ failed: true, warning: true, address: ["1 Ann St"] });
    expect(t.settled[0]).toMatchObject({ skipped: true, skipReason: null, doneBy: "Pat" });
    const r = cleanRules({ rules: [{ id: RULE, name: "Coin", kind: "Gift to mail", when: "One gift", minimum: 250, itemCost: null, active: "yes" }, { id: RULE, kind: "Email", when: "Whenever" }], canChange: "true" });
    expect(r).toMatchObject({ canChange: false, rules: [{ name: "Coin", active: false, itemCost: null }] });
    expect(r.rules).toHaveLength(1);
    expect(JSON.stringify(t)).not.toContain("leak");
  });
});

describe("what staff may send", () => {
  it("an answer: one of three, a value only with a part gift", () => {
    expect(checkAnswer({ id: GIFT, what: "Gift" })).toEqual({ id: GIFT, what: "Gift" });
    expect(checkAnswer({ id: GIFT, what: "" })).toEqual({ id: GIFT, what: "" });
    expect(checkAnswer({ id: GIFT, what: "Part gift", value: 120.504 })).toEqual({ id: GIFT, what: "Part gift", value: 120.5 });
    for (const [b, error] of [
      [null, "bad_request"], [{ id: GIFT, what: "Maybe" }, "bad_request"], [{ id: "x", what: "Gift" }, "bad_request"], [{ id: GIFT, what: "Gift", amount: 5 }, "bad_request"],
      [{ id: GIFT, what: "Part gift" }, "bad_value"], [{ id: GIFT, what: "Part gift", value: 0 }, "bad_value"], [{ id: GIFT, what: "Part gift", value: -1 }, "bad_value"],
      [{ id: GIFT, what: "Part gift", value: "120" }, "bad_value"], [{ id: GIFT, what: "Gift", value: 5 }, "bad_value"], [{ id: GIFT, what: "Part gift", value: 1e9 }, "bad_value"],
    ] as const) expect([b, checkAnswer(b as Record<string, unknown>)]).toEqual([b, { error }]);
  });

  it("a step on a thank-you: a reason only to skip, tracking only when done", () => {
    expect(checkStep({ id: THANK, step: "done", tracking: " 9400 1000 " })).toEqual({ id: THANK, step: "done", tracking: "9400 1000" });
    expect(checkStep({ id: THANK, step: "skip", reason: "No address" })).toEqual({ id: THANK, step: "skip", reason: "No address" });
    expect(checkStep({ id: THANK, step: "undo" })).toEqual({ id: THANK, step: "undo" });
    for (const b of [{ id: THANK, step: "skip" }, { id: THANK, step: "skip", reason: "They were rude" }, { id: THANK, step: "done", reason: "Other" }, { id: THANK, step: "undo", tracking: "1" }, { id: THANK, step: "send" }, { id: THANK, step: "done", tracking: "9".repeat(61) }, { id: THANK, step: "done", kind: "Email" }])
      expect(checkStep(b)).toHaveProperty("error");
  });

  it("a thank-you by hand: never an email, and something to mail when mailing", () => {
    expect(checkAdd({ donor: DONOR, kind: "Gift to mail", item: "Coin" })).toEqual({ donor: DONOR, kind: "Gift to mail", item: "Coin" });
    expect(checkAdd({ donor: DONOR, kind: "Personal thank-you" })).toEqual({ donor: DONOR, kind: "Personal thank-you" });
    expect(checkAdd({ donor: DONOR, kind: "Email" })).toEqual({ error: "bad_request" });
    expect(checkAdd({ donor: DONOR, kind: "Gift to mail", item: " " })).toEqual({ error: "item_missing" });
    expect(checkAdd({ donor: DONOR, kind: "Gift to mail", item: "x".repeat(121) })).toEqual({ error: "too_long" });
  });

  it("a rule: complete, in range, and only the fields its kind uses", () => {
    const rule = { name: "Coin", kind: "Gift to mail", when: "One gift", minimum: 250, item: "Coin", itemCost: 9.5, subject: "left over", message: "left over", active: true };
    expect(checkRule(rule)).toEqual({ ...rule, subject: null, message: null });
    expect(checkRule({ ...rule, kind: "Email", subject: " You did\nthat " })).toMatchObject({ subject: "You did that" });
    expect(checkRule({ ...rule, kind: "Email", message: "Thank you.\r\n\r\nIt helps." })).toMatchObject({ item: null, itemCost: null, message: "Thank you.\n\nIt helps." });
    for (const [over, error] of [
      [{ name: "" }, "name_missing"], [{ item: "" }, "item_missing"], [{ kind: "Email", message: " " }, "message_missing"], [{ when: "Year total", minimum: 0 }, "minimum_missing"],
      [{ minimum: -5 }, "bad_amount"], [{ minimum: 2_000_000 }, "bad_amount"], [{ itemCost: "9" }, "bad_amount"], [{ name: "x".repeat(81) }, "too_long"], [{ kind: "Email", message: "x".repeat(2001) }, "too_long"],
      [{ active: "yes" }, "bad_request"], [{ id: "x" }, "bad_request"], [{ kind: "Refund" }, "bad_request"], [{ since: "2020-01-01" }, "bad_request"],
    ] as const) expect([over, checkRule({ ...rule, ...over })]).toEqual([over, { error }]);
  });

  it("an email to one donor: who, a subject and a message, and nothing about where it goes", () => {
    const n = { donor: DONOR, thanks: null, subject: "Your crates arrived", message: "They fit.\n\nThank you." };
    expect(checkNote(n)).toEqual(n);
    expect(checkNote({ ...n, thanks: THANK, subject: "Two\r\nBcc: x@example.org" })).toMatchObject({ thanks: THANK, subject: "Two Bcc: x@example.org" });
    for (const [over, error] of [
      [{ donor: "x" }, "bad_request"], [{ thanks: "x" }, "bad_request"], [{ to: "x@example.org" }, "bad_request"], [{ message: 5 }, "bad_request"], [{ subject: " " }, "subject_missing"],
      [{ message: "" }, "message_missing"], [{ subject: "x".repeat(101) }, "too_long"], [{ message: "x".repeat(2001) }, "too_long"],
    ] as const) expect([over, checkNote({ ...n, ...over })]).toEqual([over, { error }]);
  });

  it("a gift named in an email: the record and the sentence shown for it, both or neither", () => {
    const n = { donor: DONOR, thanks: null, subject: "Hi", message: "Thank you." }, about = { gift: GIFT, says: "Thank you for your gift of $100.00 on March 5, 2026." };
    expect(checkNote({ ...n, ...about })).toEqual({ ...n, ...about });
    expect(checkSample({ donor: DONOR, ...about, subject: "Hi", message: "Thank you." })).toEqual({ donor: DONOR, ...about, subject: "Hi", message: "Thank you." });
    for (const over of [{ gift: GIFT }, { says: about.says }, { ...about, gift: "x" }, { ...about, says: " " }, { ...about, says: "x".repeat(251) }, { ...about, amount: 5000 }]) expect([over, checkNote({ ...n, ...over })]).toEqual([over, { error: "bad_request" }]);
    // A sample names a gift only with its donor, and never in a rule's email.
    for (const over of [about, { donor: DONOR }, { donor: "x", ...about }, { donor: DONOR, ...about, when: "First gift" }]) expect([over, checkSample({ subject: "Hi", message: "Hi", ...over })]).toEqual([over, { error: "bad_request" }]);
  });

  it("a search: something to look for, and nothing else", () => {
    expect(checkFind({ q: " ann  g " })).toEqual({ q: "ann g" });
    for (const b of [null, {}, { q: 5 }, { q: " .- " }, { q: "x".repeat(81) }, { q: "ann", all: true }]) expect([b, checkFind(b)]).toEqual([b, null]);
  });

  it("a saved thank-you: written, changed, taken off or put back", () => {
    const s = { name: "Dog gear", subject: "Your gift", message: "It fits." };
    expect(checkSaved(s)).toEqual(s);
    expect(checkSaved({ id: RULE, ...s })).toEqual({ id: RULE, ...s });
    expect(checkSaved({ id: RULE, removed: true })).toEqual({ id: RULE, removed: true });
    for (const [b, error] of [
      [{ removed: true }, "bad_request"], [{ id: RULE, removed: "yes" }, "bad_request"], [{ id: RULE, removed: true, name: "x" }, "bad_request"], [{ ...s, owner: STAFF }, "bad_request"],
      [{ ...s, name: "" }, "name_missing"], [{ ...s, subject: "" }, "subject_missing"], [{ ...s, message: "" }, "message_missing"],
    ] as const) expect([b, checkSaved(b)]).toEqual([b, { error }]);
    expect(cleanSaved({ saved: [{ id: RULE, ...s, by: "Pat" }, { id: "x", ...s }, { id: RULE, name: "Empty" }] })).toEqual({ saved: [{ id: RULE, ...s }] });
  });

  it("says the same subject, greeting and last line as Salesforce", async () => {
    const { default: apex } = await import("../salesforce/classes/WCF_Thanks.cls?raw");
    expect(apex).toContain(`SUBJECT = '${THANKS_SUBJECT}'`);
    expect(apex).toContain(`NOT_A_RECEIPT = '${NOT_A_RECEIPT}'`);
    expect(apex).toContain("? 'Hello,' : 'Dear ' + firstName.trim() + ','");
  });

  it("a sample: the words only, never who it goes to", () => {
    expect(checkSample({ when: "First gift", message: "Thank you." })).toEqual({ when: "First gift", subject: "", message: "Thank you." });
    expect(checkSample({ subject: "Hi", message: "Thank you." })).toEqual({ subject: "Hi", message: "Thank you." });
    expect(checkSample({ when: "First gift", message: "Hi", to: "someone@example.org" })).toEqual({ error: "bad_request" });
    expect(checkSample({ when: "First gift", message: "" })).toEqual({ error: "message_missing" });
  });
});

describe("staff routes", () => {
  let refuse: { status: number; error: string } | null = null;
  let answerFor = DONOR;
  const sent: { path: string; body: Record<string, unknown> | null; query: string }[] = [];
  function salesforce() {
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      const path = u.pathname.split("/wcfapp/v1/giving/")[1];
      if (!path) return undefined;
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer access-1"); // as the staff member, not a shared user
      sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null, query: u.search });
      if (refuse) return json({ error: refuse.error }, refuse.status);
      if (path === "donor") return json({ ...sfHistory, id: answerFor, records: [] });
      if (path === "donors") return json({ donors: [], toCheck: [] });
      if (path === "thanks") return json({ toDo: [], settled: [] });
      if (path === "rules" || path === "rule") return json({ rules: [], canChange: true });
      return json({ ok: true });
    });
  }
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  const post = (cookie: string, path: string, body: unknown, write = true) => call(e, `${APP}/api/giving/${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
  const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'giving%' OR action LIKE 'thanks%' ORDER BY id").all()).results;
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    refuse = null; answerFor = DONOR; sent.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs a staff sign-in, and says who may come in when Salesforce says no", async () => {
    salesforce();
    for (const p of ["donors?year=2026", `donor/${DONOR}`, `donor/${DONOR}/2026.pdf`, "thanks", "rules"]) expect([p, (await call(e, `${APP}/api/giving/${p}`)).status]).toEqual([p, 401]);
    const cookie = await staff();
    refuse = { status: 403, error: "not_allowed" };
    for (const p of ["donors?year=2026", `donor/${DONOR}`, `donor/${DONOR}/2026.pdf`, "thanks", "rules"]) {
      const r = await call(e, `${APP}/api/giving/${p}`, { cookie });
      expect([p, r.status, await r.json()]).toEqual([p, 403, { error: "development_only" }]);
    }
    refuse = { status: 403, error: "super_admin_only" };
    const r = await post(cookie, "rules", { name: "Coin", kind: "Gift to mail", when: "One gift", minimum: 250, item: "Coin", itemCost: null, message: "", active: true });
    expect([r.status, await r.json()]).toEqual([403, { error: "super_admin_only" }]);
    expect(await log()).toEqual([{ action: "thanks.rule", record_id: null, outcome: "denied", detail: "Gift to mail, on: super_admin_only" }]);
  });

  it("makes the donor's PDF, and logs which donor and year, not what is in it", async () => {
    salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/giving/donor/${DONOR}/2026.pdf`, { cookie });
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(words(new Uint8Array(await r.arrayBuffer()))).toContain("$464.60");
    expect((await call(e, `${APP}/api/giving/donor/${DONOR}/2020.pdf`, { cookie })).status).toBe(404);
    expect(await log()).toEqual([{ action: "giving.pdf", record_id: DONOR, outcome: "ok", detail: "2026" }]);
    // Salesforce answering about someone else is an error, never a page about them.
    answerFor = OTHER;
    for (const p of [`donor/${DONOR}`, `donor/${DONOR}/2026.pdf`]) {
      const wrong = await call(e, `${APP}/api/giving/${p}`, { cookie });
      expect(wrong.status).toBe(502);
      expect(await wrong.text()).not.toContain("Ann");
    }
  });

  it("sends Salesforce only checked fields, and keeps names, amounts and messages out of the log", async () => {
    salesforce();
    const cookie = await staff();
    expect((await post(cookie, "answer", { id: GIFT, what: "Part gift", value: 120.5 })).status).toBe(200);
    expect((await post(cookie, "thanks", { id: THANK, step: "skip", reason: "No address" })).status).toBe(200);
    expect((await post(cookie, "add", { donor: DONOR, kind: "Gift to mail", item: "Secret coin" })).status).toBe(200);
    expect((await post(cookie, "rules", { id: RULE, name: "Private rule", kind: "Email", when: "First gift", minimum: 0, item: null, itemCost: null, message: "Dear friend", active: false })).status).toBe(200);
    expect((await post(cookie, "sample", { when: "First gift", message: "Dear friend" })).status).toBe(200);
    expect(sent.map((s) => s.path)).toEqual(["answer", "thanks", "add", "rule", "sample"]);
    expect(sent[0].body).toEqual({ id: GIFT, what: "Part gift", value: 120.5 });
    const rows = await log();
    expect(rows).toEqual([
      { action: "giving.answer", record_id: GIFT, outcome: "ok", detail: "Part gift" }, { action: "thanks.skip", record_id: THANK, outcome: "ok", detail: null },
      { action: "thanks.add", record_id: DONOR, outcome: "ok", detail: "Gift to mail" }, { action: "thanks.rule", record_id: RULE, outcome: "ok", detail: "Email, off" },
      { action: "thanks.sample", record_id: null, outcome: "ok", detail: null },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/120|coin|Private|friend|address/i);
  });

  it("sends an email to a donor with the key of that press, and logs whose it was and nothing else", async () => {
    salesforce();
    const cookie = await staff(), key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const body = JSON.stringify({ donor: DONOR, thanks: null, subject: "Private subject", message: "Private words" });
    const r = await call(e, `${APP}/api/giving/note`, { cookie, method: "POST", write: true, body, headers: { "X-WCF-Save": key } });
    expect(r.status).toBe(200);
    expect(sent.at(-1)).toMatchObject({ path: "note", body: { donor: DONOR, thanks: null, subject: "Private subject", message: "Private words", key } });
    expect((await post(cookie, "saved", { name: "Private name", subject: "Private subject", message: "Private words" })).status).toBe(200);
    refuse = { status: 400, error: "opted_out" };
    const no = await post(cookie, "note", { donor: DONOR, thanks: null, subject: "Hi", message: "Hi" });
    expect([no.status, await no.json()]).toEqual([400, { error: "opted_out" }]);
    const rows = await log();
    expect(rows).toEqual([
      { action: "thanks.note", record_id: DONOR, outcome: "ok", detail: null }, { action: "thanks.saved", record_id: null, outcome: "ok", detail: "added" },
      { action: "thanks.note", record_id: DONOR, outcome: "error", detail: "opted_out" },
    ]);
  });

  it("finds a donor from the words in the request only, and keeps them and the gift named out of the log", async () => {
    salesforce();
    const cookie = await staff(), about = { gift: GIFT, says: "Thank you for your gift of $100.00 on March 5, 2026." };
    expect((await post(cookie, "find", { q: "private name" })).status).toBe(200);
    expect(sent.at(-1)).toEqual({ path: "find", body: { q: "private name" }, query: "" });
    expect((await post(cookie, "find", { q: "--" })).status).toBe(400);
    expect((await call(e, `${APP}/api/giving/find?q=ann`, { cookie })).status).toBe(404);
    expect((await post(cookie, "note", { donor: DONOR, thanks: null, subject: "Hi", message: "Hi", ...about })).status).toBe(200);
    expect(sent.at(-1)!.body).toMatchObject(about);
    refuse = { status: 409, error: "gift_changed" };
    const no = await post(cookie, "sample", { donor: DONOR, subject: "Hi", message: "Hi", ...about });
    expect([no.status, await no.json()]).toEqual([409, { error: "gift_changed" }]);
    const rows = await log();
    expect(rows).toEqual([{ action: "thanks.note", record_id: DONOR, outcome: "ok", detail: null }, { action: "thanks.sample", record_id: null, outcome: "error", detail: "gift_changed" }]);
  });

  it("sends the key of one press with a thank-you added by hand, so a second press can't add a second", async () => {
    salesforce();
    const cookie = await staff(), key = "11111111-2222-4333-8444-555555555555";
    const add = (headers: Record<string, string>) => call(e, `${APP}/api/giving/add`, {
      method: "POST", cookie, headers: { "Content-Type": "application/json", "X-WCF-App": "1", Origin: APP, ...headers }, body: JSON.stringify({ donor: DONOR, kind: "Personal thank-you" }),
    });
    expect((await add({ "X-WCF-Save": key })).status).toBe(200);
    expect((await add({ "X-WCF-Save": "not a key" })).status).toBe(200);
    expect(sent.map((s) => s.body)).toEqual([{ donor: DONOR, kind: "Personal thank-you", key }, { donor: DONOR, kind: "Personal thank-you" }]);
  });

  it("sends the key of one press with a new rule, so a second press can't add a second, and none with a change", async () => {
    salesforce();
    const cookie = await staff(), key = "11111111-2222-4333-8444-555555555555", id = "a0Y000000000001AAA";
    const rule = { name: "Coin", kind: "Gift to mail", when: "One gift", minimum: 250, item: "Challenge coin", itemCost: null, subject: null, message: null, active: false };
    const save = (body: unknown) => call(e, `${APP}/api/giving/rules`, { method: "POST", cookie, write: true, body: JSON.stringify(body), headers: { "X-WCF-Save": key } });
    expect((await save(rule)).status).toBe(200);
    expect((await save({ id, ...rule })).status).toBe(200);
    expect(sent.map((s) => s.body)).toEqual([{ ...rule, key }, { id, ...rule }]);
  });

  it("refuses anything it doesn't expect before Salesforce hears about it", async () => {
    salesforce();
    const cookie = await staff();
    for (const p of ["donors", "donors?year=26", "donors?year=2026&all=1", "donor/x", `donor/${DONOR}?x=1`, `donor/${DONOR}/2026.csv`, "thanks?all=1", "rules?x=1"])
      expect([p, (await call(e, `${APP}/api/giving/${p}`, { cookie })).status]).toEqual([p, 400]);
    expect((await post(cookie, "answer", { id: GIFT, what: "Gift", donor: DONOR })).status).toBe(400);
    expect((await post(cookie, "answer", { id: GIFT, what: "Gift" }, false)).status).toBe(403); // not from the app's own page
    expect(sent).toEqual([]);
  });

  it("passes on the refusals the pages have words for", async () => {
    salesforce();
    const cookie = await staff();
    for (const [status, error, want] of [[400, "value_too_big", 400], [409, "bad_state", 409], [409, "not_sent", 502]] as const) {
      refuse = { status, error };
      const r = await post(cookie, "answer", { id: GIFT, what: "Part gift", value: 5 });
      expect([r.status, await r.json()]).toEqual([want, { error }]);
    }
  });
});

describe("sample data on localhost", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  let cookie = "";
  const get = async <T,>(p: string) => (await call(e, `${LOCAL}/api/giving/${p}`, { cookie })).json<T>();
  const post = (p: string, body: unknown) => call(e, `${LOCAL}/api/giving/${p}`, { cookie, method: "POST", write: true, body: JSON.stringify(body) });
  beforeEach(async () => {
    resetGivingMock();
    outside();
    cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
  });
  afterEach(() => { vi.restoreAllMocks(); resetGivingMock(); });
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric" }).format(new Date()));

  it("a payment leaves the question list once answered, and joins the donor's history", async () => {
    const before = await get<DonorsData>(`donors?year=${year}`);
    const golf = before.toCheck.find((r) => r.record.includes("Golf"))!;
    const mine = async () => (await get<DonorData>(`donor/${golf.donorId}`)).gifts.length;
    const n = await mine();
    expect((await post("answer", { id: golf.id, what: "Part gift", value: 5000 })).status).toBe(400);
    expect((await post("answer", { id: golf.id, what: "Part gift", value: 400 })).status).toBe(200);
    expect((await get<DonorsData>(`donors?year=${year}`)).toCheck.some((r) => r.id === golf.id)).toBe(false);
    expect(await mine()).toBe(n + 1);
    await post("answer", { id: golf.id, what: "" });
    expect(await mine()).toBe(n);
  });

  it("lists every payment to sort whatever the year, and the overview counts the same ones", async () => {
    const now = await get<DonorsData>(`donors?year=${year}`), before = await get<DonorsData>(`donors?year=${year - 1}`);
    expect(before.toCheck.map((r) => r.id)).toEqual(now.toCheck.map((r) => r.id));
    expect(new Set(now.toCheck.map((r) => r.on.slice(0, 4)))).toEqual(new Set([String(year - 1), String(year)]));
    const thanks = await get<ThanksData>("thanks");
    const o = await (await call(e, `${LOCAL}/api/development/overview`, { cookie })).json<DevelopmentOverview>();
    expect(o.gifts.unsorted).toEqual({ count: now.toCheck.length, amount: now.toCheck.reduce((t, r) => t + r.amount, 0) });
    expect(o.gifts.thanksToDo).toBe(thanks.toDo.length);
  });

  it("a thank-you can be done, put back and added, and a sent email can't be put back", async () => {
    const t = await get<ThanksData>("thanks");
    const first = t.toDo[0];
    const done = await (await post("thanks", { id: first.id, step: "done", tracking: "9400" })).json<ThanksData>();
    expect(done.settled.find((x) => x.id === first.id)).toMatchObject({ skipped: false, tracking: "9400" });
    expect((await post("thanks", { id: first.id, step: "done" })).status).toBe(409);
    expect((await (await post("thanks", { id: first.id, step: "undo" })).json<ThanksData>()).toDo.some((x) => x.id === first.id)).toBe(true);
    expect((await post("thanks", { id: t.settled.find((x) => x.kind === "Email")!.id, step: "undo" })).status).toBe(409);
    await post("add", { donor: first.donorId, kind: "Personal thank-you" });
    expect((await get<ThanksData>("thanks")).toDo.length).toBe(t.toDo.length + 1);
  });

  it("an email settles the line it was written from, can't be put back, and never goes to someone it can't", async () => {
    const t = await get<ThanksData>("thanks");
    const line = t.toDo.find((x) => x.kind === "Personal thank-you" && !x.org)!;
    const note = { donor: line.donorId, thanks: line.id, subject: "Thank you", message: "Truly." };
    const now = await (await post("note", note)).json<ThanksData>();
    expect(now.toDo.some((x) => x.id === line.id)).toBe(false);
    expect(now.settled.find((x) => x.id === line.id)).toMatchObject({ kind: "Email", subject: "Thank you" });
    expect((await post("note", note)).status).toBe(409);
    expect((await post("thanks", { id: line.id, step: "undo" })).status).toBe(409);
    const no = await post("note", { ...note, donor: "003SAMPLE0000012", thanks: null });
    expect([no.status, await no.json()]).toEqual([400, { error: "no_email" }]);
  });

  it("a donor is found by the start of a name, email or phone, and an email names the gift as it stands", async () => {
    const find = async (q: string) => (await (await post("find", { q })).json<FoundDonors>()).people;
    expect((await find("e")).map((p) => p.name)).toEqual(["Jesse Example", "Example Family Foundation"]);
    expect(await find("jes")).toMatchObject([{ name: "Jesse Example", by: "name", cantEmail: null, last: { amount: 379.5 } }]);
    expect([(await find("813")).map((p) => p.by), await find("xam"), (await find("Robin"))[0]]).toMatchObject([["phone"], [], { last: null, waiting: 1, cantEmail: "no_gift" }]);
    const jesse = await get<DonorData>("donor/003SAMPLE0000011"), g = jesse.thankable[0];
    expect(g).toMatchObject({ amount: 379.5, says: expect.stringMatching(/^Thank you for your payment of \$500\.00, which included a gift of \$379\.50, on January 3, 20\d\d\.$/), thankedOn: null });
    const note = { donor: jesse.id, thanks: null, subject: "Thank you", message: "Truly." };
    const no = await post("note", { ...note, gift: g.id, says: g.says.replace("379.50", "500.00") });
    expect([no.status, await no.json()]).toEqual([409, { error: "gift_changed" }]);
    // Someone was already waiting to be thanked for this same gift: that line is done, and no second one is added.
    const before = await get<ThanksData>("thanks"), line = before.toDo.find((x) => x.giftId === g.id)!;
    const now = await (await post("note", { ...note, gift: g.id, says: g.says })).json<ThanksData>();
    expect([now.toDo.length, now.settled.length]).toEqual([before.toDo.length - 1, before.settled.length + 1]);
    expect(now.settled.find((x) => x.id === line.id)).toMatchObject({ kind: "Email", doneBy: "Sample Staff" });
    expect((await get<DonorData>("donor/003SAMPLE0000011")).thankable[0].thankedOn).toMatch(/^20/);
  });

  it("a saved thank-you can be written, changed, taken off and put back", async () => {
    const added = await (await post("saved", { name: "AAA", subject: "S", message: "M" })).json<SavedData>();
    const one = added.saved[0];
    expect(one).toMatchObject({ name: "AAA", subject: "S", message: "M" });
    expect((await (await post("saved", { ...one, subject: "T" })).json<SavedData>()).saved[0].subject).toBe("T");
    expect((await (await post("saved", { id: one.id, removed: true })).json<SavedData>()).saved.some((x) => x.id === one.id)).toBe(false);
    expect((await (await post("saved", { id: one.id, removed: false })).json<SavedData>()).saved).toHaveLength(added.saved.length);
  });

  it("a rule switched on counts gifts from then on", async () => {
    const off = (await get<RulesData>("rules")).rules.find((r) => !r.active)!;
    const { id, name, kind, when, minimum, item, itemCost, message } = off;
    const on = await (await post("rules", { id, name, kind, when, minimum, item, itemCost, message, active: true })).json<RulesData>();
    expect(on.rules.find((r) => r.id === id)).toMatchObject({ active: true, since: expect.any(String) });
  });

  it("a rule that is on starts again when its amount changes, not when its name does", async () => {
    const was = (await get<RulesData>("rules")).rules.find((r) => r.active)!;
    const { id, name, kind, when, minimum, item, itemCost, message } = was;
    const save = async (x: object) =>
      (await (await post("rules", { id, name, kind, when, minimum, item, itemCost, message, active: true, ...x })).json<RulesData>()).rules.find((r) => r.id === id)!.since!;
    expect(await save({ name: "Another name" })).toBe(was.since);
    expect(Date.parse(await save({ minimum: minimum - 1 }))).toBeGreaterThan(Date.parse(was.since!));
  });
});
