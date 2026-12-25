// Posts from WCF in the member community (Seth and A.J., Dec 24 2026): a spotlight, something someone earned, how a dog should do a
// thing, their photos and videos, and the class coaches. What the Worker lets through, drops and logs. Whether a person sees a post about
// them first, and that only they can answer, is in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { CONTACT_A, CONTACT_B, json, outside } from "./member-helpers";
import { CLASS_A, STAFF_FORUM_PATH, ff, fileId, resetForum, seed, staffForumFake } from "./forum-fake";
import { resetMessages } from "./messages-fake";
import { testMp4 } from "./mp4-fake";
import { testJpeg } from "./photo-fake";
import { isClipKey } from "../worker/forum-clips";
import { SPONSOR_VIDEO_BYTES } from "../src/lib/donor-pages";
import { extrasProblem, isMonth, monthName, type WcfExtras } from "../src/lib/forum";

const APP = "https://app.warriorschoice.org", ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const NONE: WcfExtras = { title: null, feature: null, month: null, about: null, dog: null, gift: null, alt: null };

describe("what a post from WCF may carry", () => {
  it("a spotlight has a month and a dog or a person, something earned has a person and what WCF sent, and The standard has a title", () => {
    const spot = { ...NONE, title: "Dog of the month", feature: "spotlight" as const, month: "2026-12", dog: "Koda" };
    const earned = { ...NONE, title: "Every day", feature: "reward" as const, about: CONTACT_A, gift: "A cooler" };
    expect([extrasProblem("wcf", { ...NONE, title: "News" }, false), extrasProblem("wcf", spot, false), extrasProblem("wcf", { ...spot, dog: null, about: CONTACT_A }, false), extrasProblem("wcf", earned, false), extrasProblem("standard", { ...NONE, title: "Heel" }, false)]).toEqual(Array(5).fill(null));
    for (const [kind, x, file] of [
      ["wcf", NONE, false], ["standard", NONE, false], ["wcf", { ...spot, month: null }, false], ["wcf", { ...spot, dog: null }, false], ["wcf", { ...spot, title: null }, false], ["wcf", { ...earned, about: null }, false], ["wcf", { ...earned, gift: null }, false],
      ["standard", NONE, false], ["standard", { ...spot }, false], ["class", { ...spot }, false], ["wcf", NONE, true],
    ] as const) expect(extrasProblem(kind, x, file), JSON.stringify([kind, x, file])).toEqual(expect.any(String));
  });
  it("a month is a real one", () => {
    expect([isMonth("2026-12"), monthName("2026-12")]).toEqual([true, "December 2026"]);
    for (const bad of ["2026-13", "2026-00", "2026-1", "2026-12-01", 202612, null]) expect(isMonth(bad)).toBe(false);
  });
});

describe("as the signed-in moderator", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  beforeEach(async () => {
    e = makeEnv({ MEMBER_COMMUNITY: "1" });
    await env.DB.batch(["sessions", "audit_log", "media_objects", "media_reserved", "media_ops"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    const left = await e.MEDIA!.list();
    if (left.objects.length) await e.MEDIA!.delete(left.objects.map((o) => o.key));
    resetForum();
    resetMessages();
    ff.people.set(CONTACT_A, { first: "Ann", last: "Example", classId: CLASS_A, graduate: false, photo: null });
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: null, graduate: true, photo: null });
    outside((u, init) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      return u.pathname.startsWith(STAFF_FORUM_PATH) ? staffForumFake(u, init) : undefined;
    });
    const start = await call(e, `${APP}/auth/login`), state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
  });
  afterEach(() => vi.restoreAllMocks());

  const F = `${APP}/api/forum`;
  const post = async (path: string, body: unknown) => {
    const r = await call(e, `${F}${path}`, { method: "POST", write: true, cookie, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json<Record<string, unknown>>() };
  };
  const sent = (route: string) => ff.calls.filter((c) => c.route === route).map((c) => c.body);
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'forum%' ORDER BY id").all()).results;
  const photo = btoa(String.fromCharCode(...testJpeg(300, 200, { exif: "GPS leak" })));
  const spot = { kind: "wcf", cohortId: null, groupId: null, text: "PRIVATE WORDS", title: "Dog of the month", feature: "spotlight", month: "2026-12", dog: "Koda" };
  const files = async () => (await e.MEDIA!.list()).objects.map((o) => o.key);

  it("posts a spotlight with a photo, and the log has neither the words nor the name", async () => {
    const r = await post("/say", { ...spot, photo, alt: "Koda by the door" });
    expect(r).toMatchObject({ status: 200, body: { ok: true, post: { kind: "wcf", status: "shown", picture: true, title: "Dog of the month", card: { feature: "spotlight", month: "2026-12", dog: "Koda", about: null, answer: null, video: false } } } });
    expect(sent("POST say")).toEqual([{ kind: "wcf", text: "PRIVATE WORDS", title: "Dog of the month", feature: "spotlight", month: "2026-12", dog: "Koda", alt: "Koda by the door", photo: fileId(1) }]);
    expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE|Koda|month|003WK/i);
  });

  it("a post about a person waits for their yes, and no moderator can show it without one", async () => {
    const r = await post("/say", { kind: "wcf", cohortId: null, groupId: null, text: "Every day in December", title: "30 days", feature: "reward", about: CONTACT_A, gift: "A cooler" });
    const p = r.body.post as { id: string };
    expect(p).toMatchObject({ status: "waiting", heldFor: "yes", card: { about: { personId: CONTACT_A, name: "Ann Example" }, answer: "asked", gift: "A cooler" } });
    expect(JSON.stringify(r.body)).not.toMatch(/leak@|score/);
    expect(await post("/decide", { id: p.id, action: "show" })).toEqual({ status: 409, body: { error: "needs_yes" } });
    expect(JSON.stringify(await logs())).not.toMatch(/Ann|003WK|cooler|30 days/);
    // Not about someone outside the community, and never written by the person it is about.
    expect(await post("/say", { ...spot, dog: undefined, about: "003WK0000000ZZZZZZ" })).toEqual({ status: 409, body: { error: "not_member" } });
    ff.staff.ownContact = CONTACT_A;
    expect((await post("/say", { ...spot, about: CONTACT_A })).status).toBe(403);
  });

  it("refuses what doesn't fit before Salesforce is asked", async () => {
    for (const bad of [
      { ...spot, month: "December" }, { ...spot, month: undefined }, { ...spot, feature: "prize" }, { ...spot, dog: undefined }, { ...spot, title: "t".repeat(81) }, { ...spot, text: "" }, { ...spot, about: "x" },
      { ...spot, kind: "standard" }, { ...spot, kind: "graduates" }, { ...spot, photo }, { ...spot, photo: "x", alt: "a" }, { ...spot, video: "community/x" }, { ...spot, answer: "yes" }, { ...spot, cohortId: CLASS_A },
    ]) expect((await post("/say", bad)).status, JSON.stringify(bad).slice(0, 90)).toBe(400);
    expect([sent("POST say"), sent("POST photo")]).toEqual([[], []]);
  });

  const send = async (video: Uint8Array, words: Record<string, unknown> = { ...spot, alt: "Koda heeling", photo }) => {
    const start = await post("/video/start", { kind: "wcf", cohortId: null, groupId: null, type: "video/mp4", size: video.length });
    if (start.status !== 200) return start;
    const token = start.body.token as string;
    const { etag } = await (await call(e, `${F}/video/part/1`, { method: "PUT", write: true, cookie, body: video, headers: { "X-Upload": token, "Content-Length": String(video.length) } })).json<{ etag: string }>();
    return post("/video/finish", { token, parts: [{ n: 1, etag }], ...words });
  };

  it("a video is kept only with its post, plays in pieces, and comes off for good", async () => {
    const video = testMp4({ pad: 4000 }), r = await send(video), [say] = sent("POST say");
    expect(r).toMatchObject({ status: 200, body: { ok: true, post: { card: { video: true, dog: "Koda" } } } });
    expect(isClipKey(say.video)).toBe(true);
    expect(say).toMatchObject({ videoType: "video/mp4", videoBytes: video.length, photo: fileId(1) });
    expect(JSON.stringify(r.body)).not.toContain(String(say.video));
    expect(await files()).toEqual([say.video]);
    const id = (r.body.post as { id: string }).id;
    const play = await call(e, `${F}/video/${id}`, { cookie, headers: { Range: "bytes=4-11" } });
    expect([play.status, await play.text()]).toEqual([206, "ftypisom"]);
    expect(await post(`/video/${id}/remove`, {})).toEqual({ status: 200, body: { ok: true } });
    expect(await files()).toEqual([]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM media_objects").first<{ n: number }>())!.n).toBe(0);
    expect((await call(e, `${F}/video/${id}`, { cookie })).status).toBe(404);
    expect((await logs()).map((x) => [x.action, x.outcome])).toEqual([["forum.say", "ok"], ["forum.video", "ok"]]);
  });

  it("a video that says where it was taken, or whose post is refused, is thrown away", async () => {
    for (const says of [testMp4({ hidden: true }), testMp4({ drone: true })]) expect(await send(says)).toEqual({ status: 400, body: { error: "bad_video" } });
    expect(await files()).toEqual([]);
    ff.refuse = "not_member";
    expect((await send(testMp4())).status).toBe(409);
    expect(await files()).toEqual([]);
    ff.refuse = null;
    for (const [bad, status] of [[{ type: "video/webm" }, 400], [{ size: 0 }, 400], [{ size: SPONSOR_VIDEO_BYTES + 1 }, 413], [{ kind: "board" }, 400], [{ key: "x" }, 400]] as const)
      expect((await post("/video/start", { kind: "wcf", cohortId: null, groupId: null, type: "video/mp4", size: 100, ...bad })).status, JSON.stringify(bad)).toBe(status);
    // Only a moderator starts one: nothing is kept for anyone else.
    ff.staff.moderator = false;
    expect((await send(testMp4())).status).toBe(403);
    expect((await call(e, `${F}/video/start`, { method: "POST", write: false, cookie, body: "{}" })).status).toBe(403);
  });

  it("names a coach and takes one off, says only whether they chose to be listed, and never decides that for them", async () => {
    expect(await post("/coach", { id: CONTACT_B, on: true })).toEqual({ status: 200, body: { ok: true, coaches: [{ personId: CONTACT_B, name: "Bo Example", listed: false }] } });
    expect(ff.openTo.size).toBe(0);
    for (const bad of [{ id: "x", on: true }, { id: CONTACT_B }, { id: CONTACT_B, on: true, listed: true }]) expect((await post("/coach", bad)).status).toBe(400);
    expect(await post("/coach", { id: CONTACT_B, on: false })).toEqual({ status: 200, body: { ok: true, coaches: [] } });
    expect(await logs()).toEqual([{ action: "forum.coach", record_id: CONTACT_B, outcome: "ok", detail: "name a coach" }, { action: "forum.coach", record_id: CONTACT_B, outcome: "ok", detail: "take a coach off" }]);
  });

  it("a member's own post carries none of it, whatever Salesforce sends", async () => {
    seed({ kind: "class", author: CONTACT_A, text: "Hello", status: "waiting", heldFor: "Review first" });
    const d = await (await call(e, F, { cookie })).json<{ queue: { card: unknown }[] }>();
    expect(d.queue[0].card).toBeNull();
  });
});
