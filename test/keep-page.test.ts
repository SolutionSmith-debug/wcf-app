import { afterEach, expect, it, vi } from "vitest";

// The page's own files are checked with the browser's types, not the Worker's, so they are loaded by name here.
const page = async <T,>(files: Record<string, () => Promise<unknown>>) => (await Object.values(files)[0]()) as T;
type Call = (...a: unknown[]) => Promise<unknown>;
const { memberApi, memberError } = await page<{ memberApi: Record<string, Call>; memberError: (e: unknown) => string }>(import.meta.glob("../src/member/api.ts"));
const { sendFile, sendMedia } = await page<Record<string, Call>>(import.meta.glob("../src/member/upload.ts"));
const { accountHours } = await page<{ accountHours: Record<string, Call> }>(import.meta.glob("../src/member/hours-api.ts"));
const files = import.meta.glob("../src/member/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Signed out: everything the page asks for is refused. */
function signedOut(code: string) {
  const methods: string[] = [], told: string[] = [];
  vi.stubGlobal("window", { dispatchEvent: (e: Event) => told.push(e.type) });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    methods.push(init?.method ?? "GET");
    return new Response(JSON.stringify({ error: code }), { status: 401 });
  });
  return { methods, told };
}
const caught = (p: Promise<unknown>) => p.then(() => { throw new Error("it went through"); }, (e: unknown) => e as { status: number; code: string });

it("a save after the sign-in ended never leaves the page: only opening something does", async () => {
  const { methods, told } = signedOut("idle");
  // Pages read a 401 as "go to the sign-in page", so whatever comes out as a 401 leaves.
  const leaves: string[] = [];
  for (const [name, run] of Object.entries(memberApi)) {
    methods.length = 0;
    const e = await caught(run({}, {}, {}, {}, {}));
    expect(e.code, name).toBe("idle");
    if (e.status === 401 && methods[0] !== "GET") leaves.push(name);
    if (methods[0] === "GET") expect(e.status, name).toBe(401);
  }
  // Sent as a POST only to keep what was asked out of the address. formTime counts seconds on its own; nobody pressed anything.
  expect(leaves.sort()).toEqual(["finishPayment", "formTime", "forumOlder", "forumOpen", "forumThread", "healthStudies", "openTalk"]);

  told.length = 0;
  const blob = new Blob(["x"]);
  const others = [sendFile({}, blob, "a.pdf"), sendMedia(blob, "video/mp4", {}, () => undefined, new AbortController().signal), accountHours.send({}, false), accountHours.undo("x")];
  for (const p of others) expect(await caught(p)).toMatchObject({ status: 403, code: "idle" });
  // The page hears of each, so it isn't closed while what was typed is being copied.
  expect(told).toEqual(others.map(() => "wcf:kept"));
});

it("says to copy what was typed and sign in again, also when it is someone else's sign-in now", async () => {
  for (const code of ["idle", "expired", "unauthenticated", "someone_else"]) {
    signedOut(code);
    const words = memberError(await caught(memberApi.saveCheckin("draft", {})));
    expect(words, code).toMatch(/Copy anything you typed/);
    expect(words, code).toMatch(/sign in again/);
  }
});

it("no page sends a button's work to the sign-in page by itself", () => {
  // Each of these is a read as something opens. A new line here must be one too. (OfferPasskey opens the app after an account is made; nothing is typed there.)
  const lines = Object.entries(files).flatMap(([name, text]) => text.split("\n").filter((l) => /status === 401/.test(l)).map(() => name.replace("../src/member/", "")));
  expect(lines.sort()).toEqual(["Apply.tsx", "Apply.tsx", "BoardPages.tsx", "ForumPage.tsx", "ForumPost.tsx", "MemberApp.tsx", "MemberApp.tsx", "MessagesPage.tsx", "OfferPasskey.tsx", "parts.tsx"]);
});
