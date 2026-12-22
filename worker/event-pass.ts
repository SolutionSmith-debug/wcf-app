// Volunteer passes: the QR code a person shows at a WCF event so staff can check them in by scanning it.
//
// A pass is "WCFP1." + the person's Contact Id sealed with the app's AES-GCM key, so it shows no Id, can't be
// made up or changed, and can't stand in for any other sealed value (the label inside is checked). Scanning
// needs a signed-in staff member, and Salesforce still decides whether that staff member may check the person in.

import { open, seal } from "./crypto";

export const PASS_PREFIX = "WCFP1.";
const LABEL = "vpass1|";
const CONTACT = /^(003[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?|003SAMPLE[0-9]{7})$/;
/** Longer than any real pass, short enough to refuse junk before decrypting. */
export const MAX_PASS = 200;

export async function makePass(keyB64: string, contactId: string): Promise<string> {
  if (!CONTACT.test(contactId)) throw new Error("not a contact id");
  return PASS_PREFIX + (await seal(keyB64, LABEL + contactId));
}

/** The Contact Id in a pass, or null for anything that isn't one of ours. */
export async function readPass(keyB64: string, code: unknown): Promise<string | null> {
  if (typeof code !== "string" || code.length > MAX_PASS || !code.startsWith(PASS_PREFIX)) return null;
  const body = code.slice(PASS_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{20,}$/.test(body)) return null;
  try {
    const plain = await open(keyB64, body);
    if (!plain.startsWith(LABEL)) return null;
    const id = plain.slice(LABEL.length);
    return CONTACT.test(id) ? id : null;
  } catch {
    return null;
  }
}
