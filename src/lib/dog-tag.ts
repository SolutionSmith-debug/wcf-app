// A dog's emergency page: what opens when someone scans the code on the dog's vest patch (Seth and A.J., Dec 24 2026).
// Shared by the Worker (worker/dog-tag*.ts), the handler's page and the page a stranger sees. No browser or Worker globals.
//
// Anyone who scans the patch can read the page, so the handler picks each part and nothing is ticked for them. shownTag()
// makes the handler's preview; Salesforce decides again what leaves (WCF_MemberDogTag.shown), and a test compares the two.

import { OWN_BLOCKS, ownShown, type OwnAnswers } from "./about-you";

/** What a handler can show, in the order the page shows it. The same list as PARTS in WCF_MemberDogTag. */
export const TAG_PARTS = [
  { key: "name", label: "Your dog’s name", hint: null },
  { key: "photo", label: "Your dog’s photo", hint: "The one on My dog. Use one with no people, house number or street sign in it." },
  { key: "care", label: "What to do with your dog", hint: null },
  { key: "health", label: "Your dog’s allergies and medicine", hint: null },
  { key: "kin", label: "Who to call", hint: "Their name, how you know them and their phone number." },
  { key: "vet", label: "Your dog’s vet", hint: null },
  { key: "person", label: "Your full name", hint: null },
  ...OWN_BLOCKS.map(({ key, label, hint }) => ({ key, label, hint })),
] as const;
export type TagPart = (typeof TAG_PARTS)[number]["key"];
export const isTagPart = (x: unknown): x is TagPart => TAG_PARTS.some((p) => p.key === x);

export const CARE_MAX = 1000, HEALTH_MAX = 500, KIN_NAME_MAX = 80, RELATION_MAX = 40, VET_MAX = 80, INSURER_MAX = 80, POLICY_MAX = 60;

/** What the handler types. Blank = null. */
export interface TagText {
  care: string | null; health: string | null; kinName: string | null; kinRelation: string | null; kinPhone: string | null; vetName: string | null; vetPhone: string | null;
}
export const NO_TEXT: TagText = { care: null, health: null, kinName: null, kinRelation: null, kinPhone: null, vetName: null, vetPhone: null };
export const TAG_LIMITS: Record<keyof TagText, number> = { care: CARE_MAX, health: HEALTH_MAX, kinName: KIN_NAME_MAX, kinRelation: RELATION_MAX, kinPhone: 30, vetName: VET_MAX, vetPhone: 30 };

export interface TagPage extends TagText {
  /** What they typed about themselves (src/lib/about-you.ts). */
  own: OwnAnswers;
  up: boolean;
  /** The code in the patch's address. Null until the page is first turned on. */
  code: string | null;
  madeOn: string | null;
  shows: TagPart[];
  /** Which version of the words the handler agreed to. */
  agreed: string | null;
  /** How often this patch was opened, and when last. */
  times: number;
  last: string | null;
}
/** Never on the page. */
export interface DogInsurance { insurer: string | null; policy: string | null; phone: string | null; ends: string | null }
export interface TagDog { ref: string; name: string; photo: boolean; page: TagPage | null; insurance: DogInsurance | null }
/** GET /api/member/dog-emergency, and the answer to every change. */
export interface MemberTags { fullName: string | null; dogs: TagDog[] }

/** What a stranger gets: POST /api/tag/open. */
export interface ShownTag {
  dogName: string | null; photo: boolean; care: string | null; health: string | null;
  kin: { name: string | null; relation: string | null; phone: string } | null;
  vet: { name: string | null; phone: string | null } | null;
  /** The handler's full name, and what they chose to say about their own health. */
  person: string | null; own: OwnAnswers;
}

export function shownTag(shows: readonly TagPart[], t: TagText & { own: OwnAnswers }, dog: { name: string; photo: boolean }, fullName: string | null): ShownTag {
  const on = (p: TagPart) => shows.includes(p);
  return {
    dogName: on("name") ? dog.name : null,
    photo: on("photo") && dog.photo,
    care: on("care") ? t.care : null,
    health: on("health") ? t.health : null,
    kin: on("kin") && t.kinPhone ? { name: t.kinName, relation: t.kinRelation, phone: t.kinPhone } : null,
    vet: on("vet") && (t.vetName || t.vetPhone) ? { name: t.vetName, phone: t.vetPhone } : null,
    person: on("person") ? fullName : null,
    own: ownShown(shows, t.own),
  };
}
/** A page has to say what to do with the dog, who to call, or something about the handler's health. A year of birth alone doesn't help. */
export const isUseful = (s: ShownTag): boolean => s.care !== null || s.kin !== null || Object.keys(s.own).some((k) => k !== "born");

/** 16 characters without the ones that look alike (no 0, 1, i or l). */
export const TAG_CODE = /^[2-9a-hj-km-z]{16}$/;
/** The code comes after the #, so it never reaches a server log or another website. */
export const tagUrl = (origin: string, code: string): string => `${origin}/tag#${code}`;

export const isPhone = (s: string): boolean => /^\+?[0-9() .x-]{7,29}$/.test(s) && s.replace(/\D/g, "").length >= 7;
/** A number to dial. An extension is left for the person to press. */
export const telHref = (s: string): string => `tel:${s.split("x")[0].replace(/[^0-9+]/g, "")}`;

/** What a handler agrees to each time they put the page up. New words are a new version, and Salesforce keeps which one. */
export const TAG_TERMS = {
  version: "2026-12-25",
  points: [
    "Anyone who scans the patch, or gets its address, can read this page and keep a copy. WCF can’t see who.",
    "The page is on WCF’s website, so it may tell people you’re a veteran or that you have a disability.",
    "My name and the health details I tick are public too. An employer, a landlord or a stranger could read them, and a copy can’t be taken back.",
    "Everyone named on it said I can share their name and number.",
    "If I lose the patch, I’ll come back here and press “I lost the patch”.",
  ],
} as const;
