// Team chat: staff writing to each other in the Team Room (/api/team-chat; Seth and A.J., Dec 28 2026).
//
//   GET  /?show=board|people|groups|me|asked|done&n=50   the messages to all staff, to one person or to a responsibility, with their
//                                        replies; or the things to do, each with the message it is in
//   GET  /news                           how many things are new since this person last looked
//   POST /          {to, person, text, todo, due}   write one (X-WCF-Save: the key of this press)
//   POST /:id/reply  {text}              answer one (the same header)
//   POST /:id/task   {text, due}         add something to do to a talk (the same header)
//   POST /:id/done   {done}              check off something to do, or open it again
//   POST /:id/remove {}                  take back one's own words
//   POST /read       {at, list}          the newest thing on the list they looked at
//
// Runs as the signed-in staff member through WCF_AppTeamChat, which alone decides who sees a message. Messages live in Salesforce
// only; under a shared login the app keeps whose each one is (team-chat-people.ts). An ask emails whoever it is for: that something waits in Team chat, never what, or about whom. Those addresses come from
// Salesforce and never go to the browser. The activity log gets the record and the step, never the words or who wrote to whom.
// Salesforce gives "people" and "groups" as one list and they are taken apart here, because under a shared login a message to one person
// can be saved there as one to a responsibility. Never an agent tool, no export. The urgent Google Chat notices (chat.ts) are something else and never come through here.

import { Hono } from "hono";
import { CHAT_MAX, CHAT_MOST, CHAT_STEP, allNew, chatView, isChatList, isChatView, isTo, type ChatList, type ChatSaved, type ChatTask, type ChatThread, type ChatTold, type ChatView, type ChatWords } from "../src/lib/team-chat";
import { isTrackKey } from "../src/lib/tracks";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { deliver } from "./mail";
import { details, line, list } from "./member-events";
import { cleanEmail } from "./member-store";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import { mockMyTrack, myTrack } from "./my-track";
import { ChatPeople, askFor, newOnes, salesforceShow, type ChatRead } from "./team-chat-people";
import { sampleChat, sampleChatSave } from "./team-chat-sample";
import type { Env, Vars } from "./types";

export const teamChat = new Hono<{ Bindings: Env; Variables: Vars }>();
teamChat.use("*", requireSession);

const PATH = "/team-chat";
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS: Record<string, string> = { bad_person: "chat_person", gone: "chat_gone", full: "chat_full", bad_date: "bad_date" };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const isoTime = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const id = (x: unknown): x is string => typeof x === "string" && isSfId(x);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? Math.min(x, 100_000) : 0);

function shapeWords(o: Record<string, unknown>): ChatWords | null {
  const at = isoTime(o.at);
  return id(o.id) && at ? { id: o.id, who: line(o.who, 121) || "Someone", mine: o.mine === true, text: details(o.text, CHAT_MAX), at } : null;
}
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
function shapeTask(x: unknown): ChatTask | null {
  const o = obj(x), said = shapeWords(o);
  return said && {
    ...said, due: ymd(o.due), doneOn: isoTime(o.doneOn), doneBy: line(o.doneBy, 121) || null,
    steps: list(o.steps).flatMap((s) => { const at = isoTime(s.at); return at ? [{ who: line(s.who, 121) || "Someone", at, done: s.done === true }] : []; }),
  };
}
export function shapeThread(x: unknown): ChatThread | null {
  const o = obj(x), said = shapeWords(o);
  if (!said || !isTo(o.to)) return null;
  const answers = list(o.answers).flatMap((a) => shapeWords(a) ?? []), removed = o.removed === true;
  return {
    ...said, text: removed ? null : said.text, to: o.to, personId: id(o.personId) ? o.personId : null, person: line(o.person, 121) || null,
    removed, tasks: list(o.tasks).flatMap((t) => shapeTask(t) ?? []),
    lastOn: isoTime(o.lastOn) ?? said.at, answers, answered: Math.max(answers.length, count(o.answered)),
  };
}
/** Only things to do that came with their talk. */
function shapeTasks(o: Record<string, unknown>, threads: ChatThread[]): Pick<ChatRead, "tasks" | "total"> {
  const there = new Set(threads.flatMap((t) => t.tasks.map((k) => k.id))), tasks = [...new Set((Array.isArray(o.tasks) ? o.tasks : []).filter((x): x is string => id(x) && there.has(x)))];
  return { tasks, total: Math.max(tasks.length || threads.length, count(o.total)) };
}
export function shapeChat(raw: unknown): ChatRead {
  const o = obj(raw), threads = list(o.threads).slice(0, CHAT_MOST).flatMap((t) => shapeThread(t) ?? []);
  return {
    asOf: new Date().toISOString(),
    people: list(o.people).slice(0, 500).flatMap((p) => (id(p.id) && line(p.name, 121) ? [{ id: p.id, name: line(p.name, 121), track: isTrackKey(p.track) ? p.track : null }] : [])),
    track: isTrackKey(o.track) ? o.track : null, threads, ...shapeTasks(o, threads), waiting: count(o.waiting), news: count(o.news), boardNews: count(obj(o.board).news),
  };
}

const listAs = async (c: C, show: ChatView, n: number): Promise<ChatRead> => {
  const asked = salesforceShow(show);
  return shapeChat(mock(c) ? sampleChat(c.env, asked, n) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/list`, { show: asked, n: String(n) }));
};
teamChat.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, show = q.get("show") ?? chatView(null), n = q.get("n") ?? String(CHAT_STEP);
  if (!isChatView(show) || !/^[1-9]\d{0,2}$/.test(n) || Number(n) > CHAT_MOST || [...q.keys()].some((k) => k !== "show" && k !== "n")) return c.json({ error: "bad_request" }, 400);
  try {
    const s = c.get("session"), got = await listAs(c, show, askFor(s, show, Number(n)));
    // Salesforce counts what is new in the two lists as one: without profiles, their messages say which it is in.
    const both = s.profileId || got.news === got.boardNews || salesforceShow(show) === "all" ? got : await listAs(c, "people", CHAT_MOST);
    return c.json(await (await ChatPeople.open(c.env, s)).page(got, show, Number(n), both.threads));
  } catch (e) {
    return handleSfError(c, e);
  }
});
teamChat.get("/news", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    if (c.get("session").profileId) return c.json({ news: await newsFor(c) });
    return c.json({ news: count(obj(mock(c) ? sampleChatSave(c.env, "news", {}) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/news`)).news) });
  } catch (e) {
    return handleSfError(c, e);
  }
});

const trackOf = async (c: C) => (mock(c) ? mockMyTrack(c.env) : await myTrack(c)).track;
/** Under a shared login each person has their own count, from the app's own list of who wrote when. */
async function newsFor(c: C): Promise<number> {
  return allNew(await (await ChatPeople.open(c.env, c.get("session"))).news(await trackOf(c)));
}

type Step = "post" | "reply" | "task" | "done" | "remove" | "read";
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
const wordsIn = (x: unknown): string | null => (typeof x === "string" && x.length <= CHAT_MAX ? details(x, CHAT_MAX) : null);

/** One change in Salesforce, as this login. what: the step's name in the activity log. */
async function change(c: C, step: Step, body: Record<string, unknown>, what: string | null, finish: (raw: Record<string, unknown>, people: ChatPeople) => Response | Promise<Response>) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) =>
    what === null ? undefined : audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `team_chat.${what}`, recordId, outcome, detail });
  const about = id(body.id) ? body.id : null;
  const people = await ChatPeople.open(c.env, s);
  // Someone else's under the same login answers like one that isn't there.
  if (about && !(await people.may(about, step === "remove", await trackOf(c)))) {
    await log("denied", about, "not_found");
    return c.json({ error: "not_found" }, 404);
  }
  let raw: Record<string, unknown>;
  try {
    raw = obj(mock(c) ? sampleChatSave(c.env, step, body) : await apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, body));
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS[code];
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, code);
    return why ? c.json({ error: why }, 409) : handleSfError(c, e);
  }
  const made = obj(raw.thread).id;
  await log("ok", about ?? (id(made) ? made : null));
  return finish(raw, people);
}
/** The message as it now stands. One that can't be read was still saved, so it is trouble with the answer, not a refusal. */
const saved = async (c: C, raw: Record<string, unknown>, people: ChatPeople, told: () => Promise<ChatTold> | ChatTold, mark: (t: ChatThread) => Promise<void>): Promise<Response> => {
  const t = shapeThread(raw.thread);
  if (t) await mark(t);
  const thread = t && (await people.threads([t], await trackOf(c)))[0], told_ = thread ? await told() : null;
  return thread ? c.json({ thread, told: told_ } satisfies ChatSaved) : c.json({ error: "salesforce_unavailable" }, 502);
};

teamChat.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = saveKey(c);
  if (!key || !only(b, ["to", "person", "text", "todo", "due"]) || !isTo(b.to) || typeof b.todo !== "boolean" || (b.todo && b.to === "everyone")) return c.json({ error: "bad_request" }, 400);
  if (b.to === "person" ? !id(b.person) : b.person !== null) return c.json({ error: "bad_request" }, 400);
  if (b.due !== null && (!b.todo || typeof b.due !== "string" || !YMD.test(b.due))) return c.json({ error: "bad_date" }, 400);
  const text = wordsIn(b.text);
  if (!text) return c.json({ error: "empty" }, 400);
  const way = await (await ChatPeople.open(c.env, c.get("session"))).send(b.to, b.person as string | null, await trackOf(c));
  if (!way) return c.json({ error: "chat_person" }, 409);
  return change(c, "post", { to: way.to, person: way.person, text, todo: b.todo, due: b.due, key }, b.todo ? "ask" : "post", (raw, people) =>
    saved(c, raw, people, () => (way.quiet ? null : tell(c, raw.tell)), async (t) => {
      try {
        await people.wrote(t, "post", text, way.for);
      } catch (e) {
        // For one person, and the app couldn't keep for whom: it is taken back, so nobody else reads it.
        if (way.for) await (mock(c) ? sampleChatSave(c.env, "remove", { id: t.id }) : apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/remove`, undefined, { id: t.id }));
        throw e;
      }
    }));
});
teamChat.post("/read", requireAppWrite, async (c) => {
  const b = await jsonObject(c), at = isoTime(b?.at);
  if (!only(b, ["at", "list"]) || !at || !isChatList(b.list)) return c.json({ error: "bad_request" }, 400);
  const list: ChatList = b.list;
  if (c.get("session").profileId) {
    await (await ChatPeople.open(c.env, c.get("session"))).read(at, list);
    return c.json({ news: await newsFor(c) });
  }
  try {
    return await change(c, "read", { at: list === "board" ? at : await upTo(c, at, list), board: list === "board" }, null, (raw) => c.json({ news: count(raw.news) }));
  } catch (e) {
    return handleSfError(c, e);
  }
});
/** Without profiles Salesforce keeps one time for both of these lists, so it goes no further than the first new thing on the other one. */
async function upTo(c: C, at: string, list: ChatList): Promise<string> {
  const d = await listAs(c, list, CHAT_MOST), other = newOnes(d.threads, d.news - d.boardNews).filter((x) => x.list !== list).at(-1)?.at;
  return other && other <= at ? new Date(Date.parse(other) - 1).toISOString() : at;
}
teamChat.post("/:id/reply", requireAppWrite, async (c) => {
  const about = c.req.param("id"), b = await jsonObject(c), key = saveKey(c);
  if (!id(about) || !key || !only(b, ["text"])) return c.json({ error: "bad_request" }, 400);
  const text = wordsIn(b.text);
  return text ? change(c, "reply", { id: about, text, key }, "reply", (raw, people) => saved(c, raw, people, () => null, (t) => people.wrote(t, "reply", text, null))) : c.json({ error: "empty" }, 400);
});
teamChat.post("/:id/task", requireAppWrite, async (c) => {
  const about = c.req.param("id"), b = await jsonObject(c), key = saveKey(c);
  if (!id(about) || !key || !only(b, ["text", "due"])) return c.json({ error: "bad_request" }, 400);
  if (b.due !== null && !ymd(b.due)) return c.json({ error: "bad_date" }, 400);
  const text = wordsIn(b.text);
  return text ? change(c, "task", { id: about, text, due: b.due, key }, "task", async (raw, people) =>
    saved(c, raw, people, async () => ((await people.quiet(about)) ? null : tell(c, raw.tell)), (t) => people.wrote(t, "task", text, null))) : c.json({ error: "empty" }, 400);
});
teamChat.post("/:id/done", requireAppWrite, async (c) => {
  const about = c.req.param("id"), b = await jsonObject(c);
  if (!id(about) || !only(b, ["done"]) || typeof b.done !== "boolean") return c.json({ error: "bad_request" }, 400);
  return change(c, "done", { id: about, done: b.done }, b.done ? "done" : "reopen", (raw, people) => saved(c, raw, people, () => null, (t) => people.checked(t, about, b.done === true)));
});
teamChat.post("/:id/remove", requireAppWrite, async (c) => {
  const about = c.req.param("id");
  if (!id(about) || !only(await jsonObject(c), [])) return c.json({ error: "bad_request" }, 400);
  return change(c, "remove", { id: about }, "remove", async (_, people) => {
    await people.tookBack(about);
    return c.json({ ok: true });
  });
});

/** Tells whoever an ask is for that something waits. Neutral: the ask itself is only in the app. The ask is saved by now, so trouble here is said as that. */
async function tell(c: C, raw: unknown): Promise<ChatTold> {
  const to = Array.isArray(raw) ? [...new Set(raw.flatMap((x) => cleanEmail(x) ?? []))].slice(0, 50) : [];
  if (to.length === 0) return null;
  const origin = mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
  const went = await Promise.all(to.map((x) => deliver(c.env, "team", x, {
    subject: "Something is waiting for you in the Team Room", lead: "Someone at WCF asked you for something in Team chat.", button: { text: "Open Team chat", url: `${origin}/team-chat?show=me` },
    after: ["This email never says what was asked. You sign in with Salesforce to read it, as always."],
  }).catch(() => "failed" as const)));
  return went.includes("failed") ? "failed" : went.includes("sent") ? "sent" : "held";
}
