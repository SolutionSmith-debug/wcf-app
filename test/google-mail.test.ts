// Sending email through Google as WCF's info address (worker/google-mail.ts): who may connect it, which mailbox it takes, who can get
// real email while only the admin mailbox may, whose address each email carries, and what happens when Google is busy or doesn't answer.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetMailKey, mime, senderAddress } from "../worker/google-mail";
import { MailUnsure, deliver, deliverOnce, sendMail } from "../worker/mail";
import type { Env } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const APP = "https://app.warriorschoice.org", ORG = "00DWK000000TEST1AA", USER = "005WK000000MAILXAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com";
const INFO = "info@warriorschoice.org", ADMIN = "admin-box@example.org", CLIENT = "client-1.apps.example";
const on = makeEnv({
  DEV_MOCK: "0", SF_ORG_ID: ORG, MAIL_MODE: "admin", MAIL_ALLOW: "", STAFF_ALERT_TO: ADMIN, GOOGLE_MAIL_CLIENT_ID: CLIENT, GOOGLE_MAIL_CLIENT_SECRET: "secret-1",
  MAIL_SENDERS: JSON.stringify({ k9: "dogs-test@warriorschoice.org", community: "someone@elsewhere.example" }),
});

const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0)));
let admin: boolean, mailbox: string, scope: string, answers: (() => Response)[], sent: string[], keys: number, revoked: string[], renew: () => Response;

beforeEach(async () => {
  for (const t of ["audit_log", "outbox", "app_state"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  forgetMailKey();
  admin = true; mailbox = INFO; scope = "openid email https://www.googleapis.com/auth/gmail.send"; answers = []; sent = []; keys = 0; revoked = [];
  renew = () => json({ access_token: `key-${++keys}`, expires_in: 3600 });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Mail", active: true });
    if (url.startsWith(SFHOST)) return json({ asOf: "2026-12-24T12:00:00Z", admin });
    const form = new URLSearchParams(String(init?.body));
    if (url === "https://oauth2.googleapis.com/token") {
      if (form.get("grant_type") === "refresh_token") return renew();
      return json({ access_token: "first", refresh_token: "lasting-key", expires_in: 3600, scope, id_token: `x.${b64(JSON.stringify({ aud: CLIENT, email: mailbox, email_verified: true }))}.x` });
    }
    if (url === "https://oauth2.googleapis.com/revoke") { revoked.push(form.get("token")!); return json({}); }
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send") {
      const no = answers.shift();
      if (no) { const r = no(); if (!r.ok) return r; }
      sent.push(unb64((JSON.parse(String(init?.body)) as { raw: string }).raw));
      return json({ id: "m1" });
    }
    throw new Error("unexpected fetch " + url);
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(e: Env = on): Promise<string> {
  const start = await call(e, `${APP}/auth/login`);
  return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
}
const post = (cookie: string, step: string) => call(on, `${APP}/api/mail-setup/${step}`, { method: "POST", cookie, write: true, body: "{}" });
async function connect(cookie: string, finishAs = cookie): Promise<string> {
  const { url } = await (await post(cookie, "connect")).json<{ url: string }>();
  return (await call(on, `${APP}/auth/google-mail?code=ok&state=${encodeURIComponent(new URL(url).searchParams.get("state")!)}`, { cookie: finishAs })).headers.get("location")!;
}
const note = { subject: "Hello", lead: "A line.", after: [] };
const held = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox").first<{ n: number }>())!.n;
const no = (status: number, reason?: string) => () => json({ error: { errors: [{ reason }] } }, status);

describe("connecting", () => {
  it("asks Google only to send, keeps the key encrypted and logs it without a secret", async () => {
    const cookie = await signIn();
    const { url } = await (await post(cookie, "connect")).json<{ url: string }>();
    const u = new URL(url);
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/gmail.send");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(await connect(cookie)).toBe("/systems?tab=email&mail=connected#mail-setup");
    const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = 'google-mail'").first<{ value: string }>();
    expect(row!.value).not.toContain("lasting-key");
    const status = await (await call(on, `${APP}/api/mail-setup`, { cookie })).json<Record<string, unknown>>();
    expect(status).toMatchObject({ state: "ok", real: "admin" });
    expect(JSON.stringify(status)).not.toMatch(/lasting|secret/);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'mail.%'").all()).results)).not.toMatch(/lasting|secret|@/);
  });
  it("is for Salesforce admins only, both when asking and when Google answers", async () => {
    const cookie = await signIn();
    const { url } = await (await post(cookie, "connect")).json<{ url: string }>();
    admin = false;
    expect((await post(cookie, "connect")).status).toBe(403);
    expect((await call(on, `${APP}/api/mail-setup`, { cookie })).status).toBe(403);
    expect((await call(on, `${APP}/api/mail-setup`)).status).toBe(401);
    const r = await call(on, `${APP}/auth/google-mail?code=ok&state=${new URL(url).searchParams.get("state")}`, { cookie });
    expect(r.headers.get("location")).toContain("mail=failed");
    expect(await env.DB.prepare("SELECT 1 FROM app_state WHERE key = 'google-mail'").first()).toBeNull();
  });
  it("takes only the info mailbox, with sending allowed, and gives any other key back", async () => {
    const cookie = await signIn();
    mailbox = "someone@gmail.com";
    expect(await connect(cookie)).toContain("mail=wrong_mailbox");
    mailbox = INFO; scope = "openid email";
    expect(await connect(cookie)).toContain("mail=not_allowed");
    expect(revoked).toEqual(["lasting-key", "lasting-key"]);
    expect(await env.DB.prepare("SELECT 1 FROM app_state WHERE key = 'google-mail'").first()).toBeNull();
  });
  it("can't be finished in another browser, or twice", async () => {
    const cookie = await signIn();
    expect(await connect(cookie, await signIn())).toContain("mail=expired");
    const { url } = await (await post(cookie, "connect")).json<{ url: string }>();
    const back = `${APP}/auth/google-mail?code=ok&state=${new URL(url).searchParams.get("state")}`;
    expect((await call(on, back, { cookie })).headers.get("location")).toContain("connected");
    expect((await call(on, back, { cookie })).headers.get("location")).toContain("expired");
  });
  it("disconnecting forgets the key, gives it back and holds emails again", async () => {
    const cookie = await signIn();
    await connect(cookie);
    expect((await post(cookie, "disconnect")).status).toBe(200);
    expect(revoked).toEqual(["lasting-key"]);
    expect(await deliver(on, "test", ADMIN, note)).toBe("outbox");
  });
});

describe("sending", () => {
  beforeEach(async () => { await connect(await signIn()); });

  it("reaches the admin mailbox and nobody else, whatever MAIL_ALLOW says", async () => {
    expect(await deliver({ ...on, MAIL_ALLOW: "*" }, "test", "dana@example.org", note)).toBe("outbox");
    expect(await sendMail(on, APP, "reset", "dana@example.org", "123456")).toBe("outbox");
    expect(await deliver({ ...on, STAFF_ALERT_TO: "" }, "test", "", note)).toBe("outbox");
    expect([sent.length, await held()]).toEqual([0, 3]);
    expect(await deliver(on, "test", ADMIN, note)).toBe("sent");
    expect(await deliver({ ...on, MAIL_MODE: "outbox" }, "test", ADMIN, note)).toBe("outbox");
    expect(sent).toHaveLength(1);
  });
  it("goes out from the program's address, or the info address where none is set, always under WCF's name", async () => {
    expect([senderAddress(on, "k9"), senderAddress(on, "resiliency"), senderAddress(on, "community"), senderAddress(on, "info")]).toEqual(["dogs-test@warriorschoice.org", INFO, INFO, INFO]);
    await deliver(on, "test", ADMIN, { ...note, from: "k9" });
    expect(sent[0]).toContain("From: Warriors Choice Foundation <dogs-test@warriorschoice.org>\r\n");
    expect(sent[0]).toContain("Reply-To: <dogs-test@warriorschoice.org>\r\n");
  });
  it("sends the test emails to the admin mailbox only", async () => {
    const r = await (await post(await signIn(), "test")).json<{ results: { result: string }[] }>();
    expect(r.results.map((x) => x.result)).toEqual(Array(5).fill("sent"));
    expect(sent.every((m) => m.includes(`To: <${ADMIN}>`))).toBe(true);
  });
  it("waits when Google says too many are going out, and asks for a new key when one stops working", async () => {
    vi.spyOn(Math, "random").mockReturnValue(-0.49);
    answers = [no(429), no(403, "userRateLimitExceeded"), no(401)];
    expect(await deliver(on, "test", ADMIN, note)).toBe("sent");
    expect([sent.length, keys]).toEqual([1, 2]);
  });
  it("a plain no is failed; no clear answer is never called failed to someone who must not send twice", async () => {
    answers = [no(400), no(503), () => { throw new Error("cut off"); }];
    expect(await deliverOnce(on, "test", ADMIN, note)).toBe("failed");
    await expect(deliverOnce(on, "test", ADMIN, note)).rejects.toBeInstanceOf(MailUnsure);
    await expect(deliverOnce(on, "test", ADMIN, note)).rejects.toBeInstanceOf(MailUnsure);
    answers = [no(503)];
    expect(await deliver(on, "test", ADMIN, note)).toBe("failed");
    expect(sent).toHaveLength(0);
  });
  it("says the connection ended when Google takes the key back", async () => {
    forgetMailKey();
    renew = () => json({ error: "invalid_grant" }, 400);
    expect(await deliver(on, "test", ADMIN, note)).toBe("failed");
    const status = await (await call(on, `${APP}/api/mail-setup`, { cookie: await signIn() })).json<{ state: string }>();
    expect(status.state).toBe("lapsed");
  });
});

describe("the email itself", () => {
  const m = { from: INFO, to: ADMIN, subject: "Hello", text: "Plain", html: "<p>Designed</p>" };
  it("carries any letters, in the subject and the words", () => {
    const words = "José’s visit — 你好 ".repeat(9).trim(), out = mime({ ...m, subject: words, text: words });
    const subject = /Subject: ((?:.|\r\n )*)\r\nMIME/.exec(out)![1];
    expect([...subject.matchAll(/=\?UTF-8\?B\?(.*?)\?=/g)].map((x) => unb64(x[1])).join("")).toBe(words);
    expect(out.split("\r\n").every((l) => l.length <= 78 && /^[\x20-\x7E]*$/.test(l))).toBe(true);
    expect(unb64(/text\/plain.*?\r\n\r\n(.*?)\r\n--/s.exec(out)![1].replace(/\r\n/g, ""))).toBe(words);
  });
  it("can't be given another header or another person", () => {
    expect(mime({ ...m, subject: "Hi\r\nBcc: x@example.org" })).toContain("Subject: Hi Bcc: x@example.org\r\n");
    for (const to of ["a@example.org, b@example.org", "a@example.org\r\nBcc: b@example.org", "x <a@example.org>"]) expect(() => mime({ ...m, to })).toThrow();
  });
});
