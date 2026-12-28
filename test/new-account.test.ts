import { describe, expect, it } from "vitest";
import { boxOf, boxProblems } from "../src/lib/new-account";
import api from "../src/member/api.ts?raw";
import forms from "../src/member/forms.tsx?raw";
import signUp from "../src/member/SignUp.tsx?raw";

// Made up, and put together here so the secret scan doesn't take it for a real one.
const LONG = ["quiet", "river", "lantern", "42"].join("-");
const good = { email: "ann@example.org", code: "123 456", password: LONG, again: LONG, photo: true, accept: true };

describe("the forms that make an account or a new password", () => {
  it("finds everything wrong at once, before anything is sent", () => {
    expect(boxProblems(good)).toEqual({});
    expect(boxProblems({ email: "", code: "", first: " ", last: "", password: "", again: "", photo: false, accept: false })).toEqual({
      email: "bad_email", code: "code_missing", first: "first_missing", last: "last_missing", password: "password_missing", again: "again_missing", photo: "photo_required", accept: "accept_required",
    });
  });

  it("says an 8-character password is too short, and that two passwords differ", () => {
    expect(boxProblems({ ...good, password: "eight888", again: "eight888" })).toEqual({ password: "password_short" });
    expect(boxProblems({ ...good, again: "quiet-river-lantern-43" })).toEqual({ again: "password_differs" });
    // The same letters typed on two keyboards are the same password.
    expect(boxProblems({ ...good, password: "quiet-caf\u00e9-lantern", again: "quiet-cafe\u0301-lantern" })).toEqual({});
  });

  it("compares the password with the address an earlier step asked for, and with none when it is still blank", () => {
    const pw = { password: "ann@example.org1", again: "ann@example.org1" };
    expect(boxProblems({ code: "123456", ...pw }, "ann@example.org")).toEqual({ password: "password_weak" });
    expect(boxProblems({ ...good, email: "" })).toEqual({ email: "bad_email" });
  });

  it("puts the Worker's answers beside the box they are about, and has words for every one", () => {
    expect(["bad_invite", "password_breached", "photo_required", "accept_required", "bad_email"].map(boxOf)).toEqual(["code", "password", "photo", "accept", "email"]);
    for (const c of ["slow_down", "bot_check", "bot_check_stuck", "password_check_unavailable", "photo_unsaved", "toString"]) expect(boxOf(c)).toBeNull();
    for (const c of ["code_missing", "password_missing", "again_missing", "password_differs", "bot_check_stuck", "open_both", "open_terms", "open_privacy"]) expect(api).toContain(`case "${c}": return`);
  });

  it("never sends the second password", () => {
    // It is kept apart from the values that are sent, on both forms that send them all.
    for (const f of [forms, signUp]) {
      expect(f).toContain('const [again, setAgain] = useState("")');
      expect(f).not.toMatch(/useState\(\{[^}]*again/);
    }
  });
});
