import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, BREACHED, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, SF_SERVICE, lastCode, mails, notCode, outside, sha1 } from "./member-helpers";
import { PHOTO_PATH, pf, photoFake, resetPhotos, testJpeg } from "./photo-fake";
import { createInvite } from "../worker/member-store";
import { NOTICE_VERSION } from "../worker/types";
import { now, prune } from "../worker/session";
import { sha256Hex } from "../worker/crypto";

const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE });
const ANN = "ann@example.org";

const invite = async (contactId = CONTACT_A, email = ANN) => (await createInvite(e, { contactId, email, source: "staff" }))!;
const joinBody = (code: string, over: Record<string, unknown> = {}) => ({ email: ANN, code, password: GOOD_PW, accept: true, notices: NOTICE_VERSION, photo: GOOD_PHOTO, ...over });
async function joined(contactId = CONTACT_A, email = ANN): Promise<Browser> {
  const b = new Browser(e);
  const r = await b.post("/api/member/join", joinBody(await invite(contactId, email), { email }));
  expect(r).toEqual({ status: 200, body: { next: "home" } });
  return b;
}
const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;
/** Let every slow-down run out without waiting for real. */
const waitOut = () => env.DB.prepare("UPDATE throttle SET next_at = 0").run();

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "member_passkeys", "member_challenges", "throttle", "outbox", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  outside();
});
afterEach(() => vi.restoreAllMocks());

describe("creating an account", () => {
  it("opens an account bound to the invitation's Contact, once", async () => {
    const code = await invite();
    const b = new Browser(e);
    expect((await b.post("/api/member/join", joinBody(code))).body).toEqual({ next: "home" });
    expect([...b.jar.keys()].sort()).toEqual(["__Host-wcf_device", "__Host-wcf_member"]);
    const m = await env.DB.prepare("SELECT * FROM members").first<Record<string, unknown>>();
    expect(m).toMatchObject({ contact_id: CONTACT_A, notice_version: NOTICE_VERSION });
    expect(m!.adult_at).toBe(0); // age isn't asked
    // The code is used up, for anyone.
    expect((await new Browser(e).post("/api/member/join", joinBody(code))).body.error).toBe("bad_invite");
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(1);
  });

  it("ignores any Contact the browser sends", async () => {
    const b = new Browser(e);
    await b.post("/api/member/join", joinBody(await invite(), { contactId: CONTACT_B, contact_id: CONTACT_B }));
    expect((await env.DB.prepare("SELECT contact_id FROM members").first<{ contact_id: string }>())!.contact_id).toBe(CONTACT_A);
  });

  it("stores no readable email address, password or code", async () => {
    const code = await invite();
    const b = new Browser(e);
    await b.post("/api/member/join", joinBody(code));
    await b.go("/api/member/signout", { method: "POST" });
    await new Browser(e).post("/api/member/signin", { email: ANN, password: GOOD_PW });
    await new Browser(e).post("/api/member/reset", { email: ANN });
    for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "audit_log"]) {
      const dump = JSON.stringify((await env.DB.prepare(`SELECT * FROM ${t}`).all()).results).toLowerCase();
      expect(dump, t).not.toContain("ann@");
      expect(dump, t).not.toMatch(/quiet-river/i);
      if (t !== "throttle") expect(dump, t).not.toContain(`"${code}"`);
    }
    const hash = (await env.DB.prepare("SELECT pw_hash FROM members").first<{ pw_hash: string }>())!.pw_hash;
    expect(hash).toMatch(/^scrypt\$16384\$8\$5\$/);
  });

  it("needs the notices and a good password with no spaces; a refused password doesn't use the code up", async () => {
    const seen = outside();
    const code = await invite();
    const b = new Browser(e);
    const bad = async (over: Record<string, unknown>) => (await b.post("/api/member/join", joinBody(code, over))).body.error;
    expect(await bad({ accept: "yes" })).toBe("accept_required");
    for (const password of ["quiet river lantern 42", " Quiet-river-lantern-42", "Quiet-river-lantern-42 ", "quiet\u00a0river\tlantern42"])
      expect(await bad({ password })).toBe("password_spaces");
    expect(await bad({ password: "Short-1" })).toBe("password_short");
    expect(await bad({ password: "quiet-river-42" })).toBe("password_capital");
    expect(await bad({ password: "Quiet-river" })).toBe("password_number");
    expect(await bad({ password: "quiet-river" })).toBe("password_mix");
    expect(await bad({ password: "Aaaaaaaaaaaaaaa1" })).toBe("password_weak");
    expect(await bad({ password: "Ann@example.org1" })).toBe("password_weak");
    expect(await bad({ password: "WarriorsChoice1!" })).toBe("password_weak");
    expect(await bad({ password: "x".repeat(60) + "abcdefgh".repeat(20) })).toBe("password_long");
    expect(await bad({ email: "not an address" })).toBe("bad_email");
    for (let i = 0; i < 7; i++) expect(await bad({ password: BREACHED })).toBe("password_breached");
    // Only 5 characters of the password's hash ever leave the app.
    const asked = seen.filter((s) => s.url.includes("pwnedpasswords"));
    expect(new Set(asked.map((s) => s.url))).toEqual(new Set([`https://api.pwnedpasswords.com/range/${(await sha1(BREACHED)).slice(0, 5)}`]));
    expect((await b.post("/api/member/join", joinBody(code))).status).toBe(200);
  });

  it("needs a photo that can be used, and one that can't be used doesn't use the code up or reach Salesforce", async () => {
    resetPhotos();
    outside((u, init) => (u.pathname.startsWith(PHOTO_PATH) ? photoFake(u, init) : undefined));
    const code = await invite();
    const b = new Browser(e);
    const b64 = (x: Uint8Array) => btoa(Array.from(x, (n) => String.fromCharCode(n)).join(""));
    const tries: [string, unknown, string][] = [
      ["none", undefined, "photo_required"], ["empty", "", "photo_required"], ["not text", { photo: true }, "photo_required"],
      ["not base64", "%%%%", "bad_file"], ["not a jpeg", btoa("<svg onload=alert(1)>"), "bad_file"], ["cut short", b64(testJpeg(200, 200, { end: false })), "bad_file"],
      ["tiny", b64(testJpeg(32, 200)), "bad_size"], ["a strip", b64(testJpeg(1500, 100)), "bad_size"], ["too big", "A".repeat(1_333_340), "too_big"],
    ];
    for (const [why, photo, error] of tries) expect(await b.post("/api/member/join", joinBody(code, { photo })), why).toEqual({ status: 400, body: { error } });
    // A good photo with the wrong code goes nowhere either.
    expect((await b.post("/api/member/join", joinBody(notCode(code)))).body.error).toBe("bad_invite");
    expect(pf.calls).toEqual([]);
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(0);

    // The photo is on the invitation's own Contact, with nothing hidden left in it.
    const photo = b64(testJpeg(480, 480, { exif: "GPS 26.9342 -80.0942", after: [7, 7] }));
    expect((await b.post("/api/member/join", joinBody(code, { photo }))).status).toBe(200);
    expect(pf.calls.map((x) => [x.route, x.contact])).toEqual([["POST photo", CONTACT_A]]);
    expect(pf.photos.get(CONTACT_A)!.bytes).toEqual(testJpeg(480, 480));
  });

  it("opens no account while the photo can't be saved, and the same code works once it can", async () => {
    resetPhotos();
    let down: boolean | "dropped" = true;
    outside((u, init) => {
      if (!u.pathname.startsWith(PHOTO_PATH)) return undefined;
      if (down === "dropped") throw new TypeError("Network connection lost.");
      return down ? new Response("", { status: 500 }) : photoFake(u, init);
    });
    const code = await invite();
    const b = new Browser(e);
    // More times than a code has tries: none of them count.
    for (let i = 0; i < 7; i++) expect(await b.post("/api/member/join", joinBody(code))).toEqual({ status: 503, body: { error: "photo_unsaved" } });
    // The connection itself drops: the same words, not "Something went wrong on our side".
    down = "dropped";
    expect(await b.post("/api/member/join", joinBody(code))).toEqual({ status: 503, body: { error: "photo_unsaved" } });
    down = false;
    pf.refuse = "bad_file";
    expect(await b.post("/api/member/join", joinBody(code))).toEqual({ status: 400, body: { error: "bad_file" } });
    pf.refuse = null;
    pf.answerAs = CONTACT_B; // Salesforce answers for someone else
    expect((await b.post("/api/member/join", joinBody(code))).body.error).toBe("photo_unsaved");
    pf.answerAs = null;
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(0);
    expect([...b.jar.keys()]).toEqual([]);
    // Without the Salesforce connection there is nowhere to put a photo, so no account opens.
    expect((await new Browser(makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP })).post("/api/member/join", joinBody(code))).body.error).toBe("photo_unsaved");
    expect((await b.post("/api/member/join", joinBody(code))).status).toBe(200);
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(1);
  });

  it("won't accept a password it could not check", async () => {
    outside(undefined, { breachDown: true });
    const code = await invite();
    const b = new Browser(e);
    expect((await b.post("/api/member/join", joinBody(code))).body.error).toBe("password_check_unavailable");
    outside();
    expect((await b.post("/api/member/join", joinBody(code))).status).toBe(200);
  });

  it("gives the same answer for a wrong code, an expired code and no invitation", async () => {
    const code = await invite();
    const b = new Browser(e);
    const wrong = await b.post("/api/member/join", joinBody(notCode(code)));
    const none = await b.post("/api/member/join", joinBody(code, { email: "nobody@example.org" }));
    await env.DB.exec("UPDATE member_invites SET code_expires_at = 1");
    const old = await b.post("/api/member/join", joinBody(code));
    expect(wrong).toEqual({ status: 400, body: { error: "bad_invite" } });
    expect(none).toEqual(wrong);
    expect(old).toEqual(wrong);
  });

  it("ends a code after 5 wrong tries, and a new one can always be sent", async () => {
    const code = await invite();
    const b = new Browser(e);
    for (let i = 1; i <= 5; i++) expect((await b.post("/api/member/join", joinBody(notCode(code, i)))).body.error).toBe("bad_invite");
    expect((await b.post("/api/member/join", joinBody(code))).status).toBe(429);
    await waitOut();
    expect((await b.post("/api/member/join", joinBody(code))).body.error).toBe("bad_invite");
    await waitOut();
    expect((await b.post("/api/member/join/resend", { email: ANN })).body).toEqual({ ok: true });
    expect((await b.post("/api/member/join", joinBody(await lastCode(e, ANN)))).status).toBe(200);
  });

  it("resends only to an address with a live invitation, and answers the same either way", async () => {
    await invite();
    await env.DB.exec("UPDATE member_invites SET code_expires_at = 1"); // ran out: the person can renew it
    const b = new Browser(e);
    expect(await b.post("/api/member/join/resend", { email: ANN })).toEqual(await b.post("/api/member/join/resend", { email: "nobody@example.org" }));
    expect((await mails(e)).map((m) => m.to)).toEqual([ANN]);
  });

  it("two requests with the same code make one account", async () => {
    const code = await invite();
    const r = await Promise.all([1, 2, 3].map(() => new Browser(e).post("/api/member/join", joinBody(code))));
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(1);
  });

  it("never gives one address or one Contact two accounts", async () => {
    await joined();
    const saved = outside(); // a second try never touches anyone's photo
    const other = await createInvite(e, { contactId: CONTACT_B, email: ANN, source: "staff" });
    expect((await new Browser(e).post("/api/member/join", joinBody(other!))).body.error).toBe("already_joined");
    const again = await createInvite(e, { contactId: CONTACT_A, email: "ann2@example.org", source: "staff" });
    expect((await new Browser(e).post("/api/member/join", joinBody(again!, { email: "ann2@example.org" }))).body.error).toBe("already_joined");
    expect(saved.filter((s) => s.url.includes(PHOTO_PATH))).toEqual([]);
    // And two Contacts can't hold a live invitation at the same address.
    expect(await createInvite(e, { contactId: CONTACT_A, email: "two@example.org", source: "staff" })).toMatch(/^\d{6}$/);
    expect(await createInvite(e, { contactId: CONTACT_B, email: "two@example.org", source: "staff" })).toBeNull();
  });
});

describe("signing in", () => {
  it("asks a new device for an emailed code, then remembers it", async () => {
    await joined();
    const b = new Browser(e);
    expect((await b.post("/api/member/signin", { email: " Ann@Example.org ", password: GOOD_PW })).body).toEqual({ next: "code" });
    expect(b.jar.has("__Host-wcf_member")).toBe(false);
    expect((await b.go("/api/member/session")).status).toBe(401);
    const code = await lastCode(e, ANN);
    expect((await b.post("/api/member/code", { code: notCode(code) })).body.error).toBe("bad_code");
    expect((await b.post("/api/member/code", { code: `${code.slice(0, 3)} ${code.slice(3)}` })).body).toEqual({ next: "home" });
    expect((await b.go("/api/member/session")).status).toBe(200);
    await b.post("/api/member/signout");
    expect((await b.go("/api/member/session")).status).toBe(401);
    expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "home" });
  });

  it("stays known to every account used in one browser, so going from one to another asks for no new code", async () => {
    const BEA = "bea@example.org";
    await joined();
    await joined(CONTACT_B, BEA);
    const b = new Browser(e);
    const first = async (email: string) => {
      expect((await b.post("/api/member/signin", { email, password: GOOD_PW })).body).toEqual({ next: "code" });
      expect((await b.post("/api/member/code", { code: await lastCode(e, email) })).body).toEqual({ next: "home" });
    };
    await first(ANN);
    await first(BEA); // knowing Ann's account says nothing for Bea's
    const sent = (await mails(e)).length;
    for (const email of [ANN, BEA, ANN, BEA]) {
      await b.post("/api/member/signout");
      expect((await b.post("/api/member/signin", { email, password: GOOD_PW })).body, email).toEqual({ next: "home" });
    }
    expect((await mails(e)).length).toBe(sent);
    // Forgetting one account's devices leaves the other's alone.
    expect((await b.post("/api/member/signout-everywhere")).status).toBe(200); // signed in as Bea
    expect((await b.post("/api/member/signin", { email: BEA, password: GOOD_PW })).body).toEqual({ next: "code" });
    expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "home" });
  });

  it("keeps no more than 10 accounts in one browser, the newest first, and drops ones that ended", async () => {
    await joined();
    const b = new Browser(e), id = (await env.DB.prepare("SELECT id FROM members").first<{ id: string }>())!.id;
    const old = Array.from({ length: 12 }, (_, i) => String(i).padStart(43, "x"));
    const t = now();
    for (const [i, raw] of old.entries()) await env.DB.prepare("INSERT INTO member_devices (id_hash, member_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(raw), `other-${i}`, t, i === 1 ? t - 91 * 86400 : t).run();
    b.jar.set("__Host-wcf_device", ["not a token", ...old].join("."));
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    await b.post("/api/member/code", { code: await lastCode(e, ANN) });
    const kept = b.jar.get("__Host-wcf_device")!.split(".");
    expect(kept.length).toBeLessThanOrEqual(10);
    expect(await count(`SELECT COUNT(*) n FROM member_devices WHERE id_hash = '${await sha256Hex(kept[0])}' AND member_id = '${id}'`)).toBe(1);
    expect(kept).toContain(old[0]);
    expect(kept).not.toContain(old[1]);
    expect(kept).not.toContain(old[11]);
  });

  it("doesn't remember a shared computer", async () => {
    await joined();
    const b = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    await b.post("/api/member/code", { code: await lastCode(e, ANN), shared: true });
    expect(b.jar.has("__Host-wcf_device")).toBe(false);
    await b.post("/api/member/signout");
    expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
  });

  it("a code works only in the browser that asked for it, only once, and only for signing in", async () => {
    await joined();
    const b = new Browser(e), thief = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    const code = await lastCode(e, ANN);
    expect((await thief.post("/api/member/code", { code })).body.error).toBe("code_expired");
    expect((await b.post("/api/member/reset/finish", { code, password: "Another-good-phrase-7" })).body.error).toBe("code_expired");
    const kept = b.jar.get("__Host-wcf_code")!;
    expect((await b.post("/api/member/code", { code })).status).toBe(200);
    thief.jar.set("__Host-wcf_code", kept);
    expect((await thief.post("/api/member/code", { code })).body.error).toBe("code_expired");
  });

  it("ends a code after 5 wrong tries; sending it again gives a fresh one", async () => {
    await joined();
    const b = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    const first = await lastCode(e, ANN);
    for (let i = 1; i <= 5; i++) { await waitOut(); expect((await b.post("/api/member/code", { code: notCode(first, i) })).body.error).toBe("bad_code"); }
    await waitOut();
    expect((await b.post("/api/member/code", { code: first })).body.error).toBe("code_expired");
    await waitOut();
    expect((await b.post("/api/member/code/resend")).body).toEqual({ ok: true });
    expect((await b.post("/api/member/code", { code: await lastCode(e, ANN) })).status).toBe(200);
  });

  it("has nothing to send again once the 15 minutes are over, and says to sign in again instead", async () => {
    await joined();
    const b = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    await env.DB.prepare("UPDATE member_codes SET expires_at = ?").bind(now() - 1).run();
    const sent = (await mails(e)).length;
    // The page reads "code_expired" as: choose "Send the code again". From that very button it would go round in a circle.
    expect(await b.post("/api/member/code/resend")).toEqual({ status: 400, body: { error: "signin_again" } });
    b.jar.delete("__Host-wcf_code"); // the browser lets the cookie go after 15 minutes too
    expect(await b.post("/api/member/code/resend")).toEqual({ status: 400, body: { error: "signin_again" } });
    expect((await mails(e)).length).toBe(sent);
    // Signing in again is what sends a new code, and that one works.
    expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
    expect((await b.post("/api/member/code", { code: await lastCode(e, ANN) })).body).toEqual({ next: "home" });
  });

  it("never says whether an address has an account", async () => {
    await joined();
    const b = new Browser(e);
    const wrong = await b.post("/api/member/signin", { email: ANN, password: "not the right one" });
    const none = await b.post("/api/member/signin", { email: "nobody@example.org", password: "not the right one" });
    expect(wrong).toEqual({ status: 400, body: { error: "bad_signin" } });
    expect(none).toEqual(wrong);
    expect(await b.post("/api/member/reset", { email: ANN })).toEqual(await b.post("/api/member/reset", { email: "nobody@example.org" }));
    expect((await mails(e)).map((m) => m.to)).toEqual([ANN]);
    // The next step looks the same too, right up to running out of tries.
    const has = new Browser(e), hasNot = new Browser(e);
    await has.post("/api/member/reset", { email: ANN });
    await hasNot.post("/api/member/reset", { email: "nobody2@example.org" });
    const code = await lastCode(e, ANN);
    for (let i = 1; i <= 6; i++) {
      await waitOut();
      const body = { code: notCode(code, i), password: "Another-good-phrase-7" };
      expect(await has.post("/api/member/reset/finish", body)).toEqual(await hasNot.post("/api/member/reset/finish", body));
    }
  });

  it("slows wrong passwords down, never locks out, and never slows the owner's own device", async () => {
    const owner = await joined();
    await owner.post("/api/member/signout");
    const stranger = new Browser(e, APP, "198.51.100.9");
    const guess = () => stranger.post("/api/member/signin", { email: ANN, password: "a wrong password" });
    for (let i = 0; i < 5; i++) expect((await guess()).status).toBe(400);
    const w = await guess();
    expect(w.status).toBe(429);
    expect(w.body).toMatchObject({ error: "slow_down" });
    expect(w.body.seconds as number).toBeGreaterThan(20);
    expect(w.body.seconds as number).toBeLessThanOrEqual(30);
    // Even the right password waits for a stranger, but the owner's known device isn't held up.
    expect((await stranger.post("/api/member/signin", { email: ANN, password: GOOD_PW })).status).toBe(429);
    expect((await owner.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "home" });
    // The wait grows, tops out at 15 minutes, and always ends.
    for (let i = 0; i < 12; i++) { await waitOut(); await guess(); }
    const top = await guess();
    expect(top.body.seconds as number).toBeGreaterThan(600);
    expect(top.body.seconds as number).toBeLessThanOrEqual(900);
    await waitOut();
    expect((await stranger.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
  }, 20_000); // about 20 real password checks: 4-6 s on a CI runner, over vitest's 5 s default

  it("never counts a right password as a guess, so a device that isn't remembered can sign in as often as it likes", async () => {
    await joined();
    await env.DB.exec("DELETE FROM throttle"); // creating the account counted the photo it saved: start from nothing
    const signIn = async () => {
      const b = new Browser(e, APP, "203.0.113.77");
      const r = await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
      return r.status === 200 ? (await b.post("/api/member/code", { code: await lastCode(e, ANN), shared: true })).status : r.status;
    };
    expect(await signIn()).toBe(200);
    // As after 100 such sign-ins with no quiet day between them: whatever one sign-in left counted, a hundred times over.
    await env.DB.prepare("UPDATE throttle SET tries = tries * 100").run();
    expect(await signIn()).toBe(200);
    expect(await signIn()).toBe(200); // nobody typed a wrong password, so nobody is told to wait
    expect(await count("SELECT COALESCE(SUM(tries), 0) n FROM throttle")).toBe(0);
  });

  it("a stranger can't hold the owner up on a new device either", async () => {
    await joined();
    const stranger = new Browser(e, APP, "198.51.100.9"), owner = new Browser(e, APP, "203.0.113.50");
    // The stranger keeps at it: wrong passwords, reset emails, wrong reset codes.
    for (let i = 0; i < 20; i++) {
      await stranger.post("/api/member/signin", { email: ANN, password: "a wrong password" });
      await stranger.post("/api/member/reset", { email: ANN });
      await stranger.post("/api/member/reset/finish", { code: "000000", password: "Another-good-phrase-7" });
    }
    expect((await stranger.post("/api/member/reset", { email: ANN })).status).toBe(429);
    expect((await owner.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
    expect((await owner.post("/api/member/code", { code: await lastCode(e, ANN) })).body).toEqual({ next: "home" });
    const forgot = new Browser(e, APP, "203.0.113.51");
    expect((await forgot.post("/api/member/reset", { email: ANN })).status).toBe(200);
    expect((await forgot.post("/api/member/reset/finish", { code: await lastCode(e, ANN), password: "Another-good-phrase-7" })).status).toBe(200);
  });

  it("counts a whole IPv6 network as one, however the address is written", async () => {
    await joined();
    const r: number[] = [];
    for (const ip of ["2001:db8:1:2::1", "2001:0db8:0001:0002:aaaa::9", "2001:DB8:1:2:0:0:0:7", "2001:db8:1:2:ffff:1:2:3", "2001:db8:1:2::5", "2001:db8:1:2::6"])
      r.push((await new Browser(e, APP, ip).post("/api/member/signin", { email: ANN, password: "a wrong password" })).status);
    expect(r).toEqual([400, 400, 400, 400, 400, 429]);
    expect((await new Browser(e, APP, "2001:db8:1:3::1").post("/api/member/signin", { email: ANN, password: "a wrong password" })).status).toBe(400);
  });

  it("many guesses at once can't slip past the slow-down", async () => {
    await joined();
    const r = await Promise.all(Array.from({ length: 12 }, () => new Browser(e).post("/api/member/signin", { email: ANN, password: "a wrong password" })));
    expect(r.filter((x) => x.status === 400).length).toBeLessThanOrEqual(5);
  });

  it("limits how many emails one address can be sent", async () => {
    await joined();
    const b = new Browser(e);
    const got: number[] = [];
    for (let i = 0; i < 5; i++) got.push((await b.post("/api/member/reset", { email: ANN })).status);
    expect(got).toEqual([200, 200, 200, 429, 429]);
  });
});

describe("resetting a password", () => {
  it("changes it by emailed code, signs every other browser out, and says so by email", async () => {
    const phone = await joined();
    const b = new Browser(e);
    await b.post("/api/member/reset", { email: ANN });
    const code = await lastCode(e, ANN), fresh = "Another-good-phrase-7";
    expect((await b.post("/api/member/reset/finish", { code, password: BREACHED })).body.error).toBe("password_breached");
    expect((await b.post("/api/member/reset/finish", { code, password: "short" })).body.error).toBe("password_short");
    expect((await b.post("/api/member/reset/finish", { code, password: "another good phrase 7" })).body.error).toBe("password_spaces");
    expect((await b.post("/api/member/reset/finish", { code, password: fresh })).body).toEqual({ next: "home" });
    expect((await b.go("/api/member/session")).status).toBe(200);
    expect((await phone.go("/api/member/session")).status).toBe(401);
    expect((await mails(e))[0]).toMatchObject({ to: ANN, subject: "Your WCF password was changed" });
    expect((await phone.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body.error).toBe("bad_signin");
    expect((await phone.post("/api/member/signin", { email: ANN, password: fresh })).body).toEqual({ next: "code" }); // its device was forgotten too
  });

  it("a sign-in code can't reset a password", async () => {
    await joined();
    const b = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    const code = await lastCode(e, ANN);
    expect((await b.post("/api/member/reset/finish", { code, password: "Another-good-phrase-7" })).body.error).toBe("code_expired");
  });
});

describe("sessions", () => {
  it("end after 30 quiet minutes and after 12 hours, whatever happens", async () => {
    const b = await joined();
    await env.DB.prepare("UPDATE member_sessions SET last_seen_at = ?").bind(now() - 1801).run();
    expect(await (await b.go("/api/member/session")).json()).toEqual({ error: "idle" });
    const c2 = new Browser(e);
    c2.jar = new Map((await joined(CONTACT_B, "bo@example.org")).jar);
    await env.DB.prepare("UPDATE member_sessions SET created_at = ?, last_seen_at = ?").bind(now() - 43201, now()).run();
    expect(await (await c2.go("/api/member/session")).json()).toEqual({ error: "expired" });
  });

  it("tell the page how much quiet time is really left, so \"Stay signed in\" works for as long as the page offers it", async () => {
    const b = await joined();
    const left = async () => (await (await b.go("/api/member/session")).json<{ idleSeconds: number }>()).idleSeconds;
    // The page counts down from this answer. Here it asks 50 seconds after another call, which is too soon for the time to
    // be noted again: the sign-in's 30 minutes began 50 seconds ago, and the answer says so instead of a whole 30 minutes.
    await env.DB.exec("UPDATE member_sessions SET last_seen_at = last_seen_at - 50");
    const first = await left();
    expect(first).toBeGreaterThanOrEqual(1745);
    expect(first).toBeLessThanOrEqual(1750);
    // Nothing more was written down for it: the time noted is still the one from 50 seconds ago.
    const noted = await env.DB.prepare("SELECT last_seen_at AS t FROM member_sessions").first<{ t: number }>();
    expect(Math.floor(Date.now() / 1000) - noted!.t).toBeGreaterThanOrEqual(50);
    // With a minute left of what it was told, the member presses "Stay signed in": the sign-in is still on, the press is
    // noted, and the 30 minutes are whole again.
    await env.DB.exec(`UPDATE member_sessions SET last_seen_at = last_seen_at - ${first - 60}`);
    expect(await left()).toBe(1800);
    // Told the whole 30 minutes the first time, the page would have offered the button until now, after the sign-in ended.
    await env.DB.exec("UPDATE member_sessions SET last_seen_at = last_seen_at - 1801");
    expect(await (await b.go("/api/member/session")).json()).toEqual({ error: "idle" });
  });

  it("signing out everywhere ends every browser and forgets every device", async () => {
    const a = await joined();
    const b = new Browser(e);
    await b.post("/api/member/signin", { email: ANN, password: GOOD_PW });
    await b.post("/api/member/code", { code: await lastCode(e, ANN) });
    expect((await b.post("/api/member/signout-everywhere")).status).toBe(200);
    expect((await a.go("/api/member/session")).status).toBe(401);
    expect(await count("SELECT COUNT(*) n FROM member_devices")).toBe(0);
  });

  it("changes need the app's own header and address", async () => {
    const b = await joined();
    expect((await b.go("/api/member/signout", { method: "POST", write: false })).status).toBe(403);
    expect((await b.go("/api/member/signin", { method: "POST", body: { email: ANN, password: GOOD_PW }, headers: { Origin: "https://evil.example" } })).status).toBe(403);
    expect((await b.go("/api/member/session")).status).toBe(200);
  });

  it("asks members to accept changed notices, and records which version", async () => {
    const b = await joined();
    const changed = async () => (await (await b.go("/api/member/session")).json<{ noticesChanged: boolean }>()).noticesChanged;
    expect(await changed()).toBe(false);
    await env.DB.exec("UPDATE members SET notice_version = '2026-01-01'");
    expect(await changed()).toBe(true);
    // A page that asked about an older version, or doesn't say which: nothing is recorded, and they are asked again.
    for (const old of [{ notices: "2026-01-01" }, {}, undefined]) expect(await b.post("/api/member/notices", old)).toEqual({ status: 409, body: { error: "notices_changed" } });
    expect(await changed()).toBe(true);
    expect((await b.post("/api/member/notices", { notices: NOTICE_VERSION })).status).toBe(200);
    expect(await changed()).toBe(false);
    expect((await env.DB.prepare("SELECT notice_version FROM members").first<{ notice_version: string }>())!.notice_version).toBe(NOTICE_VERSION);
  });

  it("an account opened from a page with the older notices is asked about the new ones", async () => {
    for (const [i, [said, kept]] of ([["2026-01-01.2", "2026-01-01.2"], [undefined, "unknown"], ["<b>", "unknown"], [NOTICE_VERSION, NOTICE_VERSION]] as const).entries()) {
      const contact = `003WK00000${i}NOTEWAA`, email = `note${i}@example.org`, b = new Browser(e, APP, `198.51.100.${i + 1}`);
      expect((await b.post("/api/member/join", joinBody(await invite(contact, email), { email, notices: said }))).status).toBe(200);
      expect((await env.DB.prepare("SELECT notice_version FROM members WHERE contact_id = ?").bind(contact).first<{ notice_version: string }>())!.notice_version).toBe(kept);
      expect(await (await b.go("/api/member/session")).json()).toMatchObject({ noticesChanged: kept !== NOTICE_VERSION, notices: NOTICE_VERSION });
    }
  });

  it("the sample sign-in exists only on localhost with sample data", async () => {
    expect((await new Browser(e).go("/api/member/sample")).status).toBe(404);
    expect((await new Browser(makeEnv({ DEV_MOCK: "1" })).go("/api/member/sample")).status).toBe(404);
    expect((await new Browser(makeEnv({ DEV_MOCK: "0" }), "http://localhost:5173").go("/api/member/sample")).status).toBe(404);
    const b = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    expect((await b.go("/api/member/sample")).headers.get("location")).toBe("/member");
    expect(await (await b.go("/api/member/home")).json()).toMatchObject({ firstName: "Sample" });
  });

  it("cookies are locked down", async () => {
    const r = await new Browser(e).go("/api/member/join", { body: joinBody(await invite()) });
    for (const line of (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie()) {
      expect(line).toMatch(/^__Host-/);
      expect(line).toContain("HttpOnly");
      expect(line).toContain("Secure");
      expect(line).toContain("SameSite=Lax");
    }
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 'not set up' without its key", async () => {
    const off = new Browser(makeEnv({ DEV_MOCK: "0", MEMBER_KEY: undefined }));
    expect(await off.post("/api/member/signin", { email: ANN, password: GOOD_PW })).toEqual({ status: 503, body: { error: "not_set_up" } });
  });

  it("the daily clean-up removes what has run out and keeps accounts and open reviews", async () => {
    await joined();
    await invite(CONTACT_B, "bo@example.org");
    await env.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, source, status, created_at) VALUES ('r', ?, 'x', 'form', 'review', 1)").bind(CONTACT_B).run();
    await new Browser(e).post("/api/member/reset", { email: ANN });
    await new Browser(e).post("/api/member/passkey/start");
    for (const [t, col] of [["member_sessions", "last_seen_at"], ["member_devices", "last_seen_at"], ["member_codes", "expires_at"], ["member_challenges", "expires_at"], ["throttle", "updated_at"], ["outbox", "at"], ["member_invites", "created_at"]]) await env.DB.exec(`UPDATE ${t} SET ${col} = 1`);
    await prune(e);
    for (const t of ["member_sessions", "member_devices", "member_codes", "member_challenges", "throttle", "outbox"]) expect(await count(`SELECT COUNT(*) n FROM ${t}`), t).toBe(0);
    expect(await count("SELECT COUNT(*) n FROM member_invites WHERE status = 'review'")).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM member_invites")).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(1);
  });
});
