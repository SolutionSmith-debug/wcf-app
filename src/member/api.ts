import { ApiError, send } from "../lib/api";
import type { BinderAddress, MemberCertificate, MemberClass, MemberClassmates, MemberCourse, MemberGraduates, MemberHome, MemberProgress, MemberSessionInfo } from "../lib/types";

const post = <T,>(path: string, body: Record<string, unknown> = {}) => send<T>(`/api/member${path}`, { method: "POST", body: JSON.stringify(body) });

export const memberApi = {
  session: () => send<MemberSessionInfo>("/api/member/session"),
  home: () => send<MemberHome>("/api/member/home"),
  myClass: () => send<MemberClass>("/api/member/class"),
  course: () => send<MemberCourse>("/api/member/course"),
  classmates: () => send<MemberClassmates>("/api/member/classmates"),
  graduates: () => send<MemberGraduates>("/api/member/graduates"),
  certificate: () => send<MemberCertificate>("/api/member/certificate"),
  progress: () => send<MemberProgress>("/api/member/progress"),
  binderAddress: (a: BinderAddress) => post<MemberCertificate>("/binder-address", { ...a }),
  signIn: (email: string, password: string) => post<{ next: "home" | "code" }>("/signin", { email, password }),
  code: (code: string, shared: boolean) => post<{ next: "home" }>("/code", { code, shared }),
  resendCode: () => post<{ ok: true }>("/code/resend"),
  reset: (email: string) => post<{ ok: true }>("/reset", { email }),
  finishReset: (code: string, password: string, shared: boolean) => post<{ next: "home" }>("/reset/finish", { code, password, shared }),
  join: (v: { email: string; code: string; password: string; accept: boolean; shared: boolean }) => post<{ next: "home" }>("/join", v),
  resendInvite: (email: string) => post<{ ok: true }>("/join/resend", { email }),
  acceptNotices: () => post<{ ok: true }>("/notices"),
  signOut: () => post<{ ok: true }>("/signout"),
  signOutEverywhere: () => post<{ ok: true }>("/signout-everywhere"),
};

function waitText(seconds: unknown): string {
  const s = typeof seconds === "number" ? seconds : 60;
  if (s < 90) return `${Math.max(5, Math.ceil(s / 5) * 5)} seconds`;
  return `${Math.ceil(s / 60)} minutes`;
}

/** What to tell a member. Says what to do next, never blames, never hints whether an address has an account. */
export function memberError(e: unknown): string {
  if (!(e instanceof ApiError)) return "We can't reach WCF right now. Check your internet connection and try again.";
  switch (e.code) {
    case "bad_signin": return "That email address and password don't match. Check both, or choose \"Forgot your password?\"";
    case "bad_code": return "That code isn't right. Check the latest email from WCF and type the 6 digits again.";
    case "code_expired": return "That code has run out. Choose \"Send the code again\" for a new one.";
    case "bad_invite": return "That email address and code don't match, or the code has run out. Check the email from WCF, or choose \"Send the code again\".";
    case "already_joined": return "There is already an account for you. Try signing in instead.";
    case "slow_down": return `That's a lot of tries. For your safety, wait ${waitText(e.body.seconds)} and try again. You are not locked out.`;
    case "bad_email": return "Type your full email address, like name@example.com.";
    case "password_spaces": return "Passwords can't have spaces. Take the spaces out and try again.";
    case "password_short": return "Use at least 12 characters. A few words run together work well.";
    case "password_long": return "That password is too long. Use 128 characters or fewer.";
    case "password_weak": return "That password is easy to guess. Use a few words that don't include your email address or WCF's name.";
    case "password_breached": return "That password has shown up in a data leak on another website, so it isn't safe to use. Choose a different one.";
    case "password_check_unavailable": return "We couldn't check that password just now. Wait a minute and try again.";
    case "accept_required": return "Check the box to agree to the terms before you continue.";
    case "not_set_up": return "Member accounts aren't open yet.";
    case "address_missing": return "Fill in your street address, city, state and ZIP code.";
    case "address_long": return "One of those lines is too long. Use 120 characters or fewer in each.";
    case "bad_state": return "Choose your state from the list.";
    case "bad_zip": return "Type a 5-digit ZIP code, like 33458 (or ZIP+4, like 33458-1234).";
    case "no_binder": return "Your binder doesn't need an address right now. If something looks wrong, email info@warriorschoice.org.";
    default: return "Something went wrong on our side. Try again in a minute.";
  }
}
