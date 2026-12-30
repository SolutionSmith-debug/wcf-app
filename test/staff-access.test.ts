// Staff access: super admins give and take away the app's own roles. Salesforce (WCF_AppAccess) has the last word on
// every rule; these tests cover what the Worker lets through, what it does afterwards and what it never does.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { seal } from "../worker/crypto";
import { readOutbox } from "../worker/mail";
import { checkBatch, checkChange, cleanStaffAccess } from "../worker/staff-access";
import {
  APP_ROLE, AREAS, BATCH_MAX, REFUSALS, ROLE_NAMES, TRACK_NAMES, aloneIn, boxBlocked, changesOf, cleanReason, draftBlocked, drafted, formStays, groupChanges, hasTickAll, inArea, notAlone, offTrack, oneSave, roleInfo, runSteps, stepsOf, tickAll, trackBlocked,
  trackInfo, whyNot, withTrack,
  type AccessStep, type Area, type BatchAnswer, type Picks, type RoleName, type StaffAccessData, type StaffPerson, type TrackName,
} from "../src/lib/staff-access";

/** Every group's tick-all, one after the other. */
const tickEvery = (d: StaffAccessData, p: StaffPerson, picks: Picks): Picks => (Object.keys(AREAS) as Area[]).reduce((now, a) => tickAll(d, p, now, a), picks);

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const BOSS = "005WK000000TEST1AA";
const LEE = "005WK000000TEST2AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const CHANGE = "a3CWK0000000AAAAAA";
const WHY = "Covers event check-in this winter.";
const BASE = "/services/apexrest/wcfappaccess/v1";

const sfOverview = (roles: string[] = ["WCF_App_User"]) => ({
  asOf: "2026-12-22T18:00:00Z", me: BOSS, roles: ROLE_NAMES.map((name) => ({ name, ready: name !== "WCF_Board_Chair" })),
  people: [
    { userId: BOSS, name: "Pat Boss", title: null, profile: "Standard User", active: true, lastLogin: "2026-12-22T17:00:00Z", sfAdmin: false, roles: [{ name: "WCF_App_User", via: null }, { name: "WCF_Super_Admin", via: null }] },
    { userId: LEE, name: "Lee Other", title: "Events", profile: "Standard User", active: true, lastLogin: null, sfAdmin: false, roles: roles.map((name) => ({ name, via: null })) },
  ],
  tracks: TRACK_NAMES.map((name) => ({ name, ready: true, roles: [] })),
  changes: [{ ref: "ACH-0001", on: "2026-12-22T18:00:00Z", by: "Pat Boss", userId: LEE, person: "Lee Other", role: "WCF_Volunteer_Staff", give: true, reason: WHY, status: "Done", result: null }],
});

describe("shaping and checking", () => {
  it("keeps only listed roles, real users and known fields", () => {
    const raw = sfOverview();
    (raw.people[1] as Record<string, unknown>).email = "lee@example.org";
    raw.people[1].roles.push({ name: "WCF_Member_Service", via: null }, { name: "constructor", via: null });
    raw.people.push({ ...raw.people[1], userId: "003WK0000000AAAAAA", name: "A Contact" });
    raw.changes.push({ ...raw.changes[0], ref: "ACH-0002", role: "SomethingElse" }, { ...raw.changes[0], ref: "ACH-0003", status: "Odd" });
    const d = cleanStaffAccess(raw);
    expect(d.people.map((p) => p.name)).toEqual(["Pat Boss", "Lee Other"]);
    expect(d.people[1].roles).toEqual([{ name: "WCF_App_User", via: null }]);
    expect(d.notReady).toEqual(["WCF_Board_Chair"]);
    expect(d.changes.map((c) => [c.ref, c.role])).toEqual([["ACH-0001", "WCF_Volunteer_Staff"], ["ACH-0002", null]]);
    expect(JSON.stringify(d)).not.toContain("example.org");
    expect(cleanStaffAccess(null)).toMatchObject({ me: "", people: [], changes: [], notReady: ROLE_NAMES });
  });

  it("takes one change with exactly its own fields", () => {
    const ok = (id: string) => id === LEE;
    const good = { userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: ` ${WHY}\n` };
    expect(checkChange(good, ok)).toEqual({ ...good, reason: WHY });
    for (const bad of [null, {}, { ...good, by: BOSS }, { ...good, userId: "x" }, { ...good, role: "WCF_Member_Service" }, { ...good, role: "toString" }, { ...good, give: "true" }, { ...good, give: undefined }])
      expect(checkChange(bad as Record<string, unknown> | null, ok)).toBe("bad_request");
    for (const reason of [undefined, 7, "", "too short", "x".repeat(501), "         \n\n        "]) expect(checkChange({ ...good, reason }, ok)).toBe("bad_reason");
    expect(cleanReason("Because\u0000 of  this")).toBe("Because of this");
  });

  it("explains each rule before asking, in the order Salesforce checks them", () => {
    const d: StaffAccessData = cleanStaffAccess(sfOverview());
    const [boss, lee] = d.people;
    expect(whyNot(d, boss, "WCF_Score_Viewer", true)).toBe("own_access");
    expect(whyNot(d, boss, "WCF_Super_Admin", false)).toBe("own_access");
    expect(whyNot(d, lee, "WCF_Score_Viewer", true)).toBeNull();
    expect(whyNot(d, lee, "WCF_Score_Viewer", false)).toBe("no_change");
    expect(whyNot(d, lee, "WCF_Board_Chair", true)).toBe("role_missing");
    expect(whyNot(d, { ...lee, roles: [] }, "WCF_Score_Viewer", true)).toBe("needs_app");
    expect(whyNot(d, { ...lee, roles: [] }, "WCF_App_User", true)).toBeNull();
    expect(whyNot(d, { ...lee, active: false }, "WCF_Score_Viewer", true)).toBe("person_off");
    expect(whyNot(d, { ...lee, roles: [{ name: "WCF_App_User", via: "Staff bundle" }] }, "WCF_App_User", false)).toBe("via_group");
    const deputy = { ...lee, roles: [...lee.roles, { name: "WCF_Safety_Deputy" as const, via: null }] };
    const d2 = { ...d, people: [boss, deputy, { ...lee, userId: "005WK000000TEST3AA" }] };
    expect(whyNot(d2, deputy, "WCF_Safety_Lead", true)).toBe("role_conflict");
    expect(whyNot(d2, d2.people[2], "WCF_Safety_Deputy", true)).toBe("one_person");
  });

  it("explains each track rule before asking", () => {
    const d: StaffAccessData = cleanStaffAccess(sfOverview());
    const [boss, other] = d.people;
    const lee = { ...other, roles: [], trackFits: true };
    const track: TrackName = "WCF_Resiliency_Track";
    expect(whyNot(d, boss, track, true)).toBe("own_access");
    expect(whyNot(d, lee, track, true)).toBeNull();   // brings app sign-in with it
    expect(whyNot(d, other, track, true)).toBe("track_profile");
    expect(whyNot(d, { ...lee, active: false }, track, true)).toBe("person_off");
    expect(whyNot({ ...d, tracksNotReady: [track] }, lee, track, true)).toBe("role_missing");
    expect(whyNot(d, lee, track, false)).toBe("no_change");
    const onIt = { ...lee, tracks: [track], roles: trackInfo(track).roles.map((name) => ({ name, via: "WCF Resiliency Track" as string | null })) };
    expect(whyNot(d, onIt, track, true)).toBe("no_change");
    expect(whyNot(d, { ...onIt, trackSettled: false }, track, true)).toBeNull();   // put on in Setup: finish it here
    expect(whyNot(d, onIt, "WCF_Canine_Track", true)).toBe("one_track");
    expect(whyNot(d, onIt, track, false)).toBeNull();
    expect(whyNot(d, onIt, "WCF_App_User", false)).toBe("via_track");
    expect(whyNot(d, onIt, "WCF_Volunteer_Staff", true)).toBeNull();   // one more role on top is still possible
    expect([withTrack(onIt, "WCF_Checkin_Staff"), withTrack(onIt, "WCF_Volunteer_Staff")]).toEqual([true, false]);
  });

  it("keeps what opens a whole program apart from tracks", () => {
    const d: StaffAccessData = cleanStaffAccess(sfOverview());
    const lee = { ...d.people[1], trackFits: true };
    const off = ROLE_NAMES.filter((r) => roleInfo(r).noTrack);
    expect([...off].sort()).toEqual(["WCF_Form_Errors", "WCF_Resiliency_Zoom", "WCF_Service_Dog_Reviewer"]);
    const track: TrackName = "WCF_Canine_Track";
    const onIt = { ...lee, tracks: [track], roles: trackInfo(track).roles.map((name) => ({ name, via: "WCF Canine Operations Track" as string | null })) };
    for (const r of off) {
      expect(whyNot(d, lee, r, true)).toBeNull();
      expect(whyNot(d, onIt, r, true)).toBe("on_track");
      const both = { ...lee, roles: [...lee.roles, { name: r, via: null }] };
      expect([offTrack(both), whyNot(d, both, track, true)]).toEqual([[r], "opens_more"]);
      // Both put on in Setup: the track can still be finished, and the role taken away.
      const mixed = { ...onIt, trackSettled: false, roles: [...onIt.roles, { name: r, via: null }] };
      expect([whyNot(d, mixed, track, true), whyNot(d, mixed, r, false)]).toEqual([null, null]);
    }
    const picked = changesOf(onIt, tickEvery(d, onIt, {})).map((c) => c.role);
    expect([picked.length > 0, picked.filter((r) => off.includes(r))]).toEqual([true, []]);
  });

  it("knows when the form is gone because someone else changed the person first", () => {
    const [, other] = cleanStaffAccess(sfOverview()).people;
    const track: TrackName = "WCF_Community_Track";
    const held = trackInfo(track).roles.map((name) => ({ name, via: "WCF Community relations track" as string | null }));
    const fits = { ...other, trackFits: true }, none = { ...fits, roles: [] }, onIt = { ...fits, tracks: [track], roles: held };
    const both = { ...fits, roles: [...fits.roles, { name: "WCF_Weekly_Checks_Staff" as const, via: null }] };
    // Nothing changed meanwhile: the form still shows what went wrong.
    expect([formStays(none, none, track, true), formStays(onIt, onIt, track, false), formStays(none, none, "WCF_App_User", true)]).toEqual([true, true, true]);
    expect([formStays(fits, fits, "WCF_Weekly_Checks_Staff", true), formStays(both, both, "WCF_Weekly_Checks_Staff", false)]).toEqual([true, true]);
    // A role somebody else gave first stays picked, so its form stays too.
    expect(formStays(fits, both, "WCF_Weekly_Checks_Staff", true)).toBe(true);
    // Somebody else gave the same track, or another one, or took it away.
    expect([formStays(none, onIt, track, true), formStays(fits, onIt, track, true), formStays(fits, onIt, "WCF_Canine_Track", true), formStays(onIt, none, track, false)]).toEqual([false, false, false, false]);
    expect([formStays(both, fits, "WCF_Weekly_Checks_Staff", false), formStays(none, fits, "WCF_App_User", true), formStays(fits, none, "WCF_Weekly_Checks_Staff", true)]).toEqual([false, false, false]);
    expect([formStays(fits, { ...fits, active: false }, track, true), formStays(fits, undefined, track, true)]).toEqual([false, false]);
  });

  it("reads each person's track, and nothing that isn't one", () => {
    const raw = sfOverview();
    Object.assign(raw.people[1], { tracks: ["WCF_Canine_Track", "WCF_Leadership_Track"], trackSettled: false, trackFits: true });
    raw.tracks[0].ready = false;
    const d = cleanStaffAccess(raw);
    expect(d.people[1]).toMatchObject({ tracks: ["WCF_Canine_Track"], trackSettled: false, trackFits: true });
    expect(d.people[0]).toMatchObject({ tracks: [], trackSettled: true, trackFits: false });
    expect(d.tracksNotReady).toEqual([TRACK_NAMES[0]]);
    expect(cleanStaffAccess({}).tracksNotReady).toEqual(TRACK_NAMES);   // Salesforce without the tracks: none can be given
  });
});

describe("several roles at once", () => {
  const setUp = (roles: string[] = ["WCF_App_User"]) => {
    const raw = sfOverview(roles);
    raw.roles.forEach((r) => { r.ready = true; });
    const d = cleanStaffAccess(raw);
    return { d, lee: d.people[1] };
  };

  it("ticking every group ticks all that can be given, except super admin, either-or pairs and roles saved on their own", () => {
    const { d, lee } = setUp();
    const given = changesOf(lee, tickEvery(d, lee, {})).map((c) => c.role);
    expect(ROLE_NAMES.filter((r) => !given.includes(r)).sort())
      .toEqual(["WCF_App_User", "WCF_Board_Chair", "WCF_Board_Secretary", "WCF_Safety_Deputy", "WCF_Safety_Lead", "WCF_Safety_Responder", "WCF_Score_Viewer", "WCF_Super_Admin"]);
    // What was ticked by hand stays, and never ends up next to its opposite.
    const mine = changesOf(lee, tickEvery(d, lee, { WCF_Safety_Deputy: true, WCF_Super_Admin: true })).map((c) => c.role);
    expect(mine).toEqual(expect.arrayContaining(["WCF_Safety_Deputy", "WCF_Super_Admin"]));
    expect(mine).not.toContain("WCF_Safety_Lead");
    expect(changesOf(lee, tickEvery({ ...d, notReady: ["WCF_Development"] }, lee, {})).some((c) => c.role === "WCF_Development")).toBe(false);
    expect(changesOf(lee, tickEvery({ ...d, me: lee.userId }, lee, {}))).toEqual([]);
  });

  it("ticks one group at a time, so a private role is always a second press", () => {
    const { d, lee } = setUp();
    const given = (a: Area) => changesOf(lee, tickAll(d, lee, {}, a)).map((c) => c.role);
    expect(given("everyday")).toEqual(inArea("everyday").filter((r) => r !== APP_ROLE));
    expect(given("everyday").filter((r) => roleInfo(r).sensitive)).toEqual([]);
    expect(given("private")).toEqual(inArea("private"));
    expect([given("safety"), given("super")]).toEqual([[], []]);
    expect((Object.keys(AREAS) as Area[]).filter(hasTickAll)).toEqual(["everyday", "private", "admin"]);
    // A role unticked in another group stays unticked.
    expect(tickAll(d, lee, { WCF_Development: false }, "everyday").WCF_Development).toBe(false);
  });

  it("keeps Safety responder and Score viewer in a save of their own", () => {
    const { d, lee } = setUp();
    expect(ROLE_NAMES.filter((r) => roleInfo(r).alone)).toEqual(["WCF_Safety_Responder", "WCF_Score_Viewer"]);
    const free = (picks: Picks, r: RoleName, track?: TrackName) => !notAlone(lee, { track, picks }, r);
    expect([free({}, "WCF_Score_Viewer"), free({ WCF_Store_Orders: true }, "WCF_Score_Viewer"), free({}, "WCF_Score_Viewer", "WCF_Canine_Track")]).toEqual([true, false, false]);
    expect([free({ WCF_Score_Viewer: true }, "WCF_Store_Orders"), free({ WCF_Score_Viewer: true }, "WCF_Safety_Responder"), free({ WCF_Score_Viewer: true }, "WCF_Score_Viewer")]).toEqual([false, false, true]);
    // App sign-in comes along when they don't have it. Taking one away can go with other changes.
    const alone = stepsOf({ ...lee, roles: [] }, { picks: { WCF_Score_Viewer: true } });
    expect([alone.length, aloneIn(alone), oneSave(alone)]).toEqual([2, "WCF_Score_Viewer", true]);
    const { lee: has } = setUp(["WCF_App_User", "WCF_Score_Viewer"]);
    expect(notAlone(has, { picks: { WCF_Store_Orders: true } }, "WCF_Score_Viewer")).toBe(false);
    expect(notAlone(has, { picks: { WCF_Score_Viewer: false } }, "WCF_Store_Orders")).toBe(false);
    expect(boxBlocked(d, lee, {}, "WCF_Score_Viewer")).toBeNull();
    // The Worker refuses the mix too, whatever the page sent.
    const send = (...roles: RoleName[]) => checkBatch({ userId: LEE, changes: roles.map((role) => ({ role, give: true })), reason: "Sample reason, long enough." }, () => true);
    expect([send("WCF_Score_Viewer", "WCF_Store_Orders"), send("WCF_Score_Viewer", "WCF_Safety_Responder")]).toEqual(["bad_request", "bad_request"]);
    expect([typeof send("WCF_App_User", "WCF_Score_Viewer"), typeof send("WCF_Safety_Responder")]).toEqual(["object", "object"]);
  });

  it("brings app sign-in first, takes roles away before giving, and skips what already holds", () => {
    const { lee } = setUp(["WCF_App_User", "WCF_Safety_Deputy"]);
    expect(changesOf({ ...lee, roles: [] }, { WCF_Development: true })).toEqual([{ role: "WCF_App_User", give: true }, { role: "WCF_Development", give: true }]);
    expect(changesOf({ ...lee, roles: [] }, { WCF_App_User: true })).toEqual([{ role: "WCF_App_User", give: true }]);
    expect(changesOf(lee, { WCF_Safety_Lead: true, WCF_Safety_Deputy: false, WCF_App_User: false })).toEqual([{ role: "WCF_Safety_Deputy", give: false }, { role: "WCF_Safety_Lead", give: true }]);
    expect(changesOf(lee, { WCF_Safety_Deputy: true, WCF_Development: false })).toEqual([]);
  });

  it("opens and closes a box as the others are ticked", () => {
    const { d, lee } = setUp(["WCF_App_User", "WCF_Safety_Deputy"]);
    expect(boxBlocked(d, lee, {}, "WCF_Safety_Lead")).toBe("role_conflict");
    expect(boxBlocked(d, lee, { WCF_Safety_Deputy: false }, "WCF_Safety_Lead")).toBeNull();
    expect(boxBlocked(d, lee, { WCF_Board_Chair: true }, "WCF_Board_Secretary")).toBe("role_conflict");
    expect(boxBlocked(d, lee, { WCF_Board_Chair: true }, "WCF_Board_Chair")).toBeNull();
    expect(boxBlocked(d, { ...lee, roles: [] }, {}, "WCF_Development")).toBeNull();
  });

  it("takes only a short list of roles, never a track or app sign-in going away", () => {
    const ok = (id: string) => id === LEE;
    const one = { role: "WCF_Volunteer_Staff", give: true };
    const good = { userId: LEE, changes: [one, { role: "WCF_App_User", give: true }], reason: ` ${WHY}` };
    expect(checkBatch(good, ok)).toEqual({ ...good, reason: WHY });
    const many = ROLE_NAMES.slice(0, BATCH_MAX + 1).map((role) => ({ role, give: true }));
    for (const changes of [undefined, "x", [], many, [null], [one, one], [{ ...one, give: 1 }], [{ ...one, by: BOSS }], [{ role: "WCF_App_User", give: false }], [{ role: "WCF_Canine_Track", give: true }], [{ role: "WCF_Member_Service", give: true }]])
      expect(checkBatch({ ...good, changes }, ok)).toBe("bad_request");
    expect([checkBatch(null, ok), checkBatch({ ...good, userId: BOSS }, ok), checkBatch({ ...good, more: 1 }, ok)]).toEqual(["bad_request", "bad_request", "bad_request"]);
    expect(checkBatch({ ...good, reason: "short" }, ok)).toBe("bad_reason");
  });

  it("shows a batch as one line in the list of changes", () => {
    const [c] = cleanStaffAccess(sfOverview()).changes;
    const rows = [c, { ...c, ref: "b", role: "WCF_Development" as const }, { ...c, ref: "c", status: "Refused" as const }, { ...c, ref: "d", on: "2026-12-21T18:00:00Z" }, { ...c, ref: "e", on: "2026-12-21T18:00:00Z", reason: "Another reason." }];
    expect(groupChanges(rows).map((g) => g.map((x) => x.ref))).toEqual([["ACH-0001", "b"], ["c"], ["d"], ["e"]]);
  });
});

describe("a track and single roles in one save", () => {
  const K9: TrackName = "WCF_Canine_Track", DOGS: RoleName = "WCF_Service_Dog_Reviewer";
  const setUp = (roles: RoleName[]) => {
    const raw = sfOverview(roles);
    raw.roles.forEach((r) => { r.ready = true; });
    const d = cleanStaffAccess(raw);
    return { d, lee: { ...d.people[1], trackFits: true } };
  };
  const say = (steps: AccessStep[]) => steps.map((x) => `${x.give ? "+" : "-"}${x.role}`);
  const onTrack = (track: TrackName) => {
    const { d, lee } = setUp([]);
    return { d, lee: { ...lee, tracks: [track], roles: trackInfo(track).roles.map((name) => ({ name, via: "WCF track" as string | null })) } };
  };

  it("keeps seven everyday roles in view and folds every private or powerful one", () => {
    const everyday = ROLE_NAMES.filter((r) => roleInfo(r).area === "everyday");
    expect(everyday).toEqual(["WCF_App_User", "WCF_Checkin_Staff", "WCF_Training_Staff", "WCF_Handler_Uploads", "WCF_Volunteer_Staff", "WCF_Website_Events", "WCF_Store_Orders"]);
    expect(everyday.filter((r) => roleInfo(r).sensitive || roleInfo(r).noTrack || roleInfo(r).single)).toEqual([]);
  });

  it("takes roles away, then gives the track, then gives what goes on top", () => {
    const { lee } = setUp([APP_ROLE, DOGS, "WCF_Training_Staff"]);
    expect(say(stepsOf(lee, { track: K9, picks: { [DOGS]: false, WCF_Store_Orders: true } }))).toEqual([`-${DOGS}`, `+${K9}`, "+WCF_Store_Orders"]);
    // What the track brings isn't given twice, or taken away beside it.
    expect(say(stepsOf(lee, { track: K9, picks: { WCF_Handler_Uploads: true, WCF_Training_Staff: false } }))).toEqual([`+${K9}`]);
    expect(say(stepsOf({ ...lee, roles: [] }, { track: K9, picks: { WCF_Store_Orders: true } }))).toEqual([`+${K9}`, "+WCF_Store_Orders"]);   // sign-in comes with it
    expect(say(stepsOf(lee, { picks: { WCF_Store_Orders: true } }))).toEqual(["+WCF_Store_Orders"]);
    expect(stepsOf(lee, { track: null, picks: {} })).toEqual([]);
  });

  it("takes a track away by itself, and never moves someone in one save", () => {
    const { lee } = onTrack(K9);
    expect(say(stepsOf(lee, { track: null, picks: { WCF_Store_Orders: true } }))).toEqual([`-${K9}`]);
    expect(stepsOf(lee, { track: "WCF_Community_Track", picks: {} })).toEqual([]);
    expect(stepsOf(lee, { track: K9, picks: { WCF_Training_Staff: false } })).toEqual([]);
  });

  it("keeps a track and the roles for staff on no track apart while they are ticked", () => {
    const { d, lee } = setUp([APP_ROLE, DOGS]);
    expect(trackBlocked(d, lee, {}, K9)).toBe("opens_more");
    expect(trackBlocked(d, lee, { [DOGS]: false }, K9)).toBeNull();
    const draft = { track: K9, picks: { [DOGS]: false } };
    // Unticked for the track: it can't be ticked back, by hand or by a tick-all.
    expect(draftBlocked(d, lee, draft, DOGS)).toBe("on_track");
    const all = say(stepsOf(lee, { track: K9, picks: tickEvery(d, drafted(lee, draft), draft.picks) }));
    expect(all.slice(0, 2)).toEqual([`-${DOGS}`, `+${K9}`]);
    expect(all.filter((x) => x.includes("Resiliency_Zoom") || x.includes("Form_Errors") || x.includes("Super_Admin"))).toEqual([]);
    const { lee: plain } = setUp([APP_ROLE]);
    expect([trackBlocked(d, plain, {}, K9), trackBlocked(d, plain, { WCF_Form_Errors: true }, K9)]).toEqual([null, "opens_more"]);
    expect(draftBlocked(d, plain, { track: K9, picks: {} }, "WCF_Handler_Uploads")).toBe("via_track");
    expect(draftBlocked(d, plain, { track: K9, picks: {} }, "WCF_Store_Orders")).toBeNull();
  });

  describe("sent", () => {
    const steps: AccessStep[] = [{ role: DOGS, give: false }, { role: K9, give: true }, { role: "WCF_Store_Orders", give: true }];
    const run = async (list: AccessStep[], refused?: string) => {
      const asked: string[] = [], seen: number[] = [];
      const a = await runSteps(list, {
        track: async (x) => {
          asked.push(x.role);
          if (refused) throw Object.assign(new Error(), { code: refused });
          return { also: [], data: null };
        },
        roles: async (part, done) => {
          asked.push(part.map((x) => x.role).join(" "));
          done(part.length);
          return { results: part.map((x) => ({ ...x, error: null })), data: null, stopped: false };
        },
      }, (n) => seen.push(n));
      return { asked, seen, errors: a.results.map((r) => r.error) };
    };

    it("asks for each part in order", async () => {
      const a = await run(steps);
      expect([a.asked, a.errors, a.seen.at(-1)]).toEqual([[DOGS, K9, "WCF_Store_Orders"], [null, null, null], 3]);
    });

    it("gives nothing on top of a track that was refused, and says so", async () => {
      const a = await run(steps, "track_changed");
      expect([a.asked, a.errors]).toEqual([[DOGS, K9], [null, "track_changed", "not_tried"]]);
      await expect(run(steps.slice(1), "track_changed")).rejects.toMatchObject({ code: "track_changed" });
    });
  });
});

describe("as the signed-in person", () => {
  let e: ReturnType<typeof makeEnv>;
  let cookie = "";
  /** What Salesforce answers for each step; the default is a change that works. */
  let answer: { request?: () => Response; apply?: () => Response; access?: () => Response };
  let seen: Seen[];

  beforeEach(async () => {
    e = makeEnv({ STAFF_ALERT_TO: "admin@example.org" });
    await env.DB.batch(["sessions", "audit_log", "outbox"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
    answer = {};
    seen = outside((u) => {
      if (u.pathname.endsWith("/token")) return json({ access_token: "tok", refresh_token: "ref", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${BOSS}` });
      if (u.pathname.startsWith("/id/")) return json({ user_id: BOSS, organization_id: ORG, display_name: "Pat Boss", active: true });
      if (u.pathname.endsWith("/revoke")) return new Response("");
      if (u.pathname === `${BASE}/request`) return answer.request?.() ?? json({ changeId: CHANGE });
      if (u.pathname === `${BASE}/apply`) return answer.apply?.() ?? json({ ok: true, also: [] });
      if (u.pathname === `${BASE}/access`) return answer.access?.() ?? json(sfOverview(["WCF_App_User", "WCF_Volunteer_Staff"]));
      return undefined;
    });
    const start = await call(e, `${APP}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=c&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const change = (over: Record<string, unknown> = {}, init: { write?: boolean; headers?: Record<string, string> } = {}) =>
    call(e, `${APP}/api/staff-access`, { method: "POST", write: init.write ?? true, cookie, headers: init.headers, body: JSON.stringify({ userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: WHY, ...over }) });
  const logs = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'access.%' ORDER BY id").all()).results;
  const apexCalls = () => seen.filter((s) => s.url.includes("wcfappaccess")).map((s) => new URL(s.url).pathname.split("/").pop());

  it("writes the change down first, makes it second, then shows how things stand", async () => {
    const r = await change();
    expect(r.status).toBe(200);
    const b = await r.json<{ also: string[]; data: StaffAccessData }>();
    expect(b.also).toEqual([]);
    expect(b.data.people[1].roles.map((h) => h.name)).toEqual(["WCF_App_User", "WCF_Volunteer_Staff"]);
    expect(apexCalls()).toEqual(["request", "apply", "access"]);
    expect(JSON.parse(seen[0].body!)).toEqual({ userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: WHY });
    expect(JSON.parse(seen[1].body!)).toEqual({ changeId: CHANGE });
    // The app's own log: who, for whom, which role. Never the reason.
    expect(await logs()).toEqual([{ action: "access.give", record_id: LEE, outcome: "ok", detail: "Event check-in and volunteers" }]);
    expect(await readOutbox(e)).toEqual([]);   // an ordinary role: no email
  });

  it("never asks Salesforce to change the signed-in person's own access", async () => {
    for (const over of [{ userId: BOSS, role: "WCF_Score_Viewer" }, { userId: BOSS, role: "WCF_Super_Admin", give: false }]) {
      const r = await change(over);
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "own_access" });
    }
    expect(apexCalls()).toEqual([]);
    expect((await logs()).map((l) => l.outcome)).toEqual(["denied", "denied"]);
  });

  it("passes on Salesforce's refusals in the page's words, and never makes a change it refused to write down", async () => {
    answer.request = () => json({ error: "one_person" }, 409);
    let r = await change({ role: "WCF_Safety_Lead" });
    expect([r.status, await r.json()]).toEqual([409, { error: "one_person" }]);
    expect(apexCalls()).toEqual(["request"]);
    answer.request = () => json({ error: "forbidden" }, 403);
    r = await change();
    expect([r.status, await r.json()]).toEqual([403, { error: "forbidden" }]);
    answer.request = undefined;
    answer.apply = () => json({ error: "own_access" }, 409);
    r = await change();
    expect([r.status, await r.json()]).toEqual([409, { error: "own_access" }]);
    answer.apply = () => json({ error: "something_new" }, 409);
    r = await change();
    expect([r.status, await r.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
    expect((await logs()).map((l) => l.outcome)).toEqual(["denied", "denied", "denied", "error"]);
    expect(await readOutbox(e)).toEqual([]);
  });

  const batch = (changes: unknown, over: Record<string, unknown> = {}, write = true) =>
    call(e, `${APP}/api/staff-access/batch`, { method: "POST", write, cookie, body: JSON.stringify({ userId: LEE, changes, reason: WHY, ...over }) });
  const three = ["WCF_Volunteer_Staff", "WCF_Donor_Pages", "WCF_Development"].map((role) => ({ role, give: true }));

  it("makes several changes one by one, each written down, with one email", async () => {
    const r = await batch([{ role: "WCF_Safety_Deputy", give: false }, ...three]);
    expect(r.status).toBe(200);
    const b = await r.json<BatchAnswer>();
    expect(b.results.map((x) => x.error)).toEqual([null, null, null, null]);
    expect([b.stopped, b.data!.people.length]).toEqual([false, 2]);
    expect(apexCalls()).toEqual([...Array(4).fill(["request", "apply"]).flat(), "access"]);
    expect(JSON.parse(seen[2].body!)).toEqual({ userId: LEE, role: "WCF_Volunteer_Staff", give: true, reason: WHY });
    expect((await logs()).map((l) => [l.action, l.detail])).toEqual([["access.take", "Safety deputy"], ["access.give", "Event check-in and volunteers"], ["access.give", "Donor pages"], ["access.give", "Development"]]);
    const mail = await readOutbox(e);
    expect(mail.length).toBe(1);
    expect(mail[0].text).toContain("Pat Boss gave these roles to Lee Other: Donor pages, Development. Pat Boss took away this role from Lee Other: Safety deputy.");
    expect(mail[0].text).not.toContain(WHY);
  });

  it("carries on past a role a rule refuses, and says which", async () => {
    let n = 0;
    answer.request = () => (++n === 2 ? json({ error: "sf_refused" }, 409) : json({ changeId: CHANGE }));
    const b = await (await batch(three)).json<BatchAnswer>();
    expect([b.results.map((x) => x.error), b.stopped]).toEqual([[null, "sf_refused", null], false]);
    expect((await logs()).map((l) => l.outcome)).toEqual(["ok", "denied", "ok"]);
    expect((await readOutbox(e))[0].text).toContain("gave this role to Lee Other: Development.");
  });

  it("stops when Salesforce stops answering, and keeps what was made", async () => {
    let n = 0;
    answer.request = () => (++n === 2 ? new Response("", { status: 500 }) : json({ changeId: CHANGE }));
    const b = await (await batch(three)).json<BatchAnswer>();
    expect([b.results.map((x) => x.error), b.stopped]).toEqual([[null, "salesforce_unavailable", "not_tried"], true]);
    answer.request = () => json({ error: "forbidden" }, 403);
    expect((await batch(three)).status).toBe(403);
  });

  it("holds a batch to the same rules as one change", async () => {
    const own = await batch(three, { userId: BOSS });
    expect([own.status, await own.json()]).toEqual([409, { error: "own_access" }]);
    expect((await batch(three, {}, false)).status).toBe(403);
    expect((await batch([{ role: "WCF_App_User", give: false }])).status).toBe(400);
    expect((await batch(three, { reason: "short" })).status).toBe(400);
    expect(apexCalls()).toEqual([]);
  });

  it("refuses a super admin list to everyone else", async () => {
    answer.access = () => json({ error: "forbidden" }, 403);
    expect((await call(e, `${APP}/api/staff-access`, { cookie })).status).toBe(403);
    expect((await call(e, `${APP}/api/staff-access`)).status).toBe(401);
    expect((await call(e, `${APP}/api/staff-access?as=${LEE}`, { cookie })).status).toBe(400);
  });

  it("needs the app's own page to make a change", async () => {
    expect((await change({}, { write: false })).status).toBe(403);
    expect((await change({}, { headers: { Origin: "https://evil.example" } })).status).toBe(403);
    expect((await change({ role: "WCF_Member_Service" })).status).toBe(400);
    expect((await change({ userId: LEE.slice(0, 15) })).status).toBe(400);
    expect((await change({ reason: "short" })).status).toBe(400);
    expect(apexCalls()).toEqual([]);
  });

  it("tells WCF's admin mailbox about a private role, without the reason", async () => {
    expect((await change({ role: "WCF_Score_Viewer" })).status).toBe(200);
    const [m] = await readOutbox(e);
    expect(m.to).toBe("admin@example.org");
    expect(m.text).toContain("Pat Boss gave this role to Lee Other: Score viewer.");
    expect(m.text).not.toContain(WHY);
  });

  it("puts someone on a track in one step, and tells WCF's admin mailbox", async () => {
    expect((await change({ role: "WCF_Resiliency_Track" })).status).toBe(200);
    expect(JSON.parse(seen[0].body!)).toMatchObject({ userId: LEE, role: "WCF_Resiliency_Track", give: true });
    expect((await logs())[0]).toMatchObject({ action: "access.give", outcome: "ok", detail: "Resiliency track" });
    const [m] = await readOutbox(e);
    expect(m.text).toContain("Pat Boss put Lee Other on the Resiliency track.");
    expect(m.text).not.toContain(WHY);
  });

  it("passes on the track rules Salesforce refuses with", async () => {
    for (const code of ["one_track", "track_profile", "track_changed", "via_track"]) {
      answer.request = () => json({ error: code }, 409);
      const r = await change({ role: "WCF_Canine_Track" });
      expect([r.status, await r.json()]).toEqual([409, { error: code }]);
    }
  });

  it("signs a person out when their track goes, with everything that went with it", async () => {
    const t = Math.floor(Date.now() / 1000);
    await env.DB.prepare("INSERT INTO sessions (id_hash, sf_user_id, sf_org_id, display_name, instance_url, access_enc, refresh_enc, created_at, last_seen_at) VALUES ('lee-1', ?, ?, 'X', ?, ?, ?, ?, ?)")
      .bind(LEE, ORG, SF, await seal(e.TOKEN_ENC_KEY, "a"), await seal(e.TOKEN_ENC_KEY, "r"), t, t).run();
    answer.apply = () => json({ ok: true, also: ["WCF_App_User", "WCF_Score_Viewer"] });
    const r = await change({ role: "WCF_Community_Track", give: false });
    expect(await r.json()).toMatchObject({ also: ["WCF_App_User", "WCF_Score_Viewer"] });
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM sessions WHERE sf_user_id = ?").bind(LEE).first<{ n: number }>())!.n).toBe(0);
    expect((await readOutbox(e))[0].text).toContain("took Lee Other off the Community relations track. Also taken away: Score viewer.");
  });

  it("signs a person out of the app and ends their agents when app sign-in is taken away", async () => {
    const key = e.TOKEN_ENC_KEY;
    const t = Math.floor(Date.now() / 1000);
    const session = async (hash: string, user: string) => env.DB.prepare(
      "INSERT INTO sessions (id_hash, sf_user_id, sf_org_id, display_name, instance_url, access_enc, refresh_enc, created_at, last_seen_at) VALUES (?, ?, ?, 'X', ?, ?, ?, ?, ?)",
    ).bind(hash, user, ORG, SF, await seal(key, "lee-access"), await seal(key, "lee-refresh"), t, t).run();
    await session("lee-1", LEE);
    await session("lee-2", LEE);
    await session("other", "005WK000000TEST9AA");
    answer.apply = () => json({ ok: true, also: ["WCF_Score_Viewer", "WCF_Member_Service"] });
    const r = await change({ role: "WCF_App_User", give: false });
    expect(await r.json()).toMatchObject({ ok: true, also: ["WCF_Score_Viewer"] });
    const left = (await env.DB.prepare("SELECT id_hash, sf_user_id FROM sessions ORDER BY sf_user_id").all<{ id_hash: string; sf_user_id: string }>()).results;
    expect(left.map((x) => x.sf_user_id)).toEqual([BOSS, "005WK000000TEST9AA"]);
    expect(seen.filter((s) => s.url.endsWith("/revoke")).length).toBe(2);
    expect((await logs())[0]).toMatchObject({ action: "access.take", outcome: "ok", detail: "App sign-in (and 1 more)" });
    expect((await readOutbox(e))[0].text).toContain("took away this role from Lee Other: Score viewer.");
  });

  it("says a finished change is done even when the page can't be read again", async () => {
    answer.access = () => new Response("", { status: 500 });
    const r = await change({ role: "WCF_Score_Viewer" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, also: [], data: null }]);
    expect((await logs())[0]).toMatchObject({ outcome: "ok" });
  });
});

describe("sample data (localhost)", () => {
  it("follows the same rules", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const post = async (userId: string, role: string, give: boolean) => {
      const r = await call(e, `${LOCAL}/api/staff-access`, { method: "POST", write: true, cookie, body: JSON.stringify({ userId, role, give, reason: WHY }) });
      return r.json<{ error?: string; also?: string[]; data?: StaffAccessData }>();
    };
    const dana = "005SAMPLE000000002", riley = "005SAMPLE000000003", jordan = "005SAMPLE000000005", me = "005SAMPLE000000001";
    expect((await post(me, "WCF_Score_Viewer", true)).error).toBe("own_access");
    expect((await post(jordan, "WCF_Development", true)).error).toBe("needs_app");
    expect((await post(riley, "WCF_Safety_Deputy", true)).error).toBe("one_person");
    expect((await post(dana, "WCF_Safety_Lead", true)).error).toBe("role_conflict");
    const given = await post(riley, "WCF_Development", true);
    expect(given.data!.people.find((p) => p.userId === riley)!.roles.map((h) => h.name)).toContain("WCF_Development");
    expect((await post(dana, "WCF_App_User", false)).also).toEqual(["WCF_Safety_Deputy", "WCF_Score_Viewer"]);
    // Tracks: one step on, one step off, one at a time.
    expect((await post(dana, "WCF_Resiliency_Track", true)).error).toBe("track_profile");
    const on = (await post(jordan, "WCF_Community_Track", true)).data!.people.find((p) => p.userId === jordan)!;
    expect([on.tracks, on.roles.map((h) => h.name)]).toEqual([["WCF_Community_Track"], ["WCF_App_User", "WCF_Volunteer_Staff", "WCF_Website_Events", "WCF_Store_Orders"]]);
    expect((await post(jordan, "WCF_Resiliency_Track", true)).error).toBe("one_track");
    expect((await post(jordan, "WCF_Store_Orders", false)).error).toBe("via_track");
    const off = await post(jordan, "WCF_Community_Track", false);
    expect([off.also, off.data!.people.find((p) => p.userId === jordan)!.roles]).toEqual([["WCF_App_User"], []]);
  });
});

describe("kept in step with Salesforce", () => {
  it("has one plain title and refusal for everything the Apex class knows", async () => {
    const apex = (await import("../salesforce/classes/WCF_AppAccess.cls?raw")).default;
    const apart = /Set<String> NO_TRACK = new Set<String>\{([^}]*)\}/.exec(apex)![1];
    expect([...apart.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()).toEqual(ROLE_NAMES.filter((r) => roleInfo(r).noTrack).sort());
    const block = /List<String> ROLES = new List<String>\{([\s\S]*?)\};/.exec(apex)![1].replace(/\bAPP\b/, "'WCF_App_User'").replace(/\bPERM\b/, "'WCF_Super_Admin'");
    expect([...block.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()).toEqual([...ROLE_NAMES].sort());
    expect(new Set(ROLE_NAMES.map((r) => roleInfo(r).title)).size).toBe(ROLE_NAMES.length);
    for (const m of apex.matchAll(/(?:return|fail\(409,) '([a-z_]+)'/g)) expect(Object.keys(REFUSALS)).toContain(m[1]);
  });

  it("shows participants' scores to the score viewer and nobody else on the page", () => {
    const files = import.meta.glob("../salesforce/permissionsets/*.permissionset-meta.xml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    // Whose check-in it was and when isn't a score: the Resiliency track reads that much.
    const scores = /<field>(WCF_Program__c\.((Baseline|Change|Latest)_\w+|Assessment_Count__c)|WCF_Outreach__c\.Assessment_Result__c|Assessment_Result__c\.(?!(Administration_Date|Assessment_Wave|Contact)__c)\w+)</;
    const open = Object.keys(files).filter((path) => scores.test(files[path])).map((path) => /([^/]+)\.permissionset/.exec(path)![1]);
    expect(open.filter((n) => (ROLE_NAMES as readonly string[]).includes(n) || n.startsWith("WCF_Track_"))).toEqual(["WCF_Score_Viewer"]);
  });

  it("keeps every permission set's description within Salesforce's 255 characters, or the whole release is refused", () => {
    const files = import.meta.glob("../salesforce/permissionsets/*.permissionset-meta.xml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const long = Object.entries(files).filter(([, xml]) => (/<description>([\s\S]*?)<\/description>/.exec(xml)?.[1] ?? "").replace(/&\w+;/g, "'").length > 255).map(([path]) => path);
    expect(Object.keys(files).length).toBeGreaterThan(20);
    expect(long).toEqual([]);
  });

  it("knows every permission set in the repo: on the page, or left off for a reason", () => {
    const leftOff = [
      "WCF_Member_Service", "WCF_Alert_Service", // the integration user's own
      "WCF_Board_Director", // directors aren't staff, and their sign-in is off
      "WCF_Track_Resiliency", "WCF_Track_Facilitator", "WCF_Track_K9", "WCF_Track_Community", // never by themselves: they come with a track
      "WCF_All_Programs", // given in Setup to a login on no track that isn't a Salesforce administrator
      "WCF_Donation_Tracker", "WCF_Donation_Forms", // records in Salesforce itself, nothing in the app
    ];
    const files = Object.keys(import.meta.glob("../salesforce/permissionsets/*.permissionset-meta.xml")).map((f) => /([^/]+)\.permissionset/.exec(f)![1]);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => !(ROLE_NAMES as readonly string[]).includes(f) && !leftOff.includes(f))).toEqual([]);
  });
});
