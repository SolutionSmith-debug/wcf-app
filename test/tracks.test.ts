// Staff access by track: the app lays itself out for someone on a track, and its lists stay the same as Salesforce's.
// What a track opens and refuses is Salesforce's to decide, and is tested there (WCF_AppTracksTest).
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanMyTrack, forgetMyTrack } from "../worker/my-track";
import { MENU_ROLES, NO_TRACK, REASON_TRACK, TRACK_KEYS, financeTab, mayTake, offered, placed, workFilter, type MyTrack, type TrackKey } from "../src/lib/tracks";
import { ROLE_NAMES, TRACKS, TRACK_NAMES } from "../src/lib/staff-access";
import type { SessionInfo, WorkData, HomeData } from "../src/lib/types";
import type { SinceData } from "../src/lib/tools-types";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const on = (track: TrackKey, over: Partial<MyTrack> = {}): MyTrack => ({ ...NO_TRACK, track, ...over });

describe("what the menu offers", () => {
  it("shows leadership everything, as before", () => {
    for (const page of ["resiliency", "k9", "development", "staffAccess", "systems", "board"]) expect(offered(NO_TRACK, page)).toBe(true);
  });

  it("offers each track its own pages and not the others'", () => {
    const own: Record<TrackKey, string[]> = {
      resiliency: ["resiliency", "weeklyChecks", "documents", "dropoff"], facilitator: ["runClass"], k9: ["k9", "dogs", "dogDropoff", "dogQuestions", "dogDocuments", "handlerUploads", "handlerPractice", "training", "trainingSessions", "dogLessons"], community: ["largeEvents", "checkin", "eventSignups", "volunteers", "websiteEvents", "appEvents", "store", "communityDocuments"],
    };
    for (const t of TRACK_KEYS) {
      for (const page of ["home", "teamChat", "calendar", "social", "work", "alerts", "time", "feedback", "summary", "people"]) expect([t, page, offered(on(t), page)]).toEqual([t, page, t !== "facilitator" || ["home", "teamChat", "calendar", "time", "feedback"].includes(page)]);
      for (const o of TRACK_KEYS) for (const page of own[o]) expect([t, page, offered(on(t), page)]).toEqual([t, page, o === t]);
      for (const page of ["development", "geography", "finance", "donorPages", "board", "systems", "staffAccess", "forum"]) expect([t, page, offered(on(t), page)]).toEqual([t, page, false]);
    }
    // A role held on top of the track brings its page.
    for (const page of ["development", "geography", "finance"]) expect(offered(on("community", { roles: ["WCF_Development"] }), page)).toBe(true);
    expect(offered(on("k9", { roles: ["WCF_Community_Moderator"] }), "forum")).toBe(true);
    expect(offered(on("community", { roles: ["WCF_Donor_Pages"] }), "donorPages")).toBe(true);
  });

  it("gives someone who only runs classes a short menu, and nobody else a new line in theirs", async () => {
    // By glob: the test typecheck has no JSX.
    const { menuFor } = await import.meta.glob("../src/components/Shell.tsx")["../src/components/Shell.tsx"]() as { menuFor: (m: MyTrack) => { items: { route: string }[] }[] };
    const menu = (m: MyTrack) => menuFor(m).flatMap((g) => g.items.map((x) => x.route));
    expect(menu(on("facilitator"))).toEqual(["home", "runClass", "teamChat", "calendar", "time", "feedback", "workbook"]);
    for (const m of [NO_TRACK, on("resiliency"), on("k9"), on("community")]) expect(menu(m)).not.toContain("runClass");
  });

  it("knows whose every page in the menu is, so a new one isn't silently left out", async () => {
    const shell = (await import("../src/components/Shell.tsx?raw")).default;
    const routes = [...shell.matchAll(/href: "[^"]+", label: [^,]+, route: "(\w+)"(?:, part: "(\w+)")?/g)].map((m) => m[2] ?? m[1]);
    expect(routes.length).toBeGreaterThan(20);
    expect(routes.filter((r) => !placed(r))).toEqual([]);
    // The donor map is a tab of Development, not a line of its own (Seth, Dec 28 2026).
    expect(routes).toContain("development");
    expect(routes).not.toContain("geography");
  });

  it("offers only work filters that can hold something", () => {
    const all = ["all", "mine", "unassigned", "overdue", "risk", "calls", "interest", "k9", "community"];
    expect(all.filter((f) => workFilter(NO_TRACK, f))).toEqual(all);
    expect(all.filter((f) => workFilter(on("resiliency"), f))).toEqual(["all", "mine", "unassigned", "overdue", "calls", "interest"]);
    expect(all.filter((f) => workFilter(on("k9"), f))).toEqual(["all", "mine", "unassigned", "overdue"]);
    expect(all.filter((f) => workFilter(on("k9", { flags: true }), f))).toEqual(["all", "mine", "unassigned", "overdue", "risk"]);
  });

  it("hands a follow-up only to its own track, or to someone on none", () => {
    expect(mayTake(null, "Service Dog Application")).toBe(true);
    expect(mayTake("k9", "Service Dog Application")).toBe(true);
    expect(mayTake("resiliency", "Service Dog Application")).toBe(false);
    expect(mayTake("community", "A reason nobody sorted")).toBe(false);
  });
});

describe("the Finances tabs", () => {
  const tabs = (...roles: MyTrack["roles"]) => (["received", "use", "spending", "cards", "invoices", "stripe", "time"] as const).filter((v) => financeTab({ ...NO_TRACK, roles }, v));
  it("shows only the tabs a role opens", () => {
    expect(tabs("WCF_Development")).toEqual(["received"]);
    expect(tabs("WCF_Donor_Pages")).toEqual(["use"]);
    expect(tabs("WCF_Spending_Admin")).toEqual(["received", "spending", "cards", "invoices", "stripe", "time"]);
    expect(tabs("WCF_Super_Admin", "WCF_Spending_Admin")).toHaveLength(7);
  });
  it("shows them all when Salesforce hasn't said which roles someone holds", () => expect(tabs()).toHaveLength(7));
});

describe("the Class facilitator track", () => {
  it("opens no score field, contact detail or follow-up in Salesforce itself", async () => {
    const xml = (await import("../salesforce/permissionsets/WCF_Track_Facilitator.permissionset-meta.xml?raw")).default;
    const objects = [...xml.matchAll(/<object>(\w+)</g)].map((m) => m[1]);
    expect(objects.sort()).toEqual(["Account", "Attendance__c", "Cohort__c", "Contact", "Program_Enrollment__c", "WCF_Class_Deck_Version__c", "WCF_Class_Deck__c", "WCF_Class_Note__c"]);
    expect(xml).not.toMatch(/<field>Contact\./);
    // People, places in a class and attendance are read only.
    for (const block of xml.match(/<objectPermissions>[\s\S]*?<\/objectPermissions>/g)!) if (!block.includes("WCF_Class_")) expect(block).not.toMatch(/<allow(Create|Edit)>true/);
    expect([...xml.matchAll(/<apexClass>(\w+)</g)].map((m) => m[1])).toEqual(["WCF_AppBuddies", "WCF_AppClassNotes", "WCF_AppClassPeople", "WCF_AppClassRecords", "WCF_AppNextClass", "WCF_AppRunClass"]);
  });
});

describe("what the app is told about the signed-in person", () => {
  it("keeps only known tracks and roles", () => {
    expect(cleanMyTrack({ track: "k9", roles: ["WCF_Store_Orders", "Everything", 7], flags: "yes", agents: true, name: "x" })).toEqual({ track: "k9", roles: ["WCF_Store_Orders"], flags: false });
    for (const x of [null, "k9", { track: "leadership" }, { track: ["k9"] }]) expect(cleanMyTrack(x)).toEqual(NO_TRACK);
  });

  describe("from Salesforce", () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
    let me: () => Response | Promise<Response>;
    let cookie = "";
    let asked: () => number;
    beforeEach(async () => {
      for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
      forgetMyTrack(STAFF);
      me = () => json({ agents: false, track: "community", roles: ["WCF_Store_Orders", "WCF_Website_Events"], flags: false });
      const seen = outside((u) => {
        if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
        if (u.pathname.startsWith("/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
        if (u.pathname === "/services/apexrest/wcfapp/v1/me") return me() as Response;
        // Every login can count stage moves (they are Tasks), so that line does come back.
        if (u.pathname.endsWith("/tools/since")) return json({ items: [{ key: "work", count: 3 }, { key: "updated", count: 1 }, { key: "stages", count: 4 }], hidden: ["interest", "checkins", "apps"] });
        return undefined;
      });
      asked = () => seen.filter((s) => s.url.endsWith("/me")).length;
      const state = new URL((await call(e, `${APP}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
      cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    });
    afterEach(() => vi.restoreAllMocks());
    const session = async () => (await call(e, `${APP}/api/session`, { cookie })).json<SessionInfo>();

    it("comes with the session, and is asked for once in a while, not every time", async () => {
      expect((await session()).mine).toEqual({ track: "community", roles: ["WCF_Store_Orders", "WCF_Website_Events"], flags: false });
      await session();
      expect(asked()).toBe(1);
      forgetMyTrack(STAFF);
      me = () => json({ agents: false, track: "k9", roles: [], flags: false });
      expect((await session()).mine.track).toBe("k9");
    });

    it("leaves other tracks' lines out of \"since you were last here\"", async () => {
      const d = await (await call(e, `${APP}/api/tools/since`, { cookie })).json<SinceData>();
      expect(d.items.map((i) => [i.key, i.count])).toEqual([["work", 3], ["updated", 1]]);
      expect(d.hidden).toEqual([]);
    });

    it("never keeps anyone out when Salesforce doesn't answer", async () => {
      me = () => json({ error: "server_error" }, 500);
      const s = await session();
      expect([s.user.name, s.mine]).toEqual(["Pat Staff", { ...NO_TRACK, unread: true }]);
      me = () => json({ track: "resiliency", roles: [], flags: false });
      expect((await session()).mine.track).toBe("resiliency");   // the miss wasn't kept
    });
  });

  it("can show the sample app as a track", async () => {
    const e = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: "k9" });
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const get = async <T,>(p: string) => (await call(e, `${LOCAL}${p}`, { cookie })).json<T>();
    expect((await get<SessionInfo>("/api/session")).mine.track).toBe("k9");
    const work = await get<WorkData>("/api/work");
    expect(work.items.length).toBeGreaterThan(0);
    expect(new Set(work.items.map((i) => i.reason))).toEqual(new Set(["Service Dog Application"]));
    expect((await get<HomeData>("/api/home")).tiles.map((t) => t.key)).toEqual(["mine", "overdue", "unreached", "k9"]);
    expect((await get<SinceData>("/api/tools/since")).items.map((i) => i.key)).toEqual(["work", "updated", "apps", "stages"]);
    expect(new Set((await get<{ items: { area: string }[] }>("/api/alerts")).items.map((i) => i.area))).toEqual(new Set(["Service dog"]));
  });
});

describe("kept in step with Salesforce", () => {
  const names = (s: string) => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it("sorts every follow-up reason the way WCF_AppTracks does", async () => {
    const apex = (await import("../salesforce/classes/WCF_AppTracks.cls?raw")).default;
    const block = /REASONS = new Map<String, String>\{([\s\S]*?)\};/.exec(apex)![1];
    const theirs = Object.fromEntries([...block.matchAll(/'([^']+)' => (\w+)/g)].map((m) => [m[1], m[2].toLowerCase()]));
    expect(Object.fromEntries(Object.entries(theirs).filter(([, t]) => t !== "safety"))).toEqual(REASON_TRACK);
    expect(Object.keys(theirs).filter((r) => theirs[r] === "safety").sort()).toEqual(["Check-in Follow-up", "High-Risk Result"]);
  });

  it("asks about the same menu roles as WCF_AppApi", async () => {
    const apex = (await import("../salesforce/classes/WCF_AppApi.cls?raw")).default;
    expect(names(/MENU_ROLES = new List<String>\{([\s\S]*?)\};/.exec(apex)![1]).sort()).toEqual([...MENU_ROLES].sort());
  });

  it("describes each track as its permission set group is made, and never with a safety, score, money, board or admin role", async () => {
    const apex = (await import("../salesforce/classes/WCF_AppAccess.cls?raw")).default;
    expect(names(/ TRACKS = new Map<String, String>\{([\s\S]*?)\};/.exec(apex)![1]).sort()).toEqual([...TRACK_NAMES].sort());
    const parts = names(/TRACK_PARTS = new Set<String>\{([\s\S]*?)\};/.exec(apex)![1]);
    const files = import.meta.glob("../salesforce/permissionsetgroups/*.xml", { query: "?raw", import: "default", eager: true });
    const groups = Object.fromEntries(Object.entries(files).map(([f, xml]) => [/([^/]+)\.permissionsetgroup/.exec(f)![1], [...xml.matchAll(/<permissionSets>(\w+)</g)].map((m) => m[1])]));
    expect(Object.keys(groups).sort()).toEqual([...TRACK_NAMES].sort());
    for (const t of TRACK_NAMES) {
      expect(groups[t].filter((p) => (ROLE_NAMES as readonly string[]).includes(p)).sort()).toEqual([...TRACKS[t].roles].sort());
      for (const p of groups[t]) expect(["WCF_App_User", ...parts]).toContain(p);
      for (const p of groups[t]) expect(p).not.toMatch(/Safety|Score|Spending|Development|Board|Admin|Agent|Approvals|Alerts|Moderator/);
    }
  });

  it("opens no score, gift or pay field to any track", () => {
    const files = import.meta.glob("../salesforce/permissionsets/WCF_Track_*.xml", { query: "?raw", import: "default", eager: true });
    expect(Object.keys(files)).toHaveLength(4);
    for (const [f, xml] of Object.entries(files)) {
      const fields = [...xml.matchAll(/<field>([\w.]+)</g)].map((m) => m[1]).filter((x) => !x.startsWith("Dog_Behavior_Assessment__c."));   // a dog's own C-BARQ, not a person's
      expect([f, fields.filter((x) => /PCL|WHO5|WHO_5|CDRISC|CD_RISC|DERS|COPE|PHQ|GAD|Score|Severity|High_Risk|^WCF_Program__c\.(Baseline|Latest|Change)_|^Opportunity|Cost_Rate|Stripe/.test(x))]).toEqual([f, []]);
      expect(xml).not.toMatch(/<(modifyAllRecords|viewAllRecords|allowDelete)>true</);
      expect(xml).not.toMatch(/<object>(Opportunity|WCF_Staff_Cost_Rate__c|WCF_Donor_Thanks__c)</);
    }
  });

  it("leaves app sign-in with no program records of its own", async () => {
    const xml = (await import("../salesforce/permissionsets/WCF_App_User.permissionset-meta.xml?raw")).default;
    expect([...xml.matchAll(/<object>(\w+)</g)].map((m) => m[1]).filter((o) => /^(Attendance|Makeup_Video|Session_Feedback|Program_Enrollment|WCF_Program|Assessment_Result|Cohort)__c$/.test(o))).toEqual([]);
    expect(xml).not.toMatch(/<field>(Attendance|Makeup_Video|Session_Feedback|Program_Enrollment)__c/);
  });
});
