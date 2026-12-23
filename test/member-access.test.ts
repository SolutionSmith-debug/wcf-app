// A member's sign-in security: the bot check on creating an account and choosing a new password, the signed-in
// devices list with "sign out this device", and optional passkeys.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, GOOD_PHOTO, GOOD_PW, SF_SERVICE, lastCode, mails, outside } from "./member-helpers";
import { SoftPasskey, cbor } from "./passkey-fake";
import { createInvite } from "../worker/member-store";
import { deviceLabel } from "../worker/member-store";
import { cborItem, derToRaw } from "../worker/webauthn";
import { SITEVERIFY } from "../worker/turnstile";
import { now } from "../worker/session";
import type { Env } from "../worker/types";

const ANN = "ann@example.org";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LINUX_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

const plain = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE });
const guarded = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, TURNSTILE_SITE_KEY: "0x4AAAAAAAtestSiteKey", TURNSTILE_SECRET: "turnstile-secret-test" });

const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;
async function joined(e: Env = plain, ua = IPHONE, email = ANN, contactId = CONTACT_A, extra: Record<string, unknown> = {}): Promise<Browser> {
  const b = new Browser(e, APP, "203.0.113.7", ua);
  const code = (await createInvite(e, { contactId, email, source: "staff" }))!;
  const r = await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO, ...extra });
  expect(r).toEqual({ status: 200, body: { next: "home" } });
  return b;
}
/** A second browser signing in with the password and the emailed code. */
async function signInElsewhere(ua: string, shared = false, e: Env = plain): Promise<Browser> {
  const b = new Browser(e, APP, "198.51.100.9", ua);
  expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
  expect((await b.post("/api/member/code", { code: await lastCode(e, ANN), shared })).body).toEqual({ next: "home" });
  return b;
}
const signedIn = async (b: Browser) => (await b.go("/api/member/session")).status === 200;
const audit = async () => (await env.DB.prepare("SELECT action, outcome, detail FROM audit_log ORDER BY id").all<{ action: string; outcome: string; detail: string | null }>()).results;

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "member_passkeys", "member_challenges", "throttle", "outbox", "app_state", "audit_log"]) {
    await env.DB.exec(`DELETE FROM ${t}`);
  }
});
afterEach(() => vi.restoreAllMocks());

// ── the bot check ────────────────────────────────────────────────────────────

/** Cloudflare's siteverify, as it answers for each made-up token. */
function cloudflare(seen: { body: Record<string, unknown> }[] = []) {
  return outside((u, init) => {
    if (u.href !== SITEVERIFY) return undefined;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    seen.push({ body });
    const token = String(body.response);
    if (token === "down") return new Response("", { status: 500 });
    if (token === "secret-trouble") return new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-secret"] }));
    if (token === "bad") return new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }));
    const [action, host] = token.split("@");
    return new Response(JSON.stringify({ success: true, action, hostname: host ?? "app.warriorschoice.org", challenge_ts: new Date().toISOString() }));
  });
}

describe("the bot check on creating an account and choosing a new password", () => {
  it("is off until its keys are set, and then the page is told only the site key", async () => {
    outside();
    expect(await (await new Browser(plain).go("/api/member/bot-check")).json()).toEqual({ siteKey: null });
    const r = await new Browser(guarded).go("/api/member/bot-check");
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({ siteKey: "0x4AAAAAAAtestSiteKey" });
    expect(text).not.toContain("turnstile-secret");
    // With only the secret, the check is still on: there is just no key to show, so nothing gets through.
    const half = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, TURNSTILE_SECRET: "turnstile-secret-test" });
    expect(await (await new Browser(half).go("/api/member/bot-check")).json()).toEqual({ siteKey: null });
    expect((await new Browser(half).post("/api/member/reset", { email: ANN })).body.error).toBe("bot_check");
    // Sample data on localhost never asks.
    const local = makeEnv({ DEV_MOCK: "1", TURNSTILE_SITE_KEY: "0x4AAAAAAAtestSiteKey", TURNSTILE_SECRET: "turnstile-secret-test" });
    expect(await (await new Browser(local, "http://localhost:5173").go("/api/member/bot-check")).json()).toEqual({ siteKey: null });
  });

  it("creating an account needs a token Cloudflare accepts, made on that form for this site", async () => {
    const seen: { body: Record<string, unknown> }[] = [];
    cloudflare(seen);
    const code = (await createInvite(guarded, { contactId: CONTACT_A, email: ANN, source: "staff" }))!;
    const b = new Browser(guarded);
    const join = (botToken?: unknown) => b.post("/api/member/join", { email: ANN, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO, ...(botToken === undefined ? {} : { botToken }) });
    expect(await join()).toEqual({ status: 400, body: { error: "bot_check" } });
    expect(await join("x".repeat(2049))).toEqual({ status: 400, body: { error: "bot_check" } });
    expect(seen).toHaveLength(0); // nothing to ask Cloudflare about
    expect((await join("bad")).body.error).toBe("bot_check");
    expect((await join("reset")).body.error).toBe("bot_check"); // made on the new-password form
    expect((await join("join@evil.example")).body.error).toBe("bot_check"); // made on another site with the key
    expect(await join("down")).toEqual({ status: 503, body: { error: "bot_check_unavailable" } });
    expect(await join("secret-trouble")).toEqual({ status: 503, body: { error: "bot_check_unavailable" } });
    expect(await count("SELECT COUNT(*) n FROM members")).toBe(0);
    // None of those used up the invitation code.
    expect(await join("join")).toEqual({ status: 200, body: { next: "home" } });
    const last = seen.at(-1)!.body;
    expect(last).toMatchObject({ secret: "turnstile-secret-test", response: "join", remoteip: "203.0.113.7" });
    expect(typeof last.idempotency_key).toBe("string");
  });

  it("asking for a code again and for a new password need one too, and nothing is emailed without it", async () => {
    cloudflare();
    await createInvite(guarded, { contactId: CONTACT_A, email: ANN, source: "staff" });
    const before = (await mails(guarded)).length;
    const b = new Browser(guarded);
    expect((await b.post("/api/member/join/resend", { email: ANN })).body.error).toBe("bot_check");
    expect((await b.post("/api/member/reset", { email: ANN })).body.error).toBe("bot_check");
    expect((await b.post("/api/member/reset", { email: ANN, botToken: "join" })).body.error).toBe("bot_check");
    expect((await mails(guarded)).length).toBe(before);
    expect((await b.post("/api/member/join/resend", { email: ANN, botToken: "join" })).body).toEqual({ ok: true });
    expect((await b.post("/api/member/reset", { email: ANN, botToken: "reset" })).body).toEqual({ ok: true });
  });

  it("signing in doesn't ask, and the password slow-downs still apply first", async () => {
    cloudflare();
    await joined(guarded, IPHONE, ANN, CONTACT_A, { botToken: "join" });
    const b = new Browser(guarded);
    expect((await b.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
  });
});

// ── signed-in devices ────────────────────────────────────────────────────────

interface Device { ref: string; label: string; here: boolean; signedIn: boolean; remembered: boolean; since: string; lastActive: string }
const devices = async (b: Browser) => ((await (await b.go("/api/member/devices")).json()) as { devices: Device[] }).devices;

describe("signed-in devices", () => {
  it("lists each device once with a rough name, marks this one, and shows nothing that identifies the device", async () => {
    outside();
    const phone = await joined();
    await signInElsewhere(WINDOWS);
    await signInElsewhere(LINUX_FIREFOX, true);
    const list = await devices(phone);
    // This device first, then the rest by when they were last used (the same second here, so by name to compare).
    expect(list[0]).toMatchObject({ label: "Safari on iPhone", here: true, signedIn: true, remembered: true });
    expect(list.slice(1).map((d) => [d.label, d.here, d.signedIn, d.remembered]).sort()).toEqual([
      ["Chrome on Windows", false, true, true],
      ["Firefox on Linux", false, true, false],
    ]);
    const raw = JSON.stringify(list);
    for (const leak of ["Mozilla", "203.0.113", "198.51.100", "Win64"]) expect(raw).not.toContain(leak);
    const hashes = (await env.DB.prepare("SELECT id_hash FROM member_sessions UNION SELECT id_hash FROM member_devices").all<{ id_hash: string }>()).results;
    for (const h of hashes) expect(raw).not.toContain(h.id_hash);
    // The browser string itself is never stored.
    for (const t of ["member_sessions", "member_devices"]) expect(JSON.stringify((await env.DB.prepare(`SELECT * FROM ${t}`).all()).results)).not.toContain("Mozilla");
  });

  it("names browsers and systems from a fixed list", () => {
    expect(deviceLabel(IPHONE)).toBe("Safari on iPhone");
    expect(deviceLabel(WINDOWS)).toBe("Chrome on Windows");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).toBe("Edge on Windows");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36")).toBe("Samsung Internet on Android");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1")).toBe("Chrome on iPhone");
    expect(deviceLabel("curl/8.5.0")).toBe("Unknown device");
    expect(deviceLabel(undefined)).toBe("Unknown device");
  });

  it("signing out another device ends it there, and a remembered one needs an emailed code again", async () => {
    outside();
    const phone = await joined();
    const pc = await signInElsewhere(WINDOWS);
    const library = await signInElsewhere(LINUX_FIREFOX, true);
    let list = await devices(phone);
    const r = await phone.post("/api/member/devices/signout", { ref: list.find((d) => d.label === "Chrome on Windows")!.ref });
    expect(r.status).toBe(200);
    expect(r.body.here).toBe(false);
    expect((r.body.devices as Device[]).map((d) => d.label)).toEqual(["Safari on iPhone", "Firefox on Linux"]);
    expect(await signedIn(pc)).toBe(false);
    expect(await signedIn(phone)).toBe(true);
    expect((await pc.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
    // A sign-in that wasn't remembered just ends.
    list = await devices(phone);
    await phone.post("/api/member/devices/signout", { ref: list.find((d) => d.label === "Firefox on Linux")!.ref });
    expect(await signedIn(library)).toBe(false);
    const logs = await audit();
    expect(logs.filter((l) => l.action === "member.signout").map((l) => l.detail)).toEqual(["another device", "another device"]);
  });

  it("signing out this device signs out here and forgets it", async () => {
    outside();
    const phone = await joined();
    const r = await phone.post("/api/member/devices/signout", { ref: (await devices(phone))[0].ref });
    expect(r.body).toEqual({ here: true, devices: [] });
    expect(phone.jar.has("__Host-wcf_member")).toBe(false);
    expect(phone.jar.has("__Host-wcf_device")).toBe(false);
    expect(await signedIn(phone)).toBe(false);
    expect((await phone.post("/api/member/signin", { email: ANN, password: GOOD_PW })).body).toEqual({ next: "code" });
  });

  it("takes only a ref from the member's own list, and nothing else", async () => {
    outside();
    const phone = await joined();
    const ref = (await devices(phone))[0].ref;
    expect((await phone.go("/api/member/devices?member=x")).status).toBe(400);
    for (const body of [{}, { ref: "x" }, { ref, extra: 1 }, { ref: ref.toUpperCase() }, { id: ref }]) {
      expect((await phone.post("/api/member/devices/signout", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await phone.go("/api/member/devices/signout?x=1", { method: "POST", body: { ref } })).status).toBe(400);
    expect((await phone.post("/api/member/devices/signout", { ref: "0".repeat(32) })).status).toBe(404);
    expect(await signedIn(phone)).toBe(true);
    // Signed out, there's no list at all.
    expect((await new Browser(plain).go("/api/member/devices")).status).toBe(401);
    expect((await new Browser(plain).post("/api/member/devices/signout", { ref })).status).toBe(401);
  });
});

// ── passkeys ─────────────────────────────────────────────────────────────────

interface Passkey { ref: string; label: string; addedOn: string; lastUsedOn: string | null }

async function addPasskey(b: Browser, key: SoftPasskey, twist = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const start = await b.post("/api/member/passkeys/add/start", { email: ANN, password: GOOD_PW });
  expect(start.status).toBe(200);
  return b.post("/api/member/passkeys/add/finish", { credential: await key.create(start.body.options as Record<string, unknown>, APP, twist) });
}
async function passkeySignIn(b: Browser, key: SoftPasskey, twist = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const start = await b.post("/api/member/passkey/start");
  expect(start.status).toBe(200);
  return b.post("/api/member/passkey/finish", { credential: await key.get(start.body.options as Record<string, unknown>, APP, twist) });
}

describe("passkeys", () => {
  it("adding one asks for this account's email and password again, and says so by email", async () => {
    outside();
    const phone = await joined();
    for (const body of [{ email: ANN, password: "wrong-password-here" }, { email: "bo@example.org", password: GOOD_PW }, { email: ANN }]) {
      expect((await phone.post("/api/member/passkeys/add/start", body)).body.error, JSON.stringify(body)).toBe("bad_signin");
    }
    expect(await count("SELECT COUNT(*) n FROM member_challenges")).toBe(0);
    const start = await phone.post("/api/member/passkeys/add/start", { email: ANN, password: GOOD_PW });
    const o = start.body.options as Record<string, any>;
    expect(o.rp).toEqual({ id: "app.warriorschoice.org", name: "Warriors Choice Foundation" });
    expect(o.user.name).toBe(ANN);
    expect(o.user.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(o.attestation).toBe("none");
    expect(o.authenticatorSelection).toEqual({ residentKey: "required", requireResidentKey: true, userVerification: "required" });
    expect(o.pubKeyCredParams.map((p: { alg: number }) => p.alg)).toEqual([-7, -257]);
    expect(o.excludeCredentials).toEqual([]);

    const key = await SoftPasskey.make();
    const done = await phone.post("/api/member/passkeys/add/finish", { credential: await key.create(o, APP) });
    expect(done.status).toBe(200);
    const list = done.body.passkeys as Passkey[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ label: "Safari on iPhone", lastUsedOn: null });
    expect(JSON.stringify(done.body)).not.toContain(key.id);
    expect((await mails(plain)).filter((m) => m.to === ANN).map((m) => m.subject)).toContain("A passkey was added to your WCF account");
    // The challenge is gone, and the account's name in the passkey is the same next time; its id isn't the account's.
    expect(await count("SELECT COUNT(*) n FROM member_challenges")).toBe(0);
    const again = (await phone.post("/api/member/passkeys/add/start", { email: ANN, password: GOOD_PW })).body.options as Record<string, any>;
    expect(again.user.id).toBe(o.user.id);
    expect(again.excludeCredentials).toEqual([{ type: "public-key", id: key.id }]);
    const m = await env.DB.prepare("SELECT id FROM members").first<{ id: string }>();
    expect(o.user.id).not.toBe(m!.id);
    const logs = await audit();
    expect(logs.filter((l) => l.action === "member.passkey").map((l) => [l.outcome, l.detail])).toEqual([
      ["denied", "wrong email or password"], ["denied", "wrong email or password"], ["ok", "added"],
    ]);
  });

  it("an answer to adding is used once, only by the browser that asked, and refused if it doesn't add up", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make();
    const start = await phone.post("/api/member/passkeys/add/start", { email: ANN, password: GOOD_PW });
    const o = start.body.options as Record<string, any>;
    // Another of the member's own browsers doesn't hold the challenge.
    const pc = await signInElsewhere(WINDOWS);
    expect((await pc.post("/api/member/passkeys/add/finish", { credential: await key.create(o, APP) })).body.error).toBe("passkey_expired");
    const bad = [
      { origin: "https://evil.example" }, { type: "webauthn.get" }, { challenge: "A".repeat(43) }, { rpId: "evil.example" },
      { flags: 0x41 }, { crossOrigin: true },
    ];
    for (const twist of bad) {
      expect((await addPasskey(phone, key, twist)).body.error, JSON.stringify(twist)).toBe("bad_passkey");
    }
    expect(await count("SELECT COUNT(*) n FROM member_passkeys")).toBe(0);
    const ok = await addPasskey(phone, key);
    expect(ok.status).toBe(200);
    // The same answer again: its challenge is used up.
    const replay = await phone.post("/api/member/passkeys/add/finish", { credential: await key.create(o, APP) });
    expect(replay.body.error).toBe("passkey_expired");
    // The same passkey twice.
    expect((await addPasskey(phone, key)).body.error).toBe("already_added");
  });

  it("signs in on a new browser with no password and no emailed code", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make();
    await addPasskey(phone, key);
    const sent = (await mails(plain)).length;
    const pc = new Browser(plain, APP, "198.51.100.9", WINDOWS);
    const start = await pc.post("/api/member/passkey/start");
    const o = start.body.options as Record<string, any>;
    expect(o).toMatchObject({ rpId: "app.warriorschoice.org", userVerification: "required", allowCredentials: [] });
    expect((await pc.post("/api/member/passkey/finish", { credential: await key.get(o, APP) })).body).toEqual({ next: "home" });
    expect(await signedIn(pc)).toBe(true);
    expect((await mails(plain)).length).toBe(sent);
    // Not remembered for the password: that still needs the emailed code here.
    expect(pc.jar.has("__Host-wcf_device")).toBe(false);
    const list = ((await (await pc.go("/api/member/passkeys")).json()) as { passkeys: Passkey[] }).passkeys;
    expect(list[0].lastUsedOn).not.toBeNull();
    expect((await audit()).some((l) => l.action === "member.signin" && l.outcome === "ok" && l.detail === "passkey")).toBe(true);
    // A device that already passed a code keeps its place in the devices list.
    const back = await passkeySignIn(phone, key);
    expect(back.body).toEqual({ next: "home" });
    expect((await devices(phone)).find((d) => d.here)).toMatchObject({ label: "Safari on iPhone", remembered: true });
  });

  it("works with RS256 keys too", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make(-257);
    expect((await addPasskey(phone, key)).status).toBe(200);
    expect((await passkeySignIn(new Browser(plain), key)).body).toEqual({ next: "home" });
  });

  it("refuses an answer made for another site or challenge, unverified, from a frame, or signed by another key", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make();
    const other = await SoftPasskey.make();
    await addPasskey(phone, key);
    const twists = [
      { origin: "https://evil.example" }, { type: "webauthn.create" }, { challenge: "A".repeat(43) }, { rpId: "evil.example" },
      { flags: 0x01 }, { flags: 0x04 }, { crossOrigin: true }, { signWith: other }, { userHandle: "B".repeat(43) },
    ];
    for (const twist of twists) {
      const b = new Browser(plain, APP, "192.0.2.10");
      const r = await passkeySignIn(b, key, twist);
      expect(r.body.error, JSON.stringify(Object.keys(twist))).toBe("bad_passkey");
      expect(b.jar.has("__Host-wcf_member")).toBe(false);
      await env.DB.prepare("DELETE FROM throttle").run();
    }
    // An answer with no challenge running, or one already used.
    const b = new Browser(plain);
    const start = await b.post("/api/member/passkey/start");
    const cred = await key.get(start.body.options as Record<string, unknown>, APP);
    expect((await b.post("/api/member/passkey/finish", { credential: cred })).body).toEqual({ next: "home" });
    expect((await b.post("/api/member/passkey/finish", { credential: cred })).body.error).toBe("passkey_expired");
    expect((await new Browser(plain).post("/api/member/passkey/finish", { credential: cred })).body.error).toBe("passkey_expired");
    const logs = await audit();
    expect(logs.filter((l) => l.action === "member.signin" && l.outcome === "denied").map((l) => l.detail)).toEqual([
      "passkey: client_origin", "passkey: client_type", "passkey: client_challenge", "passkey: rp_id", "passkey: not_verified", "passkey: not_present",
      "passkey: client_frame", "passkey: signature", "passkey: user_handle",
    ]);
  });

  it("a passkey that counts must count up", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make(-7, true);
    await addPasskey(phone, key);
    expect((await passkeySignIn(new Browser(plain), key)).body).toEqual({ next: "home" });
    expect((await passkeySignIn(new Browser(plain), key, { counter: key.counter })).body.error).toBe("bad_passkey");
    expect((await passkeySignIn(new Browser(plain), key)).body).toEqual({ next: "home" });
  });

  it("a removed passkey no longer works; a new password and 'sign out on every device' remove them all", async () => {
    outside();
    const phone = await joined();
    const key = await SoftPasskey.make();
    const list = (await addPasskey(phone, key)).body.passkeys as Passkey[];
    const removed = await phone.post("/api/member/passkeys/remove", { ref: list[0].ref });
    expect(removed.body.passkeys).toEqual([]);
    expect((await passkeySignIn(new Browser(plain), key)).body.error).toBe("passkey_unknown");
    expect((await phone.post("/api/member/passkeys/remove", { ref: list[0].ref })).status).toBe(404);

    await addPasskey(phone, key);
    const other = new Browser(plain);
    await other.post("/api/member/reset", { email: ANN });
    expect((await other.post("/api/member/reset/finish", { code: await lastCode(plain, ANN), password: "another-quiet-river-77" })).status).toBe(200);
    expect(await count("SELECT COUNT(*) n FROM member_passkeys")).toBe(0);
    expect((await passkeySignIn(new Browser(plain), key)).body.error).toBe("passkey_unknown");

    const key2 = await SoftPasskey.make();
    const start = await other.post("/api/member/passkeys/add/start", { email: ANN, password: "another-quiet-river-77" });
    await other.post("/api/member/passkeys/add/finish", { credential: await key2.create(start.body.options as Record<string, unknown>, APP) });
    expect(await count("SELECT COUNT(*) n FROM member_passkeys")).toBe(1);
    await other.post("/api/member/signout-everywhere");
    expect(await count("SELECT COUNT(*) n FROM member_passkeys")).toBe(0);
  });

  it("keeps at most 10, and takes nothing it shouldn't", async () => {
    outside();
    const phone = await joined();
    const m = (await env.DB.prepare("SELECT id FROM members").first<{ id: string }>())!.id;
    for (let i = 0; i < 10; i++) {
      await env.DB.prepare("INSERT INTO member_passkeys (id, member_id, public_key, alg, sign_count, created_at) VALUES (?, ?, 'x', -7, 0, ?)").bind(`cred${i}`.padEnd(22, "A"), m, now()).run();
    }
    expect((await phone.post("/api/member/passkeys/add/start", { email: ANN, password: GOOD_PW })).body.error).toBe("too_many_passkeys");
    expect((await phone.go("/api/member/passkeys?x=1")).status).toBe(400);
    expect((await phone.post("/api/member/passkeys/add/finish", { credential: {}, contactId: CONTACT_A })).body.error).toBe("bad_passkey");
    expect((await phone.post("/api/member/passkeys/add/finish", { credential: "x".repeat(60_000) })).body.error).toBe("bad_passkey");
    expect((await phone.post("/api/member/passkey/finish", { credential: { id: "short", rawId: "short", type: "public-key" } })).body.error).toBe("passkey_expired");
    for (const p of ["/api/member/passkeys/add/start", "/api/member/passkeys/add/finish", "/api/member/passkeys/remove"]) {
      expect((await new Browser(plain).post(p, {})).status, p).toBe(401);
    }
    // Changes need the app's own header, like every other change.
    expect((await phone.go("/api/member/passkey/start", { method: "POST", body: {}, write: false })).status).toBe(403);
  });
});

// ── the passkey checks themselves ────────────────────────────────────────────

describe("reading what a passkey sends", () => {
  const refused = (b: number[]) => expect(() => cborItem(new Uint8Array(b))).toThrow();

  it("reads the CBOR a passkey uses and refuses anything else", () => {
    expect(cborItem(cbor(new Map<number | string, never>([[1, 2 as never], [-1, 1 as never]])))[0]).toEqual(new Map([[1, 2], [-1, 1]]));
    expect(cborItem(cbor([true, false, null, "hi", new Uint8Array([1, 2])]))[0]).toEqual([true, false, null, "hi", new Uint8Array([1, 2])]);
    refused([0xc1, 0x00]); // a tag
    refused([0xf9, 0x3c, 0x00]); // a float
    refused([0x5f, 0x41, 0x00, 0xff]); // open-ended length
    refused([0xa2, 0x01, 0x02, 0x01, 0x03]); // the same key twice
    refused([0x58, 0x05, 0x01]); // shorter than it says
    refused([0x62, 0xc3, 0x28]); // text that isn't UTF-8
    refused([0x81, 0x81, 0x81, 0x81, 0x81, 0x81, 0x81, 0x81, 0x00]); // too deep
    refused([0x9b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]); // too many
  });

  it("unwraps ECDSA signatures, leading zeros and all, and refuses junk", () => {
    const r = new Uint8Array(32).fill(1), s = new Uint8Array(32).fill(0x80);
    const der = new Uint8Array([0x30, 0x45, 0x02, 0x20, ...r, 0x02, 0x21, 0x00, ...s]);
    expect(derToRaw(der)).toEqual(new Uint8Array([...r, ...s]));
    const short = new Uint8Array([0x30, 0x08, 0x02, 0x02, 0x00, 0x05, 0x02, 0x02, 0x00, 0x07]);
    const raw = derToRaw(short);
    expect([raw[31], raw[63], raw.length]).toEqual([5, 7, 64]);
    for (const junk of [[], [0x31, 0x00], [0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01], [0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01, 0x00]]) {
      expect(() => derToRaw(new Uint8Array(junk))).toThrow();
    }
  });
});
