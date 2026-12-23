// The attendee packet for a board (or committee) review, as a PDF made here in the Worker when the Secretary issues
// the cycle. It holds exactly the current revision of each item; the Worker fingerprints it (SHA-256) and Salesforce
// keeps the file and the fingerprint, so everyone reviews the same frozen text. A later change is a new packet
// version, never an edit of this one. US Letter, the PDF standard Helvetica family, nothing embedded.
//
// Brand: red (#DB0000) only as the bar across the top of the first page; all text is black or grey.

import { H, M, Pages } from "./pdf-pages";
import type { BoardCycle, BoardItem } from "./board-types";

/** "Mon, Jan 11, 2027, 9:00 AM ET": every time in the packet is Eastern, WCF's working day. */
export function etTime(iso: string | null): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
}
const etDate = (ymd: string | null) => (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)
  ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : "Not set");

const RULES = [
  "Review is not authorization. Nothing in this packet is approved by reading it, commenting on it or letting the window close.",
  "Comments and read receipts are not votes. No response is not consent.",
  "A formal action happens only at a verified meeting or by a verified written action under the bylaws. Until then each item is Pending verification.",
  "A material change to an item's wording reopens that item and is sent to everyone on the roster.",
  "Any one director can pull an item from proposed consent.",
  "Conflicts of interest: say only that you have one, through the app or to the Secretary. Details go privately to the Secretary.",
  "This packet is for the people on the roster only. Please do not forward it.",
];

function item(p: Pages, i: BoardItem, kind: BoardCycle["kind"]) {
  p.heading(`${i.code ?? ""} ${i.topic}`.trim(), 13, 18);
  p.field("Section", i.section);
  p.field("Lane", i.lane + (i.pulled ? " (pulled from consent)" : ""));
  p.field("Authority", i.authority === "Committee" && i.committeeName ? `Committee: ${i.committeeName}` : i.authority);
  p.field("Sponsor", i.sponsor);
  p.field("Needed by", i.neededBy ? etDate(i.neededBy) : null);
  p.field("Continues", i.continues);
  p.field("Requested outcome", i.requestedOutcome);
  p.field("Recommendation", i.recommendation);
  p.field("Alternatives", i.alternatives);
  p.field("Impact", i.impact);
  p.field("Evidence", i.evidenceUrl);
  const current = i.revisions.find((v) => v.version === i.revision);
  if (current) {
    p.y -= 4;
    p.para(i.lane === "Decision" || i.lane === "Proposed consent"
      ? `Proposed ${kind === "Committee" ? "committee " : ""}resolution, revision ${current.version}` : `Text, revision ${current.version}`, "F2", 10.5, "#0D0D0D", 0, 2);
    p.para(current.text, "F1", 10.5, "#1A1A1A", 14, 6);
  } else if (i.lane === "Information" || i.lane === "Discussion") {
    p.para("For information and discussion. No action is proposed.", "F3", 10, "#555555", 0, 6);
  }
}

/** The packet as PDF bytes. version: 1 when first issued, then one more for each reissue. */
export function packetPdf(cy: BoardCycle, version: number): Uint8Array {
  const p = new Pages();
  p.redBar();
  const title = cy.kind === "Committee" ? `${cy.committee ?? "Committee"} review packet` : "Board review packet";
  p.y = H - 64;
  p.text(title, "F2", 22, "#0D0D0D", M, p.y);
  p.y -= 20;
  p.text(`Warriors Choice Foundation  \u00B7  Packet ${cy.packetId}  \u00B7  Version ${version}`, "F1", 11, "#333333", M, p.y);
  p.y -= 12;
  p.rule("#333333");
  if (cy.kind === "Committee") {
    p.field("Committee", cy.committee);
    p.field("Acts under", cy.authorityBasis);
    p.para("A committee review never stands in for board approval. A recommendation goes to the board as its own item.", "F3", 10, "#555555", 0, 6);
  }
  p.field("Review opens", etTime(cy.opensAt));
  p.field("Questions due", etTime(cy.questionsDue));
  p.field("Answers by", etTime(cy.answersDue));
  p.field("Review closes", etTime(cy.closesAt));
  p.field("Staff contact", cy.responder);
  if (cy.chairSummary) {
    p.heading("From the Chair", 13, 12);
    p.para(cy.chairSummary);
  }
  p.heading("How this review works", 13, 12);
  for (const r of RULES) p.para(`\u2022  ${r}`, "F1", 10, "#1A1A1A", 10, 2);
  p.heading("Items", 13, 12);
  for (const i of cy.items) p.para(`${i.code ?? ""}  ${i.topic}  (${i.lane})`.trim(), "F1", 10.5, "#1A1A1A", 0, 1);
  for (const i of cy.items) item(p, i, cy.kind);

  return p.finish({
    title: `${title}: ${cy.packetId} version ${version}`, head: [title, `${cy.packetId}  \u00B7  version ${version}`],
    foot: "Review is not authorization. Comments and read receipts are not votes. For the roster only.",
  });
}
