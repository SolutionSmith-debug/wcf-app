// "Help near you": the ZIP table, VA's answer re-shaped, and sample data. Isolation is in member-isolation.test.ts.
import { describe, expect, it, vi, afterEach } from "vitest";
import { makeEnv } from "./helpers";
import { Browser, json, outside } from "./member-helpers";
import { cleanZip, zipPoint } from "../worker/zip";
import { ZIP_COUNT } from "../worker/zip-points";
import { cleanPhone, cleanVaPage, sampleNearby, shapePlaces } from "../worker/nearby";

afterEach(() => vi.restoreAllMocks());

describe("ZIP codes to points, without asking anyone", () => {
  it("knows the Census ZIP areas, leading zeros and territories included", () => {
    expect(ZIP_COUNT).toBe(33791);
    expect(zipPoint("33458")).toEqual({ lat: 26.94, lng: -80.13 }); // Jupiter, FL
    expect(zipPoint("10001")).toEqual({ lat: 40.75, lng: -74 }); // Manhattan
    expect(zipPoint("37203")).toEqual({ lat: 36.15, lng: -86.79 }); // Nashville
    expect(zipPoint("99501")).toEqual({ lat: 61.22, lng: -149.86 }); // Anchorage
    expect(zipPoint("96813")).toEqual({ lat: 21.32, lng: -157.85 }); // Honolulu
    expect(zipPoint("00601")).toEqual({ lat: 18.18, lng: -66.75 }); // Puerto Rico
  });

  it("gives no point for a ZIP the Census has no area for, or for anything that isn't a ZIP", () => {
    for (const z of ["20500", "00000", "99999", "1234", "123456", "", "abcde"]) expect(zipPoint(z), z).toBeNull();
  });

  it("reads a typed ZIP strictly", () => {
    expect(cleanZip("33458")).toBe("33458");
    expect(cleanZip(" 33458-1234 ")).toBe("33458");
    expect(cleanZip("334581234")).toBe("33458");
    for (const z of ["3345", "33458-12", "Jupiter 33458", "33458a", 33458, null, undefined, "1".repeat(30)]) expect(cleanZip(z), String(z)).toBeNull();
  });
});

describe("VA's answer, re-shaped", () => {
  it("keeps only real phone numbers and va.gov pages", () => {
    expect(cleanPhone("561-422-8262")).toBe("561-422-8262");
    expect(cleanPhone("(561) 422-8262 ext. 4")).toBe("561-422-8262 x4");
    expect(cleanPhone("561.422.8262 x 1234")).toBe("561-422-8262 x1234");
    for (const p of ["call us", "422-8262", "+44 20 7946 0958", "561-422-8262; drop", null, 5614228262]) expect(cleanPhone(p), String(p)).toBeNull();
    expect(cleanVaPage("https://www.va.gov/west-palm-beach-vet-center/")).toBe("https://www.va.gov/west-palm-beach-vet-center/");
    expect(cleanVaPage("https://va.gov/x")).toBe("https://va.gov/x");
    for (const u of ["http://www.va.gov/x", "https://www.va.gov.evil.example/x", "https://evilva.gov/x", "https://user@www.va.gov/", "javascript:alert(1)", "https://www.va.gov:8443/x", "", null])
      expect(cleanVaPage(u), String(u)).toBeNull();
  });

  it("turns VA's text into plain text, and refuses an answer that isn't a list", () => {
    const [p] = shapePlaces({
      data: [{ id: "x", attributes: { name: "A\u0000 <b>Place</b>\n", classification: "Vet Center", operatingStatus: { code: "NOTICE", additionalInfo: "y".repeat(500) },
        address: { physical: { address1: "1 St", city: "Town", state: "Florida", zip: "3345" } } } }],
      meta: {},
    });
    expect(p).toMatchObject({ name: "A <b>Place</b>", miles: null, address: null, status: "notice" });
    expect(p.statusNote).toHaveLength(300);
    // Every status VA's v1 schema lists: places that can't be visited are left out, the rest say what VA says.
    const status = (code: string) => shapePlaces({ data: [{ id: "x", attributes: { name: "P", operatingStatus: { code, additionalInfo: "Note" } } }] })[0];
    for (const code of ["CLOSED", "TEMPORARY_CLOSURE", "COMING_SOON"]) expect(status(code), code).toBeUndefined();
    expect(["NORMAL", "LIMITED", "NOTICE", "TEMPORARY_LOCATION", "VIRTUAL_CARE", "SOMETHING_NEW"].map((c) => [status(c).status, status(c).statusNote]))
      .toEqual([["normal", null], ["limited", "Note"], ["notice", "Note"], ["moved", "Note"], ["virtual", "Note"], ["normal", null]]);
    expect(() => shapePlaces({ data: "nope" })).toThrow();
    expect(() => shapePlaces(null)).toThrow();
    expect(shapePlaces({ data: [{}, { attributes: { name: "" } }, null] })).toEqual([]);
  });

  it("reads an answer with no \"data\" as nothing in range, which is how VA says it", () => {
    const links = { self: "https://example.gov/x" }, meta = { pagination: { currentPage: 1, perPage: 10, totalPages: 0, totalEntries: 0 } };
    expect(shapePlaces({ links, meta })).toEqual([]);
    expect(shapePlaces({ data: [], links, meta })).toEqual([]);
    // Anything that isn't VA's own shape is still an error, not "nothing near you".
    for (const x of [{}, { meta }, { links }, { links, meta: [] }, { data: null, links, meta }, { errors: [{ title: "down" }] }])
      expect(() => shapePlaces(x), JSON.stringify(x)).toThrow();
  });
});

describe("sample data (localhost only)", () => {
  it("shows made-up places and asks no one", async () => {
    const seen = outside();
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    expect((await m.go("/api/member/sample")).status).toBe(302);
    const r = await m.post("/api/member/nearby", { zip: "33458" });
    expect(r).toEqual({ status: 200, body: sampleNearby() });
    expect(JSON.stringify(r.body)).toMatch(/Sample/);
    expect((await m.post("/api/member/nearby", { zip: "20500" })).body).toEqual({ error: "unknown_zip" });
    expect(seen).toEqual([]);
  });

  it("is never served on a real host", async () => {
    outside((u) => (u.hostname === "api.va.gov" ? json({ data: [] }) : undefined));
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }));
    expect((await m.go("/api/member/sample")).status).toBe(404);
    expect((await m.go("/api/member/nearby", { body: { zip: "33458" } })).status).toBe(401);
  });
});
