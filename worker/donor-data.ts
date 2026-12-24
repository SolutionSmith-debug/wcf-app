// What donors read about WCF's money and what they can sponsor, taken from Salesforce field by field. Used by the donor
// side (member-donor.ts, Apex WCF_MemberDonorPages) and by the staff page that keeps it (donor-pages.ts, Apex
// WCF_AppDonorPages), so both read a report and a listing the same way (WCF_DonorPages.reportView and listingView).
//
// Paying stays on WCF's own donation form (warriorschoice.tfaforms.net). The app only builds the link: the form's address
// from this Worker's settings, plus the listing's code. Nothing about the donor goes in the link.

import { SalesforceError } from "./salesforce";
import type { Env } from "./types";
import {
  CARE_STAGES, FUND_MAX, KINDS, LISTING_MAX, MEDIA_MAX, PARTS, cents, isDay, isLink, oneLine, prose, restOf,
  type DogCareStage, type FundPart, type FundReport, type Kind, type ListingWords, type MediaWords, type SponsorDog,
} from "../src/lib/donor-pages";

export const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
export const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
export const line = (x: unknown, max: number): string | null => (typeof x === "string" ? oneLine(x).slice(0, max) || null : null);
export const text = (x: unknown, max: number): string | null => (typeof x === "string" ? prose(x).slice(0, max) || null : null);
export const money = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1e9 ? cents(x) : null);
export const day = (x: unknown): string | null => (isDay(x) ? x : null);

// ── where the money goes ─────────────────────────────────────────────────────

/** One report, or null when any of its figures can't be read: half a picture of the money is worse than none. */
export function shapeReport(o: Record<string, unknown>): FundReport | null {
  const period = line(o.period, FUND_MAX.period), source = line(o.source, FUND_MAX.source);
  const raw = list(o.parts, 10);
  const parts = PARTS.flatMap((part): FundPart[] => {
    const p = raw.find((x) => x.part === part), amount = money(p?.amount);
    if (!p || amount === null) return [];
    const lines = list(p.lines, 50).flatMap((l) => {
      const label = line(l.label, FUND_MAX.label), a = money(l.amount);
      return label && a !== null ? [{ label, amount: a }] : [];
    });
    return [{ part, amount, text: text(p.text, FUND_MAX.text), lines }];
  });
  if (!period || !source || parts.length !== PARTS.length || parts.some((p) => restOf(p) < 0)) return null;
  const link = typeof o.link === "string" && isLink(o.link) ? o.link : null;
  return { period, starts: day(o.starts), ends: day(o.ends), source, link, parts };
}

// ── sponsorships ─────────────────────────────────────────────────────────────

/** Salesforce's breed list as people read it. "Other" and "Unknown" say nothing, so they are left out. */
function breed(x: unknown): string | null {
  const b = line(x, 60);
  if (!b || /^(other|unknown)$/i.test(b)) return null;
  return b.replace(/\bShepard\b/g, "Shepherd");
}
function shapeDog(x: unknown): SponsorDog | null {
  if (!x) return null;
  const o = obj(x);
  return {
    sex: o.sex === "Male" || o.sex === "Female" ? o.sex : null, breed: breed(o.breed), born: day(o.born),
    stage: typeof o.stage === "string" && Object.hasOwn(CARE_STAGES, o.stage) ? (o.stage as DogCareStage) : null,
  };
}

export const CODE = /^SP-\d{4,8}$/;
/** A photo or video on a listing, or null when it can't be shown. The caller adds its id or ref. */
export function shapeMedia(o: Record<string, unknown>): MediaWords | null {
  const caption = line(o.caption, MEDIA_MAX.caption);
  return (o.kind === "photo" || o.kind === "video") && caption ? { kind: o.kind, caption, on: day(o.on) } : null;
}
const VIDEO_KEY = /^sponsor\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Where a sponsorship's video is kept. It says nothing about what it shows. */
export const newVideoKey = (): string => `sponsor/${crypto.randomUUID()}`;
export const isVideoKey = (x: unknown): x is string => typeof x === "string" && VIDEO_KEY.test(x);
export const isVideoType = (x: unknown): x is string => x === "video/mp4" || x === "video/quicktime";

/** What anyone may read of a listing, or null when it can't be shown. */
export function shapeWords(o: Record<string, unknown>): ListingWords | null {
  const kind = KINDS.find((k) => k === o.kind), title = line(o.title, LISTING_MAX.title);
  if (typeof o.code !== "string" || !CODE.test(o.code) || !kind || !title) return null;
  const e = o.event ? obj(o.event) : null, news = text(o.news, LISTING_MAX.news);
  return {
    code: o.code, kind, title, story: text(o.story, LISTING_MAX.story), purpose: line(o.purpose, LISTING_MAX.purpose), fallback: line(o.fallback, LISTING_MAX.fallback),
    goal: money(o.goal), raised: money(o.raised) ?? 0, ends: day(o.ends), news, newsOn: news ? day(o.newsOn) : null, photo: o.photo === true,
    dog: kind === "Dog" ? shapeDog(o.dog) : null, event: kind === "Event" && e ? { start: day(e.start), end: day(e.end) } : null,
  };
}

// ── WCF's donation form ──────────────────────────────────────────────────────

/** The form's address, ending in the hidden field that takes the listing's code: "https://warriorschoice.tfaforms.net/f/donate?tfa_1=". */
const FORM = /^https:\/\/warriorschoice\.tfaforms\.net\/(f\/)?[A-Za-z0-9_-]+\?tfa_\d+=$/;

function formFor(env: Env, kind: Kind): string | null {
  const f = kind === "Dog" ? env.SPONSOR_FORM_DOG : env.SPONSOR_FORM_OTHER;
  return f && FORM.test(f) ? f : null;
}
export const formsReady = (env: Env): { dog: boolean; other: boolean } => ({ dog: formFor(env, "Dog") !== null, other: formFor(env, "Item") !== null });
/** Where a donor gives to this listing, or null while WCF's form can't take it. The code is all that goes along. */
export function giveLink(env: Env, kind: Kind, code: string): string | null {
  const f = formFor(env, kind);
  return f && CODE.test(code) ? f + code : null;
}

/** A Salesforce answer that can't be used. */
export const unreadable = (what: string): SalesforceError => new SalesforceError("upstream", `${what} could not be shown`);
