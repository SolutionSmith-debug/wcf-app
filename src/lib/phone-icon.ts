/**
 * WCF's icon on a phone's home screen (Seth, Dec 29 2026: "instructions in the app on how to create a icon and the web app from the
 * website for iPhones and Androids"). One page for members and one for staff, because the icon opens the side it was made on.
 */
export type Phone = "iphone" | "android";
export const PHONE_ICON = { label: "Put WCF on your phone", member: "/member/add-to-phone", staff: "/add-to-phone" };

/** The phone someone is holding, as a first guess: the page has both. null = a computer, or no way to tell. */
export function phoneOf(ua: string, touchPoints = 0): Phone | null {
  if (/Android/i.test(ua)) return "android";
  // An iPad says it is a Mac, but no Mac has a touch screen.
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1) ? "iphone" : null;
}
