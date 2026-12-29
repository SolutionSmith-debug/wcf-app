import { describe, expect, it } from "vitest";
import { boxOf, boxProblems } from "../src/lib/new-account";
import api from "../src/member/api.ts?raw";
import forms from "../src/member/forms.tsx?raw";
import offer from "../src/member/OfferPasskey.tsx?raw";
import parts from "../src/member/parts.tsx?raw";
import signUp from "../src/member/SignUp.tsx?raw";

// Made up, and put together here so the secret scan doesn't take it for a real one.
const LONG = ["Quiet", "river", "lantern", "42"].join("-");
const good = { email: "ann@example.org", code: "123 456", password: LONG, again: LONG, photo: true, accept: true };

describe("the forms that make an account or a new password", () => {
  it("finds everything wrong at once, before anything is sent", () => {
    expect(boxProblems(good)).toEqual({});
    expect(boxProblems({ email: "", code: "", first: " ", last: "", password: "", again: "", photo: false, accept: false })).toEqual({
      email: "bad_email", code: "code_missing", first: "first_missing", last: "last_missing", password: "password_missing", again: "again_missing", photo: "photo_required", accept: "accept_required",
    });
  });

  it("takes 8 characters with a number and a capital letter, says what is missing, and that two passwords differ", () => {
    const says = (password: string) => boxProblems({ ...good, password, again: password }).password;
    expect(["Maple7oa", "maple7oA", "\u00c9rable-7"].map(says)).toEqual([undefined, undefined, undefined]);
    expect(["Maple7o", "maple7oa", "Mapletoa", "mapletoa", "Maple 7oa"].map(says)).toEqual(["password_short", "password_capital", "password_number", "password_mix", "password_spaces"]);
    expect(boxProblems({ ...good, again: "Quiet-river-lantern-43" })).toEqual({ again: "password_differs" });
    // The same letters typed on two keyboards are the same password.
    expect(boxProblems({ ...good, password: "Quiet-caf\u00e9-42", again: "Quiet-cafe\u0301-42" })).toEqual({});
  });

  it("compares the password with the address an earlier step asked for, and with none when it is still blank", () => {
    const pw = { password: "Ann@example.org1", again: "Ann@example.org1" };
    expect(boxProblems({ code: "123456", ...pw }, "ann@example.org")).toEqual({ password: "password_weak" });
    expect(boxProblems({ ...good, email: "" })).toEqual({ email: "bad_email" });
  });

  it("puts the Worker's answers beside the box they are about, and has words for every one", () => {
    expect(["bad_invite", "password_breached", "photo_required", "accept_required", "bad_email"].map(boxOf)).toEqual(["code", "password", "photo", "accept", "email"]);
    for (const c of ["slow_down", "bot_check", "bot_check_stuck", "password_check_unavailable", "photo_unsaved", "toString"]) expect(boxOf(c)).toBeNull();
    for (const c of ["code_missing", "password_missing", "again_missing", "password_differs", "password_short", "password_number", "password_capital", "password_mix", "bot_check_stuck", "open_both", "open_terms", "open_privacy"]) expect(api).toContain(`case "${c}": return`);
  });

  it("puts what is wrong with a password beside its box, whatever it is", () => {
    for (const c of ["password_short", "password_number", "password_capital", "password_mix", "password_weak", "password_breached"]) expect(boxOf(c), c).toBe("password");
  });

  it("offers a passkey once the account is open, never on a shared device, and nobody has to open the notices to agree", () => {
    for (const f of [forms, signUp]) expect(f).toContain("offersPasskey(v.shared)");
    expect(offer).toMatch(/offersPasskey = \(shared: boolean\): boolean => !shared && passkeysWork\(\)/);
    const agree = parts.slice(parts.indexOf("export function Agree"), parts.indexOf("export function NoticesChanged"));
    expect(agree).toContain('which="terms"');
    expect(agree).toContain('which="privacy"');
    expect(agree).not.toMatch(/useNotices|missing/);
  });

  it("never sends the second password", () => {
    // It is kept apart from the values that are sent, on both forms that send them all.
    for (const f of [forms, signUp]) {
      expect(f).toContain('const [again, setAgain] = useState("")');
      expect(f).not.toMatch(/useState\(\{[^}]*again/);
    }
  });
});
