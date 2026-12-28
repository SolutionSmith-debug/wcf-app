// Photo and video storage stays inside Cloudflare's free allowance (Seth, Dec 21 2026): the app counts every
// storage call, holds room for uploads under way, refuses before the line, corrects itself daily and emails
// the admin mailbox once as it fills and once when it is full.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, mails } from "./member-helpers";
import { MP4, SF, fake, member, putPart, resetFake, salesforce, today } from "./handler-fake";
import {
  STOP_BYTES, STOP_READS, STOP_WRITES, WARN_BYTES, alertMail, checkStorageAlert, dropFile, monthOf, reserve, takeOps, storageDaily, storageUse,
} from "../worker/storage-budget";

const ALERTS = "alerts@example.org";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret", STAFF_ALERT_TO: ALERTS });
const PART = 8 * 1024 * 1024;

const fill = (bytes: number, at = 1) =>
  env.DB.prepare("INSERT INTO media_objects (key, bytes, at) VALUES (?, ?, ?)").bind(`handler/${crypto.randomUUID()}`, bytes, at).run();
const setOps = (a: number, b: number) =>
  env.DB.prepare("INSERT OR REPLACE INTO media_ops (month, class_a, class_b, updated_at) VALUES (?, ?, ?, 0)").bind(monthOf(), a, b).run();
const ops = async () => (await env.DB.prepare("SELECT class_a AS a, class_b AS b FROM media_ops WHERE month = ?").bind(monthOf()).first<{ a: number; b: number }>()) ?? { a: 0, b: 0 };
const rows = async (t: "media_objects" | "media_reserved") => (await env.DB.prepare(`SELECT key, bytes FROM ${t}`).all<{ key: string; bytes: number }>()).results;

async function dogRef(b: Browser): Promise<string> {
  return (await (await b.go("/api/member/handler")).json<{ dogs: { ref: string }[] }>()).dogs[0].ref;
}
const start = async (a: Browser, size: number) =>
  a.post("/api/member/handler/media/start", { kind: "video", dog: await dogRef(a), date: today(), name: "v.mp4", type: "video/mp4", size });

/** Send a small video all the way through; returns the member's ref for it. */
async function sendVideo(a: Browser, bytes = MP4(300)): Promise<string> {
  const s = await start(a, bytes.length);
  expect(s.status, JSON.stringify(s.body)).toBe(200);
  const token = s.body.token as string;
  const parts = [];
  for (let n = 1, at = 0; at < bytes.length; n++, at += PART) {
    const { etag } = await (await putPart(e, a, token, n, bytes.slice(at, at + PART))).json<{ etag: string }>();
    parts.push({ n, etag });
  }
  const done = await a.post("/api/member/handler/media/finish", { token, parts });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return (done.body.upload as { ref: string }).ref;
}

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "app_state", "audit_log", "media_objects", "media_reserved", "media_ops"]) {
    await env.DB.exec(`DELETE FROM ${t}`);
  }
  resetFake();
  const listed = await e.MEDIA!.list();
  if (listed.objects.length) await e.MEDIA!.delete(listed.objects.map((o) => o.key));
});
afterEach(() => vi.restoreAllMocks());

describe("counting", () => {
  it("counts every storage call: a two-piece video is 4 writes and up to 2 reads, each play 2 reads", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const video = MP4(PART + 1000);
    const ref = await sendVideo(a, video);
    expect(await ops()).toEqual({ a: 4, b: 2 });
    expect(await rows("media_objects")).toEqual([{ key: fake.uploads[0].storageKey, bytes: video.length }]);
    expect(await rows("media_reserved")).toEqual([]);
    expect((await a.go(`/api/member/handler/uploads/${ref}/file`, { headers: { Range: "bytes=0-11" } })).status).toBe(206);
    expect(await ops()).toEqual({ a: 4, b: 4 });
  });

  it("taking a video back, stopping one, or a fake one gives the room back", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const ref = await sendVideo(a);
    expect(await rows("media_objects")).toHaveLength(1);
    expect((await a.post(`/api/member/handler/uploads/${ref}/remove`)).status).toBe(200);
    expect(await rows("media_objects")).toEqual([]);

    const s = await start(a, 5000);
    expect(await rows("media_reserved")).toEqual([{ key: expect.stringMatching(/^handler\//), bytes: 5000 }]);
    expect((await a.post("/api/member/handler/media/abort", { token: s.body.token })).status).toBe(200);
    expect(await rows("media_reserved")).toEqual([]);

    const junk = new TextEncoder().encode("<html>".padEnd(400, " "));
    const t = (await start(a, junk.length)).body.token as string;
    const { etag } = await (await putPart(e, a, t, 1, junk)).json<{ etag: string }>();
    expect((await a.post("/api/member/handler/media/finish", { token: t, parts: [{ n: 1, etag }] })).status).toBe(400);
    expect(await rows("media_objects")).toEqual([]);
    expect(await rows("media_reserved")).toEqual([]);
  });
});

describe("refusing before the line", () => {
  it("keeps to its own part of the account's free storage", async () => {
    const part = { ...env, MEDIA_SHARE: "20" }, u = await storageUse(part);
    expect([u.stopBytes, u.stopWrites, u.stopReads]).toEqual([STOP_BYTES / 5, STOP_WRITES / 5, STOP_READS / 5]);
    expect(await reserve(part, "handler/a", STOP_BYTES / 5 + 1)).toBe(false);
    expect(await reserve(part, "handler/a", STOP_BYTES / 5)).toBe(true);
    expect(await takeOps(part, 1, 0)).toBe(true);
    expect(await takeOps(part, STOP_WRITES / 5, 0)).toBe(false);
    // A setting that makes no sense is never read as the whole allowance.
    for (const odd of ["0", "101", "all", "-5"]) expect((await storageUse({ ...env, MEDIA_SHARE: odd })).stopBytes).toBe(STOP_BYTES / 100);
    expect((await storageUse({ ...env, MEDIA_SHARE: "" })).stopBytes).toBe(STOP_BYTES);
  });

  it("refuses a video that would pass the stop line, holding room for one under way", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    await fill(STOP_BYTES - 300e6);
    const first = await start(a, 200e6);
    expect(first.status).toBe(200);
    // The first one's room is held, so a second can't squeeze in beside it.
    expect(await start(a, 200e6)).toEqual({ status: 507, body: { error: "storage_full" } });
    await a.post("/api/member/handler/media/abort", { token: first.body.token });
    expect((await start(a, 200e6)).status).toBe(200);
    expect((await e.MEDIA!.list()).objects).toHaveLength(0);
  });

  it("the My dog page says photos and videos are closed once a photo wouldn't fit", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    expect((await (await a.go("/api/member/handler")).json<{ mediaOpen: boolean }>()).mediaOpen).toBe(true);
    await fill(STOP_BYTES - 10e6);
    expect((await (await a.go("/api/member/handler")).json<{ mediaOpen: boolean }>()).mediaOpen).toBe(false);
    // Without storage set up at all, the page says the same.
    const off = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret", MEDIA: undefined });
    await env.DB.exec("DELETE FROM media_objects");
    const b = new Browser(off);
    b.jar = a.jar;
    expect((await (await b.go("/api/member/handler")).json<{ mediaOpen: boolean }>()).mediaOpen).toBe(false);
  });

  it("stops at this month's write and read lines", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const ref = await sendVideo(a);
    // A one-piece video needs 3 writes: start, the piece, putting it together.
    await setOps(STOP_WRITES - 2, 0);
    expect((await start(a, 300)).status).toBe(507);
    await setOps(STOP_WRITES - 3, 0);
    expect((await start(a, 300)).status).toBe(200);
    await setOps(0, STOP_READS - 1);
    expect(await a.go(`/api/member/handler/uploads/${ref}/file`).then((r) => r.status)).toBe(507);
    expect(await ops()).toEqual({ a: 0, b: STOP_READS - 1 });
  });
});

describe("telling staff", () => {
  it("emails the admin mailbox once as storage fills and once when it is full, not on every upload", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    await sendVideo(a);
    expect(await mails(e)).toHaveLength(0);
    await fill(WARN_BYTES);
    await sendVideo(a);
    await sendVideo(a);
    let sent = await mails(e);
    expect(sent.map((m) => [m.to, m.subject])).toEqual([[ALERTS, "WCF app: photo and video storage is filling up"]]);
    expect(sent[0].text).toMatch(/7\.5 GB of the 10\.0 GB/);
    expect(sent[0].text).not.toMatch(/Ann|003WK|handler\//);
    await fill(1.2e9);
    await sendVideo(a);
    sent = await mails(e);
    expect(sent.map((m) => m.subject)).toEqual(["WCF app: photo and video storage is full", "WCF app: photo and video storage is filling up"]);
  });

  it("coming back down sends nothing, and the next rise emails again", async () => {
    await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES ('media_alert', 'near', 0)").run();
    await storageDaily(e);
    expect(await mails(e)).toHaveLength(0);
    expect((await env.DB.prepare("SELECT value FROM app_state WHERE key = 'media_alert'").first<{ value: string }>())?.value).toBe("ok");
    await setOps(Math.ceil(STOP_WRITES * 0.7), 0);
    await storageDaily(e);
    expect((await mails(e)).map((m) => m.subject)).toEqual(["WCF app: photo and video storage is filling up"]);
  });

  it("the email says what's used against what's free and where the app stops", () => {
    const m = alertMail({ storedBytes: 8.6e9, reservedBytes: 0.1e9, files: 40, freeBytes: 10e9, stopBytes: 9e9, month: "2026-12",
      writes: 1200, reads: 34000, freeWrites: 1e6, stopWrites: STOP_WRITES, freeReads: 1e7, stopReads: STOP_READS, level: "full" });
    expect(m.lead).toBe("Dog handlers' training photos and videos in the WCF app now use 8.7 GB of the 10.0 GB that Cloudflare stores for free.");
    expect(m.after[0]).toMatch(/before 9\.0 GB, so the card on file isn't charged/);
    expect(m.after[1]).toMatch(/1,200 storage writes \(it stops at 450,000\) and 34,000 reads \(it stops at 4,500,000\)/);
  });

  it("without an address to send to, nothing is emailed", async () => {
    const quiet = makeEnv({ STAFF_ALERT_TO: "" });
    await fill(WARN_BYTES);
    await checkStorageAlert(quiet);
    expect(await mails(quiet)).toHaveLength(0);
    expect((await env.DB.prepare("SELECT value FROM app_state WHERE key = 'media_alert'").first<{ value: string }>())?.value).toBe("near");
  });
});

describe("the daily check", () => {
  it("tries again to delete a file that wouldn't go when staff deleted its record", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const key = "handler/00000000-0000-4000-8000-0000000000bb";
    await e.MEDIA!.put(key, new Uint8Array(50));
    await env.DB.prepare("INSERT INTO media_objects (key, bytes, at) VALUES (?, 50, 1)").bind(key).run();
    const down = makeEnv({ MEDIA: { delete: () => Promise.reject(new Error("down")) } as unknown as R2Bucket });
    expect(await dropFile(down, key)).toBe(false);
    expect(await rows("media_objects")).toEqual([{ key, bytes: 50 }]);
    await storageDaily(e);
    expect(await e.MEDIA!.head(key)).toBeNull();
    expect(await rows("media_objects")).toEqual([]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key LIKE 'media_drop:%'").first<{ n: number }>())?.n).toBe(0);
  });

  it("counts files added outside the app, forgets ones that are gone, and drops expired holds", async () => {
    const outside = "handler/00000000-0000-4000-8000-0000000000aa";
    await e.MEDIA!.put(outside, new Uint8Array(1234));
    await env.DB.prepare("INSERT INTO media_objects (key, bytes, at) VALUES ('handler/gone', 999, 1)").run();
    await env.DB.prepare("INSERT INTO media_reserved (key, bytes, expires_at) VALUES ('handler/old', 5e8, 1)").run();
    await env.DB.prepare("INSERT INTO media_ops (month, class_a, class_b, updated_at) VALUES ('2020-01', 5, 5, 0)").run();
    await storageDaily(e);
    expect(await rows("media_objects")).toEqual([{ key: outside, bytes: 1234 }]);
    expect(await rows("media_reserved")).toEqual([]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM media_ops WHERE month = '2020-01'").first<{ n: number }>())?.n).toBe(0);
    expect((await ops()).a).toBe(1);
    const u = await storageUse(e);
    expect(u).toMatchObject({ storedBytes: 1234, reservedBytes: 0, files: 1, level: "ok" });
  });
});
