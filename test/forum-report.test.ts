// Reporting in the member community. The sample data follows the same rules as WCF_MemberForum in Salesforce
// (worker/forum-sample.ts), so what the Worker passes on here is what a member would get.
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { resetForumSample } from "../worker/forum-sample";
import type { ForumOverview, ForumThread, MemberForum } from "../src/lib/forum";

const LOCAL = "http://localhost:5173";

describe("reporting a reply (sample data)", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  beforeEach(async () => {
    resetForumSample();
    await env.DB.batch(["members", "member_sessions", "throttle"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
  });

  it("a reply that still shows under a post that no longer does can be reported, and reaches the moderators", async () => {
    const start = await call(e, `${LOCAL}/api/member/sample`);
    const member = (start.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const staff = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const feed = async () => (await call(e, `${LOCAL}/api/member/forum`, { cookie: member })).json<MemberForum>();
    const report = (post: string) => call(e, `${LOCAL}/api/member/forum/report`, { method: "POST", write: true, cookie: member, body: JSON.stringify({ post, reason: "unkind" }) });

    const open = async (post: string) => (await call(e, `${LOCAL}/api/member/forum/thread`, { method: "POST", write: true, cookie: member, body: JSON.stringify({ post }) })).json<ForumThread>();

    // A classmate's post with a classmate's reply under it. The replies come when the post is opened.
    let thread: ForumThread | null = null;
    for (const p of (await feed()).spaces[0].posts.filter((x) => !x.mine && !x.wcf && x.state === "shown" && x.count > 0)) {
      const t = await open(p.ref);
      if (t.replies.some((r) => !r.mine && !r.wcf && r.state === "shown")) { thread = t; break; }
    }
    const shown = thread!.replies.filter((r) => r.state === "shown").map((r) => r.text);
    const words = thread!.replies.find((r) => !r.mine && !r.wcf && r.state === "shown")!.text;
    // One report sends the post back to the moderators (the sample settings). It now reads "no longer showing", and its reply still shows under it.
    expect((await report(thread!.post.ref)).status).toBe(200);
    const stub = await open((await feed()).spaces[0].posts.find((p) => p.state === "gone")!.ref);
    const still = stub.replies.filter((r) => r.state === "shown");
    expect([stub.post.state, still.map((r) => r.text)]).toEqual(["gone", shown]);

    // The page offers Report on that reply, so it has to work.
    const r = await report(still.find((x) => x.text === words)!.ref);
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    const queue = (await (await call(e, `${LOCAL}/api/forum`, { cookie: staff })).json<ForumOverview>()).queue;
    expect(queue.filter((p) => p.text === words).map((p) => [p.heldFor, p.reports.map((x) => x.reason)])).toEqual([["reported", ["unkind"]]]);
  });
});
