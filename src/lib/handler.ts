// Dog handlers' uploads: what a handler can send and the shapes the app passes around.
// Shared by the Worker (worker/handler*.ts) and the pages, so both check the same lists.
// No browser or Worker globals here.

export const UPLOAD_KINDS = ["photo", "video", "receipt", "document"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** What a dog expense was for. Kept as separate fields so year-end forms can be built from them later. */
export const RECEIPT_CATEGORIES = ["Food", "Vet care", "Medicine", "Gear", "Grooming", "Training", "Boarding", "Other"] as const;
/** What a dog record is. */
export const DOCUMENT_CATEGORIES = ["Vet visit", "Vaccination record", "Medication or prescription", "License or registration", "Insurance", "Lab result", "DNA report", "Travel form", "Other"] as const;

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
/** Dog records: what is due again, in the handler's words ("Rabies", "County license"). */
export const DUE_FOR_MAX = 80;
/** A next due date can be up to this many years ahead. */
export const DUE_MAX_YEARS = 10;
/** A reminder shows from this many days before a record is due, and stays until a newer record of the same kind replaces it. */
export const REMIND_DAYS = 30;
/** The handler is emailed this many days before a record is due (a negative number is after). Keep in step with WCF_MemberHandler. */
export const EMAIL_DAYS = [30, 7, -1] as const;
export const NAME_MAX = 120;
/** Biggest single receipt the app takes, in dollars. */
export const AMOUNT_MAX = 100_000;

export const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/heic"] as const;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/heic"] as const;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const;

/**
 * How staff are shown a training photo or video they asked for: played, drawn in the page, or handed over as a file.
 * A HEIC photo (kept as it came when the handler's browser couldn't redraw it) is a file: most browsers can't draw one,
 * and the Worker sends it to be downloaded (fileHeaders in worker/media.ts). The page still tries to draw a file, for
 * the browsers that can, and always gives the button to download it.
 */
export type MediaLook = "video" | "picture" | "file";
export const mediaLook = (type: string): MediaLook => (type.startsWith("video/") ? "video" : type === "image/heic" ? "file" : "picture");

/** One of the handler's dogs. ref is an opaque handle for this member only, never a Salesforce id. */
export interface HandlerDog { ref: string; name: string; /** Whether the dog has a photo (GET /api/member/handler/dog/<ref>/photo). */ photo: boolean }

/**
 * GET /api/member/handler. handler is false for anyone without a pending or active placement.
 * approved is true once WCF approved their service dog application: the lessons are open to them, and the pages about one dog say what they wait for.
 * mediaOpen is false while photos and videos can't be taken (storage full or not set up): the page says so up front.
 */
export interface HandlerInfo { handler: boolean; approved?: boolean; dogs: HandlerDog[]; mediaOpen?: boolean; reminders?: DueReminder[]; /** WCF has loaded its nutrition handbook (dog-handbook.ts). */ handbook?: boolean }

/** A dog record that is due again soon (days 0 to 30) or already past due (days below 0). */
export interface DueReminder {
  dog: string;
  /** What is due: the handler's words, or else the kind of record. */
  what: string;
  /** The record it came from: one with the same kind and the same thing due replaces it, so the form starts with these. */
  category: string;
  dueFor: string | null;
  dueOn: string;
  days: number;
}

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
  /** Dog records: when the next one is due, and what is due (both optional). */
  dueOn: string | null;
  dueFor: string | null;
  fileName: string;
  fileType: string;
  size: number;
  sentAt: string;
  /** Until staff have looked at it. */
  canRemove: boolean;
}

/**
 * Which dog a form on My dog is for, kept by its place in the list and its name. The ref alone can't be it: refs are sealed again
 * every time the dogs are read (after each upload), so a picker holding an old ref showed the first dog while the form still sent
 * for the dog picked before, and a handler with two dogs could file a receipt or record under the wrong one.
 */
export interface DogPick { at: number; name: string; ref: string }
export function pickDog(dogs: HandlerDog[], ref: string): DogPick | null {
  const at = dogs.findIndex((d) => d.ref === ref);
  return at < 0 ? null : { at, name: dogs[at].name, ref };
}
/**
 * The ref a form sends, and the value of its "Which dog" picker: the dog picked, as the list has it now. That is the dog in the
 * same place if its name still fits, else the one with that name. Nothing picked yet is the first dog. A dog that is no longer in
 * the list keeps its old ref, so Salesforce is asked about that dog and says no: it is never swapped for another.
 */
export function pickedRef(dogs: HandlerDog[], pick: DogPick | null): string {
  if (!pick) return dogs[0]?.ref ?? "";
  const dog = dogs[pick.at]?.name === pick.name ? dogs[pick.at] : dogs.find((d) => d.name === pick.name);
  return dog?.ref ?? pick.ref;
}

export const DOG_NAME_MAX = 40;
/**
 * A dog's name as its handler typed it, tidied, or null. It needs a letter, stays on one line, and never reads as a web address,
 * because it can show on the dog's emergency page. WCF_MemberHandler.dogName has the same rule.
 */
export function dogNameFrom(x: unknown): string | null {
  if (typeof x !== "string" || x.length > 200) return null;
  const t = x.normalize("NFC").trim().replace(/ +/g, " ");
  return t.length <= DOG_NAME_MAX && /^[\p{L}\p{M}\p{N} '’.,&()"-]+$/u.test(t) && /\p{L}/u.test(t) && !/\.\p{L}{2}/u.test(t) ? t : null;
}
/** The handler's dogs and reminders with one dog's new name. Its ref stays, so a form open for it keeps its dog. */
export function renamed(info: HandlerInfo, ref: string, name: string): HandlerInfo {
  const was = info.dogs.find((d) => d.ref === ref)?.name;
  return { ...info, dogs: info.dogs.map((d) => (d.ref === ref ? { ...d, name } : d)), ...(info.reminders ? { reminders: info.reminders.map((r) => (r.dog === was ? { ...r, dog: name } : r)) } : {}) };
}

/**
 * What names each row of "What you've sent" on My dog: the same every time the list is read. The ref can't be it. It is sealed
 * again on each read, and a row whose name changes starts over, so an open "Fix details" form closed and lost what was typed
 * whenever the list was read again (a video that finished sending, another row saved). The name is everything the row shows,
 * so two rows can only share one, and be told apart by their place, when nothing sets them apart on the page either.
 */
export function uploadKeys(items: Omit<HandlerUpload, "ref" | "canRemove">[]): string[] {
  const had = new Map<string, number>();
  return items.map((u) => {
    const k = JSON.stringify([u.sentAt, u.kind, u.size, u.fileName, u.fileType, u.dog, u.date, u.category, u.amount, u.vendor, u.note, u.dueOn, u.dueFor]);
    const n = had.get(k) ?? 0;
    had.set(k, n + 1);
    return n ? `${k}${n}` : k;
  });
}

export interface ReceiptTotals {
  /** The calendar year the totals are for (Eastern time). */
  year: number;
  yearTotal: number;
  yearCount: number;
  monthTotal: number;
  byCategory: { category: string; total: number; count: number }[];
  /** Every year with receipts, newest first. */
  years: YearOfReceipts[];
}
/** quarters: January to March first, always four. */
export interface YearOfReceipts { year: number; total: number; count: number; quarters: { total: number; count: number }[] }

/** One receipt on the expense report. */
export interface Expense { date: string; vendor: string | null; category: string; note: string | null; dog: string | null; amount: number }

/** The days an expense report covers: a calendar year ("2026") or a quarter of one ("2026-q3"). */
export interface ExpensePeriod { key: string; year: number; quarter: number | null; from: string; to: string }
export const QUARTERS = ["January to March", "April to June", "July to September", "October to December"] as const;

export function expensePeriod(key: string): ExpensePeriod | null {
  const m = /^(20\d{2})(?:-q([1-4]))?$/.exec(key);
  if (!m) return null;
  const quarter = m[2] ? Number(m[2]) : null, last = quarter ? quarter * 3 : 12;
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    key, year: Number(m[1]), quarter, from: `${m[1]}-${two(quarter ? last - 2 : 1)}-01`,
    to: `${m[1]}-${two(last)}-${new Date(Date.UTC(Number(m[1]), last, 0)).getUTCDate()}`,
  };
}
export const expenseFile = (key: string): string => `WCF-Service-Dog-Expenses-${key.toUpperCase()}.pdf`;

/** missing: how many more they sent than are in uploads, which is the newest only. 0 when the list is whole. */
export interface HandlerUploads { uploads: HandlerUpload[]; missing: number; totals: ReceiptTotals }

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
  dueOn: string | null;
  dueFor: string | null;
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
/** Which uploads staff look at: not seen yet, the newest, or photos and videos with the largest first (to make room). */
export type UploadsShow = "new" | "all" | "media";
export interface StaffUploads {
  items: StaffUpload[];
  /** How many more Salesforce has than are in items, which is the newest only. 0 when the list is whole. */
  missing: number;
  /** This year's receipts per dog. */
  totals: { dogName: string; handlerName: string; total: number; count: number }[];
  year: number;
  /** Photo and video storage against the free allowance; null while storage isn't set up. */
  storage?: StorageUse | null;
}

/** Staff: a dog record of a handler with an open placement that is coming due or past due (GET /api/handler-uploads/due). */
export interface StaffDueItem {
  handlerId: string;
  handlerName: string;
  dogName: string;
  what: string;
  /** The date on the record itself. */
  date: string | null;
  dueOn: string;
  days: number;
  /** The record's File in Salesforce. */
  fileUrl: string | null;
}
export interface StaffDue { items: StaffDueItem[]; remindDays: number }

/** What the receipt reader found. Anything it couldn't find is left out. */
export interface ReceiptGuess { date?: string; amount?: number; vendor?: string; category?: string }

/** A real calendar day, YYYY-MM-DD. */
export function isDay(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(`${x}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x;
}

/** Whole days from one calendar day to another (negative when "to" is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/** The same day a number of whole years later (Feb 29 becomes Feb 28). */
export function addYears(day: string, years: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${String(y + years).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** One dog record as the reminders see it. dogKey tells one handler's dog from another (never shown). */
export interface DueRecord { dogKey: string; category: string | null; date: string | null; dueOn: string | null; dueFor: string | null; sentAt: string }

/** Records of one dog, of the same kind, saying the same thing is due, replace each other. */
const dueGroup = (r: DueRecord) => `${r.dogKey}\u0000${(r.category ?? "").toLowerCase()}\u0000${(r.dueFor ?? "").trim().replace(/\s+/g, " ").toLowerCase()}`;
const newer = (a: DueRecord, b: DueRecord) => (a.date ?? "") > (b.date ?? "") || ((a.date ?? "") === (b.date ?? "") && a.sentAt > b.sentAt);

/**
 * The dog records to remind about on this day: in each group the newest record counts (a newer one without a due date
 * ends the reminder), and it shows from REMIND_DAYS before its due date until it is replaced. Soonest first.
 */
export function dueReminders<T extends DueRecord>(records: T[], today: string, within = REMIND_DAYS): (T & { dueOn: string; days: number })[] {
  const latest = new Map<string, T>();
  for (const r of records) {
    const k = dueGroup(r), had = latest.get(k);
    if (!had || newer(r, had)) latest.set(k, r);
  }
  const out: (T & { dueOn: string; days: number })[] = [];
  for (const r of latest.values()) {
    if (!r.dueOn || !isDay(r.dueOn)) continue;
    const days = daysBetween(today, r.dueOn);
    if (days <= within) out.push({ ...r, dueOn: r.dueOn, days });
  }
  return out.sort((a, b) => a.days - b.days || a.dogKey.localeCompare(b.dogKey));
}

/** What a reminder calls the record: the handler's words, or else the kind of record. */
export const dueWhat = (r: { dueFor: string | null; category: string | null }): string => r.dueFor?.trim() || r.category || "Dog record";

/** The button beside a reminder: "Add the new county license record". Only a plain first word loses its capital, never "DHPP". */
export function newRecordLabel(what: string): string {
  const name = /^[A-Z][a-z]/.test(what) ? what[0].toLowerCase() + what.slice(1) : what;
  return `Add the new ${name}${/\brecord$/i.test(name) ? "" : " record"}`;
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
