// "Health studies" on the Community page: POST /api/member/health-studies {subject}. The newest studies PubMed has on a subject, for
// people in a program. A.J. asked for a live feed and Seth chose to send it straight to members (Dec 28 2026), so nobody at WCF reads
// these first. What keeps it honest:
//   - Only a title, the journal, the day, the sort of study and PubMed's own number leave here. Never a summary WCF would seem to
//     have written, never PubMed's abstract (journals hold rights in those), and never a link from the answer.
//   - What each subject searches for is written below. Nobody types a search, so PubMed learns nothing about a member: it sees WCF's
//     server ask for one of four fixed subjects.
//   - The subject comes in the body, so no server log of addresses says what someone reads about.
//   - Studies that name suicide or self-harm in the title are left out: this is a list people scroll without being asked how they are.
//   - Papers on semen and sperm (animal breeding, mostly) are off the subject and are left out by the search.
//   - So are retracted papers, letters, corrections and early versions no journal has checked.
//
// PubMed's rules (https://www.ncbi.nlm.nih.gov/home/about/policies/): three requests a second at most, say who is asking, and show
// its terms. An answer is kept in memory for an hour and nowhere else: not in D1, not in Salesforce, and nothing is logged
// about who looked. Off unless HEALTH_STUDIES is "1".

import { Hono } from "hono";
import { useMock } from "./data";
import { jsonObject, requireAppWrite } from "./guard";
import { noInput, requireMember, wait } from "./member";
import { programOnly } from "./member-me";
import { slowDown, type Limit } from "./member-store";
import type { Env, MemberVars } from "./types";
import { isHealthSubject, type HealthStudies, type HealthStudy, type HealthSubject, type StudyKind } from "../src/lib/health-studies";

export const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
/** Studies in each list. */
export const PER_SUBJECT = 15;
const FRESH_MS = 3_600_000;
/** While PubMed is down, the last list still shows for this long. */
const STALE_MS = 24 * 3_600_000;
/** After a failure PubMed is left alone for a moment, however many people press Try again. */
const REST_MS = 60_000;
/** "Too many" passes in seconds, so Try again works soon after one. */
const BUSY_REST_MS = 5_000;
/** When PubMed says "too many", ask again after each of these. */
const BUSY_WAITS = [1100, 1700, 2600];
const LOOK_LIMIT: Limit = { free: 120, capS: 600 };

const TERMS: Record<HealthSubject, string> = {
  peptides: '"BPC-157"[tiab] OR "BPC 157"[tiab] OR "TB-500"[tiab] OR "thymosin beta 4"[tiab] OR "thymosin alpha 1"[tiab] OR "MOTS-c"[tiab] OR "GHK-Cu"[tiab] OR semax[tiab] OR epitalon[tiab] OR ipamorelin[tiab] OR "CJC-1295"[tiab] OR "therapeutic peptides"[ti]',
  regenerative: '"regenerative medicine"[ti] OR "platelet-rich plasma"[ti] OR "stem cell therapy"[ti] OR "tendon healing"[ti] OR "cartilage repair"[ti]',
  longevity: '(longevity[ti] AND (aging[tiab] OR ageing[tiab] OR lifespan[tiab] OR "older adults"[tiab])) OR healthspan[ti] OR "healthy aging"[ti] OR "healthy ageing"[ti]',
  sleep: '(sleep[ti] OR insomnia[ti]) AND (veteran*[tiab] OR military[tiab] OR athlet*[tiab] OR "exercise recovery"[tiab])',
};
const LEFT_OUT = '"retracted publication"[pt] OR "retraction of publication"[pt] OR "published erratum"[pt] OR "expression of concern"[pt] OR preprint[pt] OR comment[pt] OR letter[pt] OR editorial[pt] OR news[pt] OR semen[ti] OR sperm*[ti] OR suicid*[ti] OR "self-harm"[ti] OR "self-injury"[ti]';
export const searchFor = (s: HealthSubject): string => `(${TERMS[s]}) AND english[la] AND hasabstract NOT (${LEFT_OUT})`;

export const healthOpen = (env: Env, url: string): boolean => useMock(env, url) || env.HEALTH_STUDIES === "1";

// ── PubMed's answer, re-shaped field by field ─────────────────────────────────

class PubMedError extends Error {}
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const isPmid = (x: unknown): x is string => typeof x === "string" && /^[1-9]\d{0,8}$/.test(x);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** PubMed sends titles with a few tags and coded characters in them ("&lt;i&gt;"). They come out as plain words; the page never shows markup. */
export function plainTitle(x: unknown, max: number): string | null {
  if (typeof x !== "string") return null;
  const decoded = x.slice(0, 2000).replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]{2,4}));/gi, (all, d?: string, h?: string, n?: string) => {
    const code = d ? Number(d) : h ? parseInt(h, 16) : 0;
    return n ? NAMED[n.toLowerCase()] ?? all : code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  });
  const s = decoded.replace(/<\/?(?:i|b|u|em|strong|sub|sup)>/gi, "")
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\[(.+)\]\.?$/, "$1").replace(/(?<!\.)\.$/, "");
  return !s ? null : s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** The day PubMed added it: "2026/12/20 06:00" in its history. */
function addedOn(x: unknown): string | null {
  for (const h of Array.isArray(x) ? x.map(obj) : []) {
    const m = h.pubstatus === "entrez" && typeof h.date === "string" ? /^(\d{4})\/(\d{2})\/(\d{2})\b/.exec(h.date) : null;
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return null;
}

/** Animals and labs come first: a trial in dogs must never read "Tested in people". */
export function kindOf(title: string, types: readonly string[]): StudyKind | null {
  const has = (...t: string[]) => t.some((x) => types.includes(x));
  if (/\b(?:mouse|mice|murine|rats?|rabbits?|rodents?|pigs?|porcine|ovine|sheep|equine|horses?|bovine|cattle|goats?|hamsters?|canine|dogs?|zebrafish|drosophila|elegans|animal models?)\b/i.test(title) || has("Clinical Trial, Veterinary", "Randomized Controlled Trial, Veterinary", "Observational Study, Veterinary")) return "animals";
  if (/\b(?:in vitro|in silico|cell lines?|organoids?|molecular docking)\b/i.test(title)) return "lab";
  if (/\b(?:study|trial|review|research) protocol\b|\bprotocol (?:for|of) (?:an?|the)\b/i.test(title) || has("Clinical Trial Protocol")) return "plan";
  if (has("Meta-Analysis", "Systematic Review", "Network Meta-Analysis")) return "many";
  if (has("Randomized Controlled Trial", "Controlled Clinical Trial", "Pragmatic Clinical Trial", "Clinical Trial", "Clinical Trial, Phase I", "Clinical Trial, Phase II", "Clinical Trial, Phase III", "Clinical Trial, Phase IV")) return "trial";
  if (has("Case Reports")) return "case";
  return has("Review", "Scoping Review") ? "review" : null;
}

/** ids = the search's own order, newest first. The title is checked again here, whatever the search let through. */
export function shapeStudies(raw: unknown, ids: readonly string[]): HealthStudy[] {
  const result = obj(raw).result;
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new PubMedError("bad_answer");
  return ids.flatMap((id) => {
    const r = obj((result as Record<string, unknown>)[id]);
    const title = r.uid === id ? plainTitle(r.title, 300) : null;
    const types = Array.isArray(r.pubtype) ? r.pubtype.filter((t): t is string => typeof t === "string") : [];
    if (!title || /suicid|self[- ](?:harm|injur)/i.test(title) || types.some((t) => /retract|erratum|preprint|expression of concern/i.test(t))) return [];
    return [{ id, title, journal: plainTitle(r.fulljournalname, 120) ?? plainTitle(r.source, 120), added: addedOn(r.history), kind: kindOf(title, types) }];
  });
}

// ── asking PubMed ─────────────────────────────────────────────────────────────

async function ask(env: Env, what: "esearch" | "esummary", q: Record<string, string>): Promise<unknown> {
  const p = new URLSearchParams({ db: "pubmed", retmode: "json", tool: "wcf-member-app", ...q });
  if (env.PUBMED_CONTACT) p.set("email", env.PUBMED_CONTACT);
  if (env.PUBMED_KEY) p.set("api_key", env.PUBMED_KEY);
  const get = () => fetch(`${EUTILS}/${what}.fcgi?${p}`, {
    headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000),
    // Shared by every copy of the Worker near here, so PubMed is asked rarely.
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 3600, "300-599": 0 } },
  });
  let res = await get();
  // PubMed counts requests by network address, and a Worker shares its address with strangers: "too many" is often not about us.
  for (const ms of BUSY_WAITS) {
    if (res.status !== 429) break;
    await res.body?.cancel();
    await new Promise((r) => setTimeout(r, ms));
    res = await get();
  }
  if (!res.ok) throw new PubMedError(`http_${res.status}`);
  return res.json().catch(() => { throw new PubMedError("bad_answer"); });
}

async function fromPubMed(env: Env, subject: HealthSubject): Promise<HealthStudy[]> {
  const found = obj(obj(await ask(env, "esearch", { term: searchFor(subject), sort: "most recent", retmax: String(PER_SUBJECT) })).esearchresult);
  if (!Array.isArray(found.idlist) || found.ERROR) throw new PubMedError("bad_answer");
  const ids = [...new Set(found.idlist.filter(isPmid))].slice(0, PER_SUBJECT);
  return ids.length ? shapeStudies(await ask(env, "esummary", { id: ids.join(",") }), ids) : [];
}

interface Kept { at: number; studies: HealthStudy[] }
const kept = new Map<HealthSubject, Kept>(), restUntil = new Map<HealthSubject, number>(), asking = new Map<HealthSubject, Promise<HealthStudy[]>>();
/** For tests. */
export const forgetStudies = (): void => [kept, restUntil, asking].forEach((m) => m.clear());

/** A whole class opening the page at once asks PubMed once. */
export async function studiesOn(env: Env, subject: HealthSubject, now = Date.now()): Promise<HealthStudy[]> {
  const have = kept.get(subject);
  if (have && now - have.at < FRESH_MS) return have.studies;
  const old = have && now - have.at < STALE_MS ? have.studies : null;
  if (now < (restUntil.get(subject) ?? 0)) {
    if (old) return old;
    throw new PubMedError("resting");
  }
  let p = asking.get(subject);
  if (!p) {
    p = fromPubMed(env, subject).finally(() => asking.delete(subject));
    asking.set(subject, p);
  }
  try {
    const studies = await p;
    kept.set(subject, { at: now, studies });
    restUntil.delete(subject);
    return studies;
  } catch (e) {
    restUntil.set(subject, now + (e instanceof PubMedError && e.message === "http_429" ? BUSY_REST_MS : REST_MS));
    if (!old) throw e;
    console.error("health_studies_stale", e instanceof PubMedError ? e.message : "error");
    return old;
  }
}

export const healthStudies = new Hono<{ Bindings: Env; Variables: MemberVars }>();
healthStudies.use("*", requireMember, noInput, async (c, next) => {
  if (!healthOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
}, programOnly);

healthStudies.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), subject = b?.subject;
  // Only one of the subjects: anything else (a search, a record, a contact) is refused.
  if (!b || Object.keys(b).length !== 1 || !isHealthSubject(subject)) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json({ subject, studies: SAMPLE[subject] } satisfies HealthStudies);
  const w = await slowDown(c.env, "member-studies", c.get("member").memberId, LOOK_LIMIT);
  if (w) return wait(c, w);
  try {
    return c.json({ subject, studies: await studiesOn(c.env, subject) } satisfies HealthStudies);
  } catch (e) {
    console.error("health_studies_failed", e instanceof PubMedError ? e.message : e instanceof Error ? e.name : "error");
    return c.json({ error: "pubmed_unavailable" }, 502);
  }
});

// ── sample data (DEV_MOCK=1 on localhost only): made-up studies, never PubMed's ──

const sample = (n: number, title: string, added: string, kind: StudyKind | null = null): HealthStudy => ({ id: String(n), title: `Sample: ${title}`, journal: "Sample Journal of Examples", added, kind });
const SAMPLE: Record<HealthSubject, HealthStudy[]> = {
  peptides: [
    sample(1, "a made-up peptide and tendon repair in rats", "2026-12-27", "animals"),
    sample(2, "what is known about made-up peptides, and what isn't", "2026-12-23", "review"),
    sample(3, "how a made-up peptide behaves in a dish of cells", "2026-12-21", "lab"),
    sample(4, "a made-up peptide against a placebo for sore knees", "2026-12-18", "trial"),
    sample(5, "measuring a made-up peptide in blood", "2026-12-15"),
  ],
  regenerative: [sample(6, "a made-up treatment for worn cartilage: study protocol", "2026-12-26", "plan"), sample(7, "one patient's shoulder after a made-up treatment", "2026-12-20", "case")],
  longevity: [sample(8, "walking and healthy aging across forty made-up studies", "2026-12-24", "many")],
  sleep: [],
};
