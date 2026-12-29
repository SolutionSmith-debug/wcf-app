// A page that asks for two things must say so when either one fails. One that looks at only the first error shows "Loading" for good.
import { describe, expect, it } from "vitest";

const pages = import.meta.glob("../src/pages/Board*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("the board pages when something doesn't load", () => {
  it("catches the error of everything they ask for, and offers Try again", () => {
    expect(Object.keys(pages).length).toBeGreaterThan(2);
    for (const [file, text] of Object.entries(pages)) {
      const reads = [...text.matchAll(/const \{([^}]*)\} = useData\(/g)].map((m) => m[1]);
      for (const names of reads) {
        const err = /\berr(?:: (\w+))?/.exec(names), retry = /\bretry(?:: (\w+))?/.exec(names);
        expect([!!err, !!retry], `${file}: {${names}}`).toEqual([true, true]);
        expect(text, `${file}: {${names}}`).toContain(`retry={${retry![1] ?? "retry"}}`);
      }
    }
  });
});
