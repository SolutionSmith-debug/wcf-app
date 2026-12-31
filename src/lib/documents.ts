// Documents that staff add and change for one dog or for a program (Seth, Dec 31 2026). Each one is a Salesforce File: the app keeps no
// copy, so a file added, renamed, replaced or taken off in either place is the same in the other. Shared by the Worker
// (worker/documents.ts) and the pages. The kinds are the same as in WCF_AppDocuments: a test compares them.

import { DOCUMENT_CATEGORIES, MAX_DOC_BYTES } from "./handler";
import type { TrackKey } from "./tracks";

export const PROGRAM_PLACES = ["resiliency", "k9", "community"] as const;
export type ProgramPlace = (typeof PROGRAM_PLACES)[number];
/** What Documents opens: every dog's documents, then each program's. The dogs' and the service dog program's are two tabs of one page; the others have a page each (menu-parts.ts). */
export const DOC_TABS = ["dogs", ...PROGRAM_PLACES] as const;
export type DocTab = (typeof DOC_TABS)[number];
export const isDocTab = (x: unknown): x is DocTab => (DOC_TABS as readonly unknown[]).includes(x);
export const isProgramPlace = (x: unknown): x is ProgramPlace => (PROGRAM_PLACES as readonly unknown[]).includes(x);
export const DOC_TAB_NAMES: Record<DocTab, string> = { dogs: "Dogs", resiliency: "Resiliency", k9: "Service dog program", community: "Community relations" };

/** The tabs worth offering: a track has its own program, and canine operations the dogs too. Salesforce decides what opens. */
export const docTabsFor = (track: TrackKey | null): DocTab[] => DOC_TABS.filter((t) => !track || t === track || (t === "dogs" && track === "k9"));

/** What a handler can say a paper is, and two that only WCF has. */
export const DOG_KINDS: readonly string[] = [...DOCUMENT_CATEGORIES.filter((k) => k !== "Other"), "Training or certificate", "Breeder or ownership papers", "Other"];
export const PROGRAM_KINDS: readonly string[] = ["Policy or procedure", "Form or template", "Handout or guide", "Teaching material", "Agreement or contract", "Insurance or license", "Report", "Other"];
export const kindsFor = (place: string): readonly string[] => (isProgramPlace(place) ? PROGRAM_KINDS : DOG_KINDS);

export const DOC_NAME_MAX = 255, DOC_NOTE_MAX = 255;
export const MAX_FILE = MAX_DOC_BYTES;
/** What the app takes and opens, by ending. Anything else added in Salesforce is listed, and opens there. */
export const FILE_TYPES = {
  pdf: { mime: "application/pdf", word: "PDF" }, jpg: { mime: "image/jpeg", word: "Photo" }, png: { mime: "image/png", word: "Picture" }, heic: { mime: "image/heic", word: "Photo" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", word: "Word" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", word: "Excel" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", word: "PowerPoint" },
} as const;
export type FileType = keyof typeof FILE_TYPES;
export const isFileType = (x: unknown): x is FileType => typeof x === "string" && Object.hasOwn(FILE_TYPES, x);
/** For the file picker. */
export const DOC_ACCEPT = [...Object.keys(FILE_TYPES).map((k) => `.${k}`), ".jpeg", ".heif", ...Object.values(FILE_TYPES).map((t) => t.mime)].join(",");

export interface DocVersion { version: string; /** The file's ending, such as pdf. */ type: string | null; size: number | null; addedAt: string | null; addedBy: string | null }
export interface StaffDoc extends DocVersion {
  doc: string;
  name: string;
  dogId: string | null;
  dogName: string | null;
  /** The record it hangs on instead of the dog itself, such as a vaccination. It is changed there. */
  under: string | null;
  kind: string | null;
  on: string | null;
  until: string | null;
  note: string | null;
  /** Newest first. */
  earlier: DocVersion[];
  /** What the page was showing: a save says it back, so nobody saves over a change they haven't seen. */
  seen: string;
  offAt: string | null;
  offBy: string | null;
  /** The File in Salesforce. */
  fileUrl: string | null;
}
/** What Salesforce has typed in about a dog. on: given, or the visit. due: due again, or the follow-up. */
export interface DogRecord { id: string; what: string | null; on: string | null; due: string | null }
/** GET /api/documents/<place>: a dog's Id, "dogs" or a program. shots and visits: a dog only, null when this person's access doesn't open them. */
export interface DocList { place: string; mayChange: boolean; documents: StaffDoc[]; off: StaffDoc[]; shots: DogRecord[] | null; visits: DogRecord[] | null }

/** What staff say about a document. */
export interface DocDetails { name: string; kind: string; on: string | null; until: string | null; note: string | null }

/** Whether the app can hand it over itself. */
export const opensHere = (v: DocVersion): boolean => isFileType(v.type === "jpeg" ? "jpg" : v.type) && (v.size ?? 0) <= MAX_FILE;
export const typeWord = (type: string | null): string => { const t = type === "jpeg" ? "jpg" : type; return isFileType(t) ? FILE_TYPES[t].word : type ? type.toUpperCase() : "File"; };
export function sizeWords(bytes: number | null): string | null {
  if (bytes === null) return null;
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
/** Days ahead that a document counts as running out. */
export const SOON_DAYS = 60;
/** "out": its last day has passed. "soon": within SOON_DAYS. */
export function runsOut(until: string | null, today: string): "out" | "soon" | null {
  if (!until) return null;
  const days = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return days < 0 ? "out" : days <= SOON_DAYS ? "soon" : null;
}
/** A name to start from: the file's own, without its ending or the marks between words. */
export const nameFrom = (file: string): string => file.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, DOC_NAME_MAX);
/** One dog's new list put into the list of every dog's. Files on a dog's own records, such as a shot, are on its page only. */
export function withDog(all: DocList, one: DocList, dogName: string | null): DocList {
  const fresh = (rows: StaffDoc[]) => rows.filter((d) => !d.under).map((d) => ({ ...d, dogId: one.place, dogName }));
  // One file can be on two dogs, such as a litter's paper: a change shows on both.
  const now = new Map([...one.documents, ...one.off].map((d) => [d.doc, d]));
  const rest = (rows: StaffDoc[]) => rows.filter((d) => d.dogId !== one.place).map((d) => { const n = now.get(d.doc); return n ? { ...n, dogId: d.dogId, dogName: d.dogName, under: d.under, offAt: d.offAt, offBy: d.offBy } : d; });
  const newest = (a: StaffDoc, b: StaffDoc) => (b.addedAt ?? "").localeCompare(a.addedAt ?? "");
  return { ...all, documents: [...fresh(one.documents), ...rest(all.documents)].sort(newest), off: [...fresh(one.off), ...rest(all.off)].sort(newest) };
}
/** Every word typed has to start a word of the document, its kind, its note or its dog. */
export function matches(d: StaffDoc, typed: string): boolean {
  const words = [d.name, d.kind, d.note, d.dogName, typeWord(d.type)].filter(Boolean).join(" ").toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return typed.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((t) => words.some((w) => w.startsWith(t)));
}
