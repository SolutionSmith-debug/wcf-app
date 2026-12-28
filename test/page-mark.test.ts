import { afterEach, expect, it, vi } from "vitest";

// The page's own files are checked with the browser's types, not the Worker's, so they are loaded by name here.
const page = async <T,>(files: Record<string, () => Promise<unknown>>) => (await Object.values(files)[0]()) as T;
type Send = (path: string, init?: RequestInit) => Promise<unknown>;
const { send } = await page<{ send: Send }>(import.meta.glob("../src/lib/api.ts"));
const { memberApi } = await page<{ memberApi: { openSession: () => Promise<unknown>; session: () => Promise<unknown>; savePhoto: (b: Blob) => Promise<unknown> } }>(import.meta.glob("../src/member/api.ts"));
const files = import.meta.glob("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

afterEach(() => vi.restoreAllMocks());

it("a member page sends the mark it opened with on every check and save, and a staff call never carries it", async () => {
  const seen: [string, string | null][] = [];
  let now = "a".repeat(32);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
    seen.push([String(path), new Headers(init?.headers).get("X-WCF-Page")]);
    return new Response(JSON.stringify({ page: now }));
  });
  await memberApi.openSession();
  now = "b".repeat(32); // someone else signs in: only opening the app again takes their mark, never a check
  await memberApi.session();
  await send("/api/member/call", { method: "POST", body: "{}" });
  await memberApi.savePhoto(new Blob(["x"]));
  await send("/api/home");
  await memberApi.openSession();
  await memberApi.session();
  const a = "a".repeat(32), b = "b".repeat(32);
  expect(seen).toEqual([
    ["/api/member/session", null], ["/api/member/session", a], ["/api/member/call", a], ["/api/member/photo", a], ["/api/home", null],
    ["/api/member/session", null], ["/api/member/session", b],
  ]);
});

it("no member page sends something in a way of its own without the mark", () => {
  // Everything else goes through send() in src/lib/api.ts. These talk to staff routes, or to pages that need no sign-in.
  const apart = ["/tag/TagPage.tsx", "/member/hours-api.ts", "/lib/store-api.ts"];
  const own = Object.entries(files).filter(([name, text]) => /\bfetch\(|new XMLHttpRequest/.test(text) && /method: "(POST|PUT)"|open\("PUT"/.test(text) && !apart.some((a) => name.endsWith(a)));
  expect(own.map(([name]) => name.replace("../src/", "")).sort()).toEqual(["components/DogPhoto.tsx", "lib/api.ts", "member/api.ts", "member/upload.ts"]);
  for (const [name, text] of own) expect(text, name).toContain("markFor(");
});
