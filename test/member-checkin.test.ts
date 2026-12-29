// Resiliency check-ins in the app: what the Worker accepts, what it passes on, and what it shows.
// (That a member can only reach their own check-in is in member-isolation.test.ts.)
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, json, outside } from "./member-helpers";
import { checkinFake, ck, consent, resetCheckins, sections } from "./checkin-fake";
import { createInvite } from "../worker/member-store";
import { shapeCheckin } from "../worker/checkin-data";
import supportSource from "../src/member/SupportWords.tsx?raw";
import { SCALES, TOTAL_QUESTIONS, cleanAnswers, cleanIntake, intakeMissing, phoneOk } from "../src/lib/checkin";

const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" });

function salesforce() {
  return outside((u, init) => {
    if (u.href === `${SF}/services/oauth2/token`) return json({ access_token: "svc-1", instance_url: SF });
    // Check-ins are for people in a program (worker/member-me.ts).
    if (u.pathname === "/services/apexrest/wcfmemberevents/v1/me") return json({ contactId: u.searchParams.get("contact"), firstName: "Ann", program: true });
    return checkinFake(u, init);
  });
}
async function join(contactId: string, email: string): Promise<Browser> {
  const b = new Browser(e);
  const code = await createInvite(e, { contactId, email, source: "staff" });
  expect((await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  return b;
}

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  resetCheckins();
});
afterEach(() => vi.restoreAllMocks());

describe("answers", () => {
  it("are the seven parts, each no longer than it is, each answer blank or one of its values", () => {
    expect(TOTAL_QUESTIONS).toBe(100);
    const full = cleanAnswers({ pcl5: [0, 4, null], who5: [5], cdrisc: [4], cope: [1, 4], ders: [1, 5], mspss: [1, 7], gad7: [0, 3] })!;
    expect(full.pcl5).toEqual([0, 4, ...Array(18).fill(null)]);
    for (const s of SCALES) expect(full[s.key]).toHaveLength(s.items);
    expect(cleanAnswers({})!.gad7).toEqual(Array(7).fill(null));
    for (const bad of [null, [], "x", { pcl5: [5] }, { who5: [6] }, { cope: [0] }, { ders: [6] }, { mspss: [8] }, { gad7: [4] }, { gad7: [-1] },
      { pcl5: [1.5] }, { pcl5: ["1"] }, { pcl5: [true] }, { pcl5: "1" }, { pcl5: { 0: 1 } }, { pcl5: Array(21).fill(0) }, { other: [] }, { PCL5: [1] }, { __proto__x: [] }]) {
      expect(cleanAnswers(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("the intake's own answers: shape here, branches and completeness in Salesforce", () => {
    expect(cleanIntake(undefined)).toEqual({ agree: false, research: null, veteran: null, branches: [], phone: null });
    expect(cleanIntake({ agree: true, research: "no", veteran: "no", branches: ["Army"], phone: " 555 010 4321 " }))
      .toEqual({ agree: true, research: "no", veteran: "no", branches: [], phone: "555 010 4321" });
    expect(cleanIntake({ veteran: "yes", branches: ["Army", "Army", "Law Enforcement"] })?.branches).toEqual(["Army", "Law Enforcement"]);
    for (const bad of [[], "yes", { agree: "true" }, { research: "maybe" }, { veteran: true }, { branches: "Army" }, { branches: Array(11).fill("Army") },
      { branches: ["<b>x</b>"] }, { branches: [1] }, { phone: 5550104321 }, { phone: "1".repeat(31) }, { phone: "555\n0104321" }, { name: "x" }]) {
      expect(cleanIntake(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(intakeMissing({ agree: false, research: null, veteran: null, branches: [], phone: null }, true)).toEqual(["agree", "research", "veteran", "phone"]);
    expect(intakeMissing({ agree: true, research: "no", veteran: "no", branches: [], phone: "12345" }, true)).toEqual(["phone"]);
    expect(intakeMissing({ agree: true, research: "no", veteran: "no", branches: [], phone: null }, false)).toEqual([]);
    expect(phoneOk("(555) 010-4321")).toBe(true);
    expect(phoneOk("+44 20 7946 0958")).toBe(true);
    expect(phoneOk("555-0104")).toBe(false);
  });
});

describe("the form as Salesforce sends it", () => {
  const open = (over: Record<string, unknown> = {}) => ({ contactId: CONTACT_A, state: "open", wave: "6-Month", due: "2027-06-01", sections: sections(), ...over });

  it("is offered only with every part, choice and question worded", () => {
    expect(shapeCheckin(open())).toMatchObject({ state: "open", label: "6-month check-in", intake: false, consent: null, draft: null });
    const broken: ((s: ReturnType<typeof sections>) => void)[] = [
      (s) => { s.pop(); },
      (s) => { s[0].items.pop(); },
      (s) => { s[3].items[4] = ""; },
      (s) => { s[2].choices[1].value = 9; },
      (s) => { s[6].choices.pop(); },
      (s) => { s[1].title = "  "; },
      (s) => { s[4].ask = "x".repeat(601); },
      (s) => { [s[0], s[1]] = [s[1], s[0]]; },
      (s) => { (s[5] as Record<string, unknown>).items = "Made-up"; },
    ];
    for (const b of broken) {
      const s = sections();
      b(s);
      expect(shapeCheckin(open({ sections: s }))).toEqual({ state: "unavailable" });
    }
    // The intake also needs its disclosure and questions.
    expect(shapeCheckin(open({ wave: "Baseline" }))).toEqual({ state: "unavailable" });
    expect(shapeCheckin(open({ wave: "Baseline", consent: { ...consent(), paragraphs: [] } }))).toEqual({ state: "unavailable" });
    expect(shapeCheckin(open({ wave: "Baseline", consent: { ...consent(), agree: null } }))).toEqual({ state: "unavailable" });
    expect(shapeCheckin(open({ wave: "Baseline", consent: consent() }))).toMatchObject({ state: "open", intake: true, label: "Starting check-in" });
  });

  it("keeps only what a member may see, and a saved draft only if it fits", () => {
    const c = shapeCheckin(open({ wave: "9-Month", due: "June", sections: sections().map((s) => ({ ...s, score: 3, items: s.items.map((q) => `  ${q}\u0007 `) })) }));
    expect(c).toMatchObject({ state: "open", wave: "9-Month", label: "Your check-in", due: null });
    expect(JSON.stringify(c)).not.toMatch(/score|\\u0007/);
    if (c.state === "open") expect(c.sections[0].items[0]).toBe("Made-up question 1");
    const withDraft = (draft: unknown, wave = "6-Month") => {
      const x = shapeCheckin(open({ wave, consent: consent(), draft }));
      return x.state === "open" ? x.draft : "not open";
    };
    expect(withDraft({ step: 4, answers: { who5: [5, 0] } })).toMatchObject({ step: 4, intake: null, answers: { who5: [5, 0, null, null, null] } });
    expect(withDraft({ step: 99, answers: {} })).toMatchObject({ step: 0 });
    expect(withDraft({ step: 1, answers: { who5: [6] } })).toBeNull();
    expect(withDraft({ step: 1, answers: "x" })).toBeNull();
    expect(withDraft({ step: 1, answers: {}, intake: { agree: true, veteran: "yes", branches: ["Army", "Space Pirates"] } }, "Baseline"))
      .toMatchObject({ intake: { agree: true, veteran: "yes", branches: ["Army"] } });
    for (const bad of [{ state: "open", wave: "../x" }, { state: "done", wave: "6-Month" }, { state: "received" }, { state: "received", wave: 5 }]) {
      expect(() => shapeCheckin({ contactId: CONTACT_A, ...bad }), JSON.stringify(bad)).toThrow();
    }
    expect(shapeCheckin({ contactId: CONTACT_A, state: "none", wave: "6-Month" })).toEqual({ state: "none" });
    expect(shapeCheckin({ contactId: CONTACT_A, state: "received", wave: "6-Month", sections: sections() })).toEqual({ state: "received", wave: "6-Month", label: "6-month check-in" });
  });
});

describe("saving", () => {
  it("refuses anything out of bounds before Salesforce is asked", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const bad: unknown[] = [
      {}, [], "x", null,
      { wave: "3-Month", step: 0 },
      { wave: "3-Month", step: 0, answers: { pcl5: [5] } },
      { wave: "3-Month", step: 0, answers: { cope: [0] } },
      { wave: "3-Month", step: 0, answers: { extra: [] } },
      { wave: "3-Month", step: 0, answers: { pcl5: Array(21).fill(0) } },
      { wave: "3-Month", step: -1, answers: {} },
      { wave: "3-Month", step: 21, answers: {} },
      { wave: "3-Month", step: 1.5, answers: {} },
      { wave: "3-Month", step: "1", answers: {} },
      { wave: "", step: 0, answers: {} },
      { wave: "../form", step: 0, answers: {} },
      { wave: "x".repeat(41), step: 0, answers: {} },
      { wave: ["3-Month"], step: 0, answers: {} },
      { wave: "3-Month", step: 0, answers: {}, intake: { agree: true } },
      { wave: "3-Month", step: 0, answers: {}, note: "hello" },
      { wave: "3-Month", step: 0, answers: {}, pad: "x".repeat(17_000) },
    ];
    for (const body of bad) {
      for (const r of ["draft", "submit"]) expect((await a.go(`/api/member/checkin/${r}`, { method: "POST", body })).status, `${r} ${JSON.stringify(body).slice(0, 60)}`).toBe(400);
    }
    for (const intake of [[], { research: "maybe" }, { branches: "Army" }, { phone: "1".repeat(31) }, { agree: true, name: "Bo" }]) {
      expect((await b.go("/api/member/checkin/draft", { method: "POST", body: { wave: "Baseline", step: 0, answers: {}, intake } })).status, JSON.stringify(intake)).toBe(400);
    }
    const r = await a.go("/api/member/checkin/draft", { method: "POST", body: undefined, headers: { "content-type": "application/json" } });
    expect(r.status).toBe(400);
    expect(seen.filter((s) => s.url.includes("wcfmembercheckin"))).toEqual([]);
  });

  it("passes on what Salesforce refuses, in words a member can act on", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    ck.refuse = "bad_answers";
    expect(await a.post("/api/member/checkin/submit", { wave: "3-Month", step: 8, answers: {} })).toEqual({ status: 400, body: { error: "bad_answers" } });
    ck.refuse = "bad_request";
    expect(await a.post("/api/member/checkin/submit", { wave: "3-Month", step: 8, answers: {} })).toEqual({ status: 502, body: { error: "salesforce_unavailable" } });
    ck.refuse = null;
    expect(await a.post("/api/member/checkin/submit", { wave: "6-Month", step: 8, answers: {} })).toEqual({ status: 409, body: { error: "not_open" } });
    ck.forms[CONTACT_A] = { state: "none" };
    expect(await (await a.go("/api/member/checkin")).json()).toEqual({ state: "none" });
    ck.forms[CONTACT_A] = { state: "open", wave: "3-Month", sections: sections().slice(1) };
    expect(await (await a.go("/api/member/checkin")).json()).toEqual({ state: "unavailable" });
  });

  it("never sends Salesforce a draft it would refuse whole because of what is in the phone box", async () => {
    salesforce();
    const b = await join(CONTACT_B, "bo@example.org");
    // WCF_MemberCheckin.phone, which a draft goes through as well: plain spaces, dots, dashes and brackets out, then 10 to 15 digits.
    const salesforceTakes = (p: unknown) => p === null || (typeof p === "string" && /^\+?[0-9]{10,15}$/.test(p.replace(/[ \t\n\x0B\f\r().-]/g, "")));
    const sent = async (kind: "draft" | "submit", phone: string) => {
      ck.saves = [];
      const r = await b.post(`/api/member/checkin/${kind}`, { wave: "Baseline", step: 1, answers: {}, intake: { agree: true, research: "yes", veteran: "no", phone } });
      return { status: r.status, phone: (ck.saves[0]?.body.intake as { phone?: unknown } | undefined)?.phone };
    };
    // Half typed, or not a number at all: the other answers are still saved, without it.
    for (const half of ["555 01", "(555) 010-43", "n/a"]) {
      const got = await sent("draft", half);
      expect(got.status, half).toBe(200);
      expect(salesforceTakes(got.phone), `${half} was sent as ${String(got.phone)}`).toBe(true);
    }
    // A whole number stays in the draft as typed.
    expect((await sent("draft", "(555) 010-4321")).phone).toBe("(555) 010-4321");
    // A pasted number with spaces that don't break: the page takes it (phoneOk), so Salesforce has to as well.
    const pasted = "555\u00A0010\u202F4321";
    expect(phoneOk(pasted)).toBe(true);
    expect(salesforceTakes((await sent("draft", pasted)).phone), "draft").toBe(true);
    expect(salesforceTakes((await sent("submit", pasted)).phone), "handed in").toBe(true);
  });

  it("slows down a stuck button without locking anyone out", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (let i = 0; i < 10; i++) expect([200, 409]).toContain((await a.post("/api/member/checkin/submit", { wave: "3-Month", step: 8, answers: {} })).status);
    const r = await a.go("/api/member/checkin/submit", { method: "POST", body: { wave: "3-Month", step: 8, answers: {} } });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(ck.saves.filter((x) => x.route === "submit")).toHaveLength(1);
    // Saving answers so far has its own count.
    expect((await a.post("/api/member/checkin/draft", { wave: "3-Month", step: 1, answers: {} })).status).toBe(409);
  });
});

describe("the words after a high-risk check-in", () => {
  it("are the ones Seth approved on Dec 29 2026, and the numbers work", () => {
    const said = supportSource.slice(supportSource.indexOf("<p "), supportSource.indexOf("</p>"));
    expect(said.replace(/<[^>]*>/g, "").replace(/\{" "\}/g, " ").replace(/&rsquo;/g, "\u2019").replace(/\s+/g, " ").trim())
      .toBe("Thank you for being honest with us. It sounds like things are hard right now, and you don\u2019t have to wait to talk to someone. "
        + "Call 988 and press 1, or text 838255, any time. If anyone is in immediate danger, call 911. Someone from WCF will also reach out to you. WCF is not a crisis service.");
    expect([...said.matchAll(/href="([^"]+)">([^<]+)</g)].map((m) => [m[2], m[1]])).toEqual([["Call 988", "tel:988"], ["text 838255", "sms:838255"], ["call 911", "tel:911"]]);
  });

  it("show only when Salesforce plainly says so, once handed in, and the activity log never says they did", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const save = (kind: "draft" | "submit") => a.post(`/api/member/checkin/${kind}`, { wave: "3-Month", step: 8, answers: {} });
    ck.support = true;
    expect(await save("draft")).toEqual({ status: 200, body: { state: "open" } });
    expect(await save("submit")).toEqual({ status: 200, body: { state: "received", support: true } });
    for (const s of [false, null, "true", 1, undefined]) {
      ck.support = s;
      ck.forms[CONTACT_A].state = "open";
      expect(await save("submit"), String(s)).toEqual({ status: 200, body: { state: "received" } });
    }
    const received = { contactId: CONTACT_A, state: "received", wave: "3-Month" };
    expect(shapeCheckin({ ...received, support: true })).toEqual({ state: "received", wave: "3-Month", label: "3-month check-in", support: true });
    expect(shapeCheckin({ ...received, support: "yes" })).toEqual({ state: "received", wave: "3-Month", label: "3-month check-in" });
    const log = (await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action = 'member.checkin.submit'").all()).results;
    expect(log).toHaveLength(6);
    for (const row of log) expect(row).toEqual({ action: "member.checkin.submit", outcome: "ok", detail: "3-Month" });
  });
});

describe("sample data (localhost only)", () => {
  const LOCAL = "http://localhost:5173";
  const mockEnv = makeEnv({ DEV_MOCK: "1" });

  it("offers a made-up intake that can be saved and handed in, and keeps nothing", async () => {
    const m = new Browser(mockEnv, LOCAL);
    expect((await m.go("/api/member/sample")).status).toBe(302);
    const c = await (await m.go("/api/member/checkin")).json<Record<string, unknown>>();
    expect(c).toMatchObject({ state: "open", wave: "Baseline", intake: true, draft: null, consent: { needPhone: true } });
    expect(JSON.stringify(c)).toMatch(/Sample statement 1 in part A/);
    expect((await m.post("/api/member/checkin/draft", { wave: "Baseline", step: 3, answers: { pcl5: [1, 2] }, intake: { agree: true } })).status).toBe(200);
    expect(await m.post("/api/member/checkin/submit", { wave: "Baseline", step: 9, answers: {}, intake: { agree: true, research: "no", veteran: "no" } }))
      .toEqual({ status: 200, body: { state: "received" } });
    expect(await (await m.go("/api/member/checkin")).json()).toMatchObject({ state: "open", draft: null });
  });

  it("is never served on a real host", async () => {
    const m = new Browser(mockEnv, APP);
    expect((await m.go("/api/member/sample")).status).toBe(404);
    expect((await m.go("/api/member/checkin")).status).toBe(401);
  });
});
