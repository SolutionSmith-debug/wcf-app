import { ApiError, send } from "../lib/api";
import type { CallAbout, CallWhen, MemberCall, MemberClass, MemberClassmates, MemberCourse, MemberGraduates, MemberHome, MemberSessionInfo, Rating } from "../lib/types";

const post = <T,>(path: string, body: Record<string, unknown> = {}) => send<T>(`/api/member${path}`, { method: "POST", body: JSON.stringify(body) });

/** The member's remaining class dates as a calendar file (a plain download, signed in by cookie). */
export const CALENDAR_URL = "/api/member/class.ics";

export const memberApi = {
  session: () => send<MemberSessionInfo>("/api/member/session"),
  home: () => send<MemberHome>("/api/member/home"),
  myClass: () => send<MemberClass>("/api/member/class"),
  course: () => send<MemberCourse>("/api/member/course"),
  classmates: () => send<MemberClassmates>("/api/member/classmates"),
  graduates: () => send<MemberGraduates>("/api/member/graduates"),
  call: () => send<MemberCall>("/api/member/call"),
  askCall: (about: CallAbout, when: CallWhen) => post<MemberCall & { created: boolean }>("/call", { about, when }),
  rate: (week: number, rating: Rating) => post<{ week: number; rating: Rating }>("/rate", { week, rating }),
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
    case "not_yet": return "That session hasn't ended yet. You can rate it once it has.";
    case "too_late": return "Ratings close a week after each session.";
    case "no_class": return "You're not in a class right now, so there's nothing to rate.";
    default: return "Something went wrong on our side. Try again in a minute.";
  }
}
