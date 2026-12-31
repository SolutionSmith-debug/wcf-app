// Google Chat notices for urgent follow-ups, and the hourly Systems watchdog (Dec 22 2026).
// Seth, Dec 21 2026: high-risk and call-request notices go to a small safety-only space. A notice carries counts,
// the safety ROLE it went to and a link: never a name, answer, score or record Id.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { makeEnv } from "./helpers";
import { APP, json, mails, outside } from "./member-helpers";
import { CHAT_FAILING, CHAT_OK, CHAT_SENT, chatSpaceFor, getState, pollUrgent, setState, urgentText, webhookFor, type UrgentItem } from "../worker/chat";
import { DAILY_RAN, readWatch, runWatch } from "../worker/watch";
import { now } from "../worker/session";
import type { Env } from "../worker/types";

const SF = "https://example--sandbox.sandbox.my.salesforce.com";
// Fictional test addresses: a real webhook address is a secret and never goes in this repository.
const URGENT = "https://chat.googleapis.com/v1/spaces/TESTSAFETY/messages?key=test-key&token=test-token";
const SYSTEMS = "https://chat.googleapis.com/v1/spaces/TESTSYSTEMS/messages?key=test-key&token=test-token";
const ALERTS = "alerts@example.org";
const SVC = { SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" };
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SVC, CHAT_URGENT_WEBHOOK: URGENT, CHAT_SYSTEMS_WEBHOOK: SYSTEMS, STAFF_ALERT_TO: ALERTS });

const RISK_1 = "a2XWK0000000AAAAAA";
const RISK_2 = "a2XWK0000000BBBBBB";
const CALL_1 = "a2XWK0000000CCCCCC";

interface Posted { space: string; text: string }
let items: unknown[] = [];
/** What a moderator still has to read; undefined = a Salesforce from before the community notices. */
let community: unknown[] | undefined;
/** Facebook and Instagram messages a safety responder still has to look after; undefined = a Salesforce from before them. */
let social: unknown[] | undefined;
let feeds: Record<string, unknown> = {};
let chatStatus = 200;
let sfStatus = 200;
let posted: Posted[] = [];
let handedInAgain: string[] = [];
let againStatus = 200;
/** On: answer as Salesforce does, 50 at a time, oldest first, from a time and after a record. */
let paged = false;
type Opened = { key: string; openedOn: string };
const onePage = (all: Opened[], u: URL) => {
  const since = Date.parse(u.searchParams.get("since")!), after = u.searchParams.get("after") ?? "";
  return all.filter((x) => Date.parse(x.openedOn) > since || (Date.parse(x.openedOn) === since && x.key > after))
    .sort((a, b) => Date.parse(a.openedOn) - Date.parse(b.openedOn) || (a.key < b.key ? -1 : 1)).slice(0, 50);
};

function fakes(sf = SF) {
  posted = [];
  return outside((u, init) => {
    if (u.href === `${sf}/services/oauth2/token`) return json({ access_token: "svc-1", instance_url: sf });
    if (u.origin === sf && u.pathname === "/services/apexrest/wcfchatalerts/v1/urgent") return sfStatus === 200 ? json({ asOf: "x", items: paged ? onePage(items as Opened[], u) : items, community, social }) : json({ error: "x" }, sfStatus);
    if (u.origin === sf && u.pathname === "/services/apexrest/wcfchatalerts/v1/feeds") return sfStatus === 200 ? json(feeds) : json({ error: "x" }, sfStatus);
    if (u.origin === sf && u.pathname === "/services/apexrest/wcfchatalerts/v1/checkins-again") {
      handedInAgain.push(`${init?.method} ${String(init?.body)}`);
      return againStatus === 200 ? json({ asOf: "x", again: 1 }) : json({ error: "server_error" }, againStatus);
    }
    if (u.hostname === "chat.googleapis.com") {
      posted.push({ space: u.pathname.split("/")[3], text: (JSON.parse(String(init?.body)) as { text: string }).text });
      return new Response(chatStatus === 200 ? "{}" : "nope", { status: chatStatus });
    }
    return undefined;
  });
}

const item = (key: string, kind: string, minsAgo: number, more: Record<string, unknown> = {}) =>
  ({ key, kind, openedOn: new Date(Date.now() - minsAgo * 60_000).toISOString(), routed: "lead", space: "urgent", ...more });
const seen = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_seen").first<{ n: number }>())!.n;
const log = async (action: string) =>
  (await env.DB.prepare("SELECT actor_name, outcome, detail FROM audit_log WHERE action = ? ORDER BY id").bind(action).all<{ actor_name: string; outcome: string; detail: string }>()).results;
/** Put the cursor where the last look ended, so the next one asks Salesforce. */
const startAt = (secondsAgo: number) => setState(e, "chat_cursor", String(now() - secondsAgo));

beforeEach(async () => {
  for (const t of ["app_state", "chat_seen", "audit_log", "outbox"]) await env.DB.exec(`DELETE FROM ${t}`);
  items = [];
  community = undefined;
  social = undefined;
  feeds = {};
  chatStatus = 200;
  sfStatus = 200;
  handedInAgain = [];
  againStatus = 200;
  paged = false;
});
afterEach(() => vi.restoreAllMocks());

describe("where a notice may go", () => {
  it("takes only a real Google Chat webhook address", () => {
    const w = (u: string) => webhookFor(makeEnv({ CHAT_URGENT_WEBHOOK: u }), "urgent");
    expect(w(URGENT)?.hostname).toBe("chat.googleapis.com");
    expect(w(` ${URGENT} `)).not.toBeNull();
    for (const bad of [
      "", "not a url", URGENT.replace("https:", "http:"), URGENT.replace("chat.googleapis.com", "chat.example.org"),
      URGENT.replace("chat.googleapis.com", "chat.googleapis.com:8443"), URGENT.replace("https://", "https://user:pw@"),
      URGENT.replace("&token=test-token", ""), URGENT.replace("key=test-key&", ""), URGENT.replace("/messages", "/members"),
      URGENT.replace("TESTSAFETY", "TEST%2Fx"), URGENT.replace("/v1/spaces/TESTSAFETY", "/v1/spaces/A/B"),
    ]) expect(w(bad), bad).toBeNull();
    expect(webhookFor(makeEnv({ CHAT_SYSTEMS_WEBHOOK: undefined }), "systems")).toBeNull();
  });

  it("uses the default space until a setting says otherwise, and never sends high-risk outside the safety space", () => {
    expect(chatSpaceFor("high_risk")).toBe("urgent");
    expect(chatSpaceFor("call_request")).toBe("urgent");
    expect(chatSpaceFor("system_watch")).toBe("systems");
    expect(chatSpaceFor("call_request", "systems")).toBe("systems");
    expect(chatSpaceFor("call_request", null)).toBeNull();
    expect(chatSpaceFor("community_post")).toBe("urgent");
    expect(chatSpaceFor("high_risk", "systems")).toBeNull();
    expect(chatSpaceFor("high_risk", "everyone")).toBeNull();
    expect(chatSpaceFor("system_watch", "urgent")).toBe("urgent");
  });

  it("words a notice with counts, safety roles and a link only", () => {
    const i = (kind: UrgentItem["kind"], routed: UrgentItem["routed"]): UrgentItem => ({ key: RISK_1, kind, openedOn: "x", routed, space: "urgent" });
    expect(urgentText([i("high_risk", "lead")], APP)).toBe(
      `<users/all> *1 new urgent follow-up* in the WCF app. It went to the safety lead.\n<${APP}/work?filter=risk|Open urgent follow-ups>`);
    expect(urgentText([i("high_risk", "deputy"), i("high_risk", "deputy")], APP)).toContain("*2 new urgent follow-ups* in the WCF app. They went to the safety deputy.");
    expect(urgentText([i("high_risk", null)], APP)).toContain("It didn't go to the safety lead or deputy, so it is waiting for any responder.");
    expect(urgentText([i("high_risk", "lead"), i("high_risk", "deputy"), i("high_risk", null)], APP)).toContain("Sent 1 to the safety lead, 1 to the safety deputy, 1 waiting for any responder.");
    // A call request alone doesn't ping everyone.
    const call = urgentText([i("call_request", null)], APP);
    expect(call).toBe(`*1 new call request* in the WCF app: a member asked WCF to call them.\n<${APP}/work?filter=calls|Open call requests>`);
    expect(call).not.toContain("<users/all>");
    expect(urgentText([i("high_risk", "lead"), i("call_request", null)], APP)).not.toContain(RISK_1);
  });

  it("on a sandbox every notice says it is the test site, and none pings anyone", () => {
    const i = (kind: UrgentItem["kind"]): UrgentItem => ({ key: RISK_1, kind, openedOn: "x", routed: kind === "high_risk" ? "lead" : null, space: "urgent" });
    const text = urgentText([i("high_risk"), i("call_request"), i("social_urgent"), i("post_reported")], APP, true);
    expect(text).not.toContain("<users/all>");
    const says = text.split("\n").filter((l) => !l.startsWith("<"));
    expect(says).toHaveLength(4);
    for (const l of says) expect(l).toMatch(/^Test site: \*/);
    expect(urgentText([i("high_risk")], APP, true)).toBe(`Test site: *1 new urgent follow-up* in the WCF app. It went to the safety lead.\n<${APP}/work?filter=risk|Open urgent follow-ups>`);
  });
});

describe("community posts a moderator has to read (Seth, Dec 29 2026)", () => {
  const POST = "a3XWK0000000AAAAAA", REPORT = "a4XWK0000000AAAAAA", MESSAGE = "a4XWK0000000BBBBBB";
  // The live app: its Salesforce is not a sandbox, so what is already waiting is announced and pings.
  const LIVE = "https://example.my.salesforce.com";
  const live = makeEnv({ ...e, SF_MEMBER_URL: LIVE });

  it("says how many of each and nothing about them, once", async () => {
    fakes(LIVE);
    await startAt(60);
    community = [
      item(POST, "post_flagged", 2, { text: "the words", phrase: "a phrase", author: "Jordan Sample", routed: undefined }),
      item(REPORT, "post_reported", 1, { reason: "Safety" }), item(MESSAGE, "message_reported", 1),
    ];
    await pollUrgent(live);
    expect(posted).toEqual([{ space: "TESTSAFETY", text:
      `<users/all> *Member community:* 1 post matched a watch phrase, 1 post was reported, 1 private message was reported. A moderator needs to read them.\n<${APP}/member-community|Open Member community>` }]);
    expect(await log("chat.notice")).toEqual([{ actor_name: "Google Chat", outcome: "ok",
      detail: "safety space: 1 post matched a watch phrase, 1 post was reported, 1 private message was reported" }]);
    // They come again every minute until a moderator decides, and are said once.
    await pollUrgent(live);
    expect(posted).toHaveLength(1);
    community = [...community, item("a3XWK0000000BBBBBB", "post_flagged", 0)];
    await pollUrgent(live);
    expect(posted).toHaveLength(2);
    expect(posted[1].text).toContain("*Member community:* 1 post matched a watch phrase. A moderator needs to read it.");
  });

  it("tries again when Chat refuses, and pings once when a follow-up comes with it", async () => {
    fakes(LIVE);
    await startAt(60);
    community = [item(POST, "post_flagged", 1), item("a3XWK0000000BBBBBB", "post_flagged", 1)];
    chatStatus = 500;
    await pollUrgent(live);
    expect(await seen()).toBe(0);
    chatStatus = 200;
    items = [item(RISK_1, "high_risk", 1)];
    await pollUrgent(live);
    expect(posted[1].text.split("<users/all>")).toHaveLength(2);
    expect(posted[1].text).toContain("*1 new urgent follow-up*");
    expect(posted[1].text).toContain("2 posts matched a watch phrase. A moderator needs to read them.");
    expect(await seen()).toBe(3);
  });

  it("follows its own setting, skips what isn't one, and never moves the follow-ups' place", async () => {
    fakes(LIVE);
    await startAt(60);
    community = [item(POST, "post_flagged", 1, { space: null }), item("bad", "post_flagged", 1), item(REPORT, "post_liked", 1), null,
      item(MESSAGE, "message_reported", -600)];   // a time that is still to come
    await pollUrgent(live);
    expect(posted.map((p) => p.text)).toEqual([expect.stringContaining("1 private message was reported. A moderator needs to read it.")]);
    expect(await seen()).toBe(2);
    expect(Number((await getState(e, "chat_cursor"))!.value)).toBeLessThanOrEqual(now());
  });

  it("on a sandbox: keeps quiet about what is already waiting, then says it is the test site and pings nobody", async () => {
    fakes();
    await startAt(60);
    await pollUrgent(e);   // a Salesforce without the community list yet is not the first look
    community = [item(POST, "post_flagged", 5)];
    items = [item(RISK_1, "high_risk", 1)];
    await pollUrgent(e);
    expect(posted).toHaveLength(1);
    expect(posted[0].text).not.toContain("Member community");
    expect(await seen()).toBe(2);
    community = [...community, item(REPORT, "post_reported", 0)];
    await pollUrgent(e);
    expect(posted).toHaveLength(2);
    expect(posted[1].text).toBe(`Test site: *Member community:* 1 post was reported. A moderator needs to read it.\n<${APP}/member-community|Open Member community>`);
  });
});

describe("someone writing on Facebook or Instagram who may need help now", () => {
  const LIVE = "https://example.my.salesforce.com", live = makeEnv({ ...e, SF_MEMBER_URL: LIVE });
  const CHAT = "a0XWK0000000AAAAAA", at = (id: string, minsAgo: number, more: Record<string, unknown> = {}) => {
    const i = item(id, "social_urgent", minsAgo, { routed: undefined, ...more });
    return { ...i, key: `${id}-${Date.parse(i.openedOn)}` };
  };

  it("pings the safety space with how many and a link, once for each time they write", async () => {
    fakes(LIVE);
    await startAt(60);
    social = [at(CHAT, 2, { name: "Pat Example", text: "the words" })];
    await pollUrgent(live);
    expect(posted).toEqual([{ space: "TESTSAFETY", text: `<users/all> *1 message on Facebook or Instagram* matched a watch phrase. A safety responder needs to read it now.\n<${APP}/social|Open Social messages>` }]);
    expect(await log("chat.notice")).toEqual([{ actor_name: "Google Chat", outcome: "ok", detail: "safety space: 1 social message" }]);
    await pollUrgent(live);
    expect(posted).toHaveLength(1);
    // Looked after, and then they write again.
    social = [at(CHAT, 0), at("a0XWK0000000BBBBBB", 0)];
    await pollUrgent(live);
    expect(posted).toHaveLength(2);
    expect(posted[1].text).toContain("*2 messages on Facebook or Instagram* matched a watch phrase. A safety responder needs to read them now.");
  });

  it("pings once when other kinds come with it, and tries again when Chat refuses", async () => {
    fakes(LIVE);
    await startAt(60);
    social = [at(CHAT, 1)];
    community = [item("a3XWK0000000AAAAAA", "post_flagged", 1)];
    chatStatus = 500;
    await pollUrgent(live);
    expect(await seen()).toBe(0);
    chatStatus = 200;
    await pollUrgent(live);
    expect(posted[1].text.split("<users/all>")).toHaveLength(2);
    expect(posted[1].text).toContain("Member community");
    expect(await seen()).toBe(2);
  });

  it("never goes to another space, and skips what isn't one", async () => {
    fakes(LIVE);
    await startAt(60);
    social = [at(CHAT, 1, { space: "systems" }), item(CHAT, "social_urgent", 1), at(CHAT, 1, { kind: "social_nice" }), null];
    await pollUrgent(live);
    expect(posted).toEqual([]);
  });

  it("on a sandbox: quiet about what already waits, then says it is the test site and pings nobody", async () => {
    fakes();
    await startAt(60);
    community = [];
    social = [at(CHAT, 5)];
    await pollUrgent(e);
    expect(posted).toEqual([]);
    social = [...social, at("a0XWK0000000BBBBBB", 0)];
    await pollUrgent(e);
    expect(posted.map((p) => p.text)).toEqual([`Test site: *1 message on Facebook or Instagram* matched a watch phrase. A safety responder needs to read it now.\n<${APP}/social|Open Social messages>`]);
  });
});

describe("urgent follow-ups to the safety space, every minute", () => {
  it("does nothing until a space and the service user are set up, and forgets its place when switched off", async () => {
    const seenCalls = fakes();
    await startAt(60);
    await pollUrgent(makeEnv({ ...e, CHAT_URGENT_WEBHOOK: undefined, CHAT_SYSTEMS_WEBHOOK: undefined }));
    expect(await getState(e, "chat_cursor")).toBeNull();
    await startAt(60);
    await pollUrgent(makeEnv({ ...e, SF_MEMBER_URL: undefined }));
    expect(await getState(e, "chat_cursor")).toBeNull();
    expect(seenCalls).toEqual([]);
  });

  it("announces everyone when more than a page is opened in the same second", async () => {
    fakes();
    paged = true;
    await startAt(60);
    const at = `${new Date(Date.now() - 30_000).toISOString().slice(0, 19)}Z`;
    items = Array.from({ length: 120 }, (_, i) => item(`a2XWK0000000${String(i).padStart(6, "0")}`, "high_risk", 0, { openedOn: at }));
    items.push(item(CALL_1, "call_request", 0, { openedOn: `${new Date(Date.now() - 10_000).toISOString().slice(0, 19)}Z` }));
    for (let i = 0; i < 3; i++) await pollUrgent(e);
    expect(posted.map((p) => /\*(\d+) new/.exec(p.text)![1])).toEqual(["50", "50", "20"]);
    expect(posted[2].text).toContain("1 new call request");
    expect(await seen()).toBe(121);
    // The look-back reads them again, page by page, and says nothing twice.
    for (let i = 0; i < 3; i++) await pollUrgent(e);
    expect(posted).toHaveLength(3);
    expect(await getState(e, "chat_after")).toBeNull();
  });

  it("starts from now on its first run, so switching on doesn't announce old items", async () => {
    const seenCalls = fakes();
    items = [item(RISK_1, "high_risk", 30)];
    await pollUrgent(e);
    expect(Number((await getState(e, "chat_cursor"))!.value)).toBeGreaterThanOrEqual(now() - 1);
    expect(await getState(e, CHAT_OK)).not.toBeNull();
    expect(seenCalls).toEqual([]);
  });

  it("posts one notice to the safety space with counts only, logs it, and never repeats it", async () => {
    // The live app. A sandbox says "Test site:" and pings nobody.
    const LIVE = "https://example.my.salesforce.com", live = makeEnv({ ...e, SF_MEMBER_URL: LIVE });
    const seenCalls = fakes(LIVE);
    await startAt(120);
    items = [
      item(RISK_1, "high_risk", 2, { name: "Jordan Sample", email: "jordan@example.org", answers: [3, 3], score: 21 }),
      item(RISK_2, "high_risk", 1, { routed: "deputy" }),
      item(CALL_1, "call_request", 1, { routed: null }),
    ];
    await pollUrgent(live);
    expect(posted).toHaveLength(1);
    expect(posted[0].space).toBe("TESTSAFETY");
    expect(posted[0].text).toContain("<users/all> *2 new urgent follow-ups* in the WCF app. Sent 1 to the safety lead, 1 to the safety deputy.");
    expect(posted[0].text).toContain("*1 new call request* in the WCF app");
    for (const leak of [RISK_1, RISK_2, CALL_1, "Jordan", "jordan@", "21"]) expect(posted[0].text).not.toContain(leak);
    // Looked back from the cursor, with some overlap for late saves.
    const ask = new URL(seenCalls.find((s) => s.url.includes("/urgent"))!.url);
    expect(Date.parse(ask.searchParams.get("since")!) / 1000).toBeCloseTo(now() - 120 - 600, -1);
    expect(seenCalls.find((s) => s.url.includes("/urgent"))!.auth).toBe("Bearer svc-1");
    expect(await seen()).toBe(3);
    expect(await log("chat.notice")).toEqual([{ actor_name: "Google Chat", outcome: "ok", detail: "safety space: 2 urgent follow-ups, 1 call request" }]);
    expect(await getState(e, CHAT_SENT)).not.toBeNull();
    // Nothing about any person in D1: only one-way hashes of the items.
    const rows = (await env.DB.prepare("SELECT key_mac FROM chat_seen").all<{ key_mac: string }>()).results;
    expect(rows.every((r) => ![RISK_1, RISK_2, CALL_1].includes(r.key_mac))).toBe(true);

    await pollUrgent(live);
    expect(posted).toHaveLength(1);
  });

  it("follows the super admin's space setting: off means no notice, and high-risk can't be moved out of the safety space", async () => {
    fakes();
    await startAt(60);
    items = [item(CALL_1, "call_request", 1, { space: null }), item(RISK_1, "high_risk", 1, { space: "systems" })];
    await pollUrgent(e);
    expect(posted).toEqual([]);
    expect(await seen()).toBe(2); // remembered, so turning the setting back on doesn't announce them late

    items = [item(RISK_2, "call_request", 1, { space: "systems", routed: null })];
    await pollUrgent(e);
    expect(posted.map((p) => p.space)).toEqual(["TESTSYSTEMS"]);
  });

  it("skips rows that aren't what Salesforce should send", async () => {
    fakes();
    await startAt(60);
    items = [
      item("003WK0000000AAAAAA'", "high_risk", 1), item(RISK_1, "note", 1), item(RISK_2, "high_risk", 1, { openedOn: "yesterday" }), null, "x",
      item(CALL_1, "call_request", 1),
    ];
    await pollUrgent(e);
    expect(posted).toHaveLength(1);
    expect(posted[0].text).not.toContain("urgent follow-up");
    expect(await seen()).toBe(1);
  });

  it("keeps its place when Chat refuses, logs the failure once, and recovers", async () => {
    fakes();
    await startAt(60);
    const cursor = (await getState(e, "chat_cursor"))!.value;
    items = [item(RISK_1, "high_risk", 1)];
    chatStatus = 500;
    await pollUrgent(e);
    await pollUrgent(e);
    expect(posted).toHaveLength(2);
    expect((await getState(e, "chat_cursor"))!.value).toBe(cursor);
    expect(await seen()).toBe(0);
    expect(await getState(e, CHAT_FAILING)).not.toBeNull();
    expect(await log("chat.notice")).toEqual([{ actor_name: "Google Chat", outcome: "error", detail: "safety space: 1 urgent follow-up" }]);

    chatStatus = 200;
    await pollUrgent(e);
    expect(posted).toHaveLength(3);
    expect(await getState(e, CHAT_FAILING)).toBeNull();
    expect(await seen()).toBe(1);
    expect(Number((await getState(e, "chat_cursor"))!.value)).toBeGreaterThan(Number(cursor));
  });

  it("keeps its place when Salesforce doesn't answer", async () => {
    fakes();
    await startAt(60);
    const cursor = (await getState(e, "chat_cursor"))!.value;
    sfStatus = 500;
    items = [item(RISK_1, "high_risk", 1)];
    await pollUrgent(e);
    expect(posted).toEqual([]);
    expect((await getState(e, "chat_cursor"))!.value).toBe(cursor);
  });

  it("runs on the every-minute timer", async () => {
    fakes();
    await startAt(60);
    items = [item(RISK_1, "high_risk", 1)];
    await worker.scheduled({ cron: "* * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController, e);
    expect(posted).toHaveLength(1);
  });
});

describe("the hourly watchdog", () => {
  const sfFeeds = (over: Record<string, Record<string, unknown>> = {}, jobs: string[] = ["Daily wave processor", "Session reminder"]) => ({
    asOf: "x", space: "systems", jobs,
    feeds: ["zoom", "interest", "checkins", "checkins_waiting", "dog_apps", "form_errors", "jobs", "failed_jobs"].map((key) => ({
      key, state: "ok", last: new Date(Date.now() - 3600_000).toISOString(), date: null, count: 0, names: [], ...over[key],
    })),
  });
  /** The app's own timers are fine. */
  async function healthy(en: Env = e) {
    await setState(en, CHAT_OK, String(now()));
    await setState(en, DAILY_RAN, "1");
  }
  const byKey = async () => Object.fromEntries((await readWatch(e)).feeds.map((f) => [f.key, f]));

  it("says nothing while all is well, then tells the admin mailbox and the systems space once when a feed goes quiet", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds();
    await runWatch(e);
    expect(await mails(e)).toEqual([]);
    expect(posted).toEqual([]);
    expect((await byKey()).zoom.state).toBe("ok");

    feeds = sfFeeds({ zoom: { state: "quiet", date: "2026-12-18", last: "2026-11-09T01:02:00.000Z" } });
    await runWatch(e);
    await runWatch(e);
    const m = await mails(e);
    expect(m).toHaveLength(1);
    expect(m[0].to).toBe(ALERTS);
    expect(m[0].subject).toBe("WCF app: Zoom attendance needs a look");
    expect(m[0].text).toContain("Zoom attendance: A class met on Fri, Dec 18, but nothing has come from Zoom since Nov 8, 8:02 PM.");
    expect(posted.map((p) => p.space)).toEqual(["TESTSYSTEMS"]);
    expect(posted[0].text).toContain("*Zoom attendance needs a look*");
    expect(posted[0].text).not.toContain("<users/all>");
    expect(await log("watch.alert")).toEqual([{ actor_name: "Watchdog", outcome: "ok", detail: "Zoom attendance: quiet (email outbox, chat posted)" }]);

    feeds = sfFeeds();
    await runWatch(e);
    const after = await mails(e);
    expect(after).toHaveLength(2);
    expect(after[0].subject).toBe("WCF app: Zoom attendance is back to normal");
  });

  it("counts check-ins handed in and never saved, hands them in again each hour and tells the admin once, never the safety space", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds({ checkins_waiting: { count: 0, last: null } });
    await runWatch(e);
    expect((await byKey()).checkins_waiting).toMatchObject({ state: "ok", detail: "Every check-in handed in on the app was saved." });
    expect(handedInAgain).toEqual([]);

    feeds = sfFeeds({ checkins_waiting: { state: "problem", count: 2, last: "2026-12-29T00:42:00.000Z" } });
    await runWatch(e);
    againStatus = 500; // a failed try doesn't stop the look, and the next hour tries again
    await runWatch(e);
    expect(handedInAgain).toEqual(["POST {}", "POST {}"]);
    const w = (await byKey()).checkins_waiting;
    expect(w.state).toBe("problem");
    expect(w.detail).toBe("2 check-ins handed in on the app aren't saved yet, the oldest from Dec 28, 7:42 PM. Until then there is no result and no high-risk alert. The app hands them in again every hour.");
    const m = await mails(e);
    expect(m).toHaveLength(1);
    expect(m[0].subject).toBe("WCF app: Check-ins not saved yet needs a look");
    expect(posted.map((p) => p.space)).toEqual(["TESTSYSTEMS"]);
  });

  it("reports a scheduled job that disappears, by job name only", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds();
    await runWatch(e);
    feeds = sfFeeds({}, ["Daily wave processor"]);
    await runWatch(e);
    const jobs = (await byKey()).jobs;
    expect(jobs.state).toBe("problem");
    expect(jobs.detail).toBe("No longer scheduled: Session reminder.");
    expect((await mails(e))[0].subject).toBe("WCF app: Scheduled jobs needs a look");
  });

  it("never calls a deleted job back to normal: after two weeks it says it stops looking, until that has gone out", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds();
    await runWatch(e);
    feeds = sfFeeds({}, ["Daily wave processor"]);
    await runWatch(e);
    expect(await mails(e)).toHaveLength(1);
    // Two weeks and a day later.
    const kept = JSON.parse((await getState(e, "watch_state"))!.value) as { jobsSeen: Record<string, number> };
    kept.jobsSeen["Session reminder"] -= 15 * 86400;
    await setState(e, "watch_state", JSON.stringify(kept));
    await env.DB.exec("DELETE FROM outbox");
    posted = [];
    const nowhere = { ...e, STAFF_ALERT_TO: "" };
    chatStatus = 500; // nothing gets out this hour
    await runWatch(nowhere);
    chatStatus = 200;
    posted = [];
    await runWatch(e);
    await runWatch(e);
    const m = await mails(e);
    expect(m.map((x) => x.subject)).toEqual(["WCF app: a scheduled job never came back"]);
    expect(m[0].text).toContain("Not scheduled for two weeks, so this check stops looking for it: Session reminder. If WCF still needs it, schedule it again in Salesforce.");
    expect(m[0].text).not.toMatch(/back to normal|working again/i);
    expect(posted).toHaveLength(1);
    expect((await byKey()).jobs.state).toBe("ok");
    // A job that comes back in time is still back to normal.
    feeds = sfFeeds({}, []);
    await runWatch(e);
    feeds = sfFeeds({}, ["Daily wave processor"]);
    await runWatch(e);
    expect((await mails(e))[0].subject).toBe("WCF app: Scheduled jobs is back to normal");
  });

  it("cleans what Salesforce sends: unknown feeds and states, markup in job names", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds({ interest: { state: "on fire" }, failed_jobs: { state: "problem", count: 1, names: ["<users/all> *Job*"] } });
    (feeds.feeds as unknown[]).push({ key: "people", state: "ok", last: null });
    await runWatch(e);
    const k = await byKey();
    expect(k.people).toBeUndefined();
    expect(k.interest.state).toBe("unknown");
    expect(k.failed_jobs.detail).toBe("1 job failed in the last day: users/all Job.");
    expect(posted[0].text).not.toContain("<users/all>");
  });

  it("keeps the last known feeds when Salesforce misses a check, and calls it a problem after three hours", async () => {
    fakes();
    await healthy();
    feeds = sfFeeds();
    await runWatch(e);
    sfStatus = 500;
    await runWatch(e);
    let k = await byKey();
    expect(k.salesforce.state).toBe("ok");
    expect(k.zoom.state).toBe("ok");
    expect(await mails(e)).toEqual([]);

    await setState(e, "watch_sf_ok", "1", now() - 4 * 3600);
    await runWatch(e);
    k = await byKey();
    expect(k.salesforce.state).toBe("problem");
    expect((await mails(e))[0].subject).toBe("WCF app: Salesforce link needs a look");
  });

  it("watches the app's own timers", async () => {
    fakes();
    feeds = sfFeeds();
    await setState(e, CHAT_OK, "1", now() - 3600);
    await setState(e, DAILY_RAN, "1", now() - 30 * 3600);
    await runWatch(e);
    const k = await byKey();
    expect(k.app_chat.state).toBe("problem");
    expect(k.app_daily.state).toBe("problem");
    expect(k.app_interest.state).toBe("idle");
    expect((await mails(e))[0].subject).toBe("WCF app: 2 things need a look");

    await setState(e, CHAT_FAILING, "1");
    await runWatch(e);
    expect((await byKey()).app_chat.detail).toMatch(/^Posting to Google Chat has failed since /);
  });

  it("still emails when no Chat space is set up, and says Chat is off", async () => {
    fakes();
    const off = makeEnv({ ...e, CHAT_URGENT_WEBHOOK: undefined, CHAT_SYSTEMS_WEBHOOK: undefined });
    await setState(off, DAILY_RAN, "1");
    feeds = sfFeeds({ form_errors: { state: "problem", count: 2 } });
    await runWatch(off);
    expect(posted).toEqual([]);
    expect((await mails(off))[0].text).toContain("Form errors: 2 new form errors in the last day.");
    const w = await readWatch(off);
    expect(w.chat).toEqual({ urgent: false, systems: false, lastSent: null, failingSince: null });
    expect(w.feeds.find((f) => f.key === "app_chat")?.state).toBe("idle");
  });

  it("tries again the next hour when the email about a change couldn't be sent", async () => {
    fakes();
    let mailDown = true;
    const sent: string[] = [];
    const mail = { send: async (m: { subject: string }) => { if (mailDown) throw new Error("mail is down"); sent.push(m.subject); } };
    const real = makeEnv({ ...e, CHAT_URGENT_WEBHOOK: undefined, CHAT_SYSTEMS_WEBHOOK: undefined, MAIL_MODE: "send", MAIL_FROM: "app@example.org", MAIL_ALLOW: ALERTS, EMAIL: mail as unknown as Env["EMAIL"] });
    await setState(real, DAILY_RAN, "1");
    feeds = sfFeeds();
    await runWatch(real);
    feeds = sfFeeds({ zoom: { state: "quiet", date: "2026-12-18", last: "2026-11-09T01:02:00.000Z" } });
    await runWatch(real);
    // Nobody heard: the email failed and there is no Chat space. The page still shows it.
    expect(sent).toEqual([]);
    expect(await log("watch.alert")).toEqual([{ actor_name: "Watchdog", outcome: "error", detail: "Zoom attendance: quiet (email failed, chat not posted)" }]);
    expect((await readWatch(real)).feeds.find((f) => f.key === "zoom")?.state).toBe("quiet");

    // An hour later the mail works again: the admin mailbox is told then, and only once.
    mailDown = false;
    await runWatch(real);
    expect(sent).toEqual(["WCF app: Zoom attendance needs a look"]);
    await runWatch(real);
    expect(sent).toHaveLength(1);

    // "Back to normal" is tried again the same way, and never sent for something nobody was told about.
    mailDown = true;
    feeds = sfFeeds();
    await runWatch(real);
    mailDown = false;
    await runWatch(real);
    expect(sent).toEqual(["WCF app: Zoom attendance needs a look", "WCF app: Zoom attendance is back to normal"]);
    mailDown = true;
    feeds = sfFeeds({ form_errors: { state: "problem", count: 2 } });
    await runWatch(real);
    feeds = sfFeeds();
    mailDown = false;
    await runWatch(real);
    expect(sent).toHaveLength(2);
  });

  it("runs on the hourly timer, and the daily run marks itself", async () => {
    fakes();
    feeds = sfFeeds();
    const ctl = (cron: string) => ({ cron, scheduledTime: Date.now(), noRetry() {} }) as ScheduledController;
    await worker.scheduled(ctl("0 9 * * *"), e);
    expect(await getState(e, DAILY_RAN)).not.toBeNull();
    await worker.scheduled(ctl("7 * * * *"), e);
    expect((await readWatch(e)).checkedAt).not.toBeNull();
  });
});
