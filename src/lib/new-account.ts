// What a new password, and the forms that ask for one, have to have. The page checks before it sends, so every problem shows
// at once beside its box; the Worker checks again and decides (worker/password.ts also asks about leaked passwords).

/** Seth, Dec 29 2026: "minimum 8 characters, not 12. With a required complexity of a number, a capital letter". */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** The same characters can be encoded two ways on different keyboards; NFC makes them match. */
export const normalPassword = (pw: string): string => pw.normalize("NFC");

/** No spaces (Seth, Dec 21 2026), length, a number and a capital letter, and obvious choices. */
export function localProblem(pw: string, email: string): "password_spaces" | "password_short" | "password_long" | "password_number" | "password_capital" | "password_mix" | "password_weak" | null {
  if (/\s/.test(pw)) return "password_spaces";
  const chars = [...normalPassword(pw)];
  if (chars.length < PASSWORD_MIN) return "password_short";
  if (chars.length > PASSWORD_MAX) return "password_long";
  const number = /\p{Nd}/u.test(pw), capital = /\p{Lu}/u.test(pw);
  if (!number || !capital) return number ? "password_capital" : capital ? "password_number" : "password_mix";
  if (new Set(chars).size < 5) return "password_weak";
  const low = pw.toLowerCase();
  const name = email.toLowerCase().split("@")[0];
  if (low.includes(email.toLowerCase()) || (name.length >= 4 && low.replace(name, "").length < 6)) return "password_weak";
  if (/warriors?choice/.test(low) && low.replace(/warriors?choice/, "").length < 6) return "password_weak";
  return null;
}

/** The boxes on the create-account, sign-up and new-password forms, in the order they stand on the page. */
export type Box = "email" | "code" | "first" | "last" | "password" | "again" | "photo" | "accept";
/** What is wrong with each box, as the code the page has words for. */
export type Problems = Partial<Record<Box, string>>;

/** Only the boxes given are checked. `address` is the email address the password is for, when an earlier step asked for it. */
export function boxProblems(v: { email?: string; code?: string; first?: string; last?: string; password: string; again: string; photo?: boolean; accept?: boolean }, address = v.email ?? ""): Problems {
  const p: Problems = {}, email = address.trim();
  if (v.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) p.email = "bad_email";
  if (v.code !== undefined && !/^\d{6}$/.test(v.code.replace(/[\s-]/g, ""))) p.code = "code_missing";
  if (v.first !== undefined && !v.first.trim()) p.first = "first_missing";
  if (v.last !== undefined && !v.last.trim()) p.last = "last_missing";
  // With no address yet there is nothing to compare the password with.
  const bad = v.password ? localProblem(v.password, email || "\n") : "password_missing";
  if (bad) p.password = bad;
  if (!v.again) p.again = "again_missing";
  else if (normalPassword(v.again) !== normalPassword(v.password)) p.again = "password_differs";
  if (v.photo === false) p.photo = "photo_required";
  if (v.accept === false) p.accept = "accept_required";
  return p;
}

const BOX_OF: Record<string, Box> = {
  bad_email: "email", bad_code: "code", code_expired: "code", bad_invite: "code", bad_name: "first", accept_required: "accept",
  photo_required: "photo", bad_file: "photo", too_big: "photo", rejected: "photo", cant_draw: "photo",
};
/** The box an answer from the Worker is about, or null when it isn't about one. */
export const boxOf = (code: string): Box | null =>
  Object.hasOwn(BOX_OF, code) ? BOX_OF[code] : /^password_(spaces|short|long|number|capital|mix|weak|breached)$/.test(code) ? "password" : null;
