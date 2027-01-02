// Accessibility check (WCAG 2.2 A/AA + best practice) with axe-core, light and dark mode,
// against the running app in sample-data mode. Also checks there is no sideways
// scrolling at 320 px (reflow), and that every button has room inside and around it, on a computer and on a phone
// (scripts/button-space.mjs). Exits 1 on any violation.
// Usage, with DEV_MOCK=1 in .dev.vars: SAMPLE_CLOCK=1 npm run build && npx vite preview --port 5173, then: npm run a11y
// (npm run dev works too, but its pages take about three times as long to load.)
// A11Y_COLOR=light (or dark) checks one of the two, and A11Y_PART=pages, staff or member one part of the list. That is how
// CI splits the work; with neither set, everything is checked.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buttonSpace } from "./button-space.mjs";

const BASE = process.env.A11Y_BASE ?? "http://localhost:5173";
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const COLORS = ["light", "dark"].filter((c) => !process.env.A11Y_COLOR || c === process.env.A11Y_COLOR);
if (!COLORS.length) throw new Error("A11Y_COLOR is light or dark");
const PARTS = ["pages", "staff", "member"];
const PART = process.env.A11Y_PART;
if (PART && !PARTS.includes(PART)) throw new Error(`A11Y_PART is ${PARTS.join(", ")}`);
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PUBLIC = ["/login", "/privacy", "/terms", "/cookies", "/accessibility", "/is-it-wcf", "/add-to-phone", "/member/add-to-phone?phone=iphone", "/member/add-to-phone?phone=android", "/member/signin", "/member/apply", "/member/reset", "/join", "/signup", "/member/privacy", "/member/terms", "/hours", "/stop-reminders"];

/** A Tuesday next year, for a class that hasn't begun. */
const newYear = (month) => { const d = new Date(Date.UTC(new Date().getUTCFullYear() + 1, month, 1)); d.setUTCDate(1 + ((9 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10); };

const browser = await chromium.launch();
let failures = 0;
const fail = (msg) => { failures++; console.error(msg); };

/** The service dog part of the pages both programs use (src/lib/menu-parts.ts). */
const DOG_PARTS = ["/workbook?tab=faq&side=dogs", "/workbook?tab=prompts&side=dogs", "/drop-off?program=dogs"];
/** Presses a tab on the staff Member community page, as a person would, so what was opened on another tab is still there. */
const communityTab = (t, name) => t.page.locator(".sys-tabs a", { hasText: name }).click();

/** A signed-in page of its own, plus the list of pages to check. */
async function open(colorScheme, viewport) {
  const ctx = await browser.newContext({ colorScheme, viewport });
  const page = await ctx.newPage();
  // Fonts come from Adobe; skip them so the check doesn't depend on that network.
  await page.route(/typekit\.net/, (r) => r.abort());
  const go = async (path) => {
    await page.goto(BASE + path);
    await page.waitForLoadState("networkidle");
    // A quiet network isn't a drawn page yet on a busy machine. A page that never gets a heading is still checked, and fails.
    await page.waitForSelector("main h1", { timeout: 10_000 }).catch(() => {});
  };
  return { ctx, page, go };
}
/**
 * The person using the shared staff login says who they are (STAFF_PROFILES=1). The passes share one server, so whichever comes first
 * makes the profile and the others sign in to it. check looks at each form on the way.
 */
async function sayWho({ page, go }, check) {
  const fill = async (boxes) => { for (const [id, v] of Object.entries(boxes)) await page.fill(`#pp-${id}`, v); };
  const send = async () => { await page.click(".profile-form .btn-red"); await page.waitForSelector(".shell, .side, a[href^='/person/'], .profile-form .notice"); };
  const mine = { pin: "482915" };
  if (await page.$("#pp-first")) {
    await check("/ (first profile)", async () => {});
    await fill({ first: "Sam", last: "Sample", ...mine, again: mine.pin });
    await send();
    if (await page.$("#pp-pin")) await go("/");
  }
  if (!(await page.$("#pp-name"))) return;
  await check("/ (who is this)", async () => {});
  await page.click("text=First time, or forgot your PIN");
  await page.waitForSelector("#pp-secret");
  await check("/ (set your PIN)", async () => {});
  await fill({ name: "Sample", secret: "12345678", pin: "111111", again: "111111" });
  await send();
  await check("/ (set your PIN, refused)", async () => {});
  await page.click("text=I have a PIN");
  await fill({ name: "Sample", ...mine });
  await send();
}
async function signIn(t, check) {
  const { page, go } = t;
  await go("/auth/login?return=/");
  if (await page.$(".profile-form")) await sayWho(t, check);
  await page.waitForSelector('a[href^="/person/"]');
  const person = await page.$eval('a[href^="/person/"]', (a) => a.getAttribute("href"));
  await go("/board/reviews");
  const reviews = await page.$$eval('a[href^="/board/cycle/"]', (as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  return [...reviews, "/approvals", "/approvals?show=mine", "/approvals?show=all", "/board", ...["items", "chat", "members"].map((t) => `/board?tab=${t}`), "/board/meeting/a0XSAMPLE8800007", ...["roll", "votes", "actions", "minutes", "chat", "details"].map((t) => `/board/meeting/a0XSAMPLE8800007?tab=${t}`), "/board/meeting/a0XSAMPLE8800006?tab=minutes", "/board/meeting/a0XSAMPLE8800005?tab=votes", "/board/item/a0XSAMPLE8800009", "/board/item/a0XSAMPLE8800012", "/board/reviews", "/board/roster", "/board/register", "/", "/team-chat", "/team-chat?show=people", "/team-chat?show=groups", "/team-chat?show=me", "/team-chat?show=done", "/calendar", "/calendar?view=month", "/calendar?tab=bookings", "/calendar?tab=meetings", "/calendar?tab=hours", "/calendar?tab=team", "/calendar?tab=setup", "/calendar?tab=google", "/work", "/work?track=team", "/work?track=k9", "/work?track=leadership", "/work?filter=all", "/work?filter=mine", "/work?filter=calls", "/work?filter=unreached", "/person/003SAMPLE0000003", person, "/person/003SAMPLE0000002", "/person/003SAMPLE0000004", "/person/003SAMPLE0000005", "/person/003SAMPLE0000031", "/merge/003SAMPLE0000005/003SAMPLE0000031", "/merge/003SAMPLE0000031/003SAMPLE0000005", "/merge/a0XSAMPLE0009001", "/merge/a0XSAMPLE0009002", "/merge/a0XSAMPLE0009003", "/people", "/people?stage=invited", "/people?stage=finished&account=none", "/people?class=a0YSAMPLE000005", "/resiliency", "/resiliency?cohort=a0YSAMPLE000003", "/resiliency/teams?cohort=a0YSAMPLE000004", "/resiliency/next", "/resiliency/next?cohort=a0YSAMPLE000006", "/resiliency/setup", "/resiliency/setup/new", "/resiliency/setup/a0YSAMPLE000004", "/resiliency/setup/a0YSAMPLE000005", "/resiliency/setup/a0YSAMPLE000006", "/resiliency/setup/a0YSAMPLE000008", "/resiliency/notes?cohort=a0YSAMPLE000005", "/resiliency/people", "/resiliency/people?cohort=a0YSAMPLE000007", "/resiliency/people/a0XSAMPLE0004501", "/resiliency/people/a0XSAMPLE0004505", "/resiliency/time", "/resiliency/run", "/resiliency/run?cohort=a0YSAMPLE000005", "/resiliency/run?cohort=a0YSAMPLE000004", "/resiliency/run?cohort=a0YSAMPLE000006", "/resiliency/records", "/resiliency/records?cohort=a0YSAMPLE000003", "/resiliency/records?cohort=a0YSAMPLE000003&view=summary", "/resiliency/record?cohort=a0YSAMPLE000005&week=3", "/resiliency/record?cohort=a0YSAMPLE000005&week=2", "/resiliency/record?cohort=a0YSAMPLE000003&week=2", "/resiliency/record?cohort=a0YSAMPLE000003&week=5", "/resiliency/record?cohort=a0YSAMPLE000004&week=1", "/resiliency/brief?cohort=a0YSAMPLE000005&week=6", "/resiliency/slides?week=1", "/resiliency/slides?week=7", "/resiliency/present?week=1", "/resiliency/slideshow?week=1", "/workbook", "/workbook?side=dogs", "/workbook?tab=said", "/workbook?tab=notes", "/workbook?tab=notes&side=class&n=3", "/workbook?tab=faq", "/workbook?tab=prompts", "/workbook?tab=cues", "/drop-off", "/drop-off?since=d90", "/progress", "/progress?cohort=a0YSAMPLE000003&area=mspss&point=d30", "/progress?cohort=a0YSAMPLE000005", "/resiliency/teams?cohort=a0YSAMPLE000003", "/service-dog", "/service-dog/dogs", "/service-dog/dogs?tab=family", "/service-dog/dogs?tab=heat", "/service-dog/dogs?tab=labs", "/service-dog/dogs?tab=feeding", "/service-dog/dogs?tab=foods", "/service-dog/dogs?tab=handbook", "/service-dog/dogs?tab=food", "/blood-work", "/blood-work/003SAMPLE0000001", "/service-dog/dogs/a0XSAMPLE0009001", "/service-dog/dogs/a0XSAMPLE0009001/feeding", "/service-dog/dogs/a0XSAMPLE0009001/feeding?tab=review", "/service-dog/dogs/a0XSAMPLE0009005/feeding?tab=plan", "/service-dog/dogs/a0XSAMPLE0009010", "/service-dog/dogs/a0XSAMPLE0000102", "/service-dog/uploads", "/service-dog/uploads?show=all", "/service-dog/uploads?show=media", "/service-dog/practice", "/service-dog/practice?weeks=13", "/summary", "/summary/resiliency?days=7", "/summary/service-dog?days=7", "/summary/community?days=7", "/systems", ...["limits", "feeds", "failed", "jobs", "email", "activity", "held"].map((t) => `/systems?tab=${t}`), "/staff-access", "/staff-access?tab=profiles", "/feedback", "/feedback?tab=all", "/social", "/social?tab=numbers", "/social/a0XSAMPLE0009701", "/social/a0XSAMPLE0009707", "/social/a0XSAMPLE0009708", "/social/a0XSAMPLE0009710", "/documents", "/documents?tab=resiliency", "/documents?tab=k9", "/documents?tab=community", "/state-registrations", "/state-registrations?tab=corporate", "/state-registrations/a0XSAMPLE0009301", "/roadmap", "/roadmap?tab=dashboard", "/roadmap?tab=milestones", "/roadmap?tab=milestones&show=waits", "/roadmap?tab=completed", "/roadmap?tab=decisions", "/roadmap?tab=scorecard", "/roadmap?tab=projects", "/roadmap?tab=reviews", "/roadmap?tab=posts", "/roadmap?tab=relationships", "/roadmap?tab=signals", "/roadmap?tab=leads", "/roadmap/a0XSAMPLE0009501", "/roadmap/workbook", "/staff-access?tab=review", "/training", "/training/one-on-one", "/training/one-on-one/a0XSAMPLE0009001", "/training/one-on-one/a0XSAMPLE0009003", "/dog-lessons", "/fitness", "/fitness?tab=workouts", "/fitness?tab=challenges", "/fitness?tab=recipes", "/fitness?tab=programs", "/fitness?tab=exercises", "/fitness?tab=shared", "/fitness?tab=leaderboard", "/fitness?tab=leaderboard&event=squat&list=men", "/fitness?tab=leaderboard&event=uscgpft&list=women", "/weekly-checks", "/weekly-checks?week=3", "/weekly-checks?tab=scores", "/weekly-checks?tab=scores&cohort=a0YSAMPLE000003", "/time", "/time?week=2026-01-05", "/finance", "/finance/use", `/finance?period=${new Date().getFullYear() - 1}&source=events`, "/finance/spending", "/finance/cards", "/finance/invoices", `/finance/spending?period=${new Date().getFullYear()}&account=Insurance`, "/finance/stripe", "/finance/staff-time", "/finance/staff-time?months=18", "/store", "/store/products", "/member-community", ...["messages", "spaces", "now", "coaches", "topics", "settings"].map((t) => `/member-community?tab=${t}`), "/website-events", "/ads", "/ads?period=12m", "/app-events", "/donor-pages", "/donor-pages?tab=sponsor", "/large-events", "/large-events/a6PSAMPLE000001", "/large-events/a6PSAMPLE000001/checklist", "/large-events/a6PSAMPLE000001/summary", "/large-events/a6PSAMPLE000002/checklist", "/large-events/a6PSAMPLE000001/tables", "/large-events/a6PSAMPLE000001/costs", "/large-events/a6PSAMPLE000002", "/event-signups/701SAMPLE000013AAA", "/events/701SAMPLE000008AAA/door", "/events/701SAMPLE000008AAA/costs", "/events/701SAMPLE000007AAA/costs", "/sponsor-share", "/event-signups", "/event-signups/701SAMPLE000006AAA", "/event-signups/person/003SAMPLE0000104", "/event-signups/person/003SAMPLE0000199", "/menu", "/agents", "/agents?connect=other_user", "/check-in", "/check-in/701SAMPLE000006AAA", "/volunteers", "/volunteers?tab=hours", "/volunteers?tab=approve", "/volunteers?tab=outreach", "/volunteers/outreach/003SAMPLE0000009", "/volunteers/outreach/003SAMPLE0000103", "/volunteers/outreach/003SAMPLE0000105", "/volunteers?tab=map", "/volunteers?tab=map&where=us&area=GA", "/volunteers?tab=map&group=Tech+and+Operations&area=FL-daytona", "/volunteers?tab=map&where=county", "/volunteers?tab=map&where=county&state=all", "/volunteers?tab=map&where=county&state=MT", "/volunteers?area=FL-palm-beach&skill=Grant+Writing", "/volunteers?area=no-county", "/development", "/development/grants", "/development/grants/results", "/development/grants/asks", "/development/report?period=12m", "/development/giving", "/development/giving?year=2025", "/development/giving/003SAMPLE0000011", "/development/giving/001SAMPLE0000013", "/development/thank-yous", "/donor-geography", "/donor-geography?show=shop&level=county&months=24", "/donor-geography?state=FL", "/donor-geography?state=FL&county=12099", "/donor-geography?state=FL&county=12085", "/donor-geography?state=MT", "/alerts", "/alerts?area=Resiliency", "/alerts/settings"];
}

/** Choose a made-up picture, drawn in the page: a landscape, so it has to be framed square. */
async function pickPhoto(page, shows = ".photo-controls input[type=range]") {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 420;
    const x = c.getContext("2d");
    x.fillStyle = "#456";
    x.fillRect(0, 0, 640, 420);
    x.fillStyle = "#ddd";
    x.beginPath();
    x.arc(320, 170, 90, 0, 7);
    x.fill();
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  await page.setInputFiles("input[type=file]", { name: "me.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") });
  await page.waitForSelector(shows);
}

/** Hides the menu beside the page (or shows it again). The button keeps the focus. A phone's width has no such button. */
async function foldMenu(page, to) {
  if (page.viewportSize().width < 1000) return;
  await page.click(".menu-fold");
  await page.waitForSelector(to === "hidden" ? ".menu-fold.folded:focus" : ".menu-fold:not(.folded):focus");
}

/** Opens a group, starts arranging and pins one of its pages. */
async function arrangeMenu(page, where, group, link) {
  const menu = page.locator(where), head = menu.locator(".om-h", { hasText: group });
  if (await head.getAttribute("aria-expanded") === "false") await head.click();
  await menu.locator("[data-k=arrange], [data-k=end]").first().click();
  const pin = menu.locator(".om-group").getByRole("button", { name: `Pin ${link} to the top` });
  if (await pin.count()) await pin.click();
  await menu.locator(".om-pins .om-row").first().waitFor();
}

/** Points at an area of a map. Its box floats over the map, so nothing on the page may move or grow. */
async function pointAt({ page, go }, path, area, tip) {
  await go(path);
  await page.waitForSelector(area);
  const size = () => page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth].join(" by "));
  const before = await size();
  await page.locator(area).first().dispatchEvent("pointerover", { pointerType: "mouse" });
  await page.waitForSelector(tip);
  const floats = await page.locator(tip).evaluate((el) => getComputedStyle(el).position === "absolute");
  const after = await size();
  if (!floats || after !== before) fail(`${path}: pointing at the map moves the page (${before}, then ${after})`);
}

/** Pages that need a click or a sign-in first. Each step leaves the page ready to check, and may carry on from the one before. */
const memberSteps = (t) => [
  ["/approvals (ask form)", async () => {
    await t.go("/approvals");
    await t.page.click("text=Ask for approval");
    await t.page.selectOption(".panel.stack select", "message");
    await t.page.click("text=Send request");
    await t.page.waitForSelector(".panel.stack .error");
  }],
  ["/approvals (decide form)", async () => {
    await t.go("/approvals?show=all");
    await t.page.click(".rows .btn-line.rec");
    await t.page.waitForSelector(".detail");
  }],
  ["/merge (ready to merge)", async () => {
    await t.go("/merge/a0XSAMPLE0009001");
    await t.page.click("text=Merge these two records");
    await t.page.waitForSelector("text=Yes, merge them");
  }],
  ["/merge (undo form)", async () => {
    await t.go("/merge/a0XSAMPLE0009003");
    await t.page.click("text=Undo this merge");
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector(".stack .error");
  }],
  ["/board (planning a meeting, writing a consent)", async () => {
    await t.go("/board");
    await t.page.click("button:has-text('Plan a meeting')");
    await t.page.click("button:has-text('Write a consent')");
    await t.page.waitForSelector(".panel form");
  }],
  ["/board?tab=members (a title and bio open, and an invitation about to go)", async () => {
    // Once someone made up has signed in, their seat has an account: this one doesn't yet.
    await t.page.route("**/api/board-meetings", async (r) => { const a = await r.fetch(), j = await a.json(); j.seats[0].account = { state: "none", since: null }; await r.fulfill({ json: j }); });
    await t.page.route("**/api/board-meetings/invite", (r) => r.fulfill({ json: { to: "sample@example.org", same: ["Sample Person"] } }));
    await t.go("/board?tab=members");
    await t.page.click("main button:has-text('Invite them to their account')");
    await t.page.waitForSelector("main button:has-text('Send the invitation')");
    await t.page.locator("main button:has-text('Change title or bio')").nth(1).click();
    await t.page.waitForSelector("main .op-form textarea");
    await t.page.unroute("**/api/board-meetings");
    await t.page.unroute("**/api/board-meetings/invite");
  }],
  ["/board/meeting (changing the agenda)", async () => {
    await t.go("/board/meeting/a0XSAMPLE8800007");
    await t.page.click("button:has-text('Change the agenda')");
    await t.page.waitForSelector("main form textarea, main .agenda-edit, main fieldset");
  }],
  ["/board/meeting (writing a motion)", async () => {
    await t.go("/board/meeting/a0XSAMPLE8800007?tab=votes");
    await t.page.click("button:has-text('Write a motion')");
    await t.page.click(".chip:has-text('New words')");
    await t.page.waitForSelector("main form textarea");
  }],
  ["/board/cycle (every form open)", async () => {
    await t.go("/board/reviews");
    const reviews = await t.page.$$eval('a[href^="/board/cycle/"]', (as) => as.map((a) => a.getAttribute("href")));
    // The open review has the most forms: notes, conflicts, wording, answers.
    await t.go(reviews[1] ?? reviews[0]);
    await t.page.$$eval("details", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/board/reviews (start a review form)", async () => {
    await t.go("/board/reviews");
    await t.page.click("text=Start a review");
    await t.page.waitForSelector(".panel form");
  }],
  ["/board/roster (managing a seat)", async () => {
    await t.go("/board/roster");
    await t.page.click("li:has-text('Sample Director Two') >> text=Manage");
    await t.page.click("text=Check access");
    await t.page.waitForSelector(".panel [role=status]");
  }],
  ["/roadmap (every workstream folded)", async () => {
    await t.go("/roadmap");
    const all = t.page.locator(".rt-key .link-btn");
    if ((await all.innerText()) === "Fold all") await all.click();
  }],
  ["/roadmap (everything on the timeline, one line being updated)", async () => {
    await t.page.locator(".rt-key .link-btn").click();
    for (const more of ["Marketing calendar", "Relationships"]) await t.page.locator(".rt-pick .chip", { hasText: more }).click();
    await t.page.locator(".rt-do .link-btn").first().click();
  }],
  ["/roadmap?tab=milestones (every column, a line being edited)", async () => {
    await t.go("/roadmap?tab=milestones");
    await t.page.locator(".chip", { hasText: "Every column" }).click();
    await t.page.locator(".road-sheet .link-btn", { hasText: "Edit" }).first().click();
  }],
  ["/board/register (standard register, one open)", async () => {
    await t.go("/board/register");
    if (await t.page.$("text=Add the standard register as drafts")) {
      await t.page.click("text=Add the standard register as drafts");
      await t.page.click("text=Yes, add the standard register as drafts");
    }
    await t.page.waitForSelector(".rows .btn-line.rec");
    await t.page.click(".rows .btn-line.rec");
    await t.page.$$eval("details", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/resiliency/teams (a move not saved yet)", async () => {
    await t.go("/resiliency/teams?cohort=a0YSAMPLE000004");
    await t.page.waitForSelector(".teams-board .tmove select");
    // The passes share the sample teams: fill them evenly while someone is waiting, else move the first person.
    const fill = t.page.locator(".team-bar button:has-text('Fill teams evenly')");
    if (await fill.isEnabled()) await fill.click();
    else {
      const sel = t.page.locator(".teams-board .tmove select").first();
      const now = await sel.inputValue();
      await sel.selectOption(now === "Alpha" ? "Bravo" : "Alpha");
    }
    await t.page.waitForSelector(".tcard.moved");
  }],
  ["/resiliency/teams (saved)", async () => {
    await t.page.click(".team-bar .btn-red");
    // Saved, or (when another pass already moved the same sample people) the "changed" message.
    await t.page.waitForSelector(".notice-ok, [role=alert]");
  }],
  ["/ (quick search open, with results)", async () => {
    await t.go("/");
    await t.page.waitForSelector("#lastvisit-h");
    await t.page.keyboard.press("Control+k");
    await t.page.waitForSelector("dialog.find[open]");
    await t.page.keyboard.type("sample");
    await t.page.waitForSelector("dialog.find .find-group");
  }],
  ["/people (results while you type, no button)", async () => {
    await t.go("/people");
    await t.page.fill("#q", "o");
    await t.page.waitForSelector("#q-results .hit, .rows .hit");
    if (await t.page.locator("form.search button").count()) fail("the Search button is back");
    if (/[?#]/.test(t.page.url())) fail("the search text reached the address");
  }],
  ["/people (someone to call after the last reminder)", async () => {
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
    await t.page.route("**/api/accounts/to-call", (r) => r.fulfill({ json: { asOf: day(0), total: 3, rows: [
      { personId: "003SAMPLE0000004", name: "Alicia Moreno", phone: "(555) 010-8890", doNotContact: false, invited: day(16), last: day(1) },
      { personId: "003SAMPLE0000005", name: "Tom Okafor", phone: null, doNotContact: true, invited: day(16), last: day(1) },
      { personId: "003SAMPLE0000006", name: null, phone: null, doNotContact: false, invited: day(15), last: day(1) }] } }));
    await t.go("/people");
    await t.page.waitForSelector("text=Take off the list");
    await t.page.unroute("**/api/accounts/to-call");
  }],
  ["/people (picking who to invite to the app)", async () => {
    await t.go("/people?account=none");
    await t.page.click("text=to the app >> visible=true");
    await t.page.waitForSelector(".invite-names .check");
  }],
  ["/people (sure about the invitations)", async () => {
    await t.page.locator(".invite-names input").first().uncheck();
    await t.page.locator("button.btn-red", { hasText: "Invite" }).click();
    await t.page.waitForSelector("text=Yes, send");
  }],
  ["/people (invitations sent, and who was passed over)", async () => {
    // Answered here, so the sample people the other passes share stay without an invitation.
    await t.page.route("**/api/accounts/invite-many", (r) => {
      const { people } = r.request().postDataJSON();
      return r.fulfill({ json: { results: people.map((id, i) => ({ id, said: i === 0 ? "sent" : i === 1 ? "do_not_contact" : "same_email" })) } });
    });
    await t.page.click("text=Yes, send");
    await t.page.waitForSelector("text=Not sent");
    await t.page.unroute("**/api/accounts/invite-many");
  }],
  ["/person (invited, and the daily reminders stopped by staff)", async () => {
    await t.go("/person/003SAMPLE0000004");
    // Another pass may have invited them already: the reminders are stopped either way.
    await t.page.evaluate(async () => {
      const post = (path, body) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-WCF-App": "1" }, body: JSON.stringify(body) });
      await post("/api/accounts/invite/003SAMPLE0000004", { confirm: true });
      await post("/api/accounts/reminders/003SAMPLE0000004", { do: "stop" });
    });
    await t.go("/person/003SAMPLE0000004");
    await t.page.waitForSelector("text=Start the reminders again");
  }],
  ["/check-in (walk-in search by phone)", async () => {
    await t.go("/check-in/701SAMPLE000011AAA");
    await t.page.fill("#walkin-q", "55");
    await t.page.waitForSelector("#walkin-q >> xpath=ancestor::section//li");
  }],
  ["/large-events (adding someone to a table, while you type)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/tables");
    const add = t.page.locator("section", { has: t.page.locator("#ep-add") });
    await add.locator("input[type=search]").fill("jo");
    await add.locator("li .hit").first().waitFor();
  }],
  ["/people (menu hidden, and still hidden on the next page)", async () => {
    await t.go("/");
    await foldMenu(t.page, "hidden");
    await t.go("/people");
    if (await t.page.locator("#side-list").count() && t.page.viewportSize().width >= 1000) fail("the staff menu came back by itself on the next page");
  }],
  ["/people (menu shown again)", async () => {
    await foldMenu(t.page, "shown");
  }],
  ["/menu (arranging, a group open, a page pinned)", async () => {
    // On a phone this is the More page. On a computer the menu beside the page does the same.
    const small = t.page.viewportSize().width < 1000;
    await t.go(small ? "/menu" : "/resiliency");
    await arrangeMenu(t.page, small ? ".menu-page" : ".side", "Service dog program", "Service Dog");
  }],
  ["/ (menu as left: pinned, a group open)", async () => {
    await t.go(t.page.viewportSize().width < 1000 ? "/menu" : "/service-dog");
    if (!(await t.page.locator(".om-pins a").count())) fail("the pinned page didn't stay pinned on the next page");
  }],
  ["/person (a follow-up's form, its owner and the steps open)", async () => {
    await t.go("/person/003SAMPLE0000003");
    await t.page.click("text=Record what happened");
    await t.page.click(".follow-up .update .radios label:nth-child(2)");
    await t.page.waitForSelector("text=moves to its own list");
    await t.page.click(".fu-owner button[aria-expanded]");
    // Pressed in the page: on a small phone the summary can sit under the bottom menu while the page is still settling.
    await t.page.$eval(".program summary", (el) => el.click());
    await t.page.waitForSelector(".program[open] .steps");
  }],
  ["/calendar (one booking opened)", async () => {
    await t.go("/calendar");
    await t.page.locator(".cal-item.k-booking").first().click();
    await t.page.waitForSelector(".cal-detail");
  }],
  ["/calendar (something from Google being changed)", async () => {
    await t.go("/calendar");
    await t.page.locator(".cal-item.k-google").first().click();
    await t.page.click(".cal-detail button:has-text('Change it')");
    await t.page.waitForSelector(".cal-form");
  }],
  ["/calendar (adding something, without a name)", async () => {
    await t.go("/calendar");
    await t.page.click("text=Add to the calendar");
    await t.page.click(".cal-form button[type=submit]");
    await t.page.waitForSelector(".cal-form [role=alert]");
  }],
  ["/calendar?tab=bookings (setting a time for one, and no time for another)", async () => {
    await t.go("/calendar?tab=bookings");
    await t.page.locator(".booked button", { hasText: "Cancel it" }).first().click();
    await t.page.waitForSelector(".booked .btn-stop");
    await t.page.locator(".booked button", { hasText: "Set a time for Jordan" }).click();
    await t.page.waitForSelector(".set-time .chip");
  }],
  ["/calendar?tab=meetings (one being set up, and looking for a time)", async () => {
    await t.go("/calendar?tab=meetings");
    await t.page.click("text=Set up a meeting");
    await t.page.click(".cal-form button[type=submit]");
    await t.page.waitForSelector(".cal-form [role=alert]");
    await t.page.locator(".cal-form .takes input").first().check();
    await t.page.click("text=Find a time that works");
    await t.page.waitForSelector(".cal-form .time-days");
  }],
  ["/calendar?tab=meetings (changing one that repeats)", async () => {
    await t.go("/calendar?tab=meetings");
    await t.page.locator("button", { hasText: "Change it: Dog program" }).click();
    await t.page.waitForSelector("text=Leave out the one on");
  }],
  ["/calendar?tab=hours (another day, and time away)", async () => {
    await t.go("/calendar?tab=hours");
    await t.page.locator("button", { hasText: "Add hours" }).first().click();
    await t.page.click("text=Add time away");
  }],
  ["/calendar?tab=setup (what can be booked, and closing a time)", async () => {
    await t.go("/calendar?tab=setup");
    await t.page.click("text=Add something to book");
    await t.page.click(".cal-form button[type=submit]");
    await t.page.waitForSelector(".cal-form [role=alert]");
    await t.page.click("text=Close a time");
  }],
  ["/team-chat?show=groups (a task being added, and another talk's history)", async () => {
    await t.go("/team-chat?show=groups");
    await t.page.locator(".tc-item:has(.tc-tasks li + li) button:has-text('History')").first().click();
    await t.page.waitForSelector(".tc-history");
    await t.page.locator("button:has-text('Add a task')").first().click();
    await t.page.waitForSelector(".tc-item .tc-reply .tc-what");
  }],
  ["/team-chat (what happened on All staff)", async () => {
    await t.go("/team-chat");
    await t.page.click(".chip:has-text('Activity')");
    await t.page.waitForSelector("ol.tc-list");
  }],
  ["/team-chat?show=me (asking for something, and a conversation opened from the list of tasks)", async () => {
    await t.go("/team-chat?show=me");
    await t.page.click("#write-todo");
    await t.page.waitForSelector(".panel.fold[open] select");
    await t.page.locator("button:has-text('Show the conversation')").first().click();
    await t.page.waitForSelector(".tc-inside h3");
  }],
  ["/people (one step picked)", async () => {
    await t.go("/people");
    await t.page.click(".chip:has-text('Invited to intake')");
    if (!t.page.url().endsWith("?stage=invited")) fail("the step picked isn't in the address");
    if (await t.page.locator("[aria-labelledby=everyone] .stage-rows > li").count() !== 3) fail("the list of participants isn't narrowed to one step");
  }],
  ["/person (timeline, filtered)", async () => {
    await t.go("/person/003SAMPLE0000002");
    await t.page.waitForSelector(".timeline .tl-row");
    await t.page.click(".timeline .chip:has-text('Follow-ups')");
  }],
  ["/service-dog/application (contact form and health answers open)", async () => {
    await t.go("/service-dog/application/a0ZSAMPLE000001");
    await t.page.click(".dr-refs .btn-line");
    await t.page.click('.dr-refs button[type="submit"]');
    await t.page.waitForSelector(".dr-refs .error");
    await t.page.click("text=Show health answers");
    await t.page.waitForSelector("#health ~ *, [aria-labelledby=health] .dr-section");
  }],
  ["/service-dog/application (approve form)", async () => {
    await t.go("/service-dog/application/a0ZSAMPLE000001");
    await t.page.click(".dr-move button:has-text('Approve')");
    await t.page.waitForSelector(".move-form textarea");
  }],
  ["/service-dog (move stage form)", async () => {
    await t.go("/service-dog");
    await t.page.click("button:has-text('Move or close')");
    await t.page.waitForSelector(".move-form textarea");
  }],
  ["/service-dog (closing an application, without a note yet)", async () => {
    await t.go("/service-dog");
    await t.page.click("button:has-text('Move or close')");
    await t.page.click(".move-form label:has-text('reach them')");
    await t.page.click(".move-form .btn-stop");
    await t.page.waitForSelector(".move-form .error");
  }],
  ["/service-dog?stage=Withdrawn (putting one back)", async () => {
    await t.go("/service-dog?stage=Withdrawn");
    await t.page.click("button:has-text('Put back')");
    await t.page.waitForSelector(".move-form textarea");
  }],
  ["/resiliency (USPS address check)", async () => {
    await t.go("/resiliency");
    await t.page.click(".usps button");
    await t.page.waitForSelector(".usps-result");
  }],
  ["/website-events (add form with pictures, staff)", async () => {
    await t.go("/website-events");
    await t.page.click("button:has-text('Add an event')");
    await t.page.click("button:has-text('Choose a picture')");
    await t.page.waitForSelector(".ev-grid");
  }],
  ["/website-events (someone else changed the lists, the form keeps what was typed)", async () => {
    await t.go("/website-events");
    await t.page.click("button:has-text('Add an event')");
    await t.page.fill(".ev-form input >> nth=0", "Half written");
    await t.page.fill(".ev-form input[type=date]", "2027-12-30");
    await t.page.click("button:has-text('A link to another page'), label:has-text('A link to another page')");
    // Answered here as the Worker answers when the lists moved on, so the sample lists stay as they are.
    await t.page.route("**/api/website-events/save", (r) => r.fulfill({ status: 409, contentType: "application/json", body: '{"error":"changed"}' }));
    const again = t.page.waitForResponse((r) => new URL(r.url()).pathname === "/api/website-events");
    await t.page.$eval(".ev-form", (f) => { f.noValidate = true; f.requestSubmit(); });
    await again;
    await t.page.waitForSelector("p.error[role=alert]");
    await t.page.waitForLoadState("networkidle");
    await t.page.unroute("**/api/website-events/save");
    const kept = await t.page.inputValue(".ev-form input >> nth=0", { timeout: 2000 }).catch(() => "(form gone)");
    if (kept !== "Half written") fail(`website-events: the form lost what was typed after a "changed" answer: ${kept}`);
  }],
  ["/app-events (add form, nothing filled in, staff)", async () => {
    await t.go("/app-events");
    await t.page.click("button:has-text('Add an event')");
    await t.page.waitForSelector(".ev-form");
    await t.page.$eval(".ev-form", (f) => { f.noValidate = true; f.requestSubmit(); });
    await t.page.waitForSelector(".ev-form [role=alert]");
  }],
  ["/app-events (editing an event with a picture and a link, staff)", async () => {
    await t.go("/app-events");
    await t.page.locator(".ev-row", { hasText: "Sample Benefit Dinner" }).locator("button", { hasText: "Edit" }).click();
    await t.page.waitForSelector(".ev-form");
  }],
  ["/donor-pages (adding figures, nothing filled in; donors' view open)", async () => {
    await t.go("/donor-pages");
    await t.page.click("text=Add figures");
    await t.page.waitForSelector(".dp-form");
    await t.page.locator(".dp-form button", { hasText: "Add a line" }).first().click();
    await t.page.click(".dp-form button[type=submit]");
    await t.page.waitForSelector(".dp-form [role=alert]");
    await t.page.locator(".dp-preview summary").first().click();
    await t.page.waitForSelector(".dp-preview .fund-bar");
  }],
  ["/donor-pages (publishing a draft, no approval typed)", async () => {
    await t.go("/donor-pages");
    await t.page.locator(".dp-list button", { hasText: /^Publish/ }).first().click();
    await t.page.locator("button", { hasText: "Publish to donors" }).click();
    await t.page.waitForSelector(".dp-list [role=alert]");
  }],
  ["/store (a label's prices)", async () => {
    await t.go("/store");
    await t.page.getByRole("button", { name: /^Shipping label.*order 9005/ }).click();
    await t.page.getByRole("button", { name: "See prices" }).click();
    await t.page.waitForSelector(".store-prices");
  }],
  ["/store (a label already bought, about to void)", async () => {
    await t.go("/store");
    await t.page.getByRole("button", { name: /^Shipping label.*order 8998/ }).click();
    await t.page.getByRole("button", { name: "Void label" }).click();
  }],
  ["/store (marking shipped, with a problem)", async () => {
    await t.go("/store");
    await t.page.getByRole("button", { name: /^Mark shipped.*order 9005/ }).click();
    await t.page.locator(".store-panel button[type=submit]").click();
    await t.page.waitForSelector(".store-panel .error");
  }],
  ["/store/products (adding a product, with problems)", async () => {
    await t.go("/store/products");
    await t.page.click("button:has-text('Add a product')");
    await t.page.click(".shop-form button[type=submit]");
    await t.page.waitForSelector(".shop-form .error");
  }],
  ["/store/products (changing one with sizes)", async () => {
    await t.go("/store/products");
    await t.page.locator(".shop-rows > li", { hasText: "Hoodie" }).getByRole("button", { name: /Change/ }).click();
    await t.page.waitForSelector(".shop-form .shop-offer");
  }],
  ["/donor-pages (adding an event to sponsor, with problems; donors' view open)", async () => {
    await t.go("/donor-pages?tab=sponsor");
    await t.page.click("text=Add something to sponsor");
    await t.page.waitForSelector(".dp-form select");
    await t.page.click(".dp-form button[type=submit]");
    await t.page.waitForSelector(".dp-form [role=alert]");
    await t.page.locator(".dp-preview summary").first().click();
    await t.page.waitForSelector(".dp-preview .sp-card");
  }],
  ["/donor-pages (framing a photo of a dog)", async () => {
    await t.go("/donor-pages?tab=sponsor");
    await t.page.locator(".dp-list button", { hasText: /main photo/ }).first().click();
    await t.page.waitForSelector("input[type=file]");
    await pickPhoto(t.page);
  }],
  ["/donor-pages (adding a photo of what gifts pay for)", async () => {
    await t.go("/donor-pages?tab=sponsor");
    const row = t.page.locator(".dp-list > li").first();
    await row.locator("button", { hasText: /hotos and videos/ }).click();
    await pickPhoto(t.page, ".sp-picked");
    await row.locator(".sp-add input:not([type=file])").fill("New gear");
    await row.locator(".sp-add button[type=submit]").click();
    await t.page.waitForSelector(".sp-manage .sp-shot");
    await row.locator(".sp-manage button", { hasText: "Take off" }).first().click();
    await row.locator(".dp-preview summary").click();
    await t.page.waitForSelector(".sp-gallery .sp-shot");
  }],
  ["/sponsor-share (a photo, box not ticked)", async () => {
    await t.go("/sponsor-share");
    await t.page.getByLabel("Sponsor", { exact: true }).fill("Sample Hardware Co.");
    await t.page.getByLabel("Event", { exact: true }).fill("Winter Pantry Day");
    await pickPhoto(t.page, ".share-photos img");
    await t.page.click("button:has-text('Download photos')");
    await t.page.waitForSelector(".error");
  }],
  ["/event-signups (a note, nothing filled in, staff)", async () => {
    await t.go("/event-signups/701SAMPLE000006AAA");
    await t.page.locator(".es-row button", { hasText: "Add a note" }).first().click();
    await t.page.waitForSelector(".es-note-form");
    await t.page.click(".es-note-form button[type=submit]");
    await t.page.waitForSelector(".es-note-form [role=alert]");
  }],
  ["/event-signups (note saved, staff)", async () => {
    await t.page.locator(".es-note-form label", { hasText: "Good job" }).click();
    await t.page.locator(".es-note-form label", { hasText: "Food and meals" }).click();
    await t.page.click(".es-note-form button[type=submit]");
    await t.page.waitForSelector(".notice-ok");
  }],
  ["/event-signups (removing a note, staff)", async () => {
    await t.go("/event-signups/person/003SAMPLE0000104");
    await t.page.locator(".es-note button", { hasText: "Remove" }).first().click();
    await t.page.waitForSelector(".es-note [role=group]");
  }],
  ["/resiliency/setup/new (dates filled in, a mistake)", async () => {
    await t.go("/resiliency/setup/new");
    await t.page.locator(".cs-weeks input").first().fill(newYear(1));
    await t.page.getByLabel("Seats").fill("0");
    await t.page.click("button:has-text('Make the class')");
    await t.page.waitForSelector("main [role=alert]");
  }],
  ["/resiliency/setup (a class just made)", async () => {
    await t.go("/resiliency/setup/new");
    await t.page.locator(".cs-weeks input").first().fill(newYear(2));
    await t.page.getByLabel("Class name").fill(`Made-up class ${Date.now()}`);
    await t.page.click("button:has-text('Make the class')");
    await t.page.waitForSelector("section[aria-labelledby=cs-steps]");
  }],
  ["/resiliency/setup/<class> (asked before seats are offered)", async () => {
    await t.go("/resiliency/setup/a0YSAMPLE000008");
    await t.page.click("button:has-text('Offer seats instead')");
    await t.page.waitForSelector(".run-ask");
  }],
  ["/resiliency/setup/<class> (asked before everyone is put in the class)", async () => {
    await t.go("/resiliency/setup/a0YSAMPLE000008");
    await t.page.click("button:has-text('Put everyone in the class')");
    await t.page.waitForSelector(".cs-who");
  }],
  ["/resiliency/setup/<class> (a new schedule, asked before everyone is emailed)", async () => {
    await t.go("/resiliency/setup/a0YSAMPLE000004");
    await t.page.click("button:has-text('Change dates or time')");
    await t.page.getByLabel("Starts at (Eastern time)").fill("18:30");
    await t.page.click("button:has-text('Save dates and time')");
    await t.page.waitForSelector(".run-ask");
  }],
  ["/resiliency/setup/<class> (naming a teacher, asked before emails go on)", async () => {
    await t.go("/resiliency/setup/a0YSAMPLE000004");
    await t.page.click("button:has-text('Change teacher')");
    await t.page.click("button:has-text('Turn class emails on')");
    await t.page.waitForSelector(".run-ask");
  }],
  ["/resiliency/setup/<class> (its name, asked before it is taken away)", async () => {
    await t.go("/resiliency/setup/a0YSAMPLE000006");
    await t.page.click("button:has-text('Change name or seats')");
    await t.page.click("button:has-text('Take this class away')");
    await t.page.waitForSelector(".run-ask");
  }],
  ["/resiliency/run (suggested buddies, splitting a pair)", async () => {
    await t.go("/resiliency/run?cohort=a0YSAMPLE000007");
    await t.page.click("button:has-text('Suggest pairs')");
    await t.page.waitForSelector(".bud-plan");
    await t.go("/resiliency/run?cohort=a0YSAMPLE000005");
    await t.page.locator(".bud-groups .link-btn").first().click();
    await t.page.waitForSelector(".bud-groups .run-ask");
  }],
  ["/resiliency/brief (someone's turn)", async () => {
    await t.go("/resiliency/brief?cohort=a0YSAMPLE000005&week=2");
    await t.page.locator(".bud-chips .chip").first().click();
    await t.page.click("button:has-text('Set the order')");
    await t.page.waitForSelector("#speak");
  }],
  ["/workbook (writing an answer)", async () => {
    await t.go("/workbook");
    await t.page.locator(".book-entry button", { hasText: "Write an answer" }).first().click();
    await t.page.waitForSelector(".book-box select");
  }],
  ["/workbook (a question put with a new common one)", async () => {
    await t.go("/workbook?side=class");
    await t.page.locator(".book-entry button", { hasText: "We get this a lot" }).first().click();
    await t.page.selectOption(".book-box select", "new");
    await t.page.waitForSelector(".book-box input");
  }],
  ["/workbook?tab=faq (changing one, taking another off)", async () => {
    await t.go("/workbook?tab=faq");
    await t.page.locator(".book-entry button", { hasText: "Take off" }).last().click();
    await t.page.locator(".book-entry button", { hasText: "Change" }).first().click();
    await t.page.waitForSelector(".book-box textarea");
  }],
  ["/workbook?tab=prompts (a new one with problems)", async () => {
    await t.go("/workbook?tab=prompts");
    await t.page.locator("details > summary").first().click();
    await t.page.click("text=Add a prompt");
    await t.page.click(".book-box button[type=submit]");
    await t.page.waitForSelector(".book-box [role=alert]");
  }],
  ["/workbook?tab=prompts (a week's questions: one under a hidden lesson)", async () => {
    await t.go("/workbook?tab=prompts&side=class&n=5");
    await t.page.waitForSelector(".book-entry .notice-plain");
  }],
  ["/workbook?tab=prompts (a question being placed under a lesson)", async () => {
    await t.go("/workbook?tab=prompts&side=class&n=3");
    await t.page.locator(".book-entry button", { hasText: "Change" }).first().click();
    await t.page.getByLabel("Lesson it stands under").selectOption({ index: 1 });
  }],
  ["/workbook?tab=cues (a new one with problems, taking one off)", async () => {
    await t.go("/workbook?tab=cues");
    await t.page.locator(".book-entry button", { hasText: "Delete" }).first().click();
    await t.page.click("text=Add a cue");
    await t.page.click(".book-box button[type=submit]");
    await t.page.waitForSelector(".book-box [role=alert]");
  }],
  ["/workbook?tab=reading (one being changed, a new one with problems)", async () => {
    await t.go("/workbook?tab=reading");
    await t.page.locator(".book-entry button", { hasText: "Change" }).first().click();
    await t.page.click("text=Add a part");
    await t.page.$$eval(".book-box details", (ds) => ds.forEach((d) => { d.open = true; }));
    await t.page.locator(".book-box button[type=submit]").first().click();
    await t.page.waitForSelector(".book-box [role=alert]");
    await t.page.waitForSelector(".wb-preview table");
  }],
  ["/workbook?tab=reading (all of a week open, taking one away)", async () => {
    await t.go("/workbook?tab=reading");
    await t.page.click(".chip:has-text('Week 5')");
    await t.page.$$eval(".book-entry details", (ds) => ds.forEach((d) => { d.open = true; }));
    await t.page.locator(".book-entry button", { hasText: "Delete" }).first().click();
    await t.page.waitForSelector(".btn-stop");
  }],
  ["/weekly-checks (remove confirm step, a new question with problems)", async () => {
    await t.go("/weekly-checks?week=2");
    await t.page.locator(".wc-list > li button", { hasText: "Remove" }).first().click();
    await t.page.waitForSelector("text=Remove it");
    await t.page.click("text=Add a question");
    await t.page.click("text=Save question");
    await t.page.waitForSelector(".wc-form [role=alert]");
  }],
  ["/weekly-checks (a question removed, another being edited)", async () => {
    await t.go("/weekly-checks?week=6");
    // The passes share one sample store: another pass may already have taken one out.
    if (!(await t.page.locator("#wc-removed").count())) {
      await t.page.locator(".wc-list > li button", { hasText: "Remove" }).last().click();
      await t.page.click("text=Remove it");
    }
    await t.page.waitForSelector("#wc-removed");
    await t.page.locator(".wc-list > li button", { hasText: "Edit" }).first().click();
    await t.page.waitForSelector(".wc-form");
  }],
  ["/weekly-checks (hide, confirm step)", async () => {
    await t.go("/weekly-checks?week=4");
    await t.page.click("text=Hide from members");
    await t.page.waitForSelector("text=Hide this week");
  }],
  ["/weekly-checks?tab=scores (one person's answers open)", async () => {
    await t.go("/weekly-checks?tab=scores");
    await t.page.click("tr:has-text('Alex Sample') .wc-score");
    await t.page.waitForSelector(".wc-try");
    await t.page.$$eval("details.wc-try", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/fitness?tab=workouts (a new workout with problems)", async () => {
    await t.go("/fitness?tab=workouts");
    await t.page.click("button:has-text('Add a workout')");
    await t.page.click(".fit-form button[type=submit]");
    await t.page.waitForSelector(".fit-form [role=alert]");
  }],
  ["/fitness?tab=programs (a new program, its plan read as it is typed)", async () => {
    await t.go("/fitness?tab=programs");
    await t.page.click("button:has-text('Add a program')");
    await t.page.fill(".fit-form textarea.lift-plan", "Week 1\nDay 1: Lower\nBack squat | 3 | 5\nMade-up move | 3 | 5\nHalf a line");
    await t.page.click(".fit-form button[type=submit]");
    await t.page.waitForSelector(".fit-form [role=alert]");
    await t.page.waitForSelector(".lift-look table");
  }],
  ["/fitness?tab=exercises (a new exercise)", async () => {
    await t.go("/fitness?tab=exercises");
    await t.page.click("button:has-text('Add an exercise')");
    await t.page.waitForSelector(".fit-form textarea");
  }],
  ["/fitness?tab=challenges (hide, confirm step)", async () => {
    await t.go("/fitness?tab=challenges");
    await t.page.locator(".dp-list button", { hasText: "Hide" }).first().click();
    await t.page.waitForSelector(".dp-list .notice-plain");
  }],
  ["/fitness?tab=leaderboard (proof open, sending it back)", async () => {
    await t.go("/fitness?tab=leaderboard");
    await t.page.locator(".dp-list button", { hasText: "Look at the proof" }).last().click();
    await t.page.waitForSelector("img.lead-proof");
    await t.page.locator(".dp-list button", { hasText: "Send back" }).first().click();
    await t.page.waitForSelector(".dp-list select");
  }],
  ["/fitness?tab=shared (one person's weeks open)", async () => {
    await t.go("/fitness?tab=shared");
    await t.page.locator("details.more summary").first().click();
    await t.page.waitForSelector(".fit-weeks tbody tr");
  }],
  ["/website-events (take down, confirm step, staff)", async () => {
    await t.go("/website-events");
    await t.page.click("#ev-upcoming ~ * button:has-text('Take down'), .ev-row button:has-text('Take down')");
    await t.page.waitForSelector(".ev-confirm");
  }],
  ["/connect-agent (an AI agent asks to connect, staff)", async () => {
    const redirect = "http://127.0.0.1:9/callback";
    const reg = await t.page.request.post(BASE + "/oauth/register", { data: { client_name: "Sample agent", redirect_uris: [redirect] } });
    const { client_id } = await reg.json();
    const q = new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirect, code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256", scope: "dashboard.read dashboard.write" });
    await t.go("/oauth/authorize?" + q);
    await t.page.waitForSelector("button.btn-red");
  }],
  ["/time (timer running)", async () => {
    // The passes share one sample store, so the timer may already be running.
    await t.go("/time");
    const form = t.page.locator('form[aria-label="Start a timer"]');
    if (await form.count()) {
      await form.locator("select").nth(0).selectOption({ index: 1 });
      await form.locator("select").nth(1).selectOption({ index: 1 });
      await form.locator("button[type=submit]").click();
    }
    await t.page.waitForSelector("text=Stop timer");
  }],
  ["/time (changing an entry)", async () => {
    await t.page.click("tbody .link-btn");
    await t.page.waitForSelector("text=Change this entry");
  }],
  ["/finance/spending (not connected)", async () => {
    // The passes share one sample store, so this page alone is told QuickBooks is off.
    await t.go("/finance/spending");
    await t.page.click("[aria-labelledby=bk-link] .btn-line");
    await t.page.route("**/api/finance/books", (r) => r.fulfill({ json: { state: "ready" } }));
    await t.page.route("**/api/finance/books/disconnect", (r) => r.fulfill({ json: { ok: true } }));
    await t.page.click("text=Yes, disconnect QuickBooks");
    await t.page.waitForSelector("text=isn’t connected yet");
  }],
  ["/finance/spending (connected again)", async () => {
    await t.page.unroute("**/api/finance/books");
    await t.page.unroute("**/api/finance/books/disconnect");
    await t.page.click("text=Connect QuickBooks");
    await t.page.waitForSelector("#bk-where");
  }],
  ["/finance/cards (adding one, a payment, the books don't answer)", async () => {
    await t.page.route("**/api/finance/cards/books", (r) => r.fulfill({ json: { state: "down" } }));
    await t.go("/finance/cards");
    await t.page.waitForSelector("text=nothing to compare with");
    await t.page.click("text=Record the payment");
    await t.page.click("text=Add a statement");
    const fill = (label, v) => t.page.getByLabel(label).fill(v);
    await fill("Last four digits", "4321");
    await fill(/^Card/, "Sample Card");
    await fill("Closing date", "2026-12-01");
    await fill(/^Payment due date/, "2026-12-26");
    for (const [label, v] of [[/^Previous balance/, "100"], [/^Payments and credits/, "100"], [/^New charges/, "50"], [/^Fees/, "0"], [/^Interest charged/, "0"], [/^New balance/, "60"]]) await fill(label, v);
    await t.page.click("text=Add this statement");
    await t.page.waitForSelector("text=don't add up");
  }],
  ["/finance/cards (changing one)", async () => {
    await t.page.click(".cards-under .link-btn");
    await t.page.click(".cards-table .link-btn");
    await t.page.click("text=Take this statement off the list");
    await t.page.waitForSelector(".cards-sure");
  }],
  ["/finance/cards (none yet, not connected)", async () => {
    await t.page.unroute("**/api/finance/cards/books");
    await t.page.route("**/api/finance/cards", (r) => r.fulfill({ json: { today: "2026-12-29", statements: [] } }));
    await t.go("/finance/cards");
    await t.page.waitForSelector("text=No statement has been added yet");
    await t.page.unroute("**/api/finance/cards");
  }],
  ["/finance/invoices (one on hold open, adding one, a rate)", async () => {
    await t.go("/finance/invoices");
    await t.page.click('.inv-list li:has-text("SF-1008") .btn-line');
    await t.page.click(".inv-history summary");
    await t.page.click("text=Put it on hold");
    await t.page.locator(".inv-do button[type=submit]").click();
    await t.page.waitForSelector("text=Say why in the note");
    await t.page.click("text=Add an invoice");
    await t.page.click("text=Add another line");
    await t.page.locator(".inv-form button[type=submit]").click();
    await t.page.waitForSelector("text=Type the instructor’s name");
    await t.page.click("text=Add an approved rate");
  }],
  ["/finance/invoices (changing one, a rate that was never right)", async () => {
    await t.go("/finance/invoices");
    await t.page.click('.inv-list li:has-text("SF-1010") .btn-line');
    await t.page.click("text=Change what was typed");
    await t.page.waitForSelector(".inv-form");
    await t.page.locator(".dtable .link-btn").last().click();
    await t.page.click("text=It was never right");
    await t.page.waitForSelector(".inv-sure");
  }],
  ["/finance/invoices (a paid one, taking one off)", async () => {
    await t.go("/finance/invoices");
    await t.page.click('.inv-list li:has-text("SF-1010") .btn-line');
    await t.page.click("text=Take it off the list");
    await t.page.waitForSelector(".inv-sure");
    await t.page.click('.inv-list li:has-text("SF-1009") .btn-line');
    await t.page.waitForSelector("text=Was it paid?");
  }],
  ["/finance/invoices (nothing yet)", async () => {
    await t.page.route("**/api/finance/invoices", (r) => r.fulfill({ json: { today: "2026-12-29", invoices: [], rates: [], classes: [] } }));
    await t.go("/finance/invoices");
    await t.page.waitForSelector("text=Nothing to settle right now");
    await t.page.unroute("**/api/finance/invoices");
  }],
  ["/finance/stripe (a payment sorted)", async () => {
    // Answered here, so the sample the other passes share keeps its list.
    await t.page.route("**/api/finance/stripe/done", (r) => r.fulfill({ json: { state: "on", company: "Sample Company", real: false, through: null, unsorted: [], stripe: "https://dashboard.stripe.com/", last: { at: new Date().toISOString(), added: 0, stopped: { day: "2026-12-01", why: "A sample reason" }, trouble: "stripe", agrees: false } } }));
    await t.go("/finance/stripe");
    await t.page.click("[aria-labelledby=sb-left] .btn-line");
    await t.page.waitForSelector("text=Nothing to sort");
  }],
  ["/finance/stripe (not connected)", async () => {
    await t.page.route("**/api/finance/stripe", (r) => r.fulfill({ json: { state: "connect", lapsed: true, real: false } }));
    await t.go("/finance/stripe?quickbooks=failed");
    await t.page.waitForSelector("text=Connect the practice company again");
  }],
  ["/finance/stripe (the real books, not connected)", async () => {
    await t.page.unroute("**/api/finance/stripe");
    await t.page.route("**/api/finance/stripe", (r) => r.fulfill({ json: { state: "connect", lapsed: true, real: true } }));
    await t.go("/finance/stripe");
    await t.page.waitForSelector("text=Open Spending");
  }],
  ["/finance/stripe (the real books)", async () => {
    await t.page.unroute("**/api/finance/stripe");
    await t.page.route("**/api/finance/stripe", (r) => r.fulfill({ json: { state: "on", company: "Sample Company", real: true, through: "2026-12-01", unsorted: [], stripe: "https://dashboard.stripe.com/", last: { at: new Date().toISOString(), added: 1, stopped: null, trouble: null, agrees: true } } }));
    await t.go("/finance/stripe");
    await t.page.waitForSelector("text=real books, the QuickBooks company");
  }],
  ["/ads (nothing connected)", async () => {
    const off = { state: "off" };
    await t.page.route("**/api/marketing*", (r) => r.fulfill({ json: { asOf: new Date().toISOString(), today: "2026-12-24", period: "30d", months: [], meta: off, google: off, grant: off, site: off } }));
    await t.go("/ads");
    await t.page.waitForSelector("text=Nothing is connected yet");
  }],
  ["/ads (one left out, one down)", async () => {
    await t.page.unroute("**/api/marketing*");
    await t.page.route("**/api/marketing*", async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), meta: { state: "refused" }, site: { state: "down" } } }); });
    await t.go("/ads?period=90d");
    await t.page.waitForSelector("text=let the app in");
    await t.page.$$eval("details", (all) => all.forEach((d) => { d.open = true; }));
  }],
  ["/development (every panel open)", async () => {
    await t.go("/development");
    await t.page.waitForSelector("details.fold");
    await t.page.$$eval("details", (all) => all.forEach((d) => { d.open = true; }));
  }],
  ["/finance (how it is counted, open)", async () => {
    await t.go("/finance");
    await t.page.click("text=How these are counted");
  }],
  ["/finance/staff-time (setting an hourly cost)", async () => {
    await t.go("/finance/staff-time");
    await t.page.click("text=Set hourly costs"); // opens the folded panel
    await t.page.click(".sent .btn-line");
    await t.page.waitForSelector(".rate-form");
  }],
  ["/person (time after outreach)", async () => {
    await t.go("/");
    const person = await t.page.$eval('.today a[href^="/person/"]', (a) => a.getAttribute("href"));
    await t.go(person);
    // Home opens the page at the follow-up, with its form already open.
    await t.page.click(".follow-up .update .radios label");
    await t.page.click(".follow-up .update button[type=submit]");
    await t.page.waitForSelector(".time-ask");
  }],
  ["/development/grants (an answer and a year being changed, the folded parts open)", async () => {
    await t.go("/development/grants");
    await t.page.waitForSelector(".sub-h >> text=Typed by hand"); // what counts itself has come in
    await t.page.locator(".ga-list button", { hasText: "Change" }).first().click();
    await t.page.locator(".ga-earlier summary").first().click();
    await t.page.locator(".ga-years .ga-list button", { hasText: "Change" }).first().click();
    await t.page.locator(".ga-bare button").first().click(); // a question without an answer
    await t.page.waitForSelector(".ga-years .ga-edit");
    await t.page.click("details:has(#ga-add) summary");
    await t.page.locator("details:has(#ga-add) .fold-body button", { hasText: "Add a question" }).click();
    await t.page.waitForSelector("details:has(#ga-add) form");
  }],
  ["/development/grants (check first)", async () => {
    await t.go("/development/grants");
    await t.page.locator(".chip", { hasText: "Check first" }).click();
    await t.page.waitForSelector(".ga-list .tag-miss");
  }],
  ["/development/grants (to confirm)", async () => {
    await t.go("/development/grants");
    await t.page.locator(".chip", { hasText: "To confirm" }).click();
    await t.page.waitForSelector(".ga-do button >> text=It\u2019s right");
  }],
  ["/development/giving (a part gift being answered)", async () => {
    await t.go("/development/giving/003SAMPLE0000011");
    await t.page.waitForSelector(".gift-list");
    const change = t.page.locator(".gift-list button", { hasText: "Change" }).first();
    if (await change.count()) await change.click();
    await t.page.locator(".gift-list button", { hasText: "Part gift" }).first().click();
    await t.page.locator(".gift-list input.money").first().fill("0");
    await t.page.locator(".gift-list form button[type=submit]").first().click();
    await t.page.waitForSelector(".gift-list [role=alert]");
  }],
  ["/development/thank-yous (skip asks why, a new email rule open)", async () => {
    await t.go("/development/thank-yous");
    const skip = t.page.locator(".gift-list button", { hasText: "Skip" }).first();
    await skip.click();
    // One press only asks: it must not skip by itself.
    await t.page.waitForSelector("text=Why skip it?");
    if (await t.page.locator(".notice-ok").count()) fail("thank-yous: Skip skipped without asking why");
    await t.page.click("text=Automatic thank-yous"); // opens the folded panel
    await t.page.click("text=Add a rule");
    await t.page.locator(".rule-form select").nth(1).selectOption("Email");
    await t.page.waitForSelector(".rule-form textarea");
  }],
  ["/development/thank-yous (donors found)", async () => {
    await t.go("/development/thank-yous");
    await t.page.fill("input[type=search]", "e");
    await t.page.waitForSelector(".donor-found");
  }],
  ["/development/thank-yous (writing to one, their gift filled in)", async () => {
    await t.page.locator(".donor-found button", { hasText: "Write a thank-you" }).first().click();
    await t.page.waitForSelector(".rule-form textarea");
    // The gift fills itself in, and the email says it word for word.
    await t.page.locator(".rule-form input:not([type=search])").first().fill("Thank you");
    await t.page.locator(".rule-form textarea").first().fill("It helped.");
    await t.page.click("text=Look it over");
    await t.page.waitForSelector(".note-preview");
    if (!/which included a gift of \$379\.50/.test(await t.page.locator(".note-preview").innerText())) fail("thank-yous: the email doesn't name the donor's gift");
  }],
  ["/training (marking form, staff)", async () => {
    await t.go("/training");
    await t.page.click(".rows .btn-line.rec");
    await t.page.waitForSelector(".mark-form select");
  }],
  ["/training/one-on-one/… (changing the time, calling it off)", async () => {
    await t.go("/training/one-on-one/a0XSAMPLE0009005");
    await t.page.click("button:has-text('Change')");
    await t.page.waitForSelector("input[type=datetime-local]");
    await t.page.click("button:has-text('Call off this session')");
    await t.page.waitForSelector(".btn-stop");
  }],
  ["/alerts/settings (alert editor open, chosen people)", async () => {
    await t.go("/alerts/settings");
    await t.page.click("button[aria-label='Change: New interest form']");
    await t.page.click("text=Only the people I choose");
    await t.page.waitForSelector(".set-people .set-people");
  }],
  ["/alerts/settings (report email editor open)", async () => {
    await t.go("/alerts/settings");
    await t.page.click("button[aria-label='Change: Service dog daily summary']");
    await t.page.waitForSelector(".report-card fieldset");
  }],
  ["/alerts (after marking one done)", async () => {
    await t.go("/alerts");
    await t.page.click(".alert-row button");
    await t.page.waitForSelector(".alert-undo");
  }],
  ["/person (assessment scores shown, score viewer)", async () => {
    await t.go("/person/003SAMPLE0000002");
    await t.page.click(".scores-panel button:has-text('Show scores')");
    await t.page.waitForSelector(".scores-panel table.scores");
  }],
  ["/staff-access (access review marked done, all lists open)", async () => {
    await t.go("/staff-access?tab=review");
    await t.page.waitForSelector(".gov-people");
    await t.page.$$eval(".panel:has(#access) details", (ds) => ds.forEach((d) => { d.open = true; }));
    await t.page.fill(".gov-form textarea", "Sample: nothing to change.");
    await t.page.click(".gov-form button[type=submit]");
    await t.page.waitForSelector(".panel:has(#access) .notice-ok:focus");
    await t.page.$$eval(".panel:has(#access) details", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/staff-access (giving a private role, no reason yet)", async () => {
    await t.go("/staff-access");
    const riley = t.page.locator('details.grant:has-text("Riley Sample")');
    await riley.locator("> summary").click();
    await riley.locator(".sa-fold > summary", { hasText: "Money" }).click();
    await riley.getByLabel("Development", { exact: true }).check();
    await riley.locator(".sa-bar.dirty").waitFor();
  }],
  ["/staff-access (a role given, every person open)", async () => {
    // The passes share one sample store: whichever way weekly checks stands, change it.
    await t.go("/staff-access");
    const riley = t.page.locator('details.grant:has-text("Riley Sample")');
    await riley.locator("> summary").click();
    await riley.locator(".sa-fold > summary", { hasText: "Private program" }).click();
    await riley.getByLabel("Weekly checks", { exact: true }).click();
    await riley.locator(".sa-bar input").fill("Sample: helps with Resiliency classes.");
    await riley.locator(".sa-bar button[type=submit]").click();
    // Done, or refused because another pass did the same thing first (said in the form, or at the top if the form is gone).
    await t.page.waitForSelector(".sa-result, [role=alert]");
    await t.page.$$eval("details.grant", (ds) => ds.forEach((x) => { x.open = true; }));
  }],
  ["/staff-access (tick all in two groups, not saved)", async () => {
    await t.go("/staff-access");
    const riley = t.page.locator('details.grant:has-text("Riley Sample")');
    await riley.locator("> summary").click();
    await riley.locator("button", { hasText: "Tick all everyday roles" }).click();
    await riley.locator(".sa-fold > summary", { hasText: "Money" }).click();
    await riley.locator("button", { hasText: "Tick all in this group (Money" }).click();
    await t.page.waitForSelector(".sa-list");
    await t.page.$$eval("details.sa-fold", (ds) => ds.forEach((x) => { x.open = true; }));
  }],
  ["/staff-access (finding a person's own record, emails under the names)", async () => {
    await t.go("/staff-access?tab=profiles");
    await t.page.locator("button", { hasText: "Add a person" }).first().click();
    await t.page.getByLabel("Their own record (optional)").fill("okafor");
    await t.page.waitForSelector(".profile-edit .found-email");
  }],
  ["/staff-access (a role that is saved on its own)", async () => {
    await t.go("/staff-access");
    const riley = t.page.locator('details.grant:has-text("Riley Sample")');
    await riley.locator("> summary").click();
    await riley.locator(".sa-fold > summary", { hasText: "Safety" }).click();
    await riley.getByLabel("Score viewer", { exact: true }).check();
    await riley.locator(".sa-bar.dirty").waitFor();
    await t.page.$$eval("details.sa-fold", (ds) => ds.forEach((x) => { x.open = true; }));
  }],
  ["/staff-access (choosing a track)", async () => {
    await t.go("/staff-access");
    const riley = t.page.locator('details.grant:has-text("Riley Sample")');
    await riley.locator("> summary").click();
    await riley.getByLabel("Canine operations", { exact: true }).check();
    await riley.locator(".sa-bar.dirty").waitFor();
  }],
  ["/staff-access (a track given or taken away)", async () => {
    // Shared by the passes, like the role above: whichever way it stands, change it.
    await t.go("/staff-access");
    const jordan = t.page.locator('details.grant:has-text("Jordan Sample")');
    await jordan.locator("> summary").click();
    const community = jordan.getByLabel("Community relations", { exact: true });
    if (await community.isChecked()) await jordan.getByLabel("No track", { exact: true }).check();
    else await community.check();
    await jordan.locator(".sa-bar input").fill("Sample: runs events and volunteers.");
    await jordan.locator(".sa-bar button[type=submit]").click();
    // Done, or refused because another pass changed Jordan first (said in the form, or at the top if the form is gone).
    await t.page.waitForSelector(".sa-result, [role=alert]");
    await t.page.$$eval("details.grant", (ds) => ds.forEach((x) => { x.open = true; }));
  }],
  ["/service-dog/dogs (adding a heat, and changing the parents)", async () => {
    await t.go("/service-dog/dogs/a0XSAMPLE0009001");
    await t.page.click("button:has-text('Take it off')");
    await t.page.click("button:has-text('Add a heat')");
    await t.page.click("button:has-text('Change the parents')");
    await t.page.waitForSelector("form[aria-label^='Parents'] select");
  }],
  ["/documents (adding two, changing one, taking one off, earlier versions)", async () => {
    await t.go("/documents");
    const paper = { mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") };
    await t.page.setInputFiles("input[type=file][multiple]", [{ name: "one.pdf", ...paper }, { name: "two.pdf", ...paper }]);
    const row = (n) => t.page.locator(".sent > li").nth(n);
    await row(0).getByRole("button", { name: /^Change/ }).click();
    await row(1).getByRole("button", { name: /^Take off/ }).click();
    await t.page.getByRole("button", { name: /^Earlier versions/ }).last().click();
    await t.page.$$eval("details.fold", (ds) => ds.forEach((x) => { x.open = true; }));
    await t.page.waitForSelector(".doc-old");
    // Else the bar at the top covers half of a button.
    await t.page.evaluate(() => scrollTo(0, 0));
  }],
  ["/service-dog/dogs?tab=family (two dogs picked)", async () => {
    await t.go("/service-dog/dogs?tab=family");
    await t.page.selectOption("#dog-one", "a0XSAMPLE0009005");
    await t.page.selectOption("#dog-two", "a0XSAMPLE0009004");
    await t.page.waitForSelector(".tree-says");
    await t.page.$$eval("details.fold", (ds) => ds.forEach((x) => { x.open = true; }));
  }],
  ["/service-dog/dogs?tab=foods (a food that can't be saved yet)", async () => {
    await t.go("/service-dog/dogs?tab=foods");
    await t.page.click("button:has-text('Add a food')");
    await t.page.click("form.feed-form button[type=submit]");
    await t.page.waitForSelector("form.feed-form .field-error");
  }],
  ["/service-dog/dogs (typing a DNA report)", async () => {
    await t.go("/service-dog/dogs/a0XSAMPLE0009001");
    await t.page.click("section:has(#dna) button:has-text('a DNA report'), section:has(#dna) button:has-text('Change the report')");
    await t.page.waitForSelector("form[aria-label^='DNA report'] .dna-rows");
  }],
  ["/resiliency (a make-up recording approved or taken back)", async () => {
    await t.go("/resiliency");
    await t.page.waitForSelector(".att-approve");
    await t.page.click(".att-approve button");
    await t.page.waitForSelector(".att-approve .notice-ok, .att-approve .error");
  }],
  ["/member-community (who wrote a post without a name)", async () => {
    await t.go("/member-community");
    await t.page.locator("button", { hasText: "Show who wrote it" }).first().click();
    await t.page.waitForFunction(() => /Written by/.test(document.body.innerText));
  }],
  ["/member-community (taking a post down)", async () => {
    await t.go("/member-community");
    await t.page.waitForSelector(".forum-queue, #mc-queue .empty");
    const down = t.page.locator(".forum-queue button", { hasText: "Take down" }).first();
    if (await down.count()) { await down.click(); await t.page.waitForSelector(".forum-queue select"); }
  }],
  ["/member-community (a space open with a reply box)", async () => {
    await communityTab(t, "Spaces");
    await t.page.locator('section[aria-labelledby="mc-spaces"] button', { hasText: "Open" }).first().click();
    await t.page.waitForSelector(".forum-space h3");
    const reply = t.page.locator(".forum-space button", { hasText: "Reply as WCF" }).first();
    if (await reply.count()) await reply.click();
  }],
  ["/member-community (posted as WCF)", async () => {
    await t.page.locator(".forum-space .wcf-post input[type=text]").first().fill("Sample subject");
    await t.page.locator(".forum-space .wcf-post textarea").first().fill("Sample: a note from WCF to the space.");
    await t.page.locator(".forum-space .wcf-post button[type=submit]").first().click();
    await t.page.waitForSelector(".page-head ~ .notice-ok, .forum-space [role=alert]");
  }],
  ["/member-community (a reported private message)", async () => {
    await t.go("/member-community?tab=messages");
    await t.page.waitForSelector(".forum-before");
    await t.page.locator(".forum-post:has(.forum-before) button", { hasText: "Take down" }).first().click();
  }],
  ["/member-community (adding a topic, changing a group)", async () => {
    await communityTab(t, "Topics and groups");
    await t.page.locator("button", { hasText: "Add a topic" }).click();
    await t.page.locator(".forum-kind", { hasText: "Groups" }).locator("button", { hasText: "Change" }).first().click();
    await t.page.waitForFunction(() => document.querySelectorAll(".forum-group-form").length === 2);
  }],
  ["/member-community (a coach being named)", async () => {
    await communityTab(t, "Class coaches");
    await t.page.locator('section[aria-labelledby="mc-coaches"] button', { hasText: "Name a coach" }).click();
  }],
  ["/member-community (writing a spotlight about a person)", async () => {
    await communityTab(t, "Spaces");
    await t.page.locator('section[aria-labelledby="mc-spaces"] tr', { hasText: "From WCF" }).locator("button").first().click();
    await t.page.waitForSelector(".wcf-post");
    await t.page.locator(".wcf-post label", { hasText: "A spotlight for the month" }).click();
    await t.page.waitForSelector(".wcf-post select");
    await t.page.locator(".wcf-post button[type=submit]").click();
    await t.page.waitForSelector(".wcf-post [role=alert]");
  }],
  ["/member/reset (code step)", async () => {
    await t.go("/member/reset");
    await t.page.fill("input[name=email]", `a11y-${Math.random().toString(36).slice(2)}@example.org`);
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("input[name=code]");
  }],
  ["/member/signin (wrong password)", async () => {
    await t.go("/member/signin");
    await t.page.fill("input[name=email]", `a11y-${Math.random().toString(36).slice(2)}@example.org`);
    await t.page.fill("input[name=password]", "not a real password");
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("[role=alert]");
  }],
  ["/signup (code, name, password and photo step)", async () => {
    await t.go("/signup");
    await t.page.fill("input[name=email]", `a11y-${Math.random().toString(36).slice(2)}@example.org`);
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("input[name=given-name]");
    await pickPhoto(t.page);
  }],
  ["/signup (everything wrong, beside its box)", async () => {
    await t.page.fill("input[name=password]", "eight888");
    await t.page.fill("input[name=password-again]", "eight889");
    await t.page.click("form button[type=submit]");
    await t.page.waitForFunction(() => document.querySelectorAll("form .field-error").length === 6 && document.activeElement.name === "code");
  }],
  ["/signup (someone at WCF has to finish it)", async () => {
    // Answered here as the Worker answers when a person has to look first.
    await t.page.route("**/api/member/signup/finish", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"next":"review"}' }));
    await t.page.fill("input[name=code]", "123456");
    await t.page.fill("input[name=given-name]", "Sam");
    await t.page.fill("input[name=family-name]", "Sample");
    await t.page.fill("input[name=password]", "Quiet-river-lantern-42");
    await t.page.fill("input[name=password-again]", "Quiet-river-lantern-42");
    await t.page.locator("form .check", { hasText: "I agree" }).locator("input").check();
    await t.page.click("form button[type=submit]");
    await t.page.waitForSelector("h1:has-text('Almost there')");
    await t.page.unroute("**/api/member/signup/finish");
  }],
  ["/large-events (every form on the plan open)", async () => {
    await t.go("/large-events/a6PSAMPLE000001");
    for (const b of ["Change these", "Add an event", "Add an emergency contact", "Add a job", "Add a contact"]) await t.page.click(`text=${b}`);
    await t.page.waitForSelector(".ep-edit option:has-text('Sample Benefit Dinner')", { state: "attached" });
  }],
  ["/large-events (the checklist: a form in each kind of list)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/checklist");
    for (const id of ["ck-leads", "ck-scores", "ck-about"]) await t.page.locator(`details:has(#${id}) > summary`).click();
    for (const id of ["ck-gates", "ck-items", "ck-questions", "ck-leads", "ck-scores"]) await t.page.locator(`.panel:has(#${id}) button[aria-expanded=false]`).first().click();
    await t.page.click("text=Add a question");
    await t.page.waitForSelector(".panel:has(#ck-scores) .ep-edit form");
  }],
  ["/large-events (the checklist: everything, every part open)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/checklist");
    await t.page.locator(".chip", { hasText: "Everything" }).click();
    for (const s of await t.page.locator("details.fold > summary").all()) await s.click();
    await t.page.waitForSelector("text=Use this part");
  }],
  ["/large-events (the summary with every item)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/summary");
    await t.page.check("#ck-every");
    await t.page.waitForSelector(".ck-every table");
  }],
  ["/large-events (a guest's card and table, staff)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/tables");
    const g = t.page.locator(".ep-guest");
    await g.nth(0).locator("button", { hasText: "Their card" }).click();
    await g.nth(1).locator("button", { hasText: "Move" }).click();
    await t.page.waitForSelector(".ep-guest textarea");
  }],
  ["/large-events (a cost being added)", async () => {
    await t.go("/large-events/a6PSAMPLE000001/costs");
    await t.page.click("text=Add a cost without a receipt");
    await t.page.waitForSelector(".ep-edit form");
  }],
  ["/member/events (their table, and their card being written)", async () => {
    await t.go("/api/member/sample");
    await t.go("/member/events");
    await t.page.locator("button", { hasText: /my card/ }).click();
    await t.page.locator("form label.check").first().click();
    await t.page.waitForSelector("form textarea");
  }],
  ["/member (someone new: the intake still to do)", async () => {
    await t.go("/api/member/sample/new");
    await t.go("/member");
    await t.page.waitForSelector("text=Next: your intake check-in.");
  }],
  ["/member/class (someone new: no class yet)", async () => {
    await t.go("/api/member/sample/new");
    await t.go("/member/class");
    await t.page.waitForSelector("text=Go to your intake check-in");
  }],
  ["/member/class/workbook/3 (someone new: opens with a class)", async () => {
    await t.go("/api/member/sample/new");
    await t.go("/member/class/workbook/3");
    await t.page.waitForSelector("text=See what the course covers");
  }],
  ["/member/dog (application approved, no dog yet)", async () => {
    await t.go("/api/member/sample/approved");
    await t.go("/member/dog");
    await t.page.waitForSelector("text=Your application is approved.");
  }],
  ["/member/class (a place held for someone waiting)", async () => {
    await t.go("/api/member/sample/waiting");
    await t.go("/member/class");
    await t.page.waitForSelector("#dates-h");
  }],
  ["/member/class (picking dates, with a mistake)", async () => {
    // The passes share one sample person: the first pass says no to the place, the next finds the dates open.
    const no = t.page.locator("button", { hasText: "No, a later class" });
    if (await no.count()) await no.click();
    await t.page.click("text=Change my dates");
    await t.page.fill("input[type=date] >> nth=1", "2020-01-01");
    await t.page.click("text=Save my dates");
    await t.page.waitForSelector("form .error, .panel .error");
  }],
  ["/member (a board member's home)", async () => {
    await t.go("/api/member/sample/board/1");
    await t.page.waitForSelector("h2:has-text('For the board')");
  }],
  ...["meetings", "items", "written", "chat", "yours", "people"].map((tab) => [`/member/board?tab=${tab}`, async () => {
    await t.go(`/member/board?tab=${tab}`);
    await t.page.waitForFunction(() => !document.querySelector("main").textContent.includes("Loading"));
  }]),
  ["/member/board/meeting (its agenda, and a time to say you're coming)", async () => {
    await t.go("/member/board");
    await t.page.locator("main a[href^='/member/board/meeting/']", { hasText: "First quarter" }).first().click();
    await t.page.waitForSelector("#mb-coming");
  }],
  ["/member/board/meeting (minutes to read, writing a correction)", async () => {
    await t.go("/member/board");
    await t.page.locator("main a[href^='/member/board/meeting/']", { hasText: "Winter planning" }).first().click();
    await t.page.locator("nav[aria-label='This meeting'] a", { hasText: "Minutes" }).click();
    await t.page.click("main .board-own button >> nth=1");
    await t.page.waitForSelector("main .board-own textarea");
  }],
  ["/member/board?tab=people (a bio open to change)", async () => {
    await t.go("/member/board?tab=people");
    await t.page.click("main button:has-text('Change my title or bio')");
    await t.page.waitForSelector("main .op-form textarea");
  }],
  // The Chair runs the board from these pages too: each tool open once.
  ["/member/board (the Chair planning a meeting)", async () => {
    await t.go("/member/board");
    await t.page.click("main button:has-text('Plan a meeting')");
    await t.page.waitForSelector("main form");
  }],
  ["/member/board/meeting (the Chair changing the agenda)", async () => {
    await t.go("/member/board");
    await t.page.locator("main a[href^='/member/board/meeting/']", { hasText: "First quarter" }).first().click();
    await t.page.click("main button:has-text('Change the agenda')");
    await t.page.waitForSelector("main .board-part");
  }],
  ["/member/board/meeting (the Chair writing a motion)", async () => {
    await t.page.locator("nav[aria-label='This meeting'] a", { hasText: "Votes" }).click();
    await t.page.click("main button:has-text('Write a motion')");
    await t.page.waitForSelector("main .board-new form");
  }],
  ...["Roll call", "Action items", "Details"].map((tab) => [`/member/board/meeting (the Chair's ${tab})`, async () => {
    await t.page.locator("nav[aria-label='This meeting'] a", { hasText: tab }).click();
    await t.page.waitForSelector(`nav[aria-label='This meeting'] a[aria-current]:has-text("${tab}")`);
  }]),
  ["/member/board/item", async () => {
    await t.go("/member/board?tab=items");
    await t.page.locator("main a[href^='/member/board/item/']").first().click();
    // Its chat too: the next step signs in as someone else, and a request still on its way would then send this page to the sign-in page.
    await t.page.waitForSelector("main .board-chat");
  }],
  ["/member (someone in no program whom WCF asked to apply for a service dog)", async () => {
    await t.go("/api/member/sample/applicant");
    await t.page.waitForSelector("text=Your service dog application");
    await t.page.waitForFunction(() => !document.body.textContent.includes("Loading"));
  }],
  ["/member (a volunteer's or donor's home)", async () => {
    await t.go("/api/member/sample/supporter");
    await t.page.waitForSelector(".event-cards");
    await t.page.waitForFunction(() => !document.body.textContent.includes("Loading"));
  }],
  ["/member/fitness/leaderboard (a volunteer or donor sees the same one)", async () => {
    await t.go("/member/fitness/leaderboard");
    await t.page.waitForSelector("main select");
  }],
  ["/member/events (WCF's volunteer policies, box not checked)", async () => {
    await t.go("/member/events");
    await t.page.waitForSelector(".event-cards button");
    // The first time only: the passes share one sample person, who may have agreed, or signed up for everything, already.
    const help = t.page.locator(".event-cards button", { hasText: "Sign up to help" });
    if (await help.count()) { await help.first().click(); await t.page.waitForSelector(".agree-first, h1 ~ .notice-ok, h1 ~ .error"); }
    if (await t.page.locator(".agree-first").count()) {
      await t.page.click(".agree-first button[type=submit]");
      await t.page.waitForSelector(".agree-first .error");
    }
  }],
  ["/member/events (signed up for one)", async () => {
    await t.go("/member/events");
    await t.page.waitForSelector(".event-cards button");
    await t.page.locator(".event-cards button", { hasText: /Sign up to help|Cancel my sign-up/ }).first().click();
    await t.page.waitForSelector(".agree-first, h1 ~ .notice-ok, h1 ~ .error");
    if (await t.page.locator(".agree-first").count()) {
      await t.page.click(".agree-first label");
      await t.page.click(".agree-first button[type=submit]");
    }
    // Done, or (late in a run, when the sample person has used up its writes) the slow-down message.
    await t.page.waitForSelector("h1 ~ .notice-ok, h1 ~ .error");
  }],
  ["/member/events (one event's own page)", async () => {
    // Straight from the sign-up above, so its message is still on the page.
    if (!t.page.url().endsWith("/member/events")) await t.go("/member/events");
    await t.page.waitForSelector(".event-cards .event-more");
    await t.page.locator(".event-cards .event-more").last().click();
    await t.page.waitForSelector(".event-page .event-facts");
    if (await t.page.locator(".event-page :is(.notice-ok, .error)").count()) fail("what was said about one event followed to another event's page");
  }],
  ["/member/events (back from an event)", async () => {
    await t.page.click(".back a");
    // Its card has the focus, so nobody using a keyboard starts again from the top.
    await t.page.waitForSelector(".event-more:focus");
  }],
  ["/member/events (an event that isn't open any more)", async () => {
    await t.go("/member/events/2026-01-01");
    await t.page.waitForSelector("h1 ~ .notice-plain");
  }],
  ["/member/volunteer (offer with a bad ZIP code, then sent)", async () => {
    await t.go("/member/volunteer");
    await t.page.waitForSelector("fieldset.skills, .skill-list");
    if (await t.page.$("fieldset.skills")) {
      const offer = t.page.locator("form", { has: t.page.locator("fieldset.skills") });
      await t.page.locator("fieldset.skills label", { hasText: "Grant Writing" }).click();
      const zip = t.page.locator("input[name=postal-code]");
      if (await zip.count()) {
        await zip.fill("12");
        await offer.locator("button[type=submit]").click();
        await t.page.waitForSelector("section .error");
        await zip.fill("33458");
      }
      if (await offer.locator(".policies label").count()) await offer.locator(".policies label").click();
      await offer.locator("button[type=submit]").click();
      await t.page.waitForSelector(".skill-list, section .error");
    }
  }],
  ["/member/outreach (an outreach volunteer's page, what they finished open)", async () => {
    await t.go("/member/outreach");
    await t.page.waitForSelector(".ov-entries");
    for (const d of await t.page.locator("main details > summary").all()) await d.click();
  }],
  ["/member/outreach (recording with nothing filled in, and a task of their own)", async () => {
    await t.go("/member/outreach");
    await t.page.locator("button", { hasText: "Record outreach" }).click();
    await t.page.locator(".ov-form label", { hasText: "WCF should follow up on this" }).click();
    await t.page.locator(".ov-form button[type=submit]").first().click();
    await t.page.waitForSelector(".ov-form [aria-invalid=true]");
    await t.page.locator("button", { hasText: "Add a task of your own" }).click();
  }],
  ["/member/volunteer (hours sent with nothing filled in, then waiting)", async () => {
    await t.go("/member/volunteer");
    const log = t.page.locator("form", { has: t.page.locator(".work-fields") });
    await log.waitFor();
    await log.locator("button[type=submit]").click();
    await t.page.waitForSelector("section .error");
    await log.locator("select").nth(0).selectOption({ index: 1 });
    await log.locator("select").nth(1).selectOption({ index: 1 });
    await log.locator("input[type=number]").fill("1.5");
    await log.locator("textarea").fill(`Sample: wrote posts ${Date.now()}`);
    if (await log.locator(".policies label").count()) await log.locator(".policies label").click();
    await log.locator("button[type=submit]").click();
    await t.page.waitForSelector(".hours-list button, section .error");
  }],
  ["/member/account (a volunteer or donor)", async () => {
    await t.go("/member/account");
    await t.page.waitForSelector("#devices-h");
    await t.page.waitForFunction(() => !document.body.textContent.includes("Loading"));
  }],
  ["/member/impact (a donor, an earlier year)", async () => {
    await t.go("/member/impact");
    await t.page.waitForSelector(".fund-bar");
    await t.page.locator(".chips .chip").last().click();
  }],
  ["/member/sponsor (a donor who has given)", async () => {
    await t.go("/member/sponsor");
    await t.page.waitForSelector(".sp-card .sp-mine");
  }],
  ["/member/shop (things in the cart)", async () => {
    await t.go("/member/shop");
    for (const name of ["Hoodie", "Coin"]) await t.page.locator(".shop-card", { hasText: name }).getByRole("button").click();
    await t.page.waitForSelector(".shop-lines li:nth-child(2)");
  }],
  ["/member/shop (checking out with sample data)", async () => {
    await t.page.click(".shop-cart .btn-red");
    await t.page.waitForSelector(".shop-cart .error");
  }],
  ["/member/events (largest text)", async () => {
    await t.go("/member/events");
    await t.page.waitForSelector(".event-cards");
    await t.page.click(".rh-toggle");
    await t.page.click(".reading-help button:has-text('Largest')");
    await t.page.waitForSelector(".member[data-text='3'] .event-cards");
  }],
  ["/member/events (one event's own page, largest text)", async () => {
    await t.page.locator(".event-cards .event-more").first().click();
    await t.page.waitForSelector(".member[data-text='3'] .event-page .event-facts");
  }],
  ["/member/impact (largest text)", async () => {
    await t.go("/member/impact");
    await t.page.waitForSelector(".member[data-text='3'] .fund-bar");
  }],
  ["/member/sponsor (largest text)", async () => {
    await t.go("/member/sponsor");
    await t.page.waitForSelector(".member[data-text='3'] .sp-card");
  }],
  ["/member/shop (largest text)", async () => {
    await t.go("/member/shop");
    await t.page.locator(".shop-card").first().getByRole("button").click();
    await t.page.waitForSelector(".member[data-text='3'] .shop-lines li");
  }],
  ["/member (home, largest text)", async () => {
    await t.go("/member");
    await t.page.waitForSelector(".member[data-text='3'] .event-cards");
    await t.page.click(".reading-help button:has-text('Standard')");
    await t.page.waitForSelector(".member[data-text='1']");
    await t.page.click(".reading-help .rh-hide"); // later steps open it themselves
  }],
  ["/member", async () => {
    await t.go("/api/member/sample");
    await t.page.waitForSelector(".journey");
    await t.page.waitForSelector(".to-do li");
  }],
  ["/member (practice logged, every step, the call form and a make-up email asked for)", async () => {
    await t.page.click("text=More skills");
    await t.page.click(".today-dog .btn-red"); // no minutes picked: says so
    await t.page.waitForSelector(".today-dog .error");
    await t.page.click(".today-dog .pick-skills .chip"); // the place and the note open
    await t.page.waitForSelector(".today-dog textarea");
    await t.page.click(".every-step summary");
    if (await t.page.locator(".ask button").count()) await t.page.click(".ask button");
    await t.page.click("text=Email me my link");
    await t.page.waitForSelector(".to-do [role=status], .to-do [role=alert]"); // the passes share one member, who can ask only so often
  }],
  ["/member/apply (first part)", async () => {
    // Start over: every pass shares the sample member and application, which an earlier run may have
    // sent, and whose notices may have changed since.
    await t.page.evaluate(async () => {
      for (const p of ["notices", "application/discard"]) await fetch(`/api/member/${p}`, { method: "POST", headers: { "X-WCF-App": "1", "Content-Type": "application/json" }, body: "{}" });
    });
    await t.go("/member/apply?step=1");
    await t.page.waitForSelector(".form-note");
  }],
  ["/member/apply (questions with problems)", async () => {
    await t.go("/member/apply?step=2");
    await t.page.fill("#q-zip", "12");
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("#left-h");
  }],
  ["/member/apply (repeating questions)", async () => {
    await t.go("/member/apply?step=3");
    await t.page.check("#q-pets");
    await t.page.click("text=Add another pet");
    await t.page.click("button:has-text('Remove pet 2')");
    await t.page.waitForSelector("fieldset.group-row:focus", { timeout: 2000 }).catch(() => fail("apply: the keyboard lost its place after a set was removed"));
    await t.page.click("text=Add another pet");
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("#left-h");
  }],
  ["/member/apply (changed in another window)", async () => {
    await t.go("/member/apply?step=2");
    // Another window saves a newer copy.
    await t.page.evaluate(async () => {
      const head = { "X-WCF-App": "1", "Content-Type": "application/json" };
      const { answers, rev } = await (await fetch("/api/member/application")).json();
      await fetch("/api/member/application/save", { method: "POST", headers: head, body: JSON.stringify({ answers, tab: crypto.randomUUID(), seen: rev }) });
    });
    await t.page.fill("#q-zip", "32801");
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("button:has-text('Open the newest copy')");
  }],
  ["/member/apply (files)", async () => {
    await t.go("/member/apply?step=4");
    await t.page.setInputFiles("#q-photo", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") });
    await t.page.waitForSelector(".file [role=alert]");
  }],
  ["/member/apply (waiver code)", async () => {
    await t.go("/member/apply?step=5");
    await t.page.fill("#q-waiverCode", "SAMPLE");
    await t.page.click("text=Check this code");
    await t.page.waitForSelector(".notice-ok");
  }],
  ["/member/apply (agreements)", async () => {
    await t.go("/member/apply?step=6");
    await t.page.waitForSelector(".legal-text");
  }],
  ["/member/apply (check and send)", async () => {
    await t.go("/member/apply?step=7");
    await t.page.click("text=All parts of the application");
    await t.page.waitForSelector(".rows");
  }],
  ["/member/class", async () => {
    await t.go("/member/class");
    await t.page.waitForSelector(".sessions");
    await t.page.waitForSelector(".names");
    await t.page.waitForSelector("#cert-h");
  }],
  ["/member/certificate", async () => {
    await t.go("/member/certificate");
    await t.page.waitForSelector(".cert");
    await t.page.waitForSelector("#binder-h");
  }],
  ["/member/certificate (address saved)", async () => {
    // The four passes share one sample member, so the address may already be saved.
    const change = await t.page.$("text=Change the address");
    if (change) await change.click();
    await t.page.selectOption("select[name=address-level1]", "FL");
    await t.page.fill("input[name=postal-code]", "33458");
    await t.page.click("form button[type=submit]");
    // Saved, or (late in a run, when the sample member has used up its writes) the slow-down message.
    await t.page.waitForSelector(".notice-ok, .panel .error");
  }],
  ["/member/class (rated, call form error)", async () => {
    // The sample member missed last week's session, so nobody asks how it was. Without attendance, the question shows.
    await t.page.route("**/api/member/attendance", (r) => r.fulfill({ json: { nights: [] } }));
    await t.go("/member/class");
    await t.page.waitForSelector(".sessions .rate-btn");
    await t.page.click(".sessions .rate-btn");
    await t.page.waitForSelector(".rate .notice-ok, .rate .error");
    await t.page.unroute("**/api/member/attendance");
    const ask = t.page.locator(".callme button[type=submit]");
    if (await ask.count()) {
      // The sample member has a number on file: using another one opens its box.
      const other = t.page.locator(".callme button", { hasText: "Use a different number" });
      if (await other.count()) await other.click();
      await ask.click();
      await t.page.waitForSelector("#about-err");
      await t.page.waitForSelector(".callme .field-error");
    }
  }],
  ["/member (asked for a call)", async () => {
    await t.go("/member");
    // One button until it is pressed; the form (or that they already asked) then shows in its place.
    await t.page.waitForSelector(".ask, .callme");
    if (await t.page.locator(".ask button").count()) await t.page.click(".ask button");
    await t.page.waitForSelector(".callme");
    const ask = t.page.locator(".callme button[type=submit]");
    if (await ask.count()) {
      await t.page.locator(".callme label", { hasText: "My class" }).click();
      // The sample watch phrase, so the crisis lines show again under the answer.
      await t.page.fill(".callme textarea", "A question about week 3. Sample watch phrase.");
      await ask.click();
      await t.page.waitForSelector(".callme .notice-ok, .callme .error");
    }
  }],
  ["/member/giving", async () => {
    await t.go("/member/giving");
    await t.page.waitForSelector(".giving-total");
  }],
  ["/member/class (about the course open)", async () => {
    await t.go("/member/class");
    await t.page.click("summary:has(#about-h)");
  }],
  ["/check-in/701SAMPLE000011AAA (checked in, hours open, walk-in error)", async () => {
    await t.go("/check-in/701SAMPLE000011AAA");
    await t.page.waitForSelector(".vol-list");
    const tap = t.page.locator(".vol-acts .btn-red").first();
    if (await tap.count()) { await tap.click(); await t.page.waitForSelector(".said .ok, [role=alert]"); }
    const hrs = t.page.locator(".vol-acts button:has-text('hours')").first();
    if (await hrs.count()) { await hrs.click(); await t.page.waitForSelector(".vol-row .hours-form"); }
    await t.page.click(".walkin-form button[type=submit]");
    await t.page.waitForSelector("[role=alert]");
  }],
  ["/check-in/701SAMPLE000011AAA/scan (no camera)", async () => {
    await t.go("/check-in/701SAMPLE000011AAA/scan");
    await t.page.waitForSelector(".scan-box p, .scan-box .panel");
  }],
  ["/volunteers?tab=approve (changing hours)", async () => {
    await t.go("/volunteers?tab=approve");
    await t.page.waitForSelector(".work-rows");
    const change = t.page.locator(".work-rows button", { hasText: "Change" }).first();
    await change.click();
    await t.page.locator(".work-rows button", { hasText: "Don\u2019t count" }).first().click();
  }],
  ...[["Add event hours", "#hours-event"], ["Add other work", ".work-fields"], ["Send their link", "#work-link"], ["Make a certificate", ".cert-pick"]].map(([job, shows]) => [`/volunteers (one volunteer: ${job.toLowerCase()})`, async () => {
    await t.go("/volunteers?tab=hours");
    const one = t.page.locator("section", { has: t.page.locator("#one-volunteer") });
    await one.locator("input[type=search]").fill("Jordan");
    await one.locator("button", { hasText: "Pick" }).first().click();
    await one.locator(".chip", { hasText: job }).click();
    if (shows === "#work-link") await one.locator("button", { hasText: "Copy the link" }).click();
    await one.locator(shows).waitFor();
  }]),
  ["/volunteers/outreach (giving a task, with nothing typed)", async () => {
    await t.go("/volunteers/outreach/003SAMPLE0000101");
    await t.page.locator("button", { hasText: "Give them a task" }).click();
    await t.page.locator(".ov-form button[type=submit], .ov-form .btn-red").first().click();
    await t.page.waitForSelector(".error");
  }],
  ["/volunteers?tab=outreach (naming someone)", async () => {
    await t.go("/volunteers?tab=outreach");
    const name = t.page.locator("section", { has: t.page.locator("#ov-name") });
    await name.locator("input").first().fill("Jordan");
    await name.locator("button", { hasText: "Pick" }).first().click();
    await name.locator("button", { hasText: "Make them an outreach volunteer" }).waitFor();
  }],
  ["/work?filter=community (handing an inquiry to a volunteer, and who has one)", async () => {
    await t.go("/work?filter=community");
    await t.page.locator("button", { hasText: "Hand to a volunteer" }).first().click();
    await t.page.waitForSelector(".ov-hand select");
    await t.page.locator("button", { hasText: "Who has it" }).first().click();
    await t.page.locator(".ov-hand button", { hasText: "Take it back" }).waitFor();
  }],
  ["/stop-reminders (from the email, then stopped)", async () => {
    await t.page.route("**/api/stop-reminders", (r) => r.fulfill({ json: { ok: true } }));
    await t.go(`/stop-reminders#${"a".repeat(43)}.${"0".repeat(32)}`);
    await t.page.click("text=Stop the reminders");
    await t.page.waitForSelector("text=I pressed this by mistake");
    await t.page.unroute("**/api/stop-reminders");
  }],
  ["/hours (a volunteer's own link)", async () => {
    const url = await t.page.evaluate(async () => {
      const r = await fetch("/api/volunteer-hours/link", { method: "POST", headers: { "Content-Type": "application/json", "X-WCF-App": "1" }, body: JSON.stringify({ contactId: "003SAMPLE0000101", email: false }) });
      return new URL((await r.json()).url);
    });
    await t.go(url.pathname + url.hash);
    await t.page.waitForSelector(".cert-pick");
  }],
  ["/volunteers (a skill, who to ask first, everything open)", async () => {
    await t.go("/volunteers");
    await t.page.waitForSelector(".vfilter .chip");
    await t.page.click(".vfilter details summary");
    await t.page.locator(".vfilter .chip", { hasText: "Setup and logistics" }).click();
    await t.page.waitForSelector(".vp .es-facts");
  }],
  ["/volunteers (a name nobody has)", async () => {
    await t.go("/volunteers");
    await t.page.fill(".vfilter input[type=search]", "Zzz");
    await t.page.waitForSelector("text=Nobody by that name");
  }],
  ["/volunteers?tab=map (skills by area open)", async () => {
    await t.go("/volunteers?tab=map");
    await t.page.click(".vm-fold summary");
    await t.page.waitForSelector(".vm-fold .hg");
  }],
  ["/volunteers?tab=map (pointing at an area)", () => pointAt(t, "/volunteers?tab=map", ".am-area", ".am-tip")],
  ["/volunteers?tab=map&where=county (pointing at a county)", () => pointAt(t, "/volunteers?tab=map&where=county", ".geo-box [data-id='12099']", ".geo-tip")],
  ["/volunteers?tab=map&where=county (skills by county open)", async () => {
    await t.go("/volunteers?tab=map&where=county");
    await t.page.click(".vm-fold summary");
    await t.page.waitForSelector(".vm-fold .hg");
  }],
  ["/donor-geography (pointing at a county)", () => pointAt(t, "/donor-geography?state=FL&county=12099", ".geo-box [data-id='12099']", ".geo-tip")],
  ["/work (writing a message from a follow-up)", async () => {
    await t.go("/work?filter=all");
    await t.page.locator(".work-row .reach button", { hasText: "Message" }).first().click();
    await t.page.locator(".reach-form textarea").fill("Your assessment is back.");
    await t.page.waitForSelector(".reach-form .field-error");
  }],
  ["/ (Needs you today folded, and still folded after another page)", async () => {
    await t.go("/");
    const box = t.page.locator("details", { has: t.page.locator("#today-h") });
    if (!(await box.evaluate((d) => d.open))) fail("Needs you today starts folded");
    await box.locator("> summary").click();
    await box.locator(".today-row").first().waitFor({ state: "hidden" });
    await t.page.locator(".rest a").first().click();
    await t.page.waitForSelector("#today-h", { state: "detached" });
    await t.page.goBack();
    await box.waitFor();
    if (await box.evaluate((d) => d.open)) fail("Needs you today opened by itself with nobody new on it");
    if (!/^\d+ (person|people)/.test(await box.locator(".fold-said").innerText())) fail("a folded Needs you today doesn't say how many people");
  }],
  ["/ (how did the call go, on a row that is a link)", async () => {
    await t.go("/");
    await t.page.locator(".today-row .reach button", { hasText: "Log a call" }).first().click();
    await t.page.waitForSelector(".reach-form");
  }],
  ["/person (a voicemail logged)", async () => {
    await t.go("/person/003SAMPLE0000001");
    await t.page.locator(".reach button", { hasText: "Log a call" }).first().click();
    await t.page.locator(".reach button", { hasText: "Left a voicemail" }).click();
    await t.page.waitForSelector(".reach .ok");
  }],
  ["/member/from-wcf", async () => {
    await t.go("/member/from-wcf");
    await t.page.waitForSelector(".from-wcf");
  }],
  ["/member/pass", async () => {
    await t.go("/member/pass");
    await t.page.waitForSelector(".pass-qr");
  }],
  ["/member/alumni", async () => {
    await t.go("/member/alumni");
    await t.page.waitForSelector(".names");
  }],
  ["/member/events (someone in a program)", async () => {
    await t.go("/member/events");
    await t.page.waitForSelector(".event-cards");
  }],
  ["/member/volunteer (hours and past shifts)", async () => {
    await t.go("/member/volunteer");
    await t.page.waitForSelector(".hours-list");
    await t.page.waitForSelector("fieldset.skills, .skill-list");
  }],
  ["/member/community (the list, how it works)", async () => {
    await t.go("/member/community");
    await t.page.waitForSelector(".forum-row");
    await t.page.click(".forum-how summary");
  }],
  ["/member/community/post (one post, a report form and a box to answer a reply)", async () => {
    await t.page.locator(".forum-row a", { hasText: "Welcome to your class space" }).click();
    await t.page.waitForSelector(".forum-replies .forum-replies .forum-entry");
    await t.page.locator(".forum-replies button", { hasText: "Report" }).first().click();
    await t.page.waitForSelector(".forum-entry fieldset");
    await t.page.locator(".forum-replies .forum-replies button", { hasText: /^Reply/ }).first().click();
    await t.page.waitForSelector(".forum-replies textarea");
  }],
  ["/member/community/post (answers folded, about to block someone)", async () => {
    await t.page.locator(".forum-replies button", { hasText: /^More/ }).last().click();
    await t.page.locator(".forum-replies button", { hasText: "Block" }).last().click();
    await t.page.waitForSelector(".forum-entry [role=group]");
    await t.page.locator(".forum-replies .forum-replies button", { hasText: /^Hide/ }).first().click();
  }],
  ["/member/community (posted, waiting, support note)", async () => {
    await t.go("/member/community");
    await t.page.waitForSelector(".forum-row");
    await t.page.locator("button", { hasText: "Write a post" }).click();
    await t.page.fill(".forum-write input[type=text]", "A sample subject");
    await t.page.fill(".forum-write textarea", "Sample: a post with the sample watch phrase in it.");
    await t.page.click(".forum-write button[type=submit]");
    // Posted, or (late in a run, when the sample member has used up its posts) the slow-down message.
    await t.page.waitForSelector("section .notice-ok, section .error");
  }],
  ["/member/community (taking a post back)", async () => {
    await t.go("/member/community");
    await t.page.locator(".forum-row a", { hasText: "A workout for small rooms" }).click();
    await t.page.locator(".forum-open button", { hasText: "Take back" }).first().click();
    await t.page.waitForSelector(".forum-entry [role=group]");
  }],
  ["/member/community (one topic, writing a post with a photo)", async () => {
    await t.go("/member/community");
    await t.page.locator(".vtabs button", { hasText: "Alumni" }).click();
    await t.page.selectOption(".forum-topic select", "Sleep");
    await t.page.waitForSelector(".forum-row");
    await t.page.locator("button", { hasText: "Write a post" }).click();
    await t.page.click(".forum-more summary");
    const b64 = await t.page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 420;
      c.getContext("2d").fillRect(80, 60, 300, 200);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    });
    await t.page.setInputFiles(".forum-write input[type=file]", { name: "walk.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") });
    await t.page.waitForSelector(".forum-write .forum-photo");
  }],
  ["/member/community (the groups)", async () => {
    await t.go("/member/community");
    await t.page.locator(".vtabs button", { hasText: "Groups" }).click();
    await t.page.waitForSelector(".forum-groups");
  }],
  ["/member/community (one group, with a photo, about to leave)", async () => {
    await t.page.locator(".forum-groups button", { hasText: "Open" }).first().click();
    await t.page.waitForSelector(".forum-row img");
    await t.page.click("text=Leave this group");
    await t.page.waitForSelector("section [role=group]");
  }],
  ["/member/community (a post about them, and From WCF)", async () => {
    await t.go("/member/community");
    await t.page.waitForSelector(".posts-about-you");
    await t.page.locator(".vtabs button", { hasText: "From WCF" }).click();
    await t.page.waitForSelector(".forum-row.is-feature");
  }],
  ["/member/community (The standard)", async () => {
    await t.page.locator(".vtabs button", { hasText: "The standard" }).click();
    await t.page.waitForSelector(".forum-row");
    await t.page.locator(".forum-row a").first().click();
    await t.page.waitForSelector(".forum-open .forum-entry");
  }],
  ["/member/community (health studies)", async () => {
    await t.go("/member/community");
    await t.page.locator(".vtabs button", { hasText: "Health studies" }).click();
    await t.page.waitForSelector(".health-studies li");
  }],
  ["/member/community (coaches and alumni open to contact)", async () => {
    await t.go("/member/community");
    await t.page.locator(".vtabs button", { hasText: "Coaches" }).click();
    await t.page.waitForSelector(".open-people li");
  }],
  ["/member/community (posts without names, a reply open)", async () => {
    await t.go("/member/community");
    await t.page.locator(".vtabs button", { hasText: "No names" }).click();
    await t.page.waitForSelector("text=Posts without names");
    await t.page.locator(".forum-row", { hasText: /\d repl/ }).first().locator("a").click();
    await t.page.locator(".forum-replies button", { hasText: /^Reply/ }).first().click();
    await t.page.waitForSelector(".forum-replies textarea");
  }],
  ["/member/messages (conversations, people to write to, how it works)", async () => {
    await t.go("/member/messages");
    await t.page.waitForSelector(".msg-list");
    await t.page.click(".msg-how summary");
  }],
  ["/member/messages (one conversation, reporting a message)", async () => {
    await t.page.locator(".msg-list button").last().click();
    await t.page.waitForSelector(".msg-thread .msg");
    const report = t.page.locator(".msg-thread button", { hasText: "Report" }).first();
    if (await report.count()) { await report.click(); await t.page.waitForSelector(".msg-thread fieldset"); }
  }],
  ["/member/messages (what someone reads before turning them on)", async () => {
    // Answered here, not saved: the passes share one sample member.
    const off = { graduate: true, on: true, takes: false, again: false, talks: [], people: [], blocked: [{ ref: "x", name: "Reese E.", photo: null }] };
    await t.page.route("**/api/member/messages", (r) => r.fulfill({ json: off }));
    await t.go("/member/messages");
    await t.page.waitForSelector(".forum-terms");
    await t.page.unroute("**/api/member/messages");
  }],
  ["/member/book", async () => {
    await t.go("/member/book");
    await t.page.waitForSelector(".kinds");
  }],
  ["/member/book (a kind and times picked, and other times for one they have)", async () => {
    await t.page.locator(".kinds input:not([disabled])").first().check();
    await t.page.locator(".parts-day .chip").first().click();
    await t.page.locator(".booked button", { hasText: "Ask for another time" }).first().click();
    await t.page.waitForSelector(".booked .parts-week");
  }],
  ["/member/book (no time picked, then cancelling one)", async () => {
    await t.page.locator(".parts-day .chip[aria-pressed=true]").last().click();
    await t.page.locator("button[type=submit]", { hasText: "Ask for a time" }).click();
    await t.page.waitForSelector(".pick-parts [role=alert]");
    await t.page.locator(".booked button", { hasText: "Keep the time I have" }).first().click();
    await t.page.locator(".booked button", { hasText: "Cancel it" }).first().click();
    await t.page.waitForSelector(".booked .btn-stop");
  }],
  ["/member/feedback", async () => {
    await t.go("/member/feedback");
    await t.page.waitForSelector(".fb-text");
  }],
  ["/member/feedback (nothing chosen)", async () => {
    await t.page.click(".fb-form button[type=submit]");
    await t.page.waitForSelector(".fb-form [role=alert]");
  }],
  ["/member/feedback (sent, with the crisis lines)", async () => {
    await t.page.check(".fb-form input[value=feedback]");
    await t.page.fill(".fb-form textarea", "A sample watch phrase, so the crisis lines show.");
    await t.page.click(".fb-form button[type=submit]");
    await t.page.waitForSelector(".fb-form .notice-ok");
  }],
  ["/member/help", async () => {
    await t.go("/member/help");
    await t.page.waitForSelector("input[name=zip]");
  }],
  ["/member/help (bad ZIP)", async () => {
    await t.page.fill("input[name=zip]", "123");
    await t.page.click("form button[type=submit]");
    await t.page.waitForSelector("form [role=alert]");
  }],
  ["/member/help (places found)", async () => {
    await t.page.fill("input[name=zip]", "33458");
    await t.page.click("form button[type=submit]");
    await t.page.waitForSelector(".places");
  }],
  ["/member/photo", async () => {
    await t.go("/member/photo");
    await t.page.waitForSelector("input[type=file]");
  }],
  ["/member/photo (framing a new photo)", async () => {
    await t.go("/member/photo");
    await t.page.waitForSelector("input[type=file]");
    await pickPhoto(t.page);
  }],
  ["/member/photo (saved)", async () => {
    await t.page.click('button:has-text("Save photo")');
    // Saved, or (late in a run, when the sample member has used up its changes) the slow-down message.
    await t.page.waitForSelector(':is(p:has-text("Your photo is saved."), [role=alert])');
  }],
  ["/join (a picture that can't be opened)", async () => {
    await t.go("/join");
    await t.page.setInputFiles("input[type=file]", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") });
    await t.page.waitForSelector("form .field [role=alert]");
  }],
  ["/join (framing the photo)", async () => {
    await pickPhoto(t.page);
  }],
  ["/join (the account is open: a passkey is offered)", async () => {
    // Answered here as the Worker answers when the invitation is right.
    await t.page.route("**/api/member/join", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"next":"home"}' }));
    await t.page.fill("input[name=email]", "sam@example.org");
    await t.page.fill("input[name=code]", "123456");
    await t.page.fill("input[name=password]", "Quiet-river-lantern-42");
    await t.page.fill("input[name=password-again]", "Quiet-river-lantern-42");
    await t.page.locator("form .check", { hasText: "I agree" }).locator("input").check();
    await t.page.click("form button[type=submit]");
    await t.page.waitForSelector("h1:has-text('Your account is ready')");
    await t.page.unroute("**/api/member/join");
  }],
  ["/member/checkin/results", async () => {
    await t.go("/member/checkin/results");
    await t.page.waitForSelector("#past-h");
  }],
  ["/member/checkin/results (one opened, on an area with lessons)", async () => {
    await t.page.click("summary:has-text('Open your results') >> nth=0");
    await t.page.click(".ck-letter .chip:has-text('Resilience')");
    await t.page.waitForSelector(".ck-letter .link-line .go");
  }],
  ["/member/checkin/progress", async () => {
    await t.go("/member/checkin/progress");
    await t.page.waitForSelector("#since-h");
  }],
  ["/member/checkin/lessons", async () => {
    await t.go("/member/checkin/lessons");
    await t.page.waitForSelector("#lessons-h");
  }],
  ["/member/checkin/lessons (one lesson)", async () => {
    await t.go("/member/checkin/lessons/pack-light");
    await t.page.waitForSelector("#more-h");
  }],
  ["/member/checkin (disclosure)", async () => {
    await t.go("/member/checkin");
    await t.page.waitForSelector(".checkin .ck-title");
  }],
  ["/member/checkin (disclosure, nothing chosen)", async () => {
    await t.page.click(".ck-nav .btn-red");
    await t.page.waitForSelector("#ck-err-agree");
  }],
  ["/member/checkin (about you)", async () => {
    await t.page.check(".ck-page .check input");
    await t.page.check("input[name=ck-research][value=no]");
    await t.page.click(".ck-nav .btn-red");
    await t.page.waitForSelector("input[name=ck-veteran]");
    await t.page.check("input[name=ck-veteran][value=yes]");
    await t.page.waitForSelector(".ck-page .check");
  }],
  ["/member/checkin (a part, with a blank left)", async () => {
    await t.page.fill("input[type=tel]", "555 010 4321");
    await t.page.click(".ck-nav .btn-red");
    await t.page.waitForSelector(".ck-questions");
    await t.page.check(".ck-questions input[type=radio] >> nth=0");
    await t.page.click(".ck-nav .btn-red");
    await t.page.waitForSelector(".notice-plain[role=alert]");
    // Answering what was left takes the reminder away and brings Next back.
    const left = await t.page.$$eval(".ck-questions fieldset", (qs) => qs.map((q) => q.querySelector("input").name));
    for (const name of left) await t.page.check(`input[name="${name}"] >> nth=0`);
    await t.page.waitForSelector(".notice-plain[role=alert]", { state: "detached" });
    await t.page.waitForSelector(".ck-nav .btn-red:has-text('Next')");
  }],
  ["/member/checkin (last look)", async () => {
    for (let i = 0; i < 20 && !(await t.page.$(".ck-nav button:has-text('Hand in')")); i++) {
      // Next either shows the blank-questions note (once per part) or moves on a part.
      const was = await t.page.evaluate(() => [document.querySelector(".ck-progress")?.textContent, !!document.querySelector(".notice-plain[role=alert]")]);
      await t.page.click(".ck-nav .btn-red");
      await t.page.waitForFunction(([p, note]) => document.querySelector(".ck-progress")?.textContent !== p
        || (!note && !!document.querySelector(".notice-plain[role=alert]")), was);
    }
    await t.page.waitForSelector(".ck-gaps");
  }],
  ["/member/checkin (handed in)", async () => {
    await t.page.click(".ck-nav .btn-red");
    await t.page.waitForSelector("h1:has-text('Thank you')");
  }],
  ["/member/checkin (handed in, the support words)", async () => {
    await t.go("/member/checkin");
    await t.page.check(".ck-page .check input");
    await t.page.check("input[name=ck-research][value=no]");
    await t.page.click(".ck-nav .btn-red");
    await t.page.check("input[name=ck-veteran][value=no]");
    await t.page.fill("input[type=tel]", "555 010 4321");
    // The sample rule: the last choice on every question of the last part. The other parts are left blank ("Go on anyway").
    for (let i = 0; i < 20 && !(await t.page.$('input[name="gad7-1"]')); i++) {
      const was = await t.page.evaluate(() => [document.querySelector(".ck-progress")?.textContent, !!document.querySelector(".notice-plain[role=alert]")]);
      await t.page.click(".ck-nav .btn-red");
      await t.page.waitForFunction(([p, note]) => document.querySelector(".ck-progress")?.textContent !== p
        || (!note && !!document.querySelector(".notice-plain[role=alert]")), was);
    }
    for (let q = 1; q <= 7; q++) await t.page.check(`input[name="gad7-${q}"][value="3"]`);
    await t.page.click(".ck-nav .btn-red");
    await t.page.click(".ck-nav button:has-text('Hand in')");
    await t.page.waitForSelector(".ck-support a[href='tel:988']");
  }],
  ["/member/dog", async () => {
    await t.go("/member/dog");
    await t.page.waitForSelector(".sent");
    await t.page.waitForSelector(".due-list");
  }],
  ["/member/dog-emergency", async () => {
    await t.go("/member/dog-emergency");
    await t.page.waitForSelector(".tag-preview .tag-card");
    await t.page.click("summary:has-text('Your insurance')");
  }],
  ["/member/dog-emergency (up, and a lost patch)", async () => {
    for (const box of await t.page.$$(".tag-part input[type=checkbox]:not(:checked)")) await box.check();
    // The passes share one sample member, so another pass may have put it up already.
    const agree = t.page.locator("label:has-text('I understand') input");
    if (await agree.count()) {
      await agree.check();
      await t.page.click("button:has-text('Put my page up')");
    }
    await t.page.waitForSelector(".tag-actions .btn-stop");
    await t.page.click("button:has-text('I lost the patch')");
  }],
  ["/tag (scanned)", async () => {
    const at = new URL(await t.page.getAttribute("a[href*='/tag#']", "href"), t.page.url());
    await t.go(at.pathname + at.hash);
    await t.page.waitForSelector("h1:has-text('service dog')");
  }],
  ["/tag (nothing there)", async () => {
    await t.go("/tag");
    await t.page.waitForSelector("h1:has-text('available')");
  }],
  ["/member/dog (sending a photo)", async () => {
    await t.go("/member/dog");
    await t.page.waitForSelector(".sent");
    await t.page.click(".dog-btns button:has-text('Send a photo')");
    await t.page.setInputFiles("input[type=file][multiple]", { name: "practice.png", mimeType: "image/png", buffer: Buffer.from("sample") });
    await t.page.waitForSelector("button:has-text('Send photo or video')");
  }],
  ["/member/dog (the new record for one that is due)", async () => {
    await t.page.click(".due-list button");
    await t.page.setInputFiles("div:not([hidden]) > section[aria-labelledby=record-h] input[type=file]", { name: "record.png", mimeType: "image/png", buffer: Buffer.from("sample") });
    await t.page.waitForSelector("section[aria-labelledby=record-h] .due-fields");
  }],
  ["/member/dog (fixing a record's next due date)", async () => {
    await t.go("/member/dog");
    await t.page.waitForSelector(".sent");
    await t.page.click(".sent li:has-text('Dog record') .row-actions button:has-text('Fix details')");
    await t.page.waitForSelector("form.amend .due-fields");
  }],
  ["/member/dog-health", async () => {
    await t.go("/member/dog-health");
    await t.page.waitForSelector(".heat-strip");
  }],
  ["/member/dog-health (marking a heat, and what a lab result tested)", async () => {
    await t.page.click("button:has-text('Mark the first signs')");
    await t.page.click(".sent button:has-text('Take it off')");
    await t.page.waitForSelector(".btn-stop");
    await t.page.click("button:has-text('Keep it')");
    await t.page.click(".sent button:has-text('Change it')");
    await t.page.click("button:has-text('Change the results')");
    await t.page.waitForSelector("fieldset.signs");
    await t.page.waitForSelector(".lab-rows");
  }],
  ["/member/blood-work", async () => {
    await t.go("/member/blood-work");
    await t.page.waitForSelector("details.more");
    await t.page.$$eval("details.more", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/member/blood-work (adding a blood test, and about to take one off)", async () => {
    await t.page.click("button:has-text('Add a blood test')");
    await t.page.waitForSelector(".lab-form .lab-rows");
    await t.page.click("details.more button:has-text('Take it off')");
    await t.page.waitForSelector(".btn-stop");
  }],
  ["/member/dog-food (the handbook, every part open)", async () => {
    await t.go("/member/dog-food");
    await t.page.waitForSelector(".handbook details");
    await t.page.$$eval(".handbook details", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ...["", "?tab=plan", "?tab=review", "?tab=supplies"].map((q) => [`/member/dog-feeding${q}`, async () => {
    await t.go(`/member/dog-feeding${q}`);
    await t.page.waitForSelector("main section");
    await t.page.$$eval("details", (ds) => ds.forEach((d) => { d.open = true; }));
  }]),
  ["/member/dog-feeding?tab=plan (a new plan)", async () => {
    await t.go("/member/dog-feeding?tab=plan");
    await t.page.click("button:has-text('Start a new plan')");
    await t.page.waitForSelector("form.feed-form");
    await t.page.$$eval("details", (ds) => ds.forEach((d) => { d.open = true; }));
  }],
  ["/member/dog-feeding (a feeding, not filled in yet)", async () => {
    await t.go("/member/dog-feeding");
    await t.page.click(".btn-red:has-text('Add a feeding')");
    await t.page.click("form.feed-form button[type=submit]");
    await t.page.waitForSelector("form.feed-form .field-error");
  }],
  ["/member/dog-feeding?tab=supplies (one more product)", async () => {
    await t.go("/member/dog-feeding?tab=supplies");
    await t.page.click("button:has-text('Change products, prices')");
    await t.page.click("button:has-text('Add a product')");
  }],
  ["/member/dog-food?tab=look (a food found, and a label checked)", async () => {
    await t.go("/member/dog-food?tab=look");
    await t.page.fill("section[aria-labelledby=scan-h] input[type=text]", "012345678905");
    await t.page.click("button:has-text('Look it up')");
    await t.page.click("button:has-text('Use these numbers')");
    await t.page.waitForSelector("section[aria-labelledby=label-h] table");
  }],
  ["/member/class (buddy's number, not a phone number)", async () => {
    await t.go("/member/class");
    await t.page.waitForSelector("#buddy-h");
    if (await t.page.locator(".bud-phone button:has-text('Show my number')").count()) {
      await t.page.click(".bud-phone button:has-text('Show my number')");
      await t.page.fill("#buddy-phone", "12");
      await t.page.click(".bud-phone button[type=submit]");
      await t.page.waitForSelector("#buddy-phone-err");
    }
  }],
  ["/member/class/workbook", async () => {
    await t.go("/member/class/workbook");
    await t.page.waitForSelector("#weeks-h");
    await t.page.click("button:has-text('Open all')");
  }],
  ["/member/class/workbook/all", async () => {
    await t.go("/member/class/workbook/all");
    await t.page.waitForSelector(".book-print");
  }],
  ["/member/class/workbook/1 (every lesson open)", async () => {
    await t.go("/member/class/workbook/1");
    await t.page.click("button:has-text('Open all')");
    await t.page.waitForSelector(".book-lesson[open] .read-table");
  }],
  ["/member/class/workbook/3", async () => {
    await t.go("/member/class/workbook/3");
    await t.page.waitForSelector(".book-entry");
    // In a running class the note box is ready first, before the lessons (Seth and A.J., Dec 29 2026).
    if (!await t.page.evaluate(() => !!(document.getElementById("notes-h").compareDocumentPosition(document.getElementById("lessons-h")) & Node.DOCUMENT_POSITION_FOLLOWING))) fail("in a running class the workbook opens on the lessons, not on the note box");
  }],
  ["/member/class/workbook/3 (opened at a lesson, with its figure)", async () => {
    await t.go("/member/class/workbook/3#r-how-weather-pace-and-mood-push-each-other");
    await t.page.waitForSelector(".book-lesson[open] .read-loop");
  }],
  ["/member/class/workbook/3 (a lesson open: an answer being written under it, a note typed)", async () => {
    await t.page.locator(".book-lesson[open] .book-prompt button", { hasText: "Write your answer" }).first().click();
    await t.page.waitForSelector(".book-lesson[open] .book-prompt textarea");
    await t.page.fill(".book-lesson[open] .book-lesson-notes textarea", "Slow down before the ridge.");
  }],
  ["/member/class/workbook/3 (on to the next lesson)", async () => {
    await t.page.click(".book-lesson[open] .book-next .go");
    await t.page.waitForSelector(".book-lesson[open] #r-pick-your-turnaround-time");
  }],
  ["/member/class/workbook/3 (every cue of a branch open)", async () => {
    await t.page.locator(".book-cues summary").click();
    await t.page.waitForSelector(".book-cues details[open] .book-cue-list");
  }],
  ["/member/class/workbook/7 (what they carried forward, every cue)", async () => {
    await t.go("/member/class/workbook/7");
    await t.page.waitForSelector(".book-carried");
    await t.page.waitForSelector(".book-cue-list");
  }],
  ["/member/class/workbook/3 (what you think, an answer open)", async () => {
    await t.go("/member/class/workbook/3");
    await t.page.waitForSelector(".book-entry");
    await t.page.click(".book-write .chip:has-text('Say what you think')");
    await t.page.click(".book-write .chip:has-text('What stood out')");
    // The first question in view: the ones under a lesson are folded away with it.
    await t.page.locator(".book-prompt button:visible", { hasText: "Write your answer" }).first().click();
    await t.page.waitForSelector(".book-prompt textarea");
  }],
  ["/member/class/workbook/3 (removing one)", async () => {
    await t.go("/member/class/workbook/3");
    await t.page.locator(".book-entry button", { hasText: "Remove" }).first().click();
    await t.page.waitForSelector(".book-entry [role=group]");
  }],
  ["/member/fitness", async () => {
    await t.go("/member/fitness");
    await t.page.waitForSelector(".fit-open");
  }],
  ["/member/fitness (missing minutes, the rest of the form open)", async () => {
    await t.page.$$eval("form details", (ds) => ds.forEach((d) => { d.open = true; }));
    await t.page.click("form .btn-red");
    await t.page.waitForSelector("form [role=alert]");
  }],
  ["/member/fitness/workouts", async () => {
    await t.go("/member/fitness/workouts");
    await t.page.waitForSelector(".fit-list > li");
  }],
  ["/member/fitness/challenges", async () => {
    await t.go("/member/fitness/challenges");
    await t.page.waitForSelector(".fit-list > li");
  }],
  ["/member/fitness/recipes", async () => {
    await t.go("/member/fitness/recipes");
    await t.page.waitForSelector(".fit-list > li");
  }],
  ["/member/fitness/leaderboard", async () => {
    await t.go("/api/member/sample/graduate");
    await t.go("/member/fitness/leaderboard");
    await t.page.waitForSelector(".lead-list");
  }],
  ["/member/fitness/leaderboard/<who>", async () => {
    await t.go("/member/fitness/leaderboard");
    await t.page.click(".lead-who a >> nth=0");
    await t.page.waitForSelector(".lead-results li");
  }],
  ["/member/class/workbook/2 (someone who finished: the lessons come first)", async () => {
    await t.go("/member/class/workbook/2");
    await t.page.waitForSelector("#lessons-h");
    if (!await t.page.evaluate(() => !!(document.getElementById("lessons-h").compareDocumentPosition(document.getElementById("notes-h")) & Node.DOCUMENT_POSITION_FOLLOWING))) fail("a finished member's workbook opens on the note box, not on the week's lessons");
  }],
  ["/member/class/workbook/3 (someone who finished: a lesson open, with what they wrote under it)", async () => {
    await t.go("/member/class/workbook/3#r-the-pace-of-the-slowest-boot");
    await t.page.waitForSelector(".book-lesson[open] .book-lesson-notes .book-entry");
  }],
  ["/member/fitness/stretch", async () => {
    await t.go("/member/fitness/stretch");
    await t.page.click("button:has-text('Bands')");
    await t.page.waitForSelector("ul.sent li");
  }],
  ["/member/fitness/leaderboard/send/run1 (from the leaderboard, the form with problems)", async () => {
    await t.go("/member/fitness/leaderboard");
    await t.page.selectOption(".lead-pick select", "run1");
    await t.page.click("a:has-text('Send your result')");
    await t.page.click("button:has-text('Send to WCF')");
    await t.page.waitForSelector("form [role=alert]");
  }],
  ["/member/fitness/leaderboard/send/run3 (one WCF sent back, and why)", async () => {
    await t.go("/member/fitness/leaderboard/send/run3");
    await t.page.waitForSelector("button:has-text('Send to WCF')");
  }],
  ["/member/fitness/leaderboard/send/murph (sent, waiting for WCF)", async () => {
    await t.go("/member/fitness/leaderboard/send/murph");
    // The passes share one server, and one result waits at a time: whichever comes first sends it.
    if (await t.page.$("#waits-h")) return;
    await t.page.getByLabel("Minutes").fill("41");
    await t.page.getByLabel("Seconds").fill("7");
    await t.page.click(".radios label:has-text('Women')");
    await t.page.setInputFiles("form input[type=file]", "public/icon-192.png");
    await t.page.waitForSelector("img.lead-proof");
    await t.page.getByLabel(/^I agree/).check();
    await t.page.click("button:has-text('Send to WCF')");
    await t.page.waitForSelector("#waits-h");
  }],
  ["/member/fitness/leaderboard (their class)", async () => {
    await t.go("/api/member/sample");
    await t.go("/member/fitness/leaderboard");
    await t.page.waitForSelector(".lead-list");
  }],
  ["/member/fitness/programs", async () => {
    await t.go("/member/fitness/programs");
    await t.page.waitForSelector(".fit-list > li");
  }],
  ["/member/fitness/programs/weekly-warrior", async () => {
    await t.go("/member/fitness/programs/weekly-warrior");
    await t.page.waitForSelector(".lift-day");
  }],
  ["/member/fitness/programs/weekly-warrior/1/1", async () => {
    await t.go("/member/fitness/programs/weekly-warrior/1/1");
    await t.page.waitForSelector(".lift-day");
  }],
  ["/member/fitness (weeks and lifts open)", async () => {
    await t.go("/member/fitness");
    for (const n of [0, 1]) await t.page.locator(".fit-open summary").nth(n).click();
    await t.page.click(".fit-trend summary");
    await t.page.waitForSelector(".fit-day table");
    await t.page.waitForSelector(".fit-trend select");
  }],
  ["/member/fitness/programs/weekly-warrior/2/2/1 (a target, reps typed and the weight still gray)", async () => {
    await t.go("/member/fitness/programs/weekly-warrior/2/2/1");
    await t.page.waitForSelector(".lift-goal strong");
    await t.page.locator(".lift-sets input").first().fill("8");
    await t.page.click('.lift-form button[type="submit"]');
    await t.page.waitForSelector(".lift-form [role=alert]");
  }],
  ["/member/fitness/programs/weekly-warrior/1/1/1", async () => {
    await t.go("/member/fitness/programs/weekly-warrior/1/1/1");
    await t.page.waitForSelector(".lift-form");
  }],
  ["/member/fitness/mine", async () => {
    await t.go("/member/fitness/mine");
    await t.page.waitForSelector(".fit-list > li");
  }],
  ["/member/fitness/mine/garage-day (share form open, about to delete)", async () => {
    await t.go("/member/fitness/mine/garage-day");
    await t.page.waitForSelector(".lift-day");
    await t.page.click('button:has-text("Share this workout")');
    await t.page.waitForSelector("section select");
    await t.page.click('button:has-text("Delete this workout")');
  }],
  ["/member/fitness/mine/garage-day/1", async () => {
    await t.go("/member/fitness/mine/garage-day/1");
    await t.page.waitForSelector(".lift-form");
  }],
  ["/member/fitness/build/garage-day (notes open, a name missing)", async () => {
    await t.go("/member/fitness/build/garage-day");
    await t.page.waitForSelector(".build-rows li");
    await t.page.click('button:has-text("Add an exercise")');
    await t.page.$$eval("form details", (ds) => ds.forEach((d) => { d.open = true; }));
    await t.page.fill("form input >> nth=0", "");
    await t.page.click("form .btn-red");
    await t.page.waitForSelector("form [role=alert]");
  }],
  ["/member/fitness/exercises", async () => {
    await t.go("/member/fitness/exercises");
    await t.page.waitForSelector("ul.sent li");
  }],
  ["/member/practice", async () => {
    await t.go("/member/practice");
    await t.page.waitForSelector(".cmds");
    await t.page.waitForSelector(".week-lines");
  }],
  ["/member/practice (missing minutes, and another day)", async () => {
    await t.page.click("form button:has-text('Change')");
    await t.page.click("form button:has-text('More commands')");
    if (await t.page.$(".list-more button")) await t.page.click(".list-more button");
    await t.page.click("form .btn-red");
    await t.page.waitForSelector("form [role=alert], form .error, form .notice-plain");
  }],
  ["/member/practice (earlier notes, where they trained and the weather)", async () => {
    await t.go("/member/practice");
    await t.page.click(".cmds input[type=checkbox]"); // the last practice's skill: its notes show
    await t.page.waitForSelector(".earlier");
    await t.page.click(".where button:has-text('Get the weather')");
    await t.page.waitForSelector(".where [role=alert], .where .error");
    await t.page.fill(".where input[type=time]", "00:01");
    await t.page.fill(".where input[type=text]", "100 Example St, Sampletown, FL");
    await t.page.click(".where button:has-text('Get the weather')");
    await t.page.waitForSelector(".where-got");
  }],
  ["/member/practice/sit (a command with its lesson)", async () => {
    await t.go("/member/practice/sit");
    await t.page.waitForSelector(".ls-slide");
  }],
  ["/member/practice/recall (what it means, a draft, with a video)", async () => {
    await t.go("/member/practice/recall");
    await t.page.waitForSelector("#about-h");
  }],
  ["/member/practice/down (no lesson yet)", async () => {
    await t.go("/member/practice/down");
    await t.page.waitForSelector("#level-h");
  }],
  ["/member/dog (adding the dog's photo)", async () => {
    await t.go("/member/dog");
    await t.page.click(".dog-photo-head button");
    await pickPhoto(t.page, ".dog-photo .photo-controls input[type=range]");
  }],
  ["/member/dog (a new name for the dog)", async () => {
    await t.go("/member/dog");
    await t.page.click(".dog-photo-head button:has-text('Change name')");
    await t.page.fill(".dog-photo form input", "123");
    await t.page.click(".dog-photo form button[type=submit]");
    await t.page.waitForSelector(".dog-photo .field-error:has-text('Type a name of up to')");
  }],
  ["/member/dog (fixing a receipt)", async () => {
    await t.go("/member/dog");
    await t.page.waitForSelector(".sent");
    await t.page.click(".sent li .row-actions button:has-text('Fix details')");
    await t.page.waitForSelector("form.amend");
  }],
  ["/member/dog-lessons (a lesson open to read)", async () => {
    await t.go("/member/dog-lessons");
    await t.page.waitForSelector(".dog-lessons");
    await t.page.click(".dog-lessons summary");
  }],
  ["/member/one-on-one (another time, notes open)", async () => {
    await t.go("/member/one-on-one");
    await t.page.click(".os-notes summary");
    await t.page.click(".coming button:has-text('This time')");
    await t.page.waitForSelector("#other-h");
  }],
  ["/member/training", async () => {
    await t.go("/member/training");
    await t.page.waitForSelector(".mods");
  }],
  ["/member/training/0 (passed, with answers)", async () => {
    await t.go("/member/training/0?tab=quiz");
    await t.page.waitForSelector(".review", { state: "visible" });
  }],
  ["/member/training/0 (signed)", async () => {
    await t.go("/member/training/0?tab=sign");
    await t.page.waitForSelector("#sign-h", { state: "visible" });
  }],
  ["/member/training/1 (lesson, every kind of note)", async () => {
    await t.go("/member/training/1?part=2");
    await t.page.waitForSelector(".ls-held");
  }],
  ["/member/training/1 (a note on the slide)", async () => {
    await t.page.locator(".book-write .chip", { hasText: "Take a note" }).first().click();
    await t.page.waitForSelector(".book-box textarea");
  }],
  ["/member/training/1 (the module's whole workbook open)", async () => {
    await t.go("/member/training");
    await t.go("/member/training/1#book-h");
    await t.page.waitForSelector(".book-prompt", { state: "visible" });
  }],
  ["/member/training/1 (the lesson again)", async () => {
    await t.go("/member/training/1?part=2");
    await t.page.waitForSelector(".ls-held");
  }],
  ["/member/training/1 (lesson, a table)", async () => {
    await t.page.click(".ls-nav .btn-red >> nth=0");
    await t.page.waitForSelector(".ls-table");
  }],
  ["/member/training/1 (lesson, its last part with the files)", async () => {
    await t.page.click(".ls-nav .btn-red >> nth=0");
    await t.page.waitForSelector("#read-h");
  }],
  ["/member/training/1 (quiz)", async () => {
    await t.page.click(".ls-nav .btn-red:has-text('Go to the quiz') >> nth=0");
    await t.page.click("button:has-text('Start the quiz')");
    await t.page.waitForSelector(".quiz");
  }],
  ["/member/training/1 (unanswered)", async () => {
    await t.page.click(".quiz ~ button[type=submit]");
    await t.page.waitForSelector(".q-missing");
  }],
  ["/member/training/2 (locked)", async () => {
    await t.go("/member/training/2");
    await t.page.waitForSelector(".lede");
  }],
  ["/member/checks", async () => {
    await t.go("/member/checks");
    await t.page.waitForSelector(".mods");
  }],
  ["/member/checks/1 (done, with answers and why)", async () => {
    await t.go("/member/checks/1");
    await t.page.waitForSelector(".review");
  }],
  ["/member/checks/2 (questions)", async () => {
    // The passes share one sample member, so another pass may have sent this week already.
    await t.go("/member/checks/2");
    await t.page.waitForSelector(".quiz, .review");
    if (!(await t.page.$(".quiz"))) await t.page.click("text=Take this check again");
    await t.page.waitForSelector(".quiz");
  }],
  ["/member/checks/2 (unanswered)", async () => {
    await t.page.click("form .btn-red");
    await t.page.waitForSelector(".q-missing");
  }],
  ["/member/checks/2 (sent)", async () => {
    for (const fs of await t.page.$$(".quiz fieldset")) await (await fs.$("input[type=radio]")).check();
    await t.page.click("form .btn-red");
    await t.page.waitForSelector(".result");
  }],
  ["/member/checks/5 (not open yet)", async () => {
    await t.go("/member/checks/5");
    await t.page.waitForSelector(".notice-plain");
  }],
  ["/member/account", async () => {
    await t.go("/member/account");
    await t.page.waitForSelector("#devices-h");
    await t.page.waitForSelector(".devices li");
    await t.page.waitForFunction(() => !document.body.textContent.includes("Loading"));
  }],
  ["/member/account (adding a passkey)", async () => {
    await t.page.click("button:has-text('Add a passkey on this device')");
    await t.page.waitForSelector("#add-key-h");
  }],
  ["/member/account (a phone number that can't be read)", async () => {
    await t.go("/member/account");
    await t.page.click("button:has-text('your phone number')");
    await t.page.fill("section[aria-labelledby=number-h] input", "555-0143");
    await t.page.click("button:has-text('Save my number')");
    await t.page.waitForSelector("section[aria-labelledby=number-h] .field-error");
  }],
  ["/member/class (menu hidden)", async () => {
    await t.go("/member/class");
    await foldMenu(t.page, "hidden");
    await t.page.waitForSelector(".sessions");
  }],
  ["/member/class (menu shown again)", async () => {
    await foldMenu(t.page, "shown");
  }],
  ["/member/class (menu arranging, a group open, a page pinned)", async () => {
    await t.go("/member/class");
    if (t.page.viewportSize().width < 1000) await t.page.click(".menu-btn");
    await arrangeMenu(t.page, ".member-nav", "Resiliency", "Weekly checks");
  }],
  ["/member/account (largest text)", async () => {
    await t.go("/member/account");
    // Text size and read-aloud open from the header's "Reading help" button, and stay open once opened.
    await t.page.click(".rh-toggle");
    await t.page.waitForSelector(".reading-help button[aria-pressed='true']:focus");
    await t.page.click(".reading-help button:has-text('Largest')");
    await t.page.waitForSelector(".member[data-text='3'] .devices li");
  }],
  ["/member/class (largest text)", async () => {
    await t.go("/member/class");
    await t.page.waitForSelector(".member[data-text='3'] .sessions");
  }],
  ["/member/privacy (largest text)", async () => {
    await t.go("/member/privacy");
    await t.page.waitForSelector(".legal[data-text='3'] .reading-help");
  }],
  ["/member (largest text)", async () => {
    await t.go("/member");
    await t.page.waitForSelector(".member[data-text='3'] .to-do");
    await t.page.click(".reading-help button:has-text('Standard')");
    await t.page.waitForSelector(".member[data-text='1']");
  }],
  ["/accessibility (reading help open)", async () => {
    await t.go("/accessibility");
    await t.page.waitForSelector(".legal[data-text='1'] .reading-help");
  }],
  ["/member (reading help hidden again)", async () => {
    await t.go("/member");
    await t.page.click(".reading-help .rh-hide");
    await t.page.waitForSelector(".rh-toggle[aria-expanded='false']:focus");
  }],
  ["/member (sign-out warning)", async () => {
    await t.page.clock.install();
    await t.go("/member");
    await t.page.waitForSelector(".to-do");
    await t.page.clock.fastForward("26:00");
    await t.page.waitForSelector("dialog[open]");
  }],
];

/** The first step of the "member" part. It signs in as the sample member itself, so nothing after it needs an earlier step. */
const MEMBER_FROM = "/member";

/** Runs one part of the list, or all of it. Every entry is in exactly one part. */
async function checkAll(t, check) {
  const pages = [...PUBLIC, ...await signIn(t, !PART || PART === "pages" ? check : async () => {}), ...DOG_PARTS], steps = memberSteps(t);
  const cut = steps.findIndex(([name]) => name === MEMBER_FROM);
  if (cut < 1) throw new Error(`No step is called ${MEMBER_FROM}`);
  if (!PART || PART === "pages") for (const p of pages) await check(p);
  if (!PART || PART === "staff") for (const [name, ready] of steps.slice(0, cut)) await check(name, ready);
  if (!PART || PART === "member") for (const [name, ready] of steps.slice(cut)) await check(name, ready);
}

/** Buttons whose words touch their frame, or that touch the next button or the words beside them. */
async function spaceCheck(page, where) {
  for (const b of await page.evaluate(buttonSpace)) fail(`${where}: ${b.kind} (${b.px}px): "${b.text}" at ${b.at}${b.more && `, next to ${b.more}`}`);
}

async function axeCheck(colorScheme) {
  const t = await open(colorScheme, { width: 1280, height: 900 });
  const check = async (path, ready) => {
    await (ready ? ready() : t.go(path));
    await t.page.addScriptTag({ content: axeSource });
    const res = await t.page.evaluate(async (tags) => await window.axe.run(document, { runOnly: tags }), TAGS);
    for (const v of res.violations) fail(`[${colorScheme}] ${path}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
    if (colorScheme === COLORS[0]) await spaceCheck(t.page, `${path} at 1280px`);
  };
  await checkAll(t, check);
  await t.ctx.close();
}

async function reflowCheck(colorScheme) {
  const t = await open(colorScheme, { width: 320, height: 800 });
  const check = async (path, ready) => {
    await (ready ? ready() : t.go(path));
    const w = await t.page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 320) fail(`[${colorScheme}] ${path}: scrolls sideways at 320px (${w}px wide)`);
    if (colorScheme === COLORS[0]) {
      // A usual phone, for the room around the buttons: at 320px some rows are allowed to be tight.
      await t.page.setViewportSize({ width: 390, height: 844 });
      await spaceCheck(t.page, `${path} at 390px`);
      await t.page.setViewportSize({ width: 320, height: 800 });
    }
  };
  await checkAll(t, check);
  await t.ctx.close();
}

// Independent passes, each in its own browser context, run side by side: two for each color scheme.
try {
  await Promise.all(COLORS.flatMap((c) => [axeCheck(c), reflowCheck(c)]));
} finally {
  await browser.close();
}
if (failures) { console.error(`${failures} accessibility problem(s)`); process.exit(1); }
console.log(`Accessibility check passed: 0 axe violations, no sideways scrolling at 320px, room around every button (${COLORS.join(" and ")}${PART ? `, ${PART} part` : ""}).`);
