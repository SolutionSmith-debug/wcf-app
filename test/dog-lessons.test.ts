import { describe, expect, it } from "vitest";
import { isDogPath, shapeLessons } from "../worker/dog-lessons";
import { call, cookieFrom, makeEnv } from "./helpers";
import { Browser } from "./member-helpers";

const LOCAL = "http://localhost:5173";
const FILES: Record<string, [string, string]> = {
  "/dog3d/": ["text/html; charset=utf-8", "<!doctype html><title>3D dog</title>"],
  "/dog3d/lessons.json": ["application/json", JSON.stringify([{ id: "gdv", title: "Bloat", steps: 6, secret: "x" }])],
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
const staff = async () => cookieFrom(await call(env, `${LOCAL}/auth/login?return=/`));
// Other spellings of the same address must not slip past the sign-in.
const PATHS = ["/dog3d", "/dog3d/", "/dog3d/index.html", "/dog3d/lessons.json", "/dog3d/models/dog.glb", "/dog3d/?lesson=gdv", "/%64og3d/models/dog.glb", "/dog3d%2Fmodels/dog.glb", "/dog3d%2fmodels%2fdog.glb", "/./dog3d/models/dog.glb", "//dog3d/models/dog.glb", "/x/../dog3d/models/dog.glb"];

describe("3D dog lessons", () => {
  it("gives no file to a stranger or a member", async () => {
    const m = new Browser(env, LOCAL);
    expect((await m.go("/api/member/sample")).status).toBe(302);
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
    expect(await (await call(env, `${LOCAL}/api/dog-lessons`, { cookie })).json()).toEqual({ ready: true, lessons: [{ id: "gdv", title: "Bloat", steps: 6 }] });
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
    expect(shapeLessons([{ id: "a", title: " T ", steps: 3 }, { id: "../x", title: "T" }, { id: "b", title: "" }, null, { id: "c", title: "C", steps: -1 }]))
      .toEqual([{ id: "a", title: "T", steps: 3 }, { id: "c", title: "C", steps: null }]);
    expect(shapeLessons({})).toEqual([]);
  });
});
