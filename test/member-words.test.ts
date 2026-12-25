import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api";
import { memberError, trainingError } from "../src/member/api";
import trainingPage from "../src/member/TrainingPage.tsx?raw";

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
    expect(memberError(new ApiError(409, "changed"))).toBe("Your application is open in another window. Reload this page to carry on.");
    expect(memberError(new ApiError(400, "incomplete"))).toBe("Some answers still need finishing.");
    // The page's two forms, the acknowledgment and the quiz, both read their answers this way.
    expect(trainingPage.match(/useAction\(\w+\)/g)).toEqual(["useAction(trainingError)", "useAction(trainingError)"]);
  });
});
