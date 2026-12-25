// "Something new in your WCF account" (worker/forum-news.ts): who gets it, when, and that it gives nothing away. And the
// numbers the app and Salesforce must agree on for the community and private messages.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, SF_SERVICE, json, mails, outside, type Seen } from "./member-helpers";
import { FORUM_PATH, ff, forumFake, resetForum } from "./forum-fake";
import { forumNewsHourly } from "../worker/forum-news";
import { createInvite } from "../worker/member-store";
import { fitted } from "../src/lib/photo";
import { ABOUT_MAX, ALT_MAX, GROUPS_MAX, GROUP_NAME_MAX, HIDE_REASONS, PAGE, PHRASES_MAX, PHRASE_MAX, POST_MAX, REPLY_MAX, REPORTS_TO_HIDE_MAX, REPORT_REASONS, SETTING_FLAGS, THREAD_MAX, branches, hasFresh, replyTakenBack, startOf, subjectOf, takenBack, type ForumPost, type ForumReply } from "../src/lib/forum";
import { DOG_MAX, GIFT_MAX, TITLE_MAX } from "../src/lib/forum";
import { HELP } from "../src/lib/contacts";
import { MESSAGE_MAX, MESSAGE_PAGE, MESSAGE_TERMS, REPORT_CONTEXT } from "../src/lib/messages";
import rules from "../salesforce/classes/WCF_Forum.cls?raw";
import messagesApex from "../salesforce/classes/WCF_MemberMessages.cls?raw";
import contactsApex from "../salesforce/classes/WCF_ForumContacts.cls?raw";
import featuresApex from "../salesforce/classes/WCF_ForumFeatures.cls?raw";
import staffApex from "../salesforce/classes/WCF_AppForum.cls?raw";

const e = makeEnv({ APP_ORIGIN: APP, MEMBER_COMMUNITY: "1", ...SF_SERVICE });
/** An hour on Dec 23 2026, Eastern (UTC-5). */
const at = (hour: number, minute = 0) => Date.UTC(2026, 11, 23, hour + 5, minute);

describe("the \"something new\" email", () => {
  let seen: Seen[];
  beforeEach(async () => {
    await env.DB.batch(["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "audit_log"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    resetForum();
    seen = outside((u, init) => (u.pathname.startsWith(FORUM_PATH) ? forumFake(u, init) : undefined));
  });
  afterEach(() => vi.restoreAllMocks());

  async function account(contactId: string, email: string) {
    const code = await createInvite(e, { contactId, email, source: "staff" });
    expect((await new Browser(e).post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    await env.DB.exec("DELETE FROM outbox");
    seen.length = 0;
  }
  const asked = () => seen.filter((s) => s.url.includes("wcfmemberforum")).map((s) => s.url.split("/").pop());
  const logged = async () => (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.news'").all()).results;

  it("says only that something is new and how to sign in, and marks the person before it is sent", async () => {
    await account(CONTACT_A, "ann@example.org");
    ff.due = [{ contactId: CONTACT_A, email: "Ann@Example.org", from: "Bo Example", replies: 2, group: "Early walks" }];
    expect(await forumNewsHourly(e, at(10))).toEqual({ sent: 1 });
    expect(ff.noticed).toEqual([CONTACT_A]);
    expect(asked()).toEqual(["due", "noticed"]);
    const out = await mails(e);
    expect(out).toHaveLength(1);
    expect([out[0].to, out[0].subject]).toEqual(["ann@example.org", "Something new is in your WCF account"]);
    expect(out[0].text).toContain(`${APP}/member/signin`);
    expect(out[0].text).toContain("Sign in, open Community, and switch them off there.");
    expect(`${out[0].subject} ${out[0].text.replace("open Community", "")}`).not.toMatch(/Bo |Early walks|communit|message|repl|graduate|group|Resiliency|service dog|program|class/i);
    expect(await logged()).toEqual([{ record_id: CONTACT_A, detail: "outbox" }]);
  });

  it("goes only to an account whose sign-in address is the one Salesforce holds", async () => {
    await account(CONTACT_A, "ann@example.org");
    ff.due = [{ contactId: CONTACT_A, email: "someone-else@example.org" }, { contactId: CONTACT_B, email: "bo@example.org" }, { contactId: "x", email: "ann@example.org" }, { contactId: CONTACT_A, email: "not an address" }, null];
    expect(await forumNewsHourly(e, at(10))).toEqual({ sent: 0 });
    expect([await mails(e), ff.noticed, await logged()]).toEqual([[], [], []]);
  });

  it("goes out from 9 AM up to 8 PM Eastern, and asks Salesforce nothing outside that", async () => {
    await account(CONTACT_A, "ann@example.org");
    for (const [h, m] of [[0, 30], [8, 59], [20, 0], [23, 0]]) expect(await forumNewsHourly(e, at(h, m)), `${h}:${m}`).toBeNull();
    expect(asked()).toEqual([]);
    for (const [h, m] of [[9, 0], [19, 59]]) expect(await forumNewsHourly(e, at(h, m)), `${h}:${m}`).toEqual({ sent: 0 });
  });

  it("is off with the community, and without a service user or a sign-in address", async () => {
    for (const over of [{ MEMBER_COMMUNITY: "0" }, { SF_MEMBER_CLIENT_SECRET: "" }, { APP_ORIGIN: "" }, { MEMBER_KEY: "" }]) expect(await forumNewsHourly({ ...e, ...over }, at(10)), JSON.stringify(over)).toBeNull();
    expect(asked()).toEqual([]);
  });

  it("stops if nobody could be marked, so nobody gets the same email every hour", async () => {
    await account(CONTACT_A, "ann@example.org");
    vi.restoreAllMocks();
    outside((u) => (u.pathname.endsWith("/due") ? json({ people: [{ contactId: CONTACT_A, email: "ann@example.org" }] }) : u.pathname.endsWith("/noticed") ? json({ error: "server_error" }, 500) : undefined));
    await expect(forumNewsHourly(e, at(10))).rejects.toThrow();
    expect(await mails(e)).toEqual([]);
  });
});

describe("what the app and Salesforce must agree on", () => {
  const number = (src: string, name: string) => Number(new RegExp(`\\b${name} = (\\d+)`).exec(src)?.[1]);
  it("the same limits on both sides", () => {
    const ours = { POST_MAX, REPLY_MAX, THREAD_MAX, ALT_MAX, GROUP_NAME_MAX, ABOUT_MAX, PAGE, PHRASES_MAX, PHRASE_MAX, GROUPS_MAX, REPORTS_MAX: REPORTS_TO_HIDE_MAX };
    expect(Object.fromEntries(Object.keys(ours).map((k) => [k, number(rules, k)]))).toEqual(ours);
    expect([number(messagesApex, "TEXT_MAX"), number(messagesApex, "PAGE")]).toEqual([MESSAGE_MAX, MESSAGE_PAGE]);
    expect([number(featuresApex, "TITLE_MAX"), number(featuresApex, "DOG_MAX"), number(featuresApex, "GIFT_MAX")]).toEqual([TITLE_MAX, DOG_MAX, GIFT_MAX]);
  });
  it("the same things someone open to contact can help with", () => {
    expect([.../HELP = new List<String>\{([^}]*)\}/.exec(contactsApex)![1].matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(HELP.map((h) => h.value));
  });
  it("a moderator gets as many messages before a reported one as members were told", () => {
    expect(number(staffApex, "CONTEXT")).toBe(REPORT_CONTEXT);
    expect(MESSAGE_TERMS.points.join(" ")).toContain(`the ${REPORT_CONTEXT} before it`);
  });
  it("the same reasons, and every switch", () => {
    for (const k of [...REPORT_REASONS, ...HIDE_REASONS].map((r) => r.value)) expect(rules.includes(`'${k}' => '`), k).toBe(true);
    for (const k of SETTING_FLAGS) expect(staffApex.includes(`flag(b, '${k}')`), k).toBe(true);
  });
  it("what members agree to never promises help, an answer or that anyone is watching", () => {
    const words = MESSAGE_TERMS.points.join(" ");
    expect(words).toMatch(/Nobody is watching/);
    expect(words).toMatch(/988 and press 1.*838255/);
    expect(words).toMatch(/911/);
    expect(words).not.toMatch(/within|hours|minutes|we will (reply|answer|respond)|monitor|encrypted/i);
  });
});

describe("small parts of the pages", () => {
  const post = (over: Partial<ForumPost>): ForumPost => ({ ref: "a", name: "Ann E.", photo: null, person: null, wcf: false, mine: true, state: "shown", text: "Mine", at: "2026-12-23T15:00:00Z", shownOn: null, topic: "Work", picture: "p", alt: "A dog", workout: null, card: null, to: null, title: "A subject", count: 0, newest: null, ...over });
  it("a post taken back goes, and leaves only an empty place while others' answers show under it", () => {
    expect(takenBack([post({}), post({ ref: "b" })], "a").map((p) => p.ref)).toEqual(["b"]);
    expect(takenBack([post({ count: 2 })], "a")).toMatchObject([{ state: "gone", title: null, text: null, name: null, picture: null, alt: null, topic: null, count: 2 }]);
  });
  const reply = (ref: string, to: string | null, state: ForumReply["state"] = "shown"): ForumReply => ({ ref, to, state, name: "Ann E.", photo: null, person: null, wcf: false, mine: true, text: `Words of ${ref}`, at: "2026-12-23T15:00:00Z", shownOn: null });
  it("a reply taken back goes, or keeps an empty place while an answer to it shows", () => {
    const all = [reply("a", null), reply("b", "a"), reply("c", "b"), reply("d", null)];
    expect(replyTakenBack(all, "c").map((r) => r.ref)).toEqual(["a", "b", "d"]);
    expect(replyTakenBack(all, "b")).toMatchObject([{ ref: "a" }, { ref: "b", state: "gone", text: null, name: null, mine: false }, { ref: "c", state: "shown" }, { ref: "d" }]);
    // The last answer under an empty place goes, and the empty place with it.
    expect(replyTakenBack(replyTakenBack(all, "b"), "c").map((r) => r.ref)).toEqual(["a", "d"]);
  });
  it("replies sit under what they answer, however deep, and an empty place isn't counted", () => {
    const tree = branches([reply("a", null), reply("b", "a", "gone"), reply("c", "b"), reply("d", null), reply("e", "a"), reply("f", "not here")], (r) => r.ref, (r) => r.to, (r) => r.state === "gone");
    const shape = (l: typeof tree): unknown => l.map((x) => [x.reply.ref, x.under, shape(x.answers)]);
    expect(shape(tree)).toEqual([["a", 2, [["b", 1, [["c", 0, []]]], ["e", 0, []]]], ["d", 0, []], ["f", 0, []]]);
  });
  it("a post from before there were subjects is called by how it begins", () => {
    expect(subjectOf({ title: "Boots", text: "Which ones?" })).toBe("Boots");
    expect(subjectOf({ title: null, text: "Morning all\nMore words" })).toBe("Morning all");
    const long = subjectOf({ title: null, text: "word ".repeat(40) });
    expect([long.length <= 80, long.endsWith("word…")]).toEqual([true, true]);
    expect(subjectOf({ title: null, text: null })).toBe("A post that is no longer showing");
    expect(startOf("x".repeat(100), 20)).toBe(`${"x".repeat(19)}…`);
  });
  it("a list marks a post as new for a new reply too, and never by a time on the board", () => {
    const p = post({ mine: false, at: "2026-12-01T00:00:00Z", shownOn: "2026-12-01T00:00:00Z" }), since = "2026-12-10T00:00:00Z";
    expect([hasFresh(p, since), hasFresh({ ...p, newest: "2026-12-11T00:00:00Z" }, since), hasFresh({ ...p, newest: "2026-12-11T00:00:00Z" }, null), hasFresh({ ...p, newReply: true }, null)]).toEqual([false, true, false, true]);
  });
  it("a picture is made smaller, never bigger, and keeps its shape", () => {
    expect([fitted(4000, 3000, 1600), fitted(3000, 4000, 1600), fitted(800, 600, 1600), fitted(5000, 2, 1600)]).toEqual([{ w: 1600, h: 1200 }, { w: 1200, h: 1600 }, { w: 800, h: 600 }, { w: 1600, h: 1 }]);
  });
});
