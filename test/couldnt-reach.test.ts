// People staff couldn't reach (Seth, Dec 24 2026: "their own group, but not fall off reporting entirely", and automatic emails "every 2
// days"). Salesforce runs the group and the emails (WCF_OutreachRetry); these tests check what the app shows, stops and starts.
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { privateWords } from "../src/lib/reach";
import { firstRows, needsToday, restByTrack, stillTrying, todoSections, type TodoData } from "../src/lib/todo";
import { tryingWords, type Trying } from "../src/lib/trying";
import { agentSummary, agentWork } from "../worker/agent-tools";
import { cleanItem, cleanPerson, cleanSummary, cleanTrying } from "../worker/data";
import { resetMock } from "../worker/mock";
import type { SummaryData, WorkItem } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import engine from "../salesforce/classes/WCF_OutreachRetry.cls?raw";

const day = (x: string | null) => x ?? "?";
const T: Trying = { state: "emailing", why: null, since: "2026-12-20T12:00:00Z", sent: 2, most: 5, days: 2, on: true, lastOn: "2026-12-23", nextOn: "2026-12-25" };
const row = (n: number, trying: Trying | null, over: Record<string, unknown> = {}): WorkItem => ({
  ...cleanItem({ id: `a0XWK00000${n}TRYINGA`, ref: `OUT-${n}`, reason: "New Interest", track: "resiliency", status: "Unable to Reach", priority: 2, personName: `P${n}`, personId: `003WK00000${n}TRYINGA`, ...over }), trying,
});
const list = (work: WorkItem[]): TodoData => ({ asOf: "x", tracks: [], areas: [], work, withOthers: {}, more: 0, items: [], failed: [], listFailed: false, shop: false });

describe("what Salesforce says about them", () => {
  it("is kept field by field, and anything odd reads as not in the group", () => {
    expect(cleanTrying({ ...T, secret: "LEAK" })).toEqual(T);
    expect(cleanTrying({ ...T, state: "decide", why: "score 41", sent: -3, most: 0, nextOn: "soon" })).toEqual({ ...T, state: "decide", why: null, sent: 0, most: 1, nextOn: null });
    for (const x of [null, undefined, "emailing", {}, { state: "other" }]) expect(cleanTrying(x)).toBeNull();
    expect(cleanPerson({ person: { id: "003" }, outreach: [{ id: "a", open: true, trying: T }] }, "https://x").outreach[0].trying).toEqual(T);
  });
  it("is said in plain words, and never promises an email that won't go", () => {
    expect(tryingWords(T, day)).toBe("2 of 5 automatic emails sent. The next goes out 2026-12-25.");
    expect(tryingWords({ ...T, sent: 0 }, day)).toBe("No automatic email yet. The next goes out 2026-12-25.");
    expect(tryingWords({ ...T, sent: 5 }, day)).toContain("comes back to you 2026-12-25");
    expect(tryingWords({ ...T, on: false }, day)).toBe("Automatic emails are switched off, so none go out.");
    expect(tryingWords({ ...T, state: "decide", why: "no_email", sent: 0 }, day)).toMatch(/no email address on file/);
    expect(tryingWords({ ...T, state: "stopped", why: "staff" }, day)).toBe("2 of 5 automatic emails sent. Emails stopped by staff. They stay stopped until someone starts them again.");
  });
});

describe("where they show", () => {
  const risk = { reason: "High-Risk Result", priority: 1 };
  const work = [row(1, null, { ...risk, status: "Pending Outreach" }), row(2, T, risk), row(3, T), row(4, { ...T, state: "decide", why: "max" }), row(5, T, { overdue: true }), row(6, null)];
  it("Home gives them their own list, and brings them back to today once staff have to decide or the date is past", () => {
    expect(needsToday(list(work)).map((w) => w.ref)).toEqual(["OUT-1", "OUT-4", "OUT-5"]);
    expect(stillTrying(list(work)).map((w) => w.ref)).toEqual(["OUT-2", "OUT-3"]);
    expect(restByTrack(list(work), null).flatMap((t) => t.lines).map((l) => [l.text, l.count])).toEqual([["1 new interest form", 1]]);
  });
  it("everything waiting has them as a kind of their own, all counted", () => {
    const s = todoSections(list(work), null, "resiliency")[0];
    expect(s.groups.map((g) => [g.area, g.count])).toEqual([["followups", 2], ["unreached", 4]]);
    expect(s.count).toBe(work.length);
  });
  it("a long list never hides a high-risk one", () => {
    const long = [...Array(15).keys()].map((n) => row(n % 10, T)).concat(row(9, T, risk));
    expect(firstRows({ work: long, items: [] }, 10).work.at(-1)?.reason).toBe("High-Risk Result");
  });
  it("agents never get a high-risk one", () => {
    expect(agentWork({ asOf: "x", items: work, more: 0 }).items.map((w) => w.ref)).toEqual(["OUT-3", "OUT-4", "OUT-5", "OUT-6"]);
    const s = cleanSummary({ unreached: { available: true, count: 2, rows: [{ outreachId: "a", reason: "High-Risk Result", trying: T }, { outreachId: "b", reason: "New Interest", trying: T }] } }, "community", 1, "https://x") as SummaryData;
    expect(s.unreached.rows).toHaveLength(2);
    expect(agentSummary(s).unreached).toMatchObject({ count: 1, rows: [{ reason: "New Interest" }] });
  });
});

describe("stopping and starting the emails", () => {
  const LOCAL = "http://localhost", mockEnv = makeEnv({ DEV_MOCK: "1" }), ID = "a0XSAMPLE000011";
  beforeEach(async () => { resetMock(); await env.DB.prepare("DELETE FROM audit_log").run(); });
  const signIn = async () => cookieFrom(await call(mockEnv, `${LOCAL}/auth/login`));
  const post = async (ck: string, path: string, body: unknown, write = true) => {
    const r = await call(mockEnv, `${LOCAL}/api/outreach/${path}`, { method: "POST", cookie: ck, write, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json<{ item?: WorkItem; error?: string }>() };
  };
  it("a staff member stops them, and starts them again from the first; the log gets the step only", async () => {
    const ck = await signIn();
    expect((await post(ck, `${ID}/emails`, { do: "stop" })).body.item?.trying).toMatchObject({ state: "stopped", why: "staff", nextOn: null });
    expect((await post(ck, `${ID}/emails`, { do: "start" })).body.item?.trying).toMatchObject({ state: "emailing", sent: 0 });
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'outreach.emails' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: ID, detail: "stop" }, { record_id: ID, detail: "start" }]);
  });
  it("Stop holds for the person: the next one they couldn't be reached about joins stopped, until someone presses Start", async () => {
    const ck = await signIn(), risk = "a0XSAMPLE000001", interest = "a0XSAMPLE000013";   // both Jordan's
    await post(ck, `${interest}/emails`, { do: "stop" });
    const joined = (await post(ck, risk, { status: "Unable to Reach" })).body.item!.trying!;
    expect(joined).toMatchObject({ state: "stopped", why: "staff", nextOn: null });
    expect(tryingWords(joined, day)).toBe("Emails stopped by staff. They stay stopped until someone starts them again.");
    await post(ck, `${risk}/emails`, { do: "start" });
    const items = (await (await call(mockEnv, `${LOCAL}/api/work?filter=unreached`, { cookie: ck })).json<{ items: WorkItem[] }>()).items;
    expect(items.filter((i) => [risk, interest].includes(i.id)).map((i) => i.trying?.state)).toEqual(["emailing", "emailing"]);
  });
  it("refuses anything else, someone who isn't in the group, and a request from another site", async () => {
    const ck = await signIn();
    for (const body of [{}, { do: "send" }, { do: "stop", id: "x" }, null]) expect((await post(ck, `${ID}/emails`, body)).status).toBe(400);
    expect(await post(ck, "a0XSAMPLE000001/emails", { do: "stop" })).toEqual({ status: 409, body: { error: "closed" } });
    expect((await post(ck, `${ID}/emails`, { do: "stop" }, false)).status).toBe(403);
  });
  it("couldn't reach them moves someone to the group, and reaching them takes them out", async () => {
    const ck = await signIn();
    const group = async () => (await (await call(mockEnv, `${LOCAL}/api/work?filter=unreached`, { cookie: ck })).json<{ items: WorkItem[] }>()).items.map((i) => i.ref);
    expect((await post(ck, "a0XSAMPLE000004", { status: "Unable to Reach" })).body.item?.trying?.state).toBe("emailing");
    expect(await group()).toContain("OUT-00104");
    await post(ck, "a0XSAMPLE000004", { status: "Contacted" });
    expect(await group()).not.toContain("OUT-00104");
  });
  it("couldn't reach them, from a page that was open while a colleague reached them, saves nothing and starts no emails", async () => {
    const ck = await signIn();
    expect((await post(ck, "a0XSAMPLE000004", { status: "Contacted", note: "Spoke Tuesday" })).status).toBe(200);
    expect(await post(ck, "a0XSAMPLE000004", { status: "Unable to Reach", note: "No answer" })).toEqual({ status: 409, body: { error: "closed" } });
    const now = (await (await call(mockEnv, `${LOCAL}/api/person/003SAMPLE0000004`, { cookie: ck })).json<{ outreach: { id: string; status: string; open: boolean; trying: unknown; log: string[] }[] }>()).outreach.find((o) => o.id === "a0XSAMPLE000004")!;
    expect(now).toMatchObject({ status: "Contacted", open: false, trying: null });
    expect(now.log.join(" ")).not.toContain("No answer");
    // A second note that they were reached is kept: it starts nothing.
    expect((await post(ck, "a0XSAMPLE000004", { status: "Contacted", note: "Spoke again" })).status).toBe(200);
    // Someone already in the group is still open work, so the next try is taken.
    expect((await post(ck, ID, { status: "Unable to Reach" })).status).toBe(200);
    const log = (await env.DB.prepare("SELECT record_id, outcome, detail FROM audit_log WHERE action = 'outreach.update' ORDER BY id").all()).results;
    expect(log).toEqual([
      { record_id: "a0XSAMPLE000004", outcome: "ok", detail: "Contacted" }, { record_id: "a0XSAMPLE000004", outcome: "denied", detail: "closed" },
      { record_id: "a0XSAMPLE000004", outcome: "ok", detail: "Contacted" }, { record_id: ID, outcome: "ok", detail: "Unable to Reach" },
    ]);
  });
});

it("the email's words name nothing private", () => {
  const said = /static List<String> words[\s\S]*?\n {4}\}/.exec(engine)![0] + /SUBJECT = '([^']*)'/.exec(engine)![1] + /PREVIEW = '([^']*)'/.exec(engine)![1];
  expect(said).toContain("We tried to reach you");
  expect(privateWords(said)).toEqual([]);
});
