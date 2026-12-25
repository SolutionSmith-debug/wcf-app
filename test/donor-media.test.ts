// Photos and videos of what a sponsorship's gifts pay for: what staff may add, what is taken out of a video first, and
// what is thrown away. The donors' side is in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { testMp4 } from "./mp4-fake";
import { testJpeg } from "./photo-fake";
import { MEDIA_MAX, SPONSOR_VIDEO_BYTES, nearest, progress, type StaffListing, type StaffSponsors } from "../src/lib/donor-pages";
import { cleanVideo, details, topBoxes } from "../src/lib/mp4";
import { CAPTION_MAX, CHANNELS, captions, type CaptionInput, type Channel } from "../src/lib/sponsor-caption";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", PAT = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com", BASE = "/services/apexrest/wcfdonorpages/v1";
const L1 = "a0SWK0000000L1AAAA", M1 = "a0MWK0000000M1AAAA", KEY = "sponsor/0123abcd-0123-4abc-8def-0123456789ab";
const text = (b: Uint8Array | ArrayBuffer) => new TextDecoder("latin1").decode(b);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const sfListing = (media: unknown[] = []) => ({
  id: L1, code: "SP-0001", version: "0123456789abcdef", status: "Open", kind: "Program", title: "Classes", story: "s", purpose: "p", fallback: "f", goal: 100, other: null, ends: null, news: null,
  raised: 0, newsOn: null, photo: false, dog: null, event: null, stopped: null, locked: false, dogId: null, dogName: null, eventId: null, eventName: null, openedAt: null, openedBy: null, media,
});

describe("what a video says about where it was taken", () => {
  it("is blanked everywhere it can be: details, tracks and sensor readings, and nothing else moves", async () => {
    const dirty = testMp4({ hidden: true });
    expect(text(dirty)).toMatch(/\+28\.0000[\s\S]*GPS|GPS[\s\S]*\+28\.0000/);
    const clean = new Uint8Array(await (await cleanVideo(new Blob([dirty], { type: "video/mp4" })))!.arrayBuffer());
    expect(clean.length).toBe(dirty.length);
    expect(text(clean)).not.toMatch(/28\.0000|GPS|udta|uuid/);
    expect(text(clean)).toContain("PICTURE");
    const top = (await topBoxes(clean.length, async (at, n) => clean.slice(at, at + n)))!, moov = top.find((x) => x.type === "moov")!;
    expect(details(clean.slice(moov.start, moov.end))).toEqual([]);
  });
  it("a drone's flight line, written as subtitles or as a text track, is blanked too, and a camera's frame count stays", async () => {
    // Drones and action cameras write where they flew as words in a track of their own, the way subtitles are kept.
    const dirty = testMp4({ drone: true });
    expect(text(dirty)).toMatch(/HOME\(W: 080[\s\S]*GPS \(-80/);
    const clean = new Uint8Array(await (await cleanVideo(new Blob([dirty], { type: "video/mp4" })))!.arrayBuffer());
    expect(clean.length).toBe(dirty.length);
    expect(text(clean)).not.toMatch(/HOME|GPS \(|080\.0|28\.0000|sbtl|text/);
    // Picture, sound and the frame count are what a player reads: they stay as they were.
    for (const stays of ["PICTURE", "vide", "tmcd", "FRM7"]) expect(text(clean)).toContain(stays);
    const top = (await topBoxes(clean.length, async (at, n) => clean.slice(at, at + n)))!, moov = top.find((x) => x.type === "moov")!;
    expect(details(clean.slice(moov.start, moov.end))).toEqual([]);
    // Uncleaned, the Worker's own check sees both tracks.
    const before = (await topBoxes(dirty.length, async (at, n) => dirty.slice(at, at + n)))!.find((x) => x.type === "moov")!;
    expect(details(dirty.slice(before.start, before.end))?.map((x) => x.type)).toEqual(["trak", "trak"]);
  });
  it("a file that can't be followed isn't guessed at", async () => {
    for (const b of [new Uint8Array(40), new TextEncoder().encode("not a video at all, only words"), testMp4({ hidden: true }).slice(0, 90), new Uint8Array(0)]) expect(await cleanVideo(new Blob([b]))).toBeNull();
    // Readings that claim to sit where the index is would blank the wrong thing.
    const odd = testMp4({ hidden: true }), at = text(odd).lastIndexOf("stco");
    new DataView(odd.buffer).setUint32(at + 12, odd.length - 20);
    expect(await cleanVideo(new Blob([odd]))).toBeNull();
  });
});

describe("staff add and take off photos and videos", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  let answer: (path: string) => Response;
  let seen: Seen[];
  beforeEach(async () => {
    e = makeEnv();
    await env.DB.batch(["sessions", "audit_log", "media_objects", "media_reserved", "media_ops", "app_state"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    const left = await e.MEDIA!.list();
    if (left.objects.length) await e.MEDIA!.delete(left.objects.map((o) => o.key));
    answer = (p) => (p === "media/room" ? json({ room: true }) : p === "media/video" ? json({ key: KEY, type: "video/mp4" }) : p === "media/remove" ? json({ listing: sfListing(), key: KEY })
      : p === "media" ? new Response(testJpeg(640, 480, { exif: "GPS leak" })) : json({ listing: sfListing([{ id: M1, kind: "video", caption: "PRIVATE WORDS", on: "2026-12-23", key: KEY }]) }));
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${PAT}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: PAT, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(`${BASE}/`) ? answer(u.pathname.slice(BASE.length + 1)) : undefined;
    });
    const start = await call(e, `${APP}/auth/login`), state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const at = "/api/donor-pages/media";
  const get = (p: string, headers: Record<string, string> = {}) => call(e, `${APP}${at}${p}`, { cookie, headers });
  const post = async (p: string, body: unknown, o: { cookie?: string; write?: boolean } = {}) => {
    const r = await call(e, `${APP}${at}${p}`, { method: "POST", write: o.write ?? true, cookie: o.cookie ?? cookie, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json<Record<string, unknown>>() };
  };
  const part = (token: string, n: number, bytes: Uint8Array) =>
    call(e, `${APP}${at}/video/part/${n}`, { method: "PUT", write: true, cookie, body: bytes, headers: { "X-Upload": token, "Content-Length": String(bytes.length) } });
  const still = b64(testJpeg(640, 480, { exif: "GPS leak" }));
  const send = async (video: Uint8Array) => {
    const start = await post("/video/start", { listing: L1, caption: " PRIVATE  WORDS ", type: "video/mp4", size: video.length });
    expect(start.status).toBe(200);
    const token = start.body.token as string, { etag } = await (await part(token, 1, video)).json<{ etag: string }>();
    return post("/video/finish", { token, parts: [{ n: 1, etag }], jpeg: still });
  };
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'donorpages.%' ORDER BY id").all()).results.map((x) => Object.values(x));
  const kept = async () => (await e.MEDIA!.list()).objects.map((o) => o.key);

  it("a photo goes to Salesforce with what the camera hid taken out, and its caption stays out of the log", async () => {
    const r = await post("", { listing: L1, caption: " New   books ", jpeg: still });
    expect(r.status).toBe(200);
    expect(r.body.media).toEqual([{ id: M1, kind: "video", caption: "PRIVATE WORDS", on: "2026-12-23" }]);
    const sent = JSON.parse(seen[0].body!) as Record<string, unknown>;
    expect(sent).toMatchObject({ listing: L1, kind: "photo", caption: "New books", key: null });
    expect(atob(sent.jpeg as string)).not.toContain("GPS leak");
    expect(await logs()).toEqual([["donorpages.media", L1, "ok", "add photo"]]);
    const back = await get(`/${M1}/photo`);
    expect([back.status, back.headers.get("Content-Type")]).toEqual([200, "image/jpeg"]);
    expect(text(await back.arrayBuffer())).not.toContain("GPS leak");
  });

  it("a video is kept only once it is whole, clean and on record", async () => {
    const video = testMp4({ pad: 5000 }), r = await send(video);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(seen.map((s) => s.url.replace(`${SF}${BASE}`, ""))).toEqual([`/media/room?listing=${L1}`, "/media/save"]);
    const sent = JSON.parse(seen[1].body!) as Record<string, unknown>;
    expect(sent).toMatchObject({ listing: L1, kind: "video", caption: "PRIVATE WORDS", type: "video/mp4", size: video.length });
    expect(await kept()).toEqual([sent.key]);
    expect(sent.key).toMatch(/^sponsor\/[0-9a-f-]{36}$/);
    expect(await logs()).toEqual([["donorpages.media", L1, "ok", "add video"]]);
    // Played in pieces, from the place Salesforce names.
    answer = () => json({ key: sent.key, type: "video/mp4" });
    const play = await get(`/${M1}/video`, { Range: "bytes=4-11" });
    expect([play.status, text(await play.arrayBuffer())]).toEqual([206, "ftypisom"]);
    // Taken off: the file goes too.
    answer = () => json({ listing: sfListing(), key: sent.key });
    expect((await post(`/${M1}/remove`, {})).body.media).toEqual([]);
    expect(await kept()).toEqual([]);
  });

  it("a video that still says where it was taken, isn't a video, or Salesforce refuses is thrown away", async () => {
    for (const bad of [testMp4({ hidden: true }), testMp4({ drone: true }), new TextEncoder().encode("<script>alert(1)</script>".padEnd(300))]) {
      expect(await send(bad)).toEqual({ status: 400, body: { error: "bad_video" } });
      expect(await kept()).toEqual([]);
    }
    // The same drone video is taken once the browser has cleaned it.
    const cleaned = new Uint8Array(await (await cleanVideo(new Blob([testMp4({ drone: true, pad: 5000 })])))!.arrayBuffer());
    expect((await send(cleaned)).status).toBe(200);
    const [had] = await kept();
    await e.MEDIA!.delete(had);
    answer = (p) => (p === "media/room" ? json({ room: true }) : json({ error: "media_full" }, 409));
    expect(await send(testMp4())).toEqual({ status: 409, body: { error: "media_full" } });
    expect(await kept()).toEqual([]);
    // Nothing is sent when there is no room, or for someone without the role.
    for (const [status, error] of [[409, "media_full"], [403, "forbidden"]] as const) {
      answer = () => json({ error }, status);
      expect(await post("/video/start", { listing: L1, caption: "x", type: "video/mp4", size: 100 })).toEqual({ status, body: { error } });
    }
  });

  it("when the answer from Salesforce is lost, the video stays, because its record may be there", async () => {
    answer = (p) => (p === "media/room" ? json({ room: true }) : json({ error: "server_error" }, 500));
    expect((await send(testMp4())).status).toBe(502);
    const [key] = await kept();
    expect(key).toMatch(/^sponsor\//);
    expect((await env.DB.prepare("SELECT key FROM app_state WHERE key LIKE 'media_unsure:%'").all<{ key: string }>()).results).toEqual([{ key: `media_unsure:${key}` }]);
  });

  it("stopping throws the pieces away", async () => {
    const video = testMp4(), start = await post("/video/start", { listing: L1, caption: "x", type: "video/mp4", size: video.length }), token = start.body.token as string;
    const { etag } = await (await part(token, 1, video)).json<{ etag: string }>();
    expect((await post("/video/abort", { token })).status).toBe(200);
    expect((await post("/video/finish", { token, parts: [{ n: 1, etag }], jpeg: still })).status).toBe(502);
    expect(await kept()).toEqual([]);
  });

  it("refuses anything odd before Salesforce or the storage is asked", async () => {
    const ok = { listing: L1, caption: "x", type: "video/mp4", size: 100 };
    const bad: [string, unknown, number][] = [
      ["", { listing: L1, caption: "x" }, 400], ["", { listing: L1, caption: " ", jpeg: still }, 400], ["", { listing: "x", caption: "x", jpeg: still }, 400], ["", { listing: L1, caption: "x", jpeg: still, kind: "video" }, 400],
      ["", { listing: L1, caption: "x".repeat(MEDIA_MAX.caption + 1), jpeg: still }, 400], ["", { listing: L1, caption: "x", jpeg: btoa("<svg>") }, 400],
      ["/video/start", { ...ok, type: "video/webm" }, 400], ["/video/start", { ...ok, size: 0 }, 400], ["/video/start", { ...ok, size: SPONSOR_VIDEO_BYTES + 1 }, 413], ["/video/start", { ...ok, key: KEY }, 400],
      ["/video/finish", { token: "x", parts: [], jpeg: still }, 400], ["/video/abort", { token: 5 }, 400], ["/x/remove", {}, 400], [`/${M1}/remove`, { key: KEY }, 400],
    ];
    for (const [p, b, status] of bad) expect((await post(p, b)).status, `${p} ${JSON.stringify(b).slice(0, 80)}`).toBe(status);
    for (const p of [`/${M1}/photo?x=1`, "/x/photo", "/x/video"]) expect((await get(p)).status, p).toBe(400);
    expect((await post("", { listing: L1, caption: "x", jpeg: still }, { write: false })).status).toBe(403);
    expect((await post("", { listing: L1, caption: "x", jpeg: still }, { cookie: "" })).status).toBe(401);
    expect(seen).toEqual([]);
    expect(await kept()).toEqual([]);
  });
});

describe("sample data (localhost only)", () => {
  it("adds a photo to a program and takes it off again", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const post = async (p: string, body: unknown) => (await call(e, `${LOCAL}/api/donor-pages${p}`, { method: "POST", write: true, cookie, body: JSON.stringify(body) })).json<StaffListing>();
    const l = (await (await call(e, `${LOCAL}/api/donor-pages/sponsors`, { cookie })).json<StaffSponsors>()).listings.find((x) => x.kind === "Program")!;
    const added = await post("/media", { listing: l.id, caption: "New workbooks", jpeg: b64(testJpeg(640, 480)) });
    expect(added.media.map((m) => m.caption)).toEqual(["New workbooks"]);
    expect((await call(e, `${LOCAL}/api/donor-pages/media/${added.media[0].id}/photo`, { cookie })).status).toBe(200);
    expect((await post(`/media/${added.media[0].id}/remove`, {})).media).toEqual([]);
  });
});

describe("how close each one is", () => {
  it("never rounds up to the goal, and never says less than nothing is left", () => {
    expect(progress({ goal: 1000, raised: 999.99 })).toEqual({ percent: 99, left: 0.01 });
    expect(progress({ goal: 1000, raised: 1250 })).toEqual({ percent: 100, left: 0 });
    expect(progress({ goal: 100, raised: 29 })).toEqual({ percent: 29, left: 71 });
    expect(progress({ goal: null, raised: 50 })).toBeNull();
  });
  it("puts the closest to its goal first, and only what can be given to", () => {
    const l = (title: string, goal: number | null, raised: number, state: "open" | "funded" | "closed" = "open") => ({ title, goal, raised, state });
    expect(nearest([l("none", null, 900), l("half", 100, 50), l("full", 100, 100, "funded"), l("near", 100, 90), l("shut", 100, 95, "closed")]).map((x) => x.title)).toEqual(["near", "half", "none"]);
  });
});

describe("a sponsor's caption", () => {
  const v: CaptionInput = { sponsor: "Bay Hardware", event: "Winter Pantry Day", date: "2026-12-12", gave: "lunch for 120 guests.", channel: "social", voice: "sponsor" };
  it("says only what staff typed, in the right tense", () => {
    expect(captions(v, "2026-12-23")[0]).toContain("We were proud to sponsor Winter Pantry Day with Warriors Choice Foundation on December 12, 2026. We provided lunch for 120 guests.");
    expect(captions(v, "2026-12-01")[0]).toContain("We're proud to sponsor Winter Pantry Day with Warriors Choice Foundation on December 12, 2026. We're providing lunch for 120 guests.");
    expect(captions({ ...v, voice: "wcf", date: "", gave: "" }, "2026-12-23")[0]).toContain("Thank you to Bay Hardware for sponsoring Winter Pantry Day.\n");
  });
  it("every version names who it's about, links WCF, and never guesses a handle or doubles a full stop", () => {
    for (const channel of Object.keys(CHANNELS) as Channel[]) for (const voice of ["sponsor", "wcf"] as const) for (const today of ["2026-12-01", "2026-12-23"]) {
      const all = captions({ ...v, channel, voice }, today);
      expect(all.length).toBeGreaterThan(1);
      expect(new Set(all).size).toBe(all.length);
      for (const c of all) {
        expect(c).toContain("Winter Pantry Day");
        expect(c).toContain("warriorschoice.org");
        expect(c).not.toMatch(/@|\.\.|  |undefined|\[/);
        if (channel === "short") expect(c.length).toBeLessThanOrEqual(CAPTION_MAX.short);
      }
    }
  });
});
