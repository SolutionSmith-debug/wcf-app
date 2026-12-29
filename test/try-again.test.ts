// A staff page that didn't load can be asked again, without going somewhere else first.
import { describe, expect, it } from "vitest";
import workPage from "../src/pages/WorkPage.tsx?raw";
import afterCourse from "../src/components/AfterCourse.tsx?raw";
import quickFind from "../src/components/QuickFind.tsx?raw";

const part = (text: string, name: string) => text.slice(text.indexOf(`function ${name}(`));

describe("Try again", () => {
  it("is on the follow-ups list", () => {
    expect(part(workPage, "FollowUps")).toContain("<LoadError err={err} retry={retry} />");
  });
  it("is on After the course, except when someone may not see it", () => {
    const panel = part(afterCourse, "AfterCoursePanel");
    expect(panel).toContain("return err && retry ? (");
    expect(panel).toContain("<LoadError err={err} retry={retry} />");
  });
  it("is what Enter does in quick search after a search that failed", () => {
    expect(quickFind).toContain("if (err) now(); else");
  });
});
