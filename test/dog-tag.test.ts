// A dog's emergency page (worker/dog-tag.ts): anyone holding the patch can read it, so what these check first is that a
// stranger gets the ticked parts and nothing else, and that a page that is down, lost or made up says the same thing.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import apex from "../salesforce/classes/WCF_MemberDogTag.cls?raw";
import { call, makeEnv, pdfWords } from "./helpers";
import { APP, CONTACT_A, SF_SERVICE, type Browser } from "./member-helpers";
import { member, resetFake, salesforce } from "./handler-fake";
import { resetTags, tagFake, tf } from "./dog-tag-fake";
import { dogCardPdf } from "../worker/dog-card-pdf";
import { TAG_CODE, TAG_PARTS, TAG_TERMS, isPhone, shownTag, tagUrl, telHref, type MemberTags, type TagPart, type TagText } from "../src/lib/dog-tag";
import type { Env } from "../worker/types";

const make = (over: Record<string, string | undefined> = {}): Env => makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, DOG_EMERGENCY: "1", ...SF_SERVICE, ...over });
const HOME = "/api/member/dog-emergency";
const TEXT: TagText = { care: "Keep the leash on.\nCall Sam.", health: "No chicken", kinName: "Sam Example", kinRelation: "Brother", kinPhone: "(555) 010-0101", vetName: "Sample Animal Hospital", vetPhone: "(555) 010-0102" };
const ALL = TAG_PARTS.map((p) => p.key);
let e: Env, a: Browser, dog: string;

const tags = async (b = a) => (await b.go(HOME)).json<MemberTags>();
const save = (shows: TagPart[], text: Partial<TagText> = {}) => a.post(`${HOME}/save`, { dog, shows, ...TEXT, ...text });
const start = () => a.post(`${HOME}/start`, { dog, agree: TAG_TERMS.version });
const up = async (shows: TagPart[]) => { expect((await save(shows)).status).toBe(200); const r = await start(); expect(r.status).toBe(200); return (r.body as unknown as MemberTags).dogs[0].page!.code!; };
/** Somebody with a phone, signed in to nothing. */
const scan = (code: unknown, path = "open", en = e) => call(en, `${APP}/api/tag/${path}`, { method: "POST", write: true, body: JSON.stringify({ code }), headers: { "content-type": "application/json", "CF-Connecting-IP": "198.51.100.4" } });

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  resetFake();
  resetTags();
  salesforce(tagFake);
  e = make();
  a = await member(e, CONTACT_A, "ann@example.org");
  dog = (await tags()).dogs[0].ref;
});
afterEach(() => vi.unstubAllGlobals());

describe("what a stranger sees", () => {
  it("is only what the handler ticked, and what the preview showed", async () => {
    for (const shows of [["care"], ["name", "kin"], ["name", "care", "vet", "owner"], ALL] as TagPart[][]) {
      const code = await up(shows);
      const r = await scan(code), text = await r.clone().text(), t = await tags();
      expect(await r.json()).toEqual(shownTag(shows, t.dogs[0].page!, { name: "Ranger", photo: true }, t.firstName));
      expect(text).not.toMatch(/leak|003WK|a0X|UMB|shows|times/i);
      expect(r.headers.get("x-robots-tag")).toContain("noindex");
      expect(r.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("says the same for a page that is down, a lost patch, a made-up code and no code", async () => {
    const old = await up(["care"]);
    expect((await scan(old)).status).toBe(200);
    await a.post(`${HOME}/stop`, { dog });
    const answers = [await scan(old)];
    const back = await start();
    expect((back.body as unknown as MemberTags).dogs[0].page!.code).toBe(old);
    expect((await scan(old)).status).toBe(200);
    const lost = (await a.post(`${HOME}/lost`, { dog })).body as unknown as MemberTags;
    expect(lost.dogs[0].page).toMatchObject({ up: false, times: 0 });
    expect(lost.dogs[0].page!.code).not.toBe(old);
    answers.push(await scan(old), await scan(lost.dogs[0].page!.code), await scan("zzzzzzzzzzzzzzzz"), await scan("a"), await scan(null), await scan(old, "photo"));
    // Back up with a new code: the lost patch still opens nothing.
    await start();
    answers.push(await scan(old));
    for (const r of answers) expect([r.status, await r.json()]).toEqual([404, { error: "not_found" }]);
  });

  it("gives the photo only for the patch it was asked about", async () => {
    const code = await up(["care", "photo"]);
    const r = await scan(code, "photo");
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    tf.codeLie = "zzzzzzzzzzzzzzzz";
    expect((await scan(code, "photo")).status).toBe(502);
    expect((await scan(code)).status).toBe(502);
  });

  it("slows down someone guessing", async () => {
    let last = 0;
    for (let i = 0; i < 125 && last !== 429; i++) last = (await scan("zzzzzzzzzzzzzzzz")).status;
    expect(last).toBe(429);
  });
});

describe("the handler's page", () => {
  it("starts with nothing on it, and goes up only with something useful and the words agreed to", async () => {
    expect((await tags()).dogs[0].page).toBeNull();
    expect((await start()).body).toEqual({ error: "nothing_shown" });
    await save(["name", "owner"]);
    expect((await start()).body).toEqual({ error: "nothing_shown" });
    await save(["care"]);
    for (const agree of [undefined, "", "2020-01-01", true]) expect((await a.post(`${HOME}/start`, { dog, agree })).status).toBe(400);
    expect(tf.rows[0].up).toBe(false);
    expect((await start()).status).toBe(200);
  });

  it("refuses what it can't keep, before Salesforce hears of it", async () => {
    const n = tf.calls.length;
    for (const [body, error] of [
      [{ dog, shows: ["care"], ...TEXT, contact: CONTACT_A }, "bad_request"], [{ dog, shows: ["insurance"], ...TEXT }, "bad_request"], [{ dog, shows: ["care", "care"], ...TEXT }, "bad_request"], [{ dog, shows: "care", ...TEXT }, "bad_request"],
      [{ dog, shows: [], ...TEXT, care: "x".repeat(1001) }, "bad_request"], [{ dog, shows: [], ...TEXT, health: 5 }, "bad_request"],
      [{ dog, shows: [], ...TEXT, kinPhone: "call Sam" }, "bad_phone"], [{ dog, shows: [], ...TEXT, vetPhone: "((((((((" }, "bad_phone"], [{ dog: "a0XWK0000000DOGAAA", shows: [], ...TEXT }, "bad_dog"],
    ] as const) expect([(await a.post(`${HOME}/save`, body)).body, JSON.stringify(body).slice(0, 60)]).toEqual([{ error }, JSON.stringify(body).slice(0, 60)]);
    for (const over of [{ ends: "2026-02-30" }, { ends: "1999-01-01" }, { ends: "2099-01-01" }, { insurer: "x".repeat(81) }, { file: "x" }]) expect((await a.post(`${HOME}/insurance`, { dog, insurer: null, policy: null, phone: null, ends: null, ...over })).body).toEqual({ error: "bad_request" });
    expect(tf.calls.length).toBe(n);
  });

  it("keeps the insurance off the page", async () => {
    const r = await a.post(`${HOME}/insurance`, { dog, insurer: "Sample Mutual", policy: "UMB-000123", phone: "555-010-0103", ends: "2027-08-01" });
    expect((r.body as unknown as MemberTags).dogs[0].insurance).toEqual({ insurer: "Sample Mutual", policy: "UMB-000123", phone: "555-010-0103", ends: "2027-08-01" });
    expect(await (await scan(await up(ALL))).text()).not.toMatch(/Mutual|UMB|0103/);
  });

  it("is written in the activity log as a step only, and the code reaches no address", async () => {
    const code = await up(ALL);
    await scan(code);
    await a.post(`${HOME}/lost`, { dog });
    const log = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.dog_page' ORDER BY id").all<{ detail: string }>()).results;
    expect(log.map((x) => x.detail)).toEqual(["save", "start", "lost"]);
    expect(JSON.stringify(log)).not.toMatch(/Sam|chicken|0101|Hospital/);
    expect(JSON.stringify(log)).not.toContain(code);
    expect(tf.calls.filter((x) => x.url.includes(code))).toEqual([]);
    expect(new URL(tagUrl(APP, code)).pathname + new URL(tagUrl(APP, code)).search).toBe("/tag");
  });

  it("is shut everywhere until the switch is on", async () => {
    const code = await up(["care"]), off = make({ DOG_EMERGENCY: "0" });
    expect((await scan(code, "open", off)).status).toBe(404);
    expect((await scan(code, "photo", off)).status).toBe(404);
    const b = await member(off, "003WK0000000CCCCCC", "cy@example.org");
    expect(((await (await b.go("/api/member/session")).json()) as { tagOpen: boolean }).tagOpen).toBe(false);
    for (const p of [HOME, `${HOME}/card.pdf`, `${HOME}/record/${dog}.pdf`]) expect((await b.go(p)).status).toBe(503);
  });
});

describe("the papers", () => {
  it("the training record lists what is on record, and nothing staff wrote", async () => {
    const r = await a.go(`${HOME}/record/${dog}.pdf`);
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    const { words } = pdfWords(new Uint8Array(await r.arrayBuffer()));
    for (const s of ["Training record: Ranger", "Handler of Ranger", "Sample Mutual", "UMB-000123", "Public Access Test", "May 20, 2026", "Module 1: Sample module", "Sit, Down", "2 sessions", "80%", "Only evaluations with a plain pass"]) expect(words).toContain(s);
    expect(words).not.toMatch(/leak|Pat Staff|private note|\b91\b|\b88\b/);
  });

  it("the card names nobody and says it isn't proof", async () => {
    const r = await a.go(`${HOME}/card.pdf`);
    expect(r.status).toBe(200);
    const { words, pages } = pdfWords(dogCardPdf());
    expect(pages).toBe(2);
    expect(words).toMatch(/isn.t proof|not proof/i);
    expect(words).toContain("800-514-0301");
  });
});

describe("rules the app and Salesforce share", () => {
  it("lists the same parts, letters and limits", () => {
    expect(apex.match(/PARTS = new List<String>\{ ([^}]*) \}/)![1].replace(/'/g, "").split(", ")).toEqual(ALL);
    const letters = apex.match(/LETTERS = '([^']*)'/)![1];
    expect(letters).toHaveLength(32);
    for (const c of letters) expect(c.repeat(16)).toMatch(TAG_CODE);
  });
  it("knows a phone number", () => {
    for (const s of ["(555) 010-0101", "+1 555.010.0101", "555-010-0101 x12"]) expect(isPhone(s)).toBe(true);
    for (const s of ["911", "call me", "-------", ""]) expect(isPhone(s)).toBe(false);
    expect(telHref("(555) 010-0101 x12")).toBe("tel:5550100101");
  });
});
