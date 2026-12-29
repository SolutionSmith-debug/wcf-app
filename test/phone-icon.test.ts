// The icon people put on a phone: it opens the side it was made on, and the page that explains it is in every footer.
import { describe, expect, it } from "vitest";
import { ICON_FILES, iconSide } from "../src/lib/icon-side";
import { PHONE_ICON, phoneOf } from "../src/lib/phone-icon";
import { nextCameFrom, routeAt } from "../src/lib/router";
import { MEMBER_DOCS, STAFF_DOCS } from "../src/legal/links";
import member from "../public/manifest.webmanifest?raw";
import staff from "../public/team-room.webmanifest?raw";
import page from "../index.html?raw";

describe("the icon on a phone", () => {
  it("opens the member side for members and the Team Room for staff", () => {
    const m = JSON.parse(member), s = JSON.parse(staff);
    expect(routeAt(m.start_url)).toMatchObject({ name: "member", page: "home" });
    expect(routeAt(s.start_url)).toEqual({ name: "home" });
    expect(m.id).not.toBe(s.id);
    expect([m.short_name, s.short_name]).toEqual([ICON_FILES.member.name, ICON_FILES.staff.name]);
    for (const x of [m, s]) expect(x).toMatchObject({ scope: "/", display: "standalone" });
    expect(page).toContain(`rel="manifest" href="${ICON_FILES.member.manifest}"`);
  });

  it.each([
    ["/member", "member"], ["/member/signin", "member"], ["/join", "member"], ["/signup", "member"], ["/member/fitness", "member"], [PHONE_ICON.member, "member"],
    ["/member/privacy", "member"], ["/is-it-wcf", "member"], ["/cookies", "member"],
    ["/", "staff"], ["/login", "staff"], ["/people", "staff"], ["/privacy", "staff"], [PHONE_ICON.staff, "staff"],
  ])("%s makes the %s icon", (path, side) => expect(iconSide(routeAt(path))).toBe(side));

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/27.0 Mobile/15E148 Safari/604.1", 5, "iphone"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/27.0 Safari/605.1.15", 5, "iphone"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/27.0 Safari/605.1.15", 0, null],
    ["Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile Safari/537.36", 5, "android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36", 10, null],
  ])("guesses the phone from %s", (ua, touch, is) => expect(phoneOf(ua, touch)).toBe(is));

  it("has its page in both footers, and Back returns to where it was opened from", () => {
    expect(MEMBER_DOCS.map((d) => d.href)).toContain(PHONE_ICON.member);
    expect(STAFF_DOCS.map((d) => d.href)).toContain(PHONE_ICON.staff);
    expect(nextCameFrom("/member/account", PHONE_ICON.member, null)).toEqual({ from: "/member/account", steps: 1 });
    expect(nextCameFrom(PHONE_ICON.member, "/member", null)).toBeNull();
    expect(routeAt(`${PHONE_ICON.member}?phone=other`)).toEqual({ name: "phoneIcon", member: true, phone: null });
  });
});
