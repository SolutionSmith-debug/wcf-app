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
const PUBLIC = ["/login", "/privacy", "/terms", "/cookies", "/accessibility"];

const browser = await chromium.launch();
let failures = 0;
try {
  for (const colorScheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ colorScheme, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    // Fonts come from Adobe; skip them so the check doesn't depend on that network.
    await page.route(/typekit\.net/, (r) => r.abort());
    const check = async (path) => {
      await page.goto(BASE + path);
      await page.waitForLoadState("networkidle");
      await page.addScriptTag({ content: axeSource });
      const res = await page.evaluate(async (tags) => await window.axe.run(document, { runOnly: tags }), TAGS);
      for (const v of res.violations) {
        failures++;
        console.error(`[${colorScheme}] ${path}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`);
      }
    };
    for (const p of PUBLIC) await check(p);
    await page.goto(`${BASE}/auth/login?return=/`);
    await page.waitForLoadState("networkidle");
    const person = await page.$eval('a[href^="/person/"]', (a) => a.getAttribute("href"));
    const signedIn = ["/", "/work", "/work?filter=mine", person, "/people", "/people?q=okafor", "/resiliency", "/resiliency?cohort=a0YSAMPLE000003", "/service-dog", "/systems", "/menu"];
    for (const p of signedIn) await check(p);
    await page.setViewportSize({ width: 320, height: 800 });
    for (const p of [...PUBLIC, ...signedIn]) {
      await page.goto(BASE + p);
      await page.waitForLoadState("networkidle");
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      if (w > 320) { failures++; console.error(`[${colorScheme}] ${p}: scrolls sideways at 320px (${w}px wide)`); }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (failures) { console.error(`${failures} accessibility problem(s)`); process.exit(1); }
console.log("Accessibility check passed: 0 axe violations, no sideways scrolling at 320px (light and dark).");
