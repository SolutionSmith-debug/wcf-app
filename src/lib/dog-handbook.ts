// WCF's Working Canine Nutrition & Feeding Handbook: what the Worker (worker/dog-handbook.ts) gives the page (src/components/DogHandbook.tsx).
// Its text and files are WCF's own, in Salesforce only: never in this repository. No browser or Worker globals here.
import type { Lesson } from "./training-types";

/** Its files: the handbook as a PDF, and the feeding tracker as an Excel workbook. */
export const HANDBOOK_FILES = ["pdf", "xlsx"] as const;
export type HandbookFile = (typeof HANDBOOK_FILES)[number];
export const isHandbookFile = (x: unknown): x is HandbookFile => HANDBOOK_FILES.some((f) => f === x);

/** GET /api/member/handler/handbook and /api/dogs/handbook. book: its parts in order, or null until WCF has loaded it. files: what can be downloaded. */
export interface DogHandbook { book: Lesson | null; files: HandbookFile[] }
