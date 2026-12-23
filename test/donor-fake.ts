// What WCF_MemberDonorPages in Salesforce would answer, for the app's tests, with things it should never send.
import { testJpeg } from "./photo-fake";

export const DONOR_PATH = "/services/apexrest/wcfmemberdonor/v1/";
const json = (o: unknown, status = 200) => Response.json(o, { status });

export const DOG = "a0SWK0000000DOG1AA", TABLE = "a0SWK0000000TABLAA", OLD = "a0SWK0000000OLD1AA";
/** A photo and a video of Juniper, and a photo of the one that closed. */
export const SHOT = "a0MWK0000000SHOTAA", CLIP = "a0MWK0000000CLIPAA", OLD_SHOT = "a0MWK0000000OLDSAA";
export const CLIP_KEY = "sponsor/0123abcd-0123-4abc-8def-0123456789ab";
const sfMedia = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "photo", caption: "Out for a walk", on: "2026-12-20", addedBy: "Pat Staff", size: 9, ...over });
export const df = {
  /** What each Contact gave to each listing: { contact: { listing: dollars } }. */
  gave: {} as Record<string, Record<string, number>>,
  /** Answer as if for this Contact instead: a Salesforce mix-up the app must catch. */
  answerAs: null as string | null,
  reports: [] as unknown[],
  /** Monthly gifts: { contact: rows as Salesforce sends them }. */
  monthly: {} as Record<string, unknown[]>,
  calls: [] as { path: string; query: Record<string, string>; method: string }[],
};

export const sfReport = (over: Record<string, unknown> = {}) => ({
  period: "2025", starts: "2025-01-01", ends: "2025-12-31", source: "Made-up return", link: "https://example.org/return",
  id: "a0RWK0000000LEAKAA", approval: "Approved by a staff member", publishedBy: "Pat Staff",
  parts: [
    { part: "Fundraising", amount: 20, text: null, lines: [] },
    { part: "Programs", amount: 70.5, text: "Dogs\r\nand classes", lines: [{ label: "Vet bills", amount: 40.25, vendor: "Dr. Leak" }] },
    { part: "Administration", amount: 9.5, text: null, lines: [] },
  ],
  ...over,
});
/** A listing as Salesforce sends it, plus the dog's match, who gave and staff notes, to prove the app drops them. */
export const sfListing = (id: string, over: Record<string, unknown> = {}) => ({
  id, code: "SP-0001", kind: "Dog", title: "Juniper", story: "Learning.", purpose: "Food and vet care", fallback: "The other dogs", goal: 100, raised: 60, ends: null,
  news: null, newsOn: "2026-12-01", photo: true, dog: { sex: "Female", breed: "German Shepard", born: "2025-10-01", stage: "In Training", name: "K9-LEAK", matchedTo: "Bo Example" },
  event: null, state: "open", mine: 0, stopped: "dog_matched", donors: ["Bo Example"], donorCount: 4, dogId: "a0DWK0000000LEAKAA", openedBy: "Pat Staff", ...over,
});

export function resetDonor(): void {
  df.gave = {};
  df.monthly = {};
  df.answerAs = null;
  df.reports = [sfReport()];
  df.calls = [];
}

export function donorFake(u: URL, init?: RequestInit): Response {
  const path = u.pathname.slice(DONOR_PATH.length), query = Object.fromEntries(u.searchParams), method = init?.method ?? "GET";
  df.calls.push({ path, query, method });
  const contact = query.contact, as = df.answerAs ?? contact, gave = df.gave[contact];
  if (method !== "GET" || !gave) return json({ error: "not_found" }, 404);
  if (path === "funds") return json({ contactId: as, reports: df.reports });
  if (path === "sponsors") {
    return json({ contactId: as, monthly: df.monthly[contact] ?? [], listings: [
      sfListing(DOG, { mine: gave[DOG] ?? 0, media: [sfMedia(CLIP, { kind: "video", key: CLIP_KEY, type: "video/mp4" }), sfMedia(SHOT), sfMedia("x"), sfMedia(SHOT, { caption: null }), sfMedia(CLIP, { kind: "video", key: "handler/other", type: "video/mp4" })] }),
      sfListing(TABLE, { code: "SP-0002", kind: "Event", title: "A table", dog: null, event: { start: "2027-02-01", end: "2027-02-01", signUps: 12 }, photo: false, state: "funded", raised: 100, mine: gave[TABLE] ?? 0 }),
      sfListing(OLD, { code: "SP-0003", title: "Ridge", state: "closed", news: "He finished training.", mine: gave[OLD] ?? 0, media: [sfMedia(OLD_SHOT)] }),
      sfListing("not-an-id", { code: "SP-0004" }), sfListing(DOG, { code: "<b>" }), sfListing(DOG, { state: "draft" }), "x", null,
    ] });
  }
  if (path === "photo") {
    const open = query.listing === DOG || (query.listing === OLD && (gave[OLD] ?? 0) > 0);
    return open ? new Response(testJpeg(480, 480, { exif: "GPS leak" }), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": as } }) : json({ error: "not_found" }, 404);
  }
  if (path === "media") {
    const open = query.media === SHOT || query.media === CLIP || (query.media === OLD_SHOT && (gave[OLD] ?? 0) > 0);
    return open ? new Response(testJpeg(640, 480, { exif: "GPS leak" }), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": as } }) : json({ error: "not_found" }, 404);
  }
  return json({ error: "not_found" }, 404);
}
