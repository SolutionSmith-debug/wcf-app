/**
 * Whether someone's words hold a web address other than WCF's own site, so the page can put a caution under them. The app never
 * makes an address in someone's words clickable; this is for the person who would type or paste it. It says nothing about the writer
 * and holds nothing back. An address that only looks like WCF's ("warriorschoice.org.example.com") counts.
 */
const OWN = new Set(["warriorschoice.org", "www.warriorschoice.org"]);
/** Endings people really use in a link. Without a list, "9.Then" and "form.pdf" would count. A name with a path or "www." counts whatever its ending. */
const ENDINGS = "com|org|net|edu|gov|mil|info|biz|co|us|io|me|app|dev|ai|ly|gl|gd|cc|tv|link|click|site|online|shop|store|xyz|top|live|page|icu|vip|club|support|help|cam|ru|cn|uk|ca|eu|de|in";
const LABEL = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]{0,61}[\\p{L}\\p{N}])?";
const ADDRESS = new RegExp(
  `(?<![\\p{L}\\p{N}@._-])(?:(?:https?|hxxps?)://([^\\s/?#]+)|(www\\.[^\\s/?#]+)|((?:${LABEL}\\.)+(?:${ENDINGS}))(?![\\p{L}\\p{N}@-]|\\.[\\p{L}\\p{N}])|((?:${LABEL}\\.)+\\p{L}{2,24})(?=/[\\p{L}\\p{N}]))`, "giu");

export function hasOtherSite(text: string | null | undefined): boolean {
  for (const m of (text ?? "").matchAll(ADDRESS)) {
    const host = (m[1] ?? m[2] ?? m[3] ?? m[4]).toLowerCase().replace(/[.,;:!?)\]}'"’”]+$/, "");
    if (!OWN.has(host)) return true;
  }
  return false;
}
