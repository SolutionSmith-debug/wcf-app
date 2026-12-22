// Dog handlers' uploads: what a handler can send and the shapes the app passes around.
// Shared by the Worker (worker/handler*.ts) and the pages, so both check the same lists.
// No browser or Worker globals here.

export const UPLOAD_KINDS = ["photo", "video", "receipt", "document"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** What a dog expense was for. Kept as separate fields so year-end forms can be built from them later. */
export const RECEIPT_CATEGORIES = ["Food", "Vet care", "Medicine", "Gear", "Grooming", "Training", "Boarding", "Other"] as const;
/** What a dog record is. */
export const DOCUMENT_CATEGORIES = ["Vet visit", "Vaccination record", "Medication or prescription", "License or registration", "Insurance", "Other"] as const;

export const categoriesFor = (kind: UploadKind): readonly string[] =>
  kind === "receipt" ? RECEIPT_CATEGORIES : kind === "document" ? DOCUMENT_CATEGORIES : [];

/** Receipts and dog records go to Salesforce Files, which takes up to this much in one piece. */
export const MAX_DOC_BYTES = 4_500_000;
/** Photos are made smaller in the browser before they are sent, so a real one is far under this. */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
/** Seth, Dec 21 2026: videos up to 500 MB. */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
/** Videos go up in pieces this size (the last one can be smaller). */
export const PART_BYTES = 8 * 1024 * 1024;
export const MAX_PARTS = Math.ceil(MAX_VIDEO_BYTES / PART_BYTES);

export const NOTE_MAX = 500;
export const VENDOR_MAX = 80;
export const NAME_MAX = 120;
/** Biggest single receipt the app takes, in dollars. */
export const AMOUNT_MAX = 100_000;

export const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/heic"] as const;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/heic"] as const;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const;

/** One of the handler's dogs. ref is an opaque handle for this member only, never a Salesforce id. */
export interface HandlerDog { ref: string; name: string }

/**
 * GET /api/member/handler. handler is false for anyone without a pending or active placement.
 * mediaOpen is false while photos and videos can't be taken (storage full or not set up): the page says so up front.
 */
export interface HandlerInfo { handler: boolean; dogs: HandlerDog[]; mediaOpen?: boolean }

/** One thing the handler sent. */
export interface HandlerUpload {
  ref: string;
  kind: UploadKind;
  dog: string | null;
  category: string | null;
  /** The day of the receipt, visit or training. */
  date: string | null;
  /** Dollars, receipts only. */
  amount: number | null;
  vendor: string | null;
  note: string | null;
  fileName: string;
  fileType: string;
  size: number;
  sentAt: string;
  /** Until staff have looked at it. */
  canRemove: boolean;
}

export interface ReceiptTotals {
  /** The calendar year the totals are for (Eastern time). */
  year: number;
  yearTotal: number;
  yearCount: number;
  monthTotal: number;
  byCategory: { category: string; total: number; count: number }[];
  /** Every year with receipts, newest first. */
  years: { year: number; total: number; count: number }[];
}

export interface HandlerUploads { uploads: HandlerUpload[]; totals: ReceiptTotals }

/** Staff view of one upload (GET /api/handler-uploads). */
export interface StaffUpload {
  id: string;
  kind: UploadKind;
  handlerId: string;
  handlerName: string;
  dogName: string | null;
  category: string | null;
  date: string | null;
  amount: number | null;
  vendor: string | null;
  note: string | null;
  fileName: string;
  fileType: string;
  size: number;
  sentAt: string;
  seen: boolean;
  /** Receipt details came from the reader, and whether the handler changed any. */
  autofilled: boolean;
  changed: boolean;
  /** Receipts and records: the File in Salesforce. Photos and videos play in the app. */
  fileUrl: string | null;
}
export interface StaffUploads {
  items: StaffUpload[];
  /** This year's receipts per dog. */
  totals: { dogName: string; handlerName: string; total: number; count: number }[];
  year: number;
  /** Photo and video storage against the free allowance; null while storage isn't set up. */
  storage?: StorageUse | null;
}

/** What the receipt reader found. Anything it couldn't find is left out. */
export interface ReceiptGuess { date?: string; amount?: number; vendor?: string; category?: string }

/** A real calendar day, YYYY-MM-DD. */
export function isDay(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(`${x}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x;
}

/** Dollars with at most two decimal places, from 0 up to AMOUNT_MAX. */
export function isAmount(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= AMOUNT_MAX && Math.abs(Math.round(x * 100) - x * 100) < 1e-6;
}

export const money = (n: number): string => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** App storage for photos and videos against Cloudflare's free allowance (staff page, staff alert email). */
export interface StorageUse {
  /** Bytes in finished files, bytes held for uploads under way, and how many files. */
  storedBytes: number;
  reservedBytes: number;
  files: number;
  /** What Cloudflare stores for free, and where the app stops taking uploads. */
  freeBytes: number;
  stopBytes: number;
  /** This calendar month (UTC, YYYY-MM): storage writes and reads, the free amounts and the app's stop lines. */
  month: string;
  writes: number;
  reads: number;
  freeWrites: number;
  stopWrites: number;
  freeReads: number;
  stopReads: number;
  /** near = past three quarters of the free space (or two thirds of an operations stop line); full = a long video may not fit. */
  level: "ok" | "near" | "full";
}
