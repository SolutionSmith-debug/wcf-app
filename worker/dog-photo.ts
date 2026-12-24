// A dog's photo (Seth, Dec 23 2026: "The dogs should have pictures too"): one for each dog, a Salesforce File on the Dog.
//
// The dog's handler adds or changes it on My dog, and staff who look after handlers' uploads do on Handler practice. The
// same steps as a member's photo: the browser frames and redraws it, and the Worker takes the JPEG apart again and keeps
// only the picture (checkPhoto, pictureFrom). Salesforce checks that the dog is placed with that handler, or that the
// staff member can see it.

import type { StaffSession, Env } from "./types";
import { serviceCall } from "./member-data";
import { FILE_TIMEOUT_MS, checkPhoto, pictureFrom, type PhotoNo } from "./photo-data";
import { SalesforceError, apexFile } from "./salesforce";
import { PHOTO_MAX_BYTES } from "../src/lib/photo";

const MEMBER = "/services/apexrest/wcfmemberhandler/v1/dog-photo";
const STAFF = "/services/apexrest/wcfapphandler/v1";

/** Salesforce said no: the dog isn't placed with them, or the file can't be used. */
export class DogPhotoNo extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The JPEG in a request's body, taken apart and cleaned, or why it can't be used. */
export async function sentPhoto(req: Request): Promise<Uint8Array | PhotoNo> {
  if ((req.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase() !== "image/jpeg") return "bad_file";
  const len = Number(req.headers.get("Content-Length"));
  if (Number.isFinite(len) && len > PHOTO_MAX_BYTES) return "too_big";
  return checkPhoto(new Uint8Array(await req.arrayBuffer()));
}

/** Salesforce's answer to a save has to be about this dog (and, for a member, this member). */
async function saved(res: Response, dogId: string, contactId?: string): Promise<void> {
  if (res.status === 400) {
    const why = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    throw new DogPhotoNo(why === "not_your_dog" || why === "bad_file" || why === "too_big" ? why : "rejected");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : res.status === 404 ? "not_found" : "upstream", `dog photo ${res.status}`);
  const o = (await res.json()) as Record<string, unknown>;
  if (o.photo !== true || o.dogId !== dogId || (contactId !== undefined && o.contactId !== contactId)) throw new SalesforceError("upstream", "answer was for a different record");
}

export async function dogPhoto(env: Env, contactId: string, dogId: string, mock: boolean): Promise<Uint8Array | null> {
  if (mock) return mockPhotos.get(dogId) ?? null;
  return notMine(await serviceCall(env, MEMBER, { contact: contactId, dog: dogId }, undefined, FILE_TIMEOUT_MS), contactId);
}
export async function saveDogPhoto(env: Env, contactId: string, dogId: string, jpeg: Uint8Array, mock: boolean): Promise<void> {
  if (mock) return void mockPhotos.set(dogId, jpeg);
  await saved(await serviceCall(env, MEMBER, { contact: contactId, dog: dogId }, { type: "application/octet-stream", data: jpeg }, FILE_TIMEOUT_MS), dogId, contactId);
}
/** A dog that is no longer theirs reads as "no photo". */
const notMine = async (res: Response, contactId: string): Promise<Uint8Array | null> => {
  if (res.status !== 400) return pictureFrom(res, contactId);
  await res.body?.cancel();
  return null;
};

export async function staffDogPhoto(env: Env, s: StaffSession, dogId: string): Promise<Uint8Array | null> {
  try {
    return await pictureFrom(await apexFile(env, s, "GET", "/dog-photo", { dog: dogId }, STAFF), dogId);
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "not_found") return null;
    throw e;
  }
}
export async function saveStaffDogPhoto(env: Env, s: StaffSession, dogId: string, jpeg: Uint8Array): Promise<void> {
  await saved(await apexFile(env, s, "POST", "/dog-photo", { dog: dogId }, STAFF, jpeg), dogId);
}

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const mockPhotos = new Map<string, Uint8Array>();
export const mockHasPhoto = (dogId: string): boolean => mockPhotos.has(dogId);
export const mockDogPhoto = (dogId: string): Uint8Array | null => mockPhotos.get(dogId) ?? null;
export const mockSaveDogPhoto = (dogId: string, jpeg: Uint8Array): void => void mockPhotos.set(dogId, jpeg);
