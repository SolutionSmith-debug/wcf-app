// A dog's emergency page (Seth and A.J., Dec 24 2026): a patch on the dog's vest carries a QR code, and scanning it opens a
// page with what the handler chose to show. The same page of the app holds the handler's insurance details, the dog's training
// record as a PDF, and the service dog card.
//
// The handler, signed in (requireMember; the dog is a sealed ref, and Salesforce checks again that it is theirs):
//   GET  /api/member/dog-emergency                   each dog's page and insurance
//   POST /api/member/dog-emergency/save              {dog, shows, care, health, kinName, kinRelation, kinPhone, vetName, vetPhone, own}
//   POST /api/member/dog-emergency/start             {dog, agree}   put the page up, with the words they agreed to
//   POST /api/member/dog-emergency/stop              {dog}          take it down; the patch works again when it goes back up
//   POST /api/member/dog-emergency/lost              {dog}          take it down, and that patch never works again
//   POST /api/member/dog-emergency/insurance         {dog, insurer, policy, phone, ends}
//   GET  /api/member/dog-emergency/record/<dog>.pdf  the training record
//   GET  /api/member/dog-emergency/card.pdf          the service dog card
// Anyone holding a patch (the code is after the # in the address, and the page sends it in the body, so no log has it):
//   POST /api/tag/open   {code}
//   POST /api/tag/photo  {code}
//
// Off unless DOG_EMERGENCY is "1". The activity log gets the step only: never the words, the names, the numbers or the code.

import { Hono } from "hono";
import { useMock } from "./data";
import { dogCardPdf } from "./dog-card-pdf";
import { dogRecordPdf } from "./dog-record-pdf";
import { tagOpen } from "./dog-tag-open";
import { changeTag, dogRecord, myTags, openTag, tagPhoto, type TagChange } from "./dog-tag-data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { MemberServiceOff, Refused, etToday, openDogRef } from "./handler-data";
import { log, network, noInput, requireMember, wait } from "./member";
import { slowDown, type Limit, type MC } from "./member-store";
import { picture } from "./photo-data";
import type { Env, MemberVars } from "./types";
import { addYears, isDay } from "../src/lib/handler";
import { ownFields, ownFits, type OwnAnswers } from "../src/lib/about-you";
import { INSURER_MAX, NO_TEXT, POLICY_MAX, TAG_CODE, TAG_LIMITS, TAG_TERMS, isPhone, isTagPart, type TagText } from "../src/lib/dog-tag";

const CHANGE_LIMIT: Limit = { free: 60, capS: 600 };
const PDF_LIMIT: Limit = { free: 20, capS: 600 };
/** Scans from one network. A crowd at one event can share one, and a guess is one in 2^80. */
const SCAN_LIMIT: Limit = { free: 120, capS: 300 };

const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: ["not_your_dog", "nothing_shown", "bad_phone", "bad_request", "agree_first"].includes(e.code) ? e.code : "rejected" }, 400);
  console.error(`dog_tag_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  try {
    if (sfAnswer(e).status === 404) return c.json({ error: "not_found" }, 404);
  } catch { /* not Salesforce's own error: say the same */ }
  return c.json({ error: "salesforce_unavailable" }, 502);
}

// ── the handler's own ────────────────────────────────────────────────────────

export const dogTag = new Hono<{ Bindings: Env; Variables: MemberVars }>();
dogTag.use("*", requireMember, async (c, next) => {
  if (!tagOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

dogTag.get("/", noInput, async (c) => {
  try {
    return c.json(await myTags(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

type Fields = Record<string, unknown>;
/** What they typed, trimmed; null when blank; undefined when it can't be kept. Several lines only where the page shows them. */
function typed(x: unknown, max: number, lines = false): string | null | undefined {
  if (x === null || x === undefined) return null;
  if (typeof x !== "string") return undefined;
  const t = (lines ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "") : x.replace(/[\u0000-\u001F\u007F]+/g, " ")).trim();
  return t.length > max ? undefined : t || null;
}

/** Turns the body into a change, or says why not. Any field that isn't this step's own is refused. */
type Read = (b: Fields) => TagChange | "bad_request" | "bad_phone";
const only = (b: Fields, ...keys: string[]) => Object.keys(b).every((k) => keys.includes(k));

/** Their answers about themselves: known questions only, each one that fits. */
function readOwn(x: unknown): OwnAnswers | "bad_request" | "bad_phone" {
  if (!x || typeof x !== "object" || Array.isArray(x)) return "bad_request";
  const own: OwnAnswers = {};
  for (const [k, v] of Object.entries(x)) {
    const f = ownFields.get(k), t = f && typed(v, f.max, f.kind === "words");
    if (!f || t === undefined || (t !== null && !ownFits(f, t))) return "bad_request";
    if (t !== null && f.kind === "phone" && !isPhone(t)) return "bad_phone";
    if (t !== null) own[k] = t;
  }
  return own;
}

const readSave: Read = (b) => {
  const names = Object.keys(NO_TEXT) as (keyof TagText)[];
  if (!only(b, "shows", "own", ...names) || !Array.isArray(b.shows) || !b.shows.every(isTagPart) || new Set(b.shows).size !== b.shows.length) return "bad_request";
  const text = { ...NO_TEXT };
  for (const k of names) {
    const t = typed(b[k], TAG_LIMITS[k], k === "care" || k === "health");
    if (t === undefined) return "bad_request";
    text[k] = t;
  }
  if ([text.kinPhone, text.vetPhone].some((s) => s !== null && !isPhone(s))) return "bad_phone";
  const own = readOwn(b.own);
  return typeof own === "string" ? own : { what: "save", shows: b.shows, text: { ...text, own } };
};
const readInsurance: Read = (b) => {
  const insurer = typed(b.insurer, INSURER_MAX), policy = typed(b.policy, POLICY_MAX), phone = typed(b.phone, 30), ends = typed(b.ends, 10);
  if (!only(b, "insurer", "policy", "phone", "ends") || insurer === undefined || policy === undefined || phone === undefined || ends === undefined) return "bad_request";
  if (phone !== null && !isPhone(phone)) return "bad_phone";
  if (ends !== null && (!isDay(ends) || ends < "2000-01-01" || ends > addYears(etToday(), 10))) return "bad_request";
  return { what: "insurance", insurance: { insurer, policy, phone, ends } };
};
const STEPS: Record<TagChange["what"], Read> = {
  save: readSave,
  start: (b) => (only(b, "agree") && b.agree === TAG_TERMS.version ? { what: "start", terms: TAG_TERMS.version } : "bad_request"),
  stop: (b) => (only(b) ? { what: "stop" } : "bad_request"),
  lost: (b) => (only(b) ? { what: "lost" } : "bad_request"),
  insurance: readInsurance,
};

for (const [what, read] of Object.entries(STEPS)) {
  dogTag.post(`/${what}`, requireAppWrite, noInput, async (c) => {
    const m = c.get("member"), { dog: ref, ...rest } = (await jsonObject(c)) ?? {};
    const change = read(rest);
    if (typeof change === "string") return c.json({ error: change }, 400);
    const dog = await openDogRef(c.env, m.contactId, ref);
    if (!dog) return c.json({ error: "bad_dog" }, 400);
    // Taking the page down never waits.
    const w = what === "stop" || what === "lost" ? 0 : await slowDown(c.env, "dog-tag", m.memberId, CHANGE_LIMIT);
    if (w) return wait(c, w);
    try {
      const tags = await changeTag(c.env, m.contactId, dog.id, change, mock(c));
      await log(c, "member.dog_page", m.contactId, "ok", what);
      return c.json(tags);
    } catch (e) {
      await log(c, "member.dog_page", m.contactId, "error", what);
      return trouble(c, what, e);
    }
  });
}

const pdf = (bytes: Uint8Array, name: string) =>
  new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Content-Length": String(bytes.length) } });

dogTag.get("/card.pdf", noInput, () => pdf(dogCardPdf(), "WCF-service-dog-card.pdf"));

dogTag.get("/record/:file", noInput, async (c) => {
  const m = c.get("member"), file = c.req.param("file");
  const dog = file.endsWith(".pdf") ? await openDogRef(c.env, m.contactId, file.slice(0, -4)) : null;
  if (!dog) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "dog-record", m.memberId, PDF_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = dogRecordPdf(await dogRecord(c.env, m.contactId, dog.id, mock(c)), etToday());
    await log(c, "member.dog_page", m.contactId, "ok", "training record");
    return pdf(bytes, "WCF-dog-training-record.pdf");
  } catch (e) {
    return trouble(c, "record", e);
  }
});

// ── whoever scans the patch ──────────────────────────────────────────────────

export const tagPublic = new Hono<{ Bindings: Env; Variables: MemberVars }>();

const scan = (path: string, run: (c: MC, code: string) => Promise<Response>) =>
  tagPublic.post(path, requireAppWrite, noInput, async (c) => {
    if (!tagOpen(c.env, c.req.url)) return c.json({ error: "not_found" }, 404);
    const w = await slowDown(c.env, "dog-scan", network(c), SCAN_LIMIT);
    if (w) return wait(c, w);
    const b = await jsonObject(c);
    if (!b || !only(b, "code") || typeof b.code !== "string" || !TAG_CODE.test(b.code)) return c.json({ error: "not_found" }, 404);
    try {
      return await run(c, b.code);
    } catch (e) {
      return trouble(c, "scan", e);
    }
  });
scan("/open", async (c, code) => {
  const t = await openTag(c.env, code, mock(c));
  return t ? c.json(t) : c.json({ error: "not_found" }, 404);
});
scan("/photo", async (c, code) => {
  const bytes = await tagPhoto(c.env, code, mock(c));
  return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
});
