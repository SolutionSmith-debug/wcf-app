import type { Route } from "./router";

/** What the phone reads when someone adds the icon: its name, and the page it opens (public/*.webmanifest). */
export const ICON_FILES = {
  member: { manifest: "/manifest.webmanifest", name: "WCF" },
  staff: { manifest: "/team-room.webmanifest", name: "Team Room" },
} as const;

/** Whose icon a page makes. Pages both sides can read count as the member side: there are far more members than staff. */
export function iconSide(r: Route): keyof typeof ICON_FILES {
  switch (r.name) {
    case "member": case "tag": case "realWcf": return "member";
    case "legal": return r.doc === "privacy" || r.doc === "terms" ? "staff" : "member";
    case "phoneIcon": return r.member ? "member" : "staff";
    default: return "staff";
  }
}

/** Points the page at that side's icon. index.html starts on the member one. */
export function setSideIcon(side: keyof typeof ICON_FILES): void {
  const { manifest, name } = ICON_FILES[side];
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", manifest);
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", name);
}

/** Opened from the icon, in a window of its own. */
export const fromIcon = (): boolean => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
