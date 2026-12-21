// Accessibility check (WCAG 2.2 A/AA + best practice) with axe-core, light and dark mode,
// against the running dev server in sample-data mode. Also checks there is no sideways
// scrolling at 320 px (reflow). Exits 1 on any violation.
// Usage: npm run dev (with DEV_MOCK=1 in .dev.vars), then: npm run a11y
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const BASE = process.env.A11Y_BASE ?? "http://localhost:5173";
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PUBLIC = ["/login", "/privacy", "/terms", "/cookies", "/accessibility", "/member/signin", "/member/reset", "/join", "/member/privacy", "/member/terms"];

const browser = await chromium.launch();
let failures = 0;
const fail = (msg) => { failures++; console.error(msg); };

/** A signed-in page of its own, plus the list of pages to check. */
async function open(colorScheme, viewport) {
  const ctx = await browser.newContext({ colorScheme, viewport });
  const page = await ctx.newPage();
  // Fonts come from Adobe; skip them so the check doesn't depend on that network.
  await page.route(/typekit\.net/, (r) => r.abort());
  const go = async (path) => {
    await page.goto(BASE + path);
    await page.waitForLoadState("networkidle");
  };
  return { ctx, page, go };
}
async function signIn({ page, go }) {
  await go("/auth/login?return=/");
  const person = await page.$eval('a[href^="/person/"]', (a) => a.getAttribute("href"));
  return ["/", "/work", "/work?filter=mine", person, "/people", "/resiliency", "/resiliency?cohort=a0YSAMPLE000003", "/service-dog", "/summary", "/summary/resiliency?days=7", "/summary/service-dog?days=7", "/summary/community?days=7", "/systems", "/menu"];
}

/** Member pages that need a click or a sign-in first. Each step leaves the page ready to check. */
const memberSteps = (t) => [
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
  ["/member", async () => {
    await t.go("/api/member/sample");
    await t.page.waitForSelector(".steps");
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
    await t.page.click("button[type=submit]");
    await t.page.waitForSelector("#left-h");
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
  }],
  ["/member/course", async () => {
    await t.go("/member/course");
    await t.page.waitForSelector(".weeks");
  }],
  ["/member/graduates", async () => {
    await t.go("/member/graduates");
    await t.page.waitForSelector(".names");
  }],
  ["/member/account", async () => {
    await t.go("/member/account");
    await t.page.waitForSelector("#devices-h");
  }],
  ["/member (sign-out warning)", async () => {
    await t.page.clock.install();
    await t.go("/member");
    await t.page.waitForSelector(".steps");
    await t.page.clock.fastForward("26:00");
    await t.page.waitForSelector("dialog[open]");
  }],
];

async function axeCheck(colorScheme) {
  const t = await open(colorScheme, { width: 1280, height: 900 });
  const check = async (path, ready) => {
    await (ready ? ready() : t.go(path));
    await t.page.addScriptTag({ content: axeSource });
    const res = await t.page.evaluate(async (tags) => await window.axe.run(document, { runOnly: tags }), TAGS);
    for (const v of res.violations) fail(`[${colorScheme}] ${path}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
  };
  for (const p of PUBLIC) await check(p);
  for (const p of await signIn(t)) await check(p);
  for (const [name, ready] of memberSteps(t)) await check(name, ready);
  await t.ctx.close();
}

async function reflowCheck(colorScheme) {
  const t = await open(colorScheme, { width: 320, height: 800 });
  const check = async (path, ready) => {
    await (ready ? ready() : t.go(path));
    const w = await t.page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 320) fail(`[${colorScheme}] ${path}: scrolls sideways at 320px (${w}px wide)`);
  };
  for (const p of PUBLIC) await check(p);
  for (const p of await signIn(t)) await check(p);
  for (const [name, ready] of memberSteps(t)) await check(name, ready);
  await t.ctx.close();
}

// Four independent passes, each in its own browser context, run side by side.
try {
  await Promise.all(["light", "dark"].flatMap((c) => [axeCheck(c), reflowCheck(c)]));
} finally {
  await browser.close();
}
if (failures) { console.error(`${failures} accessibility problem(s)`); process.exit(1); }
console.log("Accessibility check passed: 0 axe violations, no sideways scrolling at 320px (light and dark).");
