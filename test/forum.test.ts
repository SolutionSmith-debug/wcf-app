// The member community, staff side: who moderates and how a worrying post is handled are WCF's settings in Salesforce
// (WCF_AppForum has the last word). These tests cover what the Worker lets through, drops and logs. The member side's
// isolation tests are in member-isolation.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { CONTACT_A, CONTACT_B, json, outside, type Seen } from "./member-helpers";
import { CLASS_A, MOD, STAFF_FORUM_PATH, ff, group, resetForum, seed, staffForumFake } from "./forum-fake";
import { mf, resetMessages, talk } from "./messages-fake";
import { testJpeg } from "./photo-fake";
import { checkDecision, checkGroup, checkMessageDecision, cleanOverview, cleanStaffMessage, cleanStaffPost } from "../worker/forum-staff";
import { resetForumSample } from "../worker/forum-sample";
import { byNobody, cleanLine, cleanPhrase, cleanPostText, cleanSettings, messageOrder, queueOrder, type ForumOverview, type ForumSettings, type MemberForum, type StaffGroup, type ForumThread, type StaffPost, type StaffSpaceData } from "../src/lib/forum";
import type { MemberMessages } from "../src/lib/messages";
import { TOOLS } from "../worker/agent-tools";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const SETTINGS: ForumSettings = { open: true, posting: true, reviewFirst: true, holdWatched: true, supportNote: true, messages: true, photos: true, reviewPhotos: true, emailNotices: false, board: true, reportsToHide: 1, watchPhrases: ["one phrase"] };

describe("shaping and checking", () => {
  it("keeps a post's words as plain text", () => {
    expect(cleanPostText("  Hello\r\n\r\n\r\n\r\nthere\u0007\u202E  friend ", 100)).toBe("Hello\n\nthere friend");
    expect(cleanPostText("<b>bold</b> & https://example.org", 100)).toBe("<b>bold</b> & https://example.org"); // shown as text, never as markup
    for (const bad of ["", " \n\t ", 7, null, undefined, "x".repeat(101)]) expect(cleanPostText(bad, 100)).toBeNull();
    expect(cleanPhrase("  Can\u2019t  Go-On! ")).toBe("can't go on");
    for (const bad of ["x", "!!!", 5, "y".repeat(200)]) expect(cleanPhrase(bad)).toBeNull();
    expect(cleanLine("  Early\n walks\u202E ", 60)).toBe("Early walks");
    for (const bad of ["", " \n ", 5, null, "z".repeat(61)]) expect(cleanLine(bad, 60)).toBeNull();
  });

  it("takes the settings only whole, with exactly their own fields", () => {
    expect(cleanSettings({ ...SETTINGS, watchPhrases: [" One  PHRASE ", "one phrase", "Another one"] })).toEqual({ ...SETTINGS, watchPhrases: ["one phrase", "another one"] });
    const { open: _o, ...missing } = SETTINGS, { messages: _m, ...older } = SETTINGS;
    for (const bad of [null, {}, missing, older, { ...SETTINGS, photos: 1 }, { ...SETTINGS, moderators: ["x"] }, { ...SETTINGS, open: "true" }, { ...SETTINGS, reportsToHide: 6 }, { ...SETTINGS, reportsToHide: 1.5 },
      { ...SETTINGS, reportsToHide: -1 }, { ...SETTINGS, watchPhrases: "one" }, { ...SETTINGS, watchPhrases: ["x"] }, { ...SETTINGS, watchPhrases: Array(201).fill("a phrase") }])
      expect(cleanSettings(bad as Record<string, unknown> | null), JSON.stringify(bad).slice(0, 60)).toBeNull();
  });

  it("re-shapes a post for a moderator field by field, and never who reported it", () => {
    const raw = {
      id: "a2PWK00000POST0001", ref: "POST-000001", kind: "class", cohort: CLASS_A, space: "Class A", replyTo: "a2PWK00000POST0002", replyToText: "The thread",
      author: { personId: CONTACT_A, name: "Ann Example", email: "leak@example.org" }, postedBy: "Should not show", text: "Words", at: "2026-12-23T15:00:00Z", status: "waiting",
      heldFor: "reported", watch: true, reports: [{ reason: "safety", at: "2026-12-23T15:01:00Z", reporter: CONTACT_B }, { reason: "made up" }],
      decided: { action: "hide", by: "Mo Moderator", on: "2026-12-23T15:02:00Z", reason: "private", note: "leak" }, own: false, score: 27, workout: "Garage day\nPlank | 3 | 30 sec |  | My words",
    };
    const p = cleanStaffPost(raw)!;
    expect(p).toEqual({
      id: raw.id, ref: "POST-000001", kind: "class", cohortId: CLASS_A, groupId: null, space: "Class A", topic: null, nameless: false, picture: false, alt: null, workout: { title: "Garage day", rows: [{ exercise: "Plank", sets: 3, reps: "30 sec", rest: null, note: "My words" }] }, replyTo: { id: "a2PWK00000POST0002", text: "The thread" },
      author: { personId: CONTACT_A, name: "Ann Example" }, postedBy: null, text: "Words", at: "2026-12-23T15:00:00.000Z", status: "waiting", heldFor: "reported", watch: true,
      reports: [{ reason: "safety", at: "2026-12-23T15:01:00.000Z" }], decided: { action: "hide", by: "Mo Moderator", on: "2026-12-23T15:02:00.000Z", reason: "private" }, own: false, title: null, card: null,
    });
    expect(JSON.stringify(p)).not.toMatch(/leak|BBBBBB|27/);
    // Their own post as a participant: the words, and nothing about how it was handled.
    expect(cleanStaffPost({ ...raw, own: true })).toMatchObject({ own: true, heldFor: null, watch: false, reports: [], decided: null });
    for (const bad of [null, { ...raw, id: "x" }, { ...raw, kind: "staff" }, { ...raw, status: "Flagged" }, { ...raw, text: "" }, { ...raw, at: "soon" }, { ...raw, cohort: "x" }, { ...raw, group: CLASS_A }, { ...raw, kind: "group" }]) expect(cleanStaffPost(bad)).toBeNull();
    // Written by a member whose record was deleted since: never WCF's words.
    expect(byNobody(cleanStaffPost({ ...raw, author: null, postedBy: null })!)).toBe("A member whose record was deleted");
    expect(byNobody(cleanStaffPost({ ...raw, author: null, postedBy: "Mo Moderator" })!)).toBe("Warriors Choice Foundation");
    // A photo's description comes only with a photo.
    expect(cleanStaffPost({ ...raw, picture: "yes", alt: "A dog" })).toMatchObject({ picture: false, alt: null });
    expect(cleanStaffPost({ ...raw, picture: true, alt: " A\ndog " })).toMatchObject({ picture: true, alt: "A dog" });
  });

  it("reads anything out of shape as the safest setting, and gives the waiting list only to a moderator", () => {
    const d = cleanOverview({ moderator: false, canSet: true, settings: { open: "yes", reviewFirst: null, reportsToHide: 99, watchPhrases: ["Fine one", 7, "x"] }, queue: [{}], spaces: [{ kind: "graduates" }], own: 3, moderators: ["Mo", 5] });
    expect(d.settings).toEqual({ open: false, posting: true, reviewFirst: true, holdWatched: true, supportNote: true, messages: false, photos: false, reviewPhotos: true, emailNotices: false, board: false, reportsToHide: 1, watchPhrases: ["fine one"] });
    expect([d.queue, d.spaces, d.own, d.moderators]).toEqual([[], [], 0, ["Mo"]]);
    // Somebody who doesn't moderate gets no private message and no group, even if Salesforce sent some.
    const m = { id: "a2MWK00000MESG0001", text: "Private", at: "2026-12-23T15:00:00Z", status: "shown", reports: [{ reason: "unkind" }] };
    expect(cleanOverview({ moderator: false, messages: [m], groups: [{ id: CLASS_A, kind: "group", name: "Walks" }] })).toMatchObject({ messages: [], groups: [] });
    expect(cleanOverview({ moderator: true, messages: [m] }).messages).toHaveLength(1);
    expect(cleanOverview(null)).toMatchObject({ canSet: false, moderator: false, queue: [], moderators: [] });
  });

  it("puts safety reports and watch phrases first, then the oldest", () => {
    const p = (at: string, over: Partial<StaffPost> = {}) => ({ at, watch: false, reports: [], ...over }) as StaffPost;
    const sorted = [p("3"), p("1"), p("4", { watch: true }), p("2", { reports: [{ reason: "safety", at: null }] }), p("0", { reports: [{ reason: "unkind", at: null }] })].sort(queueOrder);
    expect(sorted.map((x) => x.at)).toEqual(["2", "4", "0", "1", "3"]);
  });

  it("takes a decision with exactly its own fields: a reason to hide, none to show", () => {
    const id = "a2PWK00000POST0001";
    expect(checkDecision({ id, action: "show" })).toEqual({ id, action: "show", reason: null });
    expect(checkDecision({ id, action: "hide", reason: "private" })).toEqual({ id, action: "hide", reason: "private" });
    for (const bad of [null, {}, { id, action: "hide" }, { id, action: "hide", reason: "because" }, { id, action: "show", reason: "private" }, { id, action: "delete" }, { id: "x", action: "show" }, { id, action: "show", by: STAFF }])
      expect(checkDecision(bad as Record<string, unknown> | null), JSON.stringify(bad)).toBeNull();
  });

  it("a private message reaches a moderator only when it was reported, with at most five before it", () => {
    const line = (n: number) => ({ from: { personId: CONTACT_A, name: "Ann Example", email: "leak@example.org" }, text: `Line ${n}`, at: "2026-12-23T15:00:00Z", status: "shown" });
    const raw = { id: "a2MWK00000MESG0009", ref: "MSG-9", talk: "a2TWK00000TALK0001", ...line(9), before: [1, 2, 3, 4, 5, 6, 7, 8].map(line), after: [line(10)], reports: [{ reason: "safety", at: "2026-12-23T15:05:00Z", reporter: CONTACT_B }] };
    const m = cleanStaffMessage(raw)!;
    expect(Object.keys(m).sort()).toEqual(["at", "before", "from", "id", "ref", "reports", "status", "text", "workout"]);
    expect(m.before.map((x) => x.text)).toEqual(["Line 4", "Line 5", "Line 6", "Line 7", "Line 8"]);
    expect(JSON.stringify(m)).not.toMatch(/leak@|BBBBBB|a2TWK|Line 10|Line 3/);
    for (const bad of [null, { ...raw, reports: [] }, { ...raw, reports: [{ reason: "made up" }] }, { ...raw, id: "x" }, { ...raw, status: "flagged" }]) expect(cleanStaffMessage(bad)).toBeNull();
    const at = (n: number, reason: string) => cleanStaffMessage({ ...raw, at: `2026-12-23T1${n}:00:00Z`, reports: [{ reason, at: null }] })!;
    expect([at(2, "other"), at(1, "unkind"), at(5, "safety")].sort(messageOrder).map((x) => x.reports[0].reason)).toEqual(["safety", "unkind", "other"]);
    const id = raw.id;
    expect([checkMessageDecision({ id, action: "leave" }), checkMessageDecision({ id, action: "hide", reason: "unkind" })]).toEqual([{ id, action: "leave", reason: null }, { id, action: "hide", reason: "unkind" }]);
    for (const bad of [null, { id, action: "show" }, { id, action: "hide" }, { id, action: "leave", reason: "unkind" }, { id: "x", action: "leave" }, { id, action: "leave", talk: "a2TWK00000TALK0001" }]) expect(checkMessageDecision(bad), JSON.stringify(bad)).toBeNull();
  });

  it("takes a topic or a group with exactly its own fields", () => {
    const g = { kind: "group", name: " Early  walks ", about: "", active: true };
    expect(checkGroup(g)).toEqual({ id: null, kind: "group", name: "Early walks", about: null, active: true });
    expect(checkGroup({ ...g, id: CLASS_A, kind: "topic", about: "Work" })).toEqual({ id: CLASS_A, kind: "topic", name: "Early walks", about: "Work", active: true });
    for (const bad of [null, {}, { ...g, kind: "class" }, { ...g, name: "" }, { ...g, name: "n".repeat(61) }, { ...g, about: "a".repeat(201) }, { ...g, active: "yes" }, { ...g, id: "x" }, { ...g, members: [CONTACT_A] }]) expect(checkGroup(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull();
  });

  it("gives AI agents nothing from the community", () => {
    expect(JSON.stringify(TOOLS).toLowerCase()).not.toMatch(/forum|community post|moderat|private message/);
  });
});

describe("as the signed-in staff member", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  let seen: Seen[];

  const signIn = async (on: ReturnType<typeof makeEnv>) => {
    const start = await call(on, `${APP}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(on, `${APP}/auth/callback?code=c&state=${state}`));
  };
  beforeEach(async () => {
    e = makeEnv({ MEMBER_COMMUNITY: "1" });
    await env.DB.batch(["sessions", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    resetForum();
    resetMessages();
    ff.people.set(CONTACT_A, { first: "Ann", last: "Example", classId: CLASS_A, graduate: false, photo: null });
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: CLASS_A, graduate: true, photo: null });
    seen = outside((u, init) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname.startsWith(STAFF_FORUM_PATH)) return staffForumFake(u, init);
      return undefined;
    });
    cookie = await signIn(e);
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const get = () => call(e, `${APP}/api/forum`, { cookie });
  const post = (path: string, body: unknown, init: { write?: boolean } = {}) => call(e, `${APP}/api/forum/${path}`, { method: "POST", write: init.write ?? true, cookie, body: JSON.stringify(body) });
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'forum.%' ORDER BY id").all()).results;
  const sent = (route: string) => ff.calls.filter((c) => c.route === route).map((c) => c.body);
  const LEAKS = /leak@|LEAK|Leak Name|reporter|High-Risk|"score"|moderatorIds|facilitator/;

  it("is off, and asks Salesforce nothing, unless it is switched on", async () => {
    const off = makeEnv();
    const ck = await signIn(off);
    seen.length = 0;
    const r = await call(off, `${APP}/api/forum`, { cookie: ck });
    expect([r.status, await r.json()]).toEqual([503, { error: "not_connected" }]);
    expect((await call(off, `${APP}/api/forum/decide`, { method: "POST", write: true, cookie: ck, body: JSON.stringify({ id: "a2PWK00000POST0001", action: "show" }) })).status).toBe(503);
    expect(seen).toEqual([]);
    expect((await call(e, `${APP}/api/forum`)).status).toBe(401);
    expect((await call(e, `${APP}/api/forum?all=1`, { cookie })).status).toBe(400);
  });

  it("a moderator gets the waiting list, most pressing first, without who reported or anything else Salesforce shouldn't send", async () => {
    seed({ kind: "class", author: CONTACT_A, text: "Read first", status: "waiting", heldFor: "Review first", shownOn: null });
    seed({ kind: "class", author: CONTACT_B, text: "Matched a phrase", status: "waiting", heldFor: "Watch phrase", watch: true, shownOn: null });
    seed({ kind: "graduates", author: CONTACT_B, text: "Reported", status: "waiting", heldFor: "Reported", reports: [{ by: CONTACT_A, reason: "unkind", open: true }] });
    const raw = await (await get()).text();
    const d = JSON.parse(raw) as ForumOverview;
    expect(d).toMatchObject({ moderator: true, canSet: false, moderators: [MOD], own: 0 });
    expect(d.queue.map((p) => [p.text, p.heldFor, p.watch, p.author?.name])).toEqual([
      ["Matched a phrase", "watch", true, "Bo Example"], ["Read first", "review", false, "Ann Example"], ["Reported", "reported", false, "Bo Example"],
    ]);
    expect(d.queue[2].reports).toEqual([{ reason: "unkind", at: expect.any(String) }]);
    expect(d.spaces).toEqual([
      { kind: "graduates", cohortId: null, groupId: null, name: null, posts: 2, lastPostOn: "2026-12-22T15:00:00.000Z" }, { kind: "class", cohortId: CLASS_A, groupId: null, name: "Class A", posts: 3, lastPostOn: null },
    ]);
    expect(raw).not.toMatch(LEAKS);
    expect(raw).not.toContain(`"${CONTACT_A}","reason"`);
  });

  it("a super admin who doesn't moderate sees the settings and no posts", async () => {
    ff.staff = { ...ff.staff, moderator: false, superAdmin: true };
    seed({ kind: "class", author: CONTACT_A, text: "Read first", status: "waiting", heldFor: "Review first", shownOn: null });
    const d = await (await get()).json<ForumOverview>();
    expect(d).toMatchObject({ moderator: false, canSet: true, queue: [], spaces: [] });
    expect(d.settings.watchPhrases).toEqual(["zz watch phrase"]);
    for (const [path, body] of [["space", { kind: "graduates" }], ["decide", { id: ff.posts[0].id, action: "show" }], ["say", { kind: "graduates", title: "Hello", text: "Hello" }]] as const)
      expect((await post(path, body)).status, path).toBe(403);
    expect(ff.posts[0].status).toBe("waiting");
  });

  it("everyone else is refused, and it is written down", async () => {
    ff.staff = { ...ff.staff, moderator: false, superAdmin: false };
    seed({ kind: "class", author: CONTACT_A, text: "Read first", status: "waiting", heldFor: "Review first", shownOn: null });
    expect([(await get()).status, await (await get()).json()]).toEqual([403, { error: "forbidden" }]);
    expect((await post("decide", { id: ff.posts[0].id, action: "show" })).status).toBe(403);
    expect((await post("settings", SETTINGS)).status).toBe(403);
    expect((await logs()).map((l) => [l.action, l.outcome])).toEqual([["forum.decide", "denied"], ["forum.settings", "denied"]]);
  });

  it("shows a post, or takes it down with a reason, and logs the action without the words", async () => {
    const p = seed({ kind: "class", author: CONTACT_A, text: "Private words here", status: "waiting", heldFor: "Review first", shownOn: null });
    let r = await post("decide", { id: p.id, action: "show" });
    expect(r.status).toBe(200);
    expect((await r.json<{ post: StaffPost }>()).post).toMatchObject({ id: p.id, status: "shown", decided: { action: "show", by: MOD } });
    r = await post("decide", { id: p.id, action: "hide", reason: "private" });
    const hidden = await r.text();
    expect(JSON.parse(hidden)).toMatchObject({ ok: true, post: { status: "hidden", decided: { action: "hide", reason: "private" } } });
    expect(hidden).not.toMatch(LEAKS);
    expect(sent("POST decide")).toEqual([{ post: p.id, action: "show" }, { post: p.id, action: "hide", reason: "private" }]);
    for (const bad of [{ id: p.id, action: "hide" }, { id: p.id, action: "hide", reason: "long story" }, { id: p.id, action: "show", note: "x" }, { id: "x", action: "show" }, { post: p.id, action: "show" }])
      expect((await post("decide", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post("decide", { id: p.id, action: "show" }, { write: false })).status).toBe(403);
    expect(sent("POST decide")).toHaveLength(2);
    expect(await logs()).toEqual([
      { action: "forum.decide", record_id: p.id, outcome: "ok", detail: "show" }, { action: "forum.decide", record_id: p.id, outcome: "ok", detail: "hide: private" },
    ]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Private words|Ann/);
  });

  it("a post on the board comes without its writer; a moderator who asks gets the name for that one, and the look is logged", async () => {
    const p = seed({ kind: "board", author: CONTACT_A, text: "Hard week", status: "waiting", heldFor: "Review first", shownOn: null });
    const wcf = seed({ kind: "board", author: null, text: "From WCF" }), named = seed({ kind: "class", author: CONTACT_B, text: "In class" });
    seed({ kind: "board", parent: p.id, author: CONTACT_B, text: "Same here" });
    const over = await (await get()).text(), space = await (await post("space", { kind: "board" })).text();
    for (const raw of [over, space]) expect(raw).not.toMatch(/Ann|Bo Example|003WK/);
    expect((JSON.parse(over) as ForumOverview).queue).toMatchObject([{ text: "Hard week", nameless: true, author: null, postedBy: null }]);
    expect((JSON.parse(space) as StaffSpaceData).threads.map((t) => [t.text, t.nameless, t.postedBy, t.replies.length])).toEqual([["Hard week", true, null, 1], ["From WCF", false, MOD, 0]]);
    expect(await logs()).toEqual([]);
    // Deciding on it doesn't give the name away either.
    expect(await (await post("decide", { id: p.id, action: "show" })).text()).not.toMatch(/Ann|003WK/);
    const r = await post("writer", { id: p.id });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, author: { personId: CONTACT_A, name: "Ann Example" } }]);
    // Only a post on the board, only their own request, and never their own post.
    expect((await post("writer", { id: named.id })).status).toBe(404);
    expect((await post("writer", { id: wcf.id })).status).toBe(404);
    for (const bad of [{}, { id: "x" }, { id: p.id, contact: CONTACT_A }, { post: p.id }]) expect((await post("writer", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post("writer", { id: p.id }, { write: false })).status).toBe(403);
    ff.staff.ownContact = CONTACT_A;
    expect(await (await post("writer", { id: p.id })).json()).toEqual({ error: "own_record" });
    ff.staff = { ...ff.staff, moderator: false, superAdmin: true, ownContact: null };
    expect((await post("writer", { id: p.id })).status).toBe(403);
    expect((await logs()).filter((l) => l.action === "forum.writer").map((l) => [l.record_id, l.outcome, l.detail])).toEqual([
      [p.id, "ok", "saw who wrote a post without a name"], [named.id, "denied", "not_found"], [wcf.id, "denied", "not_found"], [p.id, "denied", "own_record"], [p.id, "denied", "forbidden"],
    ]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Ann|Hard week/);
  });

  it("passes on Salesforce's refusals: their own post as a participant, a post already taken back, no such post", async () => {
    const mine = seed({ kind: "class", author: CONTACT_A, text: "Mine", status: "waiting", heldFor: "Review first", shownOn: null });
    ff.staff.ownContact = CONTACT_A;
    let r = await post("decide", { id: mine.id, action: "show" });
    expect([r.status, await r.json()]).toEqual([403, { error: "own_record" }]);
    expect(mine.status).toBe("waiting");
    const gone = seed({ kind: "class", author: CONTACT_B, text: "Taken back", status: "removed" });
    r = await post("decide", { id: gone.id, action: "show" });
    expect([r.status, await r.json()]).toEqual([409, { error: "gone" }]);
    expect((await post("decide", { id: "a2PWK00000POST9999", action: "show" })).status).toBe(404);
    expect((await logs()).map((l) => [l.outcome, l.detail])).toEqual([["denied", "show (own_record)"], ["denied", "show (gone)"], ["denied", "show (not_found)"]]);
    // Their own post never reaches the waiting list, even if Salesforce sent it.
    expect((await (await get()).json<ForumOverview>()).queue.map((p) => p.text)).toEqual([]);
  });

  it("reads one space, and only posts from that space", async () => {
    const t = seed({ kind: "class", author: CONTACT_A, text: "A thread" });
    seed({ kind: "class", parent: t.id, author: CONTACT_B, text: "A reply", status: "hidden" });
    seed({ kind: "graduates", author: CONTACT_B, text: "Another space" });
    const r = await post("space", { kind: "class", cohortId: CLASS_A });
    const raw = await r.text();
    const d = JSON.parse(raw) as StaffSpaceData;
    expect(d.space).toEqual({ kind: "class", cohortId: CLASS_A, groupId: null, name: "Class A" });
    expect(d.threads.map((x) => [x.text, x.replies.map((y) => [y.text, y.status])])).toEqual([["A thread", [["A reply", "hidden"]]]]);
    expect(raw).not.toMatch(LEAKS);
    expect(sent("POST space")).toEqual([{ kind: "class", cohort: CLASS_A, before: null }]);
    for (const bad of [{ kind: "class" }, { kind: "group" }, { kind: "group", cohortId: CLASS_A, groupId: CLASS_A }, { kind: "graduates", groupId: CLASS_A }, { kind: "graduates", cohortId: CLASS_A }, { kind: "staff" }, { kind: "class", cohortId: "x" }, { kind: "graduates", before: { at: "x", id: t.id } }, { kind: "graduates", contact: CONTACT_A }])
      expect((await post("space", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post("space", { kind: "class", cohortId: "a1OWK0000000NOPEAA" })).status).toBe(404);
  });

  it("posts and replies as WCF, and logs that without the words", async () => {
    let r = await post("say", { kind: "class", cohortId: CLASS_A, title: " First night ", text: "  Welcome, class  " });
    expect(r.status).toBe(200);
    const first = (await r.json<{ post: StaffPost }>()).post;
    expect(first).toMatchObject({ author: null, postedBy: MOD, title: "First night", text: "Welcome, class", status: "shown", kind: "class", cohortId: CLASS_A });
    r = await post("say", { parent: first.id, text: "And a reply" });
    const reply = (await r.json<{ post: StaffPost }>()).post;
    expect(reply.replyTo).toEqual({ id: first.id, text: "First night\nWelcome, class" });
    // And to a reply: what it answers is that reply, not the post.
    r = await post("say", { parent: reply.id, text: "Further down" });
    expect((await r.json<{ post: StaffPost }>()).post.replyTo).toEqual({ id: reply.id, text: "And a reply" });
    expect(sent("POST say")).toEqual([{ kind: "class", cohort: CLASS_A, title: "First night", text: "Welcome, class" }, { parent: first.id, text: "And a reply" }, { parent: reply.id, text: "Further down" }]);
    for (const bad of [{ kind: "class", title: "Hi", text: "Hi" }, { kind: "graduates", text: "No subject" }, { parent: first.id, title: "Hi", text: "Hi" }, { parent: first.id, kind: "class", cohortId: CLASS_A, text: "Hi" }, { parent: "x", text: "Hi" }, { kind: "graduates", title: "Hi", text: "Hi", as: "Ann" }])
      expect((await post("say", bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await (await post("say", { kind: "graduates", title: "Hi", text: "x".repeat(2001) })).json()).toEqual({ error: "bad_text" });
    expect(await (await post("say", { parent: first.id, text: "x".repeat(1001) })).json()).toEqual({ error: "bad_text" });
    expect((await logs()).map((l) => [l.action, l.outcome, l.detail])).toEqual([["forum.say", "ok", "post"], ["forum.say", "ok", "reply"], ["forum.say", "ok", "reply"]]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Welcome|First night|And a reply|Further/);
  });

  it("a reported private message: the moderator sees it, decides, and every look and decision is logged without the words", async () => {
    ff.people.set("003WK0000000CCCCCC", { first: "Cy", last: "Example", classId: null, graduate: true, photo: null });
    ff.people.get(CONTACT_A)!.graduate = true;
    talk(CONTACT_A, CONTACT_B, [[true, "Hi Bo"], [false, "Hello yourself"], [false, "Unkind words"], [true, "Please stop"]]);
    talk(CONTACT_A, "003WK0000000CCCCCC", [[true, "Nobody reported this"]]);
    expect((await (await get()).json<ForumOverview>()).messages).toEqual([]);
    expect(await logs()).toEqual([]); // nothing was seen, so there is nothing to write down
    const m = mf.messages[2];
    m.reports.push({ by: CONTACT_A, reason: "unkind", open: true });
    m.workout = "Garage day\nPlank | 3 | 30 sec |  | My words"; // the moderator reads that too: its name and notes are the writer's words
    const raw = await (await get()).text(), d = JSON.parse(raw) as ForumOverview;
    expect(d.messages).toEqual([{
      id: m.id, ref: "MSG-0003", from: { personId: CONTACT_B, name: "Bo Example" }, text: "Unkind words", workout: { title: "Garage day", rows: [{ exercise: "Plank", sets: 3, reps: "30 sec", rest: null, note: "My words" }] }, at: expect.any(String), status: "shown", reports: [{ reason: "unkind", at: expect.any(String) }],
      before: [{ from: { personId: CONTACT_A, name: "Ann Example" }, text: "Hi Bo", workout: null, at: expect.any(String), status: "shown" }, { from: { personId: CONTACT_B, name: "Bo Example" }, text: "Hello yourself", workout: null, at: expect.any(String), status: "shown" }],
    }]);
    expect(raw).not.toMatch(LEAKS);
    expect(raw).not.toMatch(/Please stop|Nobody reported|a2TWK/);
    // There is no way to ask for a conversation, or for a message nobody reported.
    for (const path of ["messages", "talk", "conversation", `message/${m.id}`]) expect((await call(e, `${APP}/api/forum/${path}`, { cookie })).status, path).toBe(404);
    expect((await post("message", { id: mf.messages[0].id, action: "hide", reason: "unkind" })).status).toBe(404);
    for (const bad of [{ id: m.id, action: "show" }, { id: m.id, action: "hide" }, { message: m.id, action: "leave" }, { id: m.id, action: "leave", note: "x" }]) expect((await post("message", bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await (await post("message", { id: m.id, action: "hide", reason: "unkind" })).json()).toEqual({ ok: true });
    expect([m.status, m.reports[0].open]).toEqual(["hidden", false]);
    expect(sent("POST message").at(-1)).toEqual({ message: m.id, action: "hide", reason: "unkind" });
    m.reports[0].open = true;
    expect((await post("message", { id: m.id, action: "leave" })).status).toBe(200);
    // Someone in the conversation never decides on it.
    m.reports[0].open = true;
    ff.staff.ownContact = CONTACT_B;
    expect([(await post("message", { id: m.id, action: "leave" })).status]).toEqual([403]);
    expect((await logs()).map((l) => [l.action, l.outcome, l.detail])).toEqual([
      ["forum.message", "ok", "saw 1 reported"], ["forum.message", "denied", "hide: unkind (not_found)"], ["forum.message", "ok", "hide: unkind"], ["forum.message", "ok", "leave"], ["forum.message", "denied", "leave (own_record)"],
    ]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Unkind words|Hello yourself|Ann Example|Bo Example/);
    // A super admin who doesn't moderate gets none of it.
    ff.staff = { ...ff.staff, moderator: false, superAdmin: true, ownContact: null };
    expect((await (await get()).json<ForumOverview>()).messages).toEqual([]);
    expect((await post("message", { id: m.id, action: "leave" })).status).toBe(403);
  });

  it("adds, changes and closes a topic or a group, and logs that without its name", async () => {
    let r = await post("group", { kind: "group", name: " Early  walks ", about: "", active: true });
    expect(r.status).toBe(200);
    const raw = await r.text(), g = (JSON.parse(raw) as { groups: StaffGroup[] }).groups[0];
    expect(g).toEqual({ id: expect.any(String), kind: "group", name: "Early walks", about: null, active: true, posts: 0, members: 0 });
    expect(raw).not.toMatch(LEAKS);
    expect(sent("POST group")).toEqual([{ id: null, kind: "group", name: "Early walks", about: null, active: true }]);
    r = await post("group", { kind: "group", name: "early walks", about: null, active: true });
    expect([r.status, await r.json()]).toEqual([409, { error: "same_name" }]);
    expect((await post("group", { id: g.id, kind: "group", name: "Morning walks", about: "Before breakfast", active: false })).status).toBe(200);
    expect(ff.groups).toMatchObject([{ name: "Morning walks", active: false }]);
    expect((await post("group", { kind: "group", name: "Walks", active: true, owner: CONTACT_A })).status).toBe(400);
    ff.staff = { ...ff.staff, moderator: false, superAdmin: true };
    expect((await post("group", { kind: "topic", name: "Work", active: true })).status).toBe(403);
    expect((await logs()).map((l) => [l.outcome, l.detail])).toEqual([["ok", "add a group"], ["denied", "add a group (same_name)"], ["ok", "close a group"], ["denied", "add a topic (forbidden)"]]);
    expect(JSON.stringify(await logs())).not.toMatch(/walks/i);
  });

  it("reads a group and posts there or under a topic as WCF", async () => {
    const walks = group("group", "Early walks"), work = group("topic", "Work");
    seed({ kind: "group", group: walks.id, author: CONTACT_B, text: "In the group" });
    seed({ kind: "graduates", group: work.id, author: CONTACT_B, text: "About work" });
    const d = await (await post("space", { kind: "group", groupId: walks.id })).json<StaffSpaceData>();
    expect([d.space, d.threads.map((t) => t.text)]).toEqual([{ kind: "group", cohortId: null, groupId: walks.id, name: "Early walks" }, ["In the group"]]);
    expect((await (await post("space", { kind: "graduates" })).json<StaffSpaceData>()).threads.map((t) => [t.text, t.topic])).toEqual([["About work", "Work"]]);
    expect((await (await post("say", { kind: "group", groupId: walks.id, title: "Hello", text: "Welcome" })).json<{ post: StaffPost }>()).post).toMatchObject({ kind: "group", groupId: walks.id, author: null });
    expect((await (await post("say", { kind: "graduates", topic: work.id, title: "Hello", text: "A tip" })).json<{ post: StaffPost }>()).post).toMatchObject({ kind: "graduates", topic: "Work" });
    expect(sent("POST say")).toEqual([{ kind: "group", group: walks.id, title: "Hello", text: "Welcome" }, { kind: "graduates", topic: work.id, title: "Hello", text: "A tip" }]);
    for (const bad of [{ kind: "group", title: "Hi", text: "Hi" }, { kind: "group", groupId: walks.id, topic: work.id, title: "Hi", text: "Hi" }, { kind: "class", cohortId: CLASS_A, topic: work.id, title: "Hi", text: "Hi" }, { kind: "graduates", topic: "x", title: "Hi", text: "Hi" }, { parent: ff.posts[0].id, topic: work.id, text: "Hi" }])
      expect((await post("say", bad)).status, JSON.stringify(bad)).toBe(400);
  });

  it("shows a moderator the photo on a post, taken apart first", async () => {
    const p = seed({ kind: "graduates", author: CONTACT_B, text: "Look", status: "waiting", heldFor: "Photo", shownOn: null, picture: testJpeg(300, 200, { exif: "GPS 26.9 -80.1" }), alt: "A trail" });
    expect((await (await get()).json<ForumOverview>()).queue[0]).toMatchObject({ heldFor: "photo", picture: true, alt: "A trail" });
    const r = await call(e, `${APP}/api/forum/photo/${p.id}`, { cookie });
    expect([r.status, r.headers.get("Content-Type"), r.headers.get("Cache-Control")]).toEqual([200, "image/jpeg", "no-store"]);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect([...bytes.slice(0, 2)]).toEqual([0xff, 0xd8]);
    expect(new TextDecoder("latin1").decode(bytes)).not.toContain("GPS");
    expect((await call(e, `${APP}/api/forum/photo/${seed({ kind: "graduates", author: CONTACT_B, text: "No photo" }).id}`, { cookie })).status).toBe(404);
    for (const bad of ["x", "..%2F..%2Fphoto"]) expect((await call(e, `${APP}/api/forum/photo/${bad}`, { cookie })).status, bad).toBe(400);
    expect((await call(e, `${APP}/api/forum/photo/${p.id}`)).status).toBe(401);
    // A photo that is for a different post is not shown.
    ff.answerAs = CONTACT_A;
    expect((await call(e, `${APP}/api/forum/photo/${p.id}`, { cookie })).status).toBe(502);
    ff.answerAs = null;
    ff.staff = { ...ff.staff, moderator: false, superAdmin: true };
    expect((await call(e, `${APP}/api/forum/photo/${p.id}`, { cookie })).status).toBe(403);
  });

  it("only a super admin changes the settings, and it can't be opened with nobody moderating", async () => {
    expect((await post("settings", SETTINGS)).status).toBe(403);
    ff.staff = { ...ff.staff, superAdmin: true };
    let r = await post("settings", { ...SETTINGS, watchPhrases: ["  One PHRASE ", "A second one"] });
    expect(r.status).toBe(200);
    expect((await r.json<{ data: ForumOverview }>()).data.settings).toEqual({ ...SETTINGS, watchPhrases: ["one phrase", "a second one"] });
    expect(sent("POST settings")[1]).toEqual({ ...SETTINGS, watchPhrases: ["one phrase", "a second one"] });
    for (const bad of [{ ...SETTINGS, extra: true }, { open: true }, { ...SETTINGS, reportsToHide: 9 }, { ...SETTINGS, moderator: STAFF }])
      expect((await post("settings", bad)).status, JSON.stringify(bad).slice(0, 50)).toBe(400);
    ff.staff.moderators = [];
    r = await post("settings", SETTINGS);
    expect([r.status, await r.json()]).toEqual([409, { error: "no_moderator" }]);
    expect((await post("settings", { ...SETTINGS, open: false })).status).toBe(200);
    // The log says which switches are on and how many phrases: never the phrases.
    const l = await logs();
    expect(l.map((x) => [x.outcome, x.detail])).toEqual([
      ["denied", "on: open, posting, reviewFirst, holdWatched, supportNote, messages, photos, reviewPhotos, board; reports to hide: 1; phrases: 1 (forbidden)"],
      ["ok", "on: open, posting, reviewFirst, holdWatched, supportNote, messages, photos, reviewPhotos, board; reports to hide: 1; phrases: 2"],
      ["denied", "on: open, posting, reviewFirst, holdWatched, supportNote, messages, photos, reviewPhotos, board; reports to hide: 1; phrases: 1 (no_moderator)"],
      ["ok", "on: posting, reviewFirst, holdWatched, supportNote, messages, photos, reviewPhotos, board; reports to hide: 1; phrases: 1"],
    ]);
    expect(JSON.stringify(l)).not.toMatch(/one phrase|second/);
  });
});

describe("sample data (localhost)", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  beforeEach(async () => {
    resetForumSample();
    await env.DB.batch(["members", "member_sessions", "throttle"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
  });

  it("a sample member posts, a sample moderator shows it, and both sides follow the same rules", async () => {
    const start = await call(e, `${LOCAL}/api/member/sample`);
    const member = (start.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const staff = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const feed = async () => (await call(e, `${LOCAL}/api/member/forum`, { cookie: member })).json<MemberForum>();
    const say = (path: string, body: unknown, ck = member, base = "/api/member/forum/") => call(e, `${LOCAL}${base}${path}`, { method: "POST", write: true, cookie: ck, body: JSON.stringify(body) });

    const f = await feed();
    expect(f).toMatchObject({ open: true, posting: true });
    expect(f.spaces.map((s) => s.kind)).toEqual(["class", "graduates", "board", "wcf", "standard"]);
    // Without the sealed refs: they are random letters, which now and then spell a name.
    expect(JSON.stringify(f).replace(/[\w-]{60,}/g, "")).not.toMatch(/003SAMPLE|a0PSAMPLE|a0CSAMPLE|Sample Staff|Park|Nolan/);
    // Nobody reads a post first in the sample settings: it shows at once, and only the one with a watch phrase is on the moderators' list.
    const r = await say("post", { space: f.spaces[0].ref, title: "Hello", text: "A sample hello" });
    expect(await r.json()).toMatchObject({ support: false, post: { state: "shown", mine: true, title: "Hello", text: "A sample hello" } });
    expect((await (await say("post", { space: f.spaces[0].ref, title: "Hello", text: "about the sample watch phrase" })).json<{ support: boolean }>()).support).toBe(true);

    const o = await (await call(e, `${LOCAL}/api/forum`, { cookie: staff })).json<ForumOverview>();
    expect(o).toMatchObject({ moderator: true, canSet: true });
    expect(o.queue.some((p) => p.text === "A sample hello")).toBe(false);
    const flagged = o.queue.find((p) => p.text === "about the sample watch phrase")!;
    expect(flagged).toMatchObject({ status: "shown", heldFor: null, watch: true, decided: null });
    expect(o.queue[0].watch || o.queue[0].reports.some((x) => x.reason === "safety")).toBe(true);
    expect((await say("decide", { id: flagged.id, action: "show" }, staff, "/api/forum/")).status).toBe(200);
    // Read once: it stays up and leaves the list.
    expect((await (await call(e, `${LOCAL}/api/forum`, { cookie: staff })).json<ForumOverview>()).queue.some((p) => p.id === flagged.id)).toBe(false);
    expect((await feed()).spaces[0].posts.find((p) => p.text === "about the sample watch phrase")!.state).toBe("shown");
    const shown = (await feed()).spaces[0].posts.find((p) => p.text === "A sample hello")!;
    expect(shown.state).toBe("shown");

    // One with replies opens with all of them, and an answer to a reply says which one it is under.
    const talk = (await feed()).spaces[0].posts.find((p) => p.count > 1)!, open = await (await say("thread", { post: talk.ref })).json<ForumThread>();
    expect(open).toMatchObject({ kind: "class", missing: 0, post: { ref: talk.ref, title: talk.title, count: talk.count } });
    expect(open.replies.filter((x) => x.state !== "gone")).toHaveLength(talk.count);
    expect(open.replies.some((x) => open.replies.some((y) => y.ref === x.to))).toBe(true);

    // Report someone else's post: it goes back to the moderators and out of the space.
    const other = (await feed()).spaces[0].posts.find((p) => !p.mine && !p.wcf && p.state === "shown")!;
    expect((await say("report", { post: other.ref, reason: "unkind" })).status).toBe(200);
    expect((await feed()).spaces[0].posts.some((p) => p.text === other.text)).toBe(false);
    expect((await say("report", { post: shown.ref, reason: "other" })).status).toBe(409);
    expect((await say("remove", { post: shown.ref })).status).toBe(200);

    // A super admin closes it: members see that, and can't post.
    const closed = await say("settings", { ...o.settings, open: false }, staff, "/api/forum/");
    expect(closed.status).toBe(200);
    expect(await feed()).toEqual({ open: false, posting: false, photos: false, messages: false, spaces: [], asks: [], topics: [], groups: [], since: null, notices: null, studies: true });
    expect([(await say("post", { space: f.spaces[0].ref, title: "Hello", text: "Still there?" })).status]).toEqual([409]);
  });

  it("a sample graduate joins a group, writes to another, blocks and reports; the moderator sees only what was reported", async () => {
    const start = await call(e, `${LOCAL}/api/member/sample`);
    const member = (start.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const staff = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const go = (path: string, body?: unknown, ck = member) => call(e, `${LOCAL}/api/${path}`, body === undefined ? { cookie: ck } : { method: "POST", write: true, cookie: ck, body: JSON.stringify(body) });
    const f = await (await go("member/forum")).json<MemberForum>();
    expect(f).toMatchObject({ photos: true, messages: true, notices: { on: true } });
    expect(f.topics.length).toBeGreaterThan(1);
    const open = f.groups.find((g) => !g.joined)!;
    expect((await go("member/forum/open", { group: open.ref })).status).toBe(404); // not until they join
    expect(await (await go("member/forum/group", { group: open.ref, in: true })).json()).toEqual({ joined: true, members: open.members + 1 });
    expect((await go("member/forum/open", { group: open.ref })).status).toBe(200);
    const list = async () => (await go("member/messages")).json<MemberMessages>();
    const l = await list(), t = l.talks[0];
    expect(l).toMatchObject({ member: true, on: true, takes: true });
    const th = await (await go("member/messages/open", { talk: t.talk })).json<{ messages: { ref: string; mine: boolean; text: string }[] }>();
    // Taking back the one message that was waiting for an answer lets them write again.
    const talkTo = async (talk: string) => (await go("member/messages/open", { talk })).json<{ state: string; messages: { ref: string }[] }>();
    const blake = l.talks[1].talk, waiting = await talkTo(blake);
    expect(waiting).toMatchObject({ state: "wait", messages: [{}] });
    expect((await go("member/messages/remove", { message: waiting.messages[0].ref })).status).toBe(200);
    expect(await talkTo(blake)).toMatchObject({ state: "ok", messages: [] });
    const theirs = th.messages.find((m) => !m.mine)!;
    expect((await go("member/messages/report", { message: theirs.ref, reason: "unkind" })).status).toBe(200);
    const o = await (await go("forum", undefined, staff)).json<ForumOverview>();
    expect(o.messages.some((m) => m.text === theirs.text)).toBe(true);
    expect((await go("member/messages/block", { person: t.person.ref, on: true })).status).toBe(200);
    const after = await list();
    expect([after.talks.some((x) => x.person.name === t.person.name), after.blocked.map((p) => p.name)]).toEqual([false, [t.person.name]]);
    expect(JSON.stringify([f, l, th, after])).not.toMatch(/003SAMPLE|a2[GTM]SAMPLE/);
  });
});
