// What helps people tell WCF from someone pretending to be WCF: the caution under a web address in someone's words, and what our code emails say.
import { describe, expect, it } from "vitest";
import { hasOtherSite } from "../src/lib/web-address";
import { REAL_WCF } from "../src/lib/real-wcf";
import { MEMBER_DOCS, STAFF_DOCS } from "../src/legal/links";
import BUTTONS from "../worker/email-buttons.json";
import { PICTURES, render, type MailKind } from "../worker/mail";
import { APP } from "./member-helpers";

describe("a web address in someone's words", () => {
  it.each([
    "https://example.com", "see HTTP://Example.com/login now", "hxxps://example.zip", "www.example.anything", "go to wcf-help.com.", "(sign-in.example.org)", "bit.ly/abc", "example.travel/deal",
    "https://warriorschoice.org.example.com/member", "https://warriorschoice.org@example.com", "warriorschoice.org.example.com", "warriorschoice.com", "warriors-choice.org", "wаrriorschoice.org",
    "warriorschoice.org and example.com", "http://192.0.2.7/x", "one,example.com",
  ])("counts %s", (t) => expect(hasOtherSite(t)).toBe(true));

  it.each([
    null, undefined, "", "Did 3 miles.Then rested", "Ran 5.5 miles at 9.30", "e.g. the park", "Dr. Smith said so...ok", "https://warriorschoice.org/events", "Look at www.warriorschoice.org.", "warriorschoice.org",
    "my form.pdf is in", "Good job!Me too", "write to info@warriorschoice.org",
  ])("leaves %s alone", (t) => expect(hasOtherSite(t)).toBe(false));

  it("stays quick on the longest post", () => {
    const from = Date.now();
    for (const t of ["a.".repeat(1000), "a-".repeat(1000), "www.".repeat(500), "a".repeat(2000)]) hasOtherSite(t);
    expect(Date.now() - from).toBeLessThan(1000);
  });
});

describe("emails that carry a code", () => {
  const host = new URL(APP).host;
  it.each(["invite", "signup", "device", "reset"] as const)("%s says the one address to type it at", (kind) => {
    const m = render(kind, APP, "123456");
    for (const body of [m.text, m.html.replace(/<[^>]+>/g, "")]) expect(body).toContain(`only at ${host}`);
  });
  it("a new-device one names the device that asked, made safe for the page", () => {
    expect(render("device", APP, "123456", { device: "Chrome on Windows" }).text).toContain("on a new device: Chrome on Windows.");
    expect(render("device", APP, "123456", { device: "<b>x</b>" }).html).not.toContain("<b>x</b>");
  });
});

describe("how every email looks", () => {
  const KINDS: MailKind[] = ["invite", "signup", "exists", "device", "reset", "changed", "passkey", "reminder", "news", "message"];
  const pictures = Object.keys(import.meta.glob("../public/email/**/*.png")).map((f) => f.replace("../public", ""));
  /** Everything an email opens or loads, without the emergency box's own phone numbers. */
  const CALLS = ["tel:988", "sms:838255", "tel:911"];
  const links = (html: string) => [...html.matchAll(/ (?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((l) => !CALLS.includes(l));

  it("has a picture for the header and every button", () => {
    for (const f of ["header", ...Object.values(BUTTONS).map((b) => b.file)]) expect(pictures).toContain(`${PICTURES}/${f}.png`);
    for (const b of Object.values(BUTTONS)) expect(b.w).toBeGreaterThan(100);
  });
  it.each(KINDS)("%s opens and loads the app's own pages only, and has no red that Gmail could repaint", (kind) => {
    const { html, text } = render(kind, APP, "123456", kind === "reminder" ? { dueOn: "2027-01-04", past: false } : undefined);
    expect(links(html).length).toBeGreaterThan(1);
    for (const l of links(html)) expect(new URL(l).origin).toBe(APP);
    expect(html).not.toMatch(/#DB0000|#8B0000|\bred\b/i);
    expect(html).not.toContain("123456\"");
    // Never the code in an address, and never in the line a phone shows before the email is opened.
    for (const l of links(html)) expect(l).not.toContain("123456");
    expect(/<div style="display:none[^>]*>([^<]*)</.exec(html)![1]).not.toContain("123456");
    expect(text).toContain(`${APP}/is-it-wcf`);
    // The crisis line's own name says nothing about who the email is for.
    expect((html + text).replaceAll("Veterans Crisis Line", "")).not.toMatch(/resiliency|service dog|veteran/i);
  });
  it("sends no main button with a code that belongs to the page that asked for it", () => {
    for (const kind of ["signup", "device", "reset"] as const) expect(render(kind, APP, "123456").html).not.toContain("/member/signin\"");
    for (const kind of ["signup", "reset"] as const) expect(links(render(kind, APP, "123456").html)).toEqual([`${APP}${PICTURES}/header.png`, `${APP}/is-it-wcf`]);
  });
  it("tells someone invited what the app is, with a button to the page", () => {
    const m = render("invite", APP, "123456");
    expect(m.html).toContain(`href="${APP}/join"`);
    expect(m.html).toContain('alt="Create your account"');
    expect(m.text).toContain("About the WCF app: It's your own place");
    expect(m.text).toContain(`Create your account: ${APP}/join`);
  });
  // Seth, Dec 31 2026: invitations carry the emergency numbers. The words are the ones he was shown.
  it("gives someone invited the numbers to call in a crisis, as words and as links", () => {
    const m = render("invite", APP, "123456");
    expect(m.text).toContain("In crisis right now? Call 988 and press 1, or text 838255, for the Veterans Crisis Line, day or night. If anyone is in immediate danger, call 911.");
    for (const to of ["tel:988", "sms:838255", "tel:911"]) expect(m.html).toContain(`href="${to}"`);
    expect(m.html).not.toMatch(/\[Call|\]\(tel/);
    expect(render("reset", APP, "123456").text).not.toContain("988");
  });
});

it("the page about fake emails is in every footer", () => {
  for (const docs of [MEMBER_DOCS, STAFF_DOCS]) expect(docs).toContainEqual(REAL_WCF);
});
