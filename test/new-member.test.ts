// Someone who just made an account from an invitation, with the intake still to do and no class yet (Seth, Dec 31 2026: "the
// resiliency tabs display properly for someone who is not yet a part of a cohort"). Sample data, through the real routes.
import { beforeEach, describe, expect, it } from "vitest";
import { call, makeEnv } from "./helpers";
import { fits } from "../src/lib/member-menu";
import type { MemberPlace } from "../src/lib/member-events";

const LOCAL = "http://localhost:5173";
const env = makeEnv({ DEV_MOCK: "1" });
const jar = (r: Response) => (r.headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((c) => c.split(";")[0]).join("; ");
let cookie = "";
const read = async <T>(path: string): Promise<{ status: number; body: T }> => {
  const r = await call(env, `${LOCAL}/api/member${path}`, { cookie });
  return { status: r.status, body: await r.json<T>() };
};

describe("someone new, with no class yet", () => {
  beforeEach(async () => { cookie = jar(await call(env, `${LOCAL}/api/member/sample/new`)); });

  it("has the intake to do, and only the Resiliency program on My steps", async () => {
    const { body } = await read<{ tracks: { key: string; stage: string; intakeOpen: boolean }[] }>("/home");
    expect(body.tracks).toMatchObject([{ key: "resiliency", stage: "interest", intakeOpen: true }]);
    expect((await read<{ state: string; intake: boolean; label: string }>("/checkin")).body).toMatchObject({ state: "open", intake: true, label: "Intake check-in" });
  });

  it("has My class and Check-in in the menu, and nothing that needs a class", async () => {
    const { body: place } = await read<MemberPlace>("/place");
    expect(place).toEqual({ resiliency: true, finished: false, checks: false });
    expect(["class", "checkin", "workbook", "checks", "graduates"].filter((p) => fits(p, place))).toEqual(["class", "checkin"]);
  });

  it("gets a plain answer from every page that needs a class", async () => {
    expect((await read("/class")).body).toMatchObject({ cohort: null, checkins: [] });
    expect((await read("/class-dates")).body).toMatchObject({ state: "early", start: null });
    expect((await read("/checks")).body).toMatchObject({ inClass: false, weeks: [] });
    expect((await read("/graduates")).body).toMatchObject({ graduate: false, graduates: [] });
    expect((await read("/workbook/class")).body).toEqual({ book: null });
    // Not theirs yet, which the page tells apart from trouble (`none` in useMemberRead).
    for (const at of ["/workbook/class/3", "/workbook/class/all"]) expect((await read(at)).status).toBe(404);
  });
});
