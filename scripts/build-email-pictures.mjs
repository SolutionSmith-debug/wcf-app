// Draws the pictures in the app's emails: the header, and every button in worker/email-buttons.json (Seth, Dec 29 2026: "branded emails with
// branded buttons"). They are pictures because Gmail's dark mode repaints colors, and WCF's red must stay #DB0000. It leaves pictures alone.
//   npm run email-pictures
// To add a button: put its words in worker/email-buttons.json with a look ("red" or "line") and w 0, run this, and commit the new picture.
// Mail services keep a picture for a long time, so a new design goes in a new folder (DIR here and PICTURES in worker/mail.ts).
// An email already sent still asks for the old folder: leave it there.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const DIR = "public/email/1", LIST = "worker/email-buttons.json", KIT = "https://use.typekit.net/run4stp.css";
const buttons = JSON.parse(readFileSync(LIST, "utf8"));
// Fetched here and put in the page whole, so drawing doesn't depend on how the browser reaches the network.
const fetched = (url) => execFileSync("curl", ["-sSf", url], { maxBuffer: 1e7 });
const face = /url\("([^"]+)"\) format\("woff2"\)[^}]*font-style:normal;font-weight:700/.exec(fetched(KIT).toString());
if (!face) throw new Error("The font kit has no bold.");
const brand = readFileSync("public/brand-white.png").toString("base64");

const css = `
  @font-face { font-family: P; font-weight: 700; src: url(data:font/woff2;base64,${fetched(face[1]).toString("base64")}); }
  * { margin: 0; box-sizing: border-box; } body { background: transparent; font: 700 16px/1 P; }
  #head { width: 600px; height: 112px; background: #0D0D0D; border-bottom: 6px solid #DB0000; display: flex; align-items: center; justify-content: center; }
  #head img { width: 490px; }
  .b { --c: 12px; --i: 12.83px; display: inline-flex; align-items: center; height: 50px; padding: 1px 26px 0; white-space: nowrap; position: relative; isolation: isolate;
    clip-path: polygon(var(--c) 0, 100% 0, 100% calc(100% - var(--c)), calc(100% - var(--c)) 100%, 0 100%, 0 var(--c)); }
  .red { background: #DB0000; color: #FFF; text-transform: uppercase; letter-spacing: .07em; }
  .line { background: #0D0D0D; color: #0D0D0D; }
  .line::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #FFF;
    clip-path: polygon(var(--i) 2px, calc(100% - 2px) 2px, calc(100% - 2px) calc(100% - var(--i)), calc(100% - var(--i)) calc(100% - 2px), 2px calc(100% - 2px), 2px var(--i)); }`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 700, height: 1600 } });
await page.setContent(`<style>${css}</style><div id="head"><img src="data:image/png;base64,${brand}"></div>${Object.entries(buttons).map(([t, b]) => `<p><span class="b ${b.look}">${esc(t)}</span></p>`).join("")}`);
await page.evaluate(async () => { await document.fonts.load("700 16px P"); await document.fonts.ready; });
if (!(await page.evaluate(() => document.fonts.check("700 16px P")))) throw new Error("The font didn't load.");
mkdirSync(DIR, { recursive: true });
await page.locator("#head").screenshot({ path: `${DIR}/header.png` });
for (const [i, b] of Object.values(buttons).entries()) {
  const el = page.locator(".b").nth(i);
  // A whole number of points wide, so the email can say its exact size.
  b.w = await el.evaluate((e) => { const w = Math.ceil(e.getBoundingClientRect().width); e.style.width = `${w}px`; return w; });
  await el.screenshot({ path: `${DIR}/${b.file}.png`, omitBackground: true });
}
await browser.close();
writeFileSync(LIST, `{\n${Object.entries(buttons).map(([t, b]) => `  ${JSON.stringify(t)}: ${JSON.stringify(b)}`).join(",\n")}\n}\n`);
