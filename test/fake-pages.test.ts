// What helps people tell WCF from someone pretending to be WCF: the caution under a web address in someone's words, and what our code emails say.
import { describe, expect, it } from "vitest";
import { hasOtherSite } from "../src/lib/web-address";
import { REAL_WCF } from "../src/lib/real-wcf";
import { MEMBER_DOCS, STAFF_DOCS } from "../src/legal/links";
import { render } from "../worker/mail";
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
    for (const body of [m.text, m.html]) expect(body).toContain(`only at ${host}`);
  });
  it("a new-device one names the device that asked, made safe for the page", () => {
    expect(render("device", APP, "123456", { device: "Chrome on Windows" }).text).toContain("on a new device: Chrome on Windows.");
    expect(render("device", APP, "123456", { device: "<b>x</b>" }).html).not.toContain("<b>x</b>");
  });
});

it("the page about fake emails is in every footer", () => {
  for (const docs of [MEMBER_DOCS, STAFF_DOCS]) expect(docs).toContainEqual(REAL_WCF);
});
