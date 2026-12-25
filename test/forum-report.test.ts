// Reporting in the member community. The sample data follows the same rules as WCF_MemberForum in Salesforce
// (worker/forum-sample.ts), so what the Worker passes on here is what a member would get.
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { resetForumSample } from "../worker/forum-sample";
import type { ForumOverview, MemberForum } from "../src/lib/forum";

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

    // A classmate's post with a classmate's reply under it.
    const thread = (await feed()).spaces[0].posts.find((p) => !p.mine && !p.wcf && p.state === "shown" && p.replies.some((r) => !r.mine && !r.wcf && r.state === "shown"))!;
    const words = thread.replies.find((r) => !r.mine && !r.wcf)!.text;
    // One report sends the post back to the moderators (the sample settings). It now reads "no longer showing", and its reply still shows under it.
    expect((await report(thread.ref)).status).toBe(200);
    const stub = (await feed()).spaces[0].posts.find((p) => p.state === "gone")!;
    expect(stub.replies.map((r) => [r.state, r.text])).toEqual([["shown", words]]);

    // The page offers Report on that reply, so it has to work.
    const r = await report(stub.replies[0].ref);
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    const queue = (await (await call(e, `${LOCAL}/api/forum`, { cookie: staff })).json<ForumOverview>()).queue;
    expect(queue.filter((p) => p.text === words).map((p) => [p.heldFor, p.reports.map((x) => x.reason)])).toEqual([["reported", ["unkind"]]]);
  });
});
