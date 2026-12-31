// A board meeting's agenda and its minutes as PDFs, in the order of WCF's own quarterly template (Dec 2026). Made in the Worker when asked
// for and never kept. The minutes are what the meeting page holds: who was there, what was written down, each motion in its exact words
// with the count, and who does what. Nothing is filled in that nobody recorded: a gap says so. US Letter, nothing embedded.
//
// Brand: red (#DB0000) only as the bar across the top of the first page; all text is black or grey.

import { agendaTimes, minutesWords, seatName, type MeetingFull, type Motion, type Seat } from "../src/lib/board-meetings";
import { etTime } from "./board-pdf";
import { H, M, Pages, W } from "./pdf-pages";

const GREY = "#555555", INK = "#1A1A1A";
const clock = (iso: string | null): string => (iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET" : "Not recorded");
const longDay = (ymd: string | null): string => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : "Not recorded");
const withOffice = (s: Seat): string => [s.name, s.office && s.office !== "None" ? s.office : s.voting ? "Director" : s.type ?? ""].filter(Boolean).join(", ");
const gap = "Not recorded";

/** The answer that hands someone the file. */
export const pdfFile = (bytes: Uint8Array, name: string): Response =>
  new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "")}"`, "Content-Length": String(bytes.length), "Cache-Control": "no-store" } });

function top(p: Pages, title: string, m: MeetingFull) {
  p.redBar();
  p.y = H - 64;
  p.text(title, "F2", 22, "#0D0D0D", M, p.y);
  p.y -= 20;
  p.text(`Warriors Choice Foundation  \u00B7  ${m.kind} meeting  \u00B7  ${m.ref}`, "F1", 11, "#333333", M, p.y);
  p.y -= 12;
  p.rule("#333333");
}

export function agendaPdf(m: MeetingFull): Uint8Array {
  const p = new Pages(), { total, starts } = agendaTimes(m.agenda, m.startsAt);
  top(p, "Board meeting agenda", m);
  p.field("Meeting", m.title);
  p.field("Date and time", etTime(m.startsAt));
  p.field("Location", m.place);
  p.field("Zoom", m.zoomLink ? `${m.zoomLink}${m.zoomPass ? `  Passcode ${m.zoomPass}` : ""}` : null);
  p.field("Presiding officer", m.presidingId ? seatName(m.seats, m.presidingId) : null);
  p.field("Recording secretary", m.recorder);
  if (total) p.field("Planned length", `${total} minutes`);
  m.agenda.forEach((a, k) => {
    p.heading(`${String(k + 1).padStart(2, "0")}  ${a.title}`, 13, 14);
    const facts = [starts[k] && total ? clock(starts[k]) : "", a.minutes ? `${a.minutes} minutes` : "", a.who ?? ""].filter(Boolean).join("  \u00B7  ");
    if (facts) p.para(facts, "F1", 10, GREY, 0, 3);
    if (a.about) p.para(a.about, "F1", 10.5, INK, 0, 4);
  });
  if (m.items.length) {
    p.heading("Items for this meeting", 13, 14);
    for (const i of m.items) p.para(`\u2022  ${[i.code, i.topic].filter(Boolean).join("  ")}${i.lane ? ` (${i.lane})` : ""}`, "F1", 10.5, INK, 0, 2);
  }
  const ready = m.motions.filter((x) => x.state !== "Withdrawn");
  if (ready.length) {
    p.heading("Motions, in their exact words", 13, 14);
    for (const x of ready) { p.para(x.ref, "F2", 10.5, INK, 0, 2); p.para(x.wording, "F1", 10.5, INK, 14, 6); }
  }
  return p.finish({ title: `Board meeting agenda ${m.ref}`, head: ["Board meeting agenda", m.ref], foot: "Reading this is not a vote. For the board only." });
}

function voted(p: Pages, x: Motion, seats: Seat[]) {
  p.para(`${x.ref}: ${x.state === "Closed" ? x.result ?? "Closed" : x.state === "Withdrawn" ? "Withdrawn, no result" : "Not voted on"}`, "F2", 11, INK, 0, 3);
  p.para(x.wording, "F1", 10.5, INK, 14, 4);
  p.field("Moved by", x.movedById ? seatName(seats, x.movedById) : gap);
  p.field("Seconded by", x.secondedById ? seatName(seats, x.secondedById) : gap);
  if (x.state !== "Closed") { p.y -= 6; return; }
  const who = (v: string) => x.votes.filter((y) => y.vote === v).map((y) => seatName(seats, y.seatId) + (y.bySecretary ? " (spoken, typed in by the Secretary)" : "")).join(", ");
  p.field("For", `${x.for}${x.for ? `: ${who("For")}` : ""}`);
  p.field("Against", `${x.against}${x.against ? `: ${who("Against")}` : ""}`);
  p.field("Abstained", `${x.abstained}${x.abstained ? `: ${who("Abstain")}` : ""}`);
  p.field("Recused", `${x.recused}${x.recused ? `: ${who("Recused")}` : ""}`);
  p.field("Counted", `${x.present} voting directors present, ${x.needed} votes needed${x.neededWhy ? ` (${x.neededWhy})` : ""}. Closed ${clock(x.closedAt)}.`);
  p.y -= 6;
}

export function minutesPdf(m: MeetingFull): Uint8Array {
  const p = new Pages(), done = m.minutesStatus === "Approved" || m.minutesStatus === "Filed", bySeat = new Map(m.seats.map((s) => [s.id, s]));
  top(p, "Board meeting minutes", m);
  p.para(done ? `Approved on ${longDay(m.minutesApprovedOn)}. ${m.minutesBasis ?? ""}`.trim() : `Draft${m.minutesVersion ? `, version ${m.minutesVersion}` : ""}. Not approved: nothing here is final until the board approves these minutes.`, "F2", 10.5, INK, 0, 6);
  p.field("Meeting", m.title);
  p.field("Date", etTime(m.startsAt));
  p.field("Location or method", [m.place, m.zoom ? "Zoom" : ""].filter((x, k, all) => x && all.indexOf(x) === k).join(", ") || gap);
  p.field("Called to order", clock(m.openedAt));
  p.field("Presiding officer", m.presidingId ? seatName(m.seats, m.presidingId) : gap);
  p.field("Recording secretary", m.recorder ?? gap);

  p.heading("Who was there", 13, 14);
  const here = (state: string, voting: boolean) => m.attendance.flatMap((a) => { const s = bySeat.get(a.seatId); return s && a.state === state && s.voting === voting ? [`${withOffice(s)}${a.how ? ` (${a.how})` : ""}`] : []; });
  p.field("Directors present", here("Present", true).join("; ") || gap);
  p.field("Left early", [...here("Left", true), ...here("Left", false)].join("; ") || null);
  p.field("Directors absent", [...here("Absent", true), ...m.seats.filter((s) => s.active && s.voting && !m.attendance.some((a) => a.seatId === s.id && a.state)).map((s) => `${withOffice(s)} (not marked)`)].join("; ") || "None");
  p.field("Others from the board", here("Present", false).join("; ") || null);
  p.field("Guests", m.guests);
  p.field("Notice", m.noticeOn || m.noticeHow ? [m.noticeOn ? longDay(m.noticeOn) : "", m.noticeHow ?? ""].filter(Boolean).join(", ") : gap);
  p.field("Notice record", m.noticeRecord);
  // Someone who left had been there: a quorum is counted on who was marked present at all.
  const came = m.attendance.filter((a) => (a.state === "Present" || a.state === "Left") && bySeat.get(a.seatId)?.voting).length;
  p.field("Quorum", `${came >= m.quorumNeeded ? "Met" : "Not met"}: ${came} of ${m.inOffice} voting directors in office came, ${m.quorumNeeded} needed${m.quorumBasis ? ` (${m.quorumBasis})` : " (a majority of the directors in office)"}`);

  m.agenda.forEach((a, k) => {
    p.heading(`${String(k + 1).padStart(2, "0")}  ${a.title}`, 13, 14);
    if (a.who) p.para(a.who, "F1", 10, GREY, 0, 3);
    p.para(a.notes ?? "Nothing was written down for this part.", a.notes ? "F1" : "F3", 10.5, a.notes ? INK : GREY, 0, 4);
  });

  p.heading("Motions and votes", 13, 14);
  const motions = m.motions.filter((x) => x.state !== "Draft");
  if (!motions.length) p.para("No motion was voted on.", "F3", 10.5, GREY);
  for (const x of motions) voted(p, x, m.seats);

  p.heading("Action items", 13, 14);
  if (!m.tasks.length) p.para("None.", "F3", 10.5, GREY);
  for (const t of m.tasks) p.para(`${t.ref}  ${t.what ?? ""}. ${t.seatId ? seatName(m.seats, t.seatId) : t.person ?? "Nobody named"}${t.dueOn ? `, due ${longDay(t.dueOn)}` : ", no due date"}.`, "F1", 10.5, INK, 0, 3);

  p.heading("Close", 13, 14);
  p.field("Adjourned", clock(m.adjournedAt));
  p.field("Next meeting", m.nextAt ? etTime(m.nextAt) : gap);
  p.field("Minutes prepared by", m.minutesBy ?? m.recorder ?? gap);
  p.field("Status", minutesWords(m.minutesStatus));
  p.ensure(70);
  p.y -= 40;
  p.ops.push(`0.75 w 0.2 0.2 0.2 RG ${M} ${p.y} m ${M + 300} ${p.y} l S`, `0.75 w 0.2 0.2 0.2 RG ${M + 330} ${p.y} m ${W - M} ${p.y} l S`);
  p.y -= 13;
  p.text("Secretary, Warriors Choice Foundation", "F1", 9, GREY, M, p.y);
  p.text("Date", "F1", 9, GREY, M + 330, p.y);
  return p.finish({ title: `Board meeting minutes ${m.ref}`, head: [`Board meeting minutes${done ? "" : " (draft)"}`, m.ref], foot: done ? "Approved by the board. The signed copy is WCF\u2019s record." : "Draft until the board approves it. For the board only." });
}
