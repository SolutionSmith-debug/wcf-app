// A member's profile photo: what the browser makes and what the Worker takes. Shared by both.
//
// Seth, Dec 23 2026: no new account without a photo. An older account without one keeps working, with a reminder on
// My steps. Staff see it, and so does anyone who sees the member's first name and last initial: their classmates and,
// once both have finished, other graduates (Dec 21 2026).

/** The browser sends a square JPEG this many pixels on a side. */
export const PHOTO_SIDE = 480;
/** The most the Worker takes. A 480-pixel JPEG is usually 30 to 90 KB. */
export const PHOTO_MAX_BYTES = 1_000_000;
/** Smallest and largest picture the Worker takes, in pixels on a side. */
export const PHOTO_MIN_PX = 64;
export const PHOTO_MAX_PX = 2048;

/** Two letters for when there is no photo: "Sam R." -> "SR". */
export function initials(name: string): string {
  const parts = name.replace(/\./g, "").trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}
