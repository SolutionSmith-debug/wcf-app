// The facts about WCF that grant forms ask for (/api/grant-answers; Seth, Dec 31 2026), kept up to date in one place with where each came from.
// The Development role, which Salesforce checks (WCF_AppGrantAnswers).
//
//   GET  /                   every typed answer, the newest version of each
//   GET  /now, /returns      what updates by itself (grant-facts.ts)
//   GET  /results, /results/pdf   what changed for people in the Resiliency Program, and the same as one page to attach. Group figures only, and the
//                            public website has them too, so a look isn't logged
//   GET  /earlier/:key       the earlier versions of one
//   POST /                   save an answer (X-WCF-Save: the key of this press). A save adds a version and never changes one. confirmed: this
//                            person says it is right, which is also how "It's right" saves
//   POST /off {key, seen}    a question someone added comes off the list. Its versions stay in Salesforce
//
// WCF's answers live in Salesforce only, never in this repo. Nothing here applies for a grant or writes to a funder. A sign-in, a Social
// Security number or a bank account is refused. The activity log gets the step and the record, never a word. Never an agent tool.

import { Hono } from "hono";
import {
  GRANT_MAX as MAX, holdsPrivate, isAnswerKey, isGrantPart, isOwn, keepFigures, questionOf, readFigures, yearOf, type GrantAnswer, type GrantAnswerSave,
} from "../src/lib/grant-answers";
import { useMock } from "./data";
import { isMeasured, RESULTS_FILE, type ProgramResultsPage } from "../src/lib/grant-results";
import { cleanFacts, cleanProgramResults, publicReturns, sampleFacts, sampleProgramResults, sampleReturns } from "./grant-facts";
import { resultsPdf } from "./grant-results-pdf";
import { sampleAnswerOff, sampleAnswerSave, sampleAnswers, sampleEarlier } from "./grant-answers-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { onlyFor } from "./my-track";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import { inSandbox } from "./shared-account";
import type { Env, Vars } from "./types";

export const grantAnswers = new Hono<{ Bindings: Env; Variables: Vars }>();
grantAnswers.use("*", requireSession);

const PATH = "/grant-answers";
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);

export function shapeAnswer(x: unknown): GrantAnswer | null {
  const o = obj(x), id = rid(o.id), key = o.key, question = line(o.question, MAX.question);
  // An answer to a question that came off the list stays in Salesforce and isn't shown. One from the list goes by the part it has there now.
  const known = isAnswerKey(key) ? questionOf(key) : undefined, part = known?.part ?? o.part;
  if (!id || !isAnswerKey(key) || !isGrantPart(part) || typeof o.changedOn !== "string") return null;
  const answer = details(o.answer, MAX.text), year = yearOf(key) !== null, figures = year ? readFigures(answer) : null;
  return {
    id, key, part, question: known?.label ?? question, answer: year ? figures && keepFigures(figures) : answer, short: details(o.short, MAX.short), source: line(o.source, MAX.source) || null, asOf: ymd(o.asOf),
    note: details(o.note, MAX.note), check: o.check === true, confirmed: o.confirmed === true && o.check !== true, changedOn: line(o.changedOn, 30), changedBy: line(o.changedBy, 121) || null,
  };
}
const shapeList = (raw: unknown, max: number): GrantAnswer[] => list(obj(raw).answers).slice(0, max).flatMap((a) => shapeAnswer(a) ?? []);

// ── what the form may send ───────────────────────────────────────────────────

type Refusal = "bad_request" | "bad_date" | "bad_figures" | "source_needed" | "no_private";
const FIELDS = ["answer", "asOf", "check", "confirmed", "key", "note", "part", "question", "seen", "short", "source"].join();

export function cleanAnswer(b: Record<string, unknown> | null, today: string): { ok: GrantAnswerSave } | { error: Refusal } {
  if (!b || Object.keys(b).sort().join() !== FIELDS || !isGrantPart(b.part) || typeof b.check !== "boolean" || typeof b.confirmed !== "boolean") return { error: "bad_request" };
  const key = b.key === null ? null : isAnswerKey(b.key) ? b.key : undefined, seen = b.seen === null ? null : rid(b.seen) ?? undefined;
  if (key === undefined || seen === undefined || (key === null && seen !== null)) return { error: "bad_request" };
  const known = key === null ? undefined : questionOf(key), year = key === null ? null : yearOf(key);
  if ((known && known.part !== b.part) || (year !== null && b.part !== "money")) return { error: "bad_request" };
  const most = known?.kind === "line" ? MAX.line : MAX.text;
  for (const [k, max] of [["question", MAX.question], ["answer", most], ["short", MAX.short], ["source", MAX.source], ["note", MAX.note]] as const)
    if (b[k] !== null && (typeof b[k] !== "string" || (b[k] as string).length > max)) return { error: "bad_request" };
  const question = known?.label ?? (year !== null ? `Figures for ${year}` : line(b.question, MAX.question));
  const source = line(b.source, MAX.source) || null, note = details(b.note, MAX.note), short = known?.kind === "line" || known?.kind === "date" || year !== null ? null : details(b.short, MAX.short);
  let answer = known?.kind === "line" ? line(b.answer, most) || null : details(b.answer, most);
  if (!question) return { error: "bad_request" };
  if (b.asOf !== null && !isDay(b.asOf)) return { error: "bad_date" };
  const asOf = b.asOf as string | null;
  if (asOf && asOf > today) return { error: "bad_date" };
  if (answer && known?.kind === "date" && !isDay(answer)) return { error: "bad_date" };
  if (answer && year !== null) {
    const f = readFigures(answer);
    if (!f || year > Number(today.slice(0, 4))) return { error: "bad_figures" };
    answer = keepFigures(f);
  }
  if ([question, answer, short, source, note].some(holdsPrivate)) return { error: "no_private" };
  // Only an answer can be right, and not while someone still has to check it.
  if (b.confirmed && (!answer || b.check)) return { error: "bad_request" };
  // An answer without its source is only a guess to the next person.
  if (answer && (!source || !asOf)) return { error: "source_needed" };
  return { ok: { key, part: b.part, question, answer, short: answer ? short : null, source, asOf, note, check: b.check, confirmed: b.confirmed, seen } };
}
const isDay = (x: unknown): boolean => { const d = ymd(x); return !!d && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d; };

// ── routes ───────────────────────────────────────────────────────────────────

grantAnswers.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json({ today: todayEt(), answers: shapeList(mock(c) ? sampleAnswers() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/list`), 400) });
  } catch (e) {
    return handleSfError(c, e);
  }
});
grantAnswers.get("/now", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const today = todayEt();
  try {
    return c.json(mock(c) ? sampleFacts(today) : cleanFacts(await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/now`), today));
  } catch (e) {
    return handleSfError(c, e);
  }
});
/** Nothing from Salesforce in this one, so it is asked whether they hold the role. */
grantAnswers.get("/returns", (c, next) => (c.req.url.includes("?") ? Promise.resolve(c.json({ error: "bad_request" }, 400)) : next()), onlyFor((m) => m.roles.includes("WCF_Development")), async (c) => {
  const found = mock(c) ? sampleReturns(todayEt()) : await publicReturns();
  return found ? c.json(found) : c.json({ error: "returns_unavailable" }, 502);
});
const programResults = async (c: C): Promise<ProgramResultsPage> => {
  const today = todayEt();
  return mock(c) ? sampleProgramResults(today) : cleanProgramResults(await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/results`), today, inSandbox(c.env.SF_MEMBER_URL));
};
grantAnswers.get("/results", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await programResults(c));
  } catch (e) {
    return handleSfError(c, e);
  }
});
grantAnswers.get("/results/pdf", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const { results, today, practice } = await programResults(c);
    if (!isMeasured(results)) return c.json({ error: "no_results" }, 404);
    const bytes = resultsPdf(results, today, practice);
    return new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${RESULTS_FILE}"`, "Content-Length": String(bytes.length), "Cache-Control": "no-store" } });
  } catch (e) {
    return handleSfError(c, e);
  }
});
grantAnswers.get("/earlier/:key", async (c) => {
  const key = c.req.param("key");
  if (!isAnswerKey(key) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json({ answers: shapeList(mock(c) ? sampleEarlier(key) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/earlier`, { key }), 50) });
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One change in Salesforce, as this person. */
async function change<T>(c: C, what: "save" | "off", about: string | null, run: () => Promise<T>, idOf: (done: T) => string | null) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `grant_answer.${what}`, recordId, outcome, detail });
  try {
    const done = await run();
    await log("ok", idOf(done));
    return c.json(done as object);
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, code);
    return code === "changed" ? c.json({ error: "answer_changed" }, 409) : handleSfError(c, e);
  }
}

grantAnswers.post("/", requireAppWrite, async (c) => {
  const r = cleanAnswer(await jsonObject(c), todayEt()), press = saveKey(c);
  if ("error" in r) return c.json({ error: r.error }, 400);
  if (!press) return c.json({ error: "bad_request" }, 400);
  // The same press gives a new question the same name, so sending it twice never adds two.
  const body = { ...r.ok, key: r.ok.key ?? `own-${press.toLowerCase().slice(0, 30)}`, press };
  return change(c, "save", r.ok.seen, async () => {
    const answer = shapeAnswer(obj(mock(c) ? sampleAnswerSave(body) : await apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/save`, undefined, body)).answer);
    if (!answer) throw new SalesforceError("upstream", "no grant answer in the answer");
    return { answer };
  }, (d) => d.answer.id);
});
grantAnswers.post("/off", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = b?.key, seen = rid(b?.seen);
  if (!b || Object.keys(b).sort().join() !== "key,seen" || typeof key !== "string" || !isOwn(key) || !seen) return c.json({ error: "bad_request" }, 400);
  return change(c, "off", seen, async () => {
    if (mock(c)) sampleAnswerOff(key, seen);
    else await apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/off`, undefined, { key, seen });
    return { key };
  }, () => seen);
});
