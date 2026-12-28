import { describe, expect, it } from "vitest";
import notices from "../src/legal/content.tsx?raw";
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
});
