// Board meetings (Seth, Dec 31 2026): what the staff pages (/board), the board members' own pages (/member/board) and the Worker
// share. The rules are Salesforce's (WCF_BoardMeetings); here are the shapes, the agenda WCF starts from, and the words for where
// something stands. No browser or Worker globals here. Nobody's name, no real meeting and no wording of WCF's belongs in this file.

export const MEETING_KINDS = ["Quarterly", "Annual", "Special"] as const;
export const MEETING_STATUSES = ["Planning", "Planned", "In session", "Ended", "Cancelled"] as const;
export const MINUTES_STATUSES = ["Draft", "With the board", "Approved", "Filed"] as const;
export const MOTION_STATES = ["Draft", "Open", "Closed", "Withdrawn"] as const;
export const VOTES = ["For", "Against", "Abstain", "Recused"] as const;
export const ANSWERS = [...VOTES, "Signed", "Declined"] as const;
export const ATTENDANCE = ["Present", "Absent", "Left"] as const;
export const HOWS = ["In person", "Zoom", "Phone"] as const;
export const PLANS = ["Coming", "Not coming"] as const;
export const REPLIES = ["Looks right", "Correction"] as const;
export const ITEM_LANES = ["Decision", "Discussion", "Information"] as const;
export const WAYS = ["Meeting", "Written"] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number];
export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export type MinutesStatus = (typeof MINUTES_STATUSES)[number];
export type MotionState = (typeof MOTION_STATES)[number];
export type Vote = (typeof VOTES)[number];
export type Answer = (typeof ANSWERS)[number];
export type Attendance = (typeof ATTENDANCE)[number];
export type How = (typeof HOWS)[number];
export type Plan = (typeof PLANS)[number];
export type Way = (typeof WAYS)[number];

/** How much each box holds. The Worker refuses more, and Salesforce's fields are at least this long. */
export const MAX = {
  title: 120, place: 255, name: 80, noticeHow: 255, link: 255, guests: 255, basis: 255, why: 255, wording: 20000, says: 4000, correction: 2000, what: 255, topic: 255, sponsor: 120,
  outcome: 2000, long: 4000, seatTitle: 80, bio: 5000, signature: 120, parts: 30, partTitle: 120, partWho: 80, partAbout: 2000, partNotes: 6000, agenda: 110000,
} as const;

/** One part of the agenda. notes: what was said and done, written during the meeting: the body of the minutes. */
export interface AgendaPart { key: string; title: string; minutes: number | null; who: string | null; about: string | null; notes: string | null }

export interface BoardWho { secretary: boolean; chair: boolean; responder: boolean; /** The board member, on their own pages. */ seatId: string | null; votes: boolean }
/** verified, open, personId and person only reach whoever runs the board. */
export interface Seat { id: string; name: string; /** What WCF calls them, in its own words: the office decides what they may do. */ title?: string | null; office: string | null; type: string | null; voting: boolean; active: boolean; verified?: boolean; open?: boolean; personId?: string | null; person?: string | null; /** Their ordinary WCF account. Staff only. */ account?: SeatAccount }

/** Who is on the board, as the board reads it: never an email address or a phone number. photo: a ref good for the member who asked. */
export interface BoardPerson {
  id: string; name: string; title: string | null; office: string | null; type: string | null; voting: boolean; termStart: string | null; termEnd: string | null; bio: string | null; photo: string | null; mine: boolean;
}
export interface BoardPeople { people: BoardPerson[]; roles: BoardWho }
/** Where someone stands with the ordinary WCF account their board pages open in. Staff only. */
export type SeatAccount = { state: "none" | "invited" | "review" | "active"; since: string | null };
/** One board member's own record (My record). Nobody else's is ever in it. */
export interface YourVote { id: string; way: Way; wording: string; state: MotionState; result: "Carried" | "Not carried" | null; vote: Answer; bySecretary: boolean; at: string | null; meetingId: string | null; meeting: string | null; itemId: string | null; item: string | null }
export interface BoardYours { roles: BoardWho; votes: YourVote[]; meetings: { id: string; title: string; startsAt: string | null; state: Attendance | null; how: How | null }[] }
/** What to call someone: the short name WCF gives in brackets or quotes, or else their first name. */
export function firstName(name: string): string {
  const short = /[(\u201c"]([^)\u201d"]{2,30})[)\u201d"]/.exec(name);
  return short ? short[1].trim() : name.split(/\s+/).find((w) => !/^(dr|mr|mrs|ms|prof)\.?$/i.test(w))?.replace(/,$/, "") ?? "";
}
/** "President & Founder, Chair": their title, and the office when the title doesn't say it. */
export function seatTitle(s: { title?: string | null; office: string | null; type: string | null }): string {
  const t = s.title?.trim(), has = !!t && !!s.office && t.toLowerCase().includes(s.office.toLowerCase());
  return [t, has ? null : s.office].filter(Boolean).join(", ") || s.type || "Board member";
}

export interface MeetingHead {
  id: string; ref: string; title: string; kind: MeetingKind; status: MeetingStatus; startsAt: string | null; minutes: number | null; place: string | null; zoom: boolean;
  minutesStatus: MinutesStatus; minutesVersion: number;
}
export interface MotionVote { seatId: string; vote: Answer; bySecretary: boolean; at: string | null; signature: string | null }
export interface Motion {
  id: string; ref: string; way: Way; meetingId: string | null; itemId: string | null; itemRevision: number | null; minutesOfId: string | null; wording: string; movedById: string | null; secondedById: string | null;
  state: MotionState; setNeeded: number | null; neededWhy: string | null; dueOn: string | null; openedAt: string | null; closedAt: string | null; inOffice: number; present: number; needed: number;
  for: number; against: number; abstained: number; recused: number; result: "Carried" | "Not carried" | null; recordUrl: string | null; minutesStatus: MinutesStatus | null;
  votes: MotionVote[]; /** Who has answered, never how while the vote is open. */ answered: string[]; mine: Answer | null;
}
export interface BoardTask {
  id: string; ref: string; kind: "Review" | "Action"; itemId: string | null; item: string | null; meetingId: string | null; what: string | null; seatId: string | null; person: string | null;
  dueOn: string | null; doneOn: string | null; answer: string | null; mine: boolean;
}
export interface ItemHead {
  id: string; code: string | null; topic: string; section: string | null; lane: string | null; neededBy: string | null; meetingId: string | null; cycleId: string | null; cycle: string | null; cycleStatus: string | null;
  disposition: string | null; decidedOn: string | null; recordUrl: string | null; asked: string[]; done: number;
  motion: { id: string; way: Way; state: MotionState; result: "Carried" | "Not carried" | null; closedAt: string | null; meetingId: string | null; minutesStatus: MinutesStatus | null; recorded: boolean } | null;
  revision: number; createdAt: string | null;
}
export interface ItemFull extends ItemHead {
  sponsor: string | null; requestedOutcome: string | null; recommendation: string | null; alternatives: string | null; impact: string | null; evidenceUrl: string | null; wording: string | null;
  tasks: BoardTask[]; motions: Motion[]; meetings: MeetingHead[]; seats: Seat[]; roles: BoardWho;
}
export interface MinutesReply { id: string; seatId: string; version: number; answer: (typeof REPLIES)[number]; note: string | null; settled: boolean; at: string | null }
export interface MeetingFull extends MeetingHead {
  presidingId: string | null; recorder: string | null; zoomLink: string | null; zoomPass: string | null; /** Zoom still has the time from before the meeting moved. */ zoomOld: boolean; /** The Chair or the Secretary asked staff to see to Zoom. */ zoomAsked: boolean;
  noticeOn: string | null; noticeHow: string | null; noticeRecord: string | null; inOffice: number; quorumNeeded: number; quorumSet: boolean; quorumBasis: string | null; openedAt: string | null; adjournedAt: string | null;
  guests: string | null; agenda: AgendaPart[]; nextAt: string | null; minutesBy: string | null; minutesSentOn: string | null; minutesApprovedOn: string | null; minutesBasis: string | null; minutesRecord: string | null; seen: string;
  attendance: { seatId: string; plan: Plan | null; hereAt: string | null; state: Attendance | null; how: How | null }[];
  motions: Motion[]; replies: MinutesReply[]; tasks: BoardTask[]; items: ItemHead[]; seats: Seat[]; roles: BoardWho; /** Zoom can open inside this page (ZOOM_IN_APP). */ callHere: boolean;
}
/** The last four are for whoever runs the board's meetings from their own pages: write and correct for the Chair and the Secretary, file and record for the Secretary. */
export type MineKind = "now" | "plan" | "minutes" | "sign" | "review" | "action" | "write" | "correct" | "file" | "record";
/** Something a board member still has to do. id: the meeting, the item or the written consent. */
export interface BoardMine { kind: MineKind; id: string | null; title: string; due: string | null }
export interface BoardHome {
  roles: BoardWho; seats: Seat[]; meetings: MeetingHead[]; written: Motion[]; items: ItemHead[]; tasks: BoardTask[]; replied: { meetingId: string; version: number }[];
  chat: { total: number; news: number; lastAt: string | null } | null; mine: BoardMine[]; /** Whose pages these are. null for staff. */ me: BoardPerson | null;
  /** Written consents are switched on here (BOARD_WRITTEN_CONSENT), and board members' own pages (BOARD_ACCOUNTS). */
  writtenOpen: boolean; accountsOpen: boolean;
}
export interface ChatMessage { id: string; text: string; seatId: string | null; role: string | null; itemId: string | null; item: string | null; meetingId: string | null; meeting: string | null; at: string; mine: boolean }
export interface BoardChat { messages: ChatMessage[]; total: number; seats: Seat[]; roles: BoardWho }
export interface BoardMe { onBoard: boolean; mine: BoardMine[] }

// ── the agenda a meeting starts from ─────────────────────────────────────────

const part = (key: string, title: string, minutes: number | null, about: string | null): AgendaPart => ({ key, title, minutes, who: null, about, notes: null });
/** WCF's quarterly meeting, in order: an hour. Everything in it can be changed for one meeting. */
export const newAgenda = (): AgendaPart[] => [
  part("call", "Call to order and governance", 5, "Notice, quorum, conflicts of interest, the agenda and the last minutes"),
  part("president", "President\u2019s report", 10, null),
  part("treasurer", "Treasurer\u2019s report", 10, null),
  part("resiliency", "Resiliency and K9 report", 4, null),
  part("development", "Development report", 4, null),
  part("community", "Community relations report", 4, null),
  part("operations", "Operations report", 3, null),
  part("old", "Old business", 5, null),
  part("new", "New business", 10, null),
  part("resolutions", "Resolutions and action items", 5, "Each motion in its exact words, and who does what by when"),
  part("adjourn", "Adjournment", null, null),
];
/** What to write down under a part while it happens. A part someone added has none. */
export const NOTE_HELP: Record<string, string> = {
  call: "Say whether the agenda was adopted as sent or with changes, and any conflict of interest someone named, with who stepped out of what.",
  president: "The main points and what was asked. A decision goes under Votes.",
  treasurer: "The period the report covers, the main points and what was asked. Attach nothing here: say where the report is kept.",
  old: "What was left from last time, and where it stands now.",
  new: "What was raised, who raised it, and what happens next.",
  resolutions: "Votes and action items fill in the minutes by themselves. Add only what they don\u2019t say.",
};
export const PART_KEY = /^[a-z0-9-]{1,24}$/;
/** Minutes in all, and the time each part starts when the meeting has one. */
export function agendaTimes(parts: Pick<AgendaPart, "minutes">[], startsAt: string | null): { total: number; starts: (string | null)[] } {
  let total = 0;
  const from = startsAt ? Date.parse(startsAt) : NaN;
  const starts = parts.map((p) => { const at = Number.isNaN(from) ? null : new Date(from + total * 60_000).toISOString(); total += p.minutes ?? 0; return at; });
  return { total, starts };
}

// ── a written consent ────────────────────────────────────────────────────────

/** What stands above a director's signature, saved with it. New words are a new version. Counsel has not read these yet. */
export const CONSENT_VERSION = "2026-12-31";
export const CONSENT_WORDS = "I am a voting director of Warriors Choice Foundation. I have read the exact wording above, and I consent in writing to that action being taken without a meeting. "
  + "I understand that it takes effect only once every voting director in office has signed it. My name typed here is my signature.";

// ── where something stands ───────────────────────────────────────────────────

export const FORMAL_YES = ["Approved", "Approved within committee authority"] as const;
export type Stage = "new" | "review" | "agenda" | "voting" | "carried" | "decided";
export const STAGES: { key: Stage; label: string }[] = [
  { key: "new", label: "New" }, { key: "review", label: "Being reviewed" }, { key: "agenda", label: "On an agenda" }, { key: "voting", label: "Being voted on" }, { key: "carried", label: "Voted, not recorded yet" }, { key: "decided", label: "Settled" },
];

/**
 * An item's approval status, in one line. "Approved" only once the Secretary recorded it from a signed record: a vote that carried says what
 * is still missing. The same words for staff and for the board.
 */
export function whereItStands(i: ItemHead): { stage: Stage; words: string } {
  if (i.disposition && i.disposition !== "Pending formal action") return { stage: "decided", words: i.disposition };
  const m = i.motion;
  if (m?.state === "Open") return { stage: "voting", words: m.way === "Written" ? "Out for every director to sign" : "Being voted on now" };
  if (m?.state === "Closed" && m.result === "Carried") {
    if (m.way === "Written") return { stage: "carried", words: m.recorded ? "Signed by every director, waiting for the Secretary to record it" : "Signed by every director, signed record not filed yet" };
    return { stage: "carried", words: m.minutesStatus === "Filed" ? "Carried, waiting for the Secretary to record it" : m.minutesStatus === "Approved" ? "Carried, signed minutes not filed yet" : "Carried, minutes not approved yet" };
  }
  // A written consent somebody didn't sign changes nothing: the item goes on to a meeting. A vote that didn't carry is recorded like one that did.
  if (m?.state === "Closed" && m.way === "Meeting") return { stage: "carried", words: "Did not carry, not recorded yet" };
  if (i.meetingId) return { stage: "agenda", words: "On a meeting\u2019s agenda" };
  if (i.cycleStatus === "Issued") return { stage: "review", words: "Out for the board\u2019s review" };
  if (i.asked.length) return { stage: "review", words: i.done < i.asked.length ? `Being reviewed: ${i.done} of ${i.asked.length} done` : "Reviewed, waiting for a meeting" };
  return { stage: "new", words: m?.state === "Closed" ? "Not signed by everyone, so it needs a meeting" : "Not decided" };
}

/** A motion's result in words, with the numbers it rests on. */
export function motionSays(m: Motion): string {
  if (m.state === "Draft") return "Not opened yet";
  if (m.state === "Withdrawn") return "Withdrawn";
  if (m.way === "Written") {
    if (m.state === "Open") return `${m.votes.filter((v) => v.vote === "Signed").length} of ${m.inOffice} directors have signed`;
    return m.result === "Carried" ? `In effect: all ${m.inOffice} voting directors signed` : `Not in effect: ${m.for} of ${m.inOffice} signed`;
  }
  if (m.state === "Open") return `Voting is open: ${m.answered.length} answered`;
  const more = [m.abstained ? `${m.abstained} abstained` : "", m.recused ? `${m.recused} recused` : ""].filter(Boolean).join(", ");
  return `${m.result ?? "Closed"}: ${m.for} for, ${m.against} against${more ? `, ${more}` : ""}. ${m.present} voting directors present, ${m.needed} needed.`;
}

export const presentVoters = (m: Pick<MeetingFull, "attendance" | "seats">): number => m.attendance.filter((a) => a.state === "Present" && m.seats.some((s) => s.id === a.seatId && s.voting)).length;
/** The roll call as the minutes say it, the same on the page and in the PDF. Someone who left early had come, so a quorum counts them; a director nobody marked is said to be that. */
export function rollWords(m: Pick<MeetingFull, "attendance" | "seats" | "inOffice" | "quorumNeeded" | "quorumBasis">): { present: string; others: string; left: string; absent: string; quorum: string } {
  const mark = (s: Seat) => m.attendance.find((a) => a.seatId === s.id), how = (h: string | null | undefined) => (h === "Zoom" ? "by Zoom" : h === "Phone" ? "by phone" : h === "In person" ? "in person" : null);
  const list = (state: Attendance, voting: boolean | null) => m.seats.filter((s) => mark(s)?.state === state && (voting === null || s.voting === voting)).map((s) => { const more = [s.office, how(mark(s)?.how)].filter(Boolean).join(", "); return more ? `${s.name} (${more})` : s.name; });
  const came = m.seats.filter((s) => s.voting && (mark(s)?.state === "Present" || mark(s)?.state === "Left")).length;
  return {
    present: list("Present", true).join("; "), others: list("Present", false).join("; "), left: list("Left", null).join("; "),
    absent: [...list("Absent", true), ...m.seats.filter((s) => s.active && s.voting && !mark(s)?.state).map((s) => `${s.name} (not marked)`)].join("; "),
    quorum: `${came >= m.quorumNeeded ? "Met" : "Not met"}: ${came} of ${m.inOffice} voting directors in office came, ${m.quorumNeeded} needed${m.quorumBasis ? ` (${m.quorumBasis})` : " (a majority of the directors in office)"}`,
  };
}

/** Who hasn't answered an open vote: the voting directors marked present, or every one in office for a written consent. */
export function stillToAnswer(x: Motion, seats: Seat[], attendance: MeetingFull["attendance"]): Seat[] {
  return seats.filter((s) => s.active && s.voting && !x.answered.includes(s.id) && (x.way === "Written" || attendance.some((a) => a.seatId === s.id && a.state === "Present")));
}
export const seatName = (seats: Seat[], id: string | null): string => (id && seats.find((s) => s.id === id)?.name) || "Someone";

export const statusWords = (s: MeetingStatus): string => (s === "Planning" ? "Being planned" : s === "Planned" ? "Coming up" : s);
export const minutesWords = (s: MinutesStatus): string => (s === "Draft" ? "Minutes not sent to the board yet" : s === "With the board" ? "Minutes with the board to read" : s === "Approved" ? "Minutes approved" : "Minutes approved and filed");

/** Zoom's own link for joining a meeting, and nothing else. */
export function isJoinLink(x: unknown): x is string {
  if (typeof x !== "string" || x.length > 255) return false;
  try {
    const u = new URL(x);
    return u.protocol === "https:" && (u.hostname === "zoom.us" || u.hostname.endsWith(".zoom.us")) && !u.port && !u.username && !u.password && /^\/j\/\d{9,12}$/.test(u.pathname);
  } catch { return false; }
}

/** What a board member still has to do, in words, and where on their own pages it is done. */
export function mineSays(x: BoardMine): { title: string; detail: string; href: string; go: string } {
  const meeting = (tab?: string) => (x.id ? `/member/board/meeting/${x.id}${tab ? `?tab=${tab}` : ""}` : "/member/board");
  switch (x.kind) {
    case "now": return { title: `${x.title} is in session`, detail: "Say you\u2019re here, join and vote.", href: meeting(), go: "Open" };
    case "plan": return { title: `Say if you\u2019re coming: ${x.title}`, detail: "A meeting of WCF\u2019s board.", href: meeting(), go: "Answer" };
    case "minutes": return { title: `Read the minutes: ${x.title}`, detail: "Say if they look right, or what to correct.", href: meeting("minutes"), go: "Read" };
    case "sign": return { title: `Written consent ${x.title}`, detail: "Read it, then sign it or say you won\u2019t.", href: "/member/board?tab=written", go: "Read" };
    case "review": return { title: `Review: ${x.title}`, detail: "The board asked you to look at this.", href: x.id ? `/member/board/item/${x.id}` : "/member/board?tab=items", go: "Open" };
    case "action": return { title: x.title, detail: "Your action item for the board.", href: x.id ? meeting("actions") : "/member/board", go: "Open" };
    case "write": return { title: `Minutes to send: ${x.title}`, detail: "The meeting is over. Finish its minutes and send them to the board.", href: meeting("minutes"), go: "Open" };
    case "correct": return { title: `Corrections to the minutes: ${x.title}`, detail: "Someone on the board asked for a change.", href: meeting("minutes"), go: "Open" };
    case "file": return { title: `Minutes to file: ${x.title}`, detail: "The board approved them. Add the link to the signed copy.", href: meeting("minutes"), go: "Open" };
    case "record": return { title: `Outcomes to record: ${x.title}`, detail: "The minutes are filed. Record what the board decided on each item.", href: meeting("votes"), go: "Open" };
  }
}

// ── what the pages say when something is refused ─────────────────────────────

export const BOARD_NO: Record<string, string> = {
  no_board_role: "These pages are for the Board Secretary, the Chair and the staff contact for the board.",
  not_on_board: "Your board pages aren\u2019t open. If they should be, ask WCF\u2019s Board Secretary.",
  changed: "Someone else changed this since you opened it. What you typed is still here: copy it, load the page again and put it back in.",
  pages_closed: "Open their board pages first. Then they can be invited.",
  time_required: "Set the day and time first.",
  meeting_cancelled: "This meeting was cancelled.",
  minutes_locked: "The board has approved these minutes, so nothing in them can change.",
  minutes_being_voted: "The board is voting on these minutes now, so they can\u2019t change until that vote ends.",
  already_started: "The meeting has started, so its time can\u2019t change.",
  quorum_basis_required: "Say where that number for a quorum comes from, such as the section of the bylaws.",
  votes_started: "A vote was already opened with this quorum, so it can\u2019t change for this meeting.",
  stays_ended: "This meeting ended a while ago or its minutes went out, so it stays ended.",
  not_the_day: "That opens on the day of the meeting.",
  vote_open: "A vote is still open. Close it or withdraw it first.",
  bad_change: "That can\u2019t be done with it as it stands now. Load the page again to see where it is.",
  not_in_session: "That works only while the meeting is in session.",
  no_meeting: "This meeting has no Zoom yet.",
  zoom_down: "Zoom didn\u2019t answer. Try again in a minute, or start the meeting from Zoom itself.",
  zoom_missing: "Zoom doesn\u2019t have this meeting any more.",
  call_off: "Zoom inside the app isn\u2019t switched on here. Use the button that opens Zoom.",
  motion_locked: "Voting on this has opened, so its wording can\u2019t change. Withdraw it and write a new one.",
  same_person: "The motion has to be seconded by someone else.",
  needed_why_required: "Say where that number of votes comes from, such as the section of the bylaws.",
  item_decided: "The board\u2019s answer on this item is already recorded.",
  item_needs_wording: "This item has no wording to vote on yet. Add it on the item\u2019s page.",
  minutes_not_out: "Those minutes haven\u2019t been sent to the board to read yet.",
  not_a_director: "Only a voting director in office can do that.",
  no_directors: "The roster has no voting director in office.",
  director_without_account: "Every voting director has to sign from their own account, and at least one doesn\u2019t have their pages open yet. WCF\u2019s staff open them, under Members on the Board page.",
  mover_required: "Say who moved it and who seconded it.",
  no_quorum: "There aren\u2019t enough voting directors marked present for a quorum.",
  mover_not_present: "Whoever moved it and seconded it must be marked present.",
  not_a_voter: "Your seat reads and takes part, and doesn\u2019t vote.",
  own_vote: "This is your own vote. Use your own buttons for it: you can\u2019t type it in as one you heard.",
  voted_already: "They voted from their own account, so nobody can type one in for them.",
  vote_closed: "This vote is closed.",
  not_present: "Only a director marked present can vote. Ask whoever runs the meeting to mark you here.",
  votes_missing: "Someone who is present hasn\u2019t answered yet. Nobody\u2019s silence counts as a vote.",
  minutes_changed: "The minutes changed since. Load the page again and read them as they are now.",
  not_ended: "End the meeting first.",
  bad_date: "That day doesn\u2019t fit. Check it and try again.",
  minutes_not_approved: "The board hasn\u2019t approved these minutes yet.",
  wording_voted: "The board is voting on this wording, or has voted for it, so it can\u2019t change.",
  done_already: "That is already done, so it stays.",
  vote_not_closed: "Close the vote first.",
  record_not_filed: "File the signed record first. The outcome rests on it.",
  person_has_seat: "That person already holds another seat on the board.",
  person_required: "Pick whose record this seat is first.",
  seat_not_verified: "Verify this seat on the roster first.",
  consent_off: "Written consents aren\u2019t switched on here. Counsel checks the bylaws first.",
  accounts_off: "Board members\u2019 own pages aren\u2019t switched on here yet.",
  bad_link: "Links have to start with https:// and have no spaces.",
  too_long: "That is more than fits. Shorten it and try again.",
  bad_details: "Something is missing or doesn\u2019t fit. Check the boxes and try again.",
};
