import { afterEach, describe, expect, it, vi } from "vitest";
import { handlersMayLook, isDogPath, shapeLessons, staffLessons } from "../worker/dog-lessons";
import { call, cookieFrom, makeEnv } from "./helpers";
import { CONTACT_C, DOG_A, fake, member as signUp, resetFake, salesforce } from "./handler-fake";
import { APP, Browser, CONTACT_A, CONTACT_B, SF_SERVICE } from "./member-helpers";

const LOCAL = "http://localhost:5173";
const FILES: Record<string, [string, string]> = {
  "/dog3d/": ["text/html; charset=utf-8", "<!doctype html><title>3D dog</title>"],
  "/dog3d/lessons.json": ["application/json", JSON.stringify([{ id: "gdv", title: "Bloat", steps: [{ title: "Why", text: "Bloat words", note: "Look", sources: ["Vet book", 5], secret: "x" }], secret: "x" }])],
  "/dog3d/models/dog.glb": ["model/gltf-binary", "glTF"],
};
/** Static files as Cloudflare serves them: an address with no file gets the app's own page. */
const assets = (files: typeof FILES) => ({
  fetch: async (r: Request) => {
    const [type, body] = files[decodeURIComponent(new URL(r.url).pathname).replace(/\/+/g, "/")] ?? ["text/html", "<!doctype html><title>app</title>"];
    return new Response(body, { headers: { "content-type": type } });
  },
}) as unknown as Fetcher;
const env = makeEnv({ DEV_MOCK: "1", ASSETS: assets(FILES) });
const LESSON = { id: "gdv", title: "Bloat", steps: [{ title: "Why", text: "Bloat words", note: "Look", sources: ["Vet book"] }] };
const staff = async () => cookieFrom(await call(env, `${LOCAL}/auth/login?return=/`));
// Other spellings of the same address must not slip past the sign-in.
const PATHS = ["/dog3d", "/dog3d/", "/dog3d/index.html", "/dog3d/lessons.json", "/dog3d/models/dog.glb", "/dog3d/?lesson=gdv", "/%64og3d/models/dog.glb", "/dog3d%2Fmodels/dog.glb", "/dog3d%2fmodels%2fdog.glb", "/./dog3d/models/dog.glb", "//dog3d/models/dog.glb", "/x/../dog3d/models/dog.glb"];

describe("3D dog lessons", () => {
  it("gives no file to a stranger or a volunteer", async () => {
    const m = new Browser(env, LOCAL);
    expect((await m.go("/api/member/sample/supporter")).status).toBe(302);
    expect((await m.go("/api/member/session")).status).toBe(200);
    for (const p of PATHS) {
      for (const res of [await call(env, LOCAL + p), await m.go(p)]) {
        const text = await res.text();
        expect([p, text.includes("glTF"), text.includes("3D dog"), text.includes("Bloat")]).toEqual([p, false, false, false]);
      }
    }
    expect((await call(env, `${LOCAL}/dog3d/`)).headers.get("location")).toBe("/login");
    expect((await call(env, `${LOCAL}/dog3d/models/dog.glb`)).status).toBe(401);
    expect((await call(env, `${LOCAL}/api/dog-lessons`)).status).toBe(401);
    expect((await m.go("/api/dog-lessons")).status).toBe(401);
  });

  it("opens for signed-in staff, and no shared cache keeps it", async () => {
    const cookie = await staff();
    const page = await call(env, `${LOCAL}/dog3d/?lesson=gdv`, { cookie });
    expect([page.status, await page.text(), page.headers.get("cache-control")]).toEqual([200, FILES["/dog3d/"][1], "private, no-cache"]);
    expect(await (await call(env, `${LOCAL}/dog3d/models/dog.glb`, { cookie })).text()).toBe("glTF");
    expect((await call(env, `${LOCAL}/dog3d/models/none.glb`, { cookie })).status).toBe(404);
    expect((await call(env, `${LOCAL}/dog3d/`, { cookie, method: "POST", write: true })).status).toBe(404);
    expect(await (await call(env, `${LOCAL}/api/dog-lessons`, { cookie })).json()).toEqual({ ready: true, lessons: [LESSON], handlersToo: true });
  });

  it("tells staff whether handlers can see the drafts on this copy of the app, so the page doesn't say they can where they can't", async () => {
    const copy = (SF_MEMBER_URL: string) => makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, ASSETS: assets(FILES), SF_MEMBER_URL });
    // WCF's real Salesforce: handlers get nothing, and the staff page must not say "handlers can see these drafts too".
    expect(await staffLessons(copy("https://example.my.salesforce.com"), APP)).toEqual({ ready: true, lessons: [LESSON], handlersToo: false });
    expect(await staffLessons(copy("https://example--dev.sandbox.my.salesforce.com"), APP)).toEqual({ ready: true, lessons: [LESSON], handlersToo: true });
  });

  it("says so when the 3D files weren't put online", async () => {
    const bare = makeEnv({ DEV_MOCK: "1", ASSETS: assets({}) });
    const cookie = cookieFrom(await call(bare, `${LOCAL}/auth/login?return=/`));
    expect((await call(bare, `${LOCAL}/dog3d/`, { cookie })).headers.get("location")).toBe("/dog-lessons");
    // Sample mode lists made-up lessons instead.
    expect((await (await call(bare, `${LOCAL}/api/dog-lessons`, { cookie })).json() as { lessons: unknown[] }).lessons).toHaveLength(2);
  });

  it("knows its address however it is spelled, and leaves the rest of the app alone", () => {
    for (const p of [...PATHS, "/%2564og3d/x", "/DOG3D/x"]) expect([p, isDogPath(LOCAL + p)]).toEqual([p, true]);
    for (const p of ["/", "/dog-lessons", "/training", "/assets/dog3dx.js", "/%zz"]) expect([p, isDogPath(LOCAL + p)]).toEqual([p, false]);
  });

  it("keeps only lessons it understands", () => {
    expect(shapeLessons([{ id: "a", title: " T ", steps: [{ title: "S", text: "x" }, { title: "no text" }, 7] }, { id: "../x", title: "T" }, { id: "b", title: "" }, null, { id: "c", title: "C", steps: 6 }]))
      .toEqual([{ id: "a", title: "T", steps: [{ title: "S", text: "x", note: null, sources: [] }] }, { id: "c", title: "C", steps: [] }]);
    expect(shapeLessons({})).toEqual([]);
  });
});

describe("3D dog lessons on the handler side", () => {
  afterEach(() => vi.unstubAllGlobals());
  const LIST = "/api/member/handler/dog-lessons";
  const live = (over: Record<string, string | undefined> = {}) => makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, ASSETS: assets(FILES), ...over });
  const open = async (b: Browser) => (await (await b.go("/api/member/session")).json<{ dogLessonsOpen: boolean }>()).dogLessonsOpen;

  it("opens for a handler where members are made up, and keeps them on the member side", async () => {
    resetFake();
    const seen = salesforce();
    const a = await signUp(live(), CONTACT_A, "ann@example.org");
    expect(await open(a)).toBe(true);
    expect(await (await a.go(LIST)).json()).toEqual({ ready: true, lessons: [LESSON] });
    // Its page always says who it is for, so the crisis lines and the way back are the member side's.
    expect((await a.go("/dog3d/?lesson=gdv")).headers.get("location")).toBe("/dog3d/?lesson=gdv&for=member");
    const page = await a.go("/dog3d/?lesson=gdv&for=member");
    expect([page.status, await page.text(), page.headers.get("cache-control")]).toEqual([200, FILES["/dog3d/"][1], "private, no-cache"]);
    // Salesforce is asked once for the page, not once for each file.
    const before = seen.length;
    expect(await (await a.go("/dog3d/models/dog.glb")).text()).toBe("glTF");
    expect(seen.length).toBe(before);
    // The staff list stays staff only, and signing out ends it at once.
    expect((await a.go("/api/dog-lessons")).status).toBe(401);
    expect((await a.post("/api/member/signout")).status).toBe(200);
    expect((await a.go("/dog3d/models/dog.glb")).status).toBe(401);
  });

  it("refuses a member who isn't a handler", async () => {
    resetFake();
    fake.dogs[CONTACT_B] = [];
    salesforce();
    const b = await signUp(live(), CONTACT_B, "bo@example.org");
    expect([(await b.go(LIST)).status, await (await b.go(LIST)).json()]).toEqual([403, { error: "not_handler" }]);
    expect((await b.go("/dog3d/?for=member")).headers.get("location")).toBe("/member/dog-lessons");
    expect((await b.go("/dog3d/models/dog.glb")).status).toBe(403);
    expect((await b.go("/dog3d/lessons.json")).status).toBe(403);
  });

  it("stays shut to every handler where members are real", async () => {
    for (const url of ["https://example.my.salesforce.com", "https://example.sandbox.my.salesforce.com.evil.example", "http://x.sandbox.my.salesforce.com", "", undefined]) expect([url, handlersMayLook(live({ SF_MEMBER_URL: url }), APP)]).toEqual([url, false]);
    resetFake();
    salesforce();
    fake.dogs[CONTACT_C] = [{ id: DOG_A, name: "Ranger" }];
    // The same signed-in handler, once the member side reads WCF's real Salesforce.
    const a = new Browser(live({ SF_MEMBER_URL: "https://example.my.salesforce.com" }));
    a.jar = (await signUp(live(), CONTACT_C, "cy@example.org")).jar;
    expect(await open(a)).toBe(false);
    expect((await a.go(LIST)).status).toBe(404);
    expect((await a.go("/dog3d/?for=member")).headers.get("location")).toBe("/member/dog-lessons");
    expect((await a.go("/dog3d/models/dog.glb")).status).toBe(403);
  });
});
