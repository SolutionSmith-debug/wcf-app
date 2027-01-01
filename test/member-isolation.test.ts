// The member side's one job above all others: nobody reads a record but their own.
import { forgetStudies } from "../worker/health-studies";
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv, pdfWords } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, json, outside } from "./member-helpers";
import { FakeSalesforce, FakeStripe, GOOD, PDF as APP_PDF } from "./application-helpers";
import { forgetHeldToken } from "../worker/member-data";
import { forgetForm } from "../worker/application-data";
import { createInvite, renewInvite } from "../worker/member-store";
import { SoftPasskey } from "./passkey-fake";
import { todayEt } from "../worker/member-data";
import { pollInterest } from "../worker/interest";
import { lastCode, mails, notCode } from "./member-helpers";
import { checkinFake, ck, resetCheckins } from "./checkin-fake";
import { DOG_A, HANDBOOK_TYPES, JPEG, MP4, PDF, cookie, dogHealthFake, fake, handlerFake, putPart, receiptFields, resetFake, sendForm, today, placeToken } from "./handler-fake";
import { PHOTO_PATH, pf, photoDoc, photoFake, resetPhotos, testJpeg } from "./photo-fake";
import { CLASS_A, CLASS_B, FORUM_PATH, choicesOf, ff, fileId, forumFake, group, resetForum, seed } from "./forum-fake";
import { FITNESS_BASE, shapeLifting } from "../worker/fitness";
import { BUDDIES_BASE } from "../worker/member-buddies";
import { BOARD_BASE } from "../worker/member-board";
import { makeRef } from "../worker/board-meetings-data";
import { CONSENT_VERSION, CONSENT_WORDS, newAgenda } from "../src/lib/board-meetings";
import { WORKBOOK_BASE } from "../worker/workbook";
import { LABS_BASE } from "../worker/labs";
import { BOOKING_BASE } from "../worker/member-booking";
import { scheduleKey } from "../worker/schedule-people";
import { FEEDBACK_BASE } from "../worker/member-feedback";
import { OUTREACH_BASE } from "../worker/member-outreach";
import type { MyOutreach } from "../src/lib/volunteer-outreach";
import { LEADER_BASE, leaderFake, leaderId, lf, resetLeaders } from "./leader-fake";
import { resetTags, tagFake, tf } from "./dog-tag-fake";
import { TAG_TERMS, type MemberTags } from "../src/lib/dog-tag";
import { testMp4 } from "./mp4-fake";
import { LEADER_TERMS, PROOF_VIDEO_BYTES, type MemberLeaders, SHOWN_VIDEO_BYTES, WHO } from "../src/lib/leaderboard";
import { WORKOUTS_BASE } from "../worker/workouts";
import { resetWorkouts, wf, workout, workoutsFake } from "./workouts-fake";
import { SHARE_TERMS } from "../src/lib/fitness";
import { MESSAGES_PATH, messagesFake, mf, resetMessages, talk } from "./messages-fake";
import { HOURS_PATH, ENTRY, WAIT_A, WAIT_B, hf, hoursFake, resetHours } from "./hours-fake";
import { CLIP, CLIP_KEY, OLD_SHOT, SHOT, DOG, DONOR_PATH, OLD, TABLE, df, donorFake, resetDonor, sfReport } from "./donor-fake";
import { open, seal } from "../worker/crypto";
import { now } from "../worker/session";
import worker from "../worker/index";
import { toAnsi } from "../worker/certificate-pdf";
import { readPass } from "../worker/event-pass";
import type { Env } from "../worker/types";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { MESSAGE_TERMS } from "../src/lib/messages";
import type { MemberNearby } from "../src/lib/types";

const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
/** The website: event pictures may come from its media library only. */
const SITE = "https://site.example.org";
const e = makeEnv({
  MEMBER_PROGRESS: "1",
  DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, INTEREST_INVITES: "1",
  SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret", WP_SITE: SITE,
});

const record = (contactId: string, firstName: string) => ({
  contactId, firstName, email: "leak@example.org", score: 27,
  tracks: [
    { key: "resiliency", label: "forged", steps: [{ label: "Interest form received", done: true, date: "2026-12-01", note: "staff leak", sourceId: "leak" }],
      stage: "finished", followUps: [{ wave: "30-Day", state: "open", resultId: "a0ZWK0000000LEAKAA" }, { wave: "3-Month", state: "open" }, { wave: "60-Day", state: "flagged" }, { wave: "30-Day", state: "done" }] },
    { key: "k9", label: "forged", steps: [], stage: "declined", intakeOpen: true, followUps: [{ wave: "30-Day", state: "open" }] },
    { key: "secret", steps: [{ label: "leak", done: true }] },
  ],
});
/** A class answer with extra fields Salesforce should never send, to prove the app drops them. */
const classRecord = (contactId: string, tk: string) => ({
  contactId, facilitator: "Pat Staff", classmates: ["Bo Example"], score: 27,
  course: { weeks: [{ week: 1, title: "Understanding Resilience and Support" }, { week: 2, title: "Gratitude and Strengths" }], workbookUrl: "https://warriorschoice.org/wp-content/uploads/2026/07/Workbook.pdf" },
  cohort: {
    name: "Cohort 9", status: "Active", finished: false, startDate: "2026-12-01", endDate: null, startTime: "19:00", minutes: 90,
    sessions: [{ week: 1, date: "2026-12-01", present: false }, { week: 2, date: "2026-12-08" }],
    joinUrl: `https://us06web.zoom.us/w/123?tk=${tk}`, team: "Bravo", teamChatUrl: "https://chat.google.com/room/BRAVO", facilitatorId: "003WK0000000FACILT",
    zoomTestedOn: "2026-11-30", zoomTestedBy: "Pat Staff",
  },
  checkins: [{ wave: "3-Month", due: "2027-03-01", state: "later", resultId: "a0ZWK0000000000AAA", note: "staff leak" }],
});
/** Other members as Salesforce sends them, plus things it should never send, to prove the app keeps names only. */
const matesRecord = (contactId: string) => ({
  contactId, cohortId: "a1OWK0000000LEAKAA",
  classmates: [
    { first: "Bo", initial: "E", team: "Alpha", id: "003WK0000000MATE1A", lastName: "Example", email: "bo@example.org" },
    { first: "<img src=x>", initial: "Z", team: "Bravo" },
    { first: "Cy 555-0100", initial: "Q", team: "Bravo" },
    { first: "Di", initial: "lowercase", team: "Purple" },
  ],
});
const gradsRecord = (contactId: string, graduate: boolean) => ({
  contactId, graduate,
  graduates: [
    { first: "Bo", initial: "E", classOf: "2026-03", id: "003WK0000000MATE1A", lastName: "Example", phone: "555-0100" },
    { first: "Eve", initial: "F", classOf: "March 2026" },
  ],
});
/** A certificate answer with extra fields Salesforce should never send, to prove the app drops them. */
const certRecord = (contactId: string, name: string, street: string, status = "needed") => ({
  contactId, enrollmentId: "a1PWK0000000LEAKAA", score: 27, note: "staff leak",
  certificate: { name, cohort: "Cohort 9", completedOn: "2026-11-30", issuedOn: "2026-12-01", facilitator: "Pat Staff" },
  binder: { status, mailedOn: status === "mailed" ? "2026-12-10" : null, address: { street, street2: "", city: "Jupiter", region: "FL", postal: "33458", phone: "555-0100" } },
});
/** Check-ins against the start, with things a member must never see (a decline, scores, ids, unknown areas). */
const progressRecord = (contactId: string) => ({
  contactId, baseline: { PCL5_Total__c: 50 },
  items: [
    { wave: "30-Day", on: "2026-12-30", result: "improved", improved: ["PTSD Symptoms", "<b>x</b>", "Anger"], declined: ["Well-Being"], othersSteady: false, score: 35, resultId: "a0ZWK0000000LEAKAA" },
    { wave: "Course Completion", on: "2026-11-30", result: "support", improved: ["Resilience"], othersSteady: true },
    { wave: "Baseline", on: "2026-10-01", result: "improved", improved: ["Resilience"] },
    { wave: "60-Day", on: "2027-01-29", result: "worse" },
  ],
});
let certs: Record<string, unknown> = {};
let progress: Record<string, unknown> = {};
let binderAnswerFor: string | null = null;
let classes: Record<string, unknown> = {};
let mates: Record<string, unknown> = {};
let grads: Record<string, unknown> = {};
let answers: Record<string, unknown> = {};
let interest: unknown[] = [];
/** On: answer as Salesforce does, 50 at a time, oldest first, from a time and after a record. */
let interestPaged = false;
let interestProgram: unknown;
const interestPage = (u: URL) => {
  const since = Date.parse(u.searchParams.get("since")!), after = u.searchParams.get("after") ?? "";
  return (interest as { outreachId: string; openedOn: string }[])
    .filter((x) => Date.parse(x.openedOn) > since || (Date.parse(x.openedOn) === since && x.outreachId > after))
    .sort((a, b) => Date.parse(a.openedOn) - Date.parse(b.openedOn) || (a.outreachId < b.outreachId ? -1 : 1)).slice(0, 50);
};
/** What WCF_MemberApi /call holds per Contact, and the ratings /rate was sent. */
let calls: Record<string, { waiting: boolean; askedOn: string | null }> = {};
let rated: Record<string, unknown>[] = [];
let people: Record<string, { name: string; email: string | null }> = {};
/** Who has a class to stamp "Zoom tested" on (WCF_MemberApi /zoom-tested), and the day it holds. */
let zoom: Record<string, { on: string | null }> = {};
/** WCF_MemberEvents per Contact: in a program or not, events signed up for, volunteer skills, whether WCF has an address. */
let part: Record<string, { program: boolean; going: Set<string>; offered: boolean; skills: string[]; needZip?: boolean; agreed?: string; heard?: string; state?: string }> = {};
const EVENTS = "/services/apexrest/wcfmemberevents/v1";
/** A volunteer or donor: an account, and no program. */
const CONTACT_S = "003WK0000000SUPPAA";
const EV1 = "701WK00000EVENT1AA", EV2 = "701WK00000EVENT2AA", EV_CLOSED = "701WK00000EVENT3AA";
/** Events as Salesforce sends them, with things it should never send (who else is going, member ids), and a picture and a link it can't use. */
const sfEvent = (id: string, going: boolean) => ({
  id, name: id === EV1 ? "Pantry Day" : "Benefit Dinner", kind: id === EV1 ? "volunteer" : "fundraiser", start: "2027-01-09", end: id === EV1 ? "2027-01-09" : "2027-01-10",
  time: id === EV1 ? "1 to 4 PM" : null, place: id === EV1 ? "Sample Hall" : null, address: id === EV1 ? " 1 Sample Way,\n Jupiter " : 5, cost: id === EV1 ? "Free" : "", who: id === EV1 ? "Anyone; 16, or older" : null,
  bring: null, know: id === EV1 ? "Park behind.\r\nCheck in inside.\u0007" : {}, details: id === EV1 ? "Wear closed shoes.\r\nNo experience needed.\u0007" : null,
  link: id === EV1 ? "javascript:alert(1)" : "https://tickets.example.org/dinner", button: id === EV1 ? null : "Get tickets",
  image: id === EV1 ? "https://evil.example/wp-content/uploads/x.jpg" : `${SITE}/wp-content/uploads/2027/01/dinner.jpg`, featured: id === EV2, signUp: true, going, status: going ? "Confirmed" : null,
  attendees: ["Bo Example"], campaignMemberId: "00vWK0000000LEAKAA", listing: "Show",
});
function eventsFake(u: URL, init?: RequestInit): Response {
  if ((init?.method ?? "GET") === "GET") {
    const id = u.searchParams.get("contact") ?? "", c = part[id];
    if (!c || [...u.searchParams.keys()].length !== 1) return json({ error: "not_found" }, 404);
    if (u.pathname.endsWith("/me")) return json({ contactId: id, firstName: "Sam", program: c.program, lastName: "Leak", donor: true });
    if (u.pathname.endsWith("/events")) {
      return json({ contactId: id, agreedVersion: c.agreed ?? null, askHeard: !c.heard, askState: !c.state, events: [sfEvent(EV2, c.going.has(EV2)), sfEvent(EV1, c.going.has(EV1)), { ...sfEvent(EV1, false), id: "not-an-id" }, { ...sfEvent(EV_CLOSED, false), name: "" }, { ...sfEvent(EV_CLOSED, false), kind: "secret" }] });
    }
    return json({ contactId: id, offered: c.offered, skills: [...c.skills, "Landscaping"], hours: 12.5, hoursThisYear: 4, needZip: c.needZip === true, agreedVersion: c.agreed ?? null, agreedOn: c.agreed ? "2026-12-23" : null, agreementId: "a4XWK0000000LEAKAA",
      past: [{ name: "Pantry Day", day: "2026-11-02", hours: 3, supervisor: "Pat Staff" }, { name: "No hours", day: "2026-10-02", hours: 0 }], volunteerId: "a3XWK0000000LEAKAA" });
  }
  const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
  const c = part[String(b.contact)];
  if (u.search || !c) return json({ error: "not_found" }, 404);
  if (u.pathname.endsWith("/about")) {
    if (!c.going.has(String(b.event))) return json({ error: "closed" }, 409);
    c.heard ??= (b.heard as string | null) ?? undefined;
    c.state ??= (b.state as string | null) ?? undefined;
    return json({ contactId: b.contact, askHeard: !c.heard, askState: !c.state, campaignMemberId: "00vWK0000000LEAKAA" });
  }
  if (b.terms !== TERMS) return json({ error: "bad_request" }, 400);
  /** Agreed before now, or with this request (which saves it). */
  const agreed = () => { if (b.wording && c.agreed !== b.terms) c.agreed = String(b.terms); return c.agreed === b.terms; };
  if (u.pathname.endsWith("/events")) {
    if (Object.keys(b).some((k) => !["contact", "event", "going", "terms", "wording"].includes(k))) return json({ error: "bad_request" }, 400);
    const ev = String(b.event);
    if (ev !== EV1 && ev !== EV2) return json({ error: "closed" }, 409);
    if (b.going && ev === EV1 && !agreed()) return json({ error: "agree_first" }, 409);
    if (b.going) c.going.add(ev); else c.going.delete(ev);
    return json({ contactId: b.contact, event: sfEvent(ev, b.going === true) });
  }
  if (!u.pathname.endsWith("/skills") || Object.keys(b).some((k) => !["contact", "skills", "zip", "terms", "wording"].includes(k))) return json({ error: "bad_request" }, 400);
  if (!agreed()) return json({ error: "agree_first" }, 409);
  c.offered = true;
  c.skills = b.skills as string[];
  if (b.zip) c.needZip = false;
  return json({ contactId: b.contact, offered: true, skills: c.skills, hours: 0, hoursThisYear: 0, past: [], needZip: c.needZip === true, agreedVersion: c.agreed, agreedOn: "2026-12-23", volunteerId: "a3XWK0000000LEAKAA" });
}
/** WCF_MemberTable per Contact: Ann and Bo sit together at EV2. Bo shares a card and photo; the rest is what must never leave. */
const TABLES = "/services/apexrest/wcfmembertable/v1";
let cards: Record<string, Record<string, unknown>> = {};
let atTable = new Set<string>();
const TABLE_PHOTO = "069WK0000000BOPAAA";
function tableFake(u: URL, init?: RequestInit): Response {
  const post = init?.method === "POST", b = post ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}, id = post ? String(b.contact) : u.searchParams.get("contact") ?? "";
  if (u.pathname.endsWith("/photo")) {
    if (!atTable.has(id) || u.searchParams.get("event") !== EV2 || u.searchParams.get("photo") !== TABLE_PHOTO || !cards[CONTACT_B]?.share) return json({ error: "not_found" }, 404);
    return new Response(testJpeg(480, 480), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": id } });
  }
  if (post) {
    if (!atTable.has(id) || b.event !== EV2) return json({ error: "not_found" }, 404);
    const { contact: _c, event: _e, ...card } = b;
    cards[id] = card;
  }
  const mine = cards[id], table = {
    event: EV2, name: "Benefit Dinner", start: "2027-01-09", time: "6 PM", place: "Sample Hall", table: "Table 1", seat: 4, headline: mine?.headline ?? null, bio: mine?.bio ?? null,
    sharing: !mine ? "asked" : mine.share ? "share" : "private", guests: 8, notShared: ["Cal Leak"], notes: "staff leak",
    people: Object.entries(cards).filter(([k, c]) => k !== id && c.share).map(([k, c]) => ({ name: "Bo E.", headline: c.headline, bio: c.bio, photo: TABLE_PHOTO, contactId: k, email: "leak@example.org" })),
  };
  return json({ contactId: id, ...(post ? { table } : { tables: atTable.has(id) ? [table, { ...table, event: "not-an-id" }] : [] }) });
}
/** What the app sends when someone ticks the box: the words, the page and the version, all from the Worker. */
const TERMS = VOLUNTEER_TERMS.version;
const WORDING = `${VOLUNTEER_TERMS.wording} (${VOLUNTEER_TERMS.url}, version ${TERMS})`;
/** A day this many days before today, Eastern time. */
const daysAgo = (n: number) => {
  const d = new Date(`${todayEt()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const IN_SIX_DAYS = new Date(Date.now() + 6 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
/**
 * Attendance as WCF_MemberAttendance sends it, plus things it should never send (minutes, the make-up link and
 * worksheet, what staff decided, the rest of the class), to prove the app drops them. `there` = at Week 1.
 */
const attRecord = (contactId: string, there: boolean) => ({
  contactId, inClass: true, cohortId: "a1OWK0000000LEAKAA", thresholdMinutes: 45, roster: [{ name: "Bo Example", present: true }],
  sessions: [
    { week: 1, date: daysAgo(21), state: there ? "present" : "absent", minutes: 88, joinedAt: "2026-12-01T19:00:00Z", enrollmentId: "a1PWK0000000LEAKAA",
      makeup: { state: "done", completedOn: daysAgo(15), due: IN_SIX_DAYS, required: true, watched: 95, needed: 90, token: "abcdefabcdefabcdefabcdefabcdef12", worksheet: "MY PRIVATE ANSWER" } },
    { week: 2, date: daysAgo(14), state: "partial", minutes: 20,
      makeup: { state: "open", due: IN_SIX_DAYS, required: true, watched: 91.4, needed: 90, completedOn: daysAgo(1), link: "https://example.org/makeup?t=LEAK", outcome: "Kept: Keep In Cohort" } },
    { week: 3, date: daysAgo(7), state: "no_data", makeup: { state: "open", due: IN_SIX_DAYS } },
    { week: 4, date: daysAgo(0), state: "today", makeup: null },
    { week: 4, date: daysAgo(-7), state: "absent" },
    { week: 5, date: daysAgo(-7), state: "present" },
    { week: 2, date: daysAgo(14), state: "absent" },
    { week: 8, date: daysAgo(30), state: "present" },
    { week: 6, date: "last Monday", state: "present" },
    { week: 7, date: daysAgo(1), state: "moved" },
    "x", null,
  ],
});
let attendance: Record<string, unknown> = {};
/** What was asked of WCF_MemberMakeupLink, and whose record it answers for (null = whoever was asked about). */
let links: Record<string, unknown>[] = [];
let linkAnswerFor: string | null = null;
let wcfAnswerFor: string | null = null;
const wcfReads: Record<string, unknown>[] = [];
/** Gifts as WCF_MemberGiving sends them, plus things it should never send, to prove the app drops them. */
const givingRecord = (contactId: string, name: string, amount: number) => ({
  contactId, name, address: [`1 ${name} St`, "Jupiter, FL 33458"], email: "leak@example.org", donors: [{ name: "Someone Else", amount: 9999 }],
  gifts: [{ on: "2026-03-05", kind: "Gift", amount, refunded: 0, part: false, value: 0, goods: false, description: null, id: "006WK0000000LEAKAA", record: "staff leak", campaign: "leak gala" }],
});
let giving: Record<string, unknown> = {};
/** WCF_MemberClassDates per Contact, with things it should never send, and what WCF_MemberFormTime was sent. */
let dates: Record<string, Record<string, unknown>> = {};
let times: Record<string, unknown>[] = [];
/** What Salesforce answers a change with, when it isn't the member's own record. */
let datesAnswer: (() => Response) | null = null;
const datesRecord = (contactId: string, start: string) => ({
  contactId, state: "offered", from: "2027-01-05", to: "2027-04-01", start, dayTime: "Tuesdays, 7 PM", classes: [{ start, dayTime: "Tuesdays, 7 PM", name: "Class LEAK", seats: 4 }, { start: "soon" }],
  rule: { misses: 2, inARow: false }, cohort: "Class LEAK", placeInLine: 7, offerId: "a5OWK0000000LEAKAA",
});
function datesFake(u: URL, init?: RequestInit): Response {
  if ((init?.method ?? "GET") === "GET") {
    const d = [...u.searchParams.keys()].join() === "contact" && u.pathname.endsWith("/mine") ? dates[u.searchParams.get("contact")!] : null;
    return d ? json(d) : json({ error: "not_found" }, 404);
  }
  if (u.search) return json({ error: "bad_request" }, 400);
  if (datesAnswer) return datesAnswer();
  const b = JSON.parse(String(init?.body)) as { contact: string; from?: string | null; to?: string | null; start?: string; yes?: boolean }, d = dates[b.contact];
  if (u.pathname.endsWith("/pick")) Object.assign(d, { from: b.from, to: b.to });
  else if (b.start !== d.start) return json({ error: "changed" }, 409);
  else Object.assign(d, u.pathname.endsWith("/answer") && b.yes ? { state: "booked" } : { state: "waiting" });
  return json(d);
}
let tokens = 0;
function salesforce() {
  tokens = 0;
  return outside((u, init) => {
    if (u.href === `${SF}/services/oauth2/token`) {
      expect(new URLSearchParams(String(init?.body)).get("grant_type")).toBe("client_credentials");
      return json({ access_token: `svc-${++tokens}`, instance_url: SF });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/home") {
      const a = answers[u.searchParams.get("contact") ?? ""];
      return a ? json(a) : json({ error: "not_found" }, 404);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/class") {
      const a = classes[u.searchParams.get("contact") ?? ""];
      return a ? json(a) : json({ error: "not_found" }, 404);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/classmates" || u.pathname === "/services/apexrest/wcfmember/v1/graduates") {
      const a = (u.pathname.endsWith("classmates") ? mates : grads)[u.searchParams.get("contact") ?? ""];
      return a ? json(a) : json({ error: "not_found" }, 404);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/postclass/certificate" || u.pathname === "/services/apexrest/wcfmember/v1/postclass/progress") {
      const a = (u.pathname.endsWith("certificate") ? certs : progress)[u.searchParams.get("contact") ?? ""];
      return a ? json(a) : json({ error: "not_found" }, 404);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/postclass/binder-address" && init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as Record<string, string>;
      return json(certRecord(binderAnswerFor ?? b.contact, "Saved Person", b.street, "ready"));
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/attendance/mine") {
      if ((init?.method ?? "GET") !== "GET" || [...u.searchParams.keys()].join() !== "contact") return json({ error: "bad_request" }, 400);
      const a = attendance[u.searchParams.get("contact") ?? ""];
      return a === undefined ? json({ error: "not_found" }, 404) : json(a);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/makeup-link/send") {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (u.search || Object.keys(b).sort().join() !== "contact,week") return json({ error: "bad_request" }, 400);
      links.push(b);
      if (b.week !== 2) return json({ error: "no_makeup" }, 409);
      return json({ contactId: linkAnswerFor ?? b.contact, week: b.week, sent: true, url: "https://LEAK.example/?t=abcdef", email: "LEAK@example.org" });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/giving/mine") {
      if ((init?.method ?? "GET") !== "GET" || [...u.searchParams.keys()].join() !== "contact") return json({ error: "bad_request" }, 400);
      const a = giving[u.searchParams.get("contact") ?? ""];
      return a ? json(a) : json({ error: "not_found" }, 404);
    }
    if (u.pathname.startsWith("/services/apexrest/wcfmember/v1/class-dates/")) return datesFake(u, init);
    if (u.pathname.startsWith("/services/apexrest/wcfmembertrainsession/v1/")) {
      const contact = u.searchParams.get("contact") ?? (JSON.parse(String(init?.body)) as { contact: string }).contact, x = contact.slice(-1);
      return json({ contactId: contact, dogs: [{ id: `a0XWK0000000DOG${x}${x}${x}`, name: `Dog ${x}` }], topics: ["Heel"], sessions: [{ id: `a0XWK00000OS${x.repeat(6)}`, dogId: `a0XWK0000000DOG${x}${x}${x}`, status: "Asked", topics: ["Heel"], ask: `For ${contact}`.replace(/003WK0+/, ""), trainer: "LEAK" }] });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/form-time/add") {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
      times.push(b);
      return json({ contactId: b.contact, ok: true });
    }
    if (u.pathname.startsWith("/services/apexrest/wcfmember/v1/from-wcf")) {
      const b = init?.method === "POST" ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
      if (b) wcfReads.push(b);
      const contact = String(b?.contact ?? u.searchParams.get("contact"));
      return json({ contactId: wcfAnswerFor ?? contact, unread: b ? 0 : 1, missing: 2, messages: [{ on: "2026-12-24T15:00:00Z", text: `For ${contact}`, seen: b !== null, id: "LEAK", by: "LEAK Staff", outreach: "LEAK" }, { on: "bad", text: "LEAK" }] });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/call") {
      if ((init?.method ?? "GET") === "GET") {
        const id = u.searchParams.get("contact") ?? "";
        return calls[id] ? json({ contactId: id, ...calls[id], phoneEnding: "4321", phone: "(555) 010-4321", details: "staff leak" }) : json({ error: "not_found" }, 404);
      }
      const b = JSON.parse(String(init?.body)) as { contact: string; note?: string };
      if (u.search || !calls[b.contact]) return json({ error: "not_found" }, 404);
      if (b.note === "one too many") return json({ error: "note_full" }, 409);
      const created = !calls[b.contact].waiting;
      calls[b.contact] = { waiting: true, askedOn: "2026-12-21" };
      return json({ contactId: b.contact, ...calls[b.contact], phoneEnding: "4321", created, support: b.note === "hard day", outreachId: "a0XWK0000000LEAKAA", note: b.note });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/phone") {
      const b = JSON.parse(String(init?.body)) as { contact: string; phone: string };
      return json({ contactId: b.contact, waiting: true, askedOn: "2026-12-21", phoneEnding: b.phone.slice(-4), phone: b.phone, old: "(555) 010-4321" });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/rate") {
      const b = JSON.parse(String(init?.body)) as { contact: string; week: number; rating: number };
      if (b.week === 6) return json({ error: "not_yet" }, 409);
      if (b.week === 7) return json({ error: "too_late" }, 409);
      rated.push(b);
      return json({ contactId: b.contact, week: b.week, rating: b.rating, id: "a2BWK0000000LEAKAA" });
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/zoom-tested") {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (u.search || Object.keys(b).length !== 1) return json({ error: "bad_request" }, 400);
      const z = zoom[String(b.contact)];
      if (!z) return json({ error: "no_class" }, 409);
      z.on ??= "2026-12-22";
      return json({ contactId: b.contact, zoomTestedOn: z.on, enrollmentId: "a1PWK0000000LEAKAA" });
    }
    if (u.pathname.startsWith(`${EVENTS}/`)) return eventsFake(u, init);
    if (u.pathname.startsWith(`${TABLES}/`)) return tableFake(u, init);
    if (u.pathname.startsWith(HOURS_PATH)) return hoursFake(u, init);
    if (u.pathname === "/services/apexrest/wcfmember/v1/course") {
      return u.search ? json({ error: "bad_request" }, 400) : json(classRecord(CONTACT_A, "x").course);
    }
    if (u.pathname === "/services/apexrest/wcfmember/v1/interest") return json({ items: interestPaged ? interestPage(u) : interest, ...(interestProgram ? { program: interestProgram } : {}) });
    if (u.pathname.startsWith("/services/apexrest/wcftraining/v1/") || u.pathname.startsWith("/services/apexrest/wcftrain/v1/")) return trainingAnswer(u, init);
    if (u.pathname.startsWith("/services/apexrest/wcfknowledge/v1/")) return checksAnswer(u, init);
    if (u.href === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname.endsWith("/wcfapp/v1/person")) {
      const id = u.searchParams.get("id") ?? "", p = people[id];
      return p ? json({ person: { id, name: p.name, email: p.email }, tracks: [], outreach: [] }) : json({ error: "not_found" }, 404);
    }
    if (u.pathname.endsWith("/wcfapp/v1/people")) {
      const q = (JSON.parse(String(init?.body)) as { q: string }).q.toLowerCase();
      return json({ people: Object.entries(people).filter(([, p]) => p.email?.toLowerCase().includes(q)).map(([id, p]) => ({ id, name: p.name, email: p.email })), leads: [] });
    }
    if (u.pathname.endsWith("/wcfapphandler/v1/uploads")) return json({ items: staffItems, totals: [], year: 2026, contactEmail: "leak@example.org" });
    if (u.pathname.endsWith("/wcfapphandler/v1/due")) return json({ records: staffDue, contactEmail: "leak@example.org" });
    if (u.pathname.endsWith("/wcfapphandler/v1/practice")) return json({ since: "2026-01-01", handlers: staffHandlers, sessions: staffSessions });
    if (u.pathname.endsWith("/wcfapphandler/v1/dog-photo")) {
      if (u.searchParams.get("dog") !== DOG_A) return json({ error: "not_found" }, 404);
      return init?.method === "POST" ? json({ dogId: DOG_A, photo: true }) : new Response(testJpeg(480, 480), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": DOG_A } });
    }
    if (u.pathname.endsWith("/wcfapphandler/v1/media")) {
      const x = fake.uploads.find((f) => f.id === u.searchParams.get("id") && f.storageKey);
      return x ? json({ id: x.id, storageKey: x.storageKey, fileType: x.fileType }) : json({ error: "not_found" }, 404);
    }
    if (u.pathname.endsWith("/wcfapphandler/v1/remove")) {
      const at = fake.uploads.findIndex((f) => f.id === (JSON.parse(String(init?.body)) as { id: string }).id && f.storageKey);
      return at < 0 ? json({ error: "not_found" }, 404) : json({ id: fake.uploads[at].id, storageKey: fake.uploads.splice(at, 1)[0].storageKey });
    }
    // A profile photo (WCF_MemberPhoto).
    if (u.pathname.startsWith(PHOTO_PATH)) return photoFake(u, init);
    // The member community (WCF_MemberForum).
    if (u.pathname.startsWith(FORUM_PATH)) return forumFake(u, init);
    // Private messages between graduates (WCF_MemberMessages).
    if (u.pathname.startsWith(MESSAGES_PATH)) return messagesFake(u, init);
    // The Fitness page (WCF_MemberFitness).
    if (u.pathname.startsWith(`${FITNESS_BASE}/`)) return fitnessFake(u, init);
    // Battle buddies in a class (WCF_MemberBuddies).
    if (u.pathname.startsWith(`${BUDDIES_BASE}/`)) return buddiesFake(u, init);
    // The board's own pages (WCF_MemberBoard).
    if (u.pathname.startsWith(`${BOARD_BASE}/`)) return boardFake(u, init);
    // A member's own blood tests (WCF_MemberLabs).
    if (u.pathname.startsWith(`${LABS_BASE}/`)) return labsFake(u, init);
    // Booking a time with WCF (WCF_MemberBookings).
    if (u.pathname.startsWith(`${BOOKING_BASE}/`)) return bookingFake(u, init);
    // Bug reports, feedback and suggestions (WCF_MemberFeedback).
    if (u.pathname.startsWith(`${FEEDBACK_BASE}/`)) return feedbackFake(u, init);
    // An outreach volunteer's page (WCF_MemberOutreach).
    if (u.pathname.startsWith(`${OUTREACH_BASE}/`)) return outreachFake(u, init);
    // The workbook in the lessons (WCF_MemberWorkbook).
    if (u.pathname.startsWith(`${WORKBOOK_BASE}/`)) return workbookFake(u, init);
    // The graduates' leaderboard (WCF_MemberLeaderboard).
    if (u.pathname.startsWith(`${LEADER_BASE}/`)) return leaderFake(u, init);
    if (u.pathname.startsWith(`${WORKOUTS_BASE}/`)) return workoutsFake(u, init);
    // Where the money goes, and sponsorships (WCF_MemberDonorPages).
    if (u.pathname.startsWith(DONOR_PATH)) return donorFake(u, init);
    // A Resiliency check-in (WCF_MemberCheckin).
    const k = checkinFake(u, init);
    if (k) return k;
    // A dog's emergency page (WCF_MemberDogTag).
    const tag = tagFake(u, init);
    if (tag) return tag;
    const health = dogHealthFake(u, init);
    if (health) return health;
    // Everything a dog handler's pages ask for (WCF_MemberHandler).
    return handlerFake(u, init) as Promise<Response>;
  });
}
let fitnessFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let buddiesFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let boardFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let labsFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let bookingFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let feedbackFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let outreachFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let workbookFake: (u: URL, init?: RequestInit) => Response = () => json({ error: "not_found" }, 404);
let staffItems: unknown[] = [];
let staffDue: unknown[] = [], staffHandlers: unknown[] = [], staffSessions: unknown[] = [];
/** Signed in with a new account. The photo it was made with is on the Contact; what the test itself asks about photos starts from here. */
async function join(contactId: string, email: string, on: Env = e): Promise<Browser> {
  const b = new Browser(on);
  const code = await createInvite(e, { contactId, email, source: "staff" });
  expect((await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  pf.calls = [];
  return b;
}
async function staff(): Promise<string> {
  const login = await call(e, `${APP}/auth/login`);
  const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
  const back = await call(e, `${APP}/auth/callback?code=abc&state=${state}`);
  return cookieFrom(back);
}
const poll = (en: Env = e) => pollInterest(en);

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "member_passkeys", "member_challenges", "throttle", "outbox", "app_state", "audit_log", "sessions", "media_objects", "media_reserved", "media_ops"]) await env.DB.exec(`DELETE FROM ${t}`);
  answers = { [CONTACT_A]: record(CONTACT_A, "Ann"), [CONTACT_B]: record(CONTACT_B, "Bo") };
  classes = { [CONTACT_A]: classRecord(CONTACT_A, "ANN"), [CONTACT_B]: classRecord(CONTACT_B, "BO") };
  mates = { [CONTACT_A]: matesRecord(CONTACT_A), [CONTACT_B]: matesRecord(CONTACT_B) };
  grads = { [CONTACT_A]: gradsRecord(CONTACT_A, true), [CONTACT_B]: gradsRecord(CONTACT_B, false) };
  certs = { [CONTACT_A]: certRecord(CONTACT_A, "Ann Example", "1 Ann St"), [CONTACT_B]: certRecord(CONTACT_B, "Bo Example", "2 Bo Rd") };
  links = [];
  linkAnswerFor = null;
  attendance = { [CONTACT_A]: attRecord(CONTACT_A, true), [CONTACT_B]: attRecord(CONTACT_B, false) };
  giving = { [CONTACT_A]: givingRecord(CONTACT_A, "Ann", 41), [CONTACT_B]: givingRecord(CONTACT_B, "Bo", 73) };
  dates = { [CONTACT_A]: datesRecord(CONTACT_A, "2027-02-02"), [CONTACT_B]: datesRecord(CONTACT_B, "2027-03-02") };
  times = [];
  datesAnswer = null;
  progress = { [CONTACT_A]: progressRecord(CONTACT_A), [CONTACT_B]: { contactId: CONTACT_B, items: [] } };
  binderAnswerFor = null;
  interest = []; interestPaged = false; interestProgram = undefined; people = {}; staffItems = []; staffDue = []; staffHandlers = []; staffSessions = [];
  resetFake();
  resetCheckins();
  resetPhotos();
  resetForum();
  resetMessages();
  const stored = await e.MEDIA!.list();
  if (stored.objects.length) await e.MEDIA!.delete(stored.objects.map((o) => o.key));
  calls = { [CONTACT_A]: { waiting: false, askedOn: null }, [CONTACT_B]: { waiting: false, askedOn: null } };
  rated = [];
  zoom = { [CONTACT_A]: { on: null } };
  part = {
    [CONTACT_A]: { program: true, going: new Set(), offered: false, skills: ["Grant Writing"] },
    [CONTACT_B]: { program: true, going: new Set(), offered: false, skills: [] },
    [CONTACT_S]: { program: false, going: new Set(), offered: false, skills: [], needZip: true },
  };
});
afterEach(() => vi.restoreAllMocks());

/** An answer as text, without its sealed refs: they are random, and now and then one holds a 111 or a 222. Every real value stays (a Salesforce Id has 18 characters, a sealed ref 38 or more). */
const unsealed = (x: unknown): string => JSON.stringify(x).replace(/"[\w-]{38,}"/g, '"sealed"');

describe("a member sees their own record and nothing else", () => {
  it("each member gets their own, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const homeA = await (await a.go("/api/member/home")).json(), homeB = await (await b.go("/api/member/home")).json();
    // The journey stage comes through only when it's one the bar knows (a "declined" never does); follow-ups are the 30 and 60 days only.
    expect(homeA).toEqual({ firstName: "Ann", tracks: [
      { key: "resiliency", label: "Resiliency Program", steps: [{ label: "Interest form received", done: true, date: "2026-12-01" }], stage: "finished", followUps: [{ wave: "30-Day", state: "open" }], intakeOpen: false },
      { key: "k9", label: "Service Dog Program", steps: [], stage: null, followUps: [], intakeOpen: false },
    ] });
    expect(homeB).toMatchObject({ firstName: "Bo" });
    expect(seen.filter((s) => s.url.includes("/home")).map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
  });

  it("a page left open by one member reads and saves nothing once another signs in on that browser", async () => {
    const seen = salesforce();
    const b = await join(CONTACT_A, "ann@example.org");
    const mark = async () => (await (await b.go("/api/member/session")).json<{ page: string }>()).page;
    const anns = await mark(), page = { "X-WCF-Page": anns };
    const hers = new Map(b.jar);
    expect(anns).toMatch(/^[0-9a-f]{32}$/);
    expect((await b.go("/api/member/session", { headers: page })).status).toBe(200);

    // Her sign-in ends (here, "Sign out on every device" from her phone) with her page still up, and Bo signs in on that computer.
    await env.DB.prepare("DELETE FROM member_sessions").run();
    b.jar = new Map((await join(CONTACT_B, "bo@example.org")).jar);
    const before = seen.length;
    for (const r of [
      await b.go("/api/member/session", { headers: page }),
      await b.go("/api/member/home", { headers: page }),
      await b.go("/api/member/call", { method: "POST", body: { about: "class", when: "any" }, headers: page }),
      await b.go("/api/member/checkin/draft", { method: "POST", body: {}, headers: page }),
      await b.go("/api/member/session", { headers: { "X-WCF-Page": "" } }),
    ]) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "someone_else" });
    }
    expect(seen.length).toBe(before);
    expect(calls[CONTACT_B].waiting).toBe(false);
    // Bo is still signed in, and his own page works.
    const bos = await mark();
    expect(bos).not.toBe(anns);
    expect((await b.go("/api/member/call", { method: "POST", body: { about: "class", when: "any" }, headers: { "X-WCF-Page": bos } })).status).toBe(200);

    // Ann signing in again is still Ann: the page she left open goes on working.
    b.jar = hers;
    expect((await b.post("/api/member/signin", { email: "ann@example.org", password: GOOD_PW })).body).toEqual({ next: "home" });
    expect((await b.go("/api/member/session", { headers: page })).status).toBe(200);
  });

  it("each member gets their own class, re-shaped, with nothing about anyone else", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const classA = await (await a.go("/api/member/class")).json<Record<string, unknown>>();
    const classB = await (await b.go("/api/member/class")).json<Record<string, unknown>>();
    expect(Object.keys(classA).sort()).toEqual(["checkins", "cohort", "workbookUrl"]);
    expect(Object.keys(classA.cohort as object).sort()).toEqual(["endDate", "joinUrl", "name", "sessions", "startDate", "state", "team", "teamChatUrl", "time", "zoomTestedOn"]);
    expect(classA).toMatchObject({
      cohort: { name: "Cohort 9", state: "active", time: "7:00 to 8:30 PM ET", joinUrl: "https://us06web.zoom.us/w/123?tk=ANN", team: "Bravo", zoomTestedOn: "2026-11-30",
        sessions: [{ week: 1, title: "Understanding Resilience and Support", date: "2026-12-01" }, { week: 2, title: "Gratitude and Strengths", date: "2026-12-08" }] },
      checkins: [{ label: "3-month check-in", due: "2027-03-01", state: "later" }],
      workbookUrl: "https://warriorschoice.org/wp-content/uploads/2026/07/Workbook.pdf",
    });
    for (const s of (classA.cohort as { sessions: object[] }).sessions) expect(Object.keys(s).sort()).toEqual(["canRate", "date", "rating", "title", "week", "when"]);
    expect((classA.checkins as object[]).map((k) => Object.keys(k).sort())).toEqual([["due", "label", "state"]]);
    expect(JSON.stringify(classA)).not.toMatch(/Pat Staff|Bo Example|FACILT|leak|score|resultId|tk=BO/);
    expect((classB.cohort as { joinUrl: string }).joinUrl).toContain("tk=BO");
    expect(seen.filter((s) => s.url.includes("/class")).map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
  });

  it("the course is the same for everyone, and Salesforce isn't told who asked", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    expect(await (await a.go("/api/member/course")).json()).toEqual({
      weeks: [{ week: 1, title: "Understanding Resilience and Support" }, { week: 2, title: "Gratitude and Strengths" }],
      workbookUrl: "https://warriorschoice.org/wp-content/uploads/2026/07/Workbook.pdf",
    });
    const asked = seen.filter((s) => s.url.includes("/course"));
    expect(asked).toHaveLength(1);
    expect(new URL(asked[0].url).search).toBe("");
    expect((await new Browser(e).go("/api/member/course")).status).toBe(401);
  });

  it("other members come back as first name and last initial, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const b = await join(CONTACT_B, "bo@example.org");
    const ra = await a.go("/api/member/classmates");
    const raw = await ra.text();
    expect(JSON.parse(raw)).toEqual({ classmates: [{ name: "Bo E.", team: "Alpha", photo: null }, { name: "Di", team: null, photo: null }] });
    expect(raw).not.toMatch(/Example|003WK|a1OWK|LEAK|@|555|img/);
    const ga = await a.go("/api/member/graduates");
    const graw = await ga.text();
    expect(JSON.parse(graw)).toEqual({ graduate: true, graduates: [{ name: "Bo E.", classOf: "2026-03", photo: null }, { name: "Eve F.", classOf: null, photo: null }] });
    expect(graw).not.toMatch(/Example|003WK|555|phone/);
    // Not finished: nobody is listed, even if Salesforce sent names.
    expect(await (await b.go("/api/member/graduates")).json()).toEqual({ graduate: false, graduates: [] });
    for (const p of ["/classmates", "/graduates"])
      expect(seen.filter((s) => s.url.includes(p)).map((s) => new URL(s.url).searchParams.get("contact")), p)
        .toEqual(p === "/graduates" ? [CONTACT_A, CONTACT_B] : [CONTACT_A]);
    expect((await new Browser(e).go("/api/member/classmates")).status).toBe(401);
    expect((await new Browser(e).go("/api/member/graduates")).status).toBe(401);
  });

  it("one-on-one training: a handler sees their own, and someone else's session or dog is refused", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    type Mine = { dogs: { ref: string; name: string }[]; sessions: { ref: string; ask: string }[] };
    const his = await (await b.go("/api/member/training-sessions")).json<Mine>(), raw = await (await a.go("/api/member/training-sessions")).text(), hers = JSON.parse(raw) as Mine;
    expect([hers.dogs[0].name, hers.sessions.map((s) => s.ask)]).toEqual(["Dog A", ["For AAAAAA"]]);
    expect(unsealed(hers)).not.toMatch(/LEAK|003WK|a0XWK|BBB/);
    const from = `/api/member/training-sessions/${his.sessions[0].ref}`;
    expect((await a.post(`${from}/cancel`, {})).status).toBe(404);
    expect((await a.post(`${from}/seen`, {})).status).toBe(404);
    expect((await a.post(`${from}/time`, { days: [], times: [] })).status).toBe(404);
    expect((await a.post("/api/member/training-sessions", { dog: his.dogs[0].ref, topics: ["Heel"], ask: "", days: [], times: [] })).status).toBe(400);
    expect((await a.go(`/api/member/training-sessions?contact=${CONTACT_B}`)).status).toBe(400);
    expect(seen.some((s) => s.url.includes("wcfmembertrainsession") && s.method === "POST")).toBe(false);
  });

  it("class dates: a member sees and changes their own, and names nobody", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const raw = await (await a.go("/api/member/class-dates")).text();
    expect(JSON.parse(raw)).toEqual({ state: "offered", from: "2027-01-05", to: "2027-04-01", start: "2027-02-02", dayTime: "Tuesdays, 7 PM", classes: [{ start: "2027-02-02", dayTime: "Tuesdays, 7 PM" }] });
    expect(raw).not.toMatch(/LEAK|003WK|placeInLine|seats/);
    const day = todayEt();
    for (const k of ["contact", "contactId", "id", "cohort"]) {
      for (const [p, b] of [["", { from: null, to: null }], ["/answer", { start: "2027-02-02", yes: true }], ["/leave", { start: "2027-02-02" }]] as const) {
        expect((await a.post(`/api/member/class-dates${p}`, { ...b, [k]: CONTACT_B })).status, `${p} ${k}`).toBe(400);
        expect((await a.post(`/api/member/class-dates${p}?${k}=${CONTACT_B}`, b)).status, `${p} ?${k}`).toBe(400);
      }
      expect((await a.go(`/api/member/class-dates?${k}=${CONTACT_B}`)).status).toBe(400);
    }
    for (const b of [{ from: day, to: null }, { from: "2020-01-01", to: day }, { from: "2027-02-31", to: "2027-03-31" }, { from: day, to: "2099-01-01" }, { from: 5, to: day }]) expect((await a.post("/api/member/class-dates", b)).body, JSON.stringify(b)).toEqual({ error: "bad_dates" });
    expect((await a.go(`/api/member/class-dates/${CONTACT_B}`)).status).toBe(404);
    expect(seen.some((s) => s.url.includes("/class-dates/") && s.method === "POST")).toBe(false);
    // Bo's class day, answered by Ann: refused, and hers is unchanged.
    expect(await a.post("/api/member/class-dates/answer", { start: "2027-03-02", yes: true })).toEqual({ status: 409, body: { error: "class_changed" } });
    expect((await a.post("/api/member/class-dates", { from: day, to: day })).body).toMatchObject({ from: day, to: day });
    expect((await a.post("/api/member/class-dates/answer", { start: "2027-02-02", yes: true })).body).toMatchObject({ state: "booked", from: null, classes: [] });
    expect((await a.post("/api/member/class-dates/leave", { start: "2027-02-02" })).body).toMatchObject({ state: "waiting", start: null });
    const sent = seen.filter((s) => s.url.includes("/class-dates/") && s.method === "POST").map((s) => (JSON.parse(s.body!) as { contact: string }).contact);
    expect(new Set(sent)).toEqual(new Set([CONTACT_A]));
    expect(dates[CONTACT_B]).toEqual(datesRecord(CONTACT_B, "2027-03-02"));
    // The activity log says which step, never the dates.
    const rows = (await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action LIKE 'member.class_dates%' ORDER BY id").all()).results;
    expect(rows.map((r) => [r.action, r.outcome])).toEqual([["member.class_dates.yes", "denied"], ["member.class_dates.pick", "ok"], ["member.class_dates.yes", "ok"], ["member.class_dates.leave", "ok"]]);
    expect(JSON.stringify(rows)).not.toContain(day);
    // An answer about someone else is never shown.
    dates[CONTACT_A] = datesRecord(CONTACT_B, "2027-03-02");
    const wrong = await a.go("/api/member/class-dates");
    expect([wrong.status, await wrong.text()]).toEqual([502, '{"error":"salesforce_unavailable"}']);
    datesAnswer = () => json(datesRecord(CONTACT_B, "2027-03-02"));
    expect((await a.post("/api/member/class-dates", { from: null, to: null })).status).toBe(502);
  });

  it("time on a form is saved for the session's Contact, and carries no answer", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), good = { form: "Baseline", parts: { pcl5: 42 }, done: false };
    for (const k of ["contact", "contactId", "id"]) {
      expect((await a.post("/api/member/form-time", { ...good, [k]: CONTACT_B })).status, k).toBe(400);
      expect((await a.post(`/api/member/form-time?${k}=${CONTACT_B}`, good)).status, `?${k}`).toBe(400);
    }
    expect((await a.post("/api/member/form-time", { ...good, parts: { pcl5: "often" } })).status).toBe(400);
    expect(times).toEqual([]);
    expect(await a.post("/api/member/form-time", good)).toEqual({ status: 200, body: { ok: true } });
    expect(times).toEqual([{ contact: CONTACT_A, ...good }]);
    expect((await a.go("/api/member/form-time")).status).toBe(404);
    // Someone in no program can't see check-ins or class dates, but anyone with an account may apply for a dog.
    const s = await join(CONTACT_S, "sam@example.org");
    expect((await s.go("/api/member/class-dates")).status).toBe(404);
    expect((await s.post("/api/member/class-dates", { from: null, to: null })).status).toBe(404);
    expect((await s.post("/api/member/form-time", good)).status).toBe(404);
    expect((await s.post("/api/member/form-time", { ...good, form: "Service dog application" })).status).toBe(200);
    const out = new Browser(e);
    expect([(await out.go("/api/member/class-dates")).status, (await out.post("/api/member/class-dates", { from: null, to: null })).status, (await out.post("/api/member/form-time", good)).status]).toEqual([401, 401, 401]);
  });

  it("refuses every way of naming someone else's record", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "contact_id", "id", "Contact", "contact%5B%5D"]) {
      for (const p of ["home", "session", "class", "course", "classmates", "graduates", "call", "class.ics", "checkin", "checkin/past", "photo", "photo/status", "me", "events", "volunteering", "table", "hours", "hours/certificate/all.pdf"]) expect((await a.go(`/api/member/${p}?${k}=${CONTACT_B}`)).status, `${p} ${k}`).toBe(400);
    }
    for (const p of [`/api/member/home/${CONTACT_B}`, `/api/member/${CONTACT_B}`, `/api/member/person/${CONTACT_B}`, `/api/member/home/../person/${CONTACT_B}`,
      `/api/member/class/${CONTACT_B}`, `/api/member/course/${CONTACT_B}`, `/api/member/classmates/${CONTACT_B}`, `/api/member/graduates/${CONTACT_B}`,
      `/api/member/call/${CONTACT_B}`, `/api/member/rate/${CONTACT_B}`, `/api/member/class.ics/${CONTACT_B}`, `/api/member/checkin/${CONTACT_B}`,
      `/api/member/checkin/form/${CONTACT_B}`, `/api/member/checkin/past/${CONTACT_B}`, `/api/member/checkin/draft/${CONTACT_B}`, `/api/member/me/${CONTACT_B}`, `/api/member/events/${CONTACT_B}`, `/api/member/volunteering/${CONTACT_B}`, `/api/member/table/${CONTACT_B}`, `/api/member/table/photo/${CONTACT_B}`, `/api/member/hours/${CONTACT_B}`,
      `/api/member/photo/${CONTACT_B}`, `/api/member/photo/status/${CONTACT_B}`, `/api/member/photo/of/${CONTACT_B}`, `/api/member/photo/of/${photoDoc(1)}`]) {
      expect([401, 404], p).toContain((await a.go(p)).status);
    }
    expect((await a.go("/api/member/home", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect((await a.go("/api/member/class", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect((await a.go("/api/member/classmates", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect((await a.go("/api/member/graduates", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    // The two things a member can send name no one: a Contact in the body or the query is refused before Salesforce is asked.
    for (const k of ["contact", "contactId", "Contact", "id"]) {
      expect((await a.go("/api/member/call", { method: "POST", body: { about: "class", when: "any", [k]: CONTACT_B } })).status, `call ${k}`).toBe(400);
      expect((await a.go("/api/member/rate", { method: "POST", body: { week: 1, rating: 4, [k]: CONTACT_B } })).status, `rate ${k}`).toBe(400);
      expect((await a.go(`/api/member/call?${k}=${CONTACT_B}`, { method: "POST", body: { about: "class", when: "any" } })).status, `call ?${k}`).toBe(400);
      expect((await a.go(`/api/member/rate?${k}=${CONTACT_B}`, { method: "POST", body: { week: 1, rating: 4 } })).status, `rate ?${k}`).toBe(400);
      for (const r of ["draft", "submit"]) {
        expect((await a.go(`/api/member/checkin/${r}`, { method: "POST", body: { wave: "3-Month", step: 1, answers: {}, [k]: CONTACT_B } })).status, `checkin ${r} ${k}`).toBe(400);
        expect((await a.go(`/api/member/checkin/${r}?${k}=${CONTACT_B}`, { method: "POST", body: { wave: "3-Month", step: 1, answers: {} } })).status, `checkin ${r} ?${k}`).toBe(400);
      }
    }
    expect(ck.saves).toEqual([]);
    // A photo is saved for the session's Contact only: naming anyone is refused.
    expect((await call(e, `${APP}/api/member/photo?contact=${CONTACT_B}`, { method: "POST", write: true, cookie: cookie(a), body: testJpeg(200, 200), headers: { "content-type": "image/jpeg" } })).status).toBe(400);
    expect(pf.calls.filter((x) => x.route.startsWith("POST"))).toEqual([]);
    expect(await (await a.go("/api/member/class", { headers: { "X-Contact-Id": CONTACT_B } })).json()).toMatchObject({ cohort: { joinUrl: expect.stringContaining("tk=ANN") } });
    // Headers and extra cookies change nothing.
    a.jar.set("contact", CONTACT_B);
    expect(await (await a.go("/api/member/home", { headers: { "X-Contact-Id": CONTACT_B } })).json()).toMatchObject({ firstName: "Ann" });
    expect(seen.some((s) => s.url.includes(CONTACT_B))).toBe(false);
  });

  it("a check-in is read and saved for the session's own Contact, re-shaped, and logged without answers", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const raw = await (await a.go("/api/member/checkin")).text();
    const ra = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(ra).sort()).toEqual(["consent", "draft", "due", "intake", "label", "sections", "state", "wave"]);
    expect(ra).toMatchObject({ state: "open", wave: "3-Month", label: "3-month check-in", due: "2027-03-01", intake: false, consent: null, draft: { step: 2, intake: null } });
    const draft = ra.draft as { answers: Record<string, unknown[]> };
    expect(draft.answers.pcl5).toEqual([4, 3, ...Array(18).fill(null)]);
    expect(draft.answers.who5).toEqual(Array(5).fill(null));
    expect((ra.sections as { key: string; items: string[] }[]).map((x) => [x.key, x.items.length]))
      .toEqual([["pcl5", 20], ["who5", 5], ["cdrisc", 10], ["cope", 28], ["ders", 18], ["mspss", 12], ["gad7", 7]]);
    expect(raw).not.toMatch(/LEAK|leak|score|High Risk|003WK|resultId|draftId/);
    expect(await (await b.go("/api/member/checkin")).json()).toMatchObject({
      state: "open", wave: "Baseline", label: "Intake check-in", intake: true, draft: null,
      consent: { needPhone: true, branches: ["Army", "Navy", "Law Enforcement"], privacy: "Made-up privacy line." },
    });
    expect(ck.asked).toEqual([CONTACT_A, CONTACT_B]);

    const answers = { pcl5: [4, 4, 4], gad7: [3, 3] };
    expect(await a.post("/api/member/checkin/draft", { wave: "3-Month", step: 3, answers })).toEqual({ status: 200, body: { state: "open" } });
    expect(await a.post("/api/member/checkin/submit", { wave: "3-Month", step: 8, answers })).toEqual({ status: 200, body: { state: "received" } });
    expect(ck.saves.map((x) => [x.route, x.body.contact, x.body.wave, x.body.step])).toEqual([["draft", CONTACT_A, "3-Month", 3], ["submit", CONTACT_A, "3-Month", 8]]);
    expect(Object.keys(ck.saves[0].body).sort()).toEqual(["answers", "contact", "step", "wave"]);
    expect((ck.saves[0].body.answers as Record<string, unknown>).pcl5).toEqual([4, 4, 4, ...Array(17).fill(null)]);
    // The intake carries its own answers.
    const intake = { agree: true, research: "yes", veteran: "yes", branches: ["Army"], phone: "(555) 010-4321" };
    expect((await b.post("/api/member/checkin/draft", { wave: "Baseline", step: 1, answers: {}, intake })).status).toBe(200);
    expect(ck.saves[2].body).toMatchObject({ contact: CONTACT_B, wave: "Baseline", step: 1, intake });
    // Handed in: no more saving, and it reads as received.
    expect((await a.post("/api/member/checkin/draft", { wave: "3-Month", step: 1, answers })).body).toEqual({ error: "not_open" });
    expect(await (await a.go("/api/member/checkin")).json()).toEqual({ state: "received", wave: "3-Month", label: "3-month check-in" });
    // Naming someone else's check-in only asks Salesforce about the member's own, which isn't it.
    expect((await a.post("/api/member/checkin/draft", { wave: "Baseline", step: 0, answers: {}, intake: {} })).status).toBe(409);
    expect(ck.saves.filter((x) => x.body.contact === CONTACT_A).map((x) => x.body.wave)).toEqual(["3-Month", "3-Month"]);
    const log = (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'member.checkin%' ORDER BY id").all()).results;
    expect(log).toEqual([
      { action: "member.checkin.draft", record_id: CONTACT_A, outcome: "ok", detail: "3-Month" },
      { action: "member.checkin.submit", record_id: CONTACT_A, outcome: "ok", detail: "3-Month" },
      { action: "member.checkin.draft", record_id: CONTACT_B, outcome: "ok", detail: "Baseline" },
      { action: "member.checkin.draft", record_id: CONTACT_A, outcome: "denied", detail: "3-Month: not_open" },
      { action: "member.checkin.draft", record_id: CONTACT_A, outcome: "denied", detail: "Baseline: not_open" },
    ]);
    for (const r of ["/api/member/checkin", "/api/member/checkin/draft", "/api/member/checkin/submit"])
      expect((await new Browser(e).go(r, r.endsWith("checkin") ? {} : { method: "POST", body: { wave: "3-Month", step: 0, answers: {} } })).status, r).toBe(401);
    // Writes need the app's header, like every other write.
    expect((await a.go("/api/member/checkin/draft", { method: "POST", body: { wave: "3-Month", step: 0, answers: {} }, write: false })).status).toBe(403);
  });

  it("past check-ins are the session's own Contact's, re-shaped to the letter and nothing else", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const raw = await (await a.go("/api/member/checkin/past")).text();
    expect(JSON.parse(raw)).toEqual({
      checkins: [
        { label: "30-day check-in", on: "2026-12-30", shortened: true, parts: [
          { title: null, area: null, blocks: [{ p: "Hello Ann," }] }, { title: "Resilience", area: "Resilience", blocks: [{ p: "Made-up line for Ann." }] },
        ] },
        { label: "Intake check-in", on: "2026-10-01", shortened: false, parts: null },
      ],
      lessons: [{ key: "sample-lesson", title: "Sample lesson", week: 1, areas: ["Resilience"], parts: [{ title: null, area: null, blocks: [{ p: "Made-up words." }] }] }],
    });
    expect(raw).not.toMatch(/LEAK|leak|High Risk|call within/);
    const bo = await (await b.go("/api/member/checkin/past", { headers: { "X-Contact-Id": CONTACT_A } })).text();
    expect(bo).toContain("Hello Bo.");
    expect(bo).not.toContain("Ann");
    expect(ck.asked).toEqual([CONTACT_A, CONTACT_B]);
    expect((await a.go("/api/member/checkin/past", { method: "POST", body: { contact: CONTACT_B } })).status).toBe(404);
    expect((await new Browser(e).go("/api/member/checkin/past")).status).toBe(401);
    for (const lie of [CONTACT_B, ""]) {
      ck.lie = lie;
      const r = await a.go("/api/member/checkin/past");
      expect([r.status, await r.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
    }
  });

  it("shows and saves no check-in when Salesforce answers for a different or unnamed record", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const lie of [CONTACT_B, ""]) {
      ck.lie = lie;
      const r = await a.go("/api/member/checkin");
      expect(r.status).toBe(502);
      expect(await r.text()).not.toMatch(/Made-up|3-Month/);
      expect((await a.post("/api/member/checkin/draft", { wave: "3-Month", step: 1, answers: {} })).status).toBe(502);
    }
  });

  it("\"Ask WCF to call me\" asks for the session's own Contact, with two fixed choices, a note and a number if they add them", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    expect(await (await a.go("/api/member/call")).json()).toEqual({ waiting: false, askedOn: null, phoneEnding: "4321" });
    for (const bad of [{}, { about: "class" }, { about: "class", when: "any", details: "please call" }, { about: "class", when: "any", note: 5 }, { about: "class", when: "any", note: "x".repeat(1001) }, { about: "class", when: "any", phone: "call me" }, { about: "class", when: "any", phone: null }, { about: "I am not ok", when: "any" }, { about: "class", when: "now" },
      { about: ["class"], when: "any" }, [], "class"]) {
      expect((await a.go("/api/member/call", { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    }
    const r = await a.post("/api/member/call", { about: "checkin", when: "evening" });
    expect(r).toEqual({ status: 200, body: { waiting: true, askedOn: "2026-12-21", phoneEnding: "4321", created: true, support: false } });
    expect((await a.post("/api/member/call", { about: "other", when: "any" })).body).toMatchObject({ waiting: true, created: false });
    // The note goes to Salesforce cleaned up and doesn't come back; the number goes in the form WCF keeps.
    expect(await a.post("/api/member/call", { about: "dog", when: "any", note: " hard\u0007day \r\n", phone: "352.555.0143" })).toEqual({ status: 200, body: { waiting: true, askedOn: "2026-12-21", phoneEnding: "4321", created: false, support: true } });
    expect((await a.post("/api/member/call", { about: "dog", when: "any", note: "hard day" })).body).toMatchObject({ support: true });
    expect(await a.post("/api/member/call", { about: "dog", when: "any", note: "one too many" })).toEqual({ status: 409, body: { error: "note_full" } });
    // Bo's request is his own.
    expect(await (await b.go("/api/member/call")).json()).toMatchObject({ waiting: false });
    const posts = seen.filter((s) => s.url.endsWith("/wcfmember/v1/call") && s.method === "POST");
    expect(posts.map((s) => JSON.parse(s.body!))).toEqual([{ contact: CONTACT_A, about: "checkin", when: "evening" }, { contact: CONTACT_A, about: "other", when: "any" },
      { contact: CONTACT_A, about: "dog", when: "any", note: "hard day", phone: "(352) 555-0143" }, { contact: CONTACT_A, about: "dog", when: "any", note: "hard day" }, { contact: CONTACT_A, about: "dog", when: "any", note: "one too many" }]);
    expect(seen.filter((s) => s.url.includes("/wcfmember/v1/call?")).map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
    const log = (await env.DB.prepare("SELECT action, record_id, detail FROM audit_log WHERE action IN ('member.call', 'member.phone') ORDER BY id").all()).results;
    // The steps only: never the note, that it had a watch phrase in it, or the number.
    const step = (action: string, detail: string) => ({ action, record_id: CONTACT_A, detail });
    expect(log).toEqual([step("member.call", "asked for a call"), step("member.call", "already waiting"), step("member.call", "already waiting"), step("member.phone", "saved a phone number"), step("member.call", "already waiting")]);
    expect((await new Browser(e).go("/api/member/call")).status).toBe(401);
    // A wrong or unnamed answer shows nothing.
    for (const bad of [{ waiting: true, askedOn: "2026-12-21", phoneEnding: "4321", contactId: CONTACT_B }, { waiting: true }]) {
      vi.restoreAllMocks();
      outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json(bad)));
      expect((await a.go("/api/member/call")).status).toBe(502);
      expect((await a.go("/api/member/call", { method: "POST", body: { about: "class", when: "any" } })).status).toBe(502);
    }
  });

  it("a member's own phone number goes on their own Contact, and only its end comes back", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    expect(await (await a.go("/api/member/phone")).json()).toEqual({ phoneEnding: "4321" });
    for (const [bad, error] of [[{}, "bad_request"], [{ phone: "call me" }, "own_phone"], [{ phone: 3525550143 }, "own_phone"], [{ phone: "555-0100" }, "own_phone"], [{ phone: "352-555-0143", contact: CONTACT_B }, "bad_request"], [{ phone: "352-555-0143", contactId: CONTACT_B }, "bad_request"], [[], "bad_request"]] as const) {
      expect(await a.post("/api/member/phone", bad), JSON.stringify(bad)).toEqual({ status: 400, body: { error } });
    }
    expect((await a.post(`/api/member/phone?contact=${CONTACT_B}`, { phone: "352-555-0143" })).status).toBe(400);
    expect((await a.go(`/api/member/phone?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`/api/member/phone/${CONTACT_B}`)).status).toBe(404);
    expect(await a.post("/api/member/phone", { phone: "+1 352 555 0143" })).toEqual({ status: 200, body: { phoneEnding: "0143" } });
    expect(await a.post("/api/member/phone", { phone: "+44 20 7946 0958" })).toEqual({ status: 200, body: { phoneEnding: "0958" } });
    expect(seen.filter((s) => s.url.endsWith("/wcfmember/v1/phone")).map((s) => JSON.parse(s.body!))).toEqual([{ contact: CONTACT_A, phone: "(352) 555-0143" }, { contact: CONTACT_A, phone: "+442079460958" }]);
    expect((await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.phone'").all()).results).toEqual(Array(2).fill({ record_id: CONTACT_A, detail: "saved a phone number" }));
    expect((await new Browser(e).go("/api/member/phone")).status).toBe(401);
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json({ contactId: CONTACT_B, phoneEnding: "9999" })));
    expect((await a.go("/api/member/phone")).status).toBe(502);
    expect((await a.go("/api/member/phone", { method: "POST", body: { phone: "352-555-0143" } })).status).toBe(502);
  });

  it("a session rating goes with a one-way key, never the Contact, and only for the member's own class", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    await a.go("/api/member/class");
    await b.go("/api/member/class");
    const keys = seen.filter((s) => s.url.includes("/wcfmember/v1/class?")).map((s) => new URL(s.url).searchParams.get("rater")!);
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(keys[0]).not.toBe(keys[1]);
    expect((await a.post("/api/member/rate", { week: 2, rating: 5 }))).toEqual({ status: 200, body: { week: 2, rating: 5 } });
    expect(rated).toEqual([{ contact: CONTACT_A, rater: keys[0], week: 2, rating: 5 }]);
    expect(JSON.stringify(rated)).not.toContain(CONTACT_B);
    // The key doesn't change between visits, so tapping again changes the one rating.
    await a.go("/api/member/class");
    expect(new URL(seen.filter((s) => s.url.includes("/wcfmember/v1/class?")).at(-1)!.url).searchParams.get("rater")).toBe(keys[0]);
    for (const bad of [{ week: 0, rating: 3 }, { week: 8, rating: 3 }, { week: 1.5, rating: 3 }, { week: "1", rating: 3 }, { week: 1, rating: 0 }, { week: 1, rating: 6 },
      { week: 1, rating: "5" }, { week: 1 }, { week: 1, rating: 3, rater: keys[1] }, { week: 1, rating: 3, comment: "x" }]) {
      expect((await a.go("/api/member/rate", { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await a.post("/api/member/rate", { week: 6, rating: 4 })).toEqual({ status: 409, body: { error: "not_yet" } });
    expect(await a.post("/api/member/rate", { week: 7, rating: 4 })).toEqual({ status: 409, body: { error: "too_late" } });
    const log = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.rate'").all()).results;
    expect(log).toEqual([{ detail: null }]);
    expect((await new Browser(e).go("/api/member/rate", { method: "POST", body: { week: 1, rating: 4 } })).status).toBe(401);
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json({ contactId: CONTACT_B, week: 2, rating: 5 })));
    expect((await a.go("/api/member/rate", { method: "POST", body: { week: 2, rating: 5 } })).status).toBe(502);
  });

  it("the calendar file holds only the member's own dates ahead, with no program, topic or Zoom link", async () => {
    const seen = salesforce();
    const day = (n: number) => new Date(Date.parse(`${todayEt()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const mine = classRecord(CONTACT_A, "ANN");
    classes[CONTACT_A] = { ...mine, cohort: { ...mine.cohort, sessions: [{ week: 1, date: day(-7) }, { week: 2, date: day(7) }, { week: 3, date: day(14) }] } };
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const r = await a.go("/api/member/class.ics");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/calendar");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="wcf-class.ics"');
    const ics = await r.text();
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain(`DTSTART;TZID=America/New_York:${day(7).replace(/-/g, "")}T190000`);
    expect(ics).toContain("DURATION:PT90M");
    expect(ics).toContain(`${APP}/member/class`);
    expect(ics).not.toMatch(/Cohort 9|Resilien|Understanding|Gratitude|zoom\.us|tk=|Bravo|chat\.google|003WK|Pat Staff/i);
    // Bo's class is all in the past: nothing to add.
    expect([(await b.go("/api/member/class.ics")).status]).toEqual([404]);
    expect(seen.filter((s) => s.url.includes("/wcfmember/v1/class?")).map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
    expect((await new Browser(e).go("/api/member/class.ics")).status).toBe(401);
    classes[CONTACT_A] = classRecord(CONTACT_B, "BO");
    expect((await a.go("/api/member/class.ics")).status).toBe(502);
  });

  it("shows nothing when Salesforce answers with a different or unnamed record", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const bad of [record(CONTACT_B, "Bo"), { ...record(CONTACT_A, "Ann"), contactId: undefined }, { ...record(CONTACT_A, "Ann"), contactId: CONTACT_A.slice(0, 15) }, [], "x"]) {
      answers[CONTACT_A] = bad;
      const r = await a.go("/api/member/home");
      expect(r.status).toBe(502);
      expect(await r.json()).toEqual({ error: "salesforce_unavailable" });
    }
  });

  it("lists no one when Salesforce answers for a different or unnamed record", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const bad of [matesRecord(CONTACT_B), { ...matesRecord(CONTACT_A), contactId: undefined }, [], "x", null]) {
      mates[CONTACT_A] = bad;
      grads[CONTACT_A] = bad === null || typeof bad !== "object" || Array.isArray(bad) ? bad : { ...gradsRecord(CONTACT_A, true), contactId: (bad as { contactId?: string }).contactId };
      for (const p of ["classmates", "graduates"]) {
        const r = await a.go(`/api/member/${p}`);
        expect(r.status, p).toBe(502);
        expect(await r.json()).toEqual({ error: "salesforce_unavailable" });
      }
    }
  });

  it("shows no class when Salesforce answers with a different or unnamed record", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const bad of [classRecord(CONTACT_B, "BO"), { ...classRecord(CONTACT_A, "ANN"), contactId: undefined }, { ...classRecord(CONTACT_A, "ANN"), contactId: CONTACT_A.slice(0, 15) }, [], "x", null]) {
      classes[CONTACT_A] = bad;
      const r = await a.go("/api/member/class");
      expect(r.status).toBe(502);
      expect(await r.json()).toEqual({ error: "salesforce_unavailable" });
    }
  });

  it("another member's session cookie can't be guessed or mixed in", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const none = new Browser(e);
    expect((await none.go("/api/member/home")).status).toBe(401);
    none.jar.set("__Host-wcf_member", "x".repeat(43));
    expect((await none.go("/api/member/home")).status).toBe(401);
    // The stored hash is not the cookie.
    const row = await env.DB.prepare("SELECT id_hash FROM member_sessions").first<{ id_hash: string }>();
    none.jar.set("__Host-wcf_member", row!.id_hash);
    expect((await none.go("/api/member/home")).status).toBe(401);
    none.jar.set("__Host-wcf_member", a.jar.get("__Host-wcf_device")!);
    expect((await none.go("/api/member/home")).status).toBe(401);
  });

  it("a member's cookie opens nothing on the staff side, and a staff cookie nothing on the member side", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const paths: [string, string][] = [["GET", "session"], ["GET", "home"], ["GET", "work"], ["GET", `person/${CONTACT_A}`], ["GET", `person/${CONTACT_B}`], ["POST", "people"], ["GET", "participants"],
      ["GET", "resiliency"], ["GET", "k9"], ["GET", "summary/resiliency"], ["GET", "systems"], ["GET", "staff"], ["POST", `outreach/${CONTACT_A}`], ["POST", `assign/${CONTACT_A}`],
      ["POST", `followup/${CONTACT_A}`], ["GET", "accounts/review"], ["POST", `accounts/invite/${CONTACT_B}`], ["POST", `accounts/review/${"x".repeat(43)}/close`],
      ["GET", "after-course/binders"], ["POST", "after-course/binders/a1PWK0000000AAAAAA"], ["GET", `after-course/person/${CONTACT_B}`]];
    // The member's own cookie value, also under the staff cookie's name.
    a.jar.set("__Host-wcf_session", a.jar.get("__Host-wcf_member")!);
    for (const [method, p] of paths) expect((await a.go(`/api/${p}`, method === "POST" ? { method, body: { q: "ann" } } : {})).status, p).toBe(401);
    expect(seen.some((s) => s.url.includes("/wcfapp/"))).toBe(false);

    const cookie = await staff();
    expect((await call(e, `${APP}/api/session`, { cookie })).status).toBe(200);
    expect((await call(e, `${APP}/api/member/home`, { cookie })).status).toBe(401);
    expect((await call(e, `${APP}/api/member/home`, { cookie: cookie.replace("wcf_session", "wcf_member") })).status).toBe(401);
  });

  it("signs the service user in once, keeps its token sealed, and signs in again when it ends", async () => {
    forgetHeldToken();
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    await a.go("/api/member/home");
    await a.go("/api/member/home");
    expect(tokens).toBe(1);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM app_state").all()).results)).not.toContain("svc-1");
    vi.restoreAllMocks();
    let first = true;
    outside((u) => {
      if (u.pathname === "/services/oauth2/token") return json({ access_token: "svc-new" });
      if (first) { first = false; return json([{ errorCode: "INVALID_SESSION_ID" }], 401); }
      return json(record(CONTACT_A, "Ann"));
    });
    expect((await a.go("/api/member/home")).status).toBe(200);
    expect(seen.length).toBeGreaterThan(0);
  });

  it("says so plainly when the Salesforce side isn't connected yet", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const off = { ...e, SF_MEMBER_CLIENT_SECRET: undefined };
    const r = await call(off, `${APP}/api/member/home`, { cookie: `__Host-wcf_member=${a.jar.get("__Host-wcf_member")}` });
    expect([r.status, await r.json()]).toEqual([503, { error: "not_connected" }]);
  });
});

describe("Messages from WCF: only a person's own", () => {
  const read = (b: Browser, body: unknown = { to: "2026-12-24T15:00:00Z" }, write = true) => b.go("/api/member/from-wcf/read", { method: "POST", body, write });

  it("shows each member their own, without who wrote it or what it was about", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    for (const [who, contact] of [[a, CONTACT_A], [b, CONTACT_B]] as const) {
      expect(await (await who.go("/api/member/from-wcf")).json()).toEqual({ unread: 1, missing: 2, messages: [{ on: "2026-12-24T15:00:00Z", text: `For ${contact}`, seen: false }] });
      expect((await read(who)).status).toBe(200);
      expect(wcfReads.at(-1)).toEqual({ contact, to: "2026-12-24T15:00:00Z" });
    }
  });

  it("refuses someone else's, however they are named", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    wcfReads.length = 0;
    for (const k of ["contact", "contactId", "id"]) {
      expect((await a.go(`/api/member/from-wcf?${k}=${CONTACT_B}`)).status, k).toBe(400);
      expect((await read(a, { to: "2026-12-24T15:00:00Z", [k]: CONTACT_B })).status, k).toBe(400);
    }
    for (const bad of [{}, { to: "2026-12-24" }, { to: "2026-13-45T99:00:00Z" }, { to: 5 }]) expect((await read(a, bad)).status).toBe(400);
    expect((await read(a, undefined, false)).status).toBe(403);
    expect(wcfReads).toEqual([]);
    expect((await new Browser(e).go("/api/member/from-wcf")).status).toBe(401);
    wcfAnswerFor = CONTACT_B;
    expect((await a.go("/api/member/from-wcf")).status).toBe(502);
    expect((await read(a)).status).toBe(502);
    wcfAnswerFor = null;
  });
});

describe("Email me my link: a member's own open make-up, emailed again", () => {
  const send = (b: Browser, body: unknown = { week: 2 }) => b.go("/api/member/makeup-link", { method: "POST", body });

  it("asks for the session's own Contact, and never hands back the link or the address", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    for (const [who, contact] of [[a, CONTACT_A], [b, CONTACT_B]] as const) {
      const r = await send(who);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ week: 2, sent: true });
      expect(links.at(-1)).toEqual({ contact, week: 2 });
    }
    const log = await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.makeup-link'").all();
    expect(log.results).toHaveLength(2);
    expect(JSON.stringify(log.results)).not.toMatch(/LEAK|http/);
  });

  it("refuses every way of naming someone else, another address, or a week that has none", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "id", "email", "to"]) {
      expect((await send(a, { week: 2, [k]: CONTACT_B })).status, k).toBe(400);
      expect((await a.go(`/api/member/makeup-link?${k}=${CONTACT_B}`, { method: "POST", body: { week: 2 } })).status, `?${k}`).toBe(400);
    }
    for (const bad of [{}, { week: 0 }, { week: 7 }, { week: "2" }, { week: 1.5 }, { week: null }]) expect((await send(a, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await a.go("/api/member/makeup-link", { method: "POST", body: { week: 2 }, write: false })).status).toBe(403);
    expect((await a.go("/api/member/makeup-link")).status).toBe(404);
    expect(links).toEqual([]);
    expect(await (await send(a, { week: 3 })).json()).toEqual({ error: "no_makeup" });
    linkAnswerFor = CONTACT_B;
    expect((await send(a)).status).toBe(502);
    expect((await new Browser(e).go("/api/member/makeup-link", { method: "POST", body: { week: 2 } })).status).toBe(401);
  });

  it("slows down soon, because each one is an email", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    expect([(await send(a)).status, (await send(a)).status, (await send(a)).status]).toEqual([200, 200, 429]);
    expect(links).toHaveLength(2);
  });
});

describe("class attendance: a member sees their own nights and nothing else", () => {
  const asked = (seen: { url: string }[]) => seen.filter((x) => x.url.includes("/wcfmember/v1/attendance/")).map((x) => new URL(x.url));

  it("each member gets their own, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const ra = await a.go("/api/member/attendance");
    const raw = await ra.text();
    expect(ra.status).toBe(200);
    expect(JSON.parse(raw)).toEqual({ nights: [
      // There: a make-up beside it is dropped.
      { week: 1, date: daysAgo(21), state: "present", makeup: null },
      // Open: its due time, how much is watched, and that finishing it keeps their place. Never a finished-on day, a link or what staff decided.
      { week: 2, date: daysAgo(14), state: "partial", makeup: { state: "open", due: IN_SIX_DAYS, required: true, watched: 91, watchedEnough: true, doneOn: null } },
      // Nothing recorded for anyone: said so, never "missed", and no make-up.
      { week: 3, date: daysAgo(7), state: "unrecorded", makeup: null },
    ] });
    // Tonight, a session still to come, a second row for a week, a week that isn't one, a date that isn't one and a state the app doesn't know: all dropped.
    expect(raw).not.toMatch(/minutes|88|joinedAt|LEAK|token|abcdef|worksheet|PRIVATE|Kept|outcome|link|Bo Example|roster|threshold|cohortId|enrollment|003WK|moved|today/);
    const rb = await (await b.go("/api/member/attendance")).json<{ nights: Record<string, unknown>[] }>();
    expect(rb.nights[0]).toEqual({ week: 1, date: daysAgo(21), state: "missed", makeup: { state: "done", due: null, required: false, watched: null, watchedEnough: false, doneOn: daysAgo(15) } });
    expect(asked(seen).map((u) => [u.pathname, u.search])).toEqual([
      ["/services/apexrest/wcfmember/v1/attendance/mine", `?contact=${CONTACT_A}`], ["/services/apexrest/wcfmember/v1/attendance/mine", `?contact=${CONTACT_B}`],
    ]);
    // Reading it leaves nothing in the activity log.
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%attend%'").first<{ n: number }>())!.n).toBe(0);
  });

  it("a class with no record on any night shows nothing at all, and neither does having no class", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    attendance[CONTACT_A] = { contactId: CONTACT_A, inClass: true, sessions: [1, 2, 3].map((week) => ({ week, date: daysAgo(30 - 7 * week), state: "no_data", makeup: null })) };
    expect(await (await a.go("/api/member/attendance")).json()).toEqual({ nights: [] });
    attendance[CONTACT_A] = { contactId: CONTACT_A, inClass: false, sessions: [{ week: 1, date: daysAgo(21), state: "absent" }] };
    expect(await (await a.go("/api/member/attendance")).json()).toEqual({ nights: [] });
  });

  it("refuses every way of naming someone else's attendance", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "contact_id", "id", "Contact", "contact%5B%5D", "cohort", "enrollment", "week"])
      expect((await a.go(`/api/member/attendance?${k}=${CONTACT_B}`)).status, k).toBe(400);
    for (const p of [`/api/member/attendance/${CONTACT_B}`, "/api/member/attendance/mine", "/api/member/attendance/cohort", `/api/member/attendance/cohort/${CONTACT_B}`,
      `/api/member/attendance/../attendance/${CONTACT_B}`]) {
      expect([401, 404], p).toContain((await a.go(p)).status);
    }
    expect((await a.go("/api/member/attendance", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect(asked(seen)).toEqual([]);
    // Headers and extra cookies change nothing: still the session's own Contact.
    a.jar.set("contact", CONTACT_B);
    const mine = await (await a.go("/api/member/attendance", { headers: { "X-Contact-Id": CONTACT_B } })).json<{ nights: { state: string }[] }>();
    expect(mine.nights[0].state).toBe("present");
    expect(seen.some((x) => x.url.includes(CONTACT_B))).toBe(false);
  });

  it("shows nothing when Salesforce answers for a different or unnamed record, or isn't there", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const bad of [attRecord(CONTACT_B, false), { ...attRecord(CONTACT_A, true), contactId: undefined }, { ...attRecord(CONTACT_A, true), contactId: CONTACT_A.slice(0, 15) }, [], "x", null]) {
      attendance[CONTACT_A] = bad;
      const r = await a.go("/api/member/attendance");
      expect(r.status).toBe(502);
      expect(await r.json()).toEqual({ error: "salesforce_unavailable" });
    }
    delete attendance[CONTACT_A];
    expect((await a.go("/api/member/attendance")).status).toBe(502);
    const off = { ...e, SF_MEMBER_CLIENT_SECRET: undefined };
    const r = await call(off, `${APP}/api/member/attendance`, { cookie: `__Host-wcf_member=${a.jar.get("__Host-wcf_member")}` });
    expect([r.status, await r.json()]).toEqual([503, { error: "not_connected" }]);
  });

  it("needs a member's sign-in: none, or a staff one, opens nothing", async () => {
    const seen = salesforce();
    expect((await new Browser(e).go("/api/member/attendance")).status).toBe(401);
    const cookie = await staff();
    expect((await call(e, `${APP}/api/member/attendance`, { cookie })).status).toBe(401);
    expect((await call(e, `${APP}/api/member/attendance`, { cookie: cookie.replace("wcf_session", "wcf_member") })).status).toBe(401);
    expect(asked(seen)).toEqual([]);
  });
});

describe("sign-in security: devices and passkeys are each member's own", () => {
  const list = async (b: Browser, what: "devices" | "passkeys") => ((await (await b.go(`/api/member/${what}`)).json()) as Record<string, { ref: string }[]>)[what];
  async function addKey(b: Browser, email: string, key: SoftPasskey) {
    const start = await b.post("/api/member/passkeys/add/start", { email, password: GOOD_PW });
    return b.post("/api/member/passkeys/add/finish", { credential: await key.create(start.body.options as Record<string, unknown>, APP) });
  }

  it("each member's lists hold only their own, and another member's refs match nothing", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const b = await join(CONTACT_B, "bo@example.org");
    const keyA = await SoftPasskey.make();
    expect((await addKey(a, "ann@example.org", keyA)).status).toBe(200);
    const [aDevices, aKeys] = [await list(a, "devices"), await list(a, "passkeys")];
    const [bDevices, bKeys] = [await list(b, "devices"), await list(b, "passkeys")];
    expect([aDevices.length, aKeys.length, bDevices.length, bKeys.length]).toEqual([1, 1, 1, 0]);
    expect(bDevices[0].ref).not.toBe(aDevices[0].ref);
    // B tries A's refs: nothing happens to A.
    expect((await b.post("/api/member/devices/signout", { ref: aDevices[0].ref })).status).toBe(404);
    expect((await b.post("/api/member/passkeys/remove", { ref: aKeys[0].ref })).status).toBe(404);
    expect((await a.go("/api/member/session")).status).toBe(200);
    expect(await list(a, "passkeys")).toHaveLength(1);
    // Adding needs the member's own address and password, not someone else's.
    expect((await b.post("/api/member/passkeys/add/start", { email: "ann@example.org", password: GOOD_PW })).body.error).toBe("bad_signin");
  });

  it("a passkey being added belongs to the member who started it, and a passkey signs in only as its own member", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const b = await join(CONTACT_B, "bo@example.org");
    const keyA = await SoftPasskey.make();
    // A starts adding; B's browser holds A's challenge cookie and answers it.
    const start = await a.post("/api/member/passkeys/add/start", { email: "ann@example.org", password: GOOD_PW });
    b.jar.set("__Host-wcf_passkey", a.jar.get("__Host-wcf_passkey")!);
    const r = await b.post("/api/member/passkeys/add/finish", { credential: await keyA.create(start.body.options as Record<string, unknown>, APP) });
    expect(r.body.error).toBe("passkey_expired");
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM member_passkeys").first<{ n: number }>())!.n).toBe(0);

    expect((await addKey(a, "ann@example.org", keyA)).status).toBe(200);
    await b.post("/api/member/passkeys/add/start", { email: "bo@example.org", password: GOOD_PW });
    const bHandle = (await env.DB.prepare("SELECT passkey_user FROM members WHERE contact_id = ?").bind(CONTACT_B).first<{ passkey_user: string }>())!.passkey_user;
    // A's passkey claiming to be B's account is refused.
    const c = new Browser(e);
    const s1 = await c.post("/api/member/passkey/start");
    expect((await c.post("/api/member/passkey/finish", { credential: await keyA.get(s1.body.options as Record<string, unknown>, APP, { userHandle: bHandle }) })).body.error).toBe("bad_passkey");
    // A's passkey opens A's account, whose data is A's.
    const s2 = await c.post("/api/member/passkey/start");
    expect((await c.post("/api/member/passkey/finish", { credential: await keyA.get(s2.body.options as Record<string, unknown>, APP) })).body).toEqual({ next: "home" });
    const home = await (await c.go("/api/member/home")).json<{ firstName: string }>();
    expect(home.firstName).toBe("Ann");
  });

  it("these routes take no query string, need a member sign-in, and a staff cookie opens none of them", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await a.go(`/api/member/devices?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`/api/member/passkeys?contact=${CONTACT_B}`)).status).toBe(400);
    const cookie = await staff();
    for (const [method, p] of [["GET", "devices"], ["GET", "passkeys"], ["POST", "devices/signout"], ["POST", "passkeys/remove"], ["POST", "passkeys/add/start"], ["POST", "passkeys/add/finish"]]) {
      const r = await call(e, `${APP}/api/member/${p}`, { method, cookie, write: method === "POST", body: method === "POST" ? JSON.stringify({ ref: "0".repeat(32) }) : undefined });
      expect(r.status, p).toBe(401);
    }
  });
});

describe("a member's application is theirs alone", () => {
  const P = "/api/member/application";
  const WRITES = ["save", "file/dd214/remove", "discard", "waiver", "submit", "finish", "unlock"];
  const body = { answers: GOOD, code: "FREE" };
  let sf: FakeSalesforce;
  const paying = { ...e, STRIPE_KEY: "sk_test_unit", MEMBER_APPLY: "1" };
  beforeEach(() => {
    sf = new FakeSalesforce();
    forgetForm();
    const st = new FakeStripe();
    outside((u, init) => sf.answer(u, init) ?? st.answer(u, init));
    Object.assign(sf.of(CONTACT_B), { status: "draft", answers: { ...GOOD, name: "Bo" }, files: [{ slot: "dd214", size: 1, type: "pdf" }] });
  });
  const upload = (b: Browser, query = "", headers = {}) => call(paying, `${APP}${P}/file/dd214${query}`, {
    method: "POST", write: true, cookie: `__Host-wcf_member=${b.jar.get("__Host-wcf_member")}`, body: APP_PDF, headers: { "content-type": "application/pdf", "Content-Length": String(APP_PDF.byteLength), ...headers },
  });

  it("no route takes someone else's Contact, wherever it is put", async () => {
    const a = await join(CONTACT_A, "ann@example.org", paying);
    const before = JSON.stringify(sf.of(CONTACT_B));
    for (const k of ["contact", "contactId", "id", "draftId"]) {
      expect((await a.go(`${P}?${k}=${CONTACT_B}`)).status, k).toBe(400);
      expect((await upload(a, `?${k}=${CONTACT_B}`)).status, k).toBe(400);
      for (const w of WRITES) expect((await a.go(`${P}/${w}?${k}=${CONTACT_B}`, { method: "POST", body })).status, w).toBe(400);
    }
    expect(sf.calls).toHaveLength(0);
    const claim = { ...body, contact: CONTACT_B, contactId: CONTACT_B, answers: { ...GOOD, contact: CONTACT_B, contactId: CONTACT_B } };
    for (const w of WRITES) await a.go(`${P}/${w}`, { method: "POST", body: claim, headers: { "X-Contact-Id": CONTACT_B } });
    expect((await upload(a, "", { "X-Contact-Id": CONTACT_B })).status).toBe(200);
    expect(await (await a.go(P)).json()).toMatchObject({ me: { firstName: CONTACT_A } });
    for (const p of [`${P}/${CONTACT_B}`, `${P}/state/${CONTACT_B}`, `${P}/form`, `${P}/paying`]) {
      // Not addresses at all: refused without the app's header, and not found with it.
      expect((await a.go(p, { write: false })).status, p).toBe(403);
      expect((await a.go(p, { write: true })).status, p).toBe(404);
    }
    expect(new Set(sf.calls.filter((x) => x.op !== "form").map((x) => x.contact))).toEqual(new Set([CONTACT_A]));
    expect(JSON.stringify(sf.calls)).not.toContain(CONTACT_B);
    expect(JSON.stringify(sf.of(CONTACT_B))).toBe(before);
  });

  it("shows nothing when Salesforce answers about someone else", async () => {
    const a = await join(CONTACT_A, "ann@example.org", paying);
    sf.lie = CONTACT_B;
    const wrong = async (r: Response, what: string) => { expect([r.status, await r.json()], what).toEqual([502, { error: "salesforce_unavailable" }]); };
    await wrong(await a.go(P), "open");
    await wrong(await upload(a), "file");
    for (const w of WRITES) await wrong(await a.go(`${P}/${w}`, { method: "POST", body }), w);
  });

  it("needs a member's sign-in: none, or a staff one, opens nothing", async () => {
    const none = new Browser(paying);
    expect((await none.go(P)).status).toBe(401);
    for (const w of [...WRITES, "file/dd214"]) expect((await none.go(`${P}/${w}`, { method: "POST", body })).status, w).toBe(401);
    expect(sf.calls).toHaveLength(0);
    vi.restoreAllMocks();
    salesforce();
    const cookie = await staff();
    expect((await call(paying, `${APP}${P}`, { cookie })).status).toBe(401);
    expect((await call(paying, `${APP}${P}`, { cookie: cookie.replace("wcf_session", "wcf_member") })).status).toBe(401);
  });
});

describe("profile photos: a member's own, and only the people Salesforce agrees they may see", () => {
  const send = (b: Browser, bytes: Uint8Array, o: { type?: string; write?: boolean } = {}) =>
    call(e, `${APP}/api/member/photo`, {
      method: "POST", write: o.write ?? true, cookie: cookie(b), body: bytes,
      headers: { "content-type": o.type ?? "image/jpeg", "Content-Length": String(bytes.length), "CF-Connecting-IP": "203.0.113.7" },
    });
  const bytesOf = async (r: Response) => new Uint8Array(await r.arrayBuffer());
  const photoLog = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action = 'member.photo' ORDER BY id").all()).results;

  it("creating an account saves the photo on the invitation's own Contact, whoever the form names", async () => {
    salesforce();
    pf.photos.set(CONTACT_B, { doc: photoDoc(9), bytes: testJpeg(96, 96) });
    const code = await createInvite(e, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    const naming = { contact: CONTACT_B, contactId: CONTACT_B, contact_id: CONTACT_B, id: CONTACT_B };
    expect((await new Browser(e).post(`/api/member/join?contact=${CONTACT_B}`, { email: "ann@example.org", code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO, ...naming })).status).toBe(200);
    expect(pf.calls.map((x) => [x.route, x.contact])).toEqual([["POST photo", CONTACT_A]]);
    expect(pf.photos.get(CONTACT_A)!.bytes).toEqual(testJpeg(480, 480));
    expect(pf.photos.get(CONTACT_B)!.bytes).toEqual(testJpeg(96, 96));
    expect(await photoLog()).toEqual([{ action: "member.photo", record_id: CONTACT_A, outcome: "ok", detail: "added" }]);
  });

  it("saves, shows and replaces the session's own photo, cleaned, and Salesforce hears only that Contact", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    expect(await (await a.go("/api/member/photo/status")).json()).toEqual({ photo: true });
    // Staff took both photos down in Salesforce: each is still signed in, and is told there is none.
    pf.photos.clear();
    expect(await (await a.go("/api/member/photo/status")).json()).toEqual({ photo: false });
    const none = await a.go("/api/member/photo");
    expect([none.status, await none.json()]).toEqual([404, { error: "no_photo" }]);
    expect((await a.go("/api/member/home")).status).toBe(200);

    const sent = testJpeg(480, 480, { exif: "GPS 26.9342 -80.0942", comment: "secret", after: [0xff, 0xd9, 7, 7] });
    const r = await send(a, sent);
    expect([r.status, await r.json()]).toEqual([200, { photo: true }]);
    // Salesforce got the picture without the location, the comment or what came after it.
    expect(pf.photos.get(CONTACT_A)!.bytes).toEqual(testJpeg(480, 480));
    expect(await (await a.go("/api/member/photo/status")).json()).toEqual({ photo: true });
    const shown = await a.go("/api/member/photo");
    expect(shown.status).toBe(200);
    expect(shown.headers.get("Content-Type")).toBe("image/jpeg");
    expect(shown.headers.get("Cache-Control")).toBe("no-store");
    expect(shown.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(await bytesOf(shown)).toEqual(testJpeg(480, 480));

    // Bo has none, and asking for "my photo" never reaches Ann's.
    expect(await (await b.go("/api/member/photo/status")).json()).toEqual({ photo: false });
    expect((await b.go("/api/member/photo")).status).toBe(404);

    // Every account keeps a photo, so there is nothing here that removes one.
    expect((await a.go("/api/member/photo/remove", { method: "POST", body: {} })).status).toBe(404);
    expect(pf.photos.size).toBe(1);
    expect(pf.calls.map((x) => [x.route, x.contact, x.photo])).toEqual([
      ["GET me", CONTACT_A, null], ["GET me", CONTACT_A, null], ["GET photo", CONTACT_A, null], ["POST photo", CONTACT_A, null], ["GET me", CONTACT_A, null], ["GET photo", CONTACT_A, null],
      ["GET me", CONTACT_B, null], ["GET photo", CONTACT_B, null],
    ]);
    // The log says what happened, never the picture.
    expect(await photoLog()).toEqual([CONTACT_A, CONTACT_B, CONTACT_A].map((record_id) => ({ action: "member.photo", record_id, outcome: "ok", detail: "added" })));
    for (const p of ["/api/member/photo", "/api/member/photo/status"]) expect((await new Browser(e).go(p)).status, p).toBe(401);
    expect((await send(new Browser(e), testJpeg(200, 200))).status).toBe(401);
  });

  it("another member's photo opens only with a ref made for this member, and only while Salesforce agrees", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    pf.photos.set(CONTACT_B, { doc: photoDoc(7), bytes: testJpeg(96, 96, { exif: "GPS 1 2", after: [1, 2, 3] }) });
    pf.sees.add(`${CONTACT_A}>${CONTACT_B}`);
    mates[CONTACT_A] = { contactId: CONTACT_A, classmates: [{ first: "Bo", initial: "E", team: "Alpha", photo: photoDoc(7) }, { first: "Cy", initial: "F", team: "Bravo", photo: null }] };
    grads[CONTACT_A] = { contactId: CONTACT_A, graduate: true, graduates: [{ first: "Bo", initial: "E", classOf: "2026-03", photo: photoDoc(7) }] };
    const raw = await (await a.go("/api/member/classmates")).text();
    expect(raw).not.toContain(photoDoc(7));
    const list = (JSON.parse(raw) as { classmates: { name: string; photo: string | null }[] }).classmates;
    expect(list.map((x) => [x.name, typeof x.photo])).toEqual([["Bo E.", "string"], ["Cy F.", "object"]]);
    const ref = list[0].photo!;
    const graw = await (await a.go("/api/member/graduates")).text();
    expect(graw).not.toContain(photoDoc(7));
    expect((JSON.parse(graw) as { graduates: { photo: string }[] }).graduates[0].photo).not.toBe(ref);

    const shown = await a.go(`/api/member/photo/of/${ref}`);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(await bytesOf(shown)).toEqual(testJpeg(96, 96));
    expect(pf.calls.at(-1)).toEqual({ route: "GET peer", contact: CONTACT_A, photo: photoDoc(7), bytes: 0 });

    // The same ref in anyone else's hands, changed, run out, or a bare File Id: nothing, and Salesforce isn't asked.
    const asked = pf.calls.length;
    const flip = ref.slice(0, 30) + (ref[30] === "A" ? "B" : "A") + ref.slice(31);
    const old = await seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "photo", c: CONTACT_A, i: photoDoc(7), x: now() - 1 }));
    const otherKind = await seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "file", c: CONTACT_A, i: photoDoc(7), x: now() + 600 }));
    expect((await b.go(`/api/member/photo/of/${ref}`)).status).toBe(404);
    for (const x of [flip, old, otherKind, photoDoc(7), CONTACT_B, "x".repeat(500)]) expect((await a.go(`/api/member/photo/of/${x}`)).status, x).toBe(404);
    expect((await new Browser(e).go(`/api/member/photo/of/${ref}`)).status).toBe(401);
    expect((await a.go(`/api/member/photo/of/${ref}?contact=${CONTACT_B}`)).status).toBe(400);
    expect(pf.calls.length).toBe(asked);

    // Once Salesforce no longer agrees (Bo withdrew, or a new photo replaced that one), the ref shows nothing.
    pf.sees.clear();
    expect((await a.go(`/api/member/photo/of/${ref}`)).status).toBe(404);
    pf.sees.add(`${CONTACT_A}>${CONTACT_B}`);
    pf.photos.set(CONTACT_B, { doc: photoDoc(8), bytes: testJpeg(96, 96) });
    expect((await a.go(`/api/member/photo/of/${ref}`)).status).toBe(404);
    expect(pf.calls.slice(asked).map((x) => x.contact)).toEqual([CONTACT_A, CONTACT_A]);
  });

  it("refuses what isn't a photo of a sensible size before Salesforce is asked, and passes on Salesforce's refusals", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const tries: [string, Response, number, string][] = [
      ["png type", await send(a, testJpeg(200, 200), { type: "image/png" }), 400, "bad_file"],
      ["form", await send(a, testJpeg(200, 200), { type: "multipart/form-data; boundary=x" }), 400, "bad_file"],
      ["empty", await send(a, new Uint8Array(0)), 400, "no_file"],
      ["too big", await send(a, new Uint8Array(1_000_001)), 413, "too_big"],
      ["not a jpeg", await send(a, new TextEncoder().encode("<svg onload=alert(1)>")), 400, "bad_file"],
      ["cut short", await send(a, testJpeg(200, 200, { end: false })), 400, "bad_file"],
      ["tiny", await send(a, testJpeg(32, 200)), 400, "bad_size"],
      ["huge", await send(a, testJpeg(2100, 2100)), 400, "bad_size"],
      ["a strip", await send(a, testJpeg(1500, 100)), 400, "bad_size"],
    ];
    for (const [why, r, status, error] of tries) {
      expect(r.status, why).toBe(status);
      expect(await r.json(), why).toEqual({ error });
    }
    expect((await send(a, testJpeg(200, 200), { write: false })).status).toBe(403);
    expect(pf.calls).toEqual([]);
    expect(await photoLog()).toHaveLength(1); // the one the account was made with

    pf.refuse = "bad_file";
    expect(await (await send(a, testJpeg(200, 200))).json()).toEqual({ error: "bad_file" });
    pf.refuse = "<script>";
    expect(await (await send(a, testJpeg(200, 200))).json()).toEqual({ error: "rejected" });
    expect((await photoLog()).map((x) => x.outcome)).toEqual(["ok", "error", "error"]);
  });

  it("shows and saves nothing when Salesforce answers for someone else", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    pf.photos.set(CONTACT_A, { doc: photoDoc(1), bytes: testJpeg(200, 200) });
    pf.photos.set(CONTACT_B, { doc: photoDoc(2), bytes: testJpeg(200, 200) });
    pf.sees.add(`${CONTACT_A}>${CONTACT_B}`);
    mates[CONTACT_A] = { contactId: CONTACT_A, classmates: [{ first: "Bo", initial: "E", team: "Alpha", photo: photoDoc(2) }] };
    const ref = ((await (await a.go("/api/member/classmates")).json()) as { classmates: { photo: string }[] }).classmates[0].photo;
    pf.answerAs = CONTACT_B;
    for (const p of ["/api/member/photo/status", "/api/member/photo", `/api/member/photo/of/${ref}`]) {
      const r = await a.go(p);
      expect([r.status, await r.json()], p).toEqual([502, { error: "salesforce_unavailable" }]);
    }
    expect((await send(a, testJpeg(200, 200))).status).toBe(502);
  });
});

describe("after the course: certificate, binder address and check-in progress", () => {
  const hexOf = (s: string) => toAnsi(s).map((b) => b.toString(16).padStart(2, "0")).join("");
  const ADDRESS = { street: "10 New Way", street2: "Unit 2", city: "Tequesta", region: "fl", postal: "33469" };

  it("each member gets their own certificate, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const raw = await (await a.go("/api/member/certificate")).text();
    expect(JSON.parse(raw)).toEqual({
      certificate: { name: "Ann Example", cohort: "Cohort 9", completedOn: "2026-11-30", issuedOn: "2026-12-01" },
      binder: { status: "needed", mailedOn: null, address: { street: "1 Ann St", street2: "", city: "Jupiter", region: "FL", postal: "33458" } },
    });
    expect(raw).not.toMatch(/leak|LEAK|Pat Staff|555|score|a1PWK/);
    expect(await (await b.go("/api/member/certificate")).json()).toMatchObject({ certificate: { name: "Bo Example" } });
    expect(seen.filter((x) => x.url.includes("/postclass/certificate")).map((x) => new URL(x.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
    // Once mailed, their address isn't shown any more.
    certs[CONTACT_A] = certRecord(CONTACT_A, "Ann Example", "1 Ann St", "mailed");
    expect(await (await a.go("/api/member/certificate")).json()).toMatchObject({ binder: { status: "mailed", mailedOn: "2026-12-10", address: null } });
  });

  it("the PDF is built from their own certificate, and there's none before WCF issues it", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const r = await a.go("/api/member/certificate.pdf");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="WCF-Certificate-of-Recognition.pdf"');
    expect(r.headers.get("cache-control")).toBe("no-store");
    const pdf = new TextDecoder("latin1").decode(await r.arrayBuffer());
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain(hexOf("Ann Example"));
    expect(pdf).not.toContain(hexOf("Bo Example"));
    expect(seen.filter((x) => x.url.includes("/postclass/certificate")).map((x) => new URL(x.url).searchParams.get("contact"))).toEqual([CONTACT_A]);
    certs[CONTACT_B] = { contactId: CONTACT_B, certificate: null, binder: null };
    const none = await b.go("/api/member/certificate.pdf");
    expect([none.status, await none.json()]).toEqual([404, { error: "not_found" }]);
    expect(await (await b.go("/api/member/certificate")).json()).toEqual({ certificate: null, binder: null });
  });

  it("progress names only areas that improved: no decline, no score, no unknown area", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const raw = await (await a.go("/api/member/progress")).text();
    expect(JSON.parse(raw)).toEqual({ items: [
      { label: "30-day check-in", on: "2026-12-30", result: "improved", improved: ["PTSD Symptoms"], othersSteady: false },
      { label: "End-of-course check-in", on: "2026-11-30", result: "support", improved: [], othersSteady: false },
    ] });
    expect(raw).not.toMatch(/Well-Being|declined|score|a0ZWK|Anger|<b>|baseline|worse/i);
    expect(await (await b.go("/api/member/progress")).json()).toEqual({ items: [] });
  });

  it("refuses every way of naming someone else's record", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "id", "Contact"])
      for (const p of ["certificate", "certificate.pdf", "progress"]) expect((await a.go(`/api/member/${p}?${k}=${CONTACT_B}`)).status, `${p} ${k}`).toBe(400);
    for (const p of [`/api/member/certificate/${CONTACT_B}`, `/api/member/progress/${CONTACT_B}`, `/api/member/binder-address/${CONTACT_B}`, `/api/member/postclass/certificate`])
      expect([401, 404], p).toContain((await a.go(p)).status);
    expect((await a.go("/api/member/certificate", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect((await a.go("/api/member/progress", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    // The address form takes its own fields and nothing else: naming a record is refused before Salesforce is asked.
    for (const k of ["contact", "contactId", "id", "enrollmentId"])
      expect(await a.post("/api/member/binder-address", { ...ADDRESS, [k]: CONTACT_B }), k).toEqual({ status: 400, body: { error: "bad_request" } });
    expect((await a.go(`/api/member/binder-address?contact=${CONTACT_B}`, { method: "POST", body: ADDRESS })).status).toBe(400);
    expect(await (await a.go("/api/member/certificate", { headers: { "X-Contact-Id": CONTACT_B } })).json()).toMatchObject({ certificate: { name: "Ann Example" } });
    expect(seen.some((x) => x.url.includes(CONTACT_B) || (x.body ?? "").includes(CONTACT_B))).toBe(false);
  });

  it("saves the binder address for the session's Contact only, and logs that it did without the address", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const r = await a.post("/api/member/binder-address", ADDRESS);
    expect(r).toEqual({ status: 200, body: {
      certificate: { name: "Saved Person", cohort: "Cohort 9", completedOn: "2026-11-30", issuedOn: "2026-12-01" },
      binder: { status: "ready", mailedOn: null, address: { street: "10 New Way", street2: "", city: "Jupiter", region: "FL", postal: "33458" } },
    } });
    const posts = seen.filter((x) => x.method === "POST" && x.url.includes("/postclass/"));
    expect(posts.map((x) => new URL(x.url).pathname)).toEqual(["/services/apexrest/wcfmember/v1/postclass/binder-address"]);
    expect(JSON.parse(posts[0].body!)).toEqual({ contact: CONTACT_A, street: "10 New Way", street2: "Unit 2", city: "Tequesta", region: "FL", postal: "33469" });
    const log = await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action = 'member.binder-address'").all();
    expect(log.results).toEqual([{ action: "member.binder-address", record_id: CONTACT_A, outcome: "ok", detail: null }]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/New Way|Tequesta|33469/);
    // Without the app's header (another site posting a form), nothing happens.
    expect((await a.go("/api/member/binder-address", { method: "POST", body: ADDRESS, write: false })).status).toBe(403);
  });

  it("checks the address before Salesforce is asked, and only while a binder is waiting for one", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const cases: [Record<string, unknown>, string][] = [
      [{ ...ADDRESS, city: "  " }, "address_missing"], [{ street: "1 A St", city: "X", region: "FL" }, "address_missing"],
      [{ ...ADDRESS, region: "ZZ" }, "bad_state"], [{ ...ADDRESS, region: "Florida" }, "bad_state"],
      [{ ...ADDRESS, postal: "3345" }, "bad_zip"], [{ ...ADDRESS, postal: "33458-12" }, "bad_zip"],
      [{ ...ADDRESS, street: 42 }, "bad_request"], [{ ...ADDRESS, street2: null }, "bad_request"], [{ ...ADDRESS, street: "x".repeat(121) }, "address_long"],
      [{ ...ADDRESS, city: "x".repeat(41) }, "city_long"],
    ];
    for (const [body, error] of cases) expect(await a.post("/api/member/binder-address", body), error).toEqual({ status: 400, body: { error } });
    expect((await a.go("/api/member/binder-address", { method: "POST", body: [ADDRESS] })).status).toBe(400);
    for (const status of ["mailed", "gone"]) {
      certs[CONTACT_A] = status === "gone" ? { contactId: CONTACT_A, certificate: null, binder: null } : certRecord(CONTACT_A, "Ann Example", "1 Ann St", status);
      expect(await a.post("/api/member/binder-address", ADDRESS), status).toEqual({ status: 409, body: { error: "no_binder" } });
    }
    expect(seen.some((x) => x.method === "POST" && x.url.includes("/postclass/"))).toBe(false);
  });

  it("shows nothing when Salesforce answers for a different or unnamed record", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const bad of [certRecord(CONTACT_B, "Bo Example", "2 Bo Rd"), { ...certRecord(CONTACT_A, "Ann Example", "1 Ann St"), contactId: undefined }, [], "x", null]) {
      certs[CONTACT_A] = bad;
      progress[CONTACT_A] = bad === null || typeof bad !== "object" || Array.isArray(bad) ? bad : { ...progressRecord(CONTACT_A), contactId: (bad as { contactId?: string }).contactId };
      for (const p of ["certificate", "certificate.pdf", "progress"]) {
        const r = await a.go(`/api/member/${p}`);
        expect(r.status, p).toBe(502);
        expect(await r.json()).toEqual({ error: "salesforce_unavailable" });
      }
    }
    certs[CONTACT_A] = certRecord(CONTACT_A, "Ann Example", "1 Ann St");
    binderAnswerFor = CONTACT_B;
    expect(await a.post("/api/member/binder-address", ADDRESS)).toEqual({ status: 502, body: { error: "salesforce_unavailable" } });
  });
});

describe("staff invitations", () => {
  const post = (cookie: string, path: string, body: unknown = {}) => call(e, `${APP}/api/accounts/${path}`, { method: "POST", write: true, cookie, body: JSON.stringify(body) });

  it("invites the person on the record, at the address Salesforce holds", async () => {
    salesforce();
    people = { [CONTACT_A]: { name: "Ann Example", email: "Ann@Example.org" } };
    const cookie = await staff();
    const r = await post(cookie, `invite/${CONTACT_A}`, { email: "someone.else@example.org" });
    expect(await r.json()).toMatchObject({ account: { state: "invited" }, held: true });
    const [m] = await mails(e);
    expect(m).toMatchObject({ to: "ann@example.org", subject: "Set up your Warriors Choice Foundation account" });
    expect(m.text).toContain(`${APP}/join`);
    expect(m.subject + m.text).not.toMatch(/resiliency|assessment|ptsd|veteran.?s? program|service dog/i);
    const person = await (await call(e, `${APP}/api/person/${CONTACT_A}`, { cookie })).json<{ account: unknown }>();
    expect(person.account).toMatchObject({ state: "invited", reason: null });
    const log = await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'account.invite'").first<Record<string, unknown>>();
    expect(log).toMatchObject({ actor_name: "Pat Staff", record_id: CONTACT_A, outcome: "ok" });
    expect(JSON.stringify(log)).not.toContain("@");
  });

  it("stops for another record with the same address until staff confirm", async () => {
    salesforce();
    people = { [CONTACT_A]: { name: "Ann Example", email: "ann@example.org" }, [CONTACT_B]: { name: "Ann Exampel", email: "ANN@example.org" } };
    const cookie = await staff();
    const r = await post(cookie, `invite/${CONTACT_A}`);
    expect([r.status, await r.json()]).toEqual([409, { error: "same_email", others: [{ id: CONTACT_B, name: "Ann Exampel" }] }]);
    expect(await mails(e)).toEqual([]);
    expect((await post(cookie, `invite/${CONTACT_A}`, { confirm: true })).status).toBe(200);
    // The other record can't be invited at an address that is already spoken for.
    expect(await (await post(cookie, `invite/${CONTACT_B}`, { confirm: true })).json()).toEqual({ error: "email_in_use" });
  });

  it("refuses a record without an address, one this user can't see, and one that has an account", async () => {
    salesforce();
    people = { [CONTACT_A]: { name: "Ann Example", email: "ann@example.org" }, "003WK0000000CCCCCC": { name: "No Mail", email: null } };
    const cookie = await staff();
    expect(await (await post(cookie, "invite/003WK0000000CCCCCC")).json()).toEqual({ error: "no_email" });
    expect((await post(cookie, `invite/${CONTACT_B}`)).status).toBe(404);
    expect((await post(cookie, "invite/nope")).status).toBe(400);
    await join(CONTACT_A, "ann@example.org");
    expect(await (await post(cookie, `invite/${CONTACT_A}`)).json()).toEqual({ error: "has_account" });
    expect((await call(e, `${APP}/api/accounts/invite/${CONTACT_A}`, { method: "POST", cookie })).status).toBe(403);
  });
});

describe("an invitation's code", () => {
  const tryCode = (code: string) => new Browser(e).post("/api/member/join", { email: "ann@example.org", code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO });
  const again = async () => { await env.DB.exec("DELETE FROM throttle"); expect((await new Browser(e).post("/api/member/join/resend", { email: "ann@example.org" })).status).toBe(200); return renewInvite(e, "ann@example.org"); };
  const wrong = (code: string, n: number) => notCode(code, n);

  it("is the same in every email about it, so an older email works too", async () => {
    salesforce();
    const first = (await createInvite(e, { contactId: CONTACT_A, email: "ann@example.org", source: "form" }))!;
    expect(await again()).toBe(first);
    expect(await lastCode(e, "ann@example.org")).toBe(first);
    // Somebody else's is another one, and so is a new invitation's.
    expect(await createInvite(e, { contactId: CONTACT_B, email: "bo@example.org", source: "form" })).not.toBe(first);
    expect((await tryCode(first)).status).toBe(200);
  });

  it("gives nobody more guesses by asking for the email again, and changes once the tries are used up", async () => {
    salesforce();
    const first = (await createInvite(e, { contactId: CONTACT_A, email: "ann@example.org", source: "form" }))!;
    for (let i = 1; i <= 4; i++) { expect((await tryCode(wrong(first, i))).body.error).toBe("bad_invite"); await env.DB.exec("DELETE FROM throttle"); }
    expect(await again()).toBe(first);
    expect((await tryCode(wrong(first, 5))).body.error).toBe("bad_invite");
    await env.DB.exec("DELETE FROM throttle");
    // Five wrong ones: the right one is no use now either, and the next email has a new code.
    expect((await tryCode(first)).body.error).toBe("bad_invite");
    const next = (await again())!;
    expect(next).not.toBe(first);
    await env.DB.exec("DELETE FROM throttle");
    expect((await tryCode(first)).body.error).toBe("bad_invite");
    expect((await tryCode(next)).status).toBe(200);
  });
});

describe("a new interest form", () => {
  const row = (n: number, over: Record<string, unknown> = {}) => ({
    outreachId: `a0XWK00000000000${n}A`.padEnd(18, "A").slice(0, 18), contactId: CONTACT_A, email: "ann@example.org",
    openedOn: new Date(Date.now() + n * 1000).toISOString().replace(/\.\d+Z/, "Z"), fromForm: true, sameEmail: 1, hasRecords: false, ...over,
  });
  const invites = async () => (await env.DB.prepare("SELECT contact_id, status, reason FROM member_invites ORDER BY created_at").all()).results;

  it("starts from the moment it is switched on, then invites the exact Contact the form wrote, once", async () => {
    const seen = salesforce();
    interest = [row(1)];
    await poll();
    expect(await mails(e)).toEqual([]); // first run only marks the place
    expect(seen.some((s) => s.url.includes("/interest"))).toBe(false);
    await poll();
    await poll();
    expect(await invites()).toEqual([{ contact_id: CONTACT_A, status: "sent", reason: null }]);
    const sent = await mails(e);
    expect(sent.map((m) => m.to)).toEqual(["ann@example.org"]);
    const b = new Browser(e);
    const code = /Your code: (\d{6})/.exec(sent[0].text)![1];
    expect((await b.post("/api/member/join", { email: "ann@example.org", code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    expect(await (await b.go("/api/member/home")).json()).toMatchObject({ firstName: "Ann" });
  });

  it("invites everyone when an import opens more than a page in the same second", async () => {
    salesforce();
    interestPaged = true;
    await poll();
    const at = `${new Date(Date.now() + 5000).toISOString().slice(0, 19)}Z`, later = `${new Date(Date.now() + 9000).toISOString().slice(0, 19)}Z`;
    const one = (i: number, openedOn: string) => ({ outreachId: `a0XWK0000000${String(i).padStart(6, "0")}`, contactId: `003WK0000001${String(i).padStart(6, "0")}`, email: `p${i}@example.org`, openedOn, fromForm: true, sameEmail: 1, hasRecords: false });
    // The newest has the lowest Id: the order is by time first.
    interest = [one(0, later), ...Array.from({ length: 110 }, (_, i) => one(i + 1, at))];
    for (let i = 0; i < 3; i++) await poll();
    const sent = async () => (await invites()).filter((i) => i.status === "sent").map((i) => i.contact_id);
    expect(new Set(await sent()).size).toBe(111);
    // The look-back reads them again, page by page, and nobody is emailed twice. Someone new still gets through.
    interest.push(one(500, `${new Date(Date.now() + 20_000).toISOString().slice(0, 19)}Z`));
    for (let i = 0; i < 6; i++) await poll();
    expect(await sent()).toHaveLength(112);
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'account.invite'").first<{ n: number }>())!.n).toBe(112);
  }, 30_000); // 112 invitations, one after another: 1 s here, 5.7 s once on a busy CI runner, over vitest's 5 s default

  it("holds anything that could attach the wrong record for staff, and says only that WCF got the form", async () => {
    salesforce();
    await poll();
    const D = "003WK0000000DDDDDD", F = "003WK0000000FFFFFF", G = "003WK0000000GGGGGG";
    interest = [row(1, { sameEmail: 2 }), row(2, { contactId: CONTACT_B, email: "bo@example.org", hasRecords: true }), row(3, { contactId: D, email: null, sameEmail: 0 }),
      row(4, { contactId: F, email: "odd@example.org", sameEmail: undefined }), row(5, { contactId: G, email: "odd2@example.org", hasRecords: undefined })];
    await poll();
    await poll();
    const said = await mails(e);
    expect(said.map((m) => m.to).sort()).toEqual(["ann@example.org", "bo@example.org", "odd2@example.org", "odd@example.org"]); // once each; one had no address
    for (const m of said) { expect(m.subject).toBe("We got your form"); expect(m.text).toContain("Call 988 and press 1"); expect(m.text).not.toContain("Your code"); }
    expect((await invites()).map((i) => `${i.status} ${i.reason}`).sort()).toEqual(["review has_records", "review has_records", "review no_email", "review same_email", "review same_email"]);

    people = { [CONTACT_A]: { name: "Ann Example", email: "ann@example.org" } };
    const cookie = await staff();
    const list = await (await call(e, `${APP}/api/accounts/review`, { cookie })).json<{ count: number; signups: number; rows: { id: string; personId: string; name: string | null }[] }>();
    expect([list.count, list.signups]).toEqual([5, 0]);
    expect(list.rows.find((r) => r.personId === CONTACT_A)!.name).toBe("Ann Example");
    expect(list.rows.find((r) => r.personId === CONTACT_B)!.name).toBeNull(); // not visible to this user
    // Inviting from the record settles its review; "No account needed" settles the other.
    await call(e, `${APP}/api/accounts/invite/${CONTACT_A}`, { method: "POST", write: true, cookie, body: "{}" });
    const rest = list.rows.find((r) => r.personId === CONTACT_B)!;
    expect((await call(e, `${APP}/api/accounts/review/${rest.id}/close`, { method: "POST", write: true, cookie })).status).toBe(200);
    expect((await call(e, `${APP}/api/accounts/review/${rest.id}/close`, { method: "POST", write: true, cookie })).status).toBe(404);
    expect((await (await call(e, `${APP}/api/accounts/review`, { cookie })).json<{ count: number }>()).count).toBe(3);
  });

  it("puts someone on the staff list when their invitation email didn't go out, and an approval sends a new one", async () => {
    salesforce();
    let down = true;
    const out: string[] = [];
    const real = { ...e, MAIL_MODE: "send", MAIL_ALLOW: "*", MAIL_FROM: "app@example.org",
      EMAIL: { send: async (m: { to: string }) => { if (down) throw new Error("down"); out.push(m.to); } } as unknown as Env["EMAIL"] };
    await poll(real);
    interest = [row(1)];
    await poll(real);
    await poll(real);
    expect(await invites()).toEqual([{ contact_id: CONTACT_A, status: "review", reason: "email_failed" }]);
    down = false;
    people = { [CONTACT_A]: { name: "Ann Example", email: "ann@example.org" } };
    expect((await call(real, `${APP}/api/accounts/invite/${CONTACT_A}`, { method: "POST", write: true, cookie: await staff(), body: "{}" })).status).toBe(200);
    expect(out).toEqual(["ann@example.org"]);
    expect((await invites()).map((i) => i.status).sort()).toEqual(["closed", "sent"]);
  });

  it("reminds someone who already has an account, and never re-points it", async () => {
    salesforce();
    await join(CONTACT_A, "ann@example.org");
    await poll();
    interest = [row(1), row(2, { contactId: CONTACT_B })];
    await poll();
    const sent = await mails(e);
    expect(sent).toHaveLength(2);
    for (const m of sent) { expect(m.text).toContain("already have a WCF account"); expect(m.text).not.toMatch(/\d{6}/); }
    expect((await invites()).filter((i) => i.status !== "used")).toEqual([
      { contact_id: CONTACT_A, status: "closed", reason: null }, { contact_id: CONTACT_B, status: "review", reason: "email_in_use" }]);
    expect((await env.DB.prepare("SELECT contact_id FROM members").all()).results).toEqual([{ contact_id: CONTACT_A }]);
  });

  it("sends a new code when the same person fills in the form again, and not over and over", async () => {
    salesforce();
    await poll();
    interest = [row(1)];
    await poll();
    const codes = async () => (await mails(e)).map((m) => /Your code: (\d{6})/.exec(m.text)?.[1]);
    expect(await codes()).toHaveLength(1);
    // Read again by the look-back, or by a clock a little ahead: the same form.
    const again = (s: number) => row(1, { openedOn: new Date(Date.now() + s * 1000).toISOString().replace(/\.\d+Z/, "Z") });
    interest = [again(100)];
    await poll();
    expect(await codes()).toHaveLength(1);
    // Later, the same open follow-up handed over again: a new form.
    for (let i = 1; i <= 8; i++) {
      await env.DB.prepare("UPDATE member_invites SET created_at = created_at - 600").run();
      interest = [again(100 + i)];
      await poll();
    }
    const all = await codes();
    expect(all.length).toBeGreaterThan(1);
    expect(all.length).toBeLessThan(8);
    expect(all.every(Boolean)).toBe(true);
    // The one they were sent last (the newest is first) opens the account.
    expect((await new Browser(e).post("/api/member/join", { email: "ann@example.org", code: all[0], password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  });

  it("leaves someone with staff there when they send the form again, and tells them once", async () => {
    salesforce();
    await poll();
    interest = [row(1, { sameEmail: 2 })];
    await poll();
    await env.DB.prepare("UPDATE member_invites SET created_at = created_at - 6000").run();
    interest = [row(1, { sameEmail: 1, openedOn: new Date(Date.now() + 200_000).toISOString().replace(/\.\d+Z/, "Z") })];
    await poll();
    expect(await invites()).toEqual([{ contact_id: CONTACT_A, status: "review", reason: "same_email" }]);
    expect(await mails(e)).toHaveLength(1);
  });

  it("shows the results page's numbers in the email, whole numbers only", async () => {
    salesforce();
    await poll();
    interest = [row(1)];
    interestProgram = { followUps: 22, asOf: "December 2026", ptsd: 91, regulation: 81.8, wellbeing: "<b>99</b>", secret: "staff leak" };
    await poll();
    const [m] = await mails(e);
    expect(m.subject).toBe("Your next step with Warriors Choice Foundation");
    expect(m.text).toContain("(22 with a follow-up, as of December 2026)");
    expect(m.text).toContain("91% improved on PTSD symptoms");
    expect(m.text).not.toMatch(/managing strong emotions|well-being|leak|<b>/);
  });

  it("skips people the service dog bridge added, and does nothing when switched off", async () => {
    const seen = salesforce();
    await poll();
    interest = [row(1, { fromForm: false })];
    await poll();
    expect(await invites()).toEqual([]);
    const before = seen.length;
    await poll({ ...e, INTEREST_INVITES: "0" });
    expect(seen.length).toBe(before);
    // Switching back on starts again from now.
    interest = [row(2)];
    await poll();
    expect(await invites()).toEqual([]);
  });

  it("tries again after Salesforce trouble without losing or repeating anyone", async () => {
    salesforce();
    await poll();
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-1" }) : json({ error: "server_error" }, 500)));
    await poll();
    vi.restoreAllMocks();
    salesforce();
    interest = [row(1)];
    await poll();
    await poll();
    expect((await mails(e)).length).toBe(1);
  });

  it("the timer runs the clean-up daily and this every minute", async () => {
    salesforce();
    const at = async () => (await env.DB.prepare("SELECT COUNT(*) n FROM app_state WHERE key = 'interest_cursor'").first<{ n: number }>())!.n;
    await worker.scheduled({ cron: "0 9 * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController, e);
    expect(await at()).toBe(0);
    await worker.scheduled({ cron: "* * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController, e);
    expect(await at()).toBe(1);
  });
});

// ── handler training ─────────────────────────────────────────────────────────

const SECRET = "SECRET-RUBRIC";
/** A training answer with fields Salesforce should never send, to prove the app drops them. */
const trainingRecord = (contactId: string, tag: string) => ({
  contactId, handler: true, trainer: "Pat Staff", placementId: "a0PWK0000000PLACE1",
  packet: { f: 2, name: "Full training packet", bytes: 5, versionId: "068WK0000000FILE02" },
  modules: [{
    number: 0, title: "Safety", summary: `Safety for ${tag}`, state: "done", lockedBy: null, passed: true, ackNeeded: true, ackSigned: true,
    passMark: 100, minutes: 30, questions: 4, points: 5, retakeAt: null, notes: "staff leak",
    lastTry: { at: "2026-12-10T15:00:00Z", status: "passed", written: 1, writtenMarked: true, points: 5, possible: 5, needed: 5, markedBy: "Pat Staff", rubric: SECRET },
  }],
});
const moduleRecord = (contactId: string, tag: string) => ({
  contactId, dogScore: 3,
  lesson: JSON.stringify({ v: 1, author: "Pat Staff", steps: [
    { slide: 1, kicker: "ONE", title: `Lesson for ${tag}`, trainer: "Pat Staff", lines: [{ t: "A line", b: true, rubric: SECRET }, { t: "Kept back", held: true, use: "Do this", was: "leak" }],
      notes: [{ k: "p", t: "Text", rubric: SECRET }, { k: "script", t: "leak" }, { k: "link", t: "Kit", u: "javascript:alert(1)" }, { k: "table", head: ["A", "B"], rows: [["1", "2", "leak"], ["3"]] }] },
  ] }),
  module: { number: 1, title: "Basics", summary: `Basics for ${tag}`, state: "open", lockedBy: null, passed: false, ackNeeded: false, ackSigned: false,
    passMark: 80, minutes: 25, questions: 2, points: 3, lastTry: null, retakeAt: null },
  tries: [{ at: "2026-12-19T15:00:00Z", status: "not-passed", written: 1, writtenMarked: true, points: 1, possible: 3, needed: 3, toReview: ["Leash"], markedBy: "Pat Staff", rubric: SECRET }],
  files: [{ name: `Chapter for ${tag}`, kind: "PDF", bytes: 1000, url: "https://leak.example.org/file", versionId: "068WK0000000FILE01" }],
  ackText: "Not to show", ackVersion: "v1", ackSignedOn: null, canTry: true,
  quiz: { questions: [
    { n: 1, type: "mc", section: "Leash", stem: "Question one", points: 1, choices: [{ key: "A", text: "a" }, { key: "B", text: "b", correct: true }], answer: "B", explanation: "leak", rubric: SECRET },
    { n: 2, type: "written", section: "Care", stem: "Explain", points: 2, rubric: SECRET, answer: SECRET },
  ] },
  review: [{ n: 1, type: "mc", stem: "Question one", points: 1, choices: [], yours: "A", right: "B", correct: false, explanation: "leak" }],
});
let trainings: Record<string, unknown> = {};
let modules: Record<string, unknown> = {};
let fileHeaders: Record<string, Record<string, string>> = {};
const QUIZ_OK = (b: Record<string, unknown>) => json({ contactId: b.contact, try: { at: "2026-12-21T15:00:00Z", status: "to-mark", written: 1, writtenMarked: false, points: 1, possible: 3, needed: 3, toReview: [], markedBy: "Pat Staff" } });
const ACK_OK = (b: Record<string, unknown>) => json({ contactId: b.contact, signedOn: "2026-12-21", name: b.name });
let quizAnswer = QUIZ_OK;
let ackAnswer = ACK_OK;
let staffAnswers: Record<string, unknown> = {};

function trainingAnswer(u: URL, init?: RequestInit): Response {
  const p = u.pathname.split("/").pop();
  if (u.pathname.includes("/wcftrain/v1/")) {
    const a = staffAnswers[p ?? ""];
    return a ? json(typeof a === "function" ? (a as (b: unknown) => unknown)(init?.body ? JSON.parse(String(init.body)) : null) : a) : json({ error: "not_found" }, 404);
  }
  const contact = u.searchParams.get("contact") ?? "";
  if (p === "training") return trainings[contact] ? json(trainings[contact]) : json({ error: "not_found" }, 404);
  if (p === "module") return modules[contact] && u.searchParams.get("n") ? json(modules[contact]) : json({ error: "not_found" }, 404);
  if (p === "file") {
    const h = fileHeaders[contact];
    return h ? new Response("%PDF-1.4 file of " + contact, { headers: h }) : json({ error: "not_found" }, 404);
  }
  const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
  if (p === "quiz") return quizAnswer(b);
  if (p === "ack") return ackAnswer(b);
  return json({ error: "not_found" }, 404);
}

describe("handler training: a handler sees their own and nothing else", () => {
  beforeEach(() => {
    trainings = { [CONTACT_A]: trainingRecord(CONTACT_A, "ANN"), [CONTACT_B]: trainingRecord(CONTACT_B, "BO") };
    modules = { [CONTACT_A]: moduleRecord(CONTACT_A, "ANN"), [CONTACT_B]: moduleRecord(CONTACT_B, "BO") };
    fileHeaders = {
      [CONTACT_A]: { "Content-Type": "application/pdf", "X-WCF-Contact": CONTACT_A },
      [CONTACT_B]: { "Content-Type": "application/pdf", "X-WCF-Contact": CONTACT_B },
    };
    quizAnswer = QUIZ_OK;
    ackAnswer = ACK_OK;
    staffAnswers = {};
  });
  const asked = (seen: { url: string }[], part: string) => seen.filter((s) => s.url.includes(`/wcftraining/v1/${part}`)).map((s) => new URL(s.url).searchParams.get("contact"));

  it("each handler gets their own modules, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const tA = await (await a.go("/api/member/training")).json<{ handler: boolean; packet: unknown; modules: Record<string, unknown>[] }>();
    const tB = await (await b.go("/api/member/training")).json<{ modules: Record<string, unknown>[] }>();
    expect(Object.keys(tA).sort()).toEqual(["handler", "modules", "packet"]);
    expect(tA.packet).toEqual({ f: 2, name: "Full training packet", bytes: 5 });
    expect(Object.keys(tA.modules[0]).sort()).toEqual(["ackNeeded", "ackSigned", "lastTry", "lockedBy", "minutes", "number", "passMark", "passed", "points", "questions", "retakeAt", "state", "summary", "title"]);
    expect(Object.keys(tA.modules[0].lastTry as object).sort()).toEqual(["at", "needed", "points", "possible", "status", "toReview", "written", "writtenMarked"]);
    expect([tA.modules[0].summary, tB.modules[0].summary]).toEqual(["Safety for ANN", "Safety for BO"]);
    expect(JSON.stringify(tA)).not.toMatch(/Pat Staff|SECRET|leak|a0PWK/);
    expect(asked(seen, "training")).toEqual([CONTACT_A, CONTACT_B]);
  });

  it("a module carries the questions but never the answers, rubric or anyone else's file", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const m = await (await a.go("/api/member/training/1")).json<Record<string, unknown>>();
    expect(Object.keys(m).sort()).toEqual(["ack", "ackSignedOn", "canTry", "files", "lesson", "module", "quiz", "review", "tries"]);
    expect(m.quiz).toEqual([
      { n: 1, type: "mc", section: "Leash", stem: "Question one", points: 1, choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }] },
      { n: 2, type: "written", section: "Care", stem: "Explain", points: 2, choices: [] },
    ]);
    expect(m.review).toBeNull();
    expect(m.ack).toBeNull();
    expect(m.lesson).toEqual({ steps: [{
      slide: 1, kicker: "ONE", title: "Lesson for ANN",
      lines: [{ text: "A line", bold: true, indent: false, held: false, note: null }, { text: "Kept back", bold: false, indent: false, held: true, note: "Do this" }],
      notes: [{ kind: "p", text: "Text" }, { kind: "link", text: "Kit", about: null, url: null }, { kind: "table", head: ["A", "B"], rows: [["1", "2"], ["3", ""]] }],
    }] });
    expect(m.files).toEqual([{ f: 0, name: "Chapter for ANN", kind: "PDF", bytes: 1000 }]);
    expect(m.tries).toEqual([{ at: "2026-12-19T15:00:00Z", status: "not-passed", written: 1, writtenMarked: true, points: 1, possible: 3, needed: 3, toReview: ["Leash"] }]);
    expect(JSON.stringify(m)).not.toMatch(/Pat Staff|SECRET|leak|correct|answer|068WK/);
    const q = seen.find((s) => s.url.includes("/wcftraining/v1/module"))!;
    expect(Object.fromEntries(new URL(q.url).searchParams)).toEqual({ contact: CONTACT_A, n: "1" });
    const file = await a.go("/api/member/training/1/file/0");
    expect([file.status, file.headers.get("Content-Type"), file.headers.get("Content-Disposition"), file.headers.get("X-WCF-Contact")])
      .toEqual([200, "application/pdf", 'attachment; filename="wcf-module-1-file-1.pdf"', null]);
    expect(await file.text()).toBe(`%PDF-1.4 file of ${CONTACT_A}`);
    expect(Object.fromEntries(new URL(seen.find((s) => s.url.includes("/wcftraining/v1/file"))!.url).searchParams)).toEqual({ contact: CONTACT_A, n: "1", f: "0" });
  });

  it("a locked module gives no lesson, and a lesson that can't be read leaves the rest of the module", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const rec = moduleRecord(CONTACT_A, "ANN");
    const get = async () => (await (await a.go("/api/member/training/1")).json<{ lesson: unknown; files: unknown[]; canTry: boolean }>());
    modules[CONTACT_A] = { ...rec, module: { ...rec.module, state: "locked", lockedBy: 0 } };
    expect(await get()).toMatchObject({ lesson: null, files: [] });
    for (const lesson of [undefined, "", "{not json", "[]", "null", '{"steps":[{"title":""}]}', { steps: [] }]) {
      modules[CONTACT_A] = { ...rec, lesson };
      expect(await get(), String(lesson)).toMatchObject({ lesson: null, canTry: true, files: [{ f: 0 }] });
    }
  });

  it("refuses every way of naming someone else's training", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "id", "n", "f"]) {
      for (const p of ["training", "training/1", "training/1/file/0"]) expect((await a.go(`/api/member/${p}?${k}=${CONTACT_B}`)).status, `${p} ${k}`).toBe(400);
    }
    for (const p of [`/api/member/training/${CONTACT_B}`, `/api/member/training/1/${CONTACT_B}`, `/api/member/training/1/file/${CONTACT_B}`, "/api/member/training/20",
      "/api/member/training/-1", "/api/member/training/1/file/10", "/api/member/training/01x", `/api/member/training/1/quiz/${CONTACT_B}`]) {
      expect([401, 404], p).toContain((await a.go(p)).status);
    }
    // The body can't name anyone either: Salesforce is asked about the session's Contact and the path's module.
    const r = await a.post("/api/member/training/1/quiz", { contact: CONTACT_B, contactId: CONTACT_B, n: 7, answers: { 1: "B", 2: "My answer" } });
    expect(r.status).toBe(200);
    const sent = JSON.parse(seen.find((s) => s.url.includes("/wcftraining/v1/quiz"))!.body!);
    expect(sent).toEqual({ contact: CONTACT_A, n: 1, answers: { 1: "B", 2: "My answer" } });
    await a.post("/api/member/training/0/ack", { contact: CONTACT_B, name: "Ann Example", version: "v1" });
    expect(JSON.parse(seen.find((s) => s.url.includes("/wcftraining/v1/ack"))!.body!)).toEqual({ contact: CONTACT_A, n: 0, name: "Ann Example", version: "v1" });
    expect(seen.some((s) => s.url.includes(CONTACT_B) || (s.body ?? "").includes(CONTACT_B))).toBe(false);
  });

  it("shows nothing when Salesforce answers for someone else", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    trainings[CONTACT_A] = trainingRecord(CONTACT_B, "BO");
    modules[CONTACT_A] = { ...moduleRecord(CONTACT_A, "ANN"), contactId: undefined };
    for (const p of ["training", "training/1"]) {
      const r = await a.go(`/api/member/${p}`);
      expect([p, r.status, await r.json()]).toEqual([p, 502, { error: "salesforce_unavailable" }]);
    }
    const bad: Record<string, string>[] = [{ "Content-Type": "application/pdf", "X-WCF-Contact": CONTACT_B }, { "Content-Type": "application/pdf" }, { "Content-Type": "text/html", "X-WCF-Contact": CONTACT_A }];
    for (const h of bad) {
      fileHeaders[CONTACT_A] = h;
      expect((await a.go("/api/member/training/1/file/0")).status).toBe(502);
    }
    quizAnswer = (b) => json({ contactId: CONTACT_B, try: { status: "passed" }, sent: b });
    expect((await a.post("/api/member/training/1/quiz", { answers: { 1: "B" } })).status).toBe(502);
    ackAnswer = () => json({ contactId: CONTACT_B, signedOn: "2026-12-21" });
    expect((await a.post("/api/member/training/0/ack", { name: "Ann Example", version: "v1" })).status).toBe(502);
  });

  it("checks answers and the signature before Salesforce, and passes on its refusals", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const quiz = (answers: unknown) => a.post("/api/member/training/1/quiz", { answers });
    for (const bad of [undefined, null, [], "A", {}, { x: "A" }, { 0: "A" }, { 1: 2 }, { 1: "" }, { 1: "   " }, { 1: "x".repeat(4001) },
      { 1: "x".repeat(4000), 2: "y".repeat(4000), 3: "z".repeat(10) }, Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i + 1, "A"]))]) {
      expect((await quiz(bad)).body, JSON.stringify(bad)?.slice(0, 40)).toEqual({ error: "bad_answer" });
    }
    expect((await a.go("/api/member/training/1/quiz", { method: "POST", body: { answers: { 1: "A" } }, write: false })).status).toBe(403);
    for (const name of ["", "A", "12345", "x".repeat(121), 7]) expect((await a.post("/api/member/training/0/ack", { name, version: "v1" })).body).toEqual({ error: "bad_name" });
    expect((await a.post("/api/member/training/0/ack", { name: "Ann Example", version: "<script>" })).body).toEqual({ error: "bad_request" });
    expect(seen.some((s) => s.url.includes("/quiz") || s.url.includes("/ack"))).toBe(false);

    quizAnswer = () => json({ error: "not_open", retakeAt: "2026-12-22T15:00:00Z", trainer: "Pat Staff" }, 409);
    expect(await quiz({ 1: "A" })).toEqual({ status: 409, body: { error: "not_open", retakeAt: "2026-12-22T15:00:00Z" } });
    quizAnswer = () => json({ error: "incomplete" }, 400);
    expect(await quiz({ 1: "A" })).toEqual({ status: 400, body: { error: "incomplete" } });
    quizAnswer = () => json({ error: "server_error", detail: "System.QueryException: leak" }, 500);
    expect(await quiz({ 1: "A" })).toEqual({ status: 502, body: { error: "salesforce_unavailable" } });
    ackAnswer = () => json({ error: "changed" }, 409);
    expect(await a.post("/api/member/training/0/ack", { name: "Ann Example", version: "v1" })).toEqual({ status: 409, body: { error: "changed" } });

    quizAnswer = (b) => json({ contactId: b.contact, try: { at: "2026-12-21T15:00:00Z", status: "passed", written: 0, writtenMarked: false, points: 3, possible: 3, needed: 3, toReview: ["x"] } });
    expect(await quiz({ 1: "B", 2: "  Line one\r\nline two\u0007  " })).toEqual({ status: 200, body: { try: { at: "2026-12-21T15:00:00Z", status: "passed", written: 0, writtenMarked: false, points: 3, possible: 3, needed: 3, toReview: [] } } });
    expect(JSON.parse(seen.filter((s) => s.url.includes("/quiz")).pop()!.body!).answers).toEqual({ 1: "B", 2: "Line one\nline two" });
    // The activity log says a quiz was sent, never what was answered or scored.
    const logs = await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action LIKE 'member.quiz' OR action LIKE 'member.ack'").all();
    expect(logs.results.every((l) => /^module \d+( version [\w.\- ]+)?$/.test(String(l.detail)))).toBe(true);
  });

  it("a member's cookie opens nothing in the trainers' pages, and a staff cookie no handler's training", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    a.jar.set("__Host-wcf_session", a.jar.get("__Host-wcf_member")!);
    for (const [method, p] of [["GET", "training"], ["GET", "training/try/a0XWK0000000TRY001"], ["POST", "training/try/a0XWK0000000TRY001/mark"], ["POST", "training/open"]]) {
      expect((await a.go(`/api/${p}`, method === "POST" ? { method, body: { contactId: CONTACT_A, n: 1, points: [2] } } : {})).status, p).toBe(401);
    }
    expect(seen.some((s) => s.url.includes("/wcftrain/"))).toBe(false);
    const cookie = await staff();
    for (const p of ["training", "training/1", "training/1/file/0"]) expect((await call(e, `${APP}/api/member/${p}`, { cookie })).status, p).toBe(401);
    expect((await call(e, `${APP}/api/member/training/1/quiz`, { cookie, method: "POST", write: true, body: JSON.stringify({ answers: { 1: "A" } }) })).status).toBe(401);
  });
});

describe("handler training: trainers", () => {
  const TRY = "a0XWK0000000TRY001";
  beforeEach(() => { staffAnswers = {}; });

  it("see what's waiting to be marked and each handler, re-shaped", async () => {
    salesforce();
    staffAnswers.overview = {
      asOf: "2026-12-21T15:00:00Z", debug: "leak",
      toMark: [{ id: TRY, ref: "QT-00001", personId: CONTACT_A, personName: "Ann Example", module: 0, moduleTitle: "Safety", submittedAt: "2026-12-21T14:00:00Z", status: "To mark", written: 2, answers: "leak" }],
      modules: [{ number: 0, title: "Safety", ackText: "leak" }],
      handlers: [{ personId: CONTACT_A, personName: "Ann Example", dogName: "Rex", placement: "Active", done: 0, email: "leak@example.org",
        modules: [{ number: 0, state: "waiting", tries: 1, openedEarly: false, lockedBy: 3, ackNeeded: true, ackSigned: false }] }],
    };
    const cookie = await staff();
    const o = await (await call(e, `${APP}/api/training`, { cookie })).json<Record<string, unknown>>();
    expect(o).toEqual({
      asOf: "2026-12-21T15:00:00Z",
      toMark: [{ id: TRY, ref: "QT-00001", personId: CONTACT_A, personName: "Ann Example", module: 0, moduleTitle: "Safety", submittedAt: "2026-12-21T14:00:00Z", status: "To mark", written: 2 }],
      modules: [{ number: 0, title: "Safety" }],
      handlers: [{ personId: CONTACT_A, personName: "Ann Example", dogName: "Rex", placement: "Active", done: 0,
        modules: [{ number: 0, state: "waiting", tries: 1, openedEarly: false, lockedBy: null, ackNeeded: true, ackSigned: false }] }],
    });
    expect((await call(e, `${APP}/api/training?x=1`, { cookie })).status).toBe(400);
  });

  it("mark written answers with whole points, and the log never holds them", async () => {
    const seen = salesforce();
    const detail = { id: TRY, personId: CONTACT_A, status: "Passed", points: 5, possible: 5, needed: 5, autoPoints: 3, canMark: true,
      writtenAnswers: [{ slot: 1, n: 4, section: "Care", stem: "Explain", guide: "Model answer", answer: "My words", points: 2, max: 2 }] };
    staffAnswers.mark = detail;
    staffAnswers.try = detail;
    const cookie = await staff();
    const mark = (points: unknown, write = true) => call(e, `${APP}/api/training/try/${TRY}/mark`, { cookie, method: "POST", write, body: JSON.stringify({ points }) });
    for (const bad of [[], [1, 2, 3], [-1], [1.5], ["2"], "2", null, [100]]) expect((await mark(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await mark([2], false)).status).toBe(403);
    expect((await call(e, `${APP}/api/training/try/not-an-id/mark`, { cookie, method: "POST", write: true, body: JSON.stringify({ points: [2] }) })).status).toBe(400);
    expect(seen.some((s) => s.url.includes("/wcftrain/v1/mark"))).toBe(false);
    const r = await mark([2]);
    expect(await r.json()).toMatchObject({ status: "Passed", points: 5, writtenAnswers: [{ slot: 1, guide: "Model answer", answer: "My words", points: 2, max: 2 }] });
    expect(JSON.parse(seen.find((s) => s.url.includes("/wcftrain/v1/mark"))!.body!)).toEqual({ id: TRY, points: [2] });
    const log = await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'training.mark'").all<Record<string, unknown>>();
    expect(log.results).toHaveLength(1);
    expect(log.results[0]).toMatchObject({ actor_name: "Pat Staff", record_id: TRY, outcome: "ok", detail: null });
    expect(await (await call(e, `${APP}/api/training/try/${TRY}`, { cookie })).json()).toMatchObject({ autoPoints: 3, canMark: true });
  });

  it("open a module early for a handler, never the safety module", async () => {
    const seen = salesforce();
    staffAnswers.open = { ok: true };
    const cookie = await staff();
    const open = (body: unknown) => call(e, `${APP}/api/training/open`, { cookie, method: "POST", write: true, body: JSON.stringify(body) });
    for (const bad of [{ contactId: CONTACT_A, n: 0 }, { contactId: CONTACT_A, n: 20 }, { contactId: CONTACT_A }, { contactId: "a0XWK0000000TRY001", n: 5 }, { n: 5 }]) {
      expect((await open(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await open({ contactId: CONTACT_A, n: 5 })).status).toBe(200);
    expect(JSON.parse(seen.find((s) => s.url.includes("/wcftrain/v1/open"))!.body!)).toEqual({ contactId: CONTACT_A, n: 5 });
    staffAnswers.open = undefined;
    expect((await open({ contactId: CONTACT_B, n: 5 })).status).toBe(404);
  });
});

// ── Resiliency weekly checks ──
/** A week as Salesforce sends it, with extra fields it should never send, to prove the app drops them. */
const weekCard = (tag: string, last: unknown = null) => ({
  week: 1, title: `Week one for ${tag}`, opensOn: "2026-12-01", open: true, done: last !== null, questions: 2, last, facilitator: "Pat Staff", moduleId: "a0QWK0000000MODULE",
});
/** The fingerprint Salesforce gives the questions as they were read. */
const READ = "0123456789abcdef";
const checksRecord = (contactId: string, tag: string) => ({
  contactId, inClass: true, finished: false, required: true, done: 0, total: 1, classmates: ["Bo Example"], score: 27, weeks: [weekCard(tag)],
});
const reviewRow = (n: number, yours: string, right: string) => ({
  n, type: "mc", stem: `Question ${n}`, choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }], yours, right, correct: yours === right, why: `Because ${n}`, rubric: SECRET,
});
const checkRecord = (contactId: string, tag: string, tried = false) => ({
  ...weekCard(tag), contactId, required: true, version: READ,
  quiz: [{ n: 1, type: "mc", stem: `Question 1 for ${tag}`, choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }], answer: "B", why: "leak" },
    { n: 2, type: "tf", stem: "True or false?", choices: [{ key: "A", text: "True" }, { key: "B", text: "False" }, { key: "C", text: "leak" }] }],
  last: tried ? { at: "2026-12-20T15:00:00Z", right: 1, total: 2, review: [reviewRow(1, "B", "B"), reviewRow(2, "A", "B")], markedBy: "Pat Staff" } : null,
});
let checkLists: Record<string, unknown> = {};
let checkWeeks: Record<string, unknown> = {};
const SEND_OK = (b: Record<string, unknown>) => json({ contactId: b.contact, week: b.week, done: 1, total: 7, required: true,
  try: { at: "2026-12-21T15:00:00Z", right: 1, total: 2, review: [reviewRow(1, "B", "B"), reviewRow(2, "A", "B")], status: "Done" } });
let sendAnswer = SEND_OK;

function checksAnswer(u: URL, init?: RequestInit): Response {
  const p = u.pathname.split("/").pop();
  const contact = u.searchParams.get("contact") ?? "";
  if (init?.method === "POST" && p === "check") return sendAnswer(JSON.parse(String(init.body)) as Record<string, unknown>);
  if (p === "checks") return checkLists[contact] ? json(checkLists[contact]) : json({ error: "not_found" }, 404);
  if (p === "check") return checkWeeks[contact] && u.searchParams.get("week") ? json(checkWeeks[contact]) : json({ error: "not_found" }, 404);
  return json({ error: "not_found" }, 404);
}

describe("weekly checks: a member sees their own and nothing else", () => {
  beforeEach(() => {
    checkLists = { [CONTACT_A]: checksRecord(CONTACT_A, "ANN"), [CONTACT_B]: checksRecord(CONTACT_B, "BO") };
    checkWeeks = { [CONTACT_A]: checkRecord(CONTACT_A, "ANN"), [CONTACT_B]: checkRecord(CONTACT_B, "BO", true) };
    sendAnswer = SEND_OK;
  });
  const asked = (seen: { url: string }[], part: string) => seen.filter((s) => s.url.includes(`/wcfknowledge/v1/${part}?`)).map((s) => new URL(s.url).searchParams.get("contact"));

  it("each member gets their own weeks, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const cA = await (await a.go("/api/member/checks")).json<Record<string, unknown>>();
    const cB = await (await b.go("/api/member/checks")).json<{ weeks: { title: string }[] }>();
    expect(cA).toEqual({ inClass: true, finished: false, required: true, done: 0, total: 1,
      weeks: [{ week: 1, title: "Week one for ANN", opensOn: "2026-12-01", open: true, done: false, questions: 2, last: null }] });
    expect(cB.weeks[0].title).toBe("Week one for BO");
    expect(JSON.stringify(cA)).not.toMatch(/Pat Staff|Bo Example|score|MODULE/);
    expect(asked(seen, "checks")).toEqual([CONTACT_A, CONTACT_B]);
  });

  it("a week carries the questions but never the answers, and only their own try", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const wA = await (await a.go("/api/member/checks/1")).json<Record<string, unknown>>();
    expect(Object.keys(wA).sort()).toEqual(["last", "quiz", "required", "version", "week"]);
    expect(wA.quiz).toEqual([
      { n: 1, type: "mc", stem: "Question 1 for ANN", choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }] },
      { n: 2, type: "tf", stem: "True or false?", choices: [{ key: "A", text: "True" }, { key: "B", text: "False" }] },
    ]);
    expect(wA.version).toBe(READ);
    expect(wA.last).toBeNull();
    expect(unsealed(wA)).not.toMatch(/Pat Staff|leak|answer|why|right|MODULE/);
    const wB = await (await b.go("/api/member/checks/1")).json<{ last: { right: number; total: number; review: Record<string, unknown>[] } }>();
    expect([wB.last.right, wB.last.total]).toEqual([1, 2]);
    expect(wB.last.review[1]).toEqual({ n: 2, type: "mc", stem: "Question 2", choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }], yours: "A", right: "B", correct: false, why: "Because 2" });
    expect(JSON.stringify(wB)).not.toMatch(/Pat Staff|SECRET|marking guide/);
    expect(seen.filter((s) => s.url.includes("/wcfknowledge/v1/check?")).map((s) => Object.fromEntries(new URL(s.url).searchParams)))
      .toEqual([{ contact: CONTACT_A, week: "1" }, { contact: CONTACT_B, week: "1" }]);
  });

  it("refuses every way of naming someone else's checks", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "id", "week"]) {
      for (const p of ["checks", "checks/1"]) expect((await a.go(`/api/member/${p}?${k}=${CONTACT_B}`)).status, `${p} ${k}`).toBe(400);
      expect((await a.go(`/api/member/checks/1?${k}=${CONTACT_B}`, { method: "POST", body: { version: READ, answers: { 1: "B" } } })).status, `post ${k}`).toBe(400);
    }
    for (const p of [`/api/member/checks/${CONTACT_B}`, `/api/member/checks/1/${CONTACT_B}`, "/api/member/checks/0", "/api/member/checks/8", "/api/member/checks/01",
      "/api/member/checks/1x", `/api/member/check/${CONTACT_B}`]) {
      expect([401, 404], p).toContain((await a.go(p)).status);
    }
    // The body can't name anyone either: Salesforce is asked about the session's Contact and the path's week.
    const r = await a.post("/api/member/checks/1", { contact: CONTACT_B, contactId: CONTACT_B, week: 5, version: READ, answers: { 1: "b", 2: "A" } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ done: 1, total: 7, required: true,
      try: { at: "2026-12-21T15:00:00Z", right: 1, total: 2, review: [
        { n: 1, type: "mc", stem: "Question 1", choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }], yours: "B", right: "B", correct: true, why: "Because 1" },
        { n: 2, type: "mc", stem: "Question 2", choices: [{ key: "A", text: "a" }, { key: "B", text: "b" }], yours: "A", right: "B", correct: false, why: "Because 2" },
      ] } });
    expect(JSON.parse(seen.find((s) => s.url.includes("/wcfknowledge/v1/check") && s.method === "POST")!.body!)).toEqual({ contact: CONTACT_A, week: 1, version: READ, answers: { 1: "B", 2: "A" } });
    expect(seen.some((s) => s.url.includes(CONTACT_B) || (s.body ?? "").includes(CONTACT_B))).toBe(false);
    // No count goes in the activity log.
    const logged = (await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action = 'member.check'").all()).results;
    expect(logged).toEqual([{ action: "member.check", detail: "week 1" }]);
  });

  it("takes only letters for questions, and nothing from anyone signed out", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const answers of [{}, { 1: "E" }, { 1: "AB" }, { 0: "A" }, { x: "A" }, { 1: 1 }, { 1: "My own words" }, "A", null, Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, "A"]))]) {
      expect((await a.post("/api/member/checks/1", { version: READ, answers })).status, JSON.stringify(answers)).toBe(400);
    }
    expect((await a.go("/api/member/checks/1", { method: "POST", body: { version: READ, answers: { 1: "A" }, pad: "x".repeat(5000) } })).status).toBe(413);
    // Without saying which questions were read, it could be answers to older ones: read them again.
    for (const version of [undefined, null, 7, "", "0123", `${READ}0`, READ.toUpperCase()]) {
      const r = await a.post("/api/member/checks/1", { version, answers: { 1: "A" } });
      expect([r.status, r.body], String(version)).toEqual([409, { error: "changed" }]);
    }
    // Writes need the app's own header, like every other write.
    expect((await a.go("/api/member/checks/1", { method: "POST", write: false, body: { version: READ, answers: { 1: "A" } } })).status).toBe(403);
    const none = new Browser(e);
    for (const p of ["/api/member/checks", "/api/member/checks/1"]) expect((await none.go(p)).status).toBe(401);
    expect((await none.post("/api/member/checks/1", { version: READ, answers: { 1: "A" } })).status).toBe(401);
    expect(seen.some((s) => s.url.includes("/wcfknowledge/"))).toBe(false);
  });

  it("passes on Salesforce's refusals, and shows nothing when it answers for someone else", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const [status, error] of [[409, "not_open"], [409, "changed"], [400, "incomplete"], [400, "bad_answer"]] as const) {
      sendAnswer = () => json({ error }, status);
      const r = await a.post("/api/member/checks/1", { version: READ, answers: { 1: "A" } });
      expect([r.status, r.body]).toEqual([status, { error }]);
    }
    sendAnswer = () => json({ error: "server_error" }, 500);
    expect((await a.post("/api/member/checks/1", { version: READ, answers: { 1: "A" } })).body).toEqual({ error: "salesforce_unavailable" });
    sendAnswer = (b) => json({ contactId: CONTACT_B, week: b.week, done: 1, total: 7, try: { right: 1, total: 2, review: [reviewRow(1, "B", "B")] } });
    expect((await a.post("/api/member/checks/1", { version: READ, answers: { 1: "A" } })).status).toBe(502);

    checkLists[CONTACT_A] = checksRecord(CONTACT_B, "BO");
    checkWeeks[CONTACT_A] = { ...checkRecord(CONTACT_A, "ANN"), contactId: undefined };
    for (const p of ["checks", "checks/1"]) {
      const r = await a.go(`/api/member/${p}`);
      expect([p, r.status, await r.json()]).toEqual([p, 502, { error: "salesforce_unavailable" }]);
    }
    delete checkWeeks[CONTACT_A];
    expect((await a.go("/api/member/checks/1")).status).toBe(404);
  });

  it("their menu gets yes or no about themselves only, from the answers Salesforce already gives", async () => {
    const step = (done: boolean) => ({ label: "Interest form received", done, date: null });
    const track = (stage: string, done: boolean) => ({ key: "resiliency", stage, followUps: [], steps: [step(done), step(false)] });
    const dog = { key: "k9", stage: "review", steps: [step(true)] };
    const week = (over: object) => ({ ...weekCard("X"), ...over });
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const place = async (of: string, who: typeof a, tracks: unknown[], checks: object) => {
      answers[of] = { contactId: of, firstName: "X", tracks };
      checkLists[of] = { ...checksRecord(of, "X"), ...checks };
      return (await who.go("/api/member/place")).json();
    };
    // In a class with a check for it, waiting for a class, and only a dog application (Salesforce still lists the Resiliency steps, none done).
    expect(await place(CONTACT_A, a, [track("class", true), dog], {})).toEqual({ resiliency: true, finished: false, checks: true });
    expect(await place(CONTACT_A, a, [track("waiting", true)], { inClass: false })).toEqual({ resiliency: true, finished: false, checks: false });
    expect(await place(CONTACT_B, b, [track("interest", false), dog], { inClass: false })).toEqual({ resiliency: false, finished: false, checks: false });
    // Finished: the weekly checks stay while one is open and not done.
    expect(await place(CONTACT_A, a, [track("finished", true)], { finished: true, weeks: [week({ open: true, done: false })] })).toEqual({ resiliency: true, finished: true, checks: true });
    expect(await place(CONTACT_A, a, [track("finished", true)], { finished: true, weeks: [week({ open: true, done: true })] })).toEqual({ resiliency: true, finished: true, checks: false });
    // Each was asked about with the session's Contact, and nobody can ask about someone else.
    const about = seen.filter((x) => /\/(home|checks)\?/.test(x.url)).map((x) => new URL(x.url).searchParams.get("contact"));
    expect(about.filter((x) => x === CONTACT_B)).toHaveLength(2);
    expect(about.every((x) => x === CONTACT_A || x === CONTACT_B)).toBe(true);
    for (const k of ["contact", "contactId", "id"]) expect((await a.go(`/api/member/place?${k}=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`/api/member/place/${CONTACT_B}`)).status).toBe(404);
    expect((await new Browser(e).go("/api/member/place")).status).toBe(401);
    // Salesforce answering for someone else, on either read, is refused.
    answers[CONTACT_A] = { contactId: CONTACT_B, firstName: "Bo", tracks: [] };
    expect((await a.go("/api/member/place")).status).toBe(502);
    answers[CONTACT_A] = { contactId: CONTACT_A, firstName: "Ann", tracks: [] };
    checkLists[CONTACT_A] = checksRecord(CONTACT_B, "BO");
    expect((await a.go("/api/member/place")).status).toBe(502);
  });
});

describe("the 3D dog lessons are for handlers, decided by the session's own Contact", () => {
  it("naming a handler, or their dog, opens nothing for someone who isn't one", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    fake.dogs[CONTACT_B] = [];
    const L = "/api/member/handler/dog-lessons";
    expect((await a.go(L)).status).toBe(200);
    expect((await b.go(L)).status).toBe(403);
    for (const q of [`?contact=${CONTACT_A}`, `?dog=${DOG_A}`]) expect((await b.go(L + q)).status).toBe(400);
    expect((await b.go(`/dog3d/models/dog.glb?contact=${CONTACT_A}`)).status).toBe(403);
    expect((await new Browser(e).go(L)).status).toBe(401);
    const asked = seen.filter((s) => s.url.includes("/wcfmemberhandler/")).map((s) => new URL(s.url).searchParams.get("contact"));
    expect(asked.slice(1).every((x) => x === CONTACT_B)).toBe(true);
  });
});

describe("a dog's emergency page, insurance and training record belong to its handler", () => {
  const P = "/api/member/dog-emergency", on = { ...e, DOG_EMERGENCY: "1" } as Env;
  const text = { care: "Keep the leash on.", health: null, kinName: null, kinRelation: null, kinPhone: null, vetName: null, vetPhone: null, own: {} };
  const mine = async (b: Browser) => (await b.go(P)).json<MemberTags>();

  it("someone else's dog can't be read, changed, put up or taken down", async () => {
    resetTags();
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", on), b = await join(CONTACT_B, "bo@example.org", on);
    const dogA = (await mine(a)).dogs[0].ref;
    expect((await a.post(`${P}/save`, { dog: dogA, shows: ["care"], ...text })).status).toBe(200);
    expect((await a.post(`${P}/start`, { dog: dogA, agree: TAG_TERMS.version })).status).toBe(200);
    const n = tf.calls.length;
    for (const [what, more] of [["save", { shows: [], ...text }], ["start", { agree: TAG_TERMS.version }], ["stop", {}], ["lost", {}], ["insurance", { insurer: "X", policy: null, phone: null, ends: null }]] as const)
      for (const dog of [dogA, DOG_A]) expect([what, (await b.post(`${P}/${what}`, { dog, ...more })).body]).toEqual([what, { error: "bad_dog" }]);
    expect((await b.go(`${P}/record/${dogA}.pdf`)).status).toBe(404);
    expect((await b.go(`${P}?contact=${CONTACT_A}`)).status).toBe(400);
    expect(tf.calls.length).toBe(n);
    expect(tf.rows).toHaveLength(1);
    expect(tf.rows[0]).toMatchObject({ contact: CONTACT_A, up: true, care: "Keep the leash on." });
    // B sees a page of their own that was never made.
    expect((await mine(b)).dogs.map((d) => [d.name, d.page])).toEqual([["Scout", null]]);
    for (const c of tf.calls) expect([CONTACT_A, CONTACT_B]).toContain(c.body.contact ?? new URL(c.url).searchParams.get("contact"));
    expect(JSON.stringify(await mine(a))).not.toMatch(/a0X(WK|SA)|003WK|leak/i);
  });

  it("an answer about anyone else is refused, and signed out there is nothing", async () => {
    resetTags();
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", on), dog = (await mine(a)).dogs[0].ref;
    tf.lie = CONTACT_B;
    expect((await a.go(P)).status).toBe(502);
    expect((await a.go(`${P}/record/${dog}.pdf`)).status).toBe(502);
    expect((await a.post(`${P}/stop`, { dog })).status).toBe(502);
    for (const p of ["", "/card.pdf", `/record/${dog}.pdf`]) expect((await call(on, `${APP}${P}${p}`)).status).toBe(401);
  });
});

describe("a dog handler's uploads are theirs alone", () => {
  const dogOf = async (b: Browser) => (await (await b.go("/api/member/handler")).json<{ dogs: { ref: string }[] }>()).dogs[0].ref;
  const uploadsOf = async (b: Browser) => (await (await b.go("/api/member/handler/uploads")).json<{ uploads: { ref: string; kind: string }[] }>()).uploads;
  async function video(b: Browser, dog: string): Promise<string> {
    const v = MP4(400);
    const { token } = (await b.post("/api/member/handler/media/start", { kind: "video", dog, date: today(), name: "v.mp4", type: "video/mp4", size: v.length })).body as { token: string };
    const { etag } = await (await putPart(e, b, token, 1, v)).json<{ etag: string }>();
    return ((await b.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).body.upload as { ref: string }).ref;
  }

  it("Salesforce is only ever asked about the signed-in member's own Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    await sendForm(e, a, receiptFields(await dogOf(a)), JPEG);
    await sendForm(e, b, receiptFields(await dogOf(b)), JPEG);
    await video(a, await dogOf(a));
    const fromA = await uploadsOf(a), fromB = await uploadsOf(b);
    expect(fromA.map((x) => x.kind).sort()).toEqual(["receipt", "video"]);
    expect(fromB.map((x) => x.kind)).toEqual(["receipt"]);
    // The refs differ, and none of them is a Salesforce id.
    expect(JSON.stringify([fromA, fromB])).not.toMatch(/a0X(WK|SA)|003WK/);
    for (const s of seen.filter((x) => x.url.includes("/wcfmemberhandler/"))) {
      const asked = new URL(s.url).searchParams.get("contact") ?? (s.body ? (JSON.parse(s.body) as { contact?: string }).contact : undefined);
      expect([CONTACT_A, CONTACT_B]).toContain(asked);
    }
    expect(fake.asked.filter((x) => x.endsWith(CONTACT_A)).length).toBeGreaterThan(0);
  });

  it("the expense report has the signed-in member's receipts only, and nobody signed out gets one", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    await sendForm(e, a, receiptFields(await dogOf(a)), JPEG);
    const url = `/api/member/handler/expenses/${today().slice(0, 4)}.pdf`;
    expect((await a.go(url)).status).toBe(200);
    // Bo has no receipts, and naming Ann changes nothing.
    expect(await (await b.go(url)).json()).toEqual({ error: "no_receipts" });
    expect((await b.go(`${url}?contact=${CONTACT_A}`)).status).toBe(400);
    expect((await b.go(`/api/member/handler/expenses/${CONTACT_A}.pdf`)).status).toBe(404);
    expect(seen.filter((s) => s.url.includes("/v1/expenses")).map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_B]);
    expect((await new Browser(e).go(url)).status).toBe(401);
    // An answer about anyone else makes no PDF.
    fake.lie = CONTACT_B;
    expect((await a.go(url)).status).toBe(502);
    fake.lie = null;
  });

  it("someone else's dog, upload or file can't be reached with their refs", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const dogA = await dogOf(a);
    await sendForm(e, a, { kind: "document", dog: dogA, category: "Vet visit", date: today() }, PDF, "visit.pdf");
    const [refA] = await uploadsOf(a);
    const asked = fake.asked.length;

    expect(await (await sendForm(e, b, receiptFields(dogA), JPEG)).json()).toEqual({ error: "bad_dog" });
    expect((await b.post("/api/member/handler/media/start", { kind: "photo", dog: dogA, date: today(), name: "p.jpg", type: "image/jpeg", size: 300 })).body).toEqual({ error: "bad_dog" });
    expect((await b.go(`/api/member/handler/uploads/${refA.ref}/file`)).status).toBe(404);
    expect((await b.post(`/api/member/handler/uploads/${refA.ref}/amend`, { kind: "document", category: "Vaccination record", date: today() })).status).toBe(404);
    expect((await b.post(`/api/member/handler/uploads/${refA.ref}/remove`)).status).toBe(404);
    // A dog ref is not an upload ref, and the other way round.
    expect((await a.go(`/api/member/handler/uploads/${dogA}/file`)).status).toBe(404);
    expect(await (await sendForm(e, a, receiptFields(refA.ref), JPEG)).json()).toEqual({ error: "bad_dog" });
    // None of that reached Salesforce.
    expect(fake.asked.length).toBe(asked);
    expect(fake.uploads).toHaveLength(1);
    expect(fake.uploads[0]).toMatchObject({ contact: CONTACT_A, category: "Vet visit" });
    // A raw Salesforce id in place of a ref is refused too.
    expect((await a.go(`/api/member/handler/uploads/${fake.uploads[0].id}/file`)).status).toBe(404);
    expect(await (await sendForm(e, a, receiptFields(DOG_A), JPEG)).json()).toEqual({ error: "bad_dog" });
  });

  it("heats and lab results: someone else's dog, heat or paper can't be reached", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    await sendForm(e, a, { kind: "document", dog: await dogOf(a), category: "Lab result", date: today() }, PDF, "labs.pdf");
    const H = "/api/member/dog-health";
    interface Health { dogs: { ref: string; name: string; heats: { ref: string }[]; papers: { ref: string }[] }[] }
    const read = async (x: Browser) => (await x.go(H)).json<Health>();
    const heat = (dog: string) => ({ dog, on: today(), signs: ["Bleeding"], note: "" });
    const [dogA] = (await read(a)).dogs, [dogB] = (await read(b)).dogs;
    expect([dogA.name, dogB.name]).toEqual(["Ranger", "Scout"]);
    expect((await a.post(`${H}/heat`, heat(dogA.ref))).status).toBe(200);
    const own = (await read(a)).dogs[0];
    expect((await read(b)).dogs[0]).toMatchObject({ heats: [], papers: [] });
    expect(JSON.stringify(own)).not.toMatch(/a0XWK|003WK|leak/i);
    // A handler reads what the DNA report says about their dog, never the report number or what it says about the parents.
    expect(own).toMatchObject({ dna: { breeds: [{ name: "Belgian Malinois", percent: 100 }], staff: null } });
    expect(JSON.stringify(own)).not.toContain("Does not match");

    const asked = fake.asked.length;
    expect((await b.post(`${H}/heat`, heat(own.ref))).body).toEqual({ error: "bad_dog" });
    expect((await b.post(`${H}/heat/remove`, { heat: own.heats[0].ref })).status).toBe(400);
    const fix = { heat: own.heats[0].ref, on: today(), signs: [], note: "" };
    expect((await b.post(`${H}/heat/change`, fix)).status).toBe(400);
    expect((await a.post(`${H}/heat/change`, { ...fix, heat: own.papers[0].ref })).status).toBe(400);
    expect((await a.post(`${H}/heat/change`, { ...fix, contact: CONTACT_B })).status).toBe(400);
    expect((await b.post(`${H}/tests`, { paper: own.papers[0].ref, tests: [] })).status).toBe(400);
    // A Salesforce Id, another kind of ref, or a Contact in the request opens nothing.
    expect((await b.post(`${H}/heat`, heat(DOG_A))).body).toEqual({ error: "bad_dog" });
    expect((await a.post(`${H}/heat/remove`, { heat: own.papers[0].ref })).status).toBe(400);
    expect((await b.post(`${H}/heat`, { ...heat(dogB.ref), contact: CONTACT_A })).status).toBe(400);
    expect((await b.go(`${H}?contact=${CONTACT_A}`)).status).toBe(400);
    expect(fake.asked.length).toBe(asked);
    expect(fake.heats).toHaveLength(1);

    fake.lie = CONTACT_A;
    expect((await b.go(H)).status).toBe(502);
    fake.lie = null;
    expect((await new Browser(e).go(H)).status).toBe(401);
  });

  it("the feeding tracker: each handler's own dog only, and an answer about anyone else is refused", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), F = "/api/member/dog-feeding";
    interface Book { ref: string; name: string; plan: unknown; copy: string | null; days: { day: string; note: string | null }[]; supplies: unknown }
    const read = async (x: Browser) => (await (await x.go(F)).json<{ dogs: Book[] }>()).dogs;
    const [dogA] = await read(a), [dogB] = await read(b);
    expect([dogA.name, dogB.name, dogA.plan, dogA.days, dogA.supplies]).toEqual(["Ranger", "Scout", null, [], null]);
    const plan = { startsOn: today(), weightLb: 60, factor: 1.6, foodKcalKg: 3600 }, day = { day: today(), mainG: 340, note: "Ann wrote this" };
    const supplies = { dogs: 1, days: 30, products: [{ source: "main", unit: "lb wt", pack: 30, price: 60 }] };
    expect((await a.post(`${F}/plan`, { dog: dogA.ref, plan })).status).toBe(200);
    expect((await a.post(`${F}/day`, { dog: dogA.ref, day })).status).toBe(200);
    expect((await a.post(`${F}/supplies`, { dog: dogA.ref, supplies })).status).toBe(200);
    const [own] = await read(a);
    expect(own).toMatchObject({ plan: { startsOn: today(), weightLb: 60 }, days: [{ day: today(), mainG: 340, note: "Ann wrote this" }], supplies: { products: [{ price: 60 }] } });
    const copy = own.copy, entry = { key: "press-0001", at: "07:05", kind: "main", grams: 180 };
    expect(JSON.stringify(own)).not.toMatch(/a0XWK|003WK|leak/i);
    const file = await a.go(`${F}/record/${own.ref}/WCF-feeding-30.pdf`);
    expect([file.status, pdfWords(new Uint8Array(await file.arrayBuffer())).words.includes("Ann wrote this")]).toEqual([200, true]);
    expect((await read(b))[0]).toMatchObject({ plan: null, copy: null, days: [], supplies: null });

    const asked = fake.asked.length;
    for (const dog of [own.ref, DOG_A, undefined, null]) {
      expect((await b.post(`${F}/plan`, { dog, plan })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/day`, { dog, day })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/day/remove`, { dog, day: today() })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/supplies`, { dog, supplies })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/entry`, { dog, day: today(), entry })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/entry/remove`, { dog, day: today(), key: entry.key })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.post(`${F}/done`, { dog, day: today(), done: true })).body, String(dog)).toEqual({ error: "bad_dog" });
      expect((await b.go(`${F}/record/${encodeURIComponent(String(dog))}/WCF-feeding-30.pdf`)).status, String(dog)).toBe(404);
    }
    // A Contact in the request, or in what it carries, is refused before Salesforce is asked.
    expect((await b.post(`${F}/day/remove`, { dog: dogB.ref, day: today(), contact: CONTACT_A })).status).toBe(400);
    expect((await b.post(`${F}/day`, { dog: dogB.ref, day: { ...day, contact: CONTACT_A } })).status).toBe(400);
    expect((await b.post(`${F}/plan`, { dog: dogB.ref, plan: { ...plan, handler: CONTACT_A } })).status).toBe(400);
    expect((await b.post(`${F}/entry`, { dog: dogB.ref, day: today(), entry: { ...entry, contact: CONTACT_A } })).status).toBe(400);
    // Nobody at WCF is asked about a plan, or answers one.
    for (const p of ["ask", "review"]) expect((await b.post(`${F}/${p}`, { dog: dogB.ref, copy })).status, p).toBe(404);
    expect((await b.go(`${F}?contact=${CONTACT_A}`)).status).toBe(400);
    expect(fake.asked.length).toBe(asked);
    expect(fake.feeding).toHaveLength(1);
    expect(fake.feeding[0].days).toHaveLength(1);

    fake.lie = CONTACT_A;
    expect((await b.go(F)).status).toBe(502);
    expect((await b.post(`${F}/day`, { dog: dogB.ref, day })).status).toBe(502);
    expect((await b.go(`${F}/record/${dogB.ref}/WCF-feeding-30.pdf`)).status).toBe(502);
    fake.lie = null;
    expect((await new Browser(e).go(`${F}/record/${dogB.ref}/WCF-feeding-30.pdf`)).status).toBe(401);
    for (const p of ["", "/plan", "/day", "/day/remove", "/supplies", "/entry", "/entry/remove", "/done"]) expect((p ? (await new Browser(e).post(`${F}${p}`, {})).status : (await new Browser(e).go(F)).status), p).toBe(401);
  });

  it("an upload begun by one member can't be continued, finished or stopped by another", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const v = MP4(500);
    const { token } = (await a.post("/api/member/handler/media/start", { kind: "video", dog: await dogOf(a), date: today(), name: "v.mp4", type: "video/mp4", size: v.length })).body as { token: string };
    expect(await (await putPart(e, b, token, 1, v)).json()).toEqual({ error: "bad_upload" });
    const { etag } = await (await putPart(e, a, token, 1, v)).json<{ etag: string }>();
    expect((await b.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).body).toEqual({ error: "bad_upload" });
    expect((await b.post("/api/member/handler/media/abort", { token })).body).toEqual({ error: "bad_upload" });
    expect(fake.uploads).toHaveLength(0);
    expect((await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).status).toBe(200);
    expect(fake.uploads[0].contact).toBe(CONTACT_A);
  });

  it("an answer about anyone else is refused, and a video it would have recorded is thrown away", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const dog = await dogOf(a);
    await sendForm(e, a, { kind: "document", dog, category: "Vet visit", date: today() }, PDF, "visit.pdf");
    const [doc] = await uploadsOf(a);
    fake.fileLie = CONTACT_B;
    const r = await a.go(`/api/member/handler/uploads/${doc.ref}/file`);
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain("%PDF");
    fake.fileLie = null;
    fake.lie = CONTACT_B;
    for (const p of ["/api/member/handler", "/api/member/handler/uploads"]) expect((await a.go(p)).status, p).toBe(502);
    expect((await sendForm(e, a, receiptFields(dog), JPEG)).status).toBe(502);
    fake.lie = null;
    const v = MP4(400);
    const { token } = (await a.post("/api/member/handler/media/start", { kind: "video", dog, date: today(), name: "v.mp4", type: "video/mp4", size: v.length })).body as { token: string };
    const { etag } = await (await putPart(e, a, token, 1, v)).json<{ etag: string }>();
    fake.lie = CONTACT_B;
    expect((await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).status).toBe(502);
    expect((await e.MEDIA!.list()).objects).toHaveLength(0);
  });

  it("practice sessions: logged and listed for the session's Contact only; someone else's can't be taken back", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const dogA = await dogOf(a), dogB = await dogOf(b);
    const placeA = await placeToken(a, today()), placeB = await placeToken(b, today());
    const s = (await a.post("/api/member/handler/practice", { dog: dogA, date: today(), minutes: 20, skills: ["Sit"], note: "Good focus", where: placeA })).body.session as { ref: string };
    const asked = fake.asked.length;
    // Bo can't log against Ann's dog, name a Contact, or take Ann's session back.
    expect((await b.post("/api/member/handler/practice", { dog: dogA, date: today(), minutes: 20, skills: ["Sit"], note: "Good focus", where: placeB })).body).toEqual({ error: "bad_dog" });
    expect((await b.post("/api/member/handler/practice", { dog: dogB, date: today(), minutes: 20, skills: ["Sit"], note: "Good focus", where: placeB, contact: CONTACT_A })).status).toBe(400);
    expect((await b.post(`/api/member/handler/practice/${s.ref}/remove`)).status).toBe(404);
    // The place and weather Ann looked up are sealed for her and that day: Bo can't log them, and she can't move them to another day.
    const { token } = (await a.post("/api/member/handler/practice/weather", { date: today(), time: "00:00", place: "33458" })).body as { token: string };
    const plain = { date: today(), minutes: 20, skills: ["Sit"], note: "Good focus" };
    expect((await b.post("/api/member/handler/practice", { ...plain, dog: dogB, where: token })).body).toEqual({ error: "place_again" });
    expect((await a.post("/api/member/handler/practice", { ...plain, dog: dogA, date: new Date(Date.parse(today()) - 86_400_000).toISOString().slice(0, 10), where: token })).body).toEqual({ error: "place_again" });
    expect((await a.post("/api/member/handler/practice", { ...plain, dog: dogA, where: dogA })).body).toEqual({ error: "place_again" });
    expect((await b.post("/api/member/handler/practice/weather", { date: today(), time: "00:00", place: "33458", contact: CONTACT_A })).status).toBe(400);
    // A dog ref or an upload ref is not a session ref; a raw Salesforce id isn't either.
    expect((await a.post(`/api/member/handler/practice/${dogA}/remove`)).status).toBe(404);
    expect((await a.post(`/api/member/handler/practice/${fake.sessions[0].id}/remove`)).status).toBe(404);
    // None of that reached Salesforce.
    expect(fake.asked.length).toBe(asked);
    expect(fake.sessions).toHaveLength(1);
    expect((await (await b.go("/api/member/handler/practice")).json<{ sessions: unknown[] }>()).sessions).toEqual([]);
    for (const x of seen.filter((v) => v.url.includes("/wcfmemberhandler/v1/practice"))) {
      const who = new URL(x.url).searchParams.get("contact") ?? (JSON.parse(x.body!) as { contact: string }).contact;
      expect([CONTACT_A, CONTACT_B]).toContain(who);
    }
    // An answer about someone else is refused.
    fake.lie = CONTACT_B;
    expect((await a.go("/api/member/handler/practice")).status).toBe(502);
    expect((await a.post("/api/member/handler/practice", { dog: dogA, date: today(), minutes: 5, skills: ["Sit"], note: "Good focus", where: placeA })).status).toBe(502);
    expect((await a.post(`/api/member/handler/practice/${s.ref}/remove`)).status).toBe(502);
  });

  it("command levels: set and read for the session's Contact and their own dog only", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const dogA = await dogOf(a), dogB = await dogOf(b);
    expect((await a.post("/api/member/handler/practice/level", { dog: dogA, skill: "Sit", percent: 80 })).status).toBe(200);
    const asked = fake.asked.length;
    expect((await b.post("/api/member/handler/practice/level", { dog: dogA, skill: "Sit", percent: 5 })).body).toEqual({ error: "bad_dog" });
    expect((await b.post("/api/member/handler/practice/level", { dog: dogB, skill: "Sit", percent: 5, contact: CONTACT_A })).status).toBe(400);
    expect(fake.asked.length).toBe(asked);
    expect((await (await b.go("/api/member/handler/practice")).json<{ dogs: { levels: unknown }[] }>()).dogs.map((d) => d.levels)).toEqual([{}]);
    expect(fake.levels.map((l) => [l.contact, l.percent])).toEqual([[CONTACT_A, 80]]);
    // An answer about someone else is refused.
    fake.lie = CONTACT_B;
    expect((await a.post("/api/member/handler/practice/level", { dog: dogA, skill: "Sit", percent: 5 })).status).toBe(502);
    expect((await a.go("/api/member/handler/practice/lesson/Sit")).status).toBe(502);
  });

  it("reminders come only from the member's own records, for the dogs they have now", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const soon = new Date(Date.now() + 10 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    await sendForm(e, b, { kind: "document", dog: await dogOf(b), category: "Vaccination record", date: today(), due: soon.replace(/^\d{4}/, (y) => String(Number(y) + 1)), dueFor: "Bo's shot" }, PDF, "r.pdf");
    fake.uploads[0].dueOn = soon;
    expect((await (await a.go("/api/member/handler")).json<{ reminders: unknown[] }>()).reminders).toEqual([]);
    expect((await (await b.go("/api/member/handler")).json<{ reminders: { what: string }[] }>()).reminders.map((r) => r.what)).toEqual(["Bo's shot"]);
    // A record of a dog no longer theirs is left out.
    fake.uploads[0].dogId = DOG_A;
    expect((await (await b.go("/api/member/handler")).json<{ reminders: unknown[] }>()).reminders).toEqual([]);
  });

  it("a dog's name: changed by its own handler only, for the session's Contact", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const dogA = await dogOf(a), dogB = await dogOf(b), was = fake.dogs[CONTACT_A][0].name;
    const asked = fake.asked.length;
    expect((await b.post(`/api/member/handler/dog/${dogA}/name`, { name: "Rex" })).body).toEqual({ error: "bad_dog" });
    expect((await b.post(`/api/member/handler/dog/${DOG_A}/name`, { name: "Rex" })).body).toEqual({ error: "bad_dog" });
    expect((await b.post(`/api/member/handler/dog/${dogB}/name`, { name: "Rex", contact: CONTACT_A })).status).toBe(400);
    expect(fake.asked.length).toBe(asked);
    expect((await b.post(`/api/member/handler/dog/${dogB}/name`, { name: "Rex" })).status).toBe(200);
    expect([fake.dogs[CONTACT_A][0].name, fake.dogs[CONTACT_B][0].name]).toEqual([was, "Rex"]);
    // An answer about someone else is refused.
    fake.lie = CONTACT_B;
    expect((await a.post(`/api/member/handler/dog/${dogA}/name`, { name: "Rex" })).status).toBe(502);
  });

  it("a dog's photo: added and seen by its own handler only, for the session's Contact", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const dogA = await dogOf(a);
    const send = (who: Browser, ref: string, bytes: Uint8Array, type = "image/jpeg") =>
      call(e, `${APP}/api/member/handler/dog/${ref}/photo`, { method: "POST", write: true, cookie: cookie(who), body: bytes, headers: { "content-type": type, "CF-Connecting-IP": "203.0.113.7" } });
    expect((await a.go(`/api/member/handler/dog/${dogA}/photo`)).status).toBe(404);
    expect((await send(a, dogA, testJpeg(480, 480, { exif: "GPS home" }))).status).toBe(200);
    expect(new TextDecoder().decode(fake.photos[DOG_A])).not.toContain("GPS");
    const seen = await a.go(`/api/member/handler/dog/${dogA}/photo`);
    expect([seen.status, seen.headers.get("Content-Type")]).toEqual([200, "image/jpeg"]);
    const asked = fake.asked.length;
    expect((await b.go(`/api/member/handler/dog/${dogA}/photo`)).status).toBe(404);
    expect((await send(b, dogA, testJpeg(480, 480))).status).toBe(400);
    expect((await send(a, dogA, PDF)).status).toBe(400);
    expect((await send(a, dogA, testJpeg(480, 480), "image/png")).status).toBe(400);
    expect(fake.asked.length).toBe(asked);
    // Salesforce has the last word: a dog that has moved to someone else is no longer theirs.
    const dogs = fake.dogs[CONTACT_A];
    fake.dogs[CONTACT_A] = fake.dogs[CONTACT_B];
    expect((await a.go(`/api/member/handler/dog/${dogA}/photo`)).status).toBe(404);
    expect((await (await send(a, dogA, testJpeg(480, 480))).json())).toEqual({ error: "not_your_dog" });
    fake.dogs[CONTACT_A] = dogs;
    // An answer about someone else is refused.
    fake.fileLie = CONTACT_B;
    expect((await a.go(`/api/member/handler/dog/${dogA}/photo`)).status).toBe(502);
    fake.lie = CONTACT_B;
    expect((await send(a, dogA, testJpeg(480, 480))).status).toBe(502);
  });

  it("the nutrition handbook: for someone with a dog placed with them only, asked for as the session's Contact", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const r = await a.go("/api/member/handler/handbook"), text = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ book: { steps: [{ kicker: null, title: "Sample part", slide: null, lines: [], notes: [{ kind: "p", text: "Sample text." }] }] }, files: ["pdf", "xlsx"] });
    for (const [f, type] of Object.entries(HANDBOOK_TYPES)) {
      const file = await a.go(`/api/member/handler/handbook/${f}`);
      expect([file.status, file.headers.get("Content-Type"), file.headers.get("Content-Disposition")]).toEqual([200, type, expect.stringMatching(new RegExp(`^attachment; filename="WCF-[\\w-]+\\.${f}"`))]);
    }
    const asked = fake.asked.length;
    for (const f of ["docx", "PDF", "../me", "pdf%2F..%2Fme"]) expect((await a.go(`/api/member/handler/handbook/${f}`)).status, f).toBe(404);
    expect(fake.asked.length).toBe(asked);
    // Answers about someone else are refused.
    fake.fileLie = CONTACT_B;
    expect((await a.go("/api/member/handler/handbook/pdf")).status).toBe(502);
    fake.lie = CONTACT_B;
    expect((await a.go("/api/member/handler/handbook")).status).toBe(502);
    fake.lie = fake.fileLie = null;
    // Nobody without a dog, though the menu check still answers them.
    fake.dogs[CONTACT_A] = [];
    expect((await a.go("/api/member/handler/handbook")).status).toBe(400);
    expect((await a.go("/api/member/handler/handbook/pdf")).status).toBe(400);
    expect(await (await a.go("/api/member/handler")).json()).toEqual({ handler: false, dogs: [] });
  });

  it("handler routes take no query string, and need a member sign-in", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const dog = await dogOf(a);
    await sendForm(e, a, receiptFields(dog), JPEG);
    const [up] = await uploadsOf(a);
    const pr = (await a.post("/api/member/handler/practice", { dog, date: today(), minutes: 20, skills: ["Sit"], note: "Good focus", where: await placeToken(a, today()) })).body.session as { ref: string };
    const routes: [string, string][] = [["GET", ""], ["GET", "/uploads"], ["POST", "/file"], ["POST", "/media/start"], ["PUT", "/media/part/1"], ["POST", "/media/finish"],
      ["POST", "/media/abort"], ["GET", `/uploads/${up.ref}/file`], ["POST", `/uploads/${up.ref}/amend`], ["POST", `/uploads/${up.ref}/remove`],
      ["GET", "/practice"], ["POST", "/practice"], ["POST", `/practice/${pr.ref}/remove`],
      ["POST", "/practice/weather"], ["GET", `/practice/history/${dog}/2026-01-01_2026-06-30.pdf`],
      ["POST", "/practice/level"], ["GET", "/practice/lesson/Sit"], ["GET", `/dog/${dog}/photo`], ["POST", `/dog/${dog}/photo`],
      ["GET", "/handbook"], ["GET", "/handbook/pdf"], ["GET", "/handbook/xlsx"]];
    const asked = fake.asked.length;
    for (const [method, p] of routes) {
      expect((await a.go(`/api/member/handler${p}?contact=${CONTACT_B}`, { method, body: method === "GET" ? undefined : {} })).status, `${method} ${p}`).toBe(400);
      expect((await new Browser(e).go(`/api/member/handler${p}`, { method, body: method === "GET" ? undefined : {} })).status, `${method} ${p} signed out`).toBe(401);
    }
    expect(fake.asked.length).toBe(asked);
    expect(fake.uploads).toHaveLength(1);
    expect(fake.sessions).toHaveLength(1);
  });

  it("staff see records coming due and practice only through their own sign-in, re-shaped", async () => {
    salesforce();
    const soon = new Date(Date.now() + 5 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    staffDue = [{ id: "a0XWK00000UP0001AA", handlerId: CONTACT_A, handlerName: "Ann Example", dogId: DOG_A, dogName: "Ranger", category: "Vaccination record", takenOn: today(),
      dueOn: soon, dueFor: "Rabies", createdDate: new Date().toISOString(), documentId: "069WK0000000001AAA", email: "leak@example.org", staffNote: "leak" }];
    staffHandlers = [{ handlerId: CONTACT_A, handlerName: "Ann Example", dogId: DOG_A, dogName: "Ranger", phone: "leak" }];
    staffSessions = [{ id: "a0YWK00000PR0001AA", handlerId: CONTACT_A, dogId: DOG_A, date: today(), minutes: 30, skills: ["Sit"], note: "Went well", score: "leak" }];
    const a = await join(CONTACT_A, "ann@example.org");
    for (const p of ["/api/handler-uploads/due", "/api/handler-uploads/practice"]) expect((await a.go(p)).status, p).toBe(401);
    const cookie = await staff();
    const due = await (await call(e, `${APP}/api/handler-uploads/due`, { cookie })).json<{ items: Record<string, unknown>[] }>();
    expect(due.items).toHaveLength(1);
    expect(Object.keys(due.items[0]).sort()).toEqual(["date", "days", "dogName", "dueOn", "fileUrl", "handlerId", "handlerName", "what"]);
    expect(due.items[0]).toMatchObject({ what: "Rabies", days: 5, fileUrl: `${SF}/lightning/r/ContentDocument/069WK0000000001AAA/view` });
    const pr = await (await call(e, `${APP}/api/handler-uploads/practice?weeks=4`, { cookie })).json<{ rows: Record<string, unknown>[] }>();
    expect(pr.rows).toHaveLength(1);
    expect(pr.rows[0]).toMatchObject({ handlerName: "Ann Example", dogName: "Ranger", quiet: false, lastOn: today(), topSkills: ["Sit"] });
    expect(JSON.stringify([due, pr])).not.toMatch(/leak|a0[XY](WK|SA)/);
    // A dog's photo opens with the ref from their own list, never with an Id or a member's cookie.
    const photo = `${APP}/api/handler-uploads/dog/${String(pr.rows[0].dogRef)}/photo`;
    expect((await call(e, photo, { cookie })).status).toBe(200);
    const post = { method: "POST", write: true, body: testJpeg(480, 480), headers: { "content-type": "image/jpeg" } };
    expect((await call(e, photo, { ...post, cookie })).status).toBe(200);
    expect((await call(e, photo, { ...post, body: PDF, cookie })).status).toBe(400);
    expect((await a.go(new URL(photo).pathname)).status).toBe(401);
    expect((await call(e, photo)).status).toBe(401);
    expect((await call(e, `${APP}/api/handler-uploads/dog/${DOG_A}/photo`, { cookie })).status).toBe(404);
    for (const q of ["?weeks=0", "?weeks=27", "?weeks=x", "?weeks=4&contact=1"]) expect((await call(e, `${APP}/api/handler-uploads/practice${q}`, { cookie })).status, q).toBe(400);
    expect((await call(e, `${APP}/api/handler-uploads/due?x=1`, { cookie })).status).toBe(400);
  });

  it("staff see uploads only through their own sign-in; a member's cookie and tickets don't open them", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const ref = await video(a, await dogOf(a));
    expect(ref).toBeTruthy();
    const id = fake.uploads[0].id;
    staffItems = [{ id, kind: "Training video", handlerId: CONTACT_A, handlerName: "Ann Example", dogName: "Ranger", takenOn: today(), fileName: "v.mp4", fileType: "video/mp4",
      fileSize: 400, createdDate: new Date().toISOString(), seen: false, note: "Settle", storageKey: fake.uploads[0].storageKey, staffNote: "leak", score: 27 }];
    // A member can't reach the staff routes, even with their cookie under the staff cookie's name.
    expect((await a.go("/api/handler-uploads")).status).toBe(401);
    a.jar.set("__Host-wcf_session", a.jar.get("__Host-wcf_member")!);
    expect((await a.go(`/api/handler-uploads/${id}/play`)).status).toBe(401);

    const cookie = await staff();
    const list = await (await call(e, `${APP}/api/handler-uploads?show=new`, { cookie })).json<{ items: Record<string, unknown>[]; storage: Record<string, unknown> }>();
    expect(list.items).toHaveLength(1);
    expect(list.storage).toMatchObject({ files: 1, reservedBytes: 0, freeBytes: 10e9, stopBytes: 9e9, level: "ok" });
    expect(JSON.stringify(list)).not.toMatch(/leak|storageKey|handler\/|score/);
    const play = await (await call(e, `${APP}/api/handler-uploads/${id}/play`, { cookie })).json<{ url: string; type: string }>();
    expect(play.type).toBe("video/mp4");
    const r = await call(e, `${APP}${play.url}`, { cookie, headers: { Range: "bytes=0-11" } });
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    // The ticket is no good without the staff sign-in it was made for.
    expect((await a.go(play.url)).status).toBe(401);
    expect((await call(e, `${APP}${play.url}x`, { cookie })).status).toBe(404);
    // A member's upload ref is not a staff ticket.
    expect((await call(e, `${APP}/api/handler-uploads/media/${ref}`, { cookie })).status).toBe(404);

    // Deleting one: staff only, from the app only, the record and the file both, and the log says which and nothing about it.
    const key = fake.uploads[0].storageKey!, del = `/api/handler-uploads/${id}/remove`;
    expect((await a.post(del, {})).status).toBe(401);
    expect((await call(e, `${APP}${del}`, { cookie, method: "POST" })).status).toBe(403);
    expect((await call(e, `${APP}/api/handler-uploads/nope/remove`, { cookie, method: "POST", write: true })).status).toBe(400);
    expect(await e.MEDIA!.head(key)).not.toBeNull();
    expect((await call(e, `${APP}${del}`, { cookie, method: "POST", write: true })).status).toBe(200);
    expect(await e.MEDIA!.head(key)).toBeNull();
    expect((await (await call(e, `${APP}/api/handler-uploads?show=media`, { cookie })).json<{ storage: Record<string, unknown> }>()).storage).toMatchObject({ files: 0, storedBytes: 0 });
    expect((await call(e, `${APP}${play.url}`, { cookie })).status).toBe(404);
    expect((await call(e, `${APP}${del}`, { cookie, method: "POST", write: true })).status).toBe(404);
    const log = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'handler_upload.remove' AND outcome = 'ok'").all()).results;
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toMatch(/Ann|Settle|v\.mp4|handler\//);
  });
});

describe("Test your Zoom, events and volunteering: the member's own, and nothing about anyone else", () => {
  const refOf = async (b: Browser, i = 1) => (await (await b.go("/api/member/events")).json<{ events: { ref: string }[] }>()).events[i].ref;
  const sealFor = (contactId: string, id: string, x = now() + 600, p = "event") => seal(e.TOKEN_ENC_KEY, JSON.stringify({ p, c: contactId, i: id, x }));
  const posts = (seen: { url: string; method: string; body: string | null }[], path: string) =>
    seen.filter((s) => s.method === "POST" && new URL(s.url).pathname === path).map((s) => JSON.parse(s.body!) as Record<string, unknown>);

  it("\"It worked\" stamps the session's own class, takes nothing, and the log holds no more than that", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    expect(await a.post("/api/member/zoom-tested", {})).toEqual({ status: 200, body: { zoomTestedOn: "2026-12-22" } });
    expect(await a.post("/api/member/zoom-tested", {})).toEqual({ status: 200, body: { zoomTestedOn: "2026-12-22" } });
    expect(posts(seen, "/services/apexrest/wcfmember/v1/zoom-tested")).toEqual([{ contact: CONTACT_A }, { contact: CONTACT_A }]);
    for (const bad of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { Contact: CONTACT_B }, { id: CONTACT_B }, { on: "2026-01-01" }, [], "x"])
      expect((await a.go("/api/member/zoom-tested", { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    for (const k of ["contact", "contactId", "id"]) expect((await a.go(`/api/member/zoom-tested?${k}=${CONTACT_B}`, { method: "POST", body: {} })).status).toBe(400);
    expect((await a.go(`/api/member/zoom-tested/${CONTACT_B}`, { method: "POST", body: {} })).status).toBe(404);
    expect(posts(seen, "/services/apexrest/wcfmember/v1/zoom-tested")).toHaveLength(2);
    // Bo has no class to stamp: Salesforce says so, and nothing of Ann's changes.
    expect(await b.post("/api/member/zoom-tested", {})).toEqual({ status: 409, body: { error: "no_class" } });
    expect(zoom).toEqual({ [CONTACT_A]: { on: "2026-12-22" } });
    expect((await new Browser(e).go("/api/member/zoom-tested", { method: "POST", body: {} })).status).toBe(401);
    expect((await a.go("/api/member/zoom-tested", { method: "POST", body: {}, write: false })).status).toBe(403);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.zoom-tested'").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: null }, { record_id: CONTACT_A, detail: null }]);
    // An answer for someone else, or with no day, is refused.
    for (const bad of [{ contactId: CONTACT_B, zoomTestedOn: "2026-12-22" }, { zoomTestedOn: "2026-12-22" }, { contactId: CONTACT_A, zoomTestedOn: "soon" }]) {
      vi.restoreAllMocks();
      outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json(bad)));
      expect((await a.go("/api/member/zoom-tested", { method: "POST", body: {} })).status, JSON.stringify(bad)).toBe(502);
    }
  });

  it("everyone with an account sees upcoming events, re-shaped, with refs made for them alone and nothing about who else is going", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), s = await join(CONTACT_S, "sam@example.org");
    part[CONTACT_A].going.add(EV2);
    const raw = await (await a.go("/api/member/events")).text();
    const ev = JSON.parse(raw) as { events: Record<string, unknown>[] };
    expect(ev.events.map(({ ref: _r, ...x }) => x)).toEqual([
      { kind: "fundraiser", name: "Benefit Dinner", start: "2027-01-09", end: "2027-01-10", time: null, place: null, address: null, cost: null, who: null, bring: null, know: null, details: null,
        link: { url: "https://tickets.example.org/dinner", button: "Get tickets" }, image: `${SITE}/wp-content/uploads/2027/01/dinner.jpg`, featured: true, signUp: true, going: true },
      { kind: "volunteer", name: "Pantry Day", start: "2027-01-09", end: "2027-01-09", time: "1 to 4 PM", place: "Sample Hall",
        address: "1 Sample Way, Jupiter", cost: "Free", who: "Anyone; 16, or older", bring: null, know: "Park behind.\nCheck in inside.", details: "Wear closed shoes.\nNo experience needed.",
        link: null, image: null, featured: false, signUp: true, going: false },
    ]);
    expect(raw).not.toMatch(/701WK|Bo Example|LEAK|attendees|Confirmed|00v|javascript|evil|listing/);
    // The same events for a volunteer who is in no program, with their own sign-ups.
    const mine = await (await s.go("/api/member/events")).json<{ events: { name: string; going: boolean }[] }>();
    expect(mine.events.map((x) => [x.name, x.going])).toEqual([["Benefit Dinner", false], ["Pantry Day", false]]);
    expect(seen.filter((x) => x.url.includes(`${EVENTS}/events?`)).map((x) => new URL(x.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_S]);
    // Refs are new each time and say nothing readable.
    const again = await refOf(a);
    expect(again).not.toBe(ev.events[1].ref);
    expect(again).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("an event for their own calendar: with the member's own ref only, and nothing about them in it", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    part[CONTACT_A].going.add(EV1);
    const file = (x: Browser, ref: string) => x.go(`/api/member/events/${ref}/wcf-event.ics`);
    const r = await file(a, await refOf(a));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="wcf-event.ics"');
    const ics = (await r.text()).replace(/\r\n /g, "");
    expect(ics).toContain("DTSTART;TZID=America/New_York:20270109T130000\r\nDURATION:PT180M\r\nSUMMARY:Pantry Day\r\nLOCATION:Sample Hall\\, 1 Sample Way\\, Jupiter\r\n");
    expect(ics).toContain(`URL:${APP}/member/events/2027-01-09-2\r\n`);
    expect(ics).not.toMatch(/701WK|003WK|Bo Example|LEAK|ann@|signed up/i);
    // Two days, and no hours staff typed: all day, up to and not including the day after.
    const dinner = await (await file(a, await refOf(a, 0))).text();
    expect(dinner).toContain("DTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270111\r\nSUMMARY:Benefit Dinner\r\nDESCRIPTION:");
    // The same event keeps its id, and nobody else's copy has the same one.
    const uid = async (x: Browser) => /UID:(\S+)/.exec(await (await file(x, await refOf(x))).text())![1];
    expect(await uid(a)).toBe(await uid(a));
    expect(await uid(a)).not.toBe(await uid(b));
    for (const ref of [await refOf(b), EV1, await sealFor(CONTACT_A, EV1, now() - 1), await sealFor(CONTACT_A, EV1, undefined, "photo"), await sealFor(CONTACT_A, "003WK0000000AAAAAA"), await sealFor(CONTACT_A, EV_CLOSED)])
      expect((await file(a, ref)).status, ref.slice(0, 20)).toBe(404);
    for (const k of ["contact", "contactId", "id"]) expect((await a.go(`/api/member/events/${await refOf(a)}/wcf-event.ics?${k}=${CONTACT_B}`)).status).toBe(400);
    expect((await file(new Browser(e), await refOf(a))).status).toBe(401);
  });

  it("one tap signs up or cancels, with the member's own ref only", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const ref = await refOf(a);
    // The first time they help at an event, WCF's policies come first. Nothing is signed up without them.
    expect(await a.post("/api/member/events", { event: ref, going: true })).toEqual({ status: 409, body: { error: "agree_first" } });
    expect(part[CONTACT_A].going.size).toBe(0);
    const r = await a.post("/api/member/events", { event: ref, going: true, agree: TERMS });
    expect(r.status).toBe(200);
    expect(r.body.event).toMatchObject({ name: "Pantry Day", going: true });
    expect(await (await a.go("/api/member/events")).json()).toMatchObject({ agreed: true });
    expect(await (await b.go("/api/member/events")).json(), "Bo's own agreement, not Ann's").toMatchObject({ agreed: false });
    expect(JSON.stringify(r.body)).not.toMatch(/701WK|LEAK|Bo Example/);
    expect((await a.post("/api/member/events", { event: (r.body.event as { ref: string }).ref, going: false })).body.event).toMatchObject({ going: false });
    expect(posts(seen, `${EVENTS}/events`)).toEqual([{ contact: CONTACT_A, event: EV1, going: true, terms: TERMS }, { contact: CONTACT_A, event: EV1, going: true, terms: TERMS, wording: WORDING },
      { contact: CONTACT_A, event: EV1, going: false, terms: TERMS }]);
    // Bo can't use Ann's ref, a bare Salesforce id, a ref that has run out, or one made for something else.
    expect(await b.post("/api/member/events", { event: ref, going: true })).toEqual({ status: 404, body: { error: "not_found" } });
    for (const forged of [EV1, await sealFor(CONTACT_B, EV1, now() - 1), await sealFor(CONTACT_A, EV1, now() - 1), await sealFor(CONTACT_A, EV1, now() + 600, "photo"),
      await sealFor(CONTACT_A, CONTACT_B), "x".repeat(40), ref.slice(0, -2)])
      expect((await a.go("/api/member/events", { method: "POST", body: { event: forged, going: true } })).status).toBe(404);
    for (const bad of [{ event: ref }, { going: true }, { event: ref, going: "yes" }, { event: ref, going: 1 }, { event: ref, going: true, contact: CONTACT_B },
      { event: ref, going: true, contactId: CONTACT_B }, { event: ref, going: true, campaign: EV2 }, { event: ref, going: true, agree: true }, { event: ref, going: true, agree: "2020-01-01" },
      { event: ref, going: true, agree: TERMS, wording: "I agree to nothing" }, [], "x"])
      expect((await a.go("/api/member/events", { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    for (const k of ["contact", "contactId", "id", "event"]) expect((await a.go(`/api/member/events?${k}=${CONTACT_B}`, { method: "POST", body: { event: ref, going: true } })).status).toBe(400);
    expect(posts(seen, `${EVENTS}/events`)).toHaveLength(3);
    // Over, or no longer in the app: Salesforce says so, and it passes on as a plain reason.
    expect(await a.post("/api/member/events", { event: await sealFor(CONTACT_A, EV_CLOSED), going: true })).toEqual({ status: 409, body: { error: "closed" } });
    expect(part[CONTACT_B].going.size).toBe(0);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.event' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: "signed up, agreed to the volunteer policies" }, { record_id: CONTACT_A, detail: "cancelled" }]);
    expect((await new Browser(e).go("/api/member/events", { method: "POST", body: { event: ref, going: true } })).status).toBe(401);
    // An answer for someone else, or about another event, or not what was asked, is refused.
    for (const bad of [{ contactId: CONTACT_B, event: sfEvent(EV1, true) }, { event: sfEvent(EV1, true) }, { contactId: CONTACT_A, event: sfEvent(EV2, true) }, { contactId: CONTACT_A, event: sfEvent(EV1, false) }]) {
      vi.restoreAllMocks();
      outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json(bad)));
      expect((await a.go("/api/member/events", { method: "POST", body: { event: ref, going: true } })).status, JSON.stringify(bad)).toBe(502);
    }
  });

  it("the two questions after a sign-up go on their own sign-up, once, from the lists only, and the log never says what they answered", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), ref = await refOf(a, 0), about = "/api/member/events/about";
    expect(await (await a.go("/api/member/events")).json()).toMatchObject({ askHeard: true, askState: true });
    expect(await a.post(about, { event: ref, heard: "Radio" }), "not signed up").toEqual({ status: 409, body: { error: "closed" } });
    await a.post("/api/member/events", { event: ref, going: true });
    expect(await a.post(about, { event: ref, heard: "Radio", state: null })).toEqual({ status: 200, body: { askHeard: false, askState: true } });
    expect(await a.post(about, { event: ref, state: "GA" })).toEqual({ status: 200, body: { askHeard: false, askState: false } });
    expect(posts(seen, `${EVENTS}/about`).slice(1)).toEqual([{ contact: CONTACT_A, event: EV2, heard: "Radio", state: null }, { contact: CONTACT_A, event: EV2, heard: null, state: "GA" }]);
    expect(await (await b.go("/api/member/events")).json(), "Bo is still asked").toMatchObject({ askHeard: true, askState: true });
    // Someone else's ref, a forged one, or one made for another job.
    expect((await b.go(about, { method: "POST", body: { event: ref, heard: "Radio" } })).status).toBe(404);
    for (const forged of [EV2, await sealFor(CONTACT_B, EV2), await sealFor(CONTACT_A, EV2, now() - 1), await sealFor(CONTACT_A, EV2, now() + 600, "table")])
      expect((await a.go(about, { method: "POST", body: { event: forged, heard: "Radio" } })).status).toBe(404);
    for (const bad of [{ event: ref }, { event: ref, heard: null, state: null }, { event: ref, heard: "Carrier pigeon" }, { event: ref, state: "ga" }, { event: ref, state: "ZZ" }, { event: ref, heard: ["Radio"] }, { event: ref, heard: "Radio", contact: CONTACT_B }, [], "x"])
      expect((await a.go(about, { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await a.go(`${about}?contact=${CONTACT_B}`, { method: "POST", body: { event: ref, heard: "Radio" } })).status).toBe(400);
    expect((await new Browser(e).go(about, { method: "POST", body: { event: ref, heard: "Radio" } })).status).toBe(401);
    expect((await a.go(about, { method: "POST", body: { event: ref, heard: "Radio" }, write: false })).status).toBe(403);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.event_about'").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: null }, { record_id: CONTACT_A, detail: null }]);
  });

  it("volunteering shows their own hours, and saves only skills from the volunteer form's list and a ZIP code", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), s = await join(CONTACT_S, "sam@example.org");
    // A skill from before (not on the form's list) isn't shown, nor a shift without hours; nothing else Salesforce sends is.
    expect(await (await a.go("/api/member/volunteering")).json()).toEqual({
      offered: false, skills: ["Grant Writing"], hours: 12.5, hoursThisYear: 4, past: [{ name: "Pantry Day", day: "2026-11-02", hours: 3 }], needZip: false, agreedOn: null,
    });
    expect(await (await s.go("/api/member/volunteering")).json()).toMatchObject({ offered: false, skills: [], needZip: true });
    expect(await a.post("/api/member/volunteering", { skills: ["Marketing"] }), "WCF's policies first").toEqual({ status: 409, body: { error: "agree_first" } });
    expect(part[CONTACT_A].offered).toBe(false);
    const r = await a.post("/api/member/volunteering", { skills: ["Grant Writing", "Event Planning"], agree: TERMS });
    expect(r).toEqual({ status: 200, body: { offered: true, skills: ["Event Planning", "Grant Writing"], hours: 0, hoursThisYear: 0, past: [], needZip: false, agreedOn: "2026-12-23" } });
    expect((await s.post("/api/member/volunteering", { skills: ["Marketing"], zip: "33458", agree: TERMS })).body).toMatchObject({ offered: true, skills: ["Marketing"], needZip: false });
    expect(posts(seen, `${EVENTS}/skills`).slice(1)).toEqual([{ contact: CONTACT_A, skills: ["Event Planning", "Grant Writing"], terms: TERMS, wording: WORDING },
      { contact: CONTACT_S, skills: ["Marketing"], zip: "33458", terms: TERMS, wording: WORDING }]);
    // An agreement to an older version of the policies doesn't count: the page asks again.
    part[CONTACT_A].agreed = "2025-01-01";
    expect(await (await a.go("/api/member/volunteering")).json()).toMatchObject({ agreedOn: null });
    part[CONTACT_A].agreed = TERMS;
    for (const bad of [{}, { skills: [] }, { skills: ["Landscaping"] }, { skills: ["Marketing", "Marketing"] }, { skills: "Marketing" }, { skills: [1] }, { skills: ["Marketing"], zip: "3345" },
      { skills: ["Marketing"], zip: 33458 }, { skills: ["Marketing"], zip: "33458-1234" }, { zip: "33458" }, { skills: ["Marketing"], contact: CONTACT_B }, { skills: ["Marketing"], note: "call me" }, { skills: ["Marketing"], agree: true },
      { skills: ["Marketing"], agree: "2020-01-01" }, { skills: ["Marketing"], wording: "x" }, [], "x"])
      expect((await a.go("/api/member/volunteering", { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    for (const k of ["contact", "contactId", "id"])
      expect((await a.go(`/api/member/volunteering?${k}=${CONTACT_B}`, { method: "POST", body: { skills: ["Marketing"] } })).status).toBe(400);
    expect(posts(seen, `${EVENTS}/skills`)).toHaveLength(3);
    expect(part[CONTACT_B]).toMatchObject({ offered: false, skills: [] });
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.volunteer' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: "2 skills, agreed to the volunteer policies" }, { record_id: CONTACT_S, detail: "1 skills, agreed to the volunteer policies" }]);
    // An answer for someone else, or with other skills than sent, is refused.
    for (const bad of [{ contactId: CONTACT_B, offered: true, skills: ["Marketing"] }, { contactId: CONTACT_A, offered: true, skills: ["Grant Writing"] },
      { contactId: CONTACT_A, offered: false, skills: ["Marketing"] }, { offered: true, skills: ["Marketing"] }]) {
      vi.restoreAllMocks();
      outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json(bad)));
      expect((await a.go("/api/member/volunteering", { method: "POST", body: { skills: ["Marketing"] } })).status, JSON.stringify(bad)).toBe(502);
    }
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json({ contactId: CONTACT_B, program: true, offered: true, skills: ["Marketing"], events: [] })));
    for (const p of ["me", "events", "volunteering"]) expect((await a.go(`/api/member/${p}`)).status, p).toBe(502);
  });

  it("a volunteer or donor learns only that they're in no program, and nothing program-only opens for them", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), s = await join(CONTACT_S, "sam@example.org");
    expect(await (await s.go("/api/member/me")).json()).toEqual({ firstName: "Sam", program: false, outreach: false, application: null });
    expect(await (await a.go("/api/member/me")).json()).toEqual({ firstName: "Sam", program: true, outreach: false, application: null });
    for (const p of ["course", "call", "checkin"]) expect(await (await s.go(`/api/member/${p}`)).json(), p).toEqual({ error: "not_in_program" });
    for (const [p, body] of [["call", { about: "class", when: "any" }], ["checkin/draft", { wave: "Baseline", step: 1, answers: {} }], ["checkin/submit", { wave: "Baseline", step: 1, answers: {} }]] as const)
      expect(await s.post(`/api/member/${p}`, body), p).toEqual({ status: 404, body: { error: "not_in_program" } });
    // Salesforce was never asked for the course, a call or a check-in for them.
    expect(seen.some((x) => /\/(course|call)$|\/(call|checkin)/.test(new URL(x.url).pathname) && (x.url.includes(CONTACT_S) || x.body?.includes(CONTACT_S)))).toBe(false);
    expect(seen.some((x) => new URL(x.url).pathname.endsWith("/course"))).toBe(false);
    expect(ck.saves).toEqual([]);
    // While Salesforce can't say, nothing opens either.
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : u.pathname === `${EVENTS}/me` ? json({ contactId: CONTACT_A }) : json({ weeks: [] })));
    for (const p of ["me", "course", "call", "checkin"]) expect((await a.go(`/api/member/${p}`)).status, p).toBe(502);
  });

  it("health studies: someone in a program picks one of four subjects, and PubMed learns nothing about them", async () => {
    forgetStudies();
    const H = "/api/member/health-studies", eh: Env = { ...e, HEALTH_STUDIES: "1" }, asked: string[] = [];
    vi.restoreAllMocks();
    outside((u, init) => {
      if (u.hostname === "eutils.ncbi.nlm.nih.gov") {
        asked.push(u.href + String(init?.body ?? "") + JSON.stringify(init?.headers ?? {}));
        return u.pathname.endsWith("esearch.fcgi") ? json({ esearchresult: { idlist: ["11"] } }) : json({ result: { "11": { uid: "11", title: "A study", source: "J", pubtype: [], authors: [{ name: "LEAK" }] } } });
      }
      return u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : u.pathname.startsWith(EVENTS) ? eventsFake(u, init) : undefined;
    });
    const a = await join(CONTACT_A, "ann@example.org", eh), s = await join(CONTACT_S, "sam@example.org", eh);
    expect(await a.post(H, { subject: "peptides" })).toEqual({ status: 200, body: { subject: "peptides", studies: [{ id: "11", title: "A study", journal: "J", added: null, kind: null }] } });
    expect(asked).toHaveLength(2);
    expect(asked.join()).not.toMatch(/003WK|ann@|Ann|cookie/i);
    // A search of their own, someone's record, or a subject in the address: refused.
    for (const bad of [{}, { subject: "steroids" }, { subject: ["peptides"] }, { subject: "peptides", contact: CONTACT_B }, { subject: "peptides", term: "x" }, { contact: CONTACT_B }, []])
      expect((await a.go(H, { body: bad })).status, JSON.stringify(bad)).toBe(400);
    for (const k of ["contact", "contactId", "id"]) expect((await a.go(`${H}?${k}=${CONTACT_B}`, { body: { subject: "peptides" } })).status, k).toBe(400);
    expect((await a.go(`${H}/peptides`)).status).toBe(404);
    expect((await a.go(H, { body: { subject: "peptides" }, write: false })).status).toBe(403);
    // Not for a volunteer or donor, signed out, or staff.
    expect(await s.post(H, { subject: "peptides" })).toEqual({ status: 404, body: { error: "not_in_program" } });
    expect((await new Browser(eh).go(H, { body: { subject: "peptides" } })).status).toBe(401);
    expect((await call(eh, `${APP}${H}`, { method: "POST", write: true, cookie: await staff(), body: JSON.stringify({ subject: "peptides" }) })).status).toBe(401);
    // Switched off, it isn't there.
    const off = await call(e, `${APP}${H}`, { method: "POST", write: true, cookie: `__Host-wcf_member=${a.jar.get("__Host-wcf_member")}`, body: JSON.stringify({ subject: "peptides" }) });
    expect([off.status, await off.json()]).toEqual([503, { error: "not_connected" }]);
    expect(asked).toHaveLength(2);
    // What they looked at is written nowhere.
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%stud%' OR detail LIKE '%peptides%'").first<{ n: number }>())!.n).toBe(0);
    forgetStudies();
  });

  it("needs a member sign-in: signed out or with a staff cookie, nothing opens", async () => {
    const seen = salesforce();
    const cookie = await staff();
    for (const [method, p] of [["GET", "me"], ["GET", "events"], ["POST", "events"], ["GET", "volunteering"], ["POST", "volunteering"], ["POST", "zoom-tested"]]) {
      expect((await new Browser(e).go(`/api/member/${p}`, method === "POST" ? { method, body: {} } : {})).status, p).toBe(401);
      expect((await call(e, `${APP}/api/member/${p}`, { method, cookie, write: method === "POST", body: method === "POST" ? "{}" : undefined })).status, p).toBe(401);
    }
    expect(seen.some((s) => s.url.includes("wcfmemberevents") || s.url.includes("zoom-tested"))).toBe(false);
  });
});

describe("the members' shop: signed-in members only, and the website is never told who they are", () => {
  const SHOP = "https://shop.example.org", KEY = "wcfs_" + "b".repeat(64), TICKET = "c".repeat(64);
  const es: Env = { ...e, MEMBER_SHOP: "1", WC_URL: SHOP, SHOP_PRODUCTS_KEY: KEY };
  let reply: (path: string) => Response;
  const world = () => outside((u, init) => {
    if (u.pathname === "/services/oauth2/token") return json({ access_token: "svc-x" });
    if (u.origin !== SHOP) return undefined;
    expect([init?.method, new Headers(init?.headers).get("X-WCF-Shop-Key")]).toEqual(["POST", KEY]);
    return reply(u.pathname);
  });
  const toShop = (seen: { url: string; body: string | null }[]) => seen.filter((s) => s.url.startsWith(SHOP)).map((s) => [new URL(s.url).pathname, s.body]);
  const items = [{ id: 7002, qty: 2 }];
  beforeEach(() => {
    reply = (p) => (p.endsWith("/checkout") ? json({ ticket: TICKET }) : json({ products: [{ id: 7002, name: "Coin", text: "", picture: null, only: true, offers: [{ id: 7002, name: "", price: 1800, was: null, most: 10 }] }] }));
  });

  it("sends only what was picked: nothing that names the member, and no input that could name someone else", async () => {
    const seen = world();
    const a = await join(CONTACT_A, "ann@example.org", es);
    expect((await (await a.go("/api/member/session")).json<{ shopOpen: boolean }>()).shopOpen).toBe(true);
    expect(await (await a.go("/api/member/shop")).json()).toMatchObject({ open: true, products: [{ id: 7002, only: true }] });
    expect(await a.post("/api/member/shop/checkout", { items })).toEqual({ status: 200, body: { url: `${SHOP}/?wcf-members-cart=${TICKET}` } });
    expect(toShop(seen)).toEqual([["/wp-json/wcf/v1/app-shop/catalog", "{}"], ["/wp-json/wcf/v1/app-shop/checkout", JSON.stringify({ items })]]);
    for (const k of ["contact", "contactId", "id"]) {
      expect((await a.go(`/api/member/shop?${k}=${CONTACT_B}`)).status, k).toBe(400);
      expect((await a.go(`/api/member/shop/checkout?${k}=${CONTACT_B}`, { method: "POST", body: { items } })).status, k).toBe(400);
      expect((await a.post("/api/member/shop/checkout", { items, [k]: CONTACT_B })).status, k).toBe(400);
    }
    expect((await a.go("/api/member/shop/checkout", { method: "POST", body: { items }, write: false })).status).toBe(403);
    expect(toShop(seen)).toHaveLength(2);
  });

  it("opens for nobody signed out, for no staff cookie, and not at all unless it is switched on", async () => {
    const seen = world();
    const cookie = await staff();
    expect((await new Browser(es).go("/api/member/shop")).status).toBe(401);
    expect((await new Browser(es).go("/api/member/shop/checkout", { method: "POST", body: { items } })).status).toBe(401);
    expect((await call(es, `${APP}/api/member/shop`, { cookie })).status).toBe(401);
    for (const over of [{ MEMBER_SHOP: "0" }, { SHOP_PRODUCTS_KEY: "" }, { WC_URL: "" }]) {
      const b = await join(CONTACT_A, "ann@example.org", { ...es, ...over }).catch(() => null);
      if (!b) continue;
      expect((await b.go("/api/member/shop")).status).toBe(503);
      expect((await b.post("/api/member/shop/checkout", { items })).status).toBe(503);
      expect((await (await b.go("/api/member/session")).json<{ shopOpen: boolean }>()).shopOpen).toBe(false);
      for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox"]) await env.DB.exec(`DELETE FROM ${t}`);
    }
    expect(toShop(seen)).toEqual([]);
  });

  it("says so when it is closed, sold out or not answering, and sends nobody to an address it can't trust", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", es);
    reply = () => json({ error: "closed" }, 409);
    expect(await (await a.go("/api/member/shop")).json()).toEqual({ open: false, products: [] });
    expect(await a.post("/api/member/shop/checkout", { items })).toEqual({ status: 409, body: { error: "shop_closed" } });
    reply = () => json({ error: "not_available", items: [7002, 5, "x"] }, 409);
    expect(await a.post("/api/member/shop/checkout", { items })).toEqual({ status: 409, body: { error: "not_available", items: [7002] } });
    for (const bad of [json({}, 500), json({ ticket: "https://evil.example" }), json({ url: "https://evil.example" })]) {
      reply = () => bad;
      expect(await a.post("/api/member/shop/checkout", { items })).toEqual({ status: 502, body: { error: "shop_unavailable" } });
    }
  });

  it("the shared test account can look but not check out", async () => {
    const seen = world();
    const shared: Env = { ...es, SHARED_MEMBER: CONTACT_A, MAIL_MODE: "outbox" };
    const a = await join(CONTACT_A, "ann@example.org", es);
    const b = new Browser(shared);
    a.jar.forEach((v, k) => b.jar.set(k, v));
    expect((await b.go("/api/member/shop")).status).toBe(200);
    expect(await b.post("/api/member/shop/checkout", { items })).toEqual({ status: 403, body: { error: "shared_account" } });
    expect(toShop(seen)).toHaveLength(1);
  });
});

describe("Help near you: VA places near a ZIP code, and the ZIP kept nowhere", () => {
  const ve = makeEnv({ ...e, VA_API_KEY: "va-test-key" });
  const ZIP = "33458";
  /** What VA's directory sends, with things a member page has no use for (ids, lat/long, VISN, satisfaction). */
  const vaFacility = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    id, type: "va_facilities",
    attributes: {
      name, classification: "Vet Center", facilityType: "vet_center", lat: 26.9, long: -80.1, visn: "8", mobile: false,
      address: { physical: { address1: "100 Example St", address2: "", address3: null, city: "Jupiter", state: "FL", zip: "33458" }, mailing: { address1: "PO Box 1" } },
      phone: { main: "561-555-0100 x12", fax: "561-555-0199", afterHours: "561-555-0198" },
      website: "https://www.va.gov/example-vet-center/", operatingStatus: { code: "NORMAL" },
      satisfaction: { health: { primaryCareUrgent: 0.9 } }, hours: { monday: "800AM-430PM" }, ...extra,
    },
  });
  let va: { url: URL; headers: Headers }[] = [];
  function vaOnly(status = 200) {
    va = [];
    return outside((u, init) => {
      if (u.hostname !== "api.va.gov") return undefined;
      va.push({ url: u, headers: new Headers(init?.headers) });
      if (status !== 200) return json({ errors: [{ title: "down" }] }, status);
      const vc = u.searchParams.get("type") === "vet_center";
      return json({
        data: [
          vaFacility(vc ? "vc_0001V" : "vha_001", vc ? "Far Vet Center" : "Far Clinic"),
          vaFacility(vc ? "vc_0002V" : "vha_002", vc ? "Near Vet Center" : "Near Clinic", { website: "https://evil.example.org/va.gov" }),
          vaFacility("vc_0003MVC", "Mobile Vet Center", { mobile: true }),
          vaFacility("vc_0004V", "Closed Vet Center", { operatingStatus: { code: "CLOSED", additionalInfo: "Closed" } }),
          vaFacility("vc_0005V", "Limited Vet Center", { operatingStatus: { code: "LIMITED", additionalInfo: "Open Tuesdays only." }, phone: { main: "call us" } }),
          vaFacility("vc_0006V", "Fifth Vet Center"),
        ],
        meta: { distances: [
          { id: vc ? "vc_0001V" : "vha_001", distance: 40.4 }, { id: vc ? "vc_0002V" : "vha_002", distance: 3.2 }, { id: "vc_0003MVC", distance: 1 },
          { id: "vc_0004V", distance: 2 }, { id: "vc_0005V", distance: 12.6 }, { id: "vc_0006V", distance: 80 },
        ] },
      });
    });
  }
  async function joinWith(en: Env, contactId: string, email: string): Promise<Browser> {
    const b = new Browser(en);
    const code = await createInvite(en, { contactId, email, source: "staff" });
    expect((await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    return b;
  }
  /** Every row the app keeps, as text. */
  async function everything(): Promise<string> {
    const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations'").all<{ name: string }>()).results;
    let all = "";
    for (const t of tables) all += JSON.stringify((await env.DB.prepare(`SELECT * FROM ${t.name}`).all()).results);
    return all;
  }

  it("asks VA near the ZIP's point, never with the ZIP or anything about the member, and keeps the ZIP nowhere", async () => {
    const seen = vaOnly();
    const a = await joinWith(ve, CONTACT_A, "ann@example.org");
    seen.length = 0; // creating the account saved a photo in Salesforce
    const r = await a.go("/api/member/nearby", { body: { zip: `${ZIP}-1234` } });
    const raw = await r.text();
    expect(r.status).toBe(200);
    const body = JSON.parse(raw) as MemberNearby;
    expect(Object.keys(body).sort()).toEqual(["health", "radiusMiles", "vetCenters"]);
    // Nearest first, three at most, no mobile unit, nothing closed, and only fields the page shows.
    expect(body.vetCenters.map((p) => [p.name, p.miles])).toEqual([["Near Vet Center", 3], ["Limited Vet Center", 13], ["Far Vet Center", 40]]);
    expect(body.vetCenters[0]).toEqual({
      name: "Near Vet Center", label: "Vet Center", miles: 3, address: { street: "100 Example St", city: "Jupiter", state: "FL", zip: "33458" },
      phone: "561-555-0100 x12", website: null, status: "normal", statusNote: null,
    });
    expect(body.vetCenters[1]).toMatchObject({ status: "limited", statusNote: "Open Tuesdays only.", phone: null });
    expect(body.vetCenters[2].website).toBe("https://www.va.gov/example-vet-center/");
    expect(body.health.map((p) => p.name)).toEqual(["Near Clinic", "Limited Vet Center", "Far Clinic"]);
    expect(raw).not.toMatch(/vc_000|vha_00|visn|satisfaction|PO Box|555-0199|555-0198|evil|lat|long|003WK/);
    // VA was asked twice, for a point (2 decimal places) and nothing else.
    expect(va.map((x) => x.url.searchParams.get("type")).sort()).toEqual(["health", "vet_center"]);
    for (const x of va) {
      expect(x.url.origin + x.url.pathname).toBe("https://api.va.gov/services/va_facilities/v1/facilities");
      expect([...x.url.searchParams.keys()].sort()).toEqual(["lat", "long", "per_page", "radius", "type"]);
      expect([x.url.searchParams.get("lat"), x.url.searchParams.get("long"), x.url.searchParams.get("radius")]).toEqual(["26.94", "-80.13", "100"]);
      expect(x.url.href).not.toContain(ZIP);
      expect(x.headers.get("apikey")).toBe("va-test-key");
      expect([x.headers.get("cookie"), x.headers.get("authorization")]).toEqual([null, null]);
    }
    // Salesforce isn't asked anything, and the ZIP is in no table: not the log, not the slow-down counts.
    expect(seen.filter((s) => s.url.includes("salesforce"))).toEqual([]);
    // Long hex values (hashed keys, MACs) are random each run and can hold any five digits, so they are left out.
    expect((await everything()).replace(/[0-9a-f]{32,}/g, "")).not.toContain(ZIP);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%nearby%'").first<{ n: number }>())!.n).toBe(0);
  });

  it("shows an empty list, not an error, where VA has no Vet Center in range", async () => {
    outside((u) => {
      if (u.hostname !== "api.va.gov") return undefined;
      const links = { self: "https://api.va.gov/x" }, meta = { pagination: { currentPage: 1, perPage: 10, totalPages: 0, totalEntries: 0 } };
      return json(u.searchParams.get("type") === "health" ? { data: [vaFacility("vha_001", "Only Clinic")], links, meta } : { links, meta });
    });
    const a = await joinWith(ve, CONTACT_A, "ann@example.org");
    const r = await a.post("/api/member/nearby", { zip: "59301" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ radiusMiles: 100, vetCenters: [], health: [{ name: "Only Clinic" }] });
  });

  it("refuses every way of naming someone else's record, or anything but a ZIP", async () => {
    vaOnly();
    const a = await joinWith(ve, CONTACT_A, "ann@example.org");
    for (const k of ["contact", "contactId", "Contact", "id", "member"]) {
      expect((await a.go("/api/member/nearby", { body: { zip: ZIP, [k]: CONTACT_B } })).status, `body ${k}`).toBe(400);
      expect((await a.go(`/api/member/nearby?${k}=${CONTACT_B}`, { body: { zip: ZIP } })).status, `?${k}`).toBe(400);
    }
    expect((await a.go(`/api/member/nearby?zip=${ZIP}`, { body: {} })).status).toBe(400);
    expect((await a.go(`/api/member/nearby?zip=${ZIP}`)).status).toBe(404); // never in the address bar
    expect([404, 401]).toContain((await a.go(`/api/member/nearby/${CONTACT_B}`, { body: { zip: ZIP } })).status);
    expect((await a.go("/api/member/nearby", { body: { zip: ZIP, address: "1 Main St" } })).status).toBe(400);
    expect((await a.go("/api/member/nearby", { body: [ZIP] })).status).toBe(400);
    for (const zip of ["3345", "334588", "abcde", "33458 x", 33458, null, "１２３４５"])
      expect(await a.post("/api/member/nearby", { zip }), String(zip)).toEqual({ status: 400, body: { error: "bad_zip" } });
    // A real ZIP with no Census area (one building's ZIP) gets no guessed point.
    expect(await a.post("/api/member/nearby", { zip: "20500" })).toEqual({ status: 400, body: { error: "unknown_zip" } });
    expect((await a.go("/api/member/nearby", { body: { zip: ZIP }, write: false })).status).toBe(403);
    expect(va).toEqual([]);
    // Signed out, a made-up cookie, and a staff cookie open nothing.
    expect((await new Browser(ve).go("/api/member/nearby", { body: { zip: ZIP } })).status).toBe(401);
    const none = new Browser(ve);
    none.jar.set("__Host-wcf_member", "x".repeat(43));
    expect((await none.go("/api/member/nearby", { body: { zip: ZIP } })).status).toBe(401);
    expect(va).toEqual([]);
  });

  it("a staff cookie opens nothing here", async () => {
    salesforce();
    const cookie = await staff();
    expect((await call(ve, `${APP}/api/member/nearby`, { method: "POST", write: true, cookie, body: JSON.stringify({ zip: ZIP }) })).status).toBe(401);
  });

  it("says so plainly without a VA key or when VA is down, and still keeps the ZIP nowhere", async () => {
    vaOnly(500);
    const a = await joinWith(ve, CONTACT_A, "ann@example.org");
    expect(await a.post("/api/member/nearby", { zip: ZIP })).toEqual({ status: 502, body: { error: "va_unavailable" } });
    const off = await call(e, `${APP}/api/member/nearby`, { method: "POST", write: true, cookie: `__Host-wcf_member=${a.jar.get("__Host-wcf_member")}`, body: JSON.stringify({ zip: ZIP }) });
    expect([off.status, await off.json()]).toEqual([503, { error: "va_off" }]);
    expect(va).toHaveLength(2);
    // Long hex values (hashed keys, MACs) are random each run and can hold any five digits, so they are left out.
    expect((await everything()).replace(/[0-9a-f]{32,}/g, "")).not.toContain(ZIP);
  });

  it("slows down a stuck button before it uses up WCF's VA key", async () => {
    vaOnly();
    const a = await joinWith(ve, CONTACT_A, "ann@example.org");
    for (let i = 0; i < 20; i++) expect((await a.go("/api/member/nearby", { body: { zip: ZIP } })).status).toBe(200);
    const r = await a.go("/api/member/nearby", { body: { zip: ZIP } });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(va).toHaveLength(40);
  });
});

describe("a member's volunteer pass", () => {
  it("is made from the session's own Contact, takes no input, and asks Salesforce nothing", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const before = seen.length;
    const pass = async (x: Browser) => {
      const r = await x.go("/api/member/pass");
      expect(r.headers.get("Cache-Control")).toBe("no-store");
      return (await r.json<{ pass: string }>()).pass;
    };
    const pa = await pass(a), pb = await pass(b);
    expect(await readPass(e.TOKEN_ENC_KEY, pa)).toBe(CONTACT_A);
    expect(await readPass(e.TOKEN_ENC_KEY, pb)).toBe(CONTACT_B);
    expect(pa).not.toContain(CONTACT_A);
    expect(seen.length).toBe(before);
    for (const k of ["contact", "contactId", "Contact", "id"]) expect((await a.go(`/api/member/pass?${k}=${CONTACT_B}`)).status, k).toBe(400);
    expect([401, 404]).toContain((await a.go(`/api/member/pass/${CONTACT_B}`)).status);
    expect((await a.go("/api/member/pass", { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    a.jar.set("contact", CONTACT_B);
    expect(await readPass(e.TOKEN_ENC_KEY, await pass(a))).toBe(CONTACT_A);
    expect((await new Browser(e).go("/api/member/pass")).status).toBe(401);
    // A staff cookie is not a member session.
    const ck = await staff();
    expect((await call(e, `${APP}/api/member/pass`, { cookie: ck })).status).toBe(401);
  });
});

describe("the member community: a member reaches only their own spaces, and nothing about anyone else", () => {
  /** The community is in the app only where MEMBER_COMMUNITY is "1". */
  const ef: Env = { ...e, MEMBER_COMMUNITY: "1" };
  const CONTACT_C = "003WK0000000CCCCCC";
  const F = "/api/member/forum";
  type Row = Record<string, unknown> & { ref: string; count: number };
  type Thread = { kind: string; name: string | null; post: Row; replies: (Record<string, unknown> & { ref: string; to: string | null })[]; missing: number };
  type Feed = { open: boolean; posting: boolean; topics: { ref: string; name: string }[]; groups: { ref: string; name: string; joined: boolean; members: number; fresh: boolean }[]; notices: { on: boolean } | null; messages: boolean; spaces: { ref: string; kind: string; name: string | null; more: string | null; posts: Row[] }[] };
  const feed = async (b: Browser) => (await b.go(F)).json<Feed>();
  const opened = async (b: Browser, post: string) => (await b.post(`${F}/thread`, { post })).body as unknown as Thread;
  const sealFor = (o: Record<string, unknown>) => seal(e.TOKEN_ENC_KEY, JSON.stringify({ x: now() + 600, ...o }));
  const sent = (route: string) => ff.calls.filter((c) => c.route === route).map((c) => c.body);
  const LEAKS = /a2[PGTMR]WK|a1OWK|003WK|005WK|069WK|LEAK|leak@|Example|Moderator|heldFor|reporters|Watch phrase|Review first|watchPhrases|staffName|authorId|"who"/;
  const NOTHING = { open: false, posting: false, photos: false, messages: false, spaces: [], asks: [], topics: [], groups: [], since: null, notices: null, studies: false };

  beforeEach(() => {
    ff.people.set(CONTACT_A, { first: "Ann", last: "Example", classId: CLASS_A, graduate: false, photo: photoDoc(1) });
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: CLASS_B, graduate: true, photo: null });
    ff.people.set(CONTACT_C, { first: "Cy", last: "Example", classId: CLASS_A, graduate: false, photo: photoDoc(3) });
  });

  it("isn't in the app at all unless it is switched on", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await (await a.go("/api/member/session")).json<{ communityOpen: boolean }>()).communityOpen).toBe(false);
    expect([(await a.go(F)).status, await (await a.go(F)).json()]).toEqual([503, { error: "not_connected" }]);
    expect((await a.go(`${F}/new`)).status).toBe(503);
    for (const path of ["older", "thread", "post", "reply", "report", "remove", "open", "group", "seen", "notices", "about"]) expect((await a.post(`${F}/${path}`, { text: "Hello" })).status, path).toBe(503);
    expect(seen.filter((s) => s.url.includes("wcfmemberforum"))).toEqual([]);
    const on = await join(CONTACT_B, "bo@example.org", ef);
    expect((await (await on.go("/api/member/session")).json<{ communityOpen: boolean }>()).communityOpen).toBe(true);
    expect((await on.go(F)).status).toBe(200);
    expect((await new Browser(ef).go(F)).status).toBe(401);
  });

  it("shows their own spaces, re-shaped, by first name and last initial, with refs made for them alone", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const cy = seed({ kind: "class", author: CONTACT_C, title: "Sunday\nhike", text: "Class A words\r\n\r\n\r\n\r\nfrom Cy\u0007" });
    seed({ kind: "class", parent: cy.id, author: CONTACT_A, text: "Ann's waiting reply", status: "waiting", heldFor: "Review first", shownOn: null });
    seed({ kind: "class", parent: cy.id, author: CONTACT_C, text: "Cy's waiting reply", status: "waiting", heldFor: "Watch phrase", watch: true, shownOn: null });
    seed({ kind: "class", author: null, text: "From WCF" });
    seed({ kind: "class", cohort: CLASS_B, author: CONTACT_B, text: "Class B words" });
    seed({ kind: "graduates", author: CONTACT_B, text: "Graduate words" });
    const raw = await (await a.go(F)).text();
    const f = JSON.parse(raw) as Feed;
    expect(f).toMatchObject({ open: true, posting: true });
    expect(f.spaces.map((s) => [s.kind, s.name, Object.keys(s).sort()])).toEqual([["class", "Class A", ["kind", "more", "name", "posts", "ref"]]]);
    const [wcf, post] = f.spaces[0].posts;
    expect(Object.keys(post).sort()).toEqual(["alt", "at", "card", "count", "mine", "name", "newest", "person", "photo", "picture", "ref", "shownOn", "state", "text", "title", "to", "topic", "wcf", "workout"]);
    // The handle is for Message and Block. Nobody gets one to themselves or to WCF.
    expect(post).toMatchObject({ name: "Cy E.", person: expect.stringMatching(/^[A-Za-z0-9_-]{20,}$/), mine: false, wcf: false, state: "shown", title: "Sunday hike", text: "Class A words\n\nfrom Cy", count: 1, newest: null, card: null });
    expect(String(post.photo)).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    // The list says only how many replies there are. Their words come when the post is opened.
    expect(raw).not.toMatch(/waiting reply/);
    const open = await opened(a, post.ref);
    expect(open).toMatchObject({ kind: "class", name: "Class A", missing: 0, post: { ref: post.ref, title: "Sunday hike", count: 1 } });
    expect(JSON.stringify(open)).not.toMatch(LEAKS);
    expect(open.replies.map(({ ref: _r, at: _a, ...x }) => x)).toEqual([{ to: null, name: "Ann E.", person: null, shownOn: null, photo: null, wcf: false, mine: true, state: "waiting", text: "Ann's waiting reply" }]);
    expect(wcf).toMatchObject({ name: null, wcf: true, mine: false, photo: null, text: "From WCF" });
    expect(raw).not.toMatch(LEAKS);
    expect(raw + JSON.stringify(open)).not.toMatch(/Class B|Graduate words|Cy's waiting/);
    // Bo is in another class and has finished: those two spaces, and nothing of class A.
    const theirs = await (await b.go(F)).text();
    expect((JSON.parse(theirs) as Feed).spaces.map((s) => s.kind)).toEqual(["class", "graduates"]);
    expect(theirs).toMatch(/Class B words/);
    expect(theirs).toMatch(/Graduate words/);
    // The whole name or "Ann's", not bare letters: a sealed ref is random and can spell Ann.
    expect(theirs).not.toMatch(/Class A|From WCF|Ann E|Ann's/);
    expect(sent("GET feed")).toEqual([{ contact: CONTACT_A }, { contact: CONTACT_B }]);
    // The page takes no input: nothing in the address can name someone else.
    for (const k of ["contact", "contactId", "space", "cohort"]) expect((await a.go(`${F}?${k}=${CONTACT_B}`)).status, k).toBe(400);
    expect((await a.go(`${F}/${CONTACT_B}`)).status).toBe(404);
    // Refs are new each time and say nothing readable.
    expect((await feed(a)).spaces[0].ref).not.toBe(f.spaces[0].ref);
    // An answer for a different Contact is refused, whatever it holds.
    ff.answerAs = CONTACT_B;
    expect((await a.go(F)).status).toBe(502);
  });

  it("the board: nothing that says who wrote a post reaches another member, whatever Salesforce sends or they do", async () => {
    salesforce();
    ff.settings.board = true;
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const work = group("topic", "Work"), at = (iso: string) => ({ at: iso, shownOn: Date.parse(iso) });
    const top = seed({ kind: "board", author: CONTACT_B, title: "Up at night", text: "Hard week", group: work.id, picture: testJpeg(300, 200), alt: "Bo at home", workout: "Bo's day\nPlank | 3 | 30 sec |  | ", ...at("2026-12-20T04:31:07Z") });
    seed({ kind: "board", parent: top.id, author: CONTACT_B, text: "Still here", ...at("2026-12-20T15:42:11Z") });
    seed({ kind: "board", parent: top.id, to: ff.posts.at(-1)!.id, author: CONTACT_C, text: "Same", ...at("2026-12-20T16:00:59Z") });
    seed({ kind: "board", parent: top.id, author: null, text: "From WCF", ...at("2026-12-20T17:00:59Z") });
    // Ann and Bo are in different classes, and Ann hasn't finished: the board is the one space they share.
    const f = await feed(a), board = f.spaces.find((s) => s.kind === "board")!;
    expect(f.spaces.map((s) => s.kind)).toEqual(["class", "board"]);
    const others = { name: null, photo: null, person: null, wcf: false, mine: false, state: "shown", shownOn: null, nameless: true, fresh: true };
    const [{ ref: postRef, ...post }] = board.posts;
    // The day only: 4:31 AM UTC is still the 19th in Florida.
    expect(post).toEqual({ ...others, to: null, title: "Up at night", count: 3, newest: null, newReply: true, text: "Hard week", at: "2026-12-19T12:00:00.000Z", topic: null, picture: null, alt: null, workout: null, card: null });
    // The writer's own reply reads exactly like anyone else's: nothing links the two.
    const open = await opened(a, postRef), { ref: _p, ...top1 } = open.post;
    expect(top1).toEqual(post);
    expect(open.replies.map(({ ref: _r, ...x }) => x)).toEqual([
      { ...others, to: null, text: "Still here", at: "2026-12-20T12:00:00.000Z" }, { ...others, to: open.replies[0].ref, text: "Same", at: "2026-12-20T12:00:00.000Z" },
      { to: null, name: null, photo: null, person: null, wcf: true, mine: false, state: "shown", shownOn: null, fresh: true, text: "From WCF", at: "2026-12-20T12:00:00.000Z" },
    ]);
    // Every way to read it again gives the same. The handles are left out: they are encrypted, new each time, and random letters could spell a name.
    const words = (v: unknown) => JSON.stringify(v, (k, x) => (k === "ref" || k === "more" || k === "to" ? undefined : x));
    const again = await a.post(`${F}/open`, { space: board.ref });
    for (const raw of [words(board), words(again.body), words(open)]) {
      expect(raw).not.toMatch(LEAKS);
      expect(raw).not.toMatch(/Bo|Cy|:31|:42|04:|15:|16:/);
    }
    ff.page = 1;
    seed({ kind: "board", author: CONTACT_C, text: "Newer", ...at("2026-12-21T18:01:02Z") });
    const older = await a.post(`${F}/older`, { more: (await feed(a)).spaces[1].more });
    ff.page = 20;
    expect((older.body.posts as { text: string }[]).map((p) => p.text)).toEqual(["Hard week"]);
    expect(words(older.body)).not.toMatch(/Bo|Cy|:31|:42/);
    // Blocking someone, or the writer leaving, changes nothing there: a post that went away would say whose it was.
    const texts = async () => Promise.all((await feed(a)).spaces[1].posts.map(async (p) => [p.text, p.count, (await opened(a, p.ref)).replies.map((x) => [x.state, x.text])]));
    const before = await texts();
    ff.blocks.add(`${CONTACT_A}>${CONTACT_B}`);
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: CLASS_B, graduate: false, photo: null });
    expect(await texts()).toEqual(before);
    // Their own post says so to them alone, and the log doesn't say where it was.
    const mine = await a.post(`${F}/post`, { space: (await feed(a)).spaces[1].ref, title: "A subject", text: "My words" });
    expect(mine.body.post).toMatchObject({ mine: true, nameless: true, name: null, photo: null, person: null, shownOn: null, at: expect.stringMatching(/T12:00:00\.000Z$/) });
    expect(sent("POST post")).toEqual([{ contact: CONTACT_A, kind: "board", title: "A subject", text: "My words" }]);
    const bobs = (await feed(b)).spaces.find((s) => s.kind === "board")!, hers = bobs.posts.find((p) => p.text === "My words")!;
    expect(hers).toMatchObject({ mine: false, nameless: true, name: null, photo: null, person: null });
    expect((await b.post(`${F}/reply`, { post: hers.ref, text: "Thank you" })).status).toBe(200);
    expect(words((await feed(a)).spaces[1])).not.toMatch(/Bo|Cy/);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.forum' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: "post" }, { record_id: CONTACT_B, detail: "reply" }]);
    // Someone else's handles, and another member's post, stay out of reach.
    expect((await b.post(`${F}/open`, { space: board.ref })).status).toBe(404);
    expect((await b.post(`${F}/remove`, { post: hers.ref })).status).toBe(404);
    expect((await a.post(`${F}/open`, { space: await sealFor({ p: "fspace", c: CONTACT_A, k: "board", i: CLASS_A }) })).status).toBe(404);
  });

  it("the board takes words only, and isn't there for someone in no class or while it is off", async () => {
    salesforce();
    ff.settings.board = true;
    const b = await join(CONTACT_B, "bo@example.org", ef);
    const f = await feed(b), ref = f.spaces.find((s) => s.kind === "board")!.ref, asked = ff.calls.length;
    group("topic", "Work");
    const topic = (await feed(b)).topics[0].ref, photo = btoa(String.fromCharCode(...testJpeg(300, 200))), workout = await sealFor({ p: "fitmine", c: CONTACT_B, i: "a2WWK00000WORK0001" });
    expect((await b.post(`${F}/post`, { space: ref, title: "A subject", text: "Hi", topic })).status).toBe(404);
    for (const extra of [{ photo }, { photo, alt: "Me" }, { workout }]) expect(await b.post(`${F}/post`, { space: ref, title: "A subject", text: "Hi", ...extra }), Object.keys(extra).join()).toEqual({ status: 400, body: { error: "bad_request" } });
    expect(ff.calls.slice(asked).map((c) => c.route)).toEqual(["GET feed"]); // the photo was never sent on
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: null, graduate: false, photo: null });
    expect((await feed(b)).spaces).toEqual([]);
    expect((await b.post(`${F}/post`, { space: ref, title: "A subject", text: "Hi" })).status).toBe(404);
    ff.people.set(CONTACT_B, { first: "Bo", last: "Example", classId: CLASS_B, graduate: true, photo: null });
    ff.settings.board = false;
    expect((await feed(b)).spaces.map((s) => s.kind)).toEqual(["class", "graduates"]);
    expect((await b.post(`${F}/open`, { space: ref })).status).toBe(404);
  });

  it("closed by WCF: the page says so and nothing is listed, even if Salesforce sent some", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    seed({ kind: "class", author: CONTACT_C, text: "Class A words" });
    ff.settings.open = false;
    expect(await feed(a)).toEqual(NOTHING);
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x", instance_url: SF })
      : json({ contactId: CONTACT_A, open: false, posting: true, photos: true, messages: true, notices: { on: true }, since: "2026-12-20T12:00:00Z", topics: [{ id: "a2GWK0000GROUP0001", name: "Leak" }], groups: [{ id: "a2GWK0000GROUP0002", name: "Leak" }], spaces: [{ kind: "class", cohort: CLASS_A, name: "Class A", posts: [{ id: "a2PWK00000POST0001", state: "shown", first: "Cy", initial: "E", text: "Leak", at: "2026-12-20T12:00:00Z" }], more: null }] })));
    expect(await feed(a)).toEqual(NOTHING);
  });

  it("a post goes to the session's own space, with exactly its own fields", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const space = (await feed(a)).spaces[0].ref;
    const r = await a.post(`${F}/post`, { space, title: "A subject", text: "  Hello class\r\n\r\n\r\n\r\nfrom Ann  " });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["post", "support"]);
    expect(r.body.support).toBe(false);
    expect(r.body.post).toMatchObject({ name: "Ann E.", mine: true, state: "shown", title: "A subject", text: "Hello class\n\nfrom Ann", photo: null, count: 0, newest: null });
    expect(JSON.stringify(r.body)).not.toMatch(LEAKS);
    expect(sent("POST post")).toEqual([{ contact: CONTACT_A, kind: "class", cohort: CLASS_A, title: "A subject", text: "Hello class\n\nfrom Ann" }]);
    // Anything that names a record, a person or a space by its Id is refused before Salesforce is asked.
    for (const bad of [{ space, text: "Hi", contact: CONTACT_B }, { space, text: "Hi", author: CONTACT_B }, { text: "Hi", cohort: CLASS_B, kind: "class" }, { space }, { space, text: "Hi" }, { space, title: "Hi" }, { text: "Hi" }, { space: CLASS_B, text: "Hi" }, [], "x"])
      expect((await a.go(`${F}/post`, { method: "POST", body: bad })).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    for (const text of ["", "   \n ", 7, null, "x".repeat(2001)]) expect(await a.post(`${F}/post`, { space, title: "A subject", text }), String(text).slice(0, 9)).toEqual({ status: 400, body: { error: "bad_text" } });
    expect((await a.go(`${F}/post?contact=${CONTACT_B}`, { method: "POST", body: { space, text: "Hi" } })).status).toBe(400);
    expect((await a.go(`${F}/post`, { method: "POST", body: { space, title: "A subject", text: "Hi" }, write: false })).status).toBe(403);
    // Bo can't use Ann's ref, a ref that has run out, or one made for something else.
    for (const forged of [space, await sealFor({ p: "fspace", c: CONTACT_A, k: "class", i: CLASS_A }), await sealFor({ p: "fspace", c: CONTACT_B, k: "class", i: CLASS_B, x: now() - 1 }),
      await sealFor({ p: "fpost", c: CONTACT_B, k: "class", i: CLASS_B }), await sealFor({ p: "fspace", c: CONTACT_B, k: "class", i: null }), await sealFor({ p: "fspace", c: CONTACT_B, k: "staff", i: CLASS_B }), space.slice(0, -2)])
      expect(await b.post(`${F}/post`, { space: forged, title: "A subject", text: "Let me in" })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(sent("POST post")).toHaveLength(1);
    // Even a ref the app itself made for Bo can't reach a space Salesforce says Bo isn't in.
    expect((await b.post(`${F}/post`, { space: await sealFor({ p: "fspace", c: CONTACT_B, k: "class", i: CLASS_A }), title: "Hi", text: "Let me in" })).status).toBe(404);
    expect(ff.posts.map((p) => [p.author, p.cohort])).toEqual([[CONTACT_A, CLASS_A]]);
    const log = (await env.DB.prepare("SELECT record_id, outcome, detail FROM audit_log WHERE action = 'member.forum'").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, outcome: "ok", detail: "post" }]);
  });

  it("a held post tells its writer only that it is waiting, and shows the support note when WCF has that on", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), c = await join(CONTACT_C, "cy@example.org", ef);
    const space = (await feed(a)).spaces[0].ref;
    const r = await a.post(`${F}/post`, { space, title: "A subject", text: "Thinking about the ZZ watch phrase today" });
    expect(r.body).toMatchObject({ support: true, post: { state: "waiting", mine: true } });
    expect(JSON.stringify(r.body)).not.toMatch(LEAKS);
    expect((await feed(c)).spaces[0].posts).toEqual([]);
    expect((await feed(a)).spaces[0].posts.map((p) => p.state)).toEqual(["waiting"]);
    ff.settings.supportNote = false;
    expect((await a.post(`${F}/post`, { space, title: "A subject", text: "zz watch phrase" })).body.support).toBe(false);
    // Nobody moderating, or posting switched off: the page is told "paused", never why.
    ff.settings.posting = false;
    expect(await a.post(`${F}/post`, { space, title: "A subject", text: "Hello" })).toEqual({ status: 409, body: { error: "paused" } });
    expect((await feed(a)).posting).toBe(false);
    // An answer that isn't the member's own new post is refused.
    ff.settings.posting = true;
    ff.answerAs = CONTACT_C;
    expect((await a.post(`${F}/post`, { space, title: "A subject", text: "Hello" })).status).toBe(502);
  });

  it("opens one post with every reply under it, and only one in a space the member is in", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const cy = seed({ kind: "class", author: CONTACT_C, title: "Boots", text: "Which ones?" });
    const r1 = seed({ kind: "class", parent: cy.id, author: CONTACT_C, text: "Old pair is done" });
    const r2 = seed({ kind: "class", parent: cy.id, to: r1.id, author: CONTACT_A, text: "Try them on late in the day" });
    seed({ kind: "class", parent: cy.id, author: CONTACT_C, text: "Taken down and unanswered", status: "hidden" });
    const theirs = seed({ kind: "class", cohort: CLASS_B, author: CONTACT_B, title: "Class B post", text: "Class B words" });
    ff.missing = 4;
    const ref = (await feed(a)).spaces[0].posts[0].ref, t = await opened(a, ref);
    expect(Object.keys(t).sort()).toEqual(["kind", "missing", "name", "post", "replies"]);
    expect([t.missing, t.post.ref, t.post.count]).toEqual([4, ref, 2]);
    expect(t.replies.map((x) => [x.text, x.to])).toEqual([["Old pair is done", null], ["Try them on late in the day", t.replies[0].ref]]);

    // A reply to a reply, by the handle the open post came with, and to that one again.
    const said = await a.post(`${F}/reply`, { post: t.replies[1].ref, text: "And bring your socks" });
    expect(said.body.post).toMatchObject({ mine: true, to: t.replies[1].ref });
    expect(sent("POST reply")).toEqual([{ contact: CONTACT_A, post: r2.id, text: "And bring your socks" }]);
    expect((await a.post(`${F}/reply`, { post: (said.body.post as { ref: string }).ref, text: "Two pairs" })).status).toBe(200);
    const deep = await opened(a, ref), at = (text: string) => deep.replies.find((x) => x.text === text)!;
    expect(at("Two pairs").to).toBe(at("And bring your socks").ref);
    // One in the middle goes: its place stays, with nothing in it, because there are answers under it.
    r1.status = "hidden";
    const later = await opened(a, ref);
    expect(later.replies[0]).toEqual({ ref: later.replies[0].ref, to: null, name: null, photo: null, person: null, wcf: false, mine: false, state: "gone", text: null, at: r1.at, shownOn: null });
    expect([later.replies.length, later.post.count]).toEqual([4, 3]);

    // Someone else's handle, a bare Id, one made for something else and one that ran out never reach Salesforce.
    const asked = ff.calls.length;
    for (const forged of [ref, cy.id, theirs.id, await sealFor({ p: "fpost", c: CONTACT_A, i: theirs.id }), await sealFor({ p: "fpost", c: CONTACT_B, i: cy.id, x: now() - 1 }), await sealFor({ p: "fpic", c: CONTACT_B, i: cy.id }), 7, null])
      expect(await b.post(`${F}/thread`, { post: forged })).toEqual({ status: 404, body: { error: "not_found" } });
    for (const bad of [{}, { post: ref, contact: CONTACT_B }, { post: ref, space: "x" }]) expect((await a.post(`${F}/thread`, bad)).status).toBe(400);
    expect(ff.calls.length).toBe(asked);
    // One the app made can't open a post in a space Salesforce says they aren't in, or a reply on its own.
    expect((await b.post(`${F}/thread`, { post: await sealFor({ p: "fpost", c: CONTACT_B, i: cy.id }) })).status).toBe(404);
    expect((await a.post(`${F}/thread`, { post: await sealFor({ p: "fpost", c: CONTACT_A, i: theirs.id }) })).status).toBe(404);
    expect((await a.post(`${F}/thread`, { post: t.replies[0].ref })).status).toBe(404);
    ff.answerAs = CONTACT_C;
    expect((await a.post(`${F}/thread`, { post: ref })).status).toBe(502);
    // Opening one is not in the log.
    expect((await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.forum'").all()).results).toEqual([{ detail: "reply" }, { detail: "reply" }]);
  });

  it("replies, reports and taking a post back use the member's own refs only", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const cy = seed({ kind: "class", author: CONTACT_C, text: "Class A words" });
    const wcf = seed({ kind: "class", author: null, text: "From WCF" });
    const f = await feed(a);
    const cyRef = f.spaces[0].posts.find((p) => p.name === "Cy E.")!.ref, wcfRef = f.spaces[0].posts.find((p) => p.wcf)!.ref;

    const r = await a.post(`${F}/reply`, { post: cyRef, text: " Good to hear " });
    expect(r.status).toBe(200);
    expect(r.body.post).toMatchObject({ name: "Ann E.", mine: true, state: "shown", text: "Good to hear" });
    expect(Object.keys(r.body.post as object).sort()).toEqual(["at", "mine", "name", "person", "photo", "ref", "shownOn", "state", "text", "to", "wcf"]);
    expect(sent("POST reply")).toEqual([{ contact: CONTACT_A, post: cy.id, text: "Good to hear" }]);
    const mine = (r.body.post as { ref: string }).ref;
    expect(await a.post(`${F}/reply`, { post: cyRef, text: "x".repeat(1001) })).toEqual({ status: 400, body: { error: "bad_text" } });

    expect(await a.post(`${F}/report`, { post: cyRef, reason: "safety" })).toEqual({ status: 200, body: { ok: true } });
    expect(sent("POST report")).toEqual([{ contact: CONTACT_A, post: cy.id, reason: "safety" }]);
    expect(await a.post(`${F}/report`, { post: wcfRef, reason: "other" })).toEqual({ status: 409, body: { error: "wcf_post" } });
    for (const bad of [{ post: cyRef, reason: "spam" }, { post: cyRef }, { post: cyRef, reason: "other", note: "x" }, { post: cy.id, reason: "other", contact: CONTACT_B }])
      expect((await a.go(`${F}/report`, { method: "POST", body: bad })).status, JSON.stringify(bad)).toBe(400);
    cy.status = "shown";

    // Bo is not in class A. Ann's refs, bare Ids and forged refs all read "not found", and Salesforce is never asked.
    const before = ff.calls.length;
    for (const forged of [cyRef, mine, cy.id, await sealFor({ p: "fpost", c: CONTACT_A, i: cy.id }), await sealFor({ p: "fpost", c: CONTACT_B, i: cy.id, x: now() - 1 }),
      await sealFor({ p: "fspace", c: CONTACT_B, i: cy.id }), await sealFor({ p: "photo", c: CONTACT_B, i: cy.id }), "x".repeat(40)]) {
      expect(await b.post(`${F}/reply`, { post: forged, text: "Hi" })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await b.post(`${F}/report`, { post: forged, reason: "other" })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await b.post(`${F}/remove`, { post: forged })).toEqual({ status: 404, body: { error: "not_found" } });
    }
    expect(ff.calls.length).toBe(before);
    // A ref the app made for Bo still can't reach a post in a space Salesforce says Bo isn't in.
    const bosOwn = await sealFor({ p: "fpost", c: CONTACT_B, i: cy.id });
    expect((await b.post(`${F}/reply`, { post: bosOwn, text: "Hi" })).status).toBe(404);
    expect((await b.post(`${F}/report`, { post: bosOwn, reason: "other" })).status).toBe(404);
    expect((await b.post(`${F}/remove`, { post: bosOwn })).status).toBe(404);
    expect(cy.reports.map((x) => x.by)).toEqual([CONTACT_A]);

    // Ann takes back her own reply; she can't take back Cy's post or WCF's.
    expect(await a.post(`${F}/remove`, { post: cyRef })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await a.post(`${F}/remove`, { post: wcfRef })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await a.post(`${F}/remove`, { post: mine })).toEqual({ status: 200, body: { ok: true } });
    expect((await a.go(`${F}/remove`, { method: "POST", body: { post: mine, contact: CONTACT_C } })).status).toBe(400);
    expect(ff.posts.filter((p) => p.status === "removed").map((p) => p.author)).toEqual([CONTACT_A]);
    expect([cy.status, wcf.status]).toEqual(["shown", "shown"]);
    // The log: what was done and by whom. Never the words, the reason or whose post.
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.forum' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: "reply" }, { record_id: CONTACT_A, detail: "report" }, { record_id: CONTACT_A, detail: "remove" }]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Good to hear|safety|a2PWK/);
  });

  it("older threads come by the member's own page ref", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    ff.page = 2;
    try {
      for (let i = 1; i <= 5; i++) seed({ kind: "class", author: CONTACT_C, text: `Post ${i}` });
      const first = (await feed(a)).spaces[0];
      expect(first.posts.map((p) => p.text)).toEqual(["Post 5", "Post 4"]);
      const next = await a.post(`${F}/older`, { more: first.more });
      expect(next.status).toBe(200);
      expect(Object.keys(next.body).sort()).toEqual(["more", "posts"]);
      expect((next.body.posts as { text: string }[]).map((p) => p.text)).toEqual(["Post 3", "Post 2"]);
      expect(JSON.stringify(next.body)).not.toMatch(LEAKS);
      expect(sent("POST page")[0]).toMatchObject({ contact: CONTACT_A, kind: "class", cohort: CLASS_A });
      const last = await a.post(`${F}/older`, { more: next.body.more });
      expect([(last.body.posts as unknown[]).length, last.body.more]).toEqual([1, null]);
      const asked = ff.calls.length;
      for (const forged of [first.more, first.ref, CLASS_A, await sealFor({ p: "fmore", c: CONTACT_A, k: "class", i: CLASS_A, a: 1, b: "a2PWK00000POST0001" }),
        await sealFor({ p: "fmore", c: CONTACT_B, k: "class", i: CLASS_B, a: -1, b: "a2PWK00000POST0001" }), await sealFor({ p: "fmore", c: CONTACT_B, k: "class", i: CLASS_B, a: 1, b: "x" })])
        expect(await b.post(`${F}/older`, { more: forged })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(ff.calls.length).toBe(asked);
      expect((await b.post(`${F}/older`, { more: await sealFor({ p: "fmore", c: CONTACT_B, k: "class", i: CLASS_A, a: Date.now(), b: "a2PWK00000POST0001" }) })).status).toBe(404);
      expect((await a.go(`${F}/older`, { method: "POST", body: { more: first.more, contact: CONTACT_B } })).status).toBe(400);
    } finally {
      ff.page = 20;
    }
  });

  it("slows a flood of posts down", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    const space = (await feed(a)).spaces[0].ref;
    for (let i = 0; i < 12; i++) expect((await a.post(`${F}/post`, { space, title: "A subject", text: `Post ${i}` })).status, String(i)).toBe(200);
    const r = await a.go(`${F}/post`, { method: "POST", body: { space, title: "A subject", text: "One too many" } });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(ff.posts).toHaveLength(12);
  });

  it("topics and groups are for graduates: who is in one is never said, and a group's posts wait until it is joined and opened", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    ff.people.get(CONTACT_C)!.graduate = true;
    const work = group("topic", "Work"), walks = group("group", "Early walks", { about: "Before\nbreakfast", members: [CONTACT_B, CONTACT_C] }), books = group("group", "Books", { members: [CONTACT_C] });
    group("group", "Closed one", { active: false, members: [CONTACT_B] });
    seed({ kind: "graduates", group: work.id, author: CONTACT_C, text: "About work" });
    seed({ kind: "graduates", author: CONTACT_C, text: "No topic" });
    seed({ kind: "group", group: walks.id, author: CONTACT_C, text: "On the trail" });
    seed({ kind: "group", group: books.id, author: CONTACT_C, text: "A good book" });
    // Ann hasn't finished: no topics and no groups, whatever Salesforce sent. Messages are for her class too.
    expect(await (await a.go(F)).json()).toMatchObject({ topics: [], groups: [], messages: true });
    const raw = await (await b.go(F)).text(), f = JSON.parse(raw) as Feed;
    expect(f.groups.map(({ ref: _r, ...g }) => g)).toEqual([
      { name: "Early walks", about: "Before breakfast", joined: true, members: 2, fresh: true }, { name: "Books", about: null, joined: false, members: 1, fresh: false },
    ]);
    expect(f.topics.map((t) => t.name)).toEqual(["Work"]);
    expect(f.spaces.map((s) => s.kind)).toEqual(["class", "graduates"]);
    expect(f.spaces[1].posts.map((p) => [p.text, p.topic])).toEqual([["No topic", null], ["About work", "Work"]]);
    expect(raw).not.toMatch(LEAKS);
    expect(raw).not.toMatch(/On the trail|A good book|Closed one/);
    // One topic, and a group they joined.
    const one = await b.post(`${F}/open`, { topic: f.topics[0].ref });
    expect((one.body.posts as { text: string }[]).map((p) => p.text)).toEqual(["About work"]);
    const inside = await b.post(`${F}/open`, { group: f.groups[0].ref });
    expect([inside.body.kind, inside.body.name, (inside.body.posts as { text: string }[]).map((p) => p.text)]).toEqual(["group", "Early walks", ["On the trail"]]);
    // A space the page came with, read again: the same threads, without a topic.
    const again = await b.post(`${F}/open`, { space: f.spaces[1].ref });
    expect([again.body.kind, (again.body.posts as { text: string }[]).map((p) => p.text)]).toEqual(["graduates", ["No topic", "About work"]]);
    expect(JSON.stringify([one.body, inside.body, again.body])).not.toMatch(LEAKS);
    // Not joined = not there, even with their own handle to it.
    expect(await b.post(`${F}/open`, { group: f.groups[1].ref })).toEqual({ status: 404, body: { error: "not_found" } });
    const asked = ff.calls.length;
    for (const forged of [f.groups[0].ref, f.topics[0].ref, walks.id, await sealFor({ p: "fgroup", c: CONTACT_B, i: walks.id }), await sealFor({ p: "ftopic", c: CONTACT_A, i: walks.id }), await sealFor({ p: "fgroup", c: CONTACT_A, i: walks.id, x: now() - 1 })]) {
      expect(await a.post(`${F}/open`, { group: forged })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await a.post(`${F}/open`, { space: forged })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await a.post(`${F}/group`, { group: forged, in: true })).toEqual({ status: 404, body: { error: "not_found" } });
    }
    for (const forged of [f.spaces[0].ref, f.spaces[1].ref, CLASS_B, await sealFor({ p: "fspace", c: CONTACT_B, k: "graduates", i: null }), await sealFor({ p: "fspace", c: CONTACT_A, k: "graduates", i: null, x: now() - 1 }), await sealFor({ p: "fspace", c: CONTACT_A, k: "graduates", i: CLASS_A })])
      expect(await a.post(`${F}/open`, { space: forged })).toEqual({ status: 404, body: { error: "not_found" } });
    for (const bad of [{}, { group: f.groups[0].ref, topic: f.topics[0].ref }, { space: f.spaces[1].ref, topic: f.topics[0].ref }, { space: f.spaces[1].ref, contact: CONTACT_A }, { group: f.groups[0].ref, contact: CONTACT_A }, { kind: "group", group: walks.id }]) expect((await b.go(`${F}/open`, { method: "POST", body: bad })).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    for (const bad of [{ group: f.groups[1].ref }, { group: f.groups[1].ref, in: "yes" }, { group: f.groups[1].ref, in: true, contact: CONTACT_C }]) expect((await b.post(`${F}/group`, bad)).status, JSON.stringify(bad)).toBe(400);
    expect(ff.calls.length).toBe(asked);
    // Handles the app itself made still can't show someone who hasn't finished the graduates' space or another class, or put them in a group.
    for (const s of [{ k: "graduates", i: null }, { k: "class", i: CLASS_B }]) expect((await a.post(`${F}/open`, { space: await sealFor({ p: "fspace", c: CONTACT_A, ...s }) })).status).toBe(404);
    expect((await a.post(`${F}/group`, { group: await sealFor({ p: "fgroup", c: CONTACT_A, i: walks.id }), in: true })).status).toBe(404);
    // Joining and leaving is for the signed-in member alone, and the log never says which group.
    expect(await b.post(`${F}/group`, { group: f.groups[1].ref, in: true })).toEqual({ status: 200, body: { joined: true, members: 2 } });
    expect((await b.post(`${F}/open`, { group: f.groups[1].ref })).status).toBe(200);
    expect(await b.post(`${F}/group`, { group: f.groups[0].ref, in: false })).toEqual({ status: 200, body: { joined: false, members: 1 } });
    expect([...ff.joined].sort()).toEqual([`${CONTACT_B}>${ff.groups[3].id}`, `${CONTACT_B}>${books.id}`, `${CONTACT_C}>${books.id}`, `${CONTACT_C}>${walks.id}`].sort());
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.forum' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_B, detail: "join" }, { record_id: CONTACT_B, detail: "leave" }]);
  });

  it("a post under a topic, and one with a photo: only the member's own handles, and only the picture itself", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const work = group("topic", "Work");
    const f = await feed(b), [cls, grads] = f.spaces.map((s) => s.ref), topic = f.topics[0].ref;
    expect((await b.post(`${F}/post`, { space: grads, topic, title: "A subject", text: "A question" })).body.post).toMatchObject({ topic: "Work", state: "shown" });
    expect(sent("POST post")).toEqual([{ contact: CONTACT_B, kind: "graduates", topic: work.id, title: "A subject", text: "A question" }]);
    // A topic belongs to the graduates' space, and Ann's space has none.
    expect((await b.post(`${F}/post`, { space: cls, topic, title: "A subject", text: "Hi" })).status).toBe(404);
    expect((await a.post(`${F}/post`, { space: (await feed(a)).spaces[0].ref, topic, title: "A subject", text: "Hi" })).status).toBe(404);
    // The place a photo was taken never leaves this server.
    const photo = btoa(String.fromCharCode(...testJpeg(300, 200, { exif: "GPS 26.9 -80.1", comment: "private note", after: [1, 2, 3] })));
    const r = await b.post(`${F}/post`, { space: grads, title: "A subject", text: "Look at this", photo, alt: " A trail\nat sunrise " });
    expect(r.status).toBe(200);
    expect(r.body.post).toMatchObject({ state: "waiting", alt: "A trail at sunrise", picture: expect.stringMatching(/^[A-Za-z0-9_-]{20,}$/) });
    expect(JSON.stringify(r.body)).not.toMatch(LEAKS);
    expect(sent("POST photo")).toEqual([{ contact: CONTACT_B, bytes: expect.any(Number) }]);
    expect(sent("POST post")[1]).toEqual({ contact: CONTACT_B, kind: "graduates", title: "A subject", text: "Look at this", photo: fileId(1), alt: "A trail at sunrise" });
    expect(new TextDecoder("latin1").decode(ff.photos.get(fileId(1))!.bytes)).not.toMatch(/GPS|private note/);
    const asked = ff.calls.length;
    for (const [bad, error] of [[{ photo: "not a photo" }, "bad_file"], [{ photo: btoa("GIF89a") }, "bad_file"], [{ photo: "" }, "no_file"], [{ photo, alt: "" }, "bad_text"], [{ photo, alt: "a".repeat(201) }, "bad_text"], [{ alt: "No photo" }, "bad_request"], [{ photo: fileId(1) }, "bad_file"]] as const)
      expect(await b.post(`${F}/post`, { space: grads, title: "A subject", text: "Hi", ...bad }), JSON.stringify(bad).slice(0, 40)).toEqual({ status: 400, body: { error } });
    expect(ff.calls.length).toBe(asked);
    // The photo on a post: Bo's own while it waits; nobody else's until it shows, and then only through their own handle.
    const pic = (r.body.post as { picture: string }).picture, p = ff.posts.at(-1)!;
    const got = await b.go(`${F}/photo/${pic}`);
    expect([got.status, got.headers.get("Content-Type"), got.headers.get("Cache-Control")]).toEqual([200, "image/jpeg", "no-store"]);
    await got.arrayBuffer();
    expect((await a.go(`${F}/photo/${pic}`)).status).toBe(404);
    for (const forged of [p.id, fileId(1), await sealFor({ p: "fpost", c: CONTACT_A, i: p.id }), await sealFor({ p: "photo", c: CONTACT_A, i: fileId(1) })]) expect((await a.go(`${F}/photo/${forged}`)).status).toBe(404);
    expect(sent("GET photo")).toEqual([{ contact: CONTACT_B, post: p.id }]);
    p.status = "shown";
    expect((await a.go(`${F}/photo/${await sealFor({ p: "fpic", c: CONTACT_A, i: p.id })}`)).status).toBe(404); // Salesforce: Ann isn't in that space
    ff.answerAs = CONTACT_A;
    expect((await b.go(`${F}/photo/${pic}`)).status).toBe(502);
    ff.answerAs = null;
    ff.settings.photos = false;
    expect(await b.post(`${F}/post`, { space: grads, title: "A subject", text: "Hi", photo })).toEqual({ status: 409, body: { error: "no_photos" } });
    const log = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.forum' ORDER BY id").all()).results;
    expect(log).toEqual([{ detail: "post" }, { detail: "post with a photo" }]);
  });

  it("what is new, having looked, and the email switch are the signed-in member's own, and say nothing about anyone", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    expect(await (await a.go(`${F}/new`)).json()).toEqual({ replies: 2, messages: 1, asks: 0 });
    expect((await a.go(`${F}/new?contact=${CONTACT_B}`)).status).toBe(400);
    expect(await a.post(`${F}/seen`)).toEqual({ status: 200, body: { ok: true } });
    expect(await a.post(`${F}/notices`, { on: false })).toEqual({ status: 200, body: { on: false } });
    expect([(await feed(a)).notices, (await feed(b)).notices]).toEqual([{ on: false }, { on: true }]);
    expect([choicesOf(CONTACT_A).seen !== null, choicesOf(CONTACT_B).seen]).toEqual([true, null]);
    for (const [path, bad] of [["seen", { contact: CONTACT_B }], ["notices", { on: true, contact: CONTACT_B }], ["notices", { on: "yes" }], ["notices", {}]] as const) expect((await a.post(`${F}/${path}`, bad)).status, path).toBe(400);
    ff.answerAs = CONTACT_B;
    expect((await a.go(`${F}/new`)).status).toBe(502);
    expect((await a.go(`${F}/seen`, { method: "POST", body: {} })).status).toBe(502);
    expect((await new Browser(ef).go(`${F}/new`)).status).toBe(401);
  });

  it("a post from WCF about someone reaches that person alone until they say yes, and only they can answer", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const KEY = "community/0123abcd-0123-4abc-8def-0123456789ab";
    const p = seed({ kind: "wcf", text: "Thirty days", status: "waiting", heldFor: "Yes", shownOn: null, picture: testJpeg(300, 200), alt: "Ann at the gym", card: { feature: "reward", gift: "A cooler", about: CONTACT_A, answer: "asked", video: KEY }, title: "Every day" });
    type Card = { about: string | null; aboutPhoto: string | null; aboutMe: boolean; video: string | null };
    ff.people.get(CONTACT_A)!.photo = "069WK0000000ANNPAA";
    type WithAsks = Feed & { asks: { ref: string; text: string; card: Card }[] };
    const read = async (who: Browser) => (await who.go(F)).json<WithAsks>();
    const raw = await (await a.go(F)).text(), mine = JSON.parse(raw) as WithAsks;
    expect(mine.asks).toMatchObject([{ state: "waiting", wcf: true, text: "Thirty days", title: "Every day", card: { feature: "reward", about: "Ann E.", aboutPhoto: null, aboutMe: true, gift: "A cooler", dog: null, month: null } }]);
    expect(raw).not.toMatch(LEAKS);
    expect(raw).not.toContain(KEY);
    expect(await (await a.go(`${F}/new`)).json()).toMatchObject({ asks: 1 });
    // Bo sees nothing of it, and no handle, Ann's or made up, lets Bo answer or play it.
    const bos = await (await b.go(F)).text();
    expect(bos).not.toMatch(/Thirty|Every day|Ann E/);
    expect(JSON.parse(bos)).toMatchObject({ asks: [] });
    const { ref, card } = mine.asks[0], forged = await sealFor({ p: "fpost", c: CONTACT_B, i: p.id });
    for (const x of [ref, forged, p.id]) for (const yes of [true, false]) expect((await b.post(`${F}/about`, { post: x, yes })).status).toBe(404);
    for (const x of [card.video!, await sealFor({ p: "fvid", c: CONTACT_B, i: p.id })]) expect((await b.go(`${F}/video/${x}`)).status).toBe(404);
    expect(p.card!.answer).toBe("asked");
    for (const bad of [{ post: ref }, { post: ref, yes: "true" }, { post: ref, yes: true, contact: CONTACT_B }]) expect((await a.post(`${F}/about`, bad)).status).toBe(400);
    expect(await a.post(`${F}/about`, { post: ref, yes: true })).toEqual({ status: 200, body: { yes: true } });
    // Everyone sees it now, by first name and last initial. Nobody can post, reply to it as a report, or take back someone else's yes.
    const shown = (await read(b)).spaces.find((s) => s.kind === "wcf")!;
    expect(shown.posts[0]).toMatchObject({ text: "Thirty days", wcf: true, name: null, card: { about: "Ann E.", aboutPhoto: expect.stringMatching(/^[A-Za-z0-9_-]{40,}$/), aboutMe: false }, title: "Every day" });
    // Whoever reads the name sees the photo, by a ref of their own.
    expect(JSON.parse(await open(e.TOKEN_ENC_KEY, (shown.posts[0].card as Card).aboutPhoto!))).toMatchObject({ p: "photo", c: CONTACT_B, i: "069WK0000000ANNPAA" });
    expect((await b.post(`${F}/post`, { space: shown.ref, title: "A subject", text: "Hi" })).status).toBe(404);
    expect((await b.post(`${F}/about`, { post: shown.posts[0].ref, yes: false })).status).toBe(404);
    // The video plays from the app's storage, in the pieces a player asks for.
    await e.MEDIA!.put(KEY, "0123456789");
    const play = await b.go(`${F}/video/${(shown.posts[0].card as Card).video}`);
    expect([play.status, await play.text(), play.headers.get("Content-Type")]).toEqual([200, "0123456789", "video/mp4"]);
    // Ann takes the yes back: gone for everyone.
    const again = (await read(a)).spaces.find((s) => s.kind === "wcf")!.posts[0];
    expect((await a.post(`${F}/about`, { post: again.ref, yes: false })).status).toBe(200);
    expect(await (await b.go(F)).text()).not.toMatch(/Thirty|Ann E/);
    expect((await b.go(`${F}/video/${(shown.posts[0].card as Card).video}`)).status).toBe(404);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.forum' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_A, detail: "yes to a post about them" }, { record_id: CONTACT_A, detail: "no to a post about them" }]);
    ff.answerAs = CONTACT_B;
    expect((await a.go(`${F}/about`, { method: "POST", body: { post: ref, yes: true } })).status).not.toBe(200);
  });

  it("what a post from WCF carries is never read off a member's own post", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    seed({ kind: "class", author: CONTACT_C, text: "Cy's words", card: { feature: "reward", gift: "LEAK", about: CONTACT_A } });
    expect((await feed(a)).spaces[0].posts[0].card).toBeNull();
  });

  describe("private messages between two classmates or two graduates", () => {
    const M = "/api/member/messages", V = MESSAGE_TERMS.version;
    type Person = { ref: string; name: string; photo: string | null };
    type List = { member: boolean; on: boolean; takes: boolean; again: boolean; talks: { talk: string; person: Person; last: string | null; mine: boolean; unread: boolean }[]; people: Person[]; blocked: Person[] };
    type Thread = { person: Person; talk: string | null; state: string; messages: { ref: string; mine: boolean; hidden: boolean; text: string; reported: boolean }[]; more: string | null };
    const list = async (b: Browser) => (await b.go(M)).json<List>();
    const asked = (route: string) => mf.calls.filter((c) => c.route === route).map((c) => c.body);
    const PRIVATE = /a2[PGTMR]WK|003WK|005WK|069WK|LEAK|leak@|Example|reporters/;
    const on = (...ids: string[]) => { for (const id of ids) Object.assign(choicesOf(id), { on: true, version: V }); };
    beforeEach(() => {
      ff.people.get(CONTACT_A)!.graduate = true;
      ff.people.get(CONTACT_C)!.graduate = true;
    });

    it("nothing shows until a member has read how messages work and turned them on, and not again if the words change", async () => {
      salesforce();
      const a = await join(CONTACT_A, "ann@example.org", ef);
      on(CONTACT_B, CONTACT_C);
      talk(CONTACT_B, CONTACT_A, [[true, "Hello Ann"]]);
      expect(await list(a)).toEqual({ member: true, on: true, takes: false, again: false, talks: [], people: [], blocked: [] });
      for (const bad of [{ on: true }, { on: false, version: V }, { on: "true", version: V }, { on: true, version: V, contact: CONTACT_B }]) expect((await a.post(`${M}/turn`, bad)).status, JSON.stringify(bad)).toBe(400);
      // Words the member didn't have on their screen are never agreed to.
      expect(await a.post(`${M}/turn`, { on: true, version: "2020-01-01" })).toEqual({ status: 409, body: { error: "changed" } });
      expect(asked("POST turn")).toEqual([]);
      expect(await a.post(`${M}/turn`, { on: true, version: V })).toEqual({ status: 200, body: { takes: true } });
      expect(asked("POST turn")).toEqual([{ contact: CONTACT_A, on: true, version: V }]);
      const raw = await (await a.go(M)).text(), l = JSON.parse(raw) as List;
      expect(l.talks.map(({ talk: _t, person, ...t }) => ({ ...t, name: person.name }))).toEqual([{ name: "Bo E.", at: expect.any(String), last: "Hello Ann", mine: false, unread: true }]);
      expect(l.people.map((p) => p.name).sort()).toEqual(["Bo E.", "Cy E."]);
      expect(raw).not.toMatch(PRIVATE);
      // The words changed since: nothing shows until they have read the new ones.
      choicesOf(CONTACT_A).version = "2026-01-01";
      expect(await list(a)).toMatchObject({ takes: false, again: true, talks: [], people: [] });
      expect(await a.post(`${M}/turn`, { on: false })).toEqual({ status: 200, body: { takes: false } });
      const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.messages' ORDER BY id").all()).results;
      expect(log).toEqual([{ record_id: CONTACT_A, detail: `on (${V})` }, { record_id: CONTACT_A, detail: "off" }]);
    });

    it("someone still in a class writes to that class only, by the same rules", async () => {
      salesforce();
      for (const id of [CONTACT_A, CONTACT_B, CONTACT_C]) Object.assign(ff.people.get(id)!, { graduate: false, classId: id === CONTACT_C ? CLASS_B : CLASS_A });
      const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), c = await join(CONTACT_C, "cy@example.org", ef);
      expect(await list(a)).toEqual({ member: true, on: true, takes: false, again: false, talks: [], people: [], blocked: [] });
      expect((await feed(a)).messages).toBe(true);
      on(CONTACT_A, CONTACT_B, CONTACT_C);
      expect((await list(a)).people.map((p) => p.name)).toEqual(["Bo E."]);
      expect((await list(c)).people).toEqual([]);
      // Even a handle the app made for Ann doesn't reach someone in another class, either way.
      expect((await a.post(`${M}/send`, { person: await sealFor({ p: "fperson", c: CONTACT_A, i: CONTACT_C }), text: "Hi" })).status).toBe(404);
      expect((await c.post(`${M}/send`, { person: await sealFor({ p: "fperson", c: CONTACT_C, i: CONTACT_A }), text: "Hi" })).status).toBe(404);
      expect((await c.post(`${M}/block`, { person: await sealFor({ p: "fperson", c: CONTACT_C, i: CONTACT_A }), on: true })).status).toBe(404);
      expect(mf.messages).toEqual([]);
      // A classmate's post opens a message to them, with a handle that works for this reader alone.
      seed({ kind: "class", cohort: CLASS_A, author: CONTACT_B, text: "Bo in class" });
      const bo = (await feed(a)).spaces.find((s) => s.kind === "class")!.posts[0].person!;
      expect((await c.post(`${M}/send`, { person: bo, text: "Hi" })).status).toBe(404);
      expect((await a.post(`${M}/send`, { person: bo, text: "Hi Bo" })).status).toBe(200);
      expect((await list(b)).talks.map((t) => [t.person.name, t.last])).toEqual([["Ann E.", "Hi Bo"]]);
      expect((await list(c)).talks).toEqual([]);
      expect((await b.post(`${M}/block`, { person: (await list(b)).talks[0].person.ref, on: true })).status).toBe(200);
      expect((await list(a)).people).toEqual([]);
    });

    it("open to contact: only people who chose it are listed, anyone in the community can write to them, and nobody chooses for someone else", async () => {
      salesforce();
      Object.assign(ff.people.get(CONTACT_A)!, { graduate: false, classId: CLASS_A });
      Object.assign(ff.people.get(CONTACT_C)!, { graduate: false, classId: "a1OWK0000000CLASCC" });
      const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), c = await join(CONTACT_C, "cy@example.org", ef);
      type Contacts = { people: { ref: string; name: string; coach: boolean; help: string[] }[]; me: Record<string, unknown> };
      const contacts = async (who: Browser) => (await who.go(`${M}/contacts`)).json<Contacts>();
      expect((await a.go(`${M}/contacts?contact=${CONTACT_B}`)).status).toBe(400);
      // Nobody is listed by finishing, or by being named a coach. Being listed needs messages on.
      ff.coaches.add(CONTACT_C);
      expect((await contacts(a)).people).toEqual([]);
      expect(await b.post(`${M}/listed`, { on: true, help: [] })).toEqual({ status: 409, body: { error: "off" } });
      on(CONTACT_A, CONTACT_B, CONTACT_C);
      for (const bad of [{ on: true }, { on: true, help: ["made up"] }, { on: "true", help: [] }, { on: true, help: [], contact: CONTACT_C }, { on: true, help: [], person: CONTACT_C }]) expect((await b.post(`${M}/listed`, bad)).status, JSON.stringify(bad)).toBe(400);
      expect(await b.post(`${M}/listed`, { on: true, help: ["family", "class"] })).toMatchObject({ status: 200, body: { open: true } });
      expect((await c.post(`${M}/listed`, { on: true, help: [] })).status).toBe(200);
      // Someone still in a class who isn't a coach can't be on the list.
      expect((await a.post(`${M}/listed`, { on: true, help: [] })).status).toBe(404);
      expect(asked("POST listed").map((x) => x.contact)).toEqual([CONTACT_B, CONTACT_B, CONTACT_C, CONTACT_A]);
      const raw = await (await a.go(`${M}/contacts`)).text(), l = JSON.parse(raw) as Contacts;
      expect(raw).not.toMatch(PRIVATE);
      expect(l.people.map(({ ref: _r, ...x }) => x)).toEqual([{ name: "Bo E.", photo: null, coach: false, help: ["class", "family"] }, { name: "Cy E.", photo: expect.any(String), coach: true, help: [] }]);
      expect(l.me).toEqual({ may: false, open: false, coach: false, help: [], takes: true });
      // Ann is in another class than either: the list is what lets Ann write, with a handle that works for Ann alone.
      const bo = l.people[0].ref;
      expect((await c.post(`${M}/send`, { person: bo, text: "Hi" })).status).toBe(404);
      expect((await a.post(`${M}/send`, { person: bo, text: "Hi Bo" })).status).toBe(200);
      // Off again: Cy can't start with Bo, and Ann and Bo go on.
      expect((await b.post(`${M}/listed`, { on: false, help: [] })).status).toBe(200);
      expect((await contacts(a)).people.map((p) => p.name)).toEqual(["Cy E."]);
      expect((await c.post(`${M}/send`, { person: await sealFor({ p: "fperson", c: CONTACT_C, i: CONTACT_B }), text: "Hi" })).status).toBe(404);
      expect((await list(b)).talks.map((t) => t.person.name)).toEqual(["Ann E."]);
      const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.messages' AND detail LIKE '%contact%' ORDER BY id").all()).results;
      expect(log).toEqual([{ record_id: CONTACT_B, detail: "open to contact" }, { record_id: CONTACT_C, detail: "open to contact" }, { record_id: CONTACT_B, detail: "not open to contact" }]);
      ff.answerAs = CONTACT_B;
      expect((await a.go(`${M}/contacts`)).status).toBe(502);
      expect((await new Browser(ef).go(`${M}/contacts`)).status).toBe(401);
    });

    it("someone in no class who hasn't finished has no messages, and nobody reaches them with any handle", async () => {
      salesforce();
      Object.assign(ff.people.get(CONTACT_C)!, { graduate: false, classId: null });
      const a = await join(CONTACT_A, "ann@example.org", ef), c = await join(CONTACT_C, "cy@example.org", ef);
      on(CONTACT_A, CONTACT_B, CONTACT_C);
      expect(await list(c)).toEqual({ member: false, on: false, takes: false, again: false, talks: [], people: [], blocked: [] });
      expect((await list(a)).people.map((p) => p.name)).toEqual(["Bo E."]);
      expect((await a.post(`${M}/send`, { person: await sealFor({ p: "fperson", c: CONTACT_A, i: CONTACT_C }), text: "Hi" })).status).toBe(404);
      expect((await c.post(`${M}/send`, { person: await sealFor({ p: "fperson", c: CONTACT_C, i: CONTACT_B }), text: "Hi" })).status).toBe(404);
      expect(mf.messages).toEqual([]);
    });

    it("a conversation is between two people: nobody else's handle, or a bare Id, opens it", async () => {
      salesforce();
      const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), c = await join(CONTACT_C, "cy@example.org", ef);
      on(CONTACT_A, CONTACT_B, CONTACT_C);
      const t = talk(CONTACT_A, CONTACT_B, [[true, "Between Ann and Bo"], [false, "Only the two of us"]]);
      const l = await list(a), ref = l.talks[0].talk;
      const raw = await (await a.go(`${M}/open`, { method: "POST", body: { talk: ref } })).text(), th = JSON.parse(raw) as Thread;
      expect(th).toMatchObject({ person: { name: "Bo E." }, state: "ok", more: null });
      expect(th.messages.map((m) => [m.mine, m.text])).toEqual([[true, "Between Ann and Bo"], [false, "Only the two of us"]]);
      expect(raw).not.toMatch(PRIVATE);
      expect(asked("POST open")).toEqual([{ contact: CONTACT_A, talk: t.id, version: V }]);
      expect((await list(c)).talks).toEqual([]);
      const before = mf.calls.length, theirs = th.messages[1].ref, own = th.messages[0].ref;
      for (const forged of [ref, t.id, await sealFor({ p: "mtalk", c: CONTACT_A, i: t.id }), await sealFor({ p: "mtalk", c: CONTACT_C, i: t.id, x: now() - 1 }), await sealFor({ p: "fpost", c: CONTACT_C, i: t.id }), "x".repeat(40)]) {
        expect(await c.post(`${M}/open`, { talk: forged })).toEqual({ status: 404, body: { error: "not_found" } });
        expect(await c.post(`${M}/send`, { talk: forged, text: "Let me in" })).toEqual({ status: 404, body: { error: "not_found" } });
        expect(await c.post(`${M}/open`, { more: forged })).toEqual({ status: 404, body: { error: "not_found" } });
      }
      for (const forged of [theirs, own, mf.messages[0].id, await sealFor({ p: "mmsg", c: CONTACT_B, i: mf.messages[0].id })]) {
        expect(await c.post(`${M}/report`, { message: forged, reason: "other" })).toEqual({ status: 404, body: { error: "not_found" } });
        expect(await c.post(`${M}/remove`, { message: forged })).toEqual({ status: 404, body: { error: "not_found" } });
      }
      expect(mf.calls.length).toBe(before);
      // Even with a handle the app itself made for Cy, Salesforce answers only the two people in it.
      const cys = await sealFor({ p: "mtalk", c: CONTACT_C, i: t.id }), cysMsg = await sealFor({ p: "mmsg", c: CONTACT_C, i: mf.messages[1].id });
      expect((await c.post(`${M}/open`, { talk: cys })).status).toBe(404);
      expect((await c.post(`${M}/open`, { more: await sealFor({ p: "mmore", c: CONTACT_C, i: t.id, a: Date.now(), b: mf.messages[1].id }) })).status).toBe(404);
      expect((await c.post(`${M}/send`, { talk: cys, text: "Let me in" })).status).toBe(404);
      expect((await c.post(`${M}/report`, { message: cysMsg, reason: "other" })).status).toBe(404);
      expect((await c.post(`${M}/remove`, { message: cysMsg })).status).toBe(404);
      expect(mf.messages).toHaveLength(2);
      // The page takes no input, a body takes only its own fields, and an answer for someone else is refused.
      for (const k of ["contact", "talk", "person"]) expect((await a.go(`${M}?${k}=${CONTACT_B}`)).status, k).toBe(400);
      for (const bad of [{}, { talk: ref, contact: CONTACT_B }, { talk: ref, person: l.talks[0].person.ref }, { before: { at: 1, id: t.id } }]) expect((await a.post(`${M}/open`, bad)).status, JSON.stringify(bad)).toBe(400);
      for (const bad of [{ talk: ref }, { text: "Hi" }, { talk: ref, text: "Hi", from: CONTACT_B }, { to: CONTACT_B, text: "Hi" }]) expect((await a.post(`${M}/send`, bad)).status, JSON.stringify(bad)).toBe(400);
      for (const bad of [{ message: theirs }, { message: theirs, reason: "spam" }, { message: theirs, reason: "other", note: "x" }]) expect((await a.post(`${M}/report`, bad)).status, JSON.stringify(bad)).toBe(400);
      expect((await a.go(`${M}/send`, { method: "POST", body: { talk: ref, text: "Hi" }, write: false })).status).toBe(403);
      ff.answerAs = CONTACT_B;
      expect((await a.go(M)).status).toBe(502);
      expect((await a.post(`${M}/open`, { talk: ref })).status).toBe(502);
      ff.answerAs = null;
      expect((await new Browser(ef).go(M)).status).toBe(401);
      expect((await b.post(`${M}/open`, { talk: (await list(b)).talks[0].talk })).status).toBe(200);
      expect((await a.go(`${M}/${t.id}`)).status).toBe(404);
    });

    it("one message until the other answers, and the log never says to whom", async () => {
      salesforce();
      const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
      on(CONTACT_A, CONTACT_B);
      const bo = (await list(a)).people[0].ref;
      const r = await a.post(`${M}/send`, { person: bo, text: "  Hi Bo\r\n\r\n\r\n\r\nzz watch phrase\u0007 " });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ talk: expect.any(String), state: "wait", support: true, message: { ref: expect.any(String), mine: true, hidden: false, text: "Hi Bo\n\nzz watch phrase", at: expect.any(String), reported: false, workout: null } });
      expect(asked("POST send")).toEqual([{ contact: CONTACT_A, person: CONTACT_B, text: "Hi Bo\n\nzz watch phrase", version: V }]);
      expect(await a.post(`${M}/send`, { talk: r.body.talk, text: "Are you there?" })).toEqual({ status: 409, body: { error: "wait_reply" } });
      for (const text of ["", " \n ", 7, null, "x".repeat(1001)]) expect(await a.post(`${M}/send`, { talk: r.body.talk, text }), String(text).slice(0, 9)).toEqual({ status: 400, body: { error: "bad_text" } });
      // Bo sees no support note, no hint that a phrase matched, and answers.
      const bt = (await list(b)).talks[0];
      const seen = await b.post(`${M}/open`, { talk: bt.talk });
      expect(JSON.stringify(seen.body)).not.toMatch(/support|watched|phrases/);
      expect((await b.post(`${M}/send`, { talk: bt.talk, text: "Hello Ann" })).body.state).toBe("ok");
      expect((await a.post(`${M}/send`, { talk: r.body.talk, text: "Good to hear" })).status).toBe(200);
      const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.messages' ORDER BY id").all()).results;
      expect(log).toEqual([{ record_id: CONTACT_A, detail: "message" }, { record_id: CONTACT_B, detail: "message" }, { record_id: CONTACT_A, detail: "message" }]);
      expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Hi Bo|Hello Ann|Good to hear|a2[TM]WK/);
    });

    it("blocking hides both ways without saying so, and only the person who blocked can undo it", async () => {
      salesforce();
      const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
      on(CONTACT_A, CONTACT_B);
      talk(CONTACT_A, CONTACT_B, [[true, "Hi"], [false, "Go away"]]);
      ff.people.get(CONTACT_B)!.photo = "069WK0000000BOPAAA";
      seed({ kind: "graduates", author: CONTACT_B, text: "Bo's post" });
      const t = (await list(a)).talks[0], bos = (await list(b)).talks[0];
      expect(await a.post(`${M}/block`, { person: t.person.ref, on: true })).toEqual({ status: 200, body: { ok: true } });
      expect([...ff.blocks]).toEqual([`${CONTACT_A}>${CONTACT_B}`]);
      expect(await list(a)).toMatchObject({ talks: [], people: [], blocked: [{ name: "Bo E.", photo: expect.stringMatching(/^[A-Za-z0-9_-]{40,}$/) }] });
      expect(await list(b)).toMatchObject({ takes: true, talks: [], people: [], blocked: [] });
      expect((await feed(a)).spaces.find((s) => s.kind === "graduates")!.posts).toEqual([]);
      const said = await b.post(`${M}/send`, { talk: bos.talk, text: "Hello?" });
      expect([said.status, JSON.stringify(said.body)]).toEqual([404, '{"error":"not_found"}']);
      // Bo can't take Ann's block off: Bo's own request is about whom Bo blocked.
      expect((await b.post(`${M}/block`, { person: bos.person.ref, on: false })).status).toBe(200);
      expect([...ff.blocks]).toEqual([`${CONTACT_A}>${CONTACT_B}`]);
      for (const bad of [{ person: t.person.ref }, { person: t.person.ref, on: "true" }, { person: t.person.ref, on: true, contact: CONTACT_C }]) expect((await a.post(`${M}/block`, bad)).status, JSON.stringify(bad)).toBe(400);
      expect(await b.post(`${M}/block`, { person: t.person.ref, on: true })).toEqual({ status: 404, body: { error: "not_found" } });
      // Messages switched off by WCF: a block can still be made and undone.
      ff.settings.messages = false;
      expect((await a.post(`${M}/open`, { person: t.person.ref })).body).toEqual({ error: "closed" });
      expect((await a.post(`${M}/block`, { person: (await list(a)).blocked[0].ref, on: false })).status).toBe(200);
      expect(ff.blocks.size).toBe(0);
      const log = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.messages' AND record_id = ? ORDER BY id").bind(CONTACT_A).all()).results;
      expect(log).toEqual([{ detail: "block" }, { detail: "unblock" }]); // never whom
    });

    it("reports a message, takes back only their own, and reads older ones by their own page handle", async () => {
      salesforce();
      const a = await join(CONTACT_A, "ann@example.org", ef);
      on(CONTACT_A, CONTACT_B);
      talk(CONTACT_A, CONTACT_B, [[true, "One"], [false, "Two"], [false, "Three"], [true, "Four"]]);
      mf.page = 2;
      const t = (await list(a)).talks[0].talk;
      const first = (await a.post(`${M}/open`, { talk: t })).body as unknown as Thread;
      expect(first.messages.map((m) => m.text)).toEqual(["Three", "Four"]);
      const older = (await a.post(`${M}/open`, { more: first.more })).body as unknown as Thread;
      expect([older.messages.map((m) => m.text), older.more]).toEqual([["One", "Two"], null]);
      const three = first.messages[0].ref, four = first.messages[1].ref;
      expect(await a.post(`${M}/report`, { message: three, reason: "unkind" })).toEqual({ status: 200, body: { ok: true } });
      expect(asked("POST report")).toEqual([{ contact: CONTACT_A, message: mf.messages[2].id, reason: "unkind" }]);
      expect(await a.post(`${M}/report`, { message: four, reason: "other" })).toEqual({ status: 409, body: { error: "own_post" } });
      expect(await a.post(`${M}/remove`, { message: three })).toEqual({ status: 404, body: { error: "not_found" } });
      expect(await a.post(`${M}/remove`, { message: four })).toEqual({ status: 200, body: { ok: true } });
      const now2 = (await a.post(`${M}/open`, { talk: t })).body as unknown as Thread;
      expect(now2.messages.map((m) => [m.text, m.reported])).toEqual([["Two", false], ["Three", true]]);
      // One WCF took down shows only to its writer, and says only that.
      mf.messages[0].status = "hidden";
      mf.messages[1].status = "hidden";
      mf.page = 50;
      const last = (await a.post(`${M}/open`, { talk: t })).body as unknown as Thread;
      expect(last.messages.map((m) => [m.text, m.hidden])).toEqual([["One", true], ["Three", false]]);
      const log = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.messages' ORDER BY id").all()).results;
      expect(log).toEqual([{ detail: "report" }, { detail: "take back" }]); // never the reason or whose message
    });

    it("is off with the community, and slows a flood down", async () => {
      const seen = salesforce();
      const off = await join(CONTACT_A, "ann@example.org");
      expect([(await off.go(M)).status, await (await off.go(M)).json()]).toEqual([503, { error: "not_connected" }]);
      for (const path of ["turn", "open", "send", "report", "remove", "block"]) expect((await off.post(`${M}/${path}`, {})).status, path).toBe(503);
      expect(seen.filter((s) => s.url.includes("wcfmembermessages"))).toEqual([]);
      const b = await join(CONTACT_B, "bo@example.org", ef);
      on(CONTACT_A, CONTACT_B);
      talk(CONTACT_A, CONTACT_B, [[true, "Hi"], [false, "Hello"]]);
      const t = (await list(b)).talks[0].talk;
      let last = 200;
      for (let i = 0; i < 81 && last === 200; i++) last = (await b.go(`${M}/send`, { method: "POST", body: { talk: t, text: `Line ${i}` } })).status;
      expect([last, mf.messages.length]).toEqual([429, 82]);
      // Salesforce's own daily cap reads the same.
      mf.refuse = "slow_down";
      expect((await b.go(`${M}/block`, { method: "POST", body: { person: (await list(b)).talks[0].person.ref, on: true } })).status).toBe(429);
    });
  });
});

describe("the donor pages: published totals, and nothing about anyone else's gifts", () => {
  beforeEach(() => {
    resetDonor();
    df.gave = { [CONTACT_A]: { [DOG]: 25, [OLD]: 10 }, [CONTACT_B]: {} };
  });
  type Shown = { ref: string; kind: string; caption: string; on: string | null };
  type Listings = { monthly: unknown[]; listings: { media: Shown[]; ref: string; code: string; state: string; mine: number; give: string | null; dog: { stage: string | null } | null }[] };

  it("shows the published figures, re-shaped, asked for with the session's Contact", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const r = await a.go("/api/member/impact");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const d = await r.json();
    expect(d).toEqual({ reports: [{
      period: "2025", starts: "2025-01-01", ends: "2025-12-31", source: "Made-up return", link: "https://example.org/return",
      parts: [
        { part: "Programs", amount: 70.5, text: "Dogs\nand classes", lines: [{ label: "Vet bills", amount: 40.25 }] },
        { part: "Administration", amount: 9.5, text: null, lines: [] },
        { part: "Fundraising", amount: 20, text: null, lines: [] },
      ],
    }] });
    expect(df.calls).toEqual([{ path: "funds", query: { contact: CONTACT_A }, method: "GET" }]);
    expect(seen.filter((s) => s.url.includes(DONOR_PATH)).every((s) => s.auth?.startsWith("Bearer svc-"))).toBe(true);
    // Half a picture of the money is worse than none: a year that can't be read stops the page.
    df.reports = [sfReport(), sfReport({ parts: [] })];
    expect((await a.go("/api/member/impact")).status).toBe(502);
    df.reports = [];
    expect(await (await a.go("/api/member/impact")).json()).toEqual({ reports: [] });
  });

  it("each donor sees their own gifts only; one that closed shows only to someone who gave", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const la = await (await a.go("/api/member/sponsor")).json<Listings>(), lb = await (await b.go("/api/member/sponsor")).json<Listings>();
    expect(la.listings.map((l) => [l.code, l.state, l.mine])).toEqual([["SP-0001", "open", 25], ["SP-0002", "funded", 0], ["SP-0003", "closed", 10]]);
    expect(lb.listings.map((l) => [l.code, l.state, l.mine])).toEqual([["SP-0001", "open", 0], ["SP-0002", "funded", 0]]);
    expect(Object.keys(la.listings[0]).sort()).toEqual(["code", "dog", "ends", "event", "fallback", "give", "goal", "kind", "media", "mine", "news", "newsOn", "photo", "purpose", "raised", "ref", "state", "story", "title"]);
    expect(la.listings[0].dog).toEqual({ sex: "Female", breed: "German Shepherd", born: "2025-10-01", stage: "In Training" });
    // Why one closed is never said, and neither is where a dog went.
    expect(la.listings[2].dog?.stage).toBeNull();
    expect(JSON.stringify([la, lb])).not.toMatch(/Bo Example|K9-LEAK|matched|stopped|donor|signUps|Pat Staff|a0[SD]WK/);
    expect(df.calls.map((c) => c.query)).toEqual([{ contact: CONTACT_A }, { contact: CONTACT_B }]);
  });

  it("the way to give is WCF's own form with the listing's code, and nothing about the donor", async () => {
    salesforce();
    const on = { ...e, SPONSOR_FORM_DOG: "https://warriorschoice.tfaforms.net/f/dogs?tfa_1=", SPONSOR_FORM_OTHER: "https://evil.example.org/f?tfa_1=" };
    const a = await join(CONTACT_A, "ann@example.org"), x = await join(CONTACT_B, "bo@example.org", on);
    // Until WCF's form can take it there is no link, so the page offers an email instead.
    expect((await (await a.go("/api/member/sponsor")).json<Listings>()).listings.map((l) => l.give)).toEqual([null, null, null]);
    expect((await (await x.go("/api/member/sponsor")).json<Listings>()).listings.map((l) => l.give)).toEqual(["https://warriorschoice.tfaforms.net/f/dogs?tfa_1=SP-0001", null]);
  });

  it("a photo opens only by a ref made for this donor, with what the camera hid taken out", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const la = await (await a.go("/api/member/sponsor")).json<Listings>();
    const [dog, , old] = la.listings.map((l) => l.ref);
    df.calls = [];
    const r = await a.go(`/api/member/sponsor/photo/${dog}`);
    expect([r.status, r.headers.get("Content-Type"), r.headers.get("Cache-Control")]).toEqual([200, "image/jpeg", "no-store"]);
    expect(new TextDecoder().decode(await r.arrayBuffer())).not.toContain("GPS leak");
    expect((await a.go(`/api/member/sponsor/photo/${old}`)).status).toBe(200);
    expect(df.calls.map((c) => c.query)).toEqual([{ contact: CONTACT_A, listing: DOG }, { contact: CONTACT_A, listing: OLD }]);
    df.calls = [];
    // Someone else's ref, a Salesforce id, a ref made for something else, an old one: nothing is asked.
    const other = await seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "photo", c: CONTACT_B, i: DOG, x: now() + 60 }));
    const late = await seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "sponsor", c: CONTACT_B, i: DOG, x: now() - 1 }));
    for (const ref of [dog, old, DOG, "SP-0001", other, late]) expect((await b.go(`/api/member/sponsor/photo/${ref}`)).status, ref).toBe(404);
    expect(df.calls).toEqual([]);
    // Salesforce still has the last word on what this donor may see.
    const mineOnly = await seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "sponsor", c: CONTACT_B, i: OLD, x: now() + 60 }));
    expect((await b.go(`/api/member/sponsor/photo/${mineOnly}`)).status).toBe(404);
    expect(df.calls).toHaveLength(1);
  });

  it("a monthly gift shows only to the person who gives it", async () => {
    salesforce();
    df.monthly = { [CONTACT_A]: [{ amount: 25, since: "2026-07-17", last: "2026-12-17", given: 150, code: "SP-0001", subscription: "sub_leak", donor: "Ann" }, { amount: 40, since: "2026-10-01", last: "2026-12-01", given: 120, code: "<b>" }, { amount: "x" }] };
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    expect((await (await a.go("/api/member/sponsor")).json<Listings>()).monthly).toEqual([
      { amount: 25, since: "2026-07-17", last: "2026-12-17", given: 150, code: "SP-0001" }, { amount: 40, since: "2026-10-01", last: "2026-12-01", given: 120, code: null },
    ]);
    expect((await (await b.go("/api/member/sponsor")).json<Listings>()).monthly).toEqual([]);
  });

  it("photos and videos open only by a ref made for this donor, and never say where a video is kept", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const la = await (await a.go("/api/member/sponsor")).json<Listings>();
    const [clip, shot] = la.listings[0].media, old = la.listings[2].media[0];
    expect(la.listings[0].media.map(({ ref: _, ...m }) => m)).toEqual([{ kind: "video", caption: "Out for a walk", on: "2026-12-20" }, { kind: "photo", caption: "Out for a walk", on: "2026-12-20" }]);
    expect(JSON.stringify(la)).not.toMatch(/sponsor\/0123|handler\/|Pat Staff|a0MWK/);
    await e.MEDIA!.put(CLIP_KEY, new TextEncoder().encode("....ftypisom....."));
    const r = await a.go(`/api/member/sponsor/media/${shot.ref}/photo`);
    expect([r.status, r.headers.get("Content-Type")]).toEqual([200, "image/jpeg"]);
    expect(new TextDecoder().decode(await r.arrayBuffer())).not.toContain("GPS leak");
    const play = await a.go(`/api/member/sponsor/media/${clip.ref}/video`, { headers: { Range: "bytes=4-11" } });
    expect([play.status, await play.text()]).toEqual([206, "ftypisom"]);
    expect((await a.go(`/api/member/sponsor/media/${old.ref}/photo`)).status).toBe(200);
    // A photo has no video behind it.
    expect((await a.go(`/api/member/sponsor/media/${shot.ref}/video`)).status).toBe(404);
    df.calls = [];
    const mine = (over: Record<string, unknown>) => seal(e.TOKEN_ENC_KEY, JSON.stringify({ p: "sponsor-media", c: CONTACT_B, i: CLIP, k: CLIP_KEY, t: "video/mp4", x: now() + 60, ...over }));
    const bad = [clip.ref, shot.ref, old.ref, la.listings[0].ref, SHOT, CLIP_KEY, await mine({ c: CONTACT_A }), await mine({ p: "sponsor" }), await mine({ x: now() - 1 })];
    for (const ref of bad) for (const what of ["photo", "video"]) expect((await b.go(`/api/member/sponsor/media/${encodeURIComponent(ref)}/${what}`)).status, `${ref} ${what}`).toBe(404);
    expect((await b.go(`/api/member/sponsor/media/${await mine({ k: "handler/0123abcd-0123-4abc-8def-0123456789ab" })}/video`)).status).toBe(404);
    expect((await a.go(`/api/member/sponsor/media/${clip.ref}/video?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await new Browser(e).go(`/api/member/sponsor/media/${clip.ref}/video`)).status).toBe(401);
    expect(df.calls).toEqual([]);
    // Salesforce still has the last word on a photo of one that closed.
    expect((await b.go(`/api/member/sponsor/media/${await mine({ i: OLD_SHOT })}/photo`)).status).toBe(404);
    expect(df.calls).toHaveLength(1);
  });

  it("takes no input, and shows nothing when Salesforce answers for someone else", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const ref = (await (await a.go("/api/member/sponsor")).json<Listings>()).listings[0].ref;
    df.calls = [];
    const shot = (await (await a.go("/api/member/sponsor")).json<Listings>()).listings[0].media[1].ref;
    df.calls = [];
    const paths = ["/api/member/impact", "/api/member/sponsor", `/api/member/sponsor/photo/${ref}`, `/api/member/sponsor/media/${shot}/photo`];
    for (const p of paths) {
      for (const k of ["contact", "contactId", "id", "listing"]) expect((await a.go(`${p}?${k}=${CONTACT_B}`)).status, `${p} ${k}`).toBe(400);
      expect([404, 405], p).toContain((await a.go(p, { method: "POST", body: { contact: CONTACT_B, listing: TABLE } })).status);
      expect((await a.go(`${p}/${CONTACT_B}`)).status, p).toBe(404);
    }
    expect(df.calls).toEqual([]);
    df.answerAs = CONTACT_B;
    for (const p of paths) {
      const r = await a.go(p);
      expect([p, r.status, await r.json()]).toEqual([p, 502, { error: "salesforce_unavailable" }]);
    }
    df.answerAs = null;
    const ck = await staff();
    for (const p of paths) {
      expect((await new Browser(e).go(p)).status, p).toBe(401);
      expect((await call(e, `${APP}${p}`, { cookie: ck })).status, p).toBe(401);
    }
  });
});

describe("my giving: a member sees their own gifts and nobody else's", () => {
  const asked = (seen: { url: string }[]) => seen.filter((x) => x.url.includes("/wcfmember/v1/giving/")).map((x) => new URL(x.url).search);

  it("each member gets their own, re-shaped, and the PDF is theirs too", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org");
    const ra = await a.go("/api/member/giving");
    expect(ra.headers.get("cache-control")).toContain("no-store");
    const text = await ra.text();
    expect(JSON.parse(text)).toEqual({
      name: "Ann", address: ["1 Ann St", "Jupiter, FL 33458"], today: todayEt(),
      gifts: [{ on: "2026-03-05", kind: "Gift", amount: 41, refunded: 0, part: false, value: 0, goods: false, description: null }],
    });
    expect(text).not.toMatch(/leak|Someone|9999|006WK|Bo/i);
    expect(await (await b.go("/api/member/giving")).json()).toMatchObject({ name: "Bo", gifts: [{ amount: 73 }] });
    const pdf = await a.go("/api/member/giving/2026.pdf");
    expect([pdf.status, pdf.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(pdf.headers.get("cache-control")).toContain("no-store");
    const { words } = pdfWords(new Uint8Array(await pdf.arrayBuffer()));
    expect(words).toContain("$41.00");
    expect(words).not.toMatch(/\$73\.00|1 Bo St|leak/);
    expect(asked(seen)).toEqual([`?contact=${CONTACT_A}`, `?contact=${CONTACT_B}`, `?contact=${CONTACT_A}`]);
  });

  it("refuses every way of naming someone else's gifts", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const p of ["/api/member/giving", "/api/member/giving/2026.pdf"])
      for (const k of ["contact", "contactId", "id", "donor", "year"]) expect([p, k, (await a.go(`${p}?${k}=${CONTACT_B}`)).status]).toEqual([p, k, 400]);
    for (const p of [CONTACT_B, "mine", `${CONTACT_B}.pdf`, "2026.csv", "1999.pdf"]) expect([p, (await a.go(`/api/member/giving/${p}`)).status]).toEqual([p, 400]);
    for (const p of [`/api/member/giving/${CONTACT_B}/2026.pdf`, `/api/member/giving/2026.pdf/${CONTACT_B}`]) expect([p, (await a.go(p)).status]).toEqual([p, 404]);
    for (const p of ["/api/member/giving", "/api/member/giving/2026.pdf"]) expect((await a.go(p, { method: "POST", body: { contactId: CONTACT_B } })).status).toBe(404);
    expect(asked(seen)).toEqual([]);
    // A header can't name anyone either: it is still their own.
    expect(await (await a.go("/api/member/giving", { headers: { "X-Contact-Id": CONTACT_B } })).json()).toMatchObject({ name: "Ann" });
    // The staff pages for donors are not open to a member.
    for (const p of [`donor/${CONTACT_B}`, `donor/${CONTACT_A}/2026.pdf`, "donors?year=2026", "thanks", "rules"]) expect([p, (await a.go(`/api/giving/${p}`)).status]).toEqual([p, 401]);
    expect(asked(seen)).toEqual([`?contact=${CONTACT_A}`]);
  });

  it("shows nothing when Salesforce answers for someone else or not at all, and only to a signed-in member", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    for (const wrong of [givingRecord(CONTACT_B, "Bo", 73), { name: "Bo", gifts: [] }, undefined]) {
      giving[CONTACT_A] = wrong;
      for (const p of ["/api/member/giving", "/api/member/giving/2026.pdf"]) {
        const r = await a.go(p);
        expect([p, r.status]).toEqual([p, 502]);
        expect(await r.text()).not.toMatch(/Bo|73/);
      }
    }
    giving[CONTACT_A] = givingRecord(CONTACT_A, "Ann", 41);
    expect((await a.go("/api/member/giving/2020.pdf")).status).toBe(404); // nothing that year
    const cookie = await staff();
    for (const p of ["/api/member/giving", "/api/member/giving/2026.pdf"]) {
      expect((await new Browser(e).go(p)).status).toBe(401);
      expect((await call(e, `${APP}${p}`, { cookie })).status).toBe(401);
      expect((await call(e, `${APP}${p}`, { cookie: cookie.replace("wcf_session", "wcf_member") })).status).toBe(401);
    }
  });
});

describe("Their table at an event: their own seat and card, and only the people who chose to share", () => {
  const cardOf = (event: string, over: Record<string, unknown> = {}) => ({ event, headline: "Owner, Sample Knives", bio: "I make knives.", share: true, ...over });
  type Tables = { tables: { ref: string; people: { name: string; photo: string | null }[] }[] };
  const tables = async (b: Browser) => (await (await b.go("/api/member/table")).json<Tables>()).tables;
  beforeEach(() => { cards = {}; atTable = new Set([CONTACT_A, CONTACT_B]); });

  it("shows where they sit, and someone else's card and photo only while that person shares them", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), s = await join(CONTACT_S, "sam@example.org");
    const [{ ref, ...mine }, ...rest] = await tables(a);
    expect(rest).toEqual([]);
    expect(mine).toEqual({ name: "Benefit Dinner", start: "2027-01-09", time: "6 PM", place: "Sample Hall", table: "Table 1", seat: 4, headline: null, bio: null, sharing: "asked", people: [] });
    expect(await tables(s), "no table").toEqual([]);
    expect((await b.post("/api/member/table/card", cardOf((await tables(b))[0].ref))).status).toBe(200);
    const raw = await (await a.go("/api/member/table")).text(), mate = (JSON.parse(raw) as Tables).tables[0].people[0];
    expect(mate).toEqual({ name: "Bo E.", headline: "Owner, Sample Knives", bio: "I make knives.", photo: expect.any(String) });
    expect(raw).not.toMatch(/leak|003WK|701WK|069WK|guests/i);
    const pic = await a.go(`/api/member/table/photo/${mate.photo!}`);
    expect([pic.status, pic.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    // The photo's ref is Ann's alone, and stops working once Bo takes the yes back.
    expect((await s.go(`/api/member/table/photo/${mate.photo!}`)).status).toBe(404);
    expect((await a.go(`/api/member/table/photo/${ref}`)).status, "a table's ref is not a photo's").toBe(404);
    expect((await a.go(`/api/member/table/photo/${TABLE_PHOTO}`)).status).toBe(404);
    expect((await b.post("/api/member/table/card", cardOf((await tables(b))[0].ref, { share: false }))).body.table).toMatchObject({ sharing: "private" });
    expect((await tables(a))[0].people).toEqual([]);
    expect((await a.go(`/api/member/table/photo/${mate.photo!}`)).status).toBe(404);
    expect(seen.filter((x) => x.url.includes(`${TABLES}/tables`)).map((x) => new URL(x.url).searchParams.get("contact"))).toEqual([CONTACT_A, CONTACT_S, CONTACT_B, CONTACT_A, CONTACT_B, CONTACT_A]);
    const log = (await env.DB.prepare("SELECT record_id, detail FROM audit_log WHERE action = 'member.table_card' ORDER BY id").all()).results;
    expect(log).toEqual([{ record_id: CONTACT_B, detail: "shared with the table" }, { record_id: CONTACT_B, detail: "kept private" }]);
  });

  it("saves only their own card, with their own ref, and refuses anything else", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), ref = (await tables(a))[0].ref, card = "/api/member/table/card";
    const sealed = (c: string, i: string, x = now() + 600, p = "table") => seal(e.TOKEN_ENC_KEY, JSON.stringify({ p, c, i, x }));
    for (const [who, event] of [[b, ref], [a, EV2], [a, await sealed(CONTACT_B, EV2)], [a, await sealed(CONTACT_A, EV2, now() - 1)], [a, await sealed(CONTACT_A, EV2, now() + 600, "event")]] as const)
      expect((await who.go(card, { method: "POST", body: cardOf(event) })).status).toBe(404);
    for (const bad of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { share: "yes" }, { share: undefined }, { headline: null }, { headline: "x".repeat(81) }, { bio: "x".repeat(601) }, { table: "Table 2" }, { seat: 1 }])
      expect((await a.go(card, { method: "POST", body: cardOf(ref, bad) })).status, JSON.stringify(bad)).toBe(400);
    expect((await a.go(`${card}?contact=${CONTACT_B}`, { method: "POST", body: cardOf(ref) })).status).toBe(400);
    expect((await a.go(card, { method: "POST", body: cardOf(ref), write: false })).status).toBe(403);
    for (const [path, method] of [["", "GET"], ["/card", "POST"], [`/photo/${ref}`, "GET"]] as const) expect((await new Browser(e).go(`/api/member/table${path}`, method === "POST" ? { method, body: cardOf(ref) } : {})).status, path).toBe(401);
    expect(seen.some((x) => x.url.includes(`${TABLES}/card`))).toBe(false);
    expect(cards).toEqual({});
    // The photo is part of the card. A page left open from when it had a yes of its own is refused: its "no photo" could no longer be kept.
    for (const photo of [false, true]) expect((await a.go(card, { method: "POST", body: cardOf(ref, { photo }) })).status).toBe(400);
    expect(cards).toEqual({});
    expect((await a.post(card, cardOf(ref, { share: false }))).status).toBe(200);
    expect(cards).toEqual({ [CONTACT_A]: { headline: "Owner, Sample Knives", bio: "I make knives.", share: false } });
    // An answer for someone else, or about another event, is refused.
    for (const bad of [{ contactId: CONTACT_B, tables: [] }, { tables: [] }]) {
      vi.restoreAllMocks();
      outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json(bad)));
      expect((await a.go("/api/member/table")).status, JSON.stringify(bad)).toBe(502);
    }
    vi.restoreAllMocks();
    outside((u) => (u.pathname === "/services/oauth2/token" ? json({ access_token: "svc-x" }) : json({ contactId: CONTACT_A, table: { event: EV1, name: "Pantry Day", table: "Table 1", sharing: "share" } })));
    expect((await a.go(card, { method: "POST", body: cardOf(ref) })).status).toBe(502);
  });
});

describe("workouts members build: their own only, until they share one", () => {
  const ew: Env = { ...e, MEMBER_FITNESS: "1", MEMBER_COMMUNITY: "1" };
  const W = "/api/member/workouts", F = "/api/member/forum", M = "/api/member/messages";
  // Worked out again for each test: this file can start before midnight Eastern and finish after it.
  let today = "";
  beforeEach(() => { today = todayEt(); });
  const PLAN = "Goblet squat | 3 | 10 | 1 min | Slow\nPlank | 3 | 30 sec |  | ", ROWS = [{ exercise: "Goblet squat", sets: 3, reps: "10", rest: "1 min", note: "Slow" }, { exercise: "Plank", sets: 3, reps: "30 sec", rest: null, note: null }];
  type Page = { workouts: { ref: string; title: string; rows: unknown[] }[]; lifts: Record<string, unknown>[] };
  const page = async (b: Browser) => (await b.go(W)).json<Page>();
  const sets = (w: string) => ({ workout: w, slot: 1, exercise: "Goblet squat", date: today, sets: [{ reps: 10, pounds: 777 }] });
  const both = async () => {
    salesforce();
    return [await join(CONTACT_A, "ann@example.org", ew), await join(CONTACT_B, "bo@example.org", ew)] as const;
  };

  beforeEach(() => {
    resetWorkouts();
    for (const [c, first] of [[CONTACT_A, "Ann"], [CONTACT_B, "Bo"]] as const) {
      part[c] = { ...part[c], program: true };
      ff.people.set(c, { first, last: "Example", classId: CLASS_A, graduate: true, photo: null });
      const w = workout(c, `${first} day`, PLAN);
      wf.lifts.push({ member: c, workout: w.id, slot: 1, exercise: "Goblet squat", date: today, sets: c === CONTACT_A ? "10x111" : "10x222", memberName: "Leak Name" });
    }
  });

  it("isn't in the app unless Fitness is switched on, and then a volunteer or donor has it too", async () => {
    salesforce();
    const off = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org", ew);
    expect((await off.go(W)).status).toBe(503);
    for (const p of ["save", "remove", "lift"]) expect((await off.post(`${W}/${p}`, {})).status, p).toBe(503);
    expect((await new Browser(ew).go(W)).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    expect(wf.calls).toEqual([]);
    expect((await b.go(W)).status).toBe(200);
    expect((await b.post(`${W}/save`, { workout: null, title: "Mine", rows: ROWS })).status).toBe(200);
    expect(wf.calls.length).toBeGreaterThan(0);
    expect(wf.calls.every((x) => x.contact === CONTACT_B)).toBe(true);
  });

  it("shows only their own, with no Id and nothing about who else has a copy", async () => {
    const [a] = await both(), p = await page(a), raw = unsealed(p);
    expect(p.workouts).toEqual([{ ref: expect.any(String), title: "Ann day", rows: ROWS }]);
    expect(p.lifts).toEqual([{ workout: p.workouts[0].ref, slot: 1, exercise: "Goblet squat", date: today, sets: [{ reps: 10, pounds: 111 }] }]);
    expect(raw).not.toMatch(/a6WWK|003WK|Leak|sharedWith|Bo day|222/);
    // Two records merged into one can hold one name twice: each still has an address of its own.
    workout(CONTACT_A, "Ann Day!", PLAN);
    expect((await page(a)).workouts.map((w) => w.title)).toEqual(["Ann day", "Ann Day! (2)"]);
    wf.answerAs = CONTACT_B;
    expect((await a.go(W)).status).toBe(502);
    expect((await a.post(`${W}/save`, { workout: null, title: "Mine", rows: ROWS })).status).toBe(502);
  });

  it("refuses someone else's workout, a made-up record, and anything that names a record or a person", async () => {
    const [a, b] = await both(), mine = (await page(a)).workouts[0].ref, theirs = (await page(b)).workouts[0].ref;
    wf.calls = [];
    for (const w of [theirs, wf.rows[1].id, wf.rows[0].id, 7]) {
      expect((await a.post(`${W}/save`, { workout: w, title: "Mine now", rows: ROWS })).status).toBe(404);
      expect((await a.post(`${W}/remove`, { workout: w })).status).toBe(404);
      expect((await a.post(`${W}/lift`, sets(w as string))).status).toBe(404);
    }
    for (const extra of [{ contact: CONTACT_B }, { member: CONTACT_B }, { id: wf.rows[1].id }]) {
      expect((await a.post(`${W}/save`, { workout: null, title: "Mine", rows: ROWS, ...extra })).status).toBe(400);
      expect((await a.post(`${W}/save`, { workout: null, title: "Mine", rows: [{ ...ROWS[0], ...extra }] })).status).toBe(400);
      expect((await a.post(`${W}/remove`, { workout: mine, ...extra })).status).toBe(400);
      expect((await a.post(`${W}/lift`, { ...sets(mine), ...extra })).status).toBe(400);
    }
    for (const bad of [{ slot: 0 }, { slot: 16 }, { exercise: "" }, { date: "2020-01-01" }, { date: "x" }, { sets: null }, { sets: [{ reps: 0, pounds: 5 }] }]) expect((await a.post(`${W}/lift`, { ...sets(mine), ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await a.go(`${W}?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`${W}/save`, { method: "POST", body: { workout: null, title: "Mine", rows: ROWS }, write: false })).status).toBe(403);
    expect(wf.calls).toEqual([]);
    const saved = await a.post(`${W}/save`, { workout: mine, title: "Garage", rows: ROWS });
    expect([saved.status, saved.body]).toEqual([200, { workout: { ref: expect.any(String), title: "Garage", rows: ROWS } }]);
    expect((await a.post(`${W}/lift`, sets((saved.body.workout as { ref: string }).ref))).status).toBe(200);
    wf.refuse = "same_name";
    expect(await a.post(`${W}/save`, { workout: null, title: "Garage", rows: ROWS })).toEqual({ status: 409, body: { error: "same_name" } });
    wf.refuse = null;
    expect((await a.post(`${W}/remove`, { workout: mine })).status).toBe(200);
    expect(wf.calls.map((c) => [c.route, c.contact])).toEqual([["save", CONTACT_A], ["lift", CONTACT_A], ["save", CONTACT_A], ["remove", CONTACT_A]]);
    expect(wf.calls[1].body).toEqual({ contact: CONTACT_A, workout: wf.calls[0].body.workout, slot: 1, exercise: "Goblet squat", date: today, sets: "10x777" });
    expect(wf.rows.map((r) => r.title)).toEqual(["Bo day"]);
    const log = JSON.stringify((await env.DB.prepare("SELECT actor_name, action, record_id, outcome, detail FROM audit_log").all()).results);
    expect(log).toContain("own workout changed");
    expect(log).not.toMatch(/Garage|squat|777|a6WWK/i);
  });

  it("shares only the writer's own, as a copy of the plan, on one post or one message", async () => {
    const [a, b] = await both(), mine = (await page(a)).workouts[0].ref, theirs = (await page(b)).workouts[0].ref;
    const spaces = async (x: Browser) => (await (await x.go(F)).json<{ spaces: { ref: string; posts: { workout: unknown; text: string }[] }[] }>()).spaces;
    const space = (await spaces(a))[0].ref;
    for (const w of [theirs, wf.rows[1].id, 7]) expect((await a.post(`${F}/post`, { space, title: "A subject", text: "Try this", workout: w })).status).toBe(404);
    expect((await a.post(`${F}/post`, { space, title: "A subject", text: "Try this", workout: mine, plan: PLAN })).status).toBe(400);
    expect(ff.posts).toEqual([]);
    const r = await a.post(`${F}/post`, { space, title: "A subject", text: "Try this", workout: mine });
    expect(r.status).toBe(200);
    expect(r.body.post).toMatchObject({ workout: { title: "Ann day", rows: ROWS } });
    wf.rows[0].title = "Changed later";
    const seen = (await spaces(b))[0].posts[0];
    expect(seen.workout).toEqual({ title: "Ann day", rows: ROWS });
    expect(unsealed(seen)).not.toMatch(/a6WWK|111|pounds/); // the plan, never what Ann lifted
    // Bo keeps a copy: it is Bo's, saved the way any workout is.
    expect((await b.post(`${W}/save`, { workout: null, ...(seen.workout as object) })).status).toBe(200);
    expect(wf.rows.at(-1)).toMatchObject({ member: CONTACT_B, title: "Ann day" });
    // The same on a private message.
    for (const c of [CONTACT_A, CONTACT_B]) Object.assign(choicesOf(c), { on: true, version: MESSAGE_TERMS.version });
    const bo = (await (await a.go(M)).json<{ people: { ref: string }[] }>()).people[0].ref;
    for (const w of [theirs, wf.rows[1].id]) expect((await a.post(`${M}/send`, { person: bo, text: "Try this", workout: w })).status).toBe(404);
    expect(mf.messages).toEqual([]);
    expect((await a.post(`${M}/send`, { person: bo, text: "Try this", workout: mine })).body.message).toMatchObject({ workout: { title: "Changed later", rows: ROWS } });
    const talk = (await (await b.go(M)).json<{ talks: { talk: string }[] }>()).talks[0].talk;
    expect((await b.post(`${M}/open`, { talk })).body.messages).toMatchObject([{ text: "Try this", workout: { title: "Changed later" } }]);
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/Ann day|Changed later|squat|Try this/i);
  });
});

describe("the class on Zoom inside the app: only a member's own registration, on the day", () => {
  const ez: Env = { ...e, ZOOM_IN_APP: "1", ZOOM_SDK_KEY: "made-up-key", ZOOM_SDK_SECRET: "made-up-secret" };
  const R = "/api/member/class-call";
  const tonight = (id: string, tk: string, name: string, over: Record<string, unknown> = {}) => {
    const r = classRecord(id, tk);
    return { ...r, cohort: { ...r.cohort, sessions: [{ week: 1, date: todayEt() }], joinUrl: `https://us06web.zoom.us/w/93000000000?tk=${tk}`, zoomName: name, zoomEmail: `${tk.toLowerCase()}@example.org`, ...over } };
  };
  beforeEach(() => {
    part[CONTACT_A] = { ...part[CONTACT_A], program: true };
    part[CONTACT_B] = { ...part[CONTACT_B], program: true };
    classes[CONTACT_A] = tonight(CONTACT_A, "ANN", "Ann E.");
    classes[CONTACT_B] = tonight(CONTACT_B, "BO", "Bo E.");
  });

  it("isn't there unless it is switched on, needs a sign-in, and stays away from volunteers and donors", async () => {
    salesforce();
    expect((await (await join(CONTACT_A, "ann@example.org", { ...e, ZOOM_IN_APP: "0" })).go(R)).status).toBe(503);
    expect((await new Browser(ez).go(R)).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    expect((await (await join(CONTACT_B, "bo@example.org", ez)).go(R)).status).toBe(404);
  });

  it("gives each member their own registration as someone in the class, whoever they ask for", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ez), b = await join(CONTACT_B, "bo@example.org", ez);
    const room = await (await a.go(R, { headers: { "X-Contact-Id": CONTACT_B } })).json<Record<string, string>>();
    expect(room).toEqual({ key: "made-up-key", signature: expect.any(String), meeting: "93000000000", pass: "", name: "Ann E.", email: "ann@example.org", tk: "ANN", zak: "" });
    expect(JSON.parse(atob(room.signature.split(".")[1]))).toMatchObject({ mn: "93000000000", role: 0 });
    expect(await (await b.go(R)).json()).toMatchObject({ name: "Bo E.", tk: "BO" });
    for (const q of ["contact", "contactId", "meeting", "role"]) expect((await a.go(`${R}?${q}=${CONTACT_B}`)).status, q).toBe(400);
    const mine = await (await a.go("/api/member/class")).json<{ callOpen?: boolean }>();
    expect(mine.callOpen).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/ann@example|Ann E/);
    // An answer about someone else opens nothing.
    classes[CONTACT_A] = tonight(CONTACT_B, "BO", "Bo E.");
    expect((await a.go(R)).status).toBe(502);
  });

  it("opens only on the day of a session, for a class still running, with a link of their own", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org", ez);
    for (const over of [{ sessions: [{ week: 1, date: "2026-01-06" }] }, { finished: true }, { joinUrl: null }, { joinUrl: "https://us06web.zoom.us/s/93000000000?zak=HOST" }, { joinUrl: "https://zoom.example.org/w/93000000000?tk=ANN" }]) {
      classes[CONTACT_A] = tonight(CONTACT_A, "ANN", "Ann E.", over);
      const r = await a.go(R);
      expect(r.status, JSON.stringify(over)).toBe(409);
      expect(await r.json()).toEqual({ error: "no_call" });
    }
  });
});

describe("the workbook: a member reaches only what they wrote", () => {
  const ew: Env = { ...e, MEMBER_WORKBOOK: "1" };
  const W = "/api/member/workbook", NOTE_A = "a5NWK0000000N1AAAA", NOTE_B = "a5NWK0000000N2AAAA", PROMPT = "a5QWK0000000P1AAAA";
  type Page = { prompts: (Record<string, unknown> & { ref: string })[]; entries: (Record<string, unknown> & { ref: string })[] };
  let calls: { route: string; contact: string; body: Record<string, unknown> }[] = [], answerFor: string | null = null, refuseWith: string | null = null;
  const row = (id: string, more: Record<string, unknown> = {}) => ({
    id, kind: "Question", topic: null, prompt: null, asked: null, slide: { n: 2, title: "A slide" }, text: id === NOTE_A ? "ann's words" : "bo's words", shared: true, on: "2026-12-20",
    answered: true, answer: "An answer.", fresh: true, answeredBy: "Pat Staff", faq: "a5RWK0000000F1AAAA", memberName: "Ann Example", createdById: STAFF, ...more,
  });
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
    const route = u.pathname.slice(WORKBOOK_BASE.length + 1), own = contact === CONTACT_A ? NOTE_A : NOTE_B, contactId = answerFor ?? contact;
    calls.push({ route, contact, body: b });
    if (refuseWith) return json({ error: refuseWith }, 409);
    if (route === "all") return json({ contactId, places: [{ side: "class", n: 3, written: 1, news: 1, who: "Ann Example" }] });
    if (route === "book") return json({
      contactId, who: "Ann Example", missing: 0, weeks: [{ n: 3, title: "Weather" }], reading: [{ id: "a5TWK0000000R1AAAA", week: 3, title: "Slow down", when: null, body: "Walk slower.", order: 1, createdById: STAFF }],
      carried: [{ n: 2, asked: "What did you keep?", text: own === NOTE_A ? "ann's words" : "bo's words", id: own }], entries: [{ ...row(own), n: 3, place: null }],
    });
    if (route === "lesson") return json({
      contactId, side: u.searchParams.get("side"), n: Number(u.searchParams.get("n")), title: "Weather", waiting: 4,
      prompts: [{ id: PROMPT, section: null, text: "What does it mean to you?", help: null, shared: true, again: false, every: true, answers: 12, lesson: "Slow down" },
        { id: "a5QWK0000000P2AAAA", section: null, text: "How slow?", help: null, shared: false, again: false, every: false, lesson: "Slow down" },
        { id: "a5QWK0000000P3AAAA", section: null, text: "And then?", help: null, shared: false, again: false, every: false, lesson: "a5RWK0000000F1AAAA" }],
      reading: [{ id: "a5RWK0000000R1AAAA", week: 3, title: "Slow down", when: null, body: "Walk slower.", order: 1, createdById: STAFF }],
      cues: [{ id: "a5SWK0000000C1AAAA", branch: "Navy", week: 3, cue: "BUOY", meaning: "Rest, then row", use: null, goesWith: null, order: 1 }, { branch: "Pirates", week: 3, cue: "x", meaning: "x" }],
      branches: contact === CONTACT_A ? ["Navy", "First Responder"] : ["Army"],
      carried: [{ n: 2, asked: "What did you keep?", text: own === NOTE_A ? "ann's words" : "bo's words", id: own, createdById: STAFF }, { n: 7, asked: "x", text: "x" }],
      entries: [row(own), row(own, { kind: "Answer", prompt: PROMPT, asked: "What does it mean to you?", answered: false, answer: null }), row(own, { kind: "Diary" })],
    });
    if (route === "save") return json({ contactId, entry: row(own, { kind: b.kind, topic: b.topic, text: b.text, shared: b.shared, answered: false, answer: null }), support: false });
    if (route === "remove") return b.entry === own ? json({ contactId, removed: true }) : json({ error: "not_found" }, 404);
    return json({ contactId, seen: 1 });
  };
  const world = () => { workbookFake = fake; salesforce(); };
  const page = async (b: Browser) => (await b.go(`${W}/class/3`)).json<Page>();
  const good = { side: "class", n: 3, kind: "Question", topic: null, prompt: null, entry: null, slide: null, text: "Can I come late?", shared: true };
  const PATHS = ["save", "remove", "seen"];

  beforeEach(() => { calls = []; answerFor = null; refuseWith = null; part[CONTACT_A] = { ...part[CONTACT_A], program: true }; part[CONTACT_B] = { ...part[CONTACT_B], program: true }; });

  it("isn't in the app unless it is switched on, and a volunteer or donor never reaches it", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await (await a.go("/api/member/session")).json<{ workbookOpen: boolean }>()).workbookOpen).toBe(false);
    for (const p of ["", "/class", "/class/all", "/class/3"]) expect((await a.go(`${W}${p}`)).status, p).toBe(503);
    for (const p of PATHS) expect((await a.post(`${W}/${p}`, good)).status, p).toBe(503);
    expect((await new Browser(ew).go(W)).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    const b = await join(CONTACT_B, "bo@example.org", ew);
    for (const p of ["", "/class", "/class/all", "/class/3", "/dogs/1"]) expect((await b.go(`${W}${p}`)).status, p).toBe(404);
    for (const p of PATHS) expect((await b.post(`${W}/${p}`, good)).status, p).toBe(404);
    expect(calls).toEqual([]);
  });

  it("shows only their own words, with no Id, no staff name and nothing of the staff's list", async () => {
    world();
    const x = await join(CONTACT_A, "ann@example.org", ew), a = await page(x);
    expect(a.entries.map((w) => w.text)).toEqual(["ann's words", "ann's words"]); // a kind nobody knows is left out
    expect(Object.keys(a.entries[0]).sort()).toEqual(["answer", "answered", "asked", "fresh", "kind", "on", "prompt", "ref", "shared", "slide", "text", "topic"]);
    expect(Object.keys(a.prompts[0]).sort()).toEqual(["again", "every", "help", "lesson", "ref", "section", "shared", "text"]);
    // The lesson a question stands under is that lesson's key on this page: never the name WCF keeps it by, an Id, or anything for a question in every week.
    expect(a.prompts.map((p) => p.lesson)).toEqual([null, "slow-down", null]);
    // The branch cues and what they carried forward: their own, no Id, and a branch or a week nobody knows left out.
    expect(a).toMatchObject({ cues: [{ branch: "Navy", week: 3, cue: "BUOY", meaning: "Rest, then row", use: null, goesWith: null }], branches: ["Navy"], carried: [] });
    expect(Object.keys((a as unknown as { cues: object[] }).cues[0]!).sort()).toEqual(["branch", "cue", "goesWith", "meaning", "use", "week"]);
    const seven = await (await x.go(`${W}/class/7`)).json<{ carried: object[] }>();
    expect(seven.carried).toEqual([{ n: 2, asked: "What did you keep?", text: "ann's words" }]);
    expect(await (await x.go(`${W}/dogs/1`)).json()).toMatchObject({ cues: [], branches: [], carried: [] });
    expect(a.entries[1].prompt).toBe(a.prompts[0].ref);
    expect(unsealed(a)).not.toMatch(/a5[NQRS]WK|003WK|005WK|Pat Staff|Ann Example|bo's|faq|answers|waiting/);
    expect(await (await x.go(W)).json()).toEqual({ places: [{ side: "class", n: 3, written: 1, news: 1 }] });
  });

  it("gives the whole workbook with their own words only, however someone else's record is asked for", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ew), b = await join(CONTACT_B, "bo@example.org", ew);
    for (const [who, contact, own, other] of [[a, CONTACT_A, "ann's", "bo's"], [b, CONTACT_B, "bo's", "ann's"]] as const) {
      calls = [];
      const front = await (await who.go(`${W}/class`)).json<{ book: { weeks: { n: number; written: number; news: number }[]; carried: object[] } }>(), whole = await (await who.go(`${W}/class/all`)).json<{ entries: object[]; reading: object[] }>();
      expect(calls.map((x) => [x.route, x.contact])).toEqual([["book", contact], ["book", contact]]);
      expect(front.book.weeks.find((w) => w.n === 3)).toMatchObject({ written: 1, news: 1 });
      expect(front.book.carried).toEqual([{ n: 2, asked: "What did you keep?", text: `${own} words` }]);
      expect(whole.entries).toEqual([{ n: 3, kind: "Question", topic: null, asked: null, text: `${own} words`, on: "2026-12-20", answered: true, answer: "An answer.", under: null }]);
      expect(JSON.stringify([front, whole])).not.toMatch(new RegExp(`${other}|a5[NQRST]WK|003WK|005WK|Pat Staff|Ann Example`));
    }
    calls = [];
    for (const p of ["/class", "/class/all"]) for (const q of ["contact", "contactId", "id"]) expect((await a.go(`${W}${p}?${q}=${CONTACT_B}`)).status, `${p} ${q}`).toBe(400);
    expect(calls).toEqual([]);
    answerFor = CONTACT_B;
    for (const p of ["/class", "/class/all"]) expect((await a.go(`${W}${p}`)).status, p).toBe(502);
  });

  it("says when it opens to someone who isn't in a class yet, and nothing else", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ew);
    workbookFake = () => json({ error: "not_found" }, 404);
    expect(await (await a.go(`${W}/class`)).json()).toEqual({ book: null });
    expect((await a.go(`${W}/class/all`)).status).toBe(404);
    workbookFake = () => json({ error: "boom" }, 500);
    expect((await a.go(`${W}/class`)).status).toBe(502);
  });

  it("refuses someone else's words, a made-up record, and anything that names a record or a person", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ew), b = await join(CONTACT_B, "bo@example.org", ew), pa = await page(a), pb = await page(b);
    calls = [];
    for (const entry of [pb.entries[0].ref, NOTE_B, pa.prompts[0].ref, null, 7]) {
      expect((await a.post(`${W}/remove`, { entry })).status).toBe(404);
      if (entry !== null) expect((await a.post(`${W}/save`, { ...good, entry })).status).toBe(404);
    }
    for (const prompt of [pb.prompts[0].ref, PROMPT, pa.entries[0].ref]) expect((await a.post(`${W}/save`, { ...good, kind: "Answer", prompt })).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { id: NOTE_B }]) {
      expect((await a.post(`${W}/save`, { ...good, ...extra })).status).toBe(400);
      expect((await a.post(`${W}/remove`, { entry: pa.entries[0].ref, ...extra })).status).toBe(400);
      expect((await a.post(`${W}/seen`, { side: "class", n: 3, ...extra })).status).toBe(400);
    }
    for (const p of ["", "/class/3"]) expect((await a.go(`${W}${p}?contact=${CONTACT_B}`)).status).toBe(400);
    for (const p of ["class/0", "class/8", "dogs/20", "cats/1", "class/3x"]) expect((await a.go(`${W}/${p}`)).status, p).toBe(404);
    for (const bad of [{ n: 8 }, { kind: "Diary" }, { topic: "What stood out" }, { kind: "Thought" }, { kind: "Answer" }, { text: " " }, { text: "x".repeat(2001) }, { slide: { n: 0, title: "" } }, { shared: null }])
      expect((await a.post(`${W}/save`, { ...good, ...bad })).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${W}/remove`, { entry: pa.entries[0].ref })).status).toBe(200);
    expect(calls).toEqual([{ route: "remove", contact: CONTACT_A, body: { contact: CONTACT_A, entry: NOTE_A } }]);
  });

  it("refuses an answer that is about someone else, and says when WCF changed or answered something first", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ew);
    answerFor = CONTACT_B;
    for (const p of ["", "/class/3"]) expect((await a.go(`${W}${p}`)).status).toBe(502);
    expect((await a.post(`${W}/save`, good)).status).toBe(502);
    expect((await a.post(`${W}/seen`, { side: "class", n: 3 })).status).toBe(502);
    answerFor = null;
    refuseWith = "answered";
    const r = await a.post(`${W}/save`, good);
    expect([r.status, r.body.error]).toEqual([409, "workbook_answered"]);
  });

  it("logs the step and never the words", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ew);
    for (const x of [good, { ...good, kind: "Note" }, { ...good, kind: "Thought", topic: "What stood out" }]) expect((await a.post(`${W}/save`, x)).status).toBe(200);
    const { results } = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.workbook'").all<{ detail: string }>();
    expect(results.map((x) => x.detail)).toEqual(["question asked", "note saved", "thought sent"]);
  });
});

describe("feedback: a member reaches only their own", () => {
  const F = "/api/member/feedback", FB_A = "a5FWK0000000B1AAAA", FB_B = "a5FWK0000000B2AAAA", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
  let calls: { route: string; contact: string; body: Record<string, unknown> }[] = [], answerFor: string | null = null, refuse: [number, string] | null = null;
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
    calls.push({ route: u.pathname.slice(FEEDBACK_BASE.length + 1), contact, body: b });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    const mine = [{ id: contact === CONTACT_A ? FB_A : FB_B, kind: "bug", about: "Fitness", text: `Sent by ${contact === CONTACT_A ? "A" : "B"}.`, state: "working", on: "2026-12-28T15:00:00Z", by: "Pat Staff", changedBy: "Pat Staff", device: "Safari on iPhone" }, { id: "odd" }];
    return json({ contactId: answerFor ?? contact, mine, more: 0, ...(get ? {} : { support: String(b.text).includes("made-up phrase") }) });
  };
  const good = { kind: "bug", about: "Fitness", text: "The page jumps.\n\nTwice." };
  beforeEach(() => { calls = []; answerFor = null; refuse = null; feedbackFake = fake; salesforce(); });

  it("shows what they sent, never who at WCF is on it, and refuses an answer about someone else", async () => {
    expect((await new Browser(e).go(F)).status).toBe(401);
    expect((await new Browser(e).post(F, good)).status).toBe(401);
    expect(calls).toEqual([]);
    // Volunteers and donors have it too.
    part[CONTACT_A] = { ...part[CONTACT_A], program: false };
    const a = await join(CONTACT_A, "ann@example.org"), text = await (await a.go(F)).text();
    expect(JSON.parse(text)).toEqual({ mine: [{ kind: "bug", about: "Fitness", text: "Sent by A.", state: "working", on: "2026-12-28T15:00:00.000Z" }], more: 0, support: false });
    expect(calls).toEqual([{ route: "mine", contact: CONTACT_A, body: {} }]);
    answerFor = CONTACT_B;
    expect((await a.go(F)).status).toBe(502);
    expect((await a.post(F, good)).status).toBe(502);
    part[CONTACT_A] = { ...part[CONTACT_A], program: true };
  });

  it("sends as the person signed in, and refuses anything that names a record or a person", async () => {
    const a = await join(CONTACT_A, "ann@example.org");
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { member: CONTACT_B }, { id: FB_B }, { device: "Mine" }, { state: "closed" }]) expect((await a.post(F, { ...good, ...extra })).status).toBe(400);
    for (const p of [`?contact=${CONTACT_B}`, `/${FB_B}`]) expect((await a.go(F + p)).status).not.toBe(200);
    for (const bad of [{ ...good, kind: "praise" }, { ...good, text: "  " }, { ...good, text: "x".repeat(2001) }, { ...good, about: "x".repeat(121) }, { ...good, about: 7 }, { kind: "bug", text: "x" }, [], null]) expect((await a.post(F, bad)).status).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.go(F, { body: good, headers: { "User-Agent": IPHONE, "X-WCF-Save": "press-0000000000000001" } })).status).toBe(200);
    expect(calls).toEqual([{ route: "send", contact: CONTACT_A, body: { contact: CONTACT_A, ...good, device: "Safari on iPhone", saveKey: "press-0000000000000001" } }]);
    // What someone is on is for a bug report only, and a watch phrase only shows the writer the crisis lines.
    expect((await a.post(F, { kind: "feedback", about: null, text: "A made-up phrase." })).body).toMatchObject({ support: true });
    expect(calls[1].body).toEqual({ contact: CONTACT_A, kind: "feedback", about: null, text: "A made-up phrase.", device: null, saveKey: null });
  });

  it("logs that something was sent and nothing else, says the day's limit, and slows down a flood", async () => {
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await a.post(F, good)).status).toBe(200);
    refuse = [409, "enough"];
    expect(await a.post(F, good)).toEqual({ status: 409, body: { error: "enough" } });
    refuse = [500, "server_error"];
    expect((await a.post(F, good)).status).toBe(502);
    refuse = null;
    const { results } = await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE '%feedback%'").all<Record<string, unknown>>();
    expect(results.map((x) => [x.action, x.record_id, x.outcome, x.detail])).toEqual([["member.feedback", CONTACT_A, "ok", "feedback sent"]]);
    let last = 200;
    for (let i = 0; i < 14 && last === 200; i++) last = (await a.post(F, good)).status;
    expect(last).toBe(429);
  });
});

describe("blood work: a member reaches only their own", () => {
  const el: Env = { ...e, MEMBER_LABS: "1", DOG_FOOD: "1" };
  const L = "/api/member/labs", LAB_A = "a5BWK0000000B1AAAA", LAB_B = "a5BWK0000000B2AAAA";
  let calls: { route: string; contact: string; body: Record<string, unknown> }[] = [], answerFor: string | null = null, full = false;
  type Page = { reports: { ref: string; date: string; lab: string | null; lines: Record<string, unknown>[] }[] };
  const fakeLabs = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
    const route = u.pathname.slice(LABS_BASE.length + 1), own = contact === CONTACT_A ? LAB_A : LAB_B;
    calls.push({ route, contact, body: b });
    if (route === "save" && full) return json({ error: "full" }, 409);
    if (route === "remove" && b.report !== own) return json({ error: "not_found" }, 404);
    return json({ contactId: answerFor ?? contact, reports: route === "remove" ? [] : [{ id: own, date: "2026-12-01", lab: "Made-up Lab", createdBy: "Pat Staff", lines: [{ test: "Glucose", result: contact === CONTACT_A ? "91" : "102", unit: "mg/dL", low: 70, high: 99, secret: "leak" }] }] });
  };
  const good = { date: "2026-12-01", lab: "Made-up Lab", lines: [{ test: "Glucose", result: "91", unit: "mg/dL", low: 70, high: 99 }] };
  const world = () => { labsFake = fakeLabs; salesforce(); };
  const page = async (b: Browser) => (await b.go(L)).json<Page>();
  beforeEach(() => { calls = []; answerFor = null; full = false; part[CONTACT_A] = { ...part[CONTACT_A], program: true }; part[CONTACT_B] = { ...part[CONTACT_B], program: true }; });

  it("isn't in the app unless it is switched on, and is for people in a program", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    expect(await (await a.go("/api/member/session")).json()).toMatchObject({ labsOpen: false, foodOpen: false });
    expect((await a.go(L)).status).toBe(503);
    expect((await a.post(L, good)).status).toBe(503);
    expect((await a.post(`${L}/remove`, { report: "x" })).status).toBe(503);
    expect((await a.post("/api/member/dog-food", { code: "012345678905" })).status).toBe(503);
    expect((await new Browser(el).go(L)).status).toBe(401);
    expect((await new Browser(el).post("/api/member/dog-food", { code: "012345678905" })).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    const b = await join(CONTACT_B, "bo@example.org", el);
    expect((await b.go(L)).status).toBe(404);
    expect((await b.post(L, good)).status).toBe(404);
    expect((await b.post("/api/member/dog-food", { code: "012345678905" })).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("shows their own results re-shaped, and refuses an answer about someone else", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", el), mine = await page(a);
    expect(mine.reports.map(({ ref: _, ...r }) => r)).toEqual([good]);
    expect(unsealed(mine)).not.toMatch(/a5BWK|003WK|Pat Staff|leak|102/);
    answerFor = CONTACT_B;
    expect((await a.go(L)).status).toBe(502);
    expect((await a.post(L, good)).status).toBe(502);
  });

  it("refuses someone else's paper, a made-up record, and anything that names a record or a person", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", el), b = await join(CONTACT_B, "bo@example.org", el);
    const [pa] = (await page(a)).reports, [pb] = (await page(b)).reports;
    calls = [];
    for (const report of [pb.ref, LAB_B, LAB_A, null, 7]) expect((await a.post(`${L}/remove`, { report })).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { member: CONTACT_B }, { id: LAB_B }]) {
      expect((await a.post(L, { ...good, ...extra })).status).toBe(400);
      expect((await a.post(`${L}/remove`, { report: pa.ref, ...extra })).status).toBe(400);
    }
    expect((await a.go(`${L}?contact=${CONTACT_B}`)).status).toBe(400);
    const line = good.lines[0];
    for (const bad of [{ date: "2999-01-01" }, { date: "1990-01-01" }, { date: "2026-02-30" }, { lines: [] }, { lines: [{ ...line, low: 100 }] }, { lines: [{ ...line, note: "x" }] }, { lines: [{ ...line, test: " " }] }, { lab: "x".repeat(81) }, { lines: Array(121).fill(line) }])
      expect((await a.post(L, { ...good, ...bad })).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${L}/remove`, { report: pa.ref })).body).toEqual({ reports: [] });
    expect(calls).toEqual([{ route: "remove", contact: CONTACT_A, body: { contact: CONTACT_A, report: LAB_A } }]);
  });

  it("saves for the signed-in person, says when there is no room, and logs the step without a word of it", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", el);
    expect((await a.post(L, good)).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ route: "save", contact: CONTACT_A, body: good });
    full = true;
    expect(await a.post(L, good)).toEqual({ status: 409, body: { error: "labs_full" } });
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.labs'").all<{ detail: string }>()).results;
    expect(rows.map((r) => r.detail)).toEqual(["blood test saved"]);
    // Without the row's number and time: now and then their digits hold a 91.
    expect(JSON.stringify(rows.map((r) => ({ ...r, id: 0, at: 0 })))).not.toMatch(/Glucose|91|2026-12-01|Made-up/);
  });
});

describe("the Fitness page: a member reaches only their own workout log", () => {
  const ef: Env = { ...e, MEMBER_FITNESS: "1" };
  const F = "/api/member/fitness", LOG_A = "a5LWK0000000L1AAAA", LOG_B = "a5LWK0000000L2AAAA", WORKOUT = "a5IWK0000000W1AAAA", CHALLENGE = "a5IWK0000000C1AAAA", PROGRAM = "a5IWK0000000P1AAAA";
  type Page = { activities: string[]; log: (Record<string, unknown> & { ref: string })[]; items: (Record<string, unknown> & { ref: string; kind: string })[]; share: { on: boolean; since: string | null } };
  // Worked out again for each test: this file can start before midnight Eastern and finish after it.
  let today = "";
  beforeEach(() => { today = todayEt(); });
  const daysBack = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  let calls: { route: string; contact: string; body: Record<string, unknown> }[] = [];
  let shares: Record<string, { shares: boolean; since: string | null; version: string | null }> = {};
  let answerFor: string | null = null;
  const row = (id: string, note: string) => ({ id, date: today, activity: "Walking", minutes: 30, effort: "Easy", note, workout: null, memberName: "Ann Example", createdById: STAFF });
  const item = (id: string, kind: string, more: Record<string, unknown>) => ({ id, kind, title: `A ${kind.toLowerCase()}`, about: "About it.", activity: null, minutes: null, level: null, needs: [], steps: ["Go"], joined: false, used: true, joinedCount: 7, shownBy: "Pat Staff", ...more });
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
    const route = u.pathname.slice(FITNESS_BASE.length + 1), own = contact === CONTACT_A ? LOG_A : LOG_B, contactId = answerFor ?? contact;
    calls.push({ route, contact, body: b });
    if (route === "mine") return json({ contactId, activities: ["Walking", "Strength"], log: [row(own, contact === CONTACT_A ? "ann's note" : "bo's note")], ...(shares[contact] ?? { shares: false, since: null, version: null }),
      items: [item(WORKOUT, "Workout", { minutes: 20, level: "Easy", activity: "Strength" }), item(CHALLENGE, "Challenge", { goalType: "Days", goal: 5, starts: today, ends: today }), item(WORKOUT, "Challenge", {})] });
    if (route === "programs") return json({ contactId, items: [item(PROGRAM, "Program", { plan: "Week 1\nDay 1: Lower\nBack squat | 3 | 5", level: "Easy", minutes: 40 }), item(WORKOUT, "Exercise", { video: "abcdefghijk", also: ["Squat"] }), item(CHALLENGE, "Program", { plan: "not a plan" })],
      lifts: [{ id: own, program: PROGRAM, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today, sets: contact === CONTACT_A ? "5x111" : "5x222", past: false, memberName: "Ann Example" }, { id: own, program: CHALLENGE, week: 1, day: 1, slot: 1, exercise: "Row", date: today, sets: "8x", past: true }, { program: PROGRAM, week: 1, day: 1, slot: 1, exercise: "Row", date: today, sets: "lots" }] });
    // WCF_MemberFitness.lift checks the day on everything it is sent, sets or none.
    if (route === "lift") return String(b.date) > today || String(b.date) < daysBack(30) ? json({ error: "bad_details" }, 400) : json({ contactId, saved: b.sets !== null });
    if (route === "lift/restart") return json({ contactId, restarted: true });
    if (route === "log") return json({ contactId, entry: { ...row(own, String(b.note)), minutes: b.minutes } });
    if (route === "log/remove") return b.entry === own ? json({ contactId, removed: true }) : json({ error: "not_found" }, 404);
    if (route === "challenge") return json({ contactId, joined: b.join });
    if (route === "plan") return json({ contactId, days: b.days, item: b.item });
    shares[contact] = b.on ? { shares: true, since: today, version: String(b.version) } : { shares: false, since: null, version: null };
    return json({ contactId, ...shares[contact] });
  };
  const world = () => { fitnessFake = fake; salesforce(); };
  const page = async (b: Browser) => (await b.go(F)).json<Page>();
  const good = { get date() { return today; }, activity: "Walking", minutes: 30, effort: null, note: null, workout: null };

  beforeEach(() => { calls = []; shares = {}; answerFor = null; part[CONTACT_A] = { ...part[CONTACT_A], program: true }; part[CONTACT_B] = { ...part[CONTACT_B], program: true }; });

  it("isn't in the app unless it is switched on, and then a volunteer or donor has all of it, with only their own log", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await (await a.go("/api/member/session")).json<{ fitnessOpen: boolean }>()).fitnessOpen).toBe(false);
    expect((await a.go(F)).status).toBe(503);
    expect((await a.go(`${F}/programs`)).status).toBe(503);
    for (const p of ["log", "log/remove", "challenge", "share", "lift", "lift/restart", "plan"]) expect((await a.post(`${F}/${p}`, good)).status, p).toBe(503);
    expect((await new Browser(ef).go(F)).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    const b = await join(CONTACT_B, "bo@example.org", ef);
    expect(calls).toEqual([]);
    expect((await b.go(F)).status).toBe(200);
    expect((await b.go(`${F}/programs`)).status).toBe(200);
    expect((await b.post(`${F}/log`, good)).status).toBe(200);
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.every((x) => x.contact === CONTACT_B)).toBe(true);
  });

  it("shows their own log re-shaped, with no Id, no staff name and nothing about who else joined", async () => {
    world();
    const a = await page(await join(CONTACT_A, "ann@example.org", ef));
    expect(a.log.map((w) => w.note)).toEqual(["ann's note"]);
    expect(Object.keys(a.log[0]).sort()).toEqual(["activity", "date", "effort", "minutes", "note", "ref", "workout"]);
    expect(a.items.map((i) => i.kind)).toEqual(["Workout", "Challenge"]); // the challenge without its rules is left out
    expect(a.share).toEqual({ on: false, since: null });
    expect(unsealed(a)).not.toMatch(/a5[LI]WK|003WK|005WK|Pat Staff|Ann Example|used|joinedCount/);
  });

  it("refuses someone else's workout, a made-up record, and anything that names a record or a person", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const pa = await page(a), pb = await page(b);
    calls = [];
    for (const entry of [pb.log[0].ref, LOG_B, pa.items[0].ref, null, 7]) expect((await a.post(`${F}/log/remove`, { entry })).status).toBe(404);
    for (const challenge of [pb.items[1].ref, CHALLENGE, pa.log[0].ref]) expect((await a.post(`${F}/challenge`, { challenge, join: true })).status).toBe(404);
    expect((await a.post(`${F}/log`, { ...good, workout: pb.items[0].ref })).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { member: CONTACT_B }, { id: LOG_B }]) {
      expect((await a.post(`${F}/log`, { ...good, ...extra })).status).toBe(400);
      expect((await a.post(`${F}/log/remove`, { entry: pa.log[0].ref, ...extra })).status).toBe(400);
      expect((await a.post(`${F}/share`, { on: false, ...extra })).status).toBe(400);
    }
    expect((await a.go(`${F}?contact=${CONTACT_B}`)).status).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${F}/log/remove`, { entry: pa.log[0].ref })).status).toBe(200);
    expect(calls).toEqual([{ route: "log/remove", contact: CONTACT_A, body: { contact: CONTACT_A, entry: LOG_A } }]);
  });

  it("puts a WCF workout or program among their own only, on weekdays that make sense", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    type Lifts = { programs: { ref: string; days: number[] | null }[] };
    const pa = await (await a.go(`${F}/programs`)).json<Lifts>(), pb = await (await b.go(`${F}/programs`)).json<Lifts>(), item = pa.programs[0].ref;
    expect(pa.programs[0].days).toBeNull();
    calls = [];
    for (const no of [pb.programs[0].ref, PROGRAM, null, 7]) expect((await a.post(`${F}/plan`, { item: no, days: [1] })).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { member: CONTACT_B }, { id: PROGRAM }]) expect((await a.post(`${F}/plan`, { item, days: [1], ...extra })).status).toBe(400);
    for (const days of [null, "135", [0], [8], [1, 1], [1.5], ["1"]]) expect((await a.post(`${F}/plan`, { item, days })).status, JSON.stringify(days)).toBe(400);
    expect(calls).toEqual([]);
    expect(await a.post(`${F}/plan`, { item, days: [5, 1, 3] })).toEqual({ status: 200, body: { days: [1, 3, 5] } });
    expect(await a.post(`${F}/plan`, { item, days: [] })).toEqual({ status: 200, body: { days: null } });
    expect(calls.map((x) => x.body)).toEqual([{ contact: CONTACT_A, item: PROGRAM, days: "135" }, { contact: CONTACT_A, item: PROGRAM, days: null }]);
    const rows = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.fitness'").all<{ detail: string }>()).results;
    expect(rows.map((x) => x.detail)).toEqual(["WCF workout added or its days changed", "WCF workout taken off their own"]);
    answerFor = CONTACT_B;
    expect((await a.post(`${F}/plan`, { item, days: [1] })).status).toBe(502);
  });

  it("refuses an answer that is about someone else", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    answerFor = CONTACT_B;
    expect((await a.go(F)).status).toBe(502);
    expect((await a.post(`${F}/log`, good)).status).toBe(502);
    expect((await a.post(`${F}/share`, { on: true, version: SHARE_TERMS.version })).status).toBe(502);
  });

  it("shows only their own sets, and refuses a program ref made for someone else or anything that names a record or a person", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    type Lifts = { mail: string; programs: { ref: string; title: string }[]; exercises: { title: string }[]; lifts: Record<string, unknown>[] };
    const read = async (x: Browser) => (await x.go(`${F}/programs`)).json<Lifts>(), pa = await read(a), pb = await read(b), ref = pa.programs[0].ref;
    expect([pa.programs.length, pa.exercises.length]).toEqual([1, 1]); // the plan nobody can read is left out
    expect(pa.mail).toBe("info@warriorschoice.org");
    for (const [set, says] of [["workouts@example.org", "workouts@example.org"], ["a@example.org?bcc=b@example.org", "info@warriorschoice.org"]]) {
      const x = await shapeLifting({ ...ef, WORKOUT_MAIL: set }, CONTACT_A, {});
      expect(x.mail).toBe(says);
    }
    expect(pa.lifts).toEqual([{ program: ref, now: true, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today, sets: [{ reps: 5, pounds: 111 }] }, { program: null, now: false, week: 1, day: 1, slot: 1, exercise: "Row", date: today, sets: [{ reps: 8, pounds: null }] }]);
    expect(unsealed(pa)).not.toMatch(/222|a5[LI]WK|003WK|005WK|Pat Staff|Ann Example|used/);
    expect(unsealed(pb)).not.toContain("111");
    calls = [];
    const set = { program: ref, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today, sets: [{ reps: 5, pounds: 137.5 }] };
    for (const program of [pb.programs[0].ref, PROGRAM, null, 7]) {
      expect((await a.post(`${F}/lift`, { ...set, program })).status).toBe(404);
      expect((await a.post(`${F}/lift/restart`, { program })).status).toBe(404);
    }
    for (const extra of [{ contact: CONTACT_B }, { id: LOG_B }, { member: CONTACT_B }]) {
      expect((await a.post(`${F}/lift`, { ...set, ...extra })).status).toBe(400);
      expect((await a.post(`${F}/lift/restart`, { program: ref, ...extra })).status).toBe(400);
    }
    expect((await a.go(`${F}/programs?contact=${CONTACT_B}`)).status).toBe(400);
    for (const bad of [{ week: 0 }, { week: 17 }, { day: 8 }, { slot: 16 }, { slot: "1" }, { exercise: " " }, { date: "2026-02-30" }, { sets: null }, { sets: Array(11).fill(set.sets[0]) }, { sets: [{ reps: 0, pounds: 5 }] }, { sets: [{ reps: 5, pounds: 1501 }] }, { sets: [{ reps: 5, pounds: 5, note: "x" }] }])
      expect((await a.post(`${F}/lift`, { ...set, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${F}/lift`, set)).status).toBe(200);
    expect((await a.post(`${F}/lift`, { ...set, sets: [] })).status).toBe(200);
    expect((await a.post(`${F}/lift/restart`, { program: ref })).status).toBe(200);
    const sent = { contact: CONTACT_A, program: PROGRAM, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today };
    expect(calls.map((x) => x.body)).toEqual([{ ...sent, sets: "5x137.5" }, { ...sent, sets: null }, { contact: CONTACT_A, program: PROGRAM }]);
    const rows = (await env.DB.prepare("SELECT sf_user_id, actor_name, action, record_id, outcome, detail FROM audit_log WHERE action = 'member.fitness'").all()).results;
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows)).not.toMatch(/137|squat|a5IWK/i);
    answerFor = CONTACT_B;
    expect((await a.go(`${F}/programs`)).status).toBe(502);
    expect((await a.post(`${F}/lift`, set)).status).toBe(502);
    expect((await a.post(`${F}/lift/restart`, { program: ref })).status).toBe(502);
  });

  it("takes sets back however long ago they were logged, and still takes new ones only for the last 30 days", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef), ref = (await (await a.go(`${F}/programs`)).json<{ programs: { ref: string }[] }>()).programs[0].ref;
    // Week 1 of a 16-week program, looked at again in week 7: the form sends the day the sets were logged on.
    const old = { program: ref, week: 1, day: 1, slot: 1, exercise: "Back squat", date: daysBack(40), sets: [{ reps: 5, pounds: 135 }] };
    calls = [];
    expect((await a.post(`${F}/lift`, old)).status).toBe(400);
    expect(calls).toEqual([]);
    expect(await a.post(`${F}/lift`, { ...old, sets: [] })).toEqual({ status: 200, body: { ok: true } });
    expect(calls.map((x) => x.body)).toEqual([{ contact: CONTACT_A, program: PROGRAM, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today, sets: null }]);
    // A day that isn't one is still refused.
    for (const date of ["2026-02-30", "soon", null]) expect((await a.post(`${F}/lift`, { ...old, date, sets: [] })).status, String(date)).toBe(400);
  });

  it("keeps taking sets and workouts from someone who logs every day, and still slows a run of tries", async () => {
    world();
    // Weeks of logging are sent here within seconds, about 700 requests. Tests run without the flood counts (helpers.ts): with
    // the one that turns away an account asking 600 times in a minute, how many lines were saved depended on how fast this ran.
    const a = await join(CONTACT_A, "ann@example.org", ef), ref = (await (await a.go(`${F}/programs`)).json<{ programs: { ref: string }[] }>()).programs[0].ref;
    const set = { program: ref, week: 1, day: 1, slot: 1, exercise: "Back squat", date: today, sets: [{ reps: 5, pounds: 135 }] };
    // The counts' own clock: every one is moved back, as if that many hours had passed.
    const later = (hours: number) => env.DB.prepare("UPDATE throttle SET next_at = next_at - ?1, updated_at = updated_at - ?1").bind(hours * 3600).run();
    const saved = async (path: string, body: Record<string, unknown>, times: number) => {
      let n = 0;
      for (let i = 0; i < times; i++) if ((await a.post(`${F}/${path}`, body)).status === 200) n++;
      return n;
    };
    // Thirteen days of lifting, 25 lines a day, each day starting 23 hours after the last line of the day before.
    const days: number[] = [];
    for (let d = 0; d < 13; d++) {
      days.push(await saved("lift", set, 25));
      await later(23);
    }
    expect(days).toEqual(Array(13).fill(25));
    // A workout every morning and evening for a month, then two logged one after the other.
    for (let i = 0; i < 62; i++) {
      expect((await a.post(`${F}/log`, good)).status, `workout ${i + 1}`).toBe(200);
      await later(12);
    }
    expect(await saved("log", good, 2)).toBe(2);
    // A run of tries with no break is slowed as before: 300 lines, and the next one waits.
    await later(23);
    expect(await saved("lift", set, 300)).toBe(300);
    const next = await a.post(`${F}/lift`, set);
    expect([next.status, (next.body as { error: string }).error]).toEqual([429, "slow_down"]);
  }, 30_000); // about 700 requests: around 5 s on a busy computer, over vitest's 5 s default

  it("checks a workout before it is sent, and writes down only that something was logged", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    const far = new Date(Date.parse(`${today}T12:00:00Z`) - 31 * 86_400_000).toISOString().slice(0, 10), next = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const bad of [{ minutes: 0 }, { minutes: 301 }, { minutes: "30" }, { minutes: 1.5 }, { date: far }, { date: next }, { date: "2026-02-30" }, { activity: "" }, { effort: "Brutal" }, { note: "x".repeat(501) }, { note: 5 }])
      expect((await a.post(`${F}/log`, { ...good, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${F}/log`, { ...good, minutes: 47, note: "knee felt fine" })).status).toBe(200);
    const rows = (await env.DB.prepare("SELECT sf_user_id, actor_name, action, record_id, outcome, detail FROM audit_log WHERE action = 'member.fitness'").all()).results;
    expect(rows).toHaveLength(1);
    // The row's own number and time are left out: they hold a 47 now and then.
    expect(JSON.stringify({ ...rows[0], id: 0, at: 0 })).not.toMatch(/47|knee|Walking/);
  });

  it("shares only after the member reads today's words, and stops when they say so", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", ef);
    for (const bad of [{ on: true }, { on: "yes", version: SHARE_TERMS.version }, { on: false, version: SHARE_TERMS.version }]) expect((await a.post(`${F}/share`, bad)).status).toBe(400);
    expect((await a.post(`${F}/share`, { on: true, version: "2026-01-01" })).status).toBe(409);
    expect(calls).toEqual([]);
    expect((await a.post(`${F}/share`, { on: true, version: SHARE_TERMS.version })).body).toEqual({ on: true, since: today });
    expect((await page(a)).share.on).toBe(true);
    shares[CONTACT_A].version = "older words";
    expect((await page(a)).share).toEqual({ on: false, since: null });
    expect((await a.post(`${F}/share`, { on: false })).body).toEqual({ on: false, since: null });
  });
});

describe("the leaderboard: every member sees the same one, each changes only their own, and nothing shows before WCF approves it", () => {
  const ef: Env = { ...e, MEMBER_FITNESS: "1" }, L = "/api/member/leaderboard";
  // Worked out again for each test: this file can start before midnight Eastern and finish after it.
  let today = "";
  beforeEach(() => { today = todayEt(); });
  const good = { event: "run1", list: "Women", mark: 431, get date() { return today; }, show: false, version: LEADER_TERMS.version }, jpeg = btoa(String.fromCharCode(...testJpeg(640, 480, { exif: "GPS leak" })));
  const back = (days: number) => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const row = (member: string, event: string, mark: number, state = "Posted", more: Record<string, unknown> = {}) => ({ id: leaderId(), member, event, list: "Women", mark, date: today, state, reason: null, key: null, ...more });
  const board = async (b: Browser) => (await b.go(L)).json<MemberLeaders>();
  const files = async () => (await ef.MEDIA!.list({ prefix: "proof/" })).objects.map((o) => o.key);
  const logged = async () => (await env.DB.prepare("SELECT record_id, outcome, detail FROM audit_log WHERE action = 'member.leaderboard' ORDER BY id").all()).results;
  const piece = (b: Browser, token: string, bytes: Uint8Array) => call(ef, `${APP}${L}/video/part/1`, {
    method: "PUT", write: true, cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join("; "), body: bytes, headers: { "X-Upload": token, "Content-Length": String(bytes.length) },
  });
  const film = async (b: Browser, video: Uint8Array, over: Record<string, unknown> = {}) => {
    const start = await b.post(`${L}/video/start`, { ...good, event: "squat", mark: 205, type: "video/mp4", size: video.length, ...over });
    if (start.status !== 200) return start;
    const token = String(start.body.token), { etag } = await (await piece(b, token, video)).json<{ etag: string }>();
    return b.post(`${L}/video/finish`, { token, parts: [{ n: 1, etag }] });
  };
  beforeEach(async () => {
    resetLeaders();
    await env.DB.batch(["media_objects", "media_reserved", "media_ops"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
    for (const k of await files()) await ef.MEDIA!.delete(k);
    salesforce();
  });

  it("needs a sign-in and the page switched on, and shows a volunteer or donor the same one", async () => {
    expect((await new Browser(ef).go(L)).status).toBe(401);
    const a = await join(CONTACT_A, "ann@example.org", ef), off = new Browser(e);
    off.jar = a.jar;
    expect((await off.go(L)).status).toBe(503);
    lf.rows = [row(CONTACT_A, "squat", 205), row(CONTACT_B, "squat", 225)];
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    const b = await join(CONTACT_B, "bo@example.org", ef), all = await board(b);
    expect(all.boards.map((x) => x.rows.map((y) => [y.name, y.mark]))).toEqual([[["Bo E.", 225], ["Ann E.", 205]]]);
    expect(JSON.stringify(all)).not.toMatch(/graduate|cohort|class|program/i);
    expect((await b.post(`${L}/photo`, { ...good, jpeg })).status).toBe(200);
    for (const k of await files()) await ef.MEDIA!.delete(k);
    lf.rows = lf.rows.filter((r) => r.state === "Posted");
    // Someone taken out of the program: nobody else's, and nothing new, but their own stays theirs to take off.
    lf.out.add(CONTACT_B);
    const none = await board(b);
    expect([none.open, none.boards, none.mine.length]).toEqual([false, [], 1]);
    expect((await board(a)).boards.map((x) => x.rows.map((y) => y.mark))).toEqual([[205]]);
    expect(await b.post(`${L}/photo`, { ...good, jpeg })).toEqual({ status: 403, body: { error: "no_board" } });
    expect((await b.post(`${L}/video/start`, { ...good, type: "video/mp4", size: 100 })).status).toBe(403);
    expect(await files()).toEqual([]);
  });

  it("shows other members by first name and last initial, and nobody's waiting result but their own", async () => {
    lf.rows = [row(CONTACT_A, "squat", 205), row(CONTACT_B, "squat", 225), row(CONTACT_B, "run1", 400, "Waiting", { key: "proof/x" }), row(CONTACT_B, "bench", 111, "Sent back", { reason: "unclear" }), row(CONTACT_A, "run3", 1500, "Sent back", { reason: "number" })];
    const a = await join(CONTACT_A, "ann@example.org", ef), r = await board(a);
    expect(r.open).toBe(true);
    expect(r.boards).toEqual([{ event: "squat", list: "Women", rows: [
      { place: 1, who: expect.stringMatching(WHO), name: "Bo E.", photo: expect.any(String), mark: 225, date: today, me: false, video: null }, { place: 2, who: expect.stringMatching(WHO), name: "Ann E.", photo: null, mark: 205, date: today, me: true, video: null },
    ] }]);
    expect(r.mine.map((m) => [m.event, m.state, m.reason])).toEqual([["squat", "posted", null], ["run3", "back", "number"]]);
    // Sealed refs are random letters and numbers, so one can hold "111" by chance: they are left out of the look for numbers.
    expect(JSON.stringify(r)).not.toMatch(/a0YWK|a5RWK|003WK|069WK|Example|Pat Staff|proof/);
    expect(JSON.stringify(r).replace(/"[\w-]{60,}"/g, '"sealed"')).not.toMatch(/400|111/);
  });

  it("refuses someone else's result, a made-up record, and anything that names a record or a person", async () => {
    lf.rows = [row(CONTACT_A, "squat", 205), row(CONTACT_B, "squat", 225)];
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const own = (await board(a)).mine[0].ref, theirs = (await board(b)).mine[0].ref;
    lf.sent = [];
    for (const result of [theirs, lf.rows[1].id, null, 7]) expect((await a.post(`${L}/remove`, { result })).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { member: CONTACT_B }, { key: "proof/x" }]) {
      expect((await a.post(`${L}/remove`, { result: own, ...extra })).status).toBe(400);
      expect((await a.post(`${L}/photo`, { ...good, jpeg, ...extra })).status).toBe(400);
      expect((await a.post(`${L}/video/start`, { ...good, type: "video/mp4", size: 100, ...extra })).status).toBe(400);
    }
    expect((await a.go(`${L}?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`${L}/remove`, { method: "POST", body: { result: own }, write: false })).status).toBe(403);
    expect(lf.sent).toEqual([]);
    expect((await a.post(`${L}/remove`, { result: own })).status).toBe(200);
    expect(lf.sent).toEqual([{ route: "remove", contact: CONTACT_A, body: { contact: CONTACT_A, result: expect.any(String) } }]);
    expect(lf.rows.map((r) => r.member)).toEqual([CONTACT_B]);
  });

  it("refuses an answer that is about someone else, and keeps no proof from it", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    lf.answerFor = CONTACT_B;
    expect((await a.go(L)).status).toBe(502);
    expect((await a.post(`${L}/photo`, { ...good, jpeg })).status).toBe(502);
    expect(await files()).toEqual([]);
  });

  it("a picture waits for WCF without what the camera hid, and goes when the member takes the result back", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    expect(await a.post(`${L}/photo`, { ...good, jpeg })).toEqual({ status: 200, body: { ok: true } });
    const [key] = await files(), sent = lf.sent.find((s) => s.route === "send")!;
    expect(sent.body).toEqual({ contact: CONTACT_A, ...good, key, type: "image/jpeg" });
    expect(new TextDecoder("latin1").decode(await (await ef.MEDIA!.get(key))!.arrayBuffer())).not.toContain("GPS leak");
    const r = await board(a);
    expect([r.boards, r.mine.map((m) => m.state)]).toEqual([[], ["waiting"]]);
    expect((await a.post(`${L}/remove`, { result: r.mine[0].ref })).status).toBe(200);
    expect(await files()).toEqual([]);
    const rows = await logged();
    expect(rows).toEqual([{ record_id: CONTACT_A, outcome: "ok", detail: "result sent" }, { record_id: CONTACT_A, outcome: "ok", detail: "result removed" }]);
  });

  it("shows a video only when its member chose to, to whoever sees the leaderboard, and only its owner stops it", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), video = testMp4({ pad: 200 });
    expect((await a.post(`${L}/photo`, { ...good, show: true, jpeg })).status).toBe(400);
    expect((await a.post(`${L}/video/start`, { ...good, show: "yes", type: "video/mp4", size: 100 })).status).toBe(400);
    expect((await film(a, video, { show: true })).status).toBe(200);
    const [r] = lf.rows, mine = (await board(a)).mine[0];
    expect([r.show, mine.shows, mine.state, (await board(b)).boards]).toEqual([true, true, "waiting", []]);
    r.state = "Posted";
    const row = (await board(b)).boards[0].rows[0], play = (x: Browser, ref: string) => x.go(`${L}/video/${ref}`);
    expect(row.video).toEqual(expect.any(String));
    const got = await play(b, row.video!);
    expect([got.status, got.headers.get("Content-Type"), (await got.arrayBuffer()).byteLength]).toEqual([200, "video/mp4", video.length]);
    expect(got.headers.get("Cache-Control")).toMatch(/no-store|private/);
    // The handle is the viewer's own, and it isn't one that can change the result.
    expect((await play(a, row.video!)).status).toBe(404);
    expect((await play(b, mine.ref)).status).toBe(404);
    expect((await play(new Browser(ef), row.video!)).status).toBe(401);
    for (const result of [row.video, mine.ref, r.id]) expect((await b.post(`${L}/hide`, { result })).status).toBe(404);
    expect((await a.post(`${L}/hide`, { result: mine.ref, contact: CONTACT_B })).status).toBe(400);
    // Someone taken out of the program neither shows nor watches.
    lf.out.add(CONTACT_B);
    expect((await play(b, row.video!)).status).toBe(403);
    lf.out.clear();
    lf.answerFor = CONTACT_A;
    expect((await play(b, row.video!)).status).toBe(502);
    lf.answerFor = null;
    expect((await a.post(`${L}/hide`, { result: (await board(a)).mine[0].ref })).status).toBe(200);
    expect([await files(), (await play(b, row.video!)).status, (await board(b)).boards[0].rows[0].video]).toEqual([[], 404, null]);
    expect((await logged()).map((x) => x.detail)).toEqual(["result sent", "result video hidden"]);
  });

  it("keeps playing videos for someone who watches a few every day", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    expect((await film(a, testMp4({ pad: 200 }), { show: true })).status).toBe(200);
    lf.rows[0].state = "Posted";
    const ref = (await board(b)).boards[0].rows[0].video!, play = async () => (await b.go(`${L}/video/${ref}`)).status;
    expect(await play()).toBe(200);
    // A player asks for one video in many pieces. Here 599 of them in the past weeks with never a day between, the last one 23 hours ago.
    await env.DB.prepare("UPDATE throttle SET tries = 599, next_at = next_at - 82800, updated_at = updated_at - 82800").run();
    expect([await play(), await play(), await play()]).toEqual([200, 200, 200]);
  });

  it("slows someone who keeps sending pieces of one video, so one account can't use up the month's storage", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), video = testMp4({ pad: 200 });
    const start = await a.post(`${L}/video/start`, { ...good, event: "squat", mark: 205, type: "video/mp4", size: video.length }), token = String(start.body.token);
    const writes = async () => (await env.DB.prepare("SELECT COALESCE(SUM(class_a), 0) AS n FROM media_ops").first<{ n: number }>())!.n;
    // A 100 MB video is 13 pieces, each sent up to three times. This is the same piece 300 times: every one is a counted write.
    let sent = 0;
    for (let i = 0; i < 300; i++) if ((await piece(a, token, video)).status === 200) sent++;
    expect(sent).toBe(300);
    const before = await writes(), more = await piece(a, token, video);
    expect([more.status, (await more.json<{ error: string }>()).error, await writes()]).toEqual([429, "slow_down", before]);
    // Putting the pieces together is counted with them. Someone else's video isn't.
    expect((await a.post(`${L}/video/finish`, { token, parts: [{ n: 1, etag: "x" }] })).status).toBe(429);
    expect((await film(b, video)).status).toBe(200);
  }, 30_000); // about 300 requests: 6 s on a busy CI runner, over vitest's 5 s default

  it("gives each person one page code for each viewer, and never the same one to two viewers", async () => {
    lf.rows = [row(CONTACT_A, "squat", 205), row(CONTACT_A, "bench", 135), row(CONTACT_B, "squat", 225)];
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef);
    const codes = (d: MemberLeaders, name: string) => [...new Set(d.boards.flatMap((x) => x.rows).filter((x) => x.name === name).map((x) => x.who))];
    const forA = codes(await board(a), "Ann E."), again = codes(await board(a), "Ann E."), forB = codes(await board(b), "Ann E.");
    expect([forA.length, forB.length]).toEqual([1, 1]);
    expect(again).toEqual(forA);
    expect(forB).not.toEqual(forA);
    expect(codes(await board(b), "Bo E.")).not.toEqual(forB);
  });

  it("stops taking videos to show once their share of the storage is full, and still takes one for staff only", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    await env.DB.prepare("INSERT INTO media_objects (key, bytes, at) VALUES ('proof/full', ?, 1)").bind(SHOWN_VIDEO_BYTES).run();
    expect(await film(a, testMp4(), { show: true })).toEqual({ status: 409, body: { error: "show_full" } });
    expect((await film(a, testMp4())).status).toBe(200);
  });

  it("a lift needs a video, whole and without the place it was taken", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    expect(await a.post(`${L}/photo`, { ...good, event: "squat", mark: 205, jpeg })).toEqual({ status: 400, body: { error: "needs_video" } });
    expect(await film(a, testMp4({ hidden: true }))).toEqual({ status: 400, body: { error: "bad_video" } });
    // A drone's or an action camera's flight line, kept as a subtitle track, says the place too.
    expect(await film(a, testMp4({ drone: true }))).toEqual({ status: 400, body: { error: "bad_video" } });
    expect(await film(a, new TextEncoder().encode("this is not a video at all"))).toEqual({ status: 400, body: { error: "bad_video" } });
    expect([await files(), lf.rows]).toEqual([[], []]);
    expect(await film(a, testMp4({ pad: 5000 }))).toEqual({ status: 200, body: { ok: true } });
    expect(lf.rows).toMatchObject([{ member: CONTACT_A, event: "squat", mark: 205, state: "Waiting", key: (await files())[0], type: "video/mp4" }]);
  });

  it("someone else can't add to or finish an upload, and stopping one keeps nothing", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef), b = await join(CONTACT_B, "bo@example.org", ef), video = testMp4();
    const token = String((await a.post(`${L}/video/start`, { ...good, type: "video/mp4", size: video.length })).body.token);
    expect((await piece(b, token, video)).status).toBe(400);
    const { etag } = await (await piece(a, token, video)).json<{ etag: string }>();
    expect((await b.post(`${L}/video/finish`, { token, parts: [{ n: 1, etag }] })).status).toBe(400);
    expect((await b.post(`${L}/video/abort`, { token })).status).toBe(400);
    expect((await a.post(`${L}/video/abort`, { token })).status).toBe(200);
    expect((await a.post(`${L}/video/finish`, { token, parts: [{ n: 1, etag }] })).status).toBe(502);
    expect([await files(), lf.rows]).toEqual([[], []]);
  });

  it("checks a result before anything is stored, and says why Salesforce said no", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    for (const bad of [{ event: "curl" }, { list: "Kids" }, { mark: 219 }, { mark: 3601 }, { mark: "431" }, { mark: 431.5 }, { date: back(91) }, { date: back(-1) }, { date: "2026-02-30" }])
      expect(await a.post(`${L}/photo`, { ...good, jpeg, ...bad }), JSON.stringify(bad)).toEqual({ status: 400, body: { error: "bad_details" } });
    expect((await a.post(`${L}/photo`, { ...good, jpeg, version: "2026-01-01" })).status).toBe(409);
    expect((await a.post(`${L}/photo`, { ...good, jpeg: btoa("<svg>") })).status).toBe(400);
    for (const [size, status] of [[0, 400], [1.5, 400], [PROOF_VIDEO_BYTES + 1, 413]]) expect((await a.post(`${L}/video/start`, { ...good, type: "video/mp4", size })).status).toBe(status);
    expect((await a.post(`${L}/video/start`, { ...good, type: "video/webm", size: 5 })).status).toBe(400);
    expect(lf.sent).toEqual([]);
    for (const code of ["waiting", "not_better"]) {
      lf.no = [409, code];
      expect(await a.post(`${L}/photo`, { ...good, jpeg })).toEqual({ status: 409, body: { error: code } });
    }
    expect([await files(), await logged()]).toEqual([[], []]);
    lf.no = null;
    expect((await a.post(`${L}/photo`, { ...good, date: back(90), jpeg })).status).toBe(200);
  });

  it("keeps the proof of a result Salesforce saved when only its answer was lost, so WCF can still open it", async () => {
    const a = await join(CONTACT_A, "ann@example.org", ef);
    // Salesforce saves the result and the app never hears back: the member is told it didn't work, and the picture has to stay.
    lf.lost = true;
    expect((await a.post(`${L}/photo`, { ...good, jpeg })).status).toBe(502);
    expect(lf.rows).toMatchObject([{ member: CONTACT_A, state: "Waiting" }]);
    expect(await files()).toEqual([lf.rows[0].key]);
    // The same for a video: it is whole in the storage before Salesforce is told.
    lf.rows = [];
    for (const k of await files()) await ef.MEDIA!.delete(k);
    lf.lost = true;
    expect((await film(a, testMp4({ pad: 200 }))).status).toBe(502);
    expect(await files()).toEqual([lf.rows[0].key]);
    expect(await logged()).toEqual([]);
  });
});

describe("Volunteer hours outside an event: the member's own, waiting until WCF approves them", () => {
  beforeEach(resetHours);
  type Mine = { firstName: string; agreed: boolean; waiting: { ref: string; details: string }[]; approved: unknown[]; declined: Record<string, unknown>[] };

  it("shows their own hours, with no record Id and nothing staff-only", async () => {
    const seen = salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    const raw = await (await a.go("/api/member/hours")).text(), d = JSON.parse(raw) as Mine;
    expect(d).toMatchObject({ firstName: "Ann", agreed: false, waiting: [{ ...ENTRY, details: "ANN'S WORK" }], approved: [
      { day: "2026-11-02", hours: 3, event: "Pantry Day", kind: null, place: null, details: null },
      { day: "2025-05-02", hours: 4.25, event: null, kind: "Office and admin work", place: "My workplace", details: "Filed papers" },
    ] });
    expect(Object.keys(d.declined[0]).sort()).toEqual(["day", "details", "hours", "kind", "place"]);
    expect(raw).not.toMatch(/a1HWK|003WK|LEAK|Staff|@|Example/);
    // The short words are looked for outside the sealed refs, whose random letters spell one now and then.
    expect(d.waiting.reduce((t, w) => t.replaceAll(w.ref, ""), raw)).not.toMatch(/leak|BEA/);
    expect(seen.filter((s) => s.url.includes(HOURS_PATH)).every((s) => s.url.endsWith(`contact=${CONTACT_A}`))).toBe(true);
  });

  it("sends hours for the signed-in person only, and nobody takes back someone else's", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bea@example.org");
    expect(await a.post("/api/member/hours", ENTRY)).toEqual({ status: 409, body: { error: "agree_first" } });
    expect((await a.post("/api/member/hours", { ...ENTRY, agree: TERMS })).status).toBe(200);
    expect(hf.sent.at(-1)).toEqual({ contact: CONTACT_A, ...ENTRY, terms: TERMS, wording: WORDING });
    for (const k of ["contact", "contactId", "id", "status", "name"]) expect((await a.post("/api/member/hours", { ...ENTRY, [k]: CONTACT_B })).status, k).toBe(400);
    expect((await a.go(`/api/member/hours?contact=${CONTACT_B}`, { method: "POST", body: ENTRY })).status).toBe(400);
    for (const [bad, error] of [[{ hours: 2.3 }, "bad_hours"], [{ hours: 25 }, "bad_hours"], [{ day: "2020-01-01" }, "bad_day"], [{ day: "2099-01-01" }, "bad_day"], [{ kind: "Other" }, "bad_kind"], [{ place: "" }, "bad_place"], [{ details: " " }, "bad_details"], [{ details: "x".repeat(256) }, "bad_details"]] as const)
      expect((await a.post("/api/member/hours", { ...ENTRY, ...bad })).body, JSON.stringify(bad)).toEqual({ error });
    // A ref works for its own person only, and a record Id is not a ref.
    const ref = (await (await b.go("/api/member/hours")).json<Mine>()).waiting[0].ref, before = hf.sent.length;
    expect((await a.post("/api/member/hours/undo", { ref })).status).toBe(404);
    expect((await a.post("/api/member/hours/undo", { ref: WAIT_B })).status).toBe(404);
    expect((await a.post("/api/member/hours/undo", { ref, contact: CONTACT_B })).status).toBe(400);
    expect(hf.sent).toHaveLength(before);
    expect(((await b.post("/api/member/hours/undo", { ref })).body as unknown as Mine).waiting).toEqual([]);
    expect(hf.people[CONTACT_A].waiting.map((w) => w.id)).toContain(WAIT_A);
    const log = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'member.hours'").all<{ detail: string }>()).results.map((r) => r.detail);
    expect(log).toEqual(["sent, account, agreed to the volunteer policies", "taken back, account"]);
  });

  it("the certificate carries their approved hours in the days asked for, and no others", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bea@example.org");
    const words = async (p: string) => pdfWords(new Uint8Array(await (await a.go(`/api/member/hours/certificate/${p}.pdf`)).arrayBuffer())).words;
    const all = await words("all");
    expect(all).toContain("Ann Example");
    expect(all).toContain("7.25 hours of volunteer service");
    expect(all).toContain("Pantry Day");
    expect(all).toContain("Filed papers");
    expect(all).not.toMatch(/ANN'S WORK|Not this one|LEAK|Staff|Longo|leak@/);
    expect(await words("2026")).toContain("3 hours of volunteer service");
    expect(await words("2025-05-01_2025-05-31")).toContain("4.25 hours of volunteer service");
    expect((await a.go("/api/member/hours/certificate/2024.pdf")).status).toBe(404);
    for (const p of ["nope.pdf", "2026", CONTACT_B, `${CONTACT_B}.pdf`, "2026-05-01_2026-01-01.pdf"]) expect((await a.go(`/api/member/hours/certificate/${p}`)).status, p).toBe(400);
    expect((await b.go("/api/member/hours/certificate/all.pdf")).status, "waiting hours make no certificate").toBe(404);
    hf.more = true;
    expect(await words("all")).toContain("Older hours are on record too");
  });

  it("an answer for someone else is refused, and signed out gets nothing", async () => {
    salesforce();
    const a = await join(CONTACT_A, "ann@example.org");
    hf.answerFor = CONTACT_B;
    expect((await a.go("/api/member/hours")).status).toBe(502);
    expect((await a.go("/api/member/hours/certificate/all.pdf")).status).toBe(502);
    expect((await a.post("/api/member/hours", { ...ENTRY, agree: TERMS })).status).toBe(502);
    const out = new Browser(e);
    for (const p of ["/hours", "/hours/certificate/all.pdf"]) expect((await out.go(`/api/member${p}`)).status, p).toBe(401);
    for (const p of ["/hours", "/hours/undo"]) expect((await out.post(`/api/member${p}`, ENTRY)).status, p).toBe(401);
  });
});

describe("the board's own pages: only for someone on the board, as themselves", () => {
  const B = "/api/member/board", on = makeEnv({ ...e, BOARD_ACCOUNTS: "1", BOARD_WRITTEN_CONSENT: "1" }), off = makeEnv({ ...e, BOARD_ACCOUNTS: "0" }), noConsent = makeEnv({ ...e, BOARD_ACCOUNTS: "1", BOARD_WRITTEN_CONSENT: "0" });
  const MEET = "a5AWK000001MEET1AA", ITEM = "a5BWK000001ITEM1AA", MOT = "a5CWK000001MOTN1AA", CONSENT = "a5CWK000001CNST1AA", TASK = "a5EWK000001TASK1AA", MSG = "a5FWK000001MESG1AA", S1 = "a5DWK000001SEAT1AA", S2 = "a5DWK000001SEAT2AA", T = "2027-01-05T15:00:00.000Z";
  let calls: { route: string; body: Record<string, unknown> }[] = [], reads: string[] = [], answerFor: string | null = null, refuse: [number, string] | null = null, onBoard = true;
  const roles = { secretary: false, chair: false, responder: false, seatId: S1, votes: true };
  const seats = [S1, S2].map((id, k) => ({ id, name: `Director ${k ? "Two" : "One"}`, office: null, type: "Director", voting: true, active: true, verified: true, open: true, personId: k ? CONTACT_B : CONTACT_A, person: "Leak Person", email: "leak@example.org" }));
  const motion = (more: Record<string, unknown>) => ({ id: MOT, ref: "M-1", way: "Meeting", meetingId: MEET, itemId: ITEM, wording: "RESOLVED, sample", movedById: S1, secondedById: S2, state: "Open", inOffice: 2, votes: [], answered: [S2], mine: null, note: "SECRET-NOTE", ...more });
  const written = motion({ id: CONSENT, ref: "M-2", way: "Written", meetingId: null, state: "Open" });
  const head = { id: MEET, ref: "BM-1", title: "Winter meeting", kind: "Quarterly", status: "In session", startsAt: T, minutes: 60, place: "Zoom", zoom: true, minutesStatus: "Draft", minutesVersion: 0 };
  const item = { id: ITEM, topic: "A map board", asked: [S1], done: 0, motion: null, revision: 1, cycleId: "a5GWK000001CYCL1AA" };
  const task = { id: TASK, ref: "BT-1", kind: "Review", itemId: ITEM, item: "A map board", seatId: S1, mine: true };
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", body = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), route = u.pathname.slice(BOARD_BASE.length + 1), contactId = answerFor ?? (get ? u.searchParams.get("contact") : String(body.contact));
    if (get) reads.push(`${route}?${u.searchParams.toString()}`); else calls.push({ route, body });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    const mine = [{ kind: "sign", id: CONSENT, title: "M-2", due: null }, { kind: "review", id: ITEM, title: "A map board", due: null }];
    if (route === "me") return json({ contactId, onBoard, mine });
    if (!onBoard) return json({ error: "not_on_board" }, 403);
    if (route === "home") return json({ contactId, roles, seats, meetings: [head], written: [written], items: [item], tasks: [task], replied: [], chat: { total: 1, news: 1, lastAt: T }, mine });
    if (route === "meeting") return json({ contactId, ...head, seen: T, inOffice: 2, quorumNeeded: 2, agenda: newAgenda(), attendance: [{ seatId: S1, state: "Present" }], motions: [motion({})], replies: [], tasks: [], items: [item], seats, roles });
    if (route === "item") return json({ contactId, ...item, tasks: [task], motions: [written], meetings: [head], seats, roles });
    if (route === "chat") return json({ contactId, messages: [{ id: MSG, text: "Hello", seatId: S2, at: T, mine: false, contact: CONTACT_B }], total: 1, seats, roles });
    if (route === "people") return json({ contactId, roles, people: seats.map((s, k) => ({ ...s, title: k ? "Treasurer" : null, bio: k ? "Walks far." : null, termEnd: "2027-12-31", mine: !k, photo: k ? "069WK0000000BOPAAA" : null, phone: "555-0100" })) });
    if (route === "yours") return json({ contactId, roles, meetings: [{ id: MEET, title: "Winter meeting", startsAt: T, state: "Present", how: "Zoom", note: "SECRET-NOTE" }], votes: [
      { id: MOT, way: "Meeting", wording: "RESOLVED, sample", state: "Closed", result: "Carried", vote: "For", at: T, meetingId: MEET, meeting: "Winter meeting", itemId: ITEM, item: "A map board", seatId: S1 },
      { id: CONSENT, way: "Written", wording: "RESOLVED, other", state: "Open", result: null, vote: "Signed", at: T, meetingId: null, meeting: null, itemId: null, item: null }] });
    if (route === "owners") return json({ contactId, owners: [{ id: "005WK000001OWNR1AA", name: "Sam Sample", email: "leak@example.org" }] });
    if (route === "run/host") return json({ contactId, url: "https://us06web.zoom.us/s/93000000001?zak=HOST-KEY", pass: "123456" });
    return json({ contactId, id: MEET });
  };
  const world = () => { boardFake = fake; salesforce(); };
  beforeEach(() => { calls = []; reads = []; answerFor = null; refuse = null; onBoard = true; Object.assign(roles, { secretary: false, chair: false }); });
  type Home = { meetings: { id: string }[]; items: { id: string }[]; written: { id: string }[]; tasks: { id: string }[]; mine: { kind: string }[]; seats: Record<string, unknown>[] };
  const homeOf = async (b: Browser) => (await b.go(B)).json<Home>();
  const key = { "X-WCF-Save": "press-0000000000000001" };

  it("needs a sign-in, isn't there while the switch is off, and tells anyone else only that they aren't on the board", async () => {
    world();
    for (const p of ["", "/me", "/chat/60"]) expect((await new Browser(on).go(`${B}${p}`)).status, p).toBe(401);
    const shut = await join(CONTACT_A, "ann@example.org", off);
    for (const p of ["", "/me", "/chat/60"]) expect((await shut.go(`${B}${p}`)).status, p).toBe(404);
    expect((await shut.post(`${B}/say`, { text: "x" })).status).toBe(404);
    expect(reads).toEqual([]);
    onBoard = false;
    const b = await join(CONTACT_B, "bo@example.org", on);
    expect(await (await b.go(`${B}/me`)).json()).toEqual({ onBoard: false, mine: [] });
    const no = await b.go(B);
    expect([no.status, await no.json()]).toEqual([403, { error: "not_on_board" }]);
  });

  it("asks only as whoever is signed in, and gives no Salesforce id and nobody's record", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", on), h = await homeOf(a), m = await (await a.go(`${B}/meeting/${h.meetings[0].id}`)).json(), i = await (await a.go(`${B}/item/${h.items[0].id}`)).json(), c = await (await a.go(`${B}/chat/60`)).json();
    expect(reads).toEqual([`home?contact=${CONTACT_A}`, `meeting?contact=${CONTACT_A}&id=${MEET}`, `item?contact=${CONTACT_A}&id=${ITEM}`, `chat?contact=${CONTACT_A}&n=60`]);
    for (const x of [h, m, i, c]) expect(unsealed(x)).not.toMatch(/WK0|WK1|003|Leak Person|leak@|SECRET-NOTE|verified|personId/);
    expect(h.seats.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(h.written).toHaveLength(1);
    // Nothing in a request can say who is asking.
    expect((await a.go(`${B}?contact=${CONTACT_B}`)).status).toBe(400);
    for (const extra of [{ contact: CONTACT_B }, { seatId: S2 }, { seat: "s2" }]) expect((await a.post(`${B}/vote`, { ref: h.written[0].id, vote: "For", ...extra })).status).toBe(400);
    expect(calls).toEqual([]);
    answerFor = CONTACT_B;
    expect((await a.go(B)).status).toBe(502);
  });

  it("shows who is on the board and their own record, asked for as themselves, with no Salesforce id, email or phone number", async () => {
    world();
    const shut = await join("003WK0000000CCCCCC", "cy@example.org", off);
    for (const p of ["/people", "/yours"]) expect([(await new Browser(on).go(`${B}${p}`)).status, (await shut.go(`${B}${p}`)).status], p).toEqual([401, 404]);
    expect(reads).toEqual([]);
    const a = await join(CONTACT_A, "ann@example.org", on), b = await join(CONTACT_B, "bo@example.org", noConsent);
    const folk = await (await a.go(`${B}/people`)).json<{ people: Record<string, unknown>[] }>(), yours = await (await a.go(`${B}/yours`)).json<{ votes: { way: string; vote: string }[]; meetings: unknown[] }>();
    expect(reads).toEqual([`people?contact=${CONTACT_A}`, `yours?contact=${CONTACT_A}`]);
    for (const x of [folk, yours]) expect(unsealed(x)).not.toMatch(/WK0|WK1|003|069|Leak Person|leak@|SECRET-NOTE|555-|verified|personId|account/);
    expect(folk.people.map((p) => [p.id, p.name, p.title, p.bio, p.mine, !!p.photo])).toEqual([["s1", "Director One", null, null, true, false], ["s2", "Director Two", "Treasurer", "Walks far.", false, true]]);
    expect([yours.votes.map((v) => v.vote), yours.meetings.length]).toEqual([["For", "Signed"], 1]);
    // A photo's ref opens for whoever it was made for, and for nobody else.
    expect((await b.go(`/api/member/photo/of/${String(folk.people[1].photo)}`)).status).toBe(404);
    for (const p of ["/people", "/yours"]) {
      expect((await a.go(`${B}${p}?contact=${CONTACT_B}`)).status, p).toBe(400);
      answerFor = CONTACT_B;
      expect((await a.go(`${B}${p}`)).status, p).toBe(502);
      answerFor = null;
    }
    expect((await (await b.go(`${B}/yours`)).json<{ votes: { way: string }[] }>()).votes.map((v) => v.way)).toEqual(["Meeting"]);
    onBoard = false;
    for (const p of ["/people", "/yours"]) expect((await b.go(`${B}${p}`)).status, p).toBe(403);
  });

  it("changes only their own bio, and only the Chair or the Secretary changes anyone else's", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", on);
    for (const extra of [{ id: S2 }, { seatId: S2 }, { contact: CONTACT_B }, { title: "Chair" }]) expect((await a.post(`${B}/bio`, { bio: "Mine", ...extra })).status).toBe(400);
    expect((await a.post(`${B}/bio`, { bio: "x".repeat(5001) })).status).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${B}/bio`, { bio: "I walk on Sundays." })).status).toBe(200);
    expect(calls).toEqual([{ route: "bio", body: { contact: CONTACT_A, bio: "I walk on Sundays." } }]);
    expect((await a.post(`${B}/run/about`, { id: "s2", title: null, bio: null })).status).toBe(409);
    roles.secretary = true;
    const folk = await (await a.go(`${B}/people`)).json<{ people: { id: string }[] }>();
    expect((await a.post(`${B}/run/about`, { id: folk.people[1].id, title: "Treasurer", bio: null })).status).toBe(200);
    expect(calls.at(-1)).toEqual({ route: "run/about", body: { contact: CONTACT_A, id: S2, title: "Treasurer", bio: null } });
    // The invitation to an account stays with staff.
    expect((await a.post(`${B}/run/invite`, { id: folk.people[1].id, confirm: true })).status).toBe(404);
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.board' ORDER BY id").all<{ detail: string }>()).results;
    expect(rows[0].detail).toBe("changed their bio");
    expect(JSON.stringify(rows)).not.toMatch(/Sundays|Treasurer/);
  });

  it("takes only refs made for this member: never someone else's, a Salesforce id or a seat", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", on), b = await join(CONTACT_B, "bo@example.org", on), hers = await homeOf(a), his = await homeOf(b);
    reads = [];
    for (const ref of [his.meetings[0].id, MEET, "s1"]) {
      for (const p of [`/meeting/${ref}`, `/item/${ref}`, `/meeting/${ref}/chat`, `/item/${ref}/chat`, `/meeting/${ref}/agenda.pdf`, `/meeting/${ref}/minutes.pdf`]) expect((await a.go(`${B}${p}`)).status, p).toBe(409);
      for (const [what, more] of [["plan", { plan: "Coming" }], ["here", {}], ["vote", { vote: "For" }], ["sign", { version: CONSENT_VERSION, yes: true, name: "Ann" }], ["reply", { version: 1, answer: "Looks right", note: null }], ["done", { done: true, answer: null }]] as const)
        expect((await a.post(`${B}/${what}`, { ref, ...more })).status, what).toBe(409);
      expect((await (await a.go(`${B}/say`, { body: { text: "x", item: ref }, headers: key })).json<{ error: string }>()).error).toBe("changed");
    }
    expect([reads, calls]).toEqual([[], []]);
    expect((await a.post(`${B}/plan`, { ref: hers.meetings[0].id, plan: "Coming" })).status).toBe(200);
    expect(calls).toEqual([{ route: "plan", body: { contact: CONTACT_A, id: MEET, plan: "Coming" } }]);
  });

  it("saves a vote and a signature as the signed-in person's own, with the words from the Worker, and logs neither", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", on), h = await homeOf(a), meeting = await (await a.go(`${B}/meeting/${h.meetings[0].id}`)).json<{ motions: { id: string }[] }>();
    expect((await a.post(`${B}/vote`, { ref: meeting.motions[0].id, vote: "Against" })).status).toBe(200);
    const sign = { ref: h.written[0].id, version: CONSENT_VERSION, yes: true, name: "Ann Example" };
    expect((await a.post(`${B}/sign`, { ...sign, words: "I agree to anything" })).status).toBe(400);
    expect((await a.post(`${B}/sign`, { ...sign, version: "2020-01-01" })).body.error).toBe("changed");
    expect((await a.post(`${B}/sign`, sign)).status).toBe(200);
    expect((await a.go(`${B}/say`, { body: { text: "Hello board" } })).status).toBe(400); // no key of this press
    expect((await a.go(`${B}/say`, { body: { text: "Hello board" }, headers: key })).status).toBe(200);
    expect(calls).toEqual([
      { route: "vote", body: { contact: CONTACT_A, id: MOT, vote: "Against" } }, { route: "sign", body: { contact: CONTACT_A, id: CONSENT, yes: true, name: "Ann Example", words: `${CONSENT_VERSION}: ${CONSENT_WORDS}` } },
      { route: "say", body: { contact: CONTACT_A, text: "Hello board", itemId: null, meetingId: null, saveKey: key["X-WCF-Save"] } },
    ]);
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.board' ORDER BY id").all<{ detail: string }>()).results;
    expect(rows.map((r) => r.detail)).toEqual(["answered a vote", "signed a written consent", "wrote in the board chat"]);
    expect(JSON.stringify(rows)).not.toMatch(/Against|Ann Example|Hello|RESOLVED/);
    refuse = [409, "vote_closed"];
    expect(await a.post(`${B}/vote`, { ref: meeting.motions[0].id, vote: "For" })).toEqual({ status: 409, body: { error: "vote_closed" } });
  });

  it("runs the board only as the signed-in person, only on records named to them, and logs the step alone", async () => {
    world();
    Object.assign(roles, { secretary: true });
    const a = await join(CONTACT_A, "ann@example.org", on), b = await join(CONTACT_B, "bo@example.org", on), h = await homeOf(a), his = await homeOf(b);
    const seat = h.seats[1].id as string, owner = (await (await a.go(`${B}/owners`)).json<{ owners: { id: string; name: string }[] }>()).owners;
    expect(unsealed([h, owner])).not.toMatch(/WK0|WK1|003|Leak Person|leak@|personId/);
    const run = async (what: string, body: unknown, who = a) => { const r = await who.go(`${B}/run/${what}`, { body, headers: key }); return [r.status, await r.json<Record<string, unknown>>()] as const; };
    const id = h.meetings[0].id, W = "RESOLVED, a secret motion";
    // Someone else's ref, a Salesforce id, a seat's short name: refused before Salesforce is asked, wherever it stands in the request.
    for (const bad of [his.meetings[0].id, MEET, "s1"]) for (const [what, body] of [["status", { id: bad, to: "Ended" }], ["attend", { id, seatId: bad, state: "Present", how: null }], ["motion", { way: "Meeting", meetingId: bad, wording: W }],
      ["motion", { way: "Meeting", meetingId: id, wording: W, movedById: bad }], ["assign", { id: h.items[0].id, seatIds: [seat, bad], dueOn: null }], ["outcome", { id, ownerId: bad, dueOn: null }], ["host", { id: bad }]] as const)
      expect(await run(what, body), `${what} ${bad.slice(0, 4)}`).toEqual([409, { error: "changed" }]);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { seat: "s2" }]) expect((await run("status", { id, to: "Ended", ...extra }))[0]).toBe(400);
    for (const what of ["account", "say"]) expect((await run(what, { id, contactId: CONTACT_B, open: true }))[0]).toBe(404);
    expect(calls).toEqual([]);
    expect((await run("attend", { id, seatId: seat, state: "Present", how: null }))[0]).toBe(200);
    expect((await run("outcome", { id, ownerId: owner[0].id, dueOn: "2027-02-01" }))[0]).toBe(200);
    const made = await run("motion", { way: "Meeting", meetingId: id, wording: W, movedById: seat });
    expect([made[0], unsealed(made[1])]).toEqual([200, expect.not.stringMatching(/WK0/)]);
    expect(await run("host", { id })).toEqual([200, { url: "https://us06web.zoom.us/s/93000000001?zak=HOST-KEY" }]);
    expect(calls).toEqual([
      { route: "run/attend", body: { contact: CONTACT_A, id: MEET, seatId: S2, state: "Present", how: null } }, { route: "run/outcome", body: { contact: CONTACT_A, id: MEET, ownerId: "005WK000001OWNR1AA", dueOn: "2027-02-01" } },
      { route: "run/motion", body: { contact: CONTACT_A, way: "Meeting", meetingId: MEET, wording: W, movedById: S2, saveKey: key["X-WCF-Save"] } }, { route: "run/host", body: { contact: CONTACT_A, id: MEET } },
    ]);
    // Salesforce says who runs the board, every time; and its answer has to be about the same person.
    refuse = [403, "forbidden"];
    expect(await run("status", { id, to: "Ended" })).toEqual([403, { error: "forbidden" }]);
    refuse = null;
    answerFor = CONTACT_B;
    expect((await run("status", { id, to: "Ended" }))[0]).toBe(502);
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.board' ORDER BY id").all<{ detail: string; outcome: string }>()).results;
    expect(rows.map((r) => [r.outcome, r.detail])).toEqual([["ok", `ran the board: attend, Present, ${MEET}`], ["ok", `ran the board: outcome, ${MEET}`], ["ok", `ran the board: motion, ${MEET}`], ["ok", `ran the board: host, ${MEET}`],
      ["denied", `ran the board: status, Ended, ${MEET}, not saved`], ["error", `ran the board: status, Ended, ${MEET}, not saved`]]);
    expect(JSON.stringify(rows)).not.toMatch(/HOST-KEY|secret motion|zoom\.us/);
  });

  it("writes no consent and opens none from the Secretary's pages while that switch is off, and lets them read their own draft minutes", async () => {
    world();
    Object.assign(roles, { secretary: true });
    const a = await join(CONTACT_A, "ann@example.org", noConsent), h = await homeOf(a), run = async (what: string, body: unknown) => (await (await a.go(`${B}/run/${what}`, { body, headers: key })).json<{ error?: string }>()).error;
    expect(await run("motion", { way: "Written", wording: "RESOLVED, sample" })).toBe("consent_off");
    expect(await run("open", { id: await makeRef(noConsent, CONTACT_A, CONSENT) })).toBe("consent_off");
    expect(calls).toEqual([]);
    expect(await run("open", { id: await makeRef(noConsent, CONTACT_A, MOT) })).toBeUndefined();
    expect((await a.go(`${B}/meeting/${h.meetings[0].id}/minutes.pdf`)).headers.get("content-type")).toBe("application/pdf");
  });

  it("shows no written consent while that switch is off, and never the Secretary's draft minutes", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org", noConsent), h = await homeOf(a);
    expect([h.written, h.mine.map((m) => m.kind)]).toEqual([[], ["review"]]);
    expect((await (await a.go(`${B}/me`)).json<Home>()).mine.map((m) => m.kind)).toEqual(["review"]);
    expect((await (await a.go(`${B}/item/${h.items[0].id}`)).json<{ motions: unknown[] }>()).motions).toEqual([]);
    expect((await a.post(`${B}/sign`, { ref: h.meetings[0].id, version: CONSENT_VERSION, yes: true, name: "Ann" })).body.error).toBe("consent_off");
    expect(calls).toEqual([]);
    const pdf = await a.go(`${B}/meeting/${h.meetings[0].id}/minutes.pdf`);
    expect([pdf.status, await pdf.json()]).toEqual([409, { error: "minutes_not_out" }]);
    expect((await a.go(`${B}/meeting/${h.meetings[0].id}/agenda.pdf`)).headers.get("content-type")).toBe("application/pdf");
    expect((await a.post(`${B}/room`, { ref: h.meetings[0].id })).body.error).toBe("call_off");
  });
});

describe("battle buddies: a member sees only their own buddy, and what that person chose to show", () => {
  const B = "/api/member/buddies", PATHS = ["talked", "undo", "phone"], PHOTO_ID = "069WK0000000B01AAA";
  let calls: { route: string; body: Record<string, unknown> }[] = [], answerFor: string | null = null, refuse = false, none = false, contacts: string[] = [];
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
    const route = u.pathname.slice(BUDDIES_BASE.length + 1);
    contacts.push(contact);
    if (!get) calls.push({ route, body: b });
    if (refuse) return json({ error: "changed" }, 409);
    const contactId = answerFor ?? contact;
    if (none) return json({ contactId, buddy: null });
    return json({ contactId, buddy: {
      people: [{ first: contact === CONTACT_A ? "Cal" : "Dee", initial: "Q", last: "Quimby", id: CONTACT_B, email: "cal@example.org", photo: PHOTO_ID, phone: "3525550100", recordPhone: "3525559999" }, { first: "", initial: "Z" }],
      week: "2026-12-21", talked: route === "talked", byMe: route === "talked", due: true, lesson: 9, phone: b.phone ?? null, group: "SECRET-GROUP", pressedBy: "Cal Quimby",
    } });
  };
  const world = () => { buddiesFake = fake; salesforce(); };
  beforeEach(() => { calls = []; contacts = []; answerFor = null; refuse = none = false; part[CONTACT_A] = { ...part[CONTACT_A], program: true }; part[CONTACT_B] = { ...part[CONTACT_B], program: true }; });

  it("needs a sign-in, and a volunteer or donor never reaches it", async () => {
    world();
    expect((await new Browser(e).go(B)).status).toBe(401);
    part[CONTACT_B] = { ...part[CONTACT_B], program: false };
    const b = await join(CONTACT_B, "bo@example.org");
    expect((await b.go(B)).status).toBe(404);
    for (const p of PATHS) expect((await b.post(`${B}/${p}`, p === "phone" ? { phone: null } : {})).status, p).toBe(404);
    expect(contacts).toEqual([]);
  });

  it("shows first name, last initial, a sealed photo and a number that was shared, and nothing else", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org"), d = await (await a.go(B)).json<{ buddy: { people: Record<string, unknown>[]; lesson: number } }>();
    expect(d.buddy).toMatchObject({ week: "2026-12-21", talked: false, byMe: false, due: true, lesson: 1, phone: null });
    expect(d.buddy.people).toEqual([{ name: "Cal Q.", photo: expect.any(String) as string, phone: "3525550100" }]);
    expect(JSON.stringify(d)).not.toMatch(/Quimby|example\.org|5559999|SECRET|003WK|069WK/);
    expect(contacts).toEqual([CONTACT_A]);
    none = true;
    expect(await (await a.go(B)).json()).toEqual({ buddy: null });
  });

  it("takes nothing that names a person or a group, and asks only for whoever is signed in", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await a.go(`${B}?contact=${CONTACT_B}`)).status).toBe(400);
    for (const extra of [{ contact: CONTACT_B }, { contactId: CONTACT_B }, { group: "x" }, { week: "2026-12-14" }])
      for (const p of PATHS) expect((await a.post(`${B}/${p}`, { ...(p === "phone" ? { phone: "3525550111" } : {}), ...extra })).status, p).toBe(400);
    for (const phone of ["", "12345", "1234567890", "352555011", 3525550111, "352-555-0111<b>"]) expect((await a.post(`${B}/phone`, { phone })).status, String(phone)).toBe(400);
    expect(calls).toEqual([]);
    expect((await a.post(`${B}/talked`, {})).body.buddy).toMatchObject({ talked: true, byMe: true });
    expect((await a.post(`${B}/undo`, {})).status).toBe(200);
    expect((await a.post(`${B}/phone`, { phone: "+1 (352) 555-0111" })).status).toBe(200);
    expect((await a.post(`${B}/phone`, { phone: null })).status).toBe(200);
    expect(calls).toEqual([
      { route: "talked", body: { contact: CONTACT_A } }, { route: "undo", body: { contact: CONTACT_A } },
      { route: "phone", body: { contact: CONTACT_A, phone: "3525550111" } }, { route: "phone", body: { contact: CONTACT_A, phone: null } },
    ]);
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.buddy' ORDER BY id").all<{ detail: string }>()).results;
    expect(rows.map((x) => x.detail)).toEqual(["talked this week", "talked taken back", "number shown", "number hidden"]);
    // Without the time: now and then its digits hold a 555.
    expect(JSON.stringify(rows.map((x) => ({ ...x, at: 0 })))).not.toMatch(/555|Cal|SECRET/);
  });

  it("refuses an answer that is about someone else, and says when the buddy changed first", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    answerFor = CONTACT_B;
    expect((await a.go(B)).status).toBe(502);
    expect((await a.post(`${B}/talked`, {})).status).toBe(502);
    answerFor = null;
    refuse = true;
    const r = await a.post(`${B}/talked`, {});
    expect([r.status, r.body.error]).toEqual([409, "buddy_changed"]);
  });
});

describe("booking a time: a member reaches only their own", () => {
  const B = "/api/member/booking", open = { ...e, MEMBER_BOOKING: "1" }, KIND = "a6AWK0000000001AAA", SET_A = "a6BWK00000000A1AAA", SET_B = "a6BWK00000000B1AAA", ASKED_A = "a6BWK00000000A2AAA", ASKED_B = "a6BWK00000000B2AAA";
  const AT = "2099-01-06T15:00:00Z", LINK = "https://us06web.zoom.us/j/12345678901?pwd=made.1", LOGIN = "005WK000000BOOKHAA", GOOD = ["Wed PM", "Mon AM"];
  let calls: { route: string; contact: string; body: Record<string, unknown>; query: Record<string, string> }[] = [], answerFor: string | null = null, refuse: [number, string] | null = null, hostKey = "";
  const fake = (u: URL, init?: RequestInit): Response => {
    const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), q = Object.fromEntries(u.searchParams), contact = get ? q.contact ?? "" : String(b.contact), route = u.pathname.slice(BOOKING_BASE.length + 1);
    calls.push({ route, contact, body: b, query: q });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    const a = contact === CONTACT_A, row = { kindId: KIND, name: "Volunteering call", how: "zoom", minutes: 30, good: ["Mon AM", "Wed PM", "Someday"], link: LINK, note: `Note of ${a ? "A" : "B"}.`, host: hostKey, hostLogin: LOGIN, hostFirst: "Pat", hostName: "Pat Staff", email: "leak@example.org" };
    return json({
      contactId: answerFor ?? contact, kinds: [{ id: KIND, name: "Volunteering call", about: "Events.", how: "phone", minutes: 30, track: "community" }, { id: "odd" }],
      bookings: [{ ...row, id: a ? ASKED_A : ASKED_B, status: "Asked", startsAt: null }, { ...row, id: a ? SET_A : SET_B, status: "Booked", startsAt: AT }, { ...row, id: "a6BWK00000000C1AAA", status: "Booked", startsAt: null }],
      hosts: [{ key: hostKey, login: LOGIN, name: "Pat Staff", takes: ["community"], hours: [{ day: 1, from: "09:00", to: "11:00" }, { day: 2, from: "11:45", to: "12:15" }] }, { key: "x", login: LOGIN, takes: ["k9"], hours: [{ day: 5, from: "09:00", to: "17:00" }] }],
      ...(get ? {} : { support: String(b.note).includes("made-up phrase") }),
    });
  };
  interface Mine { kinds: { ref: string }[]; bookings: { ref: string; state: string }[] }
  const mine = async (x: Browser) => (await x.go(B)).json<Mine>(), press = { "X-WCF-Save": "press-0000000000000001" };
  beforeEach(async () => { calls = []; answerFor = null; refuse = null; hostKey = await scheduleKey(LOGIN); bookingFake = fake; salesforce(); });

  it("shows what they can ask for, what waits and what is set, and of staff only a first name once it is set, for volunteers and donors too", async () => {
    expect((await new Browser(open).go(B)).status).toBe(401);
    expect(calls).toEqual([]);
    part[CONTACT_A] = { ...part[CONTACT_A], program: false };
    const a = await join(CONTACT_A, "ann@example.org", open), text = await (await a.go(B)).text(), d = JSON.parse(text) as Mine;
    const b = { ref: expect.any(String), name: "Volunteering call", how: "zoom", minutes: 30, good: ["Mon AM", "Wed PM"], note: "Note of A." };
    expect(d).toEqual({
      // Someone is usually there on Monday morning. Fifteen minutes on either side of noon isn't room for a call, and other teams' hours aren't these.
      kinds: [{ ref: expect.any(String), name: "Volunteering call", about: "Events.", how: "phone", minutes: 30, asked: true, usual: ["Mon AM"] }],
      bookings: [{ ...b, state: "set", startsAt: AT, who: "Pat", joinUrl: LINK }, { ...b, state: "asked", startsAt: null, who: null, joinUrl: null }],
    });
    expect(unsealed(JSON.parse(text))).not.toMatch(/Staff|community|k9|a6[AB]WK|005WK|leak|09:00|Someday/);
    expect(text).not.toContain(hostKey);
    expect(calls).toEqual([{ route: "mine", contact: CONTACT_A, body: {}, query: { contact: CONTACT_A } }]);
    answerFor = CONTACT_B;
    expect((await a.go(B)).status).toBe(502);
    part[CONTACT_A] = { ...part[CONTACT_A], program: true };
  });

  it("asks, changes and takes back as the person signed in, and never on someone else's", async () => {
    const a = await join(CONTACT_A, "ann@example.org", open), b = await join(CONTACT_B, "ben@example.org", open), his = await mine(b), hers = await mine(a), kind = hers.kinds[0].ref, form = { kind, good: GOOD, note: "  About Saturday. " };
    calls = [];
    // A ref made for someone else opens nothing, and nothing names a record, a time or a person.
    for (const [p, body] of [["", { ...form, kind: his.kinds[0].ref }], [`/${his.bookings[1].ref}/again`, { was: null, good: GOOD, note: "" }], [`/${his.bookings[0].ref}/cancel`, {}], [`/${kind}/cancel`, {}]] as const)
      expect([p, (await a.go(B + p, { body, headers: press })).status]).toEqual([p, 404]);
    expect((await a.go(`${B}/${his.bookings[0].ref}/wcf-booking.ics`)).status).toBe(404);
    for (const extra of [{ contact: CONTACT_B }, { id: SET_B }, { startsAt: AT }, { host: LOGIN }, { good: [] }, { good: ["Mon AM", "Mon AM"] }, { good: ["Someday"] }, { good: "Mon AM" }, { note: "x".repeat(501) }, { note: null }]) expect((await a.go(B, { body: { ...form, ...extra }, headers: press })).status).toBe(400);
    expect((await a.post(B, form)).status).toBe(400);   // no key of this press
    const ref = hers.bookings[1].ref;
    for (const body of [{ good: GOOD, note: "" }, { was: "soon", good: GOOD, note: "" }, { was: null, good: [], note: "" }]) expect((await a.post(`${B}/${ref}/again`, body)).status).toBe(400);
    expect((await a.post(`${B}/${ref}/cancel`, { id: SET_B })).status).toBe(400);
    for (const p of [`?contact=${CONTACT_B}`, `/${SET_B}/wcf-booking.ics`]) expect((await a.go(B + p)).status).not.toBe(200);
    expect(calls).toEqual([]);

    const saved = await a.go(B, { body: form, headers: press }), text = await saved.text();
    expect([saved.status, JSON.parse(text)]).toEqual([200, expect.objectContaining({ support: false })]);
    expect(unsealed(JSON.parse(text))).not.toMatch(/leak|Staff/);
    expect(calls.at(-1)).toMatchObject({ route: "ask", body: { contact: CONTACT_A, kind: KIND, good: ["Mon AM", "Wed PM"], note: "About Saturday.", saveKey: "press-0000000000000001" } });
    expect((await a.post(`${B}/${ref}/again`, { was: null, good: ["Fri Eve"], note: "" })).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ route: "again", body: { contact: CONTACT_A, id: ASKED_A, was: null, good: ["Fri Eve"], note: null } });
    expect((await a.post(`${B}/${hers.bookings[0].ref}/again`, { was: AT, good: ["Fri Eve"], note: "" })).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ route: "again", body: { contact: CONTACT_A, id: SET_A, was: AT } });
    expect((await a.post(`${B}/${ref}/cancel`, {})).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ route: "cancel", body: { contact: CONTACT_A, id: ASKED_A } });
    answerFor = CONTACT_B;
    expect((await a.post(`${B}/${ref}/cancel`, {})).status).toBe(502);
  });

  it("gives a file for their calendar once it is set, that says a call with WCF and nothing else", async () => {
    const a = await join(CONTACT_A, "ann@example.org", open), [set, waits] = (await mine(a)).bookings, r = await a.go(`${B}/${set.ref}/wcf-booking.ics`), text = await r.text();
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "text/calendar; charset=utf-8"]);
    expect(text).toContain("SUMMARY:Call with WCF");
    expect(text).toContain("DTSTART:20990106T150000Z");
    expect(text).not.toMatch(/Volunteering|Note of|zoom\.us|Ann|Pat/);
    expect((await a.go(`${B}/${waits.ref}/wcf-booking.ics`)).status).toBe(404);
  });

  it("logs the step and never what, when or why, says Salesforce's reason, and shows the writer the crisis lines", async () => {
    const a = await join(CONTACT_A, "ann@example.org", open), kind = (await mine(a)).kinds[0].ref, ask = (note: string) => a.go(B, { body: { kind, good: GOOD, note }, headers: { "X-WCF-Save": "press-0000000000000002" } });
    expect(await (await ask("A made-up phrase.")).json()).toMatchObject({ support: true });
    for (const code of ["closed", "already", "enough", "no_phone"]) {
      refuse = [409, code];
      const r = await ask("");
      expect([r.status, await r.json()]).toEqual([409, { error: `booking_${code}` }]);
    }
    refuse = [500, "server_error"];
    expect((await ask("")).status).toBe(502);
    const { results } = await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'member.booking%'").all<Record<string, unknown>>();
    expect(results.map((x) => [x.action, x.record_id, x.outcome, x.detail])).toEqual([["member.booking.ask", CONTACT_A, "ok", null], ["member.booking.ask", CONTACT_A, "denied", "closed"], ["member.booking.ask", CONTACT_A, "denied", "already"], ["member.booking.ask", CONTACT_A, "denied", "enough"], ["member.booking.ask", CONTACT_A, "denied", "no_phone"]]);
    expect(JSON.stringify(results)).not.toMatch(/phrase|2099|Volunteering|Mon|Pat/);
    refuse = null;
    let last = 200;
    for (let i = 0; i < 24 && last === 200; i++) last = (await ask("")).status;
    expect(last).toBe(429);
  });

  it("is closed unless WCF opened it, and My steps still opens when it can't be read", async () => {
    const a = await join(CONTACT_A, "ann@example.org");
    expect((await a.go(B)).status).toBe(404);
    expect(calls).toEqual([]);
  });
});

/** An outreach volunteer's page (WCF_MemberOutreach; Seth, Dec 31 2026): their own tasks and records, and an inquiry only while it is theirs. */
describe("an outreach volunteer's page", () => {
  const O = "/api/member/outreach";
  /** Whose each task and record is, by the letter in its Id. */
  const id = (kind: "T" | "R", contact: string, n = 1) => `a1${kind}WK00000000${n}${contact.slice(-1)}AAA`;
  const ENTRY = { day: todayEt(), how: "call", kind: "veterans", who: "Post 9", people: 4, result: "later", notes: "SECRETWORD", wants: false, reach: null };
  let calls: { route: string; body: Record<string, unknown> }[] = [], named: Set<string>, agreed: Set<string>, answerFor: string | null = null, refuse: string | null = null, reads: string[] = [];
  const page = (contact: string) => ({
    contactId: answerFor ?? contact, agreedVersion: agreed.has(contact) ? TERMS : null, agreed: agreed.has(contact), handedBy: "Pat Staff LEAK",
    tasks: [
      { id: id("T", contact), title: `Task of ${contact.slice(-1)}`, details: null, due: null, fromWcf: true, since: "2026-12-20", givenBy: "Pat Staff LEAK",
        inquiry: { reason: "Website Inquiry", name: `Writer ${contact.slice(-1)}`, phone: "(555) 010-3348", email: "writer@example.org", noCall: true, noEmail: false, message: "How can we help?", on: "2026-12-20", contactId: "003WK0000000LEAKAA", outreachId: "a0XWK0000000LEAKAA", score: 27 } },
      { id: id("T", contact, 2), title: "Unreadable", fromWcf: true, inquiry: { reason: "High-Risk Assessment", name: "LEAK Participant", phone: "LEAK" } },
    ],
    done: [], moreDone: 0, moreEntries: 0, totals: { month: { records: 1, people: 4 }, year: { records: 1, people: 4 } },
    entries: [{ id: id("R", contact), ...ENTRY, notes: `Notes of ${contact.slice(-1)}`, handledOn: null, handledBy: "Pat Staff LEAK", task: null, inquiry: false }],
  });
  const fake = (u: URL, init?: RequestInit): Response => {
    const route = u.pathname.slice(OUTREACH_BASE.length + 1), body = init?.method === "POST" ? JSON.parse(String(init.body)) as Record<string, unknown> : null, contact = String(body?.contact ?? u.searchParams.get("contact"));
    if (body) calls.push({ route, body }); else reads.push(contact);
    if (refuse) return json({ error: refuse }, 409);
    if (!named.has(contact)) return json({ error: "not_named" }, 403);
    if (route === "agree") agreed.add(contact);
    return json(page(contact));
  };
  const world = () => { outreachFake = fake; salesforce(); };
  const mine = async (b: Browser) => (await b.go(O)).json<MyOutreach>();
  beforeEach(() => { calls = []; reads = []; named = new Set([CONTACT_A, CONTACT_B]); agreed = new Set([CONTACT_A, CONTACT_B]); answerFor = refuse = null; });

  it("is each volunteer's own, without an Id, a staff name, or anyone who isn't an inquiry staff can hand over", async () => {
    world();
    expect((await new Browser(e).go(O)).status).toBe(401);
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), da = await mine(a), db = await mine(b);
    expect([da.tasks.map((t) => t.title), db.tasks.map((t) => t.title)]).toEqual([["Task of A"], ["Task of B"]]);
    expect([da.entries[0].notes, db.entries[0].notes]).toEqual(["Notes of A", "Notes of B"]);
    // They asked not to be called, so the number isn't there.
    expect(da.tasks[0].inquiry).toEqual({ reason: "Website Inquiry", name: "Writer A", phone: null, email: "writer@example.org", noCall: true, noEmail: false, message: "How can we help?", on: "2026-12-20" });
    expect(unsealed([da, db])).not.toMatch(/LEAK|a1[TR]WK|003WK|a0XWK|score|Pat Staff/);
    expect(reads).toEqual([CONTACT_A, CONTACT_B]);
  });

  it("someone else's task or record is refused before Salesforce is asked, and so is anything that names a person", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), theirs = await mine(b), own = await mine(a), task = theirs.tasks[0].ref, rec = theirs.entries[0].ref;
    for (const [step, body] of [["save", { ...ENTRY, ref: rec }], ["save", { ...ENTRY, task }], ["remove", { ref: rec }], ["done", { ref: task, done: true, note: null }], ["drop", { ref: task }], ["back", { ref: task, note: null }],
      ["remove", { ref: own.tasks[0].ref }], ["drop", { ref: own.entries[0].ref }], ["drop", { ref: id("T", CONTACT_B) }], ["remove", { ref: "made-up" }]] as const)
      expect((await a.post(`${O}/${step}`, body)).status, `${step} ${JSON.stringify(body)}`).toBe(404);
    for (const k of ["contact", "contactId", "id", "personId", "volunteer"]) for (const [step, body] of [["save", ENTRY], ["task", { title: "x", details: null, due: null }], ["agree", { agree: TERMS }], ["remove", { ref: own.entries[0].ref }]] as const)
      expect((await a.post(`${O}/${step}`, { ...body, [k]: CONTACT_B })).status, `${step} ${k}`).toBe(400);
    expect((await a.go(`${O}?contact=${CONTACT_B}`)).status).toBe(400);
    expect((await a.go(`${O}/remove`, { body: { ref: own.entries[0].ref }, write: false })).status).toBe(403);
    expect(calls).toEqual([]);
    // Their own go out under their own Contact, by the real Id.
    expect((await a.post(`${O}/done`, { ref: own.tasks[0].ref, done: true, note: null })).status).toBe(200);
    expect(calls).toEqual([{ route: "done", body: { contact: CONTACT_A, terms: TERMS, id: id("T", CONTACT_A), done: true, note: null } }]);
  });

  it("nobody else learns the page exists, and it stops the moment staff stop it", async () => {
    world();
    named = new Set([CONTACT_A]);
    const a = await join(CONTACT_A, "ann@example.org"), b = await join(CONTACT_B, "bo@example.org"), ref = (await mine(a)).tasks[0].ref;
    expect(await mine(b)).toEqual({ named: false, agreed: false, today: todayEt(), tasks: [], done: [], moreDone: 0, entries: [], moreEntries: 0, totals: { month: { records: 0, people: 0 }, year: { records: 0, people: 0 } }, support: false });
    expect(await b.post(`${O}/save`, ENTRY)).toMatchObject({ status: 403, body: { error: "not_named" } });
    named.clear();
    expect(unsealed(await mine(a))).not.toMatch(/Writer|Task of/);
    expect((await a.post(`${O}/done`, { ref, done: true, note: null })).status).toBe(403);
  });

  it("nothing but the policies until they agree to the version in force, whatever Salesforce sends", async () => {
    world();
    agreed.delete(CONTACT_A);
    const a = await join(CONTACT_A, "ann@example.org");
    expect(await mine(a)).toMatchObject({ named: true, agreed: false, tasks: [], entries: [] });
    expect((await a.post(`${O}/agree`, { agree: "2020-01-01" })).status).toBe(400);
    const r = await a.post(`${O}/agree`, { agree: TERMS });
    expect(r.body).toMatchObject({ agreed: true, tasks: [{ title: "Task of A" }] });
    expect(calls).toEqual([{ route: "agree", body: { contact: CONTACT_A, terms: TERMS, wording: WORDING } }]);
  });

  it("refuses an answer about someone else, passes on why not, and logs the step only", async () => {
    world();
    const a = await join(CONTACT_A, "ann@example.org");
    answerFor = CONTACT_B;
    expect((await a.go(O)).status).toBe(502);
    expect((await a.post(`${O}/save`, ENTRY)).status).toBe(502);
    answerFor = null;
    for (const why of ["agree_first", "task_gone", "handled", "enough", "too_many", "from_wcf"]) { refuse = why; expect(await a.post(`${O}/save`, ENTRY), why).toEqual({ status: 409, body: { error: why } }); }
    refuse = null;
    expect((await a.post(`${O}/save`, ENTRY)).status).toBe(200);
    const rows = (await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'member.outreach'").all<{ detail: string; record_id: string }>()).results;
    expect(rows.map((x) => [x.record_id, x.detail])).toEqual([[CONTACT_A, "outreach recorded"]]);
    expect(JSON.stringify(rows)).not.toMatch(/SECRETWORD|Post 9|Writer/);
  });
});
