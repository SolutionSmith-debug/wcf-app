import { describe, expect, it } from "vitest";
import notices from "../src/legal/content.tsx?raw";
import { ownPhone } from "../src/lib/call";
import callMe from "../src/member/CallMe.tsx?raw";
import trainingPage from "../src/member/TrainingPage.tsx?raw";

// The page's own files are checked with the browser's types, not the Worker's, so they are loaded by name here.
const page = async <T,>(files: Record<string, () => Promise<unknown>>) => (await Object.values(files)[0]()) as T;
type Words = (e: unknown) => string;
const { memberError, trainingError } = await page<{ memberError: Words; trainingError: Words }>(import.meta.glob("../src/member/api.ts"));
const { ApiError } = await page<{ ApiError: new (status: number, code: string, body?: Record<string, unknown>) => Error }>(import.meta.glob("../src/lib/api.ts"));

describe("what a member reads when an answer is refused", () => {
  it("on the dog training page, says what happened to the acknowledgment or the quiz, not to an application", () => {
    // Salesforce answers "changed" when WCF updated the acknowledgment after the page opened, and "incomplete" for a quiz
    // with a question left out. The service dog application uses both words too, for something else.
    expect(trainingError(new ApiError(409, "changed"))).toBe("This acknowledgment was just updated. Reload the page, read the new version, and sign again.");
    expect(trainingError(new ApiError(400, "incomplete"))).toBe("Some questions don't have an answer yet. Answer every question, then send again.");
    // Everything else reads as it does on any other page.
    for (const e of [new ApiError(400, "bad_name"), new ApiError(409, "not_open"), new ApiError(429, "slow_down", { retryAfter: 30 }), new TypeError("offline")])
      expect(trainingError(e)).toBe(memberError(e));
    // The application keeps its own words for the same two.
    expect(memberError(new ApiError(409, "changed"))).toBe("Your application was changed in another window, so this wasn't saved. Reload this page to carry on with the newest copy.");
    expect(memberError(new ApiError(400, "incomplete"))).toBe("Some answers still need finishing.");
    // The page's two forms, the acknowledgment and the quiz, both read their answers this way.
    expect(trainingPage.match(/useAction\(\w+\)/g)).toEqual(["useAction(trainingError)", "useAction(trainingError)"]);
  });

  it("after asking for a call, promises what the privacy notice does: business hours, never a number of days", () => {
    expect(callMe).toContain('"Someone from WCF will call you during business hours."');
    expect(callMe).not.toMatch(/\bdays?\b[^\n]*"|within \d/i);
    expect(notices.replace(/\s+/g, " ")).toContain("call you back during business hours");
  });

  it("reads a phone number however it is typed, in the form Salesforce takes", () => {
    for (const s of ["352-555-0143", "(352) 555 0143", "1 352 555 0143", "+1 (352) 555-0143", " 3525550143 "]) expect(ownPhone(s), s).toBe("(352) 555-0143");
    expect(ownPhone("+44 20 7946 0958")).toBe("+442079460958");
    // Ten digits with a country code are not a U.S. number.
    expect(ownPhone("+45 23 45 67 89")).toBe("+4523456789");
    for (const s of ["", "555-0143", "052-555-0143", "352-555-0143 x2", "call me", "+", "+1", "+352", "+123", "44 20 7946 0958"]) expect(ownPhone(s), s).toBeNull();
    const form = /^(?:\([2-9]\d{2}\) [2-9]\d{2}-\d{4}|\+[2-9]\d{7,14})$/;
    for (const s of ["352-555-0143", "+44 20 7946 0958"]) expect(ownPhone(s)).toMatch(form);
  });

  it("after the sign-in has ended, says so, instead of blaming WCF's side and saying to try again in a minute", async () => {
    // A save answers 401 with one of these three words when the member signed out in another tab or on another
    // device, changed the password elsewhere, or ran into a time limit. Trying again can never work.
    const read = (code: string) => memberError(new ApiError(401, code));
    for (const code of ["idle", "expired", "unauthenticated"]) {
      expect(read(code), code).not.toBe("Something went wrong on our side. Try again in a minute.");
      expect(read(code), code).toMatch(/sign in again/);
      // What they typed is still on the page, and is gone once they reload.
      expect(read(code), code).toMatch(/Copy anything you typed/);
    }
    expect(read("idle")).toMatch(/30 minutes/);
    expect(read("expired")).toMatch(/12-hour/);
  });

  it("refused in a word an older open page doesn't know, says to reload, and keeps the usual words for a failure on WCF's side", () => {
    // Seth, Dec 29 2026: a page opened before an update got a new answer and read "Something went wrong on our side".
    const ours = "Something went wrong on our side. Try again in a minute.";
    for (const status of [400, 403, 404, 409, 413]) {
      const words = memberError(new ApiError(status, "a_word_from_a_newer_app"));
      expect(words, String(status)).toMatch(/out of date/);
      expect(words, String(status)).toMatch(/Copy anything you typed, then reload the page/);
    }
    for (const [status, code] of [[500, "internal_error"], [502, "http_502"], [503, "a_word_from_a_newer_app"], [429, "http_429"], [408, "http_408"]] as const)
      expect(memberError(new ApiError(status, code)), code).toBe(ours);
    // Not an answer at all is still about the connection.
    expect(memberError(new TypeError("offline"))).toMatch(/internet connection/);
  });

  it("when an invitation doesn't match, points to signing in too, never saying whether there is an account", () => {
    const words = memberError(new ApiError(400, "bad_invite"));
    expect(words).toMatch(/If you already have an account, sign in instead\.$/);
    expect(words).not.toMatch(/you have an account|there is (already )?an account/i);
  });
});
