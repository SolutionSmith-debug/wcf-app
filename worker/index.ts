// WCF web app Worker: serves the React SPA and same-origin /api/*.
//
// Sign-in: "Log in with Salesforce" (OAuth web-server flow + PKCE). Each staff member
// signs in as themselves; every data call runs in Salesforce under their own access,
// so nobody shares an admin account and Salesforce's own login rules (MFA) apply.
//
// Security posture (carried from the ITS portal template, adapted):
//  - strict security headers on every response (run_worker_first)
//  - server-side sessions, 30-minute idle + 12-hour absolute limit
//  - state-changing requests need the X-WCF-App header + same-origin Origin (CSRF)
//  - a flood of requests is turned away before the database or Salesforce is asked anything (flood.ts, sf-room.ts)
//  - all input bounds-checked; Salesforce responses re-shaped field by field
//  - audit log of sign-ins and changes, never storing notes or scores; every look at a person's scores is logged
//  - safety roles (Salesforce's WCF_AppSafety decides): high-risk flags for responders only, scores for the one
//    approved viewer, nobody opens their own participant record with a staff account
//  - members (participants) sign in separately: see member.ts
//  - staff members' own AI agents (MCP, /mcp) sign in through the app's own OAuth server, approved by a staff
//    member with the WCF App Agent permission set; never scores or safety flags: see agent-oauth.ts and mcp.ts
//  - Google Chat notices for urgent follow-ups and community posts (chat.ts) and the hourly watchdog (watch.ts) carry counts, safety roles,
//    times and job names only: never a person's name, an answer, a score or a record Id

import { Hono } from "hono";
import { accounts, accountStatus } from "./accounts";
import { SEARCHABLE, isLocalhost, useMock } from "./data";
import { handleSfError, isSfId, jsonObject, needsProfile, profilesOn, requireAppWrite, requireLogin, requireSession, source, validId, type C } from "./guard";
import { chatDaily, pollUrgent } from "./chat";
import { markAccounts } from "./account-marks";
import { intakeRemindersDaily } from "./intake-reminders";
import { pollInterest } from "./interest";
import { googleMailCallback, mailSetup } from "./google-mail";
import { bookings } from "./bookings";
import { schedules } from "./schedules";
import { googleCalendar, googleCalendarCallback, nudgeCalendar } from "./google-calendar";
import { readOutbox } from "./mail";
import { application, settlePayments } from "./application";
import { checkin } from "./checkin";
import { classDates } from "./class-dates";
import { classPeople } from "./class-people";
import { classNotes } from "./class-notes";
import { governance } from "./governance";
import { saveKey } from "./save-key";
import { staffAccess } from "./staff-access";
import { handler } from "./handler";
import { handlerStaff } from "./handler-staff";
import { dogFeeding } from "./feeding";
import { dogHealth } from "./dog-health";
import { documents } from "./documents";
import { dogs } from "./dogs";
import { impact, sponsor } from "./member-donor";
import { member } from "./member";
import { memberEvents } from "./member-events";
import { memberTable } from "./member-table";
import { eventPlan } from "./event-plan";
import { dogTag, tagPublic } from "./dog-tag";
import { eventChecklist } from "./event-checklist";
import { largeEvents } from "./large-event";
import { signup } from "./signup";
import { forum } from "./forum";
import { forumNewsHourly } from "./forum-news";
import { forumStaff } from "./forum-staff";
import { ROOM_CSP, callOpen, callPage, isRoom } from "./class-call";
import { floodGate } from "./flood";
import { forumVideo } from "./forum-video";
import { memberFood, staffFood } from "./dog-food";
import { fitness } from "./fitness";
import { workbook } from "./workbook";
import { workbookStaff } from "./workbook-staff";
import { leaderboard } from "./leaderboard";
import { leaderboardStaff } from "./leaderboard-staff";
import { workouts } from "./workouts";
import { fitnessStaff } from "./fitness-staff";
import { labs } from "./labs";
import { labsStaff } from "./labs-staff";
import { messages } from "./messages";
import { healthStudies } from "./health-studies";
import { nearby } from "./nearby";
import { access } from "./member-access";
import { photo } from "./photo";
import { picture } from "./photo-data";
import { sweepProofs } from "./proof-store";
import { lookAtRoom } from "./sf-room";
import { settleUnsure } from "./storage-unsure";
import { storageDaily } from "./storage-budget";
import { dueRemindersDaily } from "./reminders";
import { trainingSessions } from "./training-sessions";
import { trainingSessionsStaff } from "./training-sessions-staff";
import { trainingStaff } from "./training-staff";
import { dogFiles, dogLessons, isDogPath } from "./dog-lessons";
import { weeklyChecks } from "./weekly-checks";
import { tools } from "./staff-tools";
import { markDaily, mockWatch, readWatch, runWatch } from "./watch";
import { timeStaff } from "./time";
import { afterCourse } from "./postclass";
import { approvals } from "./approvals";
import { merges } from "./merge";
import { board } from "./board";
import { boardMeetings } from "./board-meetings";
import { memberBoard } from "./member-board";
import { teams } from "./teams";
import { donorMedia } from "./donor-media";
import { nextClass } from "./next-class";
import { classSetup } from "./class-setup";
import { buddies } from "./buddies";
import { memberBuddies } from "./member-buddies";
import { runClass } from "./run-class";
import { classRecords } from "./class-records";
import { formTimeMember, formTimeStaff } from "./form-time";
import { donorPages } from "./donor-pages";
import { development } from "./development";
import { grantAnswers } from "./grant-answers";
import { cards } from "./cards";
import { invoices } from "./invoices";
import { finance } from "./finance";
import { booksDaily, stripeBooks } from "./books-page";
import { books, quickbooksCallback } from "./quickbooks";
import { marketing } from "./marketing";
import { giving } from "./giving";
import { agentOAuth, agentsApi, finishAgent } from "./agent-oauth";
import { pruneAgents } from "./agent-store";
import { mcp } from "./mcp";
import { attendanceStaff } from "./attendance";
import { memberShop, shopStaff } from "./shop-control";
import { store } from "./store";
import { storeLabel } from "./store-label";
import { participants } from "./participants";
import { path } from "./path";
import { progress } from "./progress";
import { doctor } from "./doctor";
import { reach } from "./reach";
import { dogReview } from "./dog-review";
import { alerts } from "./alerts";
import { eventsStaff, volunteersStaff } from "./events-staff";
import { memberHours } from "./hours";
import { hoursLink } from "./hours-link";
import { hoursStaff } from "./hours-staff";
import { memberOutreach } from "./member-outreach";
import { outreachVolunteers } from "./outreach-volunteers";
import { memberPass } from "./member-pass";
import { todo } from "./todo";
import { teamChat } from "./team-chat";
import { profileGate, staffProfiles } from "./staff-profiles";
import { backFor, isMark, safeReturn, staffMark } from "./staff-back";
import { registrations } from "./registrations";
import { roadmap } from "./roadmap";
import { feedback } from "./feedback";
import { social } from "./social";
import { socialDaily, socialHeld, socialHook } from "./social-hook";
import { memberFeedback } from "./member-feedback";
import { memberBooking } from "./member-booking";
import { bookingReminders } from "./booking-mail";
import { inviteReminders, stopReminders } from "./invite-reminders";
import { websiteEvents } from "./website-events-routes";
import { mockMyTrack, myTrack } from "./my-track";
import { appEvents } from "./app-events";
import { eventSignups } from "./event-signups";
import { open, pkceChallenge, randomToken, seal, sha256Hex } from "./crypto";
import {
  ABSOLUTE_S, IDLE_S, audit, clearCookie, createSession, destroyByHash, loadSession, now, prune,
} from "./session";
import { OWN_RECORD, SalesforceError, authorizeUrl, exchangeCode, fetchIdentity, orgKnown, ourOrg, revoke } from "./salesforce";
import {
  OUTREACH_STATUSES, SUMMARY_PROGRAMS, WORK_FILTERS, type Env, type OutreachStatus, type SummaryProgram, type Vars, type WorkFilter,
} from "./types";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// ── Security headers ─────────────────────────────────────────────────────────
// ASSETS responses have immutable headers, so rebuild every response with a mutable
// copy (the ITS template's 2026-06-08 hotfix). Typekit is allowed for the Proxima Nova kit.
// challenges.cloudflare.com is Turnstile, the bot check on creating an account and choosing a new password: its
// script and its frame (Cloudflare's CSP guidance). The pages load it only while the check is switched on.
// youtube-nocookie.com is the player on an exercise page (src/components/LiftViews.tsx), loaded only when someone presses play.
// media-src blob: is a video staff just chose on their own device, played there to make its still (src/lib/video-still.ts).
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com; " +
  "connect-src 'self'; media-src 'self' blob:; " +
  "style-src 'self' 'unsafe-inline' https://use.typekit.net https://p.typekit.net; " +
  "font-src 'self' https://use.typekit.net; img-src 'self' data:; manifest-src 'self'; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

/** Event and product pictures come from the website's own media library (WP_SITE and WC_URL, https origins). */
function withSiteImages(csp: string, site: string | undefined): string {
  if (!site) return csp;
  try {
    const u = new URL(site);
    if (u.protocol !== "https:" || u.origin !== site.replace(/\/+$/, "")) return csp;
    return csp.replace("img-src 'self' data:", `img-src 'self' data: ${u.origin}`);
  } catch {
    return csp;
  }
}

// Frames our own Zoom room too, only where that is switched on (class-call.ts).
const withRoom = (csp: string): string => csp.replace("frame-src ", "frame-src 'self' ");

// Local dev only: Vite's React refresh needs one inline script. Never on a real host.
const CSP_LOCAL = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://localhost:*");

app.use("*", async (c, next) => {
  await next();
  const h = new Headers(c.res.headers);
  const local = isLocalhost(c.req.url);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "same-origin");
  h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // A file someone uploaded (an /api/ answer with Content-Disposition) is never run as a page, whatever is inside it.
  const path = new URL(c.req.url).pathname;
  const calls = callOpen(c.env), room = calls && isRoom(path), call = calls && callPage(path);
  h.set("X-Frame-Options", room ? "SAMEORIGIN" : "DENY");
  // The camera only for the event check-in pages, where staff scan volunteer passes (opened with a full page load), and with the microphone and
  // screen sharing for the pages that can hold the Zoom class, where that is on.
  // Location only on the member side, where a dog handler can press a button to log where they trained. The browser still asks them.
  h.set("Permissions-Policy", `camera=${call || path.startsWith("/check-in/") ? "(self)" : "()"}, microphone=${call ? "(self)" : "()"}, ${call ? "display-capture=(self), " : ""}geolocation=${path.startsWith("/member") ? "(self)" : "()"}`);
  // A dog's emergency page is for whoever has the patch, never for a search engine.
  if (path === "/tag" || path.startsWith("/api/tag/")) h.set("X-Robots-Tag", "noindex, nofollow");
  const file = path.startsWith("/api/") && h.has("Content-Disposition");
  const csp = [...new Set([c.env.WP_SITE, c.env.WC_URL])].reduce(withSiteImages, local ? CSP_LOCAL : CSP);
  h.set("Content-Security-Policy", file ? "default-src 'none'; sandbox" : room ? ROOM_CSP : calls ? withRoom(csp) : csp);
  if (path.startsWith("/api/") || path.startsWith("/auth/") || path.startsWith("/oauth/") || path === "/mcp" || path.startsWith("/.well-known/")) {
    h.set("Cache-Control", "no-store");
  }
  c.res = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers: h });
});

// After the headers, before everything else.
app.use("*", floodGate);

app.onError((err, c) => {
  console.error("worker_unhandled", err instanceof Error ? err.message : String(err));
  return c.json({ error: "internal_error" }, 500);
});

// ── helpers ──────────────────────────────────────────────────────────────────

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function redirectUri(c: C): string {
  return new URL("/auth/callback", c.req.url).toString();
}

/** With profiles on, the address waits in the session until the person has given their PIN. */
const afterLogin = async (env: Env, returnTo: string, sfUserId: string): Promise<string> => (profilesOn(env) ? "/" : backFor(env, returnTo, { sfUserId }));

// ── Sign-in ──────────────────────────────────────────────────────────────────

app.get("/auth/login", async (c) => {
  const path = safeReturn(c.req.query("return")), whose = c.req.query("for");
  // Something that isn't a mark is treated as someone else's: Home.
  const returnTo = whose === undefined ? path : isMark(whose) ? `${whose} ${path}` : "/";

  if (useMock(c.env, c.req.url)) {
    await createSession(c, {
      sfUserId: "005SAMPLE000000001", sfOrgId: "00DSAMPLE000000001", displayName: "Sample Staff",
      instanceUrl: "https://sample.my.salesforce.com",
      accessToken: "sample", refreshToken: null, returnTo,
    });
    await audit(c.env, { sfUserId: "005SAMPLE000000001", actorName: "Sample Staff", action: "login", outcome: "ok", detail: "sample-data" });
    return c.redirect(await afterLogin(c.env, returnTo, "005SAMPLE000000001"), 302);
  }

  if (!c.env.SF_CLIENT_ID || !c.env.SF_CLIENT_SECRET || !orgKnown(c.env)) return c.text("Sign-in is not configured yet.", 503);
  const state = randomToken();
  const verifier = randomToken() + randomToken(); // 86 chars, inside PKCE's 43–128
  await c.env.DB.prepare("INSERT INTO oauth_states (state_hash, verifier_enc, return_to, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(state), await seal(c.env.TOKEN_ENC_KEY, verifier), returnTo, now())
    .run();
  return c.redirect(authorizeUrl(c.env, redirectUri(c), state, await pkceChallenge(verifier)), 302);
});

app.get("/auth/callback", async (c) => {
  const fail = (why: string) => c.redirect(`/login?error=${encodeURIComponent(why)}`, 302);
  if (c.req.query("error")) return fail("cancelled");
  const code = c.req.query("code") ?? "";
  const state = c.req.query("state") ?? "";
  if (!code || !state || code.length > 2000 || state.length > 100) return fail("invalid");

  // Single-use state: DELETE ... RETURNING so a replayed callback finds nothing.
  const row = await c.env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ? RETURNING verifier_enc, return_to, created_at, agent_request")
    .bind(await sha256Hex(state))
    .first<{ verifier_enc: string; return_to: string; created_at: number; agent_request: string | null }>();
  if (!row || now() - row.created_at > 600) return fail("expired");

  try {
    const verifier = await open(c.env.TOKEN_ENC_KEY, row.verifier_enc);
    const tokens = await exchangeCode(c.env, code, redirectUri(c), verifier);
    const who = await fetchIdentity(tokens);
    if (!who.active || !ourOrg(c.env, who.orgId, tokens.instanceUrl)) {
      await revoke(c.env, tokens.accessToken);
      await audit(c.env, { sfUserId: who.userId, actorName: who.displayName, action: "login", outcome: "denied", detail: !who.active ? "inactive" : "wrong_org" });
      return fail("org");
    }
    // The second sign-in for a staff member's AI agent: its own Salesforce keys, then the agent's one-time code.
    if (row.agent_request) return c.redirect(await finishAgent(c, row.agent_request, tokens, who), 302);
    await createSession(c, {
      sfUserId: who.userId, sfOrgId: who.orgId, displayName: who.displayName,
      instanceUrl: tokens.instanceUrl, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, returnTo: row.return_to,
    });
    await audit(c.env, { sfUserId: who.userId, actorName: who.displayName, action: "login", outcome: "ok" });
    return c.redirect(await afterLogin(c.env, row.return_to, who.userId), 302);
  } catch (e) {
    await audit(c.env, { action: "login", outcome: "error", detail: e instanceof Error ? e.message : "unknown" });
    return fail("salesforce");
  }
});

app.post("/api/logout", requireAppWrite, async (c) => {
  const r = await loadSession(c);
  if (r.ok) {
    await destroyByHash(c.env, r.session.idHash);
    if (!useMock(c.env, c.req.url)) await revoke(c.env, r.session.refreshToken ?? r.session.accessToken);
    await audit(c.env, { sfUserId: r.session.sfUserId, actorName: r.session.displayName, action: "logout", outcome: "ok" });
  }
  clearCookie(c);
  return c.json({ ok: true });
});

// ── API ──────────────────────────────────────────────────────────────────────

app.get("/api/session", requireLogin, async (c) => {
  const s = c.get("session");
  const mock = useMock(c.env, c.req.url);
  return c.json({
    user: { name: s.displayName },
    // Nothing opens until the person using a shared login has given their PIN (staff-profiles.ts).
    needsProfile: needsProfile(c.env, s),
    profiles: profilesOn(c.env),
    page: await staffMark(c.env, s),
    mine: mock ? mockMyTrack(c.env) : await myTrack(c),
    org: mock ? "Sample data" : c.env.SF_ORG_LABEL,
    sampleData: mock,
    idleSeconds: IDLE_S,
    expiresAt: s.createdAt + ABSOLUTE_S,
  });
});

app.get("/api/home", requireSession, async (c) => {
  try {
    return c.json(await source(c).home());
  } catch (e) {
    return handleSfError(c, e);
  }
});

app.get("/api/work", requireSession, async (c) => {
  const f = c.req.query("filter") ?? "all";
  if (!(WORK_FILTERS as readonly string[]).includes(f)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await source(c).work(f as WorkFilter));
  } catch (e) {
    return handleSfError(c, e);
  }
});

app.get("/api/person/:id", requireSession, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    // Salesforce answers first: account details are added only for a person this user may see.
    const data = await source(c).person(id);
    data.account = await accountStatus(c.env, data.person.id);
    return c.json(data);
  } catch (e) {
    if (e instanceof SalesforceError && e.message === OWN_RECORD) {
      const s = c.get("session");
      await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "person.view", recordId: id, outcome: "denied", detail: OWN_RECORD });
    }
    return handleSfError(c, e);
  }
});

// Their profile photo, for whoever may open their page: Salesforce asks the same question again.
app.get("/api/person/:id/photo", requireSession, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    const bytes = await source(c).personPhoto(id);
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return handleSfError(c, e);
  }
});

// One person's assessment scores. View only (A.J.'s review, Dec 21 2026): Salesforce answers only for the approved score
// viewer, never for the viewer's own record. No query string at all, so there is no list, format or export form of this.
// Every look is written to the activity log: who, whose record, when, allowed or not. Never the scores themselves.
app.get("/api/scores/:id", requireSession, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  try {
    const data = await source(c).scores(id);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "scores.view", recordId: id, outcome: "ok", detail: `${data.rows.length} results` });
    return c.json(data);
  } catch (e) {
    const denied = e instanceof SalesforceError && e.code === "forbidden";
    await audit(c.env, {
      sfUserId: s.sfUserId, actorName: s.displayName, action: "scores.view", recordId: id, outcome: denied ? "denied" : "error",
      detail: e instanceof SalesforceError ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error",
    });
    return handleSfError(c, e);
  }
});

app.post("/api/outreach/:id", requireSession, requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const body = await jsonObject(c);
  if (!body) return c.json({ error: "bad_request" }, 400);
  const { status, note } = body;
  if (typeof status !== "string" || !(OUTREACH_STATUSES as readonly string[]).includes(status)) {
    return c.json({ error: "bad_status" }, 400);
  }
  if (note !== undefined && typeof note !== "string") return c.json({ error: "bad_request" }, 400);
  // Strip control characters except newline; cap at the Salesforce log line limit.
  const cleanNote = (note ?? "").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
  if (cleanNote.length > 1000) return c.json({ error: "note_too_long" }, 400);

  const s = c.get("session");
  try {
    const item = await source(c).updateOutreach(id, status as OutreachStatus, cleanNote, saveKey(c));
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.update", recordId: id, outcome: "ok", detail: status });
    return c.json({ item });
  } catch (e) {
    // "Couldn't reach them" from a page that was open while a colleague closed the follow-up: Salesforce saves nothing.
    const closed = e instanceof SalesforceError && e.apexCode === "closed";
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.update", recordId: id, outcome: closed ? "denied" : "error", detail: closed ? "closed" : e instanceof SalesforceError ? e.code : "error" });
    return closed ? c.json({ error: "closed" }, 409) : handleSfError(c, e);
  }
});

// ── Section pages ────────────────────────────────────────────────────────────

// Everyone in a WCF program, with where they stand and their app account (participants.ts).
app.route("/api/participants", participants);

// POST, not GET: the search text (a name, email or phone number) stays out of addresses, browser
// history and request logs.
app.post("/api/people", requireSession, requireAppWrite, async (c) => {
  const body = await jsonObject(c);
  const raw = body?.q;
  if (typeof raw !== "string") return c.json({ error: "bad_query" }, 400);
  const q = raw.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (!SEARCHABLE.test(q) || q.length > 80) return c.json({ error: "bad_query" }, 400);
  try {
    return c.json(await source(c).search(q));
  } catch (e) {
    return handleSfError(c, e);
  }
});

app.get("/api/resiliency", requireSession, async (c) => {
  try {
    return c.json(await source(c).resiliency());
  } catch (e) {
    return handleSfError(c, e);
  }
});

app.get("/api/k9", requireSession, async (c) => {
  try {
    return c.json(await source(c).k9());
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Systems & Governance. The app's own activity log is added only when Salesforce says the person is an admin. */
app.get("/api/summary/:program", requireSession, async (c) => {
  const program = c.req.param("program");
  const days = c.req.query("days") ?? "1";
  if (!(SUMMARY_PROGRAMS as readonly string[]).includes(program) || (days !== "1" && days !== "7")) {
    return c.json({ error: "bad_request" }, 400);
  }
  try {
    return c.json(await source(c).summary(program as SummaryProgram, days === "7" ? 7 : 1));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** A member's report of a post (worker/forum.ts) or of a private message (worker/messages.ts): its record is who reported. */
const isReport = (r: { action: string; detail: string | null }): boolean => (r.action === "member.forum" || r.action === "member.messages") && r.detail === "report";

app.get("/api/systems", requireSession, async (c) => {
  try {
    const data = await source(c).systems();
    if (data.admin) {
      const rows = await c.env.DB.prepare(
        "SELECT at, actor_name, action, record_id, outcome, detail FROM audit_log ORDER BY at DESC, id DESC LIMIT 100",
      ).all<{ at: number; actor_name: string | null; action: string; record_id: string | null; outcome: string; detail: string | null }>();
      // Who reported a community post or a private message is kept, for community moderators only (Seth, Dec 27 2026:
      // "let's keep it, but only visible to the appropriate staff"). Asked only when there is one; no answer means no.
      const reports = rows.results.some(isReport);
      const showReporter = reports && !useMock(c.env, c.req.url) && (await myTrack(c)).roles.includes("WCF_Community_Moderator");
      data.appLog = rows.results.map((r) => ({
        at: new Date(r.at * 1000).toISOString(), actor: r.actor_name, action: r.action, recordId: isReport(r) && !showReporter ? null : r.record_id, outcome: r.outcome, detail: r.detail,
      }));
      data.outbox = c.env.MAIL_MODE === "send" && c.env.MAIL_ALLOW === "*" ? null : await readOutbox(c.env);
      // The hourly watchdog's last look (labels, states and times only) and whether Google Chat notices are set up.
      data.watch = useMock(c.env, c.req.url) ? mockWatch() : await readWatch(c.env);
    }
    return c.json(data);
  } catch (e) {
    return handleSfError(c, e);
  }
});

app.get("/api/staff", requireSession, async (c) => {
  try {
    return c.json(await source(c).staff());
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** A real calendar date YYYY-MM-DD, from yesterday to about a year ahead (Salesforce checks the exact window in Eastern time). */
function okFollowUpDate(d: string, nowMs = Date.now()): boolean {
  if (!YMD.test(d)) return false;
  const t = Date.parse(`${d}T12:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) return false;
  const DAY = 86_400_000;
  return t >= nowMs - 2 * DAY && t <= nowMs + 367 * DAY;
}

app.post("/api/assign/:id", requireSession, requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const body = await jsonObject(c);
  if (!body || !("userId" in body)) return c.json({ error: "bad_request" }, 400);
  const userId = body.userId;
  if (userId !== null && (typeof userId !== "string" || !isSfId(userId))) return c.json({ error: "bad_user" }, 400);

  const s = c.get("session");
  const what = userId === null ? "unassigned" : userId === s.sfUserId ? "claimed" : "assigned";
  try {
    const item = await source(c).assign(id, userId);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.assign", recordId: id, outcome: "ok", detail: what });
    return c.json({ item });
  } catch (e) {
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.assign", recordId: id, outcome: "error", detail: e instanceof SalesforceError ? e.code : "error" });
    return handleSfError(c, e);
  }
});

app.post("/api/followup/:id", requireSession, requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const body = await jsonObject(c);
  if (!body || !("date" in body)) return c.json({ error: "bad_request" }, 400);
  const date = body.date;
  if (date !== null && (typeof date !== "string" || !okFollowUpDate(date))) return c.json({ error: "bad_date" }, 400);

  const s = c.get("session");
  try {
    const item = await source(c).followUp(id, date);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.followup", recordId: id, outcome: "ok", detail: date === null ? "cleared" : "set" });
    return c.json({ item });
  } catch (e) {
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "outreach.followup", recordId: id, outcome: "error", detail: e instanceof SalesforceError ? e.code : "error" });
    return handleSfError(c, e);
  }
});

// ── Member side (its own sessions, its own cookie) and the staff screens that manage accounts ──
member.route("/application", application);
member.route("/handler", handler);
// A dog's emergency page, insurance, training record and card (dog-tag.ts). Off unless DOG_EMERGENCY is "1".
member.route("/dog-emergency", dogTag);
member.route("/dog-health", dogHealth);
// The feeding tracker a handler keeps for their dog (feeding.ts).
member.route("/dog-feeding", dogFeeding);
// One dog food by its barcode (dog-food.ts). Off unless DOG_FOOD is "1".
member.route("/dog-food", memberFood);
member.route("/checkin", checkin);
// When they can start a class, and the place held for them (class-dates.ts). How long a form took (form-time.ts).
member.route("/class-dates", classDates);
member.route("/form-time", formTimeMember);
// One-on-one training for dog handlers: asking for a session, and the trainer's notes (training-sessions.ts).
member.route("/training-sessions", trainingSessions);
// Profile photos: their own, and those of the people whose names they see (photo.ts).
member.route("/photo", photo);
// WCF events and volunteering for every account, and whether WCF has them in a program (member-events.ts).
member.route("/", memberEvents);
// Their own table at an event, and the card the others at it may see (member-table.ts).
member.route("/table", memberTable);
// Volunteers and donors creating an account by themselves (signup.ts). Off unless SUPPORTER_SIGNUP is "1".
member.route("/signup", signup);
member.route("/hours", memberHours);
// The member community: class and graduates spaces (forum.ts). Off unless MEMBER_COMMUNITY is "1".
member.route("/forum", forum);
// "Health studies" on the same page: new studies from PubMed (health-studies.ts). Off unless HEALTH_STUDIES is "1".
member.route("/health-studies", healthStudies);
// Private messages between two classmates or two graduates (messages.ts). Off with the community, and until a super admin switches them on.
member.route("/messages", messages);
// Their workout log, and WCF's workouts, challenges and recipes (fitness.ts). Off unless MEMBER_FITNESS is "1".
member.route("/fitness", fitness);
// Their own blood work (labs.ts). Off unless MEMBER_LABS is "1".
member.route("/labs", labs);
// "Feedback": a bug report, what they think or an idea, for everyone with an account (member-feedback.ts).
member.route("/feedback", memberFeedback);
// A board member's own pages: meetings, votes, minutes, chat (member-board.ts). Off unless BOARD_ACCOUNTS is "1".
member.route("/board", memberBoard);
// "Book a time": a phone or Zoom call with WCF (member-booking.ts). Off unless MEMBER_BOOKING is "1".
member.route("/booking", memberBooking);
// Outreach volunteers: what they did, their tasks, and inquiries WCF handed over (member-outreach.ts).
member.route("/outreach", memberOutreach);
// Notes, questions and thoughts in the class and dog lessons (workbook.ts). Off unless MEMBER_WORKBOOK is "1".
member.route("/workbook", workbook);
// Their battle buddy in a Resiliency class, and "We talked this week" (member-buddies.ts).
member.route("/buddies", memberBuddies);
// The leaderboard on the Fitness page (leaderboard.ts). Off with it.
member.route("/leaderboard", leaderboard);
// Workouts they build themselves (workouts.ts), behind the same switch.
member.route("/workouts", workouts);
// "Help near you": Vet Centers and VA health care near a ZIP code, from VA's directory (nearby.ts).
member.route("/nearby", nearby);
// Their own volunteer pass for event check-in (member-pass.ts).
member.route("/pass", memberPass);
// Donors: where WCF's money goes, and sponsoring a dog, an event or an item (member-donor.ts).
member.route("/impact", impact);
member.route("/sponsor", sponsor);
// The members' shop: only for people signed in, paid for on WCF's website (shop-control.ts). Off unless MEMBER_SHOP is "1".
member.route("/shop", memberShop);
member.route("/", access);
app.route("/api/member", member);
// Messaging someone, or logging a call, from a follow-up.
app.route("/api/outreach", reach);
app.route("/api/doctor", doctor);
app.route("/api/handler-uploads", handlerStaff);
// Every dog, its heats, papers and family (dogs.ts).
app.route("/api/dogs", dogs);
// Documents that staff keep for dogs and programs, as Salesforce Files (documents.ts).
app.route("/api/documents", documents);
app.route("/api/accounts", accounts);
// Systems & Governance for Salesforce admins: limits and storage meters, the quarterly access review (governance.ts).
app.route("/api/governance", governance);
// Staff access: super admins give and take away the app's own roles for other staff (staff-access.ts).
app.route("/api/staff-access", staffAccess);
app.route("/api/profile", profileGate);
app.route("/api/staff-profiles", staffProfiles);
// Handler training: what trainers mark, and where each handler stands.
app.route("/api/training", trainingStaff);
// One-on-one training: setting a time, and the notes a handler gets after it.
app.route("/api/training-sessions", trainingSessionsStaff);
// The 3D dog: guided anatomy and first aid lessons, staff only until a vet has approved them (dog-lessons.ts).
app.route("/api/dog-lessons", dogLessons);
// The Resiliency weekly checks: questions and participants' scores (Weekly checks role only).
app.route("/api/weekly-checks", weeklyChecks);
// What donors read: where the money goes, and what they can sponsor (Donor pages role only).
app.route("/api/donor-pages/media", donorMedia);
app.route("/api/donor-pages", donorPages);
// The Fitness page, staff side: what WCF shows (any admin), and logs members chose to share (Shared workout logs role only).
app.route("/api/fitness", fitnessStaff);
// Members' blood work, for the Blood work role only (labs-staff.ts), and one dog food by its barcode for staff.
app.route("/api/labs", labsStaff);
app.route("/api/dog-food", staffFood);
// What members ask and say in the lessons, with the questions WCF keeps getting. Never a private note.
app.route("/api/workbook", workbookStaff);
app.route("/api/leaderboard", leaderboardStaff);
// After the course: printed binders and one person's certificate and check-in comparisons (postclass.ts).
app.route("/api/after-course", afterCourse);
// Staff approvals (approvals.ts) and board and committee review, roster and governance register (board.ts).
app.route("/api/approvals", approvals);
// One person, one record: possible duplicates, an approved merge, and undoing it (merge.ts).
app.route("/api/merge", merges);
app.route("/api/board", board);
// The board's meetings, votes, minutes, review items and chat, for whoever runs the board (board-meetings.ts).
app.route("/api/board-meetings", boardMeetings);
// Resiliency teams: build them by drag and drop; Salesforce keeps each team's Google Chat space in step (teams.ts).
app.route("/api/teams", teams);
// The next class: who is expected, swaps, missed sessions (next-class.ts), facilitators' notes (class-notes.ts), time on forms (form-time.ts).
app.route("/api/next-class", nextClass);
app.route("/api/run-class", runClass);
// Setting up a class: its dates, teacher, seats and emails (class-setup.ts).
app.route("/api/class-setup", classSetup);
// What happened at each class: filed by whoever taught it, checked by two others (class-records.ts).
app.route("/api/class-records", classRecords);
// Battle buddies: who in a class calls whom once a week (buddies.ts).
app.route("/api/buddies", buddies);
app.route("/api/class-notes", classNotes);
// The people in a class, for whoever runs it: a line on each, one person's page, and their intake scores (class-people.ts).
app.route("/api/class-people", classPeople);
app.route("/api/form-time", formTimeStaff);
// Quick search key, "since you were last here", one timeline per person, service dog stage moves, USPS check (staff-tools.ts).
app.route("/api/tools", tools);
// My work: everything waiting on the signed-in staff member, by track (todo.ts).
app.route("/api/todo", todo);
// Team chat: staff writing to each other, and asking a person or a responsibility for something (team-chat.ts).
app.route("/api/team-chat", teamChat);
// State registrations: what WCF filed where, and what is due next. Super admins only (registrations.ts).
app.route("/api/registrations", registrations);
// The executive roadmap: leadership and the people they pick (roadmap.ts).
app.route("/api/roadmap", roadmap);
// Feedback: everyone with the staff app sends it, any admin reads what members and staff sent (feedback.ts).
app.route("/api/feedback", feedback);
// Social messages: what people write to WCF on Facebook, Instagram and LinkedIn, read and answered by staff (social.ts).
app.route("/api/social", social);
// Class attendance and make-ups on the Resiliency page (attendance.ts).
app.route("/api/attendance", attendanceStaff);
// Staff time: My time for everyone, Spending for super admins (time.ts).
app.route("/api/time", timeStaff);
// Participant progress: average check-in scores for everyone and by cohort (progress.ts).
app.route("/api/progress", progress);
// Where people drop off: counts and days from the interest form to the end of class (path.ts).
app.route("/api/path", path);
// One service dog application: answers, files, and the contact log for its references (dog-review.ts).
app.route("/api/dog-review", dogReview);
// Store orders: the website shop's orders, printed and shipped (store.ts), and their shipping labels (store-label.ts).
app.route("/api/store", store);
app.route("/api/store", storeLabel);
// Products on the website and in the members' shop: prices, stock, pictures and where each one shows (shop-control.ts).
app.route("/api/shop", shopStaff);
// The member community for staff: moderators' waiting list, spaces, settings (forum-staff.ts).
app.route("/api/forum/video", forumVideo);
app.route("/api/forum", forumStaff);
// Alerts: each thing the daily report emails list, and the super admin settings for alerts and report emails (alerts.ts).
app.route("/api/alerts", alerts);
// Development: gifts, donors, shop, newsletter, donor map, grants, funder report (development.ts).
app.route("/api/development", development);
// The facts grant forms ask WCF for, kept up to date (grant-answers.ts).
app.route("/api/grant-answers", grantAnswers);
// Finances: money received, totals only (finance.ts).
app.route("/api/finance", finance);
// Finances: spending, read from QuickBooks (quickbooks.ts).
app.route("/api/finance/books", books);
// Card statements: what the credit cards owe and cost (cards.ts).
app.route("/api/finance/cards", cards);
// Instructor invoices, held against the records of the classes they bill for (invoices.ts).
app.route("/api/finance/invoices", invoices);
// Finances: Stripe payments put into QuickBooks (books-page.ts). Practice company only.
app.route("/api/finance/stripe", stripeBooks);
app.get("/auth/quickbooks", quickbooksCallback);
// Sending email through Google as the info address (google-mail.ts). Salesforce admins only.
app.route("/api/mail-setup", mailSetup);
app.get("/auth/google-mail", googleMailCallback);
// The Calendar page: what members booked (bookings.ts), and WCF's Google calendar (google-calendar.ts).
app.route("/api/bookings", bookings);
// Everyone's hours, time away and staff meetings on that page (schedules.ts).
app.route("/api/schedules", schedules);
app.route("/api/google-calendar", googleCalendar);
app.get("/auth/google-calendar", googleCalendarCallback);
// Ads and website results: Meta ads, Google Ads, the Google Ad Grant and Google Analytics, read only (marketing.ts).
app.route("/api/marketing", marketing);
// Giving histories, "is this a gift?", and the thank-you list and rules (giving.ts).
app.route("/api/giving", giving);
// Event check-in from a staff phone, volunteer hours, and finding volunteers by skill (events-staff.ts).
app.route("/api/events", eventsStaff);
app.route("/api/volunteers", volunteersStaff);
// Hours for work outside an event: staff approve them, and a volunteer without an account logs them from a link.
app.route("/api/volunteer-hours", hoursStaff);
app.route("/api/hours-link", hoursLink);
// The link in a daily reminder that stops it, without a sign-in (invite-reminders.ts).
app.route("/api/stop-reminders", stopReminders);
// Senior volunteers with a page of their own to record outreach: staff name them, give them tasks and read it (outreach-volunteers.ts).
app.route("/api/outreach-volunteers", outreachVolunteers);
// What someone sees after scanning the code on a dog's vest patch, without a sign-in (dog-tag.ts).
app.route("/api/tag", tagPublic);
// Website events: post, take down and archive events on warriorschoice.org (website-events-routes.ts).
app.route("/api/website-events", websiteEvents);
// App events: which events the app shows to volunteers, donors and members (app-events.ts).
app.route("/api/app-events", appEvents);

// Event sign-ups: who signed up for which events, and staff notes on how it went (event-signups.ts).
app.route("/api/event-signups", eventSignups);
// One event: the door, costs and results; in a large event also its tables and who does what (event-plan.ts).
app.route("/api/event-plan", eventPlan);
// A large event such as the gala: several events planned together (large-event.ts).
app.route("/api/large-events", largeEvents);
app.route("/api/event-checklist", eventChecklist);

// Staff members' own AI agents: sign-in (agent-oauth.ts), their connections, and the MCP endpoint (mcp.ts).
app.route("/api/agents", agentsApi);
app.route("/", agentOAuth);
app.route("/mcp", mcp);

// Messages to WCF's Facebook Page and Instagram account, sent here by Meta and signed (social-hook.ts).
app.route("/hooks/meta", socialHook);

app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

// The 3D app's own files, behind the staff sign-in. Before the static files below, which anyone can load.
app.all("*", (c, next) => (isDogPath(c.req.url) ? dogFiles(c, next) : next()));

// SPA + static assets
app.get("*", async (c) => {
  // Zoom's screen isn't there at all where the class can't open in the app.
  if (isRoom(c.req.path) && !callOpen(c.env)) return c.text("Not found", 404);
  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (!/^\/finance(\/|$)/.test(c.req.path)) return res;
  // Browsers keep nothing of a page that shows QuickBooks figures: Intuit's security rules ask for it.
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, headers });
});

/** The clean-up run, the hourly watchdog and community email, and every minute (new urgent follow-ups, new interest forms, the daily account reminder, new accounts). Keep in step with wrangler.jsonc. */
const DAILY = "0 9 * * *";
const HOURLY = "7 * * * *";

/** One job failing never stops the next. */
async function step(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.error("scheduled_failed", name, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  }
}

export default {
  fetch: app.fetch,
  scheduled: async (ctl: ScheduledController, env: Env) => {
    if (ctl.cron === DAILY) {
      await step("prune", () => prune(env));
      await step("agents", () => pruneAgents(env));
      await step("storage", () => storageDaily(env));
      await step("proofs", () => sweepProofs(env));
      await step("unsure", () => settleUnsure(env));
      await step("reminders", async () => { await dueRemindersDaily(env); });
      await step("chat", () => chatDaily(env));
      await step("mark", () => markDaily(env));
      await step("books", () => booksDaily(env));
      await step("social", () => socialDaily(env));
    } else if (ctl.cron === HOURLY) {
      await step("prune", () => prune(env));
      await step("watch", () => runWatch(env));
      await step("news", async () => { await forumNewsHourly(env); });
      await step("calendar", () => nudgeCalendar(env));
      await step("bookings", () => bookingReminders(env));
      await step("intake", async () => { await intakeRemindersDaily(env); });
      // Dog record reminders again, if the 09:00 run couldn't read who is due: each email goes only on its own day, so
      // tomorrow's run can't make up for it. Never before that run, so the hour the emails go out stays the same.
      if (new Date(ctl.scheduledTime).getUTCHours() >= 10) await step("reminders", async () => { await dueRemindersDaily(env); });
    } else {
      // Urgent follow-ups first: they matter most if the run is cut short.
      await step("urgent", () => pollUrgent(env));
      await step("social", () => socialHeld(env));
      await step("interest", () => pollInterest(env));
      await step("invites", async () => { await inviteReminders(env); });
      await step("accounts", async () => { await markAccounts(env); });
      // How much of Salesforce's calls for the day are used, every 5 minutes.
      if (new Date(ctl.scheduledTime).getUTCMinutes() % 5 === 0) await step("room", () => lookAtRoom(env));
      // Paid applications whose browser never came back, every 10 minutes.
      if (new Date(ctl.scheduledTime).getUTCMinutes() % 10 === 0) await step("payments", () => settlePayments(env));
    }
  },
} satisfies ExportedHandler<Env>;

/** For the test that knocks on every address (test/front-door.test.ts). */
export { app };
